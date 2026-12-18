import { expect, test } from 'claude-code/testing'
import { checkPlan, readPlan } from '../hooks/core/plan'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneState, laneStateText } from './support/records'

const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
const FENCE = '```'

/** The outline row and the task block of task 7 and the tasks and the dispatches of the lane's state, as YAML text. */
type Fixture = {
  delivers: string
  rowClass?: string
  blockClass?: string
  tasks?: string
  dispatches?: string
}

/** Task 7 of the class design in the state of the lane, at the state `state`. */
const taskAt = (state: string): string => `{7: {state: ${state}, class: design, round: 0, commits: []}}`

/**
 * Lane 012 under the applied option product-default, with R-0001 closed, R-0002 open, a plan of task 7 and the profile
 * `PROFILE` that a check reads.
 */
function worldWith(fixture: Fixture): World {
  const { delivers, rowClass = 'design', blockClass = 'design', tasks = '{}', dispatches = '{}' } = fixture
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put(`${LANE}/lane.yaml`, 'lane: 12\nkind: plan\n')
  world.put(
    `${LANE}/ledger/state.yaml`,
    laneStateText(`stage: plan\ntasks: ${tasks}\nstaffing: {state: applied, option: product-default}\ndispatches: ${dispatches}\n`),
  )
  world.put('/product/pipeline/register/items/R-0001.md', '---\nid: R-0001\nstate: closed\n---\n')
  world.put('/product/pipeline/register/items/R-0002.md', '---\nid: R-0002\nstate: open\n---\n')
  world.put(
    `${LANE}/plan.md`,
    [
      '# Plan',
      '',
      `${FENCE}yaml`,
      'outline:',
      '  tasks:',
      `    - {id: 7, title: Stable sort key for the order list, class: ${rowClass}}`,
      '  options:',
      '    - {name: product-default}',
      FENCE,
      '',
      '### Task 7: Stable sort key for the order list',
      '',
      `${FENCE}yaml`,
      'task: 7',
      `class: ${blockClass}`,
      'depends: []',
      `delivers: ${delivers}`,
      'touches: ["orders::sort_key"]',
      'checks: ["make test-orders"]',
      FENCE,
      '',
    ].join('\n'),
  )
  return world
}

/** An outline with a row for each of `ids`. */
const outlineOf = (ids: readonly number[]): string =>
  [
    `${FENCE}yaml`,
    'outline:',
    '  tasks:',
    ...ids.map(id => `    - {id: ${id}, title: Sort, class: design}`),
    '  options:',
    '    - {name: product-default}',
    FENCE,
    '',
  ].join('\n')

/**
 * The entry of task `id`, whose block names the task `task`, depends on the tasks `depends` and names the pull request
 * `pullRequest` where it is given.
 */
const entryOf = (id: number, task: number, depends: readonly number[] = [], pullRequest?: number): string =>
  [
    `### Task ${id}: Sort`,
    '',
    `${FENCE}yaml`,
    `task: ${task}`,
    ...(pullRequest === undefined ? [] : [`pull_request: ${pullRequest}`]),
    'class: design',
    `depends: [${depends.join(', ')}]`,
    'delivers: []',
    'touches: ["orders::sort_key"]',
    'checks: ["make test-orders"]',
    FENCE,
    '',
  ].join('\n')

/** An outline of task 7 whose option product-default staffs the reviewer of task 7 on fable. */
const DEVIATING_OUTLINE = [
  `${FENCE}yaml`,
  'outline:',
  '  tasks:',
  '    - {id: 7, title: Sort, class: design}',
  '  options:',
  '    - {name: product-default, tasks: {7: {reviewer: fable}}}',
  FENCE,
  '',
].join('\n')

// An order of the owner to skip the approval applies product-default alone. Catches a reader that takes a deviation on
// that option, which then runs a model that the profile does not name.
test('readPlan gives the fault of the outline for an option product-default with tasks.7.reviewer fable', () => {
  expect(readPlan(DEVIATING_OUTLINE + entryOf(7, 7)).faults).toEqual([expect.stringContaining('takes no deviation')])
  expect(readPlan(outlineOf([7]) + entryOf(7, 7)).faults).toEqual([])
})

// The outline block stands inside the entry of task 1. Catches a bound of outlineIn at the end of the plan, which
// finds the block there.
test('readPlan gives the fault of a missing outline for an outline block below the heading Task 1', () => {
  expect(readPlan(entryOf(1, 1) + outlineOf([1])).faults).toContain(
    'The plan has no yaml block with the key outline before its first entry.',
  )
})

/** The outline of task 7 with `option` as its second option, and the entry of task 7. */
const planWith = (option: string): string =>
  outlineOf([7]).replace('    - {name: product-default}', `    - {name: product-default}\n    - ${option}`) +
  entryOf(7, 7)

// Catches a check of an option that takes each text as a level, which would go out with each request of the run, each
// key as a role, which would apply no effort, or a key of the efforts that no run reads, such as default of the profile
// block, which shows the owner an effort that no run takes.
test('readPlan gives the fault of the outline for an option with efforts.tasks.7.implementer hi, for one with the role reviewr and for one with efforts.default low', () => {
  const fault = [expect.stringContaining('The outline: option 2 needs a name')]
  expect(readPlan(planWith('{name: hi-7, efforts: {tasks: {7: {implementer: hi}}}}')).faults).toEqual(fault)
  expect(readPlan(planWith('{name: role-7, efforts: {tasks: {7: {reviewr: low}}}}')).faults).toEqual(fault)
  expect(readPlan(planWith('{name: low-all, efforts: {default: low}}')).faults).toEqual(fault)
  expect(readPlan(planWith('{name: low-7, efforts: {tasks: {7: {implementer: low}}}}')).faults).toEqual([])
})

// A dispatch of task 7 would take a block that another task wrote, and task 9 would reach no entry until its dispatch.
test('checkPlan refuses a block of task 7 that names task 8 and a row of task 9 with no entry', async () => {
  const broken = worldWith({ delivers: '[]' })
  broken.put(`${LANE}/plan.md`, outlineOf([7, 9]) + entryOf(7, 8))
  const sound = worldWith({ delivers: '[]' })
  sound.put(`${LANE}/plan.md`, outlineOf([7]) + entryOf(7, 7))

  const refusal = await checkPlan(broken.ports(), PROJECT, CALL, { lane: 12 }).then(
    () => undefined,
    (error: unknown) => error,
  )

  expect(refusal).toBeInstanceOf(Refusal)
  expect((refusal as Refusal).reason).toContain('Task 7:')
  expect((refusal as Refusal).reason).toContain('Task 9:')
  await checkPlan(sound.ports(), PROJECT, CALL, { lane: 12 })
})

test('checkPlan names a closed id in delivers and not the open id beside it', async () => {
  const world = worldWith({ delivers: '[R-0001, R-0002]' })

  const refusal = await checkPlan(world.ports(), PROJECT, CALL, { lane: 12 }).then(
    () => undefined,
    (error: unknown) => error,
  )

  expect(refusal).toBeInstanceOf(Refusal)
  expect((refusal as Refusal).reason).toContain('R-0001')
  expect((refusal as Refusal).reason).not.toContain('R-0002')
})

// The plan of worldWith with the class docs in the block, so the class is the one fault.
test('checkPlan refuses a task block whose class differs from the class of its outline row', async () => {
  const world = worldWith({ delivers: '[R-0002]', blockClass: 'docs' })
  const check = checkPlan(world.ports(), PROJECT, CALL, { lane: 12 })

  await expect(check).rejects.toBeInstanceOf(Refusal)
  await expect(check).rejects.toThrow('class docs')
})

// The state holds task 7 as design from an earlier pass, and the row and the block of the plan now say docs.
test('checkPlan writes the class of the block into an open task and leaves a running task its class', async () => {
  const plan = { delivers: '[R-0002]', rowClass: 'docs', blockClass: 'docs' }
  const open = worldWith({ ...plan, tasks: taskAt('open') })
  const running = worldWith({ ...plan, tasks: taskAt('running') })

  await checkPlan(open.ports(), PROJECT, CALL, { lane: 12 })
  await checkPlan(running.ports(), PROJECT, CALL, { lane: 12 })

  expect((await laneState(open, LANE)).tasks[7]?.class).toBe('docs')
  expect((await laneState(running, LANE)).tasks[7]?.class).toBe('design')
})

/** A task of the class design at the state `state`, as YAML text. */
const row = (state: string): string => `{state: ${state}, class: design, round: 0, commits: []}`
const RUN = '{state: ended, role: reader, model: opus, brief: /product/b.md}'

// Catches a plan whose next_task turns null forever and an id that a reference cannot name.
test('checkPlan refuses a task 0, a task that depends on itself and two tasks that depend on each other', async () => {
  const world = worldWith({ delivers: '[]' })
  world.put(`${LANE}/plan.md`, outlineOf([0, 7, 8, 9]) + entryOf(0, 0) + entryOf(7, 7, [7]) + entryOf(8, 8, [9]) + entryOf(9, 9, [8]))
  const refusal = await checkPlan(world.ports(), PROJECT, CALL, { lane: 12 }).then(() => undefined, (error: unknown) => error)
  expect(refusal).toBeInstanceOf(Refusal)
  expect((refusal as Refusal).reason).toContain('Task 0:')
  expect((refusal as Refusal).reason).toContain('Task 7:')
  expect((refusal as Refusal).reason).toContain('Task 8:')
  expect((refusal as Refusal).reason).toContain('Task 9:')
})

/** The block of a plan that cuts its tasks into pull requests, with a row for each of `titles`. */
const cutOf = (titles: readonly string[]): string =>
  [`${FENCE}yaml`, 'pull_requests:', ...titles.map(title => `  - {title: ${title}}`), FENCE, ''].join('\n')

// Each refused plan lacks one check of the cut, so a check that the module skips lets its plan pass, and a check that
// names another fault misses the text that the plan expects. A check that skips each plan with no block passes the
// plan with no block, a read of a block that does not parse as no block passes that plan, and a block that keeps 1.5
// names row 2 alone.
test('checkPlan passes tasks 7 and 8 in the pull requests 1 and 2 of two rows, and refuses each cut with a fault that names its row or its task', async () => {
  const titles = ['A stable order of the order list', 'The order of the list in the API reference']
  const check = (cut: string, seven?: number, eight?: number): Promise<string> => {
    const world = worldWith({ delivers: '[]' })
    world.put(`${LANE}/plan.md`, outlineOf([7, 8]) + cut + entryOf(7, 7, [], seven) + entryOf(8, 8, [], eight))
    return checkPlan(world.ports(), PROJECT, CALL, { lane: 12 })
  }

  await check(cutOf(titles), 1, 2)
  await expect(check(cutOf(titles), 1, 1)).rejects.toThrow('row 2 of pull_requests')
  await expect(check('', 1)).rejects.toThrow('Task 7:')
  await expect(check(cutOf(['A stable order of the order list', "' '"]), 1, 2)).rejects.toThrow('row 2 of pull_requests')
  await expect(check(cutOf(titles), 2, 1)).rejects.toThrow('Task 8:')
  await expect(check(cutOf(titles), 1)).rejects.toThrow('Task 8:')
  await expect(check(cutOf(titles), 1, 3)).rejects.toThrow('Task 8:')
  await expect(check(cutOf(['Order: stable']))).rejects.toThrow('does not parse')
  await expect(check(cutOf(titles), 1, 1.5)).rejects.toThrow('Task 8: the key pull_request of the block is not a row number')
})

// The plan holds task 7 alone. Catches a fold that leaves a stale open task for next_task, one that loses a task that
// ran or got a dispatch, a dispatch match that misses the padded 09 of a reference, an unrelated dispatch that blocks
// a removal, a removal that leaves a ruling of task 9 behind to drop a later task 9, and a revised ruling that blocks
// a removal while no later task of the id could inherit it.
test('checkPlan removes an open task that the plan no longer holds, also one whose ruling a later ruling revised, and refuses a running one or an open one with a dispatch or a ruling in force', async () => {
  const stale = worldWith({ delivers: '[R-0002]', tasks: `{7: ${row('open')}, 9: ${row('open')}}`, dispatches: `{012/-/spec/1: ${RUN}}` })
  const ran = worldWith({ delivers: '[R-0002]', tasks: `{7: ${row('open')}, 8: ${row('running')}}` })
  const named = worldWith({ delivers: '[R-0002]', tasks: `{7: ${row('open')}, 9: ${row('open')}}`, dispatches: `{012/09/other/1: ${RUN}}` })
  const ruled = worldWith({ delivers: '[R-0002]', tasks: `{7: ${row('open')}, 9: ${row('open')}}` })
  ruled.put(`${LANE}/ledger/rulings.yaml`, '- {id: K-001, at: 2026-11-17T07:00Z, by: controller, task: 9, text: Drop it, reason: a}\n')
  const revised = worldWith({ delivers: '[R-0002]', tasks: `{7: ${row('open')}, 9: ${row('open')}}` })
  revised.put(
    `${LANE}/ledger/rulings.yaml`,
    '- {id: K-001, at: 2026-11-17T07:00Z, by: controller, task: 9, text: Drop it, reason: a}\n' +
      '- {id: K-002, at: 2026-11-17T07:10Z, by: controller, text: Sort by the order date, reason: b, revises: K-001}\n',
  )
  await checkPlan(stale.ports(), PROJECT, CALL, { lane: 12 })
  expect(Object.keys((await laneState(stale, LANE)).tasks)).toEqual(['7'])
  await expect(checkPlan(ran.ports(), PROJECT, CALL, { lane: 12 })).rejects.toThrow('Task 8:')
  await expect(checkPlan(named.ports(), PROJECT, CALL, { lane: 12 })).rejects.toThrow('Task 9:')
  await expect(checkPlan(ruled.ports(), PROJECT, CALL, { lane: 12 })).rejects.toThrow('Task 9:')
  await checkPlan(revised.ports(), PROJECT, CALL, { lane: 12 })
  expect(Object.keys((await laneState(revised, LANE)).tasks)).toEqual(['7'])
})

const BROKEN_8 = ['### Task 8: Sort', '', `${FENCE}yaml`, 'task: 8', 'class: design', FENCE, ''].join('\n')

// The plan holds an entry for the running task 8 whose block lacks four of its keys.
// Catches a fault for a dropped task that reads the blocks and tells the author that the entry of task 8 is missing.
test('checkPlan gives the running task 8 with a broken block the faults of the block and not the fault of a dropped task', async () => {
  const world = worldWith({ delivers: '[]', tasks: `{7: ${row('open')}, 8: ${row('running')}}` })
  world.put(`${LANE}/plan.md`, outlineOf([7, 8]) + entryOf(7, 7) + BROKEN_8)
  const refusal = await checkPlan(world.ports(), PROJECT, CALL, { lane: 12 }).then(() => undefined, (error: unknown) => error)
  expect((refusal as Refusal).reason).toContain('Task 8: the block lacks the key depends.')
  expect((refusal as Refusal).reason).not.toContain('the plan has no entry for it')
})

// Catches a failed recheck that leaves the pass of an earlier text in force for the move out of plan and each dispatch.
test('checkPlan takes back the pass of lane 012 when a later check of its plan faults', async () => {
  const world = worldWith({ delivers: '[R-0002]' })
  await checkPlan(world.ports(), PROJECT, CALL, { lane: 12 })
  world.put(`${LANE}/plan.md`, outlineOf([7, 9]) + entryOf(7, 7))
  await expect(checkPlan(world.ports(), PROJECT, CALL, { lane: 12 })).rejects.toThrow('Task 9:')
  expect((await laneState(world, LANE)).plan_checked).toBeUndefined()
})
