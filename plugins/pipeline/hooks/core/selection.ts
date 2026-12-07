import { checkLedger, withRecords } from './commit'
import { RUN } from './dispatch'
import { claimsBack, journalClaimsBack, type LaneRef, laneOf, readState, writeState } from './lanes'
import { isHolder } from './lease'
import { type Locked, LockTooLate, withLock } from './lock'
import type { Call, Input, Ports } from './ports'
import { prepOf } from './preps'
import {
  boundOf,
  branchWithProfile,
  codePathOf,
  INIT,
  leasesIn,
  mergeProcessEntry,
  missingCodePaths,
  processKeyOf,
  PROFILE_PATH,
  type Project,
  productRepository,
  projectAt,
  projectOf,
  type Records,
  recordsAt,
  type Scope,
  sessionKeyOf,
} from './project'
import { laneFolderOf, numberText } from './records'
import { reasonOf, Refusal } from './refusal'
import { isMapping } from './schema'
import type { Dispatch, Ledger, State } from './types'
import { print } from './yaml'

/** The product path that the store key `key` holds, as the run of an agent and the key of a process hold one. */
async function productIn(ports: Ports, key: string): Promise<string | undefined> {
  const entry = await ports.store.get(key)
  return isMapping(entry) && typeof entry['product'] === 'string' ? entry['product'] : undefined
}

/**
 * The records of the product of a call, or undefined where the session has no product. A role agent takes the product
 * of its run, since the selection and the folder of the session are the main loop's. The main loop, and a subagent with
 * no run, take the product that the process selected, and else the product whose checkout holds the folder of the
 * session. The selection wins over the folder, so a session that changes its folder keeps its product.
 */
async function ledgerOrNone(ports: Ports, call: Call): Promise<Records | undefined> {
  const ofRun = call.agentId === undefined ? undefined : await productIn(ports, `${RUN}${call.agentId}`)
  if (ofRun !== undefined) {
    return recordsOrRefusal(
      ports,
      ofRun,
      `The product ${ofRun} of the run of the agent ${call.agentId} holds no profile now.`,
      'Give your report to the controller in your answer.',
    )
  }
  const selected = await productIn(ports, processKeyOf(ports))
  if (selected === undefined) return recordsAt(ports, call.cwd)
  return recordsOrRefusal(
    ports,
    selected,
    `The selected product ${selected} holds no profile now.`,
    'Call project_use with the path of the product repository where it lies now.',
  )
}

async function recordsOrRefusal(ports: Ports, path: string, reason: string, nextStep: string): Promise<Records> {
  const found = await recordsAt(ports, path)
  if (found !== undefined) return found
  throw new Refusal(reason, nextStep)
}

/** The records of the product of a call, or a refusal that names project_use where the session has no product. */
async function recordsOfCall(ports: Ports, call: Call): Promise<Records> {
  const found = await ledgerOrNone(ports, call)
  if (found !== undefined) return found
  throw new Refusal(
    `The session has no product: no product is selected, and its folder ${call.cwd} is in no checkout of a product ` +
      'repository.',
    'Call project_use with the absolute path of the product repository, or set the project up with the skill ' +
      'pipeline:init.',
  )
}

/** The ledger of the product of a call, or a refusal that names project_use where the session has no product. */
export async function ledgerOfCall(ports: Ports, call: Call): Promise<Ledger> {
  return (await recordsOfCall(ports, call)).ledger
}

export async function projectOfCall(ports: Ports, call: Call): Promise<Project> {
  return projectOf(await recordsOfCall(ports, call))
}

/**
 * The project of a call, or undefined where the session has no product, for a call that also works outside a product.
 * A selection that no longer reads is refused with the step of project_use.
 */
export async function projectOrNone(ports: Ports, call: Call): Promise<Project | undefined> {
  const found = await ledgerOrNone(ports, call)
  return found === undefined ? undefined : projectOf(found)
}

/**
 * `projectOrNone` for a hook with no one to refuse. A product whose records do not read is a fault, so that the
 * failure of a hook reaches the debug log.
 */
export async function projectFor(ports: Ports, call: Call): Promise<Project | undefined> {
  try {
    return await projectOrNone(ports, call)
  } catch (error) {
    if (error instanceof Refusal) throw new Error(`The product of the session does not read: ${error.reason}`)
    throw error
  }
}

/**
 * Selects the product repository of `input` for the process of the call, so that each session of the process takes it,
 * also after a /clear. A switch to another product drops the binding of the session, and the switch is refused while
 * the lane or the prep of that binding holds a run that has not ended. The call releases the leases that the process
 * holds in another product, and is refused while one of those lanes holds a run that has not ended, or while the
 * process notes a lane in a product whose path exists and whose records do not read. The answer names the released
 * lanes under `released`. The binding and the selection change behind the releases, so a refused call leaves both as
 * it found them.
 */
export async function useProduct(ports: Ports, call: Call, input: Input): Promise<string> {
  const { product: path } = await productRepository(ports, input, 'project_use')
  const found = await recordsAt(ports, path)
  if (found === undefined) throw await noProfile(ports, path)
  const { ledger } = found
  const project = projectOf(found)

  const before = await productBefore(ports, call)
  const isSame = before.project?.gitDir === ledger.gitDir
  const old = isSame ? undefined : before.project
  const notes = await sortNotes(ports, project)
  // The product before the switch takes its check in the span of its release, so it waits for its lock once, and a
  // product before with no noted lane takes its check ahead of the releases, so a refusal there frees no lane.
  const isOldNoted = notes.others.some(other => other.project.gitDir === old?.gitDir)
  const spans = old === undefined || isOldNoted ? notes.others : [{ project: old, lanes: [] }, ...notes.others]
  const released: Array<{ product: string; lanes: number[] }> = []
  for (const span of spans) {
    const bound = span.project.gitDir === old?.gitDir ? await boundOf(ports, call, span.project) : undefined
    const lanes = await releaseHeld(ports, span.project, bound, span.lanes)
    if (lanes.length > 0) released.push({ product: span.project.product, lanes })
  }
  if (!isSame) await ports.store.delete(sessionKeyOf(call))
  // The checkout of the records, since the input can name a linked worktree that the owner removes later.
  const leases = notes.kept.map(lane => ({ product: ledger.product, lane }))
  await mergeProcessEntry(ports, () => ({ product: ledger.product, leases }))

  return print({
    project: project.profile.project,
    product: ledger.product,
    branch: ledger.branch,
    code: project.profile.code.map(code => ({ name: code.name, path: codePathOf(project, code), branch: code.branch })),
    missing: await missingCodePaths(ports, project),
    unchecked: before.unchecked ?? notes.dropped,
    ...(released.length === 0 ? {} : { released }),
  })
}

/**
 * The lease notes of the process against the selected `project`: the lanes that stay noted under its checkout, the
 * lanes of each other product, which the switch releases, and the first path whose notes dropped. grantLease refuses a
 * lease in a second product, so the notes name one path besides the selected checkout at most.
 */
async function sortNotes(
  ports: Ports,
  project: Project,
): Promise<{ kept: number[]; others: Array<{ project: Project; lanes: number[] }>; dropped?: string }> {
  const kept = new Set<number>()
  const others: Array<{ project: Project; lanes: number[] }> = []
  let dropped: string | undefined
  for (const [path, lanes] of lanesByProduct(await ports.store.get(processKeyOf(ports)))) {
    if (path === project.product) {
      for (const lane of lanes) kept.add(lane)
      continue
    }
    // The owner moved the product repository. Notes kept under the old path would make grantLease refuse each lease,
    // and dropped notes would leave a held lane out of the row and out of the release at the end of the session.
    if (!(await ports.files.exists(path))) {
      const held = await heldIn(ports, project, lanes)
      for (const lane of held) kept.add(lane)
      if (held.length < lanes.length) dropped ??= path
      continue
    }
    // A refusal of these records passes, and the notes stay, since a switch that dropped the notes of a product that it
    // cannot check would let the process take a lane of a second product while its lease and a run stay in the first.
    const records = await recordsAt(ports, path)
    if (records === undefined) throw await noProfile(ports, path)
    // The product branch moved to another checkout of the selected repository, as a linked worktree, so the lanes are
    // the ones of the selected product and stay held.
    if (records.ledger.gitDir === project.gitDir) {
      for (const lane of lanes) kept.add(lane)
      continue
    }
    others.push({ project: projectOf(records), lanes })
  }
  return { kept: [...kept], others, ...(dropped === undefined ? {} : { dropped }) }
}

/** The noted lanes of the value of the key of a process, by the path of their product. */
function lanesByProduct(entry: unknown): Map<string, number[]> {
  const byProduct = new Map<string, number[]>()
  for (const { product, lane } of leasesIn(entry)) byProduct.set(product, [...(byProduct.get(product) ?? []), lane])
  return byProduct
}

/** The lanes of `numbers` that `project` holds with no close and with the lease of the process. */
async function heldIn(ports: Ports, project: Project, numbers: readonly number[]): Promise<number[]> {
  return withLock(ports, project.gitDir, async locked => {
    const held: number[] = []
    for (const number of numbers) {
      if ((await laneFolderOf(locked, project.product, number)) === undefined) continue
      const state = await readState(locked, await laneOf(locked, project, number))
      if (state.closed === undefined && isHolder(locked, state)) held.push(number)
    }
    return held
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
  const selected = await productIn(ports, processKeyOf(ports))
  if (selected !== undefined) return (await readLeniently(ports, selected)) ?? { unchecked: selected }
  const ofFolder = await readLeniently(ports, call.cwd)
  if (ofFolder !== undefined) return ofFolder
  // A session resumed in a new process keeps its id and so its binding, while the key of the new process holds no
  // selection.
  const bound = await productIn(ports, sessionKeyOf(call))
  if (bound === undefined) return {}
  return (await readLeniently(ports, bound)) ?? { unchecked: bound }
}

/** The project of `path`, undefined outside a checkout of a product, or `unchecked` where its records do not read. */
export async function readLeniently(ports: Ports, path: string): Promise<Before | undefined> {
  try {
    const found = await recordsAt(ports, path)
    return found === undefined ? undefined : { project: projectOf(found) }
  } catch (error) {
    if (error instanceof Refusal) return { unchecked: path }
    throw error
  }
}

/**
 * Refuses while the lane or the prep `bound`, to which the session is bound in `project`, or a lane of `numbers` whose
 * lease the process holds there, holds a run that has not ended, since the spawn and the report of that run would then
 * look for it in the product that the session selects. Then removes the lease of the process from each such lane of
 * `numbers`, in the same span of the lock, and answers their numbers in ascending order. A lane that closed passes: it
 * refuses each spawn and each report, so no run of it looks for its product after the switch, and no call can end a run
 * that its close left. A lane that the product no longer holds passes as well, since it holds no run: the lease of a
 * lane_open whose commit failed is noted before the commit, and the owner can remove the folder of a lane by hand.
 */
async function releaseHeld(
  ports: Ports,
  project: Project,
  bound: Scope | undefined,
  numbers: readonly number[],
): Promise<number[]> {
  if (bound === undefined && numbers.length === 0) return []
  const boundLane = bound !== undefined && 'lane' in bound ? bound.lane : undefined
  return withLock(ports, project.gitDir, async locked => {
    if (bound !== undefined && 'prep' in bound) {
      const run = openRunOf((await prepOf(locked, project, bound.prep)).dispatches)
      const place = `prep ${bound.prep} of the product ${project.product} to which the session is bound`
      if (run !== undefined) throw runRefusal(place, run)
    }
    // Each lane passes its check before the first write, so a refused switch leaves each lease where it was.
    const held: Array<{ lane: LaneRef; state: State }> = []
    const ascending = [...numbers].sort((a, b) => a - b)
    for (const number of new Set(boundLane === undefined ? ascending : [boundLane, ...ascending])) {
      if ((await laneFolderOf(locked, project.product, number)) === undefined) continue
      const lane = await laneOf(locked, project, number)
      const state = await readState(locked, lane)
      const isBound = number === boundLane
      const isHeld = numbers.includes(number) && isHolder(locked, state)
      if (state.closed !== undefined || !(isBound || isHeld)) continue
      const run = openRunOf(state.dispatches)
      const tie = isBound ? 'to which the session is bound' : 'whose lease the process holds'
      if (run !== undefined) {
        throw runRefusal(`lane ${numberText(number)} of the product ${project.product} ${tie}`, run)
      }
      if (isHeld) held.push({ lane, state })
    }
    // The ledger is checked ahead of a write alone, so a note with no held lane drops while its checkout is in a merge.
    if (held.length === 0) return []
    await checkLedger(locked, project)
    for (const { lane, state } of held) {
      const freed: State = { ...state }
      delete freed.lease
      await writeState(locked, lane, freed)
    }
    return held.map(({ lane }) => lane.number).sort((a, b) => a - b)
  })
}

function runRefusal(place: string, run: { ref: string; state: string }): Refusal {
  return new Refusal(
    `The ${place} holds the run ${run.ref}, which is ${run.state}.`,
    "Let the run end, or end it with its lane's own calls, then call project_use again.",
  )
}

/** The first run of `dispatches` that has not ended. */
function openRunOf(dispatches: Record<string, Dispatch> | undefined): { ref: string; state: string } | undefined {
  const open = Object.entries(dispatches ?? {}).find(([, run]) => run.state !== 'ended')
  return open === undefined ? undefined : { ref: open[0], state: open[1].state }
}

// An estimate of the cost of one span of the release, with the lanes of one product, and room to spare: the lock, the
// check of the ledger and the reads and writes of the lanes take about a dozen calls on the engine. A session end that
// logs next.budget.remainingMs at the start and at the end of its handler measures the real cost.
const RELEASE_SPAN_MS = 500

/**
 * Removes the lease of each lane that the key of the process of `ports` notes, while the lane has no close and its
 * lease names the process. In the same write it releases each claim of the lane that reads as starting by the rule of
 * `releasedClaim`, as a take does, since a take of the freed lane finds no holder and would leave the claim, except
 * where the process goes on (`releaseLane`). The lanes of one product take one span of the lock. The engine aborts the
 * calls of the handler at its bound, and a span that it cuts leaves the lock folder to the takeover after STALE_MS, so
 * no span starts with less than RELEASE_SPAN_MS left before `deadline`, a time on `ports.clock`. A fault of one product
 * or lane goes to the next, since a lease that the release did not reach stays for take. The faults come together at
 * the end, so the failure of the hook names them. A process that ends loses its key. One that goes on with another
 * session, as after a resume, keeps the key, since the calls of that session find their product through the selection
 * that the key holds, and the key keeps the note of each lane whose lease stays, so the release at the exit of the
 * process visits that lane again.
 */
export async function releaseLeases(ports: Ports, isProcessGoingOn: boolean, deadline: number): Promise<void> {
  const key = processKeyOf(ports)
  const entry = await ports.store.get(key)
  const faults: string[] = []
  const kept: Array<{ product: string; lane: number }> = []
  let isLate = false
  for (const [product, numbers] of lanesByProduct(entry)) {
    const listed = numbers.map(numberText).join(', ')
    const stay =
      numbers.length === 1
        ? `The lease of lane ${listed} of ${product} stays`
        : `The leases of lanes ${listed} of ${product} stay`
    let staying: readonly number[] = numbers
    try {
      const left = isLate ? undefined : await releaseIn(ports, product, numbers, deadline, isProcessGoingOn, faults)
      if (left === undefined) {
        isLate = true
        faults.push(`${stay}: the end of the session had no time left for the release.`)
      } else {
        staying = left
      }
    } catch (error) {
      faults.push(`${stay}: ${reasonOf(error)}`)
    }
    kept.push(...staying.map(lane => ({ product, lane })))
  }
  if (isProcessGoingOn && isMapping(entry)) {
    const next = { ...entry }
    if (kept.length === 0) delete next['leases']
    else next['leases'] = kept
    await ports.store.set(key, next)
  } else {
    await ports.store.delete(key)
  }
  if (faults.length > 0) throw new Error(faults.join(' '))
}

/**
 * Releases the lanes `numbers` of `product` in one span of the lock and answers the lanes whose lease stays, or
 * undefined with no span where less than RELEASE_SPAN_MS is left before `deadline`, at the start or after a wait for
 * the lock. The fault of one lane goes to `faults`, and the next lane still releases.
 */
async function releaseIn(
  ports: Ports,
  product: string,
  numbers: readonly number[],
  deadline: number,
  isProcessGoingOn: boolean,
  faults: string[],
): Promise<number[] | undefined> {
  const limit = deadline - RELEASE_SPAN_MS
  if ((await ports.clock.now()) > limit) return undefined
  const project = await projectAt(ports, product)
  try {
    return await withRecords(
      ports,
      project,
      async locked => {
        const staying: number[] = []
        for (const number of numbers) {
          try {
            if (!(await releaseLane(locked, project, number, isProcessGoingOn, faults))) staying.push(number)
          } catch (error) {
            faults.push(`The lease of lane ${numberText(number)} of ${product} stays: ${reasonOf(error)}`)
            staying.push(number)
          }
        }
        return staying
      },
      limit,
    )
  } catch (error) {
    if (error instanceof LockTooLate) return undefined
    throw error
  }
}

/**
 * The release of one lane, with the journal line of a take for the claims that it releases. True where the lane holds
 * no lease of the process now: the state write freed it, or the lane has closed, has another holder or none, or is
 * missing from the product. A journal line that fails after the state write goes to `faults`.
 *
 * A process that goes on keeps a lane that holds a starting claim, as `takeLease` does for a take of its own process:
 * its spawn hook can be between the claim and the record of the start, which would find no claim and leave the agent
 * with no run. The release at the exit of the process sets the claim back.
 */
async function releaseLane(
  locked: Locked,
  project: Project,
  number: number,
  isProcessGoingOn: boolean,
  faults: string[],
): Promise<boolean> {
  // A lane_open whose commit failed notes the lease before the commit, and the owner can remove the folder of a lane by
  // hand, so a noted lane can be missing from the product and holds no lease then.
  if ((await laneFolderOf(locked, project.product, number)) === undefined) return true
  const lane = await laneOf(locked, project, number)
  const state = await readState(locked, lane)
  const { lease } = state
  if (state.closed !== undefined || lease === undefined || !isHolder(locked, state)) return true
  if (isProcessGoingOn && Object.values(state.dispatches ?? {}).some(run => run.state === 'starting')) return false
  const back = claimsBack(state)
  const freed: State = { ...back.state }
  delete freed.lease
  await writeState(locked, lane, freed)
  await journalClaimsBack(locked, lane, lease.session, back.released, back.ended).catch((error: unknown) => {
    faults.push(
      `The lease of lane ${numberText(number)} of ${project.product} was released, and the journal line of the ` +
        `claims that the release set back failed: ${reasonOf(error)}`,
    )
  })
  return true
}
