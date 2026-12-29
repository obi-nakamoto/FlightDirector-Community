import { hostedCall, longPost } from './connections.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { join, delimiter } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'

const bins = { Codex: 'codex', Claude: 'claude', Antigravity: 'agy' }
process.env.PATH = [
  process.env.PATH,
  join(homedir(), '.local', 'bin'),
  '/opt/homebrew/bin',
  '/usr/local/bin',
].join(delimiter)
export function discover() {
  return Object.fromEntries(
    Object.entries(bins).map(([name, bin]) => {
      const r = spawnSync(
        process.platform === 'win32' ? 'where' : 'which',
        [bin],
        { encoding: 'utf8', timeout: 2000 },
      )
      return [name, r.status === 0]
    }),
  )
}
// Only consider CLI failures or explicit provider error events. Never match generated code.
export function quotaError(value) {
  const message = typeof value === 'string' ? value : value?.message || ''
  if (value?.code === 'FD_QUOTA') return value
  const text = [value?.code, value?.status, value?.statusCode, message]
    .join(' ')
    .replace(/[_-]/g, ' ')
  if (
    /\b(?:context (?:window|length|limit)|prompt too long|maximum tokens|invalid api key|unauthorized)\b/i.test(
      text,
    )
  )
    return null
  if (
    !/\b(?:429|too many requests|resource exhausted|insufficient quota|rate limit(?:ed| exceeded| reached)?|(?:usage|weekly|session|subscription|message|credit|spending) limit (?:exceeded|reached|exhausted)|quota (?:exceeded|exhausted|reached)|(?:hit|reached|exceeded|exhausted) (?:the |your |its |a )?(?:(?:\w+) ){0,4}(?:limit|quota)|out of (?:credits|quota)|no remaining quota)\b/i.test(
      text,
    )
  )
    return null
  const retry = message.match(
    /retry[ -]after["':=\s]+(\d+)\s*(ms|seconds?|s|minutes?|m)?/i,
  )
  const seconds = retry
    ? Number(retry[1]) *
      (retry[2] === 'ms' ? 0.001 : retry[2]?.startsWith('m') ? 60 : 1)
    : 0
  return Object.assign(Error('Provider usage limit reached'), {
    code: 'FD_QUOTA',
    retryMs: Math.min(seconds * 1000, 86400000),
  })
}

function providerFailure(output) {
  for (const line of output.trim().split('\n').reverse()) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    const result = event.event === 'result' ? event.result : event
    if (
      event.type === 'rate_limit_event' &&
      event.rate_limit_info?.status === 'rejected'
    )
      return quotaError('rate limit reached')
    if (
      result &&
      (result.is_error ||
        result.status === 'ERROR' ||
        ['turn.failed', 'error'].includes(event.type))
    ) {
      const err = quotaError(
        JSON.stringify(
          result.error ||
            result.message ||
            result.result ||
            result.errors ||
            '',
        ),
      )
      if (err) return err
      const detail=result.error?.message || result.message || result.error || result.result
      if (typeof detail==='string' && /^(?:request timed out|deadline exceeded|time limit reached|model timed out)[.!]?$/i.test(detail))
        return Object.assign(Error('Model timed out'),{code:'ETIMEDOUT'})
    }
  }
}

export function claudeReserveEvent(event,reserve) {
  const w=event?.rate_limit_info
  if (event?.type!=='rate_limit_event' || !w) return
  if (w.status==='rejected') return quotaError('Usage limit reached')
  if (['five_hour','seven_day'].includes(w.rateLimitType) &&
      Number.isFinite(w.utilization) && w.utilization<=1 && 100*w.utilization>=100-reserve)
    return Object.assign(Error('Reserve reached'),{
      code:'FD_QUOTA',reading:true,window:{[w.rateLimitType]:{used_percentage:100*w.utilization,resets_at:w.resetsAt}}
    })
}

export function execute(file, args, input, cwd, ms, signal, reserve) {
  return new Promise((resolve, reject) => {
    let stdout = '',
      stderr = '',
      problem
    const env = { ...process.env }
    if (Object.values(bins).includes(file)) {
      for (const k of Object.keys(env)) if (k.startsWith('FD_')) delete env[k]
    }
    const p = spawn(file, args, { cwd, env, windowsHide: true, stdio: 'pipe' })
    const stop = (msg) => {
      problem = msg
      p.kill('SIGKILL')
    }
    const abort = () => stop('Stopped by operator')
    if (signal?.aborted) abort()
    signal?.addEventListener('abort', abort)
    // Node clamps infinite delays to 1 ms.
    const timer = ms === null ? null : setTimeout(() => stop('Time limit reached'), ms)
    let cursor = 0
    p.stdout.setEncoding('utf8').on('data', (x) => {
      stdout += x
      if (stdout.length > 5000000) return stop('Output too large')
      if (reserve && file===bins.Claude) {
        let end
        while ((end=stdout.indexOf('\n',cursor))>=0) {
          const line=stdout.slice(cursor,end)
          cursor=end+1
          let event
          try {event=JSON.parse(line)} catch {continue}
          const limit=claudeReserveEvent(event,reserve())
          if(limit)return stop(limit)
        }
      }
    })
    p.stderr.setEncoding('utf8').on('data', (x) => {
      stderr = (stderr + x).slice(-2000)
    })
    p.stdin.on('error', () => {})
    p.on('error', (e) => (problem = e.message))
    p.on('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (!problem && code !== 0 && Object.values(bins).includes(file)) {
        const limit =
          providerFailure(stdout) ||
          quotaError(stderr) ||
          (!stdout.trimStart().startsWith('{') && quotaError(stdout))
        if (limit) return reject(limit)
      }
      if (problem instanceof Error) return reject(problem)
      if (problem || code !== 0)
        reject(
          Error(
            problem || stderr.trim() || stdout.slice(-700) || file + ' failed',
          ),
        )
      else resolve(stdout)
    })
    p.stdin.end(input)
  })
}

export function decode(provider, output) {
  if (provider === 'Codex') {
    const events = output
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const done = events.findLast((e) => e.type === 'turn.completed')
    const answer = events.findLast(
      (e) => e.item?.type === 'agent_message' && e.type === 'item.completed',
    )
    if (!answer || !done)
      throw providerFailure(output) || Error('No complete response from Codex')
    return {
      body: answer.item.text,
      usage: done.usage,
      model: done.model || events.findLast((x) => x.model)?.model,
    }
  }
  if (provider === 'Claude' && output.trim().split('\n').length > 1) {
    const events = output
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
    const result = events.findLast((e) => e.type === 'result')
    if (!result || result.is_error) {
      const limit = providerFailure(output)
      if (limit) throw limit
      if (!result) throw Error('No final response from Claude')
    }
    const limits = { ...result.rate_limits }
    for (const e of events) {
      const w = e.rate_limit_info
      if (
        e.type === 'rate_limit_event' &&
        ['five_hour', 'seven_day'].includes(w?.rateLimitType) &&
        Number.isFinite(w.utilization)
      ) {
        limits[w.rateLimitType] = {
          used_percentage: 100 * w.utilization,
          resets_at: w.resetsAt,
        }
      }
    }
    const parsed=decode('Claude',JSON.stringify(result))
    return {...parsed,limits,model:parsed.model||
      (parsed.reported===undefined?events.findLast(x=>x.type==='assistant'&&x.message?.model)?.message.model:undefined)}
  }
  const r =
    provider === 'Antigravity'
      ? output
          .trim()
          .split('\n')
          .map((x) => JSON.parse(x))
          .findLast((e) => e.event === 'result')?.result
      : JSON.parse(output)
  if (!r)
    throw (
      providerFailure(output) || Error('Incomplete response from ' + provider)
    )
  if (r.is_error || (r.status && r.status !== 'SUCCESS'))
    throw (
      providerFailure(output) ||
      Error(r.error?.message || r.error || r.result || r.status)
    )
  // Validate for display separately. Filtering must never turn a mixed report into a single result.
  const keys=provider==='Claude'&&Object.hasOwn(r,'modelUsage')
    ? (r.modelUsage && typeof r.modelUsage==='object' && !Array.isArray(r.modelUsage) ? Object.keys(r.modelUsage) : [])
    : null
  const reported=keys?.filter(x=>/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/.test(x) ||
    /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,155}\[1m\]$/.test(x))
  return {
    body: r.result ?? r.response,
    ...(reported?{reported}:{}),
    model: reported?(keys.length===1?reported[0]:undefined):r.model,
    usage: r.usage,
    cost: r.total_cost_usd,
  }
}
// The Antigravity CLI can silently discard the task at the end of large
// stream-json inputs. Budget the actual UTF-8 wire representation, not tokens.
export const agyInput = (prompt) =>
  JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n'
export const fitsAgy = (prompt) => Buffer.byteLength(agyInput(prompt)) <= 180000
// Only explicit catalog levels are forwarded. A model switch must never
// carry the old model's unsupported flag into a different CLI.
export const validEffort = (value) =>
  [
    'none',
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
    'ultra',
    'persistent',
  ].includes(value)
export function effortArgs(provider, effort) {
  if (!effort) return []
  if (!validEffort(effort)) throw Error('Invalid reasoning effort.')
  if (provider === 'Codex')
    return ['-c', 'model_reasoning_effort="' + effort + '"']
  if (provider === 'Claude') return ['--effort', effort]
  return []
}
export async function call(agent, prompt, ms, signal, key, reserve) {
  if (agent.provider === 'Antigravity' && !fitsAgy(prompt))
    throw Error(
      'Request too large for Antigravity. Select a different cloud model or enable switching.',
    )
  if (agent.provider === 'Hosted')
    return hostedCall(agent, prompt, ms, signal, key)
  if (agent.provider === 'Ollama') return localCall(agent, prompt, ms, signal)
  const dir = mkdtempSync(join(tmpdir(), 'fd-model-'))
  try {
    const name = agent.provider
    const args =
      name === 'Codex'
        ? [
            'exec',
            '--ignore-user-config',
            '--skip-git-repo-check',
            '--ephemeral',
            '--sandbox',
            'read-only',
            '--json',
          ]
        : name === 'Claude'
          ? [
              '-p',
              '--tools',
              '',
              '--strict-mcp-config',
              '--no-session-persistence',
              '--verbose',
              '--output-format',
              'stream-json',
            ]
          : [
              '--sandbox',
              '--mode',
              'plan',
              '--disable-slash-commands',
              '--input-format',
              'stream-json',
              '--output-format',
              'stream-json',
            ]
    if (agent.requestedEffort)
      args.push(...effortArgs(name, agent.requestedEffort))
    else if (
      !agent.effortManaged &&
      [
        'lead',
        'chat',
        'research',
        'triage',
        'probe',
        'dream',
        'benchmark',
      ].includes(agent.task)
    ) {
      if (name === 'Codex') args.push('-c', 'model_reasoning_effort="low"')
      // Antigravity model IDs encode the effort. Older Haiku models lack an effort flag.
      else if (
        !agent.model ||
        (name === 'Claude' && !/^claude-haiku-4/.test(agent.model))
      )
        args.push('--effort', 'low')
    }
    if (agent.model) args.push('--model', agent.model)
    if (name === 'Codex') args.push('-')
    const input = name === 'Antigravity' ? agyInput(prompt) : prompt
    const out = await execute(bins[name], args, input, dir, ms, signal, reserve)
    return decode(name, out)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function ollama(op, body, signal, request=fetch) {
  const res = await request('http://127.0.0.1:11434/api/' + op, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: signal || AbortSignal.timeout(3000),
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok)
    throw Error(
      'Ollama ' +
        op +
        ' failed (' +
        res.status +
        '). Check model availability.',
    )
  return res.json()
}
export async function localInfo(model) {
  const info = await ollama('show', { model })
  if (
    info.remote_host ||
    info.remote_model ||
    /(?:-|:)cloud$/i.test(model) ||
    !info.details?.format ||
    !info.capabilities?.includes('completion')
  )
    throw Error('A local completion model is required.')
  return info
}
export async function localCall(a, prompt, ms, signal) {
  const info = await localInfo(a.model)
  const r = await ollama(
    'chat',
    {
      model: a.model,
      stream: false,
      format: 'json',
      keep_alive: '5m',
      ...(info.capabilities.includes('thinking') ? { think: false } : {}),
      options: {
        temperature: a.task === 'dream' ? 0.72 : 0.15,
        num_ctx: a.context,
        num_predict:
          a.task === 'benchmark'
            ? 300
            : ['develop', 'lead', 'check', 'signoff'].includes(a.task)
              ? 4096
              : 1600,
      },
      messages: [
        {
          role: 'system',
          content:
            a.task === 'benchmark'
              ? 'Return one JSON object with the requested arrays.'
              : 'Follow the task. Return exactly one JSON object. Include the required summary string. No tools.',
        },
        { role: 'user', content: prompt },
      ],
    },
    ms === null ? signal : AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, Math.floor(ms)))]),
    ms === null ? longPost : fetch,
  )
  if (!r.done || r.done_reason === 'length' || !r.message?.content)
    throw Error(
      'Incomplete local response. Try a smaller task or change routing.',
    )
  return {
    body: r.message.content,
    model: r.model,
    cost: 0,
    usage: { input_tokens: r.prompt_eval_count, output_tokens: r.eval_count },
  }
}
