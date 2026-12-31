import {serverGuide} from './setup.js'
import {tested} from './project.js'
import {accessGuide} from './access.js'
// Guide people to FD's existing actions. A guide screen never starts work,
// grants repository access, creates an installer or approves a deployment.
const route = (key,title,copy,icon,{I,esc}) => `<button type="button" class="pub-option" data-guide="${key}">
  <span>${I(icon,21)}</span><span><b>${esc(title)}</b><small>${esc(copy)}</small></span>${I('ChevronRight',16)}</button>`

export function openGuide(s,p,ui,start) {
  const {esc,btn,I,modal}=ui
  const dialog=document.querySelector('dialog')
  const choose=(...parts)=>route(...parts,ui)
  const step=(title,copy,action='')=>`<div class="pub-step"><b>${title}</b><p>${copy}</p>${action}</div>`
  const next=(k,name,icon='ArrowRight',v='')=>btn(k,name,icon,'primary',v)
  const advanced=body=>'<details class="pub-extra"><summary>Advanced settings</summary>'+body+'</details>'
  const local='Checking your work, sending a proposal and going live are separate decisions.'
  const home=()=>choices(p?'Publish':'Start a project',p?
    `<p>Where would you like to share <strong>${esc(p?.name||'Projects')}</strong>?</p>
    ${choose('site','Website or game','Check the server and plan a live update.','Server')}
    ${choose('desktop','Desktop app','Choose a computer and see which installers you can make.','Box')}
    ${choose('git','GitHub','Send a change for review or continue after a merge.','GitBranch')}
    ${choose('access','Access inbox','Manage requests for this project and review device access.','ShieldCheck')}
    <small>${local} Opening this guide sends nothing.</small>`:
    `<div class="between cluster"><p>Need help connecting your AI team?</p><button type="button" class="link" data-guide="onboard">Set up AI</button></div><p>Where is your work today?</p>
    ${choose('new','I have an idea','Describe it in your own words and choose where it should run.','Lightbulb')}
    ${choose('takeover','On this computer','Choose a folder and check the project summary.','FolderOpen')}
    ${choose('github','On GitHub','Join an existing project and bring its files to this computer.','GitBranch')}
    ${choose('createRepo','Create a GitHub repository','Make a new home for your files on GitHub.','Plus')}
    ${choose('access','Access inbox','Open an invitation or a signed decision from an owner.','ShieldCheck')}
    <small>You can review the plan before any agent starts work.</small>`,false)

  function choices(title,body,back=true) {
    modal(title,'guide',`<section class="publish stack">${back?`<div class="between cluster"><button type="button" class="link" data-guide="home">${I('ArrowLeft',16)} All options</button><small>${esc(p?.name||'Projects')}</small></div>`:''}${body}</section>`)
    const panel=dialog.querySelector('.publish')
    panel.addEventListener('click',async e=>{
      const target=e.target.closest('button')
      if (!target) return
      if (target.dataset.go) {
        // Hand control to the normal document handler, including all rechecks.
        return
      }
      const k=target.dataset.guide
      if (!k) return
      if (k==='home') return home()
      if(k==='onboard'){dialog.close();target.dataset.go='onboard';target.dataset.val='start';return}
      if(k==='tools'){
        target.disabled=true
        const box=panel.querySelector('[data-tools]')
        try{
          const tools=await tool(s.nonce,{op:'tools'},'/github')
          box.textContent=!tools.mac?'Use an approved Mac to build Demo. This package needs Bash and Mac safeguards.':tools.missing.length?'Install or update '+tools.missing.join(', ')+'. Then reopen FD and check again.':'Mac tools found. GitHub and server access still need separate checks.'
        }catch(e){box.textContent=e.message}
        finally{target.disabled=false}
        return
      }
      if (k==='grant'){
        const box=panel.querySelector('[data-grant]')
        target.disabled=true
        box.textContent='Checking this account with GitHub…'
        try{
          const info=await tool(s.nonce,{op:'grantInfo',account:g.account,id:g.id,name:g.name,branch:g.branch,policy:true},'/github')
          box.textContent='GitHub reports '+info.grant+' for @'+info.login+'. In FD, '+(info.localWrite?'sharing is enabled.':'read-only is on.')+
            (info.personalPrivate?' This is a private personal repository. All collaborators get write access.':'')+' Server access is separate. '+(info.policy||'')
        }catch(e){box.textContent=e.message}
        finally{target.disabled=false}
        return
      }
      if(k==='createRepo')return choices('Create a GitHub repository',
        step('1. Sign in to GitHub','A repository keeps your files and change history online. You can <a href="https://github.com/signup" target="_blank" rel="noreferrer">create a free account ↗</a> or sign in on GitHub.')+
        step('2. Choose a name and privacy','<a href="https://github.com/new" target="_blank" rel="noreferrer">Create a repository on GitHub ↗</a>. Choose Private to limit who can see your work. Add a README so there is a first version to open. Private personal repositories give collaborators write access.')+
        step('3. Come back here','Connect the same account, select the new repository and open it. If connected, choose Add repository. FD makes a separate project. This step never uploads local files.',choose('github','Connect GitHub','Select the repository you just made.','GitBranch')))
      if(k==='setup')return serverGuide({p,choices,esc,tool:body=>tool(s.nonce,body,'/setup')})
      if(k==='pin'){
        const box=choices('Check the game server',`<b>game.invalid · fd-demo · port 2222</b>
          <p>First request publishing access in People &amp; access. After you create a key on this Mac, ask the server owner for the public server key. Compare the fingerprint by phone before you save it.</p>
          <label>Server public key<input autocomplete="off" placeholder="ssh-ed25519 …" maxlength="80" data-pin></label>
          <button class="secondary" data-see>Show fingerprint</button><div data-proof role="status" class="break"></div>`)
        const field=box.querySelector('[data-pin]'),proof=box.querySelector('[data-proof]')
        field.oninput=()=>proof.replaceChildren()
        box.querySelector('[data-see]').onclick=async()=>{
          const pin=field.value.trim()
          try{
            const info=await tool(s.nonce,{op:'previewPin',project:p.id,pin})
            if(field.value.trim()!==pin)return
            proof.innerHTML=`Server · ${esc(info.server)}<br>Device · ${esc(info.device)}<p>Saving only tells this Mac which server to trust. The administrator must still enroll this device.</p><button class="primary">I verified both · Save</button>`
            proof.querySelector('button').onclick=async()=>{
              try{
                await tool(s.nonce,{op:'savePin',project:p.id,pin,...info,approved:true})
                site()
              }catch(e){proof.textContent=e.message}
            }
          }catch(e){proof.textContent=e.message}
        }
        return
      }
      if (k==='site') return site()
      if (k==='desktop') return desktop()
      if (k==='git') return git()
      if (k==='test') return connection(panel)
      if (k==='access') return accessGuide({p,choices,esc,advanced,game,tool:body=>tool(s.nonce,body,'/access')})
      if (['new','takeover','github'].includes(k)) {
        target.dataset.go=k
      }
    })
    panel.addEventListener('change',e=>{
      if (e.target.id==='pub-os') { desktop(e.target.value); dialog.querySelector('#pub-os').focus() }
    })
    panel.addEventListener('keydown',e=>{if(e.key==='Enter' && e.target.matches('input')) e.preventDefault()})
    dialog.querySelector('form').addEventListener('submit',e=>{e.preventDefault();e.stopPropagation()})
    dialog.querySelector('.bar h2').setAttribute('tabindex','-1')
    dialog.querySelector('.bar h2').focus({preventScroll:true})
    return panel
  }
  const g=p?.github, r=g && s.github?.account.id===g.account &&
    s.github.repos.find(x=>x.id===g.id&&x.name===g.name)
  const game=g?.id===990000000000003 && g.name==='fd-example/demo-game' && g.branch==='main' && r?.private
  const pr=p?.checked && p.pullRequests?.find(x=>x.signature===p.checked)
  const checked=!!p?.checked && ['Complete','Released','Approval'].includes(p.status)
  const locked=r?.locked||g?.id===990000000000002
  const delivery=()=>next('githubDelivery','Open update steps','GitBranch',p.id)
  const review=()=>checked?'':p.status==='Ready'
    ?step('Review your instructions','Choose Work on project and describe the change. A reviewer and the project lead must both pass the result.',btn('work','Work on project','Pencil'))
    :step('Wait for the checks','Return to the project to see progress or fix the issue shown there. Both the reviewer and project lead must pass this version.',btn('close','Back to project'))
  function git() {
    const access=next('github','Manage GitHub','GitBranch')
    let body
    if(!g || !r) body=step(g?'Reconnect the original account':'Choose a repository',
      g?`Select ${esc(g.name)} in GitHub using the account that imported it. Your copy stays in FD.`:
      'GitHub projects start with an existing repository. Open it from GitHub and review the handoff. This creates a separate project. It won’t move or upload these files.',access)
    else {
      const ready=p.status==='Ready'
      body=step(esc(g.name),`Branch <b>${esc(g.branch)}</b> · ${g.imported.length} ${g.imported.length===1?'file':'files'} for agents · In FD · ${locked?'Protected':r.write?'Proposals allowed':'Read-only'}`)
      body+=step('Who can change the code?', 'Read-only in FD does not change GitHub permissions. Private personal repositories give collaborators write access. No GitHub invitation is needed to exchange access files.',
        '<button type="button" class="secondary" data-guide="grant">Check GitHub access</button><p data-grant role="status"></p>')
      if (ready && !p.deploy && !locked && p.fullCopy?.head!==g.head) body+=step('Need the whole project?',
        'Download a separate copy of every tracked file. Pick which extra code your team can read. Review HANDOFF.md on the project page.',btn('checkoutRepo','Get full project','Download','secondary',p.id))
      if (locked) body+=step('Protected project','You can read this copy. Publishing from here is unavailable.')
      else if(p.pendingGithub?.direct)body+=step('Update unconfirmed','Check whether the shared branch received the change.',next('pullRequest','Check GitHub','GitBranch',p.id))
      else if (p.pendingGithub) body+=step('Check GitHub first','A previous send could not be confirmed. Check the branch and pull requests before trying again.')
      else if (!r.write) body+=step('Allow proposals when you’re ready',
        'If GitHub already allows you to write, choose Access next to this repository to enable proposals in FD. This never merges changes.',access)
      else if(pr?.direct)body+=step('On GitHub','You updated the shared branch. The website uses a separate approval.',delivery())
      else if (pr) body+=step('Proposal #'+esc(pr.number),
        `<a target="_blank" rel="noopener noreferrer" href="https://github.com/${esc(g.name)}/pull/${esc(pr.number)}">Review on GitHub ↗</a>. Ask the owner to review and merge it. GitHub rules decide who can merge. Publishing a release is separate.`,
        r.private && !p.deploy&&!p.auditOnly?delivery():'')
      else body+=review()+(checked?step('Check exactly what you’ll send',
        'Choose a proposal for the owner or, if authorized, a direct update. Both need your confirmation. GitHub may run tasks automatically.',next('pullRequest','Prepare pull request','GitBranch',p.id)):'')
      if(r.write && r.private && !locked && !p.deploy && !pr && !p.pendingGithub && (ready||p.delivery?.state==='waiting'))
        body+=advanced('<p>Allow a single draft after both checks pass, or cancel that permission before the team sends it. GitHub automation may run.</p>'+delivery())
    }
    choices('Share on GitHub',body)
  }
  function desktop(os='mac') {
    const supported=p.canMakeMac && os==='mac'
    const panel=choices('Make a desktop app',`<label>Computer
      <select id="pub-os">${[['mac','Mac'],['windows','Windows'],['linux','Linux']].map(([k,v])=>'<option value="'+k+'" '+(k===os?'selected':'')+'>'+v+'</option>').join('')}</select></label>`+
      (os!=='mac'?step(os==='windows'?'Windows installer unavailable':'Linux installer unavailable',
      'FD cannot build this installer yet. You can save the project files and use a separate build service. A ZIP of files is not an installer.',
      Object.keys(p.files).length?btn('download','Download project files','Download'):''):
      !supported?step('Open this project on a Mac','Use an editable project in the Mac app to make a disk image. Verification-only projects can’t make installers.'):
      step('Mac disk image (.dmg)','For an app that works offline from a single web page. The installer is saved in Downloads.')+
      (!p.macPage?step('Prepare a self-contained app','Ask Atlas to put the app, pictures and scripts inside one offline index.html, then run review again. Apps that need a server can use Website or game instead.'):
        !checked?review():p.deploy && p.status!=='Released'?step('Finish the release decision','Check Delivery on the project page first. Only approve it if you want the listed action.'):
        step('Choose who will use it','Choose Just me for a local copy or Other people for a signed copy. You’ll confirm before sending an installer to Apple.',next('macTest','Choose installer','Download',p.deletionRevision)))+
      advanced('<p>Apple’s Command Line Tools are required. Sharing requires a Developer ID Application certificate and a notarization sign-in on this Mac. Build for the same kind of Mac and test the disk image before sharing. Updates install by hand.</p>')))
    return panel
  }

  function site(){
    if (!game || p.auditOnly) {
      const connected=p.deploy && p.deployHook
      return choices('Website or game',
        step(connected?'Your project has a delivery service':'A server needs to be connected',
          connected?'After review, check the destination with the person who set it up. Approve deployment on the project page only when you are ready to go live.':
          'Direct server updates are available only for the enrolled Demo game. For another site, ask your administrator to connect a delivery service for this project. Turning on release preparation by itself only saves a ZIP.')+
        (connected?review():step('What to give your administrator',
          'Share the site address, the folder or service to update, where to check that it works and which version to restore if it fails. Use a dedicated account with access only to this project. Keep passwords and keys out of FD.'))+
        (!p.auditOnly&&g?.id!==990000000000003?choose('setup','Set up a server','Verify the address, request access and test this Mac.','Server'):'')+
        btn('close','Back to project'))
    }
    const panel=choices('Website or game',step('game.invalid · Live game','Only the Demo service can be updated here. A connection test checks access and service status without uploading anything.')+
      '<div><button type="button" class="link" data-guide="tools">Check my Mac</button><p data-tools role="status"></p></div>'+
      '<div class="pub-server"  role="status">Looking for the saved connection on this computer…</div>'+
      choose('pin','First time on this Mac?','Save the public server key after you verify it with the owner.','ShieldCheck')+
      choose('access','Who can publish?','Request access for this computer or review a device for the owner.','ShieldCheck')+
      (p.serverUpdate?.state==='Unconfirmed'?step('Check the last update first','The last restart was not confirmed. Ask your administrator to check the running version and backup before trying again.'):
       p.deploy?step('Use one delivery method','This project has a separate release step. Turn it off in Brief & team before using the game updater.'):
       !r.write||!pr?step('Send a reviewed change first','Choose Review changes in your project after the team finishes. We’ll check your GitHub access first. Server access is separate.',choose('git','GitHub','Review the next step for this project.','GitBranch')):
       step('Build and check the game','Test the complete game on this Mac and check multiplayer before merging. FD checks that the merged version matches. You’ll review the live restart separately. An enrolled deployment key can update this game without another owner signature.', '<div data-release></div>'))+
      advanced('<p>Each Mac needs its own approved device key. Use the verified server details above or an administrator-configured fd-demo connection. The server fingerprint must be verified independently. FD cannot use keys that require an unlock prompt or SSH agent. Ask the administrator for a dedicated device setup. Never share a private key.</p><p>Restarting ends active sessions. The receiver backs up player data and checks the game and health pages locally and publicly. If checks fail it tries to restore the previous code. Restoring data is a separate manual decision.</p>'))
    connection(panel,false)
  }
  async function connection(panel,test=true) {
    const box=panel.querySelector('.pub-server')
    if(box.getAttribute('aria-busy')==='true')return
    const release=panel.querySelector('[data-release]')
    if(release)release.replaceChildren()
    const profile=box.dataset.host?{host:box.dataset.host,port:2222,user:'fd-demo',server:box.dataset.server,device:box.dataset.device}:null
    box.setAttribute('aria-busy','true')
    box.textContent=test&&profile?'Checking the server identity and game service…':'Checking this computer…'
    try{
      const result=await tool(s.nonce,test&&profile?{op:'serverCheck',project:p.id,approved:true,profile}:{op:'serverProfile',project:p.id})
      if(test&&profile)tested(p,result.ready?'Game verified':'Check failed')
      if (!panel.isConnected || !dialog.open) return
      if(result.issue) throw Error(result.issue)
      box.dataset.host=result.host
      if(result.server){box.dataset.server=result.server;box.dataset.device=result.device}
      box.innerHTML=`<b>${result.ready?'Connection verified':'Saved connection'}</b>
        <dl><dt>SSH host</dt><dd>${esc(result.host)}</dd><dt>Port</dt><dd>${esc(result.port)}</dd><dt>Deployment account</dt><dd>${esc(result.user)}</dd></dl>
        ${result.server?'<small class="break">Server · '+esc(result.server)+'<br>This Mac · '+esc(result.device)+'</small>':''}
        <small>${result.ready?'Server confirmed this device at '+esc(new Date().toLocaleTimeString())+'. No files were sent. Check again after any access change.':'Only test an address you recognize. A missing or changed server key stops the connection.'}</small>
        <button type="button" class="secondary" data-guide="test">${result.ready?'Test again':'Test connection'}</button>`
      if(release) release.innerHTML=result.ready?delivery():'<small>Test the connection to continue here.</small>'
    }catch(err){
      tested(p,'Check needed')
      box.innerHTML='<p class="notice">'+esc(err.message)+'</p><button type="button" data-guide="test" class="secondary">Try again</button>'
      delete box.dataset.host
    }finally{box.removeAttribute('aria-busy')}
  }
  if(start==='people')return accessGuide({p,choices,esc,advanced,game,tool:body=>tool(s.nonce,body,'/access')})
  if(start==='website')return site()
  if(start==='reviewAccess')return git()
  home()
}

async function tool(nonce,body,path='/publish') {
  try {
    const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-fd':nonce},
      body:JSON.stringify(body),signal:AbortSignal.timeout(30000)})
    const data=await r.json()
    if(r.ok && !data.error)return data
    if(data.error) return Promise.reject(Error(data.error))
  } catch {}
  throw Error('Could not reach Flight Director. Reopen this window and try again.')
}

export function signInScreen(button) {
  return `<h2>Choose your GitHub account</h2>
    <p>Already signed in on the GitHub website? Connect this app separately. For a private project, accept the owner’s invitation with the same account first.</p>
    <div class="tk-facts stack"><strong>First time on this computer?</strong>
    <p>1. Choose Sign in with GitHub below. 2. Copy the code into GitHub in your browser and approve the connection. 3. Return here and choose your project. This signs you in to GitHub CLI on this computer using HTTPS. FD won’t set up a Git password helper. Never share the code in chat.</p>
    <div>${button('webLogin','Sign in with GitHub','GitBranch','primary')}</div>
    <div id="device-step" role="status"></div>
    <p>Already connected through GitHub CLI? Use that login to choose a project.</p>
    <div>${button('connect','Use signed-in account','Cable')}</div>
    <p>New to GitHub? <a href="https://github.com/signup" target="_blank" rel="noopener noreferrer">Create an account</a>. Each project starts read-only in FD. Your GitHub role stays the same.</p>
    <p>Can’t finish signing up? Choose Finish setup later. You can keep working locally. If GitHub can’t verify your email domain, check the address or contact GitHub Support.</p>
    <details><summary>Setup and permissions</summary><p>The Mac installer includes the sign-in tool. If it’s missing, install <a href="https://cli.github.com/" target="_blank" rel="noopener noreferrer">GitHub CLI</a> first, then reopen FD. Web sign-in selects HTTPS for all GitHub.com accounts in GitHub CLI on this computer. Check the permissions GitHub requests. Your login may cover more repositories than you select in FD. GitHub CLI can save credentials in a file if secure storage is unavailable.</p></details></div>`
}

export async function webLogin(nonce,area,signal) {
  const actions=area.closest('dialog').querySelectorAll('[data-gh=webLogin],[data-gh=connect]')
  for(const button of actions)button.disabled=true
  let id, cancelled=false
  const stop=async()=>{
    cancelled=true
    if(id){
      const current=id
      id=null
      await tool(nonce,{op:'loginCancel',id:current}).catch(()=>{})
    }
  }
  area.innerHTML='<p>Getting a code from GitHub. This can take up to 20 seconds.</p><button type="button">Cancel sign-in</button>'
  const cancel=area.querySelector('button')
  let stopping
  cancel.addEventListener('click',()=>{cancel.disabled=true;stopping=stop();area.textContent='Stopping sign-in…'},{once:true})
  cancel.focus()
  area.scrollIntoView({block:'nearest'})
  try{
    id=(await tool(nonce,{op:'loginStart',approved:true})).id
    signal.addEventListener('abort',stop,{once:true})
    let shown=false
    while(!cancelled && !signal.aborted && area.isConnected){
      const status=await tool(nonce,{op:'loginStatus',id})
      if(cancelled || signal.aborted || !area.isConnected) break
      if(status.done){
        id=null
        area.textContent='Signed in. Choose Use signed-in account to select your repository.'
        return
      }
      if(status.code && !shown){
        shown=true
        area.innerHTML='<p>Enter this code only at <a href="https://github.com/login/device" target="_blank" rel="noopener noreferrer">github.com/login/device ↗</a></p><code></code><p>Check the account and permissions. Approve on GitHub, then return here within five minutes.</p>'
        area.querySelector('code').textContent=status.code
        area.append(cancel)
        area.querySelector('a').focus()
        area.scrollIntoView({block:'nearest'})
      }
      await new Promise(r=>setTimeout(r,1200))
    }
  }catch(err){
    area.replaceChildren()
    if(!cancelled)throw err
  }finally{
    signal.removeEventListener('abort',stop)
    const byUser=cancelled
    await (stopping && !id ? stopping : stop())
    for(const button of actions)button.disabled=false
    if(signal.aborted)area.replaceChildren()
    else if(byUser)area.textContent='Sign-in canceled. Choose Sign in with GitHub to try again.'
  }
}

export function showDelivery(project,{button,draw,esc,close,hint,prLink}) {
  const g = project.github
  const pr = project.pullRequests?.find(r => r.signature===project.checked)
  const game = g.id===990000000000003 && g.name==='fd-example/demo-game' && g.branch==='main'
  const build = project.gameBuild?.signature===project.checked ? project.gameBuild : null
  const sent = project.serverUpdate
  const waiting = project.delivery?.state==='waiting'
  draw('GitHub and server updates',
    `<div class="tk-facts stack tight"><strong class="break">${esc(g.name)} · ${esc(g.branch)}</strong>
    <small>Starting version ${esc(g.head.slice(0,10))} · ${g.imported.length} selected files</small>
    ${pr ? prLink(pr,g.name,esc) : ''}
    ${sent ? '<p>Last server attempt · '+esc(sent.alias)+' · '+esc(sent.tip.slice(0,10))+' · '+esc(sent.state)+'</p>' : ''}</div>
    ${waiting ? hint('After both checks pass, FD will send one private draft. You can keep the work here instead.')+button('cancelDraft','Keep changes in FD') : ''}
    ${['local','held'].includes(project.delivery?.state)&&project.delivery.reason?hint(project.delivery.reason):''}
    ${project.status==='Ready' && !project.shelved && !project.deploy && g.id!==990000000000002 ?
      '<h3>Send the next change for review</h3><p class="break">'+esc(project.brief)+'</p><p>Start this task and send one draft to this private repository after the reviewer and lead pass it. Only existing code files you selected can go automatically. New files and other changes wait for you. GitHub automation may run.</p><p>FD will leave merging and server updates to you. To check every change before sharing, close this window and use Start instead.</p>'+
      '<label class="row"><input id="gh-check" type="checkbox">I approve sending one draft for this task.</label>'+
      button('runDraft','Start and send one draft','GitBranch','primary','','disabled') : ''}
    ${!pr && !waiting ? '<p>Check the task in Brief &amp; team. After review you can also choose Prepare pull request to see the changes and send them yourself.</p>':''}
    ${game ? '<h3>Test the complete game</h3><p>FD builds a fresh copy from GitHub with the artwork, server and tests. The team only sees the files you chose. On a Mac, install Git, GitHub CLI, Node 24 and npm.</p>' +
      (pr && !project.deploy && !project.auditOnly ?
        '<p>This runs the trusted game tests and packaging script on this Mac. It downloads locked dependencies. Confirm you trust the code in this revision before running it.</p>'+
        button('buildGame',pr.direct?'Test and package shared version':'Test and build PR #'+pr.number,'Play')+
        (build ? '<div class="tk-facts stack tight"><strong class="green">'+build.passed+' tests passed</strong><small>'+esc(build.commit.slice(0,10))+' · '+Math.ceil(build.size/1000000)+' MB · '+esc(new Date(build.time).toLocaleString())+'</small><p>Try the game locally. If you sent a proposal, it must be merged unchanged before publishing. Rebuild after one hour or if FD restarts.</p></div>'+
        '<label>Deployment profile<input id="gh-host" value="fd-demo" readonly></label><small>Use Publish → Website or game to test this computer’s access. The live server uses port 2222.</small>'+
        button('planGame','Review server update','ArrowRight'):'') :
        '<small>Send a reviewed change to GitHub first. Leave the separate deployment hook off.</small>')+
      '<details class="tk-block"><summary>One-time server setup</summary><p>For the existing Demo Ubuntu server only. Ask the server administrator to install the receiver as a root-owned program at /usr/local/sbin/fd-demo, allow this command through sudo for the deploy account and verify the SSH host key on this Mac. Never paste a key into FD.</p>'+button('gameHelper','View server receiver')+'</details>' : ''}
    ${pr && !project.deploy && !project.auditOnly ?
      '<h3>Ready for another task?</h3><p>Use the shared files for your next task in this same project. FD checks that nothing else changed. This clears the current approval and keeps your history. Finish any server update first.</p>'+button('advance','Continue from GitHub') : ''}`,
    close)
}

const appleHelp='<p>No Apple window? Check behind Flight Director. Open the Apple menu → System Settings → General → Software Update. Look for Command Line Tools for Xcode.</p>'+
  '<p>If they aren’t listed, ask the Mac owner to get the matching Command Line Tools from <a href="https://developer.apple.com/download/all/?q=Command%20Line%20Tools" target="_blank" rel="noopener noreferrer">Apple Downloads ↗</a>. Apple may ask you to sign in. You don’t need the full Xcode app.</p>'
const repairGit='<p>Git didn’t start. If this Mac already has Xcode, open it and review any license request with the Mac owner.</p>'+appleHelp
const appleWait='<p>FD asked Apple to open the installer. We still need to check that Git is ready. If a window appears, choose Install, review the license and agree only if you accept it.</p>'+appleHelp+
  '<p>When installation finishes, choose Check again. If you canceled, Check again will also let you retry.</p>'
export function macHelp(tools,button,target){
  if(!tools?.mac)return ''
  const missing=tools.missing
  if(missing.includes('Git')&&tools.apple)return '<p>To copy the whole project, this Mac needs Git. Apple includes it in a free download called Command Line Tools. Choose Install in Apple’s window, read the license and agree only if you accept it, wait for it to finish, then check again here. Your Mac may ask for an administrator. You can cancel in Apple’s window.</p>'+button('gitInstall','Install Git with Apple','Download','primary',target)
  if(missing.includes('Git'))return repairGit
  if(missing.some(m=>m==='Node 24'||m==='npm'))return '<p>FD can set up this Mac for local practice. It will download and check two tools, Node 24 and npm, for your account. Allow 250 MB of free space. Other apps stay as they are.</p>'+button('gameInstall','Install game tools','Download','primary',target)
  return ''
}
export async function gamePreview(op,p,{api,draw,button,close,esc,auto}){
  if(op==='play'){
    const r=await api(op,{project:p.id,revision:p.deletionRevision,approved:true})
    if(!/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+$/.test(r.url))throw Error('Reopen the preview.')
    return draw('Your game is ready',`<b>${r.passed} tests passed · on this Mac only</b>
      <p>Try a run in each sport. Accounts, online payments and multiplayer are unavailable. Choose solo play. Your temporary practice scores stay on this Mac and disappear when the preview closes. This link expires in 15 minutes or when another preview opens.</p>
      <a class="primary" target="_blank" rel="noopener noreferrer" href="${esc(r.url)}">Play Demo ↗</a>
      <small class="break">${r.local?'Starting revision plus your selected files':'Reviewed revision'} · ${esc(r.commit)}<br>Test package · ${esc(r.sha256)}</small>
      <p>Nothing was shared. A live update needs a fresh build of the version on GitHub.</p>`,close)
  }
  const tools=op==='tools'?await api('tools'):null
  const help=auto&&macHelp(tools,button,'play')
  const blocked=auto&&!tools||tools&&(!tools.mac||tools.missing.length)
  const sent=p.checked&&p.pullRequests?.some(r=>r.signature===p.checked)
  draw('Play on this Mac',`<b>Local practice only</b>
    <p>${sent?'FD will check the reviewed version on GitHub before running it.':'FD starts with GitHub version '+esc(p.github.head.slice(0,10))+' and includes your selected local files. These can include changes the team has not reviewed.'} FD will run the game’s tests and build script in a temporary folder. No game files are sent to the live site. Continue only if you trust this code.</p>
    ${help||(tools?(!tools.mac?'<p>This build needs Bash and Mac safeguards. Use a trusted Mac with its own account and permission. Windows and Linux builds are unavailable here.</p>':tools.missing.length?'<p>Missing or incompatible · '+esc(tools.missing.join(', '))+'. Install the missing tools, reopen FD and check again.</p>':'<p>All required tools found.</p>'):'')}
    <details><summary>What do I need?</summary><p>Install <a href="https://git-scm.com/downloads/mac" rel="noreferrer" target="_blank">Git</a>, <a href="https://cli.github.com/" rel="noreferrer" target="_blank">GitHub CLI</a> and <a href="https://nodejs.org/en/download" rel="noreferrer" target="_blank">Node 24 with npm</a>. macOS includes Bash and OpenSSH. Ask the Mac owner if a system tool is missing.</p></details>`,
    close+button('tools','Check my Mac')+(blocked?'':button('play','Run tests and build preview','Play','primary')))
}


// Importing a project does not start a job or enable publishing.
export function joinIntro(remote,esc){
  return `<div class="tk-facts"><h2 class="break">${esc(remote.name)}</h2>
    <p>${remote.selectedOnly?'Import a summary and selected files only.':'Bring a copy to this computer.'} We’ll suggest files for your team and prepare a summary you can change. Your original stays on GitHub.</p>
    <small>Only add notes if the team needs extra background.</small></div>`
}
export async function recommend(r,choice,api){
  const list=r.info.available.filter(f=>/^(src|tests?)\//.test(f.name))
  if(!list.length||list.length>500||list.reduce((n,f)=>n+f.size,0)>3800000){
    r.info.suggestion='Choose files below if your team needs more than the summary.'
    return
  }
  const selected=list.map(f=>f.name)
  try{
    const {blocked}=await api('screen',{...choice,selected,ticket:r.ticket})
    if(!Array.isArray(blocked))throw Error()
    choice.selected=selected.filter(path=>!blocked.includes(path))
    r.info.suggestion='We selected code and tests. You can change the list below.'+
      (blocked.length?' Left out '+blocked.length+ (blocked.length===1?' file for privacy.':' files for privacy.'):'')
  }catch{
    r.info.suggestion='Couldn’t check suggested files. None selected. Choose files below or go back and try again.'
  }
}
export function joinAdvanced(info,remote,linked,full,esc,details){
  const git=info.git
  return (remote?.selectedOnly?'<p>Importing the summary and selected files only. For a full copy later, open GitHub &amp; server settings and choose Get full project.</p>':remote&&!linked&&remote.id!==990000000000002&&!remote.locked?
    `<div class="tk-facts"><label class="row"><input id="tk-full" type="checkbox" ${full?'checked':''}>Keep a full copy on this computer</label>
    <small>${info.count} files, including artwork. Allow up to 512 MB plus history. This separate folder stays until you remove it. Your team gets only the summary and files you choose.</small></div>`:'')+
    (info.suggestion?'<p>'+esc(info.suggestion)+'</p>':'')+
    details('Advanced · Project details',`<p class="break">${esc(info.root)}</p><p>${esc(git?.branch||'Local')} · ${esc(git?.head||'No saved revision')}</p>
      <small>${info.count} files · ${info.available.length} eligible · ${info.changeCount} changes · ${info.tests} test paths · ${info.skipped} excluded from suggestions · ${esc(info.stack.join(' · ')||'Tools unknown')}</small>`)
}
export async function joinCopy(done,api,head,q){
  try{
    q('#tk-progress').textContent='Saved. Downloading and checking the complete project…'
    const res=await fetch('/state',{headers:{'x-fd':'local'},cache:'no-store'})
    const p=(await res.json()).projects.find(x=>x.id===done.project)
    if(!p?.deletionRevision||p.github?.head!==head||p.fullCopy)throw Error()
    const result=await api('checkout',{project:p.id,approved:true,revision:p.deletionRevision},'/github')
    done.message=result.count+' files checked on this computer. No work started.'
  }catch(e){
    if(e.message.includes('Install Git with Apple')){
      done.message='Project saved. Go to GitHub & server settings and choose Get full project, then Install Git with Apple and Check again.'
      return
    }
    done.message='Project saved. Full download unconfirmed. Check GitHub & server settings before trying Get full project again.'
  }
}

export async function checkImport({auto,api,draw,button,close},chosen,account,branch,skip){
  let partial=false
  if(auto){
    const tools=await api('tools'),game=chosen.id===990000000000003
    partial=tools.missing.includes('Git')
    const help=partial||game?macHelp({...tools,missing:game?tools.missing:['Git']},button,'join'):''
    if(help&&!skip)
      return draw(game?'Get ready for Demo':'Get ready to import',help+
        (partial?'<p>You can save a summary and selected files now. '+(game?'The game won’t be playable yet. ':'')+'Later, open the same project and choose Get full project.</p>':'')+
        '<small>Nothing changes on GitHub.</small>',close+button('checkSetup','Check again','RefreshCw','secondary','join')+
        button('openProject',partial?'Import selected files only':'Import without playing','','link','join'))
  }
  const repo={...chosen,account}
  const {names}=await api('branches',repo)
  return branch(chosen,names,await api('grantInfo',repo),partial)
}

export async function checkCopy({auto,api,draw,button,close,esc},project){
    if(auto){
      const info=await api('tools')
      if(info.missing.includes('Git')&&!info.apple)return draw('Check Git on this Mac',repairGit,close+button('checkGit','Check again'))
      if(info.missing.includes('Git')&&info.apple)
        return draw('Install Git to download all files','<p>Apple provides Git in its free Command Line Tools. Choose Install in Apple’s window. Read the license and agree only if you accept it. When it finishes, check again here. Nothing will be downloaded from GitHub until you ask.</p>',close+button('gitInstall','Install Git with Apple','Download','primary','copy')+button('checkGit','Check again'))
    }

    draw('Get full project','<h3 class="break">'+esc(project.github.name)+'</h3><p>Download every tracked file at '+esc(project.github.head.slice(0,10))+' into a new folder in your home directory. Allow up to 512 MB plus Git storage. This separate copy stays on disk until you remove it.</p><p>Nothing runs. Choose which additional code the team may use on the next screen. Existing work stays in FD.</p>',close+button('checkout','Download and check files','Download','primary'))
  }

export const macActions=['checkGit','gitInstall','gameInstall','checkSetup','openProject']
export async function setupMac(tools,project,el,inspect){
  const {gh:op,id}=el.dataset
  if(op==='gitInstall'||op==='gameInstall'){
    const apple=op==='gitInstall'
    let guide=appleWait
    try{
      await tools.api('desktopSetup',{action:'desktopSetup',tool:apple?'Git':'Game',step:apple?'apple':'install',approved:true})
    }catch(e){
      if(!apple||!e.message.startsWith('Check for an Apple installation window'))throw e
      guide='<p>FD couldn’t confirm that the installer opened. Review Apple’s license if prompted.</p>'+appleHelp+'<p>Choose Check again after installation.</p>'
    }
    if(apple){
      const {draw,close,button}=tools
      return draw('Finish installing Git on this Mac',guide,
        close+button(id==='copy'?'checkGit':'checkSetup','Check again','RefreshCw','primary',id))
    }
  }
  if(op==='checkGit'||id==='copy')return checkCopy(tools,project)
  if(id==='join')return inspect(op==='openProject')
  return gamePreview('tools',project,tools)
}
