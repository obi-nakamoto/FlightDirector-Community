import {previewProfiles,teamPanel,teamDialog,draftControl} from './staffing.js'
import {providerUsage,changeProvider,providerSetup,providerHint,probeProvider,allowances,onboard,leaveSetup} from './setup.js'
import {modelPanel} from './scouts.js'
import {deliveryNote,projectDirectory,guardShelf,keepDirectoryFocus,requestNotice,userMessage,viewProject,securityChoices,work,latest,hasDraft} from './project.js'
import {sharedLessons,improveView,memoryView,memoryTab,memoryDialog,lessonFile} from './help.js'
import {
  alertsPanel,
  projectPanel,
  changeAlerts,
  notifyScout,
  scoutGuide,
  scoutSnapshot,
  scoutOverview,
  refreshScoutStatus,
} from './scouts.js'
import {
  improveForm,
  improvementCard,
  shareSetup,
  configureSharing,
} from './proposals.js'
import {
  reviewLink,
  scoutPanel,
  request as reviewRequest,
  sendImprovement,
  shareProposal,
} from './improvements.js'
import { maintainer } from './maintainer.js'
import { about, info, showHelp } from './help.js'
import { startTour } from './tour.js'
import { updatesPanel, updateCommand } from './updates.js'
import { openGuide } from './publish.js'
import { openGithub, githubCard } from './github.js'
import { openTakeover } from './takeover.js'
import { projectRoles, rolePlan, rolesFor, stageRole } from './roles.mjs'
import { createPaths } from './paths.js'
import { terrain } from './terrain.js'
let s,
  tab = 'Overview',
  pid = '',
  filter = false,
  chatDraft = '',
  toastTimer,
  seen = +localStorage.fdSeen || 0
const $ = (q) => document.querySelector(q)
const esc = (x) =>
  String(x ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const I = (name, n = 18, color = 'currentColor') =>
  `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${window.symbols[name] || ''}</svg>`
const btn = (action, title, icon = '', cls = 'secondary', value = '') =>
  `<button type="button" class="${cls}" data-go="${action}" data-val="${esc(value)}">${icon ? I(icon, 16) : ''}${esc(title)}</button>`
const icon = (action, name, title, cls = '') =>
  `<button type="button" class="icon ${cls}" data-go="${action}" title="${esc(title)}" aria-label="${esc(title)}">${I(name, 19)}</button>`
const submit = (name, ic = 'Check') =>
  `<div class="row end"><button type="submit" class="primary">${I(ic, 16)}${esc(name)}</button></div>`
const title = (name, desc, actions = '') =>
  `<div class="between title"><div><h1 class="break">${esc(name)}</h1><p>${esc(desc)}</p></div><div class="cluster">${actions}</div></div>`
const helpByCard = new Map([
  ['Delivery', 'deploy'],
  ['Subscription limits', 'Usage'],
  ['Self-improvement', 'improve'],
  ['Software updates', 'Software updates'],
  ['Migration', 'Migration'],
  ['Scheduled benchmarks', 'Scheduled benchmarks'],
  ['Acceptance', 'Acceptance'],
  ['Browser tests', 'Browser tests'],
  ['GitHub Scout', 'GitHub Scout'],
  ['Scout status', 'Scout status'],
])
const card = (name, content, actions = '', cls = 'pad') =>
  `<div class="card"><div class="bar"><h2>${esc(name)}${info(helpByCard.get(name))}</h2>${actions}</div><div class="${cls}">${content}</div></div>`
const empty = (ic, name, desc, action = '') =>
  `<div class="empty">${I(ic, 30, 'var(--yellow)')}<h2>${esc(name)}</h2><p>${esc(desc)}</p>${action}</div>`
function explainField(key, field) {
  const topic = {
    connection: 'connection',
    reserve: 'Usage',
    mode: 'routing',
    deploy: 'deploy',
    wake: 'Scouts',
    browserMode: 'Browser tests',
  }[key]
  return topic ? `<div class="fd-field">${field}${info(topic)}</div>` : field
}
const field = (label, key, value = '', type = 'text', attrs = 'required') =>
  explainField(
    key,
    `<label>${esc(label)}<input name="${key}" type="${type}" value="${esc(value)}" ${attrs}></label>`,
  )
const area = (label, key, value = '', attrs = '') =>
  `<label>${esc(label)}<textarea name="${key}" ${attrs}>${esc(value)}</textarea></label>`
const select = (label, key, options, value) =>
  explainField(
    key,
    `<label>${esc(label)}<select name="${key}" required>${options.map((o) => `<option value="${esc(o.id ?? o)}" ${(o.id ?? o) === value ? 'selected' : ''}>${esc(o.name ?? o)}</option>`).join('')}</select></label>`,
  )
const check = (name, label, yes) =>
  explainField(
    name,
    `<label class="row"><input type="checkbox" name="${name}" ${yes ? 'checked' : ''}>${esc(label)}</label>`,
  )
function balance(v, weeklyOnly = false) {
  if (weeklyOnly && v == null)
    return '<small title="Weekly shared allowance">Weekly only</small>'
  if (v == null) return '<small>Not reported</small>'
  return (
    '<b class="' +
    (v <= s.settings.routing.reserve ? 'yellow' : 'green') +
    '">' +
    +v.toFixed(1) +
    '%</b>'
  )
}
function quotaSummary() {
  return (
    '<div class="balances"><small>Provider</small><small>Weekly left</small><small>5h left</small>' +
    Object.entries(s.quotas)
      .map(
        ([k, q]) =>
          '<span>' +
          k +
          '</span>' +
          (q.left == null
            ? '<small style="grid-column:span 2">' + esc(q.state) + '</small>'
            : balance(q.weekly) + balance(q.fiveHour, q.weeklyOnly)),
      )
      .join('') +
    '</div>'
  )
}
const stamp = (t) =>
  new Date(t).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
const ago = (t) => {
  let m = (Date.now() - t) / 60000
  return m < 1
    ? 'Just now'
    : m < 60
      ? Math.floor(m) + 'm ago'
      : m < 1440
        ? Math.floor(m / 60) + 'h ago'
        : stamp(t)
}
const ag = (id) => s.agents.find((a) => a.id === id)
const project = (id) => s.projects.find((p) => p.id === id)
const chief = () => s.agents[0]
const roles = ['Chief', ...projectRoles]
const roleNames = [
  'Chief of staff',
  'Project lead',
  'Researcher',
  'Developer',
  'Code reviewer',
  'Deployment',
  'Security Analyst',
]
const colors = [
  '#ffcd54',
  '#b298ff',
  '#5fdbcd',
  '#7dafff',
  '#fa90bc',
  '#ff9568',
  '#67d8e6',
]
const responsibilities = {
  Chief:
    'Coordinates projects, monitors subscription limits and assigns follow-up work.',
  Lead: 'Plans the work, assigns tasks and defines what the team needs to deliver.',
  Researcher:
    'Investigates the project brief, summarizes findings and flags open questions.',
  Developer: 'Builds project files and fixes issues found during review.',
  Reviewer:
    'Checks the brief, tests web apps in a browser and reports reproducible defects.',
  Security:'Checks code, privacy and server settings. Sends problems back for repair and checks the fixes before release.',
  Deployment:
    'Prepares release notes and flags risks before deployment approval.',
}
const roleName = (role) => roleNames[roles.indexOf(role)] || role
const roleList = (a) => rolesFor(a).map(roleName).join(' · ')
const roleBadges = (a) =>
  '<span class="role-badges">' + rolesFor(a).map(roleLabel).join('') + '</span>'
function roleLabel(role) {
  const index = roles.indexOf(role)
  return `<span class="agent-role" style="--role-color:${colors[index] || 'var(--dim)'}">${esc(roleNames[index] || role)}</span>`
}
function avatar(a) {
  const i = roles.indexOf(a.role),
    n = [8, 5, 4, 6, 9, 3, 7][i]
  const petals = Array.from(
    { length: n },
    (_, j) =>
      `<ellipse cx="12" cy="6.6" rx="${[2.6, 4.3, 4.9, 3.8, 2.2, 5, 3][i]}" ry="5.1" transform="rotate(${(j * 360) / n} 12 12)" fill="${[0, 3, 4].includes(i) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${[0, 3, 4].includes(i) ? 0.4 : 1.75}"/>`,
  ).join('')
  return `<span class="avatar" style="color:${colors[i]}"><svg width="23" height="23" viewBox="0 0 24 24">${petals}<circle cx="12" cy="12" r="2.6" fill="#1c1d21"/></svg>${!i ? '<i class="dot green"></i>' : ''}</span>`
}
const who = (a) =>
  `<span class="who">${avatar(a)}<strong>${esc(a.name)}</strong></span>`
const pill = (x) =>
  `<span class="pill ${['Selected', 'Available', 'Released', 'Complete', 'Healthy', 'Enabled', 'Passed'].includes(x) ? 'ok' : ['Cooling down', 'Waiting for quota', 'Running', 'Queued', 'Approval', 'Dreaming', 'Paused'].includes(x) ? 'warn' : ['Blocked', 'Issue', 'Failed', 'Offline'].includes(x) ? 'bad' : ''}"><i class="dot"></i>${esc(x)}</span>`
const tabs = {
  Overview: 'LayoutDashboard',
  'Chief chat': 'MessageSquare',
  Projects: 'Layers',
  Agents: 'Users',
  'Flight Paths': 'Network',
  Scouts: 'Radar',
  'Dream Lab': 'MoonStar',
  Memory: 'BookOpen',
  Learning: 'BrainCircuit',
  'Self-Improvement':'Activity',
  Usage: 'ChartNoAxesCombined',
  Providers: 'Cable',
  Settings: 'Settings',
  Activity: 'Activity',
  About: 'BookOpen',
  Maintainer: 'ShieldCheck',
}
function shell() {
  const nav = (name, items) =>
    `<nav>${name ? `<div class="label">${name}</div>` : ''}${items.map((k) => `<button class="nav ${tab === k ? 'active' : ''}" data-go="tab" data-val="${k}">${I(tabs[k], 18)}${k}${k === 'Projects' ? `<span class="count">${s.projects.length}</span>` : k === 'Settings' && s.version ? `<span class="count" title="Running Flight Director version">v${esc(s.version)}</span>` : ''}</button>`).join('')}</nav>`
  $('aside').innerHTML =
    `<a class="brand" href="#Overview"><img src="mark.svg" alt=""><strong>Flight<b>/</b><em>Director</em></strong></a>${nav('Workspace', Object.keys(tabs).slice(0, 6))}${nav('Intelligence', ['Dream Lab', 'Memory', 'Learning', 'Self-Improvement', 'Usage'])}<footer>${nav('', [...(s.github?.account.id === 990000000000001 ? ['Maintainer'] : []), 'Providers', 'Settings', 'About'])}<div class="profile"><div class="avatar">${esc(s.settings.name.slice(0, 2).toUpperCase())}</div><div class="grow"><strong>${esc(s.settings.name)}</strong><small>Local workspace</small></div>${icon('settings', 'ChevronsUpDown', 'Workspace settings')}</div></footer>`
  $('header').innerHTML =
    `<div class="row">${icon('menu', 'PanelLeft', 'Toggle sidebar')}<div class="divider"></div><h2>${tab === 'About' ? 'About Flight Director' : tab}${info(tab)}</h2></div><div class="row"><small class="dotline"><span class="dot green"></span><span id="online">System online</span></small><div class="divider desktop"></div><small id="clock" class="desktop"></small><div class="divider"></div>${icon('alerts', 'Bell', 'Notifications', s.activity.some((x) => x.alert && x.time > seen) ? 'alert' : '')}</div>`
  clock()
}
function clock() {
  if ($('#clock'))
    $('#clock').textContent = new Date().toLocaleString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
}
setInterval(clock, 15000)
function modelCaption(choice) {
  if (!choice?.model) return 'Automatic'
  return (
    choice.provider +
    ' · ' +
    (modelInfo(choice.provider, choice.model)?.name || choice.model)
  )
}
function roleOptions(value, caption, pick) {
  return (
    '<option value="inherit" ' +
    (value === 'inherit' ? 'selected' : '') +
    '>Agent default · ' +
    esc(caption) +
    '</option>' +
    modelOptionsHtml(value, false, pick)
  )
}
function effortMenu(key, saved, name) {
  if (key === 'inherit') return '<small>Uses agent effort</small>'
  const [provider, model] = key.split('|')
  const levels =
    s.resources.catalog?.[provider]?.models?.find((m) => m.id === model)
      ?.efforts || []
  if (!levels.length && !saved)
    return (
      '<small>' +
      (provider === 'Antigravity'
        ? 'Effort follows the model variant'
        : 'Effort · Automatic') +
      '</small>'
    )
  const labels = {
    none: 'None',
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra high',
    max: 'Max',
    ultra: 'Ultra',
    persistent: 'Persistent',
  }
  const options = [...new Set([...levels, ...(saved ? [saved] : [])])]
  return `<select data-effort aria-label="Model effort for ${esc(name)}">
    <option value="auto">Effort · Automatic</option>
    ${options.map((v) => '<option value="' + esc(v) + '" ' + (saved === v ? 'selected' : '') + '>Effort · ' + esc(labels[v] || v) + (levels.includes(v) ? '' : ' (unavailable)') + '</option>').join('')}
  </select>`
}
function rolePicker(role, choice, caption, agent) {
  const key = !choice
    ? 'inherit'
    : choice.model
      ? cloudKey(choice.provider, choice.model)
      : 'auto'
  const title = roleName(role)
  const accessible = agent ? agent.name + ' · ' + title : title
  return `<div data-role-model="${role}" ${agent ? 'class="roster-pick" data-pick="' + esc(agent.id) + '"' : 'class="profile-role-pick"'}>
    <span class="model-role-title">${esc(title)}</span>
    <select aria-label="Model for ${esc(accessible)}">${roleOptions(key, caption, agent && suggested(agent, role)?.picks?.[0])}</select>
    <div data-effort-box>${effortMenu(key, choice?.effort, accessible)}</div>
    <label class="row" ${choice?.model ? '' : 'hidden'}><input type="checkbox" aria-label="Allow fallback for ${esc(accessible)}" ${choice?.allowSwitch === false ? '' : 'checked'}>Allow quota fallback</label>
  </div>`
}
function readRoleModels(container) {
  const models = {}
  for (const row of container.querySelectorAll('[data-role-model]')) {
    const value = row.querySelector('select').value
    if (value === 'inherit') continue
    const [provider, model] = value.split('|')
    models[row.dataset.roleModel] =
      value === 'auto'
        ? { model: '' }
        : {
            provider,
            model,
            allowSwitch: row.querySelector('input').checked,
            effort: row.querySelector('[data-effort]')?.value || 'auto',
          }
  }
  return models
}
function profileRolePickers(form, refresh = false) {
  const box = form.querySelector('#roleModels')
  if (!box) return
  const f = form.elements
  const roles = [f.role.value, ...new FormData(form).getAll('additionalRoles')]
  const caption =
    f.cloudModel.value === 'auto'
      ? 'Automatic'
      : f.cloudModel.value === 'custom'
        ? 'Custom model'
        : f.cloudModel.selectedOptions[0]?.textContent
  const rows = box.querySelector('.role-model-list')
  // Retain unsaved choices by role across edits, promotions and catalogue refreshes.
  const draft = (box.draft ??= { ...ag(form.dataset.val)?.roleModels })
  for (const row of rows.children) delete draft[row.dataset.roleModel]
  Object.assign(draft, readRoleModels(rows))
  const visible = roles.length > 1 || !!draft[roles[0]]
  box.hidden = !visible
  $('#cloudLabel').textContent = visible ? 'Default cloud model' : 'Cloud model'
  if (refresh || rows.dataset.roles !== roles.join() || !visible) {
    rows.dataset.roles = roles.join()
    rows.innerHTML = visible
      ? roles.map((role) => rolePicker(role, draft[role], caption)).join('')
      : ''
  } else {
    for (const option of rows.querySelectorAll('option[value=inherit]'))
      option.textContent = 'Agent default · ' + caption
  }
}
function suggested(a, role) {
  return s.recommendations?.[a.id]?.[role]
}
function adviceEvidence(pick) {
  if (pick.results.some((x) => x.agentJudged)) return 'Agent history'
  if (pick.results.some((x) => x.judged)) return 'Team history'
  if (pick.results.some((x) => x.samples)) return 'Unreviewed work'
  return 'Benchmark only'
}
function adviceLimits(c) {
  return c.weeklyOnly
    ? 'Weekly only · ' + balance(c.weekly) + ' left'
    : 'Weekly ' + balance(c.weekly) + ' · 5h ' + balance(c.fiveHour) + ' left'
}
function adviceReason(top, next) {
  if (!next)
    return 'Only one model has qualifying results and enough reported quota.'
  const delta = (k) => top.points[k] - next.points[k]
  const factor = Object.keys(top.points).sort((a, b) => delta(b) - delta(a))[0]
  if (top.score === next.score) return 'The two top models are tied on score.'
  if (factor === 'quota') {
    if (
      top.fiveHour != null &&
      top.fiveHour === next.fiveHour &&
      top.weekly > next.weekly
    )
      return 'More weekly quota gives this model the edge. Both have the same five-hour balance.'
    if (
      top.weekly != null &&
      top.weekly === next.weekly &&
      top.fiveHour > next.fiveHour
    )
      return 'More five-hour quota gives this model the edge. Both have the same weekly balance.'
    return 'Remaining quota gives this model its biggest advantage over the runner-up.'
  }
  return factor === 'speed'
    ? 'Faster response times give this model its biggest advantage.'
    : 'Benchmark and project results give this model its biggest advantage.'
}
function adviceColumn(a) {
  const items = rolesFor(a).map((role) => {
    const rec = suggested(a, role)
    const pick = rec?.picks?.[0]
    const title = a.additionalRoles?.length
      ? '<span class="model-role-title">' + esc(roleName(role)) + '</span>'
      : ''
    if (!pick)
      return (
        title + '<small>' + esc(rec?.status || 'Checking models…') + '</small>'
      )
    const name = modelInfo(pick.provider, pick.model)?.name || pick.model
    return `<button type="button" class="advice" data-go="advice" data-val="${esc(a.id)}" data-role="${role}" aria-label="Why Atlas recommends ${esc(modelCaption(pick))} for ${esc(a.name)}, ${esc(roleName(role))}">
      ${title}
      <span class="row">${I('Sparkles', 14)}<strong>${esc(name)}</strong>${I('ChevronRight', 13)}</span>
      <small>${esc(pick.provider)} · ${adviceEvidence(pick)}</small>
      <small>${adviceLimits(pick)}</small>
    </button>`
  })
  return (
    '<td class="advice-cell"><div class="advice-stack">' +
    items.join('') +
    '</div></td>'
  )
}
function adviceDialog(a, role) {
  const rec = suggested(a, role)
  if (!rec?.picks?.length) return
  const [winner, second] = rec.picks
  const taskName = (k) => s.guide.find((x) => x.task === k)?.title || k
  const percent = (n) => (n == null ? 'Not tested' : Math.round(100 * n) + '%')
  const passes = (n, d) => (d ? n + ' of ' + d : 'None yet')
  const compare = (c, i) => `<section class="advice-card">
    <div class="between cluster"><small class="${i ? 'dim' : 'yellow'}">${i ? 'Runner-up' : 'Recommended'}</small><small>${c.score.toFixed(1)} / 100</small></div>
    <h3 class="break">${esc(modelCaption(c))}</h3>
    <p class="small">${adviceLimits(c)}</p>
    <table><thead><tr><th>Task</th><th>Benchmark</th><th>Agent passes</th><th>Team passes</th></tr></thead>
    <tbody>${c.results.map((x) => `<tr><td>${esc(taskName(x.task))}</td><td>${percent(x.benchmark)}</td><td>${passes(x.agentPassed, x.agentJudged)}</td><td>${passes(x.passed, x.judged)}</td></tr>`).join('')}</tbody></table>
  </section>`
  const early = !winner.results.some((x) => x.agentJudged)
  const description =
    (second ? 'Atlas compared ' + rec.count + ' eligible models. ' : '') +
    adviceReason(winner, second)
  const note = early
    ? ' This agent has no reviewed results for the recommended model in this role yet.'
    : ''
  modal(
    'Why Atlas recommends this model',
    '',
    '<div class="cluster">' +
      who(a) +
      roleLabel(role) +
      '</div><p class="small">' +
      description +
      note +
      '</p>' +
      rec.picks.map(compare).join('') +
      '<p class="small">Scores weigh recent results, remaining quota and speed using your ' +
      esc(s.settings.routing.priority) +
      ' policy. The tighter quota window carries more weight. Reviews of this agent’s work count twice and appear in team totals. The table shows the latest benchmark for each task.</p>' +
      '<p class="small">Your selection stays in place. To switch, choose the starred option in the roster.</p>' +
      '<div class="row end">' +
      btn('close', 'Back to roster', '', 'secondary') +
      '</div>',
  )
}

function rosterPicker(a) {
  if (a.connection)
    return btn(
      'agent',
      a.connection.kind === 'local' ? 'Local · Fixed' : 'Hosted · Fixed',
      'SlidersHorizontal',
      'link',
      a.id,
    )
  if (s.settings.routing.mode === 'local') return '<small>Local only</small>'
  if (a.additionalRoles?.length || a.roleModels)
    return (
      '<div class="role-model-list">' +
      rolesFor(a)
        .map((role) =>
          rolePicker(role, a.roleModels?.[role], modelCaption(a), a),
        )
        .join('') +
      '</div>'
    )
  const key = a.model ? cloudKey(a.provider, a.model) : 'auto'
  return `<div class="roster-pick" data-pick="${esc(a.id)}">
  <select aria-label="Model for ${esc(a.name)}">${modelOptionsHtml(key, false, suggested(a, a.role)?.picks?.[0])}</select>
  ${effortMenu(key, a.effort, a.name)}
  ${a.model ? `<label><input type="checkbox" aria-label="Allow fallback for ${esc(a.name)}" ${a.allowSwitch === false ? '' : 'checked'}>Allow quota fallback</label>` : ''}</div>`
}
document.addEventListener('change', async (e) => {
  const picker = e.target.closest('[data-pick]')
  if (!picker) return
  const a = ag(picker.dataset.pick)
  const role = picker.dataset.roleModel
  const choice = picker.querySelector('select').value
  const [provider, model] =
    choice === 'auto' || choice === 'inherit'
      ? [a.provider, '']
      : choice.split('|')
  const allowSwitch = picker.querySelector('input')?.checked ?? true
  picker.querySelectorAll('input,select').forEach((el) => (el.disabled = true))
  try {
    await post('pickModel', {
      agent: a.id,
      role,
      inherit: choice === 'inherit',
      effort:
        e.target === picker.querySelector('select')
          ? 'auto'
          : picker.querySelector('[data-effort]')?.value || 'auto',
      provider,
      model,
      allowSwitch,
    })
    toast(
      a.name +
        ' · ' +
        (role ? roleName(role) + ' · ' : '') +
        (choice === 'inherit'
          ? 'Agent default'
          : model
            ? provider + ' / ' + model
            : 'Automatic') +
        ' saved for the next dispatch',
    )
  } catch (err) {
    render()
    toast(err.message)
  }
})
function roster(all) {
  const expanded = all
    ? '<th>Model selection</th><th>Atlas recommends</th>'
    : ''
  return `<table class="${all ? 'agent-table' : ''}"><thead><tr><th>Agent</th><th>Roles</th>${expanded}<th class="${all ? '' : 'desktop'}">Model route${info('Model route')}</th><th>Status</th></tr></thead><tbody>${s.agents
    .slice(0, all ? undefined : 6)
    .map((a) => {
      const running = (s.active || [s.running]).find(
        (job) => job?.agent === a.id,
      )
      const route = s.agentRoutes?.[a.id] || {}
      const provider = running ? running.provider || '—' : route.provider || '—'
      const model = running ? running.model : route.model || a.connection?.model
      const details = all
        ? '<td>' + rosterPicker(a) + '</td>' + adviceColumn(a)
        : ''
      const status = running
        ? 'Running'
        : !route.provider
          ? 'Blocked'
          : a.connection?.kind === 'hosted'
            ? 'Assigned'
            : 'Available'
      const icons = {
        Ollama: 'Cpu',
        Codex: 'Hexagon',
        Antigravity: 'Triangle',
        Claude: 'Sun',
        Hosted: 'Layers',
      }
      const tint = {
        Ollama: '#65dba8',
        Codex: '#bbbfc9',
        Claude: '#fb9a75',
        Antigravity: '#81aafc',
        Hosted: '#ffcd54',
      }
      return `<tr class="click" tabindex="0" data-go="agent" data-val="${a.id}"><td>${who(a)}</td><td>${all ? roleBadges(a) : esc(roleList(a))}</td>${details}<td class="${all ? '' : 'desktop'}" title="${esc(route.reason)}">${all && a.additionalRoles?.length ? '<small class="route-role">' + esc(running ? roleName(stageRole[running.kind] || running.kind) : roleName(a.role) + ' · Preview') + '</small>' : ''}<span class="model">${icons[provider] ? I(icons[provider], 15, tint[provider]) : ''}${esc(provider)}</span>${model && all ? '<small class="route-name break">' + esc(modelInfo(provider, model)?.name || model) + '</small>' : ''}</td><td>${pill(status)}</td></tr>`
    })
    .join('')}</tbody></table>`
}
function feed(entries) {
  return entries.length
    ? `<div class="feed">${entries
        .map((x, i) => {
          const [ic, c] = x.alert
            ? ['CircleAlert', '#ffba64']
            : x.title.includes('roster')
              ? ['Users', colors[1]]
              : x.title.includes('Provider')
                ? ['Cable', colors[3]]
                : x.project
                  ? ['Layers', colors[0]]
                  : ['Activity', 'var(--green)']
          return `<div class="feedline ${x.project ? 'click' : ''}" ${x.project ? 'data-go="project" data-val="' + x.project + '"' : ''}><span class="avatar" style="color:${c}">${I(ic, 16)}</span><div class="grow"><div class="between"><h3 class="break">${esc(x.title)}</h3><small>${ago(x.time)}</small></div><p>${esc(x.detail)}</p>${x.review ? reviewLink(x.review, 'Review') : ''}</div></div>`
        })
        .join('')}</div>`
    : empty('Bell', 'All caught up', 'Warnings and approvals will appear here.')
}
function composer() {
  return `<form class="composer" data-form="chat">${icon('attach', 'Paperclip', 'Attach a text file')}<textarea aria-label="Message chief" name="message" required rows="1" placeholder="Message ${esc(chief().name)}${innerWidth < 680 ? '…' : ' or tell me what you want to build…'}">${esc(chatDraft)}</textarea><button aria-label="Send message" class="primary send">${I('ArrowUp', 20)}</button></form>`
}
function overview() {
  const { rows, online } = scoutSnapshot(s)
  const h = new Date().getHours()
  const metric = (ic, c, name, value, key, note = '') =>
    `<button class="metric" data-go="tab" data-val="${key}"><span class="between"><span class="row">${I(ic, 18, c)}${name}</span>${I('ArrowUpRight', 16)}</span><strong>${value}<small>${note}</small></strong></button>`
  return providerHint(s,btn)+`<div class="hero"><canvas id="terrain"></canvas><div class="who" data-go="tab" data-val="Chief chat">${who(chief())}<span class="dim">·</span><span class="dim">Chief of staff</span></div><h1>Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, ${esc(s.settings.name)}.</h1>${composer()}</div>
 <div class="metrics">${metric('Layers', colors[0], 'Active projects', s.projects.filter((p) => !p.shelved).length, 'Projects')}${metric('Users', colors[1], 'Agents', s.agents.length, 'Agents', s.active?.length ? s.active.length + ' working' : '')}${metric('Radar', colors[2], 'Scouts online', '<span data-scout-count>' + online + '</span>', 'Scouts', rows.length ? 'of ' + rows.length : '')}${metric('Cpu', colors[3], 'Local calls', s.usage.filter((u) => u.provider === 'Ollama').length, 'Usage')}</div>
 ${scoutOverview(rows, { card, esc, I, btn, stamp })}
 <div class="dash">${card('Agent roster', roster(false), btn('tab', 'View all', 'ArrowRight', 'link', 'Agents'), 'scroll')}<div class="stack">${card(
   'Subscription limits',
   quotaSummary(),
   btn('tab', 'Usage', 'ArrowRight', 'link', 'Usage'),
 )}${card('Recent activity', feed(s.activity.slice(0, 3)), btn('tab', 'View all', 'ArrowRight', 'link', 'Activity'), '')}</div></div>`
}
function chatProject(m) {
  const target = project(m.project)
  if (!target) return ''
  if (
    m.pr &&
    target.checked === m.pr &&
    !target.shelved &&
    !target.pullRequests?.some((r) => r.signature === m.pr) &&
    s.github?.account.id === target.github?.account &&
    s.github?.repos.some(
      (r) => r.id === target.github?.id && r.write && !r.locked,
    )
  )
    return btn(
      'pullRequest',
      'Prepare pull request',
      'GitBranch',
      'secondary',
      m.project,
    )
  return btn(
    m.revision ? 'revise' : 'project',
    m.revision ? 'Review proposed revision' : 'Review ' + target.name,
    'Layers',
    'secondary',
    m.revision ? s.chat.indexOf(m) : m.project,
  )
}
function chat() {
  const parked = s.queue.some((j) => j.kind === 'chat' && j.waiting)
  const pending = [...(s.active || [s.running]), ...s.queue].some(
    (j) => j?.kind === 'chat',
  )
  return `<div class="chat">${title(chief().name, 'Chief of staff · ' + esc(s.agentRoutes?.[chief().id]?.provider || 'Route unavailable'), btn('agent', 'Profile', 'Settings', 'secondary', chief().id))}<div class="chatbox">${s.chat.map((m) => (m.by === 'user' ? `<div class="user prose">${userMessage(m.message,esc)}</div>` : `<div class="stack">${who(chief())}<p class="prose">${esc(m.message)}</p>${m.modelScout ? (m.offer&&s.modelOffers?.some(x=>x.id===m.offer)?btn('modelOffer','Compare results','ArrowRight','primary',m.offer):btn('tab','Open Model Scout','ArrowRight','link','Scouts')):''}${m.retryReading&&m.retryReading===s.retryReading&&!pending?btn('retryReading','Resume request','ArrowRight','primary',m.retryReading):''}${draftControl(m,btn)}${feedback(m.call)}${dreamChat(m)}${maintainer.button(m, s)}${m.review ? reviewLink(m.review, m.review.kind === 'issues' ? 'Review issue' : 'Review pull request') : ''}${m.project ? chatProject(m) : ''}</div>`)).join('') || empty('MessagesSquare', 'What should we build?', 'Describe your project. I’ll draft a brief and choose a team. You can review it before starting work.')}${parked ? '<div class="notice">Your request is saved. It will resume when quota returns. ' + btn('cancelWait', 'Cancel request', 'X', 'link') + '</div>' : pending ? '<p class="yellow">Waiting for ' + esc(chief().name) + '…</p>' : ''}</div><div class="sticky">${composer()}<p class="small spaced">Type /usage for a local quota report. The selected model receives this conversation and relevant context.</p></div></div>`
}
const newProject = () => btn('new', 'New project', 'Plus', 'primary')
function projects() {
  if (pid && project(pid)) return detail(project(pid))
  return (
    title(
      'Projects',
      'Start a project, bring in existing work or choose how to share it.',
      btn('guide','Get started','Compass',s.projects.length?'secondary':'primary') +
      btn('github', 'GitHub', 'GitBranch') +
        btn('takeover', 'Open folder', 'FolderOpen') +
        newProject(),
    ) +
    projectDirectory(s,filter,{ag,esc,I,btn,pill,stamp,card,empty,chief})
  )
}
function browserRows(report) {
  return (
    (report.stages?.length
      ? '<div class="preview-stages">' +
        report.stages
          .map((stage) => '<span>' + I('Check', 14) + esc(stage) + '</span>')
          .join('') +
        '</div>'
      : '') +
    (report.services?.length > 1
      ? '<div class="service-list">' +
        [...report.services]
          .sort((a, b) => a.prefix.length - b.prefix.length)
          .map(
            (svc) =>
              '<div><strong class="break">' +
              esc(svc.name) +
              '</strong><span>' +
              esc(
                { static: 'Static UI', node: 'Node.js', python: 'Python' }[
                  svc.kind
                ],
              ) +
              '</span><code class="break">' +
              esc(svc.prefix) +
              '</code></div>',
          )
          .join('') +
        '</div>'
      : '') +
    '<div class="browser-rows">' +
    report.results
      .map(
        (row) => `<div class="browser-case">
    <div class="between cluster"><strong class="break">${esc(row.name)}</strong>${pill(row.error ? 'Failed' : 'Passed')}</div>
    <small>${esc(row.screen)}${row.width ? ' · ' + row.width + 'px' : ''}${row.passed ? ' · ' + row.passed + ' steps passed' : ''}</small>
    ${row.error ? '<p class="red small break">' + esc(row.error) + '</p>' : ''}
    ${row.observations?.length ? '<details><summary>Observed results</summary>' + row.observations.map((o) => '<p class="small break">Step ' + esc(o.step) + ' · ' + esc(o.action) + ' ' + esc(o.selector) + ' · Expected ' + esc(o.expected) + ' · Observed ' + esc(o.actual) + '</p>').join('') + '</details>' : ''}
  </div>`,
      )
      .join('') +
    '</div>'
  )
}
function browserPanel(p) {
  if (p.self) return ''
  const running = p.previewPhase
  const phase =
    running === 'Browser tests' ? 'Testing desktop and mobile layouts' : running
  const off = p.browserMode === 'off'
  const history = p.steps.filter((x) => x.cycle === p.cycle && x.browser)
  if (p.pendingBrowser) history.push(p.pendingBrowser)
  const latest = history.at(-1)
  const mode = off
    ? 'Off'
    : p.browserMode === 'required'
      ? 'Required'
      : 'Automatic'
  if (!latest || p.status === 'Ready' || off) {
    const note = off
      ? 'Browser testing is off for this project.'
      : running
        ? esc(phase) + '…'
        : p.managedPreview
          ? 'FD will prepare the app, start its services and create fresh test data for each browser scenario.'
          : p.browserMode === 'required'
            ? 'The reviewer must test a working web app before this project can pass.'
            : 'The reviewer tests web apps at desktop and mobile widths. Atlas sends failures back for repair.'
    return card(
      'Browser tests',
      '<p class="small">' + note + '</p>',
      running ? pill('Running') : '<small>' + mode + '</small>',
    )
  }
  const report = latest.browser
  const repaired = report.pass && history.some((x) => !x.browser.pass)
  const tests = p.browserPlan?.tests || []
  const description = p.pendingBrowser
    ? 'Browser checks passed · awaiting review'
    : running
      ? phase + '…'
      : repaired
        ? 'Passed after repair'
        : report.pass
          ? 'Browser checks passed'
          : p.next === 'develop' && p.status !== 'Blocked'
            ? 'Sent to ' + ag(p.team.Developer).name + ' for repair'
            : 'Browser checks failed'
  const total = report.results.length
  const passed = report.results.filter((x) => !x.error).length
  return card(
    'Browser tests',
    `<div class="browser-review">
    <div class="between cluster"><strong>${esc(description)}</strong><small>${passed} of ${total} passed</small></div>
    <p class="small break">${esc(latest.name)} · ${report.services?.length > 1 ? 'Local services' : report.entry === '/' ? 'Local server' : esc(report.entry)} · ${stamp(latest.time)}</p>
    ${p.browserReport ? '<p class="small break">' + esc(report.browser || 'FD') + ' · ' + esc(p.browserReport) + ' in Files</p>' : ''}
    ${browserRows(report)}
    ${tests.length ? '<details><summary>Test steps and expected results</summary>' + tests.map((t) => '<p class="small spaced break">' + esc(t.name) + '</p><ol class="small">' + t.steps.map((x) => '<li class="break">' + esc([x.action, x.selector, x.value].filter((v) => v !== undefined).join(' ')) + '</li>').join('') + '</ol>').join('') + '</details>' : ''}
    ${
      history.length > 1
        ? '<details><summary>Previous runs · ' +
          (history.length - 1) +
          '</summary>' +
          history
            .slice(0, -1)
            .reverse()
            .map(
              (x) =>
                '<p class="small spaced">' +
                stamp(x.time) +
                '</p>' +
                browserRows(x.browser),
            )
            .join('') +
          '</details>'
        : ''
    }
  </div>`,
    pill(running ? 'Running' : report.pass ? 'Passed' : 'Failed'),
  )
}

function acceptancePanel(p) {
  const steps = p.steps.filter((x) => x.cycle === p.cycle)
  const check = steps.findLast((x) => x.kind === 'check')
  const lead = steps.findLast((x) => x.kind === 'signoff')
  const signed = !!p.checked && lead?.signed === p.checked
  const names = {
    lead: 'Plan',
    research: 'Research',
    develop: p.auditOnly ? 'Source audit' : 'Development',
    check: 'Independent review',
    signoff: 'Lead verification',
    release: 'Release review',
  }
  const saved = p.regressions || []
  const plan = p.acceptance
  const legacy =
    p.cycle && !plan && ['Complete', 'Released', 'Approval'].includes(p.status)
  const tasks = (p.assignments || [])
    .map((t) => {
      const assigned = ag(t.owner)
      const step = steps.findLast((x) => x.kind === t.kind)
      const current = p.next === t.kind
      const done = t.kind === 'signoff' ? signed : t.done && !!plan
      const status = current
        ? p.status
        : done
          ? 'Complete'
          : step?.pass === false
            ? 'Failed'
            : 'Pending'
      return `<div class="between cluster"><div class="break"><strong>${esc(names[t.kind])}</strong><br><small class="break">${esc(assigned.name)}${t.call && (t.model || t.provider) ? ' · ' + esc(t.model || t.provider) : ''}</small></div>${pill(status)}</div>`
    })
    .join('')
  const criteria = plan?.criteria || []
  const checklist = criteria
    .map((c) => {
      const proof = check?.coverage?.find((x) => x.id === c.id)
      const verified = signed && lead.verification.find((x) => x.id === c.id)
      return `<details><summary class="break">${esc(c.id)} · ${esc(c.requirement)}</summary>
 <p class="spaced small break">Method · ${esc(c.method)}</p>
 <p class="spaced small break">Reviewer · ${esc(proof?.evidence || 'Pending')}</p>
 ${proof?.tests.length ? '<p class="small break">Tests · ' + esc(proof.tests.join(' · ')) + '</p>' : ''}
 <p class="spaced small break">Lead · ${esc(verified?.evidence || 'Pending')}</p></details>`
    })
    .join('')
  return card(
    'Acceptance',
    `<div class="stack">
 ${p.auditOnly ? '<p class="small">Verification only · Files locked · Deployment off</p>' : ''}
 ${legacy ? '<p>Historical cycle · No lead sign-off recorded.</p>' : tasks}
 ${signed ? '<p class="small break">Signed by ' + esc(lead.name) + ' · ' + stamp(lead.time) + '</p>' : ''}
 ${criteria.length ? '<details><summary>Criteria · ' + (signed ? criteria.length : 0) + ' of ' + criteria.length + ' verified by lead</summary><div class="stack spaced">' + checklist + '</div></details>' : ''}
 ${saved.length ? '<details><summary>Saved tests · ' + saved.length + '</summary><p class="small spaced">' + (p.browserMode === 'off' ? 'Browser testing is off. Saved tests are retained.' : 'Each scenario runs on desktop and mobile.') + '</p>' + saved.map((r) => '<p class="small break spaced">Cycle ' + r.cycle + ' · ' + esc(r.test.name) + '</p>').join('') + '</details>' : ''}
 </div>`,
    p.cycle ? '<small>Cycle ' + p.cycle + '</small>' : '',
  )
}

function deletionBusy(p) {
  return (
    ['Running', 'Queued', 'Waiting for quota'].includes(p.status) ||
    [...s.active, ...s.queue].some((job) => job.project === p.id)
  )
}
function deleteButton(p, compact = false) {
  const label = compact ? 'Delete' : 'Delete project'
  if (deletionBusy(p))
    return (
      '<button type="button" class="link" disabled title="Pause this project or wait for its work to finish.">' +
      label +
      '</button>'
    )
  return btn('confirmDeleteProject', label, 'Trash2', 'link red', p.id)
}
function confirmDeleteProject(p) {
  if (!p || deletionBusy(p))
    throw Error('Pause this project or wait for its work to finish.')
  const count = s.scouts.filter((x) => x.project === p.id).length
  modal(
    'Delete project?',
    'deleteProject',
    '<h3 class="break">' +
      esc(p.name) +
      '</h3>' +
      '<p>This permanently removes the project from FD, including its saved files, work history and test results.' +
      (p.improvement?.review
        ? ' Owner decisions stay on this computer. Maintainer may keep a separate local record of assignment summaries, criteria and evidence only for the current signed review if it passes privacy checks. A superseded or ineligible review cannot be restored. Keep the project if you need its full history.'
        : '') +
      (count
        ? ' FD will also revoke ' +
          count +
          ' Scout ' +
          (count === 1 ? 'registration' : 'registrations') +
          '.'
        : '') +
      '</p>' +
      '<p>Original folders, GitHub repositories, deployments, backups and separate on-disk files stay in place. Shared chat, agent memories and usage history are kept.</p>' +
      '<input type="hidden" name="revision" value="' +
      esc(p.deletionRevision) +
      '">' +
      field(
        'Type the project name to confirm',
        'confirm',
        '',
        'text',
        'required autocomplete="off" spellcheck="false"',
      ) +
      '<div class="row end">' +
      btn('close', 'Cancel') +
      '<button type="submit" class="delete-confirm" disabled>Delete project</button></div>',
    p.id,
  )
  const form = $('dialog form')
  const input = form.elements.confirm
  input.addEventListener('input', () => {
    form.querySelector('[type=submit]').disabled = input.value !== p.name
  })
  input.focus()
}
function detail(p){return viewProject(p,{s,btn,esc,I,pill,deleteButton,improvementCard,card,reviewLink,githubCard,stamp,ag,chief,projectIdeas,browserPanel,feedback,browserRows,acceptancePanel,who,roleName})}
function projectForm(p, revision, saved) {
  return modal(
    p ? 'Brief & team' : 'New project',
    p ? 'update' : 'create',
    (p ? '<input type="hidden" name="revision" value="' + esc(p.deletionRevision) + '">' : '') +
      field('Name', 'name', p?.name??saved?.draft.name, 'text', 'required maxlength="80"') +
      area(
        'What would you like to make?',
        'brief',
        revision || p?.brief || saved?.draft.brief,
        'required placeholder="For example, a shopping list my family can share. Let us check off items as we shop."',
      ) +
      (p
        ? `<div class="split">${Object.keys(p.team).filter(k=>!k.startsWith('Security'))
            .map((k) =>
              select(
                roleName(k),
                k,
                s.agents.filter((a) => rolesFor(a).includes(k)),
                p.team[k],
              ),
            )
            .join('')}</div>`
        : select('Where should people use it?', 'deliveryChoice', [
          {id:'decide',name:'Help me choose later'},
          {id:'web',name:'In a web browser'},
          {id:'mac',name:'On a Mac'},
          {id:'windows',name:'On Windows'},
          {id:'linux',name:'On Linux'},
          {id:'desktop',name:'On Mac, Windows and Linux'},
        ],'decide') + '<p>This tells the team what to build. Creating an installer or putting it online may need extra steps. Nothing gets published here.</p>') +
      (p?.self?'':securityChoices(p,s,esc,rolesFor,saved?.draft.analysts))+
      (p?.self
        ? ''
        : select(
            'Should the team try it in a browser?',
            'browserMode',
            [
              { id: 'auto', name: 'Let the team decide' },
              {
                id: 'required',
                name: 'Yes, require a browser test before approval',
              },
              { id: 'off', name: 'No, skip the built-in browser test' },
            ],
            p?.browserMode || 'auto',
          ) +
          '<p class="small">Tests can download software and run your project on this computer. FD removes temporary test data afterward.</p>') +
      (p?.self
        ? '<div class="notice">This is an isolated copy. Review and merge source changes manually.</div>'
        : check('deploy', 'Prepare a release for me to approve', p?.deploy??saved?.draft.deploy)) +
      submit(p ? 'Save & reset review' : 'Create project'),
    p?.id??saved?.call,
  )
}
const policies = {
  cloud: 'Cloud only',
  assigned: 'Cloud + assigned local models',
  auto: 'Local first',
  local: 'Local only',
}
function modelReceipt(u){
  if(u.resolvedModel===null)return (u.model||'Default')+' · Actual model unknown'+(u.reportedModels?.length?' · Reported '+u.reportedModels.join(', '):'')
  return u.providerChange?'Requested '+u.model+' → provider used '+u.resolvedModel:u.resolvedModel||u.model||'Provider default'
}
function modelInfo(provider, id) {
  return s.resources.catalog?.[provider]?.models.find((m) => m.id === id)
}
function cloudKey(provider, id) {
  return provider + '|' + id
}
function modelOptionsHtml(selected, custom = true, pick) {
  const catalog = s.resources.catalog || {}
  let html =
    '<option value="auto" ' +
    (selected === 'auto' ? 'selected' : '') +
    '>Automatic · Let Atlas choose</option>'
  for (const [provider, enabled] of Object.entries(s.settings.enabled)) {
    const group = catalog[provider]
    const options = new Map(
      (group?.models || []).map((m) => [
        m.id,
        m.name + (m.default ? ' · Default' : '') + (m.deprecated?' · Being phased out':'') + (group.status!=='Ready'?' · Last known':'') ,
      ]),
    )
    for (const m of s.settings.routing.models?.[provider] || [])
      if (!options.has(m.name)) options.set(m.name, m.name + ' · Configured')
    if (selected.startsWith(provider + '|')) {
      const prev = selected.slice(provider.length + 1)
      if (!options.has(prev)) options.set(prev, prev + ' · Saved, availability unknown')
    }
    html +=
      '<optgroup label="' +
      esc(provider + (enabled ? group?.status==='Ready'?'':' · Unverified' : ' · Disabled')) +
      '">'
    for (const [id, name] of options) {
      const key = cloudKey(provider, id)
      html +=
        '<option value="' +
        esc(key) +
        '" ' +
        (key === selected ? 'selected' : !enabled ? 'disabled' : '') +
        '>' +
        (pick?.provider === provider && pick.model === id ? '★ ' : '') +
        esc(provider + ' · ' + name) +
        '</option>'
    }
    if (!options.size)
      html +=
        '<option disabled>' +
        esc(group?.status || 'Loading models…') +
        '</option>'
    html += '</optgroup>'
  }
  return custom
    ? html + '<option value="custom">Enter another model ID…</option>'
    : html
}
function cloudFields(a) {
  const selected = a?.model ? cloudKey(a.provider, a.model) : 'auto'
  return `<div data-connection="workspace" class="stack">
 <label><span id="cloudLabel">Cloud model</span><select name="cloudModel" required>${modelOptionsHtml(selected)}</select></label>
 <div id="defaultEffort" data-model="${esc(selected)}">${effortMenu(selected, a?.effort, a?.name || 'agent')}</div>
 <small>Higher effort may use more quota. A fallback uses its own supported settings.</small>
 <div class="between cluster"><small id="modelCounts" class="break grow"></small>${btn('refreshModels', 'Refresh models', 'RefreshCw', 'link')}</div>
 <div id="providerField">${select('Preferred provider', 'provider', Object.keys(s.settings.enabled), a?.provider)}</div>
 <div id="customField">${field('Model ID', 'customModel', '', 'text', 'maxlength="120" placeholder="Exact CLI model ID"')}</div>
 <div id="switchField">${check('allowSwitch', 'Allow temporary fallback at quota limits', a?.allowSwitch !== false)}</div>
 <p id="modelHint" class="small break"></p>
 ${a?.role === 'Chief' ? '' : '<section id="roleModels" hidden><h3>Models by role</h3><p class="small">Choose a model for each role or let Atlas decide. Agent default follows the selection above.</p><div class="role-model-list"></div></section>'}${a?.connection ? '<p class="small yellow">Saving this connection removes the current attachment and any saved key.</p>' : ''}
 </div>`
}
function updateModelPicker(refill = false) {
  const form = $('dialog form[data-form="agent"]')
  if (!form) return
  const f = form.elements,
    choice = f.cloudModel.value
  if (refill) {
    f.cloudModel.innerHTML = modelOptionsHtml(choice)
    f.cloudModel.value = choice
  }
  const effort = form.querySelector('#defaultEffort')
  if (effort.dataset.model !== choice || refill) {
    const saved =
      effort.dataset.model === choice
        ? effort.querySelector('select')?.value
        : ''
    effort.dataset.model = choice
    effort.innerHTML = effortMenu(
      choice,
      saved === 'auto' ? '' : saved,
      'agent',
    )
  }
  profileRolePickers(form, refill)
  const auto = choice === 'auto',
    custom = choice === 'custom'
  const [provider, id] = choice.split('|')
  $('#providerField').hidden = !auto && !custom
  $('#customField').hidden = !custom
  $('#switchField').hidden = auto
  f.customModel.required = custom && f.connection.value === 'workspace'
  const status = Object.keys(s.settings.enabled).map((k) => {
    const entry = s.resources.catalog?.[k]
    return (
      k +
      ' ' +
      (!entry
        ? '…'
        : entry.status === 'Ready'
          ? entry.models.length
          : entry.status === 'Cached'
            ? entry.models.length + ' cached'
            : entry.status)
    )
  })
  $('#modelCounts').textContent = status.join(' · ')
  $('#modelHint').textContent = auto
    ? 'Atlas chooses using task results and subscription balances. Your preferred provider is a guide.'
    : (custom ? '' : provider + ' · ' + id + ' — ') +
      (f.allowSwitch.checked
        ? 'Atlas uses this model when available and switches back after quota recovery.'
        : 'Atlas waits for this model when quota is low.') +
      (s.settings.routing.mode === 'local'
        ? ' Local only takes precedence.'
        : '')
}
function showConnection() {
  const form = $('form[data-form="agent"]')
  if (!form) return
  updateModelPicker()
  const choice = form.elements.connection.value
  for (const group of form.querySelectorAll('[data-connection]')) {
    group.hidden = group.dataset.connection !== choice
    for (const input of group.querySelectorAll('input,select'))
      input.disabled = group.hidden
  }
  const save = form.querySelector('button[type="submit"]')
  save.disabled =
    (choice === 'local' && !form.elements.localPin?.value) ||
    (choice === 'hosted' && s.settings.routing.mode === 'local')
}
function policyFields() {
  const form = $('form[data-form="settings"]')
  if (!form) return
  const mode = form.elements.mode.value
  form.elements.localModel.closest('label').hidden = [
    'cloud',
    'assigned',
  ].includes(mode)
  $('#policyNote').textContent = {
    cloud:
      'Use cloud providers for all agents and dreams. Local connections pause. Ollama scanning and tests are off.',
    assigned:
      'Only agents with a local model saved in their profile use Ollama. Everyone else stays in the cloud. No local benchmarks.',
    auto: 'Use eligible local models across the workspace. Dream generation stays local. Asking the chief for advice can use a cloud provider.',
    local: 'Limit inference to Ollama. Hosted attachments pause.',
  }[mode]
}
document.addEventListener('change', (e) => {
  if (e.target.name === 'mode') policyFields()
  if (e.target.matches('#roleModels select:not([data-effort])')) {
    const row = e.target.closest('[data-role-model]')
    row.querySelector('[data-effort-box]').innerHTML = effortMenu(
      e.target.value,
      '',
      roleName(row.dataset.roleModel),
    )
    e.target.closest('[data-role-model]').querySelector('label').hidden =
      !e.target.value.includes('|')
  }
  if (['role', 'additionalRoles'].includes(e.target.name))
    previewRole(e.target.form)
  if (['cloudModel', 'allowSwitch'].includes(e.target.name)) updateModelPicker()
  if (['connection', 'localPin'].includes(e.target.name)) showConnection()
})
function extraRoleFields(a) {
  if (a?.role === 'Chief') return ''
  const primary = a?.role || projectRoles[0]
  return `<fieldset class="extra-roles" data-primary="${primary}">
    <legend>Additional roles</legend>
    <div>${projectRoles.map((r) => `<label ${r === primary ? 'hidden' : ''} title="${esc(responsibilities[r])}"><input type="checkbox" name="additionalRoles" value="${r}" ${a?.additionalRoles?.includes(r) ? 'checked' : ''} ${r === primary ? 'disabled' : ''}>${esc(roleName(r))}</label>`).join('')}</div>
    <p class="small">Atlas can assign any selected role per project. A different agent reviews the developer’s work.</p>
  </fieldset>`
}
function previewRole(form) {
  const a = ag(form.dataset.val)
  const role = form.elements.role.value
  const fields = form.querySelector('.extra-roles')
  const old = fields.dataset.primary
  const boxes = [...fields.querySelectorAll('input')]
  if (role !== old) {
    // Promoting a checked role keeps the previous primary as an additional role.
    const promote = boxes.find((x) => x.value === role).checked
    for (const box of boxes) {
      if (box.value === old) box.checked = promote
      if (box.value === role) box.checked = false
      box.disabled = box.parentElement.hidden = box.value === role
    }
    fields.dataset.primary = role
  }
  profileRolePickers(form, true)
  const extras = boxes.filter((x) => x.checked).map((x) => x.value)
  const summary = form.querySelector('.agent-summary')
  if (summary) {
    const draft = { ...a, role, additionalRoles: extras }
    summary.querySelector('.cluster .cluster').innerHTML =
      who(draft) + roleBadges(draft)
    summary.querySelector('p').textContent = responsibilities[role]
  }
  if(!a)form.querySelector('#role-purpose').textContent=responsibilities[role]
  const handoff = form.querySelector('#roleHandoff')
  const values = new FormData(form)
  handoff.innerHTML = ''
  handoff.hidden = true
  $('#error').textContent = ''
  let plans
  try {
    plans = rolePlan(s, a, role, extras)
  } catch (error) {
    handoff.textContent = error.message
    handoff.hidden = false
    return
  }
  for (const { previous, swap, projects, choices } of plans) {
    if (!swap && !projects.length) continue
    const label = roleName(previous)
    const message = swap
      ? a.name +
        ' is the only ' +
        label +
        '. Swap roles or keep ' +
        label +
        ' as an additional role.'
      : 'Choose who will take over as ' + label + ' on existing projects.'
    const key = previous === a.role ? 'cover' : 'cover' + previous
    handoff.insertAdjacentHTML(
      'beforeend',
      '<p>' +
        esc(message) +
        '</p>' +
        select(
          swap ? 'Swap roles with' : 'Transfer ' + label + ' assignments to',
          key,
          [{ id: '', name: 'Choose an agent' }, ...choices],
          values.get(key) || '',
        ) +
        (projects.length
          ? '<small>Projects affected (' +
            projects.length +
            ') · ' +
            esc(projects.map((p) => p.name).join(', ')) +
            '</small>'
          : ''),
    )
    handoff.hidden = false
  }
}
function agentForm(a) {
  const c = a?.connection,
    mode = s.settings.routing.mode
  const route = s.agentRoutes?.[a?.id]
  const locals = (s.resources.Ollama?.models || [])
    .filter((m) => m.safe)
    .map((m) => m.name)
  if (c?.kind === 'local' && !locals.includes(c.model)) locals.push(c.model)
  const blocked = mode === 'cloud'
  const localFields = blocked
    ? '<p class="small">Cloud only is active. To use Ollama for just this agent, open Settings → Edit preferences, choose <b>Cloud + assigned local models</b> under Dispatch policy and save. Then return here.</p>'
    : locals.length
      ? select(
          'Ollama model',
          'localPin',
          [{ id: '', name: 'Choose an installed model' }, ...locals],
          c?.kind === 'local' ? c.model : '',
        ) +
        '<p class="small">This model takes precedence over all cloud role settings. An unavailable model or a large prompt stops the task.</p>'
      : '<p class="small">No eligible local models found. Start Ollama, then refresh readings in Usage.</p>'
  const test =
    c && route?.provider
      ? btn('testConnection', 'Test saved model', 'Zap', 'secondary', a.id)
      : ''
  modal(
    a ? 'Agent profile' : 'Add agent',
    'agent',
    (a
      ? `<div class="agent-summary"><div class="between cluster"><div class="cluster">${who(a)}${roleBadges(a)}</div><small>${esc(policies[mode])}</small></div><p class="small">${esc(responsibilities[a.role])}</p></div>`
      : '') +
      '<div class="split">' +
      field('Name', 'name', a?.name, 'text', 'required maxlength="32"') +
      (a?.role === 'Chief'
        ? '<label>Role<select disabled><option>Chief of staff</option></select></label>'
        : select(
            'Primary role',
            'role',
            projectRoles.map((id) => ({
              id,
              name: roleNames[roles.indexOf(id)],
            })),
            a?.role,
          )) +
      '</div>' +
      (a?'':'<p id="role-purpose" class="small">'+esc(responsibilities.Lead)+'</p>')+
      extraRoleFields(a) +
      (a
        ? '<input type="hidden" name="originalRoles" value="' +
          esc(rolesFor(a).join(',')) +
          '">'
        : '') +
      '<div id="roleHandoff" class="notice stack tight" aria-live="polite" hidden></div>' +
      '<div class="connection stack">' +
      select(
        'Model connection',
        'connection',
        [
          { id: 'workspace', name: 'Cloud · Subscription models' },
          { id: 'local', name: 'Local · Ollama' },
          { id: 'hosted', name: 'Hosted · Chat Completions' },
        ],
        c?.kind || 'workspace',
      ) +
      cloudFields(a) +
      '<div data-connection="local" class="stack">' +
      localFields +
      '</div>' +
      '<div data-connection="hosted" class="stack">' +
      (mode === 'local'
        ? '<p class="yellow">Hosted models are disabled in Local only mode.</p>'
        : '') +
      field(
        'HTTPS base URL or Chat Completions URL',
        'endpoint',
        c?.endpoint,
        'url',
        'required placeholder="https://models.example.com/v1" autocomplete="off"',
      ) +
      field(
        'Hosted model ID',
        'hostedModel',
        c?.kind === 'hosted' ? c.model : '',
        'text',
        'required maxlength="160" placeholder="Model ID from your provider"',
      ) +
      field(
        'API key',
        'apiKey',
        '',
        'password',
        'autocomplete="new-password" placeholder="' +
          (c?.needsKey && route?.provider
            ? 'Leave blank to keep the saved key'
            : 'Bearer token') +
          '"',
      ) +
      check(
        'anonymous',
        'This endpoint needs no key',
        c?.kind === 'hosted' && !c.needsKey,
      ) +
      '<p class="small">This connection applies to all roles. Use an OpenAI-compatible host you trust. It receives this agent’s task context, which may include files and memories. Provider charges may apply. No automatic fallback or scheduled tests.</p><p class="small">Keys are stored unencrypted in a separate local file and excluded from portable exports. Re-enter the key after migration.</p></div></div>' +
      (route
        ? `<div class="stack"><p class="small break"><b>${route.provider ? 'Saved ' + esc(roleName(a.role)) + ' route · ' + esc(route.provider) : 'Connection paused'}</b><br>${esc(route.reason)}</p>${test}</div>`
        : '') +
      area('Personality and instructions', 'personality', a?.personality) +
      (a
        ? `<details><summary>Memory · ${a.memory.length} entries</summary>${a.memory
            .slice()
            .reverse()
            .map((m) => '<p class="prose spaced">' + esc(m) + '</p>')
            .join(
              '',
            )}${a.memory.length ? btn('forget', 'Clear memory', 'Trash2', 'secondary spaced', a.id) : ''}</details>`
        : '') +
      submit('Save agent'),
    a?.id,
  )
  showConnection()
}
let dreamShelf = false
const openDreams = new Set()
const expandedRounds = new Map()
const dreamById = (id) => s.dreams.find((d) => d.id === id)
const dreamName = (d) => d.title || d.topic || 'Free exploration'
const dreamLive = (d) =>
  ['Queued', 'Dreaming', 'Waiting for quota'].includes(d.status)
const reviewingDream = (d) =>
  [...s.queue, ...s.active].some((j) => j.idea === d.id)
function dreamButtons(d) {
  const p = project(d.project)
  const pending = reviewingDream(d)
  if (dreamLive(d))
    return btn('stopDream', 'Stop', 'CircleStop', 'secondary', JSON.stringify([d.id, d.generation]))
  if (d.shelved)
    return btn('shelveDream', 'Restore', 'RotateCcw', 'secondary', d.id)
  if (pending)
    return btn(
      'tab',
      'View in Chief chat',
      'MessageSquare',
      'secondary',
      'Chief chat',
    )
  if (!d.rounds.length) return ''
  return (
    btn('askDream', 'Ask ' + chief().name, 'MessageSquare', 'primary', d.id) +
    (p
      ? btn('project', 'Open project', 'Layers', 'secondary', p.id)
      : btn('promote', 'Create project', 'Plus', 'secondary', d.id))
  )
}
function dreamEntry(d) {
  const open = openDreams.has(d.id)
  const a = ag(d.agent)
  const pending = reviewingDream(d)
  const label = dreamName(d)
  const count = d.rounds.length
  const assessment =
    d.assessment &&
    s.chat.find((m) => m.call === d.assessment && m.idea === d.id)
  const ended =
    d.status === 'Complete' && /time limit reached/i.test(d.error || '')
  const actions = dreamButtons(d)
  const more = !dreamLive(d) && !pending
  const rounds = expandedRounds.get(d.id) ?? new Set([count - 1])
  return `<article class="card dream-entry">
 <div class="dream-top"><button class="dream-toggle" data-go="toggleDream" data-val="${esc(d.id)}" aria-expanded="${open}" aria-controls="dream-${esc(d.id)}">
 ${I(open ? 'ChevronDown' : 'ChevronRight', 18)}${avatar(a)}
 <span class="grow"><strong>${esc(label)}</strong><small>${esc(a.name)} · ${stamp(d.created)} · ${d.minutes} min · ${count} ${count === 1 ? 'round' : 'rounds'}</small></span></button>
 <div class="cluster">${assessment ? '<small class="dream-insight">' + I('Lightbulb', 15) + ' ' + esc(chief().name) + ' reviewed</small>' : ''}${pill(pending ? 'Reviewing' : d.shelved ? 'Shelved' : d.status)}</div></div>
 <div class="dream-actions cluster">${actions}
 ${more && !d.shelved ? btn('shelveDream', 'Shelve', 'Archive', 'link', d.id) : ''}
 ${more ? btn('deleteDream', 'Delete', 'Trash2', 'link red', d.id) : ''}</div>
 <div id="dream-${esc(d.id)}" ${open ? '' : 'hidden'}>${
   open
     ? `<div class="pad stack dream-body">
 ${d.topic ? '<p class="prose">' + esc(d.topic) + '</p>' : ''}
 ${d.continuation?.direction ? '<details data-round="-1" data-idea="' + esc(d.id) + '" ' + (rounds.has(-1) ? 'open' : '') + '><summary>Direction for this session · From round ' + (d.continuation.after + 1) + '</summary><div class="prose">' + esc(d.continuation.direction) + '</div></details>' : ''}
 ${ended ? '<small>Time limit reached. Completed rounds are saved.</small>' : d.error ? '<p class="red break">' + esc(d.error) + '</p>' : ''}
 ${assessment ? `<section class="notice stack">${who(chief())}<small>Assessment · ${stamp(assessment.time)}${d.assessedRounds < count ? ' · Earlier rounds only' : ''}</small><p class="prose">${esc(assessment.message)}</p>${btn('tab', 'Chief chat', 'ArrowRight', 'link', 'Chief chat')}</section>` : ''}
 ${more && !d.shelved ? `<div class="cluster">${btn('continueDream', 'Continue dreaming', 'MoonStar', 'secondary', d.id)}${count && !project(d.project) && availableTargets().length ? btn('linkDream', 'Add to existing project', 'Layers', 'secondary', d.id) : ''}</div>` : ''}
 ${d.rounds.map((r, i) => `<details data-round="${i}" data-idea="${esc(d.id)}" ${rounds.has(i) ? 'open' : ''}><summary>Round ${i + 1}${i === count - 1 ? ' · Latest' : ''}</summary><p class="prose">${esc(r)}</p></details>`).join('')}
 ${btn('toggleDream', 'Collapse dream', 'ChevronDown', 'link', d.id)}
 </div>`
     : ''
 }</div></article>`
}
document.addEventListener(
  'toggle',
  (e) => {
    const el = e.target
    if (!el.isConnected || !el.matches('details[data-idea]')) return
    const rows = el.closest('article').querySelectorAll('details[open]')
    expandedRounds.set(
      el.dataset.idea,
      new Set([...rows].map((n) => Number(n.dataset.round))),
    )
  },
  true,
)
function dreams() {
  const list = s.dreams.filter((d) => !!d.shelved === dreamShelf)
  const launch = btn('dream', 'Start a dream', 'MoonStar', 'primary')
  return (
    title(
      'Dream Lab',
      'Explore an idea, ask ' +
        chief().name +
        ' for advice or turn it into a project.',
      launch,
    ) +
    `<div class="tabs">${[false, true].map((x) => btn('dreamFilter', (x ? 'Shelved' : 'Active') + ' · ' + s.dreams.filter((d) => !!d.shelved === x).length, '', x === dreamShelf ? 'active' : '', Number(x))).join('')}</div>
 <div class="stack">${list.map(dreamEntry).join('') || card('Dream journal', empty('MoonStar', dreamShelf ? 'No shelved dreams' : 'Room for new ideas', dreamShelf ? 'Shelve an idea to keep its rounds here for later.' : 'Choose an agent and a time limit. Dreams stay here until you decide what to do with them.'), '', '')}</div>`
  )
}
function dreamChat(m) {
  const d = m.idea && dreamById(m.idea)
  if (!d) return ''
  return (
    '<div class="cluster">' +
    btn('openDream', 'Open dream', 'MoonStar', 'secondary', d.id) +
    (!d.shelved && !dreamLive(d) && !project(d.project) && !reviewingDream(d)
      ? btn('promote', 'Create project', 'Plus', 'secondary', d.id)
      : '') +
    '</div>'
  )
}
function availableTargets() {
  return s.projects.filter((p) => !p.self && !p.shelved && !deletionBusy(p))
}
function sharingFields() {
  return (
    '<input type="hidden" name="sharingRevision" value="' + esc(s.settings.routing.revision ?? 'initial') + '">' +
    '<input type="hidden" name="sharing" value="' + esc(s.settings.routing.mode) + '">'
  )
}
function generationNotice(continuing = false) {
  const local = ['local', 'auto'].includes(s.settings.routing.mode)
  return (
    sharingFields() +
    (local
      ? '<p><strong>Only a local model receives these details.</strong></p>'
      : s.settings.routing.mode === 'assigned'
        ? '<p><strong>Agents with a fixed Ollama connection use only that local model.</strong> For other agents, a cloud provider may receive these details, including earlier local work.</p>'
        : '<p><strong>A cloud provider may receive these details, including earlier local work.</strong> For local generation, switch to Local only.</p>') +
    '<p>Each request can include your topic, ' +
    (continuing
      ? 'the direction and history selected above, '
      : 'excerpts from up to two recent rounds (1,400 characters each), ') +
    (s.cortex?.enabled||s.cortex?.locked ? 'the agent’s name, role, personality and instructions. Cortex lessons are excluded.</p>' :
    'the agent’s name, role, personality and instructions, up to five eligible memories and up to six active shared lessons. These can include details from other projects.</p>')
  )
}
function dreamForm(d, k) {
  const displayTitle = k === 'askDream' ? d.title || 'Untitled idea' : dreamName(d)
  const heading =
    '<strong class="break">' +
    esc(displayTitle) +
    '</strong><input type="hidden" name="revision" value="' +
    esc(d.dreamRevision) +
    '">'
  const n = d.rounds.length
  const ask = 'Ask ' + chief().name
  const options = d.rounds
    .map((_, i) => ({
      id: String(i + 1),
      name: 'Round ' + (i + 1) + (i === n - 1 ? ' · Latest' : ''),
    }))
    .reverse()
  if (k === 'askDream') {
    const all = n > 1 && d.rounds.join('').length <= 120000
    if (all) options.unshift({ id: 'all', name: 'All ' + n + ' rounds' })
    return modal(
      ask + ' about this dream',
      k,
      heading +
        sharingFields() +
        select('Share with ' + chief().name, 'round', options, options[0].id) +
        area(
          'Your question (optional)',
          'question',
          '',
          'maxlength="1500" placeholder="What’s worth testing first?"',
        ) +
        '<p>The chief’s chat model receives the title, author, selected rounds and your question. You’ll get advice here and in Chief chat. No project will start.</p>' +
        (s.settings.routing.mode === 'local'
          ? '<p><strong>Local only</strong> limits this request to a local model.</p>'
          : '<p><strong>A cloud provider may receive this request, even in Local first.</strong> This can use your quota. For local advice, switch to Local only in Settings before asking.</p>') +
        submit(ask, 'MessageSquare'),
      d.id,
    )
  }
  if (k === 'deleteDream')
    return modal(
      'Delete dream?',
      k,
      heading +
        '<p>Delete this dream and all ' +
        n +
        ' saved rounds permanently? Linked projects, Chief chat, usage and agent memory are kept.</p><input type="hidden" name="confirm" value="' +
        esc(d.id) +
        '"><div class="cluster end">' +
        btn('close', 'Cancel') +
        '<button type="submit" class="danger">Delete dream</button></div>',
      d.id,
    )
  if (k === 'continueDream') {
    const full = d.rounds.join('').length <= 120000
    const choices = [{ id: 'recent', name: 'Recent excerpts only' }]
    if (full && n) choices.unshift({ id: 'all', name: 'All ' + n + (n === 1 ? ' round' : ' rounds') + ' · Full text' })
    return modal(
      'Continue dreaming',
      k,
      heading +
        field(
          'Additional minutes',
          'minutes',
          d.minutes,
          'number',
          'required min="1" max="240" step="1"',
        ) +
        area(
          'Steer the dream (optional)',
          'direction',
          '',
          'rows="5" placeholder="What should ' + esc(ag(d.agent).name) + ' explore, challenge or refine next?"',
        ) +
        '<small>Paste up to 12,000 characters. This direction applies to every new round in this session. Leave blank to continue freely.</small>' +
        select('History to share', 'history', choices, choices[0].id) +
        (!full ? '<small>Full history exceeds 120,000 characters. Only recent excerpts can be shared.</small>' : '') +
        '<p>' + esc(ag(d.agent).name) + ' will start round ' + (n + 1) +
        ' in this journal. Full history sends all rounds, including new ones, on every request. It uses more quota and stops above 120,000 characters. Recent excerpts use up to 1,400 characters from each of the last two rounds.</p>' +
        generationNotice(true) +
        submit(['local', 'auto'].includes(s.settings.routing.mode) ? 'Continue dreaming' : 'Share and continue', 'MoonStar'),
      d.id,
    )
  }
  const existing = k === 'linkDream'
  const previous =
    d.assessment &&
    s.chat.find((m) => m.call === d.assessment && m.idea === d.id)
  return modal(
    existing ? 'Add idea to a project' : 'Create a project draft',
    'promoteDream',
    heading +
      (existing
        ? '<label>Project<select name="project" required><option value="" disabled selected>Choose a project</option>' +
          availableTargets().map((p) =>
            '<option value="' + esc(p.id) + '" data-revision="' +
            esc(p.deletionRevision) + '">' +
            esc(p.name + ' · ' + p.id + ' · ' + p.brief.slice(0, 60)) + '</option>',
          ).join('') + '</select></label>'
        : '') +
      field(
        existing ? 'Idea name' : 'Project name',
        'name',
        dreamName(d).slice(0, 80),
        'text',
        'required maxlength="80"',
      ) +
      '<p>Start with the latest round. Edit the text before saving. The name and text become project data. Later project activity can show the project name.</p>' +
      area(
        existing ? 'Idea for the team' : 'Project brief',
        'brief',
        d.rounds.at(-1),
        'required rows="7"',
      ) +
      (previous
        ? btn(
            'appendAdvice',
            'Include ' + chief().name + '’s assessment',
            'Plus',
            'link',
            d.id,
          )
        : '') +
      (existing
        ? '<p>This saves a reference on the project. The brief, assignments and work stay unchanged.</p>'
        : '<p>Creates an editable draft with deployment off. You choose when to start work.</p>') +
      submit(existing ? 'Save idea' : 'Create draft', 'Plus'),
    d.id,
  )
}
function projectIdeas(p) {
  if (!p.dreamIdeas?.length) return ''
  return card(
    'Dream ideas',
    p.dreamIdeas
      .map(
        (x, i) =>
          '<details><summary>' +
          esc(x.name) +
          '</summary><p class="prose">' +
          esc(x.brief) +
          '</p>' +
          (!p.shelved && !deletionBusy(p)
            ? btn('useIdea', 'Preview in brief', 'Plus', 'secondary', i)
            : '') +
          '</details>',
      )
      .join('') +
      '<small>These references stay separate until you edit and save the brief.</small>',
  )
}
let taskView = 'develop',
  agentView = '',
  queueView = ''
function feedback(id) {
  if (!id) return ''
  const u = s.usage.find((x) => x.id === id)
  if (!u?.task || typeof u.valid !== 'boolean') return ''
  return btn(
    'rating',
    u.rating === 1 ? 'Helpful' : u.rating === -1 ? 'Needs work' : 'Rate result',
    'MessageSquare',
    u.rating ? 'link yellow' : 'link',
    id,
  )
}
function rateDialog(id) {
  const u = s.usage.find((x) => x.id === id)
  const p = project(u.project)
  const response =
    p?.steps.find((x) => x.call === id)?.summary ||
    s.chat.find((x) => x.call === id)?.message ||
    s.dreams.find((d) => d.id === u.dream)?.rounds[u.round - 1]
  modal(
    'Rate this result',
    'feedback',
    `<div class="stack"><div class="between">${who(ag(u.agent))}<small>${stamp(u.time)}</small></div><p class="break">${esc([p?.name, u.task, u.provider, modelReceipt(u), u.outcome].filter(Boolean).join(' · '))}</p>${response ? '<p class="prose sample">' + esc(response) + '</p>' : ''}<p>Your rating guides future selections for this task. It leaves the review verdict and deployment checks unchanged.</p>${select(
      'Your rating',
      'value',
      [
        { id: '1', name: 'Helpful' },
        { id: '-1', name: 'Needs work' },
        { id: '0', name: 'Use automatic results only' },
      ],
      String(u.rating || 0),
    )}${submit('Save rating')}</div>`,
    id,
  )
}
function scorecard() {
  const task = s.guide.find((x) => x.task === taskView) || s.guide[0]
  const team = [task, ...(task.alternatives || [])]
  const g = team.find((x) => x.agentId === agentView) || task
  const selected = g.candidates.find(
    (c) => c.provider === g.provider && c.model === g.model,
  )
  const others = g.candidates.filter((c) => c !== selected)
  const rows = selected ? [selected, ...others] : others
  const summary = selected
    ? `<div class="pick"><div class="row"><span class="avatar yellow">${I('BrainCircuit')}</span><div class="grow"><small>Next choice for ${esc(g.agent)}</small><h2 class="break">${esc(selected.provider)} · ${esc(selected.resolved || selected.model || 'Provider default')}</h2></div></div><p class="small break">${esc(g.reason)}</p></div>`
    : '<div class="notice">' + esc(g.reason) + '</div>'
  const selector = `<div class="pickers"><select aria-label="Task type" id="taskView">${s.guide.map((x) => `<option value="${x.task}" ${x === task ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select><select aria-label="Agent" id="agentView" ${team.length === 1 ? 'disabled' : ''}>${team.map((a) => `<option value="${esc(a.agentId)}" ${a === g ? 'selected' : ''}>${esc(a.agent)}</option>`).join('')}</select></div>`
  const table = rows.length
    ? `<div class="scroll model-list"><table class="models"><thead><tr><th>Model</th><th>Calls</th><th>Team passes</th><th>Agent passes</th><th>Avg. time</th><th>Benchmark</th><th>Weekly left</th><th>5h left</th><th>Route</th></tr></thead><tbody>${rows
        .map((c) => {
          const route =
            c === selected
              ? 'Selected'
              : c.state === 'Available'
                ? 'Alternate'
                : c.state
          return `<tr><td><strong>${esc(c.provider)}</strong><small class="break">${esc(c.resolved || c.model || 'Provider default')}</small></td><td>${c.samples}</td><td>${c.judged ? c.passed + ' of ' + c.judged : '—'}</td><td>${c.agentJudged ? c.agentPassed + ' of ' + c.agentJudged : '—'}</td><td>${c.duration == null ? '—' : (c.duration / 1000).toFixed(1) + 's'}</td><td>${c.benchmark == null ? '—' : Math.round(c.benchmark * 100) + '%'}</td><td>${c.provider === 'Ollama' ? 'Local' : c.left == null ? '—' : balance(c.weekly)}</td><td>${c.provider === 'Ollama' ? 'Local' : c.left == null ? '—' : balance(c.fiveHour, c.weeklyOnly)}</td><td>${pill(route)}</td></tr>`
        })
        .join('')}</tbody></table></div>`
    : ''
  const rated = rows.some((c) => c.samples)
  return card(
    'Model selection',
    `<div class="stack"><div class="pad stack">${summary}<p class="small">Preview for a small task. Atlas shares benchmark scores across the team and gives twice the weight to reviewed results from ${esc(g.agent)} for this task.</p></div>${table}<div class="pad stack"><p class="small">${rated ? 'Team passes include the selected agent. Only reviewed, validated or rated calls count toward passes.' : 'No project results yet. Atlas starts with your routing policy, available quota and benchmark scores.'}</p><details><summary>How ${esc(chief().name)} chooses · ${esc(s.settings.routing.priority)}</summary><p class="small">Atlas starts with providers that meet your quota and context requirements. Results for each model and task come from its last 40 calls, with more weight on recent work. Your rating takes precedence over an automatic assessment. A listed model can join the automatic choices after passing both checks for this task or earning a positive project result.</p><p class="small spaced">Fixed models bypass automatic selection. The current weights for quality, quota and speed are ${{ balanced: '60%, 35% and 5%', quality: '77%, 19% and 4%', economy: '44%, 52% and 4%' }[s.settings.routing.priority]}. Agent preferences and a small bonus for less-tested options also count. Local-first rules and handoff recovery can override the ranking.</p></details><div class="between cluster">${btn('settings', 'Routing priorities', 'SlidersHorizontal')}${btn('tab', 'Rate past results', 'ArrowRight', 'link', 'Usage')}</div></div></div>`,
    selector,
    'model-sheet',
  )
}
document.addEventListener('change', (e) => {
  const { id, value } = e.target
  if (id === 'taskView') taskView = value
  else if (id === 'agentView') agentView = value
  else if (id === 'queueView') queueView = value
  else return
  render()
  document.getElementById(id)?.focus({ preventScroll: true })
})

function paceSummary(adaptive) {
  return adaptive
    ? 'With at least 85% left in every window, Atlas can test a new model daily. At 80% or more, it can bring a test forward in the last 45 minutes of a five-hour window or six hours of a weekly window. Each provider gets at most two attempts in 24 hours and nine in seven days.'
    : 'Each provider gets one attempt every seven days. Cloud tests start at least five hours apart.'
}
function benchmarkPanel() {
  const { benchmark: o, routing, enabled } = s.settings
  const plan = s.benchmarkPlan
  const cloud = routing.mode !== 'local'
  const providers = cloud ? Object.keys(enabled).filter((k) => enabled[k]) : []
  if (plan.some((t) => t.provider === 'Ollama')) providers.push('Ollama')
  const floor = Math.max(o.floor, routing.reserve + 10)
  const adaptive = o.pace === 'adaptive'
  const pace = (t) =>
    t.estimate && t.pace
      ? `<small class="pace-info ${t.reset ? 'green' : ''}">${esc(t.pace)}${t.reset ? ' · Resets ' + stamp(t.reset) : ''}</small>`
      : ''
  const done = plan.filter((t) => t.scored).length
  const pending = plan.filter((t) => !t.scored)
  const finish =
    pending.length && pending.every((t) => t.estimate)
      ? Math.max(...pending.map((t) => t.estimate))
      : 0
  const date = (time) =>
    new Date(time).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  const next = (t) =>
    t.status === 'Running'
      ? 'Running'
      : t.estimate && t.reason === 'Scheduled'
        ? stamp(t.estimate)
        : t.reason || 'When idle'
  const model = (t) =>
    modelInfo(t.provider, t.model)?.name || t.model || 'Provider default'
  const tiles = providers
    .map((provider) => {
      const group = plan.filter((t) => t.provider === provider)
      const n = group.filter((t) => t.scored).length
      const first = group.find((t) => t.status === 'Running') || group[0]
      const catalog = s.resources.catalog?.[provider]
      const unavailable =
        catalog?.status === 'Ready'
          ? 'Waiting for fresh model list'
          : catalog?.status || 'Loading models…'
      return `<div class="coverage"><div class="between"><strong>${esc(provider)}</strong><b class="green">${group.length ? n + ' / ' + group.length : '—'}</b></div>
    <div class="meter"><div style="width:${group.length ? (100 * n) / group.length : 0}%"></div></div>
    ${first ? `<div class="break">${first.estimate ? (first.status === 'Running' ? 'Testing' : 'Next') + ' · ' + esc(model(first)) : 'On hold'}</div><small>${esc(next(first))}</small>${pace(first)}` : `<small>${esc(unavailable)}</small>`}</div>`
    })
    .join('')
  const filter = `<select id="queueView" aria-label="Benchmark queue">${[['', 'View queue'], ['all', 'All models'], ['scored', 'Scored (' + done + ')'], ...providers.map((k) => [k, k])].map(([id, label]) => `<option value="${esc(id)}" ${queueView === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`
  const shown = plan.filter(
    (t) =>
      queueView === 'all' ||
      queueView === t.provider ||
      (queueView === 'scored' && t.scored),
  )
  if (queueView === 'scored')
    shown.sort((a, b) => (b.scores?.[taskView] ?? -1) - (a.scores?.[taskView] ?? -1))
  const rows = shown
    .map((t) => {
      const scores = Object.entries(t.scores || {})
      const missed = scores
        .filter(([, v]) => v < 1)
        .map(
          ([k, v]) =>
            (s.guide.find((g) => g.task === k)?.title || k) +
            ' ' +
            v * 2 +
            '/2',
        )
      const points = scores.reduce((sum, [, v]) => sum + v * 2, 0)
      return `<tr><td><strong>${esc(t.provider)}</strong><small class="break">${esc(t.model || model(t))}</small></td><td>${t.last ? stamp(t.last) : '—'}${t.status && t.status !== 'Scored' ? '<small>' + esc(t.status) + '</small>' : ''}</td><td>${Number.isFinite(t.scores?.[taskView]) ? t.scores[taskView] * 2 + ' / 2' : '—'}</td><td>${scores.length ? '<strong>' + points + ' / 18</strong>' + (t.last !== t.scored ? '<small>' + stamp(t.scored) + '</small>' : '') : 'Unscored'}</td><td>${scores.length ? esc(missed.join(', ') || 'All checks passed') : '—'}</td><td>${esc(next(t))}${pace(t)}</td></tr>`
    })
    .join('')
  const table = rows
    ? `<div class="scroll model-list"><table class="models tests"><thead><tr><th>Model</th><th>Last attempt</th><th>${esc(s.guide.find((g) => g.task === taskView)?.title)}</th><th>Total</th><th>Missed checks</th><th>Next opportunity</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : queueView
      ? '<p class="pad small">No matching results yet.</p>'
      : ''
  const paused =
    o.mode === 'off' || (o.mode === 'local' && !providers.includes('Ollama'))
  const forecast = paused
    ? 'Paused'
    : finish
      ? 'First pass around ' + date(finish)
      : pending.length
        ? 'Waiting for eligible slots'
        : plan.length
          ? 'All listed models scored'
          : 'Waiting for models'
  return (
    '<div class="spaced">' +
    card(
      'Scheduled benchmarks',
      `<div class="pad stack schedule"><div class="between cluster"><div><h2>${done} of ${plan.length} models scored</h2><small>${cloud && !paused ? (adaptive ? 'Adaptive' : 'Weekly') + ' · ' : ''}${forecast}</small></div>${filter}</div>
    <div class="coverage-grid">${tiles}</div>
    <p class="small">Atlas tests new models first while idle. ${cloud ? `Cloud tests use quota and require at least ${floor}% left in every applicable window. ` : ''}Estimates assume current balances and successful tests.</p>
    ${cloud ? `<details><summary>How the schedule works</summary><p class="small spaced">${paceSummary(adaptive)} ${adaptive ? 'At lower balances Atlas returns to weekly testing or pauses below the minimum. Only confirmed reset times count. Tests on previously tried models keep the weekly pace.' : ''}</p></details>` : ''}</div>${table}`,
      btn('settings', 'Schedule', 'SlidersHorizontal'),
      'model-sheet',
    ) +
    '</div>'
  )
}
function learning() {
  return (
    title(
      'Learning',
      'Compare model performance by task and review lessons from your projects.',
      btn('importProposal', 'Import proposal', 'Upload') +
        btn('improve', 'Improve Flight Director', 'Sparkles', 'primary'),
    ) +
    scorecard() +
    benchmarkPanel() +
    `<div class="dash spaced">${card('Shared lessons', sharedLessons(s,{btn,empty,esc}))}<div class="stack">${card('Agent outcomes', s.agents.map((a) => `<div class="between spaced">${who(a)}<small>${a.runs} calls · ${a.failures} issues</small></div>`).join(''))}${card('Self-improvement', '<p class="yellow">' + (s.settings.automatic ? 'Automatic review on · ' + (s.improvementCount || 0) + ' of 5 cycles' : 'Automatic review off') + '</p><p class="spaced">Send an idea to the chief to start work on a separate source copy. Choose whether to submit a draft PR after both reviews. Scheduled improvements stay local.</p>' + btn('settings', 'Configure', 'Settings', 'link spaced'))}</div></div>`
  )
}
function modelScoutPanel(){return modelPanel({s,ago,stamp,esc,card,chief,btn})}
function compareModels(id){
  const o=s.modelOffers?.find(x=>x.id===id)
  if(!o)throw Error('This comparison is no longer available. Check Scouts for new results.')
  modal('Review model change','modelDecision','<p class="break">'+esc(o.provider)+' · '+esc(o.from)+' → '+esc(o.to)+'</p>'+
    '<small>Practice tests · '+stamp(o.baseline)+' and '+stamp(o.tested)+'. Each role gets two questions. Equal scores are a tie. Real projects can differ.</small>'+
    o.rows.map(r=>'<div class="notice stack tight break"><strong>'+esc(r.name)+' · '+esc(r.role)+'</strong><span>'+r.old*2+'/2 → '+r.score*2+'/2'+(r.old===r.score?' · Tied':' · Improved')+'</span><small>'+
      (!r.agent?'Only future lesson checks change.':(r.automatic?'Automatic selection will change to this specific model. ':'Only this role changes. ')+(r.allowSwitch?'Temporary switching allowed.':'Keep this model fixed.'))+'</small></div>').join('')+
    '<p>Apply these choices to future work once the team is idle. Existing files, lessons and work history stay in place.</p>'+
    '<div class="cluster">'+btn('keepModels','Keep current choices','','secondary',id)+submit('Apply these changes')+'</div>',id)
}
function scouts() {
  const { rows } = scoutSnapshot(s)
  const github = rows[0]?.github ? rows[0] : null
  const projects = github ? rows.slice(1) : rows
  const ui = { info, esc, btn, stamp, feed }
  return title(
    'Scouts',
    'Scouts watch for problems and changes. Select a row to see details. Closing it keeps the Scout running.',
    s.projects.length ? btn('scout', 'Add project Scout', 'Plus', 'primary') : newProject(),
  ) + '<div class="stack">' + modelScoutPanel() + scoutPanel(s, github, ui) +
    (s.scouts.map((x, i) => projectPanel(x, projects[i], ui)).join('') ||
      '<p>No project Scouts yet. ' + (s.projects.length ? 'Choose Add project Scout to watch an app or service.' : 'Create a project first to watch an app or service.') + '</p>') +
    alertsPanel(s, ui) + '</div>'
}
function routingFields(o) {
  const r = o.routing
  const models = (s.resources.Ollama?.models || [])
    .filter((m) => m.safe)
    .map((m) => m.name)
  if (r.model && !models.includes(r.model)) models.push(r.model)
  return (
    '<h3>Atlas routing</h3>' +
    select(
      'Selection priority',
      'priority',
      [
        { id: 'balanced', name: 'Balanced' },
        { id: 'quality', name: 'Prioritize quality' },
        { id: 'economy', name: 'Preserve quota' },
      ],
      r.priority,
    ) +
    select(
      'Dispatch policy',
      'mode',
      [
        {
          id: 'auto',
          name: 'Local first · Cloud for complex tasks or overflow',
        },
        { id: 'local', name: 'Local only · Stop when unavailable' },
        { id: 'cloud', name: 'Cloud only · Use enabled providers' },
        { id: 'assigned', name: policies.assigned },
      ],
      r.mode,
    ) +
    '<p id="policyNote" class="small"></p>' +
    select(
      'Local model',
      'localModel',
      [
        { id: 'automatic', name: 'Automatic · Choose a model that fits' },
        ...models,
      ],
      r.model || 'automatic',
    ) +
    field(
      'Keep this much of each subscription unused (%)',
      'reserve',
      r.reserve,
      'number',
      'required min="0" max="95"',
    ) +
    check(
      'devSwitch',
      'Let Atlas switch models during development',
      r.devSwitch !== false,
    ) +
    '<small>When a model times out or reaches your reserve, another allowed model can retry the unfinished step using saved files. Unsent work may need to be redone. Locked models stay locked. Turn this off to wait for the same model at your reserve.</small>' +
    check(
      'allowUnknown',
      'Allow cloud calls when subscription usage is unknown',
      r.allowUnknown,
    ) +
    '<p class="small">Automatic routing retries quota-limited steps on an eligible provider. A fixed connection pauses if unavailable. In local-first mode, dreams stay local. Release-sensitive work, repairs and large prompts can go to enabled providers. Explicit tests use the selected connection.</p>'
  )
}
function resourcePanel(){
  return providerUsage(s,{policies,btn,I,esc,card,chief,pill,stamp,ago})
}
function benchmarkUsage() {
  const recent = s.benchmarks.filter(
    (b) => Date.now() - b.time < 604800000 && b.provider !== 'Ollama',
  )
  const pct = (v) => (v == null ? '—' : +v.toFixed(2) + '%')
  const attempts = recent
    .map((b) => {
      const id = b.model || b.resolvedModel
      const name = modelInfo(b.provider, id)?.name || id || 'Provider default'
      const change = (label, before, after) =>
        `<small>${label} · ${pct(before)} → ${pct(after)}</small>`
      const windows = b.windowsBefore
        ? change('Weekly', b.windowsBefore.weekly, b.windowsAfter?.weekly) +
          (b.windowsBefore.fiveHour == null
            ? ''
            : change('5h', b.windowsBefore.fiveHour, b.windowsAfter?.fiveHour))
        : change('Lowest', b.before, b.after)
      return `<div class="between cluster"><span class="break">${esc(b.provider)} · ${esc(name)} · ${esc(b.status)}${b.pace ? ' · ' + esc(b.pace) : ''}</span><div class="cluster">${windows}</div></div>`
    })
    .join('')
  return card(
    'Benchmark usage',
    '<div class="stack"><p>' +
      recent.length +
      ' cloud ' +
      (recent.length === 1 ? 'attempt' : 'attempts') +
      ' in the last seven days.</p>' +
      attempts +
      (recent.length
        ? '<p class="small">Remaining quota before and after each test. Older entries show only the lowest balance. Account readings can lag, round off small changes or include other activity.</p>'
        : '') +
      '</div>',
    btn('tab', 'View results', 'ArrowRight', 'link', 'Learning'),
  )
}
function preferences(key) {
  const o = s.settings
  const settings = btn('settings', 'Edit preferences', 'SlidersHorizontal')
  if (key === 'Providers')
    return providerSetup(s,{title,settings,card,btn,esc,stamp,pill,feed,resourcePanel})
  if (key === 'Settings')
    return (
      title('Settings', 'Personalize this local workspace.', settings) +
      `<div class="stack">${card('Workspace', '<p class="break">' + esc(o.name) + ' · ' + esc(s.folder) + '</p><p class="spaced">Up to ' + o.repairs + ' automatic repairs per cycle. Up to ' + o.parallelism + ' jobs can run at once. Atlas checks your remaining quota before dispatch.</p>')}${updatesPanel(s, { card, btn, esc, I, stamp })}${card('Migration', '<div class="stack"><p>Export the application, projects, memories, history, releases and custom hooks together. Extract on a machine with Node.js 22.16+ and reconnect provider accounts. Keep the archive private. It includes source, prompts and any secrets in hook files.</p>' + btn('backup', 'Download portable ZIP', 'Download', 'primary') + '</div>')}</div>`
    )
  return (
    title(
      'Usage',
      'Weekly and five-hour allowances, reset times and routing history.',
      settings,
    ) +
    `<div class="stack">${resourcePanel()}${benchmarkUsage()}${card(
      'Call history',
      s.usage.length
        ? `<table><thead><tr><th>Time</th><th>Agent</th><th>Provider</th><th>Task</th><th>Routing decision</th><th>Tokens</th><th>Duration</th></tr></thead><tbody>${s.usage
            .slice()
            .reverse()
            .map(
              (u) =>
                `<tr><td>${stamp(u.time)}</td><td>${esc(ag(u.agent).name)}</td><td>${esc(u.provider)}<br><small class="break">${esc(modelReceipt(u))}</small></td><td>${esc(u.task || u.kind)}</td><td class="break">${esc(u.reason || '—')}${u.outcome ? '<br><span class="yellow">' + esc(u.outcome) + '</span>' : ''}<br>${feedback(u.id)}</td><td>${u.tokens || '—'}${u.cached ? '<br><small>' + u.cached + ' cached</small>' : ''}</td><td>${u.durationMs == null ? '—' : (u.durationMs / 1000).toFixed(1) + 's'}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : empty(
            'Wallet',
            'No usage yet',
            'Calls will appear here once work begins.',
          ),
      '',
      'scroll',
    )}</div>`
  )
}
function settingsForm() {
  const o = s.settings
  modal(
    'Workspace preferences',
    'settings',
    field('Display name', 'name', o.name) +
      routingFields(o) +
      field(
        'Maximum concurrent jobs',
        'parallelism',
        o.parallelism ?? 3,
        'number',
        'min="1" max="6" step="1" required',
      ) +
      '<p class="small">One task per agent and project. Atlas spreads calls across subscriptions. A second call on one provider requires at least 70% left in each verified window and 10 points above your reserve. Lowering this limit lets running work finish.</p>' +
      `<h3>Scheduled benchmarks${info('Scheduled benchmarks')}</h3>` +
      select(
        'Test models when idle',
        'benchMode',
        [
          { id: 'all', name: 'Eligible models · Follow dispatch policy' },
          { id: 'local', name: 'Local only' },
          { id: 'off', name: 'Paused' },
        ],
        o.benchmark.mode,
      ) +
      select(
        'Cloud benchmark pace',
        'benchPace',
        [
          { id: 'adaptive', name: 'Adaptive · Use spare quota before resets' },
          { id: 'weekly', name: 'Weekly · One attempt per provider' },
        ],
        o.benchmark.pace || 'weekly',
      ) +
      `<div class="split">${select(
        'Minimum time between retests',
        'benchDays',
        [7, 14, 28].map((id) => ({ id, name: id + ' days' })),
        o.benchmark.days,
      )}${field('Minimum quota left (%)', 'benchFloor', o.benchmark.floor, 'number', 'min="70" max="100" required')}</div>` +
      '<p class="small">Adaptive testing starts daily at 85% remaining and can run earlier before resets at 80%. Each provider has a limit of two attempts per 24 hours and nine per seven days. Weekly mode allows one per provider per seven days. Both modes require fresh readings and at least 10 points above your reserve.</p>' +
      field(
        'Automatic repairs per cycle',
        'repairs',
        o.repairs,
        'number',
        'min="0" max="8" required',
      ) +
      check(
        'automatic',
        'Run a source improvement project every 5 passing cycles',
        o.automatic,
      ) +
      '<p class="small">Optional. Uses model quota and shares a copy of the app source. Changes always need manual review and installation.</p><h3>Enabled providers</h3>' +
      Object.keys(o.enabled)
        .map((k) => check('on' + k, k, o.enabled[k]))
        .join('') +
      '<details><summary>Additional cloud models</summary><p class="small">Enter one CLI model name per line. These models can receive tasks from any agent when the provider is enabled.</p><div class="stack spaced">' +
      Object.keys(o.enabled)
        .map((k) =>
          area(
            k,
            'options' + k,
            (o.routing.models[k] || []).map((x) => x.name).join('\n'),
          ),
        )
        .join('') +
      '</div></details>' +
      '<p>Only enable providers you trust with your project files.</p>' +
      submit('Save preferences'),
  )
  policyFields()
}
const paths = createPaths({
  esc,
  avatar,
  role: roleList,
  stamp,
  btn,
  render,
  refresh: poll,
})
let tour,
  offeredTour = false
function tourWorkspace() {
  if (tour || $('dialog[open]')) return
  offeredTour = true
  const origin = tab
  const offset = window.scrollY
  const remember = s.welcomeTour === true
  const originalFilter = filter
  tour = startTour({
    begin:()=>onboard('start',s,{post,go,render}),
    chief: chief(),
    lead: s.agents.find((a) => rolesFor(a).includes('Lead')),
    avatar,
    icon: I,
    visit(page) {
      tab = page || origin
      filter = false
      render()
      if (!page) window.scrollTo(0, offset)
    },
    finish() {
      tour = undefined
      tab = origin
      filter = originalFilter
      render()
      window.scrollTo(0, offset)
      const target =
        origin === 'About' ? $('[data-go="tour"]') : $('header [data-help]')
      target?.focus({ preventScroll: true })
      if (remember)
        post('dismissTour').catch(() =>
          toast(
            'Could not save your tour preference. It may appear again when you reopen FD.',
          ),
        )
    },
  })
}
function render() {
  const focusDirectory=keepDirectoryFocus()
  const setupFocus=document.activeElement.dataset.setupFocus
  const homeFocus=document.activeElement.closest('.ph button[data-go]')
  const focusedSummary = document.activeElement.closest('#page details[data-fold] > summary')
  const focusKey = focusedSummary?.parentElement.dataset.fold
  const openFolds = new Set([...document.querySelectorAll('#page details[data-fold][open]')].map(el=>el.dataset.fold))
  const helpFocus = document.activeElement.closest(
    'header [data-help], #page [data-help]',
  )
  const helpIndex =
    helpFocus &&
    [...document.querySelectorAll('[data-help]')].indexOf(helpFocus)
  const focused = $('.composer textarea') === document.activeElement
  const caret = focused ? document.activeElement.selectionStart : 0
  shell()
  const views = {
    Overview: overview,
    About: () => about(s, { esc, I, btn, avatar, tabs }),
    'Flight Paths': () => paths.view(s),
    'Chief chat': chat,
    Projects: projects,
    Agents: () =>
      title(
        'Agents',
        'Select a recommendation to see why. Model choices in the dropdowns save automatically.',
        btn('agent', 'Add agent', 'Plus', 'primary'),
      ) +
      teamPanel(s,btn)+card(
        'Agent roster',
        roster(true),
        btn(
          'settings',
          policies[s.settings.routing.mode],
          'SlidersHorizontal',
          'link',
        ),
        'scroll',
      ) +
      `<p class="small spaced">Model route<span class="fd-narrow">${info('Model route')}</span> shows current work or a forecast for the next task. Changes apply across projects at the next dispatch. Select an agent’s name to edit their profile or attach a local or hosted model.</p>`,
    Scouts: scouts,
    Maintainer: () =>
      maintainer.view(s, {
        esc,
        card,
        btn,
        title,
        stamp,
        render,
        go,
        sync,
        toast,
      }),
    'Dream Lab': dreams,
    Memory: () => memoryView(s,{title,btn,card,empty,stamp,esc}),
    Learning: learning,
    'Self-Improvement':()=>improveView(s,{title,btn,card,stamp,esc}),
    Activity: () =>
      title('Activity', 'Latest workspace events and job results.') +
      card('Event log', feed(s.activity), '', ''),
  }
  $('#page').innerHTML =
    (Object.entries(s.quotas).some(
      ([k, q]) => s.settings.enabled[k] && q.state === 'Reserved',
    )
      ? '<div class="notice" style="margin-bottom:16px">' +
        esc(chief().name) +
        ' has paused calls to ' +
        Object.entries(s.quotas)
          .filter(([k, q]) => s.settings.enabled[k] && q.state === 'Reserved')
          .map(([k]) => k)
          .join(', ') +
        ' to protect your reserve. ' +
        btn('tab', 'Review usage', 'ArrowRight', 'link', 'Usage') +
        '</div>'
      : '') + (views[tab]?.() ?? preferences(tab))
  focusDirectory()
  if (openFolds.size) {
    for (const el of document.querySelectorAll('#page details[data-fold]'))
      if (openFolds.has(el.dataset.fold)) el.open = true
  }
  if(setupFocus)document.querySelector('[data-setup-focus="'+CSS.escape(setupFocus)+'"]')?.focus({preventScroll:true})
  if(homeFocus&&homeFocus.dataset.go!=='shelf')document.querySelector('.ph button[data-go="'+homeFocus.dataset.go+'"]')?.focus({preventScroll:true})
  if (focusKey) {
    const row = [...document.querySelectorAll('#page details[data-fold]')].find(el => el.dataset.fold === focusKey)
    row?.querySelector(':scope > summary')?.focus({ preventScroll:true })
  }
  if (helpFocus) {
    const next = document.querySelectorAll('[data-help]')[helpIndex]
    if (next?.dataset.help === helpFocus.dataset.help)
      next.focus({ preventScroll: true })
  }
  terrain()
  if (tab === 'Flight Paths') paths.mount()
  const input = $('.composer textarea')
  if (input) {
    resizeInput(input)
    if (focused) {
      input.focus({ preventScroll: true })
      input.setSelectionRange(caret, caret)
    }
  }
  if (tab === 'Chief chat' && !focused)
    window.scrollTo(0, document.body.scrollHeight)
  tour?.position()
}
function resizeInput(t) {
  requestNotice(t)
  t.style.height = '35px'
  t.style.height = Math.min(t.scrollHeight, 165) + 'px'
}
window.addEventListener('resize', () => {
  terrain()
  if (tab === 'Flight Paths') paths.mount()
  const el = $('.composer textarea')
  if (el)
    el.placeholder =
      'Message ' +
      chief().name +
      (innerWidth < 680 ? '…' : ' or tell me what you want to build…')
})
document.querySelector('dialog').addEventListener('close', () => {
  if (!$('dialog').open) $('dialog [data-form=lessonFile]')?.reset()
  const secret = $('dialog [name=apiKey]')
  if (secret) secret.value = ''
  if (!$('dialog').open) $('dialog [data-scout-token]')?.remove()
})
function modal(name, form, body, value = '') {
  const d = $('dialog')
  d.innerHTML = `<div class="bar"><h2>${esc(name)}${info({ sendImprovement: 'improve', scout: 'Scouts', dream: 'Dream Lab', updatePrefs: 'Software updates' }[form])}</h2>${icon('close', 'X', 'Close')}</div><form class="pad stack" data-form="${form}" data-val="${esc(value)}">${body}<div class="red break" id="error"></div></form>`
  if(['create','update','promoteDream'].includes(form))requestNotice(d.querySelector('[name=brief]'))
  d.showModal()
  d.scrollTop = 0
}
function toast(msg) {
  if ($('dialog').open) {
    $('#error').textContent = msg
    return
  }
  $('#toast').textContent = msg
  $('#toast').classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 4200)
}
// Each window has an independent edit hold. No draft content goes to the launcher.
const windowId = crypto.getRandomValues(new Uint32Array(4)).join('-')
let inputUntil = 0,
  loadedVersion
function editing() {
  return !!(
    chatDraft || hasDraft() ||
    $('dialog[open]') ||
    $('[data-sending="1"]') ||
    performance.now() < inputUntil
  )
}
function interact(e) {
  if (
    !s?.desktop?.idleRestart ||
    e.target.closest?.('[data-go="delayUpdate"], [data-go="disableUpdates"]')
  )
    return
  const report = performance.now() >= inputUntil && s.desktop.restartAt
  inputUntil = performance.now() + 3500
  if (report) poll()
}
for (const event of ['pointerdown', 'keydown', 'input', 'wheel'])
  document.addEventListener(event, interact, { capture: true, passive: true })

function restartNotice() {
  const d = s?.desktop
  const banner = $('#restartNotice')
  if (!d?.restartAt || !d.pending || editing()) {
    banner?.remove()
    return
  }
  const remaining = Math.max(0, Math.ceil((d.restartAt - Date.now()) / 1000))
  if (!banner) {
    const box = document.createElement('div')
    box.id = 'restartNotice'
    box.className = 'notice cluster'
    box.innerHTML =
      '<strong role="status">Updating to ' +
      esc(d.pending.version) +
      '</strong><span></span>' +
      btn('delayUpdate', 'Postpone 24 hours', 'Clock3') +
      btn('disableUpdates', 'Turn off automatic updates', '', 'secondary')
    document.body.append(box)
  }
  $('#restartNotice span').textContent = remaining
    ? 'FD will restart in ' + remaining + 's if still idle.'
    : 'Checking for new work before restarting…'
}
setInterval(restartNotice, 500)
let seq = 0
async function sync() {
  const n = ++seq
  const res = await fetch(
    '/state?rev=' +
      encodeURIComponent(s?.rev || '') +
      (tab === 'Flight Paths' ? paths.query() : ''),
    {
      headers: {
        'x-fd': 'local',
        'x-fd-client': windowId,
        'x-fd-editing': editing() ? '1' : '0',
      },
    },
  )
  if (!res.ok) throw Error('Coordinator unavailable')
  const data = await res.json()
  if (n !== seq) return
  // A backgrounded window may have slept through its edit hold. Refresh
  // the JS bundle only when there is no unsent draft or dialog to discard.
  if (data?.version) loadedVersion ??= data.version
  if (loadedVersion && (data || s)?.version !== loadedVersion && !editing()) {
    location.reload()
    return
  }
  if (data) {
    const changed =
      JSON.stringify(s?.resources?.catalog) !==
      JSON.stringify(data.resources.catalog)
    notifyScout(data, s, toast)
    if (data.github?.account.id !== s?.github?.account.id) maintainer.clear()
    s = data
    if (changed) updateModelPicker(true)
    render()
    // Only offer on entry to an idle Overview, never over work in progress.
    if (!offeredTour) {
      offeredTour = true
      if (
        s.welcomeTour === true &&
        tab === 'Overview' &&
        !editing() &&
        !s.active.length &&
        !s.queue.length &&
        !s.desktop?.pending
      )
        tourWorkspace()
    }
  }
  document.body.classList.remove('fp-offline')
  if ($('#online')) $('#online').textContent = 'System online'
}
async function post(action, data = {}) {
  const response = await fetch('/action', {
    method: 'POST',
    keepalive: action === 'dismissTour',
    headers: { 'x-fd': s.nonce, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, action }),
  })
  const r = await response.json()
  if (r.error) throw Error(r.error)
  if (action === 'refreshModels') {
    s.resources.catalog = r.result
    updateModelPicker(true)
    return
  }
  if (action === 'probe') {
    if (!response.ok || !r.result) throw Error('Test request was not confirmed.')
    // An accepted test still counts if the next status refresh is offline.
    const before = s
    await sync().catch(() => {}) // The regular poll will try again.
    return { id: r.result, before }
  }
  if (!['dismissTour','setupTools','setupUsage'].includes(action)) $('dialog').close()
  await sync()
  return r.result
}
async function download(url, name) {
  const r = await fetch(url, { headers: { 'x-fd': s.nonce } })
  if (!r.ok) throw Error((await r.json()).error)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await r.blob())
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function go(k, id = '') {
  location.hash = encodeURIComponent(k) + (id ? '/' + id : '')
  route()
}
function route() {
  tour?.close()
  const parts = location.hash.slice(1).split('/')
  const k = decodeURIComponent(parts[0])
  tab = Object.hasOwn(tabs, k) ? k : 'Overview'
  pid = parts[1] || ''
  paths.connect(tab)
  if (s) render()
  if (tab !== 'Chief chat') scrollTo(0, 0)
}
window.onhashchange = route
window.addEventListener('pagehide', paths.close)
window.addEventListener('pageshow', () => paths.connect(tab))
document.addEventListener('input', (e) => {
  if(e.target.matches('select[name=deliveryChoice]'))requestNotice(e.target.form.elements.brief)
  if(e.target.matches('textarea[name=brief]')&&e.target.form?.dataset.form!=='improve')requestNotice(e.target)
  if (e.target.id==='file-search')
    for(const row of document.querySelectorAll('[data-source]'))
      row.hidden=!row.firstElementChild.textContent.toLowerCase().includes(e.target.value.toLowerCase())
  if (e.target.matches('.composer textarea')) {
    chatDraft = e.target.value
    resizeInput(e.target)
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('[tabindex="0"]')) e.target.click()
  if (
    e.key === 'Enter' &&
    e.target.matches('.composer textarea') &&
    !e.shiftKey &&
    !e.isComposing
  ) {
    e.preventDefault()
    e.target.form.requestSubmit()
  }
})
document.addEventListener('submit', async (e) => {
  e.preventDefault()
  const form = e.target
  if (form.dataset.sending) return
  form.dataset.sending = '1'
  const b = Object.fromEntries(new FormData(form)),
    action = form.dataset.form,
    val = form.dataset.val
  try {
    if(action==='macInstaller'){
      const button=form.querySelector('button[type=submit]')
      button.disabled=true
      button.textContent='Building and checking…'
      try {
        const response=await fetch('/action',{method:'POST',headers:{'x-fd':s.nonce,'Content-Type':'application/json'},
          body:JSON.stringify({action,project:b.project,confirm:b.delivery,revision:val})})
        const {result:file,error}=await response.json()
        if(error)throw Error(error)
        if(!form.isConnected||!$('dialog').open){toast('Installer saved in Downloads.');return}
        $('dialog').close()
        modal('Installer ready','',`<p>In Downloads, open <b class="break">${esc(file)}</b>.</p>
        <p>Keep the earlier installer and back up your records. Quit the app and drag the new copy to Applications. Replace only the same project and signing choice. Eject the disk and try it.</p>
        <p>If an update won’t start, reopen it to try recovery. To go back later, use Recovery → Return to earlier version. This keeps current records. Older versions might read them differently.</p>
        <small>Try it with sample data first. FD checked the installer. You still need to try the app.</small>
        ${btn('close','Done','','primary')}`)
      } finally {button.disabled=false;button.textContent='Make installer'}
      return
    }
    if(action==='modelDecision'){
      await post(action,{offer:val,choice:'apply'})
      toast('Model choices saved for future work.')
      return
    }
    if(action==='lessonFile')return await lessonFile(s,form,post,toast)
    if(action==='cortex'){
      if(b.op==='toggle')b.enabled=b.enabled==='true'
      await post('cortex',b)
      return
    }
    if (action === 'sendImprovement' || action === 'receiveProposal') {
      let result
      if (action === 'sendImprovement') result = await sendImprovement(s, b)
      else {
        const file = form.elements.packet.files[0]
        if (!file || file.size > 1500000)
          throw Error('Choose an FD proposal under 1.5 MB.')
        result = await reviewRequest(s, 'importProposal', {
          packet: JSON.parse(await file.text()),
        })
      }
      $('dialog').close()
      await sync()
      filter = false
      go('Projects', result.key)
      return
    }
    if (
      ['askDream', 'deleteDream', 'promoteDream', 'continueDream'].includes(
        action,
      )
    ) {
      if (action === 'promoteDream' && b.project)
        b.targetRevision = form.elements.project.selectedOptions[0].dataset.revision
      const result = await post(action, { ...b, dream: val })
      if (action === 'askDream') go('Chief chat')
      if (action === 'promoteDream') {
        filter = false
        go('Projects', result)
      }
      if (action === 'deleteDream') {
        openDreams.delete(val)
        expandedRounds.delete(val)
        toast('Dream deleted.')
      }
      if (action === 'continueDream') expandedRounds.delete(val)
      return
    }
    if (action === 'deleteProject') {
      const target = project(val)
      if (
        !target ||
        b.confirm !== target.name ||
        b.revision !== target.deletionRevision
      )
        throw Error(
          'The project changed. Reopen the confirmation and review it again.',
        )
      await post(action, {
        project: val,
        confirm: b.confirm,
        revision: b.revision,
      })
      filter = !!target.shelved
      go('Projects')
      toast('Project deleted from Flight Director.')
      return
    }
    if (action === 'updatePrefs') {
      await updateCommand(s, 'preferences', {
        automatic: !!b.automatic,
        idleRestart: !!b.idleRestart,
        github: !!b.github,
        url: b.url.trim(),
      })
      $('dialog').close()
      await sync()
      return
    }
    if (action === 'settings') {
      b.devSwitch = !!b.devSwitch
      if (b.localModel === 'automatic') b.localModel = ''
      b.enabled = {}
      for (const k in s.settings.enabled) {
        b.enabled[k] = !!b['on' + k]
      }
    }
    if(action==='create'){b.resume=val;b.team={Security:new FormData(form).getAll('analyst')}}
    if (action === 'update') {
      b.project = val
      b.team = Object.fromEntries(roles.slice(1).map((k) => [k, b[k]]))
      b.team.Security=new FormData(form).getAll('analyst')
    }
    if (action === 'feedback') {
      b.call = val
      b.value = Number(b.value)
    }
    if (action === 'agent') {
      b.agent = val
      b.additionalRoles = new FormData(form).getAll('additionalRoles')
      if (b.connection !== 'workspace') {
        const previous = val ? ag(val) : null
        b.provider = previous?.provider || 'Codex'
        b.model = previous?.model || ''
        b.allowSwitch = previous?.allowSwitch !== false
      } else {
        b.roleModels = readRoleModels(form)
        b.effort = form.querySelector('#defaultEffort select')?.value || 'auto'
        b.allowSwitch = !!b.allowSwitch
        if (b.cloudModel === 'auto') b.model = ''
        else if (b.cloudModel === 'custom') b.model = b.customModel.trim()
        else [b.provider, b.model] = b.cloudModel.split('|')
      }
    }
    if (action==='create' && b.deliveryChoice) {
      b.brief+=deliveryNote(b.deliveryChoice)
      delete b.deliveryChoice
    }
    if (action === 'chat' && !b.message.trim()) return
    if(['chat','create','update','promoteDream'].includes(action)&&(b.message??b.brief)?.length>1000000)
      throw Error('Over 1,000,000 characters. Your text is still here.')
    const r = await post(action, b)
    if(action==='staffing')toast('Team setup saved')
    if (action === 'chat') {
      chatDraft = ''
      go('Chief chat')
    }
    if (action === 'create' || action === 'improve' || action === 'update')
      go('Projects', r || val)
    if (action === 'scout') scoutGuide({ modal, esc, I }, r)
    if (['settings', 'agent'].includes(action)) toast('Changes saved')
  } catch (err) {
    toast(err.message)
  } finally {
    delete form.dataset.sending
  }
})
function pickFiles(multiple) {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = multiple
  input.onchange = async () => {
    try {
      if (
        [...input.files].reduce((a, f) => a + f.size, 0) >
        (multiple ? 220000 : 3000000)
      )
        throw Error('Text files exceed the size limit')
      const files = await Promise.all(
        [...input.files].map(async (f) => ({
          path: f.name,
          content: await f.text(),
        })),
      )
      if (files.some((f) => f.content.includes('\0')))
        throw Error('Text files only')
      if (multiple) {
        if (
          confirm(
            'Add these files? Matching file names will be replaced and checks reset.',
          )
        )
          await post('import', { project: pid, files })
      } else {
        chatDraft += '\n' + files[0].path + '\n' + files[0].content
        render()
      }
    } catch (e) {
      toast(e.message)
    }
  }
  input.click()
}
guardShelf()
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-maintain]'))
    return maintainer.click(e.target.closest('[data-maintain]'))
  const share = e.target.closest('[data-share]')
  if (share) return configureSharing(share, s, reviewRequest, sync, esc)
  const help = e.target.closest('[data-help]')
  if (help) return showHelp(help, { I, go })
  if (e.target.closest('[data-pick]')) return
  const t = e.target.closest('[data-go]')
  if (innerWidth <= 900 && !e.target.closest('[data-go=menu]'))
    document.body.classList.remove('collapse')
  if (!t) return
  const k = t.dataset.go,
    v = t.dataset.val,
    p = project(pid)
  try {
    switch (k) {
      case 'suggestions': memoryTab('Lessons'); go('Memory'); break
      case 'memory-tab': memoryTab(v); render(); break
      case 'memory': memoryDialog(s,v,{esc,submit,area,modal,select}); break
      case 'tour':
        tourWorkspace()
        break
      case 'advice':
        adviceDialog(ag(v), t.dataset.role)
        break
      case 'rating':
        rateDialog(v)
        break
      case 'retryReading':
        await post('chat',{retryReading:v})
        break
      case 'cancelWait':
        await post('cancelWait')
        break
      case 'modelOffer': compareModels(v); break
      case 'keepModels':
        await post('modelDecision',{offer:v,choice:'keep'})
        toast('Your choices are unchanged.')
        break
      case 'checkLists':
        t.disabled=true
        try{await post('refreshModels');await sync()}finally{t.disabled=false}
        break
      case 'refreshModels': {
        const label = t.innerHTML
        t.disabled = true
        t.textContent = 'Refreshing…'
        try {
          await post('refreshModels')
        } finally {
          t.disabled = false
          t.innerHTML = label
        }
        break
      }
      case 'refresh':
        t.disabled = true
        t.textContent = 'Refreshing…'
        await post('refresh')
        toast('Subscription check complete')
        break
      case 'menu':
        document.body.classList.toggle('collapse')
        break
      case 'tab':
        filter = false
        go(v)
        break
      case 'close':
        $('dialog').close()
        break
      case 'alerts':
        seen = Date.now()
        localStorage.fdSeen = seen
        shell()
        modal('Notifications', '', feed(s.activity.filter((x) => x.alert)))
        break
      case 'latest': return latest(p,s,{modal,btn,esc})
      case 'work': return work(p,{modal,btn,esc,post,render})
      case 'fillProfiles':return previewProfiles(s,{modal,esc,submit})
      case 'staffing':return teamDialog(s,{modal,submit,esc,btn,roleName,go:k=>{leaveSetup();go(k)}})
      case 'onboard':return onboard(v,s,{post,go,render})
      case 'guide':
      case 'people':
      case 'reviewAccess':
      case 'website':
      case 'publish':
        openGuide(s,k==='guide'?null:p,{modal,btn,I,esc},k)
        break
      case 'github':
      case 'pullRequest':
      case 'playGame':
      case 'checkoutRepo':
      case 'githubDelivery':
        openGithub(
          { state: s, esc, I, go, sync, toast, rolesFor },
          k === 'github' ? null : project(v || pid), ['checkoutRepo','playGame'].includes(k)?k:k==='githubDelivery',
        )
        break
      case 'pullLatest':
        openTakeover({ state: s, esc, I, go, sync, toast, rolesFor }, '', {
          ...p.github,
          previous: p.id,
        })
        break
      case 'takeover':
        openTakeover({ state: s, esc, I, go, sync, toast, rolesFor }, v)
        break
      case 'resumeIdea':{
        const m=s.chat.find(x=>x.call===v&&x.draft)
        if(!m)throw Error('Check Projects for this draft.')
        return projectForm(null,null,m)
      }
      case 'new':
        projectForm()
        break
      case 'project':
        $('dialog').close()
        go('Projects', v)
        break
      case 'filter':
        filter = v === '1'
        render()
        break
      case 'confirmDeleteProject':
        confirmDeleteProject(project(v))
        break
      case 'edit':
        projectForm(p)
        break
      case 'revise': {
        const m = s.chat[+v]
        projectForm(project(m.project), m.revision)
        break
      }
      case 'agent':
        agentForm(ag(v))
        break
      case 'settings':
        settingsForm()
        break
      case 'import':
      case 'attach':
        pickFiles(k === 'import')
        break
      case 'macTest':
        modal('Make a Mac installer','macInstaller',
          `<p>Save <b>${esc(p.name)}</b> build ${esc(String(p.cycle))} in Downloads. You need Apple’s Command Line Tools and a trusted app that fits in one offline web page.</p>
          <label>Who will use it?<select name="delivery"><option value="local-test">Just me on this Mac</option><option value="send-to-apple">Other people with the same kind of Mac</option></select></label>
          <p>For other people, you’ll need a Developer ID and Apple sign-in. Your Mac will ask before signing and sending the whole installer to Apple for checks. Nothing is published.</p>
          <small>Only the project’s index.html goes into the Mac app. Apple’s web viewer needs network permission. Test and signed copies keep separate records. Updates are installed by hand.</small>
          <input type="hidden" name="project" value="${esc(p.id)}">${submit('Make installer')}`,v)
        break
      case 'approve':
        if (confirm('Approve this exact reviewed version for release?'))
          await post(k, { project: pid, hash: v })
        break
      case 'repairCycle':
        if (
          confirm(
            'Start a new cycle and let the developer edit project files to fix the findings? Deployment stays off.',
          )
        )
          await post('start', { project: pid, resume: false })
        break
      case 'verifyProject':
        if (
          confirm(
            'Start a new verification cycle with the assigned team? This uses model quota. Files stay locked and deployment stays off.',
          )
        )
          await post(k, { project: pid })
        break
      case 'shelf': {
        const target=project(v||pid)
        if(!target||t.hasAttribute('aria-disabled'))break
        const restore=!!target.shelved
        const pause=!restore&&(deletionBusy(target)||target.delivery?.state==='waiting')
        if(pause&&!confirm('Shelve '+target.name+'? This pauses work and cancels pending automatic GitHub sending. Your files and history stay here.'))break
        t.setAttribute('aria-disabled','true')
        try{
          await post(k,{project:target.id,wasShelved:restore,pause})
          if(pid===target.id)filter=!restore
          toast(restore?'Restored to Active.':'Moved to Shelved. Your files and history are saved.')
        }finally{t.removeAttribute('aria-disabled')}
        break
      }
      case 'start':
      case 'pause':
        if (k==='start' && p.next && p.delivery?.state==='waiting' &&
          !confirm('Resume work here and cancel automatic sending to GitHub? You can still send the draft yourself after review.')) break
        await post(k, {
          project: pid,
          resume: !!p.next && p.status !== 'Approval',
        })
        break
      case 'forget':
        if (confirm('Clear this agent’s memory?')) await post(k, { agent: v })
        break
      case 'testConnection':
        if (
          confirm(
            'Send one short test to the saved model without project context? Unsaved profile edits will close. Hosted calls may be billed.',
          )
        ) {
          await post('testConnection', { agent: v })
          toast('Connection test queued · See Activity for the result')
        }
        break
      case 'pauseProvider':
      case 'resumeProvider':return await changeProvider(s,v,k==='resumeProvider',post)
      case 'probe':
        if(v!=='Ollama'){
          await probeProvider(v,post,render)
          break
        }
        await post(k, { provider: v })
        toast('Test queued · Results will appear in Activity')
        break
      case 'lesson':
        await post(k, { lesson: v })
        break
      case 'stopDream': {
        const [dream, generation] = JSON.parse(v)
        await post(k, { dream, generation: generation ?? undefined })
        break
      }
      case 'dream':
        modal(
          'Start a dream',
          'dream',
          select('Agent', 'agent', s.agents) +
            field(
              'Time limit in minutes',
              'minutes',
              5,
              'number',
              'required min="1" max="240"',
            ) +
            area('Starting point (optional)', 'topic') +
            '<p>The agent can make repeated model calls until time or quota runs out. Only completed rounds are saved.</p>' +
            generationNotice() +
            submit('Start dreaming', 'MoonStar'),
        )
        break
      case 'dreamFilter':
        dreamShelf = v === '1'
        render()
        break
      case 'openDream':
        dreamShelf = !!dreamById(v).shelved
        openDreams.add(v)
        go('Dream Lab')
        requestAnimationFrame(() =>
          document
            .getElementById('dream-' + v)
            ?.closest('article')
            ?.scrollIntoView(),
        )
        break
      case 'toggleDream': {
        const article = t.closest('article')
        if (openDreams.has(v)) openDreams.delete(v)
        else openDreams.add(v)
        const fragment = document.createElement('template')
        fragment.innerHTML = dreamEntry(dreamById(v))
        const replacement = fragment.content.firstElementChild
        article.replaceWith(replacement)
        replacement
          .querySelector('.dream-toggle')
          .focus({ preventScroll: true })
        if (!openDreams.has(v)) replacement.scrollIntoView({ block: 'nearest' })
        break
      }
      case 'shelveDream': {
        const d = dreamById(v)
        await post(k, { dream: v, revision: d.dreamRevision })
        openDreams.delete(v)
        toast(d.shelved ? 'Dream restored to Active.' : 'Moved to Shelved.')
        break
      }
      case 'appendAdvice': {
        const d = dreamById(v)
        const area = $('dialog textarea[name=brief]')
        const answer = s.chat.find(
          (m) => m.call === d?.assessment && m.idea === v,
        )
        if (!answer)
          throw Error('Open this dream again to get the latest assessment.')
        const next =
          area.value +
          '\n\n' +
          chief().name +
          '’s assessment\n' +
          answer.message
        area.value = next
        requestNotice(area)
        t.remove()
        break
      }
      case 'useIdea': {
        const item = p.dreamIdeas[Number(v)]
        const next = p.brief + '\n\n' + item.name + '\n' + item.brief
        projectForm(p, next)
        break
      }
      case 'askDream':
      case 'promote':
      case 'continueDream':
      case 'linkDream':
      case 'deleteDream':
        dreamForm(dreamById(v), k)
        break
      case 'setupShare':
        shareSetup(s, { esc, modal })
        break
      case 'improve':
        improveForm(s, { esc, field, area, check, submit, modal })
        break
      case 'keepLocal':
        await reviewRequest(s, 'keepLocal', { project: pid })
        await sync()
        break
      case 'exportProposal':
        await shareProposal(s, p)
        toast(
          'Proposal downloaded. Send the file privately to the Flight Director team.',
        )
        break
      case 'importProposal':
        modal(
          'Import proposal',
          'receiveProposal',
          '<p>Open an FD proposal from another computer as a separate project. Only proposals for this source version are accepted. Inspect the files before starting a fresh team review. Importing never executes, publishes or installs code.</p><label>FD proposal<input type="file" name="packet" accept=".json" required></label>' +
            submit('Open for review', 'Upload'),
        )
        break
      case 'testScoutAlert':
        await post('scoutAlerts', { test: true })
        break
      case 'desktopAlerts':
        await changeAlerts(s, v === 'on', post, render)
        break
      case 'scoutGuide':
        scoutGuide({ modal, esc, I })
        break
      case 'startScout':
      case 'stopScout':
      case 'refreshScout':
        t.disabled = true
        try {
          await reviewRequest(s, 'scout', {
            account: s.github?.account.id,
            enabled:
              k === 'startScout' ? true : k === 'stopScout' ? false : undefined,
          })
          await sync()
        } finally {
          t.disabled = false
        }
        break
      case 'scout':
        modal(
          'Add project Scout',
          'scout',
          field('Scout name', 'name') +
            select('Project', 'project', s.projects) +
            area('What should this Scout watch?', 'scope', '', 'required') +
            check(
              'wake',
              'Automatically start repairs, including on shelved projects',
              false,
            ) +
            '<p>Automatic repairs use your AI allowance. Only set up Scouts on computers you trust. You still approve deployment. Next, you’ll get a private key and setup instructions.</p>' +
            submit('Get setup instructions'),
        )
        break
      case 'removeScout':
        if (confirm('Remove this Scout? Its connection key will stop working. To reconnect, you’ll need to add it again.')) await post(k, { scout: v })
        break
      case 'updatePrefs':
        modal(
          'Update preferences',
          'updatePrefs',
          check('automatic', 'Enable automatic updates', s.desktop.automatic) +
            (typeof s.desktop.idleRestart === 'boolean'
              ? check(
                  'idleRestart',
                  'Restart FD when idle if automatic updates are on',
                  s.desktop.idleRestart,
                )
              : '') +
            (s.desktop.consumer?'<p>FD checks for signed updates when it opens and about every six hours. No access to the source repository is needed. Turn off automatic updates to check and install manually.</p><input type="hidden" name="url" value="">':
            (s.desktop.github
              ? check(
                  'github',
                  'Use private GitHub releases through gh',
                  s.desktop.github.enabled,
                )
              : '') +
            field(
              'HTTPS release folder override · Optional',
              'url',
              s.desktop.url,
              'url',
              'placeholder="Leave empty for GitHub or the local folder"',
            ) +
            '<p>A URL overrides GitHub. Leave it empty and turn GitHub off for local updates only. Private releases use the GitHub CLI login on this computer. Every release must match the signing key bundled with this installation.</p><p>With automatic updates off, FD only checks or installs when you ask. Automatic checks run at launch and about every six hours. An idle restart waits for one quiet minute with no active or queued work. You can postpone it during the final 15 seconds.</p>') +
            submit('Save preferences'),
        )
        break
      case 'disableUpdates':
      case 'enableUpdates':
        await updateCommand(s, 'automatic', { enabled: k === 'enableUpdates' })
        await sync()
        restartNotice()
        toast(
          k === 'enableUpdates'
            ? 'Automatic updates turned on.'
            : 'Automatic updates turned off. Manual checks are still available.',
        )
        break
      case 'checkUpdate':
      case 'delayUpdate':
      case 'scheduleUpdate':
        await updateCommand(
          s,
          k === 'checkUpdate'
            ? 'check'
            : k === 'delayUpdate'
              ? 'later'
              : 'schedule',
        )
        await sync()
        break
      case 'backup':
        await download('/backup', 'FlightDirector.zip')
        break
      case 'download':
        await download('/files?id=' + pid, p.name + '.zip')
        break
    }
  } catch (err) {
    toast(err.message)
  }
})
route()
function poll() {
  if (s && (tab === 'Overview' || tab === 'Scouts')) refreshScoutStatus(s)
  sync().catch(() => {
    if (s?.desktop?.restartAt) {
      if ($('#online')) $('#online').textContent = 'Restarting…'
      return
    }
    document.body.classList.add('fp-offline')
    if ($('#online')) $('#online').textContent = 'Disconnected'
    else $('#page').textContent = 'Waiting for local service…'
  })
}
poll()
setInterval(poll, 1800)
