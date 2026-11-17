import { expect, test } from 'claude-code/testing'
import { Refusal } from '../hooks/core/refusal'
import { seatCommands } from '../hooks/core/seats'
import { parse } from '../hooks/core/yaml'
import { World } from './support/fakes'

const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
const POINT_1 = `${LANE}/reviews/point-1`
const WORKTREE = '/work/shop-api/.claude/worktrees/batch-15-api'
const PROFILE = `project: shop
lanes: {first: 12}
code: [{name: api, path: /work/shop-api, branch: main, sources: [src], chunks: []}]
gates: {full: make gate}
landing: {merge: ff-only, push: ask}
seats: {route: primary, effort: xhigh}
staffing:
  floor: opus
  roles: {author: opus, implementer: opus, reader: opus, reviewer: opus}
  classes: {}
  purposes: {}
  escalation: opus
  fable_models: []
  fable_limit: 0
  estimates: {author: 1, implementer: 1, reviewer: 1, fix_rate: 0}
`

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
  world.put(`${LANE}/spec.md`, '# Spec\n')
  world.put(`${LANE}/plan.md`, '# Plan\n')
  return world
}

// An ignore rule that hides pipeline-review/ in the worktree gives a seat a working tree diff without the spec and the
// plan.
test('seat_commands at point 1 refuses copies that git status leaves out and prints both runs for two untracked', async () => {
  const hidden = await laneAtPointOne('')
  const shown = await laneAtPointOne('?? pipeline-review/plan.md\n?? pipeline-review/spec.md\n')

  await expect(seatCommands(hidden.ports(), CALL, { lane: 12, point: 1 })).rejects.toBeInstanceOf(Refusal)
  expect(parse(await seatCommands(shown.ports(), CALL, { lane: 12, point: 1 }))).toEqual({
    commands: [
      `bash /plugin/seats/run-seat.sh primary regular xhigh ${POINT_1}/point1-regular-seat.md ${POINT_1}/regular.md`,
      `bash /plugin/seats/run-seat.sh primary adversarial xhigh ${POINT_1}/point1-adversarial-seat.md ${POINT_1}/adversarial.md`,
    ],
  })
})

// The worktree is the owner's code checkout, where a copy would overwrite a tracked file and its uncommitted edits.
test('seat_commands at point 1 refuses a worktree that tracks pipeline-review/spec.md and leaves the file as it was', async () => {
  const world = await laneAtPointOne(' M pipeline-review/spec.md\n?? pipeline-review/plan.md\n')
  world.script(['git', '-C', WORKTREE, 'ls-files'], { exitCode: 0, stdout: 'pipeline-review/spec.md\n', stderr: '' })
  world.put(`${WORKTREE}/pipeline-review/spec.md`, '# Owner edit\n')

  await expect(seatCommands(world.ports(), CALL, { lane: 12, point: 1 })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.read(`${WORKTREE}/pipeline-review/spec.md`)).toBe('# Owner edit\n')
})
