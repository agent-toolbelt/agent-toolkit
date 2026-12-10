import { withRecords } from './commit'
import { journal, type LaneRef, laneOf, openState, readJournal, taskRow, writeState } from './lanes'
import { leased } from './lease'
import type { Locked } from './lock'
import type { Call, Input, Ports } from './ports'
import { prepOf, prepPath } from './preps'
import type { Project } from './project'
import { appendLine, nextId, numberText, readList, stamp } from './records'
import { Refusal } from './refusal'
import { laneOrPrep, neededText, textOf } from './schema'
import { print } from './yaml'

/** A line of `rulings.yaml` of a lane or a prep. */
export type Ruling = {
  id: string
  at: string
  by: 'controller' | 'owner'
  text: string
  reason?: string
  words?: string
  task?: number
  eye?: boolean
  revises?: string
}

export const RULERS: ReadonlyArray<Ruling['by']> = ['controller', 'owner']

type Home = { file: string; label: string; lane?: LaneRef }

export async function loadRulings(ports: Ports, path: string): Promise<Ruling[]> {
  return readList<Ruling>(ports, path, 'rulings')
}

export function rulingsFile(lane: LaneRef): string {
  return `${lane.folder}/ledger/rulings.yaml`
}

export function prepRulingsFile(project: Project, name: string): string {
  return `${prepPath(project, name)}/rulings.yaml`
}

export function rulingLine(ruling: Ruling): string {
  return `${ruling.id}: ${ruling.text}`
}

/** The rulings that no later ruling revises. */
export function unrevised(rulings: readonly Ruling[]): Ruling[] {
  const revised = new Set(rulings.flatMap(ruling => (ruling.revises === undefined ? [] : [ruling.revises])))
  return rulings.filter(ruling => !revised.has(ruling.id))
}

export function inForce(rulings: readonly Ruling[], task: number | undefined): Ruling[] {
  return unrevised(rulings).filter(ruling => ruling.task === undefined || ruling.task === task)
}

/** The line of a ruling in the brief of a run with no task, which names the task of a ruling for one. */
export function rulingLineWithTask(ruling: Ruling): string {
  return ruling.task === undefined ? rulingLine(ruling) : `${ruling.id} (task ${ruling.task}): ${ruling.text}`
}

/** Whether a ruling for `task` itself is in force, which lets a dropped dependency of the task count as complete. */
export function hasTaskRuling(rulings: readonly Ruling[], task: number): boolean {
  return taskRuling(rulings, task) !== undefined
}

export function taskRuling(rulings: readonly Ruling[], task: number): Ruling | undefined {
  return inForce(rulings, task).find(ruling => ruling.task === task)
}

export function eyeLines(rulings: readonly Ruling[]): string[] {
  return rulings.filter(ruling => ruling.eye === true).map(rulingLine)
}

/**
 * The rulings and the journal lines of the lane that carry the mark for the owner's eye, with the whole journal for the
 * sums of its use. It writes nothing, because a lane that closed still answers them and takes no write but the count of
 * its closing turn.
 */
export async function markedForTheEye(
  locked: Locked,
  lane: LaneRef,
): Promise<{ rulings: Ruling[]; lines: Array<Record<string, unknown>>; journal: Array<Record<string, unknown>> }> {
  const rulings = (await loadRulings(locked, rulingsFile(lane))).filter(ruling => ruling.eye === true)
  const journal = await readJournal(locked, lane)
  const lines = journal.filter(line => line['eye'] === true)
  return { rulings, lines, journal }
}

/** The entries of the lane for the owner's eye in the keys of the answer of `status`, with the whole journal. */
export async function forTheEye(
  locked: Locked,
  lane: LaneRef,
): Promise<{
  marks: { eye: string[]; eye_journal: Array<Record<string, unknown>> }
  journal: Array<Record<string, unknown>>
}> {
  const { rulings, lines, journal } = await markedForTheEye(locked, lane)
  return { marks: { eye: rulings.map(rulingLine), eye_journal: lines }, journal }
}

export async function addRuling(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const by = input['by'] as Ruling['by']
  const reason = textOf(input, 'reason')
  const words = textOf(input, 'words')
  const revises = textOf(input, 'revises')
  const task = input['task'] as number | undefined
  if (by === 'owner' && words === undefined) {
    throw new Refusal("An owner's ruling needs the owner's words as typed.", 'Call again with words.')
  }
  if (by === 'controller' && reason === undefined) {
    throw new Refusal("A controller's ruling needs its reason.", 'Call again with reason.')
  }
  const home = await homeOf(ports, project, input)
  const lane = home.lane
  if (task !== undefined && lane === undefined) {
    throw new Refusal(`The ${home.label} has no tasks, so its ruling takes no task.`, 'Call again without task.')
  }

  // Under the lock, so that two sessions that add a ruling at the same moment cannot take the same id.
  return withRecords(ports, project, async locked => {
    const read = lane === undefined ? undefined : await openState(locked, lane)
    const state =
      lane === undefined || read === undefined ? undefined : await leased(locked, project.product, call, lane, read)
    const text = neededText(input, 'text', 'A ruling')
    const rulings = await loadRulings(locked, home.file)
    if (revises !== undefined && !rulings.some(ruling => ruling.id === revises)) {
      throw new Refusal(
        `The ${home.label} has no ruling ${revises} to revise.`,
        `Call again with the id of a ruling in ${home.file}.`,
      )
    }
    const row = state !== undefined && lane !== undefined && task !== undefined ? taskRow(state, lane, task) : undefined

    const id = nextId(rulings.map(ruling => ruling.id), lane === undefined ? 'P-' : 'K-', 3, 1)
    const ruling: Ruling = {
      id,
      at: stamp(await locked.clock.now()),
      by,
      ...(task === undefined ? {} : { task }),
      text,
      ...(reason === undefined ? {} : { reason }),
      ...(words === undefined ? {} : { words }),
      ...(input['eye'] === true ? { eye: true } : {}),
      ...(revises === undefined ? {} : { revises }),
    }
    await appendLine(locked, home.file, ruling)
    if (lane !== undefined && state !== undefined) {
      const next =
        task === undefined || row === undefined
          ? state
          : { ...state, tasks: { ...state.tasks, [task]: { ...row, ruled_round: row.round } } }
      if (next !== read) await writeState(locked, lane, next)
      await journal(locked, lane, { event: 'ruling', id })
    }
    return print({ id })
  })
}

async function homeOf(ports: Ports, project: Project, input: Input): Promise<Home> {
  const holder = laneOrPrep(input, 'ruling')
  if ('lane' in holder) {
    const lane = await laneOf(ports, project, holder.lane)
    const label = `lane ${numberText(lane.number)}`
    return { file: rulingsFile(lane), label, lane }
  }
  const { prep } = holder
  await prepOf(ports, project, prep)
  return { file: prepRulingsFile(project, prep), label: `prep ${prep}` }
}
