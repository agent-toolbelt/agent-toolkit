import { expect, test } from 'claude-code/testing'
import { recordCheck } from '../hooks/core/closes'
import { moveStage } from '../hooks/core/lanes'
import { bind, boundOf, type Project } from '../hooks/core/project'
import { statusText } from '../hooks/core/status'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { putPrep } from './support/preps'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneStateText } from './support/records'

const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'

/** Lane 012 at the stage tasks, in a project that the session's working directory finds for a binding. */
async function laneAtTasks(): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: tasks, skill: "pipeline:driving-task-loops"}\n')
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE}/ledger/state.yaml`, laneStateText('stage: tasks\ntasks: {}\ndispatches: {}\ninbox_seen: []\n'))
  return world
}

/** Lane 012 at the stage review-point-1 before tasks, in a product whose git folder takes the lock of a stage move. */
async function laneAtPointOne(): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: review-point-1, skill: a}\n  - {id: tasks, skill: b}\n')
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(
    `${LANE}/ledger/state.yaml`,
    laneStateText('stage: review-point-1\ntasks: {}\ndispatches: {}\ninbox_seen: []\n'),
  )
  return world
}

const PULL_REQUEST = 'https://github.com/shop/api/pull/7'

/**
 * Lane 012 at `stage` of the stages landing and close-out, with `pullRequest` as the one entry of pull_requests in its
 * lane.yaml where the call gives one, and the profile on record that a run of the gate full reads.
 */
function laneAt(stage: string, pullRequest?: string): World {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.put(
    '/plugin/kit/stages.yaml',
    'stages:\n  - {id: landing, skill: "pipeline:closing-out-lanes"}\n' +
      '  - {id: close-out, skill: "pipeline:closing-out-lanes"}\n',
  )
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n' +
      (pullRequest === undefined ? '' : `pull_requests:\n  - ${pullRequest}\n`),
  )
  world.put(`${LANE}/ledger/state.yaml`, laneStateText(`stage: ${stage}\ntasks: {}\ndispatches: {}\ninbox_seen: []\n`))
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  return world
}

/**
 * The prep batch-15 with lane 012 at spec, lane 013 closed at close-out, lane 014 with no state file and the row
 * batch-15-web with no lane, in that order, the prep's rulings K-001 for the owner's eye and K-002, and the git folder
 * that the lock of a status needs.
 */
async function prepBatch15(): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  world.folder('/product/.git')
  putPrep(world, PROJECT.product, 'batch-15', [
    { lane: 12, state: 'stage: spec\ntasks: {}\ndispatches: {}\n' },
    {
      lane: 13,
      state: 'stage: close-out\ntasks: {}\ndispatches: {}\nclosed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T08:00Z}\n',
    },
    { lane: 14, state: 'stage: spec\ntasks: {}\ndispatches: {}\n' },
    { lane: null, name: 'batch-15-web' },
  ])
  await world.host.run(['rm', '-f', '/product/pipeline/lanes/014-batch-15-14/ledger/state.yaml'])
  world.put(
    '/product/pipeline/preps/batch-15/rulings.yaml',
    [
      '- {id: K-001, at: 2026-11-17T08:00Z, by: owner, text: Keep the CSV export, words: keep the csv, eye: true}',
      '- {id: K-002, at: 2026-11-17T08:10Z, by: controller, text: Drop the XML export, reason: No client reads it.}',
      '',
    ].join('\n'),
  )
  return world
}

// The profile names the code repository api at ../shop-api, relative to /product. Catches a code path answered as the
// profile holds it, which the landing commands of the controller then resolve against the folder of the session.
test('status of lane 12 answers the code path ../shop-api of api resolved against /product as /shop-api', async () => {
  const world = await laneAtTasks()
  const api = { name: 'api', path: '../shop-api', branch: 'main', worktrees: '../shop-api.worktrees', setup: [], resume: [] }
  const project = { ...PROJECT, profile: { ...PROFILE, code: [api] } }
  expect(parse(await statusText(world.ports(), project, CALL, { lane: 12 }))).toMatchObject({ code_path: '/shop-api' })
})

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
  const boundAfterAgent = await boundOf(ports, CALL, PROJECT)
  const ofMainLoop = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { inbox?: unknown }

  expect(ofAgent.inbox).toBe(undefined)
  expect(boundAfterAgent).toBe(undefined)
  expect(ofMainLoop.inbox).toEqual([
    { at: '2026-11-17T08:50Z', from: { lane: 11 }, text: 'Rebase before your final gate.' },
  ])
  expect(await boundOf(ports, CALL, PROJECT)).toEqual({ lane: 12 })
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

// profile_set of another session changed gates.full to make gate while make gate-old ran. Catches a step that moves the
// lane on after a run that lane_close counts at no close, so that the landing merges a commit that make gate never
// checked.
test('check_record of a pass of the gate full under make gate answers the move to landing, and under make gate-old the run of make gate', async () => {
  const world = await laneAtTasks()
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: tasks, skill: a}\n  - {id: landing, skill: b}\n')
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  const ports = world.ports()
  const nextAfter = async (command: string): Promise<string> => {
    const check = { lane: 12, kind: 'gate', name: 'full', result: 'pass', command }
    return (parse(await recordCheck(ports, PROJECT, CALL, check)) as { next: string }).next
  }

  expect(await nextAfter('make gate')).toContain('landing with lane_stage')
  const stale = await nextAfter('make gate-old')
  expect(stale).not.toContain('lane_stage')
  expect(stale).toContain('so run make gate and record')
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

// profile_set of another session changed gates.full to make gate while make gate-old ran at review-point-1, and the
// session that takes the lane up after the move to tasks never saw the answer of check_record. Catches a step of the
// stage after a pass that lane_close counts at no close, a lookup of the runs at the stage of the lane alone, a rerun
// after each pass of the gate full, and a lookup that takes an older pass for the newest run.
test('status at tasks after a pass of the gate full under make gate-old at review-point-1 answers the run of make gate that check_record gave, and after a pass under make gate the step of the stage tasks', async () => {
  const world = await laneAtPointOne()
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  const ports = world.ports()
  const pass = { lane: 12, kind: 'gate', name: 'full', result: 'pass' }

  const stale = await recordCheck(ports, PROJECT, CALL, { ...pass, command: 'make gate-old' })
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'tasks' })
  const afterStale = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }
  await recordCheck(ports, PROJECT, CALL, { ...pass, command: 'make gate' })
  const afterRerun = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }

  expect(afterStale.next).toBe((parse(stale) as { next: string }).next)
  expect(afterRerun.next).toBe('Follow the skill b at the stage tasks.')
})

// make gate-old failed at review-point-1 while gates.full holds make gate, and the owner moved the lane to tasks with a
// reason. Catches a rerun after each run of the gate full under another command, which calls the failed run a pass.
test('status at tasks after a failed run of the gate full under make gate-old at review-point-1 answers the step of the stage tasks', async () => {
  const ports = (await laneAtPointOne()).ports()
  const failed = { lane: 12, kind: 'gate', name: 'full', result: 'fail', command: 'make gate-old' }
  await recordCheck(ports, PROJECT, CALL, failed)
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'tasks', reason: 'The owner runs the gate at final-gate.' })
  const status = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }
  expect(status.next).toBe('Follow the skill b at the stage tasks.')
})

// The seat regular failed its run at review-point-1, and the owner moved the lane to tasks with a reason.
// Catches a failure of one stage that names the retry for the rest of the lane, and a step from a stage lookup that
// misses, which asks for a move to a stage of the kind.
test('status at tasks gives the step of the stage and not the retry of the seat that failed at review-point-1', async () => {
  const ports = (await laneAtPointOne()).ports()
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'seat', name: 'regular', result: 'failed-run' })
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'tasks', reason: 'The owner runs the seat at point 2.' })
  const status = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }
  expect(status.next).toContain('at the stage tasks')
})

// The state of lane 012 holds a failed run of the seat regular from before a check had a stage, and the retry of the
// seat passed at review-point-1.
// Catches a check with no stage that no later run at another stage replaces, so that the failure comes back at tasks.
test('a failed run with no stage, followed by a pass at review-point-1, leaves no failed check at tasks', async () => {
  const world = await laneAtPointOne()
  world.put(
    `${LANE}/ledger/state.yaml`,
    laneStateText(
      'stage: review-point-1\ntasks: {}\ndispatches: {}\ninbox_seen: []\nchecks:\n' +
        '  - {at: 2026-11-17T08:00Z, kind: seat, name: regular, result: failed-run}\n',
    ),
  )
  const ports = world.ports()
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'seat', name: 'regular', result: 'pass' })
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'tasks' })
  const status = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }
  expect(status.next).toBe('Follow the skill b at the stage tasks.')
})

// Catches a status that tells a session nothing of the pull request that its lane waits for, a step that names a pull
// request for a lane with none, and a wait that the status still names after the move to close-out.
test('status of lane 012 at landing names its pull request in the next step, and gives the step of the stage with no pull request on record and at close-out', async () => {
  const nextOf = async (world: World): Promise<string> =>
    (parse(await statusText(world.ports(), PROJECT, CALL, { lane: 12 })) as { next: string }).next

  expect(await nextOf(laneAt('landing', PULL_REQUEST))).toContain(PULL_REQUEST)
  expect(await nextOf(laneAt('landing'))).toBe('Follow the skill pipeline:closing-out-lanes at the stage landing.')
  expect(await nextOf(laneAt('close-out', PULL_REQUEST))).toBe(
    'Follow the skill pipeline:closing-out-lanes at the stage close-out.',
  )
})

// The full gate passes at landing after a rebase before the merge or the push, and after each fix wave of an open pull
// request. Catches an answer that orders the move to close-out while the pull request is open, and one that orders it
// for a lane with no pull request on record, after which lane_close takes a head that never landed.
test('check_record of a pass of the gate full at landing answers the pull request step for lane 012 with a pull request on record, and the step of the stage landing with none', async () => {
  const pass = { lane: 12, kind: 'gate', name: 'full', result: 'pass', command: 'make gate' }
  const nextOf = async (world: World): Promise<string> =>
    (parse(await recordCheck(world.ports(), PROJECT, CALL, pass)) as { next: string }).next

  const withPullRequest = await nextOf(laneAt('landing', PULL_REQUEST))
  expect(withPullRequest).toContain(PULL_REQUEST)
  expect(withPullRequest).not.toContain('lane_stage')
  expect(await nextOf(laneAt('landing'))).toBe('Follow the skill pipeline:closing-out-lanes at the stage landing.')
})

// Catches a reader of the list alone, with which the pull request on record leaves the status of a lane that stands at
// landing.
test('status of lane 012 whose lane.yaml holds the key pull_request and no list answers that URL as the one entry of pull_requests', async () => {
  const world = laneAt('landing')
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n' +
      'pull_request: https://github.com/shop/api/pull/7\n',
  )
  const status = parse(await statusText(world.ports(), PROJECT, CALL, { lane: 12 })) as {
    pull_requests?: Array<{ url: string }>
  }
  expect(status.pull_requests?.map(entry => entry.url)).toEqual(['https://github.com/shop/api/pull/7'])
})

// Catches the step of the pull request ranked above the step of a failed check, after which a session that takes the
// lane up reads the pull request and not the failed gate.
test('status of lane 012 at landing with a pull request on record answers the fix of the failed gate full first', async () => {
  const ports = laneAt('landing', PULL_REQUEST).ports()
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'gate', name: 'full', result: 'fail', command: 'make gate' })
  const status = parse(await statusText(ports, PROJECT, CALL, { lane: 12 })) as { next: string }
  expect(status.next).toContain('Have what failed in full fixed')
  expect(status.next).not.toContain(PULL_REQUEST)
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

// Catches the gap that sends two skills to read prep.yaml and rulings.yaml by hand, and a status that fails on lane 14
// of the prep, whose records do not read.
test('status of a prep answers each lane row with its stage and closed state and the rulings for the eye', async () => {
  const ports = (await prepBatch15()).ports()
  const status = parse(await statusText(ports, PROJECT, CALL, { prep: 'batch-15' }))
  expect(status).toMatchObject({
    lanes: [
      { name: 'batch-15-12', lane: 12, stage: 'spec', closed: false },
      { name: 'batch-15-13', lane: 13, stage: 'close-out', closed: true },
      { name: 'batch-15-14', lane: 14, stage: null, closed: false },
      { name: 'batch-15-web', lane: null, stage: null, closed: false },
    ],
    eye: ['K-001: Keep the CSV export'],
  })
})

// Catches a lane controller that reads its prep and loses the binding that its inbox notes and its usage go by.
test('status of the prep batch-15 keeps the lane binding of session-1 and binds session-2, which has none', async () => {
  const world = await prepBatch15()
  const ports = world.ports()
  await bind(ports, CALL, PROJECT, { lane: 12 })
  await statusText(ports, PROJECT, CALL, { prep: 'batch-15' })
  const session2 = { ...CALL, sessionId: 'session-2' }
  await statusText(ports, PROJECT, session2, { prep: 'batch-15' })
  expect(await boundOf(ports, CALL, PROJECT)).toEqual({ lane: 12 })
  expect(await boundOf(ports, session2, PROJECT)).toEqual({ prep: 'batch-15' })
})

// A hand edit left the state of lane 012 a text that does not parse, so nothing tells whether the lane closed.
// Catches a check that reads such a lane as closed and moves the binding to the prep.
test('status of the prep batch-15 by session-1, bound to lane 012 whose state does not read, keeps the lane binding', async () => {
  const world = await prepBatch15()
  world.put('/product/pipeline/lanes/012-batch-15-12/ledger/state.yaml', 'stage: [spec\n')
  const ports = world.ports()
  await bind(ports, CALL, PROJECT, { lane: 12 })
  await statusText(ports, PROJECT, CALL, { prep: 'batch-15' })
  expect(await boundOf(ports, CALL, PROJECT)).toEqual({ lane: 12 })
})

// Catches a session whose lane closed, which leaves it no controller work there, kept off the prep that it reads.
test('status of the prep batch-15 binds session-1, bound to lane 13, which closed, to the prep', async () => {
  const world = await prepBatch15()
  const ports = world.ports()
  await bind(ports, CALL, PROJECT, { lane: 13 })
  await statusText(ports, PROJECT, CALL, { prep: 'batch-15' })
  expect(await boundOf(ports, CALL, PROJECT)).toEqual({ prep: 'batch-15' })
})

// Catches a session bound to open lane 12 that cannot move to the prep whose work it takes up, and a binding that adds
// the prep and keeps the lane, which boundOf reads first. Either way its notes name lane 12 as their sender and its
// turns count in lane 12.
test('status of the prep batch-15 with bind moves session-1 from lane 12, which is open, to the prep', async () => {
  const world = await prepBatch15()
  const ports = world.ports()
  await bind(ports, CALL, PROJECT, { lane: 12 })
  await statusText(ports, PROJECT, CALL, { prep: 'batch-15', bind: true })
  expect(await boundOf(ports, CALL, PROJECT)).toEqual({ prep: 'batch-15' })
})
