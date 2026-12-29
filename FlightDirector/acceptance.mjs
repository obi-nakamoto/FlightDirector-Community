// The coordinator owns assignments, evidence and completion. Agent-provided prose
// is never a substitute for an executed task or an observed assertion.
import { securityGate } from './security.mjs'
import { gapsFor } from './supplemental.mjs'
import { stageRole } from './public/roles.mjs'
import { fingerprint, currentRun, revision } from './evidence.mjs'
import { InvalidPlan, validateTests, entryFor } from './browser.mjs'

export const milestones = ['lead', 'research', 'develop', 'check', 'signoff']
export const planning =
  'Plan this cycle against the full brief. Researcher, developer and independent reviewer are mandatory and will run in that order. You will make the final decision afterward. Return {"summary":"concise plan","assignments":{"research":"specific task","develop":"specific task","check":"specific task"},"criteria":[{"requirement":"one observable requirement","method":"browser"}]}. Give separate, measurable criteria for every requested feature and regression area (up to 32). Write one short sentence per requirement (500 characters maximum), and keep each assignment under 1500 characters. Use method browser for all web behavior, inspection for source/docs or non-web work, hook only for an installed custom check. The coordinator runs tests and supplies evidence. Never ask for personal browser access.'
export const mapping =
  ' On a pass, return gaps:[] and coverage, one object per criterion, e.g. {"id":"C1","tests":["exact scenario name"],"evidence":"what verifies it"}. Each browser criterion needs matching test names from retained tests or browserTests. Supply additional cases covering new scope. Use inspection only where the plan permits. If coverage is missing return pass:false with specific gaps. The runner supplies the final TESTING.md. Do not fail pending report generation.'
import {leadProof} from './lead.mjs'
const bounded = (value, max = 500) =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  value.trim().length <= max
export function acceptancePlan(r, p) {
  const duties = {}
  for (const key of ['research', 'develop', 'check']) {
    if (!bounded(r.assignments?.[key], 1500))
      throw Error('Lead plan requires an explicit ' + key + ' assignment.')
    duties[key] = r.assignments[key].trim()
  }
  if (
    !Array.isArray(r.criteria) ||
    !r.criteria.length ||
    r.criteria.length > 32
  )
    throw Error('Lead must supply 1–32 acceptance criteria.')
  const criteria = r.criteria.map((v, i) => {
    if (
      !bounded(v?.requirement) ||
      !['inspection', 'browser', 'hook'].includes(v.method)
    )
      throw Error(
        'Invalid requirement or verification method for criterion ' + (i + 1),
      )
    if (v.method === 'browser' && (p.self || p.browserMode === 'off'))
      throw Error(
        'Browser checks are off. Revise the verification method or enable browser testing.',
      )
    return {
      id: 'C' + (i + 1),
      requirement: v.requirement.trim(),
      method: v.method,
    }
  })
  if (
    new Set(criteria.map((c) => c.requirement.toLowerCase())).size !==
    criteria.length
  )
    throw Error('Use distinct acceptance criteria.')
  return { cycle: p.cycle, assignments: duties, criteria }
}
export function retain(p, plan = p.browserPlan, cycle = p.cycle) {
  if (!plan?.tests?.length || p.self) return
  const library = (p.regressions ??= [])
  const ids = new Set(library.map((t) => t.id)),
    names = new Set(library.map((t) => t.test.name))
  for (const raw of plan.tests) {
    const [test] = validateTests([raw])
    const id = fingerprint(test.steps)
    if (ids.has(id)) continue
    let n = 2,
      name = test.name
    while (names.has(name)) name = test.name.slice(0, 65) + ' (' + n++ + ')'
    test.name = name
    library.push({ id, cycle, entry: plan.entry, test })
    names.add(name)
    ids.add(id)
  }
}
export function combinedPlan(p, entry, additions) {
  const prior = p.regressions || []
  const incoming =
    additions == null || (Array.isArray(additions) && !additions.length)
      ? []
      : validateTests(additions)
  if (!prior.length && !incoming.length)
    throw new InvalidPlan('Provide browserTests with expected outcomes.')
  const merged = prior.map((r) => r.test),
    ids = new Set(prior.map((r) => r.id))
  const names = new Set(merged.map((t) => t.name))
  for (const t of incoming) {
    const id = fingerprint(t.steps)
    if (ids.has(id)) continue
    if (names.has(t.name))
      throw new InvalidPlan(
        'Keep saved tests intact. Give the new scenario a distinct name: ' +
          t.name,
      )
    names.add(t.name)
    ids.add(id)
    merged.push(t)
  }
  return { entry, tests: structuredClone(merged) }
}
export function cycleSteps(p) {
  return p.steps.filter((s) => s.cycle === p.cycle)
}
export function assignments(p) {
  const steps = cycleSteps(p)
  return [...milestones, ...(p.deploy ? ['release'] : [])].map((kind) => {
    const owner = p.team[stageRole[kind]]
    const step = steps.findLast((s) => s.kind === kind)
    const done =
      !!p.acceptance &&
      !!step?.call &&
      step.agent === owner &&
      step.pass !== false &&
      (kind !== 'signoff' || (!!p.checked && step.signed === p.checked))
    return {
      kind,
      owner,
      done,
      call: step?.call,
      model: step?.model,
      provider: step?.provider,
    }
  })
}
function mandatory(p, through) {
  const steps = cycleSteps(p)
  let index = -1
  const calls = new Set()
  for (const kind of milestones.slice(0, milestones.indexOf(through) + 1)) {
    const pos = steps.findLastIndex((x) => x.kind === kind)
    const x = steps[pos]
    if (
      pos <= index ||
      !x ||
      calls.has(x.call) ||
      x.agent !== p.team[stageRole[kind]] ||
      !x.call ||
      !x.summary?.trim() ||
      x.pass === false
    )
      throw Error(
        'Missing or out-of-order assignment for ' +
          stageRole[kind] +
          '. Run this cycle with the assigned team.',
      )
    if (kind === 'develop' && x.sourceHash !== fingerprint(p.files))
      throw Error('Files changed after the developer handoff.')
    if (kind === 'check' && (!x.pass || x.reviewHash !== revision(p)))
      throw Error('Independent approval is missing for the current revision.')
    calls.add(x.call)
    index = pos
  }
  if (!p.acceptance || p.acceptance.cycle !== p.cycle)
    throw Error('The lead must set acceptance criteria for this cycle.')
}
export function reviewCoverage(p, r, browser, hooked) {
  mandatory(p, 'develop')
  if (
    (p.supplementRequired && !p.supplement) ||
    (p.supplement && gapsFor(p.supplement).length)
  )
    throw Error('Outstanding supplemental evidence.')
  if (!Array.isArray(r.gaps) || r.gaps.length)
    throw Error(
      'Reviewer must resolve all coverage gaps and return gaps:[] ' +
        (Array.isArray(r.gaps) ? r.gaps.join(', ').slice(0, 600) : ''),
    )
  const list = p.acceptance.criteria
  if (!Array.isArray(r.coverage) || r.coverage.length !== list.length)
    throw Error('Provide coverage for all ' + list.length + ' criteria.')
  const web = entryFor(p)
  if (web && !list.some((c) => c.method === 'browser'))
    throw Error('Lead plan is missing browser criteria for a web app.')
  if (web) {
    const recorded = currentRun(p)?.report
    if (
      !browser?.pass ||
      !recorded?.pass ||
      (recorded !== browser && fingerprint(recorded) !== fingerprint(browser))
    )
      throw Error('No passing browser evidence for this revision.')
    const tests = p.browserPlan?.tests || []
    const ids = new Set(tests.map((t) => fingerprint(t.steps)))
    if (!tests.length || (p.regressions || []).some((x) => !ids.has(x.id)))
      throw Error('Required regression tests are missing.')
    for (const test of tests)
      for (const screen of ['Desktop', 'Mobile']) {
        const row = browser.results.find(
          (x) => x.screen === screen && x.name === test.name,
        )
        if (
          !row ||
          row.error ||
          row.passed !== test.steps.length ||
          !row.observations?.length
        )
          throw Error('Missing ' + screen + ' evidence for ' + test.name)
      }
  }
  return list.map((c) => {
    const match = r.coverage.find((x) => x?.id === c.id)
    if (!bounded(match?.evidence, 1200))
      throw Error('Missing evidence for ' + c.id)
    const tests = match.tests ?? []
    if (
      !Array.isArray(tests) ||
      tests.some(
        (n) =>
          !p.browserPlan?.tests.some((t) => t.name === n) &&
          !p.supplement?.payload.cases.some(
            (x) => x.criterion === c.id && x.test.name === n,
          ),
      ) ||
      (c.method === 'browser' && (!web || !tests.length))
    )
      throw Error(c.id + ' requires valid browser test references.')
    if (c.method === 'hook' && !hooked)
      throw Error(c.id + ' requires a successful test hook.')
    return {
      id: c.id,
      evidence: match.evidence.trim(),
      tests: [...new Set(tests)],
    }
  })
}
export function verifyLead(p, r, digest) {
  mandatory(p, 'check')
  securityGate(p)
  if (p.reviewed !== digest)
    throw Error(
      'Review is stale. Recheck the current files, team and evidence.',
    )
  const check = cycleSteps(p).findLast((x) => x.kind === 'check')
  reviewCoverage(
    p,
    { coverage: check.coverage, gaps: check.gaps },
    check.browser,
    check.hooked,
  )
  if(!Array.isArray(r.gaps)||r.gaps.length)
    throw Error('Lead must resolve all gaps before signing.')
  return leadProof(p.acceptance.criteria,r.verification)
}
export function requireSignature(p, digest, release = false) {
  mandatory(p, 'signoff')
  const step = cycleSteps(p).findLast((x) => x.kind === 'signoff')
  if (step.pass !== true || step.signed !== digest || p.checked !== digest)
    throw Error(
      'Current lead sign-off required. Run a new cycle before deployment.',
    )
  verifyLead(p, step, digest)
  if (release) {
    const last = cycleSteps(p).at(-1)
    if (
      last?.kind !== 'release' ||
      last.agent !== p.team.Deployment ||
      last.pass !== true ||
      !last.call
    )
      throw Error('Release review required from the assigned deployment agent.')
  }
}
export function contextFor(p) {
  return {
    cycle: p.cycle,
    plan: p.acceptance,
    assignments: assignments(p),
    priorTests: (p.regressions || []).map((t) => ({
      name: t.test.name,
      cycle: t.cycle,
    })),
    auditOnly: !!p.auditOnly,
  }
}
