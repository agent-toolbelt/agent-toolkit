import { withRecords } from './commit'
import { promptOf, rememberRun, RUN, runOf, sharedPrepOf, staffingWaits } from './dispatch'
import {
  attemptOf,
  givenBack,
  journal,
  laneFileIn,
  type LaneRef,
  laneOf,
  openLeased,
  PLAN,
  parseRef,
  readState,
  releasedClaim,
  writeState,
} from './lanes'
import { dropLeaseNote, isHolder } from './lease'
import type { Locked } from './lock'
import { INHERIT, startFloorFault } from './models'
import type { Call, Ports } from './ports'
import { changePrep, changePrepWith, prepOf } from './preps'
import { type Project, projectAt, projectIn } from './project'
import { AGENT_PREFIX } from './purposes'
import { branchOf, digestOf, fromRecord, numberText, readText, stampToSecond } from './records'
import { Refusal } from './refusal'
import { TASK_PURPOSES } from './reportform'
import { projectOfCall } from './selection'
import type { Dispatch, Effort, Profile } from './types'

/**
 * `product` is the checkout of the records in which the decision claimed the dispatch. The record and the release of
 * the start go there, since a project_use of the session can run while the engine starts the agent. `start.cwd` is the
 * folder that the start of the agent runs in, the worktree of its lane. `effort` is the effort of the run, which the
 * step hook sets on each request of its agent, for a start and for a resume alike. `goesOn` is the reference of the run
 * on record that a resume with no dispatch line continues, which claims nothing.
 */
type SpawnDecision =
  | { deny: string }
  | { goesOn: string }
  | { ref: string; attempt: number; product: string; effort?: Effort; start?: { model: string; cwd?: string } }

/**
 * The project of a start, and its lane where the lane was open and took the record. `recordSpawn` answers undefined
 * where the records took no start: the lane closed, or a close, a reason, a take of the lane by another process or
 * another attempt of the reference ended the claim of the attempt or took the reference while the engine started the
 * agent.
 */
export type Recorded = { project: Project; lane?: LaneRef }

type Started = Exclude<SpawnDecision, { deny: string } | { goesOn: string }>
/** A spawn of a pipeline agent, with the role that its agent type names. */
type Spawn = { ref: string; role: string; prompt: string; resumeAgentId: string | undefined; parentModel: string }
/** What the checks of a spawn write for its dispatch: the claim of the start, or the end of a run that cannot start. */
type Outcome = { record: Dispatch; decision: Started } | { record: Dispatch; refusal: Refusal }
/**
 * What the checks of a spawn read from its lane, with `cwd`, the folder of a start of its run. A run of a prep has no
 * staffing to wait for, no plan and no worktree. `plan` is `pass-taken-back` where plan.md still holds the text that
 * the brief of the run was cut from and no pass of plan_check covers that text, `stale` where plan.md holds another
 * text or none, and `covered` for a run that a pass covers or that needs none.
 */
type LaneFacts = { isWaiting: boolean; plan: 'covered' | 'pass-taken-back' | 'stale'; cwd?: string }

const PROMPT = /^Dispatch ([^\s/]+\/[^\s/]+\/[^\s/]+\/\d+)/

/** Whether an agent type is one of this plugin, which the spawn hook holds to a dispatch. */
export function isPipelineAgent(subagentType: string | undefined): subagentType is string {
  return subagentType !== undefined && subagentType.startsWith(AGENT_PREFIX)
}

/** The reference of the dispatch that the first line of a prompt names. */
export function refOf(prompt: string): string | undefined {
  return PROMPT.exec(prompt.split('\n', 1)[0] ?? '')?.[1]
}

/**
 * Deletes the store key of each agent whose newest dispatch is of the lane, and the note of its lease in the key of the
 * process, for a lane that has closed.
 */
export async function forgetLane(ports: Ports, product: string, lane: number): Promise<void> {
  for (const key of await ports.store.keys()) {
    const run = key.startsWith(RUN) ? await runOf(ports, key.slice(RUN.length), product) : undefined
    if (run !== undefined && parseRef(run.ref).lane === lane) await ports.store.delete(key)
  }
  await dropLeaseNote(ports, product, lane)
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
    const ref = refOf(e.prompt)
    if (ref === undefined) {
      const goesOn = e.resumeAgentId === undefined ? undefined : await runGoingOn(ports, call, e.resumeAgentId)
      if (goesOn !== undefined) return { goesOn }
      throw new Refusal(
        'The first line of the prompt of a pipeline agent names no dispatch.',
        'Call dispatch, and pass the prompt of its answer to the Agent tool as it stands.',
      )
    }
    const { prompt, resumeAgentId, parentModel } = e
    const role = e.subagentType.slice(AGENT_PREFIX.length)
    return await decide(ports, call, { ref, role, prompt, resumeAgentId, parentModel })
  } catch (error) {
    if (error instanceof Refusal) return { deny: error.message }
    throw error
  }
}

/**
 * The reference of the run of `agentId` where the records hold it as started with no report, which a resume with no
 * dispatch line continues. The engine wakes an agent that parked on a background command of its own by such a resume,
 * and a message of the controller to the agent arrives as the same event. A report ends the dispatch, so a resume
 * behind it gets no run. The read takes no lease and writes nothing, since the resume gives the agent nothing that it
 * did not have before it parked.
 */
async function runGoingOn(ports: Ports, call: Call, agentId: string): Promise<string | undefined> {
  const project = await projectOfCall(ports, call)
  const run = await runOf(ports, agentId, project.product)
  if (run === undefined) return undefined
  const record = await withRecords(ports, project, async locked => {
    const holder = await holderOf(locked, project, run.ref)
    if ('prep' in holder) return (await prepOf(locked, project, holder.prep)).dispatches?.[run.ref]
    return (await readState(locked, holder.lane)).dispatches[run.ref]
  })
  const isOn = record?.state === 'started' && record.agent === agentId && attemptOf(record) === run.attempt
  return isOn ? run.ref : undefined
}

/**
 * Checks the spawn and claims its dispatch as starting in one span of the lock, so that the claim and the checks see
 * one state. The claim keeps a pass of plan_check, a change of the staffing or of the profile and a second spawn from
 * ending or starting again a run whose agent may work.
 */
async function decide(ports: Ports, call: Call, spawn: Spawn): Promise<Started> {
  const project = await projectOfCall(ports, call)
  const holder = await holderOf(ports, project, spawn.ref)
  const outcome =
    'prep' in holder
      ? await outcomeInPrep(ports, project, holder.prep, spawn)
      : await outcomeInLane(ports, project, call, holder.lane, spawn)
  if ('refusal' in outcome) throw outcome.refusal
  return outcome.decision
}

/**
 * `plan` is other than `covered` where a run of a task would start from a brief cut from a plan text that no pass
 * covers now, also where plan_check passed an edit of plan.md after the dispatch, since the brief came from the text
 * before the edit.
 *
 * The lease comes first, so a process that lost the lane writes nothing into it. A spawn on a free lane takes the lease
 * in the span of its claim, so no other process takes the lane while the run starts: a session of a new process can
 * spawn a run that the release of the old process left prepared. The checks take the profile under the lock, since a
 * profile_set of another session can raise the floor while the spawn waits for the lock.
 */
async function outcomeInLane(
  ports: Ports,
  called: Project,
  call: Call,
  given: LaneRef,
  spawn: Spawn,
): Promise<Outcome> {
  const { ref } = spawn
  return withRecords(ports, called, async locked => {
    const project = await projectIn(locked, called)
    const lane = await laneFileIn(locked, given)
    const state = await openLeased(locked, project, call, lane)
    const record = state.dispatches[ref]
    const isTaskRun = TASK_PURPOSES.includes(parseRef(ref).purpose)
    const text = isTaskRun ? await readText(locked, `${lane.folder}/${PLAN}`) : undefined
    const digest = text === undefined ? undefined : await digestOf(text)
    const isBriefText = digest !== undefined && record?.plan_digest === digest
    const plan =
      !isTaskRun || (isBriefText && state.plan_checked === digest)
        ? 'covered'
        : isBriefText
          ? 'pass-taken-back'
          : 'stale'
    const isWaiting = state.staffing?.state === 'waiting'
    const cwd = await startFolderOf(locked, project, lane, ref)
    const outcome = outcomeOf(project, spawn, record, { isWaiting, plan, cwd })
    const dispatches = { ...state.dispatches, [ref]: outcome.record }
    if ('decision' in outcome) {
      // A resume keeps the folder of its first start, so it works in the worktree as well.
      if (cwd !== undefined) await checkBranch(locked, lane, cwd, ref)
      await writeState(locked, lane, { ...state, dispatches })
      return outcome
    }
    // The refusal names a new dispatch of the run, which a prepared writer of the old cut would refuse as a second
    // writer of the worktree, so the run ends here and gives back what it took in its task row.
    await writeState(locked, lane, givenBack({ ...state, dispatches }, [ref]))
    await journal(locked, lane, { event: 'dispatch-moved', ref, checkout: outcome.record.checkout })
    return outcome
  })
}

/**
 * The worktree of the lane, which a start of a role agent runs in, so that its bare commands reach the code of the
 * lane. A spec in a lane of a prep that hands over more than one lane starts in the folder of the session, since the
 * later resumes of its author write the specs of lanes on other code repositories.
 */
async function startFolderOf(ports: Ports, project: Project, lane: LaneRef, ref: string): Promise<string | undefined> {
  const isSharedSpec = parseRef(ref).purpose === 'spec' && (await sharedPrepOf(ports, project, lane)) !== undefined
  return isSharedSpec ? undefined : lane.file.worktree
}

/**
 * Refuses a run in `worktree` of a lane that records a branch while the worktree is on another branch or has a
 * detached HEAD, as after the owner checked out another branch there to look at something: the agent would work and
 * commit on that branch, while its brief names the branch of the lane.
 */
async function checkBranch(locked: Locked, lane: LaneRef, worktree: string, ref: string): Promise<void> {
  const recorded = lane.file.branch ?? undefined
  if (recorded === undefined) return
  const branch = await branchOf(locked, worktree)
  if (branch === recorded) return
  const holds = branch === undefined ? 'has a detached HEAD' : `is on the branch ${branch}`
  throw new Refusal(
    `The worktree ${worktree} of lane ${numberText(lane.number)} ${holds}, and the lane records the branch ` +
      `${recorded}, so the agent of ${ref} would work on another branch than the one of its lane.`,
    `Check out ${recorded} in ${worktree}, then spawn the prompt again.`,
  )
}

/** The checks take the profile under the lock, as `outcomeInLane` does. */
async function outcomeInPrep(ports: Ports, called: Project, name: string, spawn: Spawn): Promise<Outcome> {
  const facts: LaneFacts = { isWaiting: false, plan: 'covered' }
  return changePrepWith(ports, called, name, async (prep, locked) => {
    const found = outcomeOf(await projectIn(locked, called), spawn, prep.dispatches?.[spawn.ref], facts)
    return { file: { ...prep, dispatches: { ...prep.dispatches, [spawn.ref]: found.record } }, value: found }
  })
}

/** The outcome of the checks of `spawn` on `record`, its dispatch. A refusal that changes no record throws. */
function outcomeOf(project: Project, spawn: Spawn, record: Dispatch | undefined, facts: LaneFacts): Outcome {
  const { ref, role, prompt, resumeAgentId, parentModel } = spawn
  if (record?.state !== 'prepared') {
    throw new Refusal(`No prepared dispatch has the reference ${ref}.`, 'Call dispatch for the run, then spawn it.')
  }
  if (record.role !== role) {
    throw new Refusal(
      `The dispatch ${ref} is a run of the role ${record.role}, and the call spawns ${AGENT_PREFIX}${role}.`,
      `Spawn the agent type ${AGENT_PREFIX}${record.role}.`,
    )
  }
  // A brief that the module cut names absolute paths of the place of its cut, as the spec, the guidance and the folder
  // of the lane, so its agent would read and write at the old place after a move of the product repository.
  if (record.checkout !== undefined && record.checkout !== project.product) {
    const refusal = new Refusal(
      `The dispatch ${ref} was cut in the checkout ${record.checkout}, and the records lie in ${project.product} ` +
        'now, so its brief names paths of the old place.',
      'Call dispatch for the run again, which cuts its brief at the new place, then spawn the prompt of that answer.',
    )
    return { record: { ...record, state: 'ended' }, refusal }
  }
  const attempt = attemptOf(record)
  const brief = fromRecord(project.product, record.brief)
  // After a give-back the next dispatch takes the same reference and can name the same brief, cut anew, so the prompt
  // of an earlier answer would send the agent to the work of the ended attempt.
  if (prompt.split('\n', 1)[0] !== promptOf(project.product, ref, record)) {
    throw new Refusal(
      `The first line of the prompt differs from the one of the dispatch ${ref} on record, which is attempt ` +
        `${attempt} and names the brief ${brief}, as the prompt of an earlier attempt of the same reference does.`,
      `Spawn the prompt of the newest answer of dispatch for ${ref}, with its first line as it stands.`,
    )
  }
  if (facts.isWaiting) throw staffingWaits(`the lane of ${ref}`)
  // A pass of the same text keeps the run prepared, so a new dispatch would meet it as a second writer of the worktree.
  if (facts.plan === 'pass-taken-back') {
    throw new Refusal(
      `The pass of plan_check under which the brief of the run ${ref} was cut was taken back, and plan.md still ` +
        'holds the text that the brief was cut from.',
      'Call plan_check, then spawn the same prompt again, since its brief was cut from the text that the check ' +
        'passes.',
    )
  }
  if (facts.plan === 'stale') {
    throw new Refusal(
      `The brief of the run ${ref} was cut from another text of plan.md than the one that has a pass of plan_check ` +
        'now, or plan.md changed after the pass.',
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
  // The floor can rise between the dispatch and the spawn. The record of a resume holds the model of its agent, and a
  // record on INHERIT has no rank, so it passes here and meets the floor through the model of the main loop.
  if (startFloorFault(record.model, project.profile) !== undefined) {
    throw new Refusal(
      `The dispatch ${ref} runs on ${record.model}, which ranks below the floor ${project.profile.staffing.floor} of ` +
        'the profile.',
      record.agent === undefined
        ? 'Dispatch the run again, and where the staffing of its lane names that model, propose the staffing again.'
        : 'Dispatch the run again with fresh, which starts a new agent on the model of the staffing.',
    )
  }
  const claimed: Dispatch = { ...record, state: 'starting' }
  const decision = { ref, attempt, product: project.product, effort: record.effort }
  // The engine keeps the folder of the first start for a resume.
  if (record.agent !== undefined) return { record: claimed, decision }
  const folder = facts.cwd === undefined ? {} : { cwd: facts.cwd }
  if (record.model === INHERIT) {
    return {
      record: claimed,
      decision: { ...decision, start: { model: heldToFloor(parentModel, project.profile, ref), ...folder } },
    }
  }
  return { record: claimed, decision: { ...decision, start: { model: record.model, ...folder } } }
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

function isClaimOf(record: Dispatch | undefined, attempt: number): record is Dispatch {
  return record?.state === 'starting' && attemptOf(record) === attempt
}

/**
 * Takes back the claim of attempt `attempt` of `ref` in the project of `product` after its start failed: in a prep it
 * goes back to prepared, and in a lane `releasedClaim` decides. A lane that closed takes no write, since the commit of
 * the closing turn of its main loop is the last commit of the lane, and it refuses each spawn. A dispatch in another
 * state or of another attempt stays as it is, and so does each dispatch of a lane whose lease names another process: a
 * take of the lane sets the claim back at the same attempt, so the claim there can be the one of the process that took
 * the lane.
 */
export async function releaseStart(ports: Ports, product: string, ref: string, attempt: number): Promise<void> {
  const project = await projectAt(ports, product)
  const holder = await holderOf(ports, project, ref)
  if ('prep' in holder) {
    await changePrep(ports, project, holder.prep, prep => {
      const record = prep.dispatches?.[ref]
      if (!isClaimOf(record, attempt)) return prep
      return { ...prep, dispatches: { ...prep.dispatches, [ref]: { ...record, state: 'prepared' } } }
    })
    return
  }
  const { lane } = holder
  await withRecords(ports, project, async locked => {
    const state = await readState(locked, lane)
    const record = state.dispatches[ref]
    if (state.closed !== undefined || !isHolder(locked, state) || !isClaimOf(record, attempt)) return
    await writeState(locked, lane, releasedClaim(state, ref, record).state)
  })
}

/**
 * Marks the claim of attempt `attempt` of `ref` in the project of `product` as started at the current second with the
 * agent and the model that the engine answered, and points the store key of the agent at it, so that a resumed agent's
 * key names its newest dispatch. A close, a reason or another attempt that ended the claim or took the reference while
 * the engine started the agent stays as it is, and so does a lane whose lease another process took, as `releaseStart`
 * says. The answer is undefined then.
 */
export async function recordSpawn(
  ports: Ports,
  product: string,
  ref: string,
  attempt: number,
  agentId: string | undefined,
  model: string,
): Promise<Recorded | undefined> {
  const project = await projectAt(ports, product)
  const holder = await holderOf(ports, project, ref)
  const at = stampToSecond(await ports.clock.now())
  const started = (record: Dispatch | undefined): Dispatch | undefined => {
    if (!isClaimOf(record, attempt)) return undefined
    return { ...record, state: 'started', model, started_at: at, ...(agentId === undefined ? {} : { agent: agentId }) }
  }

  const record =
    'lane' in holder
      ? await withRecords(ports, project, async locked => {
          const { lane } = holder
          const state = await readState(locked, lane)
          // The agent runs already, so a refusal would only fail the hook, and a lane that closed or that another
          // process took takes no record of it.
          if (state.closed !== undefined || !isHolder(locked, state)) return undefined
          const marked = started(state.dispatches[ref])
          if (marked !== undefined) {
            await writeState(locked, lane, { ...state, dispatches: { ...state.dispatches, [ref]: marked } })
          }
          return marked
        })
      : await changePrepWith(ports, project, holder.prep, prep => {
          const marked = started(prep.dispatches?.[ref])
          const file = marked === undefined ? prep : { ...prep, dispatches: { ...prep.dispatches, [ref]: marked } }
          return { file, value: marked }
        })
  if (record === undefined) return undefined

  // After the record, so that the key names no dispatch whose start the records lack.
  if (record.agent !== undefined) {
    await rememberRun(ports, record.agent, { product: project.product, ref, attempt, effort: record.effort })
  }
  return 'lane' in holder ? { project, lane: holder.lane } : { project }
}
