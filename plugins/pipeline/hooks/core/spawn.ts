import { writeAndCommit } from './commit'
import { laneOfScope, parseRef } from './dispatch'
import { laneOf, pathOf, readState, writeState } from './lanes'
import type { Call, Ports } from './ports'
import { prepFolder, prepOf } from './preps'
import { findProject, type Project } from './project'
import { writeYaml } from './records'
import { Refusal } from './refusal'
import type { Dispatch } from './types'

export type SpawnDecision = { pass: true } | { deny: string } | { ref: string; model?: string }

/** The newest dispatch of an agent: the product repository of its project and the reference. */
export type Run = { product: string; ref: string }

const PREFIX = 'pipeline:'
// One key per agent, since a write of a shared map could drop the entry that another session wrote at the same time.
const RUN = 'run/'
const PROMPT = /^Dispatch ([^\s/]+\/[^\s/]+\/[^\s/]+\/\d+)/

export async function runOf(ports: Ports, agentId: string): Promise<Run | undefined> {
  const run = (await ports.store.get(`${RUN}${agentId}`)) as Partial<Run> | null | undefined
  return typeof run?.product === 'string' && typeof run.ref === 'string'
    ? { product: run.product, ref: run.ref }
    : undefined
}

/**
 * Passes a spawn of an agent type outside the plugin, and holds a spawn of a role agent to its prepared dispatch: the
 * reference on the first line of the prompt, the role, a staffing that does not wait, and the agent of a resume. The
 * answer names the model for a start and none for a resume, whose agent keeps its model.
 */
export async function decideSpawn(
  ports: Ports,
  call: Call,
  e: { subagentType?: string; prompt: string; resumeAgentId?: string },
): Promise<SpawnDecision> {
  if (e.subagentType === undefined || !e.subagentType.startsWith(PREFIX)) return { pass: true }
  try {
    return await decide(ports, call, e.subagentType.slice(PREFIX.length), e.prompt, e.resumeAgentId)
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
): Promise<SpawnDecision> {
  const ref = PROMPT.exec(prompt.split('\n', 1)[0] ?? '')?.[1]
  if (ref === undefined) {
    throw new Refusal(
      'The first line of the prompt of a pipeline agent names no dispatch.',
      'Call dispatch, and pass the prompt of its answer to the Agent tool as it stands.',
    )
  }
  const { record, isWaiting } = await recordOf(ports, await findProject(ports, call.cwd), ref)
  if (record?.state !== 'prepared') {
    throw new Refusal(`No prepared dispatch has the reference ${ref}.`, 'Call dispatch for the run, then spawn it.')
  }
  if (record.role !== role) {
    throw new Refusal(
      `The dispatch ${ref} is a run of the role ${record.role}, and the call spawns ${PREFIX}${role}.`,
      `Spawn the agent type ${PREFIX}${record.role}.`,
    )
  }
  if (isWaiting) {
    throw new Refusal(
      `The staffing of the lane of ${ref} waits for the owner's words.`,
      "Show the owner the proposal, then call staffing_apply with the owner's words.",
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
  return record.agent === undefined ? { ref, model: record.model } : { ref }
}

async function recordOf(
  ports: Ports,
  project: Project,
  ref: string,
): Promise<{ record: Dispatch | undefined; isWaiting: boolean }> {
  const { scope } = parseRef(ref)
  const number = laneOfScope(scope)
  if (number === undefined) return { record: (await prepOf(ports, project, scope)).dispatches?.[ref], isWaiting: false }
  const state = await readState(ports, await laneOf(ports, project, number))
  return { record: state.dispatches?.[ref], isWaiting: state.staffing?.state === 'waiting' }
}

/**
 * Marks the dispatch of `ref` as started with the agent and the model that the engine answered, and points the store
 * key of the agent at it, so that a resumed agent's key names its newest dispatch.
 */
export async function recordSpawn(
  ports: Ports,
  call: Call,
  ref: string,
  agentId: string | undefined,
  model: string,
): Promise<void> {
  const project = await findProject(ports, call.cwd)
  const { scope } = parseRef(ref)
  const number = laneOfScope(scope)
  const lane = number === undefined ? undefined : await laneOf(ports, project, number)

  const agent = await writeAndCommit(ports, project.gitDir, project.product, async ports => {
    const started = (record: Dispatch | undefined): Dispatch => {
      if (record === undefined) throw new Error(`No dispatch has the reference ${ref}.`)
      return { ...record, state: 'started', model, ...(agentId === undefined ? {} : { agent: agentId }) }
    }
    const subject = `Start dispatch ${ref}`
    if (lane !== undefined) {
      const state = await readState(ports, lane)
      const record = started(state.dispatches?.[ref])
      await writeState(ports, lane, { ...state, dispatches: { ...state.dispatches, [ref]: record } })
      return { paths: [pathOf(lane)], subject, answer: record.agent }
    }
    const file = await prepOf(ports, project, scope)
    const record = started(file.dispatches?.[ref])
    await writeYaml(ports, `${project.product}/${prepFolder(scope)}/prep.yaml`, {
      ...file,
      dispatches: { ...file.dispatches, [ref]: record },
    })
    return { paths: [prepFolder(scope)], subject, answer: record.agent }
  })

  // After the commit, so that the key names no dispatch whose start the records lack.
  if (agent !== undefined) await ports.store.set(`${RUN}${agent}`, { product: project.product, ref })
}
