import { expect, test } from 'claude-code/testing'
import { closeLane, closeTask, recordCheck } from '../hooks/core/closes'
import type { Project } from '../hooks/core/project'
import { splitHead } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import { setLaneItem, submitReport } from '../hooks/core/reports'
import { useProduct } from '../hooks/core/selection'
import type { Check, State } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { lastJournalLine } from './support/journal'
import { behindLock, whileWaiting } from './support/lock'
import { PLAN_7_AND_8 } from './support/plans'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneState, laneStateText, scriptTrees, writeLane } from './support/records'

const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'

/**
 * Lane 012 at `state`, with the plan of task 7, whose block delivers nothing, the profile `PROFILE` that a close reads,
 * the git directory that the lock of a close needs, and the tree T1 of 9f1c2d3e4b5a in its worktree, which a close
 * and a record of the gate full at that commit read.
 */
function laneAt(state: string): World {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  scriptTrees(world, '/work/shop-api', { '9f1c2d3e4b5a': 'T1' })
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE}/ledger/state.yaml`, laneStateText(state))
  const block = ['task: 7', 'class: design', 'depends: []', 'delivers: []', 'touches: []', 'checks: []']
  const entry = ['### Task 7: Stable sort key for the order list', '', '```yaml', ...block, '```', '']
  world.put(`${LANE}/plan.md`, entry.join('\n'))
  return world
}

// The dispatch of task 7 is the newer one, so a report that follows the lane's newest dispatch lands in tasks/07/.
const TWO_RUNS = [
  'stage: tasks',
  'tasks:',
  '  7: {state: running, class: design, round: 0, commits: []}',
  '  8: {state: running, class: design, round: 0, commits: []}',
  'dispatches:',
  `  012/08/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/tasks/08/brief.md, agent: a8}`,
  `  012/07/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a7}`,
  '',
].join('\n')

async function twoRuns(): Promise<World> {
  const world = laneAt(TWO_RUNS)
  await world.store.set('run/a7', { product: '/product', ref: '012/07/implement/1' })
  await world.store.set('run/a8', { product: '/product', ref: '012/08/implement/1' })
  return world
}

test('the report of the agent a8 lands in the folder of task 8, and the folder of task 7 gets no file', async () => {
  const world = await twoRuns()

  await submitReport(world.ports(), PROJECT, { ...CALL, agentId: 'a8' }, { status: 'done', text: 'Task 8 is done.' })

  expect(await world.files.exists(`${LANE}/tasks/08/report.md`)).toBe(true)
  expect(await world.files.list(`${LANE}/tasks/07`)).toEqual([])
})

test('the report of the agent zz, which no dispatch names, is refused', async () => {
  const world = await twoRuns()
  const report = { status: 'done', text: 'Done.' }

  await expect(submitReport(world.ports(), PROJECT, { ...CALL, agentId: 'zz' }, report)).rejects.toThrow(Refusal)
})

// Catches a read of text that takes a blank text, which writes a report whose body tells the controller nothing.
test('the report of a7 with the blank text "  " is refused and writes no report', async () => {
  const world = await twoRuns()
  const report = { status: 'done', text: '  ' }
  await expect(submitReport(world.ports(), PROJECT, { ...CALL, agentId: 'a7' }, report)).rejects.toThrow('not blank')
  expect(await world.files.exists(`${LANE}/tasks/07/report.md`)).toBe(false)
})

// The controller reads no report at done. Catches a question that lands in a report at done, where no reader reaches
// it, and a check that refuses a question at done-with-concerns as well.
test('the report of a7 at done with a question is refused and writes no report, and the same report at done-with-concerns lands', async () => {
  const world = await twoRuns()
  const call = { ...CALL, agentId: 'a7' }
  const report = { text: 'Task 7 is done.', questions: ['Does the export keep the old column order?'] }

  await expect(submitReport(world.ports(), PROJECT, call, { ...report, status: 'done' })).rejects.toThrow(Refusal)
  expect(await world.files.exists(`${LANE}/tasks/07/report.md`)).toBe(false)
  await submitReport(world.ports(), PROJECT, call, { ...report, status: 'done-with-concerns' })
  expect(await world.files.read(`${LANE}/tasks/07/report.md`)).toContain('Does the export keep the old column order?')
})

test('a second report for the dispatch of a7 is refused by the report on record, which keeps its text', async () => {
  const world = await twoRuns()
  const call = { ...CALL, agentId: 'a7' }
  await submitReport(world.ports(), PROJECT, call, { status: 'done', text: 'Task 7 is done.' })

  const again = submitReport(world.ports(), PROJECT, call, { status: 'blocked', text: 'Task 7 is blocked.' })
  await expect(again).rejects.toThrow(`${LANE}/tasks/07/report.md`)
  expect(await world.files.read(`${LANE}/tasks/07/report.md`)).toContain('Task 7 is done.')
})

// The turn of a7 ended with no report, which ended its dispatch, and the controller holds the report from its answer.
test('the main loop hands in the report of a dispatch that ended with no report', async () => {
  const world = laneAt(
    [
      'stage: tasks',
      'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
      'dispatches:',
      `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/b.md, agent: a7, ` +
        'started_at: 2026-11-17T08:00:00Z}',
      '',
    ].join('\n'),
  )
  const report = { ref: '012/07/implement/1', attempt: 1, status: 'done', text: 'Task 7 is done.' }

  await submitReport(world.ports(), PROJECT, CALL, report)

  expect(await world.files.read(`${LANE}/tasks/07/report.md`)).toContain('Task 7 is done.')
})

// No agent of implement/1 of task 7 started, and a pass of plan_check ended implement/1 of task 8 before its start.
// Catches a report that skips each check of the spawn and moves its task to review, so that task_close closes a task
// that no agent worked on, and a check that refuses a prepared run alone.
test('report_submit of the main loop for the prepared 012/07/implement/1 and for 012/08/implement/1, which ended before its start, is refused and tasks 7 and 8 stay as they were', async () => {
  const world = laneAt(
    [
      'stage: tasks',
      'tasks:',
      '  7: {state: running, class: design, round: 0, commits: []}',
      '  8: {state: open, class: design, round: 0, commits: []}',
      'dispatches:',
      `  012/07/implement/1: {state: prepared, role: implementer, model: opus, brief: ${LANE}/b7.md}`,
      `  012/08/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/b8.md}`,
      '',
    ].join('\n'),
  )
  const report = { attempt: 1, status: 'done', text: 'The task is done.' }

  await expect(submitReport(world.ports(), PROJECT, CALL, { ...report, ref: '012/07/implement/1' })).rejects.toThrow(Refusal)
  await expect(submitReport(world.ports(), PROJECT, CALL, { ...report, ref: '012/08/implement/1' })).rejects.toThrow(Refusal)
  const { tasks } = await laneState(world, LANE)
  expect([tasks[7]?.state, tasks[8]?.state]).toEqual(['running', 'open'])
})

// Task 7 has a done report of its implementer and a review that asks for fixes. K-002 is a ruling of task 8.
test('closeTask refuses task 7 with no approving review, and passes with a ruling of task 7 for the eye', async () => {
  const world = laneAt(
    [
      'stage: tasks',
      'plan_checked: true',
      'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
      'dispatches:',
      `  012/07/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/b.md, agent: a7}`,
      `  012/07/review/1: {state: started, role: reviewer, model: opus, brief: ${LANE}/r.md, agent: r7}`,
      '',
    ].join('\n'),
  )
  world.put(
    `${LANE}/ledger/rulings.yaml`,
    [
      '- {id: K-001, at: 2026-11-17T08:00Z, by: controller, task: 7, text: Close task 7 as it is, reason: a}',
      '- {id: K-002, at: 2026-11-17T08:10Z, by: controller, task: 8, text: Close task 8 as it is, reason: b}',
      '',
    ].join('\n'),
  )
  const ports = world.ports()
  await submitReport(ports, PROJECT, CALL, { ref: '012/07/implement/1', attempt: 1, status: 'done', text: 'Done.' })
  const finding = { severity: 'important', title: 'Unstable sort', site: 'orders::sort_key', fix: 'Sort by id too' }
  await submitReport(ports, PROJECT, CALL, {
    ref: '012/07/review/1',
    attempt: 1,
    status: 'needs-fixes',
    text: 'One finding.',
    findings: [finding],
  })
  const close = { lane: 12, task: 7, outcome: 'complete' }

  await expect(closeTask(ports, PROJECT, CALL, close)).rejects.toThrow(Refusal)
  await expect(closeTask(ports, PROJECT, CALL, { ...close, ruling: 'K-002' })).rejects.toThrow(Refusal)
  await closeTask(ports, PROJECT, CALL, { ...close, ruling: 'K-001' })

  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'task-close', ruling: 'K-001', eye: true })
})

/**
 * Lane 012 with task 7 running and a started dispatch `012/07/<run>` for each `[run, status]` of `reports`, an
 * implementer for an implement or a fix and a reviewer otherwise, whose reports go in through the main loop in that
 * order. Answers the complete close of task 7 after them.
 */
async function closeAfter(reports: ReadonlyArray<readonly [string, string]>): Promise<string> {
  const dispatches = Object.fromEntries(
    reports.map(([run]) => [
      `012/07/${run}`,
      { state: 'started', role: /^(fix|implement)\//.test(run) ? 'implementer' : 'reviewer', model: 'opus', brief: `${LANE}/b.md` },
    ]),
  )
  const task = { state: 'running', class: 'design', round: 0, commits: [] }
  const world = laneAt(print({ stage: 'tasks', tasks: { 7: task }, dispatches }))
  const ports = world.ports()
  const finding = { severity: 'important', title: 'Unstable sort', site: 'orders::sort_key', fix: 'Sort by id too' }
  for (const [run, status] of reports) {
    const findings = status === 'needs-fixes' ? [finding] : []
    await submitReport(ports, PROJECT, CALL, { ref: `012/07/${run}`, attempt: 1, status, text: 'Done.', findings })
  }
  return closeTask(ports, PROJECT, CALL, { lane: 12, task: 7, outcome: 'complete' })
}

// The reports go in through report_submit in the order of their dispatches. Catches a close on a review that a later
// review replaced, a rereview ranked above a review dispatched after it, and a review ranked above a later rereview.
test('closeTask takes the verdict of the review or rereview of task 7 that was dispatched last', async () => {
  await expect(closeAfter([['implement/1', 'done'], ['review/1', 'approved'], ['review/2', 'needs-fixes']])).rejects.toThrow('is needs-fixes')
  await expect(closeAfter([['implement/1', 'done'], ['rereview/1', 'approved'], ['review/2', 'needs-fixes']])).rejects.toThrow('is needs-fixes')
  await closeAfter([['implement/1', 'done'], ['review/1', 'needs-fixes'], ['rereview/1', 'approved']])
})

// Catches a close on the done report of implement/1 after implement/2 handed in blocked.
test('closeTask takes the report of the implement or fix of task 7 that was dispatched last and has a report', async () => {
  await expect(closeAfter([['implement/1', 'done'], ['implement/2', 'blocked'], ['review/1', 'approved']])).rejects.toThrow('newest report of an implement or a fix')
  await closeAfter([['implement/1', 'blocked'], ['implement/2', 'done'], ['review/1', 'approved']])
})

// Catches a close that reads the implement runs alone and refuses task 7 after its fix round handed in done.
test('closeTask takes the done report of fix/1 of task 7 after implement/1 handed in blocked', async () => {
  await closeAfter([['implement/1', 'blocked'], ['fix/1', 'done'], ['review/1', 'approved']])
})

// Catches an approval of the first run that closes a later fix nobody reviewed.
test('closeTask refuses task 7 whose fix/1 was dispatched after the approval of review/1', async () => {
  await expect(closeAfter([['implement/1', 'done'], ['review/1', 'approved'], ['fix/1', 'done']])).rejects.toThrow('dispatched before')
})

/** Task 7 with its implement/1 and its review/1 started, the review dispatched after the implement. */
const REVIEWING_7 = [
  'stage: tasks',
  'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
  'dispatches:',
  `  012/07/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a7}`,
  `  012/07/review/1: {state: started, role: reviewer, model: opus, brief: ${LANE}/scratch/briefs/r.md, agent: r7}`,
  '',
].join('\n')

// The owner moved the product repository after the runs of task 7 handed in their reports. Catches a record that holds
// the absolute path of a report, which the close then looks for at the old place.
test('task_close of task 7 passes at /moved/product on the reports that report_submit wrote at /product', async () => {
  const world = laneAt(REVIEWING_7)
  const ports = world.ports()
  await submitReport(ports, PROJECT, CALL, { ref: '012/07/implement/1', attempt: 1, status: 'done', text: 'Task 7 is done.' })
  await submitReport(ports, PROJECT, CALL, { ref: '012/07/review/1', attempt: 1, status: 'approved', text: 'The key is stable.' })
  world.folder('/moved')
  await world.host.run(['mv', '/product', '/moved/product'])
  productAt(world, '/moved/product')
  await useProduct(ports, CALL, { product: '/moved/product' })
  const moved: Project = { ...PROJECT, product: '/moved/product', gitDir: '/moved/product/.git' }
  expect(parse(await closeTask(ports, moved, CALL, { lane: 12, task: 7, outcome: 'complete' }))).toMatchObject({
    task: 7,
    state: 'complete',
  })
})

// review/2 of task 7 asks for fixes, and the approval of review/1, which review/2 followed, comes in after it.
// Catches a late approval of an older review that replaces the newer verdict in the task state.
test('a late approval of review/1 of task 7 after the needs-fixes of review/2 leaves task 7 at fixes', async () => {
  const world = laneAt(
    [
      'stage: tasks',
      'tasks: {7: {state: review, class: design, round: 0, commits: []}}',
      'dispatches:',
      `  012/07/review/1: {state: started, role: reviewer, model: opus, brief: ${LANE}/r.md, agent: r1}`,
      `  012/07/review/2: {state: started, role: reviewer, model: opus, brief: ${LANE}/r.md, agent: r2}`,
      '',
    ].join('\n'),
  )
  const ports = world.ports()
  const finding = { severity: 'important', title: 'Unstable sort', site: 'orders::sort_key', fix: 'Sort by id too' }
  await submitReport(ports, PROJECT, CALL, { ref: '012/07/review/2', attempt: 1, status: 'needs-fixes', text: 'One.', findings: [finding] })
  await submitReport(ports, PROJECT, CALL, { ref: '012/07/review/1', attempt: 1, status: 'approved', text: 'Approved.' })

  const state = parse(await world.files.read(`${LANE}/ledger/state.yaml`)) as { tasks: Record<number, { state: string }> }
  expect(state.tasks[7]?.state).toBe('fixes')
})

// implement/1 of task 7 is started, and a read of task 7 was dispatched after it.
// Catches a later run of a purpose that sets no task state, which keeps task 7 at running after the writer's report,
// and the report of such a run, which moves task 7 to waiting after the writer's report.
test('the done report of implement/1 of task 7 sets task 7 to review, and the blocked report of a read of task 7 dispatched after it keeps it there', async () => {
  const world = laneAt(
    [
      'stage: tasks',
      'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
      'dispatches:',
      `  012/07/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, agent: a7}`,
      `  012/07/read/1: {state: started, role: reader, model: opus, brief: ${LANE}/r.md, agent: q7}`,
      '',
    ].join('\n'),
  )
  await submitReport(world.ports(), PROJECT, CALL, { ref: '012/07/implement/1', attempt: 1, status: 'done', text: 'Done.' })
  const stateOf = async (): Promise<string | undefined> =>
    (parse(await world.files.read(`${LANE}/ledger/state.yaml`)) as { tasks: Record<number, { state: string }> }).tasks[7]
      ?.state
  expect(await stateOf()).toBe('review')
  await submitReport(world.ports(), PROJECT, CALL, { ref: '012/07/read/1', attempt: 1, status: 'blocked', text: 'The file is gone.' })
  expect(await stateOf()).toBe('review')
})

// Catches an answer that leaves out the id of the lane item that a minor finding made, so the caller reads the items
// file to find it.
test('the approved review/1 of task 7 with a minor finding answers its report path and the lane item M-01', async () => {
  const world = laneAt(
    [
      'stage: tasks',
      'tasks: {7: {state: review, class: design, round: 0, commits: []}}',
      'dispatches:',
      `  012/07/review/1: {state: started, role: reviewer, model: opus, brief: ${LANE}/r.md, agent: r1}`,
      '',
    ].join('\n'),
  )
  const finding = { severity: 'minor', title: 'Name the sort key', site: 'orders::sort_key', fix: 'Call it order_key' }
  const report = { ref: '012/07/review/1', attempt: 1, status: 'approved', text: 'Approved.', findings: [finding] }
  expect(parse(await submitReport(world.ports(), PROJECT, CALL, report))).toEqual({
    path: `${LANE}/tasks/07/review.md`,
    items: ['M-01'],
  })
})

const RULINGS: Readonly<Record<string, string>> = {
  'K-001': '- {id: K-001, at: 2026-11-17T08:00Z, by: controller, task: 7, text: Drop task 7, reason: a}\n',
  'K-002': '- {id: K-002, at: 2026-11-17T08:10Z, by: controller, task: 8, text: Export without task 7, reason: b}\n',
}

/** Lane 012 at the stage tasks with task 7 and task 8 open, task 8 depending on task 7, and the rulings `ids`. */
function rulings(ids: readonly string[]): World {
  const world = laneAt(
    [
      'stage: tasks',
      'plan_checked: true',
      'tasks:',
      '  7: {state: open, class: design, round: 0, commits: []}',
      '  8: {state: open, class: design, round: 0, commits: []}',
      '',
    ].join('\n'),
  )
  world.put(`${LANE}/plan.md`, PLAN_7_AND_8)
  world.put(`${LANE}/ledger/rulings.yaml`, ids.map(id => RULINGS[id]).join(''))
  return world
}

// Task 8 depends on task 7. K-001 is a ruling for task 7, which allows the drop, and K-002 a ruling for task 8.
// Catches a next_task that ignores the ruling a dropped dependency needs.
test('task_close of a dropped task 7 names task 8 next only with a ruling for task 8', async () => {
  const drop = { lane: 12, task: 7, outcome: 'dropped', ruling: 'K-001' }
  expect(parse(await closeTask(rulings(['K-001']).ports(), PROJECT, CALL, drop))).toMatchObject({ next_task: null })
  expect(parse(await closeTask(rulings(['K-001', 'K-002']).ports(), PROJECT, CALL, drop))).toMatchObject({ next_task: 8 })
})

// Task 7 has a done report and no review, and K-001 carries no mark of its own. The full gate passed at the landed
// head.
test('the close-out lines of lane_close name the close of task 7 by a ruling', async () => {
  const world = laneAt(
    [
      'stage: tasks',
      'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
      'dispatches:',
      `  012/07/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/b.md, agent: a7}`,
      'checks:',
      '  - {at: 2026-11-17T08:30Z, kind: gate, name: full, result: pass, head: 9f1c2d3e4b5a, command: make gate}',
      '',
    ].join('\n'),
  )
  world.put(
    `${LANE}/ledger/rulings.yaml`,
    '- {id: K-001, at: 2026-11-17T08:00Z, by: controller, task: 7, text: Close task 7 as it is, reason: a}\n',
  )
  const ports = world.ports()
  await submitReport(ports, PROJECT, CALL, { ref: '012/07/implement/1', attempt: 1, status: 'done', text: 'Done.' })
  await closeTask(ports, PROJECT, CALL, { lane: 12, task: 7, outcome: 'complete', ruling: 'K-001' })

  const answer = parse(await closeLane(ports, PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' }))

  expect(answer).toMatchObject({
    eye_journal: [
      { at: '2026-11-17T09:00Z', event: 'task-close', task: 7, outcome: 'complete', ruling: 'K-001', eye: true },
    ],
  })
})

// One full gate passed at an earlier head, and the one at the landed head failed. K-001 is the controller's ruling,
// which carries words. Catches a close that takes a ruling with words as the owner's, whoever recorded it.
test("closeLane refuses landed with no full gate passed there, and passes with the owner's ruling", async () => {
  const world = laneAt(
    [
      'stage: landing',
      'tasks: {7: {state: complete, class: design, round: 0, commits: []}}',
      'dispatches: {}',
      'checks:',
      '  - {at: 2026-11-17T08:00Z, kind: gate, name: full, result: pass, head: 7652c3e0a1f0, command: make gate}',
      '  - {at: 2026-11-17T08:30Z, kind: gate, name: full, result: fail, head: 9f1c2d3e4b5a, command: make gate}',
      '',
    ].join('\n'),
  )
  world.put(
    `${LANE}/ledger/rulings.yaml`,
    print([
      {
        id: 'K-001',
        at: '2026-11-17T08:40Z',
        by: 'controller',
        text: 'Land without the gate',
        reason: 'CI ran it',
        words: 'land it',
      },
      { id: 'K-002', at: '2026-11-17T08:50Z', by: 'owner', text: 'Land without the gate', words: 'land it' },
    ]),
  )
  const ports = world.ports()
  const close = { lane: 12, landed: '9f1c2d3e4b5a' }

  await expect(closeLane(ports, PROJECT, CALL, close)).rejects.toThrow(Refusal)
  await expect(closeLane(ports, PROJECT, CALL, { ...close, ruling: 'K-001' })).rejects.toThrow(Refusal)
  await closeLane(ports, PROJECT, CALL, { ...close, ruling: 'K-002' })

  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'lane-close', ruling: 'K-002', eye: true })
})

/** Lane 012 at landing with task 7 complete and the runs of the gate full of `checks`, as YAML flow mappings. */
function landingWith(checks: readonly string[]): World {
  return laneAt(
    [
      'stage: landing',
      'tasks: {7: {state: complete, class: design, round: 0, commits: []}}',
      'dispatches: {}',
      `checks: [${checks.join(', ')}]`,
      '',
    ].join('\n'),
  )
}

// Catches a close that takes any earlier pass of the gate full at the landed commit over a later failure there.
test('closeLane refuses landed 9f1c2d3e4b5a, where the gate full passed and then failed, without a ruling', async () => {
  const world = landingWith([
    '{at: 2026-11-17T08:00Z, kind: gate, name: full, result: pass, head: 9f1c2d3e4b5a, command: make gate}',
    '{at: 2026-11-17T08:30Z, kind: gate, name: full, result: fail, head: 9f1c2d3e4b5a, command: make gate}',
  ])
  await expect(closeLane(world.ports(), PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' })).rejects.toThrow('is fail')
})

// The gate full passed with the branch name feature/api as its head. Catches a close that matches a branch name to
// itself, which still matches after more commits land on the branch.
test('closeLane refuses the landed feature/api, which is no commit, though a pass of the gate full names it', async () => {
  const world = landingWith([
    '{at: 2026-11-17T08:00Z, kind: gate, name: full, result: pass, head: feature/api, command: make gate}',
  ])
  await expect(closeLane(world.ports(), PROJECT, CALL, { lane: 12, landed: 'feature/api' })).rejects.toThrow('feature/api')
})

// Another session closes lane 012 right after the report of a7 releases the lock. Catches a report that reads the state
// in an earlier span of the lock than the one that writes it, which writes over the close or after it.
test('the report of a7 before a close of lane 012 that follows its lock leaves the close in the state and last in the journal', async () => {
  const world = await twoRuns()
  const closed = { landed: '9f1c2d3e4b5a', at: '2026-11-17T09:00Z' }
  const close = { event: 'lane-close', landed: '9f1c2d3e4b5a' }
  const ports = behindLock(world, () => writeLane(world, LANE, state => ({ ...state, closed }), close))
  await submitReport(ports, PROJECT, { ...CALL, agentId: 'a7' }, { status: 'done', text: 'Task 7 is done.' })
  expect((await laneState(world, LANE)).closed).toEqual(closed)
  expect(await lastJournalLine(world, LANE)).toMatchObject(close)
})

// Another session records a failed run of the gate full at the landed commit right after lane_close releases the lock.
// Catches a close that checks the gate in an earlier span of the lock than the one that writes the close, which writes
// over the failure or after it.
test('lane_close of 9f1c2d3e4b5a before a failed run of the gate full there that follows its lock leaves the run in the checks and last in the journal', async () => {
  const world = landingWith([
    '{at: 2026-11-17T08:00Z, kind: gate, name: full, result: pass, head: 9f1c2d3e4b5a, command: make gate}',
  ])
  const fail: Check = {
    at: '2026-11-17T09:00Z',
    kind: 'gate',
    name: 'full',
    result: 'fail',
    head: '9f1c2d3e4b5a',
    command: 'make gate',
  }
  const line = { event: 'check', kind: 'gate', name: 'full', result: 'fail' }
  const record = (state: State): State => ({ ...state, checks: [...state.checks, fail] })
  const ports = behindLock(world, () => writeLane(world, LANE, record, line))
  await closeLane(ports, PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' })
  expect((await laneState(world, LANE)).checks).toContainEqual(fail)
  expect(await lastJournalLine(world, LANE)).toMatchObject(line)
})

// check_record records the pass of the gate full under make gate, then profile_set of another session changes
// gates.full to make gate-all while lane_close waits for the lock, and the owner later sets it back to make gate.
// Catches a gate check on the profile that the call read before the lock, which closes on a pass of a command that no
// longer holds and so lands a lane whose new gate never ran. Also catches a record of the pass without its command,
// which counts at no close, and a close that refuses the pass of the command that the profile holds.
test('lane_close of 9f1c2d3e4b5a behind a change of gates.full to make gate-all is refused though the gate full passed under make gate, and closes lane 012 once gates.full reads make gate again', async () => {
  const world = landingWith([])
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: landing, skill: s}\n  - {id: close-out, skill: s}\n')
  const pass = { lane: 12, kind: 'gate', name: 'full', result: 'pass', head: '9f1c2d3e4b5a', command: 'make gate' }
  await recordCheck(world.ports(), PROJECT, CALL, pass)
  const changed = print({ ...PROFILE, gates: { full: 'make gate-all' } })
  const ports = whileWaiting(world, () => world.put('/product/pipeline/project.yaml', changed))
  const close = { lane: 12, landed: '9f1c2d3e4b5a' }
  await expect(closeLane(ports, PROJECT, CALL, close)).rejects.toThrow('make gate-all')
  expect((await laneState(world, LANE)).closed).toBeUndefined()
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  expect(parse(await closeLane(ports, PROJECT, CALL, close))).toMatchObject({ landed: '9f1c2d3e4b5a' })
})

// The owner set gates.full to make gate-all while make gate ran in the background, and the controller records the pass
// of make gate. Catches a record that stores gates.full in place of the command that ran, which stores make gate-all
// and lets the close pass on a gate whose added check never ran.
test('lane_close of lane 012 refuses a pass recorded with command make gate while gates.full reads make gate-all', async () => {
  const world = landingWith([])
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: landing, skill: s}\n  - {id: close-out, skill: s}\n')
  const profile = { ...PROFILE, gates: { full: 'make gate-all' } }
  world.put('/product/pipeline/project.yaml', print(profile))
  const project = { ...PROJECT, profile }
  const ports = world.ports()
  const pass = { lane: 12, kind: 'gate', name: 'full', result: 'pass', head: '9f1c2d3e4b5a', command: 'make gate' }
  await recordCheck(ports, project, CALL, pass)
  const close = { lane: 12, landed: '9f1c2d3e4b5a' }
  await expect(closeLane(ports, project, CALL, close)).rejects.toThrow('the gate full (make gate-all)')
})

/** The pass of the gate full under make gate at 9f1c2d3e4b5a, whose tree `laneAt` scripts as T1. */
const FULL_PASS = { lane: 12, kind: 'gate', name: 'full', result: 'pass', head: '9f1c2d3e4b5a', command: 'make gate' }

/**
 * Scripts git to give no tree for `commit` in the worktree of lane 012, as it does for a commit that the clone lacks.
 */
function lacksTree(world: World, commit: string): void {
  const lead = ['git', '-C', '/work/shop-api', 'rev-parse', '--verify', '--quiet', `${commit}^{commit}^{tree}`]
  world.script(lead, { exitCode: 1, stdout: '', stderr: '' })
}

// The squash commit 4ceddc98c632 holds the tree of the head at which the gate passed. Catches a close that matches the
// commit of the pass, and a record that leaves the tree out, whose check then counts for 9f1c2d3e4b5a alone.
test('lane_close at 4ceddc98c632 takes the pass of the gate full that check_record recorded at 9f1c2d3e4b5a, whose tree T1 it shares', async () => {
  const world = landingWith([])
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: landing, skill: s}\n  - {id: close-out, skill: s}\n')
  scriptTrees(world, '/work/shop-api', { '4ceddc98c632': 'T1' })
  await recordCheck(world.ports(), PROJECT, CALL, FULL_PASS)
  const answer = parse(await closeLane(world.ports(), PROJECT, CALL, { lane: 12, landed: '4ceddc98c632' }))
  expect(answer).toMatchObject({ landed: '4ceddc98c632' })
})

// Catches a close that counts each pass under the command of gates.full, whatever tree the pass read.
test('lane_close at 4ceddc98c632, whose tree T2 no pass holds, refuses though the gate full passed at 9f1c2d3e4b5a, and leaves lane 012 open', async () => {
  const world = landingWith([])
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: landing, skill: s}\n  - {id: close-out, skill: s}\n')
  scriptTrees(world, '/work/shop-api', { '4ceddc98c632': 'T2' })
  await recordCheck(world.ports(), PROJECT, CALL, FULL_PASS)
  const close = { lane: 12, landed: '4ceddc98c632' }
  await expect(closeLane(world.ports(), PROJECT, CALL, close)).rejects.toThrow('hold no run')
  expect((await laneState(world, LANE)).closed).toBeUndefined()
})

// The pass at 9f1c2d3e4b5a holds no tree, as the checks on record do, and K-002 is the owner's ruling with words.
// Catches a missing tree of the landed commit that compares as equal to the missing tree of the check, and a close that
// reads the ruling before the tree. Each would close the lane at a commit that its worktree lacks.
test("lane_close at 0000000, whose tree git does not give, refuses with the commit named though the call names the owner's ruling K-002, and leaves lane 012 open", async () => {
  const world = landingWith([
    '{at: 2026-11-17T08:00Z, kind: gate, name: full, result: pass, head: 9f1c2d3e4b5a, command: make gate}',
  ])
  world.put(
    `${LANE}/ledger/rulings.yaml`,
    print([{ id: 'K-002', at: '2026-11-17T08:50Z', by: 'owner', text: 'Land without the gate', words: 'land it' }]),
  )
  lacksTree(world, '0000000')
  const close = { lane: 12, landed: '0000000', ruling: 'K-002' }
  await expect(closeLane(world.ports(), PROJECT, CALL, close)).rejects.toThrow('0000000')
  expect((await laneState(world, LANE)).closed).toBeUndefined()
})

// Catches a record with no tree, which counts at no close by tree, and a record that reads the tree for a pass alone,
// whose failure would take back no pass for its tree at another commit.
test('check_record refuses a failed run and a pass of the gate full at 4ceddc98c632, whose tree git does not give, and leaves the checks of lane 012 as they were', async () => {
  const world = landingWith([])
  lacksTree(world, '4ceddc98c632')
  const ports = world.ports()
  await expect(recordCheck(ports, PROJECT, CALL, { ...FULL_PASS, result: 'fail', head: '4ceddc98c632' })).rejects.toThrow('4ceddc98c632')
  await expect(recordCheck(ports, PROJECT, CALL, { ...FULL_PASS, head: '4ceddc98c632' })).rejects.toThrow('4ceddc98c632')
  expect((await laneState(world, LANE)).checks).toEqual([])
})

// The branch feature/api names the tree T1 at the record, which need not be the tree that the run read. Catches a
// record that resolves a name to the tree that it holds at the record.
test('check_record refuses a pass of the gate full at the head feature/api, which is no commit, though git prints a tree for it, and leaves the checks of lane 012 as they were', async () => {
  const world = landingWith([])
  scriptTrees(world, '/work/shop-api', { 'feature/api': 'T1' })
  await expect(recordCheck(world.ports(), PROJECT, CALL, { ...FULL_PASS, head: 'feature/api' })).rejects.toThrow('feature/api')
  expect((await laneState(world, LANE)).checks).toEqual([])
})

test("closeLane refuses the owner's ruling that a later one revises and passes with the later one", async () => {
  const world = laneAt(
    'stage: landing\ntasks: {7: {state: complete, class: design, round: 0, commits: []}}\ndispatches: {}\n',
  )
  world.put(
    `${LANE}/ledger/rulings.yaml`,
    print([
      { id: 'K-001', at: '2026-11-17T08:40Z', by: 'owner', text: 'Land without the gate', words: 'land it' },
      { id: 'K-002', at: '2026-11-17T08:50Z', by: 'owner', text: 'Land once CI ran', words: 'after CI', revises: 'K-001' },
    ]),
  )
  const ports = world.ports()
  const close = { lane: 12, landed: '9f1c2d3e4b5a' }

  await expect(closeLane(ports, PROJECT, CALL, { ...close, ruling: 'K-001' })).rejects.toThrow(Refusal)
  await closeLane(ports, PROJECT, CALL, { ...close, ruling: 'K-002' })

  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'lane-close', ruling: 'K-002' })
})

const ITEMS = '/product/pipeline/register/items'
const FENCE = '```'
const ASSIGNED = [
  '---',
  'id: R-0001',
  'kind: defect',
  'state: assigned',
  'title: The order list jumps when it reloads',
  'origin: {by: owner, at: 2026-11-16T10:12Z, lane: null, words: the sort jumps}',
  'target: {prep: null, lane: 12}',
  'history: []',
  '---',
  '',
  'The list jumps.',
  '',
].join('\n')
const DROPPED = [
  '---',
  'id: R-0002',
  'kind: idea',
  'state: dropped',
  'title: Sort the list by price',
  'origin: {by: owner, at: 2026-11-16T10:20Z, lane: null, words: sort by price}',
  'target: {prep: null, lane: 12}',
  'history:',
  '  - {at: 2026-11-17T08:00Z, state: dropped, note: the owner dropped it, words: leave the price sort}',
  '---',
  '',
  'Sort by price.',
  '',
].join('\n')

// The owner dropped R-0002 after the plan check, and the full gate passed at the landed commit.
test('closeLane closes the item that task 7 delivers in its file and the index, and leaves the dropped one', async () => {
  const world = laneAt(
    [
      'stage: landing',
      'tasks: {7: {state: complete, class: design, round: 0, commits: []}}',
      'dispatches: {}',
      'checks:',
      '  - {at: 2026-11-17T08:30Z, kind: gate, name: full, result: pass, head: 9f1c2d3e4b5a, command: make gate}',
      '',
    ].join('\n'),
  )
  world.put(
    `${LANE}/plan.md`,
    [
      '### Task 7: Stable sort key for the order list',
      '',
      `${FENCE}yaml`,
      'task: 7',
      'class: design',
      'depends: []',
      'delivers: [R-0001, R-0002]',
      'touches: []',
      'checks: []',
      FENCE,
      '',
    ].join('\n'),
  )
  world.put(`${ITEMS}/R-0001.md`, ASSIGNED)
  world.put(`${ITEMS}/R-0002.md`, DROPPED)

  const answer = parse(await closeLane(world.ports(), PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' }))

  expect(await world.files.read(`${ITEMS}/R-0002.md`)).toBe(DROPPED)
  expect(splitHead(await world.files.read(`${ITEMS}/R-0001.md`)).head).toMatchObject({ state: 'closed' })
  // R-0001 is the one defect, so its section counts it closed only in an index written after the close.
  expect(await world.files.read('/product/pipeline/register/INDEX.md')).toContain('Closed: 1, dropped: 0.')
  expect(answer).toMatchObject({ not_closed: { 'R-0002': 'dropped' } })
})

// Lane 012 holds no task and the read 012/-/read/1, which was prepared and never started.
// Catches a close that leaves a prepared run in the final state of the lane.
test('closeLane ends the prepared dispatch 012/-/read/1 in the state that its commit writes', async () => {
  const world = laneAt(
    `stage: close-out\ntasks: {}\ndispatches:\n  012/-/read/1: {state: prepared, role: reader, model: opus, brief: ${LANE}/b.md}\n`,
  )
  await closeLane(world.ports(), PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' })
  const state = parse(await world.files.read(`${LANE}/ledger/state.yaml`)) as { dispatches: Record<string, unknown> }
  expect(state.dispatches['012/-/read/1']).toEqual({ state: 'ended', role: 'reader', model: 'opus', brief: `${LANE}/b.md` })
})

// A hand edit broke the second entry of the journal, and the last line is an entry, so an append takes the journal
// without a parse. Catches a close that commits and then fails on the journal, which leaves the lane closed with no
// close-out answer and a retry refused for a closed lane.
test('closeLane refuses lane 012 whose journal holds a broken entry before its last line, and leaves the lane open', async () => {
  const world = laneAt('stage: close-out\ntasks: {}\ndispatches: {}\n')
  world.put(
    `${LANE}/ledger/journal.yaml`,
    [
      '- {at: 2026-11-17T08:00Z, event: open}',
      '- {at: 2026-11-17T08:10Z, event: check, name: [full',
      '- {at: 2026-11-17T08:20Z, event: stage, from: landing, to: close-out}',
      '',
    ].join('\n'),
  )

  await expect(closeLane(world.ports(), PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' })).rejects.toThrow(Refusal)
  expect(parse(await world.files.read(`${LANE}/ledger/state.yaml`))).not.toHaveProperty('closed')
})

// A fault after the commit of the close left the run key of a7, and b1 runs in lane 013. The second close names
// another commit, so the reason can name 9f1c2d3e4b5a only from the record.
test('a refused close of lane 012, which closed already, clears its run keys and keeps others', async () => {
  const world = laneAt(
    'stage: close-out\ntasks: {}\ndispatches: {}\nclosed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T08:00Z}\n',
  )
  await world.store.set('run/a7', { product: '/product', ref: '012/07/implement/1' })
  await world.store.set('run/b1', { product: '/product', ref: '013/02/implement/1' })

  const refused = await closeLane(world.ports(), PROJECT, CALL, { lane: 12, landed: '0a1b2c3d4e5f' }).catch(
    (error: unknown) => error,
  )

  expect(refused).toBeInstanceOf(Refusal)
  expect((refused as Refusal).reason).toContain('9f1c2d3e4b5a')
  expect(await world.store.keys()).toEqual(['run/b1'])
})

// Catches a change that reads null as no change and keeps the task and the note that the call clears, and an answer
// that prints the whole item, which the controller sent itself.
test('item_set with task null and note null clears both on M-01, keeps its title and answers its id and state', async () => {
  const world = laneAt('stage: tasks\ntasks: {}\n')
  world.put(
    `${LANE}/ledger/open-items.yaml`,
    '- {id: M-01, task: 7, source: controller, title: Name the sort key, site: orders::sort_key, state: open, ' +
      'note: Ask the owner}\n',
  )
  const answer = await setLaneItem(world.ports(), PROJECT, CALL, { lane: 12, id: 'M-01', task: null, note: null })
  expect(parse(await world.files.read(`${LANE}/ledger/open-items.yaml`))).toEqual([
    { id: 'M-01', source: 'controller', title: 'Name the sort key', site: 'orders::sort_key', state: 'open' },
  ])
  expect(parse(answer)).toEqual({ id: 'M-01', state: 'open' })
})

// The controller corrects a lane item with id and state alone. Catches a change that reads an absent key as null and so
// clears the task and the note of the item that it corrects.
test('item_set with id and state fixed keeps the task and the note of M-01', async () => {
  const world = laneAt('stage: tasks\ntasks: {}\n')
  world.put(
    `${LANE}/ledger/open-items.yaml`,
    '- {id: M-01, task: 7, source: controller, title: Name the sort key, site: orders::sort_key, state: open, ' +
      'note: Ask the owner}\n',
  )
  await setLaneItem(world.ports(), PROJECT, CALL, { lane: 12, id: 'M-01', state: 'fixed' })
  expect(parse(await world.files.read(`${LANE}/ledger/open-items.yaml`))).toEqual([
    {
      id: 'M-01',
      task: 7,
      source: 'controller',
      title: 'Name the sort key',
      site: 'orders::sort_key',
      state: 'fixed',
      note: 'Ask the owner',
    },
  ])
})

// Catches a note read as a text that a blank leaves absent, which keeps the note that the description of item_set
// says a blank clears.
test('item_set with a blank note clears the note of M-01', async () => {
  const world = laneAt('stage: tasks\ntasks: {}\n')
  world.put(
    `${LANE}/ledger/open-items.yaml`,
    '- {id: M-01, task: 7, source: controller, title: Name the sort key, site: orders::sort_key, state: open, ' +
      'note: Ask the owner}\n',
  )
  await setLaneItem(world.ports(), PROJECT, CALL, { lane: 12, id: 'M-01', note: ' ' })
  expect(parse(await world.files.read(`${LANE}/ledger/open-items.yaml`))).toEqual([
    { id: 'M-01', task: 7, source: 'controller', title: 'Name the sort key', site: 'orders::sort_key', state: 'open' },
  ])
})

const PASS = '012/-/minor-pass/1'
const LANE_ITEMS = `${LANE}/ledger/open-items.yaml`
const PASS_REPORT = `${LANE}/reviews/minor-pass-1.md`
const M_01 = '- {id: M-01, source: review, title: Name the sort key, site: orders::sort_key, state: open, note: Ask Ann}\n'
const M_02 = '- {id: M-02, source: review, title: Sort by id too, site: orders::list, state: open}\n'
const M_03 = '- {id: M-03, source: review, title: Drop the old key, site: orders::legacy_key, state: open}\n'

/** Lane 012 at minor-pass with the started run 012/-/minor-pass/1 of the implementer and `items` as its lane items. */
function minorPass(items: string): World {
  const world = laneAt(
    `stage: minor-pass\ntasks: {}\ndispatches:\n  ${PASS}: {state: started, role: implementer, model: opus, brief: ${LANE}/b.md}\n`,
  )
  world.put(LANE_ITEMS, items)
  return world
}

/** The report of 012/-/minor-pass/1 that the main loop hands in, with `states` as its item_states. */
function passReport(status: string, states: readonly unknown[]): Record<string, unknown> {
  return { ref: PASS, attempt: 1, status, text: 'The pass is done.', item_states: states }
}

/** The reason of the refusal of `report`, which the main loop hands in for lane 012. */
async function refusedReason(world: World, report: Record<string, unknown>): Promise<string> {
  const refused = await submitReport(world.ports(), PROJECT, CALL, report).catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(Refusal)
  return (refused as Refusal).reason
}

// M-01 keeps a note on record, and its entry gives none. Catches states that do not reach the lane items, a note that
// the record drops, and a report that sets the items with no journal line.
test('the report of 012/-/minor-pass/1 sets M-01 to fixed and M-02 to declined with its note, and leaves M-03 open', async () => {
  const world = minorPass(`${M_01}${M_02}${M_03}`)
  const states = [{ id: 'M-01', state: 'fixed' }, { id: 'M-02', state: 'declined', note: 'The id ties no order' }]

  await submitReport(world.ports(), PROJECT, CALL, passReport('done-with-concerns', states))

  expect(parse(await world.files.read(LANE_ITEMS))).toEqual([
    { id: 'M-01', source: 'review', title: 'Name the sort key', site: 'orders::sort_key', state: 'fixed', note: 'Ask Ann' },
    { id: 'M-02', source: 'review', title: 'Sort by id too', site: 'orders::list', state: 'declined', note: 'The id ties no order' },
    { id: 'M-03', source: 'review', title: 'Drop the old key', site: 'orders::legacy_key', state: 'open' },
  ])
  const journal = parse(await world.files.read(`${LANE}/ledger/journal.yaml`)) as unknown[]
  expect(journal.slice(-3)).toMatchObject([
    { event: 'report', ref: PASS },
    { event: 'item', id: 'M-01', state: 'fixed' },
    { event: 'item', id: 'M-02', state: 'declined' },
  ])
})

// Catches a pass at done that declines an item or leaves one open, whose report the controller then reads nowhere so
// that nobody rules the decline, a check that runs behind the write of the report file, and a check that refuses each
// pass at done.
test('the report of 012/-/minor-pass/1 at done is refused while it declines M-02 and leaves M-03 open, and lands once it fixes all three', async () => {
  const world = minorPass(`${M_01}${M_02}${M_03}`)
  const states = [{ id: 'M-01', state: 'fixed' }, { id: 'M-02', state: 'declined', note: 'The id ties no order' }]

  const reason = await refusedReason(world, passReport('done', states))

  expect(reason).toContain('M-02')
  expect(reason).toContain('M-03')
  expect(await world.files.exists(PASS_REPORT)).toBe(false)
  expect(await world.files.read(LANE_ITEMS)).toBe(`${M_01}${M_02}${M_03}`)
  const fixed = [{ id: 'M-01', state: 'fixed' }, { id: 'M-02', state: 'fixed' }, { id: 'M-03', state: 'fixed' }]
  await submitReport(world.ports(), PROJECT, CALL, passReport('done', fixed))
  expect(await world.files.exists(PASS_REPORT)).toBe(true)
})

// Catches a decline on record without its reason, and a check that runs behind the write of the report file.
test('the report of 012/-/minor-pass/1 that declines M-02 with no note is refused and writes no report', async () => {
  const world = minorPass(M_02)
  expect(await refusedReason(world, passReport('done-with-concerns', [{ id: 'M-02', state: 'declined' }]))).toContain('M-02')
  expect(await world.files.exists(PASS_REPORT)).toBe(false)
  expect(await world.files.read(LANE_ITEMS)).toBe(M_02)
})

// Catches a check of the id alone, which writes over an item that is no longer open, and a check of the open items that
// runs behind the write of the report file.
test('the report of 012/-/minor-pass/1 that names M-01, which item_set declined, is refused', async () => {
  const declined = '- {id: M-01, source: review, title: Name the sort key, site: orders::sort_key, state: declined, note: No}\n'
  const world = minorPass(`${declined}${M_02}`)
  expect(await refusedReason(world, passReport('done', [{ id: 'M-01', state: 'fixed' }]))).toContain('M-01')
  expect(await world.files.read(LANE_ITEMS)).toBe(`${declined}${M_02}`)
  expect(await world.files.exists(PASS_REPORT)).toBe(false)
})

// Catches a run of another purpose that sets lane items.
test('the report of 012/07/implement/1 with item_states is refused', async () => {
  const world = laneAt(
    [
      'stage: tasks',
      'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
      'dispatches:',
      `  012/07/implement/1: {state: started, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md}`,
      '',
    ].join('\n'),
  )
  world.put(LANE_ITEMS, M_01)
  const report = { ...passReport('done', [{ id: 'M-01', state: 'fixed' }]), ref: '012/07/implement/1' }
  await expect(submitReport(world.ports(), PROJECT, CALL, report)).rejects.toThrow(Refusal)
  expect(await world.files.read(LANE_ITEMS)).toBe(M_01)
})

// The reading run drafts its rows from the text of a pull request, which parties outside the lane write. Catches a
// report that lets its finding through as a lane item, which lane_close then files as a register item, and a refusal of
// each report of the purpose.
test('the report of 012/-/triage-draft/1 at done with a minor finding is refused and adds no lane item, and the same report without the finding lands', async () => {
  const triage = '012/-/triage-draft/1'
  const world = laneAt(
    `stage: landing\ntasks: {}\ndispatches:\n  ${triage}: {state: started, role: host-reader, model: opus, brief: ${LANE}/b.md}\n`,
  )
  const report = { ref: triage, attempt: 1, status: 'done', text: 'R1 asks for a stable sort key at orders::sort_key.' }
  const finding = { severity: 'minor', title: 'Name the sort key', site: 'orders::sort_key', fix: 'Call it order_key' }

  await expect(submitReport(world.ports(), PROJECT, CALL, { ...report, findings: [finding] })).rejects.toThrow(Refusal)
  expect(await world.files.exists(LANE_ITEMS)).toBe(false)
  await submitReport(world.ports(), PROJECT, CALL, report)
  expect((await laneState(world, LANE)).dispatches[triage]?.state).toBe('ended')
})

// Catches a parse that trusts the schema of the adapter below its top level, so that an item reads filed with no
// register item and lane_close files it as no residual.
test('the report of 012/-/minor-pass/1 that gives M-01 the state filed is refused and leaves M-01 open', async () => {
  const world = minorPass(M_01)
  expect(await refusedReason(world, passReport('done', [{ id: 'M-01', state: 'filed' }]))).toContain('M-01')
  expect(await world.files.read(LANE_ITEMS)).toBe(M_01)
})

// The run fixed M-03 and typed its id as M-02. Catches a repeated id that hides the item the run meant, which then
// stays open and is filed as a residual.
test('the report of 012/-/minor-pass/1 that names M-02 twice is refused and leaves M-01, M-02 and M-03 open', async () => {
  const world = minorPass(`${M_01}${M_02}${M_03}`)
  const states = [{ id: 'M-01', state: 'fixed' }, { id: 'M-02', state: 'fixed' }, { id: 'M-02', state: 'fixed' }]
  expect(await refusedReason(world, passReport('done', states))).toContain('M-02')
  expect(await world.files.exists(PASS_REPORT)).toBe(false)
  expect(await world.files.read(LANE_ITEMS)).toBe(`${M_01}${M_02}${M_03}`)
})
