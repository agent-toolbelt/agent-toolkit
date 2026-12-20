import { gitDirOf, writeAndCommit } from './commit'
import { grantLease, isHeldElsewhere, isHolder, type Lease, leased } from './lease'
import type { Locked } from './lock'
import type { Call, Input, Ports } from './ports'
import { linkLane } from './preps'
import { bind, type Code, codePathOf, type Project, projectIn } from './project'
import {
  appendLines,
  branchOf,
  digestOf,
  entryLine,
  isHeld,
  laneFolderOf,
  LANES,
  lastLine,
  nextId,
  numberOfLane,
  numberText,
  readLaneState,
  readList,
  readText,
  readYaml,
  REPO,
  REPO_FORM,
  resolvePath,
  revParse,
  stamp,
  STATE,
  unreadableLane,
  writeText,
  writeYaml,
} from './records'
import { Refusal } from './refusal'
import { TASK_PURPOSES } from './reportform'
import { checkCommit, checkName, pathOfInput, textOf } from './schema'
import { loadStages, needsReason, type Stage, stageList, stagesOf } from './stages'
import type { Check, Dispatch, InboxEntry, LaneFile, LaneItem, Ledger, State } from './types'
import { print } from './yaml'

/** A lane with its absolute folder and the keys of its `lane.yaml`. */
export type LaneRef = { number: number; folder: string; file: LaneFile }

export const LANE_KINDS: ReadonlyArray<LaneFile['kind']> = ['hotfix', 'plan']

export const JOURNAL = 'ledger/journal.yaml'
/** The folder of the notes that other lanes and preps send, relative to the folder of a lane. */
export const INBOX = 'ledger/inbox'
export const NOTE = '.yaml'
export const ITEMS = 'ledger/open-items.yaml'
export const PLAN = 'plan.md'
export const SPEC = 'spec.md'

export async function laneOf(ports: Ports, project: Project, number: number): Promise<LaneRef> {
  return laneAt(ports, number, await laneFolderOf(ports, project.product, number))
}

/**
 * The lane `number` of `ledger` and its state, where the product holds the folder of the lane, the lane has no close
 * and its lease names the process of `locked`, or undefined. The key of a process can note a lane that the product
 * lacks, since a lane_open whose commit failed notes the lease before the commit, and the owner can remove the folder
 * of a lane by hand.
 */
export async function heldLane(
  locked: Locked,
  ledger: Ledger,
  number: number,
): Promise<{ lane: LaneRef; state: State & { lease: Lease } } | undefined> {
  const folder = await laneFolderOf(locked, ledger.product, number)
  if (folder === undefined) return undefined
  const lane = await laneAt(locked, number, folder)
  const state = await readState(locked, lane)
  return state.closed === undefined && isHolder(locked, state) ? { lane, state } : undefined
}

async function laneAt(ports: Ports, number: number, folder: string | undefined): Promise<LaneRef> {
  const file = folder === undefined ? undefined : await readYaml(ports, `${folder}/lane.yaml`)
  if (folder === undefined || file === undefined) {
    throw new Refusal(
      `The project holds no lane ${numberText(number)}.`,
      `Find the number in ${LANES}/ and call again.`,
    )
  }
  return { number, folder, file: file as LaneFile }
}

/**
 * `lane` with its lane.yaml read again under the lock, for a call that read the lane before it waited for the lock,
 * since a lane_set of another session can move the worktree of the lane in that wait.
 */
export async function laneFileIn(locked: Locked, lane: LaneRef): Promise<LaneRef> {
  const file = await readYaml(locked, `${lane.folder}/lane.yaml`)
  if (typeof file !== 'object' || file === null) {
    throw new Error(`The lane ${numberText(lane.number)} has no lane.yaml.`)
  }
  return { ...lane, file: file as LaneFile }
}

export async function lanesOf(ports: Ports, project: Project): Promise<LaneRef[]> {
  const lanes = `${project.product}/${LANES}`
  const reads = await Promise.allSettled(
    (await ports.files.list(lanes)).map(async (name): Promise<LaneRef | undefined> => {
      const number = numberOfLane(name)
      if (number === undefined) return undefined
      const file = await readYaml(ports, `${lanes}/${name}/lane.yaml`).catch((error: unknown) => {
        throw unreadableLane(number, 'lane.yaml', error, 'the call reads each lane of the product')
      })
      return file === undefined ? undefined : { number, folder: `${lanes}/${name}`, file: file as LaneFile }
    }),
  )
  // In the order of the listing, so that the fault of the first lane in the listing that fails to read surfaces,
  // whichever read fails first in time.
  const found: LaneRef[] = []
  for (const read of reads) {
    if (read.status === 'rejected') throw read.reason
    if (read.value !== undefined) found.push(read.value)
  }
  return found
}

/**
 * The state of the lane, where `reach` turns a state that does not read into a refusal, as `readLaneState` says. Only a
 * holder of the product lock reads the records of a lane, so that no call decides on a snapshot that another session
 * changes before the call writes.
 */
export async function readState(locked: Locked, lane: LaneRef, reach?: string): Promise<State> {
  return readLaneState(locked, lane.folder, lane.number, reach)
}

export async function writeState(locked: Locked, lane: LaneRef, state: State): Promise<void> {
  await writeYaml(locked, `${lane.folder}/${STATE}`, state)
}

export async function journal(
  locked: Locked,
  lane: LaneRef,
  ...entries: ReadonlyArray<Record<string, unknown>>
): Promise<void> {
  const lines: Array<Record<string, unknown>> = []
  for (const entry of entries) lines.push({ at: stamp(await locked.clock.now()), ...entry })
  await appendLines(locked, `${lane.folder}/${JOURNAL}`, lines)
}

export async function readJournal(locked: Locked, lane: LaneRef): Promise<Array<Record<string, unknown>>> {
  return readList<Record<string, unknown>>(locked, `${lane.folder}/${JOURNAL}`, 'journal lines')
}

export async function readLaneItems(locked: Locked, lane: LaneRef): Promise<LaneItem[]> {
  return readList<LaneItem>(locked, `${lane.folder}/${ITEMS}`, 'lane items')
}

// One flow mapping per line, as in the journal, so that the change of one item is one changed line of the diff.
export async function writeLaneItems(locked: Locked, lane: LaneRef, items: readonly LaneItem[]): Promise<void> {
  const text = items.length === 0 ? '[]\n' : items.map(item => entryLine(item)).join('')
  await writeText(locked, `${lane.folder}/${ITEMS}`, text)
}

/**
 * Answers the notes of the lane's inbox that the lane has not seen, records them as seen and adds a journal line for
 * each, with no commit. A caller at a commit point commits the folder of the lane, and `status` makes no commit, so the
 * next commit of the lane takes the records along.
 */
export async function takeNew(locked: Locked, lane: LaneRef, state: State): Promise<InboxEntry[]> {
  const names = await unseenNotes(locked, lane, state.inbox_seen)
  if (names.length === 0) return []

  const entries: InboxEntry[] = []
  for (const name of names) {
    entries.push(await readNote(locked, lane, name))
    await journal(locked, lane, { event: 'inbox', file: name })
  }
  await writeState(locked, lane, { ...state, inbox_seen: [...state.inbox_seen, ...names] })
  return entries
}

/** The note of the lane's inbox with the file name `name`. */
export async function readNote(ports: Ports, lane: LaneRef, name: string): Promise<InboxEntry> {
  return (await readYaml(ports, `${lane.folder}/${INBOX}/${name}`)) as InboxEntry
}

/** The file names of the notes in the lane's inbox that `seen` lacks, in the order that they arrived. */
export async function unseenNotes(ports: Ports, lane: LaneRef, seen: readonly string[]): Promise<string[]> {
  // A write that failed before its mv leaves `<name>.yaml.<process>.tmp` beside the notes. The stems sort a name before
  // its `-2`, which a listing of the full names puts first.
  const stems = (await ports.files.list(`${lane.folder}/${INBOX}`))
    .filter(name => name.endsWith(NOTE))
    .map(name => name.slice(0, -NOTE.length))
  return stems
    .sort()
    .map(stem => `${stem}${NOTE}`)
    .filter(name => !seen.includes(name))
}

/** The worktree of `input`, or a refusal of a path outside `REPO`, which comes before any other check of the path. */
export function worktreeOfInput(input: Input): string {
  const worktree = pathOfInput(input, 'worktree')
  if (!REPO.test(worktree)) {
    throw new Refusal(
      `The worktree ${worktree} is no ${REPO_FORM}, so the commands of the lane briefs and the seats cannot name it.`,
      'Call again with a worktree whose path has that form.',
    )
  }
  return worktree
}

/** Whether the checkout at `path` shares the git folder of the code repository at `codePath`. */
export async function isWorktreeOf(ports: Ports, path: string, codePath: string): Promise<boolean> {
  const [codeGitDir, gitDir] = await Promise.all([gitDirOf(ports, codePath), gitDirOf(ports, path)])
  return codeGitDir !== undefined && gitDir === codeGitDir
}

/**
 * Refuses a path below the top of its checkout, since the module takes the path as the checkout itself: a lane whose
 * worktree lies below it fails review point 1.
 */
export async function checkTop(ports: Ports, path: string): Promise<void> {
  const top = (await revParse(ports, path, ['--show-toplevel'])) ?? ''
  if (top !== path) {
    throw new Refusal(`The path ${path} is not the top ${top} of its checkout.`, `Call again with ${top}.`)
  }
}

export async function checkWorktree(ports: Ports, worktree: string, code: string, codePath: string): Promise<void> {
  if (!(await isWorktreeOf(ports, worktree, codePath))) {
    throw new Refusal(
      `The path ${worktree} is no worktree of the code repository ${code} at ${codePath}.`,
      `Call again with a worktree of ${codePath}.`,
    )
  }
  await checkTop(ports, worktree)
}

export async function checkBaseHeld(
  ports: Ports,
  worktree: string,
  base: string,
  label: string,
  next: string,
): Promise<void> {
  if (!(await isHeld(ports, worktree, base, 'ancestor'))) {
    throw new Refusal(
      `The HEAD of ${worktree} does not descend from the commit ${base}, the base of ${label} that the call names.`,
      next,
    )
  }
}

/** The code row `name` of the profile, or a refusal, for lane_open and create_worktree. */
function codeRowOf(project: Project, name: unknown): Code {
  const code = project.profile.code.find(entry => entry.name === name)
  if (code === undefined) {
    throw new Refusal(
      `The profile names no code repository ${String(name)}.`,
      'Call again with the name of a code repository of pipeline/project.yaml.',
    )
  }
  return code
}

/**
 * Makes the branch `name` from the default branch of the code row `code` and its worktree in the folder of the
 * worktrees of the row, and answers the worktree, the branch and the setup commands of the row, which the controller
 * runs in its own shell, since a command such as the first build of a code index outlasts a process of the module.
 * Writes no record, since the lane does not exist yet.
 */
export async function createWorktree(ports: Ports, project: Project, _call: Call, input: Input): Promise<string> {
  const name = input['name'] as string
  checkName(name)
  const code = codeRowOf(project, input['code'])
  const worktree = `${resolvePath(project.product, code.worktrees)}/${name}`
  // A relative folder below a product repository whose path holds a space gives such a path, and the git call would
  // leave a branch and a worktree behind that lane_open refuses.
  if (!REPO.test(worktree)) {
    throw new Refusal(
      `The worktree ${worktree} is no ${REPO_FORM}, so lane_open would refuse it.`,
      `Set worktrees of the code repository ${code.name} to a folder whose path has that form with profile_set, ` +
        'then call again.',
    )
  }
  const codePath = codePathOf(project, code)
  const ran = await ports.host.run(['git', '-C', codePath, 'worktree', 'add', '-b', name, worktree, code.branch])
  if (ran.exitCode !== 0) {
    throw new Refusal(
      `git worktree add in ${codePath} failed for the branch ${name} at ${worktree} (${ran.stderr.trim()}).`,
      'Read what git names. Remove a branch or a worktree that the failed call left, then call again, or call again ' +
        'with another name.',
    )
  }
  return print({ worktree, branch: name, setup: code.setup })
}

export async function openLane(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const name = input['name'] as string
  const kind = input['kind'] as LaneFile['kind']
  const worktree = worktreeOfInput(input)
  checkName(name)
  const code = codeRowOf(project, input['code'])
  const codePath = codePathOf(project, code)
  await checkWorktree(ports, worktree, code.name, codePath)
  const given = textOf(input, 'base')
  if (given !== undefined) {
    checkCommit('base', given, `the lane ${name}`, 'the commit that the lane starts from')
    await checkBaseHeld(
      ports,
      worktree,
      given,
      `the lane ${name}`,
      `Call again with a base that the HEAD of ${worktree} descends from, or with no base.`,
    )
  }
  // A later lane_set holds the lane to the branch on record, so a lane records the branch of its worktree.
  const branch = textOf(input, 'branch') ?? (await branchOf(ports, worktree)) ?? null
  const base = given ?? (await mergeBase(ports, worktree, code.branch))
  const stages = stagesOf(await loadStages(ports), kind)
  const first = stages[0]
  if (first === undefined) throw new Error(`The kit holds no stage for a lane of the kind ${kind}.`)
  const prep = textOf(input, 'prep')

  const lane = await writeAndCommit(ports, project, async ports => {
    // A profile_set of another session can remove the code repository, move it, change the branch that the base came
    // from or change the first lane number while this call waits for the lock.
    const { profile } = await projectIn(ports, project)
    const isOnRecord = profile.code.some(
      entry => entry.name === code.name && entry.path === code.path && entry.branch === code.branch,
    )
    if (!isOnRecord) {
      throw new Refusal(
        `The profile names no code repository ${code.name} at ${code.path} on the branch ${code.branch} now, since ` +
          'it changed while the lane opened.',
        'Call lane_open again, which reads the profile anew.',
      )
    }
    const number = nextId(await ports.files.list(`${project.product}/${LANES}`), '', 3, profile.lanes.first)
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
      branch,
    }
    const opened: LaneRef = { number: file.lane, folder: `${project.product}/${LANES}/${number}-${name}`, file }
    await writeYaml(ports, `${opened.folder}/lane.yaml`, file)
    const fresh = { stage: first.id, tasks: {}, dispatches: {}, usage: {}, checks: [], inbox_seen: [] }
    await writeState(ports, opened, await leased(ports, project.product, call, opened, fresh))
    await journal(ports, opened, { event: 'open' })
    return { paths: [pathOf(opened), ...linked], subject: `Open lane ${number} ${name}`, answer: opened }
  })

  await bind(ports, call, project, { lane: lane.number })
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

  return writeAndCommit(ports, project, async ports => {
    const state = await openLeased(ports, project, call, lane)
    await checkCompletion(ports, lane, state, stages, to)
    if (reason === undefined && needsReason(all, lane.file.kind, state.stage, to)) {
      throw new Refusal(
        `The move of lane ${numberText(lane.number)} from ${state.stage} to ${to} leaves the order of the stages.`,
        "Call again with reason, which the journal marks for the owner's eye.",
      )
    }
    const failed = failedChecks(state.checks, state.stage)
    if (reason === undefined && failed.length > 0) {
      const names = failed.map(check => `the ${check.kind} ${check.name}`)
      const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      throw new Refusal(
        `The newest ${failed.length === 1 ? 'run' : 'runs'} of ${listed} at the stage ${state.stage} of lane ` +
          `${numberText(lane.number)} failed.`,
        'Run it again and record a pass with check_record, or call again with reason, which the journal marks for ' +
          "the owner's eye.",
      )
    }
    const moved = { ...state, stage: to }
    await writeState(ports, lane, moved)
    // One reason lifts both refusals, so the line and the answer name each failed check that it passed, which a reason
    // for a skip would otherwise hide.
    const passed = failed.length === 0 ? {} : { failed_checks: failed.map(({ kind, name }) => ({ kind, name })) }
    const line: Record<string, unknown> = { event: 'stage', from: state.stage, to }
    if (reason !== undefined) Object.assign(line, { reason, eye: true }, passed)
    await journal(ports, lane, line)
    const inbox = await takeNew(ports, lane, moved)
    return {
      paths: [pathOf(lane)],
      subject: `Move lane ${numberText(lane.number)} to ${to}`,
      answer: print({ stage: to, skill: stage.skill, inbox, ...passed }),
    }
  })
}

/**
 * Refuses a forward move that leaves or skips `spec` before spec.md ends with SPEC COMPLETE, or `plan` before a pass of
 * plan_check for the current text of plan.md and before plan.md ends with PLAN COMPLETE. No reason lifts it, because
 * the stages after each one build on the finished file.
 */
async function checkCompletion(
  ports: Ports,
  lane: LaneRef,
  state: State,
  stages: readonly Stage[],
  to: string,
): Promise<void> {
  const ids = stages.map(entry => entry.id)
  const from = ids.indexOf(state.stage)
  // A stage outside the list of the kind has no place in the order to measure a move from, and needsReason asks a
  // reason for the move.
  if (from === -1) return
  // Empty for a move back, which needs no completion line.
  const passed = ids.slice(from, ids.indexOf(to))
  if (
    passed.includes('spec') &&
    lastLine((await readText(ports, `${lane.folder}/${SPEC}`)) ?? '') !== 'SPEC COMPLETE'
  ) {
    throw new Refusal(
      `The last line of spec.md of lane ${numberText(lane.number)} is not SPEC COMPLETE, so the lane cannot leave ` +
        'or skip the stage spec.',
      'Have the author end the spec with the line SPEC COMPLETE, then call again.',
    )
  }
  if (!passed.includes('plan')) return
  const plan = await readText(ports, `${lane.folder}/${PLAN}`)
  if (!(await hasPlanPass(state, plan)) || lastLine(plan ?? '') !== 'PLAN COMPLETE') {
    throw new Refusal(
      `The plan of lane ${numberText(lane.number)} has no pass of plan_check for its current text, or the last line ` +
        'of plan.md is not PLAN COMPLETE, so the lane cannot leave or skip the stage plan.',
      'Call plan_check, and have the author end the plan with the line PLAN COMPLETE, then call again.',
    )
  }
}

/**
 * Whether `plan_checked` holds the digest of `text`, the text of plan.md now, so that an edit of the plan after its
 * pass takes the pass back.
 */
export async function hasPlanPass(state: State, text: string | undefined): Promise<boolean> {
  return text !== undefined && state.plan_checked === (await digestOf(text))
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

/** The row of the profile for the lane's code repository, found by the name that lane.yaml holds. */
export function codeOf(project: Project, lane: LaneRef): Code | undefined {
  return project.profile.code.find(code => code.name === lane.file.code)
}

/**
 * The resolved path of the code repository of `lane`, or a refusal where the profile names no such repository, as
 * after a hand edit, since profile_set refuses the removal of a code repository that an open lane names.
 */
export function codePathOfLane(project: Project, lane: LaneRef): string {
  const code = codeOf(project, lane)
  if (code === undefined) {
    throw new Refusal(
      `The profile names no code repository ${lane.file.code}, which lane ${numberText(lane.number)} works on.`,
      `Add the code repository ${lane.file.code} to the profile with profile_set, then call again.`,
    )
  }
  return codePathOf(project, code)
}

export function taskText(task: number): string {
  return String(task).padStart(2, '0')
}

export function taskFolder(lane: LaneRef, task: number): string {
  return `${lane.folder}/tasks/${taskText(task)}`
}

/** A refusal with `nextStep` when the state of the lane holds its close. */
export function checkOpen(
  lane: LaneRef,
  state: State,
  nextStep = 'Leave the lane as it is, and open a new lane for work that is left.',
): void {
  if (state.closed === undefined) return
  throw new Refusal(
    `The lane ${numberText(lane.number)} closed at ${state.closed.at}, so it takes no more changes.`,
    nextStep,
  )
}

export async function openState(locked: Locked, lane: LaneRef, nextStep?: string): Promise<State> {
  const state = await readState(locked, lane)
  checkOpen(lane, state, nextStep)
  return state
}

export async function openLeased(
  locked: Locked,
  project: Project,
  call: Call,
  lane: LaneRef,
  nextStep?: string,
): Promise<State> {
  return leased(locked, project.product, call, lane, await openState(locked, lane, nextStep))
}

/**
 * The newest runs of each gate, scan, seat and setup at `stage` whose result is not a pass. A later run stands in for
 * an earlier one, so a fail that a pass followed is done with. A check without a stage counts at each stage, so a
 * failure among the older records of a lane stays in view and a move past it still needs a reason, until a later run of
 * the same gate, scan, seat or setup at any stage replaces it.
 */
export function failedChecks(checks: readonly Check[], stage: string): Check[] {
  const newest = new Map<string, Check>()
  for (const check of checks) {
    const key = `${check.kind}/${check.name}`
    if (check.stage === undefined || check.stage === stage) newest.set(key, check)
    else if (newest.get(key)?.stage === undefined) newest.delete(key)
  }
  return [...newest.values()].filter(check => check.result !== 'pass')
}

/** The row of the task in the state of the lane, or a refusal when the lane holds no such task. */
export function taskRow(state: State, lane: LaneRef, task: number): State['tasks'][number] {
  const row = state.tasks[task]
  if (row === undefined) {
    throw new Refusal(
      `The lane ${numberText(lane.number)} holds no task ${task}.`,
      'Call again with a task of the lane.',
    )
  }
  return row
}

export function taskIds(tasks: State['tasks'] | undefined): number[] {
  return Object.keys(tasks ?? {})
    .map(Number)
    .sort((a, b) => a - b)
}

export function isTaskClosed(state: string | undefined): boolean {
  return state === 'complete' || state === 'dropped'
}

/** The purposes of the runs that write the work of a task. */
export const WRITER_PURPOSES = ['fix', 'implement']

/** `lane` is the number that a scope of digits alone names, since no prep has such a name. */
export function parseRef(ref: string): { scope: string; lane?: number; task?: number; purpose: string; n: number } {
  const [, scope, task, purpose, n] = /^([a-z0-9-]+)\/(-|\d+)\/([a-z-]+)\/(\d+)$/.exec(ref) ?? []
  if (scope === undefined || task === undefined || purpose === undefined || n === undefined) {
    throw new Refusal(
      `The reference ${ref} is not of the form <lane or prep>/<task or ->/<purpose>/<n>.`,
      'Take the reference from the answer of dispatch.',
    )
  }
  return {
    scope,
    ...(/^\d+$/.test(scope) ? { lane: Number(scope) } : {}),
    ...(task === '-' ? {} : { task: Number(task) }),
    purpose,
    n: Number(n),
  }
}

export function isWriterOf(ref: string, task: number | undefined): boolean {
  const run = parseRef(ref)
  return run.task === task && WRITER_PURPOSES.includes(run.purpose)
}

/**
 * Whether a run started. A run whose spawn passed its decision may have its agent at work before the record of the
 * start. When that record fails, the controller hands in the report of the run with report_submit, its ref and its
 * attempt, so a run with a report and no started_at started as well.
 */
export function hasStarted(dispatch: Dispatch): boolean {
  return dispatch.state === 'starting' || dispatch.started_at !== undefined || dispatch.report !== undefined
}

/** Whether a run is prepared, starting or started. */
export function isOpenRun(dispatch: Dispatch): dispatch is Dispatch & { state: Exclude<Dispatch['state'], 'ended'> } {
  return dispatch.state !== 'ended'
}

/** The first run of `dispatches` that has not ended. */
export function openRunOf(
  dispatches: Record<string, Dispatch> | undefined,
): { ref: string; state: string } | undefined {
  const open = Object.entries(dispatches ?? {}).find(([, run]) => isOpenRun(run))
  return open === undefined ? undefined : { ref: open[0], state: open[1].state }
}

/** The attempt of a dispatch, where a record with no attempt reads as the first. */
export function attemptOf(dispatch: Dispatch | undefined): number {
  return dispatch?.attempt ?? 1
}

// An ended run keeps its run key, so that a late report of its agent still lands as the first report of the run.
export function ended(
  dispatches: Readonly<Record<string, Dispatch>>,
  isEnding: (ref: string, dispatch: Dispatch) => boolean,
): Record<string, Dispatch> {
  return Object.fromEntries(
    Object.entries(dispatches).map(([ref, dispatch]) => [
      ref,
      isEnding(ref, dispatch) ? { ...dispatch, state: 'ended' as const } : dispatch,
    ]),
  )
}

/**
 * Ends each prepared run of a task purpose, or with `digest` each one whose brief came from another text of plan.md
 * than the text of that digest, and answers their references. A change of the staffing ends each one, since the digest
 * of a dispatch covers plan.md alone, and such a run would start on the model of the old staffing. A pass of plan_check
 * gives the digest of the text that it passes, since the spawn denies a run cut from another text, and a writer run
 * left prepared would hold back the next writer of its task. Each ended writer run gives back what its dispatch took in
 * its task row, through `givenBack`.
 */
export function endPrepared(state: State, digest?: string): { state: State; ended: string[] } {
  const isEnding = (ref: string, dispatch: Dispatch): boolean =>
    dispatch.state === 'prepared' && isUncoveredTaskRun(ref, dispatch, digest)
  const refs = Object.entries(state.dispatches)
    .filter(([ref, dispatch]) => isEnding(ref, dispatch))
    .map(([ref]) => ref)
  if (refs.length === 0) return { state, ended: [] }
  return { state: givenBack({ ...state, dispatches: ended(state.dispatches, isEnding) }, refs), ended: refs }
}

/**
 * Whether `dispatch` of `ref` is a run of a task purpose that the pass of plan_check with `digest` does not cover: its
 * brief came from another text of plan.md, or no digest is given, as after a change of the staffing or of the profile,
 * where the run would start on the model of the old staffing.
 */
function isUncoveredTaskRun(ref: string, dispatch: Dispatch, digest: string | undefined): boolean {
  return TASK_PURPOSES.includes(parseRef(ref).purpose) && (digest === undefined || dispatch.plan_digest !== digest)
}

/**
 * Gives back what the writer runs among `refs`, which end before they started, took in their task rows. A task none of
 * whose implement and fix runs started goes back to open, where next_task names it again. An ended fix of the round of
 * its task sets that round back by one and the task to fixes, the state that asks for the round, so a round that never
 * started does not count toward the escalation, and a ruling of the task recorded at that round counts for the round it
 * goes back to. A task with a started writer run keeps its other fields.
 */
export function givenBack(state: State, refs: readonly string[]): State {
  const tasks = { ...state.tasks }
  for (const ref of refs) {
    const { task, purpose, n } = parseRef(ref)
    const row = task === undefined ? undefined : tasks[task]
    if (task === undefined || row === undefined || !WRITER_PURPOSES.includes(purpose)) continue
    let given = row
    if (purpose === 'fix' && n === row.round) {
      const round = row.round - 1
      // A ruling recorded while the run was prepared came after the round before, which the next fix follows, and a
      // ruled_round above the round would refuse that fix for want of a ruling that the task has.
      const ruled = row.ruled_round !== undefined && row.ruled_round > round ? { ruled_round: round } : {}
      given = { ...row, state: 'fixes', round, ...ruled }
    }
    const hasStartedWriter = Object.entries(state.dispatches).some(
      ([key, dispatch]) => isWriterOf(key, task) && hasStarted(dispatch),
    )
    if (!hasStartedWriter) given = { ...given, state: 'open' }
    tasks[task] = given
  }
  return { ...state, tasks }
}

export function endedOf(refs: readonly string[]): { ended?: readonly string[] } {
  return refs.length === 0 ? {} : { ended: refs }
}

/**
 * `state` with the claim of `ref`, a run whose start the records never got, released, and whether the claim went back
 * to prepared. task_close and lane_close end prepared runs alone, so a claim that came back after either would start
 * the agent of a closed task: the claim goes back to prepared while its task is neither complete nor dropped, and ends
 * otherwise. A change of the staffing or of the profile and a pass of an edited plan.md end prepared task runs alone as
 * well, so a claim of a task run that the pass of plan_check on record does not cover ends and gives back its task row.
 * Back at prepared, it would start on the model of the old staffing, or, cut from an older text, hold back the next
 * writer of its task. Where a claim cut from another text than the pass sets its task back to open, the pass goes as
 * well: that pass came while the claim was starting, read the task as running and kept its class, and the next pass
 * gives the open task the class of its block. A claim that a change of the staffing unpinned holds no digest and keeps
 * the pass, which holds no fact of the staffing.
 */
export function releasedClaim(state: State, ref: string, claim: Dispatch): { state: State; isPrepared: boolean } {
  const { task } = parseRef(ref)
  const isTaskOpen = task === undefined || !isTaskClosed(state.tasks[task]?.state)
  const isUncovered = isTaskOpen && isUncoveredTaskRun(ref, claim, state.plan_checked)
  const isPrepared = isTaskOpen && !isUncovered
  const released: Dispatch = { ...claim, state: isPrepared ? 'prepared' : 'ended' }
  const next = { ...state, dispatches: { ...state.dispatches, [ref]: released } }
  if (!isUncovered) return { state: next, isPrepared }
  const back = givenBack(next, [ref])
  const isReopened = task !== undefined && state.tasks[task]?.state !== 'open' && back.tasks[task]?.state === 'open'
  if (isReopened && claim.plan_digest !== undefined) delete back.plan_checked
  return { state: back, isPrepared }
}

/**
 * What a take of a lease answers: the state with the lease of the taking session, the session of another process that
 * held the lane, and the claims of that process that the take set back to prepared or ended.
 */
type Taken = { state: State; from?: string; released: string[]; ended: string[] }

/**
 * The state of `lane` with the lease of the session and the process of `call`, on the owner's word that the holder
 * ended without a release. A move from another process releases each claim of the lane by the rule of `releasedClaim`,
 * since a claim came with the lease that the take replaces and the records never got its start. A take of the
 * holder's own process releases no claim, since its start may be under way in this process. The refusals of a role
 * agent and of a closed lane come before any write.
 */
export async function takeLease(
  locked: Locked,
  product: string,
  call: Call,
  lane: LaneRef,
  state: State,
): Promise<Taken> {
  if (call.agentId !== undefined) {
    throw new Refusal('A role agent takes no lease of a lane.', 'Hand the step to the controller in your report.')
  }
  if (state.closed !== undefined) {
    throw new Refusal(
      `The lane ${numberText(lane.number)} closed at ${state.closed.at}, and a closed lane takes no lease.`,
      'Leave the lane as it is.',
    )
  }
  const from = isHeldElsewhere(locked, state) ? state.lease.session : undefined
  const { state: next, released, ended } = from === undefined ? { state, released: [], ended: [] } : claimsBack(state)
  return {
    state: await grantLease(locked, product, call, lane, next),
    ...(from === undefined ? {} : { from }),
    released,
    ended,
  }
}

/**
 * `state` with each claim that reads as starting released by the rule of `releasedClaim`, for a lease that leaves its
 * process, and the references of the claims that went back to prepared and of those that ended.
 */
export function claimsBack(state: State): { state: State; released: string[]; ended: string[] } {
  let next = state
  const released: string[] = []
  const ended: string[] = []
  for (const [ref, claim] of Object.entries(state.dispatches)) {
    if (claim.state !== 'starting') continue
    const release = releasedClaim(next, ref, claim)
    next = release.state
    if (release.isPrepared) released.push(ref)
    else ended.push(ref)
  }
  return { state: next, released, ended }
}

/**
 * Adds the journal line, marked for the owner's eye, that names the claims of the session `from` that a take or a
 * release of its lease set back to prepared or ended, where there are any.
 */
export async function journalClaimsBack(
  locked: Locked,
  lane: LaneRef,
  from: string,
  released: readonly string[],
  ended: readonly string[],
): Promise<void> {
  if (released.length + ended.length === 0) return
  const refs = released.length === 0 ? {} : { refs: released }
  await journal(locked, lane, { event: 'start-release', ...refs, ...endedOf(ended), from, eye: true })
}
