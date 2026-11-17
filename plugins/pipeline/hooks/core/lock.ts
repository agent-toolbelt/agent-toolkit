import type { Ports } from './ports'
import { Refusal } from './refusal'

/** The age past which a lock folder counts as left behind by a call that ended without its release. */
export const STALE_MS = 120_000
/** A call that waits in the queue behind this wait still ends inside the ten seconds of its own hook. */
export const WAIT_MS = 6_000
export const POLL_MS = 250

/**
 * Runs `work` while the call holds the lock of the repository whose git directory is `gitDir`. A second `mkdir` would
 * wait for the first, so `work` calls no function that takes the lock.
 */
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
    if (isStale && (await ports.host.run(['rmdir', lock])).exitCode === 0) continue
    if (now >= deadline && modified === undefined) {
      throw new Refusal(
        `The lock ${lock} could not be made for ${WAIT_MS / 1000} seconds (${made.stderr.trim()}).`,
        `Check that the git directory ${gitDir} exists and can be written, then call the tool again.`,
      )
    }
    if (now >= deadline) {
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
