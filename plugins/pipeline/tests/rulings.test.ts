import { expect, test } from 'claude-code/testing'
import type { Project } from '../hooks/core/project'
import { Refusal } from '../hooks/core/refusal'
import { addRuling, loadRulings } from '../hooks/core/rulings'
import type { Profile } from '../hooks/core/types'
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

// Catches a home that falls back to the prefix of a lane, so that the first ruling of a prep takes K-001.
test('the first ruling of the prep batch-15 takes P-001 beside lane 012, whose rulings hold K-001', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  productAt(world)
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\n')
  world.put(
    '/product/pipeline/lanes/012-batch-15-api/ledger/rulings.yaml',
    '- {id: K-001, at: 2026-11-16T08:00Z, by: controller, text: Sort by date, reason: The list reads by date}\n',
  )
  world.put('/product/pipeline/preps/batch-15/prep.yaml', 'prep: batch-15\nstate: collect\nscope: []\nlanes: []\n')
  const ports = world.ports()

  const answer = await addRuling(ports, PROJECT, CALL, {
    prep: 'batch-15',
    by: 'controller',
    text: 'Open the API lane first',
    reason: 'The app lane builds on it',
  })

  expect(parse(answer)).toEqual({ id: 'P-001' })
  expect(await loadRulings(ports, '/product/pipeline/preps/batch-15/rulings.yaml')).toEqual([
    {
      id: 'P-001',
      at: '2026-11-17T08:00Z',
      by: 'controller',
      text: 'Open the API lane first',
      reason: 'The app lane builds on it',
    },
  ])
})
