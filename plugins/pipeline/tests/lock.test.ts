import { expect, test } from 'claude-code/testing'
import { writeAndCommit } from '../hooks/core/commit'
import { withLock } from '../hooks/core/lock'
import { Refusal } from '../hooks/core/refusal'
import { World } from './support/fakes'

const GIT_DIR = '/product/.git'
const LOCK = '/product/.git/pipeline.lock'

test('withLock releases the lock when the commit of its work fails', async () => {
  const world = new World(1_000_000)
  world.folder(GIT_DIR)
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

  await expect(writeAndCommit(ports, GIT_DIR, '/product', work)).rejects.toThrow('error: cannot run ssh-keygen')

  expect(await ports.files.exists(LOCK)).toBe(false)
})

test('withLock takes over a lock folder of 121 seconds and runs its work', async () => {
  const world = new World(1_000_000)
  world.folder(LOCK, 879_000)

  expect(await withLock(world.ports(), GIT_DIR, async () => 'ran')).toBe('ran')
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
