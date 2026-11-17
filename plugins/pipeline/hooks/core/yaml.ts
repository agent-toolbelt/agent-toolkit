import { CORE_SCHEMA, dump, load } from '../vendor/js-yaml.mjs'

// A width of -1 turns the folding of long lines off, so a record diffs by the line that changed. Without noRefs a value
// that occurs twice in a record would print as an anchor and an alias.
const BLOCK = { lineWidth: -1, noRefs: true }

// The default schema loads a date that someone wrote by hand, as in a plan block, as a Date and not as its text.
export function parse(text: string): unknown {
  return load(text, { schema: CORE_SCHEMA })
}

export function print(value: unknown): string {
  return dump(value, BLOCK)
}

export function printLine(mapping: Record<string, unknown>): string {
  return dump(mapping, { ...BLOCK, flowLevel: 0 }).trimEnd()
}
