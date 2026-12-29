// Offline exchange. Only open signed JSON with the local verifier, never chat.
const permissions={direct:'Send changes straight to this GitHub branch',read:'Read a GitHub repository',propose:'Propose a change on GitHub',
  collaborate:'Collaborate on the FD project',publish:'Publish to one server'}
const titles={invite:'Invitation',request:'Access request',approve:'Owner approved · setup unverified',
  decline:'Owner declined',revoke:'Approval withdrawn · check server access'}
const fileNames={invite:'invitation',request:'request',approve:'approval',decline:'refusal',revoke:'withdrawal'}
const nextForRequester={
  direct:"Use the same GitHub username and this Mac. Review each change. GitHub can still block it.",
  read:'Wait for the repository owner to confirm setup. Then sign in to GitHub and check you can open the repository.',
  propose:'Wait for the repository owner to confirm your role. Check your GitHub permissions before preparing a proposal.',
  collaborate:'Agree with the owner on a private way to exchange project files. FD does not synchronize them automatically.',
  publish:'Wait for the administrator to enroll this device. For Demo, open the connected project and choose Publish → Website or game → Test connection. For other servers, verify access with the administrator.'
}
const labels={invite:'Sign invitation',request:'Sign access request',approve:'Approve request',
  decline:'Decline request',revoke:'Withdraw approval'}
const explain={
  direct:"Only the GitHub owner should issue this. Confirm the GitHub username and device fingerprint separately. This lets FD offer direct updates where GitHub allows them. To require review outside FD, protect the branch on GitHub.",
  read:'Ask for read access only where GitHub supports it. Private personal repositories give collaborators write access. Do not add a collaborator for read-only access.',
  propose:'Check GitHub permissions before adding a contributor. On private personal repositories collaborators get write access, including direct pushes to unprotected branches. FD can limit only actions performed in FD.',
  collaborate:'Agree on the files and responsibilities directly. Exchange reviewed copies through a private channel. FD does not synchronize workspaces or share chats and memories.',
  publish:'Use the server’s trusted admin console to enroll this key for this destination only. An enrolled key can publish. The server does not require a separate FD owner decision for each update. Restrict it to the update and readiness commands. Disable shell access and forwarding. Have the requester test the connection.'
}
const revoke={
  direct:"Withdraw this permission in FD and remove write access on GitHub. A signed withdrawal cannot lock someone out of GitHub.",
  read:'Remove the GitHub collaborator or team permission and verify that access has ended.',
  propose:'Remove the GitHub write permission and check the remaining team roles.',
  collaborate:'End sharing in the service you used. Copies already received can’t be recalled.',
  publish:'Remove this exact key on the server, close active sessions and confirm that the device can no longer connect.'
}
export function accessGuide({p,choices,tool,esc,advanced,game}) {
  const action=(id,text,cls='secondary')=>`<button type="button" class="${cls}" data-access="${id}">${text}</button>`
  const panel=choices('Access inbox',`<p>${p?'Invite someone or review a request for this project.':'Open a signed invitation or decision from the project owner.'} Choose a separate invitation for each permission. Only an owner or someone they authorized can decide. Being project lead gives no extra access.</p><small>Exchange these files privately without a GitHub account or invitation. FD’s read-only setting never reduces GitHub permissions.</small>
    ${p?.github?`<details class="pub-step"><summary>How do I add or remove someone?</summary>
      <p>Agree who can work on the project. Choose Invite someone, then send the signed file privately. They open it in Get started → Access inbox and send a signed request back. Confirm the person and both fingerprints by phone before approving.</p>
      <p><b>GitHub</b> · Only the repository owner or administrator can <a href="https://github.com/${esc(p.github.name)}/settings/access" target="_blank" rel="noreferrer">manage collaborators</a>. A personal private repository gives collaborators write access. If only the owner should merge, verify <a href="https://github.com/${esc(p.github.name)}/settings/branches" target="_blank" rel="noreferrer">branch protection</a> and who can bypass it before inviting them. If unavailable, exchange a separate copy.</p>
      <p><b>Website</b> · The server administrator enrolls each public device key once. Every enrolled person can then approve their own updates. To remove someone, revoke the key on the server and verify it no longer works. Send a signed withdrawal too. It cannot remove access by itself.</p></details>`:''}
    <div class="cluster">${p?action('invite','Invite someone','primary'):''}${action('file','Open signed file')}${action('refresh','Refresh')}</div>
    <input type="file" hidden id="pub-file" accept=".json,application/json">
    <div class="stack" id="pub-task"></div><div role="alert" class="red break" id="pub-message"></div>
    <div id="pub-inbox" class="stack">Loading your saved records…</div>
    ${advanced('<p>Each invitation is for one device and permission. Invitations and requests expire after 48 hours. Deliver files directly, for example as a private attachment. There is no shared inbox service. Confirm the name, device, fingerprint and target with the sender on a call before accepting a file.</p><p>Choose First time on this Mac to create your own signing identity. A server request uses a separate deployment identity. Private keys never belong in the project.</p><p>For a replacement device, enroll and verify its new key before removing the old one. For a lost device, revoke the old key immediately using the administrator console.</p>')}`)
  const q=sel=>panel.querySelector(sel)
  const task=q('#pub-task'),message=q('#pub-message'),list=q('#pub-inbox')
  const call=body=>tool({...body,project:p?.id})
  let rows=[],work,selected,busy=false
  const save=event=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(event,null,2)],{type:'application/json'}))
    a.download='FD-'+event.body.kind+'-'+event.body.id+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  const stamp=d=>new Date(d).toLocaleString()
  const scope=t=>`<strong>${esc(permissions[t.permission])}</strong><p>${esc(t.repo)} · ${esc(t.branch||t.project)}
    ${t.host?'<br>'+esc(t.user)+' @ '+esc(t.host)+' · SSH port '+esc(t.port):''}</p>`
  const detail=d=>`<p>${esc(d.person)} · ${esc(d.device)} · ${esc(stamp(d.created))}</p><code>${esc(d.fingerprint)}</code>`
  const checkDevice=action('checkDevice','Check this computer’s identity')+'<details><summary>First time on this Mac?</summary><p>Create a dedicated signing key for this step. It stays on this Mac without a password. Only the public part is shared. Keep your Mac account private.</p>'+action('createIdentity','Create a key on this Mac')+'</details><div id="pub-identity" role="status"></div>'
  const identity=`<label>Your name<input id="pub-name" maxlength="48" autocomplete="off" required></label>
    <label>This device<input id="pub-device" placeholder="My Mac" maxlength="48" autocomplete="off" required></label>`
  const attestation=`<label class="row"><input type="checkbox" id="pub-confirm"> I’m the owner or explicitly authorized for this exact permission.</label>`
  function render(){
    list.innerHTML='<b>On this computer</b>'+(rows.length?rows.map(({events},i)=>{
      const d=events.at(-1)
      return `<div class="pub-step">${scope(d.target)}
        <p>${esc(titles[d.kind])}${d.expired&&events.length<3?' · Expired':''}</p>
        <small>${esc(d.person)} · ${esc(d.device)}</small>${action('view-'+i,'View record')}</div>`
    }).join(''):'<small>No files received or signed here yet.</small>')
  }
  async function refresh(){
    rows=(await call({op:'inbox'})).rows
    render()
  }
  function invite(){
    work={kind:'invite'}
    task.innerHTML=`<div class="pub-step"><b>Invite one person</b><p>${esc(p.github?.name||p.name)} · ${esc(p.github?.branch||'Local project')}</p>
      <label>What may they request?<select id="pub-permission">${Object.entries(permissions)
        .filter(([k])=>p.github||!['read','propose','direct'].includes(k))
        .map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')}</select></label>
      <div id="pub-target" hidden><label>SSH host<input id="pub-host" placeholder="game.example.org" value="${game?'game.invalid':''}"></label>
        <label>Port<input id="pub-port" type="number" min="1" max="65535" value="${game?'2222':'22'}"></label>
        <label>Deployment account<input id="pub-user" value="${game?'fd-demo':''}"></label></div>
      <p id="pub-explain"></p>${identity}${checkDevice}${attestation}
      <small>Uses this device’s fd_identity public identity. Send the file to one person within 48 hours. No permission is granted.</small>
      ${action('sign',labels.invite,'primary')}</div>`
    const change=()=>{
      const value=q('#pub-permission').value
      q('#pub-target').hidden=value!=='publish'
      q('#pub-explain').textContent=explain[value]
      q('#pub-confirm').checked=false
    }
    q('#pub-permission').onchange=change
    change()
  }
  function record(row){
    selected=row
    const d=row.events.at(-1), t=d.target, dev=row.events[1]
    const pending=d.expired&&row.events.length<3
    const actions=pending?'':!row.owner&&d.kind==='invite'?
      action('request','Request this access'):
      p&&row.owner&&d.kind==='request'?action('approve','Review approval')+action('decline','Review refusal'):
      p&&row.owner&&d.kind==='approve'?action('revoke','Review withdrawal'):''
    task.innerHTML=`<div class="pub-step">${scope(t)}<p>${esc(titles[d.kind])}</p>
      <small>${pending?'Expired · Ask for a new invitation.':row.events.length<3?'Reply by '+esc(stamp(d.expires)):'This records a decision. Access must be verified separately.'}</small>
      ${d.kind==='invite'&&row.owner&&!pending?'<p>Send the invitation file privately. Ask the recipient to open Projects → Get started → Access inbox.</p>':''}
      ${d.kind==='request'&&!pending?(row.owner?'<p>Check the person and device before deciding. A signed decision does not change access.</p>':'<p>Waiting for the owner. Send the request file to them.</p>'):''}
      ${row.events.length>=3&&row.owner?'<p>Send the decision file back to the requester. There is no automatic delivery.</p>':''}
      ${d.kind==='approve'?'<p>'+(row.owner?explain:nextForRequester)[t.permission]+'</p>':d.kind==='revoke'?'<p>'+(row.owner?revoke[t.permission]:'Stop using this permission. Ask the owner to confirm removal.')+'</p>':''}
      ${row.events.map(event=>'<div><small>'+esc(titles[event.kind])+'</small>'+detail(event)+'</div>').join('')}
      ${dev&&t.permission==='publish'?'<details><summary>Deployment public key</summary><code>'+esc(dev.publicKey)+'</code></details>':''}
      <div class="cluster">${action('save','Save '+fileNames[d.kind]+' file')}${actions}</div></div>`
  }
  function decide(kind){
    const d=selected.events.at(-1)
    work={kind,id:d.id,previous:d.stamp}
    task.innerHTML=`<div class="pub-step">${scope(d.target)}${detail(d)}
      <p>${kind==='request'&&d.target.permission!=='publish'?'Send the signed request privately to the owner. Repository access is managed separately on GitHub.':kind==='request'?'Ask your administrator to enroll the exact key named here. A separate local copy of the project may use a different key. Use this computer’s dedicated identity ('+esc(d.identity)+'). Send the signed request to the owner.':kind==='revoke'?revoke[d.target.permission]:'Confirm the requester and fingerprint by phone or in person. Signing only records your decision. It never grants access.'}</p>
      ${kind==='request'&&d.target.permission==='direct'?'<p>For your name enter your exact GitHub username without @.</p>':''}${identity}${checkDevice}${kind==='request'?'<label class="row"><input type="checkbox" id="pub-confirm"> I verified the invitation with its owner.</label>':attestation}
      ${action('sign',labels[kind],'primary')}</div>`
  }
  async function imported(file){
    if(!file)return
    if(file.size>12000||!file.name.endsWith('.json'))throw Error('Choose a signed FD access file ending in .json.')
    const text=await file.text()
    const d=await call({op:'inspect',text})
    work={op:'receive',text,confirm:d.stamp}
    task.innerHTML=`<div class="pub-step"><b>Signature checked · ${esc(titles[d.kind])}</b>
      <p>A signature alone does not tell you who this person is. Confirm the person, project, permission and owner fingerprint in a separate call. Never trust a name or project lead title as proof of ownership.</p>
      ${scope(d.target)}${detail(d)}
      <label class="row"><input type="checkbox" id="pub-confirm"> I confirmed this fingerprint and the exact permission with the sender.</label>
      ${action('receive','Save to my inbox','primary')}</div>`
  }
  async function run(fn){
    if(busy)return
    busy=true
    const button=panel.querySelector('[data-access=sign]')
    if(button)button.disabled=true
    message.textContent=''
    try{await fn()}catch(e){message.textContent=e.message;message.scrollIntoView({block:'nearest'})}
    finally{busy=false;if(button)button.disabled=false}
  }
  panel.addEventListener('input',e=>{
    if(e.target.matches('#pub-name,#pub-device,#pub-host,#pub-port,#pub-user')){
      const check=q('#pub-confirm')
      if(check)check.checked=false
    }
  })
  panel.addEventListener('click',e=>{
    const op=e.target.closest('[data-access]')?.dataset.access
    if(!op)return
    run(async()=>{
      if(op==='file'){q('#pub-file').value='';return q('#pub-file').click()}
      if(op==='refresh'){task.replaceChildren();return refresh()}
      if(op==='invite')invite()
      if(op.startsWith('view-'))record(rows[Number(op.slice(5))])
      if(op==='save')return save(selected.latest)
      if(['request','approve','decline','revoke'].includes(op))decide(op)
      if(op==='checkDevice'||op==='createIdentity'){
        const info=await call({op:op==='createIdentity'?op:'identity',confirmed:op==='createIdentity',id:work.kind==='request'?work.id:undefined})
        work.fingerprint=info.fingerprint
        q('#pub-identity').innerHTML='<small>Compare this fingerprint with your administrator.</small><code>'+esc(info.fingerprint)+'</code>'
        return
      }
      if(op==='sign'||op==='receive'){
        if(!q('#pub-confirm').checked)throw Error('Check the confirmation above first.')
        let id
        if(op==='sign'){
          if(!work.fingerprint)throw Error('Check the public identity on this device before signing.')
          const body={...work,op:'sign',confirmed:true,authorized:work.kind!=='request',
            person:q('#pub-name').value.trim(),device:q('#pub-device').value.trim()}
          if(work.kind==='invite')Object.assign(body,{permission:q('#pub-permission').value,host:q('#pub-host').value.trim(),port:Number(q('#pub-port').value),user:q('#pub-user').value.trim()})
          id=(await call(body)).detail.id
        }else id=(await call({...work,verified:true})).id
        await refresh()
        record(rows.find(row=>row.latest.body.id===id))
      }
      task.scrollIntoView({block:'start'})
    })
  })
  q('#pub-file').onchange=e=>run(()=>imported(e.target.files[0]))
  run(refresh)
}
