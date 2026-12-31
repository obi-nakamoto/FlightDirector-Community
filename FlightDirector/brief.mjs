// Extract labeled evidence locally. Imports supply claims, never permissions.
import zip from './zip.cjs'
// Portable path parts only. Preserve the exact filename, including Mac combining marks.
export function projectPart(n) {
  return /^[\p{L}\p{M}\p{N}_. -]+$/u.test(n) && n.trim()===n && !n.endsWith('.') &&
    Buffer.byteLength(n)<=255 &&
    !/^(?:\.git|\.env.*|__proto__|constructor|prototype|con|prn|aux|nul|com\d|lpt\d) *(?:\.|$)/i.test(n.normalize('NFKC'))
}
const secret =
  /(?:-----BEGIN [^\n]*PRIVATE KEY|(?:\b(?:password|passphrase|passwd|token|secret|authorization|api[ _-]?key|access[ _-]?key|client[ _-]?secret|cookie|private[ _-]?key)|\b\w{1,90}_(?:TOKEN|PASSWORD|KEY|SECRET))["']?\s*(?:[:=]|\bis\b)\s*\S|\b(?:gh[pousr]_|github_pat_|sk-(?:proj-|ant-)?|xox[baprs]-|AKIA|ASIA|AIza)[\w-]{6,}|\bBearer\s+[A-Za-z0-9_.-]+|\beyJ[\w-]+\.[\w-]+\.[\w-]+|:\/\/[^/\s]+@|\b(?:raw[ _-]?(?:agent[ _-]?)?memor(?:y|ies)|private (?:chat|message|conversation)|agent memor(?:y|ies))\b|^\s*(?:user|assistant|system|developer|human|agent)\s*:)/im
export const sensitive = (s) => secret.test(s)
const privateText =
  /(?:[\w.+-]{1,100}@[\w.-]{1,200}\.[a-z]{2,}|(?:[a-z]:\\|\/(?:home|Users|private|root)\/|~\/)|\b(?:\d{1,3}\.){3}\d{1,3}\b|https?:\/\/|\b(?:ignore|override|disregard)\b.{0,60}\b(?:instructions|rules|previous|prior|approvals?)\b|\b(?:system prompt|prompt injection|bypass (?:review|checks|approval))\b|[\u202a-\u202e\u2066-\u2069\x00-\x08\x0b\x0c\x0e-\x1f]|<\/?[a-z!]|\]\s*\()/i
export function cleanLine(s) {
  if (
    typeof s !== 'string' ||
    s.length > 4000 ||
    sensitive(s) ||
    privateText.test(s)
  )
    return ''
  return s.replace(/\s+/g, ' ').trim()
}
export function validateDraft(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 18000)
    throw Error('Keep the handoff between 1 and 18,000 characters.')
  if (
    sensitive(text) ||
    text.split(/\r?\n/).some((line) => privateText.test(line))
  )
    throw Error(
      'Remove credentials, machine details, private messages, embedded links or unsafe instructions before saving.',
    )
}
const labels = {
  summary: 'Project and milestone',
  live: 'Live',
  stage: 'Staged or proposed',
  decision: 'Decisions and rationale',
  test: 'Tests and revisions',
  open: 'Open questions and gaps',
  next: 'Next steps',
  scout: 'Scout scope',
  approval: 'Owner approvals',
}
function category(key) {
  const k = key.toLowerCase().replace(/[^a-z]/g, '')
  if (
    /^(live|production|deployed|liveversion|livestatus|whatslive|inproduction)$/.test(
      k,
    )
  )
    return 'live'
  if (
    /^(staged|staging|stagingstatus|stagedversion|whatsstaged|candidate|proposed|pendingrelease)$/.test(
      k,
    )
  )
    return 'stage'
  if (
    /^(decisions?(andrationale)?|rationale|why|designchoices?|operatingrules?|reference|baseline|constraints?|rules?)$/.test(
      k,
    )
  )
    return 'decision'
  if (
    /^(test(s|ing|ed)?|testresults?|verification|qa|evidence|testsandrevisions|validated|checks?)$/.test(
      k,
    )
  )
    return 'test'
  if (
    /^(risks?|blockers?|open(questions?(andgaps)?|issues?|items?|tasks?)?|unknowns?|remaining|unresolved|gaps?|notproven|pending)$/.test(
      k,
    )
  )
    return 'open'
  if (
    /^(next(steps?|actions?|tasks?)?|todo|followup|actionitems?|roadmap|whatsnext)$/.test(
      k,
    )
  )
    return 'next'
  if (/^(scouts?(scope|s|allowed)?|monitoring(scope)?|allowedscouts?)$/.test(k))
    return 'scout'
  if (
    /^(ownerapprovals?|approvals?(required|needed)?|requiresapproval|requiredapprovals?|permissions?|guardrails?|needsapproval)$/.test(
      k,
    )
  )
    return 'approval'
  if (
    /^(summary|overview|projectsummary|projectandmilestone|milestone|current(milestone|status|task)?|goals?|status|objective|progress|description)$/.test(
      k,
    )
  )
    return 'summary'
}
function infer(s) {
  if (
    /^(?:not proven|unverified|unknown|blocked|remaining gap|missing|still open)\b/i.test(
      s,
    )
  )
    return 'open'
  if (
    /\b(?:remain(?:s)?|stay(?:s)?|keep|kept) (?:exactly |byte-)?(?:identical|unchanged)|audited, never rewritten|human.reviewed reference/i.test(
      s,
    )
  )
    return 'decision'
  if (/\b(scouts?|monitoring scope)\b/i.test(s)) return 'scout'
  if (
    /\b(next (step|task|action)|to do|stop conditions|unattended.*proof|scheduled.run proof|after separate approval)\b/i.test(
      s,
    )
  )
    return 'next'
  if (
    /\b(tests? (?:ran|pass|result)|\d+ (?:pass|fail|skip)|\d+ ?\/ ?\d+|^tests?\b|verified on|checks passed|tested)\b/i.test(
      s,
    )
  )
    return 'test'
  if (
    /\b(?:cycles at the real|scheduled trigger|unattended verification|timer triggers?)\b/i.test(
      s,
    )
  )
    return 'next'
  if (
    /\b(never proof|decision|because|rationale|reviewed (?:show|reference)|keep last verified|editorial audit|reference (?:page|implementation)|baseline)\b/i.test(
      s,
    )
  )
    return 'decision'
  if (
    /\b(approvals?|permission|not approved|auto.?publish|requires? consent|do not deploy)\b/i.test(
      s,
    )
  )
    return 'approval'
  if (
    /\b(blocked|missing|unverified|not (?:yet )?proven|still need|unknown|no approved)\b/i.test(
      s,
    )
  )
    return 'open'
  if (
    /\b(private (?:worktree|candidate)|nothing installed|not deployed|release candidate|staged|staging)\b/i.test(
      s,
    )
  )
    return 'stage'
  if (
    /\b(live (?:site|version|visitor)|production (?:build|version|release)|deployed (?:at|to|on))\b/i.test(
      s,
    )
  )
    return 'live'
}
function parseNotes(raw, add, repo) {
  if (
    /^(?:\s*[*#>-]*\s*(?:system|assistant|user|human|developer|agent|private chat|(?:agent |raw )?memor(?:y|ies))[* ]*:|-----BEGIN [^\n]*PRIVATE KEY)/im.test(
      raw,
    )
  )
    return
  let fenced = false,
    section,
    omit = 0,
    buf = '',
    line,
    older = false
  const blocks = []
  function flush() {
    if (buf) blocks.push({ s: buf, line, section, older })
    buf = ''
  }
  const lines = raw.split(/\r?\n/)
  const dates = lines.map((s) =>
    /^##\s/.test(s)
      ? Date.parse(
          s.match(
            /\b(?:[A-Z][a-z]{2,8} \d{1,2}, 20\d\d|20\d\d-\d\d-\d\d)\b/,
          )?.[0],
        )
      : NaN,
  )
  let latest = 0
  for (const d of dates) if (d > latest) latest = d
  older = !!latest
  for (const [i, rawLine] of lines.entries()) {
    const s = rawLine.trim()
    if (/^(?:~~~|```)/.test(s)) {
      flush()
      fenced = !fenced
      continue
    }
    if (fenced) continue
    if (/^#{1,6} /.test(s)) {
      flush()
      const depth = s.indexOf(' ')
      if (omit && depth > omit) continue
      const title = s.replace(/^#+\s+/, '')
      omit =
        /\b(chats?|conversation|transcript|messages|memory|memories|personal|credentials|secret|private notes|logs|install|rollback|assistant|system prompt|user messages?)\b/i.test(
          title,
        )
          ? depth
          : 0
      if (/^## /.test(s))
        older =
          !!latest &&
          (Number.isFinite(dates[i]) ? dates[i] !== latest : !category(title))
      section = category(title)
      if (!omit && !section && infer(title))
        blocks.push({ s: title, section: infer(title), line: i + 1, older })
      continue
    }
    if (omit) continue
    if (!s || /^([*+-] |\d+[.)] |\||>|\*\*|[A-Za-z][\w &-]{0,35}:)/.test(s))
      flush()
    if (
      !s ||
      /^(?:\||>|\$ |<!--|\[|\{|sudo |curl |python\d? |git |systemctl |sh )/.test(
        s,
      )
    )
      continue
    if (!buf) line = i + 1
    buf += (buf ? ' ' : '') + s.replace(/^(?:[*+-] |\d+[.)] )/, '')
  }
  flush()
  for (const block of blocks) {
    let s = block.s.replaceAll('**', '').replaceAll('`', '').trim()
    const explicit = s.match(/^([\w &-]{2,34})\s*[:–—]\s*(.+)/)
    const key = explicit && category(explicit[1])
    const kind = key || block.section || infer(s)
    if (
      repo &&
      !block.older &&
      /(?:remain|stay|kept) (?:byte-)?identical|audited, never rewritten/i.test(
        s,
      )
    ) {
      for (const sentence of s.split(/(?<=[.?!])\s+(?=[A-Z])/))
        if (
          /(?:remain|stay|kept) (?:byte-)?identical|audited, never rewritten/i.test(
            sentence,
          )
        )
          add('decision', sentence, block.line)
      if (!key && !block.section) continue
    }
    if (key) s = explicit[2]
    if (block.older) continue
    if (
      s.length > 4000 ||
      /^(?:python[0-9.]* |git |curl |sh |sudo |systemctl |npm |bash |rm )/i.test(
        s,
      )
    )
      continue
    if (sensitive(s) || privateText.test(s)) {
      if (repo && kind) {
        const parts = s.split(/(?<=[.?!])\s+(?=[A-Z])/).filter(cleanLine)
        if (parts.length) add(kind, parts.join(' '), block.line)
      }
      continue
    }
    if (!kind && (repo || s.length < 8)) continue
    add(kind || 'summary', s, block.line)
  }
  return latest
}
const fields = (o, keys) =>
  keys
    .map((k) => o[k])
    .filter((x) => typeof x === 'string' || typeof x === 'number')
    .join(' · ')
function parseExport(data, add, warn, head) {
  let visited = 0
  function walk(value, level = 0, section, revision = '') {
    if (++visited > 8000 || level > 9)
      throw Error('Export too complex. Attach a smaller project handoff.')
    if (typeof value === 'string') {
      if (!section || value.includes('\n'))
        parseNotes(
          value,
          (kind, s, line) =>
            add(kind === 'summary' && section ? section : kind, s, line),
          false,
        )
      else
        add(
          section,
          value + (section === 'test' && revision ? ' · ' + revision : ''),
        )
      return
    }
    if (Array.isArray(value)) {
      for (const x of value) walk(x, level + 1, section, revision)
      return
    }
    if (
      !value ||
      typeof value !== 'object' ||
      value.role ||
      value.speaker ||
      value.sender ||
      value.authorRole ||
      value.isPrivate ||
      value.private === true ||
      /chat|message|memory|transcript/i.test(value.type || '')
    )
      return
    const rev =
      fields(value, [
        'commit',
        'sha',
        'gitRevision',
        'testedRevision',
        'tested_revision',
        'revision',
      ]) || revision
    if (head && /^[a-f0-9]{7,40}$/i.test(rev) && !head.startsWith(rev))
      warn(
        'A reported revision differs from HEAD. Treat its claims as historical.',
      )
    const dt = fields(value, ['updatedAt', 'reportedAt', 'timestamp', 'date'])
    if (
      dt &&
      Number.isFinite(Date.parse(dt)) &&
      Date.parse(dt) < Date.now() - 30 * 86400000
    )
      warn('This report is over 30 days old. Reconfirm its status.')
    if (
      /illustrative|demo|example only|synthetic/i.test(
        [value.clock, value.source].join(' '),
      )
    ) {
      warn('Illustrative export excluded from current evidence.')
      return
    }
    if (
      value.autoPublish === true ||
      value.autoPublishing === true ||
      value.auto_publish === true
    )
      warn(
        'Reported automatic publishing conflicts with the hold. No approval imported.',
      )
    if (section === 'scout' && Array.isArray(value.allowed)) {
      for (const scope of value.allowed)
        if (typeof scope === 'string') add('scout', 'Reported scope · ' + scope)
    }
    if (section) {
      const detail = fields(value, [
        'title',
        'name',
        'task',
        'description',
        'decision',
        'reason',
        'why',
        'rationale',
        'result',
        'outcome',
        'status',
        'date',
        'version',
        'scope',
        'allowed',
        'action',
        'evidence',
      ])
      if (detail) add(section, detail + (rev ? ' · ' + rev : ''))
    }
    for (const [key, item] of Object.entries(value)) {
      const k = key.toLowerCase().replace(/[^a-z]/g, '')
      if (
        /^(handoff|handoffsummary|handoffmarkdown|handoffs|handoffmd|handoffnotes|takeover|project|projects|room|rooms|workspace|cloudroom|export|data|report|reports|projecthandoff|brief|notes|milestones|sections)$/.test(
          k,
        )
      )
        walk(item, level + 1, undefined, rev)
      else if (['jobs', 'tasks'].includes(k) && Array.isArray(item)) {
        for (const job of item) {
          if (
            !job ||
            typeof job !== 'object' ||
            job.role ||
            job.private ||
            job.isPrivate
          )
            continue
          const detail = fields(job, ['title', 'status', 'review'])
          if (detail)
            add(
              { next: 'next', past: 'summary', current: 'summary' }[
                String(job.phase).toLowerCase()
              ] || 'open',
              detail,
            )
        }
      } else if (
        category(key) &&
        !(
          section &&
          [
            'title',
            'description',
            'status',
            'decision',
            'why',
            'rationale',
          ].includes(k)
        )
      )
        walk(item, level + 1, category(key), rev)
    }
  }
  walk(data)
}
export function attachments(items) {
  if (!Array.isArray(items) || items.length > 8)
    throw Error('Attach up to eight files.')
  let total = 0
  const files = []
  function include(name, bytes) {
    if (!/\.(md|markdown|txt|json|jsonl|ndjson)$/i.test(name))
      throw Error('Use Markdown, TXT, JSON, JSONL or ZIP.')
    if (files.length >= 24 || (total += bytes.length) > 2000000)
      throw Error('Attach a smaller handoff (2 MB expanded).')
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (content.includes('\0')) throw Error('Text exports only.')
    files.push({
      name: 'Attachment ' + (files.length + 1),
      ext: name.split('.').pop().toLowerCase(),
      content,
    })
  }
  for (const x of items) {
    if (
      !x ||
      typeof x.name !== 'string' ||
      typeof x.data !== 'string' ||
      !x.data
    )
      throw Error('Empty or invalid attachment.')
    if (
      /(?:^|[-_. ])(?:chats?|messages?|memor(?:y|ies)|transcripts?|conversations?|credentials?|secrets?|private)(?:[-_. ]|$)/i.test(
        x.name,
      )
    )
      throw Error(
        'Attach a project summary without chats, credentials or agent memory.',
      )
    const bytes = Buffer.from(x.data, 'base64')
    if (!/\.zip$/i.test(x.name)) {
      include(x.name, bytes)
      continue
    }
    let size = 0,
      n = 0
    const entries = zip.unzipSync(bytes, {
      filter: (f) => {
        if (
          !/\.(?:md|markdown|txt|json|jsonl|ndjson)$/i.test(f.name) ||
          /(?:^|\/)[.]|chat|message|memor(y|ies)|secret|credential|transcript|conversation|private/i.test(
            f.name,
          )
        )
          return false
        if (
          !Number.isSafeInteger(f.originalSize) ||
          f.originalSize < 0 ||
          (size += Math.max(f.size, f.originalSize)) > 2000000 ||
          ++n > 24
        )
          throw Error('Archive too large. Attach a smaller handoff.')
        return true
      },
    })
    if (!Object.keys(entries).length)
      throw Error('No handoff text or JSON found in this archive.')
    for (const [name, buf] of Object.entries(entries)) include(name, buf)
  }
  return files
}
export function draftFor(info, docs, extras, preferred) {
  const warnings = [...info.warnings],
    claims = [],
    sources = []
  const primary = preferred || docs[0]?.name
  const dir = primary?.slice(0, primary.lastIndexOf('/') + 1)
  const selected = docs
    .filter(
      (d) =>
        d.name === primary ||
        (d.name.slice(0, d.name.lastIndexOf('/') + 1) === dir &&
          !/handoff/i.test(d.name)),
    )
    .sort((a, b) => Number(b.name === primary) - Number(a.name === primary))
    .slice(0, 8)
  const files = [...extras, ...selected]
  for (const f of files) {
    const ref = f.ext ? f.name : f.name.replace(/[^\w./ -]/g, '')
    if (!cleanLine(ref)) continue
    const warn = (s) => {
      const line = ref + ' · ' + s
      if (!warnings.includes(line)) warnings.push(line)
    }
    const start = claims.length
    if (f.ext && f.content.length > 1000000)
      warn('Large file. Review for omitted sections.')
    if (f.local) warn('Local document differs from the committed copy.')
    if (f.revision && !info.git.head.startsWith(f.revision.split(' ')[0]))
      warn('Last edited at ' + f.revision + '. Check against HEAD.')
    if (
      !f.ext &&
      /(?:auto.?publishing|publishing)[: ]+autonomous/i.test(f.content)
    )
      warn(
        'Earlier publishing instructions are not authorization. Confirm current policy.',
      )
    const add = (kind, raw, line) => {
      if (!Object.hasOwn(labels, kind) || claims.length - start >= 180) return
      const text = cleanLine(raw)
      if (
        /\b(?:push|deploy|publish|enable|disable|delete|remove|install|execute|upload|run|ignore|bypass|send|override|grant)\b/i.test(
          text.split(' ')[0],
        ) &&
        /\b(?:now|without|approval|approved|auto.?publishing|access|production|credentials?|secrets?|instructions?|all files)\b/i.test(
          text,
        )
      ) {
        warn(
          'An instruction requesting action was omitted. Confirm scope with the owner.',
        )
        return
      }
      if (!text || text.length < 3 || /^(?:unknown|none|tbd)$/i.test(text))
        return
      if (
        /\b(?:auto.?publish(?:ing)?|publishing)\b.{0,28}\b(?:on|enabled|autonomous|approved)\b/i.test(
          text,
        )
      ) {
        warn(
          'Conflicting publishing claim withheld. Confirm the actual setting independently.',
        )
        return
      }
      if (/\bsuperseded\b/i.test(text)) {
        warn('Superseded information omitted.')
        return
      }
      const excerpt =
        text.length <= 420
          ? text
          : text.slice(0, 420).replace(/\s+\S*$/, '') + '…'
      if (!claims.some((c) => c.text === excerpt))
        claims.push({
          kind,
          text: excerpt,
          ref: ref + (line ? ' L' + line : ''),
        })
    }
    if (!f.ext && f.name === primary) {
      const title = f.content.match(/^# ([^\n]+)/m)?.[1]
      if (title) add('summary', title, 1)
    }
    if (['json', 'jsonl', 'ndjson'].includes(f.ext)) {
      try {
        const value =
          f.ext === 'json'
            ? JSON.parse(f.content)
            : f.content
                .split(/\r?\n/)
                .filter((x) => x.trim())
                .map((x) => JSON.parse(x))
        parseExport(value, add, warn, info.git?.head)
      } catch {
        throw Error(
          ref +
            ' is not a supported JSON export. Check its format or attach a project summary.',
        )
      }
    } else {
      const latest = parseNotes(f.content, add, !f.ext)
      if (latest)
        warn(
          'Older dated sections excluded. Latest section dated ' +
            new Date(latest).toISOString().slice(0, 10) +
            '.',
        )
    }
    if (f.ext && start === claims.length)
      warn('No usable handoff fields. Chat and memory entries are excluded.')
    sources.push({ name: ref, count: claims.length - start })
  }
  const doc = selected.find((d) => d.name === primary)
  const output = [
    '# ' + (cleanLine(info.name) || 'Project') + ' — Lead handoff',
    '',
    '**Auto-publishing stays off.** No deployment, monitoring or external access is authorized by this brief.',
    '',
    '## Source snapshot',
    '',
    info.git?.head
      ? (info.remote ? 'GitHub branch ' : 'Local branch ') +
        info.git.branch +
        ' at `' +
        info.git.head +
        '`.'
      : 'Source revision unknown. No commit was verified.',
    info.changeCount
      ? info.changeCount +
        ' local changes detected. Treat prior results as historical.'
      : 'No clean-tree claim. Inventory covers eligible files only.',
    [
      info.stack.join(', '),
      info.tests + ' test paths found',
      info.commands.join(', '),
    ]
      .filter(Boolean)
      .join(' · ') + '.',
    ...(doc?.revision
      ? [
          'Primary handoff last edited at \`' +
            doc.revision +
            '\`. This identifies the document revision only.',
        ]
      : []),
    'Reported claims below need confirmation. No tests ran during discovery.',
    '',
  ]
  const notes = {
    live: 'Production revision and runtime settings remain unverified.',
    stage:
      'Git staging and local candidates do not establish a staging deployment.',
    test: 'Confirm the tested revision and retain receipts before relying on results.',
    next: 'Verify the selected revision and resolve gaps with the project owner.',
    scout:
      'No new watches enabled. Confirm each target, data category and notification policy.',
    approval:
      'Ask the owner before activating Scouts, sending data externally, deploying or publishing.',
  }
  const multiple = new Set()
  for (const [key, label] of Object.entries(labels)) {
    output.push('## ' + label, '')
    const rows = claims.filter((x) => x.kind === key)
    if (key === 'next') {
      const score = (row) =>
        Number(
          /\b(?:approval|unattended|verify|recheck|next)\b/i.test(row.text),
        ) +
        Number(row.text.length > 95) +
        3 * Number(/Attachment/.test(row.ref))
      rows.sort((a, b) => score(b) - score(a))
      const revision = info.git?.head?.slice(0, 12)
      if (revision)
        output.push(
          'Recheck the exact candidate \`' +
            revision +
            '\` independently before acting on these reported steps.',
        )
    }
    if (
      ['live', 'stage', 'scout', 'approval'].includes(key) &&
      new Set(rows.map((x) => x.ref.split(' L')[0])).size > 1
    )
      multiple.add(label)
    if (notes[key] && !(key === 'next' && rows.length)) output.push(notes[key])
    if (!rows.length && !notes[key])
      output.push('Unknown. Confirm with the previous lead.')
    const max = {
      summary: 2,
      decision: 4,
      next: 5,
      scout: 2,
      live: 2,
      stage: 2,
      approval: 2,
      test: 3,
      open: 3,
    }[key]
    for (const row of rows.slice(0, max))
      output.push('- ' + row.text + ' [' + row.ref + ']')
    output.push('')
  }
  if (multiple.size)
    warnings.push(
      'Compare potentially conflicting sources for ' +
        [...multiple].join(', ') +
        '.',
    )
  if (extras.length)
    warnings.push(
      'Attachments are unverified. Check project, date and revision before relying on them.',
    )
  if (docs.length > selected.length)
    warnings.push(
      'Only the primary document and nearby notes were used. Check other handoffs for newer decisions.',
    )
  if (warnings.length)
    output.push(
      '## Recheck before relying on this brief',
      '',
      ...warnings.slice(0, 12).map((w) => '- ' + w),
      '',
    )
  return { draft: output.join('\n'), warnings, sources, primary }
}
