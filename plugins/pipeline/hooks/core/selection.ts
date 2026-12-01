import { RUN } from './dispatch'
import { laneOf, readState } from './lanes'
import { withLock } from './lock'
import type { Call, Input, Ports } from './ports'
import { prepOf } from './preps'
import {
  boundOf,
  branchWithProfile,
  checkedProject,
  codePathOf,
  INIT,
  ledgerOf,
  missingCodePaths,
  PROCESS_KEY,
  PROFILE_PATH,
  type Project,
  productRepository,
  SESSION,
} from './project'
import { numberText, stamp } from './records'
import { Refusal } from './refusal'
import { isMapping } from './schema'
import type { Ledger } from './types'
import { print } from './yaml'

/** The product path that the store key `key` holds, as the run of an agent and the key of a process hold one. */
async function productIn(ports: Ports, key: string): Promise<string | undefined> {
  const entry = await ports.store.get(key)
  return isMapping(entry) && typeof entry['product'] === 'string' ? entry['product'] : undefined
}

/**
 * The ledger of the product of a call, or undefined where the session has no product. A role agent takes the product of
 * its run, since the selection and the folder of the session are the main loop's. The main loop, and a subagent with no
 * run, take the product that the process selected, and else the product whose checkout holds the folder of the session.
 * The selection wins over the folder, so a session that changes its folder keeps its product.
 */
async function ledgerOrNone(ports: Ports, call: Call): Promise<Ledger | undefined> {
  const ofRun = call.agentId === undefined ? undefined : await productIn(ports, `${RUN}${call.agentId}`)
  if (ofRun !== undefined) {
    const ledger = await ledgerOf(ports, ofRun)
    if (ledger !== undefined) return ledger
    throw new Refusal(
      `The product ${ofRun} of the run of the agent ${call.agentId} holds no profile now.`,
      'Give your report to the controller in your answer.',
    )
  }
  const selected = await productIn(ports, `${PROCESS_KEY}${ports.process}`)
  if (selected === undefined) return ledgerOf(ports, call.cwd)
  const ledger = await ledgerOf(ports, selected)
  if (ledger !== undefined) return ledger
  throw new Refusal(
    `The selected product ${selected} holds no profile now.`,
    'Call project_use with the path of the product repository where it lies now.',
  )
}

/** The ledger of the product of a call, or a refusal that names project_use where the session has no product. */
export async function ledgerOfCall(ports: Ports, call: Call): Promise<Ledger> {
  const ledger = await ledgerOrNone(ports, call)
  if (ledger !== undefined) return ledger
  throw new Refusal(
    `The session has no product: no product is selected, and its folder ${call.cwd} is in no checkout of a product ` +
      'repository.',
    'Call project_use with the absolute path of the product repository, or set the project up with the skill ' +
      'pipeline:init.',
  )
}

export async function projectOfCall(ports: Ports, call: Call): Promise<Project> {
  return checkedProject(ports, await ledgerOfCall(ports, call))
}

/**
 * The project of a call, or undefined where the session has no product, for a hook with no one to refuse and a call
 * that also works outside a product. A product whose records do not read is a fault, so that the failure of a hook
 * reaches the debug log.
 */
export async function projectFor(ports: Ports, call: Call): Promise<Project | undefined> {
  try {
    const ledger = await ledgerOrNone(ports, call)
    return ledger === undefined ? undefined : await checkedProject(ports, ledger)
  } catch (error) {
    if (error instanceof Refusal) throw new Error(`The product of the session does not read: ${error.reason}`)
    throw error
  }
}

/**
 * Selects the product repository of `input` for the process of the call, so that each session of the process takes it,
 * also after a /clear. A switch to another product drops the binding of the session, and the switch is refused while
 * the lane or the prep of that binding holds a run that has not ended.
 */
export async function useProduct(ports: Ports, call: Call, input: Input): Promise<string> {
  const { product: path } = await productRepository(ports, input, 'project_use')
  const ledger = await ledgerOf(ports, path)
  if (ledger === undefined) throw await noProfile(ports, path)
  const project = await checkedProject(ports, ledger)

  const before = await productBefore(ports, call)
  const isSame = before.project?.gitDir === ledger.gitDir
  if (!isSame) {
    if (before.project !== undefined) await checkRuns(ports, call, before.project)
    await ports.store.delete(`${SESSION}${call.sessionId}`)
  }
  const key = `${PROCESS_KEY}${ports.process}`
  const entry = await ports.store.get(key)
  await ports.store.set(key, { ...(isMapping(entry) ? entry : {}), product: path, at: stamp(await ports.clock.now()) })

  return print({
    project: project.profile.project,
    product: ledger.product,
    branch: ledger.branch,
    code: project.profile.code.map(code => ({ name: code.name, path: codePathOf(project, code), branch: code.branch })),
    missing: await missingCodePaths(ports, project),
    unchecked: before.unchecked,
  })
}

async function noProfile(ports: Ports, path: string): Promise<Refusal> {
  const branch = await branchWithProfile(ports, path)
  if (branch === undefined) return new Refusal(`The product repository ${path} holds no profile.`, INIT)
  return new Refusal(
    `The product repository ${path} holds no profile. Its branch ${branch} holds ${PROFILE_PATH}, and no checkout is ` +
      'on that branch.',
    `Check out ${branch} in a checkout of the repository, which then holds the records, then call project_use again.`,
  )
}

type Before = { project?: Project; unchecked?: string }

/**
 * The product of the session before a switch: the selection of its process, else the product of its folder, else the
 * product of its binding. A product whose ledger or profile does not read now, as after a move of the product
 * repository, comes back as `unchecked`, since a refusal on its records would leave the session no way to select the
 * new path.
 */
async function productBefore(ports: Ports, call: Call): Promise<Before> {
  const selected = await productIn(ports, `${PROCESS_KEY}${ports.process}`)
  if (selected !== undefined) return (await readLeniently(ports, selected)) ?? { unchecked: selected }
  const ofFolder = await readLeniently(ports, call.cwd)
  if (ofFolder !== undefined) return ofFolder
  // A session resumed in a new process keeps its id and so its binding, while the key of the new process holds no
  // selection.
  const bound = await productIn(ports, `${SESSION}${call.sessionId}`)
  if (bound === undefined) return {}
  return (await readLeniently(ports, bound)) ?? { unchecked: bound }
}

/** The project of `path`, undefined outside a checkout of a product, or `unchecked` where its records do not read. */
async function readLeniently(ports: Ports, path: string): Promise<Before | undefined> {
  try {
    const ledger = await ledgerOf(ports, path)
    return ledger === undefined ? undefined : { project: await checkedProject(ports, ledger) }
  } catch (error) {
    if (error instanceof Refusal) return { unchecked: path }
    throw error
  }
}

/**
 * Refuses while the lane or the prep that the session is bound to in `old` holds a run that has not ended, since the
 * spawn and the report of that run would then look for it in the product that the session selects. A lane that closed
 * passes: it refuses each spawn and each report, so no run of it looks for its product after the switch, and no call
 * can end a run that its close left.
 */
async function checkRuns(ports: Ports, call: Call, old: Project): Promise<void> {
  const bound = await boundOf(ports, call, old)
  if (bound === undefined) return
  const label = 'lane' in bound ? `lane ${numberText(bound.lane)}` : `prep ${bound.prep}`
  const dispatches = await withLock(ports, old.gitDir, async locked => {
    if (!('lane' in bound)) return (await prepOf(locked, old, bound.prep)).dispatches
    const state = await readState(locked, await laneOf(locked, old, bound.lane))
    return state.closed === undefined ? state.dispatches : undefined
  })
  const open = Object.entries(dispatches ?? {}).find(([, run]) => run.state !== 'ended')
  if (open === undefined) return
  const [ref, run] = open
  throw new Refusal(
    `The ${label} of the product ${old.product} to which the session is bound holds the run ${ref}, which is ` +
      `${run.state}.`,
    "Let the run end, or end it with its lane's own calls, then call project_use again.",
  )
}
