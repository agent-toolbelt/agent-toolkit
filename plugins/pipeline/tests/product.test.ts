import { expect, test } from 'claude-code/testing'
import { writeAndCommit } from '../hooks/core/commit'
import type { Locked } from '../hooks/core/lock'
import { initProject, ledgerOf, type Project, projectAt } from '../hooks/core/project'
import { readYaml, writeText } from '../hooks/core/records'
import { addItem } from '../hooks/core/registry'
import { print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'

const CALL = { sessionId: 'session-1', cwd: '/product' }
const LEDGER = { product: '/product', gitDir: '/product/.git', branch: 'main' }
const PROJECT: Project = { ...LEDGER, profile: PROFILE }
const ITEM = { kind: 'idea', title: 'Sort the orders', body: 'By the order date.', origin: 'controller' }
const FIRST_ITEM = '/product/pipeline/register/items/R-0001.md'
const TWO_CHECKOUTS =
  'worktree /product\nHEAD 7652c3e\nbranch refs/heads/main\n\nworktree /product-wt\nHEAD 9f1c2d3\nbranch refs/heads/feature\n\n'

// A rebase detaches the HEAD of the checkout of the records. Catches a write that lands on the commit that the rebase
// replays and that the rebase then carries onto another branch.
test('register_add is refused with the product branch main named while /product has a detached HEAD, and passes on main', async () => {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  let head = ''
  world.script(['git', '-C', '/product', 'symbolic-ref'], () => ({ exitCode: head === '' ? 1 : 0, stdout: head, stderr: '' }))
  productAt(world)
  await expect(addItem(world.ports(), PROJECT, CALL, ITEM, null)).rejects.toThrow('product branch main')
  expect(await world.files.exists(FIRST_ITEM)).toBe(false)
  head = 'refs/heads/main\n'
  await addItem(world.ports(), PROJECT, CALL, ITEM, null)
  expect(await world.files.exists(FIRST_ITEM)).toBe(true)
})

// A merge keeps the branch and stages the files of the other side. Catches a check of the branch alone, whose commit by
// path lands beside a merge that the owner has not finished.
test('register_add is refused while /product holds MERGE_HEAD, and writes no item', async () => {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.put('/product/.git/MERGE_HEAD', '9f1c2d3e4b5a\n')
  await expect(addItem(world.ports(), PROJECT, CALL, ITEM, null)).rejects.toThrow('merge')
  expect(await world.files.exists(FIRST_ITEM)).toBe(false)
})

// The owner checks out the branch feature in /product while the work of a call writes the register index. Catches a
// check of the checkout before the work alone, whose commit by path then lands on the branch that the owner checked out.
test('writeAndCommit refuses with the product branch main named and commits nothing when /product left main during its work', async () => {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  let head = 'refs/heads/main\n'
  world.script(['git', '-C', '/product', 'symbolic-ref'], () => ({ exitCode: 0, stdout: head, stderr: '' }))
  productAt(world)
  const changed = { exitCode: 0, stdout: 'M  pipeline/register/INDEX.md\n', stderr: '' }
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'status'], changed)
  const committed: string[][] = []
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'commit'], argv => {
    committed.push([...argv])
    return { exitCode: 0, stdout: '', stderr: '' }
  })
  const work = async (locked: Locked) => {
    await writeText(locked, '/product/pipeline/register/INDEX.md', '# Register\n')
    head = 'refs/heads/feature\n'
    return { paths: ['pipeline/register/INDEX.md'], subject: 'Write the register index', answer: undefined }
  }
  await expect(writeAndCommit(world.ports(), LEDGER, work)).rejects.toThrow('product branch main')
  expect(committed).toEqual([])
})

// git rebase -i keeps HEAD on the branch while its todo list waits in the editor, and then replays the todo that it read
// before. Catches a check of the branch and MERGE_HEAD alone, whose commit the rebase then drops from main.
test('register_add is refused while /product holds rebase-merge with its HEAD on main, and writes no item', async () => {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.folder('/product/.git/rebase-merge')
  await expect(addItem(world.ports(), PROJECT, CALL, ITEM, null)).rejects.toThrow('rebase')
  expect(await world.files.exists(FIRST_ITEM)).toBe(false)
})

// A session in a worktree of the product repository on a branch made before the profile. Catches a ledger that takes
// the checkout of the session, whose pipeline/ is missing or stale, as the checkout of the records.
test('ledgerOf of the worktree /product-wt on feature answers the checkout /product on main, whose profile names main', async () => {
  const world = new World()
  world.script(['git', '-C', '/product-wt', 'worktree', 'list'], { exitCode: 0, stdout: TWO_CHECKOUTS, stderr: '' })
  world.script(['git', '-C', '/product-wt', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  expect(await ledgerOf(world.ports(), '/product-wt')).toEqual(LEDGER)
})

// The checkout of the product branch is in a rebase, so git lists it as detached. Catches a ledger that answers no
// product, or another checkout, where the records exist and only their branch is away.
test('ledgerOf refuses with the product branch main named while the one checkout that holds the profile is detached', async () => {
  const world = new World()
  const detached = 'worktree /product\nHEAD 7652c3e\ndetached\n\nworktree /product-wt\nHEAD 9f1c2d3\nbranch refs/heads/feature\n\n'
  world.script(['git', '-C', '/product-wt', 'worktree', 'list'], { exitCode: 0, stdout: detached, stderr: '' })
  world.script(['git', '-C', '/product-wt', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  await expect(ledgerOf(world.ports(), '/product-wt')).rejects.toThrow('product branch main')
})

// The profile of the checkout of the records lost a bracket in a hand edit. Catches a ledger that reads a profile that
// does not parse as no profile, whose refusal sends the session to project_init, which writes a new profile over it.
test('projectAt of the worktree /product-wt fails with /product/pipeline/project.yaml named while that file does not parse', async () => {
  const world = new World()
  world.script(['git', '-C', '/product-wt', 'worktree', 'list'], { exitCode: 0, stdout: TWO_CHECKOUTS, stderr: '' })
  world.script(['git', '-C', '/product-wt', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.put('/product/pipeline/project.yaml', 'project: [shop\n')
  const failure = String(await projectAt(world.ports(), '/product-wt').catch((error: unknown) => error))
  expect(failure).toContain('/product/pipeline/project.yaml')
  expect(failure).not.toContain('has no pipeline/project.yaml')
})

// Catches a profile that takes a default name for the product branch in place of the branch of the product checkout,
// and a first profile written on a detached checkout, whose records no branch would hold.
test('project_init writes the branch trunk of /product as product_branch, and refuses a detached /product', async () => {
  const init = { ...PROFILE, product: '/product', code: [] }
  const onTrunk = new World()
  productAt(onTrunk, '/product', 'trunk')
  await initProject(onTrunk.ports(), CALL, init)
  expect(await readYaml(onTrunk.ports(), '/product/pipeline/project.yaml')).toMatchObject({ product_branch: 'trunk' })
  const detached = new World()
  detached.script(['git', '-C', '/product', 'symbolic-ref'], { exitCode: 1, stdout: '', stderr: '' })
  productAt(detached)
  await expect(initProject(detached.ports(), CALL, init)).rejects.toThrow('detached')
  expect(await detached.files.exists('/product/pipeline/project.yaml')).toBe(false)
})

// The one checkout of the repository is on the branch old, made before the profile, and main holds the records with no
// checkout. Catches an init that finds no profile in any checkout and starts a second branch of records.
test('project_init refuses /product on the branch old with the branch main named while main holds pipeline/project.yaml', async () => {
  const world = new World()
  productAt(world, '/product', 'old')
  const branches = 'refs/heads/main\nrefs/heads/old\n'
  world.script(['git', '-C', '/product', 'for-each-ref'], { exitCode: 0, stdout: branches, stderr: '' })
  world.script(['git', '-C', '/product', 'cat-file'], argv => ({
    exitCode: argv.includes('refs/heads/main:pipeline/project.yaml') ? 0 : 1,
    stdout: '',
    stderr: '',
  }))
  await expect(initProject(world.ports(), CALL, { ...PROFILE, product: '/product', code: [] })).rejects.toThrow('branch main')
  expect(await world.files.exists('/product/pipeline/project.yaml')).toBe(false)
})

// Catches an init in a folder below the top of the checkout, which commits sub/pipeline/project.yaml where no session
// finds a profile, since the module reads the profile at the top of each checkout.
test('project_init refuses /product/sub with the top /product of its checkout named and writes no profile', async () => {
  const world = new World()
  productAt(world)
  world.script(['git', '-C', '/product/sub', 'rev-parse', '--show-toplevel'], { exitCode: 0, stdout: '/product\n', stderr: '' })
  await expect(initProject(world.ports(), CALL, { ...PROFILE, product: '/product/sub', code: [] })).rejects.toThrow('top /product')
  expect(await world.files.exists('/product/sub/pipeline/project.yaml')).toBe(false)
})
