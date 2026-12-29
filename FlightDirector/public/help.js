// Static, offline guidance. Never read a draft, call a provider or submit a form.
const topics = {
  Memory: [
    'Who receives a lesson?',
    'Your chief and a reviewer check every lesson separately. Choose Learn automatically or Ask me first. If either check fails, the team leaves it off.',
    'When it was used shows the advice sent and the next result. You can say whether the advice helped. Stop using turns off a lesson. You decide whether to share a checklist with another project.',
  ],
  Overview: [
    'Where should I start?',
    'Open Providers to check your accounts. Then describe a small project, who will use it and how you’ll know it works. Your chief of staff can draft a plan and choose a team.',
    'Try “Build a task list that remembers my tasks after I close the page. Test it on desktop and mobile. Keep deployment off.”',
  ],
  'Chief chat': [
    'What can I ask my chief?',
    'Start a project, ask for progress or name a project and describe a change. Review the proposed brief and team before starting work.',
    'The selected model receives the conversation and relevant context. Leave credentials out of messages and attachments. Type /usage for a local report without a model call.',
  ],
  Projects: [
    'Start fresh or bring in existing work',
    'New project creates a brief. Open folder and GitHub let you preview a handoff and select files to copy into this workspace. Review the team and scope before starting.',
    'Shelve a project to keep its history for later. Deleting permanently removes its FD copy, checks and Scout registrations. The original folder and repository stay in place.',
  ],
  Agents: [
    'Who does the work?',
    'A role tells the chief which jobs an agent can take. Select a name to change roles, instructions, memory or model connections. One agent can have several roles.',
    'Set a cloud model per role or choose Automatic. A listed model can also offer reasoning effort levels. Higher effort can use more quota. Roster choices save immediately and apply the next time a task starts. Running calls finish on their current model.',
  ],
  'Model route': [
    'Which model is actually working?',
    'During a task, Model route shows the active provider and the model when known. For an idle agent it predicts a small task in their primary role. The next assignment may use a different model.',
    'For example, an agent can research with one model and develop with another. See Flight Paths for live work or Usage → Call history for past calls.',
  ],
  connection: [
    'Which roles use this connection?',
    'A cloud connection lets each role use its own model. Automatic weighs task results, available quota and your routing policy. A named model can use a temporary fallback if you allow it.',
    'Local and hosted attachments apply to every role for this agent. Local models require an eligible policy. A hosted service receives task context, can bill separately and has no subscription meter here.',
  ],
  'Flight Paths': [
    'Read the live map',
    'Follow an agent to its provider. Dashed paths are queued. Faint paths marked Next predict an idle agent’s route. Select a provider or agent to see the work and routing decisions.',
    'Simulate weekly reserve previews future choices without sending a prompt or changing active work. Choose Live to return.',
  ],
  Scouts: [
    'What can Scouts do?',
    'Choose Add project Scout to connect a project. For instructions, open Alert settings and setup guide and choose Setup guide. Each person gets a separate connection key (a token) to send alerts to their own workspace. Keep it private.',
    'Use Test my alerts for the local bell and optional desktop notification. Run the host test to verify delivery from a project. Automatic repairs can use your AI allowance. Deployment still needs approval.',
  ],
  'Scout status': [
    'Which Scouts are online?',
    'The count includes the GitHub Scout after a successful check and project Scouts that reported within three minutes. An online Scout can report a problem with the app it watches.',
    'GitHub checks every five minutes while Flight Director runs. A failed check shows Retry pending. Six minutes without a successful check shows Overdue. Waiting means the Scout has never checked in. Manage Scouts opens setup and alert controls.',
  ],
  'GitHub Scout': [
    'Where do review alerts go?',
    'On the computer where you review Flight Director, open GitHub Scout and choose Enable GitHub Scout after connecting GitHub. It checks the private FD repository every five minutes while FD runs. The first check lists open work. New open issues and pull requests appear in the bell. A proposal reporting both reviews passed also gets a link in Chief chat.',
    'It needs repository read access. It cannot merge, start a project or publish an update. A branch push alone does not trigger an alert.',
  ],
  'Dream Lab': [
    'What happens during a dream?',
    'Pick an agent, a time limit and an optional topic. The clock starts at the first assignment. Finished rounds appear in the journal and can use model quota.',
    'Open a dream by its title. Ask the chief about selected rounds or create a draft directly. Advice can use a cloud provider even in Local first. Use Local only to keep advice local. Expand the card to add an idea to an existing project or continue dreaming. Steer the next session with a new direction and choose full history or recent excerpts. Shelve keeps the rounds for later.',
  ],
  Learning: [
    'How does the team learn?',
    'Model recommendations use task results, ratings, benchmark scores and remaining quota. Rate a result to give feedback. A benchmark helps compare models and cannot approve a project.',
    'With Cortex off, the team can use up to six shared lessons across projects. Turn off a lesson to stop future use. With Cortex on, older lessons and agent memories are paused. Open Memory to see what the team is learning now.',
  ],
  'Scheduled benchmarks': [
    'Will these tests use my allowance?',
    'Cloud benchmarks send small synthetic tasks when work is idle. They use subscription quota and exclude project files and agent memories. Fresh readings and a buffer above your reserve are required.',
    'Adaptive pace can use spare quota near a reset. Weekly limits each provider to one attempt per seven days. Pause testing under Settings → Edit preferences.',
  ],
  improve: [
    'Where does my improvement go?',
    'Your team uses your providers and quota to work on a separate copy of FD. The installed app stays unchanged. You can inspect the result and export a reviewed proposal.',
    'Choose Send proposal for review after both checks pass, or enable automatic sharing for this request. The team receives your title, review note and changed files in private GitHub. Without access, download the proposal and send the file privately.',
  ],
  Usage: [
    'How much can I still use?',
    'Weekly and 5h show the percentage left across your account, including work outside FD. The lowest reported balance governs routing. A missing reading is unknown. Weekly only means the account reports a single weekly allowance.',
    'With a 20% reserve, 84% weekly and 18% in the five-hour window, automatic work waits or uses an eligible alternative. Check reset times and actual calls in Usage.',
  ],
  Providers: [
    'How do I connect a provider?',
    'Choose one service you already use. Open its setup guide if the tool is missing. Sign in through that service, then come back to Providers. Never paste a password or key here.',
    'A connection test uses a little of your plan. A successful test tells you the service answered at that time. Edit preferences controls which services may receive project work. Only select services you trust.',
  ],
  Settings: [
    'Which settings affect the whole team?',
    'Edit preferences controls parallel jobs, eligible providers, quota reserves, benchmark frequency and repair attempts across projects. Agent profiles control individual assignments.',
    'Software updates has its own controls. Migration exports your private workspace. Keep that archive separate from anything you share for review.',
  ],
  routing: [
    'How are calls assigned?',
    'Cloud only keeps automatic work on enabled cloud providers. Cloud + assigned local models lets you attach Ollama to an individual agent. Local first favors eligible local models. Local only pauses work that cannot run locally.',
    'Selection priority changes how quality, remaining allowance and speed are weighed. Check Usage for the reason behind each call.',
  ],
  'Software updates': [
    'When will FD restart?',
    'In the desktop runtime, background checks can fetch a signed update. If idle restarts are enabled, FD waits for a quiet minute with no active or queued jobs and gives a 15-second warning. Drafts and open dialogs postpone the restart.',
    'Postpone delays an update for 24 hours. Turn off automatic updates stops background checks and automatic installation. Manual checks remain available. The portable server needs the desktop runtime for automatic updates.',
  ],
  Migration: [
    'What does the portable ZIP contain?',
    'The archive includes project files, history, memories, local releases and custom hooks. It is unencrypted and hooks can contain secrets. Store it privately and never commit it to a repository.',
    'Finish or pause work before moving. Reconnect providers, re-enter hosted keys and check Scout connections on the destination computer.',
  ],
  takeover: [
    'What does Project Takeover copy?',
    'Attach handoff notes or a Cloudroom project summary. Review the draft HANDOFF.md, resolve unknowns and choose the files your lead needs. The preview uses local rules and makes no model calls.',
    'Saving creates a snapshot in FD with deployment off. Folder writes require a separate opt-in. Starting work can send the approved handoff and selected files to assigned models.',
  ],
  github: [
    'What can FD do on GitHub?',
    'Connecting uses your GitHub CLI account. Select a repository and branch to import a snapshot. Read access is the default. Saving in FD leaves the original repository unchanged.',
    'Enable pull requests per repository. For project changes, review the exact files and approve submission after both reviews. A new branch or PR may trigger repository automation. Merging stays with maintainers.',
  ],
  'Browser tests': [
    'What does a passing test prove?',
    'The browser runner checks saved scenarios on desktop and mobile views in Chromium. It can install packages, build supported apps and start local services. Only run trusted projects.',
    'Required blocks release without a tested web app. Inspect observed results for the exact assertions. A pass covers those checks on that revision. The reviewer and lead still check the rest of the brief.',
  ],
  Acceptance: [
    'When is a project complete?',
    'The lead sets criteria. Research and development hand off their work. An independent reviewer checks the revision against the brief and test results. Failed checks can return to development for fixes and retesting.',
    'The lead verifies the evidence before sign-off. Verify only audits the current files. Start a repair cycle to allow changes. A completed review alone does not deploy the app.',
  ],
  deploy: [
    'Does selecting deployment publish the app?',
    'Choose where you want to use your project. A website runs in a browser. Mac apps often come in a .dmg file, Windows installers in an .exe file. Linux setup varies by system.',
    'Choosing a platform tells the team what to make. By default, approving a release saves a local release ZIP on your computer. Sending files elsewhere needs a connected delivery service and your approval.',
  ],
  Activity: [
    'What is recorded here?',
    'Check recent workspace events, handoffs, failed calls and reviews. Open a linked project for its full work history and acceptance evidence.',
    'The bell collects alerts. Usage → Call history shows the actual providers, reported models and routing decisions.',
  ],
}

const circle =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.25"/><path d="M12 11v5M12 7.5v.25"/></svg>'
export function info(topic) {
  if (!Object.hasOwn(topics, topic)) return ''
  const label = topics[topic][0]
  return `<button type="button" class="fd-info" data-help="${topic}" aria-label="${label}" title="${label}" aria-haspopup="dialog">${circle}</button>`
}

export function showHelp(trigger, { I, go }) {
  const key = trigger.dataset.help
  if (!Object.hasOwn(topics, key)) return
  const [name, explanation, note] = topics[key]
  // A separate native dialog leaves the original form, focus and draft intact.
  const box = document.createElement('dialog')
  box.className = 'fd-explain'
  box.setAttribute('aria-labelledby', 'fd-question')
  box.setAttribute('aria-describedby', 'fd-answer fd-detail')
  const canLeave = !document.querySelector('dialog[open], .fd-about')
  box.innerHTML = `<div class="between"><span class="row yellow">${circle} Flight Director</span>
    <button type="button" class="icon" aria-label="Close help" autofocus>${I('X')}</button></div>
    <h2 id="fd-question">${name}</h2><p id="fd-answer">${explanation}</p><p id="fd-detail">${note}</p>
    ${canLeave ? '<button type="button" class="link">About Flight Director ' + I('ArrowRight', 15) + '</button>' : ''}`
  document.body.append(box)
  box.querySelector('.icon').onclick = () => box.close()
  if (canLeave) box.querySelector('.link').onclick = () => box.close('about')
  box.addEventListener('click', (e) => {
    if (e.target !== box) return
    const r = box.getBoundingClientRect()
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      box.close()
  })
  box.addEventListener(
    'close',
    () => {
      box.remove()
      if (box.returnValue === 'about') go('About')
      else if (!trigger.isConnected)
        document
          .querySelector(`[data-help="${CSS.escape(key)}"]`)
          ?.focus({ preventScroll: true })
    },
    { once: true },
  )
  box.showModal()
}

// Use the same role emblems as the roster. This diagram describes roles,
// without implying that anyone is currently assigned or online.
function teamMap(avatar) {
  const roles = [
    ['Lead', 'Project lead', 50, 16],
    ['Researcher', 'Research', 19, 38],
    ['Developer', 'Development', 81, 38],
    ['Reviewer', 'Review', 30, 78],
    ['Deployment', 'Deployment', 70, 78],
  ]
  return `<div class="fd-team" aria-hidden="true">
    <svg viewBox="0 0 420 260" fill="none" stroke="#ffd05a" stroke-opacity=".23">
      <circle cx="210" cy="130" r="40"/><circle cx="210" cy="130" r="51" stroke-dasharray="2 6"/>
      <ellipse cx="210" cy="130" rx="141" ry="89" stroke-dasharray="4 6"/>
      <ellipse cx="210" cy="130" rx="183" ry="114" stroke-opacity=".1"/>
      <ellipse cx="210" cy="130" rx="220" ry="142" stroke-opacity=".06"/>
      <path d="M210 130V42M80 99C152 99 140 130 210 130S268 99 340 99M126 203C165 203 169 130 210 130S255 203 294 203" stroke-opacity=".6"/>
      <path d="M210 130V42M80 99C152 99 140 130 210 130S268 99 340 99M126 203C165 203 169 130 210 130S255 203 294 203" stroke-dasharray="1 12" stroke-width="2.5" stroke-linecap="round" stroke-opacity=".86"/>
    </svg>
    <div class="fd-chief">${avatar({ role: 'Chief' })}</div>
    ${roles
      .map(
        ([role, label, x, y]) =>
          `<div style="left:${x}%;top:${y}%">${avatar({ role })}<small>${label}</small></div>`,
      )
      .join('')}
  </div>`
}

export function about(s, { esc, I, btn, avatar, tabs }) {
  const chief = esc(s.agents[0].name)
  const steps = [
    [
      'MessageSquare',
      'Describe the goal',
      'Start in Chief chat or import a folder or GitHub repo with handoff notes.',
      'takeover',
    ],
    [
      'Users',
      'Assign the team',
      'Review the brief and roles. The lead sets criteria and assigns the work.',
      'Agents',
    ],
    [
      'ShieldCheck',
      'Build and verify',
      'The team fixes failed checks, reruns saved tests and gets lead sign-off.',
      'Acceptance',
    ],
    [
      'Rocket',
      'Approve delivery',
      'Keep the result local or authorize a release for the reviewed revision.',
      'deploy',
    ],
  ]
  const links = [
    ['Providers', 'Connect Codex, Claude or Antigravity'],
    ['Agents', 'Choose roles, models and instructions'],
    ['Flight Paths', 'Watch active jobs and model handoffs'],
    ['Usage', 'Check weekly and five-hour limits'],
    ['Dream Lab', 'Give an agent time to explore an idea'],
    ['Memory', 'See what your team learned and decide when to use it'],
    ['Learning', 'Compare results and propose improvements'],
    ['Scouts', 'Monitor project health and GitHub activity'],
    ['Settings', 'Manage updates, backups and routing'],
  ]
  return `<article class="fd-about" aria-label="About Flight Director">
    <div class="card fd-intro">
      <div>
        <h1 aria-label="Flight Director"><img width="44" height="44" src="mark.svg" alt=""><span>Flight<b>/</b><em>Director</em></span></h1>
        <small>Version ${esc(s.version)} <span>·</span> ${s.desktop ? 'Desktop' : 'Portable server'}</small>
        <p>Tell <strong>${chief}</strong> what you want to build. Your AI chief of staff coordinates projects, matches agents to tasks and tracks subscription limits. You decide what ships.</p>
        <div class="cluster">${btn('tour', 'Take the tour', 'Compass', 'primary')}${btn('tab', 'Talk to ' + s.agents[0].name, 'MessageSquare', 'secondary', 'Chief chat')}${btn('tab', 'Open projects', 'Layers', 'secondary', 'Projects')}</div>
      </div>
      ${teamMap(avatar)}
    </div>
    <section><h2>How a project works</h2>
      <div class="card fd-walk">${steps
        .map(
          ([symbol, title, text, key], i) =>
            `<div><div class="fd-step">${I(symbol, 18)}<span>0${i + 1}</span></div>
        <h3>${title}${info(key)}</h3><p>${text}</p></div>`,
        )
        .join('')}</div>
    </section>
    <section><h2>Explore the workspace</h2>
      <div class="fd-links">${links
        .map(
          ([tab, text]) =>
            `<div class="card"><button type="button" data-go="tab" data-val="${tab}">${I(tabs[tab], 19)}
          <span>${tab}<small>${text}</small></span></button>${info(tab)}</div>`,
        )
        .join('')}</div>
    </section>
    <section><h2>How can I improve Flight Director?${info('improve')}</h2>
      <div class="fd-privacy card">${I('GitBranch', 20)}
        <p>Choose <strong>Learning → Improve Flight Director</strong> to try an idea on a separate copy. Choose Send proposal for review after both checks pass, or opt in to automatic sharing for this request. The reviewer and project lead must both approve the changes before submission.</p>
      </div>
    </section>
    <section><h2>What stays private?</h2>
      <div class="fd-privacy card">${I('HardDrive', 20)}
        <p>The workspace lives on this computer. Assigned models can receive files, messages, recent memories and shared lessons. Keep secrets out of prompts and source copies. Review what you share before submitting changes to GitHub.</p>
      </div>
    </section>
  </article>`
}

// Reading aids for common testing terms. Never rewrite the saved advice or send a request.
function lessonQuestion(text) {
  const topics = [
    [/\b(keystrokes?|per-keystroke)\b/i, 'Can someone make a change without losing information while they type?'],
    [/\b(runner cannot|runner-impossible)\b/i, 'Which checks need a person or another tool?'],
    [/\b(screen readers?|observed speech)\b/i, 'Did someone check what the screen reader actually said?'],
    [/\b(preregistered|preregistration)\b/i, 'Did someone other than the builder decide the tests and passing score in advance?'],
    [/\b(fixtures?|prerequisites)\b/i, 'Did we have the right instructions and sample data to run the test?'],
    [/\b(UI copy|guard condition)\b/i, 'Does the app do what the words on the screen promise?'],
    [/\b(copy-only|literal source string)\b/i, 'Did we check the exact wording that people will see?'],
    [/\b(inspection-only|unexecuted)\b/i, 'What did we check ourselves, what did others report, and what is still unknown?'],
    [/\b(same assertion|failing assertion)\b/i, 'Did the exact test that failed pass after the fix?'],
    [/\b(source hash|exact revision)\b/i, 'Was this feature tested on the version we plan to use?'],
    [/\b(per-assertion|attributable assertions?)\b/i, 'Can we show a result for every check we say passed?'],
    [/\b(static traces?|observed outcomes?|execution evidence|recorded actual results|observed, reproducible)\b/i, 'What actually happened when we ran the tests?'],
  ]
  return topics.find(([pattern]) => pattern.test(text))?.[1]
}

export function sharedLessons(s,{btn,empty,esc}) {
  const paused = s.cortex?.enabled || s.cortex?.locked
  const memory = btn('tab','Open Memory','BookOpen','secondary','Memory')
  const intro = paused
    ? '<p>'+(s.cortex.locked ? 'Learning is paused for safety.' : 'Cortex is on. Your team can use checked project lessons. Older tips are paused.')+' Your saved tips are still here.</p>'+memory
    : '<p>These tips can help on other projects. The team can send up to six of the newest available tips to its AI services. Turning one off stops future use.</p>'
  if (!s.lessons.length) return paused ? intro : empty('BrainCircuit','No shared lessons yet','After a review, useful tips can appear here. Tips from failed reviews start turned off.')
  const [first, end] = s.legacyLearning?.lessons ?? [0,0]
  let available = 0
  const rows = s.lessons.map((l,i)=>{
    const source = s.projects.find(p=>p.id===l.project)
    const local = (i>=first && i<end) || l.reviewOnly || source?.improvement?.review
    const on = !paused && !local && l.active
    if (on) available++
    const waiting = on && available > 6
    const label = local ? 'Saved only' : paused ? 'Paused' : !on ? 'Off' : waiting ? 'On · Waiting' : 'On'
    const hint = local ? 'Kept here for reference. Your team cannot use this tip.' :
      waiting ? 'Only the six newest eligible tips are used. This one is farther down the list.' : ''
    const question = lessonQuestion(l.text)
    const action = paused || local ? '' : btn('lesson',on?'Turn off':'Turn on','', 'secondary',l.id)
    const original = '<p class="prose">'+esc(l.text)+'</p>'
    return '<article class="lesson-row"><div class="between"><small class="break">'+esc(source?.name||'Past project')+'</small><span class="pill '+(on&&!waiting?'ok':'')+'">'+label+'</span></div>'+
      (question ? '<h3>'+esc(question)+'</h3>' : original)+
      (hint?'<small>'+hint+'</small>':'')+
      (question?'<details data-fold="tip-'+esc(l.id)+'"><summary>Original lesson'+(action?' and controls':'')+'</summary>'+original+action+'</details>':action)+'</article>'
  }).join('')
  return '<div class="lesson-list">'+intro+(paused?'<details data-fold="archive"><summary>View older tips ('+s.lessons.length+')</summary>'+rows+'</details>':rows)+'</div>'
}

// Memory page and lesson controls
const everyday = {
  retry: 'If someone tries again after a slow response, don’t count the same request twice.',
  edit: 'When someone changes a number, keep the information they already entered for everyone still on the list.',
  order: 'If an older request finishes late, check that it doesn’t undo the person’s latest choice.',
  identity: 'Check that two different actions stay separate and that trying the same action again doesn’t count twice.',
  restore: 'After moving or restoring a project, check that removed items and old permissions stay off.',
}
let section = 'Lessons'
const sections = ['Lessons', 'When it was used', 'Unanswered questions']
export function memoryTab(key) {
  if (sections.includes(key)) section = key
}
function destinations(s, n) {
  return s.projects.filter(p => p.id !== n.project && !p.self && !p.improvement && !p.auditOnly &&
    !n.grants.some(g => g.target === p.id) && n.team.some(t => p.team[t.role] === t.agent))
}
function name(s, id) {
  return s.projects.find(p => p.id === id)?.name || 'Deleted project'
}
function status(n) {
  if (n.status === 'revoked') return 'Turned off'
  if (n.status === 'retired') return 'No longer used'
  if (n.status === 'approved') return 'In use'
  if (n.needsEdit || n.hold) return 'Needs attention'
  if (n.votes.length === 2) return 'Your decision'
  return n.waiting || (n.votes.length ? 'Waiting for a second opinion' : 'Waiting for the first check')
}
const ratings=[
  {id:'unsure',name:'Not sure'},
  {id:'helped',name:'It helped'},
  {id:'missed',name:'It didn’t help'},
]
// These are local comparisons for the owner. No model calls, changes to
// lessons or automatic permission to act on the suggestions.
function suggestions(s,esc,stamp){
  const c=s.cortex
  const rows=[]
  for(const p of s.projects){
    const tips=c.notes.filter(n=>n.project===p.id&&n.status==='approved')
    const first=new Map(),similar=new Map()
    const add=(why,what,details)=>rows.push('<div class="memory-text"><strong>'+esc(p.name)+' · '+why+
      '</strong><p>'+what+'</p><details><summary>See why</summary>'+details+'</details></div>')
    for(const n of tips){
      const line=t=>'<p>'+stamp(t.created)+' · '+esc(t.text)+'</p>'
      if(Date.now()-n.created>=90*86400000)add('Worth another look',
        'This lesson is at least 90 days old. Check that it still fits before you edit it or stop using it.',line(n))
      const key=n.text.trim()
      if(first.has(key)){
        add('Same advice twice','Compare who uses these lessons before turning either one off.',line(first.get(key))+line(n))
        continue
      }
      first.set(key,n)
      const text=key.toLowerCase().replace(/\b(?:do not|don['’]t|never|not|always)\b/gu,' ').replace(/\s+/g,' ').trim()
      const negative=/\b(?:not|never|don['’]t)\b/u.test(key.toLowerCase())
      const prior=similar.get(text)
      if(text.length>=8&&prior&&prior.negative!==negative)add('These may disagree',
        'Compare both lessons with your latest instructions. Edit the one that needs another check.',line(prior.n)+line(n))
      else similar.set(text,{n,negative})
    }
    const findings=new Map()
    const failed=new Set(c.events.filter(x=>x.project===p.id&&x.stage==='check'&&x.pass===false).map(x=>x.call))
    for(const t of p.steps){
      if(t.kind!=='check'||t.pass!==false||!t.call||!failed.has(t.call)||!Array.isArray(t.gaps))continue
      for(const gap of t.gaps){
        if(typeof gap!=='string'||!gap.trim())continue
        const key=gap.trim()
        if(!findings.has(key))findings.set(key,new Set())
        findings.get(key).add(t.cycle)
      }
    }
    for(const [gap,cycles] of findings)if(cycles.size>=2)add('The same concern came up again',
      'A reviewer reported this in '+cycles.size+' rounds of work. It may already be fixed. Ask the team to test it next time.',
      '<p>'+esc(gap)+'</p><small>Project cycles '+[...cycles].map(esc).join(', ')+'</small>')
  }
  return rows.length?'<details data-fold="memory-suggestions"><summary>Things to check · '+rows.length+'</summary><p>'+esc(s.agents[0]?.name||'Your chief')+' compared wording and dates on this computer. These are clues. No lessons were changed.</p>'+
    rows.join('')+'</details>':''
}
export function memoryView(s, {title, btn, card, empty, stamp, esc}) {
  const c = s.cortex || {enabled:false, notes:[], recalls:[]}
  const agent = id => esc(s.agents.find(a => a.id === id)?.name || 'Former agent')
  const action = (label, op, n, target, primary=false) =>
    btn('memory', label, '', primary?'primary':'secondary', JSON.stringify([op,n?.id,target]))
  const mode = c.mode === 'auto' ? 'Learn automatically' : 'Ask me first'
  const heading = title('Memory', c.locked ? 'Paused for safety' : c.enabled ? 'Cortex is on · '+mode : 'Cortex is off',
    c.locked ? '' : (c.enabled?action('Learning options','mode'):'')+
    action(c.enabled?'Turn off Cortex':'Turn on Cortex','toggle',null,null,!c.enabled))
  if (c.locked) return heading + card('Learning paused',
    '<p>The saved lessons don’t match this workspace. Nothing will be reused. Restore a matching copy or start with empty memory.</p>',
    action('Reset locked memory','reset'))
  const notice = '<p>' + (c.enabled ?
    'Your chief and a second agent check each new lesson. Older shared lessons and agent memories are paused. '+(c.mode==='auto'?'They must both agree before a new lesson is used.':'You decide which lessons to use after both checks.') :
    'Your team can use its usual memories and shared lessons. Turn on Cortex to check new lessons before using them.')+'</p>'
  if (!c.enabled && !c.notes.length && !s.usage.some(u=>u.fieldChecks?.unresolved?.length)) return heading + card('Help your team learn from finished work',notice+
    '<ol class="memory-steps"><li><strong>The team spots a useful lesson</strong><p>For example, tapping “Pay” twice should never charge someone twice.</p></li><li><strong>Two people on your AI team check it</strong><p>Your chief and a reviewer each look at what actually happened. If either has doubts, the lesson stays off.</p></li><li><strong>You choose how much to do</strong><p>Let the team remember good advice automatically or ask you first. You can see every decision here and turn a lesson off anytime.</p></li></ol>')
  const page = heading + notice + (c.enabled?progressPanel(s,card,action,esc,stamp):'') + '<div class="cluster memory-tabs">'+sections.map(k=>
    btn('memory-tab',k,'',k===section?'primary':'secondary',k)).join('')+'</div>'
  if (section==='Unanswered questions') {
    const calls=s.usage.filter(u=>u.fieldChecks?.unresolved.length).reverse()
    return page+(calls.map(u=>card(name(s,u.project),'<p>'+agent(u.agent)+' · '+stamp(u.time)+'</p>'+
      u.fieldChecks.values.map((v,i)=>'<p>Question '+(i+1)+' · '+(v==='?'?
        ({invalid:'Answer could not be read',incomplete:'Partly answered',clarification:'Needs more information'}[u.fieldChecks.unresolved.find(x=>x.index===i)?.reason]):
        'Answer saved · '+esc(v))+'</p>').join(''))).join('')||
      empty('BookOpen','No unanswered questions','If a reviewer needs more information, you’ll see which answers are missing.'))
  }
  if (section==='When it was used') return page+'<p>These are the last 200 requests with advice. A passing result alone can’t tell us if the advice helped.</p><div class="stack">'+(c.recalls.map(x=>card(name(s,x.project),
    '<p>'+agent(x.agent)+' · '+esc(x.role)+' · '+stamp(x.time)+'</p>'+
    '<strong>'+(!x.result?'No confirmed result':x.result.passed?'The work passed review and the final check':
      x.result.stage==='signoff'?'The final check found a problem':'The reviewer asked for changes')+'</strong>'+
    x.items.map(i=>{
      const n=c.notes.find(t=>t.id===i.note)
      return '<div class="memory-text stack"><small>'+(i.scope==='shared'?'Shared checklist':'Project lesson')+'</small><p>'+esc(i.text)+'</p>'+
        (Number.isInteger(i.matches)?'<small>'+(i.matches?'Matches words in the task':'Available for this role · no matching words')+
          (i.preference==='helped'?' · Earlier feedback favored this tip':i.preference==='missed'?' · Earlier feedback lowered its priority':'')+'</small>':'')+
        (i.rating?'<p>Your answer · '+esc(ratings.find(r=>r.id===i.rating)?.name)+'</p>':'')+
        (c.enabled&&x.result&&n&&n.status!=='revoked'?action(i.rating?'Change answer':'Did this help?','rate',n,x.call):'')+'</div>'
    }).join('')+
    '<details><summary>Model and request details</summary><small class="break">'+esc(x.provider)+' · '+esc(x.model)+' · '+esc(x.call)+'</small>'+
    (x.result?'<p>Checked '+stamp(x.result.time)+' · '+esc(x.result.call)+'</p><small class="break">Version checked · '+esc(x.result.revision||'Unknown')+'</small>':'')+'</details>')).join('')||
    empty('BookOpen','No lessons sent yet','You’ll see advice here when the team starts work.'))+'</div>'
  const recommendations=(s.checklistSuggestions||[]).map(x=>{
    const n=c.notes.find(note=>note.id===x.note)
    if(!n)return ''
    return card('A tip for '+name(s,x.target),'<div class="stack memory-body"><p>'+esc(everyday[n.match])+'</p>'+
      '<small>Words in this project match a checklist from '+esc(name(s,n.project))+'. Nothing has been shared.</small>'+
      '<div>'+action('Review suggestion','suggest',n,x.target)+'</div></div>')
  }).join('')
  return page+'<div class="stack">'+recommendations+(c.enabled?suggestions(s,esc,stamp):'')+(c.notes.map(n=>{
    const editable=c.enabled && !['retired','revoked'].includes(n.status)
    const draft=editable && n.status==='draft'
    const p=s.projects.find(q=>q.id===n.project)
    const votes=n.votes||[]
    const proof=[n.review,n.lead].map(id=>p?.steps.find(t=>t.call===id)).map(t=>t?
      '<p><b>'+esc(t.name)+' · '+(t.kind==='check'?'Project review':'Final check')+'</b> · '+stamp(t.time)+'</p>'+
      (t.coverage||t.verification||[]).map(x=>'<p>'+esc(x.id)+' · '+esc(x.evidence)+'</p>').join(''):'<p>Evidence unavailable</p>').join('')
    const sent=c.recalls.filter(x=>x.project===n.project&&x.items.some(i=>i.note===n.id&&i.approval===n.approval&&i.text===n.text))
    const count=n.status==='draft'?0:sent.length
    const total=rating=>sent.filter(x=>x.items.some(i=>i.note===n.id&&i.rating===rating)).length
    const summary=everyday[n.match] || (votes[0]?.agree ? votes[0].why : n.text)
    const badge=!c.enabled && n.status==='approved'?'Paused':status(n)
    return card(name(s,n.project),'<div class="stack memory-body">'+
      '<div class="memory-text">'+esc(summary)+'</div>'+
      '<div class="cluster">'+votes.map(v=>'<strong class="'+(v.agree?'green':'yellow')+'">'+agent(v.agent)+(v.agree?' agreed':' has doubts')+'</strong>').join('')+'</div>'+
      (votes.some(v=>!v.agree)?'<p>'+esc(votes.find(v=>!v.agree).why)+'</p>':'')+
      (draft&&n.hold?'<p class="yellow">'+esc(n.hold)+'</p>':'')+
      (draft&&n.needsEdit?'<p class="yellow">This is a preview. Shorten the lesson before the team checks it.</p>':'')+
      (n.status==='retired'?'<p>A later project check failed. We stopped using this lesson. A new check can create a separate lesson.</p>':'')+
      (n.follow&&n.status==='approved'?'<p>New people in the same roles on this project can also use this lesson.</p>':'')+
      sent.filter(x=>x.items.some(i=>i.note===n.id&&i.from)).slice(0,3).map(x=>'<small>Passed from '+agent(x.items.find(i=>i.note===n.id).from)+' to '+agent(x.agent)+' · '+esc(x.role)+' · '+esc(x.provider||'')+' · '+esc(x.model||'Model not recorded')+' · '+stamp(x.time)+'</small>').join('')+
      '<small>For '+n.team.map(t=>agent(t.agent)).join(', ')+' · Sent '+count+(count===1?' time':' times')+' on this project in recent work</small>'+
      (count?'<small>Work passed both checks after '+sent.filter(x=>x.result?.passed).length+' of these requests. Changes were requested after '+sent.filter(x=>x.result&&!x.result.passed).length+'. Other results are unknown.</small>'+
        '<small>Your answers · '+total('helped')+' helpful · '+total('missed')+' unhelpful · '+total('unsure')+' unsure. See When it was used to give feedback.</small>':'')+
      '<div class="cluster">'+(draft&&votes.length===2&&!n.hold?action('Use this lesson','approve',n,null,true):'')+
      (draft&&n.hold?action('Check again','retry',n):'')+
      (editable&&n.status==='approved'?(n.follow?action('Stop handoffs','unfollow',n):action('Pass on to replacements','follow',n)):'')+
      (editable&&n.status==='approved'&&n.match&&destinations(s,n).length?action('Share with a project','offer',n):'')+
      (editable?action('Edit lesson','correct',n):'')+(n.status!=='revoked'?action('Stop using','revoke',n):'')+'</div>'+
      n.grants.map(g=>'<div class="memory-share"><strong>'+esc(name(s,g.target))+' · '+(g.accepted?'Shared':'Waiting for your decision')+'</strong><p>'+esc(s.playbooks[g.key])+'</p><div class="cluster">'+
        (editable&&!g.accepted?action('Review offer','accept',n,g.target,true):'')+(editable?action('Remove','remove',n,g.target):'')+'</div></div>').join('')+
      '<details><summary>How we checked this · '+stamp(n.created)+'</summary>'+
      '<p><b>Exact lesson for the team</b></p><p>'+esc(n.text)+'</p>'+
      votes.map(v=>'<p>'+agent(v.agent)+' · '+esc(v.provider)+' · '+esc(v.model)+' · '+stamp(v.time)+'</p><p>'+esc(v.why)+'</p>').join('')+
      '<small>Signed revision '+esc(n.signed)+'</small>'+proof+
      n.history.map(h=>'<p>'+stamp(h.time)+' · '+esc(h.op)+(h.target?' · '+esc(name(s,h.target)):'')+(h.previous?' · Previously “'+esc(h.previous)+'”':'')+'</p>').join('')+'</details></div>',
      '<strong class="'+(badge==='In use'?'green':'yellow')+'">'+esc(badge)+'</strong>')
  }).join('')||empty('BookOpen','Your first lesson will appear here','When a reviewer suggests a tip and the project lead signs off, two other agents check it. Older lessons stay under Learning.'))+'</div>'
}
export function memoryDialog(s,value,{esc,submit,area,modal,select}){
  const [op,id,target]=JSON.parse(value), c=s.cortex, n=c?.notes.find(x=>x.id===id)
  const hidden=(key,v)=>'<input type="hidden" name="'+key+'" value="'+esc(v)+'">'
  const show=(title,body,label)=>modal(title,'cortex',hidden('op',op)+(n?hidden('note',id)+hidden('version',n.version):'')+body+submit(label))
  if(op==='investigate'||op==='dismissPattern'){
    const x=s.insights?.patterns.find(x=>x.token===id)
    if(!x)throw Error('This pattern changed. Reopen Self-Improvement.')
    const body=hidden('pattern',id)+'<p>'+esc(x.label)+' · '+x.count+' cycles</p>'
    if(op==='dismissPattern')return show('Dismiss this pattern?',body+'<p>Hide it from automatic and manual investigations until a new work cycle has the same problem. The history stays here.</p>','Dismiss pattern')
    return show('Start one investigation?',body+hidden('confirm','local')+'<p>Your cloud AI team will see FD source, team names, the step, a general problem label and a count. Your project files and original error messages stay here.</p><p>This uses your allowance. Both limits must have more than '+Math.max(30,10+Number(s.settings.routing.reserve))+'% left. Only one investigation can start every seven days. No upload to GitHub or installation. Watch in Flight Paths.</p>','Start investigation')
  }
  if(op==='reset')return show('Reset locked memory',hidden('confirm','reset')+'<p>Start with empty Cortex memory, turned off. The old records will stay separate on this computer. Your usual agent memories will work again.</p>','Reset memory')
  if(op==='toggle'&&c?.enabled)return show('Turn off Cortex',hidden('enabled',false)+'<p>Stop checking and using lessons. Your usual agent memories resume. Your history stays here. Shared lessons resume when you turn Cortex back on. To end sharing with replacements, choose Stop handoffs on the lesson first. Automatic investigations stop. Your previous five-cycle setting applies again.</p>','Turn off')
  const threshold = Math.max(30,Number(s.settings?.routing?.reserve||0)+10)
  if(op==='toggle'||op==='mode')return show('How should your team learn?',hidden('enabled',true)+
    [['auto','Learn automatically','Use new lessons on this project when both checks pass. You can review them anytime.'],
     ['manual','Ask me first','Show me each checked lesson. Wait for my approval before using it.']].map(([key,title,desc])=>
     '<label class="row memory-choice"><input type="radio" required name="mode" value="'+key+'" '+((c?.mode||'manual')===key?'checked':'')+'><span>'+title+'<small>'+desc+'</small></span></label>').join('')+
    '<p>This pauses older shared lessons and agent memories. You can turn Cortex off to use them again. You choose whether to share a checklist with another project.</p><p>Two AI services see each proposed tip and a short account of the tests. This uses your subscriptions. Leave out private details. Workspace backups exclude Cortex. Save approved tips separately in Memory.</p><details><summary>Who checks each tip and when?</summary><p>Your chief uses Gemini Neon High. A different reviewer or researcher uses Claude Opus. The person who suggested the tip cannot approve it. '+(threshold>=100?'Your current reserve leaves too little for these checks.': 'Both the weekly and five-hour balances must be above '+threshold+'% for the service doing the check.')+'</p></details>',op==='toggle'?'Enable Cortex':'Save choice')
  if(op==='adaptive'||op==='stopAdaptive')return op==='adaptive'?
    show('Let FD investigate recurring problems?',hidden('labelConsent','problem-v1')+'<p>When two or more new cycles show a matching problem at the same step, FD can start a team on a separate copy of itself. This replaces the five-cycle schedule while active. It starts at most once per week.</p><p>Your cloud services may see FD source, team names, the step, a general problem label and how often. A stopped job can count even if the app is working correctly. It uses your allowance. No project files or private notes are included. Nothing is sent to GitHub or installed.</p>','Allow local investigations'):
    show('Stop new investigations?', '<p>Existing work stays in Projects. Your previous five-cycle preference applies again.</p>','Stop investigations')
  if(op==='backup'||op==='restore'){
    const save=op==='backup'
    return modal(save?'Save checked lessons':'Bring lessons back','lessonFile',
      '<p>'+(save?'This file includes approved lessons and project references. Up to 500 lessons fit. Only current verified work on active projects can be restored as drafts. Older lessons stay in the file. Keep it private and save the passphrase separately. Old copies do not change when you delete a lesson.':'Restore the corresponding workspace first. Only missing lessons for current verified work can return. They stay off until you request two fresh checks and approve them. This never replaces your team or restores sharing.')+'</p>'+
      (save?'':'<label>Lesson backup<input type="file" name="bundle" required accept=".fdlessons"></label>')+
      '<label>Passphrase<input type="password" name="secret" minlength="14" maxlength="256" required autocomplete="off"></label>'+
      (save?'<small>Use at least 14 characters. A lost passphrase cannot be recovered.</small><label>Repeat passphrase<input type="password" name="again" required autocomplete="off"></label>':'')+
      submit(save?'Save encrypted file':'Restore as drafts'),op)
  }
  if(!n)throw Error('Reopen Memory to review the latest version.')
  if(op==='rate'){
    const x=c.recalls.find(r=>r.call===target), i=x?.items.find(item=>item.note===id)
    if(!i||!x.result)throw Error('Reopen the record to rate this advice.')
    return show('Did this advice help?',hidden('target',x.project)+hidden('call',x.call)+hidden('sentVersion',i.version)+hidden('previous',i.rating||'')+
      '<strong>'+esc(name(s,x.project))+'</strong><p>'+esc(i.text)+'</p>'+
      select('Your answer','rating',ratings,i.rating||'unsure')+
      '<p>When lessons match a task equally well, the latest rated request helps decide which to send first. This only affects the same person in the same role on this project, while the record is saved. Choose Not sure for no preference.</p>','Save answer')
  }
  const note='<strong>'+esc(name(s,n.project))+'</strong><div class="memory-text">'+esc(everyday[n.match]||n.text)+'</div><p>Exact wording for the team</p><p>'+esc(n.text)+'</p>'
  if(op==='follow')return show('Let replacements use this lesson?',note+'<p>Check that this lesson from cycle '+esc(n.cycle)+' still applies. Anyone you assign in the same roles on this project can receive this tip through their AI service. This includes future replacements until you turn handoffs off. No other project or private notes are included.</p>','Allow handoffs')
  if(op==='unfollow')return show('Stop future handoffs?',note+'<p>Only the original recipients keep their existing access. A request already sent cannot be recalled. If the team is using this lesson now, FD may discard the reply and ask you to resume. Past work stays intact.</p>','Stop handoffs')
  if(op==='approve')return show('Remember this lesson?',note+'<p>The people listed on this lesson can use it in the same role on this project, even when they change AI models.</p>','Remember lesson')
  if(op==='correct')return show('Edit lesson',area('What should the team remember?','text',n.text,'required maxlength="600"')+'<p>Keep it short. Some letters and emoji use more space. Editing stops all sharing. Your team will check the new wording and ask you before using it.</p>','Save draft')
  if(op==='retry')return show('Check this lesson again?',note+'<p>This uses your subscriptions and waits for your approval afterward.</p>','Request both checks')
  if(op==='revoke')return show('Stop using this lesson?',note+'<p>This stops future use and sharing. Earlier work and history stay as they are.</p>','Stop using lesson')
  if(op==='suggest'){
    const x=s.checklistSuggestions?.find(item=>item.note===id&&item.target===target)
    if(!x)throw Error('This suggestion changed. Reopen Memory.')
    const people=x.people.map(t=>esc(s.agents.find(a=>a.id===t.agent)?.name||'Former agent')+' · '+esc(t.role)).join(' / ')
    return show('Offer this checklist?',hidden('target',target)+hidden('stamp',x.stamp)+hidden('key',n.match)+hidden('preview',s.playbooks[n.match])+
      '<strong>'+esc(name(s,target))+'</strong><p>'+people+'</p><div class="memory-text">'+esc(s.playbooks[n.match])+'</div>'+
      '<p>Your original lesson stays private. Choose Review offer under '+esc(name(s,n.project))+' in Memory to confirm before anyone receives this checklist.</p>','Offer checklist')
  }
  if(op==='offer')return show('Share only this checklist',select('Which project?','target',destinations(s,n))+
    hidden('key',n.match)+hidden('preview',s.playbooks[n.match])+'<div class="memory-text">'+esc(s.playbooks[n.match])+'</div><p>Both checks matched this advice to your lesson. The original note stays private. Confirm the recipients in the next step.</p>','Offer checklist')
  const g=n.grants.find(g=>g.target===target)
  if(!g||!Object.hasOwn(s.playbooks,g.key))throw Error('The offer changed. Reopen Memory.')
  const text=s.playbooks[g.key]
  const people=g.recipients.map(t=>esc(s.agents.find(a=>a.id===t.agent)?.name || 'Former agent')+' · '+esc(t.role)).join(' / ')
  show(op==='accept'?'Confirm sharing':'Remove checklist',hidden('target',target)+hidden('preview',text)+'<strong>'+esc(name(s,target))+'</strong><div class="memory-text">'+esc(text)+'</div>'+
    (op==='accept'?'<p>These agents can receive this advice in the listed roles.</p><p>'+people+'</p>':'<p>Stop sharing this advice with this project.</p>'),op==='accept'?'Accept checklist':'Remove checklist')
}

function progressPanel(s,card,action,esc,stamp){
  const c=s.cortex,r=c.progress,rows=r?.rows||[],score=r?.score
  const count=rows.filter(x=>x.kind!=='pass').length
  const latest=r?.runs[0],p=latest&&s.projects.find(x=>x.id===latest.project)
  const hits=score?.tests?'<p>On '+score.tests+' later problems where predictions differed, recent patterns predicted the right step '+score.recent+' times and longer history '+score.usual+' times. Using '+(score.window===3?'recent patterns':'longer history')+'. This helps choose what to investigate. It does not prove a fix worked.</p>':'<p>Waiting for more examples before comparing patterns.</p>'
  return card('How Flight Director is learning','<div class="stack"><p>'+
    (rows.length?'Recent work cycles · '+rows.length+' · Stopped by a problem · '+count+' · Later passed · '+rows.filter(x=>x.resolved).length:'No recent work cycles recorded yet.')+
    ' See Self-Improvement for repeated problems and trends.</p>'+
    (c.adaptive&&s.scheduleFailed?'<p role="alert">Investigations paused. FD could not start a review. Check your storage and team, then restart FD to retry.</p>':'')+
    (p?'<p>Last investigation · '+esc(p.name)+' · '+esc(p.status)+' · '+stamp(latest.time)+'</p>':'')+
    '<div class="cluster">'+action(c.adaptive?'Stop automatic investigations':'Investigate repeated problems',c.adaptive?'stopAdaptive':'adaptive')+'</div>'+
    '<details><summary>How are problems chosen?</summary>'+hits+'<p>While enabled, FD waits for idle time and fresh weekly and five-hour balances above '+Math.max(30,10+Number(s.settings?.routing?.reserve||0))+'% on an eligible cloud service. A missing reading rules that service out. Results stay on this device until you share a proposal.</p></details>'+
    '<details><summary>Moving to a new computer?</summary><p>Workspace backups leave out Cortex. Save your approved lessons separately. Restore them after moving the workspace.</p><div class="cluster">'+
    action('Save lessons','backup')+action('Restore lessons','restore')+'</div></details></div>')
}

// Standard authenticated encryption in the local browser. No passphrase is sent to FD.
export async function lessonBytes(data,pass,open=false){
  if(!pass||pass.length<14||pass.length>256||data.length>(open?1200000:1199952))throw Error('Check the passphrase or backup size.')
  const enc=new TextEncoder(),sub=crypto.subtle
  const header=open?data.slice(0,32):crypto.getRandomValues(new Uint8Array(32))
  if(!open)header.set(enc.encode('FDL1'))
  if(header.length!==32||new TextDecoder().decode(header.slice(0,4))!=='FDL1')throw Error('Choose a Flight Director lesson backup.')
  const k=await sub.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey'])
  const key=await sub.deriveKey({name:'PBKDF2',salt:header.slice(4,20),hash:'SHA-256',iterations:600000},k,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const params={name:'AES-GCM',iv:header.slice(20),additionalData:header}
  if(open)return new Uint8Array(await sub.decrypt(params,key,data.slice(32)))
  const bytes=new Uint8Array(await sub.encrypt(params,key,data))
  const result=new Uint8Array(bytes.length+32)
  result.set(header);result.set(bytes,32)
  return result
}
export async function lessonFile(s,form,post,toast){
  const f=form.elements,pass=f.secret.value
  const current=()=>form.isConnected&&form.closest('dialog')?.open
  if(form.dataset.val==='backup'){
    if(pass!==f.again.value)throw Error('The two passphrases are different.')
    const rows=s.cortex.notes.filter(n=>n.status==='approved').map(({project,cycle,signed,review,lead,text})=>({project,cycle,signed,review,lead,text}))
    if(!rows.length||rows.length>500)throw Error('A backup requires between 1 and 500 approved lessons.')
    const data=await lessonBytes(new TextEncoder().encode(JSON.stringify(rows)),pass)
    if(!current())return
    const link=document.createElement('a')
    link.download='FD-lessons.fdlessons'
    link.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}))
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    form.reset();form.closest('dialog').close()
    toast('Download requested. Keep the file and passphrase safe.')
    return
  }
  const file=f.bundle.files[0]
  if(!file||file.size>1200000)throw Error('Choose a lesson backup up to 1.2 MB.')
  let rows
  try{
    rows=JSON.parse(new TextDecoder().decode(await lessonBytes(new Uint8Array(await file.arrayBuffer()),pass,true)))
  }catch{throw Error('Check the passphrase and original file. Nothing was restored.')}
  if(!current())return
  form.reset()
  const count=await post('cortex',{op:'recover',rows})
  toast(count+' restored as inactive drafts. Check each lesson before use.')
}

export function improveView(s,{title,btn,card,stamp,esc}){
  const c=s.cortex,d=s.insights
  const action=(label,op,id,style='secondary')=>btn('memory',label,'',style,JSON.stringify([op,id]))
  const header=title('Self-Improvement','See where work gets stuck and whether things are improving.')
  if(!d)return header+card(c?.locked?'Learning is paused':'Start with Cortex',
    '<p>Open Memory to '+(c?.locked?'review the recovery options.':'turn on local tracking. You can decide separately whether to let your team investigate.')+'</p>',
    btn('tab','Open Memory','','primary','Memory'))
  const names={lead:'Planning',triage:'Choosing who can fix it',research:'Research',develop:'Development',check:'Review',security:'Security',signoff:'Final check'}
  const latest=c.progress?.runs[0],p=latest&&s.projects.find(x=>x.id===latest.project)
  const patterns=d.patterns.map(x=>'<div class="stack"><h3>'+esc(names[x.kind])+' · '+esc(x.label)+'</h3><p>'+
    x.count+' work cycles across '+x.rooms+(x.rooms===1?' project':' projects')+' in the last 30 days</p>'+
    '<details><summary>Explain</summary><p>These cycles stopped at the same step with a matching signal. A retry only counts once. '+
    (x.rooms===1?'The cause might be specific to this project. ':'Several projects were affected. ')+
    'A team can try to reproduce the problem using made-up examples before suggesting a fix.</p></details><div class="cluster">'+
    action('Investigate','investigate',x.token,'primary')+action('Dismiss','dismissPattern',x.token)+'</div></div>').join('<hr>')
  const compare=d.comparison
  const changes=compare?(()=>{
    const {earlier:a,recent:b,project}=compare
    const trend=(label,x,y)=>'<p>'+label+' · '+(x/3).toFixed(1)+' → '+(y/3).toFixed(1)+' · '+(x===y?'Same':y<x?'Fewer':'More')+'</p>'
    return '<p class="break">'+esc(s.projects.find(p=>p.id===project)?.name)+' · Previous three cycles compared with the latest three</p>'+
      trend('Average repair rounds',a.repairs,b.repairs)+trend('Average AI calls',a.calls,b.calls)+
      '<p>Passed final checks · '+a.passed+'/3 → '+b.passed+'/3 · '+(a.passed===b.passed?'Same':a.passed>b.passed?'Watch this':'Improved')+'</p>'+
      '<small>FD versions · '+esc(a.versions.join(', '))+' → '+esc(b.versions.join(', '))+'. Work can vary in difficulty. This comparison cannot prove a change caused the result.</small>'
  })():'<p>Waiting for six recorded cycles on the same project. Then you’ll see how often it passes and how much work it takes.</p>'
  return header+'<div class="stack">'+card('Repeated problems',patterns||'<p>No matching problems waiting for investigation. Keep working as usual.</p>')+
    card('Automatic investigations · '+(c.adaptive?'On':'Off'),'<div class="stack"><p>'+
      (c.adaptive?'The team looks for new repeats when idle.'+(c.sharePatternLabel===true?'':' Your earlier permission keeps problem labels on this computer for automatic investigations.'):'You choose which repeats to investigate.'+(s.settings.automatic?' Your separate five-cycle review schedule is still on.':''))+
      ' Investigations use cloud AI at most once every seven days. Your team works on a separate copy. You decide what to share.</p>'+
      (c.progress?.last?'<p>Last started · '+stamp(c.progress.last)+(p?' · '+esc(p.status):'')+'</p>':'')+
      (s.scheduleFailed?'<p role="alert">Automatic reviews paused. Check storage and restart FD.</p>':'')+
      '<div class="cluster">'+action(c.adaptive?'Stop automatic investigations':'Set up automatic investigations',c.adaptive?'stopAdaptive':'adaptive')+
      btn('tab','View Flight Paths','','secondary','Flight Paths')+'</div></div>')+
    card('Is work getting easier?',changes)+
    card('What Cortex noticed','<div class="stack">'+
      (d.partial?'<p>Older cycles resumed since this update · '+d.partial+'. Those totals are incomplete, so we left them out of the numbers below and the comparison.</p>':'')+
      '<p>'+d.cycles+' tracked cycles · '+d.calls+' AI calls · '+d.interrupted+' interrupted or unusable replies · '+d.changes+' reported model differences</p>'+
      '<p>'+d.repairs+' cycles with multiple repairs · '+d.release+' cycles stopped in release review · '+d.publish+' cycles with a failed publish attempt</p>'+
      d.stops.map(x=>'<p>'+esc(x.label)+' · '+x.count+'</p>').join('')+
      '<small>From the last 80 recorded cycles, starting with this update. Calls cover planning through lead sign-off. Passing also requires release review when selected. Stops exclude cycles that later passed.</small>'+
      '<details><summary>Team, setup and lessons</summary><p>Right now · '+d.waiting+' waiting for usage · '+d.long+' active for an hour or more</p>'+
      (d.unused?'<p>The security analyst FD added has no recorded model calls yet.</p>':'')+
      '<p>Failed connection tests in the last 30 days · '+d.probes+'</p><p>Lesson ratings on file · '+d.helped+' helpful · '+d.missed+' missed the mark</p>'+
      '<p>These are clues. A different model or a long job may be expected. Checking these numbers uses no AI calls.</p></details></div>')+'</div>'
}
