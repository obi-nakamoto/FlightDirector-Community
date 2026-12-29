// Read-only view of dispatch. Never submit a job or expose saved prompts.
import { dispatchChoice, busyReason, providerRoom } from './dispatch.mjs'
import { agentPreviews } from './resources.mjs'
import { tasks, taskFor } from './learning.mjs'

const titles = {
  ...tasks,
  memory: 'Checking a lesson',
  probe: 'Connection test',
  publish: 'Publishing',
  benchmark: 'Benchmark',
}

export function flightSnapshot(
  engine,
  live,
  scenario = '',
  ready = () => true,
) {
  const { s, monitor } = engine
  const readings = monitor.data
  const reserve = s.settings.routing.reserve
  const simulation =
    Object.hasOwn(s.settings.enabled, scenario) && s.settings.enabled[scenario]
      ? scenario
      : ''
  const preview = simulation
    ? {
        ...readings,
        [simulation]: {
          ok: true,
          time: Date.now(),
          windows: [{ name: 'Weekly', used: 100 - reserve }],
        },
      }
    : readings
  const routes = simulation ? agentPreviews(s, preview, ready) : live

  function projectRoute(a, job, project, data) {
    if (!job) return data === readings ? live[a.id] : routes[a.id]
    if (job.kind === 'publish' || engine.usageReport(job))
      return { noModel: true, reason: 'This step runs without a model.' }
    try {
      if (!ready(a) && (!job.provider || job.attachment))
        throw Error('Hosted key required.')
      const { provider, model, defaultId, reason, busy } = dispatchChoice(
        s,
        data,
        job,
        a,
        project,
        job.prompt || '',
      )
      return { provider, model: model || defaultId, reason, busy }
    } catch (e) {
      return { reason: e.message }
    }
  }

  function row(a, job, running = false) {
    const project = job?.project && s.projects.find((p) => p.id === job.project)
    const task =
      job?.kind === 'signoff'
        ? 'Lead verification'
        : job && titles[taskFor(job, project)]
    const common = {
      agent: a.id,
      task,
      project: project?.id,
      kind: job?.kind,
      previous: job?.previous,
      after: job?.after,
    }
    if (running) {
      const benchmark = job.kind === 'benchmark'
      const record = benchmark
        ? s.benchmarks.find(
            (b) => b.time === job.started && b.provider === job.provider,
          )
        : job.dispatched &&
          s.usage.findLast((u) => u.job === job.id && u.agent === a.id)
      const routed = !!record || benchmark
      const phase = job.phase || (routed ? 'Model call' : 'Preparing')
      const reason = benchmark
        ? (record?.pace || 'Scheduled') +
          ' · Idle benchmark, one request for nine skills'
        : record?.reason ||
          (job.kind === 'publish' ? 'Approved release · No model call' : phase)
      return {
        ...common,
        status: 'Running',
        started: job.started,
        phase,
        provider: routed ? job.provider : undefined,
        requestedEffort: routed ? job.requestedEffort : undefined,
        model: routed
          ? record?.resolvedModel || job.model || record?.model
          : undefined,
        task: job.kind === 'signoff' ? task : titles[record?.task] || task,
        reason,
      }
    }
    const parked = job?.waiting && job.after > Date.now()
    const actual = projectRoute(a, job, project, readings)
    const projected = simulation
      ? projectRoute(a, job, project, preview)
      : actual
    const changed =
      actual.provider !== projected.provider || actual.model !== projected.model
    return {
      ...common,
      ...projected,
      blocked:
        job && !parked ? busyReason(s, job, a) || projected.busy : undefined,
      status: parked ? 'Waiting' : job ? 'Queued' : 'Idle',
      changed,
      from: changed ? actual.provider : undefined,
    }
  }
  const running = s.active.map((job) => row(engine.assignee(job), job, true))
  // Future dream rounds and quota waits do not hold up ready work.
  const now = Date.now()
  const queue = s.queue
    .map((j) => row(engine.assignee(j), j))
    .sort((x, y) => Math.max(now, x.after || 0) - Math.max(now, y.after || 0))
  const rows = s.agents.map((a) => {
    const jobs = queue.filter((j) => j.agent === a.id)
    const current = running.find((job) => job.agent === a.id) || jobs[0]
    return { ...(current || row(a)), pending: jobs.length }
  })
  const providers = Object.fromEntries(
    Object.keys(s.settings.enabled)
      .filter((k) => s.settings.enabled[k])
      .map((k) => [k, providerRoom(s, preview, k)]),
  )
  return { rows, queue, simulation, providers }
}
