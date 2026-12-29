// Use call outcomes and synthetic scores for learning. No prompts, completions
// or credentials are copied into a separate training set.
export const tasks = {
  develop: 'Development',
  repair: 'Repairs',
  check: 'Code review',
  security: 'Security review',
  research: 'Research',
  lead: 'Planning',
  triage: 'Triage',
  release: 'Release review',
  chat: 'Chief chat',
  dream: 'Dreams',
}
export const policies = {
  balanced: [60, 35, 5],
  quality: [77, 19, 4],
  economy: [44, 52, 4],
}
export function taskFor(job, p) {
  return job.kind === 'signoff'
    ? 'lead'
    : job.kind === 'develop' && p?.round > 0
      ? 'repair'
      : job.kind
}
export function modelOptions(value) {
  const rows = String(value || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (rows.length > 16) throw Error('Use up to 16 models per provider.')
  const seen = new Set()
  return rows.map((row) => {
    const name = row
    if (
      name.includes('|') ||
      name.startsWith('-') ||
      name.length > 120 ||
      seen.has(name)
    )
      throw Error('Give each model a unique CLI name on its own line.')
    seen.add(name)
    return { name }
  })
}

const identity = (provider, model) => JSON.stringify([provider, model || ''])
// Explicit selectors can encode distinct effort levels even when a CLI
// returns the same base model. Defaults require a reported ID for attribution.
// Keep usage and retry timing for mixed reports, never turn them into
// performance evidence (including for a provider's unnamed default).
export const unattributed = r => Object.hasOwn(r,'reportedModels') &&
  (!r.resolvedModel || !Array.isArray(r.reportedModels) ||
   r.reportedModels.length!==1 || r.reportedModels[0]!==r.resolvedModel)
export const routeModel = (record) =>
  unattributed(record) ? '' :
  record.providerChange ? record.resolvedModel : record.model || record.resolvedModel || ''
export function history(s, task, at = Date.now(), agentId) {
  const latest = new Map(),
    buckets = new Map()
  for (let i = s.usage.length - 1; i >= 0; i--) {
    const u = s.usage[i]
    if (
      unattributed(u) || !u.task ||
      !Object.hasOwn(tasks, u.task) ||
      typeof u.valid !== 'boolean'
    )
      continue
    const key = identity(u.provider, u.model)
    if (!latest.has(key))
      latest.set(key, { model: routeModel(u), time: u.time })
    if (u.task !== task) continue
    const id = identity(u.provider, routeModel(u))
    if (!buckets.has(id)) buckets.set(id, [])
    const list = buckets.get(id)
    if (list.length < 40) list.push(u)
  }
  const tests = new Map()
  for (const b of s.benchmarks || []) {
    if (unattributed(b) || b.status !== 'Scored' || !Number.isFinite(b.scores?.[task])) continue
    const id = identity(b.provider, routeModel(b))
    const list = tests.get(id) || []
    if (list.length < 4) list.push(b)
    tests.set(id, list)
  }
  return (provider, model) => {
    const declared = identity(provider, model)
    const lastBench = s.benchmarks?.find(
      (b) =>
        !unattributed(b) && b.status === 'Scored' && identity(b.provider, b.model) === declared,
    )
    const resolved =
      lastBench &&
      routeModel(lastBench) &&
      lastBench.time > (latest.get(declared)?.time || 0)
        ? routeModel(lastBench)
        : (latest.get(declared)?.model ?? model)
    const samples = buckets.get(identity(provider, resolved)) || []
    // Four prior observations prevent one lucky result from dominating.
    let earned = 3,
      weight = 4,
      passed = 0,
      judged = 0,
      agentJudged = 0,
      agentPassed = 0,
      valid = 0,
      delay = 0,
      timed = 0,
      ratings = 0
    for (const u of samples) {
      const w = 2 ** (-Math.max(0, at - u.time) / (30 * 86400000))
      const rated = [1, -1].includes(u.rating)
      const verified = typeof u.verdict === 'boolean' || !u.valid
      if (u.valid) valid++
      if (rated) ratings++
      if (verified || rated) {
        const good = rated ? u.rating === 1 : u.valid && u.verdict
        const own = !!agentId && agentId === u.agent
        if (own) {
          agentJudged++
          if (good) agentPassed++
        }
        const strength = (rated ? 1.5 : 1) * (own ? 2 : 1)
        if (good) {
          passed++
          earned += strength * w
        }
        weight += strength * w
        judged++
      } else {
        // Completion is weak evidence of reliability, not a verified good answer.
        earned += 0.2 * w
        weight += 0.25 * w
      }
      if (Number.isFinite(u.durationMs)) {
        delay += w * u.durationMs
        timed += w
      }
    }
    // Synthetic answers are a small, decaying prior. They never count as
    // project reviews or qualify a model for higher-stakes local work.
    const bench = tests.get(identity(provider, resolved)) || []
    for (const [i, b] of bench.entries()) {
      const w =
        (0.8 * 0.5 ** i * 2 ** (-Math.max(0, at - b.time) / (30 * 86400000))) /
        (1 + judged / 3)
      earned += w * b.scores[task]
      weight += w
    }
    return {
      benchmark: bench[0]?.scores[task] ?? null,
      benchmarkTime: bench[0]?.time ?? null,
      resolved,
      samples: samples.length,
      judged,
      agentJudged,
      agentPassed,
      passed,
      ratings,
      valid,
      quality: earned / weight,

      duration: timed ? delay / timed : null,
    }
  }
}

export function rank(s, task, agent, candidates) {
  const routing = s.settings.routing
  const [quality, quota, speed] =
    policies[routing.priority] || policies.balanced
  const observe = history(s, task, Date.now(), agent.id)
  const specialist =
    ['develop', 'repair', 'check', 'release'].includes(task) || !!agent.model
  const order = ['Ollama', 'Antigravity', 'Codex', 'Claude']
  return candidates
    .map((c) => {
      const stats = observe(c.provider, c.model || c.defaultId || '')

      const left = c.left ?? (c.provider === 'Ollama' ? 100 : 0)
      const preferred =
        specialist &&
        agent.provider === c.provider &&
        (!agent.model || agent.model === c.model)
      const components = {
        performance: quality * stats.quality,

        capacity:
          (quota *
            (0.75 * left +
              (0.25 * ((c.weekly ?? left) + (c.fiveHour ?? left))) / 2)) /
          100,
        speed: (speed * 30000) / (30000 + (stats.duration ?? 30000)),
        preference: preferred ? 6 : 0,
        exploration: 4 / Math.sqrt(1 + stats.samples),
      }
      const score = Object.values(components).reduce((sum, v) => sum + v, 0)
      return {
        ...c,
        ...stats,

        components,
        score,
      }
    })
    .sort(
      (x, y) =>
        y.score - x.score ||
        order.indexOf(x.provider) - order.indexOf(y.provider),
    )
}

export function cloudCandidates(s, a, provider, capacity, catalog, task) {
  const model = provider === a.provider ? a.model || '' : ''
  const options = s.settings.routing.models?.[provider] || []
  const names = new Set([model, ...options.map((m) => m.name)])
  // A new automatic candidate needs either a positive project result or
  // both synthetic checks for this task. Other skills are evaluated separately.
  let defaultId
  if (catalog?.status === 'Ready' && tasks[task]) {
    const proven = new Set(
      s.usage
        .filter(
          (u) =>
            u.provider === provider &&
            u.task === task &&
            u.valid &&
            routeModel(u) &&
            (u.rating === 1 || (!u.rating && u.verdict === true)),
        )
        .map(routeModel),
    )
    defaultId = catalog.models.find((m) => m.default)?.id
    const seen = new Set()
    for (const b of s.benchmarks || []) {
      const id = routeModel(b)
      if (
        b.provider !== provider ||
        b.status !== 'Scored' ||
        !id ||
        seen.has(id)
      )
        continue
      seen.add(id)
      if (b.scores?.[task] === 1) proven.add(id)
    }
    for (const m of catalog.models) if (!m.deprecated&&proven.has(m.id)) names.add(m.id)
    if (defaultId && names.has(defaultId)) names.delete('')
  }
  return Array.from(names, (name) => ({
    provider,
    model: name,
    defaultId: name ? undefined : defaultId,
    ...capacity(name || defaultId || ''),
  }))
}
