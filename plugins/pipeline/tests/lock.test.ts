import { expect, test } from 'claude-code/testing'
import { writeAndCommit } from '../hooks/core/commit'
import { type Locked, LockTooLate, withLock } from '../hooks/core/lock'
import type { Ports } from '../hooks/core/ports'
import { writeText } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import { World } from './support/fakes'
import { productAt } from './support/product'

const GIT_DIR = '/product/.git'
const LEDGER = { product: '/product', gitDir: GIT_DIR, branch: 'main' }
const LOCK = '/product/.git/pipeline.lock'
const GUARD = '/product/.git/pipeline.lock.takeover'
const OTHER_OWNER = `${LOCK}/owner.process-2.1`

/** Takes the lock over for the call process-2.1, as a takeover does: the folder goes and comes back with its owner. */
async function takeOver(world: World): Promise<void> {
  await world.host.run(['rm', '-rf', LOCK])
  world.put(OTHER_OWNER, 'process-2.1')
}

test('withLock releases the lock when the commit of its work fails', async () => {
  const world = new World(1_000_000)
  productAt(world)
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'status'], {
    exitCode: 0,
    stdout: 'A  pipeline/lanes/012-api/lane.yaml\n',
    stderr: '',
  })
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'commit'], {
    exitCode: 1,
    stdout: '',
    stderr: 'error: cannot run ssh-keygen\n',
  })
  const ports = world.ports()

  const work = async () => ({ paths: ['pipeline/lanes/012-api'], subject: 'Open lane 012', answer: undefined })

  await expect(writeAndCommit(ports, LEDGER, work)).rejects.toThrow('error: cannot run ssh-keygen')

  expect(await ports.files.exists(LOCK)).toBe(false)
})

// Another call took the lock over while this call held it. Catches a release by path, which removes the lock of the
// call that took it over, so that a third call takes it while the second still writes.
test('withLock leaves a lock that another call took over during its work and fails with the lock named', async () => {
  const world = new World(1_000_000)
  world.folder(GIT_DIR)
  const outcome = withLock(world.ports(), GIT_DIR, () => takeOver(world))
  await expect(outcome).rejects.toThrow(LOCK)
  expect(await world.files.exists(OTHER_OWNER)).toBe(true)
})

// Another call took the lock over during the work and wrote the register index itself. Catches a commit after the lock
// went to that call, and a put-back that writes the earlier index over the write of the call that holds the lock.
test('writeAndCommit whose lock another call took over during its work commits nothing and leaves the index that call wrote', async () => {
  const world = new World(1_000_000)
  productAt(world)
  world.put('/product/pipeline/register/INDEX.md', '# Register\n')
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'status'], {
    exitCode: 0,
    stdout: 'M  pipeline/register/INDEX.md\n',
    stderr: '',
  })
  const committed: string[][] = []
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'commit'], argv => {
    committed.push([...argv])
    return { exitCode: 0, stdout: '', stderr: '' }
  })
  const work = async (locked: Locked) => {
    await writeText(locked, '/product/pipeline/register/INDEX.md', '# Register\n\n- R-0001\n')
    await takeOver(world)
    world.put('/product/pipeline/register/INDEX.md', '# Register\n\n- R-0002\n')
    return { paths: ['pipeline/register/INDEX.md'], subject: 'Add register item R-0001', answer: undefined }
  }
  await expect(writeAndCommit(world.ports(), LEDGER, work)).rejects.toThrow(LOCK)
  expect(committed).toEqual([])
  expect(await world.files.read('/product/pipeline/register/INDEX.md')).toBe('# Register\n\n- R-0002\n')
})

/** A call of `process` that holds the lock from the start of its work until `release`, and answers 'ran'. */
function holder(ports: Ports, process: string): { entered: Promise<void>; release: () => void; done: Promise<string> } {
  let enter = () => {}
  const entered = new Promise<void>(resolve => {
    enter = resolve
  })
  let release = () => {}
  const released = new Promise<void>(resolve => {
    release = resolve
  })
  const done = withLock({ ...ports, process }, GIT_DIR, async () => {
    enter()
    await released
    return 'ran'
  })
  return { entered, release, done }
}

// The holder stays suspended past STALE_MS after its last check of its lock, and process-2 takes the lock over in that
// pause. Catches a release that removes the owner file by a path that each holder shares, which removes the lock of
// process-2 while it works.
test("a holder whose lock another call took over after its last check leaves that call's lock folder", async () => {
  const world = new World(1_000_000)
  world.folder(GIT_DIR)
  const ports = world.ports()
  let other: ReturnType<typeof holder> | undefined
  const host: Ports['host'] = {
    run: async (argv, cwd) => {
      if (other === undefined && argv[0] === 'rm') {
        world.now += 121_000
        other = holder(ports, 'process-2')
        await other.entered
      }
      return ports.host.run(argv, cwd)
    },
  }

  await withLock({ ...ports, host }, GIT_DIR, async () => 'ran')
  other?.release()

  expect(await other?.done).toBe('ran')
})

// process-2 holds a lock of 121 seconds, and between the age check of the takeover and its removal process-2 releases
// it and process-3 makes it again. Catches a takeover that removes the owner file by a path that each holder shares,
// which removes the lock of process-3, so that the takeover holds the lock beside process-3.
test("a takeover whose stale lock was released and made again by a third call leaves the third call's lock", async () => {
  const world = new World(1_000_000)
  world.folder(GIT_DIR)
  const ports = world.ports()
  const stale = holder(ports, 'process-2')
  await stale.entered
  world.now += 121_000
  let third: ReturnType<typeof holder> | undefined
  const host: Ports['host'] = {
    run: async (argv, cwd) => {
      if (third === undefined && argv[0] === 'rm') {
        stale.release()
        await stale.done
        third = holder(ports, 'process-3')
        await third.entered
      }
      return ports.host.run(argv, cwd)
    },
  }

  await expect(withLock({ ...ports, host }, GIT_DIR, async () => 'ran')).rejects.toBeInstanceOf(Refusal)
  third?.release()

  expect(await third?.done).toBe('ran')
})

test('withLock takes over a lock folder of 121 seconds and runs its work', async () => {
  const world = new World(1_000_000)
  world.folder(LOCK, 879_000)

  expect(await withLock(world.ports(), GIT_DIR, async () => 'ran')).toBe('ran')
})

// A call that ended inside its work leaves the lock folder with its owner file. Catches a takeover that removes the
// folder with rmdir alone, which fails on a folder that holds a file, so each later call waits for the lock in vain.
test('withLock takes over a lock folder of 121 seconds that holds the owner file of a call that ended', async () => {
  const world = new World(1_000_000)
  world.put(OTHER_OWNER, 'process-2.1', 879_000)
  world.folder(LOCK, 879_000)
  expect(await withLock(world.ports(), GIT_DIR, async () => 'ran')).toBe('ran')
})

// Catches a takeover that leaves its guard behind, so that the next stale lock waits for a guard that nobody holds.
test('withLock removes its takeover guard once it took over a lock folder of 121 seconds', async () => {
  const world = new World(1_000_000)
  world.folder(LOCK, 879_000)

  await withLock(world.ports(), GIT_DIR, async () => 'ran')

  expect(world.stat(GUARD)).toBeUndefined()
})

// Another session holds the guard of a takeover. Catches two sessions that both remove a stale lock and both hold it.
test('withLock leaves a stale lock to the session that holds its takeover guard and refuses after 6 seconds', async () => {
  const world = new World(1_000_000)
  world.folder(LOCK, 879_000)
  world.folder(GUARD, 999_000)
  await expect(withLock(world.ports(), GIT_DIR, async () => 'ran')).rejects.toThrow('stayed taken')
  expect(world.now).toBe(1_006_000)
  expect(world.stat(LOCK)?.kind).toBe('folder')
})

// Another session released the stale lock and made it again between the first read of its age and the guard. Catches a
// takeover that removes the lock by that first read, which removes the lock of the other session.
test('withLock leaves a lock that was made again before its takeover guard and refuses after 6 seconds', async () => {
  const world = new World(1_000_000)
  world.folder(LOCK, 879_000)
  const ports = world.ports()
  const host = {
    run: async (argv: readonly string[], cwd?: string) => {
      if (argv[0] === 'mkdir' && argv[1] === GUARD) world.folder(LOCK)
      return ports.host.run(argv, cwd)
    },
  }

  await expect(withLock({ ...ports, host }, GIT_DIR, async () => 'ran')).rejects.toBeInstanceOf(Refusal)

  expect(world.stat(LOCK)?.kind).toBe('folder')
})

// A session ended inside a takeover. Catches a waiter that removes a stale guard by its path, which can remove the guard
// that another waiter made in its place, so that both take over the lock.
test('withLock refuses a stale lock whose takeover guard is 121 seconds old, names the guard and leaves both folders', async () => {
  const world = new World(1_000_000)
  world.folder(LOCK, 879_000)
  world.folder(GUARD, 879_000)
  await expect(withLock(world.ports(), GIT_DIR, async () => 'ran')).rejects.toThrow(GUARD)
  expect(world.stat(LOCK)?.kind).toBe('folder')
  expect(world.stat(GUARD)?.kind).toBe('folder')
})

// The limit of the call passes while its mkdir fails on a lock of 121 seconds. Catches a takeover past the limit, which
// the bound of the caller can cut after the guard is made, so that the guard stays and each later call is refused
// until the owner removes it.
test('withLock whose limit passes during its failed mkdir leaves a stale lock as it is and fails with LockTooLate', async () => {
  const world = new World(1_000_000)
  world.folder(LOCK, 879_000)
  const ports = world.ports()
  const host: Ports['host'] = {
    run: async (argv, cwd) => {
      const ran = await ports.host.run(argv, cwd)
      if (argv[0] === 'mkdir' && argv[1] === LOCK) world.now += 1_000
      return ran
    },
  }

  const outcome = withLock({ ...ports, host }, GIT_DIR, async () => 'ran', 1_000_500)

  await expect(outcome).rejects.toBeInstanceOf(LockTooLate)
  expect(world.stat(LOCK)?.modified).toBe(879_000)
})

test('withLock refuses after 6 seconds while a lock folder of 10 seconds stays, and runs no work', async () => {
  const world = new World(1_000_000)
  world.folder(LOCK, 990_000)
  let isRun = false

  await expect(
    withLock(world.ports(), GIT_DIR, async () => {
      isRun = true
    }),
  ).rejects.toBeInstanceOf(Refusal)

  expect(world.now).toBe(1_006_000)
  expect(isRun).toBe(false)
  expect(world.stat(LOCK)?.kind).toBe('folder')
})

test('withLock refuses after 6 seconds when mkdir fails with no lock folder present', async () => {
  const world = new World(1_000_000)

  await expect(withLock(world.ports(), GIT_DIR, async () => 'ran')).rejects.toThrow('could not be made')

  expect(world.now).toBe(1_006_000)
})
