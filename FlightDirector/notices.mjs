// Local Scout delivery only. No repository, log, host or project text reaches
// the lock screen. A system request is not proof that someone saw a banner.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'

export function checkHeartbeats(engine, now = Date.now()) {
  let changed = false
  for (const scout of engine.s.scouts) {
    if (!scout.last || scout.offline || now - scout.last < 180000) continue
    scout.offline = true
    engine.log(
      scout.name + ' stopped reporting',
      'No heartbeat for three minutes. Check the host and its connection.',
      scout.project,
      true,
    )
    engine.s.activity[0].scout = 'offline'
    changed = true
  }
  return changed
}

export function notices(
  s,
  dir,
  changed,
  platform = process.platform,
  send = execFile,
) {
  const file = path.join(dir, '.scout-alerts')
  const mac = platform === 'darwin'
  const status = { mac, enabled: mac && fs.existsSync(file) }
  const recent = () => s.activity.find((e) => e.alert && (e.scout || e.review))
  let last = recent()?.id,
    previous = 0,
    serial = 0
  function enable(value) {
    if (!mac || typeof value !== 'boolean')
      throw Error('Use this browser’s notification settings.')
    if (value) fs.writeFileSync(file, 'enabled', { flag: 'wx', mode: 0o600 })
    else fs.rmSync(file, { force: true })
    serial++
    status.enabled = value
    status.message = ''
    previous = 0
  }
  function deliver() {
    const event = recent()
    if (!event || event.id === last) return
    last = event.id
    if (!status.enabled) return
    const now = Date.now()
    // Batch bursts into a single general OS notice. The bell keeps each event.
    if (now - previous < 15000 && event.scout !== 'local-test') return
    previous = now
    const request = ++serial
    status.message = 'Requesting a notification…'
    send(
      '/usr/bin/osascript',
      [
        '-e',
        'display notification "Open Flight Director and check the bell." with title "Flight Director · Scout alert"',
      ],
      { timeout: 5000 },
      (err) => {
        if (serial !== request) return
        status.message = err
          ? 'macOS notification failed. Check the bell and your notification settings.'
          : 'Notification requested. macOS controls whether it appears.'
        changed()
      },
    )
  }
  return { status, enable, deliver }
}
