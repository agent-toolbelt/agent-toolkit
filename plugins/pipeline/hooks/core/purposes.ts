import type { Role } from './types'

/**
 * A run of this purpose takes the model of the main loop, since the owner reads its recommendations as the
 * controller's.
 */
export const WALK_DRAFT = 'walk-draft'
const PURPOSE_ROLES = {
  collect: 'reader',
  'delegated-rulings': 'reader',
  'final-review': 'reviewer',
  fix: 'implementer',
  fold: 'author',
  'fold-draft': 'reader',
  implement: 'implementer',
  index: 'reader',
  'minor-pass': 'implementer',
  outline: 'author',
  plan: 'author',
  read: 'reader',
  rereview: 'reviewer',
  review: 'reviewer',
  'ruling-draft': 'reader',
  'simplify-angle': 'reviewer',
  sources: 'reader',
  spec: 'author',
  'test-gate-scan': 'reviewer',
  'triage-draft': 'host-reader',
  [WALK_DRAFT]: 'reader',
  wave: 'implementer',
} satisfies Readonly<Record<string, Role>>
export type Purpose = keyof typeof PURPOSE_ROLES
/** Under string keys, since a dispatch looks up the purpose of its call, which is a free string. */
export const ROLE_OF: Readonly<Record<string, Role>> = PURPOSE_ROLES
/** A run of this purpose takes its role from the call. */
export const OTHER = 'other'
export const PURPOSES: readonly string[] = [...Object.keys(ROLE_OF), OTHER].sort()
export const ROLES: readonly Role[] = [...new Set(Object.values(ROLE_OF))].sort()
export const AGENT_PREFIX = 'pipeline:'

export function agentTypeOf(role: Role): string {
  return `${AGENT_PREFIX}${role}`
}
