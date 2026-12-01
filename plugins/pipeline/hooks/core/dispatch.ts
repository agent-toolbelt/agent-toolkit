import { type BriefNeed, commonBriefOf, fill, prepSlotsFor, slotsFor, withCallSlots } from './brief'
import {
  hasPlanPass,
  isTaskClosed,
  journal,
  type LaneRef,
  laneOf,
  lanesOf,
  openState,
  PLAN,
  readState,
  taskFolder,
  taskRow,
  taskText,
  writeState,
} from './lanes'
import { ESCALATION, INHERIT, modelFor, type Need, startFloorFault } from './models'
import { type Option, optionOfStaffing, type Plan, RECOMMENDED, readPlan, unmetDependencies } from './plan'
import type { Call, Input, Ports } from './ports'
import { changePrep, checkPrepName, loadPrep, prepPath } from './preps'
import { bind, type Project } from './project'
import { OTHER, ROLE_OF, ROLES, WALK_DRAFT } from './purposes'
import { kitOf, numberText, readText, writeText } from './records'
import { Refusal } from './refusal'
import { newestDispatch, numberedName, TASK_PURPOSES } from './reportform'
import { hasTaskRuling, loadRulings, type Ruling, rulingsFile } from './rulings'
import { isText, laneOrPrep, textOf } from './schema'
import type { Dispatch, PrepFile, Profile, Role, State } from './types'
import { print } from './yaml'

// An author keeps what it read from part to part, so these runs continue the author of the lane. A plan reads the spec
// of its own lane and shares no read with the plan of another lane, so in a prep of several lanes these runs continue
// the lane's plan author and never the spec author that the lanes share.
const AUTHOR_RESUMES = ['fold', 'outline', 'plan']
const AUTHOR_PARTS = [...AUTHOR_RESUMES, 'spec']
/** The purposes of the runs that write the work of a task. */
const WRITER_PURPOSES = ['fix', 'implement']
/** The kit's brief template of each purpose of a lane run that the module cuts with no template of the call. */
const LANE_TEMPLATES: Readonly<Record<string, string>> = {
  'final-review': 'brief-reviewer.md',
  fix: 'brief-fix.md',
  fold: 'brief-author.md',
  implement: 'brief-implementer.md',
  'minor-pass': 'brief-implementer.md',
  outline: 'brief-author.md',
  plan: 'brief-author.md',
  rereview: 'brief-reviewer.md',
  review: 'brief-reviewer.md',
  'simplify-angle': 'brief-simplify-angle.md',
  spec: 'brief-author.md',
  'test-gate-scan': 'brief-reviewer.md',
  [WALK_DRAFT]: 'brief-walk-draft.md',
  wave: 'brief-implementer.md',
}
/** The kit's brief template of each purpose of a prep run that the module cuts with no template of the call. */
const PREP_TEMPLATES: Readonly<Record<string, string>> = {
  collect: 'brief-collect.md',
  'delegated-rulings': 'brief-delegated-rulings.md',
  index: 'brief-index.md',
  [WALK_DRAFT]: 'brief-walk-draft.md',
}
/** The purposes of a lane run that the kit has a template for. */
export const LANE_KIT_PURPOSES = Object.keys(LANE_TEMPLATES)
/** The purposes of a prep run that the kit has a template for. */
export const PREP_KIT_PURPOSES = Object.keys(PREP_TEMPLATES)
/** The kit's template of the common brief, which each collector of a prep reads before the brief of its part. */
const COMMON_TEMPLATE = 'brief-collect-common.md'
/** The folder of the cut briefs of a lane, which `pipeline/.gitignore` keeps out of the commits of the lane. */
const BRIEFS = 'scratch/briefs'
/** The folder of the cut briefs of a prep, which the next prep_set commits with the folder of the prep. */
const PREP_BRIEFS = 'briefs'
// One key per agent, since a write of a shared map could drop the entry that another session wrote at the same time.
export const RUN = 'run/'

/** The newest dispatch of an agent: the product repository of its project and the reference. */
type Run = { product: string; ref: string }
type Task = State['tasks'][number]
/** The template that a cut fills: the template file of the call, or else the kit's template of the purpose. */
type Template = { template: string; isKit: boolean }
/**
 * `source` holds a filled file of the call as `brief`, or the template of the cut. `slots` holds the values of the call
 * that no record holds.
 */
type Request = {
  purpose: string
  role: Role
  task?: number
  source: { brief: string } | Template
  slots: Record<string, string>
  isFresh: boolean
  reason?: string
}
/** `agent` names the agent that a resume continues. */
type Prepared = { ref: string; model: string; agent?: string; round?: number }
/** A run of the role implementer that reads as prepared or started. */
type Writer = { ref: string; state: Dispatch['state'] }

function headOf(scope: string, task: number | undefined, purpose: string): string {
  return `${scope}/${task === undefined ? '-' : taskText(task)}/${purpose}/`
}

export function refOf(scope: string, task: number | undefined, purpose: string, n: number): string {
  return `${headOf(scope, task, purpose)}${n}`
}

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

export function staffingWaits(label: string): Refusal {
  return new Refusal(
    `The staffing of ${label} waits for the owner's words.`,
    "Show the owner the proposal, then call staffing_apply with the owner's words.",
  )
}

export async function dispatch(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const purpose = input['purpose'] as string
  const role = purpose === OTHER ? (input['role'] as Role | undefined) : ROLE_OF[purpose]
  if (role === undefined) {
    throw new Refusal('A dispatch of the purpose other needs a role.', `Call again with one of ${ROLES.join(', ')}.`)
  }
  const task = input['task'] as number | undefined
  if (TASK_PURPOSES.includes(purpose) && task === undefined) {
    throw new Refusal(`A dispatch of ${purpose} needs task.`, 'Call again with the task.')
  }
  const holder = laneOrPrep(input, 'dispatch')
  const brief = textOf(input, 'brief')
  const template = textOf(input, 'template')
  if (brief !== undefined && (template !== undefined || input['slots'] !== undefined)) {
    throw new Refusal(
      'A dispatch with brief takes the file as it stands, so it reads no template and no slots.',
      'Call again with brief alone, or with template and slots in its place.',
    )
  }
  const slots = callSlotsOf(input)
  const kind = 'lane' in holder ? 'lane' : 'prep'
  const templates = kind === 'lane' ? LANE_TEMPLATES : PREP_TEMPLATES
  if (brief === undefined && template === undefined && templates[purpose] === undefined) {
    throw new Refusal(
      `The kit has no brief template for a ${purpose} of a ${kind}.`,
      'Pass a filled file as brief, or a template file as template with its values as slots.',
    )
  }
  await checkFile(ports, 'brief', brief)
  await checkFile(ports, 'template', template)
  const source =
    brief === undefined
      ? { template: template ?? `${kitOf(ports)}/${templates[purpose]}`, isKit: template === undefined }
      : { brief }
  const isFresh = input['fresh'] === true
  if (purpose === WALK_DRAFT) await mainLoopModel(ports, project.profile)
  const reason = textOf(input, 'reason')
  const request: Request = { purpose, role, task, source, slots, isFresh, reason }

  if ('lane' in holder) {
    const lane = await laneOf(ports, project, holder.lane)
    const answer = await laneDispatch(ports, project, lane, request)
    await bind(ports, call, project, { lane: lane.number })
    return answer
  }
  const answer = await prepDispatch(ports, project, holder.prep, request)
  await bind(ports, call, project, { prep: holder.prep })
  return answer
}

/** The slots of the call. The adapter holds the input to a mapping, and each value has to be a text that is not blank. */
function callSlotsOf(input: Input): Record<string, string> {
  const slots = (input['slots'] ?? {}) as Record<string, unknown>
  const [name] = Object.entries(slots).find(([, value]) => !isText(value)) ?? []
  if (name !== undefined) {
    throw new Refusal(`The slot ${name} of the call holds no text, or a blank one.`, `Call again with a text for ${name}.`)
  }
  return slots as Record<string, string>
}

async function checkFile(ports: Ports, name: string, path: string | undefined): Promise<void> {
  if (path !== undefined && !(path.startsWith('/') && (await ports.files.exists(path)))) {
    throw new Refusal(`The ${name} ${path} is no file at an absolute path.`, 'Call again with the path of the file.')
  }
}

/**
 * Refuses a model of the main loop below the floor, read at each dispatch, since the owner can switch it between two
 * dispatches. The read serves this early refusal alone: the text is the model as /model shows it, which can be a label
 * that the engine does not take, so a walk-draft records INHERIT and starts on the parent's model that the engine names
 * at the spawn.
 */
async function mainLoopModel(ports: Ports, profile: Profile): Promise<void> {
  const model = await ports.session.model()
  if (startFloorFault(model, profile) === undefined) return
  const { floor } = profile.staffing
  throw new Refusal(
    `The model of the main loop ${model} ranks below the floor ${floor} of the profile, and a walk-draft runs on ` +
      'that model.',
    `Switch the main loop to a model at or above the floor ${floor}, then call again.`,
  )
}

async function laneDispatch(ports: Ports, project: Project, lane: LaneRef, request: Request): Promise<string> {
  const { purpose, role, task } = request
  const label = `lane ${numberText(lane.number)}`
  const state = await openState(ports, lane)
  if (state.staffing?.state === 'waiting') throw staffingWaits(label)
  const isTaskPurpose = TASK_PURPOSES.includes(purpose)
  // One read serves the pass, the dependencies and the brief, so each of them works from the text whose digest passed.
  const text = isTaskPurpose ? await readText(ports, `${lane.folder}/${PLAN}`) : undefined
  if (isTaskPurpose && !(await hasPlanPass(state, text))) {
    throw new Refusal(
      `The plan of ${label} has not passed plan_check, or it or its staffing changed after the pass.`,
      'Call plan_check, then call again.',
    )
  }
  const plan = text === undefined ? undefined : readPlan(text)
  const row = task === undefined ? undefined : taskRow(state, lane, task)
  if (isTaskPurpose && row !== undefined && isTaskClosed(row.state)) {
    throw new Refusal(`The task ${task} of ${label} is ${row.state}.`, 'Dispatch a run of an open task.')
  }
  const dispatches = state.dispatches ?? {}
  // A fix round with no implement before it would start the work of the task with none of the checks of an implement.
  if (purpose === 'fix' && !Object.keys(dispatches).some(ref => isRunOf(ref, task, 'implement'))) {
    throw new Refusal(
      `The task ${task} of ${label} has no implement on record, and a fix round follows the implement of its task.`,
      `Dispatch an implement of task ${task}.`,
    )
  }
  if (purpose === 'review' || purpose === 'rereview') {
    // A verdict on the work before the newest writer run's report would approve work that the run may still change.
    const [writer, run] = Object.entries(dispatches).findLast(([ref]) => isWriterOf(ref, task)) ?? []
    if (writer !== undefined && run?.report === undefined) {
      throw new Refusal(
        `The writer run ${writer} of task ${task} of ${label} has no report, and a ${purpose} judges the work of the ` +
          'newest writer run of its task.',
        "Wait for its report, hand in the report of its agent's answer with report_submit and its ref, or dispatch " +
          'the run again, then call again.',
      )
    }
  }
  const isWriter = WRITER_PURPOSES.includes(purpose)
  const rulings = isWriter ? await loadRulings(ports, rulingsFile(lane)) : undefined
  // An implement and a fix are task purposes, so their plan passed above and is defined here.
  if (rulings !== undefined && plan !== undefined && task !== undefined) {
    checkDependencies(state, plan.blocks, rulings, task)
  }

  // With no staffing applied yet, as for the spec and the outline, a run takes the profile's staffing.
  const option = state.staffing === undefined ? { name: RECOMMENDED } : optionOfStaffing(state.staffing)
  const need: Need = { role, purpose, task, taskClass: row?.class }
  // A spec depends on the runs of the prep's lanes, whose spec author it resumes where its own lane has none. An
  // outline, a plan and a fold depend only on the count of the prep's rows, and the other runs on nothing of the prep.
  const isAuthorPart = AUTHOR_PARTS.includes(purpose)
  const prep = isAuthorPart ? await sharedPrepOf(ports, project, lane) : undefined
  const prepLanes = prep !== undefined && purpose === 'spec' ? await dispatchesOfLanes(ports, project, prep) : []
  const run = prepare(
    project.profile,
    option,
    dispatches,
    numberText(lane.number),
    need,
    row,
    request.isFresh,
    prep !== undefined,
    prepLanes,
  )
  const writers = role === 'implementer' ? await writersAt(ports, project, lane, dispatches, run.ref) : []
  const first = writers[0]
  if (first !== undefined && request.reason === undefined) {
    throw new Refusal(
      `The writer run ${first.ref} is ${first.state} in the worktree ${lane.file.worktree}, and one writer works in ` +
        'a worktree at a time.',
      'Wait for its report, or call again with reason when the run will not start or ended without its record. The ' +
        "journal marks such a dispatch for the owner's eye.",
    )
  }

  const briefNeed = { ...need, dispatches, plan, rulings }
  const { source } = request
  const path =
    'brief' in source ? source.brief : await cutBrief(ports, project, lane, request, source, briefNeed, run, row)

  const isRunning = row !== undefined && task !== undefined && isWriter
  const tasks = isRunning
    ? { ...state.tasks, [task]: { ...row, state: 'running' as const, round: run.round ?? row.round } }
    : state.tasks
  // The writer runs of this lane that the reason overrides end, so that a later writer needs no second reason for them.
  // A writer of another lane keeps its state, since a dispatch writes the state of its own lane alone.
  const overridden = new Set(writers.map(writer => writer.ref))
  const kept = ended(dispatches, ref => overridden.has(ref))
  // The pass above holds for the text that the brief came from, so its digest names that text.
  const digest = isTaskPurpose ? state.plan_checked : undefined
  await writeState(ports, lane, { ...state, tasks, dispatches: added(kept, run, role, path, digest) })
  // A late report of the agent of a retaken run would otherwise land as the report of the retry.
  const earlier = dispatches[run.ref]?.agent
  if (earlier !== undefined) await forgetRun(ports, project.product, earlier, run.ref)
  const line = {
    event: 'dispatch',
    ref: run.ref,
    action: actionOf(run),
    model: run.model,
    ...agentOf(run),
    ...(first === undefined ? {} : { reason: request.reason, eye: true }),
  }
  await journal(ports, lane, line)
  return answerOf(run, role, path)
}

async function cutBrief(
  ports: Ports,
  project: Project,
  lane: LaneRef,
  request: Request,
  source: Template,
  need: BriefNeed,
  run: Prepared,
  row: Task | undefined,
): Promise<string> {
  const { purpose, task } = need
  const { n } = parseRef(run.ref)
  const path =
    purpose === 'implement' && task !== undefined
      ? `${taskFolder(lane, task)}/${numberedName('brief', n)}`
      : `${lane.folder}/${BRIEFS}/${briefName(run)}`
  const records = await slotsFor(ports, project, lane, {
    ...need,
    round: run.round,
    ref: run.ref,
    n,
    commits: row?.commits ?? [],
    given: request.slots,
  })
  const text = await readTemplate(ports, source.template)
  await writeText(ports, path, fill(text, withCallSlots(records, request.slots)))
  return path
}

/**
 * Cuts the brief of a run of the prep and answers its path. The first collect cut from the kit also cuts the common
 * brief of the collectors and answers its path as `common`. It fills both templates before it writes either file, so a
 * slot that one of them lacks refuses the call with no file written, and the retry writes the common values of its own
 * call. A later collect leaves the common brief as it is, since the parts that run already read it.
 */
async function cutPrepBrief(
  ports: Ports,
  project: Project,
  name: string,
  scope: readonly string[],
  request: Request,
  source: Template,
  run: Prepared,
): Promise<{ path: string; common?: string }> {
  const path = `${prepPath(project, name)}/${PREP_BRIEFS}/${briefName(run)}`
  const need = { purpose: request.purpose, ref: run.ref, n: parseRef(run.ref).n }
  const records = await prepSlotsFor(ports, project, name, scope, need)
  const slots = withCallSlots(records, request.slots)
  const common = commonBriefOf(project, name)
  const isFirstCollect = request.purpose === 'collect' && source.isKit && !(await ports.files.exists(common))
  const commonText = isFirstCollect
    ? fill(await readTemplate(ports, `${kitOf(ports)}/${COMMON_TEMPLATE}`), slots)
    : undefined
  const text = fill(await readTemplate(ports, source.template), slots)
  if (commonText !== undefined) await writeText(ports, common, commonText)
  await writeText(ports, path, text)
  return commonText === undefined ? { path } : { path, common }
}

function briefName(run: Prepared): string {
  return `${run.ref.replaceAll('/', '-')}.md`
}

/**
 * The prep of `lane` where its `prep.yaml` lists more than one row in `lanes`, open or not, since the first lane's
 * outline runs before the other lanes open. Such lanes share the context of the prep (the index, the rulings, the
 * seams), so one author writes their specs and reads that context once.
 */
async function sharedPrepOf(ports: Ports, project: Project, lane: LaneRef): Promise<PrepFile | undefined> {
  const name = lane.file.prep
  const prep = name ? await loadPrep(ports, project, name) : undefined
  return prep !== undefined && prep.lanes.length > 1 ? prep : undefined
}

/** The dispatches of the prep's lanes that have a number, in the order of its rows. */
async function dispatchesOfLanes(
  ports: Ports,
  project: Project,
  prep: PrepFile,
): Promise<Array<Readonly<Record<string, Dispatch>>>> {
  const lanes: Array<Readonly<Record<string, Dispatch>>> = []
  for (const { lane: number } of prep.lanes) {
    if (number === null) continue
    const state = await readState(ports, await laneOf(ports, project, number))
    lanes.push(state.dispatches ?? {})
  }
  return lanes
}

function isRunOf(ref: string, task: number | undefined, purpose: string): boolean {
  const run = parseRef(ref)
  return run.task === task && run.purpose === purpose
}

function isWriterOf(ref: string, task: number | undefined): boolean {
  const run = parseRef(ref)
  return run.task === task && WRITER_PURPOSES.includes(run.purpose)
}

/**
 * Refuses an implement or a fix of `task` while a task it depends on is not complete. A reason does not lift this
 * refusal.
 */
function checkDependencies(state: State, blocks: Plan['blocks'], rulings: readonly Ruling[], task: number): void {
  const unmet = unmetDependencies(state.tasks, blocks.get(task)?.depends ?? [], hasTaskRuling(rulings, task))
  if (unmet.length === 0) return
  throw new Refusal(
    `Task ${task} depends on tasks ${unmet.join(', ')}, which are not complete. A dropped one counts as complete ` +
      `with a ruling for task ${task}.`,
    `Close those tasks, or record a ruling for task ${task} with ruling_add, then call again.`,
  )
}

/**
 * The writer runs in the worktree of `lane`: those of the lane but the one of `ref`, which the dispatch takes again,
 * and then those of each other open lane of the product whose `lane.yaml` names the same worktree. A commit of one
 * writer can sweep the change of another, also across lanes. The check takes no lock, so two sessions can still pass
 * it at the same moment.
 */
async function writersAt(
  ports: Ports,
  project: Project,
  lane: LaneRef,
  dispatches: Readonly<Record<string, Dispatch>>,
  ref: string,
): Promise<Writer[]> {
  const writers = writersOf(dispatches).filter(writer => writer.ref !== ref)
  const others = (await lanesOf(ports, project)).filter(
    other => other.number !== lane.number && other.file.worktree === lane.file.worktree,
  )
  // A lane that another session opens has its lane.yaml before its state, and no writer yet.
  const states = await Promise.all(others.map(other => readState(ports, other).catch(() => undefined)))
  for (const state of states) {
    if (state !== undefined && state.closed === undefined) writers.push(...writersOf(state.dispatches ?? {}))
  }
  return writers
}

function writersOf(dispatches: Readonly<Record<string, Dispatch>>): Writer[] {
  return Object.entries(dispatches)
    .filter(([, dispatch]) => dispatch.role === 'implementer' && dispatch.state !== 'ended')
    .map(([ref, dispatch]) => ({ ref, state: dispatch.state }))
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
 * Ends each prepared run of a task purpose and answers their references. A change of the staffing calls it, since the
 * digest of a dispatch covers plan.md alone, and such a run would start on the model of the old staffing once
 * plan_check passed the same text again. Each ended writer run gives back what its dispatch took in its task row. A
 * task none of whose implement and fix runs started goes back to open, where plan_check holds its detail to the new
 * implementer and next_task names it again. An ended fix of the round of its task sets that round back by one and the
 * task to fixes, the state that asks for the round, so a round that never started does not count toward the
 * escalation. A task with a started writer run keeps its other fields.
 */
export function endPrepared(state: State): { state: State; ended: string[] } {
  const dispatches = state.dispatches ?? {}
  const isEnding = (ref: string, dispatch: Dispatch): boolean =>
    dispatch.state === 'prepared' && TASK_PURPOSES.includes(parseRef(ref).purpose)
  const refs = Object.entries(dispatches)
    .filter(([ref, dispatch]) => isEnding(ref, dispatch))
    .map(([ref]) => ref)
  if (refs.length === 0) return { state, ended: [] }

  const tasks = { ...state.tasks }
  for (const ref of refs) {
    const { task, purpose, n } = parseRef(ref)
    const row = task === undefined ? undefined : tasks[task]
    if (task === undefined || row === undefined || !WRITER_PURPOSES.includes(purpose)) continue
    let given = purpose === 'fix' && n === row.round ? { ...row, state: 'fixes' as const, round: row.round - 1 } : row
    const isStarted = Object.entries(dispatches).some(
      ([key, dispatch]) => isWriterOf(key, task) && dispatch.started_at !== undefined,
    )
    if (!isStarted) given = { ...given, state: 'open' }
    tasks[task] = given
  }
  return { state: { ...state, tasks, dispatches: ended(dispatches, isEnding) }, ended: refs }
}

async function prepDispatch(ports: Ports, project: Project, name: string, request: Request): Promise<string> {
  checkPrepName(name)
  if (request.task !== undefined) {
    throw new Refusal(`The prep ${name} has no tasks, so its dispatch takes no task.`, 'Call again without task.')
  }

  const need: Need = { role: request.role, purpose: request.purpose }
  const { isFresh, source } = request
  let answer = ''
  // Two sessions can dispatch runs of one prep, so the count of its dispatches and the record of the new one share the
  // lock, and the two cannot take the same reference. The cut needs the reference and comes before the record, so a
  // refused cut records no run.
  await changePrep(ports, project, name, async file => {
    const dispatches = file.dispatches ?? {}
    const run = prepare(project.profile, { name: RECOMMENDED }, dispatches, name, need, undefined, isFresh)
    const { path, common } =
      'brief' in source
        ? { path: source.brief }
        : await cutPrepBrief(ports, project, name, file.scope ?? [], request, source, run)
    answer = answerOf(run, request.role, path, common)
    return { ...file, dispatches: added(dispatches, run, request.role, path) }
  })
  return answer
}

/**
 * `isShared` tells that the lane's prep lists more than one row in `lanes`, and `prepLanes` holds the dispatches of the
 * prep's lanes for a spec of such a lane.
 */
function prepare(
  profile: Profile,
  option: Option,
  dispatches: Readonly<Record<string, Dispatch>>,
  scope: string,
  need: Need,
  row: Task | undefined,
  isFresh: boolean,
  isShared = false,
  prepLanes: ReadonlyArray<Readonly<Record<string, Dispatch>>> = [],
): Prepared {
  const { purpose, task } = need
  if (purpose === 'fix' && row !== undefined) return fixRound(profile, option, dispatches, scope, need, row, isFresh)

  const round = purpose === 'rereview' ? row?.round : undefined
  const n = round ?? Object.keys(dispatches).filter(ref => ref.startsWith(headOf(scope, task, purpose))).length + 1
  const ref = refOf(scope, task, purpose, n)
  if (round !== undefined) checkRereview(dispatches[ref], task, round)
  const model = purpose === WALK_DRAFT ? INHERIT : modelFor(profile, option, { ...need, round })
  if (purpose === 'spec' && isShared) {
    const isSpec = (key: string, dispatch: Dispatch): boolean =>
      dispatch.role === 'author' && parseRef(key).purpose === 'spec'
    // The lane's own spec author comes first, so that a second spec of a lane, for an unfinished or long spec, reaches
    // the author who wrote that spec, also behind a fresh spec author of a later lane.
    const author = newestStarted(dispatches, isSpec) ?? newestOverLanes(prepLanes, isSpec)
    return continuing(profile, ref, author, isFresh, model)
  }
  // In a lane on its own a second spec, for an unfinished or long spec, goes back to the one author of the lane, which
  // read the context of the spec already. The first spec finds no author run and starts one.
  if (!AUTHOR_PARTS.includes(purpose)) return { ref, model, round }
  const isAuthor = (key: string, dispatch: Dispatch): boolean =>
    isShared ? AUTHOR_RESUMES.includes(parseRef(key).purpose) : dispatch.role === 'author'
  return continuing(profile, ref, newestStarted(dispatches, isAuthor), isFresh, model)
}

/**
 * Refuses a rereview before the first fix round, and one whose round holds a started run or a run with its report on
 * record. A rereview of a round whose run is prepared or ended with no report passes, and its dispatch takes the round
 * again. A prepared rereview never ends unless someone spawns it, and with no started agent it has no late report.
 */
function checkRereview(earlier: Dispatch | undefined, task: number | undefined, round: number): void {
  if (round < 1) {
    throw new Refusal(
      `A rereview follows a fix round, and task ${task} has had none.`,
      'Dispatch a review, or a fix round first.',
    )
  }
  if (earlier?.report !== undefined) {
    throw new Refusal(
      `The rereview of round ${round} of task ${task} has its report on record.`,
      'Dispatch the next fix round, or close the task.',
    )
  }
  if (earlier?.state === 'started') {
    throw new Refusal(
      `The rereview of round ${round} of task ${task} is started, and a second one would share its reference.`,
      'Wait for its report. Once the run ended with no report, call again.',
    )
  }
}

function fixRound(
  profile: Profile,
  option: Option,
  dispatches: Readonly<Record<string, Dispatch>>,
  scope: string,
  need: Need,
  row: Task,
  isFresh: boolean,
): Prepared {
  const { task } = need
  // A fresh call after a resume that never started takes that round again, so the failed resume uses up no round.
  const isRetake = isFresh && dispatches[refOf(scope, task, 'fix', row.round)]?.state === 'prepared'
  const round = isRetake ? row.round : row.round + 1
  if (round > ESCALATION && row.ruled_round !== round - 1) {
    throw new Refusal(
      `Fix round ${round} of task ${task} needs a ruling for the task after round ${round - 1}.`,
      `Record the ruling with ruling_add for task ${task}, then call again.`,
    )
  }
  const ref = refOf(scope, task, 'fix', round)
  const model = modelFor(profile, option, { ...need, round })
  if (round === ESCALATION) return { ref, model, round }
  const implementer = newestStarted(
    dispatches,
    (key, dispatch) => dispatch.role === 'implementer' && parseRef(key).task === task,
  )
  return { ...continuing(profile, ref, implementer, isFresh, model), round }
}

/**
 * A fresh run takes the model of `last`, or `model`, the model of the staffing, where the model of `last` ranks below
 * the floor, as after the floor rose. The spawn would refuse the model of `last`, and each fresh dispatch would record
 * it again.
 */
function continuing(
  profile: Profile,
  ref: string,
  last: Dispatch | undefined,
  isFresh: boolean,
  model: string,
): Prepared {
  if (last === undefined) return { ref, model }
  if (!isFresh) return { ref, model: last.model, agent: last.agent }
  return { ref, model: startFloorFault(last.model, profile) === undefined ? last.model : model }
}

function isStarted(dispatch: Dispatch): boolean {
  return dispatch.state !== 'prepared' && dispatch.agent !== undefined
}

function newestStarted(
  dispatches: Readonly<Record<string, Dispatch>>,
  isMatch: (ref: string, dispatch: Dispatch) => boolean,
): Dispatch | undefined {
  return newestDispatch(dispatches, (ref, dispatch) => isStarted(dispatch) && isMatch(ref, dispatch))
}

/**
 * The newest started match over the dispatches of several lanes, given in the order of the prep's rows. The time of
 * the start ranks the runs, a run with no time ranks below each run with one, and a tie goes to the later lane and then
 * to the later run of its map.
 */
function newestOverLanes(
  lanes: ReadonlyArray<Readonly<Record<string, Dispatch>>>,
  isMatch: (ref: string, dispatch: Dispatch) => boolean,
): Dispatch | undefined {
  let newest: Dispatch | undefined
  for (const [ref, dispatch] of lanes.flatMap(dispatches => Object.entries(dispatches))) {
    if (!isStarted(dispatch) || !isMatch(ref, dispatch)) continue
    if (newest === undefined || startOf(dispatch) >= startOf(newest)) newest = dispatch
  }
  return newest
}

// Parsed, because as text a stamp to the minute sorts above a stamp to the second of the same minute. A run with no
// time, or with one that does not parse, takes minus infinity and ranks below each run with one.
function startOf(dispatch: Dispatch): number {
  const ms = Date.parse(dispatch.started_at ?? '')
  return Number.isNaN(ms) ? -Infinity : ms
}

// A dispatch that replaces one of its reference moves to the end as well, since the order of the map tells the newest.
function added(
  dispatches: Readonly<Record<string, Dispatch>>,
  run: Prepared,
  role: Role,
  brief: string,
  planDigest?: string,
): Record<string, Dispatch> {
  const next = { ...dispatches }
  delete next[run.ref]
  const digest = planDigest === undefined ? {} : { plan_digest: planDigest }
  next[run.ref] = { state: 'prepared', role, model: run.model, brief, ...agentOf(run), ...digest }
  return next
}

/**
 * The run of `agentId` in the project of `product`. The store holds the runs of each project, and the lane number of a
 * run of another project names a lane there.
 */
export async function runOf(ports: Ports, agentId: string, product: string): Promise<Run | undefined> {
  const run = (await ports.store.get(`${RUN}${agentId}`)) as Partial<Run> | null | undefined
  return typeof run?.product === 'string' && typeof run.ref === 'string' && run.product === product
    ? { product: run.product, ref: run.ref }
    : undefined
}

/** Deletes the store key of `agent` when it still names the dispatch `ref` of the project. */
async function forgetRun(ports: Ports, product: string, agent: string, ref: string): Promise<void> {
  const run = await runOf(ports, agent, product)
  if (run?.ref === ref) await ports.store.delete(`${RUN}${agent}`)
}

function agentOf(run: Prepared): { agent?: string } {
  return run.agent === undefined ? {} : { agent: run.agent }
}

async function readTemplate(ports: Ports, path: string): Promise<string> {
  const text = await readText(ports, path)
  if (text === undefined) throw new Error(`The brief template ${path} is no file.`)
  return text
}

function actionOf(run: Prepared): 'resume' | 'start' {
  return run.agent === undefined ? 'start' : 'resume'
}

/** `common` is the path of the common brief of the collectors, for the dispatch that wrote it. */
function answerOf(run: Prepared, role: Role, brief: string, common?: string): string {
  return print({
    ref: run.ref,
    action: actionOf(run),
    agent_type: `pipeline:${role}`,
    model: run.model,
    prompt: `Dispatch ${run.ref}. Read your brief at ${brief} and follow it.`,
    agent: run.agent,
    common,
  })
}
