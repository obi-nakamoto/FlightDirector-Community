// Only local, explicitly approved advice can follow an assignment.
// Sharing outside the project retains its original named-recipient checks.
import {appVersion} from './improvements.mjs'
import {randomUUID,createHash} from 'node:crypto'
import {rolesFor} from './public/roles.mjs'
import {capacity} from './resources.mjs'

const stages = ['lead','research','develop','check','security','signoff','triage']
const roles = ['Lead','Researcher','Developer']
const day = 86400000
const ensure=(ok,reason)=>{if(!ok)throw Error(reason)}
const normal=p=>p&&!p.self&&!p.improvement&&!p.auditOnly
export function successor(n,p,a,role) {
  return !!(normal(p)&&p.id===n.project&&!p.shelved&&n.approval&&n.follow===n.approval&&
    n.status==='approved'&&roles.includes(role)&&n.team.some(t=>t.role===role)&&
    p.team[role]===a.id&&rolesFor(a).includes(role)&&a.role!=='Chief'&&
    a.id!==n.author&&a.id!==p.team.Reviewer&&
    !Object.entries(p.team).some(([k,id])=>k.startsWith('Security')&&id===a.id))
}
export function follow(s,n,p,b,verified,history) {
  ensure((b.op==='unfollow'||(normal(p)&&!s.queue.length&&!s.active.length))&&n.status==='approved'&&n.approval,
    'Wait for the team to finish and reopen this approved lesson.')
  if(b.op==='follow'){
    ensure(!n.follow&&verified(p,n)&&!p.shelved,'Check the original evidence first.')
    n.follow=n.approval
    history(n,'Approved for future assignments on this project')
  }else{
    ensure(n.follow,'Handoffs are already off.')
    delete n.follow
    history(n,'Stopped future handoffs')
  }
}

// Restored text is inert. Rebuild identity and proof from LOCAL records.
// No access grant, vote, assignment or approval is read from the archive.
export function recover(s,rows,history){
  const c=s.cortex
  ensure(c.enabled&&!c.locked&&!s.queue.length&&!s.active.length,'Turn on Cortex and wait until the team is idle.')
  ensure(Array.isArray(rows)&&rows.length>0&&rows.length<=500,'Choose a valid lesson backup.')
  const recovered=[]
  for(const x of rows){
    if(!x||typeof x.text!=='string'||!x.text.trim()||Buffer.byteLength(x.text)>600)continue
    const p=s.projects.find(p=>p.id===x.project)
    if(!normal(p)||p.shelved||!p.checked||p.checked!==x.signed||p.cycle!==x.cycle)continue
    const last=k=>p.steps.findLast(t=>t.kind===k&&t.cycle===p.cycle)
    const review=last('check'),lead=last('signoff'),dev=last('develop')
    if(!review?.agent||!lead?.agent||!dev?.agent||!review.pass||!review.coverage?.length||!lead?.pass||lead.signed!==p.checked||
        !lead.verification?.length||!dev?.sourceHash||!review.call||!lead.call||
        new Set([review.agent,lead.agent,dev.agent]).size!==3||
        review.call!==x.review||lead.call!==x.lead)continue
    if([...c.notes,...recovered].some(n=>n.project===p.id&&n.cycle===p.cycle))continue
    const team=['lead','research','develop'].flatMap((k,i)=>last(k)?.agent?[{role:roles[i],agent:last(k).agent}]:[])
    const n={id:randomUUID(),project:p.id,cycle:p.cycle,signed:p.checked,
      author:review.agent,review:review.call,lead:lead.call,source:dev.sourceHash,team,
      text:x.text.trim(),created:Date.now(),version:0,status:'draft',manual:true,
      grants:[],votes:[],history:[],hold:'Restored for your review. Check the wording before requesting both checks.'}
    history(n,'Restored as an inactive draft')
    recovered.push(n)
  }
  ensure(recovered.length,'No matching new lessons. Restore the same verified projects first. Existing and retired lessons stay unchanged.')
  c.notes.unshift(...recovered)
  return recovered.length
}

// Compare two small scheduling rules against later, unseen blocked cycles.
// They select an investigation topic only. Neither can change checks or rights.
function predict(rows,size){
  const recent=rows.filter(r=>r.kind!=='pass').slice(-size)
  const count=new Map()
  for(const r of recent)count.set(r.kind,(count.get(r.kind)||0)+1)
  return recent.reverse().sort((a,b)=>count.get(b.kind)-count.get(a.kind))[0]?.kind
}
export function scores(rows){
  let recent=0,usual=0,tests=0
  for(let i=4;i<rows.length;i++){
    if(rows[i].kind==='pass')continue
    const before=rows.slice(0,i)
    const a=predict(before,12),b=predict(before,3)
    if(!a||a===b)continue
    tests++
    if(a===rows[i].kind)usual++
    if(b===rows[i].kind)recent++
  }
  return {tests,recent,usual,window:tests>=4&&recent>=usual+2?3:12}
}
function update(r){
  const window=r.score?.window
  r.score=scores(r.rows)
  if(window&&window!==r.score.window)
    r.changes=[{time:Date.now(),...r.score},...r.changes].slice(0,20)
}
export function forgetProject(s,id){
  const c=s.cortex
  if(!c)return
  removeOutcomes(c,id)
  const gone=new Set(c.notes.filter(n=>n.project===id).map(n=>n.id))
  c.notes=c.notes.filter(n=>!gone.has(n.id))
  c.events=c.events.filter(x=>x.project!==id)
  c.recalls=c.recalls.filter(x=>x.project!==id&&!x.items.some(i=>gone.has(i.note)))
  for(const n of c.notes){
    n.grants=n.grants.filter(g=>g.target!==id)
    n.history=n.history.filter(h=>h.target!==id)
  }
}
// Keep observations local. Only fixed vocabulary and counts may enter a brief.
const causes={
  supplement:'Independent acceptance withheld',security:'Security findings need review',restart:'Interrupted by restart',advice:'Advice changed',
  repairs:'Repair limit reached', repeat:'Same revision rejected again',
  evidence:'Reviewer needs different evidence', format:'Reply could not be used',
  other:'Same unclassified stop', step:'Step stopped',
  tests:'Browser checks found issues', external:'Service or connection problem',
  release:'Release review stopped',hold:'Private file needs review',setup:'Setup or access needed', limit:'Usage limit', stopped:'Work stopped by request',
  timeout:'Model timed out'
}
const actionable=['supplement','security','repairs','repeat','evidence','format','other','step']
function signal(p,attempt){
  const error=String(p.error||'')
  // A service error cannot assert a workflow verdict. For completed checks,
  // use FD's recorded stop reason before interpreting supporting details.
  // Before a call there is no new usage record. Never infer a workflow
  // defect from a credential, routing or setup error or a previous attempt.
  if(error.startsWith('Security hold ·'))return 'hold'
  if(attempt==='Preparing')return 'setup'
  if(attempt==='Interrupted'||error.startsWith('Interrupted by restart.'))return 'restart'
  if(attempt==='Advice changed'||error.startsWith('Advice changed.'))return 'advice'
  if(attempt==='Stopped')return 'stopped'
  if(attempt==='Model timed out')return 'timeout'
  if(attempt==='Browser unavailable')return 'setup'
  if(attempt==='Invalid response')return 'format'
  if(attempt==='Call failed')return 'external'
  if(error.startsWith('Independent acceptance withheld ·'))return 'supplement'
  if(error.startsWith('Security review stopped this release.'))return 'security'
  if(error.startsWith('Repair limit reached.'))return 'repairs'
  if(error.startsWith('Review stopped because the same revision'))return 'repeat'
  if(error.startsWith('The reviewer already has the recorded browser results'))return 'evidence'
  if(/cancelled|canceled|by request|user stopped/i.test(error))return 'stopped'
  if(/\b(?:quota|usage limits?|rate limits?|reserve|allowance|HTTP 429)\b/i.test(error))return 'limit'
  if(/timed? out|timeout/i.test(error))return 'timeout'
  if(/sign in|login required|permission|not installed|access denied|unauthorized/i.test(error))return 'setup'
  if(/\b(?:network|connection|provider|service unavailable|offline|ECONN\w*|ENOTFOUND)\b/i.test(error))return 'external'
  if(attempt==='Browser tests found issues')return 'tests'
  return error?'other':'step'
}
function measure(s,p){
  // Resuming an older cycle cannot recover untagged attempts from before
  // the upgrade. Preserve its stop signals but omit it from comparisons.
  if(p.measuredCycle!==p.cycle)return {version:appVersion,calls:null}
  const calls=s.usage.filter(u=>u.project===p.id&&u.cycle===p.cycle&&stages.includes(u.kind))
  return {version:appVersion,calls:calls.length,changes:calls.filter(u=>u.providerChange).length,repairs:new Set(calls.map(u=>u.repair).filter(x=>x>0)).size,
    interrupted:calls.filter(u=>['Call failed','Stopped','Model timed out','Invalid response','Interrupted','Advice changed'].includes(u.outcome)).length}
}
const groupKey=x=>JSON.stringify([x.kind,x.cause,x.signature])
function patterns(c,now,automatic=false){
  const groups=new Map(),r=c.progress
  for(const x of r?.rows||[]){
    if(x.resolved||x.time<now-30*day||x.time>now||!stages.includes(x.kind)||
      !actionable.includes(x.cause)||x.handled||automatic&&x.seq<=(c.since||0))continue
    const key=groupKey(x)
    if(x.dismissed&&x.dismissed!==key)continue
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(x)
  }
  const list=[]
  for(const rows of groups.values()){
    const last=rows.at(-1)
    if(rows.length<2||last.dismissed)continue
    list.push({rows,kind:last.kind,cause:last.cause,count:rows.length,
      token:createHash('sha256').update(JSON.stringify([c.epoch,last.kind,last.cause,rows.map(x=>[x.seq,x.time,x.project,x.signature,x.change])])).digest('hex'),rooms:new Set(rows.map(x=>x.project)).size})
  }
  return list.sort((a,b)=>b.count-a.count||b.rows.at(-1).seq-a.rows.at(-1).seq)
}
// Compare adjacent groups from one room. Never fill missing history with zeros.
function comparison(rows){
  const byProject=new Map()
  for(const row of rows){
    if(!byProject.has(row.project))byProject.set(row.project,[])
    byProject.get(row.project).push(row)
  }
  const group=[...byProject.values()].filter(x=>x.length>=6).sort((a,b)=>b.at(-1).seq-a.at(-1).seq)[0]
  if(!group)return
  function sample(items){
    return {calls:items.reduce((n,x)=>n+x.calls,0),repairs:items.reduce((n,x)=>n+x.repairs,0),
      passed:items.filter(x=>x.kind==='pass'||x.resolved).length,versions:[...new Set(items.map(x=>x.version))]}
  }
  return {project:group[0].project,earlier:sample(group.slice(-6,-3)),recent:sample(group.slice(-3))}
}
export function insights(s,now=Date.now()){
  const c=s.cortex
  if(!c?.enabled||c.locked)return
  const rows=(c.progress?.rows||[]).filter(x=>x.version&&Number.isSafeInteger(x.calls))
  const stops=Object.keys(causes).map(code=>({label:causes[code],count:rows.filter(x=>x.cause===code&&!x.resolved).length})).filter(x=>x.count)
  const tips=c.recalls.flatMap(x=>x.items)
  const analyst=s.agents.find(x=>x.id===s.staffing?.security)
  return {partial:(c.progress?.rows||[]).filter(x=>x.calls===null).length,cycles:rows.length,comparison:comparison(rows),stops,
    changes:rows.reduce((n,x)=>n+x.changes,0),calls:rows.reduce((n,x)=>n+x.calls,0),interrupted:rows.reduce((n,x)=>n+x.interrupted,0),
    repairs:rows.filter(x=>x.repairs>=2).length,publish:rows.filter(x=>x.publishFailed).length,release:rows.filter(x=>x.releaseStopped).length,
    long:s.active.filter(j=>now-j.started>=3600000&&normal(s.projects.find(p=>p.id===j.project))).length,
    waiting:s.queue.filter(j=>j.waiting&&normal(s.projects.find(p=>p.id===j.project))).length,
    unused:!!analyst&&!analyst.runs,probes:s.usage.filter(x=>x.kind==='probe'&&x.time>=now-30*day&&['Call failed','Invalid response','Model timed out'].includes(x.outcome)).length,
    helped:tips.filter(i=>i.rating==='helped').length,missed:tips.filter(i=>i.rating==='missed').length,
    patterns:patterns(c,now).map(({kind,cause,count,token,rooms})=>({kind,label:causes[cause],count,token,rooms}))}
}
export function outcome(s,p,kind,job,preparing=false){
  const c=s.cortex
  if(!c?.enabled||c.locked||!normal(p)||!p.cycle||!s.projects.includes(p)||
    !(kind==='pass'||kind==='publish'||kind==='release'||stages.includes(kind)))return
  const r=c.progress??={rows:[],changes:[],runs:[],seq:0}
  // A retry of one blocked cycle is not a second independent failure.
  const old=r.rows.find(x=>x.project===p.id&&x.cycle===p.cycle)
  if(kind==='release'){
    if(old?.version)old.releaseStopped=true
    if(!p.deploy)return
  }
  if(kind==='publish'){if(old?.version)old.publishFailed=true;return}
  const cause=kind==='pass'?undefined:kind==='release'?'release':signal(p,preparing?'Preparing':job&&s.usage.findLast(u=>u.job===job&&u.project===p.id)?.outcome)
  // Unclassified failures can only match the identical message inside one project.
  const signature=cause==='other'?createHash('sha256').update(JSON.stringify([p.id,p.error])).digest('hex'):undefined
  const rejected=kind==='release'||p.steps.some(x=>x.cycle===p.cycle&&x.kind==='release'&&x.pass===false)
  if(old){
    if(rejected)old.releaseStopped=true
    if(kind==='pass')old.resolved=true
    if(old.version){
      Object.assign(old,measure(s,p))
      // Keep one vote per cycle. A retry cannot renew consent, bypass a
      // dismissal or recycle evidence already used by an investigation.
      if(!old.resolved&&old.kind!=='pass'&&(old.kind!==kind||old.cause!==cause||old.signature!==signature)){
        Object.assign(old,{kind,cause,signature,time:Date.now(),change:(old.change||0)+1})
        update(r)
      }
    }
    return
  }
  // Keep one high-water mark per project even after the rolling history fills.
  const last=r.lastCycles??=[]
  const prior=last.find(x=>x.project===p.id)
  if(prior&&prior.cycle>=p.cycle)return
  if(prior)prior.cycle=p.cycle
  else last.push({project:p.id,cycle:p.cycle})
  r.rows.push({seq:++r.seq,project:p.id,cycle:p.cycle,kind,time:Date.now(),cause,signature,releaseStopped:rejected,...measure(s,p)})
  if(r.rows.length>80)r.rows.shift()
  update(r)
}
export function removeOutcomes(c,id){
  const r=c.progress
  if(!r)return
  r.rows=r.rows.filter(x=>x.project!==id)
  r.runs=r.runs.filter(x=>x.project!==id)
  r.lastCycles=(r.lastCycles||[]).filter(x=>x.project!==id)
  r.changes=[]
  r.score=scores(r.rows)
}
export function setAdaptive(s,b){
  const c=s.cortex
  ensure(c.enabled&&!c.locked&&(b.op==='stopAdaptive'||!s.queue.length&&!s.active.length),'Wait for an idle team with Cortex on.')
  ensure((c.adaptive||false)===(b.op==='stopAdaptive'),'Reopen Memory to review the current setting.')
  c.adaptive=b.op==='adaptive'
  // Older opt-ins allowed only the step and count. Never infer broader consent on upgrade.
  c.sharePatternLabel=c.adaptive&&b.labelConsent==='problem-v1'
  if(c.adaptive)c.since=c.progress?.seq||0
}
function selectPattern(c,now){
  const r=c?.progress
  if(!c?.adaptive||!r?.rows.length||now-(r.last||0)<7*day)return
  const groups=patterns(c,now,true)
  const recent=groups.flatMap(g=>g.rows).sort((a,b)=>a.seq-b.seq).slice(-r.score.window)
  const preferred=predict(recent,r.score.window)
  return groups.find(g=>g.kind===preferred&&g.rows.filter(x=>recent.includes(x)).length>=2)||groups[0]
}
export function topic(c,now){return selectPattern(c,now)?.kind}
export function investigate(e,b){
  const c=e.s.cortex,now=Date.now()
  ensure(c?.enabled&&!c.locked&&!e.ownerReviewOnly,'Open Self-Improvement with Cortex on.')
  const group=patterns(c,now).find(g=>g.token===b.pattern)
  ensure(group,'This pattern changed. Reopen Self-Improvement.')
  if(b.op==='dismissPattern'){for(const row of group.rows)row.dismissed=groupKey(row);return}
  ensure(b.op==='investigate'&&b.confirm==='local','Confirm a local investigation first.')
  ensure(now-(c.progress.last||0)>=7*day,'Wait seven days between investigations.')
  const s=e.s
  ensure(!s.queue.length&&!s.active.length,'Wait for the team to finish its current work.')
  ensure(!s.projects.some(p=>p.self&&!p.shelved&&p.status!=='Complete'),'Finish or shelve the open improvement first.')
  ensure(s.settings.routing.mode==='cloud'&&!s.settings.routing.allowUnknown,'Use cloud-only routing and require known balances in Usage.')
  ensure(!e.chief.connection&&!Object.values(e.team()).some(id=>s.agents.find(a=>a.id===id)?.connection),'Check Agents. This investigation needs the chief and team on cloud subscriptions, without local or hosted connections.')
  const key=autoReview(e,now,group.token)
  ensure(key,'Wait for fresh weekly and five-hour balances above the safety margin. Check Usage.')
  return key
}
export function autoReview(e,now=Date.now(),token){
  const s=e.s,c=s.cortex
  if(e.ownerReviewOnly||!c?.enabled||c.locked||(!token&&!c.adaptive)||s.queue.length||s.active.length||
    s.settings.routing.mode!=='cloud'||s.settings.routing.allowUnknown||
    s.projects.some(p=>p.self&&!p.shelved&&p.status!=='Complete'))return
  if(now-(c.progress?.last||0)<7*day)return
  const group=token?patterns(c,now).find(g=>g.token===token):selectPattern(c,now)
  if(!group)return
  const {kind,count,cause,rows}=group
  const r=c.progress
  const keys=Object.keys(s.settings.enabled).filter(k=>k!=='Ollama'&&s.settings.enabled[k])
  const floor=Math.max(30,s.settings.routing.reserve+10)
  // Check again per model at dispatch. An unrelated weekly-only account must not block eligible accounts.
  if(!keys.length||!keys.some(k=>{
    const q=capacity(s,e.monitor?.data||{},k,'',now)
    return q.state==='Available'&&q.weekly>floor&&q.fiveHour>floor&&q.left>floor
  }))return
  const team=e.team()
  if(Object.values(team).some(id=>s.agents.find(a=>a.id===id)?.connection)||e.chief.connection)return
  const before={projects:s.projects,queue:s.queue,activity:s.activity,progress:r,since:c.since}
  try{
    s.projects=s.projects.slice();s.queue=[];s.activity=s.activity.slice()
    const key=e.action({action:'improve',brief:
      'Investigate a repeated Flight Director workflow problem at stage '+kind+(token||c.sharePatternLabel===true?' · '+causes[cause]:'')+' ('+count+
      ' blocked cycles). This is a signal, not proof of a software defect. Reproduce with synthetic data only. Compare before and after on an additional unseen case. If not reproducible report insufficient evidence. Otherwise make one minimal fix with a regression test. Preserve all independent checks, privacy, routing, budgets and approval controls. Keep the proposal local.'})
    const p=s.projects.find(p=>p.id===key)
    ensure(p.self&&!p.deploy&&p.improvement&&!p.improvement.review,'Invalid improvement copy')
    p.improvement.adaptive=true
    p.name='Flight Director · Investigate '+kind+' delays'
    c.progress={...r,rows:r.rows.map(x=>rows.includes(x)?{...x,handled:true}:x),last:now,runs:[{project:key,time:now,kind,cause,count,seq:r.seq,window:r.score.window},...r.runs].slice(0,20)}
    e.start(p)
    if(!token)e.save()
    return key
  }catch(err){
    s.projects=before.projects;s.queue=before.queue;s.activity=before.activity
    c.progress=before.progress;c.since=before.since
    throw err
  }
}
// Preserve existing scheduled reviews unless the owner selected adaptive timing.
export function scheduled(e,p){
  if(e.s.cortex?.enabled&&e.s.cortex.adaptive)return
        if (!e.ownerReviewOnly && !p.self && !p.auditOnly && e.s.settings.automatic) {
          e.s.improvementCount = (e.s.improvementCount || 0) + 1
          if (e.s.improvementCount >= 5) {
            e.s.improvementCount = 0
            const outcomes = e.s.agents.map((a) => ({
              roles: rolesFor(a),
              calls: a.runs,
              issues: a.failures,
            }))
            const recent = e.s.projects
              .filter((x) => !x.self)
              .slice(0, 8)
              .map((x) => ({
                cycles: x.cycle,
                repairs: x.round,
                steps: x.steps.map((step) => step.kind).slice(-12),
              }))
            const key = e.action({
              action: 'improve',
              brief:
                'Automatic review. Use these workflow outcomes to identify a bottleneck or reliability problem. Implement one small measurable change and add a regression test. Do not change quota, approval, or isolation controls. Metrics ' +
                JSON.stringify({ outcomes, recent }),
            })
            const copy = e.s.projects.find(p => p.id === key)
            copy.name =
              'Flight Director · Automatic review ' +
              new Date().toISOString().slice(0, 10)
            e.start(copy)
          }
        }
}
