import { expect, test } from 'claude-code/testing'
import { fill } from '../hooks/core/brief'
import { dispatch } from '../hooks/core/dispatch'
import { laneOf, readState } from '../hooks/core/lanes'
import { checkPlan } from '../hooks/core/plan'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { addRuling } from '../hooks/core/rulings'
import { decideSpawn, recordSpawn } from '../hooks/core/spawn'
import { apply, propose } from '../hooks/core/staffing'
import type { PrepFile, Profile } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'

// Each role runs on opus, and the third fix round on a Fable-type model.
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
    escalation: 'claude-fable-5-2',
    fable_models: ['claude-fable-*'],
    fable_limit: 0,
    estimates: { author: 1, implementer: 1, reviewer: 1, fix_rate: 0 },
  },
}
const PROJECT: Project = { product: '/product', root: '/product/pipeline', gitDir: '/product/.git', profile: PROFILE }
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'

/** Lane 012 of a project at `state`, with an entry for task 7 and the templates of the author, fix and implementer. */
async function laneAt(state: string): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  world.folder('/product/.git')
  // A dispatch binds the session, which finds its project through the git directory of its working directory.
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  await world.store.set('projects', { '/product/.git': '/product' })
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE}/ledger/state.yaml`, state)
  world.put(`${LANE}/plan.md`, '### Task 7: Stable sort key for the order list\n\nSort the orders by a stable key.\n')
  world.put('/plugin/kit/brief-author.md', 'Dispatch {{ref}}.\n')
  world.put('/plugin/kit/brief-fix.md', 'Dispatch {{ref}}.\n')
  world.put('/plugin/kit/brief-implementer.md', '{{rulings}}\n')
  return world
}

async function dispatchIn(world: World, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  return parse(await dispatch(world.ports(), PROJECT, CALL, { lane: 12, ...input })) as Record<string, unknown>
}

// K-003 revises K-001, and K-002 is a ruling of task 8.
test('the brief of task 7 carries its ruling in force and neither a revised ruling nor one of task 8', async () => {
  const world = await laneAt(
    'stage: tasks\nplan_checked: true\ntasks: {7: {state: open, class: design, round: 0, commits: []}}\n',
  )
  world.put(
    `${LANE}/ledger/rulings.yaml`,
    [
      '- {id: K-001, at: 2026-11-17T08:00Z, by: controller, task: 7, text: Sort by the order id, reason: a}',
      '- {id: K-002, at: 2026-11-17T08:10Z, by: controller, task: 8, text: Keep the CSV export, reason: b}',
      '- {id: K-003, at: 2026-11-17T08:20Z, by: controller, task: 7, text: Sort by the order date, reason: c, ' +
        'revises: K-001}',
      '',
    ].join('\n'),
  )

  await dispatchIn(world, { purpose: 'implement', task: 7 })

  const brief = await world.files.read(`${LANE}/tasks/07/brief.md`)
  expect(brief).toContain('Sort by the order date')
  expect(brief).not.toContain('Sort by the order id')
  expect(brief).not.toContain('Keep the CSV export')
})

test('fill refuses a template slot with no value by its name and fills a template whose slots all have one', () => {
  expect(() => fill('{{entry}} {{round}}', { entry: 'x' })).toThrow(Refusal)
  expect(() => fill('{{entry}} {{round}}', { entry: 'x' })).toThrow('{{round}}')
  expect(fill('{{entry}} {{round}}', { entry: 'x', round: '2' })).toBe('x 2')
})

// Task 7 after its first fix round, whose implementer ran as the agent a1.
const AFTER_ROUND_1 = [
  'stage: tasks',
  'plan_checked: true',
  'tasks: {7: {state: fixes, class: design, round: 1, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a1}`,
  '',
].join('\n')

test('a fix resumes the implementer at round 2, starts on the escalation model at 3, needs a ruling at 4', async () => {
  const world = await laneAt(AFTER_ROUND_1)
  const fix = { purpose: 'fix', task: 7 }

  expect(await dispatchIn(world, fix)).toMatchObject({ ref: '012/07/fix/2', action: 'resume', agent: 'a1' })
  const escalation = { ref: '012/07/fix/3', action: 'start', model: 'claude-fable-5-2' }
  expect(await dispatchIn(world, fix)).toMatchObject(escalation)
  await expect(dispatchIn(world, fix)).rejects.toThrow('needs a ruling')

  const ruling = { lane: 12, by: 'controller', task: 7, text: 'One more round', reason: 'One case is left.' }
  await addRuling(world.ports(), PROJECT, CALL, ruling)
  expect(await dispatchIn(world, fix)).toMatchObject({ ref: '012/07/fix/4', action: 'resume' })
})

test("an outline resumes the agent of the lane's spec run and starts an author where no author ran", async () => {
  const afterSpec = await laneAt(
    'stage: outline\ntasks: {}\ndispatches:\n' +
      `  012/-/spec/1: {state: ended, role: author, model: opus, brief: ${LANE}/spec-brief.md, agent: w1}\n`,
  )
  const unwritten = await laneAt('stage: outline\ntasks: {}\ndispatches: {}\n')

  expect(await dispatchIn(afterSpec, { purpose: 'outline' })).toMatchObject({ action: 'resume', agent: 'w1' })
  expect(await dispatchIn(unwritten, { purpose: 'outline' })).toMatchObject({ action: 'start' })
})

const FENCE = '```'
const CHECKED_PLAN = [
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
  'detail: full',
  'depends: []',
  'delivers: []',
  'touches: ["orders::sort_key"]',
  'checks: ["make test-orders"]',
  FENCE,
  '',
].join('\n')

// A git call on the product repository with a literal pathspec is a step of a commit. Its status answers a change, so
// an operation that took the path of a commit would also commit.
test('the staffing, the plan check, a ruling, a dispatch and a spawn of a lane make no commit', async () => {
  const world = await laneAt('stage: plan\ntasks: {}\n')
  world.put(`${LANE}/plan.md`, CHECKED_PLAN)
  const steps: string[] = []
  world.script(['git', '-C', '/product', '--literal-pathspecs'], argv => {
    steps.push(argv[4] ?? '')
    return { exitCode: 0, stdout: 'M  pipeline/lanes/012-batch-15-api/ledger/state.yaml\n', stderr: '' }
  })
  const ports = world.ports()

  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'recommended' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await addRuling(ports, PROJECT, CALL, { lane: 12, by: 'controller', task: 7, text: 'Sort by date', reason: 'r' })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  await recordSpawn(ports, CALL, '012/07/implement/1', 'a1', 'opus')

  expect(steps).toEqual([])
  const state = await readState(ports, await laneOf(ports, PROJECT, 12))
  expect(state.dispatches['012/07/implement/1']?.state).toBe('started')
})

/** Task 7 after fix round 1, whose resume of the implementer a1 is at `state`. */
const afterFix1 = (state: string): string =>
  [
    'stage: tasks',
    'plan_checked: true',
    'tasks: {7: {state: running, class: design, round: 1, commits: []}}',
    'dispatches:',
    `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a1}`,
    `  012/07/fix/1: {state: ${state}, role: implementer, model: opus, brief: ${LANE}/fix-1.md, agent: a1}`,
    '',
  ].join('\n')

test('a fresh fix takes its round again while the resume of the round has not started, and else the next', async () => {
  const fresh = { purpose: 'fix', task: 7, fresh: true }

  expect(await dispatchIn(await laneAt(afterFix1('prepared')), fresh)).toMatchObject({
    ref: '012/07/fix/1',
    action: 'start',
    model: 'opus',
  })
  expect(await dispatchIn(await laneAt(afterFix1('started')), fresh)).toMatchObject({
    ref: '012/07/fix/2',
    action: 'start',
  })
})

// A prepared start of the implementer of task 7, and a prepared resume of the agent a1 for its fix round 2.
const PREPARED = [
  'stage: tasks',
  'tasks: {7: {state: running, class: design, round: 2, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: prepared, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md}`,
  `  012/07/fix/2: {state: prepared, role: implementer, model: opus, brief: ${LANE}/fix-2.md, agent: a1}`,
  '',
].join('\n')
const IMPLEMENT = 'Dispatch 012/07/implement/1. Read your brief and follow it.'
const FIX_2 = 'Dispatch 012/07/fix/2. Read your brief and follow it.'

test('a spawn of a dispatch is denied for the agent type of another role and passes for its own', async () => {
  const ports = (await laneAt(PREPARED)).ports()

  expect(await decideSpawn(ports, CALL, { subagentType: 'pipeline:reviewer', prompt: IMPLEMENT })).toEqual({
    deny: expect.stringContaining('is a run of the role implementer'),
  })
  expect(await decideSpawn(ports, CALL, { subagentType: 'pipeline:implementer', prompt: IMPLEMENT })).toEqual({
    ref: '012/07/implement/1',
    model: 'opus',
  })
})

test('a resume of a dispatch is denied for an agent other than the one it names and passes for that one', async () => {
  const ports = (await laneAt(PREPARED)).ports()
  const spawn = { subagentType: 'pipeline:implementer', prompt: FIX_2 }

  expect(await decideSpawn(ports, CALL, { ...spawn, resumeAgentId: 'a2' })).toEqual({
    deny: expect.stringContaining('prepared a resume of the agent a1'),
  })
  expect(await decideSpawn(ports, CALL, { ...spawn, resumeAgentId: 'a1' })).toEqual({ ref: '012/07/fix/2' })
})

const PREP = '/product/pipeline/preps/batch-15'
const LOCK = '/product/.git/pipeline.lock'

// A lock folder of 10 seconds stands for the lane opening of another session, which writes prep.yaml under the lock.
test("the dispatch and the spawn of a prep's run wait for the lock that a lane opening of the prep holds", async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put(`${PREP}/prep.yaml`, 'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n')
  world.put(`${PREP}/brief-collect.md`, 'Collect the open items of the register.\n')
  const ports = world.ports()
  const collect = { prep: 'batch-15', purpose: 'collect', brief: `${PREP}/brief-collect.md` }

  world.folder(LOCK, world.now - 10_000)
  await expect(dispatch(ports, PROJECT, CALL, collect)).rejects.toThrow('stayed taken')
  await ports.host.run(['rmdir', LOCK])
  await dispatch(ports, PROJECT, CALL, collect)
  world.folder(LOCK, world.now - 10_000)
  await expect(recordSpawn(ports, CALL, 'batch-15/-/collect/1', 'r1', 'opus')).rejects.toThrow('stayed taken')

  const prep = parse(await world.files.read(`${PREP}/prep.yaml`)) as PrepFile
  expect(prep.dispatches?.['batch-15/-/collect/1']?.state).toBe('prepared')
})
