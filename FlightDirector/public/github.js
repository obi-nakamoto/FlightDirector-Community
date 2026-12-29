import {checkCopy,checkImport,macActions,setupMac,gamePreview,signInScreen, webLogin, showDelivery} from './publish.js'
import { proposalConfirmation } from './proposals.js'
import { info } from './help.js'
import { openTakeover } from './takeover.js'

function prLink(r, repo, esc) {
  if(r.direct)return `<a href="https://github.com/${esc(repo)}/commit/${esc(r.commit)}" rel="noreferrer noopener" target="_blank">See direct update ↗</a>`
  return `<a class="gh-pr" href="https://github.com/${esc(repo)}/pull/${esc(r.number)}" rel="noreferrer noopener" target="_blank">View PR #${esc(r.number)} ↗</a>`
}
export function githubCard(p, s, { card, esc, btn, I }) {
  const ref = p.github,
    repo =
      s.github?.account.id === ref.account &&
      s.github.repos.find((x) => x.id === ref.id && x.name === ref.name)
  const canOpen = !!repo?.write && !repo.locked
  const done = p.pullRequests?.some((r) => r.signature === p.checked)
  const ready =
    !p.shelved &&
    p.checked &&
    ['Complete', 'Approval', 'Released'].includes(p.status)
  const status = !repo
    ? 'Disconnected'
    : repo.locked
      ? 'Read-only · Protected'
      : canOpen
        ? 'Approval required'
        : 'Read-only'
  const help = !repo
    ? 'Reconnect the original account and select this repository to pull updates.'
    : repo.locked
      ? 'Pull requests are locked for this repository.'
      : !canOpen
        ? 'Use Manage to allow individually approved pull requests.'
        : done
          ? 'This revision already has a pull request.'
          : ready
            ? 'Review the exact changes before approving a new branch and pull request.'
            : 'Complete independent review and lead sign-off to prepare a pull request.'
  return card(
    'GitHub · Project Takeover',
    `<div class="stack">
    <div class="between cluster"><div class="row">${I('GitBranch', 17, 'var(--yellow)')}<strong class="break">${esc(ref.name)}</strong></div><small class="green">${status}</small></div>
    <div><div class="row"><span class="break">${esc(ref.branch)}</span><code title="${esc(ref.head)}">${esc(ref.head.slice(0, 12))}</code></div>
    <p class="small">${ref.imported.length} source files pulled · Separate FD snapshot · HANDOFF.md stays local</p></div>
    ${p.takeover?.sports?'<strong>Ski &amp; Snowboard · Surf · Skate</strong><small>All three sports are in scope. The original handoff below describes earlier work. Choose Play on this Mac to try the full game in solo mode. Check multiplayer separately before publishing.</small>':''}
    ${p.fullCopy?'<p class="small break">Full download · '+p.fullCopy.count+' files at '+esc(p.fullCopy.head.slice(0,10))+' · Home / '+esc(p.fullCopy.folder)+' / app</p>':''}
    <details><summary>HANDOFF.md · Approved draft</summary><pre>${esc(p.files['HANDOFF.md'])}</pre></details>
    <p>${help}</p>
    ${p.delivery?.state==='waiting'?'<small>One automatic draft approved for this task</small>':''}
    ${p.delivery?.state==='held'?'<p class="yellow break">'+esc(p.delivery.reason)+'</p>':''}
    ${p.serverUpdate?'<small class="break">Last server update · '+esc(p.serverUpdate.state)+' · '+esc(p.serverUpdate.tip.slice(0,10))+'</small>':''}
    ${repo && !repo.locked && ref.id!==990000000000002 && p.status==='Ready' && !p.deploy && !p.shelved ? btn('checkoutRepo','Get full project','Download','secondary',p.id) : ''}
    ${canOpen && repo.private && ref.id!==990000000000002 ? btn('githubDelivery',ref.id===990000000000003?'GitHub and server updates':'GitHub workflow','GitBranch','secondary',p.id) : ''}
    ${p.pendingGithub ? `<p class="yellow break">Unconfirmed update to ${esc(p.pendingGithub.branch)}.</p>` : ''}
    ${(p.pullRequests || []).map((r) => `<div class="between cluster"><span class="break">${esc(r.title)} · ${esc(r.commit.slice(0, 8))}</span>${prLink(r, ref.name, esc)}</div>`).join('')}
    <div class="cluster">${repo ? btn('pullLatest', 'Pull latest', 'Download') : ''}${canOpen && ready && !done ? btn('pullRequest', 'Review changes', 'GitBranch', 'primary') : ''}</div></div>`,
    btn('github', 'Manage', 'Settings', 'link'),
  )
}

export function openGithub(ctx, project, delivery = false) {
  const { state, esc, I, sync } = ctx
  const dialog = document.querySelector('dialog'),
    q = (s) => dialog.querySelector(s)
  const controller = new AbortController(),
    { signal } = controller
  let link = state.github,
    rows = [],
    page = 1,
    more = false,
    loading = false,
    committing = false,
    review,
    chosen,
    filter = '',
    next
  const button = (
    key,
    label,
    icon = '',
    cls = 'secondary',
    value = '',
    other = '',
  ) =>
    `<button type="button" data-gh="${key}" data-id="${value}" class="${cls}" ${other}>${icon ? I(icon, 16) : ''}${esc(label)}</button>`
  const back = button('home', 'Back', 'ArrowLeft', 'link'),
    close = button('close', 'Close', '', 'link')
  const hint = (s) =>
    `<div class="tk-hint">${I('ShieldCheck', 18)}<span>${esc(s)}</span></div>`
  const account = () =>
    `<div class="between cluster"><div class="row"><span class="gh-mark">${I('GitBranch', 20)}</span><div class="stack tight"><strong>@${esc(link.account.login)}</strong><small>GitHub.com · Signed in here</small></div></div>${button('disconnect', 'Disconnect', '', 'link')}</div>`
  function draw(title, body, foot = '', wide = false) {
    dialog.classList.toggle('tk-wide', wide)
    dialog.innerHTML = `<div class="bar"><div class="row">${I('GitBranch', 20, 'var(--yellow)')}<h2 id="gh-title">${esc(title)}</h2>${info('github')}</div>${button('close', '', 'X', 'icon', '', 'aria-label="Close"')}</div>
    <div class="tk-scroll stack">${body}</div><div class="tk-foot stack tight"><div id="error" role="alert" class="red break"></div>
    <small id="gh-status" role="status"></small><div class="between cluster">${foot}</div></div>`
    if (!dialog.open) dialog.showModal()
    q('.tk-scroll').scrollTop = 0
  }
  async function api(op, data = {}) {
    const response = await fetch(op==='desktopSetup'?'/action':'/github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-fd': state.nonce },
      body: JSON.stringify({ op, ...data }),
      signal,
    })
    const result = await response.json()
    if (result.error) throw Error(result.error)
    if (signal.aborted || !dialog.open) throw Error('Cancelled')
    return result
  }
  function home() {
    if (!link?.account) {
      draw(
        'Connect GitHub',
        signInScreen(button),
        button('close','Finish setup later','','link'),
      )
      return
    }
    const repos = link.repos
    draw(
      'GitHub',
      `${account()}<div class="stack tight"><div class="between cluster"><h2>Your projects · ${repos.length}</h2>${repos.length ? button('browse', 'Add repository', 'Plus', 'link') : ''}</div>
   ${repos.map((r) => `<div class="gh-repo"><div class="grow"><strong class="break">${esc(r.name)}</strong><p class="small">${r.private ? 'Private' : 'Public'} · ${r.locked ? 'Read-only · Protected' : r.write ? 'Approved PRs' : 'Read-only'}</p></div>${button('manage', 'Access', '', 'link', r.id)}${button('open', 'Open', 'ArrowRight', 'secondary', r.id)}</div>`).join('') || '<p>Choose a project to import.</p>'}</div>
   ${hint('Importing leaves GitHub unchanged.')}`,
      close +
        (!repos.length
          ? button('browse', 'Select repositories', 'Plus', 'primary')
          : ''),
    )
  }
  function browse() {
    draw(
      'Select repositories',
      `<div class="stack tight"><label for="gh-search">@${esc(link.account.login)} · Page ${page}</label><input id="gh-search" type="search" placeholder="Filter this page by owner or repository" value="${esc(filter)}"></div>
      <div class="gh-list">${rows
        .map((r) => {
          const active = link.repos.some((x) => x.id === r.id)
          return `<div class="gh-repo" data-name="${esc(r.name)}"><div class="grow"><strong class="break">${esc(r.name)}</strong><p>${r.private ? 'Private' : 'Public'} · ${esc(r.branch)}${r.locked ? ' · Read-only lock' : ''}</p></div>${active ? `<span class="green row">${I('Check', 16)} Selected</span>${button('open','Open','ArrowRight','secondary',r.id)}` : button('select', 'Select', 'Plus', 'secondary', r.id)}</div>`
        })
        .join('')}<p id="gh-empty" hidden>No matches on this page.</p></div>`,
      `<div class="row">${page > 1 ? button('prev', 'Previous', 'ArrowLeft', 'link') : ''}${more ? button('next', 'Next page', 'ArrowRight', 'link') : ''}</div>` +
        button(
          'home',
          'Done · ' + link.repos.length + ' selected',
          'Check',
          'primary',
        ),
    )
    filterRows()
  }
  function filterRows() {
    let count = 0
    for (const row of dialog.querySelectorAll('[data-name]')) {
      row.hidden = !row.dataset.name
        .toLowerCase()
        .includes(filter.trim().toLowerCase())
      if (!row.hidden) count++
    }
    q('#gh-empty').hidden = count > 0
  }
  async function list(n) {
    const result = await api('list', { page: n })
    rows = result.repos
    page = n
    more = result.more
    filter = ''
    browse()
  }
  function manage(r) {
    draw(
      'Repository access',
      `<div><h2 class="break">${esc(r.name)}</h2><p>@${esc(link.account.login)} · ${r.write ? 'Sharing enabled' : 'Read-only'}</p></div>
    ${
      r.locked
        ? hint(
            'Protected repository. FD can read this project but cannot create branches or pull requests.',
          )
        : r.write
          ? `<p>Switch to read-only in FD to stop FD from sending future changes. Your GitHub role stays the same.</p>${button('disable', 'Switch to read-only', 'ShieldCheck')}`
          : `<p>A pull request proposes a change on a separate branch. You approve the exact files after both reviews, or authorize one eligible task in advance. Enabling this never sends changes by itself. ${r.id === 990000000000002 && r.name === 'fd-example/FlightDirector' ? 'For an FD improvement, you can separately authorize a single automatic draft PR when you send the request. ' : ''}GitHub permissions still apply.</p>
     <label class="row"><input type="checkbox" id="gh-check">Allow approved GitHub changes. Direct updates require a separate choice and permission.</label>
     ${button('enable', 'Enable pull requests', 'GitBranch', 'secondary', '', 'disabled')}`
    }
    <p>To require owner review outside FD, the repository owner must set rules on GitHub and check who can skip them. If that is unavailable, share a separate copy for review. These settings apply only inside FD. GitHub gives collaborators write access to private personal repositories. Exchange FD access files without adding a collaborator.</p><div class="tk-facts"><strong>Remove from FD</strong><p>Saved snapshots stay in FD. This ends access through this connection and leaves GitHub untouched.</p>${button('remove', 'Remove repository', 'X', 'link')}</div>`,
      back,
    )
  }
  const tools={api,draw,button,close,esc,auto:state.macSetup}
  const inspectProject=skip=>checkImport(tools,chosen,link.account.id,branch,skip)
  let selectedOnly=false
  function branch(r, names, grant, partial=false) {
    selectedOnly=partial
    draw(
      'Choose your project',
      `<div><h2 class="break">${esc(r.name)}</h2><p>${r.locked ? 'Protected · ' : ''}Read-only import · ${r.private ? 'Private' : 'Public'}</p></div>
    <p>Connected as @${esc(grant.login)} · GitHub reports ${esc(grant.grant)}. ${grant.localWrite?'FD allows proposals.':'FD will keep this copy read-only on GitHub.'} ${grant.personalPrivate?'Private personal repositories give collaborators write access.':''} Server access is separate.</p>
    <details class="tk-block"><summary>Advanced · Choose a branch</summary><label>Branch<input id="gh-branch" list="gh-names" value="${esc(r.branch)}" autocomplete="off"></label>
    <datalist id="gh-names">${names.map((x) => `<option value="${esc(x)}"></option>`).join('')}</datalist>
    <p>A branch is a version of the project. Keep the suggested one unless your team says otherwise.</p></details>
    ${hint('Next, review a private copy. This won’t change GitHub or publish anything.')}`,
      back + button('takeover', 'Continue', 'ArrowRight', 'primary'),
    )
  }
  function compose() {
    if (project.self) {
      const proposed = review?.view?.title || project.pendingGithub?.title
      const title =
        proposed?.replace(/^\[FD improvement\] /, '') ||
        project.improvement.title
      draw(
        'Review your proposal',
        '<div class="tk-facts"><strong>Private · fd-example/FlightDirector</strong><p>Compare this signed-off copy with the matching source on GitHub. Inspect the exact target and code on the next screen.</p></div><label>Proposal title<input id="gh-title-field" maxlength="88" value="' +
          esc(title) +
          '"></label>',
        close + button('preview', 'Review changes', 'ArrowRight', 'primary'),
      )
      return
    }
    const g = project.github
    if(project.pendingGithub?.direct)return draw('Did GitHub get my update?',hint('Check the shared branch. Nothing will be sent.'),close+button('reconcile','Check GitHub'))
    const previous = review?.view || project.pendingGithub
    draw(
      'Review changes',
      `<div class="tk-facts"><h2 class="break">${esc(g.name)}</h2><p class="break">Into ${esc(g.branch)} · ${esc(g.head.slice(0, 12))} · @${esc(link.account.login)}</p></div>
     <label>How should we share this?<select id="gh-route"><option value="review">Ask the owner to review first</option>${!project.deploy&&!project.auditOnly&&!project.pendingGithub?'<option value="direct">Update the shared branch directly</option>':''}</select></label>
     <small>Review creates a proposal. Send its link to the owner. FD cannot guarantee who GitHub will let merge. Direct updates require owner permission, write access and an unrestricted branch. If a teammate changed it, keep your work and choose Get latest changes.</small>
     <label>Title<input id="gh-title-field" maxlength="120" value="${esc(previous?.title || 'Update ' + project.name)}"></label>
     <label>Description<textarea id="gh-body" rows="5" maxlength="3000">${esc(previous?.body || 'Reviewed in Flight Director. Independent review and project lead sign-off completed for cycle ' + project.cycle + '.')}</textarea></label>
     <p>Only changed source files are proposed. The FD handoff, activity, agent memories and review records stay local. Check the title, description and file contents before approving.</p>`,
      close + button('preview', 'Review changes', 'ArrowRight', 'primary'),
    )
  }
  function proposal() {
    const v = review.view
    if (v.draft && project.self)
      return proposalConfirmation(v, { draw, button, esc, close })
    draw(
      v.direct?'Update '+v.base+' directly?':'Approve pull request',
      `<div class="tk-facts stack tight"><div class="between cluster"><h2 class="break">${esc(v.repo)} · ${v.private ? 'Private' : 'Public'}</h2><small>Posting as @${esc(v.login)}</small></div>
      <div class="row break">${I('GitBranch', 16)}<code>${v.direct?'Direct update':esc(v.branch)}</code> → <code>${esc(v.base)}</code></div><small class="break">Base commit · ${esc(v.head)}</small>
      <strong class="break">${esc(v.title)}</strong><p class="prose break">${v.direct?"Local note (only the title goes in the commit) · ":""}${esc(v.body)}</p></div>
      <div class="stack tight"><h3>Files to send · ${v.changes.length}</h3>
      ${v.changes
        .map(
          (
            c,
            i,
          ) => `<details class="tk-block" ${i ? '' : 'open'}><summary class="break">${c.before === null ? 'Added' : 'Modified'} · ${esc(c.path)} · ${esc(c.mode)}</summary>
       <div class="gh-compare"><div><small>Current on GitHub</small><pre>${esc(c.before ?? 'File does not exist')}</pre></div><div><small class="green">Proposed contents</small><pre>${esc(c.after)}</pre></div></div></details>`,
        )
        .join('')}</div>
     <div class="notice">${v.direct?'This updates the shared branch immediately without another review.':'This creates a separate branch and proposal.'} GitHub automation may run. FD will not update the game server.</div>
     <label class="row"><input id="gh-check" type="checkbox">I checked every file for private content and approve sending these exact changes to ${esc(v.repo)}.</label>`,
      button('compose', 'Back to draft', 'ArrowLeft', 'link') +
        button(
          'submit',
          v.direct?'Update shared branch':v.draft ? 'Create draft PR' : 'Create pull request',
          'GitBranch',
          'primary',
          '',
          'disabled',
        ),
      true,
    )
  }
  const base = () => ({project:project.id, signature:project.checked})
  let plan, copy
  function deliveryMenu() {
    showDelivery(project,{button,draw,esc,close,hint,prLink})
  }
  async function update(op) {
    if (op==='gameHelper') {
      const {script} = await api(op)
      draw('Server receiver','<p>Give this file to your server administrator. It contains no game data or keys.</p><pre>'+esc(script)+'</pre>',button('delivery','Back')+close)
      return
    }
    if (op==='planGame') {
      plan=await api(op,{...base(),alias:q('#gh-host').value.trim()})
      const v=plan.view
      draw('Confirm live update',`<div class="tk-facts stack"><strong>${esc(v.profile.host)} · port ${v.profile.port}</strong>
        <span>Deploy as ${esc(v.profile.user)}. After you approve, Fin will test this address again and stop if it changed or is unavailable.</span>
        <span>${v.direct?'Direct update':'PR #'+v.number} · ${v.passed} tests passed</span>
        <small class="break">GitHub version · ${esc(v.tip)}<br>Package SHA-256 · ${esc(v.sha256)}</small></div>
        <p class="notice">This publishes with your enrolled key. The server does not ask the owner again. We can’t see how many people are playing. Restarting ends active multiplayer sessions. Choose a quiet time. The server stops play, backs up player data and checks the health page and home page locally and publicly. If checks fail it tries to restore the previous code. Player data is never automatically rolled back.</p>
        <label class="row"><input id="gh-check" type="checkbox">I checked the build and database compatibility and approve this live restart.</label>`,
        button('delivery','Back')+button('installGame','Update live server','ArrowRight','primary','','disabled'))
      return
    }
    const result=await api(op,{...base(),approved:true,revision:project.deletionRevision,
      confirm:project.github.name,alias:plan?.view.alias,ticket:plan?.ticket})
    await sync()
    if (op==='buildGame') {
      project.gameBuild=result
      return deliveryMenu()
    }
    const status = {runDraft:'Task started. Open Flight Paths to follow the team.',
      cancelDraft:'Automatic sharing is off for this task.',
      installGame:'The server confirmed the new version and both health checks. Check a private multiplayer room now.',
      advance:'Merged version saved. Open Brief & team to describe your next change.'}
    draw('Project update',hint(status[op]),close)
  }

  async function act(el) {
    const op = el.dataset.gh,
      id = Number(el.dataset.id)
    if(macActions.includes(op))return setupMac(tools,project,el,inspectProject)
    if (op==='checkout') {
      copy=await api(op,{project:project.id,revision:project.deletionRevision,approved:true})
      await sync()
      draw('Choose more code',`<p class="break">Saved ${copy.count} files in Home / ${esc(copy.folder)} / app. Changes in FD will not modify this copy.</p>
        <p>Your original files and handoff stay in place. Only add files you want the team to read. For Demo choose Select source and tests, then Add selected files. Review the selection before saving.</p>
        ${copy.blocked.length?hint('Local copy only · '+copy.blocked.join(', ')):''}
        ${button('sources','Select source and tests')}<div class="tk-copies">${copy.available.map(f=>'<label class="row"><input type="checkbox" name="extra" value="'+esc(f.name)+'"><span class="break">'+esc(f.name)+'</span></label>').join('')}</div>`,
        close+button('expand','Add selected files','Check','primary'))
      return
    }
    if(op==='reconcile'){
      const r=await api(op,{project:project.id})
      await sync()
      return draw('GitHub checked',hint(r.earlier?'GitHub received the earlier version only. Keep your edits and compare them with Get latest changes.':r.direct?'Update confirmed. Website unchanged.':'No update visible yet. A delayed update may still arrive. Check GitHub before sending again.'),close)
    }
    if(op==='play'||op==='tools')return gamePreview(op,project,tools)
    if (op==='sources') {
      for(const c of dialog.querySelectorAll('[name=extra]')) c.checked=/^(src|tests?)\//.test(c.value)
      return
    }
    if (op==='expand') {
      const selected=[...dialog.querySelectorAll('[name=extra]:checked')].map(c=>c.value)
      await api(op,{project:project.id,ticket:copy.ticket,revision:copy.revision,approved:true,selected})
      dialog.close()
      await sync()
      return
    }
    if (op === 'delivery') return deliveryMenu()
    if (['advance','runDraft','cancelDraft','buildGame','gameHelper','planGame','installGame'].includes(op))
      return update(op)
    if (op === 'home') return home()
    if (op === 'webLogin') return webLogin(state.nonce,q('#device-step'),signal)
    if (op === 'connect') {
      link = await api('connect')
      await sync()
      home()
      return list(1)
    }
    if (op === 'disconnect') {
      if (
        !confirm(
          'Disconnect FD and remove repository selections? Your snapshots and GitHub CLI login will remain.',
        )
      )
        return
      link = await api('disconnect')
      await sync()
      return home()
    }
    if (op === 'browse') return list(1)
    if (op === 'prev' || op === 'next')
      return list(page + (op === 'prev' ? -1 : 1))
    if (op === 'select') {
      const offset = q('.tk-scroll').scrollTop
      link = await api('select', {
        id,
        name: rows.find((r) => r.id === id).name,
      })
      await sync()
      browse()
      q('.tk-scroll').scrollTop = offset
      return
    }
    if (op === 'open' || op === 'manage') {
      chosen = link.repos.find((r) => r.id === id)
      if (op === 'manage') return manage(chosen)
      return inspectProject(false)
    }
    if (['enable', 'disable', 'remove'].includes(op)) {
      if (op === 'enable' && !q('#gh-check').checked) return
      link = await api(op === 'remove' ? 'remove' : 'access', {
        id: chosen.id,
        write: op === 'enable',
        confirm: chosen.name,
      })
      await sync()
      return home()
    }
    if (op === 'takeover') {
      next = {
        name: chosen.name,
        locked:chosen.locked,selectedOnly,
        id: chosen.id,
        account: link.account.id,
        branch: q('#gh-branch').value.trim(),
      }
      dialog.close()
      return
    }
    if (op === 'compose') return compose()
    if (op === 'preview') {
      review = await api('preview', {
        project: project.id,
        title: q('#gh-title-field').value,
        direct:q('#gh-route')?.value==='direct',
        body: q('#gh-body')?.value,
      })
      return proposal()
    }
    if (op === 'submit' && q('#gh-check').checked) {
      const { body } = review.view
      const title = project.self
        ? review.view.title.replace(/^\[FD improvement\] /, '')
        : review.view.title
      const r = await api('submit', {
        ticket: review.ticket,
        direct:!!review.view.direct,
        project: project.id,
        approved: true,
        title,
        body,
      })
      if(r.direct){
        draw('Updated on GitHub','<p>Website unchanged. Choose Publish to website to test and review the live update separately.</p>'+prLink(r,review.view.repo,esc),close)
        await sync()
        return
      }
      draw(
        project.self ? 'Proposal sent for review' : 'Pull request created',
        project.self
          ? `<div class="stack"><strong class="green">Proposal #${r.number} received by GitHub</strong><p>The Flight Director team can review your changes. They decide what goes into the next update.</p>${prLink(r, review.view.repo, esc)}</div>`
          : `<div class="stack"><strong class="break">${esc(review.view.repo)} · #${r.number}</strong><p class="break">${esc(r.title)}</p><code class="break">${esc(r.commit)}</code>${prLink(r, review.view.repo, esc)}${hint('Send this link to the owner for review. FD did not merge or deploy it.')}</div>`,
        close,
      )
      await sync()
    }
  }
  dialog.addEventListener(
    'click',
    async (e) => {
      const el = e.target.closest('[data-gh]')
      if (!el) return
      const op = el.dataset.gh
      if (op === 'close' && !committing) return dialog.close()
      if (loading) return
      loading = true
      committing = [
        'reconcile','play','checkout','expand','runDraft','cancelDraft','advance','buildGame','installGame',
        'connect',
        'disconnect',
        'submit',
        'enable',
        'disable',
        'remove',
        'select',
      ].includes(op)
      // Keep the code link and Cancel usable while waiting for the browser.
      if(op!=='webLogin')dialog.setAttribute('aria-busy', 'true')
      q('#error').textContent = ''
      q('#gh-status').textContent =
        op==='gameInstall'?'Downloading and checking the game tools. Close this window to cancel.':
        op==='gitInstall'?'Look for Apple’s installation window.':
        op === 'webLogin' ? '' :
        op === 'buildGame'||op==='play' ? 'Getting the full game, testing and packaging…' :
        op === 'installGame' ? 'Updating the server and checking the game…' :
        op === 'submit'
          ? 'Submitting the approved changes…'
          : 'Checking GitHub…'
      try {
        await act(el)
      } catch (err) {
        if (!signal.aborted && dialog.open) {
          q('#error').textContent = err.message
          if (op === 'submit') {
            el.disabled = true
            q('#gh-check').disabled = true
            await sync()
          }
        }
      } finally {
        loading = committing = false
        if (!signal.aborted) {
          dialog.removeAttribute('aria-busy')
          q('#gh-status').textContent = ''
        }
      }
    },
    { signal },
  )
  dialog.addEventListener(
    'input',
    (e) => {
      if (e.target.id === 'gh-search') {
        filter = e.target.value
        filterRows()
      }
      if (e.target.id === 'gh-check')
        q('[data-gh=enable],[data-gh=submit],[data-gh=runDraft],[data-gh=installGame]').disabled = !e.target.checked
    },
    { signal },
  )
  dialog.addEventListener(
    'cancel',
    (e) => {
      if (committing) e.preventDefault()
    },
    { signal },
  )
  dialog.addEventListener(
    'close',
    () => {
      controller.abort()
      dialog.classList.remove('takeover', 'tk-wide', 'gh-dialog')
      dialog.removeAttribute('aria-busy')
      dialog.removeAttribute('aria-labelledby')
      if (!dialog.open) dialog.replaceChildren()
      if (next) openTakeover(ctx, '', next)
    },
    { once: true },
  )
  dialog.classList.add('takeover', 'gh-dialog')
  dialog.setAttribute('aria-labelledby', 'gh-title')
  if(delivery==='playGame'){
    gamePreview('open',project,tools)
    if(state.macSetup)q('[data-gh=tools]').click()
  }
  else if (delivery==='checkoutRepo'){
    if(!state.macSetup)checkCopy(tools,project)
    else{
      draw('Get full project','Check for Git on this Mac before downloading files.',close+button('checkGit','Check this Mac'))
      q('[data-gh=checkGit]').click()
    }
  }
  else if (delivery) deliveryMenu()
  else if (project) {
    compose()
    if (project.self) q('[data-gh=preview]').click()
  } else home()
}
