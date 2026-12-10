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
  const withClass = (deviations: Record<string, string>) => ({
    ...PROFILE,
    staffing: { ...PROFILE.staffing, classes: { design: deviations } },
  })

  expect(() => checkProfile(withClass({ reviewr: 'opus' }))).toThrow(Refusal)
  expect(checkProfile(withClass({ reviewer: 'opus' })).staffing.classes).toEqual({ design: { reviewer: 'opus' } })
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

// Catches an estimate below zero, which lowers the staffing estimate, a fix_rate of .nan and a fable_limit of .inf
// from a hand edit, which let staffing_apply pass an option without the owner's words, and two code entries that lanes
// cannot tell apart.
test('checkProfile refuses a reviewer estimate of -1, a fix_rate NaN, a fable_limit Infinity and two code repositories named api, and passes api and web', () => {
  const estimates = { ...PROFILE.staffing.estimates, reviewer: -1 }
  expect(() => checkProfile({ ...PROFILE, staffing: { ...PROFILE.staffing, estimates } })).toThrow(Refusal)
  const nanRate = { ...PROFILE.staffing.estimates, fix_rate: Number.NaN }
  expect(() => checkProfile({ ...PROFILE, staffing: { ...PROFILE.staffing, estimates: nanRate } })).toThrow(Refusal)
  expect(() => checkProfile({ ...PROFILE, staffing: { ...PROFILE.staffing, fable_limit: Number.POSITIVE_INFINITY } })).toThrow(Refusal)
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

// The kit template holds a blank folder, which resolves to the product repository. Catches a blank folder that passes
// the type check and puts each worktree into the product repository.
test('checkProfile refuses the blank worktrees folder of the code repository api', () => {
  expect(() => checkProfile({ ...PROFILE, code: [{ ...API, worktrees: '' }] })).toThrow('blank worktrees')
})

// A launcher is a name in the folder of the owner's launchers, so the path of a script is no launcher.
test('checkProfile refuses the launcher /home/me/launch.sh and the effort high and passes spare with xhigh', () => {
  const withSeats = (launcher: string, effort: string) => ({ ...PROFILE, seats: [{ name: 'main', launcher, effort }] })

  expect(() => checkProfile(withSeats('/home/me/launch.sh', 'max'))).toThrow(Refusal)
  expect(() => checkProfile(withSeats('default', 'high'))).toThrow(Refusal)
  const passed = checkProfile(withSeats('spare', 'xhigh')).seats
  expect(passed).toEqual([{ name: 'main', launcher: 'spare', effort: 'xhigh' }])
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

  await expect(initProject(ports, CALL, { ...INIT, product: 'product' })).rejects.toBeInstanceOf(Refusal)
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

// Catches a misspelt key that the patch writes beside the key it meant or drops in the merge with no word, and a whole
// list in place of the add and remove forms, which would replace the patterns.
test('profile_set refuses the key staffing.flor with a value and with null and the whole list staffing.fable_models, and leaves project.yaml as it was', async () => {
  const world = await setUp()
  const before = await world.files.read('/product/pipeline/project.yaml')
  await expect(setProfile(world.ports(), CALL, { staffing: { flor: 'opus' } })).rejects.toThrow('staffing.flor')
  await expect(setProfile(world.ports(), CALL, { staffing: { flor: null } })).rejects.toThrow('staffing.flor')
  await expect(setProfile(world.ports(), CALL, { staffing: { fable_models: ['claude-fable-6-*'] } })).rejects.toThrow('fable_models_add')
  expect(await world.files.read('/product/pipeline/project.yaml')).toBe(before)
})

// Catches a profile_set that takes fable_models_add and fable_models_remove and writes the patterns as they were,
// which checkProfile passes.
test('profile_set with fable_models_add claude-fable-6-* and fable_models_remove claude-fable-* writes the one pattern claude-fable-6-*', async () => {
  const world = await setUp()
  const staffing = { fable_models_add: ['claude-fable-6-*'], fable_models_remove: ['claude-fable-*'] }
  await setProfile(world.ports(), CALL, { staffing })
  expect((await profileOf(world)).staffing.fable_models).toEqual(['claude-fable-6-*'])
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
// also where the URL takes the form <transport>::<address> of a remote helper, as https::https://..., which git accepts.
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
  expect(parse(await setProfile(world.ports(), CALL, { landing: { push: 'never' } }))).toEqual({ changed: ['landing.push'] })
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

const FENCE = '`'.repeat(3)

// Catches a lane that keeps its applied staffing after a change of the profile puts its Fable estimate above the
// fable_limit, so its runs spend on Fable-type models with no words of the owner, and a hold of a lane whose estimate
// stays under the limit.
test('profile_set holds the applied staffing of open lane 012 for the run review on claude-fable-5-2, which puts its estimate above the fable_limit 0, and keeps it for the final-review on opus', async () => {
  const world = await setUp({ ...SET_UP, code: [API, WEB] })
  withLanes(world)
  const lane = `${LANES}/012-batch-15-api`
  world.put(
    `${lane}/ledger/state.yaml`,
    laneStateText('stage: tasks\ntasks: {}\nstaffing: {state: applied, option: product-default, estimate: 0}\n'),
  )
  world.put(
    `${lane}/plan.md`,
    [
      `${FENCE}yaml`,
      'outline:',
      '  tasks:',
      '    - {id: 7, title: Stable sort key for the order list, class: design}',
      '  options:',
      '    - {name: product-default}',
      FENCE,
      '',
    ].join('\n'),
  )
  const staffingOf = async (): Promise<State['staffing']> =>
    (parse(await world.files.read(`${lane}/ledger/state.yaml`)) as State).staffing
  await setProfile(world.ports(), CALL, { staffing: { runs: { 'final-review': 'opus' } } })
  expect(await staffingOf()).toMatchObject({ state: 'applied', estimate: 0 })
  const answer = parse(await setProfile(world.ports(), CALL, { staffing: { runs: { review: 'claude-fable-5-2' } } }))
  expect(answer).toMatchObject({ staffing: [12] })
  expect(await staffingOf()).toMatchObject({ state: 'waiting', option: 'product-default', estimate: 1 })
})

/**
 * Lane 012 of `withLanes` with the outline of task 7 of the class design and the flow mapping `staffing` as its
 * staffing, and a reader of the staffing of its state.
 */
function withStaffedLane(world: World, staffing: string): () => Promise<State['staffing']> {
  withLanes(world)
  const lane = `${LANES}/012-batch-15-api`
  world.put(`${lane}/ledger/state.yaml`, laneStateText(`stage: tasks\ntasks: {}\nstaffing: {${staffing}}\n`))
  world.put(
    `${lane}/plan.md`,
    [
      `${FENCE}yaml`,
      'outline:',
      '  tasks:',
      '    - {id: 7, title: Stable sort key for the order list, class: design}',
      '  options:',
      '    - {name: product-default}',
      FENCE,
      '',
    ].join('\n'),
  )
  return async () => (parse(await world.files.read(`${lane}/ledger/state.yaml`)) as State).staffing
}

// Catches a comparison against the limit alone, which holds the lane at 1, and an off-by-one at the approved figure.
test("profile_set keeps the applied staffing of lane 012 with the owner's words at the approved estimate 1 and holds it without them at 2", async () => {
  const world = await setUp({ ...SET_UP, code: [API, WEB] })
  const staffingOf = withStaffedLane(world, 'state: applied, option: product-default, estimate: 1, words: go')
  await setProfile(world.ports(), CALL, { staffing: { runs: { review: 'claude-fable-5-2' } } })
  expect(await staffingOf()).toEqual({ state: 'applied', option: 'product-default', estimate: 1, words: 'go' })
  await setProfile(world.ports(), CALL, { staffing: { estimates: { reviewer: 2 } } })
  expect(await staffingOf()).toEqual({ state: 'waiting', option: 'product-default', estimate: 2 })
})

// Catches a rule that drops the condition of the words, which compares 1 with 3 and keeps the lane applied.
test('profile_set holds the applied staffing of lane 012 without words at the estimate 1 above the limit 0, though its record holds 3', async () => {
  const world = await setUp({ ...SET_UP, code: [API, WEB], staffing: { ...SET_UP.staffing, fable_limit: 5 } })
  const staffingOf = withStaffedLane(world, 'state: applied, option: product-default, estimate: 3')
  const change = { fable_limit: 0, runs: { review: 'claude-fable-5-2' } }
  await setProfile(world.ports(), CALL, { staffing: change })
  expect(await staffingOf()).toEqual({ state: 'waiting', option: 'product-default', estimate: 1 })
})

// Catches a hold at an estimate that the limit lets pass, which the next staffing_propose would lift without the
// owner's words.
test("profile_set keeps the applied staffing of lane 012 with the owner's words at the estimate 2 under the limit 5, though the words approved 1", async () => {
  const world = await setUp({ ...SET_UP, code: [API, WEB], staffing: { ...SET_UP.staffing, fable_limit: 5 } })
  const staffingOf = withStaffedLane(world, 'state: applied, option: product-default, estimate: 1, words: go')
  const change = { runs: { review: 'claude-fable-5-2' }, estimates: { reviewer: 2 } }
  await setProfile(world.ports(), CALL, { staffing: change })
  expect(await staffingOf()).toEqual({ state: 'applied', option: 'product-default', estimate: 1, words: 'go' })
})

// The flow mapping of task 7 in the outline of lane 012 never closes. Catches a hold of the lane, which dispatch then
// keeps for each run of the lane, the outline author's included, while staffing_propose and staffing_apply refuse a
// lane with no outline, so that no call releases it.
test('profile_set refuses a staffing change while the outline of open lane 012 does not parse, and lane 012 stays applied', async () => {
  const world = await setUp({ ...SET_UP, code: [API, WEB] })
  withLanes(world)
  const lane = `${LANES}/012-batch-15-api`
  world.put(
    `${lane}/ledger/state.yaml`,
    laneStateText('stage: tasks\ntasks: {}\nstaffing: {state: applied, option: product-default, estimate: 0}\n'),
  )
  world.put(
    `${lane}/plan.md`,
    [`${FENCE}yaml`, 'outline:', '  tasks:', '    - {id: 7, title: Stable sort key, class: design', FENCE, ''].join('\n'),
  )
  await expect(setProfile(world.ports(), CALL, { staffing: { runs: { 'final-review': 'opus' } } })).rejects.toThrow('lane 012')
  expect((parse(await world.files.read(`${lane}/ledger/state.yaml`)) as State).staffing).toMatchObject({ state: 'applied' })
})

// The flow mapping of task 7 in the state of lane 012 never closes, as after a hand edit gone wrong. Catches a change of
// gates.full that skips the lane and commits, so that its pass of plan_check under make gate holds again once the file
// reads, and a refusal of a change that reaches no lane.
test('profile_set refuses gates.full make gate-all while the state of open lane 012 does not parse, keeps make gate, and takes landing.push', async () => {
  const world = await setUp({ ...SET_UP, code: [API, WEB] })
  withLanes(world)
  world.put(`${LANES}/012-batch-15-api/ledger/state.yaml`, `stage: tasks\nplan_checked: ${SHA}\ntasks: {7: {state: open\n`)
  await expect(setProfile(world.ports(), CALL, { gates: { full: 'make gate-all' } })).rejects.toThrow('lane 012')
  expect((await profileOf(world)).gates.full).toBe('make gate')
  expect(parse(await setProfile(world.ports(), CALL, { landing: { push: 'never' } }))).toEqual({ changed: ['landing.push'] })
})

// Catches a patch tool that loads the profile through its own check, and so cannot repair a hand edit that fails it,
// and the key project, which no input of the call can give back.
test('profile_set repairs a profile whose fable_limit reads .nan and whose key project is gone with the fable_limit 0', async () => {
  const broken: Record<string, unknown> = { ...SET_UP, staffing: { ...SET_UP.staffing, fable_limit: Number.NaN } }
  delete broken['project']
  const world = await setUp(broken)
  await setProfile(world.ports(), CALL, { staffing: { fable_limit: 0 } })
  const repaired = await profileOf(world)
  expect(repaired.staffing.fable_limit).toBe(0)
  expect(repaired.project).toBe('product')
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
  const input = { product: '/product', landing: { push: 'never' } }
  await expect(setProfile(world.ports(), CALL, input)).rejects.toThrow('branch main')
})

// Catches a second project_init that writes the whole profile of its input over the profile on record.
test('project_init refuses a product whose project.yaml holds a profile, names profile_set and leaves the file as it was', async () => {
  const world = await setUp()
  const before = await world.files.read('/product/pipeline/project.yaml')
  await expect(initProject(world.ports(), CALL, INIT)).rejects.toThrow('profile_set')
  expect(await world.files.read('/product/pipeline/project.yaml')).toBe(before)
})
