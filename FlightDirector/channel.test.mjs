import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { generateKeyPairSync, createHash, sign } from 'node:crypto'
import {
  pickRelease,
  privateRepo,
  fetchRelease,
  deliver,
  privateChannel,
} from './channel.mjs'
import { read, stage, materialize } from './updates.mjs'
import { archive } from './director.mjs'

test('Only automatic private updates show the GitHub background schedule', async () => {
  // The dashboard loads this standalone script as an ES module in the browser.
  const source = fs.readFileSync(
    new URL('./public/updates.js', import.meta.url),
  )
  const { updatesPanel } = await import(
    'data:text/javascript;base64,' + source.toString('base64')
  )
  const desktop = {
    current: '1.0.3',
    automatic: true,
    github: { enabled: true, name: 'sample/private-app' },
  }
  const render = (options) =>
    updatesPanel(
      { desktop: { ...desktop, ...options } },
      { card: (_, body) => body, btn: () => '', I: () => '', esc: String },
    )
  const schedule = /checks GitHub at launch and about every 6 hours/
  assert.match(render({}), schedule)
  assert.match(render({ idleRestart: true }), /one idle minute/)
  assert.match(render({ idleRestart: true }), /15-second warning/)
  assert.doesNotMatch(render({ idleRestart: false }), /restarts automatically/)
  assert.doesNotMatch(
    render({ idleRestart: true, automatic: false }),
    /restarts automatically/,
  )
  assert.match(
    render({}),
    /next time you open FD with no active or queued work/,
  )
  for (const options of [
    { automatic: false },
    { github: { enabled: false } },
    { url: 'https://example.org' },
  ])
    assert.doesNotMatch(render(options), schedule)
})

const keys = generateKeyPairSync('ed25519')
const channel = { name: 'sample/private-app', id: 371 }
const tag = {
  draft: false,
  prerelease: false,
  published_at: '2026-12-17',
  tag_name: 'fd-v1.2.0',
}
function example() {
  const bytes = archive({
    'FlightDirector/server.mjs': 'export const v=1',
    'FlightDirector/version.json': '{"version":"1.2.0"}',
    'FlightDirector/public/index.html': '<html>',
    'FlightDirector/public/app.js': 'const x=1',
  })
  const data = {
    version: '1.2.0',
    product: 'flight-director',
    launcher: 1,
    channel: 'stable',
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    notes: 'Sample release',
  }
  const payload = JSON.stringify(data)
  const signed = {
    payload,
    signature: sign(null, Buffer.from(payload), keys.privateKey).toString(
      'base64',
    ),
  }
  const entry = {
    ...tag,
    assets: [
      {
        name: 'stable.json',
        size: Buffer.byteLength(JSON.stringify(signed)),
        id: 3,
        state: 'uploaded',
      },
      {
        name: 'FlightDirector-1.2.0.zip',
        size: bytes.length,
        id: 4,
        state: 'uploaded',
      },
    ],
  }
  const repo = { full_name: channel.name, id: channel.id, private: true }
  const reads = []
  const json = (obj) => Buffer.from(JSON.stringify(obj))
  const get = async (url, limit, asset) => {
    reads.push(url)
    assert(url.startsWith('/repos/' + channel.name))
    if (url.endsWith(channel.name)) return json(repo)
    if (url.endsWith('/releases?per_page=100')) return json([entry])
    assert.equal(asset, true)
    if (url.endsWith('/assets/3')) return json(signed)
    if (url.endsWith('/assets/4')) return bytes
    throw Error('Unknown path')
  }
  return { entry, repo, bytes, signed, get, reads }
}
function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-private-check-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return { root, folder: path.join(root, 'Updates') }
}
test('Only published FD stable releases qualify, in numeric version order', () => {
  const stable = { ...tag, tag_name: 'fd-v1.12.0' }
  assert.equal(
    pickRelease([
      stable,
      tag,
      { ...tag, tag_name: 'fd-v9.0.0', draft: true },
      { ...tag, tag_name: 'fd-v8.9.1', prerelease: true },
      { ...tag, tag_name: 'fd-v8.0.0', published_at: null },
      { ...tag, tag_name: 'v9.0.0' },
    ]),
    stable,
  )
  assert.equal(pickRelease([]), null)
})
test('A private asset passes through the unchanged signed launcher without taking FD data', async (t) => {
  const { get, reads } = example(),
    { root, folder } = temp(t)
  const found = await fetchRelease(channel, '1.0.0', keys.publicKey, get)
  assert.equal(fs.existsSync(folder), false)
  assert(deliver(folder, found, keys.publicKey))
  const choice = await stage({ folder }, root, keys.publicKey, '1.0.0')
  assert.equal(choice.version, '1.2.0')
  const app = materialize(root, keys.publicKey, choice)
  assert.equal(read(path.join(app, 'version.json')).version, '1.2.0')
  assert.equal(reads.length, 4)
  assert.equal(
    (await fetchRelease(channel, '1.2.0', keys.publicKey, get)).bytes,
    undefined,
  )
  assert.equal(reads.length, 6)
  assert(!fs.existsSync(path.join(root, 'data')))
})
test('A mismatched identity or a newly public release repository is rejected', async () => {
  for (const changed of [
    { private: false },
    { id: 2 },
    { full_name: 'sample/other' },
    { archived: true },
  ]) {
    const m = example()
    Object.assign(m.repo, changed)
    await assert.rejects(privateRepo(channel, m.get))
    assert.equal(m.reads.length, 1)
  }
})
test('Tag, asset names, signature, length and ZIP content must agree', async () => {
  for (const edit of [
    (m) => (m.entry.tag_name = 'fd-v2.3.4'),
    (m) => (m.entry.assets[0].state = 'new'),
    (m) => m.entry.assets.push(m.entry.assets[1]),
    (m) => m.entry.assets[1].size++,
    (m) => (m.signed.payload = m.signed.payload.replace('Sample', 'Tamper')),
    (m) => (m.bytes[9] ^= 1),
  ]) {
    const m = example()
    edit(m)
    await assert.rejects(fetchRelease(channel, '1.0.0', keys.publicKey, m.get))
  }
})
test('A conflicting local archive cannot be overwritten or produce a new manifest', async (t) => {
  const { folder } = temp(t)
  const found = await fetchRelease(
    channel,
    '1.0.0',
    keys.publicKey,
    example().get,
  )
  fs.mkdirSync(folder)
  const prior = path.join(folder, found.name)
  fs.writeFileSync(prior, 'previous')
  assert.throws(() => deliver(folder, found, keys.publicKey))
  assert.equal(fs.readFileSync(prior, 'utf8'), 'previous')
  assert(!fs.existsSync(path.join(folder, 'stable.json')))
})
test('Concurrent checks coalesce, opt-out persists, failed reads preserve the running version', async (t) => {
  const { folder } = temp(t),
    { get, reads } = example()
  let signals = 0
  const args = {
    channel,
    current: '1.0.0',
    key: keys.publicKey,
    folder,
    get,
    changed() {},
    control() {
      signals++
    },
  }
  const bridge = privateChannel(args)
  await Promise.all([bridge.check(), bridge.check()])
  assert.equal(signals, 1)
  assert.equal(reads.length, 4)
  bridge.persist(false)
  await privateChannel(args).check()
  assert.equal(reads.length, 4)
  bridge.persist(true)
  const denied = privateChannel({
    ...args,
    get: async () => {
      throw Error('No access')
    },
  })
  await denied.check()
  assert.equal(denied.status.failure, true)
  assert.equal(signals, 1)
})
