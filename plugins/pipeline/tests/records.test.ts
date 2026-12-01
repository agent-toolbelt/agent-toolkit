import { expect, test } from 'claude-code/testing'
import { appendLine, readYaml, writeYaml } from '../hooks/core/records'
import { World } from './support/fakes'

const JOURNAL = '/product/pipeline/lanes/012-api/ledger/journal.yaml'

test('appendLine onto an empty list that writeYaml wrote leaves a list of the one entry', async () => {
  const ports = new World().ports()
  await writeYaml(ports, JOURNAL, [])

  await appendLine(ports, JOURNAL, { at: '2026-11-16T21:55Z', event: 'run' })

  expect(await readYaml(ports, JOURNAL)).toEqual([{ at: '2026-11-16T21:55Z', event: 'run' }])
})

// Catches an append that parses no head and so puts a block entry after the flow list [] of a commented empty journal,
// which leaves a journal that does not parse.
test('appendLine onto [] with a comment leaves a list of the one entry', async () => {
  const world = new World()
  world.put(JOURNAL, '[] # no entries yet\n')
  await appendLine(world.ports(), JOURNAL, { at: '2026-11-16T21:55Z', event: 'run' })
  expect(await readYaml(world.ports(), JOURNAL)).toEqual([{ at: '2026-11-16T21:55Z', event: 'run' }])
})

// Catches an append that puts a block entry after a flow list with entries, which leaves a journal that does not parse.
test('appendLine refuses a flow list with entries by the path of the file', async () => {
  const world = new World()
  world.put(JOURNAL, '[{at: 2026-11-16T09:00Z, event: open}]\n')

  await expect(appendLine(world.ports(), JOURNAL, { at: '2026-11-16T21:55Z', event: 'run' })).rejects.toThrow(JOURNAL)
})

// Catches a refusal of each list with entries that the parse reads, which would refuse a block list whose last line is
// a comment.
test('appendLine onto a block list that ends in a comment line leaves the list with the entry added', async () => {
  const world = new World()
  world.put(JOURNAL, '- {at: 2026-11-16T09:00Z, event: open}\n# the lane opened\n')

  await appendLine(world.ports(), JOURNAL, { at: '2026-11-16T21:55Z', event: 'run' })

  expect(await readYaml(world.ports(), JOURNAL)).toEqual([
    { at: '2026-11-16T09:00Z', event: 'open' },
    { at: '2026-11-16T21:55Z', event: 'run' },
  ])
})

test('readYaml keeps a date written by hand as its text', async () => {
  const world = new World()
  world.put('/product/pipeline/lanes/012-api/plan.yaml', 'due: 2026-11-16\n')

  expect(await readYaml(world.ports(), '/product/pipeline/lanes/012-api/plan.yaml')).toEqual({ due: '2026-11-16' })
})
