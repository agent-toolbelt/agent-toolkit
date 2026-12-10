import { expect, test } from 'claude-code/testing'
import { projectFor } from '../hooks/core/selection'
import type { Profile, State } from '../hooks/core/types'
import { recordTurn } from '../hooks/core/usage'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { lastJournalLine } from './support/journal'
import { behindLock, whileWaiting } from './support/lock'
import { productAt } from './support/product'
import { PROFILE as BASE } from './support/profile'
import { laneState, laneStateText, writeLane } from './support/records'

const PROFILE: Profile = { ...BASE, staffing: { ...BASE.staffing, fable_limit: 2000000 } }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
const CALL = { sessionId: 'session-1', cwd: '/product' }

/** Lane 012 of a project, whose implement run of task 7 runs as the agent a1, staffed on opus. */
async function laneWithRun(): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  await world.store.set('run/a1', { product: '/product', ref: '012/07/implement/1' })
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(
    `${LANE}/ledger/state.yaml`,
    laneStateText(
      [
        'stage: tasks',
        'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
        'dispatches:',
        `  012/07/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/b.md, agent: a1}`,
        '',
      ].join('\n'),
    ),
  )
  return world
}

async function fableUseAfterTurnOn(model: string): Promise<unknown> {
  const world = await laneWithRun()
  const ports = world.ports()
  await recordTurn(
    ports,
    await projectFor(ports, CALL),
    CALL,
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

  await recordTurn(ports, await projectFor(ports, CALL), CALL, turn)

  const state = parse(await world.files.read(`${LANE}/ledger/state.yaml`)) as State
  expect(state.dispatches['012/07/implement/1']?.state).toBe('ended')
})

test('a turn of a1 adds cache writes, input and output to fable_use on a Fable-type model, and nothing on opus', async () => {
  expect(await fableUseAfterTurnOn('claude-fable-5-2')).toBe(24432)
  expect(await fableUseAfterTurnOn('claude-opus-5-5')).toBe(0)
})

// profile_set of another session takes back the pass of plan_check of lane 012 right after the turn of a1 releases the
// lock. Catches a turn record that reads the state in an earlier span of the lock than the one that writes it, which
// writes the pass back or counts after the take-back.
test('the turn of a1 before a take-back of the pass of lane 012 that follows its lock leaves no plan_checked and the take-back last in the journal', async () => {
  const world = await laneWithRun()
  const state = await world.files.read(`${LANE}/ledger/state.yaml`)
  world.put(`${LANE}/ledger/state.yaml`, `plan_checked: 82eb01fc\n${state}`)
  const takeBack = { event: 'profile', plan_check: 'run it again, since the profile changed after it passed' }
  const takenBack = (lane: State): State => ({ ...lane, plan_checked: undefined })
  const ports = behindLock(world, () => writeLane(world, LANE, takenBack, takeBack))
  const call = { sessionId: 'session-1', cwd: '/product' }
  await recordTurn(ports, await projectFor(world.ports(), call), call, { agentId: 'a1', durationMs: 4000, reason: 'answer' })
  expect((await laneState(world, LANE)).plan_checked).toBeUndefined()
  expect(await lastJournalLine(world, LANE)).toMatchObject(takeBack)
})

// The turn of a1 read its run key, attempt 1 of implement/1, and waited for the lock while another call dispatched
// implement/1 again with reason as attempt 2 and started a2. Catches a turn that ends a dispatch by its reference alone,
// which marks the run of a2 ended while a2 works, so that the lane reads idle and a second writer can enter.
test('a late turn of a1 for attempt 1 of implement/1 leaves attempt 2, which a2 runs, started', async () => {
  const world = await laneWithRun()
  const state = await laneState(world, LANE)
  const run = { ...state.dispatches['012/07/implement/1'], agent: 'a2', attempt: 2 }
  const retaken = print({ ...state, dispatches: { '012/07/implement/1': run } })
  const ports = whileWaiting(world, () => world.put(`${LANE}/ledger/state.yaml`, retaken))
  const call = { sessionId: 'session-1', cwd: '/product' }
  await recordTurn(ports, await projectFor(world.ports(), call), call, { agentId: 'a1', durationMs: 4000, reason: 'answer' })
  expect((await laneState(world, LANE)).dispatches['012/07/implement/1']?.state).toBe('started')
})
