import { Refusal } from './refusal'
import { isMapping, isText } from './schema'

/** How a refusal names a list: `what` as `the scope of batch-15`, and `input`, the name of its input, as `scope`. */
export type Named = { what: string; input: string }

type PatchRow = Record<string, unknown> & { name: string }

/** The entries of the list input `input` as texts, each once, and none for an input that the call leaves out. */
export function namesOf(value: unknown, input: string): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every(isText)) {
    throw new Refusal(
      `The input ${input} takes a list of texts, and the call gives ${JSON.stringify(value)}.`,
      `Call again with ${input} as a list of texts.`,
    )
  }
  return [...new Set(value)]
}

/** `list` without the entries of `remove`, followed by each entry of `add` that it lacks. */
export function addRemove(
  list: readonly string[],
  add: readonly string[],
  remove: readonly string[],
  named: Named,
): string[] {
  checkRemovals(list, add, remove, named, `${named.input}_add`)
  return [...new Set([...list.filter(entry => !remove.includes(entry)), ...add])]
}

/**
 * A new mapping with each key of `patch` set on `base`, a mapping merged into the mapping that it meets, and a key of
 * `null` removed. `at` is the path of `base` in the record, which a refusal names.
 */
export function mergeMapping(
  base: Readonly<Record<string, unknown>>,
  patch: Readonly<Record<string, unknown>>,
  at: string,
): Record<string, unknown> {
  // A Map keeps a key such as __proto__ as data, which an assignment to an object would take as its prototype.
  const merged = new Map(Object.entries(base))
  for (const [key, value] of Object.entries(patch)) {
    const path = at === '' ? key : `${at}.${key}`
    if (value === null) {
      // A misspelt key would vanish in the merge, and the call would read as done with nothing changed.
      if (!merged.has(key)) {
        throw new Refusal(
          `The call clears ${path}, which the record does not hold.`,
          `Call again without ${path}, or with the key as the record spells it.`,
        )
      }
      merged.delete(key)
    } else if (isMapping(value)) {
      const met = merged.get(key)
      merged.set(key, mergeMapping(isMapping(met) ? met : {}, value, path))
    } else {
      merged.set(key, value)
    }
  }
  return Object.fromEntries(merged)
}

/**
 * The rows on record with the rows of `patch` applied by name. A row of a name on record takes the fields that the
 * patch row gives, and a row of a new name needs each field of `required`. Rows on record keep their place, the rows
 * of `remove` leave, and new rows follow in the order of the patch. The caller checks the types of the fields.
 */
export function patchRows<Row extends { name: string }>(
  rows: readonly Row[],
  patch: unknown,
  remove: readonly string[],
  named: Named,
  required: readonly string[],
): Row[] {
  const given = patchRowsOf(patch, named)
  checkRemovals(rows.map(row => row.name), given.map(row => row.name), remove, named, named.input)
  const added = given.filter(row => !rows.some(entry => entry.name === row.name))
  for (const row of added) {
    // A row of a name on record gives only the fields that change, so a new row is the one place a field can be
    // missing.
    const lacking = required.find(field => row[field] === undefined || row[field] === null)
    if (lacking !== undefined) {
      throw new Refusal(
        `The row ${row.name} is new to ${named.what} and gives no ${lacking}, which a new row needs.`,
        `Call again with ${lacking} in the row ${row.name}, or with the name of a row on record.`,
      )
    }
  }
  const kept = rows
    .filter(row => !remove.includes(row.name))
    .map(row => {
      const change = given.find(entry => entry.name === row.name)
      return change === undefined ? row : (mergeMapping(row, change, `${named.input}.${row.name}`) as Row)
    })
  return [...kept, ...(added as Row[])]
}

/**
 * The paths whose values differ between `before` and `after`, sorted. A mapping goes by the union of its keys, a list
 * of rows by their names, as `lanes.batch-15-api.handover`, and any other value by its JSON text, so a changed list of
 * ids is the path of the list.
 */
export function changedPaths(before: unknown, after: unknown): string[] {
  return pathsUnder('', before, after).sort()
}

function pathsUnder(at: string, before: unknown, after: unknown): string[] {
  const pathOf = (key: string): string => (at === '' ? key : `${at}.${key}`)
  if (isMapping(before) && isMapping(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)])
    return [...keys].flatMap(key => pathsUnder(pathOf(key), before[key], after[key]))
  }
  const rowsBefore = rowsByName(before)
  const rowsAfter = rowsByName(after)
  if (rowsBefore !== undefined && rowsAfter !== undefined) {
    const names = new Set([...rowsBefore.keys(), ...rowsAfter.keys()])
    return [...names].flatMap(name => pathsUnder(pathOf(name), rowsBefore.get(name), rowsAfter.get(name)))
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [at]
}

// A list whose names repeat goes by its text, since a row of a repeated name could not be told from the other.
function rowsByName(value: unknown): Map<string, Record<string, unknown>> | undefined {
  if (!Array.isArray(value) || !value.every(row => isMapping(row) && isText(row['name']))) return undefined
  const rows = new Map((value as PatchRow[]).map(row => [row.name, row]))
  return rows.size === value.length ? rows : undefined
}

function patchRowsOf(patch: unknown, named: Named): PatchRow[] {
  if (patch === undefined) return []
  if (!Array.isArray(patch) || !patch.every(row => isMapping(row) && isText(row['name']))) {
    throw new Refusal(
      `The input ${named.input} takes a list of rows with a name each, and the call gives ${JSON.stringify(patch)}.`,
      `Call again with a name in each row of ${named.input}.`,
    )
  }
  const rows = patch as PatchRow[]
  // A later call finds a row by its name, so a list holds one row of each name.
  const repeated = rows.find((row, at) => rows.findIndex(other => other.name === row.name) !== at)
  if (repeated !== undefined) {
    throw new Refusal(
      `The input ${named.input} gives two rows of ${repeated.name}.`,
      `Call again with one row of ${repeated.name}.`,
    )
  }
  return rows
}

// addRemove and patchRows share it, so a remove of an entry that the list lacks is refused the same way in both.
function checkRemovals(
  present: readonly string[],
  given: readonly string[],
  remove: readonly string[],
  named: Named,
  givenInput: string,
): void {
  const both = given.find(entry => remove.includes(entry))
  if (both !== undefined) {
    throw new Refusal(
      `The call gives ${both} in ${givenInput} and in ${named.input}_remove.`,
      `Call again with ${both} in one of them.`,
    )
  }
  // A remove that the call skipped would leave the caller reading the list as changed.
  const missing = remove.find(entry => !present.includes(entry))
  if (missing !== undefined) {
    throw new Refusal(
      `The call removes ${missing}, which is not in ${named.what}.`,
      `Call again without ${missing} in ${named.input}_remove.`,
    )
  }
}
