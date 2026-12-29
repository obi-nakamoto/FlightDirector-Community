// A local walkthrough of the rendered workspace. Only the caller can record
// dismissal. The guide never invokes the controls it points to.
export function startTour({ chief, lead, avatar, icon, visit, finish, begin }) {
  const steps = [
    {
      title: 'Hi, I’m ' + chief.name + '.',
      text: 'I’m your chief of staff. Let’s connect one AI service and start your first project. You can also take a quick tour first.',
      hint: 'This tour uses no model quota. You can replay it anytime from About.',
      symbol: 'BookOpen',
    },
    {
      page: 'Providers',
      target: '#page .title',
      title: 'Connect a provider',
      text: 'Pick one service you already use. Follow its setup guide, sign in there and return here to test it. Edit preferences controls which services can work on your projects.',
      hint: 'Test connection sends a small prompt and uses quota. This tour leaves your connections unchanged.',
      symbol: 'Cable',
    },
    {
      page: 'Usage',
      target: '#page .quotas .card',
      title: 'Keep some quota in reserve',
      text: 'I check the weekly and five-hour limits your provider reports. When the lowest balance reaches your reserve, I can switch to an eligible model or wait.',
      hint: 'Set your reserve in Settings → Edit preferences. Check Flight Paths to see who’s working and which model they’re using.',
      symbol: 'Gauge',
    },
    {
      page: 'Agents',
      target: lead
        ? '.agent-table [data-val="' + CSS.escape(lead.id) + '"]'
        : '.agent-table tbody tr',
      title: 'Meet your team',
      text:
        (lead ? lead.name + ' can lead a project. ' : '') +
        'The lead sets the goals and coordinates research, development and independent review. Select a name to edit roles, instructions or memory.',
      hint: 'Pick a model per role or leave it on Automatic and I’ll choose based on results and available quota.',
      symbol: 'Users',
    },
    {
      page: 'Chief chat',
      target: '#page .composer',
      title: 'Give me a brief',
      text: 'Tell me what to build, who it’s for and how to tell it works. I’ll draft a plan and pick a team for you to review. Here’s an example.',
      hint: '“Build a personal task list that keeps my tasks after a refresh. Test it on desktop and mobile. Leave deployment off.”',
      symbol: 'MessageSquare',
    },
    {
      page: 'Projects',
      target: '#page .title',
      title: 'Decide when work starts',
      text: 'Review the brief and team before choosing Start project. For existing work, Open folder or GitHub lets you preview a handoff and select files first.',
      hint: 'I’ll send failed checks back for repair. The reviewer and lead must sign off, and deployment needs your approval.',
      symbol: 'ShieldCheck',
    },
  ]
  const box = document.createElement('dialog')
  const light = document.createElement('div')
  light.className = 'fd-tour-light'
  light.setAttribute('aria-hidden', 'true')
  box.className = 'fd-tour'
  box.setAttribute('aria-labelledby', 'fd-tour-title')
  box.setAttribute('aria-describedby', 'fd-tour-body fd-tour-note')
  box.innerHTML = `<div class="fd-tour-top between">
    <div class="row">${avatar(chief)}<div><strong></strong><small>Guided tour</small></div></div>
    <button type="button" data-tour="skip">Skip tour ${icon('X', 15)}</button>
  </div>
  <div class="fd-tour-content">
    <div class="fd-tour-meter" aria-hidden="true">${'<i></i>'.repeat(steps.length)}</div>
    <div class="fd-tour-section"></div>
    <h2 id="fd-tour-title" tabindex="-1"></h2>
    <p id="fd-tour-body"></p>
    <button type="button" class="primary fd-begin" data-tour="setup">Get started</button>
    <div class="fd-tour-tip"><span></span><p id="fd-tour-note"></p></div>
  </div>
  <div class="fd-tour-bottom between">
    <small class="fd-tour-count"></small>
    <div class="row">
      <button type="button" class="link" data-tour="back">Back</button>
      <button type="button" class="primary" data-tour="next"></button>
    </div>
  </div>`
  const get = (selector) => box.querySelector(selector)
  get('.fd-tour-top strong').textContent = chief.name
  document.body.append(light, box)
  let index = 0
  // Re-read the target on every dashboard redraw. At high zoom, center
  // the scrollable dialog if there isn't room for both the card and target.
  function position() {
    if (!box.open) return
    const target =
      steps[index].target && document.querySelector(steps[index].target)
    const height = box.offsetHeight
    const room = window.innerHeight - height
    light.hidden = true
    box.classList.remove('fd-pointing')
    box.style.removeProperty('top')
    if (!target) return
    const rect = target.getBoundingClientRect()
    if (!rect.width || rect.height + 58 > room) return
    const gap = 23
    const top = Math.max(14, (room - rect.height - gap) / 2)
    window.scrollBy(0, rect.top - top)
    const r = target.getBoundingClientRect()
    const y =
      r.bottom + gap + height <= innerHeight - 10
        ? r.bottom + gap
        : r.top - height - gap
    if (y < 10 || r.bottom > innerHeight + 1 || r.top < 4) return
    const left = Math.max(5, r.left - 5)
    Object.assign(light.style, {
      top: r.top - 5 + 'px',
      left: left + 'px',
      width: Math.min(innerWidth - 5, r.right + 5) - left + 'px',
      height: r.height + 10 + 'px',
    })
    light.hidden = false
    box.classList.add('fd-pointing')
    box.style.top = Math.round(y) + 'px'
  }
  function display() {
    const step = steps[index]
    get('[data-tour=setup]').hidden=index!==0
    get('[data-tour=next]').className=index?'primary':'secondary'
    const last = index === steps.length - 1
    get('.fd-tour-section').textContent =
      step.page || 'Welcome to Flight Director'
    get('#fd-tour-title').textContent = step.title
    get('#fd-tour-body').textContent = step.text
    get('.fd-tour-tip span').innerHTML = icon(step.symbol, 18)
    get('#fd-tour-note').textContent = step.hint
    get('.fd-tour-count').textContent =
      'Step ' + (index + 1) + ' of ' + steps.length
    box
      .querySelectorAll('.fd-tour-meter i')
      .forEach((bar, n) => bar.classList.toggle('lit', n <= index))
    get('[data-tour="back"]').hidden = !index
    get('[data-tour="next"]').innerHTML = last
      ? 'Finish tour ' + icon('Check', 16)
      : (index ? 'Next' : 'Start tour') + ' ' + icon('ArrowRight', 16)
    if (box.open) visit(step.page)
    else box.showModal()
    box.scrollTop = 0
    get('#fd-tour-title').focus({ preventScroll: true })
    position()
  }
  function close() {
    if (!box.open) return
    window.removeEventListener('resize', position)
    box.close()
    box.remove()
    light.remove()
    finish()
  }
  box.addEventListener('cancel', (e) => {
    e.preventDefault()
    close()
  })
  box.addEventListener('click', (e) => {
    const action = e.target.closest('[data-tour]')?.dataset.tour
    if (!action) return
    if(action==='setup'){close();begin();return}
    if (action === 'skip' || (action === 'next' && index === steps.length - 1))
      return close()
    index += action === 'next' ? 1 : -1
    display()
  })
  window.addEventListener('resize', position)
  display()
  return { position, close }
}
