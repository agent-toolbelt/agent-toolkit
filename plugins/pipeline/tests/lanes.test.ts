import { expect, test } from 'claude-code/testing'
import { recordCheck } from '../hooks/core/closes'
import { createWorktree, moveStage, openLane } from '../hooks/core/lanes'
import { setLane } from '../hooks/core/moves'
import type { Ran } from '../hooks/core/ports'
import { initProject, type Project } from '../hooks/core/project'
import { readYaml } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import { projectOfCall } from '../hooks/core/selection'
import { statusText } from '../hooks/core/status'
import type { Profile, State } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneState, laneStateText } from './support/records'

const CALL = { sessionId: 'session-1', cwd: '/product' }
const STAGES = 'stages:\n  - {id: a, skill: s}\n  - {id: b, skill: s, skip: [hotfix]}\n  - {id: c, skill: s}\n'
const LANE_FOLDER = '/product/pipeline/lanes/012-batch-15-api'
const API_GIT_DIR = { exitCode: 0, stdout: '/work/shop-api/.git\n', stderr: '' }

/** Scripts `path` as a folder of a worktree of shop-api whose checkout has its top at `top`. */
function checkout(world: World, path: string, top = path): void {
  world.script(['git', '-C', path, 'rev-parse'], API_GIT_DIR)
  world.script(['git', '-C', path, 'rev-parse', '--show-toplevel'], { exitCode: 0, stdout: `${top}\n`, stderr: '' })
}

test('openLane numbers the first lane by lanes.first and the next one after the folder of lane 012', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put('/plugin/kit/stages.yaml', STAGES)
  productAt(world)
  world.script(['git', '-C', '/work/shop-api', 'rev-parse'], API_GIT_DIR)
  checkout(world, '/work/shop-api/.claude/worktrees/batch-15-api')
  checkout(world, '/work/shop-api/.claude/worktrees/batch-15-web')
  const ports = world.ports()
  await initProject(ports, CALL, { ...PROFILE, product: '/product', first_lane: 12, code: CODE })
  const project = await projectOfCall(ports, CALL)

  await openLane(ports, project, CALL, {
    name: 'batch-15-api',
    kind: 'plan',
    code: 'api',
    worktree: '/work/shop-api/.claude/worktrees/batch-15-api',
    base: '7652c3e0a1f0',
  })
  await openLane(ports, project, CALL, {
    name: 'batch-15-web',
    kind: 'plan',
    code: 'api',
    worktree: '/work/shop-api/.claude/worktrees/batch-15-web',
    base: '7652c3e0a1f0',
  })

  expect(await ports.files.list('/product/pipeline/lanes')).toEqual(['012-batch-15-api', '013-batch-15-web'])
})

const PROJECT: Project = {
  product: '/product',
  gitDir: '/product/.git',
  branch: 'main',
  profile: PROFILE,
}

const CODE = [
  { name: 'api', path: '/work/shop-api', branch: 'main', worktrees: '/work/shop-api.worktrees', setup: [], resume: [] },
]
const LANE_PROJECT = { ...PROJECT, profile: { code: CODE, lanes: { first: 12 } } as unknown as Profile }
const WORKTREE = '/work/shop-api/.claude/worktrees/batch-15-api'
const LANE = { name: 'batch-15-api', kind: 'plan', code: 'api', worktree: WORKTREE, base: '7652c3e0a1f0' }

/** A product set up for `LANE_PROJECT`, with the stages of the kit and the worktree of the lane. */
async function laneWorld(stages: string): Promise<World> {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.folder('/product/pipeline/lanes')
  world.put('/plugin/kit/stages.yaml', stages)
  productAt(world)
  world.script(['git', '-C', '/work/shop-api', 'rev-parse'], API_GIT_DIR)
  checkout(world, WORKTREE)
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, code: CODE, lanes: { first: 12 } }))
  return world
}

test('openLane refuses a folder below the top of the worktree and opens the lane at the top', async () => {
  const world = await laneWorld(STAGES)
  checkout(world, `${WORKTREE}/src`, WORKTREE)
  const ports = world.ports()

  await expect(openLane(ports, LANE_PROJECT, CALL, { ...LANE, worktree: `${WORKTREE}/src` })).rejects.toBeInstanceOf(
    Refusal,
  )
  await openLane(ports, LANE_PROJECT, CALL, LANE)

  expect(await ports.files.list('/product/pipeline/lanes')).toEqual(['012-batch-15-api'])
})

// Catches a worktree whose space splits the cd and git -C commands of the lane briefs into two arguments, so that the
// first command of each role agent fails, and which the seats of the lane refuse at each review point.
test('lane_open refuses the worktree /work/shop api, whose path holds a space, and opens no lane', async () => {
  const world = await laneWorld(STAGES)
  checkout(world, '/work/shop api')
  await expect(openLane(world.ports(), LANE_PROJECT, CALL, { ...LANE, worktree: '/work/shop api' })).rejects.toThrow('/work/shop api')
  expect(await world.files.list('/product/pipeline/lanes')).toEqual([])
})

test('openLane starts a hotfix lane at the first stage of the kit that hotfix lanes do not skip', async () => {
  const world = await laneWorld('stages:\n  - {id: a, skill: s, skip: [hotfix]}\n  - {id: b, skill: s}\n')
  const ports = world.ports()

  await openLane(ports, LANE_PROJECT, CALL, { ...LANE, kind: 'hotfix' })

  expect((await laneState(world, LANE_FOLDER)).stage).toBe('b')
})

test('openLane whose commit fails leaves no folder of the lane, so the retry takes the same number', async () => {
  const world = await laneWorld(STAGES)
  const GIT = ['git', '-C', '/product', '--literal-pathspecs']
  const changed = 'A  pipeline/lanes/012-batch-15-api/lane.yaml\n'
  world.script([...GIT, 'status'], { exitCode: 0, stdout: changed, stderr: '' })
  let isSigning = false
  world.script([...GIT, 'commit'], () =>
    isSigning ? { exitCode: 0, stdout: '', stderr: '' } : { exitCode: 1, stdout: '', stderr: 'error: no key\n' },
  )
  const ports = world.ports()
  const [project, input] = [LANE_PROJECT, LANE]

  await expect(openLane(ports, project, CALL, input)).rejects.toThrow('error: no key')
  expect(await ports.files.list('/product/pipeline/lanes')).toEqual([])
  isSigning = true
  await openLane(ports, project, CALL, input)

  expect(await ports.files.list('/product/pipeline/lanes')).toEqual(['012-batch-15-api'])
})

// project.yaml lost api after the call read the profile, as a profile_set of another session removes it while the lane
// waits for the lock. Catches a lane that opens on a code repository that the profile no longer names.
test('openLane refuses the code repository api that project.yaml no longer names when the lane takes the lock', async () => {
  const world = await laneWorld(STAGES)
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, code: [], lanes: { first: 12 } }))
  const ports = world.ports()
  await expect(openLane(ports, LANE_PROJECT, CALL, LANE)).rejects.toThrow('api')
  expect(await ports.files.list('/product/pipeline/lanes')).toEqual([])
})

// project.yaml names develop as the branch of api after the call read main to find the base of the lane, as a
// profile_set of another session changes it while the lane waits for the lock. Catches a lane that opens on a base of
// the branch that the profile no longer names.
test('lane_open with no base behind a profile_set that changes the branch of api to develop is refused and opens no lane', async () => {
  const world = await laneWorld(STAGES)
  const code = [{ ...CODE[0], branch: 'develop' }]
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, code, lanes: { first: 12 } }))
  await expect(openLane(world.ports(), LANE_PROJECT, CALL, { ...LANE, base: undefined })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.list('/product/pipeline/lanes')).toEqual([])
})

// project.yaml sets lanes.first to 20 after the call read 12, as a profile_set of another session changes it while the
// lane waits for the lock. Catches a first lane numbered from the profile that the call read before the lock.
test('the first lane_open behind a profile_set that sets lanes.first to 20 opens lane 020', async () => {
  const world = await laneWorld(STAGES)
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, code: CODE, lanes: { first: 20 } }))
  await openLane(world.ports(), LANE_PROJECT, CALL, LANE)
  expect(await world.files.list('/product/pipeline/lanes')).toEqual(['020-batch-15-api'])
})

// Catches a relative code path handed to git as it stands, which git reads from the folder of the session.
test('lane_open resolves the code path ../shop-api of the profile against /product and opens lane 012 in /shop-api', async () => {
  const world = await laneWorld(STAGES)
  const code = [{ ...CODE[0], path: '../shop-api' }]
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, code, lanes: { first: 12 } }))
  world.script(['git', '-C', '/shop-api', 'rev-parse'], { exitCode: 0, stdout: '/shop-api/.git\n', stderr: '' })
  world.script(['git', '-C', '/shop-api', 'rev-parse', '--show-toplevel'], { exitCode: 0, stdout: '/shop-api\n', stderr: '' })
  const project = { ...LANE_PROJECT, profile: { code, lanes: { first: 12 } } as unknown as Profile }
  expect(parse(await openLane(world.ports(), project, CALL, { ...LANE, worktree: '/shop-api' }))).toMatchObject({ lane: 12 })
})

/** Each `git worktree add` in the checkout `codePath`, in the order of the calls. */
function worktreeAdds(world: World, codePath: string): string[][] {
  const adds: string[][] = []
  world.script(['git', '-C', codePath, 'worktree', 'add'], argv => {
    adds.push([...argv])
    return { exitCode: 0, stdout: '', stderr: '' }
  })
  return adds
}

const API_ROW = {
  name: 'api',
  path: '/work/shop-api',
  branch: 'main',
  worktrees: '/work/shop-api.worktrees',
  setup: ['npm ci'],
  resume: [],
}
const WEB_ROW = {
  name: 'web',
  path: '/work/shop-web',
  branch: 'main',
  worktrees: '/work/shop-web.worktrees/',
  setup: ['pnpm install', 'pnpm build'],
  resume: [],
}
const withCode = (...code: Profile['code']): Project => ({ ...PROJECT, profile: { ...PROFILE, code } })

// The folder of web ends with a slash. Catches a lookup that takes the first row, and a folder joined to the name as it
// stands, which gives a worktree that git names with one slash and lane_open then refuses.
test('create_worktree for web, the second of the code rows api and web, makes its worktree under the folder of web and answers the setup commands of web in their order', async () => {
  const world = new World()
  const adds = worktreeAdds(world, '/work/shop-web')
  const input = { code: 'web', name: 'batch-15-web' }
  expect(parse(await createWorktree(world.ports(), withCode(API_ROW, WEB_ROW), CALL, input))).toEqual({
    worktree: '/work/shop-web.worktrees/batch-15-web',
    branch: 'batch-15-web',
    setup: ['pnpm install', 'pnpm build'],
  })
  expect(adds).toEqual([
    ['git', '-C', '/work/shop-web', 'worktree', 'add', '-b', 'batch-15-web', '/work/shop-web.worktrees/batch-15-web', 'main'],
  ])
})

// A folder read against the session gives /elsewhere/shop-api.worktrees, which a session in /elsewhere would not show,
// since both readings give /shop-api.worktrees there. Catches a folder read against the folder of the session, or
// handed to git as it stands, which git reads against the checkout of the code.
test('create_worktree resolves the worktrees folder ../shop-api.worktrees against /product for a session in /elsewhere/session', async () => {
  const world = new World()
  const adds = worktreeAdds(world, '/work/shop-api')
  const project = withCode({ ...API_ROW, worktrees: '../shop-api.worktrees' })
  const session = { sessionId: 'session-1', cwd: '/elsewhere/session' }
  const answer = await createWorktree(world.ports(), project, session, { code: 'api', name: 'batch-15-api' })
  expect(parse(answer)).toMatchObject({ worktree: '/shop-api.worktrees/batch-15-api' })
  expect(adds).toEqual([
    ['git', '-C', '/work/shop-api', 'worktree', 'add', '-b', 'batch-15-api', '/shop-api.worktrees/batch-15-api', 'main'],
  ])
})

// Catches a check behind the git call, which leaves a branch and a worktree behind that lane_open refuses.
test('create_worktree refuses the worktrees folder my lanes below /product, whose path holds a space, and runs no git worktree add', async () => {
  const world = new World()
  const adds = worktreeAdds(world, '/work/shop-api')
  const project = withCode({ ...API_ROW, worktrees: 'my lanes' })
  const create = createWorktree(world.ports(), project, CALL, { code: 'api', name: 'batch-15-api' })
  await expect(create).rejects.toThrow('/product/my lanes/batch-15-api')
  expect(adds).toEqual([])
})

// A second call for one lane meets the branch that the first call made. Catches a dropped check of the exit code, after
// which the tool answers a worktree that git did not make, and a refusal that drops the words of git.
test('create_worktree refuses the branch batch-15-api that exists, for which git worktree add exits 128, with the words of git', async () => {
  const world = new World()
  const fatal = "fatal: a branch named 'batch-15-api' already exists"
  world.script(['git', '-C', '/work/shop-api', 'worktree', 'add'], { exitCode: 128, stdout: '', stderr: `${fatal}\n` })
  const create = createWorktree(world.ports(), withCode(API_ROW), CALL, { code: 'api', name: 'batch-15-api' })
  await expect(create).rejects.toThrow(fatal)
})

const MOVED = '/work/api-2'

/** Lane 012 on the branch batch-15-api in its worktree, with MOVED as a second worktree of api whose HEAD is `head`. */
async function laneToMove(head: () => Ran): Promise<World> {
  const world = await laneWorld(STAGES)
  await openLane(world.ports(), LANE_PROJECT, CALL, { ...LANE, branch: 'batch-15-api' })
  checkout(world, MOVED)
  world.script(['git', '-C', MOVED, 'symbolic-ref'], head)
  return world
}

const onBranch = (branch: string) => (): Ran => ({ exitCode: 0, stdout: `refs/heads/${branch}\n`, stderr: '' })

// Catches a new worktree on another branch, or a detached one, whose commits would not land on the branch of the lane.
test('lane_set refuses the worktree /work/api-2 of lane 012 while it is detached or on the branch other, and moves the lane there on batch-15-api', async () => {
  let head = (): Ran => ({ exitCode: 1, stdout: '', stderr: '' })
  const world = await laneToMove(() => head())
  const ports = world.ports()
  await expect(setLane(ports, LANE_PROJECT, CALL, { lane: 12, worktree: MOVED })).rejects.toThrow('detached')
  head = onBranch('other')
  await expect(setLane(ports, LANE_PROJECT, CALL, { lane: 12, worktree: MOVED })).rejects.toThrow('batch-15-api')
  head = onBranch('batch-15-api')
  await setLane(ports, LANE_PROJECT, CALL, { lane: 12, worktree: MOVED })
  expect(await readYaml(ports, `${LANE_FOLDER}/lane.yaml`)).toMatchObject({ worktree: MOVED })
})

// /work/shop-web is the top of its own checkout, so only the check of the git folder can refuse it. Catches a new
// worktree that is a checkout of another repository than the code repository of the lane.
test('lane_set refuses the worktree /work/shop-web of lane 012, a checkout of another repository than api', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  world.script(['git', '-C', '/work/shop-web', 'rev-parse'], { exitCode: 0, stdout: '/work/shop-web/.git\n', stderr: '' })
  world.script(['git', '-C', '/work/shop-web', 'rev-parse', '--show-toplevel'], { exitCode: 0, stdout: '/work/shop-web\n', stderr: '' })
  await expect(setLane(world.ports(), LANE_PROJECT, CALL, { lane: 12, worktree: '/work/shop-web' })).rejects.toThrow(
    'no worktree of the code repository api',
  )
})

// Catches a move of the worktree under a prepared run, whose spawn starts the agent in the old folder.
test('lane_set refuses the worktree /work/api-2 of lane 012 while the lane holds the prepared run 012/-/read/1', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const state = parse(await world.files.read(`${LANE_FOLDER}/ledger/state.yaml`)) as State
  const run = { state: 'prepared', role: 'reader', model: 'opus', brief: 'pipeline/b.md' }
  world.put(`${LANE_FOLDER}/ledger/state.yaml`, print({ ...state, dispatches: { '012/-/read/1': run } }))
  await expect(setLane(world.ports(), LANE_PROJECT, CALL, { lane: 12, worktree: MOVED })).rejects.toThrow('012/-/read/1')
})

// Task 7 of lane 012 committed 9f1c2d3 in the worktree that the lane leaves, and /work/api-2 lacks that commit. Catches
// a move that checks the base alone, after which task_close and the review ranges of the lane fail in git.
test('lane_set refuses the worktree /work/api-2 of lane 012 with the commit 9f1c2d3 of task 7 named, which /work/api-2 lacks', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const state = parse(await world.files.read(`${LANE_FOLDER}/ledger/state.yaml`)) as State
  const task7 = { state: 'complete', class: 'design', round: 0, commits: ['9f1c2d3'] }
  world.put(`${LANE_FOLDER}/ledger/state.yaml`, print({ ...state, tasks: { 7: task7 } }))
  world.script(['git', '-C', MOVED, 'cat-file', '-e', '9f1c2d3^{commit}'], { exitCode: 1, stdout: '', stderr: '' })
  world.script(['git', '-C', MOVED, 'merge-base', '--is-ancestor', '9f1c2d3'], { exitCode: 128, stdout: '', stderr: '' })
  world.script(['git', '-C', MOVED, 'cherry'], { exitCode: 128, stdout: '', stderr: 'fatal: unknown commit 9f1c2d3\n' })
  await expect(setLane(world.ports(), LANE_PROJECT, CALL, { lane: 12, worktree: MOVED })).rejects.toThrow('9f1c2d3')
})

// The clone of /work/api-2 holds 9f1c2d3 on another ref, and the branch batch-15-api of /work/api-2 is behind it.
// Catches a move that asks whether the clone holds the commit rather than whether HEAD descends from it, after which
// the lane goes on without the work of task 7.
test('lane_set refuses a worktree whose branch lacks the commit of task 7 that the clone holds on another ref', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const state = parse(await world.files.read(`${LANE_FOLDER}/ledger/state.yaml`)) as State
  const task7 = { state: 'complete', class: 'design', round: 0, commits: ['9f1c2d3'] }
  world.put(`${LANE_FOLDER}/ledger/state.yaml`, print({ ...state, tasks: { 7: task7 } }))
  world.script(['git', '-C', MOVED, 'merge-base', '--is-ancestor', '9f1c2d3'], { exitCode: 1, stdout: '', stderr: '' })
  world.script(['git', '-C', MOVED, 'cherry'], { exitCode: 0, stdout: '+ 9f1c2d3\n', stderr: '' })
  await expect(setLane(world.ports(), LANE_PROJECT, CALL, { lane: 12, worktree: MOVED })).rejects.toThrow('9f1c2d3')
  expect(await readYaml(world.ports(), `${LANE_FOLDER}/lane.yaml`)).toMatchObject({ worktree: WORKTREE })
})

// The controller rebased the lane branch onto the default branch after task 7 closed, as closing-out-lanes orders when
// the base moved, so HEAD holds the change of 9f1c2d3 under another commit. Catches a move that asks for the recorded
// commit as an ancestor alone, which refuses each lane_set of the lane from then on.
test('lane_set to the worktree of a lane whose branch was rebased after task 7 closed passes', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const state = parse(await world.files.read(`${LANE_FOLDER}/ledger/state.yaml`)) as State
  const task7 = { state: 'complete', class: 'design', round: 0, commits: ['9f1c2d3'] }
  world.put(`${LANE_FOLDER}/ledger/state.yaml`, print({ ...state, tasks: { 7: task7 } }))
  world.script(['git', '-C', MOVED, 'merge-base', '--is-ancestor', '9f1c2d3'], { exitCode: 1, stdout: '', stderr: '' })
  const equivalent = { exitCode: 0, stdout: '- 9f1c2d3\n', stderr: '' }
  world.script(['git', '-C', MOVED, 'cherry', 'HEAD', '9f1c2d3', '9f1c2d3^'], equivalent)
  await setLane(world.ports(), LANE_PROJECT, CALL, { lane: 12, worktree: MOVED })
  expect(await readYaml(world.ports(), `${LANE_FOLDER}/lane.yaml`)).toMatchObject({ worktree: MOVED })
})

// The origin of /work/api-2 carries a signed token in its query string, and the answer lands in the transcript. Catches
// an answer that takes out the user info of the URL alone.
test('lane_set answers the origin URL without its query string', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const signed = 'https://git.example.com/shop/api.git?X-Amz-Signature=9f1c2d3e4b5a\n'
  world.script(['git', '-C', MOVED, 'remote', 'get-url', 'origin'], { exitCode: 0, stdout: signed, stderr: '' })
  const answer = parse(await setLane(world.ports(), LANE_PROJECT, CALL, { lane: 12, worktree: MOVED }))
  expect(answer).toMatchObject({ origin: 'https://git.example.com/shop/api.git' })
})

// Catches a lane that records no branch where the call names none, so that a later move of its worktree has no branch
// to hold the new worktree to.
test('lane_open with no branch records the branch batch-15-api that the worktree holds', async () => {
  const world = await laneWorld(STAGES)
  world.script(['git', '-C', WORKTREE, 'symbolic-ref'], onBranch('batch-15-api'))
  await openLane(world.ports(), LANE_PROJECT, CALL, LANE)
  expect(await readYaml(world.ports(), `${LANE_FOLDER}/lane.yaml`)).toMatchObject({ branch: 'batch-15-api' })
})

// lane_open recorded no branch for the detached worktree of lane 012. Catches a move that keeps the lane with no
// branch, so that each later move takes a worktree on any branch.
test('lane_set of lane 012, which records no branch, records the branch batch-15-api of /work/api-2', async () => {
  const world = await laneWorld(STAGES)
  world.script(['git', '-C', WORKTREE, 'symbolic-ref'], { exitCode: 1, stdout: '', stderr: '' })
  await openLane(world.ports(), LANE_PROJECT, CALL, LANE)
  checkout(world, MOVED)
  world.script(['git', '-C', MOVED, 'symbolic-ref'], onBranch('batch-15-api'))
  await setLane(world.ports(), LANE_PROJECT, CALL, { lane: 12, worktree: MOVED })
  expect(await readYaml(world.ports(), `${LANE_FOLDER}/lane.yaml`)).toMatchObject({ worktree: MOVED, branch: 'batch-15-api' })
})

// Catches a repeated lane_set that moves the lane from its worktree to the same path, which the idle check then refuses
// once a run of the lane is prepared, and which journals a move that did not happen.
test('lane_set with the worktree on record answers no change while lane 012 holds the prepared run 012/-/read/1', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const state = parse(await world.files.read(`${LANE_FOLDER}/ledger/state.yaml`)) as State
  const run = { state: 'prepared', role: 'reader', model: 'opus', brief: 'pipeline/b.md' }
  world.put(`${LANE_FOLDER}/ledger/state.yaml`, print({ ...state, dispatches: { '012/-/read/1': run } }))
  expect(parse(await setLane(world.ports(), LANE_PROJECT, CALL, { lane: 12, worktree: WORKTREE }))).toEqual({ changed: [] })
})

/** The project of the profile that `laneWorld` writes, whose gates and code row a status of a lane reads. */
const STATUS_PROJECT: Project = { ...PROJECT, profile: { ...PROFILE, code: CODE, lanes: { first: 12 } } }

// The URL of pull request 7 carries $(id), which the shell of the controller runs where a command leaves the URL
// unquoted. Catches one view file for both pull requests, with which the watch of one treats the lines of the other as
// already seen, a lane_set that drops the key or still needs a worktree, and a status that leaves the pull requests
// out.
test('lane_set records the pull requests 7 and 8 of lane 012, and status answers each with its three commands, a view file and a text file of its own', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const ports = world.ports()
  const urls = ['https://github.com/shop/api/pull/7?a=$(id)', 'https://github.com/shop/api/pull/8']
  const set = parse(await setLane(ports, STATUS_PROJECT, CALL, { lane: 12, pull_requests: urls }))
  const status = parse(await statusText(ports, STATUS_PROJECT, CALL, { lane: 12 })) as Record<string, unknown>
  const pullRequests = [
    {
      url: 'https://github.com/shop/api/pull/7?a=$(id)',
      read: "bash /plugin/landing/pull-request.sh read 'https://github.com/shop/api/pull/7?a=$(id)' /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-1.view",
      watch: "bash /plugin/landing/pull-request.sh watch 'https://github.com/shop/api/pull/7?a=$(id)' /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-1.view",
      text: "bash /plugin/landing/pull-request.sh text 'https://github.com/shop/api/pull/7?a=$(id)' /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-1.text",
    },
    {
      url: 'https://github.com/shop/api/pull/8',
      read: 'bash /plugin/landing/pull-request.sh read https://github.com/shop/api/pull/8 /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-2.view',
      watch: 'bash /plugin/landing/pull-request.sh watch https://github.com/shop/api/pull/8 /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-2.view',
      text: 'bash /plugin/landing/pull-request.sh text https://github.com/shop/api/pull/8 /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-2.text',
    },
  ]
  expect(status['pull_requests']).toEqual(pullRequests)
  expect(set).toEqual({ changed: ['pull_requests'], pull_requests: pullRequests })
})

/** STATUS_PROJECT with the account review-bot under choices.trusted_accounts of its profile. */
const BOT_PROJECT: Project = {
  ...STATUS_PROJECT,
  profile: { ...STATUS_PROJECT.profile, choices: { ...PROFILE.choices, trusted_accounts: ['review-bot'] } },
}

// The profile trusts review-bot, and the lane then records an empty list of its own. Catches commands that never get
// the names, a list of the profile that wins over the list of the lane, an empty list of the lane that falls back to
// the profile, with which the lane reads accounts that the owner took out, and an answer of lane_set built from
// lane.yaml before its write.
test('status of lane 012 ends the commands of pull request 7 with review-bot of the profile, and after lane_set with no trusted accounts lane_set and status end each command with its file', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const ports = world.ports()
  await setLane(ports, BOT_PROJECT, CALL, { lane: 12, pull_requests: ['https://github.com/shop/api/pull/7'] })
  const pullRequestsOfStatus = async (): Promise<unknown> =>
    (parse(await statusText(ports, BOT_PROJECT, CALL, { lane: 12 })) as Record<string, unknown>)['pull_requests']
  expect(await pullRequestsOfStatus()).toEqual([
    {
      url: 'https://github.com/shop/api/pull/7',
      read: 'bash /plugin/landing/pull-request.sh read https://github.com/shop/api/pull/7 /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-1.view review-bot',
      watch: 'bash /plugin/landing/pull-request.sh watch https://github.com/shop/api/pull/7 /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-1.view review-bot',
      text: 'bash /plugin/landing/pull-request.sh text https://github.com/shop/api/pull/7 /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-1.text review-bot',
    },
  ])
  const set = parse(await setLane(ports, BOT_PROJECT, CALL, { lane: 12, trusted_accounts: [] }))
  const unnamed = [
    {
      url: 'https://github.com/shop/api/pull/7',
      read: 'bash /plugin/landing/pull-request.sh read https://github.com/shop/api/pull/7 /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-1.view',
      watch: 'bash /plugin/landing/pull-request.sh watch https://github.com/shop/api/pull/7 /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-1.view',
      text: 'bash /plugin/landing/pull-request.sh text https://github.com/shop/api/pull/7 /product/pipeline/lanes/012-batch-15-api/scratch/pull-request-1.text',
    },
  ]
  expect(set).toEqual({ changed: ['trusted_accounts'], pull_requests: unnamed })
  expect(await pullRequestsOfStatus()).toEqual(unnamed)
})

// A person wrote the text review-bot into lane.yaml by hand, which the commands would take letter by letter as the
// names r, e, v and on. Catches a read of trusted_accounts with no check of its form.
test('status of lane 012 with pull request 7 is refused with trusted_accounts named while lane.yaml holds the text review-bot under that key', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const ports = world.ports()
  await setLane(ports, STATUS_PROJECT, CALL, { lane: 12, pull_requests: ['https://github.com/shop/api/pull/7'] })
  const file = (await readYaml(ports, `${LANE_FOLDER}/lane.yaml`)) as Record<string, unknown>
  world.put(`${LANE_FOLDER}/lane.yaml`, print({ ...file, trusted_accounts: 'review-bot' }))
  await expect(statusText(ports, STATUS_PROJECT, CALL, { lane: 12 })).rejects.toThrow('trusted_accounts')
})

// gh reads the short form shop/api#7 as the name of a branch, and a single quote in the URL ends the quotes around it
// in the gh commands of the controller. The first URL of the list passes the check. MOVED is a worktree that the move
// takes, so a call with both inputs that runs either branch changes lane.yaml. Catches a check of the first URL alone,
// and a call that writes an empty list, after which the status of a lane whose stack is open names no pull request.
test("lane_set refuses the pull requests shop/api#7 after https://github.com/shop/api/pull/6, https://github.com/shop/api/pull/7' and an empty list of lane 012, and a list beside a worktree, and leaves lane.yaml as it was", async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const ports = world.ports()
  const before = await world.files.read(`${LANE_FOLDER}/lane.yaml`)
  const second = { lane: 12, pull_requests: ['https://github.com/shop/api/pull/6', 'shop/api#7'] }
  const quoted = { lane: 12, pull_requests: ["https://github.com/shop/api/pull/7'"] }
  const both = { lane: 12, worktree: MOVED, pull_requests: ['https://github.com/shop/api/pull/7'] }
  await expect(setLane(ports, STATUS_PROJECT, CALL, second)).rejects.toBeInstanceOf(Refusal)
  await expect(setLane(ports, STATUS_PROJECT, CALL, quoted)).rejects.toBeInstanceOf(Refusal)
  await expect(setLane(ports, STATUS_PROJECT, CALL, { lane: 12, pull_requests: [] })).rejects.toBeInstanceOf(Refusal)
  await expect(setLane(ports, STATUS_PROJECT, CALL, both)).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.read(`${LANE_FOLDER}/lane.yaml`)).toBe(before)
})

// Catches a move of the worktree that writes lane.yaml from a fixed list of keys and drops pull_requests, after which
// the status of the lane names no pull request that the lane waits for.
test('lane_set to the worktree /work/api-2 keeps the pull request of lane 012', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const ports = world.ports()
  await setLane(ports, STATUS_PROJECT, CALL, { lane: 12, pull_requests: ['https://github.com/shop/api/pull/7'] })
  await setLane(ports, STATUS_PROJECT, CALL, { lane: 12, worktree: MOVED })
  const status = parse(await statusText(ports, STATUS_PROJECT, CALL, { lane: 12 })) as {
    pull_requests?: Array<{ url: string }>
  }
  expect(status.pull_requests?.[0]?.url).toBe('https://github.com/shop/api/pull/7')
})

// The controller restacked lane 012 onto 4ceddc98c632. Catches a call with base that still needs a worktree, and a
// write of lane.yaml from a fixed list of keys that drops pull_requests.
test('lane_set records the base 4ceddc98c632 of lane 012 and keeps its pull request', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const ports = world.ports()
  await setLane(ports, STATUS_PROJECT, CALL, { lane: 12, pull_requests: ['https://github.com/shop/api/pull/7'] })
  world.script(['git', '-C', WORKTREE, 'symbolic-ref'], onBranch('batch-15-api'))
  const ancestor = ['git', '-C', WORKTREE, 'merge-base', '--is-ancestor', '4ceddc98c632', 'HEAD']
  world.script(ancestor, { exitCode: 0, stdout: '', stderr: '' })
  await setLane(ports, STATUS_PROJECT, CALL, { lane: 12, base: '4ceddc98c632' })
  expect(await readYaml(ports, `${LANE_FOLDER}/lane.yaml`)).toMatchObject({
    base: '4ceddc98c632',
    pull_requests: ['https://github.com/shop/api/pull/7'],
  })
})

// The restack onto 4ceddc98c632 stopped on a conflict and the controller aborted it, so HEAD stands on the earlier
// base. Catches a record with no check of the ancestor, after which each range <base>..HEAD holds commits of another
// lane.
test('lane_set refuses the base 4ceddc98c632 of lane 012, which the HEAD of its worktree does not descend from, and leaves lane.yaml as it was', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const before = await world.files.read(`${LANE_FOLDER}/lane.yaml`)
  world.script(['git', '-C', WORKTREE, 'symbolic-ref'], onBranch('batch-15-api'))
  const ancestor = ['git', '-C', WORKTREE, 'merge-base', '--is-ancestor', '4ceddc98c632', 'HEAD']
  world.script(ancestor, { exitCode: 1, stdout: '', stderr: '' })
  const set = setLane(world.ports(), STATUS_PROJECT, CALL, { lane: 12, base: '4ceddc98c632' })
  await expect(set).rejects.toThrow('4ceddc98c632')
  expect(await world.files.read(`${LANE_FOLDER}/lane.yaml`)).toBe(before)
})

// The worktree is on the branch of the lane and git takes main as an ancestor, so the check of the form alone can
// refuse. Catches a record of a branch name, whose ranges change when the branch gains a commit.
test('lane_set refuses the base main of lane 012 and leaves lane.yaml as it was', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const before = await world.files.read(`${LANE_FOLDER}/lane.yaml`)
  world.script(['git', '-C', WORKTREE, 'symbolic-ref'], onBranch('batch-15-api'))
  const ancestor = ['git', '-C', WORKTREE, 'merge-base', '--is-ancestor', 'main', 'HEAD']
  world.script(ancestor, { exitCode: 0, stdout: '', stderr: '' })
  await expect(setLane(world.ports(), STATUS_PROJECT, CALL, { lane: 12, base: 'main' })).rejects.toThrow('main')
  expect(await world.files.read(`${LANE_FOLDER}/lane.yaml`)).toBe(before)
})

// Git takes main as an ancestor of HEAD, so the check of the form alone can refuse. Catches a lane that records the
// name of a branch as its base, after which each range of the lane moves with the branch.
test('lane_open refuses the base main and opens no lane', async () => {
  const world = await laneWorld(STAGES)
  const ancestor = ['git', '-C', WORKTREE, 'merge-base', '--is-ancestor', 'main', 'HEAD']
  world.script(ancestor, { exitCode: 0, stdout: '', stderr: '' })
  await expect(openLane(world.ports(), LANE_PROJECT, CALL, { ...LANE, base: 'main' })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.list('/product/pipeline/lanes')).toEqual([])
})

// The worktree stands on a line that does not hold 4ceddc98c632. Catches a lane that opens with no check of the
// ancestor, after which each range from the base to HEAD holds commits of another line.
test('lane_open refuses the base 4ceddc98c632, which the HEAD of the worktree does not descend from, and opens no lane', async () => {
  const world = await laneWorld(STAGES)
  const ancestor = ['git', '-C', WORKTREE, 'merge-base', '--is-ancestor', '4ceddc98c632', 'HEAD']
  world.script(ancestor, { exitCode: 1, stdout: '', stderr: '' })
  const open = openLane(world.ports(), LANE_PROJECT, CALL, { ...LANE, base: '4ceddc98c632' })
  await expect(open).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.list('/product/pipeline/lanes')).toEqual([])
})

// MOVED is a worktree that the move takes, and the worktree of the lane takes the base, so a call with both inputs that
// runs either branch changes lane.yaml. Catches a count that still compares worktree and pull_requests alone, so that a
// call with base and worktree runs one branch and drops the other input, and a count that lets a call with no input
// through.
test('lane_set refuses a base beside the worktree /work/api-2 and a call with none of base, pull_requests and worktree, and leaves lane.yaml as it was', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const ports = world.ports()
  const before = await world.files.read(`${LANE_FOLDER}/lane.yaml`)
  world.script(['git', '-C', WORKTREE, 'symbolic-ref'], onBranch('batch-15-api'))
  const ancestor = ['git', '-C', WORKTREE, 'merge-base', '--is-ancestor', '4ceddc98c632', 'HEAD']
  world.script(ancestor, { exitCode: 0, stdout: '', stderr: '' })
  const both = { lane: 12, base: '4ceddc98c632', worktree: MOVED }
  await expect(setLane(ports, STATUS_PROJECT, CALL, both)).rejects.toBeInstanceOf(Refusal)
  await expect(setLane(ports, STATUS_PROJECT, CALL, { lane: 12 })).rejects.toBeInstanceOf(Refusal)
  expect(await world.files.read(`${LANE_FOLDER}/lane.yaml`)).toBe(before)
})

// The restack onto 4ceddc98c632 stopped on a conflict, which leaves a detached HEAD on top of it. Catches a record
// inside that rebase, which the check of the ancestor lets through, after which the next restack from the earlier base
// replays the upstream commits.
test('lane_set refuses the base 4ceddc98c632 of lane 012 while its worktree has a detached HEAD, and leaves lane.yaml as it was', async () => {
  const world = await laneToMove(onBranch('batch-15-api'))
  const before = await world.files.read(`${LANE_FOLDER}/lane.yaml`)
  world.script(['git', '-C', WORKTREE, 'symbolic-ref'], { exitCode: 1, stdout: '', stderr: '' })
  const ancestor = ['git', '-C', WORKTREE, 'merge-base', '--is-ancestor', '4ceddc98c632', 'HEAD']
  world.script(ancestor, { exitCode: 0, stdout: '', stderr: '' })
  const set = setLane(world.ports(), STATUS_PROJECT, CALL, { lane: 12, base: '4ceddc98c632' })
  await expect(set).rejects.toThrow('detached')
  expect(await world.files.read(`${LANE_FOLDER}/lane.yaml`)).toBe(before)
})

test('moveStage lets a plan lane skip b only with its reason on record and moves a hotfix lane past b', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put('/plugin/kit/stages.yaml', STAGES)
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\nworktree: /work/api\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', laneStateText('stage: a\n'))
  world.put('/product/pipeline/lanes/013-fix-totals/lane.yaml', 'lane: 13\nkind: hotfix\nworktree: /work/totals\n')
  world.put('/product/pipeline/lanes/013-fix-totals/ledger/state.yaml', laneStateText('stage: a\n'))
  const ports = world.ports()

  await expect(moveStage(ports, PROJECT, CALL, { lane: 12, to: 'c' })).rejects.toBeInstanceOf(Refusal)
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'c', reason: 'The owner ruled b out.' })
  await moveStage(ports, PROJECT, CALL, { lane: 13, to: 'c' })

  expect(await readYaml(ports, '/product/pipeline/lanes/012-batch-15-api/ledger/journal.yaml')).toMatchObject([
    { from: 'a', to: 'c', reason: 'The owner ruled b out.', eye: true },
  ])
  expect((await laneState(world, '/product/pipeline/lanes/013-fix-totals')).stage).toBe('c')
})

/** Lane 012 of the kind plan with the state text `state`, under the stages a, b and c of `STAGES`. */
function atStage(state: string): World {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put('/plugin/kit/stages.yaml', STAGES)
  world.put(`${LANE_FOLDER}/lane.yaml`, 'lane: 12\nkind: plan\nworktree: /work/api\n')
  world.put(`${LANE_FOLDER}/ledger/state.yaml`, laneStateText(state))
  return world
}

// Catches a move past a failure that leaves no record of the skip.
test('moveStage refuses to leave a stage whose newest run of the gate full failed, and moves once a pass follows', async () => {
  const world = atStage('stage: a\n')
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  const ports = world.ports()
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'gate', name: 'full', result: 'fail', command: 'make gate' })
  await expect(moveStage(ports, PROJECT, CALL, { lane: 12, to: 'b' })).rejects.toThrow(Refusal)
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'gate', name: 'full', result: 'pass', command: 'make gate' })
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'b' })
  expect((await laneState(world, LANE_FOLDER)).stage).toBe('b')
})

// Catches a move whose reason passes failed checks and leaves one of them out of the line for the owner's eye and out
// of the answer, so neither the owner nor the controller learns that it failed.
test('moveStage with a reason past the failed gate full and the failed seat regular-default names both on its journal line and in its answer', async () => {
  const ports = atStage('stage: a\n').ports()
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'gate', name: 'full', result: 'fail', command: 'make gate' })
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'seat', name: 'regular-default', result: 'failed-run' })

  const answer = await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'b', reason: 'The owner takes both later.' })

  const failedChecks = [{ kind: 'gate', name: 'full' }, { kind: 'seat', name: 'regular-default' }]
  expect(parse(answer)).toMatchObject({ stage: 'b', failed_checks: failedChecks })
  expect(await readYaml(ports, `${LANE_FOLDER}/ledger/journal.yaml`)).toMatchObject([
    { event: 'check' },
    { event: 'check' },
    { event: 'stage', from: 'a', to: 'b', eye: true, failed_checks: failedChecks },
  ])
})

// The seat regular failed its run at b, and its retry for the review point of stage a passed while the lane stood at b.
// Catches a retry stamped with the stage of the lane, which clears the failure of the seat at b.
test('a pass of the seat regular recorded with stage a leaves the failed run of regular at b in force for the move to c', async () => {
  const ports = atStage('stage: b\n').ports()
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'seat', name: 'regular', result: 'failed-run' })
  await recordCheck(ports, PROJECT, CALL, { lane: 12, kind: 'seat', name: 'regular', result: 'pass', stage: 'a' })
  await expect(moveStage(ports, PROJECT, CALL, { lane: 12, to: 'c' })).rejects.toThrow('seat regular at the stage b')
})

// The scan of stage b passes late, while lane 012 stands at c. Catches a late pass that tells the controller to move
// on or to close the lane from a stage whose own check has not run.
test('check_record of a scan pass with stage b while lane 012 stands at c answers neither a move nor a close', async () => {
  const ports = atStage('stage: c\n').ports()
  const check = { lane: 12, kind: 'scan', name: 'test-gate', result: 'pass', stage: 'b' }
  const { next } = parse(await recordCheck(ports, PROJECT, CALL, check)) as { next: string }
  expect(next).not.toContain('lane_stage')
  expect(next).not.toContain('lane_close')
})

// Lane 012 is a hotfix lane, whose kind skips the stage b of the kit. Catches a stage checked against the stages of the
// kit and not of the kind, or not at all, which records a failed gate that counts at no stage of the lane.
test('check_record refuses a failed gate full under the stage b, which a hotfix lane skips, and records nothing', async () => {
  const world = atStage('stage: a\n')
  world.put(`${LANE_FOLDER}/lane.yaml`, 'lane: 12\nkind: hotfix\nworktree: /work/api\n')
  const ports = world.ports()

  const failed = { lane: 12, kind: 'gate', name: 'full', result: 'fail', stage: 'b', command: 'make gate' }
  await expect(recordCheck(ports, PROJECT, CALL, failed)).rejects.toThrow('A lane of the kind hotfix has no stage b')
  expect((await laneState(world, LANE_FOLDER)).checks).toEqual([])
})

// Catches a read of name that takes a blank text, which records a failed check whose step names no check to run again.
test('check_record refuses a failed seat with the blank name "  " and records nothing', async () => {
  const world = atStage('stage: a\n')
  const failed = { lane: 12, kind: 'seat', name: '  ', result: 'failed-run' }
  await expect(recordCheck(world.ports(), PROJECT, CALL, failed)).rejects.toThrow('not blank')
  expect((await laneState(world, LANE_FOLDER)).checks).toEqual([])
})

// The state of lane 012 holds a failed run of the gate full from before a check had a stage.
// Catches a stage filter that drops a check with no stage, so that the failure goes unseen and the move needs no
// reason.
test('moveStage refuses to leave b while a failed run of the gate full with no stage stands', async () => {
  const state = 'stage: b\nchecks:\n  - {at: 2026-11-17T07:00Z, kind: gate, name: full, result: fail}\n'
  const ports = atStage(state).ports()
  await expect(moveStage(ports, PROJECT, CALL, { lane: 12, to: 'c' })).rejects.toThrow('gate full')
})

const MARKED =
  'stages:\n  - {id: spec, skill: s}\n  - {id: outline, skill: s}\n  - {id: plan, skill: s}\n' +
  '  - {id: review-point-1, skill: s}\n'
const OPEN_PLAN = '# Plan\n\nThe tasks.\n'
const ENDED_PLAN = '# Plan\n\nThe tasks.\n\nPLAN COMPLETE\n'
// The SHA-256 of OPEN_PLAN and of ENDED_PLAN, which a pass of plan_check on each writes as plan_checked.
const OPEN_SHA = '508432fd2f6e41808531cf8c5ffa13f8f3e4d168c0e2b1d898bf72168496225d'
const ENDED_SHA = 'd7cb7011e5edac886a9f2e43014bd5697ff1236a0513612acdac53a0522d2548'

/** Lane 012 of `atStage` under the four stages of `MARKED`, with `plan` as its plan.md. */
function planAt(state: string, plan: string): World {
  const world = atStage(state)
  world.put('/plugin/kit/stages.yaml', MARKED)
  world.put(`${LANE_FOLDER}/plan.md`, plan)
  return world
}

// Catches a move past spec while the spec is unfinished, also with a reason, and a check that reads the raw last line.
test('moveStage out of spec needs SPEC COMPLETE as the last line of spec.md, with or without a reason', async () => {
  const world = planAt('stage: spec\n', ENDED_PLAN)
  const ports = world.ports()
  world.put(`${LANE_FOLDER}/spec.md`, '# Spec\n\nThe text.\n')
  await expect(moveStage(ports, PROJECT, CALL, { lane: 12, to: 'outline' })).rejects.toThrow('stage spec')
  await expect(
    moveStage(ports, PROJECT, CALL, { lane: 12, to: 'outline', reason: 'The owner wants the outline.' }),
  ).rejects.toThrow('stage spec')
  world.put(`${LANE_FOLDER}/spec.md`, '# Spec\n\nSPEC COMPLETE\r\n\n')
  await moveStage(ports, PROJECT, CALL, { lane: 12, to: 'outline' })
  expect((await laneState(world, LANE_FOLDER)).stage).toBe('outline')
})

// Catches a move out of plan or past it with no plan check, with a plan that does not end with its line or that
// changed after its pass, and a check of the stage that the move leaves alone.
test('moveStage out of plan or past it needs a pass of plan_check for the current plan.md and PLAN COMPLETE as its last line', async () => {
  const toPoint1 = { lane: 12, to: 'review-point-1' }
  await expect(moveStage(planAt('stage: plan\n', ENDED_PLAN).ports(), PROJECT, CALL, toPoint1)).rejects.toThrow('stage plan')
  await expect(moveStage(planAt(`stage: plan\nplan_checked: ${OPEN_SHA}\n`, OPEN_PLAN).ports(), PROJECT, CALL, toPoint1)).rejects.toThrow('stage plan')
  await expect(moveStage(planAt(`stage: plan\nplan_checked: ${OPEN_SHA}\n`, ENDED_PLAN).ports(), PROJECT, CALL, toPoint1)).rejects.toThrow('stage plan')
  const skip = { ...toPoint1, reason: 'The owner skips the plan.' }
  await expect(moveStage(planAt('stage: outline\n', ENDED_PLAN).ports(), PROJECT, CALL, skip)).rejects.toThrow('stage plan')
  await moveStage(planAt(`stage: plan\nplan_checked: ${ENDED_SHA}\n`, ENDED_PLAN).ports(), PROJECT, CALL, toPoint1)
})

// Catches a completion check that ignores the direction of the move, so that a lane sent back to rework its spec is
// held to the lines that only a move forward needs.
test('moveStage of lane 012 from review-point-1 back to spec passes with a spec that lacks SPEC COMPLETE and a plan with no pass', async () => {
  const world = planAt('stage: review-point-1\n', OPEN_PLAN)
  world.put(`${LANE_FOLDER}/spec.md`, '# Spec\n\nThe text.\n')
  await moveStage(world.ports(), PROJECT, CALL, { lane: 12, to: 'spec', reason: 'The review asks for a new spec.' })
  expect((await laneState(world, LANE_FOLDER)).stage).toBe('spec')
})
