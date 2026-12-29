import { scoutFold, scoutBadge, scoutRepo as repo } from './scouts.js'
const url = 'https://github.com/' + repo
const queue =
  '<a class="gh-pr" target="_blank" rel="noreferrer noopener" href="' +
  url +
  '/pulls">Review on GitHub ↗</a>'
export function reviewLink(item, label) {
  if (!Number.isSafeInteger(item?.number) || item.number < 1) return ''
  return (
    '<a class="gh-pr" target="_blank" rel="noreferrer noopener" href="' +
    url +
    '/' +
    (item.kind === 'issues' ? 'issues' : 'pull') +
    '/' +
    item.number +
    '">' +
    label +
    ' #' +
    item.number +
    ' ↗</a>'
  )
}
export function scoutPanel(s, github, { info, esc, btn, stamp }) {
  if(!s.maintainer?.scout)return ''
  const a = s.reviewScout
  const active = !!a?.enabled
  const last = github?.checked ? 'Last successful check ' + stamp(github.checked)
    : active ? 'No successful check yet' : 'Turn on to watch for changes'
  return scoutFold('github', 'GitHub Scout', repo + ' · ' + last,
    active ? scoutBadge(github) : '<span class="dim">Off</span>',
    `<div class="stack">
 <p>While Flight Director runs, this Scout checks GitHub every five minutes for new issues and proposed changes. Look under the bell for alerts. If a contributor says both reviews passed, you’ll also see a link in Chief chat. The owner approves releases separately in Maintainer.${info('GitHub Scout')}</p>
 ${a?.error ? '<p class="yellow break">' + esc(a.error) + '</p>' : ''}
 ${(a?.items || [])
   .slice(0, 8)
   .map(
     (x) =>
       '<div class="between cluster gh-repo"><div class="grow"><strong class="break">' +
       (x.report ? '<span class="green">Contributor reports both reviews passed · </span>' : '') +
       esc(x.title) +
       '</strong><p>@' +
       esc(x.author) +
       '</p></div>' +
       reviewLink(
         x,
         x.report ? 'Proposal' : x.kind === 'pull' ? 'PR' : 'Issue',
       ) +
       '</div>',
   )
   .join('')}
 <div class="cluster">${active ? btn('refreshScout', 'Check now', 'RefreshCw') + btn('stopScout', 'Turn off GitHub Scout', 'Pause', 'link') : s.github ? btn('startScout', 'Enable GitHub Scout', 'Radar', 'primary') : btn('github', 'Connect GitHub', 'GitBranch')}${queue}</div></div>`,
  )
}
export async function request(s, op, extra = {}) {
  const response = await fetch('/github', {
    method: 'POST',
    headers: { 'x-fd': s.nonce, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...extra, op }),
  })
  const value = await response.json()
  if (!response.ok || value.error)
    throw Error(value.error || 'GitHub request failed.')
  return value
}
export async function sendImprovement(s, b) {
  const automatic = !!b.automatic
  return request(s, 'improve', {
    brief: b.brief,
    title: b.title,
    automatic,
    account: automatic ? Number(b.automatic) : undefined,
    confirm: automatic ? repo : '',
  })
}
export async function shareProposal(s, p) {
  const packet = await request(s, 'exportProposal', { project: p.id })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(packet)], { type: 'application/json' }),
  )
  link.download = 'FD-proposal-' + p.id + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
