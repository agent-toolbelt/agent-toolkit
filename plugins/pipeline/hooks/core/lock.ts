import type { Ports } from './ports'
import { Refusal } from './refusal'

/** The age past which a lock folder counts as left behind by a call that ended without its release. */
export const STALE_MS = 120_000
/** A call that waits in the queue behind this wait still ends inside the ten seconds of its own hook. */
export const WAIT_MS = 6_000
export const POLL_MS = 250

/** The lock folder that a call holds, and the id that the call wrote into its file `owner`. */
export type Hold = { path: string; id: string }
/** The ports of a call that holds the product lock. Only `withLock` makes one. */
export type Locked = Ports & { readonly lock: Hold }

// The token alone is the same for each call of a process, so the count tells two locks of one process apart.
let taken = 0

/**
 * Runs `work` under the product lock, the folder `<gitDir>/pipeline.lock`, whose file `owner` names the call that holds
 * it. A second `mkdir` would wait for the first, so `work` calls no function that takes the lock.
 *
 * The takeover by age leaves a window: a holder whose process stays suspended for more than STALE_MS between its last
 * check of the owner file and its commit, or its write of a state, still writes once another call took the lock over,
 * since the module has no sign that a holder lives other than the age of its folder.
 */
export async function withLock<T>(ports: Ports, gitDir: string, work: (locked: Locked) => Promise<T>): Promise<T> {
  const lock = `${gitDir}/pipeline.lock`
  const deadline = (await ports.clock.now()) + WAIT_MS

  // Without -p, mkdir fails on a folder that exists, so of two calls that race for the lock only one makes it.
  for (;;) {
    const made = await ports.host.run(['mkdir', lock])
    if (made.exitCode === 0) break
    const modified = await modifiedOf(ports, lock)
    const now = await ports.clock.now()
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

  const locked: Locked = { ...ports, lock: { path: lock, id: `${ports.process}.${++taken}` } }
  try {
    await ports.files.write(`${lock}/owner`, locked.lock.id)
  } catch (error) {
    await removeLock(ports, lock)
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
    if (held ?? (await isHeld(locked))) await removeLock(ports, lock)
  }
}

/** Whether the owner file of the lock still holds the id of `locked`, false where it is gone or cannot be read. */
export async function isHeld(locked: Locked): Promise<boolean> {
  const id = await locked.files.read(`${locked.lock.path}/owner`).catch(() => undefined)
  return id === locked.lock.id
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
    // Another call may have released the lock and made it again since the first read of its age. A call that ended
    // inside its work left its owner file in the folder, and rmdir fails on a folder that holds a file.
    return isStale(await modifiedOf(ports, lock), await ports.clock.now()) && (await removeLock(ports, lock))
  } finally {
    await ports.host.run(['rmdir', guard])
  }
}

/** True when rmdir removed the lock folder. */
async function removeLock(ports: Ports, lock: string): Promise<boolean> {
  await ports.host.run(['rm', '-f', `${lock}/owner`])
  return (await ports.host.run(['rmdir', lock])).exitCode === 0
}

// A folder that is gone by now was removed after the failed mkdir, so a failed read of its age is no fault.
async function modifiedOf(ports: Ports, folder: string): Promise<number | undefined> {
  return ports.files.modified(folder).catch(() => undefined)
}

function isStale(modified: number | undefined, now: number): boolean {
  return modified !== undefined && now - modified > STALE_MS
}
