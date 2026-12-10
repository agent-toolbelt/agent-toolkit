import { expect, test } from 'claude-code/testing'
import type { Ran } from '../hooks/core/ports'
import { Refusal } from '../hooks/core/refusal'
import { seatCommands } from '../hooks/core/seats'
import { useProduct } from '../hooks/core/selection'
import type { SeatRow } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { type Script, World } from './support/fakes'
import { whileWaiting } from './support/lock'
import { productAt } from './support/product'
import { PROFILE as BASE } from './support/profile'
import { laneStateText } from './support/records'

const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
const POINT_1 = `${LANE}/reviews/point-1`
const WORKTREE = '/work/shop-api/.claude/worktrees/batch-15-api'
const CODE = [
  { name: 'api', path: '/work/shop-api', branch: 'main', worktrees: '/work/shop-api.worktrees', setup: [], resume: [] },
]
// The launcher proxy and the effort xhigh of the one row reach each command of a seat.
const ONE_ROW: SeatRow[] = [{ name: 'main', launcher: 'proxy', effort: 'xhigh' }]
// The row first runs both templates on a model of its own, and the row second runs the adversarial template alone.
const TWO_ROWS: SeatRow[] = [
  { name: 'first', launcher: 'proxy', effort: 'max', model: 'model-a[1m]' },
  { name: 'second', launcher: 'proxy', effort: 'xhigh', templates: ['adversarial'] },
]
const RUN = 'bash /plugin/seats/run-seat.sh'
const REGULAR_BLOCK = `${POINT_1}/point1-regular-seat.md`
const ADVERSARIAL_BLOCK = `${POINT_1}/point1-adversarial-seat.md`
const PRODUCT_HEAD = 'c0ffee1c0ffee1c0ffee1c0ffee1c0ffee1c0ffe'

function headIs(commit: string): Ran {
  return { exitCode: 0, stdout: `${commit}\n`, stderr: '' }
}

/**
 * Lane 012 with its spec and plan in a product repository whose HEAD answers `head` and whose git status shows a change
 * of the lane folder, so that the commit of point 1 runs.
 */
async function laneAtPointOne(seats: SeatRow[] = ONE_ROW, head: Script = headIs(PRODUCT_HEAD)): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.script(['git', '-C', '/product', 'rev-parse', 'HEAD'], head)
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'status'], {
    exitCode: 0,
    stdout: 'M  pipeline/lanes/012-batch-15-api/ledger/state.yaml\n',
    stderr: '',
  })
  world.script(['git', '-C', WORKTREE, 'rev-parse'], { exitCode: 0, stdout: 'd8da15bc7e\n', stderr: '' })
  world.script(['git', '-C', WORKTREE, 'rev-parse', '--path-format=absolute', '--git-common-dir'], {
    exitCode: 0,
    stdout: '/work/shop-api/.git\n',
    stderr: '',
  })
  world.put('/product/pipeline/project.yaml', print({ ...BASE, code: CODE, seats }))
  world.put(`${LANE}/lane.yaml`, `lane: 12\nname: batch-15-api\nkind: plan\nbase: 7652c3e\nworktree: ${WORKTREE}\n`)
  world.put(`${LANE}/ledger/state.yaml`, laneStateText('stage: b\ntasks: {}\n'))
  world.put(`${LANE}/spec.md`, '# Spec\n')
  world.put(`${LANE}/plan.md`, '# Plan\n')
  return world
}

// Catches blocks that name no commit, so that each seat reads the spec and the plan as they stand when it runs.
test('seat_commands at point 1 commits lane 012 and writes blocks of its spec and plan at the product commit', async () => {
  const world = await laneAtPointOne()
  const committed: string[][] = []
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'commit'], argv => {
    committed.push(argv.slice(argv.indexOf('--') + 1))
    return { exitCode: 0, stdout: '', stderr: '' }
  })
  await seatCommands(world.ports(), CALL, { lane: 12, point: 1 })
  expect(committed).toEqual([['pipeline/lanes/012-batch-15-api']])
  expect((await world.files.read(REGULAR_BLOCK)).split('\n')).toEqual(
    expect.arrayContaining([
      `Repository: ${WORKTREE}`,
      'Product: /product',
      `Commit: ${PRODUCT_HEAD}`,
      'Documents: pipeline/lanes/012-batch-15-api/spec.md pipeline/lanes/012-batch-15-api/plan.md',
    ]),
  )
})

// Product and code share one repository, so the worktree of lane 012 lies inside the main checkout /product. Catches a
// block that names /product as the product, which run-seat.sh adds as a folder of the seat with the uncommitted and
// ignored files of each worktree in it.
test('seat_commands at point 1 names the worktree of lane 012 as the product while it shares the git folder of /product', async () => {
  const shared = '/product/.claude/worktrees/batch-15-api'
  const world = await laneAtPointOne()
  const code = [{ name: 'api', path: '.', branch: 'main', worktrees: '.claude/worktrees', setup: [], resume: [] }]
  world.put('/product/pipeline/project.yaml', print({ ...BASE, code, seats: ONE_ROW }))
  world.put(`${LANE}/lane.yaml`, `lane: 12\nname: batch-15-api\nkind: plan\nbase: 7652c3e\nworktree: ${shared}\n`)
  world.script(['git', '-C', shared, 'rev-parse'], { exitCode: 0, stdout: 'd8da15bc7e\n', stderr: '' })
  world.script(['git', '-C', shared, 'rev-parse', '--path-format=absolute', '--git-common-dir'], {
    exitCode: 0,
    stdout: '/product/.git\n',
    stderr: '',
  })
  await seatCommands(world.ports(), CALL, { lane: 12, point: 1 })
  expect((await world.files.read(REGULAR_BLOCK)).split('\n')).toContain(`Product: ${shared}`)
})

// The checkout of the records is /shop records, whose space run-seat.sh refuses on a Product: line, and the worktree of
// lane 012 shares its git folder, so the blocks name the worktree as the product. Catches a check of the path of the
// records that refuses a call whose blocks never name that path.
test('seat_commands point 1 passes a records checkout with a space when the lane worktree shares its git folder', async () => {
  const records = '/shop records'
  const lane = `${records}/pipeline/lanes/012-batch-15-api`
  const worktree = '/work/batch-15-api'
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world, records)
  world.script(['git', '-C', records, 'rev-parse', 'HEAD'], headIs(PRODUCT_HEAD))
  world.script(['git', '-C', records, '--literal-pathspecs', 'status'], {
    exitCode: 0,
    stdout: 'M  pipeline/lanes/012-batch-15-api/ledger/state.yaml\n',
    stderr: '',
  })
  world.script(['git', '-C', worktree, 'rev-parse'], { exitCode: 0, stdout: 'd8da15bc7e\n', stderr: '' })
  world.script(['git', '-C', worktree, 'rev-parse', '--path-format=absolute', '--git-common-dir'], {
    exitCode: 0,
    stdout: `${records}/.git\n`,
    stderr: '',
  })
  const code = [{ name: 'api', path: '.', branch: 'main', worktrees: '.claude/worktrees', setup: [], resume: [] }]
  world.put(`${records}/pipeline/project.yaml`, print({ ...BASE, code, seats: ONE_ROW }))
  world.put(`${lane}/lane.yaml`, `lane: 12\nname: batch-15-api\nkind: plan\nbase: 7652c3e\nworktree: ${worktree}\n`)
  world.put(`${lane}/ledger/state.yaml`, laneStateText('stage: b\ntasks: {}\n'))
  world.put(`${lane}/spec.md`, '# Spec\n')
  world.put(`${lane}/plan.md`, '# Plan\n')
  await seatCommands(world.ports(), { sessionId: 'session-1', cwd: records }, { lane: 12, point: 1 })
  expect((await world.files.read(`${lane}/reviews/point-1/point1-regular-seat.md`)).split('\n')).toContain(
    `Product: ${worktree}`,
  )
})

// A seat of point 1 failed, and the lane folder moved on to a later commit. Catches a new run of the seat that reads
// the documents at a later commit than the seats that it joins.
test('seat_commands at point 1 keeps the commit abc1234 of the earlier blocks once a seat of review-point-1 is on record, while HEAD of /product moved on', async () => {
  const world = await laneAtPointOne(ONE_ROW, headIs('def5678def5678def5678def5678def5678def56'))
  const failed = '{at: 2026-11-17T08:00Z, kind: seat, name: regular-main, result: failed-run, stage: review-point-1}'
  world.put(`${LANE}/ledger/state.yaml`, laneStateText(`stage: tasks\ntasks: {}\nchecks:\n  - ${failed}\n`))
  world.put(REGULAR_BLOCK, `Repository: ${WORKTREE}\nCommit: abc1234\n`)
  await seatCommands(world.ports(), CALL, { lane: 12, point: 1, seats: 'regular' })
  expect((await world.files.read(REGULAR_BLOCK)).split('\n')).toContain('Commit: abc1234')
})

// Another call commits to /product as soon as the commit of lane 012 releases the lock. Catches blocks that read HEAD
// after the release, which name the commit of that call and so documents that the commit of the lane did not hold.
test('seat_commands at point 1 names the commit that HEAD of /product held under the lock of the commit of lane 012', async () => {
  const held = (): Ran => ({
    exitCode: 0,
    stdout: world.stat('/product/.git/pipeline.lock') === undefined ? 'def5678def5678def5678def5678def5678def56\n' : `${PRODUCT_HEAD}\n`,
    stderr: '',
  })
  const world = await laneAtPointOne(ONE_ROW, held)
  await seatCommands(world.ports(), CALL, { lane: 12, point: 1 })
  expect((await world.files.read(REGULAR_BLOCK)).split('\n')).toContain(`Commit: ${PRODUCT_HEAD}`)
})

// plan.md matches an ignore rule of the product repository, so the commit of the lane folder leaves it out. Catches
// blocks that name a document that their commit lacks, which each seat then fails to read.
test('seat_commands at point 1 refuses with plan.md named and writes no block while the commit of lane 012 lacks it', async () => {
  const world = await laneAtPointOne()
  world.script(['git', '-C', '/product', 'cat-file'], argv => ({
    exitCode: argv.some(arg => arg.endsWith(':pipeline/lanes/012-batch-15-api/plan.md')) ? 1 : 0,
    stdout: '',
    stderr: '',
  }))
  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1 })).rejects.toThrow(
    'pipeline/lanes/012-batch-15-api/plan.md',
  )
  expect(await world.files.exists(REGULAR_BLOCK)).toBe(false)
})

// plan.md of lane 012 is a symbolic link to a file elsewhere, which plan_check follows and git show prints as the text
// of the link. Catches blocks that send each seat to read a path in place of the plan that plan_check passed.
test('seat_commands point 1 refuses a plan.md that the commit holds as a symlink and writes no block', async () => {
  const world = await laneAtPointOne()
  world.script(['git', '-C', '/product', 'ls-tree'], argv => {
    const path = argv[argv.length - 1] ?? ''
    const mode = path.endsWith('/plan.md') ? '120000' : '100644'
    return { exitCode: 0, stdout: `${mode} blob 4b825dc642cb6eb9a060e54bf8d69288fbee4904\t${path}\n`, stderr: '' }
  })
  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1 })).rejects.toThrow(
    'pipeline/lanes/012-batch-15-api/plan.md',
  )
  expect(await world.files.exists(REGULAR_BLOCK)).toBe(false)
})

// The seats of a point run side by side, so each needs a report file of its own, and the model of a row holds square
// brackets, which a shell reads as a pattern outside quotes.
test('seat_commands answers a run per template of each row with its own report, its effort and its model in quotes', async () => {
  const world = await laneAtPointOne(TWO_ROWS)

  expect(parse(await seatCommands(world.ports(), CALL, { lane: 12, point: 1 }))).toEqual({
    seats: ['regular-first', 'adversarial-first', 'adversarial-second'],
    commands: [
      `${RUN} proxy regular max ${REGULAR_BLOCK} ${POINT_1}/regular-first.md 'model-a[1m]'`,
      `${RUN} proxy adversarial max ${ADVERSARIAL_BLOCK} ${POINT_1}/adversarial-first.md 'model-a[1m]'`,
      `${RUN} proxy adversarial xhigh ${ADVERSARIAL_BLOCK} ${POINT_1}/adversarial-second.md`,
    ],
  })
})

// The new run of one failed seat must not start the seats of the other rows again, each of which takes hours.
test('seat_commands with the row second answers its one seat and refuses the row third, which the matrix lacks', async () => {
  const world = await laneAtPointOne(TWO_ROWS)
  const call = { lane: 12, point: 1, seats: 'adversarial' }

  expect(parse(await seatCommands(world.ports(), CALL, { ...call, rows: ['second'] }))).toEqual({
    seats: ['adversarial-second'],
    commands: [`${RUN} proxy adversarial xhigh ${ADVERSARIAL_BLOCK} ${POINT_1}/adversarial-second.md`],
  })
  await expect(seatCommands(world.ports(), CALL, { ...call, rows: ['third'] })).rejects.toThrow('holds no row third')
})

// An answer with no command would read as a review point with nothing to wait for.
test('seat_commands refuses the template regular for the row second, which runs the adversarial template alone', async () => {
  const world = await laneAtPointOne(TWO_ROWS)
  const call = { lane: 12, point: 1, seats: 'regular', rows: ['second'] }

  await expect(seatCommands(world.ports(), CALL, call)).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.list(POINT_1)).toEqual([])
})

// The runner of a seat fails on a launcher that is not installed only when it starts, after the call wrote its blocks.
test('seat_commands at point 1 refuses a launcher that is not installed and writes no block', async () => {
  const world = await laneAtPointOne()
  const line = 'No seat launcher proxy is installed: /home/me/.claude/seat-launchers/proxy is no executable file.'
  world.script(['bash', '/plugin/seats/find-launcher.sh', 'proxy'], { exitCode: 2, stdout: '', stderr: `${line}\n` })

  const refused = await seatCommands(world.ports(), CALL, { lane: 12, point: 1 }).catch((error: unknown) => error)

  expect(refused).toBeInstanceOf(Refusal)
  expect((refused as Refusal).reason).toBe(line)
  expect(await world.files.list(POINT_1)).toEqual([])
})

// The owner orders the new run of a failed seat on another launcher than its row names, here because the one of the
// row is gone. So the tool asks for the launcher of the call alone, and the model of the row stays behind, since the
// other launcher need not serve it.
test('seat_commands takes the launcher spare of the call in place of the launcher proxy and the model of the row', async () => {
  const world = await laneAtPointOne(TWO_ROWS)
  world.script(['bash', '/plugin/seats/find-launcher.sh', 'proxy'], { exitCode: 2, stdout: '', stderr: 'gone\n' })
  const call = { lane: 12, point: 1, seats: 'regular', rows: ['first'], launcher: 'spare' }

  expect(parse(await seatCommands(world.ports(), CALL, call))).toEqual({
    seats: ['regular-first'],
    commands: [`${RUN} spare regular max ${REGULAR_BLOCK} ${POINT_1}/regular-first.md`],
  })
  expect(parse(await seatCommands(world.ports(), CALL, { ...call, model: 'model-b' }))).toMatchObject({
    commands: [`${RUN} spare regular max ${REGULAR_BLOCK} ${POINT_1}/regular-first.md model-b`],
  })
})

// Catches a model of the call that reaches the launcher as a flag.
test('seat_commands refuses the model --some-flag of the call and writes no block', async () => {
  const world = await laneAtPointOne()
  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1, model: '--some-flag' })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.list(POINT_1)).toEqual([])
})

// Catches a working tree review that needs a base it ignores, or that writes HEAD while the call named another base.
test('seat_commands of a working tree takes no base or the base HEAD, and refuses the base main', async () => {
  const ports = (await laneAtPointOne()).ports()
  const tree = { repo: '/work/shop-api', head: 'working-tree' }
  expect(parse(await seatCommands(ports, CALL, tree))).toMatchObject({ seats: ['regular-main', 'adversarial-main'] })
  expect(parse(await seatCommands(ports, CALL, { ...tree, base: 'HEAD' }))).toMatchObject({ seats: ['regular-main', 'adversarial-main'] })
  await expect(seatCommands(ports, CALL, { ...tree, base: 'main' })).rejects.toBeInstanceOf(Refusal)
})

// Catches a relative repo that reaches the Repository: line of a block, which run-seat.sh refuses hours later or which
// names another folder from the folder of the report, where the seat starts.
test('seat_commands refuses the relative repo shop-api of a working tree review and writes no block', async () => {
  const world = await laneAtPointOne()

  await expect(seatCommands(world.ports(), CALL, { repo: 'shop-api', head: 'working-tree' })).rejects.toThrow(
    'The repo shop-api is no path that starts with /',
  )
  expect(await world.files.exists('/product/pipeline/scratch/reviews')).toBe(false)
})

// Catches a check of the leading slash alone, which lets a space split the allow rules that hold the path unquoted.
test('seat_commands refuses the repo /work/shop api with a space and writes no block', async () => {
  const world = await laneAtPointOne()

  await expect(seatCommands(world.ports(), CALL, { repo: '/work/shop api', head: 'working-tree' })).rejects.toThrow(
    'The repo /work/shop api is no path that starts with /',
  )
  expect(await world.files.exists('/product/pipeline/scratch/reviews')).toBe(false)
})

// Catches blocks of point 1 written for commands that run-seat.sh refuses.
test('seat_commands at point 1 refuses lane 012 in the worktree /work/shop api and writes no block', async () => {
  const spaced = '/work/shop api'
  const world = await laneAtPointOne()
  world.put(`${LANE}/lane.yaml`, `lane: 12\nname: batch-15-api\nkind: plan\nbase: 7652c3e\nworktree: ${spaced}\n`)

  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1 })).rejects.toThrow(`The worktree ${spaced}`)
  expect(await world.files.list(POINT_1)).toEqual([])
})

test('seat_commands at point 1 refuses a closed lane with no block written and prints the runs once it is open', async () => {
  const world = await laneAtPointOne()
  world.put(
    `${LANE}/ledger/state.yaml`,
    laneStateText('stage: b\ntasks: {}\nclosed: {at: 2026-11-17T08:00Z, landed: 9f1c2d3e4b5a}\n'),
  )

  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1 })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.list(POINT_1)).toEqual([])
  world.put(`${LANE}/ledger/state.yaml`, laneStateText('stage: b\ntasks: {}\n'))
  expect(parse(await seatCommands(world.ports(), CALL, { lane: 12, point: 1 }))).toMatchObject({
    commands: [expect.stringContaining('regular'), expect.stringContaining('adversarial')],
  })
})

// The blocks of the first run of point 2 hold the head abc1234, and the seat adversarial-main of that run failed.
// Catches a new run of the failed seat that resolves HEAD again, reviews a later revision than the seats it joins,
// and rewrites their blocks.
test('seat_commands at point 2 answers the blocks at HEAD before a seat of branch-review is on record and at the head abc1234 of the earlier blocks after', async () => {
  const world = await laneAtPointOne()
  const POINT_2 = `${LANE}/reviews/point-2`
  world.put(`${POINT_2}/point2-regular-seat.md`, `Repository: ${WORKTREE}\nBase ref: 7652c3e\nMerge-base: 7652c3e\nHead: abc1234\n`)
  const retry = { lane: 12, point: 2, seats: 'adversarial', rows: ['main'] }
  const blocksOf = async (): Promise<string | undefined> =>
    (parse(await seatCommands(world.ports(), CALL, retry)) as { commands: string[] }).commands[0]

  expect(await blocksOf()).toBe(`bash /plugin/seats/make-seat-blocks.sh ${WORKTREE} 7652c3e HEAD ${POINT_2} point2`)
  world.put(
    `${LANE}/ledger/state.yaml`,
    laneStateText(
      'stage: branch-review\ntasks: {}\nchecks:\n  - {at: 2026-11-17T08:00Z, kind: seat, name: adversarial-main, result: failed-run, stage: branch-review}\n',
    ),
  )
  expect(await blocksOf()).toBe(`bash /plugin/seats/make-seat-blocks.sh ${WORKTREE} 7652c3e abc1234 ${POINT_2} point2`)
})

// A profile_set of another session renames the row main to spare while the call waits for the lock. Catches seats from
// the profile that the call read before the lock, whose names check_record then finds in no row of the matrix.
test('seat_commands behind a profile_set that renames the seat row answers the new row', async () => {
  const world = await laneAtPointOne()
  const renamed = [{ ...ONE_ROW[0], name: 'spare' }]
  const ports = whileWaiting(world, () => {
    world.put('/product/pipeline/project.yaml', print({ ...BASE, code: CODE, seats: renamed }))
  })
  expect(parse(await seatCommands(ports, CALL, { lane: 12, point: 2 }))).toMatchObject({
    seats: ['regular-spare', 'adversarial-spare'],
  })
})

// process-1 selected /product, whose checkout then lost its profile, as after a move of the product repository.
// Catches a review of a range or of a working tree that turns the refusal of the stale selection into a fault, or into
// another refusal, either of which drops the step of project_use from the answer.
test('seat_commands of a range and of a working tree is refused with the step of project_use once the selected /product holds no profile', async () => {
  const world = await laneAtPointOne()
  await useProduct(world.ports(), CALL, { product: '/product' })
  await world.host.run(['rm', '-f', '/product/pipeline/project.yaml'])
  const range = { repo: '/work/shop-api', base: '7652c3e', head: 'HEAD' }
  await expect(seatCommands(world.ports(), CALL, range)).rejects.toThrow('project_use')
  await expect(seatCommands(world.ports(), CALL, { repo: '/work/shop-api', head: 'working-tree' })).rejects.toThrow(
    'project_use',
  )
})

// Two sessions start a range review in the same minute, and the seats of each write reports of the same names.
test('two range reviews that start in one minute get a folder each', async () => {
  const ports = (await laneAtPointOne()).ports()
  const range = { repo: '/work/shop-api', base: '7652c3e', head: 'HEAD' }
  const folderOf = (answer: string): string | undefined =>
    (parse(answer) as { commands: string[] }).commands[0]?.split(' ')[5]

  const answers = await Promise.all([seatCommands(ports, CALL, range), seatCommands(ports, CALL, range)])

  const folders = answers.map(folderOf)
  expect(folders[0]).toStartWith('/product/pipeline/scratch/reviews/')
  expect(folders[1]).not.toBe(folders[0])
})
