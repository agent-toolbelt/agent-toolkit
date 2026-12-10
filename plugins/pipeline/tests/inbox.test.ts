import { expect, test } from 'claude-code/testing'
import { sendInbox } from '../hooks/core/inbox'
import { moveStage } from '../hooks/core/lanes'
import { bind, initProject, type Project } from '../hooks/core/project'
import { readYaml } from '../hooks/core/records'
import { projectOfCall } from '../hooks/core/selection'
import { parse, print } from '../hooks/core/yaml'
import { World } from './support/fakes'
import { behindLock } from './support/lock'
import { productAt } from './support/product'
import { PROFILE } from './support/profile'
import { laneStateText } from './support/records'

const RECEIVER = { sessionId: 'session-1', cwd: '/product' }
const SENDER = { sessionId: 'session-2', cwd: '/product' }
const JOURNAL = '/product/pipeline/lanes/012-batch-15-api/ledger/journal.yaml'
const INBOX = '/product/pipeline/lanes/012-batch-15-api/ledger/inbox'

test('inbox_send leaves the journal of the receiving lane to that lane, which records the note when it takes it up', async () => {
  const world = new World(Date.parse('2026-11-16T17:02Z'))
  productAt(world)
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: a, skill: s}\n  - {id: b, skill: s}\n')
  world.put('/product/pipeline/lanes/011-batch-15-web/lane.yaml', 'lane: 11\nkind: plan\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\nworktree: /work/api\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', laneStateText('stage: a\n'))
  world.put(JOURNAL, '- {at: 2026-11-16T09:00Z, event: open}\n')
  const ports = world.ports()
  await initProject(ports, RECEIVER, { ...PROFILE, product: '/product' })
  const project = await projectOfCall(ports, RECEIVER)
  await bind(ports, SENDER, project, { lane: 11 })

  await sendInbox(ports, project, SENDER, { to: 12, text: 'Lane 11 landed first. Rebase before your final gate.' })

  expect(await readYaml(ports, JOURNAL)).toEqual([{ at: '2026-11-16T09:00Z', event: 'open' }])

  await moveStage(ports, project, RECEIVER, { lane: 12, to: 'b' })

  expect(await readYaml(ports, JOURNAL)).toEqual([
    { at: '2026-11-16T09:00Z', event: 'open' },
    { at: '2026-11-16T17:02Z', event: 'stage', from: 'a', to: 'b' },
    { at: '2026-11-16T17:02Z', event: 'inbox', file: '2026-11-16T1702Z-011.yaml' },
  ])
})

// Lane 11 sends a second note right after the first one releases the lock. Catches a note whose open check or name
// comes from an earlier span of the lock than the one that writes it, so that the second note takes the first name or
// the first note writes over the second.
test('a second note of lane 11 to lane 012 that follows the lock of the first takes the name after it, and both stay', async () => {
  const world = new World(Date.parse('2026-11-16T17:02Z'))
  productAt(world)
  world.put('/product/pipeline/project.yaml', print(PROFILE))
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\nworktree: /work/api\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', laneStateText('stage: a\n'))
  const project: Project = { product: '/product', gitDir: '/product/.git', branch: 'main', profile: PROFILE }
  await bind(world.ports(), SENDER, project, { lane: 11 })
  const ports = behindLock(world, async () => {
    await sendInbox(world.ports(), project, SENDER, { to: 12, text: 'Lane 11 rebased.' })
  })
  const first = parse(await sendInbox(ports, project, SENDER, { to: 12, text: 'Lane 11 landed.' }))
  expect(first).toEqual({ path: `${INBOX}/2026-11-16T1702Z-011.yaml` })
  expect(await world.files.list(INBOX)).toEqual(['2026-11-16T1702Z-011-2.yaml', '2026-11-16T1702Z-011.yaml'])
})
