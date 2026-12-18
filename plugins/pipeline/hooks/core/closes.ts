import { withRecords, writeAndCommit } from './commit'
import { LANDING, stageStep } from './landing'
import {
  checkOpen,
  ended,
  isTaskClosed,
  isWriterOf,
  journal,
  type LaneRef,
  laneOf,
  openLeased,
  parseRef,
  pathOf,
  readState,
  takeNew,
  taskIds,
  taskRow,
  writeState,
} from './lanes'
import { leased } from './lease'
import type { Locked } from './lock'
import { planOf, unmetDependencies } from './plan'
import type { Call, Input, Ports } from './ports'
import { bind, type Project, profileIn } from './project'
import { bullets, firstLineOf, numberText, revParse, stamp } from './records'
import { Refusal } from './refusal'
import { changeItem, headsById, isTakeable, type ItemChange, writeIndex } from './registry'
import { isDone, newestReportHead, newestReview } from './reportform'
import { fileOpenItems } from './reports'
import { forTheEye, hasTaskRuling, loadRulings, type Ruling, rulingsFile, unrevised } from './rulings'
import { isText, neededText, textOf } from './schema'
import { forgetLane } from './spawn'
import { loadStages, stagesOf } from './stages'
import type { Check, Dispatch, State } from './types'
import { laneUse } from './usage'
import { print } from './yaml'

type Outcome = 'complete' | 'dropped'

export const CHECK_KINDS: ReadonlyArray<Check['kind']> = ['gate', 'scan', 'seat', 'setup']
export const CHECK_RESULTS: ReadonlyArray<Check['result']> = ['fail', 'failed-run', 'pass']
export const OUTCOMES: readonly Outcome[] = ['complete', 'dropped']

/**
 * The name of the gate in `gates` of the profile that a lane with a complete task passes for the tree of its landed
 * commit.
 */
const FULL = 'full'
/** The shortest abbreviation of a commit that a check or a close can name, as git prints it. */
const SHORT = 7
// A branch or a tag name moves while it keeps its name, so a landed commit, the base of a lane and the head of a run of
// the gate full take the digits of a commit alone.
const COMMIT = new RegExp(`^[0-9a-f]{${SHORT},40}$`)
/** `COMMIT` in words, for a refusal or a tool description. */
export const COMMIT_DIGITS = `${SHORT} to 40 lowercase hex digits`

/** Refuses `value`, the input `key` of `label`, where it is no commit. `printed` names the commit that the call wants. */
export function checkCommit(key: string, value: string, label: string, printed: string): void {
  if (COMMIT.test(value)) return
  throw new Refusal(
    `The ${key} ${value} of ${label} is no commit of ${COMMIT_DIGITS}.`,
    `Call again with ${key} as git rev-parse prints ${printed}.`,
  )
}

export async function recordCheck(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const lane = await laneOf(ports, project, input['lane'] as number)
  const kind = input['kind'] as Check['kind']
  const result = input['result'] as Check['result']
  const name = neededText(input, 'name', 'The name of a check')
  const command = isFullGate({ kind, name }) ? neededText(input, 'command', 'A run of the gate full') : undefined
  const head = textOf(input, 'head')
  const label = `lane ${numberText(lane.number)}`
  // A name such as HEAD or a branch can move between the run and the record, and the record stores the tree that the
  // head names then.
  if (command !== undefined && head !== undefined) checkCommit('head', head, label, 'the commit that the gate ran on')
  const given = textOf(input, 'stage')
  const { check, laneStage, gate } = await withRecords(ports, project, async locked => {
    const state = await openLeased(locked, project, call, lane)
    // profile_set of another session can change gates.full while a run of the gate is in flight, and lane_close counts
    // no run of another command, so the step after a pass reads the gate from the profile on record in the span.
    const gate = command !== undefined && result === 'pass' ? (await profileIn(locked, project)).gates.full : undefined
    if (given !== undefined) {
      // A check counts at its own stage alone, so a stage that the kind lacks would hide a failed run at each stage.
      const ids = stagesOf(await loadStages(locked), lane.file.kind).map(entry => entry.id)
      if (!ids.includes(given)) {
        throw new Refusal(
          `A lane of the kind ${lane.file.kind} has no stage ${given}, so a check at it would count at no stage.`,
          `Call again with stage as one of ${ids.join(', ')}, or without stage for the stage ${state.stage} of the ` +
            'lane.',
        )
      }
    }
    const tree =
      command !== undefined && head !== undefined
        ? await treeOf(
            locked,
            lane,
            head,
            'the head',
            `and lane_close counts a run of the gate ${FULL} by its tree, so the call records no such run without one.`,
            `Call again with head as git rev-parse prints the commit that the gate ran on in ${lane.file.worktree}.`,
          )
        : undefined
    const at = stamp(await locked.clock.now())
    const stage = given ?? state.stage
    const check: Check = { at, kind, name, result, stage, head, tree, command, note: textOf(input, 'note') }

    await writeState(locked, lane, { ...state, checks: [...state.checks, check] })
    await journal(locked, lane, { event: 'check', kind, name, result, stage, head, command })
    return { check, laneStage: state.stage, gate }
  })
  const next =
    (gate === undefined ? undefined : rerunStep(check, gate)) ?? (await stepAfterCheck(ports, lane, laneStage, check))
  return print({ check, next })
}

/**
 * The step after `check`, a run of the gate full, where it passed under another command than `gate`, the command that
 * gates.full holds and lane_close counts alone, and undefined for each other check.
 */
export function rerunStep(check: Check | undefined, gate: string): string | undefined {
  const ran = check?.command
  if (check?.result !== 'pass' || ran === undefined || ran === gate) return undefined
  return (
    `The pass of ${ran} counts at no close, since gates.full holds ${gate} now, so run ${gate} and record the run ` +
    'with check_record.'
  )
}

export async function closeTask(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const lane = await laneOf(ports, project, input['lane'] as number)
  const task = input['task'] as number
  const outcome = input['outcome'] as Outcome
  const label = `task ${task} of lane ${numberText(lane.number)}`

  return writeAndCommit(ports, project, async locked => {
    const state = await leased(locked, project.product, call, lane, await readState(locked, lane))
    const row = openRow(state, lane, task)
    const ruling = await rulingOf(locked, lane, textOf(input, 'ruling'), entry => entry.task === task)
    if (outcome === 'dropped' && ruling === undefined) {
      throw new Refusal(
        `A drop of ${label} needs a ruling for the task.`,
        `Record a ruling for task ${task} with ruling_add, then call again with its id as ruling.`,
      )
    }
    // A close that the records do not support passes with a ruling, and the journal marks it for the owner's eye.
    const isByRuling = outcome === 'dropped' || (await checkCompleteClose(locked, project, lane, state, task, ruling))
    const tasks = { ...state.tasks, [task]: { ...row, state: outcome } }
    // A prepared run of the task could still start after the close and counts as a writer of the worktree until it
    // ends, so the close ends it.
    const isPreparedRun = (ref: string, dispatch: Dispatch): boolean =>
      dispatch.state === 'prepared' && parseRef(ref).task === task
    const dispatches = ended(state.dispatches, isPreparedRun)
    const written = { ...state, tasks, dispatches }
    await writeState(locked, lane, written)
    const line = { event: 'task-close', task, outcome, ...(isByRuling ? { ruling: ruling?.id, eye: true } : {}) }
    await journal(locked, lane, line)
    const inbox = await takeNew(locked, lane, written)
    const next = await nextTask(locked, lane, tasks)
    return {
      paths: [pathOf(lane)],
      subject: `${outcome === 'complete' ? 'Close' : 'Drop'} task ${task} of lane ${numberText(lane.number)}`,
      answer: print({ task, state: outcome, inbox, next_task: next ?? null }),
    }
  })
}

export async function closeLane(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const lane = await laneOf(ports, project, input['lane'] as number)
  const label = `lane ${numberText(lane.number)}`
  const landed = neededText(input, 'landed', `The landed commit of a close of ${label}`)
  checkCommit('landed', landed, label, 'the commit that landed the lane')
  const closed = await writeAndCommit(ports, project, async locked => {
    const state = await leased(locked, project.product, call, lane, await readState(locked, lane))
    if (state.closed !== undefined) {
      // The work has written nothing yet, so the refusal leaves nothing to put back.
      await forgetLane(locked, project.product, lane.number)
      throw new Refusal(
        `The ${label} closed already at ${state.closed.at} with the landed commit ${state.closed.landed}.`,
        'Leave the lane as it is, and open a new lane for work that is left.',
      )
    }
    const ids = taskIds(state.tasks)
    const open = ids.filter(id => !isTaskClosed(state.tasks[id]?.state))
    if (open.length > 0) {
      throw new Refusal(
        `The tasks ${open.join(', ')} of ${label} are neither complete nor dropped.`,
        'Close each of them with task_close, then call again.',
      )
    }
    const complete = ids.filter(id => state.tasks[id]?.state === 'complete')
    const ruling = complete.length === 0 ? undefined : await gateRuling(locked, project, lane, state, landed, input)
    const plan = complete.length === 0 ? undefined : await planOf(locked, lane)
    // A hand edit after the last pass of plan_check can break a block, whose delivered ids the close then cannot read,
    // so it could not tell which items no task delivered.
    const unread = complete.filter(task => plan?.blocks.has(task) === false)
    if (plan !== undefined && unread.length > 0) {
      const faults = plan.faults.filter(fault => unread.some(task => fault.startsWith(`Task ${task}:`)))
      throw new Refusal(
        `The plan of ${label} holds no block that reads for the complete tasks ${unread.join(', ')}, so the close ` +
          `cannot tell which items they delivered.${faults.length === 0 ? '' : `\n${bullets(faults)}`}`,
        'Repair the entry of each of these tasks in plan.md so that its block reads, then call lane_close again.',
      )
    }
    const delivers = [...new Set(complete.flatMap(task => plan?.blocks.get(task)?.delivers ?? []))]

    const paths = new Set([pathOf(lane)])
    const heads = await headsById(locked, project)
    let changed = 0
    const write = async (id: string, change: ItemChange): Promise<void> => {
      const written = await changeItem(locked, project, id, change)
      heads.set(written.id, written.head)
      for (const path of written.paths) paths.add(path)
      changed += 1
    }
    // A drop carries the owner's words and a close by another lane its commit, so the close writes over neither.
    const notClosed: Record<string, string> = {}
    for (const id of delivers) {
      const itemState = heads.get(id)?.state
      if (!isTakeable(itemState)) {
        notClosed[id] = itemState ?? 'not in the register'
        continue
      }
      const target = { lane: lane.number }
      await write(id, { note: `delivered by ${label}`, state: 'closed', target, commit: landed })
    }
    // A closed lane can take no item up, so an item that it holds and did not deliver opens, where a collection finds
    // it among the open items.
    const opened = [...heads.values()]
      .filter(head => head.state === 'assigned' && head.target.lane === lane.number)
      .map(head => head.id)
    for (const id of opened) {
      const note = `left open by the close of ${label}, since no task of the lane delivered it`
      await write(id, { note, state: 'open', target: { prep: null, lane: null } })
    }
    const { filed, paths: filedPaths, heads: filedHeads } = await fileOpenItems(locked, project, lane)
    for (const path of filedPaths) paths.add(path)
    // A set of a key keeps its place in the map, and a filed item takes the highest id, which loadHeads reads last
    // while the ids keep four digits, so the heads stay in the order of loadHeads.
    if (changed + filed.length > 0) paths.add(await writeIndex(locked, project, [...heads.values(), ...filedHeads]))
    // A prepared run can no longer start once its lane closed, so the close ends it. The lease stays, since the first
    // turn of the main loop after the close counts into the lane and clears it.
    const dispatches = ended(state.dispatches, (_, dispatch) => dispatch.state === 'prepared')
    const next: State = { ...state, dispatches, closed: { landed, at: stamp(await locked.clock.now()) } }
    await writeState(locked, lane, next)
    await journal(locked, lane, { event: 'lane-close', landed, ...(ruling ? { ruling: ruling.id, eye: true } : {}) })
    // An append takes a journal whose earlier entry broke as long as its last line is an entry, so the answer reads the
    // journal before the commit, where a fault puts the records back and the lane stays open for a retry.
    const { marks, journal: lines } = await forTheEye(locked, lane).catch((error: unknown) => {
      const fault = firstLineOf(error)
      throw new Refusal(
        `The journal ledger/journal.yaml or the rulings ledger/rulings.yaml of ${label} do not read as a list ` +
          `(${fault}), so the close cannot answer the marks for the owner's eye.`,
        'Repair the file by hand, then call lane_close again. The close wrote nothing.',
      )
    })
    const usage = laneUse(state, lines)
    return {
      paths: [...paths],
      subject: `Close lane ${numberText(lane.number)} ${lane.file.name}`,
      answer: { filed, notClosed, opened, marks, usage },
    }
  })

  // After the commit, so that a close that failed keeps the keys that the reports of its agents need. A fault here
  // leaves keys of a closed lane, which the refusal of a new close of the lane clears.
  await forgetLane(ports, project.product, lane.number)
  // The turn of the close counts in the lane that its session is bound to, and a status or a dispatch of another lane
  // can have bound the session there since the status of this lane.
  await bind(ports, call, project, { lane: lane.number })
  return print({
    landed,
    open_points: closed.filed.map(item => `${item.id} as ${item.register}: ${item.title}`),
    not_closed: closed.notClosed,
    opened: closed.opened,
    ...closed.marks,
    usage: closed.usage,
  })
}

/**
 * Refuses the close of a lane with complete tasks at `landed`, a commit whose tree git does not give in the worktree of
 * the lane, whatever ruling the call names. Refuses it as well where the newest run of the gate full under the command
 * of gates.full that counts for `landed` is not a pass, unless the call names a ruling of the owner's words, which it
 * then answers.
 */
async function gateRuling(
  locked: Locked,
  project: Project,
  lane: LaneRef,
  state: State,
  landed: string,
  input: Input,
): Promise<Ruling | undefined> {
  const label = `lane ${numberText(lane.number)}`
  const tree = await treeOf(
    locked,
    lane,
    landed,
    'the landed commit',
    `so the close cannot tell which runs of the gate ${FULL} count for it.`,
    `Fetch ${landed} into the code repository of ${label}, then call again.`,
  )
  // profile_set of another session can change the gate while the close waits for the lock, so the close reads the gate
  // from the profile on record in its span.
  const command = (await profileIn(locked, project)).gates.full
  // The checks hold their runs in the order of their records, so a later failure for the tree takes back a pass.
  const newest = state.checks.findLast(check => countsFor(check, landed, tree, command))
  if (newest?.result === 'pass') return undefined
  const isOwners = (entry: Ruling): boolean => entry.by === 'owner' && isText(entry.words)
  const ruling = await rulingOf(locked, lane, textOf(input, 'ruling'), isOwners)
  if (ruling !== undefined) return ruling
  const gate = `the gate ${FULL} (${command})`
  const found =
    newest === undefined
      ? `The checks of ${label} hold no run of ${gate} for the tree of ${landed}`
      : `The newest run of ${gate} for the tree of ${landed} in the checks of ${label} is ${newest.result}`
  throw new Refusal(
    `${found}, and the lane has complete tasks.`,
    `Run the gate ${FULL} at the landed commit and record it with check_record, or call again with a ruling of the ` +
      "owner's words as ruling.",
  )
}

/** The next step after `check`, a run of the lane while it stands at `stage`. */
export async function stepAfterCheck(ports: Ports, lane: LaneRef, stage: string, check: Check): Promise<string> {
  const label = `lane ${numberText(lane.number)}`
  const { name } = check
  // A pass of an earlier stage that comes in late says nothing of the checks of the current stage, so it moves the lane
  // nowhere. A failure orders no move, so it keeps its step.
  if (check.result === 'pass' && check.stage !== undefined && check.stage !== stage) {
    return (
      `The pass of ${name} counts at its stage ${check.stage}, and ${label} stands at ${stage}, so go on as the ` +
      `skill of the stage ${stage} orders.`
    )
  }
  if (check.result === 'pass' && check.kind === 'seat') {
    return `Wait for each other seat of the review point, then go on as the skill of the stage ${stage} orders.`
  }
  if (check.result === 'pass') {
    const stages = stagesOf(await loadStages(ports), lane.file.kind)
    const at = stages.findIndex(entry => entry.id === stage)
    const current = stages[at]
    // The full gate passes at landing after a rebase before the merge or the push, and after each fix wave of an open
    // pull request, at a head that has not landed. A move to close-out would end in a lane_close at that head, which
    // closeLane takes because the gate passed for its tree.
    if (current?.id === LANDING) return stageStep(lane, current)
    const next = at === -1 ? undefined : stages[at + 1]?.id
    if (next !== undefined) return `Move ${label} to the stage ${next} with lane_stage.`
    return at === -1 ? `Move ${label} to its next stage with lane_stage.` : `Close ${label} with lane_close.`
  }
  if (check.result === 'fail') {
    return `Have what failed in ${name} fixed, then run ${name} again and record the run with check_record.`
  }
  if (check.kind !== 'seat') return `Run ${name} again and record the run with check_record.`
  // The owner decides when a failed seat runs again, so the answer orders no new run.
  return (
    `Name the failed seat ${name} in the first line of your next message to the owner. The seat runs again when the ` +
    'owner says so: then call seat_commands with seats set to the template of the seat and rows set to its row, ' +
    'which its name holds as <template>-<row>, and with launcher where the owner names one, run the line of the ' +
    'seat and record the run with check_record.'
  )
}

/**
 * The row of the task in `state`, or a refusal when the lane closed, holds no such task, or holds the task as complete
 * or dropped.
 */
function openRow(state: State, lane: LaneRef, task: number): State['tasks'][number] {
  checkOpen(lane, state)
  const row = taskRow(state, lane, task)
  if (isTaskClosed(row.state)) {
    throw new Refusal(
      `The task ${task} of lane ${numberText(lane.number)} is ${row.state} already.`,
      'Leave the task as it is.',
    )
  }
  return row
}

/** The ruling of the lane with the id when it fits and no later ruling revises it, and else undefined. */
async function rulingOf(
  ports: Ports,
  lane: LaneRef,
  id: string | undefined,
  fits: (ruling: Ruling) => boolean,
): Promise<Ruling | undefined> {
  if (id === undefined) return undefined
  const rulings = await loadRulings(ports, rulingsFile(lane))
  const ruling = rulings.find(entry => entry.id === id && fits(entry))
  return ruling !== undefined && unrevised(rulings).includes(ruling) ? ruling : undefined
}

/**
 * Refuses a complete close of a task whose newest report of an implement or a fix is not done, with a commit that the
 * worktree lacks, or, while `ruling` is undefined, whose newest report of a review or rereview does not approve it or
 * comes from a run dispatched before the newest implement or fix of the task. Both reports are of the run dispatched
 * last among those with a report. Answers whether the ruling stood in for that review.
 */
async function checkCompleteClose(
  ports: Ports,
  project: Project,
  lane: LaneRef,
  state: State,
  task: number,
  ruling: Ruling | undefined,
): Promise<boolean> {
  const label = `task ${task} of lane ${numberText(lane.number)}`
  if (!(await hasDoneReport(ports, project.product, state, task))) {
    throw new Refusal(
      `The newest report of an implement or a fix of ${label} is missing, or its status is neither done nor ` +
        'done-with-concerns.',
      'Dispatch the implementer of the task, or drop the task with a ruling.',
    )
  }
  const review = await newestReview(ports, project.product, state.dispatches, task)
  // The map holds the dispatches in their order, so a verdict at a lower index judged work that a later run changed.
  const entries = Object.entries(state.dispatches)
  const lastOf = (purposes: readonly string[], needsReport: boolean): number =>
    entries.findLastIndex(([ref, dispatch]) => {
      const run = parseRef(ref)
      return run.task === task && purposes.includes(run.purpose) && (!needsReport || dispatch.report !== undefined)
    })
  const isCurrent = lastOf(['rereview', 'review'], true) > lastOf(['fix', 'implement'], false)
  const isApproved = review?.status === 'approved' && isCurrent
  if (!isApproved && ruling === undefined) {
    const found =
      review === undefined
        ? `The ${label} has no review`
        : review.status === 'approved'
          ? `The newest review of ${label} approves, and it was dispatched before the newest implement or fix of ` +
            'the task'
          : `The newest review of ${label} is ${review.status}`
    throw new Refusal(
      `${found}, and a complete close needs an approving review of the newest implement or fix.`,
      `Bring task ${task} to an approving review through the task loop of pipeline:driving-task-loops, where a ` +
        `review that asks for fixes takes a fix round and its rereview, or record a ruling for task ${task} with ` +
        'ruling_add and call again with its id as ruling.',
    )
  }
  const missing = await missingCommit(ports, lane, state.tasks[task]?.commits ?? [])
  if (missing !== undefined) {
    throw new Refusal(
      `The worktree ${lane.file.worktree} does not hold the commit ${missing} of ${label} below its HEAD.`,
      'Bring the commit onto the branch of the worktree, then call again.',
    )
  }
  return !isApproved
}

// The newest report of an implement or a fix speaks for the task. A run of the purpose `other` can name the task but
// carries none of its contract, so it stays out.
async function hasDoneReport(ports: Ports, product: string, state: State, task: number): Promise<boolean> {
  return isDone((await newestReportHead(ports, product, state.dispatches, ref => isWriterOf(ref, task)))?.status)
}

async function missingCommit(ports: Ports, lane: LaneRef, commits: readonly string[]): Promise<string | undefined> {
  for (const commit of commits) {
    const ran = await ports.host.run(['git', '-C', lane.file.worktree, 'merge-base', '--is-ancestor', commit, 'HEAD'])
    if (ran.exitCode !== 0) return commit
  }
  return undefined
}

async function nextTask(ports: Ports, lane: LaneRef, tasks: State['tasks']): Promise<number | undefined> {
  const { blocks } = await planOf(ports, lane)
  const rulings = await loadRulings(ports, rulingsFile(lane))
  return taskIds(tasks).find(id => {
    if (tasks[id]?.state !== 'open') return false
    return unmetDependencies(tasks, blocks.get(id)?.depends ?? [], hasTaskRuling(rulings, id)).length === 0
  })
}

/**
 * The tree of `commit` in the worktree of `lane`, as git prints it. Where git gives none there, refuses with a reason
 * that names `commit` as `what` and ends with `why`, and with `next` as the next step.
 */
async function treeOf(
  ports: Ports,
  lane: LaneRef,
  commit: string,
  what: string,
  why: string,
  next: string,
): Promise<string> {
  // The id of a tree passes checkCommit as digits, and `^{tree}` alone answers it as itself, so the peel to a commit
  // first makes git give no tree for it.
  const tree = await revParse(ports, lane.file.worktree, ['--verify', '--quiet', `${commit}^{commit}^{tree}`])
  if (tree !== undefined) return tree
  throw new Refusal(
    `Git gives no tree for ${what} ${commit} in the worktree ${lane.file.worktree} of lane ` +
      `${numberText(lane.number)}, ${why}`,
    next,
  )
}

/**
 * Whether `check` is a run of the gate full under `command`, the command of gates.full at the close, that counts for
 * `landed`, whose tree in the worktree of the lane is `tree`. A run counts for each commit that holds the tree that it
 * read, and a check that holds no tree counts for its own head alone. The owner changes gates.full to add a check that
 * must hold before a landing, so a run of another command, or one that holds no command, does not count.
 */
function countsFor(check: Check, landed: string, tree: string, command: string): boolean {
  if (!isFullGate(check) || check.command !== command) return false
  // The lanes on record hold passes with no tree, and a lane under ff-only closes at the very commit of such a pass.
  if (check.tree === undefined) return check.head !== undefined && isSameCommit(check.head, landed)
  return check.tree === tree
}

/**
 * Whether `check` is a run of the gate full. `recordCheck` needs the command that ran only for such a run, `countsFor`
 * counts a run only under its command, and `nextStep` of the status asks for a run under gates.full after a pass under
 * another command, so the three have to agree on the test.
 */
export function isFullGate(check: Pick<Check, 'kind' | 'name'>): boolean {
  return check.kind === 'gate' && check.name === FULL
}

// A record can hold a commit abbreviated, so two names match when the shorter one starts the longer one.
function isSameCommit(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  return short.length >= SHORT && long.startsWith(short)
}
