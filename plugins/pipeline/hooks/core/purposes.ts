import type { Role } from './types'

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
  wave: 'implementer',
}
/** The purpose of a run that fits no other purpose, which takes its role from the call. */
export const OTHER = 'other'
export const PURPOSES: readonly string[] = [...Object.keys(ROLE_OF), OTHER].sort()
export const ROLES: readonly Role[] = [...new Set(Object.values(ROLE_OF))].sort()
