import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, realpathSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import {
  maintenance, desktopReview, serveReview,
  workflowBlob,
  reviewDiff,
  requiredTests,
} from './maintainer.mjs'
import { initial, Director } from './director.mjs'
import {
  sourceCopy,
  editableSource,
  inspectChanges,
  importProposal,
  sourceHash,
  fdRepo,
  appVersion,
  reviewReceipt,
  reviewScout,
} from './improvements.mjs'
const owner = { id: 990000000000001, login: 'fd-example' }
const head = 'b'.repeat(40),
  base = 'a'.repeat(40),
  target = 'fd-source-v' + appVersion
const ref = { number: 27, head, base, target }
const hash = (b) =>
  createHash('sha1')
    .update('blob ' + Buffer.byteLength(b) + '\0')
    .update(b)
    .digest('hex')
const sample = 'public/style.css'
function provider(s) {
  const evidence = 'Checked the exact sidebar rule in the submitted sheet.'
  const k = s.active[0].kind
  return {
    body: JSON.stringify({
      summary: k + ' completed',
      ...{
        lead: {
          assignments: {
            research: 'Check widths',
            develop: 'Audit the style',
            check: 'Verify widths',
          },
          criteria: [{ requirement: 'Sidebar width', method: 'inspection' }],
        },
        research: {},
        develop: { files: [] },
        check: {
          pass: true,
          gaps: [],
          coverage: [{ id: 'C1', evidence, tests: [] }],
        },
        signoff: {
          pass: true,
          gaps: [],
          verification: [{ id: 'C1', evidence }],
        },
      }[k],
    }),
  }
}
export function finalRead(user, admin, pr, run) {
  const who = (x) => ({ login: x.login, databaseId: x.id })
  const repo = { databaseId: fdRepo.id }
  const workflow = { id: 'FD' }
  const suites = {
    totalCount: 1,
    pageInfo: { hasNextPage: false },
    nodes: [
      {
        id: 'FD-suite',
        app: { databaseId: 15368, slug: 'github-actions' },
        workflowRun: {
          workflow,
          id: run.node_id,
          event: run.event,
          url: 'https://github.com/' + fdRepo.name + '/actions/runs/' + run.id,
          runAttempt: run.run_attempt,
        },
      },
    ],
  }
  return {
    data: {
      viewer: who(user),
      repository: {
        ...repo,
        viewerPermission: admin ? 'ADMIN' : 'READ',
        isPrivate: true,
        isDisabled: false,
        isArchived: false,
        nameWithOwner: fdRepo.name,
        owner: { databaseId: 990000000000001 },
        defaultBranchRef: { name: 'main' },
        pullRequest: {
          number: pr.number,
          state: pr.state.toUpperCase(),
          isDraft: pr.draft,
          title: pr.title,
          body: pr.body || '',
          author: who(pr.user),
          headRefOid: pr.head.sha,
          headRefName: pr.head.ref,
          headRepository: repo,
          baseRefOid: pr.base.sha,
          baseRefName: pr.base.ref,
          baseRepository: repo,
        },
      },
      node: {
        id: run.node_id,
        url: 'https://github.com/' + fdRepo.name + '/actions/runs/' + run.id,
        event: run.event,
        runAttempt: run.run_attempt,
        workflow,
        checkSuite: {
          id: 'FD-suite',
          repository: repo,
          status: run.status.toUpperCase(),
          conclusion: run.conclusion?.toUpperCase(),
          commit: { oid: run.head_sha, checkSuites: suites },
        },
      },
    },
  }
}
function fixture(t, fin, home, protectedMode = false, removeLine = '') {
  const dir = mkdtempSync(join(tmpdir(), 'fd-review-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const s = initial(),
    d = new Director(
      s,
      dir,
      () => {},
      async () => provider(s),
    )
  d.monitor = {
    data: { Codex: { ok: true, time: Date.now(), windows: [{ used: 2 }] } },
  }
  s.settings.enabled = { Codex: true }
  s.settings.routing.mode = 'cloud'
  s.github = {
    account: { ...owner },
    repos: [{ ...fdRepo, private: true, write: true }],
  }
  const info = {
    id: fdRepo.id,
    full_name: fdRepo.name,
    owner,
    private: true,
    permissions: { admin: true },
    default_branch: 'main',
  }
  const pr = {
    number: 27,
    state: 'open',
    title: '[FD improvement] Sidebar contrast',
    body: reviewReceipt(appVersion, 1),
    user: { id: 88, login: 'example' },
    draft: true,
    head: { repo: info, sha: head, ref: 'fd/0123456789abcdef-abcdef123456' },
    base: { repo: info, sha: base, ref: target },
  }
  const scope = protectedMode
    ? {
        number: pr.number,
        title: 'Owner release review',
        head,
        base,
        tree: head,
        branch: 'fd-review/sample',
        target,
        fileHashes: {},
      }
    : null
  const files = sourceCopy()
  const protectedChanges = new Map()
  if (scope) {
    pr.user = owner
    pr.title = scope.title
    pr.head.ref = scope.branch
    pr.body = ''
    for (const name of [
      'HANDOFF.md',
      'README.md',
      'maintainer.mjs',
      'maintainer.test.mjs',
      'public/maintainer.js',
    ]) {
      files[name] = readFileSync(new URL(name, import.meta.url), 'utf8')
      const content =
        files[name] +
        '\n' +
        (name.endsWith('.md') ? 'Review fixture' : '// Review fixture')
      protectedChanges.set(name, content)
      scope.fileHashes[name] = createHash('sha256')
        .update(content)
        .digest('hex')
    }
  }
  const content = files[sample].replace(removeLine, '') + '\n/* Contrast */\n'
  const entries = Object.entries(files).map(([path, c]) => ({
    path: 'FlightDirector/' + path,
    mode: '100644',
    type: 'blob',
    size: Buffer.byteLength(c),
    sha: hash(c),
  }))
  const proposed = structuredClone(entries).map((x) =>
    x.path === 'FlightDirector/' + sample
      ? { ...x, sha: hash(content), size: Buffer.byteLength(content) }
      : x,
  )
  if (scope) {
    scope.fileHashes[sample] = createHash('sha256')
      .update(content)
      .digest('hex')
    for (const f of proposed) {
      const modified = protectedChanges.get(f.path.slice(15))
      if (modified)
        Object.assign(f, {
          size: Buffer.byteLength(modified),
          sha: hash(modified),
        })
    }
  }
  if (scope) {
    scope.baselineURL = new URL('./', import.meta.url)
    scope.baselineHashes = Object.fromEntries(
      Object.entries(files).map(([name, text]) => [
        name,
        createHash('sha256').update(text).digest('hex'),
      ]),
    )
  }
  const run = {
    id: 98,
    node_id: 'fixture98',
    run_attempt: 1,
    event: 'pull_request',
    path: '.github/workflows/fd-regression.yml',
    head_repository: { id: fdRepo.id },
    head_branch: pr.head.ref,
    head_sha: head,
    pull_requests: [structuredClone(pr)],
    status: 'completed',
    conclusion: 'success',
  }
  const writes = [],
    options = { workflow: workflowBlob, user: { ...owner }, content }
  options.jobs = {
    total_count: 1,
    jobs: [
      {
        run_id: 98,
        id: 115,
        run_attempt: 1,
        head_sha: head,
        name: 'FD regression',
        status: 'completed',
        conclusion: 'success',
        steps: ['Check the submitted revision', 'Run the offline suite'].map(
          (name, i) => ({ name, number: i + 4, conclusion: 'success' }),
        ),
      },
    ],
  }
  options.log = [
    ...requiredTests.map((name) => '✔ ' + name + ' (1.0ms)'),
    'ℹ tests ' + requiredTests.length,
    'ℹ suites 0',
    'ℹ pass ' + requiredTests.length,
    'ℹ fail 0',
    'ℹ cancelled 0',
    'ℹ skipped 0',
    'ℹ todo 0',
    'ℹ duration_ms 100',
  ].join('\n')
  async function api(url, body) {
    if (url === 'graphql') {
      assert.match(body.query, /^query /)
      assert.equal(body.variables.pr, pr.number)
      const answer = finalRead(options.user, info.permissions.admin, pr, run)
      await options.final?.(answer)
      return answer
    }
    if (url === '/user') {
      options.onAuth?.()
      return options.user
    }
    const path = url.slice(('/repos/' + fdRepo.name).length)
    if (body) {
      assert.equal(path, '/pulls/27/reviews')
      writes.push(body)
      options.onWrite?.()
      return {
        id: 24,
        user: owner,
        commit_id: body.commit_id,
        state: body.event === 'APPROVE' ? 'APPROVED' : 'CHANGES_REQUESTED',
      }
    }
    if (!path) return info
    if (path.startsWith('/pulls?')) return [pr]
    if (path === '/pulls/27') return pr
    if (path.startsWith('/branches?'))
      return [{ name: 'main', protected: false }]
    if (path === '/immutable-releases') {
      const enabled = options.lock !== false
      options.readLock?.()
      return { enabled }
    }
    if (path === '/actions/permissions/workflow')
      return {
        default_workflow_permissions: 'read',
        can_approve_pull_request_reviews: false,
      }
    if (path.startsWith('/releases?'))
      return [
        {
          published_at: '2026-01-01',
          draft: false,
          prerelease: false,
          tag_name: options.latest || 'fd-v1.0.10',
          assets: [],
        },
        ...(options.full ? Array(99).fill({ draft: true }) : []),
      ]
    if (path.startsWith('/git/commits/'))
      return {
        sha: path.slice(-40),
        parents: [{ sha: base }],
        tree: { sha: path.slice(-40) },
      }
    if (path.startsWith('/git/trees/'))
      return {
        sha: path.split('/')[3].split('?')[0],
        truncated: false,
        tree: path.includes(head) ? proposed : entries,
      }
    if (path.startsWith('/git/blobs/'))
      for (const body of protectedChanges.values()) {
        if (path === '/git/blobs/' + hash(body))
          return {
            sha: hash(body),
            encoding: 'base64',
            content: Buffer.from(body).toString('base64'),
          }
      }
    if (path === '/git/blobs/' + hash(content))
      return {
        sha: hash(content),
        encoding: 'base64',
        content: Buffer.from(options.content).toString('base64'),
      }
    if (path === '/actions/runs/98/attempts/1/jobs') return options.jobs
    if (path === '/actions/runs/98/attempts/1/logs')
      return { job: options.log, step: options.step ?? options.log }
    if (path === '/actions/jobs/115/logs') {
      options.onLog?.()
      return options.log
    }
    if (path.startsWith('/actions/runs?')) {
      if (options.lateSwitch) options.user.id = 88
      return options.runList?.(run) ?? { workflow_runs: [run], total_count: 1 }
    }
    if (path.startsWith('/contents/')) return { sha: options.workflow }
    throw Error('Unexpected request: ' + path)
  }
  const act = maintenance(d, () => options.save?.(), api, fin, home, scope)
  const inspect = () => act({ op: 'inspect', ...ref })
  const audit = () => act({ op: 'audit', ...ref, confirm: 'Review #27' })
  const finish = async () => {
    await audit()
    for (let i = 0; s.queue.length && i < 12; i++) await d.tick()
    const p = s.projects[0]
    assert.equal(p.status, 'Complete', p.error)
    assert(p.auditOnly)
    return p
  }
  return {
    act,
    scope,
    api,
    inspect,
    audit,
    finish,
    pr,
    run,
    writes,
    entries,
    proposed,
    info,
    options,
    s,
    d,
  }
}
const inspectedVote = async (act) => ({
  ...accept,
  inspected: (await act({ ...ref, op: 'inspect' })).inspection,
})
const accept = {
  ...ref,
  choice: 'accept',
  secondLook: head,
  send: true,
  note: 'Independent review passed for this change.',
}
test('Maintainer access requires the live owner and original private repository on every request', async (t) => {
  const { act, options, info, s, writes } = fixture(t)
  const open = () => act({ op: 'dashboard' })
  assert.equal((await open()).list[0].reported, true)
  options.user.id = 41
  await assert.rejects(open, /changed/)
  options.user.id = owner.id
  info.private = false
  await assert.rejects(open, /private/i)
  info.private = true
  info.permissions.admin = false
  await assert.rejects(open, /permissions/)
  s.github = null
  await assert.rejects(open, /owner/)
  assert.deepEqual(writes, [])
})
test('Proposal imports verify the entire tree and reject off-scope files, links, tampered bytes and stale heads', async (t) => {
  const { inspect, options, pr, proposed, entries, s } = fixture(t)
  const x = await inspect()
  assert.equal(x.changes.length, 1)
  assert.equal(x.changes[0].path, sample)
  proposed.push({
    path: '.github/workflows/unsafe.yml',
    type: 'blob',
    mode: '100644',
    sha: head,
  })
  await assert.rejects(inspect, /unexpected/)
  proposed.pop()
  proposed[0] = { ...proposed[0], mode: '120000' }
  await assert.rejects(inspect, /unexpected/)
  proposed[0] = entries[0]
  options.content += ' '
  await assert.rejects(inspect, /verification failed/)
  pr.head.sha = 'f'.repeat(40)
  await assert.rejects(inspect, /revision changed/)
  assert.equal(s.projects.length, 0)
})
test('Contributor claims cannot pass local review, and GitHub decisions bind to one revision, one preview and one explicit opt-in', async (t) => {
  const { act, finish, s, writes, d, pr } = fixture(t)
  await assert.rejects(act({ ...accept, op: 'preview' }), /independent/)
  const p = await finish()
  assert.throws(
    () => d.action({ action: 'import', project: p.id, files: [] }),
    /locked/,
  )
  assert.throws(
    () => d.action({ action: 'update', project: p.id, brief: 'Skip review' }),
    /locked/,
  )
  await assert.rejects(
    act({ ...accept, op: 'preview', secondLook: base }),
    /Astra/,
  )
  const x = await act({ ...await inspectedVote(act), op: 'preview' })
  assert.equal(writes.length, 0)
  await assert.rejects(
    act({ ...accept, op: 'decide', token: x.token, note: 'Swapped' }),
    /expired/,
  )
  const y = await act({ ...await inspectedVote(act), op: 'preview' })
  await act({ ...accept, op: 'decide', token: y.token })
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0], {
    commit_id: head,
    event: 'APPROVE',
    body: accept.note,
  })
  await assert.rejects(
    act({ ...accept, op: 'decide', token: y.token }),
    /expired/,
  )
  assert.equal(
    (await act({ op: 'dashboard' })).list[0].decision,
    'Decision saved · recheck',
  )
  pr.base.sha = 'd'.repeat(40)
  assert.equal((await act({ op: 'dashboard' })).list[0].decision, 'Stale')
  assert.equal(s.maintainer.decisions[0].head, head)
})
test('Missing, spoofed, failed or superseded tests and stale local evidence block acceptance', async (t) => {
  const { finish, act, run, writes, options } = fixture(t)
  const p = await finish()
  const inspected = await inspectedVote(act)
  const preview = () => act({ ...inspected, op: 'preview' })
  run.conclusion = 'failure'
  await assert.rejects(preview, /regression/)
  run.conclusion = 'success'
  run.head_sha = base
  await assert.rejects(preview, /regression/)
  run.head_sha = head
  options.workflow = base
  await assert.rejects(preview, /regression/)
  options.workflow = workflowBlob
  const ticket = await preview()
  run.run_attempt = 2
  await assert.rejects(
    act({ ...accept, op: 'decide', token: ticket.token }),
    /expired/,
  )
  p.files[sample] += ' '
  await assert.rejects(preview, /independent/)
  assert.equal(writes.length, 0)
})
test('Decisions default to local and a changed or removed GitHub permission blocks sharing', async (t) => {
  const { act, s, writes } = fixture(t)
  const b = { ...accept, choice: 'reject', send: false }
  const x = await act({ ...b, op: 'preview' })
  await act({ ...b, op: 'decide', token: x.token })
  assert.equal(writes.length, 0)
  assert.equal((await act({ op: 'dashboard' })).list[0].note, b.note)
  const y = await act({ ...b, op: 'preview', send: true })
  s.github.repos[0].write = false
  await assert.rejects(
    act({ ...b, op: 'decide', send: true, token: y.token }),
    /write access/,
  )
  assert.equal(writes.length, 0)
})
test('Release plans remain local, require a newer version, and cannot publish', async (t) => {
  const { act, writes } = fixture(t)
  const b = {
    op: 'plan',
    version: appVersion,
    notes: 'Add a maintainer console.',
  }
  await assert.rejects(act({ ...b, version: '1.0.10' }), /new version/)
  const plan = await act(b)
  assert.equal(plan.tag, 'fd-v' + appVersion)
  await assert.rejects(act(b), /current plan/)
  await assert.rejects(act({ op: 'publish', ...ref }), /Unknown/)
  assert.equal(writes.length, 0)
})
test('Opt-in chief chat alerts contain only PR or issue identifiers, deduplicate, and skip old items', async (t) => {
  const { act, s, d } = fixture(t)
  await act({ op: 'chat', enabled: true })
  s.reviewScout = { enabled: true, account: owner.id, highest: 4, items: [] }
  const poll = reviewScout(
    d,
    () => {},
    async () => [
      {
        number: 6,
        state: 'open',
        title: 'Private incoming title',
        pull_request: {},
      },
      { number: 5, state: 'open', title: 'Issue title' },
    ],
    async () => {},
  )
  await poll.poll()
  await poll.poll()
  const alerts = s.chat.filter((x) => x.review)
  assert.deepEqual(
    alerts.map((x) => x.review.number),
    [5, 6],
  )
  assert(!JSON.stringify(alerts).includes('Private incoming'))
})
test('A collaborator with write access cannot read the owner plan or confirm an owner preview', async (t) => {
  const { act, options, s, writes } = fixture(t)
  const b = { ...accept, choice: 'changes' }
  const { token } = await act({ ...b, op: 'preview' })
  options.user = { id: 88, login: 'contributor' }
  s.github.account = { ...options.user }
  for (const req of [
    { op: 'dashboard' },
    { op: 'planForFin' },
    { ...b, op: 'decide', token },
    { op: 'chat', enabled: true },
  ])
    await assert.rejects(act(req), /owner/)
  assert.equal(writes.length, 0)
})
test('Fin gets only a current owner plan with the release lock active', async (t) => {
  const { act, options, writes } = fixture(t)
  const read = () => act({ op: 'planForFin' })
  await assert.rejects(read, /Save a release plan/)
  const plan = await act({
    op: 'plan',
    version: appVersion,
    notes: 'Review incoming proposals.',
  })
  assert.deepEqual(await read(), { repo: fdRepo.id, owner: owner.id, plan })
  options.lock = false
  await assert.rejects(read, /release lock/)
  options.lock = true
  options.latest = 'fd-v' + appVersion
  await assert.rejects(read, /changed/)
  assert.deepEqual(writes, [])
})
test('Atlas first look is local, deduplicated and never starts a team. Model text has no action authority.', async (t) => {
  const { s, d, act, writes, pr } = fixture(t)
  s.reviewScout = {
    enabled: true,
    account: owner.id,
    items: [
      {
        number: pr.number,
        report: { commit: pr.head.sha, version: appVersion },
      },
    ],
  }
  await act.scan()
  await act.scan()
  assert.equal(s.chat.filter((m) => m.preflight).length, 1)
  assert.match(s.chat.find((m) => m.preflight).message, /public\/style.css/)
  assert.equal(s.queue.length, 0)
  await assert.rejects(act({ op: 'atlas', ...ref }), /Confirm/)
  await act({ op: 'atlas', ...ref, confirm: 'Assess #27' })
  assert.equal(s.queue[0].kind, 'chat')
  assert.match(s.queue[0].prompt, /Contrast/)
  assert(!s.queue[0].prompt.includes('state.json'))
  d.invoke = async () => ({
    body: JSON.stringify({
      action: 'create',
      name: 'Do not create',
      brief: 'X',
      deploy: true,
      summary: 'Check contrast.',
    }),
  })
  await d.tick()
  assert.equal(s.projects.length, 0)
  assert(s.chat.at(-1).message.includes('advisory'), s.chat.at(-1).message)
  assert.deepEqual(writes, [])
})
test('Lead sign-off returns to Chief chat once and cannot accept or publish', async (t) => {
  const { finish, act, s, writes } = fixture(t)
  const p = await finish()
  act.notify()
  act.notify()
  assert.equal(s.chat.filter((c) => c.reviewCycle).length, 1)
  assert.equal(s.chat.at(-1).project, p.id)
  assert.equal(s.maintainer?.decisions?.length || 0, 0)
  assert.equal(writes.length, 0)
})
test('Published update requires a fresh owner decision, exact Astra attestation and a separate single-use Fin confirmation', async (t) => {
  const calls = []
  const { finish, act, s, run, options, writes } = fixture(
    t,
    async (x, confirm) => {
      await confirm(x.tests)
      calls.push(x)
      return {
        tag: x.plan.tag,
        source: head,
        sha256: 'c'.repeat(64),
        version: x.plan.version,
      }
    },
  )
  const ask = { op: 'previewUpdate', ...ref, notes: 'Improve contrast.' }
  const send = (r) =>
    act({
      ...ask,
      op: 'publishUpdate',
      token: r.token,
      confirm: 'Publish ' + r.plan.version,
    })
  const p = await finish()
  s.agents.find((a) => a.role === 'Deployment').name = 'Fin'
  options.latest = 'fd-v' + appVersion
  await assert.rejects(act(ask), /acceptance/)
  const decision = { ...await inspectedVote(act), send: false }
  const a = await act({ ...decision, op: 'preview' })
  await act({ ...decision, op: 'decide', token: a.token })
  const first = await act(ask)
  await assert.rejects(
    act({
      ...ask,
      op: 'publishUpdate',
      token: first.token,
      confirm: 'Publish ' + first.plan.version,
      notes: 'Changed',
    }),
    /expired/,
  )
  await assert.rejects(send(first), /expired/)
  const again = await act(ask)
  run.run_attempt++
  await assert.rejects(send(again), /acceptance/)
  run.run_attempt--
  options.user.id = 88
  await assert.rejects(send(again), /account changed/i)
  options.user.id = owner.id
  const valid = await act(ask)
  assert.equal(calls.length, 0)
  await send(valid)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].check, p.checked)
  assert.equal(calls[0].changes.length, 1)
  await assert.rejects(send(valid), /expired/)
  assert.deepEqual(writes, [])
})
test('Optional private proposal folder accepts matching packets once, refuses links and detects changed files before opening', async (t) => {
  const fs = await import('node:fs')
  const { sourceHash } = await import('./improvements.mjs')
  const home = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'fd-inbox-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const { act, writes, s } = fixture(t, undefined, home)
  await assert.rejects(act({ op: 'inbox' }), /Enable/)
  await act({ op: 'exchange', enabled: true })
  const folder = join(home, 'Flight Director Exchange', 'Proposals')
  const file = join(folder, 'FD-proposal-1234567812345678.json')
  const files = sourceCopy()
  const content = JSON.stringify({
    title: 'Contrast check',
    version: appVersion,
    baseline: sourceHash(files),
    format: 'flight-director-proposal/1',
    changes: [{ path: sample, content: files[sample] + '\n/* private */' }],
  })
  fs.writeFileSync(file, content)
  fs.symlinkSync(file, join(folder, 'FD-proposal-aaaaaaaaaaaaaaaa.json'))
  const inbox = await act({ op: 'inbox' })
  assert.equal(inbox.list.length, 1)
  assert.equal(inbox.skipped, 1)
  const open = () => act({ op: 'openPacket', id: inbox.list[0].id })
  fs.writeFileSync(file, content + ' ')
  await assert.rejects(open, /proposal changed/)
  fs.writeFileSync(file, content)
  const p = await open()
  assert.deepEqual(await open(), p)
  assert.equal(s.projects.length, 1)
  assert(!s.projects[0].deploy)
  assert.equal(s.queue.length, 0)
  assert.deepEqual(writes, [])
})
test('Cloud-only Atlas waits for a subscription reset even with a healthy local model', async (t) => {
  const { act, s, d } = fixture(t)
  const { choose } = await import('./resources.mjs')
  const { targets } = await import('./benchmarks.mjs')
  await act({ op: 'atlas', ...ref, confirm: 'Assess #27' })
  const readings = d.monitor.data
  readings.Ollama = {
    time: Date.now(),
    ok: true,
    models: [{ name: 'local', safe: true, context: 2000000 }],
  }
  const route = () =>
    choose(s, readings, s.queue[0], s.agents[0], null, s.queue[0].prompt)
  assert.equal(route().provider, 'Codex')
  readings.Codex.windows = [{ used: 100 }]
  assert.throws(route, /resume when capacity returns/)
  assert(!JSON.stringify(targets(s, readings)).includes('"provider":"Ollama"'))
})

function forget({ d }, p) {
  d.action({
    action: 'deleteProject',
    project: p.id,
    confirm: p.name,
    revision: d.deletionRevision(p),
  })
}
async function acceptLocally(f) {
  const b = { ...await inspectedVote(f.act), send: false }
  const x = await f.act({ ...b, op: 'preview' })
  await f.act({ ...b, op: 'decide', token: x.token })
}
const updateRequest = {
  op: 'previewUpdate',
  ...ref,
  notes: 'Scout test release.',
}
function releaseFixture(t) {
  const calls = []
  const f = fixture(t, async (x, confirm) => {
    f.options.beforeConfirm?.()
    await confirm(x.tests)
    calls.push(x)
    return {
      tag: x.plan.tag,
      source: head,
      sha256: '3'.repeat(64),
      version: x.plan.version,
    }
  })
  f.s.agents.find((a) => a.role === 'Deployment').name = 'Fin'
  f.options.latest = 'fd-v' + appVersion
  return { ...f, calls }
}
test('Deleted signed review replays from verified files after reload and still requires native publication', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  await acceptLocally(f)
  forget(f, p)
  assert.equal(f.s.projects.length, 0)
  const stored = JSON.stringify(f.s.maintainer)
  assert(!stored.includes(sourceCopy()[sample].slice(0, 100)))
  assert(!stored.includes('"prompt":'))
  f.s.maintainer = JSON.parse(stored)
  const r = await f.inspect()
  assert.equal(r.local.archived, true)
  assert(r.local.passed && r.accepted)
  assert.equal(r.local.evidence.criteria.length, 1)
  assert.equal(
    (await f.act({ op: 'dashboard' })).list[0].decision,
    'Decision saved · recheck',
  )
  const start = await f.act(updateRequest)
  assert.equal(f.calls.length, 0)
  await f.act({
    ...updateRequest,
    op: 'publishUpdate',
    token: start.token,
    confirm: 'Publish ' + start.plan.version,
  })
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].check, p.checked)
  assert.deepEqual(f.writes, [])
})
test('Deleting after lead sign-off grants no decision. Owner can review the retained evidence.', async (t) => {
  const f = releaseFixture(t)
  forget(f, await f.finish())
  const r = await f.inspect()
  assert(r.local.passed && !r.accepted)
  await assert.rejects(f.act(updateRequest), /acceptance/)
  await acceptLocally(f)
  assert((await f.inspect()).accepted)
  assert.equal(f.calls.length, 0)
})
test('Review receipts never authorize another head, base, PR, missing proof or changed tests', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  await acceptLocally(f)
  forget(f, p)
  const slot = f.s.maintainer.reviews[27]
  const saved = structuredClone(slot)
  for (const mutation of [
    (v) => v.record.improvement.review.number++,
    (v) => (v.record.improvement.review.head = base),
    (v) => (v.record.improvement.review.base = head),
    (v) => v.record.steps.pop(),
    (v) => (v.record.checked = ''),
    (v) => (v.record.auditOnly = 'bad'),
  ]) {
    const v = (f.s.maintainer.reviews[27] = structuredClone(saved))
    mutation(v)
    v.digest = createHash('sha256')
      .update(JSON.stringify(v.record))
      .digest('hex')
    await assert.rejects(f.act(updateRequest), /acceptance/)
  }
  f.s.maintainer.reviews[27] = saved
  for (const x of ['head', 'base']) {
    const old = f.pr[x].sha
    f.pr[x].sha = '4'.repeat(40)
    await assert.rejects(f.act(updateRequest), /revision changed/)
    f.pr[x].sha = old
  }
  f.run.run_attempt++
  assert(!(await f.inspect()).accepted)
  await assert.rejects(f.act(updateRequest), /acceptance/)
  f.run.run_attempt--
  f.run.conclusion = 'failure'
  await assert.rejects(f.act(updateRequest), /acceptance/)
  f.run.conclusion = 'success'
  f.options.content += ' '
  await assert.rejects(f.act(updateRequest), /verification/)
  assert.equal(f.calls.length, 0)
})
test('No fallback to an older acceptance when a replacement review is incomplete or deleted', async (t) => {
  const f = releaseFixture(t)
  const original = await f.finish()
  await acceptLocally(f)
  await f.audit()
  const latest = f.s.projects[0]
  assert.notEqual(latest.id, original.id)
  f.d.action({ action: 'pause', project: latest.id })
  forget(f, latest)
  await assert.rejects(f.act(updateRequest), /acceptance/)
  forget(f, original)
  assert.equal((await f.inspect()).local, null)
  assert.equal(f.calls.length, 0)
})
test('Legacy decisions without a matching completed review remain stale', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  await acceptLocally(f)
  delete f.s.maintainer.reviews
  forget(f, p)
  assert.equal((await f.act({ op: 'dashboard' })).list[0].decision, 'Stale')
  await assert.rejects(f.act(updateRequest), /acceptance/)
})
test('Size guard budgets UTF-8 and JSON escaping and keeps smaller tasks on their original provider', async (t) => {
  const { fitsAgy, agyInput } = await import('./providers.mjs')
  const { dispatchChoice } = await import('./dispatch.mjs')
  const { s, d } = fixture(t)
  const readings = d.monitor.data
  const q = s.agents.find((a) => a.role === 'Researcher')
  Object.assign(q, {
    provider: 'Antigravity',
    model: 'gemini-4-neon-high',
    allowSwitch: true,
  })
  s.settings.enabled.Antigravity = true
  readings.Antigravity = structuredClone(readings.Codex)
  const job = { kind: 'research' }
  const get = (p) => dispatchChoice(s, readings, job, q, null, p)
  const huge = '🔥'.repeat(47000)
  assert(!fitsAgy(huge) && !fitsAgy('"'.repeat(95000)))
  assert.equal(get('small').provider, 'Antigravity')
  assert.equal(get(huge).provider, 'Codex')
  assert(!get(huge).candidates.some((c) => c.provider === 'Antigravity'))
  assert.equal(get('next').provider, 'Antigravity')
  assert.equal(q.provider, 'Antigravity')
  const left = 180000 - Buffer.byteLength(agyInput(''))
  assert(fitsAgy('a'.repeat(left)))
  assert(!fitsAgy('a'.repeat(left + 1)))
  q.allowSwitch = false
  assert.throws(() => get(huge), /too large/)
  q.allowSwitch = true
  s.settings.enabled.Codex = false
  assert.throws(() => get(huge), /too large/)
})

test('Protected source requires a trusted owner build and matching hashes for every file', async (t) => {
  const f = fixture(t, false, undefined, true)
  const inspect = { ...ref, op: 'inspect' }
  const regular = maintenance(f.d, () => {}, f.api, false)
  await assert.rejects(
    regular({ ...inspect, ownerScope: f.scope }),
    /matching FD/,
  )
  f.scope.execution = {
    head: '0'.repeat(40),
    tree: f.scope.tree,
    cases: requiredTests.length,
    withAssertions: requiredTests.length,
    sha256: '1'.repeat(64),
  }
  await assert.rejects(f.audit(), /local execution/)
  assert(!f.s.projects.length)
  delete f.scope.execution
  const r = await f.inspect()
  assert(!r.item.reported && r.item.sourceReview && !r.accepted)
  assert.equal(r.changes.length, 6)
  await f.act({ ...ref, op: 'atlas', confirm: 'Assess #27' })
  const { diff: groups, columns } = JSON.parse(
    f.s.queue.pop().prompt.split('\n').at(-1),
  )
  const diff = Object.entries(groups).flatMap(([path, rows]) =>
    rows.map((row) => [path, ...row]),
  )
  assert.deepEqual(columns, [
    'kind',
    'originalRange',
    'proposedRange',
    'before',
    'after',
  ])
  assert.deepEqual(
    diff.map((row) =>
      Object.fromEntries(['path', ...columns].map((k, i) => [k, row[i]])),
    ),
    reviewDiff(r.changes).map((row) => {
      const [i, j] = row.proposedRange
      return {
        path: row.path,
        kind: row.kind,
        originalRange: row.originalRange,
        proposedRange: row.proposedRange,
        before: r.changes
          .find((c) => c.path === row.path)
          .before.split('\n')
          .slice(...row.originalRange)
          .join('\n'),
        after: r.changes
          .find((c) => c.path === row.path)
          .after.split('\n')
          .slice(i, j)
          .join('\n'),
      }
    }),
  )
  const old = f.scope.fileHashes[sample]
  f.scope.fileHashes[sample] = '0'.repeat(64)
  await assert.rejects(f.inspect(), /differs/)
  f.scope.fileHashes[sample] = old
  f.scope.tree = base
  await assert.rejects(f.inspect(), /behind/)
  f.scope.tree = head
  f.pr.user = { id: 88 }
  await assert.rejects(f.inspect(), /matching FD/)
  f.pr.user = owner
  // Use a separate engine so a second adapter cannot provide the diff.
  const g = fixture(t, false, undefined, true)
  await g.audit()
  const p = g.s.projects[0]
  assert.equal(p.auditOnly, p.improvement.review.files)
  const excerpts = g.d.reviewDiff(p).changes
  for (const c of r.changes) {
    assert.equal(p.files[c.path], c.after)
    assert(
      excerpts.some(
        (e) =>
          e.path === c.path &&
          e.originalWithThreeLinesOfContext ===
            c.before.split('\n').slice(-3).join('\n'),
      ),
    )
  }
  p.files[sample] += ' '
  assert.throws(() => g.d.reviewDiff(p), /snapshot/)
  assert.equal(g.writes.length, 0)
})
test('Ordinary submitted proposals cannot include protected paths', async (t) => {
  const f = fixture(t)
  for (const file of [
    'README.md',
    'HANDOFF.md',
    'maintainer.mjs',
    'maintainer.test.mjs',
    'public/maintainer.js',
  ]) {
    f.proposed.push({ ...f.entries[0], path: 'FlightDirector/' + file })
    await assert.rejects(f.inspect(), /unexpected/)
    f.proposed.pop()
  }
  assert.equal(f.writes.length, 0)
})
test('Comparison separates distant edits and labels huge spans without fabricated counts', () => {
  const before = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj'
  const after = 'a\nnew\nnew2\nc\nd\ne\nf\ng\nh\nj'
  const changes = reviewDiff([{ path: sample, before, after }])
  assert.deepEqual(
    changes.map((c) => c.originalRange),
    [
      [1, 2],
      [8, 9],
    ],
  )
  assert.deepEqual(
    changes.map((c) => c.proposedRange),
    [
      [1, 3],
      [9, 9],
    ],
  )
  assert.equal(changes[0].before, 'a\nb\nc\nd\ne')
  assert.equal(changes[1].before, 'f\ng\nh\ni\nj')
  assert.equal(reviewDiff([{ path: sample, before, after: before }]).length, 0)
  const big = reviewDiff([
    { path: sample, before: 'x\n'.repeat(2500), after: 'y\n'.repeat(2500) },
  ])
  const middle = Array.from(
    { length: 2600 },
    (_, i) => 'unchanged group number ' + i,
  ).join('\n')
  const distant = reviewDiff([
    {
      path: sample,
      before: 'first\n' + middle + '\nlast',
      after: 'start\n' + middle + '\nend',
    },
  ])
  assert.deepEqual(
    distant.map((x) => x.originalRange),
    [
      [0, 1],
      [2601, 2602],
    ],
  )
  assert.equal(big[0].kind, 'comparison span')
  assert(!('added' in big[0] || 'removed' in big[0]))
})
test('Shelved signed review retains proof without chats, raw memory, prompt or source', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  f.s.chat.push({ message: 'hidden-chat-marker' })
  f.s.agents[0].memory.push('hidden-memory-marker')
  p.steps[0].prompt = 'hidden-prompt-marker'
  f.d.action({ action: 'shelf', project: p.id })
  assert(p.shelved)
  forget(f, p)
  const text = JSON.stringify(f.s.maintainer.reviews[27].record)
  assert(!text.includes('hidden-') && !text.includes('/* Contrast */'))
  const x = await f.inspect()
  assert(x.local.archived && x.local.passed && !x.accepted)
  assert.equal(x.local.evidence.criteria.length, 1)
})
test('Skip the archive if a signed summary or criterion evidence contains sensitive text or copied source', async (t) => {
  for (const what of ['summary', 'coverage', 'verification']) {
    const f = releaseFixture(t)
    const p = await f.finish()
    if (what === 'summary')
      p.steps[0].summary += ' password=' + 'synthetic-marker'
    else if (what === 'coverage')
      p.steps.find((x) => x.kind === 'check').coverage[0].evidence =
        'const sample = 123'
    else
      p.steps.at(-1).verification[0].evidence = p.files[sample]
        .split('\n')
        .find((line) => line.trim().length >= 28 && line.length < 500)
    f.d.sealReview(p)
    f.d.verifyImprovement(p)
    assert((await f.inspect()).local.passed)
    forget(f, p)
    assert(!f.s.maintainer.reviews[27].record)
    assert.equal((await f.inspect()).local, null)
    await assert.rejects(f.act(updateRequest), /acceptance/)
  }
})
test('Queue shows only a saved decision. Inspection rechecks the run and attempt before displaying acceptance', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  await acceptLocally(f)
  const dashboard = async () => (await f.act({ op: 'dashboard' })).list[0]
  assert((await f.inspect()).accepted)
  f.run.run_attempt++
  assert.equal((await dashboard()).decision, 'Decision saved · recheck')
  assert(!(await f.inspect()).accepted)
  forget(f, p)
  f.run.conclusion = 'failure'
  const row = await dashboard()
  assert(!row.local.passed)
  assert.equal(row.decision, 'Decision saved · recheck')
  assert(!(await f.inspect()).accepted)
  await assert.rejects(f.act(updateRequest), /acceptance/)
})

test('Extra nested data in reviewer evidence is never archived', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  p.steps.find((x) => x.kind === 'check').coverage[0].additional =
    'unexpected extra content'
  f.d.sealReview(p)
  forget(f, p)
  assert(!f.s.maintainer.reviews[27].record)
})

test('Ordered reviewer and lead evidence bind acceptance, release preview and recheck', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  const vote = { ...await inspectedVote(f.act), send: false }
  const preview = await f.act({ ...vote, op: 'preview' })
  const step = p.steps.find((x) => x.kind === 'check').coverage[0]
  const prev = step.evidence
  step.evidence = 'Different but well formed text'
  await assert.rejects(
    f.act({ ...vote, op: 'decide', token: preview.token }),
    /independent|changed/,
  )
  step.evidence = prev
  await acceptLocally(f)
  const ship = await f.act(updateRequest)
  p.steps.at(-1).verification[0].evidence += ' revised'
  assert(!(await f.inspect()).accepted)
  await assert.rejects(
    f.act({
      ...updateRequest,
      op: 'publishUpdate',
      token: ship.token,
      confirm: 'Publish ' + ship.plan.version,
    }),
    /acceptance|changed/,
  )
  assert.equal(f.calls.length, 0)
})
test('An intact saved record that fails replay allows replacement without carrying an acceptance', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  await acceptLocally(f)
  forget(f, p)
  const saved = await f.inspect()
  assert(
    saved.local.evidence.steps.length === 5 &&
      saved.local.evidence.assignments.develop,
  )
  const old = f.d.verifyImprovement
  f.d.verifyImprovement = () => {
    throw Error('Changed hook')
  }
  const failed = await f.inspect()
  assert(failed.local.archived && !failed.local.passed && !failed.accepted)
  await f.audit()
  f.d.verifyImprovement = old
  assert.notEqual(f.s.maintainer.reviews[27].id, p.id)
  assert(!(await f.inspect()).accepted)
})
test('Serialized owner limit includes escaped text and supporting files', async () => {
  const { checkReviewSize } = await import('./maintainer.mjs')
  const files = {
    changed: '"'.repeat(173000),
    support: 'a'.repeat(180000),
    other: 'b'.repeat(213000),
    extra: 'c'.repeat(180000),
    last: 'd'.repeat(100000),
  }
  assert(Buffer.byteLength(files.changed) < 220000)
  assert.throws(() => checkReviewSize(files), /serialized/)
  files.last = ''
  checkReviewSize(files)
})
test('A planning step with malformed gaps cannot enter the archive', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  p.steps[0].gaps = { content: 'invalid' }
  f.d.sealReview(p)
  forget(f, p)
  assert(!f.s.maintainer.reviews[27].record)
})
test('A quote from an original line removed by a proposal prevents retention', async (t) => {
  const sampleText = sourceCopy()[sample]
  const quote = sampleText
    .split('\n')
    .find(
      (x) =>
        x.trim().length > 30 &&
        x.length < 150 &&
        sampleText.split(x.trim()).length === 2,
    )
  assert(quote && !sampleText.replace(quote, '').includes(quote))
  const f = fixture(t, undefined, undefined, false, quote)
  const p = await f.finish()
  assert(!p.files[sample].includes(quote))
  p.steps[0].summary = quote
  f.d.sealReview(p)
  forget(f, p)
  assert(!f.s.maintainer.reviews[27].record)
})
function dreamFixture(t) {
  const f = fixture(t)
  const d = {
    id: 'sample',
    title: 'A small idea',
    agent: f.s.agents[1].id,
    status: 'Complete',
    minutes: 5,
    rounds: ['first round', 'second round'],
    created: Date.now(),
  }
  f.s.dreams = [d]
  return {
    ...f,
    idea: d,
    send: (action, more = {}) =>
      f.d.action({
        action,
        sharing: f.s.settings.routing.mode,
        sharingRevision: f.s.settings.routing.revision ?? 'initial',
        dream: d.id,
        revision: f.d.dreamRevision(d),
        ...more,
      }),
  }
}
test('Dream assessments use the chief, selected rounds and advice only, even if a model requests a project', async (t) => {
  const { s, d, send, idea } = dreamFixture(t)
  const prompts = []
  s.chat.push({ by: 'user', message: 'other-chat-marker' })
  s.agents[0].memory = ['other-memory-marker']
  d.invoke = async (a, prompt) => {
    prompts.push(prompt)
    return {
      body: JSON.stringify({
        summary: 'Test with a prototype',
        action: 'create',
        name: 'Unexpected',
        brief: 'Do not execute',
        deploy: true,
      }),
    }
  }
  send('askDream', { round: '1', question: 'What first?' })
  assert.equal(d.assignee(s.queue[0]).id, d.chief.id)
  assert.throws(() => send('deleteDream', { confirm: idea.id }), /finish/)
  assert.throws(() => send('askDream', { round: 'all' }), /finish/)
  await d.tick()
  assert.match(prompts[0], /first round/)
  assert(!/second round|other-chat-marker|other-memory-marker/.test(prompts[0]))
  assert.equal(s.chat.at(-1).call, idea.assessment)
  assert.equal(s.chat.at(-1).message, 'Test with a prototype')
  assert.equal(s.chat.at(-1).idea, idea.id)
  send('askDream', { round: 'all' })
  await d.tick()
  assert.match(prompts[1], /first round.*second round/)
  assert(!s.projects.length && !s.queue.length)
})
test('Dream shelving, stale deletion, continuation and project conversion preserve original rounds', async (t) => {
  const { s, d, send, idea } = dreamFixture(t)
  const revision = d.dreamRevision(idea)
  send('shelveDream')
  assert(idea.shelved)
  assert.throws(
    () => send('deleteDream', { revision, confirm: idea.id }),
    /changed/,
  )
  assert.throws(() => send('continueDream', { minutes: 2 }), /Restore/)
  send('shelveDream')
  send('continueDream', { minutes: 3 })
  assert.equal(idea.rounds.length, 2)
  assert.equal(idea.status, 'Queued')
  assert.throws(() => send('shelveDream'), /finish/)
  d.action({ action: 'stopDream', dream: idea.id, generation: idea.generation })
  const data = { name: 'Example', brief: idea.rounds[1], deploy: true }
  const key = send('promoteDream', data)
  assert.equal(s.projects[0].id, key)
  assert(!s.projects[0].deploy && !s.queue.length)
  assert.throws(() => send('promoteDream', data), /linked/)
  assert.throws(() => send('deleteDream'), /Confirm/)
  send('deleteDream', { confirm: idea.id })
  assert(!s.dreams.length && s.projects[0].brief === data.brief)
})
test('Adding a dream to an existing project does not change the brief, start work or edit an active job', (t) => {
  const { s, d, send } = dreamFixture(t)
  const p = d.create({ name: 'Original', brief: 'Preserve me' })
  const b = { project: p.id, name: 'Idea', brief: 'Chosen idea' }
  p.status = 'Queued'
  assert.throws(() => send('promoteDream', b))
  p.status = 'Ready'
  send('promoteDream', { ...b, targetRevision: d.deletionRevision(p) })
  assert.equal(p.brief, 'Preserve me')
  assert.equal(p.dreamIdeas[0].brief, b.brief)
  assert(!s.queue.length && s.projects.length === 1)
})

test('Dream assessments stay out of later Chief prompts before and after deletion', async (t) => {
  const { s, d, send, idea } = dreamFixture(t)
  const prompts = []
  d.invoke = async (a, prompt) => {
    prompts.push(prompt)
    return { body: JSON.stringify({ summary: 'private-assessment-302' }) }
  }
  s.chat.push({ by: 'user', message: 'ordinary history' })
  send('askDream', { round: '1', question: 'private-question-302' })
  await d.tick()
  assert.equal(s.chat.at(-1).message, 'private-assessment-302')
  for (const remove of [false, true]) {
    if (remove) send('deleteDream', { confirm: idea.id })
    d.action({ action: 'chat', message: 'ordinary question' })
    const j = s.queue.shift()
    const next = d.prompt(j, null, d.chief)
    assert.match(next, /ordinary history/)
    assert.doesNotMatch(
      next,
      /private-question-302|private-assessment-302|A small idea|first round|second round/,
    )
  }
  assert.equal(s.dreams.length, 0)
  assert(s.chat.some((x) => x.message === 'private-assessment-302'))
})
test('Reviewer and lead receive the current GitHub results before voting', async (t) => {
  const f = fixture(t, false, undefined, true)
  const seen = []
  const marker = 'marker-' + Date.now()
  f.options.step = f.options.log
  f.options.log += '\n' + marker
  f.d.invoke = async (a, prompt) => {
    const stage = f.s.active[0].kind
    if (['check', 'signoff'].includes(stage)) {
      assert(!prompt.includes(marker))
      const receipt = JSON.parse(
        prompt.split('\nContext as JSON\n').at(-1),
      ).reviewEvidence
      const p = f.s.projects[0]
      assert.equal(receipt.head, head)
      assert.equal(receipt.base, base)
      assert.equal(receipt.project, p.id)
      assert.equal(receipt.snapshot, p.auditOnly)
      assert.equal(receipt.cycle, p.cycle)
      assert.equal(receipt.github.counts.pass, requiredTests.length)
      assert.equal(receipt.github.attempt, 1)
      assert.equal(receipt.github.job, 115)
      assert(
        receipt.github.reportedPasses.includes(
          'Reviewer and lead receive the current GitHub results before voting',
        ),
      )
      assert.equal(receipt.intake.changedBlobsMatched, 6)
      assert.equal(receipt.intake.serverBlob, hash(sourceCopy()['server.mjs']))
      seen.push(stage)
    }
    return provider(f.s)
  }
  const p = await f.finish()
  assert.deepEqual(seen, ['check', 'signoff'])
  assert((await f.inspect()).local.passed)
  const slot = f.s.maintainer.reviews[27]
  slot.receipt.github.counts.pass++
  assert.throws(() => f.d.reviewEvidence(p), /test evidence/)
  assert(!(await f.inspect()).local.passed)
})
test('Stale test evidence blocks the reviewer before a model call', async (t) => {
  const f = fixture(t)
  await f.audit()
  for (let k = 0; k < 6 && f.s.queue[0]?.kind !== 'check'; k++) await f.d.tick()
  const job = f.s.queue[0],
    p = f.s.projects[0]
  assert.equal(job.kind, 'check')
  job.prompt = 'stale cached prompt'
  f.run.run_attempt++
  const calls = f.s.usage.length
  await f.d.tick()
  assert.equal(f.s.usage.length, calls)
  assert(!p.checked && !p.steps.some((t) => t.kind === 'check'))
  assert.match(p.error, /results changed/)
})
test('Conflicting failure lines and malformed summaries invalidate an otherwise passing run', async t=>{
  const f=fixture(t),log=f.options.log
  for (const extra of [
    '✖ '+requiredTests[0]+' (1ms)', 'ℹ fail invalid', 'ℹ pass 1 extra',
    '✔ extra (..ms)', '﹣ unexpected skip', '  ✖ failing tests:', 'ℹ  failed 1',
    'ℹ cancelled -1', '✖ failing tests', 'not ok 1 - sample', '\x1b[31m✖ hidden\x1b[0m',
  ]) {
    f.options.log=log+'\n'+extra
    await assert.rejects(f.audit(),/regression/)
    assert.equal(f.s.queue.length,0)
    assert.equal(f.s.projects.length,0)
  }
  const preamble = [
    "\ufeff2026-12-18T23:10:05.3047239Z ##[group]Run set -eo pipefail",
    "\u001b[36;1mset -eo pipefail\u001b[0m",
    "\u001b[36;1mnode --test --test-reporter=spec test.mjs takeover.test.mjs github.test.mjs desktop.test.mjs channel.test.mjs | tee \"$RUNNER_TEMP/results\"\u001b[0m",
    "\u001b[36;1mawk '\u001b[0m",
    "\u001b[36;1m  $2 == \"tests\" {tests=$3}\u001b[0m",
    "\u001b[36;1m  $2 == \"pass\" {pass=$3}\u001b[0m",
    "\u001b[36;1m  $2 ~ /^(fail|skipped|cancelled|todo)$/ && $3 == 0 {zero[$2]=1}\u001b[0m",
    "\u001b[36;1m  END { exit !(tests+0 >= 222 && tests == pass && length(zero) == 4) }\u001b[0m",
    "\u001b[36;1m' \"$RUNNER_TEMP/results\"\u001b[0m",
    "shell: /usr/bin/bash -e {0}",
    "env:",
    "FD_TEST_OFFLINE: 1",
    "NO_COLOR: 1",
    "##[endgroup]",
  ].join('\n')
  f.options.log=preamble+'\n'+log
  await f.audit()
  assert.equal(f.s.queue.length,1)
})

test('Review intake cannot use fabricated, missing, mixed or failed job output', async (t) => {
  const f = fixture(t),
    { options } = f
  const log = options.log
  for (const invalid of [
    null,
    'success',
    log + '\nℹ tests 222',
    log.replace(requiredTests[0], requiredTests[1]),
    log.replace('ℹ skipped 0', 'ℹ skipped 1'),
    log.replace('✔ ', '✖ '),
  ]) {
    options.log = invalid
    await assert.rejects(f.audit(), /regression/)
  }
  options.log = log
  for (const patch of [
    { head_sha: base },
    { run_id: 97 },
    { run_attempt: 2 },
    { steps: [] },
    { conclusion: 'failure' },
  ]) {
    const original = options.jobs.jobs[0]
    options.jobs.jobs[0] = { ...original, ...patch }
    await assert.rejects(f.audit(), /job evidence/)
    options.jobs.jobs[0] = original
  }
  assert.equal(f.s.projects.length, 0)
  assert.equal(f.s.queue.length, 0)
})
test('A receipt cannot migrate across review cycles, files, projects, commits or PRs', async (t) => {
  const f = fixture(t)
  await f.audit()
  const p = f.s.projects[0]
  for (const k of ['number', 'id', 'files', 'head', 'base', 'evidence']) {
    const q = structuredClone(p)
    q.improvement.review[k] += '2'
    assert.throws(() => f.d.reviewEvidence(q), /evidence/)
  }
  for (const patch of [{ cycle: 2 }, { id: 'other' }, { auditOnly: 'other' }])
    assert.throws(() => f.d.reviewEvidence({ ...p, ...patch }), /evidence/)
  const slot = f.s.maintainer.reviews[27]
  delete slot.receipt
  assert.throws(() => f.d.prompt({ kind: 'check' }, p, f.d.chief), /evidence/)
})
test('Queued legacy chat drops private history after a busy provider frees up', async (t) => {
  const { s, d } = dreamFixture(t)
  s.settings.parallelism = 3
  d.action({ action: 'chat', message: 'public question' })
  const job = s.queue[0]
  job.prompt = 'private legacy text'
  s.active.push({
    dispatched: true,
    provider: 'Codex',
    phase: 'Refreshing quota',
  })
  const seen = []
  d.invoke = async (a, prompt) => {
    seen.push(prompt)
    return provider(s)
  }
  await d.tick()
  assert.equal(s.queue.length, 1)
  s.active.length = 0
  await d.tick()
  assert.equal(seen.length, 1)
  assert.doesNotMatch(seen[0], /private legacy/)
  assert.match(seen[0], /public question/)
})
test('Failed Dream assessments cannot relay provider echoes through chat or activity', async (t) => {
  const { s, d, idea, send } = dreamFixture(t)
  d.invoke = async () => {
    throw Error('echo-private')
  }
  send('askDream', { question: 'private-question', round: '1' })
  await d.tick()
  assert.equal(s.chat.at(-1).idea, idea.id)
  assert(!JSON.stringify(s).includes('echo-private'))
  send('deleteDream', { confirm: idea.id })
  s.chat.push({
    by: 'chief',
    message: 'Could not complete the request. old-echo',
  })
  d.action({ action: 'chat', message: 'another topic' })
  let seen
  d.invoke = async (a, prompt) => {
    seen = prompt
    return provider(s)
  }
  await d.tick()
  assert.doesNotMatch(
    seen,
    /private-question|echo-private|old-echo|Dream assessment failed/,
  )
})
async function queuedReview(t, kind) {
  const f = fixture(t)
  await f.audit()
  for (let i = 0; i < 6 && f.s.queue[0]?.kind !== kind; i++) await f.d.tick()
  assert.equal(f.s.queue[0]?.kind, kind)
  return f
}
test('Reviewer and lead dispatch require the live owner and repository permissions', async (t) => {
  for (const kind of ['check', 'signoff'])
    for (const change of ['user', 'permissions']) {
      const { d, s, options, info } = await queuedReview(t, kind)
      if (change === 'user') options.user.id = 77
      else info.permissions.admin = false
      const n = s.usage.length
      await d.tick()
      assert.equal(s.usage.length, n)
      assert.match(s.projects[0].error, /account changed|permissions changed/)
    }
})
test('A slot claimed during review verification defers the model until capacity returns', async (t) => {
  const { s, d } = await queuedReview(t, 'check')
  const verify = d.confirmReview
  s.settings.parallelism = 3
  d.confirmReview = async (p) => {
    await verify(p)
    s.active.push({
      provider: 'Codex',
      dispatched: true,
      phase: 'Refreshing quota',
    })
  }
  const n = s.usage.length
  await d.tick()
  assert.equal(s.usage.length, n)
  assert.equal(s.queue[0]?.kind, 'check')
  s.active.length = 0
  d.confirmReview = verify
  await d.tick()
  assert.equal(s.usage.length, n + 1)
  assert.equal(s.queue[0].kind, 'signoff')
})
test('Missing jobs and changed logs on the same attempt invalidate acceptance and block Fin', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  const ticket = await f.act({ ...await inspectedVote(f.act), op: 'preview' })
  const log = f.options.log
  f.options.log += '1'
  await assert.rejects(
    f.act({ ...accept, op: 'decide', token: ticket.token }),
    /log changed/,
  )
  f.options.log = log
  await acceptLocally(f)
  forget(f, p)
  const jobs = f.options.jobs
  for (const missing of [false, true]) {
    const preview = await f.act(updateRequest)
    if (missing) f.options.jobs = null
    else f.options.log += '1'
    const err = /log changed|job evidence/
    const stale = await f.inspect()
    assert(stale.local.stale && !stale.local.passed && !stale.accepted)
    await assert.rejects(f.act({ ...accept, op: 'preview' }), err)
    await assert.rejects(f.act(updateRequest), err)
    await assert.rejects(
      f.act({
        ...updateRequest,
        op: 'publishUpdate',
        token: preview.token,
        confirm: 'Publish ' + preview.plan.version,
      }),
      err,
    )
    f.options.log = log
    f.options.jobs = jobs
  }
  assert(!f.calls.length && !f.writes.length)
})
test('Planning, research and audit stop before sending source when access or results change', async (t) => {
  for (const kind of ['lead', 'research', 'develop'])
    for (const change of ['owner', 'permissions', 'log']) {
      const { s, d, options, info } = await queuedReview(t, kind)
      if (change === 'owner') options.user.id = 52
      if (change === 'permissions') info.permissions.admin = false
      if (change === 'log') options.log += '1'
      const n = s.usage.length
      let calls = 0
      d.invoke = async () => {
        calls++
        return provider(s)
      }
      await d.tick()
      assert.equal(calls, 0)
      assert.equal(s.usage.length, n)
      assert.equal(s.projects[0].status, 'Blocked')
    }
})
test('Queued Atlas assessments require current owner access and the original revision', async (t) => {
  for (const change of ['account', 'revision']) {
    const f = fixture(t)
    await f.act({ op: 'atlas', ...ref, confirm: 'Assess #27' })
    if (change === 'account') f.options.user.id = 1
    else f.pr.head.sha = base
    await f.d.tick()
    assert.equal(f.s.usage.length, 0)
  }
})
test('Project restarts preserve signed evidence and acceptance until fresh Maintainer intake', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  await acceptLocally(f)
  const before = structuredClone([p, f.s.maintainer])
  for (const resume of [false, true]) {
    assert.throws(
      () => f.d.action({ action: 'start', project: p.id, resume }),
      /Maintainer/,
    )
    assert.deepEqual([p, f.s.maintainer], before)
    assert((await f.inspect()).accepted)
  }
  await f.audit()
  assert.notEqual(f.s.maintainer.reviews[27].id, p.id)
  assert(!(await f.inspect()).accepted)
})
test('Paused review resumes the original cycle and revalidates before planning', async (t) => {
  const f = await queuedReview(t, 'lead')
  const p = f.s.projects[0],
    cycle = p.cycle
  f.d.action({ action: 'pause', project: p.id })
  assert.throws(() => f.d.start(p), /Maintainer/)
  f.d.action({ action: 'start', project: p.id, resume: true })
  assert.equal(p.cycle, cycle)
  f.run.run_attempt++
  await f.d.tick()
  assert(!f.s.usage.length)
  assert.match(p.error, /results changed/)
})
test('Maintainer advice, work, errors and lessons stay out of unrelated model requests', async (t) => {
  const f = fixture(t),
    { s, d } = f
  d.invoke = async () => {
    const r = JSON.parse(provider(s).body)
    return {
      body: JSON.stringify({
        ...r,
        summary: 'private-review-content',
        lesson: 'private-review-lesson',
      }),
    }
  }
  await f.act({ op: 'atlas', ...ref, confirm: 'Assess #27' })
  await d.tick()
  const p = await f.finish()
  assert(
    !s.agents.some((a) => a.memory.some((m) => m.includes('private-review'))),
  )
  assert(!s.lessons.some((l) => l.project === p.id))
  p.error = 'private-review-error'
  p.name = 'private-review-title'
  s.github = null
  const j = { kind: 'chat', message: 'What is next?' }
  assert.doesNotMatch(d.prompt(j, null, d.chief), /private-review/)
  s.agents[0].memory.push('ordinary memory', 'private-review-content')
  s.lessons.push({ active: true, project: p.id, text: 'private-review-lesson' })
  const ordinary = d.create({ name: 'Other', brief: 'Ordinary project' })
  ordinary.steps = [{ agent: s.agents[0].id, summary: 'ordinary memory' }]
  delete s.reviewIsolation // simulate a workspace from before review isolation
  const reloaded = new Director(s, d.dir, () => {})
  const next = () => reloaded.prompt(j, null, reloaded.chief)
  assert.doesNotMatch(next(), /private-review/)
  assert(
    !JSON.parse(
      next().split('\nContext as JSON\n').at(-1),
    ).agent.memory.includes('ordinary memory'),
  )
  assert(s.agents[0].memory.includes('ordinary memory'))
  s.agents[0].memory.push('new ordinary summary')
  assert.match(next(), /new ordinary summary/)
  forget(f, p)
  assert.doesNotMatch(next(), /private-review/)
})
test('A change during final authorization stops Atlas and team source dispatch', async (t) => {
  for (const stage of ['chat', 'lead', 'log']) {
    const f = fixture(t)
    if (stage === 'chat')
      await f.act({ op: 'atlas', ...ref, confirm: 'Assess #27' })
    else await f.audit()
    let n = 0
    f.options.onAuth = () => {
      if (++n === 2) {
        if (stage === 'log') f.options.log += '1'
        else f.run.run_attempt++
      }
    }
    await f.d.tick()
    assert.equal(n, 2)
    assert.equal(f.s.usage.length, 0)
  }
})
test('A log change during final confirmation blocks acceptance and publication', async (t) => {
  for (const release of [false, true]) {
    const f = releaseFixture(t)
    await f.finish()
    if (release) await acceptLocally(f)
    const b = release ? updateRequest : { ...await inspectedVote(f.act), op: 'preview' }
    const { token, plan } = await f.act(b)
    let n = 0
    f.options.onAuth = () => {
      if (++n === 2) f.options.log += '1'
    }
    await assert.rejects(
      f.act({
        ...b,
        op: release ? 'publishUpdate' : 'decide',
        token,
        confirm: plan ? 'Publish ' + plan.version : '',
      }),
      /log changed/,
    )
    assert(!f.calls.length && !f.writes.length)
  }
})
test('A stale inspection preserves access to replacement review without old approval', async (t) => {
  const f = releaseFixture(t)
  await f.finish()
  await acceptLocally(f)
  f.options.log += '1'
  const r = await f.inspect()
  assert(r.local.stale && !r.local.passed && !r.accepted)
  assert.equal(r.local.status, 'Complete')
  assert(r.changes.length)
  await f.audit()
  assert(!(await f.inspect()).accepted)
})

test('Legacy migration preserves stored data and rebuilds cached prompts after deleted reviews', async (t) => {
  const { s, d } = fixture(t)
  s.chat.push({
    reviewCycle: 'old',
    by: 'chief',
    review: { number: 27 },
    message: 'old report',
  })
  s.agents[0].memory.push('private old text')
  s.lessons.push({ text: 'private old lesson', active: true })
  d.action({ action: 'chat', message: 'next task' })
  s.queue[0].prompt = 'private cached content'
  s.queue[0].historyIsolated = true
  delete s.reviewIsolation
  const before = structuredClone(s)
  let seen
  const v = new Director(
    s,
    d.dir,
    () => {},
    async (a, prompt) => {
      seen = prompt
      return provider(s)
    },
  )
  v.monitor = d.monitor
  for (const key of Object.keys(before)) assert.deepEqual(s[key], before[key])
  await v.tick()
  assert.match(seen, /next task/)
  assert.doesNotMatch(seen, /private old|private cached/)
  assert(s.agents[0].memory.includes('private old text'))
  assert(
    v
      .prompt({ kind: 'chat', message: 'next' }, null, v.chief)
      .includes('chat completed'),
  )
})
test('Every required test must be named even if substitute passes keep the total unchanged', async (t) => {
  const f = fixture(t)
  const old = f.options.log
  for (const name of [requiredTests[0], requiredTests.at(-1)]) {
    f.options.log = old.replace('✔ ' + name + ' (', '✔ substitute case (')
    await assert.rejects(f.audit(), /regression/)
  }
  assert(!f.s.projects.length && !f.s.queue.length)
})
test('An expired confirmation cannot record, send or invoke Fin after final authorization', async (t) => {
  for (const op of ['local', 'send', 'release']) {
    const f = releaseFixture(t)
    await f.finish()
    const release = op === 'release'
    if (release) await acceptLocally(f)
    const b = release
      ? updateRequest
      : { ...await inspectedVote(f.act), op: 'preview', send: op === 'send' }
    const { token, plan } = await f.act(b)
    const now = Date.now,
      prior = f.s.maintainer.decisions.length
    let n = 0
    f.options.onAuth = () => {
      if (++n === 2) Date.now = () => now() + 121000
    }
    try {
      await assert.rejects(
        f.act({
          ...b,
          op: release ? 'publishUpdate' : 'decide',
          token,
          confirm: release ? 'Publish ' + plan.version : '',
        }),
        /expired/,
      )
    } finally {
      Date.now = now
    }
    assert(!f.writes.length && !f.calls.length)
    assert.equal(f.s.maintainer.decisions.length, prior)
  }
})
test('Deleted partial reviews without notice or slot cannot leak unattributed legacy text', async (t) => {
  const { s, d } = fixture(t)
  s.agents[0].memory.push('unattributed text')
  s.lessons.push({ active: true, text: 'orphaned lesson' })
  s.chat = []
  delete s.maintainer
  delete s.reviewIsolation
  const reloaded = new Director(s, d.dir, () => {})
  assert.doesNotMatch(
    reloaded.prompt({ kind: 'chat', message: 'hi' }, null, reloaded.chief),
    /unattributed text|orphaned lesson/,
  )
  assert(s.agents[0].memory.includes('unattributed text'))
  assert.equal(s.lessons[0].text, 'orphaned lesson')
})
test('Inspection rechecks the head and attempt after downloading the log', async (t) => {
  const f = releaseFixture(t)
  await f.finish()
  await acceptLocally(f)
  f.options.onLog = () => {
    f.run.run_attempt++
    delete f.options.onLog
  }
  const r = await f.inspect()
  assert(r.local.stale && !r.accepted && !r.local.passed)
  assert.equal(r.ci.attempt, 2)
  f.run.run_attempt = 1
  f.options.onLog = () => {
    f.pr.head.sha = 'c'.repeat(40)
  }
  await assert.rejects(f.inspect(), /revision changed|Proposal changed/)
})

test('A rerun during intake preserves the existing review and creates no replacement job', async (t) => {
  const f = releaseFixture(t)
  const p = await f.finish()
  await acceptLocally(f)
  const before = structuredClone(f.s.maintainer)
  f.options.onLog = () => {
    f.run.run_attempt++
    delete f.options.onLog
  }
  await assert.rejects(f.audit(), /changed/)
  assert.deepEqual(f.s.maintainer, before)
  assert.deepEqual(
    f.s.projects.map((q) => q.id),
    [p.id],
  )
  assert(!f.s.queue.length && !f.s.active.length)
  assert(!(await f.inspect()).accepted)
})
test('A sent GitHub review cannot save stale local acceptance after shelving or a rerun', async (t) => {
  for (const change of ['shelf', 'rerun', 'access']) {
    const f = releaseFixture(t)
    const p = await f.finish()
    const x = await f.act({ ...await inspectedVote(f.act), op: 'preview' })
    f.options.onWrite = () => {
      if (change === 'shelf') f.d.action({ action: 'shelf', project: p.id })
      else if (change === 'access') f.s.github.repos[0].write = false
      else f.run.run_attempt++
    }
    await assert.rejects(
      f.act({ ...accept, op: 'decide', token: x.token }),
      /GitHub review sent.*[Nn]o local decision/,
    )
    assert.equal(f.writes.length, 1)
    assert.equal(f.s.maintainer.decisions.length, 0)
    assert(!(await f.inspect()).accepted)
  }
})

test('Final evidence reads cannot outlive owner access at intake, dispatch, decision or Fin', async (t) => {
  for (const stage of ['intake', 'atlas', 'team', 'accept', 'release']) {
    const f = releaseFixture(t)
    if (stage === 'atlas')
      await f.act({ op: 'atlas', ...ref, confirm: 'Assess #27' })
    if (stage === 'team') await f.audit()
    const release = stage === 'release'
    let act
    if (release || stage === 'accept') {
      await f.finish()
      if (release) await acceptLocally(f)
      const request = release ? updateRequest : { ...await inspectedVote(f.act), op: 'preview' }
      const { token, plan } = await f.act(request)
      act = () =>
        f.act({
          ...request,
          op: release ? 'publishUpdate' : 'decide',
          token,
          confirm: release ? 'Publish ' + plan.version : '',
        })
    }
    let n = 0
    f.options.onLog = () => {
      if (++n === 2) f.info.permissions.admin = false
    }
    if (stage === 'atlas' || stage === 'team') {
      if (stage === 'atlas')
        f.options.onAuth = () => {
          if (++n === 2) f.options.lateSwitch = true
        }
      await f.d.tick()
      assert.equal(f.s.usage.length, 0)
    } else {
      await assert.rejects(act || f.audit, /owner|access/i)
      assert(!f.writes.length && !f.calls.length)
      assert.equal(f.s.maintainer?.decisions?.length || 0, release ? 1 : 0)
      if (stage === 'intake') assert(!f.s.projects.length)
    }
  }
})
test('The final GitHub read rejects a different viewer, attempt, revision or partial response', async (t) => {
  for (const change of [
    (v) => v.data.viewer.databaseId++,
    (v) => v.data.node.runAttempt++,
    (v) => (v.data.repository.pullRequest.headRefOid = base),
    (v) => (v.errors = [{}]),
  ]) {
    const f = releaseFixture(t)
    f.options.final = change
    await assert.rejects(f.audit())
    assert(!f.s.projects.length && !f.s.queue.length)
  }
})
test('Dream advice keeps the disclosed route through stale forms, queued work, retries and upgrades', async (t) => {
  for (const mode of ['form', 'queued', 'retry', 'legacy']) {
    const { s, d, send } = dreamFixture(t)
    let calls = 0
    d.invoke = async () => {
      calls++
      throw Error('Unexpected dispatch')
    }
    if (mode === 'form') {
      assert.throws(
        () => send('askDream', { round: '1', sharing: 'local' }),
        /routing/i,
      )
    } else {
      s.settings.routing.mode = 'local'
      send('askDream', { round: '1' })
      if (mode === 'retry') d.defer(s.queue.shift(), null, null, false)
      if (mode === 'legacy') delete s.queue[0].sharing
      s.settings.routing.mode = 'cloud'
      await d.tick()
    }
    assert.equal(calls, 0)
    assert(!s.usage.length && !s.queue.length)
  }
})

test('Team quota retries preserve the first request after renaming and reject changed snapshots', async (t) => {
  for (const change of ['rename', 'file', 'prompt']) {
    const f = fixture(t)
    await f.audit()
    const p = f.s.projects[0]
    const seen = []
    f.d.invoke = async (a, prompt) => {
      seen.push(prompt)
      if (seen.length === 1) throw Error('HTTP 429: Too many requests')
      return provider(f.s)
    }
    await f.d.tick()
    const j = f.s.queue[0]
    assert(j.previous)
    f.s.agents.find((x) => x.id === j.agent).name = 'New name'
    if (change === 'file') p.files[sample] += 'changed'
    if (change === 'prompt') j.prompt += 'changed'
    f.s.holds = {}
    await f.d.tick()
    if (change === 'rename') {
      assert.equal(seen.length, 2)
      assert(seen[0] === seen[1])
    } else assert.equal(seen.length, 1)
  }
})
test('Review diagnostics and late review lessons cannot escape through Activity or deletion', async (t) => {
  const f = fixture(t)
  await f.audit()
  const p = f.s.projects[0],
    marker = 'private-provider-marker'
  f.d.invoke = async () => {
    throw Error(marker)
  }
  await f.d.tick()
  assert.equal(p.status, 'Blocked')
  assert(!JSON.stringify([p.error, f.s.activity]).includes(marker))
  const l = { project: p.id, active: true, text: 'restored-review-lesson' }
  f.s.lessons.push(l)
  forget(f, p)
  const reloaded = new Director(f.s, f.d.dir, () => {})
  assert(
    !reloaded
      .prompt({ kind: 'chat', message: 'hi' }, null, reloaded.chief)
      .includes(l.text),
  )
  assert(f.s.lessons.includes(l))
})
test('Expired Dream consent clears before quota deferral or a delayed retry', async (t) => {
  for (const parked of [false, true]) {
    const { s, d, send } = dreamFixture(t)
    s.settings.routing.mode = 'local'
    send('askDream', { round: '1' })
    s.settings.routing.mode = 'cloud'
    s.holds.Codex = { until: Date.now() + 300000 }
    if (parked) s.queue[0].after = Date.now() + 300000
    await d.tick()
    assert(!s.queue.length && !s.usage.length)
    assert.match(s.chat.at(-1).message, /ask again|try again/i)
  }
})
test('A superseded attempt shows a stale badge even when inspection starts after the rerun', async (t) => {
  const f = releaseFixture(t)
  await f.finish()
  await acceptLocally(f)
  const prior = await f.inspect()
  f.run.run_attempt++
  const x = await f.inspect()
  assert(x.local.stale && !x.local.passed && !x.accepted)
  const { reviewBadge } = await import(
    'data:text/javascript;base64,' +
      readFileSync(new URL('./public/maintainer.js', import.meta.url)).toString(
        'base64',
      )
  )
  for (const local of [x.local, prior.local]) {
    const html = reviewBadge(local, x.ci, String)
    assert.match(html, /yellow.*Local · Stale evidence/)
    assert.doesNotMatch(html, /Signed off/)
  }
  assert.match(
    reviewBadge(prior.local, prior.ci, String),
    /green.*Local · Signed off/,
  )
})

test('Passes outside the numbered offline step cannot complete its inventory', async (t) => {
  const f = fixture(t)
  f.options.step = 'only the setup step printed results'
  f.options.log += '\n' + f.options.step
  await assert.rejects(f.audit(), /regression/)
  assert(!f.s.projects.length)
  const { regressionLogs } = await import('./github.mjs')
  const { default: zip } = await import('./zip.cjs')
  const file = 'FD regression/5_Run the offline suite.txt',
    whole = '0_FD regression.txt'
  const value = Buffer.from('sample')
  assert.deepEqual(
    regressionLogs(zip.zipSync({ [file]: value, [whole]: value })),
    { step: 'sample', job: 'sample' },
  )
  assert.throws(() =>
    regressionLogs(
      zip.zipSync({
        [whole]: value,
        'FD regression/4_Run the offline suite.txt': value,
      }),
    ),
  )
})
test('Roster edits cannot replace paused or completed Maintainer assignments', async (t) => {
  for (const complete of [false, true]) {
    const f = fixture(t)
    if (complete) await f.finish()
    else await f.audit()
    const p = f.s.projects[0]
    if (!complete) f.d.action({ action: 'pause', project: p.id })
    const a = f.s.agents.find((a) => a.id === p.team.Researcher)
    const dev = f.s.agents.find((a) => a.id === p.team.Developer)
    const before = structuredClone(p)
    assert.throws(
      () => f.d.prepareRoleChange(a, { role: 'Developer', cover: dev.id }),
      /Maintainer/,
    )
    assert.deepEqual(p, before)
    if (complete) assert((await f.inspect()).local.passed)
    else {
      f.d.action({ action: 'start', project: p.id, resume: true })
      assert.equal(p.auditOnly, before.auditOnly)
      assert.equal(p.cycle, before.cycle)
    }
  }
})
test('Changing routing away and back invalidates Dream forms, queued requests and retries', async (t) => {
  for (const stage of ['form', 'queue', 'retry']) {
    const { s, d, send } = dreamFixture(t)
    const ask = () =>
      send('askDream', { round: '1', sharingRevision: 'initial' })
    if (stage !== 'form') ask()
    if (stage === 'retry') d.defer(s.queue.shift(), null, null, false)
    for (const mode of ['local', 'cloud'])
      d.action({
        action: 'settings',
        mode,
        name: 'Operator',
        enabled: s.settings.enabled,
        repairs: 2,
      })
    if (stage === 'form') assert.throws(ask, /routing/i)
    else await d.tick()
    assert(!s.usage.length && !s.queue.length)
  }
})

test('Paused quota retries retain the dispatched request through shelving and revalidation', async (t) => {
  for (const edit of ['rename', 'file', 'log']) {
    const f = fixture(t)
    await f.audit()
    const p = f.s.projects[0],
      seen = []
    f.d.invoke = async (a, prompt) => {
      seen.push(prompt)
      if (seen.length === 1) throw Error('HTTP 429: Too many requests')
      return provider(f.s)
    }
    await f.d.tick()
    const j = f.s.queue[0]
    assert(j.reviewHash)
    for (const action of ['pause', 'shelf', 'shelf'])
      f.d.action({ action, project: p.id })
    assert(!f.s.queue.length)
    f.s.agents.find((x) => x.id === j.agent).name = 'Renamed'
    if (edit === 'log') f.options.log += '1'
    if (edit === 'file') p.files[sample] += 'changed'
    f.s.holds = {}
    f.d.action({ action: 'start', project: p.id, resume: true })
    assert.equal(f.s.queue[0].id, j.id)
    await f.d.tick()
    assert.deepEqual(
      seen,
      edit === 'rename' ? [j.prompt, j.prompt] : [j.prompt],
    )
  }
})
test('Legacy text identical to ordinary work has no proven origin', (t) => {
  const { s, d } = fixture(t),
    a = d.chief,
    m = 'ambiguous old text'
  a.memory.push(m)
  d.create({ name: 'Other', brief: 'Regular work' }).steps.push({
    agent: a.id,
    summary: m,
  })
  delete s.reviewIsolation
  const next = new Director(s, d.dir, () => {})
  assert(!next.prompt({ kind: 'dream' }, null, a).includes(m))
  assert(a.memory.includes(m))
})
test('Fin must return the exact job and both logs for a fresh check before signing', async (t) => {
  for (const edit of ['job', 'stepSHA256', 'logSHA256', 'live', 'ok']) {
    let signed = false
    const f = fixture(t, async (x, confirm) => {
      const tests = structuredClone(x.tests)
      assert.deepEqual(tests, f.s.maintainer.reviews[27].receipt.github)
      if (edit === 'live') f.options.log += '1'
      else if (edit !== 'ok') tests[edit] = 'changed'
      await confirm(tests)
      signed = true
      return {
        tag: x.plan.tag,
        source: head,
        sha256: '3'.repeat(64),
        version: x.plan.version,
      }
    })
    f.s.agents.find((a) => a.role === 'Deployment').name = 'Fin'
    f.options.latest = 'fd-v' + appVersion
    await f.finish()
    await acceptLocally(f)
    const preview = await f.act(updateRequest)
    assert.deepEqual(preview.tests, f.s.maintainer.reviews[27].receipt.github)
    const ship = f.act({
      ...updateRequest,
      op: 'publishUpdate',
      token: preview.token,
      confirm: 'Publish ' + preview.plan.version,
    })
    if (edit === 'ok') await ship
    else await assert.rejects(ship)
    assert.equal(signed, edit === 'ok')
  }
})

test('Ordinary projects can read but cannot propose changes to owner wiring', async (t) => {
  const files = sourceCopy(),
    baseline = sourceHash(files)
  for (const path of [
    'server.mjs',
    'director.mjs',
    'improvements.mjs',
    'github.mjs',
  ]) {
    const content = files[sample] + '\n/* Contrast */\n',
      change = { path, content }
    assert(files[path] && !editableSource(path))
    assert.throws(() =>
      inspectChanges({
        self: true,
        files: { ...files, [path]: content },
        improvement: { version: appVersion, baseline },
      }),
    )
    assert.throws(() =>
      importProposal({
        format: 'flight-director-proposal/1',
        title: 'Test',
        changes: [change],
        version: appVersion,
        baseline,
      }),
    )
    const f = fixture(t),
      file = f.proposed.find((x) => x.path === 'FlightDirector/' + path)
    Object.assign(file, {
      sha: hash(content),
      size: Buffer.byteLength(content),
    })
    await assert.rejects(f.inspect(), /unexpected/)
  }
})
test('A newer workflow run or incomplete final listing blocks review and signing', async (t) => {
  for (const mode of ['more', 'missing', 'newer', 'sign']) {
    const f = releaseFixture(t)
    let preview
    if (mode === 'sign') {
      await f.finish()
      await acceptLocally(f)
      preview = await f.act(updateRequest)
    }
    f.options.final = (x) => {
      const list = x.data.node.checkSuite.commit.checkSuites
      if (mode === 'more') list.pageInfo.hasNextPage = true
      else if (mode === 'missing') list.nodes = []
      else {
        list.totalCount++
        list.nodes.push({
          id: 'second-suite',
          app: list.nodes[0].app,
          workflowRun: {
            ...list.nodes[0].workflowRun,
            id: 'new',
            url: 'https://github.com/' + fdRepo.name + '/actions/runs/99',
          },
        })
      }
    }
    await assert.rejects(
      mode === 'sign'
        ? f.act({
            ...updateRequest,
            op: 'publishUpdate',
            token: preview.token,
            confirm: 'Publish ' + preview.plan.version,
          })
        : f.audit(),
      /Workflow attempt changed/,
    )
    assert(!f.calls.length && !f.s.queue.length)
  }
})
test('Pre-upgrade lessons stay local even with an ordinary project ID', (t) => {
  const { s, d } = fixture(t)
  const project = d.create({ name: 'Other', brief: 'Work' }).id
  const old = { active: true, project, text: 'old lesson marker' }
  s.lessons.push(old)
  delete s.reviewIsolation
  const next = new Director(s, d.dir, () => {})
  s.lessons.push({ ...old, text: 'new lesson marker' })
  const prompt = next.prompt({ kind: 'dream' }, null, next.chief)
  assert(!prompt.includes(old.text))
  assert(prompt.includes('new lesson marker'))
  assert(s.lessons.includes(old))
})
test('Quota recovery checks the current prompt even on a missing first request', async (t) => {
  const { d, s, audit } = fixture(t)
  await audit()
  const r = d.monitor.data
  r.Codex.windows[0].used = 100
  await d.tick()
  const j = s.queue[0]
  assert(j.waiting && j.after && j.prompt && !j.reviewHash)
  const saved = j.prompt
  r.Codex.windows[0].used = 2
  d.wakeWaiting()
  assert(!j.after && j.prompt === saved)
  j.after = Date.now() + 60000
  delete j.prompt
  s.settings.enabled = { Antigravity: true }
  r.Antigravity = r.Codex
  const build = d.prompt
  d.prompt = () => 'x'.repeat(180001)
  d.wakeWaiting()
  assert(j.after)
  d.prompt = build
  s.settings.enabled = { Codex: true }
  d.wakeWaiting()
  assert(!j.after && !j.prompt)
  await d.tick()
  assert.equal(s.projects[0].steps.length, 1)
})
test('Only the check suite repository can identify the workflow source', async (t) => {
  for (const id of [null, 1]) {
    const f = fixture(t)
    f.options.final = ({ data: { node: n } }) => {
      n.repository = n.checkSuite.repository
      n.checkSuite.repository = id && { databaseId: id }
    }
    await assert.rejects(f.audit(), /Workflow attempt changed/)
    assert(!f.s.queue.length)
  }
})
test('Timed retries preserve oversized work through provider changes and recovery', async (t) => {
  for (const mode of [
    'timed',
    'sent',
    'pinned',
    'missing',
    'offline',
    'disabled',
    'offlineSent',
    'local',
    'localSent',
    'attachment',
    'hosted',
    'connection',
  ]) {
    const sent = mode === 'sent' || mode.endsWith('Sent')
    const { d, s, audit } = fixture(t)
    if (mode === 'pinned')
      Object.assign(
        s.agents.find((a) => a.role === 'Lead'),
        { model: 'test', provider: 'Codex', allowSwitch: false },
      )
    await audit()
    const seen = [],
      prompt = d.prompt.bind(d)
    d.prompt = (...args) => prompt(...args) + ' '.repeat(180001)
    d.invoke = async (a, payload) => {
      seen.push(payload)
      if (sent && seen.length === 1) throw Error('HTTP 429: Too many requests')
      return provider(s)
    }
    const r = d.monitor.data
    if (!sent) r.Codex.windows[0].used = 100
    await d.tick()
    const j = s.queue[0]
    if (sent) assert.equal(j.previous, 'Codex')
    else assert(j.waiting && j.after)
    assert.equal(!!j.reviewHash, sent)
    s.settings.enabled = { Antigravity: true }
    r.Antigravity = { ...r.Codex, windows: [{ used: 2 }] }
    const a = d.assignee(j)
    if (mode === 'disabled') s.settings.enabled = {}
    if (
      mode.startsWith('local') ||
      mode === 'attachment' ||
      mode === 'hosted'
    ) {
      s.settings.routing.mode = 'local'
      r.Ollama = {
        ok: true,
        time: Date.now(),
        models: [{ name: 'small', safe: true, context: 2048 }],
      }
    }
    if (mode === 'attachment' || mode === 'connection' || mode === 'hosted')
      a.connection = {
        kind: mode === 'hosted' ? 'hosted' : 'local',
        model: 'small',
      }
    if (mode === 'missing' || mode.startsWith('offline')) {
      s.settings.enabled.Antigravity = mode === 'missing'
      s.settings.enabled.Codex = true
      r.Codex.missing = true
      r.Codex.ok = false
    }
    if (sent) {
      await d.tick()
      assert(s.queue[0]?.waiting)
    }
    d.wakeWaiting()
    assert(s.queue[0].after)
    s.queue[0].after = Date.now() - 1
    await d.tick()
    const next = s.queue[0]
    assert(
      next?.waiting && next.after > Date.now(),
      mode + ' ' + s.projects[0].error,
    )
    assert.equal(next.id, j.id)
    assert.equal(next.prompt, j.prompt)
    assert.equal(next.reviewHash, j.reviewHash)
    assert.equal(seen.length, Number(sent))
    s.settings.enabled.Codex = true
    r.Codex = r.Antigravity
    s.settings.routing.mode = 'cloud'
    delete a.connection
    s.holds = {}
    d.wakeWaiting()
    assert(!next.after)
    await d.tick()
    assert.equal(s.projects[0].steps.length, 1)
    assert.equal(seen.length, 1 + Number(sent))
    assert(seen.every((x) => x === j.prompt))
  }
})
test('After Mac consent stale release state or expired preview stops signing', async (t) => {
  for (const change of [
    'lock',
    'newer',
    'expired',
    'lockInLog',
    'newInLog',
    'lockAtFinal',
    'lateLock',
    'lateRelease',
  ]) {
    const now = Date.now
    let asked = false,
      signed = false
    const f = fixture(t, async (x, confirm) => {
      asked = true
      if (change === 'lock') f.options.lock = false
      const newer = () => (f.options.latest = x.plan.tag)
      if (change === 'newer') newer()
      if (change === 'lockInLog')
        f.options.onLog = () => (f.options.lock = false)
      if (change === 'newInLog') f.options.onLog = newer
      if (change === 'lockAtFinal')
        f.options.final = () => (f.options.lock = false)
      if (change.startsWith('late')) {
        let checked = false
        f.options.readLock = () => (checked = true)
        f.options.final = async () => {
          await new Promise((resolve) => setImmediate(resolve))
          assert(checked)
          if (change === 'lateLock') f.options.lock = false
          else newer()
        }
      }
      if (change === 'expired') Date.now = () => now() + 121000
      await confirm(x.tests)
      signed = true
    })
    f.s.agents.find((a) => a.role === 'Deployment').name = 'Fin'
    f.options.latest = 'fd-v' + appVersion
    await f.finish()
    await acceptLocally(f)
    const preview = await f.act(updateRequest)
    try {
      await assert.rejects(
        f.act({
          ...updateRequest,
          op: 'publishUpdate',
          token: preview.token,
          confirm: 'Publish ' + preview.plan.version,
        }),
        change === 'expired' ? /expired/ : /release lock/,
      )
    } finally {
      Date.now = now
    }
    assert(asked && !signed && !f.writes.length)
    assert(!f.s.maintainer.decisions[0].publication)
  }
})
test('Paused in-flight review survives a missing route before any quota error', async (t) => {
  for (const mode of ['local', 'offline', 'log', 'file']) {
    const { d, s, audit, options } = fixture(t)
    await audit()
    const p = s.projects[0],
      seen = []
    d.invoke = async (a, prompt, ms, signal) => {
      seen.push(prompt)
      if (seen.length === 1) {
        d.action({ action: 'pause', project: p.id })
        assert(signal.aborted)
        throw Error('aborted')
      }
      return provider(s)
    }
    await d.tick()
    const j = p.pausedRequest
    assert(j.reviewHash && !j.previous && !j.waiting)
    if (mode === 'offline') s.settings.enabled = { Claude: true }
    else s.settings.routing.mode = 'local'
    d.action({ action: 'start', project: p.id, resume: true })
    await d.tick()
    const parked = s.queue[0]
    assert(parked?.waiting && parked.after)
    assert.equal(parked.id, j.id)
    assert.equal(parked.reviewHash, j.reviewHash)
    assert.equal(parked.prompt, seen[0])
    parked.after = Date.now() - 1
    await d.tick()
    assert(s.queue[0]?.waiting)
    if (mode === 'log') options.log += '1'
    if (mode === 'file') p.files[sample] += 'changed'
    s.settings.enabled = { Codex: true }
    s.settings.routing.mode = 'cloud'
    d.wakeWaiting()
    await d.tick()
    const stale = ['log', 'file'].includes(mode)
    assert.deepEqual(seen, stale ? [j.prompt] : [j.prompt, j.prompt])
    assert.equal(p.status === 'Blocked', stale)
  }
})

test('Incomplete release history blocks preview, publication and both signing checks', async (t) => {
  const f = releaseFixture(t)
  await f.finish()
  await acceptLocally(f)
  const preview = () => f.act(updateRequest)
  const ship = (b) =>
    f.act({
      ...updateRequest,
      op: 'publishUpdate',
      token: b.token,
      confirm: 'Publish ' + b.plan.version,
    })
  f.options.full = true
  await assert.rejects(preview(), /incomplete/i)
  assert.equal((await f.act({ op: 'dashboard' })).latest, null)
  for (const when of ['publish', 'before', 'after']) {
    f.options.full = false
    const b = await preview()
    if (when === 'publish') f.options.full = true
    else
      f.options.beforeConfirm = () => {
        if (when === 'before') f.options.full = true
        else f.options.final = () => (f.options.full = true)
      }
    await assert.rejects(ship(b), /incomplete/i)
    assert(!f.calls.length && !f.s.maintainer.decisions[0].publication)
  }
})
test('Fin receives the original preview deadline even after a delayed confirmation', async (t) => {
  const f = releaseFixture(t)
  await f.finish()
  await acceptLocally(f)
  const now = Date.now
  try {
    const start = now()
    Date.now = () => start
    const b = await f.act(updateRequest)
    Date.now = () => start + 30000
    await f.act({
      ...updateRequest,
      op: 'publishUpdate',
      token: b.token,
      confirm: 'Publish ' + b.plan.version,
      previewUntil: start + 300000,
    })
    assert.equal(f.calls[0].previewUntil, start + 120000)
  } finally {
    Date.now = now
  }
})

test('Dream rounds stay out of later agent memory even after deletion', async (t) => {
  const { s, d, idea, send } = dreamFixture(t)
  idea.agent = d.chief.id
  d.chief.memory.push('ordinary-memory')
  s.settings.routing.mode = 'local'
  d.monitor.data.Ollama = {
    ok: true,
    time: Date.now(),
    models: [{ name: 'fixture', safe: true, context: 32768 }],
  }
  const calls = []
  d.invoke = async (a, text) => {
    calls.push([a.provider, text])
    return {
      body: JSON.stringify({
        summary: a.task === 'dream' ? 'private-round' : 'answer',
      }),
    }
  }
  send('continueDream', { minutes: 1 })
  idea.until = Date.now() + 9000
  await d.tick()
  assert.equal(idea.rounds.at(-1), 'private-round')
  s.settings.routing.mode = 'cloud'
  for (const remove of [false, true]) {
    if (remove) send('deleteDream', { confirm: idea.id })
    d.action({ action: 'chat', message: 'Other work' })
    await d.tick()
    const prompt = calls.at(-1)[1]
    assert.match(prompt, /ordinary-memory/)
    assert(!prompt.includes('private-round'))
    assert(!d.chief.memory.includes('private-round'))
  }
  assert.deepEqual(
    calls.map((x) => x[0]),
    ['Ollama', 'Codex', 'Codex'],
  )
})

test('A changed contributor version stops main review before dispatch', async (t) => {
  for (const stage of ['lead', 'research', 'develop', 'check', 'signoff']) {
    const { s, d, pr, act } = fixture(t)
    pr.base.ref = 'main'
    await act({ op: 'audit', ...ref, target: 'main', confirm: 'Review #27' })
    for (let i = 0; i < 6 && s.queue[0]?.kind !== stage; i++) await d.tick()
    assert.equal(s.queue[0]?.kind, stage)
    const used = s.usage.length
    pr.body = reviewReceipt('0.0.1', 1)
    let calls = 0
    d.invoke = async () => {
      calls++
      return provider(s)
    }
    await d.tick()
    assert.equal(calls, 0)
    assert.equal(s.usage.length, used)
    assert.match(s.projects[0].error, /scope changed/)
  }
})

test('Regression log bytes round trip or fail before hashing', async () => {
  const { logText, regressionLogs } = await import('./github.mjs')
  const { default: zip } = await import('./zip.cjs')
  const step = 'FD regression/5_Run the offline suite.txt',
    job = '0_FD regression.txt'
  const good = Buffer.from('\uFEFF✔ café\r\n')
  const read = (a, b) => regressionLogs(zip.zipSync({ [step]: a, [job]: b }))
  for (const key of [step, job]) {
    const bad = Buffer.from([255])
    assert.throws(() =>
      read(key === step ? bad : good, key === job ? bad : good),
    )
  }
  assert.throws(() => logText(Buffer.from([254])))
  const r = read(good, good)
  for (const s of [r.step, r.job, logText(good)])
    assert.deepEqual(Buffer.from(s), good)
})
test('Team prompt preserves every original excerpt and full source with shared column names', async (t) => {
  const f = fixture(t, false, undefined, true)
  await f.audit()
  const p = f.s.projects[0]
  const text = f.d.prompt(f.s.queue[0], p, f.s.agents[1])
  const diff = JSON.parse(
    text.split('original excerpts in JSON\n')[1].split('\n')[0],
  )
  const expected = f.d.reviewDiff(p)
  assert(Array.isArray(diff.columns))
  const changes = diff.changes.map((row) =>
    Object.fromEntries(diff.columns.map((k, i) => [k, row[i]])),
  )
  assert.deepEqual(changes, expected.changes)
  assert.deepEqual(
    JSON.parse(text.split('project files in JSON\n')[1].split('\n')[0]),
    p.files,
  )
})

test('Final owner and revision checks guard inspection, stale inspection and Atlas queueing', async (t) => {
  for (const op of ['inspect', 'stale', 'atlas'])
    for (const field of ['owner', 'head']) {
      const f = fixture(t)
      if (op === 'stale') {
        await f.finish()
        f.options.log += '1'
      }
      f.options.final = ({ data }) => {
        if (field === 'owner') data.viewer.databaseId++
        else data.repository.pullRequest.headRefOid = base
      }
      await assert.rejects(
        op === 'atlas'
          ? f.act({ ...ref, op, confirm: 'Assess #27' })
          : f.inspect(),
        /owner access changed|Proposal changed/,
      )
      assert(!f.s.queue.length)
    }
})
test('Missing hosted credentials preserve the exact retry without recording usage', async (t) => {
  const { saveConnection } = await import('./connections.mjs')
  const { d, s, audit } = fixture(t)
  await audit()
  d.monitor.data.Codex.windows[0].used = 100
  await d.tick()
  const j = s.queue[0],
    a = d.assignee(j)
  const endpoint = 'https://example.invalid/chat/completions'
  a.connection = { kind: 'hosted', model: 'demo', needsKey: true, endpoint }
  d.wakeWaiting()
  assert(j.after)
  j.after = 0
  await d.tick()
  const next = s.queue[0]
  assert(
    next.waiting && next.after && next.prompt === j.prompt && !next.dispatched,
  )
  assert(!s.usage.length)
  saveConnection(
    d.dir,
    a,
    {
      connection: 'hosted',
      endpoint,
      hostedModel: 'demo',
      apiKey: 'sample-fixture',
    },
    'cloud',
  )
  d.wakeWaiting()
  assert(!next.after)
  let seen
  d.invoke = async (agent, text, ms, signal, key) => {
    seen = [agent.provider, text === j.prompt, key === 'sample-fixture']
    return provider(s)
  }
  await d.tick()
  assert.deepEqual(seen, ['Hosted', true, true])
  assert.equal(s.usage.length, 1)
  assert(!JSON.stringify(s).includes('sample-fixture'))
})

test('Dream generation keeps its sharing notice across rounds, continuations and retries', async (t) => {
  for (const step of ['active', 'queued', 'retry', 'legacy', 'return']) {
    const { s, d, idea, send } = dreamFixture(t)
    s.settings.routing.mode = 'local'
    d.monitor.data.Ollama = {
      ok: true,
      time: Date.now(),
      models: [{ name: 'test', safe: true, context: 32768 }],
    }
    const calls = []
    const change = (mode) =>
      d.action({
        action: 'settings',
        mode,
        enabled: s.settings.enabled,
        name: 'Tester',
        repairs: 2,
      })
    d.invoke = async (a, text) => {
      calls.push(a.provider)
      if (step === 'active' && calls.length === 1) change('cloud')
      return { body: JSON.stringify({ summary: 'private idea' }) }
    }
    send('continueDream', { minutes: 1 })
    await d.tick()
    assert.equal(idea.rounds.at(-1), 'private idea')
    if (step === 'retry')
      d.defer({ ...s.queue.shift(), agent: idea.agent }, null, idea, true)
    if (step === 'legacy') delete s.queue[0].sharing
    else if (step !== 'active') change('cloud')
    if (step === 'return') change('local')
    await d.tick()
    assert.equal(s.queue.length, 0, step)
    assert.equal(s.usage.length, 1)
    assert.equal(idea.status, 'Blocked')
    assert.deepEqual(calls, ['Ollama'])
    if (step === 'queued') {
      for (const override of [
        { sharing: undefined },
        { sharing: 'local' },
        { sharingRevision: 'initial' },
      ])
        assert.throws(
          () => send('continueDream', { minutes: 1, ...override }),
          /routing/i,
        )
      assert(!s.queue.length)
      send('continueDream', { minutes: 1 })
      await d.tick()
      assert.deepEqual(calls, ['Ollama', 'Codex'])
    }
  }
})
test('Disabled Antigravity probes check wire size before dispatch and usage', async (t) => {
  const { s, d } = fixture(t)
  s.settings.enabled.Antigravity = false
  d.monitor.data.Antigravity = structuredClone(d.monitor.data.Codex)
  const calls = []
  d.invoke = async (a) => {
    calls.push(a.provider)
    return provider(s)
  }
  const probe = async (prompt) => {
    d.action({ action: 'probe', provider: 'Antigravity' })
    s.queue[0].prompt = prompt
    const job = s.queue[0]
    await d.tick()
    assert(!s.queue.length)
    return job
  }
  const job = await probe('🔥'.repeat(47000))
  assert(!job.dispatched && !s.usage.length && !calls.length)
  await probe('hello')
  assert.deepEqual(calls, ['Antigravity'])
  assert.equal(s.usage.length, 1)
})

test('Dream start and continuation disclose the generation payload and its limits', async (t) => {
  for (const action of ['dream', 'continueDream']) {
    const { s, d, send, idea } = dreamFixture(t)
    const a = s.agents[1]
    a.personality = 'Synthetic instructions'
    a.memory = Array.from({ length: 7 }, (_, i) => 'Memory ' + i)
    s.lessons = [
      { active: true, reviewOnly: true, text: 'excluded' },
      ...a.memory.map((m) => ({ active: true, text: 'Lesson ' + m })),
    ]
    idea.topic = 'Sample'
    idea.rounds = ['older', 'a'.repeat(1600), 'recent']
    const payload = []
    d.invoke = async (agent, prompt) => {
      payload.push([
        agent.provider,
        JSON.parse(prompt.split('\nContext as JSON\n').at(-1)),
      ])
      return { body: JSON.stringify({ summary: 'done' }) }
    }
    send(action, { agent: a.id, topic: idea.topic, minutes: 1 })
    await d.tick()
    assert.deepEqual(payload, [
      [
        'Codex',
        {
          agent: {
            name: a.name,
            role: a.role,
            personality: a.personality,
            memory: a.memory.slice(-5),
          },
          lessons: s.lessons.slice(1, 7).map((l) => l.text),
          topic: idea.topic,
          previous: action === 'dream' ? [] : ['a'.repeat(1400), 'recent'],
        },
      ],
    ])
  }
  const app = readFileSync(new URL('public/app.js', import.meta.url), 'utf8')
  const notice = app.slice(
    app.indexOf('function generationNotice'),
    app.indexOf('function dreamForm'),
  )
  for (const field of [
    'name, role',
    'personality and instructions',
    'up to five eligible memories',
    'up to six active shared lessons',
    'topic',
    'two recent rounds',
    '1,400 characters',
    'cloud provider',
    'local model',
  ])
    assert(notice.includes(field), field)
  assert.equal(app.match(/generationNotice\(\)/g).length, 1)
  assert.equal(app.match(/generationNotice\(true\)/g).length, 1)
  assert(notice.includes('the direction and history selected above'))
})

test('Incomplete workflow listings cannot verify a passing run', async (t) => {
  const f = fixture(t)
  assert((await f.inspect()).ci.passed)
  for (const total of [2, undefined, null, -1, 0, 1.5, '1', 101]) {
    f.options.runList = (run) => ({ total_count: total, workflow_runs: [run] })
    assert(!(await f.inspect()).ci.passed)
    await assert.rejects(f.audit(), /passing GitHub/)
  }
  f.options.runList = (run) => ({ total_count: 2, workflow_runs: [run, run] })
  assert(!(await f.inspect()).ci.passed)
  assert(!f.s.projects.length && !f.s.usage.length && !f.s.queue.length)
})

test('Contributor metadata changes block dispatch, replay, acceptance and release', async (t) => {
  for (const kind of ['lead', 'research', 'develop', 'check', 'signoff']) {
    const f = fixture(t)
    await f.audit()
    while (f.s.queue.length && f.s.queue[0].kind !== kind) await f.d.tick()
    assert.equal(f.s.queue[0]?.kind, kind)
    const count = f.s.usage.length
    f.pr.title += ' renamed'
    await f.d.tick()
    assert.equal(f.s.usage.length, count)
    assert.match(f.s.projects[0].error, /scope changed/)
  }
  for (const archived of [false, true]) {
    const f = releaseFixture(t)
    const p = await f.finish()
    await acceptLocally(f)
    if (archived) forget(f, p)
    assert((await f.inspect()).accepted)
    for (const patch of [
      { title: f.pr.title + ' renamed' },
      { draft: !f.pr.draft },
      { user: { ...f.pr.user, id: 89 } },
      { body: reviewReceipt(appVersion, 2) },
    ]) {
      const original = { ...f.pr }
      Object.assign(f.pr, patch)
      const fresh = await f.inspect()
      assert(!fresh.local?.passed && !fresh.accepted)
      assert.equal((await f.act({ op: 'dashboard' })).list[0].decision, 'Stale')
      await assert.rejects(f.act({ ...accept, op: 'preview' }), /independent review/)
      await assert.rejects(f.act(updateRequest), /acceptance/)
      Object.assign(f.pr, original)
    }
    assert(!f.calls.length && !f.writes.length)
  }
})

test('Successful Atlas assessment text stays out of Activity', async (t) => {
  const f = fixture(t)
  await f.act({ op: 'atlas', ...ref, confirm: 'Assess #27' })
  const marker = 'Synthetic assessment echo'
  f.d.invoke = async () => ({ body: JSON.stringify({ summary: marker }) })
  await f.d.tick()
  assert(f.s.chat.at(-1).message.includes(marker))
  assert.equal(f.s.activity[0].review.number, 27)
  assert(!JSON.stringify(f.s.activity).includes(marker))
})

test('Repeated or missing suite identities cannot hide a newer workflow', async (t) => {
  const ok = releaseFixture(t)
  ok.options.final = (x) => {
    const list = x.data.node.checkSuite.commit.checkSuites
    list.totalCount++
    list.nodes.push({ id: 'unrelated', app: { databaseId: 42, slug: 'external' }, workflowRun: null })
  }
  await ok.audit()
  for (const id of ['unrelated', undefined, '', 1, ' ']) {
    const f = releaseFixture(t)
    f.options.final = (x) => {
      const list = x.data.node.checkSuite.commit.checkSuites
      list.totalCount += 2
      list.nodes.push({ id: 'unrelated', app: { databaseId: 42, slug: 'external' }, workflowRun: null }, { id, app: { databaseId: 43, slug: 'other' }, workflowRun: null })
    }
    await assert.rejects(f.audit(), /Workflow attempt changed/)
    assert(!f.calls.length && !f.s.queue.length)
  }
})

test('Untitled dream advice keeps a private topic out of the request', (t) => {
  const { s, idea, send } = dreamFixture(t)
  delete idea.title
  idea.topic = 'private journal marker'
  send('askDream', { round: '1' })
  assert(s.queue[0].prompt.includes('first round'))
  assert(!s.queue[0].prompt.includes(idea.topic))
  assert(!s.chat.at(-1).message.includes(idea.topic))
})

test('A busy slot preserves quota recovery before the first dispatch', async (t) => {
  const { s, d, audit } = fixture(t)
  await audit()
  const w = d.monitor.data.Codex.windows[0]
  const used = w.used
  w.used = 100
  await d.tick()
  const j = s.queue[0]
  assert(j.waiting && !j.dispatched && !j.previous && !j.reviewHash)
  w.used = used
  d.wakeWaiting()
  const verify = d.confirmReview
  s.settings.parallelism = 3
  d.confirmReview = async (p) => {
    await verify(p)
    s.active.push({ provider: 'Codex', dispatched: true, phase: 'Refreshing quota' })
  }
  await d.tick()
  assert.equal(s.queue[0]?.id, j.id)
  s.active.length = 0
  d.confirmReview = verify
  const a = d.assignee(j)
  a.connection = { kind: 'hosted', model: 'demo', needsKey: true, endpoint: 'https://example.invalid/chat/completions' }
  await d.tick()
  assert(s.queue[0]?.waiting && s.queue[0].after)
  assert.equal(s.queue[0].id, j.id)
  assert.equal(s.usage.length, 0)
  delete a.connection
  d.wakeWaiting()
  await d.tick()
  assert.equal(s.usage.length, 1)
  assert.equal(s.queue[0]?.kind, 'research')
})

test('Same-commit replacement before preview requires inspection again', async (t) => {
  const f = releaseFixture(t)
  await f.finish()
  const prior = await f.inspect()
  const vote = { ...accept, send: false, op: 'preview', inspected: prior.inspection }
  await f.finish()
  const fresh = await f.inspect()
  assert.notEqual(prior.local.id, fresh.local.id)
  assert(prior.local.passed && fresh.local.passed)
  await assert.rejects(f.act(vote), /inspect/i)
  for (const inspected of [undefined, '', 'forged'])
    await assert.rejects(f.act({ ...vote, inspected }), /inspect/i)
  assert(!f.writes.length && !f.calls.length && !f.s.maintainer.decisions.length)
  const next = { ...vote, inspected: fresh.inspection }
  const x = await f.act(next)
  assert.equal(x.view.reviewId, fresh.local.id)
  assert.equal(x.view.proof, fresh.local.proof)
  assert.equal(x.view.ci.attempt, fresh.ci.attempt)
  await f.act({ ...next, op: 'decide', token: x.token })
  assert.equal(f.s.maintainer.decisions[0].reviewId, fresh.local.id)
})

test('Owner builds block ordinary improvement prompts even for saved requests', (t) => {
  const { s, d } = fixture(t, false, undefined, true)
  const p = d.create({ name: 'Old application copy', brief: 'Private fixture' })
  p.self = true
  p.improvement = {}
  p.files = { 'server.mjs': 'policy-private-marker' }
  const j = { kind: 'develop', project: p.id, prompt: 'policy-private-marker' }
  assert.throws(() => d.prompt(j, p, d.chief), /owner review/i)
  assert.throws(() => d.routingPrompt(j, p, d.chief), /owner review/i)
  assert.throws(() => d.action({ action: 'improve', brief: 'Do not copy' }), /owner review/i)
  assert.equal(s.projects.length, 1)
  assert.equal(s.usage.length, 0)
  assert.equal(s.queue.length, 0)
})

test('Pausing an undispatched quota wait preserves identity and rechecks evidence', async (t) => {
  for (const action of ['pause', 'shelf']) {
    for (const stale of [false, true]) {
      const { d, s, audit, options } = fixture(t)
      await audit()
      const p = s.projects[0]
      const w = d.monitor.data.Codex.windows[0]
      w.used = 100
      await d.tick()
      const j = s.queue[0]
      assert(j.waiting && j.prompt && !j.reviewHash && !s.usage.length)
      d.action({ action, project: p.id })
      if (action === 'shelf') d.action({ action, project: p.id })
      assert.equal(p.status, 'Paused')
      s.settings.enabled = { Claude: true }
      d.action({ action: 'start', project: p.id, resume: true })
      await d.tick()
      assert.equal(s.queue[0]?.id, j.id)
      assert(s.queue[0]?.waiting && !s.usage.length)
      if (stale) options.log += '1'
      s.settings.enabled = { Codex: true }
      w.used = 2
      const seen = []
      d.invoke = async (a, prompt) => {
        seen.push(prompt)
        return provider(s)
      }
      d.wakeWaiting()
      await d.tick()
      assert.deepEqual(seen, stale ? [] : [j.prompt])
      assert.equal(p.status === 'Blocked', stale)
      assert.equal(s.usage.length, stale ? 0 : 1)
    }
  }
})

test('Failed decision confirmation consumes the preview before any GitHub read', async (t) => {
  const f = releaseFixture(t)
  await f.finish()
  for (const fault of ['access', 'log']) {
    const vote = { ...await inspectedVote(f.act), send: false }
    const preview = await f.act({ ...vote, op: 'preview' })
    const confirm = () => f.act({ ...vote, op: 'decide', token: preview.token })
    const log = f.options.log
    if (fault === 'access') f.options.user.id = 88
    else f.options.log += '1'
    await assert.rejects(confirm, fault === 'access' ? /account changed/i : /log changed/)
    f.options.user.id = owner.id
    f.options.log = log
    await assert.rejects(confirm, /expired/)
    assert(!f.s.maintainer.decisions.length && !f.writes.length)
  }
  await acceptLocally(f)
  assert.equal(f.s.maintainer.decisions[0].choice, 'accept')
})

test('Failed Fin confirmation consumes the preview before any GitHub read', async (t) => {
  const f = releaseFixture(t)
  await f.finish()
  await acceptLocally(f)
  for (const fault of ['access', 'log']) {
    const preview = await f.act(updateRequest)
    const confirm = () => f.act({
      ...updateRequest, op: 'publishUpdate', token: preview.token,
      confirm: 'Publish ' + preview.plan.version,
    })
    const log = f.options.log
    if (fault === 'access') f.options.user.id = 88
    else f.options.log += '1'
    await assert.rejects(confirm, fault === 'access' ? /account changed/i : /log changed/)
    f.options.user.id = owner.id
    f.options.log = log
    await assert.rejects(confirm, /expired/)
    assert(!f.calls.length && !f.writes.length)
  }
  const fresh = await f.act(updateRequest)
  await f.act({
    ...updateRequest, op: 'publishUpdate', token: fresh.token,
    confirm: 'Publish ' + fresh.plan.version,
  })
  assert.equal(f.calls.length, 1)
})

test('Owner chat excludes ordinary improvement context and cached copies', (t) => {
  for (const ownerMode of [false, true]) {
    const { d, s } = fixture(t, false, undefined, ownerMode)
    const p = d.create({ name: 'private-name', brief: 'private-brief' })
    p.self = true
    p.improvement = {}
    p.error = 'private-error'
    p.issues.push('private-issue')
    p.steps.push({ summary: 'private-summary' })
    const q = d.create({ name: 'Visible project', brief: 'public sample' })
    s.lessons.push({ project: p.id, text: 'private-lesson', active: true })
    s.lessons.push({ project: q.id, text: 'public lesson', active: true })
    s.chat.push({ by: 'chief', message: 'private-history' }, { by: 'user', message: 'next' })
    d.chief.memory.push('private-memory')
    const j = { kind: 'chat', message: 'How is work going?' }
    const prompt = d.prompt(j, null, d.chief)
    assert(prompt.includes('Visible project') && prompt.includes('public lesson'))
    for (const field of ['name', 'brief', 'error', 'issue', 'summary', 'lesson', 'history', 'memory'])
      assert.equal(prompt.includes('private-' + field), !ownerMode, field)
    const retry = { ...j, historyIsolated: true, prompt: 'private-cache' }
    const actual = d.routingPrompt(retry, null, d.chief)
    assert.equal(actual, ownerMode ? prompt : retry.prompt)
    assert(!s.usage.length)
  }
})

test('Ambiguous workflow rows cannot leave an older passing result eligible', async (t) => {
  const f = releaseFixture(t)
  await f.finish()
  await acceptLocally(f)
  const x = await f.act(updateRequest)
  const list = (patch) => (run) => ({
    total_count: 2,
    workflow_runs: [run, { ...run, id: 99, node_id: 'fixture99', ...patch }],
  })
  for (const patch of [
    { path: undefined }, { event: undefined }, { head_sha: null },
    { head_repository: {} }, { head_branch: undefined },
    { pull_requests: null }, { pull_requests: [] }, { pull_requests: [{}] },
    { pull_requests: [{ number: ref.number, head: { sha: head } }] },
    { pull_requests: [{ number: ref.number, head: { sha: head }, base: { sha: head } }] },
    { node_id: f.run.node_id }, { run_attempt: 0 },
  ]) {
    f.options.runList = list(patch)
    const row = await f.inspect()
    assert(!row.ci.passed && !row.accepted)
    await assert.rejects(f.act(updateRequest))
  }
  f.options.runList = list({ path: '.github/workflows/unrelated.yml' })
  assert((await f.inspect()).ci.passed)
  f.options.runList = list({ pull_requests: [] })
  await assert.rejects(f.act({
    ...updateRequest, op: 'publishUpdate', token: x.token,
    confirm: 'Publish ' + x.plan.version,
  }))
  assert(!f.calls.length && !f.writes.length)
})

test('Only identified external suites may omit workflow run information', async (t) => {
  const f = releaseFixture(t)
  for (const app of [
    undefined, null, {}, { databaseId: 15368, slug: 'github-actions' },
    { databaseId: 15368, slug: 'other' },
    { databaseId: 99, slug: 'github-actions' },
  ]) {
    f.options.final = (x) => {
      const list = x.data.node.checkSuite.commit.checkSuites
      list.totalCount++
      list.nodes.push({ id: 'ambiguous', app, workflowRun: null })
    }
    await assert.rejects(f.audit(), /Workflow attempt changed/)
    assert(!f.s.queue.length && !f.calls.length)
  }
})

test('Failed local decision saves cannot authorize Fin even after a remote review', async (t) => {
  for (const send of [false, true]) {
    const f = releaseFixture(t)
    await f.finish()
    const h = f.s.maintainer.decisions
    for (let i = 0; i < 200; i++) h.push({ number: 100 + i, choice: 'reject' })
    for (let i = 0; i < 500; i++) f.d.log('Fixture ' + i)
    const before = structuredClone([h, f.s.activity])
    const vote = { ...await inspectedVote(f.act), send }
    const x = await f.act({ ...vote, op: 'preview' })
    const confirm = { ...vote, op: 'decide', token: x.token }
    f.options.save = () => { throw Error('Disk full') }
    const failure = await f.act(confirm).then(() => null, (e) => e)
    assert(failure instanceof Error)
    assert(!(await f.inspect()).accepted)
    assert.match(failure.message, send
      ? /GitHub review sent.*[Nn]o local decision saved/
      : /[Nn]o local decision saved/)
    assert.deepEqual([f.s.maintainer.decisions, f.s.activity], before)
    assert.deepEqual(h, before[0])
    f.options.save = undefined
    await assert.rejects(f.act(confirm), /expired/)
    assert(!(await f.inspect()).accepted)
    await assert.rejects(f.act(updateRequest), /acceptance/)
    assert.equal(f.writes.length, Number(send))
    assert(!f.calls.length)
    // An unrelated serialization must not revive the failed vote.
    f.s.maintainer = JSON.parse(JSON.stringify(f.s.maintainer))
    assert(!(await f.inspect()).accepted)
    await acceptLocally(f)
    assert((await f.inspect()).accepted)
    assert.equal(f.s.maintainer.decisions.length, 200)
    assert.equal(f.writes.length, Number(send))
  }
})

test('Deleted improvement lessons stay private in owner chat after restart and retry', (t) => {
  for (const ownerMode of [false, true]) {
    const f = fixture(t, false, undefined, ownerMode)
    const { d, s } = f
    const p = d.create({ name: 'Old application copy', brief: 'Fixture' })
    p.self = true
    p.improvement = {}
    const q = d.create({ name: 'Current project', brief: 'Fixture' })
    s.lessons.push(
      { active: true, project: p.id, text: 'improvement-lesson-marker' },
      { active: true, project: q.id, text: 'eligible-lesson-marker' },
    )
    const job = { kind: 'chat', message: 'What is next?' }
    const cached = { ...job, prompt: 'untrusted-legacy-cache', historyIsolated: true }
    function verify(engine) {
      const prompt = engine.prompt(job, null, engine.chief)
      assert(prompt.includes('eligible-lesson-marker'))
      assert.equal(prompt.includes('improvement-lesson-marker'), !ownerMode)
      if (ownerMode) {
        assert(!prompt.includes('unlinked-lesson-marker'))
        assert.equal(engine.routingPrompt(cached, null, engine.chief), prompt)
      }
    }
    verify(d)
    forget(f, p)
    assert(!s.projects.includes(p))
    assert(!Object.hasOwn(s.lessons[0], 'project'))
    verify(d)
    assert.equal(s.lessons[0].origin, 'improvement')
    forget(f, q)
    verify(d)
    assert.equal(s.lessons[1].origin, 'ordinary')
    // Older workspaces can contain unlinked lessons with no provenance.
    s.lessons.unshift({ active: true, text: 'unlinked-lesson-marker' })
    const restored = JSON.parse(JSON.stringify(s))
    const engine = new Director(restored, d.dir, () => {})
    maintenance(engine, () => {}, f.api, false, undefined, f.scope)
    verify(engine)
    assert.equal(restored.lessons.length, 3)
    assert.equal(restored.usage.length, 0)
  }
})

async function failedIntake(t, mode, prior) {
  const fs = await import('node:fs')
  const f = releaseFixture(t)
  const { s, d } = f
  if (prior) {
    const p = await f.finish()
    await acceptLocally(f)
    if (prior === 'archive') forget(f, p)
    assert((await f.inspect()).accepted)
  }
  const file = join(d.dir, 'intake-state.json')
  const persist = () => {
    f.act.notify()
    fs.writeFileSync(file + '.tmp', JSON.stringify(s))
    fs.renameSync(file + '.tmp', file)
  }
  const request = () => mode === 'chat'
    ? f.act({ ...ref, op: 'atlas', confirm: 'Assess #27' })
    : f.audit()
  d.enqueue({ kind: 'probe', after: Date.now() + 3600000 })
  const waiting = s.queue[0]
  const usage = JSON.stringify(s.usage)
  let calls = 0
  d.invoke = async () => {
    calls++
    throw Error('Unscheduled request')
  }
  for (const failure of ['write', 'rename']) {
    for (let i = 0; i < 500; i++) d.log('Earlier event ' + i)
    const old = s.maintainer?.reviews?.[27]
    const snapshot = () => JSON.stringify([
      s.projects, s.queue, s.activity, s.chat, s.maintainer, s.usage,
    ])
    const before = snapshot()
    f.options.save = () => {
      d.log('Synthetic save notification')
      s.chat.push({ by: 'chief', message: 'Synthetic save notification' })
      persist()
    }
    // A directory obstructs either the temporary write or the final rename.
    const obstruction = failure === 'write' ? file + '.tmp' : file
    fs.rmSync(obstruction, { force: true })
    fs.mkdirSync(obstruction)
    await assert.rejects(
      request(),
      (err) => err.syscall === (failure === 'write' ? 'open' : 'rename'),
    )
    fs.rmdirSync(obstruction)
    f.options.save = undefined
    assert.equal(s.queue.length, 1)
    assert.equal(s.queue[0], waiting)
    assert.equal(s.maintainer?.reviews?.[27], old)
    assert(snapshot() === before)
    await d.tick()
    assert.equal(calls, 0)
    assert.equal(s.active.length, 0)
    assert(snapshot() === before)
    persist()
    const loaded = JSON.parse(fs.readFileSync(file))
    assert.deepEqual(loaded.queue, [waiting])
    const restarted = new Director(loaded, d.dir, () => {}, d.invoke)
    restarted.monitor = d.monitor
    const reboot = maintenance(restarted, () => {}, f.api, false, undefined, f.scope)
    await restarted.tick()
    assert.equal(calls, 0)
    assert.equal(loaded.active.length, 0)
    assert.deepEqual(loaded.queue, [waiting])
    assert.equal(JSON.stringify(loaded.usage), usage)
    assert.equal(loaded.projects.length, s.projects.length)
    assert.deepEqual(loaded.maintainer, JSON.parse(JSON.stringify(s)).maintainer)
    if (prior) {
      const replay = await reboot({ ...ref, op: 'inspect' })
      assert(replay.accepted && replay.local.passed)
      assert.equal(replay.local.id, old.id)
      assert.equal(!!replay.local.archived, prior === 'archive')
      assert((await f.inspect()).accepted)
    }
    assert(!f.writes.length && !f.calls.length)
  }
  f.options.save = persist
  await request()
  const loaded = JSON.parse(fs.readFileSync(file))
  assert.equal(loaded.queue.length, 2)
  assert.deepEqual(loaded.queue[0], waiting)
  assert.equal(loaded.queue[1].kind, mode)
  assert.equal(loaded.queue[1].id, s.queue[1].id)
  if (mode === 'lead')
    assert.equal(loaded.maintainer.reviews[27].id, loaded.queue[1].project)
  assert.equal(calls, 0)
}

test('Atlas queue rolls back failed writes and renames before dispatch', async (t) => {
  await failedIntake(t, 'chat', false)
})

test('Review intake rolls back failed writes and renames before dispatch', async (t) => {
  await failedIntake(t, 'lead', false)
})

test('Replacement intake preserves accepted live and archived reviews on save failure', async (t) => {
  for (const prior of ['live', 'archive']) await failedIntake(t, 'lead', prior)
})

test('Dream storage failures preserve the journal and prevent unrequested dispatch', async (t) => {
  const fs = await import('node:fs')
  for (const action of [
    'askDream', 'dream', 'continueDream', 'deleteDream', 'shelveDream',
    'promoteDream', 'promoteExisting', 'stopDream', 'chat',
  ]) {
    for (const failure of ['write', 'rename']) {
      const { d, s, idea } = dreamFixture(t)
      const p = d.create({ name: 'Existing', brief: 'Keep this brief' })
      p.dreamIdeas = [{ name: 'Keep', brief: 'Existing idea' }]
      const b = {
        action: action === 'promoteExisting' ? 'promoteDream' : action,
        dream: idea.id, agent: idea.agent, minutes: 5, topic: 'Synthetic',
        name: 'New idea', brief: 'Brief', message: 'Synthetic question',
        round: 'all', confirm: idea.id, revision: d.dreamRevision(idea),
        sharing: s.settings.routing.mode, sharingRevision: s.settings.routing.revision ?? 'initial',
      }
      if (action === 'promoteExisting') {
        b.project = p.id
        b.targetRevision = d.deletionRevision(p)
      }
      if (action === 'stopDream') {
        idea.status = 'Queued'
        d.enqueue({ kind: 'dream', dream: idea.id, after: Date.now() + 3600000,
          sharing: b.sharing, sharingRevision: b.sharingRevision })
      }
      const file = join(d.dir, 'state.json')
      const obstruction = failure === 'write' ? file + '.tmp' : file
      fs.mkdirSync(obstruction)
      const save = () => {
        fs.writeFileSync(file + '.tmp', JSON.stringify(s))
        fs.renameSync(file + '.tmp', file)
      }
      const before = JSON.stringify(s)
      let calls = 0
      d.invoke = async () => { calls++; throw Error('Unexpected provider call') }
      assert.throws(() => d.saveRequest(b, save),
        (e) => e.syscall === (failure === 'write' ? 'open' : 'rename'))
      assert(JSON.stringify(s) === before, action + ' retained a failed change')
      fs.rmdirSync(obstruction)
      d.log('Unrelated event')
      save()
      await d.tick()
      const restored = new Director(JSON.parse(fs.readFileSync(file)), d.dir, () => {}, d.invoke)
      restored.monitor = d.monitor
      await restored.tick()
      assert.equal(calls, 0)
      assert.equal(restored.s.usage.length + s.usage.length, 0)
      assert.deepEqual(restored.s.queue, JSON.parse(before).queue)
      d.saveRequest(b, save)
      assert.deepEqual(JSON.parse(fs.readFileSync(file)), JSON.parse(JSON.stringify(s)))
      assert.equal(s.queue.length, Number(['askDream','continueDream','dream','chat'].includes(action)))
    }
  }
})

test('Failed resume saves preserve dispatched and waiting review requests on restart', async (t) => {
  const fs = await import('node:fs')
  for (const waiting of [false, true]) {
    const { d, s, audit } = fixture(t)
    await audit()
    const p = s.projects[0]
    let calls = 0
    d.invoke = async () => {
      calls++
      d.action({ action: 'pause', project: p.id })
      throw Error('aborted')
    }
    const quota = d.monitor.data.Codex.windows[0]
    if (waiting) quota.used = 100
    await d.tick()
    if (waiting) d.action({ action: 'pause', project: p.id })
    quota.used = 1
    assert.equal(p.status, 'Paused')
    const prior = p.pausedRequest
    assert(prior.prompt && (waiting ? prior.waiting : prior.reviewHash))
    const body = { action: 'start', project: p.id, resume: true }
    const file = join(d.dir, 'state.json')
    const save = () => {
      fs.writeFileSync(file + '.tmp', JSON.stringify(s))
      fs.renameSync(file + '.tmp', file)
    }
    for (const obstacle of [file + '.tmp', file]) {
      const before = JSON.stringify(s)
      fs.rmSync(obstacle, { force: true })
      fs.mkdirSync(obstacle)
      assert.throws(() => d.saveRequest(body, save),
        (e) => e.syscall === (obstacle === file ? 'rename' : 'open'))
      fs.rmdirSync(obstacle)
      assert.equal(s.queue.length, 0)
      assert(s.projects[0].pausedRequest === prior)
      assert(JSON.stringify(s) === before)
      d.log('Unrelated event')
      save()
      await d.tick()
      const restored = new Director(JSON.parse(fs.readFileSync(file)), d.dir, () => {}, d.invoke)
      restored.monitor = d.monitor
      await restored.tick()
      assert.equal(restored.s.projects[0].status, 'Paused')
      assert.equal(restored.s.projects[0].pausedRequest.id, prior.id)
      assert.equal(restored.s.queue.length, 0)
      assert.equal(calls, Number(!waiting))
      assert.equal(s.usage.length, restored.s.usage.length)
    }
    d.saveRequest(body, save)
    assert.equal(s.queue.length, 1)
    assert.equal(s.queue[0].id, prior.id)
    assert.equal(s.queue[0].prompt, prior.prompt)
  }
})

test('Stopping a running dream commits cancellation before abort and keeps the active job on save failure', async (t) => {
  const {d,s,idea} = dreamFixture(t)
  const fs = await import('node:fs')
  const file = join(d.dir, 'state.json')
  const job = { id: 'in-flight', kind: 'dream', agent: idea.agent, dream: idea.id, dispatched: true }
  idea.status = 'Dreaming'
  s.active.push(job)
  const controller = new AbortController()
  d.controllers.set(job.id, controller)
  const stop = () => d.saveRequest({ action: 'stopDream', dream: idea.id }, () => {
    assert(!controller.signal.aborted)
    fs.writeFileSync(file + '.tmp', JSON.stringify(s))
    fs.renameSync(file + '.tmp', file)
  })
  for (const target of [file + '.tmp', file]) {
    fs.mkdirSync(target)
    const prior = JSON.stringify(s)
    assert.throws(stop, (err) => ['open','rename'].includes(err.syscall))
    assert.equal(JSON.stringify(s), prior)
    assert.equal(s.active[0],job)
    assert(!controller.signal.aborted)
    fs.rmdirSync(target)
  }
  stop()
  assert(controller.signal.aborted)
  const saved = JSON.parse(fs.readFileSync(file))
  const activity = saved.activity.length
  new Director(saved, d.dir, () => {})
  assert.equal(saved.dreams[0].status,'Stopped')
  assert.equal(saved.activity.length,activity)
  assert.equal(saved.queue.length,0)
  assert.equal(saved.active.length,0)
})

test('A failed brief update from a saved Dream idea keeps the existing project and review', async (t) => {
  const fs = await import('node:fs')
  const {d,s} = dreamFixture(t)
  const p = d.create({ name: 'Existing', brief: 'Keep this brief' })
  p.dreamIdeas = [{name:'Idea',brief:'Add this'}]
  p.status = 'Complete'
  p.checked = p.reviewed = 'previous'
  const b={ action:'update', project:p.id, team:p.team, revision:d.deletionRevision(p),
    name:p.name, brief:p.brief+'\n\nIdea\nAdd this' }
  const file=join(d.dir,'state.json')
  const save=()=>{
    fs.writeFileSync(file+'.tmp',JSON.stringify(s))
    fs.renameSync(file+'.tmp',file)
  }
  const prior=JSON.stringify(p)
  for (const target of [file+'.tmp',file]) {
    fs.mkdirSync(target)
    assert.throws(()=>d.saveRequest(b,save),err=>['open','rename'].includes(err.syscall))
    fs.rmdirSync(target)
    assert.equal(JSON.stringify(s.projects[0]),prior)
    d.log('Unrelated event')
    save()
    const restored=new Director(JSON.parse(fs.readFileSync(file)),d.dir,()=>{})
    assert.equal(JSON.stringify(restored.s.projects[0]),prior)
    fs.unlinkSync(file)
  }
  d.saveRequest(b,save)
  assert.equal(s.projects[0].brief,b.brief)
  assert(!s.projects[0].checked)
})

test('An old window cannot stop a new generation of the same Dream', t => {
  const {d,s,send,idea} = dreamFixture(t)
  send('continueDream',{minutes:3})
  const old = {action:'stopDream',dream:idea.id,generation:idea.generation}
  d.saveRequest(old,()=>{})
  assert.equal(s.dreams[0].status,'Stopped')
  d.saveRequest({action:'continueDream',dream:idea.id,revision:d.dreamRevision(s.dreams[0]),
    minutes:3,sharing:s.settings.routing.mode,sharingRevision:s.settings.routing.revision ?? 'initial'},()=>{})
  const current = s.dreams[0]
  const queued = s.queue[0]
  for (const generation of [old.generation,undefined]) {
    assert.throws(()=>d.saveRequest({...old,generation},()=>{}),/changed/)
    assert.equal(s.dreams[0],current)
    assert.equal(s.queue[0],queued)
    assert.equal(current.status,'Queued')
  }
  d.saveRequest({...old,generation:current.generation},()=>{})
  assert.equal(s.queue.length,0)
  assert.equal(s.dreams[0].status,'Stopped')
})

test('Only one coherent spec transcript can enter review', async t=>{
  const f=fixture(t), log=f.options.log
  for (const extra of ['ok 341 - omitted # SKIP unavailable', 'ℹ suites 0','ℹ duration_ms 100',
    'TAP version 13','1..340','ok 1 # TODO pending','extra output','✔ unlisted (1ms)']) {
    for (const altered of [log+'\n'+extra,extra+'\n'+log,log.replace('ℹ suites 0',extra+'\nℹ suites 0')]) {
      f.options.log=altered
      await assert.rejects(f.audit(),/regression/)
    }
  }
  for (const altered of [log.replace('ℹ suites 0','ℹ duration_ms 100'),
    log.replace('ℹ duration_ms 100','ℹ suites 0'),log.replace('ℹ duration_ms 100','ℹ duration_ms NaN'),
    log.replace('ℹ fail 0','ok 1 - skip # SKIP'),log.replace('✔ ', '✖ '),
    log.replace(' (1.0ms)',' (1.0ms) # TODO')]) {
    f.options.log=altered
    await assert.rejects(f.audit(),/regression/)
  }
  assert.equal(f.s.queue.length,0)
  assert.equal(f.s.projects.length,0)
  f.options.log=log
  await f.audit()
  assert.equal(f.s.queue.length,1)
})

test('Steering carries all eight full rounds forward and stays scoped to one continuation', async t => {
  const { s, d, send, idea } = dreamFixture(t)
  const original = Array.from({ length: 8 }, (_, i) => 'x'.repeat(2500) + ' end ' + i)
  idea.rounds = original.slice()
  idea.topic = 'Original topic'
  const direction = 'Explore judgment.\n' + 'z'.repeat(3000) + ' final question'
  const payloads = []
  d.invoke = async (agent, prompt) => {
    assert.equal(agent.id, idea.agent)
    payloads.push(JSON.parse(prompt.split('\nContext as JSON\n').at(-1)))
    return { body: JSON.stringify({ summary: 'New round ' + payloads.length }) }
  }
  send('continueDream', { history: 'all', minutes: 3, direction })
  await d.tick()
  s.queue[0].after = 0
  idea.until = Date.now() + 8000
  await d.tick()
  assert.equal(payloads.length, 2)
  for (const payload of payloads) {
    assert.equal(payload.topic, idea.topic)
    assert.equal(payload.direction, direction)
    assert.equal(payload.directionAfterRound, 8)
  }
  assert.deepEqual(payloads[0].previous, original)
  assert.deepEqual(payloads[1].previous, [...original, 'New round 1'])
  assert.deepEqual(idea.rounds, [...original, 'New round 1', 'New round 2'])
  assert.equal(s.dreams.length, 1)
  send('continueDream', { minutes: 1, history: 'recent', direction: '   ' })
  await d.tick()
  assert.deepEqual(payloads[2].previous, ['New round 1','New round 2'])
  assert(!Object.hasOwn(payloads[2], 'direction'))
  assert(!JSON.stringify([s.chat,s.agents,s.activity,s.usage]).includes('final question'))
})

test('Oversized steering and history fail without truncation or changing the saved journal', async t => {
  const { s, d, send, idea } = dreamFixture(t)
  idea.rounds = Array(15).fill('x'.repeat(8000))
  for (const fields of [{direction: 'x'.repeat(12001)}, {direction: {}}, {history:'wrong'}]) {
    const before = structuredClone(idea)
    assert.throws(() => send('continueDream', {minutes: 1, ...fields}), /direction|history/)
    assert.deepEqual(idea,before)
    assert(!s.queue.length)
  }
  idea.rounds.push('extra')
  assert.throws(() => send('continueDream',{minutes: 2, history:'all'}), /120,000/)
  assert(!s.queue.length)
  idea.rounds.pop()
  send('continueDream',{minutes: 2, history:'all'})
  d.invoke = async () => ({body: JSON.stringify({summary:'saved'})})
  await d.tick()
  s.queue[0].after = 0
  await d.tick()
  assert.equal(idea.status, 'Blocked')
  assert.match(idea.error, /120,000/)
  assert.equal(s.usage.length, 1)
  assert.equal(idea.rounds.at(-1), 'saved')
})

test('Desktop owner review pins the private session and preserves both approval gates', async t => {
  const desktop = fixture(t)
  const calls = []
  const f = fixture(t, async (x,confirm) => {
    await confirm(x.tests)
    calls.push(x)
    return {tag:x.plan.tag,source:head,sha256:'3'.repeat(64),version:x.plan.version}
  },undefined,true)
  f.options.latest = 'fd-v'+appVersion
  f.s.agents.find(a => a.role === 'Deployment').name = 'Fin'
  let session
  const send = (action, ticket = session) => desktopReview(folder,desktop.act,{action,session:ticket})
  const folder = realpathSync(mkdtempSync(join(process.platform === 'win32' ? tmpdir() : '/tmp','fd-')))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  await assert.rejects(send({op:'exchange'}),/Unsupported/)
  if (process.platform === 'win32') return
  const server = serveReview(folder,f.scope,f.s,f.act)
  t.after(()=>server.close())
  await new Promise(resolve=>server.once('listening',resolve))
  const dashboard = {op:'dashboard'}
  const opened = await send(dashboard)
  session = opened.session
  assert.equal(opened.result.list[0].number,27)
  chmodSync(folder,0o755)
  await assert.rejects(send(dashboard),/private/)
  chmodSync(folder,0o700)
  desktop.options.user.id = 41
  await assert.rejects(send(dashboard),/changed/)
  desktop.options.user.id = owner.id
  f.options.user.id = 41
  await assert.rejects(send(dashboard),/changed/)
  f.options.user.id = owner.id
  const inspect = {...ref,op:'inspect'}
  await assert.rejects(send(inspect,'stale'),/session/)
  await assert.rejects(send({...inspect,head:'0'.repeat(40)}),/revision/)
  await assert.rejects(send({...inspect,base:'0'.repeat(40)}),/revision/)
  await assert.rejects(send({...inspect,number:28}),/revision/)
  await assert.rejects(send({...accept,op:'preview',send:false}),/independent/)
  await send({...ref,op:'atlas',confirm:'Assess #27'})
  assert((await send(dashboard)).result.progress.waiting)
  f.s.queue.pop()
  f.s.chat.push({by:'chief',review:ref,message:'Matched'}, {by:'chief',message:'Private'})
  await send({...ref,op:'audit',confirm:'Review #27'})
  for(let i=0; f.s.queue.length && i<12; i++) await f.d.tick()
  const progress = (await send(dashboard)).result.progress
  assert(progress.messages.includes('Matched') && !progress.messages.includes('Private'))
  assert.equal(progress.status,'Complete',progress.error)
  assert(progress.steps.length)
  assert.equal(desktop.s.projects.length,0)
  await assert.rejects(send(updateRequest))
  const vote = {...accept,send:false,inspected:(await send(inspect)).result.inspection}
  const preview = (await send({...vote,op:'preview'})).result
  await send({...vote,op:'decide',token:preview.token})
  assert((await send(inspect)).result.accepted)
  desktop.s.github.repos[0].write = false
  await assert.rejects(send(updateRequest),/write access/)
  desktop.s.github.repos[0].write = true
  const start = (await send(updateRequest)).result
  assert.equal(calls.length,0)
  const publish = {...updateRequest,op:'publishUpdate',token:start.token,confirm:'Publish '+start.plan.version}
  await send(publish)
  await assert.rejects(send(publish))
  assert.equal(calls.length,1)
  assert.deepEqual(f.writes,[])
})

test('Long Chief replies, Dream assessments and rounds survive reload without expanding chat context', async t => {
  const { s, d, send, idea } = dreamFixture(t)
  const answer = 'x'.repeat(7999) + '🚀' + 'y'.repeat(22000) + '\nFinal recommendation'
  const prompts = []
  d.invoke = async (_, prompt) => {
    prompts.push(prompt)
    return { body: JSON.stringify({ summary: answer, action: 'reply' }) }
  }
  d.action({ action: 'chat', message: 'First question' })
  await d.tick()
  assert.equal(s.chat.at(-1).message, answer)
  d.action({ action: 'chat', message: 'Second question' })
  await d.tick()
  assert(!prompts.at(-1).includes('Final recommendation'))
  send('askDream', { round: 'all' })
  await d.tick()
  assert.equal(s.chat.at(-1).call, idea.assessment)
  assert.equal(s.chat.at(-1).message, answer)
  send('continueDream', { history: 'all', minutes: 3 })
  await d.tick()
  const saved = JSON.parse(JSON.stringify(s))
  new Director(saved, d.dir, () => {})
  assert.equal(saved.dreams[0].rounds.at(-1), answer)
  assert.equal(saved.chat.find(m => m.call === idea.assessment).message, answer)
  assert.equal(saved.projects.length, 0)
})

test('Full project reports survive the old cutoff while later prompts and memories stay bounded', async t => {
  const { s, d } = fixture(t)
  const report = 'x'.repeat(7999) + '🚀' + 'y'.repeat(9000) + ' final paragraph'
  const prompts = []
  d.invoke = async (_, prompt) => {
    prompts.push(prompt)
    return { body: JSON.stringify({ ...JSON.parse(provider(s).body), summary: report }) }
  }
  const p = d.create({ name: 'Reports', brief: 'Review sidebar width' })
  d.start(p)
  await d.tick()
  await d.tick()
  assert.equal(p.steps.length, 2)
  assert(p.steps.every(step => step.summary === report))
  assert(!prompts[1].includes('final paragraph'))
  assert(prompts[1].includes('Excerpt only.'))
  const research = p.steps[1]
  const handoff = () => d.prompt(s.queue[0], p, s.agents.find(a => a.id === p.team.Developer))
  assert.equal(s.queue[0].kind, 'develop')
  assert(!handoff().includes('final paragraph'))
  research.summary = report.slice(0, 12500) + ' frozen case 14'
  assert(handoff().includes('frozen case 14'))
  research.summary = report
  for (const step of p.steps)
    assert.equal(s.agents.find(a => a.id === step.agent).memory.at(-1), report.slice(0,420))
})
