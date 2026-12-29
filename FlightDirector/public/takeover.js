import {joinIntro,joinCopy,recommend,joinAdvanced} from './publish.js'
import { info } from './help.js'
// No local storage. Keep attachments and unsaved edits in this dialog only.
export function openTakeover(
  { state, esc, I, go, sync, toast, rolesFor },
  initial = '',
  remote = null,
) {
  const dialog = document.querySelector('dialog')
  const q = (selector) => dialog.querySelector(selector)
  const chief = state.agents[0]
  const controller = new AbortController()
  const signal = controller.signal
  const leads = state.agents.filter((a) => rolesFor(a).includes('Lead'))
  let folder = initial,
    readOnly = true,full=false,
    files = [],
    result,
    choice,
    review,
    working = false
  const button = (act, label, icon, cls = 'secondary', attrs = '') =>
    `<button type="button" data-take="${act}" class="${cls}" ${attrs}>${icon ? I(icon, 16) : ''}${esc(label)}</button>`
  const cancel = button('cancel', 'Cancel', '', 'link')
  const back = button('setup', 'Back', 'ArrowLeft', 'link')
  const option = (value, label, selected) =>
    `<option value="${esc(value)}" ${selected ? 'selected' : ''}>${esc(label)}</option>`
  const hint = (label, icon = 'ShieldCheck') =>
    `<div class="tk-hint">${I(icon, 17)}<span>${esc(label)}</span></div>`
  const details = (title, content, open = false) =>
    `<details class="tk-block" ${open ? 'open' : ''}><summary>${esc(title)}</summary><div class="tk-body">${content}</div></details>`
  async function api(op, data,route='/takeover') {
    const response = await fetch(route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-fd': state.nonce },
      body: JSON.stringify({ op, ...data }),
      signal,
    })
    const value = await response.json()
    if (value.error) throw Error(value.error)
    if (signal.aborted || !dialog.open) throw Error('Cancelled')
    return value
  }
  function draw(step, body, controls) {
    dialog.classList.toggle('tk-wide', step === 1)
    dialog.innerHTML = `<div class="bar"><div class="row">${I('FolderOpen', 21, 'var(--yellow)')}<h2 id="tk-title">Join an existing project</h2>${info('takeover')}</div>${button('cancel', '', 'X', 'icon', 'aria-label="Close"')}</div>
   <div class="tk-steps">${['Choose your project', 'Let your AI team learn about it', 'Start working'].map((title, i) => `<span ${i === step ? 'aria-current="step"' : ''} class="${i <= step ? 'tk-lit' : ''}"><b>${i < step ? I('Check', 13) : i + 1}</b>${title}</span>`).join('')}</div>
   <div class="tk-scroll stack">${body}</div>
   <div class="tk-foot stack tight"><small id="tk-progress" role="status"></small><div id="error" class="red break" role="alert"></div><div class="between cluster">${controls}</div></div>`
    dialog.scrollTop = 0
    q('.tk-scroll').scrollTop = 0
    if (!dialog.open) dialog.showModal()
    q(
      'input:not([type="checkbox"]),select,textarea,.tk-scroll [tabindex]',
    )?.focus({ preventScroll: true })
  }
  function setup() {
    result = choice = review = null
    draw(
      0,
      (remote?joinIntro(remote,esc):
        `<div><h2>Choose a folder</h2><p>FD will prepare a summary here on your computer.</p></div>
   <div><label for="tk-path">Project folder</label><div class="row tk-path"><input id="tk-path" placeholder="Absolute path or ~/Projects/my-app" autocomplete="off" value="${esc(folder)}">${button('browse', 'Browse', 'FolderOpen')}</div><div id="tk-browser"></div></div>`) +
        `
   <div><div class="between cluster"><h3>Add notes <small>· Optional</small></h3>${button('attach', 'Attach files', 'Paperclip', 'link')}</div>
    <input type="file" hidden multiple id="tk-files" accept=".md,.markdown,.txt,.json,.jsonl,.ndjson,.zip">
    <button type="button" class="tk-drop" data-take="attach">${I('Upload', 21)}<strong>Drop notes or a Cloudroom export here</strong><small>Markdown, TXT, JSON, JSONL or ZIP · 1 MB combined</small></button>
    <div id="tk-list"></div><p class="small">Skip this if you have no notes. Attachments stay here. Check the summary for private information.</p></div>
   ${remote ? '' : `<label class="row"><input type="checkbox" id="tk-ro" ${readOnly ? 'checked' : ''}>Keep the original folder read-only</label>`}
   ${hint('Preview only. Nothing is saved or sent to AI.')}`,
      cancel + button('preview', 'Preview project', 'ArrowRight', 'primary'),
    )
    showFiles()
  }
  function showFiles() {
    q('#tk-list').innerHTML = files
      .map(
        (f, i) =>
          `<div class="row"><span class="break grow">${i + 1}. ${esc(f.name)}</span><small>${Math.ceil(f.size / 1024)} KB</small>${button('remove', '', 'X', 'icon', 'aria-label="Remove attachment ' + (i + 1) + '" data-index="' + i + '"')}</div>`,
      )
      .join('')
  }
  function attach(list) {
    const next = files.concat([...list])
    if (next.length > 8 || next.reduce((n, f) => n + f.size, 0) > 1000000)
      throw Error('Choose up to eight files totaling at most 1 MB.')
    if (
      next.some(
        (f) =>
          !f.size ||
          !/\.(md|markdown|txt|json|jsonl|ndjson|zip)$/i.test(f.name),
      )
    )
      throw Error('Choose non-empty handoff text, JSON or ZIP files.')
    files = next
    showFiles()
  }
  async function browse(path) {
    let view
    try {
      view = await api('browse', { folder: path })
    } catch (e) {
      if (!path) throw e
      view = await api('browse', {})
    }
    const { dir, folders, parent, sep } = view
    q('#tk-browser').innerHTML =
      `<div class="tk-block stack tight"><div class="row">${button('dir', '', 'ArrowLeft', 'icon', `data-path="${esc(parent)}" aria-label="Parent directory"`)}<strong class="break grow">${esc(dir)}</strong></div>
    <div class="tk-folders">${folders.map((n) => button('dir', n, 'FolderOpen', 'link', `data-path="${esc(dir + (dir.endsWith(sep) ? '' : sep) + n)}"`)).join('') || '<small>No subfolders</small>'}</div>
    ${view.truncated ? '<small>First 500 folders. You can also enter an exact path.</small>' : ''}
    <div class="between">${button('dismiss', 'Close', '', 'link')}${button('choose', 'Use this folder', 'Check', 'secondary', `data-path="${esc(dir)}"`)}</div></div>`
  }
  async function preview(primary) {
    const attachments = await Promise.all(
      files.map(async (f) => {
        const bytes = new Uint8Array(await f.arrayBuffer())
        let binary = ''
        for (let i = 0; i < bytes.length; i += 8192)
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
        return { name: f.name, data: btoa(binary) }
      }),
    )
    const r = await api('preview', {
      folder,
      remote,
      readOnly,
      attachments,
      primary,
    })
    result = r
    folder = r.info.root
    choice = {
      name: r.info.name.slice(0, 80),
      lead: leads[0]?.id,
      draft: r.draft,
      selected: [],
      write: false,
    }
    full=!!remote&&!state.github?.repos?.find(r=>r.id===remote.id)?.locked&&remote.id!==990000000000002
    if(!primary&&full&&!r.linked)await recommend(r,choice,api)
    edit()
  }
  function snapshot() {
    choice.name = q('#tk-name').value
    choice.lead = q('#tk-lead').value
    choice.draft = q('#tk-draft').value
    full=!!q('#tk-full')?.checked
    choice.write = !!q('#tk-write')?.checked
    choice.selected = [...dialog.querySelectorAll('[name=copy]:checked')].map(
      (input) => input.value,
    )
  }
  function edit() {
    const { info, docs, primary, sources, warnings, linked } = result
    const { git } = info
    const selected = new Set(choice.selected)
    draw(
      1,
      `<div class="tk-layout"><div class="stack tk-data">
   <div class="stack tight">
   <label>Project name<input id="tk-name" maxlength="80" value="${esc(choice.name)}"></label>
   <label>Project lead<select id="tk-lead">${leads.map((a) => option(a.id, a.name, a.id === choice.lead)).join('')}</select></label></div>
   ${joinAdvanced(info,remote,linked,full,esc,details)}
   ${details('Choose files for the team', `<p>Only selected files and the summary may go to AI when work starts.</p><input id="tk-find" type="search" aria-label="Filter project files" placeholder="Filter by path"><div class="cluster">${button('all', 'Select visible', 'Check', 'link')}${button('none', 'Clear all', '', 'link')}${remote ? button('screen','Check for private files','ShieldCheck') : ''}</div><p id="tk-screen" role="status" class="small break"></p><div class="tk-copies">${info.available.map((f) => `<label class="row"><input type="checkbox" name="copy" value="${esc(f.name)}" data-size="${f.size}" ${selected.has(f.name) ? 'checked' : ''}><span class="break grow">${esc(f.name)}</span><small>${Math.ceil(f.size / 1024)} KB</small></label>`).join('') || 'No eligible source files.'}</div><small>Choose up to 500 files. Allow room for file names and the handoff within 4 million characters.</small>`, false)}

   ${info.incoming ? details('Upstream changes · ' + info.incoming.count, '<small>Since ' + esc(info.incoming.head.slice(0, 12)) + ' · Up to 80 eligible paths. FD edits stay in the earlier snapshot.</small>' + info.incoming.paths.map(([n, type]) => '<div class="break"><small>' + esc(type) + '</small> ' + esc(n) + '</div>').join(''), !!info.incoming.count) : ''}
   <details class="tk-block"><summary>Advanced · Notes and history</summary>${docs.length ? `<label>Primary document<select id="tk-source">${docs.map((n) => option(n, n, n === primary)).join('')}</select></label>` : ''}
   ${details('Sources · ' + sources.length, sources.map((d) => `<div class="break">${esc(d.name)} <small>· ${d.count} findings</small></div>`).join('') || 'No structured notes found. Enter the missing details in the draft.')}
   ${git?.trees.length ? details('Other checkouts · ' + git.trees.length, git.trees.map((t) => button('tree', t.branch + ' · ' + t.id, 'GitBranch', 'link', `data-path="${esc(t.folder)}"`)).join('')) : ''}
   ${git?.log.length ? details('Recent commits · ' + git.log.length, git.log.map((r) => `<div class="break"><code>${esc(r.id.slice(0, 8))}</code> ${esc(r.date)}<p>${esc(r.subject)}</p></div>`).join('')) : ''}
   ${info.changes.length ? details('Local changes', info.changes.map(([n, type]) => `<div class="break"><small>${esc(type)}</small> ${esc(n)}</div>`).join('') + '<small>Up to 80 entries. Only eligible paths were compared.</small>') : ''}

   </details>
   </div><div class="stack tight tk-editor">
    <h2>What your team will know</h2>
    <p>Your team can read the project summary and the files you choose when you start work. You’ll see the exact summary before importing.</p>
    <p class="small">Check that it describes what’s ready, what still needs work and what to do next. Edit anything private or out of date.</p>
    ${linked ? hint('Already linked. This scan cannot replace the saved project.') : ''}
    ${warnings.length ? details('Things to check · ' + warnings.length, warnings.map((w) => '<div class="break">' + esc(w) + '</div>').join('')) : ''}
    <details class="tk-block"><summary>Read or edit the summary</summary><textarea aria-label="Editable team summary" id="tk-draft" spellcheck="false" maxlength="18000">${esc(choice.draft)}</textarea></details>
    <p class="small">No tests or AI work have run.</p>
    ${readOnly || info.existing || linked ? hint(remote ? 'Only your copy changes.' : info.existing ? 'Original HANDOFF.md protected. Only the FD copy can be saved.' : 'Read-only folder · Save to Flight Director only.') : `<label class="row"><input type="checkbox" id="tk-write" ${choice.write ? 'checked' : ''}>Also create HANDOFF.md in the selected folder</label>`}
   </div></div>`,
      back +
        `<div class="cluster"><small id="tk-total" aria-live="polite"></small>${linked ? button('existing', 'Open saved project', 'ArrowRight', 'primary') : button('review', 'Review import', 'ArrowRight', 'primary')}</div>`,
    )
    count()
  }
  function count() {
    const copies = [...dialog.querySelectorAll('[name=copy]:checked')]
    const size = copies.reduce((n, el) => n + Number(el.dataset.size), 0)
    q('[data-take=review]')?.toggleAttribute('disabled', copies.length > 500 || size > 4000000)
    q('#tk-total').textContent =
      copies.length +
      ' team files · ' +
      Math.ceil(size / 1024) +
      ' KB'
  }
  function inline(line) {
    return esc(line)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\`([^\`]+)\`/g, '<span class="tk-code">$1</span>')
  }
  function confirmView() {
    const { destination, lead } = review
    draw(
      2,
      `<div class="tk-facts">
   <div class="between cluster"><h2 class="break">${esc(choice.name)}</h2><span class="green">Publishing off</span></div>
   <p>Lead · ${esc(lead)} · ${choice.selected.length} files for your team</p>
   ${full?'<p>Download the full project to this computer after saving.</p>':''}
   </div>
   ${destination ? `<div class="notice break">This will also create <strong>${esc(destination)}</strong> in the original folder. No Git commit or push.</div>` : hint(remote ? 'No changes to GitHub.' : 'The original folder stays read-only. FD will store the approved snapshot locally.')}
   ${choice.selected.length ? details('Selected source files', choice.selected.map((n) => '<div class="break">' + esc(n) + '</div>').join('')) : ''}
   <div class="tk-paper" tabindex="0" aria-label="Final team summary">${choice.draft
     .split('\n')
     .map((line) =>
       line.startsWith('# ')
         ? '<h2>' + esc(line.slice(2)) + '</h2>'
         : line.startsWith('## ')
           ? '<h3>' + esc(line.slice(3)) + '</h3>'
           : '<p>' + inline(line) + '</p>',
     )
     .join('')}</div>
   ${details('Advanced · HANDOFF.md', '<pre>' + esc(choice.draft) + '</pre>')}
   ${full?'<p class="small">The full copy may include private files. Keep it secure.</p>':''}`,
      `<div class="tk-consent"><label class="row"><input type="checkbox" id="tk-approve" aria-describedby="tk-privacy" required>I checked the summary and selected files for private information${destination ? ' and approve creating HANDOFF.md in this folder' : ''}.</label>
   <p id="tk-privacy" class="small">Importing won’t start AI work. When you start work, your AI team may receive the summary and selected files.</p></div>`+
      button('edit', 'Back', 'ArrowLeft', 'link') +
        button(
          'save',
          destination ? 'Create file & save' : 'Import project',
          'Check',
          'primary',
          'disabled',
        ),
    )
  }
  async function action(el) {
    const op = el.dataset.take
    if (op === 'cancel') {
      dialog.close()
      return
    }
    if (op === 'all' || op === 'none') {
      for (const box of dialog.querySelectorAll('[name=copy]'))
        if (op === 'none' || !box.parentElement.hidden)
          box.checked = op === 'all'
      return count()
    }
    if (op === 'screen') {
      snapshot()
      const note = q('#tk-screen')
      note.textContent = 'Checking selected files on GitHub…'
      const {blocked} = await api('screen',{ticket:result.ticket,...choice})
      for (const box of dialog.querySelectorAll('[name=copy]'))
        if (blocked.includes(box.value)) box.checked = false
      note.textContent = blocked.length
        ? 'Left out for privacy or unsupported content. Review before saving. ' + blocked.join(', ')
        : 'No warnings for this selection. Check your files before sharing.'
      return count()
    }
    if (op === 'setup') return setup()
    if (op === 'attach') return q('#tk-files').click()
    if (op === 'remove') {
      files.splice(+el.dataset.index, 1)
      return showFiles()
    }
    if (op === 'browse') return browse(q('#tk-path').value.trim() || undefined)
    if (op === 'dir') return browse(el.dataset.path)
    if (op === 'dismiss' || op === 'choose') {
      if (op === 'choose') q('#tk-path').value = el.dataset.path
      q('#tk-browser').replaceChildren()
      return
    }
    if (op === 'preview') {
      if(remote){q('#tk-progress').textContent='Checking files and preparing the summary…';return preview()}
      folder = q('#tk-path').value.trim()
      readOnly = q('#tk-ro').checked
      if (!folder) throw Error('Choose the project folder first.')
      return preview()
    }
    if (op === 'tree') {
      readOnly = true
      folder = el.dataset.path
      return setup()
    }
    if (op === 'existing') {
      dialog.close()
      go('Projects', result.linked)
      return
    }
    if (op === 'edit') { edit();q('#tk-draft').closest('details').open=true;return }
    if (op === 'review') {
      snapshot()
      review = await api('review', { ticket: result.ticket, ...choice })
      confirmView()
    }
    if (op === 'save' && q('#tk-approve').checked) {
      dialog.dataset.committing = 'true'
      let done
      try {
        done = await api('save', {
          ticket: review.ticket,
          ...choice,
          approved: true,
        })
        q('[data-take=save]').disabled=true
        if(full)await joinCopy(done,api,result.info.git?.head,q)
      } finally {
        delete dialog.dataset.committing
      }
      dialog.close()
      await sync()
      go('Projects', done.project)
      toast(done.message||'Project saved · Choose Work on project when ready')
    }
  }
  async function run(fn) {
    if (working) return
    working = true
    q('#error').textContent = ''
    dialog.setAttribute('aria-busy', 'true')
    try {
      await fn()
    } catch (e) {
      if (dialog.open && !signal.aborted) q('#error').textContent = e.message
    } finally {
      if(q('#tk-progress'))q('#tk-progress').textContent=''
      working = false
      dialog.removeAttribute('aria-busy')
    }
  }
  dialog.addEventListener(
    'click',
    (e) => {
      const el = e.target.closest('[data-take]')
      if (el?.dataset.take === 'cancel' && !dialog.dataset.committing) {
        dialog.close()
        return
      }
      if(dialog.dataset.committing)return
      if (el) run(() => action(el))
    },
    { signal },
  )
  dialog.addEventListener(
    'change',
    (e) => {
      const el = e.target
      if (el.id === 'tk-files')
        run(() => {
          attach(el.files)
          el.value = ''
        })
      if (el.id === 'tk-approve') q('[data-take=save]').disabled = !el.checked
      if (el.name === 'copy') count()
      if (el.id === 'tk-source')
        run(async () => {
          if (
            q('#tk-draft').value !== result.draft &&
            !confirm(
              'Regenerate the draft from this document? Your draft edits will be replaced.',
            )
          ) {
            el.value = result.primary
            return
          }
          snapshot()
          const prev = choice,keep=full
          await preview(el.value)
          full=keep
          choice = { ...prev, draft: result.draft }
          edit()
        })
    },
    { signal },
  )
  dialog.addEventListener(
    'input',
    (e) => {
      if (e.target.id === 'tk-find')
        for (const input of dialog.querySelectorAll('[name=copy]'))
          input.parentElement.hidden = !input.value
            .toLowerCase()
            .includes(e.target.value.toLowerCase())
      if (e.target.id === 'tk-name') {
        const doc = q('#tk-draft')
        const heading = '# ' + choice.name + ' — Lead handoff'
        if (doc.value.startsWith(heading))
          doc.value =
            '# ' +
            e.target.value +
            ' — Lead handoff' +
            doc.value.slice(heading.length)
        choice.name = e.target.value
      }
      if (e.target.id === 'tk-draft') count()
    },
    { signal },
  )
  dialog.addEventListener('dragover', (e) => e.preventDefault(), { signal })
  dialog.addEventListener(
    'drop',
    (e) => {
      e.preventDefault()
      if (q('#tk-files')) run(() => attach(e.dataTransfer.files))
    },
    { signal },
  )
  dialog.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' && e.target.id === 'tk-path')
        q('[data-take=preview]').click()
    },
    { signal },
  )
  dialog.addEventListener(
    'cancel',
    (e) => {
      if (dialog.dataset.committing) e.preventDefault()
    },
    { signal },
  )
  dialog.addEventListener(
    'close',
    () => {
      controller.abort()
      dialog.removeAttribute('aria-labelledby')
      dialog.classList.remove('takeover', 'tk-wide')
      if (!dialog.open) dialog.replaceChildren()
    },
    { once: true },
  )
  dialog.setAttribute('aria-labelledby', 'tk-title')
  dialog.classList.add('takeover')
  setup()
}
