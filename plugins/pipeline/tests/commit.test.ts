import { expect, test } from 'claude-code/testing'
import { commitPaths, writeAndCommit } from '../hooks/core/commit'
import { World } from './support/fakes'

const STATUS = ['git', '-C', '/product', '--literal-pathspecs', 'status']
const COMMIT = ['git', '-C', '/product', '--literal-pathspecs', 'commit']

test('writeAndCommit stages no path that is absolute or holds . or .., and stages a path below the root', async () => {
  const world = new World()
  world.folder('/product/.git')
  const added: string[][] = []
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'add'], argv => {
    added.push(argv.slice(argv.indexOf('--') + 1))
    return { exitCode: 0, stdout: '', stderr: '' }
  })
  const commit = (path: string): Promise<void> =>
    writeAndCommit(world.ports(), '/product/.git', '/product', async () => ({
      paths: [path],
      subject: 'Open lane 012',
      answer: undefined,
    }))

  for (const path of ['/product/pipeline', 'pipeline/..', './pipeline']) {
    await expect(commit(path)).rejects.toThrow(path)
  }
  await commit('pipeline/lanes/012-api')

  expect(added).toEqual([['pipeline/lanes/012-api']])
})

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
