import { expect, test } from 'claude-code/testing'
import { bind, initProject, type Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { addItem, indexOf, loadHeads, putItem, setItem } from '../hooks/core/registry'
import { TOOLS } from '../hooks/core/tools'
import type { Profile } from '../hooks/core/types'
import { World } from './support/fakes'

const PROJECT: Project = {
  product: '/product',
  root: '/product/pipeline',
  gitDir: '/product/.git',
  profile: {} as Profile,
}
const CALL = { sessionId: 'session-1', cwd: '/product' }

test('setItem refuses closed without both a lane and a commit, and with both writes that trace', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()
  const { id } = await putItem(
    ports,
    PROJECT,
    CALL,
    {
      kind: 'defect',
      title: 'The order list jumps when it reloads',
      body: 'The sort jumps when the list reloads.',
      origin: 'controller',
    },
    null,
  )
  const close = { id, note: 'Landed with lane 012', state: 'closed' }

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
  world.folder('/product/.git')
  const ports = world.ports()
  const item = { kind: 'defect', title: 'Totals round twice', body: 'The invoice differs.', origin: 'controller' }
  const { id } = await putItem(ports, PROJECT, CALL, item, null)
  const close = { id, note: 'Landed', state: 'closed', target: { lane: 12 }, commit: 'd8da15bc7' }
  await setItem(ports, PROJECT, CALL, close)

  await expect(setItem(ports, PROJECT, CALL, { id, note: 'Moved', target: { lane: null } })).rejects.toBeInstanceOf(
    Refusal,
  )
  await setItem(ports, PROJECT, CALL, { id, note: 'Checked again' })

  const [head] = await loadHeads(ports, PROJECT)
  expect(head).toMatchObject({ state: 'closed', target: { lane: 12 } })
})

test("setItem refuses a drop without the owner's words and drops the item with them", async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()
  const item = { kind: 'idea', title: 'Sort the orders by price', body: 'They sort by date.', origin: 'controller' }
  const { id } = await putItem(ports, PROJECT, CALL, item, null)
  const drop = { id, note: 'The owner dropped it', state: 'dropped' }

  await expect(setItem(ports, PROJECT, CALL, drop)).rejects.toBeInstanceOf(Refusal)
  await setItem(ports, PROJECT, CALL, { ...drop, words: 'leave the price sort' })

  const [head] = await loadHeads(ports, PROJECT)
  expect(head).toMatchObject({ state: 'dropped' })
})

test('indexOf lists the open item and leaves the closed and the dropped one out of the table', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()
  const item = { kind: 'defect', body: 'The invoice differs.', origin: 'controller' }
  const ids = []
  for (const title of ['Totals round twice', 'The tax line is blank', 'The date is off by one']) {
    ids.push((await putItem(ports, PROJECT, CALL, { ...item, title }, null)).id)
  }
  const close = { note: 'Landed', state: 'closed', target: { lane: 12 }, commit: 'd8da15bc7' }
  await setItem(ports, PROJECT, CALL, { ...close, id: ids[1] })
  await setItem(ports, PROJECT, CALL, { id: ids[2], note: 'Dropped', state: 'dropped', words: 'leave it' })

  const index = indexOf(await loadHeads(ports, PROJECT))

  expect(index).toContain('| R-0001 | open | Totals round twice |')
  expect(index).not.toContain('R-0002')
  expect(index).not.toContain('R-0003')
})

test("putItem refuses an owner item from a role agent and records the owner's words from the main loop", async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  const ports = world.ports()
  const item = {
    kind: 'request',
    title: 'Export the order list as CSV',
    body: 'Asked for during the walk.',
    origin: 'owner',
    words: 'give me a CSV export of the orders',
  }

  await expect(putItem(ports, PROJECT, { ...CALL, agentId: 'a1' }, item, null)).rejects.toBeInstanceOf(Refusal)
  await putItem(ports, PROJECT, CALL, item, null)

  expect((await loadHeads(ports, PROJECT)).map(head => head.origin)).toEqual([
    { by: 'owner', at: '2026-11-17T02:00Z', lane: null, words: 'give me a CSV export of the orders' },
  ])
})

test('putItem refuses words for the origin agent and takes the item of that origin without words', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  const ports = world.ports()
  const item = { kind: 'idea', title: 'Cache the price table', body: 'Each request reads it again.', origin: 'agent' }

  await expect(putItem(ports, PROJECT, CALL, { ...item, words: 'cache it' }, null)).rejects.toBeInstanceOf(Refusal)
  await putItem(ports, PROJECT, CALL, item, null)

  expect((await loadHeads(ports, PROJECT)).map(head => head.origin.words)).toEqual([null])
})

test('register_add of the main loop records the lane that its session is bound to as the origin', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  world.folder('/product/.git')
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  const ports = world.ports()
  await initProject(ports, CALL, {
    product: '/product',
    code: [],
    gates: { full: 'make gate' },
    landing: { merge: 'ff-only', push: 'ask' },
    seats: { route: 'primary', effort: 'max' },
    staffing: {
      floor: 'opus',
      roles: { author: 'opus', implementer: 'opus', reader: 'opus', reviewer: 'opus' },
      classes: {},
      purposes: {},
      escalation: 'opus',
      fable_models: [],
      fable_limit: 0,
      estimates: { author: 1, implementer: 1, reviewer: 1, fix_rate: 0 },
    },
  })
  await bind(ports, CALL, { lane: 12 })

  await TOOLS.find(tool => tool.name === 'register_add')?.run(ports, CALL, {
    kind: 'defect',
    title: 'Totals round twice',
    body: 'The cart and the invoice differ by a cent.',
    origin: 'controller',
  })

  const [head] = await loadHeads(ports, PROJECT)
  expect(head?.origin.lane).toBe(12)
})

test('addItem whose commit fails puts the register back, so the next call takes the same id', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  world.folder('/product/.git')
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
  world.folder('/product/.git')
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

test('addItem keeps the item of a commit that landed when git rev-parse fails after it', async () => {
  const world = changedRegister()
  world.script([...GIT, 'rev-parse'], { exitCode: 128, stdout: '', stderr: 'fatal: bad object HEAD\n' })
  const ports = world.ports()

  await expect(addItem(ports, PROJECT, CALL, IDEA, null)).resolves.toBe('id: R-0001\n')

  expect((await loadHeads(ports, PROJECT)).map(head => head.id)).toEqual(['R-0001'])
})
