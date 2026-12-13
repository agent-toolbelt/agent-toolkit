import type { AgentSpawnInput, On, TurnCompleteInput, TurnStepInput } from 'claude-code'
import { type Engine, expect, mock, type Plugin, test } from 'claude-code/testing'
import { TOOLS } from '../hooks/core/tools'
import type { Effort, State } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { beneath, ROW_PROPS } from './support/engine'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneStateText } from './support/records'

const LANE = '/product/pipeline/lanes/012-batch-15-api'
const STATE = `${LANE}/ledger/state.yaml`
const PREP = '/product/pipeline/preps/batch-15'
const START = { cwd: '/product', surface: 'terminal', isInteractive: false } as const
/** The SHA-256 of the plan.md that `laneWith` puts. */
const PLAN_SHA = '3ba58dd0422693e9a97e44daff555b477c5ce6802e84c7f8e79154baec6c5e8e'
/** The code repository of lane 012, whose row the check of the worktree of a dispatch reads. */
const API = { name: 'api', path: '/work/shop-api', branch: 'main', worktrees: '/work/shop-api.worktrees', setup: [], resume: [] }

/**
 * Project shop with lane 012, whose staffing is at `staffing`, whose plan.md passed plan_check, and whose dispatches
 * 012/07/implement/1 and 012/07/review/1 are prepared on opus, implement/1 at `effort` where it is given.
 */
async function laneWith(staffing: 'applied' | 'waiting', effort?: Effort): Promise<World> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  world.cwd = '/product'
  productAt(world)
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, code: [API] }))
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE}/plan.md`, '### Task 7: Sort\n')
  world.put(
    STATE,
    laneStateText(
      [
        'stage: tasks',
        `staffing: {state: ${staffing}, option: product-default}`,
        `plan_checked: ${PLAN_SHA}`,
        'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
        'dispatches:',
        `  012/07/implement/1: {state: prepared, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, ` +
          `plan_digest: ${PLAN_SHA}${effort === undefined ? '' : `, effort: ${effort}`}}`,
        `  012/07/review/1: {state: prepared, role: reviewer, model: opus, brief: ${LANE}/scratch/briefs/review-1.md, ` +
          `plan_digest: ${PLAN_SHA}}`,
        '',
      ].join('\n'),
    ),
  )
  return world
}

const IMPLEMENT: AgentSpawnInput = {
  tool_use_id: 'toolu_implement',
  prompt: `Dispatch 012/07/implement/1. Read your brief at ${LANE}/tasks/07/brief.md and follow it.`,
  description: 'Implement task 7',
  subagentType: 'pipeline:implementer',
  provider: { plugin: 'pipeline', tier: 'user' },
  parentModel: 'claude-fable-5-2',
  background: false,
  fork: false,
}

test('a prepared dispatch reaches the engine on the staffed model and not on the caller model', async ($, on) => {
  const world = await laneWith('applied')
  let model: string | undefined
  on('agent.spawn', (_, e) => {
    model = e.model
    return { model: 'claude-opus-5-5', agentId: 'a1' }
  })
  beneath(on, world)

  await $.agent.spawn(IMPLEMENT)

  expect(model).toBe('opus')
})

test('a spawn records the agent and the model that the engine answered', async ($, on) => {
  const world = await laneWith('applied')
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: 'a1' }))
  beneath(on, world)

  await $.agent.spawn(IMPLEMENT)

  const state = parse(await world.files.read(STATE)) as State
  expect(state.dispatches['012/07/implement/1']).toMatchObject({
    state: 'started',
    agent: 'a1',
    model: 'claude-opus-5-5',
  })
})

// $.ui.mount holds a tree to the element table of its surface.
const SURFACES = ['terminal', 'desktop'] as const

/** The text of the Button of lane 012 in a row mounted on `surface`. */
async function lineOf12($: Engine, surface: (typeof SURFACES)[number]): Promise<string | undefined> {
  const row = await $.ui.mount({ plugin: 'pipeline', surface, component: 'AbovePrompt', props: ROW_PROPS })
  const text = (await row.find({ type: 'Button', key: 'lane-12' }))?.text
  await row.unmount()
  return text
}

// No tool call and no turn end comes between the spawn and the second read of the row. Catches a row that learns of
// the start of a run at the report of the run.
test('the line of lane 012 draws ▸ implement 7 once the spawn of 012/07/implement/1 is on record', async ($, on) => {
  const world = await laneWith('applied')
  // The status reads the kit in the folder of the plugin, which the world does not hold.
  const stages = /\/kit\/stages\.yaml$/
  on('fs.exists', { path: stages }, () => ({ value: true }))
  on('fs.read', { path: stages }, () => ({ value: 'stages:\n  - {id: tasks, skill: s}\n' }))
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: 'a1' }))
  beneath(on, world)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  // The line stands before the spawn with no run on it, so the run that it draws behind the spawn comes from the start.
  for (const surface of SURFACES) {
    const line = await lineOf12($, surface)
    expect(line).toMatch(/^ {2}012 /)
    expect(line).not.toContain('▸')
  }

  await $.agent.spawn(IMPLEMENT)

  for (const surface of SURFACES) expect(await lineOf12($, surface)).toContain('▸ implement 7')
})

// Catches a start of a role agent of a lane in the folder of the session, from which its bare commands reach another
// repository.
test('a start of implement/1 of lane 012 reaches the engine with the worktree /work/shop-api as its folder', async ($, on) => {
  const world = await laneWith('applied')
  let cwd: string | undefined
  on('agent.spawn', (_, e) => {
    cwd = e.cwd
    return { model: 'claude-opus-5-5', agentId: 'a1' }
  })
  beneath(on, world)
  await $.agent.spawn(IMPLEMENT)
  expect(cwd).toBe('/work/shop-api')
})

// Two Agent calls of one message can carry the prompt of one dispatch, and the engine can run their hooks at once.
test('two starts of one dispatch at once start one agent and deny the other', async ($, on) => {
  const world = await laneWith('applied')
  let starts = 0
  on('agent.spawn', () => {
    starts += 1
    return { model: 'claude-opus-5-5', agentId: `a${starts}` }
  })
  beneath(on, world)

  const answers = await Promise.all([
    $.agent.spawn(IMPLEMENT),
    $.agent.spawn({ ...IMPLEMENT, tool_use_id: 'toolu_implement_again' }),
  ])

  expect(starts).toBe(1)
  expect(answers.filter(answer => answer.deny !== undefined)).toHaveLength(1)
})

// The second read of the state file answers the text that it read once the other start settled, so the start that
// made it reads the dispatch as prepared after the other start was recorded.
test('a start whose read of its dispatch comes back after another start of it ended is denied', async ($, on) => {
  const world = await laneWith('applied')
  let starts = 0
  on('agent.spawn', () => {
    starts += 1
    return { model: 'claude-opus-5-5', agentId: `a${starts}` }
  })
  let reads = 0
  let settled: Promise<unknown> = Promise.resolve()
  on('fs.read', { path: STATE }, async (_, e) => {
    reads += 1
    const read = reads
    const value = await world.files.read(e.path)
    if (read === 2) await settled
    return { value }
  })
  beneath(on, world)

  const first = $.agent.spawn(IMPLEMENT)
  const again = $.agent.spawn({ ...IMPLEMENT, tool_use_id: 'toolu_implement_again' })
  settled = Promise.race([first, again])
  const answers = await Promise.all([first, again])

  expect(starts).toBe(1)
  expect(answers.filter(answer => answer.deny !== undefined)).toHaveLength(1)
})

// The first start cannot read the state file, the second spawns the wrong role, and the engine denies the third.
test('a start that is refused, fails or is denied leaves its dispatch open to the next start', async ($, on) => {
  const world = await laneWith('applied')
  let isEngineDenying = true
  on('agent.spawn', () => {
    if (!isEngineDenying) return { model: 'claude-opus-5-5', agentId: 'a1' }
    isEngineDenying = false
    return { deny: 'The session has no room for another agent.' }
  })
  let isStateLocked = true
  on('fs.read', { path: STATE }, async (_, e) => {
    if (!isStateLocked) return { value: await world.files.read(e.path) }
    isStateLocked = false
    return { deny: 'EACCES: permission denied' }
  })
  beneath(on, world)

  const failed = await $.agent.spawn(IMPLEMENT)
  const refused = await $.agent.spawn({ ...IMPLEMENT, subagentType: 'pipeline:reviewer' })
  const denied = await $.agent.spawn(IMPLEMENT)
  const answer = await $.agent.spawn(IMPLEMENT)

  expect([failed.deny, refused.deny, denied.deny]).toEqual([
    expect.stringContaining('EACCES'),
    expect.stringContaining('is a run of the role implementer'),
    'The session has no room for another agent.',
  ])
  expect(answer).toEqual({ model: 'claude-opus-5-5', agentId: 'a1' })
})

// Nothing beneath the plugin answers the start, so the start that the hook passes on rejects, as a start that the
// engine fails does. Catches a hook that leaves the claim of implement/1 starting after the failed start, which no
// spawn passes and which holds back each move of the lane.
test('a start of implement/1 that rejects beneath the hook leaves 012/07/implement/1 prepared', async ($, on) => {
  const world = await laneWith('applied')
  beneath(on, world)
  // The failed start reaches the caller as well, and the claim is what the test reads.
  await $.agent.spawn(IMPLEMENT).catch(() => undefined)
  const state = parse(await world.files.read(STATE)) as State
  expect(state.dispatches['012/07/implement/1']?.state).toBe('prepared')
})

test('a spawn under a staffing that waits for the owner is denied and starts no agent', async ($, on) => {
  const world = await laneWith('waiting')
  let isStarted = false
  on('agent.spawn', () => {
    isStarted = true
    return { model: 'claude-opus-5-5', agentId: 'a1' }
  })
  beneath(on, world)

  const answer = await $.agent.spawn(IMPLEMENT)

  expect(answer.deny).toContain("waits for the owner's words")
  expect(isStarted).toBe(false)
})

test('a spawn whose hook cannot read the state file is denied and starts no agent', async ($, on) => {
  const world = await laneWith('applied')
  let isStarted = false
  on('agent.spawn', () => {
    isStarted = true
    return { model: 'claude-opus-5-5', agentId: 'a1' }
  })
  on('fs.read', { path: STATE }, () => ({ deny: 'EACCES: permission denied' }))
  beneath(on, world)

  const answer = await $.agent.spawn(IMPLEMENT)

  expect(answer.deny).toContain('EACCES')
  expect(isStarted).toBe(false)
})

// The engine answers the staffed opus as an id of the same family for the implementer, and a session that forces
// another model answers claude-fable-5-2 for the reviewer.
test("a start on a model of another rank than the staffed one is marked for the owner's eye", async ($, on) => {
  const world = await laneWith('applied')
  on('agent.spawn', (_, e) =>
    e.subagentType === 'pipeline:reviewer'
      ? { model: 'claude-fable-5-2', agentId: 'a2' }
      : { model: 'claude-opus-5-5', agentId: 'a1' },
  )
  beneath(on, world)

  await $.agent.spawn(IMPLEMENT)
  await $.agent.spawn({
    ...IMPLEMENT,
    tool_use_id: 'toolu_review',
    prompt: `Dispatch 012/07/review/1. Read your brief at ${LANE}/scratch/briefs/review-1.md and follow it.`,
    subagentType: 'pipeline:reviewer',
  })

  expect(parse(await world.files.read(`${LANE}/ledger/journal.yaml`))).toEqual([
    {
      at: '2026-11-17T09:00Z',
      event: 'spawn',
      ref: '012/07/review/1',
      agent: 'a2',
      staffed: 'opus',
      model: 'claude-fable-5-2',
      eye: true,
    },
  ])
})

// The journal of the lane refuses writes, so the record of the start lands in the state file and the mark fails.
test('a start whose mark of another model fails keeps the started agent and tells the controller', async ($, on) => {
  const world = await laneWith('applied')
  on('agent.spawn', () => ({ model: 'claude-fable-5-2', agentId: 'a2' }))
  // The temporary file carries the token of the process, which the module makes at random.
  on('fs.write', { path: new RegExp(`^${LANE}/ledger/journal\\.yaml\\..+\\.tmp$`) }, () => ({
    deny: 'EACCES: permission denied',
  }))
  const session = mock.session(on)
  beneath(on, world)

  const answer = await $.agent.spawn({
    ...IMPLEMENT,
    tool_use_id: 'toolu_review',
    prompt: `Dispatch 012/07/review/1. Read your brief at ${LANE}/scratch/briefs/review-1.md and follow it.`,
    subagentType: 'pipeline:reviewer',
  })

  expect(answer).toEqual({ model: 'claude-fable-5-2', agentId: 'a2' })
  const state = parse(await world.files.read(STATE)) as State
  expect(state.dispatches['012/07/review/1']).toMatchObject({ state: 'started', agent: 'a2' })
  expect(session.appended()).toMatchObject([
    {
      message: {
        type: 'user',
        content: [{ type: 'text', text: expect.stringMatching(/agent a2 .*claude-fable-5-2.*opus.*EACCES/) }],
      },
    },
  ])
})

// Another session closes lane 012 once the start of a2 is on record, before the mark of its model claude-fable-5-2
// reads the lane. Catches a mark that writes into the journal of a lane that closed, or that fails on it and tells the
// controller.
test('a start on another model whose lane closed after the record of the start gets no mark and no note', async ($, on) => {
  const world = await laneWith('applied')
  on('agent.spawn', () => ({ model: 'claude-fable-5-2', agentId: 'a2' }))
  on('fs.read', { path: STATE }, async (_, e) => {
    const text = await world.files.read(e.path)
    if (text.includes('agent: a2') && !text.includes('closed:')) {
      world.put(STATE, `${text}closed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T09:00Z}\n`)
    }
    return { value: await world.files.read(e.path) }
  })
  const session = mock.session(on)
  beneath(on, world)

  await $.agent.spawn({
    ...IMPLEMENT,
    tool_use_id: 'toolu_review',
    prompt: `Dispatch 012/07/review/1. Read your brief at ${LANE}/scratch/briefs/review-1.md and follow it.`,
    subagentType: 'pipeline:reviewer',
  })

  expect(await world.files.exists(`${LANE}/ledger/journal.yaml`)).toBe(false)
  expect(session.appended()).toEqual([])
})

// A lock folder of 10 seconds stands for a lane opening of the prep in another session, which holds prep.yaml. The
// handler of the start makes it, so the lock comes after the decision and before the record.
test('a start whose record fails on a held lock keeps the started agent and tells the controller', async ($, on) => {
  const world = await laneWith('applied')
  world.put(
    `${PREP}/prep.yaml`,
    [
      'prep: batch-15',
      'state: collect',
      'scope: []',
      'lanes: []',
      'next: null',
      'dispatches:',
      `  batch-15/-/collect/1: {state: prepared, role: reader, model: opus, brief: ${PREP}/brief-collect.md}`,
      '',
    ].join('\n'),
  )
  on('agent.spawn', () => {
    world.folder('/product/.git/pipeline.lock', world.now - 10_000)
    return { model: 'claude-opus-5-5', agentId: 'r1' }
  })
  const session = mock.session(on)
  beneath(on, world)

  const answer = await $.agent.spawn({
    ...IMPLEMENT,
    prompt: `Dispatch batch-15/-/collect/1. Read your brief at ${PREP}/brief-collect.md and follow it.`,
    subagentType: 'pipeline:reader',
  })

  expect(answer).toEqual({ model: 'claude-opus-5-5', agentId: 'r1' })
  expect(session.appended()).toMatchObject([
    {
      message: {
        type: 'user',
        content: [{ type: 'text', text: expect.stringMatching(/agent r1 .*batch-15\/-\/collect\/1/) }],
      },
    },
  ])
})

// Another session ends 012/07/implement/1 with a reason while the engine starts a1, so the claim of attempt 1 is gone
// when the record comes. Catches a record that marks the ended run started, which makes a1 a second writer of the
// worktree, and a hook that then says nothing, so the controller loses track of an agent that works.
test('a start of a1 whose claim another session ended while the engine started it keeps the end and tells the controller', async ($, on) => {
  const world = await laneWith('applied')
  on('agent.spawn', async () => {
    world.put(STATE, (await world.files.read(STATE)).replace('state: starting', 'state: ended'))
    return { model: 'claude-opus-5-5', agentId: 'a1' }
  })
  const session = mock.session(on)
  beneath(on, world)

  const answer = await $.agent.spawn(IMPLEMENT)

  expect(answer).toEqual({ model: 'claude-opus-5-5', agentId: 'a1' })
  const state = parse(await world.files.read(STATE)) as State
  expect(state.dispatches['012/07/implement/1']?.state).toBe('ended')
  expect(session.appended()).toMatchObject([
    {
      message: {
        type: 'user',
        content: [{ type: 'text', text: expect.stringMatching(/agent a1 .*attempt 1 .*012\/07\/implement\/1/) }],
      },
    },
  ])
})

const WALK_BRIEF = `${LANE}/scratch/brief-walk.md`
const WALK_DISPATCH = { tool: 'mcp__pipeline__dispatch', lane: 12, purpose: 'walk-draft', brief: WALK_BRIEF } as const
const WALK_DRAFT: AgentSpawnInput = {
  ...IMPLEMENT,
  tool_use_id: 'toolu_walk',
  prompt: `Dispatch 012/-/walk-draft/1. Read your brief at ${LANE}/scratch/wrappers/walk-draft-1.md and follow it.`,
  description: 'Draft the walk',
  subagentType: 'pipeline:reader',
}

/**
 * Lane 012 of `laneWith`, with the brief of a walk and a main loop that /model shows as the label Opus 5.5, which
 * passes the floor check of the dispatch since no family ranks it. `on` answers the wrapper template that a lane run
 * with a supplied brief takes, since the hook reads the kit in the folder of the plugin, which the world does not hold.
 */
async function walkWorld(on: On): Promise<World> {
  const world = await laneWith('applied')
  world.sessionModel = 'Opus 5.5'
  world.put(WALK_BRIEF, 'Draft the items of the walk behind the first one.\n')
  const wrapper = /\/kit\/brief-wrapper\.md$/
  on('fs.exists', { path: wrapper }, () => ({ value: true }))
  on('fs.read', { path: wrapper }, () => ({ value: 'Dispatch {{ref}}.\n' }))
  return world
}

// Catches a walk-draft that reaches the engine on the text of /model, which the engine does not take as a model.
test('a walk-draft dispatched under the label Opus 5.5 starts on the parent model claude-opus-5-5', async ($, on) => {
  const world = await walkWorld(on)
  let model: string | undefined
  on('agent.spawn', (_, e) => {
    model = e.model
    return { model: 'claude-opus-5-5', agentId: 'w1' }
  })
  beneath(on, world)
  await $.session.start(START)

  await $.tool.call(WALK_DISPATCH)
  await $.agent.spawn({ ...WALK_DRAFT, parentModel: 'claude-opus-5-5' })

  expect(model).toBe('claude-opus-5-5')
})

// The floor of PROFILE is opus. Catches a spawn that holds the parent's model to no floor, so a walk-draft whose
// dispatch could not rank the label of /model runs below the floor.
test('a walk-draft under the parent model claude-sonnet-4-6 is denied below the floor opus and starts no agent', async (
  $,
  on,
) => {
  const world = await walkWorld(on)
  let isStarted = false
  on('agent.spawn', () => {
    isStarted = true
    return { model: 'claude-sonnet-4-6', agentId: 'w1' }
  })
  beneath(on, world)
  await $.session.start(START)

  await $.tool.call(WALK_DISPATCH)
  const answer = await $.agent.spawn({ ...WALK_DRAFT, parentModel: 'claude-sonnet-4-6' })

  expect(answer.deny).toContain('claude-sonnet-4-6, which ranks below the floor opus')
  expect(isStarted).toBe(false)
})

// The owner chose the model of the main loop, so the floor holds back only a model that it ranks. Catches a spawn
// that refuses a model of no known family, as a check by floorFault alone does, and a mark for the owner's eye on a
// start on the exact model that the spawn staffed, which no family ranks.
test('a walk-draft under the parent model gpt-6.2-sol, which no family ranks, starts on that model with no mark', async ($, on) => {
  const world = await walkWorld(on)
  let model: string | undefined
  on('agent.spawn', (_, e) => {
    model = e.model
    return { model: 'gpt-6.2-sol', agentId: 'w1' }
  })
  beneath(on, world)
  await $.session.start(START)

  await $.tool.call(WALK_DISPATCH)
  await $.agent.spawn({ ...WALK_DRAFT, parentModel: 'gpt-6.2-sol' })

  expect(model).toBe('gpt-6.2-sol')
  const lines = parse(await world.files.read(`${LANE}/ledger/journal.yaml`)) as Array<{ event: string }>
  expect(lines.map(line => line.event)).not.toContain('spawn')
})

const TURN_OF_A1: TurnCompleteInput = {
  answer: 'Done.',
  durationMs: 1000,
  isAborted: false,
  turnId: 'turn-1',
  agentId: 'a1',
  reason: 'answer',
  usage: {
    input_tokens: 4,
    output_tokens: 563,
    cache_read_input_tokens: 37_679,
    cache_creation_input_tokens: 23_865,
    model: 'claude-opus-5-5',
  },
}

// With no world beneath, each call of the plugin on $ fails.
test('a start of an agent type of another plugin passes when the hook cannot read its session', async ($, on) => {
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: 'g1' }))
  on('session.id', () => ({ deny: 'The session is gone.' }))

  const answer = await $.agent.spawn({ ...IMPLEMENT, subagentType: 'general-purpose', prompt: 'Find the order list.' })

  expect(answer).toEqual({ model: 'claude-opus-5-5', agentId: 'g1' })
})

test('a role agent is denied lane_close and answered by status', async ($, on) => {
  const world = await laneWith('applied')
  beneath(on, world)
  await $.session.start(START)

  const close = await $.tool.call({ tool: 'mcp__pipeline__lane_close', agentId: 'a1', lane: 12, landed: 'd8da15b' })
  const status = await $.tool.call({ tool: 'mcp__pipeline__status', agentId: 'a1' })

  expect(close.deny).toContain('lane_close is for the main loop')
  expect(status.result).toContain('name: batch-15-api')
})

// The tests of setItem reach no schema. Catches a schema that leaves ids optional, under which the call under id
// changes no item and answers items: [], and a schema that refuses each call of register_set.
test('register_set of R-0001 under id is denied for the field ids, and under ids answers the row of R-0001', async ($, on) => {
  const world = await laneWith('applied')
  beneath(on, world)
  await $.session.start(START)
  await $.tool.call({
    tool: 'mcp__pipeline__register_add',
    kind: 'defect',
    title: 'Totals round twice',
    body: 'The cart and the invoice differ by a cent.',
    origin: 'controller',
  })

  const named = await $.tool.call({ tool: 'mcp__pipeline__register_set', id: 'R-0001', note: 'Checked again' })
  const listed = await $.tool.call({ tool: 'mcp__pipeline__register_set', ids: ['R-0001'], note: 'Checked again' })

  expect(named.deny).toContain('the field ids')
  expect(parse(String(listed.result))).toEqual({
    items: [{ id: 'R-0001', state: 'open', target: { prep: null, lane: null } }],
  })
})

/**
 * The engine answers an offer that no hook refuses with the tool offered, which a hook beneath the plugin stands for.
 */
function engineOffers(on: On): void {
  on('tool.offer', () => ({ isOffered: true }))
}

const OFFER = { provider: { plugin: 'pipeline', tier: 'user' }, for: 'list' } as const

// Catches an offer hook that ignores isForRoleAgents, which hands a role agent the texts of each controller tool, or
// keeps report_submit from it.
test('a pipeline:implementer is offered report_submit and not dispatch', async ($, on) => {
  engineOffers(on)
  const agent = { ...OFFER, agentId: 'a1', subagentType: 'pipeline:implementer' }
  expect(await $.tool.offer({ ...agent, tool: 'mcp__pipeline__report_submit' })).toEqual({ isOffered: true })
  expect(await $.tool.offer({ ...agent, tool: 'mcp__pipeline__dispatch' })).toEqual({ isOffered: false })
})

// Catches an offer hook that takes each subagent, or each agent type with the prefix of the plugin, for a role agent,
// so an agent that is none of the four roles carries the texts of the tools for role agents.
test('status is offered to a pipeline:reviewer and not to a pipeline:observer', async ($, on) => {
  engineOffers(on)
  const status = { ...OFFER, tool: 'mcp__pipeline__status' }
  expect(await $.tool.offer({ ...status, agentId: 'r1', subagentType: 'pipeline:reviewer' })).toEqual({ isOffered: true })
  expect(await $.tool.offer({ ...status, agentId: 'o1', subagentType: 'pipeline:observer' })).toEqual({ isOffered: false })
})

// Catches an offer hook that keeps a controller tool from the main loop, whose offer names no agent.
test('the main loop is offered dispatch', async ($, on) => {
  engineOffers(on)
  expect(await $.tool.offer({ ...OFFER, tool: 'mcp__pipeline__dispatch' })).toEqual({ isOffered: true })
})

// A fork keeps the list of its parent, and the engine asks about each of its calls. Catches an offer hook that answers
// a call as it answers a list, which refuses a status call of such a subagent that passes today and puts the engine's
// refusal in place of the guard of the tool.call handler.
test('a call of status by a subagent of another type is left to the guard of the tool.call handler', async ($, on) => {
  engineOffers(on)
  const call = { ...OFFER, for: 'call', tool: 'mcp__pipeline__status', agentId: 'e1', subagentType: 'fork' } as const
  expect(await $.tool.offer(call)).toEqual({ isOffered: true })
})

// The engine shows the model the first 4,096 UTF-16 code units of the description of a tool registered with
// isDeferred: false. Catches an edit that makes a description longer than that, so the model never reads a rule past
// the cut.
test('each tool description fits in the 4,096 UTF-16 code units that the engine shows of an inline tool', () => {
  expect(TOOLS.filter(tool => tool.description.length > 4096).map(tool => tool.name)).toEqual([])
})

// Catches a release that skips the end of a session, so that the next session of the owner needs take for each lane,
// and one at a /clear, after which the same process goes on as the controller.
test('the end of session-1 releases the lease of lane 012 that its status took, and a /clear keeps it', async ($, on) => {
  const world = await laneWith('applied')
  // The hook reads the kit in the folder of the plugin, which the world does not hold.
  const stages = /\/kit\/stages\.yaml$/
  on('fs.exists', { path: stages }, () => ({ value: true }))
  on('fs.read', { path: stages }, () => ({ value: 'stages:\n  - {id: tasks, skill: s}\n' }))
  beneath(on, world)
  await $.session.start(START)
  expect((await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })).result).toContain('name: batch-15-api')
  await $.session.end({ reason: 'clear', sessionId: 'session-1', resume: { id: 'session-1' } })
  expect((parse(await world.files.read(STATE)) as State).lease?.session).toBe('session-1')
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 'session-1', resume: { id: 'session-1' } })
  expect((parse(await world.files.read(STATE)) as State).lease).toBeUndefined()
})

// A resume ends session-1 and hands the process to session-2, which works in the code worktree /work/shop-api, a folder
// in no product. Catches a release that drops the selection of project_use with the leases, so that the session that
// goes on has no product.
test('the end of session-1 by a resume releases the lease of lane 012, and session-2 in /work/shop-api still finds /product', async ($, on) => {
  const world = await laneWith('applied')
  const stages = /\/kit\/stages\.yaml$/
  on('fs.exists', { path: stages }, () => ({ value: true }))
  on('fs.read', { path: stages }, () => ({ value: 'stages:\n  - {id: tasks, skill: s}\n' }))
  beneath(on, world)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__project_use', product: '/product' })
  expect((await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })).result).toContain('name: batch-15-api')
  await $.session.end({ reason: 'resume', sessionId: 'session-1', resume: { id: 'session-1' } })
  expect((parse(await world.files.read(STATE)) as State).lease).toBeUndefined()
  world.sessionId = 'session-2'
  world.cwd = '/work/shop-api'
  expect((await $.tool.call({ tool: 'mcp__pipeline__status' })).result).toContain('name: batch-15-api')
})

// The test kit loads the module once, so the hook on state.get stands in for the state that an earlier load of the
// process wrote, which holds the token process-0 under which session-1 holds lane 012. Catches a token that each load
// makes, after which a reload of the plugin meets the lanes of its own process as held by another.
test('a load whose state holds the token process-0 answers the lease of lane 012 under process-0 as yours', async ($, on) => {
  const world = await laneWith('applied')
  const state = parse(await world.files.read(STATE)) as State
  world.put(STATE, print({ ...state, lease: { session: 'session-1', token: 'process-0', at: '2026-11-17T08:55Z' } }))
  const stages = /\/kit\/stages\.yaml$/
  on('fs.exists', { path: stages }, () => ({ value: true }))
  on('fs.read', { path: stages }, () => ({ value: 'stages:\n  - {id: tasks, skill: s}\n' }))
  on('state.get', { plugin: 'pipeline', key: 'process' }, () => ({ value: { value: 'process-0', version: 1 } }))
  beneath(on, world)
  await $.session.start(START)
  const status = await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  expect(parse(String(status.result))).toMatchObject({ lease: { session: 'session-1', yours: true } })
})

// The engine runs the hooks of two calls of one message at once. A write of the key of the process with no lease note
// waits for the write of the note, as the write of a project_use that read the key before the claim of the spawn.
// Catches a spawn whose claim writes the key outside the queue, beside a project_use that writes it inside, so that
// the later write drops the selection or the note of the lease that the spawn took.
test('a spawn and a project_use of one message at once keep the selection and the lease note of lane 012', async ($, on) => {
  const world = await laneWith('applied')
  const stages = /\/kit\/stages\.yaml$/
  on('fs.exists', { path: stages }, () => ({ value: true }))
  on('fs.read', { path: stages }, () => ({ value: 'stages:\n  - {id: tasks, skill: s}\n' }))
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: 'a1' }))
  let note = () => {}
  const isNoted = new Promise<void>(resolve => {
    note = resolve
  })
  on('store.set', { key: /^process\// }, async (_, e) => {
    const lanes = (e.value as { leases?: { lanes: number[] } } | undefined)?.leases?.lanes ?? []
    if (lanes.length > 0) note()
    else await isNoted
    await world.store.set(e.key, e.value)
    return { value: undefined }
  })
  beneath(on, world)
  await $.session.start(START)

  await Promise.all([$.agent.spawn(IMPLEMENT), $.tool.call({ tool: 'mcp__pipeline__project_use', product: '/product' })])

  world.cwd = '/work/shop-api'
  expect((await $.tool.call({ tool: 'mcp__pipeline__status' })).result).toContain('name: batch-15-api')
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 'session-1', resume: { id: 'session-1' } })
  expect((parse(await world.files.read(STATE)) as State).lease).toBeUndefined()
})

const CHECK = { tool: 'mcp__pipeline__check_record', lane: 12, kind: 'gate', result: 'fail' } as const

test('two calls of a session at once run in turn, so the second keeps the check of the first', async ($, on) => {
  const world = await laneWith('applied')
  beneath(on, world)
  await $.session.start(START)

  await Promise.all([
    $.tool.call({ ...CHECK, name: 'full', command: 'make gate' }),
    $.tool.call({ ...CHECK, name: 'unit' }),
  ])

  const state = parse(await world.files.read(STATE)) as State
  expect(state.checks.map(check => check.name)).toEqual(['full', 'unit'])
})

// A plugin above the pipeline answers a check named abandoned and each turn once the pipeline's hook has asked for the
// working directory, which it does right before its work enters the queue. That is how the engine gives up on a hook: a
// hook above settles first, and the signal of each hook beneath aborts.
const GIVE_UP: Plugin = {
  name: 'give-up',
  tier: 'prepend',
  register(on) {
    let isAsked: (() => void) | undefined
    on('session.cwd', async (_, e, next) => {
      const cwd = await next(e)
      isAsked?.()
      return cwd
    })
    on('tool.call', { tool: 'mcp__pipeline__check_record' }, async ($, e, next) => {
      if (e['name'] !== 'abandoned') return next(e)
      const asked = new Promise<void>(resolve => {
        isAsked = resolve
      })
      next(e).catch(() => undefined)
      await asked
      // One more round trip, so that the answer of the working directory reaches the pipeline before the deny.
      await $.clock.now()
      return { deny: 'The engine gave up on the call.' }
    })
    on('turn.complete', async ($, e, next) => {
      const asked = new Promise<void>(resolve => {
        isAsked = resolve
      })
      next(e).catch(() => undefined)
      await asked
      await $.clock.now()
      return { text: e.answer }
    })
  },
}

/**
 * Holds each read of the state that comes while `isHeld` answers true, up to the release by the test, so the first call
 * that reads it then holds the queue.
 */
function holdState(
  on: On,
  world: World,
  isHeld: () => boolean = () => true,
): { isReached: Promise<void>; release: () => void } {
  let reachState: () => void = () => undefined
  const isReached = new Promise<void>(resolve => {
    reachState = resolve
  })
  let release: () => void = () => undefined
  const isReleased = new Promise<void>(resolve => {
    release = resolve
  })
  on('fs.read', { path: STATE }, async (_, e) => {
    if (isHeld()) {
      reachState()
      await isReleased
    }
    return { value: await world.files.read(e.path) }
  })
  return { isReached, release }
}

// A plugin above the pipeline that answers each start itself once the start has passed to the pipeline's hook, as the
// engine gives up on a hook that ran out of its budget: the signal of each hook beneath aborts.
const GIVE_UP_START: Plugin = {
  name: 'give-up-start',
  tier: 'prepend',
  register(on) {
    on('agent.spawn', async ($, e, next) => {
      next(e).catch(() => undefined)
      await $.clock.now()
      return { deny: 'The engine gave up on the start.' }
    })
  },
}

// The start of implement/1 waits in the queue behind a check_record that holds it, and the engine gives up on its hook
// there. Catches a hook that claims the dispatch once the queue reaches it and passes the start on, so that an agent
// starts after the model got its deny.
test('a spawn whose hook is aborted while it waits in the queue leaves its dispatch prepared and starts no agent', {
  plugins: [GIVE_UP_START],
}, async ($, on) => {
  const world = await laneWith('applied')
  let starts = 0
  on('agent.spawn', () => {
    starts += 1
    return { model: 'claude-opus-5-5', agentId: 'a1' }
  })
  const { isReached, release } = holdState(on, world)
  beneath(on, world)
  await $.session.start(START)

  const first = $.tool.call({ ...CHECK, name: 'full', command: 'make gate' })
  await isReached
  await $.agent.spawn(IMPLEMENT)
  release()
  await first
  // Queued behind the abandoned start, so its answer comes after the start had its turn.
  await $.tool.call({ ...CHECK, name: 'unit' })

  const state = parse(await world.files.read(STATE)) as State
  expect(state.dispatches['012/07/implement/1']?.state).toBe('prepared')
  expect(starts).toBe(0)
})

// The decision of the start of implement/1 has passed its check of the signal and reads the state when the engine gives
// up on the hook, so the decision claims the dispatch after the abort. Catches a hook that passes the start on behind
// that claim, which starts an agent after the model got its deny, and one that leaves the claim starting.
test('a spawn whose hook the engine gives up on while its decision reads the state leaves implement/1 prepared and starts no agent', {
  plugins: [GIVE_UP_START],
}, async ($, on) => {
  const world = await laneWith('applied')
  let starts = 0
  on('agent.spawn', () => {
    starts += 1
    return { model: 'claude-opus-5-5', agentId: 'a1' }
  })
  const { isReached, release } = holdState(on, world)
  beneath(on, world)
  await $.session.start(START)

  const spawned = $.agent.spawn(IMPLEMENT)
  await isReached
  await spawned
  release()
  // The hook takes the queue a second time to release its claim once its decision is done. The first call can enter
  // the queue ahead of that release, and the second comes after it.
  await $.tool.call({ ...CHECK, name: 'full', command: 'make gate' })
  await $.tool.call({ ...CHECK, name: 'unit' })

  const state = parse(await world.files.read(STATE)) as State
  expect(state.dispatches['012/07/implement/1']?.state).toBe('prepared')
  expect(starts).toBe(0)
})

test('a call that the engine gave up on while it waited in the queue changes nothing', { plugins: [GIVE_UP] }, async (
  $,
  on,
) => {
  const world = await laneWith('applied')
  const { isReached, release } = holdState(on, world)
  beneath(on, world)
  await $.session.start(START)

  const first = $.tool.call({ ...CHECK, name: 'full', command: 'make gate' })
  await isReached
  await $.tool.call({ ...CHECK, name: 'abandoned' })
  release()
  await first
  // Queued behind the abandoned call, so its answer comes after the abandoned call had its turn.
  await $.tool.call({ ...CHECK, name: 'unit' })

  const state = parse(await world.files.read(STATE)) as State
  expect(state.checks.map(check => check.name)).toEqual(['full', 'unit'])
})

// The checkout of the records is in a merge when a1 ends its turn. Catches a hook that swallows the fault of a turn
// record, which leaves the owner with usage figures that miss the turn and no word of it.
test('a turn of a1 whose record a merge in the checkout of the records refuses tells the controller that lane 012 misses it', async ($, on) => {
  const world = await laneWith('applied')
  await world.store.set('run/a1', { product: '/product', ref: '012/07/implement/1' })
  world.put('/product/.git/MERGE_HEAD', '7652c3e\n')
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const session = mock.session(on)
  beneath(on, world)

  await $.turn.complete(TURN_OF_A1)

  expect(session.appended()).toMatchObject([
    {
      message: {
        type: 'user',
        content: [{ type: 'text', text: expect.stringMatching(/agent a1 in lane 012: .* in a merge.* miss this turn/) }],
      },
    },
  ])
})

// The checkout of the records has a detached HEAD, as in a rebase, when a1 ends its turn, so the product of its run
// does not read. Catches a hook that resolves the product outside the record of the turn and so drops the turn with no
// note, while the same turn during a merge gets one.
test('a turn of a1 while the checkout of the records has a detached HEAD tells the controller that the turn is uncounted', async ($, on) => {
  const world = await laneWith('applied')
  await world.store.set('run/a1', { product: '/product', ref: '012/07/implement/1' })
  world.script(['git', '-C', '/product', 'worktree', 'list', '--porcelain'], {
    exitCode: 0,
    stdout: 'worktree /product\nHEAD 7652c3e\ndetached\n\n',
    stderr: '',
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const session = mock.session(on)
  beneath(on, world)

  await $.turn.complete(TURN_OF_A1)

  expect(session.appended()).toMatchObject([
    {
      message: {
        type: 'user',
        content: [{ type: 'text', text: expect.stringMatching(/does not read: .*product branch main.* miss this turn/) }],
      },
    },
  ])
})

// A turn that happened is counted whatever became of its hook, since the use of the lane reads the counts.
test('a turn whose hook the engine gave up on while its record waited is counted', { plugins: [GIVE_UP] }, async (
  $,
  on,
) => {
  const world = await laneWith('applied')
  await world.store.set('session/session-1', { product: '/product', lane: 12, at: '2026-11-17T09:00Z' })
  await world.store.set('run/a1', { product: '/product', ref: '012/07/implement/1' })
  const { isReached, release } = holdState(on, world)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  beneath(on, world)
  await $.session.start(START)

  const first = $.tool.call({ ...CHECK, name: 'full', command: 'make gate' })
  await isReached
  await $.turn.complete(TURN_OF_A1)
  release()
  await first
  // Queued behind the record of the turn, so its answer comes after the record had its turn.
  await $.tool.call({ ...CHECK, name: 'unit' })

  const state = parse(await world.files.read(STATE)) as State
  expect(state.usage).toEqual({ implementer: { runs: 1, in: 4, cache_write: 23_865, cache_read: 37_679, out: 563 } })
})

const STEP_OF_A1: TurnStepInput = {
  turnId: 'turn-1',
  index: 0,
  model: 'claude-opus-5-5',
  effort: 'medium',
  messageCount: 3,
  agentId: 'a1',
}

/** The engine beneath the pipeline, which notes the effort of each request that reaches it and answers no text. */
function stepsBeneath(on: On): Array<TurnStepInput['effort']> {
  const efforts: Array<TurnStepInput['effort']> = []
  on('turn.step', async function* (_, e) {
    efforts.push(e.effort)
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  return efforts
}

/** Sends a step of a1 at medium down the hooks. The engine beneath yields no chunk, so one read ends the stream. */
async function stepOfA1($: Engine): Promise<void> {
  await $.turn.step(STEP_OF_A1).next()
}

// Catches a step hook that rewrites the request of a run with no effort to no effort, which strips the effort of the
// session.
test('a step of a1 at medium goes down at medium where implement/1 records no effort', async ($, on) => {
  const world = await laneWith('applied')
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: 'a1' }))
  const efforts = stepsBeneath(on)
  beneath(on, world)

  await $.agent.spawn(IMPLEMENT)
  await stepOfA1($)

  expect(efforts).toEqual(['medium'])
})

// The record of the start of a1 waits behind its held read of the state, as it waits behind the other starts of one
// message, while a1 makes its first request. Catches a spawn decision that carries no effort, a step hook that passes
// each request of a role agent as it came and a step hook that reads the store key alone, which the record writes.
// Each sends the first requests of a1 at the effort of the session.
test('a step of a1 while the record of its start waits in the queue goes down at high', async ($, on) => {
  const world = await laneWith('applied', 'high')
  let isStarted = false
  on('agent.spawn', () => {
    isStarted = true
    return { model: 'claude-opus-5-5', agentId: 'a1' }
  })
  const { isReached, release } = holdState(on, world, () => isStarted)
  const efforts = stepsBeneath(on)
  beneath(on, world)

  const spawned = $.agent.spawn(IMPLEMENT)
  await isReached
  await stepOfA1($)
  release()
  await spawned

  expect(efforts).toEqual(['high'])
})

// a1 started for implement/1 at high, and fix/1 resumes it at low. Catches a resume that leaves the effort of the start
// before it in the map of the step hook, so a1 goes at high for its whole fix run.
test('a step of a1 resumed for fix/1, which records the effort low, goes down at low after its start at high', async (
  $,
  on,
) => {
  const world = await laneWith('applied', 'high')
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: 'a1' }))
  const efforts = stepsBeneath(on)
  beneath(on, world)
  await $.agent.spawn(IMPLEMENT)
  const state = parse(await world.files.read(STATE)) as State
  const brief = `${LANE}/tasks/07/fix-1.md`
  const fix = { state: 'prepared', role: 'implementer', model: 'claude-opus-5-5', agent: 'a1', effort: 'low', brief }
  const dispatches = { ...state.dispatches, '012/07/fix/1': { ...fix, plan_digest: PLAN_SHA } }
  world.put(STATE, print({ ...state, dispatches }))

  const prompt = `Dispatch 012/07/fix/1. Read your brief at ${brief} and follow it.`
  await $.agent.spawn({ ...IMPLEMENT, prompt, resume: { agentId: 'a1' } })
  await stepOfA1($)

  expect(efforts).toEqual(['low'])
})

/** The notice with which the engine wakes a subagent that parked on a background command of its own. */
const NOTICE = [
  '<task-notification>',
  '<task-id>b7f3k2q9</task-id>',
  '<status>completed</status>',
  '<summary>Background command "Run the plugin tests" completed (exit code 0)</summary>',
  '</task-notification>',
].join('\n')

/** Lane 012 of `laneWith`, with a1 started for 012/07/implement/1, and the count of the starts beneath the plugin. */
async function startedA1($: Engine, on: On): Promise<{ world: World; spawns: () => number }> {
  const world = await laneWith('applied')
  let spawns = 0
  on('agent.spawn', () => {
    spawns += 1
    return { model: 'claude-opus-5-5', agentId: 'a1' }
  })
  beneath(on, world)
  await $.agent.spawn(IMPLEMENT)
  return { world, spawns: () => spawns }
}

// Catches a hook that denies the wake, which leaves a1 parked with no report to come, and a hook that claims
// implement/1 as starting for the wake, which no record of a start then releases.
test('the wake of a1 by the notice of its background command reaches the engine and leaves 012/07/implement/1 started', async (
  $,
  on,
) => {
  const { world, spawns } = await startedA1($, on)

  const woken = await $.agent.spawn({ ...IMPLEMENT, prompt: NOTICE, resume: { agentId: 'a1' } })

  expect(woken).toEqual({ model: 'claude-opus-5-5', agentId: 'a1' })
  expect(spawns()).toBe(2)
  const state = parse(await world.files.read(STATE)) as State
  expect(state.dispatches['012/07/implement/1']).toMatchObject({ state: 'started', agent: 'a1' })
})

// The report of a1 ended implement/1 and left the store key of a1 in place. Catches a hook that passes each resume with
// no dispatch line, which runs an agent whose run the records hold as ended.
test('the wake of a1 behind the report of implement/1 is denied and starts no run', async ($, on) => {
  const { world, spawns } = await startedA1($, on)
  const state = parse(await world.files.read(STATE)) as State
  const reported = { ...state.dispatches['012/07/implement/1'], state: 'ended' }
  world.put(STATE, print({ ...state, dispatches: { ...state.dispatches, '012/07/implement/1': reported } }))

  const woken = await $.agent.spawn({ ...IMPLEMENT, prompt: NOTICE, resume: { agentId: 'a1' } })

  expect(woken.deny).toContain('names no dispatch')
  expect(spawns()).toBe(1)
})

// The engine parks a1 on its background command at the end of its turn. Catches a record of the turn that ends the run
// of a parked agent, after which the hook denies the wake and a1 stays parked with no report to come.
test('the wake of a1 behind the turn that parked it reaches the engine', async ($, on) => {
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const { world, spawns } = await startedA1($, on)
  world.agents.push({ id: 'a1', status: 'running' })

  await $.turn.complete(TURN_OF_A1)
  const woken = await $.agent.spawn({ ...IMPLEMENT, prompt: NOTICE, resume: { agentId: 'a1' } })

  expect(woken).toEqual({ model: 'claude-opus-5-5', agentId: 'a1' })
  expect(spawns()).toBe(2)
})

// Catches a hook that takes each turn of an agent for a park, under which a run that ended with no report reads started
// for good and holds the writer slot of its worktree up to a dispatch with reason.
test('a turn of a1 that the engine lists as completed ends 012/07/implement/1', async ($, on) => {
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const { world } = await startedA1($, on)
  world.agents.push({ id: 'a1', status: 'completed' })

  await $.turn.complete(TURN_OF_A1)

  const state = parse(await world.files.read(STATE)) as State
  expect(state.dispatches['012/07/implement/1']).toMatchObject({ state: 'ended' })
})

// Catches a record that skips a parked turn whole, which leaves the tokens of such turns out of the use of the lane.
test('the turn that parks a1 counts under usage.implementer of lane 012', async ($, on) => {
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const { world } = await startedA1($, on)
  world.agents.push({ id: 'a1', status: 'running' })

  await $.turn.complete(TURN_OF_A1)

  const state = parse(await world.files.read(STATE)) as State
  expect(state.usage.implementer).toEqual({ runs: 1, in: 4, cache_write: 23_865, cache_read: 37_679, out: 563 })
})
