import type { Ports } from './ports'
import { Refusal } from './refusal'

/** The age past which a lock folder counts as left behind by a call that ended without its release. */
export const STALE_MS = 120_000
/** A call that waits in the queue behind this wait still ends inside the ten seconds of its own hook. */
const WAIT_MS = 6_000
const POLL_MS = 250

/** The lock folder that a call holds, and the id of the call, which names its owner file `owner.<id>` there. */
type Hold = { path: string; id: string }
/** The ports of a call that holds the product lock. Only `withLock` makes one. */
export type Locked = Ports & { readonly lock: Hold }

/** A part of the id of a lock that each load of the module makes, since a reload keeps the token of the process. */
const LOAD = crypto.randomUUID()

// Each call of a process carries the same token, so the count tells two locks of one load apart. A reload starts the
// count again, so LOAD tells the locks of two loads apart.
let taken = 0

/** The fault of a call whose limit for the lock passed before it made the lock, so it ran no work. */
export class LockTooLate extends Error {}

/**
 * Runs `work` under the product lock, the folder `<gitDir>/pipeline.lock`, whose owner file `owner.<id>` names the call
 * that holds it. A second `mkdir` would wait for the first, so `work` calls no function that takes the lock.
 *
 * Past `until`, a time on `ports.clock`, the call makes no further mkdir, of the lock or of a takeover guard, and
 * fails with LockTooLate, for a caller whose calls on the engine stop at a bound.
 *
 * The takeover by age leaves a window: a holder whose process stays suspended for more than STALE_MS between its last
 * check of the owner file and its commit, or its write of a state, still writes once another call took the lock over,
 * since the module has no sign that a holder lives other than the age of its folder.
 */
export async function withLock<T>(
  ports: Ports,
  gitDir: string,
  work: (locked: Locked) => Promise<T>,
  until?: number,
): Promise<T> {
  const lock = `${gitDir}/pipeline.lock`
  const deadline = (await ports.clock.now()) + WAIT_MS
  const checkLimit = (now: number): void => {
    if (until !== undefined && now > until) throw new LockTooLate(`The limit for the lock ${lock} passed.`)
  }

  // Without -p, mkdir fails on a folder that exists, so of two calls that race for the lock only one makes it.
  for (;;) {
    if (until !== undefined) checkLimit(await ports.clock.now())
    const made = await ports.host.run(['mkdir', lock])
    if (made.exitCode === 0) break
    const modified = await modifiedOf(ports, lock)
    const now = await ports.clock.now()
    checkLimit(now)
    if (isStale(modified, now) && (await takeOver(ports, lock))) continue
    if (now >= deadline) {
      if (modified === undefined) {
        throw new Refusal(
          `The lock ${lock} could not be made for ${WAIT_MS / 1000} seconds (${made.stderr.trim()}).`,
          `Check that the git directory ${gitDir} exists and can be written, then call the tool again.`,
        )
      }
      throw new Refusal(`The lock ${lock} stayed taken for ${WAIT_MS / 1000} seconds.`, 'Call the tool again.')
    }
    // A mkdir that fails with no folder present, as in a missing git directory, would otherwise retry with no pause
    // until the deadline.
    await ports.clock.sleep(POLL_MS)
  }

  const locked: Locked = { ...ports, lock: { path: lock, id: `${ports.process}.${LOAD}.${++taken}` } }
  try {
    await ports.files.write(ownerFileOf(locked.lock), locked.lock.id)
  } catch (error) {
    await removeLock(ports, locked.lock)
    throw error
  }

  let held: boolean | undefined
  try {
    const answer = await work(locked)
    held = await isHeld(locked)
    if (!held) throw new Error(lostText(lock))
    return answer
  } finally {
    // A release that fails leaves the folder to the takeover after STALE_MS, so the answer of work stands. A lock that
    // went to another call is that call's to release.
    if (held ?? (await isHeld(locked))) await removeLock(ports, locked.lock)
  }
}

/** Whether the owner file of `locked` is still in the lock folder, false where it is gone or cannot be checked. */
export async function isHeld(locked: Locked): Promise<boolean> {
  return locked.files.exists(ownerFileOf(locked.lock)).catch(() => false)
}

function ownerFileOf(hold: Hold): string {
  return `${hold.path}/owner.${hold.id}`
}

/** The text of the fault of a call whose lock another call took over while the call held it. */
export function lostText(lock: string): string {
  return (
    `The lock ${lock} went to another call while this call held it, ` +
    'so the records may hold the writes of both calls.'
  )
}

/**
 * Removes a stale lock under the guard folder `<lock>.takeover`. Without it, two calls that both read the lock as stale
 * would both remove it, the second the lock that the first had made again, and both would hold it. True when this call
 * removed the lock.
 */
async function takeOver(ports: Ports, lock: string): Promise<boolean> {
  const guard = `${lock}.takeover`
  if ((await ports.host.run(['mkdir', guard])).exitCode !== 0) {
    // Only the owner removes a stale guard: a waiter that removed it by its path could remove the guard that another
    // waiter had made in its place, and both would take over the lock.
    if (isStale(await modifiedOf(ports, guard), await ports.clock.now())) {
      throw new Refusal(
        `The takeover guard ${guard} is older than ${STALE_MS / 1000} seconds, so a session ended inside a ` +
          `takeover of the lock ${lock}.`,
        `Ask the owner to remove the folder ${guard}, then call the tool again.`,
      )
    }
    return false
  }
  try {
    // A call that ended inside its work left its owner file, and rmdir fails on a folder that holds a file. The lock
    // may have been released and made again since the first read of its age, also between this check and the
    // removal, so only owner files as old as a stale lock go, and the owner file of the new holder makes rmdir fail.
    const stale = await staleOwnerFiles(ports, lock)
    if (!isStale(await modifiedOf(ports, lock), await ports.clock.now())) return false
    for (const file of stale) await ports.host.run(['rm', '-f', file])
    return (await ports.host.run(['rmdir', lock])).exitCode === 0
  } finally {
    await ports.host.run(['rmdir', guard])
  }
}

/** The files in the lock folder older than STALE_MS. Each file there is the owner file of a call. */
async function staleOwnerFiles(ports: Ports, lock: string): Promise<string[]> {
  const now = await ports.clock.now()
  const stale: string[] = []
  for (const name of await ports.files.list(lock)) {
    if (isStale(await modifiedOf(ports, `${lock}/${name}`), now)) stale.push(`${lock}/${name}`)
  }
  return stale
}

/**
 * Removes the owner file of `hold` and then the lock folder. A call that took the lock over in the meantime made the
 * folder again with its own owner file, which this call leaves, so rmdir fails and that lock stays.
 */
async function removeLock(ports: Ports, hold: Hold): Promise<void> {
  await ports.host.run(['rm', '-f', ownerFileOf(hold)])
  await ports.host.run(['rmdir', hold.path])
}

// An entry that is gone by now was removed after the failed mkdir or after its listing, so a failed read of its age is
// no fault.
async function modifiedOf(ports: Ports, path: string): Promise<number | undefined> {
  return ports.files.modified(path).catch(() => undefined)
}

function isStale(modified: number | undefined, now: number): boolean {
  return modified !== undefined && now - modified > STALE_MS
}
