import { expect, test } from 'claude-code/testing'
import { checkProfile } from '../hooks/core/models'
import { bind, boundOf, initProject, type Project, projectIn } from '../hooks/core/project'
import { readYaml } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import type { Profile } from '../hooks/core/types'
import { print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { PROFILE } from './support/profile'

test('checkProfile refuses a reviewer on claude-sonnet-5 under the floor opus and passes one on opus', () => {
  const sonnet = {
    ...PROFILE,
    staffing: { ...PROFILE.staffing, roles: { ...PROFILE.staffing.roles, reviewer: 'claude-sonnet-5' } },
  }

  expect(() => checkProfile(sonnet)).toThrow(Refusal)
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

test('checkProfile refuses the purpose final-reveiw and passes final-review', () => {
  const withPurposes = (purposes: Record<string, string>) => ({
    ...PROFILE,
    staffing: { ...PROFILE.staffing, purposes },
  })

  expect(() => checkProfile(withPurposes({ 'final-reveiw': 'opus' }))).toThrow(Refusal)
  const purposes = { 'final-review': 'opus' }
  expect(checkProfile(withPurposes(purposes)).staffing.purposes).toEqual(purposes)
})

// Catches a profile check that takes the key, so that the owner reads the walk drafts as staffed by the profile.
test('checkProfile refuses the purpose walk-draft in staffing.purposes, whose runs take the model of the main loop', () => {
  const profile = { ...PROFILE, staffing: { ...PROFILE.staffing, purposes: { 'walk-draft': 'opus' } } }
  expect(() => checkProfile(profile)).toThrow('model of the main loop')
})

test('checkProfile refuses the first lane 0 and passes the first lane 1', () => {
  expect(() => checkProfile({ ...PROFILE, lanes: { first: 0 } })).toThrow(Refusal)
  expect(checkProfile({ ...PROFILE, lanes: { first: 1 } }).lanes).toEqual({ first: 1 })
})

const API = { name: 'api', path: '/work/shop-api', branch: 'main', sources: ['src'], chunks: [] }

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
  world.folder('/product/.git')
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.script([...GIT, 'status'], { exitCode: 0, stdout: 'A  pipeline/project.yaml\n', stderr: '' })
  return world
}

test('initProject leaves none of its files behind when its commit fails', async () => {
  const world = productWorld()
  world.script([...GIT, 'commit'], { exitCode: 1, stdout: '', stderr: 'error: gpg failed to sign the data\n' })
  const ports = world.ports()

  await expect(initProject(ports, CALL, INIT)).rejects.toThrow('gpg failed to sign the data')

  const paths = ['project.yaml', 'constraints.md', '.gitignore', 'register/INDEX.md']
  expect(await Promise.all(paths.map(path => ports.files.exists(`/product/pipeline/${path}`)))).toEqual([
    false,
    false,
    false,
    false,
  ])
})

test('initProject refuses a relative product path and a relative code path', async () => {
  const ports = productWorld().ports()
  const code = [{ name: 'api', path: 'shop-api', branch: 'main', sources: ['src'], chunks: [] }]

  await expect(initProject(ports, CALL, { ...INIT, product: 'product' })).rejects.toBeInstanceOf(Refusal)
  await expect(initProject(ports, CALL, { ...INIT, code })).rejects.toBeInstanceOf(Refusal)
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

test("initProject leaves the owner's ignore file as it is and writes the constraints stub that is absent", async () => {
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
  expect(committed).toEqual([['pipeline/project.yaml', 'pipeline/constraints.md', 'pipeline/register/INDEX.md']])
})

// The first lane 0 stands for a hand edit that leaves project.yaml a profile that does not read.
test('projectIn answers no project where none is set up and faults on a project.yaml that does not read', async () => {
  const world = productWorld()
  const ports = world.ports()
  expect(await projectIn(ports, '/product')).toBeUndefined()

  await ports.store.set('projects', { '/product/.git': '/product' })
  world.put('/product/pipeline/project.yaml', print({ ...PROFILE, lanes: { first: 0 } }))
  const broken = projectIn(ports, '/product')
  await expect(broken).rejects.toThrow('first lane 0')
  await expect(broken).rejects.not.toBeInstanceOf(Refusal)
})

test('boundOf answers no binding for a call in another project and the lane for one in the bound project', async () => {
  const world = productWorld()
  const ports = world.ports()
  await ports.store.set('projects', { '/product/.git': '/product' })
  const project = (product: string): Project => ({
    product,
    gitDir: `${product}/.git`,
    profile: {} as Profile,
  })
  await bind(ports, CALL, project('/product'), { lane: 12 })

  expect(await boundOf(ports, CALL, project('/other'))).toBeUndefined()
  expect(await boundOf(ports, CALL, project('/product'))).toEqual({ lane: 12 })
})
