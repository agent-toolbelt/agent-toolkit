import type { On, TurnCompleteInput } from 'claude-code'
import { type Engine, expect, mock, test } from 'claude-code/testing'
import { parse, print } from '../hooks/core/yaml'
import { beneath } from './support/engine'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { writeLane } from './support/records'

const LANE_12 = '/product/pipeline/lanes/012-batch-15-api'
const LANE_13 = '/product/pipeline/lanes/013-batch-15-web'
const LANE_5 = '/other/pipeline/lanes/005-shop-web'
const AT_A = 'stage: a\ntasks: {}\ndispatches: {}\n'
const START = { cwd: '/product', surface: 'terminal', isInteractive: false } as const
const TURN: TurnCompleteInput = { answer: 'Done.', durationMs: 1000, isAborted: false, turnId: 'turn-1', reason: 'answer' }

// $.ui.mount holds a tree to the element table of its surface.
const SURFACES = ['terminal', 'desktop'] as const
type Surface = (typeof SURFACES)[number]

const ROW_PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 12,
  bodyColumns: 115,
  scroll: { offset: 0, bodyRows: 12 },
  view: {},
}
const PANE_PROPS = {
  title: 'pipeline-lane',
  isFocused: false,
  bodyColumns: 60,
  placement: 'dock',
  scroll: { offset: 0, bodyRows: 30 },
  view: {},
} as const

/**
 * Project shop in /product with the lanes 012 and 013 at the stage a and no task, beneath the plugin. `on` answers
 * kit/stages.yaml with the stages a and b, since the hook reads the kit in the folder of the plugin, which the world
 * does not hold.
 */
function shopWorld(on: On): World {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  world.cwd = '/product'
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put(
    `${LANE_12}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE_12}/ledger/state.yaml`, AT_A)
  world.put(
    `${LANE_13}/lane.yaml`,
    'lane: 13\nname: batch-15-web\nkind: plan\nprep: null\ncode: web\nbase: 7652c3e\nworktree: /work/shop-web\n',
  )
  world.put(`${LANE_13}/ledger/state.yaml`, AT_A)
  const stages = /\/kit\/stages\.yaml$/
  on('fs.exists', { path: stages }, () => ({ value: true }))
  on('fs.read', { path: stages }, () => ({ value: 'stages:\n  - {id: a, skill: s}\n  - {id: b, skill: s}\n' }))
  beneath(on, world)
  return world
}

function mountRow($: Engine, surface: Surface, hasSurvey = false) {
  return $.ui.mount({ plugin: 'pipeline', surface, component: 'AbovePrompt', props: { ...ROW_PROPS, hasSurvey } })
}

function mountPane($: Engine, surface: Surface) {
  return $.ui.mount({ plugin: 'pipeline', surface, component: 'Pane', requestId: 'pipeline-lane', props: PANE_PROPS })
}

async function paneTexts($: Engine, surface: Surface): Promise<string[]> {
  const pane = await mountPane($, surface)
  const texts = (await pane.findAll({ type: 'Text' })).map(text => text.text)
  await pane.unmount()
  return texts
}

/** Writes the lease of process-2 into the state of the lane in `folder`, as its take with status does. */
function takenByProcess2(world: World, folder: string): Promise<void> {
  return writeLane(
    world,
    folder,
    state => ({ ...state, lease: { session: 'session-2', token: 'process-2', at: '2026-11-17T09:00Z' } }),
    { event: 'lease', from: 'session-1', eye: true },
  )
}

// Catches a routine that leaves the row unwritten, a tree that one of the two surfaces refuses, and a hook that draws
// over a survey.
test('after a status of lane 12 the row shows pipeline · shop over the line of lane 012, and no line under a survey', async (
  $,
  on,
) => {
  shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    expect((await row.find({ type: 'Text', text: 'pipeline' }))?.text).toBe('pipeline · shop')
    expect((await row.find({ type: 'Button', key: 'lane-12' }))?.text).toMatch(/^lane 012 batch-15-api /)
    await row.unmount()
    const survey = await mountRow($, surface, true)
    expect(await survey.find({ type: 'Button' })).toBeUndefined()
    await survey.unmount()
  }
})

// The record of the turn fails on the same file and tells the controller, which mock.session answers. Catches a routine
// that leaves the row of the write before on screen, and a fault of the build that fails a tool call whose change
// landed.
test('once the state of lane 012 is gone, a turn of the main loop leaves the fault line in the row, and project_use still answers', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  mock.session(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await world.host.run(['rm', `${LANE_12}/ledger/state.yaml`])
  await $.turn.complete(TURN)
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    expect((await row.find({ type: 'Text' }))?.text).toMatch(/^pipeline: no status \(/)
    expect(await row.find({ type: 'Button' })).toBeUndefined()
    await row.unmount()
  }
  const used = await $.tool.call({ tool: 'mcp__pipeline__project_use', product: '/product' })
  expect(used.result).toContain('project: shop')
})

// Catches a press handler built on statusText, which binds the session to lane 012 and takes the note up, a field with
// no entry that draws no line, and a body that does not name its lane.
test('a press on the line of lane 012 opens its pane and leaves session-1 bound to lane 013 and the note of 012 unseen', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  world.put(`${LANE_12}/ledger/inbox/2026-11-17T0900Z-011.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 11}, text: Rebase}\n')
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    await row.press({ key: 'lane-12' })
    await row.unmount()
    expect(world.panes).toEqual([{ id: 'pipeline-lane', title: 'lane 012 batch-15-api' }])
    const pane = await mountPane($, surface)
    const texts = (await pane.findAll({ type: 'Text' })).map(text => text.text)
    expect(texts[0]).toBe('lane 012 batch-15-api')
    expect(texts).toEqual(expect.arrayContaining(['inbox: 1 unseen', 'tasks: none']))
    await pane.unmount()
  }
  expect(await world.store.get('session/session-1')).toMatchObject({ lane: 13 })
  const status = await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  expect(parse(String(status.result))).toMatchObject({ inbox: [{ from: { lane: 11 }, text: 'Rebase' }] })
})

// Catches a detail that is read at the press alone, and a routine that takes the lane of the open pane over the pressed
// one.
test('the open pane of lane 012 shows stage b once lane_stage moved the lane, and a press on the line of lane 013 puts lane 013 into the one pane', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  await $.tool.call({ tool: 'mcp__pipeline__lane_stage', lane: 12, to: 'b' })
  for (const surface of SURFACES) expect(await paneTexts($, surface)).toContain('stage b')
  await row.press({ key: 'lane-13' })
  await row.unmount()
  expect(world.panes).toEqual([{ id: 'pipeline-lane', title: 'lane 013 batch-15-web' }])
  for (const surface of SURFACES) expect((await paneTexts($, surface))[0]).toBe('lane 013 batch-15-web')
})

// The row of the test is drawn before each take and holds the line of the taken lane at its press. Catches a pane that
// keeps the lines of a lane that the process no longer holds, a close that a press skips, and a press that closes the
// pane of another held lane.
test('a press on the line of lane 012, which process-2 took, leaves the pane of lane 013 open, and a press on the line of lane 013 once process-2 took it closes the pane', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-13' })
  await takenByProcess2(world, LANE_12)
  await row.press({ key: 'lane-12' })
  expect(world.panes).toEqual([{ id: 'pipeline-lane', title: 'lane 013 batch-15-web' }])
  await takenByProcess2(world, LANE_13)
  await row.press({ key: 'lane-13' })
  await row.unmount()
  expect(world.panes).toEqual([])
})

// The record of the turn fails on the same file and tells the controller, which mock.session answers. Catches a routine
// that writes the fault to the row alone, so that the pane keeps lines that read as the state of the lane.
test('once the state of lane 012 is gone, a turn of the main loop leaves the title of lane 012 over the fault line in its open pane', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  mock.session(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  await row.unmount()
  await world.host.run(['rm', `${LANE_12}/ledger/state.yaml`])
  await $.turn.complete(TURN)
  for (const surface of SURFACES) {
    const texts = await paneTexts($, surface)
    expect(texts).toEqual(['lane 012 batch-15-api', expect.stringMatching(/^pipeline: no status \(/)])
  }
})

// $.session.cwd answers the folder of the agent inside its event, and /work is in no product. Catches a routine that
// skips the turn of a role agent, and a build that takes its product from the run of a1 or from the folder of a1.
test('after a turn of a1, whose run is of /product, the line of lane 005 of /other counts the note that came meanwhile', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  productAt(world, '/other')
  world.put('/other/pipeline/project.yaml', print(PROFILE))
  world.put(
    `${LANE_5}/lane.yaml`,
    'lane: 5\nname: shop-web\nkind: plan\nprep: null\ncode: web\nbase: 7652c3e\nworktree: /work/shop-web\n',
  )
  world.put(`${LANE_5}/ledger/state.yaml`, AT_A)
  world.cwd = '/other'
  await world.store.set('run/a1', { product: '/product', ref: '012/07/implement/1' })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.session.start({ ...START, cwd: '/other' })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 5 })
  world.put(`${LANE_5}/ledger/inbox/2026-11-17T0900Z-012.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 12}, text: Rebase}\n')
  world.cwd = '/work'
  await $.turn.complete({ ...TURN, agentId: 'a1' })
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    expect((await row.find({ type: 'Button', key: 'lane-5' }))?.text).toContain('inbox 1 new')
    await row.unmount()
  }
})

// Catches a module that writes no row at session.start, so that the row from before stays until the first turn ends.
test('a session.start after process-2 took lane 012 clears the line of lane 012 from the row', async ($, on) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    expect((await row.find({ type: 'Button', key: 'lane-12' }))?.text).toMatch(/^lane 012 batch-15-api /)
    await row.unmount()
  }
  await writeLane(
    world,
    LANE_12,
    state => ({ ...state, lease: { session: 'session-2', token: 'process-2', at: '2026-11-17T09:00Z' } }),
    { event: 'lease', from: 'session-1', eye: true },
  )
  await $.session.start(START)
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    expect(await row.find({ type: 'Button' })).toBeUndefined()
    await row.unmount()
  }
})
