import { expect, test } from 'claude-code/testing'
import { Refusal } from '../hooks/core/refusal'
import { seatCommands } from '../hooks/core/seats'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { PROFILE as BASE } from './support/profile'

const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
const POINT_1 = `${LANE}/reviews/point-1`
const WORKTREE = '/work/shop-api/.claude/worktrees/batch-15-api'
// The launcher proxy and the effort xhigh of the profile reach each command of a seat.
const CODE = [{ name: 'api', path: '/work/shop-api', branch: 'main', sources: ['src'], chunks: [] }]
const PROFILE = print({ ...BASE, code: CODE, seats: { launcher: 'proxy', effort: 'xhigh' } })

/** Lane 012 with its spec and plan, whose worktree answers `status` to the git status of the copies. */
async function laneAtPointOne(status: string): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.script(['git', '-C', WORKTREE, 'rev-parse'], { exitCode: 0, stdout: 'd8da15bc7e\n', stderr: '' })
  world.script(['git', '-C', WORKTREE, 'status', '--porcelain', '--untracked-files=all', '--', 'pipeline-review'], {
    exitCode: 0,
    stdout: status,
    stderr: '',
  })
  await world.store.set('projects', { '/product/.git': '/product' })
  world.put('/product/pipeline/project.yaml', PROFILE)
  world.put(`${LANE}/lane.yaml`, `lane: 12\nname: batch-15-api\nkind: plan\nbase: 7652c3e\nworktree: ${WORKTREE}\n`)
  world.put(`${LANE}/ledger/state.yaml`, 'stage: b\ntasks: {}\n')
  world.put(`${LANE}/spec.md`, '# Spec\n')
  world.put(`${LANE}/plan.md`, '# Plan\n')
  return world
}

// An ignore rule that hides pipeline-review/ in the worktree gives a seat a working tree diff without the spec and the
// plan.
test('seat_commands at point 1 refuses copies that git status leaves out and prints both runs for two untracked', async () => {
  const hidden = await laneAtPointOne('?? pipeline-review/spec.md\n')
  const shown = await laneAtPointOne('?? pipeline-review/plan.md\n?? pipeline-review/spec.md\n')

  await expect(seatCommands(hidden.ports(), CALL, { lane: 12, point: 1 })).rejects.toBeInstanceOf(Refusal)
  expect(parse(await seatCommands(shown.ports(), CALL, { lane: 12, point: 1 }))).toEqual({
    commands: [
      `bash /plugin/seats/run-seat.sh proxy regular xhigh ${POINT_1}/point1-regular-seat.md ${POINT_1}/regular.md`,
      `bash /plugin/seats/run-seat.sh proxy adversarial xhigh ${POINT_1}/point1-adversarial-seat.md ${POINT_1}/adversarial.md`,
    ],
  })
})

// The runner of a seat fails on a launcher that is not installed only when it starts, after the copies are made.
test('seat_commands at point 1 refuses a launcher that is not installed and copies nothing', async () => {
  const world = await laneAtPointOne('?? pipeline-review/plan.md\n?? pipeline-review/spec.md\n')
  const line = 'No seat launcher proxy is installed: /home/me/.claude/seat-launchers/proxy is no executable file.'
  world.script(['bash', '/plugin/seats/find-launcher.sh', 'proxy'], { exitCode: 2, stdout: '', stderr: `${line}\n` })

  const refused = await seatCommands(world.ports(), CALL, { lane: 12, point: 1 }).catch((error: unknown) => error)

  expect(refused).toBeInstanceOf(Refusal)
  expect((refused as Refusal).reason).toBe(line)
  expect(await world.files.exists(`${WORKTREE}/pipeline-review/spec.md`)).toBe(false)
})

// The owner orders the new run of a failed seat on another launcher than the profile names, here because the one of
// the profile is gone. So the tool asks for the launcher of the call alone.
test('seat_commands takes the launcher spare of the call in place of the launcher proxy of the profile', async () => {
  const world = await laneAtPointOne('?? pipeline-review/plan.md\n?? pipeline-review/spec.md\n')
  world.script(['bash', '/plugin/seats/find-launcher.sh', 'proxy'], { exitCode: 2, stdout: '', stderr: 'gone\n' })
  const call = { lane: 12, point: 1, seats: 'regular', launcher: 'spare' }

  expect(parse(await seatCommands(world.ports(), CALL, call))).toEqual({
    commands: [
      `bash /plugin/seats/run-seat.sh spare regular xhigh ${POINT_1}/point1-regular-seat.md ${POINT_1}/regular.md`,
    ],
  })
})

test('seat_commands at point 1 refuses a closed lane with no copy in its worktree and prints the runs once it is open', async () => {
  const world = await laneAtPointOne('?? pipeline-review/plan.md\n?? pipeline-review/spec.md\n')
  world.put(`${LANE}/ledger/state.yaml`, 'stage: b\ntasks: {}\nclosed: {at: 2026-11-17T08:00Z, landed: 9f1c2d3e4b5a}\n')

  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1 })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.exists(`${WORKTREE}/pipeline-review/spec.md`)).toBe(false)
  world.put(`${LANE}/ledger/state.yaml`, 'stage: b\ntasks: {}\n')
  expect(parse(await seatCommands(world.ports(), CALL, { lane: 12, point: 1 }))).toMatchObject({
    commands: [expect.stringContaining('regular'), expect.stringContaining('adversarial')],
  })
})

// Two sessions start a range review in the same minute, and the seats of each write regular.md and adversarial.md.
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
