import { stepAfterCheck } from './closes'
import { checkLedger } from './commit'
import { promptOf } from './dispatch'
import {
  codeOf,
  endedOf,
  failedChecks,
  isTaskClosed,
  journal,
  journalClaimsBack,
  type LaneRef,
  laneOf,
  lanesOf,
  readLaneItems,
  readState,
  takeLease,
  takeNew,
  taskIds,
  unseenNotes,
  writeState,
} from './lanes'
import { isHeldElsewhere, isHolder, leased } from './lease'
import { type Locked, withLock } from './lock'
import { limitTokens } from './models'
import type { Call, Input, Ports } from './ports'
import { prepOf, prepsOf } from './preps'
import { bind, boundOf, codePathOf, leasesIn, processKeyOf, type Project } from './project'
import { laneFolderOf, numberText, revParse } from './records'
import { Refusal } from './refusal'
import { isSettled, KINDS, loadHeads } from './registry'
import { eyeLines, forTheEye, loadRulings, prepRulingsFile } from './rulings'
import { textOf } from './schema'
import { projectFor, readLeniently } from './selection'
import { loadStages, type Stage, stageList, stagesOf } from './stages'
import type { PrepFile, Profile, State } from './types'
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

/** The one line of the lane that the session is bound to, or undefined for a session bound to no lane. */
export async function statusLine(ports: Ports, call: Call): Promise<string | undefined> {
  return statusLineOf(ports, call, await projectFor(ports, call))
}

/** The line of `statusLine` in the project of the call, which the caller resolved. */
export async function statusLineOf(
  ports: Ports,
  call: Call,
  project: Project | undefined,
): Promise<string | undefined> {
  const bound = project === undefined ? undefined : await boundOf(ports, call, project)
  const number = bound !== undefined && 'lane' in bound ? bound.lane : undefined
  if (project === undefined || number === undefined) return undefined
  const lane = await laneOf(ports, project, number)
  const { state, notes } = await withLock(ports, project.gitDir, async locked => {
    const state = await readState(locked, lane)
    // Counted without taking the notes up, so that the next status or stage move of the main loop still answers them.
    return { state, notes: (await unseenNotes(locked, lane, state.inbox_seen ?? [])).length }
  })
  const ids = taskIds(state.tasks)
  const closed = ids.filter(id => isTaskClosed(state.tasks[id]?.state)).length
  return [
    `lane ${numberText(lane.number)}`,
    `stage ${state.stage}`,
    `tasks ${closed} closed, ${ids.length - closed} open`,
    `Fable ${state.fable_use ?? 0} of ${project.profile.staffing.fable_limit}`,
    `inbox ${notes} new`,
  ].join(' · ')
}

/** One lane line of the row, with the number of its lane. */
export type BandLine = { lane: number; text: string }

/** The detail of a lane that the process holds: its number, the title of its pane and the lines of the body. */
export type LaneDetail = { lane: number; title: string; lines: string[] }

/**
 * What the band shows for a process: the head line, one line per held lane in the order of the lane numbers, and the
 * detail of the lane that the caller named, where the process holds that lane.
 */
export type Band = { head: string; lanes: BandLine[]; detail?: LaneDetail }

/**
 * The band of the process of `ports`, or undefined where the process holds no lane. `detailOf` names the lane whose
 * detail the caller asks for. The product is the one of the lease notes, which are read before any record, so a process
 * with no note takes no lock, and a noted path whose records do not read answers undefined. Binds no session, takes no
 * lease and takes up no inbox note.
 */
export async function bandOf(ports: Ports, detailOf?: number): Promise<Band | undefined> {
  const notes = leasesIn(await ports.store.get(processKeyOf(ports)))
  const [first] = notes
  if (first === undefined) return undefined
  const project = (await readLeniently(ports, first.product))?.project
  if (project === undefined) return undefined
  const numbers = notes
    .filter(note => note.product === first.product)
    .map(note => note.lane)
    .sort((a, b) => a - b)
  return withLock(ports, project.gitDir, async locked => {
    const lanes: BandLine[] = []
    let detail: LaneDetail | undefined
    for (const number of numbers) {
      // A lane_open whose commit failed notes the lease of a lane that the product never got.
      if ((await laneFolderOf(locked, project.product, number)) === undefined) continue
      const lane = await laneOf(locked, project, number)
      const state = await readState(locked, lane)
      if (state.closed !== undefined || !isHolder(locked, state)) continue
      const unseen = (await unseenNotes(locked, lane, state.inbox_seen ?? [])).length
      const ids = taskIds(state.tasks)
      const closed = ids.filter(id => isTaskClosed(state.tasks[id]?.state)).length
      const text = [
        `lane ${numberText(number)} ${lane.file.name}`,
        `stage ${state.stage}`,
        `tasks ${closed} closed, ${ids.length - closed} open`,
        `Fable ${state.fable_use ?? 0} of ${project.profile.staffing.fable_limit}`,
        `inbox ${unseen} new`,
      ].join(' · ')
      lanes.push({ lane: number, text })
      if (number === detailOf) detail = await laneDetail(locked, project, lane, state, unseen)
    }
    if (lanes.length === 0) return undefined
    return { head: `pipeline · ${project.profile.project}`, lanes, ...(detail === undefined ? {} : { detail }) }
  })
}

async function laneDetail(
  locked: Locked,
  project: Project,
  lane: LaneRef,
  state: State,
  unseen: number,
): Promise<LaneDetail> {
  const byState = Object.entries(tasksByState(state.tasks)).sort(([a], [b]) => (a < b ? -1 : 1))
  const items = (await readLaneItems(locked, lane)).filter(item => item.state === 'open')
  const { eye, eye_journal } = await forTheEye(locked, lane)
  const use = useOf(state, project.profile)
  const stages = stagesOf(await loadStages(locked), lane.file.kind)
  const next = await nextStep(locked, lane, state, stages.find(stage => stage.id === state.stage))
  return {
    lane: lane.number,
    title: `lane ${numberText(lane.number)} ${lane.file.name}`,
    lines: [
      `stage ${state.stage}`,
      ...detailField('tasks', byState.map(([name, ids]) => `${name} ${ids.join(', ')}`)),
      ...detailField('fix rounds', fixRounds(state.tasks).map(({ task, round }) => `task ${task} round ${round}`)),
      ...detailField('waiting', waitingOf(state, project.profile)),
      `inbox: ${unseen} unseen`,
      ...detailField('items', items.map(item => `${item.id} ${item.title}`)),
      `use: Fable ${use.fable} of ${use.limit} · all ${use.all} · controller ${use.controller}`,
      ...detailField("for the owner's eye", [...eye, ...eye_journal.map(printLine)]),
      `next: ${next}`,
    ],
  }
}

function detailField(label: string, entries: readonly string[]): string[] {
  return entries.length === 0 ? [`${label}: none`] : entries.map(entry => `${label}: ${entry}`)
}

/**
 * With `isTake`, the call moves the lease to its session on the owner's word, and the journal marks the move and the
 * claims that it released for the owner's eye.
 */
async function laneStatus(ports: Ports, project: Project, call: Call, lane: LaneRef, isTake: boolean): Promise<string> {
  const isMainLoop = call.agentId === undefined
  const { state, taken, isBinding, inbox, items, eye } = await withLock(ports, project.gitDir, async locked => {
    const read = await readState(locked, lane)
    const taken = isTake ? await takeLease(locked, project.product, call, lane, read) : undefined
    // A note that a role agent took up would never reach the controller, and a closed lane gets no further commit to
    // take the journal line of a note along. A session of a process that does not hold the lane only looks, so the
    // notes stay for the holder and its turns count nowhere.
    const isTaking = isMainLoop && read.closed === undefined && (taken !== undefined || !isHeldElsewhere(locked, read))
    let state = read
    // A status writes only where the lease changes hands or session, or new notes wait, so the holder still looks at
    // its lane while the checkout of the records is in a merge or on another branch. The time of the lease then moves
    // on with the next call that writes.
    const isLeaseChange = taken !== undefined || !isHolder(locked, read) || read.lease?.session !== call.sessionId
    const hasNotes = isTaking && (await unseenNotes(locked, lane, read.inbox_seen ?? [])).length > 0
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
    const items = (await readLaneItems(locked, lane)).filter(item => item.state === 'open')
    const isBinding = isMainLoop && (read.closed !== undefined || isTaking)
    return { state, taken, isBinding, inbox, items, eye: await forTheEye(locked, lane) }
  })
  if (isBinding) await bind(ports, call, project, { lane: lane.number })
  const stages = stagesOf(await loadStages(ports), lane.file.kind)
  // A closed lane can name a code repository that left the profile after its close.
  const code = codeOf(project, lane)
  const { lease } = state
  return print({
    lane: lane.number,
    name: lane.file.name,
    stage: state.stage,
    head: (await revParse(ports, lane.file.worktree, ['--short', 'HEAD'])) ?? null,
    code_path: code === undefined ? null : codePathOf(project, code),
    closed: state.closed,
    lease: lease === undefined ? null : { session: lease.session, at: lease.at, yours: lease.token === ports.process },
    // The controller of a crashed session no longer holds the prompts of the runs that the take set back to prepared.
    released: releasedRuns(project, state, taken?.released ?? []),
    ...endedOf(taken?.ended ?? []),
    tasks: tasksByState(state.tasks),
    fix_rounds: fixRounds(state.tasks),
    waiting: waitingOf(state, project.profile),
    inbox,
    items,
    use: useOf(state, project.profile),
    ...eye,
    next: await nextStep(ports, lane, state, stages.find(stage => stage.id === state.stage)),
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
  const runs = Object.entries(file.dispatches ?? {}).filter(([, run]) => run.state !== 'ended')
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

function waitingOf(state: State, profile: Profile): string[] {
  const waiting: string[] = []
  const { staffing } = state
  if (staffing?.state === 'waiting') {
    waiting.push(
      `The staffing option ${staffing.option} waits for the owner's words, at an estimate of ${staffing.estimate} ` +
        `tokens on Fable-type models above the limit ${profile.staffing.fable_limit}.`,
    )
  }
  for (const id of taskIds(state.tasks)) {
    if (state.tasks[id]?.state === 'waiting') {
      waiting.push(`Task ${id} waits for a ruling after a report of blocked or needs-ruling.`)
    }
  }
  return waiting
}

function useOf(state: State, profile: Profile): { fable: number; limit: number; all: number; controller: number } {
  let all = 0
  let controller = 0
  for (const [counter, totals] of Object.entries(state.usage ?? {})) {
    const use = totals === undefined ? 0 : limitTokens(totals)
    if (counter === 'controller') controller += use
    else all += use
  }
  return { fable: state.fable_use ?? 0, limit: profile.staffing.fable_limit, all, controller }
}

async function nextStep(ports: Ports, lane: LaneRef, state: State, stage: Stage | undefined): Promise<string> {
  const label = `lane ${numberText(lane.number)}`
  if (state.closed !== undefined) return `None, since ${label} closed at ${state.closed.at}.`
  if (state.staffing?.state === 'waiting') {
    return "Show the owner the proposal of staffing_propose, then call staffing_apply with the owner's words."
  }
  const waiting = taskIds(state.tasks).find(id => state.tasks[id]?.state === 'waiting')
  if (waiting !== undefined) {
    return (
      `Rule on task ${waiting} with ruling_add, or take its question to the owner and record the owner's ruling, ` +
      'then dispatch its next run.'
    )
  }
  const [failed] = failedChecks(state.checks ?? [], state.stage)
  // A session that takes the lane up again never saw the answer of check_record, so the status gives the same step.
  if (failed !== undefined) return stepAfterCheck(ports, lane, state.stage, failed)
  if (stage === undefined) return `Move ${label} to a stage of its kind with lane_stage.`
  return `Follow the skill ${stage.skill} at the stage ${stage.id}.`
}
