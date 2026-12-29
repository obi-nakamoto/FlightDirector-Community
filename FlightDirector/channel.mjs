// The original desktop launcher accepts signed packages in Updates. Bridge
// private GitHub Releases to that inbox without handing credentials to FD.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import {
  atomic,
  authenticate,
  mkdir,
  newer,
  read,
  version,
} from './updates.mjs'
const run = promisify(execFile)
const fail = (message) => {
  throw Error(message)
}
const number = (n) => Number.isSafeInteger(n) && n > 0
const hash = (b) => createHash('sha256').update(b).digest('hex')
const parse = (bytes) => {
  try {
    return JSON.parse(bytes)
  } catch {
    fail('GitHub returned invalid release information.')
  }
}
export async function githubRead(
  endpoint,
  limit = 5 * 1024 * 1024,
  asset = false,
) {
  const env = {
    ...process.env,
    GH_NO_UPDATE_NOTIFIER: '1',
    GH_PROMPT_DISABLED: '1',
    GH_PAGER: 'cat',
  }
  for (const k of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'GH_DEBUG',
    'GH_REPO',
    'GH_FORCE_TTY',
    'GH_HOST',
  ])
    delete env[k]
  const args = ['api', '--hostname', 'github.com', '--method', 'GET', endpoint]
  if (asset) args.push('-H', 'Accept: application/octet-stream')
  try {
    const { stdout } = await run('gh', args, {
      env,
      encoding: 'buffer',
      maxBuffer: limit + 1,
      timeout: asset ? 90000 : 20000,
      windowsHide: true,
    })
    return stdout
  } catch (e) {
    if (e.code === 'ENOENT')
      fail(
        'GitHub CLI is missing. Install gh on the FD computer to receive private releases.',
      )
    fail(
      'Private updates unavailable. Check the network and the GitHub CLI login with read access to the release repository.',
    )
  }
}
export async function privateRepo(channel, get = githubRead) {
  if (
    !number(channel?.id) ||
    typeof channel.name !== 'string' ||
    !/^[\w-]+\/[\w.-]+$/.test(channel.name) ||
    channel.name.includes('..')
  )
    fail('Invalid update channel.')
  const root = '/repos/' + channel.name
  const repo = parse(await get(root))
  if (
    repo?.id !== channel.id ||
    repo.full_name !== channel.name ||
    repo.private !== true ||
    repo.archived ||
    repo.disabled
  )
    fail('Update repository identity or visibility changed. Updates stopped.')
  return root
}
export function pickRelease(rows) {
  if (!Array.isArray(rows)) fail('Could not read releases.')
  const candidates = rows.filter(
    (r) =>
      r.draft === false &&
      r.prerelease === false &&
      r.published_at &&
      /^fd-v(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(r.tag_name),
  )
  return candidates.reduce(
    (best, r) =>
      !best || newer(r.tag_name.slice(4), best.tag_name.slice(4)) ? r : best,
    null,
  )
}
export async function fetchRelease(channel, current, key, get = githubRead) {
  const root = await privateRepo(channel, get)
  const r = pickRelease(parse(await get(root + '/releases?per_page=100')))
  if (!r) return { message: 'No published stable FD releases yet.' }
  const target = version(r.tag_name.slice(4))
  if (!newer(target, current))
    return { message: 'GitHub checked. No newer stable release.' }
  async function download(name, limit, expected) {
    const matches = r.assets?.filter((a) => a.name === name) || []
    const a = matches[0]
    if (
      matches.length !== 1 ||
      a.state !== 'uploaded' ||
      !number(a.id) ||
      !number(a.size) ||
      a.size > limit ||
      (expected && expected !== a.size)
    )
      fail(
        'Release missing a complete ' +
          name +
          ' asset. The current version is unchanged.',
      )
    const bytes = await get(root + '/releases/assets/' + a.id, a.size, true)
    if (bytes.length !== a.size)
      fail('Incomplete download. The current version is unchanged.')
    return bytes
  }
  const signed = parse(await download('stable.json', 16384))
  const manifest = authenticate(signed, key)
  if (target !== manifest.version)
    fail('The signed version does not match the GitHub tag.')
  const name = 'FlightDirector-' + target + '.zip'
  const bytes = await download(name, 64 * 1024 * 1024, manifest.size)
  if (hash(bytes) !== manifest.sha256)
    fail('Update checksum mismatch. The release was rejected.')
  return {
    signed,
    manifest,
    name,
    bytes,
    message: 'Verified GitHub release ' + target + '.',
  }
}
export function deliver(folder, found, key) {
  const { signed, manifest, bytes, name } = found
  const actual = authenticate(signed, key)
  if (
    actual.version !== manifest.version ||
    name !== 'FlightDirector-' + actual.version + '.zip' ||
    bytes.length !== actual.size ||
    hash(bytes) !== actual.sha256
  )
    fail('Package verification failed.')
  mkdir(folder)
  if (!fs.lstatSync(folder).isDirectory())
    fail('Updates must be a local directory.')
  const file = path.join(folder, name),
    index = path.join(folder, 'stable.json')
  if (fs.existsSync(index)) {
    if (!fs.lstatSync(index).isFile()) fail('Invalid local release manifest.')
    const previous = authenticate(read(index), key)
    if (newer(previous.version, actual.version)) return false
    if (
      previous.version === actual.version &&
      previous.sha256 !== actual.sha256
    )
      fail('A different signed package already uses this version.')
  }
  if (fs.existsSync(file)) {
    if (
      !fs.lstatSync(file).isFile() ||
      fs.statSync(file).size !== actual.size ||
      hash(fs.readFileSync(file)) !== actual.sha256
    )
      fail(
        'An existing local file conflicts with this download. Inspect the Updates folder.',
      )
  } else {
    const tmp = path.join(folder, '.incoming-' + randomUUID())
    try {
      fs.writeFileSync(tmp, bytes, { flag: 'wx', mode: 0o600, flush: true })
      fs.renameSync(tmp, file)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
  }
  // The launcher may check concurrently. Only expose a complete, signed pair.
  atomic(index, signed)
  return true
}
export function privateChannel({
  channel,
  current,
  key,
  folder,
  changed,
  control,
  get = githubRead,
}) {
  const prefs = path.join(path.dirname(folder), 'github-channel.json')
  const status = {
    name: channel.name,
    enabled: fs.existsSync(prefs) ? read(prefs).enabled === true : true,
    checking: false,
  }
  const persist = (enabled) => {
    if (status.checking) fail('Wait for the current GitHub check.')
    atomic(prefs, { enabled })
    status.enabled = enabled
    status.message = ''
    status.failure = false
    changed()
  }
  async function check() {
    if (status.checking || !status.enabled) return
    status.checking = true
    status.message = 'Checking private GitHub releases…'
    status.failure = false
    changed()
    try {
      const found = await fetchRelease(channel, current, key, get)
      if (found.bytes) {
        const written = deliver(folder, found, key)
        if (written) control()
      }
      status.checked = Date.now()
      status.message = found.message
    } catch (e) {
      status.failure = true
      status.message = e.code
        ? 'Could not save the private release. Inspect the local Updates folder.'
        : e.message.slice(0, 240)
    } finally {
      status.checking = false
      changed()
    }
  }
  return { status, check, persist }
}
