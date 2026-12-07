import { withRecords } from './commit'
import {
  chunkFoldersOf,
  endedOf,
  endPrepared,
  journal,
  type LaneRef,
  laneOf,
  lanesOf,
  openLeased,
  readState,
  writeState,
} from './lanes'
import type { Locked } from './lock'
import { floorFault, isFable, limitTokens, modelFor, type Need } from './models'
import { implementerOf, type Option, optionOfStaffing, type Outline, planOf, RECOMMENDED } from './plan'
import type { Call, Input, Ports } from './ports'
import { type Project, projectIn } from './project'
import { ROLE_OF } from './purposes'
import { bullets, numberText } from './records'
import { reasonOf, Refusal } from './refusal'
import { textOf } from './schema'
import type { Dispatch, Profile, Role, State } from './types'
import { print } from './yaml'

const RECHECK = 'run it again, since the staffing changed after it passed'

type Staffing = NonNullable<State['staffing']>

/** The runs of a lane of the kind `plan` beside its tasks. */
const LANE_RUNS: readonly string[] = [
  'spec',
  'outline',
  'plan',
  'fold',
  'minor-pass',
  'wave',
  'final-review',
  'test-gate-scan',
]
/** The simplify round reviews each chunk of the code repository from four angles. */
const ANGLES = 4

/** The tokens that the runs of a lane are estimated to take on Fable-type models under an option of its outline. */
function fableEstimate(
  profile: Profile,
  means: Record<Role, number>,
  outline: Outline,
  option: Option,
  kind: string,
  chunks: number,
): number {
  const use = (need: Need): number => (isFable(modelFor(profile, option, need), profile) ? means[need.role] : 0)
  const { fix_rate } = profile.staffing.estimates

  let total = 0
  for (const { id: task, class: taskClass } of outline.tasks) {
    const implement = use({ role: 'implementer', purpose: 'implement', taskClass, task })
    const review = use({ role: 'reviewer', purpose: 'review', taskClass, task })
    const rereview = use({ role: 'reviewer', purpose: 'rereview', taskClass, task })
    // A fix round resumes the implementer, so its run stays on the implementer's model.
    total += implement + review + fix_rate * (implement + rereview)
  }
  if (kind === 'plan') {
    for (const purpose of LANE_RUNS) total += use({ role: ROLE_OF[purpose] as Role, purpose })
    total += ANGLES * Math.max(1, chunks) * use({ role: 'reviewer', purpose: 'simplify-angle' })
  }
  return Math.round(total)
}

export async function propose(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const lane = await laneOf(ports, project, input['lane'] as number)
  const label = `lane ${numberText(lane.number)}`
  return withStaffingLane(ports, project, call, lane, async (locked, state, current, outline) => {
    const recommended = outline.options.find(option => option.name === RECOMMENDED)
    if (recommended === undefined) {
      throw new Refusal(
        `The outline of ${label} has no option ${RECOMMENDED}, which holds the staffing of the profile.`,
        `Have the author add {name: ${RECOMMENDED}} to the options of the outline, then call again.`,
      )
    }
    // The proposal offers each option to the owner, so each one meets the floor.
    for (const option of outline.options) checkFloor(current.profile, option)
    const estimateOf = await estimator(locked, current, lane, outline)
    const limit = current.profile.staffing.fable_limit
    const ours = estimateOf(recommended)
    const verdict = ours <= limit ? 'applied' : 'waiting'

    const line: Record<string, unknown> = { event: 'staffing', state: verdict, option: RECOMMENDED, estimate: ours }
    if (verdict === 'applied') line['eye'] = true
    const staffing = recordOf(recommended, verdict, ours)
    const { recheck, replaced, ended } = await restaff(locked, lane, state, staffing, line)
    return print({
      options: outline.options.map(option => ({
        option: option.name,
        classes: option.classes,
        tasks: option.tasks,
        estimate: estimateOf(option),
      })),
      limit,
      state: verdict,
      // The owner may have applied another option with words, which this write takes the place of.
      replaced: replaced === undefined ? undefined : { option: replaced.option, words: replaced.words },
      ...(recheck ? { plan_check: RECHECK } : {}),
      ...endedOf(ended),
    })
  })
}

export async function apply(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const lane = await laneOf(ports, project, input['lane'] as number)
  const label = `lane ${numberText(lane.number)}`
  const name = input['option'] as string
  const words = textOf(input, 'words')
  return withStaffingLane(ports, project, call, lane, async (locked, state, current, outline) => {
    const option = outline.options.find(entry => entry.name === name)
    if (option === undefined) {
      throw new Refusal(
        `The outline of ${label} has no option ${name}.`,
        `Call again with an option of the outline: ${outline.options.map(entry => entry.name).join(', ')}.`,
      )
    }
    checkFloor(current.profile, option)
    const estimate = (await estimator(locked, current, lane, outline))(option)
    const limit = current.profile.staffing.fable_limit
    if (estimate > limit && words === undefined) {
      throw new Refusal(
        `The option ${name} takes an estimated ${estimate} tokens on Fable-type models, above the limit ${limit} ` +
          'of a lane.',
        "Show the owner the proposal, then call again with the owner's words as typed.",
      )
    }

    const line: Record<string, unknown> = { event: 'staffing', state: 'applied', option: name, estimate, words }
    // With the owner's words on record the owner chose the option, and without them the owner has yet to see it.
    if (words === undefined) line['eye'] = true
    const staffing = { ...recordOf(option, 'applied', estimate), words }
    const { recheck, ended } = await restaff(locked, lane, state, staffing, line)
    const tasks = outline.tasks.map(({ id: task, class: taskClass }) => ({
      task,
      class: taskClass,
      implementer: implementerOf(current.profile, option, task, taskClass),
      reviewer: modelFor(current.profile, option, { role: 'reviewer', purpose: 'review', taskClass, task }),
    }))
    return print({
      option: name,
      estimate,
      limit,
      tasks,
      ...(recheck ? { plan_check: RECHECK } : {}),
      ...endedOf(ended),
    })
  })
}

async function withStaffingLane<T>(
  ports: Ports,
  project: Project,
  call: Call,
  lane: LaneRef,
  work: (locked: Locked, state: State, current: Project, outline: Outline) => Promise<T>,
): Promise<T> {
  return withRecords(ports, project, async locked => {
    const state = await openLeased(locked, project, call, lane)
    // profile_set of another session can change the staffing while the call waits for the lock, so the call reads the
    // profile on record in its span.
    const current = await projectIn(locked, project)
    return work(locked, state, current, await outlineOf(locked, lane))
  })
}

function checkFloor(profile: Profile, option: Option): void {
  const deviations = [
    ...Object.entries(option.classes ?? {}).map(([name, roles]) => [`classes.${name}`, roles] as const),
    ...Object.entries(option.tasks ?? {}).map(([task, roles]) => [`tasks.${task}`, roles] as const),
  ]
  for (const [at, roles] of deviations) {
    for (const [role, model] of Object.entries(roles)) {
      const fault = model === undefined ? undefined : floorFault(model, profile)
      if (fault === undefined) continue
      throw new Refusal(
        `The option ${option.name} staffs ${at}.${role} on the model ${model}, which ${fault}.`,
        `Have the author change the model of ${at}.${role} in the option ${option.name} of the outline, then call ` +
          'again.',
      )
    }
  }
}

/** The detail of each entry follows the staffing, so a plan checked under another staffing needs the check again. */
async function restaff(
  locked: Locked,
  lane: LaneRef,
  state: State,
  staffing: Staffing,
  line: Record<string, unknown>,
): Promise<{ recheck: boolean; replaced: Staffing | undefined; ended: string[] }> {
  const isChanged = !sameStaffing(state.staffing, staffing)
  const recheck = state.plan_checked !== undefined && isChanged
  const { state: kept, ended } = restaffedState(state, isChanged, recheck)
  await writeState(locked, lane, { ...kept, staffing })
  const named = { ...line, ...endedOf(ended) }
  await journal(locked, lane, recheck ? { ...named, plan_check: RECHECK } : named)
  return { recheck, replaced: isChanged && state.staffing?.state === 'applied' ? state.staffing : undefined, ended }
}

/**
 * A copy of the state of a lane, with its prepared task runs ended and the plan digest taken off each claim that reads
 * as starting when `isRestaffed`, and its pass of plan_check taken back when `isRetaken`. Answers the ended runs under
 * `ended` and the claims that lost their digest under `unpinned`, so that a caller writes a lane that either of them
 * changed. The prepared task runs end also where no pass is on record, since a pass that a failed plan_check took back
 * comes back with the next pass of the same text, and the run would then start on the model of the old staffing. A
 * claim cut under the staffing before the change no longer carries the plan check of that staffing, so a release after
 * its start failed ends it, also once plan_check passed the same text again. The claim stays starting, since its agent
 * may work.
 */
export function restaffedState(
  state: State,
  isRestaffed: boolean,
  isRetaken: boolean,
): { state: State; ended: string[]; unpinned: string[] } {
  const { state: kept, ended } = isRestaffed ? endPrepared(state) : { state, ended: [] }
  const isPinnedClaim = (run: Dispatch): boolean => run.state === 'starting' && run.plan_digest !== undefined
  const claims = isRestaffed ? Object.entries(kept.dispatches ?? {}).filter(([, run]) => isPinnedClaim(run)) : []
  const dispatches = { ...kept.dispatches }
  for (const [ref, claim] of claims) {
    const unpinned = { ...claim }
    delete unpinned.plan_digest
    dispatches[ref] = unpinned
  }
  const next: State = claims.length === 0 ? { ...kept } : { ...kept, dispatches }
  if (isRetaken) delete next.plan_checked
  return { state: next, ended, unpinned: claims.map(([ref]) => ref) }
}

// The estimate and the words leave the model of each run as it was, so they count for no change.
function sameStaffing(before: State['staffing'], after: Staffing): boolean {
  return (
    before !== undefined &&
    before.state === after.state &&
    before.option === after.option &&
    canonical(before.classes ?? {}) === canonical(after.classes ?? {}) &&
    canonical(before.tasks ?? {}) === canonical(after.tasks ?? {})
  )
}

// The order of the keys of a mapping carries no meaning, so two deviations compare with their keys sorted.
function canonical(value: unknown): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value)
  const fields = value as Record<string, unknown>
  const keys = Object.keys(fields).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonical(fields[key])}`).join(',')}}`
}

async function outlineOf(ports: Ports, lane: LaneRef): Promise<Outline> {
  const { outline, faults } = await planOf(ports, lane)
  if (outline === undefined) {
    throw new Refusal(
      `The plan of lane ${numberText(lane.number)} has no outline to staff:\n${bullets(faults)}`,
      'Have the author write the outline block at the head of plan.md, then call again.',
    )
  }
  return outline
}

async function estimator(
  locked: Locked,
  project: Project,
  lane: LaneRef,
  outline: Outline,
  means = meansOf(locked, project),
): Promise<(option: Option) => number> {
  const roleMeans = await means
  const chunks = chunkFoldersOf(project, lane).length
  return option => fableEstimate(project.profile, roleMeans, outline, option, lane.file.kind, chunks)
}

/**
 * A function that answers the applied staffing of a lane under the profile of `project`, for a change of the profile.
 * A staffing goes to waiting without its words where its estimate is now above the fable_limit and, for a staffing with
 * the owner's words, also above the estimate that the words approved, and a staffing that stays keeps the estimate and
 * the words of its record, so a later change is measured against the figure that the words approved. The owner reads
 * the new estimate of a held lane before the words come again. Where plan.md is missing or its outline does not read,
 * no estimate shows the option under the limit, and the function refuses the change. A hold would refuse each run of
 * the lane, the outline author's included, while staffing_propose and staffing_apply refuse a lane with no outline, so
 * no call would release it. The function computes the mean use of each role over the closed lanes once, at its first
 * estimate, since a change of the profile writes no closed lane.
 */
export function staffingUnder(
  locked: Locked,
  project: Project,
  stateOf: (lane: LaneRef) => Promise<State>,
): (lane: LaneRef, staffing: Staffing) => Promise<Staffing> {
  let means: Promise<Record<Role, number>> | undefined
  return async (lane, staffing) => {
    const { outline, faults } = await planOf(locked, lane).catch((error: unknown) => ({
      outline: undefined,
      faults: [reasonOf(error)],
    }))
    if (outline === undefined) {
      throw new Refusal(
        `The plan of lane ${numberText(lane.number)} has no outline that reads, so its applied staffing has no ` +
          `estimate under the changed profile:\n${bullets(faults)}`,
        'Have the author repair the outline at the head of plan.md through a dispatch of outline, then call ' +
          'profile_set again. The call changed nothing.',
      )
    }
    means ??= meansOf(locked, project, stateOf)
    const estimate = (await estimator(locked, project, lane, outline, means))(optionOfStaffing(staffing))
    const { fable_limit: limit } = project.profile.staffing
    if (estimate <= limit || (staffing.words !== undefined && estimate <= staffing.estimate)) return staffing
    const held: Staffing = { ...staffing, state: 'waiting', estimate }
    delete held.words
    return held
  }
}

async function meansOf(
  locked: Locked,
  project: Project,
  stateOf: (lane: LaneRef) => Promise<State> = lane => readState(locked, lane),
): Promise<Record<Role, number>> {
  const { estimates } = project.profile.staffing
  // The estimate counts no run of a reader, so the profile holds no start value for that role.
  const means: Record<Role, number> = {
    author: estimates.author,
    implementer: estimates.implementer,
    reader: 0,
    reviewer: estimates.reviewer,
  }
  const reads = await Promise.allSettled((await lanesOf(locked, project)).map(stateOf))
  // In the order of the listing, as in lanesOf, so that the first lane of the listing whose state fails to read
  // surfaces.
  const closed: State[] = []
  for (const read of reads) {
    if (read.status === 'rejected') throw read.reason
    if (read.value.closed !== undefined) closed.push(read.value)
  }
  for (const role of Object.keys(means) as Role[]) {
    let runs = 0
    let use = 0
    for (const state of closed) {
      const usage = state.usage?.[role]
      if (usage === undefined) continue
      runs += usage.runs
      use += limitTokens(usage)
    }
    if (runs > 0) means[role] = use / runs
  }
  return means
}

// The printer leaves a key with an undefined value out, so an option with no deviations records none.
function recordOf(option: Option, state: 'applied' | 'waiting', estimate: number): Staffing {
  return { state, option: option.name, estimate, classes: option.classes, tasks: option.tasks }
}
