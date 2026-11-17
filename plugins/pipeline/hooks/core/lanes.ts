import { gitDirOf, writeAndCommit } from './commit'
import type { Call, Input, Ports } from './ports'
import { linkLane } from './preps'
import { bind, type Project } from './project'
import { appendLine, nextId, numberText, readYaml, stamp, writeText, writeYaml } from './records'
import { Refusal } from './refusal'
import { checkName, pathOfInput, textOf } from './schema'
import { loadStages, needsReason, stageList, stagesOf } from './stages'
import type { InboxEntry, LaneFile, LaneItem, State } from './types'
import { print, printLine } from './yaml'

/** A lane with its absolute folder and the keys of its `lane.yaml`. */
export type LaneRef = { number: number; folder: string; file: LaneFile }

export const LANE_KINDS: ReadonlyArray<LaneFile['kind']> = ['hotfix', 'plan']

// Relative to the product repository, as writeAndCommit takes them.
const LANES = 'pipeline/lanes'
const STATE = 'ledger/state.yaml'
const JOURNAL = 'ledger/journal.yaml'
/** The folder of the notes that other lanes and preps send, relative to the folder of a lane. */
export const INBOX = 'ledger/inbox'
export const NOTE = '.yaml'
const ITEMS = 'ledger/open-items.yaml'
/** The folder of a lane's worktree that holds the untracked copies of its spec and plan for review point 1. */
export const REVIEW_COPIES = 'pipeline-review'
/** The files of a lane's folder that review point 1 copies into `REVIEW_COPIES`, under the same names. */
export const REVIEWED = ['spec.md', 'plan.md']

export async function laneOf(ports: Ports, project: Project, number: number): Promise<LaneRef> {
  const lanes = `${project.product}/${LANES}`
  const name = (await ports.files.list(lanes)).find(entry => Number(/^(\d+)-/.exec(entry)?.[1]) === number)
  const file = name === undefined ? undefined : await readYaml(ports, `${lanes}/${name}/lane.yaml`)
  if (name === undefined || file === undefined) {
    throw new Refusal(
      `The project holds no lane ${numberText(number)}.`,
      `Find the number in ${LANES}/ and call again.`,
    )
  }
  return { number, folder: `${lanes}/${name}`, file: file as LaneFile }
}

/** Each lane of the project, open or closed. */
export async function lanesOf(ports: Ports, project: Project): Promise<LaneRef[]> {
  const lanes = `${project.product}/${LANES}`
  const found: LaneRef[] = []
  for (const name of await ports.files.list(lanes)) {
    const number = /^(\d+)-/.exec(name)?.[1]
    const file = number === undefined ? undefined : await readYaml(ports, `${lanes}/${name}/lane.yaml`)
    if (file !== undefined) found.push({ number: Number(number), folder: `${lanes}/${name}`, file: file as LaneFile })
  }
  return found
}

export async function readState(ports: Ports, lane: LaneRef): Promise<State> {
  const state = await readYaml(ports, `${lane.folder}/${STATE}`)
  if (typeof state !== 'object' || state === null) {
    throw new Error(`The lane ${numberText(lane.number)} has no ${STATE}.`)
  }
  return state as State
}

export async function writeState(ports: Ports, lane: LaneRef, state: State): Promise<void> {
  await writeYaml(ports, `${lane.folder}/${STATE}`, state)
}

export async function journal(ports: Ports, lane: LaneRef, entry: Record<string, unknown>): Promise<void> {
  await appendLine(ports, `${lane.folder}/${JOURNAL}`, { at: stamp(await ports.clock.now()), ...entry })
}

export async function readLaneItems(ports: Ports, lane: LaneRef): Promise<LaneItem[]> {
  const path = `${lane.folder}/${ITEMS}`
  const items = await readYaml(ports, path)
  if (items === undefined || items === null) return []
  if (!Array.isArray(items)) throw new Error(`The file ${path} holds no list of lane items.`)
  return items as LaneItem[]
}

// One flow mapping per line, as in the journal, so that the change of one item is one changed line of the diff.
export async function writeLaneItems(ports: Ports, lane: LaneRef, items: readonly LaneItem[]): Promise<void> {
  const text = items.length === 0 ? '[]\n' : items.map(item => `- ${printLine(item)}\n`).join('')
  await writeText(ports, `${lane.folder}/${ITEMS}`, text)
}

/**
 * Answers the notes of the lane's inbox that the lane has not seen, records them as seen and adds a journal line for
 * each, with no lock and no commit, so that a caller runs it inside its own lock and commits the folder of the lane.
 */
export async function takeNew(ports: Ports, lane: LaneRef): Promise<InboxEntry[]> {
  const state = await readState(ports, lane)
  const seen = state.inbox_seen ?? []
  const names = await unseenNotes(ports, lane, seen)
  if (names.length === 0) return []

  const entries: InboxEntry[] = []
  for (const name of names) {
    entries.push((await readYaml(ports, `${lane.folder}/${INBOX}/${name}`)) as InboxEntry)
    await journal(ports, lane, { event: 'inbox', file: name })
  }
  await writeState(ports, lane, { ...state, inbox_seen: [...seen, ...names] })
  return entries
}

/** The file names of the notes in the lane's inbox that `seen` lacks, in the order that they arrived. */
export async function unseenNotes(ports: Ports, lane: LaneRef, seen: readonly string[]): Promise<string[]> {
  // A write that failed before its mv leaves `<name>.yaml.tmp` beside the notes. The stems sort a name before its
  // `-2`, which a listing of the full names puts first.
  const stems = (await ports.files.list(`${lane.folder}/${INBOX}`))
    .filter(name => name.endsWith(NOTE))
    .map(name => name.slice(0, -NOTE.length))
  return stems
    .sort()
    .map(stem => `${stem}${NOTE}`)
    .filter(name => !seen.includes(name))
}

/**
 * Commits the lane's folder under the lock. A function that already holds the lock in `writeAndCommit` answers the
 * folder among its paths and does not call this, since a second take of the lock waits for the first.
 */
export async function commitLane(ports: Ports, project: Project, lane: LaneRef, subject: string): Promise<void> {
  await writeAndCommit(ports, project.gitDir, project.product, async () => ({
    paths: [pathOf(lane)],
    subject,
    answer: undefined,
  }))
}

export async function openLane(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const name = input['name'] as string
  const kind = input['kind'] as LaneFile['kind']
  const worktree = pathOfInput(input, 'worktree')
  if (!LANE_KINDS.includes(kind)) {
    throw new Refusal(`A lane has the kind hotfix or plan, and ${String(kind)} is neither.`, 'Call again with either.')
  }
  checkName(name)
  const code = project.profile.code.find(entry => entry.name === input['code'])
  if (code === undefined) {
    throw new Refusal(
      `The profile names no code repository ${String(input['code'])}.`,
      'Call again with the name of a code repository of pipeline/project.yaml.',
    )
  }
  const codeGitDir = await gitDirOf(ports, code.path)
  if (codeGitDir === undefined || (await gitDirOf(ports, worktree)) !== codeGitDir) {
    throw new Refusal(
      `The path ${worktree} is no worktree of the code repository ${code.name} at ${code.path}.`,
      `Call again with a worktree of ${code.path}.`,
    )
  }
  // A lane whose worktree lies below the top of its checkout fails review point 1.
  const top = (await ports.host.run(['git', '-C', worktree, 'rev-parse', '--show-toplevel'])).stdout.trim()
  if (top !== worktree) {
    throw new Refusal(`The path ${worktree} is not the top ${top} of its checkout.`, `Call again with ${top}.`)
  }
  const base = textOf(input, 'base') ?? (await mergeBase(ports, worktree, code.branch))
  const stages = stagesOf(await loadStages(ports), kind)
  const first = stages[0]
  if (first === undefined) throw new Error(`The kit holds no stage for a lane of the kind ${kind}.`)
  const prep = textOf(input, 'prep')

  const lane = await writeAndCommit(ports, project.gitDir, project.product, async ports => {
    const number = nextId(await ports.files.list(`${project.product}/${LANES}`), '', 3, project.profile.lanes.first)
    // Before the lane's files, so a prep that refuses the link leaves no folder of the lane behind.
    const linked = prep === undefined ? [] : await linkLane(ports, project, prep, name, Number(number))
    const file: LaneFile = {
      lane: Number(number),
      name,
      kind,
      prep: prep ?? null,
      code: code.name,
      base,
      worktree,
      branch: textOf(input, 'branch') ?? null,
    }
    const opened: LaneRef = { number: file.lane, folder: `${project.product}/${LANES}/${number}-${name}`, file }
    await writeYaml(ports, `${opened.folder}/lane.yaml`, file)
    const state = { stage: first.id, tasks: {}, dispatches: {}, usage: {}, checks: [], inbox_seen: [] }
    await writeState(ports, opened, state)
    await journal(ports, opened, { event: 'open' })
    return { paths: [pathOf(opened), ...linked], subject: `Open lane ${number} ${name}`, answer: opened }
  })

  await bind(ports, call, { lane: lane.number })
  return print({ lane: lane.number, folder: lane.folder, stages: stageList(stages) })
}

export async function moveStage(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const lane = await laneOf(ports, project, input['lane'] as number)
  const all = await loadStages(ports)
  const stages = stagesOf(all, lane.file.kind)
  const to = input['to'] as string
  const stage = stages.find(entry => entry.id === to)
  if (stage === undefined) {
    throw new Refusal(
      `A lane of the kind ${lane.file.kind} has no stage ${to}.`,
      `Call again with one of ${stages.map(entry => entry.id).join(', ')}.`,
    )
  }
  const reason = textOf(input, 'reason')

  return writeAndCommit(ports, project.gitDir, project.product, async ports => {
    const state = await readState(ports, lane)
    if (reason === undefined && needsReason(all, lane.file.kind, state.stage, to)) {
      throw new Refusal(
        `The move of lane ${numberText(lane.number)} from ${state.stage} to ${to} leaves the order of the stages.`,
        "Call again with reason, which the journal marks for the owner's eye.",
      )
    }
    // At each move, since seat_commands writes the copies at whatever stage it runs point 1. Inside the work, so a
    // removal that fails keeps the lane at its stage, and the next move tries it again.
    await removeReviewCopies(ports, lane)
    await writeState(ports, lane, { ...state, stage: to })
    const line: Record<string, unknown> = { event: 'stage', from: state.stage, to }
    if (reason !== undefined) Object.assign(line, { reason, eye: true })
    await journal(ports, lane, line)
    const inbox = await takeNew(ports, lane)
    return {
      paths: [pathOf(lane)],
      subject: `Move lane ${numberText(lane.number)} to ${to}`,
      answer: print({ stage: to, skill: stage.skill, stages: stageList(stages), inbox }),
    }
  })
}

/** The first path that the worktree's git tracks in `REVIEW_COPIES`, or undefined when it tracks none. */
export async function trackedReviewPath(ports: Ports, worktree: string): Promise<string | undefined> {
  const ran = await ports.host.run(['git', '-C', worktree, 'ls-files', '--', REVIEW_COPIES])
  if (ran.exitCode !== 0) throw new Error(`git ls-files in ${worktree} failed: ${ran.stderr.trim()}`)
  const first = ran.stdout.trim().split('\n')[0] ?? ''
  return first === '' ? undefined : first
}

// The worktree is the owner's code checkout, so the removal takes the copies by name and the folder only when it is
// empty, and another file in the folder stays. Point 1 writes nothing into a folder that git tracks a path in, so each
// file of such a folder belongs to the code repository and stays.
export async function removeReviewCopies(ports: Ports, lane: LaneRef): Promise<void> {
  const folder = `${lane.file.worktree}/${REVIEW_COPIES}`
  // With no folder there is nothing to remove, and a worktree that is gone after its landing has no git to ask.
  if (!(await ports.files.exists(folder))) return
  if ((await trackedReviewPath(ports, lane.file.worktree)) !== undefined) return
  const removed = await ports.host.run(['rm', '-f', ...REVIEWED.map(name => `${folder}/${name}`)])
  if (removed.exitCode !== 0) throw new Error(`rm -f in ${folder} failed: ${removed.stderr.trim()}`)
  if ((await ports.files.list(folder)).length > 0) return
  const emptied = await ports.host.run(['rmdir', folder])
  if (emptied.exitCode !== 0) throw new Error(`rmdir ${folder} failed: ${emptied.stderr.trim()}`)
}

async function mergeBase(ports: Ports, worktree: string, branch: string): Promise<string> {
  const ran = await ports.host.run(['git', '-C', worktree, 'merge-base', 'HEAD', branch])
  if (ran.exitCode !== 0) {
    throw new Refusal(
      `The worktree ${worktree} has no merge base of HEAD and ${branch} (${ran.stderr.trim()}).`,
      'Call again with base.',
    )
  }
  return ran.stdout.trim()
}

/** The folder of a lane, relative to the product repository as `writeAndCommit` takes it. */
export function pathOf(lane: LaneRef): string {
  return `${LANES}/${lane.folder.slice(lane.folder.lastIndexOf('/') + 1)}`
}

/** A task id as the two digits of its folder and of a reference, as `07`. */
export function taskText(task: number): string {
  return String(task).padStart(2, '0')
}

/** The folder of a task, which holds its brief and its reports. */
export function taskFolder(lane: LaneRef, task: number): string {
  return `${lane.folder}/tasks/${taskText(task)}`
}

export function taskIds(tasks: State['tasks'] | undefined): number[] {
  return Object.keys(tasks ?? {})
    .map(Number)
    .sort((a, b) => a - b)
}

export function isTaskClosed(state: string | undefined): boolean {
  return state === 'complete' || state === 'dropped'
}
