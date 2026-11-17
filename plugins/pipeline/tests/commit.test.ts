import { expect, test } from 'claude-code/testing'
import { commitPaths } from '../hooks/core/commit'
import { World } from './support/fakes'

const STATUS = ['git', '-C', '/product', '--literal-pathspecs', 'status']
const COMMIT = ['git', '-C', '/product', '--literal-pathspecs', 'commit']

test('commitPaths with no paths commits nothing while the index holds a file that another party staged', async () => {
  const world = new World()
  world.script(STATUS, { exitCode: 0, stdout: 'A  notes.txt\n', stderr: '' })
  world.script(COMMIT, { exitCode: 1, stdout: '', stderr: 'the commit took notes.txt\n' })

  await expect(commitPaths(world.ports(), '/product', [], 'Open lane 012')).resolves.toBeUndefined()
})

test('commitPaths commits nothing when its paths hold no change', async () => {
  const world = new World()
  world.script(STATUS, { exitCode: 0, stdout: '', stderr: '' })
  world.script(COMMIT, { exitCode: 1, stdout: 'nothing to commit, working tree clean\n', stderr: '' })

  await expect(
    commitPaths(world.ports(), '/product', ['pipeline/lanes/012-api'], 'Close task 7 of lane 012'),
  ).resolves.toBeUndefined()
})
