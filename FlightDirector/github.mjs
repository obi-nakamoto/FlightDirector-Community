import {prepare as prepareGoal,chiefNote} from './lead.mjs'
import {gameHelper,checkServer,gameConnection} from './publish.mjs'
export {gameHelper}
// Construct all GitHub requests here.
import { execFile } from 'node:child_process'
import zip from './zip.cjs'
import { createHash, randomBytes } from 'node:crypto'
import {
  appVersion,
  fdRepo,
  inspectChanges,
  exportProposal,
  importProposal,
  proposalTitle,
  reviewScout,
  reviewReceipt,
} from './improvements.mjs'
import { apply, clearReview, fileName, sourceIndex } from './director.mjs'
import { skip, excluded, doc, textFile, stack, hash } from './inventory.mjs'
import { sensitive, cleanLine } from './brief.mjs'

const fail = (message) => {
  throw Error(message)
}
const sha = (value) => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)
const id = (n) => Number.isSafeInteger(n) && n > 0
const blobID = (bytes) =>
  createHash('sha1')
    .update('blob ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex')
const branchOK = (b) =>
  typeof b === 'string' &&
  b.length <= 200 &&
  b
    .split('/')
    .every(
      (part) =>
        /^[a-zA-Z0-9_][\w.-]*$/.test(part) &&
        !part.includes('..') &&
        !/\.lock$|\.$/i.test(part),
    )
const nameOK = (s) =>
  typeof s === 'string' &&
  /^[a-z0-9][a-z0-9-]{0,99}\/[\w.-]{1,100}$/i.test(s) &&
  !s.endsWith('.') &&
  !s.includes('..')
const protectedRepo = (r) =>
  r?.id === 990000000000004 ||
  /protectedsample/i.test(
    (r?.full_name || '')
      .split('/')
      .pop()
      .replace(/[^a-z0-9]/gi, ''),
  )
const signIn =
  'Open GitHub in Projects, choose Sign in with GitHub and try again.'
// Strict UTF-8 including BOM.
export const logText = (bytes) =>
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
// Read logs in memory.
export function regressionLogs(bytes) {
  const step = 'FD regression/5_Run the offline suite.txt',
    job = '0_FD regression.txt'
  const seen = new Set()
  const files = zip.unzipSync(bytes, {
    filter: (f) => {
      if (f.name !== step && f.name !== job) return false
      if (seen.has(f.name) || f.originalSize > 12000000)
        fail('Invalid regression archive.')
      seen.add(f.name)
      return true
    },
  })
  if (seen.size !== 2) fail('Missing regression step log.')
  return {
    step: logText(files[step]),
    job: logText(files[job]),
  }
}
export function request(endpoint, body, method) {
  if(body || endpoint.includes('fd-example/')) throw Error('This source preview only reads repositories. Export a proposal for review.')
  const jobLog =
    !body &&
    /^\/repos\/fd-example\/FlightDirector\/actions\/jobs\/[1-9]\d*\/logs$/.test(
      endpoint,
    )
  const archive =
    !body &&
    /^\/repos\/fd-example\/FlightDirector\/actions\/runs\/[1-9]\d*\/attempts\/[1-9]\d*\/logs$/.test(
      endpoint,
    )
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      GH_NO_UPDATE_NOTIFIER: '1',
      GH_PROMPT_DISABLED: '1',
      GH_PAGER: 'cat',
    }
    for (const k of [
      'GH_TOKEN',
      'GITHUB_TOKEN',
      'GH_HOST',
      'GH_DEBUG',
      'GH_FORCE_TTY',
      'GH_REPO',
    ])
      delete env[k]
    const child = execFile(
      'gh',
      [
        'api',
        '--hostname',
        'github.com',
        '--method',
        body ? (method==='PATCH'?'PATCH':'POST') : 'GET',
        endpoint,
        ...(body ? ['--input', '-'] : []),
      ],
      {
        env,
        timeout: 30000,
        maxBuffer: 12 * 1024 * 1024,
        windowsHide: true,
        encoding: archive || jobLog ? 'buffer' : 'utf8',
      },
      (error, out, err) => {
        if (error) {
          const status = err?.toString().match(/HTTP (\d{3})/)?.[1]
          const message =
            error.code === 'ENOENT'
              ? 'Install GitHub CLI (gh) on this computer. ' + signIn
              : error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
                ? 'Repository listing too large. Use Open folder with a narrower checkout.'
                : /auth login|authentication|bad credentials/i.test(err) ||
                    status === '401'
                  ? signIn
                  : status === '404'
                    ? 'Repository, branch or file unavailable. Check access and refresh.'
                    : status === '403'
                      ? 'GitHub denied access or reached a rate limit. Check permissions and retry later.'
                      : status === '422'
                        ? 'GitHub rejected this request. Check branch rules and existing pull requests.'
                        : 'GitHub request failed. Check the connection and GitHub CLI login.'
          reject(Error(message))
          return
        }
        try {
          if (archive) return resolve(regressionLogs(out))
          // Only the pinned FD Actions job log is plain text. Never expose it to a model.
          if (jobLog) resolve(logText(out))
          else resolve(JSON.parse(out))
        } catch {
          reject(Error('Invalid GitHub response.'))
        }
      },
    )
    child.stdin.on('error', () => {})
    child.stdin.end(body ? JSON.stringify(body) : undefined)
  })
}

function describe(r) {
  if (!id(r?.id) || !nameOK(r.full_name)) fail('Unsupported GitHub repository.')
  const locked = [r, r.parent, r.source].some(protectedRepo)
  return {
    id: r.id,
    name: r.full_name,
    branch: r.default_branch,
    private: !!r.private,
    locked,
    canWrite:
      !locked && !r.archived && !r.disabled && r.permissions?.push === true,
  }
}
function eligible(path) {
  try {
    fileName(path)
  } catch {
    return false
  }
  const parts = path.split('/')
  return (
    parts.length <= 16 &&
    textFile.test(path) &&
    !parts.some((p) => skip.test(p) || excluded.test(p)) &&
    !/(?:^|\/)(?:fd-(?:browser|supplemental).*|\.env.*|id_rsa.*|\.npmrc|.*\.pem|.*\.key)$/i.test(
      path,
    )
  )
}
const normal = (f) =>
  f?.type === 'blob' &&
  ['100644', '100755'].includes(f.mode) &&
  Number.isSafeInteger(f.size) &&
  f.size >= 0 &&
  f.size <= 220000 &&
  sha(f.sha)
const handoff = (p) => p.toLowerCase() === 'handoff.md'
async function batch(list, fn) {
  const result = []
  for (let i = 0; i < list.length; i += 4)
    result.push(...(await Promise.all(list.slice(i, i + 4).map(fn))))
  return result
}
async function readBlob(get, f) {
  const obj = await get('/git/blobs/' + f.sha)
  if (obj.encoding !== 'base64' || obj.sha !== f.sha)
    fail('GitHub returned an unexpected source object.')
  const bytes = Buffer.from(obj.content, 'base64')
  if (bytes.length !== f.size || blobID(bytes) !== f.sha)
    fail('Source bytes did not match the selected Git revision.')
  const text = bytes.toString('utf8')
  if (
    !bytes.equals(Buffer.from(text)) ||
    text.includes('\0') ||
    text.startsWith('version https://git-lfs.github.com/spec/')
  )
    return null
  return text
}
function safeText(text) {
  return (
    typeof text === 'string' &&
    !sensitive(text) &&
    !/["'](?:role|by)["']\s*:\s*["'](?:user|assistant|system|developer|agent|chief|human)["']|["'](?:raw[_ -]?)?(?:agent[_ -]?)?(?:memor(?:y|ies)|chat(?:History|Log)?|conversations?|transcripts?)["']\s*:/i.test(
      text,
    ) &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]|(?:^|[\s"'])(?:\/Users\/|\/home\/|[a-z]:\\Users\\)|["'](?:chat|messages|memories|transcript|conversation|private_chat|agent_memory)["']\s*:/im.test(
      text,
    )
  )
}
// A literal boolean game flag is not a credential. Scan the rest of
// the original source normally, including any subsequent assignments.
function sourceSafe(name,text) {
  return typeof text==='string' && safeText(/\.[cm]?[jt]sx?$/i.test(name)
    ? text.replace(/([,{]\s*)secret\s*:\s*(?:true|false)(?=\s*[,}])/g,'$1')
    : text)
}
function checkFiles(list) {
  if (
    !Array.isArray(list) ||
    list.length > 500 ||
    list.some(
      (f) => !f || !normal(f) || !eligible(f.path) || handoff(f.path),
    ) ||
    list.reduce((sum, f) => sum + f.size, 0) > 4000000
  )
    fail('Choose up to 500 source files totaling at most 4 MB.')
}

export function github(engine, save, api = request, adapter = {build:buildGame,install:installGame,probe:checkServer}, permit) {
  const state = engine.s,
    approvals = new Map()
  let writing = false
  const grants = new Map()
  // Approval is scoped to this session, source copy and first cycle only.
  const scope = (p) =>
    hash(JSON.stringify([p.id, p.team, p.brief, p.improvement, p.cycle,p.github,p.deploy,p.browserMode]))
  let verifiedOwner=null
  const owner=990000000000001
  async function verifyOwner(){
    const link=state.github
    verifiedOwner=null
    if(link?.account?.id!==owner)return false
    await identity(link)
    return verifiedOwner===link.account
  }
  const scout = reviewScout(engine, save, api, async (account) => {
    const link = state.github
    if (!link || account!==owner || link.account.id !== account)
      fail('The GitHub Scout is only for the verified maintainer.')
    const current = await metadata(link, fdRepo)
    if (!current.private || current.locked)
      fail('Flight Director must remain private.')
  })
  function allowFD(account) {
    const link = state.github
    if (!link || account !== link.account.id)
      fail('Connect the original GitHub account.')
    const r = selected(link, { ...fdRepo, account }, true)
    if (!r.private)
      fail('Only the private Flight Director repository is allowed.')
    return link
  }
  async function who() {
    const { login, id: user } = await api('/user')
    if (!id(user) || typeof login !== 'string' || !/^[\w-]+$/.test(login))
      fail(signIn)
    return { login, id: user }
  }
  function unchanged(link) {
    if (!link || state.github !== link)
      fail('GitHub selection changed. Reopen GitHub.')
  }
  async function identity(link) {
    if (!link) fail('Connect a GitHub account first.')
    const a = await who()
    unchanged(link)
    verifiedOwner=a.id===owner&&a.login===link.account.login?link.account:null
    if (a.id !== link.account.id || a.login !== link.account.login)
      fail(
        'GitHub account changed. Restore the original login or disconnect and reconnect.',
      )
  }
  async function metadata(link, r) {
    if (!nameOK(r?.name) || !id(r.id)) fail('Choose a GitHub repository.')
    await identity(link)
    const current = describe(await api('/repos/' + r.name))
    unchanged(link)
    if (current.name !== r.name || current.id !== r.id)
      fail('Repository identity changed. Select it again.')
    return current
  }
  function selected(link, ref, write = false) {
    unchanged(link)
    const r = link.repos.find((x) => x.id === ref.id && x.name === ref.name)
    if (!r || ref.account !== link.account.id)
      fail('Select this repository with the original account first.')
    if (
      write &&
      (!r.write || r.locked || protectedRepo({ id: r.id, full_name: r.name }))
    )
      fail('This repository is read-only in FD.')
    return r
  }
  async function readTree(get, tree) {
    if (!sha(tree)) fail('Missing Git tree revision.')
    const listing = await get('/git/trees/' + tree + '?recursive=1')
    if (
      listing.sha !== tree ||
      listing.truncated !== false ||
      !Array.isArray(listing.tree) ||
      listing.tree.length > 40000
    )
      fail(
        'Incomplete or oversized GitHub tree. Use Open folder with a narrower checkout.',
      )
    return new Map(listing.tree.map((f) => [f.path, f]))
  }
  async function snapshot(ref, write = false) {
    const link = state.github,
      r = selected(link, ref, write)
    if (!branchOK(ref.branch)) fail('Choose a supported branch name.')
    const current = await metadata(link, r)
    if (write && !current.canWrite)
      fail('GitHub write access unavailable or read-only.')
    const root = '/repos/' + r.name
    const get = async (path) => {
      unchanged(link)
      const value = await api(root + path)
      unchanged(link)
      return value
    }
    const head = async () => {
      const b = await get('/branches/' + encodeURIComponent(ref.branch))
      if (
        b.name !== ref.branch ||
        !sha(b.commit?.sha) ||
        !sha(b.commit?.commit?.tree?.sha)
      )
        fail('Cannot verify GitHub branch.')
      if (ref.head && ref.head !== b.commit.sha)
        fail('GitHub branch moved. Pull the latest snapshot and review again.')
      return b.commit
    }
    const commit = await head()
    const tree = commit.commit.tree.sha
    const files = await readTree(get, tree)
    return { link, root, commit, tree, files, get, head, current }
  }
  async function inventory(input, chosen, screen = false) {
    const ref = {
      id: input.id,
      name: input.name,
      branch: input.branch,
      account: input.account,
    }
    if (chosen) ref.head = input.head
    const { commit, files, get, head, link, tree } = await snapshot(ref)
    ref.head = commit.sha
    const all = [...files.values()].filter((f) => f.type !== 'tree')
    const allowed = all.filter((f) => normal(f) && eligible(f.path))
    const hashKey =
      ref.account + '/' + ref.id + '/' + ref.branch + '/' + ref.head
    const info = {
      remote: true,
      root: 'github.com/' + ref.name + ' · ' + ref.branch + ' @ ' + ref.head,
      name: ref.name.split('/')[1],
      stamp: hash(hashKey),
      existing: all.some((f) => handoff(f.path)),
      count: all.length,
      skipped: all.length - allowed.length,
      changes: [],
      changeCount: 0,
      stack: [
        ...new Set(
          all
            .map((f) =>
              Object.hasOwn(stack, f.path.toLowerCase())
                ? stack[f.path.toLowerCase()]
                : null,
            )
            .filter(Boolean),
        ),
      ],
      tests: allowed.filter((f) =>
        /(^|[._/-])(tests?|specs?)([._/-]|$)/i.test(f.path),
      ).length,
      commands: [],
      warnings: [
        'GitHub snapshot only. Local changes, deployments and document freshness have not been verified.',
      ],
      git: { head: ref.head, branch: ref.branch, trees: [], log: [] },
      available: allowed
        .filter((f) => !handoff(f.path))
        .map((f) => ({ name: f.path, size: f.size })),
    }
    const documents = [],
      sources = new Map()
    if (chosen) {
      const list = chosen.map((path) => files.get(path))
      checkFiles(list)
      const texts = await batch(list, (f) => readBlob(get, f))
      if (screen) {
        await head()
        return {blocked:list.filter((f,i) => !sourceSafe(f.path,texts[i])).map(f => f.path)}
      }
      for (const [i, f] of list.entries()) {
        if (!sourceSafe(f.path,texts[i]))
          fail(
            'Remove ' +
              f.path +
              ' from the selection. Unsupported content or possible private material.',
          )
        sources.set(f.path, texts[i])
      }
      await head()
      selected(link, ref)
      return { info, sources, remote: { ...ref, tree, imported: chosen } }
    }
    const rank = (p) =>
      Number(handoff(p)) * 20 +
      Number(/handoff|takeover/i.test(p)) * 10 +
      Number(/^readme\.md$/i.test(p)) * 5
    const docs = allowed
      .filter(
        (f) => doc.test(f.path.split('/').pop()) && /\.(md|txt)$/i.test(f.path),
      )
      .sort(
        (a, b) => rank(b.path) - rank(a.path) || a.path.length - b.path.length,
      )
    if (docs.length > 10)
      info.warnings.push(
        'Only ten candidate documents scanned. Attach additional handoff notes if needed.',
      )
    const candidates = docs.slice(0, 10)
    const texts = await batch(candidates, (f) => readBlob(get, f))
    candidates.forEach((f, i) => {
      if (texts[i] !== null)
        documents.push({ name: f.path, content: texts[i], modified: 0 })
    })
    const history = await get('/commits?sha=' + ref.head + '&per_page=6')
    if (!Array.isArray(history) || history[0]?.sha !== ref.head)
      fail('Cannot verify GitHub commit history.')
    info.git.log = history.slice(0, 6).map((entry) => ({
      id: entry.sha,
      date: entry.commit.committer?.date?.slice(0, 10),
      subject:
        cleanLine(entry.commit.message?.split('\n')[0])?.slice(0, 180) ||
        'Subject omitted',
    }))
    // Compare immutable trees. Neither the old snapshot nor local FD edits
    // are overwritten. Ineligible names never appear in the comparison.
    const previous = state.projects.find(
      (p) =>
        p.github?.account === ref.account &&
        p.github.id === ref.id &&
        p.github.branch === ref.branch &&
        (!input.previous || input.previous === p.id),
    )
    if (previous) {
      const old = previous.github
      const prior = old.tree === tree ? files : await readTree(get, old.tree)
      const changes = []
      for (const name of new Set([...prior.keys(), ...files.keys()])) {
        const a = prior.get(name),
          b = files.get(name)
        if (!eligible(name) || (!normal(a) && !normal(b))) continue
        if (a?.sha === b?.sha && a?.mode === b?.mode) continue
        changes.push([
          name,
          !a
            ? 'Added'
            : !b
              ? 'Removed'
              : !normal(b)
                ? 'Now excluded'
                : 'Modified',
        ])
      }
      info.incoming = {
        head: old.head,
        count: changes.length,
        paths: changes.slice(0, 80),
      }
    }
    return { info, documents, remote: ref }
  }

  function project(key, checking = false) {
    const p = state.projects.find((x) => x.id === key)
    if (!p?.github) fail('Open a GitHub project first.')
    selected(state.github, p.github, true)
    if(checking && p.pendingGithub?.direct && p.pendingGithub.signature!==p.checked){
      engine.idle(p)
      if(p.self||p.shelved||!p.takeover)fail('Reopen the original project.')
    }else engine.verifyGithub(p)
    return p
  }
  async function prepareImprovement(p, b) {
    const account = state.github?.account.id
    const link = allowFD(account)
    if (p.improvement?.review)
      fail('A maintainer review cannot submit a new proposal.')
    engine.verifyImprovement(p)
    const signature = p.checked
    const { before, changes } = inspectChanges(p)
    const title = '[FD improvement] ' + proposalTitle(b.title)
    const body = reviewReceipt(appVersion, p.cycle)
    const guard = () => {
      unchanged(link)
      allowFD(account)
      engine.verifyImprovement(p)
      if (!state.projects.includes(p) || p.checked !== signature)
        fail('The reviewed project changed.')
    }
    const ref = { ...fdRepo, account, branch: 'main' }
    let snap = await snapshot(ref, true)
    guard()
    if (!snap.current.private)
      fail('The Flight Director repository must be private.')
    const prefix = 'FlightDirector/'
    const compatible = (tree) =>
      Object.entries(before).every(([name, content]) => {
        const f = tree.get(prefix + name)
        return (
          normal(f) &&
          f.mode === '100644' &&
          f.sha === blobID(Buffer.from(content))
        )
      })
    if (!compatible(snap.files)) {
      const source = 'fd-source-v' + appVersion
      const refs = await snap.get('/git/matching-refs/heads/' + source)
      if (
        !Array.isArray(refs) ||
        !refs.some((r) => r.ref === 'refs/heads/' + source)
      )
        fail(
          'GitHub does not have this exact FD source. Update FD or ask the maintainer to align the source branch.',
        )
      ref.branch = source
      snap = await snapshot(ref, true)
      if (!snap.current.private || !compatible(snap.files))
        fail('The source branch has changed. Update FD and repeat review.')
    }
    guard()
    ref.head = snap.commit.sha
    const branch = 'fd/' + p.id + '-' + signature.slice(0, 12)
    if (
      !/^[a-f0-9]{16}$/.test(p.id) ||
      p.pullRequests?.some((x) => x.signature === signature)
    )
      fail('This revision already has a proposal or has an invalid ID.')
    const view = {
      project: p.id,
      signature,
      login: link.account.login,
      repo: ref.name,
      private: true,
      draft: true,
      base: ref.branch,
      head: ref.head,
      branch,
      title,
      body,
      changes: changes.map((c) => ({
        ...c,
        path: prefix + c.path,
        mode: '100644',
      })),
    }
    return { ...snap, p, view, root: '/repos/' + fdRepo.name, guard, link, ref }
  }
  async function prepare(b) {
    const local = state.projects.find((p) => p.id === b.project)
    if (local?.self) return prepareImprovement(local, b)
    const p = project(b.project),
      ref = p.github,
      signature = p.checked
    const title = b.title?.trim(),
      body = b.body?.trim()
    if (
      !title ||
      title.length > 120 ||
      /[\r\n]/.test(title) ||
      !body ||
      body.length > 3000 ||
      !safeText(title + '\n' + body) ||
      ![title, ...body.split('\n')].every(
        (line) => !line.trim() || cleanLine(line),
      )
    )
      fail(
        'Provide a plain title and summary without links, credentials, private text or machine details.',
      )
    const { link, files, get, root, tree, head, current } = await snapshot(
      ref,
      true,
    )
    const changes = [],
      byName = new Map([...files.keys()].map((k) => [k.toLowerCase(), k]))
    for (const [path, after] of Object.entries(p.files)) {
      if (handoff(path)) continue // the locked FD draft never overwrites the repository handoff
      const old = files.get(path)
      if (
        !eligible(path) ||
        !sourceSafe(path,after) ||
        Buffer.from(after).toString() !== after ||
        (old && (!normal(old) || !ref.imported.includes(path))) ||
        (!old && ref.imported.includes(path))
      )
        fail(
          'Blocked unsupported, private or unselected path. Review ' +
            path +
            ' before submitting.',
        )
      const parts = path.split('/')
      for (let i = 1; i <= parts.length; i++) {
        const key = parts.slice(0, i).join('/'),
          existing = byName.get(key.toLowerCase())
        if (
          (existing && existing !== key) ||
          (i < parts.length &&
            ((existing && files.get(key)?.type !== 'tree') ||
              Object.hasOwn(p.files, key)))
        )
          fail('Path conflicts with the repository tree. Review ' + path + '.')
      }
      if (old?.sha === blobID(Buffer.from(after))) continue
      changes.push({ path, mode: old?.mode || '100644', after })
    }
    if (!changes.length)
      fail('No source changes since import. The FD handoff stays local.')
    if (changes.length > 60)
      fail('Split this work into smaller reviews of at most 60 files.')
    const previous = await batch(changes, (c) =>
      files.has(c.path) ? readBlob(get, files.get(c.path)) : null,
    )
    changes.forEach((c, i) => {
      c.before = previous[i]
      if (files.has(c.path) && !sourceSafe(c.path,c.before))
        fail('Cannot verify original file contents.')
    })
    const direct=b.direct===true
    if(p.pullRequests?.some(x=>x.signature===signature)||p.pendingGithub?.direct)
      fail('This revision already has a GitHub request or update. Check it before sending more changes.')
    const branch = direct?ref.branch:'fd/' + p.id + '-' + signature.slice(0, 12)
    if (!direct && (
      branch === ref.branch ||
      p.pullRequests?.some((x) => x.branch === branch)
    ))
      fail('This revision already has a pull request or branch conflict.')
    const view = {
      project: p.id,
      signature,
      login: link.account.login,
      repo: ref.name,
      private: current.private,
      base: ref.branch,
      head: ref.head,
      branch,
      title,
      body,
      changes,
    }
    if(direct){
      if(!current.private||current.locked||p.deploy||p.auditOnly||p.pendingGithub||engine.ownerReviewOnly||ref.id===fdRepo.id)
        fail('Send this change for review instead.')
      view.direct=await directPolicy(get,ref,link,p,permit)
    }
    function guard() {
      unchanged(link)
      if (project(p.id) !== p || p.checked !== signature || p.github !== ref)
        fail('Project changed. Review again.')
    }
    guard()
    return { p, view, root, tree, get, head, guard, link, ref, files }
  }

  async function submit(data) {
    const { p, view, root, tree, get, head, guard, link, ref } = data
    const { branch, title, body, base, signature } = view
    const refName = 'refs/heads/' + branch
    async function write(route, payload) {
      const current = await metadata(link, ref)
      if (!current.canWrite || current.private !== view.private)
        fail('Repository access or visibility changed. Review again.')
      await head()
      guard()
      return api(root + route, payload)
    }
    function record(pr, commit) {
      if (
        !id(pr.number) ||
        (view.draft && pr.draft !== true) ||
        pr.head?.ref !== branch ||
        pr.head?.sha !== commit ||
        pr.head?.repo?.id !== ref.id ||
        pr.base?.repo?.id !== ref.id ||
        pr.base?.ref !== base ||
        pr.base?.sha !== ref.head
      )
        fail(
          'Could not confirm the exact pull request. Inspect GitHub before retrying.',
        )
      const result = {
        number: pr.number,
        url: 'https://github.com/' + ref.name + '/pull/' + pr.number,
        branch,
        base,
        commit,
        head: ref.head,
        tree: p.pendingGithub?.tree,
        signature,
        title,
        time: Date.now(),
      }
      ;(p.pullRequests ??= []).push(result)
      chiefNote(p,'GitHub confirmed proposal #'+pr.number+'. The owner can review it there. Nothing was deployed.')
      delete p.pendingGithub
      if (view.draft || (p.github && p.delivery)) {
        p.delivery = { state: 'sent', number: pr.number }
        grants.delete(p.id)
      }
      engine.log(
        engine.chief.name + ' opened PR #' + pr.number,
        ref.name + ' · ' + branch,
        p.id,
        !!view.draft,
      )
      save()
      return result
    }
    const matches = async () => {
      const refs = await get(
        '/git/matching-refs/heads/' + encodeURIComponent(branch),
      )
      if (!Array.isArray(refs)) fail('Unable to check the proposed branch.')
      return refs.find((r) => r.ref === refName)
    }
    const existing = view.direct?null:await matches()
    let commit =
      p.pendingGithub?.branch === branch ? p.pendingGithub.commit : null
    if (existing) {
      if (
        !sha(commit) ||
        existing.object?.sha !== commit ||
        p.pendingGithub?.approval !== hash(JSON.stringify(view))
      )
        fail(
          'The branch already exists. No branch was overwritten. Check GitHub before retrying.',
        )
      const prs = await get(
        '/pulls?state=all&head=' +
          encodeURIComponent(ref.name.split('/')[0] + ':' + branch),
      )
      const found = prs.find(
        (x) => x.head?.ref === branch && x.head?.repo?.id === ref.id,
      )
      if (found) return record(found, commit)
    } else {
      const result = await write('/git/trees', {
        base_tree: tree,
        tree: view.changes.map(({ path, mode, after }) => ({
          path,
          mode,
          type: 'blob',
          content: after,
        })),
      })
      if (!sha(result.sha)) fail('GitHub returned an invalid tree.')
      // Check GitHub materialized the approved bytes and preserved every
      // other leaf (including binary files, submodules and executable bits).
      const actual = await readTree(get, result.sha)
      const expected = new Map(data.files)
      for (const { path, mode, after } of view.changes)
        expected.set(path, {
          type: 'blob',
          mode,
          sha: blobID(Buffer.from(after)),
        })
      for (const path of new Set([...actual.keys(), ...expected.keys()])) {
        const a = actual.get(path),
          b = expected.get(path)
        if ((!a || a.type === 'tree') && (!b || b.type === 'tree')) continue
        if (
          !a ||
          !b ||
          a.sha !== b.sha ||
          a.mode !== b.mode ||
          a.type !== b.type
        )
          fail(
            'GitHub tree differs from the approved files. No branch was created.',
          )
      }
      const saved = await write('/git/commits', {
        message: title,
        tree: result.sha,
        parents: [ref.head],
      })
      if (
        !sha(saved.sha) ||
        saved.tree?.sha !== result.sha ||
        saved.parents?.length !== 1 ||
        saved.parents[0].sha !== ref.head
      )
        fail('Commit verification failed. No branch was created.')
      commit = saved.sha
      // Persist the recovery marker before creating any visible branch. A
      // timeout can occur after GitHub has already accepted a request.
      if(view.direct){
        await identity(link)
        if(view.direct!==await directPolicy(get,ref,link,p,permit))fail('The branch or owner decision changed. Review again.')
      }
      guard()
      p.pendingGithub = {
        ...(view.direct?{direct:true,signature,head:ref.head}:{}),
        tree: result.sha,
        branch,
        commit,
        approval: hash(JSON.stringify(view)),
        title,
        body,
      }
      save()
      if(view.direct){
        const resultRef=await api(root+'/git/refs/heads/'+encodeURIComponent(base),{sha:commit,force:false},'PATCH')
        if(resultRef.ref!==refName||resultRef.object?.sha!==commit)fail('Check GitHub.')
        return confirmDirect(p,get,guard,save,engine)
      }
      const created = await write('/git/refs', { ref: refName, sha: commit })
      if (created.ref !== refName || created.object?.sha !== commit)
        fail('Could not verify the new branch.')
    }
    if ((await matches())?.object?.sha !== commit)
      fail('The proposed branch changed. Check GitHub.')
    const pr = await write('/pulls', {
      head: branch,
      base,
      title,
      body,
      ...(view.draft ? { draft: true } : {}),
    })
    return record(pr, commit)
  }

  async function sendNext() {
    if (writing || !grants.size) return
    for (const [key, grant] of grants) {
      const p = state.projects.find((x) => x.id === key)
      if (
        !p ||
        grant.scope !== scope(p) ||
        p.shelved ||
        p.delivery?.state !== 'waiting' ||
        grant.link !== state.github
      ) {
        grants.delete(key)
        if (p?.delivery?.state === 'waiting') {
          p.delivery = {
            state: 'local',
            reason: 'Approval expired. Review before submitting.',
          }
          save()
        }
        continue
      }
      if (
        p.status !== 'Complete' ||
        [...state.active, ...state.queue].some((j) => j.project === key)
      )
        continue
      writing = key
      grants.delete(key)
      try {
        const data = p.github ? await prepare({
          project:p.id, title:'Project update · cycle '+p.cycle,
          body:'Approved for draft review only. Check this change before merging or deploying.',
        }) : await prepareImprovement(p, { title: p.improvement.title })
        if (p.github) {
          if (!data.view.private || p.deploy || p.auditOnly ||
              data.view.changes.some(c => !p.github.imported.includes(c.path) ||
                !/\.(?:[cm]?[jt]sx?|py|rs|css|html?)$/i.test(c.path) ||
                /^(scripts|hooks|ci|deploy|infra)\//i.test(c.path)))
            fail('Review new files, configuration or build scripts manually before sharing.')
          data.view.draft=true
        }
        if (
          grant.scope !== scope(p) ||
          grant.link !== state.github ||
          p.delivery?.state !== 'waiting'
        )
          fail('Request changed.')
        await submit(data)
      } catch (err) {
        p.delivery = { state: 'held', reason: err.message.slice(0, 360) }
        engine.log(
          'GitHub proposal needs attention',
          p.delivery.reason,
          p.id,
          true,
        )
        save()
      } finally {
        writing = false
      }
      return
    }
  }
  function configure(link) {
    if (writing) fail('Wait for the pending pull request.')
    approvals.clear()
    const old = state.github,
      previousScout = state.reviewScout
    if (!link || link.account.id !== old?.account.id) delete state.reviewScout
    state.github = link
    try {
      save()
    } catch (e) {
      state.github = old
      if (previousScout) state.reviewScout = previousScout
      throw e
    }
    return link || {}
  }
  for (const p of state.projects || []) {
    if (p.delivery?.state === 'waiting') {
      p.delivery = {
        state: 'local',
        reason: 'The session ended. Review this proposal before submitting.',
      }
    }
  }
  // Never reuse a build or a deployment confirmation after restart, a new
  // review, a changed branch or a change to repository access.
  let build, delivery
  async function verifiedRevision(p, merged) {
    const ref = p.github, signature = p.checked, link = state.github
    const pr = p.pullRequests?.find(row => row.signature === signature)
    if (!pr || (!pr.direct&&!id(pr.number)) || pr.head !== ref.head || !sha(pr.tree) || !sha(pr.commit))
      fail('Create a reviewed pull request with this version of FD first.')
    const current = await metadata(link, selected(link,ref,true))
    if (!current.canWrite || (gameRepo(ref) && !current.private))
      fail('Repository access changed.')
    const get = path => api('/repos/'+ref.name+path)
    if(pr.direct){
      const tip=await get('/branches/'+encodeURIComponent(ref.branch))
      const data=await get('/git/commits/'+pr.commit)
      unchanged(link)
      if(tip.name!==ref.branch||tip.commit?.sha!==pr.commit||tip.commit.commit?.tree?.sha!==pr.tree||
        data.sha!==pr.commit||data.tree?.sha!==pr.tree||data.parents?.length!==1||data.parents[0].sha!==ref.head||
        project(p.id)!==p||p.checked!==signature||p.github!==ref)
        fail('The shared version changed. Get latest changes and have the team review it.')
      return {commit:pr.commit,tree:pr.tree,tip:pr.commit,merged:true,direct:true,signature}
    }
    const review = await get('/pulls/'+pr.number)
    const tip = await get('/branches/'+encodeURIComponent(ref.branch))
    const commit = await get('/git/commits/'+pr.commit)
    const done = review?.merged === true
    if (review?.number !== pr.number || review.head?.sha !== pr.commit ||
        review.head.ref !== pr.branch || review.head.repo?.id !== ref.id ||
        review.base?.ref !== ref.branch || review.base.repo?.id !== ref.id ||
        commit.sha !== pr.commit || commit.tree?.sha !== pr.tree ||
        commit.parents?.length !== 1 || commit.parents[0].sha !== ref.head ||
        tip.name !== ref.branch || !sha(tip.commit?.sha) ||
        (done ? review.state !== 'closed' || tip.commit.sha !== review.merge_commit_sha ||
          tip.commit.commit?.tree?.sha !== pr.tree
        : review.state !== 'open' || tip.commit.sha !== ref.head || review.base.sha !== ref.head))
      fail('GitHub changed. Check the pull request and pull the latest files before continuing.')
    if (merged && !done) fail('Review and merge the pull request on GitHub first.')
    unchanged(link)
    if (project(p.id) !== p || p.checked !== signature || p.github !== ref)
      fail('This project changed. Review it again.')
    return {commit:pr.commit, tree:pr.tree, tip:tip.commit.sha, merged:done, number:pr.number, signature}
  }
  let expansion
  async function expand(b) {
    if (writing || engine.ownerReviewOnly) fail('Finish the current operation first.')
    const p = state.projects.find(q => q.id===b.project)
    if (!p?.github || !p.takeover || p.self || p.status!=='Ready' || p.pendingGithub ||
        p.shelved || p.deploy || grants.has(p.id) || b.approved!==true)
      fail('Choose a ready, inactive GitHub project and confirm the local copy.')
    engine.verifyTarget(p,b.revision)
    const ref=p.github
    writing=p.id
    try {
      const {files,head,tree,link,current}=await snapshot(ref)
      if (tree!==ref.tree || current.locked || ref.id===fdRepo.id)
        fail('This checkout is protected or no longer matches the saved project.')
      const verify=()=>{
        unchanged(link)
        if (!state.projects.includes(p)) fail('Reopen the project.')
        engine.verifyTarget(p,b.revision)
      }
      verify()
      if (b.op==='checkout') {
        const all=[...files.values()].filter(f=>f.type!=='tree')
        if(all.some(f=>f.type!=='blob'|| !Number.isSafeInteger(f.size)||f.size<0) ||
           all.reduce((n,f)=>n+f.size,0)>512*1024*1024)
          fail('Choose a repository under 512 MB with no submodules.')
        const location=fs.mkdtempSync(path.join(os.homedir(),'FD-checkout-'))
        try {
          const app=await checkoutTracked(location,{repo:ref,commit:ref.head,tree})
          const available=[],blocked=[]
          for (const f of all) {
            const target=path.resolve(app,f.path)
            if(!target.startsWith(app+path.sep)||fs.realpathSync(target)!==target) fail('Unexpected file path.')
            const data=fs.readFileSync(target)
            if(blobID(data)!==f.sha || data.subarray(0,42).toString().startsWith('version https://git-lfs.github.com/spec/'))
              fail('Some files need extra downloads or differ from GitHub. No copy was saved.')
            if(!normal(f)||!eligible(f.path)||handoff(f.path)||Object.hasOwn(p.files,f.path))continue
            const text=data.toString('utf8')
            if(Buffer.from(text).equals(data)&&sourceSafe(f.path,text))
              available.push({name:f.path,size:f.size})
            else blocked.push(f.path)
          }
          await head()
          verify()
          const ticket=randomBytes(24).toString('hex')
          expansion={ticket,app,available,ref,link,revision:b.revision,until:Date.now()+1800000}
          const previous=p.fullCopy
          p.fullCopy={folder:path.basename(location),count:all.length,head:ref.head}
          try {save()}catch(err){p.fullCopy=previous;throw err}
          expansion.revision=engine.deletionRevision(p)
          return {ticket,available,blocked,folder:p.fullCopy.folder,count:all.length,revision:expansion.revision}
        } catch(err) {
          fs.rmSync(location,{recursive:true,force:true})
          throw err
        }
      }
      const x=expansion
      expansion=null
      if (!x || x.ticket!==b.ticket || x.ref!==ref || x.link!==link ||
          x.until<Date.now() || x.revision!==b.revision || !Array.isArray(b.selected) ||
          !b.selected.length || new Set(b.selected).size!==b.selected.length ||
          b.selected.some(n=>!x.available.some(f=>f.name===n)||Object.hasOwn(p.files,n)))
        fail('Review the selected files again.')
      const list=b.selected.map(n=>files.get(n))
      checkFiles(list)
      // Read immutable GitHub objects again. Never trust edits to the local folder.
      const checked=await inventory(ref,b.selected)
      verify()
      const changes=Array.from(checked.sources,([path,content])=>({path,content}))
      const next=apply(p.files,changes,false,true)
      const index={...p.takeover.sourceIndex,...sourceIndex(Object.fromEntries(checked.sources)),
        'HANDOFF.md':hash(p.files['HANDOFF.md'])}
      for (const n of ref.imported) if(!index[n] && files.get(n)?.sha===blobID(Buffer.from(p.files[n]))) index[n]=hash(p.files[n])
      const before={files:p.files,github:ref,takeover:p.takeover}
      p.files=next
      p.github={...ref,imported:[...ref.imported,...b.selected]}
      p.takeover={...p.takeover,sourceIndex:index}
      if (gameRepo(ref) && ['rules','skate','surf'].every(n=>Object.hasOwn(next,'src/'+n+'.js')))
        p.takeover.sports=true
      try {save()} catch(err){Object.assign(p,before);throw err}
      return {count:p.github.imported.length}
    } finally {writing=false}
  }
  async function releaseAction(b) {
    if (writing || !b.project) fail('Wait for the current operation to finish.')
    writing = b.project
    try {
      const p = project(b.project)
      const ref = p.github
      if (p.deploy || p.auditOnly || p.pendingGithub || b.signature !== p.checked || !p.takeover)
        fail('Choose a completed, signed-off development cycle without a separate deployment hook.')
      if (b.op === 'advance') {
        if (b.approved !== true || p.serverUpdate?.state === 'Unconfirmed')
          fail('Confirm the next cycle and check any unfinished server update first.')
        const version = await verifiedRevision(p,true)
        const root = 'github.com/'+ref.name+' · '+ref.branch+' @ '+version.tip
        if (state.projects.some(q => q!==p && q.takeover?.root === root))
          fail('This revision is already open in another project.')
        const before = structuredClone(p)
        try {
          clearReview(p)
          p.github = {...ref,head:version.tip,tree:version.tree,
            imported:Object.keys(p.files).filter(n=>!handoff(n))}
          Object.assign(p.takeover,{root,head:version.tip,time:Date.now(),
            stamp:hash(ref.account+'/'+ref.id+'/'+ref.branch+'/'+version.tip),
            sourceIndex:sourceIndex(p.files)})
          p.status='Ready'
          p.next=null
          p.error=''
          save()
        } catch (err) {
          for (const key of Object.keys(p)) delete p[key]
          Object.assign(p,before)
          throw err
        }
        return {head:version.tip}
      }
      if (!gameRepo(ref) || engine.ownerReviewOnly) fail('No matching game profile.')
      if (b.op === 'buildGame') {
        if (b.approved !== true) fail('Approve running the trusted game build first.')
        const version = await verifiedRevision(p,false)
        build = delivery = null
        const artifact = await adapter.build({repo:ref,...version})
        const current = await verifiedRevision(p,false)
        if (version.signature !== current.signature || version.tree !== current.tree ||
            !artifact.passed || gameHash(artifact.bytes) !== artifact.sha256)
          fail('Build no longer matches the project.')
        const receipt = {...current,sha256:artifact.sha256,passed:artifact.passed,
          size:artifact.bytes.length,time:Date.now()}
        p.gameBuild = receipt
        save()
        build = {receipt,bytes:artifact.bytes,link:state.github}
        return receipt
      }
      const item = build
      if (!item || item.link !== state.github || item.receipt !== p.gameBuild ||
          item.receipt.signature !== p.checked || Date.now()-item.receipt.time > 3600000)
        fail('Build and test this revision again. Packages stay available for one hour in this session.')
      if (p.serverUpdate?.state === 'Unconfirmed' || p.serverUpdate?.signature === p.checked)
        fail('This update was already attempted. Check the service before making another release.')
      if (b.op === 'planGame') {
        if (!gameAlias(b.alias)) fail('Use the dedicated fd-demo profile for this game.')
        const version = await verifiedRevision(p,true)
        if (version.tree !== item.receipt.tree) fail('Build a fresh package.')
        const profile = await adapter.probe(null)
        if(profile.issue)fail(profile.issue)
        gameConnection(profile)
        const view = {...item.receipt,...version,alias:b.alias,profile}
        delivery = {view, ticket:randomBytes(24).toString('hex'),until:Date.now()+600000}
        return delivery
      }
      const grant = delivery
      delivery = null
      if (!grant || b.ticket!==grant.ticket || b.approved!==true ||
          b.alias!==grant.view.alias || grant.until<Date.now())
        fail('Review the destination and confirm this update again.')
      const checked = await adapter.probe(grant.view.profile)
      if (!checked.ready || checked.issue || checked.host!==grant.view.profile.host ||
          checked.port!==grant.view.profile.port || checked.user!==grant.view.profile.user)
        fail(checked.issue || 'The server changed or is unavailable. Test the connection and review the destination again.')
      const version = await verifiedRevision(p,true)
      if (p.checked!==item.receipt.signature || item.link!==state.github || item.receipt!==p.gameBuild ||
          grant.until<Date.now() || grant.view.tip !== version.tip ||
          item.receipt.tree!==version.tree || gameHash(item.bytes)!==grant.view.sha256)
        fail('The server update changed. Review again.')
      build = null
      // The resolved destination belongs only to the short-lived approval.
      const {alias,tip,sha256,signature}=grant.view
      const record = {alias,tip,sha256,signature,state:'Unconfirmed',time:Date.now()}
      const old = p.serverUpdate
      p.serverUpdate = record
      try { save() } catch(e) { p.serverUpdate=old; throw e }
      try {
        const result = await adapter.install(grant.view,item.bytes)
        if (result !== 'FD_OK '+version.tip+' '+record.sha256)
          fail('Missing server confirmation.')
        record.state = 'Healthy'
        engine.log('Game server updated',ref.name+' · '+version.tip.slice(0,9),p.id,true)
        save()
        return record
      } catch {
        record.state = 'Unconfirmed'
        engine.log('Check the game server','No verified result. Do not retry until you check the running version.',p.id,true)
        save()
        fail('Could not confirm the update. Check the running version and backup on the server before retrying.')
      }
    } finally { writing=false }
  }

  async function action(b) {
    if(b.op==='follow'){
      if(writing||!b.project)fail('Finish the current operation first.')
      writing=b.project
      try{return await prepareGoal(engine,b,{state,save,snapshot,inventory,apply,sourceIndex,hash,fdRepo,grants})}
      finally{writing=false}
    }
    if (['checkout','expand'].includes(b.op)) return expand(b)
    if (['advance','buildGame','planGame','installGame'].includes(b.op))
      return releaseAction(b)
    if(b.op==='reconcile'){
      if(writing)fail('Wait for the current check.')
      const p=project(b.project,true),ref=p.github,link=state.github
      writing=p.id
      try{
        const current=await metadata(link,ref)
        if(!current.private||!current.canWrite)fail('Reconnect GitHub.')
        return await confirmDirect(p,path=>api('/repos/'+ref.name+path),()=>{
          unchanged(link)
          if(project(p.id,true)!==p||p.github!==ref)fail('Open this project again.')
        },save,engine,true)
      }finally{writing=false}
    }
    if(b.op==='play'){
      const p=state.projects.find(q=>q.id===b.project),ref=p?.github
      if(writing||engine.ownerReviewOnly||!gameRepo(ref)||p.shelved||p.self||p.auditOnly||p.deploy||!p.takeover||b.approved!==true)
        fail('Choose the active game and approve a local build first.')
      const check=()=>{
        engine.verifyTarget(p,b.revision)
        engine.idle(p)
        if(p.status!=='Ready')engine.verifyGithub(p)
        if(!state.projects.includes(p)||p.github!==ref)fail('Open the project again.')
      }
      check()
      writing=p.id
      try{
        const sent=p.checked&&p.pullRequests?.some(q=>q.signature===p.checked)
        const version=sent?await verifiedRevision(p,false):{commit:ref.head,tree:ref.tree}
        const link=state.github,r=await metadata(link,selected(link,ref))
        if(!r.private||r.locked)fail('Check your private GitHub access.')
        check()
        const overlay={}
        if(!sent)for(const [path,text] of Object.entries(p.files)){
          if(handoff(path))continue
          if(!eligible(path)||!sourceSafe(path,text))fail('Check the selected game files first.')
          overlay[path]=text
        }
        const result=await adapter.build({repo:ref,...version,preview:true,overlay})
        return {url:await playLocal(result,()=>{unchanged(link);check()}),commit:version.commit,local:!sent,passed:result.passed,sha256:result.sha256}
      }finally{writing=false}
    }
    if (b.op==='tools') return checkTools()
    if (b.op==='gameHelper') return {script:gameHelper}

    const link = state.github
    if (b.op === 'runDraft') {
      const p = state.projects.find(x => x.id===b.project)
      if (!p?.github || p.self || p.github.id===fdRepo.id || p.shelved ||
          p.status!=='Ready' || p.deploy || p.pendingGithub || writing ||
          grants.has(b.project) || b.approved!==true || b.confirm!==p.github.name)
        fail('Choose a ready private project and approve one draft for this task.')
      const ref = p.github
      engine.verifyTarget(p,b.revision)
      const {current}=await snapshot(ref,true)
      if (!current.private || writing || state.projects.find(x=>x.id===b.project)!==p)
        fail('Reopen a private repository and check the task.')
      engine.verifyTarget(p,b.revision)
      let grant
      engine.saveRequest({action:'start',project:p.id},()=>{
        const fresh=state.projects.find(x=>x.id===p.id)
        fresh.delivery={state:'waiting'}
        grant={scope:scope(fresh),link}
        save()
      })
      grants.set(p.id, grant)
      return {queued:true}
    }
    if (b.op === 'cancelDraft') {
      const p=state.projects.find(x=>x.id===b.project)
      if (!p?.github || writing || !grants.has(p.id)) fail('Check the proposal status first.')
      p.delivery={state:'local'}
      grants.delete(p.id)
      save()
      return {}
    }
    if (b.op === 'scout') {
      if (scout.polling && b.enabled !== false)
        fail('The GitHub Scout is checking for updates.')

      if (b.enabled === false) {
        delete state.reviewScout
        save()
        return {}
      }
      if (!(await verifyOwner())||state.github!==link) fail('Only the verified maintainer can use this Scout.')
      if (!state.reviewScout?.enabled) {
        if (b.enabled !== true || b.account !== link.account.id)
          fail('Enable the GitHub Scout first.')
        const current = await metadata(link, fdRepo)
        if (!current.private || current.locked)
          fail('The private repository is not available.')
        state.reviewScout = {
          enabled: true,
          account: link.account.id,
          items: [],
        }
      }
      await scout.poll()
      return {}
    }
    if (b.op === 'enableProposals') {
      if (!link || link.account.id !== b.account || b.confirm !== fdRepo.name)
        fail(
          'Confirm the connected account and the Flight Director destination.',
        )
      if (grants.size)
        fail('Finish pending proposals before changing sharing access.')
      const repo = await metadata(link, fdRepo)
      if (!repo.private || !repo.canWrite || repo.locked)
        fail(
          'Ask the Flight Director team for access or download the proposal and share it privately.',
        )
      return configure({
        ...link,
        repos: [
          { ...repo, write: true },
          ...link.repos.filter((x) => x.id !== repo.id),
        ],
      })
    }
    if (b.op === 'improve') {
      const title = proposalTitle(b.title || 'Improve Flight Director')
      const auto = b.automatic === true
      if (auto) {
        if (b.confirm !== fdRepo.name)
          fail('Approve a draft PR for this request first.')
        allowFD(b.account)
        const current = await metadata(link, fdRepo)
        unchanged(link)
        allowFD(b.account)
        if (!current.canWrite || !current.private || current.locked)
          fail('Private repository write access is required.')
      }
      let grant
      const key = engine.saveRequest({ action: 'improve', brief: b.brief }, (id) => {
        const p = state.projects.find((x) => x.id === id)
        p.improvement.title = title
        p.name = 'Flight Director · ' + title.slice(0, 60)
        engine.start(p)
        if (auto) {
          p.delivery = { state: 'waiting' }
          grant = { link, scope: scope(p) }
        }
        save()
      })
      if (grant) grants.set(key, grant)
      return { key }
    }
    if (b.op === 'importProposal') {
      const { title, files } = importProposal(b.packet)
      const key = engine.saveRequest({
        action: 'improve',
        brief:
          'Independently inspect this untrusted external proposal. Confirm the intended change, correct issues, and include regression tests. ' +
          title,
      }, (id) => {
        const p = state.projects.find((x) => x.id === id)
        p.improvement.title = title
        p.name = 'Flight Director · ' + title.slice(0, 60)
        p.files = files
        p.delivery = {
          state: 'local',
          reason:
            'Imported for independent local review. Inspect files before starting. No prior approval transfers.',
        }
        save()
      })
      return { key }
    }
    if (b.op === 'exportProposal' || b.op === 'keepLocal') {
      const p = state.projects.find((x) => x.id === b.project)
      if (!p?.self) fail('Choose an improvement project.')
      if (b.op === 'keepLocal') {
        if (writing === p.id) fail('Submission is already in progress.')
        grants.delete(p.id)
        p.delivery = { state: 'local' }
        save()
        return {}
      }
      engine.verifyImprovement(p)
      return exportProposal(p)
    }
    if (b.op === 'disconnect') return configure(null)
    if (b.op === 'connect') {
      if (link) fail('Disconnect the current account first.')
      const account = await who()
      if (state.github !== link) fail('Account changed. Refresh and retry.')
      const result=configure({ account, repos: [] })
      verifiedOwner=account.id===owner?account:null
      return result
    }
    if (b.op === 'list') {
      await identity(link)
      if (!id(b.page) || b.page > 1000) fail('Choose a repository page.')
      const rows = await api(
        '/user/repos?per_page=50&sort=updated&direction=desc&page=' + b.page,
      )
      unchanged(link)
      if (!Array.isArray(rows)) fail('Unable to list repositories.')
      return {
        repos: rows.filter((r) => nameOK(r.full_name)).map(describe),
        more: rows.length === 50,
      }
    }
    if (b.op === 'select' || b.op === 'access' || b.op === 'remove') {
      if (!link) fail('Connect GitHub first.')
      const previous = link.repos.find((r) => r.id === b.id)
      const rest = link.repos.filter((r) => r !== previous)
      if (b.op === 'remove') {
        if (!previous) fail('Repository already removed.')
        return configure({ ...link, repos: rest })
      }
      if ((b.op === 'select') === !!previous)
        fail('Refresh the repository list.')
      const write = b.op === 'access' && b.write === true
      if (previous && !write)
        return configure({
          ...link,
          repos: [{ ...previous, write: false }, ...rest],
        })
      const r = await metadata(link, previous || b)
      if (write && (!r.canWrite || b.confirm !== r.name))
        fail('Read-only or missing repository confirmation.')
      return configure({ ...link, repos: [{ ...r, write }, ...rest] })
    }
    if(b.op==='personalOwner'){
      const p=state.projects.find(x=>x.id===b.project)
      if(!p?.github||engine.ownerReviewOnly||p.self||p.shelved||p.github.id===fdRepo.id)return {owner:false}
      const repo=selected(link,p.github)
      await identity(link)
      const r=await api('/repos/'+repo.name)
      unchanged(link)
      return {owner:!repo.locked&&r.id===repo.id&&r.full_name===repo.name&&r.private===true&&
        r.permissions?.admin===true&&r.owner?.type==='User'&&r.owner.id===link.account.id}
    }
    if (b.op === 'grantInfo') {
      const r=selected(link,b)
      await identity(link)
      const current=await api('/repos/'+r.name)
      unchanged(link)
      if(current.id!==r.id || current.full_name!==r.name)
        fail('Repository changed. Select it again.')
      const permissions=current.permissions
      const policy=b.policy===true&&branchOK(b.branch)?await branchSummary(api,r.name,b.branch):null
      unchanged(link)
      return {...(policy?{policy}:{}),login:link.account.login,localWrite:!!r.write&&!r.locked,
        personalPrivate:current.private===true && current.owner?.type==='User',
        grant:permissions?.admin===true?'Admin':permissions?.maintain===true?'Maintain':
          permissions?.push===true?'Write':permissions?.triage===true?'Triage':
          permissions?.pull===true?'Read':'Unknown'}
    }
    if (b.op === 'branches') {
      const r = selected(link, b)
      await metadata(link, r)
      const rows = await api('/repos/' + r.name + '/branches?per_page=100')
      unchanged(link)
      return { names: rows.map((x) => x.name).filter(branchOK) }
    }
    if (b.op === 'preview') {
      if (grants.has(b.project) || writing === b.project)
        fail(
          'A submission is pending. Choose Keep local before preparing a manual draft.',
        )
      const { view } = await prepare(b)
      const ticket = randomBytes(24).toString('hex')
      if (approvals.size >= 30) approvals.delete(approvals.keys().next().value)
      approvals.set(ticket, {
        digest: hash(JSON.stringify(view)),
        until: Date.now() + 600000,
        link,
      })
      return { ticket, view }
    }
    if (b.op === 'submit') {
      if (writing) fail('A pull request is in progress.')
      const approval = approvals.get(b.ticket)
      approvals.delete(b.ticket)
      if (
        !approval ||
        approval.link !== link ||
        approval.until < Date.now() ||
        b.approved !== true
      )
        fail('Review the exact pull request and explicitly approve it again.')
      writing = b.project
      try {
        const data = await prepare(b)
        if (
          approval.until < Date.now() ||
          approval.digest !== hash(JSON.stringify(data.view))
        )
          fail('The proposal changed or expired. Review again.')
        try {
          return await submit(data)
        } catch (e) {
          if(data.p.pendingGithub?.direct)fail('Update unconfirmed. Close this window and check GitHub in Review changes.')
          if (data.p.pendingGithub?.branch === data.view.branch)
            fail(
              e.message +
                ' GitHub may already have ' +
                data.view.branch +
                '. Inspect the branch and pull requests, then review the same proposal to retry.',
            )
          throw e
        }
      } finally {
        writing = false
      }
    }
    fail('Unknown GitHub operation.')
  }
  return {
    action,
    inventory,
    sendNext,
    scout,verifyOwner,get scoutOwner(){return !!verifiedOwner&&verifiedOwner===state.github?.account},
    revoke(key, persist) {
      if (!grants.has(key)) return persist?.()
      const p = state.projects.find((x) => x.id === key)
      if (p)
        p.delivery = {
          state: 'local',
          reason: 'Automatic sending to GitHub was canceled. Check the changes before sending a new draft.',
        }
      // The synchronous save may fail. Keep the existing grant until the
      // changed project is durable. saveRequest restores its previous row.
      persist?.()
      grants.delete(key)
    },
    get submitting() {
      return writing
    },
    get writing() {
      return !!writing
    },
  }
}

// A project adapter for an existing service. Repository data cannot provide
// destinations, installation commands, executable names or SSH options.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
const gameRepo = r => r?.id === 990000000000003 &&
  r.name === 'fd-example/demo-game' && r.branch === 'main'
const gameHash = bytes => createHash('sha256').update(bytes).digest('hex')
const gameAlias = alias => alias === 'fd-demo'
import {confirmDirect,gameTools,directPolicy,checkTools,playLocal,branchSummary} from './publish.mjs'
const {checkoutTracked,buildGame,installGame}=gameTools({nameOK,sha,fileName,gameRepo,gameHash,gameAlias})
export {buildGame,installGame}
