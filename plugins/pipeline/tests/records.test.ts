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

test('appendLine keeps the entries of a list that holds some', async () => {
  const world = new World()
  world.put(JOURNAL, '- {at: 2026-11-16T21:54Z, event: open}\n')
  const ports = world.ports()

  await appendLine(ports, JOURNAL, { at: '2026-11-16T21:55Z', event: 'run' })

  expect(await readYaml(ports, JOURNAL)).toEqual([
    { at: '2026-11-16T21:54Z', event: 'open' },
    { at: '2026-11-16T21:55Z', event: 'run' },
  ])
})
