import { expect, test } from 'claude-code/testing'
import type { Ports } from '../hooks/core/ports'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { apply, propose } from '../hooks/core/staffing'
import type { Profile, State } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { whileWaiting } from './support/lock'
import { productAt } from './support/product'
import { PROFILE as BASE } from './support/profile'
import { laneState } from './support/records'

// The reviewer of the class design is the one Fable-type model, so the use of a task is one review and half a
// rereview: 100,000 + 0.5 x 100,000 = 150,000.
const PROFILE: Profile = {
  ...BASE,
  staffing: {
    ...BASE.staffing,
    classes: { design: { reviewer: 'fable' } },
    estimates: { author: 900_000, implementer: 300_000, reviewer: 100_000, fix_rate: 0.5 },
  },
}
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANES = '/product/pipeline/lanes'
const LANE = `${LANES}/014-batch-15-api`
const FENCE = '```'
const RECOMMENDED = '{name: recommended}'
const FABLE_ON_7 = '{name: fable-on-7, tasks: {7: {implementer: fable}}}'
const HAIKU_ON_7 = '{name: haiku-on-7, tasks: {7: {implementer: claude-haiku-4-5}}}'

/** The project under the Fable limit `limit`, with `reviewer` as the start value of the reviewer's mean. */
function projectWith(limit: number, reviewer: number): Project {
  const estimates = { ...PROFILE.staffing.estimates, reviewer }
  const profile = { ...PROFILE, staffing: { ...PROFILE.staffing, fable_limit: limit, estimates } }
  return { product: '/product', gitDir: '/product/.git', branch: 'main', profile }
}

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
  world.put(`${LANES}/014-batch-15-api/ledger/state.yaml`, state)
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

async function staffingOf(world: World, project: Project): Promise<State['staffing']> {
  await propose(portsUnder(world, project), project, CALL, { lane: 14 })
  return (await laneState(world, LANE)).staffing
}

test('staffing_propose applies an estimate equal to the limit and holds one a token above it', async () => {
  expect(await staffingOf(worldWithPlan(), projectWith(150_000, 100_000))).toEqual({
    state: 'applied',
    option: 'recommended',
    estimate: 150_000,
  })
  expect(await staffingOf(worldWithPlan(), projectWith(149_999, 100_000))).toEqual({
    state: 'waiting',
    option: 'recommended',
    estimate: 150_000,
  })
})

// The closed lane's reviewer mean is (150,000 + 10 + 49,990) / 2 = 100,000 without its cache reads, and the open lane
// and the start value of 1 count for nothing.
test('staffing_propose takes the mean of a role from the closed lanes alone and leaves cache reads out', async () => {
  const world = worldWithPlan()
  world.put(
    `${LANES}/012-batch-14-api/ledger/state.yaml`,
    [
      'stage: close-out',
      'tasks: {}',
      'closed: {landed: 4c893a3, at: 2026-11-16T21:55Z}',
      'usage: {reviewer: {runs: 2, in: 10, cache_write: 150000, cache_read: 999999, out: 49990}}',
      '',
    ].join('\n'),
  )
  world.put(`${LANES}/012-batch-14-api/lane.yaml`, 'lane: 12\nkind: plan\ncode: api\n')
  world.put(
    `${LANES}/013-batch-14-web/ledger/state.yaml`,
    'stage: tasks\ntasks: {}\nusage: {reviewer: {runs: 1, in: 0, cache_write: 5000000, cache_read: 0, out: 0}}\n',
  )
  world.put(`${LANES}/013-batch-14-web/lane.yaml`, 'lane: 13\nkind: plan\ncode: api\n')

  expect((await staffingOf(world, projectWith(2_000_000, 1)))?.estimate).toBe(150_000)
})

/** Lane 014 of the kind `kind` on the code repository api, whose outline holds no task. */
function laneOfKind(kind: string): World {
  const world = worldWithPlan()
  world.put(`${LANES}/014-batch-15-api/lane.yaml`, `lane: 14\nkind: ${kind}\ncode: api\n`)
  world.put(
    `${LANES}/014-batch-15-api/plan.md`,
    `${FENCE}yaml\noutline: {tasks: [], options: [${RECOMMENDED}]}\n${FENCE}\n`,
  )
  return world
}

// The final review, the test-gate scan and the simplify angles are the Fable-type runs at the reviewer mean of 100, so a
// plan lane counts its final review, its test-gate scan and four simplify angles per chunk of the code repository, or
// per source folder where it names no chunks, and at least four: 200 + 4 x 3 x 100 = 1,400 for three chunks,
// 200 + 4 x 2 x 100 = 1,000 for two source folders and no chunks, and 200 + 4 x 100 = 600 for neither.
test('staffing_propose counts the reviewer runs of a plan lane and four angles per chunk or per source folder where it names no chunks, and none for a hotfix lane', async () => {
  const base = projectWith(2_000_000, 100)
  const runs = { 'final-review': 'fable', 'simplify-angle': 'fable', 'test-gate-scan': 'fable' }
  const staffing = { ...base.profile.staffing, runs }
  const api = { name: 'api', path: '/work/shop-api', branch: 'main', sources: [], chunks: ['orders', 'cart', 'tax'] }
  const threeChunks: Project = { ...base, profile: { ...base.profile, staffing, code: [api] } }
  const twoSources = { ...api, sources: ['src/orders', 'src/cart'], chunks: [] }
  const sourcesOnly: Project = { ...base, profile: { ...base.profile, staffing, code: [twoSources] } }
  const noChunks: Project = { ...base, profile: { ...base.profile, staffing, code: [{ ...api, chunks: [] }] } }

  expect((await staffingOf(laneOfKind('plan'), threeChunks))?.estimate).toBe(1_400)
  expect((await staffingOf(laneOfKind('plan'), sourcesOnly))?.estimate).toBe(1_000)
  expect((await staffingOf(laneOfKind('plan'), noChunks))?.estimate).toBe(600)
  expect((await staffingOf(laneOfKind('hotfix'), threeChunks))?.estimate).toBe(0)
})

// The lane has no task, so no class entry counts, and its outline, plan and fold run on the model of the key plan at
// the author mean of 900,000: 3 x 900,000 = 2,700,000. Catches an estimate that counts the key plan once.
test('staffing_propose estimates a plan lane with no task under runs.plan fable at three author runs', async () => {
  const base = projectWith(5_000_000, 100_000)
  const staffing = { ...base.profile.staffing, runs: { plan: 'fable' } }
  const project: Project = { ...base, profile: { ...base.profile, staffing } }

  expect((await staffingOf(laneOfKind('plan'), project))?.estimate).toBe(2_700_000)
})

/** Whether lane 014, whose plan passed its check under `staffing`, stays checked after staffing_apply of `option`. */
async function checkedAfter(staffing: string, option: string): Promise<unknown> {
  const state = `stage: tasks\ntasks: {}\nplan_checked: true\nstaffing: ${staffing}\n`
  const world = worldWithPlan([RECOMMENDED, FABLE_ON_7], state)
  const project = projectWith(2_000_000, 100_000)
  await apply(portsUnder(world, project), project, CALL, { lane: 14, option })
  return (await laneState(world, LANE)).plan_checked
}

test('staffing_apply drops plan_checked for another option or deviation and keeps it for the same one', async () => {
  expect(await checkedAfter('{state: applied, option: recommended}', 'recommended')).toBe(true)
  expect(await checkedAfter('{state: applied, option: recommended}', 'fable-on-7')).toBeUndefined()
  const other = '{state: applied, option: fable-on-7, tasks: {7: {reviewer: fable}}}'
  expect(await checkedAfter(other, 'fable-on-7')).toBeUndefined()
})

// The key tells the controller to run plan_check again, which the drop of plan_checked alone would leave unsaid.
test('a staffing write names plan_check in its answer when it takes the pass back and not when it keeps it', async () => {
  const checked = 'stage: tasks\ntasks: {}\nplan_checked: true\nstaffing: {state: applied, option: recommended}\n'
  const project = projectWith(2_000_000, 100_000)
  const ports = (): Ports => portsUnder(worldWithPlan([RECOMMENDED, FABLE_ON_7], checked), project)
  const keysOf = (answer: string): string[] => Object.keys(parse(answer) as Record<string, unknown>)

  expect(keysOf(await apply(ports(), project, CALL, { lane: 14, option: 'fable-on-7' }))).toContain('plan_check')
  expect(keysOf(await apply(ports(), project, CALL, { lane: 14, option: 'recommended' }))).not.toContain('plan_check')
  const other = checked.replace('option: recommended', 'option: fable-on-7, tasks: {7: {implementer: fable}}')
  const proposedIn = worldWithPlan([RECOMMENDED, FABLE_ON_7], other)
  const proposed = await propose(portsUnder(proposedIn, project), project, CALL, { lane: 14 })
  expect(keysOf(proposed)).toContain('plan_check')
})

// Task 7 has a prepared first implement and no started run, and task 8 a started implement and a prepared fix of
// round 2. No pass is on record, as after a plan_check that failed on a closed item of delivers.
const PREPARED_RUNS = [
  'stage: tasks',
  'tasks:',
  '  7: {state: running, class: design, round: 0, commits: []}',
  '  8: {state: running, class: design, round: 2, commits: []}',
  'staffing: {state: applied, option: recommended}',
  'dispatches:',
  `  014/07/implement/1: {state: prepared, role: implementer, model: opus, brief: ${LANES}/014-batch-15-api/b7.md}`,
  `  014/08/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANES}/014-batch-15-api/b8.md, ` +
    'agent: a8, started_at: 2026-11-17T07:00:00Z}',
  `  014/08/fix/2: {state: prepared, role: implementer, model: opus, brief: ${LANES}/014-batch-15-api/f8.md, agent: a8}`,
  '',
].join('\n')

// Catches a staffing change that leaves a run prepared under the old staffing to start on its old model once
// plan_check passes the same text, also where no pass was on record to take back, an ended first implement that leaves
// task 7 at running, where plan_check no longer holds its detail to the new implementer and next_task passes it over,
// and an ended fix that uses up round 2 of task 8 on the way to the escalation.
test('staffing_apply of fable-on-7 ends the prepared runs of tasks 7 and 8 of lane 014, sets task 7 back to open and task 8 back to round 1', async () => {
  const world = worldWithPlan([RECOMMENDED, FABLE_ON_7], PREPARED_RUNS)
  const project = projectWith(2_000_000, 100_000)
  await apply(portsUnder(world, project), project, CALL, { lane: 14, option: 'fable-on-7' })
  const state = await laneState(world, LANE)
  expect(state.dispatches?.['014/07/implement/1']?.state).toBe('ended')
  expect(state.dispatches?.['014/08/fix/2']?.state).toBe('ended')
  expect(state.tasks[7]).toEqual({ state: 'open', class: 'design', round: 0, commits: [] })
  expect(state.tasks[8]).toEqual({ state: 'fixes', class: 'design', round: 1, commits: [] })
})

// The start record of implement/1 of task 7 failed, and the controller handed in its report with report_submit and its
// ref, so the run has a report and no started_at. Its fix/1 of round 1 is prepared.
const REPORTED_UNRECORDED = [
  'stage: tasks',
  'tasks:',
  '  7: {state: running, class: design, round: 1, commits: []}',
  'staffing: {state: applied, option: recommended}',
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
  const project = projectWith(2_000_000, 100_000)
  await apply(portsUnder(world, project), project, CALL, { lane: 14, option: 'fable-on-7' })
  const state = await laneState(world, LANE)
  expect(state.tasks[7]).toEqual({ state: 'fixes', class: 'design', round: 0, commits: [] })
})

test('staffing_propose refuses an option on a model below the floor or of no known family', async () => {
  const unknown = '{name: other-on-7, tasks: {7: {implementer: gpt-6}}}'
  const project = projectWith(2_000_000, 100_000)
  const proposal = (options: string[]): Promise<string> =>
    propose(portsUnder(worldWithPlan(options), project), project, CALL, { lane: 14 })

  await expect(proposal([RECOMMENDED, HAIKU_ON_7])).rejects.toBeInstanceOf(Refusal)
  await expect(proposal([RECOMMENDED, unknown])).rejects.toBeInstanceOf(Refusal)
  await proposal([RECOMMENDED, FABLE_ON_7])
})

test('staffing_apply refuses an option on a model below the floor', async () => {
  const project = projectWith(2_000_000, 100_000)
  const world = worldWithPlan([RECOMMENDED, HAIKU_ON_7])
  const applied = apply(portsUnder(world, project), project, CALL, { lane: 14, option: 'haiku-on-7' })

  await expect(applied).rejects.toBeInstanceOf(Refusal)
  await expect(applied).rejects.toThrow('tasks.7.implementer')
})

// The option recommended takes 150,000 tokens on Fable-type models, and profile_set of another session lowers the
// Fable limit from 2,000,000 to 0 while the apply waits for the lock. Catches an apply that weighs the estimate against
// the limit of the profile that it read before the lock, which applies the option with no word of the owner.
test("staffing_apply of recommended without the owner's words is refused behind a profile_set that lowers the Fable limit to 0", async () => {
  const world = worldWithPlan()
  const project = projectWith(2_000_000, 100_000)
  portsUnder(world, project)
  const ports = whileWaiting(world, () => world.put('/product/pipeline/project.yaml', print(projectWith(0, 100_000).profile)))
  await expect(apply(ports, project, CALL, { lane: 14, option: 'recommended' })).rejects.toThrow('above the limit 0')
})

// The option recommended takes 150,000 tokens on Fable-type models, one token above the limit of 149,999.
test("staffing_apply holds an option above the limit for the owner's words and records them", async () => {
  const world = worldWithPlan()
  const project = projectWith(149_999, 100_000)
  const words = 'go ahead with the fable reviews'

  const ports = portsUnder(world, project)
  await expect(apply(ports, project, CALL, { lane: 14, option: 'recommended' })).rejects.toBeInstanceOf(Refusal)
  await apply(ports, project, CALL, { lane: 14, option: 'recommended', words })

  expect((await laneState(world, LANE)).staffing).toEqual({
    state: 'applied',
    option: 'recommended',
    estimate: 150_000,
    words,
  })
  const journal = parse(await world.files.read(`${LANES}/014-batch-15-api/ledger/journal.yaml`)) as unknown[]
  expect(journal[journal.length - 1]).toMatchObject({ event: 'staffing', option: 'recommended', words })
})

// The owner applied fable-on-7 with words, and the author ran outline again, after which the controller proposes anew.
test('staffing_propose names the option of the owner that it replaced, and none when recommended was applied', async () => {
  const project = projectWith(2_000_000, 100_000)
  const applied = (option: string): string =>
    `stage: outline\ntasks: {}\nstaffing: {state: applied, option: ${option}, estimate: 150000, words: take fable}\n`
  const proposal = async (option: string): Promise<unknown> => {
    const world = worldWithPlan([RECOMMENDED, FABLE_ON_7], applied(option))
    return parse(await propose(portsUnder(world, project), project, CALL, { lane: 14 }))
  }

  expect(await proposal('fable-on-7')).toMatchObject({ replaced: { option: 'fable-on-7', words: 'take fable' } })
  expect(await proposal('recommended')).not.toHaveProperty('replaced')
})

// The estimate of 300,000 + 0.5 x 300,000 = 450,000 for the Fable-type implementer of task 7 stays under the limit, so
// the option applies without words. Catches a lookup in which the entry of the run implement wins over the class.
test('staffing_apply answers the implementer of task 7 of the class design on fable under classes.design.implementer fable and runs.implement opus', async () => {
  const base = projectWith(2_000_000, 100_000)
  const classes = { design: { implementer: 'fable' } }
  const staffing = { ...base.profile.staffing, classes, runs: { implement: 'opus' } }
  const project: Project = { ...base, profile: { ...base.profile, staffing } }

  const answer = await apply(portsUnder(worldWithPlan(), project), project, CALL, { lane: 14, option: 'recommended' })
  expect(parse(answer)).toMatchObject({ tasks: [{ task: 7, implementer: 'fable' }] })
})
