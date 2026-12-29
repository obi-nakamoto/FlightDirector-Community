// Standalone Flight Director scout. Node 22+. Secrets stay in environment variables.
import fs from 'node:fs'
const {
  FD_SERVER = 'http://127.0.0.1:4317',
  FD_TOKEN,
  FD_URL,
  FD_LOG,
  FD_UPDATE_FILE,
  FD_INTERVAL,
} = process.env
const testing = process.argv.includes('--test')
if (!FD_TOKEN || !(testing || FD_URL || FD_LOG || FD_UPDATE_FILE))
  throw Error('Set FD_TOKEN and FD_URL, FD_LOG or FD_UPDATE_FILE')
const endpoint = new URL(testing ? '/incident/test' : '/incident', FD_SERVER)
if (
  endpoint.protocol !== 'https:' &&
  !['localhost', '127.0.0.1'].includes(endpoint.hostname)
)
  throw Error('Use HTTPS or an SSH tunnel')
if (testing) {
  const r = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: 'Bearer ' + FD_TOKEN,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ test: true }),
  })
  if (!r.ok)
    throw Error(
      'Scout test failed. Check your token, destination and test interval. HTTP ' +
        r.status,
    )
  console.log(
    'Test received. Open the bell in the receiving Flight Director workspace.',
  )
  process.exit(0)
}
let offset = FD_LOG && fs.existsSync(FD_LOG) ? fs.statSync(FD_LOG).size : 0
let pending = false
async function poll() {
  const issues = []
  if (FD_URL)
    try {
      const r = await fetch(FD_URL, {
        signal: AbortSignal.timeout(8000),
        redirect: 'manual',
      })
      await r.body?.cancel()
      if (!r.ok) issues.push('HTTP ' + r.status)
    } catch {
      issues.push('Endpoint unavailable')
    }
  if (FD_LOG)
    try {
      const size = fs.statSync(FD_LOG).size
      if (size < offset) offset = 0
      if (size > offset) {
        const fd = fs.openSync(FD_LOG, 'r')
        try {
          const b = Buffer.alloc(Math.min(size - offset, 65536))
          fs.readSync(fd, b, 0, b.length, size - b.length)
          if (/\b(error|fatal|exception|panic)\b/i.test(b.toString()))
            pending = true
          offset = size
        } finally {
          fs.closeSync(fd)
        }
      }
    } catch {
      issues.push('Log unreadable')
    }
  if (pending) issues.push('New error in monitored log')
  if (FD_UPDATE_FILE && fs.existsSync(FD_UPDATE_FILE))
    issues.push('Update requested by local maintenance process')
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + FD_TOKEN,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ issue: issues.join(', ') }),
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw Error('Report failed ' + response.status)
  pending = false
  console.log(new Date().toISOString(), issues.join(', ') || 'Healthy')
}
while (true) {
  try {
    await poll()
  } catch (e) {
    console.error(e.message)
  }
  await new Promise((resolve) =>
    setTimeout(resolve, 1000 * Math.max(15, Number(FD_INTERVAL) || 60)),
  )
}
