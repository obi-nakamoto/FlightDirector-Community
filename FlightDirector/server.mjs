import {staffingPlan,profilePreview} from './staffing.mjs'
import {autoReview,insights} from './continuity.mjs'
import { screenText, connectionsFor, setupTools, desktopMac, desktopSetup, stopSetup } from './setup.mjs'
import { sourceIndex, portableWorkspace, memoryPending, checkPin, savePin, playbooks, checklistSuggestions } from './director.mjs'
import { notices, checkHeartbeats } from './notices.mjs'
import { privateChannel } from './channel.mjs'
import { busy, feedURL, lock } from './updates.mjs'
import { maintenance, releaseHome, desktopReview, serveReview } from './maintainer.mjs'
import { accessInbox } from './access.mjs'
import { publishTools } from './publish.mjs'
import { github, request } from './github.mjs'
import { takeovers } from './takeover.mjs'
import { assignments } from './acceptance.mjs'
import {failedView} from './lead.mjs'
import { withEvidence, currentRun, currentIssue } from './evidence.mjs'
import {
  stopPreviews,
  previewsRunning,
  detectPreview,
  previewPhases,
} from './preview.mjs'
import { flightSnapshot } from './flight.mjs'
import { Catalog, providerHealth, modelOffers, announceOffers } from './catalog.mjs'
import { keyAvailable } from './connections.mjs'
import { Benchmarks, targets } from './benchmarks.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Director, initial, archive, id, macInput } from './director.mjs'
import {
  Monitor,
  localChoice,
  capacity,
  preview,
  agentPreviews,
  roleRecommendations,
} from './resources.mjs'
import { discover } from './providers.mjs'
const home = path.dirname(fileURLToPath(import.meta.url))
const dir = path.resolve(process.env.FD_DATA || path.join(home, 'data'))
const port = Number(process.env.FD_PORT || 4317)
const host = '127.0.0.1:' + port
const file = path.join(dir, 'state.json')
const nonce = id() + id()
const installed = discover()
let publish,access,setup,deviceInbox
function macPage(p){try{macInput(p);return true}catch{return false}}
const managed = process.env.FD_DESKTOP === '1' && !!process.send
const offlineTest = process.env.FD_TEST_OFFLINE === '1'
const { version, releaseRepo } = JSON.parse(
  fs.readFileSync(path.join(home, 'version.json')),
)
let feed
let preparing = managed,
  desktop,
  mutations = 0,
  revision = 0
// Notify Flight Paths of changes without streaming workspace data or tokens.
const viewers = new Set()
function changed() {
  revision++
  for (const res of viewers) res.write('data: update\n\n')
}
setInterval(() => {
  for (const res of viewers) res.write(': keepalive\n\n')
}, 15000).unref()
const types = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mjs': 'text/javascript',
}
function include(files, folder, prefix) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const name = entry.name
    if (
      name.startsWith('.') ||
      entry.isSymbolicLink() ||
      (name === 'data' && folder === home) ||
      name === 'node_modules' ||
      name.endsWith('.tmp')
    )
      continue
    const f = path.join(folder, name)
    if (entry.isDirectory()) include(files, f, prefix + name + '/')
    else if (entry.isFile()) files[prefix + name] = fs.readFileSync(f)
  }
}
function backup() {
  const files = {}
  include(files, home, 'FlightDirector/')
  include(files, dir, 'FlightDirector/data/')
  // A workspace can have private Scout records even if Cortex was never on.
  files['FlightDirector/data/state.json']=Buffer.from(JSON.stringify(portableWorkspace(s)))
  return archive(files)
}
let ownerDesktop = false
let s, engine, monitor, bench, catalog, takeover, git, alerts, maintain
// Each dashboard reports activity, never its draft text. A suspended client
// that outlives the lease also keeps its draft locally across a version change.
const editors = new Map()
const switches = new Map()
const idlePeriod = 60_000
const warningPeriod = 15_000
let quietSince, quietPackage, restartAt, requested
const transfers = new Set()
function resetIdle() {
  quietSince = undefined
  if (restartAt) {
    restartAt = undefined
    changed()
  }
}
function clientActivity(req) {
  if (!managed) return
  const id = req.headers['x-fd-client']
  if (!/^[a-z0-9-]{8,64}$/i.test(id || '')) return
  if (req.headers['x-fd-editing'] === '1') {
    editors.set(id, performance.now())
    resetIdle()
  } else editors.delete(id)
}
function working() {
  return (
    preparing ||
    mutations ||
    transfers.size ||
    git.writing ||
    git.scout.polling ||
    bench.busy ||
    bench.control ||
    engine.controllers.size ||
    previewsRunning() ||
    feed?.status.checking ||
    busy(s)
  )
}
function restartBlocker() {
  for (const [id,last] of editors) if(performance.now()-last>120000) editors.delete(id)
  if(!desktop?.idleRestart || !desktop.automatic || !desktop.pending || desktop.install || desktop.postponed>Date.now()) return 'Automatic restart is off or postponed.'
  if(editors.size)return 'Finish or save your draft and close any open dialog in all Flight Director windows.'
  if(desktop.checking || feed?.status.checking)return 'Checking for updates.'
  if(monitor.pending || monitor.polling || catalog.pending)return 'Checking AI services and usage.'
  if(working())return 'Work, file transfers or checks are still running.'
  return ''
}
function canRestart(){return !restartBlocker()}
function observeWait(){
  if(!desktop?.pending || !desktop.idleRestart || !desktop.automatic || desktop.install)return
  const reason=restartBlocker()
  return reason ? 'Waiting. '+reason : requested ? 'Restart requested.' : restartAt ? 'Restarting shortly.' : 'Ready. FD will restart after one uninterrupted idle minute.'
}
function observeIdle() {
  if (!canRestart()) return resetIdle()
  if (requested) return
  const now = performance.now()
  const name = desktop.pending.name
  if (quietPackage !== name || quietSince === undefined) {
    resetIdle()
    quietPackage = name
    quietSince = now
  }
  if (!restartAt && now - quietSince >= idlePeriod - warningPeriod) {
    // Always show a full warning, even if this machine just woke from sleep.
    restartAt = Date.now() + warningPeriod
    changed()
  }
  if (restartAt && Date.now() >= restartAt && now - quietSince >= idlePeriod) {
    requested = name
    process.send({ type: 'idle', name })
  }
}
function save() {
  resetIdle()
  maintain?.notify()
  persistState()
}
function persistState() {
  changed()
  fs.writeFileSync(file + '.tmp', JSON.stringify(s), {
    mode: 0o600,
    flush: true,
  })
  savePin(dir,s)
  fs.renameSync(file + '.tmp', file)
  // The atomic rename committed the state. A failed OS notification must
  // never make a durable owner decision look like a failed disk write.
  try {
    alerts?.deliver()
  } catch {
    alerts.status.message = 'Notification failed. Open the bell for details.'
  }
}
let scheduleFailed=false
const server = http.createServer(async (req, res) => {
  let mutating = false,
    heartbeat = false
  function trackTransfer() {
    transfers.add(res)
    const done = () => transfers.delete(res)
    res.once('finish', done)
    res.once('close', done)
  }
  const json = (x, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(x))
  }
  const download = (data, name) => {
    resetIdle()
    trackTransfer()
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="' + name + '"',
    })
    res.end(data)
  }
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  )
  try {
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    )
      return json({ error: 'Local requests only' }, 403)
    if (preparing) return json({ error: 'Coordinator starting.' }, 503)
    const url = new URL(req.url, 'http://' + host)
    const testReport = url.pathname === '/incident/test'
    const route = testReport ? '/incident' : url.pathname
    if (req.method === 'GET') {
      if (route === '/events') {
        if (
          req.headers.accept !== 'text/event-stream' ||
          (req.headers['sec-fetch-site'] &&
            req.headers['sec-fetch-site'] !== 'same-origin')
        )
          return json({}, 403)
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'X-Accel-Buffering': 'no',
        })
        viewers.add(res)
        res.on('close', () => viewers.delete(res))
        res.write('data: ready\n\n')
        return
      }
      if (route === '/state') {
        if (req.headers['x-fd'] !== 'local') return json({}, 403)
        clientActivity(req)
        const view = url.searchParams.get('paths')
        const rev = nonce + revision + (desktop?.pending ? '/'+(observeWait()||'') : '') + (view === null ? '' : '/paths/' + view)
        if (url.searchParams.get('rev') === rev) return json(null)
        const ready = (a) => keyAvailable(dir, a)
        const agentRoutes = agentPreviews(s, monitor.data, ready)
        const active = s.active.map(({ prompt, longRequest, ...job }) => job)
        const projects = s.projects.map((p) => ({
          ...p,
          pausedRequest:undefined,readProgress:undefined,
          macPage: macPage(p),
          canMakeMac: process.platform==='darwin' && !engine.ownerReviewOnly && !p.self && !p.improvement && !p.auditOnly,
          deletionRevision: engine.deletionRevision(p),
          assignments: assignments(p),
          error: currentIssue(p),
          browserRecord: undefined,
          browserReport: currentRun(p)?.path,
          failedView:failedView(currentRun(p)),
          edits:p.takeover?.sourceIndex?Object.entries(sourceIndex(p.files)).filter(([n,h])=>n!=='HANDOFF.md'&&p.takeover.sourceIndex[n]!==h).length:null,
          files: withEvidence(p),
          pendingBrowser:
            p.awaitingEvidence && p.awaitingEvidence === currentRun(p)?.hash
              ? {
                  browser: p.browserRecord.report,
                  time: p.browserRecord.time,
                  name: 'FD browser runner',
                }
              : undefined,
          managedPreview: !p.self && !!detectPreview(p.files),
          previewPhase: active.find(
            (j) => j.project === p.id && previewPhases.includes(j.phase),
          )?.phase,
          deployHook: fs.existsSync(
            path.join(dir, 'hooks', p.id, 'deploy.mjs'),
          ),
          checkHook: fs.existsSync(path.join(dir, 'hooks', p.id, 'check.mjs')),
        }))
        return json({
          ...s,retryReading:s.retryReading?.id,
          reviewScout:git.scoutOwner?s.reviewScout:undefined,
          insights:insights(s),teamSetup:staffingPlan(engine),profiles:profilePreview(engine),playbooks,
          modelScout:s.modelScout&&{providers:Object.fromEntries(Object.entries(s.modelScout.providers).filter(([k,r])=>
            ['Ready','Cached'].includes(monitor.data.catalog[k]?.status)&&((catalog.scopes[k]||undefined)===r.scope)).map(([k,{rows,health,time}])=>[k,{rows,health,time}]))},
          scheduleFailed,
          modelOffers:modelOffers(engine),
          checklistSuggestions: checklistSuggestions(s),
          maintainer:
            s.github?.account?.id === 990000000000001
              ? { allPRs: !!s.maintainer?.allPRs, ownerDesktop, scout:git.scoutOwner }
              : undefined,
          scoutAlerts: alerts.status,
          desktop: desktop
            ? { ...desktop, restartAt, idleMessage:observeWait(), github: feed?.status }
            : undefined,
          version,
          active,
          running: active[0] ?? null,
          dreams: s.dreams.map((d) => ({
            ...d,
            dreamRevision: engine.dreamRevision(d),
          })),
          queue: s.queue.map(({ prompt, longRequest, ...j }) => j),
          projects,
          scouts: s.scouts.map(({ token, ...rest }) => rest),

          benchmarkPlan: targets(s, monitor.data),
          guide: preview(s, monitor.data, (a) => keyAvailable(dir, a)),
          agentRoutes,
          recommendations: roleRecommendations(s, monitor.data),
          flight:
            view === null
              ? undefined
              : flightSnapshot(engine, agentRoutes, view, ready),
          installed,
          macSetup: desktopMac() && !offlineTest && !engine.ownerReviewOnly,
          resources: monitor.data,
          local: localChoice(monitor.data, s.settings.routing) || null,
          quotas: Object.fromEntries(
            Object.keys(s.settings.enabled).map((k) => [
              k,
              capacity(s, monitor.data, k),
            ]),
          ),
          nonce,
          rev,
          folder: dir,
        })
      }
      if (route === '/backup' || route === '/files') {
        if (req.headers['x-fd'] !== nonce) return json({}, 403)
        if (route === '/backup') {
          if (s.active.length || s.queue.some((j) => !j.waiting))
            throw Error(
              'Wait until jobs finish or pause them before migrating.',
            )
          return download(backup(), 'FlightDirector.zip')
        }
        const p = s.projects.find((p) => p.id === url.searchParams.get('id'))
        if (!p) throw Error('Unknown project')
        if (p.self && p.improvement?.review) {
          engine.reviewDiff(p)
          return download(archive(p.files), p.id + '-review.zip')
        }
        if (p.self) {
          if (engine.ownerReviewOnly)
            throw Error('Ordinary improvement downloads are disabled during owner review.')
          const files = { ...p.files }
          include(files, path.join(home, 'vendor'), 'vendor/')
          for (const k of [
            'public/mark.svg',
            'public/inter.woff2',
            'public/icons.js',
            'public/help.js',
            'access.mjs','public/access.js','public/project.js','setup.mjs','public/setup.js','security.mjs','continuity.mjs','continuity.test.mjs','lead.mjs','browsersteps.mjs','crew.mjs','public/chief.css','staffing.mjs','public/staffing.js','staffing.test.mjs',
            'publish.mjs','public/publish.js','public/publish.css',
            'public/tour.js',
            'public/proposals.js',
            'public/scouts.js',
            'notices.mjs',
            'maintainer.mjs',
            'maintainer.test.mjs',
            'public/maintainer.js',
            'public/maintainer.css',
            'public/help.css',
            'zip.cjs',
            'licenses/Inter.txt',
            'licenses/Lucide.txt',
            'licenses/fflate.txt',
            'README.md',
            'HANDOFF.md',
            'version.json',
            'channel.mjs',
            'channel.test.mjs',
            'desktop.mjs',
            'updates.mjs',
            'desktop.test.mjs',
            'github.test.mjs',
            'public/updates.js',
          ]) {
            files[k] = fs.readFileSync(path.join(home, k))
          }
          return download(archive(files), p.id + '.zip')
        }
        return download(archive(withEvidence(p)), p.id + '.zip')
      }
      const f =
        route === '/scout.mjs'
          ? path.join(home, 'scout.mjs')
          : path.join(home, 'public', route === '/' ? 'index.html' : route)
      if (
        ![path.join(home, 'public'), home].includes(path.dirname(f)) ||
        !types[path.extname(f)] ||
        !fs.existsSync(f)
      )
        return json({}, 404)
      res.setHeader('Content-Type', types[path.extname(f)])
      return res.end(fs.readFileSync(f))
    }
    if (
      req.method !== 'POST' ||
      ![
        '/action',
        '/incident',
        '/takeover',
        '/github',
        '/publish','/access','/setup',
        '/maintainer',
        '/updates',
      ].includes(route)
    )
      return json({}, 404)
    if (route !== '/incident' && req.headers['x-fd'] !== nonce)
      return json({}, 403)
    // An aborted client can leave an asynchronous operation in flight.
    // Track the handler and its response separately through completion.
    mutating = true
    mutations++
    trackTransfer()
    if (route !== '/incident') resetIdle()
    const parts = []
    let size = 0
    for await (const part of req) {
      size += part.length
      if (size > (route==='/action'?6100000:1600000)) throw Error('Request too large')
      parts.push(part)
    }
    const body = JSON.parse(Buffer.concat(parts))
    if(route==='/action'&&body.action==='screenText'){
      if(engine.ownerReviewOnly)throw Error('Open Chief chat in your regular workspace.')
      return json({text:await screenText(body.content)})
    }
    if (route === '/updates') {
      if (
        !managed ||
        !desktop ||
        !['check', 'preferences', 'later', 'schedule', 'automatic'].includes(
          body.op,
        )
      )
        throw Error('Use the desktop launcher to manage updates.')
      if (body.op === 'automatic') {
        if (
          typeof desktop.idleRestart !== 'boolean' ||
          typeof body.enabled !== 'boolean'
        )
          throw Error('Use Update preferences to change automatic updates.')
        // Do not acknowledge a switch until the supervisor has persisted it.
        const ticket = id()
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            switches.delete(ticket)
            reject(Error('Update preference not confirmed. Check Settings.'))
          }, 5000)
          switches.set(ticket, (ok) => {
            clearTimeout(timer)
            switches.delete(ticket)
            if (ok) resolve()
            else reject(Error('Could not save the update preference.'))
          })
          process.send({
            type: 'control',
            op: 'automatic',
            enabled: body.enabled,
            id: ticket,
          })
        })
        return json({ ok: true })
      }
      if (desktop.checking || feed?.status.checking)
        throw Error('Wait for the current update check to finish.')
      const control = { type: 'control', op: body.op }
      if (body.op === 'preferences') {
        control.url = feedURL(body.url)
        control.automatic = body.automatic === true
        if (typeof body.idleRestart === 'boolean')
          control.idleRestart = body.idleRestart
        if (feed && typeof body.github === 'boolean') feed.persist(body.github)
      }
      if (body.op === 'check' && feed?.status.enabled && !desktop.url) {
        await feed.check()
        return json({ ok: true })
      }
      process.send(control)
      return json({ ok: true })
    }
    if(route==='/maintainer'&&!managed)return json({},403)
    if (route === '/maintainer' && body.op === 'ownerDesktop') {
      if (!ownerDesktop) return json({}, 403)
      return json(await desktopReview(releaseHome, maintain, body))
    }
    if (route === '/maintainer') return json(await maintain(body))
    if (route === '/access'||route==='/setup') {
      if (!managed || offlineTest || engine.ownerReviewOnly) throw Error('Open your regular desktop app to manage access.')
      const project=body.project===undefined?null:s.projects.find(p=>p.id===body.project)
      if (project===undefined) throw Error('Open a saved project.')
      if(route==='/setup'){
        setup??=connectionsFor(path.join(path.dirname(dir),'Connections'))
        return json(await setup(project,body))
      }
      return json(await deviceInbox()(project,body))
    }
    if (route === '/publish') {
      if(offlineTest) throw Error('External connections are off in test mode.')
      publish ??= publishTools(engine)
      return json(await publish(body))
    }
    if(route==='/action'&&body.action==='follow'){
      const r=await git.action({...body,op:'follow',closed:()=>res.destroyed})
      if(r.id&&bench.control)bench.control.abort()
      return json(r)
    }
    if (route === '/github') return json(await git.action(body))
    if (
      git.writing &&
      route === '/action' &&
      (body.project === git.submitting || body.action === 'agent' || body.action==='modelDecision')
    )
      throw Error('Finish the current GitHub submission first.')
    if (route === '/takeover') return json(await takeover(body))
    if (route === '/action' && body.action === 'macInstaller')
      return json({result:await engine.macInstaller(body)})
    if(route==='/action'&&body.action==='desktopSetup'){
      if(!desktopMac()||offlineTest||engine.ownerReviewOnly||
        (s.settings.routing.mode==='local'&&!['Game','Git'].includes(body.tool)))
        throw Error('Use the Mac desktop app and check your preferences.')
      await desktopSetup(body,res,()=>!preparing&&!busy(s)&&!bench.busy&&!bench.control&&
        !git.writing&&!engine.controllers.size&&!previewsRunning()&&!desktop?.install)
      Object.assign(installed,discover())
      changed()
      return json({result:true})
    }
    if (route === '/action' && body.action === 'setupTools') {
      if(engine.ownerReviewOnly)throw Error('Use your regular workspace.')
      const tools=setupTools(discover())
      Object.assign(installed,tools.found)
      changed()
      return json({result:tools})
    }
    if (route === '/action' && body.action === 'setupUsage') {
      const k=body.provider
      if(offlineTest || engine.ownerReviewOnly || s.settings.routing.mode==='local' ||
        typeof k!=='string' || !Object.hasOwn(installed,k) || !installed[k])
        throw Error('Usage check unavailable.')
      await monitor.poll(k)
      return json({result:true})
    }
    if (route === '/action' && body.action === 'refreshModels') {
      if(offlineTest)throw Error('External connections are off in test mode.')
      await catalog.refresh()
      return json({ result: monitor.data.catalog })
    }
    if (route === '/action' && body.action === 'refresh') {
      await monitor.refresh()
      return json({ result: 'Updated' })
    }
    if (route === '/action' && body.action === 'scoutAlerts') {
      if (body.enabled !== undefined && body.enabled !== alerts.status.enabled)
        alerts.enable(body.enabled)
      if (body.test === true) {
        engine.log(
          'Scout test alert',
          'The bell works in this workspace. This is a local test, not a report from a host.',
          '',
          true,
        )
        s.activity[0].scout = 'local-test'
      }
      save()
      return json({})
    }
    if (route === '/incident' && !testReport && typeof body.issue !== 'string')
      throw Error(
        'A Scout must send an issue string or an explicit empty heartbeat.',
      )
    if (route === '/action' && body.action === 'shelf' &&
        (typeof body.wasShelved !== 'boolean' || typeof body.pause !== 'boolean'))
      throw Error('Refresh Projects to confirm whether to shelve or restore this project.')
    if (route === '/action' && body.action === 'dream' && !engine.sameSharing(body))
      throw Error('Reopen Start a dream to review the current sharing mode.')
    if (route === '/action' && [
      'cancelWait','providerAccess','staffing','fillProfiles','create','modelDecision', 'cortex', 'deleteProject','conversation', 'chat', 'dream', 'continueDream', 'stopDream', 'askDream', 'shelveDream',
      'deleteDream', 'promoteDream', 'start', 'verifyProject', 'approve', 'update',
    ].includes(body.action)) {
      const result = engine.saveRequest(body, () => {
        if (['start', 'update', 'deleteProject'].includes(body.action))
          git.revoke(body.project, save)
        else save()
      })
      if(body.action==='providerAccess'){
        if(!body.enable&&bench.control)bench.control.abort()
        catalog.refresh().catch(()=>{})
      }
      if (bench.control && s.queue.length) bench.control.abort()
      return json({ result })
    }
    // Validate the choice against the completed refresh, never a transient list.
    if(route==='/action'&&['agent','pickModel'].includes(body.action)&&catalog.pending)await catalog.pending
    const priorProviders = s.settings.enabled
    const result = engine.action(
      route === '/incident'
        ? {
            action: 'incident',
            token: req.headers.authorization?.replace(/^Bearer /, ''),
            issue: body.issue,
            test: testReport,
          }
        : body,
    )
    if (
      route === '/action' &&
      body.project &&
      ['import', 'shelf'].includes(
        body.action,
      )
    )
      git.revoke(body.project)
    if (route === '/action' && body.action === 'settings') {
      if (
        Object.keys(priorProviders).some(
          (k) => priorProviders[k] !== s.settings.enabled[k],
        )
      )
        catalog.refresh().catch(()=>console.error('Model list refresh failed'))
      if (s.settings.routing.mode === 'cloud') delete monitor.data.Ollama
      else if (!monitor.data.Ollama?.ok) await monitor.poll('Ollama')
      for (const k of Object.keys(s.settings.enabled))
        if (monitor.data[k]) monitor.set(k, monitor.data[k])
    }
    if (bench.control && (s.queue.length || body.action === 'settings'))
      bench.control.abort()
    // A healthy Scout reports every minute. Its request blocks admission
    // while open, but a completed heartbeat need not reset the whole minute.
    heartbeat = route === '/incident' && !body.issue && !busy(s)
    if (heartbeat) persistState()
    else save()
    return json({ result })
  } catch (e) {
    return json({ error: e.message }, 400)
  } finally {
    if (mutating) {
      mutations--
      if (!heartbeat) resetIdle()
    }
  }
})
for (const sig of ['SIGINT', 'SIGTERM'])
  process.once(sig, async () => {
    stopPreviews()
    await stopSetup()
    process.exit(0)
  })
server.on('error', (err) => {
  console.error(err.message)
  process.exit(1)
})
server.listen(port, '127.0.0.1', () => {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const unlock = lock(dir)
  process.once('exit', unlock)
  s = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : initial()
  checkPin(dir,s)
  engine = new Director(s, dir, save)
  alerts = notices(s, dir, changed)
  deviceInbox=()=>access??=accessInbox({dir:path.join(path.dirname(dir),'Access'),
    directOwner:async p=>(await git.action({op:'personalOwner',project:p.id})).owner})
  git = github(engine, save, request, undefined, async(p,login)=>{
    if(!managed||offlineTest||engine.ownerReviewOnly)throw Error('Use your regular desktop app.')
    return (await deviceInbox()(p,{op:'directPermission',login})).stamp
  })
  // A separate release build can pin a single owner review at build time.
  // The distributed application has no policy and accepts ordinary proposals only.
  const ownerReviewPolicy = null
  maintain = maintenance(
    engine,
    save,
    request,
    managed,
    undefined,
    ownerReviewPolicy,
  )
  if (managed && process.platform === 'darwin' && !offlineTest) {
    ownerDesktop = !ownerReviewPolicy
    const bundle = path.dirname(home)
    if (ownerReviewPolicy && path.dirname(bundle) === releaseHome &&
        path.basename(bundle).startsWith('Review-') && home === path.join(bundle,'Owner') &&
        dir === path.join(bundle,'Workspace','data') && fs.realpathSync(home) === home) {
      serveReview(releaseHome, ownerReviewPolicy, s, async action => {
        if (preparing) throw Error('Coordinator starting.')
        mutations++
        try {
          resetIdle()
          return await maintain(action)
        } finally { mutations-- }
      }).on('error', err => console.error('Owner releases', err.message))
    }
  }
  takeover = takeovers(engine, save, git)
  engine.monitor = monitor = new Monitor(engine, installed, changed)
  engine.notify = changed
  catalog = new Catalog(monitor)
  if(!offlineTest&&!ownerReviewPolicy){catalog.health=providerHealth;catalog.detect=discover}
  bench = new Benchmarks(engine)
  // Older desktop launchers may create the initial state before this worker
  // starts. Only a workspace that has never been opened gets the welcome.
  if (
    s.welcomeTour === undefined &&
    !s.activity.length &&
    !s.projects.length &&
    !s.chat.length &&
    !s.usage.length &&
    !s.active.length &&
    !s.queue.length
  )
    s.welcomeTour = true
  engine.log('Workspace online', 'Local service started')
  if (!s.usage.length && !s.projects.length && s.activity.length === 1) {
    engine.log('Agent roster initialized', '6 agents ready for assignment')
    engine.log(
      'Provider scan complete',
      Object.keys(installed)
        .filter((k) => installed[k])
        .join(', ') || 'No CLI detected',
    )
  }
  save()
  if (managed) {
    process.on('disconnect', async () => {
      stopPreviews()
      await stopSetup()
      process.exit(0)
    })
    process.on('message', (m) => {
      if (m.type === 'confirmIdle' || m.type === 'cancelIdle') {
        // No await or task dispatch between the last admission check and exit.
        // A request, job, settings change or editor since the offer vetoes it.
        if (
          m.type === 'confirmIdle' &&
          requested === m.name &&
          desktop?.pending?.name === requested &&
          restartAt &&
          Date.now() >= restartAt &&
          canRestart()
        ) {
          preparing = true
          process.exit(76)
        }
        requested = undefined
        resetIdle()
        if (m.type === 'confirmIdle') process.send({ type: 'notIdle' })
        return
      }
      if (m.type === 'quit') {
        if (working()) return process.send({ type: 'busy' })
        preparing = true
        stopPreviews()
        process.exit(0)
      }
      if (m.type === 'health' && preparing) {
        // Prove that this worker can answer IPC, read the installed UI and
        // initialize the workspace before accepting work or contacting providers.
        for (const f of [
          'app.js',
          'index.html',
          'style.css',
          'updates.js',
          'help.js',
          'tour.js',
          'proposals.js',
          'scouts.js',
          'help.css','chief.css',
          'project.js', 'publish.js', 'access.js', 'setup.js', 'staffing.js', 'publish.css',
          'terrain.js', 'paths.js', 'icons.js', 'paths.css', 'takeover.css', 'github.css', 'maintainer.css',
          'github.js', 'improvements.js', 'maintainer.js', 'takeover.js', 'roles.mjs',
        ])
          if (!fs.statSync(path.join(home, 'public', f)).size)
            throw Error('Empty dashboard file')
        if (!engine.chief || !server.listening)
          throw Error('Coordinator is not ready.')
        process.send({ type: 'healthy', version })
      }
      if (m.type === 'switchFailure') switches.get(m.id)?.(false)
      if (m.type === 'status') {
        desktop = m.status
        if (m.savedSwitch) switches.get(m.savedSwitch)?.(true)
        resetIdle()
        changed()
      }
      if (m.type === 'activate' && preparing) {
        desktop = m.status
        if (releaseRepo) {
          feed = privateChannel({
            channel: releaseRepo,
            current: version,
            folder: desktop.folder,
            key: fs.readFileSync(path.join(home, 'update-key.pem')),
            changed,
            control: () => process.send({ type: 'control', op: 'check' }),
          })
          const poll = () => {
            if (
              desktop.automatic &&
              !desktop.url &&
              !desktop.checking &&
              feed.status.enabled
            )
              feed.check()
          }
          if (!offlineTest) {
            poll()
            setInterval(poll, 6 * 3600000 + 20000).unref()
          }
        }
        preparing = false
        setInterval(observeIdle, 500).unref()
        run()
        process.send({ type: 'online', port })
      }
    })
    process.send({ type: 'prepared', version })
  } else run()
})
function run() {
  console.log('Flight Director is running at http://' + host)
  if (offlineTest) return
  // Only user-authorized requests can open a PR. A restarted process never
  // inherits a pending grant from a restored or copied workspace.
  const reportError = (err) =>
    console.error('GitHub review service', err.message)
  const scout = () => {
    if (!preparing && !requested)
      git.scout.poll().then(maintain.scan).catch(reportError)
  }
  git.verifyOwner().then(ok=>{if(ok)changed()}).catch(reportError).finally(scout)
  setInterval(scout, 300000).unref()
  setInterval(() => {
    if (!preparing && !requested) git.sendNext().catch(reportError)
  }, 2500).unref()
  const refreshCatalog=()=>catalog.refresh().catch(()=>console.error('Model list refresh failed'))
  refreshCatalog()
  setInterval(refreshCatalog, 3600000)
  monitor.refresh()
  setInterval(
    () =>
      bench.run().catch((e) => console.error('Benchmark scheduler', e.message)),
    15000,
  )
  const refreshUsage=async()=>{
    await monitor.refresh()
    if(!preparing&&!requested&&s.modelScout&&!engine.ownerReviewOnly){
      const previous=s.modelScout.asked
      announceOffers(engine)
      if(previous!==s.modelScout.asked)save()
    }
  }
  setInterval(()=>refreshUsage().catch(()=>console.error('Usage refresh failed')),300000)
  setInterval(()=>{
    if(scheduleFailed||working()||requested||monitor.pending||monitor.polling||memoryPending(s))return
    try{autoReview(engine)}catch{scheduleFailed=true;console.error('Could not schedule local improvement. Restart to retry.')}
  },60000).unref()
  const since = Date.now()
  setInterval(() => {
    if (
      !preparing &&
      !requested &&
      Date.now() - since >= 180000 &&
      checkHeartbeats(engine)
    )
      save()
  }, 30000).unref()
  setInterval(() => {
    changed()
    // Refresh only subscriptions with long development requests in flight.
    if (monitor.pending || monitor.polling)return
    {
      const providers = new Set(Array.from(engine.devCalls.keys(),j=>j.provider))
      for (const k of providers) {
        if (!s.holds[k] && Date.now()-(monitor.data[k]?.time || 0)>=60000)
          monitor.poll(k)
      }
    }
    for (const [k, h] of Object.entries(s.holds)) {
      if (
        h.until <= Date.now() &&
        (!monitor.data[k]?.time || monitor.data[k].time < h.until ||
          (k==='Claude' && !monitor.data[k].ok))
      )
        monitor.poll(k)
    }
  }, 60000)
  setInterval(() => {
    if (
      (!s.queue.length && (preparing || requested || !memoryPending(s))) ||
      monitor.pending ||
      s.active.length >= s.settings.parallelism
    )
      return
    engine.tick().catch((e) => {
      console.error(e)
      process.exit(1)
    })
  }, 500)
}
