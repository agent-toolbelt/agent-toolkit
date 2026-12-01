import { expect, test } from 'claude-code/testing'
import { setPrep } from '../hooks/core/preps'
import type { Project } from '../hooks/core/project'
import { readYaml } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import { loadHeads, putItem, setItem } from '../hooks/core/registry'
import type { PrepFile, Profile } from '../hooks/core/types'
import { World } from './support/fakes'

const PROJECT: Project = {
  product: '/product',
  gitDir: '/product/.git',
  profile: {} as Profile,
}
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE_12 = '/product/pipeline/lanes/012-batch-15-api'

test('setPrep refuses two lane rows of one name and takes rows of two names', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()
  const api = { name: 'batch-15-api', handover: 'handover-api.md' }
  const web = { name: 'batch-15-web', handover: 'handover-web.md' }

  const twice = { name: 'batch-15', lanes: [api, { ...web, name: api.name }] }
  await expect(setPrep(ports, PROJECT, CALL, twice)).rejects.toBeInstanceOf(Refusal)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', lanes: [api, web] })

  const prep = (await readYaml(ports, '/product/pipeline/preps/batch-15/prep.yaml')) as { lanes: unknown[] }
  expect(prep.lanes).toHaveLength(2)
})

test('setPrep refuses a name of digits alone, which a reference reads as a lane, and takes a name with a letter', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()

  await expect(setPrep(ports, PROJECT, CALL, { name: '015' })).rejects.toBeInstanceOf(Refusal)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15' })

  expect(await world.files.exists('/product/pipeline/preps/015/prep.yaml')).toBe(false)
  expect(await readYaml(ports, '/product/pipeline/preps/batch-15/prep.yaml')).toMatchObject({ prep: 'batch-15' })
})

test('setPrep writes the register index with the item that enters its scope as assigned', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()
  const item = {
    kind: 'defect',
    title: 'Totals round twice',
    body: 'The invoice differs.',
    origin: 'controller',
  } as const
  await putItem(ports, PROJECT, item, null)

  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope: ['R-0001'] })

  expect(await world.files.read('/product/pipeline/register/INDEX.md')).toContain('| R-0001 | assigned |')
})

test('setPrep keeps a closed item of its scope and refuses a closed item that enters it', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()
  const item = { kind: 'defect', body: 'The invoice differs.', origin: 'controller' } as const
  for (const title of ['Totals round twice', 'The tax line is blank', 'The date is off by one']) {
    await putItem(ports, PROJECT, { ...item, title }, null)
  }
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope: ['R-0001'] })
  const close = { note: 'Landed', state: 'closed', target: { lane: 12 }, commit: 'd8da15bc7' }
  for (const id of ['R-0001', 'R-0003']) await setItem(ports, PROJECT, CALL, { ...close, id })

  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope: ['R-0001', 'R-0002'] })
  const all = { name: 'batch-15', scope: ['R-0001', 'R-0002', 'R-0003'] }
  await expect(setPrep(ports, PROJECT, CALL, all)).rejects.toBeInstanceOf(Refusal)

  const prep = (await readYaml(ports, '/product/pipeline/preps/batch-15/prep.yaml')) as { scope: string[] }
  expect(prep.scope).toEqual(['R-0001', 'R-0002'])
})

// Catches a next step that no call can clear.
test('setPrep clears next with a text of spaces and keeps it when the call leaves next out', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()
  const prepNext = async (): Promise<string | null> =>
    ((await readYaml(ports, '/product/pipeline/preps/batch-15/prep.yaml')) as PrepFile).next

  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', next: 'Collect the open items.' })
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', state: 'index' })
  expect(await prepNext()).toBe('Collect the open items.')
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', next: '  ' })
  expect(await prepNext()).toBe(null)
})

// R-0001 and R-0002 are in the scope of batch-15, and lane 12 took R-0001 up.
// Catches an item that leaves a scope and reads as open while a lane holds it.
test('setPrep keeps R-0001 assigned to lane 12 when it leaves the scope, and opens R-0002, which no lane holds', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  world.put(`${LANE_12}/lane.yaml`, 'lane: 12\nkind: plan\n')
  world.put(`${LANE_12}/ledger/state.yaml`, 'stage: tasks\ntasks: {}\n')
  const ports = world.ports()
  const item = { kind: 'defect', body: 'The invoice differs.', origin: 'controller' } as const
  await putItem(ports, PROJECT, { ...item, title: 'Totals round twice' }, null)
  await putItem(ports, PROJECT, { ...item, title: 'The tax line is blank' }, null)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope: ['R-0001', 'R-0002'] })

  await setItem(ports, PROJECT, CALL, { id: 'R-0001', note: 'taken up by lane 012', target: { lane: 12 } })
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope: [] })
  expect((await loadHeads(ports, PROJECT)).map(head => [head.state, head.target])).toEqual([
    ['assigned', { prep: null, lane: 12 }],
    ['open', { prep: null, lane: null }],
  ])
})

// Lane 12 took R-0001 up and closed without delivering it.
// Catches an item left assigned to a closed lane, which can no longer take it up.
test('setPrep opens R-0001 with no target when it leaves the scope and lane 12, which holds it, has closed', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  world.put(`${LANE_12}/lane.yaml`, 'lane: 12\nkind: plan\n')
  const closed = 'closed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T07:00Z}\n'
  world.put(`${LANE_12}/ledger/state.yaml`, `stage: tasks\ntasks: {}\n${closed}`)
  const ports = world.ports()
  const item = {
    kind: 'defect',
    title: 'Totals round twice',
    body: 'The invoice differs.',
    origin: 'controller',
  } as const
  await putItem(ports, PROJECT, item, null)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope: ['R-0001'] })
  await setItem(ports, PROJECT, CALL, { id: 'R-0001', note: 'taken up by lane 012', target: { lane: 12 } })

  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope: [] })
  expect((await loadHeads(ports, PROJECT)).map(head => [head.state, head.target])).toEqual([
    ['open', { prep: null, lane: null }],
  ])
})
