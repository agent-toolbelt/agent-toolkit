import { writeAndCommit } from './commit'
import { withLock } from './lock'
import type { Call, Input, Ports } from './ports'
import type { Project } from './project'
import { LANES, numberOfLane, readYaml, STATE, writeYaml } from './records'
import { Refusal } from './refusal'
import { changeItem, isTakeable, type ItemChange, loadHeads, writeIndex } from './registry'
import { checkName, isMapping, isText, NAME, textOf } from './schema'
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

type Row = { name: string; handover: string; lane?: number | null }

// Relative to the product repository, as writeAndCommit takes it.
const PREPS = 'pipeline/preps'

/** The folder of a prep, relative to the product repository. */
export function prepFolder(name: string): string {
  return `${PREPS}/${name}`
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
 * Changes the file of a prep outside a commit point, with no commit. The read and the write hold the lock, because the
 * session that opens a lane of the prep writes the same file through `linkLane`. A caller that holds the lock already
 * writes the file itself.
 */
export async function changePrep(
  ports: Ports,
  project: Project,
  name: string,
  change: (file: PrepFile) => PrepFile,
): Promise<PrepFile> {
  return withLock(ports, project.gitDir, async () => {
    const changed = change(await prepOf(ports, project, name))
    await writeYaml(ports, `${project.product}/${prepFile(name)}`, changed)
    return changed
  })
}

export async function setPrep(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const name = input['name'] as string
  checkName(name)
  checkPrepName(name)
  const state = input['state'] as PrepFile['state'] | undefined
  const scope = input['scope'] === undefined ? undefined : idsOf(input['scope'])
  const rows = input['lanes'] === undefined ? undefined : rowsOf(input['lanes'])
  // The schema takes next as a string alone, so a blank next is the one way for a call to clear the step.
  const next = input['next'] === undefined ? undefined : (textOf(input, 'next') ?? null)

  return writeAndCommit(ports, project.gitDir, project.product, async ports => {
    const earlier = await loadPrep(ports, project, name)
    const before = earlier?.scope ?? []
    const paths = [prepFolder(name)]
    if (scope !== undefined) paths.push(...(await moveScope(ports, project, name, before, scope)))
    const numberOf = (row: Row): number | null =>
      row.lane !== undefined ? row.lane : (earlier?.lanes.find(entry => entry.name === row.name)?.lane ?? null)
    const prep: PrepFile = {
      // The file also holds the dispatches and the usage of the prep, which other operations write.
      ...earlier,
      prep: name,
      state: state ?? earlier?.state ?? 'collect',
      scope: scope ?? before,
      lanes: rows === undefined ? (earlier?.lanes ?? []) : rows.map(row => ({ ...row, lane: numberOf(row) })),
      next: next === undefined ? (earlier?.next ?? null) : next,
    }
    await writeYaml(ports, `${project.product}/${prepFile(name)}`, prep)
    return {
      paths: [...new Set(paths)],
      subject: earlier === undefined ? `Start prep ${name}` : `Change prep ${name}`,
      answer: print(prep),
    }
  })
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
  ports: Ports,
  project: Project,
  name: string,
  before: readonly string[],
  after: readonly string[],
): Promise<string[]> {
  const heads = new Map((await loadHeads(ports, project)).map(head => [head.id, head]))
  const entering = after.filter(id => !before.includes(id))
  // An item of the scope can close, so a call that repeats the scope checks the ids that enter it alone.
  for (const id of entering) {
    const state = heads.get(id)?.state
    if (!isTakeable(state)) {
      throw new Refusal(
        state === undefined
          ? `The register holds no item ${id}.`
          : `The register holds ${id} as ${state}, and a scope takes open and assigned items.`,
        `Call again with a scope without ${id}.`,
      )
    }
  }

  const paths: string[] = []
  for (const id of entering) {
    const change: ItemChange = { note: `scope of ${name}`, state: 'assigned', target: { prep: name } }
    paths.push(...(await changeItem(ports, project, id, change)).paths)
  }
  // The loop writes register items alone, so the answer for a lane holds for the whole call.
  const openLanes = new Map<number, boolean>()
  for (const id of before.filter(id => !after.includes(id))) {
    const head = heads.get(id)
    // An item that a lane closed or that another target took over since it entered keeps its state.
    if (head?.state !== 'assigned' || head.target.prep !== name) continue
    // An item that an open lane holds stays assigned, so that it does not read as open while the lane works on it. A
    // lane that closed or does not read can no longer take the item up, so the item opens with no target.
    const lane = head.target.lane
    if (lane !== null && !openLanes.has(lane)) openLanes.set(lane, await isLaneOpen(ports, project, lane))
    const isHeld = lane !== null && openLanes.get(lane) === true
    const note = `left the scope of ${name}`
    const change: ItemChange = isHeld
      ? { note, state: head.state, target: { prep: null } }
      : { note, state: 'open', target: { prep: null, lane: null } }
    paths.push(...(await changeItem(ports, project, id, change)).paths)
  }
  if (paths.length > 0) paths.push(await writeIndex(ports, project))
  return paths
}

// lanes.ts imports this module, so the lane is found and read through the files, as laneOf and readState find and read
// it there.
async function isLaneOpen(ports: Ports, project: Project, number: number): Promise<boolean> {
  const lanes = `${project.product}/${LANES}`
  const name = (await ports.files.list(lanes)).find(entry => numberOfLane(entry) === number)
  if (name === undefined) return false
  const state = await readYaml(ports, `${lanes}/${name}/${STATE}`).catch(() => undefined)
  return isMapping(state) && state['closed'] === undefined
}

function idsOf(value: unknown): string[] {
  const ids = value as unknown[]
  const fault = ids.find(id => typeof id !== 'string')
  if (fault !== undefined) {
    throw new Refusal(`The scope holds ${JSON.stringify(fault)}, which is no register id.`, 'Call again with ids.')
  }
  return [...new Set(ids as string[])]
}

// The schema check of the adapter stops at the top level of an input, so the keys of a row are checked here.
function rowsOf(value: unknown): Row[] {
  const rows = (value as unknown[]).map(row => {
    const fields: Record<string, unknown> = isMapping(row) ? row : {}
    const { name, handover, lane, ...rest } = fields
    const isName = typeof name === 'string' && NAME.test(name)
    const isHandover = isText(handover)
    const isLane = lane === undefined || lane === null || Number.isInteger(lane)
    if (!isName || !isHandover || !isLane || Object.keys(rest).length > 0) {
      throw new Refusal(
        `The lane row ${JSON.stringify(row)} does not fit, and a row takes a name, a handover file and a lane number.`,
        'Call again with rows of name, handover and lane, where the lane can be left out.',
      )
    }
    return { name, handover, lane: lane as number | null | undefined }
  })
  // linkLane writes the number of a lane into each row of its name, so two rows of one name would get one number.
  const repeated = rows.find((row, at) => rows.findIndex(other => other.name === row.name) !== at)
  if (repeated !== undefined) {
    throw new Refusal(`The lanes name ${repeated.name} twice.`, 'Call again with one row for each lane name.')
  }
  return rows
}
