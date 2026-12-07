import type { LaneRef } from './lanes'
import type { Locked } from './lock'
import type { Call, Ports } from './ports'
import { leasesIn, mergeProcessEntry, processKeyOf } from './project'
import { numberText, stamp } from './records'
import { Refusal } from './refusal'
import type { State } from './types'

export type Lease = NonNullable<State['lease']>

/**
 * The state of `lane` with the lease of the session and the process of `call` at the time now, for a call of the main
 * loop on a lane with no close. A lane with no holder is taken and a lease of the same process refreshed, so a /clear,
 * which keeps the process, keeps the lane. A lease of another process is refused. A call of a role agent, a closed lane
 * and a call whose lease equals the one on record, as a second call of the session in the same minute does, get `state`
 * itself, which tells the caller that nothing changed.
 */
export async function leased(locked: Locked, product: string, call: Call, lane: LaneRef, state: State): Promise<State> {
  if (call.agentId !== undefined || state.closed !== undefined) return state
  checkHolder(locked, lane, state)
  const granted = await grantLease(locked, product, call, lane, state)
  const { lease } = granted
  const isOnRecord =
    lease !== undefined &&
    state.lease?.session === lease.session &&
    state.lease.token === lease.token &&
    state.lease.at === lease.at
  return isOnRecord ? state : granted
}

/**
 * `state` with the lease of the process of `locked`, which the key of the process notes. The check of a second product
 * reads the notes alone, so a stale note, as after a move of the product repository, refuses until the project_use that
 * the refusal names sorts the notes.
 */
export async function grantLease(
  locked: Locked,
  product: string,
  call: Call,
  lane: LaneRef,
  state: State,
): Promise<State> {
  const lease = await leaseOf(locked, call)
  await noteLease(locked, product, lane.number)
  return { ...state, lease }
}

/** Whether the lease of `state` names the process of `locked`. */
export function isHolder(locked: Locked, state: State): state is State & { lease: Lease } {
  return state.lease?.token === locked.process
}

export function isHeldElsewhere(locked: Locked, state: State): state is State & { lease: Lease } {
  return state.lease !== undefined && !isHolder(locked, state)
}

/** Refuses `state` of `lane` while its lease names another process than the one of `locked`. */
export function checkHolder(locked: Locked, lane: LaneRef, state: State): void {
  if (!isHeldElsewhere(locked, state)) return
  const { lease } = state
  throw new Refusal(
    `The lane ${numberText(lane.number)} is held by the session ${lease.session} of another process, whose last turn ` +
      `or call on it was at ${lease.at}.`,
    `Leave the lane to that session. When it ended without a release, as after a crash, call status with lane ` +
      `${lane.number} and take true on the owner's word, which moves the lease to this session and marks the move ` +
      "for the owner's eye.",
  )
}

/** The lease of the session and the process of `call`, at the time now. */
async function leaseOf(locked: Locked, call: Call): Promise<Lease> {
  return { session: call.sessionId, token: locked.process, at: stamp(await locked.clock.now()) }
}

/**
 * Drops the note of `lane` of `product` from the key of the process of `ports`, for a lane whose close cleared its
 * lease, so the end of the session spends no time on it.
 */
export async function dropLeaseNote(ports: Ports, product: string, lane: number): Promise<void> {
  const isOfLane = (note: { product: string; lane: number }): boolean => note.product === product && note.lane === lane
  if (!leasesIn(await ports.store.get(processKeyOf(ports))).some(isOfLane)) return
  await mergeProcessEntry(ports, entry => ({ leases: leasesIn(entry).filter(note => !isOfLane(note)) }))
}

/**
 * Notes `lane` of `product` among the leases of the key of the process of `locked` and sets the time of the key to now,
 * keeping the selection and each other lease, so the end of the session finds the lane to release and the prune of
 * `bind` keeps the key of a process that works. A note of another product refuses the lease before the write.
 */
async function noteLease(locked: Locked, product: string, lane: number): Promise<void> {
  await mergeProcessEntry(locked, entry => {
    const leases = leasesIn(entry)
    const other = leases.find(note => note.product !== product)?.product
    if (other !== undefined) {
      const numbers = leases.filter(note => note.product === other).map(note => numberText(note.lane))
      const lanes = numbers.length === 1 ? `lane ${numbers[0]}` : `lanes ${numbers.join(', ')}`
      throw new Refusal(
        `The process holds ${lanes} of the product ${other}, and a process holds the lanes of one product.`,
        `Call project_use with the product ${product}, which releases the lanes noted for ${other} or drops their ` +
          'notes where that path no longer exists or is in no git repository, then call again.',
      )
    }
    const isNoted = leases.some(note => note.product === product && note.lane === lane)
    return { leases: isNoted ? leases : [...leases, { product, lane }] }
  })
}
