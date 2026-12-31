export function updatesPanel(s, { card, btn, esc, I, stamp }) {
  const d = s.desktop
  if (!d)
    return card(
      'Software updates',
      '<p>Flight Director ' +
        esc(s.version) +
        ' · Portable server</p><p class="small">Use the Mac app or start desktop.mjs for signed automatic updates. The portable server keeps its existing data location.</p>',
    )
  const git = !d.url && d.github?.enabled ? d.github : null
  const wait = d.postponed > Date.now()
  const mode = d.automatic ? 'Automatic updates on' : 'Automatic updates off'
  const automaticRestart = d.automatic && d.idleRestart && !d.install
  const next = wait
    ? 'Postponed until ' + stamp(d.postponed)
    : automaticRestart
      ? d.idleMessage || 'FD will restart after one idle minute'
      : d.automatic || d.install
        ? 'Installs on the next idle launch'
        : 'Ready to schedule'
  return card(
    'Software updates',
    `<div class="stack">
    <div class="between cluster"><div class="row">${I('ShieldCheck', 20, 'var(--yellow)')}<strong>Flight Director ${esc(d.current)}</strong></div><span class="${d.automatic ? 'green' : 'dim'}">${mode} · Stable</span></div>
    <div><p class="break">${d.consumer?'Signed app updates · No GitHub account needed':git ? 'Private GitHub Releases · ' + esc(git.name) : d.url ? 'HTTPS channel · ' + esc(d.url) : 'Local release folder · ' + esc(d.folder)}</p>
    <small>${(git || d).checked ? 'Last checked ' + stamp((git || d).checked) : 'No completed check yet'} · Signed dashboard and coordinator updates</small></div>
    ${!d.automatic ? '<p>Background checks and automatic installation are off. You can still check for updates and schedule an installation manually.</p>' : ''}
    ${git?.message ? `<p class="break ${git.failure ? 'yellow' : ''}">${esc(git.message)}</p>` : ''}
    ${d.message && (!git || d.failure || d.pending) ? `<p class="break ${d.failure ? 'yellow' : ''}">${esc(d.message)}</p>` : ''}
    ${
      d.pending
        ? `<div class="tk-facts stack tight"><strong>Version ${esc(d.pending.version)} · Signature verified</strong><p class="break">${esc(d.pending.notes)}</p><p class="green">${esc(next)}</p>
      <div class="cluster">${btn('scheduleUpdate', automaticRestart ? 'Wait until next launch' : 'Install on next launch', 'Download', 'primary')}${btn('delayUpdate', 'Postpone 24 hours', 'Clock3')}</div></div>`
        : ''
    }
    ${git && d.automatic ? '<p>FD checks GitHub at launch and about every 6 hours. It downloads signed updates in the background.</p>' : ''}
    ${
      automaticRestart
        ? '<p>After one idle minute, FD restarts automatically. Active or queued work, open dialogs and unsent drafts pause the restart. You can postpone it during the 15-second warning.</p>'
        : d.automatic || d.install
          ? '<p>Updates install the next time you open FD with no active or queued work.</p>'
          : '<p>Schedule a verified update to install on the next idle launch.</p>'
    }
    <p class="small">FD backs up your workspace before each update. Changes to the desktop launcher or bundled runtime require a new installer.</p>
    ${d.backup ? `<small class="break">Latest recovery copy · ${esc(d.backup)}</small>` : ''}
    <div class="cluster">${btn('checkUpdate', d.checking || git?.checking ? 'Checking…' : 'Check for updates', 'RefreshCw')}${btn('updatePrefs', 'Update preferences', 'Settings')}${typeof d.idleRestart === 'boolean' ? btn(d.automatic ? 'disableUpdates' : 'enableUpdates', d.automatic ? 'Turn off automatic updates' : 'Turn on automatic updates') : ''}</div>
  </div>`,
  )
}
export async function updateCommand(s, op, data = {}) {
  const r = await fetch('/updates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-fd': s.nonce },
    body: JSON.stringify({ op, ...data }),
  })
  const value = await r.json()
  if (!r.ok) throw Error(value.error || 'Unable to change update preferences.')
}
