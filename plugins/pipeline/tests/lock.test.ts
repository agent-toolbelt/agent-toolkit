import { expect, test } from 'claude-code/testing'
import { writeAndCommit } from '../hooks/core/commit'
import { type Locked, withLock } from '../hooks/core/lock'
import { writeText } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import { World } from './support/fakes'
import { productAt } from './support/product'

const GIT_DIR = '/product/.git'
const LEDGER = { product: '/product', gitDir: GIT_DIR, branch: 'main' }
const LOCK = '/product/.git/pipeline.lock'
const GUARD = '/product/.git/pipeline.lock.takeover'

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
  const outcome = withLock(world.ports(), GIT_DIR, async () => {
    world.put(`${LOCK}/owner`, 'process-2.1')
  })
  await expect(outcome).rejects.toThrow(LOCK)
  expect(await world.files.read(`${LOCK}/owner`)).toBe('process-2.1')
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
    world.put(`${LOCK}/owner`, 'process-2.1')
    world.put('/product/pipeline/register/INDEX.md', '# Register\n\n- R-0002\n')
    return { paths: ['pipeline/register/INDEX.md'], subject: 'Add register item R-0001', answer: undefined }
  }
  await expect(writeAndCommit(world.ports(), LEDGER, work)).rejects.toThrow(LOCK)
  expect(committed).toEqual([])
  expect(await world.files.read('/product/pipeline/register/INDEX.md')).toBe('# Register\n\n- R-0002\n')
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
  world.put(`${LOCK}/owner`, 'process-2.1', 879_000)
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
  await expect(withLock(world.ports(), GIT_DIR, async () => 'ran')).rejects.toBeInstanceOf(Refusal)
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

  await expect(withLock(world.ports(), GIT_DIR, async () => 'ran')).rejects.toBeInstanceOf(Refusal)

  expect(world.now).toBe(1_006_000)
})
