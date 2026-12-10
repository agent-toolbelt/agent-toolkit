import { expect, test } from 'claude-code/testing'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { addRuling, loadRulings } from '../hooks/core/rulings'
import type { Profile } from '../hooks/core/types'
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

test("addRuling refuses an owner's ruling with no words and records one line with the words of one that has them", async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', laneStateText('stage: open\ntasks: {}\n'))
  const ports = world.ports()
  const ruling = { lane: 12, by: 'owner', text: 'Keep the CSV export beside the new one' }

  await expect(addRuling(ports, PROJECT, CALL, ruling)).rejects.toBeInstanceOf(Refusal)
  await addRuling(ports, PROJECT, CALL, { ...ruling, words: 'leave the old csv export in for now' })

  expect(await loadRulings(ports, '/product/pipeline/lanes/012-batch-15-api/ledger/rulings.yaml')).toEqual([
    {
      id: 'K-001',
      at: '2026-11-17T08:00Z',
      by: 'owner',
      text: 'Keep the CSV export beside the new one',
      words: 'leave the old csv export in for now',
    },
  ])
})
