const repo = 'fd-example/FlightDirector'
const access = (s) =>
  s.github?.repos?.some(
    (r) =>
      r.name === repo &&
      r.id === 990000000000002 &&
      r.private &&
      r.write &&
      !r.locked,
  )
function choices(){
  return '<p>This source preview keeps proposals here. See CONTRIBUTING.md for the manual review process.</p>'
}
function setup(s, esc, form) {
  return `<div class="tk-facts stack tight" id="fd-sharing">${choices(s, esc, form)}</div>`
}
export function improveForm(s, { esc, field, area, submit, modal }) {
  const chief = esc(s.agents[0].name)
  modal(
    'Improve Flight Director',
    'sendImprovement',
    field(
      'Give your idea a short name',
      'title',
      '',
      'text',
      'required maxlength="88" placeholder="Example: Show which projects need me"',
    ) +
      area(
        'What would you like to change?',
        'brief',
        '',
        'required maxlength="3000" placeholder="Describe the problem and what a good result looks like."',
      ) +
      `<p><strong>${chief}</strong> will start a project on a separate copy of Flight Director. Your providers receive your request and the app source. This uses your subscription. The reviewer and project lead both check the result.</p>` +
      setup(s, esc, true) +
      '<small>Keep personal information and secrets out of your request.</small>' +
      submit('Start with ' + chief, 'Play'),
  )
}
export function shareSetup(s, { esc, modal }) {
  modal('Set up proposal sharing', '', setup(s, esc, false))
}
export async function configureSharing(el, state, request, sync, esc) {
  const panel = el.closest('#fd-sharing')
  const form = panel.closest('form')
  const submit = form.querySelector('[type=submit]')
  const error = form.querySelector('#error')
  const connecting = el.dataset.share === 'connect'
  error.textContent = ''
  el.disabled = true
  if (submit) submit.disabled = true
  try {
    const github = await request(
      state,
      connecting ? 'connect' : 'enableProposals',
      connecting ? {} : { account: Number(el.dataset.account), confirm: repo },
    )
    await sync()
    if (panel.isConnected) panel.innerHTML = choices({ github }, esc, !!submit)
  } catch (err) {
    error.textContent =
      (connecting
        ? 'Sign in to GitHub CLI on this computer, or keep working locally. '
        : 'You can still download a reviewed proposal. ') + err.message
  } finally {
    el.disabled = false
    if (submit) submit.disabled = false
  }
}
export function improvementCard(p, s, { esc, card, btn, reviewLink }) {
  const receipt = p.pullRequests?.find((x) => x.signature === p.checked)
  const ready =
    p.improvement && p.checked && p.status === 'Complete' && !p.shelved
  const waiting = p.delivery?.state === 'waiting'
  let title = 'Your improvement',
    actions = '',
    note =
      'The changes stay on a separate copy until both reviews pass and you choose to share.'
  if (receipt) {
    title = 'Proposal sent for review'
    note =
      'The Flight Director team can now review your proposal. Your installed app is unchanged.'
    actions = reviewLink(receipt, 'View proposal')
  } else if (waiting) {
    title = 'Automatic sharing is on'
    note =
      'After both reviews pass, ' +
      s.agents[0].name +
      ' will send this proposal to the Flight Director team. Look here for your confirmation number.'
    actions = btn('keepLocal', 'Keep on this computer', 'Pause')
  } else if (ready) {
    title = p.pendingGithub
      ? 'Delivery needs checking'
      : p.delivery?.state === 'held'
        ? 'Proposal on hold'
        : 'Both reviews passed'
    note = p.pendingGithub
      ? 'GitHub may have received your proposal. Check the link below before retrying.'
      : 'Your proposal is still on this computer. Send it to the Flight Director team for review. You’ll confirm before anything is shared.'
    actions =
      btn(
        access(s) ? 'pullRequest' : 'setupShare',
        'Send proposal for review',
        'Send',
        'primary',
      ) + btn('exportProposal', 'Download proposal', 'Download')
  } else if (!p.improvement)
    note =
      'This older copy can’t be shared. Start a new improvement under Learning.'
  return card(
    title,
    `<div class="stack tight"><p class="break">${esc(note)}</p>
   ${!receipt && p.delivery?.reason ? '<p class="small break">' + esc(p.delivery.reason) + '</p>' : ''}
   ${p.pendingGithub ? '<a target="_blank" rel="noreferrer noopener" class="gh-pr" href="https://github.com/' + repo + '/pulls">Check submissions ↗</a>' : ''}
   <div class="cluster">${actions}</div>
   ${ready && !receipt && !waiting ? '<small>Without GitHub access, download the file and send it privately to the maintainers. A download alone does not notify them.</small>' : ''}
   ${(p.pullRequests || [])
     .filter((x) => x !== receipt)
     .map((x) => reviewLink(x, 'Previous proposal'))
     .join(' ')}</div>`,
  )
}

export function proposalConfirmation(v, { draw, button, esc, close }) {
  draw(
    'Send proposal for review',
    `<div class="tk-facts stack tight"><strong class="break">${esc(v.title.replace(/^\[FD improvement\] /, ''))}</strong>
      <span class="green">Reviewer passed · Project lead passed</span></div>
      <div class="stack tight"><h3>Who will receive it?</h3>
      <p>The Flight Director team, through its private GitHub repository. Your GitHub name is @${esc(v.login)}.</p></div>
      <div class="stack tight"><h3>What will be shared?</h3><p>Your title, a review note and ${v.changes.length} changed file${v.changes.length === 1 ? '' : 's'}. Your conversation, project history and agent memories are excluded. Check the files for anything private.</p>
      ${v.changes
        .map(
          (
            c,
          ) => `<details class="tk-block"><summary class="break">${esc(c.path.replace(/^FlightDirector\//, ''))}</summary>
      <div class="stack"><div><small>Original</small><pre>${esc(c.before)}</pre></div><div><small>Proposed</small><pre>${esc(c.after)}</pre></div></div></details>`,
        )
        .join('')}</div>
      <details class="tk-block"><summary>GitHub details</summary><small class="break">${esc(v.repo)} · ${esc(v.branch)} → ${esc(v.base)} · ${esc(v.head)}</small><p class="break">${esc(v.title)}</p><p>${esc(v.body)}</p></details>
      <p class="small">This opens a draft pull request. Repository automation may run. No one’s app changes until the maintainers approve and publish an update.</p>
      <label class="row"><input id="gh-check" type="checkbox">I checked for private information and approve sending these exact changes.</label>`,
    close +
      button('compose', 'Edit title', '', 'link') +
      button('submit', 'Send proposal', 'Send', 'primary', '', 'disabled'),
  )
}
