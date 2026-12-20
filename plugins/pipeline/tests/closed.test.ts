import { expect, test } from 'claude-code/testing'
import { closeLane, closeTask, recordCheck } from '../hooks/core/closes'
import { dispatch } from '../hooks/core/dispatch'
import { sendInbox } from '../hooks/core/inbox'
import { moveStage } from '../hooks/core/lanes'
import { checkPlan } from '../hooks/core/plan'
import type { Ports } from '../hooks/core/ports'
import { bind, type Project } from '../hooks/core/project'
import { splitHead } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import { setLaneItem, submitReport } from '../hooks/core/reports'
import { addRuling } from '../hooks/core/rulings'
import { decideSpawn, recordSpawn, releaseStart } from '../hooks/core/spawn'
import { apply, propose } from '../hooks/core/staffing'
import type { Check } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { lastJournalLine } from './support/journal'
import { behindLock } from './support/lock'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneState, laneStateText, scriptTrees, writeLane } from './support/records'

const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE = '/product/pipeline/lanes/012-batch-15-api'
const STATE = `${LANE}/ledger/state.yaml`
const READ = 'Dispatch 012/-/read/1. Read your brief at /product/brief.md and follow it.'
const IMPLEMENT_7 = `Dispatch 012/07/implement/1. Read your brief at ${LANE}/tasks/07/brief.md and follow it.`

/** Task 7 at `task7` with its commit, after the reports of its implementer and its reviewer. */
const reviewedState = (task7: string): string =>
  laneStateText(
    [
      'stage: a',
      `tasks: {7: {state: ${task7}, class: design, round: 0, commits: [9f1c2d3e4b5a]}}`,
      'dispatches:',
      `  012/07/implement/1: {state: ended, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, ` +
        `report: ${LANE}/tasks/07/report.md}`,
      `  012/07/review/1: {state: ended, role: reviewer, model: opus, brief: ${LANE}/scratch/briefs/review.md, ` +
        `report: ${LANE}/tasks/07/review.md}`,
      '',
    ].join('\n'),
  )
const APPROVED_STATE = reviewedState('approved')
const CLOSED_STATE = laneStateText(
  [
    'stage: a',
    'tasks: {7: {state: complete, class: design, round: 0, commits: []}}',
    'dispatches:',
    '  012/-/read/1: {state: prepared, role: reader, model: opus, brief: /product/brief.md}',
    'closed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T08:00Z}',
    '',
  ].join('\n'),
)
const OPEN_STATE = laneStateText(
  [
    'stage: a',
    'tasks: {7: {state: complete, class: design, round: 0, commits: []}}',
    'dispatches:',
    `  012/07/other/1: {state: started, role: implementer, model: opus, brief: ${LANE}/scratch/briefs/other.md, ` +
      'agent: i7}',
    '',
  ].join('\n'),
)

/** Lane 012 with no state file yet, the brief file of a read, and the session bound to lane 11. */
async function lane012(): Promise<{ world: World; ports: Ports }> {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: a, skill: s}\n  - {id: b, skill: s}\n')
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE}/plan.md`, '### Task 7: Sort\n')
  world.put('/product/brief.md', 'Read the order list.\n')
  const ports = world.ports()
  await bind(ports, CALL, PROJECT, { lane: 11 })
  return { world, ports }
}

// Catches a lane writer that changes or commits a lane after its close, and a prepared run that starts after it.
test('each lane writer refuses lane 012, which closed, and leaves its records as they were', async () => {
  const { world, ports } = await lane012()
  world.put(STATE, CLOSED_STATE)

  const refused = 'closed at 2026-11-17T08:00Z'
  await expect(moveStage(ports, PROJECT, CALL, { lane: 12, to: 'b' })).rejects.toThrow(refused)
  await expect(dispatch(ports, PROJECT, CALL, { lane: 12, purpose: 'read', brief: '/product/brief.md' })).rejects.toThrow(refused)
  await expect(closeTask(ports, PROJECT, CALL, { lane: 12, task: 7, outcome: 'complete' })).rejects.toThrow(refused)
  await expect(recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'gate', name: 'full', result: 'pass', command: 'make gate' })).rejects.toThrow(refused)
  await expect(setLaneItem(ports, PROJECT, CALL, { lane: 12, title: 'Name the key', site: 'orders::sort_key' })).rejects.toThrow(refused)
  await expect(addRuling(ports, PROJECT, CALL, { lane: 12, by: 'controller', text: 'Keep it', reason: 'r' })).rejects.toThrow(refused)
  await expect(checkPlan(ports, PROJECT, CALL, { lane: 12 })).rejects.toThrow(refused)
  await expect(propose(ports, PROJECT, CALL, { lane: 12 })).rejects.toThrow(refused)
  await expect(apply(ports, PROJECT, CALL, { lane: 12, option: 'product-default', words: 'go' })).rejects.toThrow(refused)
  await expect(sendInbox(ports, PROJECT, CALL, { to: 12, text: 'Rebase first.' })).rejects.toThrow(refused)
  await expect(submitReport(ports, PROJECT, CALL, { ref: '012/-/read/1', attempt: 1, status: 'done', text: 'Done.' })).rejects.toThrow(refused)
  const spawn = { subagentType: 'pipeline:reader', prompt: READ, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toEqual({
    deny: expect.stringContaining(refused),
  })
  await recordSpawn(ports, '/product', '012/-/read/1', 1, 'r1', 'opus')

  expect(await world.files.read(STATE)).toBe(CLOSED_STATE)
  expect(await world.files.list(`${LANE}/ledger`)).toEqual(['state.yaml'])
  expect(await world.store.get('run/r1')).toBeUndefined()
})

// Lane 012 is open, task 7 is complete with no commit, and 012/07/other/1 is a started run of the role implementer.
// Catches a late report that reopens a closed task or adds a commit to it that no close checked.
test('a done report of an other run of task 7 leaves the row of task 7 as it was and puts its commit into the journal line', async () => {
  const { world, ports } = await lane012()
  world.put(STATE, OPEN_STATE)

  await submitReport(ports, PROJECT, CALL, { ref: '012/07/other/1', attempt: 1, status: 'done', text: 'Done.', commits: ['9f1c2d3e4b5a'] })
  expect((await laneState(world, LANE)).tasks[7]).toEqual({ state: 'complete', class: 'design', round: 0, commits: [] })
  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'report', ref: '012/07/other/1', commits: ['9f1c2d3e4b5a'] })
})

/** The plan of lane012 passed plan_check, and task 7 has a prepared implementer. */
const PREPARED_7 = laneStateText(
  [
    'stage: a',
    // The SHA-256 of the plan.md of lane012.
    'plan_checked: 3ba58dd0422693e9a97e44daff555b477c5ce6802e84c7f8e79154baec6c5e8e',
    'tasks: {7: {state: running, class: design, round: 0, commits: []}}',
    'dispatches:',
    `  012/07/implement/1: {state: prepared, role: implementer, model: opus, brief: ${LANE}/tasks/07/brief.md, ` +
      'plan_digest: 3ba58dd0422693e9a97e44daff555b477c5ce6802e84c7f8e79154baec6c5e8e}',
    '',
  ].join('\n'),
)

// K-001 is a ruling for task 7. Catches a prepared run of a dropped task that can still start and that blocks the
// worktree for each other writer.
test('the spawn of the prepared implementer of task 7 is denied once task 7 is dropped', async () => {
  const { world, ports } = await lane012()
  world.put(STATE, PREPARED_7)
  world.put(`${LANE}/ledger/rulings.yaml`, '- {id: K-001, at: 2026-11-17T08:00Z, by: controller, task: 7, text: Drop it, reason: a}\n')

  await closeTask(ports, PROJECT, CALL, { lane: 12, task: 7, outcome: 'dropped', ruling: 'K-001' })

  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT_7, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toEqual({ deny: expect.stringContaining('No prepared dispatch') })
})

// The controller drops task 7 while the start of its implementer waits for the engine, and the engine then denies the
// start. Catches a release that sets the dispatch of the dropped task back to prepared, from which the next spawn
// starts its implementer, since task_close ends prepared runs alone.
test('a start of implement/1 that the engine denies after the drop of task 7 ends the dispatch, and its prompt is denied', async () => {
  const { world, ports } = await lane012()
  world.put(STATE, PREPARED_7)
  world.put(`${LANE}/ledger/rulings.yaml`, '- {id: K-001, at: 2026-11-17T08:00Z, by: controller, task: 7, text: Drop it, reason: a}\n')
  const spawn = { subagentType: 'pipeline:implementer', prompt: IMPLEMENT_7, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(ports, CALL, spawn)).toMatchObject({ ref: '012/07/implement/1', attempt: 1 })
  await closeTask(ports, PROJECT, CALL, { lane: 12, task: 7, outcome: 'dropped', ruling: 'K-001' })
  await releaseStart(ports, '/product', '012/07/implement/1', 1)
  expect(await decideSpawn(ports, CALL, spawn)).toEqual({ deny: expect.stringContaining('No prepared dispatch') })
})

// Another session records a failed run of the gate unit in lane 012 right after the close of task 7 releases the lock.
// Catches a close that checks the task in an earlier span of the lock than the one that writes the close, which writes
// over that run or after it.
test('closeTask of task 7 before a failed run of the gate unit that follows its lock leaves the run in the checks and last in the journal', async () => {
  const { world } = await lane012()
  world.put(`${LANE}/tasks/07/report.md`, '---\nstatus: done\n---\n')
  world.put(`${LANE}/tasks/07/review.md`, '---\nstatus: approved\n---\n')
  world.put(STATE, APPROVED_STATE)
  const fail: Check = { at: '2026-11-17T09:00Z', kind: 'gate', name: 'unit', result: 'fail' }
  const line = { event: 'check', kind: 'gate', name: 'unit', result: 'fail' }
  const ports = behindLock(world, () => writeLane(world, LANE, state => ({ ...state, checks: [fail] }), line))
  await closeTask(ports, PROJECT, CALL, { lane: 12, task: 7, outcome: 'complete' })
  expect((await laneState(world, LANE)).checks).toEqual([fail])
  expect(await lastJournalLine(world, LANE)).toMatchObject(line)
})

// The HEAD of /work/shop-api stands on a line that lacks 9f1c2d3e4b5a, the commit of task 7. Catches a complete close
// with no check of the commit, or with one that asks whether the clone holds it, after which the range of the lane
// lacks the work that the close records.
test('closeTask of task 7 refuses a complete close while the HEAD of /work/shop-api does not descend from its commit 9f1c2d3e4b5a, and leaves task 7 approved', async () => {
  const { world, ports } = await lane012()
  world.put(`${LANE}/tasks/07/report.md`, '---\nstatus: done\n---\n')
  world.put(`${LANE}/tasks/07/review.md`, '---\nstatus: approved\n---\n')
  world.put(STATE, APPROVED_STATE)
  const ancestor = ['git', '-C', '/work/shop-api', 'merge-base', '--is-ancestor', '9f1c2d3e4b5a', 'HEAD']
  world.script(ancestor, { exitCode: 1, stdout: '', stderr: '' })
  const close = closeTask(ports, PROJECT, CALL, { lane: 12, task: 7, outcome: 'complete' })
  await expect(close).rejects.toBeInstanceOf(Refusal)
  const task7 = { state: 'approved', class: 'design', round: 0, commits: ['9f1c2d3e4b5a'] }
  expect((await laneState(world, LANE)).tasks[7]).toEqual(task7)
})

const ITEMS = '/product/pipeline/register/items'
const R_0002 = [
  '---',
  'id: R-0002',
  'kind: defect',
  'state: assigned',
  'title: The order list jumps when it reloads',
  'origin: {by: controller, at: 2026-11-16T10:12Z, lane: null, words: null}',
  'target: {prep: null, lane: 12}',
  'history: []',
  '---',
  '',
  'The list jumps.',
  '',
].join('\n')
const R_0003 = [
  '---',
  'id: R-0003',
  'kind: defect',
  'state: assigned',
  'title: The totals round twice',
  'origin: {by: controller, at: 2026-11-16T10:20Z, lane: null, words: null}',
  'target: {prep: null, lane: 13}',
  'history: []',
  '---',
  '',
  'The invoice differs.',
  '',
].join('\n')

/** Lane 012 with no task, so that it closes with no gate, R-0002 assigned to lane 12 and R-0003 to lane 13. */
async function closableWithItems(): Promise<{ world: World; ports: Ports }> {
  const { world, ports } = await lane012()
  world.put(STATE, laneStateText('stage: b\ntasks: {}\n'))
  world.put(`${ITEMS}/R-0002.md`, R_0002)
  world.put(`${ITEMS}/R-0003.md`, R_0003)
  return { world, ports }
}

// Catches a close that leaves an item assigned to the lane that it closes, which then reads as taken by a lane that can
// take nothing and stays out of the open items that a collection reads.
test('lane_close of lane 012 opens R-0002, which no task delivered, with no target, and names it under opened', async () => {
  const { world, ports } = await closableWithItems()

  const answer = parse(await closeLane(ports, PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' }))

  expect(splitHead(await world.files.read(`${ITEMS}/R-0002.md`)).head).toMatchObject({
    state: 'open',
    target: { prep: null, lane: null },
    history: [{ state: 'open', note: expect.stringContaining('lane 012') }],
  })
  expect(answer).toMatchObject({ opened: ['R-0002'] })
})

// A hand edit of plan.md after its last pass turned the checks of the block of task 7 into a text. Catches a close that
// reads the broken block as no delivers and opens R-0002, which task 7 delivered, with the note that no task did.
test('lane_close of lane 012 whose complete task 7 holds checks as a text in its block refuses and leaves R-0002, which task 7 delivers, assigned to lane 12', async () => {
  const { world, ports } = await closableWithItems()
  world.put(
    STATE,
    laneStateText(
      [
        'stage: b',
        'tasks: {7: {state: complete, class: design, round: 0, commits: []}}',
        'checks:',
        '  - {at: 2026-11-17T08:30Z, kind: gate, name: full, result: pass, head: 9f1c2d3e4b5a, command: make gate}',
        '',
      ].join('\n'),
    ),
  )
  const block = ['task: 7', 'class: design', 'depends: []', 'delivers: [R-0002]', 'touches: []', 'checks: make test']
  world.put(`${LANE}/plan.md`, ['### Task 7: Sort', '', '```yaml', ...block, '```', ''].join('\n'))
  scriptTrees(world, '/work/shop-api', { '9f1c2d3e4b5a': 'T1' })

  await expect(closeLane(ports, PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' })).rejects.toThrow('Task 7:')
  expect(await world.files.read(`${ITEMS}/R-0002.md`)).toBe(R_0002)
})

// Catches a close that opens each assigned item of the register, whatever lane it is assigned to.
test('lane_close of lane 012 leaves R-0003 of lane 13 assigned', async () => {
  const { world, ports } = await closableWithItems()

  await closeLane(ports, PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' })

  expect(await world.files.read(`${ITEMS}/R-0003.md`)).toBe(R_0003)
})

// The close writes the index from the heads in hand. Catches an index that leaves out the item that the close filed
// from an open lane item.
test('lane_close of lane 012 lists R-0004, which it filed from the open lane item M-01, in the index', async () => {
  const { world, ports } = await closableWithItems()
  world.put(
    `${LANE}/ledger/open-items.yaml`,
    '- {id: M-01, source: controller, title: Name the sort key, site: orders::sort_key, state: open}\n',
  )

  await closeLane(ports, PROJECT, CALL, { lane: 12, landed: '9f1c2d3e4b5a' })

  expect(await world.files.read('/product/pipeline/register/INDEX.md')).toContain('| R-0004 | open |')
})
