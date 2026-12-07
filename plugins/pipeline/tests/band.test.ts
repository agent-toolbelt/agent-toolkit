import { expect, test } from 'claude-code/testing'
import type { Ports } from '../hooks/core/ports'
import type { Project } from '../hooks/core/project'
import { useProduct } from '../hooks/core/selection'
import { bandOf, statusText } from '../hooks/core/status'
import { print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'

const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const SESSION_1 = { sessionId: 'session-1', cwd: '/product' }
const LANE_12 = '/product/pipeline/lanes/012-batch-15-api'
const LANE_13 = '/product/pipeline/lanes/013-batch-15-web'
const AT_TASKS = 'stage: tasks\ntasks: {}\ndispatches: {}\nusage: {}\ninbox_seen: []\n'

/** Lanes 012 and 013 of /product at the stage tasks, with `state12` as the state of lane 012. */
function twoLanes(state12 = AT_TASKS): { world: World; one: Ports } {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: tasks, skill: "pipeline:driving-task-loops"}\n')
  world.put(
    `${LANE_12}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE_12}/ledger/state.yaml`, state12)
  world.put(
    `${LANE_13}/lane.yaml`,
    'lane: 13\nname: batch-15-web\nkind: plan\nprep: null\ncode: web\nbase: 7652c3e\nworktree: /work/shop-web\n',
  )
  world.put(`${LANE_13}/ledger/state.yaml`, AT_TASKS)
  return { world, one: world.ports() }
}

// Catches a build that lists the lane that the session is bound to alone, and one that lists the lanes in the order in
// which the process took them.
test('the band of process-1, which took lane 013 and then lane 012, lists 012 with its tasks and its new note before 013', async () => {
  const state12 = AT_TASKS.replace(
    'tasks: {}',
    'tasks:\n  1: {state: complete, class: design, round: 0, commits: []}\n' +
      '  2: {state: open, class: design, round: 0, commits: []}',
  )
  const { world, one } = twoLanes(state12)
  await statusText(one, PROJECT, SESSION_1, { lane: 13 })
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put(`${LANE_12}/ledger/inbox/2026-11-17T0900Z-011.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 11}, text: Rebase}\n')
  expect(await bandOf(one)).toEqual({
    head: 'pipeline · shop',
    lanes: [
      { lane: 12, text: 'lane 012 batch-15-api · stage tasks · tasks 1 closed, 1 open · Fable 0 of 0 · inbox 1 new' },
      { lane: 13, text: 'lane 013 batch-15-web · stage tasks · tasks 0 closed, 0 open · Fable 0 of 0 · inbox 0 new' },
    ],
  })
})

// The profile of /product lost a bracket in a hand edit. Catches a build that resolves the product of the session before
// it reads the lease notes, which fails on that profile and so shows the fault line to a session that holds no lane.
test('the band of process-1, which selected /product and holds no lane, is undefined while the profile of /product does not parse', async () => {
  const { world, one } = twoLanes()
  await useProduct(one, SESSION_1, { product: '/product' })
  world.put('/product/pipeline/project.yaml', 'project: [shop\n')
  expect(await bandOf(one)).toBeUndefined()
})

// The lines whose sentence waitingOf or nextStep writes are matched by their start, so that an edit of that wording
// fails no test of the band. Catches the fix round of the closed task 1, a task under another state, a second entry
// that a field drops, a lane item that is not open, and a marked journal line that is left out or printed in another
// form than printLine gives it.
test('the detail of lane 012 lists each task state, the fix round of task 3, both waits, the open item and both lines for the eye', async () => {
  const state12 = [
    'stage: tasks',
    'staffing: {state: waiting, option: recommended, estimate: 500}',
    'tasks:',
    '  1: {state: complete, class: design, round: 1, commits: []}',
    '  2: {state: running, class: design, round: 0, commits: []}',
    '  3: {state: fixes, class: design, round: 2, commits: []}',
    '  4: {state: waiting, class: design, round: 0, commits: []}',
    'dispatches: {}',
    'inbox_seen: []',
    '',
  ].join('\n')
  const { world, one } = twoLanes(state12)
  world.put(
    `${LANE_12}/ledger/open-items.yaml`,
    '- {id: M-01, title: Name the sort key, state: open}\n- {id: M-02, title: Drop the XML export, state: fixed}\n',
  )
  world.put(
    `${LANE_12}/ledger/rulings.yaml`,
    '- {id: K-001, at: 2026-11-17T08:00Z, by: owner, text: Keep the CSV export, eye: true}\n',
  )
  world.put(`${LANE_12}/ledger/journal.yaml`, '- {at: 2026-11-17T08:50Z, event: spawn, ref: 012/07/review/1, eye: true}\n')
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  expect((await bandOf(one, 12))?.detail).toEqual({
    lane: 12,
    title: 'lane 012 batch-15-api',
    lines: [
      'stage tasks',
      'tasks: complete 1',
      'tasks: fixes 3',
      'tasks: running 2',
      'tasks: waiting 4',
      'fix rounds: task 3 round 2',
      expect.stringMatching(/^waiting: The staffing option recommended waits /),
      expect.stringMatching(/^waiting: Task 4 waits /),
      'inbox: 0 unseen',
      'items: M-01 Name the sort key',
      'use: Fable 0 of 0 · all 0 · controller 0',
      "for the owner's eye: K-001: Keep the CSV export",
      "for the owner's eye: {at: 2026-11-17T08:50Z, event: spawn, ref: 012/07/review/1, eye: true}",
      expect.stringMatching(/^next: Show the owner the proposal /),
    ],
  })
})

const SETUP_FAILED = '{at: 2026-11-17T08:00Z, kind: setup, name: setup, result: fail, stage: open, note: npm ci}'
const SETUP_PASSED = '{at: 2026-11-17T08:30Z, kind: setup, name: setup, result: pass, stage: open}'
const GATE_FAILED = '{at: 2026-11-17T08:00Z, kind: gate, name: full, result: fail, stage: open}'

/** The band line of lane 012 at the stage open with `checks`, after a status of session-1 that holds the lane. */
async function lineAtOpen(world: World, one: Ports, checks: string): Promise<string | undefined> {
  world.put(`${LANE_12}/ledger/state.yaml`, `${AT_TASKS.replace('stage: tasks', 'stage: open')}checks: ${checks}\n`)
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  return (await bandOf(one))?.lanes.find(line => line.lane === 12)?.text
}

// Catches a field that reads an older run than the newest, and one that reads each kind of check.
test('the line of lane 012 at open holds setup failed after a failed setup, loses it after a pass, and a failed gate alone gives no such field', async () => {
  const { world, one } = twoLanes()
  expect(await lineAtOpen(world, one, `[${SETUP_FAILED}]`)).toContain('stage open · setup failed · tasks')
  expect(await lineAtOpen(world, one, `[${SETUP_FAILED}, ${SETUP_PASSED}]`)).toContain('stage open · tasks')
  expect(await lineAtOpen(world, one, `[${GATE_FAILED}]`)).toContain('stage open · tasks')
})

// The owner moved the product repository while process-1 held lane 012. Catches a build that resolves the noted path
// with projectAt, which fails there, so that the row shows the fault line until the session calls project_use.
test('the band of process-1, which holds lane 012 of /product, is undefined once /product moved to /moved/product', async () => {
  const { world, one } = twoLanes()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.folder('/moved')
  await world.host.run(['mv', '/product', '/moved/product'])
  expect(await bandOf(one)).toBeUndefined()
})
