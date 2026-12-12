import { expect, test } from 'claude-code/testing'
import { sendInbox } from '../hooks/core/inbox'
import type { Call } from '../hooks/core/ports'
import { bind, initProject, type Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { addItem, loadHeads, putItem, setItem } from '../hooks/core/registry'
import { addRuling } from '../hooks/core/rulings'
import { TOOLS } from '../hooks/core/tools'
import type { Profile } from '../hooks/core/types'
import { parse } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneStateText } from './support/records'

const PROJECT: Project = {
  product: '/product',
  gitDir: '/product/.git',
  branch: 'main',
  profile: {} as Profile,
}
const CALL = { sessionId: 'session-1', cwd: '/product' }

test('setItem refuses closed without both a lane and a commit, and with both writes that trace', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  const { id } = await putItem(
    ports,
    PROJECT,
    {
      kind: 'defect',
      title: 'The order list jumps when it reloads',
      body: 'The sort jumps when the list reloads.',
      origin: 'controller',
    },
    null,
  )
  const close = { ids: [id], note: 'Landed with lane 012', state: 'closed' }

  await expect(setItem(ports, PROJECT, CALL, close)).rejects.toBeInstanceOf(Refusal)
  await expect(setItem(ports, PROJECT, CALL, { ...close, target: { lane: 12 } })).rejects.toBeInstanceOf(Refusal)
  await expect(setItem(ports, PROJECT, CALL, { ...close, commit: 'd8da15bc7' })).rejects.toBeInstanceOf(Refusal)
  await setItem(ports, PROJECT, CALL, { ...close, target: { lane: 12 }, commit: 'd8da15bc7' })

  const [head] = await loadHeads(ports, PROJECT)
  expect(head).toMatchObject({ state: 'closed', target: { lane: 12 } })
  expect(head?.history).toEqual([
    { at: '2026-11-17T02:00Z', state: 'closed', note: 'Landed with lane 012', commit: 'd8da15bc7' },
  ])
})

test('setItem refuses to take the lane from a closed item and takes a note that keeps it', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = {
    kind: 'defect',
    title: 'Totals round twice',
    body: 'The invoice differs.',
    origin: 'controller',
  } as const
  const { id } = await putItem(ports, PROJECT, item, null)
  const close = { ids: [id], note: 'Landed', state: 'closed', target: { lane: 12 }, commit: 'd8da15bc7' }
  await setItem(ports, PROJECT, CALL, close)

  await expect(
    setItem(ports, PROJECT, CALL, { ids: [id], note: 'Moved', target: { lane: null } }),
  ).rejects.toBeInstanceOf(Refusal)
  await setItem(ports, PROJECT, CALL, { ids: [id], note: 'Checked again' })

  const [head] = await loadHeads(ports, PROJECT)
  expect(head).toMatchObject({ state: 'closed', target: { lane: 12 } })
})

test("setItem refuses a drop without the owner's words and drops the item with them", async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = {
    kind: 'idea',
    title: 'Sort the orders by price',
    body: 'They sort by date.',
    origin: 'controller',
  } as const
  const { id } = await putItem(ports, PROJECT, item, null)
  const drop = { ids: [id], note: 'The owner dropped it', state: 'dropped' }

  await expect(setItem(ports, PROJECT, CALL, drop)).rejects.toBeInstanceOf(Refusal)
  await setItem(ports, PROJECT, CALL, { ...drop, words: 'leave the price sort' })

  const [head] = await loadHeads(ports, PROJECT)
  expect(head).toMatchObject({ state: 'dropped' })
})

// Catches an answer that prints the one row of a list of one without items, and one that prints the head with its
// history, which grows with each change of the item.
test('register_set answers the id, the state and the target of R-0001 and not its history', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = {
    kind: 'defect',
    title: 'Totals round twice',
    body: 'The invoice differs.',
    origin: 'controller',
  } as const
  await putItem(ports, PROJECT, item, null)
  const answer = await setItem(ports, PROJECT, CALL, {
    ids: ['R-0001'],
    note: 'Taken up by lane 012',
    target: { lane: 12 },
  })
  expect(parse(answer)).toEqual({ items: [{ id: 'R-0001', state: 'open', target: { prep: null, lane: 12 } }] })
})

// Catches a loop that changes the first id alone, a list that changes R-0001 twice because ids names it twice, and an
// answer that names one item of two.
test('register_set with the ids R-0001, R-0002 and R-0001 drops each once on the words of the owner', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = { kind: 'idea', body: 'They sort by date.', origin: 'controller' } as const
  await putItem(ports, PROJECT, { ...item, title: 'Sort the orders by price' }, null)
  await putItem(ports, PROJECT, { ...item, title: 'Sort the orders by name' }, null)

  const answer = await setItem(ports, PROJECT, CALL, {
    ids: ['R-0001', 'R-0002', 'R-0001'],
    note: 'The owner dropped both',
    state: 'dropped',
    words: 'leave the sorts',
  })

  const line = { at: '2026-11-17T02:00Z', state: 'dropped', note: 'The owner dropped both', words: 'leave the sorts' }
  expect((await loadHeads(ports, PROJECT)).map(head => [head.id, head.state, head.history])).toEqual([
    ['R-0001', 'dropped', [line]],
    ['R-0002', 'dropped', [line]],
  ])
  expect(parse(answer)).toEqual({
    items: [
      { id: 'R-0001', state: 'dropped', target: { prep: null, lane: null } },
      { id: 'R-0002', state: 'dropped', target: { prep: null, lane: null } },
    ],
  })
})

// Catches a list that commits each item on its own, so that a refusal behind the first item leaves half of the change
// on record.
test('register_set with the ids R-0001 and R-0009, which the register lacks, is refused and leaves R-0001 open', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = {
    kind: 'idea',
    title: 'Sort the orders by price',
    body: 'They sort by date.',
    origin: 'controller',
  } as const
  await putItem(ports, PROJECT, item, null)

  const refused = await setItem(ports, PROJECT, CALL, {
    ids: ['R-0001', 'R-0009'],
    note: 'The owner dropped both',
    state: 'dropped',
    words: 'leave the sorts',
  }).catch((error: unknown) => error)

  expect(refused).toBeInstanceOf(Refusal)
  expect((refused as Refusal).message).toContain('R-0009')
  const [head] = await loadHeads(ports, PROJECT)
  expect(head).toMatchObject({ state: 'open', history: [] })
})

test('the register index lists the open item and leaves the closed and the dropped one out of the table', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = { kind: 'defect', body: 'The invoice differs.', origin: 'controller' } as const
  await putItem(ports, PROJECT, { ...item, title: 'Totals round twice' }, null)
  await putItem(ports, PROJECT, { ...item, title: 'The tax line is blank' }, null)
  await putItem(ports, PROJECT, { ...item, title: 'The date is off by one' }, null)
  const close = { ids: ['R-0002'], note: 'Landed', state: 'closed', target: { lane: 12 }, commit: 'd8da15bc7' }
  await setItem(ports, PROJECT, CALL, close)
  await setItem(ports, PROJECT, CALL, { ids: ['R-0003'], note: 'Dropped', state: 'dropped', words: 'leave it' })

  const index = await world.files.read('/product/pipeline/register/INDEX.md')

  expect(index).toContain('| R-0001 | open | Totals round twice |')
  expect(index).not.toContain('R-0002')
  expect(index).not.toContain('R-0003')
})

test("addItem refuses an owner item from a role agent and records the owner's words from the main loop", async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = {
    kind: 'request',
    title: 'Export the order list as CSV',
    body: 'Asked for during the walk.',
    origin: 'owner',
    words: 'give me a CSV export of the orders',
  }

  await expect(addItem(ports, PROJECT, { ...CALL, agentId: 'a1' }, item, null)).rejects.toBeInstanceOf(Refusal)
  await addItem(ports, PROJECT, CALL, item, null)

  expect((await loadHeads(ports, PROJECT)).map(head => head.origin)).toEqual([
    { by: 'owner', at: '2026-11-17T02:00Z', lane: null, words: 'give me a CSV export of the orders' },
  ])
})

test('addItem refuses words for the origin agent and takes the item of that origin without words', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  const item = { kind: 'idea', title: 'Cache the price table', body: 'Each request reads it again.', origin: 'agent' }

  await expect(addItem(ports, PROJECT, CALL, { ...item, words: 'cache it' }, null)).rejects.toBeInstanceOf(Refusal)
  await addItem(ports, PROJECT, CALL, item, null)

  expect((await loadHeads(ports, PROJECT)).map(head => head.origin.words)).toEqual([null])
})

test('register_add of the main loop records the lane that its session is bound to as the origin', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  await initProject(ports, CALL, { ...PROFILE, product: '/product' })
  await bind(ports, CALL, PROJECT, { lane: 12 })

  await TOOLS.find(tool => tool.name === 'register_add')?.run(ports, CALL, {
    kind: 'defect',
    title: 'Totals round twice',
    body: 'The cart and the invoice differ by a cent.',
    origin: 'controller',
  })

  const [head] = await loadHeads(ports, PROJECT)
  expect(head?.origin.lane).toBe(12)
})

// The run of a1 is of lane 12 in the product /other, which holds no profile, and the run of a2 of lane 12 in this
// product. Catches a call of a role agent that lands in the product of the session's folder, with the lane of a run of
// another product recorded as the origin or with none.
test('register_add of a role agent goes to the product of its run: refused for a1 of /other, lane 12 for a2', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  const ports = world.ports()
  await initProject(ports, CALL, { ...PROFILE, product: '/product' })
  await world.store.set('run/a1', { product: '/other', ref: '012/07/implement/1' })
  await world.store.set('run/a2', { product: '/product', ref: '012/07/implement/1' })
  const registerAdd = async (call: Call): Promise<string | undefined> =>
    TOOLS.find(tool => tool.name === 'register_add')?.run(ports, call, {
      kind: 'idea',
      title: 'Cache the price table',
      body: 'Each request reads it again.',
      origin: 'agent',
    })

  await expect(registerAdd({ ...CALL, agentId: 'a1' })).rejects.toThrow('/other')
  await registerAdd({ ...CALL, agentId: 'a2' })

  expect((await loadHeads(ports, PROJECT)).map(head => head.origin.lane)).toEqual([12])
})

// Catches a blank ruling that stands in for an approving review at task_close, and blank items and notes.
test('register_add, register_set, ruling_add and inbox_send refuse a text of spaces and a line break', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', laneStateText('stage: tasks\ntasks: {}\n'))
  const ports = world.ports()
  // The binding gives the note of inbox_send its sender, so that the call reaches the check of its text.
  await bind(ports, CALL, PROJECT, { lane: 11 })
  const blank = ' \n '
  const item = { kind: 'defect', title: 'Totals round twice', body: 'They differ.', origin: 'controller' } as const
  await putItem(ports, PROJECT, item, null)

  await expect(addItem(ports, PROJECT, CALL, { ...item, title: blank }, null)).rejects.toBeInstanceOf(Refusal)
  await expect(addItem(ports, PROJECT, CALL, { ...item, body: blank }, null)).rejects.toBeInstanceOf(Refusal)
  await expect(setItem(ports, PROJECT, CALL, { ids: ['R-0001'], note: blank })).rejects.toBeInstanceOf(Refusal)
  const ruling = { lane: 12, by: 'controller', text: blank, reason: 'r' }
  await expect(addRuling(ports, PROJECT, CALL, ruling)).rejects.toBeInstanceOf(Refusal)
  await expect(sendInbox(ports, PROJECT, CALL, { to: 12, text: blank })).rejects.toBeInstanceOf(Refusal)
  expect(await loadHeads(ports, PROJECT)).toHaveLength(1)
})

test('addItem whose commit fails puts the register back, so the next call takes the same id', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  world.put('/product/pipeline/register/INDEX.md', '# Register\n')
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'status'], {
    exitCode: 0,
    stdout: 'A  pipeline/register/items/R-0001.md\n',
    stderr: '',
  })
  let isSigning = false
  world.script(['git', '-C', '/product', '--literal-pathspecs', 'commit'], () =>
    isSigning
      ? { exitCode: 0, stdout: '', stderr: '' }
      : { exitCode: 1, stdout: '', stderr: 'error: cannot run ssh-keygen\n' },
  )
  const ports = world.ports()
  const item = { kind: 'idea', title: 'Cache the price table', body: 'Each request reads it again.', origin: 'agent' }

  await expect(addItem(ports, PROJECT, CALL, item, null)).rejects.toThrow('error: cannot run ssh-keygen')

  expect(await loadHeads(ports, PROJECT)).toEqual([])
  expect(await ports.files.read('/product/pipeline/register/INDEX.md')).toBe('# Register\n')
  isSigning = true
  expect(await addItem(ports, PROJECT, CALL, item, null)).toBe('id: R-0001\n')
})

const GIT = ['git', '-C', '/product', '--literal-pathspecs']
const LOCKED = {
  exitCode: 128,
  stdout: '',
  stderr: "fatal: Unable to create '/product/.git/index.lock': File exists.\n",
}
const IDEA = { kind: 'idea', title: 'Cache the price table', body: 'Each request reads it again.', origin: 'agent' }

function changedRegister(): World {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  world.script([...GIT, 'status'], { exitCode: 0, stdout: 'A  pipeline/register/items/R-0001.md\n', stderr: '' })
  return world
}

test('addItem puts the files back when a held index.lock fails git commit and git reset', async () => {
  const world = changedRegister()
  world.script([...GIT, 'commit'], LOCKED)
  world.script([...GIT, 'reset'], LOCKED)
  const ports = world.ports()

  await expect(addItem(ports, PROJECT, CALL, IDEA, null)).rejects.toThrow('pipeline/register/INDEX.md')

  expect(await loadHeads(ports, PROJECT)).toEqual([])
})

test('addItem whose git add fails puts the files back and runs no git reset', async () => {
  const world = changedRegister()
  world.script([...GIT, 'add'], LOCKED)
  let isReset = false
  world.script([...GIT, 'reset'], () => {
    isReset = true
    return { exitCode: 0, stdout: '', stderr: '' }
  })
  const ports = world.ports()

  await expect(addItem(ports, PROJECT, CALL, IDEA, null)).rejects.toThrow('git add in /product failed')

  expect(isReset).toBe(false)
  expect(await loadHeads(ports, PROJECT)).toEqual([])
})

// Git for Windows checks text out with CRLF line endings by default. Catches a head split that needs fences that end in
// LF, which fails the index of each register_add once one item has CRLF.
test('addItem lists an item with CRLF line endings in the register index', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  productAt(world)
  world.put(
    '/product/pipeline/register/items/R-0001.md',
    [
      '---',
      'id: R-0001',
      'kind: defect',
      'state: open',
      'title: Totals round twice',
      'origin: {by: controller, at: 2026-11-16T21:55Z, lane: null, words: null}',
      'target: {prep: null, lane: null}',
      'history: []',
      '---',
      '',
      'The invoice differs.',
      '',
    ].join('\r\n'),
  )
  const ports = world.ports()

  await addItem(ports, PROJECT, CALL, IDEA, null)

  expect(await ports.files.read('/product/pipeline/register/INDEX.md')).toContain(
    '| R-0001 | open | Totals round twice | none | 2026-11-16 |',
  )
})
