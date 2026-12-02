import type { Ports } from '../../hooks/core/ports'
import type { World } from './fakes'

/**
 * Answers ports over `world` whose host runs `change` right after the call removes the lock folder of `gitDir` for the
 * first time, as another session that takes the lock next and writes the records. A call that reads and writes in one
 * span of the lock made its writes before the change, and a call that writes in a later span than its first one writes
 * after the change, from a read before it or not.
 */
export function behindLock(world: World, change: () => void | Promise<void>, gitDir = '/product/.git'): Ports {
  const lock = `${gitDir}/pipeline.lock`
  const ports = world.ports()
  let isPending = true
  return {
    ...ports,
    host: {
      run: async (argv, cwd) => {
        const ran = await ports.host.run(argv, cwd)
        if (isPending && argv[0] === 'rmdir' && argv[1] === lock && ran.exitCode === 0) {
          isPending = false
          await change()
        }
        return ran
      },
    },
  }
}

/**
 * Takes the product lock of `gitDir` for another process, whose owner file names the call `process-2.1`, and answers
 * ports over `world` whose clock runs `change` and removes that lock at the first sleep, before the sleep itself. A
 * call over these ports meets the lock of the other process, which makes its change and releases the lock while the
 * call waits.
 */
export function whileWaiting(world: World, change: () => void | Promise<void>, gitDir = '/product/.git'): Ports {
  const lock = `${gitDir}/pipeline.lock`
  world.put(`${lock}/owner.process-2.1`, 'process-2.1')
  const ports = world.ports()
  let isTaken = true
  return {
    ...ports,
    clock: {
      now: () => ports.clock.now(),
      sleep: async ms => {
        if (isTaken) {
          isTaken = false
          await change()
          await world.host.run(['rm', '-rf', lock])
        }
        await ports.clock.sleep(ms)
      },
    },
  }
}
