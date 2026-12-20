import { expect, test } from 'claude-code/testing'
import { fill } from '../hooks/core/brief'
import { dispatch, effortOfRun } from '../hooks/core/dispatch'
import { checkPlan } from '../hooks/core/plan'
import type { Ports } from '../hooks/core/ports'
import { setProfile } from '../hooks/core/profile'
import type { Project } from '../hooks/core/project'
import { fromRecord } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import { submitReport } from '../hooks/core/reports'
import { addRuling } from '../hooks/core/rulings'
import { useProduct } from '../hooks/core/selection'
import { decideSpawn, recordSpawn, releaseStart } from '../hooks/core/spawn'
import { apply, propose } from '../hooks/core/staffing'
import type { Dispatch, PrepFile, Profile, State } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { lastJournalLine } from './support/journal'
import { behindLock, whileWaiting } from './support/lock'
import { PLAN_7_AND_8 } from './support/plans'
import { type PrepLane, putPrep } from './support/preps'
import { productAt } from './support/product'
import { PROFILE as BASE } from './support/profile'
import { laneState, laneStateText, writeLane } from './support/records'

const API = { name: 'api', path: '/work/shop-api', branch: 'main', worktrees: '/work/shop-api.worktrees', setup: [], resume: [] }
// The lanes of these tests work on api, whose row the check of the worktree of a lane run reads. The third fix round
// runs on claude-fable-5-2.
const PROFILE: Profile = { ...BASE, code: [API], staffing: { ...BASE.staffing, escalation: 'claude-fable-5-2' } }
const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
/** The SHA-256 of the plan.md that `laneAt` puts, which a pass of plan_check writes as plan_checked. */
const PLAN_SHA = '82eb01fc4987ae796eaf5fe66aa2f227c955ab54981bf945922e6e509a3a0d9f'
/** A list of stages whose stage `spec` a `hotfix` lane skips, which the cut of a lane brief reads. */
const STAGES = 'stages:\n  - {id: spec, skill: s, skip: [hotfix]}\n  - {id: tasks, skill: s}\n'

/**
 * Lane 012 of a project at `state`, with an entry for task 7, the templates of the author, fix and implementer, the
 * two wrapper templates of a lane run with a supplied brief, and the list STAGES.
 */
async function laneAt(state: string): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  // A dispatch binds the session, which finds its project through the git directory of its working directory.
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put('/plugin/kit/stages.yaml', STAGES)
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE}/ledger/state.yaml`, laneStateText(state))
  world.put(`${LANE}/plan.md`, '### Task 7: Stable sort key for the order list\n\nSort the orders by a stable key.\n')
  world.put('/plugin/kit/brief-author.md', 'Dispatch {{ref}}.\n')
  world.put('/plugin/kit/brief-fix.md', 'Dispatch {{ref}}.\n')
  world.put('/plugin/kit/brief-implementer.md', '{{rulings}}\n')
  world.put('/plugin/kit/brief-wrapper.md', 'Dispatch {{ref}}.\n')
  world.put('/plugin/kit/brief-wrapper-implementer.md', 'Dispatch {{ref}}.\n')
  return world
}

async function dispatchIn(world: World, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  return parse(await dispatch(world.ports(), PROJECT, CALL, { lane: 12, ...input })) as Record<string, unknown>
}

/**
 * Passes the prompt of `answer`, an answer of a dispatch, through the spawn and the record of the start, as the spawn
 * hook does, so that report_submit finds a run that started. A start records the agent `agent`, and a resume the agent
 * that it resumes.
 */
async function started(world: World, answer: Record<string, unknown>, agent: string): Promise<void> {
  const resumed = answer['agent'] as string | undefined
  const prompt = String(answer['prompt'])
  const spawn = { subagentType: String(answer['agent_type']), prompt, resumeAgentId: resumed, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(world.ports(), CALL, spawn)).toMatchObject({ ref: answer['ref'] })
  await recordSpawn(world.ports(), '/product', String(answer['ref']), Number(answer['attempt']), resumed ?? agent, 'opus')
}

// K-003 revises K-001, and K-002 is a ruling of task 8.
test('the brief of task 7 carries its ruling in force and neither a revised ruling nor one of task 8', async () => {
  const world = await laneAt(
    `stage: tasks\nplan_checked: ${PLAN_SHA}\ntasks: {7: {state: open, class: design, round: 0, commits: []}}\n`,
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

test('the brief of a minor pass of lane 012 carries the ruling of task 9 with its task named, the ruling with no task and the revision of a ruling of task 8, and not the revised ruling', async () => {
  const world = await laneAt('stage: minor-pass\ntasks: {}\n')
  world.put(
    `${LANE}/ledger/rulings.yaml`,
    [
      '- {id: K-001, at: 2026-11-17T08:00Z, by: controller, task: 9, text: Keep the CSV export, reason: a}',
      '- {id: K-002, at: 2026-11-17T08:10Z, by: controller, text: Name each sort key, reason: b}',
      '- {id: K-003, at: 2026-11-17T08:20Z, by: controller, task: 8, text: Sort by the order id, reason: c}',
      '- {id: K-004, at: 2026-11-17T08:30Z, by: controller, task: 8, text: Sort by the order date, reason: d, ' +
        'revises: K-003}',
      '',
    ].join('\n'),
  )

  expect(await briefOf(world, { purpose: 'minor-pass' })).toBe(
    '- K-001 (task 9): Keep the CSV export\n- K-002: Name each sort key\n- K-004 (task 8): Sort by the order date\n',
  )
})

const CHECKED_7 = `stage: tasks\nplan_checked: ${PLAN_SHA}\ntasks: {7: {state: open, class: design, round: 0, commits: []}}\n`
const LEGACY_7 = 'stage: tasks\nplan_checked: true\ntasks: {7: {state: open, class: design, round: 0, commits: []}}\n'

// Catches a dispatch that takes a pass for a plan that changed after it, and one that takes plan_checked: true of a
// state from before the digest.
test('a review of task 7 passes on the plan that plan_check passed and is refused after an edit of plan.md or with plan_checked true', async () => {
  const edited = await laneAt(CHECKED_7)
  edited.put(`${LANE}/plan.md`, '### Task 7: Stable sort key for the order list\n\nSort the orders by the order date.\n')
  await expect(dispatchIn(edited, { purpose: 'review', task: 7 })).rejects.toThrow('plan_check')
  await expect(dispatchIn(await laneAt(LEGACY_7), { purpose: 'review', task: 7 })).rejects.toThrow('plan_check')
  const checked = await laneAt(CHECKED_7)
  checked.put('/plugin/kit/brief-reviewer.md', 'Dispatch {{ref}}.\n')
  expect(await dispatchIn(checked, { purpose: 'review', task: 7 })).toMatchObject({ ref: '012/07/review/1' })
})

/** The text of the brief that a dispatch of lane 012 with `input` writes. */
async function briefOf(world: World, input: Record<string, unknown>): Promise<string | undefined> {
  const { ref } = await dispatchIn(world, input)
  const state = await laneState(world, LANE)
  return world.files.read(fromRecord('/product', state.dispatches[String(ref)]?.brief ?? ''))
}

// A mapping where the list belongs stands for a hand edit gone wrong, which a brief must not read as no entries.
test('a brief faults on lane items that hold no list and carries the open items of a list', async () => {
  const world = await laneAt('stage: tasks\nplan_checked: true\ntasks: {}\n')
  world.put('/plugin/kit/brief-implementer.md', '{{items}}\n')
  world.put(`${LANE}/ledger/open-items.yaml`, 'id: L-001\n')

  await expect(dispatchIn(world, { purpose: 'minor-pass' })).rejects.toThrow('holds no list')
  world.put(
    `${LANE}/ledger/open-items.yaml`,
    '- {id: L-001, source: review, title: Name the sort key, site: orders::sort_key, state: open}\n',
  )
  expect(await briefOf(world, { purpose: 'minor-pass' })).toContain('L-001: Name the sort key (orders::sort_key)')
})

test('a fix brief faults on a newest review whose findings hold no list and carries the findings of a list', async () => {
  const world = await laneAt(AFTER_ROUND_1)
  world.put('/plugin/kit/brief-fix.md', '{{findings}}\n')
  const finding = '{severity: critical, title: The sort is unstable, site: orders::sort_key, fix: Add the id}'
  world.put(`${LANE}/tasks/07/review.md`, `---\nfindings: ${finding}\n---\n`)

  await expect(dispatchIn(world, { purpose: 'fix', task: 7 })).rejects.toThrow('holds no list')
  world.put(`${LANE}/tasks/07/review.md`, `---\nfindings: [${finding}]\n---\n`)
  expect(await briefOf(world, { purpose: 'fix', task: 7 })).toContain('critical: The sort is unstable (orders::sort_key)')
})

test('fill refuses a template slot with no value by its name and fills a template whose slots all have one', () => {
  expect(() => fill('{{entry}} {{round}}', { entry: 'x' })).toThrow(Refusal)
  expect(() => fill('{{entry}} {{round}}', { entry: 'x' })).toThrow('{{round}}')
  expect(fill('{{entry}} {{round}}', { entry: 'x', round: '2' })).toBe('x 2')
})

const API_WITH_RULES = {
  name: 'api',
  path: '/work/shop-api',
  branch: 'main',
  worktrees: '/work/shop-api.worktrees',
  setup: [],
  resume: [],
  guidance: 'docs/api.md',
}

// The worktree holds CLAUDE.md and no AGENTS.md, and the profile names the guidance file docs/api.md of api.
// Catches a brief that names an instruction file that the worktree lacks, or leaves out the guidance file of the code
// repository, which the agent then never reads.
test('the brief of implement/1 of task 7 names /work/shop-api/CLAUDE.md and /product/docs/api.md as its instruction files', async () => {
  const world = await laneAt(CHECKED_7)
  world.put('/work/shop-api/CLAUDE.md', '# Rules of the api\n')
  world.put('/product/docs/api.md', '# Guidance of the api\n')
  world.put('/plugin/kit/brief-implementer.md', '{{instructions}}\n')
  const project = { ...PROJECT, profile: { ...PROFILE, code: [API_WITH_RULES] } }
  world.put('/product/pipeline/project.yaml', print(project.profile))
  await dispatch(world.ports(), project, CALL, { lane: 12, purpose: 'implement', task: 7 })
  expect(await world.files.read(`${LANE}/tasks/07/brief.md`)).toBe('- /work/shop-api/CLAUDE.md\n- /product/docs/api.md\n')
})

// Catches a brief that names a guidance file of the profile that the product repository lacks, which the agent then
// fails to read in the middle of its run.
test('an implement of task 7 is refused with docs/api.md named while the product repository lacks the guidance file of api', async () => {
  const world = await laneAt(CHECKED_7)
  world.put('/plugin/kit/brief-implementer.md', '{{instructions}}\n')
  const project = { ...PROJECT, profile: { ...PROFILE, code: [API_WITH_RULES] } }
  world.put('/product/pipeline/project.yaml', print(project.profile))
  await expect(dispatch(world.ports(), project, CALL, { lane: 12, purpose: 'implement', task: 7 })).rejects.toThrow('docs/api.md')
})

// docs/api.md is a tracked symbolic link in /product that leads to /etc/api.md, which the lexical check of the profile
// cannot see. Catches a cut that hands each agent of the lane a file from outside the product as the notes for the code
// repository.
test('an implement whose guidance file links outside the product is refused', async () => {
  const world = await laneAt(CHECKED_7)
  world.put('/product/docs/api.md', '# Rules from elsewhere\n')
  world.script(['realpath', '/product/docs/api.md'], { exitCode: 0, stdout: '/etc/api.md\n', stderr: '' })
  world.put('/plugin/kit/brief-implementer.md', '{{instructions}}\n')
  const project = { ...PROJECT, profile: { ...PROFILE, code: [API_WITH_RULES] } }
  world.put('/product/pipeline/project.yaml', print(project.profile))
  const implement = dispatch(world.ports(), project, CALL, { lane: 12, purpose: 'implement', task: 7 })
  await expect(implement).rejects.toThrow('/etc/api.md')
  expect(await world.files.exists(`${LANE}/tasks/07/brief.md`)).toBe(false)
})

// The controller hands the review of task 7 a brief of its own, and the worktree holds AGENTS.md. Catches a supplied
// lane brief that reaches the agent with no section on the worktree and no instruction files, so that its git commands
// run in the folder where it started.
test('a review of task 7 with the brief /product-briefs/review.md answers a prompt that names its wrapper, which names the worktree, its AGENTS.md and that brief', async () => {
  const world = await laneAt(CHECKED_7)
  world.put('/product-briefs/review.md', 'Review task 7.\n')
  world.put('/work/shop-api/AGENTS.md', '# Rules of the api\n')
  world.put('/plugin/kit/brief-wrapper.md', '{{worktree}}\n{{instructions}}\n{{brief}}\n')
  const { prompt } = await dispatchIn(world, { purpose: 'review', task: 7, brief: '/product-briefs/review.md' })
  const wrapper = `${LANE}/scratch/wrappers/review-07-1.md`
  expect(prompt).toBe(`Dispatch 012/07/review/1. Read your brief at ${wrapper} and follow it.`)
  expect(await world.files.read(wrapper)).toBe('/work/shop-api\n- /work/shop-api/AGENTS.md\n/product-briefs/review.md\n')
})

// The controller cuts the read of lane 012 from a template of its own, which the module cannot check for the rules of
// the worktree. Catches a run cut from a template of the call that reaches the agent with no wrapper, as a check of a
// supplied brief alone would leave it.
test('a read of lane 012 cut from the template /product-briefs/read.md answers a prompt that names its wrapper, which names the cut brief', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put('/product-briefs/read.md', 'Read {{worktree}}.\n')
  world.put('/plugin/kit/brief-wrapper.md', '{{brief}}\n')
  const { prompt } = await dispatchIn(world, { purpose: 'read', template: '/product-briefs/read.md' })
  const wrapper = `${LANE}/scratch/wrappers/read-1.md`
  expect(prompt).toBe(`Dispatch 012/-/read/1. Read your brief at ${wrapper} and follow it.`)
  expect(await world.files.read(wrapper)).toBe(`${LANE}/scratch/briefs/012---read-1.md\n`)
})

// Catches a cut that leaves the slot guidance out of the wrapper, after which fill refuses each dispatch with a brief.
test('a dispatch with a brief file cuts a wrapper that names pipeline/guidance.md of the product', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put('/product-briefs/read.md', 'Read the order list.\n')
  world.put('/plugin/kit/brief-wrapper.md', '{{guidance}}\n')
  await dispatchIn(world, { purpose: 'read', brief: '/product-briefs/read.md' })
  expect(await world.files.read(`${LANE}/scratch/wrappers/read-1.md`)).toBe('/product/pipeline/guidance.md\n')
})

// The reading run of a round on a pull request reads text that parties outside the lane write. Catches a purpose that
// an edit gives the role reader, whose agent holds Bash, and a purpose with no kit template, which refuses each such
// dispatch.
test('a triage-draft of lane 012 with the slots files and lines answers the agent type pipeline:host-reader', async () => {
  const world = await laneAt('stage: landing\ntasks: {}\n')
  world.put('/plugin/kit/brief-triage-draft.md', 'Dispatch {{ref}}.\n{{files}}\n{{lines}}\n')
  const pullRequest = 'https://github.com/acme/shop-api/pull/7'
  const slots = {
    files: `${pullRequest}\n${LANE}/scratch/pull-request-1.text`,
    lines: `${pullRequest}\ncomment 2101 ann MEMBER trusted`,
  }
  expect(await dispatchIn(world, { purpose: 'triage-draft', slots })).toMatchObject({
    agent_type: 'pipeline:host-reader',
  })
})

// The first half catches a slot with no check of the kind of the lane, and the second a check that gives none to each
// lane.
test('the implement brief of a hotfix lane holds none for the spec, and the one of a plan lane holds the path of its spec.md', async () => {
  const hotfix = await laneAt(CHECKED_7)
  hotfix.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: hotfix\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  hotfix.put('/product-briefs/implement.md', '{{spec}}\n')
  await dispatchIn(hotfix, { purpose: 'implement', task: 7, template: '/product-briefs/implement.md' })
  expect(await hotfix.files.read(`${LANE}/tasks/07/brief.md`)).toBe('none\n')

  const plan = await laneAt(CHECKED_7)
  plan.put('/product-briefs/implement.md', '{{spec}}\n')
  await dispatchIn(plan, { purpose: 'implement', task: 7, template: '/product-briefs/implement.md' })
  expect(await plan.files.read(`${LANE}/tasks/07/brief.md`)).toBe(`${LANE}/spec.md\n`)
})

// Catches a slot that lists the names of the classes alone, which leaves the outline author to guess what belongs to a
// class.
test('the brief of an outline under classes.docs lists docs with its text', async () => {
  const world = await laneAt('stage: outline\ntasks: {}\n')
  const classes = { docs: { text: 'Tasks that change texts alone.', implementer: 'fable' } }
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, staffing: { ...PROFILE.staffing, classes } }))
  world.put('/product-briefs/outline.md', '{{classes}}\n')
  await dispatchIn(world, { purpose: 'outline', template: '/product-briefs/outline.md' })
  const brief = await world.files.read(`${LANE}/scratch/briefs/012---outline-1.md`)
  expect(brief).toBe('- docs: Tasks that change texts alone.\n')
})

// Task 7 after its first fix round, whose implementer ran as the agent a1.
const AFTER_ROUND_1 = [
  'stage: tasks',
  `plan_checked: ${PLAN_SHA}`,
  'tasks: {7: {state: fixes, class: design, round: 1, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a1, ` +
    'started_at: 2026-11-17T08:00:00Z}',
  `  012/07/review/1: {state: ended, role: reviewer, model: opus, brief: ${LANE}/r.md, report: ${LANE}/tasks/07/review.md}`,
  '',
].join('\n')

test('a fix resumes the implementer at round 2, starts on the escalation model at 3, needs a ruling at 4', async () => {
  const world = await laneAt(AFTER_ROUND_1)
  const fix = { purpose: 'fix', task: 7 }

  const round2 = await dispatchIn(world, fix)
  expect(round2).toMatchObject({ ref: '012/07/fix/2', action: 'resume', agent: 'a1' })
  await started(world, round2, 'a1')
  await submitReport(world.ports(), PROJECT, CALL, { ref: '012/07/fix/2', attempt: 1, status: 'done', text: 'Round done.' })
  const escalation = { ref: '012/07/fix/3', action: 'start', model: 'claude-fable-5-2' }
  const round3 = await dispatchIn(world, fix)
  expect(round3).toMatchObject(escalation)
  await started(world, round3, 'a3')
  await submitReport(world.ports(), PROJECT, CALL, { ref: '012/07/fix/3', attempt: 1, status: 'done', text: 'Round done.' })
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

// The run on record names the model that the engine answered, and the staffing names its alias. Catches an outline that
// compares the two as text and starts a new author on each dispatch, and one that resumes the spec author on a model of
// another rank than the staffed one.
test('a first outline of lane 012 resumes the spec author on claude-fable-5-2 where runs.plan is fable, and starts a new author on opus under the default opus', async () => {
  const afterSpec =
    'stage: outline\ntasks: {}\ndispatches:\n' +
    `  012/-/spec/1: {state: ended, role: author, model: claude-fable-5-2, brief: ${LANE}/spec-brief.md, agent: w1}\n`
  const fable = await laneAt(afterSpec)
  fable.put('/product/pipeline/project.yaml', print({ ...PROFILE, staffing: { ...PROFILE.staffing, runs: { plan: 'fable' } } }))
  const opus = await laneAt(afterSpec)

  expect(await dispatchIn(fable, { purpose: 'outline' })).toMatchObject({ action: 'resume', agent: 'w1' })
  expect(await dispatchIn(opus, { purpose: 'outline' })).toMatchObject({ action: 'start', model: 'opus' })
})

// The plan author w3 is the newest author of the lane. Catches a rule of an author per part that covers the plan alone
// and leaves the fold to resume the newest author of the lane.
test('a first fold of lane 012 starts a new author after the plan author', async () => {
  const world = await laneAt(
    'stage: plan\ntasks: {}\ndispatches:\n' +
      `  012/-/spec/1: {state: ended, role: author, model: opus, brief: ${LANE}/spec-brief.md, agent: w1}\n` +
      `  012/-/outline/1: {state: ended, role: author, model: opus, brief: ${LANE}/outline-brief.md, agent: w1}\n` +
      `  012/-/plan/1: {state: ended, role: author, model: opus, brief: ${LANE}/plan-brief.md, agent: w3}\n`,
  )

  expect(await dispatchIn(world, { purpose: 'fold' })).toMatchObject({ action: 'start' })
})

/**
 * A project with the preps of `preps`, each of which hands over its lanes in the order given, and the profile and the
 * list STAGES that a dispatch of a lane run reads under the lock.
 */
function prepsAt(preps: Readonly<Record<string, readonly PrepLane[]>>): World {
  const world = new World(Date.parse('2026-11-17T11:00Z'))
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put('/plugin/kit/stages.yaml', STAGES)
  world.put('/plugin/kit/brief-author.md', 'Dispatch {{ref}}.\n')
  for (const [name, lanes] of Object.entries(preps)) putPrep(world, PROJECT.product, name, lanes)
  return world
}

/**
 * Dispatches the spec of a lane of `world` with `input`, and passes its prompt through the spawn and the record of the
 * start of the agent `agent`, as the spawn hook does.
 */
async function specStarted(world: World, input: Record<string, unknown>, agent: string): Promise<void> {
  const { ref, prompt } = await dispatchIn(world, { purpose: 'spec', ...input })
  const spawn = { subagentType: 'pipeline:author', prompt: String(prompt), parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(world.ports(), CALL, spawn)).toMatchObject({ ref })
  await recordSpawn(world.ports(), '/product', String(ref), 1, agent, 'opus')
}

function stateOf(dispatches: Record<string, Dispatch>): string {
  return print({ stage: 'spec', tasks: {}, dispatches })
}

/** An author run of `agent` that ended on opus, with `keys` laid over it. */
function authorRun(agent: string, keys: Partial<Dispatch> = {}): Dispatch {
  return { state: 'ended', role: 'author', model: 'opus', brief: '/product/spec-brief.md', agent, ...keys }
}

test('a spec resumes the spec author of another lane of its two-lane prep and the spec author of its own lane in a one-lane prep', async () => {
  const world = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({ '012/-/spec/1': authorRun('w1', { started_at: '2026-11-17T09:00Z' }) }) },
      { lane: 13, state: stateOf({}) },
    ],
    'batch-16': [
      { lane: 14, state: stateOf({ '014/-/spec/1': authorRun('w9', { started_at: '2026-11-17T09:30Z' }) }) },
    ],
  })

  expect(await dispatchIn(world, { lane: 13, purpose: 'spec' })).toMatchObject({ action: 'resume', agent: 'w1' })
  expect(await dispatchIn(world, { lane: 14, purpose: 'spec' })).toMatchObject({ action: 'resume', agent: 'w9' })
})

// Lane 013 follows lane 012 in the rows of the prep, and the spec run of w2 in lane 012 started last.
test('a spec resumes the newest started spec author of its prep across lanes', async () => {
  const world = prepsAt({
    'batch-15': [
      {
        lane: 12,
        state: stateOf({
          '012/-/spec/1': authorRun('w1', { started_at: '2026-11-17T09:00Z' }),
          '012/-/spec/2': authorRun('w2', { started_at: '2026-11-17T10:00Z' }),
        }),
      },
      { lane: 13, state: stateOf({ '013/-/spec/1': authorRun('w1', { started_at: '2026-11-17T09:30Z' }) }) },
      { lane: 14, state: stateOf({}) },
    ],
  })

  expect(await dispatchIn(world, { lane: 14, purpose: 'spec' })).toMatchObject({ action: 'resume', agent: 'w2' })
})

// Catches a plan that resumes the author of another part, and a plan that never resumes its own author.
test('in a lane of a two-lane prep a first plan starts a new author after the outline author, and a second plan resumes the plan author', async () => {
  const afterOutline = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({ '012/-/outline/1': authorRun('p1') }) },
      { lane: 13, state: stateOf({}) },
    ],
  })
  const afterPlan = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({ '012/-/outline/1': authorRun('p1'), '012/-/plan/1': authorRun('q1') }) },
      { lane: 13, state: stateOf({}) },
    ],
  })

  expect(await dispatchIn(afterOutline, { purpose: 'plan' })).toMatchObject({ action: 'start' })
  expect(await dispatchIn(afterPlan, { purpose: 'plan' })).toMatchObject({ action: 'resume', agent: 'q1' })
})

test("a fresh spec in a two-lane prep starts a new author on the model of the prep's spec author", async () => {
  const spec = authorRun('w1', { model: 'claude-fable-5-2', started_at: '2026-11-17T09:00Z' })
  const world = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({ '012/-/spec/1': spec }) },
      { lane: 13, state: stateOf({}) },
    ],
  })

  const fresh = { lane: 13, purpose: 'spec', fresh: true }
  expect(await dispatchIn(world, fresh)).toMatchObject({ action: 'start', model: 'claude-fable-5-2' })
})

// The resume of the spec author w1 of lane 013 for 012/-/spec/1 never started, and the controller makes the same call
// with fresh. Catches a fresh spec that takes spec/2 and leaves spec/1 prepared for good, which holds back lane_set, a
// move of the code repository and project_use, and a retake of a spec of lane 013 that ended.
test('a fresh spec of lane 012 after the resume 012/-/spec/1 never started takes 012/-/spec/1 again at attempt 2, and one of lane 013 after its ended spec/1 takes spec/2', async () => {
  const resume: Dispatch = { state: 'prepared', role: 'author', model: 'opus', brief: '/product/s.md', agent: 'w1' }
  const world = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({ '012/-/spec/1': resume }) },
      { lane: 13, state: stateOf({ '013/-/spec/1': authorRun('w1', { started_at: '2026-11-17T09:00Z' }) }) },
    ],
  })

  const fresh = { purpose: 'spec', fresh: true }
  expect(await dispatchIn(world, fresh)).toMatchObject({ ref: '012/-/spec/1', attempt: 2, action: 'start' })
  expect(await dispatchIn(world, { ...fresh, lane: 13 })).toMatchObject({ ref: '013/-/spec/2', attempt: 1 })
})

// The spec of lane 013 starts at 09:00 and the fresh spec of lane 012 at 10:00, so the times run against the rows.
test('a spec resumes the spec author whose start was recorded last in its prep, though its lane comes first in the rows', async () => {
  const world = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({}) },
      { lane: 13, state: stateOf({}) },
      { lane: 14, state: stateOf({}) },
    ],
  })
  // A spawn finds its project through the git directory of its working directory.
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))

  world.now = Date.parse('2026-11-17T09:00Z')
  await specStarted(world, { lane: 13 }, 'w1')
  world.now = Date.parse('2026-11-17T10:00Z')
  await specStarted(world, { lane: 12, fresh: true }, 'w2')

  expect(await dispatchIn(world, { lane: 14, purpose: 'spec' })).toMatchObject({ action: 'resume', agent: 'w2' })
})

// The spec of lane 013 starts at 09:00:10 and the fresh spec of lane 012 at 09:00:40, so the times run against the rows
// inside one minute. Catches a start time cut to the minute, which ties and resumes the older author.
test('a spec resumes the spec author that started 30 seconds after another one in the same minute in its prep', async () => {
  const world = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({}) },
      { lane: 13, state: stateOf({}) },
      { lane: 14, state: stateOf({}) },
    ],
  })
  // A spawn finds its project through the git directory of its working directory.
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))

  world.now = Date.parse('2026-11-17T09:00:10Z')
  await specStarted(world, { lane: 13 }, 'w1')
  world.now = Date.parse('2026-11-17T09:00:40Z')
  await specStarted(world, { lane: 12, fresh: true }, 'w2')

  expect(await dispatchIn(world, { lane: 14, purpose: 'spec' })).toMatchObject({ action: 'resume', agent: 'w2' })
})

test('a spec resumes the spec author of another lane of its prep over a newer outline run of that lane', async () => {
  const world = prepsAt({
    'batch-15': [
      {
        lane: 12,
        state: stateOf({
          '012/-/spec/1': authorRun('w1', { started_at: '2026-11-17T09:00Z' }),
          '012/-/outline/1': authorRun('p1', { started_at: '2026-11-17T10:00Z' }),
        }),
      },
      { lane: 13, state: stateOf({}) },
    ],
  })

  expect(await dispatchIn(world, { lane: 13, purpose: 'spec' })).toMatchObject({ action: 'resume', agent: 'w1' })
})

// One author wrote the specs of lanes 012 and 013, and a fresh author the spec of lane 014 after them.
test("a second spec of a lane resumes the author of the lane's own spec, though a later lane started a newer spec author", async () => {
  const world = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({ '012/-/spec/1': authorRun('w1', { started_at: '2026-11-17T09:00Z' }) }) },
      { lane: 13, state: stateOf({ '013/-/spec/1': authorRun('w1', { started_at: '2026-11-17T10:00Z' }) }) },
      { lane: 14, state: stateOf({ '014/-/spec/1': authorRun('w2', { started_at: '2026-11-17T11:00Z' }) }) },
    ],
  })

  expect(await dispatchIn(world, { lane: 13, purpose: 'spec' })).toMatchObject({ action: 'resume', agent: 'w1' })
})

// The spec author w1 of lane 012 was lost right after its start, and a fresh spec replaced it in the same minute.
test('a spec resumes the later of two spec runs that started in one minute in another lane of its prep', async () => {
  const world = prepsAt({
    'batch-15': [
      {
        lane: 12,
        state: stateOf({
          '012/-/spec/1': authorRun('w1', { started_at: '2026-11-17T09:00Z' }),
          '012/-/spec/2': authorRun('w2', { started_at: '2026-11-17T09:00Z' }),
        }),
      },
      { lane: 13, state: stateOf({}) },
    ],
  })

  expect(await dispatchIn(world, { lane: 13, purpose: 'spec' })).toMatchObject({ action: 'resume', agent: 'w2' })
})

test('an outline starts an author where only the spec author ran, in a prep of two rows whose second row names no lane yet', async () => {
  const world = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({ '012/-/spec/1': authorRun('w1') }) },
      { lane: null, name: 'batch-15-web' },
    ],
  })

  expect(await dispatchIn(world, { purpose: 'outline' })).toMatchObject({ action: 'start' })
})

// The spec author of a prep of two lanes writes the specs of lanes on other code repositories, and the outline author
// works on its own lane. Catches a spec author started in the worktree of its first lane, and an outline author
// started in the folder of the session.
test('the spawn of spec/1 of lane 012 in the two-lane prep batch-15 names no folder, and the spawn of its outline/1 names /work/batch-15-12', async () => {
  const author = (brief: string): Dispatch => ({ state: 'prepared', role: 'author', model: 'opus', brief })
  const world = prepsAt({
    'batch-15': [
      { lane: 12, state: stateOf({ '012/-/spec/1': author('/product/s.md'), '012/-/outline/1': author('/product/o.md') }) },
      { lane: null, name: 'batch-15-web' },
    ],
  })
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  const spawn = (purpose: string, brief: string) => ({
    subagentType: 'pipeline:author',
    prompt: `Dispatch 012/-/${purpose}/1. Read your brief at ${brief} and follow it.`,
    parentModel: 'claude-opus-5-5',
  })
  expect(await decideSpawn(world.ports(), CALL, spawn('spec', '/product/s.md'))).toEqual({
    ref: '012/-/spec/1',
    attempt: 1,
    product: '/product',
    start: { model: 'opus' },
  })
  expect(await decideSpawn(world.ports(), CALL, spawn('outline', '/product/o.md'))).toMatchObject({
    start: { cwd: '/work/batch-15-12' },
  })
})

const FENCE = '```'
const CHECKED_PLAN = [
  `${FENCE}yaml`,
  'outline:',
  '  tasks:',
  '    - {id: 7, title: Stable sort key for the order list, class: design}',
  '  options:',
  '    - {name: product-default}',
  FENCE,
  '',
  '### Task 7: Stable sort key for the order list',
  '',
  `${FENCE}yaml`,
  'task: 7',
  'class: design',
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
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await addRuling(ports, PROJECT, CALL, { lane: 12, by: 'controller', task: 7, text: 'Sort by date', reason: 'r' })
  const { prompt } = parse(await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })) as { prompt: string }
  await decideSpawn(ports, CALL, { subagentType: 'pipeline:implementer', prompt, parentModel: 'claude-opus-5-5' })
  await recordSpawn(ports, '/product', '012/07/implement/1', 1, 'a1', 'opus')

  expect(steps).toEqual([])
  const state = await laneState(world, LANE)
  expect(state.dispatches['012/07/implement/1']?.state).toBe('started')
})

/** Task 7 after fix round 1, whose resume of the implementer a1 is at `state`, with `report` on record when given. */
const afterFix1 = (state: string, report?: string): string =>
  [
    'stage: tasks',
    `plan_checked: ${PLAN_SHA}`,
    'tasks: {7: {state: running, class: design, round: 1, commits: []}}',
    'dispatches:',
    `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a1, ` +
      'started_at: 2026-11-17T08:00:00Z}',
    `  012/07/fix/1: {state: ${state}, role: implementer, model: opus, brief: ${LANE}/fix-1.md, agent: a1` +
      `${report === undefined ? '' : `, report: ${report}`}}`,
    '',
  ].join('\n')

test('a fresh fix takes its round again while the resume of the round is prepared, and else the next', async () => {
  const fresh = { purpose: 'fix', task: 7, fresh: true }

  expect(await dispatchIn(await laneAt(afterFix1('prepared')), fresh)).toMatchObject({
    ref: '012/07/fix/1',
    action: 'start',
    model: 'opus',
  })
  // Catches an override that leaves the crashed fix/1 started, so that each later writer of the worktree needs a
  // reason.
  const crashed = await laneAt(afterFix1('started'))
  const reason = 'The resume of fix/1 ended without its record.'
  expect(await dispatchIn(crashed, { ...fresh, reason })).toMatchObject({ ref: '012/07/fix/2', action: 'start' })
  const state = await laneState(crashed, LANE)
  expect(state.dispatches['012/07/fix/1']).toEqual({ state: 'ended', role: 'implementer', model: 'opus', brief: `${LANE}/fix-1.md`, agent: 'a1' })
})

/** Task 7 at fix round 2, whose resume of the implementer a1 is prepared, after round 1 handed in its report. */
const FIX_2_PREPARED = [
  'stage: tasks',
  `plan_checked: ${PLAN_SHA}`,
  'tasks: {7: {state: running, class: design, round: 2, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a1, ` +
    'started_at: 2026-11-17T08:00:00Z}',
  `  012/07/fix/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/fix-1.md, agent: a1, ` +
    `started_at: 2026-11-17T08:30:00Z, report: ${LANE}/tasks/07/fix-1.md}`,
  `  012/07/fix/2: {state: prepared, role: implementer, model: opus, brief: ${LANE}/fix-2.md, agent: a1, ` +
    `plan_digest: ${PLAN_SHA}}`,
  '',
].join('\n')

// The resume of fix/2 will not start, and the controller dispatches a fix with reason, as the refusal of a second
// writer says. Catches a reason that takes round 3 for a round 2 that never ran, so the escalation model and the ruling
// of later rounds come one round early.
test('a fix with reason that replaces the prepared fix round 2 of task 7 records round 2 again', async () => {
  const world = await laneAt(FIX_2_PREPARED)
  const reason = 'The resume of fix/2 will not start.'
  expect(await dispatchIn(world, { purpose: 'fix', task: 7, reason })).toMatchObject({ ref: '012/07/fix/2', attempt: 2 })
  expect((await laneState(world, LANE)).tasks[7]?.round).toBe(2)
})

/** Task 7 after fix round 1 with its report, whose implementer a1 ran on claude-sonnet-5. */
const SONNET_FIX_1 = [
  'stage: tasks',
  `plan_checked: ${PLAN_SHA}`,
  'tasks: {7: {state: running, class: design, round: 1, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: ended, role: implementer, model: claude-sonnet-5, brief: ${LANE}/tasks/07/brief.md, ` +
    'agent: a1, started_at: 2026-11-17T08:00:00Z}',
  `  012/07/fix/1: {state: ended, role: implementer, model: claude-sonnet-5, brief: ${LANE}/fix-1.md, agent: a1, ` +
    `report: ${LANE}/tasks/07/fix-1.md}`,
  '',
].join('\n')

// The floor of PROFILE is opus, and a1 started before the floor rose above its model. Catches a fresh fix that records
// the model of a1 again, which the spawn refuses, so that each fresh dispatch of the round records it once more. The
// fresh spec test above holds the other side: an earlier model at or above the floor stays.
test('a fresh fix of task 7 whose implementer ran on claude-sonnet-5 below the floor opus starts on the staffed model opus', async () => {
  const world = await laneAt(SONNET_FIX_1)
  const { prompt } = await dispatchIn(world, { purpose: 'fix', task: 7, fresh: true })
  const spawn = { subagentType: 'pipeline:implementer', prompt: String(prompt), parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(world.ports(), CALL, spawn)).toEqual({
    ref: '012/07/fix/2',
    attempt: 1,
    product: '/product',
    start: { model: 'opus', cwd: '/work/shop-api' },
  })
})

// The floor of PROFILE is opus, and a1 started before the floor rose above its model. Catches a continuing that resumes
// a1 below the floor, so the agent that the floor now refuses does the work of the round.
test('a fix of task 7 that is not fresh starts a new agent on opus where its implementer ran on claude-sonnet-5 below the floor opus', async () => {
  const answer = await dispatchIn(await laneAt(SONNET_FIX_1), { purpose: 'fix', task: 7 })
  expect(answer).toMatchObject({ ref: '012/07/fix/2', action: 'start', model: 'opus' })
  expect(answer).not.toHaveProperty('agent')
})

const WEB = '/product/pipeline/lanes/013-batch-15-web'

/**
 * Lane 012 in the worktree /work/shop-api with task 7 open, and lane 013 in `worktree` with its implementer
 * 013/02/implement/1 prepared.
 */
async function beside013(worktree: string): Promise<World> {
  const world = await laneAt(`stage: tasks\nplan_checked: ${PLAN_SHA}\ntasks: {7: {state: open, class: design, round: 0, commits: []}}\n`)
  world.put('/plugin/kit/brief-reviewer.md', 'Dispatch {{ref}}.\n')
  world.put(
    `${WEB}/lane.yaml`,
    `lane: 13\nname: batch-15-web\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: ${worktree}\n`,
  )
  world.put(
    `${WEB}/ledger/state.yaml`,
    laneStateText(
      [
        'stage: tasks',
        'plan_checked: true',
        'tasks: {2: {state: running, class: design, round: 0, commits: []}}',
        'dispatches:',
        `  013/02/implement/1: {state: prepared, role: implementer, model: opus, brief: ${WEB}/tasks/02/brief.md}`,
        '',
      ].join('\n'),
    ),
  )
  return world
}

// Lanes 012 and 013 share the worktree /work/shop-api, and the implementer 013/02/implement/1 is prepared.
// Catches a second writer in one worktree, a check keyed on the lane or on started runs alone, a check that holds
// back a reviewer, a reason that leaves the writer of the other lane prepared, which that lane's controller can still
// start beside the new one, and one that ends it and leaves task 2 running with no implementer.
test('an implement is refused while a writer of another lane is prepared in its worktree, passes with a reason for the eye, and a review passes', async () => {
  const world = await beside013('/work/shop-api')
  await expect(dispatchIn(world, { purpose: 'implement', task: 7 })).rejects.toThrow('013/02/implement/1')
  expect(await dispatchIn(world, { purpose: 'review', task: 7 })).toMatchObject({ ref: '012/07/review/1' })
  const reason = 'The implementer of 013/02 will not start.'
  expect(await dispatchIn(world, { purpose: 'implement', task: 7, reason })).toMatchObject({ ref: '012/07/implement/1' })
  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'dispatch', ref: '012/07/implement/1', reason, eye: true })
  const web = await laneState(world, WEB)
  expect(web.dispatches['013/02/implement/1']?.state).toBe('ended')
  expect(web.tasks[2]?.state).toBe('open')
})

// The reason ends 013/02/implement/1, a writer of lane 013, whose controller reads the journal of its own lane. Catches
// a dispatch that ends the writer of the other lane with no line for the owner's eye in that lane.
test('an implement of lane 012 with reason past the prepared 013/02/implement/1 writes a dispatch-override line for the eye into the journal of lane 013', async () => {
  const world = await beside013('/work/shop-api')
  const reason = 'The implementer of 013/02 will not start.'
  await dispatchIn(world, { purpose: 'implement', task: 7, reason })
  expect(await lastJournalLine(world, WEB)).toMatchObject({
    event: 'dispatch-override',
    ref: '012/07/implement/1',
    ended: ['013/02/implement/1'],
    reason,
    eye: true,
  })
})

// The journal of lane 013 holds a flow list with entries, as a hand edit leaves it, so it refuses the override line.
// Catches a dispatch that ends the writer of lane 013 before it writes that line, so the call fails with the writer
// ended, no line for the owner's eye and no new writer, and the retry passes with no reason.
test("a dispatch with reason whose other lane's journal refuses the line leaves that lane's writer prepared", async () => {
  const world = await beside013('/work/shop-api')
  world.put(`${WEB}/ledger/journal.yaml`, '[{event: open}]\n')
  const reason = 'The implementer of 013/02 will not start.'
  await expect(dispatchIn(world, { purpose: 'implement', task: 7, reason })).rejects.toThrow(`${WEB}/ledger/journal.yaml`)
  expect((await laneState(world, WEB)).dispatches['013/02/implement/1']?.state).toBe('prepared')
})

// Under the lock no session is half way through lane_open, so a state that does not read is a fault. Catches a writer
// check that reads such a lane as one with no writer, and so lets a second writer into the worktree.
test('an implement of lane 012 is refused with lane 013 named while the state of lane 013 in its worktree does not parse', async () => {
  const world = await beside013('/work/shop-api')
  world.put(`${WEB}/ledger/state.yaml`, 'stage: [tasks\n')
  await expect(dispatchIn(world, { purpose: 'implement', task: 7 })).rejects.toThrow('lane 013')
})

// Catches a reason that ends the writer of a lane that another process holds, a write into that lane that its
// controller does not know of.
test('an implement of lane 012 with reason is refused while 013/02/implement/1 of lane 013, which session-2 of process-2 holds, is prepared in the worktree', async () => {
  const world = await beside013('/work/shop-api')
  const state = await world.files.read(`${WEB}/ledger/state.yaml`)
  world.put(`${WEB}/ledger/state.yaml`, `lease: {session: session-2, token: process-2, at: 2026-11-17T09:00Z}\n${state}`)
  const reason = 'The implementer of 013/02 will not start.'
  const refused = dispatchIn(world, { purpose: 'implement', task: 7, reason })
  await expect(refused).rejects.toThrow('session-2')
  await expect(refused).rejects.toThrow('013/02/implement/1')
})

// profile_set of another session takes back the pass of plan_check of lane 012 right after the implement of task 7
// releases the lock. Catches a dispatch that checks in an earlier span of the lock than the one that records the run,
// as a check of the writers of the worktree before that span, which writes the pass back or records after the
// take-back.
test('an implement of task 7 before a take-back of the pass of lane 012 that follows its lock leaves no plan_checked and the take-back last in the journal', async () => {
  const world = await laneAt(CHECKED_7)
  const takeBack = { event: 'profile', plan_check: 'run it again, since the profile changed after it passed' }
  const takenBack = (state: State): State => ({ ...state, plan_checked: undefined })
  const ports = behindLock(world, () => writeLane(world, LANE, takenBack, takeBack))
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  expect((await laneState(world, LANE)).plan_checked).toBeUndefined()
  expect(await lastJournalLine(world, LANE)).toMatchObject(takeBack)
})

// profile_set of another session moves the code repository api to /moved/shop-api while this dispatch waits for the
// lock, and lane 012 still names its worktree in the former clone. Catches a dispatch that checks the worktree against
// the profile that it read before the lock, or not at all, and so sends a writer into the checkout of the former clone
// before lane_set moved the lane.
test('an implement of task 7 is refused with lane_set named while the worktree /work/shop-api of lane 012 is no worktree of api at /moved/shop-api', async () => {
  const world = await laneAt(CHECKED_7)
  world.script(['git', '-C', '/moved/shop-api', 'rev-parse'], { exitCode: 0, stdout: '/moved/shop-api/.git\n', stderr: '' })
  world.script(['git', '-C', '/work/shop-api', 'rev-parse'], { exitCode: 0, stdout: '/work/shop-api/.git\n', stderr: '' })
  const moved = print({ ...PROFILE, code: [{ ...API, path: '/moved/shop-api' }] })
  const ports = whileWaiting(world, () => world.put('/product/pipeline/project.yaml', moved))
  await expect(dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })).rejects.toThrow('lane_set')
})

// lane_set of another session moves lane 012 to /work/api-2 while this dispatch waits for the lock. Catches a dispatch
// that cuts its brief from the lane.yaml that it read before the lock, which sends the implementer into the former
// worktree.
test('an implement of task 7 behind a move of lane 012 to /work/api-2 cuts its brief with /work/api-2', async () => {
  const world = await laneAt(CHECKED_7)
  world.put('/plugin/kit/brief-implementer.md', '{{worktree}}\n')
  const moved = (await world.files.read(`${LANE}/lane.yaml`)).replace('/work/shop-api', '/work/api-2')
  const ports = whileWaiting(world, () => world.put(`${LANE}/lane.yaml`, moved))
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  expect(await world.files.read(`${LANE}/tasks/07/brief.md`)).toBe('/work/api-2\n')
})

// profile_set of another session staffs the reader on claude-fable-5-2 while this dispatch waits for the lock. Catches
// a dispatch that takes the model of its run from the profile that it read before the lock, so a run starts on the
// model that the owner just replaced.
test('a read of lane 012 behind a profile_set that staffs the reader on claude-fable-5-2 records the run on claude-fable-5-2', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put('/product-briefs/read.md', 'Read the order list.\n')
  const restaffed = print({ ...PROFILE, staffing: { ...PROFILE.staffing, runs: { read: 'claude-fable-5-2' } } })
  const ports = whileWaiting(world, () => world.put('/product/pipeline/project.yaml', restaffed))
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'read', brief: '/product-briefs/read.md' })
  expect((await laneState(world, LANE)).dispatches['012/-/read/1']?.model).toBe('claude-fable-5-2')
})

/** PROFILE with the floor claude-sonnet-5, which a profile_set raises to the floor opus of PROFILE. */
const LOW_FLOOR = print({ ...PROFILE, staffing: { ...PROFILE.staffing, floor: 'claude-sonnet-5' } })

// read/1 of lane 012 was prepared on claude-sonnet-5 under the floor claude-sonnet-5, and profile_set of another
// session raises the floor to opus while its spawn waits for the lock. A run of no task purpose stays prepared through
// a change of the staffing, so the floor check of the spawn alone holds it. Catches a spawn of a lane run that holds
// the model to the profile that it read before the lock.
test('the spawn of read/1 of lane 012 behind a profile_set that raises the floor above its model is denied', async () => {
  const world = await laneAt(
    'stage: open\ntasks: {}\n' +
      `dispatches: {012/-/read/1: {state: prepared, role: reader, model: claude-sonnet-5, brief: ${LANE}/read.md}}\n`,
  )
  world.put('/product/pipeline/project.yaml', LOW_FLOOR)
  const ports = whileWaiting(world, () => world.put('/product/pipeline/project.yaml', print(PROFILE)))
  const prompt = `Dispatch 012/-/read/1. Read your brief at ${LANE}/read.md and follow it.`
  const spawn = { subagentType: 'pipeline:reader', prompt, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toEqual({ deny: expect.stringContaining('floor opus') })
})

// fix/2 of task 7 resumes a1 on claude-sonnet-5 under the floor claude-sonnet-5, and profile_set of another session
// raises the floor to opus while its spawn waits for the lock. Catches a spawn that returns a resume ahead of the floor
// check, so a1 works on below the floor that holds at the spawn.
test('the spawn of a resume of a1 prepared on claude-sonnet-5 is denied behind a profile_set that raises the floor to opus', async () => {
  const world = await laneAt(SONNET_FIX_1)
  world.put('/product/pipeline/project.yaml', LOW_FLOOR)
  const answer = await dispatchIn(world, { purpose: 'fix', task: 7 })
  expect(answer).toMatchObject({ action: 'resume', agent: 'a1', model: 'claude-sonnet-5' })
  const ports = whileWaiting(world, () => world.put('/product/pipeline/project.yaml', print(PROFILE)))
  const prompt = String(answer['prompt'])
  const spawn = { subagentType: 'pipeline:implementer', prompt, resumeAgentId: 'a1', parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toEqual({ deny: expect.stringContaining('fresh') })
})

// Lane 013 works in /work/shop-web, and its implementer 013/02/implement/1 is prepared.
// Catches a writer check that drops the worktree filter and so blocks each writer of the product.
test('an implement passes while a writer of a lane in another worktree is prepared', async () => {
  const world = await beside013('/work/shop-web')
  expect(await dispatchIn(world, { purpose: 'implement', task: 7 })).toMatchObject({ ref: '012/07/implement/1' })
})

/**
 * Lane 012 after its plan check with task 7 at `state`, task 8 open, `rulings` as the text of its rulings.yaml, and
 * `dispatches` as the lines of its dispatches.
 */
async function withTask7(state: string, rulings: string, dispatches: readonly string[] = []): Promise<World> {
  const world = await laneAt(
    [
      'stage: tasks',
      // The SHA-256 of PLAN_7_AND_8.
      'plan_checked: 15022915e05d6af4a70dabb078989fe6ca0ba24c6325c4223ef870a43a436889',
      'tasks:',
      `  7: {state: ${state}, class: design, round: 0, commits: []}`,
      '  8: {state: open, class: design, round: 0, commits: []}',
      ...(dispatches.length === 0 ? [] : ['dispatches:', ...dispatches.map(line => `  ${line}`)]),
      '',
    ].join('\n'),
  )
  world.put(`${LANE}/plan.md`, PLAN_7_AND_8)
  world.put(`${LANE}/ledger/rulings.yaml`, rulings)
  return world
}

const NO_RULINGS = ''
const RULING_FOR_8 = '- {id: K-001, at: 2026-11-17T08:00Z, by: controller, task: 8, text: Export without task 7, reason: a}\n'

// plan.md holds task 7 and task 8, which depends on task 7. K-001 is a ruling for task 8.
// Catches an implement that starts before its dependency, and a dropped dependency that counts with no ruling.
test('an implement of task 8 is refused while task 7 is open or dropped with no ruling for task 8, and passes with one', async () => {
  await expect(dispatchIn(await withTask7('open', NO_RULINGS), { purpose: 'implement', task: 8 })).rejects.toThrow(Refusal)
  await expect(dispatchIn(await withTask7('dropped', NO_RULINGS), { purpose: 'implement', task: 8 })).rejects.toThrow(Refusal)
  expect(await dispatchIn(await withTask7('dropped', RULING_FOR_8), { purpose: 'implement', task: 8 })).toMatchObject({ ref: '012/08/implement/1' })
})

// A reason passes a second writer of the worktree and lifts no dependency. Catches a check of the dependencies that
// runs only for a call with no reason, so that a reason starts task 8 before task 7.
test('an implement of task 8 with reason is refused while task 7 is open', async () => {
  const world = await withTask7('open', NO_RULINGS)
  const reason = 'The implement of task 8 will not wait.'
  await expect(dispatchIn(world, { purpose: 'implement', task: 8, reason })).rejects.toThrow('depends on tasks 7')
})

// Task 8 has its implement on record, as after a plan edit that added its dependency on task 7.
// Catches a fix that starts task 8 past its open dependency.
test('a fix of task 8 is refused while task 7 is open', async () => {
  const implement8 =
    `012/08/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/08/brief.md, agent: a8, ` +
    'started_at: 2026-11-17T08:00:00Z}'
  const world = await withTask7('open', NO_RULINGS, [implement8])
  await expect(dispatchIn(world, { purpose: 'fix', task: 8 })).rejects.toThrow('depends on tasks 7')
})

// Catches a fix that stands in for the first implement of a task and so skips the checks of an implement.
test('a fix of task 7 with no implement of the task on record is refused', async () => {
  await expect(dispatchIn(await laneAt(CHECKED_7), { purpose: 'fix', task: 7 })).rejects.toThrow('no implement')
})

/**
 * CHECKED_PLAN with a second option, whose deviation for task 7 makes staffing_apply of it a change of the staffing.
 */
const TWO_OPTIONS_PLAN = CHECKED_PLAN.replace(
  '    - {name: product-default}',
  '    - {name: product-default}\n    - {name: opus-review, tasks: {7: {reviewer: opus}}}',
)

// Catches a fix guard that counts the implement/1 that staffing_apply ended before it started, so that the fix starts
// a new agent on the work of task 7 with none of the checks of an implement.
test('a fix of task 7 is refused after staffing_apply ended its prepared implement/1 and plan_check passed again', async () => {
  const world = await laneAt('stage: plan\ntasks: {}\n')
  world.put(`${LANE}/plan.md`, TWO_OPTIONS_PLAN)
  const ports = world.ports()
  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'opus-review', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await expect(dispatchIn(world, { purpose: 'fix', task: 7 })).rejects.toThrow('no implement')
})

/** Task 7 at round 3 with a ruling after round 3, and implement/1 of the agent a1 started with its report on record. */
const RULED_ROUND_3 = [
  'stage: tasks',
  'staffing: {state: applied, option: product-default}',
  'tasks: {7: {state: fixes, class: design, round: 3, ruled_round: 3, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a1, ` +
    `started_at: 2026-11-17T08:00:00Z, report: ${LANE}/tasks/07/report.md}`,
  '',
].join('\n')

// Catches a give-back of fix/4 that leaves the ruling made during it at round 4, above the round 3 that the task goes
// back to, so that the next fix/4 asks for a ruling that the task has.
test('a fix of task 7 takes round 4 with no new ruling after staffing_apply ended fix/4, during which a ruling of task 7 came in', async () => {
  const world = await laneAt(RULED_ROUND_3)
  world.put(`${LANE}/plan.md`, TWO_OPTIONS_PLAN)
  const ports = world.ports()
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'fix', task: 7 })
  await addRuling(ports, PROJECT, CALL, { lane: 12, by: 'controller', task: 7, text: 'Sort by date', reason: 'r' })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'opus-review', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  expect(await dispatchIn(world, { purpose: 'fix', task: 7 })).toMatchObject({ ref: '012/07/fix/4' })
})

const FIRST_BRIEF = 'Sort the orders by a stable key.\n'
const FIRST_REPORT = '---\nref: 012/07/implement/1\nstatus: needs-ruling\n---\n\nThe sort key needs a ruling.\n'
const WAITING = [
  'stage: tasks',
  `plan_checked: ${PLAN_SHA}`,
  'tasks: {7: {state: waiting, class: design, round: 0, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, ` +
    `report: ${LANE}/tasks/07/report.md}`,
  '',
].join('\n')

// Task 7 waits after implement/1 handed in needs-ruling. FIRST_BRIEF and FIRST_REPORT are the texts of its files.
// Catches a second run that writes over the evidence of the first.
test('a second implement of task 7 writes brief-2.md and report-2.md and leaves the files of the first run', async () => {
  const world = await laneAt(WAITING)
  world.put(`${LANE}/tasks/07/brief.md`, FIRST_BRIEF)
  world.put(`${LANE}/tasks/07/report.md`, FIRST_REPORT)
  const second = await dispatchIn(world, { purpose: 'implement', task: 7 })
  expect(second).toMatchObject({ ref: '012/07/implement/2' })
  expect(await world.files.exists(`${LANE}/tasks/07/brief-2.md`)).toBe(true)
  await started(world, second, 'a2')
  await submitReport(world.ports(), PROJECT, CALL, { ref: '012/07/implement/2', attempt: 1, status: 'done', text: 'Task 7 is done.' })
  expect(await world.files.read(`${LANE}/tasks/07/report-2.md`)).toContain('Task 7 is done.')
  expect(await world.files.read(`${LANE}/tasks/07/brief.md`)).toBe(FIRST_BRIEF)
  expect(await world.files.read(`${LANE}/tasks/07/report.md`)).toBe(FIRST_REPORT)
})

/** Task 7 at review before its first fix round. */
const ROUND_0 = `stage: tasks\nplan_checked: ${PLAN_SHA}\ntasks: {7: {state: review, class: design, round: 0, commits: []}}\n`

/** Task 7 after fix round 1, whose rereview by the agent v1 is at `state`, with `report` on record when given. */
const round1Rereview = (state: string, report?: string): string =>
  [
    'stage: tasks',
    `plan_checked: ${PLAN_SHA}`,
    'tasks: {7: {state: fixes, class: design, round: 1, commits: []}}',
    'dispatches:',
    `  012/07/rereview/1: {state: ${state}, role: reviewer, model: opus, brief: ${LANE}/r.md, agent: v1` +
      `${report === undefined ? '' : `, report: ${report}`}}`,
    '',
  ].join('\n')

// Catches rereview/0 before a fix round, a second rereview that shares the reference of a started one, a re-dispatch
// that drops the report of a round on record, and a refusal of a prepared rereview, which no run will ever end.
test('a rereview of task 7 is refused before a fix round, while the rereview of its round is started, and after that rereview has a report, and retakes a prepared one', async () => {
  const rereview = { purpose: 'rereview', task: 7 }
  await expect(dispatchIn(await laneAt(ROUND_0), rereview)).rejects.toThrow('has had none')
  await expect(dispatchIn(await laneAt(round1Rereview('started')), rereview)).rejects.toThrow('is started')
  await expect(dispatchIn(await laneAt(round1Rereview('ended', `${LANE}/tasks/07/rereview-1.md`)), rereview)).rejects.toThrow('has its report on record')
  const prepared = await laneAt(round1Rereview('prepared'))
  prepared.put('/plugin/kit/brief-reviewer.md', 'Dispatch {{ref}}.\n')
  expect(await dispatchIn(prepared, rereview)).toMatchObject({ ref: '012/07/rereview/1' })
})

// Catches a rereview that approves a round before its fix landed.
test('a rereview of task 7 is refused while fix/1 of its round has no report and passes once it has one', async () => {
  const rereview = { purpose: 'rereview', task: 7 }
  const running = await laneAt(afterFix1('started'))
  running.put('/plugin/kit/brief-reviewer.md', 'Dispatch {{ref}}.\n')
  await expect(dispatchIn(running, rereview)).rejects.toThrow('012/07/fix/1')
  const reported = await laneAt(afterFix1('ended', `${LANE}/tasks/07/fix-1.md`))
  reported.put('/plugin/kit/brief-reviewer.md', 'Dispatch {{ref}}.\n')
  expect(await dispatchIn(reported, rereview)).toMatchObject({ ref: '012/07/rereview/1' })
})

// The rereview of round 1 by the agent v1 ended with its turn and no report.
// Catches a late report of v1 that lands as the verdict of the retry.
test('a rereview of round 1 of task 7 retakes the round after the run of v1 ended with no report, and v1 then has no dispatch', async () => {
  const world = await laneAt(round1Rereview('ended'))
  world.put('/plugin/kit/brief-reviewer.md', 'Dispatch {{ref}}.\n')
  await world.store.set('run/v1', { product: '/product', ref: '012/07/rereview/1' })
  expect(await dispatchIn(world, { purpose: 'rereview', task: 7 })).toMatchObject({ ref: '012/07/rereview/1' })
  const late = { status: 'approved', text: 'Approved.' }
  await expect(submitReport(world.ports(), PROJECT, { ...CALL, agentId: 'v1' }, late)).rejects.toThrow('names the agent v1')
})

// The rereview of round 1 by v1 ended with no report, and the round was dispatched again as attempt 2. Catches a report
// of the main loop that hands in the late answer of attempt 1 by its reference, which lands as the verdict of attempt
// 2.
test('a report of the main loop for rereview/1 is refused without attempt and with attempt 1 once the round was dispatched again, and lands with attempt 2', async () => {
  const world = await laneAt(round1Rereview('ended'))
  world.put('/plugin/kit/brief-reviewer.md', 'Dispatch {{ref}}.\n')
  const again = await dispatchIn(world, { purpose: 'rereview', task: 7 })
  expect(again).toMatchObject({ ref: '012/07/rereview/1', attempt: 2 })
  await started(world, again, 'v2')
  const report = { ref: '012/07/rereview/1', status: 'approved', text: 'Approved.' }
  await expect(submitReport(world.ports(), PROJECT, CALL, report)).rejects.toThrow('attempt')
  await expect(submitReport(world.ports(), PROJECT, CALL, { ...report, attempt: 1 })).rejects.toThrow('attempt 2')
  await submitReport(world.ports(), PROJECT, CALL, { ...report, attempt: 2 })
  expect(await world.files.exists(`${LANE}/tasks/07/rereview-1.md`)).toBe(true)
})

// The session that started the rereview of round 1 ended before the run's record and before its turn, so the run stays
// started with no report. Catches a rereview that no call can take again.
test('a rereview of round 1 of task 7 whose run is started with no report takes the round again with reason, for the eye', async () => {
  const world = await laneAt(round1Rereview('started'))
  world.put('/plugin/kit/brief-reviewer.md', 'Dispatch {{ref}}.\n')
  const reason = 'The session of v1 ended before the run had its record.'
  expect(await dispatchIn(world, { purpose: 'rereview', task: 7, reason })).toMatchObject({ ref: '012/07/rereview/1', attempt: 2 })
  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'dispatch', ref: '012/07/rereview/1', reason, eye: true })
})

// A prepared start of the implementer of task 7, and a prepared resume of the agent a1 for its fix round 2.
const PREPARED = [
  'stage: tasks',
  `plan_checked: ${PLAN_SHA}`,
  'tasks: {7: {state: running, class: design, round: 2, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: prepared, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, ` +
    `plan_digest: ${PLAN_SHA}}`,
  `  012/07/fix/2: {state: prepared, role: implementer, model: opus, brief: ${LANE}/fix-2.md, agent: a1, ` +
    `plan_digest: ${PLAN_SHA}}`,
  '',
].join('\n')
const IMPLEMENT = `Dispatch 012/07/implement/1. Read your brief at ${LANE}/tasks/07/brief.md and follow it.`
const FIX_2 = `Dispatch 012/07/fix/2. Read your brief at ${LANE}/fix-2.md and follow it.`

test('a spawn of a dispatch is denied for the agent type of another role and passes for its own', async () => {
  const ports = (await laneAt(PREPARED)).ports()
  const spawn = { prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }

  expect(await decideSpawn(ports, CALL, { ...spawn, subagentType: 'pipeline:reviewer' })).toEqual({
    deny: expect.stringContaining('is a run of the role implementer'),
  })
  expect(await decideSpawn(ports, CALL, { ...spawn, subagentType: 'pipeline:implementer' })).toEqual({
    ref: '012/07/implement/1',
    attempt: 1,
    product: '/product',
    start: { model: 'opus', cwd: '/work/shop-api' },
  })
})

// Catches a start from a brief cut from a plan text that lost its pass. A passing decision claims the run, so the
// edited plan comes first.
test('the spawn of an implement of task 7 passes on the plan that it was cut from and is denied after an edit of plan.md', async () => {
  const world = await laneAt(CHECKED_7)
  await dispatchIn(world, { purpose: 'implement', task: 7 })
  const checked = await world.files.read(`${LANE}/plan.md`)
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }
  world.put(`${LANE}/plan.md`, '### Task 7: Stable sort key for the order list\n\nSort the orders by the order date.\n')
  expect(await decideSpawn(world.ports(), CALL, spawn)).toEqual({ deny: expect.stringContaining('plan_check') })
  world.put(`${LANE}/plan.md`, checked)
  expect(await decideSpawn(world.ports(), CALL, spawn)).toEqual({
    ref: '012/07/implement/1',
    attempt: 1,
    product: '/product',
    start: { model: 'opus', cwd: '/work/shop-api' },
  })
})

const EDITED_PLAN = CHECKED_PLAN.replace('touches: ["orders::sort_key"]', 'touches: ["orders::sort_date"]')

// Catches a start from a brief cut from the text of plan.md before an edit that plan_check passed since. The new pass
// ends the run, so the spawn finds no prepared dispatch.
test('the spawn of an implement of task 7 dispatched under one pass is denied after an edit of plan.md and its new pass', async () => {
  const world = await laneAt('stage: plan\ntasks: {}\n')
  world.put(`${LANE}/plan.md`, CHECKED_PLAN)
  const ports = world.ports()
  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  world.put(`${LANE}/plan.md`, EDITED_PLAN)
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toEqual({
    deny: expect.stringContaining('No prepared dispatch has the reference 012/07/implement/1'),
  })
})

// profile_set of gates.full takes back the pass while plan.md keeps the text that implement/1 was cut from, and a pass
// of that text keeps the run prepared. Catches a step that names a new dispatch there, which the prepared run refuses
// as a second writer of the worktree, and a step that names the same prompt after an edit of plan.md.
test('the spawn of implement/1 of task 7 behind a profile_set of gates.full names plan_check and a spawn of the same prompt, and behind an edit of plan.md a new dispatch', async () => {
  const world = await laneAt('stage: plan\ntasks: {}\n')
  world.put(`${LANE}/plan.md`, CHECKED_PLAN)
  const ports = world.ports()
  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  await setProfile(ports, CALL, { gates: { full: 'make gate-all' } })
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }
  const nextStep = async (): Promise<string> => {
    const decision = await decideSpawn(ports, CALL, spawn)
    return 'deny' in decision ? (decision.deny.split(' Next: ')[1] ?? '') : ''
  }
  const behindProfile = await nextStep()
  expect(behindProfile).toContain('plan_check')
  expect(behindProfile).not.toContain('dispatch')
  world.put(`${LANE}/plan.md`, EDITED_PLAN)
  expect(await nextStep()).toContain('dispatch')
})

// A pass of plan_check on an edit of plan.md lands between the decision of the spawn and its record, as a second
// session or a second call of one message makes it. Catches a decision that leaves the run prepared, so that the pass
// ends the run and gives task 7 back to open while its agent works.
test('implement/1 of task 7 stays the started run of a running task when a pass of plan_check on an edit lands between its spawn decision and its record', async () => {
  const world = await laneAt('stage: plan\ntasks: {}\n')
  world.put(`${LANE}/plan.md`, CHECKED_PLAN)
  const ports = world.ports()
  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toMatchObject({ ref: '012/07/implement/1', attempt: 1 })
  world.put(`${LANE}/plan.md`, EDITED_PLAN)
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await recordSpawn(ports, '/product', '012/07/implement/1', 1, 'a1', 'claude-opus-5-5')
  const state = await laneState(world, LANE)
  expect(state.dispatches['012/07/implement/1']?.state).toBe('started')
  expect(state.tasks[7]?.state).toBe('running')
})

// staffing_apply of another option and a pass of plan_check on the same text land while the start of implement/1 waits
// for the engine, which then denies the start. Catches a staffing change that leaves the claim the digest that the pass
// writes again, so that the release reads the claim as covered and sets it back to prepared on the model of the
// earlier staffing.
test('a start of implement/1 that the engine denies after staffing_apply of another option and plan_check of the same text ends the claim, so its prompt is denied and task 7 reads open', async () => {
  const world = await laneAt('stage: plan\ntasks: {}\n')
  world.put(`${LANE}/plan.md`, TWO_OPTIONS_PLAN)
  const ports = world.ports()
  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toMatchObject({ ref: '012/07/implement/1', attempt: 1 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'opus-review', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await releaseStart(ports, '/product', '012/07/implement/1', 1)
  expect(await decideSpawn(ports, CALL, spawn)).toEqual({ deny: expect.stringContaining('No prepared dispatch') })
  expect((await laneState(world, LANE)).tasks[7]?.state).toBe('open')
})

// In the same order of calls, the release after the engine denied the start ends the claim and gives task 7 back to
// open. A pass of plan_check holds no fact of the staffing or of a task that runs. Catches a release that takes the
// pass back there, so that the next implement waits for a plan_check of a text that passed.
test('after the start of implement/1 is denied behind a staffing change, the next implement of task 7 answers 012/07/implement/2 with no new pass', async () => {
  const world = await laneAt('stage: plan\ntasks: {}\n')
  world.put(`${LANE}/plan.md`, TWO_OPTIONS_PLAN)
  const ports = world.ports()
  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }
  await decideSpawn(ports, CALL, spawn)
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'opus-review', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await releaseStart(ports, '/product', '012/07/implement/1', 1)
  expect(await dispatchIn(world, { purpose: 'implement', task: 7 })).toMatchObject({ ref: '012/07/implement/2' })
})

// plan.md moves task 7 from design to docs, and plan_check passes it while the start of implement/1 waits for the
// engine, which then denies the start. That pass read task 7 as running and kept the class design. Catches a release
// that keeps the pass, so that the next implement starts task 7 on opus, the model of design, where docs staffs fable.
test('after the start of implement/1 is denied behind a pass of a plan that moves task 7 from design to docs, the next implement of task 7 is refused until plan_check', async () => {
  const world = await laneAt('stage: plan\ntasks: {}\n')
  const classes = { docs: { text: 'Tasks that change texts alone.', implementer: 'fable' } }
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, staffing: { ...PROFILE.staffing, classes } }))
  world.put(`${LANE}/plan.md`, CHECKED_PLAN)
  const ports = world.ports()
  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }
  await decideSpawn(ports, CALL, spawn)
  world.put(`${LANE}/plan.md`, CHECKED_PLAN.replaceAll('class: design', 'class: docs'))
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await releaseStart(ports, '/product', '012/07/implement/1', 1)
  await expect(dispatchIn(world, { purpose: 'implement', task: 7 })).rejects.toThrow('Call plan_check')
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  const implement = { ref: '012/07/implement/2', model: 'fable' }
  expect(await dispatchIn(world, { purpose: 'implement', task: 7 })).toMatchObject(implement)
})

// While the start of implement/1 waits for the engine, profile_set of gates.full takes back the pass of lane 012, and a
// profile_set of the implementer model then finds no pass to take back and no prepared run to end. Catches a profile
// change that skips the write of such a lane, so that the claim keeps the digest that the next pass of the same text
// writes again, and the release after the engine denied the start sets it back to prepared on the earlier model.
test('a start of implement/1 that the engine denies after profile_set of gates.full and then of the implementer model and plan_check of the same text ends the claim, so its prompt is denied and task 7 reads open', async () => {
  const world = await laneAt('stage: plan\ntasks: {}\n')
  world.put(`${LANE}/plan.md`, CHECKED_PLAN)
  const ports = world.ports()
  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'implement', task: 7 })
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toMatchObject({ ref: '012/07/implement/1', attempt: 1 })
  await setProfile(ports, CALL, { gates: { full: 'make gate-all' } })
  await setProfile(ports, CALL, { staffing: { runs: { implement: 'claude-opus-5-5' } } })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await releaseStart(ports, '/product', '012/07/implement/1', 1)
  expect(await decideSpawn(ports, CALL, spawn)).toEqual({ deny: expect.stringContaining('No prepared dispatch') })
  expect((await laneState(world, LANE)).tasks[7]?.state).toBe('open')
})

// The owner moved the product repository between the dispatch of implement/1 and its spawn, and the brief that the
// dispatch cut names the spec, the guidance and the lane folder at /product. Catches a spawn that starts the agent on
// that brief, which then reads and writes at the old place, also where the prompt names the brief at the new place.
test('the spawn of implement/1 after a move of /product to /moved/product is refused with its cut at /product named', async () => {
  const world = await laneAt(CHECKED_7)
  await dispatchIn(world, { purpose: 'implement', task: 7 })
  world.folder('/moved')
  await world.host.run(['mv', '/product', '/moved/product'])
  productAt(world, '/moved/product')
  await useProduct(world.ports(), { ...CALL, cwd: '/moved/product' }, { product: '/moved/product' })
  const prompt = 'Dispatch 012/07/implement/1. Read your brief at ' +
    '/moved/product/pipeline/lanes/012-batch-15-api/tasks/07/brief.md and follow it.'
  const spawn = { subagentType: 'pipeline:implementer', prompt, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(world.ports(), { ...CALL, cwd: '/moved/product' }, spawn)).toEqual({
    deny: expect.stringContaining('was cut in the checkout /product,'),
  })
})

// The spawn of implement/1 was refused after a move of /product, since its brief names the old place. Catches a refusal
// that leaves the dispatch prepared, so that the new dispatch that the refusal names is refused as a second writer of
// the worktree, or a run of another purpose stays prepared and holds back each move of the lane.
test('after the refused spawn of implement/1 cut at /product, a dispatch of task 7 at /moved/product passes with no reason and its prompt starts', async () => {
  const world = await laneAt(CHECKED_7)
  await dispatchIn(world, { purpose: 'implement', task: 7 })
  world.folder('/moved')
  await world.host.run(['mv', '/product', '/moved/product'])
  productAt(world, '/moved/product')
  const call = { ...CALL, cwd: '/moved/product' }
  await useProduct(world.ports(), call, { product: '/moved/product' })
  const moved: Project = { ...PROJECT, product: '/moved/product', gitDir: '/moved/product/.git' }
  const old = 'Dispatch 012/07/implement/1. Read your brief at /moved/product/pipeline/lanes/012-batch-15-api/tasks/07/brief.md and follow it.'
  const spawn = { subagentType: 'pipeline:implementer', parentModel: 'claude-opus-5-5' }
  await decideSpawn(world.ports(), call, { ...spawn, prompt: old })
  const again = parse(await dispatch(world.ports(), moved, call, { lane: 12, purpose: 'implement', task: 7 })) as { prompt: string }
  expect(await decideSpawn(world.ports(), call, { ...spawn, prompt: again.prompt })).toMatchObject({ ref: '012/07/implement/2' })
})

/** Task 7 waits for its first fix round after implement/1 of the agent a1 started and ended. */
const FIXES_7 = [
  'stage: tasks',
  'staffing: {state: applied, option: product-default}',
  'tasks: {7: {state: fixes, class: design, round: 0, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a1, ` +
    'started_at: 2026-11-17T08:00:00Z}',
  '',
].join('\n')

// Catches a pass of an edited plan.md that leaves the stale fix/1 prepared, so that the one-writer check refuses the
// next fix and a reason takes round 2 for a round that never ran, an ending that keeps round 1 taken, and a pass of
// the text that fix/1 was cut from that ends it all the same.
test('a pass of plan_check of the same text keeps the prepared fix/1 of task 7, and a pass after an edit of plan.md ends it and gives back its round, so the next fix takes round 1 with no reason', async () => {
  const world = await laneAt(FIXES_7)
  world.put(`${LANE}/plan.md`, CHECKED_PLAN)
  const ports = world.ports()
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'fix', task: 7 })
  expect(parse(await checkPlan(ports, PROJECT, CALL, { lane: 12 }))).not.toHaveProperty('ended')
  world.put(`${LANE}/plan.md`, EDITED_PLAN)
  expect(parse(await checkPlan(ports, PROJECT, CALL, { lane: 12 }))).toMatchObject({ ended: ['012/07/fix/1'] })
  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'plan-check', ended: ['012/07/fix/1'] })
  expect(await dispatchIn(world, { purpose: 'fix', task: 7 })).toMatchObject({ ref: '012/07/fix/1' })
})

// Both dispatches of fix/1 name the one wrapper fix-07-1.md. Catches a wrapper that the second dispatch keeps from the
// first, so that the agent of attempt 2 reads fix-a.md, the brief of the attempt that staffing_apply ended.
test('the wrapper of fix/1 of task 7 names fix-b.md once fix/1, dispatched with fix-a.md and ended, is dispatched again with fix-b.md', async () => {
  const world = await laneAt(FIXES_7)
  world.put(`${LANE}/plan.md`, TWO_OPTIONS_PLAN)
  world.put(`${LANE}/fix-a.md`, 'Make the sort key stable.\n')
  world.put(`${LANE}/fix-b.md`, 'Make the sort key stable and keep the CSV export.\n')
  world.put('/plugin/kit/brief-wrapper-implementer.md', '{{brief}}\n')
  const ports = world.ports()
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatchIn(world, { purpose: 'fix', task: 7, brief: `${LANE}/fix-a.md` })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'opus-review', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  await dispatchIn(world, { purpose: 'fix', task: 7, brief: `${LANE}/fix-b.md` })
  expect(await world.files.read(`${LANE}/scratch/wrappers/fix-07-1.md`)).toBe(`${LANE}/fix-b.md\n`)
})

// fix/1 of task 7 was cut from the kit, given back by a staffing change and dispatched again, so the prompts of both
// attempts name the same brief file. Catches a spawn that compares the reference and the brief alone and starts the
// prompt of the ended attempt.
test('the spawn of the prompt of attempt 1 of fix/1 is denied once fix/1 was dispatched again as attempt 2 from the same kit brief', async () => {
  const world = await laneAt(FIXES_7)
  world.put(`${LANE}/plan.md`, TWO_OPTIONS_PLAN)
  const ports = world.ports()
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  const first = parse(await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'fix', task: 7 })) as { prompt: string }
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'opus-review', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  const second = parse(await dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'fix', task: 7 })) as { prompt: string }
  const spawn = { subagentType: 'pipeline:implementer', resumeAgentId: 'a1', parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, { ...spawn, prompt: first.prompt })).toEqual({ deny: expect.stringContaining('012/07/fix/1') })
  expect(await decideSpawn(ports, CALL, { ...spawn, prompt: second.prompt })).toMatchObject({ ref: '012/07/fix/1', attempt: 2 })
})

test('a resume of a dispatch is denied for an agent other than the one it names and passes for that one', async () => {
  const ports = (await laneAt(PREPARED)).ports()
  const spawn = { subagentType: 'pipeline:implementer', prompt: FIX_2, parentModel: 'claude-opus-5-5' }

  expect(await decideSpawn(ports, CALL, { ...spawn, resumeAgentId: 'a2' })).toEqual({
    deny: expect.stringContaining('prepared a resume of the agent a1'),
  })
  expect(await decideSpawn(ports, CALL, { ...spawn, resumeAgentId: 'a1' })).toEqual({ ref: '012/07/fix/2', attempt: 1, product: '/product' })
})

// The owner checked out main in the worktree of lane 012, whose lane.yaml records the branch batch-15. Catches a spawn
// that starts the implementer there, which commits the work of task 7 on main while its brief names batch-15, a spawn
// that claims the run before it refuses, and a check that refuses a lane on its own branch.
test('a spawn of implement/1 of lane 012 whose worktree is on main while the lane records batch-15 is denied and the dispatch stays prepared', async () => {
  const world = await laneAt(PREPARED)
  world.put(`${LANE}/lane.yaml`, `${await world.files.read(`${LANE}/lane.yaml`)}branch: batch-15\n`)
  let head = 'main'
  world.script(['git', '-C', '/work/shop-api', 'symbolic-ref'], () => ({ exitCode: 0, stdout: `refs/heads/${head}\n`, stderr: '' }))
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(world.ports(), CALL, spawn)).toEqual({ deny: expect.stringContaining('batch-15') })
  expect((await laneState(world, LANE)).dispatches['012/07/implement/1']?.state).toBe('prepared')
  head = 'batch-15'
  expect(await decideSpawn(world.ports(), CALL, spawn)).toMatchObject({ ref: '012/07/implement/1' })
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
  await expect(recordSpawn(ports, '/product', 'batch-15/-/collect/1', 1, 'r1', 'opus')).rejects.toThrow('stayed taken')

  const prep = parse(await world.files.read(`${PREP}/prep.yaml`)) as PrepFile
  expect(prep.dispatches?.['batch-15/-/collect/1']?.state).toBe('prepared')
})

const OTHER_COLLECT =
  'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n' +
  'dispatches: {batch-15/-/collect/1: {state: prepared, role: reader, model: opus, brief: /product/other.md}}\n'

// Catches a reference taken before the lock, which gives both sessions collect/1, so that one record replaces the
// other.
test('a dispatch of the prep batch-15 takes collect/2 when another session recorded collect/1 before the lock', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put(`${PREP}/prep.yaml`, 'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n')
  world.put(`${PREP}/brief-collect.md`, 'Collect the open items of the register.\n')
  // The first mkdir of the call takes the lock, and another session records its dispatch while this call waits for it.
  let isRaced = false
  const racing: Ports = {
    ...world.ports(),
    host: {
      run: async (argv, cwd) => {
        if (!isRaced && argv[0] === 'mkdir') {
          isRaced = true
          world.put(`${PREP}/prep.yaml`, OTHER_COLLECT)
        }
        return world.host.run(argv, cwd)
      },
    },
  }

  const collect = { prep: 'batch-15', purpose: 'collect', brief: `${PREP}/brief-collect.md` }
  expect(parse(await dispatch(racing, PROJECT, CALL, collect))).toMatchObject({ ref: 'batch-15/-/collect/2' })
  expect(Object.keys((parse(await world.files.read(`${PREP}/prep.yaml`)) as PrepFile).dispatches ?? {})).toEqual([
    'batch-15/-/collect/1',
    'batch-15/-/collect/2',
  ])
})

// Catches a run prepared before the floor of the profile rose, which starts below the floor that holds at its spawn.
test('the spawn of a read of prep batch-15 prepared on claude-sonnet-5 is denied under the floor opus', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put(
    `${PREP}/prep.yaml`,
    'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n' +
      `dispatches: {batch-15/-/read/1: {state: prepared, role: reader, model: claude-sonnet-5, brief: ${PREP}/r.md}}\n`,
  )
  const prompt = `Dispatch batch-15/-/read/1. Read your brief at ${PREP}/r.md and follow it.`
  const spawn = { subagentType: 'pipeline:reader', prompt, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(world.ports(), CALL, spawn)).toEqual({ deny: expect.stringContaining('floor opus') })
})

// read/1 of prep batch-15 was prepared on claude-sonnet-5 under the floor claude-sonnet-5, and profile_set of another
// session raises the floor to opus while its spawn waits for the lock. Catches a spawn of a prep run that holds the
// model to the profile that it read before the lock.
test('the spawn of read/1 of prep batch-15 behind a profile_set that raises the floor above its model is denied', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put('/product/pipeline/project.yaml', LOW_FLOOR)
  world.put(
    `${PREP}/prep.yaml`,
    'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n' +
      `dispatches: {batch-15/-/read/1: {state: prepared, role: reader, model: claude-sonnet-5, brief: ${PREP}/r.md}}\n`,
  )
  const ports = whileWaiting(world, () => world.put('/product/pipeline/project.yaml', print(PROFILE)))
  const prompt = `Dispatch batch-15/-/read/1. Read your brief at ${PREP}/r.md and follow it.`
  const spawn = { subagentType: 'pipeline:reader', prompt, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toEqual({ deny: expect.stringContaining('floor opus') })
})

// profile_set of another session staffs the reader on claude-fable-5-2 while the dispatch of a read of prep batch-15
// waits for the lock. Catches a prep dispatch that takes the model of its run from the profile that it read before the
// lock, so the run starts on the model that the owner just replaced.
test('a read of prep batch-15 behind a profile_set that staffs the reader on claude-fable-5-2 records the run on claude-fable-5-2', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put(`${PREP}/prep.yaml`, 'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n')
  world.put(`${PREP}/r.md`, 'Read the order list.\n')
  const restaffed = print({ ...PROFILE, staffing: { ...PROFILE.staffing, runs: { read: 'claude-fable-5-2' } } })
  const ports = whileWaiting(world, () => world.put('/product/pipeline/project.yaml', restaffed))
  await dispatch(ports, PROJECT, CALL, { prep: 'batch-15', purpose: 'read', brief: `${PREP}/r.md` })
  const prep = parse(await world.files.read(`${PREP}/prep.yaml`)) as PrepFile
  expect(prep.dispatches?.['batch-15/-/read/1']?.model).toBe('claude-fable-5-2')
})

// The controller wrote the brief in /product-briefs, a folder beside the product repository whose name starts with the
// same text. Catches a check for a path inside the product repository that compares the text with no slash after it,
// which records the brief as -briefs/collect.md, so that the spawn compares the prompt with a file that does not exist.
// The spawn reads the record, so the test fails whether the answer of the dispatch reads the record or the input.
test('a collect of the prep batch-15 with the brief /product-briefs/collect.md answers a prompt that names that path and that the spawn takes', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put(`${PREP}/prep.yaml`, 'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n')
  world.put('/product-briefs/collect.md', 'Collect the open items of the register.\n')
  const collect = { prep: 'batch-15', purpose: 'collect', brief: '/product-briefs/collect.md' }
  const { prompt } = parse(await dispatch(world.ports(), PROJECT, CALL, collect)) as { prompt: string }
  expect(prompt).toBe('Dispatch batch-15/-/collect/1. Read your brief at /product-briefs/collect.md and follow it.')
  const spawn = { subagentType: 'pipeline:reader', prompt, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(world.ports(), CALL, spawn)).toMatchObject({ ref: 'batch-15/-/collect/1' })
})

const MARK = 'A question on prices stays with the owner.'
const WITH_CODE: Project = { ...PROJECT, profile: { ...PROFILE, code: [API], owner_mark: MARK } }
const READ_TEMPLATE = `${PREP}/read-template.md`

/**
 * Lane 012 at open, the prep batch-15 at collect, and the checkout of api on the branch feature/csv-export at
 * 9f1c2d3e4b5a, while main, the branch of the profile, is at 7c3e9a1b2d4f.
 */
async function prepAt(): Promise<World> {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put(`${PREP}/prep.yaml`, 'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n')
  const git = ['git', '-C', '/work/shop-api', 'rev-parse']
  world.script([...git, 'HEAD'], { exitCode: 0, stdout: '9f1c2d3e4b5a\n', stderr: '' })
  world.script([...git, '--abbrev-ref', 'HEAD'], { exitCode: 0, stdout: 'feature/csv-export\n', stderr: '' })
  world.script([...git, 'main'], { exitCode: 0, stdout: '7c3e9a1b2d4f\n', stderr: '' })
  return world
}

// Catches record slots that stay empty for a prep, call slots that do not reach the brief, and a code line that names
// the branch of the profile and its head in place of the branch and the head that the checkout holds.
test('a read of prep batch-15 from a template fills prep and code from the records and topic from slots', async () => {
  const world = await prepAt()
  world.put(READ_TEMPLATE, 'Prep {{prep}}.\n{{code}}\nTopic: {{topic}}\n')
  const input = { prep: 'batch-15', purpose: 'read', template: READ_TEMPLATE, slots: { topic: 'the CSV export' } }
  await dispatch(world.ports(), WITH_CODE, CALL, input)
  expect(await world.files.read(`${PREP}/briefs/batch-15---read-1.md`)).toBe(
    'Prep batch-15.\n- api: the checkout /work/shop-api on the branch feature/csv-export at 9f1c2d3e4b5a\n' +
      'Topic: the CSV export\n',
  )
})

// Catches an owner mark slot that leaves out the definition of the product, which the collectors and the walk read in
// place of the general one, and one that falls back to none or to a blank for a profile with none. The general
// definition is a text of the module, so the test holds that line to some text and not to its wording.
test('the owner_mark slot holds the owner_mark of the profile, and the general definition for a profile with none', async () => {
  const world = await prepAt()
  world.put(READ_TEMPLATE, '{{owner_mark}}\n')
  const input = { prep: 'batch-15', purpose: 'read', template: READ_TEMPLATE }
  // The dispatch reads the profile on record under the lock, so the file holds the profile of each call first.
  world.put('/product/pipeline/project.yaml', print(WITH_CODE.profile))
  await dispatch(world.ports(), WITH_CODE, CALL, input)
  world.put('/product/pipeline/project.yaml', print(PROJECT.profile))
  await dispatch(world.ports(), PROJECT, CALL, input)
  expect(await world.files.read(`${PREP}/briefs/batch-15---read-1.md`)).toBe(`${MARK}\n`)
  const general = await world.files.read(`${PREP}/briefs/batch-15---read-2.md`)
  expect(general).not.toBe('none\n')
  expect(general).toMatch(/\w/)
})

// Catches a call slot that replaces a value of the records, as a worktree that sends the agent into another folder, and
// slots that a brief file leaves unread.
test('dispatch refuses the call slot worktree, which the records fill, and slots beside a brief file', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put(`${LANE}/read-template.md`, 'Read {{worktree}}.\n')
  world.put(`${LANE}/read.md`, 'Read the worktree.\n')
  const template = { purpose: 'read', template: `${LANE}/read-template.md`, slots: { worktree: '/elsewhere' } }
  await expect(dispatchIn(world, template)).rejects.toThrow('worktree')
  const brief = { purpose: 'read', brief: `${LANE}/read.md`, slots: { topic: 'the CSV export' } }
  await expect(dispatchIn(world, brief)).rejects.toThrow('reads no template and no slots')
})

// Catches a check of the call slots that takes each string, so that a blank topic fills the template and the agent
// reads a brief with no topic.
test('dispatch refuses the slot topic that holds a blank text', async () => {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put(`${LANE}/read-template.md`, 'Read {{topic}}.\n')
  const template = { purpose: 'read', template: `${LANE}/read-template.md`, slots: { topic: ' \n ' } }
  await expect(dispatchIn(world, template)).rejects.toThrow('topic')
})

// Catches a common brief cut again at each collect, which refuses the second part for want of the common slots or
// writes over the text that the first part reads, a first collect that writes the common brief before its part brief
// fails for a missing slot, so the retry keeps the common values of the refused call, and a refused collect that
// records its run, which leaves a prepared run with no brief.
test('a first collect of prep batch-15 without the slot letter writes nothing, the retry writes collector-common.md, and the second collect keeps it and cuts a part brief that names it', async () => {
  const world = await prepAt()
  world.put('/plugin/kit/brief-collect-common.md', 'Batch {{prep}}: {{batch}}\n')
  world.put('/plugin/kit/brief-collect.md', 'Read {{common}}. Part {{letter}}.\n')
  const collect = (slots: Record<string, string>): Promise<string> =>
    dispatch(world.ports(), WITH_CODE, CALL, { prep: 'batch-15', purpose: 'collect', slots })
  await expect(collect({ batch: 'The residuals of lane 11.' })).rejects.toThrow('{{letter}}')
  expect(await world.files.exists(`${PREP}/collector-common.md`)).toBe(false)
  expect((parse(await world.files.read(`${PREP}/prep.yaml`)) as PrepFile).dispatches).toBeUndefined()
  await collect({ batch: 'The residuals of lane 012.', letter: 'a' })
  await collect({ letter: 'b' })
  expect(await world.files.read(`${PREP}/collector-common.md`)).toBe('Batch batch-15: The residuals of lane 012.\n')
  expect(await world.files.read(`${PREP}/briefs/batch-15---collect-2.md`)).toBe(`Read ${PREP}/collector-common.md. Part b.\n`)
})

// Catches a part whose output file requirements-A.md the part_files slot of the index leaves out, so that the index
// agent never reads that part.
test('a first collect of prep batch-15 from the kit with the letter A is refused and writes neither brief', async () => {
  const world = await prepAt()
  world.put('/plugin/kit/brief-collect-common.md', 'Batch {{prep}}: {{batch}}\n')
  world.put('/plugin/kit/brief-collect.md', 'Read {{common}}. Part {{letter}}.\n')
  const slots = { batch: 'The residuals of lane 012.', letter: 'A' }
  await expect(dispatch(world.ports(), WITH_CODE, CALL, { prep: 'batch-15', purpose: 'collect', slots })).rejects.toThrow('letter A')
  expect(await world.files.exists(`${PREP}/collector-common.md`)).toBe(false)
  expect(await world.files.exists(`${PREP}/briefs/batch-15---collect-1.md`)).toBe(false)
})

// The owner moved the product repository from /product to /product-2 after the first collect of prep batch-15 cut
// collector-common.md there. Catches a kit collect at /product-2 that keeps that common brief, which sends each later
// part to the output folder of the old place.
test('a kit collect of prep batch-15 after a move of the product to /product-2 cuts collector-common.md with /product-2', async () => {
  const world = await prepAt()
  world.put('/plugin/kit/brief-collect-common.md', 'Notes in {{notes}}.\n')
  world.put('/plugin/kit/brief-collect.md', 'Read {{common}}. Part {{letter}}.\n')
  const collect = (letter: string) => ({ prep: 'batch-15', purpose: 'collect', slots: { letter } })
  await dispatch(world.ports(), PROJECT, CALL, collect('a'))
  await world.host.run(['mv', '/product', '/product-2'])
  productAt(world, '/product-2')
  const moved: Project = { ...PROJECT, product: '/product-2', gitDir: '/product-2/.git' }
  await dispatch(world.ports(), moved, { ...CALL, cwd: '/product-2' }, collect('b'))
  expect(await world.files.read('/product-2/pipeline/preps/batch-15/collector-common.md')).toBe(
    'Notes in /product-2/pipeline/preps/batch-15/notes.\n',
  )
})

/** The text of a register item of the kind request with the origin `by` and, for the owner, the words `words`. */
function requestText(id: string, by: string, at: string, words: string | null): string {
  const said = words === null ? 'null' : words
  return [
    '---',
    `id: ${id}`,
    'kind: request',
    'state: assigned',
    'title: Collect the open items',
    `origin: {by: ${by}, at: ${at}, lane: null, words: ${said}}`,
    'target: {prep: batch-15, lane: null}',
    'history: []',
    '---',
    '',
    'The request.',
    '',
  ].join('\n')
}

// Catches words of another origin that reach the brief of every collector as the owner's.
test('the requests slot of prep batch-15 holds the words of R-0001, which the owner raised, and leaves out R-0002 of the controller', async () => {
  const world = await prepAt()
  world.put(`${PREP}/prep.yaml`, 'prep: batch-15\nstate: collect\nscope: [R-0001, R-0002]\nlanes: []\nnext: null\n')
  world.put('/product/pipeline/register/items/R-0001.md', requestText('R-0001', 'owner', '2026-11-30T09:00Z', 'Collect the residuals of lane 012'))
  world.put('/product/pipeline/register/items/R-0002.md', requestText('R-0002', 'controller', '2026-11-30T09:10Z', null))
  world.put(READ_TEMPLATE, '{{requests}}\n')
  await dispatch(world.ports(), WITH_CODE, CALL, { prep: 'batch-15', purpose: 'read', template: READ_TEMPLATE })
  expect(await world.files.read(`${PREP}/briefs/batch-15---read-1.md`)).toBe(
    '- R-0001 (2026-11-30): "Collect the residuals of lane 012"\n',
  )
})

// Catches an index brief that lists the index file itself, a report or a copy of a part as a part, which the index
// agent would count twice.
test('an index of prep batch-15 lists requirements-a.md and requirements-b.md with their line counts and no other file of notes/', async () => {
  const world = await prepAt()
  world.put('/plugin/kit/brief-index.md', '{{part_files}}\n')
  world.put(`${PREP}/notes/requirements-a.md`, 'One\nTwo\nREPORT COMPLETE\n')
  world.put(`${PREP}/notes/requirements-a-backup.md`, 'One\nTwo\nREPORT COMPLETE\n')
  world.put(`${PREP}/notes/requirements-b.md`, 'One\nREPORT COMPLETE\n')
  world.put(`${PREP}/notes/requirements.md`, 'The index.\n')
  world.put(`${PREP}/notes/collect-1.md`, 'A report.\n')
  await dispatch(world.ports(), WITH_CODE, CALL, { prep: 'batch-15', purpose: 'index' })
  expect(await world.files.read(`${PREP}/briefs/batch-15---index-1.md`)).toBe(
    `- ${PREP}/notes/requirements-a.md: 3 lines\n- ${PREP}/notes/requirements-b.md: 2 lines\n`,
  )
})

const DIFF = ['git', '-C', '/work/shop-api', '--literal-pathspecs', 'diff', '--name-only', '-z', '--diff-filter=d']

/**
 * Lane 012 at the head 9f1c2d3e4b5a, with the simplify template and the angle reuse in the kit. The range changed two
 * files of src/orders, one of docs and none of src/billing.
 */
async function simplifyAt(): Promise<World> {
  const world = await laneAt('stage: simplify\ntasks: {}\n')
  world.put('/plugin/kit/brief-simplify-angle.md', '{{chunk}} / {{angle}}\n{{files}}\n{{angle_text}}')
  world.put('/plugin/kit/angles/reuse.md', 'Count a helper that the range writes again.\n')
  world.script(['git', '-C', '/work/shop-api', 'rev-parse', 'HEAD'], { exitCode: 0, stdout: '9f1c2d3e4b5a\n', stderr: '' })
  const range = [...DIFF, '7652c3e..9f1c2d3e4b5a', '--']
  const orders = 'src/orders/list.ts\0src/orders/sort.ts\0'
  world.script([...range, 'src/orders'], { exitCode: 0, stdout: orders, stderr: '' })
  world.script([...range, 'src/orders', 'docs'], { exitCode: 0, stdout: `${orders}docs/guide.md\0`, stderr: '' })
  return world
}

function angleOf(world: World, chunk: string, angle: string): Promise<string> {
  return dispatch(world.ports(), PROJECT, CALL, { lane: 12, purpose: 'simplify-angle', slots: { chunk, angle } })
}

// Catches a reviewer brief over the whole diff in place of its chunk, or with the text of another angle.
test('a simplify-angle of lane 012 for src/orders and reuse cuts the changed files of src/orders and the reuse text into its brief', async () => {
  const world = await simplifyAt()
  const { ref } = parse(await angleOf(world, 'src/orders', 'reuse')) as { ref: string }
  expect(await world.files.read(`${LANE}/scratch/briefs/${ref.replaceAll('/', '-')}.md`)).toBe(
    'src/orders / reuse\n- src/orders/list.ts\n- src/orders/sort.ts\nCount a helper that the range writes again.\n',
  )
})

// Catches a diff call that takes the first path of the chunk alone, whose list lacks docs/guide.md.
test('a simplify-angle of lane 012 for the chunk of src/orders and docs cuts the changed files of both into its brief', async () => {
  const world = await simplifyAt()
  const { ref } = parse(await angleOf(world, 'src/orders\ndocs', 'reuse')) as { ref: string }
  expect(await world.files.read(`${LANE}/scratch/briefs/${ref.replaceAll('/', '-')}.md`)).toBe(
    'src/orders\ndocs / reuse\n- src/orders/list.ts\n- src/orders/sort.ts\n- docs/guide.md\n' +
      'Count a helper that the range writes again.\n',
  )
})

// git refuses the whole diff for an empty path. Catches a split of the chunk that lets the empty line after the last
// path through, so a chunk of right paths fails in the words of git.
test('a simplify-angle of lane 012 for a chunk of src/orders and docs that ends with a line break hands git no empty path', async () => {
  const world = await simplifyAt()
  const fatal = 'fatal: empty string is not a valid pathspec. please use . instead if you meant to match all paths\n'
  world.script([...DIFF, '7652c3e..9f1c2d3e4b5a', '--', 'src/orders', 'docs', ''], { exitCode: 128, stdout: '', stderr: fatal })
  const { ref } = parse(await angleOf(world, 'src/orders\ndocs\n', 'reuse')) as { ref: string }
  expect(await world.files.read(`${LANE}/scratch/briefs/${ref.replaceAll('/', '-')}.md`)).toBe(
    'src/orders\ndocs\n / reuse\n- src/orders/list.ts\n- src/orders/sort.ts\n- docs/guide.md\n' +
      'Count a helper that the range writes again.\n',
  )
})

// Catches a review of an angle that the kit lacks and of a chunk in which the range changed nothing, and checks of the
// slots that refuse a filled brief, which wins over the template.
test('a simplify-angle refuses the angle speed and the chunk src/billing, where the range changed no file, and passes a filled brief with no slots', async () => {
  const world = await simplifyAt()
  await expect(angleOf(world, 'src/orders', 'speed')).rejects.toThrow('no angle speed')
  await expect(angleOf(world, 'src/billing', 'reuse')).rejects.toThrow('changed no file')
  world.put(`${LANE}/angle.md`, 'Review src/orders from the angle reuse.\n')
  expect(await dispatchIn(world, { purpose: 'simplify-angle', brief: `${LANE}/angle.md` })).toMatchObject({
    ref: '012/-/simplify-angle/1',
  })
})

// The fake world resolves no `..`, so the text of a kit brief stands at the very path that the module asks for. Catches
// an angle read with no check of its name, which takes kit/brief-author.md for an angle.
test('a simplify-angle refuses the angle ../brief-author', async () => {
  const world = await simplifyAt()
  world.put('/plugin/kit/angles/../brief-author.md', 'Dispatch {{ref}}.\n')
  await expect(angleOf(world, 'src/orders', '../brief-author')).rejects.toThrow('no angle ../brief-author')
})

const ON_LANE = { lane: 12, purpose: 'walk-draft', brief: `${PREP}/brief-walk.md` }
const ON_PREP = { prep: 'batch-15', purpose: 'walk-draft', brief: `${PREP}/brief-walk.md` }

/** Lane 012 at the stage open, the prep batch-15, and the filled brief of a walk in the folder of the prep. */
async function walkAt(): Promise<World> {
  const world = await laneAt('stage: open\ntasks: {}\n')
  world.put(`${PREP}/prep.yaml`, 'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n')
  world.put(`${PREP}/brief-walk.md`, 'Draft the items of the walk behind the first one.\n')
  return world
}

// The profile staffs the reader on opus, and the brief is a filled file. Catches a walk draft staffed by the profile,
// on a lane or on a prep, whose recommendations the owner reads as the controller's.
test('a walk-draft of lane 012 and of the prep batch-15 runs on the model of the main loop and not on the model of the reader', async () => {
  const world = await walkAt()
  const staffed = { agent_type: 'pipeline:reader', model: 'inherit' }
  expect(parse(await dispatch(world.ports(), PROJECT, CALL, ON_LANE))).toMatchObject(staffed)
  expect(parse(await dispatch(world.ports(), PROJECT, CALL, ON_PREP))).toMatchObject(staffed)
})

// Task 7 of lane 012 is open. Catches a walk-draft with a task, whose reference 012/07/walk-draft/1 counts the drafts
// number from 1 again, so that it writes the drafts file of 012/-/walk-draft/1.
test('a walk-draft of lane 012 with task 7 is refused and records no dispatch', async () => {
  const world = await laneAt(CHECKED_7)
  world.put(`${PREP}/brief-walk.md`, 'Draft the items of the walk behind the first one.\n')
  await expect(dispatch(world.ports(), PROJECT, CALL, { ...ON_LANE, task: 7 })).rejects.toThrow('takes no task')
  expect((await laneState(world, LANE)).dispatches).toEqual({})
})

// The floor of PROFILE is opus. Catches a walk draft on a model that the staffing rules refuse for each role agent.
test('a walk-draft is refused while the main loop runs on claude-sonnet-4-6, below the floor opus', async () => {
  const world = await walkAt()
  world.sessionModel = 'claude-sonnet-4-6'
  await expect(dispatch(world.ports(), PROJECT, CALL, ON_PREP)).rejects.toThrow('floor opus')
})

// A stand-in for kit/brief-walk-draft.md with the record slots that it names, so the test follows the cut through the
// kit path and leaves the text of the kit file to the review of a change to it. The call is the one that
// presenting-owner-items makes. Catches a walk-draft of a lane or a prep that the dispatch refuses for want of a kit
// template, slots n and skills that the cut leaves without a value, and a call slot walk_items that a record slot of
// the lane or the prep holds, which would refuse each walk of that holder, as the call slot items would on a lane.
test('a walk-draft of lane 012 and of the prep batch-15 from the kit template cuts the walk items of the call into its brief', async () => {
  const world = await walkAt()
  world.put('/plugin/kit/brief-walk-draft.md', '{{ref}} {{n}} {{skills}}\n{{walk_items}}\n')
  const slots = { walk_items: '- Q-07: the sort key, from notes/requirements.md' }
  await dispatch(world.ports(), PROJECT, CALL, { lane: 12, purpose: 'walk-draft', slots })
  await dispatch(world.ports(), PROJECT, CALL, { prep: 'batch-15', purpose: 'walk-draft', slots })
  expect(await world.files.read(`${LANE}/scratch/briefs/012---walk-draft-1.md`)).toBe(
    '012/-/walk-draft/1 1 /plugin/skills\n- Q-07: the sort key, from notes/requirements.md\n',
  )
  expect(await world.files.read(`${PREP}/briefs/batch-15---walk-draft-1.md`)).toBe(
    'batch-15/-/walk-draft/1 1 /plugin/skills\n- Q-07: the sort key, from notes/requirements.md\n',
  )
})

// kit/brief-walk-draft.md serves preps as well and holds neither the check of the worktree nor the instruction files of
// the code repository. Catches a walk-draft of a lane cut from the kit that reaches its agent with no wrapper, so that
// its git commands run in the folder where it started.
test('a walk-draft of lane 012 records a wrapper brief under scratch/wrappers', async () => {
  const world = await walkAt()
  world.put('/plugin/kit/brief-walk-draft.md', '{{ref}} {{walk_items}}\n')
  world.put('/plugin/kit/brief-wrapper.md', '{{worktree}}\n{{brief}}\n')
  const slots = { walk_items: '- Q-07: the sort key, from notes/requirements.md' }
  const { prompt } = await dispatchIn(world, { purpose: 'walk-draft', slots })
  const wrapper = `${LANE}/scratch/wrappers/walk-draft-1.md`
  expect(prompt).toBe(`Dispatch 012/-/walk-draft/1. Read your brief at ${wrapper} and follow it.`)
  expect(await world.files.read(wrapper)).toBe(`/work/shop-api\n${LANE}/scratch/briefs/012---walk-draft-1.md\n`)
})

// The key and not its text, which only a decision changes. Catches a condition that gives the answer of a walk-draft
// the line as well, and an answer that leaves the key out for each purpose.
test('the answer of dispatch names the end of the turn for 012/07/implement/1 and not for the walk-draft of lane 012', async () => {
  const implement = await dispatchIn(await laneAt(CHECKED_7), { purpose: 'implement', task: 7 })
  const walk = await dispatchIn(await walkAt(), ON_LANE)
  expect(implement).toHaveProperty('next')
  expect(walk).not.toHaveProperty('next')
})

/** PLAN_7_AND_8 with the option low-7, which runs the implementer of task 7 at the effort low. */
const LOW_7_PLAN = PLAN_7_AND_8.replace(
  '    - {name: product-default}',
  '    - {name: product-default}\n    - {name: low-7, efforts: {tasks: {7: {implementer: low}}}}',
)

/**
 * Lane 012 under the applied option low-7 of LOW_7_PLAN and a profile that runs each implement at high, with task 7 at
 * `task7` and task 8 open.
 */
async function lowSevenAt(task7: string): Promise<World> {
  const world = await laneAt(`stage: plan\ntasks: {7: {state: ${task7}, class: design, round: 0, commits: []}}\n`)
  const efforts = { runs: { implement: 'high' } }
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, staffing: { ...PROFILE.staffing, efforts } }))
  world.put(`${LANE}/plan.md`, LOW_7_PLAN)
  const ports = world.ports()
  await propose(ports, PROJECT, CALL, { lane: 12 })
  await apply(ports, PROJECT, CALL, { lane: 12, option: 'low-7', words: 'go' })
  await checkPlan(ports, PROJECT, CALL, { lane: 12 })
  return world
}

// Task 8 depends on task 7, so its implement runs in a lane where task 7 is complete. Catches a lookup that reads the
// profile before the option, and a staffing that drops the efforts of the option on its way to the dispatch.
test('the implements of tasks 7 and 8 record low and high under an option with efforts.tasks.7.implementer low and a profile with efforts.runs.implement high', async () => {
  const open = await lowSevenAt('open')
  const complete = await lowSevenAt('complete')

  await dispatchIn(open, { purpose: 'implement', task: 7 })
  await dispatchIn(complete, { purpose: 'implement', task: 8 })

  expect((await laneState(open, LANE)).dispatches['012/07/implement/1']?.effort).toBe('low')
  expect((await laneState(complete, LANE)).dispatches['012/08/implement/1']?.effort).toBe('high')
})

// A reload of the module empties the effort that the spawn hook holds in memory, and the step hook then reads the store
// key of the agent. Catches a record of the start that leaves the effort out of the store key, so that after a reload
// each request of a8 goes at the effort of the session.
test('effortOfRun answers high for a8 once the start of implement/1 of task 8 at high is on record', async () => {
  const world = await lowSevenAt('complete')
  const answer = await dispatchIn(world, { purpose: 'implement', task: 8 })

  await started(world, answer, 'a8')

  expect(await effortOfRun(world.ports(), 'a8')).toBe('high')
})

// The read is a run of the reader beside the walk-draft under the same profile. Catches a prepare that gives a
// walk-draft the effort of the staffing, which would set the effort of a run on the model of the main loop, and a
// lookup that skips efforts.default.
test('a walk-draft records no effort and a read records high under efforts.default high', async () => {
  const world = await walkAt()
  const efforts = { default: 'high' }
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, staffing: { ...PROFILE.staffing, efforts } }))

  await dispatch(world.ports(), PROJECT, CALL, ON_LANE)
  await dispatchIn(world, { purpose: 'read', brief: `${PREP}/brief-walk.md` })

  const { dispatches } = await laneState(world, LANE)
  expect(dispatches['012/-/walk-draft/1']).not.toHaveProperty('effort')
  expect(dispatches['012/-/read/1']?.effort).toBe('high')
})
