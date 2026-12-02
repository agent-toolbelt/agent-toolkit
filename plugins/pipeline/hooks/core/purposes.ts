import type { Role } from './types'

/**
 * A run of this purpose takes the model of the main loop, since the owner reads its recommendations as the
 * controller's.
 */
export const WALK_DRAFT = 'walk-draft'
export const ROLE_OF: Readonly<Record<string, Role>> = {
  collect: 'reader',
  'delegated-rulings': 'reader',
  'final-review': 'reviewer',
  fix: 'implementer',
  fold: 'author',
  implement: 'implementer',
  index: 'reader',
  'minor-pass': 'implementer',
  outline: 'author',
  plan: 'author',
  read: 'reader',
  rereview: 'reviewer',
  review: 'reviewer',
  'simplify-angle': 'reviewer',
  spec: 'author',
  'test-gate-scan': 'reviewer',
  // An author run would be resumed by the next spec, outline, plan or fold of a lane on its own.
  [WALK_DRAFT]: 'reader',
  wave: 'implementer',
}
/** A run of this purpose takes its role from the call. */
export const OTHER = 'other'
export const PURPOSES: readonly string[] = [...Object.keys(ROLE_OF), OTHER].sort()
export const ROLES: readonly Role[] = [...new Set(Object.values(ROLE_OF))].sort()
export const AGENT_PREFIX = 'pipeline:'

export function agentTypeOf(role: Role): string {
  return `${AGENT_PREFIX}${role}`
}
