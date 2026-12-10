import { writeAndCommit } from './commit'
import { endedOf, journal, type LaneRef, lanesOf, pathOf, readState, writeState } from './lanes'
import type { Locked } from './lock'
import { checkProfile, rowFields } from './models'
import { checkCodeMove } from './moves'
import { addRemove, changedPaths, mergeMapping, type Named, namesOf, patchRows } from './patch'
import type { Call, Input, Ports } from './ports'
import {
  checkCodePaths,
  codePathOf,
  ledgerOf,
  PROFILE_PATH,
  type Project,
  productRepository,
  projectNameOf,
  recordedProfile,
} from './project'
import { numberText, STATE, unreadableLane, writeYaml } from './records'
import { Refusal } from './refusal'
import { checkInputNames, clearableTextOf } from './schema'
import { ledgerOfCall } from './selection'
import { restaffedState, staffingUnder } from './staffing'
import type { Ledger, State } from './types'
import { print } from './yaml'

const INPUTS = [
  'code',
  'code_remove',
  'first_lane',
  'gates',
  'landing',
  'owner_mark',
  'product',
  'seats',
  'seats_remove',
  'staffing',
]
const CODE: Named = { what: 'the code repositories of the profile', input: 'code' }
const SEATS: Named = { what: 'the seat matrix of the profile', input: 'seats' }
const FABLE_MODELS: Named = { what: 'the Fable-type model patterns of the profile', input: 'staffing.fable_models' }
/** The keys of the profile that plan_check reads, so a change of one takes back a pass that it gave before. */
const PLAN_CHECK_READS = ['gates.full', 'staffing']
const RECHECK = 'run it again, since the profile changed after it passed'
const HELD =
  "the profile changed, and the estimate is above the fable_limit and, for a staffing with the owner's words, above " +
  'the estimate that the words approved'
const SUBJECT = 'Change the pipeline profile'

export async function setProfile(ports: Ports, call: Call, input: Input): Promise<string> {
  checkInputNames(input, 'profile_set', INPUTS, ', where first_lane sets lanes.first')
  // The ledger alone and not the project of the session, since a profile that fails its check is the one that the call
  // repairs.
  const ledger = input['product'] === undefined ? await ledgerOfCall(ports, call) : await namedLedger(ports, input)
  const { product } = ledger
  const codeRemove = namesOf(input['code_remove'], 'code_remove')
  const seatsRemove = namesOf(input['seats_remove'], 'seats_remove')

  const { changed, origin, rechecked, ended, held } = await writeAndCommit(ports, ledger, async ports => {
    const before = await recordedProfile(ports, product)
    if (before === undefined) throw noProfile(product)
    // The profile on record goes in with no check, so a call can repair a hand edit that fails the check.
    const profile = checkProfile(patched(before, input, product, codeRemove, seatsRemove))
    const project: Project = { ...ledger, profile }
    const lanes = await lanesOf(ports, project)
    await checkOpenLanes(ports, lanes, codeRemove)
    await checkCodePaths(ports, project, 'profile_set')
    const changed = changedPaths(before, profile)
    if (changed.length === 0) {
      return { paths: [], subject: SUBJECT, answer: { changed, origin: {}, rechecked: [], ended: [], held: [] } }
    }
    const origin = await checkCodeMoves(ports, project, lanes, changed)
    await writeYaml(ports, `${product}/${PROFILE_PATH}`, profile)

    const isReread = changed.some(isReadByPlanCheck)
    const isRestaffed = changed.some(path => touches(path, 'staffing'))
    const { rechecked, ended, held, written } = await changeOpenLanes(ports, project, lanes, isReread, isRestaffed)

    // With the folders of the lanes, so a checkout of the commit holds no pass that its profile took back and no run
    // that it ended as prepared.
    const paths = [PROFILE_PATH, ...written.map(pathOf)]
    return { paths, subject: SUBJECT, answer: { changed, origin, rechecked, ended, held } }
  })

  const origins = Object.keys(origin).length === 0 ? {} : { origin }
  const passes = rechecked.length === 0 ? {} : { plan_check: rechecked.map(lane => lane.number) }
  const waits = held.length === 0 ? {} : { staffing: held.map(lane => lane.number) }
  return print({ changed, ...origins, ...passes, ...endedOf(ended), ...waits })
}

/**
 * Checks each code repository whose path the change moves against its open lanes, and answers the origin URL of each
 * new checkout by the name of the repository. A repository that no open lane names gets the checks too, since a lane
 * can open on it next.
 */
async function checkCodeMoves(
  locked: Locked,
  project: Project,
  lanes: readonly LaneRef[],
  changed: readonly string[],
): Promise<Record<string, string | null>> {
  // Entries and not assignments, since a name such as __proto__ would set the prototype of a mapping.
  const origins: Array<[string, string | null]> = []
  for (const code of project.profile.code) {
    if (!changed.includes(`code.${code.name}.path`)) continue
    const reach = `the change of the path of ${code.name} reaches each open lane on it, so the call changed nothing`
    const open: Array<{ lane: LaneRef; state: State }> = []
    for (const lane of lanes) {
      if (lane.file.code !== code.name) continue
      const state = await readState(locked, lane, reach)
      if (state.closed === undefined) open.push({ lane, state })
    }
    origins.push([code.name, await checkCodeMove(locked, code, codePathOf(project, code), open)])
  }
  return Object.fromEntries(origins)
}

/** The ledger of the product that the input names for this one call, which selects nothing. */
async function namedLedger(ports: Ports, input: Input): Promise<Ledger> {
  const { product } = await productRepository(ports, input, 'profile_set')
  const ledger = await ledgerOf(ports, product)
  if (ledger === undefined) throw noProfile(product)
  return ledger
}

function noProfile(product: string): Refusal {
  return new Refusal(
    `The product repository ${product} holds no profile in ${PROFILE_PATH}.`,
    'Set the project up with project_init through the skill pipeline:init.',
  )
}

/** The profile on record with the keys of the call applied, for checkProfile to check. */
function patched(
  before: Record<string, unknown>,
  input: Input,
  product: string,
  codeRemove: readonly string[],
  seatsRemove: readonly string[],
): Record<string, unknown> {
  // No input gives the name back, so a profile that lost it takes the name that project_init gives.
  const profile: Record<string, unknown> = { project: projectNameOf(product), ...before }
  if (input['first_lane'] !== undefined) {
    profile['lanes'] = mergeMapping(before['lanes'], { first: input['first_lane'] }, 'lanes')
  }
  // A key that the call leaves out stays as it stands, so a value that fails the check stays for the check to name.
  if (input['code'] !== undefined || codeRemove.length > 0) {
    const required = rowFields('code').filter(field => field !== 'name').sort()
    profile['code'] = patchRows(listOf<{ name: string }>(before['code']), input['code'], codeRemove, CODE, required)
  }
  if (input['seats'] !== undefined || seatsRemove.length > 0) {
    const required = rowFields('seats').filter(field => field !== 'name').sort()
    profile['seats'] = patchRows(
      listOf<{ name: string }>(before['seats']),
      input['seats'],
      seatsRemove,
      SEATS,
      required,
    )
  }
  for (const key of ['gates', 'landing']) {
    const patch = input[key]
    if (patch !== undefined) profile[key] = mergeMapping(before[key], patch as Record<string, unknown>, key)
  }
  if (input['staffing'] !== undefined) {
    profile['staffing'] = staffingOf(before['staffing'], input['staffing'] as Record<string, unknown>)
  }
  const mark = clearableTextOf(input, 'owner_mark')
  if (mark === null) delete profile['owner_mark']
  else if (mark !== undefined) profile['owner_mark'] = mark
  return profile
}

function staffingOf(before: unknown, patch: Record<string, unknown>): Record<string, unknown> {
  const { fable_models, fable_models_add, fable_models_remove, ...rest } = patch
  if (fable_models !== undefined) {
    throw new Refusal(
      'The input staffing.fable_models would replace the whole list of the Fable-type model patterns, and ' +
        'profile_set changes it by entry.',
      'Call again with staffing.fable_models_add and staffing.fable_models_remove.',
    )
  }
  const add = namesOf(fable_models_add, 'staffing.fable_models_add')
  const remove = namesOf(fable_models_remove, 'staffing.fable_models_remove')
  const staffing = mergeMapping(before, rest, 'staffing')
  if (add.length === 0 && remove.length === 0) return staffing
  const patterns = listOf<string>(staffing['fable_models'])
  return { ...staffing, fable_models: addRemove(patterns, add, remove, FABLE_MODELS) }
}

function listOf<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

// An open lane finds its code repository in the profile by its name. A lane whose state does not read may still be
// open, so the call refuses it too, with the refusal that names the file that does not read.
async function checkOpenLanes(locked: Locked, lanes: readonly LaneRef[], codeRemove: readonly string[]): Promise<void> {
  for (const lane of lanes) {
    if (!codeRemove.includes(lane.file.code)) continue
    const reach =
      `the call removes the code repository ${lane.file.code}, which the lane may still name, so the call changed ` +
      'nothing'
    const state = await readState(locked, lane, reach)
    if (state.closed !== undefined) continue
    throw new Refusal(
      `The open lane ${numberText(lane.number)} names the code repository ${lane.file.code}, so the profile keeps it.`,
      `Close the lane first, or call again without ${lane.file.code} in code_remove.`,
    )
  }
}

function isReadByPlanCheck(path: string): boolean {
  return PLAN_CHECK_READS.some(key => touches(path, key))
}

// A changed path can lie under a key, or above it when the record held no mapping there.
function touches(path: string, key: string): boolean {
  return `${path}.`.startsWith(`${key}.`) || `${key}.`.startsWith(`${path}.`)
}

/**
 * Changes the state of each open lane that the change of the profile reaches, with one journal line per lane, and
 * answers the lanes that it wrote. With `isReread` it takes back the pass of plan_check of each lane that holds one,
 * since plan_check held each task to the detail of its implementer under the staffing and checked the tasks against the
 * full gate of the profile that it read. With `isRestaffed` it ends the prepared task runs of each lane and takes the
 * plan digest off each claim that reads as starting, as staffing_apply does for another option. It also estimates the
 * applied option of each lane again under the changed profile, and a lane whose estimate is now above the fable_limit
 * and, for a staffing with the owner's words, also above the estimate that the words approved waits for the owner's
 * words, since the words on record approved the option at that estimate. A change of gates.full reaches no brief and no
 * model, so it ends no run. A change with `isReread` or `isRestaffed` refuses a lane whose state does not read, since a
 * skipped lane would keep the pass and the runs that the change takes back. Under the lock that profile_set holds, no
 * session is opening that lane, so the fault lies in the file.
 */
async function changeOpenLanes(
  locked: Locked,
  project: Project,
  lanes: readonly LaneRef[],
  isReread: boolean,
  isRestaffed: boolean,
): Promise<{ rechecked: LaneRef[]; ended: string[]; held: LaneRef[]; written: LaneRef[] }> {
  const rechecked: LaneRef[] = []
  const ended: string[] = []
  const held: LaneRef[] = []
  const written: LaneRef[] = []
  if (!isReread && !isRestaffed) return { rechecked, ended, held, written }
  const taken = isRestaffed ? 'the pass of plan_check, the prepared runs and the staffing' : 'the pass of plan_check'
  const reach = `the change reaches ${taken} of each open lane, so the call changed nothing`
  // The loop and the mean use of the roles that staffingUnder computes share one read of each state. A read can be
  // older than the write of its lane by this loop, but the means count the closed lanes alone, and the loop writes no
  // closed lane.
  const reads = new Map<number, Promise<State>>()
  const stateOf = (lane: LaneRef): Promise<State> => {
    const read = reads.get(lane.number) ?? readState(locked, lane)
    reads.set(lane.number, read)
    return read
  }
  const staffingOfLane = staffingUnder(locked, project, stateOf)
  for (const lane of lanes) {
    const state = await stateOf(lane).catch((error: unknown) => {
      throw unreadableLane(lane.number, STATE, error, reach)
    })
    if (state.closed !== undefined) continue
    const isTaken = isReread && state.plan_checked !== undefined
    const end = restaffedState(state, isRestaffed, isTaken)
    const applied = isRestaffed && state.staffing?.state === 'applied' ? state.staffing : undefined
    const staffing = applied === undefined ? undefined : await staffingOfLane(lane, applied)
    const isHeld = staffing?.state === 'waiting'
    if (!isTaken && end.ended.length === 0 && end.unpinned.length === 0 && !isHeld) continue
    if (isHeld) end.state.staffing = staffing
    await writeState(locked, lane, end.state)
    // The line of a hold takes the event of the lines of staffing_propose and staffing_apply, so a reader of the
    // journal finds each change of the staffing under one event.
    const line: Record<string, unknown> = isHeld
      ? { event: 'staffing', state: 'waiting', option: staffing.option, estimate: staffing.estimate, reason: HELD }
      : { event: 'profile' }
    if (isTaken) line['plan_check'] = RECHECK
    await journal(locked, lane, { ...line, ...endedOf(end.ended) })
    if (isTaken) rechecked.push(lane)
    if (isHeld) held.push(lane)
    ended.push(...end.ended)
    written.push(lane)
  }
  return { rechecked, ended, held, written }
}
