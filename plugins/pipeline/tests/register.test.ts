import { expect, test } from 'claude-code/testing'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { loadHeads, putItem, setItem } from '../hooks/core/registry'
import type { Profile } from '../hooks/core/types'
import { World } from './support/fakes'

const PROJECT: Project = {
  product: '/product',
  root: '/product/pipeline',
  gitDir: '/product/.git',
  profile: {} as Profile,
}
const CALL = { sessionId: 'session-1', cwd: '/product' }

test('setItem refuses closed without both a lane and a commit, and with both leaves a closed head with that trace', async () => {
  const world = new World(Date.parse('2026-11-17T02:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()
  const { id } = await putItem(ports, PROJECT, CALL, {
    kind: 'defect',
    title: 'The order list jumps when it reloads',
    body: 'The sort jumps when the list reloads.',
    origin: 'controller',
  })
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
