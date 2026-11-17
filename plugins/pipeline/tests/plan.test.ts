import { expect, test } from 'claude-code/testing'
import { laneOf, readState } from '../hooks/core/lanes'
import { checkPlan } from '../hooks/core/plan'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import type { Profile } from '../hooks/core/types'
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
const FENCE = '```'

/** Lane 012 under the applied option recommended, with R-0001 closed, R-0002 open and a plan of task 7. */
function worldWith(detail: string, delivers: string): World {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  world.put(`${LANE}/lane.yaml`, 'lane: 12\nkind: plan\n')
  world.put(`${LANE}/ledger/state.yaml`, 'stage: plan\ntasks: {}\nstaffing: {state: applied, option: recommended}\n')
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
      '    - {id: 7, title: Stable sort key for the order list, class: design}',
      '  options:',
      '    - {name: recommended}',
      FENCE,
      '',
      '### Task 7: Stable sort key for the order list',
      '',
      `${FENCE}yaml`,
      'task: 7',
      'class: design',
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

test('checkPlan names a closed id in delivers and not the open id beside it', async () => {
  const world = worldWith('full', '[R-0001, R-0002]')

  const refusal = await checkPlan(world.ports(), PROJECT, CALL, { lane: 12 }).then(
    () => undefined,
    (error: unknown) => error,
  )

  expect(refusal).toBeInstanceOf(Refusal)
  expect((refusal as Refusal).reason).toContain('R-0001')
  expect((refusal as Refusal).reason).not.toContain('R-0002')
})

test('checkPlan refuses detail contract under an opus implementer and passes detail full', async () => {
  const contract = worldWith('contract', '[R-0002]')
  const full = worldWith('full', '[R-0002]')

  await expect(checkPlan(contract.ports(), PROJECT, CALL, { lane: 12 })).rejects.toBeInstanceOf(Refusal)
  await checkPlan(full.ports(), PROJECT, CALL, { lane: 12 })

  const lane = await laneOf(full.ports(), PROJECT, 12)
  expect((await readState(full.ports(), lane)).tasks).toEqual({
    7: { state: 'open', class: 'design', round: 0, commits: [] },
  })
})
