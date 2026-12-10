import { expect, test } from 'claude-code/testing'
import { bind, type Project } from '../hooks/core/project'
import { projectFor } from '../hooks/core/selection'
import { statusText } from '../hooks/core/status'
import type { State } from '../hooks/core/types'
import { recordTurn } from '../hooks/core/usage'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { lastJournalLine } from './support/journal'
import { behindLock, whileWaiting } from './support/lock'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneState, laneStateText, writeLane } from './support/records'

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

// An interrupt ends the turn with no report and no usage.
test('a turn end of a1 with no report ends its started dispatch', async () => {
  const world = await laneWithRun()
  const ports = world.ports()
  const turn = { agentId: 'a1', durationMs: 4000, reason: 'interrupt' }

  await recordTurn(ports, await projectFor(ports, CALL), CALL, turn)

  const state = parse(await world.files.read(`${LANE}/ledger/state.yaml`)) as State
  expect(state.dispatches['012/07/implement/1']?.state).toBe('ended')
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

const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const USAGE = {
  input_tokens: 4,
  output_tokens: 563,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
  model: 'claude-opus-5-5',
}

/**
 * Lane 012 as lane_close of session-1 of process-1 left it, closed with the lease of session-1 and with session-1 bound
 * to it, and the paths of each commit in /product.
 */
async function closedLane(): Promise<{ world: World; committed: string[][] }> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(
    `${LANE}/ledger/state.yaml`,
    laneStateText(
      [
        'stage: close-out',
        'tasks: {}',
        'closed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T08:00Z}',
        'lease: {session: session-1, token: process-1, at: 2026-11-17T08:00Z}',
        '',
      ].join('\n'),
    ),
  )
  const changed = { exitCode: 0, stdout: ' M pipeline/lanes/012-batch-15-api/ledger/state.yaml\n', stderr: '' }
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'status'], changed)
  const committed: string[][] = []
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'commit'], argv => {
    committed.push(argv.slice(argv.indexOf('--') + 1))
    return { exitCode: 0, stdout: '', stderr: '' }
  })
  await bind(world.ports(), CALL, PROJECT, { lane: 12 })
  return { world, committed }
}

// Catches the early return for a closed lane, which leaves the turn of the close out of the use of its lane.
test('the turn of the main loop after lane_close of lane 012 counts in usage.controller and the journal of the closed lane and clears its lease', async () => {
  const { world, committed } = await closedLane()
  await recordTurn(world.ports(), PROJECT, CALL, { durationMs: 1000, reason: 'answer', usage: USAGE })
  const state = await laneState(world, LANE)
  expect(state.usage.controller?.runs).toBe(1)
  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'run', out: 563 })
  expect(state.lease).toBeUndefined()
  expect(committed).toEqual([
    ['pipeline/lanes/012-batch-15-api/ledger/state.yaml', 'pipeline/lanes/012-batch-15-api/ledger/journal.yaml'],
  ])
})

// Catches a count of the closing turn that leaves the lease, after which each later turn of a session bound to the
// closed lane counts in it.
test('the next turn of the main loop of session-1 counts nowhere in lane 012', async () => {
  const { world } = await closedLane()
  const turn = { durationMs: 1000, reason: 'answer', usage: USAGE }
  await recordTurn(world.ports(), PROJECT, CALL, turn)
  await recordTurn(world.ports(), PROJECT, CALL, turn)
  expect((await laneState(world, LANE)).usage.controller?.runs).toBe(1)
})

// A turn of the agent a1 ends after the close and before the closing turn of the main loop. The close forgot the run
// key of a1, so its turn finds lane 012 through the binding of session-1. Catches a count that takes the first turn of
// any loop as the closing turn, which counts the turn of a1 and clears the lease, so the turn of the main loop counts
// nowhere.
test('a turn of a1 after lane_close of lane 012 counts nowhere, and the next turn of the main loop counts in usage.controller', async () => {
  const { world } = await closedLane()
  await recordTurn(world.ports(), PROJECT, CALL, { agentId: 'a1', durationMs: 4000, reason: 'answer', usage: USAGE })
  await recordTurn(world.ports(), PROJECT, CALL, { durationMs: 1000, reason: 'answer', usage: USAGE })
  const controller = { runs: 1, in: 4, cache_write: 0, cache_read: 0, out: 563 }
  expect((await laneState(world, LANE)).usage).toEqual({ controller })
})

// Catches a Turn or a lineOf that leaves the lifetimes of the cache writes out of the line.
test('a turn of a1 with ephemeral_1h_input_tokens 700 writes cache_write_1h 700 into its line run', async () => {
  const world = await laneWithRun()
  const usage = {
    ...USAGE,
    cache_creation_input_tokens: 700,
    ephemeral_5m_input_tokens: 0,
    ephemeral_1h_input_tokens: 700,
  }
  await recordTurn(world.ports(), PROJECT, CALL, { agentId: 'a1', durationMs: 4000, reason: 'answer', usage })
  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'run', cache_write_5m: 0, cache_write_1h: 700 })
})

// The status takes the free lane for session-1, so the turn of the main loop counts in it. The turns of a1 come before
// the turn of the main loop in the journal and name no lifetime, as a line from before the lifetimes, and the spawn line
// of a2, started on another model than its staffing, names claude-opus-5-5 too. Catches a sum that drops the model, as
// one row of the three turns or a row per role, rows in the order of the journal, a missing lifetime that sums to NaN,
// and a sum that counts a line of another event.
test('two turns of a1 on claude-opus-5-5 and one of the main loop on claude-fable-5-2 give two rows under use.models of status', async () => {
  const world = await laneWithRun()
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: tasks, skill: "pipeline:driving-task-loops"}\n')
  world.put(
    `${LANE}/ledger/journal.yaml`,
    '- {at: 2026-11-17T08:50Z, event: spawn, ref: 012/08/review/1, agent: a2, staffed: fable, ' +
      'model: claude-opus-5-5, eye: true}\n',
  )
  const ports = world.ports()
  await statusText(ports, PROJECT, CALL, { lane: 12 })
  const turn = { durationMs: 4000, reason: 'answer' }
  await recordTurn(ports, PROJECT, CALL, {
    ...turn,
    agentId: 'a1',
    usage: { ...USAGE, cache_read_input_tokens: 37_679, cache_creation_input_tokens: 23_865 },
  })
  await recordTurn(ports, PROJECT, CALL, {
    ...turn,
    agentId: 'a1',
    usage: {
      ...USAGE,
      input_tokens: 6,
      output_tokens: 437,
      cache_read_input_tokens: 2321,
      cache_creation_input_tokens: 135,
    },
  })
  await recordTurn(ports, PROJECT, CALL, {
    ...turn,
    usage: {
      input_tokens: 2,
      output_tokens: 300,
      cache_read_input_tokens: 5000,
      cache_creation_input_tokens: 700,
      model: 'claude-fable-5-2',
    },
  })

  const status = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { use: { models: unknown } }

  expect(status.use.models).toEqual([
    {
      model: 'claude-fable-5-2',
      runs: 1,
      in: 2,
      out: 300,
      cache_read: 5000,
      cache_write: 700,
      cache_write_5m: 0,
      cache_write_1h: 0,
    },
    {
      model: 'claude-opus-5-5',
      runs: 2,
      in: 10,
      out: 1000,
      cache_read: 40_000,
      cache_write: 24_000,
      cache_write_5m: 0,
      cache_write_1h: 0,
    },
  ])
})
