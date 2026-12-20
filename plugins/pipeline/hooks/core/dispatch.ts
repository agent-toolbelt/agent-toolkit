import {
  type BriefNeed,
  checkPartLetter,
  commonBriefOf,
  fill,
  instructionsOf,
  prepSlotsFor,
  slotsFor,
  withCallSlots,
} from './brief'
import { withRecords } from './commit'
import {
  attemptOf,
  codePathOfLane,
  ended,
  givenBack,
  hasPlanPass,
  hasStarted,
  isOpenRun,
  isTaskClosed,
  isWorktreeOf,
  isWriterOf,
  journal,
  laneFileIn,
  type LaneRef,
  laneOf,
  lanesOf,
  openLeased,
  PLAN,
  parseRef,
  readState,
  taskFolder,
  taskRow,
  taskText,
  WRITER_PURPOSES,
  writeState,
} from './lanes'
import { isHeldElsewhere } from './lease'
import type { Locked } from './lock'
import { ESCALATION, effortFor, isSameModel, modelFor, type Need, startFloorFault } from './models'
import { type Option, optionOfStaffing, type Plan, RECOMMENDED, readPlan, unmetDependencies } from './plan'
import type { Call, Input, Ports } from './ports'
import { changePrepWith, checkPrepName, loadPrep, prepPath } from './preps'
import { bind, GUIDANCE, type Project, projectIn } from './project'
import { agentTypeOf, OTHER, type Purpose, ROLE_OF, ROLES, WALK_DRAFT } from './purposes'
import { fromRecord, kitOf, numberText, readText, toRecord, writeText } from './records'
import { Refusal } from './refusal'
import { newestDispatch, numberedName, TASK_PURPOSES } from './reportform'
import { hasTaskRuling, loadRulings, type Ruling, rulingsFile } from './rulings'
import { isText, laneOrPrep, textOf } from './schema'
import type { Dispatch, Effort, PrepFile, Profile, Role, State } from './types'
import { print } from './yaml'

// A resumed author carries the context of each part before it into each later run, so each part has an author of its
// own in the lane, which the first run of the part starts and each later run of the part resumes, as for an unfinished
// spec. The first outline of a lane on its own resumes the spec author where both run on one model, since the outline
// reads what the spec author read. The lanes of a prep with several lanes share one spec author.
const AUTHOR_PARTS = ['fold', 'outline', 'plan', 'spec']
/** The kit's brief template of each purpose of a lane run that the module cuts with no template of the call. */
const LANE_TEMPLATES: Readonly<Record<string, string>> = {
  'final-review': 'brief-reviewer.md',
  fix: 'brief-fix.md',
  fold: 'brief-author.md',
  'fold-draft': 'brief-fold-draft.md',
  implement: 'brief-implementer.md',
  'minor-pass': 'brief-implementer.md',
  outline: 'brief-author.md',
  plan: 'brief-author.md',
  rereview: 'brief-reviewer.md',
  review: 'brief-reviewer.md',
  'ruling-draft': 'brief-ruling-draft.md',
  'simplify-angle': 'brief-simplify-angle.md',
  spec: 'brief-author.md',
  'test-gate-scan': 'brief-reviewer.md',
  'triage-draft': 'brief-triage-draft.md',
  [WALK_DRAFT]: 'brief-walk-draft.md',
  wave: 'brief-implementer.md',
} satisfies Partial<Record<Purpose, string>>
/** The kit's brief template of each purpose of a prep run that the module cuts with no template of the call. */
const PREP_TEMPLATES: Readonly<Record<string, string>> = {
  collect: 'brief-collect.md',
  'delegated-rulings': 'brief-delegated-rulings.md',
  index: 'brief-index.md',
  sources: 'brief-sources.md',
  [WALK_DRAFT]: 'brief-walk-draft.md',
} satisfies Partial<Record<Purpose, string>>
/** The purposes of a lane run that the kit has a template for. */
export const LANE_KIT_PURPOSES = Object.keys(LANE_TEMPLATES)
/** The purposes of a prep run that the kit has a template for. */
export const PREP_KIT_PURPOSES = Object.keys(PREP_TEMPLATES)
/** The kit's template of the common brief, which each collector of a prep reads before the brief of its part. */
const COMMON_TEMPLATE = 'brief-collect-common.md'
/** The folder of the cut briefs of a lane, which `pipeline/.gitignore` keeps out of the commits of the lane. */
const BRIEFS = 'scratch/briefs'
/** The folder of the wrapper briefs of a lane, which `pipeline/.gitignore` keeps out of the commits of the lane. */
const WRAPPERS = 'scratch/wrappers'
/** The kit's template of the wrapper brief of a run of the role implementer, whose agent runs builds and tests. */
const IMPLEMENTER_WRAPPER = 'brief-wrapper-implementer.md'
/** The kit's template of the wrapper brief of a run of each other role, whose agent runs git and reads files alone. */
const WRAPPER = 'brief-wrapper.md'
/** The folder of the cut briefs of a prep, which the next prep_set commits with the folder of the prep. */
const PREP_BRIEFS = 'briefs'
// One key per agent, since a write of a shared map could drop the entry that another session wrote at the same time.
export const RUN = 'run/'

/**
 * The newest dispatch of an agent: the product repository of its project, the reference, the attempt and the effort,
 * which the step hook reads after a reload of the module.
 */
type Run = { product: string; ref: string; attempt: number; effort?: Effort }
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
type Prepared = { ref: string; model: string; effort?: Effort; agent?: string; round?: number }
/** A run of the role implementer that reads as prepared or started. */
type Writer = { ref: string; state: Dispatch['state'] }
/** A lane of the worktree with the state that the dispatch read and the writer runs in it. */
type LaneWriters = { lane: LaneRef; state: State; writers: Writer[] }

function headOf(scope: string, task: number | undefined, purpose: string): string {
  return `${scope}/${task === undefined ? '-' : taskText(task)}/${purpose}/`
}

export function refOf(scope: string, task: number | undefined, purpose: string, n: number): string {
  return `${headOf(scope, task, purpose)}${n}`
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
  // The number of the drafts file counts the references under the scope, the task and the purpose, so a task would
  // count from 1 again and share the drafts file of another walk.
  if (purpose === WALK_DRAFT && task !== undefined) {
    throw new Refusal(
      'A walk-draft takes no task, since the number of its drafts file counts the walk-drafts of its lane or prep.',
      'Call again without task.',
    )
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
    const answer = await withRecords(ports, project, locked => laneDispatch(locked, project, call, lane, request))
    await bind(ports, call, project, { lane: lane.number })
    return answer
  }
  const answer = await prepDispatch(ports, project, holder.prep, request)
  await bind(ports, call, project, { prep: holder.prep })
  return answer
}

/**
 * The slots of the call. The adapter holds the input to a mapping, and each value has to be a text that is not blank.
 */
function callSlotsOf(input: Input): Record<string, string> {
  const slots = (input['slots'] ?? {}) as Record<string, unknown>
  const [name] = Object.entries(slots).find(([, value]) => !isText(value)) ?? []
  if (name !== undefined) {
    throw new Refusal(
      `The slot ${name} of the call holds no text, or a blank one.`,
      `Call again with a text for ${name}.`,
    )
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

/**
 * Prepares a run of the lane under the lock of the caller, so that the checks of the state, of the plan and of the
 * writers of the worktree hold until the record of the run. Each decision on the profile, as the code path, the model
 * of the run and the cut of its briefs, takes the profile under the lock, since a profile_set of another session can
 * change it while the dispatch waits for the lock.
 */
async function laneDispatch(
  locked: Locked,
  called: Project,
  call: Call,
  given: LaneRef,
  request: Request,
): Promise<string> {
  const { purpose, role, task } = request
  const project = await projectIn(locked, called)
  const lane = await laneFileIn(locked, given)
  const label = `lane ${numberText(lane.number)}`
  const state = await openLeased(locked, project, call, lane)
  // profile_set changes the path of a code repository before lane_set moves each of its lanes, so a run dispatched
  // between the two would work in the checkout of the former clone.
  const codePath = codePathOfLane(project, lane)
  if (!(await isWorktreeOf(locked, lane.file.worktree, codePath))) {
    throw new Refusal(
      `The worktree ${lane.file.worktree} of ${label} is no worktree of the code repository ${lane.file.code} at ` +
        `${codePath}, as after a change of its path.`,
      `Move the lane with lane_set to a worktree of ${codePath}, then call again.`,
    )
  }
  if (state.staffing?.state === 'waiting') throw staffingWaits(label)
  const isTaskPurpose = TASK_PURPOSES.includes(purpose)
  // One read serves the pass, the dependencies and the brief, so each of them works from the text whose digest passed.
  const text = isTaskPurpose ? await readText(locked, `${lane.folder}/${PLAN}`) : undefined
  if (isTaskPurpose && !(await hasPlanPass(state, text))) {
    throw new Refusal(
      `The plan of ${label} has not passed plan_check, or it changed after the pass.`,
      'Call plan_check, then call again.',
    )
  }
  const plan = text === undefined ? undefined : readPlan(text)
  const row = task === undefined ? undefined : taskRow(state, lane, task)
  if (isTaskPurpose && row !== undefined && isTaskClosed(row.state)) {
    throw new Refusal(`The task ${task} of ${label} is ${row.state}.`, 'Dispatch a run of an open task.')
  }
  const dispatches = state.dispatches
  // A fix round with no implement before it would start the work of the task with none of the checks of an implement,
  // and an implement that ended before it started did none of that work.
  const hasImplement = Object.entries(dispatches).some(
    ([ref, run]) => isRunOf(ref, task, 'implement') && (isOpenRun(run) || hasStarted(run)),
  )
  if (purpose === 'fix' && !hasImplement) {
    throw new Refusal(
      `The task ${task} of ${label} has no implement on record that started or waits to start, and a fix round ` +
        'follows the implement of its task.',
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
        "Wait for its report, hand in the report of its agent's answer with report_submit, its ref and its " +
          'attempt, or dispatch the run again, then call again.',
      )
    }
  }
  const isWriter = WRITER_PURPOSES.includes(purpose)
  const rulings = isWriter ? await loadRulings(locked, rulingsFile(lane)) : undefined
  // An implement and a fix are task purposes, so their plan passed above and is defined here.
  if (rulings !== undefined && plan !== undefined && task !== undefined) {
    checkDependencies(state, plan.blocks, rulings, task)
  }

  // With no staffing applied yet, as for the spec and the outline, a run takes the profile's staffing.
  const option = state.staffing === undefined ? { name: RECOMMENDED } : optionOfStaffing(state.staffing)
  const need: Need = { role, purpose, task, taskClass: row?.class }
  // A spec depends on the runs of the prep's lanes, whose spec author it resumes where its own lane has none, and an
  // outline on the count of the prep's rows. The other runs depend on nothing of the prep.
  const prep = purpose === 'spec' || purpose === 'outline' ? await sharedPrepOf(locked, project, lane) : undefined
  const prepLanes = prep !== undefined && purpose === 'spec' ? await dispatchesOfLanes(locked, project, prep) : []
  const run = prepare(
    project.profile,
    option,
    dispatches,
    numberText(lane.number),
    need,
    row,
    request,
    prep !== undefined,
    prepLanes,
  )
  const isRereviewByReason =
    purpose === 'rereview' && checkRereview(dispatches[run.ref], task, run.round ?? 0, request.reason)
  const { own, others } =
    role === 'implementer' ? await writersAt(locked, project, lane, state, run.ref) : { own: [], others: [] }
  const first = own[0] ?? others[0]?.writers[0]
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
  const cut =
    'brief' in source ? source.brief : await cutBrief(locked, project, lane, request, source, briefNeed, run, row)
  // The spawn holds the run to the brief on record. A brief of the controller, supplied or cut from a template of the
  // call, need not hold the rules of the worktree, so the record names a wrapper that holds them and names that brief.
  // A kit template of a lane holds the rules itself. The walk-draft template, which preps share, holds none of them.
  const isKitCut = 'isKit' in source && source.isKit && purpose !== WALK_DRAFT
  const path = isKitCut ? cut : await cutWrapper(locked, project, lane, role, run, cut)

  // The writer runs that the reason passes end in their own lanes, so that a later writer needs no second reason for
  // them. The other lanes go first, so a write that fails leaves the new writer unrecorded and the worktree with no
  // second writer. In each such lane the line for the owner's eye goes before the end, so a journal that refuses the
  // line leaves the writer of that lane as it was.
  for (const other of others) {
    const refs = other.writers.map(writer => writer.ref)
    await journal(locked, other.lane, {
      event: 'dispatch-override',
      ref: run.ref,
      ended: refs,
      reason: request.reason,
      eye: true,
    })
    await writeState(locked, other.lane, writersEnded(other.state, other.writers))
  }
  const kept = own.length === 0 ? state : writersEnded(state, own)
  const keptRow = task === undefined ? undefined : kept.tasks[task]
  const isRunning = keptRow !== undefined && task !== undefined && isWriter
  const tasks = isRunning
    ? { ...kept.tasks, [task]: { ...keptRow, state: 'running' as const, round: run.round ?? keptRow.round } }
    : kept.tasks
  // The pass above holds for the text that the brief came from, so its digest names that text.
  const digest = isTaskPurpose ? state.plan_checked : undefined
  const { dispatches: dispatched, record } = added(kept.dispatches, run, role, path, project.product, digest)
  await writeState(locked, lane, { ...kept, tasks, dispatches: dispatched })
  // A late report of the agent of a retaken run would otherwise land as the report of the retry.
  const earlier = dispatches[run.ref]?.agent
  if (earlier !== undefined) await forgetRun(locked, project.product, earlier, run.ref)
  const line = {
    event: 'dispatch',
    ref: run.ref,
    action: actionOf(run),
    model: run.model,
    effort: run.effort,
    ...agentOf(run),
    ...(first === undefined && !isRereviewByReason ? {} : { reason: request.reason, eye: true }),
  }
  await journal(locked, lane, line)
  return answerOf(run, record, project.product)
}

async function cutBrief(
  locked: Locked,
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
  const records = await slotsFor(locked, project, lane, {
    ...need,
    round: run.round,
    ref: run.ref,
    n,
    commits: row?.commits ?? [],
    given: request.slots,
  })
  const text = await readTemplate(locked, source.template)
  await writeText(locked, path, fill(text, withCallSlots(records, request.slots)))
  return path
}

/**
 * Cuts the wrapper brief of a run of the lane into `scratch/wrappers/` of the lane and answers its path. The wrapper
 * names the worktree of the lane, the instruction files of its code repository, `guidance`, the file
 * `pipeline/guidance.md` of the product as `slotsFor` names it, and `brief`, the absolute path of the brief of the
 * controller. The name holds the purpose, the task in two digits for a run of a task, and the number of the reference,
 * so a dispatch that takes the reference again cuts the same file anew.
 */
async function cutWrapper(
  locked: Locked,
  project: Project,
  lane: LaneRef,
  role: Role,
  run: Prepared,
  brief: string,
): Promise<string> {
  const { purpose, task, n } = parseRef(run.ref)
  const name = task === undefined ? `${purpose}-${n}.md` : `${purpose}-${taskText(task)}-${n}.md`
  const path = `${lane.folder}/${WRAPPERS}/${name}`
  const kit = role === 'implementer' ? IMPLEMENTER_WRAPPER : WRAPPER
  const template = await readTemplate(locked, `${kitOf(locked)}/${kit}`)
  const instructions = await instructionsOf(locked, project, lane)
  const slots = {
    ref: run.ref,
    worktree: lane.file.worktree,
    instructions,
    guidance: `${project.product}/${GUIDANCE}`,
    brief,
  }
  await writeText(locked, path, fill(template, slots))
  return path
}

/**
 * Cuts the brief of a run of the prep and answers its path. Each collect cut from the kit also cuts the common brief of
 * the collectors, `collector-common.md`, where no collect was dispatched at this checkout of the records or where that
 * file is absent, and answers its path as `common`. Otherwise it leaves the common brief as it is, since the parts that
 * run already read it. A collect after a move of the product repository cuts it again, since the common brief names
 * the paths of the place of its cut. It fills both templates before it writes either file, so a slot that one of them
 * lacks refuses the call with no file written, and the retry writes the common values of its own call. `dispatches`
 * holds the dispatches of the prep before this one.
 */
async function cutPrepBrief(
  ports: Ports,
  project: Project,
  name: string,
  scope: readonly string[],
  dispatches: Readonly<Record<string, Dispatch>>,
  request: Request,
  source: Template,
  run: Prepared,
): Promise<{ path: string; common?: string }> {
  const isKitCollect = request.purpose === 'collect' && source.isKit
  if (isKitCollect) checkPartLetter(request.slots['letter'])
  const path = `${prepPath(project, name)}/${PREP_BRIEFS}/${briefName(run)}`
  const need = { purpose: request.purpose, ref: run.ref, n: parseRef(run.ref).n }
  const records = await prepSlotsFor(ports, project, name, scope, need)
  const slots = withCallSlots(records, request.slots)
  const common = commonBriefOf(project, name)
  const isFirstCollect =
    isKitCollect && (!hasCollectAt(dispatches, project.product) || !(await ports.files.exists(common)))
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
 * Whether `dispatches` holds a dispatch of the purpose `collect` at the checkout `product`, one with a supplied brief
 * included. A dispatch with no checkout comes from before the record kept one, so it counts as one at `product`.
 */
function hasCollectAt(dispatches: Readonly<Record<string, Dispatch>>, product: string): boolean {
  return Object.entries(dispatches).some(
    ([ref, dispatch]) => parseRef(ref).purpose === 'collect' && (dispatch.checkout ?? product) === product,
  )
}

/**
 * The prep of `lane` where its `prep.yaml` lists more than one row in `lanes`, open or not, since the first lane's
 * outline runs before the other lanes open. Such lanes share the context of the prep (the index, the rulings, the
 * seams), so one author writes their specs and reads that context once.
 */
export async function sharedPrepOf(ports: Ports, project: Project, lane: LaneRef): Promise<PrepFile | undefined> {
  const name = lane.file.prep
  const prep = name ? await loadPrep(ports, project, name) : undefined
  return prep !== undefined && prep.lanes.length > 1 ? prep : undefined
}

/** The dispatches of the prep's lanes that have a number, in the order of its rows. */
async function dispatchesOfLanes(
  locked: Locked,
  project: Project,
  prep: PrepFile,
): Promise<Array<Readonly<Record<string, Dispatch>>>> {
  const lanes: Array<Readonly<Record<string, Dispatch>>> = []
  for (const { lane: number } of prep.lanes) {
    if (number === null) continue
    const state = await readState(locked, await laneOf(locked, project, number))
    lanes.push(state.dispatches)
  }
  return lanes
}

function isRunOf(ref: string, task: number | undefined, purpose: string): boolean {
  const run = parseRef(ref)
  return run.task === task && run.purpose === purpose
}

function isPurpose(part: string): (ref: string) => boolean {
  return ref => parseRef(ref).purpose === part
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
 * The writer runs of the worktree of `lane`: `own` holds the runs of the lane but the one of `ref`, which the dispatch
 * takes again, and `others` each other open lane of the product whose `lane.yaml` names the same worktree and that
 * holds writer runs, with its state and those runs. A commit of one writer can sweep the change of another, also across
 * lanes. It refuses such another lane while another process holds it, with or without a reason, since a reason would
 * end a writer there that the controller of that lane does not know of. The refusal names the worktree, the other lane,
 * its first writer run with the state of that run, and the session that holds the other lane.
 */
async function writersAt(
  locked: Locked,
  project: Project,
  lane: LaneRef,
  state: State,
  ref: string,
): Promise<{ own: Writer[]; others: LaneWriters[] }> {
  const own = writersOf(state.dispatches).filter(writer => writer.ref !== ref)
  const others: LaneWriters[] = []
  const lanes = (await lanesOf(locked, project)).filter(
    other => other.number !== lane.number && other.file.worktree === lane.file.worktree,
  )
  for (const other of lanes) {
    // No session is half way through lane_open while this call holds the lock, so a state that does not read is a
    // fault of the file.
    const otherState = await readState(locked, other, 'a writer of the worktree may run in that lane')
    if (otherState.closed !== undefined) continue
    const writers = writersOf(otherState.dispatches)
    const [first] = writers
    if (first === undefined) continue
    if (isHeldElsewhere(locked, otherState)) {
      const called = numberText(lane.number)
      const held = numberText(other.number)
      throw new Refusal(
        `The worktree ${lane.file.worktree} of lane ${called} is the worktree of lane ${held} too, whose writer run ` +
          `${first.ref} is ${first.state}, and the session ${otherState.lease.session} of another process holds ` +
          `lane ${held}.`,
        `Wait for the report of that run, or move lane ${called} to a worktree of its own with lane_set, then call ` +
          'again.',
      )
    }
    others.push({ lane: other, state: otherState, writers })
  }
  return { own, others }
}

/**
 * `state` with the runs `writers` ended. A writer that never started took its task row for nothing, so each prepared
 * one gives that row back.
 */
function writersEnded(state: State, writers: readonly Writer[]): State {
  const refs = new Set(writers.map(writer => writer.ref))
  const prepared = writers.filter(writer => writer.state === 'prepared').map(writer => writer.ref)
  return givenBack({ ...state, dispatches: ended(state.dispatches, ref => refs.has(ref)) }, prepared)
}

function writersOf(dispatches: Readonly<Record<string, Dispatch>>): Writer[] {
  return Object.entries(dispatches)
    .filter(([, dispatch]) => dispatch.role === 'implementer' && isOpenRun(dispatch))
    .map(([ref, dispatch]) => ({ ref, state: dispatch.state }))
}

async function prepDispatch(ports: Ports, called: Project, name: string, request: Request): Promise<string> {
  checkPrepName(name)
  if (request.task !== undefined) {
    throw new Refusal(`The prep ${name} has no tasks, so its dispatch takes no task.`, 'Call again without task.')
  }

  const need: Need = { role: request.role, purpose: request.purpose }
  const { source } = request
  // Two sessions can dispatch runs of one prep, so the count of its dispatches and the record of the new one share the
  // lock, and the two cannot take the same reference. The cut needs the reference and comes before the record, so a
  // refused cut records no run. The model and the cut take the profile under the lock, as `laneDispatch` does.
  return changePrepWith(ports, called, name, async (file, locked) => {
    const project = await projectIn(locked, called)
    const dispatches = file.dispatches ?? {}
    const run = prepare(project.profile, { name: RECOMMENDED }, dispatches, name, need, undefined, request)
    const { path, common } =
      'brief' in source
        ? { path: source.brief }
        : await cutPrepBrief(ports, project, name, file.scope ?? [], dispatches, request, source, run)
    const { dispatches: dispatched, record } = added(dispatches, run, request.role, path, project.product)
    return { file: { ...file, dispatches: dispatched }, value: answerOf(run, record, project.product, common) }
  })
}

/**
 * The run of `preparedRun` with the effort of the staffing, which a resume and a fix round take as well, since the step
 * hook sets it on each request.
 */
function prepare(
  profile: Profile,
  option: Option,
  dispatches: Readonly<Record<string, Dispatch>>,
  scope: string,
  need: Need,
  row: Task | undefined,
  asked: Pick<Request, 'isFresh' | 'reason'>,
  isShared = false,
  prepLanes: ReadonlyArray<Readonly<Record<string, Dispatch>>> = [],
): Prepared {
  const run = preparedRun(profile, option, dispatches, scope, need, row, asked, isShared, prepLanes)
  const effort = effortFor(profile, option, need)
  return effort === undefined ? run : { ...run, effort }
}

/**
 * `asked` holds the inputs fresh and reason of the call. `isShared` tells, for a spec or an outline, that the lane's
 * prep lists more than one row in `lanes`, and `prepLanes` holds the dispatches of the prep's lanes for a spec of such
 * a lane.
 */
function preparedRun(
  profile: Profile,
  option: Option,
  dispatches: Readonly<Record<string, Dispatch>>,
  scope: string,
  need: Need,
  row: Task | undefined,
  asked: Pick<Request, 'isFresh' | 'reason'>,
  isShared: boolean,
  prepLanes: ReadonlyArray<Readonly<Record<string, Dispatch>>>,
): Prepared {
  const { purpose, task } = need
  const { isFresh } = asked
  if (purpose === 'fix' && row !== undefined) return fixRound(profile, option, dispatches, scope, need, row, asked)

  const round = purpose === 'rereview' ? row?.round : undefined
  const count = Object.keys(dispatches).filter(ref => ref.startsWith(headOf(scope, task, purpose))).length
  // A fresh author part takes the newest reference of its purpose again where its dispatch is `prepared`, as a fresh
  // fix takes its round, since that dispatch would otherwise stay prepared and hold back lane_set, a move of the code
  // repository and project_use.
  const isRetake =
    isFresh && AUTHOR_PARTS.includes(purpose) && dispatches[refOf(scope, task, purpose, count)]?.state === 'prepared'
  const n = round ?? (isRetake ? count : count + 1)
  const ref = refOf(scope, task, purpose, n)
  const model = modelFor(profile, option, { ...need, round })
  if (purpose === 'spec' && isShared) {
    // The lane's own spec author comes first, so that a second spec of a lane, for an unfinished or long spec, reaches
    // the author who wrote that spec, also behind a fresh spec author of a later lane.
    const author = newestStarted(dispatches, isPurpose('spec')) ?? newestOverLanes(prepLanes, isPurpose('spec'))
    return continuing(profile, ref, author, isFresh, model)
  }
  if (!AUTHOR_PARTS.includes(purpose)) return { ref, model, round }
  const own = newestStarted(dispatches, isPurpose(purpose))
  if (own !== undefined || purpose !== 'outline' || isShared) return continuing(profile, ref, own, isFresh, model)
  const spec = newestStarted(dispatches, isPurpose('spec'))
  const isSame = spec !== undefined && isSameModel(spec.model, model)
  return continuing(profile, ref, isSame ? spec : undefined, isFresh, model)
}

/**
 * Refuses a rereview before the first fix round, and one whose round holds a run with its report on record. A rereview
 * of a round whose run is prepared or ended with no report passes, and its dispatch takes the round again. A prepared
 * rereview never ends unless someone spawns it, and with no started agent it has no late report. A run that is starting
 * or started with no report passes with `reason` alone: its agent may still hand in the verdict, and a session that
 * ended before the record of the run or before its turn leaves the run so for good. Answers whether the reason passed
 * such a run.
 */
function checkRereview(
  earlier: Dispatch | undefined,
  task: number | undefined,
  round: number,
  reason: string | undefined,
): boolean {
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
  if (earlier?.state !== 'starting' && earlier?.state !== 'started') return false
  if (reason !== undefined) return true
  throw new Refusal(
    `The rereview of round ${round} of task ${task} is ${earlier.state}, and a second one would share its reference.`,
    'Wait for its report. Once the run ended with no report, call again, and where its session ended before the run ' +
      "had its record or its turn, call again with reason, which the journal marks for the owner's eye.",
  )
}

function fixRound(
  profile: Profile,
  option: Option,
  dispatches: Readonly<Record<string, Dispatch>>,
  scope: string,
  need: Need,
  row: Task,
  asked: Pick<Request, 'isFresh' | 'reason'>,
): Prepared {
  const { task } = need
  const { isFresh, reason } = asked
  // A fresh call takes the round of the task again where its dispatch is `prepared`, so a dispatch that no spawn took
  // up uses up no round. So does a call with reason, the way past a run that will not start: the dispatch then takes
  // back the writer of that round itself, and the round that never ran does not bring the escalation one round closer.
  const isAsked = isFresh || reason !== undefined
  const isRetake = isAsked && dispatches[refOf(scope, task, 'fix', row.round)]?.state === 'prepared'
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
 * The floor holds on each path that starts or resumes an agent. A run resumes the agent of `last`, or a fresh run
 * starts on the model of `last`, only where that model passes the floor. Where it ranks below the floor, as after the
 * floor rose, the run starts a new agent on `model`, the model of the staffing, since the spawn would refuse the model
 * of `last`, and each dispatch would record it again.
 */
function continuing(
  profile: Profile,
  ref: string,
  last: Dispatch | undefined,
  isFresh: boolean,
  model: string,
): Prepared {
  if (last === undefined || startFloorFault(last.model, profile) !== undefined) return { ref, model }
  if (!isFresh) return { ref, model: last.model, agent: last.agent }
  return { ref, model: last.model }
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

/**
 * `path` is the path of the brief, and `product` the checkout of the records in which the dispatch cut it. A dispatch
 * that replaces one of its reference moves to the end as well, since the order of the map tells the newest, and counts
 * one attempt more than the one it replaces, so that the prompt, the record of the start, a turn and a report of the
 * earlier attempt cannot land on it.
 */
function added(
  dispatches: Readonly<Record<string, Dispatch>>,
  run: Prepared,
  role: Role,
  path: string,
  product: string,
  planDigest?: string,
): { dispatches: Record<string, Dispatch>; record: Dispatch } {
  const next = { ...dispatches }
  const earlier = next[run.ref]
  const attempt = earlier === undefined ? 1 : attemptOf(earlier) + 1
  delete next[run.ref]
  const digest = planDigest === undefined ? {} : { plan_digest: planDigest }
  const record: Dispatch = {
    state: 'prepared',
    attempt,
    role,
    model: run.model,
    ...(run.effort === undefined ? {} : { effort: run.effort }),
    brief: toRecord(product, path),
    checkout: product,
    ...agentOf(run),
    ...digest,
  }
  next[run.ref] = record
  return { dispatches: next, record }
}

/**
 * The run of `agentId` in the project of `product`. The store holds the runs of each project, and the lane number of a
 * run of another project names a lane there. A key that holds no attempt names attempt 1.
 */
export async function runOf(
  ports: Ports,
  agentId: string,
  product: string,
): Promise<Pick<Run, 'ref' | 'attempt'> | undefined> {
  const run = (await ports.store.get(`${RUN}${agentId}`)) as Partial<Run> | null | undefined
  if (typeof run?.product !== 'string' || typeof run.ref !== 'string' || run.product !== product) return undefined
  return { ref: run.ref, attempt: typeof run.attempt === 'number' ? run.attempt : 1 }
}

export async function rememberRun(ports: Ports, agentId: string, run: Run): Promise<void> {
  await ports.store.set(`${RUN}${agentId}`, run)
}

/**
 * The effort of the newest run of the agent on record in its store key, or undefined for none. It reads no product,
 * since an agent id names one agent.
 */
export async function effortOfRun(ports: Ports, agentId: string): Promise<Effort | undefined> {
  const run = (await ports.store.get(`${RUN}${agentId}`)) as Partial<Run> | undefined
  return run?.effort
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

/**
 * The first line of the prompt of a run, which the spawn holds to the record of the dispatch. A dispatch can take a
 * reference again with another brief, or with a brief cut anew at the same path, so the line names the brief beside
 * the reference, and the attempt from attempt 2 on.
 */
export function promptOf(product: string, ref: string, record: Dispatch): string {
  const attempt = attemptOf(record)
  const run = attempt === 1 ? ref : `${ref} attempt ${attempt}`
  return `Dispatch ${run}. Read your brief at ${fromRecord(product, record.brief)} and follow it.`
}

/**
 * The launch result of the Agent tool, which comes after this answer, tells the model to respond to the user, so the
 * last text of the pipeline ahead of the end of the turn names how the turn ends.
 */
const NEXT = 'After the launch of a background run, end the turn with one line.'
/**
 * The walk can open in the turn that launches either run, the walk-draft with its first item and the delegated read
 * beside the walk, and the line would hold back an item that the turn owes the owner.
 */
const WALK_PURPOSES: ReadonlySet<string> = new Set<Purpose>([WALK_DRAFT, 'delegated-rulings'])

/**
 * `record` is the record of the run as written, so the prompt matches the first line that the spawn rebuilds from the
 * record. `common` is the path of the common brief of the collectors, for the dispatch that wrote it.
 */
function answerOf(run: Prepared, record: Dispatch, product: string, common?: string): string {
  return print({
    ref: run.ref,
    attempt: attemptOf(record),
    action: actionOf(run),
    agent_type: agentTypeOf(record.role),
    model: run.model,
    effort: run.effort,
    prompt: promptOf(product, run.ref, record),
    agent: run.agent,
    common,
    next: WALK_PURPOSES.has(parseRef(run.ref).purpose) ? undefined : NEXT,
  })
}
