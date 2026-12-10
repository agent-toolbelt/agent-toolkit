import { expect, test } from 'claude-code/testing'
import type { PipelineCheck } from '../types'
import type { Ports } from '../hooks/core/ports'
import type { Project } from '../hooks/core/project'
import { useProduct } from '../hooks/core/selection'
import { bandOf, statusText } from '../hooks/core/status'
import { print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneStateText } from './support/records'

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
  world.put(`${LANE_12}/ledger/state.yaml`, laneStateText(state12))
  world.put(
    `${LANE_13}/lane.yaml`,
    'lane: 13\nname: batch-15-web\nkind: plan\nprep: null\ncode: web\nbase: 7652c3e\nworktree: /work/shop-web\n',
  )
  world.put(`${LANE_13}/ledger/state.yaml`, laneStateText(AT_TASKS))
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
    lanes: [
      {
        lane: 12,
        name: 'batch-15-api',
        stage: 'tasks',
        tasks: { closed: 1, total: 2 },
        failed: [],
        waiting: [],
        runs: [],
        notes: 1,
        fable: 0,
      },
      {
        lane: 13,
        name: 'batch-15-web',
        stage: 'tasks',
        tasks: { closed: 0, total: 0 },
        failed: [],
        waiting: [],
        runs: [],
        notes: 0,
        fable: 0,
      },
    ],
  })
})

// Catches a list of runs that keeps the started runs alone and drops the prepared implement of task 5.
test('the runs of lane 012 hold its started fix of task 4 and its prepared implement of task 5, and not its ended review of task 3', async () => {
  const dispatches = [
    'dispatches:',
    '  012/04/fix/1: {state: started, role: implementer, model: claude-opus-5-5, started_at: 2026-11-17T08:58:02Z}',
    '  012/05/implement/1: {state: prepared, role: implementer, model: opus}',
    '  012/03/review/1: {state: ended, role: reviewer, model: claude-opus-5-5, started_at: 2026-11-17T08:30:00Z}',
  ].join('\n')
  const { one } = twoLanes(AT_TASKS.replace('dispatches: {}', dispatches))
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  expect((await bandOf(one))?.lanes.find(lane => lane.lane === 12)?.runs).toEqual([
    {
      purpose: 'fix',
      task: 4,
      role: 'implementer',
      model: 'claude-opus-5-5',
      state: 'started',
      since: '2026-11-17T08:58:02Z',
    },
    { purpose: 'implement', task: 5, role: 'implementer', model: 'opus', state: 'prepared' },
  ])
})

// The profile of /product lost a bracket in a hand edit. Catches a build that resolves the product of the session before
// it reads the lease notes, which fails on that profile and so shows the fault line to a session that holds no lane.
test('the band of process-1, which selected /product and holds no lane, is undefined while the profile of /product does not parse', async () => {
  const { world, one } = twoLanes()
  await useProduct(one, SESSION_1, { product: '/product' })
  world.put('/product/pipeline/project.yaml', 'project: [shop\n')
  expect(await bandOf(one)).toBeUndefined()
})

// The step that nextStep writes is matched by its start, so that an edit of that wording fails no test of the band.
// Catches a task under another state or round, a wait that the build drops or misorders, a field of the line that the
// detail does not carry, a lane item that is not open, an unmarked ruling or journal line among the entries for the
// owner's eye, a text that still holds the keys at, event or eye, and a list that String prints as a,b.
test('the detail of lane 012 holds the fields of its line, each task with its state and its round, both waits in their order, its open lane item, its marked ruling and journal lines and the time of the read', async () => {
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
    '- {id: K-001, at: 2026-11-17T08:00Z, by: owner, text: Keep the CSV export, eye: true}\n' +
      '- {id: K-002, at: 2026-11-17T08:10Z, by: owner, text: Sort the orders by id}\n',
  )
  world.put(
    `${LANE_12}/ledger/journal.yaml`,
    [
      '- {at: 2026-11-17T08:40Z, event: inbox, file: 2026-11-17T0800Z-011.yaml}',
      '- {at: 2026-11-17T08:50Z, event: spawn, ref: 012/07/review/1, eye: true}',
      '- {at: 2026-11-17T08:55Z, event: start-release, refs: [012/07/review/1, 012/08/implement/1], from: session-0, eye: true}',
      '',
    ].join('\n'),
  )
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  expect((await bandOf(one, 12))?.detail).toEqual({
    lane: 12,
    name: 'batch-15-api',
    stage: 'tasks',
    tasks: { closed: 1, total: 4 },
    failed: [],
    waiting: [
      { kind: 'staffing', option: 'recommended', estimate: 500, limit: 0 },
      { kind: 'task', task: 4 },
    ],
    runs: [],
    notes: 0,
    fable: 0,
    kind: 'plan',
    code: 'api',
    project: 'shop',
    stages: ['tasks'],
    next: expect.stringMatching(/^Show the owner the proposal /),
    taskRows: [
      { id: 1, title: '', state: 'complete', round: 1 },
      { id: 2, title: '', state: 'running', round: 0 },
      { id: 3, title: '', state: 'fixes', round: 2 },
      { id: 4, title: '', state: 'waiting', round: 0 },
    ],
    inbox: [],
    items: [{ id: 'M-01', title: 'Name the sort key' }],
    use: { limit: 0, agents: 0, controller: 0 },
    eye: [
      { label: 'K-001', text: 'Keep the CSV export' },
      { label: 'spawn', text: 'ref 012/07/review/1', at: '2026-11-17T08:50Z' },
      {
        label: 'start-release',
        text: 'refs [012/07/review/1, 012/08/implement/1] · from session-0',
        at: '2026-11-17T08:55Z',
      },
    ],
    at: '2026-11-17T09:00Z',
  })
})

// The status takes up the note of 08:00, so lane 012 has seen it. Catches an inbox that lists each note of the folder,
// and a sender printed as YAML, as {lane: 11}.
test('the inbox of the detail of lane 012 holds the notes from lane 011 and prep batch-15 that came after its status, and not the note that the status took up', async () => {
  const { world, one } = twoLanes()
  const inbox = `${LANE_12}/ledger/inbox`
  world.put(`${inbox}/2026-11-17T0800Z-011.yaml`, '{at: 2026-11-17T08:00Z, from: {lane: 11}, text: Hold the merge}\n')
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put(`${inbox}/2026-11-17T0830Z-011.yaml`, '{at: 2026-11-17T08:30Z, from: {lane: 11}, text: Rebase onto main}\n')
  world.put(
    `${inbox}/2026-11-17T0845Z-batch-15.yaml`,
    '{at: 2026-11-17T08:45Z, from: {prep: batch-15}, text: R-0130 stays with this lane}\n',
  )
  expect((await bandOf(one, 12))?.detail?.inbox).toEqual([
    { from: 'lane 011', text: 'Rebase onto main' },
    { from: 'prep batch-15', text: 'R-0130 stays with this lane' },
  ])
})

// The outline lists task 2 before task 1 and has no row of task 3. Catches a title taken by the position of the row,
// and a throw for a task that the outline lacks.
test('the detail of lane 012 gives tasks 1 and 2 the titles of their own outline rows, and task 3, which the outline lacks, the title ""', async () => {
  const state12 = AT_TASKS.replace(
    'tasks: {}',
    'tasks:\n  1: {state: complete, class: design, round: 0, commits: []}\n' +
      '  2: {state: running, class: design, round: 0, commits: []}\n' +
      '  3: {state: open, class: design, round: 0, commits: []}',
  )
  const { world, one } = twoLanes(state12)
  const fence = '```'
  const outline = [
    `${fence}yaml`,
    'outline:',
    '  tasks:',
    '    - {id: 2, title: Export the order list as CSV, class: design}',
    '    - {id: 1, title: Stable sort key for the order list, class: design}',
    '  options:',
    '    - {name: recommended}',
    fence,
    '',
  ].join('\n')
  world.put(`${LANE_12}/plan.md`, outline)
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  expect((await bandOf(one, 12))?.detail?.taskRows).toEqual([
    { id: 1, title: 'Stable sort key for the order list', state: 'complete', round: 0 },
    { id: 2, title: 'Export the order list as CSV', state: 'running', round: 0 },
    { id: 3, title: '', state: 'open', round: 0 },
  ])
})

const SETUP_FAILED = '{at: 2026-11-17T08:00Z, kind: setup, name: setup, result: fail, stage: open, note: npm ci}'
const SETUP_PASSED = '{at: 2026-11-17T08:30Z, kind: setup, name: setup, result: pass, stage: open}'
const GATE_FAILED = '{at: 2026-11-17T08:00Z, kind: gate, name: full, result: fail, stage: open}'

/** The failed checks of lane 012 at the stage open with `checks`, after a status of session-1 that holds the lane. */
async function failedAtOpen(world: World, one: Ports, checks: string): Promise<PipelineCheck[] | undefined> {
  const state = `${AT_TASKS.replace('stage: tasks', 'stage: open')}checks: ${checks}\n`
  world.put(`${LANE_12}/ledger/state.yaml`, laneStateText(state))
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  return (await bandOf(one))?.lanes.find(lane => lane.lane === 12)?.failed
}

// A failed gate gives the lane its check as a failed setup does. Catches a field that reads an older run than the
// newest, and one that leaves a failed gate out.
test('the failed checks of lane 012 at open hold the setup after a failed setup and none after its pass, and a failed gate gives the lane the gate full', async () => {
  const { world, one } = twoLanes()
  expect(await failedAtOpen(world, one, `[${SETUP_FAILED}]`)).toEqual([{ kind: 'setup', name: 'setup' }])
  expect(await failedAtOpen(world, one, `[${SETUP_FAILED}, ${SETUP_PASSED}]`)).toEqual([])
  expect(await failedAtOpen(world, one, `[${GATE_FAILED}]`)).toEqual([{ kind: 'gate', name: 'full' }])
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
