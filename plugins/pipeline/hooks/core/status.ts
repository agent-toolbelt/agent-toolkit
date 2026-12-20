import type {
  PipelineDetail,
  PipelineEye,
  PipelineLane,
  PipelineNote,
  PipelineRun,
  PipelineTask,
  PipelineWait,
} from '../../types'
import { isFullGate, rerunStep, stepAfterCheck } from './closes'
import { checkLedger } from './commit'
import { promptOf } from './dispatch'
import { senderLabel } from './inbox'
import { pullRequestsOf, stageStep } from './landing'
import {
  codeOf,
  endedOf,
  failedChecks,
  heldLane,
  isOpenRun,
  isTaskClosed,
  journal,
  journalClaimsBack,
  type LaneRef,
  laneOf,
  lanesOf,
  PLAN,
  parseRef,
  readLaneItems,
  readNote,
  readState,
  takeLease,
  takeNew,
  taskIds,
  unseenNotes,
  writeState,
} from './lanes'
import { isHeldElsewhere, isHolder, leased } from './lease'
import { type Locked, withLock } from './lock'
import { readOutline } from './plan'
import type { Call, Input, Ports } from './ports'
import { prepOf, prepsOf } from './preps'
import { bind, boundOf, codePathOf, leasesOf, processKeyOf, type Project } from './project'
import { numberText, readText, revParse, stamp } from './records'
import { Refusal } from './refusal'
import { isSettled, KINDS, loadHeads } from './registry'
import { eyeLines, forTheEye, loadRulings, markedForTheEye, prepRulingsFile, type Ruling } from './rulings'
import { textOf } from './schema'
import { readLeniently } from './selection'
import { loadStages, type Stage, stageList, stagesOf } from './stages'
import type { LaneItem, PrepFile, State } from './types'
import { laneUse, modelUse } from './usage'
import { print, printLine } from './yaml'

type Tasks = State['tasks']

type PrepLaneRow = { name: string; lane: number | null; stage: string | null; closed: boolean }

/**
 * Answers where a lane or a prep stands, or the project when the input names neither. A call of the main loop that
 * names a lane binds the session to it, takes the lease of a free lane or moves the lease of its process to its
 * session, and takes up the inbox notes that the lane had not seen, unless another process holds the lane. One that
 * names a prep binds the session to the prep, except a session bound to a lane of the project that has not closed,
 * which keeps its lane unless the call gives bind.
 */
export async function statusText(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const number = input['lane'] as number | undefined
  const prep = textOf(input, 'prep')
  const isTake = input['take'] === true
  if (number !== undefined && prep !== undefined) {
    throw new Refusal(
      'A status is of one lane or one prep, and the call names both.',
      'Call again with lane or prep, or with neither for the project.',
    )
  }
  if (isTake && number === undefined) {
    throw new Refusal('take moves the lease of a lane, and the call names no lane.', 'Call again with lane and take.')
  }
  if (number !== undefined) return laneStatus(ports, project, call, await laneOf(ports, project, number), isTake)
  if (prep !== undefined) return prepStatus(ports, project, call, prep, input['bind'] === true)
  return projectStatus(ports, project)
}

/**
 * What the band shows for a process: each held lane in the order of the lane numbers, and the detail of the lane that
 * the caller named, where the process holds that lane.
 */
type Band = { lanes: PipelineLane[]; detail?: PipelineDetail }

/**
 * The band of the process of `ports`, or undefined where the process holds no lane. `detailOf` names the lane whose
 * detail the caller asks for. The product is the one of the lease notes, which are read before any record, so a process
 * with no note takes no lock, and a noted path whose records do not read answers undefined. `known` is a project that
 * the caller resolved, which the band takes where its product is the one of the notes. Binds no session, takes no lease
 * and takes up no inbox note.
 */
export async function bandOf(ports: Ports, detailOf?: number, known?: Project): Promise<Band | undefined> {
  const leases = leasesOf(await ports.store.get(processKeyOf(ports)))
  if (leases === undefined) return undefined
  const { product, lanes: noted } = leases
  const project = known?.product === product ? known : (await readLeniently(ports, product))?.project
  if (project === undefined) return undefined
  const numbers = noted.sort((a, b) => a - b)
  return withLock(ports, project.gitDir, async locked => {
    const lanes: PipelineLane[] = []
    let detail: PipelineDetail | undefined
    for (const number of numbers) {
      const held = await heldLane(locked, project, number)
      if (held === undefined) continue
      const { lane, state } = held
      const unseen = await unseenNotes(locked, lane, state.inbox_seen)
      const line = bandLane(lane, state, unseen.length)
      lanes.push(line)
      if (number === detailOf) detail = await laneDetail(locked, project, lane, state, line, unseen)
    }
    if (lanes.length === 0) return undefined
    return { lanes, ...(detail === undefined ? {} : { detail }) }
  })
}

/** The lane of the row for `lane`, where `notes` counts the inbox notes that the lane has not seen. */
function bandLane(lane: LaneRef, state: State, notes: number): PipelineLane {
  const ids = taskIds(state.tasks)
  return {
    lane: lane.number,
    name: lane.file.name,
    stage: state.stage,
    tasks: { closed: ids.filter(id => isTaskClosed(state.tasks[id]?.state)).length, total: ids.length },
    // The row goes into $.state, so each check keeps the keys of PipelineCheck alone.
    failed: failedChecks(state.checks, state.stage).map(({ kind, name }) => ({ kind, name })),
    waiting: waitsOf(state),
    runs: runsOf(state),
    notes,
  }
}

/**
 * The detail of `lane` for the pane, which holds `line`, the line of the lane in the row, and the notes of `unseen`,
 * the names of the notes that the lane has not seen.
 */
async function laneDetail(
  locked: Locked,
  project: Project,
  lane: LaneRef,
  state: State,
  line: PipelineLane,
  unseen: readonly string[],
): Promise<PipelineDetail> {
  const stages = stagesOf(await loadStages(locked), lane.file.kind)
  const marked = await markedForTheEye(locked, lane)
  const inbox: PipelineNote[] = []
  for (const name of unseen) {
    const entry = await readNote(locked, lane, name)
    inbox.push({ from: senderLabel(entry.from), text: entry.text })
  }
  return {
    ...line,
    kind: lane.file.kind,
    code: lane.file.code,
    project: project.profile.project,
    stages: stages.map(stage => stage.id),
    next: await nextStep(locked, lane, state, stages, project.profile.gates.full),
    taskRows: await taskRowsOf(locked, lane, state),
    inbox,
    items: (await openLaneItems(locked, lane)).map(({ id, title }) => ({ id, title })),
    // The detail goes into $.state, so each model keeps the keys of PipelineUse alone.
    use: modelUse(marked.journal).map(({ model, in: input, out, cache_read, cache_write, cache_write_1h }) => ({
      model,
      in: input,
      out,
      cache_read,
      cache_write,
      cache_write_1h,
    })),
    eye: eyeOf(marked),
    at: stamp(await locked.clock.now()),
  }
}

/**
 * The rulings of the lane for the owner's eye under their ids, then the marked journal lines under their events with
 * their times. The text of a journal line holds its other keys in the order of the line.
 */
function eyeOf({ rulings, lines }: { rulings: Ruling[]; lines: Array<Record<string, unknown>> }): PipelineEye[] {
  return [
    ...rulings.map(ruling => ({ label: ruling.id, text: ruling.text })),
    ...lines.map(line => ({
      label: String(line['event']),
      text: Object.entries(line)
        .filter(([key]) => key !== 'at' && key !== 'event' && key !== 'eye')
        .map(([key, value]) => `${key} ${valueText(value)}`)
        .join(' · '),
      at: String(line['at']),
    })),
  ]
}

/** A value of a journal line: a list or a mapping in the flow form of YAML, as the journal writes it. */
function valueText(value: unknown): string {
  return typeof value === 'object' && value !== null ? printLine(value) : String(value)
}

/**
 * Each task of the state in the order of the ids, with the title of the outline row of its id. A task gets the title
 * `''` where `plan.md` is absent, its outline does not parse or it holds no row of that id, since an author edits the
 * plan while the state holds the tasks, and a refresh in that span still draws the lane.
 */
async function taskRowsOf(locked: Locked, lane: LaneRef, state: State): Promise<PipelineTask[]> {
  const text = await readText(locked, `${lane.folder}/${PLAN}`)
  const rows = text === undefined ? [] : (readOutline(text)?.tasks ?? [])
  const titles = new Map(rows.map(row => [row.id, row.title]))
  return taskIds(state.tasks).flatMap(id => {
    const task = state.tasks[id]
    return task === undefined ? [] : [{ id, title: titles.get(id) ?? '', state: task.state, round: task.round }]
  })
}

async function openLaneItems(locked: Locked, lane: LaneRef): Promise<LaneItem[]> {
  return (await readLaneItems(locked, lane)).filter(item => item.state === 'open')
}

/**
 * With `isTake`, the call moves the lease to its session on the owner's word, and the journal marks the move and the
 * claims that it released for the owner's eye.
 */
async function laneStatus(ports: Ports, project: Project, call: Call, lane: LaneRef, isTake: boolean): Promise<string> {
  const isMainLoop = call.agentId === undefined
  // Before the lock, so a refusal of a hand-edited lane.yaml comes before the write of the lease, the take of the inbox
  // notes and the binding of the session.
  const pullRequests = pullRequestsOf(ports, project.profile, lane)
  const records = await withLock(ports, project.gitDir, async locked => {
    const read = await readState(locked, lane)
    const taken = isTake ? await takeLease(locked, project.product, call, lane, read) : undefined
    // A note that a role agent took up would never reach the controller, and a closed lane gets no commit after the one
    // of its closing turn to take the journal line of a note along. A session of a process that does not hold the lane
    // only looks, so the notes stay for the holder and its turns count nowhere.
    const isTaking = isMainLoop && read.closed === undefined && (taken !== undefined || !isHeldElsewhere(locked, read))
    let state = read
    const isNewHolder = !isHolder(locked, read) || read.lease.session !== call.sessionId
    // A status writes only where the lease changes hands or session, or new notes wait, so the holder still looks at
    // its lane while the checkout of the records is in a merge or on another branch. The time of the lease then moves
    // on with the next call that writes.
    const isLeaseChange = taken !== undefined || isNewHolder
    // The holder before the call decides, since a take by the session that holds the lane gets a take result again,
    // and a list keyed on the take would hand the resume commands out twice.
    const isMoved = isTaking && isNewHolder
    const hasNotes = isTaking && (await unseenNotes(locked, lane, read.inbox_seen)).length > 0
    if (isTaking && (isLeaseChange || hasNotes)) {
      await checkLedger(locked, project)
      state = taken?.state ?? (await leased(locked, project.product, call, lane, read))
      await writeState(locked, lane, state)
    }
    if (taken?.from !== undefined) {
      const { from, released, ended } = taken
      await journal(locked, lane, { event: 'lease', from, eye: true })
      await journalClaimsBack(locked, lane, from, released, ended)
    }
    const inbox = isTaking ? await takeNew(locked, lane, state) : undefined
    const items = await openLaneItems(locked, lane)
    const isBinding = isMainLoop && (read.closed !== undefined || isTaking)
    return { state, taken, isBinding, isMoved, inbox, items, ...(await forTheEye(locked, lane)) }
  })
  const { state, taken, isBinding, isMoved, inbox, items, marks, journal: lines } = records
  if (isBinding) await bind(ports, call, project, { lane: lane.number })
  const stages = stagesOf(await loadStages(ports), lane.file.kind)
  // A closed lane can name a code repository that left the profile after its close.
  const code = codeOf(project, lane)
  const resume = isMoved && code !== undefined ? code.resume : []
  const { lease } = state
  const use = laneUse(state, lines)
  return print({
    lane: lane.number,
    name: lane.file.name,
    stage: state.stage,
    head: (await revParse(ports, lane.file.worktree, ['--short', 'HEAD'])) ?? null,
    code_path: code === undefined ? null : codePathOf(project, code),
    ...(pullRequests.length > 0 ? { pull_requests: pullRequests } : {}),
    closed: state.closed,
    lease: lease === undefined ? null : { session: lease.session, at: lease.at, yours: lease.token === ports.process },
    ...(resume.length > 0 ? { resume } : {}),
    // The controller of a crashed session no longer holds the prompts of the runs that the take set back to prepared.
    released: releasedRuns(project, state, taken?.released ?? []),
    ...endedOf(taken?.ended ?? []),
    tasks: tasksByState(state.tasks),
    fix_rounds: fixRounds(state.tasks),
    waiting: waitingOf(state),
    inbox,
    items,
    use,
    ...marks,
    next: await nextStep(ports, lane, state, stages, project.profile.gates.full),
    stages: stageList(stages),
  })
}

/** Each run of `refs` with the prompt of its dispatch, which its spawn holds to, or undefined for no run. */
function releasedRuns(
  project: Project,
  state: State,
  refs: readonly string[],
): Array<{ ref: string; prompt: string }> | undefined {
  if (refs.length === 0) return undefined
  return refs.flatMap(ref => {
    const run = state.dispatches[ref]
    if (run === undefined) return []
    return [{ ref, prompt: promptOf(project.product, ref, run) }]
  })
}

async function prepStatus(ports: Ports, project: Project, call: Call, name: string, isMove: boolean): Promise<string> {
  const file = await prepOf(ports, project, name)
  const isMainLoop = call.agentId === undefined
  const bound = isMainLoop && !isMove ? await boundOf(ports, call, project) : undefined
  const boundLane = bound !== undefined && 'lane' in bound ? bound.lane : undefined
  const { lanes, isBoundOpen } = await withLock(ports, project.gitDir, async locked => {
    const lanes = await Promise.all(file.lanes.map(row => prepLaneRow(locked, project, row)))
    // A bound lane that does not read keeps its binding, so a status of a prep changes no binding on a guess.
    const isBoundOpen =
      boundLane !== undefined &&
      !(
        lanes.find(entry => entry.lane === boundLane)?.closed ??
        ((await laneStateOf(locked, project, boundLane))?.closed !== undefined)
      )
    return { lanes, isBoundOpen }
  })
  // A lane controller reads its prep too, and its inbox notes and its usage go by the binding to its lane. A lane that
  // closed leaves its session no controller work, so that binding gives way to the prep. A session that takes up the
  // work of the prep, such as the walk of its questions, moves to it with bind, so that its notes name the prep as
  // their sender.
  if (isMainLoop && !isBoundOpen) await bind(ports, call, project, { prep: name })
  const runs = Object.entries(file.dispatches ?? {}).filter(([, run]) => isOpenRun(run))
  const rulings = await loadRulings(ports, prepRulingsFile(project, name))
  return print({
    prep: name,
    state: file.state,
    scope: file.scope,
    lanes,
    runs: Object.fromEntries(runs),
    eye: eyeLines(rulings),
    next: file.next ?? 'No next step is on record. Set one with prep_set.',
  })
}

async function laneStateOf(locked: Locked, project: Project, number: number): Promise<State | undefined> {
  return laneOf(locked, project, number)
    .then(lane => readState(locked, lane))
    .catch(() => undefined)
}

async function prepLaneRow(locked: Locked, project: Project, row: PrepFile['lanes'][number]): Promise<PrepLaneRow> {
  // A status only reports, so a row whose lane does not read answers stage null and closed false.
  const state = row.lane === null ? undefined : await laneStateOf(locked, project, row.lane)
  return {
    name: row.name,
    lane: row.lane,
    stage: state === undefined ? null : state.stage,
    closed: state?.closed !== undefined,
  }
}

async function projectStatus(ports: Ports, project: Project): Promise<string> {
  const lanes = await withLock(ports, project.gitDir, async locked => {
    const listed = await lanesOf(locked, project)
    const reads = await Promise.allSettled(listed.map(async lane => ({ lane, state: await readState(locked, lane) })))
    // In the order of the listing, as in lanesOf, so that the first lane of the listing whose state fails to read
    // surfaces.
    const open: Array<{ lane: number; name: string; stage: string }> = []
    for (const read of reads) {
      if (read.status === 'rejected') throw read.reason
      const { lane, state } = read.value
      if (state.closed === undefined) open.push({ lane: lane.number, name: lane.file.name, stage: state.stage })
    }
    return open
  })
  // A parked prep keeps its scope assigned in the register, so it stays in the list with its state.
  const preps = (await prepsOf(ports, project))
    .filter(prep => prep.state !== 'handed-over')
    .map(prep => ({ prep: prep.prep, state: prep.state, next: prep.next }))
  const open = (await loadHeads(ports, project)).filter(head => !isSettled(head.state))
  const register: Record<string, string[]> = {}
  for (const kind of KINDS) {
    const items = open.filter(head => head.kind === kind)
    if (items.length > 0) register[kind] = items.map(head => `${head.id} ${head.state}: ${head.title}`)
  }
  return print({ lanes, preps, register })
}

function tasksByState(tasks: Tasks): Record<string, number[]> {
  const byState: Record<string, number[]> = {}
  for (const id of taskIds(tasks)) {
    const state = tasks[id]?.state
    if (state !== undefined) (byState[state] ??= []).push(id)
  }
  return byState
}

function fixRounds(tasks: Tasks): Array<{ task: number; round: number }> {
  return taskIds(tasks).flatMap(task => {
    const row = tasks[task]
    return row !== undefined && row.round > 0 && !isTaskClosed(row.state) ? [{ task, round: row.round }] : []
  })
}

/** The staffing that waits for the owner's words, then each task that waits for a ruling, in the order of the ids. */
function waitsOf(state: State): PipelineWait[] {
  const waits: PipelineWait[] = []
  const { staffing } = state
  if (staffing?.state === 'waiting') waits.push({ kind: 'staffing', option: staffing.option })
  for (const id of taskIds(state.tasks)) {
    if (state.tasks[id]?.state === 'waiting') waits.push({ kind: 'task', task: id })
  }
  return waits
}

function waitingOf(state: State): string[] {
  return waitsOf(state).map(wait =>
    wait.kind === 'staffing'
      ? `The staffing option ${wait.option} waits for the owner's words.`
      : `Task ${wait.task} waits for a ruling after a report of blocked or needs-ruling.`,
  )
}

/** Each run of the lane that has not ended, in the order of the map. */
function runsOf(state: State): PipelineRun[] {
  return Object.entries(state.dispatches).flatMap(([ref, run]) => {
    if (!isOpenRun(run)) return []
    const { purpose, task, n } = parseRef(ref)
    return [
      {
        purpose,
        ...(task === undefined ? {} : { task }),
        n,
        role: run.role,
        model: run.model,
        state: run.state,
        ...(run.started_at === undefined ? {} : { since: run.started_at }),
      },
    ]
  })
}

/** The next step of `lane`, where `gate` is the command that gates.full holds in the profile of the call. */
async function nextStep(
  ports: Ports,
  lane: LaneRef,
  state: State,
  stages: readonly Stage[],
  gate: string,
): Promise<string> {
  const label = `lane ${numberText(lane.number)}`
  if (state.closed !== undefined) return `None, since ${label} closed at ${state.closed.at}.`
  if (state.staffing?.state === 'waiting') {
    return "Show the owner the table of staffing_propose, then call staffing_apply with the owner's words."
  }
  const waiting = taskIds(state.tasks).find(id => state.tasks[id]?.state === 'waiting')
  if (waiting !== undefined) {
    return (
      `Rule on task ${waiting} with ruling_add, or take its question to the owner and record the owner's ruling, ` +
      'then dispatch its next run.'
    )
  }
  const [failed] = failedChecks(state.checks, state.stage)
  // A session that takes the lane up again never saw the answer of check_record, so the status gives the same step.
  if (failed !== undefined) return stepAfterCheck(ports, lane, state.stage, failed)
  // lane_close reads the runs of the gate full at each stage and counts none under another command, so the newest run
  // of any stage decides, also for a lane that passed at final-gate and waits at landing.
  const rerun = rerunStep(state.checks.findLast(isFullGate), gate)
  if (rerun !== undefined) return rerun
  const stage = stages.find(entry => entry.id === state.stage)
  if (stage === undefined) return `Move ${label} to a stage of its kind with lane_stage.`
  return stageStep(lane, stage)
}
