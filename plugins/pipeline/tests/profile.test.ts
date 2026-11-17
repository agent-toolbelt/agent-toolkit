import { expect, test } from 'claude-code/testing'
import { checkProfile } from '../hooks/core/models'
import { Refusal } from '../hooks/core/refusal'

const PROFILE = {
  project: 'shop',
  lanes: { first: 12 },
  code: [{ name: 'api', path: '/work/shop-api', branch: 'main', sources: ['src'], chunks: ['src/orders'] }],
  gates: { full: 'make -C /work/shop-api gate' },
  landing: { merge: 'ff-only', push: 'ask' },
  seats: { route: 'primary', effort: 'max' },
  staffing: {
    floor: 'opus',
    roles: { author: 'opus', implementer: 'opus', reader: 'opus', reviewer: 'opus' },
    classes: {},
    purposes: {},
    escalation: 'opus',
    fable_models: ['claude-fable-*'],
    fable_limit: 0,
    estimates: { author: 1080000, implementer: 420000, reviewer: 270000, fix_rate: 0.8 },
  },
}

test('checkProfile refuses a reviewer on claude-sonnet-5 under the floor opus and passes one on opus', () => {
  const sonnet = {
    ...PROFILE,
    staffing: { ...PROFILE.staffing, roles: { ...PROFILE.staffing.roles, reviewer: 'claude-sonnet-5' } },
  }

  expect(() => checkProfile(sonnet)).toThrow(Refusal)
  expect(checkProfile(PROFILE)).toEqual(PROFILE)
})

test('checkProfile refuses a floor of no known family', () => {
  expect(() => checkProfile({ ...PROFILE, staffing: { ...PROFILE.staffing, floor: 'gpt-6' } })).toThrow(Refusal)
})
