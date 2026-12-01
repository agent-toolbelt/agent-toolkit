import type { Ports } from '../../hooks/core/ports'
import type { World } from './fakes'

/**
 * Takes the product lock of `gitDir` for another process, whose owner file names the call `process-2.1`, and answers
 * ports over `world` whose clock runs `change` and removes that lock at the first sleep, before the sleep itself. A
 * call over these ports meets the lock of the other process, which makes its change and releases the lock while the
 * call waits.
 */
export function behindLock(world: World, change: () => void | Promise<void>, gitDir = '/product/.git'): Ports {
  const lock = `${gitDir}/pipeline.lock`
  world.put(`${lock}/owner`, 'process-2.1')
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
