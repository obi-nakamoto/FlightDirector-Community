export const projectRoles = [
  'Lead',
  'Researcher',
  'Developer',
  'Reviewer',
  'Deployment',
  'Security',
]

// Existing workspaces only store the primary role.
export function rolesFor(agent) {
  return [agent.role, ...(agent.additionalRoles || [])]
}

// Share eligibility and handoff rules between the profile and the dispatcher.
export function rolePlan(state, agent, primary, extras) {
  const next = [primary, ...extras]
  if (agent?.role === 'Chief' || next.some((r) => !projectRoles.includes(r)))
    throw Error('Choose a project role. Chief of staff is reserved.')
  if (new Set(next).size !== next.length)
    throw Error('Choose each role only once.')
  if (!agent) return []

  return rolesFor(agent)
    .filter((r) => !next.includes(r))
    .map((previous) => {
      if(previous==='Security'){
        if(state.projects.some(p=>Object.entries(p.team).some(([k,id])=>k.startsWith('Security')&&id===agent.id)))
          throw Error('Reassign security checks in Brief & team before changing this role.')
        return {previous,swap:false,projects:[],choices:[]}
      }
      const peers = state.agents.filter(
        (a) => a.id !== agent.id && rolesFor(a).includes(previous),
      )
      const projects = state.projects.filter(
        (p) => p.team[previous] === agent.id,
      )
      const swap =
        !peers.length && previous === agent.role && primary !== previous && primary!=='Security'
      const choices = swap
        ? state.agents.filter((a) => a.role === primary)
        : peers
      if (!choices.length)
        throw Error(
          'Give another agent the ' + previous + ' role before removing it.',
        )
      return { previous, swap, projects, choices }
    })
}

// Repair work uses the same model policy as development. Dreams and connection
// tests have no project role and keep their existing routing.
export const stageRole = {
  lead: 'Lead',
  signoff: 'Lead',
  research: 'Researcher',
  develop: 'Developer',
  repair: 'Developer',
  check: 'Reviewer',
  security: 'Security',
  release: 'Deployment',
  triage: 'Chief',
  chat: 'Chief',
}

export function routeForRole(agent, role) {
  const choice = agent.roleModels?.[role]
  if (!choice || agent.connection) return agent
  // An explicit automatic choice clears an agent-wide pin. Retain the preferred
  // provider as a ranking hint, as for an automatic agent.
  return {
    ...agent,
    provider: choice.provider ?? agent.provider,
    model: choice.model,
    effort: choice.effort,
    allowSwitch: choice.allowSwitch !== false,
  }
}
