export function deliveryNote(choice){
  const target={
    web:'a web app people can open in their browser',
    mac:'a Mac app with a disk image (.dmg)',
    windows:'a Windows app with an installer (.exe)',
    linux:'a Linux app with installation steps for the intended Linux system',
    desktop:'Mac, Windows and Linux apps with suitable installers',
  }[choice]
  return target?'\n\nRequested result — '+target+'. Explain setup in plain language. Identify any missing build or signing steps and report what was actually tested. This choice does not authorize publication.':''
}

// Long messages still fit in a single local record. Warn before a multi-call read.
export function requestNotice(field,existing='') {
  if(!field)return
  const host=field.closest('.composer')||field.closest('label')
  if(!host)return
  let note=host.nextElementSibling
  if(!note?.hasAttribute('data-length-note')){
    note=document.createElement('small')
    note.dataset.lengthNote=''
    note.setAttribute('role','status')
    host.after(note)
  }
  const value=field.value+deliveryNote(field.form?.elements?.deliveryChoice?.value)
  const full=existing&&value.trim()?existing+'\n\nNext request\n'+value:existing||value
  const length=full.length
  const sections=length>48000||(length>10666&&new Blob([JSON.stringify(full)]).size>64000)
  note.hidden=length<12000&&!sections
  note.textContent=note.hidden?'':length.toLocaleString('en-US')+' characters'+
    (length>1000000?' · Over the 1,000,000 limit. Your text is still here.':
      sections?
      ' · The team may read in sections. Each section uses your AI allowance.':'')
}
export function userMessage(text,esc){
  return text.length<=12000?esc(text):
    '<details><summary>'+esc(text.slice(0,96))+'… · Read full message ('+text.length.toLocaleString('en-US')+' characters)</summary>'+esc(text)+'</details>'
}
// Display only. An old connection test never authorizes a send.
const checks=new Map(), drafts=new Map()
export const hasDraft=()=>drafts.size>0
export function tested(p,label) {
  const message=label+' · '+new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})
  checks.set(p.id,message)
  const status=document.querySelector('[data-check-for="'+p.id+'"]')
  if(status)status.textContent=message
}
const repo=(p,s)=>p.github && s.github?.account?.id===p.github.account &&
  s.github.repos.find(r=>r.id===p.github.id && r.name===p.github.name)
export function projectHome(p,s,{btn,esc,I,ag,chief,busy,deleteButton},advanced) {
  const r=repo(p,s), g=p.github, folder=p.takeover&&!g
  const name=k=>esc(ag(p.team[k])?.name||k)
  const folding=(k,title,body)=>`<details class="ph-fold" data-fold="${p.id}-${k}"><summary>${title}</summary><div class="stack spaced">${body}</div></details>`
  const status=(label,value,hint,icon,tag='')=>`<div><small>${I(icon,16)} ${label}</small><b ${tag}>${esc(value)}</b><p>${hint}</p></div>`
  const files=Object.keys(p.files).length, saved=p.fullCopy?.head===g?.head?p.fullCopy:null
  const ext=p.watch?.progress
  const limit=s.settings.repairs
  const more=p.watch?.mode==='auto'&&p.watch.cycle===p.cycle&&ext?.limit===limit&&Number.isInteger(limit)&&limit>0&&limit<8&&
    Number.isInteger(ext.extra)&&ext.extra>0&&ext.extra<=2&&!p.securityHold&&!p.credentialRetry&&!p.self&&!p.shelved&&
    !p.supplement&&!p.writing&&!p.auditOnly&&!p.improvement&&!p.deploy&&!p.pendingGithub&&p.serverUpdate?.state!=='Unconfirmed'?ext.extra:0
  const capped=p.watch&&p.watch.cycle===p.cycle&&p.round>Math.min(8,s.settings.repairs+more)
  const pendingRepair=p.status==='Paused'&&p.watch?.mode==='ask'&&p.watch.cycle===p.cycle&&p.watch.events?.at(-1)?.repair
  const flow=p.shelved?'Restore this project to continue.':busy?'The team is working. Follow each step in Flight Paths.':
    p.pendingGithub?.direct?'Check whether GitHub received the earlier update. This will not send anything.':
    p.pendingGithub?'Check GitHub before sending again. The last proposal was not confirmed.':
    p.delivery?.state==='waiting'?'One draft can go to GitHub after checks pass. Change this in Publish → GitHub.':
    p.status==='Approval'?'Review the release decision below before starting new work.':
    p.serverUpdate?.state==='Unconfirmed'?'Ask the server owner to check the last restart before trying again.':
    drafts.has(p.id)?'Your request is still here in this window. Choose Work on project to finish it.':
    capped?'This repair exceeds your current limit. Review the findings before starting new work.':pendingRepair?'Review the Chief’s recommendation above or start a new task.':
    p.next?'Resume the current task or describe a different change.':
    p.writing&&p.status==='Complete'?'Document reviewed. The app still needs its own checks before publishing.':
    p.checked?'Review the team’s work. Choose Publish when you want to share it.':'Describe one change or ask the team to work from your saved plan.'
  const game=g?.id===990000000000003&&g.name==='fd-example/demo-game'&&g.branch==='main'
  const sent=p.checked&&p.pullRequests?.find(x=>x.signature===p.checked)
  const coop=game&&!p.shelved&&!busy&&!p.auditOnly&&!p.deploy
  const action=busy?btn('pause','Pause','Pause')+btn('tab','Flight Paths','ArrowRight','primary','Flight Paths'):
    p.shelved?btn('shelf','Restore','Archive','primary'):
    (!pendingRepair && !capped && p.next && p.status!=='Approval'?btn('start','Resume','Play'):'')+
    (p.pendingGithub?.direct?btn('pullRequest','Check GitHub','GitBranch','primary'):'')+
    btn('work','Work on project','Pencil',p.pendingGithub?.direct?'secondary':'primary')+
    (g||folder?btn('latest','Get latest changes','RefreshCw'):btn('github','Connect GitHub','GitBranch'))+
    (coop?(!saved&&p.status==='Ready'?btn('checkoutRepo','Get full project','Download'):'')+
      (p.checked&&!sent&&!p.pendingGithub?.direct?(r?.write?btn('pullRequest','Review changes','GitBranch','primary'):btn('reviewAccess','Review changes','GitBranch')):'')+
      (p.status==='Ready'||p.checked?btn('playGame','Play on this Mac','Play'):'')+
      (p.writing?'':btn('website','Publish to website','Rocket')):'')+
    (coop||p.writing?'':btn('publish','Publish','Rocket'))
  const tools=(!busy?btn('edit','Brief & team','Pencil')+btn('import','Add files','Upload'):'')+
    (files?btn('download','Download files','Download'):'')+
    (!p.deploy&&!busy&&!p.shelved&&files?btn('verifyProject','Verify only','RefreshCw'):'')+
    (p.auditOnly&&p.status==='Blocked'&&!p.shelved?btn('repairCycle','Start repair cycle','Play'):'')
  return `<section class="ph stack">
    <div class="ph-top stack"><p>${flow}</p>${p.delivery?.state==='local'&&p.delivery.reason?'<p class="notice">Kept in FD. '+esc(p.delivery.reason)+'</p>':''}<div class="cluster">${action}</div>
    ${crewStatus(p,ag,esc)}
    ${coop?`<div class="pub-step"><b>On this Mac · ${esc(g.head.slice(0,10))}${p.edits?' plus your local changes':''}</b>
      <p>${p.pendingGithub?.direct?'Choose Check GitHub above before sending more changes.':sent?sent.direct?'Sent directly to GitHub.':'Proposal #'+esc(sent.number)+' sent. Check its status on GitHub.':!saved&&p.status==='Ready'?'Selected files only. Choose Get full project for all three sports and artwork. Select source and tests so the team can work across the game.':'Choose Work on project, then Review changes after the team checks your work.'} Sharing code and publishing the game are separate.</p>
      <small>${p.serverUpdate?.state==='Healthy'?'Last confirmed live version · '+esc(p.serverUpdate.tip.slice(0,10))+' on '+esc(new Date(p.serverUpdate.time).toLocaleString())+'.':'Live version not confirmed on this Mac.'} Another computer may have published since then.</small></div>`:''}
    ${g&&!p.shelved&&!busy?'<div class="cluster">'+btn('people','People & access','ShieldCheck','link')+(coop&&!p.writing?btn('publish','Publish','Rocket','link')+'<small>GitHub, installers &amp; other options</small>':'')+'</div>':''}
    <div class="ph-status">
    ${status('Project files',g&&!saved?'Selected files':files?'Files ready':'Start from your idea',saved?esc(saved.count)+' on disk · '+g.imported.length+' available to the team.':g?g.imported.length+' files selected for the team.':files?'Saved here in FD.':'The team will create the files.','FolderOpen')}
    ${status('GitHub',r?r.locked?'Protected':r.write?'Sharing enabled':'Read-only in FD':g?'Reconnect account':'No link',r?esc(g.name)+' · Check access in Publish.':g?'Your copy stays here.':'You can work locally.','GitBranch')}
    ${status('Server',checks.get(p.id)||'Not checked',p.deployHook&&p.deploy?'Delivery service set up. Confirm its destination.':'Use Publish to test access from this device.','Server','data-check-for="'+p.id+'"')}
    ${status('Who can publish?', 'Server owner decides','Each device needs access. A GitHub role alone is not enough.','ShieldCheck')}
    </div></div>
    ${folding('tools','Team, files & checks',`<p>${esc(chief().name)} coordinates work. ${name('Lead')} plans, ${name('Developer')} builds, ${name('Reviewer')} checks the result and the lead signs off. ${p.deploy?name('Deployment')+' prepares delivery for your approval.':'Release preparation is off.'}</p><div class="cluster">${tools}</div>`)}
    ${advanced?folding('source',g?'GitHub & server settings':'Project folder & handoff',advanced):''}
    ${folding('settings','Project settings',`<p>Deleting this project removes your saved work in FD.</p><div class="cluster">${deleteButton(p)}</div>`)}
  </section>`
}
export function latest(p,s,{modal,btn,esc}) {
  const g=p.github, linked=repo(p,s)
  modal('Get latest changes','guide',`<section class="publish stack">
    <b>${esc(g?.name||p.name)}</b>
    <p>${p.edits==null?'FD can’t compare this copy with its original files.':p.edits?'You have local changes in '+p.edits+' saved files.':'Your saved files match the import.'} Save any edits in other apps first. FD can’t see unsaved work.${drafts.has(p.id)?' Your unsent request stays with this project in this window.':''}</p>
    <p>${g?'Preview the latest version of '+esc(g.branch)+'. If you save it, FD keeps the old project and its edits separate. You decide which changes to carry over.':'Scan the original folder again. If it’s already linked, FD can take you back to your saved copy.'} Nothing is overwritten or merged here.</p>
    ${g&&!linked?'<p>Reconnect the account used for this project and select the same repository.</p>'+btn('github','Manage GitHub','GitBranch'):btn(g?'pullLatest':'takeover','Preview changes','ArrowRight','primary',g?'':p.takeover.root)}
    ${btn('close','Cancel')}</section>`)
}
function developerChoice(p,s,esc){
  const assigned=Object.values(p.team||{})
  const helpers=s.agents.filter(a=>!assigned.includes(a.id)&&a.role!=='Chief'&&!a.connection&&
    [a.role,...(a.additionalRoles||[])].includes('Developer')&&
    s.settings.enabled?.[a.roleModels?.Developer?.provider||a.provider])
  const name=s.agents.find(a=>a.id===p.team?.Developer)?.name
  if(!name||p.securityHold)return ''
  if(!helpers.length)return '<small id="ph-roster">One developer · '+esc(name)+'. You can add another developer in Agents.</small>'
  return `<div class="stack" id="ph-roster"><label>Developers for this task<select id="ph-crew">
    <option value="">One developer</option>
    <option value="solo">Only ${esc(name)}</option>
    <option value="team">Split the work where possible</option>
    ${helpers.map(a=>'<option value="'+esc(a.id)+'">'+esc(name)+' with '+esc(a.name)+'</option>').join('')}
  </select></label><small>In Full auto, the Chief can use up to ${Math.min(3,helpers.length+1)} existing developers. Each may use more of your AI allowance and see the files shared with the team. If they need the same file, one developer handles it. One reviewer checks everything together.</small></div>`
}
function crewStatus(p,ag,esc){
  const c=p.crew
  if(!c?.parts||c.cycle!==p.cycle||c.phase==='solo')return ''
  return '<section class="stack" aria-label="Developer assignments"><b>Developer assignments</b>'+c.parts.map(t=>
    '<div><b>'+esc(ag(t.agent)?.name||'Developer')+'</b> · '+esc(t.state)+'<p>'+esc(t.task)+'</p></div>').join('')+'</section>'
}
export function work(p,{modal,btn,esc,post,render,s,go,sync}){
  const follow=s&&!p.deploy&&!p.self&&!p.improvement&&!p.auditOnly&&!p.pendingGithub&&p.delivery?.state!=='waiting'
  const previous=drafts.get(p.id)
  modal('Work on project','guide',`<section class="publish stack">
    ${p.pendingGithub?.direct?'<p class="yellow">An earlier GitHub update is unconfirmed. You can keep working. Choose Check GitHub before sharing again.</p>':''}
    <label>What do you want to change?<textarea rows="4" id="ph-request" placeholder="For example, make the menu easier to read on a phone.">${esc(previous?.text||'')}</textarea></label>
    <small>Keep passwords and keys out. Leave blank to use your saved plan.</small>
    <details><summary>Read the saved plan</summary><p class="prose">${esc(p.brief)}</p></details>
    <p>The team will use your model allowance and share the selected files with its providers. Starting again replaces any unfinished task and requires fresh checks.${p.auditOnly?' The developer can now edit this copy.':''}${p.status==='Approval'?' This cancels the pending release decision.':''}${p.delivery?.state==='waiting'?' This cancels permission to send the draft.':''} No GitHub or live update starts here.</p>
    ${previous&&previous.revision!==p.deletionRevision?'<p class="notice">The project changed since you typed this. Read the latest plan before starting.</p>':''}
    ${follow?`<label><input type="checkbox" id="ph-writing"> Write a document only</label>
      <small>For plans and ideas, the team can write text files (.md) here. It can’t change the app, update GitHub or publish. The app still needs its own checks.</small>
      <label>How should ${esc(s.agents[0].name)} help?<select id="ph-mode">
      <option value="ask">Suggest fixes and ask me first</option>
      <option value="auto">Full auto for this task</option>
      <option value="">Use saved files without updates from the Chief</option></select></label>
      ${developerChoice(p,s,esc)}
      <label id="ph-more" hidden><input type="checkbox" id="ph-progress"> Allow up to ${Math.min(2,8-s.settings.repairs)} extra repairs and one Chief review if a browser check fails in round 2 or later. Extra repairs require a changed app source file. All earlier checks must pass and a new check must fail. This uses more AI time. Your reserve still applies.</label>
      <small id="ph-hint">I’ll send updates to Chief chat, explain problems and wait for your decision.</small>
      ${p.github&&p.edits?'<div id="ph-consent" hidden><label style="display:flex;align-items:start;gap:8px"><input type="checkbox" id="ph-separate">If GitHub changed, start a separate copy. Leave my edits in the original.</label></div>':''}
      <p id="ph-status"  role="status" hidden></p>`:''}
    <div class="cluster work-buttons"><button type="button" class="primary" id="ph-start">Start team</button>${btn('close','Back')}<button type="button" class="link" id="ph-discard">Discard draft</button></div>
    <small>Back keeps the draft in this window until you close or reload it.</small></section>`)
  const d=document.querySelector('dialog'), q=id=>d.querySelector('#ph-'+id)
  const field=q('request'),start=q('start')
  let pin='',offered=0
  const controller=new AbortController()
  d.addEventListener('close',()=>controller.abort(),{once:true})
  const reset=()=>{
    pin=''
    start.textContent='Start team'
    if(q('status'))q('status').hidden=true
  }
  if(q('mode'))q('mode').onchange=()=>{
    reset()
    const auto=q('mode').value==='auto'
    if(q('crew'))q('crew').options[0].textContent=auto?'Let the Chief decide':'One developer'
    q('hint').textContent=auto?'I’ll follow the team, route repairs and report back within your limits. '+(p.github?'If GitHub changed, I can start a separate copy with the same file selection. The old plan and saved checks stay in the original. ':'')+'You still approve publishing.':q('mode').value?'I’ll send updates to Chief chat, explain problems and wait for your decision.':'Use the existing workflow without a version check.'
    if(q('consent')){
      q('consent').hidden=!auto
      q('separate').checked=false
    }
  }
  const writing=q('writing')
  const locked=!!p.securityHold||p.serverUpdate?.state==='Unconfirmed'||p.status==='Approval'
  if(q('crew'))q('crew').onchange=reset
  if(writing)writing.disabled=locked
  let manual=false
  const detect=()=>{
    if(!writing)return
    if(!manual&&!writing.disabled)writing.checked=/\b(?:documents?|docs?|documentation|writing|ideas?|planning)[ -]only\b|\bno changes to (?:the |my )?(?:existing )?(?:app|prototype|code)\b/i.test((field.value.trim()||p.brief.split('\n\nNext request\n').at(-1)).slice(-6000))
    if(q('consent'))q('consent').hidden=writing.checked||q('mode').value!=='auto'
    q('more').hidden=writing.checked||q('mode').value!=='auto'||locked||s.settings.repairs<1||s.settings.repairs>=8
    if(q('more').hidden)q('progress').checked=false
    if(q('roster'))q('roster').hidden=writing.checked
    if(q('hint'))q('hint').hidden=writing.checked
    if(!pin)start.textContent=writing.checked?'Start document review':'Start team'
  }
  if(writing){
    writing.onchange=()=>{manual=true;reset();detect()}
    q('mode').addEventListener('change',detect)
    detect()
  }
  const change=()=>{
    reset()
    if(field.value)drafts.set(p.id,{text:field.value,revision:p.deletionRevision})
    else drafts.delete(p.id)
  }
  requestNotice(field,p.brief)
  field.oninput=()=>{change();detect();requestNotice(field,p.brief)}
  field.focus()
  q('discard').onclick=()=>{drafts.delete(p.id);d.close();render()}
  d.addEventListener('close',()=>render(),{once:true})
  start.onclick=async e=>{
    if(pin&&(e.detail>1||performance.now()-offered<450))return
    start.disabled=true
    d.querySelector('#error').textContent=''
    try{
      const mode=q('mode')?.value
      const submitted=drafts.get(p.id)
      const finish=()=>{if(drafts.get(p.id)===submitted)drafts.delete(p.id)}
      const payload={project:p.id,revision:p.deletionRevision,request:field.value,mode}
      if(writing?.checked)payload.writing=true
      else if(q('crew')?.value)payload.crew=q('crew').value
      if(mode==='auto'&&!q('more').hidden&&q('progress').checked)payload.progressLimit=s.settings.repairs
      if(mode&&p.github&&!payload.writing){
        const info=q('status')
        info.hidden=false
        info.textContent='Checking GitHub… Closing stops an unfinished check. If work has already started, use Pause in the project.'
        if(q('crew'))q('crew').disabled=true
        writing.disabled=field.readOnly=q('mode').disabled=true
        const res=await fetch('/action',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json','x-fd':s.nonce},body:JSON.stringify({...payload,action:'follow',pin,keepSeparate:q('separate')?.checked===true})})
        const data=await res.json()
        if(!res.ok||data.error)throw Error(data.error||'Check Projects before trying again.')
        if(data.tip){
          if(!start.isConnected||!d.open)return
          pin=data.tip
          offered=performance.now()
          info.className='notice'
          info.textContent='Your copy is at '+data.from.slice(0,7)+'. GitHub is now at '+pin.slice(0,7)+'. I recommend a separate copy of the latest version. I’ll keep your history'+(data.edits?' and '+data.edits+' local '+(data.edits===1?'edit':'edits'):'')+' in the original. The team gets the same file selection. The old plan and saved checks stay in the original.'
          start.textContent='Use latest in a separate copy'
          if(q('crew'))q('crew').disabled=false
          writing.disabled=locked
          start.disabled=field.readOnly=q('mode').disabled=false
          info.tabIndex=-1
          info.focus()
          return
        }
        finish()
        if(!start.isConnected||!d.open)return
        d.close()
        await sync()
        if(!d.open)go('Projects',data.id)
        return
      }
      await post('start',payload)
      finish()
      render()
    }catch(e){
      if(field.isConnected&&d.open){
        reset()
        if(writing){
          if(q('crew'))q('crew').disabled=false
          writing.disabled=locked
          field.readOnly=q('mode').disabled=false
        }
        detect()
        d.querySelector('#error').textContent=e.message
      }
      start.disabled=false
    }
  }
}

export function viewProject(p,{s,btn,esc,I,pill,deleteButton,improvementCard,card,reviewLink,githubCard,stamp,ag,chief,projectIdeas,feedback,who,roleName}) {
function browserRows(report) {
  return (
    (report.stages?.length
      ? '<div class="preview-stages">' +
        report.stages
          .map((stage) => '<span>' + I('Check', 14) + esc(stage) + '</span>')
          .join('') +
        '</div>'
      : '') +
    (report.services?.length > 1
      ? '<div class="service-list">' +
        [...report.services]
          .sort((a, b) => a.prefix.length - b.prefix.length)
          .map(
            (svc) =>
              '<div><strong class="break">' +
              esc(svc.name) +
              '</strong><span>' +
              esc(
                { static: 'Static UI', node: 'Node.js', python: 'Python' }[
                  svc.kind
                ],
              ) +
              '</span><code class="break">' +
              esc(svc.prefix) +
              '</code></div>',
          )
          .join('') +
        '</div>'
      : '') +
    '<div class="browser-rows">' +
    report.results
      .map(
        (row) => `<div class="browser-case">
    <div class="between cluster"><strong class="break">${esc(row.name)}</strong>${pill(row.error ? 'Failed' : 'Passed')}</div>
    <small>${esc(row.screen)}${row.width ? ' · ' + row.width + 'px' : ''}${row.passed ? ' · ' + row.passed + ' steps passed' : ''}</small>
    ${row.error ? '<p class="red small break">' + esc(row.error) + '</p>' : ''}
    ${row.observations?.length ? '<details><summary>Observed results</summary>' + row.observations.map((o) => '<p class="small break">Step ' + esc(o.step) + ' · ' + esc(o.action) + ' ' + esc(o.selector) + ' · Expected ' + esc(o.expected) + ' · Observed ' + esc(o.actual) + '</p>').join('') + '</details>' : ''}
  </div>`,
      )
      .join('') +
    '</div>'
  )
}
function browserPanel(p) {
  if (p.self) return ''
  const running = p.previewPhase
  const phase =
    running === 'Browser tests' ? 'Testing desktop and mobile layouts' : running
  const off = p.browserMode === 'off'
  const history = p.steps.filter((x) => x.cycle === p.cycle && x.browser)
  if (p.pendingBrowser) history.push(p.pendingBrowser)
  const latest = history.at(-1)
  const mode = off
    ? 'Off'
    : p.browserMode === 'required'
      ? 'Required'
      : 'Automatic'
  if (!latest || p.status === 'Ready' || off) {
    const note = off
      ? 'Browser testing is off for this project.'
      : running
        ? esc(phase) + '…'
        : p.managedPreview
          ? 'FD will prepare the app, start its services and create fresh test data for each browser scenario.'
          : p.browserMode === 'required'
            ? 'The reviewer must test a working web app before this project can pass.'
            : 'The reviewer tests web apps at desktop and mobile widths. Atlas sends failures back for repair.'
    return card(
      'Browser tests',
      '<p class="small">' + note + '</p>',
      running ? pill('Running') : '<small>' + mode + '</small>',
    )
  }
  const report = latest.browser
  const repaired = report.pass && history.some((x) => !x.browser.pass)
  const tests = p.browserPlan?.tests || []
  const description = p.pendingBrowser
    ? 'Browser checks passed · awaiting review'
    : running
      ? phase + '…'
      : repaired
        ? 'Passed after repair'
        : report.pass
          ? 'Browser checks passed'
          : p.next === 'develop' && p.status !== 'Blocked'
            ? 'Sent to ' + ag(p.team.Developer).name + ' for repair'
            : 'Browser checks failed'
  const total = report.results.length
  const passed = report.results.filter((x) => !x.error).length
  return card(
    'Browser tests',
    `<div class="browser-review">
    <div class="between cluster"><strong>${esc(description)}</strong><small>${passed} of ${total} passed</small></div>
    <p class="small break">${esc(latest.name)} · ${report.services?.length > 1 ? 'Local services' : report.entry === '/' ? 'Local server' : esc(report.entry)} · ${stamp(latest.time)}</p>
    ${p.browserReport ? '<p class="small break">' + esc(report.browser || 'FD') + ' · ' + esc(p.browserReport) + ' in Files</p>' : ''}
    ${browserRows(report)}
    ${tests.length ? '<details><summary>Test steps and expected results</summary>' + tests.map((t) => '<p class="small spaced break">' + esc(t.name) + '</p><ol class="small">' + t.steps.map((x) => '<li class="break">' + esc([x.action, x.selector, x.value].filter((v) => v !== undefined).join(' ')) + '</li>').join('') + '</ol>').join('') + '</details>' : ''}
    ${
      history.length > 1
        ? '<details><summary>Previous runs · ' +
          (history.length - 1) +
          '</summary>' +
          history
            .slice(0, -1)
            .reverse()
            .map(
              (x) =>
                '<p class="small spaced">' +
                stamp(x.time) +
                '</p>' +
                browserRows(x.browser),
            )
            .join('') +
          '</details>'
        : ''
    }
  </div>`,
    pill(running ? 'Running' : report.pass ? 'Passed' : 'Failed'),
  )
}

function acceptancePanel(p) {
  const steps = p.steps.filter((x) => x.cycle === p.cycle)
  const check = steps.findLast((x) => x.kind === 'check')
  const lead = steps.findLast((x) => x.kind === 'signoff')
  const signed = !!p.checked && lead?.signed === p.checked
  const names = {
    lead: 'Plan',
    research: 'Research',
    develop: p.auditOnly ? 'Source audit' : 'Development',
    check: 'Independent review',
    signoff: 'Lead verification',
    release: 'Release review',
  }
  const saved = p.regressions || []
  const plan = p.acceptance
  const legacy =
    p.cycle && !plan && ['Complete', 'Released', 'Approval'].includes(p.status)
  const tasks = (p.assignments || [])
    .map((t) => {
      const assigned = ag(t.owner)
      const step = steps.findLast((x) => x.kind === t.kind)
      const current = p.next === t.kind
      const done = t.kind === 'signoff' ? signed : t.done && !!plan
      const status = current
        ? p.status
        : done
          ? 'Complete'
          : step?.pass === false
            ? 'Failed'
            : 'Pending'
      return `<div class="between cluster"><div class="break"><strong>${esc(names[t.kind])}</strong><br><small class="break">${esc(assigned.name)}${t.call && (t.model || t.provider) ? ' · ' + esc(t.model || t.provider) : ''}</small></div>${pill(status)}</div>`
    })
    .join('')
  const criteria = plan?.criteria || []
  const checklist = criteria
    .map((c) => {
      const proof = check?.coverage?.find((x) => x.id === c.id)
      const verified = signed && lead.verification.find((x) => x.id === c.id)
      return `<details><summary class="break">${esc(c.id)} · ${esc(c.requirement)}</summary>
 <p class="spaced small break">Method · ${esc(c.method)}</p>
 <p class="spaced small break">Reviewer · ${esc(proof?.evidence || 'Pending')}</p>
 ${proof?.tests.length ? '<p class="small break">Tests · ' + esc(proof.tests.join(' · ')) + '</p>' : ''}
 <p class="spaced small break">Lead · ${esc(verified?.evidence || 'Pending')}</p></details>`
    })
    .join('')
  return card(
    'Acceptance',
    `<div class="stack">
 ${p.auditOnly ? '<p class="small">Verification only · Files locked · Deployment off</p>' : ''}
 ${legacy ? '<p>Historical cycle · No lead sign-off recorded.</p>' : tasks}
 ${signed ? '<p class="small break">Signed by ' + esc(lead.name) + ' · ' + stamp(lead.time) + '</p>' : ''}
 ${criteria.length ? '<details><summary>Criteria · ' + (signed ? criteria.length : 0) + ' of ' + criteria.length + ' verified by lead</summary><div class="stack spaced">' + checklist + '</div></details>' : ''}
 ${p.browserPlan?.changes?.length ? '<p class="small break">Updated expectations in ' + p.browserPlan.changes.length + ' saved tests · ' + (signed ? 'Verified' : 'Awaiting sign-off') + '. Original test names may show earlier values. ' + esc(plan?.changedText?.reason || '') + '</p>' : ''}
 ${saved.length ? '<details><summary>Saved tests · ' + saved.length + '</summary><p class="small spaced">' + (p.browserMode === 'off' ? 'Browser testing is off. Saved tests are retained.' : 'Each scenario runs on desktop and mobile.') + '</p>' + saved.map((r) => '<p class="small break spaced">Cycle ' + r.cycle + ' · ' + esc(r.test.name) + '</p>').join('') + '</details>' : ''}
 </div>`,
    p.cycle ? '<small>Cycle ' + p.cycle + '</small>' : '',
  )
}


  const locked = !!p.improvement?.review
  const busy = ['Running', 'Queued', 'Waiting for quota'].includes(p.status)
  const files = Object.entries(p.files)
  return `<div class="stack" data-project-detail="${esc(p.id)}" data-shelved="${!!p.shelved}">${'<div>' + btn('tab', 'Projects', 'ArrowLeft', 'link', 'Projects') + '</div>'}<div class="between cluster"><h1 class="break">${esc(p.name)}</h1><div class="cluster">${pill(p.shelved ? 'Shelved' : p.status)}${!p.shelved&&!locked&&!p.self?btn('shelf','Shelve','Archive','secondary',p.id):''}</div></div>
 ${locked||p.self?` <div class="cluster">${p.shelved ? '' : busy ? btn('pause', 'Pause', 'Pause') : locked && !(p.status === 'Paused' && p.next) ? btn('tab', 'Open Maintainer', 'ArrowRight', 'secondary', 'Maintainer') : btn('start', p.next && p.status !== 'Approval' ? (p.auditOnly && p.status === 'Blocked' ? 'Retry verification' : 'Resume') : p.cycle ? 'New cycle' : 'Start project', 'Play', 'primary')}${!locked && p.auditOnly && p.status === 'Blocked' && !p.shelved ? btn('repairCycle', 'Start repair cycle', 'Play') : ''}${!p.deploy && !busy && !p.shelved && !p.self && files.length ? btn('verifyProject', 'Verify only', 'RefreshCw') : ''}${busy || locked ? '' : btn('edit', 'Brief & team', 'Pencil') + btn('import', 'Add files', 'Upload')}${!locked && !busy && !p.shelved && !p.self ? btn('publish','Publish','Rocket') : ''}${btn('shelf', p.shelved ? 'Restore' : 'Shelve', 'Archive')}${deleteButton(p)}${files.length ? btn('download', p.self ? 'Download app copy' : 'Download files', 'Download') : ''}</div>`:projectHome(p,s,{ag,chief,btn,I,esc,busy,deleteButton},`${locked ? '<p>Locked Maintainer review. Review and release decisions are separate.</p>' : p.self ? improvementCard(p, s, { esc, card, btn, reviewLink }) : p.github ? githubCard(p, s, { card, esc, btn, I }) : p.takeover ? card('Project Takeover', '<div class="stack tight"><div class="row">' + I('FolderOpen', 16) + '<span class="break">' + esc(p.takeover.root) + '</span></div><p class="small break">' + esc(p.takeover.branch || 'Local folder') + ' · ' + esc(p.takeover.head?.slice(0, 12) || 'No Git revision') + ' · ' + stamp(p.takeover.time) + '</p><p>FD works on the saved snapshot. Source changes stay in FD. ' + (p.takeover.written ? 'HANDOFF.md created at takeover.' : 'Original folder read-only.') + '</p><details><summary>HANDOFF.md · Approved draft</summary><pre>' + esc(p.files['HANDOFF.md']) + '</pre></details></div>', btn('takeover', 'Rescan', 'RefreshCw', 'link', p.takeover.root)) : ''}`)}
 ${locked||p.self?`${locked ? '<p>Locked Maintainer review. Review and release decisions are separate.</p>' : p.self ? improvementCard(p, s, { esc, card, btn, reviewLink }) : ''}`:''}
 ${p.status === 'Waiting for quota' ? '<div class="notice">' + esc(chief().name) + ' saved this step and will resume it automatically when a provider is available. ' + btn('tab', 'Check usage', 'ArrowRight', 'link', 'Usage') + '</div>' : ''}
 ${p.securityHold?'<div class="notice prose">Security issue · Release on hold\n'+esc(p.securityHold)+'</div>':''}
 ${p.error ? '<div class="notice">' + esc(p.error) + '</div>' : ''}
 ${p.status === 'Approval' && !p.shelved ? `<div class="notice stack">Check the files and what changed. ${p.deployHook ? 'Approving sends the files to the delivery service set up for this project.' : 'Approving saves a ZIP file here. Nothing goes online. A ZIP may still need setup before it can run.'}${btn('approve', p.deployHook ? 'Approve deployment' : 'Approve local release', 'Rocket', 'primary', p.checked)}</div>` : ''}
 ${p.issues.length ? '<div class="notice">Scout reports awaiting a new cycle<br>' + esc(p.issues.join(' · ')) + '</div>' : ''}
 <div class="dash"><div class="stack">${card('Brief', '<p class="prose">' + esc(p.brief) + '</p>' + (p.incident ? '<p class="spaced">Scout report · ' + esc(p.incident) + '</p>' : ''))}
 ${s.checklistSuggestions?.some(x=>x.target===p.id) ? '<div class="notice">'+esc(chief().name)+' found a checklist that may help. You decide whether to share it. '+btn('suggestions','See suggestions','ArrowRight','link')+'</div>' : ''}
 ${projectIdeas(p)} ${browserPanel(p)}
 ${card(
   'Work history',
   `<div class="stack">${busy ? '<div class="yellow">Cycle ' + p.cycle + ' · ' + esc(p.next) + ' · ' + p.status + '</div>' : ''}${
     p.steps
       .slice()
       .reverse()
       .map(
         (x) =>
           `<details><summary>${esc(x.name)} · ${esc(x.kind === 'signoff' ? 'Lead verification' : x.kind)}${x.provider ? ' · ' + esc(x.provider) : ''}${x.model ? ' · ' + esc(x.model) : ''} · Cycle ${x.cycle} ${typeof x.pass === 'boolean' ? pill(x.pass ? 'Passed' : 'Failed') : ''}</summary>${x.browser ? '<p class="small spaced">The recorded browser results below supersede earlier comments about test availability.</p>' : ''}<p class="prose">${esc(x.summary)}</p>${x.browser ? browserRows(x.browser) : ''}${feedback(x.call)}</details>`,
       )
       .join('') || '<p>Start a cycle to see agent handoffs and findings.</p>'
   }</div>`,
 )}
 ${card('Files · ' + files.length, (files.length>12?'<input type="search" id="file-search" placeholder="Find a file by name" aria-label="Find a file by name">':'') + (files.map(([k, v]) => `<details data-source><summary>${esc(k)}</summary><pre>${esc(v)}</pre></details>`).join('') || '<p>Import text files or let the developer create them.</p>'))}
 </div><div class="stack">${acceptancePanel(p)}${card(
   'Project team',
   '<div class="stack">' +
     Object.entries(p.team)
       .filter(([k]) => p.deploy || k !== 'Deployment')
       .map(
         ([k, v]) =>
           `<div class="between click" data-go="agent" data-val="${v}">${who(ag(v))}<small>${esc(roleName(k.startsWith('Security')?'Security':k))}</small></div>`,
       )
       .join('') +
     '</div>',
 )}
 ${card('Delivery', `${p.canMakeMac?`<div class="stack spaced"><b>Mac installer</b>
 <small>For apps that run offline from one web page. ${!p.shelved&&p.checked&&p.status===(p.deploy?'Released':'Complete')?'Make a new version for yourself or for others.</small>'+btn('macTest','Make Mac installer','Download','primary',p.deletionRevision):'Finish review on an active project first.</small>'}</div>`:''}<p>${p.checkHook ? 'Extra project tests are set up' : 'Team review and file checks when available'}<br>${p.deploy ? (p.deployHook ? 'Send to the connected service' : 'Save a ZIP on this computer') + ' · Approval required' : 'Files stay here. You can download them anytime.'}</p><details><summary>Advanced setup</summary><p class="small spaced break">Hook folder · ${esc(s.folder)}/hooks/${p.id}/</p></details>${p.releases.map((r) => '<p class="small spaced">Released ' + stamp(r.time) + ' · ' + esc(r.release) + '</p>').join('')}`)}
 </div></div></div>`
}
export function securityChoices(p,s,esc,rolesFor,saved=[]){
  const team=s.agents.filter(a=>rolesFor(a).includes('Security'))
  const choice=team.length?'Leave the boxes unchecked to let your chief choose. ':''
  const count=saved.length
  const missing=saved.some(id=>!team.some(a=>a.id===id))
  const note=count?'<p>Your chief requested '+count+' security '+(count===1?'analyst':'analysts')+'. '+
    (missing?'A previous choice is unavailable. Choose a replacement or add a security analyst in Agents. ':'')+
    'Keep at least '+count+' selected. You can change who checks this project.</p>':!p&&s.teamSetup?.auto?'<p>'+choice+'Your chief can add a security analyst for work like logins, payments or publishing. Check the team before starting in case a risk was missed. Each check uses your AI plan.</p>':''
  if(!team.length)return note
  return note+`<fieldset class="stack pub-step"><legend>Security checks${count?' · required':note?' · automatic selection on':' · optional'}</legend><p>Choose one or more independent analysts. Each checks the files after code review. A problem stops release until the fix passes.</p>${team.map(a=>`<label class="row"><input name="analyst" type="checkbox" value="${esc(a.id)}" ${saved.includes(a.id)||Object.entries(p?.team||{}).some(([k,id])=>k.startsWith('Security')&&id===a.id)?'checked':''}>${esc(a.name)}</label>`).join('')}<small>Choose people with no other job on this project. Each check uses model allowance. No access to live systems.</small></fieldset>`
}

// View preferences stay in this window. Project data stays in the workspace.
const browse={query:'',status:'',sort:'recent',cards:false,page:0,tab:false}
export function projectDirectory(s,tab,{ag,esc,I,btn,pill,stamp,card,empty,chief}){
  if(tab!==browse.tab)Object.assign(browse,{tab,query:'',status:'',page:0})
  const all=s.projects.filter(p=>!!p.shelved===tab)
  const states=[...new Set(all.map(p=>p.status))].sort()
  if(!states.includes(browse.status))browse.status=''
  if(!all.length)Object.assign(browse,{query:'',page:0})
  const tabs=[false,true].map(v=>btn('filter',(v?'Shelved':'Active')+' · '+s.projects.filter(p=>!!p.shelved===v).length,'',tab===v?'active':'',v?'1':'')).join('')
  const options=rows=>rows.map(([key,name])=>`<option value="${esc(key)}">${esc(name)}</option>`).join('')
  const header=`<div class="tabs">${tabs}</div>`
  if(!all.length)return header+'<div class="spaced">'+card(tab?'Shelved':'Get started',tab?
    empty('Archive','Nothing shelved','Projects you set aside will appear here.'):s.projects.length?
    empty('Archive','All projects are shelved','Restore a project to return it to this list.',btn('filter','View shelved projects','Archive','secondary','1')):
    empty('Layers','Start your first project','Brief your chief of staff to get a plan and a team.',btn('tab','Talk to '+chief().name,'MessageSquare','primary','Chief chat')),'','')+'</div>'
  const lead=p=>ag(p.team?.Lead)?.name||'Unassigned'
  const row=p=>{
    const name=esc(p.name),id=esc(p.id),action=tab?'Restore':'Shelve'
    return `<article class="library-row">
      <button type="button" data-go="project" data-val="${id}" class="library-open" aria-label="Open ${name}">
        <span class="library-name"><strong>${name}</strong><small>${esc(lead(p))} · Cycle ${p.cycle}</small><small>${p.updated?esc(stamp(p.updated)):''}</small></span>
        ${pill(p.status)}
      </button>
      ${browse.cards?`<p>${esc(p.brief.slice(0,150))}${p.brief.length>150?'…':''}</p>`:''}
      <button type="button" class="link library-shelf" data-go="shelf" data-val="${id}" aria-label="${action} ${name}">${I('Archive',15)}${action}</button>
    </article>`
  }
  function results(){
    const term=browse.query.trim().toLowerCase()
    const hits=all.filter(p=>(!browse.status||browse.status===p.status)&&
      (!term||[p.name,lead(p)].some(x=>x.toLowerCase().includes(term))))
    hits.sort((a,b)=>browse.sort==='name'?a.name.localeCompare(b.name,undefined,{numeric:true}):(b.updated||0)-(a.updated||0))
    const size=20,n=hits.length
    browse.page=Math.min(browse.page,Math.max(0,Math.ceil(n/size)-1))
    const start=browse.page*size,end=Math.min(n,start+size)
    const move=(dir,label,disabled)=>`<button type="button" class="link" data-move="${dir}" ${disabled?'disabled':''}>${label}</button>`
    return n?`<div class="between"><small role="status">${n>size?(start+1)+'–'+end+' of ':''}${n} ${n===1?'project':'projects'}</small>
      ${n>size?'<div class="cluster">'+move(-1,'Previous',!start)+move(1,'Next',end===n)+'</div>':''}</div>
      <div class="library-items card${browse.cards?' library-cards':''}">${hits.slice(start,end).map(row).join('')}</div>`:
      '<div class="card pad cluster"><span role="status">No projects match.</span><button type="button" data-clear class="secondary">Clear filters</button></div>'
  }
  attachDirectory=root=>{
    const [search,status,sort]=root.querySelectorAll('input,select')
    const body=root.querySelector('.library-results')
    const refresh=()=>{browse.page=0;body.innerHTML=results()}
    search.value=browse.query
    search.oninput=()=>{browse.query=search.value;refresh()}
    status.value=browse.status
    status.onchange=()=>{browse.status=status.value;refresh()}
    sort.value=browse.sort
    sort.onchange=()=>{browse.sort=sort.value;refresh()}
    root.onclick=e=>{
      const b=e.target.closest('button')
      if(!b)return
      // A completed request can move the next row under a second click.
      if(b.dataset.go==='shelf'&&e.detail>0){
        const {clientX:x,clientY:y,timeStamp:time}=e
        const prev=lastShelfClick,id=b.dataset.val
        if(prev&&prev.tab===tab&&prev.id!==id&&(e.detail>1||time-prev.time<500)&&Math.hypot(x-prev.x,y-prev.y)<=8)
          return e.stopPropagation()
        lastShelfClick={x,y,time,tab,id}
        return
      }
      if(b.hasAttribute('data-clear')){
        browse.query=search.value=browse.status=status.value=''
        refresh();search.focus()
      }else if(b.dataset.move){
        browse.page=Math.max(0,browse.page+Number(b.dataset.move))
        body.innerHTML=results()
        body.querySelector('.library-open')?.focus()
      }else if(b.hasAttribute('data-layout')){
        browse.cards=!browse.cards
        b.textContent=browse.cards?'List view':'Card view'
        body.innerHTML=results()
      }
    }
  }
  return header+`<section class="project-library spaced stack">
    <div class="library-tools">
      <label>${I('Search',16)}<input type="search" placeholder="Find by project or lead" aria-label="Find by project or lead"></label>
      <select aria-label="Filter by status">${options([['','All statuses'],...states.map(x=>[x,x])])}</select>
      <select aria-label="Sort projects">${options([['recent','Recently updated'],['name','Name A–Z']])}</select>
      <button class="secondary" type="button" data-layout>${browse.cards?'List view':'Card view'}</button>
    </div>
    <small>${tab?'Restore moves a project back to Active without restarting work.':'Shelve a project to set it aside. Your files and history stay saved.'}</small>
    <div class="library-results stack">${results()}</div>
  </section>`
}
// Restore can put Resume directly under the pointer between clicks.
// Remember the gesture across renders, without delaying the first action.
export function guardShelf(doc=document){
  let last
  doc.addEventListener('click',e=>{
    const detail=e.target.closest('[data-project-detail]')
    if(!detail||!e.detail){last=undefined;return}
    const button=e.target.closest('[data-go]')
    if(!button)return
    const {projectDetail:id,shelved}=detail.dataset
    const {clientX:x,clientY:y,timeStamp:time}=e
    const shelf=button.dataset.go==='shelf'
    if(last&&id===last.id&&(!shelf||shelved!==last.shelved)&&
      (time-last.time<500||e.detail>1)&&Math.hypot(x-last.x,y-last.y)<=8){
      e.preventDefault()
      e.stopPropagation()
      return
    }
    last=shelf?{id,shelved,x,y,time}:undefined
  },true)
  doc.addEventListener('keydown',e=>{
    if(e.repeat&&(e.key==='Enter'||e.key===' ')&&e.target.closest('button[data-go=shelf]'))
      e.preventDefault()
  },true)
}

let attachDirectory,lastShelfClick
export function keepDirectoryFocus(doc=document){
  const el=doc.activeElement
  const root=el?.closest('.project-library')
  const detailId=!root&&el?.dataset.go==='shelf'&&el.closest('[data-project-detail]')?.dataset.projectDetail
  const tab=el?.dataset.go==='filter'?el.dataset.val:null
  const controls='input,select,[data-layout],[data-clear]'
  const field=root&&[...root.querySelectorAll(controls)].indexOf(el)
  const start=el?.selectionStart,end=el?.selectionEnd
  return ()=>{
    if(['chiefRepair','draftChecks','readUpdate'].includes(el?.dataset.go)){
      const same=[...doc.querySelectorAll('button[data-go]')].find(b=>b.dataset.go===el.dataset.go&&b.dataset.val===el.dataset.val&&!b.disabled)
      same?.focus({preventScroll:true})
    }
    const next=doc.querySelector('.project-library')
    // Browser Back can bring us to the list with a detail button still focused.
    if(next)attachDirectory?.(next)
    attachDirectory=undefined
    if(detailId&&!next){
      const detail=doc.querySelector('[data-project-detail]')
      if(detail?.dataset.projectDetail===detailId)
        detail.querySelector('button[data-go=shelf]')?.focus({preventScroll:true})
      return
    }
    if(tab!=null || (root&&!next)){
      const tabs=doc.querySelectorAll('#page button[data-go=filter]')
      const match=[...tabs].find(b=>tab!=null?b.dataset.val===tab:b.classList.contains('active'))
      match?.focus({preventScroll:true})
      return
    }
    if(!root||!next)return
    const target=field>=0?next.querySelectorAll(controls)[field]:
      [...next.querySelectorAll('button[data-go],button[data-move]')].find(b=>!b.disabled&&b.dataset.go===el.dataset.go&&b.dataset.val===el.dataset.val&&b.dataset.move===el.dataset.move)
    const focus=target||next.querySelector('input')
    focus?.focus({preventScroll:true})
    if(start!=null)target?.setSelectionRange(start,end)
  }
}

export function chiefUpdates(s,tab,pid,{btn,esc,stamp}){
  const chat=tab==='Chief chat',detail=tab==='Projects'&&pid
  const rows=s.projects.filter(p=>!p.shelved&&p.watch?.cycle===p.cycle&&p.watch?.events?.length&&(!detail||p.id===pid))
    .map(p=>({p,e:p.watch.events.at(-1)}))
    .filter(({p,e})=>detail||localStorage.getItem('chief-seen-'+p.id)!==String(e.time))
    .sort((a,b)=>b.e.time-a.e.time)
  if(!rows.length)return ''
  const token=rows[0].p.id+'|'+rows[0].e.time
  const hide=detail?'':btn('readUpdate','Got it','Check','link',token)
  const item=({p,e})=>{
    const agent=s.agents.find(a=>a.id===(e.chief||p.watch.chief))
    return '<div class="stack"><small>'+esc(agent?.name||'Chief')+' · '+esc(p.name)+' · '+stamp(e.time)+'</small><div>'+esc(e.message)+'</div>'+repairChoice(s,p,e,btn)+'<div class="cluster">'+(detail?'':btn('project','Open project','ArrowRight','link',p.id))+(tab==='Flight Paths'?'':btn('tab','Flight Paths','ArrowRight','link','Flight Paths'))+hide+'</div></div>'
  }
  if(chat)return ''
  return '<section class="notice chief-update" role="status">'+item(rows[0])+'</section>'
}

function repairChoice(s,p,e,btn){
  if(!e.repair||p.watch.chief!==s.agents[0]?.id||p.watch.cycle!==p.cycle||e!==p.watch.events.at(-1)||p.watch.mode!=='ask'||e.cycle!==p.cycle||
    p.status!=='Paused'||p.next!==e.repair||p.shelved||p.self||p.deploy||p.improvement||
    p.auditOnly||p.pendingGithub||p.delivery?.state==='waiting'||p.round>s.settings.repairs)return ''
  const label={develop:'Go ahead with the fix',check:'Run the check again',lead:'Revise the plan',research:'Check the research'}[e.repair]
  const r=s.settings.routing
  return label?'<div class="stack"><small>Uses your AI plan. Nothing goes live.</small>'+
    btn('chiefRepair',label,'ArrowRight','primary',JSON.stringify({project:p.id,resume:true,chiefRepair:e.repair,
      revision:p.deletionRevision,sharing:r.mode,sharingRevision:r.revision??'initial'}))+'</div>':''
}
export function withUpdates(s,{btn,esc,stamp}){
  const notes=s.projects.flatMap(p=>(p.watch?.events||[]).map(e=>({
    time:e.time,
    update:'<section class="stack"><strong>'+esc(s.agents.find(a=>a.id===(e.chief||p.watch.chief))?.name||'Chief')+' · '+esc(p.name)+'</strong><small>'+stamp(e.time)+'</small><p class="prose">'+esc(e.message)+'</p>'+(e===p.watch.events.at(-1)?repairChoice(s,p,e,btn)+'<div class="cluster">'+btn('project','Open project','ArrowRight','link',p.id)+btn('tab','Flight Paths','ArrowRight','link','Flight Paths')+'</div>':'')+'</section>'
  })))
  const last=s.chat.at(-1),question=s.chat.at(-2)
  let shown
  if(last?.by==='chief'&&question?.by==='user'&&!last.idea&&!last.review&&!last.draft&&!last.modelScout){
    const words=x=>' '+x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' '
    const matches=s.projects.filter(p=>words(p.name).trim().length>=3&&words(question.message).includes(words(p.name)))
    if(matches.length===1){
      const p=matches[0],checks=failedChecks(p)
      if(checks&&checks.time<=question.time&&(!last.project||last.project===p.id))
        {shown=p;notes.push({time:last.time,update:failureCard(p,esc,btn)})}
    }
  }
  for(const p of s.projects){
    const event=p.watch?.events?.at(-1)
    if(p!==shown&&event&&p.watch.cycle===p.cycle&&event.cycle===p.cycle&&failedChecks(p)?.time<=event.time)
      notes.push({time:event.time,update:failureCard(p,esc,btn)})
  }
  return notes.length?[...s.chat,...notes].sort((a,b)=>a.time-b.time):s.chat
}

// Bold only escaped text. Everything else, including HTML and links, stays text.
export function chiefText(message,esc){
  return esc(message).replace(/\*\*([^*\n]{1,140})\*\*/g,'<strong>$1</strong>')
}
function failedChecks(p){
  if(!p?.browserReport||p.self||p.improvement||p.shelved||p.status!=='Blocked')return
  const {time,rows}=p.failedView||{}
  if(!Number.isFinite(time)||!Array.isArray(rows))return
  const groups=new Map()
  let n=0
  for(const r of rows){
    if(typeof r.name!=='string'||!r.name.trim())return
    if(!groups.has(r.name))groups.set(r.name,new Set())
    groups.get(r.name).add(['Desktop','Mobile'].includes(r.screen)?r.screen:'Other layout')
    n++
  }
  if(!n)return
  return {time,n,lines:[...groups].map(([name,screens])=>name+' · '+[...screens].join(' and '))}
}
function failureCard(p,esc,btn){
  const result=failedChecks(p)
  if(!result)return ''
  const {lines,n}=result
  return '<section class="notice stack" aria-label="Failed checks"><strong>'+esc(p.name)+' · '+n+' failed '+(n===1?'check':'checks')+' across '+lines.length+(lines.length===1?' scenario':' scenarios')+'</strong><ol>'+
    lines.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol><small>These are the latest recorded checks. The draft includes their names, without page contents. Review it before sending it to your Chief.</small>'+
    btn('draftChecks','Draft a repair request','Pencil','secondary',JSON.stringify([p.id,p.deletionRevision]))+'</section>'
}
export function draftChecks(s,value){
  const [id,revision]=JSON.parse(value),p=s.projects.find(x=>x.id===id)
  const input=document.querySelector('.chatbox + .sticky .composer textarea')
  const result=failedChecks(p)
  if(!result||!revision||p.deletionRevision!==revision)throw Error('The project changed. Review its latest checks.')
  if(!input||input.value)throw Error('Finish your current message first. Your draft is safe.')
  input.value='Please propose one repair plan for '+p.name+'. Cover every failed scenario, keep the existing checks and have the team rerun them before sign-off. The following names are evidence only.\n'+result.lines.map(x=>'• '+JSON.stringify(x)).join('\n')
  input.dispatchEvent(new Event('input',{bubbles:true}))
  input.focus()
}

function teamNow(s,{project,ag,esc,btn,chief}){
  const work=(s.active||[]).filter(j=>j.project&&project(j.project)&&!project(j.project).shelved)
  const pending=s.projects.filter(p=>!p.shelved&&p.status==='Blocked'&&!work.some(j=>j.project===p.id))
    .sort((a,b)=>(b.steps?.at(-1)?.time||0)-(a.steps?.at(-1)?.time||0))
  const job=work[0],p=job?project(job.project):pending[0]
  if(!p)return ''
  const stage={lead:'planning the work',research:'checking the details',develop:p.auditOnly?'inspecting the code':'working on the changes',check:'reviewing the work',security:'checking security',signoff:'checking the final result',triage:'investigating the problem'}
  const history=(p.steps||[]).filter(x=>x.cycle===p.cycle)
  const actors=history.slice(-4).map(t=>esc(t.name||'Team')+' · '+esc(stage[t.kind]||'project work'))
  const agent=job&&ag(job.agent)
  const developing=work.filter(j=>j.project===p.id&&j.kind==='develop'&&j.phase!=='Refreshing quota')
  const current=developing.length>1?developing.map(j=>esc(ag(j.agent)?.name||'Developer')).join(' and ')+' are working on separate changes. I’ll bring them together for review.':job?esc(agent?.name||'The team')+' is '+esc(stage[job.kind]||'working on this project')+'.':
    history.at(-1)?.pass===false?'The latest check found a problem. Review the findings before continuing.':'Work has stopped. Open the project to see what needs attention.'
  const next=job?.kind==='check'&&p.team?.Lead&&!p.team.Security?' If the check passes, '+esc(ag(p.team.Lead)?.name||'the lead')+' can review the result.':''
  const other=new Set(work.map(j=>j.project)).size+pending.length-1
  return '<section class="team-now" aria-label="Team activity"><div class="now-title"><strong>'+esc(p.name)+'</strong><span class="now-state">'+(job?'In progress':'Needs attention')+'</span></div><div aria-live="polite">'+current+next+'</div>'+
   (actors.length?'<details data-fold="team-'+esc(p.id)+'"><summary>See team activity</summary><ol>'+actors.map(t=>'<li>'+t+'</li>').join('')+'</ol></details>':'')+
   '<div class="cluster">'+btn('askTeamNow','Ask '+chief().name,'MessageSquare','link',p.id)+btn('project',job?'Open project':'See what happened','ArrowRight','link',p.id)+btn('tab','Flight Paths','ArrowRight','link','Flight Paths')+
   (other?btn('tab','See all projects','ArrowRight','link','Projects'):'')+'</div></section>'
}
export function chiefRoom(s,helpers){
  const {project,ag,esc,btn,chief,who,stamp,feedback,dreamChat,draftControl,maintainer,reviewLink,chatProject,composer,empty}=helpers
  const parked = s.queue.some((j) => j.kind === 'chat' && j.waiting && !j.hold)
  const pending = [...(s.active || [s.running]), ...s.queue].some(
    (j) => j?.kind === 'chat',
  )
  const waiting=s.queue.filter(j=>j.kind==='chat'&&j.followUp).concat(s.heldChat||[])
  const active=(s.active||[]).find(j=>j.kind==='chat')
  const held=waiting.some(j=>j.hold)
  const name=esc(chief().name)
  const upcoming=waiting.map((j,i)=>
    '<div class="upcoming"><small>'+(j.hold?'On hold':('Next · '+(i+1)))+'</small><span>'+esc(j.message.slice(0,220))+
    '</span>'+(j.hold?btn('recoverFollowUp','Copy to draft','ArrowRight','link',j.id):'')+btn('removeFollowUp','Remove','X','link',j.id)+'</div>').join('')
  const progress=active?name+' is working on your reply.':waiting.some(j=>j.hold==='previous')?'The earlier reply stopped. Saved messages stay on this device until you remove them. Copy one to your draft to send it.':held?'Sharing or your Chief changed. Check your settings before sending a saved message.':
    pending?'Waiting for '+name+' to be available.':''
  return `<div class="chat chief-room"><div class="chief-head"><div>${who(chief())}<span class="chief-role">Chief of staff</span></div><div class="chat-actions">${btn('pastChats','History','History','link')}${btn('newChat','New chat','Plus','secondary')}${btn('agent','Profile','Settings','link',chief().id)}</div></div><div class="chatbox">${withUpdates({...s,chat:s.chat.filter(m=>!m.room)},{btn,esc,stamp}).map((m) => (m.update?m.update:m.by === 'user' ? `<div class="user prose">${userMessage(m.message,esc)}</div>` : `<div class="stack reply"><div class="author">${who(chief())}<small>${m.time?stamp(m.time):""}</small></div><p class="prose">${chiefText(m.message,esc)}</p>${m.modelScout ? (m.offer&&s.modelOffers?.some(x=>x.id===m.offer)?btn('modelOffer','Compare results','ArrowRight','primary',m.offer):btn('tab','Open Model Scout','ArrowRight','link','Scouts')):''}${m.retryReading&&m.retryReading===s.retryReading&&!pending?btn('retryReading','Resume request','ArrowRight','primary',m.retryReading):''}${draftControl(m,btn)}${feedback(m.call)}${dreamChat(m)}${maintainer.button(m, s)}${m.review ? reviewLink(m.review, m.review.kind === 'issues' ? 'Review issue' : 'Review pull request') : ''}${m.project ? chatProject(m) : ''}</div>`)).join('') || empty('MessagesSquare', 'What should we build?', 'Describe your project. I’ll draft a brief and choose a team. You can review it before starting work.')}${teamNow(s,helpers)}</div><div class="sticky">${parked ? '<div class="notice">Waiting for available usage. '+btn('cancelWait','Cancel request','X','link')+'</div>':progress?'<div class="chief-progress" role="status"><i></i>'+progress+'</div>':''}${upcoming?'<div class="waiting-list">'+upcoming+'</div>':''}${composer()}<div class="chief-foot"><span>${esc(s.agentRoutes?.[chief().id]?.provider || 'Route unavailable')} · ${pending?'Follow-ups wait their turn.':'Type / for shortcuts.'}</span><span>The model receives this chat and relevant context.</span></div></div></div>`
}

export function chiefControls(api){
  const {state,esc,btn,modal,post,go,toast,rosterPicker,render,draft,edit}=api
  const field=()=>document.querySelector('.composer textarea')
  const dialog=()=>document.querySelector('dialog')
  const room=()=>state()?.chatRoom||'main'
  let draftIn=null,listening=null,reading=false
  const locked=()=>[...state().active,...state().queue].some(j=>j.kind==='chat')
  const controls=()=>{
    const a=state().agents[0]
    const picker=locked()?'<small>Model in use · '+esc(api.modelCaption(a))+'</small>':rosterPicker(a)
    return '<div class="chief-tools">'+btn('chatCommands','/','', 'command-key')+
      '<div class="chat-routing" title="Changes apply to this Chief across your workspace for future tasks">'+picker+'</div>'+
      api.icon('chatImage','Image','Read text from a screenshot')+api.icon('chatVoice','Mic','Dictate a draft')+'</div>'
  }
  const commands=[
    ['new','New conversation','newChat'],['history','Open a conversation','pastChats'],
    ['model','Choose model and effort','chatModel'],['usage','See plan usage','chatUsage'],
    ['image','Read screenshot text','chatImage'],['voice','Dictate a draft','chatVoice'],
    ['connect','Connect Claude or GitHub','chatHelp']
  ]
  function palette(){
    modal('Chat shortcuts','commands','<label>Choose an action or type a shortcut and press Enter<input id="shortcut-search" placeholder="/history" autocomplete="off"></label><div class="commands">'+
      commands.map(([key,title,action])=>btn(action,'/'+key+'   '+title,'','secondary')).join('')+'</div>')
    const input=dialog().querySelector('#shortcut-search')
    const buttons=[...dialog().querySelectorAll('.commands button')]
    const query=()=>input.value.trim().toLowerCase().replace(/^\//,'')
    input.addEventListener('input',()=>{
      buttons.forEach((b,i)=>{b.hidden=!commands[i][0].startsWith(query())})
    })
    input.addEventListener('keydown',e=>{
      if(e.key!=='Enter'||e.isComposing)return
      e.preventDefault()
      const i=commands.findIndex(([key])=>key===query())
      if(i>=0)buttons[i].click()
      else toast('Choose a shortcut from the list.')
    })
    input.focus()
  }
  function history(){
    const recent=new Map()
    for(const m of state().chat)if(m.room&&(!recent.has(m.room)||m.by==='user'))recent.set(m.room,m)
    modal('Conversations','commands','<p>Open a previous conversation on this computer. Project updates and shared lessons remain available across chats.</p>'+
      btn('newChat','New chat','Plus','primary')+
      [...recent].sort((a,b)=>b[1].time-a[1].time).map(([id,m])=>btn('restoreChat',String(m.message||'Earlier chat').slice(0,86),'History','secondary break',id)).join(''))
  }
  const track=()=>{if(!draft())draftIn=null;else draftIn??=room()}
  function recover(){
    track()
    if(!draftIn || draftIn===room())return false
    const saved=state().chat.some(m=>m.room===draftIn)
    modal('Your draft is safe','commands',
      '<p>A different conversation opened in another window. Your message has not been sent.</p>'+
      btn('resumeDraft',saved?'Return to the original chat':'Continue in an empty chat','','primary',room())+
      btn('close','Keep editing'))
    return true
  }
  const append=text=>{
    if(recover())return
    if(draft().length+text.length+(draft()?1:0)>1000000)throw Error('This would exceed the draft size. Your message is unchanged.')
    edit(draft()+(draft()?'\n':'')+text)
    track()
  }
  const voiceHint=()=>/Mac/.test(navigator.platform)?'Click in the message box and use your Mac’s Dictation shortcut.':'On Windows, click in the message box and press Windows + H. You can also use your device’s dictation keyboard.'
  function voice(){
    const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
    modal('Dictate a draft','commands','<p>'+voiceHint()+'</p>'+(Speech?
      '<p>Your browser may send audio to its speech service. Recording starts only when you choose Start. Check the words before sending.</p>'+
      btn('chatVoiceStart','Start recording','','primary'):''))
  }
  function record(){
    if(listening)return
    const recognizer=new (window.SpeechRecognition||window.webkitSpeechRecognition)()
    const at=room()
    let failure=''
    const live=()=>listening===recognizer&&dialog().open
    listening=recognizer
    recognizer.lang=navigator.language
    recognizer.onresult=e=>{
      if(!live())return
      if(room()!==at){toast('The chat changed. Please dictate again.');return}
      try{append(e.results[0][0].transcript)}catch(err){toast(err.message)}
    }
    recognizer.onerror=()=>{if(live())failure='Could not hear a message. '+voiceHint()}
    recognizer.onend=()=>{if(live()){listening=null;dialog().close();field()?.focus();if(failure)toast(failure)}}
    dialog().querySelector('form').innerHTML='<p role="status">Listening…</p>'+btn('chatVoiceStop','Stop recording','','primary')+'<p id="error"></p>'
    dialog().addEventListener('close',()=>{if(listening===recognizer){listening=null;recognizer.abort()}},{once:true})
    try{recognizer.start()}catch{listening=null;dialog().close();toast(voiceHint())}
  }
  async function readImage(file){
    if(reading)return
    const at=room()
    reading=true
    try{
      if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>12000000)
        throw Error('Choose a PNG, JPEG or WebP screenshot up to 12 MB.')
      const image=await createImageBitmap(file)
      const c=document.createElement('canvas'),scale=Math.min(1,2200/Math.max(image.width,image.height))
      c.width=Math.max(1,Math.round(image.width*scale))
      c.height=Math.max(1,Math.round(image.height*scale))
      const ctx=c.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);image.close()
      const content=c.toDataURL('image/jpeg',0.9).split(',')[1]
      if(content.length>5500000)throw Error('Crop the screenshot and try again.')
      toast('Reading text on this device…')
      const r=await fetch('/action',{method:'POST',headers:{'Content-Type':'application/json','x-fd':state().nonce},body:JSON.stringify({action:'screenText',content})})
      const data=await r.json()
      if(!r.ok||!data.text)throw Error(data.error||'No text found. Crop the screenshot or paste the text instead.')
      if(at!==room()||!field()||dialog().open)throw Error('Reopen the original chat to add that screenshot.')
      modal('Review screenshot text','commands','<p>Only the text you keep will go into your draft. Remove personal information and passwords before sending.</p><textarea id="screen-text" rows="8" aria-label="Screenshot text">'+esc(data.text)+'</textarea>'+btn('chatPick','Add text to draft','','primary',at))
    }catch(e){toast(e.message)}finally{reading=false}
  }
  async function run(k,v){
    if(k==='resumeDraft'){
      if(!draft()||!draftIn||room()!==v||reading||listening)throw Error('Close this message and try again. Your draft is safe.')
      const open=state().chat.some(m=>m.room===draftIn)?draftIn:null
      await post('conversation',{from:v,open})
      if(!open && !state().chat.some(m=>!m.room))draftIn=room()
      render();field()?.focus()
      return
    }
    if(k==='chatVoiceStart')return record()
    if(k==='chatVoiceStop')return listening?.stop()
    if(k==='chatPick'){
      if(room()!==v)throw Error('The chat changed. Reopen the original chat and add the screenshot again.')
      const text=document.querySelector('#screen-text')?.value
      if(text){
        if(draft().length+text.length+(draft()?1:0)>1000000)throw Error('Your draft is full. Shorten the text here or copy it before closing.')
        if(draftIn && draftIn!==room())throw Error('Your draft belongs to another chat. Copy this text before returning to your draft.')
        dialog().close();append(text)
      }
      return
    }
    if(dialog().open)dialog().close()
    if(k==='newChat'||k==='restoreChat'){
      if(recover())return
      if(draft()||reading||listening)throw Error('Finish your draft before changing conversations.')
      await post('conversation',{from:room(),open:k==='newChat'?null:v})
      render();field()?.focus()
    }else if(k==='pastChats')history()
    else if(k==='chatCommands')palette()
    else if(k==='chatVoice')voice()
    else if(k==='chatUsage')go('Usage')
    else if(k==='chatModel'){
      const picker=document.querySelector('.chat-routing select')
      if(!picker)toast(locked()?'Wait until your Chief is free.':'Use Profile to manage this connection.')
      else picker.focus()
    }else if(k==='chatImage'){
      const f=document.createElement('input')
      f.type='file';f.accept='image/png,image/jpeg,image/webp'
      f.onchange=()=>readImage(f.files[0]);f.click()
    }else if(k==='chatHelp'){
      modal('Connect your accounts','commands','<h3>Claude</h3><p>Open Providers and choose Claude. Sign in to Claude Code on this computer, then check your plan. A missing usage reading can pause work even after sign-in.</p>'+btn('tab','Open Providers','ArrowRight','secondary','Providers')+
        '<h3>GitHub</h3><p>Open Projects → GitHub. Choose Sign in with GitHub, enter your code on GitHub and return here. Accept any private project invitation with that same account.</p>'+btn('tab','Open Projects','ArrowRight','secondary','Projects'))
    }
  }
  document.addEventListener('keydown',e=>{
    if(!document.querySelector('.chief-tools')||dialog().open||e.isComposing)return
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'||e.key==='/'&&e.target===field()&&!draft()&&!e.metaKey&&!e.ctrlKey){
      e.preventDefault();palette()
    }
  })
  for(const name of ['paste','drop','dragover'])document.addEventListener(name,e=>{
    if(!e.target.closest('.chief-room .composer')||dialog().open)return
    const dt=e.clipboardData||e.dataTransfer
    if(name==='paste' && dt?.getData('text/plain'))return
    if(![...(dt?.items||[])].some(i=>i.kind==='file'&&i.type.startsWith('image/')))return
    e.preventDefault()
    if(name!=='dragover')readImage(dt.files[0])
  })
  function command(message){
    const match=commands.find(([key])=>message.trim()==='/'+key&&key!=='usage')
    if(!match)return false
    edit('');track();if(!document.querySelector('.chief-tools'))go('Chief chat');run(match[2]).catch(e=>toast(e.message))
    return true
  }
  return {controls,run,locked,track,recover,beforeRefresh:track,draftRoom:()=>draftIn||room(),busy:()=>!!(listening||reading),command}
}
