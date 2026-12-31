import { capacity, choose } from './resources.mjs'

// A provider keeps its slot until the post-call balance check completes.
// Avoid stacking calls against a partial reading or a low model-specific limit.
export function providerRoom(s, data, provider, model = '') {
  const active = s.active.filter((j) => j.dispatched && j.provider === provider)
  const busy = active.length
  if (provider === 'Ollama' || provider === 'Hosted') return { busy, limit: 1 }
  const q = capacity(s, data, provider, model)
  const verified =
    Number.isFinite(q.weekly) &&
    (Number.isFinite(q.fiveHour) || (provider === 'Codex' && q.weeklyOnly))
  const ample = (reading) =>
    reading.state === 'Available' &&
    Number.isFinite(reading.weekly) &&
    (Number.isFinite(reading.fiveHour) ||
      (provider === 'Codex' && reading.weeklyOnly)) &&
    reading.left >= Math.max(70, s.settings.routing.reserve + 10)
  const refreshing = active.some((j) => j.phase === 'Refreshing quota')
  const safe =
    ample(q) &&
    active.every((j) =>
      ample(capacity(s, data, provider, j.quotaModel || j.model)),
    )
  const limit =
    q.state === 'Available'
      ? safe
        ? 2
        : 1
      : q.state === 'Unknown' && !data[provider]?.blocked && s.settings.routing.allowUnknown
        ? 1
        : 0
  return {
    busy,
    limit: Math.min(limit, s.settings.parallelism),
    refreshing,
    verified: !!verified,
  }
}

export function busyReason(s, job, agent) {
  if (s.active.some((j) => j.kind === 'benchmark'))
    return 'Finishing idle benchmark'
  if (job.project && s.active.some((j) => j.project === job.project &&
    !(job.kind==='develop'&&j.kind==='develop'&&job.group&&job.group===j.group)))
    return 'Previous project step is finishing'
  if (s.active.some((j) => j.agent === agent.id)) return agent.name + ' is busy'
  if (s.active.length >= s.settings.parallelism)
    return 'All workspace slots in use'
  return ''
}

// Preserve manual selections, local policies, and quota recovery. Only spread
// automatic cloud work among already eligible subscription candidates.
export function dispatchChoice(s, data, job, a, p, prompt) {
  const selected = choose(s, data, job, a, p, prompt)
  const test = job.kind === 'probe'
  const room = (c) => providerRoom(s, data, c.provider, c.model || c.defaultId)
  const free = (c) => {
    const r = room(c)
    if (r.refreshing) return false
    if (test && c.state === 'Unknown') return !r.busy
    return r.busy < r.limit
  }
  const cloud = Object.hasOwn(s.settings.enabled, selected.provider)
  const pin =
    test || selected.fixed || !cloud || selected.recovered || selected.pinned
  const load = room(selected)
  if (!load.busy && free(selected)) return selected
  if (!pin) {
    const alternatives = selected.candidates.filter(
      (c) =>
        c.state === 'Available' &&
        Object.hasOwn(s.settings.enabled, c.provider) &&
        free(c),
    )
    // Prefer independent subscriptions with headroom. Do not move a second
    // healthy call onto an account close to its reserve just to spread work.
    const spare = alternatives.find(
      (c) =>
        !room(c).busy &&
        room(c).verified &&
        c.left >= s.settings.routing.reserve + 10,
    )
    const next = spare || (free(selected) ? selected : alternatives[0])
    if (next && next !== selected)
      return {
        ...next,
        task: selected.task,
        candidates: selected.candidates,
        recovered: false,
        reason:
          'Balanced across providers · ' +
          selected.provider +
          ' busy · ' +
          (next.model || next.resolved || 'provider default') +
          ' · ' +
          Math.round(next.left) +
          '% left',
      }
  }
  if (free(selected))
    return { ...selected, reason: 'Parallel call · ' + selected.reason }
  return {
    ...selected,
    busy: load.refreshing
      ? 'Refreshing ' + selected.provider + ' quota'
      : 'Waiting for a ' + selected.provider + ' slot',
  }
}
