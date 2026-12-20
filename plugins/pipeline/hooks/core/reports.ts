import { withRecords } from './commit'
import { runOf } from './dispatch'
import {
  attemptOf,
  hasStarted,
  isTaskClosed,
  ITEMS,
  journal,
  type LaneRef,
  laneOf,
  openLeased,
  openState,
  parseRef,
  readLaneItems,
  taskFolder,
  writeLaneItems,
  writeState,
} from './lanes'
import { leased } from './lease'
import type { Locked } from './lock'
import type { Call, Input, Ports } from './ports'
import { changePrep, prepPath } from './preps'
import type { Project } from './project'
import type { Purpose } from './purposes'
import { fromRecord, joinWith, NOTES, nextId, numberText, stamp, toRecord, writeText } from './records'
import { Refusal } from './refusal'
import { type NewItem, putItem } from './registry'
import { isBlocking, isDone, reportName, reportText, statusesOf, TASK_PURPOSES } from './reportform'
import { clearableTextOf, isMapping, isText, neededText, textOf, textsOf } from './schema'
import type { Dispatch, Finding, ItemHead, LaneItem, ReportHead, Role, State } from './types'
import { print } from './yaml'

export const ITEM_STATES: ReadonlyArray<LaneItem['state']> = ['declined', 'filed', 'fixed', 'open']
/** The states that the report of a minor pass gives a lane item of its brief. */
export const PASS_STATES: ReadonlyArray<LaneItem['state']> = ['declined', 'fixed']
export const SEVERITIES: ReadonlyArray<Finding['severity']> = ['critical', 'important', 'minor']

const CONTROLLER = 'controller'
const MINOR_PASS: Purpose = 'minor-pass'
const TRIAGE_DRAFT: Purpose = 'triage-draft'
/** The folder of the report of a run of the lane outside a task, by purpose, and `reviews` for each other purpose. */
const REVIEW_FOLDERS: Readonly<Record<string, string>> = {
  'final-review': 'reviews/final',
  'simplify-angle': 'reviews/simplify',
  'test-gate-scan': 'reviews/test-gate',
  [TRIAGE_DRAFT]: 'reviews/pull-request',
}
const REVIEWS = 'reviews'

type TaskState = State['tasks'][number]['state']
/** A lane item before it has its id. */
type Point = Omit<LaneItem, 'id'>
/** The fields of a lane item that a call of `item_set` gives. A null clears the key. */
type Fields = { task?: number | null; title?: string; site?: string; state?: LaneItem['state']; note?: string | null }
/** An entry of item_states that passed its parse. */
type ItemState = { id: string; state: LaneItem['state']; note?: string }
/** A report whose input passed its checks, before the module knows its dispatch. */
type Report = {
  ref: string
  attempt: number
  status: ReportHead['status']
  commits: string[]
  findings: Finding[]
  itemStates: ItemState[]
  text: string
  questions: string[]
}

export async function submitReport(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const { ref, attempt } = await runOfCall(ports, project, call, input)
  const { scope, lane, purpose } = parseRef(ref)
  const status = input['status'] as ReportHead['status']
  const statuses = statusesOf(purpose)
  if (!statuses.includes(status)) {
    throw new Refusal(
      `A report of the purpose ${purpose} takes no status ${String(status)}.`,
      `Call again with one of ${statuses.join(', ')}.`,
    )
  }
  if (input['item_states'] !== undefined && purpose !== MINOR_PASS) {
    throw new Refusal(
      `A report of the purpose ${purpose} takes no item_states, which a report of ${MINOR_PASS} gives.`,
      'Call again without item_states, and set a lane item with item_set.',
    )
  }
  // The reading run drafts from text that parties outside the lane write. A minor finding becomes a lane item, which
  // the close of the lane files in the register, so that text would reach the records with no ruling in between.
  if (input['findings'] !== undefined && purpose === TRIAGE_DRAFT) {
    throw new Refusal(
      `A report of the purpose ${TRIAGE_DRAFT} takes no findings, since a minor finding becomes a lane item.`,
      'Call again without findings, and put each request into a row of the text.',
    )
  }
  const itemStates = itemStatesOf(input['item_states'])
  const text = neededText(input, 'text', 'A report')
  const findings = findingsOf(input['findings'])
  if (status === 'needs-fixes' && !findings.some(isBlocking)) {
    throw new Refusal(
      'A report of needs-fixes needs a critical or important finding, because a minor finding starts no fix round.',
      'Call again with approved, or mark the finding that needs a fix as critical or important.',
    )
  }
  const questions = textsOf(input['questions'], 'questions')
  if (status === 'done' && questions.length > 0) {
    throw new Refusal(
      'A report of done holds no question, since the controller reads no report at done.',
      'Call again with done-with-concerns.',
    )
  }
  const report: Report = {
    ref,
    attempt,
    status,
    commits: textsOf(input['commits'], 'commits'),
    findings,
    itemStates,
    text,
    questions,
  }

  if (lane === undefined) return prepReport(ports, project, call, scope, report)
  return laneReport(ports, project, call, await laneOf(ports, project, lane), report)
}

export async function setLaneItem(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const lane = await laneOf(ports, project, input['lane'] as number)
  const state = input['state'] as LaneItem['state'] | undefined
  const id = textOf(input, 'id')
  const fields: Fields = {
    task: input['task'] as number | null | undefined,
    title: textOf(input, 'title'),
    site: textOf(input, 'site'),
    state,
    note: clearableTextOf(input, 'note'),
  }
  return withRecords(ports, project, async locked => {
    const read = await openState(locked, lane)
    const state = await leased(locked, project.product, call, lane, read)
    const item = id === undefined ? await newItem(locked, lane, fields) : await changedItem(locked, lane, id, fields)
    if (state !== read) await writeState(locked, lane, state)
    await journal(locked, lane, { event: 'item', id: item.id, state: item.state })
    return print({ id: item.id, state: item.state })
  })
}

/**
 * Files each open lane item as a register item of the kind residual and marks it filed, with no commit, so that the
 * close of the lane commits the files. Answers the filed items, the changed register paths, relative to the product
 * repository, and the heads of the new register items as written.
 */
export async function fileOpenItems(
  locked: Locked,
  project: Project,
  lane: LaneRef,
): Promise<{ filed: LaneItem[]; paths: string[]; heads: ItemHead[] }> {
  const items = await readLaneItems(locked, lane)
  const kept: LaneItem[] = []
  const filed: LaneItem[] = []
  const paths: string[] = []
  const heads: ItemHead[] = []
  for (const item of items) {
    if (item.state !== 'open') {
      kept.push(item)
      continue
    }
    const change = await putItem(locked, project, residualOf(lane, item), lane.number)
    paths.push(...change.paths)
    heads.push(change.head)
    const done: LaneItem = { ...item, state: 'filed', register: change.id }
    kept.push(done)
    filed.push(done)
  }
  if (filed.length > 0) await writeLaneItems(locked, lane, kept)
  return { filed, paths, heads }
}

async function laneReport(ports: Ports, project: Project, call: Call, lane: LaneRef, report: Report): Promise<string> {
  const { ref, status, commits, findings, itemStates } = report
  const { task, purpose, n } = parseRef(ref)
  const nextStep =
    call.agentId === undefined
      ? undefined
      : 'Put the report into your answer to the controller, since the lane takes no more records.'
  const folder = task === undefined ? `${lane.folder}/${REVIEW_FOLDERS[purpose] ?? REVIEWS}` : taskFolder(lane, task)
  const path = `${folder}/${reportName(purpose, n)}`

  return withRecords(ports, project, async locked => {
    // A role agent takes no lease, so its report lands whatever process holds the lane.
    const state = await openLeased(locked, project, call, lane, nextStep)
    // The checks come ahead of the write of the report file, since a refusal inside the lock leaves each file that the
    // call wrote as it stands. The check of the dispatch comes first, so that a second call of a report on record,
    // whose items the first call set, gets the refusal that names the report. The check of a pass at done comes last,
    // since it reads the items with the states of the report.
    const opened = openDispatch(project, call, state.dispatches[ref], report)
    const laneItems = purpose === MINOR_PASS ? await readLaneItems(locked, lane) : []
    const passed = itemStates.length === 0 ? undefined : passedItems(lane, laneItems, itemStates)
    if (purpose === MINOR_PASS && status === 'done') refuseQuietPass(passed ?? laneItems, itemStates)
    const recorded = await writeReport(locked, project, call, opened, report, path)
    if (passed !== undefined) await writeLaneItems(locked, lane, passed)

    const minor = findings.filter(finding => finding.severity === 'minor')
    const points = minor.map(
      ({ title, site, fix }): Point => ({ task, source: purpose, title, site, fix, state: 'open' }),
    )
    const items = points.length === 0 ? [] : await addItemsLocked(locked, lane, points)

    const row = task === undefined ? undefined : state.tasks[task]
    // A report that comes in after the close of its task leaves the row as the close wrote it, so the task neither
    // reopens nor gains a commit that its close did not see. The journal line keeps those commits.
    const isLate = row !== undefined && isTaskClosed(row.state)
    // The state of a task follows the runs that work on it, those of TASK_PURPOSES, and among them the one dispatched
    // last. A report of another purpose, such as a read, and a report of a run that a later such run followed add their
    // commits and leave the state as it is.
    const refs = Object.keys(state.dispatches)
    const isFollowed = refs.slice(refs.indexOf(ref) + 1).some(key => {
      const later = parseRef(key)
      return later.task === task && TASK_PURPOSES.includes(later.purpose)
    })
    const movesState = TASK_PURPOSES.includes(purpose) && !isFollowed
    const tasks =
      task === undefined || row === undefined || isLate
        ? state.tasks
        : {
            ...state.tasks,
            [task]: {
              ...row,
              state: movesState ? (taskStateAfter(recorded.role, status) ?? row.state) : row.state,
              commits: [...new Set([...row.commits, ...commits])],
            },
          }
    const dispatches = { ...state.dispatches, [ref]: recorded }
    await writeState(locked, lane, { ...state, tasks, dispatches })
    const file = path.slice(lane.folder.length + 1)
    const ids = items.length === 0 ? undefined : items.map(item => item.id)
    const late = isLate && commits.length > 0 ? commits : undefined
    await journal(
      locked,
      lane,
      { event: 'report', ref, status, file, items: ids, commits: late },
      ...itemStates.map(entry => ({ event: 'item', id: entry.id, state: entry.state })),
    )
    return print({ path, items: ids })
  })
}

// A prep keeps no lane items, so the minor findings of its run stay in the head of the report.
async function prepReport(ports: Ports, project: Project, call: Call, name: string, report: Report): Promise<string> {
  const { ref } = report
  const { purpose, n } = parseRef(ref)
  const path = `${prepPath(project, name)}/${NOTES}/${reportName(purpose, n)}`
  await changePrep(ports, project, name, async file => {
    const opened = openDispatch(project, call, file.dispatches?.[ref], report)
    const recorded = await writeReport(ports, project, call, opened, report, path)
    return { ...file, dispatches: { ...file.dispatches, [ref]: recorded } }
  })
  return print({ path })
}

async function writeReport(
  ports: Ports,
  project: Project,
  call: Call,
  opened: Dispatch,
  report: Report,
  path: string,
): Promise<Dispatch> {
  await writeText(ports, path, await reportOf(ports, call, opened, report))
  return { ...opened, state: 'ended' as const, report: toRecord(project.product, path) }
}

/**
 * The reference and the attempt of the dispatch that the report is for: the run of a role agent, or `ref` and `attempt`
 * of the main loop.
 */
async function runOfCall(
  ports: Ports,
  project: Project,
  call: Call,
  input: Input,
): Promise<{ ref: string; attempt: number }> {
  if (call.agentId === undefined) {
    const ref = textOf(input, 'ref')
    if (ref === undefined) {
      throw new Refusal(
        'A report of the main loop needs the reference of its dispatch.',
        'Call again with ref, as the answer of dispatch gave it.',
      )
    }
    const attempt = input['attempt'] as number | undefined
    if (attempt === undefined) {
      throw new Refusal(
        'A report of the main loop needs the attempt of its dispatch, which the answer of dispatch names.',
        'Call again with attempt.',
      )
    }
    return { ref, attempt }
  }
  const run = await runOf(ports, call.agentId, project.product)
  if (run === undefined) {
    throw new Refusal(
      `No dispatch of the project names the agent ${call.agentId}.`,
      'Hand your report to the controller in your answer.',
    )
  }
  return { ref: run.ref, attempt: run.attempt }
}

/**
 * The dispatch that `report` is for, or a refusal when no dispatch has its reference, when the dispatch on record is
 * another attempt, when a report of the dispatch is on record or when the dispatch never started. A dispatch that ended
 * with its turn and has no report on record takes its first one.
 */
function openDispatch(project: Project, call: Call, dispatch: Dispatch | undefined, report: Report): Dispatch {
  const { ref, attempt } = report
  if (dispatch === undefined) {
    throw new Refusal(`No dispatch has the reference ${ref}.`, 'Take the reference from the answer of dispatch.')
  }
  // The late answer of an earlier attempt would land as the report of the dispatch that took the reference again.
  const onRecord = attemptOf(dispatch)
  if (attempt !== onRecord) {
    throw new Refusal(
      `The dispatch ${ref} on record is attempt ${onRecord}, and the report is for attempt ${attempt}.`,
      call.agentId === undefined
        ? `Hand in the report of attempt ${onRecord}, or dispatch the run again for the work that the report holds.`
        : 'Put the report into your answer to the controller, since another attempt took the dispatch.',
    )
  }
  // A second report would add its minor findings again and could move an approved task back to review.
  if (dispatch.report !== undefined) {
    throw new Refusal(
      `The dispatch ${ref} has its report ${fromRecord(project.product, dispatch.report)} on record, and a ` +
        'dispatch takes one report.',
      'Leave the report on record as it is. A role agent hands what it adds to the controller in its answer, and ' +
        'the controller dispatches a new run for work that the report leaves open.',
    )
  }
  // A report of a run whose agent never started skips each check of the spawn, and task_close would then close a task
  // that no agent worked on. A record of a start that the engine answered counts as a start.
  if (dispatch.state !== 'started' && !hasStarted(dispatch)) {
    throw new Refusal(
      `The dispatch ${ref} is ${dispatch.state} with no start on record, so no agent of it wrote a report.`,
      'Spawn the prompt of the newest answer of dispatch for the run, and hand in the report of its agent.',
    )
  }
  return dispatch
}

async function reportOf(ports: Ports, call: Call, dispatch: Dispatch, report: Report): Promise<string> {
  const { ref, status, commits, findings } = report
  const agent = call.agentId ?? dispatch.agent ?? null
  const head: ReportHead = { ref, agent, status, at: stamp(await ports.clock.now()), commits, findings }
  return reportText(head, report.text, report.questions)
}

function taskStateAfter(role: Role, status: ReportHead['status']): TaskState | undefined {
  if (status === 'approved') return 'approved'
  if (status === 'needs-fixes') return 'fixes'
  if (status === 'blocked' || status === 'needs-ruling') return 'waiting'
  return role === 'implementer' && isDone(status) ? 'review' : undefined
}

async function newItem(locked: Locked, lane: LaneRef, fields: Fields): Promise<LaneItem> {
  const { task, title, site, state, note } = fields
  if (title === undefined || site === undefined) {
    throw new Refusal('A new lane item needs title and site.', 'Call again with both, or with the id of an item.')
  }
  const point: Point = {
    task: task ?? undefined,
    source: CONTROLLER,
    title,
    site,
    state: state ?? 'open',
    note: note ?? undefined,
  }
  const [item] = await addItemsLocked(locked, lane, [point])
  if (item === undefined) throw new Error(`The lane item ${title} was not added.`)
  return item
}

async function changedItem(locked: Locked, lane: LaneRef, id: string, fields: Fields): Promise<LaneItem> {
  const items = await readLaneItems(locked, lane)
  const earlier = items.find(entry => entry.id === id)
  if (earlier === undefined) {
    throw new Refusal(
      `The lane ${numberText(lane.number)} has no item ${id}.`,
      'Find the id among the items of the lane, which its status lists while they are open, and call again.',
    )
  }
  const item = withFields(earlier, fields)
  await writeLaneItems(locked, lane, items.map(entry => (entry.id === id ? item : entry)))
  return item
}

function withFields(earlier: LaneItem, fields: Fields): LaneItem {
  return {
    ...earlier,
    title: fields.title ?? earlier.title,
    site: fields.site ?? earlier.site,
    state: fields.state ?? earlier.state,
    task: fields.task === null ? undefined : (fields.task ?? earlier.task),
    note: fields.note === null ? undefined : (fields.note ?? earlier.note),
  }
}

/**
 * The lane items with the state of each entry of `itemStates` on its item, and the note of the entry where it gives
 * one, or a refusal for an entry whose id names no open item. The check goes by the open items, so a report does not
 * write over an item that item_set declined or fixed.
 */
function passedItems(lane: LaneRef, items: readonly LaneItem[], itemStates: readonly ItemState[]): LaneItem[] {
  const unopen = itemStates.find(entry => !items.some(item => item.id === entry.id && item.state === 'open'))
  if (unopen !== undefined) {
    throw new Refusal(
      `The lane ${numberText(lane.number)} has no open item ${unopen.id}, and a report of ${MINOR_PASS} sets the ` +
        'open items of its brief.',
      `Leave ${unopen.id} out of item_states, or give the id of the open item of your brief that you meant, and call ` +
        'again.',
    )
  }
  return items.map(item => {
    const entry = itemStates.find(({ id }) => id === item.id)
    return entry === undefined ? item : withFields(item, { state: entry.state, note: entry.note })
  })
}

/**
 * A refusal of a report of a minor pass at done that declines an item or leaves an item of the lane open, since the
 * controller reads no report at done, so nobody would rule the decline or the open item. `items` are the lane items
 * with the states of the report.
 */
function refuseQuietPass(items: readonly LaneItem[], itemStates: readonly ItemState[]): void {
  const declined = itemStates.filter(entry => entry.state === 'declined').map(entry => entry.id)
  const open = items.filter(item => item.state === 'open').map(item => item.id)
  const faults = [
    ...(declined.length === 0 ? [] : [`It declines ${declined.join(', ')}.`]),
    ...(open.length === 0 ? [] : [`It leaves ${open.join(', ')} open.`]),
  ]
  if (faults.length > 0) {
    throw new Refusal(
      `A report of ${MINOR_PASS} at done fixes each item of its brief, since the controller reads no report at done. ` +
        faults.join(' '),
      'Call again with done-with-concerns, and name each item that the run declined or left open in the text, with ' +
        'the reason.',
    )
  }
}

/**
 * Adds the points as lane items, each with the next id, and answers them. The lock of the caller covers the allocation,
 * so that two calls cannot hand out the same id.
 */
async function addItemsLocked(locked: Locked, lane: LaneRef, points: readonly Point[]): Promise<LaneItem[]> {
  const items = await readLaneItems(locked, lane)
  const added: LaneItem[] = []
  for (const point of points) {
    added.push({ id: nextId([...items, ...added].map(item => item.id), 'M-', 2, 1), ...point })
  }
  await writeLaneItems(locked, lane, [...items, ...added])
  return added
}

function residualOf(lane: LaneRef, item: LaneItem): NewItem {
  // A person can edit the lane items file by hand, so the title gets the check that register_add gives a title.
  const title = textOf(item, 'title')
  if (title === undefined) {
    throw new Refusal(
      `The lane item ${item.id} of lane ${numberText(lane.number)} has a blank title, and a register item needs one.`,
      `Give the item a title in ${ITEMS} of the lane, by hand or with item_set, then call lane_close again.`,
    )
  }
  const task = item.task === undefined ? '' : ` of task ${item.task}`
  const source = item.source === CONTROLLER ? 'the controller added it' : `it came from a report of ${item.source}`
  const lines = [
    `The lane item ${item.id}${task} of lane ${numberText(lane.number)} was still open when the lane closed, and ` +
      `${source}.`,
    `Site: ${item.site}`,
  ]
  if (item.fix !== undefined) lines.push(`Fix: ${item.fix}`)
  if (item.note !== undefined) lines.push(`Note: ${item.note}`)
  return {
    kind: 'residual',
    title,
    body: lines.join('\n\n'),
    origin: item.source === CONTROLLER ? 'controller' : 'agent',
  }
}

function findingsOf(value: unknown): Finding[] {
  if (value === undefined) return []
  return (value as unknown[]).map(entry => {
    const fields: Record<string, unknown> = isMapping(entry) ? entry : {}
    const { severity, title, site, fix, ...rest } = fields
    const isSeverity = SEVERITIES.some(known => known === severity)
    if (!isSeverity || !isText(title) || !isText(site) || !isText(fix) || Object.keys(rest).length > 0) {
      throw new Refusal(
        `The finding ${JSON.stringify(entry)} does not fit, and a finding takes a severity, a title, a site and a fix.`,
        'Call again with findings of severity (critical, important or minor), title, site and fix.',
      )
    }
    return { severity: severity as Finding['severity'], title, site, fix }
  })
}

function itemStatesOf(value: unknown): ItemState[] {
  if (value === undefined) return []
  const entries = (value as unknown[]).map((entry): ItemState => {
    const fields: Record<string, unknown> = isMapping(entry) ? entry : {}
    const { id, state, note, ...rest } = fields
    const isState = PASS_STATES.some(known => known === state)
    if (!isText(id) || !isState || !(note === undefined || isText(note)) || Object.keys(rest).length > 0) {
      throw new Refusal(
        `The entry ${JSON.stringify(entry)} of item_states does not fit, and an entry takes an id, a state and a ` +
          'note where it gives one.',
        `Call again with entries of id, state (${joinWith(PASS_STATES, 'or')}) and, where one is given, a note that ` +
          'is not blank.',
      )
    }
    if (state === 'declined' && note === undefined) {
      throw new Refusal(
        `The entry of ${id} in item_states declines it with no note, and a declined item keeps its reason.`,
        `Call again with the reason of the decline as the note of ${id}.`,
      )
    }
    return { id, state: state as LaneItem['state'], note }
  })
  const ids = entries.map(entry => entry.id)
  const twice = ids.find((id, index) => ids.indexOf(id) !== index)
  if (twice !== undefined) {
    throw new Refusal(
      `Two entries of item_states name ${twice}, and an entry names one item.`,
      'Give each item of your brief once, by its own id, and call again.',
    )
  }
  return entries
}
