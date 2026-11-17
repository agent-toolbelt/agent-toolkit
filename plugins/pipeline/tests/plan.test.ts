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

/** The outline row and the task block of task 7 and the tasks of the lane's state, as YAML text. */
type Fixture = { detail: string; delivers: string; rowClass?: string; blockClass?: string; tasks?: string }

/** Task 7 of the class design in the state of the lane, at the state `state`. */
const taskAt = (state: string): string => `{7: {state: ${state}, class: design, round: 0, commits: []}}`

/** Lane 012 under the applied option recommended, with R-0001 closed, R-0002 open and a plan of task 7. */
function worldWith({ detail, delivers, rowClass = 'design', blockClass = 'design', tasks = '{}' }: Fixture): World {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  world.put(`${LANE}/lane.yaml`, 'lane: 12\nkind: plan\n')
  world.put(
    `${LANE}/ledger/state.yaml`,
    `stage: plan\ntasks: ${tasks}\nstaffing: {state: applied, option: recommended}\n`,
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

  const lane = await laneOf(full.ports(), PROJECT, 12)
  expect((await readState(full.ports(), lane)).tasks).toEqual({
    7: { state: 'open', class: 'design', round: 0, commits: [] },
  })
})

// The plan of the case detail full above with the class docs in the block, so the class is the one fault.
test('checkPlan refuses a task block whose class differs from the class of its outline row', async () => {
  const world = worldWith({ detail: 'full', delivers: '[R-0002]', blockClass: 'docs' })

  await expect(checkPlan(world.ports(), PROJECT, CALL, { lane: 12 })).rejects.toBeInstanceOf(Refusal)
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

  expect((await readState(open.ports(), await laneOf(open.ports(), PROJECT, 12))).tasks[7]?.class).toBe('docs')
  expect((await readState(running.ports(), await laneOf(running.ports(), PROJECT, 12))).tasks[7]?.class).toBe('design')
})
