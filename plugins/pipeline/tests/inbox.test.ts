import { expect, test } from 'claude-code/testing'
import { sendInbox } from '../hooks/core/inbox'
import { moveStage } from '../hooks/core/lanes'
import { bind, findProject, initProject } from '../hooks/core/project'
import { readYaml } from '../hooks/core/records'
import { World } from './support/fakes'

const RECEIVER = { sessionId: 'session-1', cwd: '/product' }
const SENDER = { sessionId: 'session-2', cwd: '/product' }
const JOURNAL = '/product/pipeline/lanes/012-batch-15-api/ledger/journal.yaml'

test('inbox_send leaves the journal of the receiving lane to that lane, which records the note when it takes it up', async () => {
  const world = new World(Date.parse('2026-11-16T17:02Z'))
  world.folder('/product/.git')
  world.script(['git', '-C', '/product', 'rev-parse'], { exitCode: 0, stdout: '/product/.git\n', stderr: '' })
  world.put('/plugin/kit/stages.yaml', 'stages:\n  - {id: a, skill: s}\n  - {id: b, skill: s}\n')
  world.put('/product/pipeline/lanes/011-batch-15-web/lane.yaml', 'lane: 11\nkind: plan\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/lane.yaml', 'lane: 12\nkind: plan\nworktree: /work/api\n')
  world.put('/product/pipeline/lanes/012-batch-15-api/ledger/state.yaml', 'stage: a\n')
  world.put(JOURNAL, '- {at: 2026-11-16T09:00Z, event: open}\n')
  const ports = world.ports()
  await initProject(ports, RECEIVER, {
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
  const project = await findProject(ports, '/product')
  await bind(ports, SENDER, { lane: 11 })

  await sendInbox(ports, project, SENDER, { to: 12, text: 'Lane 11 landed first. Rebase before your final gate.' })

  expect(await readYaml(ports, JOURNAL)).toEqual([{ at: '2026-11-16T09:00Z', event: 'open' }])

  await moveStage(ports, project, RECEIVER, { lane: 12, to: 'b' })

  expect(await readYaml(ports, JOURNAL)).toEqual([
    { at: '2026-11-16T09:00Z', event: 'open' },
    { at: '2026-11-16T17:02Z', event: 'stage', from: 'a', to: 'b' },
    { at: '2026-11-16T17:02Z', event: 'inbox', file: '2026-11-16T1702Z-011.yaml' },
  ])
})
