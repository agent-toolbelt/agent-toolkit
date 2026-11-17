import { expect, test } from 'claude-code/testing'
import { recordCheck } from '../hooks/core/closes'
import type { Project } from '../hooks/core/project'
import { statusText } from '../hooks/core/status'
import type { Profile } from '../hooks/core/types'
import { parse } from '../hooks/core/yaml'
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
    fable_limit: 0,
    estimates: { author: 1, implementer: 1, reviewer: 1, fix_rate: 0 },
  },
}
const PROJECT: Project = { product: '/product', root: '/product/pipeline', gitDir: '/product/.git', profile: PROFILE }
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

// Lane 11 left a note in the inbox of lane 012, which the lane has not seen.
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

// A session that takes the lane up again saw no answer of check_record, and a seat whose one run failed goes once more
// through the fallback route.
test('status answers the next step that check_record gave for the failed run of the seat regular', async () => {
  const world = await laneAtTasks()
  const ports = world.ports()
  const check = { lane: 12, kind: 'seat', name: 'regular', result: 'failed-run' }

  const recorded = parse(await recordCheck(ports, PROJECT, CALL, check)) as { next: string }
  const status = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }

  expect(status.next).toBe(recorded.next)
})
