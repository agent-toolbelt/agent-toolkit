import { withRecords } from './commit'
import { endedOf, endPrepared, journal, type LaneRef, laneOf, openLeased, writeState } from './lanes'
import type { Locked } from './lock'
import { effortFor, floorFault, modelFor, type Need } from './models'
import { implementerOf, type Option, type Outline, planOf, RECOMMENDED } from './plan'
import type { Call, Input, Ports } from './ports'
import { type Project, projectIn } from './project'
import { bullets, numberText } from './records'
import { Refusal } from './refusal'
import { neededText } from './schema'
import type { Dispatch, Effort, Profile, State } from './types'
import { print } from './yaml'

type Staffing = NonNullable<State['staffing']>
/**
 * A task of the outline with its class and the models of its implementer and its reviewer under an option, and their
 * efforts where the staffing names one.
 */
type TaskRow = {
  task: number
  title: string
  class: string
  implementer: string
  reviewer: string
  efforts?: { implementer?: Effort; reviewer?: Effort }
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
    const line = { event: 'staffing', state: 'waiting', option: RECOMMENDED }
    const { replaced, ended } = await restaff(locked, lane, state, recordOf(recommended, 'waiting'), line)
    return print({
      tasks: tableOf(current.profile, outline, recommended),
      options: outline.options.map(option => ({
        option: option.name,
        classes: option.classes,
        tasks: option.tasks,
        efforts: option.efforts,
      })),
      state: 'waiting',
      // The owner may have applied an option with words, which this write takes the place of.
      replaced: replaced === undefined ? undefined : { option: replaced.option, words: replaced.words },
      ...endedOf(ended),
    })
  })
}

export async function apply(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const lane = await laneOf(ports, project, input['lane'] as number)
  const label = `lane ${numberText(lane.number)}`
  const name = input['option'] as string
  const words = neededText(input, 'words', 'The approval of a staffing')
  return withStaffingLane(ports, project, call, lane, async (locked, state, current, outline) => {
    const option = outline.options.find(entry => entry.name === name)
    if (option === undefined) {
      throw new Refusal(
        `The outline of ${label} has no option ${name}.`,
        `Call again with an option of the outline: ${outline.options.map(entry => entry.name).join(', ')}.`,
      )
    }
    checkFloor(current.profile, option)
    const line = { event: 'staffing', state: 'applied', option: name, words }
    const { ended } = await restaff(locked, lane, state, { ...recordOf(option, 'applied'), words }, line)
    return print({ option: name, tasks: tableOf(current.profile, outline, option), ...endedOf(ended) })
  })
}

function tableOf(profile: Profile, outline: Outline, option: Option): TaskRow[] {
  return outline.tasks.map(({ id: task, title, class: taskClass }) => {
    const implementer: Need = { role: 'implementer', purpose: 'implement', taskClass, task }
    const reviewer: Need = { role: 'reviewer', purpose: 'review', taskClass, task }
    const efforts = {
      implementer: effortFor(profile, option, implementer),
      reviewer: effortFor(profile, option, reviewer),
    }
    return {
      task,
      title,
      class: taskClass,
      implementer: implementerOf(profile, option, task, taskClass),
      reviewer: modelFor(profile, option, reviewer),
      ...(efforts.implementer === undefined && efforts.reviewer === undefined ? {} : { efforts }),
    }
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

/**
 * Writes `staffing` into the state of the lane with the journal line `line`. A pass of plan_check holds no fact of the
 * staffing, so a staffing other than the one on record takes back no pass. It ends the prepared task runs and unpins
 * the starting claims, which carry the model and the effort of the staffing before.
 */
async function restaff(
  locked: Locked,
  lane: LaneRef,
  state: State,
  staffing: Staffing,
  line: Record<string, unknown>,
): Promise<{ replaced: Staffing | undefined; ended: string[] }> {
  const isChanged = !sameStaffing(state.staffing, staffing)
  const { state: kept, ended } = restaffedState(state, isChanged, false)
  await writeState(locked, lane, { ...kept, staffing })
  await journal(locked, lane, { ...line, ...endedOf(ended) })
  return { replaced: isChanged && state.staffing?.state === 'applied' ? state.staffing : undefined, ended }
}

/**
 * A copy of the state of a lane, with its prepared task runs ended and the plan digest taken off each claim that reads
 * as starting when `isRestaffed`, and its pass of plan_check taken back when `isRetaken`. Answers the ended runs under
 * `ended` and the claims that lost their digest under `unpinned`, so that a caller writes a lane that either of them
 * changed. The prepared task runs end also where no pass is on record, since a pass that a failed plan_check took back
 * comes back with the next pass of the same text, and the run would then start on the model of the old staffing. A
 * claim cut under the staffing before the change carries the model of that staffing, so a release after its start
 * failed ends it, also once plan_check passed the same text again. The claim stays starting, since its agent may work.
 */
export function restaffedState(
  state: State,
  isRestaffed: boolean,
  isRetaken: boolean,
): { state: State; ended: string[]; unpinned: string[] } {
  const { state: kept, ended } = isRestaffed ? endPrepared(state) : { state, ended: [] }
  const isPinnedClaim = (run: Dispatch): boolean => run.state === 'starting' && run.plan_digest !== undefined
  const claims = isRestaffed ? Object.entries(kept.dispatches).filter(([, run]) => isPinnedClaim(run)) : []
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

// The words leave the model and the effort of each run as they were, so they count for no change. A dispatch records
// the effort of its run, so a change of the efforts counts as one.
function sameStaffing(before: State['staffing'], after: Staffing): boolean {
  return (
    before !== undefined &&
    before.state === after.state &&
    before.option === after.option &&
    canonical(before.classes ?? {}) === canonical(after.classes ?? {}) &&
    canonical(before.tasks ?? {}) === canonical(after.tasks ?? {}) &&
    canonical(before.efforts ?? {}) === canonical(after.efforts ?? {})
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

// The printer leaves a key with an undefined value out, so an option with no deviations records none.
function recordOf(option: Option, state: 'applied' | 'waiting'): Staffing {
  return { state, option: option.name, classes: option.classes, tasks: option.tasks, efforts: option.efforts }
}
