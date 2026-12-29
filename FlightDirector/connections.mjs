// Private, endpoint-bound credentials live outside state and the portable ZIP.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

export function hostedURL(value) {
  let url
  try {
    url = new URL(String(value).trim())
  } catch {
    throw Error('Enter the HTTPS base URL of the hosted service.')
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.href.length > 1000
  )
    throw Error(
      'Use an HTTPS endpoint without credentials, query parameters or fragments.',
    )
  const base = url.href.replace(/\/+$/, '')
  return base.endsWith('/chat/completions') ? base : base + '/chat/completions'
}
function keyFile(dir, agent) {
  const binding = createHash('sha256')
    .update(JSON.stringify([agent.id, agent.connection.endpoint]))
    .digest('hex')
  return path.join(dir, '.hosted-keys', binding)
}
export function keyAvailable(dir, agent) {
  return !agent.connection?.needsKey || fs.existsSync(keyFile(dir, agent))
}
export function readKey(dir, agent) {
  if (!agent.connection?.needsKey) return ''
  if (!keyAvailable(dir, agent))
    throw Error('Re-enter the hosted API key in this agent’s profile.')
  return fs.readFileSync(keyFile(dir, agent), 'utf8')
}
export function saveConnection(dir, agent, b, mode, inventory) {
  if (b.connection === undefined) return
  const prev = agent.connection
  let connection
  if (b.connection === 'local') {
    const model = String(b.localPin || '').trim()
    if (!model || model.length > 160)
      throw Error('Select an installed local model.')
    if (prev?.kind !== 'local' || prev.model !== model) {
      if (mode === 'cloud')
        throw Error('In Settings, choose Cloud + assigned local models first.')
      if (
        !inventory?.ok ||
        !inventory.models.some((m) => m.safe && m.name === model)
      )
        throw Error(
          'Choose an eligible Ollama model. Refresh readings in Usage to rescan.',
        )
    }
    connection = { kind: 'local', model }
  } else if (b.connection === 'hosted') {
    const model = String(b.hostedModel || '').trim()
    const endpoint = hostedURL(b.endpoint)
    if (!model || model.length > 160 || /[\r\n]/.test(model))
      throw Error('Enter the model ID supplied by your host.')
    if (mode === 'local' && prev?.kind !== 'hosted')
      throw Error('Hosted models are disabled in Local only mode.')
    const key = String(b.apiKey || '').trim()
    if (key.length > 8192 || /[^!-~]/.test(key))
      throw Error('Check the API key format.')
    const anonymous = b.anonymous === true || b.anonymous === 'on'
    if (anonymous && key)
      throw Error('Clear the key or turn off anonymous access.')
    connection = { kind: 'hosted', model, endpoint, needsKey: !anonymous }
    const target = { id: agent.id, connection }
    if (
      !anonymous &&
      !key &&
      (!prev?.needsKey ||
        prev.endpoint !== endpoint ||
        !keyAvailable(dir, target))
    )
      throw Error(
        'Enter an API key for this endpoint or select access without a key.',
      )
    if (key) {
      const file = keyFile(dir, target)
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
      fs.writeFileSync(file + '.tmp', key, { mode: 0o600, flush: true })
      fs.renameSync(file + '.tmp', file)
    }
  } else if (b.connection !== 'workspace')
    throw Error('Unknown model connection.')
  if (
    prev?.needsKey &&
    (!connection?.needsKey || prev.endpoint !== connection.endpoint)
  ) {
    const file = keyFile(dir, agent)
    if (fs.existsSync(file)) fs.unlinkSync(file)
  }
  if (connection) agent.connection = connection
  else delete agent.connection
}

// Use dedicated sockets for long replies. Never follow redirects.
import {request as http} from 'node:http'
import {request as https} from 'node:https'
export function longPost(url,{headers,body,signal}){
  return new Promise((resolve,reject)=>{
    const send=url.startsWith('https:')?https:http
    const req=send(url,{method:'POST',headers,signal,agent:false,timeout:0},res=>{
      const status=res.statusCode
      const ok=status>=200&&status<300
      if(!ok){res.destroy();resolve({status,ok});return}
      let text=''
      res.on('error',reject).setEncoding('utf8').on('data',chunk=>{
        text+=chunk
        if(text.length>5000000)res.destroy(Error('Output too large'))
      })
      res.on('end',()=>resolve({status,ok,json:async()=>JSON.parse(text)}))
    })
    req.on('error',reject).end(body)
  })
}

export async function hostedCall(
  agent,
  prompt,
  ms,
  signal,
  key,
  request = ms === null ? longPost : fetch,
) {
  const c = agent.connection
  if (
    c?.kind !== 'hosted' ||
    c.model !== agent.model ||
    hostedURL(c.endpoint) !== c.endpoint
  )
    throw Error('Invalid hosted model assignment.')
  if (c.needsKey && !key) throw Error('This agent requires a hosted API key.')
  let response
  try {
    response = await request(c.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: ms === null ? signal : AbortSignal.any([
        signal,
        AbortSignal.timeout(Math.max(1, Math.floor(ms))),
      ]),
      headers: {
        'Content-Type': 'application/json',
        ...(c.needsKey ? { Authorization: 'Bearer ' + key } : {}),
      },
      body: JSON.stringify({
        model: c.model,
        stream: false,
        messages: [{ role: 'user', content: prompt }],
      }),
    })
  } catch {
    throw Error(
      'Hosted request failed. Check the HTTPS endpoint and network connection.',
    )
  }
  if (!response.ok) {
    await response.body?.cancel?.()
    throw Error(
      'Hosted service returned HTTP ' +
        response.status +
        '. Check the model, credentials and provider limits.',
    )
  }
  const r = await response.json().catch(() => null)
  const body = r?.choices?.[0]?.message?.content
  if (
    typeof body !== 'string' ||
    !body.trim() ||
    body.length > 5000000 ||
    r.choices[0].finish_reason === 'length'
  )
    throw Error(
      'Expected a complete Chat Completions response from the hosted service.',
    )
  return {
    body,
    model: c.model,
    usage: {
      input_tokens: Number(r.usage?.prompt_tokens) || 0,
      output_tokens: Number(r.usage?.completion_tokens) || 0,
    },
  }
}
