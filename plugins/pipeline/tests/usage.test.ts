import { expect, test } from 'claude-code/testing'
import type { Profile } from '../hooks/core/types'
import { recordTurn } from '../hooks/core/usage'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'

const PROFILE: Profile = {
  project: 'shop',
  lanes: { first: 12 },
  code: [],
  gates: { full: 'make gate' },
  landing: { merge: 'ff-only', push: 'ask' },
  seats: { route: 'primary', effort: 'max' },
  staffing: {
    floor: 'opus',
    roles: { author: 'opus', implementer: 'opus', reader: 'opus', reviewer: 'opus' },
    classes: {},
    purposes: {},
    escalation: 'opus',
    fable_models: ['claude-fable-*'],
    fable_limit: 2000000,
    estimates: { author: 1, implementer: 1, reviewer: 1, fix_rate: 0 },
  },
}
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
  await recordTurn(
    world.ports(),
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

test('a turn of a1 adds cache writes, input and output to fable_use on a Fable-type model, and nothing on opus', async () => {
  expect(await fableUseAfterTurnOn('claude-fable-5-2')).toBe(24432)
  expect(await fableUseAfterTurnOn('claude-opus-5-5')).toBe(0)
})
