import { fill, slotsFor } from './brief'
import {
  isTaskClosed,
  journal,
  type LaneRef,
  laneOf,
  readState,
  taskFolder,
  taskRow,
  taskText,
  writeState,
} from './lanes'
import { ESCALATION, modelFor, type Need } from './models'
import { type Option, optionOfStaffing } from './plan'
import type { Call, Input, Ports } from './ports'
import { changePrep, checkPrepName, prepOf } from './preps'
import { bind, type Project } from './project'
import { OTHER, ROLE_OF, ROLES } from './purposes'
import { numberText, readText, writeText } from './records'
import { Refusal } from './refusal'
import { TASK_PURPOSES } from './reportform'
import { laneOrPrep, textOf } from './schema'
import { RECOMMENDED } from './staffing'
import type { Dispatch, Profile, Role, State } from './types'
import { print } from './yaml'

// One author writes the spec, the outline, the plan and the folds of a lane, so each of these runs continues it.
const AUTHOR_RESUMES = ['fold', 'outline', 'plan']
const TEMPLATES: Readonly<Record<string, string>> = {
  'final-review': 'brief-reviewer.md',
  fix: 'brief-fix.md',
  fold: 'brief-author.md',
  implement: 'brief-implementer.md',
  'minor-pass': 'brief-implementer.md',
  outline: 'brief-author.md',
  plan: 'brief-author.md',
  rereview: 'brief-reviewer.md',
  review: 'brief-reviewer.md',
  spec: 'brief-author.md',
  'test-gate-scan': 'brief-reviewer.md',
  wave: 'brief-implementer.md',
}
/** The folder of the cut briefs of a lane, which `pipeline/.gitignore` keeps out of the commits of the lane. */
const BRIEFS = 'scratch/briefs'

type Task = State['tasks'][number]
type Request = { purpose: string; role: Role; task?: number; brief?: string; isFresh: boolean }
/** `agent` names the agent that a resume continues. */
type Prepared = { ref: string; model: string; agent?: string; round?: number }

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
  const brief = textOf(input, 'brief')
  if (brief === undefined && TEMPLATES[purpose] === undefined) {
    throw new Refusal(
      `The kit has no brief template for the purpose ${purpose}.`,
      'Write the brief into a file and call again with its absolute path as brief.',
    )
  }
  if (brief !== undefined && !(brief.startsWith('/') && (await ports.files.exists(brief)))) {
    throw new Refusal(`The brief ${brief} is no file at an absolute path.`, 'Call again with the path of the file.')
  }
  const request: Request = { purpose, role, task, brief, isFresh: input['fresh'] === true }

  const holder = laneOrPrep(input, 'dispatch')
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

async function laneDispatch(ports: Ports, project: Project, lane: LaneRef, request: Request): Promise<string> {
  const { purpose, role, task } = request
  const label = `lane ${numberText(lane.number)}`
  const state = await readState(ports, lane)
  if (state.staffing?.state === 'waiting') throw staffingWaits(label)
  const isTaskPurpose = TASK_PURPOSES.includes(purpose)
  if (isTaskPurpose && state.plan_checked !== true) {
    throw new Refusal(
      `The plan of ${label} has not passed plan_check, or its staffing changed after the pass.`,
      'Call plan_check, then call again.',
    )
  }
  const row = task === undefined ? undefined : taskRow(state, lane, task)
  if (isTaskPurpose && row !== undefined && isTaskClosed(row.state)) {
    throw new Refusal(`The task ${task} of ${label} is ${row.state}.`, 'Dispatch a run of an open task.')
  }

  // With no staffing applied yet, as for the spec and the outline, a run takes the profile's staffing.
  const option = state.staffing === undefined ? { name: RECOMMENDED } : optionOfStaffing(state.staffing)
  const need: Need = { role, purpose, task, taskClass: row?.class }
  const dispatches = state.dispatches ?? {}
  const run = prepare(project.profile, option, dispatches, numberText(lane.number), need, row, request.isFresh)

  let path = request.brief
  if (path === undefined) {
    path =
      purpose === 'implement' && task !== undefined
        ? `${taskFolder(lane, task)}/brief.md`
        : `${lane.folder}/${BRIEFS}/${run.ref.replaceAll('/', '-')}.md`
    const slots = await slotsFor(ports, project, lane, {
      ...need,
      round: run.round,
      ref: run.ref,
      commits: row?.commits ?? [],
    })
    await writeText(ports, path, fill(await templateOf(ports, purpose), slots))
  }

  const isRunning = row !== undefined && task !== undefined && (purpose === 'implement' || purpose === 'fix')
  const tasks = isRunning
    ? { ...state.tasks, [task]: { ...row, state: 'running' as const, round: run.round ?? row.round } }
    : state.tasks
  await writeState(ports, lane, { ...state, tasks, dispatches: added(dispatches, run, role, path) })
  const line = { event: 'dispatch', ref: run.ref, action: actionOf(run), model: run.model, ...agentOf(run) }
  await journal(ports, lane, line)
  return answerOf(run, role, path)
}

async function prepDispatch(ports: Ports, project: Project, name: string, request: Request): Promise<string> {
  checkPrepName(name)
  if (request.task !== undefined) {
    throw new Refusal(`The prep ${name} has no tasks, so its dispatch takes no task.`, 'Call again without task.')
  }
  const path = request.brief
  if (path === undefined) {
    throw new Refusal(
      `The brief templates of the kit take the records of a lane, so a run of the prep ${name} needs a brief file.`,
      'Write the brief into a file and call again with its absolute path as brief.',
    )
  }

  // Only the session bound to the prep dispatches its runs, so the count of its dispatches can stay outside the lock.
  const dispatches = (await prepOf(ports, project, name)).dispatches ?? {}
  const need: Need = { role: request.role, purpose: request.purpose }
  const run = prepare(project.profile, { name: RECOMMENDED }, dispatches, name, need, undefined, request.isFresh)
  await changePrep(ports, project, name, file => ({
    ...file,
    dispatches: added(file.dispatches ?? {}, run, request.role, path),
  }))
  return answerOf(run, request.role, path)
}

function prepare(
  profile: Profile,
  option: Option,
  dispatches: Readonly<Record<string, Dispatch>>,
  scope: string,
  need: Need,
  row: Task | undefined,
  isFresh: boolean,
): Prepared {
  const { purpose, task } = need
  if (purpose === 'fix' && row !== undefined) return fixRound(profile, option, dispatches, scope, need, row, isFresh)

  const round = purpose === 'rereview' ? row?.round : undefined
  const n = round ?? Object.keys(dispatches).filter(ref => ref.startsWith(headOf(scope, task, purpose))).length + 1
  const ref = refOf(scope, task, purpose, n)
  const model = modelFor(profile, option, { ...need, round })
  if (!AUTHOR_RESUMES.includes(purpose)) return { ref, model, round }
  return continuing(ref, newestStarted(dispatches, (_, dispatch) => dispatch.role === 'author'), isFresh, model)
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
  return { ...continuing(ref, implementer, isFresh, model), round }
}

function continuing(ref: string, last: Dispatch | undefined, isFresh: boolean, model: string): Prepared {
  if (last === undefined) return { ref, model }
  return isFresh ? { ref, model: last.model } : { ref, model: last.model, agent: last.agent }
}

// Each dispatch goes to the end of the map, so the last match is the newest.
function newestStarted(
  dispatches: Readonly<Record<string, Dispatch>>,
  isMatch: (ref: string, dispatch: Dispatch) => boolean,
): Dispatch | undefined {
  const isStarted = (dispatch: Dispatch): boolean => dispatch.state !== 'prepared' && dispatch.agent !== undefined
  return Object.entries(dispatches)
    .reverse()
    .find(([ref, dispatch]) => isStarted(dispatch) && isMatch(ref, dispatch))?.[1]
}

// A dispatch that replaces one of its reference moves to the end as well, since the order of the map tells the newest.
function added(
  dispatches: Readonly<Record<string, Dispatch>>,
  run: Prepared,
  role: Role,
  brief: string,
): Record<string, Dispatch> {
  const next = { ...dispatches }
  delete next[run.ref]
  next[run.ref] = { state: 'prepared', role, model: run.model, brief, ...agentOf(run) }
  return next
}

function agentOf(run: Prepared): { agent?: string } {
  return run.agent === undefined ? {} : { agent: run.agent }
}

async function templateOf(ports: Ports, purpose: string): Promise<string> {
  const path = `${ports.pluginRoot}/kit/${TEMPLATES[purpose]}`
  const text = await readText(ports, path)
  if (text === undefined) throw new Error(`The kit of the plugin has no brief template ${path}.`)
  return text
}

function actionOf(run: Prepared): 'resume' | 'start' {
  return run.agent === undefined ? 'start' : 'resume'
}

function answerOf(run: Prepared, role: Role, brief: string): string {
  return print({
    ref: run.ref,
    action: actionOf(run),
    agent_type: `pipeline:${role}`,
    model: run.model,
    prompt: `Dispatch ${run.ref}. Read your brief at ${brief} and follow it.`,
    ...agentOf(run),
  })
}
