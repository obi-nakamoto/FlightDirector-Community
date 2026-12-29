// The GitHub watcher polls every five minutes. Allow one minute for that
// request to finish. Project heartbeats expire at the coordinator's 3m cutoff.
export const scoutRepo = 'fd-example/FlightDirector'
export function scoutSnapshot(s, now = Date.now()) {
  const rows = []
  const names = new Map(s.projects.map((p) => [p.id, p.name]))
  function add(row, last, interval, issue, error) {
    const checked =
      Number.isSafeInteger(last) && last > 0 && last <= now ? last : 0
    const online = !!checked && !error && now - checked < interval
    const [label, tone] = error
      ? ['Retry pending', 'warn']
      : !checked
        ? ['Waiting', '']
        : !online
          ? row.github
            ? ['Overdue', 'warn']
            : ['Offline', 'bad']
          : issue
            ? ['Online · issue', 'warn']
            : [row.github ? 'Watching' : 'Healthy', 'ok']
    rows.push({ ...row, checked, online, label, tone })
  }
  const git = s.maintainer?.scout && s.reviewScout
  if (git?.enabled) {
    add(
      {
        github: true,
        name: 'GitHub Scout',
        target: scoutRepo,
        scope: 'Issues and pull requests',
      },
      git.checked,
      6 * 60000,
      false,
      git.error,
    )
  }
  for (const scout of s.scouts) {
    add(
      {
        name: scout.name,
        target: names.get(scout.project) || 'Unknown project',
        scope: scout.scope,
      },
      scout.last,
      3 * 60000,
      scout.issue,
      false,
    )
  }
  return { rows, online: rows.filter((r) => r.online).length }
}

export function scoutBadge(row) {
  return `<span class="pill ${row.tone}" data-scout-badge><i class="dot"></i><span>${row.label}</span></span>`
}

// Expiry can occur between coordinator revisions. Update only the time-sensitive
// badges and counter so typing, keyboard focus and scroll position are preserved.
export function refreshScoutStatus(s) {
  const { rows, online } = scoutSnapshot(s)
  const count = document.querySelector('[data-scout-count]')
  if (count && count.textContent !== String(online)) count.textContent = online
  document.querySelectorAll('#page [data-scout-badge]').forEach((badge, i) => {
    const row = rows[i]
    if (row && badge.textContent !== row.label) {
      badge.className = 'pill ' + row.tone
      badge.lastElementChild.textContent = row.label
    }
  })
}

export function scoutOverview(rows, { card, esc, I, btn, stamp }) {
  const content = rows
    .map((row) => {
      const time = row.checked
        ? `<time datetime="${new Date(row.checked).toISOString()}" title="${esc(new Date(row.checked).toLocaleString())}">${esc(stamp(row.checked))}</time>`
        : 'Never'
      return `<li>
      <div class="row scout-name"><span class="avatar">${I(row.github ? 'GitBranch' : 'Radar', 17)}</span><strong class="break">${esc(row.name)}</strong></div>
      <div class="scout-target break"><strong>${esc(row.target)}</strong><small>${esc(row.scope)}</small></div>
      ${scoutBadge(row)}
      <div class="scout-time"><small>Last check-in</small> ${time}</div>
    </li>`
    })
    .join('')
  return `<section class="scout-overview" aria-label="Scout status">${card(
    'Scout status',
    rows.length
      ? `<ul class="scout-list">${content}</ul>`
      : '<p class="scout-empty">Choose Manage Scouts to set up monitoring.</p>',
    btn('tab', 'Manage Scouts', 'ArrowRight', 'link', 'Scouts'),
    '',
  )}</section>`
}

const key = (s) => 'fdScoutNotifications.' + s.agents[0].id
const browserSupported = () =>
  typeof window.Notification === 'function' && window.isSecureContext
function desktopOn(s) {
  if (s.scoutAlerts?.mac) return s.scoutAlerts.enabled
  try {
    return (
      browserSupported() &&
      Notification.permission === 'granted' &&
      localStorage.getItem(key(s)) === 'on'
    )
  } catch {
    return false
  }
}
let problem = ''
export async function changeAlerts(s, enable, post, render) {
  if (s.scoutAlerts?.mac)
    return post('scoutAlerts', { enabled: enable, test: enable })
  if (
    enable &&
    (!browserSupported() ||
      (await Notification.requestPermission()) !== 'granted')
  )
    throw Error(
      'Desktop alerts are off. Allow notifications for this site in your browser. The bell still works.',
    )
  if (enable) localStorage.setItem(key(s), 'on')
  else localStorage.removeItem(key(s))
  problem = ''
  render()
  if (enable) await post('scoutAlerts', { test: true })
}
export function notifyScout(s, previous, toast) {
  if (!previous || s.nonce !== previous.nonce) return
  const item = s.activity.find(
    (e) =>
      e.alert &&
      (e.scout || e.review) &&
      !previous.activity.some((old) => e.id === old.id),
  )
  if (!item) return
  if (!document.querySelector('dialog[open]'))
    toast(item.title + ' · See Scouts')
  if (s.scoutAlerts?.mac || !desktopOn(s)) return
  try {
    if (localStorage.getItem(key(s) + '.last') === item.id) return
    localStorage.setItem(key(s) + '.last', item.id)
    const banner = new Notification('Flight Director · Scout alert', {
      body: 'Check the bell in Flight Director.',
      tag: 'fd-scout-' + item.id,
    })
    banner.onclick = () => {
      window.focus()
      location.hash = 'Scouts'
      banner.close()
    }
    banner.onerror = () => {
      problem =
        'The desktop alert failed. Check browser permissions. The bell still works.'
    }
  } catch {
    problem = 'Desktop alerts are unavailable here. The bell still works.'
  }
}

// Only the details are hidden. Keep one badge per snapshot row, in snapshot order.
export function scoutFold(key, title, caption, status, body) {
  return `<details class="card scout-fold" data-fold="${key}">
    <summary><span class="scout-copy"><strong>${title}</strong><small>${caption}</small></span>${status}</summary>
    <div class="pad stack">${body}</div></details>`
}

export function projectPanel(x, row, { esc, btn, stamp }) {
  const last = row.checked ? 'Last check-in ' + stamp(row.checked) : 'No check-in yet'
  return scoutFold('project-' + esc(x.id), esc(x.name),
    esc(row.target) + ' · ' + last + (x.issue ? ' · Problem reported' : ''),
    scoutBadge(row),
    `<p class="break"><strong>What it watches</strong> · ${esc(x.scope)}</p>
    ${x.issue ? '<p class="yellow break">' + esc(x.issue) + '</p>' : ''}
    ${x.tested ? '<small>Test received ' + stamp(x.tested) + '</small>' : ''}
    <p>${x.wake ? 'This Scout can start repairs, even on shelved projects. Repairs can use your AI allowance.' : 'This Scout sends alerts only. You decide when to start repairs.'}</p>
    <small>Offline means we haven’t heard from this Scout in three minutes. Removing it stops reports here. Stop the Scout on its computer separately.</small>
    <div>${btn('removeScout', 'Remove Scout', 'Trash2', 'secondary', x.id)}</div>`)
}

export function alertsPanel(s, { btn, esc, stamp, feed }) {
  const mac = s.scoutAlerts?.mac,
    enabled = desktopOn(s)
  const events = s.activity.filter((e) => e.alert && (e.scout || e.review)).slice(0, 4)
  const state = mac ? s.scoutAlerts.message : problem
  const desktop = enabled ? 'Desktop alerts on' : 'Desktop alerts off'
  return scoutFold('recent', 'Recent Scout alerts',
    events.length ? 'Latest · ' + esc(events[0].title) : 'No Scout alerts yet',
    events.length ? '<small>' + stamp(events[0].time) + '</small>' : '',
    events.length ? feed(events) : '<p>Open Alert settings and choose Test my alerts to try it.</p>') +
    scoutFold('alerts', 'Alert settings and setup guide', 'Bell on · ' + desktop, '',
    `<p class="break">${esc(s.settings.name)} · Keep Flight Director running. Select the bell to see problems, lost connections and recoveries. Each person sets up their own Scout to get alerts here.</p>
    <div class="cluster">${btn('testScoutAlert', 'Test my alerts', 'Bell', 'primary')}${mac || browserSupported() ? btn('desktopAlerts', enabled ? 'Turn off desktop alerts' : 'Enable desktop alerts', 'Settings', 'secondary', enabled ? 'off' : 'on') : ''}${btn('scoutGuide', 'Setup guide', 'BookOpen')}</div>
    <small>${mac ? 'macOS may ask to allow Script Editor notifications.' : browserSupported() ? 'Keep this browser open for desktop notifications.' : 'Open FD in a browser with notification support for desktop alerts.'} Desktop banners hide the details. ${esc(state)}</small>`)
}
const code = `const base = process.env.FD_SERVER || 'http://127.0.0.1:4317'
async function report(issue = '') {
  const response = await fetch(new URL('/incident', base), {
    method: 'POST', redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + process.env.FD_TOKEN
    },
    body: JSON.stringify({ issue }),
    signal: AbortSignal.timeout(10000)
  })
  if (!response.ok) throw Error('Delivery failed ' + response.status)
}
// Call report('Service unavailable') on failure.
// Call report('') when healthy, including after recovery.`
export function scoutGuide({ modal, esc, I }, token = '') {
  const server = location.origin
  modal(
    token ? 'Project Scout added' : 'Setup guide',
    '',
    (token
      ? `<div class="tk-facts stack tight"><strong>Save this private connection key (token) now</strong><p>It appears only once. Keep it on the monitored host. Never paste it into chats or GitHub.</p><code class="break" data-scout-token>${esc(token)}</code></div>`
      : '') +
      `<div class="stack tight"><h3>1. Choose who receives alerts</h3>
    <p>${token ? 'You’ve added this Scout. Use the key above for the next step.' : 'In the workspace that should receive alerts, open <strong>Scouts</strong> and choose <strong>Add project Scout</strong>. Create a project first if you have none. Name the Scout, choose the project and describe what to watch. Leave automatic repairs off for alerts only. Choose <strong>Get setup instructions</strong> to see your private connection key (token).'}</p>
    <p>For your own Scout, use your token. If you share your Scout code with another person, have them use Add project Scout in their own workspace. Never share tokens.</p></div>
    <div class="stack tight"><h3>2. Put the Scout on the monitored computer</h3>
    <p>Install Node.js 22.16 or newer there. Save the file below in a private folder outside your project. Create a plain text file named scout.env next to it. Replace the sample token and health address.</p>
    <a class="row yellow" href="/scout.mjs" download>${I('Download')}Download scout.mjs</a>
    <pre class="fd-scout-code">FD_TOKEN=your_one_time_token
FD_SERVER=${esc(server)}
FD_URL=http://127.0.0.1:3000/health
FD_INTERVAL=60</pre>
    <p class="small">Use FD_URL for a health check, FD_LOG for a local log path or FD_UPDATE_FILE for a maintenance flag. Use one or more. Restrict access to scout.env and keep it out of backups you share.</p>
    <details><summary>Monitoring a different computer</summary><p>Keep FD running on the recipient’s computer. On the monitored host, use an authorized SSH tunnel back to it. Replace user and workspace-host. Keep that tunnel running and use FD_SERVER=http://127.0.0.1:9431 in scout.env.</p>
    <pre class="fd-scout-code">ssh -N -L 127.0.0.1:9431:127.0.0.1:${esc(location.port || '4317')} user@workspace-host</pre>
    <p>Do not expose FD directly to the internet. A remote host needs a working route to the receiving computer.</p></details></div>
    <div class="stack tight"><h3>3. Test the connection</h3>
    <p>In a terminal in that folder, run this command. Look for “Test received” in the receiving workspace’s bell. Wait 30 seconds before repeating. This test cannot trigger repairs or clear an issue.</p>
    <pre class="fd-scout-code">node --env-file=scout.env scout.mjs --test</pre></div>
    <div class="stack tight"><h3>4. Start monitoring</h3>
    <pre class="fd-scout-code">node --env-file=scout.env scout.mjs</pre>
    <p>Leave it running or use your host’s service manager with restart on failure. Look for a check-in under <strong>Scouts</strong>. After the first check-in, a three-minute gap can trigger a warning. To disconnect, open the Scout’s row and choose <strong>Remove Scout</strong>. Its key stops working. Stop the Scout on the monitored computer separately.</p></div>
    <details><summary>Build your own Scout</summary>
    <p>Send a short status every minute over the same connection. An empty issue means healthy. Repeat unresolved errors until fixed. Retry failed delivery. Exclude secrets, logs and personal data. FD ignores duplicate incidents. Use a dedicated token for each recipient and project.</p>
    <pre class="fd-scout-code">${esc(code)}</pre></details>`,
  )
}

export function modelPanel({s,ago,stamp,esc,card,chief,btn}){
  const db=s.modelScout,offers=s.modelOffers||[]
  const list=Object.keys(s.settings.enabled).filter(k=>s.settings.enabled[k]).map(k=>{
    const record=db?.providers[k],h=record?.health,c=s.resources.catalog?.[k]
    const state=c?.status==='Ready'?c.models.length+' models · '+ago(c.time):c?.status==='Cached'?'Last known list':c?.status||'Checking…'
    const retiring=c?.models?.filter(x=>x.deprecated).map(x=>x.id)||[]
    const issue=h?.update&&c?.status==='Ready'
    const change=record?.rows.filter(x=>x.missing||x.since>Date.now()-7*86400000)||[]
    return '<div class="stack tight"><div class="between cluster"><strong>'+esc(k)+'</strong><small>'+esc(state)+'</small></div>'+
      '<small>'+esc([c?.attempt?'Last check '+stamp(c.attempt):'',c?.status!=='Ready'&&c?.time?'Last good list '+stamp(c.time):''].filter(Boolean).join(' · '))+'</small>'+
      (c?.freshOnly?'<small>Current list only. We can’t confirm which account is signed in, so we won’t save or compare its models or send model change alerts. You can still choose a model.</small>':'')+
      (retiring.length?'<small class="yellow break">Being phased out · '+esc(retiring.join(', '))+'</small>':'')+
      '<small class="'+(issue?'yellow':'')+'">'+esc(c?.status!=='Ready'?'Availability unverified. Check your connection and sign-in in Providers, then choose Check now. Your saved choices stay in place.':
        issue?'Update available · '+h.installed+' → '+h.latest+'. Use the original installer or package manager, then check again.':
        h?.latest?'Installed '+h.installed+' · Latest '+h.latest:'Could not verify the latest software version.')+'</small>'+
      (change.length?'<div class="break">'+change.map(x=>'<small>'+esc(x.id)+' · '+(x.retired?'No longer listed':x.missing?'Checking again':'New or changed')+'</small>').join('<br>')+'</div>':'')+'</div>'
  }).join('<hr>')
  return card('Model Scout','<div class="stack"><p>'+esc(chief().name)+' checks for model changes at startup and hourly. Open Chief chat for alerts. Practice tests wait for spare usage. You decide what to switch.</p>'+
    offers.map(o=>'<div class="notice stack break"><strong>'+esc(o.from)+' → '+esc(o.to)+'</strong><span>'+esc(o.rows.map(r=>r.name).join(', '))+'</span><div>'+btn('modelOffer','Compare results','ArrowRight','primary',o.id)+'</div></div>').join('')+
    '<details data-fold="modelScout"><summary>Provider software and model changes'+(Object.keys(db?.providers||{}).some(k=>s.settings.enabled[k]&&db.providers[k].health?.update)?' · Update available':'')+'</summary><div class="stack spaced">'+(list||'No providers enabled.')+
    '<small>FD reads public version numbers from npm and Google. Your project files and conversations stay out of these checks. FD never installs provider updates.</small></div></details></div>',
    btn('checkLists','Check now','RefreshCw','secondary'))
}
