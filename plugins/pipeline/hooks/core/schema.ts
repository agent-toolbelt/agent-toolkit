import type { Input } from './ports'
import { Refusal } from './refusal'

// A name becomes part of a folder name, so it can hold no slash and no `..`.
export const NAME = /^[a-z0-9-]+$/

export function checkName(name: string): void {
  if (!NAME.test(name)) {
    throw new Refusal(
      `The name ${name} holds a character other than a lowercase letter, a digit or a hyphen.`,
      'Call again with a name of lowercase letters, digits and hyphens.',
    )
  }
}

export function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const TYPES: Record<
  'array' | 'boolean' | 'integer' | 'null' | 'number' | 'object' | 'string',
  (value: unknown) => boolean
> = {
  array: value => Array.isArray(value),
  boolean: value => typeof value === 'boolean',
  integer: value => Number.isInteger(value),
  null: value => value === null,
  number: value => typeof value === 'number',
  object: isMapping,
  string: value => typeof value === 'string',
}

export function faultOf(schema: Record<string, unknown>, input: Input): string | undefined {
  const required = Array.isArray(schema['required']) ? (schema['required'] as unknown[]) : []
  for (const name of required) {
    if (typeof name === 'string' && input[name] === undefined) return `The input lacks the field ${name}.`
  }

  const properties = (schema['properties'] ?? {}) as Record<string, Record<string, unknown>>
  for (const [name, value] of Object.entries(input)) {
    const property = properties[name]
    if (property === undefined || value === undefined) continue

    const type = property['type']
    const types = type === undefined ? [] : Array.isArray(type) ? (type as unknown[]) : [type]
    if (type !== undefined) {
      const checks = types.map(entry =>
        typeof entry === 'string' && Object.hasOwn(TYPES, entry) ? TYPES[entry as keyof typeof TYPES] : undefined,
      )
      // A type outside the table is a mistake in a tool's schema, so it fails loudly and passes no input unchecked.
      if (checks.length === 0 || checks.includes(undefined)) {
        throw new Error(`The schema of the field ${name} has the unknown type ${String(type)}.`)
      }
      if (!checks.some(isType => isType?.(value))) {
        return `The field ${name} is not of the type ${types.join(' or ')}.`
      }
    }

    const allowed = property['enum']
    // A null that the types admit clears the key, so it needs no place among the values of the enum.
    const isClearing = value === null && types.includes('null')
    if (Array.isArray(allowed) && !isClearing && !allowed.includes(value)) {
      return `The field ${name} is none of ${allowed.map(String).join(', ')}.`
    }
  }

  return undefined
}

/** A text of the input, or undefined for one that is absent or blank, so each tool treats a blank text as absent. */
export function textOf(input: Input, name: string): string | undefined {
  const value = input[name]
  return isText(value) ? value : undefined
}

/** A text of the input that the record needs, or a refusal for one that is absent or blank, which `what` names. */
export function neededText(input: Input, name: string, what: string): string {
  const text = textOf(input, name)
  if (text === undefined) throw new Refusal(`${what} needs a text that is not blank.`, `Call again with ${name}.`)
  return text
}

export function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

/** The lane or the prep that the input names, or a refusal when it names both or neither. */
export function laneOrPrep(input: Input, what: string): { lane: number } | { prep: string } {
  const lane = input['lane'] as number | undefined
  const prep = textOf(input, 'prep')
  if (lane !== undefined && prep === undefined) return { lane }
  if (prep !== undefined && lane === undefined) return { prep }
  throw new Refusal(
    `A ${what} belongs to one lane or one prep, and the call names both or neither.`,
    'Call again with lane or prep.',
  )
}

/** The module compares paths as text, so a path of the input loses its last slashes, which name the same folder. */
export function pathOfInput(input: Input, name: string): string {
  return trimSlashes(input[name] as string)
}

export function trimSlashes(path: string): string {
  return path.replace(/\/+$/, '')
}
