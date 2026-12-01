import { expect, test } from 'claude-code/testing'
import { Refusal } from '../hooks/core/refusal'
import { seatCommands } from '../hooks/core/seats'
import type { SeatRow } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { PROFILE as BASE } from './support/profile'

const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
const POINT_1 = `${LANE}/reviews/point-1`
const WORKTREE = '/work/shop-api/.claude/worktrees/batch-15-api'
const CODE = [{ name: 'api', path: '/work/shop-api', branch: 'main', sources: ['src'], chunks: [] }]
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

/** Lane 012 with its spec and plan, whose worktree answers `status` to the git status of the copies. */
async function laneAtPointOne(status: string, seats: SeatRow[] = ONE_ROW): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.script(['git', '-C', WORKTREE, 'rev-parse'], { exitCode: 0, stdout: 'd8da15bc7e\n', stderr: '' })
  world.script(['git', '-C', WORKTREE, 'status', '--porcelain', '--untracked-files=all', '--', 'pipeline-review'], {
    exitCode: 0,
    stdout: status,
    stderr: '',
  })
  await world.store.set('projects', { '/product/.git': '/product' })
  world.put('/product/pipeline/project.yaml', print({ ...BASE, code: CODE, seats }))
  world.put(`${LANE}/lane.yaml`, `lane: 12\nname: batch-15-api\nkind: plan\nbase: 7652c3e\nworktree: ${WORKTREE}\n`)
  world.put(`${LANE}/ledger/state.yaml`, 'stage: b\ntasks: {}\n')
  world.put(`${LANE}/spec.md`, '# Spec\n')
  world.put(`${LANE}/plan.md`, '# Plan\n')
  return world
}

const UNTRACKED = '?? pipeline-review/plan.md\n?? pipeline-review/spec.md\n'

// An ignore rule that hides pipeline-review/ in the worktree gives a seat a working tree diff without the spec and the
// plan.
test('seat_commands at point 1 refuses copies that git status leaves out and prints both runs for two untracked', async () => {
  const hidden = await laneAtPointOne('?? pipeline-review/spec.md\n')
  const shown = await laneAtPointOne(UNTRACKED)

  await expect(seatCommands(hidden.ports(), CALL, { lane: 12, point: 1 })).rejects.toBeInstanceOf(Refusal)
  expect(parse(await seatCommands(shown.ports(), CALL, { lane: 12, point: 1 }))).toEqual({
    seats: ['regular-main', 'adversarial-main'],
    commands: [
      `${RUN} proxy regular xhigh ${REGULAR_BLOCK} ${POINT_1}/regular-main.md`,
      `${RUN} proxy adversarial xhigh ${ADVERSARIAL_BLOCK} ${POINT_1}/adversarial-main.md`,
    ],
  })
})

// The seats of a point run side by side, so each needs a report file of its own, and the model of a row holds square
// brackets, which a shell reads as a pattern outside quotes.
test('seat_commands answers a run per template of each row with its own report, its effort and its model in quotes', async () => {
  const world = await laneAtPointOne(UNTRACKED, TWO_ROWS)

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
  const world = await laneAtPointOne(UNTRACKED, TWO_ROWS)
  const call = { lane: 12, point: 1, seats: 'adversarial' }

  expect(parse(await seatCommands(world.ports(), CALL, { ...call, rows: ['second'] }))).toEqual({
    seats: ['adversarial-second'],
    commands: [`${RUN} proxy adversarial xhigh ${ADVERSARIAL_BLOCK} ${POINT_1}/adversarial-second.md`],
  })
  await expect(seatCommands(world.ports(), CALL, { ...call, rows: ['third'] })).rejects.toBeInstanceOf(Refusal)
})

// An answer with no command would read as a review point with nothing to wait for.
test('seat_commands refuses the template regular for the row second, which runs the adversarial template alone', async () => {
  const world = await laneAtPointOne(UNTRACKED, TWO_ROWS)
  const call = { lane: 12, point: 1, seats: 'regular', rows: ['second'] }

  await expect(seatCommands(world.ports(), CALL, call)).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.exists(`${WORKTREE}/pipeline-review/spec.md`)).toBe(false)
})

// The runner of a seat fails on a launcher that is not installed only when it starts, after the copies are made.
test('seat_commands at point 1 refuses a launcher that is not installed and copies nothing', async () => {
  const world = await laneAtPointOne(UNTRACKED)
  const line = 'No seat launcher proxy is installed: /home/me/.claude/seat-launchers/proxy is no executable file.'
  world.script(['bash', '/plugin/seats/find-launcher.sh', 'proxy'], { exitCode: 2, stdout: '', stderr: `${line}\n` })

  const refused = await seatCommands(world.ports(), CALL, { lane: 12, point: 1 }).catch((error: unknown) => error)

  expect(refused).toBeInstanceOf(Refusal)
  expect((refused as Refusal).reason).toBe(line)
  expect(await world.files.exists(`${WORKTREE}/pipeline-review/spec.md`)).toBe(false)
})

// The owner orders the new run of a failed seat on another launcher than its row names, here because the one of the
// row is gone. So the tool asks for the launcher of the call alone, and the model of the row stays behind, since the
// other launcher need not serve it.
test('seat_commands takes the launcher spare of the call in place of the launcher proxy and the model of the row', async () => {
  const world = await laneAtPointOne(UNTRACKED, TWO_ROWS)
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
test('seat_commands refuses the model --some-flag of the call and copies nothing', async () => {
  const world = await laneAtPointOne(UNTRACKED)
  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1, model: '--some-flag' })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.exists(`${WORKTREE}/pipeline-review/spec.md`)).toBe(false)
})

// Catches a working tree review that needs a base it ignores, or that writes HEAD while the call named another base.
test('seat_commands of a working tree takes no base or the base HEAD, and refuses the base main', async () => {
  const ports = (await laneAtPointOne('')).ports()
  const tree = { repo: '/work/shop-api', head: 'working-tree' }
  expect(parse(await seatCommands(ports, CALL, tree))).toMatchObject({ seats: ['regular-main', 'adversarial-main'] })
  expect(parse(await seatCommands(ports, CALL, { ...tree, base: 'HEAD' }))).toMatchObject({ seats: ['regular-main', 'adversarial-main'] })
  await expect(seatCommands(ports, CALL, { ...tree, base: 'main' })).rejects.toBeInstanceOf(Refusal)
})

// Catches a relative repo that reaches the Repository: line of a block, which run-seat.sh refuses hours later or which
// names another folder from the folder of the report, where the seat starts.
test('seat_commands refuses the relative repo shop-api of a working tree review and writes no block', async () => {
  const world = await laneAtPointOne('')

  await expect(seatCommands(world.ports(), CALL, { repo: 'shop-api', head: 'working-tree' })).rejects.toThrow(
    'The repo shop-api is no path that starts with /',
  )
  expect(await world.files.exists('/product/pipeline/scratch/reviews')).toBe(false)
})

// Catches a check of the leading slash alone, which lets a space split the allow rules that hold the path unquoted.
test('seat_commands refuses the repo /work/shop api with a space and writes no block', async () => {
  const world = await laneAtPointOne('')

  await expect(seatCommands(world.ports(), CALL, { repo: '/work/shop api', head: 'working-tree' })).rejects.toThrow(
    'The repo /work/shop api is no path that starts with /',
  )
  expect(await world.files.exists('/product/pipeline/scratch/reviews')).toBe(false)
})

// Git status shows both copies, so the space in the worktree is the one fault. Catches point-1 copies written into the
// owner's checkout for commands that run-seat.sh refuses.
test('seat_commands at point 1 refuses lane 012 in the worktree /work/shop api and copies nothing into it', async () => {
  const spaced = '/work/shop api'
  const world = await laneAtPointOne(UNTRACKED)
  world.put(`${LANE}/lane.yaml`, `lane: 12\nname: batch-15-api\nkind: plan\nbase: 7652c3e\nworktree: ${spaced}\n`)
  world.script(['git', '-C', spaced, 'status', '--porcelain', '--untracked-files=all', '--', 'pipeline-review'], {
    exitCode: 0,
    stdout: UNTRACKED,
    stderr: '',
  })

  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1 })).rejects.toThrow(`The worktree ${spaced}`)
  expect(await world.files.exists(`${spaced}/pipeline-review`)).toBe(false)
})

test('seat_commands at point 1 refuses a closed lane with no copy in its worktree and prints the runs once it is open', async () => {
  const world = await laneAtPointOne(UNTRACKED)
  world.put(`${LANE}/ledger/state.yaml`, 'stage: b\ntasks: {}\nclosed: {at: 2026-11-17T08:00Z, landed: 9f1c2d3e4b5a}\n')

  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1 })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.exists(`${WORKTREE}/pipeline-review/spec.md`)).toBe(false)
  world.put(`${LANE}/ledger/state.yaml`, 'stage: b\ntasks: {}\n')
  expect(parse(await seatCommands(world.ports(), CALL, { lane: 12, point: 1 }))).toMatchObject({
    commands: [expect.stringContaining('regular'), expect.stringContaining('adversarial')],
  })
})

// The blocks of the first run of point 2 hold the head abc1234, and the seat adversarial-main of that run failed.
// Catches a new run of the failed seat that resolves HEAD again, reviews a later revision than the seats it joins,
// and rewrites their blocks.
test('seat_commands at point 2 answers the blocks at HEAD before a seat of branch-review is on record and at the head abc1234 of the earlier blocks after', async () => {
  const world = await laneAtPointOne('')
  const POINT_2 = `${LANE}/reviews/point-2`
  world.put(`${POINT_2}/point2-regular-seat.md`, `Repository: ${WORKTREE}\nBase ref: 7652c3e\nMerge-base: 7652c3e\nHead: abc1234\n`)
  const retry = { lane: 12, point: 2, seats: 'adversarial', rows: ['main'] }
  const blocksOf = async (): Promise<string | undefined> =>
    (parse(await seatCommands(world.ports(), CALL, retry)) as { commands: string[] }).commands[0]

  expect(await blocksOf()).toBe(`bash /plugin/seats/make-seat-blocks.sh ${WORKTREE} 7652c3e HEAD ${POINT_2} point2`)
  world.put(
    `${LANE}/ledger/state.yaml`,
    'stage: branch-review\ntasks: {}\nchecks:\n  - {at: 2026-11-17T08:00Z, kind: seat, name: adversarial-main, result: failed-run, stage: branch-review}\n',
  )
  expect(await blocksOf()).toBe(`bash /plugin/seats/make-seat-blocks.sh ${WORKTREE} 7652c3e abc1234 ${POINT_2} point2`)
})

// Two sessions start a range review in the same minute, and the seats of each write reports of the same names.
test('two range reviews that start in one minute get a folder each', async () => {
  const ports = (await laneAtPointOne('')).ports()
  const range = { repo: '/work/shop-api', base: '7652c3e', head: 'HEAD' }
  const folderOf = (answer: string): string | undefined =>
    (parse(answer) as { commands: string[] }).commands[0]?.split(' ')[5]

  const answers = await Promise.all([seatCommands(ports, CALL, range), seatCommands(ports, CALL, range)])

  const folders = answers.map(folderOf)
  expect(folders[0]).toStartWith('/product/pipeline/scratch/reviews/')
  expect(folders[1]).not.toBe(folders[0])
})

// The worktree is the owner's code checkout, where a copy would overwrite a tracked file and its uncommitted edits.
test('seat_commands at point 1 refuses a worktree that tracks pipeline-review/spec.md and leaves the file as it was', async () => {
  const world = await laneAtPointOne(' M pipeline-review/spec.md\n?? pipeline-review/plan.md\n')
  world.script(['git', '-C', WORKTREE, 'ls-files'], { exitCode: 0, stdout: 'pipeline-review/spec.md\n', stderr: '' })
  world.put(`${WORKTREE}/pipeline-review/spec.md`, '# Owner edit\n')

  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1 })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.read(`${WORKTREE}/pipeline-review/spec.md`)).toBe('# Owner edit\n')
})
