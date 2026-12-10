import type { On, TurnCompleteInput } from 'claude-code'
import { type Engine, expect, mock, test } from 'claude-code/testing'
import { parse, print } from '../hooks/core/yaml'
import { beneath, ROW_PROPS } from './support/engine'
import { World } from './support/fakes'
import { PLAN_7_AND_8 } from './support/plans'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneStateText, writeLane } from './support/records'

const LANE_12 = '/product/pipeline/lanes/012-batch-15-api'
const LANE_13 = '/product/pipeline/lanes/013-batch-15-web'
const LANE_5 = '/other/pipeline/lanes/005-shop-web'
const AT_A = 'stage: a\ntasks: {}\ndispatches: {}\n'
const START = { cwd: '/product', surface: 'terminal', isInteractive: false } as const
const TURN: TurnCompleteInput = { answer: 'Done.', durationMs: 1000, isAborted: false, turnId: 'turn-1', reason: 'answer' }

// $.ui.mount holds a tree to the element table of its surface.
const SURFACES = ['terminal', 'desktop'] as const
type Surface = (typeof SURFACES)[number]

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
  world.put(`${LANE_12}/ledger/state.yaml`, laneStateText(AT_A))
  world.put(
    `${LANE_13}/lane.yaml`,
    'lane: 13\nname: batch-15-web\nkind: plan\nprep: null\ncode: web\nbase: 7652c3e\nworktree: /work/shop-web\n',
  )
  world.put(`${LANE_13}/ledger/state.yaml`, laneStateText(AT_A))
  const stages = /\/kit\/stages\.yaml$/
  on('fs.exists', { path: stages }, () => ({ value: true }))
  on('fs.read', { path: stages }, () => ({ value: 'stages:\n  - {id: a, skill: s}\n  - {id: b, skill: s}\n' }))
  beneath(on, world)
  return world
}

function mountRow($: Engine, surface: Surface, hasSurvey = false, bodyColumns = ROW_PROPS.bodyColumns) {
  const props = { ...ROW_PROPS, hasSurvey, bodyColumns }
  return $.ui.mount({ plugin: 'pipeline', surface, component: 'AbovePrompt', props })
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

/** The text of the Button of each lane in the row on `surface`, in the order of the row. */
async function lineTexts($: Engine, surface: Surface, bodyColumns?: number): Promise<string[]> {
  const row = await mountRow($, surface, false, bodyColumns)
  const texts = (await row.findAll({ type: 'Button' })).map(button => button.text)
  await row.unmount()
  return texts
}

/** Writes `state12` and `state13` as the states of lanes 012 and 013, then takes both lanes with a status of each. */
async function takeBoth($: Engine, world: World, state12: string, state13: string): Promise<void> {
  world.put(`${LANE_12}/ledger/state.yaml`, laneStateText(state12))
  world.put(`${LANE_13}/ledger/state.yaml`, laneStateText(state13))
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
}

/**
 * Takes the lanes 012 and 013 of shopWorld at the stage a, with lane 013 named batch-15-web-export: lane 012 with task
 * 1 complete, task 2 open and one new note, and lane 013 with no task and two new notes.
 */
async function rowLanes($: Engine, on: On): Promise<void> {
  const world = shopWorld(on)
  world.put(
    `${LANE_13}/lane.yaml`,
    'lane: 13\nname: batch-15-web-export\nkind: plan\nprep: null\ncode: web\nbase: 7652c3e\nworktree: /work/shop-web\n',
  )
  const tasks =
    'tasks:\n  1: {state: complete, class: design, round: 0, commits: []}\n' +
    '  2: {state: open, class: design, round: 0, commits: []}'
  world.put(`${LANE_12}/ledger/state.yaml`, laneStateText(AT_A.replace('tasks: {}', tasks)))
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  world.put(`${LANE_12}/ledger/inbox/2026-11-17T0900Z-011.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 11}, text: Rebase}\n')
  // A status takes up the notes of its own lane alone, so the refresh behind it counts the note of lane 012.
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  world.put(`${LANE_13}/ledger/inbox/2026-11-17T0900Z-011.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 11}, text: Rebase}\n')
  world.put(`${LANE_13}/ledger/inbox/2026-11-17T0900Z-012.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 12}, text: Merged}\n')
  // A status of the project takes up no note, so the refresh behind it counts the notes of lane 013.
  await $.tool.call({ tool: 'mcp__pipeline__status' })
}

// Catches a routine that leaves the row unwritten, a tree that one of the two surfaces refuses, and a hook that draws
// over a survey.
test('after a status of lane 12 the row shows the line of lane 012, and no line under a survey', async ($, on) => {
  shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    expect((await row.find({ type: 'Button', key: 'lane-12' }))?.text).toMatch(/^ {2}012 batch-15-api /)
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

// Catches a press handler built on statusText, which binds the session to lane 012 and takes the note up, a lane with
// no task that draws no line under Tasks, and a pane that draws no note that the lane has not seen.
test('a press on the line of lane 012 opens its pane and leaves session-1 bound to lane 013 and the note of 012 unseen', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  world.put(`${LANE_12}/ledger/inbox/2026-11-17T0900Z-011.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 11}, text: Rebase}\n')
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  await row.unmount()
  expect(world.panes).toEqual([{ id: 'pipeline-lane', title: 'Pipeline' }])
  for (const surface of SURFACES) {
    const pane = await mountPane($, surface)
    const texts = (await pane.findAll({ type: 'Text' })).map(text => text.text)
    expect(texts[0]).toBe('012 batch-15-api')
    expect(texts).toContain('None yet. The plan of the lane adds them.')
    expect(texts).toContain('lane 011  Rebase')
    await pane.unmount()
  }
  expect(await world.store.get('session/session-1')).toMatchObject({ lane: 13 })
  const status = await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  expect(parse(String(status.result))).toMatchObject({ inbox: [{ from: { lane: 11 }, text: 'Rebase' }] })
})

// Catches a press that opens the pane again, and a mark that stays after the close.
test('a second press on the line of lane 012 closes its pane and takes the mark from the line', async ($, on) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    await row.press({ key: 'lane-12' })
    expect(world.panes).toEqual([{ id: 'pipeline-lane', title: 'Pipeline' }])
    expect((await row.find({ type: 'Button', key: 'lane-12' }))?.text).toMatch(/^› 012/)
    await row.press({ key: 'lane-12' })
    expect(world.panes).toEqual([])
    expect((await row.find({ type: 'Button', key: 'lane-12' }))?.text).toMatch(/^ {2}012/)
    await row.unmount()
  }
})

// The world marks the pane of lane 012 as behind another pane, and an open of a listed pane keeps that mark, so only a
// close before the open puts the pane in front. Catches a press that closes a pane behind another pane and leaves it
// closed, and a mark on a lane that the surface does not show.
test('a press on the line of lane 012, whose pane stands behind another pane, puts the pane in front and the mark on the line', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  const opener = await mountRow($, 'terminal')
  await opener.press({ key: 'lane-12' })
  await opener.unmount()
  for (const surface of SURFACES) {
    world.panes.splice(0, 1, { id: 'pipeline-lane', title: 'Pipeline', isShown: false })
    const row = await mountRow($, surface)
    expect((await row.find({ type: 'Button', key: 'lane-12' }))?.text).toMatch(/^ {2}012/)
    await row.press({ key: 'lane-12' })
    await row.unmount()
    expect(world.panes).toEqual([{ id: 'pipeline-lane', title: 'Pipeline' }])
    const shown = await mountRow($, surface)
    expect((await shown.find({ type: 'Button', key: 'lane-12' }))?.text).toMatch(/^› 012/)
    await shown.unmount()
  }
})

// The kit holds the stages a and b. Catches a detail that is read at the press alone, a stage count from zero, a next
// stage past the end, a routine that takes the lane of the open pane over the pressed one, a mark on a lane that the
// pane does not show, and a mark on each lane while the pane is open.
test('the open pane of lane 012 shows stage b of 2 with no next stage once lane_stage moved the lane, and a press on the line of lane 013 puts lane 013 into the one pane and the mark on its line', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  for (const surface of SURFACES) expect(await paneTexts($, surface)).toEqual(expect.arrayContaining(['1 of 2', 'then b']))
  await $.tool.call({ tool: 'mcp__pipeline__lane_stage', lane: 12, to: 'b' })
  for (const surface of SURFACES) {
    const texts = await paneTexts($, surface)
    expect(texts).toEqual(expect.arrayContaining(['2 of 2', 'b']))
    expect(texts.filter(text => text.includes('then'))).toEqual([])
  }
  await row.press({ key: 'lane-13' })
  expect((await row.find({ type: 'Button', key: 'lane-13' }))?.text).toMatch(/^› 013/)
  expect((await row.find({ type: 'Button', key: 'lane-12' }))?.text).toMatch(/^ {2}012/)
  await row.unmount()
  expect(world.panes).toEqual([{ id: 'pipeline-lane', title: 'Pipeline' }])
  // Lane 013 stands at the stage a and lane 012 at the stage b, and the first tab is the tab of lane 012.
  for (const surface of SURFACES) expect(await paneTexts($, surface)).toContain('1 of 2')
})

// Task 7 of lane 013 has its title in the plan, and lane 012 has no task. Catches a head that does not name the lane of
// a session with one lane, a tab that shows the lane of another position, a tab row for one lane, and a tab press that
// opens the pane a second time.
test('the pane of lane 012 draws no tab while the process holds lane 012 alone, and the tabs 1 and 2 of lanes 012 and 013 once it holds both, and a press on the tab of lane 013 draws its task 7 with no second open', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  const task7 = 'tasks:\n  7: {state: open, class: design, round: 0, commits: []}'
  world.put(`${LANE_13}/ledger/state.yaml`, laneStateText(AT_A.replace('tasks: {}', task7)))
  world.put(`${LANE_13}/plan.md`, PLAN_7_AND_8)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  await row.unmount()
  for (const surface of SURFACES) {
    const pane = await mountPane($, surface)
    expect(await pane.find({ type: 'Button' })).toBeUndefined()
    expect((await pane.find({ type: 'Text' }))?.text).toBe('012 batch-15-api')
    await pane.unmount()
  }
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  for (const surface of SURFACES) {
    const pane = await mountPane($, surface)
    expect(await pane.findAll({ type: 'Button' })).toMatchObject([
      { key: 'tab-12', props: { hotkey: '1' } },
      { key: 'tab-13', props: { hotkey: '2' } },
    ])
    const opens = world.opened.length
    await pane.press({ key: 'tab-13' })
    const texts = (await pane.findAll({ type: 'Text' })).map(text => text.text)
    expect(texts).toContain('Stable sort key for the order list')
    expect(world.opened).toHaveLength(opens)
    await pane.unmount()
  }
})

// The row of the test is drawn before the take and holds the line of the taken lane at its press. Catches a press that
// closes the pane of another held lane.
test('a press on the line of lane 012, which process-2 took, leaves the pane of lane 013 open', async ($, on) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-13' })
  await takenByProcess2(world, LANE_12)
  await row.press({ key: 'lane-12' })
  await row.unmount()
  expect(world.panes).toEqual([{ id: 'pipeline-lane', title: 'Pipeline' }])
})

/** Runs `/lanes` as the person types it at the prompt. */
function lanesCommand($: Engine) {
  return $.command.run({
    args: '',
    command: 'lanes',
    origin: { kind: 'composer' },
    presentation: { columns: 120, isFullscreen: true },
  })
}

// Lane 012 stands at the stage a and lane 013 at the stage b of the two stages of the kit. Catches a command that opens
// the lowest lane each time, one that shows a lane that the process lost, and an open without the keys.
test('/lanes opens the pane with the keys on lane 012, then on lane 013, which the closed pane showed last, and on lane 012 once process-2 took lane 013', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  const focused = { id: 'pipeline-lane', title: 'Pipeline', focus: true }
  await takeBoth($, world, AT_A, AT_A.replace('stage: a', 'stage: b'))
  await lanesCommand($)
  expect(world.opened.at(-1)).toEqual(focused)
  for (const surface of SURFACES) expect(await paneTexts($, surface)).toContain('1 of 2')
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-13' })
  await row.press({ key: 'lane-13' })
  await row.unmount()
  expect(world.panes).toEqual([])
  await lanesCommand($)
  expect(world.opened.at(-1)).toEqual(focused)
  for (const surface of SURFACES) expect(await paneTexts($, surface)).toContain('2 of 2')
  await takenByProcess2(world, LANE_13)
  await lanesCommand($)
  expect(world.panes).toEqual([{ id: 'pipeline-lane', title: 'Pipeline' }])
  for (const surface of SURFACES) expect(await paneTexts($, surface)).toContain('1 of 2')
})

// Catches a pane with no lane in it, and a line that goes back as the answer and so into the requests of a turn in
// flight.
test('/lanes in a session that holds no lane opens no pane, logs that the session holds no lane and answers no text', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await $.session.start(START)
  const answered = await lanesCommand($)
  expect(world.panes).toEqual([])
  expect(world.logged).toEqual(['This session holds no lane.'])
  expect(answered.text).toBeUndefined()
})

// The row reads no ruling, and the detail reads the rulings for the owner's eye, so the row builds and the detail
// fails. Catches a command that names no fault, one that reads the row of before the second build, and a line that goes
// back as the answer.
test('/lanes once the rulings of lane 012 hold a mapping logs the fault line, opens no pane and answers no text', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await takeBoth($, world, AT_A, AT_A)
  world.put(`${LANE_12}/ledger/rulings.yaml`, 'id: K-001\n')
  const answered = await lanesCommand($)
  expect(world.logged).toEqual([expect.stringMatching(/^pipeline: no status \(/)])
  expect(world.panes).toEqual([])
  expect(answered.text).toBeUndefined()
})

// The record of the turn fails on the same file and tells the controller, which mock.session answers. Catches a routine
// that writes the fault to the row alone, so that the pane keeps sections that read as the state of the lane, and a
// fault that the pane draws under the head of a lane whose records the build cannot read.
test('once the state of lane 012 is gone, a turn of the main loop leaves the fault line alone in its open pane', async (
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
    expect(await paneTexts($, surface)).toEqual([expect.stringMatching(/^pipeline: no status \(/)])
  }
})

// The kit holds the stages a and b alone. Catches the throw of a bar of negative width, after which the engine draws its
// own pane.
test('the pane of lane 012 at the stage retired, which the kit lacks, draws the stage with no count of the stages', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await takeBoth($, world, AT_A.replace('stage: a', 'stage: retired'), AT_A)
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  await row.unmount()
  for (const surface of SURFACES) {
    const texts = await paneTexts($, surface)
    expect(texts).toContain('retired')
    expect(texts.filter(text => text.endsWith('of 2'))).toEqual([])
  }
})

// Catches a note one round off, as fix round 0 before the first fix, and a running fix that reads as a first run.
test('the pane of lane 012 with task 1 in fixes at round 0 and task 2 running at round 1 draws needs fix round 1 and fix round 1', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  const tasks =
    'tasks:\n  1: {state: fixes, class: design, round: 0, commits: []}\n' +
    '  2: {state: running, class: design, round: 1, commits: []}'
  await takeBoth($, world, AT_A.replace('tasks: {}', tasks), AT_A)
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  await row.unmount()
  for (const surface of SURFACES) {
    expect(await paneTexts($, surface)).toEqual(expect.arrayContaining(['needs fix round 1', 'fix round 1']))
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
  world.put(`${LANE_5}/ledger/state.yaml`, laneStateText(AT_A))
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
    expect((await row.find({ type: 'Button', key: 'lane-5' }))?.text).toContain('1 new note')
    await row.unmount()
  }
})

// The process keeps lane 013. Catches a module that writes no row at session.start, so that the row from before stays
// until the first turn ends, a refresh that closes the pane only where the process holds no lane, and a pane that keeps
// a lane that the process lost.
test('a session.start after process-2 took lane 012 clears the line of lane 012 from the row and closes its pane', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  await $.session.start(START)
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 12 })
  await $.tool.call({ tool: 'mcp__pipeline__status', lane: 13 })
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    expect((await row.find({ type: 'Button', key: 'lane-12' }))?.text).toMatch(/^ {2}012 batch-15-api /)
    await row.unmount()
  }
  const opener = await mountRow($, 'terminal')
  await opener.press({ key: 'lane-12' })
  await opener.unmount()
  await takenByProcess2(world, LANE_12)
  await $.session.start(START)
  expect(world.panes).toEqual([])
  for (const surface of SURFACES) {
    const row = await mountRow($, surface)
    expect((await row.find({ type: 'Button', key: 'lane-13' }))?.text).toMatch(/^ {2}013 batch-15-web /)
    expect(await row.find({ type: 'Button', key: 'lane-12' })).toBeUndefined()
    await row.unmount()
  }
})

// The room of a line is the width of the band less the 9 columns of `pipeline `. The two new notes of lane 013 take one
// character more than the one new note of lane 012, so the full line of lane 013 is 60 characters and fits from 69
// columns, while the full line of lane 012 is 59. The lines of lane 012 at the next fits are 46, 35, 29 and 28
// characters. Each pair of widths around a bound of a step puts the last width that keeps a cell next to the first that
// leaves it out. Catches at 69 a name that is not padded, so that the stage stands at another offset in the two lines, a
// cell 3 that a lane with no task leaves out, a cell in another order and a gap of another width. Catches at 68 a fit
// picked for each line alone, which keeps the note of lane 012. Catches at each pair a step out of its order or a bound
// one column off, at 37 a name column that does not narrow and a cut that does not end in …, and at 20 a row that draws
// no line below the narrowest fit. The chip of the failed setup of lane 012 and its gap add 17 characters to each full
// line, so the full line of lane 013 is then 77 characters and fits from 86 columns. Catches at 86 notes of lane 013
// that start where the cells of its own line end, though lane 012 has a chip in the column before them. Catches at 85 a
// measure that leaves the condition out, which keeps the notes, and spaces behind the last text of a line, since the
// line of lane 013 ends behind the count column there, and at 20 a narrow fit that drops the chip.
test('the lines of lanes 012 and 013 stand in columns and leave the same cells out as the band narrows, and a failed setup of lane 012 widens both lines and stays at the narrowest fit', async (
  $,
  on,
) => {
  await rowLanes($, on)
  const full = [
    '  012 batch-15-api          a   ━━━━━━━━━━ 1/2   1 new note',
    '  013 batch-15-web-export   a                    2 new notes',
  ]
  const withoutNotes = [
    '  012 batch-15-api          a   ━━━━━━━━━━ 1/2',
    '  013 batch-15-web-export   a                 ',
  ]
  const withoutBar = ['  012 batch-15-api          a   1/2', '  013 batch-15-web-export   a      ']
  const withoutCount = ['  012 batch-15-api          a', '  013 batch-15-web-export   a']
  const cases: Array<[number, string[]]> = [
    [69, full],
    [68, withoutNotes],
    [55, withoutNotes],
    [54, withoutBar],
    [44, withoutBar],
    [43, withoutCount],
    [38, withoutCount],
    [37, ['  012 batch-15-api         a', '  013 batch-15-web-expo…   a']],
    [20, ['  012 batch-1…   a', '  013 batch-1…   a']],
  ]
  for (const [width, lines] of cases) {
    for (const surface of SURFACES) expect(await lineTexts($, surface, width)).toEqual(lines)
  }

  await $.tool.call({ tool: 'mcp__pipeline__check_record', lane: 12, kind: 'setup', name: 'setup', result: 'fail' })
  const failed: Array<[number, string[]]> = [
    [
      86,
      [
        '  012 batch-15-api          a   ━━━━━━━━━━ 1/2   ✗ setup failed   1 new note',
        '  013 batch-15-web-export   a                                     2 new notes',
      ],
    ],
    [
      85,
      ['  012 batch-15-api          a   ━━━━━━━━━━ 1/2   ✗ setup failed', '  013 batch-15-web-export   a                 '],
    ],
    [20, ['  012 batch-1…   a   ✗ setup failed', '  013 batch-1…   a']],
  ]
  for (const [width, lines] of failed) {
    for (const surface of SURFACES) expect(await lineTexts($, surface, width)).toEqual(lines)
  }
})

// No lane has a task, so the condition column follows the stage. The condition of lane 012 is 25 characters wide with
// the gap between its two chips, and ▸ outline 1 is 11. Catches a width of the condition column that leaves out the gap
// between two chips, 22 in place of 25, and a condition with no spaces behind it, which puts 3 spaces before the note
// of lane 013.
test('the note of lane 013 starts behind a condition column as wide as the two chips of lane 012 with their gap', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  const plan = 'dispatches:\n  012/-/plan/1: {state: started, role: author, model: claude-opus-5-5}'
  const outline = 'dispatches:\n  013/-/outline/1: {state: started, role: author, model: claude-opus-5-5}'
  const setup = 'checks: [{at: 2026-11-17T08:00Z, kind: setup, name: setup, result: fail, stage: a}]\n'
  await takeBoth($, world, `${AT_A.replace('dispatches: {}', plan)}${setup}`, AT_A.replace('dispatches: {}', outline))
  world.put(`${LANE_13}/ledger/inbox/2026-11-17T0900Z-011.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 11}, text: Rebase}\n')
  // A status of the project takes up no note, so the refresh behind it counts the note of lane 013.
  await $.tool.call({ tool: 'mcp__pipeline__status' })
  for (const surface of SURFACES) {
    expect(await lineTexts($, surface)).toEqual([
      '  012 batch-15-api   a   ✗ setup failed   ▸ plan 1',
      '  013 batch-15-web   a   ▸ outline 1                 1 new note',
    ])
  }
})

// The read is at 2026-11-17T09:00Z. Catches a start of the day before that reads as one of today, and a model that
// keeps its lead claude-.
test('the pane of lane 012 draws the fix of task 4, started the day before, since 11-16 23:50Z and the implement of task 5 since 08:58Z, each on opus-5-5', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  const dispatches = [
    'dispatches:',
    '  012/04/fix/1: {state: started, role: implementer, model: claude-opus-5-5, started_at: 2026-11-16T23:50:10Z}',
    '  012/05/implement/1: {state: started, role: implementer, model: claude-opus-5-5, started_at: 2026-11-17T08:58:02Z}',
  ].join('\n')
  await takeBoth($, world, AT_A.replace('dispatches: {}', dispatches), AT_A)
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  await row.unmount()
  for (const surface of SURFACES) {
    expect(await paneTexts($, surface)).toEqual(
      expect.arrayContaining(['implementer · opus-5-5 · since 11-16 23:50Z', 'implementer · opus-5-5 · since 08:58Z']),
    )
  }
})

// The two runs read alike in role, model and minute, so the number of the reference alone tells them apart. Catches a
// Runs line that draws a run with no task without its number, or with a number other than the one in its reference.
test('the pane of lane 012 with the started runs simplify-angle 1 and 2 of one minute draws simplify-angle 1 and simplify-angle 2', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  const dispatches = [
    'dispatches:',
    '  012/-/simplify-angle/1: {state: started, role: reviewer, model: claude-opus-5-5, started_at: 2026-11-17T08:58:02Z}',
    '  012/-/simplify-angle/2: {state: started, role: reviewer, model: claude-opus-5-5, started_at: 2026-11-17T08:58:40Z}',
  ].join('\n')
  await takeBoth($, world, AT_A.replace('dispatches: {}', dispatches), AT_A)
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  await row.unmount()
  for (const surface of SURFACES) {
    expect(await paneTexts($, surface)).toEqual(expect.arrayContaining(['simplify-angle 1', 'simplify-angle 2']))
  }
})

// Catches the name of the first check standing for both, a check named by its kind alone, as ✗ gate failed, a bound of
// the count of the waits or of the started runs one step off, which draws ● waiting or ▸ fix 4, and chips in another
// order than the loudest first. Lane 013 catches a dropped singular branch of the waits, which draws ● 1 waiting, and
// a guard of more than one wait, which draws no chip.
test('the line of lane 012 with a failed gate, a failed seat, two waiting tasks and two started runs holds ✗ 2 checks failed, ● 2 waiting and ▸ 2 runs in that order, and the line of lane 013 with a failed gate full and one waiting task ✗ gate full failed   ● waiting', async (
  $,
  on,
) => {
  const world = shopWorld(on)
  const tasks12 = [
    'tasks:',
    '  1: {state: waiting, class: design, round: 0, commits: []}',
    '  2: {state: waiting, class: design, round: 0, commits: []}',
  ].join('\n')
  const dispatches12 = [
    'dispatches:',
    '  012/04/fix/1: {state: started, role: implementer, model: claude-opus-5-5, started_at: 2026-11-17T08:50:10Z}',
    '  012/05/implement/1: {state: started, role: implementer, model: claude-opus-5-5, started_at: 2026-11-17T08:58:02Z}',
  ].join('\n')
  const checks12 = [
    'checks:',
    '  - {at: 2026-11-17T08:00Z, kind: gate, name: full, result: fail, stage: a}',
    '  - {at: 2026-11-17T08:30Z, kind: seat, name: regular-astra, result: fail, stage: a}',
    '',
  ].join('\n')
  const tasks13 = 'tasks:\n  1: {state: waiting, class: design, round: 0, commits: []}'
  const checks13 = 'checks: [{at: 2026-11-17T08:00Z, kind: gate, name: full, result: fail, stage: a}]\n'
  const state12 = `${AT_A.replace('tasks: {}', tasks12).replace('dispatches: {}', dispatches12)}${checks12}`
  await takeBoth($, world, state12, `${AT_A.replace('tasks: {}', tasks13)}${checks13}`)
  for (const surface of SURFACES) {
    const [line12, line13] = await lineTexts($, surface)
    expect(line12).toContain('✗ 2 checks failed   ● 2 waiting   ▸ 2 runs')
    expect(line13).toContain('✗ gate full failed   ● waiting')
  }
})

const USE_LABELS = '               in    out   cache read   cache write   of it 1h'

// The counts of the two lines differ in each column. Catches a count in the column of another class, a column of another
// width, a model that keeps its lead claude- and a line of the labels that is not dim.
test('the pane of lane 012 draws one line per model with each count under its label', async ($, on) => {
  const world = shopWorld(on)
  world.put(
    `${LANE_12}/ledger/journal.yaml`,
    [
      '- {at: 2026-11-17T08:00Z, event: run, model: claude-fable-5-2, cache_read: 77000000, cache_write: 658000, ' +
        'cache_write_1h: 612000, in: 378, out: 306000}',
      '- {at: 2026-11-17T08:30Z, event: run, model: claude-opus-5-5, cache_read: 427000000, cache_write: 5500000, ' +
        'cache_write_1h: 4100000, in: 36000, out: 1900000}',
      '',
    ].join('\n'),
  )
  await takeBoth($, world, AT_A, AT_A)
  const row = await mountRow($, 'terminal')
  await row.press({ key: 'lane-12' })
  await row.unmount()
  for (const surface of SURFACES) {
    const pane = await mountPane($, surface)
    const texts = await pane.findAll({ type: 'Text' })
    const at = texts.findIndex(text => text.text === USE_LABELS)
    expect(texts.slice(at, at + 3)).toMatchObject([
      { text: USE_LABELS, props: { dimColor: true } },
      { text: 'fable-5-2     378   306k          77M          658k       612k' },
      { text: 'opus-5-5      36k   1.9M         427M          5.5M       4.1M' },
    ])
    await pane.unmount()
  }
})

/** A journal with one turn on claude-opus-5-5 that took `tokens` tokens of input. */
function usedJournal(tokens: number): string {
  return (
    '- {at: 2026-11-17T08:00Z, event: run, model: claude-opus-5-5, cache_read: 0, cache_write: 0, ' +
    `in: ${tokens}, out: 0}\n`
  )
}

/**
 * The line of opus-5-5 in the section Use of the pane on each surface, after a press on the line of `lane`, with one
 * space for each run of spaces, since the table pads each column.
 */
async function opusLines($: Engine, lane: number): Promise<Array<string | undefined>> {
  const row = await mountRow($, 'terminal')
  await row.press({ key: `lane-${lane}` })
  await row.unmount()
  const lines: Array<string | undefined> = []
  for (const surface of SURFACES) {
    const pane = await mountPane($, surface)
    lines.push((await pane.find({ type: 'Text', text: /^opus-5-5 / }))?.text.replace(/ +/g, ' '))
    await pane.unmount()
  }
  return lines
}

// Each test has one engine, and the token counts stand in the journals before the take, so each pair of bounds has a
// test of its own. Catches a count of five characters, 1000k, which a bound one step off prints.
test('the section Use draws an input of 999,499 tokens as 999k, and one of 999,500 as 1.0M', async ($, on) => {
  const world = shopWorld(on)
  world.put(`${LANE_12}/ledger/journal.yaml`, usedJournal(999499))
  world.put(`${LANE_13}/ledger/journal.yaml`, usedJournal(999500))
  await takeBoth($, world, AT_A, AT_A)
  expect(await opusLines($, 12)).toEqual(['opus-5-5 999k 0 0 0 0', 'opus-5-5 999k 0 0 0 0'])
  expect(await opusLines($, 13)).toEqual(['opus-5-5 1.0M 0 0 0 0', 'opus-5-5 1.0M 0 0 0 0'])
})

// (9950000 / 1000000).toFixed(1) is 9.9, since 9.95 has no exact binary form. Catches a bound one step high and a
// missing branch of whole millions, which print 9.9M for 9,950,000, and a bound one step low, which prints 10M for
// 9,949,999.
test('the section Use draws an input of 9,949,999 tokens as 9.9M, and one of 9,950,000 as 10M', async ($, on) => {
  const world = shopWorld(on)
  world.put(`${LANE_12}/ledger/journal.yaml`, usedJournal(9949999))
  world.put(`${LANE_13}/ledger/journal.yaml`, usedJournal(9950000))
  await takeBoth($, world, AT_A, AT_A)
  expect(await opusLines($, 12)).toEqual(['opus-5-5 9.9M 0 0 0 0', 'opus-5-5 9.9M 0 0 0 0'])
  expect(await opusLines($, 13)).toEqual(['opus-5-5 10M 0 0 0 0', 'opus-5-5 10M 0 0 0 0'])
})
