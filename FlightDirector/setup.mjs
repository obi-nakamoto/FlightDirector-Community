// Local desktop only. The project and model prompts never contain the profile.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {target,identity,fingerprint,localSigner} from './access.mjs'

function need(ok,msg='Check the project and server details again.') {if(!ok)throw Error(msg)}
function run(file,args){
  return new Promise((resolve,reject)=>{
    const home=os.homedir()
    const proc=execFile('/usr/bin/'+file,args,{timeout:15000,maxBuffer:4096,cwd:home,
      env:{HOME:home,PATH:'/usr/bin:/bin',LC_ALL:'C',SSH_ASKPASS_REQUIRE:'never'}},
      (error,out)=>error?reject(Error('System tool unavailable or access denied.')):resolve(out))
    proc.stdin.on('error',()=>{})
    proc.stdin.end()
  })
}
export async function createIdentity(name){
  need(['fd_demo','fd_identity'].includes(name))
  return systemDevice().create(name)
}
function systemDevice(){
  const home=os.homedir(),dir=path.join(home,'.ssh')
  const safe=(f,folder=false)=>{
    const s=fs.lstatSync(f)
    need(fs.realpathSync(f)===f&&s.uid===process.getuid()&&
      (folder?s.isDirectory()&&!(s.mode&0o022):s.isFile()&&s.nlink===1&&!(s.mode&0o077)),
      'Ask the administrator to check the permissions on your dedicated key folder and files.')
  }
  const key=name=>{
    if(!fs.existsSync(dir))return null
    safe(dir,true)
    const file=path.join(dir,name)
    if(!fs.lstatSync(file,{throwIfNoEntry:false})&&!fs.lstatSync(file+'.pub',{throwIfNoEntry:false}))return null
    need(fs.existsSync(file),'The device key is missing. Ask the administrator to recover or replace this identity.')
    safe(file)
    return localSigner().key(name)
  }
  return {key,
    async create(name){
      need(process.platform==='darwin','Creating device keys here requires the Mac desktop app.')
      fs.mkdirSync(dir,{mode:0o700,recursive:true})
      need(!key(name),'This key already exists. Reopen setup to use it.')
      // Never capture private material. Refuse overwrite, even on concurrent creation.
      try{await run('ssh-keygen',['-q','-t','ed25519','-C',name,'-N','','-f',path.join(dir,name)])}
      catch{throw Error('Could not create a device key. Check Mac file permissions and OpenSSH, then reopen setup.')}
      return key(name)
    },
    async probe(name,t,pin){
      need(process.platform==='darwin','This connection test requires the Mac desktop app.')
      const temp=fs.mkdtempSync(path.join(os.tmpdir(),'fd-host-'))
      try{
        const file=path.join(temp,'hosts')
        need(!/[\s%"\\]/.test(file))
        fs.writeFileSync(file,name+' '+pin+'\n',{flag:'wx',mode:0o600})
        const out=await run('ssh',probeArgs(file,path.join(dir,name),name,t))
        return /^FD_READY\r?\n?$/.test(out)
      }finally{fs.rmSync(temp,{force:true,recursive:true})}
    }}
}
export function probeArgs(file,key,name,t){
  return ['-F','/dev/null','-T','-n','-oBatchMode=yes','-oClearAllForwardings=yes','-oForwardAgent=no',
    '-oIdentitiesOnly=yes','-oIdentityAgent=none','-oPreferredAuthentications=publickey','-oConnectTimeout=8',
    '-oStrictHostKeyChecking=yes','-oUpdateHostKeys=no','-oGlobalKnownHostsFile=/dev/null',
    '-oHostKeyAlgorithms=ssh-ed25519','-oHostKeyAlias='+name,'-oUserKnownHostsFile='+file,
    '-i',key,'-p',String(t.port),'-l',t.user,'--',t.host,'fd-publish-check']
}
export function connectionsFor(dir,device=systemDevice(),clock=Date.now){
  const pending=new Map(),active=new Set()
  return async(p,b)=>{
    need(p&&/^[a-f0-9]{16}$/.test(p.id)&&b.project===p.id&&!p.self&&!p.shelved&&!p.improvement&&!p.auditOnly&&
      p.github?.id!==990000000000003,'Choose an active editable project. For Demo use its dedicated server profile.')
    const file=path.join(dir,p.id+'.json')
    const read=()=>fs.existsSync(file)?fs.readFileSync(file,'utf8'):''
    const previous=read()
    const saved=previous?JSON.parse(previous):null
    const scope=x=>{
      const t=target(!p.github&&saved?{...p,name:saved.target.repo}:p,{permission:'publish',host:x.host,port:x.port,user:x.user})
      need(!/^(root|administrator)$/i.test(t.user)&&!t.host.includes('..'),'Use a dedicated account and a valid server address.')
      return t
    }
    if(saved)need(JSON.stringify(scope(saved.target))===JSON.stringify(saved.target),'The project changed. Ask the owner to check the saved connection.')
    const describe=(t,pin,key)=>({host:t.host,user:t.user,port:t.port,pin,server:fingerprint(pin),
      key,device:key?fingerprint(key):null})
    if(b.op==='load')return saved?{saved:describe(saved.target,saved.pin,saved.key)}:{}
    if(b.op==='preview'){
      const t=scope(b),pin=b.pin,name=identity(t)
      need(name.startsWith('fd_publish_'))
      const key=device.key(name)
      if(saved&&identity(saved.target)===name){
        need(saved.pin===pin,'The server key changed. Stop and have the administrator verify the replacement before reconnecting.')
        need(saved.key===key,'Your device identity changed or is missing. Ask the owner to review enrollment.')
      }
      const info=describe(t,pin,key)
      const ticket=randomUUID()
      pending.set(p.id,{ticket,t,pin,key,previous,expires:clock()+300000})
      return {...info,ticket}
    }
    need(b.approved===true&&!active.has(p.id),'Confirm one setup step at a time.')
    active.add(p.id)
    try{
      if(b.op==='test'){
        need(saved&&JSON.stringify(scope(b))===JSON.stringify(saved.target)&&saved.server===b.server&&fingerprint(saved.pin)===b.server&&fingerprint(saved.key)===b.device)
        const name=identity(saved.target)
        need(device.key(name)===saved.key,'The device key is missing or changed. Check enrollment with the owner.')
        const ready=await device.probe(name,saved.target,saved.pin).catch(()=>false)
        need(ready&&read()===previous,'Could not verify access. Check the address, network and owner enrollment. Confirm the server fingerprint separately. Never ignore a changed key.')
        return {ready:true}
      }
      const v=pending.get(p.id)
      need(v&&b.ticket===v.ticket&&v.previous===previous&&v.expires>clock()&&b.server===fingerprint(v.pin)&&
        JSON.stringify(scope(v.t))===JSON.stringify(v.t),'Preview this connection again before confirming.')
      pending.delete(p.id)
      const name=identity(v.t)
      need(device.key(name)===v.key&&b.op===(v.key?'reuse':'create'))
      const key=v.key||await device.create(name)
      need(key&&key===device.key(name)&&key!==v.pin)
      const info=describe(v.t,v.pin,key)
      fs.mkdirSync(dir,{recursive:true,mode:0o700})
      const tmp=file+'.'+randomUUID()
      fs.writeFileSync(tmp,JSON.stringify({target:v.t,pin:v.pin,server:info.server,key}),{mode:0o600,flag:'wx'})
      fs.renameSync(tmp,file)
      return {saved:info}
    }finally{active.delete(p.id)}
  }
}

// Only report presence. Never run a detected provider or an installer here.
export function setupTools(found){
  const mac=process.platform==='darwin'
  const missing=[]
  if(mac)for(const name of ['/usr/bin/curl','/bin/sh','/bin/bash']){
    try{fs.accessSync(name,fs.constants.X_OK)}
    catch{missing.push(path.basename(name))}
  }
  return {mac,missing,found}
}

// Private Mac setup. Pins are reviewed with FD, never supplied by a project,
// account response, request body or model. Only immutable archives are unpacked.
import {createHash} from 'node:crypto'
import {promisify} from 'node:util'
import {spawnSync} from 'node:child_process'
const exec=promisify(execFile)
const pins={
  "arm64": {
    "Codex": [
      "https://releases.openai.com/codex/releases/0.180.0/codex-package-aarch64-apple-darwin.tar.gz",
      "5f97f7d00c22de7823bfd2da5561a0f76c444749b7b0917fd6ffaa33831934b1"
    ],
    "Antigravity": [
      "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-4620199824064512/darwin-arm/cli_mac_arm64.tar.gz",
      "e250fdfbb7203499e66f1516668378a42695ce4500808cfc2bed571579c0f567d66fd7918c60782021685642cf4ac1ccb371f8785e5b3c69b6ea97b6b43c31e9"
    ],
    "Claude": [
      "https://downloads.claude.ai/claude-code-releases/2.1.358/darwin-arm64/claude",
      "82c0947e258f28cc8531d6d37fb367f06f2731c9bc06368a54038250c34b8d89"
    ],
    "Game": [
      "https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-arm64.tar.gz",
      "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14"
    ]
  },
  "x64": {
    "Codex": [
      "https://releases.openai.com/codex/releases/0.180.0/codex-package-x86_64-apple-darwin.tar.gz",
      "e3f772f590c2faf3bfee44c96b3c24f6491cc5b142356a32a567110afede27de"
    ],
    "Antigravity": [
      "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-4620199824064512/darwin-x64/cli_mac_x64.tar.gz",
      "722eef2cb110c311eda0ea161cc87234d87591f52c3af3c87f4f1c64071fd4cbcf273ac4f4670f06d2f17dfc2dfaa493c0eccf3b672d58e97453da4eddc68d3e"
    ],
    "Claude": [
      "https://downloads.claude.ai/claude-code-releases/2.1.358/darwin-x64/claude",
      "eecc86ad5372e942031159798bd6a37d2652a57fc750fabde95469ee72310870"
    ],
    "Game": [
      "https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-x64.tar.gz",
      "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272"
    ]
  }
}
const products={
  Codex:['codex','codex','2DC432GLL2',['login'],['login','status']],
  Claude:['claude','com.anthropic.claude-code','Q6L2SF6YDW',['auth','login'],['auth','status','--json']],
  Antigravity:['agy','cli','EQHXZ8M8AV',['login'],['login','--status']],
  Game:['node','node','HX7739G8FX']
}
const platform=pins[process.arch]
const folder=path.join(os.homedir(),'Library','Application Support','Flight Director Tools')
const location=k=>path.join(folder,k+'-'+platform[k][1].slice(0,16))
const binary=k=>path.join(location(k),'bin',products[k][0])
const plain={HOME:os.homedir(),PATH:'/usr/bin:/bin:/usr/sbin:/sbin',LANG:'en_US.UTF-8'}
export const desktopMac=()=>process.platform==='darwin'&&!!platform&&process.env.FD_DESKTOP==='1'&&!!process.send
// Hash the extracted distribution, including helpers, npm and link targets.
// Only traverse real directories. File contents are streamed in bounded chunks.
function distribution(dir){
  const h=createHash('sha256'),buffer=Buffer.allocUnsafe(256*1024)
  function walk(base){
    for(const name of fs.readdirSync(base).sort()){
      if(base===dir&&name==='verified')continue
      const file=path.join(base,name),st=fs.lstatSync(file)
      const add=(type,value)=>h.update(JSON.stringify([path.relative(dir,file),type,value])+'\n')
      if(st.isDirectory()){add('dir',0);walk(file)}
      else if(st.isSymbolicLink())add('link',fs.readlinkSync(file))
      else{
        need(st.isFile()&&st.nlink===1)
        const f=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW)
        try{
          add('file',st.size)
          let n
          while((n=fs.readSync(f,buffer,0,buffer.length,null)))h.update(buffer.subarray(0,n))
        }finally{fs.closeSync(f)}
      }
    }
  }
  walk(dir)
  return h.digest('hex')
}

const treeHashes={
  "arm64": {
    "Codex": "88ba5bb82462a8d55f132bbd834ba0a3c5fb356fbc2486e305dbf85eb95aac8e",
    "Antigravity": "3b25b26b7be886d928e9abad1ed840567f6eceef8b5bb607590965dd768c9658",
    "Claude": "6a1b1d64c6d4e57372632a95e1dbaba0bd25cf036d9885b848bfe003fcc939d4",
    "Game": "824b34a39190570e783f9738eadb1b54345e2f5e6e04cc3f6d4d3177b1e853f5"
  },
  "x64": {
    "Codex": "3ee4aa7c5e26bf14ff002c5a031120f593ed8ef10a017b41a341fe36ac7ef586",
    "Antigravity": "c9487cfe7736538b8ba79a68606d930d98f7426fd3ef72b5d1b98a1efc51a33d",
    "Claude": "b6311314e5342f320b9159b83fb931b85bf46bff9cd1ceba407e9736fffd7e59",
    "Game": "2514b9eb2bd70eb5ec76a740337e9ea16a35eb17309a27d9bcedcb429ceccfe1"
  }
}
function present(k){
  try{
    const dir=location(k),exe=binary(k),marker=path.join(dir,'verified')
    for(const name of [folder,dir]){
      const st=fs.lstatSync(name)
      if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077)||fs.realpathSync(name)!==name)return false
    }
    const proof=fs.lstatSync(marker)
    return proof.isFile()&&proof.size===platform[k][1].length&&
      fs.readFileSync(marker,'utf8')===platform[k][1]&&fs.realpathSync(exe)===exe&&
      fs.statSync(exe).isFile()&&distribution(dir)===treeHashes[process.arch][k]
  }catch{return false}
}
export function gameBin(){
  return desktopMac()&&present('Game')?path.dirname(binary('Game')):''
}
function useProviders(){
  if(!desktopMac())return
  for(const k of ['Codex','Claude','Antigravity']){
    if(!present(k))continue
    const dir=path.dirname(binary(k))
    if(!process.env.PATH.split(':').includes(dir))process.env.PATH+=':'+dir
  }
}
useProviders()
// /usr/bin/git can be an Apple stub that launches the installer on --version.
export function needsAppleTools(){
  if(!desktopMac())return false
  const git=spawnSync('/usr/bin/which',['git'],{encoding:'utf8',timeout:2000}).stdout?.trim()
  return (!git||git==='/usr/bin/git')&&spawnSync('/usr/bin/xcode-select',['-p'],{env:plain,timeout:3000}).status!==0
}
function privateDir(dir){
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const st=fs.lstatSync(dir)
  need(st.isDirectory()&&st.uid===process.getuid()&&!(st.mode&0o077)&&fs.realpathSync(dir)===dir,
    'FD needs its own private tools folder on this Mac. Ask the Mac owner to check its permissions.')
}
async function checkSigner(k,file,options){
  const [,id,team]=products[k]
  const rule='anchor apple generic and certificate leaf[subject.OU] = "'+team+'" and identifier "'+id+'" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
  await exec('/usr/bin/codesign',['--verify','--strict','-R='+rule,file],options)
}
async function locate(k,options){
  try{
    const {stdout}=await exec('/usr/bin/which',[products[k][0]],{...options,env:{...plain,PATH:process.env.PATH}})
    const file=fs.realpathSync(stdout.trim())
    return path.isAbsolute(file)?file:null
  }catch{return null}
}
async function download(url,to,opts){
  await exec('/usr/bin/curl',['-q','--fail','--silent','--location','--proto','=https','--proto-redir','=https',
    '--max-redirs','5','--connect-timeout','20','--max-time','285','--max-filesize','524288000','--output',to,url],opts)
}
export async function prepareTool(k,{signal,idle,fetchFile=download}){
  need(process.platform==='darwin'&&platform&&typeof k==='string'&&Object.hasOwn(products,k))
  const [url,digest]=platform[k],dest=location(k)
  privateDir(folder)
  // Only recover abandoned staging directories owned by this Mac account.
  for(const name of fs.readdirSync(folder)){
    const match=/^\.pending-([1-9]\d{0,6})-[a-zA-Z0-9]{6}$/.exec(name)
    if(!match)continue
    try{process.kill(Number(match[1]),0);continue}catch(e){if(e.code!=='ESRCH')continue}
    const old=path.join(folder,name)
    try{
      const st=fs.lstatSync(old)
      if(st.isDirectory()&&st.uid===process.getuid()&&!(st.mode&0o077)&&
          Date.now()-st.mtimeMs>3600000)fs.rmSync(old,{recursive:true,force:true})
    }catch{}
  }
  const t=fs.mkdtempSync(path.join(folder,'.pending-'+process.pid+'-'))
  const file=path.join(t,'payload'),tree=path.join(t,'tools'),bin=path.join(tree,'bin')
  const opts={signal,env:plain,cwd:t,timeout:300000,maxBuffer:32768}
  let message='Couldn’t download the tool. Check your connection and free space, then try again.'
  try{
    message='A tool is already installed. Choose Check installation to use it.'
    if(k!=='Game'&&await locate(k,opts))throw Error()
    message='Couldn’t download the tool. Check your connection and free space, then try again.'
    if(fs.existsSync(dest)){
      message='The installed copy has changed. FD won’t use it. Ask the Mac owner to remove the damaged copy from Flight Director Tools, then retry.'
      throw Error()
    }
    fs.mkdirSync(bin,{recursive:true,mode:0o700})
    await fetchFile(url,file,opts)
    message='FD couldn’t verify this download. Nothing was installed. Check for a Flight Director update.'
    const hash=createHash(digest.length===128?'sha512':'sha256')
    for await(const part of fs.createReadStream(file,{signal}))hash.update(part)
    need(hash.digest('hex')===digest)
    const exe=path.join(bin,products[k][0])
    if(k==='Claude')fs.renameSync(file,exe)
    else{
      await exec('/usr/bin/tar',['-xzf',file,'-C',tree,...(k==='Game'?['--strip-components','1']:[])],opts)
      if(k==='Antigravity')fs.renameSync(path.join(tree,'antigravity'),exe)
    }
    need(fs.realpathSync(exe)===exe)
    fs.chmodSync(exe,0o755)
    need(distribution(tree)===treeHashes[process.arch][k])
    await checkSigner(k,exe,opts)
    message='The tool couldn’t start on this Mac. Nothing was installed. Check macOS and try again.'
    const isolate=path.join(t,'empty')
    fs.mkdirSync(isolate)
    const probe={...opts,timeout:process.arch==='x64'?120000:20000,env:{...plain,HOME:isolate,PATH:bin+':'+plain.PATH,CI:'1',npm_config_update_notifier:'false'}}
    const version=(await exec(exe,['--version'],probe)).stdout
    need(/\d+\.\d+/.test(version))
    if(k==='Game')need(/^v24\./.test(version)&&/^\d+\./.test((await exec(path.join(bin,'npm'),['--version'],probe)).stdout))
    message='Setup paused because this Mac changed or work started. Try again when FD is idle.'
    const exists=k!=='Game'&&await locate(k,opts)
    if(exists)message='A tool was installed while downloading. Choose Check installation to use it.'
    need(!exists&&distribution(tree)===treeHashes[process.arch][k]&&!signal.aborted&&idle()&&!fs.existsSync(dest))
    fs.writeFileSync(path.join(tree,'verified'),digest,{mode:0o600,flag:'wx'})
    fs.renameSync(tree,dest)
    useProviders()
  }catch{throw Error(signal.aborted?'Setup stopped. You can try again.':message)}
  finally{fs.rmSync(t,{recursive:true,force:true})}
}
// Claude Code selects its macOS login using USER. Match the identity used
// for usage and jobs, retaining the restricted environment for setup.
export function loginEnvironment(k){
  const env={...plain,PATH:process.env.PATH}
  if(k==='Claude')for(const field of ['USER','LOGNAME','CLAUDE_CONFIG_DIR']){
    if(process.env[field]!==undefined)env[field]=process.env[field]
  }
  return env
}
async function login(k,signal,idle){
  const opts={cwd:os.homedir(),env:loginEnvironment(k),signal,timeout:15000,maxBuffer:131072}
  const file=await locate(k,opts)
  need(file,'Check installation first.')
  try{await checkSigner(k,file,opts)}catch{throw Error('FD couldn’t verify this tool’s publisher. Use the official sign-in guide in Advanced.')}
  const [,,,args,status]=products[k]
  const signedIn=()=>exec(file,status,opts).then(({stdout})=>k!=='Claude'||JSON.parse(stdout).loggedIn===true).catch(()=>false)
  if(await signedIn())return
  need(!signal.aborted&&idle(),'Wait for current work to finish, then try again.')
  try{
    const proc=exec(file,args,{...opts,timeout:240000})
    proc.child.stdin.on('error',()=>{})
    proc.child.stdin.end()
    await proc
    need(await signedIn())
  }catch{throw Error('Sign-in didn’t finish. Return to the browser or try again. If no window opened, see Advanced.')}
}
let pending,closing=false
export async function stopSetup(){
  closing=true
  if(!pending)return
  const current=pending
  current.abort()
  await Promise.race([current.finished,new Promise(r=>setTimeout(r,3000).unref())])
}
export async function desktopSetup(body,res,idle){
  const {tool,step,approved}=body
  need(desktopMac()&&approved===true&&typeof tool==='string'&&
    ((tool==='Git'&&step==='apple')||(Object.hasOwn(products,tool)&&
     (step==='install'||(step==='login'&&tool!=='Game')))),'Choose a setup step in the Mac app.')
  need(!closing&&!pending&&idle(),'Finish current work or setup first, then try again.')
  const controller=pending=new AbortController(),signal=controller.signal
  let finish
  controller.finished=new Promise(r=>{finish=r})
  const stop=()=>controller.abort()
  res.once('close',stop)
  try{
    if(tool==='Git'){
      if(needsAppleTools())try{await exec('/usr/bin/xcode-select',['--install'],{env:plain,signal,timeout:10000})}
      catch{throw Error('Check for an Apple installation window. If none appears, open Software Update on this Mac, then check again.')}
    }else if(step==='login')await login(tool,signal,idle)
    else if(!present(tool))await prepareTool(tool,{signal,idle})
    else useProviders()
  }finally{res.off('close',stop);pending=null;finish()}
}

// Only return meter readings and known reason codes. Never forward CLI text.
export async function claudePlan(run, parse, structured){
  let issue='status'
  try{
    let raw
    try{raw=await run(['auth','status','--json'],8000)}
    catch(e){return {issue:JSON.parse(e.message)?.loggedIn===false?'signin':'status'}}
    const account=JSON.parse(raw)
    if(account.loggedIn===false)return {issue:'signin'}
    if(account.loggedIn!==true)return {issue}
    if(account.authMethod!=='claude.ai')return {issue:'account'}
    issue='unreachable'
    const result=await run(['-p','/usage','--tools','','--strict-mcp-config','--no-session-persistence','--output-format','json'],18000)
    issue='format'
    const report=JSON.parse(result)
    if(report.is_error||report.total_cost_usd!==0)return {issue:'report'}
    const windows=structured(report.rate_limits)
    if(typeof report.result==='string')windows.push(...parse(report))
    return windows.length?{windows}:{issue:'format'}
  }catch{return {issue}}
}

// A partial reading can stop work but cannot authorize it. Never assemble
// a positive balance from separate reads, even across a sign-in change.
export function claudeSnapshot(value,previous,ttl){
  const now=Date.now()
  if(previous && value.time < previous.time){
    // A late reading cannot replace a newer error, but it can add a stop.
    ;[previous,value]=[value,previous]
  }
  // Keep original window times across retries.
  const meters=new Map()
  let expired=false
  for(const w of value.windows||[]){
    if(w.reset && w.reset<=now){expired=true;continue}
    const key=/^Weekly( \(all models\))?$/i.test(w.name)?'Weekly':w.name
    const old=meters.get(key)
    if(!old||old.used<w.used)meters.set(key,w)
  }
  const windows=[...meters.values()]
  const issue=value.issue||(expired?'stale':!meters.has('5 hours')||!meters.has('Weekly')?'partial':null)
  // A model or spend meter can disappear from a later report. Keep its
  // original expiry as a stop only, never as evidence of available usage.
  const extra=new Map()
  // Retain independent stops when overlapping polls omit the same meter.
  // Combining the highest usage and the longest expiry would extend a stop.
  function keep(name,used,end){
    if(!(end>now)||meters.has(name))return
    const id=JSON.stringify([name,used])
    if(!extra.has(id)||end>extra.get(id)[2])extra.set(id,[name,used,end])
  }
  for(const q of [previous,value]){
    for(const [name,used,end] of q?.extra||[])keep(name,used,end)
    for(const w of q?.windows||[]){
      if(w.name==='5 hours'||/^Weekly( \(all models\))?$/i.test(w.name))continue
      const end=Math.min(w.reset||Infinity,q.time+ttl)
      keep(w.name,w.used,end)
    }
  }
  const retained=[...extra.values()]
  if(!issue)return {...value,claude:true,windows,ok:true,extra:retained}
  // Retain only anonymous, unexpired bounds. A failed check never extends
  // an earlier reading or turns it into a current account balance.
  const limits=new Map()
  const add=(used,until)=>{
    if(until>now && until>(limits.get(used)||0))limits.set(used,until)
  }
  for(const q of [previous,value])for(const [used,until] of q?.limits||[])add(used,until)
  for(const q of [previous,value])for(const w of q?.windows||[])
    add(w.used,Math.min(w.reset||Infinity,q.time+ttl))
  const blocked=['account','signin','status'].includes(issue)
  return {...value,claude:true,ok:false,issue,blocked,windows,extra:retained,limits:[...limits]}
}

// A reset can invalidate one meter while the other still protects the plan.
export function claudeGuard(q,reserve,at,ttl){
  let left=100
  for(const [,used,end] of q.extra||[])if(end>at)left=Math.min(left,100-used)
  if(q.ok && !q.windows.some(w=>w.reset && w.reset<=at)){
    if(left>reserve||q.windows.some(w=>100-w.used<=left))return
    return {state:'Reserved',left,guarded:true,missingMeter:true}
  }
  const bounds=q.limits||q.windows.map(w=>[w.used,Math.min(w.reset||Infinity,q.time+ttl)])
  for(const [used,end] of bounds)if(end>at)left=Math.min(left,100-used)
  return left<=reserve?{state:'Reserved',left,guarded:true}:{state:'Unknown'}
}
