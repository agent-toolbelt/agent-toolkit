import { expect, test } from 'claude-code/testing'
import { writeAndCommit } from '../hooks/core/commit'
import type { Locked } from '../hooks/core/lock'
import { bind, boundOf, initProject, ledgerOf, type Project, projectAt, recordsAt } from '../hooks/core/project'
import { readYaml, writeText } from '../hooks/core/records'
import { addItem } from '../hooks/core/registry'
import { bandOf } from '../hooks/core/status'
import { TOOLS, type ToolDef } from '../hooks/core/tools'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { whileWaiting } from './support/lock'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneStateText } from './support/records'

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
// check of the checkout before the work alone, whose commit by path then lands on the branch that the owner checked
// out.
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

// git rebase -i keeps HEAD on the branch while its todo list waits in the editor, and then replays the todo that it
// read before. Catches a check of the branch and MERGE_HEAD alone, whose commit the rebase then drops from main.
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
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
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

// The owner deleted the linked worktree /old-wt by hand, so git still lists it, and put a clone of the same project on
// main there. Catches a lookup that takes the clone as the checkout of the records, so that the writes of /product land
// in another repository under the lock of /product.
test('recordsAt refuses a checkout on the product branch whose git folder is another repository\'s', async () => {
  const world = new World()
  const listed = 'worktree /product\nHEAD 9f1c2d3\nbranch refs/heads/feature\n\nworktree /old-wt\nHEAD 7652c3e\nbranch refs/heads/main\n\n'
  world.script(['git', '-C', '/product', 'worktree', 'list'], { exitCode: 0, stdout: listed, stderr: '' })
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.script(['git', '-C', '/old-wt', 'rev-parse'], { exitCode: 0, stdout: '/old-wt/.git\n', stderr: '' })
  world.put('/old-wt/pipeline/project.yaml', print(PROFILE))
  await expect(recordsAt(world.ports(), '/product')).rejects.toThrow('/old-wt')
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

// A fresh clone holds the records branch only as origin/records, and the remote's HEAD names records too. Catches an
// init that scans the local branches alone and starts a second records branch, and a refusal that names origin/records
// or HEAD, which no checkout of the clone can take as its branch.
test('project_init in a clone whose records branch exists only as origin/records refuses and names records', async () => {
  const world = new World()
  productAt(world)
  const refs = ['refs/heads/main', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/remotes/origin/records']
  world.script(['git', '-C', '/product', 'for-each-ref'], argv => ({
    exitCode: 0,
    stdout: refs.filter(ref => argv.some(pattern => pattern.endsWith('/') && ref.startsWith(pattern))).join('\n'),
    stderr: '',
  }))
  const profiled = ['refs/remotes/origin/HEAD:pipeline/project.yaml', 'refs/remotes/origin/records:pipeline/project.yaml']
  world.script(['git', '-C', '/product', 'cat-file'], argv => ({
    exitCode: profiled.some(entry => argv.includes(entry)) ? 0 : 1,
    stdout: '',
    stderr: '',
  }))
  await expect(initProject(world.ports(), CALL, { ...PROFILE, product: '/product', code: [] })).rejects.toThrow(
    'The branch records of',
  )
  expect(await world.files.exists('/product/pipeline/project.yaml')).toBe(false)
})

// The profile of /product on main lost a bracket in a hand edit that was committed and pushed, so origin/main holds the
// file too. Catches a scan that counts the upstream of the checkout's own branch as a second records branch, which
// leaves project_init no way to write that profile anew.
test('project_init on main writes anew a profile that does not parse while origin/main holds that file too', async () => {
  const world = new World()
  productAt(world)
  world.put('/product/pipeline/project.yaml', 'project: [shop\n')
  const refs = 'refs/heads/main\nrefs/remotes/origin/main\n'
  world.script(['git', '-C', '/product', 'for-each-ref'], { exitCode: 0, stdout: refs, stderr: '' })
  await initProject(world.ports(), CALL, { ...PROFILE, product: '/product', code: [] })
  expect(await readYaml(world.ports(), '/product/pipeline/project.yaml')).toMatchObject({ product_branch: 'main' })
})

// A clone fetched the records, which origin/main holds, and its main has not merged them. Catches a scan that leaves
// out the remote-tracking branch of the checkout's own branch, so that project_init writes a second profile and
// register on main, with lanes numbered from the first again.
test('project_init on main refuses while origin/main holds pipeline/project.yaml and the checkout holds none', async () => {
  const world = new World()
  productAt(world)
  const refs = 'refs/heads/main\nrefs/remotes/origin/main\n'
  world.script(['git', '-C', '/product', 'for-each-ref'], { exitCode: 0, stdout: refs, stderr: '' })
  world.script(['git', '-C', '/product', 'cat-file'], argv => ({
    exitCode: argv.includes('refs/remotes/origin/main:pipeline/project.yaml') ? 0 : 1,
    stdout: '',
    stderr: '',
  }))
  await expect(initProject(world.ports(), CALL, { ...PROFILE, product: '/product', code: [] })).rejects.toThrow('Merge')
  expect(await world.files.exists('/product/pipeline/project.yaml')).toBe(false)
})

// The same clone as above, selected with project_use. Catches a refusal that skips the comparison with the branch of
// the checkout, whose step sends the session to check out main, the branch that the checkout is on already.
test('project_use of /product on main is refused with a merge step while origin/main holds pipeline/project.yaml', async () => {
  const world = new World()
  productAt(world)
  const refs = 'refs/heads/main\nrefs/remotes/origin/main\n'
  world.script(['git', '-C', '/product', 'for-each-ref'], { exitCode: 0, stdout: refs, stderr: '' })
  world.script(['git', '-C', '/product', 'cat-file'], argv => ({
    exitCode: argv.includes('refs/remotes/origin/main:pipeline/project.yaml') ? 0 : 1,
    stdout: '',
    stderr: '',
  }))
  await expect(tool('project_use').run(world.ports(), CALL, { product: '/product' })).rejects.toThrow('Merge')
})

// project_init in the worktree /product-wt on feature waits for the lock while project_init in /product commits a
// profile that names main. Catches an init that checks the repository before the lock alone, which commits a second
// profile on feature, after which each lookup of the records refuses the repository.
test('project_init in a second worktree refuses when the first committed a profile on another branch while it waited', async () => {
  const world = new World()
  world.folder('/product/.git')
  world.script(['git', '-C', '/product-wt', 'worktree', 'list'], { exitCode: 0, stdout: TWO_CHECKOUTS, stderr: '' })
  world.script(['git', '-C', '/product-wt', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.script(['git', '-C', '/product-wt', 'rev-parse', '--show-toplevel'], { exitCode: 0, stdout: '/product-wt\n', stderr: '' })
  world.script(['git', '-C', '/product-wt', 'symbolic-ref'], { exitCode: 0, stdout: 'refs/heads/feature\n', stderr: '' })
  const branches = 'refs/heads/feature\nrefs/heads/main\n'
  world.script(['git', '-C', '/product-wt', 'for-each-ref'], { exitCode: 0, stdout: branches, stderr: '' })
  let isCommitted = false
  world.script(['git', '-C', '/product-wt', 'cat-file'], argv => ({
    exitCode: isCommitted && argv.includes('refs/heads/main:pipeline/project.yaml') ? 0 : 1,
    stdout: '',
    stderr: '',
  }))
  const ports = whileWaiting(world, () => {
    world.put('/product/pipeline/project.yaml', print(PROFILE))
    isCommitted = true
  })
  await expect(initProject(ports, CALL, { ...PROFILE, product: '/product-wt', code: [] })).rejects.toThrow(
    'checkout /product of',
  )
  expect(await world.files.exists('/product-wt/pipeline/project.yaml')).toBe(false)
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

const API = { name: 'api', path: '/work/shop-api', branch: 'main', worktrees: '/work/shop-api.worktrees', setup: [], resume: [] }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
const OPEN_API = { name: 'batch-15-api', kind: 'plan', code: 'api', worktree: '/work/shop-api', base: '7652c3e' }

function tool(name: string): ToolDef {
  return TOOLS.find(entry => entry.name === name) as ToolDef
}

/** The product /product with api as its code, and the checkout /work/shop-api of api, which holds no records. */
function productAndCode(): World {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, code: [API], lanes: { first: 12 } }))
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: a, skill: s}\n')
  const code = 'worktree /work/shop-api\nHEAD 7652c3e\nbranch refs/heads/main\n\n'
  world.script(['git', '-C', '/work/shop-api', 'worktree', 'list'], { exitCode: 0, stdout: code, stderr: '' })
  world.script(['git', '-C', '/work/shop-api', 'rev-parse'], { exitCode: 0, stdout: '/work/shop-api/.git\n', stderr: '' })
  world.script(['git', '-C', '/work/shop-api', 'rev-parse', '--show-toplevel'], {
    exitCode: 0,
    stdout: '/work/shop-api\n',
    stderr: '',
  })
  return world
}

// Catches a call in a code repository that writes before it knows its product, or that finds one by a guess.
test('lane_open in /work/shop-api is refused with project_use named and opens lane 012 once project_use selected /product', async () => {
  const world = productAndCode()
  const call = { sessionId: 'session-1', cwd: '/work/shop-api' }
  await expect(tool('lane_open').run(world.ports(), call, OPEN_API)).rejects.toThrow('project_use')
  expect(await world.files.list('/product/pipeline/lanes')).toEqual([])
  await tool('project_use').run(world.ports(), call, { product: '/product' })
  expect(parse(await tool('lane_open').run(world.ports(), call, OPEN_API))).toMatchObject({ lane: 12 })
})

// A /clear gives the session a new id in the same process. Catches a selection kept by the session id, which the clear
// loses, and one kept for the machine, which a second process would take over unasked.
test('the selection of /product by session-1 holds for session-2 of process-1 and not for session-3 of process-2', async () => {
  const world = productAndCode()
  await tool('project_use').run(world.ports(), { sessionId: 'session-1', cwd: '/work' }, { product: '/product' })
  expect(parse(await tool('status').run(world.ports(), { sessionId: 'session-2', cwd: '/work' }, {}))).toMatchObject({ lanes: [] })
  const other = { ...world.ports(), process: 'process-2' }
  await expect(tool('status').run(other, { sessionId: 'session-3', cwd: '/work' }, {})).rejects.toThrow('project_use')
})

// The agent a1 works in the checkout of the code repository, which holds no records, and no product is selected.
// Catches a call of a role agent that finds its product through the folder or the selection of the session.
test('report_submit of the agent a1 in /work/shop-api lands in lane 012 of /product through its run', async () => {
  const world = productAndCode()
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(
    `${LANE}/ledger/state.yaml`,
    laneStateText(
      'stage: a\ntasks: {7: {state: running, class: design, round: 0, commits: []}}\ndispatches:\n' +
        `  012/07/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a1}\n`,
    ),
  )
  await world.store.set('run/a1', { product: '/product', ref: '012/07/implement/1' })
  const call = { sessionId: 'session-1', cwd: '/work/shop-api', agentId: 'a1' }
  await tool('report_submit').run(world.ports(), call, { status: 'done', text: 'Task 7 is done.' })
  expect(await world.files.exists(`${LANE}/tasks/07/report.md`)).toBe(true)
})

// Catches a switch of product that leaves a prepared run of the old product to a spawn that then looks for it in the
// new product, and a switch that keeps the binding to the old lane, which a switch back would revive.
test('project_use of /other is refused while lane 012 of /product, to which session-1 is bound, holds a prepared run, and drops the binding once the run ended', async () => {
  const world = productAndCode()
  productAt(world, '/other')
  world.put('/other/pipeline/project.yaml', print({ ...PROFILE, code: [] }))
  world.put(`${LANE}/lane.yaml`, 'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nworktree: /work/shop-api\n')
  const run = (state: string): string =>
    `stage: a\ntasks: {}\ndispatches:\n  012/-/read/1: {state: ${state}, role: reader, model: opus, brief: /product/b.md}\n`
  world.put(`${LANE}/ledger/state.yaml`, laneStateText(run('prepared')))
  const call = { sessionId: 'session-1', cwd: '/product' }
  await bind(world.ports(), call, PROJECT, { lane: 12 })
  await expect(tool('project_use').run(world.ports(), call, { product: '/other' })).rejects.toThrow('012/-/read/1')
  world.put(`${LANE}/ledger/state.yaml`, laneStateText(run('ended')))
  await tool('project_use').run(world.ports(), call, { product: '/other' })
  expect(await boundOf(world.ports(), call, PROJECT)).toBeUndefined()
})

// lane_close ends prepared runs alone, so it left the claim of 012/-/read/1, whose start the engine then denied, as
// starting, and a closed lane takes no write of the release. Catches a switch check that reads such a claim as a live
// run, which no call can end once the lane is closed, so that the session can never select another product.
test('project_use of /other passes while lane 012 of /product, to which session-1 is bound, is closed and holds a starting claim', async () => {
  const world = productAndCode()
  productAt(world, '/other')
  world.put('/other/pipeline/project.yaml', print({ ...PROFILE, code: [] }))
  world.put(`${LANE}/lane.yaml`, 'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nworktree: /work/shop-api\n')
  world.put(
    `${LANE}/ledger/state.yaml`,
    laneStateText(
      'stage: a\ntasks: {}\ndispatches:\n' +
        '  012/-/read/1: {state: starting, attempt: 1, role: reader, model: opus, brief: /product/b.md}\n' +
        'closed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T08:00Z}\n',
    ),
  )
  const call = { sessionId: 'session-1', cwd: '/product' }
  await bind(world.ports(), call, PROJECT, { lane: 12 })
  expect(parse(await tool('project_use').run(world.ports(), call, { product: '/other' }))).toMatchObject({ product: '/other' })
})

// A resumed session keeps its id in a new process, whose token holds no selection, and its folder /work is in no
// product. Catches a selection that then finds no product before it and drops the binding to lane 012 of the product
// that the session selects again, and a selection that drops the binding in each case.
test('project_use of /product from process-2 in /work keeps the binding of session-1 to lane 012 of /product', async () => {
  const world = productAndCode()
  const call = { sessionId: 'session-1', cwd: '/work' }
  await bind(world.ports(), call, PROJECT, { lane: 12 })
  await tool('project_use').run({ ...world.ports(), process: 'process-2' }, call, { product: '/product' })
  expect(await boundOf(world.ports(), call, PROJECT)).toEqual({ lane: 12 })
})

// The owner moved the product repository from /product to /moved/product after process-1 selected it. Catches a switch
// that first reads the runs of the old selection, which fails on the path that holds no profile now, so that the
// session can never select the new path that the refusal of each other call names.
test('project_use of /moved/product passes after /product, which process-1 selected, moved there', async () => {
  const world = productAndCode()
  const call = { sessionId: 'session-1', cwd: '/work' }
  await tool('project_use').run(world.ports(), call, { product: '/product' })
  world.folder('/moved')
  await world.host.run(['mv', '/product', '/moved/product'])
  productAt(world, '/moved/product')
  const moved = parse(await tool('project_use').run(world.ports(), call, { product: '/moved/product' }))
  expect(moved).toMatchObject({ product: '/moved/product', unchecked: '/product' })
})

// The owner moved the product repository while process-1 held lane 012. Catches a switch that keeps the note under
// /product, after which the band finds no product and each lease take of the process is refused, and a switch that
// drops the note, which leaves the held lane out of the row and out of the release at the end of the session.
test('the band of process-1 lists lane 012, which it opened at /product, after project_use of /moved/product, where /product moved', async () => {
  const world = productAndCode()
  const call = { sessionId: 'session-1', cwd: '/work' }
  await tool('project_use').run(world.ports(), call, { product: '/product' })
  await tool('lane_open').run(world.ports(), call, OPEN_API)
  world.folder('/moved')
  await world.host.run(['mv', '/product', '/moved/product'])
  productAt(world, '/moved/product')
  await tool('project_use').run(world.ports(), call, { product: '/moved/product' })
  expect((await bandOf(world.ports()))?.lanes.map(line => line.lane)).toEqual([12])
})

// The owner moved the product repository while process-1 held lane 012 and left a folder that is no git repository at
// /product. Catches a switch that reads the records of that folder, whose git fault fails each project_use with an
// error, after which each lease take of another product stays refused, and a switch that drops the note of the held
// lane there.
test('the band of process-1 lists lane 012 after project_use of /moved/product, where /product moved and left a folder outside git', async () => {
  const world = productAndCode()
  const call = { sessionId: 'session-1', cwd: '/work' }
  await tool('project_use').run(world.ports(), call, { product: '/product' })
  await tool('lane_open').run(world.ports(), call, OPEN_API)
  world.folder('/moved')
  await world.host.run(['mv', '/product', '/moved/product'])
  productAt(world, '/moved/product')
  world.folder('/product')
  // Longer than the leads of productAt, which productAndCode scripted for /product, so these answer first.
  const outside = { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository: /product\n' }
  world.script(['git', '-C', '/product', 'rev-parse', '--path-format=absolute'], outside)
  world.script(['git', '-C', '/product', 'worktree', 'list', '--porcelain'], outside)
  world.script(['git', '-C', '/product', 'for-each-ref'], outside)
  await tool('project_use').run(world.ports(), call, { product: '/moved/product' })
  expect((await bandOf(world.ports()))?.lanes.map(line => line.lane)).toEqual([12])
})
