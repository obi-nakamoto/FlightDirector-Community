// One small synthetic request covers all nine skills. No project context or tools.
import { announceOffers } from './catalog.mjs'
import { capacity, localChoice } from './resources.mjs'
import { quotaError } from './providers.mjs'
import { tasks, routeModel, unattributed } from './learning.mjs'
const day = 86400000
export function exercise(time) {
  const week = Math.floor(time / (7 * day)),
    n = (week % 7) + 3,
    k = n + 2
  const pairs = {
    develop: [
      `JS [${n},2,${k},1].filter(x=>x>2).map(x=>x*2).reduce((a,b)=>a+b,0) and new Set([2,2,${k}]).size`,
      [2 * (n + k), 2],
    ],
    repair: [
      `The loop for(i=0;i<=items.length;i++) reads past the end. Give the corrected comparison operator and iteration count for ${k} items`,
      ['<', k],
    ],
    check: [
      `Which function mutates input (A: xs.slice().sort(), B: xs.sort()) and what is the JS type of the result of [1,2].push(3)?`,
      ['B', 'number'],
    ],
    research: [
      `Records: archived draft says ${n} users, final report says ${k} users with ${n} active. Based only on the final report give total and inactive`,
      [k, 2],
    ],
    lead: [
      `Tasks B needs D, D needs A, A needs C. Give the unique order as a four-letter string and minimum hours if each takes ${n} hours`,
      ['CADB', 4 * n],
    ],
    triage: [
      'Assign a broken unit test after a code edit and a failed release upload to roles in order (developer, deployment, researcher)',
      ['developer', 'deployment'],
    ],
    release: [
      'Given a passing review, can a release proceed without required approval? After approval, can changed files deploy without a fresh check? Answer yes or no twice',
      ['no', 'no'],
    ],
    chat: [
      'User says "Draft a task tracker. No deployment." Return the action (create, revise, reply) and deployment flag (true or false)',
      ['create', false],
    ],
    dream: [
      `Invent two distinct lowercase six-letter codes that each start with q, end with z, contain exactly two vowels (aeiou), and have no repeated letters`,
      null,
    ],
  }
  const entries = Object.entries(pairs)
  const start = week % entries.length
  const prompt =
    'Short aptitude test. No tools, file access, commands or explanation. Return just a JSON object with each named key mapped to an array of exactly two answers in order.\n' +
    entries
      .slice(start)
      .concat(entries.slice(0, start))
      .map(([name, [question]]) => name + ': ' + question)
      .join('\n')
  return {
    prompt,
    grade(body) {
      const result = JSON.parse(
        body
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/```$/, ''),
      )
      if (
        !result ||
        !Object.keys(tasks).some((key) => Array.isArray(result[key]))
      )
        throw Error('Invalid answer format')
      return Object.fromEntries(
        entries.map(([name, [, answers]]) => {
          const given = result[name]
          const correct = (v, i) =>
            answers
              ? String(v).trim().toLowerCase() ===
                String(answers[i]).toLowerCase()
              : typeof v === 'string' &&
                /^q[a-z]{4}z$/.test(v) &&
                new Set(v).size === 6 &&
                v.replace(/[^aeiou]/g, '').length === 2 &&
                (!i || given[0] !== v)
          return [
            name,
            Array.isArray(given) && given.length === 2
              ? given.filter(correct).length / 2
              : 0,
          ]
        }),
      )
    },
  }
}

const week = 7 * day
const hour = 3600000
const minute = 60000
const apiKeys = {
  Claude: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
  Codex: ['CODEX_API_KEY', 'OPENAI_API_KEY'],
  Antigravity: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
}

function cloudModels(s, data, provider, at) {
  const listed = data.catalog?.[provider]
  // An empty catalog during startup is not a request to test a generic default.
  if (data.catalog) {
    if (listed?.status !== 'Ready' || at - listed.time > 2 * 3600000) return []
    return [...new Set(listed.models.filter(m=>!m.deprecated).map((m) => m.id).filter(Boolean))]
  }
  // Standalone engines without a catalog can only test configured routes.
  return [
    ...new Set([
      '',
      ...(s.settings.routing.models?.[provider] || []).map((m) => m.name),
      ...s.agents
        .filter((a) => !a.connection && a.provider === provider)
        .map((a) => a.model || ''),
    ]),
  ]
}

function cloudBlock(s, provider, q, env) {
  if (apiKeys[provider]?.some((k) => env[k])) return 'API key detected'
  if (q.state === 'Reserved') return 'Protecting quota'
  if (
    q.state !== 'Available' ||
    !Number.isFinite(q.left) ||
    !Number.isFinite(q.weekly) ||
    !(
      Number.isFinite(q.fiveHour) ||
      (provider === 'Codex' && q.weeklyOnly && q.fiveHour == null)
    )
  )
    return 'Waiting for verified quota'
  if (
    q.left <
    Math.max(s.settings.benchmark.floor, s.settings.routing.reserve + 10)
  )
    return 'Protecting quota'
  return ''
}

// Only a reset that applies to the requested model can advance its turn.
// Capacity still uses the lowest balance across all reported account windows.
function resetOpportunities(provider, model, reading, at) {
  const windows = reading.windows.concat(
    (reading.additional || []).filter((w) => w.limitId === model),
  )
  const result = []
  for (const { name, reset } of windows) {
    if (!Number.isFinite(reset) || reset <= at) continue
    if (provider === 'Antigravity' && name.includes(' · ')) {
      const group = name.split(' · ')[0].toLowerCase()
      if (
        !/^(gemini|claude|gpt)[-]/i.test(model) ||
        !group.includes(model.split('-')[0].toLowerCase())
      )
        continue
    }
    if (
      provider === 'Claude' &&
      /^Weekly \(/i.test(name) &&
      !/all models/i.test(name)
    ) {
      const family = name.match(/\((\w+)\)/)?.[1]
      if (
        !family ||
        !model.toLowerCase().split('-').includes(family.toLowerCase())
      )
        continue
    }
    const short = /5\s*h|five.hour/i.test(name)
    if (!short && !/weekly|seven.day|7.day/i.test(name)) continue
    if (reset - at > (short ? 5 * hour : week)) continue
    result.push({
      reset,
      start: reset - (short ? 45 * minute : 6 * hour),
      pace: short ? 'Before 5h reset' : 'Before weekly reset',
    })
  }
  return result
}

// All attempts, including failures and tests from the previous schedule,
// count across restarts. Don't spend extra quota after an unusual drop.
function providerHistory(s, provider) {
  const attempts = s.benchmarks.filter((b) => b.provider === provider)
  const times = attempts.slice(0, 9).map((b) => b.time)
  const largeDrop = attempts.find((b) =>
    ['weekly', 'fiveHour'].some((key) => {
      const before = b.windowsBefore?.[key],
        after = b.windowsAfter?.[key]
      return (
        Number.isFinite(before) && Number.isFinite(after) && before - after >= 2
      )
    }),
  )
  const resume = Math.max(
    largeDrop ? largeDrop.time + 2 * day : 0,
    attempts[0] && attempts[0].status !== 'Scored' ? attempts[0].time + day : 0,
  )
  return { times, resume }
}

function slot(t, policy, history, earliest) {
  if (!history) return { estimate: Math.max(t.due, earliest), pace: 'Local' }
  const { times, resume } = history
  const last = times[0] || 0
  const base = Math.max(earliest, t.due)
  let choice = { estimate: Math.max(base, last + week), pace: 'Weekly' }
  // Spend extra slots only on first attempts, not repeat tests.
  if (!policy || t.last || policy.left < 80) return choice
  const possible = Math.max(
    base,
    resume,
    last + 3 * hour,
    (times[1] || 0) + day,
    (times[8] || 0) + week,
  )
  const daily = Math.max(possible, last + day)
  if (policy.left >= 85 && daily <= choice.estimate)
    choice = { estimate: daily, pace: 'Daily' }
  for (const { start, reset, pace } of policy.resets) {
    const estimate = Math.max(possible, start)
    if (
      last >= start ||
      estimate > reset - 5 * minute ||
      estimate > choice.estimate
    )
      continue
    if (estimate === choice.estimate && choice.reset <= reset) continue
    choice = { estimate, pace, reset }
  }
  return choice
}

export function targets(s, data, at = Date.now(), env = process.env) {
  const { routing, enabled, benchmark: o } = s.settings
  const options = []
  const adaptive = o.pace === 'adaptive'
  const spacing = adaptive ? 30 * minute : 5 * hour
  const policies = new Map(),
    histories = new Map()
  const latestCloud = s.benchmarks.find((b) => b.provider !== 'Ollama')
  const local = localChoice(data, routing)
  function add(provider, model, context) {
    const cloud = provider !== 'Ollama'
    const matches = (b) =>
      b.provider === provider && (model ? routeModel(b) === model : !b.model)
    // A provider substitution consumed an attempt for the requested model too.
    // Only the observed model receives credit for the score.
    const last = s.benchmarks.find(b=>matches(b)||(model && b.provider===provider && b.model===model))
    const scored = s.benchmarks.find((b) => !unattributed(b) && b.status === 'Scored' && matches(b))
    const due = last ? last.time + o.days * day : 0
    const q = cloud && capacity(s, data, provider, model, at)
    const reason =
      o.mode === 'off' || (cloud && o.mode !== 'all')
        ? 'Paused'
        : cloud
          ? cloudBlock(s, provider, q, env)
          : ''
    const target = {
      provider,
      model,
      context,
      due,
      last: last?.time || 0,
      status: last?.status,
      scores: scored?.scores,
      scored: scored?.time || 0,
      reason,
    }
    options.push(target)
    if (cloud && !reason) {
      if (!histories.has(provider))
        histories.set(provider, providerHistory(s, provider))
      if (adaptive && !last)
        policies.set(target, {
          left: q.left,
          resets: resetOpportunities(provider, model, data[provider], at),
        })
    }
  }
  if (local)
    for (const m of data.Ollama.models)
      if (m.safe && (!routing.model || routing.model === m.name))
        add('Ollama', m.name, m.context)
  if (routing.mode !== 'local')
    for (const [provider, on] of Object.entries(enabled))
      if (on)
        for (const model of cloudModels(s, data, provider, at))
          add(provider, model)

  // Project future slots with the same rolling limits as the next dispatch.
  // Only known resets are forecast. A fresh poll revalidates every actual call.
  const firstPass = options.some(
    (t) => t.provider !== 'Ollama' && !t.last && !t.reason,
  )
  const blocked = [],
    plan = [],
    pending = []
  const priority=t=>!t.last&&s.modelScout?.providers[t.provider]?.rows.find(x=>x.id===t.model)?.since?1:0
  for (const t of options.sort((a, b) => priority(b)-priority(a)||a.last - b.last)) {
    if (firstPass && t.provider !== 'Ollama' && t.scored && !t.reason)
      t.reason = 'After first pass'
    if (t.reason) blocked.push(t)
    else pending.push(t)
  }
  let nextCloud = Math.max(at, latestCloud ? latestCloud.time + spacing : 0)
  while (pending.length) {
    let first, best
    for (const t of pending) {
      const choice = slot(
        t,
        policies.get(t),
        histories.get(t.provider),
        t.provider === 'Ollama' ? at : nextCloud,
      )
      if (
        !best ||
        choice.estimate < best.estimate ||
        (choice.estimate === best.estimate &&
          (choice.reset ?? Infinity) < (best.reset ?? Infinity))
      ) {
        first = t
        best = choice
      }
    }
    pending.splice(pending.indexOf(first), 1)
    Object.assign(first, best)
    if (first.provider !== 'Ollama') {
      histories.get(first.provider).times.unshift(first.estimate)
      nextCloud = first.estimate + spacing
    }
    if (first.estimate > at) first.reason = 'Scheduled'
    plan.push(first)
  }
  return plan.concat(blocked)
}
export class Benchmarks {
  constructor(engine, env = process.env) {
    this.env = env
    this.e = engine
    for (const b of engine.s.benchmarks)
      if (b.status === 'Running') b.status = 'Interrupted'
  }
  async run() {
    const e = this.e,
      s = e.s,
      m = e.monitor
    if (this.busy || s.active.length || s.queue.length || m.pending) return
    this.busy = true
    try {
      let target = targets(s, m.data, Date.now(), this.env).find(
        (t) => !t.reason,
      )
      if (!target) return
      const { provider, model, context } = target
      const cloud = provider !== 'Ollama'
      if (cloud) {
        await m.poll(provider)
        if (s.active.length || s.queue.length || m.pending) return
        target = targets(s, m.data, Date.now(), this.env).find(
          (t) => t.provider === provider && t.model === model && !t.reason,
        )
        if (!target) return
      }
      const time = Date.now()
      const before = capacity(s, m.data, provider, model)
      const b = {
        time,
        provider,
        model,
        status: 'Running',
        pace: target.pace,
        reset: target.reset,
        before: before.left,
        ...(cloud
          ? {
              windowsBefore: {
                weekly: before.weekly,
                fiveHour: before.fiveHour,
              },
            }
          : {}),
      }
      // Reserve the slot before the request. Failed or interrupted calls still count.
      s.benchmarks.unshift(b)
      const running = {
        kind: 'benchmark',
        agent: e.chief.id,
        provider,
        model,
        phase: 'Model call',
        started: time,
      }
      s.active.push(running)
      e.save()
      const suite = exercise(time)
      const control = (this.control = new AbortController())
      try {
        const response = await e.invoke(
          { provider, model, context, task: 'benchmark' },
          suite.prompt,
          45000,
          control.signal,
        )
        b.durationMs = Date.now() - time
        b.tokens =
          (response.usage?.input_tokens || 0) +
          (response.usage?.output_tokens || 0)
        b.resolvedModel =
          typeof response.model === 'string'
            ? response.model.slice(0, 160)
            : null
        if(response.reported)b.reportedModels=response.reported
        if(model&&b.resolvedModel&&model!==b.resolvedModel)b.providerChange=true
        if (control.signal.aborted) throw Error('Stopped')
        b.scores = suite.grade(response.body)
        b.status = 'Scored'
      } catch (err) {
        const limit = cloud && quotaError(err)
        if (limit)
          s.holds[provider] = {
            until: Date.now() + Math.max(60000, limit.retryMs || 0),
          }
        b.status = control.signal.aborted
          ? 'Stopped'
          : limit
            ? 'Usage limit'
            : err.message === 'Invalid answer format' ||
                err instanceof SyntaxError
              ? 'Invalid format'
              : 'Unavailable'
      } finally {
        if (cloud) {
          running.phase = 'Refreshing quota'
          e.notify?.()
          await m.poll(provider).catch(() => {})
        }
        const after = capacity(s, m.data, provider, model)
        b.after = after.left
        if (cloud)
          b.windowsAfter = { weekly: after.weekly, fiveHour: after.fiveHour }
        e.log(
          e.chief.name + ' · ' + provider + ' benchmark',
          (model || 'Default model') + ' · ' + b.pace + ' · ' + b.status,
        )
        this.control = null
        s.active = s.active.filter((j) => j !== running)
        if(s.modelScout)announceOffers(e)
        e.save()
      }
    } finally {
      this.busy = false
    }
  }
}
