// Chrome stays offline. Only requests to the preview origin are fulfilled.
import {
  detectPreview,
  preparePreview,
  serverEntry,
  PreviewUnavailable,
} from './preview.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const origin = 'https://fd-preview.invalid'
const screens = [
  { name: 'Desktop', width: 1366, height: 850 },
  { name: 'Mobile', width: 390, height: 844 },
]
const types = {
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.webmanifest': 'application/manifest+json',
}
const policy =
  "sandbox allow-scripts allow-same-origin allow-forms allow-modals; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; worker-src 'none'; form-action 'self'; base-uri 'self'"
const shorten = (s, len = 220) =>
  String(s).replace(/\s+/g, ' ').trim().slice(0, len)

export function entryFor(p) {
  if (p.self || p.browserMode === 'off') return null
  if (p.browserPlan?.entry === serverEntry || detectPreview(p.files))
    return serverEntry
  if (p.browserPlan) return p.browserPlan.entry
  const pages = Object.keys(p.files).filter((k) => /\.html?$/i.test(k))
  return (
    pages.find((k) => /^index\.html?$/i.test(k)) ||
    pages.find((k) => /\/index\.html?$/i.test(k)) ||
    pages[0] ||
    p.regressions?.[0]?.entry ||
    (p.browserMode === 'required' ? 'index.html' : null)
  )
}

export const testInstructions = `For the browser entry in context ("/" means FD starts the local services and fresh test database for each scenario), also return "browserTests":[{"name":"Calculate total","steps":[{"action":"fill","selector":"#amount","value":"12"},{"action":"click","selector":"#calculate"},{"action":"text","selector":"#result","value":"$12.00"}]}]. Adapt to the ACTUAL brief and files. Write up to 16 new independent tests of core behavior and edge cases, up to 40 steps each. Each starts fresh at desktop and phone sizes. Use unique standard CSS selectors. Actions: fill or select (string value), type (replace selection by typing individual characters to exercise intermediate input events), click, check, uncheck, press (value Enter, Tab, Space, Escape or ArrowDown), reload (no selector). End each with an assertion: text (exact visible text), contains (visible substring), value (input value), checked (value true or false as string), enabled, disabled, focused, visible or hidden. Assert independently calculated outcomes after interacting, not just page labels. For static content verify visible content. When a server is present test real changes using the UI and verify persisted state after reload where relevant. Never depend on state from a prior scenario. No scripts, URLs or external dependencies. FD runs these after your response. Do not claim they already passed.`

export class BrowserUnavailable extends Error {}
export class InvalidPlan extends Error {}
const operations = [
  'fill',
  'type',
  'select',
  'click',
  'check',
  'uncheck',
  'press',
  'reload',
]
const assertions = [
  'text',
  'contains',
  'value',
  'checked',
  'visible',
  'hidden',
  'enabled',
  'disabled',
  'focused',
]
export function validateTests(tests, max = 16) {
  if (!Array.isArray(tests) || !tests.length || tests.length > max)
    throw new InvalidPlan('Provide 1–16 browserTests with expected outcomes.')
  return tests.map((test, i) => {
    const bad = (message) => {
      throw new InvalidPlan('Test ' + (i + 1) + ' · ' + message)
    }
    if (
      typeof test?.name !== 'string' ||
      !test.name.trim() ||
      !Array.isArray(test.steps) ||
      !test.steps.length ||
      test.steps.length > 40
    )
      bad('Provide a name and 1–40 steps.')
    const steps = test.steps.map((step, j) => {
      const { action, selector, value } = step || {}
      if (![...operations, ...assertions].includes(action))
        bad('Unknown action at step ' + (j + 1))
      if (action === 'reload') return { action }
      if (
        typeof selector !== 'string' ||
        !selector.trim() ||
        selector.length > 160 ||
        selector.includes('>>')
      )
        bad('Use a short CSS selector at step ' + (j + 1))
      if (
        ![
          'fill',
          'type',
          'select',
          'press',
          'text',
          'contains',
          'checked',
          'value',
        ].includes(action)
      )
        return { action, selector }
      if (
        typeof value !== 'string' ||
        value.length > 300 ||
        (['text', 'contains'].includes(action) && !value.trim())
      )
        bad('Use a string value at step ' + (j + 1))
      if (
        action === 'press' &&
        !['Enter', 'Tab', 'Space', 'Escape', 'ArrowDown'].includes(value)
      )
        bad('Unsupported key.')
      if (action === 'checked' && !['true', 'false'].includes(value))
        bad('Use true or false as a string.')
      return { action, selector, value }
    })
    if (!assertions.includes(steps.at(-1).action)) bad('End with an assertion.')
    return { name: shorten(test.name, 80), steps }
  })
}

export async function openBrowser(signal) {
  const { chromium } = await import('./vendor/playwright-core/index.mjs').catch(
    () => {
      throw new BrowserUnavailable(
        'Bundled browser driver missing. Restore the vendor folder.',
      )
    },
  )
  const system = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ]
  const choices = process.env.FD_BROWSER
    ? [{ executablePath: process.env.FD_BROWSER }]
    : [
        { channel: 'chrome' },
        { channel: 'msedge' },
        ...system
          .filter((file) => fs.existsSync(file))
          .map((executablePath) => ({ executablePath })),
        {},
      ]
  for (const choice of choices) {
    signal.throwIfAborted()
    try {
      return await chromium.launch({
        ...choice,
        headless: true,
        chromiumSandbox: true,
        timeout: 8000,
        args: [
          '--disable-background-networking',
          '--host-resolver-rules=MAP * ~NOTFOUND',
          '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        ],
      })
    } catch {
      /* Try the next installed browser, never disable its sandbox. */
    }
  }
  throw new BrowserUnavailable(
    'Cannot launch a sandboxed browser. Install Chrome or Edge, or set FD_BROWSER to a Chromium executable, restart FD and resume review.',
  )
}

async function perform(page, step) {
  const { action, selector, value } = step
  if (action === 'reload') return page.reload({ waitUntil: 'load' })
  const target = page.locator('css=' + selector)
  if (action === 'type') {
    await target.selectText()
    return target.pressSequentially(value)
  }
  if (action === 'select') return target.selectOption({ value })
  if (action === 'fill' || action === 'press') return target[action](value)
  if (['click', 'check', 'uncheck'].includes(action)) return target[action]()
  if (['visible', 'hidden'].includes(action)) {
    await target.waitFor({ state: action })
    return action
  }
  await target.waitFor({ state: 'visible' })
  if (['enabled', 'disabled', 'focused'].includes(action)) {
    const state =
      action === 'focused'
        ? await target.evaluate((el) => el === document.activeElement)
        : await target.isEnabled()
    if (state !== (action !== 'disabled'))
      throw Error('Expected ' + selector + ' to be ' + action)
    return action
  }
  const end = Date.now() + 1600
  let actual
  do {
    actual =
      action === 'value'
        ? await target.inputValue()
        : action === 'checked'
          ? String(await target.isChecked())
          : shorten(await target.innerText(), 8192)
    const expected = action === 'value' ? value : shorten(value, 300)
    if (action === 'contains' ? actual.includes(expected) : actual === expected)
      return shorten(actual, 320)
    await delay(75)
  } while (Date.now() < end)
  throw Error(
    'Expected ' +
      JSON.stringify(value) +
      ' but saw ' +
      JSON.stringify(shorten(actual)),
  )
}

async function scenario(
  browser,
  files,
  entry,
  screen,
  test,
  server,
  supplement,
) {
  const { width, height } = screen
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 500,
    hasTouch: width < 500,
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: false,
    permissions: [],
  })
  const result = {
    screen: screen.name,
    width,
    height,
    name: test.name,
    passed: 0,
    observations: [],
  }
  let fault
  const fail = (msg) => {
    fault ??= shorten(msg, 350)
  }
  let current = 'Load ' + entry
  try {
    context.setDefaultTimeout(2400)
    context.setDefaultNavigationTimeout(5000)
    await context.route('**/*', async (route) => {
      try {
        const request = route.request()
        const url = new URL(request.url())
        if (
          url.origin !== origin ||
          !(server
            ? /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(
                request.method(),
              )
            : request.method() === 'GET')
        ) {
          fail('Blocked external or unsupported request')
          return await route.abort()
        }
        if (server) {
          const headers = await request.allHeaders()
          const body = request.postDataBuffer()
          if (body?.length > 1000000) throw Error('Request exceeds 1 MB')
          const r = await server.request({
            url: url.pathname + url.search,
            method: request.method(),
            body: body?.toString('base64'),
            headers: Object.fromEntries(
              Object.entries(headers).filter(([k]) =>
                /^(accept|content-type|cookie|authorization|origin|referer|x-[a-z0-9-]+)$/i.test(
                  k,
                ),
              ),
            ),
          })
          const h = r.headers
          if (r.status >= 500)
            fail(
              request.method() +
                ' ' +
                url.pathname +
                ' returned HTTP ' +
                r.status,
            )
          if (h.location && new URL(h.location, url).origin !== origin)
            throw Error('Blocked external redirect')
          return await route.fulfill({
            status: r.status,
            body: Buffer.from(r.body, 'base64'),
            headers: {
              'content-security-policy': policy,
              'cache-control': 'no-store',
              'x-content-type-options': 'nosniff',
              'content-type':
                h['content-type'] ||
                (request.isNavigationRequest() ? 'text/html' : 'text/plain'),
              ...(h.location ? { location: h.location } : {}),
              ...(h['content-encoding']
                ? { 'content-encoding': h['content-encoding'] }
                : {}),
              ...(h['set-cookie']
                ? { 'set-cookie': h['set-cookie'].join('\n') }
                : {}),
            },
          })
        }
        let key = decodeURIComponent(url.pathname.slice(1))
        if (!key || key.endsWith('/')) key += 'index.html'
        if (!Object.hasOwn(files, key)) {
          if (key === 'favicon.ico') return await route.fulfill({ status: 204 })
          fail('Missing project file ' + key)
          return await route.fulfill({ status: 404, body: 'Missing file' })
        }
        await route.fulfill({
          status: 200,
          body: files[key],
          contentType:
            (types[path.extname(key).toLowerCase()] || 'text/plain') +
            '; charset=utf-8',
          headers: {
            'Content-Security-Policy': policy,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
          },
        })
      } catch (e) {
        fail(
          server
            ? 'Server request failed · ' + e.message
            : 'Unable to load project resource',
        )
        await route.abort().catch(() => {})
      }
    })
    const page = await context.newPage()
    page.on('pageerror', (e) => fail('Uncaught error · ' + e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') fail('Console error · ' + msg.text())
    })
    page.on('dialog', (dialog) => dialog.dismiss().catch(() => {}))
    page.on('popup', (popup) => {
      fail('Unexpected popup')
      popup.close().catch(() => {})
    })
    page.on('download', () => fail('Unexpected download'))
    const response = await page.goto(origin + (server ? '/' : '/' + entry), {
      waitUntil: 'load',
    })
    if (server && !response?.ok())
      fail('GET / returned HTTP ' + response?.status())
    const inspect = async () => {
      const state = await page.evaluate(
        (viewportWidth) => ({
          overflow:
            Math.max(
              document.documentElement.scrollWidth,
              document.body?.scrollWidth || 0,
            ) - viewportWidth,
          controls: !!document.querySelector(
            'button,input:not([type=hidden]),select,textarea,[role=button]',
          ),
          empty:
            !document.body?.innerText.trim() &&
            !document.querySelector('svg,img,canvas,video,input'),
        }),
        width,
      )
      if (supplement)
        result.overflowPx = Math.max(result.overflowPx || 0, state.overflow)
      if (state.empty) fail('Page has no visible content')
      if (state.overflow > 2)
        fail('Horizontal overflow by ' + state.overflow + 'px')
      return state
    }
    await delay(120)
    const state = await inspect()
    if (fault) throw Error(fault)
    if (
      state.controls &&
      !test.steps.some(
        (step) => operations.includes(step.action) && step.action !== 'reload',
      )
    )
      result.staticOnly = true
    for (const [index, step] of test.steps.entries()) {
      current =
        'Step ' +
        (index + 1) +
        ' · ' +
        step.action +
        ' ' +
        (step.selector || '')
      // Only the coordinator can select this fault. The context is disposable.
      if (supplement?.blockWritesAt === index + 1) {
        await page.evaluate(() => {
          Object.defineProperty(Storage.prototype, 'setItem', {
            value() {
              throw new DOMException(
                'Simulated quota exceeded',
                'QuotaExceededError',
              )
            },
          })
        })
        result.writesBlockedAt = index + 1
      }
      const actual = await perform(page, step)
      if (
        supplement &&
        step.action === 'visible' &&
        step.selector.endsWith(':focus-visible')
      ) {
        const indicator = await page
          .locator('css=' + step.selector)
          .evaluate((el) => {
            const style = getComputedStyle(el)
            return {
              focused: document.activeElement === el,
              outline: style.outline.slice(0, 120),
              shadow: style.boxShadow.slice(0, 120),
            }
          })
        ;(result.focusIndicators ??= []).push({ step: index + 1, ...indicator })
      }
      if (assertions.includes(step.action))
        result.observations.push({
          step: index + 1,
          action: step.action,
          selector: step.selector,
          expected: step.value ?? step.action,
          actual,
        })
      if (fault) throw Error(fault)
      result.passed++
    }
    await delay(120)
    await inspect()
    if (fault) throw Error(fault)
  } catch (error) {
    result.error =
      current +
      ' · ' +
      (fault || shorten(error.message.replace(/\x1b\[[0-9;]*m/g, ''), 360))
  } finally {
    await context.close().catch(() => {})
  }
  return result
}

export async function runBrowser(
  files,
  plan,
  signal = new AbortController().signal,
  phase = () => {},
  supplemental,
) {
  const tests = validateTests(plan.tests, Infinity)
  let preview
  const setupFailure = (e) => {
    signal.throwIfAborted()
    if (e instanceof PreviewUnavailable) throw new BrowserUnavailable(e.message)
    return {
      entry: plan.entry,
      pass: false,
      stages: preview?.stages || e.stages || [],
      services: preview?.inventory,
      database: preview?.database,
      results: [
        {
          screen: 'Setup',
          name: e.stage || preview?.stage || 'Preparing app',
          error: shorten(e.message, 850),
        },
      ],
    }
  }
  if (plan.entry === serverEntry) {
    try {
      preview = await preparePreview(files, signal, phase)
    } catch (e) {
      return setupFailure(e)
    }
  }
  try {
    const browser = await openBrowser(signal)
    const stop = () => browser.close().catch(() => {})
    const timer = setTimeout(
      stop,
      (preview ? 120000 : 60000) * Math.ceil(tests.length / 4),
    )
    signal.addEventListener('abort', stop, { once: true })
    const results = []
    try {
      const sizes = supplemental
        ? [
            ...screens,
            { name: 'Small phone', width: 320, height: 708 },
            { name: 'Tablet', width: 768, height: 1024 },
          ]
        : screens
      for (const screen of sizes)
        for (const test of tests) {
          signal.throwIfAborted()
          let app
          try {
            if (preview) {
              try {
                app = await preview.open()
              } catch (e) {
                return setupFailure(e)
              }
            } else phase('Browser tests')
            results.push(
              await scenario(
                browser,
                files,
                plan.entry,
                screen,
                test,
                app,
                supplemental?.cases.find((x) => x.test.name === test.name),
              ),
            )
            if (app)
              try {
                await app.alive()
              } catch (e) {
                return setupFailure(e)
              }
          } finally {
            await app?.close()
          }
          signal.throwIfAborted()
        }
      if (!browser.isConnected()) throw Error('Browser closed')
      if (results.every((r) => r.staticOnly && !r.error))
        throw new InvalidPlan(
          'Interactive page needs a test that uses a control and verifies its result.',
        )
      return {
        entry: plan.entry,
        browser: 'Chromium ' + browser.version(),
        offline: true,
        pass: results.every((x) => !x.error),
        results,
        ...(preview
          ? {
              stages: preview.stages,
              services: preview.inventory,
              database: preview.database,
            }
          : {}),
      }
    } catch (e) {
      signal.throwIfAborted()
      if (e instanceof InvalidPlan) throw e
      throw new BrowserUnavailable(
        'Browser review interrupted or timed out. Check the browser and resume review.',
      )
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      await stop()
    }
  } finally {
    try {
      await preview?.dispose()
    } catch (e) {
      throw new BrowserUnavailable('Preview cleanup failed. ' + e.message)
    }
  }
}
