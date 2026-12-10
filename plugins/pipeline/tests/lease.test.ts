import { expect, test } from 'claude-code/testing'
import { closeLane } from '../hooks/core/closes'
import { moveStage, openLane } from '../hooks/core/lanes'
import type { Ports, Ran } from '../hooks/core/ports'
import { bind, boundOf, type Project } from '../hooks/core/project'
import { ledgerOfCall, releaseLeases, useProduct } from '../hooks/core/selection'
import { decideSpawn, recordSpawn, releaseStart } from '../hooks/core/spawn'
import { bandOf, statusText } from '../hooks/core/status'
import { TOOLS, type ToolDef } from '../hooks/core/tools'
import { recordTurn } from '../hooks/core/usage'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { lastJournalLine } from './support/journal'
import { whileWaiting } from './support/lock'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneState, laneStateText, writeLane } from './support/records'

const LANE = '/product/pipeline/lanes/012-batch-15-api'
const PROJECT: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
const SESSION_1 = { sessionId: 'session-1', cwd: '/product' }
const SESSION_2 = { sessionId: 'session-2', cwd: '/product' }
const FREE = 'stage: a\ntasks: {}\ndispatches: {}\nusage: {}\ninbox_seen: []\n'

/** Lane 012 at the stage a of the stages a and b, over one world whose two processes share its files and its store. */
function lane012(state = FREE): { world: World; one: Ports; two: Ports } {
  const world = new World(Date.parse('2026-11-17T09:00Z'))
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: a, skill: s}\n  - {id: b, skill: s}\n')
  world.put(
    `${LANE}/lane.yaml`,
    'lane: 12\nname: batch-15-api\nkind: plan\nprep: null\ncode: api\nbase: 7652c3e\nworktree: /work/shop-api\n',
  )
  world.put(`${LANE}/ledger/state.yaml`, laneStateText(state))
  return { world, one: world.ports(), two: { ...world.ports(), process: 'process-2' } }
}

// Catches a second process whose call writes a lane that the first one holds, so that the lane runs on the decisions of
// two controllers.
test('lane_stage of process-2 on lane 012, which session-1 of process-1 holds, is refused with session-1 and the time of its last call named, and the stage stays a', async () => {
  const { world, one, two } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.now += 60_000
  const move = moveStage(two, PROJECT, SESSION_2, { lane: 12, to: 'b' })
  await expect(move).rejects.toThrow('session-1')
  await expect(move).rejects.toThrow('2026-11-17T09:00Z')
  expect((await laneState(world, LANE)).stage).toBe('a')
})

// A /clear gives process-1 a new session id. Catches a lease decided by the session id, which the clear would lose.
test('lane_stage of session-2 of process-1 after a /clear moves lane 012, which session-1 of the same process took, and names session-2 as the holder', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await moveStage(one, PROJECT, SESSION_2, { lane: 12, to: 'b' })
  const state = await laneState(world, LANE)
  expect(state.stage).toBe('b')
  expect(state.lease?.session).toBe('session-2')
})

// session-2 is the session of process-1 after a /clear, and a take of the holding session gets a take result again.
// Catches a list keyed on a new process, a list at each status and a list at each take.
test('the first status of session-2 of process-1 after session-1 holds the resume commands of api, and its second status and its take hold none', async () => {
  const { world, one } = lane012()
  const api = { name: 'api', path: '/work/shop-api', branch: 'main', worktrees: '/work/shop-api.worktrees', setup: [], resume: ['make index'] }
  const project: Project = { ...PROJECT, profile: { ...PROFILE, code: [api] } }
  world.put('/product/pipeline/project.yaml', print(project.profile))
  await statusText(one, project, SESSION_1, { lane: 12 })
  expect(parse(await statusText(one, project, SESSION_2, { lane: 12 }))).toMatchObject({ resume: ['make index'] })
  expect(parse(await statusText(one, project, SESSION_2, { lane: 12 }))).not.toHaveProperty('resume')
  expect(parse(await statusText(one, project, SESSION_2, { lane: 12, take: true }))).not.toHaveProperty('resume')
})

// Catches a status that hands the resume commands to a session that only looks at the lane, which would run them in the
// worktree where the agent of the holder works.
test('status of lane 12 from session-2 of process-2 without take holds no resume commands of api while process-1 holds the lane', async () => {
  const { world, one, two } = lane012()
  const api = { name: 'api', path: '/work/shop-api', branch: 'main', worktrees: '/work/shop-api.worktrees', setup: [], resume: ['make index'] }
  const project: Project = { ...PROJECT, profile: { ...PROFILE, code: [api] } }
  world.put('/product/pipeline/project.yaml', print(project.profile))
  await statusText(one, project, SESSION_1, { lane: 12 })
  expect(parse(await statusText(two, project, SESSION_2, { lane: 12 }))).not.toHaveProperty('resume')
})

// process-1 crashed holding lane 012, so no end of its session released the lease. Catches a lease that no call can
// move, and a move that leaves no mark for the owner.
test('status of lane 12 with take moves the lease from session-1 of process-1 to session-2 of process-2 with a journal line for the eye, and lane_stage of process-2 then passes', async () => {
  const { world, one, two } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await statusText(two, PROJECT, SESSION_2, { lane: 12, take: true })
  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'lease', from: 'session-1', eye: true })
  await moveStage(two, PROJECT, SESSION_2, { lane: 12, to: 'b' })
  expect((await laneState(world, LANE)).stage).toBe('b')
})

// Catches a status from a process that does not hold the lane that takes up the new notes of the lane, which the holder
// then never sees, or that binds its session, whose turns would then count in the lane.
test('status of lane 12 from process-2 leaves the new note of lane 012 unseen and binds session-2 to nothing', async () => {
  const { world, one, two } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put(`${LANE}/ledger/inbox/2026-11-17T0900Z-011.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 11}, text: Rebase}\n')
  await statusText(two, PROJECT, SESSION_2, { lane: 12 })
  expect((await laneState(world, LANE)).inbox_seen).toEqual([])
  expect(await boundOf(two, SESSION_2, PROJECT)).toBeUndefined()
})

// session-1 stays bound to lane 012 after process-2 took the lane. Catches a turn of the main loop that counts in a
// lane whose controller is another process, so that the use of the lane holds the turns of two controllers.
test('a turn of the main loop of session-1 of process-1 counts nothing in lane 012 once process-2 holds it', async () => {
  const { world, one, two } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await statusText(two, PROJECT, SESSION_2, { lane: 12, take: true })
  const usage = {
    input_tokens: 4,
    output_tokens: 563,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
    model: 'claude-opus-5-5',
  }
  await recordTurn(one, PROJECT, SESSION_1, { durationMs: 1000, reason: 'answer', usage })
  expect((await laneState(world, LANE)).usage).toEqual({})
})

// session-1 talks with the owner for an hour and writes lane 012 with its turns alone. Catches a lease whose time stays
// at the last call, which an owner who weighs a take reads as a holder that ended.
test('a turn of the main loop of session-1 of process-1, which holds lane 012, moves the time of its lease to 10:00', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.now = Date.parse('2026-11-17T10:00Z')
  await recordTurn(one, PROJECT, SESSION_1, { durationMs: 1000, reason: 'answer' })
  expect((await laneState(world, LANE)).lease?.at).toBe('2026-11-17T10:00Z')
})

// Catches a close that clears the lease, after which the turn of the main loop that closed the lane finds no holder and
// counts nowhere.
test('lane_close of lane 012 keeps the lease of session-1', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await closeLane(one, PROJECT, SESSION_1, { lane: 12, landed: '9f1c2d3e4b5a' })
  expect((await laneState(world, LANE)).lease).toMatchObject({ session: 'session-1', token: 'process-1' })
})

// Catches a close that leaves the binding of its session on another lane, after which the turn of the close counts
// there.
test('lane_close of lane 012 by session-1 bound to lane 13 leaves session-1 bound to lane 12', async () => {
  const { one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await bind(one, SESSION_1, PROJECT, { lane: 13 })
  await closeLane(one, PROJECT, SESSION_1, { lane: 12, landed: '9f1c2d3e4b5a' })
  expect(await boundOf(one, SESSION_1, PROJECT)).toEqual({ lane: 12 })
})

// Catches a spawn from the process that lost the lane, which starts a run that the controller of the lane does not
// know of.
test('the spawn of the prepared read/1 of lane 012 is denied in process-1 while session-2 of process-2 holds the lane', async () => {
  const held = [
    'stage: a',
    'tasks: {}',
    'dispatches:',
    '  012/-/read/1: {state: prepared, role: reader, model: opus, brief: pipeline/b.md}',
    'lease: {session: session-2, token: process-2, at: 2026-11-17T09:00Z}',
    '',
  ].join('\n')
  const { one } = lane012(held)
  const prompt = 'Dispatch 012/-/read/1. Read your brief at /product/pipeline/b.md and follow it.'
  const spawn = { subagentType: 'pipeline:reader', prompt, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(one, SESSION_1, spawn)).toEqual({ deny: expect.stringContaining('session-2') })
})

const READ_PREPARED = FREE.replace(
  'dispatches: {}',
  'dispatches: {012/-/read/1: {state: prepared, role: reader, model: opus, brief: pipeline/b.md}}',
)
const READ_PROMPT = 'Dispatch 012/-/read/1. Read your brief at /product/pipeline/b.md and follow it.'

// Catches a take of a role agent, which moves the lane to the process of a late run, and a take on a closed lane, which
// writes a lease after the lane's last commit.
test('status of lane 12 with take is refused from the agent a1 and on the closed lane 012, and neither writes the state', async () => {
  const { world, two } = lane012()
  await expect(statusText(two, PROJECT, { ...SESSION_2, agentId: 'a1' }, { lane: 12, take: true })).rejects.toThrow('role agent')
  expect((await laneState(world, LANE)).lease).toBeUndefined()
  const closed = laneStateText(`${FREE}closed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T08:00Z}\n`)
  world.put(`${LANE}/ledger/state.yaml`, closed)
  await expect(statusText(two, PROJECT, SESSION_2, { lane: 12, take: true })).rejects.toThrow('closed')
  expect(await world.files.read(`${LANE}/ledger/state.yaml`)).toBe(closed)
})

// A session of a new process spawns the run that a release left prepared on the free lane 012. Catches a claim that
// writes the start of the run and no lease, so that process-2 takes the lane while the run starts.
test('the spawn of the prepared read/1 of the free lane 012 takes its lease for session-1, and lane_stage of process-2 is then refused', async () => {
  const { world, one, two } = lane012(READ_PREPARED)
  const spawn = { subagentType: 'pipeline:reader', prompt: READ_PROMPT, parentModel: 'claude-opus-5-5' }
  expect(await decideSpawn(one, SESSION_1, spawn)).toMatchObject({ ref: '012/-/read/1' })
  await expect(moveStage(two, PROJECT, SESSION_2, { lane: 12, to: 'b' })).rejects.toThrow('session-1')
  expect((await laneState(world, LANE)).stage).toBe('a')
})

// Catches a lease that lane_open or a take writes into the state alone, and a project_use that writes the process key
// without its leases, so that the end of the session leaves those lanes held for take.
test('the release of process-1 frees lane 013 that its lane_open took and lane 012 that its take moved, after its project_use of /product', async () => {
  const { world, one, two } = lane012()
  const web = { name: 'web', path: '/work/shop-web', branch: 'main', worktrees: '/work/shop-web.worktrees', setup: [], resume: [] }
  const project: Project = { ...PROJECT, profile: { ...PROFILE, code: [web] } }
  world.put('/product/pipeline/project.yaml', print(project.profile))
  world.script(['git', '-C', '/work/shop-web', 'rev-parse', '--show-toplevel'], { exitCode: 0, stdout: '/work/shop-web\n', stderr: '' })
  await openLane(one, project, SESSION_1, { name: 'batch-15-web', kind: 'plan', code: 'web', worktree: '/work/shop-web', base: '7652c3e' })
  await statusText(two, PROJECT, SESSION_2, { lane: 12 })
  await statusText(one, PROJECT, SESSION_1, { lane: 12, take: true })
  await useProduct(one, SESSION_1, { product: '/product' })
  await releaseLeases(one, false, Infinity)
  expect((await laneState(world, LANE)).lease).toBeUndefined()
  expect((await laneState(world, '/product/pipeline/lanes/013-batch-15-web')).lease).toBeUndefined()
})

// A landing can change the form of the profile while a session that loaded the module before it holds a lane. Catches a
// release that resolves the checked project, which refuses the profile, so that the lane waits for a take.
test('the end of the session of process-1 releases the lease of lane 012 while project.yaml holds a key that checkProfile refuses', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, owner_note: 'x' }))
  await releaseLeases(one, false, world.now + 60_000)
  expect((await laneState(world, LANE)).lease).toBeUndefined()
})

/**
 * Ports over `world` whose host fails each call after the one that makes the lock of /product, as the engine aborts
 * each call of the end of a session once its bound passed.
 */
function cutAtLock(world: World): Ports {
  const ports = world.ports()
  let isCut = false
  return {
    ...ports,
    host: {
      run: async (argv, cwd) => {
        if (isCut) throw new Error('The engine aborted the call at the bound of the session end.')
        const ran = await ports.host.run(argv, cwd)
        if (argv[0] === 'mkdir' && argv[1] === '/product/.git/pipeline.lock' && ran.exitCode === 0) isCut = true
        return ran
      },
    },
  }
}

// 100 ms is below the time that one span of the lock takes, and the bound cuts a span that starts. Catches a release
// that starts a span it cannot finish, which leaves the lock folder to the other sessions of the product for 120
// seconds, and a check of the time inside the span, after the lock is made.
test('the release of process-1 makes no lock and leaves the lease of lane 012 when the time left is below the margin', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await expect(releaseLeases(cutAtLock(world), false, world.now + 100)).rejects.toThrow('lane 012')
  expect(await world.files.exists('/product/.git/pipeline.lock')).toBe(false)
  expect((await laneState(world, LANE)).lease?.session).toBe('session-1')
})

// The release starts with 600 ms left, and another session frees the lock of /product after the first wait of 250 ms,
// which leaves 350 ms for a span that needs 500. Catches a wait for the lock that ignores the margin before the
// deadline, so that the release makes the lock in a span that the bound cuts.
test('the release of process-1 makes no lock that another session frees with less than the margin left, and lane 012 keeps its lease', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  const ports = { ...cutAtLock(world), clock: whileWaiting(world, () => undefined).clock }
  await expect(releaseLeases(ports, false, world.now + 600)).rejects.toThrow('lane 012')
  expect(await world.files.exists('/product/.git/pipeline.lock')).toBe(false)
  expect((await laneState(world, LANE)).lease?.session).toBe('session-1')
})

// process-1 ended between the claim of read/1 and the record of its start. Catches a release that frees the lane and
// leaves the claim starting, which a take of the free lane does not set back and which holds back each move of the
// lane, and a release that sets it back with no mark for the owner.
test('the release of process-1 sets read/1 of lane 012, which process-1 claimed and did not start, back to prepared', async () => {
  const { world, one } = lane012(READ_PREPARED)
  const spawn = { subagentType: 'pipeline:reader', prompt: READ_PROMPT, parentModel: 'claude-opus-5-5' }
  await decideSpawn(one, SESSION_1, spawn)
  await releaseLeases(one, false, Infinity)
  expect((await laneState(world, LANE)).dispatches['012/-/read/1']?.state).toBe('prepared')
  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'start-release', refs: ['012/-/read/1'], eye: true })
})

// Catches a fault of one lane that ends the span of its product, so that lane 013 after it stays held for take.
test('a release whose state write of lane 012 fails still frees lane 013 in the same span', async () => {
  const { world, one } = lane012()
  const lane13 = '/product/pipeline/lanes/013-batch-15-web'
  world.put(
    `${lane13}/lane.yaml`,
    'lane: 13\nname: batch-15-web\nkind: plan\nprep: null\ncode: web\nbase: 7652c3e\nworktree: /work/shop-web\n',
  )
  world.put(`${lane13}/ledger/state.yaml`, laneStateText(FREE))
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await statusText(one, PROJECT, SESSION_1, { lane: 13 })
  const failing: Ports = {
    ...one,
    files: {
      ...one.files,
      write: async (path, text) => {
        if (path.startsWith(`${LANE}/ledger/state.yaml`)) throw new Error('EACCES: permission denied')
        await one.files.write(path, text)
      },
    },
  }
  await expect(releaseLeases(failing, false, Infinity)).rejects.toThrow('EACCES')
  expect((await laneState(world, lane13)).lease).toBeUndefined()
})

// session-1 ends by a resume while the engine starts the agent of read/1 for process-1, which goes on. Catches a resume
// that sets the claim of its own process back to prepared, so that the record of the start finds no claim and the
// controller spawns read/1 a second time.
test('a resume leaves 012/-/read/1, which process-1 claimed, starting and lane 012 held by process-1', async () => {
  const { world, one } = lane012(READ_PREPARED)
  const spawn = { subagentType: 'pipeline:reader', prompt: READ_PROMPT, parentModel: 'claude-opus-5-5' }
  await decideSpawn(one, SESSION_1, spawn)
  await releaseLeases(one, true, Infinity)
  const state = await laneState(world, LANE)
  expect(state.dispatches['012/-/read/1']?.state).toBe('starting')
  expect(state.lease?.token).toBe('process-1')
})

/**
 * A lane_open of lane 013 by `ports` whose commit fails once the lease of lane 013 is noted in the key of the process,
 * so /product holds no lane 013.
 */
async function failedLaneOpen(world: World, ports: Ports): Promise<void> {
  const web = { name: 'web', path: '/work/shop-web', branch: 'main', worktrees: '/work/shop-web.worktrees', setup: [], resume: [] }
  const project: Project = { ...PROJECT, profile: { ...PROFILE, code: [web] } }
  world.put('/product/pipeline/project.yaml', print(project.profile))
  world.script(['git', '-C', '/work/shop-web', 'rev-parse', '--show-toplevel'], { exitCode: 0, stdout: '/work/shop-web\n', stderr: '' })
  const GIT = ['git', '-C', '/product', '--literal-pathspecs']
  world.script([...GIT, 'status'], { exitCode: 0, stdout: 'A  pipeline/lanes/013-batch-15-web/lane.yaml\n', stderr: '' })
  world.script([...GIT, 'commit'], { exitCode: 1, stdout: '', stderr: 'error: cannot run ssh-keygen\n' })
  const open = { name: 'batch-15-web', kind: 'plan', code: 'web', worktree: '/work/shop-web', base: '7652c3e' }
  await expect(openLane(ports, project, SESSION_1, open)).rejects.toThrow('ssh-keygen')
}

// Catches a switch that reads the state of each noted lane and refuses on a lane that the product lacks until the
// process ends.
test('project_use of /other passes after a lane_open of process-1 whose commit failed', async () => {
  const { world, one } = lane012()
  productAt(world, '/other')
  world.put('/other/pipeline/project.yaml', print(PROFILE))
  await failedLaneOpen(world, one)
  expect(parse(await useProduct(one, SESSION_1, { product: '/other' }))).toMatchObject({ product: '/other' })
})

// The owner merges in /product when session-1 of process-1 ends by a resume, and the merge is over when the process
// exits. Catches a resume that drops the note of each lane, released or not, so that the release at the exit of the
// process never visits lane 012 and the lane waits for a take.
test('a resume whose release of lane 012 a merge in /product refuses keeps the note of lane 012 in the key of process-1', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put('/product/.git/MERGE_HEAD', '9f1c2d3e4b5a\n')
  await expect(releaseLeases(one, true, Infinity)).rejects.toThrow('in a merge')
  await world.host.run(['rm', '/product/.git/MERGE_HEAD'])
  await releaseLeases(one, false, Infinity)
  expect((await laneState(world, LANE)).lease).toBeUndefined()
})

// Catches a release that looks each noted lane up and fails on lane 013, which the product lacks, so that the end of
// each session of the process reports a lease that stays.
test('the end of process-1 after a lane_open whose commit failed ends with no fault', async () => {
  const { world, one } = lane012()
  await failedLaneOpen(world, one)
  await expect(releaseLeases(one, false, Infinity)).resolves.toBeUndefined()
})

// Catches a build of the band that looks each noted lane up with laneOf, which fails on lane 013, so that the row shows
// the fault line until the process ends.
test('the band of process-1, which holds lane 012, lists lane 012 alone after its lane_open of lane 013 failed at the commit', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await failedLaneOpen(world, one)
  expect((await bandOf(one))?.lanes.map(line => line.lane)).toEqual([12])
})

// process-1 holds lane 012, whose read/1 is prepared, and a /clear gave it session-2, which no binding names. Catches a
// switch that checks the binding of the session alone and leaves the prepared run of a lane that the process holds.
test('project_use of /other from session-2 of process-1 is refused while lane 012, which process-1 holds, holds the prepared run 012/-/read/1', async () => {
  const { world, one } = lane012(READ_PREPARED)
  productAt(world, '/other')
  world.put('/other/pipeline/project.yaml', print(PROFILE))
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await expect(useProduct(one, SESSION_2, { product: '/other' })).rejects.toThrow('012/-/read/1')
})

// process-1 crashed between the claim of read/1 and the start of its agent, so read/1 stays starting. Catches a take
// that leaves the claim of the crashed process, which no spawn passes and which holds back each move of the lane.
test('status of lane 12 with take from process-2 sets read/1, which process-1 claimed and never started, back to prepared, with a journal line for the eye', async () => {
  const { world, one, two } = lane012(READ_PREPARED)
  const spawn = { subagentType: 'pipeline:reader', prompt: READ_PROMPT, parentModel: 'claude-opus-5-5' }
  await decideSpawn(one, SESSION_1, spawn)
  await statusText(two, PROJECT, SESSION_2, { lane: 12, take: true })
  expect((await laneState(world, LANE)).dispatches['012/-/read/1']?.state).toBe('prepared')
  expect(await lastJournalLine(world, LANE)).toMatchObject({ event: 'start-release', refs: ['012/-/read/1'], eye: true })
})

/**
 * Lane 012 after process-1 claimed read/1, and process-2 took the lane on a mistaken word of the owner and claimed
 * read/1 again at the same attempt, while the engine still starts the agent of process-1.
 */
async function claimedAgain(): Promise<{ world: World; one: Ports }> {
  const { world, one, two } = lane012(READ_PREPARED)
  const spawn = { subagentType: 'pipeline:reader', prompt: READ_PROMPT, parentModel: 'claude-opus-5-5' }
  await decideSpawn(one, SESSION_1, spawn)
  await statusText(two, PROJECT, SESSION_2, { lane: 12, take: true })
  await decideSpawn(two, SESSION_2, spawn)
  return { world, one }
}

// Catches a late record of process-1 that writes its agent onto the claim of process-2, whose own record then finds no
// claim, so the records name the agent of the process that lost the lane.
test('a record of the start of process-1 after process-2 took lane 012 and claimed 012/-/read/1 again leaves the claim of process-2', async () => {
  const { world, one } = await claimedAgain()
  expect(await recordSpawn(one, '/product', '012/-/read/1', 1, 'a1', 'opus')).toBeUndefined()
  expect((await laneState(world, LANE)).dispatches['012/-/read/1']).toEqual({
    state: 'starting',
    role: 'reader',
    model: 'opus',
    brief: 'pipeline/b.md',
  })
})

// The engine denies the start of process-1 after that take. Catches a late release of process-1 that sets the claim of
// process-2 back to prepared while its agent starts, so a second spawn of read/1 passes.
test('a release of the start of process-1 after that take leaves 012/-/read/1 starting for process-2', async () => {
  const { world, one } = await claimedAgain()
  await releaseStart(one, '/product', '012/-/read/1', 1)
  expect((await laneState(world, LANE)).dispatches['012/-/read/1']?.state).toBe('starting')
})

// The owner merges in /product while session-1 of process-1 controls lane 012. Catches a status of the holder that
// writes its lease again at each call, which the merge refuses, so the controller cannot look at its own lane.
test('status of lane 12 from session-1 of process-1, which holds the lane, answers with its lease as yours while /product holds MERGE_HEAD', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put('/product/.git/MERGE_HEAD', '9f1c2d3e4b5a\n')
  const answer = parse(await statusText(one, PROJECT, SESSION_1, { lane: 12 }))
  expect(answer).toMatchObject({ lease: { session: 'session-1', yours: true } })
})

// The owner merges in /product while session-1 of process-1 controls lane 012, and lane 011 sends a note. Catches a
// status that writes the state and a journal line into the checkout that the owner merges, with no check of the
// checkout or with a check that skips the write of the notes.
test('a status of the holder of lane 012 with a new inbox note is refused while /product holds MERGE_HEAD, and the note stays unseen', async () => {
  const { world, one } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put('/product/.git/MERGE_HEAD', '9f1c2d3e4b5a\n')
  world.put(`${LANE}/ledger/inbox/2026-11-17T0900Z-011.yaml`, '{at: 2026-11-17T09:00Z, from: {lane: 11}, text: Rebase}\n')
  await expect(statusText(one, PROJECT, SESSION_1, { lane: 12 })).rejects.toThrow('in a merge')
  expect((await laneState(world, LANE)).inbox_seen).toEqual([])
})

// The owner merges in /product while process-2 looks at lane 012, which process-1 holds. Catches a status that checks
// the checkout before it knows that the call writes nothing, and so refuses a look during the merge.
test('status of lane 12 from process-2 answers while /product holds MERGE_HEAD and process-1 holds the lane', async () => {
  const { world, one, two } = lane012()
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put('/product/.git/MERGE_HEAD', '9f1c2d3e4b5a\n')
  expect(parse(await statusText(two, PROJECT, SESSION_2, { lane: 12 }))).toMatchObject({ lane: 12, stage: 'a' })
})

// The owner selects /product through its linked worktree /work/product-wt on the branch notes, and removes that worktree
// later. Catches a selection that keeps the path of the input, after which each call of the process refuses that the
// selected product holds no profile now.
test('project_use with a linked worktree of the product repository keeps working after that worktree is removed', async () => {
  const { world, one } = lane012()
  const worktree = '/work/product-wt'
  let isRemoved = false
  world.script(['git', '-C', worktree], argv => {
    if (isRemoved) return { exitCode: 128, stdout: '', stderr: `fatal: cannot change to '${worktree}'\n` }
    if (argv.includes('worktree')) {
      const listed = `worktree /product\nHEAD 7652c3e\nbranch refs/heads/main\n\nworktree ${worktree}\nHEAD 7652c3e\nbranch refs/heads/notes\n\n`
      return { exitCode: 0, stdout: listed, stderr: '' }
    }
    return { exitCode: 0, stdout: '/product/.git\n', stderr: '' }
  })
  const call = { sessionId: 'session-1', cwd: '/work' }
  await useProduct(one, call, { product: worktree })
  isRemoved = true
  expect((await ledgerOfCall(one, call)).product).toBe('/product')
})

const LANE_13 = '/product/pipeline/lanes/013-batch-15-web'
const LANE_5 = '/other/pipeline/lanes/005-batch-16-docs'
/** session-1 of process-1 after it changed its folder to the checkout of /other. */
const IN_OTHER = { sessionId: 'session-1', cwd: '/other' }
const STATUS = TOOLS.find(tool => tool.name === 'status') as ToolDef

/** Puts lane 013 of /product with `state`. */
function lane013(world: World, state = FREE): void {
  world.put(
    `${LANE_13}/lane.yaml`,
    'lane: 13\nname: batch-15-web\nkind: plan\nprep: null\ncode: web\nbase: 7652c3e\nworktree: /work/shop-web\n',
  )
  world.put(`${LANE_13}/ledger/state.yaml`, laneStateText(state))
}

/** Puts the product /other beside /product, with its free lane 5. */
function otherAt(world: World): void {
  productAt(world, '/other')
  world.put('/other/pipeline/project.yaml', print(PROFILE))
  world.put(
    `${LANE_5}/lane.yaml`,
    'lane: 5\nname: batch-16-docs\nkind: plan\nprep: null\ncode: docs\nbase: 7652c3e\nworktree: /work/other-docs\n',
  )
  world.put(`${LANE_5}/ledger/state.yaml`, laneStateText(FREE))
}

// Catches a switch that keeps the leases of the product that the process leaves, so that its lanes wait for a take.
test('project_use of /other answers lanes 12 and 13 of /product as released, and lane_stage of process-2 on lane 012 then passes', async () => {
  const { world, one, two } = lane012()
  lane013(world)
  otherAt(world)
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await statusText(one, PROJECT, SESSION_1, { lane: 13 })
  const answer = parse(await useProduct(one, SESSION_1, { product: '/other' }))
  expect(answer).toMatchObject({ released: [{ product: '/product', lanes: [12, 13] }] })
  await moveStage(two, PROJECT, SESSION_2, { lane: 12, to: 'b' })
  expect((await laneState(world, LANE)).stage).toBe('b')
})

// Catches a switch that releases each lane before it checks the next one, so that a refused switch leaves lane 012 free
// while its session works on.
test('project_use of /other from /other is refused with 013/-/read/1 named while lane 013, which process-1 holds, holds that prepared run, and lane 012 keeps its lease', async () => {
  const { world, one } = lane012()
  const read13 = '{013/-/read/1: {state: prepared, role: reader, model: opus, brief: pipeline/b.md}}'
  lane013(world, FREE.replace('dispatches: {}', `dispatches: ${read13}`))
  otherAt(world)
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await statusText(one, PROJECT, SESSION_1, { lane: 13 })
  await expect(useProduct(one, IN_OTHER, { product: '/other' })).rejects.toThrow('013/-/read/1')
  expect((await laneState(world, LANE)).lease?.token).toBe('process-1')
})

// process-1 selected no product, so /other is its product before the switch and the one that it selects. Catches a
// release that runs only where the product before the switch is another than the selected one.
test('project_use of /other from /other releases lane 012 of /product, which process-1 holds with no selection', async () => {
  const { world, one } = lane012()
  otherAt(world)
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await useProduct(one, IN_OTHER, { product: '/other' })
  expect((await laneState(world, LANE)).lease).toBeUndefined()
})

// process-1 selected no product, so /other is the product before the switch, and /product, which the session leaves,
// takes the span of the release of lane 012. Catches a check of the binding in the product before the switch alone,
// after which a spawn of the prepared run of the prep looks for it in /other, and a switch that keeps the binding to
// the prep of /product, whose lane it released, so that a session resumed in a new process reads the binding there.
test('project_use of /other from /other is refused with batch-15/-/collect/1 named while session-1 is bound to the prep batch-15 of /product, which holds that prepared run, and lane 012 keeps its lease, and the switch drops the binding once the run ended', async () => {
  const { world, one } = lane012()
  otherAt(world)
  const collect = (state: string): string =>
    'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n' +
    `dispatches: {batch-15/-/collect/1: {state: ${state}, role: reader, model: opus, brief: /product/b.md}}\n`
  world.put('/product/pipeline/preps/batch-15/prep.yaml', collect('prepared'))
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await bind(one, SESSION_1, PROJECT, { prep: 'batch-15' })
  await expect(useProduct(one, IN_OTHER, { product: '/other' })).rejects.toThrow('batch-15/-/collect/1')
  expect((await laneState(world, LANE)).lease?.token).toBe('process-1')
  world.put('/product/pipeline/preps/batch-15/prep.yaml', collect('ended'))
  await useProduct(one, IN_OTHER, { product: '/other' })
  expect(await boundOf(one, IN_OTHER, PROJECT)).toBeUndefined()
})

// The folder of the session moved into /other with no selection. Catches a lease in a second product, so that the
// process holds the lanes of two products.
test('status of the free lane 5 of /other from /other is refused with project_use and /other named while process-1 holds lane 012 of /product, and passes after project_use of /other', async () => {
  const { world, one } = lane012()
  otherAt(world)
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  const refused = STATUS.run(one, IN_OTHER, { lane: 5 })
  await expect(refused).rejects.toThrow('project_use')
  await expect(refused).rejects.toThrow('/other')
  expect((await laneState(world, LANE_5)).lease).toBeUndefined()
  await useProduct(one, IN_OTHER, { product: '/other' })
  expect(parse(await STATUS.run(one, IN_OTHER, { lane: 5 }))).toMatchObject({ lane: 5, lease: { yours: true } })
})

// Catches a close that drops the note of the last lane and keeps its product in the key of the process, so that a lease
// in another product is refused while the process holds no lane.
test('status of the free lane 5 of /other from /other passes after lane_close of lane 012, the one lane of /product that process-1 held', async () => {
  const { world, one } = lane012()
  otherAt(world)
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  await closeLane(one, PROJECT, SESSION_1, { lane: 12, landed: '9f1c2d3e4b5a' })
  expect(parse(await STATUS.run(one, IN_OTHER, { lane: 5 }))).toMatchObject({ lane: 5, lease: { yours: true } })
})

// The owner checks the product branch main out in the linked worktree /work/product-wt, and /product goes to the branch
// notes. Catches a switch that takes /product for another product, which refuses on the prepared run while grantLease
// refuses each lease at the new path, or with no check of the run releases the lane of the product that it selects.
test('project_use of the linked worktree that took the product branch keeps lane 012, which process-1 holds with a prepared run, in the band', async () => {
  const { world, one } = lane012(READ_PREPARED)
  const worktree = '/work/product-wt'
  const onMain =
    `worktree /product\nHEAD 7652c3e\nbranch refs/heads/main\n\n` +
    `worktree ${worktree}\nHEAD 7652c3e\nbranch refs/heads/notes\n\n`
  const onNotes =
    `worktree /product\nHEAD 7652c3e\nbranch refs/heads/notes\n\n` +
    `worktree ${worktree}\nHEAD 7652c3e\nbranch refs/heads/main\n\n`
  let isMoved = false
  const ran = (stdout: string): Ran => ({ exitCode: 0, stdout, stderr: '' })
  // Longer than the leads of productAt, which lane012 scripted, so these answer first.
  world.script(['git', '-C', '/product', 'worktree', 'list', '--porcelain'], () => ran(isMoved ? onNotes : onMain))
  world.script(['git', '-C', '/product', 'symbolic-ref', '--quiet'], () =>
    ran(isMoved ? 'refs/heads/notes\n' : 'refs/heads/main\n'),
  )
  world.script(['git', '-C', worktree], argv => {
    if (argv.includes('worktree')) return ran(isMoved ? onNotes : onMain)
    if (argv.includes('symbolic-ref')) return ran(isMoved ? 'refs/heads/main\n' : 'refs/heads/notes\n')
    return ran('/product/.git\n')
  })
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  isMoved = true
  const lane = 'pipeline/lanes/012-batch-15-api'
  for (const file of ['pipeline/project.yaml', `${lane}/lane.yaml`, `${lane}/ledger/state.yaml`]) {
    world.put(`${worktree}/${file}`, await world.files.read(`/product/${file}`))
  }
  await useProduct(one, SESSION_1, { product: worktree })
  expect((await bandOf(one))?.lanes.map(line => line.lane)).toEqual([12])
})

// The profile of /product lost a bracket in a hand edit while process-1 holds lane 012 there. Catches a switch that
// drops the notes of a product that it cannot check, after which the process takes a lane of a second product while
// its lease stays in the first.
test('project_use of /other is refused with /product/pipeline/project.yaml named while that file does not parse and process-1 holds lane 012 of /product, and status of lane 5 of /other stays refused', async () => {
  const { world, one } = lane012()
  otherAt(world)
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put('/product/pipeline/project.yaml', 'project: [shop\n')
  await expect(useProduct(one, IN_OTHER, { product: '/other' })).rejects.toThrow('/product/pipeline/project.yaml')
  await expect(STATUS.run(one, IN_OTHER, { lane: 5 })).rejects.toThrow('project_use')
})

// The owner merges in /product while process-1 holds lane 012 there. Catches a release that writes a state during the
// merge, and a span that checks the checkout before it knows that it writes, which refuses the project_use that the
// refusal of a lease take names to a process that holds no lane there.
test('project_use of /other is refused with the merge named while /product holds MERGE_HEAD and process-1 holds lane 012, and passes with no released once process-2 holds the lane', async () => {
  const { world, one } = lane012()
  otherAt(world)
  await statusText(one, PROJECT, SESSION_1, { lane: 12 })
  world.put('/product/.git/MERGE_HEAD', '9f1c2d3e4b5a\n')
  await expect(useProduct(one, IN_OTHER, { product: '/other' })).rejects.toThrow('in a merge')
  expect((await laneState(world, LANE)).lease?.token).toBe('process-1')
  const lease = { session: 'session-2', token: 'process-2', at: '2026-11-17T09:00Z' }
  await writeLane(world, LANE, state => ({ ...state, lease }), { event: 'lease', from: 'session-1', eye: true })
  const answer = parse(await useProduct(one, IN_OTHER, { product: '/other' }))
  expect(answer).toMatchObject({ product: '/other' })
  expect(answer).not.toHaveProperty('released')
})
