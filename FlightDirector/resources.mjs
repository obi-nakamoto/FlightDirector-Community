import {claudeSnapshot,claudePlan,claudeGuard} from './setup.mjs'
import { rolesFor, routeForRole, stageRole } from './public/roles.mjs'
// Resource readings are volatile. Keep reports and CLI diagnostic output out of backups.
import { rank, cloudCandidates, taskFor, tasks } from './learning.mjs'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { totalmem } from 'node:os'
import { execute, ollama, localInfo, fitsAgy } from './providers.mjs'
export const defaults = {
  mode: 'cloud',
  reserve: 20,
  priority: 'balanced',
  models: {},
  model: '',
  allowUnknown: false,
}
export const freshFor = 10 * 60 * 1000
const pct = (x) => typeof x === 'number' && x >= 0 && x <= 100
function meter(name, used, reset) {
  if (!pct(used)) throw Error('Invalid quota reading')
  const t = typeof reset === 'string' ? Date.parse(reset) : reset * 1000
  return { name, used, reset: t > 0 ? t : null }
}
// Codex returns a legacy snapshot and a map of named limits. Only the
// shared bucket represents account usage. A separate model or feature may
// have its own five-hour window even on a weekly plan.
export function codexReading(r) {
  const shared = new Map(),
    separate = new Map()
  const main = r?.rateLimits
  const groups = r?.rateLimitsByLimitId || {}
  const primary = groups.codex || main
  function collect(snapshot, id) {
    if (!snapshot) return
    const account = id === 'codex'
    const dest = account ? shared : separate
    const add = (name, used, reset) => {
      const key = JSON.stringify([id, name])
      const w = meter(name, used, reset)
      if (!account) {
        w.limitId = id
        w.label = String(snapshot.limitName || id).slice(0, 100)
      }
      const other = dest.get(key)
      if (!other || w.used >= other.used) dest.set(key, w)
    }
    for (const w of [snapshot.primary, snapshot.secondary]) {
      if (!w) continue
      const mins = w.windowDurationMins
      const name =
        mins === 300
          ? '5 hours'
          : mins === 10080
            ? 'Weekly'
            : mins
              ? mins + ' min'
              : 'Current window'
      add(name, w.usedPercent, w.resetsAt)
    }
    if (
      snapshot.spendControlReached ||
      snapshot.rateLimitReachedType ||
      (account && r.ordinaryUsageAllowed === false)
    )
      add(account ? 'Account limit' : 'Usage limit', 100)
  }
  collect(main, main?.limitId || 'codex')
  for (const [key, snapshot] of Object.entries(groups)) collect(snapshot, key)
  const plan = primary?.planType || main?.planType
  const planLabel = {
    self_serve_business_prolite: 'Business Premium',
    plus: 'Plus',
    business: 'Business',
    team: 'Business',
    pro: 'Pro',
    prolite: 'Pro',
    promax: 'Pro',
  }[plan]
  const windows = [...shared.values()]
  const weeklyOnly =
    ['self_serve_business_prolite', 'pro', 'prolite', 'promax'].includes(
      plan,
    ) &&
    windows.some((w) => w.name === 'Weekly') &&
    !windows.some((w) => w.name === '5 hours')
  return {
    windows,
    additional: [...separate.values()],
    weeklyOnly,
    source: 'Codex app server' + (planLabel ? ' · ' + planLabel : ''),
  }
}
export function codexWindows(r) {
  return codexReading(r).windows
}
export function agyWindows(r) {
  return r.command.data.groups.flatMap((g) =>
    g.buckets.map((b) =>
      meter(
        g.name + ' · ' + b.window,
        100 -
          100 *
            (typeof b.remaining_fraction === 'number'
              ? b.remaining_fraction
              : NaN),
        b.reset_time,
      ),
    ),
  )
}
// Claude CLI labels have no year. Accept only a unique instant within
// this window, including across midnight and New Year. Never guess DST.
function claudeReset(label, name, at) {
  const match = label
    ?.trim()
    .match(
      /^(?:([a-z]{3}) (\d{1,2}) at )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(([^()]+)\)$/i,
    )
  if (!match || !/^(5 hours|Weekly)/.test(name)) return null
  const [, month, date, h, m = '00', period, zone] = match
  if (+h < 1 || +h > 12 || +m > 59 || (!month && name !== '5 hours'))
    return null
  const hour = (+h % 12) + (period.toLowerCase() === 'pm' ? 12 : 0)
  const duration = name === '5 hours' ? 5 : 168
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    })
    const parts = (t) =>
      Object.fromEntries(fmt.formatToParts(t).map((x) => [x.type, x.value]))
    const now = parts(at)
    const monthNum = (v) =>
      [
        'jan',
        'feb',
        'mar',
        'apr',
        'may',
        'jun',
        'jul',
        'aug',
        'sep',
        'oct',
        'nov',
        'dec',
      ].indexOf(v.toLowerCase())
    if (month && monthNum(month) < 0) return null
    const wall = (x) =>
      Date.UTC(+x.year, monthNum(x.month), +x.day, +x.hour, +x.minute)
    const start = Date.UTC(+now.year, monthNum(now.month), +now.day, hour, +m)
    const results = new Set()
    for (let d = 0; d <= Math.ceil(duration / 24); d++) {
      const local = start + d * 86400000
      for (const sample of [local - 86400000, local + 86400000]) {
        const candidate = local - (wall(parts(sample)) - sample)
        if (candidate <= at || candidate > at + duration * 3600000) continue
        const check = parts(candidate)
        if (wall(check) !== local) continue
        if (
          month &&
          (monthNum(check.month) !== monthNum(month) || +check.day !== +date)
        )
          continue
        results.add(candidate)
      }
    }
    return results.size === 1 ? [...results][0] : null
  } catch {
    return null
  }
}
export function claudeUsage(response, at = Date.now()) {
  if (response.is_error || response.total_cost_usd !== 0)
    throw Error('Unavailable Claude usage report')
  const windows = []
  for (const line of response.result.trim().split(/\r?\n\s*/)) {
    const m = line.match(
      /^(Current (?:session|week|month)[^:]{0,100}):\s*(\d+(?:\.\d+)?)% used\b/i,
    )
    if (!m) continue
    const resetLabel = line.match(/resets (.+)$/i)?.[1]?.slice(0, 100)
    const name =
      /^Current session$/i.test(m[1])
        ? '5 hours'
        : m[1].replace(/^Current week/i, 'Weekly')
    windows.push({
      ...meter(name, Math.min(100,+m[2])),
      resetLabel,
      reset: claudeReset(resetLabel, name, at),
    })
  }
  return windows
}
export function claudeWindows(limits) {
  const meters={five_hour:'5 hours',seven_day:'Weekly',spend_limit:'Spend limit'}
  const windows=[]
  for(const [k,w] of Object.entries(limits||{})){
    const name=Object.hasOwn(meters,k)?meters[k]:
      /^seven_day_[a-z0-9_]{1,40}$/.test(k)?'Weekly ('+k.slice(10)+')':null
    if(!name||!Number.isFinite(w?.used_percentage)||w.used_percentage<0)continue
    windows.push(meter(name,Math.min(100,w.used_percentage),w.resets_at))
  }
  return windows
}
export function readCodex() {
  return new Promise((resolve, reject) => {
    const p = spawn('codex', ['app-server', '--stdio'], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    })
    const stop = () => {
      clearTimeout(timer)
      p.kill()
      reject(Error('Codex quota not available'))
    }
    const timer = setTimeout(stop, 12000)
    p.once('error', stop)
    p.once('close', () => {
      clearTimeout(timer)
      reject(Error('No reply'))
    })
    p.stdin.on('error', () => {})
    const send = (id, method, params) =>
      p.stdin.write(JSON.stringify({ id, method, params }) + '\n')
    createInterface({ input: p.stdout }).on('line', (line) => {
      try {
        const r = JSON.parse(line)
        if (r.id === 1 && !r.error) {
          send(undefined, 'initialized', {})
          send(2, 'account/rateLimits/read', {
            excludeResetCreditDetails: true,
          })
        }
        if (r.id === 2) {
          resolve(codexReading(r.result))
          clearTimeout(timer)
          p.kill()
        }
      } catch {
        stop()
      }
    })
    send(1, 'initialize', {
      clientInfo: { name: 'flight_director', version: '1.1.0' },
    })
  })
}
export async function localInventory() {
  const { models } = await ollama('tags')
  const list = []
  for (const m of models
    .filter((m) => !m.remote_host && !m.remote_model && m.size > 0)
    .slice(0, 50)) {
    try {
      const info = await localInfo(m.name)
      const context =
        info.serving_context_length || m.details?.context_length || 8192
      list.push({
        name: m.name,
        size: m.size,
        context: Math.min(16384, context),
        safe: m.size < totalmem() * 0.65 && context >= 4096,
      })
    } catch {}
  }
  return list.sort((a, b) => a.size - b.size)
}
export function localChoice(r, o) {
  if (
    ['cloud', 'assigned'].includes(o.mode) ||
    !r?.Ollama?.ok ||
    Date.now() - r.Ollama.time > freshFor
  )
    return null
  const models = r.Ollama.models.filter((m) => m.safe)
  return o.model
    ? models.find((m) => m.name === o.model)
    : models.find((m) => m.name === 'qwen3.5:4b') || models[0]
}
export function status(q, reserve, at = Date.now()) {
  if(q?.claude){
    const guard=claudeGuard(q,reserve,at,freshFor)
    if(guard)return guard
  }
  const windows = q?.windows || []
  const used = Math.max(0, ...windows.map((w) => w.used),
    ...(q?.claude?q.extra||[]:[]).map(([,used,end])=>end>at?used:0))
  if (
    !q?.ok ||
    !windows.length ||
    at - q.time > freshFor ||
    windows.some((w) => w.reset && w.reset <= at)
  )
    return { state: 'Unknown' }
  const leftFor = (re) => {
    const matching = windows.filter((w) => re.test(w.name))
    return matching.length
      ? 100 - Math.max(...matching.map((w) => w.used))
      : null
  }
  return {
    weekly: leftFor(/weekly|seven.day|7.day/i),
    fiveHour: leftFor(/5\s*h|five.hour/i),
    state: 100 - used <= reserve ? 'Reserved' : 'Available',
    ...(q.claude&&windows.every(w=>w.used<used)?{limitedByPrior:true}:{}),
    left: 100 - used,
  }
}
// A rejected request overrides a previously healthy quota snapshot. Only a new,
// healthy reading after the cooldown can re-enable that provider.
export function capacity(s, readings, key, model = '', at = Date.now()) {
  const q = readings[key]
  const account = status(q, s.settings.routing.reserve, at)
  const specific = model && q?.additional?.filter((w) => w.limitId === model)
  const current =
    account.state === 'Available' && specific?.length
      ? status(
          { ...q, windows: q.windows.concat(specific) },
          s.settings.routing.reserve,
          at,
        )
      : account
  if (q?.weeklyOnly && current.fiveHour == null && current.weekly != null)
    current.weeklyOnly = true
  const hold = s.holds?.[key]
  if (
    hold &&
    (current.state !== 'Available' || readings[key].time < hold.until)
  )
    return { state: 'Cooling down', until: hold.until }
  return current
}
export class WaitingForQuota extends Error {}
// Only IDs actually seen and later absent from two successful lists are retired.
// Never rewrite a profile, a queued prompt or a fixed connection.
// Match the verified live list to its saved owner without exposing the account in the UI.
export const catalogOwner=Symbol('verified catalog owner')
function retired(s,k,id,readings){
  const stored=s.modelScout?.providers[k],live=readings.catalog?.[k]
  return !!id && stored && !live?.freshOnly && stored.scope===live?.[catalogOwner] &&
    stored.rows.some(row=>row.id===id&&row.retired)
}
export function choose(s, r, job, agent, p, prompt) {
  const role = stageRole[job.kind]
  const a = routeForRole(agent, role)
  const auto=p?.self&&p.improvement?.adaptive
  if(auto&&(a.connection||s.settings.routing.mode!=='cloud'||s.settings.routing.allowUnknown))
    throw Error('Review cloud routing before resuming this investigation.')
  const o = s.settings.routing,
    test = job.kind === 'probe'
  const task = taskFor(job, p)
  const need =
    Math.ceil(Buffer.byteLength(prompt) / 2) +
    (['develop', 'lead', 'check', 'signoff'].includes(job.kind) ? 4096 : 1600)
  // A subscription retry can outlive the enabled or installed providers.
  // Keep its request parked without overriding the selected route.
  const retry = !test && (job.waiting || job.previous || job.reviewHash)
  const Unavailable = retry ? WaitingForQuota : Error
  // Attachments are exclusive. Provider tests have a separate, explicit target.
  if (a.connection && (!test || job.attachment)) {
    const c = a.connection,
      local = c.kind === 'local'
    if (!local && c.kind !== 'hosted') throw Error('Invalid model attachment.')
    if (local && o.mode === 'cloud')
      throw new Unavailable(
        'Cloud only blocks this local model. Change the agent connection or workspace policy.',
      )
    if (
      !local &&
      (o.mode === 'local' || (o.mode === 'auto' && job.kind === 'dream'))
    )
      throw new Unavailable(
        'This task requires local inference. The hosted connection is paused.',
      )
    const m = local ? localChoice(r, { mode: 'local', model: c.model }) : null
    if (local && (!m || m.context < need))
      throw new Unavailable(
        'Assigned Ollama model is unavailable or the task exceeds its context. No fallback was used.',
      )
    const fixed = {
      provider: local ? 'Ollama' : 'Hosted',
      model: c.model,
      context: m?.context,
      state: 'Available',
    }
    const candidates = rank(s, task, a, [fixed])
    return {
      ...candidates[0],
      fixed: true,
      reason: 'Assigned to ' + a.name + ' · ' + c.model,
      task,
      candidates,
    }
  }
  if (job.attachment || (test && job.provider === 'Hosted'))
    throw Error('Select an attached model first.')
  if (
    test &&
    job.provider === 'Ollama' &&
    ['cloud', 'assigned'].includes(o.mode)
  )
    throw Error('Workspace local testing is disabled.')
  const hard =
    p &&
    (p.self || p.round > 0 || p.deploy) &&
    ['develop', 'check', 'security', 'signoff', 'release'].includes(job.kind)
  const only =
    o.mode === 'local' ||
    (job.kind === 'dream' && o.mode === 'auto') ||
    (test && job.provider === 'Ollama')
  // A selected model wins over scores. A quota fallback never changes the profile.
  const manual = !!a.model && !test && !only
  const strict = manual && a.allowSwitch === false
  const missing = manual && retired(s,a.provider,a.model,r)
  if(missing&&strict)throw new WaitingForQuota('This model is no longer listed. Choose another in Agents or allow switching.')
  if (manual && !s.settings.enabled[a.provider])
    throw new Unavailable(
      'The selected cloud provider is disabled. Choose another model or enable it in Settings.',
    )
  const fallback = strict ? null : localChoice(r, o)
  const locals =
    fallback && (!test || job.provider === 'Ollama')
      ? (o.model || test
          ? [fallback]
          : [
              fallback,
              ...r.Ollama.models.filter(
                (m) => m.name !== fallback.name && m.safe,
              ),
            ]
        )
          .filter((m) => m.context >= need)
          .map((m) => ({
            provider: 'Ollama',
            model: m.name,
            context: m.context,

            state: 'Available',
          }))
      : []
  if (only && !locals.length)
    throw new Unavailable(
      'This task needs an available local model with enough context. Check Usage and routing settings.',
    )
  const { enabled } = s.settings
  const tooLarge =
    !only &&
    (test ? job.provider === 'Antigravity' : enabled.Antigravity) &&
    !fitsAgy(prompt)
  if (
    tooLarge &&
    ((strict && a.provider === 'Antigravity') ||
      (test && job.provider === 'Antigravity'))
  )
    throw new Unavailable(
      'Request too large for the selected Antigravity model. Choose another cloud model or allow switching.',
    )
  const cloud = only
    ? []
    : Object.keys(enabled)
        .filter((k) => (test ? k === job.provider : enabled[k]))
        .filter((k) => !tooLarge || k !== 'Antigravity')
        .flatMap((k) => {
          const list = cloudCandidates(
            s,
            missing ? {...a,model:''} : a,
            k,
            (name) => capacity(s, r, k, name),
            r.catalog?.[k],
            task,
          ).filter(c=>test||!retired(s,k,c.model||c.defaultId,r))
          if (strict)
            return list.filter(
              (c) => c.provider === a.provider && c.model === a.model,
            )
          return test ? list.slice(0, 1) : list
        })
  const routes = job.kind === 'develop' ? job : {}
  const floor=Math.max(30,o.reserve+10)
  const choices = [...locals,...cloud].filter(c=>
    (!auto||c.provider!=='Ollama'&&c.weekly>floor&&c.fiveHour>floor&&c.left>floor)&&
    !routes.timedOut?.some(t=>t.provider===c.provider &&
      (!t.model || !(c.model || c.defaultId) || t.model===(c.model || c.defaultId))) &&
    (!routes.stay || (routes.stay.provider===c.provider && routes.stay.model===c.model)))
  if (routes.timedOut?.length && (!choices.length || routes.timedOut.length>=3))
    throw Error('Automatic retries stopped after a timeout. Your files are saved. Resume to try again.')
  const candidates = rank(s, task, a, choices)
  const local = candidates.find((x) => x.provider === 'Ollama')
  const available = candidates.filter(
    (x) => x.provider !== 'Ollama' && x.state === 'Available',
  )
  const unknown = candidates.filter(
    (x) =>
      x.provider !== 'Ollama' &&
      x.state === 'Unknown' &&
      !missing && !r[x.provider]?.blocked && (o.allowUnknown || test) &&
      !r[x.provider]?.missing,
  )
  const eligible = available.length ? available : unknown
  const winner = eligible[0]
  const returnKey = a.returnTo?.[job.kind]
  const recovered =
    !test &&
    available.find(
      (x) =>
        x.provider === returnKey &&
        x.model ===
          (a.returnModel?.[job.kind] ??
            (returnKey === a.provider ? a.model : '')),
    )
  // A clear miss can guide the first assignment. Never use a stale test
  // to move work off the device or override reviewed local performance.
  const recent = Date.now() - 30 * 86400000
  const early =
    !hard &&
    local &&
    !local.judged &&
    local.benchmark === 0 &&
    local.benchmarkTime >= recent &&
    winner?.benchmark === 1 &&
    winner.benchmarkTime >= recent &&
    winner.left >= Math.max(s.settings.benchmark.floor, o.reserve + 10) &&
    winner.score > local.score &&
    winner.quality >= 0.75 &&
    o.priority !== 'economy'
  // High-stakes tasks require stronger local evidence.
  const weak =
    local &&
    local.judged >= 3 &&
    local.quality < 0.56 &&
    available.length &&
    winner.score > local.score + 4
  const proven =
    local &&
    local.judged >= 4 &&
    local.quality >= 0.8 &&
    local.score > winner?.score
  const useLocal =
    local && (only || !winner || (hard ? proven : !weak && !early))
  const pinned =
    manual &&
    eligible.find((c) => c.provider === a.provider && c.model === a.model)
  const selected =
    pinned ||
    (manual ? winner || local : useLocal ? local : recovered || winner)
  if (!selected) {
    if (retry) throw new WaitingForQuota('Waiting for an eligible provider.')
    if (tooLarge && !candidates.length)
      throw Error(
        'Request too large for Antigravity. Enable a cloud model with more input space.',
      )
    if (
      !test &&
      candidates.some(
        (x) =>
          !r[x.provider]?.missing &&
          ['Reserved', 'Cooling down', 'Unknown'].includes(x.state),
      )
    )
      throw new WaitingForQuota(
        'No eligible provider yet. Atlas will resume when capacity returns.',
      )
    if (
      !candidates.length ||
      !candidates.some(
        (x) =>
          x.state === 'Available' ||
          (x.state === 'Unknown' && (o.allowUnknown || test)),
      )
    )
      throw Error(
        'No eligible provider. Check subscription reserves and missing readings in Usage.',
      )
    throw Error('No eligible subscription. Check Usage.')
  }
  const restored = !!recovered && selected === recovered
  const reason =
    tooLarge && a.provider === 'Antigravity'
      ? 'Full request exceeds the Antigravity input budget · temporary route to ' +
        selected.provider
      : restored
        ? 'Original provider restored'
        : pinned
          ? (a === agent ? 'Agent selection' : role + ' selection') +
            ' · ' +
            pinned.provider +
            ' · ' +
            pinned.model
          : manual
            ? 'Temporary route · ' +
              a.provider +
              ' / ' +
              a.model +
              ' unavailable'
            : test
              ? 'Explicit connection test'
              : (selected === local
                  ? only
                    ? 'Local only'
                    : hard && proven
                      ? 'Proven local results'
                      : hard
                        ? 'Local · protecting quota'
                        : 'Local first'
                  : early
                    ? 'Stronger benchmark with quota to spare'
                    : weak
                      ? 'Better reviewed results'
                      : hard
                        ? 'Specialist task'
                        : ['cloud', 'assigned'].includes(o.mode)
                          ? 'Cloud mode'
                          : 'Local context or availability') +
                ' · ' +
                (selected.resolved || selected.model || 'provider default') +
                ' · ' +
                (selected.samples
                  ? selected.samples +
                    (selected.samples === 1 ? ' prior call' : ' prior calls')
                  : 'no project results') +
                (selected.benchmark == null
                  ? ''
                  : ' · benchmark ' +
                    Math.round(selected.benchmark * 100) +
                    '%') +
                (selected.left == null
                  ? ''
                  : ' · ' + Math.round(selected.left) + '% left')
  return {
    ...selected,
    pinned: !!pinned,
    recovered: restored,
    reason,
    task,
    candidates,
  }
}

// Compare named cloud models independently of manual pins and dispatch bonuses.
// The roster uses the same evidence and capacity calculations as live work.
export function roleRecommendations(s, readings) {
  const candidates = []
  let listed = 0
  for (const [provider, enabled] of Object.entries(s.settings.enabled)) {
    const catalog = readings.catalog?.[provider]
    if (!enabled || catalog?.status !== 'Ready') continue
    const ids = new Set(catalog.models.filter(m=>!m.deprecated).map((m) => m.id))
    for (const m of s.settings.routing.models?.[provider] || []) ids.add(m.name)
    listed += ids.size
    for (const model of ids) {
      if(retired(s,provider,model,readings)||catalog.models.some(m=>m.id===model&&m.deprecated))continue
      const q = capacity(s, readings, provider, model)
      if (q.state === 'Available' && (q.weekly != null || q.fiveHour != null))
        candidates.push({ provider, model, ...q, index: candidates.length })
    }
  }
  function recommend(a, role) {
    if (a.connection) return { status: 'Fixed connection' }
    if (s.settings.routing.mode === 'local') return { status: 'Local only' }
    const skills = Object.keys(tasks).filter((task) => stageRole[task] === role)
    if (!listed) return { status: 'Waiting for model lists' }
    if (!candidates.length)
      return { status: 'No available quota reading above reserve' }
    const entries = candidates.map(({ index, ...c }) => ({
      ...c,
      score: 0,
      points: { performance: 0, quota: 0, speed: 0 },
      results: [],
    }))
    for (const task of skills) {
      // Use the same role-specific history, including twice the weight for this
      // agent's reviewed work. A saved provider and exploration are not evidence.
      const ratings = rank(s, task, a, candidates)
      for (const row of ratings) {
        const entry = entries[row.index]
        const { performance, capacity: quota, speed } = row.components
        entry.points.performance += performance / skills.length
        entry.points.quota += quota / skills.length
        entry.points.speed += speed / skills.length
        entry.score += (performance + quota + speed) / skills.length
        const { benchmark, judged, passed, agentJudged, agentPassed, samples } =
          row
        entry.results.push({
          task,
          benchmark,
          judged,
          passed,
          agentJudged,
          agentPassed,
          samples,
        })
      }
    }
    const qualified = entries
      .filter((c) => c.results.some((x) => x.benchmark === 1 || x.passed > 0))
      .sort(
        (l, r) =>
          r.score - l.score ||
          r.left - l.left ||
          l.model.localeCompare(r.model),
      )
    if (!qualified.length)
      return { status: 'Awaiting benchmark or project evidence' }
    return { count: qualified.length, picks: qualified.slice(0, 2) }
  }
  return Object.fromEntries(
    s.agents.map((a) => [
      a.id,
      Object.fromEntries(rolesFor(a).map((role) => [role, recommend(a, role)])),
    ]),
  )
}

export function agentPreviews(s, r, ready = () => true) {
  return Object.fromEntries(
    s.agents.map((a) => {
      const kind =
        a.role === 'Chief'
          ? 'chat'
          : Object.keys(stageRole).find((k) => stageRole[k] === a.role)
      try {
        if (!ready(a))
          throw Error('Re-enter the hosted API key for this agent.')
        const d = choose(
          s,
          r,
          { kind },
          a,
          { round: 0, deploy: kind === 'release' },
          '',
        )
        return [
          a.id,
          {
            provider: d.provider,
            model: d.model || d.resolved,
            reason: d.reason,
          },
        ]
      } catch (e) {
        return [a.id, { reason: e.message }]
      }
    }),
  )
}
export function preview(s, r, ready = () => true) {
  return Object.entries(tasks).map(([task, title]) => {
    const team = s.agents.filter(
      (a) =>
        task === 'dream' || rolesFor(a).includes(stageRole[task] || 'Chief'),
    )
    if (!team.length) team.push(s.agents[0])
    const job = { kind: task === 'repair' ? 'develop' : task }
    const project = {
      round: task === 'repair' ? 1 : 0,
      deploy: task === 'release',
    }
    const [first, ...alternatives] = team.map((agent) => {
      const info = { agent: agent.name, agentId: agent.id }
      try {
        if (!ready(agent))
          throw Error('Re-enter the hosted API key for this agent.')
        const { provider, model, reason, candidates } = choose(
          s,
          r,
          job,
          agent,
          project,
          '',
        )
        return { ...info, provider, model, reason, candidates }
      } catch (e) {
        return { ...info, reason: e.message, candidates: [] }
      }
    })
    return { task, title, ...first, alternatives }
  })
}
export class Monitor {
  polling = 0
  constructor(engine, installed, notify) {
    this.engine = engine
    this.installed = installed
    this.notify = notify
    this.data = {}
    this.warned = {}
  }
  set(k, value) {
    if (k!=='Claude' && value.ok && this.data[k]?.ok && this.data[k].time > value.time) return
    this.data[k] = value
    const st = status(value, this.engine.s.settings.routing.reserve)
    if (st.state === 'Reserved' && !this.warned[k]) {
      this.warned[k] = true
      this.engine.log(
        this.engine.chief.name + ' reserved ' + k,
        st.left.toFixed(1) + '% remaining. Automatic requests paused.',
        '',
        true,
      )
      this.engine.save()
    }
    if (
      st.state === 'Available' &&
      capacity(this.engine.s, this.data, k).state === 'Available'
    ) {
      if (this.engine.s.holds?.[k] || this.warned[k]) {
        delete this.engine.s.holds[k]
        this.engine.log(
          k + ' is available again',
          'Normal routing resumes at the next eligible step.',
        )
        this.engine.save()
      }
      this.warned[k] = false
    }
    this.engine.checkDevelopment?.(k)
    this.engine.wakeWaiting()
    this.notify()
  }
  claude(windows, time = Date.now(), source = 'Claude Code') {
    if(windows.length)this.readClaude({windows,time,source})
  }
  readClaude(value){
    const next=claudeSnapshot(value,this.data.Claude,freshFor)
    if(next)this.set('Claude',next)
  }
  async poll(k) {
    this.polling++
    try {
      return await this.readUsage(k)
    } finally {
      this.polling--
    }
  }
  async readUsage(k) {
    const time = Date.now()
    try {
      if (k === 'Ollama') {
        if (this.engine.s.settings.routing.mode === 'cloud') return
        const models = await localInventory()
        if (this.engine.s.settings.routing.mode === 'cloud') return
        this.set(k, { ok: true, time, models })
        return
      }
      if (!this.installed[k]) throw Error()
      if (k === 'Codex') {
        const reading = await readCodex()
        if (!reading.windows.length) throw Error('No shared Codex reading')
        this.set(k, { ...reading, ok: true, time })
        return
      }
      if(k==='Claude'){
        const result=await claudePlan((args,ms)=>execute('claude',args,'',this.engine.dir,ms),claudeUsage,claudeWindows)
        this.readClaude({time,source:'Claude Code',...result})
        return
      }
      const raw = await execute('agy', ['usage', '--json'], '', this.engine.dir, 14000)
      const windows = agyWindows(JSON.parse(raw))
      if (!windows.length) throw Error()
      this.set(k, {
        ok: true,
        windows,
        time,
        source: 'Antigravity CLI',
      })
    } catch {
      if(k==='Claude')return this.readClaude({time,issue:'status',missing:!this.installed[k]})
      this.set(k, {
        ...this.data[k],
        ok: false,
        missing: k !== 'Ollama' && !this.installed[k],
      })
    }
  }
  refresh() {
    if (!this.pending)
      this.pending = Promise.all(
        ['Ollama', 'Codex', 'Claude', 'Antigravity'].map((k) => this.poll(k)),
      ).finally(() => (this.pending = null))
    return this.pending
  }
}

export function report(s, data) {
  const o = s.settings.routing,
    local = localChoice(data, o)
  return [
    local
      ? 'I can run routine tasks locally on ' + local.name + '.'
      : o.mode === 'assigned'
        ? 'Only agents with an assigned Ollama model can run locally.'
        : 'Local processing is unavailable or disabled.',
    ...Object.keys(s.settings.enabled).map((k) => {
      const q = data[k],
        st = capacity(s, data, k)
      if (st.state === 'Cooling down')
        return k + ' · Usage limit reached. Waiting for a fresh reading.'
      if (st.guarded)return k+' · Reserve reached. Refresh both limits.'
      if (st.state === 'Unknown')
        return k + ' · No current subscription reading.'
      return (
        k +
        ' · ' +
        q.windows
          .concat(q.additional || [])
          .map(
            (w) =>
              (w.label ? w.label + ' · ' : '') +
              w.name +
              ' ' +
              (100 - w.used).toFixed(1) +
              '% left' +
              (w.reset
                ? ' (resets ' + new Date(w.reset).toLocaleString() + ')'
                : w.resetLabel
                  ? ' (resets ' + w.resetLabel + ')'
                  : ''),
          )
          .join(', ') +
        (st.limitedByPrior?' · Earlier limit still applies at '+st.left.toFixed(1)+'% left':'')+
        (st.weekly == null ? ' · Weekly not reported' : '') +
        (st.weeklyOnly
          ? ' · Weekly plan, no shared 5-hour limit'
          : st.fiveHour == null
            ? ' · 5 hours not reported'
            : '') +
        (st.state === 'Reserved' ? ' · Reserved' : '')
      )
    }),
    'I protect the last ' +
      o.reserve +
      '% in every reported window. I use the lowest remaining allowance for each provider.',
  ].join('\n')
}
