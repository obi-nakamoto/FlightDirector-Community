// Offline project access. An invitation, request or decision is a signed note,
// never a capability. This module cannot edit access lists or run remote commands.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'

const ns='flight-director-access-v1'
const lifetime=48*3600*1000
const rights=['read','propose','direct','collaborate','publish']
const states=['approve','decline','revoke']
const fail=msg=>{throw Error(msg)}
const need=(ok,msg='Invalid access file. Ask for a fresh request.')=>{if(!ok)fail(msg)}
const hash=x=>createHash('sha256').update(x).digest('hex')
const label=x=>typeof x==='string'&&/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._’'-]{0,47}$/u.test(x)
const exact=(obj,keys)=>need(obj&&typeof obj==='object'&&Object.keys(obj).sort().join(' ')===keys.split(' ').sort().join(' '))
const asText=x=>JSON.stringify(x)
function keyBytes(key){
  need(typeof key==='string'&&/^ssh-ed25519 [a-zA-Z0-9+/]{68}$/.test(key),'Choose the dedicated public Ed25519 identity for this computer.')
  const bytes=Buffer.from(key.slice(12),'base64')
  need(bytes.subarray(0,19).equals(Buffer.from('0000000b7373682d6564323535313900000020','hex')))
  return bytes
}
const fingerprint=k=>'SHA256:'+createHash('sha256').update(keyBytes(k)).digest('base64').replace(/=+$/,'')
const identity=t=>t.permission!=='publish'?'fd_identity':
  t.project==='github:990000000000003'&&t.repo==='fd-example/demo-game'&&t.branch==='main'&&
  t.host==='game.invalid'&&t.port===2222&&t.user==='fd-demo'?'fd_demo':
  'fd_publish_'+hash(asText(t.project.startsWith('local:')?{...t,repo:''}:t)).slice(0,16)

function validateTarget(t){
  exact(t,'project repo branch permission host port user')
  need(/^github:[1-9]\d{0,16}$/.test(t.project)||/^local:[a-f0-9]{16}$/.test(t.project))
  need(typeof t.repo==='string'&&t.repo.length<=200&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(t.repo))
  need(typeof t.branch==='string'&&/^[\w./-]{0,200}$/.test(t.branch))
  need(rights.includes(t.permission))
  if(t.project.startsWith('github:'))need(/^[\w.-]+\/[\w.-]+$/.test(t.repo)&&t.branch)
  else need(!['read','propose','direct'].includes(t.permission)&&!t.branch)
  if(t.permission==='publish'){
    need(typeof t.host==='string'&&/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(t.host)&&
      Number.isInteger(t.port)&&t.port>=1&&t.port<=65535&&
      typeof t.user==='string'&&/^[a-z_][a-z0-9_-]{0,31}$/i.test(t.user)&&t.user!=='root',
      'Enter a host name, a port from 1 to 65535 and a dedicated deployment account.')
  }else need(t.host===''&&t.port===0&&t.user==='')
  return t
}
function target(p,b){
  need(p&&!p.self&&!p.improvement&&!p.shelved,'Open the original active project first.')
  const g=p.github
  const site=b.permission==='publish'
  return validateTarget({project:g?'github:'+g.id:'local:'+p.id,repo:g?.name||p.name,branch:g?.branch||'',
    permission:b.permission,host:site?b.host:'',port:site?b.port:0,user:site?b.user:''})
}

function sshTool(args,input){
  return new Promise((resolve,reject)=>{
    const child=execFile('ssh-keygen',args,{timeout:15000,windowsHide:true,maxBuffer:12000,
      cwd:os.homedir(),env:{PATH:process.env.PATH,HOME:os.homedir(),SSH_AUTH_SOCK:process.env.SSH_AUTH_SOCK,
        SSH_ASKPASS_REQUIRE:'never',LC_ALL:'C'}},(err,out)=>{
      if(err)reject(Error('Could not verify or sign this file. Check the public request or ask your administrator to unlock the dedicated identity on this device.'))
      else resolve(out)
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(input)
  })
}
export function localSigner(home=os.homedir(),tool=sshTool){
  const dir=path.join(home,'.ssh')
  const file=name=>{
    need(/^fd_(identity|demo|publish_[0-9a-f]{16})$/.test(name))
    return path.join(dir,name)
  }
  return {
    key(name){
      try{
        const pub=file(name)+'.pub'
        need(fs.realpathSync(pub)===pub)
        const fd=fs.openSync(pub,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK)
        try{
          const stat=fs.fstatSync(fd)
          need(stat.isFile()&&stat.nlink===1&&stat.size<2048&&(!process.getuid||stat.uid===process.getuid()))
          const raw=fs.readFileSync(fd,'utf8').trim()
          const m=/^(ssh-ed25519 [A-Za-z0-9+/]{68})(?: [^\r\n]*)?$/.exec(raw)
          need(m);keyBytes(m[1]);return m[1]
        }finally{fs.closeSync(fd)}
      }catch{fail('Ask the administrator to set up this computer’s dedicated identity (~/.ssh/'+name+'). Keep its private key here. Then retry.')}
    },
    async sign(name,input){
      return tool(['-Y','sign','-n',ns,'-f',file(name)],input)
    },
    async verify(key,input,sig){
      keyBytes(key)
      const temp=fs.mkdtempSync(path.join(os.tmpdir(),'fd-verify-'))
      try{
        const allow=path.join(temp,'signers'),signature=path.join(temp,'signature')
        fs.writeFileSync(allow,'device '+key+'\n',{mode:0o600,flag:'wx'})
        fs.writeFileSync(signature,sig,{mode:0o600,flag:'wx'})
        await tool(['-Y','verify','-f',allow,'-I','device','-n',ns,'-s',signature],input)
      }finally{fs.rmSync(temp,{recursive:true,force:true})}
    },
  }
}

// Append one event per state transition. Unknown, expired and out-of-order
// imports never create an approval. Countersigning binds the exact predecessor.
export function accessInbox({dir,signer=localSigner(),clock=Date.now,directOwner}){
  const files=()=>{
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    need(fs.realpathSync(dir)===dir && fs.statSync(dir).isDirectory(),'Check the private access folder.')
    return fs.readdirSync(dir).filter(n=>/^[a-f0-9-]{36}-[0-3]\.json$/.test(n))
  }
  const file=(id,i)=>path.join(dir,id+'-'+i+'.json')
  const phase=kind=>({invite:0,request:1,approve:2,decline:2,revoke:3})[kind]
  const record=(id,i)=>{
    const f=file(id,i)
    if(!fs.existsSync(f))return null
    const stat=fs.lstatSync(f)
    need(stat.isFile()&&stat.size<16384)
    return JSON.parse(fs.readFileSync(f,'utf8'))
  }
  const load=(id,i)=>record(id,i)?.event
  const same=(x,y)=>asText(x)===asText(y)
  function view(event){
    const {key,...body}=event.body
    return {...body,publicKey:key,fingerprint:fingerprint(key),identity:identity(body.target),
      expired:clock()>=body.expires,stamp:hash(asText(event))}
  }
  async function validate(event){
    exact(event,'body signature')
    const {body:d,signature}=event
    exact(d,'id kind target person device key created expires previous')
    need(typeof d.id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(d.id))
    need(['invite','request',...states].includes(d.kind))
    need(label(d.person)&&label(d.device),'Enter a short name and a device label without special characters.')
    validateTarget(d.target)
    need(Number.isSafeInteger(d.created)&&Number.isSafeInteger(d.expires)&&d.created<=clock()+60000)
    need(d.kind==='revoke'||(d.expires>d.created&&d.expires-d.created<=lifetime))
    need(typeof signature==='string'&&signature.length<3000&&signature.startsWith('-----BEGIN SSH SIGNATURE-----'))
    keyBytes(d.key)
    await signer.verify(d.key,asText(d),signature)
    const i=phase(d.kind)
    const last=i?load(d.id,i-1):null
    if(i===0)need(d.previous==='')
    else {
      need(last && hash(asText(last))===d.previous,'Open the matching earlier file in this workspace first.')
      need(same(d.target,last.body.target)&&d.expires===last.body.expires&&d.created>=last.body.created)
      if(i===3)need(last.body.kind==='approve','Only an approved request can be withdrawn.')
      if(i>=2) need(load(d.id,0).body.key===d.key,'The owner identity does not match the original invitation.')
    }
    return view(event)
  }
  function save(event,local=false){
    const d=event.body
    try {fs.writeFileSync(file(d.id,phase(d.kind)),asText({event,local,received:clock()}),{flag:'wx',mode:0o600,flush:true})}
    catch {fail('Already recorded or unable to save. Check the local inbox.')}
  }
  return async function handle(p,b){
    files()
    const op=b.op
    function checkScope(t){
      // Local names are display labels. Preserve the signed label, but still compare
      // the stable project ID, permission and entire destination. Never relax GitHub binding.
      if(p)need(same(t,target(p.github?p:{...p,name:t.repo},t)),'This file belongs to another project or branch. Open the matching project.')
    }
    if(op==='directPermission'){
      need(p?.github&&/^[\w-]+$/.test(b.login),'Connect GitHub first.')
      for(const row of files().filter(n=>n.endsWith('-0.json'))){
        const id=row.slice(0,-7)
        if(record(id,0)?.local||!record(id,1)?.local||record(id,2)?.local!==false||load(id,3))continue
        const d=load(id,2).body
        if(d.kind!=='approve'||d.target.permission!=='direct'||!same(d.target,target(p,{permission:'direct'})))continue
        const req=load(id,1).body
        if(req.person!==b.login||req.key!==signer.key('fd_identity'))continue
        for(let i=0;i<3;i++)await validate(load(id,i))
        const challenge='FD device verification '+randomUUID()
        await signer.verify(req.key,challenge,await signer.sign('fd_identity',challenge))
        if(!load(id,3))return {stamp:hash(asText(load(id,2)))}
      }
      fail('Ask the owner for a signed direct contribution invitation for your GitHub username, or send a proposal.')
    }
    if(op==='identity'||op==='createIdentity'){
      let name='fd_identity'
      if(b.id!==undefined){
        need(typeof b.id==='string'&&/^[0-9a-f-]{36}$/.test(b.id),'Choose an invitation.')
        const first=load(b.id,0)
        need(first&&!record(b.id,0).local,'Choose the invitation from the owner.')
        const d=await validate(first)
        checkScope(d.target)
        need(!d.expired,'Ask for a new invitation.')
        name=identity(d.target)
      }
      if(op==='createIdentity'){
        need(b.confirmed===true&&['fd_demo','fd_identity'].includes(name),'Confirm this Mac or use the project’s server setup.')
        const {createIdentity}=await import('./setup.mjs')
        await createIdentity(name)
      }
      return {name,fingerprint:fingerprint(signer.key(name))}
    }
    if(op==='inbox'){
      const ids=files().filter(n=>n.endsWith('-0.json')).map(n=>n.slice(0,-7))
      return {rows:ids.map(id=>{
        const first=load(id,0)
        if(p){try{checkScope(first.body.target)}catch{return null}}
        const events=[first,load(id,1),load(id,2),load(id,3)].filter(Boolean)
        return {owner:record(id,0).local,events:events.map(view),latest:events.at(-1)}
      }).filter(Boolean).sort((a,b)=>b.latest.body.created-a.latest.body.created)}
    }
    if(op==='inspect'||op==='receive'){
      need(typeof b.text==='string'&&b.text.length<=12000,'Choose a small FD access file.')
      let event
      try{event=JSON.parse(b.text)}catch{fail('Choose a signed FD access file.')}
      const d=await validate(event)
      checkScope(d.target)
      need(d.kind!=='request'||p,'Open the matching project to review requests.')
      if(d.kind!=='invite')need(record(d.id,0).local===(d.kind==='request'),'Use the original device that sent the matching file.')
      need(!load(d.id,phase(d.kind)),'Already received. Open your access inbox.')
      need(!d.expired||['approve','decline','revoke'].includes(d.kind),'Expired. Request a fresh invitation.')
      if(op==='inspect')return d
      need(b.confirm===d.stamp&&b.verified===true,'Compare the fingerprint through a trusted channel first.')
      save(event)
      return d
    }
    need(op==='sign'&&b.confirmed===true,'Review the exact details before signing.')
    const kind=b.kind
    need(kind==='invite'||kind==='request'||states.includes(kind))
    const i=phase(kind)
    need(kind==='request'||(p&&b.authorized===true),'Only the project owner or a specifically authorized administrator can record a decision.')
    const now=clock()
    let id=randomUUID(),t,previous='',expires=now+lifetime
    if(i===0)t=target(p,b)
    else {
      need(typeof b.id==='string'&&/^[0-9a-f-]{36}$/.test(b.id))
      id=b.id
      const prior=load(id,i-1)
      need(prior&&!load(id,i),'This step has already been handled or is missing.')
      need(record(id,0).local===(i>=2),'An invitation must be answered on a separate device.')
      const d=await validate(prior)
      checkScope(d.target)
      need(!d.expired||i===3,'This request expired. Ask for a fresh invitation.')
      need(d.stamp===b.previous,'Review the current file first.')
      t=d.target;expires=d.expires;previous=d.stamp
    }
    if(t.permission==='direct'&&['invite','approve'].includes(kind))
      need(directOwner&&await directOwner(p),'Only a connected personal repository owner can authorize direct contributions. Use a proposal instead.')
    if(t.permission==='direct'&&i===1)need(/^[a-zA-Z0-9-]{1,39}$/.test(b.person),'Enter your GitHub username without @.')
    const name=i===1?identity(t):'fd_identity'
    const key=signer.key(name)
    // Compare the exact identity shown on this device. A file stamp is a separate value.
    need(typeof b.fingerprint==='string'&&b.fingerprint.length,'Check this device’s identity first.')
    need(b.fingerprint===fingerprint(key),'This identity changed. Check it again.')
    if(i>=2)need(key===load(id,0).body.key,'Only the original owner identity can sign this decision.')
    need(label(b.person)&&label(b.device),'Enter your name and a short device name.')
    const body={id,kind,target:t,person:b.person,device:b.device,key,created:now,expires,previous}
    const event={body,signature:await signer.sign(name,asText(body))}
    const d=await validate(event)
    need(!d.expired||i===3,'Expired. Start again.')
    if(i>0)need(!load(id,i),'This step was already completed.')
    save(event,true)
    return {event,detail:d}
  }
}

export {identity, target, fingerprint}
