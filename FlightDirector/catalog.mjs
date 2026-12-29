// Metadata only. No user prompt, inference, project context, or benchmark call.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unattributed } from './learning.mjs'
import { execute, validEffort } from './providers.mjs'

export const validModel = (id) =>
  typeof id === 'string' &&
  id.length > 0 &&
  id.length <= 120 &&
  !/^[-\s]/.test(id) &&
  !/[\x00-\x1f\x7f|]/.test(id)
export function modelList(provider, raw) {
  const models = new Map()
  function add(id, label, primary = false, efforts, deprecated) {
    if (!validModel(id)) return
    const name =
      String(label || id)
        .replace(/[\x00-\x1f\x7f]/g, ' ')
        .trim()
        .slice(0, 140) || id
    const old = models.get(id)
    const levels = Array.isArray(efforts)
      ? [...new Set(efforts.filter(validEffort))]
      : old?.efforts
    models.set(id, {
      ...(deprecated===true||old?.deprecated?{deprecated:true}:{}),
      ...(levels ? { efforts: levels } : {}),
      id,
      name: old && name === id ? old.name : name,
      default: primary || !!old?.default,
    })
  }
  if (provider === 'Codex') {
    for (const m of raw)
      if (!m.hidden)
        add(
          m.model || m.id,
          m.displayName,
          m.isDefault === true,
          Array.isArray(m.supportedReasoningEfforts)
            ? m.supportedReasoningEfforts.map((v) => v?.reasoningEffort)
            : undefined,
          m.deprecated,
        )
  } else if (provider === 'Claude') {
    for (const line of raw.split(/\r?\n/)) {
      let event
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      if (
        event.type !== 'control_response' ||
        event.response?.request_id !== 'list' ||
        event.response.subtype !== 'success'
      )
        continue
      const entries = event.response.response?.models || []
      for (const m of entries) {
        if (m.value === 'default') continue
        add(
          m.resolvedModel || m.value,
          m.displayName,
          false,
          m.supportsEffort === false ? [] : m.supportedEffortLevels,
          m.deprecated,
        )
      }
      const id = entries.find((m) => m.value === 'default')?.resolvedModel
      if (id) add(id, id, true)
    }
  } else if (provider === 'Antigravity') {
    for (const line of raw.split(/\r?\n/)) {
      const row = line.trim().match(/^([\w.:/-]+)[ \t]*\t\s*(.+)$/)
      if (row) add(row[1], row[2])
    }
  }
  if (!models.size) throw Error('No listed models')
  return [...models.values()]
}

function codexList(cwd, identityOnly=false) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env }
    for (const key of Object.keys(env))
      if (key.startsWith('FD_')) delete env[key]
    const child = spawn('codex', ['app-server', '--stdio'], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    })
    let request = 1,
      done = false
    const rows = [],
      seen = new Set()
    const timer = setTimeout(() => finish(), 18000)
    function finish(result) {
      if (done) return
      done = true
      clearTimeout(timer)
      child.kill()
      if (result) resolve(result)
      else reject(Error('Codex catalog unavailable'))
    }
    const send = (id, method, params) =>
      child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
    child.once('error', () => finish())
    child.stdin.on('error', () => finish())
    child.once('close', () => finish())
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (done) return
      try {
        const r = JSON.parse(line)
        if (r.id !== request) return
        if (r.error) return finish()
        let cursor
        if (request === 1) send(undefined, 'initialized', {})
        else if(identityOnly)return finish(r.result.account)
        else {
          rows.push(...r.result.data)
          cursor = r.result.nextCursor
          if (!cursor) return finish(rows)
          if (seen.has(cursor) || seen.size >= 100) return finish()
          seen.add(cursor)
        }
        if(identityOnly)return send(++request,'account/read',{refreshToken:false})
        send(++request, 'model/list', { includeHidden: false, cursor })
      } catch {
        finish()
      }
    })
    send(1, 'initialize', {
      clientInfo: { name: 'flight_director', version: '1.1.0' },
    })
  })
}
export async function listModels(provider) {
  const dir = mkdtempSync(join(tmpdir(), 'fd-catalog-'))
  try {
    let raw
    if (provider === 'Codex') raw = await codexList(dir)
    else if (provider === 'Antigravity')
      raw = await execute('agy', ['models'], '', dir, 18000)
    else if (provider === 'Claude') {
      const request = {
        type: 'control_request',
        request_id: 'list',
        request: { subtype: 'initialize' },
      }
      raw = await execute(
        'claude',
        [
          '-p',
          '--input-format',
          'stream-json',
          '--output-format',
          'stream-json',
          '--verbose',
          '--tools',
          '',
          '--no-session-persistence',
          '--strict-mcp-config',
        ],
        JSON.stringify(request) + '\n',
        dir,
        18000,
      )
    } else throw Error('Unknown provider')
    return modelList(provider, raw)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
// Match only verified local account metadata. Never store the email or read token files.
async function providerAccount(k){
  if(!['Codex','Claude'].includes(k))return ''
  const cwd=mkdtempSync(join(tmpdir(),'fd-account-'))
  try{
    const row=k==='Claude'?JSON.parse(await execute('claude',['auth','status'],'',cwd,6000)):await codexList(cwd,true)
    if(k==='Claude'?(!row.loggedIn||row.authMethod!=='claude.ai'):row.type!=='chatgpt')return ''
    return typeof row.email==='string'&&row.email.trim()?fingerprint([k,row.email,row.orgId,row.accountId,row.planType]):''
  }finally{rmSync(cwd,{recursive:true,force:true})}
}
export class Catalog {
  constructor(monitor, load = listModels, identity=load===listModels?providerAccount:null) {
    this.monitor = monitor
    this.load = load
    this.identity=identity
    this.scopes={}
    this.session=Symbol()
    monitor.data.catalog = {}
  }
  refresh() {
    if (this.pending) return this.pending
    const m = this.monitor
    const enabled = () => m.engine.s.settings.enabled
    if(this.detect)try{Object.assign(m.installed,this.detect())}catch{}
    this.pending = Promise.all(
      Object.keys(enabled()).map(async (provider) => {
        const data = m.data.catalog
        const saved=m.engine.s.modelScout?.providers?.[provider]
        const scope=async()=>{try{return this.identity?await this.identity(provider):this.session}catch{return ''}}
        if (!enabled()[provider] || !m.installed[provider]) {
          data[provider] = {models:[],status:enabled()[provider]?'CLI missing':'Disabled'}
        } else {
          const before=await scope()
          // A live-only list is replaced atomically. Never reuse it after
          // a failed check, on disk or to compare different accounts.
          const replacingLive=!before&&data[provider]?.freshOnly
          if(this.identity&&!replacingLive&&(!before||before!==this.scopes[provider])){
            data[provider]={models:[],status:'Checking'}
            this.scopes[provider]=''
            m.notify()
          }
          let models
          try {
            const list=await this.load(provider)
            if(Array.isArray(list)&&list.length&&list.every(m=>validModel(m?.id)))models=list
          }catch{}
          const after=await scope()
          if(before!==after)models=null
          const same=before&&before===after
          const cache=same&&saved?.scope===before&&Array.isArray(saved.lastGood)?{models:saved.lastGood,time:saved.time}:
            same&&this.scopes[provider]===before?data[provider]:null
          this.scopes[provider]=same?before:''
          if(this.identity&&saved&&same&&saved.scope!==before&&!m.engine.ownerReviewOnly)
            delete m.engine.s.modelScout.providers[provider]
          data[provider]=models?{models,status:'Ready',time:Date.now(),...(!same?{freshOnly:true}:{})}:
            cache?.models?.length?{...cache,status:'Cached'}:{models:[],status:'Unavailable'}
        }
        if (!enabled()[provider])
          data[provider] = { models: [], status: 'Disabled' }
        if(typeof this.scopes[provider]==='string'&&this.scopes[provider]&&
           ['Ready','Cached'].includes(data[provider].status))
          Object.defineProperty(data[provider],catalogOwner,{value:this.scopes[provider]})
        if(enabled()[provider])data[provider].attempt=Date.now()
        m.notify()
      }),
    ).then(async()=>{
      if(!this.health||m.engine.ownerReviewOnly)return
      const e=m.engine
      const providers=Object.keys(commands).filter(k=>enabled()[k]&&m.data.catalog[k]?.status==='Ready')
      const info=await Promise.all(providers.map(async k=>{try{return await this.health(k)}catch{return {}}}))
      providers.forEach((k,i)=>{
        if(!enabled()[k])return
        const scope=this.scopes[k],db=e.s.modelScout?.providers
        if(db?.[k]&&this.identity&&(!scope||db[k].scope!==scope))delete db[k]
        const previousOwner=db?.[k]?.scope
        recordCatalog(e,k,m.data.catalog[k].models,info[i])
        const row=e.s.modelScout.providers[k]
        if(typeof scope==='string'&&scope){
          row.scope=scope
          // A different account must earn fresh comparison evidence.
          if(!previousOwner)for(const model of row.rows)model.since=row.time
        }
        else {
          // Never compare one anonymous list to another or keep unbound model identifiers.
          if(!scope)row.rows=[]
          delete row.lastGood
        }
      })
      announceOffers(e)
      if(providers.length)e.save()
    }).finally(() => {
      this.pending = null
    })
    return this.pending
  }
}

// Only catalog metadata is retained here. A failed lookup never proves removal.
import { createHash } from 'node:crypto'
import { rolesFor, routeForRole } from './public/roles.mjs'
import { capacity, catalogOwner } from './resources.mjs'
const fingerprint = x => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const hour = 3600000
const commands = { Claude:'claude', Codex:'codex', Antigravity:'agy' }
const version = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/
function newer(a,b){
  for(let i=0;i<3;i++){
    const d=Number(a.split('.')[i]||0)-Number(b.split('.')[i]||0)
    if(d)return d>0
  }
  return false
}
export async function providerHealth(provider){
  const platform=process.platform==='win32'?'windows':process.platform
  const arch=process.arch==='x64'?'amd64':process.arch
  const url=provider==='Antigravity'
    ? 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/'+platform+'_'+arch+'.json'
    : 'https://registry.npmjs.org/'+(provider==='Claude'?'@anthropic-ai/claude-code':'@openai/codex')+'/latest'
  let installed,latest
  try {
    const output=await execute(commands[provider],['--version'],'',tmpdir(),6000)
    installed=output.match(/^(?:codex-cli |agy )?v?(\d+\.\d+\.\d+)(?:\s|$)/)?.[1]
    if(!installed||!version.test(installed))return {}
    const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(6000)})
    if(res.ok){
      const v=(await res.json()).version
      if(typeof v==='string'&&version.test(v))latest=v
    }
  }catch{}
  return {installed,latest,update:!!(latest&&installed&&newer(latest,installed))}
}
function notify(e,title,message,offer){
  const s=e.s
  e.log(title,message,'',true)
  s.activity[0].modelScout=true
  s.chat.push({by:'chief',modelScout:true,offer,time:Date.now(),message})
}
export function recordCatalog(e,k,list,health,now=Date.now()){
  if(e.ownerReviewOnly||!list?.length)return
  const s=e.s, db=s.modelScout??={providers:{},asked:[],dismissed:[]}
  const prev=db.providers[k]
  const events=[],rows=[]
  for(const m of list){
    const old=prev?.rows.find(x=>x.id===m.id)
    const signature=fingerprint([m.name,!!m.default,[...(m.efforts||[])].sort(),...(m.deprecated?[true]:[])])
    const change=!prev?'':!old?'New':old.retired?'Back':old.signature!==signature?'Updated':''
    if(change)events.push((m.deprecated?'Being phased out':change)+' · '+m.id)
    rows.push({id:m.id,signature,since:change?now:old?.since||0})
  }
  for(const x of prev?.rows||[]){
    if(rows.some(m=>m.id===x.id))continue
    const missing=x.missing??now
    const retired=x.retired||now-missing>=hour/2
    if(!x.retired&&retired)events.push('No longer listed · '+x.id)
    rows.push({...x,missing,retired})
  }
  const lastGood=list.map(m=>({id:m.id,name:String(m.name||m.id).slice(0,140),default:!!m.default,
    ...(Array.isArray(m.efforts)?{efforts:m.efforts.filter(validEffort)}:{}),...(m.deprecated===true?{deprecated:true}:{})}))
  db.providers[k]={rows,health,time:now,lastGood}
  if(events.length)notify(e,k+' model list changed',events.slice(0,8).join('\n')+
    '\nOpen Scouts to check availability. Your saved choices are unchanged.')
  // Version reminders describe this computer's software, independent of the model account.
  const notices=db.softwareNotices??={}
  if(health?.update&&health.latest&&notices[k]!==health.latest){
    notices[k]=health.latest
    notify(e,k+' software update',k+' '+health.latest+' is available. You have '+health.installed+'. Updating may reveal more models. Open Scouts for details.')
  }
}
function family(id){
  const m=id.match(/^(claude-(?:opus|sonnet|fable|haiku)|gpt|gemini)-(\d+)(?:[.-](\d+))?(-[a-z][a-z0-9-]*)?$/)
  return m&&{line:m[1]+(m[4]||''),version:m[2]+'.'+(m[3]||'0')}
}
const tasksByRole={Lead:'lead',Developer:'develop',Researcher:'research',Reviewer:'check',Security:'security',Deployment:'release',Chief:'chat'}
export const cortexDefaults={Claude:'claude-opus-5-5',Antigravity:'gemini-4-neon-high'}
export function modelOffers(e,now=Date.now()){
  const s=e.s, db=s.modelScout, data=e.monitor?.data
  if(!data||!db||e.ownerReviewOnly||s.settings.routing.mode==='local')return []
  const groups=new Map()
  function compare(k,id,role,agent,route){
    const task=tasksByRole[role], familyBefore=family(id)
    const live=data.catalog?.[k],stored=db.providers[k]
    if(stored?.scope!==live?.[catalogOwner]||live?.freshOnly||!familyBefore||!s.settings.enabled[k]||!stored||live?.status!=='Ready'||!Number.isFinite(live.time)||live.time>now||now-live.time>2*hour)return
    const last=model=>s.benchmarks.find(b=>b.provider===k&&(b.model||b.resolvedModel)===model)
    const score=(b,model)=>b?.status==='Scored'&&!unattributed(b)&&(!b.resolvedModel||b.resolvedModel===model)&&
      b.time<=now&&now-b.time<=720*hour&&Number.isFinite(b.scores?.[task])
    const before=last(id)
    if(!score(before,id)||before.time<(stored.rows.find(x=>x.id===id)?.since||0))return
    const choices=[]
    for(const m of live.models){
      if(m.deprecated)continue
      const next=family(m.id)
      if(!next||next.line!==familyBefore.line||!newer(next.version,familyBefore.version))continue
      const after=last(m.id)
      const row=stored.rows.find(x=>x.id===m.id)
      if(!row||row.missing||!score(after,m.id)||after.time<row.since||after.scores[task]!==1)continue
      if(route?.effort&&route.effort!=='auto'&&!m.efforts?.includes(route.effort))continue
      const q=capacity(s,data,k,m.id,now)
      if(q.state!=='Available'||!Number.isFinite(q.weekly)||!Number.isFinite(q.fiveHour))continue
      if(!agent&&Math.min(q.weekly,q.fiveHour)<=Math.max(30,s.settings.routing.reserve+10))continue
      const result=s.usage.findLast(u=>!unattributed(u)&&u.provider===k&&u.task===task&&
        (u.resolvedModel||u.model)===m.id&&(u.rating||typeof u.verdict==='boolean'))
      if(result&&(result.rating===-1||(!result.rating&&result.verdict===false)))continue
      choices.push({m,after,v:next.version})
    }
    const best=choices.sort((a,b)=>newer(a.v,b.v)?-1:1)[0]
    if(!best)return
    const to=best.m.id, key=JSON.stringify([k,id,to])
    if(!groups.has(key))groups.set(key,{provider:k,from:id,to,rows:[],tested:best.after.time,baseline:before.time})
    groups.get(key).rows.push({agent:agent?.id,name:agent?.name||'Cortex',role,
      automatic:!!agent&&!route.model,effort:route?.effort,allowSwitch:route?.allowSwitch!==false,
      old:before.scores[task],score:best.after.scores[task],signature:stored.rows.find(x=>x.id===to).signature})
  }
  for(const a of s.agents){
    if(a.connection)continue
    for(const role of rolesFor(a)){
      const r=routeForRole(a,role), k=r.provider
      const recent=!r.model&&s.usage.findLast(u=>!unattributed(u)&&u.valid&&u.time<=now&&now-u.time<=720*hour&&u.agent===a.id&&u.provider===k&&u.task===tasksByRole[role])
      const id=r.model||recent?.resolvedModel||recent?.model||data.catalog?.[k]?.models.find(m=>m.default)?.id
      if(id)compare(k,id,role,a,r)
    }
  }
  if(s.cortex?.enabled&&!s.cortex.locked&&s.settings.routing.mode==='cloud')
    for(const [k,id] of Object.entries(cortexDefaults))
      compare(k,s.cortex.picks?.[k]||id,k==='Claude'?'Reviewer':'Chief')
  return [...groups.values()].map(x=>({...x,id:fingerprint(x),
    decision:fingerprint([x.provider,x.from,x.to,x.rows])})).filter(x=>!db.dismissed.includes(x.decision))
}
export function announceOffers(e){
  const db=e.s.modelScout
  for(const o of modelOffers(e)){
    if(db.asked.includes(o.decision))continue
    db.asked=[o.decision,...db.asked].slice(0,100)
    const names=[...new Set(o.rows.map(r=>r.name))].join(', ')
    const tie=o.rows.every(r=>r.old===r.score)
    notify(e,'Model comparison ready',e.s.settings.name+', '+o.to+' is available on '+o.provider+
      '. I compared its practice results with '+o.from+'. '+
      (tie?'Both passed the same role checks. Would you like to try the newer model for ':
       'The new model did better on some role checks. I recommend trying it for ')+names+'?',o.id)
  }
}
export function decideOffer(e,b){
  const s=e.s, db=s.modelScout
  const offer=modelOffers(e).find(o=>o.id===b.offer)
  if(!offer)throw Error('This comparison changed. Reopen Scouts for the latest results.')
  if(s.active.length||s.queue.length)throw Error('Wait for the team to finish before making this decision.')
  if(b.choice==='keep'){
    db.dismissed=[offer.decision,...db.dismissed].slice(0,100)
    return
  }
  if(b.choice!=='apply')throw Error('Choose whether to apply these changes.')
  for(const row of offer.rows){
    if(!row.agent){
      s.cortex.picks??={}
      s.cortex.picks[offer.provider]=offer.to
    }else e.action({action:'pickModel',agent:row.agent,role:row.role==='Chief'?undefined:row.role,
      model:offer.to,provider:offer.provider,effort:row.effort,allowSwitch:row.allowSwitch})
  }
  db.dismissed=[offer.decision,...db.dismissed].slice(0,100)
  notify(e,'Model choices saved','I switched '+offer.rows.map(r=>r.name+' ('+r.role+')').join(', ')+' to '+offer.to+' for future work.')
}
