import { type LaneRef, numberText } from './lanes'
import type { Ports } from './ports'
import { readText } from './records'
import { Refusal } from './refusal'
import type { Role } from './types'
import { parse } from './yaml'

export type Deviations = Partial<Record<Role, string>>
export type Option = { name: string; classes?: Record<string, Deviations>; tasks?: Record<number, Deviations> }
export type Outline = { tasks: Array<{ id: number; title: string; class: string }>; options: Option[] }
export type TaskBlock = {
  task: number
  class: string
  detail: 'contract' | 'full'
  depends: number[]
  delivers: string[]
  touches: string[]
  checks: string[]
}

/** What `plan.md` holds: the outline, the task blocks that have no fault and the text of each entry, by task. */
export type Plan = { outline?: Outline; blocks: Map<number, TaskBlock>; entries: Map<number, string>; faults: string[] }

const PLAN = 'plan.md'
const ROLES: ReadonlyArray<Role> = ['author', 'implementer', 'reader', 'reviewer']
const ENTRY = /^Task (\d+)\b/

type Heading = { line: number; level: number; text: string }
type Fence = { line: number; info: string; body: string }

const isTexts = (value: unknown): boolean => Array.isArray(value) && value.every(item => typeof item === 'string')

const BLOCK: ReadonlyArray<[keyof TaskBlock, string, (value: unknown) => boolean]> = [
  ['task', 'a task id', value => Number.isInteger(value)],
  ['class', 'a text', value => typeof value === 'string'],
  ['detail', 'contract or full', value => value === 'contract' || value === 'full'],
  ['depends', 'a list of task ids', value => Array.isArray(value) && value.every(item => Number.isInteger(item))],
  ['delivers', 'a list of texts', isTexts],
  ['touches', 'a list of texts', isTexts],
  ['checks', 'a list of texts', isTexts],
]

/**
 * Reads the outline block, the entries and their task blocks of a plan. Each fault of a task starts with `Task <id>:`,
 * so a caller can order the faults by task.
 */
export function readPlan(text: string): Plan {
  const lines = text.split(/\r?\n/)
  const { headings, fences } = scan(lines)
  const faults: string[] = []
  const blocks = new Map<number, TaskBlock>()
  const entries = new Map<number, string>()

  const spans = headings.flatMap((heading, index) => {
    const id = ENTRY.exec(heading.text)?.[1]
    if (id === undefined) return []
    const end = headings.slice(index + 1).find(next => next.level <= heading.level)?.line ?? lines.length
    return [{ id: Number(id), start: heading.line, end }]
  })

  const outline = outlineIn(fences, spans[0]?.start ?? lines.length, faults)
  for (const { id, start, end } of spans) {
    if (entries.has(id)) {
      faults.push(`Task ${id}: the plan has a second entry for it.`)
      continue
    }
    entries.set(id, lines.slice(start, end).join('\n').trimEnd())
    const block = blockIn(fences, start, end, id, faults)
    if (block !== undefined) blocks.set(id, block)
  }

  if (outline !== undefined) {
    const rows = new Set(outline.tasks.map(row => row.id))
    for (const id of rows) if (!entries.has(id)) faults.push(`Task ${id}: the outline has a row and the plan no entry.`)
    for (const id of entries.keys()) if (!rows.has(id)) faults.push(`Task ${id}: the entry has no row in the outline.`)
  }
  return { outline, blocks, entries, faults }
}

/** The plan of a lane, or a refusal when the lane has none yet. */
export async function planOf(ports: Ports, lane: LaneRef): Promise<Plan> {
  const text = await readText(ports, `${lane.folder}/${PLAN}`)
  if (text === undefined) {
    throw new Refusal(
      `The lane ${numberText(lane.number)} has no ${PLAN}.`,
      `Have the author write ${PLAN} in the folder of the lane, then call again.`,
    )
  }
  return readPlan(text)
}

// A heading or a fence line inside a fence is text of the fence, so the scan tracks the open fence.
function scan(lines: readonly string[]): { headings: Heading[]; fences: Fence[] } {
  const headings: Heading[] = []
  const fences: Fence[] = []
  let open: { marker: string; line: number; info: string; body: string[] } | undefined
  for (const [line, text] of lines.entries()) {
    if (open !== undefined) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(text)?.[1]
      if (close !== undefined && close[0] === open.marker[0] && close.length >= open.marker.length) {
        fences.push({ line: open.line, info: open.info, body: open.body.join('\n') })
        open = undefined
      } else {
        open.body.push(text)
      }
      continue
    }
    const fence = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)/.exec(text)
    if (fence !== null) {
      open = { marker: fence[1] ?? '', line, info: fence[2] ?? '', body: [] }
      continue
    }
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/.exec(text)
    if (heading !== null) {
      const title = (heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim()
      headings.push({ line, level: (heading[1] ?? '').length, text: title })
    }
  }
  // A fence that the text never closes runs to its end.
  if (open !== undefined) fences.push({ line: open.line, info: open.info, body: open.body.join('\n') })
  return { headings, fences }
}

/**
 * The first yaml block between the lines `from` and `to` whose mapping holds `key`. A block that does not parse is no
 * fault while another block holds the key, since an entry can show yaml that is no record.
 */
function blockWith(
  fences: readonly Fence[],
  from: number,
  to: number,
  key: string,
): { value?: Record<string, unknown>; broken: string[] } {
  const broken: string[] = []
  for (const fence of fences) {
    if (fence.info !== 'yaml' || fence.line < from || fence.line >= to) continue
    let value: unknown
    try {
      value = parse(fence.body)
    } catch (error) {
      const reason = (error instanceof Error ? error.message : String(error)).split('\n')[0]
      broken.push(`the yaml block at line ${fence.line + 1} does not parse (${reason})`)
      continue
    }
    if (isMapping(value) && Object.hasOwn(value, key)) return { value, broken }
  }
  return { broken }
}

function outlineIn(fences: readonly Fence[], to: number, faults: string[]): Outline | undefined {
  const { value, broken } = blockWith(fences, 0, to, 'outline')
  if (value === undefined) {
    faults.push(
      'The plan has no yaml block with the key outline before its first entry.',
      ...broken.map(fault => `The plan: ${fault}.`),
    )
    return undefined
  }

  const outline = value['outline']
  const rows = isMapping(outline) ? outline['tasks'] : undefined
  const choices = isMapping(outline) ? outline['options'] : undefined
  if (!Array.isArray(rows) || !Array.isArray(choices)) {
    faults.push('The outline needs a list under tasks and a list under options.')
    return undefined
  }
  const before = faults.length
  const tasks: Outline['tasks'] = []
  for (const [index, row] of rows.entries()) {
    const fields: Record<string, unknown> = isMapping(row) ? row : {}
    const { id, title, class: kind } = fields
    if (typeof id !== 'number' || !Number.isInteger(id) || typeof title !== 'string' || typeof kind !== 'string') {
      faults.push(`The outline: row ${index + 1} of tasks needs an integer id, a title and a class.`)
    } else if (tasks.some(task => task.id === id)) {
      faults.push(`Task ${id}: the outline has a second row for it.`)
    } else {
      tasks.push({ id, title, class: kind })
    }
  }
  const options: Option[] = []
  for (const [index, choice] of choices.entries()) {
    const option = optionOf(choice)
    if (option !== undefined) options.push(option)
    else {
      faults.push(
        `The outline: option ${index + 1} needs a name, and each of its deviations maps the roles ` +
          `${ROLES.join(', ')} to models, by class or by task id.`,
      )
    }
  }
  return faults.length === before ? { tasks, options } : undefined
}

function optionOf(value: unknown): Option | undefined {
  if (!isMapping(value) || typeof value['name'] !== 'string') return undefined
  const option: Option = { name: value['name'] }
  const { classes, tasks } = value
  if (classes !== undefined) {
    if (!isMapping(classes) || !Object.values(classes).every(isDeviations)) return undefined
    option.classes = classes as Record<string, Deviations>
  }
  if (tasks !== undefined) {
    const isTasks =
      isMapping(tasks) &&
      Object.keys(tasks).every(key => /^\d+$/.test(key)) &&
      Object.values(tasks).every(isDeviations)
    if (!isTasks) return undefined
    option.tasks = tasks as Record<number, Deviations>
  }
  return option
}

function isDeviations(value: unknown): boolean {
  return (
    isMapping(value) &&
    Object.entries(value).every(([role, model]) => ROLES.includes(role as Role) && typeof model === 'string')
  )
}

function blockIn(
  fences: readonly Fence[],
  start: number,
  end: number,
  id: number,
  faults: string[],
): TaskBlock | undefined {
  const { value, broken } = blockWith(fences, start, end, 'task')
  if (value === undefined) {
    faults.push(
      `Task ${id}: the entry has no yaml block with the key task.`,
      ...broken.map(fault => `Task ${id}: ${fault}.`),
    )
    return undefined
  }
  const before = faults.length
  for (const [key, kind, isKind] of BLOCK) {
    if (!Object.hasOwn(value, key)) faults.push(`Task ${id}: the block lacks the key ${key}.`)
    else if (!isKind(value[key])) faults.push(`Task ${id}: the key ${key} of the block is not ${kind}.`)
  }
  if (Number.isInteger(value['task']) && value['task'] !== id) {
    faults.push(`Task ${id}: the block names task ${String(value['task'])}.`)
  }
  if (faults.length > before) return undefined
  return Object.fromEntries(BLOCK.map(([key]) => [key, value[key]])) as TaskBlock
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
