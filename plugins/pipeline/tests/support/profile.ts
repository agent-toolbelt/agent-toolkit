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
    default: 'opus',
    runs: {},
    classes: {},
    escalation: 'opus',
  },
}
