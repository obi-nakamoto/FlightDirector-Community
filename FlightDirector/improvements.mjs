// Improvement copies are untrusted. Only an installed source baseline and
// reviewed edits to ordinary application files can enter the review queue.
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { cleanLine, sensitive } from './brief.mjs'

export const fdRepo = Object.freeze({
  id: 990000000000002,
  name: 'fd-example/FlightDirector',
})
export const appVersion = JSON.parse(
  fs.readFileSync(new URL('version.json', import.meta.url)),
).version
if (!/^\d+\.\d+\.\d+$/.test(appVersion))
  throw Error('Invalid FD application version.')
export const proposalLimit = 1000000
const files = [
  'director.mjs',
  'browser.mjs',
  'evidence.mjs',
  'acceptance.mjs',
  'supplemental.mjs',
  'preview.mjs',
  'stack.mjs',
  'python-preview.py',
  'server.mjs',
  'takeover.mjs',
  'github.mjs',
  'public/github.js',
  'public/github.css',
  'inventory.mjs',
  'brief.mjs',
  'public/takeover.js',
  'public/takeover.css',
  'takeover.test.mjs',
  'flight.mjs',
  'dispatch.mjs',
  'providers.mjs',
  'connections.mjs',
  'catalog.mjs',
  'resources.mjs',
  'learning.mjs',
  'benchmarks.mjs',
  'scout.mjs',
  'public/app.js',
  'public/roles.mjs',
  'public/paths.js',
  'public/paths.css',
  'public/terrain.js',
  'public/index.html',
  'public/style.css',
  'test.mjs',
  'improvements.mjs',
  'public/improvements.js',
]
const sha = (data) => createHash('sha256').update(data).digest('hex')
// Visible as project context, writable only through a pinned owner review.
export const ownerFiles = Object.freeze([
  'server.mjs',
  'director.mjs',
  'github.mjs',
  'improvements.mjs',
])
export const editableSource = (name) =>
  files.includes(name) && !ownerFiles.includes(name)
export function sourceCopy() {
  const read = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8')
  // Only the ordinary distribution has the literal empty policy. Never
  // return an operator module to a contributor path, including packet imports.
  const server = read('server.mjs')
  const declarations = server.split('\n').filter((s) => /^\s*const ownerReviewPolicy\b/.test(s))
  if (declarations.length !== 1 || declarations[0].trim() !== 'const ownerReviewPolicy = null')
    throw Error('Ordinary source copies are unavailable during owner review.')
  return Object.fromEntries(
    files.map((name) => [name, name === 'server.mjs' ? server : read(name)]),
  )
}
export const sourceHash = (source) => sha(JSON.stringify(source))
const fail = (msg) => {
  throw Error(msg)
}
export function proposalTitle(value) {
  const clean = cleanLine(value)
  if (
    !clean ||
    clean.length > 88 ||
    /[\r\n@#]|\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+\d/i.test(value)
  )
    fail(
      'Use a short GitHub title without links, mentions, private details or credentials.',
    )
  return clean
}
export function inspectChanges(p) {
  const before = sourceCopy()
  if (
    !p.self ||
    p.deploy ||
    p.improvement?.version !== appVersion ||
    p.improvement?.baseline !== sourceHash(before)
  )
    fail(
      'This project uses a different FD source version. Start a new improvement on the current version.',
    )
  if (
    Object.keys(p.files).length !== files.length ||
    files.some((f) => !Object.hasOwn(p.files, f))
  )
    fail(
      'Only edits to the application files in the original copy can be proposed. Review new or missing files locally.',
    )
  const changes = []
  for (const path of files) {
    const after = p.files[path]
    if (after === before[path]) continue
    if (!editableSource(path)) fail('Only an owner review can change ' + path)
    if (
      typeof after !== 'string' ||
      Buffer.byteLength(after) > 220000 ||
      Buffer.from(after).toString() !== after ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(after)
    )
      fail('Unsupported file content in ' + path)
    // Existing FD code contains privacy patterns and redaction test fixtures.
    // Exempt only byte-identical original lines, with their original counts.
    const known = new Map()
    for (const line of before[path].split('\n'))
      known.set(line, (known.get(line) || 0) + 1)
    const added = after
      .split('\n')
      .filter((line) => {
        if (!known.get(line)) return true
        known.set(line, known.get(line) - 1)
        return false
      })
      .join('\n')
    if (
      sensitive(added) ||
      /(?:\b(?:github_pat_|gh[pousr]_|sk-|AKIA|xox[baprs]-)|-----BEGIN [^\n]*PRIVATE KEY|https?:\/\/[^\s'"]+:[^\s'"]+@)/i.test(
        added,
      ) ||
      /(?:\/Users\/|\/home\/|[a-z]:\\Users\\)|["']?(?:role|by|chat|messages|memories|transcript|conversation|private_chat|agent_memory)["']?\s*:\s*["'[{]|[\w.+-]+@[\w-]+\.[\w.-]+/i.test(
        added,
      )
    )
      fail(
        'Possible private content in ' +
          path +
          '. Remove it and repeat review.',
      )
    changes.push({ path, before: before[path], after })
  }
  if (!changes.length) fail('No source changes to submit.')
  return { before, changes }
}
export function exportProposal(p) {
  const { changes } = inspectChanges(p)
  return {
    format: 'flight-director-proposal/1',
    version: appVersion,
    baseline: p.improvement.baseline,
    title: proposalTitle(p.improvement.title),
    changes: changes.map(({ path, after }) => ({ path, content: after })),
  }
}
export function importProposal(packet) {
  const original = sourceCopy(),
    baseline = sourceHash(original)
  if (
    packet?.format !== 'flight-director-proposal/1' ||
    packet.version !== appVersion ||
    packet.baseline !== baseline ||
    !Array.isArray(packet.changes) ||
    packet.changes.length > files.length
  )
    fail('Choose an FD proposal for this exact application version.')
  const title = proposalTitle(packet.title)
  const candidate = { ...original },
    seen = new Set()
  for (const item of packet.changes) {
    if (!item || !editableSource(item.path) || seen.has(item.path))
      fail('Invalid or repeated proposal path.')
    seen.add(item.path)
    candidate[item.path] = item.content
  }
  if (JSON.stringify(candidate).length > proposalLimit)
    fail('Proposal exceeds the source copy limit.')
  inspectChanges({
    self: true,
    files: candidate,
    improvement: { baseline, version: appVersion },
  })
  return { title, files: candidate }
}

// This is a report from the contributor, never proof of acceptance here.
// Match the FD receipt and repository-controlled metadata, never just a title.
export function reviewReceipt(version, cycle) {
  return (
    'Flight Director ' +
    version +
    ' · local cycle ' +
    cycle +
    ' completed independent review and lead sign-off. Review the proposed source and run the regression suite before merging. No deployment or update was requested.'
  )
}

async function reportedProposal(row, api) {
  if (!row.pull_request || !row.title?.startsWith('[FD improvement] ')) return
  const m = /^Flight Director (\d+\.\d+\.\d+) · local cycle ([1-9]\d*) /.exec(
    row.body,
  )
  if (!m || row.body !== reviewReceipt(m[1], m[2])) return
  const pr = await api('/repos/' + fdRepo.name + '/pulls/' + row.number)
  if (
    pr.number === row.number &&
    pr.state === 'open' &&
    pr.draft === true &&
    pr.title === row.title &&
    pr.body === row.body &&
    pr.base?.repo?.id === fdRepo.id &&
    pr.head?.repo?.id === fdRepo.id &&
    ['main', 'fd-source-v' + m[1]].includes(pr.base.ref) &&
    /^fd\/[\da-f]{16}-[\da-f]{12}$/.test(pr.head.ref) &&
    /^[\da-f]{40}$/.test(pr.head.sha)
  )
    return { version: m[1], commit: pr.head.sha }
}

// Watch private GitHub issues and PRs by shared, monotonically increasing number.
// Do not store bodies, URLs or comments, or send repository events to a model.
export function reviewScout(engine, save, api, authorized) {
  const s = engine.s
  let polling = false
  async function poll() {
    const scout = s.reviewScout
    if (!scout?.enabled || polling || scout.account!==990000000000001 || s.github?.account?.id!==scout.account) return
    polling = true
    const current = () => s.reviewScout === scout && scout.enabled
    try {
      await authorized(scout.account)
      if (!current()) return
      const newItems = new Map()
      let highest = scout.highest || 0
      for (let page = 1; page <= 10; page++) {
        const rows = await api(
          '/repos/' +
            fdRepo.name +
            '/issues?state=all&sort=created&direction=desc&per_page=100&page=' +
            page,
        )
        if (!current()) return
        if (!Array.isArray(rows))
          fail('Could not read the private review queue.')
        let reached = false
        for (const row of rows) {
          if (!Number.isSafeInteger(row.number) || row.number <= 0)
            fail('Invalid GitHub item.')
          highest = Math.max(highest, row.number)
          if (row.number <= scout.highest) {
            reached = true
            // One upgrade scan includes proposals that 1.0.8 saw as generic PRs.
            if (
              scout.classified ||
              !row.pull_request ||
              !row.title?.startsWith('[FD improvement] ')
            )
              continue
          }
          if (row.state !== 'open') continue
          const report = await reportedProposal(row, api)
          if (!current()) return
          if (row.number <= scout.highest && !report) continue
          const title =
            cleanLine(row.title)?.slice(0, 120) || 'Open in GitHub to review'
          newItems.set(row.number, {
            number: row.number,
            report,
            kind: row.pull_request ? 'pull' : 'issues',
            title,
            author: /^[\w-]{1,60}$/.test(row.user?.login || '')
              ? row.user.login
              : 'GitHub',
          })
        }
        if (rows.length < 100 || reached || scout.highest == null) break
        if (page === 10)
          fail('Large backlog. Review the private queue directly on GitHub.')
      }
      if (!current()) return
      const fresh = [...newItems.values()].sort((a, b) => b.number - a.number)
      // On first opt-in show existing open work together, without an alert storm.
      if (scout.highest == null && fresh.length)
        engine.log(
          'GitHub Scout connected',
          fresh.length + ' open items found. See Scouts for the review queue.',
          '',
          true,
        )
      for (const item of fresh.slice(0, 50).reverse()) {
        if (
          item.report &&
          !s.chat.some((m) => m.review?.number === item.number)
        ) {
          const review = { number: item.number, kind: 'pull' }
          const message =
            'I received proposal #' +
            item.number +
            '. The submitting team reports that its reviewer and project lead both passed it. We still need to check the changes and run our own tests. Nothing has been merged or released by this Scout.'
          s.chat.push({ by: 'chief', message, review, time: Date.now() })
        }
        if (scout.highest == null || item.number <= scout.highest) continue
        if (
          !item.report &&
          scout.account === 990000000000001 &&
          s.maintainer?.allPRs &&
          !s.chat.some((m) => m.review?.number === item.number)
        ) {
          s.chat.push({
            by: 'chief',
            message:
              'GitHub Scout found a new ' +
              (item.kind === 'pull' ? 'pull request' : 'issue') +
              ' #' +
              item.number +
              '. Open it on GitHub to review.',
            review: { number: item.number, kind: item.kind },
            time: Date.now(),
          })
        }
        engine.log(
          item.report
            ? 'Proposal #' + item.number + ' ready for your review'
            : 'New GitHub ' +
                (item.kind === 'pull' ? 'pull request' : 'issue') +
                ' #' +
                item.number,
          '@' + item.author + ' · ' + item.title,
          '',
          true,
        )
        s.activity[0].review = { number: item.number, kind: item.kind }
      }
      if (fresh.length > 50 && scout.highest != null)
        engine.log(
          'GitHub Scout',
          fresh.length + ' new items. See the full list on GitHub.',
          '',
          true,
        )
      scout.items = [
        ...fresh,
        ...(scout.items || []).filter((x) => !newItems.has(x.number)),
      ].slice(0, 20)
      scout.classified = true
      scout.highest = highest
      scout.checked = Date.now()
      scout.error = ''
    } catch (err) {
      if (current()) {
        if (!scout.error)
          engine.log(
            'GitHub Scout paused',
            'Check GitHub access under Scouts. FD will retry.',
            '',
            true,
          )
        if (!scout.error) s.activity[0].scout = 'github-error'
        scout.error = err.message.slice(0, 240)
      }
    } finally {
      polling = false
      if (current()) save()
    }
  }
  return {
    poll,
    get polling() {
      return polling
    },
  }
}
