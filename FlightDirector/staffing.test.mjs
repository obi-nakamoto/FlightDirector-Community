import {history} from './learning.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {starters,staffingPlan,profilePreview} from './staffing.mjs'
import {Director} from './director.mjs'
function ready({e,s}){
  e.monitor.installed={Codex:true}
  s.usage.push({time:Date.now(),kind:'probe',provider:'Codex',outcome:'Test passed'})
}
const use=(e,mode='auto')=>({action:'staffing',mode,key:staffingPlan(e).key})
const draft=(brief='Make a puzzle')=>({action:'create',name:'Sample',brief,deploy:false,team:{Security:[]}})
export function teamChecks(fixture){
  test('Family automatic setup creates a persistent specialist and keeps identities and memories across service changes',t=>{
    const f=fixture(t),{e,s}=f
    ready(f)
    e.saveRequest(use(e))
    const names=['ATLAS','TARS','HAL','CASE','KIPP','FIN','PLEX']
    assert.deepEqual(s.agents.map(a=>a.name),names)
    assert.equal(new Set(s.agents.map(a=>a.personality)).size,7)
    const worker=s.agents[3];worker.memory.push('Prior decision');worker.model='my-pin'
    const snap=structuredClone(s.agents)
    const pause={action:'providerAccess',enable:false,provider:'Codex'}
    const reconnect={...pause,enable:true}
    const active={id:'existing',provider:'Codex',kind:'develop'}
    s.active.push(active)
    assert.throws(()=>e.saveRequest(pause,()=>{throw Error('disk')}),/disk/)
    assert(s.settings.enabled.Codex)
    e.saveRequest(pause)
    assert(!s.settings.enabled.Codex)
    assert.equal(s.active[0],active)
    s.active=[]
    const orig=e.monitor.data.Codex
    for(const reading of [undefined,{...orig,windows:[{name:'Weekly',used:85},{name:'5h',used:0}]}]){
      e.monitor.data.Codex=reading
      assert.throws(()=>e.saveRequest(reconnect),/refresh/)
      assert(!s.settings.enabled.Codex)
    }
    e.monitor.data.Codex=orig
    e.saveRequest(reconnect)
    assert(s.settings.enabled.Codex)
    const again=new Director(structuredClone(s),f.root,()=>{})
    for(const brief of ['Make a poster','Store passwords','Login form','Store payments'])again.saveRequest(draft(brief))
    assert.deepEqual(again.s.agents,snap)
    assert(again.s.projects.slice(0,3).every(p=>p.team.Security===snap[6].id&&p.team.Security!==p.team.Reviewer))
    assert(!again.s.projects.at(-1).team.Security)
  })
  test('Family starter profile suggestions need explicit permission and cannot overwrite edits',t=>{
    const f=fixture(t),{e,s}=f
    delete s.staffing
    const [a,b,c]=s.agents
    Object.assign(a,{name:'Atlas',personality:'',memory:['Private'],model:'my-model'})
    b.personality='My instructions'
    Object.assign(c,{name:'Custom',personality:''})
    const rows=profilePreview(e)
    assert.deepEqual(rows.rows.map(r=>r.id),[a.id])
    const request={action:'fillProfiles',key:rows.key,confirm:'fill'}
    assert.throws(()=>e.saveRequest({...request,confirm:false}))
    a.personality='Handwritten'
    assert.throws(()=>e.saveRequest(request))
    a.personality=''
    const original=structuredClone(s.agents)
    assert.throws(()=>e.saveRequest(request,()=>{throw Error('disk')}),/disk/)
    assert.deepEqual(original,s.agents)
    e.saveRequest(request)
    original[0].personality=rows.rows[0].text
    assert.deepEqual(s.agents,original)
    assert.throws(()=>e.saveRequest(request))
  })

  test('Staffing requires consent and current cloud headroom',t=>{
    const f=fixture(t),{e,s}=f
    starters(s)
    const raw=structuredClone(s.agents)
    assert(!staffingPlan(e).key)
    ready(f)
    const request=use(e)
    assert(request.key)
    const reading=e.monitor.data.Codex
    for(const invalid of [{windows:[{name:'Weekly',used:80},{name:'5h',used:10}]},{windows:[{name:'5h',used:80}]},{time:1},{ok:false}]){
      e.monitor.data.Codex={...reading,...invalid}
      assert.throws(()=>e.saveRequest(request))
    }
    e.monitor.data.Codex=reading
    s.settings.routing.allowUnknown=true
    assert.throws(()=>e.saveRequest(request))
    s.settings.routing.allowUnknown=false
    s.queue.push({kind:'dream'})
    assert.throws(()=>e.saveRequest(request))
    s.queue=[]
    s.usage.push({...s.usage[0],outcome:'Failed'})
    assert.throws(()=>e.saveRequest(request))
    s.usage.pop()
    e.ownerReviewOnly=true
    assert.throws(()=>e.saveRequest(request))
    assert.deepEqual(s.agents,raw)
  })
  test('Staffing sets up only pristine starters and survives a restart without duplication',t=>{
    const f=fixture(t),{e,s}=f
    starters(s)
    ready(f)
    const ids=s.agents.map(a=>a.id),req=use(e)
    assert.equal(staffingPlan(e).roster.length,6)
    e.saveRequest(req)
    assert.throws(()=>e.saveRequest(req))
    assert(s.agents.every(a=>a.provider==='Codex'&&a.personality&&!a.model))
    assert.deepEqual(s.agents.slice(0,6).map(a=>a.id),ids)
    assert.deepEqual(s.agents.map(a=>a.name),['ATLAS','TARS','HAL','CASE','KIPP','FIN','PLEX'])
    e.saveRequest(draft())
    assert.equal(s.agents.length,7)
    assert(!s.projects[0].team.Security)
    e.saveRequest(draft('Collect payments'))
    const id=s.projects[0].team.Security
    assert(id&&s.agents.length===7)
    const restored=new Director(structuredClone(s),f.root,()=>{})
    for(let i=0;i<25;i++)restored.saveRequest(draft('Private login'))
    assert(restored.s.projects.slice(0,25).every(p=>p.team.Security===id&&new Set(Object.values(p.team)).size===6))
    assert.equal(restored.s.agents.length,7)
    assert.equal(restored.s.queue.length,0)
    assert(!restored.create(draft('login')).team.Security)
    assert(!restored.s.projects.some(p=>p.deploy))
  })
  test('Staffing preserves existing people, pins, knowledge and project choices',t=>{
    const f=fixture(t),{e,s}=f
    ready(f)
    delete s.staffing // a workspace from a previous release
    s.agents[1].name='My lead'
    s.agents[1].model='custom'
    s.agents[1].personality='Ask for examples.'
    s.agents[1].memory=['Keep private']
    s.lessons.push({summary:'Check the total'})
    s.cortex={notes:[{text:'Check totals twice'}]}
    s.agents.push({...s.agents[2],id:'audit',role:'Security'})
    e.saveRequest(draft())
    const snapshot=()=>structuredClone([s.agents,s.projects.at(-1),s.lessons,s.cortex,s.settings])
    const before=snapshot()
    assert.deepEqual(staffingPlan(e).roster,[])
    e.saveRequest(use(e))
    e.saveRequest(draft('Accounts'))
    assert.equal(s.projects[0].team.Security,'audit')
    e.saveRequest(use(e,'manual'))
    e.saveRequest(draft('Accounts'))
    assert(!s.projects[0].team.Security)
    assert.deepEqual(snapshot(),before)
  })
  test('Staffing fills independent seats once and respects edited profiles',t=>{
    const f=fixture(t),{e,s}=f
    ready(f)
    starters(s)
    const stale=use(e)
    s.agents[0].name='Nova'
    assert.throws(()=>e.saveRequest(stale))
    assert.deepEqual(staffingPlan(e).roster,[])
    s.agents=s.agents.slice(0,1)
    assert.equal(staffingPlan(e).add.length,5)
    e.saveRequest(use(e))
    assert.equal(new Set(s.agents.map(a=>a.name)).size,6)
    e.saveRequest(use(e,'manual'))
    s.agents=s.agents.filter(a=>a.role!=='Reviewer')
    s.agents.find(a=>a.role==='Developer').additionalRoles=['Reviewer']
    assert.equal(staffingPlan(e).add.length,1)
    e.saveRequest(use(e))
    e.saveRequest(draft())
    const {Lead,Developer,Reviewer}=s.projects[0].team
    assert.equal(new Set([Lead,Developer,Reviewer]).size,3)
    assert.equal(s.agents.length,6)
  })
  test('Staffing rolls back failed saves and never replaces a repurposed analyst in a loop',t=>{
    const f=fixture(t),{e,s}=f
    starters(s)
    ready(f)
    const fail=()=>{throw Error('disk')}
    const before=structuredClone(s)
    assert.throws(()=>e.saveRequest(use(e),fail),/disk/)
    assert.deepEqual(s,before)
    e.saveRequest(use(e))
    const after=structuredClone(s)
    assert.throws(()=>e.saveRequest(draft('database'),fail),/disk/)
    assert.deepEqual(s,after)
    e.saveRequest(draft('database'))
    s.agents.at(-1).role='Lead'
    assert.throws(()=>e.saveRequest(draft('database')),/separate security/)
    assert.equal(s.agents.length,7)
    assert.equal(s.projects.length,1)
  })
  test('Staffing routes a repair and lead sign-off without starting extra jobs',async t=>{
    const f=fixture(t),{e,s,calls,run}=f
    ready(f)
    s.settings.enabled={Codex:true,Claude:false,Antigravity:false}
    e.saveRequest(use(e))
    const project=e.saveRequest(draft())
    const p=s.projects.find(p=>p.id===project)
    const team=structuredClone(p.team)
    assert.equal(calls.length,0)
    e.saveRequest({action:'start',project})
    await run()
    assert.equal(s.projects[0].status,'Complete')
    assert.deepEqual(s.projects[0].team,team)
    assert.deepEqual(calls.map(([k])=>k),['lead','research','develop','check','triage','develop','check','signoff'])
    assert(calls.every(([,provider])=>provider==='Codex'))
    assert.equal(s.agents.length,7)
    assert(!p.team.Security)
    assert(!s.queue.length&&!s.active.length)
  })
  test('Staffing keeps a sole lead independent from security across projects',t=>{
    const f=fixture(t),{e,s}=f
    ready(f)
    const lead=s.agents[1]
    lead.role='Security'
    lead.additionalRoles=['Lead']
    e.saveRequest(use(e))
    for(let i=0;i<3;i++)e.saveRequest(draft('Collect payments'))
    assert.equal(s.agents.length,7)
    assert(s.projects.every(p=>p.team.Lead===lead.id&&p.team.Security===s.agents[6].id))
    assert.equal(s.agents[6].role,'Security')
    assert.equal(s.queue.length,0)
  })
  test('Staffing can be switched off during work and a queued request cannot add an agent afterward',t=>{
    for(const key of ['active','queue']){
      const f=fixture(t),{e,s}=f
      ready(f)
      const start=use(e)
      e.saveRequest(start)
      const before=structuredClone(s.agents)
      const job={id:'queued-work',kind:'chat'}
      s[key].push(job)
      const stop=use(e,'manual')
      assert(stop.key)
      assert.throws(()=>e.saveRequest(stop,()=>{throw Error('disk')}),/disk/)
      assert(s.staffing.auto)
      e.saveRequest(stop)
      assert(!s.staffing.auto)
      assert.equal(s[key][0],job)
      assert.throws(()=>e.saveRequest(start))
      const p=e.create(draft('login'),false,true)
      assert(!p.team.Security)
      assert.deepEqual(s.agents,before)
      s[key].pop()
      const second=use(e)
      e.saveRequest(second)
      e.saveRequest(use(e,'manual'))
      assert.throws(()=>e.saveRequest(second),/preview/)
    }
  })
  test('Staffing recognizes the risk examples shown in the dialog and reuses the same specialist',t=>{
    const f=fixture(t),{s,e}=f
    ready(f)
    e.saveRequest(use(e))
    for(const cue of ['logins','sign-ins','databases','deployed','deploying','deployments','payments','uploads']){
      e.saveRequest(draft(cue))
      assert.equal(s.agents.length,7,cue)
      assert.equal(s.projects[0].team.Security,s.agents[6].id)
    }
    for(const team of [{Security:null},{Security:''},{Security2:null},{Security:false}]){
      const p=e.create({...draft('logins'),team},false,true)
      assert.equal(p.team.Security,s.agents[6].id)
      assert.equal(s.agents.length,7)
    }
    assert.throws(()=>e.create({...draft('logins'),team:{Security:['bogus']}},false,true),/separate security/)
    e.saveRequest(draft('A catalog inside a puzzle'))
    assert(!s.projects[0].team.Security)
  })
  test('Staffing reports a missing core role before trying to add a security analyst',t=>{
    for(const role of ['Researcher','Deployment']){
      const f=fixture(t),{s,e}=f
      ready(f)
      e.saveRequest(use(e))
      e.saveRequest(draft('login'))
      const id=s.projects[0].team.Security
      const changed=s.agents.find(a=>a.role===role)
      changed.role='Developer'
      assert.throws(()=>e.saveRequest(draft('login')),new RegExp(role))
      assert.equal(s.projects.length,1)
      assert.equal(s.agents.length,7)
      changed.role=role
      e.saveRequest(draft('login'))
      assert.equal(s.projects[0].team.Security,id)
    }
  })

  test('Chief reuses an independent analyst before hiring or delaying a risky idea',async t=>{
    for(const role of ['Researcher','Deployment','Lead','Developer','Reviewer','Other']){
      for(const hired of [false,true]){
        const f=fixture(t),{e,s,run}=f
        ready(f)
        delete s.staffing // existing six-seat workspace
        e.saveRequest(use(e))
        if(hired)e.saveRequest(draft('Take payments'))
        else s.agents.push({...s.agents[1],id:'audit',role:'Security',additionalRoles:[],name:'Audit'})
        const guard=s.agents.at(-1)
        if(['Lead','Developer','Reviewer'].includes(role))guard.additionalRoles=[role]
        const before=structuredClone(s.agents),prior=structuredClone(s.projects)
        e.invoke=async()=>({body:JSON.stringify({action:'create',name:'Portal',brief:'Add a login',
          team:{[role]:guard.id},summary:'Plan'})})
        e.saveRequest({action:'chat',message:'Plan a login page'})
        await run()
        const p=s.projects[0],tag=role+' '+hired
        assert.equal(s.projects.length,prior.length+1,tag)
        assert.equal(p.team.Security,guard.id,tag)
        assert.equal(Object.values(p.team).filter(x=>x===guard.id).length,1,tag)
        assert.equal(new Set([p.team.Lead,p.team.Developer,p.team.Reviewer]).size,3)
        assert.deepEqual(s.projects.slice(1),prior)
        assert.deepEqual(s.agents.slice(1),before.slice(1))
        assert.equal(s.chat.at(-1).project,p.id)
        assert(!s.queue.length&&!s.active.length)
      }
    }
  })
  test('Chief keeps feasible role choices and respects named checks and form selections',async t=>{
    const f=fixture(t),{e,s,run}=f
    ready(f)
    delete s.staffing // existing six-seat workspace
    e.saveRequest(use(e))
    const first={...s.agents[1],role:'Security',additionalRoles:['Lead'],name:'One',id:'one'}
    const second={...first,additionalRoles:[],name:'Two',id:'two'}
    s.agents.push(first,second)
    const ask=async team=>{
      e.invoke=async()=>({body:JSON.stringify({action:'create',name:'Test',brief:'Logins',team,summary:'Plan'})})
      e.saveRequest({action:'chat',message:'Create a login form'})
      await run()
      assert.equal(s.chat.at(-1).project,s.projects[0].id)
      return s.projects[0].team
    }
    const free=await ask({Lead:'one'})
    assert.equal(free.Lead,'one')
    assert.equal(free.Security,'two')
    const named=await ask({Security:['one'],Lead:'one'})
    assert.equal(named.Security,'one')
    assert.notEqual(named.Lead,'one')
    s.agents.pop()
    const manual=e.create({...draft('Login'),team:{Lead:'one'}},false,true)
    assert.equal(manual.team.Lead,'one')
    assert.notEqual(manual.team.Security,'one')
    assert.equal(s.agents.length,8)
  })
  test('Recover named security checks through a staffing delay and reject invalid suggestions first',async t=>{
    for(const choice of [['bad'],['guard','guard'],['guard',''],['guard'],['dual']]){
      const f=fixture(t),{e,s,run}=f
      ready(f)
      s.settings.enabled={Codex:true}
      e.saveRequest(use(e))
      const dual=choice[0]==='dual'
      const role=s.agents.find(a=>a.role===(dual?'Lead':'Deployment'))
      const id=dual?role.id:'guard'
      if(dual)role.additionalRoles=['Security']
      else role.role='Developer'
      const guard={...s.agents[0],role:'Security',id:'guard',name:'Guard',additionalRoles:[]}
      s.agents.push(guard)
      e.invoke=async()=>({body:JSON.stringify({action:'create',name:'Puzzle',brief:'Keep score',
        deploy:false,team:{Security:dual?[id]:choice},summary:'Idea'})})
      e.saveRequest({action:'chat',message:'Make a puzzle'})
      await run()
      assert.equal(s.projects.length,0)
      const m=s.chat.at(-1)
      if(choice.length!==1||choice[0]==='bad'){
        assert.equal(s.usage.at(-1).outcome,'Invalid response')
        assert(!m.draft)
        continue
      }
      assert.deepEqual(m.draft.analysts,[id])
      const resume=ids=>e.saveRequest({action:'create',name:'Puzzle',brief:'Keep score',resume:m.call,team:{Security:ids}})
      assert.throws(()=>resume([]),/at least/)
      assert.throws(()=>resume([id]),/Lead|lead|Deployment/)
      if(dual)s.agents.push({...guard,id:'new',role:'Lead',name:'New lead'})
      else role.role='Deployment'
      assert.equal(resume([id]),s.projects[0].id)
      assert.equal(s.projects[0].team.Security,id)
      assert.notEqual(s.projects[0].team.Lead,id)
      assert(!s.queue.length)
    }
  })
  test('Chief saves a blocked draft without model blame and resumes exactly once',async t=>{
    const f=fixture(t),{e,s,run,root}=f
    ready(f)
    s.settings.enabled={Codex:true}
    e.saveRequest(use(e))
    const old=s.agents.find(a=>a.role==='Deployment')
    old.role='Developer'
    const prior=e.chief.failures
    const memory=structuredClone(e.chief.memory)
    let calls=0
    const brief='Private draft for an account page'
    e.invoke=async()=>{calls++;return {body:JSON.stringify({
      action:'create',name:'My site',brief,deploy:true,summary:'Made a draft'
    })}}
    e.saveRequest({action:'chat',message:'Plan the site'})
    await run()
    const m=s.chat.at(-1),u=s.usage.at(-1)
    assert.deepEqual(m.draft,{name:'My site',brief,deploy:true})
    assert.match(m.message,/Deployment/)
    assert(!m.message.includes(brief))
    assert.equal(u.outcome,'Waiting for team setup')
    assert.equal(u.valid,undefined)
    assert.equal(history(s,u.task)(u.provider,u.model).judged,0)
    assert.equal(e.chief.failures,prior)
    assert.deepEqual(e.chief.memory,memory)
    assert.equal(s.projects.length,0)
    const saved=new Director(JSON.parse(JSON.stringify(s)),root,()=>{})
    saved.monitor=e.monitor
    const b={action:'create',...m.draft,resume:m.call,team:{Security:[]}}
    assert.throws(()=>saved.saveRequest(b),/Deployment/)
    saved.s.agents.find(a=>a.id===old.id).role='Deployment'
    assert.throws(()=>saved.saveRequest(b,()=>{throw Error('disk full')}),/disk full/)
    assert.deepEqual(saved.s.chat.at(-1).draft,m.draft)
    assert.equal(saved.s.projects.length,0)
    const id=saved.saveRequest(b)
    const p=saved.s.projects[0]
    assert(p.team.Security&&p.deploy&&p.id===id&&p.status==='Ready')
    assert.equal(saved.s.chat.at(-1).project,id)
    assert(!saved.s.chat.at(-1).draft)
    assert.throws(()=>saved.saveRequest(b),/no longer waiting/)
    assert.equal(saved.s.projects.length,1)
    assert.equal(saved.s.queue.length,0)
    assert.equal(calls,1)
  })
  test('Chief corrects impossible role suggestions without skipping security or changing explicit choices',async t=>{
    const f=fixture(t),{e,s,run}=f
    ready(f)
    s.settings.enabled={Codex:true}
    e.saveRequest(use(e))
    const lead=s.agents.find(a=>a.role==='Lead').id
    for(const Security of [[null],[''],['  '],['',null],null,[]]){
      e.invoke=async()=>({body:JSON.stringify({action:'create',name:'Puzzle',brief:'Keep score',
        deploy:true,team:{Lead:lead,Developer:lead,Reviewer:'missing',Security},summary:'Proposed'})})
      e.saveRequest({action:'chat',message:'Plan a puzzle'})
      await run()
      const p=s.projects[0]
      assert.equal(s.chat.at(-1).project,p.id)
      assert.equal(p.team.Security,s.agents[6].id)
      assert.equal(new Set([p.team.Lead,p.team.Developer,p.team.Reviewer,p.team.Security]).size,4)
      assert.equal(s.agents.length,7)
    }
    assert.throws(()=>e.saveRequest({...draft(),team:{Developer:lead}}),/Developer/)
    for(const Security of [['missing'],['',s.agents[6].id],[s.agents[6].id,s.agents[6].id]]){
      assert.throws(()=>e.saveRequest({...draft('login'),team:{Security}}),/separate security/)
    }
    assert.equal(s.projects.length,6)
  })
}
