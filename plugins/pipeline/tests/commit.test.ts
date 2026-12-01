import { expect, test } from 'claude-code/testing'
import { writeAndCommit } from '../hooks/core/commit'
import { World } from './support/fakes'
import { productAt } from './support/product'

const STATUS = ['git', '-C', '/product', '--literal-pathspecs', 'status']
const COMMIT = ['git', '-C', '/product', '--literal-pathspecs', 'commit']

/** A product checkout on main, for a work that writes nothing and answers `paths`. */
function productWorld(): World {
  const world = new World()
  productAt(world)
  return world
}

function commitOf(world: World, paths: readonly string[]): Promise<string> {
  return writeAndCommit(world.ports(), { product: '/product', gitDir: '/product/.git', branch: 'main' }, async () => ({
    paths,
    subject: 'Open lane 012',
    answer: 'done',
  }))
}

test('writeAndCommit stages no path that is absolute or holds . or .., and stages a path below the root', async () => {
  const world = productWorld()
  const added: string[][] = []
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'add'], argv => {
    added.push(argv.slice(argv.indexOf('--') + 1))
    return { exitCode: 0, stdout: '', stderr: '' }
  })

  for (const path of ['/product/pipeline', 'pipeline/..', './pipeline']) {
    await expect(commitOf(world, [path])).rejects.toThrow(path)
  }
  await commitOf(world, ['pipeline/lanes/012-api'])

  expect(added).toEqual([['pipeline/lanes/012-api']])
})

test('writeAndCommit of no paths commits nothing while the index holds a file that another party staged', async () => {
  const world = productWorld()
  world.script(STATUS, { exitCode: 0, stdout: 'A  notes.txt\n', stderr: '' })
  world.script(COMMIT, { exitCode: 1, stdout: '', stderr: 'the commit took notes.txt\n' })

  await expect(commitOf(world, [])).resolves.toBe('done')
})

test('writeAndCommit commits nothing when its paths hold no change', async () => {
  const world = productWorld()
  world.script(STATUS, { exitCode: 0, stdout: '', stderr: '' })
  world.script(COMMIT, { exitCode: 1, stdout: 'nothing to commit, working tree clean\n', stderr: '' })

  await expect(commitOf(world, ['pipeline/lanes/012-api'])).resolves.toBe('done')
})
