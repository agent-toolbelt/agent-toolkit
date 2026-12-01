import { expect, test } from 'claude-code/testing'
import { recordCheck } from '../hooks/core/closes'
import { moveStage } from '../hooks/core/lanes'
import type { Project } from '../hooks/core/project'
import { statusText } from '../hooks/core/status'
import { parse } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { PROFILE } from './support/profile'

const PROJECT: Project = { product: '/product', gitDir: '/product/.git', profile: PROFILE }
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'

/** Lane 012 at the stage tasks, in a project that the session's working directory finds for a binding. */
async function laneAtTasks(): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  await world.store.set('projects', { '/product/.git': '/product' })
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: tasks, skill: "pipeline:driving-task-loops"}\n')
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE}/ledger/state.yaml`, 'stage: tasks\ntasks: {}\ndispatches: {}\ninbox_seen: []\n')
  return world
}

/** Lane 012 at the stage review-point-1 before tasks, in a product whose git folder takes the lock of a stage move. */
async function laneAtPointOne(): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  world.folder('/product/.git')
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  await world.store.set('projects', { '/product/.git': '/product' })
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: review-point-1, skill: a}\n  - {id: tasks, skill: b}\n')
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE}/ledger/state.yaml`, 'stage: review-point-1\ntasks: {}\ndispatches: {}\ninbox_seen: []\n')
  return world
}

test('status of a1 takes no inbox note and binds no session, and status of the main loop takes it', async () => {
  const world = await laneAtTasks()
  world.put(
    `${LANE}/ledger/inbox/2026-11-17T0850Z-011.yaml`,
    '{at: 2026-11-17T08:50Z, from: {lane: 11}, text: Rebase before your final gate.}\n',
  )
  const ports = world.ports()

  const ofAgent = parse(await statusText(ports, PROJECT, { ...CALL, agentId: 'a1' }, { lane: 12 })) as {
    inbox?: unknown
  }
  const sessionAfterAgent = await world.store.get('session/session-1')
  const ofMainLoop = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { inbox?: unknown }

  expect(ofAgent.inbox).toBe(undefined)
  expect(sessionAfterAgent).toBe(undefined)
  expect(ofMainLoop.inbox).toEqual([
    { at: '2026-11-17T08:50Z', from: { lane: 11 }, text: 'Rebase before your final gate.' },
  ])
  expect(await world.store.get('session/session-1')).toMatchObject({ product: '/product', lane: 12 })
})

// The lane goes on once each seat of a review point passed and their findings are folded, so one seat moves no stage.
test('check_record after a pass of a seat answers no stage move, and after a pass of a gate the move to landing', async () => {
  const world = await laneAtTasks()
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: tasks, skill: a}\n  - {id: landing, skill: b}\n')
  const ports = world.ports()
  const nextAfter = async (kind: string): Promise<string> => {
    const check = { lane: 12, kind, name: 'regular', result: 'pass' }
    return (parse(await recordCheck(ports, PROJECT, CALL, check)) as { next: string }).next
  }

  expect(await nextAfter('seat')).not.toContain('lane_stage')
  expect(await nextAfter('gate')).toContain('landing with lane_stage')
})

// A session that takes the lane up again saw no answer of check_record, and a seat whose run failed waits for the
// owner's word.
test('status answers the next step that check_record gave for the failed run of the seat regular', async () => {
  const world = await laneAtTasks()
  const ports = world.ports()
  const check = { lane: 12, kind: 'seat', name: 'regular', result: 'failed-run' }

  const recorded = parse(await recordCheck(ports, PROJECT, CALL, check)) as { next: string }
  const status = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }

  expect(status.next).toBe(recorded.next)
})

// The seat regular failed its run at review-point-1, and the owner moved the lane to tasks with a reason.
// Catches a failure of one stage that names the retry for the rest of the lane.
test('status at tasks gives the step of the stage and not the retry of the seat that failed at review-point-1', async () => {
  const ports = (await laneAtPointOne()).ports()
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'seat', name: 'regular', result: 'failed-run' })
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'tasks', reason: 'The owner runs the seat at point 2.' })
  const status = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }
  expect(status.next).not.toContain('regular')
})

// The state of lane 012 holds a failed run of the seat regular from before a check had a stage, and the retry of the
// seat passed at review-point-1.
// Catches a check with no stage that no later run at another stage replaces, so that the failure comes back at tasks.
test('a failed run with no stage, followed by a pass at review-point-1, leaves no failed check at tasks', async () => {
  const world = await laneAtPointOne()
  world.put(
    `${LANE}/ledger/state.yaml`,
    'stage: review-point-1\ntasks: {}\ndispatches: {}\ninbox_seen: []\nchecks:\n' +
      '  - {at: 2026-11-17T08:00Z, kind: seat, name: regular, result: failed-run}\n',
  )
  const ports = world.ports()
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'seat', name: 'regular', result: 'pass' })
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'tasks' })
  const status = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }
  expect(status.next).toBe('Follow the skill b at the stage tasks.')
})

test('status of lane 12 answers the marked journal line of a start on another model, not the stage line', async () => {
  const world = await laneAtTasks()
  world.put(
    `${LANE}/ledger/journal.yaml`,
    [
      '- {at: 2026-11-17T08:40Z, event: stage, stage: tasks}',
      '- {at: 2026-11-17T08:50Z, event: spawn, ref: 012/07/review/1, agent: a2, staffed: opus, ' +
        'model: claude-fable-5-2, eye: true}',
      '',
    ].join('\n'),
  )

  const status = parse(await statusText(world.ports(), PROJECT, CALL, { lane: 12 })) as { eye_journal?: unknown }

  expect(status.eye_journal).toEqual([
    {
      at: '2026-11-17T08:50Z',
      event: 'spawn',
      ref: '012/07/review/1',
      agent: 'a2',
      staffed: 'opus',
      model: 'claude-fable-5-2',
      eye: true,
    },
  ])
})
