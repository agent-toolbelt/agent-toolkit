import type { Profile } from '../../hooks/core/types'

/** A test that needs another value spreads it over this profile, so the deviation shows. */
export const PROFILE: Profile = {
  project: 'shop',
  product_branch: 'main',
  lanes: { first: 12 },
  code: [],
  gates: { full: 'make gate' },
  landing: { merge: 'ff-only', push: 'ask' },
  seats: [{ name: 'default', launcher: 'default', effort: 'max' }],
  staffing: {
    floor: 'opus',
    roles: { author: 'opus', implementer: 'opus', reader: 'opus', reviewer: 'opus' },
    classes: {},
    purposes: {},
    escalation: 'opus',
    fable_models: ['claude-fable-*'],
    fable_limit: 0,
    estimates: { author: 1, implementer: 1, reviewer: 1, fix_rate: 0 },
  },
}
