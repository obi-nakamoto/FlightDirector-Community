import {requestText} from './lead.mjs'
// Local staffing only. Nothing here may start a job, enroll a provider or publish.
import {createHash,randomUUID} from 'node:crypto'
import {capacity,freshFor} from './resources.mjs'
import {rolesFor,projectRoles as roles,routeForRole} from './public/roles.mjs'
import {analysts,staff} from './security.mjs'
const styles={
  Chief:['ATLAS','Ask one clear question at a time. Turn the idea into a goal, explain tradeoffs and protect the user’s budget.'],
  Lead:['TARS','Break goals into small assignments. Name who owns each one and check the evidence before signing off.'],
  Researcher:['HAL','Be curious and skeptical. Separate facts from guesses, cite evidence and name the cheapest way to check uncertainty.'],
  Developer:['CASE','Build the smallest useful change. Keep existing work safe and leave clear steps to try it.'],
  Reviewer:['KIPP','Test like a first-time user. Try edge cases independently and return exact steps for each problem.'],
  Security:['PLEX','Check privacy, access and dependencies. Describe risks without exposing secrets and verify serious fixes independently.'],
  Deployment:['FIN','Check the destination, backups and recovery plan. Explain downtime and wait for explicit approval before publishing.']
}
const prior={Chief:'Atlas',Lead:'Nova',Researcher:'Sage',Developer:'Forge',Reviewer:'Iris',Deployment:'Relay',Security:'Vale'}
export function firstTeam(newAgent){
  return ['Chief','Lead','Researcher','Developer','Reviewer','Deployment'].map(role=>{
    const [name,personality]=styles[role]
    return {...newAgent(name,role,({Researcher:'Antigravity',Reviewer:'Claude'})[role]),personality}
  })
}
export function emptyProfiles(s){
  return s.agents.filter(a=>!a.personality&&Object.hasOwn(styles,a.role)&&
    [prior[a.role],styles[a.role][0]].includes(a.name)).map(a=>({id:a.id,role:a.role,name:a.name,text:styles[a.role][1]}))
}
export function fillProfiles(e,b){
  const s=e.s,rows=emptyProfiles(s)
  if(e.ownerReviewOnly||s.active.length||s.queue.length||!rows.length||
     b.confirm!=='fill'||b.key!==hash(rows))throw Error('Wait for the team to finish, then reopen the preview.')
  s.agents=s.agents.map(a=>rows.some(r=>r.id===a.id)?{...a,personality:styles[a.role][1]}:a)
}
export function profilePreview(e){
  const rows=emptyProfiles(e.s)
  if(rows.length&&!e.ownerReviewOnly)return {key:hash(rows),rows}
}
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const stamp=s=>hash(s.agents.map(({runs,failures,...a})=>a))
export function starters(s){
  s.staffing={starter:stamp(s)}
  return s
}
function services(e,initial=true){
  const {s,monitor:m}=e,r=s.settings.routing,now=Date.now()
  if(r.mode!=='cloud'||r.allowUnknown)return []
  return ['Codex','Claude','Antigravity'].flatMap(k=>{
    const last=s.usage.findLast(u=>u.kind==='probe'&&u.provider===k)
    const q=capacity(s,m?.data||{},k)
    if(!s.settings.enabled[k]||!m?.installed?.[k]||last?.outcome!=='Test passed'||
       !(last.time<=now&&(!initial||last.time>=now-freshFor))||q.state!=='Available'||
       !(q.left>r.reserve))return []
    return [{k,left:q.left}]
  }).sort((a,b)=>b.left-a.left).map(x=>x.k)
}
const has=(a,r)=>rolesFor(a).includes(r)
function profile(role,team,provider){
  const [base,personality]=styles[role]
  let name=base,i=1
  const names=new Set(team.map(a=>a.name.trim().toLowerCase()))
  while(names.has(name.toLowerCase()))name=base+' '+(++i)
  return {name,role,provider,personality}
}
// Match independent positions without using the same person twice.
function positions(pool,forced={}){
  const taken=new Map()
  function seat(role,seen){
    const ordered=pool.filter(a=>has(a,role)&&(!forced[role]||forced[role]===a.id))
      .sort((a,b)=>Number(b.role===role)-Number(a.role===role))
    for(const a of ordered){
      if(seen.has(a))continue
      seen.add(a)
      if(!taken.has(a)||seat(taken.get(a),seen)){
        taken.set(a,role)
        return true
      }
    }
  }
  const missing=['Lead','Developer','Reviewer'].filter(r=>!seat(r,new Set()))
  for(const role of ['Researcher','Deployment'])if(!pool.some(a=>has(a,role)))missing.push(role)
  return {missing,picks:Object.fromEntries(Array.from(taken,([a,r])=>[r,a.id]))}
}
export function staffingPlan(e){
  const s=e.s,auto=!!s.staffing?.auto
  const blocked=message=>({auto,message})
  if(e.ownerReviewOnly)return blocked('Use your regular workspace to manage the team.')
  if(auto)return {auto,key:hash(s.staffing)}
  if(s.active.length||s.queue.length)return blocked('Wait for the team to finish its current work.')
  if(s.settings.routing.mode!=='cloud'||s.settings.routing.allowUnknown)
    return blocked('Choose Cloud only in Settings and turn off work with unknown usage first.')
  const providers=services(e)
  if(!providers.length)return blocked('In Providers, turn on an AI service and test its connection. We need a recent successful test and a current balance above your reserve.')
  if(s.agents[0]?.role!=='Chief')return blocked('Restore your chief of staff before continuing.')
  const fresh=s.staffing?.starter===stamp(s)&&!s.projects.length&&!s.dreams.length&&!s.chat.length&&
    s.usage.every(u=>u.kind==='probe')
  const pristine=fresh&&s.agents.length===6&&s.agents.every(a=>a.name===styles[a.role]?.[0]&&a.personality===styles[a.role][1]&&!a.memory.length&&!a.model&&!a.connection)
  const roster=pristine?s.agents.map(({name,role,personality},i)=>({name,role,personality,provider:providers[i%providers.length]})):[]
  const add=[]
  for(const role of positions(s.agents).missing)
    add.push(profile(role,[...s.agents,...add],providers[add.length%providers.length]))
  if(pristine&&!s.agents.some(a=>has(a,'Security')))add.push(profile('Security',s.agents,providers[0]))
  const plan={auto,roster,add}
  return {...plan,key:hash([plan,stamp(s),s.staffing,s.settings.routing.revision])}
}
export function manageTeam(e,b,agent){
  const plan=staffingPlan(e),s=e.s
  if(!plan.key||b.key!==plan.key||b.mode!==(plan.auto?'manual':'auto'))
    throw Error(plan.message||'The team changed. Open the team preview again.')
  if(!plan.auto){
    const current=plan.roster.length?s.agents.map((a,i)=>({...a,...plan.roster[i]})):s.agents
    s.agents=current.concat(plan.add.map(p=>({...agent(p.name,p.role,p.provider),...p})))
  }
  s.staffing={revision:randomUUID(),auto:!plan.auto,security:s.staffing?.security||s.agents.find(a=>a.role==='Security'&&a.name==='PLEX')?.id}
  e.log(plan.auto?'You manage the team':'Automatic team setup on','Existing projects and memories kept.')
}
// The model can suggest people. Only its impossible core suggestions can be
// retried automatically, never a user's choices or named security checks.
class TeamNeeded extends Error {}
function selected(s,team){
  // Never turn an invalid security request into a recoverable staffing delay.
  const ids=Object.entries(team||{}).flatMap(([k,v])=>
    k==='Security'&&Array.isArray(v)?v:/^Security\d*$/.test(k)?[v]:[])
  if(ids.length===1&&ids[0]===false&&!Array.isArray(team.Security))return []
  if(ids.every(x=>x==null||typeof x==='string'&&!x.trim()))return []
  staff({},{Security:ids},s)
  return ids
}
export function chiefDraft(e,result,msg,usage){
  const b={...result,browserMode:'auto'}
  if(e.s.staffing?.auto&&!e.ownerReviewOnly){
    const team=b.team={...result.team}
    const reserved=selected(e.s,team)
    const pool=e.s.agents.filter(a=>!reserved.includes(a.id))
    if(positions(pool,team).missing.length){
      for(const role of ['Lead','Reviewer','Developer'])delete team[role]
    }
  }
  try{
    msg.project=e.create(b,false,true,{chiefSuggestions:true}).id
  }catch(error){
    if(!(error instanceof TeamNeeded))throw error
    // Keep only the editable fields in the local chat. Exclude them from
    // model history, performance ratings and the chief's personal memory.
    msg.draft={name:b.name.trim().slice(0,80),brief:requestText(b.brief),deploy:b.deploy===true||b.deploy==='on'}
    const ids=selected(e.s,b.team)
    if(ids.length)msg.draft.analysts=ids
    msg.message='Your idea is saved. '+error.message+' Come back here to review your draft. No work has started.'
    e.s.chat.push(msg)
    usage.outcome='Waiting for team setup'
    return false
  }
  return true
}
export function createFromForm(e,b){
  if(!b.resume)return e.create(b,false,true).id
  const s=e.s,i=s.chat.findIndex(m=>m.by==='chief'&&m.draft&&m.call===b.resume)
  if(i<0)throw Error('This draft is no longer waiting. Check Projects.')
  const count=s.chat[i].draft.analysts?.length
  if(count){
    const ids=selected(s,b.team)
    if(ids.length<count)throw Error('Choose at least '+count+' independent security '+(count===1?'analyst':'analysts')+' for this draft.')
    b={...b,team:{...b.team,Security:ids}}
  }
  const project=e.create(b,false,true).id
  // Replace the row so saveRequest can restore it if persistence fails.
  const {draft,...m}=s.chat[i]
  s.chat[i]={...m,message:'You saved this idea as a project. Review the team before starting.',project}
  return project
}
function serviceHelp(e){
  const r=e.s.settings.routing
  if(r.mode!=='cloud'||r.allowUnknown)
    return 'In Settings, choose Cloud only and turn off work with unknown usage, or add a security analyst in Agents.'
  const limited=['Codex','Claude','Antigravity'].some(k=>e.s.settings.enabled[k]&&
    capacity(e.s,e.monitor?.data||{},k).state==='Reserved')
  return limited?'An AI service has reached your reserve. Wait for a reset, check another service in Providers or add a security analyst in Agents.':
    'Test your AI connection in Providers and check the remaining balance, or add a security analyst in Agents.'
}
const risk=/\b(?:sign[ -]?ins?|log[ -]?ins?|accounts?|passwords?|permissions?|payments?|checkout|authentication|private data|personal data|databases?|sensitive|security|credentials?|deploy(?:s|ed|ing|ments?)?|upload(?:s|ed|ing)?)\b/i
// Only Chief chat suggestions may yield to an independent security check.
// Try the three core roles in subsets (at most eight per analyst). Keep the
// most suggestions possible. A tie keeps the earlier roster choice.
function reuseForChief(pool,requested){
  const core=['Lead','Developer','Reviewer'].filter(role=>requested[role])
  let best
  for(const analyst of pool){
    if(!has(analyst,'Security'))continue
    const others=pool.filter(a=>a.id!==analyst.id)
    const hints={...requested}
    let conflicts=0
    for(const role of ['Researcher','Deployment']){
      if(hints[role]===analyst.id){
        delete hints[role]
        conflicts++
      }
    }
    for(let mask=0;mask<(1<<core.length);mask++){
      const picks={...hints}
      let changes=conflicts
      for(const [i,role] of core.entries())if(mask&(1<<i)){
        delete picks[role]
        changes++
      }
      if(best&&changes>=best.changes)continue
      if(positions(others,picks).missing.length)continue
      best={analyst,picks,changes}
      if(!changes)return best
    }
  }
  return best
}
export function assignProject(e,p,preferred,agent,{chiefSuggestions=false}={}){
  const s=e.s
  if(!s.staffing?.auto||e.ownerReviewOnly)return e.team(preferred)
  const chosen=selected(s,preferred)
  const pool=s.agents.filter(a=>!chosen.includes(a.id))
  let requested={...preferred,Security:chosen}
  const missing=positions(pool,requested).missing
  if(missing.length){
    const roles=missing.map(r=>({Lead:'Project lead',Reviewer:'Code reviewer'}[r]||r))
    throw new TeamNeeded('Open Agents and assign '+(roles.length===1?'the '+roles[0]+' role to someone available.':'these roles to separate people. '+roles.join(', ')+'.'))
  }
  let added
  if(!chosen.length&&(p.deploy||risk.test(p.name+' '+p.brief))){
    let existing=pool.find(a=>has(a,'Security')&&!Object.values(requested).includes(a.id)&&
      !positions(pool.filter(x=>x!==a),requested).missing.length)
    if(!existing&&chiefSuggestions){
      const reuse=reuseForChief(pool,requested)
      if(reuse){
        existing=reuse.analyst
        requested=reuse.picks
      }
    }
    if(!existing){
      if(s.staffing.security)
        throw new TeamNeeded('Open Agents and choose a separate security analyst for this project.')
      const provider=services(e,false)[0]
      if(!provider)throw new TeamNeeded('This project needs a security analyst. '+serviceHelp(e))
      const spec=profile('Security',pool,provider)
      added={...agent(spec.name,spec.role,provider),...spec}
    }
    requested.Security=[(existing||added).id]
  }
  const roster=added?s.agents.concat(added):s.agents
  const tmp=Object.assign(Object.create(e),{s:{...s,agents:roster}})
  let team=tmp.team(requested)
  if(new Set([team.Lead,team.Developer,team.Reviewer]).size!==3){
    const fixed=positions(pool.filter(a=>!analysts(team).includes(a.id)),requested)
    if(fixed.missing.length)throw Error('Choose separate people to lead, build and check this project.')
    team=tmp.team({...requested,...fixed.picks})
  }
  if(added){
    s.agents=roster
    s.staffing={...s.staffing,security:added.id}
  }
  return team
}

export function chooseTeam(preferred = {}, strict = false) {
    preferred??={}
    const s = this.s
    const load = new Map()
    for (const p of s.projects) {
      if (
        p.shelved ||
        !['Running', 'Queued', 'Ready', 'Waiting for quota'].includes(p.status)
      )
        continue
      for (const [role, id] of Object.entries(p.team)) {
        if (role === 'Deployment' && !p.deploy) continue
        load.set(id, (load.get(id) || 0) + 2)
      }
    }
    const team = {}
    const reserved=new Set(Array.isArray(preferred.Security)?preferred.Security:analysts(preferred))
    const ranked = (role) => {
      const pool = s.agents.filter((a) => !reserved.has(a.id)&&rolesFor(a).includes(role))
      if(!pool.length)throw Error('Choose separate security analysts and a '+role)
      const match = pool.find((a) => a.id === preferred?.[role])
      if (strict && !match) throw Error('Choose a ' + role)
      return pool
        .map((a) => {
          const route = routeForRole(a, role)
          const q = capacity(
            s,
            this.monitor?.data || {},
            route.provider,
            route.model,
          )
          const score =
            (s.active.some((job) => job.agent === a.id) ? 3 : 0) +
            (load.get(a.id) || 0) +
            (Object.values(team).includes(a.id) ? 1 : 0) +
            a.failures / (a.runs + 1) +
            (100 - (q.left ?? 0)) / 100 +
            (s.settings.enabled[route.provider] ? 0 : 100)
          return {
            id: a.id,
            score,
            preferred: a === match,
            primary: a.role === role,
          }
        })
        .sort(
          (a, b) =>
            Number(b.preferred) - Number(a.preferred) ||
            a.score - b.score ||
            Number(b.primary) - Number(a.primary),
        )
    }
    for (const role of roles) {
      if (role === 'Reviewer'||role==='Security') continue
      const candidates = ranked(role)
      if (role !== 'Developer') {
        team[role] = candidates[0].id
        continue
      }
      // A multi-role agent may be the only available reviewer. Reserve an
      // independent reviewer before committing to a developer.
      const reviewers = ranked('Reviewer')
      if (strict && candidates[0].id === reviewers[0].id)
        throw Error('Choose different agents for development and code review.')
      const pairs = candidates.flatMap((dev) => {
        const review = reviewers.find((r) => r.id !== dev.id)
        return review
          ? [
              {
                dev,
                review,
                matches: Number(dev.preferred) + Number(review.preferred),
                score: dev.score + review.score,
              },
            ]
          : []
      })
      const pair = pairs.sort(
        (a, b) => b.matches - a.matches || a.score - b.score,
      )[0]
      if (!pair)
        throw Error('Assign separate agents for development and code review.')
      team.Developer = pair.dev.id
      team.Reviewer = pair.review.id
    }
    return staff(team,preferred,this.s)
  }
