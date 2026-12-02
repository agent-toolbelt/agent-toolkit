import { expect, test } from 'claude-code/testing'
import { checkPlan } from '../hooks/core/plan'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { whileWaiting } from './support/lock'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneState } from './support/records'

const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
const FENCE = '```'

/** The outline row and the task block of task 7 and the tasks and the dispatches of the lane's state, as YAML text. */
type Fixture = {
  detail: string
  delivers: string
  rowClass?: string
  blockClass?: string
  tasks?: string
  dispatches?: string
}

/** Task 7 of the class design in the state of the lane, at the state `state`. */
const taskAt = (state: string): string => `{7: {state: ${state}, class: design, round: 0, commits: []}}`

/**
 * Lane 012 under the applied option recommended, with R-0001 closed, R-0002 open, a plan of task 7 and the profile
 * `PROFILE` that a check reads.
 */
function worldWith(fixture: Fixture): World {
  const { detail, delivers, rowClass = 'design', blockClass = 'design', tasks = '{}', dispatches = '{}' } = fixture
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put(`${LANE}/lane.yaml`, 'lane: 12\nkind: plan\n')
  world.put(
    `${LANE}/ledger/state.yaml`,
    `stage: plan\ntasks: ${tasks}\nstaffing: {state: applied, option: recommended}\ndispatches: ${dispatches}\n`,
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
      '    - {name: recommended}',
      FENCE,
      '',
      '### Task 7: Stable sort key for the order list',
      '',
      `${FENCE}yaml`,
      'task: 7',
      `class: ${blockClass}`,
      `detail: ${detail}`,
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
    '    - {name: recommended}',
    FENCE,
    '',
  ].join('\n')

/** The entry of task `id`, whose block names the task `task` and depends on the tasks `depends`. */
const entryOf = (id: number, task: number, depends: readonly number[] = []): string =>
  [
    `### Task ${id}: Sort`,
    '',
    `${FENCE}yaml`,
    `task: ${task}`,
    'class: design',
    'detail: full',
    `depends: [${depends.join(', ')}]`,
    'delivers: []',
    'touches: ["orders::sort_key"]',
    'checks: ["make test-orders"]',
    FENCE,
    '',
  ].join('\n')

// A dispatch of task 7 would take a block that another task wrote, and task 9 would reach no entry until its dispatch.
test('checkPlan refuses a block of task 7 that names task 8 and a row of task 9 with no entry', async () => {
  const broken = worldWith({ detail: 'full', delivers: '[]' })
  broken.put(`${LANE}/plan.md`, outlineOf([7, 9]) + entryOf(7, 8))
  const sound = worldWith({ detail: 'full', delivers: '[]' })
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
  const world = worldWith({ detail: 'full', delivers: '[R-0001, R-0002]' })

  const refusal = await checkPlan(world.ports(), PROJECT, CALL, { lane: 12 }).then(
    () => undefined,
    (error: unknown) => error,
  )

  expect(refusal).toBeInstanceOf(Refusal)
  expect((refusal as Refusal).reason).toContain('R-0001')
  expect((refusal as Refusal).reason).not.toContain('R-0002')
})

test('checkPlan refuses detail contract under an opus implementer and passes detail full', async () => {
  const contract = worldWith({ detail: 'contract', delivers: '[R-0002]' })
  const full = worldWith({ detail: 'full', delivers: '[R-0002]' })

  await expect(checkPlan(contract.ports(), PROJECT, CALL, { lane: 12 })).rejects.toBeInstanceOf(Refusal)
  await checkPlan(full.ports(), PROJECT, CALL, { lane: 12 })

  expect((await laneState(full, LANE)).tasks).toEqual({
    7: { state: 'open', class: 'design', round: 0, commits: [] },
  })
})

// profile_set of another session staffs the implementer on claude-fable-5-2 while the check waits for the lock. Catches
// a check that holds task 7 to the detail of the implementer of the profile that it read before the lock, so a
// Fable-type implementer gets a brief at the detail full.
test('checkPlan refuses detail full of task 7 behind a profile_set that staffs the implementer on claude-fable-5-2', async () => {
  const world = worldWith({ detail: 'full', delivers: '[R-0002]' })
  const roles = { ...PROFILE.staffing.roles, implementer: 'claude-fable-5-2' }
  const restaffed = print({ ...PROFILE, staffing: { ...PROFILE.staffing, roles } })
  const ports = whileWaiting(world, () => world.put('/product/pipeline/project.yaml', restaffed))
  await expect(checkPlan(ports, PROJECT, CALL, { lane: 12 })).rejects.toThrow('needs contract')
})

// The plan of the case detail full above with the class docs in the block, so the class is the one fault.
test('checkPlan refuses a task block whose class differs from the class of its outline row', async () => {
  const world = worldWith({ detail: 'full', delivers: '[R-0002]', blockClass: 'docs' })
  const check = checkPlan(world.ports(), PROJECT, CALL, { lane: 12 })

  await expect(check).rejects.toBeInstanceOf(Refusal)
  await expect(check).rejects.toThrow('class docs')
})

test('checkPlan holds an open task to the detail of its implementer and a running task to none', async () => {
  const open = worldWith({ detail: 'contract', delivers: '[R-0002]', tasks: taskAt('open') })
  const running = worldWith({ detail: 'contract', delivers: '[R-0002]', tasks: taskAt('running') })

  await expect(checkPlan(open.ports(), PROJECT, CALL, { lane: 12 })).rejects.toBeInstanceOf(Refusal)
  await checkPlan(running.ports(), PROJECT, CALL, { lane: 12 })
})

// The state holds task 7 as design from an earlier pass, and the row and the block of the plan now say docs.
test('checkPlan writes the class of the block into an open task and leaves a running task its class', async () => {
  const plan = { detail: 'full', delivers: '[R-0002]', rowClass: 'docs', blockClass: 'docs' }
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
  const world = worldWith({ detail: 'full', delivers: '[]' })
  world.put(`${LANE}/plan.md`, outlineOf([0, 7, 8, 9]) + entryOf(0, 0) + entryOf(7, 7, [7]) + entryOf(8, 8, [9]) + entryOf(9, 9, [8]))
  const refusal = await checkPlan(world.ports(), PROJECT, CALL, { lane: 12 }).then(() => undefined, (error: unknown) => error)
  expect(refusal).toBeInstanceOf(Refusal)
  expect((refusal as Refusal).reason).toContain('Task 0:')
  expect((refusal as Refusal).reason).toContain('Task 7:')
  expect((refusal as Refusal).reason).toContain('Task 8:')
  expect((refusal as Refusal).reason).toContain('Task 9:')
})

// The plan holds task 7 alone. Catches a fold that leaves a stale open task for next_task, one that loses a task that
// ran or got a dispatch, a dispatch match that misses the padded 09 of a reference, an unrelated dispatch that blocks
// a removal, a removal that leaves a ruling of task 9 behind to drop a later task 9, and a revised ruling that blocks
// a removal while no later task of the id could inherit it.
test('checkPlan removes an open task that the plan no longer holds, also one whose ruling a later ruling revised, and refuses a running one or an open one with a dispatch or a ruling in force', async () => {
  const stale = worldWith({ detail: 'full', delivers: '[R-0002]', tasks: `{7: ${row('open')}, 9: ${row('open')}}`, dispatches: `{012/-/spec/1: ${RUN}}` })
  const ran = worldWith({ detail: 'full', delivers: '[R-0002]', tasks: `{7: ${row('open')}, 8: ${row('running')}}` })
  const named = worldWith({ detail: 'full', delivers: '[R-0002]', tasks: `{7: ${row('open')}, 9: ${row('open')}}`, dispatches: `{012/09/other/1: ${RUN}}` })
  const ruled = worldWith({ detail: 'full', delivers: '[R-0002]', tasks: `{7: ${row('open')}, 9: ${row('open')}}` })
  ruled.put(`${LANE}/ledger/rulings.yaml`, '- {id: K-001, at: 2026-11-17T07:00Z, by: controller, task: 9, text: Drop it, reason: a}\n')
  const revised = worldWith({ detail: 'full', delivers: '[R-0002]', tasks: `{7: ${row('open')}, 9: ${row('open')}}` })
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

// The plan holds an entry for the running task 8 whose block lacks five of its keys.
// Catches a fault for a dropped task that reads the blocks and tells the author that the entry of task 8 is missing.
test('checkPlan gives the running task 8 with a broken block the faults of the block and not the fault of a dropped task', async () => {
  const world = worldWith({ detail: 'full', delivers: '[]', tasks: `{7: ${row('open')}, 8: ${row('running')}}` })
  world.put(`${LANE}/plan.md`, outlineOf([7, 8]) + entryOf(7, 7) + BROKEN_8)
  const refusal = await checkPlan(world.ports(), PROJECT, CALL, { lane: 12 }).then(() => undefined, (error: unknown) => error)
  expect((refusal as Refusal).reason).toContain('Task 8: the block lacks the key detail.')
  expect((refusal as Refusal).reason).not.toContain('the plan has no entry for it')
})

// Catches a failed recheck that leaves the pass of an earlier text in force for the move out of plan and each dispatch.
test('checkPlan takes back the pass of lane 012 when a later check of its plan faults', async () => {
  const world = worldWith({ detail: 'full', delivers: '[R-0002]' })
  await checkPlan(world.ports(), PROJECT, CALL, { lane: 12 })
  world.put(`${LANE}/plan.md`, outlineOf([7, 9]) + entryOf(7, 7))
  await expect(checkPlan(world.ports(), PROJECT, CALL, { lane: 12 })).rejects.toThrow('Task 9:')
  expect((await laneState(world, LANE)).plan_checked).toBeUndefined()
})
