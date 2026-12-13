import { expect, test } from 'claude-code/testing'
import type { Ports } from '../hooks/core/ports'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { apply, propose } from '../hooks/core/staffing'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { PLAN_7_AND_8 } from './support/plans'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneState, laneStateText } from './support/records'

const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANES = '/product/pipeline/lanes'
const LANE = `${LANES}/014-batch-15-api`
const FENCE = '```'
const RECOMMENDED = '{name: product-default}'
const FABLE_ON_7 = '{name: fable-on-7, tasks: {7: {implementer: fable}}}'
const HAIKU_ON_7 = '{name: haiku-on-7, tasks: {7: {implementer: claude-haiku-4-5}}}'

/** The ports of `world` with the profile of `project` on record, which staffing_propose and staffing_apply read. */
function portsUnder(world: World, project: Project): Ports {
  world.put('/product/pipeline/project.yaml', print(project.profile))
  return world.ports()
}

/** Lane 014 with the state `state` and a plan of task 7 of the class design, whose outline offers `options`. */
function worldWithPlan(options = [RECOMMENDED], state = 'stage: outline\ntasks: {}\n'): World {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put(`${LANES}/014-batch-15-api/lane.yaml`, 'lane: 14\nkind: plan\ncode: api\n')
  world.put(`${LANES}/014-batch-15-api/ledger/state.yaml`, laneStateText(state))
  world.put(
    `${LANES}/014-batch-15-api/plan.md`,
    [
      `${FENCE}yaml`,
      'outline:',
      '  tasks:',
      '    - {id: 7, title: Stable sort key for the order list, class: design}',
      '  options:',
      ...options.map(option => `    - ${option}`),
      FENCE,
      '',
    ].join('\n'),
  )
  return world
}

// The profile staffs each run on opus. Catches a proposal that still applies an option with no word of the owner.
test('staffing_propose under a profile that staffs each run on opus writes waiting for product-default', async () => {
  const world = worldWithPlan()
  world.put(`${LANE}/plan.md`, PLAN_7_AND_8)
  const answer = parse(await propose(portsUnder(world, PROJECT), PROJECT, CALL, { lane: 14 }))
  expect(answer).toMatchObject({ state: 'waiting' })
  expect((await laneState(world, LANE)).staffing).toEqual({ state: 'waiting', option: 'product-default' })
})

// Catches a blank text taken as the owner's words, which would apply an option with no word of the owner.
test('staffing_apply refuses the words of a space and applies product-default with the words go', async () => {
  const world = worldWithPlan()
  const ports = portsUnder(world, PROJECT)
  const blank = apply(ports, PROJECT, CALL, { lane: 14, option: 'product-default', words: ' ' })
  await expect(blank).rejects.toThrow('not blank')
  await apply(ports, PROJECT, CALL, { lane: 14, option: 'product-default', words: 'go' })
  expect((await laneState(world, LANE)).staffing).toEqual({ state: 'applied', option: 'product-default', words: 'go' })
})

/** Whether lane 014, whose plan passed its check under `staffing`, stays checked after staffing_apply of `option`. */
async function checkedAfter(staffing: string, option: string): Promise<unknown> {
  const state = `stage: tasks\ntasks: {}\nplan_checked: true\nstaffing: ${staffing}\n`
  const world = worldWithPlan([RECOMMENDED, FABLE_ON_7], state)
  await apply(portsUnder(world, PROJECT), PROJECT, CALL, { lane: 14, option, words: 'go' })
  return (await laneState(world, LANE)).plan_checked
}

// A pass of plan_check holds no fact of the staffing. Catches a staffing change that takes the pass back.
test('staffing_apply keeps plan_checked for the same option, another option and another deviation', async () => {
  expect(await checkedAfter('{state: applied, option: product-default}', 'product-default')).toBe(true)
  expect(await checkedAfter('{state: applied, option: product-default}', 'fable-on-7')).toBe(true)
  const other = '{state: applied, option: fable-on-7, tasks: {7: {reviewer: fable}}}'
  expect(await checkedAfter(other, 'fable-on-7')).toBe(true)
})

// Task 7 has a prepared first implement and no started run, and task 8 a started implement and a prepared fix of
// round 2. No pass is on record, as after a plan_check that failed on a closed item of delivers.
const PREPARED_RUNS = [
  'stage: tasks',
  'tasks:',
  '  7: {state: running, class: design, round: 0, commits: []}',
  '  8: {state: running, class: design, round: 2, commits: []}',
  'staffing: {state: applied, option: product-default}',
  'dispatches:',
  `  014/07/implement/1: {state: prepared, role: implementer, model: opus, brief: ${LANES}/014-batch-15-api/b7.md}`,
  `  014/08/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANES}/014-batch-15-api/b8.md, ` +
    'agent: a8, started_at: 2026-11-17T07:00:00Z}',
  `  014/08/fix/2: {state: prepared, role: implementer, model: opus, brief: ${LANES}/014-batch-15-api/f8.md, agent: a8}`,
  '',
].join('\n')

// Catches a staffing change that leaves a run prepared under the old staffing to start on its old model once
// plan_check passes the same text, also where no pass is on record, an ended first implement that leaves task 7 at
// running, where next_task passes it over, and an ended fix that uses up round 2 of task 8 on the way to the
// escalation.
test('staffing_apply of fable-on-7 ends the prepared runs of tasks 7 and 8 of lane 014, sets task 7 back to open and task 8 back to round 1', async () => {
  const world = worldWithPlan([RECOMMENDED, FABLE_ON_7], PREPARED_RUNS)
  await apply(portsUnder(world, PROJECT), PROJECT, CALL, { lane: 14, option: 'fable-on-7', words: 'go' })
  const state = await laneState(world, LANE)
  expect(state.dispatches['014/07/implement/1']?.state).toBe('ended')
  expect(state.dispatches['014/08/fix/2']?.state).toBe('ended')
  expect(state.tasks[7]).toEqual({ state: 'open', class: 'design', round: 0, commits: [] })
  expect(state.tasks[8]).toEqual({ state: 'fixes', class: 'design', round: 1, commits: [] })
})

// The start record of implement/1 of task 7 failed, and the controller handed in its report with report_submit and its
// ref, so the run has a report and no started_at. Its fix/1 of round 1 is prepared.
const REPORTED_UNRECORDED = [
  'stage: tasks',
  'tasks:',
  '  7: {state: running, class: design, round: 1, commits: []}',
  'staffing: {state: applied, option: product-default}',
  'dispatches:',
  `  014/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANES}/014-batch-15-api/b7.md, ` +
    `report: ${LANES}/014-batch-15-api/tasks/07/report.md}`,
  `  014/07/fix/1: {state: prepared, role: implementer, model: opus, brief: ${LANES}/014-batch-15-api/f7.md}`,
  '',
].join('\n')

// Catches a check of started_at alone, which reads the implement/1 that ran as never started and sends task 7 back to
// open, where plan_check overwrites its class and next_task names it again.
test('staffing_apply of fable-on-7 ends fix/1 of task 7, whose implement/1 has a report and no started_at, and sets task 7 to fixes at round 0', async () => {
  const world = worldWithPlan([RECOMMENDED, FABLE_ON_7], REPORTED_UNRECORDED)
  await apply(portsUnder(world, PROJECT), PROJECT, CALL, { lane: 14, option: 'fable-on-7', words: 'go' })
  const state = await laneState(world, LANE)
  expect(state.tasks[7]).toEqual({ state: 'fixes', class: 'design', round: 0, commits: [] })
})

test('staffing_propose refuses an option on a model below the floor or of no known family', async () => {
  const unknown = '{name: other-on-7, tasks: {7: {implementer: gpt-6}}}'
  const proposal = (options: string[]): Promise<string> =>
    propose(portsUnder(worldWithPlan(options), PROJECT), PROJECT, CALL, { lane: 14 })

  await expect(proposal([RECOMMENDED, HAIKU_ON_7])).rejects.toBeInstanceOf(Refusal)
  await expect(proposal([RECOMMENDED, unknown])).rejects.toBeInstanceOf(Refusal)
  await proposal([RECOMMENDED, FABLE_ON_7])
})

test('staffing_apply refuses an option on a model below the floor', async () => {
  const world = worldWithPlan([RECOMMENDED, HAIKU_ON_7])
  const applied = apply(portsUnder(world, PROJECT), PROJECT, CALL, { lane: 14, option: 'haiku-on-7', words: 'go' })

  await expect(applied).rejects.toBeInstanceOf(Refusal)
  await expect(applied).rejects.toThrow('tasks.7.implementer')
})

// The owner applied an option with words, and the author ran outline again, after which the controller proposes anew.
// A proposal applies nothing, so it takes the place of each applied staffing. Catches a proposal that names no
// replaced staffing where the owner applied product-default.
test('staffing_propose names the applied option of the owner that it replaced, fable-on-7 and product-default alike', async () => {
  const applied = (option: string): string =>
    `stage: outline\ntasks: {}\nstaffing: {state: applied, option: ${option}, words: take fable}\n`
  const proposal = async (option: string): Promise<unknown> => {
    const world = worldWithPlan([RECOMMENDED, FABLE_ON_7], applied(option))
    return parse(await propose(portsUnder(world, PROJECT), PROJECT, CALL, { lane: 14 }))
  }

  expect(await proposal('fable-on-7')).toMatchObject({ replaced: { option: 'fable-on-7', words: 'take fable' } })
  expect(await proposal('product-default')).toMatchObject({ replaced: { option: 'product-default', words: 'take fable' } })
})

// Catches a table that reads no class, which would show the owner the default model for a task whose class the profile
// staffs on another, and a table that leaves the efforts out or reads them under another role than the dispatch, so
// that the owner approves an effort that the table does not show.
test('staffing_propose names opus for task 7 of the class design and fable at the effort low for task 8 of the class docs under classes.docs.implementer fable and efforts.classes.docs.implementer low', async () => {
  const classes = { docs: { text: 'Tasks that change texts alone.', implementer: 'fable' } }
  const efforts = { classes: { docs: { implementer: 'low' as const } } }
  const project: Project = { ...PROJECT, profile: { ...PROFILE, staffing: { ...PROFILE.staffing, classes, efforts } } }
  const world = worldWithPlan()
  const outline = [
    `${FENCE}yaml`,
    'outline:',
    '  tasks:',
    '    - {id: 7, title: Stable sort key for the order list, class: design}',
    '    - {id: 8, title: Describe the sort key, class: docs}',
    '  options:',
    `    - ${RECOMMENDED}`,
    FENCE,
    '',
  ]
  world.put(`${LANE}/plan.md`, outline.join('\n'))

  const answer = parse(await propose(portsUnder(world, project), project, CALL, { lane: 14 })) as {
    tasks: Array<Record<string, unknown>>
  }
  expect(answer).toMatchObject({
    tasks: [
      { task: 7, class: 'design', implementer: 'opus', reviewer: 'opus' },
      { task: 8, class: 'docs', implementer: 'fable', reviewer: 'opus' },
    ],
  })
  expect(answer.tasks[0]).not.toHaveProperty('efforts')
  expect(answer.tasks[1]?.['efforts']).toEqual({ implementer: 'low' })
})

// Catches a lookup in which the entry of the run implement wins over the class.
test('staffing_apply answers the implementer of task 7 of the class design on fable under classes.design.implementer fable and runs.implement opus', async () => {
  const classes = { design: { text: 'Tasks that change a design.', implementer: 'fable' } }
  const staffing = { ...PROFILE.staffing, classes, runs: { implement: 'opus' } }
  const project: Project = { ...PROJECT, profile: { ...PROFILE, staffing } }

  const input = { lane: 14, option: 'product-default', words: 'go' }
  const answer = await apply(portsUnder(worldWithPlan(), project), project, CALL, input)
  expect(parse(answer)).toMatchObject({ tasks: [{ task: 7, implementer: 'fable' }] })
})
