import { expect, test } from 'claude-code/testing'
import { checkProfile } from '../hooks/core/models'
import { setProfile } from '../hooks/core/profile'
import { bind, boundOf, initProject, type Project } from '../hooks/core/project'
import { readYaml } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import { projectFor } from '../hooks/core/selection'
import type { Dispatch, Profile, State } from '../hooks/core/types'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneState, laneStateText } from './support/records'

// Catches a floor check that skips default or an entry of runs.
test('checkProfile refuses the default and the run review on claude-sonnet-5 under the floor opus and passes the default opus', () => {
  const withStaffing = (keys: Partial<Profile['staffing']>) => ({ ...PROFILE, staffing: { ...PROFILE.staffing, ...keys } })

  expect(() => checkProfile(withStaffing({ default: 'claude-sonnet-5' }))).toThrow('staffing.default')
  expect(() => checkProfile(withStaffing({ runs: { review: 'claude-sonnet-5' } }))).toThrow('staffing.runs.review')
  expect(checkProfile(PROFILE)).toEqual(PROFILE)
})

test('checkProfile refuses a floor of no known family', () => {
  expect(() => checkProfile({ ...PROFILE, staffing: { ...PROFILE.staffing, floor: 'gpt-6' } })).toThrow(Refusal)
})

test('checkProfile refuses a class that names the role reviewr and passes one that names reviewer', () => {
  const text = 'Tasks that change a design.'
  const withClass = (deviations: Record<string, string>) => ({
    ...PROFILE,
    staffing: { ...PROFILE.staffing, classes: { design: { text, ...deviations } } },
  })

  expect(() => checkProfile(withClass({ reviewr: 'opus' }))).toThrow('staffing.classes.design.reviewr')
  expect(checkProfile(withClass({ reviewer: 'opus' })).staffing.classes).toEqual({ design: { text, reviewer: 'opus' } })
})

// The profile names the class docs. Catches a check that takes each text as a level, which would go out with each
// request of the run, and a dropped check of the run key, the class or the role, which would apply no effort and say
// nothing.
test('checkProfile refuses the effort hi, the run key reveiw, the class web that the profile lacks and the role reviewr in efforts, and passes high under runs.implement and low under classes.docs.implementer', () => {
  const classes = { docs: { text: 'Tasks that change the documentation alone.' } }
  const withEfforts = (efforts: Record<string, unknown>) => ({
    ...PROFILE,
    staffing: { ...PROFILE.staffing, classes, efforts },
  })

  expect(() => checkProfile(withEfforts({ default: 'hi' }))).toThrow('The effort hi of staffing.efforts.default')
  expect(() => checkProfile(withEfforts({ runs: { reveiw: 'high' } }))).toThrow('the run reveiw')
  expect(() => checkProfile(withEfforts({ classes: { web: { implementer: 'low' } } }))).toThrow('the class web')
  expect(() => checkProfile(withEfforts({ classes: { docs: { reviewr: 'low' } } }))).toThrow(
    'staffing.efforts.classes.docs.reviewr',
  )
  const efforts = { runs: { implement: 'high' }, classes: { docs: { implementer: 'low' } } }
  expect(checkProfile(withEfforts(efforts)).staffing.efforts).toEqual(efforts)
})

// Catches a misspelt key that passes, a key list built from each purpose, under which walk-draft takes a model that no
// dispatch applies, and a purpose of a group taken as a key in place of the key of its group.
test('checkProfile refuses final-reveiw, walk-draft and outline under runs and passes plan', () => {
  const withRuns = (runs: Record<string, string>) => ({ ...PROFILE, staffing: { ...PROFILE.staffing, runs } })

  expect(() => checkProfile(withRuns({ 'final-reveiw': 'opus' }))).toThrow(Refusal)
  expect(() => checkProfile(withRuns({ 'walk-draft': 'opus' }))).toThrow(Refusal)
  expect(() => checkProfile(withRuns({ outline: 'opus' }))).toThrow(Refusal)
  expect(checkProfile(withRuns({ plan: 'opus' })).staffing.runs).toEqual({ plan: 'opus' })
})

test('checkProfile refuses the first lane 0 and passes the first lane 1', () => {
  expect(() => checkProfile({ ...PROFILE, lanes: { first: 0 } })).toThrow(Refusal)
  expect(checkProfile({ ...PROFILE, lanes: { first: 1 } }).lanes).toEqual({ first: 1 })
})

const API = { name: 'api', path: '/work/shop-api', branch: 'main', worktrees: '/work/shop-api.worktrees', setup: [], resume: [] }

// Catches two code entries that lanes cannot tell apart.
test('checkProfile refuses two code repositories named api and passes api and web', () => {
  expect(() => checkProfile({ ...PROFILE, code: [API, { ...API, path: '/work/other' }] })).toThrow(Refusal)
  expect(checkProfile({ ...PROFILE, code: [API, { ...API, name: 'web' }] }).code).toHaveLength(2)
})

// The guidance file names a path in the product repository. Catches a key that reaches out of it by an absolute path or
// a .. segment, which a brief would then hand to an agent as the notes for the code repository, and a blank key, which
// names the product repository itself.
test('checkProfile refuses the guidance /etc/api.md, ../api.md and a blank one of the code repository api and passes docs/api.md', () => {
  const withGuidance = (guidance: string) => ({ ...PROFILE, code: [{ ...API, guidance }] })
  expect(() => checkProfile(withGuidance('/etc/api.md'))).toThrow('guidance')
  expect(() => checkProfile(withGuidance('../api.md'))).toThrow('guidance')
  expect(() => checkProfile(withGuidance(' '))).toThrow('guidance')
  expect(checkProfile(withGuidance('docs/api.md')).code[0]?.guidance).toBe('docs/api.md')
})

// Once a code path can be relative, a blank one resolves to the product repository itself. Catches a profile that
// takes such a path, so that the product repository passes as the checkout of the code.
test('checkProfile refuses the blank path of the code repository api', () => {
  expect(() => checkProfile({ ...PROFILE, code: [{ ...API, path: ' ' }] })).toThrow('blank path')
})

// The kit template holds a blank gates.full. Catches a profile that takes it, under which no run of the gate full goes
// on record, so that each lane with a complete task stops at its close until the owner rules.
test('checkProfile refuses the blank gates.full', () => {
  expect(() => checkProfile({ ...PROFILE, gates: { full: ' ' } })).toThrow('gates.full')
})

// pipeline:closing-out-lanes holds a rule for ff-only and squash-pr alone. Catches a check that reads the type of the
// key alone, under which a text with no rule reaches a landing, and a list that leaves squash-pr out, under which a
// product that lands through a pull request fails each tool.
test('checkProfile refuses landing.merge squash and passes squash-pr', () => {
  const withMerge = (merge: string) => ({ ...PROFILE, landing: { ...PROFILE.landing, merge } })

  expect(() => checkProfile(withMerge('squash'))).toThrow('landing.merge')
  expect(checkProfile(withMerge('squash-pr')).landing.merge).toBe('squash-pr')
})

// The skills of the plugin hold a rule for ask, ready and host alone. Catches a check that reads the type of the key
// alone, under which a word with no rule reaches a lane, and a list that leaves an answer out. One key stands for the
// five, since one loop checks each key of PROFILE_WORDS.
test('checkProfile refuses choices.merges auto and passes host', () => {
  const withMerges = (merges: string) => ({ ...PROFILE, choices: { ...PROFILE.choices, merges } })

  expect(() => checkProfile(withMerges('auto'))).toThrow('choices.merges')
  expect(checkProfile(withMerges('host')).choices.merges).toBe('host')
})

// Each profile holds the key. Catches a key that the type and the shape make optional, with which a profile on record
// passes without it, and the product trusts accounts by a default that no record of it holds.
test('checkProfile refuses choices without trusted_accounts, names choices.trusted_accounts and passes an empty list', () => {
  const lacking: Record<string, unknown> = { ...PROFILE.choices }
  delete lacking['trusted_accounts']

  expect(() => checkProfile({ ...PROFILE, choices: lacking })).toThrow('choices.trusted_accounts')
  const holding = { ...PROFILE, choices: { ...lacking, trusted_accounts: [] } }
  expect(checkProfile(holding).choices.trusted_accounts).toEqual([])
})

// The kit template holds a blank folder, which resolves to the product repository. Catches a blank folder that passes
// the type check and puts each worktree into the product repository.
test('checkProfile refuses the blank worktrees folder of the code repository api', () => {
  expect(() => checkProfile({ ...PROFILE, code: [{ ...API, worktrees: '' }] })).toThrow('blank worktrees')
})

// A launcher is a name in the folder of the owner's launchers, so the path of a script is no launcher. Catches a check
// of the effort that keeps the list of max and xhigh, which refuses high, and a check that an edit drops, which passes
// hi.
test('checkProfile refuses the launcher /home/me/launch.sh and the effort hi and passes spare with high', () => {
  const withSeats = (launcher: string, effort: string) => ({ ...PROFILE, seats: [{ name: 'main', launcher, effort }] })

  expect(() => checkProfile(withSeats('/home/me/launch.sh', 'max'))).toThrow(Refusal)
  expect(() => checkProfile(withSeats('default', 'hi'))).toThrow(Refusal)
  const passed = checkProfile(withSeats('spare', 'high')).seats
  expect(passed).toEqual([{ name: 'main', launcher: 'spare', effort: 'high' }])
})

const ROW = { name: 'main', launcher: 'default', effort: 'max' }
const withRows = (...seats: unknown[]) => ({ ...PROFILE, seats })

// The name of a row goes into the file name of each of its reports, so two rows of one name write over one file.
test('checkProfile refuses two seat rows of the name main and passes the rows main and second', () => {
  expect(() => checkProfile(withRows(ROW, { ...ROW, launcher: 'spare' }))).toThrow(Refusal)
  expect(checkProfile(withRows(ROW, { ...ROW, name: 'second' })).seats.map(row => row.name)).toEqual(['main', 'second'])
})

test('checkProfile refuses the row name ../main, which would move the reports of the row to another folder', () => {
  expect(() => checkProfile(withRows({ ...ROW, name: '../main' }))).toThrow(Refusal)
})

// A row with a misspelt key would run on the model of its launcher and tell nobody.
test('checkProfile refuses a seat row with the key modle and passes one with the key model', () => {
  expect(() => checkProfile(withRows({ ...ROW, modle: 'model-a' }))).toThrow(Refusal)
  expect(checkProfile(withRows({ ...ROW, model: 'model-a[1m]' })).seats).toEqual([{ ...ROW, model: 'model-a[1m]' }])
})

// A row that names a template that the plugin lacks would run one seat less than its owner reads from the profile.
test('checkProfile refuses the template regualr and a text in place of the list, and passes the list of regular', () => {
  expect(() => checkProfile(withRows({ ...ROW, templates: ['regualr'] }))).toThrow(Refusal)
  expect(() => checkProfile(withRows({ ...ROW, templates: 'regular' }))).toThrow(Refusal)
  expect(checkProfile(withRows({ ...ROW, templates: ['regular'] })).seats).toEqual([{ ...ROW, templates: ['regular'] }])
})

const CALL = { sessionId: 'session-1', cwd: '/product' }
const INIT = { ...PROFILE, product: '/product', code: [] }
const GIT = ['git', '-C', '/product', '--literal-pathspecs']

function productWorld(): World {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.script([...GIT, 'status'], { exitCode: 0, stdout: 'A  pipeline/project.yaml\n', stderr: '' })
  return world
}

const SHA = '82eb01fc4987ae796eaf5fe66aa2f227c955ab54981bf945922e6e509a3a0d9f'
const WEB = { ...API, name: 'web', path: '/work/shop-web' }
const SET_UP: Profile = { ...PROFILE, code: [API], owner_mark: 'A question on prices stays with the owner.' }
const LANES = '/product/pipeline/lanes'

/** The product with `profile` in project.yaml, which a session in /product finds, and the checkouts of api and web. */
async function setUp(profile: unknown = SET_UP): Promise<World> {
  const world = productWorld()
  world.put('/product/pipeline/project.yaml', print(profile))
  world.script(['git', '-C', '/work/shop-api', 'rev-parse'], { exitCode: 0, stdout: '/work/shop-api/.git\n', stderr: '' })
  world.script(['git', '-C', '/work/shop-web', 'rev-parse'], { exitCode: 0, stdout: '/work/shop-web/.git\n', stderr: '' })
  return world
}

async function profileOf(world: World): Promise<Profile> {
  return (await readYaml(world.ports(), '/product/pipeline/project.yaml')) as Profile
}

/** Lane 012 on api, open, and lane 011 on web, closed, each with a pass of plan_check. */
function withLanes(world: World): void {
  const laneFile = (number: number, name: string, code: string): string =>
    `lane: ${number}\nname: ${name}\nkind: plan\nprep: null\ncode: ${code}\nbase: 7652c3e\nworktree: /work/shop-${code}\n`
  world.put(`${LANES}/011-batch-15-web/lane.yaml`, laneFile(11, 'batch-15-web', 'web'))
  world.put(
    `${LANES}/011-batch-15-web/ledger/state.yaml`,
    laneStateText(`stage: close-out\nplan_checked: ${SHA}\ntasks: {}\nclosed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T07:00Z}\n`),
  )
  world.put(`${LANES}/012-batch-15-api/lane.yaml`, laneFile(12, 'batch-15-api', 'api'))
  world.put(
    `${LANES}/012-batch-15-api/ledger/state.yaml`,
    laneStateText(`stage: tasks\nplan_checked: ${SHA}\ntasks: {}\n`),
  )
}

test('initProject leaves none of its files behind when its commit fails', async () => {
  const world = productWorld()
  world.script([...GIT, 'commit'], { exitCode: 1, stdout: '', stderr: 'error: gpg failed to sign the data\n' })
  const ports = world.ports()

  await expect(initProject(ports, CALL, INIT)).rejects.toThrow('gpg failed to sign the data')

  const paths = ['project.yaml', 'guidance.md', '.gitignore', 'register/INDEX.md']
  expect(await Promise.all(paths.map(path => ports.files.exists(`/product/pipeline/${path}`)))).toEqual([
    false,
    false,
    false,
    false,
  ])
})

test('initProject refuses a relative product path and a code path in no git repository', async () => {
  const world = productWorld()
  world.script(['git', '-C', '/product/shop-api', 'rev-parse'], { exitCode: 128, stdout: '', stderr: 'fatal\n' })
  const ports = world.ports()
  const code = [{ name: 'api', path: 'shop-api', branch: 'main', worktrees: 'shop-api.worktrees', setup: [], resume: [] }]

  await expect(initProject(ports, CALL, { ...INIT, product: 'product' })).rejects.toThrow('no absolute path')
  await expect(initProject(ports, CALL, { ...INIT, code })).rejects.toThrow(
    'The path /product/shop-api of the code repository api is in no git repository.',
  )
})

test('initProject writes a project.yaml that does not parse again with the first lane 1', async () => {
  const world = productWorld()
  world.put('/product/pipeline/project.yaml', 'lanes: {first: 12\n')
  const ports = world.ports()

  await initProject(ports, CALL, INIT)

  expect(((await readYaml(ports, '/product/pipeline/project.yaml')) as { lanes: unknown }).lanes).toEqual({ first: 1 })
})

// Catches initProject dropping the key, since it builds the profile from a fixed list of inputs.
test('initProject writes the owner_mark of the call into project.yaml', async () => {
  const ports = productWorld().ports()
  const mark = 'A question on prices or on the public API stays with the owner.'
  await initProject(ports, CALL, { ...INIT, owner_mark: mark })
  expect(((await readYaml(ports, '/product/pipeline/project.yaml')) as Profile).owner_mark).toBe(mark)
})

test("initProject keeps the owner's ignore file and writes the absent guidance stub and attributes", async () => {
  const world = productWorld()
  world.put('/product/pipeline/.gitignore', 'scratch/\nnotes/\n')
  const committed: string[][] = []
  world.script([...GIT, 'commit'], argv => {
    committed.push(argv.slice(argv.indexOf('--') + 1))
    return { exitCode: 0, stdout: '', stderr: '' }
  })
  const ports = world.ports()

  await initProject(ports, CALL, INIT)

  expect(await ports.files.read('/product/pipeline/.gitignore')).toBe('scratch/\nnotes/\n')
  expect(committed).toEqual([
    ['pipeline/project.yaml', 'pipeline/guidance.md', 'pipeline/.gitattributes', 'pipeline/register/INDEX.md'],
  ])
})

// The first lane 0 stands for a hand edit that leaves project.yaml a profile that does not read.
test('projectFor answers no project where none is set up and faults on a project.yaml that does not read', async () => {
  const world = productWorld()
  const ports = world.ports()
  expect(await projectFor(ports, CALL)).toBeUndefined()

  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, lanes: { first: 0 } }))
  const broken = projectFor(ports, CALL)
  await expect(broken).rejects.toThrow('first lane 0')
  await expect(broken).rejects.not.toBeInstanceOf(Refusal)
})

test('boundOf answers no binding for a call in another project and the lane for one in the bound project', async () => {
  const world = productWorld()
  const ports = world.ports()
  const project = (product: string): Project => ({
    product,
    gitDir: `${product}/.git`,
    branch: 'main',
    profile: {} as Profile,
  })
  await bind(ports, CALL, project('/product'), { lane: 12 })

  expect(await boundOf(ports, CALL, project('/other'))).toBeUndefined()
  expect(await boundOf(ports, CALL, project('/product'))).toEqual({ lane: 12 })
})

// Catches a null that the patch writes into a key that cannot be empty, and one that leaves the owner_mark in place.
test('profile_set refuses staffing.floor null and leaves project.yaml as it was, and clears owner_mark with null', async () => {
  const world = await setUp()
  const before = await world.files.read('/product/pipeline/project.yaml')
  await expect(setProfile(world.ports(), CALL, { staffing: { floor: null } })).rejects.toThrow('staffing.floor')
  expect(await world.files.read('/product/pipeline/project.yaml')).toBe(before)
  await setProfile(world.ports(), CALL, { owner_mark: null })
  expect(await profileOf(world)).not.toHaveProperty('owner_mark')
})

// Catches a misspelt key that the patch writes beside the key it meant or drops in the merge with no word.
test('profile_set refuses the key staffing.flor with a value and with null, and leaves project.yaml as it was', async () => {
  const world = await setUp()
  const before = await world.files.read('/product/pipeline/project.yaml')
  await expect(setProfile(world.ports(), CALL, { staffing: { flor: 'opus' } })).rejects.toThrow('staffing.flor')
  await expect(setProfile(world.ports(), CALL, { staffing: { flor: null } })).rejects.toThrow('staffing.flor')
  expect(await world.files.read('/product/pipeline/project.yaml')).toBe(before)
})

// Catches a row of a new name that takes the place of the rows on record or goes before them.
test('profile_set adds the code repository web after api', async () => {
  const world = await setUp()
  await setProfile(world.ports(), CALL, { code: [WEB] })
  expect((await profileOf(world)).code.map(code => code.name)).toEqual(['api', 'web'])
})

// Catches a removal that leaves the open lane 012 with a code repository that the profile no longer names.
test('profile_set refuses code_remove of api, which open lane 012 names, and removes web, which closed lane 011 names', async () => {
  const world = await setUp({ ...SET_UP, code: [API, WEB] })
  withLanes(world)
  await expect(setProfile(world.ports(), CALL, { code_remove: ['api'] })).rejects.toThrow('012')
  await setProfile(world.ports(), CALL, { code_remove: ['web'] })
  expect((await profileOf(world)).code.map(code => code.name)).toEqual(['api'])
})

/** Scripts /moved/shop-api as the top of a checkout of api with the branch main, the commits `commits` and `origin`. */
function movedApi(world: World, commits: readonly string[], origin = 'https://deploy:s3cret@example.com/shop/api.git'): void {
  const path = '/moved/shop-api'
  world.script(['git', '-C', path, 'rev-parse'], { exitCode: 0, stdout: `${path}/.git\n`, stderr: '' })
  world.script(['git', '-C', path, 'rev-parse', '--show-toplevel'], { exitCode: 0, stdout: `${path}\n`, stderr: '' })
  world.script(['git', '-C', path, 'cat-file'], argv => {
    const isHeld = commits.some(commit => argv.includes(`${commit}^{commit}`))
    return { exitCode: isHeld ? 0 : 1, stdout: '', stderr: '' }
  })
  world.script(['git', '-C', path, 'remote', 'get-url', 'origin'], { exitCode: 0, stdout: `${origin}\n`, stderr: '' })
}

const MOVE_API = { code: [{ name: 'api', path: '/moved/shop-api' }] }

// Catches a move of the code repository of open lane 012 to a checkout that lacks the base commit of the lane, after
// which each range of the lane fails in git, and an answer that hands the token in the origin URL to the transcript,
// also where the URL takes the form <transport>::<address> of a remote helper, as https::https://..., which git
// accepts.
test('profile_set refuses the path /moved/shop-api of api without the base 7652c3e of open lane 012, and moves api there with it, answering its origin with no credentials', async () => {
  const lacking = await setUp()
  withLanes(lacking)
  movedApi(lacking, [])
  await expect(setProfile(lacking.ports(), CALL, MOVE_API)).rejects.toThrow('7652c3e')
  const holding = await setUp()
  withLanes(holding)
  movedApi(holding, ['7652c3e'])
  expect(parse(await setProfile(holding.ports(), CALL, MOVE_API))).toEqual({
    changed: ['code.api.path'],
    origin: { api: 'https://example.com/shop/api.git' },
  })
  const helper = await setUp()
  withLanes(helper)
  movedApi(helper, ['7652c3e'], 'https::https://deploy:s3cret@example.com/shop/api.git')
  expect(parse(await setProfile(helper.ports(), CALL, MOVE_API))).toMatchObject({
    origin: { api: 'https::https://example.com/shop/api.git' },
  })
})

// Catches a new path below the top of its checkout, which lane_open then refuses for each worktree, and a checkout
// without the default branch main of the row, which a landing then names.
test('profile_set refuses the path /moved/shop-api/src below the top of its checkout, and /moved/shop-api while it lacks the branch main', async () => {
  const world = await setUp()
  withLanes(world)
  movedApi(world, ['7652c3e'])
  world.script(['git', '-C', '/moved/shop-api/src', 'rev-parse', '--show-toplevel'], {
    exitCode: 0,
    stdout: '/moved/shop-api\n',
    stderr: '',
  })
  const below = { code: [{ name: 'api', path: '/moved/shop-api/src' }] }
  await expect(setProfile(world.ports(), CALL, below)).rejects.toThrow('/moved/shop-api/src')
  world.script(['git', '-C', '/moved/shop-api', 'rev-parse', '--verify'], { exitCode: 1, stdout: '', stderr: '' })
  await expect(setProfile(world.ports(), CALL, MOVE_API)).rejects.toThrow('main')
})

// Catches a move under a prepared run of lane 012, whose spawn would then start in a folder of the old path.
test('profile_set refuses the path /moved/shop-api of api while lane 012 holds the prepared run 012/-/read/1', async () => {
  const world = await setUp()
  withLanes(world)
  movedApi(world, ['7652c3e'])
  const state = await laneState(world, `${LANES}/012-batch-15-api`)
  const run: Dispatch = { state: 'prepared', role: 'reader', model: 'opus', brief: 'pipeline/b.md' }
  world.put(`${LANES}/012-batch-15-api/ledger/state.yaml`, print({ ...state, dispatches: { '012/-/read/1': run } }))
  await expect(setProfile(world.ports(), CALL, MOVE_API)).rejects.toThrow('012/-/read/1')
})

// Catches a staffing change that takes back the pass, which holds no fact of the staffing, a change of gates.full that
// leaves it, a take-back in a closed lane, one for a key that plan_check does not read, and a commit of project.yaml
// alone, whose checkout holds the pass that the profile in it took back.
test('profile_set keeps the pass of open lane 012 for landing.push and a new implementer model, takes it back for gates.full and commits its folder, and keeps that of lane 011', async () => {
  const world = await setUp({ ...SET_UP, code: [API, WEB] })
  withLanes(world)
  const committed: string[][] = []
  world.script([...GIT, 'commit'], argv => {
    committed.push(argv.slice(argv.indexOf('--') + 1))
    return { exitCode: 0, stdout: '', stderr: '' }
  })
  const passOf = async (folder: string): Promise<string | undefined> =>
    (parse(await world.files.read(`${LANES}/${folder}/ledger/state.yaml`)) as State).plan_checked
  expect(parse(await setProfile(world.ports(), CALL, { landing: { push: 'go' } }))).toEqual({ changed: ['landing.push'] })
  const restaffed = parse(await setProfile(world.ports(), CALL, { staffing: { runs: { implement: 'claude-fable-5-2' } } }))
  expect(restaffed).toEqual({ changed: ['staffing.runs.implement'] })
  expect(await passOf('012-batch-15-api')).toBe(SHA)
  const answer = parse(await setProfile(world.ports(), CALL, { gates: { full: 'make gate-all' } }))
  expect(answer).toEqual({ changed: ['gates.full'], plan_check: [12] })
  expect(await passOf('012-batch-15-api')).toBeUndefined()
  expect(await passOf('011-batch-15-web')).toBe(SHA)
  expect(committed).toEqual([
    ['pipeline/project.yaml'],
    ['pipeline/project.yaml'],
    ['pipeline/project.yaml', 'pipeline/lanes/012-batch-15-api'],
  ])
})

// The flow mapping of task 7 in the state of lane 012 never closes, as after a hand edit gone wrong. Catches a change
// of gates.full that skips the lane and commits, so that its pass of plan_check under make gate holds again once the
// file reads, and a refusal of a change that reaches no lane.
test('profile_set refuses gates.full make gate-all while the state of open lane 012 does not parse, keeps make gate, and takes landing.push', async () => {
  const world = await setUp({ ...SET_UP, code: [API, WEB] })
  withLanes(world)
  world.put(`${LANES}/012-batch-15-api/ledger/state.yaml`, `stage: tasks\nplan_checked: ${SHA}\ntasks: {7: {state: open\n`)
  await expect(setProfile(world.ports(), CALL, { gates: { full: 'make gate-all' } })).rejects.toThrow('lane 012')
  expect((await profileOf(world)).gates.full).toBe('make gate')
  expect(parse(await setProfile(world.ports(), CALL, { landing: { push: 'go' } }))).toEqual({ changed: ['landing.push'] })
})

// Catches a patch tool that loads the profile through its own check, and so cannot repair a hand edit that fails it,
// and the key project, which no input of the call can give back.
test('profile_set repairs a profile whose floor ultra is of no known family and whose key project is gone with the floor opus', async () => {
  const broken: Record<string, unknown> = { ...SET_UP, staffing: { ...SET_UP.staffing, floor: 'ultra' } }
  delete broken['project']
  const world = await setUp(broken)
  await setProfile(world.ports(), CALL, { staffing: { floor: 'opus' } })
  const repaired = await profileOf(world)
  expect(repaired.staffing.floor).toBe('opus')
  expect(repaired.project).toBe('product')
})

const CHOICES: Profile['choices'] = {
  merges: 'host',
  pull_requests: 'one',
  reaction: 'fix',
  size_target: 300,
  staffing: 'product-default',
  trusted_accounts: [],
}

// Catches a patch that merges gates, landing and staffing alone, with which no call could give a profile on record
// that lacks the block choices its six keys.
test('profile_set gives a profile on record without choices the block of the call, and a call with no key then changes nothing', async () => {
  const lacking: Record<string, unknown> = { ...SET_UP }
  delete lacking['choices']
  const world = await setUp(lacking)
  expect(parse(await setProfile(world.ports(), CALL, { choices: CHOICES }))).toEqual({ changed: ['choices'] })
  expect((await profileOf(world)).choices).toEqual(CHOICES)
  expect(parse(await setProfile(world.ports(), CALL, {}))).toEqual({ changed: [] })
})

// Catches a size_target that the shape and the type let a profile lack, a key of the block that the loop over
// PROFILE_WORDS does not read. The test above is its passing side.
test('profile_set refuses a block without size_target for a profile on record without choices, names choices.size_target and leaves project.yaml as it was', async () => {
  const lacking: Record<string, unknown> = { ...SET_UP }
  delete lacking['choices']
  const world = await setUp(lacking)
  const before = await world.files.read('/product/pipeline/project.yaml')
  const choices = {
    merges: 'host',
    pull_requests: 'one',
    reaction: 'fix',
    staffing: 'product-default',
    trusted_accounts: [],
  }
  await expect(setProfile(world.ports(), CALL, { choices })).rejects.toThrow('choices.size_target')
  expect(await world.files.read('/product/pipeline/project.yaml')).toBe(before)
})

// The one checkout of the repository is on the branch old, made before the profile, and main holds the records with no
// checkout. Catches a profile_set that keeps a lookup of its own, which sends the controller to project_init, whose
// refusal names the branch one call later.
test('profile_set with product /product names the branch main, which holds the profile, while the checkout is on old', async () => {
  const world = new World()
  productAt(world, '/product', 'old')
  world.script(['git', '-C', '/product', 'for-each-ref'], { exitCode: 0, stdout: 'refs/heads/main\nrefs/heads/old\n', stderr: '' })
  world.script(['git', '-C', '/product', 'cat-file'], argv => ({
    exitCode: argv.includes('refs/heads/main:pipeline/project.yaml') ? 0 : 1,
    stdout: '',
    stderr: '',
  }))
  const input = { product: '/product', landing: { push: 'go' } }
  await expect(setProfile(world.ports(), CALL, input)).rejects.toThrow('branch main')
})

// Catches a second project_init that writes the whole profile of its input over the profile on record.
test('project_init refuses a product whose project.yaml holds a profile, names profile_set and leaves the file as it was', async () => {
  const world = await setUp()
  const before = await world.files.read('/product/pipeline/project.yaml')
  await expect(initProject(world.ports(), CALL, INIT)).rejects.toThrow('profile_set')
  expect(await world.files.read('/product/pipeline/project.yaml')).toBe(before)
})
