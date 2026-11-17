import { expect, test } from 'claude-code/testing'
import { setPrep } from '../hooks/core/preps'
import type { Project } from '../hooks/core/project'
import { readYaml } from '../hooks/core/records'
import { Refusal } from '../hooks/core/refusal'
import type { Profile } from '../hooks/core/types'
import { World } from './support/fakes'

const PROJECT: Project = {
  product: '/product',
  root: '/product/pipeline',
  gitDir: '/product/.git',
  profile: {} as Profile,
}
const CALL = { sessionId: 'session-1', cwd: '/product' }

test('setPrep refuses two lane rows of one name and takes rows of two names', async () => {
  const world = new World(Date.parse('2026-11-17T08:00Z'))
  world.folder('/product/.git')
  const ports = world.ports()
  const api = { name: 'batch-15-api', handover: 'handover-api.md' }
  const web = { name: 'batch-15-web', handover: 'handover-web.md' }

  const twice = { name: 'batch-15', lanes: [api, { ...web, name: api.name }] }
  await expect(setPrep(ports, PROJECT, CALL, twice)).rejects.toBeInstanceOf(Refusal)
  await setPrep(ports, PROJECT, CALL, { name: 'batch-15', lanes: [api, web] })

  const prep = (await readYaml(ports, '/product/pipeline/preps/batch-15/prep.yaml')) as { lanes: unknown[] }
  expect(prep.lanes).toHaveLength(2)
})
