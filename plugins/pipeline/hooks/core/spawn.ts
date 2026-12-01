import { withRecords } from './commit'
import { promptOf, RUN, runOf, staffingWaits } from './dispatch'
import { hasPlanPass, type LaneRef, laneOf, openState, PLAN, parseRef, readState, writeState } from './lanes'
import { type Locked, withLock } from './lock'
import { INHERIT, startFloorFault } from './models'
import type { Call, Ports } from './ports'
import { changePrep, prepOf } from './preps'
import type { Project } from './project'
import { fromRecord, readText, stampToSecond } from './records'
import { Refusal } from './refusal'
import { TASK_PURPOSES } from './reportform'
import { projectOfCall } from './selection'
import type { Dispatch, Profile } from './types'

export type SpawnDecision = { deny: string } | { ref: string; model?: string }

/** The project of a recorded start, and its lane where the lane was open and took the record. */
export type Recorded = { project: Project; lane?: LaneRef }

const PREFIX = 'pipeline:'
const PROMPT = /^Dispatch ([^\s/]+\/[^\s/]+\/[^\s/]+\/\d+)/

/** Whether an agent type is one of this plugin, which the spawn hook holds to a dispatch. */
export function isPipelineAgent(subagentType: string | undefined): subagentType is string {
  return subagentType !== undefined && subagentType.startsWith(PREFIX)
}

/** The reference of the dispatch that the first line of a prompt names. */
export function refOf(prompt: string): string | undefined {
  return PROMPT.exec(prompt.split('\n', 1)[0] ?? '')?.[1]
}

/** Deletes the store key of each agent whose newest dispatch is of the lane, for a lane that has closed. */
export async function forgetLane(ports: Ports, product: string, lane: number): Promise<void> {
  for (const key of await ports.store.keys()) {
    const run = key.startsWith(RUN) ? await runOf(ports, key.slice(RUN.length), product) : undefined
    if (run !== undefined && parseRef(run.ref).lane === lane) await ports.store.delete(key)
  }
}

/**
 * The answer names no model for a resume, since its agent keeps its model. `parentModel` is the model of the parent as
 * the engine names it, which a start of a dispatch on INHERIT runs on.
 */
export async function decideSpawn(
  ports: Ports,
  call: Call,
  e: { subagentType: string; prompt: string; resumeAgentId?: string; parentModel: string },
): Promise<SpawnDecision> {
  try {
    return await decide(ports, call, e.subagentType.slice(PREFIX.length), e.prompt, e.resumeAgentId, e.parentModel)
  } catch (error) {
    if (error instanceof Refusal) return { deny: error.message }
    throw error
  }
}

async function decide(
  ports: Ports,
  call: Call,
  role: string,
  prompt: string,
  resumeAgentId: string | undefined,
  parentModel: string,
): Promise<SpawnDecision> {
  const ref = refOf(prompt)
  if (ref === undefined) {
    throw new Refusal(
      'The first line of the prompt of a pipeline agent names no dispatch.',
      'Call dispatch, and pass the prompt of its answer to the Agent tool as it stands.',
    )
  }
  const project = await projectOfCall(ports, call)
  const { record, isWaiting, isPlanStale } = await withLock(ports, project.gitDir, locked =>
    recordOf(locked, project, ref),
  )
  if (record?.state !== 'prepared') {
    throw new Refusal(`No prepared dispatch has the reference ${ref}.`, 'Call dispatch for the run, then spawn it.')
  }
  if (record.role !== role) {
    throw new Refusal(
      `The dispatch ${ref} is a run of the role ${record.role}, and the call spawns ${PREFIX}${role}.`,
      `Spawn the agent type ${PREFIX}${record.role}.`,
    )
  }
  // A brief that the module cut names absolute paths of the place of its cut, as the spec, the constraints and the
  // folder of the lane, so its agent would read and write at the old place after a move of the product repository.
  if (record.checkout !== undefined && record.checkout !== project.product) {
    throw new Refusal(
      `The dispatch ${ref} was cut in the checkout ${record.checkout}, and the records lie in ${project.product} ` +
        'now, so its brief names paths of the old place.',
      'Call dispatch for the run again, which cuts its brief at the new place, then spawn the prompt of that answer.',
    )
  }
  const brief = fromRecord(project.product, record.brief)
  // After a give-back the next dispatch takes the same reference and can name another brief, and the prompt of the
  // earlier answer would send the agent to the brief of the ended run.
  if (prompt.split('\n', 1)[0] !== promptOf(ref, brief)) {
    throw new Refusal(
      `The first line of the prompt differs from the one of the dispatch ${ref} on record, which names the brief ` +
        `${brief}, as the prompt of an earlier dispatch of the same reference does.`,
      `Spawn the prompt of the newest answer of dispatch for ${ref}, with its first line as it stands.`,
    )
  }
  if (isWaiting) throw staffingWaits(`the lane of ${ref}`)
  if (isPlanStale) {
    throw new Refusal(
      `The brief of the run ${ref} was cut from another text of plan.md than the one that has a pass of plan_check ` +
        'now, or plan.md or the staffing changed after the pass.',
      'Call plan_check, whose pass ends each prepared run of a task that was cut from another text of plan.md, then ' +
        'call dispatch for the run again, which cuts its brief from the plan that passed, and spawn the prompt of ' +
        'that answer.',
    )
  }
  if (resumeAgentId !== record.agent) {
    const prepared = record.agent === undefined ? 'a start' : `a resume of the agent ${record.agent}`
    const called = resumeAgentId === undefined ? 'starts a new agent' : `resumes the agent ${resumeAgentId}`
    throw new Refusal(
      `The dispatch ${ref} prepared ${prepared}, and the call ${called}.`,
      'Follow the action of the answer of dispatch, or call dispatch again with fresh.',
    )
  }
  if (record.agent !== undefined) return { ref }
  if (record.model === INHERIT) return { ref, model: heldToFloor(parentModel, project.profile, ref) }
  // The floor can rise between the dispatch and the spawn.
  if (startFloorFault(record.model, project.profile) !== undefined) {
    throw new Refusal(
      `The dispatch ${ref} runs on ${record.model}, which ranks below the floor ${project.profile.staffing.floor} of ` +
        'the profile.',
      'Dispatch the run again, and where the staffing of its lane names that model, propose the staffing again.',
    )
  }
  return { ref, model: record.model }
}

/** The parent's model for the start of `ref`, held to the floor as the dispatch holds the model of the main loop. */
function heldToFloor(parentModel: string, profile: Profile, ref: string): string {
  const fault = startFloorFault(parentModel, profile)
  if (fault === undefined) return parentModel
  const { floor } = profile.staffing
  throw new Refusal(
    `The main loop runs on ${parentModel}, which ${fault}, and the dispatch ${ref} runs on the model of the main loop.`,
    `Switch the main loop to a model at or above the floor ${floor}, then spawn ${ref} again with the same prompt.`,
  )
}

async function holderOf(ports: Ports, project: Project, ref: string): Promise<{ lane: LaneRef } | { prep: string }> {
  const { scope, lane } = parseRef(ref)
  return lane === undefined ? { prep: scope } : { lane: await laneOf(ports, project, lane) }
}

/**
 * `isPlanStale` tells that a run of a task would start from a brief cut from a plan text that no pass covers now, also
 * where plan_check passed an edit of plan.md after the dispatch, since the brief came from the text before the edit.
 */
async function recordOf(
  locked: Locked,
  project: Project,
  ref: string,
): Promise<{ record: Dispatch | undefined; isWaiting: boolean; isPlanStale: boolean }> {
  const holder = await holderOf(locked, project, ref)
  if ('prep' in holder) {
    const record = (await prepOf(locked, project, holder.prep)).dispatches?.[ref]
    return { record, isWaiting: false, isPlanStale: false }
  }
  const { lane } = holder
  const state = await openState(locked, lane)
  const record = state.dispatches?.[ref]
  const isTaskRun = TASK_PURPOSES.includes(parseRef(ref).purpose)
  const isPlanStale =
    isTaskRun &&
    (!(await hasPlanPass(state, await readText(locked, `${lane.folder}/${PLAN}`))) ||
      record?.plan_digest !== state.plan_checked)
  return { record, isWaiting: state.staffing?.state === 'waiting', isPlanStale }
}

/**
 * Marks the dispatch of `ref` as started at the current second with the agent and the model that the engine answered,
 * and points the store key of the agent at it, so that a resumed agent's key names its newest dispatch.
 */
export async function recordSpawn(
  ports: Ports,
  call: Call,
  ref: string,
  agentId: string | undefined,
  model: string,
): Promise<Recorded> {
  const project = await projectOfCall(ports, call)
  const holder = await holderOf(ports, project, ref)
  const at = stampToSecond(await ports.clock.now())
  const started = (record: Dispatch | undefined): Dispatch => {
    if (record === undefined) throw new Error(`No dispatch has the reference ${ref}.`)
    return { ...record, state: 'started', model, started_at: at, ...(agentId === undefined ? {} : { agent: agentId }) }
  }

  let agent: string | undefined
  if ('lane' in holder) {
    const { lane } = holder
    const record = await withRecords(ports, project, async locked => {
      const state = await readState(locked, lane)
      // The agent runs already, so a refusal would only fail the hook, and a lane that closed takes no record of it.
      if (state.closed !== undefined) return undefined
      const marked = started(state.dispatches?.[ref])
      await writeState(locked, lane, { ...state, dispatches: { ...state.dispatches, [ref]: marked } })
      return marked
    })
    if (record === undefined) return { project }
    agent = record.agent
  } else {
    const file = await changePrep(ports, project, holder.prep, prep => ({
      ...prep,
      dispatches: { ...prep.dispatches, [ref]: started(prep.dispatches?.[ref]) },
    }))
    agent = file.dispatches?.[ref]?.agent
  }

  // After the record, so that the key names no dispatch whose start the records lack.
  if (agent !== undefined) await ports.store.set(`${RUN}${agent}`, { product: project.product, ref })
  return 'lane' in holder ? { project, lane: holder.lane } : { project }
}
