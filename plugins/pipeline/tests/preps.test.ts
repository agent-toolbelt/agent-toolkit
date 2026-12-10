import { expect, test } from 'claude-code/testing'
import type { Ports } from '../hooks/core/ports'
import { setPrep } from '../hooks/core/preps'
import type { Project } from '../hooks/core/project'
import { readYaml } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import { loadHeads, putItem, setItem } from '../hooks/core/registry'
import type { PrepFile, Profile } from '../hooks/core/types'
import { parse } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { laneStateText } from './support/records'

const PROJECT: Project = {
  product: '/product',
  gitDir: '/product/.git',
  branch: 'main',
  profile: {} as Profile,
}
const CALL = { sessionId: 'session-1', cwd: '/product' }
const LANE_12 = '/product/pipeline/lanes/012-batch-15-api'
const PREP_FILE = '/product/pipeline/preps/batch-15/prep.yaml'
const TWO_ROWS = [
  'prep: batch-15',
  'state: handed-over',
  'scope: []',
  'lanes:',
  '  - {name: batch-15-api, handover: handover-api.md, lane: 12}',
  '  - {name: batch-15-web, handover: handover-web.md, lane: null}',
  'next: null',
  '',
].join('\n')
const prepOf = async (ports: Ports): Promise<PrepFile> => (await readYaml(ports, PREP_FILE)) as PrepFile

test('setPrep refuses two lane rows of one name and takes rows of two names', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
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
  productAt(world)
  const ports = world.ports()

  await expect(setPrep(ports, PROJECT, CALL, { name: '015' })).rejects.toBeInstanceOf(Refusal)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15' })

  expect(await world.files.exists('/product/pipeline/preps/015/prep.yaml')).toBe(false)
  expect(await readYaml(ports, '/product/pipeline/preps/batch-15/prep.yaml')).toMatchObject({ prep: 'batch-15' })
})

test('setPrep writes the register index with the item that enters its scope as assigned', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = {
    kind: 'defect',
    title: 'Totals round twice',
    body: 'The invoice differs.',
    origin: 'controller',
  } as const
  await putItem(ports, PROJECT, item, null)

  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_add: ['R-0001'] })

  expect(await world.files.read('/product/pipeline/register/INDEX.md')).toContain('| R-0001 | assigned |')
})

test('setPrep keeps a closed item of its scope and refuses a closed item that enters it', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = { kind: 'defect', body: 'The invoice differs.', origin: 'controller' } as const
  for (const title of ['Totals round twice', 'The tax line is blank', 'The date is off by one']) {
    await putItem(ports, PROJECT, { ...item, title }, null)
  }
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_add: ['R-0001'] })
  const close = { note: 'Landed', state: 'closed', target: { lane: 12 }, commit: 'd8da15bc7' }
  for (const id of ['R-0001', 'R-0003']) await setItem(ports, PROJECT, CALL, { ...close, id })

  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_add: ['R-0002'] })
  const closed = { name: 'batch-15', scope_add: ['R-0003'] }
  await expect(setPrep(ports, PROJECT, CALL, closed)).rejects.toBeInstanceOf(Refusal)

  const prep = (await readYaml(ports, '/product/pipeline/preps/batch-15/prep.yaml')) as { scope: string[] }
  expect(prep.scope).toEqual(['R-0001', 'R-0002'])
})

// Catches a next step that no call can clear.
test('setPrep clears next with a text of spaces and keeps it when the call leaves next out', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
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
  productAt(world)
  world.put(`${LANE_12}/lane.yaml`, 'lane: 12\nkind: plan\n')
  world.put(`${LANE_12}/ledger/state.yaml`, laneStateText('stage: tasks\ntasks: {}\n'))
  const ports = world.ports()
  const item = { kind: 'defect', body: 'The invoice differs.', origin: 'controller' } as const
  await putItem(ports, PROJECT, { ...item, title: 'Totals round twice' }, null)
  await putItem(ports, PROJECT, { ...item, title: 'The tax line is blank' }, null)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_add: ['R-0001', 'R-0002'] })

  await setItem(ports, PROJECT, CALL, { id: 'R-0001', note: 'taken up by lane 012', target: { lane: 12 } })
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_remove: ['R-0001', 'R-0002'] })
  expect((await loadHeads(ports, PROJECT)).map(head => [head.state, head.target])).toEqual([
    ['assigned', { prep: null, lane: 12 }],
    ['open', { prep: null, lane: null }],
  ])
})

// Lane 12 took R-0001 up, and a hand edit left its state a text that does not parse.
// Catches a scope removal that reads such a lane as closed, and so opens the item R-0001 that lane 12 may still hold.
test('setPrep refuses scope_remove of R-0001, which lane 12 holds, with lane 012 named while the state of lane 12 does not parse', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put(`${LANE_12}/lane.yaml`, 'lane: 12\nkind: plan\n')
  world.put(`${LANE_12}/ledger/state.yaml`, laneStateText('stage: tasks\ntasks: {}\n'))
  const ports = world.ports()
  const item = { kind: 'defect', title: 'Totals round twice', body: 'The invoice differs.', origin: 'controller' } as const
  await putItem(ports, PROJECT, item, null)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_add: ['R-0001'] })
  await setItem(ports, PROJECT, CALL, { id: 'R-0001', note: 'taken up by lane 012', target: { lane: 12 } })
  world.put(`${LANE_12}/ledger/state.yaml`, 'stage: [tasks\n')
  await expect(setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_remove: ['R-0001'] })).rejects.toThrow('lane 012')
  expect((await loadHeads(ports, PROJECT)).map(head => head.state)).toEqual(['assigned'])
})

// Lane 12 took R-0001 up and closed without delivering it.
// Catches an item left assigned to a closed lane, which can no longer take it up.
test('setPrep opens R-0001 with no target when it leaves the scope and lane 12, which holds it, has closed', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put(`${LANE_12}/lane.yaml`, 'lane: 12\nkind: plan\n')
  const closed = 'closed: {landed: 9f1c2d3e4b5a, at: 2026-11-17T07:00Z}\n'
  world.put(`${LANE_12}/ledger/state.yaml`, laneStateText(`stage: tasks\ntasks: {}\n${closed}`))
  const ports = world.ports()
  const item = {
    kind: 'defect',
    title: 'Totals round twice',
    body: 'The invoice differs.',
    origin: 'controller',
  } as const
  await putItem(ports, PROJECT, item, null)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_add: ['R-0001'] })
  await setItem(ports, PROJECT, CALL, { id: 'R-0001', note: 'taken up by lane 012', target: { lane: 12 } })

  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_remove: ['R-0001'] })
  expect((await loadHeads(ports, PROJECT)).map(head => [head.state, head.target])).toEqual([
    ['open', { prep: null, lane: null }],
  ])
})

// Catches a remove of an id that the scope lacks, which the call would skip while the caller reads the scope as
// changed.
test('prep_set refuses scope_remove of R-0009, which the scope lacks, and leaves the scope and the register as they were', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = { kind: 'defect', title: 'Totals round twice', body: 'The invoice differs.', origin: 'controller' } as const
  await putItem(ports, PROJECT, item, null)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_add: ['R-0001'] })
  await expect(setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_remove: ['R-0001', 'R-0009'] })).rejects.toThrow('R-0009')
  expect((await prepOf(ports)).scope).toEqual(['R-0001'])
  expect((await loadHeads(ports, PROJECT)).map(head => head.state)).toEqual(['assigned'])
})

// R-0001 is in the scope, so the refusal of a remove of an id that the scope lacks cannot name it.
// Catches the dropped check of an id in both inputs, with which the call passes.
test('prep_set refuses R-0001 in scope_add and in scope_remove and leaves the scope', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = { kind: 'defect', title: 'Totals round twice', body: 'The invoice differs.', origin: 'controller' } as const
  await putItem(ports, PROJECT, item, null)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', scope_add: ['R-0001'] })
  const both = { name: 'batch-15', scope_add: ['R-0001'], scope_remove: ['R-0001'] }
  await expect(setPrep(ports, PROJECT, CALL, both)).rejects.toThrow('R-0001')
  expect((await prepOf(ports)).scope).toEqual(['R-0001'])
})

// Catches a rows patch that replaces the list, which drops batch-15-web, one that drops the lane number of a row it
// changes, and a remove that keeps the row.
test('a lanes row of batch-15-api with a new handover keeps its lane 12, and lanes_remove takes batch-15-web out', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put(PREP_FILE, TWO_ROWS)
  const ports = world.ports()
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', lanes: [{ name: 'batch-15-api', handover: 'handover-api-2.md' }] })
  expect((await prepOf(ports)).lanes).toEqual([
    { name: 'batch-15-api', handover: 'handover-api-2.md', lane: 12 },
    { name: 'batch-15-web', handover: 'handover-web.md', lane: null },
  ])
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', lanes_remove: ['batch-15-web'] })
  expect((await prepOf(ports)).lanes).toEqual([{ name: 'batch-15-api', handover: 'handover-api-2.md', lane: 12 }])
})

// Catches a new row with no handover, which the author's brief would read as a hand-over file that does not exist. The
// rows form takes a partial row for a name on record, so the check of a new row is its own.
test('prep_set refuses the new lanes row batch-15-ios with no handover and leaves prep.yaml as it was', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put(PREP_FILE, TWO_ROWS)
  const ports = world.ports()
  await expect(setPrep(ports, PROJECT, CALL, { name: 'batch-15', lanes: [{ name: 'batch-15-ios', lane: 14 }] })).rejects.toThrow('batch-15-ios')
  expect(await world.files.read(PREP_FILE)).toBe(TWO_ROWS)
})

// Catches an answer that prints the whole prep, with the scope and the lane rows that the caller sent itself and the
// dispatches and the usage that grow with each run.
test('prep_set with the state index answers the prep and the one changed path state', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put(
    PREP_FILE,
    'prep: batch-15\nstate: collect\nscope: []\nlanes: []\nnext: null\n' +
      'dispatches: {batch-15/-/collect/1: {state: ended, role: reader, model: opus, brief: /product/b.md}}\n' +
      'usage: {reader: {runs: 1, in: 10, cache_write: 20, cache_read: 30, out: 40}}\n',
  )
  const answer = parse(await setPrep(world.ports(), PROJECT, CALL, { name: 'batch-15', state: 'index' }))
  expect(answer).toEqual({ prep: 'batch-15', changed: ['state'] })
})
