import { expect, test } from 'claude-code/testing'
import type { Ports } from '../hooks/core/ports'
import { appendLine, readYaml, writeText, writeYaml } from '../hooks/core/records'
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

// Two processes write one state at once, and the mv of the first runs after the whole write of the second. Catches a
// fixed temporary path, which the second write fills and moves away, so the mv of the first finds no file.
test('writeText of process-1 lands its text after process-2 wrote the same record between its write and its mv', async () => {
  const world = new World()
  const path = '/product/pipeline/lanes/012-api/ledger/state.yaml'
  const second = { ...world.ports(), process: 'process-2' }
  const first: Ports = {
    ...world.ports(),
    host: {
      run: async (argv, cwd) => {
        if (argv[0] === 'mv') await writeText(second, path, 'stage: b\n')
        return world.host.run(argv, cwd)
      },
    },
  }
  await writeText(first, path, 'stage: a\n')
  expect(await world.files.read(path)).toBe('stage: a\n')
})
