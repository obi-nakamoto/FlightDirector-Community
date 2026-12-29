import {verdict} from './security.mjs'
import {revision} from './evidence.mjs'
import {leadProof,leadRequest} from './lead.mjs'
import {choose} from './resources.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {projection,savePin,checkPin,portableWorkspace,forgetProject} from './director.mjs'
import {insights,scheduled,scores,autoReview,outcome,topic} from './continuity.mjs'
export function continuityChecks(setup){
  test('Cortex waits for release review before counting a deployment project as passed',async t=>{
    const {s,e,act,hooks}=setup(t)
    const id=act('create',{name:'Local release',brief:'Check only',deploy:true,browserMode:'off'})
    const p=s.projects.find(x=>x.id===id)
    const until=async kind=>{
      for(let i=0;i<12&&s.queue.length&&s.queue[0].kind!==kind;i++)await e.tick()
      assert.equal(s.queue[0]?.kind,kind,p.error)
    }
    act('start',{project:id})
    await until('release')
    assert.equal(insights(s).cycles,0)
    hooks.release=r=>{r.pass=false}
    await e.tick()
    assert.equal(p.next,'triage')
    e.fail(s.queue.shift(),'Repair limit reached.')
    assert.equal(s.cortex.progress.rows[0].kind,'triage')
    assert.equal(insights(s).release,1)
    s.settings.repairs=0
    act('start',{project:id})
    await until('release')
    await e.tick()
    assert.equal(p.status,'Blocked')
    assert.equal(insights(s).stops.find(x=>x.label==='Release review stopped')?.count,1)
    assert.equal(insights(s).patterns.length,0)
    delete hooks.release
    act('start',{project:id})
    await until('release')
    await e.tick()
    assert.equal(p.status,'Approval',p.error)
    assert.equal(s.cortex.progress.rows.at(-1).kind,'pass')
    assert.equal(p.releases.length,0)
  })
  test('Cortex treats missing credentials and unavailable local tools as setup before a call',async t=>{
    const {s,e,create,seen,mem}=setup(t)
    const id=create('Offline setup'),p=s.projects.find(x=>x.id===id)
    const lead=s.agents.find(a=>a.id===p.team.Lead)
    mem('adaptive')
    for(const kind of ['hosted','local']){
      lead.connection={kind,model:'fixture',endpoint:'https://fixture.invalid/v1',needsKey:true}
      s.settings.routing.mode=kind==='local'?'auto':'cloud'
      for(let i=0;i<2;i++){
        e.action({action:'start',project:id})
        await e.tick()
        assert.equal(p.status,'Blocked')
        assert.match(p.error,kind==='hosted'?/Re-enter the hosted API key/:/local|Ollama/i)
        assert.equal(s.cortex.progress.rows.at(-1).cause,'setup')
      }
    }
    delete lead.connection
    s.settings.routing.mode='cloud'
    for(let i=0;i<2;i++){
      e.action({action:'start',project:id})
      const job=s.queue.shift()
      await e.runJob(job,lead,p,null,null,Error('Request too large for the selected Antigravity model.'))
      assert.equal(s.cortex.progress.rows.at(-1).cause,'setup')
    }
    assert.equal(seen.length,0)
    assert.equal(s.usage.length,0)
    assert.equal(insights(s).patterns.length,0)
    assert.equal(autoReview(e),undefined)
    for(const file of ['provider.js','permissions.js','config.js']){
      p.measuredCycle=++p.cycle
      e.fail({project:id,kind:'lead'},'Security hold · Possible secret in '+file+' at line 429.',true)
      assert.equal(s.cortex.progress.rows.at(-1).cause,'hold')
    }
    assert.equal(insights(s).patterns.length,0)
  })
  test('Cortex groups real security verdicts and supplemental holds before interpreting details',t=>{
    const {s,create}=setup(t)
    const id=create('Sample'),p=s.projects.find(x=>x.id===id)
    const agent={id:'synthetic',role:'Security'}
    p.team.Security=agent.id
    const file='provider.js',line=429
    p.files={[file]:'example\n'.repeat(line)}
    for(let i=0;i<2;i++){
      p.measuredCycle=++p.cycle
      p.steps.push({kind:'check',cycle:p.cycle,pass:true,reviewHash:revision(p)})
      const result={file,line,pass:false,evidence:'Permissions need independent verification.',findings:[{file,line,category:'access',severity:'high'}]}
      verdict(p,agent,result,p.files,{id:'fixture'},0)
      assert.equal(p.status,'Blocked')
      assert.match(p.error,/permissions/)
      outcome(s,p,'security')
      p.measuredCycle=++p.cycle
      p.error='Independent acceptance withheld · Missing provider evidence'
      outcome(s,p,'check')
    }
    assert.deepEqual(insights(s).patterns.map(x=>[x.label,x.count]),[['Independent acceptance withheld',2],['Security findings need review',2]])
    assert.doesNotMatch(JSON.stringify(s.cortex.progress),/provider.js|429.*permissions/)
  })
  test('Cortex keeps a dismissed retry from hiding a separate recurring problem',t=>{
    const {s,e,create,mem}=setup(t)
    const id=create('Two patterns'),p=s.projects.find(x=>x.id===id)
    mem('adaptive')
    const repeat=()=>e.fail({project:id,kind:'check'},'Review stopped because the same revision was rejected again.')
    const security=()=>e.fail({project:id,kind:'security'},'Security review stopped this release. Check permissions at line 429.')
    for(const stop of [repeat,repeat,security,security]){p.cycle++;stop()}
    const patterns=()=>insights(s).patterns
    const dismissed=patterns().find(x=>x.kind==='security')
    assert.equal(dismissed.count,2)
    mem('dismissPattern',{pattern:dismissed.token})
    repeat()
    assert.equal(patterns().length,1)
    assert.equal(patterns()[0].kind,'check')
    assert.equal(patterns()[0].count,2)
    assert.equal(topic(s.cortex,Date.now()),'check')
    security()
    assert.equal(patterns().length,1)
    p.cycle++;security()
    assert.equal(patterns().find(x=>x.kind==='security').count,3)
  })
  test('Cortex trusts recorded outcomes over incidental words and counts only attempted repair rounds',t=>{
    const {s,e,create}=setup(t)
    const id=create('Service'),p=s.projects.find(x=>x.id===id)
    function stop(kind,status,error){
      const job='example'+(++p.cycle)
      p.measuredCycle=p.cycle
      s.usage.push({project:id,cycle:p.cycle,kind,job,outcome:status})
      e.fail({project:id,kind,id:job},error)
    }
    stop('security',undefined,'Security review stopped this release. Check permissions at line 429.')
    stop('lead','Invalid response','Assignment missing, reserve a connection')
    stop('develop','Interrupted','Interrupted by restart. Check external state before retrying.')
    stop('develop','Advice changed','Advice changed.')
    stop('develop','Call failed','Review stopped because the same revision')
    assert.deepEqual(s.cortex.progress.rows.map(x=>x.cause),['security','format','restart','advice','external'])
    assert.equal(insights(s).interrupted,4)
    assert.equal(insights(s).patterns.length,0)
    p.measuredCycle=++p.cycle
    p.round=2
    for(const kind of ['triage','develop','check'])s.usage.push({project:id,cycle:p.cycle,kind,repair:1})
    e.fail({project:id,kind:'check'},'Repair limit reached.')
    assert.equal(s.cortex.progress.rows.at(-1).repairs,1)
    assert.equal(s.cortex.progress.rows.at(-1).calls,3)
    assert.equal(insights(s).repairs,0)
  })
  test('Cortex excludes a cycle started before call tracking and measures the next full cycle',async t=>{
    const {s,e,create,act}=setup(t)
    const id=create('Resume here'),p=s.projects.find(x=>x.id===id)
    act('start',{project:id})
    await e.tick()
    await e.tick()
    e.pause(p)
    assert.equal(p.status,'Paused')
    assert.equal(s.usage.length,2)
    // Simulate the previous release, which stored no cycle IDs on usage.
    delete p.measuredCycle
    for(const u of s.usage)delete u.cycle
    act('start',{project:id,resume:true})
    for(let i=0;i<12&&s.queue.length;i++)await e.tick()
    assert.equal(p.status,'Complete')
    assert.equal(s.usage.filter(x=>x.project===id).length,5)
    assert.equal(insights(s).partial,1)
    assert.equal(insights(s).cycles,0)
    assert.equal(s.cortex.progress.rows[0].calls,null)
    act('start',{project:id})
    assert.equal(p.measuredCycle,p.cycle)
    for(let i=0;i<12&&s.queue.length;i++)await e.tick()
    assert.equal(insights(s).cycles,1)
    assert.equal(insights(s).calls,s.usage.filter(x=>x.project===id&&x.cycle===2).length)
    assert.equal(insights(s).comparison,undefined)
  })
  test('Cortex reclassifies retries in place without reopening dismissed or handled cycles',t=>{
    const {s,e,create,mem}=setup(t)
    const id=create('Retry'),p=s.projects.find(x=>x.id===id)
    mem('adaptive')
    const retry=()=>e.fail({project:id,kind:'check'},'Repair limit reached. Review findings before continuing.')
    const wait=()=>e.fail({project:id,kind:'develop'},'Connection unavailable')
    for(let i=0;i<2;i++){p.cycle++;wait();retry();retry()}
    const current=()=>insights(s).patterns
    assert.equal(current()[0].kind,'check')
    assert.equal(current()[0].count,2)
    assert.equal(s.cortex.progress.seq,2)
    const b={action:'cortex',op:'dismissPattern',pattern:current()[0].token}
    wait()
    assert.equal(current().length,0)
    assert.throws(()=>e.saveRequest(b),/changed/)
    retry()
    e.saveRequest({...b,pattern:current()[0].token})
    wait();retry()
    assert.equal(current().length,0)
    p.cycle++;retry()
    assert.equal(current()[0].count,3)
    assert.ok(autoReview(e))
    wait();retry()
    assert.equal(current().length,0)
    assert.equal(s.cortex.progress.rows.length,3)
  })
  test('Cortex keeps workflow stops distinct from keywords in details and final browser results',t=>{
    const {s,e,create,mem}=setup(t)
    const id=create('Example'),p=s.projects.find(x=>x.id===id)
    mem('adaptive')
    for(const prefix of ['Repair limit reached.','The reviewer already has the recorded browser results.','Review stopped because the same revision was rejected again.']){
      for(const context of ['provider connection timed out','permission denied']){
        const job='sample'+(++p.cycle)
        s.usage.push({job,project:id,cycle:p.cycle,kind:'check',outcome:'Browser tests found issues'})
        p.error=prefix+' '+context
        outcome(s,p,'check',job)
      }
    }
    const groups=insights(s).patterns
    assert.equal(groups.length,3)
    assert.deepEqual(groups.map(x=>x.count),[2,2,2])
    assert.deepEqual(s.cortex.progress.rows.map(x=>x.cause),['repairs','repairs','evidence','evidence','repeat','repeat'])
    const b={action:'cortex',op:'dismissPattern',pattern:groups[0].token}
    assert.throws(()=>e.saveRequest(b,()=>{throw Error('disk full')}),/disk full/)
    assert.deepEqual(insights(s).patterns,groups)
    e.saveRequest(b)
    outcome(s,p,'pass')
    assert.equal(insights(s).patterns.length,2)
    assert.equal(topic(s.cortex,Date.now()),'check')
  })
  test('Cortex separates repeated workflow stops from usage, access, timeouts and unrelated errors',t=>{
    const {s,e,mem,create}=setup(t)
    const id=create('Private room'),p=s.projects.find(x=>x.id===id)
    mem('adaptive')
    const fail=message=>{p.cycle++;e.fail({kind:'develop',project:id},message)}
    for(const message of ['Quota exhausted','Permission denied','Model timed out','Network error','Cancelled by request']){
      fail(message);fail(message)
    }
    fail('private A');fail('private B')
    assert.equal(topic(s.cortex,Date.now()),undefined)
    assert.equal(insights(s).patterns.length,0)
    fail('private A')
    assert.equal(insights(s).patterns[0].count,2)
    assert.doesNotMatch(JSON.stringify(s.cortex.progress),/private/i)
    assert.equal(topic(s.cortex,Date.now()),'develop')
    outcome(s,p,'pass')
    assert.equal(insights(s).patterns.length,0)
    assert.equal(autoReview(e),undefined)
  })
  test('Cortex uses current pattern evidence for one confirmed local investigation and restores on failed save',t=>{
    const {s,e,create}=setup(t)
    const id=create('Unshared room'),p=s.projects.find(x=>x.id===id)
    const fail=()=>{p.cycle++;e.fail({kind:'check',project:id},'Repair limit reached. Unshared detail')}
    fail();fail()
    const request=()=>({action:'cortex',op:'investigate',pattern:insights(s).patterns[0].token,confirm:'local'})
    const old=request()
    assert.throws(()=>e.saveRequest({...old,confirm:''}),/Confirm/)
    fail()
    assert.throws(()=>e.saveRequest(old),/changed/)
    const b=request()
    for(const k of ['Claude','Antigravity'])e.monitor.data[k].windows[1].used=70
    assert.throws(()=>e.saveRequest(b),/Wait/)
    assert.equal(s.queue.length,0)
    e.monitor.data.Claude.windows[1].used=20
    const before=structuredClone(s)
    assert.throws(()=>e.saveRequest(b,()=>{throw Error('disk full')}),/disk full/)
    assert.deepEqual(s,before)
    const key=e.saveRequest(b),copy=s.projects.find(x=>x.id===key)
    assert.ok(copy.self&&!copy.deploy&&copy.improvement.adaptive)
    assert.match(copy.brief,/Repair limit reached/)
    assert.doesNotMatch(copy.brief,/Unshared/)
    assert.equal(s.queue.length,1)
    assert.ok(!s.cortex.adaptive)
    assert.throws(()=>e.saveRequest(b),/changed/)
    assert.equal(insights(s).patterns.length,0)
  })
  test('Cortex dismisses until fresh evidence and forgets deleted or expired signals',t=>{
    const {s,e,create,mem}=setup(t)
    const id=create('Temporary'),p=s.projects.find(x=>x.id===id)
    mem('adaptive')
    const fail=()=>{p.cycle++;e.fail({kind:'check',project:id},'Review stopped because the same revision was rejected again.')}
    fail();fail()
    const token=insights(s).patterns[0].token
    e.saveRequest({action:'cortex',op:'dismissPattern',pattern:token})
    assert.equal(autoReview(e),undefined)
    assert.equal(insights(s).patterns.length,0)
    fail()
    assert.equal(insights(s).patterns[0].count,3)
    assert.equal(topic(s.cortex,Date.now()+31*86400000),undefined)
    forgetProject(s,id)
    assert.equal(insights(s).cycles,0)
    assert.equal(autoReview(e),undefined)
  })
  test('Cortex compares six recorded cycles within one room and separates retries from other calls',t=>{
    const {s,e,create}=setup(t)
    const id=create('One'),p=s.projects.find(x=>x.id===id)
    for(p.cycle=1;p.cycle<=6;p.cycle++){
      p.measuredCycle=p.cycle
      const u={project:id,cycle:p.cycle,kind:'develop',outcome:'Call failed'}
      s.usage.push(u,{...u,kind:'memory'},{...u,project:'other'})
      if(p.cycle<=3)for(const repair of [1,2])s.usage.push({...u,repair,outcome:'Done'})
      p.round=p.cycle<=3?2:0
      if(p.cycle<6){
        outcome(s,p,'pass')
        assert.equal(insights(s).comparison,undefined)
      }else{
        e.fail({project:id,kind:'develop'},'Network error')
        assert.equal(insights(s).comparison.recent.passed,2)
        s.usage.push({...u,outcome:'Done',providerChange:true})
        outcome(s,p,'pass')
        e.fail({project:id,kind:'release'},'Release notes failed')
        assert.equal(insights(s).release,1)
        e.fail({project:id,kind:'publish'},'Local release failed')
      }
    }
    const d=insights(s)
    assert.deepEqual([d.cycles,d.calls,d.interrupted,d.changes,d.publish],[6,13,6,1,1])
    assert.equal(d.comparison.recent.passed,3)
    assert.equal(d.comparison.earlier.repairs,6)
    assert.equal(d.comparison.recent.repairs,0)
    assert.equal(d.comparison.recent.calls,4)
    assert.deepEqual(d.stops,[])
    s.cortex.locked=true
    assert.equal(insights(s),undefined)
  })
  test('Cortex excludes legacy rows, unrelated rooms and system copies from new evidence',t=>{
    const {s,create,mem}=setup(t)
    mem('adaptive')
    for(const name of ['A','B']){
      const id=create(name),p=s.projects.find(x=>x.id===id)
      p.measuredCycle=p.cycle=1;p.error='Unclassified error'
      outcome(s,p,'develop')
      p.measuredCycle=++p.cycle;outcome(s,p,'pass')
      p.measuredCycle=++p.cycle;outcome(s,p,'pass')
      p.self=true;p.cycle++;outcome(s,p,'develop');p.self=false
    }
    const r=s.cortex.progress
    for(let i=0;i<2;i++)r.rows.push({kind:'develop',seq:++r.seq,time:Date.now()})
    assert.equal(topic(s.cortex,Date.now()),undefined)
    assert.equal(insights(s).cycles,6)
    assert.equal(insights(s).comparison,undefined)
    assert.equal(insights(s).patterns.length,0)
  })
  test('Continuity requires a current assignment, explicit opt-in and original evidence',async t=>{
    const {s,signed,mem,root,create,seen,start}=setup(t)
    const p=await signed()
    mem('approve')
    const n=s.cortex.notes[0],original=structuredClone(n.team)
    const a={...s.agents.find(x=>x.id===p.team.Developer),id:'next',name:'Robin'}
    s.agents.push(a)
    const read=(q=p)=>projection(s,q,{kind:'develop',project:q.id},a)
    p.team.Developer=a.id
    assert.deepEqual(read().items,[])
    mem('follow')
    assert.deepEqual(read().items,[n.text])
    assert.equal(read().receipts[0].from,original.find(t=>t.role==='Developer').agent)
    const other=create('Other room')
    const q=s.projects.find(x=>x.id===other)
    q.team.Developer=a.id
    assert.deepEqual(read(q).items,[])
    for(const k of ['Reviewer','Security']){
      const team=p.team
      p.team={...team,[k]:a.id}
      assert.deepEqual(read().items,[])
      p.team=team
    }
    const review=p.steps.find(x=>x.call===n.review)
    review.pass=false
    assert.deepEqual(read().items,[])
    review.pass=true
    savePin(root,s);checkPin(root,s)
    assert.deepEqual(read().items,[n.text])
    mem('unfollow')
    assert.deepEqual(read().items,[])
    mem('follow')
    seen.length=0
    await start(p.id)
    assert.ok(seen.some(x=>x.agent===a.id&&x.prompt.includes(n.text)))
    assert.deepEqual(n.team,original)
    mem('revoke',{},n)
    assert.deepEqual(read().items,[])
  })
  test('Continuity restores missing lessons as inactive drafts, never trust or membership',async t=>{
    const {s,mem,signed,checks}=setup(t)
    const p=await signed()
    mem('approve');mem('follow')
    const row=structuredClone(s.cortex.notes[0])
    const restore=x=>mem('recover',{rows:[x]})
    assert.throws(()=>restore(row))
    const clean=portableWorkspace(s)
    assert.equal(clean.cortex,undefined)
    delete s.cortex
    mem('toggle',{enabled:true,mode:'auto'})
    for(const k of ['project','signed','cycle','review','lead'])assert.throws(()=>restore({...row,[k]:'other'}))
    assert.equal(restore({...row,team:[],author:'fake'}),1)
    const n=s.cortex.notes[0]
    assert.deepEqual(n.team,row.team)
    assert.equal(n.author,row.author)
    assert.ok(n.hold&&n.manual&&!n.follow&&!n.grants.length&&!n.votes.length)
    assert.throws(()=>mem('approve'))
    mem('retry');await checks()
    assert.equal(n.status,'draft')
    mem('approve')
    assert.equal(n.status,'approved')
    mem('revoke')
    assert.throws(()=>restore(row))
    assert.equal(p.id,n.project)
  })
  test('Continuity backup protects the text and rejects corruption and wrong passwords',async()=>{
    const {lessonBytes}=await import('data:text/javascript;base64,'+fs.readFileSync(new URL('./public/help.js',import.meta.url)).toString('base64'))
    const plain=new TextEncoder().encode('Lesson from a test project'),pass='synthetic test phrase'
    const file=await lessonBytes(plain,pass)
    assert.deepEqual(await lessonBytes(file,pass,true),plain)
    assert.notDeepEqual(file,await lessonBytes(plain,pass))
    await assert.rejects(lessonBytes(file,pass+'x',true))
    file[33]^=1
    await assert.rejects(lessonBytes(file,pass,true))
  })
  test('Continuity changes its selection rule on future failures and falls back on weaker results',()=>{
    const score=s=>scores(Array.from(s,k=>({kind:k==='a'?'develop':'check'})))
    assert.equal(score('aaaaaaaaaabbbb').window,12)
    assert.deepEqual(score('aaaaaaaaaabbbbbbbbbbbbb'),{tests:4,recent:4,usual:0,window:3})
    assert.equal(score('aaaaaaaaaabbbbbaaaaaa').window,12)
  })
  test('Continuity can start one real local improvement copy with no user files or repeating triggers',t=>{
    const {s,e,mem,create}=setup(t)
    const id=create('Private example')
    const p=s.projects.find(x=>x.id===id)
    p.cycle=1
    mem('adaptive')
    const fail=()=>e.fail({project:id,kind:'develop'},'private example text')
    fail();fail()
    assert.equal(s.cortex.progress.rows.length,1)
    assert.equal(autoReview(e),undefined)
    p.cycle++;fail()
    const now=Date.now()
    e.monitor.data.Antigravity.windows.pop()
    const q=e.monitor.data.Claude
    q.windows[1].used=80
    assert.equal(autoReview(e),undefined)
    q.windows[1].used=10
    q.time=now-86400000
    assert.equal(autoReview(e),undefined)
    q.time=now
    s.active.push({kind:'check'})
    assert.equal(autoReview(e),undefined)
    s.active=[]
    s.settings.routing.allowUnknown=true
    assert.equal(autoReview(e),undefined)
    s.settings.routing.allowUnknown=false
    e.chief.connection={type:'hosted'}
    assert.equal(autoReview(e),undefined)
    delete e.chief.connection
    const key=autoReview(e)
    const copy=s.projects.find(x=>x.id===key)
    assert.ok(copy?.self&&copy.improvement&&!copy.deploy)
    // An upgraded workspace has no record of agreeing to share the new label.
    assert.match(copy.brief,/stage develop \(2 blocked cycles\)/)
    const agent=e.assignee(s.queue[0])
    const route=()=>choose(s,e.monitor.data,s.queue[0],agent,copy,'test')
    assert.equal(route().provider,'Claude')
    agent.connection={type:'hosted'}
    assert.throws(route,/cloud routing/)
    delete agent.connection
    s.settings.routing.allowUnknown=true
    assert.throws(route,/cloud routing/)
    s.settings.routing.allowUnknown=false
    q.windows[1].used=70
    assert.throws(route)
    q.windows[1].used=10
    assert.equal(route().provider,'Claude')
    assert.doesNotMatch(copy.brief,/private example/i)
    assert.ok(s.queue.some(x=>x.project===key))
    assert.equal(autoReview(e),undefined)
    outcome(s,copy,'develop')
    assert.equal(s.cortex.progress.rows.length,2)
    assert.equal(topic(s.cortex,now+9*86400000),undefined)
    forgetProject(s,p.id)
    assert.equal(s.cortex.progress.rows.length,0)
  })
  test('Continuity unwinds failed saves and never counts a resolved retry or its own work',async t=>{
    const {e,s,create,mem,hooks}=setup(t)
    const id=create('Disposable')
    const p=s.projects.find(x=>x.id===id)
    mem('adaptive',{labelConsent:'problem-v1'})
    assert.equal(s.cortex.sharePatternLabel,true)
    p.cycle=1
    outcome(s,p,'develop');outcome(s,p,'pass')
    p.cycle++
    outcome(s,p,'develop')
    assert.equal(autoReview(e),undefined)
    p.cycle++
    outcome(s,p,'develop')
    const save=e.save,prior=structuredClone(s)
    e.save=()=>{throw Error('simulated disk problem')}
    assert.throws(()=>autoReview(e),/disk problem/)
    assert.deepEqual(s,prior)
    e.save=save
    const label=insights(s).patterns[0].label
    const key=autoReview(e)
    assert.ok(s.projects.find(x=>x.id===key).brief.includes(' · '+label+' (2 blocked cycles)'))
    hooks.develop=r=>{r.files=[{path:'public/style.css',find:'--side: 196px;',replace:'--side: 198px;'}]}
    for(let i=0;i<14&&s.queue.length;i++)await e.tick()
    const copy=s.projects.find(x=>x.id===key)
    assert.equal(copy.status,'Complete',copy.error)
    assert.ok(copy.checked&&copy.steps.some(x=>x.kind==='check'&&x.pass)&&copy.steps.some(x=>x.kind==='signoff'&&x.pass))
    assert.equal(s.cortex.progress.rows.length,3)
    assert.equal(s.cortex.progress.runs.length,1)
    assert.equal(autoReview(e),undefined)
    assert.equal(s.queue.length,0)
  })
  test('Continuity stops future grants during work and returns to the prior schedule on disable',async t=>{
    const {s,e,mem,signed}=setup(t)
    const p=await signed()
    mem('approve');mem('follow');mem('adaptive')
    s.settings.automatic=true
    s.active.push({kind:'lead'})
    mem('unfollow')
    mem('stopAdaptive')
    assert.ok(!s.cortex.notes[0].follow&&!s.cortex.adaptive)
    assert.throws(()=>mem('adaptive'))
    assert.throws(()=>mem('follow'))
    s.active=[]
    mem('adaptive')
    const before=s.improvementCount||0
    scheduled(e,p)
    assert.equal(s.improvementCount||0,before)
    mem('toggle',{enabled:false})
    scheduled(e,p)
    assert.equal(s.improvementCount,before+1)
    assert.ok(!s.cortex.adaptive)
    mem('toggle',{enabled:true})
    assert.ok(!s.cortex.adaptive)
  })
  test('Continuity counts a cycle only once even after 80 intervening events and a restart',t=>{
    const {s,root,create}=setup(t)
    const first=create('First')
    const p=s.projects.find(x=>x.id===first)
    p.cycle=1
    outcome(s,p,'lead')
    const id=create('Many')
    const q=s.projects.find(x=>x.id===id)
    for(q.cycle=1;q.cycle<=82;q.cycle++)outcome(s,q,'pass')
    savePin(root,s)
    const copy=JSON.parse(JSON.stringify(s))
    checkPin(root,copy)
    outcome(copy,copy.projects.find(x=>x.id===first),'lead')
    assert.equal(copy.cortex.progress.rows.length,80)
    assert.ok(copy.cortex.progress.rows.every(x=>x.kind==='pass'))
    forgetProject(copy,first)
    assert.ok(copy.cortex.progress.lastCycles.every(x=>x.project!==first))
  })
  test('Continuity falls back to the most frequent repeated stage and excludes permission overrides',t=>{
    const {s,e,mem,create}=setup(t)
    const id=create('Private')
    const p=s.projects.find(x=>x.id===id)
    mem('adaptive')
    for(const kind of ['lead','lead','check','check','check','develop','research','security']){
      p.cycle++;outcome(s,p,kind)
    }
    s.cortex.progress.score.window=3
    assert.equal(topic(s.cortex,Date.now()),'check')
    e.ownerReviewOnly=true
    assert.equal(autoReview(e),undefined)
    e.ownerReviewOnly=false
    s.settings.routing.mode='auto'
    assert.equal(autoReview(e),undefined)
    assert.equal(s.cortex.progress.runs.length,0)
  })
  test('Continuity editing clears a handoff and invalidates outdated decisions',async t=>{
    const {s,mem,signed}=setup(t)
    await signed()
    mem('approve')
    const n=s.cortex.notes[0]
    const version=n.version
    mem('follow')
    assert.throws(()=>mem('unfollow',{version}),/Memory changed/)
    mem('correct',{text:'Use a fresh receipt.'})
    assert.equal(n.follow,undefined)
    assert.throws(()=>mem('follow'))
  })
  test('Lead corrects only its own oversized C3 with all thirteen requirements still mandatory',async t=>{
    const {s,hooks,seen,start,create}=setup(t)
    const ids=Array.from({length:13},(_,i)=>'C'+(i+1))
    hooks.lead=r=>{r.criteria=ids.map(id=>({method:'inspection',requirement:'Inspect item '+id}))}
    hooks.check=r=>{r.coverage=ids.map(id=>({id,evidence:'Reviewer checked '+id,tests:[]}))}
    let attempts=0
    hooks.signoff=r=>{
      attempts++
      r.verification=ids.map(id=>({id,evidence:id==='C3'&&attempts===1?'x'.repeat(1201):'Lead checked '+id}))
    }
    const p=await start(create('Thirteen requirements'))
    assert.equal(p.status,'Complete',p.error)
    const leads=seen.filter(x=>x.task==='signoff')
    assert.equal(leads.length,2)
    assert.equal(leads[0].agent,leads[1].agent)
    assert.ok(leads[0].prompt.includes(ids.join(', ')))
    assert.match(leads[1].prompt,/Evidence for C3 exceeds 1200/)
    assert.ok(!leads[1].prompt.includes('x'.repeat(1201)))
    assert.deepEqual(seen.map(x=>x.task),['lead','research','develop','check','signoff','signoff'])
    assert.equal(p.steps.filter(x=>x.kind==='signoff').length,1)
    assert.equal(p.steps.at(-1).verification.length,13)
    assert.equal(p.steps.at(-1).verification[2].evidence,'Lead checked C3')
    assert.ok(p.checked&&p.steps.at(-1).signed===p.checked)
    assert.equal(s.settings.routing.reserve,20)
  })
  test('Lead distinguishes missing, duplicate, empty, unknown and overlong evidence without fabricating a value',()=>{
    const ids=['C1','C2','C3']
    const proof=ids.map(id=>({id,evidence:'Inspected '+id}))
    const check=rows=>leadProof(proof,rows)
    assert.throws(()=>check(proof.slice(0,2)),/Missing verification ID C3/)
    assert.throws(()=>check([...proof,proof[2]]),/Repeated verification ID C3/)
    assert.throws(()=>check([...proof,{id:'C4'}]),/extra entries.*C4/)
    assert.throws(()=>check([...proof,{id:'untrusted text'}]),err=>err.message.endsWith('at position 4.'))
    for(const evidence of ['',null,'   ',{}])
      assert.throws(()=>check([...proof.slice(0,2),{id:'C3',evidence}]),/written evidence for C3/)
    assert.throws(()=>check([...proof.slice(0,2),{id:'C3',evidence:'x'.repeat(1201)}]),/exceeds 1200/)
    proof[2].evidence='x'.repeat(1200)
    assert.deepEqual(check(proof.slice().reverse()),proof)
  })
  test('Lead stops on repeated format errors and never retries a real gap or changed work',async t=>{
    for(const mode of ['repeat','gap','changed','different']){
      const {s,e,hooks,seen,create,start}=setup(t)
      const id=create(mode)
      const p=s.projects.find(q=>q.id===id)
      hooks.signoff=r=>{
        if(mode==='different'&&p.leadCorrection)r.verification.push({id:'C999'})
        else r.verification[0].evidence=''
        if(mode==='gap')r.gaps=['Feature not checked']
        if(mode==='changed')p.files['notes.txt']='Something else'
      }
      await start(id)
      assert.equal(p.status,'Blocked',mode)
      assert.equal(p.checked,null)
      assert.equal(seen.filter(x=>x.task==='signoff').length,['repeat','different'].includes(mode)?2:1)
      if(mode==='different'){
        assert.match(p.error,/C999/)
        assert.equal(p.leadCorrection.reason,p.error)
        assert.match(leadRequest(p),/Unexpected verification ID C999/)
      }
      assert.equal(s.queue.length,0)
      assert.throws(()=>e.action({action:'approve',project:id}))
      if(mode==='repeat')assert.match(p.error,/written evidence for C1/)
    }
  })
  test('Stop handoffs stays available during Verify only and protects the next cycle',async t=>{
    for(const when of ['during','after']){
      const {s,e,mem,act,signed,start,seen,hooks}=setup(t)
      const p=await signed()
      mem('approve')
      const n=s.cortex.notes[0]
      const original=s.agents.find(x=>x.id===p.team.Developer)
      const replacement={...original,id:'next',name:'Robin'}
      s.agents.push(replacement)
      const read=a=>projection(s,p,{kind:'develop',project:p.id},a).items
      mem('follow')
      p.team.Developer=replacement.id
      assert.deepEqual(read(replacement),[n.text])
      hooks.develop=r=>{r.files=[]}
      act('verifyProject',{project:p.id})
      const finish=async()=>{
        for(let i=0;i<12&&s.queue.length;i++)await e.tick()
        assert.equal(p.status,'Complete',p.error)
        assert(p.auditOnly)
      }
      if(when==='after')await finish()
      else assert(s.queue.length&&p.auditOnly)
      assert.deepEqual(read(replacement),[])
      const saved=n.version
      mem('unfollow',{},n)
      assert(!n.follow)
      assert.throws(()=>mem('follow',{version:saved},n),/Memory changed/)
      if(when==='during')await finish()
      assert.throws(()=>mem('follow',{},n))
      seen.length=0
      await start(p.id)
      assert.equal(p.status,'Complete',p.error)
      const work=seen.filter(x=>x.agent===replacement.id)
      assert.ok(work.length&&work.every(x=>!x.prompt.includes(n.text)))
      assert.deepEqual(read(replacement),[])
      p.team.Developer=original.id
      assert.deepEqual(read(original),[n.text])
    }
  })
  test('Feedback after a second revision in the same repair cycle',async t=>{
   const {s,hooks,seen,start,create,act,e}=setup(t)
   let signoffs=0,dev=0
   hooks.develop=r=>{r.files=[{path:'notes.txt',content:'Revision '+(++dev)}]}
   hooks.signoff=r=>{
    signoffs++
    if(signoffs===1)r.verification=[]
    if(signoffs===2)Object.assign(r,{pass:false,summary:'Needs a second revision',gaps:['Repair it'],target:'develop'})
    if(signoffs===3)r.verification.push({id:'C999'})
   }
   const p=await start(create('Feedback synthetic'))
   assert.equal(p.status,'Blocked')
   assert.equal(signoffs,3)
   assert.equal(dev,2)
   assert.match(p.error,/C999/)
   assert(!p.checked)
   const reason=p.error
   act('start',{project:p.id,resume:true})
   await e.tick()
   const call=seen.at(-1)
   assert.equal(call.task,'signoff')
   assert.ok(call.prompt.includes(reason))
   assert.ok(!call.prompt.includes('Missing verification ID C1'))
   assert.equal(p.status,'Complete',p.error)
   assert.equal(signoffs,4)
   assert.equal(p.cycle,1)
  })
}
