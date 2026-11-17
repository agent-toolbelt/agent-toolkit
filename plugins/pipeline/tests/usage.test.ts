import { expect, test } from 'claude-code/testing'
import { projectIn } from '../hooks/core/project'
import type { Profile, State } from '../hooks/core/types'
import { recordTurn } from '../hooks/core/usage'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { PROFILE as BASE } from './support/profile'

const PROFILE: Profile = { ...BASE, staffing: { ...BASE.staffing, fable_limit: 2000000 } }
const LANE = '/product/pipeline/lanes/012-batch-15-api'

/** Lane 012 of a project, whose implement run of task 7 runs as the agent a1, staffed on opus. */
async function laneWithRun(): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  await world.store.set('projects', { '/product/.git': '/product' })
  await world.store.set('run/a1', { product: '/product', ref: '012/07/implement/1' })
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(
    `${LANE}/ledger/state.yaml`,
    [
      'stage: tasks',
      'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
      'dispatches:',
      `  012/07/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/b.md, agent: a1}`,
      '',
    ].join('\n'),
  )
  return world
}

async function fableUseAfterTurnOn(model: string): Promise<unknown> {
  const world = await laneWithRun()
  const ports = world.ports()
  await recordTurn(
    ports,
    await projectIn(ports, '/product'),
    { sessionId: 'session-1', cwd: '/product' },
    {
      agentId: 'a1',
      durationMs: 61000,
      reason: 'answer',
      usage: {
        input_tokens: 4,
        output_tokens: 563,
        cache_read_input_tokens: 37679,
        cache_creation_input_tokens: 23865,
        model,
      },
    },
  )
  return (parse(await world.files.read(`${LANE}/ledger/state.yaml`)) as { fable_use?: unknown }).fable_use
}

// An interrupt ends the turn with no report and no usage.
test('a turn end of a1 with no report ends its started dispatch', async () => {
  const world = await laneWithRun()
  const ports = world.ports()
  const turn = { agentId: 'a1', durationMs: 4000, reason: 'interrupt' }

  await recordTurn(ports, await projectIn(ports, '/product'), { sessionId: 'session-1', cwd: '/product' }, turn)

  const state = parse(await world.files.read(`${LANE}/ledger/state.yaml`)) as State
  expect(state.dispatches['012/07/implement/1']?.state).toBe('ended')
})

test('a turn of a1 adds cache writes, input and output to fable_use on a Fable-type model, and nothing on opus', async () => {
  expect(await fableUseAfterTurnOn('claude-fable-5-2')).toBe(24432)
  expect(await fableUseAfterTurnOn('claude-opus-5-5')).toBe(0)
})
