// A lead may divide one development handoff, never review or publication.
// Private drafts live only in this process. A restart cannot partially commit them.
import {randomUUID,createHash} from 'node:crypto'
import {rolesFor,routeForRole} from './public/roles.mjs'
import {chiefNote} from './lead.mjs'
import {screen} from './security.mjs'
const drafts=new WeakMap()
const ordinary=p=>!p.self&&!p.improvement&&!p.auditOnly&&!p.deploy&&!p.writing&&!p.securityHold&&!p.pendingGithub&&p.delivery?.state!=='waiting'
const member=(s,id)=>s.agents.find(a=>a.id===id)
const dev=a=>a&&a.role!=='Chief'&&rolesFor(a).includes('Developer')
function available(s,p){
  const assigned=Object.values(p.team)
  const main=p.team.Developer
  if(!ordinary(p)||!dev(member(s,main))||assigned.filter(id=>id===main).length!==1)return []
  return s.agents.filter(a=>dev(a)&&!assigned.includes(a.id)&&
    s.settings.enabled[routeForRole(a,'Developer').provider]===true&&!a.connection)
}
export function propose(s,p,choice){
  if(!ordinary(p)||!choice||choice==='solo')return
  let helpers=available(s,p)
  if(!['auto','team'].includes(choice))helpers=helpers.filter(a=>a.id===choice)
  helpers.sort((a,b)=>Number(s.active.some(j=>j.agent===a.id))-Number(s.active.some(j=>j.agent===b.id)))
  if(!helpers.length){
    if(choice!=='auto')chiefNote(p,'I could not assign another available developer. I’ll keep this with one developer.')
    return
  }
  p.crew={cycle:p.cycle,phase:'planning',requested:choice!=='auto',
    ids:[p.team.Developer,...helpers.slice(0,2).map(a=>a.id)]}
}
function valid(s,p,c){
  return c?.cycle===p.cycle&&p.team.Developer===c.ids[0]&&new Set(c.ids).size===c.ids.length&&
    c.ids.length>=2&&c.ids.length<=3&&c.ids.slice(1).every(id=>available(s,p).some(a=>a.id===id))
}
export function instructions(p,job,context){
  const c=p?.crew
  if(!c)return ''
  if(job.kind==='lead'&&c.phase==='planning'){
    return ' '+(c.requested?'The user requests multiple developers.':'Use a single developer for small tasks.')+
      ' Keep the normal assignments and criteria. If this work can be safely divided, also return workstreams, an array of 2 to '+c.ids.length+
      ' objects {"task":"specific outcome and shared interface","paths":["exact/file.js"]}. Each developer must be able to finish independently from the same starting files. Each path belongs to only one person. If coupled or uncertain, omit workstreams.'
  }
  if(job.group){
    const part=c.parts.find(t=>t.agent===job.agent)
    context.assignment=part.task
    context.division=c.parts.map(({task,paths})=>({task,paths}))
    context.editablePaths=part.paths
    return ' Complete only your assigned part. Use the shared interface in the plan. Return a complete files list for your changes restricted to editablePaths. No checkpoints or requests for more files. Report an incomplete assignment if unsafe.'
  }
  if(c.phase==='joined'&&['check','security','signoff'].includes(job.kind))
    return ' Verify the combined changes and interactions between developers independently.'
  return ''
}
function solo(p){
  p.crew.phase='solo'
  chiefNote(p,'I’m keeping this with one developer. The work needs a shared edit, more context or a different team.')
}
export function divide(s,p,streams,fileName){
  const c=p.crew
  if(c?.phase!=='planning')return
  if(!valid(s,p,c)||!Array.isArray(streams)||streams.length<2||streams.length>c.ids.length)return solo(p)
  const seen=new Set(),existing=new Map(Object.keys(p.files).map(path=>[path.toLowerCase(),path]))
  const parts=[]
  for(const item of streams){
    if(typeof item?.task!=='string'||!item.task.trim()||item.task.length>700||
       !Array.isArray(item.paths)||!item.paths.length||item.paths.length>16)return solo(p)
    for(const path of item.paths){
      try{fileName(path)}catch{return solo(p)}
      const key=path.toLowerCase()
      if(seen.has(key)||key==='handoff.md'||existing.has(key)&&existing.get(key)!==path)return solo(p)
      if([...seen,...existing.keys()].some(k=>k.startsWith(key+'/')||key.startsWith(k+'/')))return solo(p)
      seen.add(key)
    }
    parts.push({agent:c.ids[parts.length],task:item.task.trim(),paths:item.paths,state:'Assigned'})
  }
  c.ids=c.ids.slice(0,parts.length)
  c.parts=parts
  c.phase='planned'
}
const stamp=p=>createHash('sha256').update(JSON.stringify([p.id,p.cycle,p.brief,p.files,p.acceptance,p.team,
  p.crew.parts.map(({agent,task,paths})=>[agent,task,paths])])).digest('hex')
export function dispatch(e,p,view){
  const c=p.crew
  if(c?.phase!=='planned')return false
  if(!valid(e.s,p,c)||p.round||p.reading||p.pageReview||p.credentialRetry||
    c.parts.some(part=>{
      const v=view(p,[],{kind:'develop',agent:part.agent})
      return v.batch?.more||part.paths.some(path=>Object.hasOwn(p.files,path)&&!Object.hasOwn(v.files,path))
    })){
    solo(p)
    return false
  }
  c.phase='working'
  c.group=randomUUID()
  drafts.set(p,{group:c.group,stamp:stamp(p),results:new Map()})
  for(const part of c.parts)e.enqueue({project:p.id,kind:'develop',agent:part.agent,group:c.group})
  const names=new Intl.ListFormat('en').format(c.ids.map(id=>member(e.s,id).name))
  chiefNote(p,member(e.s,p.team.Lead).name+' divided the work between '+names+'. I’ll bring their changes together for one independent review.')
  e.log('Development assignments',names,p.id)
  return true
}
export function current(s,p,j){
  const c=p?.crew,d=drafts.get(p)
  return j.kind==='develop'&&d&&d.group===j.group&&c?.phase==='working'&&c.group===j.group&&valid(s,p,c)&&
    c.ids.includes(j.agent)&&!d.results.has(j.agent)&&d.stamp===stamp(p)
}
export function discard(e,p){
  if(p.crew?.phase!=='working')return
  for(const j of e.s.active)if(j.project===p.id&&j.group)e.cancel(j)
  e.s.queue=e.s.queue.filter(j=>j.project!==p.id||!j.group)
  for(const x of drafts.get(p)?.results.values()||[])x.u.outcome='Uncombined changes discarded'
  drafts.delete(p)
  p.crew.phase='stopped'
  for(const t of p.crew.parts)t.state='Discarded'
  chiefNote(p,'I set aside the unfinished changes. Your starting files are safe. Resume to retry with one developer.')
}
export async function collect(e,p,j,a,r,signal,u,provider,checkMemory,apply){
  if(!current(e.s,p,j)||j.agent!==a.id||!u.id)throw Error('The team or starting files changed. Resume for a fresh check.')
  const c=p.crew,d=drafts.get(p),part=c.parts.find(t=>t.agent===a.id)
  if(r.pass===false||r.skipped||r.continueDevelopment||r.readFiles!==undefined||
     !Array.isArray(r.files)||!r.files.length||r.files.some(f=>!part.paths.includes(f?.path)))
    throw Error('A developer could not finish within the agreed files. Resume with one developer.')
  const changed=apply(p.files,r.files,false,true)
  try{screen(p,changed)}catch(err){
    p.credentialRetry='The proposed edit was discarded. Use credentials supplied at runtime. '+err.message
    throw err
  }
  if(!part.paths.some(path=>p.files[path]!==changed[path]))throw Error('A developer returned no changes. Resume with one developer.')
  d.results.set(a.id,{r,a,u,provider,checkMemory})
  u.outcome='Waiting for teammates'
  part.state='Ready to combine'
  if(d.results.size!==c.ids.length)return
  const all=c.ids.map(id=>d.results.get(id)),first=all[0]
  signal.throwIfAborted()
  for(const item of all)item.checkMemory()
  const result={files:all.flatMap(x=>x.r.files),summary:all.map(x=>x.a.name+' — '+x.r.summary.slice(0,2000)).join('\n')}
  // The normal developer gate validates the whole submission and queues exactly one check.
  await e.progress(p,'develop',first.a,result,signal,first.u,first.provider,checkMemory)
  const contributors=all.map(x=>({agent:x.a.id,call:x.u.id,paths:[...new Set(x.r.files.map(f=>f.path))]}))
  p.steps.at(-1).contributors=contributors
  p.pendingReview.calls=contributors.map(x=>x.call)
  for(const item of all)item.u.outcome='Awaiting review'
  for(const t of c.parts)t.state='Combined'
  c.phase='joined'
  drafts.delete(p)
}
