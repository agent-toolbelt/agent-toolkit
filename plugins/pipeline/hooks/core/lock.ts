import type { Ports } from './ports'
import { Refusal } from './refusal'

/** The age past which a lock folder counts as left behind by a call that ended without its release. */
export const STALE_MS = 120_000
/** A call that waits in the queue behind this wait still ends inside the ten seconds of its own hook. */
export const WAIT_MS = 6_000
export const POLL_MS = 250

/** A second `mkdir` would wait for the first, so `work` calls no function that takes the lock. */
export async function withLock<T>(ports: Ports, gitDir: string, work: () => Promise<T>): Promise<T> {
  const lock = `${gitDir}/pipeline.lock`
  const deadline = (await ports.clock.now()) + WAIT_MS

  // Without -p, mkdir fails on a folder that exists, so of two calls that race for the lock only one makes it.
  for (;;) {
    const made = await ports.host.run(['mkdir', lock])
    if (made.exitCode === 0) break
    // A folder that is gone by now was released after the mkdir, so a failed read of its age is no fault.
    const modified = await ports.files.modified(lock).catch(() => undefined)
    const now = await ports.clock.now()
    const isStale = modified !== undefined && now - modified > STALE_MS
    if (isStale && (await takeOver(ports, lock))) continue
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

  try {
    return await work()
  } finally {
    // A release that fails leaves the folder to the takeover after STALE_MS, so the answer of work stands.
    await ports.host.run(['rmdir', lock])
  }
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
    if (await isStale(ports, guard)) {
      throw new Refusal(
        `The takeover guard ${guard} is older than ${STALE_MS / 1000} seconds, so a session ended inside a ` +
          `takeover of the lock ${lock}.`,
        `Ask the owner to remove the folder ${guard}, then call the tool again.`,
      )
    }
    return false
  }
  try {
    // Another call may have released the lock and made it again since the first read of its age.
    return (await isStale(ports, lock)) && (await ports.host.run(['rmdir', lock])).exitCode === 0
  } finally {
    await ports.host.run(['rmdir', guard])
  }
}

// A folder that is gone by now was removed after the failed mkdir, so a failed read of its age is no fault.
async function isStale(ports: Ports, folder: string): Promise<boolean> {
  const modified = await ports.files.modified(folder).catch(() => undefined)
  return modified !== undefined && (await ports.clock.now()) - modified > STALE_MS
}
