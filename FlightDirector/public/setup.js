import {teamPanel} from './staffing.js'
import {tested} from './project.js'
export async function serverGuide({p,choices,tool,esc}){
  const panel=choices('Set up a server','<div class="stack" data-setup></div><div role="alert" class="red" data-issue></div>')
  const q=selector=>panel.querySelector(selector)
  const page=q('[data-setup]'),issue=q('[data-issue]')
  const call=body=>tool({...body,project:p.id})
  const button=(key,title,cls='primary')=>`<button class="${cls}" type="button" data-step="${key}">${title}</button>`
  const display=(label,body)=>{
    page.innerHTML=`<strong tabindex="-1">${label} · ${esc(p.name)}</strong>`+body
    page.firstChild.focus()
  }
  const summary=x=>`<div class="pub-step"><b>${esc(x.user)} @ ${esc(x.host)} · Port ${x.port}</b>
    <p>Server fingerprint</p><code>${esc(x.server)}</code></div>`
  const instructions=`<details class="pub-extra"><summary>What the server owner needs to do</summary>
    <p>Confirm the project, person and device by phone. Provide the address, port, dedicated user and public Ed25519 host key from the server console. Read the SHA256 fingerprint back separately.</p>
    <p>In your trusted admin console, limit this device’s public key to this project. Allow only the readiness check fd-publish-check. Disable shell access and forwarding. Return exactly FD_READY and exit successfully only when the service is healthy and this device is authorized to check it.</p>
    <p>For live delivery, arrange a separate reviewed service with a fixed destination, health check, backup and recovery plan. Tell the user about downtime. Revoke lost keys on the server and close active sessions. A replacement key needs fresh approval.</p></details>`
  let saved,preview
  const input=()=>display('1 of 3 · Where is it?',`<p>Ask the owner for these details. This checks one server only. It cannot install or publish your app.</p>
    <label>Server address<input id="host" autocomplete="off" placeholder="game.example.com" value="${esc(saved?.host||'')}"><small>Use the name or address without https:// or a page name.</small></label>
    <div class="setup-fields"><label>Port<input id="port" type="number" min="1" max="65535" value="${saved?.port||22}"><small>The server’s connection number</small></label>
    <label>Deployment user<input id="user" autocomplete="off" placeholder="site-check" value="${esc(saved?.user||'')}"><small>A limited server account</small></label></div>
    <label>Server’s public key<textarea rows="2" id="pin" spellcheck="false" placeholder="ssh-ed25519 …">${esc(saved?.pin||'')}</textarea><small>Public host key only. Never enter a password or private key.</small></label>
    ${instructions}${button('preview','Check details on this Mac')}`)
  const review=()=>display('2 of 3 · Verify the server',summary(preview)+`
    <p>Call the owner using a number you already trust. Compare the whole fingerprint. If it differs, stop.</p>
    <label class="row"><input type="checkbox" id="trusted">I verified this address and fingerprint with the owner.</label>
    <p>${preview.key?'This Mac has a dedicated key for this destination. Check its fingerprint with the owner.<code>'+esc(preview.device)+'</code>':'Mac OpenSSH will create a dedicated key for this project and server. The private part stays in your Mac account with file permissions and no passphrase. Only use a trusted personal account.'}</p>
    ${saved?'<p>This replaces the saved connection for this project. The previous server keeps its permissions until the owner revokes them.</p>':''}
    <div class="cluster">${button(preview.key?'reuse':'create',preview.key?'Use this key':'Create device key')}${button('edit','Back','secondary')}</div>`)
  const finish=()=>display('3 of 3 · Check access',summary(saved)+`
    <div class="pub-step"><b>Ask the owner to enroll this Mac</b><p>Share only the following public key and device fingerprint with the owner through a trusted channel. Tell them which project, person and computer this is for.</p>
    <code>${esc(saved.key)}</code><code>${esc(saved.device)}</code>${button('copy','Copy public details','secondary')}<small role="status" id="copied"></small></div>
    ${instructions}
    <p role="status" id="verified">Waiting for the owner or a new test. A saved key or approval alone gives no server access.</p>
    <small>After enrollment, check this address and service. No files are sent. Live publishing needs a separate delivery service.</small>
    <div class="cluster">${button('test','Test connection')}${button('edit','Change server','secondary')}</div>`)
  let busy=false
  const perform=async key=>{
    if(busy)return
    busy=true
    issue.textContent=''
    try{
      if(key==='edit')return input()
      if(key==='copy'){
        await navigator.clipboard.writeText([p.name,saved.user+' @ '+saved.host+' port '+saved.port,saved.key,saved.device].join('\n'))
        q('#copied').textContent='Public details copied. Send them privately to the owner.'
        return
      }
      if(key==='preview'){
        const pin=q('#pin').value.trim()
        if(!/^ssh-ed25519 [a-zA-Z0-9+/]{68}$/.test(pin))throw Error('Paste only the public key starting with ssh-ed25519, without a comment.')
        preview=await call({op:key,host:q('#host').value.trim(),port:Number(q('#port').value),user:q('#user').value.trim(),pin})
        return review()
      }
      if(key==='test'){
        const status=q('#verified')
        status.textContent='Checking the saved server and device…'
        tested(p,'Not verified')
        try{
          const result=await call({op:key,approved:true,server:saved.server,device:saved.device,host:saved.host,port:saved.port,user:saved.user})
          if(!result.ready)throw Error('The server did not confirm access.')
          tested(p,'Check passed')
          status.textContent='Connection verified for this check only. This does not authorize a live update.'
        }catch(err){status.textContent='Not verified. Confirm setup and try again.';throw err}
        return
      }
      if(key!=='load'&&!q('#trusted').checked)throw Error('Verify the server fingerprint first.')
      const result=await call(key==='load'?{op:key}:{op:key,approved:true,server:preview.server,ticket:preview.ticket})
      saved=result.saved
      if(key!=='load')tested(p,'Needs test')
      saved?finish():input()
    }catch(err){issue.textContent=err.message;issue.scrollIntoView({block:'nearest'})}
    finally{busy=false}
  }
  panel.addEventListener('click',e=>{
    const key=e.target.closest('[data-step]')?.dataset.step
    if(key)perform(key)
  })
  await perform('load')
}

// Setup never changes routing. Only a response to the specific test started
// in this page counts. Model lists and usage readings are not sign-in proof.
const guides={
  Codex:['Codex CLI','codex','https://developers.openai.com/codex/cli/'],
  Claude:['Claude Code','claude','https://code.claude.com/docs/en/setup'],
  Antigravity:['Antigravity CLI','agy','https://antigravity.google/docs/cli/']
}
const tests=new Map()
// Don't offer a second test on a screen that predates the accepted request.
const sent=new WeakMap()
function testing(s,k){
  return tests.get(k)==='pending'||sent.get(s)?.has(k)||
    [...s.active,...s.queue].some(j=>j.kind==='probe'&&j.provider===k&&!j.attachment)
}
export async function probeProvider(provider,post,render,guided=false){
  if(tests.get(provider)==='pending')return
  tests.set(provider,'pending')
  render()
  try{
    const {id,before}=await post('probe',guided?{provider,guided:true}:{provider})
    if(!sent.has(before))sent.set(before,new Set())
    sent.get(before).add(provider)
    tests.set(provider,id)
    return id
  }catch{
    tests.set(provider,'failed')
    return 'failed'
  }finally{render()}
}
function noCloud(s){
  return !Object.keys(guides).some(k=>s.installed[k]&&s.settings.enabled[k]&&
    (s.quotas[k]?.state==='Available'||(s.settings.routing.allowUnknown&&
     s.quotas[k]?.state==='Unknown'&&!s.resources[k]?.missing&&!s.resources[k]?.blocked)))
}
export function providerHint(s,btn){
  return s.settings.routing.mode==='cloud'&&noCloud(s)
    ? `<div class="notice between cluster setup-note">Check your AI service and remaining plan before starting work.<div class="row cluster">${beginButton(btn)}${btn('tab','Open Providers','ArrowRight','link','Providers')}</div></div>`:''
}
export function providerSetup(s,{title,settings,card,btn,esc,stamp,pill,feed,resourcePanel}){
  for(const k of Object.keys(guides))if(!s.installed[k]){
    if(tests.get(k)!=='pending')tests.delete(k)
    if(flow&&choice===k)flow.probe=null
  }
  if(flow)return walkthrough(s,{title,btn,esc,stamp})
  const local=s.settings.routing.mode==='local', enabled=s.settings.enabled
  const lead=local?'You’ve chosen local models only. Cloud tests are off.':
    noCloud(s)?'No cloud service is available for automatic work right now. Choose one below to check what’s missing.':
    'Choose a service you already use. You only need one.'
  const tile=k=>{
    const [name,cmd,url]=guides[k]
    const found=!!s.installed[k], quota=s.quotas[k]?.state
    const paused=quota==='Reserved'||quota==='Cooling down'
    const unknown=quota!=='Available'&&!paused
    const id=tests.get(k)
    const busy=testing(s,k)
    const result=id&&s.usage.find(u=>u.job===id&&u.provider===k&&u.kind==='probe')
    const passed=result?.outcome==='Test passed', failed=id&&!busy&&!passed
    const focus=(html,part)=>html.replace(/^<(\w+)/,`<$1 data-setup-focus="${k}-${part}"`)
    const action=(key,label,icon,cls='secondary')=>focus(btn(key,label,icon,cls,k),key)
    const guide=focus(`<a href="${url}" target="_blank" rel="noopener noreferrer">Open ${name} setup ↗</a>`,'guide')
    const details=(label,body)=>`<details data-fold="provider-${k}"><summary>${label}</summary><div class="stack spaced">${body}</div></details>`
    const signin=`<p>Open Terminal (PowerShell on Windows). Type <code>${cmd}</code> and press Return. Follow the sign-in steps there. Already signed in? Keep that account. If you closed sign-in, run the command again.</p>`
    const test=action('probe',failed?'Try test again':'Test connection','Zap','primary')
    const cost='<small>Testing sends a short message and uses a little of this plan. It leaves preferences unchanged.</small>'
    const permission=local?'Cloud use is off.':enabled[k]?'Selected for project work in preferences.':'Off for project work. Sign-in and project access are separate.'
    let status,body
    if(s.macSetup&&!local&&!found&&!busy&&!paused){
      status='Needs setup'
      body='<p>Use Get started to install the tool and sign in.'+'</p>'+focus(btn('onboard','Set up '+k,'ArrowRight','secondary','start-'+k),'begin')
    }else if(!found){
      status='Tool missing'
      body=`<p>Install ${name} on this computer. You’ll need Terminal or PowerShell. Follow the official steps for your system.</p>${guide}${details('After installation',signin+'<p>Return here and check again. If the tool is still missing, quit and reopen Flight Director once your work is saved.</p>') }`
    }else if(local){
      status='Local only'
      body='<p>Tool found. To use a cloud service, first change your plan in Edit preferences.</p>'
    }else if(busy){
      status='Testing…'
      body='<p>Waiting for the service to reply. You can follow the test in Flight Paths.</p>'
    }else{
      status=paused?'On hold':failed?'Test incomplete':passed?'Test passed':'Tool found'
      const feedback=passed?`<p>Connected during your test on ${esc(stamp(result.time))}. Test again if you switch accounts.</p>`:
        failed?'<p>We couldn’t confirm a connection. Check your internet and sign-in, then try again. Check Flight Paths for any test still running.</p>':
        '<p>Sign in with your own account. If you’re already signed in, you can test it now.</p>'
      const how=(s.macSetup&&(unknown||k==='Claude'&&paused)?focus(btn('onboard','Set up '+k,'ArrowRight','secondary','start-'+k),'begin'):'')+details('How to sign in or try again',signin+guide)
      const reading=s.resources.Claude
      const tip=k==='Claude'&&(unknown||reading?.issue||s.quotas[k]?.guarded)?'<p>'+claudeHelp[claudeIssue(reading,s.quotas[k])][1]+'</p>':''
      if(paused)body=tip+(tip?how:'')+(passed?feedback:'')+`<p>${quota==='Reserved'?'Testing is paused to protect your '+esc(s.settings.routing.reserve)+'% reserve.':'The service asked us to wait.'} Check again after your limit resets.</p>${action('refresh','Refresh usage','RefreshCw')}`
      else if(k==='Claude'&&unknown&&reading?.blocked)
        body=tip+how+action('refresh','Refresh usage','RefreshCw')
      else if(unknown)body=(tip||feedback)+how+`<p>We can’t see how much of your plan is left. ${s.settings.routing.allowUnknown?'Your preferences allow work without a reading.':'Automatic work waits for a reading.'}</p>${action('refresh','Refresh usage','RefreshCw')}<details data-fold="test-${k}"><summary>Test without a usage reading</summary><div class="stack spaced"><p>We can’t confirm your reserve. Skip this test if you need to protect it.</p>${cost}${test}</div></details>`
      else body=feedback+how+cost+test
    }
    const route=enabled[k]?action('pauseProvider','Pause '+k+' in FD','Pause'):
      found&&!local&&!paused&&!unknown?action('resumeProvider','Reconnect '+k+' for work','Play'):''
    body+='<div>'+route+'</div><small>Pausing stops new assignments here. It does not sign you out of '+k+' or delete any memories.</small>'
    return `<section class="provider-step" data-provider="${k}">${card(k,`<div class="stack">${body}<small>${permission}</small></div>`,pill(status))}</section>`
  }
  return title('Providers','Connect the AI services your team can use.',beginButton(btn)+settings)+
    `<div class="stack"><div class="between cluster"><p>${lead}</p>${local?'':btn('checkLists','Check for tools again','RefreshCw')}</div>
    <div class="provider-grid">${Object.keys(guides).map(tile).join('')}</div>
    <small>Sign in only with the provider. Never enter a password or private key in chat. Checking for tools also refreshes model lists for selected services.</small>
    ${resourcePanel()}${card('Activity',feed(s.activity.filter(x=>['Ollama',...Object.keys(guides)].some(k=>x.title.startsWith(k))).slice(0,5)),'','')}</div>`
}

export function allowances(s,{btn,card,pill,esc,stamp,ago}){
  const r=s.settings.routing
  return (
    '<div class="between cluster"><h2>Subscription allowances</h2>' +
    btn('refresh', 'Refresh readings', 'RefreshCw') +
    '</div><div class="quotas">' +
    Object.entries(s.quotas)
      .map(([k, st]) => {
        const q = s.resources[k]
        const active = st.left != null && !st.guarded
        const note =
          st.state!=='Cooling down'&&k==='Claude'&&q?.issue?claudeHelp[claudeIssue(q)][1]+(st.state==='Reserved'?' A recent reading reached your reserve.':''):
          st.state === 'Cooling down'
            ? 'Limit reached. Waiting for a healthy reading after ' +
              stamp(st.until) +
              '.'
            : active
              ? q.source + ' · ' + ago(q.time)+(st.limitedByPrior?' · An earlier Claude limit still applies at '+st.left.toFixed(1)+'% left.':'')
              : k === 'Claude'
                ? st.state==='Reserved'?'A recent reading reached your reserve. Refresh both limits before continuing.':claudeHelp[claudeIssue(q)][1]
                : 'No reading yet. Check your sign-in in Providers.'
        return card(
          k,
          `<div class="stack"><p class="small">${esc(note)}</p>${active && st.weeklyOnly ? '<small>Codex reports a weekly allowance for this workspace. Any separate model limits appear below.</small>' : ''}${active && st.weekly == null ? '<div class="between"><small>Weekly</small><small>Not reported</small></div>' : ''}${active && st.fiveHour == null ? '<div class="between"><small>5 hours</small><small>' + (st.weeklyOnly ? 'Weekly only' : 'Not reported') + '</small></div>' : ''}${
            active
              ? q.windows
                  .concat(q.additional || [])
                  .map(
                    (w) =>
                      `<div><div class="between"><small>${esc((w.label ? w.label + ' · ' : '') + w.name)}</small><b class="${100 - w.used <= r.reserve ? 'yellow' : 'green'}">${+(100 - w.used).toFixed(1)}% left</b></div><div class="meter"><div style="width:${100 - w.used}%;background:var(--${100 - w.used <= r.reserve ? 'yellow' : 'green'})"></div></div>${w.reset ? '<small>Resets ' + stamp(w.reset) + '</small>' : w.resetLabel ? '<small>Resets ' + esc(w.resetLabel) + '</small>' : ''}</div>`,
                  )
                  .join('')
              : '<small>' +
                (r.allowUnknown && !q?.blocked && st.state === 'Unknown'
                  ? 'Unknown usage allowed'
                  : 'Automatic calls paused') +
                '</small>'
          }</div>`,
          pill(st.state),
        )
      })
      .join('') +
    '</div><p class="small">Atlas checks limits every five minutes. Automatic connections can switch providers when quota runs low. Normal routing resumes on the next step after recovery.</p>'
  )
}

// The wizard only stores a provider name in this tab. A resumed page scans
// again and must get a new reply before showing a successful connection.
function claudeIssue(reading,status){
  if(status?.missingMeter)return 'missingMeter'
  if(reading?.ok)return 'stale'
  return Object.hasOwn(claudeHelp,reading?.issue)?reading.issue:'pending'
}
const claudeHelp={
  missingMeter:['A Claude limit is still on hold','Claude left out a limit that recently reached your reserve. Check again before starting work.'],
  pending:['Waiting for Claude usage','No reading yet. Check your plan limits to continue.'],
  status:['Check Claude Code','FD couldn’t verify sign-in. Check that Claude Code is installed and review your sign-in.'],
  signin:['Sign in to Claude','Claude Code is signed out on this device. Open Providers, choose Claude and sign in through your browser.'],
  account:['Check the account type','Use Claude Code to switch to a subscription account, then recheck your limits. You can also change service.'],
  unreachable:['Claude Code found your sign-in','The plan check didn’t finish. Check your connection. If this continues, review your sign-in.'],
  report:['Claude didn’t confirm usage','Check your subscription and sign-in with Claude. You can use a different service in the meantime.'],
  partial:['One limit is missing','Claude returned only part of your usage. Try again later or change service.'],
  stale:['The last reading expired','Your usage information is out of date. Refresh your limits before continuing.'],
  format:['FD couldn’t read Claude’s limits','Claude Code found your sign-in, but FD couldn’t read the report. Check for a Claude Code update or choose another service.']
}
const setupKey='fd-setup-choice'
const vendors={
  Codex:['https://chatgpt.com/codex/install.sh','sh','codex login'],
  Claude:['https://claude.ai/install.sh','bash','claude auth login'],
  Antigravity:['https://antigravity.google/cli/install.sh','bash','agy login']
}
let flow,choice=''
export function leaveSetup(){
  flow?.request?.abort()
  flow=null
}
try{
  const saved=sessionStorage.getItem(setupKey)
  if(Object.hasOwn(vendors,saved))choice=saved
}catch{}
function remember(k){
  choice=k
  try{
    if(k)sessionStorage.setItem(setupKey,k)
    else sessionStorage.removeItem(setupKey)
  }catch{}
}
function beginButton(btn){
  return btn('onboard',choice?'Resume setup':'Get started','Compass','primary','start')
}
function command(f){
  if(!f.tools||!choice)return ''
  const [url,shell,login]=vendors[choice]
  if(f.tools.found[choice])return login
  if(!f.tools.mac||f.tools.missing.some(x=>x==='curl'||x===shell))return ''
  return 'curl -fsSL '+url+' | '+shell
}
function focusStep(){
  const el=document.getElementById('setup-title')
  if(el&&!document.querySelector('dialog[open]')){
    el.focus({preventScroll:true})
    window.scrollTo(0,0)
  }
}
export async function onboard(action,s,{post,go,render}){
  if(action.startsWith('start-')&&Object.hasOwn(vendors,action.slice(6))){
    remember(action.slice(6))
    action='start'
  }
  if(action==='start'){
    flow={step:'choose'}
    go('Providers')
    if(s.settings.routing.mode==='local'){focusStep();return}
    action='scan'
  }
  const f=flow
  if(!f)return
  if(action==='stopSetup'){
    f.request?.abort()
    return
  }
  if(action==='exit'||action==='advanced'){
    leaveSetup()
    if(action==='exit')go('Overview')
    else render()
    document.querySelector('#page [data-go=onboard]')?.focus()
    return
  }
  if(f.pending)return
  f.note=''
  const k=choice
  if(action==='copy'){
    const value=command(f)
    if(!value)return
    try{
      await navigator.clipboard.writeText(value)
      f.note='Copied. Paste it in Terminal and press Return when you’re ready.'
    }catch{
      f.note='Select the command above and copy it with your keyboard.'
    }
    if(f===flow)render()
    return
  }
  if((action==='install'||action==='login')&&s.macSetup&&k&&f.step==='connect'){
    f.pending=action
    f.request=new AbortController()
    render()
    try{
      const r=await fetch('/action',{method:'POST',signal:f.request.signal,
        headers:{'x-fd':s.nonce,'Content-Type':'application/json'},
        body:JSON.stringify({action:'desktopSetup',approved:true,tool:k,step:action})})
      const result=await r.json()
      if(!r.ok||result.result!==true)throw Error(result.error||'Try again.')
      if(f!==flow)return
      if(action==='login'){
        f.authenticated=k
        f.request=null
        f.pending=''
        return await onboard('usage',s,{post,go,render})
      }
      f.tools=await post('setupTools')
      f.note=f.tools?.found[k]?'Installed. Now connect your account.':'Check your installation again.'
    }catch(e){
      f.note=f.request?.signal.aborted?'Stopped. Check your setup before retrying.':
        e instanceof TypeError?'We lost contact. Check setup again before retrying.':e.message
    }finally{f.pending='';f.request=null}
  }else if(action==='skip'){
    f.step='skip'
  }else if(action==='choose'){
    remember('')
    f.step='choose'
    f.probe=null
  }else if(Object.hasOwn(vendors,action)){
    f.authenticated=null
    remember(action)
    f.step='connect'
    f.probe=null
  }else if(action==='signin'){
    f.step='connect'
    f.probe=null
  }else if(action==='scan'||action==='usage'){
    f.pending=action
    render()
    try{
      if(action==='scan'){
        const tools=await post('setupTools')
        if(!tools||typeof tools.mac!=='boolean'||!Array.isArray(tools.missing)||!Object.keys(vendors).every(name=>typeof tools.found?.[name]==='boolean'))throw Error()
        f.tools=tools
        f.step=k?'connect':'choose'
        f.probe=null
        if(k&&!tools.found[k]&&!s.macSetup)f.note='Still missing. Finish installation, then check again. If needed, save your work and reopen Flight Director.'
      }else{
        if(await post('setupUsage',{provider:k})!==true)throw Error()
        f.step='verify'
      }
    }catch{
      if(action==='scan')f.tools=null
      else f.step=f.probe?'recheck':'connect'
      f.note=action==='scan'?'We couldn’t check this computer. Try again when Flight Director is online.':
        'We couldn’t check your plan. Check your internet and sign-in, then try again.'
    }
    f.pending=''
  }else if(action==='test'&&k&&f.step==='verify'&&s.installed[k]&&
      s.settings.routing.mode!=='local'&&s.quotas[k]?.state==='Available'){
    f.pending='test'
    f.probe=await probeProvider(k,post,render,true)
    f.pending=''
  }
  if(f===flow){
    render()
    focusStep()
  }
}
function walkthrough(s,{title,btn,esc,stamp}){
  const f=flow,k=choice
  const button=(id,label,cls='primary',icon='ArrowRight')=>
    btn('onboard',label,icon,cls,id).replace('<button',`<button data-setup-focus="step-${id}"`)
  const frame=(number,heading,body)=>title('Get started','Set up your team at your own pace.')+
    `<section class="fd-start card pad stack" aria-labelledby="setup-title">
    <div class="between row cluster"><strong>Step ${number} of 4${k?' · '+k:''}</strong>${button('exit','Not now','link','')}</div>
    <div class="fd-progress" aria-hidden="true">${[1,2,3,4].map(n=>`<i class="${n<=number?'lit':''}"></i>`).join('')}</div>
    <h2 tabindex="-1" id="setup-title" data-setup-focus="heading">${heading}</h2>
    ${k==='Claude'&&number===2?'<small>Claude requires your own account and you must be at least 18. You can choose another service or continue without AI.</small>':''}
    ${body}
    <div role="status" class="setup-feedback">${esc(f.note)}</div>
    <div class="between cluster row fd-bottom">${f.step==='skip'?button('choose','Back to AI setup','link','ArrowLeft'):k&&!f.pending?button('choose','Change service','link','ArrowLeft'):''}
    ${button('advanced','Advanced settings','link','Settings')}</div></section>`
  const settings=btn('settings','Edit preferences','SlidersHorizontal','secondary')
  if(s.settings.routing.mode==='local')
    return frame(1,'This workspace uses local models only','<p>Cloud sign-in and testing are off. You can keep your settings and start a project, or change your preferences first.</p>'+settings+projectOptions(btn))
  if(f.request)return frame(2,f.pending==='install'?'Setting up '+k:'Connect your account',
    '<p role="status">'+(f.pending==='install'?'Downloading and checking the publisher. This may take a few minutes.':'Checking for a saved sign-in. If a browser opens, finish there, then come back here.')+'</p>'+button('stopSetup','Cancel','secondary','X'))
  if(f.pending)return frame(f.pending==='test'?3:k?2:1,'One moment…',
    `<p role="status">${f.pending==='scan'?'Checking this computer for installed tools…':f.pending==='usage'?'Checking your remaining plan…':'Sending your test…'}</p><small>Leaving setup won’t cancel a check already sent.</small>`)
  if(!f.tools)return frame(1,'Check this computer',button('scan','Try again'))
  if(f.step==='skip')return frame(4,'Choose a project','<p>You can prepare a project now. Return to Providers before asking an agent to work.</p>'+projectOptions(btn))
  if(!k)return frame(1,'Which AI service do you use?',
    `<p>Pick one you already have. This won’t start a subscription or change who gets your projects.</p>
    ${Object.keys(vendors).map(name=>button(name,name+' · '+(f.tools.found[name]?'Tool found':'Needs setup'),'secondary fd-choice','ChevronRight')).join('')}
    <small>Want to start with files instead?</small>${button('skip','Choose a project without AI','link','FolderOpen')}`)
  const [name,,url]=guides[k]
  const found=f.tools.found[k]&&s.installed[k]
  const link=`<a href="${url}" target="_blank" rel="noopener noreferrer">Official ${name} guide ↗</a>`
  const cmd=command(f)
  const fields=cmd?`<div class="fd-command"><code tabindex="0" data-setup-focus="command">${esc(cmd)}</code>
    ${button('copy','Copy command','secondary','Copy')}</div>`:''
  if(s.macSetup&&f.step==='connect'){
    const advanced='<details><summary>Advanced · Manual setup</summary><div class="stack"><p>Only if guided setup fails, use the official guide or run the command in Terminal.</p>'+link+fields+button('scan','Check installation','secondary','RefreshCw')+'</div></details>'
    if(!found)return frame(2,'Set up '+k,
      '<p>FD can download the official tool for this Mac, check its signature and keep it in your Mac account. Allow up to 1 GB of free space. Your other apps stay as they are.</p>'+
      button('install','Install '+k+' for FD')+advanced)
    return frame(2,'Connect '+k,
      '<p>FD will use your existing sign-in or open '+k+' in your browser. Sign in there, then return here. We’ll check your plan before you send a test. No project files are sent.</p>'+
      button('login','Sign in with '+k)+button('usage','I’m already signed in · Check my plan','secondary')+advanced)
  }
  if(!found){
    const ready=!f.tools.found[k]&&cmd
    const missing=f.tools.missing.filter(x=>x==='curl'||x===vendors[k][1])
    return frame(2,'Install '+name,ready?
      `<p>This Mac needs one tool. The command below downloads and runs the installer from ${new URL(vendors[k][0]).hostname}. Only run it if you trust the source. ${link}</p>
      ${fields}<p>Press ⌘ Space, type <b>Terminal</b> and open it. Paste the command with ⌘ V and press Return. Wait for it to finish, then come back here.</p>
      ${button('scan','Check installation')}<small>Copying alone installs nothing. Close Terminal before pressing Return to cancel.</small>`:
      `<p>${missing.length?'This Mac needs '+esc(missing.join(' and '))+'. ':''}${f.tools.mac?'Check the installation again. If the setup command is still missing, open the official guide or ask the person who manages this Mac to check the required tools.':'Open the official instructions for this computer and follow the installation step.'}</p>${link}${button('scan','Check installation')}`)
  }
  if(f.step==='connect')return frame(2,'Sign in to '+k,
    `<p>We found ${name}. ${k==='Claude'?'Signing in to the Claude website alone does not connect Claude Code. ':''}If the tool is already signed in, choose Check my plan below.</p>
    <p>Otherwise, open ${f.tools.mac?'Terminal with ⌘ Space':'your terminal'}, paste this command and press Return. Follow ${k}’s sign-in steps.</p>
    ${fields}<small>Closed sign-in? Run the same command again. Only enter your password with ${k}. ${link}</small>
    ${button('usage','I’m signed in · Check my plan')}<small>This asks ${k} for usage. It sends no project files.</small>`)
  const q=f.step==='recheck'?null:s.quotas[k], reserve=esc(s.settings.routing.reserve)
  if(testing(s,k))return frame(3,'Waiting for '+k,'<p role="status">Your test is in progress. You can follow it in Flight Paths.</p>')
  const reply=f.probe&&s.usage.find(u=>u.job===f.probe&&u.provider===k&&u.kind==='probe'&&u.outcome==='Test passed')
  if(q?.state!=='Available'){
    const warning=q?.state==='Reserved'?'You’ve reached your '+reserve+'% reserve. Wait until your plan resets.':
      q?.state==='Cooling down'?k+' asked us to wait. Check back after the limit resets.':
      'We can’t confirm how much of your plan is left. This guide waits for a reading to protect your '+reserve+'% reserve.'
    const passed=reply?`<p>${k} answered your test on ${esc(stamp(reply.time))}. Checking your plan again won’t send another test.</p>`:''
    if(k==='Claude'&&f.step==='verify'&&(q?.state==='Unknown'||s.resources.Claude?.issue||q?.guarded)){
      const issue=claudeIssue(s.resources.Claude,q)
      const [heading,tip]=claudeHelp[issue]
      const sign=issue==='signin'
      return frame(3,reply?'Test passed · Work on hold':heading,passed+
        (q?.state==='Reserved'||q?.state==='Cooling down'?'<p>'+warning+'</p>':'')+'<p>'+tip+'</p><p>To protect your '+reserve+'% reserve, this guide needs both your 5-hour and weekly limits. No new test was sent.</p>'+
        (sign?button('signin','Go to sign-in'):button('usage','Recheck Claude limits'))+
        button('skip','Choose a project without AI','secondary','FolderOpen')+
        (sign||issue==='account'?'':button('signin','Review sign-in','link','ArrowLeft')))
    }
    const verified=f.authenticated===k&&k!=='Claude'&&!reply
    const note=verified?'<p>'+k+' confirmed sign-in during setup. That is separate from reading how much of your plan is left.</p>':''
    const help=''
    return frame(3,reply?'Test passed · Work on hold':verified?'Signed in · Waiting for usage':'Test on hold',`${note}${passed}<p>${warning}</p>${help}${button('usage','Check again')}${button('signin','Return to sign-in','link','ArrowLeft')}`)
  }
  if(!reply)return frame(3,f.probe?'We couldn’t confirm a connection':'Check the connection',
    `<p>${f.probe?'Check your internet and sign-in. ':''}You have ${esc(q.left)}% left on the lowest reported limit. Your reserve is ${reserve}%.</p>
    <p>Send ${k} a short test message? This uses a little of your plan. Your files stay here.</p>
    ${button('test',f.probe?'Try test again':'Test connection')}${button('signin','Return to sign-in','link','ArrowLeft')}`)
  if(!s.settings.enabled[k])return frame(3,'Test passed · Project access is off',
    `<p>${k} answered on ${esc(stamp(reply.time))}. To let it receive project files, select ${k} under Enabled providers and save your preferences. Only choose services you trust.</p>${settings}`)
  return frame(4,'What would you like to work on?',
    `<p>${k} answered your test on ${esc(stamp(reply.time))}. Your team will use the services and models allowed in preferences.</p>`+teamPanel(s,btn,true)+projectOptions(btn))
}
function projectOptions(btn){
  return `<p>Describe a new idea or bring in an existing project. Review the plan and team, then choose <b>Work on project</b> when you’re ready.</p>`+
    btn('new','Start a new project','Plus','primary')+
    btn('github','Join a project on GitHub','GitBranch')+
    btn('takeover','Open a project folder','FolderOpen')+
    btn('tab','See my projects','Layers','link','Projects')+
    '<small>Opening a form starts no jobs and publishes nothing.</small>'
}

export function providerUsage(s,{policies,btn,I,esc,card,chief,pill,stamp,ago}) {
  const r = s.settings.routing
  const models = s.resources.Ollama?.models || []
  const local = s.local
  const policy = policies[r.mode]
  const calls = s.usage.filter(
    (u) => new Date(u.time).toDateString() === new Date().toDateString(),
  )
  const limited = ['cloud', 'assigned'].includes(r.mode)
  const body = limited
    ? `<div class="stack"><div class="between cluster"><div class="grow"><h3>${r.mode === 'cloud' ? 'Local inference is off' : 'Local models by assignment only'}</h3><p>${r.mode === 'cloud' ? 'Agents, dreams and benchmarks use cloud providers.' : 'Choose an Ollama model in an individual agent profile. Other agents stay in the cloud.'}</p></div>${btn('settings', 'Routing', 'SlidersHorizontal')}</div><div class="between cluster"><small>${calls.filter((x) => x.provider !== 'Ollama').length} cloud calls today · Excludes benchmarks</small><small>${r.reserve}% subscription reserve</small></div></div>`
    : `<div class="stack"><div class="between cluster"><div class="row"><span class="avatar green">${I('Cpu')}</span><div class="grow break"><h3>${local ? esc(local.name) : r.mode === 'cloud' ? 'Local inference disabled' : 'No eligible local model'}</h3><p>${local ? 'Ollama · ' + local.context.toLocaleString() + ' token context' : 'Start Ollama and install a local text model that fits in memory.'}</p></div></div><div class="cluster">${local ? btn('probe', 'Test local model', 'Play', 'secondary', 'Ollama') : ''}${btn('settings', 'Routing', 'SlidersHorizontal')}</div></div><div class="between cluster"><small>${calls.filter((x) => x.provider === 'Ollama').length} local · ${calls.filter((x) => x.provider !== 'Ollama').length} cloud calls today · Excludes benchmarks</small><small>${r.reserve}% subscription reserve</small></div>${
        models.some((m) => !m.safe)
          ? '<p class="small">Skipped for memory or context limits · ' +
            models
              .filter((m) => !m.safe)
              .map((m) => esc(m.name))
              .join(', ') +
            '</p>'
          : ''
      }</div>`
  return (
    card(
      chief().name + ' · ' + policy,
      body,
      limited
        ? btn('tab', 'Agent models', 'ArrowRight', 'link', 'Agents')
        : pill(local ? 'Available' : 'Offline'),
    ) +
    allowances(s,{btn,card,pill,esc,stamp,ago})
  )
}


export async function changeProvider(s,k,enable,post){
  if(!Object.hasOwn(guides,k))return
  const text=enable?'Allow '+k+' to receive future project work using your existing sign-in?':
    'Pause '+k+' for project work here? A call already sent may finish. New work can use other allowed services or wait. This keeps your sign-in, agent choices and memories. You can still request a connection test.'
  const dlg=document.createElement('dialog')
  dlg.setAttribute('aria-labelledby','provider-title')
  dlg.innerHTML='<div class="pad stack"><h2 id="provider-title"></h2><p></p><div class="cluster"><button type="button" autofocus>Cancel</button><button class="primary" type="button"></button></div></div>'
  const label=(enable?'Reconnect ':'Pause ')+k
  dlg.querySelector('h2').textContent=label+'?'
  dlg.querySelector('p').textContent=text
  const [cancel,ok]=dlg.querySelectorAll('button')
  ok.textContent=label
  cancel.onclick=()=>dlg.close()
  ok.onclick=()=>dlg.close('allow')
  document.body.append(dlg)
  const closed=new Promise(resolve=>dlg.onclose=()=>resolve(dlg.returnValue))
  try{dlg.showModal();if(await closed==='allow')await post('providerAccess',{provider:k,enable})}
  finally{dlg.remove()}
}
