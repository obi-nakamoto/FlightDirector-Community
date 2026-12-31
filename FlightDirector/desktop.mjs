// Stable desktop launcher. The UI and coordinator run from a separately verified release.
import { initial } from './director.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fork, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import {
  support,
  read,
  atomic,
  lock,
  mkdir,
  importWorkspace,
  workspace,
  busy,
  copyWorkspace,
  preserved,
  stage,
  materialize,
  newer,
  feedURL,
  version,
} from './updates.mjs'
const home = path.dirname(fileURLToPath(import.meta.url))
const root = support(),
  data = path.join(root, 'data'),
  settings = path.join(root, 'desktop.json')
const folder = path.join(root, 'Updates'),
  snapshots = path.join(root, 'Snapshots')
const key = fs.readFileSync(path.join(home, 'update-key.pem'))
const product = read(path.join(home, 'version.json'))
const bundled=version(product.version)
const consumer=product.audience==='consumer'
const stable=consumer?feedURL(product.stableFeed):''
if(consumer&&(!stable||!stable.endsWith('/stable/')||product.releaseRepo))throw Error('Invalid consumer release channel.')
const save = () => atomic(settings, c)
const exists = (p) => fs.existsSync(p)
let release
try { release=lock(root) }
catch(e){
  console.error(e.message.startsWith('This workspace is already in use') ? e.message : 'Flight Director could not open its workspace. Check folder permissions and try again.')
  process.exit(1)
}
process.once('exit', release)
mkdir(folder)
mkdir(snapshots)
let c = exists(settings)
  ? read(settings)
  : { automatic: true, url: '', current: bundled }
let worker,
  starting = true,
  checking = false,
  quitting = false,
  pendingQuit = false,
  activeDir,
  restartRequest
let message = '',
  failure = false
const status = () => ({
  current: c.current,
  automatic: c.automatic,
  idleRestart: c.idleRestart !== false,
  consumer,url: consumer?stable:c.url,
  folder,
  checked: c.checked,
  install: c.install,
  pending: c.pending,
  postponed: c.postponed,
  backup: c.backup,
  checking,
  message:
    (!checking && c.problem && c.notice ? c.notice + ' ' : '') +
    (message || (!c.problem && c.notice) || ''),
  failure: failure || !!c.problem,
})
function update() {
  if (worker?.connected) worker.send({ type: 'status', status: status() })
}
function remedy(e) {
  const text = String(e.message)
  return /signature|checksum|[Rr]elease|archive|[Ww]orkspace|HTTPS|[Uu]pdate|busy|in use/.test(
    text,
  ) && !text.includes(root)
    ? text.slice(0, 220)
    : 'Could not verify this update. Check the source and available disk space.'
}
async function check() {
  if (checking || quitting || restartRequest || pendingQuit) return
  checking = true
  failure = false
  message = 'Checking for a signed release…'
  update()
  try {
    const found = await stage({folder,url:consumer?stable:c.url,consumer},root,key,c.current)
    if (
      found &&
      c.rejected !== found.name &&
      (!c.pending || newer(found.version, c.pending.version))
    ) {
      c.pending = found
      message =
        'Verified release ready. Installation waits for an idle restart.'
    } else
      message =
        found && c.rejected === found.name
          ? 'This release previously failed startup. Waiting for a corrected version.'
          : c.pending
            ? 'A verified update is ready.'
            : consumer || c.url || exists(path.join(folder, 'stable.json'))
              ? 'No newer signed release.'
              : 'Watching the local release folder.'
    c.checked = Date.now()
    if (!c.problem) c.notice = ''
    save()
  } catch (e) {
    failure = true
    message = remedy(e)
  } finally {
    checking = false
    update()
  }
}
function journalPaths() {
  const id = c.transaction
  if (!/^v\d+\.\d+\.\d+-[a-f0-9-]{36}$/.test(id))
    throw Error('Invalid recovery marker.')
  return {
    prior: path.join(snapshots, id),
    temp: path.join(root, 'candidate-' + id),
    failed: path.join(root, 'unconfirmed-' + id),
  }
}
function rollback() {
  const { prior, temp, failed } = journalPaths()
  if (exists(prior)) {
    if (exists(data)) fs.renameSync(data, failed)
    fs.renameSync(prior, data)
  }
  // The original is back in place before clearing the durable marker.
  if (!exists(data))
    throw Error('Recovery stopped. The original workspace is missing.')
  workspace(data)
  c.rejected = c.pending?.name
  delete c.pending
  delete c.transaction
  c.problem = true
  c.notice =
    'Upgrade interrupted or failed its startup checks. Your previous version and workspace were retained.'
  failure = true
  message = ''
  save()
  if (exists(temp)) fs.rmSync(temp, { recursive: true, force: true })
}
function checkInterface(candidate) {
  const files = path.join(candidate, 'public')
  const html = fs.readFileSync(path.join(files, 'index.html'), 'utf8')
  if (!html.includes('app.js')) throw Error('Release is missing the dashboard.')
  for (const name of fs.readdirSync(files).filter((n) => /\.m?js$/.test(n))) {
    const test = spawnSync(
      process.execPath,
      ['--input-type=module', '--check'],
      {
        input: fs.readFileSync(path.join(files, name)),
        timeout: 10000,
        windowsHide: true,
      },
    )
    if (test.status !== 0)
      throw Error('Release failed the dashboard startup check.')
  }
}
function begin() {
  c.transaction = 'v' + version(c.current) + '-' + randomUUID()
  save()
  const { prior, temp } = journalPaths()
  const unlock = lock(data)
  try {
    copyWorkspace(data, temp)
  } finally {
    unlock()
  }
  fs.renameSync(data, prior)
  fs.renameSync(temp, data)
}
function commit() {
  const { prior } = journalPaths()
  preserved(prior, data)
  const prev = c
  c = {
    ...prev,
    active: prev.pending,
    current: prev.pending.version,
    ...(consumer?{family:prev.pending.version}:{}),
    backup: prior,
    problem: false,
    notice: 'Update installed. The pre-update workspace is preserved.',
    postponed: 0,
  }
  delete c.pending
  delete c.transaction
  delete c.rejected
  try {
    save()
  } catch (e) {
    c = prev
    throw e
  }
  message = c.notice
}
function scheduleQuit() {
  if (
    starting ||
    checking ||
    quitting ||
    restartRequest ||
    !worker?.connected
  ) {
    console.log('FD_BUSY')
    return
  }
  pendingQuit = true
  worker.send({ type: 'quit' })
}
function cleanup(dir) {
  if (dir && dir !== home && path.basename(dir).startsWith('app-'))
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      // A transient file lock must not terminate a healthy coordinator.
    }
}
// A running worker owns admission. Only that worker can report a clean idle
// exit, after checking its in-memory work again in the same event-loop turn.
function automaticRestart(name) {
  return (
    name &&
    c.pending?.name === name &&
    c.automatic === true &&
    c.idleRestart !== false &&
    !c.install &&
    !(c.postponed > Date.now()) &&
    name !== c.rejected &&
    newer(c.pending.version, c.current) &&
    !checking &&
    !quitting &&
    !pendingQuit
  )
}
function launch(dir, trial) {
  return new Promise((resolve, reject) => {
    const child = fork(path.join(dir, 'server.mjs'), [], {
      cwd: dir,
      env: { ...process.env, FD_DATA: data, FD_DESKTOP: '1' },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    })
    worker = child
    let ready = false,
      problem
    const timer = setTimeout(() => cancel(Error('Startup timed out.')), 45000)
    function cancel(err) {
      problem = err
      clearTimeout(timer)
      if (child.pid) child.kill('SIGKILL')
      else reject(err)
    }
    child.on('error', (err) => {
      if (!ready) cancel(err)
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      if (!ready)
        return reject(
          problem ||
            Error('Coordinator startup failed. Check the port and workspace.'),
        )
      if (code === 76 && restartRequest && child === worker && !quitting) {
        const name = restartRequest
        restartRequest = undefined
        restart(name).catch(fatal)
        return
      }
      if (quitting || (pendingQuit && code === 0)) {
        cleanup(activeDir)
        process.exit(0)
      }
      process.exit(code || 1)
    })
    child.on('message', (m) => {
      if (worker !== child) return
      if (m.type === 'idle' && ready) {
        if (!starting && !restartRequest && automaticRestart(m.name)) {
          restartRequest = m.name
          child.send({ type: 'confirmIdle', name: m.name })
        } else child.send({ type: 'cancelIdle' })
        return
      }
      if (m.type === 'notIdle') {
        restartRequest = undefined
        return
      }
      if (m.type === 'busy') {
        pendingQuit = false
        console.log('FD_BUSY')
        return
      }
      if (m.type === 'prepared' && !ready && !problem) {
        child.send({ type: 'health' })
      }
      if (m.type === 'healthy' && !ready && !problem) {
        try {
          if (m.version !== (trial ? c.pending.version : c.current))
            throw Error('Wrong release started.')
          if (trial) commit()
          else {
            workspace(data)
            save()
          }
          ready = true
          clearTimeout(timer)
          child.send({ type: 'activate', status: status() })
          activeDir = dir
          resolve()
        } catch (e) {
          cancel(e)
        }
      }
      if (m.type === 'online' && ready) console.log('FD_READY ' + m.port)
      if (m.type === 'control' && ready) {
        // The master switch remains available while a download is finishing.
        // A previously scheduled package must not bypass an explicit opt-out.
        if (m.op === 'automatic' && typeof m.enabled === 'boolean') {
          const next = { ...c, automatic: m.enabled }
          delete next.install
          try {
            atomic(settings, next)
            c = next
            child.send({ type: 'status', status: status(), savedSwitch: m.id })
          } catch {
            child.send({ type: 'switchFailure', id: m.id })
          }
          return
        }
        if (!checking && !quitting) {
          if (m.op === 'check') check()
          if (m.op === 'schedule' && c.pending) {
            c.install = c.pending.name
            c.postponed = 0
            save()
            update()
          }
          if (m.op === 'later') {
            c.postponed = Date.now() + 86400000
            save()
            update()
          }
          if (m.op === 'preferences') {
            const url = consumer ? c.url : feedURL(m.url)
            delete c.install
            if (url !== c.url) {
              delete c.pending
              c.checked = 0
              c.postponed = 0
            }
            c.url = url
            c.automatic = !!m.automatic
            if (typeof m.idleRestart === 'boolean')
              c.idleRestart = m.idleRestart
            save()
            update()
            if (c.automatic) check()
          }
        }
      }
    })
  })
}
async function start() {
  if (c.transaction) rollback()
  if(consumer){
    if(c.family!==c.current&&exists(settings)&&!newer(bundled,c.current))
      throw Error('Use a newer signed installer to switch update channels. Your projects are unchanged.')
    // Never carry a private pending package into the consumer channel.
    if(c.pending&&c.pending.audience!=='consumer'){
      delete c.pending
      delete c.install
    }
    if(!exists(settings))c.family=c.current
  }
  if (!exists(data) && exists(settings))
    throw Error('Desktop workspace missing. Restore it before starting.')
  if (!exists(data) && process.env.FD_IMPORT)
    importWorkspace(process.env.FD_IMPORT, root)
  if (exists(data)) workspace(data)
  // Keep a verified baseline outside the bundle so a later DMG can use
  // the same guarded cutover as an update downloaded by the running app.
  const embedded = path.resolve(home, '..', 'Bootstrap')
  if (
    process.env.FD_NATIVE === '1' &&
    exists(path.join(embedded, 'stable.json')) &&
    (!c.baseline || newer(bundled, c.current))
  ) {
    if (!c.baseline && bundled === c.current)
      c.baseline = await stage({ folder: embedded,consumer }, root, key, '0.0.0')
    if (
      newer(bundled, c.current) &&
      (!c.pending || newer(bundled, c.pending.version) || (consumer && bundled===c.pending.version))
    ) {
      let candidate
      try {
        candidate=await stage({folder:embedded,consumer},root,key,c.current)
      } catch (error) {
        if (!consumer || (c.active||c.baseline)?.version!==c.current) throw error
        c.problem=true
        c.notice='Could not verify this installer. Your previous version is still available. Ask for a current signed installer.'
        failure=true
        save()
      }
      if (candidate && candidate.name !== c.rejected &&
          (!c.pending||newer(candidate.version,c.pending.version))) c.pending = candidate
    }
  }
  if (!c.active && c.current !== bundled && c.baseline?.version !== c.current)
    throw Error(
      'Install the matching desktop version. Unverified upgrade or downgrade refused.',
    )
  if (!exists(data)) {
    mkdir(data)
    atomic(path.join(data, 'state.json'), initial())
  }
  if (c.automatic) await check()
  await openWorkspace(true)
  if (process.env.FD_NATIVE === '1') {
    const lines = createInterface({ input: process.stdin })
    lines.on('line', (line) => {
      if (line === 'quit') scheduleQuit()
    })
    lines.on('close', () => {
      if (!quitting) {
        quitting = true
        worker?.kill('SIGTERM')
      }
    })
  }
  setInterval(() => {
    if (c.automatic && !starting) check()
  }, 6 * 3600000).unref()
}
async function restart(name) {
  starting = true
  const prior = activeDir
  activeDir = undefined
  await openWorkspace(automaticRestart(name))
  if (prior !== activeDir) cleanup(prior)
}
async function openWorkspace(allowInstall) {
  if (
    allowInstall &&
    c.pending &&
    (c.automatic || c.install === c.pending.name) &&
    !(c.postponed > Date.now()) &&
    newer(c.pending.version, c.current) &&
    exists(path.join(data, 'state.json')) &&
    !busy(workspace(data))
  ) {
    let candidate
    try {
      candidate = materialize(root,key,{...c.pending,newInstall:true},consumer)
      checkInterface(candidate)
      begin()
      await launch(candidate, true)
    } catch (e) {
      cleanup(candidate)
      if (c.transaction) rollback()
      else {
        if(e.code!=='FD_EXPIRED')c.rejected = c.pending?.name
        delete c.pending
        c.problem = true
        c.notice = remedy(e)
        failure = true
        message = ''
        save()
      }
    }
  }
  if (!activeDir) {
    const dir = c.active
      ? materialize(root,key,c.active,consumer&&c.family===c.current)
      : bundled === c.current
        ? home
        : materialize(root,key,c.baseline,consumer&&c.family===c.current)
    await launch(dir, false)
  }
  starting = false
}
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    if (quitting) return
    quitting = true
    if (worker?.connected) worker.kill('SIGTERM')
    else process.exit(0)
  })
function fatal(e) {
  console.error('Desktop startup stopped.', e.message)
  process.exit(1)
}
start().catch(fatal)
