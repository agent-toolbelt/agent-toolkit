import type { LaneRef } from './lanes'
import type { Locked } from './lock'
import type { Call } from './ports'
import { leasesIn, PROCESS_KEY, type ProcessEntry } from './project'
import { numberText, stamp } from './records'
import { Refusal } from './refusal'
import { isMapping } from './schema'
import type { State } from './types'

type Lease = NonNullable<State['lease']>

/**
 * The state of `lane` with the lease of the session and the process of `call` at the time now, for a call of the main
 * loop on a lane with no close. A lane with no holder is taken and a lease of the same process refreshed, so a /clear,
 * which keeps the process, keeps the lane. A lease of another process is refused. A call of a role agent and a closed
 * lane get `state` itself, which tells the caller that nothing changed.
 */
export async function leased(locked: Locked, product: string, call: Call, lane: LaneRef, state: State): Promise<State> {
  if (call.agentId !== undefined || state.closed !== undefined) return state
  checkHolder(locked, lane, state)
  const lease = await leaseOf(locked, call)
  await noteLease(locked, product, lane.number)
  return { ...state, lease }
}

/** Whether the lease of `state` names the process of `locked`. */
export function isHolder(locked: Locked, state: State): boolean {
  return state.lease?.token === locked.process
}

/** Refuses `state` of `lane` while its lease names another process than the one of `locked`. */
export function checkHolder(locked: Locked, lane: LaneRef, state: State): void {
  const { lease } = state
  if (lease === undefined || isHolder(locked, state)) return
  throw new Refusal(
    `The lane ${numberText(lane.number)} is held by the session ${lease.session} of another process, whose last call ` +
      `on it was at ${lease.at}.`,
    `Leave the lane to that session. When it ended without a release, as after a crash, call status with lane ` +
      `${lane.number} and take true on the owner's word, which moves the lease to this session and marks the move ` +
      "for the owner's eye.",
  )
}

/** The lease of the session and the process of `call`, at the time now. */
export async function leaseOf(locked: Locked, call: Call): Promise<Lease> {
  return { session: call.sessionId, token: locked.process, at: stamp(await locked.clock.now()) }
}

/**
 * Notes `lane` of `product` among the leases of the key of the process of `locked` and sets the time of the key to now,
 * keeping the selection and each other lease, so the end of the session finds the lane to release and the prune of
 * `bind` keeps the key of a process that works.
 */
export async function noteLease(locked: Locked, product: string, lane: number): Promise<void> {
  const key = `${PROCESS_KEY}${locked.process}`
  const entry = await locked.store.get(key)
  const leases = leasesIn(entry)
  const isNoted = leases.some(note => note.product === product && note.lane === lane)
  const next: ProcessEntry = {
    ...(isMapping(entry) ? entry : {}),
    leases: isNoted ? leases : [...leases, { product, lane }],
    at: stamp(await locked.clock.now()),
  }
  await locked.store.set(key, next)
}
