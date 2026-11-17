import { expect, test } from 'claude-code/testing'
import { laneOf, moveStage, openLane, readState } from '../hooks/core/lanes'
import { findProject, initProject, type Project } from '../hooks/core/project'
import { readYaml } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import type { Profile } from '../hooks/core/types'
import { World } from './support/fakes'

const CALL = { sessionId: 'session-1', cwd: '/product' }
const STAGES = 'stages:\n  - {id: a, skill: s}\n  - {id: b, skill: s, skip: [hotfix]}\n  - {id: c, skill: s}\n'
const API_GIT_DIR = { exitCode: 0, stdout: '/work/shop-api/.git\n', stderr: '' }

/** Scripts `path` as a folder of a worktree of shop-api whose checkout has its top at `top`. */
function checkout(world: World, path: string, top = path): void {
  world.script(['git', '-C', path, 'rev-parse'], API_GIT_DIR)
  world.script(['git', '-C', path, 'rev-parse', '--show-toplevel'], { exitCode: 0, stdout: `${top}\n`, stderr: '' })
}

test('openLane numbers the first lane by lanes.first and the next one after the folder of lane 012', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  world.put('/plugin/kit/stages.yaml', STAGES)
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.script(['git', '-C', '/work/shop-api', 'rev-parse'], API_GIT_DIR)
  checkout(world, '/work/shop-api/.claude/worktrees/batch-15-api')
  checkout(world, '/work/shop-api/.claude/worktrees/batch-15-web')
  const ports = world.ports()
  await initProject(ports, CALL, {
    product: '/product',
    first_lane: 12,
    code: [{ name: 'api', path: '/work/shop-api', branch: 'main', sources: ['src'], chunks: [] }],
    gates: { full: 'make gate' },
    landing: { merge: 'ff-only', push: 'ask' },
    seats: { route: 'primary', effort: 'max' },
    staffing: {
      floor: 'opus',
      roles: { author: 'opus', implementer: 'opus', reader: 'opus', reviewer: 'opus' },
      classes: {},
      purposes: {},
      escalation: 'opus',
      fable_models: [],
      fable_limit: 0,
      estimates: { author: 1, implementer: 1, reviewer: 1, fix_rate: 0 },
    },
  })
  const project = await findProject(ports, '/product')

  await openLane(ports, project, CALL, {
    name: 'batch-15-api',
    kind: 'plan',
    code: 'api',
    worktree: '/work/shop-api/.claude/worktrees/batch-15-api',
    base: '7652c3e0a1f0',
  })
  await openLane(ports, project, CALL, {
    name: 'batch-15-web',
    kind: 'plan',
    code: 'api',
    worktree: '/work/shop-api/.claude/worktrees/batch-15-web',
    base: '7652c3e0a1f0',
  })

  expect(await ports.files.list('/product/pipeline/lanes')).toEqual(['012-batch-15-api', '013-batch-15-web'])
})

const PROJECT: Project = {
  product: '/product',
  root: '/product/pipeline',
  gitDir: '/product/.git',
  profile: {} as Profile,
}

const CODE = [{ name: 'api', path: '/work/shop-api', branch: 'main', sources: ['src'], chunks: [] }]
const LANE_PROJECT = { ...PROJECT, profile: { code: CODE, lanes: { first: 12 } } as unknown as Profile }
const WORKTREE = '/work/shop-api/.claude/worktrees/batch-15-api'
const LANE = { name: 'batch-15-api', kind: 'plan', code: 'api', worktree: WORKTREE, base: '7652c3e0a1f0' }

/** A product set up for `LANE_PROJECT`, with the stages of the kit and the worktree of the lane. */
async function laneWorld(stages: string): Promise<World> {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  world.folder('/product/pipeline/lanes')
  world.put('/plugin/kit/stages.yaml', stages)
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.script(['git', '-C', '/work/shop-api', 'rev-parse'], API_GIT_DIR)
  checkout(world, WORKTREE)
  await world.ports().store.set('projects', { '/product/.git': '/product' })
  return world
}

test('openLane refuses a folder below the top of the worktree and opens the lane at the top', async () => {
  const world = await laneWorld(STAGES)
  checkout(world, `${WORKTREE}/src`, WORKTREE)
  const ports = world.ports()

  await expect(openLane(ports, LANE_PROJECT, CALL, { ...LANE, worktree: `${WORKTREE}/src` })).rejects.toBeInstanceOf(
    Refusal,
  )
  await openLane(ports, LANE_PROJECT, CALL, LANE)

  expect(await ports.files.list('/product/pipeline/lanes')).toEqual(['012-batch-15-api'])
})

test('openLane starts a hotfix lane at the first stage of the kit that hotfix lanes do not skip', async () => {
  const world = await laneWorld('stages:\n  - {id: a, skill: s, skip: [hotfix]}\n  - {id: b, skill: s}\n')
  const ports = world.ports()

  await openLane(ports, LANE_PROJECT, CALL, { ...LANE, kind: 'hotfix' })

  expect((await readState(ports, await laneOf(ports, LANE_PROJECT, 12))).stage).toBe('b')
})

test('openLane whose commit fails leaves no folder of the lane, so the retry takes the same number', async () => {
  const world = await laneWorld(STAGES)
  const GIT = ['git', '-C', '/product', '--literal-pathspecs']
  const changed = 'A  pipeline/lanes/012-batch-15-api/lane.yaml\n'
  world.script([...GIT, 'status'], { exitCode: 0, stdout: changed, stderr: '' })
  let isSigning = false
  world.script([...GIT, 'commit'], () =>
    isSigning ? { exitCode: 0, stdout: '', stderr: '' } : { exitCode: 1, stdout: '', stderr: 'error: no key\n' },
  )
  const ports = world.ports()
  const [project, input] = [LANE_PROJECT, LANE]

  await expect(openLane(ports, project, CALL, input)).rejects.toThrow('error: no key')
  expect(await ports.files.list('/product/pipeline/lanes')).toEqual([])
  isSigning = true
  await openLane(ports, project, CALL, input)

  expect(await ports.files.list('/product/pipeline/lanes')).toEqual(['012-batch-15-api'])
})

test('moveStage lets a plan lane skip b only with its reason on record and moves a hotfix lane past b', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  world.put('/plugin/kit/stages.yaml', STAGES)
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\nworktree: /work/api\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', 'stage: a\n')
  world.put('/product/pipeline/lanes/013-fix-totals/lane.yaml', 'lane: 13\nkind: hotfix\nworktree: /work/totals\n')
  world.put('/product/pipeline/lanes/013-fix-totals/ledger/state.yaml', 'stage: a\n')
  const ports = world.ports()

  await expect(moveStage(ports, PROJECT, CALL, { lane: 12, to: 'c' })).rejects.toBeInstanceOf(Refusal)
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'c', reason: 'The owner ruled b out.' })
  await moveStage(ports, PROJECT, CALL, { lane: 13, to: 'c' })

  expect(await readYaml(ports, '/product/pipeline/lanes/012-batch-15-api/ledger/journal.yaml')).toMatchObject([
    { from: 'a', to: 'c', reason: 'The owner ruled b out.', eye: true },
  ])
  expect(await readState(ports, await laneOf(ports, PROJECT, 13))).toEqual({ stage: 'c' })
})

// The worktree is the owner's code checkout, so a move takes the two copies that seat_commands wrote and nothing else.
test('moveStage from a removes the copies of the spec and the plan and keeps another file of pipeline-review/', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  world.put('/plugin/kit/stages.yaml', STAGES)
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\nworktree: /work/api\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', 'stage: a\n')
  world.put('/work/api/pipeline-review/spec.md', '# Spec\n')
  world.put('/work/api/pipeline-review/plan.md', '# Plan\n')
  world.put('/work/api/pipeline-review/notes.md', '# Notes of the owner\n')
  const ports = world.ports()

  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'b' })

  expect(await ports.files.list('/work/api/pipeline-review')).toEqual(['notes.md'])
})

// Point 1 writes nothing into a worktree that tracks a path in pipeline-review/, so each file there is the owner's.
test('moveStage in a worktree that tracks pipeline-review/spec.md leaves the file with its text', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  world.put('/plugin/kit/stages.yaml', STAGES)
  world.script(['git', '-C', '/work/api', 'ls-files'], { exitCode: 0, stdout: 'pipeline-review/spec.md\n', stderr: '' })
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\nworktree: /work/api\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', 'stage: a\n')
  world.put('/work/api/pipeline-review/spec.md', '# Owner edit\n')
  const ports = world.ports()

  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'b' })

  expect(await ports.files.read('/work/api/pipeline-review/spec.md')).toBe('# Owner edit\n')
})
