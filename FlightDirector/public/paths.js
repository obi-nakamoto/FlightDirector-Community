// Flight Paths draws current dispatch data and explicitly labelled forecasts.
const palette = {
  Antigravity: '#59d9bd',
  Codex: '#89adff',
  Claude: '#ff9b78',
  Ollama: '#b7a1ff',
  Hosted: '#ffd05a',
}
const labels = {
  memory: 'Lesson check',
  lead: 'Planning',
  signoff: 'Lead verification',
  research: 'Research',
  develop: 'Development',
  repair: 'Repairs',
  chat: 'Chief chat',
  dream: 'Dreams',
  check: 'Code review',
  triage: 'Triage',
  release: 'Release review',
  probe: 'Connection test',
  benchmark: 'Benchmark',
}
const model = (x) =>
  (x.provider ? x.resolvedModel===null?'Actual model unknown':x.resolvedModel || x.model || 'Provider default' : 'No model') +
  (x.requestedEffort ? ' · ' + x.requestedEffort + ' effort requested' : '')
const elapsed = (t) => {
  const seconds = Math.max(0, Math.floor((Date.now() - t) / 1000))
  if (seconds >= 3600) {
    const days = Math.floor(seconds / 86400)
    return (days ? days + 'd ' : '') + Math.floor(seconds / 3600) % 24 + 'h ' + Math.floor(seconds / 60) % 60 + 'm'
  }
  return (
    Math.floor(seconds / 60) +
    'm ' +
    String(seconds % 60).padStart(2, '0') +
    's'
  )
}
const fmt = (v) => (v == null ? 'Unknown' : +v.toFixed(1) + '%')
const q = (id) => document.getElementById(id)
const nodeColor = (provider) => palette[provider] || '#969ba7'
const tab = 'Flight Paths'

export function createPaths({
  esc,
  avatar,
  role,
  stamp,
  btn,
  render,
  refresh,
}) {
  let agent = '',
    provider = '',
    scenario = '',
    data,
    watch,
    timer,
    stream
  const byAgent = (id) => data.agents.find((a) => a.id === id)
  const byProject = (id) => data.projects.find((p) => p.id === id)
  const active = (x) => x.status === 'Running'
  const working = (x) => active(x) && ['Model call','Reading request'].includes(x.phase)
  const match = (x) =>
    (!agent || agent === x.agent) && (!provider || provider === x.provider)
  const routeName = (x) =>
    x.noModel
      ? 'No model needed'
      : x.provider
        ? x.provider + ' · ' + model(x)
        : x.status === 'Waiting'
          ? 'Waiting for quota'
          : active(x)
            ? x.phase
            : 'No route'
  const work = (x) =>
    [byProject(x.project)?.name, x.task].filter(Boolean).join(' · ')
  const pct = (name, v, weeklyOnly = false) =>
    `<div class="fp-stat"><span>${name}</span><b>${weeklyOnly ? 'Weekly only' : fmt(v)}</b></div><div class="fp-meter"><div style="width:${Number(v) || 0}%"></div></div>`
  function providers() {
    const rows = data.flight.rows
    return Object.keys(palette).filter(
      (k) =>
        data.settings.enabled[k] ||
        rows.some((x) => x.provider === k) ||
        data.flight.queue.some((x) => x.provider === k),
    )
  }
  function destination(k) {
    const { rows, simulation, queue } = data.flight,
      quota = data.quotas[k],
      hold = k === simulation
    const group = rows.filter((x) => x.provider === k)
    const n = group.filter(working).length,
      queued = queue.filter(
        (x) => x.provider === k && x.status === 'Queued',
      ).length
    const dim =
      (provider && provider !== k) ||
      (agent && !group.some((x) => x.agent === agent))
    const state = hold
      ? 'Simulated reserve'
      : !quota
        ? k === 'Ollama'
          ? 'Local'
          : 'Attached'
        : quota.state === 'Available'
          ? group.length + ' ' + (group.length === 1 ? 'route' : 'routes')
          : quota.state
    const calls = data.usage.filter(
      (u) =>
        u.provider === k &&
        u.time >= Date.now() - 86400000 &&
        u.kind !== 'probe',
    ).length
    const slots = data.flight.providers?.[k]
    const details = quota
      ? pct(
          'Weekly left',
          hold ? data.settings.routing.reserve : quota.weekly,
        ) + pct('5h left', quota.fiveHour, quota.weeklyOnly)
      : `<small>${k === 'Ollama' ? 'On this computer' : 'Agent connection'} · No subscription reading</small>`
    return `<button type="button" class="fp-dest ${dim ? 'fp-dim' : ''} ${hold ? 'fp-hold' : ''}" data-fp="provider" data-key="${k}" style="--ink:${nodeColor(k)}" aria-pressed="${k === provider}">
   <span class="fp-cardtop"><strong><i></i>${k}</strong><span class="fp-tag">${esc(state)}</span></span>
   ${details}<small class="fp-util">${n} active${slots ? ` / ${slots.limit} ${slots.limit === 1 ? 'slot' : 'slots'}` : ''} · ${queued} queued · ${calls} ${calls === 1 ? 'call' : 'calls'} in 24h</small></button>`
  }
  function origin(x) {
    const a = byAgent(x.agent)
    const status = x.status === 'Idle' && !x.provider ? 'Unavailable' : x.status
    const desc = active(x) || x.task ? work(x) : role(a)
    const preview = x.status === 'Idle' || x.status === 'Queued'
    const sub =
      x.status === 'Waiting'
        ? 'Waiting for quota'
        : x.provider
          ? model(x)
          : x.noModel
            ? 'No model needed'
            : x.phase || 'No route'
    const extra = x.pending - (active(x) ? 0 : 1)
    const hint = [
      a.name,
      desc,
      preview ? 'Projected' : '',
      routeName(x),
      x.reason,
    ]
      .filter(Boolean)
      .join(' · ')
    return `<button type="button" class="fp-agent ${match(x) ? '' : 'fp-dim'} ${working(x) ? 'fp-working' : ''}" style="--ink:${nodeColor(x.provider)}" data-fp="agent" data-key="${esc(a.id)}" aria-pressed="${agent === a.id}" title="${esc(hint)}">
     ${avatar(a)}<span class="fp-name"><span><strong>${esc(a.name)}${x.changed ? ' ↗' : ''}</strong>${!x.task ? `<small class="fp-role">${esc(desc)}</small>` : ''}<span class="fp-status" data-status="${status}">${status}${extra > 0 ? ' +' + extra : ''}</span></span>
     ${x.task ? `<small>${esc(desc)}</small>` : ''}<small class="fp-model">${x.status === 'Idle' && x.provider ? 'Next · ' : ''}${esc(sub)}</small></span>
     <span class="fp-mobile">${esc(x.provider || '—')}</span></button>`
  }
  function detail() {
    const { rows, simulation, queue } = data.flight
    const current = rows.find(working) || rows.find(active)
    const x = agent ? rows.find((t) => t.agent === agent) : !provider && current
    const chief = data.agents[0]
    let heading,
      note,
      action = ''
    if (!agent && !provider && rows.filter(active).length > 1) {
      return `<div class="fp-concurrent">${rows
        .filter(active)
        .map(
          (r) =>
            `<button class="fp-entry" data-fp="agent" data-key="${esc(r.agent)}">${avatar(byAgent(r.agent))}<span class="grow"><strong>${esc(byAgent(r.agent).name + ' · ' + work(r))}</strong><small class="break">${esc(
              [
                r.phase,
                r.provider && routeName(r),
                ...String(r.reason || '')
                  .split(' · ')
                  .filter(
                    (v) =>
                      v !== r.phase &&
                      v !== r.provider &&
                      v !== r.model &&
                      v !== 'provider default',
                  ),
              ]
                .filter(Boolean)
                .join(' · '),
            )}</small></span><span data-fp-time="${r.started}">${elapsed(r.started)}</span></button>`,
        )
        .join('')}</div>`
    }
    if (x) {
      const a = byAgent(x.agent)
      const label = active(x)
        ? x.phase
        : x.status === 'Idle'
          ? 'Next choice'
          : x.status === 'Waiting'
            ? 'Waiting for quota'
            : 'Queue preview'
      heading = `${esc(a.name)} · ${esc(work(x) || role(a))}${active(x) ? ` <span data-fp-time="${x.started}">${elapsed(x.started)}</span>` : ''}`
      const handoff = x.changed
        ? 'Would switch from ' + (x.from || 'no route') + '. '
        : x.previous && !active(x)
          ? 'Previous attempt on ' + x.previous + '. '
          : ''
      const explanation = (x.reason || '')
        .split(' · ')
        .filter(
          (v) =>
            v !== x.model &&
            v !== x.provider &&
            v !== x.phase &&
            v !== 'provider default',
        )
        .join(' · ')
      note = [
        label,
        x.blocked,
        x.provider ? routeName(x) : '',
        handoff + explanation,
      ]
        .filter(Boolean)
        .join(' · ')
      if (x.project)
        action = btn(
          'project',
          'Open project',
          'ArrowUpRight',
          'link',
          x.project,
        )
      else
        action = btn(
          'agent',
          'Agent settings',
          'SlidersHorizontal',
          'link',
          a.id,
        )
    } else if (provider) {
      const chosen = rows.filter((x) => x.provider === provider)
      heading =
        esc(provider) +
        ' · ' +
        chosen.length +
        ' ' +
        (chosen.length === 1 ? 'route' : 'routes')
      note =
        chosen
          .map(
            (x) => byAgent(x.agent).name + ' (' + x.status.toLowerCase() + ')',
          )
          .join(' · ') || 'No routes assigned.'
      const attempts = data.benchmarks.filter(
        (b) => b.provider === provider && b.time >= Date.now() - 86400000,
      ).length
      note +=
        ' · ' +
        attempts +
        ' separate benchmark ' +
        (attempts === 1 ? 'attempt' : 'attempts') +
        ' in 24h'
      action = btn('tab', 'View usage', 'ArrowRight', 'link', 'Usage')
    } else if (simulation) {
      heading =
        esc(simulation) +
        ' at ' +
        data.settings.routing.reserve +
        '% weekly reserve'
      note =
        rows
          .filter((t) => t.changed)
          .map((t) => byAgent(t.agent).name + ' → ' + (t.provider || 'waiting'))
          .join(' · ') || 'No routes would change.'
    } else {
      heading = queue.length
        ? 'Next in queue · ' +
          esc(byAgent(queue[0].agent).name) +
          ' · ' +
          esc(work(queue[0]))
        : esc(chief.name) + ' is standing by'
      note = queue.length
        ? queue[0].reason
        : 'No work in progress. Faint lines show likely routes for a small task in each role.'
      action = btn(
        'tab',
        'Talk to ' + esc(chief.name),
        'MessageSquare',
        'link',
        'Chief chat',
      )
    }
    return `<div class="fp-detail" aria-live="polite">${avatar(x ? byAgent(x.agent) : chief)}<div class="grow"><h2 class="break">${heading}</h2><p class="small break">${esc(note)}</p></div><div class="cluster">${action}${agent || provider ? '<button class="link" data-fp="clear">Show all</button>' : ''}</div></div>`
  }
  function feed() {
    const waiting = data.flight.queue
    const assignments = waiting.length
      ? `<div class="card fp-queue"><div class="bar"><h2>Work queue · ${waiting.length}</h2><small>Up to ${data.settings.parallelism} at once</small></div>${waiting.map((j, i) => `<div class="fp-entry"><span class="fp-index">${i + 1}</span><div class="grow"><strong>${esc(byAgent(j.agent).name)} · ${esc(work(j))}</strong><small class="break">${esc(j.status === 'Waiting' ? j.reason : [routeName(j), j.blocked].filter(Boolean).join(' · '))}${j.after > Date.now() ? ' · Recheck ' + stamp(j.after) : ''}</small></div>${j.project ? btn('project', 'Project', 'ArrowUpRight', 'link', j.project) : ''}<span class="fp-status" data-status="${j.status}">${j.status}</span></div>`).join('')}</div>`
      : ''
    const bench = data.benchmarks.slice(0, 10).map((b) => ({
      ...b,
      kind: 'benchmark',
      outcome: b.status,
      agent: data.agents[0].id,
      reason: b.pace || 'Scheduled benchmark',
    }))
    const recent = [...data.usage.slice(-20), ...bench]
      .filter((x) => x.outcome && x.outcome !== 'Running')
      .sort((a, b) => b.time - a.time)
      .slice(0, 6)
    const items = recent
      .map(
        (
          x,
        ) => `<div class="fp-entry"><span class="fp-entry-dot" style="--ink:${nodeColor(x.provider)}"></span>
    <div class="grow"><strong>${esc(byAgent(x.agent)?.name || 'Agent')} · ${esc(labels[x.task || x.kind] || x.kind)}${x.project ? ' · ' + esc(byProject(x.project)?.name) : ''}</strong>
    <small class="break">${esc(x.provider)} · ${esc(model(x))} · ${esc(x.outcome)}</small>
    <small class="break">${esc(x.reason)}</small></div><small>${stamp(x.time)}</small></div>`,
      )
      .join('')
    return (
      assignments +
      `<div class="card"><div class="bar"><h2>Recent routing decisions</h2>${btn('tab', 'View usage', 'ArrowRight', 'link', 'Usage')}</div>${items || '<p class="pad">Completed calls and benchmarks will appear here.</p>'}</div>`
    )
  }
  function learning(s) {
    if(!s.cortex?.enabled || s.cortex.locked)return ''
    const live=[]
    for(const job of s.active){
      const who=esc(byAgent(job.agent)?.name || 'Team member')
      if(job.kind==='memory'){
        live.push(who+(job.dispatched?' is checking a lesson':' is checking available usage'))
        continue
      }
      if(!job.dispatched)continue
      const call=s.usage.findLast(u=>u.job===job.id&&u.agent===job.agent)
      const record=call&&s.cortex.recalls.find(x=>x.call===call.id&&x.project===job.project&&x.agent===job.agent)
      if(record)live.push('Sent '+record.items.length+(record.items.length===1?' tip':' tips')+' to '+who)
    }
    return '<div class="between cluster"><p aria-live="polite"><strong>Cortex</strong> · '+
      (live.join(' · ')||'No lessons being sent or checked right now')+'</p>'+
      btn('tab','Open Memory','ArrowRight','link','Memory')+'</div>'
  }

  function view(s) {
    data = s
    if (!s.flight) return '<p>Reading the dispatch queue…</p>'
    const { rows, simulation, queue } = s.flight,
      keys = providers()
    if (agent && !byAgent(agent)) agent = ''
    if (!keys.includes(provider)) provider = ''
    const enabled = keys.filter((k) => s.settings.enabled[k])
    const count = (status) => queue.filter((x) => x.status === status).length
    const control = enabled.length
      ? `<div class="fp-controls"><span class="fp-label">Simulate weekly reserve</span><div class="fp-tabs">${['', ...enabled].map((k) => `<button data-fp="mode" data-key="${k}" aria-pressed="${k === simulation}">${k || 'Live'}</button>`).join('')}</div></div>`
      : ''
    return `<div class="fp"><div class="fp-head"><div><h1>Flight Paths</h1><p>${rows.filter(active).length} / ${s.settings.parallelism} running · ${count('Queued')} queued · ${count('Waiting')} waiting · ${rows.filter((x) => x.status === 'Idle').length} idle</p></div>${control}</div>
   ${simulation ? `<div class="fp-warning">Simulation · ${esc(simulation)} at ${s.settings.routing.reserve}% weekly reserve. ${rows.filter((x) => x.changed).length} routes would change. Running work stays live.</div>` : ''}
   ${learning(s)}
   <section class="card"><div class="fp-map">
   <div><span class="fp-label">Agents &nbsp;/&nbsp; ${rows.length}</span><div id="fp-agents">${rows.map(origin).join('')}</div></div>
   <div class="fp-mid"><span class="fp-label">${simulation ? 'Simulation' : 'Dispatch'}</span><div id="fp-field"><svg id="fp-lines" aria-hidden="true"></svg></div></div>
   <div class="fp-right"><span class="fp-label">Providers &nbsp;/&nbsp; ${keys.length}</span><div id="fp-providers">${keys.map(destination).join('')}</div></div>
   </div><div class="fp-legend"><span><i></i>Model call</span><span><i></i>Queued</span><span><i></i>Projected</span><small>Select a route for details</small></div>
   ${detail()}</section>${feed()}</div>`
  }

  function draw() {
    const svg = q('fp-lines')
    if (!svg) return
    const field = q('fp-field').getBoundingClientRect(),
      w = field.width
    if (!w) return
    const mid = (b) => {
      const box = b.getBoundingClientRect()
      return box.top + box.height / 2 - field.top
    }
    const rows = data.flight.rows,
      keys = providers()
    svg.innerHTML = rows
      .map((x, i) => {
        const j = keys.indexOf(x.provider)
        if (j < 0 || x.status === 'Waiting') return
        const card = q('fp-providers').children[j],
          bundle = rows.filter(
            (t) => t.provider === x.provider && t.status !== 'Waiting',
          )
        const start = mid(q('fp-agents').children[i]),
          end =
            mid(card) +
            (bundle.indexOf(x) - (bundle.length - 1) / 2) *
              Math.min(12, (card.offsetHeight - 30) / bundle.length)
        const d = `M0 ${start} C${w * 0.43} ${start} ${w * 0.57} ${end} ${w} ${end}`
        const color = nodeColor(x.provider),
          focus = match(x),
          bright = working(x) || (focus && (agent || provider))
        const opacity = !focus
          ? 0.09
          : bright
            ? 1
            : x.status === 'Queued'
              ? 0.94
              : 0.7
        return {
          z: !focus ? 0 : working(x) ? 3 : bright ? 2 : 1,
          html: `<g opacity="${opacity}" class="${working(x) ? 'fp-flow' : ''}">
     <path d="${d}" fill="none" stroke="#141518" stroke-width="8"/>
     <path d="${d}" fill="none" stroke="${color}" stroke-width="6" opacity=".15"/>
     <path d="${d}" fill="none" stroke="${color}" stroke-width="${bright ? 2.8 : 1.7}" ${x.status === 'Queued' || x.changed ? 'stroke-dasharray="6 4"' : ''}/>
     ${working(x) ? `<path class="fp-pulse" d="${d}" fill="none" stroke="white" stroke-linecap="round" stroke-width="3" stroke-dasharray="6 64"/>` : ''}
     <circle cx="0" cy="${start}" r="4" fill="${color}" stroke="#141518" stroke-width="2"/>
     <path d="M${w - 9} ${end - 4}L${w} ${end}L${w - 9} ${end + 4}Z" fill="${color}"/><path class="fp-hit" data-fp="agent" data-key="${esc(x.agent)}" d="${d}" stroke="transparent" stroke-width="13" fill="none"/></g>`,
        }
      })
      .filter(Boolean)
      .sort((a, b) => a.z - b.z)
      .map((x) => x.html)
      .join('')
  }
  function mount() {
    watch?.disconnect()
    if (!q('fp-lines')) return
    watch = new ResizeObserver(draw)
    watch.observe(q('fp-field'))
    draw()
  }
  function toggle(t) {
    const key = t.dataset.key || '',
      type = t.dataset.fp
    if (type === 'mode') {
      scenario = key
      agent = provider = ''
      refresh()
      return
    }
    agent = type === 'agent' && agent !== key ? key : ''
    provider = type === 'provider' && provider !== key ? key : ''
    render()
    document.querySelectorAll('button[data-fp]').forEach((b) => {
      if (b.dataset.fp === type && b.dataset.key === key)
        b.focus({ preventScroll: true })
    })
    if (agent || provider)
      document.querySelector('.fp-detail')?.scrollIntoView({ block: 'nearest' })
  }
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-fp]')
    if (target) toggle(target)
  })
  document.addEventListener('keydown', (e) => {
    if (
      e.key === 'Escape' &&
      q('fp-lines') &&
      !document.querySelector('dialog[open]')
    ) {
      agent = provider = ''
      render()
    }
  })
  function close() {
    stream?.close()
    stream = null
    clearInterval(timer)
    timer = null
    watch?.disconnect()
  }
  function connect(current) {
    if (current !== tab) {
      close()
      agent = provider = scenario = ''
      return
    }
    if (timer) return
    timer = setInterval(() => {
      if (!q('fp-lines') || document.body.classList.contains('fp-offline'))
        return
      document
        .querySelectorAll('[data-fp-time]')
        .forEach((el) => (el.textContent = elapsed(+el.dataset.fpTime)))
    }, 1000)
    if (window.EventSource) {
      stream = new EventSource('/events')
      stream.onmessage = refresh
    }
    refresh()
  }
  return {
    view,
    mount,
    connect,
    close,
    query: () => '&paths=' + encodeURIComponent(scenario),
  }
}
