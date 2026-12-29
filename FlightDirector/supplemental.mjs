// Only operator-controlled metadata outside generated files can request a
// supplemental review. Browser observations are produced by FD itself.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fingerprint, currentRun, revision } from './evidence.mjs'
import { runBrowser, validateTests } from './browser.mjs'

const ensure = (condition, reason) => {
  if (!condition) throw Error('Supplemental review · ' + reason)
}
const line = (s, n = 240) =>
  typeof s === 'string' &&
  s.trim().length > 0 &&
  s.length <= n &&
  !/[\x00-\x1f]/.test(s)
export function scopeFor(p) {
  const rec = currentRun(p),
    entry = p.browserPlan?.entry
  ensure(
    rec?.report?.pass &&
      rec.report.entry === entry &&
      entry !== '/' &&
      Object.hasOwn(p.files, entry) &&
      p.acceptance?.cycle === p.cycle,
    'Requires a passing current static browser run and acceptance plan.',
  )
  return {
    project: p.id,
    cycle: p.cycle,
    revision: revision(p),
    source: fingerprint(p.files),
    entry,
    entrySHA256: createHash('sha256').update(p.files[entry]).digest('hex'),
    criteria: fingerprint(p.acceptance),
    baseRun: fingerprint(rec),
  }
}
function fromDisk(p, dir, type) {
  ensure(
    /^[a-f0-9]{16}$/.test(p.id) && Number.isSafeInteger(p.cycle),
    'Invalid project identity.',
  )
  const file = path.join(dir, 'hooks', p.id, type + '-' + p.cycle + '.json')
  if (!fs.existsSync(file)) return null
  const stat = fs.lstatSync(file)
  ensure(
    stat.isFile() && stat.size > 0 && stat.size <= 65536,
    'Invalid local evidence input.',
  )
  const obj = JSON.parse(fs.readFileSync(file, 'utf8'))
  ensure(
    obj && typeof obj === 'object' && !Array.isArray(obj),
    'Invalid local evidence object.',
  )
  return obj
}
export function inputs(p, dir) {
  const plan = fromDisk(p, dir, 'supplemental')
  if (!plan) {
    ensure(
      !p.supplement && !p.supplementRequired,
      'Missing required local plan.',
    )
    return null
  }
  ensure(
    !p.supplementRequired || p.supplementRequired === fingerprint(plan),
    'Review requirements have changed. Keep the original plan.',
  )
  return { plan, voice: fromDisk(p, dir, 'voiceover') }
}
function checkScope(value, scope) {
  ensure(
    value && Object.keys(scope).every((k) => value[k] === scope[k]),
    'Evidence scope does not match this project, cycle, source, criteria and browser run.',
  )
}
function voiceReceipt(raw, scope, requirements) {
  if (!raw) return null
  checkScope(raw.scope, scope)
  ensure(
    raw.reader === 'VoiceOver' &&
      line(raw.os) &&
      /^macOS \d/.test(raw.os) &&
      line(raw.browser) &&
      /\d/.test(raw.browser) &&
      line(raw.tester, 100) &&
      line(raw.time) &&
      Number.isFinite(Date.parse(raw.time)) &&
      Date.parse(raw.time) <= Date.now(),
    'Incomplete VoiceOver session details.',
  )
  ensure(
    Array.isArray(raw.observations) &&
      raw.observations.length === requirements.length,
    'One observation is required for each interaction.',
  )
  const observations = requirements.map(({ id }) => {
    const x = raw.observations.find((o) => o?.id === id)
    ensure(
      x &&
        line(x.focus) &&
        line(x.interaction) &&
        ['spoken', 'silence'].includes(x.result) &&
        (x.result === 'silence'
          ? x.words === ''
          : line(x.words, 800) &&
            !/^(?:silence|none|not tested|unknown|n\/?a)$/i.test(
              x.words.trim(),
            )),
      'Missing actual observation for ' + id,
    )
    return {
      id,
      focus: x.focus,
      interaction: x.interaction,
      result: x.result,
      words: x.words,
    }
  })
  return {
    reader: raw.reader,
    os: raw.os,
    browser: raw.browser,
    tester: raw.tester,
    time: raw.time,
    observations,
  }
}
function unique(items) {
  return new Set(items).size === items.length
}
export async function collectSupplement(p, dir, signal, phase) {
  const scope = scopeFor(p),
    config = inputs(p, dir)
  ensure(config, 'Missing local plan.')
  const { plan, voice } = config
  checkScope(plan.scope, scope)
  const criterion = (id) =>
    p.acceptance.criteria.some((c) => c.id === id && c.method === 'browser')
  ensure(
    Array.isArray(plan.scenarios) &&
      plan.scenarios.length > 0 &&
      plan.scenarios.length <= 16,
    'Expected 1–16 named cases.',
  )
  const seen = new Set(p.browserPlan.tests.map((t) => t.name))
  const cases = plan.scenarios.map((c) => {
    ensure(criterion(c?.criterion), 'Unknown browser criterion.')
    let raw = c.test
    if (c.additional) {
      const list = JSON.parse(p.files['FD-ADDITIONAL-CASES.json'])
      ensure(
        Array.isArray(list) &&
          list.filter((t) => t?.name === c.additional).length === 1,
        'Missing or ambiguous project test.',
      )
      raw = list.find((t) => t.name === c.additional)
    }
    const [test] = validateTests([raw])
    ensure(!seen.has(test.name), 'Duplicate test name.')
    seen.add(test.name)
    if (c.blockWritesAt !== undefined)
      ensure(
        Number.isInteger(c.blockWritesAt) &&
          c.blockWritesAt >= 1 &&
          c.blockWritesAt < test.steps.length,
        'Invalid quota simulation step.',
      )
    return {
      criterion: c.criterion,
      test,
      ...(c.blockWritesAt ? { blockWritesAt: c.blockWritesAt } : {}),
    }
  })
  const prompts = plan.voiceOver
  ensure(
    Array.isArray(prompts) &&
      prompts.length <= 8 &&
      prompts.every(
        (x) =>
          line(x.id, 50) && line(x.interaction, 500) && criterion(x.criterion),
      ) &&
      unique(prompts.map((x) => x.id)),
    'Invalid listening plan.',
  )
  const manual = voiceReceipt(voice, scope, prompts)
  if (manual)
    ensure(
      Date.parse(manual.time) >= p.browserRecord.time,
      'VoiceOver session predates this revision.',
    )
  const request = fingerprint(config)
  const prior = p.supplement
  if (prior && prior.payload?.request === request) {
    validateSupplement(p, dir)
    return prior
  }
  const report = await runBrowser(
    p.files,
    { entry: scope.entry, tests: cases.map((c) => c.test) },
    signal,
    phase,
    { cases },
  )
  signal.throwIfAborted()
  ensure(
    request === fingerprint(inputs(p, dir)) &&
      fingerprint(scope) === fingerprint(scopeFor(p)),
    'Inputs changed during checks.',
  )
  const payload = {
    scope,
    request,
    time: Date.now(),
    cases,
    report,
    voiceOverRequired: prompts,
    voiceOver: manual,
  }
  return { id: fingerprint(payload), payload }
}
export function validateSupplement(p, dir) {
  const packet = p.supplement,
    config = inputs(p, dir)
  if (!config && !packet) return
  ensure(
    packet?.payload && packet.id === fingerprint(packet.payload),
    'Missing or changed evidence packet.',
  )
  const { scope, request } = packet.payload
  checkScope(scope, scopeFor(p))
  ensure(
    request === fingerprint(config),
    'Inputs changed, resume the review with fresh observations.',
  )
  return packet
}
export function gapsFor(packet) {
  const { report, cases, voiceOverRequired, voiceOver } = packet.payload
  const gaps = []
  const dims = [
    ['Desktop', 1366, 850],
    ['Mobile', 390, 844],
    ['Small phone', 320, 708],
    ['Tablet', 768, 1024],
  ]
  if (
    !report.pass ||
    !report.offline ||
    !report.browser ||
    report.results.length !== cases.length * dims.length
  )
    gaps.push('Supplemental browser run failed or incomplete.')
  for (const { test, criterion, blockWritesAt } of cases)
    for (const [screen, width, height] of dims) {
      const r = report.results.find(
        (row) => row.name === test.name && row.screen === screen,
      )
      if (
        !r ||
        r.width !== width ||
        r.height !== height ||
        r.error ||
        r.passed !== test.steps.length ||
        !r.observations?.length ||
        r.overflowPx !== 0 ||
        (blockWritesAt && r.writesBlockedAt !== blockWritesAt)
      )
        gaps.push(
          criterion + ' · ' + test.name + ' · ' + screen + ' missing or failed',
        )
    }
  for (const required of voiceOverRequired) {
    const o = voiceOver?.observations.find((x) => x.id === required.id)
    if (o?.result !== 'spoken' || !o.words?.trim())
      gaps.push(
        required.criterion +
          ' · VoiceOver ' +
          required.id +
          (o?.result === 'silence'
            ? ' · silence observed'
            : ' · no spoken observation recorded'),
      )
  }
  return gaps
}
export function requireSupplement(p, dir, receipt) {
  const packet = validateSupplement(p, dir)
  if (!packet && !receipt) return
  ensure(
    packet && packet.id === receipt,
    'Review did not receive this evidence.',
  )
  const gaps = gapsFor(packet)
  ensure(!gaps.length, gaps.join(' · '))
}
export function evidenceContext(packet) {
  const { scope, cases, report, voiceOverRequired, voiceOver, time } =
    packet.payload
  return {
    receipt: packet.id,
    scope,
    time: new Date(time).toISOString(),
    source: 'FD supplemental browser run',
    browser: report.browser,
    offline: report.offline,
    cases: cases.map(({ criterion, test, blockWritesAt }) => ({
      criterion,
      name: test.name,
      steps: test.steps,
      blockWritesAt,
      results: report.results
        .filter((x) => x.name === test.name)
        .map(
          ({
            screen,
            width,
            height,
            passed,
            overflowPx,
            observations,
            error,
            writesBlockedAt,
            focusIndicators,
          }) => ({
            screen,
            width,
            height,
            passed,
            overflowPx,
            error,
            writesBlockedAt,
            focusIndicators,
            observations,
          }),
        ),
    })),
    voiceOverRequired,
    voiceOver,
    missing: gapsFor(packet),
  }
}
