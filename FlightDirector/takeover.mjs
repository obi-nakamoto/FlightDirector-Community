import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { browse, inventory, hash } from './inventory.mjs'
import { attachments, draftFor, validateDraft, cleanLine } from './brief.mjs'
import { rolesFor } from './public/roles.mjs'
import { apply, sourceIndex } from './director.mjs'

const fail = (message) => {
  throw Error(message)
}
function changeset(b) {
  const { name, lead, selected, draft, write } = b
  if (
    !cleanLine(name) ||
    name.length > 80 ||
    typeof lead !== 'string' ||
    !Array.isArray(selected) ||
    selected.length > 500 ||
    !selected.every((f) => typeof f === 'string') ||
    new Set(selected).size !== selected.length ||
    typeof write !== 'boolean'
  )
    fail('Check the name, lead and selected files.')
  validateDraft(draft)
  return {
    name: name.trim(),
    lead,
    selected: [...selected].sort(),
    draft,
    write,
  }
}
// Tickets retain no attachments, file contents or drafts. Closing the dialog
// discards the browser copy. All preview operations bypass the state writer.
export function takeovers(engine, save, github) {
  const tickets = new Map()
  const issue = (record) => {
    for (const [key, v] of tickets)
      if (v.until < Date.now()) tickets.delete(key)
    if (tickets.size >= 40) tickets.delete(tickets.keys().next().value)
    const key = randomBytes(24).toString('hex')
    tickets.set(key, { ...record, until: Date.now() + 30 * 60000 })
    return key
  }
  return async (b) => {
    if (b.op === 'browse') return browse(b.folder)
    if (b.op === 'preview') {
      const { info, documents, remote } = b.remote
        ? await github.inventory(b.remote)
        : await inventory(b.folder)
      const rank = (d) =>
        Number(/handoff|takeover/i.test(d.name)) * 20 +
        Number(d.name === 'HANDOFF.md') * 10 +
        Number(d.name === 'README.md') * 5
      documents.sort(
        (a, b) =>
          rank(b) - rank(a) ||
          b.modified - a.modified ||
          a.name.localeCompare(b.name),
      )
      const primary = documents.find((d) => d.name === b.primary)?.name
      const result = draftFor(
        info,
        documents,
        attachments(b.attachments || []),
        primary,
      )
      const linked = engine.s.projects.find(
        (p) => p.takeover?.root === info.root,
      )
      const ticket = issue({
        root: info.root,
        stamp: info.stamp,
        existing: info.existing,
        remote,
        readOnly: !!remote || b.readOnly !== false,
      })
      return {
        ticket,
        info,
        ...result,
        docs: documents.map((d) => d.name),
        linked: linked?.id,
      }
    }
    const t = tickets.get(b.ticket)
    if (!t || t.until < Date.now())
      fail('Preview expired. Reopen the folder to continue.')
    if (b.op === 'screen' && t.remote && !t.sha)
      return github.inventory(t.remote, changeset(b).selected, true)
    const change = changeset(b),
      sha = hash(JSON.stringify(change))
    if (change.write && (t.readOnly || t.existing))
      fail('Folder is read-only or already contains HANDOFF.md.')
    const lead = engine.s.agents.find(
      (a) => a.id === change.lead && rolesFor(a).includes('Lead'),
    )
    if (!lead) fail('Choose an available project lead.')
    if (b.op === 'review' && !t.sha) {
      return {
        ticket: issue({ ...t, sha }),
        destination: change.write ? path.join(t.root, 'HANDOFF.md') : null,
        lead: lead.name,
      }
    }
    if (b.op !== 'save' || t.sha !== sha || b.approved !== true)
      fail('Review the exact changes before saving.')
    tickets.delete(b.ticket)
    const { info, sources, remote } = t.remote
      ? await github.inventory(t.remote, change.selected)
      : await inventory(t.root, change.selected)
    if (
      t.stamp !== info.stamp ||
      info.root !== t.root ||
      info.existing !== t.existing
    )
      fail('The folder or revision changed. Preview it again.')
    const state = engine.s
    if (state.projects.some((p) => p.takeover?.root === t.root))
      fail('This folder is already linked. Open the existing project.')
    const files = apply(
      {},
      [...sources]
        .map(([path, content]) => ({ path, content }))
        .concat([{ path: 'HANDOFF.md', content: change.draft }]),
      false, true,
    )
    if (!state.agents.includes(lead) || !rolesFor(lead).includes('Lead'))
      fail('The lead changed. Review again.')
    const before = state.activity.slice()
    const p = engine.create({
      name: change.name,
      brief:
        'Review the approved HANDOFF.md with the lead. Confirm the next change and its scope with the owner before implementation.',
      team: { Lead: lead.id },
      deploy: false,
    })
    const target = path.join(t.root, 'HANDOFF.md')
    let created = false
    try {
      if (p.team.Lead !== lead.id) fail('Lead no longer available.')
      if (remote) p.github = remote
      p.files = files
      p.takeover = {
        ...(remote?.id===990000000000003 && ['rules','skate','surf'].every(n=>Object.hasOwn(files,'src/'+n+'.js')) ? {sports:true} : {}),
        sourceIndex: sourceIndex(files),
        root: t.root,
        head: info.git?.head || '',
        branch: info.git?.branch || '',
        time: Date.now(),
        written: change.write,
        stamp: t.stamp,
        initial: hash(change.draft),
      }
      if (change.write) {
        if (fs.realpathSync(t.root) !== t.root)
          fail('Folder changed. Preview again.')
        // Exclusive creation only. No overwrite or link following, even on a race.
        const fd = fs.openSync(target, 'wx', 0o600)
        try {
          fs.writeFileSync(fd, change.draft)
          fs.fsyncSync(fd)
          created = true
        } finally {
          fs.closeSync(fd)
        }
      }
      save()
      return { project: p.id }
    } catch (e) {
      state.projects.splice(state.projects.indexOf(p), 1)
      state.activity = before
      if (created)
        fail(
          'HANDOFF.md was created, but FD could not save the project. Reopen the folder in read-only mode.',
        )
      if (change.write)
        fail(
          'Could not create HANDOFF.md. Check the folder and preview again. Existing files are never replaced.',
        )
      throw e
    }
  }
}
