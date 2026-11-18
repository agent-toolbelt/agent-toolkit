import type { Option } from './plan'
import { PURPOSES, ROLES } from './purposes'
import { Refusal } from './refusal'
import { isMapping, TYPES } from './schema'
import type { Profile, Role } from './types'

export const EFFORTS = ['max', 'xhigh'] as const
/** The name of a seat launcher as find-launcher.sh takes it: a plain file name, which stays inside one folder. */
const LAUNCHER = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/
/** The fix round that starts an agent on the escalation model, where the other rounds resume the implementer. */
export const ESCALATION = 3

/** A run that needs a model. `round` is the round of a fix. */
export type Need = { role: Role; purpose: string; taskClass?: string; task?: number; round?: number }

type Leaf = 'integer' | 'number' | 'string'
type Shape = Leaf | [Shape] | { [key: string]: Shape }

/** A key of a shape that stands for each key of a mapping whose keys the project chooses, as the names of classes. */
const EACH = '*'

/** The shape of a value of the type `T`, so that the type checker refuses a key that the shape or the type lacks. */
type ShapeOf<T> = T extends string
  ? 'string'
  : T extends number
    ? 'integer' | 'number'
    : T extends ReadonlyArray<infer Item>
      ? [ShapeOf<Item>]
      : {} extends T
        ? { [EACH]: ShapeOf<NonNullable<T[keyof T]>> }
        : { [Key in keyof T]-?: ShapeOf<T[Key]> }

const PROFILE: ShapeOf<Profile> = {
  project: 'string',
  lanes: { first: 'integer' },
  code: [{ name: 'string', path: 'string', branch: 'string', sources: ['string'], chunks: ['string'] }],
  gates: { full: 'string' },
  landing: { merge: 'string', push: 'string' },
  seats: { launcher: 'string', effort: 'string' },
  staffing: {
    floor: 'string',
    roles: { author: 'string', implementer: 'string', reader: 'string', reviewer: 'string' },
    classes: { [EACH]: { [EACH]: 'string' } },
    purposes: { [EACH]: 'string' },
    escalation: 'string',
    fable_models: ['string'],
    fable_limit: 'number',
    estimates: { author: 'number', implementer: 'number', reviewer: 'number', fix_rate: 'number' },
  },
}

const FIX = 'Correct the profile through the skill pipeline:init.'

/**
 * The tokens of a use in the unit of the Fable limit of the profile, so that the use of a lane, its Fable use and the
 * staffing estimate compare with one another.
 */
export function limitTokens(use: { cache_write: number; in: number; out: number }): number {
  return use.cache_write + use.in + use.out
}

export function isFable(model: string, profile: Profile): boolean {
  return model === 'fable' || profile.staffing.fable_models.some(pattern => matches(pattern, model))
}

function matches(pattern: string, model: string): boolean {
  const parts = pattern.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`^${parts.join('.*')}$`).test(model)
}

export function rank(model: string, profile: Profile): number | undefined {
  // The profile's patterns decide what is a Fable-type model, so a model that they match ranks as one whatever its name
  // holds.
  if (isFable(model, profile)) return 3
  if (model.includes('opus')) return 2
  if (model.includes('sonnet')) return 1
  if (model.includes('haiku')) return 0
  return undefined
}

/** The model of a run under an option of the plan: the most specific rule that names one. */
export function modelFor(profile: Profile, option: Option, need: Need): string {
  const { staffing } = profile
  const { role, purpose, taskClass, task } = need
  if (purpose === 'fix' && need.round === ESCALATION) return staffing.escalation
  return (
    (task === undefined ? undefined : option.tasks?.[task]?.[role]) ??
    (taskClass === undefined ? undefined : option.classes?.[taskClass]?.[role]) ??
    staffing.purposes[purpose] ??
    (taskClass === undefined ? undefined : staffing.classes[taskClass]?.[role]) ??
    staffing.roles[role]
  )
}

/**
 * What keeps the floor of the profile from admitting `model`, as the end of a sentence about the model, or undefined
 * when the floor admits it.
 */
export function floorFault(model: string, profile: Profile): string | undefined {
  const { floor } = profile.staffing
  const least = rank(floor, profile)
  const ranked = rank(model, profile)
  if (ranked === undefined) return `is of no known family, so the floor ${floor} cannot rank it`
  if (least === undefined) return `cannot be held to the floor ${floor}, which is of no known family`
  if (ranked < least) return `ranks below the floor ${floor}`
  return undefined
}

export function checkProfile(raw: unknown): Profile {
  const fault = faultIn(raw, PROFILE, '')
  if (fault !== undefined) throw new Refusal(fault, FIX)

  const profile = raw as Profile
  const { fable_limit } = profile.staffing
  // The shape takes any key in a class, so a misspelt role would pass and its deviation would never apply.
  for (const [name, deviations] of Object.entries(profile.staffing.classes)) {
    const unknown = Object.keys(deviations).find(role => !ROLES.includes(role as Role))
    if (unknown !== undefined) {
      throw new Refusal(`The class ${name} names the role ${unknown}, and a role is one of ${ROLES.join(', ')}.`, FIX)
    }
  }
  // A misspelt purpose would staff its runs at the default with no message.
  const purpose = Object.keys(profile.staffing.purposes).find(key => !PURPOSES.includes(key))
  if (purpose !== undefined) {
    throw new Refusal(`The profile names the purpose ${purpose}, and a purpose is one of ${PURPOSES.join(', ')}.`, FIX)
  }
  // A floor of no known family admits no model, so the first model of the profile names it.
  for (const [key, model] of modelsOf(profile)) {
    const below = floorFault(model, profile)
    if (below !== undefined) throw new Refusal(`The model ${model} of ${key} ${below}.`, FIX)
  }
  // The launcher and the effort go into the command of each seat, and run-seat.sh fails on any other, hours later.
  const { launcher, effort } = profile.seats
  if (!LAUNCHER.test(launcher)) {
    throw new Refusal(
      `The seat launcher ${launcher} is no plain file name. A launcher is a file in ~/.claude/seat-launchers/, and ` +
        'its name holds letters, digits, dots, hyphens and underscores alone.',
      FIX,
    )
  }
  if (!EFFORTS.some(known => known === effort)) {
    throw new Refusal(`The seat effort ${effort} is none of ${EFFORTS.join(', ')}.`, FIX)
  }
  if (fable_limit < 0) throw new Refusal(`The fable_limit ${fable_limit} is below zero.`, FIX)
  if (profile.lanes.first < 1) throw new Refusal(`The first lane ${profile.lanes.first} is below 1.`, FIX)
  return profile
}

function modelsOf({ staffing }: Profile): Array<[string, string]> {
  const models: Array<[string, string]> = [['staffing.escalation', staffing.escalation]]
  for (const [role, model] of Object.entries(staffing.roles)) models.push([`staffing.roles.${role}`, model])
  for (const [name, roles] of Object.entries(staffing.classes)) {
    for (const [role, model] of Object.entries(roles)) models.push([`staffing.classes.${name}.${role}`, model])
  }
  for (const [purpose, model] of Object.entries(staffing.purposes)) models.push([`staffing.purposes.${purpose}`, model])
  return models
}

function faultIn(value: unknown, shape: Shape, path: string): string | undefined {
  const where = path === '' ? 'The profile' : `The key ${path} of the profile`
  if (typeof shape === 'string') return TYPES[shape](value) ? undefined : `${where} is no ${shape}.`

  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return `${where} is no list.`
    for (const [index, item] of value.entries()) {
      const fault = faultIn(item, shape[0], `${path}.${index}`)
      if (fault !== undefined) return fault
    }
    return undefined
  }

  if (!isMapping(value)) return `${where} is no mapping.`
  const each = shape[EACH]
  for (const key of each === undefined ? Object.keys(shape) : Object.keys(value)) {
    const at = path === '' ? key : `${path}.${key}`
    if (!Object.hasOwn(value, key)) return `The profile lacks the key ${at}.`
    const fault = faultIn(value[key], each ?? (shape[key] as Shape), at)
    if (fault !== undefined) return fault
  }
  return undefined
}
