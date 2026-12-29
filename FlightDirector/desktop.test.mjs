import { finalRead } from './maintainer.test.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { generateKeyPairSync, createHash, sign, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { initial, Director } from './director.mjs'
import { archive } from './director.mjs'
import {
  read,
  atomic,
  workspace,
  copyWorkspace,
  importWorkspace,
  preserved,
  busy,
  lock,
  feedURL,
  support,
  newer,
  authenticate,
  unpack,
  stage,
  materialize,
} from './updates.mjs'
const home = path.dirname(fileURLToPath(import.meta.url))
const signing = generateKeyPairSync('ed25519')
const pub = signing.publicKey.export({ type: 'spki', format: 'pem' })
const digest = (b) => createHash('sha256').update(b).digest('hex')
function signed(bytes, version = '1.1.0') {
  const payload = JSON.stringify({
    version,
    product: 'flight-director',
    channel: 'stable',
    launcher: 1,
    notes: 'Synthetic candidate',
    size: bytes.length,
    sha256: digest(bytes),
  })
  return {
    payload,
    signature: sign(null, Buffer.from(payload), signing.privateKey).toString(
      'base64',
    ),
  }
}
function temp(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-desktop-'))
  t.after(() =>
    fs.rmSync(folder, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    }),
  )
  return folder
}
function sample(root) {
  const data = path.join(root, 'data')
  fs.mkdirSync(data, { recursive: true })
  const s = initial(),
    engine = new Director(s, data, () => {})
  const p = engine.create({ name: 'Example', brief: 'Keep all files' })
  p.files = { 'main.js': 'const value = 41' }
  p.shelved = true
  p.regressions = [
    { id: 'test-1', cycle: 1, test: { name: 'Saved regression' } },
  ]
  s.agents[1].memory.push('Keep unit labels')
  s.lessons.push({ title: 'Practice' })
  s.chat.push({ by: 'user', message: 'A local test message' })
  s.github = { account: { login: 'sample', id: 10 }, repos: [] }
  s.scouts.push({ id: 'test', project: p.id })
  s.settings.name = 'Example workspace'
  atomic(path.join(data, 'state.json'), s)
  for (const file of [
    'hooks/example/check.mjs',
    'releases/file.zip',
    '.hosted-keys/example',
    'evidence/example.txt',
  ]) {
    fs.mkdirSync(path.dirname(path.join(data, file)), { recursive: true })
    fs.writeFileSync(path.join(data, file), Buffer.from([0, 1, 0, 255]))
  }
  return data
}
function fakeInstall(root) {
  const bundle = path.join(root, 'app')
  fs.mkdirSync(bundle)
  for (const name of fs.readdirSync(home)) {
    if (
      !/^(?:[a-z]+\.mjs|version\.json|zip\.cjs|public|vendor|python-preview\.py)$/.test(
        name,
      )
    )
      continue
    fs.cpSync(path.join(home, name), path.join(bundle, name), {
      recursive: true,
    })
  }
  fs.writeFileSync(path.join(bundle, 'update-key.pem'), pub)
  atomic(path.join(bundle, 'version.json'), { version: '1.0.0' })
  return bundle
}
function offer(root, app, version = '1.1.0', alter = '') {
  const files = {}
  function scan(dir) {
    for (const name of fs.readdirSync(dir)) {
      const f = path.join(dir, name)
      if (fs.statSync(f).isDirectory()) scan(f)
      else
        files[
          'FlightDirector/' + path.relative(app, f).split(path.sep).join('/')
        ] = fs.readFileSync(f)
    }
  }
  scan(app)
  files['FlightDirector/version.json'] = JSON.stringify({ version })
  const server = 'FlightDirector/server.mjs'
  files[server] = alter + files[server].toString()
  const bytes = archive(files)
  const folder = path.join(root, 'Updates')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(
    path.join(folder, 'FlightDirector-' + version + '.zip'),
    bytes,
  )
  atomic(path.join(folder, 'stable.json'), signed(bytes, version))
  return folder
}
async function boot(t, app, root) {
  const socket = net.createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise((r) => socket.close(r))
  const child = spawn(process.execPath, [path.join(app, 'desktop.mjs')], {
    env: {
      ...process.env,
      FD_TEST_OFFLINE: '1',
      FD_NATIVE: '1',
      FD_HOME: root,
      FD_IMPORT: '',
      FD_PORT: String(port),
    },
    stdio: 'pipe',
  })
  let output = ''
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (b) => {
      output += b
    })
  const exit = once(child, 'exit')
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM')
      await exit
    }
  })
  const wait = async (text) => {
    for (let count = 0; count < 600; count++) {
      if (output.includes(text)) return
      if (child.exitCode !== null) break
      await delay(40)
    }
    throw Error('Desktop launch failed: ' + output.slice(-600))
  }
  await wait('FD_READY ' + port)
  const url = 'http://127.0.0.1:' + port
  const state = async () =>
    await (await fetch(url + '/state', { headers: { 'x-fd': 'local' } })).json()
  const nonce = (await state()).nonce
  async function control(op, b = {}, token = nonce) {
    const r = await fetch(url + '/updates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-fd': token },
      body: JSON.stringify({ op, ...b }),
    })
    return r.status
  }
  return {
    url,
    state,
    control,
    child,
    wait,
    stop: async () => {
      child.stdin.write('quit\n')
      await exit
      assert.equal(child.exitCode, 0)
    },
  }
}

test('Desktop paths keep state out of the app on all three platforms', () => {
  assert.equal(
    support('darwin', {}, '/u'),
    path.join('/u', 'Library', 'Application Support', 'Flight Director'),
  )
  assert.equal(
    support('win32', { LOCALAPPDATA: 'Local' }, 'fake'),
    path.join('Local', 'Flight Director'),
  )
  assert.equal(
    support('linux', { XDG_DATA_HOME: 'share' }, 'fake'),
    path.join('share', 'Flight Director'),
  )
  assert.equal(
    support('linux', {}, '/u'),
    path.join('/u', '.local', 'share', 'Flight Director'),
  )
  assert(newer('1.10.0', '1.9.0'))
  assert(!newer('1.0.0', '1.0.1'))
  for (const bad of [
    'file:///path',
    'http://host',
    'https://user:pass@test.example/x',
    'https://example.org/?abc',
    'abc',
  ])
    assert.throws(() => feedURL(bad))
  assert.equal(feedURL('https://example.org/test'), 'https://example.org/test/')
})
test('Workspace import copies hidden credentials, hooks, projects, agents and memories, never overwriting', (t) => {
  const root = temp(t),
    src = sample(path.join(root, 'original')),
    dest = path.join(root, 'managed')
  importWorkspace(path.dirname(src), dest)
  const data = path.join(dest, 'data')
  preserved(src, data)
  assert.deepEqual(workspace(src), workspace(data))
  assert.throws(() => importWorkspace(src, dest))
  const after = workspace(data)
  after.agents[0].memory.push('changed')
  atomic(path.join(data, 'state.json'), after)
  assert.throws(() => preserved(src, data))
  assert.equal(workspace(src).agents[0].memory.length, 0)
  const unlock = lock(dest)
  assert.throws(() => lock(dest), /already in use/)
  unlock()
})
test('No copying queued work, corrupt data or unsafe linked assets', (t) => {
  const root = temp(t),
    data = sample(root)
  const state = workspace(data)
  state.queue.push({ kind: 'check' })
  atomic(path.join(data, 'state.json'), state)
  assert.throws(() => copyWorkspace(data, path.join(root, 'copy')), /queued/)
  assert(busy({ active: [{}] }))
  assert(busy({ dreams: [{ status: 'Dreaming' }] }))
  atomic(path.join(data, 'state.json'), { ...state, queue: [], agents: [] })
  assert.throws(() => copyWorkspace(data, path.join(root, 'copy')))
  atomic(path.join(data, 'state.json'), { ...state, queue: [] })
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(data, 'state.json'), path.join(data, 'linked'))
    assert.throws(() => copyWorkspace(data, path.join(root, 'copy')), /Links/)
  }
})
test('Untrusted manifests, malformed paths and tampered archives are rejected before execution', (t) => {
  const root = temp(t)
  const unsafe = archive({ 'FlightDirector/../bad.txt': 'bad' })
  const envelope = signed(unsafe)
  const manifest = authenticate(envelope, pub)
  assert.throws(
    () => authenticate({ ...envelope, payload: envelope.payload + ' ' }, pub),
    /signature/,
  )
  assert.throws(() =>
    authenticate(envelope, generateKeyPairSync('ed25519').publicKey),
  )
  assert.throws(
    () => unpack(unsafe, manifest, path.join(root, 'candidate')),
    /Unsafe/,
  )
  assert(!fs.existsSync(path.join(root, 'bad.txt')))
  assert.throws(
    () =>
      unpack(
        Buffer.alloc(unsafe.length),
        manifest,
        path.join(root, 'candidate'),
      ),
    /checksum/,
  )
})
test('Automatic installation boots the real coordinator, preserves the entire workspace and survives restart', async (t) => {
  const folder = temp(t),
    app = fakeInstall(folder),
    root = path.join(folder, 'user'),
    data = sample(root)
  const original = workspace(data)
  offer(root, app)
  const first = await boot(t, app, root)
  const { desktop, version } = await first.state()
  assert.equal(version, '1.1.0')
  assert.equal(desktop.current, version)
  assert.deepEqual(original, workspace(desktop.backup))
  preserved(desktop.backup, data)
  assert.equal(await first.control('check', {}, 'bad'), 403)
  assert.equal(
    await first.control('preferences', {
      url: 'http://unsafe',
      automatic: true,
    }),
    400,
  )
  await first.stop()
  const second = await boot(t, app, root)
  assert.equal((await second.state()).version, '1.1.0')
  assert.deepEqual(original.agents, workspace(data).agents)
  assert.deepEqual(original.projects, workspace(data).projects)
  await second.stop()
})
test('A newer release waits for a queue and refuses to quit over a pending job', async (t) => {
  const folder = temp(t),
    app = fakeInstall(folder),
    root = path.join(folder, 'user'),
    data = sample(root)
  const s = workspace(data)
  s.queue.push({ kind: 'chat', message: 'pending' })
  atomic(path.join(data, 'state.json'), s)
  offer(root, app)
  const run = await boot(t, app, root)
  const { version, desktop } = await run.state()
  assert.equal(version, '1.0.0')
  assert.equal(desktop.pending.version, '1.1.0')
  run.child.stdin.write('quit\n')
  await run.wait('FD_BUSY')
  assert.deepEqual(workspace(data).queue, s.queue)
})
test('Manual preferences and postponement persist across restarts, scheduling is explicit', async (t) => {
  const folder = temp(t),
    app = fakeInstall(folder),
    root = path.join(folder, 'user')
  sample(root)
  const a = await boot(t, app, root)
  assert.equal(
    await a.control('preferences', { automatic: false, url: '' }),
    200,
  )
  await delay(100)
  await a.stop()
  offer(root, app)
  const b = await boot(t, app, root)
  assert.equal((await b.state()).version, '1.0.0')
  assert.equal(await b.control('check'), 200)
  for (let i = 0; i < 50 && !(await b.state()).desktop.pending; i++)
    await delay(80)
  assert.equal(await b.control('later'), 200)
  await b.stop()
  const c = await boot(t, app, root)
  assert((await c.state()).desktop.postponed > Date.now())
  assert.equal((await c.state()).version, '1.0.0')
  assert.equal(await c.control('schedule'), 200)
  await c.stop()
  const d = await boot(t, app, root)
  assert.equal((await d.state()).version, '1.1.0')
  await d.stop()
})
for (const [title, code] of [
  ['missing team setup', "fs.unlinkSync(new URL('./public/staffing.js', import.meta.url))\n"],
  ['missing publish screen', "fs.unlinkSync(new URL('./public/publish.js', import.meta.url))\n"],
  ['startup failure', 'process.exit(7)\n'],
  [
    'loss of memory',
    'fs.writeFileSync(path.join(process.env.FD_DATA,"state.json"),JSON.stringify(initial()))\n',
  ],
]) {
  test(
    'Rollback after ' +
      title +
      ' restores the old version, agent memory, projects and hooks',
    async (t) => {
      const folder = temp(t),
        app = fakeInstall(folder),
        root = path.join(folder, 'user'),
        data = sample(root),
        s = workspace(data)
      offer(root, app, '1.1.0', code)
      const a = await boot(t, app, root)
      assert.equal((await a.state()).version, '1.0.0')
      assert((await a.state()).desktop.failure)
      assert.deepEqual(workspace(data).agents, s.agents)
      assert.deepEqual(workspace(data).projects, s.projects)
      assert(fs.existsSync(path.join(data, 'hooks/example/check.mjs')))
      await a.stop()
    },
  )
}
test('An interrupted cutover restores the previous directory before accepting requests', async (t) => {
  const folder = temp(t),
    app = fakeInstall(folder),
    root = path.join(folder, 'user'),
    data = sample(root)
  const id = 'v1.0.0-' + randomUUID()
  fs.mkdirSync(path.join(root, 'Snapshots'))
  fs.renameSync(data, path.join(root, 'Snapshots', id))
  fs.mkdirSync(data)
  fs.writeFileSync(path.join(data, 'state.json'), 'incomplete')
  atomic(path.join(root, 'desktop.json'), {
    transaction: id,
    current: '1.0.0',
    automatic: true,
  })
  const a = await boot(t, app, root)
  assert.equal((await a.state()).version, '1.0.0')
  assert.equal(workspace(data).projects[0].name, 'Example')
  assert.equal(workspace(data).agents[1].memory[0], 'Keep unit labels')
  assert(fs.existsSync(path.join(root, 'unconfirmed-' + id)))
  await a.stop()
})
test('A staged download is authenticated again at installation and version downgrades are skipped', async (t) => {
  const folder = temp(t),
    app = fakeInstall(folder),
    root = path.join(folder, 'user')
  const source = { folder: offer(root, app) }
  assert.equal(await stage(source, root, pub, '1.9.0'), null)
  const choice = await stage(source, root, pub, '1.0.0')
  fs.appendFileSync(path.join(root, 'Releases', choice.name, 'app.zip'), 'bad')
  assert.throws(() => materialize(root, pub, choice), /checksum/)
})

test('Family launcher reopens the verified baseline and accepts a renewed signed copy after expiry',async t=>{
  const root=temp(t),app=fakeInstall(root),folder=path.join(root,'Bootstrap')
  fs.mkdirSync(folder)
  const input={consumer:true,folder}
  const info=version=>({version,channel:'stable',audience:'consumer',launcher:1,stableFeed:'https://127.0.0.1:1/stable/'})
  const manifest=(version,bytes,age)=>{
    const issued=Date.now()-age
    const payload=JSON.stringify({...JSON.parse(signed(bytes,version).payload),audience:'consumer',issued,expires:issued+120000})
    return {payload,signature:sign(null,Buffer.from(payload),signing.privateKey).toString('base64')}
  }
  const bundle=version=>{
    const files={}
    for(const n of fs.readdirSync(app,{recursive:true})){
      const f=path.join(app,n)
      if(fs.statSync(f).isFile())files['FlightDirector/'+n.split(path.sep).join('/')]=fs.readFileSync(f)
    }
    files['FlightDirector/version.json']=JSON.stringify(info(version))
    const bytes=archive(files)
    fs.writeFileSync(path.join(folder,'FlightDirector-'+version+'.zip'),bytes)
    return bytes
  }
  const record=path.join(folder,'stable.json')
  atomic(path.join(app,'version.json'),info('1.0.0'))
  atomic(record,manifest('1.0.0',bundle('1.0.0'),5000))
  const baseline=await stage(input,root,pub,'0.0.0')
  sample(root)
  atomic(path.join(root,'desktop.json'),{current:'1.0.0',family:'1.0.0',automatic:false,baseline,url:''})
  atomic(path.join(app,'version.json'),info('1.1.0'))
  const bytes=bundle('1.1.0')
  const expired=manifest('1.1.0',bytes,150000)
  atomic(record,expired)
  const old=await boot(t,app,root)
  assert.equal((await old.state()).version,'1.0.0')
  await old.stop()
  atomic(record,manifest('1.1.0',bytes,5000))
  const candidate=await stage(input,root,pub,'1.0.0')
  const stored=path.join(root,'Releases',candidate.name,'stable.json')
  atomic(stored,expired)
  assert.throws(()=>materialize(root,pub,{...candidate,newInstall:true},true),/expired/)
  const renewed=manifest('1.1.0',bytes,100)
  atomic(record,renewed)
  await stage(input,root,pub,'1.0.0')
  assert.deepEqual(read(stored),renewed)
  assert.throws(()=>materialize(root,pub,candidate,false),/different channel/)
  assert(fs.existsSync(materialize(root,pub,{...candidate,newInstall:true},true)))
})

// Accelerate only the disposable source copy. The shipped launcher has no timer override.
async function idleFixture(t, options = {}) {
  const folder = temp(t),
    app = fakeInstall(folder),
    root = path.join(folder, 'user')
  const data = sample(root)
  const server = path.join(app, 'server.mjs')
  const fast = fs
    .readFileSync(server, 'utf8')
    .replace('idlePeriod = 60_000', 'idlePeriod = 1200')
    .replace('warningPeriod = 15_000', 'warningPeriod = 500')
    .replace('observeIdle, 500', 'observeIdle, 50')
  const runningFixture = `
    if (!fs.existsSync(path.join(dir, 'finished.fixture'))) {
      engine.publish = async (_, signal) => {
        while (!fs.existsSync(path.join(dir, 'release.fixture'))) {
          signal.throwIfAborted()
          await new Promise(resolve => setTimeout(resolve, 20))
        }
        fs.writeFileSync(path.join(dir, 'finished.fixture'), 'completed')
      }
      engine.tick()
    }
  `
  fs.writeFileSync(
    server,
    options.active
      ? fast.replace(
          '        preparing = false',
          runningFixture + '\n        preparing = false',
        )
      : fast,
  )
  if (options.race) {
    const launcher = path.join(app, 'desktop.mjs')
    fs.writeFileSync(
      launcher,
      fs
        .readFileSync(launcher, 'utf8')
        .replace(
          "child.send({ type: 'confirmIdle', name: m.name })",
          "console.log('OFFER'); setTimeout(() => child.send({ type: 'confirmIdle', name: m.name }), 900)",
        ),
    )
  }
  if (options.seed) {
    const s = workspace(data)
    options.seed(s)
    atomic(path.join(data, 'state.json'), s)
  }
  const run = await boot(t, app, root)
  const before = await run.state()
  assert.equal(before.version, '1.0.0')
  assert.equal(before.desktop.idleRestart, true)
  offer(root, app, '1.1.0', options.failure || '')
  const waitFor = async (matches) => {
    for (let i = 0; i < 220; i++) {
      let s
      try {
        s = await run.state()
      } catch {}
      if (s?.desktop && matches(s)) return s
      await delay(45)
    }
    throw Error('Expected launcher state did not appear')
  }
  const check = async () => {
    assert.equal(await run.control('check'), 200)
    await waitFor((s) => s.desktop.pending && !s.desktop.checking)
  }
  return { run, root, app, data, before, waitFor, check }
}
test('An idle worker restarts and preserves state and backup without quitting the launcher', async (t) => {
  const { run, data, before, waitFor, check } = await idleFixture(t)
  const saved = workspace(data)
  await check()
  await waitFor((s) => s.desktop.restartAt > Date.now())
  const after = await waitFor((s) => s.version === '1.1.0')
  assert.notEqual(before.nonce, after.nonce)
  assert.equal(run.child.exitCode, null)
  assert.deepEqual(workspace(after.desktop.backup), saved)
  preserved(after.desktop.backup, data)
  assert(!after.desktop.pending && !after.desktop.restartAt)
  await run.stop()
})
test('A job submitted between the idle offer and confirmation vetoes cutover', async (t) => {
  const { run, before, check, data } = await idleFixture(t, { race: true })
  await check()
  await run.wait('OFFER')
  const r = await fetch(run.url + '/action', {
    method: 'POST',
    headers: { 'x-fd': before.nonce },
    body: JSON.stringify({ action: 'chat', message: 'Last moment request' }),
  })
  assert.equal(r.status, 200)
  await delay(2500)
  const s = await run.state()
  assert.equal(s.nonce, before.nonce)
  assert.equal(workspace(data).queue[0].message, 'Last moment request')
  assert(!s.desktop.restartAt && s.desktop.pending && !s.desktop.backup)
})
test('Active tasks, quota waits, delayed retries, dreams and legacy work all count as busy', async (t) => {
  for (const sample of [
    { active: [{ kind: 'check' }] },
    { running: { kind: 'publish' } },
    { queue: [{ waiting: true }] },
    { queue: [{ after: Date.now() + 90000 }] },
    { dreams: [{ status: 'Dreaming' }] },
    { dreams: [{ status: 'Queued' }] },
  ])
    assert(busy(sample))
  const { run, before, check } = await idleFixture(t, {
    seed: (s) =>
      s.queue.push({
        kind: 'chat',
        waiting: true,
        after: Date.now() + 86400000,
      }),
  })
  await check()
  await delay(1950)
  const s = await run.state()
  assert.equal(s.nonce, before.nonce)
  assert(s.desktop.pending && !s.desktop.restartAt && !s.desktop.backup)
})
test('A partial request, multiple editing clients and postponement each prevent a restart', async (t) => {
  const { run, before, check, waitFor } = await idleFixture(t)
  const { port } = new URL(run.url)
  const socket = net.connect(Number(port), '127.0.0.1')
  t.after(() => socket.destroy())
  await once(socket, 'connect')
  socket.write(
    'POST /action HTTP/1.1\r\nHost: 127.0.0.1:' +
      port +
      '\r\nx-fd: ' +
      before.nonce +
      '\r\nContent-Length: 99\r\n\r\n{',
  )
  await check()
  await delay(1900)
  assert.equal((await run.state()).nonce, before.nonce)
  const edit = async (id, flag) => {
    const r = await fetch(run.url + '/state', {
      headers: {
        'x-fd': 'local',
        'x-fd-client': 'dashboard-' + id,
        'x-fd-editing': flag,
      },
    })
    assert.equal(r.status, 200)
    await r.text()
  }
  await edit(1, '1')
  await edit(2, '1')
  socket.destroy()
  await edit(1, '0')
  await delay(1800)
  assert.equal((await run.state()).nonce, before.nonce)
  await edit(2, '0')
  await waitFor((s) => s.desktop.restartAt)
  assert.equal(await run.control('later'), 200)
  await delay(1800)
  const s = await run.state()
  assert.equal(s.nonce, before.nonce)
  assert(s.desktop.postponed > Date.now() && !s.desktop.restartAt)
  await run.stop()
})
test('Manual mode and the independent restart preference both suppress hot installation', async (t) => {
  const { run, before, check, waitFor } = await idleFixture(t)
  for (const automatic of [false, true]) {
    const lastCheck=(await run.state()).desktop.checked || 0
    assert.equal(
      await run.control('preferences', {
        automatic,
        idleRestart: !automatic,
        url: '',
      }),
      200,
    )
    await waitFor((s) => s.desktop.automatic === automatic &&
      s.desktop.idleRestart === !automatic && !s.desktop.checking &&
      (!automatic || s.desktop.checked > lastCheck))
    await check()
    await delay(1750)
    const s = await run.state()
    assert.equal(s.nonce, before.nonce)
    assert.equal(s.desktop.idleRestart, !automatic)
    assert.equal(s.desktop.automatic, automatic)
    assert(!s.desktop.restartAt)
  }
  await run.stop()
})
test('A failed idle restart restores the previous coordinator and does not retry the package', async (t) => {
  const { run, before, check, waitFor, data } = await idleFixture(t, {
    failure: 'process.exit(7)\n',
  })
  const saved = workspace(data)
  await check()
  const reverted = await waitFor(
    (s) => s.nonce !== before.nonce && s.desktop.failure,
  )
  assert.equal(reverted.version, before.version)
  assert(!reverted.desktop.pending)
  assert.deepEqual(workspace(data).agents, saved.agents)
  assert.deepEqual(workspace(data).projects, saved.projects)
  assert.equal(await run.control('check', {}, reverted.nonce), 200)
  await delay(1750)
  assert.equal((await run.state()).nonce, reverted.nonce)
  await run.stop()
})
test('A running hook finishes before the idle interval starts, then automatic installation resumes', async (t) => {
  const { run, data, before, check, waitFor } = await idleFixture(t, {
    active: true,
    seed: (s) =>
      s.queue.push({
        id: 'synthetic-hook',
        kind: 'publish',
        project: s.projects[0].id,
      }),
  })
  assert.equal(before.active[0].id, 'synthetic-hook')
  assert.equal(before.queue.length, 0)
  await check()
  await delay(1750)
  const held = await run.state()
  assert.equal(held.nonce, before.nonce)
  assert.equal(held.active[0].id, 'synthetic-hook')
  assert(!held.desktop.restartAt && !held.desktop.backup)
  fs.writeFileSync(path.join(data, 'release.fixture'), 'ok')
  await waitFor((s) => !s.active.length)
  const completed = await waitFor((s) => s.version === '1.1.0')
  for (const dir of [completed.desktop.backup, data])
    assert.equal(
      fs.readFileSync(path.join(dir, 'finished.fixture'), 'utf8'),
      'completed',
    )
  await run.stop()
})
test('Healthy Scout heartbeats are persisted without starving idle upgrades', async (t) => {
  const token = 'scout-fixture'
  const { run, check, waitFor, data } = await idleFixture(t, {
    seed: (s) => {
      s.scouts = [
        {
          id: 'fixture',
          project: s.projects[0].id,
          token: digest(token),
          issue: '',
        },
      ]
    },
  })
  await check()
  const postPulse = async () => {
    const res = await fetch(run.url + '/incident', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      body: JSON.stringify({ issue: '' }),
    })
    assert.equal(res.status, 200)
  }
  await postPulse()
  await waitFor((s) => s.desktop.restartAt)
  await postPulse()
  assert((await run.state()).desktop.restartAt)
  const updated = await waitFor((s) => s.version === '1.1.0')
  assert(workspace(data).scouts[0].last)
  assert.equal(
    workspace(data).scouts[0].last,
    workspace(updated.desktop.backup).scouts[0].last,
  )
})
test('Turning off updates during countdown persists across launches, manual checks still work', async (t) => {
  const { run, before, root, app, check, waitFor } = await idleFixture(t)
  await check()
  await waitFor((s) => s.desktop.restartAt)
  assert.equal(await run.control('automatic', { enabled: false }, 'bad'), 403)
  assert.equal(await run.control('automatic', { enabled: false }), 200)
  assert.equal(read(path.join(root, 'desktop.json')).automatic, false)
  await delay(1800)
  const disabled = await run.state()
  assert.equal(disabled.nonce, before.nonce)
  assert(!disabled.desktop.automatic && !disabled.desktop.restartAt)
  await run.stop()
  const a = await boot(t, app, root)
  const manual = await a.state()
  assert.equal(manual.version, '1.0.0')
  assert(!manual.desktop.automatic && manual.desktop.pending)
  assert.equal(manual.desktop.checked, disabled.desktop.checked)
  assert.equal(await a.control('check'), 200)
  for (let i = 0; i < 100; i++) {
    if ((await a.state()).desktop.checked > manual.desktop.checked) break
    await delay(50)
  }
  assert((await a.state()).desktop.checked > manual.desktop.checked)
  assert.equal(await a.control('schedule'), 200)
  // The HTTP response precedes the launcher's persisted status message.
  const target = manual.desktop.pending.name
  assert(target)
  for (let i = 0; i < 100 && !(await a.state()).desktop.install; i++)
    await delay(50)
  assert.equal((await a.state()).desktop.install, target)
  assert.equal(read(path.join(root, 'desktop.json')).install, target)
  assert.equal(await a.control('automatic', { enabled: false }), 200)
  assert(!(await a.state()).desktop.install)
  await a.stop()
  const b = await boot(t, app, root)
  assert.equal((await b.state()).version, '1.0.0')
  assert.equal(await b.control('automatic', { enabled: true }), 200)
  let installed
  for (let n = 0; n < 180 && !installed; n++) {
    try {
      installed = (await b.state()).version === '1.1.0'
    } catch {}
    await delay(45)
  }
  assert(installed)
  await b.stop()
})

// A cold runner can exhaust browser startup before any page exists.
// Retry only this launch failure, once, with the same sandbox and signal.
async function desktopBrowser(t) {
  const { openBrowser, BrowserUnavailable } = await import('./browser.mjs')
  try {
    return await openBrowser(t.signal)
  } catch (e) {
    if (
      t.signal.aborted ||
      !(e instanceof BrowserUnavailable) ||
      !e.message.startsWith('Cannot launch a sandboxed browser.')
    )
      throw e
    t.diagnostic('Retrying sandboxed browser startup once before page setup')
    return openBrowser(t.signal)
  }
}

test('About and contextual help work offline and leave project drafts untouched', async (t) => {
  const folder = temp(t)
  const app = fakeInstall(folder)
  const root = path.join(folder, 'user')
  sample(root)
  const run = await boot(t, app, root)
  const browser = await desktopBrowser(t)
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(7000)
  const writes = []
  const errors = []
  // Keep the runner's network isolation. Relay only GETs to the test fixture.
  await page.route('**/*', async (route) => {
    const request = route.request()
    if (
      request.method() !== 'GET' ||
      new URL(request.url()).origin !== run.url
    ) {
      writes.push(request.url())
      return route.abort()
    }
    const response = await route.fetch({ maxRedirects: 0 })
    await route.fulfill({ response })
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(run.url + '/#Overview')
  await page.locator('aside [data-val="About"]').click()
  await page.locator('.fd-about').waitFor()
  assert.match(await page.locator('.fd-intro').innerText(), /1\.0\.0.*Desktop/)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 820 })
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    const info = page.locator('.fd-about [data-help="deploy"]')
    await info.focus()
    await page.keyboard.press('Enter')
    await page.locator('.fd-explain[open]').waitFor()
    assert.match(
      await page.locator('#fd-detail').innerText(),
      /local release ZIP/,
    )
    await page.keyboard.press('Escape')
    await page.locator('.fd-explain').waitFor({ state: 'detached' })
    assert(await info.evaluate((b) => document.activeElement === b))
  }
  await page.locator('.fd-intro [data-val="Projects"]').click()
  await page.locator('[data-go="new"]').first().click()
  const form = page.locator('form[data-form="create"]')
  await form.locator('[name=brief]').fill('Keep my local draft')
  await form.locator('[data-help="deploy"]').click()
  assert.equal(await page.locator('dialog[open]').count(), 2)
  assert.equal(await page.locator('.fd-explain .link').count(), 0)
  await page.locator('[aria-label="Close help"]').click()
  assert.equal(
    await form.locator('[name=brief]').inputValue(),
    'Keep my local draft',
  )
  assert.equal(await form.locator('[name=deploy]').isChecked(), false)
  assert.deepEqual(writes, [])
  assert.deepEqual(errors, [])
  await page.close()
  await run.stop()
})

for (const outcome of ['skip', 'finish']) {
  test(
    'Guided tour remembers ' +
      outcome +
      ' and replays from About without dispatching work',
    async (t) => {
      const folder = temp(t),
        app = fakeInstall(folder),
        root = path.join(folder, 'user')
      const browser = await desktopBrowser(t)
      t.after(() => browser.close())
      const start = async () => {
        const run = await boot(t, app, root)
        const page = await browser.newPage({
          viewport: { width: outcome === 'skip' ? 390 : 1300, height: 850 },
        })
        page.setDefaultTimeout(6000)
        const writes = []
        await page.route('**/*', async (route) => {
          const r = route.request()
          if (new URL(r.url()).origin !== run.url) return route.abort()
          if (r.method() !== 'GET') {
            writes.push(r.postDataJSON())
            if (r.postDataJSON().action !== 'dismissTour') return route.abort()
          }
          const response = await route.fetch({ maxRedirects: 0 })
          await route.fulfill({ response })
        })
        await page.goto(run.url + '/')
        await page.locator('#page .hero').waitFor()
        return { run, page, writes }
      }
      const { page, run, writes } = await start()
      const press = (k) => page.locator('[data-tour="' + k + '"]').click()
      const step = () => page.locator('.fd-tour-section').textContent()
      const before = await run.state()
      assert.equal(before.welcomeTour, true)
      assert.equal(await step(), 'Welcome to Flight Director')
      await press('next')
      assert.equal(await step(), 'Providers')
      await press('back')
      assert.equal(await step(), 'Welcome to Flight Director')
      if (outcome === 'finish') {
        for (const title of [
          'Providers',
          'Usage',
          'Agents',
          'Chief chat',
          'Projects',
        ]) {
          await press('next')
          assert.equal(await step(), title)
          assert(await page.locator('.fd-tour-light').isVisible(), title)
          assert(await page.locator('[data-tour="skip"]').isVisible())
        }
      }
      const saved = page.waitForResponse((r) => r.url() === run.url + '/action')
      await press(outcome === 'skip' ? 'skip' : 'next')
      assert((await saved).ok())
      assert.equal(await page.locator('.fd-tour').count(), 0)
      assert.deepEqual(writes, [{ action: 'dismissTour' }])
      const after = await run.state()
      assert.equal(after.welcomeTour, false)
      for (const key of [
        'projects',
        'agents',
        'settings',
        'usage',
        'chat',
        'queue',
        'active',
        'scouts',
      ])
        assert.deepEqual(after[key], before[key])
      await page.unrouteAll({ behavior: 'wait' })
      await page.close()
      await run.stop()
      // A new coordinator and new browser context use the same local workspace.
      const fresh = await start()
      const q = (s) => fresh.page.locator(s)
      assert.equal(await q('.fd-tour').count(), 0)
      await q('.composer textarea').fill('Keep this draft')
      await fresh.page.goto(fresh.run.url + '/#About')
      await q('[data-go=tour]').click()
      await q('[data-tour=next]').click()
      await fresh.page.keyboard.press('Escape')
      await q('.fd-tour').waitFor({ state: 'detached' })
      await q('.fd-about').waitFor()
      await q('[data-go=tour]').click()
      await q('[data-tour=skip]').click()
      await fresh.page.goto(fresh.run.url + '/#Overview')
      assert.equal(
        await q('.composer textarea').inputValue(),
        'Keep this draft',
      )
      assert.deepEqual(fresh.writes, [])
      assert.equal((await fresh.run.state()).welcomeTour, false)
      await fresh.page.unrouteAll({ behavior: 'wait' })
      await fresh.page.close()
      await fresh.run.stop()
    },
  )
}

test('A Scout can test the right workspace without repairs, report one outage, recover, lose contact and be revoked', async (t) => {
  const folder = temp(t),
    app = fakeInstall(folder),
    root = path.join(folder, 'user')
  sample(root)
  const run = await boot(t, app, root)
  const before = await run.state(),
    project = before.projects[0].id
  const action = async (b) =>
    fetch(run.url + '/action', {
      method: 'POST',
      headers: { 'x-fd': before.nonce },
      body: JSON.stringify(b),
    })
  const { result: token } = await (
    await action({
      action: 'scout',
      name: 'Local monitor',
      scope: 'HTTP',
      project,
    })
  ).json()
  assert.match(token, /^[a-f0-9]{64}$/)
  const report = (issue, key = token) =>
    fetch(run.url + '/incident', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key },
      body: JSON.stringify({ issue }),
    })
  assert.equal((await report('outage', 'wrong')).status, 400)
  assert.equal((await report('outage')).status, 200)
  assert.equal((await report('outage')).status, 200)
  const child = spawn(
    process.execPath,
    [path.join(home, 'scout.mjs'), '--test'],
    { env: { ...process.env, FD_TOKEN: token, FD_SERVER: run.url } },
  )
  const [code] = await once(child, 'exit')
  assert.equal(code, 0)
  const during = await run.state()
  assert.equal(during.scouts[0].issue, 'outage')
  assert(!JSON.stringify(during).includes(token))
  assert.equal(during.queue.length, 0)
  assert(during.projects[0].shelved)
  assert.equal((await report('')).status, 200)
  assert.equal((await report('')).status, 200)
  assert.equal(
    (await action({ action: 'scoutAlerts', test: true })).status,
    200,
  )
  const next = await run.state()
  assert.deepEqual(
    next.activity.filter((e) => e.scout && e.alert).map((e) => e.scout),
    ['local-test', 'recovery', 'remote-test', 'issue'],
  )
  const { checkHeartbeats } = await import('./notices.mjs')
  const eng = new Director(next, root, () => {})
  assert(checkHeartbeats(eng, next.scouts[0].last + 181000))
  assert(!checkHeartbeats(eng, next.scouts[0].last + 370000))
  assert.equal(next.activity[0].scout, 'offline')
  await action({ action: 'removeScout', scout: next.scouts[0].id })
  assert.equal((await report('outage')).status, 400)
  await run.stop()
})

test('Mac Scout notifications are opt-in and generic even when incident content is private', async (t) => {
  const { notices } = await import('./notices.mjs')
  const root = temp(t),
    s = initial(),
    calls = []
  const n = notices(
    s,
    root,
    () => {},
    'darwin',
    (...args) => calls.push(args),
  )
  const emit = (id) => {
    s.activity.unshift({
      id,
      alert: true,
      scout: 'issue',
      detail: 'private message',
    })
    n.deliver()
  }
  emit(1)
  assert.equal(calls.length, 0)
  n.enable(true)
  emit(2)
  n.deliver()
  assert.equal(calls.length, 1)
  assert(!JSON.stringify(calls).includes('private message'))
  calls[0].at(-1)(Error('unavailable'))
  assert.match(n.status.message, /failed/)
  n.enable(false)
  emit(3)
  assert.equal(calls.length, 1)
})

// Load the browser module the same way as the update panel in channel.test.mjs.
const { fdRepo } = await import('./improvements.mjs')
const { scoutSnapshot, scoutRepo } = await import(
  'data:text/javascript;base64,' +
    fs
      .readFileSync(new URL('./public/scouts.js', import.meta.url))
      .toString('base64')
)

test('Overview counts the GitHub Scout once, independent of PR volume or project registrations', () => {
  const now = 1700000000000
  const s = initial()
  s.maintainer={scout:true}
  assert.deepEqual(scoutSnapshot(s, now), { rows: [], online: 0 })
  s.reviewScout = { enabled: false, checked: now }
  assert.equal(scoutSnapshot(s, now).rows.length, 0)
  s.reviewScout = { enabled: true, items: [{ number: 3 }, { number: 2 }] }
  assert.equal(scoutSnapshot(s, now).online, 0)
  assert.equal(scoutSnapshot(s, now).rows[0].label, 'Waiting')
  s.reviewScout.checked = now
  const view = scoutSnapshot(s, now + 300000)
  assert.equal(view.online, 1)
  assert.equal(view.rows.length, 1)
  assert.equal(view.rows[0].target, fdRepo.name)
  assert.equal(scoutRepo, fdRepo.name)
  assert.equal(view.rows[0].checked, now)
  assert.equal(view.rows[0].label, 'Watching')
})

test('GitHub failures preserve the last good check and go offline until a successful retry', () => {
  const s = initial()
  s.maintainer={scout:true}
  const now = 1700000000000
  s.reviewScout = { enabled: true, checked: now, error: 'Read failed' }
  const failed = scoutSnapshot(s, now + 1)
  assert.equal(failed.online, 0)
  assert.equal(failed.rows[0].label, 'Retry pending')
  assert.equal(failed.rows[0].checked, now)
  s.reviewScout.error = ''
  s.reviewScout.checked = now + 2
  assert.equal(scoutSnapshot(s, now + 2 + 359999).online, 1)
  const stale = scoutSnapshot(s, now + 2 + 360000)
  assert.equal(stale.online, 0)
  assert.equal(stale.rows[0].label, 'Overdue')
  s.reviewScout.checked = now + 400000
  assert.equal(scoutSnapshot(s, now + 400000).online, 1)
})

test('Overview separates reporting health, incident status and test messages without exposing tokens', () => {
  const now = 1700000000000
  const s = initial()
  s.maintainer={scout:true}
  s.reviewScout = { enabled: true, checked: now }
  s.projects = [{ id: 'p', name: 'Billing', shelved: true }]
  const scout = {
    name: 'Health',
    scope: 'API latency',
    project: 'p',
    token: 'private',
  }
  s.scouts = [
    { ...scout, last: now - 179999 },
    { ...scout, last: now, issue: 'Unavailable' },
    { ...scout, last: now - 180000 },
    { ...scout, last: 0, tested: now },
  ]
  const { online, rows } = scoutSnapshot(s, now)
  assert.equal(online, 3)
  assert.deepEqual(
    rows.map((r) => r.label),
    ['Watching', 'Healthy', 'Online · issue', 'Offline', 'Waiting'],
  )
  assert.equal(rows[1].target, 'Billing')
  assert.equal(rows[1].scope, 'API latency')
  assert.equal(rows[4].checked, 0)
  assert(!JSON.stringify(rows).includes('private'))
  assert.equal(scoutSnapshot(s, now + 1).online, 2)
  delete s.reviewScout
  assert.equal(scoutSnapshot(s, now + 1).online, 1)
})

test('Dream journal collapses, shelves, restores and creates a draft at phone and desktop widths', async (t) => {
  for (const width of [1366, 390]) await exercise(width)
  async function exercise(width) {
    const root = path.join(temp(t), 'user'),
      app = fakeInstall(temp(t))
    const data = sample(root),
      file = path.join(data, 'state.json'),
      s = read(file)
    s.welcomeTour = false
    const chiefName = 'Atlas <b>A</b> &copy;'
    s.agents.find((a) => a.role === 'Chief').name = chiefName
    s.projects[0].shelved = false
    s.settings.routing.mode = 'auto'
    s.dreams = [
      {
        id: 'sample',
        title: 'An idea for the next build',
        agent: s.agents[1].id,
        minutes: 5,
        status: 'Complete',
        created: Date.now(),
        rounds: Array.from({ length: 11 }, (_, i) => 'Example round ' + (i + 1)),
        error: 'Time limit reached',
      },
    ]
    atomic(file, s)
    const run = await boot(t, app, root)
    const browser = await desktopBrowser(t)
    t.after(() => browser.close())
    const page = await browser.newPage()
    page.setDefaultTimeout(9000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', async (route) => {
      const req = route.request()
      if (new URL(req.url()).origin !== run.url) return route.abort()
      if (
        req.method() !== 'GET' &&
        !['shelveDream', 'promoteDream', 'deleteDream'].includes(
          req.postDataJSON().action,
        )
      )
        return route.abort()
      const response = await route.fetch({ maxRedirects: 0 })
      await route.fulfill({ response })
    })
    const click = (op) =>
      page
        .locator('[data-go="' + op + '"]')
        .first()
        .click()
    const ok = () => page.locator('dialog[open] [type=submit]').click()
    await page.goto(run.url + '/#Dream%20Lab')
    await page.locator('.dream-toggle').waitFor()
    await page.setViewportSize({ width, height: 844 })
    assert.equal(
      await page.locator('.dream-toggle').getAttribute('aria-expanded'),
      'false',
    )
    await click('toggleDream')
    assert.equal(await page.locator('.dream-entry details').count(), 11)
    assert(
      await page.getByText('Example round 11', { exact: true }).isVisible(),
    )
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    await click('askDream')
    const button = page.locator('dialog[open] [type=submit]')
    assert.equal((await button.innerText()).trim(), 'Ask ' + chiefName)
    assert.equal(await button.locator('b').count(), 0)
    const notice = await page.locator('dialog[open]').innerText()
    assert.match(notice, /selected rounds/)
    assert.match(notice, /cloud provider.*Local first/i)
    assert.match(notice, /Local only/)
    assert.equal(
      await page.locator('dialog input[name=sharingRevision]').inputValue(),
      s.settings.routing.revision ?? 'initial',
    )
    assert.equal(
      await page.locator('dialog input[name=sharing]').inputValue(),
      'auto',
    )
    assert.equal(
      await page.locator('dialog select[name=round]').inputValue(),
      'all',
    )
    await page.keyboard.press('Escape')
    await click('toggleDream')
    assert.equal(
      await page.locator('.dream-toggle').getAttribute('aria-expanded'),
      'false',
    )
    assert.equal(await page.locator('.dream-entry details').count(), 0)
    assert(!(await page.getByText('Example round 11', { exact: true }).isVisible()))
    for (const shelved of [true, false]) {
      await click('shelveDream')
      await page.locator('.dream-toggle').waitFor({ state: 'hidden' })
      const saved = (await run.state()).dreams[0]
      assert.equal(saved.shelved, shelved)
      assert.deepEqual(saved.rounds, s.dreams[0].rounds)
      const value = shelved ? '1' : '0'
      await page.locator('[data-go="dreamFilter"][data-val="' + value + '"]').click()
      await page.locator('.dream-toggle').waitFor()
    }
    await click('promote')
    assert.equal(
      await page.locator('dialog textarea[name=brief]').inputValue(),
      'Example round 11',
    )
    await ok()
    await page.waitForURL('**/#Projects/*')
    const draft = (await run.state()).projects[0]
    assert.equal(draft.brief, 'Example round 11')
    assert.equal(draft.status, 'Ready')
    assert(!draft.deploy)
    await page.goto(run.url + '/#Dream%20Lab')
    await click('deleteDream')
    await page.keyboard.press('Escape')
    assert.equal((await run.state()).dreams.length, 1)
    await click('deleteDream')
    await ok()
    await page.getByText('Room for new ideas').waitFor()
    const final = await run.state()
    assert.equal(final.projects.length, 2)
    assert(!final.queue.length && !final.usage.length && !final.dreams.length)
    assert.deepEqual(errors, [])
    await page.unrouteAll({ behavior: 'wait' })
    await page.close()
  }
})

test('Owner server imports the signed baseline and downloads the exact proposed snapshot', async (t) => {
  const { sourceCopy, sourceHash, fdRepo } = await import('./improvements.mjs')
  const { workflowBlob, requiredTests } = await import('./maintainer.mjs')
  const { fingerprint } = await import('./evidence.mjs')
  const { default: zip } = await import('./zip.cjs')
  const linked = process.platform === 'darwin'
  const releases = linked ? fs.realpathSync(fs.mkdtempSync('/tmp/fd-mac-')) : temp(t)
  if (linked) t.after(() => fs.rmSync(releases,{recursive:true,force:true}))
  const bundle = path.join(releases,'Review-test')
  fs.mkdirSync(bundle)
  const root = path.join(bundle,'Workspace'), app = path.join(bundle,'Owner')
  fs.renameSync(fakeInstall(bundle),app)
  const paths = [
    'HANDOFF.md',
    'README.md',
    'maintainer.mjs',
    'maintainer.test.mjs',
    'public/maintainer.js',
    'desktop.test.mjs',
    'public/help.js',
    'server.mjs',
  ]
  for (const name of [...Object.keys(sourceCopy()), ...paths]) {
    const file = path.join(app, name)
    if (!fs.existsSync(file)) fs.copyFileSync(path.join(home, name), file)
  }
  // Stand in for a previously extracted release. The running server will be different.
  const separate = path.join(path.dirname(app), 'SignedBase')
  const names = [
    ...paths,
    'acceptance.mjs',
    'evidence.mjs',
    'dispatch.mjs',
    'public/roles.mjs',
    'github.mjs',
    'learning.mjs',
    'connections.mjs',
    'brief.mjs',
  ]
  const original = Object.fromEntries(
    names.map((name) => {
      const body = fs.readFileSync(path.join(app, name), 'utf8')
      const f = path.join(separate, name)
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, body)
      return [name, body]
    }),
  )
  const changes = Object.fromEntries(
    paths.map((name) => [name, 'Test snapshot for ' + name]),
  )
  const hashes = (obj) =>
    Object.fromEntries(Object.entries(obj).map(([n, b]) => [n, digest(b)]))
  const head = 'b'.repeat(40),
    base = 'a'.repeat(40),
    number = 27,
    tree = 'c'.repeat(40)
  const marker = 'PRIVATE-OWNER-SYNTHETIC-109'
  const scope = {
    marker,
    number,
    head,
    base,
    tree,
    fileHashes: hashes(changes),
    baselineHashes: hashes(original),
    target: 'fd-source-v1.0.0',
    branch: 'fd-review/testing',
    title: 'Test only',
  }
  const owner = { id: 990000000000001, login: 'fixture' }
  const pr = {
    number,
    title: scope.title,
    user: owner,
    state: 'open',
    draft: true,
    head: { sha: head, ref: scope.branch, repo: fdRepo },
    base: { sha: base, ref: scope.target, repo: fdRepo },
  }
  const sha = (b) =>
    createHash('sha1')
      .update('blob ' + Buffer.byteLength(b) + '\0' + b)
      .digest('hex')
  const entries = (files) =>
    Object.entries(files).map(([name, b]) => ({
      path: 'FlightDirector/' + name,
      type: 'blob',
      mode: '100644',
      sha: sha(b),
      size: Buffer.byteLength(b),
    }))
  const proposed = { ...original, ...changes }
  const replies = {
    '': {
      ...fdRepo,
      owner,
      private: true,
      permissions: { admin: true },
      full_name: fdRepo.name,
      default_branch: 'main',
    },
    '/pulls/27': pr,
    '/pulls?state=open&per_page=100': [pr],
    '/branches?per_page=100': [],
    '/releases?per_page=100': [],
    ['/git/commits/' + head]: {
      sha: head,
      tree: { sha: tree },
      parents: [{ sha: base }],
    },
    ['/git/commits/' + base]: { sha: base, tree: { sha: base } },
    ['/git/trees/' + tree + '?recursive=1']: {
      sha: tree,
      truncated: false,
      tree: entries(proposed),
    },
    ['/git/trees/' + base + '?recursive=1']: {
      sha: base,
      truncated: false,
      tree: entries(original),
    },
    ['/actions/runs?event=pull_request&head_sha=' + head + '&per_page=100']: {
      total_count: 1,
      workflow_runs: [
        {
          path: '.github/workflows/fd-regression.yml',
          event: 'pull_request',
          head_sha: head,
          head_branch: scope.branch,
          head_repository: fdRepo,
          pull_requests: [pr],
          id: 52,
          node_id: 'fixture52',
          run_attempt: 2,
          status: 'completed',
          conclusion: 'success',
        },
      ],
    },
    ['/contents/.github/workflows/fd-regression.yml?ref=' + base]: {
      sha: workflowBlob,
    },
    '/actions/runs/52/attempts/2/jobs': {
      total_count: 1,
      jobs: [
        {
          id: 89,
          name: 'FD regression',
          head_sha: head,
          run_id: 52,
          run_attempt: 2,
          status: 'completed',
          conclusion: 'success',
          steps: ['Check the submitted revision', 'Run the offline suite'].map(
            (name, i) => ({ name, number: i + 4, conclusion: 'success' }),
          ),
        },
      ],
    },
    '/actions/jobs/89/logs':
      requiredTests.map((name) => '✔ ' + name + ' (1ms)\n').join('') +
      'ℹ tests ' +
      requiredTests.length +
      '\nℹ suites 0\nℹ pass ' +
      requiredTests.length +
      '\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 10',
  }
  const single = replies['/actions/jobs/89/logs']
  replies['/actions/runs/52/attempts/2/logs'] = { step: single, job: single }
  for (const b of Object.values(changes))
    replies['/git/blobs/' + sha(b)] = {
      sha: sha(b),
      encoding: 'base64',
      content: Buffer.from(b).toString('base64'),
    }
  // Substitute the network boundary only. Start from an empty review queue.
  const file = path.join(app, 'server.mjs')
  // Exercise both desktop supervisors offline in a private temporary directory.
  const body = fs.readFileSync(file, 'utf8')
    .replace("process.platform === 'darwin' && !offlineTest", "process.platform === 'darwin'")
    .replaceAll('releaseHome, maintain', JSON.stringify(releases)+', maintain')
    .replace('=== releaseHome', '=== '+JSON.stringify(releases))
    .replace('serveReview(releaseHome,', 'serveReview('+JSON.stringify(releases)+',')
  assert.match(body, /const ownerReviewPolicy = null/)
  const stub =
    "import { github } from './github.mjs'\nconst request=async(endpoint,write)=>{ if(endpoint==='graphql'&&write.query.startsWith('query '))return " +
    JSON.stringify(
      finalRead(
        owner,
        true,
        pr,
        Object.values(replies).find((x) => x.workflow_runs).workflow_runs[0],
      ),
    ) +
    "; if(write)throw Error('writes forbidden'); if(endpoint==='/user')return " +
    JSON.stringify(owner) +
    '; const responses=' +
    JSON.stringify(replies) +
    '; const key=endpoint.slice(' +
    ('/repos/' + fdRepo.name).length +
    ");if(!Object.hasOwn(responses,key))throw Error('unknown fixture request');return responses[key] }"
  fs.writeFileSync(
    file,
    body
      .replace("import { github, request } from './github.mjs'", () => stub)
      .replace(
        'const ownerReviewPolicy = null',
        'const ownerReviewPolicy = ' + JSON.stringify(scope),
      ),
  )
  const data = path.join(sample(root), 'state.json'),
    s = read(data)
  s.github = { account: owner, repos: [] }
  s.settings.routing.mode = 'cloud'
  const old = s.projects[0]
  old.self = true
  old.improvement = {}
  old.files = { 'server.mjs': marker }
  atomic(data, s)
  const run = await boot(t, app, root)
  const headers = {
    'x-fd': (await run.state()).nonce,
    'content-type': 'application/json',
  }
  if (linked) {
    const daily = fakeInstall(temp(t)), dailyRoot = temp(t)
    const dailyData = path.join(sample(dailyRoot),'state.json')
    atomic(dailyData,{...read(dailyData),github:s.github})
    fs.writeFileSync(path.join(daily,'server.mjs'),body.replace("import { github, request } from './github.mjs'",()=>stub))
    const client = await boot(t,daily,dailyRoot)
    const snapshot = await client.state()
    assert(snapshot.maintainer.ownerDesktop)
    assert(!(await run.state()).maintainer.ownerDesktop)
    const send = async(action,session,nonce=snapshot.nonce) => fetch(client.url+'/maintainer',{
      method:'POST',headers:{'x-fd':nonce,'content-type':'application/json'},
      body:JSON.stringify({op:'ownerDesktop',action,session})
    })
    assert.equal((await send({op:'dashboard'},null,'wrong')).status,403)
    const reply = await (await send({op:'dashboard'})).json()
    assert(reply.session,reply.error)
    assert.equal(reply.result.list[0].head,head)
    const inspected = await (await send({op:'inspect',number,head,base,target:scope.target},reply.session)).json()
    assert(inspected.result?.item.sourceReview,inspected.error)
    assert(!JSON.stringify(reply).includes(marker))
    assert.equal(read(dailyData).projects.length,1)
  }
  const ownerFiles = await import((await import('node:url')).pathToFileURL(path.join(app, 'improvements.mjs')).href)
  assert.throws(() => ownerFiles.sourceCopy(), /owner review/i)
  const ordinary = await fetch(run.url + '/action', {
    method: 'POST', headers,
    body: JSON.stringify({ action: 'improve', brief: 'Do not copy' }),
  })
  assert(!ordinary.ok)
  assert.match((await ordinary.json()).error, /owner review/i)
  assert.equal(read(data).projects.length, 1)
  const denied = await fetch(run.url + '/files?id=' + old.id, { headers })
  assert(!denied.ok)
  assert.match((await denied.json()).error, /owner review/i)
  const intake = async () =>
    fetch(run.url + '/maintainer', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        op: 'audit',
        confirm: 'Review #27',
        number,
        head,
        base,
        target: scope.target,
      }),
    })
  const response = await intake()
  const result = await response.json()
  assert.equal(response.status, 200, result.error)
  const state = read(data),
    p = state.projects.find((x) => x.id === result.id)
  assert(!JSON.stringify(p).includes(marker))
  assert.equal(p.improvement.baseline, sourceHash(original))
  assert.equal(p.auditOnly, fingerprint(proposed))
  const receipt = state.maintainer.reviews[number].receipt
  assert.equal(receipt.github.job, 89)
  assert.equal(receipt.github.attempt, 2)
  assert.equal(receipt.intake.serverBlob, sha(original['server.mjs']))
  assert.equal(receipt.intake.changedBlobsMatched, paths.length)
  assert.equal(receipt.snapshot, p.auditOnly)
  assert.equal(p.improvement.review.evidence, fingerprint(receipt))
  const url = run.url + '/files?id=' + p.id
  const r = await fetch(url, { headers })
  assert.equal(r.status, 200)
  const archive = zip.unzipSync(new Uint8Array(await r.arrayBuffer()))
  assert.deepEqual(Object.keys(archive).sort(), names.sort())
  for (const name of names)
    assert.equal(Buffer.from(archive[name]).toString('utf8'), proposed[name])
  fs.appendFileSync(path.join(separate, 'server.mjs'), 'changed')
  assert.match((await (await intake()).json()).error, /baseline differs/)
  assert(!(await fetch(url, { headers })).ok)
})

test('Phone and desktop submit dreams with assigned Ollama and retain the journal', async (t) => {
  const root = path.join(temp(t), 'user'),
    app = fakeInstall(temp(t)),
    file = path.join(sample(root), 'state.json'),
    s = read(file)
  s.welcomeTour = false
  s.settings.routing.mode = 'assigned'
  const a = s.agents[1]
  a.connection = { kind: 'local', model: 'fixture' }
  const rounds = Array.from({ length: 8 }, (_, i) => 'Saved idea ' + (i + 1))
  const direction = 'Explore judgment and memory.\n' + 'x'.repeat(2700)
  s.dreams = [
    {
      id: 'journal',
      agent: a.id,
      title: 'Retain these',
      rounds,
      created: Date.now(),
      minutes: 2,
      status: 'Complete',
    },
  ]
  atomic(file, s)
  const run = await boot(t, app, root)
  const initial = await run.state()
  for (const missing of [
    {},
    { sharing: 'assigned' },
    { sharingRevision: 'initial' },
  ]) {
    const res = await fetch(run.url + '/action', {
      method: 'POST',
      headers: { 'x-fd': initial.nonce },
      body: JSON.stringify({
        action: 'dream',
        agent: a.id,
        minutes: 1,
        ...missing,
      }),
    })
    assert(!res.ok)
    assert.match((await res.json()).error, /sharing/i)
  }
  assert.equal((await run.state()).dreams.length, 1)
  const browser = await desktopBrowser(t)
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (route) => {
    const req = route.request()
    if (
      new URL(req.url()).origin !== run.url ||
      (req.method() !== 'GET' &&
        !['dream', 'continueDream', 'stopDream'].includes(
          req.postDataJSON().action,
        ))
    )
      return route.abort()
    await route.fulfill({ response: await route.fetch({ maxRedirects: 0 }) })
  })
  const click = (op, attr = '') =>
    page
      .locator('[data-go="' + op + '"]' + attr)
      .first()
      .click()
  const journal = '[data-val="journal"]'
  const dialog = page.locator('dialog[open]')
  await page.goto(run.url + '/#Dream%20Lab')
  await click('toggleDream', journal)
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 844 })
    for (const op of ['continueDream', 'dream']) {
      await click(op)
      if (op === 'continueDream') {
        assert.equal(await dialog.locator('[name=history]').inputValue(), 'all')
        assert.match(await dialog.innerText(), /start round 9/)
        assert.match(await dialog.innerText(), /All 8 rounds/)
        const steer = dialog.getByLabel('Steer the dream', {exact:false})
        await steer.fill(direction)
        assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        await page.keyboard.press('Escape')
        assert.equal((await run.state()).queue.length, 0)
        await click(op)
        assert.equal(await steer.inputValue(), '')
        await steer.fill(direction)
        if (width === 1366) await dialog.locator('[name=history]').selectOption('recent')
      }
      if (op === 'dream')
        await dialog.locator('select[name=agent]').selectOption(a.id)
      assert.match(
        await dialog.innerText(),
        /fixed Ollama.*only that local model/,
      )
      assert.match(await dialog.innerText(), /other agents.*cloud provider/i)
      await dialog.locator('[type=submit]').click()
      await dialog.waitFor({ state: 'hidden' })
      await page.locator('[data-go=stopDream]').waitFor()
      assert.match(page.url(), /#Dream%20Lab$/)
      const state = await run.state()
      assert.equal(state.queue.length, 1)
      const id = state.queue[0].dream
      if (op === 'continueDream') {
        assert.equal(id, 'journal')
        assert.deepEqual(state.dreams.find(d => d.id === id).continuation,
          { history: width === 390 ? 'all' : 'recent', direction, after: 8 })
      }
      assert.equal(state.dreams.find((d) => d.id === id).agent, a.id)
      assert.deepEqual(
        state.dreams.find((d) => d.id === 'journal').rounds,
        rounds,
      )
      assert.deepEqual(
        await page.locator('#dream-journal details p').allTextContents(),
        rounds,
      )
      await click('stopDream')
      await page.locator('[data-go=stopDream]').waitFor({ state: 'detached' })
    }
  }
  assert(!(await run.state()).usage.length)
  assert.deepEqual(errors, [])
  await page.unrouteAll({ behavior: 'wait' })
  await page.close()
})

test('Two windows cannot overwrite a newer project brief from a Dream preview', async (t) => {
  const root = path.join(temp(t), 'user')
  const file = path.join(sample(root), 'state.json')
  const s = read(file)
  s.welcomeTour = false
  const p = s.projects[0]
  p.shelved = false
  const other = { ...structuredClone(p), id: 'second-project', brief: 'Different brief' }
  s.projects.push(other)
  s.dreams = [{
    id: 'handoff',
    agent: s.agents[1].id,
    title: 'Private sample title',
    rounds: ['Retain the idea'],
    minutes: 1,
    status: 'Complete',
    created: Date.now(),
  }]
  atomic(file, s)
  const run = await boot(t, fakeInstall(temp(t)), root)
  const browser = await desktopBrowser(t)
  t.after(() => browser.close())
  const tab = async (hash) => {
    const page = await browser.newPage()
    page.setDefaultTimeout(9000)
    await page.route('**/*', async (route) => {
      const req = route.request()
      if (new URL(req.url()).origin !== run.url ||
          (req.method() !== 'GET' &&
          !['promoteDream', 'update'].includes(req.postDataJSON().action)))
        return route.abort()
      await route.fulfill({ response: await route.fetch({ maxRedirects: 0 }) })
    })
    await page.goto(run.url + '/#' + hash)
    return page
  }
  const a = await tab('Dream%20Lab')
  const click = (page, op) => page.locator('[data-go="' + op + '"]').first().click()
  const submit = (page) => page.locator('dialog[open] [type=submit]').click()
  const brief = (page) => page.locator('dialog[open] [name=brief]')
  await click(a, 'toggleDream')
  await click(a, 'linkDream')
  const target = a.locator('dialog[open] select[name=project]')
  const labels = await target.locator('option').allTextContents()
  assert.equal(new Set(labels).size, labels.length)
  assert(labels.some((x) => x.includes(p.name) && x.includes(p.id)))
  assert(labels.some((x) => x.includes(other.name) && x.includes(other.id)))
  assert.equal(await target.inputValue(), '')
  await target.selectOption(p.id)
  await submit(a)
  await a.waitForURL('**/#Projects/' + p.id)
  const idea = async () => {
    await a.getByText('Private sample title', { exact: true }).first().click()
    await click(a, 'useIdea')
  }
  await idea()
  assert.match(await brief(a).inputValue(), /Keep all files.*Retain the idea/s)
  const b = await tab('Projects/' + p.id)
  await b.getByText('Team, files & checks', { exact: true }).click()
  await click(b, 'edit')
  await brief(b).fill('Saved in the second window')
  await submit(b)
  await brief(b).waitFor({ state: 'hidden' })
  const newer = (await run.state()).projects[0]
  assert.equal(newer.brief, 'Saved in the second window')
  await submit(a)
  await a.locator('dialog[open] #error').getByText(/project changed/i).waitFor()
  assert.equal((await run.state()).projects[0].deletionRevision, newer.deletionRevision)
  await a.keyboard.press('Escape')
  await a.reload()
  await idea()
  assert.match(await brief(a).inputValue(), /Saved in the second window.*Retain the idea/s)
  await submit(a)
  await brief(a).waitFor({ state: 'hidden' })
  const end = await run.state()
  assert(!end.projects.find((x) => x.id === other.id).dreamIdeas?.length)
  assert.equal(end.projects.find((x) => x.id === other.id).brief, other.brief)
  assert.match(end.projects[0].brief, /Saved in the second window.*Retain the idea/s)
  assert(!end.queue.length && !end.usage.length && !end.projects[0].deploy)
  assert(!JSON.stringify(end.activity).includes('Private sample title'))
})

test('Decision dialogs use inspected metadata when a dashboard is stale', async (t) => {
  const js=fs.readFileSync(new URL('./public/maintainer.js', import.meta.url), 'utf8')
  const browser=await desktopBrowser(t)
  const item={title:'Verified title',number:27,head:'a'.repeat(40),base:'b'.repeat(40),target:'base',authorId:990000000000001,sourceReview:true}
  const payloads=[],errors=[]
  const ci={passed:true,id:44,status:'success',attempt:3}
  let inspection='original'
  try{
   const tab=async(width)=>{
    const p=await browser.newPage({viewport:{width,height:890}})
    p.setDefaultTimeout(6000)
    p.on('pageerror',e=>errors.push(e.message))
    await p.route('**/*',async r=>{
     const q=r.request()
     if(q.url()==='http://fixture.invalid/')return r.fulfill({contentType:'text/html',body:'<dialog></dialog><p id="toast"></p>'})
     if(q.url()==='http://fixture.invalid/module.js')return r.fulfill({contentType:'text/javascript',body:js})
     if(q.url()!=='http://fixture.invalid/maintainer')return r.abort()
     const b=q.postDataJSON()
     if(b.op==='dashboard')return r.fulfill({json:{list:[{...item,title:'Earlier title',authorId:9}]}})
     const local={id:'review-'+inspection,passed:true,proof:'fe'.repeat(32),tests:{run:44,attempt:3,counts:{tests:319,pass:319,skipped:0},reportedPasses:[]}}
     if(b.op==='inspect')return r.fulfill({json:{item,ci,inspection,local,changes:[]}})
     if(b.op!=='preview'){errors.push(b.op);return r.abort()}
     payloads.push(b.inspected)
     if(b.inspected!==inspection)return r.fulfill({status:409,json:{error:'Inspect again'}})
     return r.fulfill({json:{view:{item,reviewId:local.id,proof:local.proof,ci},token:'synthetic'}})
    })
    await p.goto('http://fixture.invalid/')
    await p.evaluate(async()=>{
     const {maintainer:m}=await import('/module.js')
     document.body.addEventListener('click',e=>{if(e.target.dataset.maintain)m.click(e.target)})
     const d=new Promise(resolve=>m.view({github:{account:{id:990000000000001},repos:[{id:990000000000002,write:true}]},nonce:'synthetic'},{title:()=>'',esc:String,render:resolve,toast:t=>document.querySelector('#toast').textContent=t}))
     await d
     await m.click({dataset:{maintain:'inspect',id:'27'}})
    })
    await p.locator('[data-maintain=accept]').click()
    const decision=await p.locator('dialog').innerText()
    assert(decision.includes('Verified title') && !decision.includes('Earlier title'))
    assert.equal(await p.locator('[name=send]').count(),0)
    await p.locator('[name=secondLook]').check()
    await p.locator('[name=note]').fill('Synthetic test only')
    return p
   }
   const a=await tab(1280)
   inspection='replacement'
   const b=await tab(390)
   await a.locator('[data-maintain=preview]').click()
   await a.locator('#toast').getByText('Inspect again').waitFor()
   assert.equal(await a.locator('[data-maintain=decide]').count(),0)
   await b.locator('[data-maintain=preview]').click()
   await b.locator('[data-maintain=decide]').waitFor()
   const shown=await b.locator('dialog').innerText()
   assert(shown.includes('Verified title') && !shown.includes('Earlier title') && shown.includes('review-replacement') && shown.includes('fefefefefefe')&&shown.includes('GitHub run 44')&&shown.includes('Attempt 3'))
   assert.deepEqual(payloads,['original','replacement'])
   assert.deepEqual(errors,[])

  }finally{await browser.close()}
})

test('Model effort in the roster and profile survives reload without running inference', async (t) => {
  const root = path.join(temp(t), 'user'),
    app = fakeInstall(temp(t)),
    data = sample(root)
  const file = path.join(data, 'state.json'),
    state = read(file)
  state.welcomeTour = false
  state.settings.enabled.Codex = true
  const agent = state.agents.find((x) => x.role === 'Researcher')
  agent.additionalRoles = ['Developer']
  agent.roleModels = {
    Developer: { provider: 'Codex', model: 'astra', allowSwitch: true },
  }
  atomic(file, state)
  const server = path.join(app, 'server.mjs')
  fs.writeFileSync(
    server,
    fs.readFileSync(server, 'utf8').replace(
      'catalog = new Catalog(monitor)',
      `catalog = new Catalog(monitor)
 monitor.data.catalog.Codex={status:'Ready',models:[{id:'astra',name:'Astra',efforts:['low','high']}],time:Date.now()}`,
    ),
  )
  const run = await boot(t, app, root),
    browser = await desktopBrowser(t)
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', async (route) => {
      if (new URL(route.request().url()).origin !== run.url)
        return route.abort()
      const response = await route.fetch({ maxRedirects: 0 })
      await route.fulfill({ response })
    })
    await page.goto(run.url + '/#Agents')
    const box = page.locator(
      '[data-pick="' +
        agent.id +
        '"][data-role-model="Developer"] [data-effort]',
    )
    await box.selectOption('high')
    await page.waitForFunction(
      () =>
        document.querySelector('[data-role-model="Developer"] [data-effort]')
          ?.value === 'high' &&
        !document.querySelector('[data-role-model="Developer"] [data-effort]')
          .disabled,
    )
    await page.reload()
    await box.waitFor()
    assert.equal(await box.inputValue(), 'high')
    await page
      .locator('[data-go="agent"][data-val="' + agent.id + '"] td:first-child')
      .first()
      .click()
    const field = page.locator(
      'dialog [data-role-model="Developer"] [data-effort]',
    )
    assert.equal(await field.inputValue(), 'high')
    await field.selectOption('low')
    await page.locator('dialog [type=submit]').click()
    await page.locator('dialog[open]').waitFor({ state: 'detached' })
    const end = await run.state()
    assert.equal(
      end.agents.find((a) => a.id === agent.id).roleModels.Developer.effort,
      'low',
    )
    assert.equal(end.usage.length, 0)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await run.stop()
  }
})

test('Owner releases keep Atlas, independent review and Fin in a single desktop view', async t => {
  const browser = await desktopBrowser(t)
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  const js = fs.readFileSync(new URL('./public/maintainer.js',import.meta.url),'utf8')
  const item = {number:27,head:'a'.repeat(40),base:'b'.repeat(40),title:'Desktop review',target:'fd-source-v1.0.14',version:'1.0.14',sourceReview:true,authorId:990000000000001}
  const ci = {passed:true,id:44,status:'success',attempt:3}
  const local = {id:'r',passed:true,status:'Complete',proof:'fe'.repeat(32),tests:{run:44,attempt:3,counts:{tests:4,pass:4,skipped:0},reportedPasses:[]}}
  const history = [], errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('dialog',d=>d.accept())
  await page.route('**/*',async r=>{
    const q = r.request()
    if(q.url()==='http://fixture.invalid/')return r.fulfill({contentType:'text/html',body:'<main></main><dialog></dialog><div id="toast"></div>'})
    if(q.url()==='http://fixture.invalid/module.js')return r.fulfill({contentType:'text/javascript',body:js})
    if(q.url()!=='http://fixture.invalid/maintainer')return r.abort()
    const b = q.postDataJSON()
    if(b.op==='dashboard')return r.fulfill({json:{list:[]}})
    if(b.op!=='ownerDesktop'||(history.length && b.session!=='desk')){errors.push(b.op);return r.abort()}
    const {op} = b.action
    history.push(op)
    const reviewed = history.includes('audit')
    const result = {
      dashboard:{list:[{...item,local:reviewed?local:null}],station:true,progress:{
        messages:history.includes('atlas')?['Atlas findings']:[],
        steps:reviewed?[{name:'Zoey',kind:'review',summary:'Reviewed files'}]:[]}},
      inspect:{item,ci,changes:[],inspection:'i',local:reviewed?local:null,accepted:history.includes('decide')},
      atlas:{queued:true},audit:{id:'r'},preview:{token:'d',view:{item,proof:local.proof,ci,reviewId:'r'}},
      decide:{},previewUpdate:{token:'p',plan:{version:'1.0.15'},tests:{job:5,counts:{pass:4}}},
      publishUpdate:{version:'1.0.15'}
    }[op]
    return r.fulfill({json:{session:'desk',result}})
  })
  await page.goto('http://fixture.invalid/')
  await page.evaluate(async()=>{
    const {maintainer:m} = await import('/module.js')
    const state = {version:'1.0.14',maintainer:{ownerDesktop:true},github:{account:{id:990000000000001},repos:[{id:990000000000002,private:true,write:true}]}}
    const render = () => document.querySelector('main').innerHTML = m.view(state,{
      title:(a,b,c)=>c,card:(a,b)=>b,esc:String,stamp:String,btn:()=>'',render,
      toast:t=>document.querySelector('#toast').textContent=t})
    document.body.addEventListener('click',e=>{if(e.target.dataset.maintain)m.click(e.target)})
    render()
  })
  const click = op=>page.locator('[data-maintain='+op+']:visible').click()
  await click('ownerMode')
  await click('inspect')
  assert(await page.locator('[data-maintain=accept]').isDisabled())
  await click('atlas')
  await page.getByText('Atlas findings').waitFor()
  await click('inspect')
  await click('audit')
  await page.getByText('Zoey · review').waitFor()
  await click('inspect')
  await click('accept')
  await page.locator('[name=secondLook]').check()
  await click('preview')
  await click('decide')
  await click('ship')
  await page.locator('[name=notes]').fill('Test only')
  await click('previewUpdate')
  await page.locator('[data-maintain=publishUpdate]').waitFor()
  assert(!history.includes('publishUpdate'))
  await click('publishUpdate')
  await page.getByText('Fin verified 1.0.15 on GitHub.').waitFor()
  assert.equal(history.filter(x=>x==='publishUpdate').length,1)
  await click('ownerMode')
  await page.getByText('Owner releases').waitFor()
  assert.deepEqual(errors,[])
})

const browserSource = (name) => 'data:text/javascript;base64,' +
  fs.readFileSync(new URL('./public/' + name, import.meta.url)).toString('base64')
const { projectPanel, alertsPanel } = await import(browserSource('scouts.js'))
const { sharedLessons } = await import(browserSource('help.js'))
const plainUI = {
  esc: (v) => String(v).replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
  btn: (name, label) => '<button>' + label + '</button>',
  stamp: (n) => 'time ' + n,
  feed: (items) => items.map(item => item.title).join('|'),
}
test('Scout rows keep the target, last check and warning visible while closed', () => {
  const x = { id:'s1', name:'Store <img>', project:'p', last:100, issue:'<script>', scope:'Orders' }
  const { rows } = scoutSnapshot({projects:[{id:'p', name:'Bakery'}], scouts:[x]}, 101)
  const html = projectPanel(x, rows[0], plainUI)
  const [summary, body] = html.split('</summary>')
  assert.match(summary, /data-fold="project-s1">\s*<summary>/)
  assert.match(summary, /Store &lt;img>.*Bakery · Last check-in time 100.*Online · issue/)
  assert.doesNotMatch(summary, / open|<button|<img/)
  assert.match(body, /Orders[\s\S]*&lt;script>/)
  assert.match(body, /alerts only/)
  assert.match(body, /Remove Scout/)
})
test('Scout settings and recent reports open separately and hide unrelated alerts', () => {
  const s = initial()
  s.scoutAlerts = { mac:true, enabled:true, message:'' }
  s.activity = [{alert:true, title:'Other'}, ...[1,2,3,4,5].map(time => ({time, alert:true, scout:true, title:'Event'+time}))]
  const html = alertsPanel(s, plainUI)
  assert.equal((html.match(/<details /g)||[]).length, 2)
  assert.match(html, /data-fold="recent"[\s\S]*Latest · Event1[\s\S]*Event1\|Event2\|Event3\|Event4/)
  assert.match(html, /data-fold="alerts"[\s\S]*Desktop alerts on[\s\S]*Test my alerts/)
  assert.doesNotMatch(html, /Other|Event5|<details[^>]* open/)
})
test('Lesson questions preserve original advice and distinguish paused, saved and waiting tips', () => {
  const s = initial()
  s.cortex = {enabled:false}
  s.lessons = Array.from({length:8}, (_,id)=>({id, text:'Check fixtures <sample>', active:true}))
  s.legacyLearning = {lessons:[0,1]}
  const before = JSON.stringify(s.lessons)
  const html = sharedLessons(s, plainUI)
  assert.match(html, /right instructions and sample data/)
  assert.match(html, /Original lesson and controls/)
  assert.match(html, /Check fixtures &lt;sample>/)
  assert.match(html, /Saved only/)
  assert.equal((html.match(/On · Waiting/g)||[]).length, 1)
  s.cortex.enabled = true
  const paused = sharedLessons(s, plainUI)
  assert.match(paused, /View older tips \(8\)/)
  assert.doesNotMatch(paused, /Turn off|Turn on/)
  assert.equal(JSON.stringify(s.lessons), before)
})

test('Scout rows keep keyboard focus and independent open states after a live alert', async (t) => {
  const folder = temp(t)
  const app = fakeInstall(folder)
  const root = path.join(folder, 'user')
  const file = path.join(sample(root), 'state.json')
  const state = JSON.parse(fs.readFileSync(file))
  Object.assign(state.scouts[0], {name:'Orders <img>', scope:'Orders', last:Date.now()})
  state.reviewScout = {enabled:true, checked:Date.now(), items:[]}
  atomic(file, state)
  const run = await boot(t, app, root)
  const browser = await desktopBrowser(t)
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  await page.route('**/*', async route => {
    const req = route.request()
    if (req.method() !== 'GET' || new URL(req.url()).origin !== run.url) return route.abort()
    await route.fulfill({response:await route.fetch({maxRedirects:0})})
  })
  await page.goto(run.url + '/#Scouts')
  const summary = page.locator('[data-fold="project-test"] > summary')
  await summary.waitFor()
  const opened = page.locator('.scout-fold[open]')
  assert.equal(await opened.count(), 0)
  assert.equal(await page.locator('.scout-fold img').count(), 0)
  assert.match(await summary.innerText(), /Orders <img>/)
  assert.deepEqual(await page.locator('[data-scout-badge]').allTextContents(), ['Healthy'])
  assert.equal(await page.locator('[data-fold="github"]').count(),0)
  assert.equal((await run.state()).reviewScout,undefined)
  await page.locator('[data-fold="alerts"] > summary').press('Enter')
  await summary.press('Enter')
  const alert = await fetch(run.url + '/action', {
    method:'POST', headers:{'Content-Type':'application/json','x-fd':(await run.state()).nonce},
    body:JSON.stringify({action:'scoutAlerts',test:true}),
  })
  assert.equal(alert.status, 200)
  await page.locator('[data-fold="recent"] > summary').getByText('Latest · Scout test alert').waitFor()
  assert.equal(await opened.count(), 2)
  assert(await summary.evaluate(node => node === document.activeElement))
  await page.keyboard.press('Enter')
  assert.equal(await opened.count(), 1)
  assert.equal(await opened.getAttribute('data-fold'), 'alerts')
  const add = await page.locator('[data-go="scout"]').innerText()
  const remove = await page.locator('[data-go="removeScout"]').textContent()
  assert.equal(add.trim(), 'Add project Scout')
  assert.equal(remove.trim(), 'Remove Scout')
  await page.locator('[data-go="scoutGuide"]').click()
  const guide = await page.locator('dialog[open]').innerText()
  for (const label of [add.trim(), remove.trim(), 'Get setup instructions']) {
    assert(guide.includes(label))
    assert(fs.readFileSync(new URL('./README.md',import.meta.url),'utf8').includes(label))
  }
  assert.doesNotMatch(guide, /Register a Scout|Revoke the token/i)
  await page.locator('dialog[open] [data-go="close"]').click()
  await page.locator('[data-go="scout"]').click()
  assert.equal((await page.locator('dialog[open] [type=submit]').innerText()).trim(), 'Get setup instructions')
  assert.equal((await run.state()).scouts.length, 1)
})

test('Desktop portable ZIP leaves Model Scout on this computer with Cortex on or absent',async t=>{
  const {default:zip}=await import('./zip.cjs')
  const {savePin}=await import('./director.mjs')
  for(const enabled of [false,true]){
    const root=temp(t),data=sample(root),file=path.join(data,'state.json')
    const s=read(file)
    assert.ok(!s.cortex&&!s.usage.some(u=>u.fieldChecks))
    s.chat.push({by:'user',message:'Keep example'}, {by:'chief',modelScout:true,message:'Scout-only message'})
    s.activity.push({title:'Scout-only alert',modelScout:true,time:Date.now()})
    s.modelScout={providers:{},asked:['Scout-only record'],dismissed:[]}
    if(enabled)s.cortex={enabled:true,notes:[],events:[],recalls:[],epoch:0}
    atomic(file,s)
    savePin(data,s)
    const run=await boot(t,fakeInstall(root),root)
    const {nonce}=await run.state()
    const response=await fetch(run.url+'/backup',{headers:{'x-fd':nonce}})
    assert.equal(response.status,200)
    const files=zip.unzipSync(new Uint8Array(await response.arrayBuffer()))
    const saved=JSON.parse(Buffer.from(files['FlightDirector/data/state.json']).toString())
    assert.equal(saved.modelScout,undefined)
    assert.equal(saved.cortex,undefined)
    assert.equal(saved.chat.at(-1).message,'Keep example')
    assert.ok(!saved.activity.some(a=>a.modelScout))
    assert.equal(saved.projects[0].name,'Example')
    assert.equal((await run.state()).chat.at(-1).message,'Scout-only message')
    await run.stop()
  }
})

import {macInput} from './director.mjs'
test('Mac installer packs one page and rejects dependent projects',()=>{
  const p={id:'a',name:'../../<Test & Co>',files:{'index.html':'<p>Safe</p>','README.md':'private'}}
  const input=macInput(p)
  assert.equal(input.name,'Test Co')
  assert.deepEqual(Object.keys(input),['html','name','identifier'])
  assert.equal(input.html,'<p>Safe</p>')
  assert.notEqual(input.identifier,macInput({...p,id:'b'}).identifier)
  for(const files of [{},{...p.files,'main.js':'code'},...['<script src="x">','<img src="x">','fetch("x")','<iframe>'].map(x=>({'index.html':x}))])
    assert.throws(()=>macInput({...p,files}),/offline/)
})
test('Mac installer needs fresh sign-off, explicit confirmation and a final recheck',async t=>{
  const s=initial(),e=new Director(s,temp(t),()=>{})
  const evidence='Checked the test greeting'
  s.settings.enabled={Codex:true,Claude:true,Antigravity:true}
  s.settings.routing.mode='cloud'
  e.monitor={data:Object.fromEntries(Object.keys(s.settings.enabled).map(k=>[k,{ok:true,time:Date.now(),windows:[{used:10}]}]))}
  e.invoke=async a=>{
    const details={
      lead:{assignments:{research:'Check text',develop:'Make page',check:'Verify text'},criteria:[{requirement:'A greeting',method:'inspection'}]},
      develop:{files:[]},
      check:{pass:true,gaps:[],coverage:[{id:'C1',tests:[],evidence}]},
      signoff:{pass:true,gaps:[],verification:[{id:'C1',evidence}]},
    }
    return {body:JSON.stringify({summary:'Fixture '+a.task,...details[a.task]}),model:'test-'+a.task}
  }
  const p=e.create({name:'Demo',brief:'Hello',browserMode:'off'})
  p.files={'index.html':'<p>Hello</p>'}
  const body=()=>({project:p.id,revision:e.deletionRevision(p),confirm:'local-test'})
  const fail=()=>assert.fail('Unexpected build')
  await assert.rejects(e.macInstaller(body(),fail),/sign-off/)
  e.start(p)
  for(let i=0;i<10&&s.queue.length;i++)await e.tick()
  assert.equal(p.status,'Complete',p.error)
  await assert.rejects(e.macInstaller({...body(),confirm:''},fail),/local test/)
  for(const flag of ['self','improvement','shelved','auditOnly','deploy']){
    const saved=p[flag];p[flag]=true
    await assert.rejects(e.macInstaller(body(),fail),/sign-off/)
    p[flag]=saved
  }
  e.ownerReviewOnly=true
  await assert.rejects(e.macInstaller(body(),fail),/one local/)
  e.ownerReviewOnly=false
  await e.macInstaller({...body(),confirm:'send-to-apple',build:500},async i=>{
    assert.equal(i.distribution,true)
    assert.equal(i.build,p.cycle)
  })
  const prior=body()
  assert.equal(await e.macInstaller(prior,async(input,folder,recheck)=>{
    assert.equal(input.distribution,false)
    assert.equal(input.html,p.files['index.html'])
    await assert.rejects(e.macInstaller(body(),fail),/one local/)
    recheck()
    return 'done'
  }),'done')
  await assert.rejects(e.macInstaller(body(),async(i,d,recheck)=>{
    p.files['index.html']='changed'
    recheck()
  }),/changed/)
  assert.equal(e.macBusy,false)
  await assert.rejects(e.macInstaller(body(),fail),/changed|stale|sign-off/)
})

import {distributeMac} from './updates.mjs'
function macTrial(overrides={}){
  const calls=[]
  const identity='  1) '+'A'.repeat(40)+' "Developer ID Application: Sample (ABCDE12345)"'
  const args={app:'sample.app',name:'Sample',build:2,identifier:'app.sample',
    confirm:()=>calls.push('check'),packageDisk:async()=>calls.push('pack'),hash:()=>'same',
    run:async(bin,argv)=>{
      calls.push([bin,...argv].join(' '))
      if(bin==='security')return identity
      if(bin==='osascript')return 'Sign and send'
      if(argv[0]==='notarytool')return JSON.stringify({id:'test',status:'Accepted'})
    }}
  return {calls,identity,args,start:()=>distributeMac({...args,...overrides})}
}
test('Mac distribution requires native consent and verifies both signatures and the Apple ticket',async()=>{
  const {start,calls}=macTrial()
  await start()
  assert.equal(calls[0].split(' ')[0],'security')
  assert.equal(calls[1],'check')
  assert.match(calls[2],/^osascript .*Sample build 2 .*ABCDE12345/)
  assert.equal(calls[3],'check')
  assert.match(calls[4],/--timestamp .*--options runtime .*sample.app$/)
  assert.match(calls[5],/--verify .*ABCDE12345.*sample.app$/)
  assert.equal(calls[6],'pack')
  assert.match(calls[7],/--timestamp .*test.dmg$/)
  assert.match(calls[8],/--verify .*test.dmg$/)
  assert.equal(calls[9],'check')
  assert.match(calls[10],/notarytool submit test.dmg --keychain-profile FlightDirector-Fin --wait/)
  assert.equal(calls[11],'check')
  assert.deepEqual(calls.slice(12,14),['xcrun stapler staple test.dmg','xcrun stapler validate test.dmg'])
  assert.match(calls[14],/--verify .*test.dmg$/)
  assert.match(calls[15],/^spctl --assess .*test.dmg$/)
})
test('Mac installers stop on ambiguous identity, cancellation, stale approval or failed Apple checks',async()=>{
  for(const scenario of ['identity','cancel','stale','rejected','tampered','ticket','assessment']){
    const {args,identity,calls}=macTrial()
    let checks=0,hash=0
    await assert.rejects(distributeMac({...args,
      confirm:()=>{if(++checks===3&&scenario==='stale')throw Error('changed')},
      hash:()=>scenario==='tampered'?++hash:1,
      run:async(bin,argv)=>{
        const out=await args.run(bin,argv)
        if(bin==='security'&&scenario==='identity')return identity+'\n'+identity
        if(bin==='osascript'&&scenario==='cancel')return 'Cancel'
        if(argv[0]==='notarytool'&&scenario==='rejected')return '{"status":"Invalid","id":"test"}'
        if((argv[1]==='validate'&&scenario==='ticket')||(bin==='spctl'&&scenario==='assessment'))throw Error('blocked')
        return out
      }}))
    if(['identity','cancel'].includes(scenario))assert(!calls.some(x=>x.startsWith('codesign')))
    if(scenario==='stale')assert(!calls.some(x=>x.includes('submit')))
    if(scenario!=='ticket'&&scenario!=='assessment')assert(!calls.some(x=>x.includes('stapler')))
  }
})

import {Monitor as DevelopmentMonitor} from './resources.mjs'
import {execute as devExecute} from './providers.mjs'
import {assignments as teamAssignments} from './acceptance.mjs'

function development(t){
  const s=initial(),e=new Director(s,temp(t),()=>{})
  s.settings.enabled={Codex:true,Claude:true,Antigravity:false}
  s.settings.routing.mode='cloud'
  const m=e.monitor=new DevelopmentMonitor(e,{},()=>{})
  m.poll=async()=>{}
  const meter=(key,used=10,name='Weekly',extra=[])=>m.set(key,{
    ok:true,time:Date.now(),windows:[{name,used}],additional:extra,
  })
  meter('Codex')
  meter('Claude')
  const p=e.create({name:'Timer test',brief:'Keep prior files',browserMode:'off'})
  p.cycle=1
  p.files={'a.js':'const value=1'}
  const a=s.agents.find(x=>x.id===p.team.Developer)
  a.provider='Codex'
  a.model='chosen'
  a.allowSwitch=true
  e.step(p,'develop')
  return {e,s,p,a,meter}
}
const devResult=(content='const value=2',more=false)=>({body:JSON.stringify({
  summary:more?'Saved module, finish the interface':'Ready to check',
  files:[{path:'a.js',content}],continueDevelopment:more,
})})

test('Development calls have no clock deadline while other work stays bounded and cancellable',async t=>{
  const {e,p}=development(t)
  e.invoke=async(a,prompt,ms)=>{
    assert.equal(ms,null)
    return devResult()
  }
  await e.tick()
  assert.equal(p.next,'check')
  e.invoke=async(a,prompt,ms)=>{
    assert.equal(ms,300000)
    throw Error('Expected check stop')
  }
  await e.tick()
  assert.equal(p.error,'Expected check stop')
  const run=(ms,signal)=>devExecute(process.execPath,['-e','setTimeout(()=>{},20000)'],'',e.dir,ms,signal)
  await assert.rejects(run(30),/Time limit reached/)
  const ctl=new AbortController()
  const task=run(null,ctl.signal)
  ctl.abort()
  await assert.rejects(task,/Stopped by operator/)
})

test('Live weekly and five-hour reserves cancel development safely and preserve the assignment on another provider',async t=>{
  for(const name of ['Weekly','5 hours']){
    const {e,p,s,a,meter}=development(t)
    let original
    e.invoke=async(agent,prompt,ms,signal)=>{
      assert.equal(agent.id,a.id)
      if(!original){
        original=prompt
        meter('Codex',79,name)
        assert.equal(signal.aborted,false)
        meter('Codex',80,name)
        assert.equal(signal.aborted,true)
        return devResult('late')
      }
      assert.equal(agent.provider,'Claude')
      assert.equal(prompt,original)
      return devResult()
    }
    await e.tick()
    assert.equal(s.usage[0].outcome,'Reserve reached')
    assert.equal(p.files['a.js'],'const value=1')
    assert.equal(s.queue.length,1)
    await e.tick()
    assert.equal(p.next,'check')
    assert.equal(p.steps.length,1)
    assert.equal(p.steps[0].provider,'Claude')
    assert.equal(e.devCalls.size,0)
    assert.equal(s.usage[0].job,s.usage[1].job)
    assert.equal(a.failures,0)
  }
})

test('Locked developer, opt-out, exhausted subscriptions and operator pause never switch without permission',async t=>{
  for(const mode of ['locked','off','empty','pause']){
    const {e,p,s,a,meter}=development(t)
    if(mode==='locked')a.allowSwitch=false
    if(mode==='off')s.settings.routing.devSwitch=false
    if(mode==='empty')meter('Claude',81)
    e.invoke=async(agent,prompt,ms,signal)=>{
      meter('Codex',10,'Weekly',[{limitId:'other',used:100}])
      assert.equal(signal.aborted,false)
      meter('Codex',81)
      if(mode==='pause')e.pause(p)
      signal.throwIfAborted()
    }
    await e.tick()
    if(mode==='pause'){
      assert.equal(p.status,'Paused')
      assert.equal(s.queue.length,0)
      continue
    }
    await e.tick()
    assert.equal(p.status,'Waiting for quota')
    assert.equal(s.usage.length,1)
    assert.equal(p.steps.length,0)
    meter('Codex',1)
    e.invoke=async(agent)=>{
      assert.equal(agent.provider,'Codex')
      assert.equal(agent.model,'chosen')
      return devResult()
    }
    await e.tick()
    assert.equal(p.next,'check')
    assert.equal(p.steps.length,1)
  }
})

test('Provider timeouts retry the saved developer step on distinct allowed models without changing account limits',async t=>{
  for(const mode of ['auto','off','locked','auth','same']){
    const {s,e,p,a}=development(t)
    if(mode==='off')s.settings.routing.devSwitch=false
    if(mode==='locked')a.allowSwitch=false
    if(mode==='same'){
      s.settings.enabled.Claude=false
      s.settings.routing.models.Codex=[{name:'other'}]
    }
    const attempts=[]
    e.invoke=async(agent,prompt)=>{
      attempts.push([agent.provider,prompt,agent.model])
      throw Error(mode==='auth'?'Unauthorized':'Request timed out')
    }
    for(let n=0;n<5;n++)await e.tick()
    assert.equal(p.status,'Blocked')
    assert.equal(s.queue.length,0)
    assert.deepEqual(attempts.map(x=>x[0]),mode==='auto'?['Codex','Claude']:mode==='same'?['Codex','Codex']:['Codex'])
    if(mode==='same')assert.deepEqual(attempts.map(x=>x[2]),['chosen','other'])
    if(attempts.length===2)assert.equal(attempts[0][1],attempts[1][1])
    assert.deepEqual(s.holds,{})
    assert.equal(p.round,0)
  }
})

test('Saved development parts survive restart and model change without satisfying review or accepting repeated changes',async t=>{
  const {s,e,p,meter}=development(t)
  e.invoke=async()=>devResult('const saved=2',true)
  await e.tick()
  assert.equal(p.next,'develop')
  assert.equal(p.steps[0].kind,'checkpoint')
  assert.equal(teamAssignments(p).find(x=>x.kind==='develop').done,false)
  assert.equal(p.checked,null)
  meter('Codex',99)
  for(const repeat of [true,false]){
    const copy=JSON.parse(JSON.stringify(s)),proj=copy.projects[0]
    const resumed=new Director(copy,e.dir,()=>{})
    resumed.monitor=e.monitor
    resumed.invoke=async(agent,prompt)=>{
      assert.equal(agent.provider,'Claude')
      assert.match(prompt,/const saved=2/)
      assert.match(prompt,/finish the interface/)
      return repeat?devResult('const saved=2',true):devResult()
    }
    await resumed.tick()
    assert.equal(proj.next,repeat?'develop':'check')
    assert.equal(proj.status,repeat?'Blocked':'Queued')
    assert.equal(copy.queue.length,repeat?0:1)
    assert.equal(proj.steps.length,repeat?1:2)
    assert.equal(proj.checked,null)
  }
})

import {claudeReserveEvent} from './providers.mjs'
import {longPost} from './connections.mjs'
import {createServer as longServer} from 'node:http'

test('Claude utilization at reserve and explicit subscription rejection have distinct recovery behavior',async t=>{
  for(const status of ['allowed','rejected']){
    const {e,p,s,a}=development(t)
    a.provider='Claude'
    const event={type:'rate_limit_event',rate_limit_info:{status,rateLimitType:'seven_day',utilization:0.81}}
    assert.equal(claudeReserveEvent({type:'result',result:JSON.stringify(event)},20),undefined)
    assert.equal(claudeReserveEvent({...event,rate_limit_info:{...event.rate_limit_info,status:'allowed',utilization:0.79}},20),undefined)
    e.invoke=async()=>{throw claudeReserveEvent(event,20)}
    await e.tick()
    const rejected=status==='rejected'
    assert.equal(s.usage[0].outcome,rejected?'Usage limit':'Reserve reached')
    assert.equal(!!s.holds.Claude,rejected)
    assert.equal(!!s.limitStreak.Claude,rejected)
    assert.equal(p.status,'Queued')
    e.invoke=async agent=>{
      assert.equal(agent.provider,'Codex')
      return devResult()
    }
    await e.tick()
    assert.equal(p.next,'check')
  }
})

test('Long development HTTP transport preserves cancellation and never follows a redirect',async t=>{
  const requests=[]
  const server=longServer((req,res)=>{
    requests.push(req.url)
    req.resume()
    if(req.url==='/redirect')res.writeHead(302,{Location:'/wrong'}).end()
    else if(req.url==='/wait')res.write('{"partial":')
    else res.end('{"done":true}')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const url='http://127.0.0.1:'+server.address().port
  const ctl=new AbortController()
  const send=p=>longPost(url+p,{signal:ctl.signal,headers:{},body:'{}'})
  assert.deepEqual(await (await send('/ok')).json(),{done:true})
  assert.equal((await send('/redirect')).ok,false)
  const seen=once(server,'request')
  const waiting=send('/wait')
  await seen
  ctl.abort()
  await assert.rejects(waiting)
  assert.deepEqual(requests,['/ok','/redirect','/wait'])
})
