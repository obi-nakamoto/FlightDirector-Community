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
  const flow=p.shelved?'Restore this project to continue.':busy?'The team is working. Follow each step in Flight Paths.':
    p.pendingGithub?.direct?'Check whether GitHub received the earlier update. This will not send anything.':
    p.pendingGithub?'Check GitHub before sending again. The last proposal was not confirmed.':
    p.delivery?.state==='waiting'?'One draft can go to GitHub after checks pass. Change this in Publish → GitHub.':
    p.status==='Approval'?'Review the release decision below before starting new work.':
    p.serverUpdate?.state==='Unconfirmed'?'Ask the server owner to check the last restart before trying again.':
    drafts.has(p.id)?'Your request is still here in this window. Choose Work on project to finish it.':
    p.next?'Resume the current task or describe a different change.':
    p.checked?'Review the team’s work. Choose Publish when you want to share it.':'Describe one change or ask the team to work from your saved plan.'
  const game=g?.id===990000000000003&&g.name==='fd-example/demo-game'&&g.branch==='main'
  const sent=p.checked&&p.pullRequests?.find(x=>x.signature===p.checked)
  const coop=game&&!p.shelved&&!busy&&!p.auditOnly&&!p.deploy
  const action=busy?btn('pause','Pause','Pause')+btn('tab','Flight Paths','ArrowRight','primary','Flight Paths'):
    p.shelved?btn('shelf','Restore','Archive','primary'):
    (p.next && p.status!=='Approval'?btn('start','Resume','Play'):'')+
    (p.pendingGithub?.direct?btn('pullRequest','Check GitHub','GitBranch','primary'):'')+
    btn('work','Work on project','Pencil',p.pendingGithub?.direct?'secondary':'primary')+
    (g||folder?btn('latest','Get latest changes','RefreshCw'):btn('github','Connect GitHub','GitBranch'))+
    (coop?(!saved&&p.status==='Ready'?btn('checkoutRepo','Get full project','Download'):'')+
      (p.checked&&!sent&&!p.pendingGithub?.direct?(r?.write?btn('pullRequest','Review changes','GitBranch','primary'):btn('reviewAccess','Review changes','GitBranch')):'')+
      (p.status==='Ready'||p.checked?btn('playGame','Play on this Mac','Play'):'')+
      btn('website','Publish to website','Rocket'):'')+
    (coop?'':btn('publish','Publish','Rocket'))
  const tools=(!busy?btn('edit','Brief & team','Pencil')+btn('import','Add files','Upload'):'')+
    (files?btn('download','Download files','Download'):'')+
    (!p.deploy&&!busy&&!p.shelved&&files?btn('verifyProject','Verify only','RefreshCw'):'')+
    (p.auditOnly&&p.status==='Blocked'&&!p.shelved?btn('repairCycle','Start repair cycle','Play'):'')
  return `<section class="ph stack">
    <div class="ph-top stack"><p>${flow}</p>${p.delivery?.state==='local'&&p.delivery.reason?'<p class="notice">Kept in FD. '+esc(p.delivery.reason)+'</p>':''}<div class="cluster">${action}</div>
    ${coop?`<div class="pub-step"><b>On this Mac · ${esc(g.head.slice(0,10))}${p.edits?' plus your local changes':''}</b>
      <p>${p.pendingGithub?.direct?'Choose Check GitHub above before sending more changes.':sent?sent.direct?'Sent directly to GitHub.':'Proposal #'+esc(sent.number)+' sent. Check its status on GitHub.':!saved&&p.status==='Ready'?'Selected files only. Choose Get full project for all three sports and artwork. Select source and tests so the team can work across the game.':'Choose Work on project, then Review changes after the team checks your work.'} Sharing code and publishing the game are separate.</p>
      <small>${p.serverUpdate?.state==='Healthy'?'Last confirmed live version · '+esc(p.serverUpdate.tip.slice(0,10))+' on '+esc(new Date(p.serverUpdate.time).toLocaleString())+'.':'Live version not confirmed on this Mac.'} Another computer may have published since then.</small></div>`:''}
    ${g&&!p.shelved&&!busy?'<div class="cluster">'+btn('people','People & access','ShieldCheck','link')+(coop?btn('publish','Publish','Rocket','link')+'<small>GitHub, installers &amp; other options</small>':'')+'</div>':''}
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
export function work(p,{modal,btn,esc,post,render}){
  const previous=drafts.get(p.id)
  modal('Work on project','guide',`<section class="publish stack">
    ${p.pendingGithub?.direct?'<p class="yellow">An earlier GitHub update is unconfirmed. You can keep working. Choose Check GitHub before sharing again.</p>':''}
    <label>What do you want to change?<textarea rows="4" id="ph-request" placeholder="For example, make the menu easier to read on a phone.">${esc(previous?.text||'')}</textarea></label>
    <small>Leave blank to use the saved plan. New instructions go at the end. Keep passwords and keys out.</small>
    <details><summary>Read the saved plan</summary><p class="prose">${esc(p.brief)}</p></details>
    <p>The team will use your model allowance and share the selected files with its providers. Starting again replaces any unfinished task and requires fresh checks.${p.auditOnly?' The developer can now edit this copy.':''}${p.status==='Approval'?' This cancels the pending release decision.':''}${p.delivery?.state==='waiting'?' This cancels permission to send the draft.':''} No GitHub or live update starts here.</p>
    ${previous&&previous.revision!==p.deletionRevision?'<p class="notice">The project changed since you typed this. Read the latest plan before starting.</p>':''}
    <div class="cluster"><button type="button" class="primary" id="ph-start">Start team</button>${btn('close','Back')}<button type="button" class="link" id="ph-discard">Discard draft</button></div>
    <small>Back keeps the draft in this window until you close or reload it.</small></section>`)
  const d=document.querySelector('dialog'), q=id=>d.querySelector('#ph-'+id)
  const field=q('request'),start=q('start')
  const change=()=>{
    if(field.value)drafts.set(p.id,{text:field.value,revision:p.deletionRevision})
    else drafts.delete(p.id)
  }
  requestNotice(field,p.brief)
  field.oninput=()=>{change();requestNotice(field,p.brief)}
  field.focus()
  q('discard').onclick=()=>{drafts.delete(p.id);d.close();render()}
  d.addEventListener('close',()=>render(),{once:true})
  start.onclick=async()=>{
    start.disabled=true
    try{
      await post('start',{project:p.id,revision:p.deletionRevision,request:field.value})
      drafts.delete(p.id)
      render()
    }catch(e){
      if(field.isConnected)d.querySelector('#error').textContent=e.message
      start.disabled=false
    }
  }
}

export function viewProject(p,{s,btn,esc,I,pill,deleteButton,improvementCard,card,reviewLink,githubCard,stamp,ag,chief,projectIdeas,browserPanel,feedback,browserRows,acceptancePanel,who,roleName}) {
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
