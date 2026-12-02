import { withRecords, writeAndCommit } from './commit'
import type { Locked } from './lock'
import { addRemove, changedPaths, namesOf, patchRows } from './patch'
import type { Call, Input, Ports } from './ports'
import type { Project } from './project'
import { laneFolderOf, numberText, readYaml, STATE, unreadableLane, writeYaml } from './records'
import { Refusal } from './refusal'
import { changeItem, isTakeable, type ItemChange, loadHeads, writeIndex } from './registry'
import { checkInputNames, checkName, clearableTextOf, isMapping, isText, NAME } from './schema'
import type { PrepFile } from './types'
import { print } from './yaml'

export const PREP_STATES: ReadonlyArray<PrepFile['state']> = [
  'collect',
  'handed-over',
  'index',
  'parked',
  'rule',
  'scope',
  'walk',
]

// A new row of a patch can leave the lane out.
type Row = { name: string; handover: string; lane?: number | null }

const INPUTS = ['lanes', 'lanes_remove', 'name', 'next', 'scope_add', 'scope_remove', 'state']

// Relative to the product repository, as writeAndCommit takes it.
const PREPS = 'pipeline/preps'

/** The folder of a prep, relative to the product repository. */
function prepFolder(name: string): string {
  return `${PREPS}/${name}`
}

/** The folder of a prep under the product repository of `project`. */
export function prepPath(project: Project, name: string): string {
  return `${project.product}/${prepFolder(name)}`
}

function prepFile(name: string): string {
  return `${prepFolder(name)}/prep.yaml`
}

/** Refuses a prep name of digits alone, which the scope of a reference reads as the number of a lane. */
export function checkPrepName(name: string): void {
  if (/^\d+$/.test(name)) {
    throw new Refusal(
      `The name of the prep ${name} reads as a lane number in a reference.`,
      'Give the prep a name with a letter in it.',
    )
  }
}

export async function loadPrep(ports: Ports, project: Project, name: string): Promise<PrepFile | undefined> {
  // A name with a slash or `..` would read a file outside the folder of the preps.
  if (!NAME.test(name)) return undefined
  return (await readYaml(ports, `${project.product}/${prepFile(name)}`)) as PrepFile | undefined
}

export async function prepOf(ports: Ports, project: Project, name: string): Promise<PrepFile> {
  const file = await loadPrep(ports, project, name)
  if (file === undefined) {
    throw new Refusal(`The project holds no prep ${name}.`, `Find the name in ${PREPS}/ and call again.`)
  }
  return file
}

/** Each prep of the project, in the order of the names. */
export async function prepsOf(ports: Ports, project: Project): Promise<PrepFile[]> {
  const preps: PrepFile[] = []
  for (const name of await ports.files.list(`${project.product}/${PREPS}`)) {
    const file = await loadPrep(ports, project, name)
    if (file !== undefined) preps.push(file)
  }
  return preps
}

/**
 * Changes the file of a prep outside a commit point, with no commit, and answers the value that `change` hands back
 * beside the file. The read and the write hold the lock, because the session that opens a lane of the prep writes the
 * same file through `linkLane`. A caller that holds the lock already writes the file itself. `change` gets the ports of
 * the lock, so that a decision on the profile can read it under the lock.
 */
export async function changePrepWith<T>(
  ports: Ports,
  project: Project,
  name: string,
  change: (file: PrepFile, locked: Locked) => { file: PrepFile; value: T } | Promise<{ file: PrepFile; value: T }>,
): Promise<T> {
  return withRecords(ports, project, async locked => {
    const { file, value } = await change(await prepOf(ports, project, name), locked)
    await writeYaml(ports, `${project.product}/${prepFile(name)}`, file)
    return value
  })
}

export async function changePrep(
  ports: Ports,
  project: Project,
  name: string,
  change: (file: PrepFile) => PrepFile | Promise<PrepFile>,
): Promise<void> {
  await changePrepWith(ports, project, name, async file => ({ file: await change(file), value: undefined }))
}

export async function setPrep(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const name = input['name'] as string
  checkName(name)
  checkPrepName(name)
  checkInputs(input, name)
  const state = input['state'] as PrepFile['state'] | undefined
  const add = namesOf(input['scope_add'], 'scope_add')
  const remove = namesOf(input['scope_remove'], 'scope_remove')
  const next = clearableTextOf(input, 'next')

  return writeAndCommit(ports, project, async ports => {
    const earlier = await loadPrep(ports, project, name)
    const before = earlier?.scope ?? []
    const scope = addRemove(before, add, remove, { what: `the scope of ${name}`, input: 'scope' })
    const lanes = lanesOf(earlier, input, name)
    const paths = [prepFolder(name)]
    if (add.length > 0 || remove.length > 0) paths.push(...(await moveScope(ports, project, name, before, scope)))
    const prep: PrepFile = {
      // The file also holds the dispatches and the usage of the prep, which other operations write.
      ...earlier,
      prep: name,
      state: state ?? earlier?.state ?? 'collect',
      scope,
      lanes,
      next: next === undefined ? (earlier?.next ?? null) : next,
    }
    await writeYaml(ports, `${project.product}/${prepFile(name)}`, prep)
    return {
      paths: [...new Set(paths)],
      subject: earlier === undefined ? `Start prep ${name}` : `Change prep ${name}`,
      answer: print({ prep: name, changed: changedPaths(withoutRuns(earlier ?? {}), withoutRuns(prep)) }),
    }
  })
}

function checkInputs(input: Input, name: string): void {
  if (input['scope'] !== undefined) {
    throw new Refusal(
      `The input scope would replace the whole scope of ${name}, and prep_set changes it by entry.`,
      'Call again with scope_add and scope_remove.',
    )
  }
  checkInputNames(input, 'prep_set', INPUTS)
}

// The dispatches and the usage grow with each run of the prep, so the answer leaves them out.
function withoutRuns(file: Partial<PrepFile>): Partial<PrepFile> {
  const { dispatches, usage, ...rest } = file
  return rest
}

/**
 * Writes the number of a lane into the row of the prep's `lanes` with the lane's name, with no lock and no commit, and
 * answers the changed path relative to the product repository.
 */
export async function linkLane(
  ports: Ports,
  project: Project,
  prep: string,
  name: string,
  lane: number,
): Promise<string[]> {
  const file = await prepOf(ports, project, prep)
  if (!file.lanes.some(row => row.name === name)) {
    throw new Refusal(
      `The prep ${prep} hands over no lane named ${name}.`,
      'Add the lane to the lanes of the prep with prep_set, or open the lane under the name of its row.',
    )
  }
  const path = prepFile(prep)
  const lanes = file.lanes.map(row => (row.name === name ? { ...row, lane } : row))
  await writeYaml(ports, `${project.product}/${path}`, { ...file, lanes })
  return [path]
}

async function moveScope(
  locked: Locked,
  project: Project,
  name: string,
  before: readonly string[],
  after: readonly string[],
): Promise<string[]> {
  const heads = new Map((await loadHeads(locked, project)).map(head => [head.id, head]))
  const entering = after.filter(id => !before.includes(id))
  // An item of the scope can close, so an id that scope_add names and the scope holds already gets no check.
  for (const id of entering) {
    const state = heads.get(id)?.state
    if (!isTakeable(state)) {
      throw new Refusal(
        state === undefined
          ? `The register holds no item ${id}.`
          : `The register holds ${id} as ${state}, and a scope takes open and assigned items.`,
        `Call again without ${id} in scope_add.`,
      )
    }
  }

  const paths: string[] = []
  for (const id of entering) {
    const change: ItemChange = { note: `scope of ${name}`, state: 'assigned', target: { prep: name } }
    const written = await changeItem(locked, project, id, change)
    heads.set(written.id, written.head)
    paths.push(...written.paths)
  }
  // The loop writes register items alone, so the answer for a lane holds for the whole call.
  const openLanes = new Map<number, boolean>()
  for (const id of before.filter(id => !after.includes(id))) {
    const head = heads.get(id)
    // An item that a lane closed or that another target took over since it entered keeps its state.
    if (head?.state !== 'assigned' || head.target.prep !== name) continue
    // An item that an open lane holds stays assigned, so that it does not read as open while the lane works on it. A
    // lane that closed or is gone can no longer take the item up, so the item opens with no target.
    const lane = head.target.lane
    if (lane !== null && !openLanes.has(lane)) openLanes.set(lane, await isLaneOpen(locked, project, lane))
    const isHeld = lane !== null && openLanes.get(lane) === true
    const note = `left the scope of ${name}`
    const change: ItemChange = isHeld
      ? { note, state: head.state, target: { prep: null } }
      : { note, state: 'open', target: { prep: null, lane: null } }
    const written = await changeItem(locked, project, id, change)
    heads.set(written.id, written.head)
    paths.push(...written.paths)
  }
  // A set of a key keeps its place in the map, so the heads stay in the order that loadHeads read them.
  if (paths.length > 0) paths.push(await writeIndex(locked, project, [...heads.values()]))
  return paths
}

// lanes.ts imports this module, so the state of the lane is read through the files, as readState reads it there. No
// session is half way through lane_open while this call holds the lock, so a state that does not read is a fault of the
// file.
async function isLaneOpen(locked: Locked, project: Project, number: number): Promise<boolean> {
  const folder = await laneFolderOf(locked, project.product, number)
  if (folder === undefined) return false
  const reach = 'the item may still belong to that lane'
  const state = await readYaml(locked, `${folder}/${STATE}`).catch((error: unknown) => {
    throw unreadableLane(number, STATE, error, reach)
  })
  if (!isMapping(state)) throw unreadableLane(number, STATE, `The lane ${numberText(number)} has no ${STATE}.`, reach)
  return state['closed'] === undefined
}

// The schema check of the adapter stops at the top level of an input, so the fields of a row are checked here.
function lanesOf(earlier: PrepFile | undefined, input: Input, prep: string): PrepFile['lanes'] {
  const named = { what: `the lanes of ${prep}`, input: 'lanes' }
  const remove = namesOf(input['lanes_remove'], 'lanes_remove')
  const rows = patchRows<Row>(earlier?.lanes ?? [], input['lanes'], remove, named, ['handover'])
  // patchRows has refused a lanes input that is no list of mappings.
  for (const row of (input['lanes'] ?? []) as Record<string, unknown>[]) checkLaneRow(row)
  return rows.map(({ name, handover, lane }) => ({ name, handover, lane: lane ?? null }))
}

function checkLaneRow(row: Record<string, unknown>): void {
  const { name, handover, lane, ...rest } = row
  const isName = typeof name === 'string' && NAME.test(name)
  const isHandover = handover === undefined || isText(handover)
  const isLane = lane === undefined || lane === null || Number.isInteger(lane)
  if (!isName || !isHandover || !isLane || Object.keys(rest).length > 0) {
    throw new Refusal(
      `The lane row ${JSON.stringify(row)} does not fit, and a row takes a name, a handover file and a lane number.`,
      'Call again with rows of name, handover and lane, where a row of a name on record can leave out the others.',
    )
  }
}
