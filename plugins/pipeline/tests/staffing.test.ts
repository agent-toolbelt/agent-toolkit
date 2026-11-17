import { expect, test } from 'claude-code/testing'
import { laneOf, readState } from '../hooks/core/lanes'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { apply, propose } from '../hooks/core/staffing'
import type { Profile, State } from '../hooks/core/types'
import { World } from './support/fakes'

// The reviewer of the class design is the one Fable-type model, so the use of a task is one review and half a
// rereview: 100,000 + 0.5 x 100,000 = 150,000.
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
    classes: { design: { reviewer: 'fable' } },
    purposes: {},
    escalation: 'opus',
    fable_models: ['claude-fable-*'],
    fable_limit: 0,
    estimates: { author: 900_000, implementer: 300_000, reviewer: 100_000, fix_rate: 0.5 },
  },
}
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANES = '/product/pipeline/lanes'
const FENCE = '```'
const RECOMMENDED = '{name: recommended}'
const FABLE_ON_7 = '{name: fable-on-7, tasks: {7: {implementer: fable}}}'
const HAIKU_ON_7 = '{name: haiku-on-7, tasks: {7: {implementer: claude-haiku-4-5}}}'

/** The project under the Fable limit `limit`, with `reviewer` as the start value of the reviewer's mean. */
function projectWith(limit: number, reviewer: number): Project {
  const estimates = { ...PROFILE.staffing.estimates, reviewer }
  const profile = { ...PROFILE, staffing: { ...PROFILE.staffing, fable_limit: limit, estimates } }
  return { product: '/product', root: '/product/pipeline', gitDir: '/product/.git', profile }
}

/** Lane 014 with the state `state` and a plan of task 7 of the class design, whose outline offers `options`. */
function worldWithPlan(options = [RECOMMENDED], state = 'stage: outline\ntasks: {}\n'): World {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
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
  await propose(world.ports(), project, CALL, { lane: 14 })
  return (await readState(world.ports(), await laneOf(world.ports(), project, 14))).staffing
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

/** Whether lane 014, whose plan passed its check under `staffing`, stays checked after staffing_apply of `option`. */
async function checkedAfter(staffing: string, option: string): Promise<boolean | undefined> {
  const state = `stage: tasks\ntasks: {}\nplan_checked: true\nstaffing: ${staffing}\n`
  const world = worldWithPlan([RECOMMENDED, FABLE_ON_7], state)
  const project = projectWith(2_000_000, 100_000)
  await apply(world.ports(), project, CALL, { lane: 14, option })
  return (await readState(world.ports(), await laneOf(world.ports(), project, 14))).plan_checked
}

test('staffing_apply drops plan_checked for another option or deviation and keeps it for the same one', async () => {
  expect(await checkedAfter('{state: applied, option: recommended}', 'recommended')).toBe(true)
  expect(await checkedAfter('{state: applied, option: recommended}', 'fable-on-7')).toBeUndefined()
  const other = '{state: applied, option: fable-on-7, tasks: {7: {reviewer: fable}}}'
  expect(await checkedAfter(other, 'fable-on-7')).toBeUndefined()
})

test('staffing_propose refuses an option on a model below the floor or of no known family', async () => {
  const unknown = '{name: other-on-7, tasks: {7: {implementer: gpt-6}}}'
  const project = projectWith(2_000_000, 100_000)
  const proposal = (options: string[]): Promise<string> =>
    propose(worldWithPlan(options).ports(), project, CALL, { lane: 14 })

  await expect(proposal([RECOMMENDED, HAIKU_ON_7])).rejects.toBeInstanceOf(Refusal)
  await expect(proposal([RECOMMENDED, unknown])).rejects.toBeInstanceOf(Refusal)
  await proposal([RECOMMENDED, FABLE_ON_7])
})

test('staffing_apply refuses an option on a model below the floor', async () => {
  const world = worldWithPlan([RECOMMENDED, HAIKU_ON_7])

  await expect(
    apply(world.ports(), projectWith(2_000_000, 100_000), CALL, { lane: 14, option: 'haiku-on-7' }),
  ).rejects.toBeInstanceOf(Refusal)
})

// The option recommended takes 150,000 tokens on Fable-type models, one token above the limit of 149,999.
test("staffing_apply holds an option above the limit for the owner's words and records them", async () => {
  const world = worldWithPlan()
  const project = projectWith(149_999, 100_000)
  const words = 'go ahead with the fable reviews'

  await expect(apply(world.ports(), project, CALL, { lane: 14, option: 'recommended' })).rejects.toBeInstanceOf(Refusal)
  await apply(world.ports(), project, CALL, { lane: 14, option: 'recommended', words })

  expect((await readState(world.ports(), await laneOf(world.ports(), project, 14))).staffing).toEqual({
    state: 'applied',
    option: 'recommended',
    estimate: 150_000,
    words,
  })
})
