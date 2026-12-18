import { withRecords } from './commit'
import {
  endedOf,
  endPrepared,
  journal,
  type LaneRef,
  laneOf,
  openLeased,
  PLAN,
  parseRef,
  taskIds,
  writeState,
} from './lanes'
import type { Locked } from './lock'
import { EFFORT_LEVELS, isEffort, modelFor } from './models'
import type { Call, Input, Ports } from './ports'
import { type Project, profileIn } from './project'
import { ROLES } from './purposes'
import { bullets, digestOf, firstLineOf, numberText, readText } from './records'
import { Refusal } from './refusal'
import { headsById, isTakeable } from './registry'
import { loadRulings, rulingsFile, taskRuling } from './rulings'
import { isMapping, isText, TYPES } from './schema'
import type { Profile, Role, StaffingRules, State } from './types'
import { parse, print } from './yaml'

export type Option = { name: string } & StaffingRules
export type Outline = { tasks: Array<{ id: number; title: string; class: string }>; options: Option[] }
type TaskBlock = {
  task: number
  class: string
  depends: number[]
  delivers: string[]
  touches: string[]
  checks: string[]
  /** The row of the block pull_requests that holds the task, counted from 1, where the plan cuts its tasks. */
  pull_request?: number
}

/** The key of the block of a plan that cuts its tasks into pull requests, one row per pull request. */
const CUT = 'pull_requests'

/**
 * What `plan.md` holds: the outline, the task blocks whose keys are complete and of their types, and the text of each
 * entry, by task.
 */
export type Plan = { outline?: Outline; blocks: Map<number, TaskBlock>; entries: Map<number, string>; faults: string[] }

export const RECOMMENDED = 'product-default'
/** The keys of `StaffingRules`, in the order in which an answer and the state of a lane print them. */
export const RULE_KEYS = ['classes', 'tasks', 'efforts'] as const
const ENTRY = /^Task (\d+)\b/

type Heading = { line: number; level: number; text: string }
type Fence = { line: number; info: string; body: string }

const isTexts = (value: unknown): boolean => Array.isArray(value) && value.every(item => typeof item === 'string')

const BLOCK: ReadonlyArray<[keyof TaskBlock, string, (value: unknown) => boolean]> = [
  ['task', 'a task id', value => Number.isInteger(value)],
  ['class', 'a text', value => typeof value === 'string'],
  ['depends', 'a list of task ids', value => Array.isArray(value) && value.every(item => Number.isInteger(item))],
  ['delivers', 'a list of texts', isTexts],
  ['touches', 'a list of texts', isTexts],
  ['checks', 'a list of texts', isTexts],
]

/** Each fault of a task starts with `Task <id>:`, so a caller can order the faults by task. */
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

  const to = spans[0]?.start ?? lines.length
  const found = blockWith(fences, 0, to, 'outline')
  const outline = outlineIn(found, faults)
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
    // The answer of staffing_apply reads the class of the row and a dispatch the class of the block, so the two must
    // agree.
    for (const row of outline.tasks) {
      const block = blocks.get(row.id)
      if (block !== undefined && block.class !== row.class) {
        faults.push(`Task ${row.id}: the block has the class ${block.class} and the outline row ${row.class}.`)
      }
    }
  }
  faults.push(...cutFaults(fences, to, blocks, found.value !== undefined))
  return { outline, blocks, entries, faults }
}

/** The outline of the plan in `text`, or undefined where it has a fault, with no parse of the task blocks. */
export function readOutline(text: string): Outline | undefined {
  const lines = text.split(/\r?\n/)
  const { headings, fences } = scan(lines)
  const to = headings.find(heading => ENTRY.test(heading.text))?.line ?? lines.length
  return outlineIn(blockWith(fences, 0, to, 'outline'), [])
}

export async function planOf(ports: Ports, lane: LaneRef): Promise<Plan> {
  return readPlan(await planTextOf(ports, lane))
}

async function planTextOf(ports: Ports, lane: LaneRef): Promise<string> {
  const text = await readText(ports, `${lane.folder}/${PLAN}`)
  if (text === undefined) {
    throw new Refusal(
      `The lane ${numberText(lane.number)} has no ${PLAN}.`,
      `Have the author write ${PLAN} in the folder of the lane, then call again.`,
    )
  }
  return text
}

export function optionOfStaffing(staffing: NonNullable<State['staffing']>): Option {
  return { name: staffing.option, ...rulesOf(staffing) }
}

/** The deviations of an option or a staffing alone. */
export function rulesOf(value: StaffingRules): StaffingRules {
  return Object.fromEntries(RULE_KEYS.map(key => [key, value[key]])) as StaffingRules
}

export async function checkPlan(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const lane = await laneOf(ports, project, input['lane'] as number)
  return withRecords(ports, project, locked => checkPlanLocked(locked, project, call, lane))
}

async function checkPlanLocked(locked: Locked, project: Project, call: Call, lane: LaneRef): Promise<string> {
  const label = `lane ${numberText(lane.number)}`
  const state = await openLeased(locked, project, call, lane)
  // profile_set of another session can change the staffing or gates.full while the call waits for the lock, so the
  // check reads the profile on record in its span.
  const profile = await profileIn(locked, project)
  const { staffing } = state
  if (staffing?.state !== 'applied') {
    throw new Refusal(
      `The staffing of ${label} is ${staffing?.state ?? 'not proposed'}, and the owner approves the staffing of a ` +
        'lane before its tasks run.',
      "Call staffing_propose, show the owner its table, and call staffing_apply with the owner's words, then call " +
        'again.',
    )
  }
  const option = optionOfStaffing(staffing)
  const text = await planTextOf(locked, lane)
  const digest = await digestOf(text)
  // A pass ends each prepared task run cut from another text, which the spawn would deny and which, as a writer run,
  // would hold back the next writer of its task.
  const { state: given, ended } = endPrepared(state, digest)
  const plan = readPlan(text)
  const known = new Set([...plan.entries.keys(), ...(plan.outline?.tasks.map(row => row.id) ?? [])])
  const items = await headsById(locked, project)
  const blocks = [...plan.blocks.values()].sort((a, b) => a.task - b.task)

  const faults = [...plan.faults]
  // A reference names a task by its digits alone, which cannot name a negative id, and the ids of a plan count from 1.
  for (const id of known) if (id < 1) faults.push(`Task ${id}: its id is below 1.`)
  for (const block of blocks) {
    const at = `Task ${block.task}:`
    for (const id of block.delivers) {
      const held = items.get(id)?.state
      if (held === undefined) faults.push(`${at} the register holds no item ${id} of delivers.`)
      else if (!isTakeable(held)) faults.push(`${at} the item ${id} of delivers is ${held}.`)
    }
    for (const task of block.depends) {
      if (!known.has(task)) faults.push(`${at} it depends on task ${task}, which the plan does not hold.`)
    }
    // The dependencies of a task on a cycle never all complete, so next_task would pass over it for good.
    if (block.depends.includes(block.task)) faults.push(`${at} it depends on itself.`)
    const cycle = cycleOf(plan.blocks, block.task)
    if (cycle !== undefined) faults.push(`${at} its dependencies lead back to it through ${cycle.join(' -> ')}.`)
    for (const check of block.checks) {
      if (check.trim() === profile.gates.full.trim()) faults.push(`${at} the check ${check} is the full gate.`)
    }
  }
  // A task that the plan no longer holds would stay open for next_task to name, so a pass removes it. A task that ran
  // or got a dispatch or a ruling in force has records that name it, so its entry has to stay: a ruling matches its
  // task by the id alone and would hold for a later task of the same id until a later ruling revises it. The entries
  // decide here, so a task whose block is broken gets the faults of its block alone.
  const rulings = await loadRulings(locked, rulingsFile(lane))
  const removed: number[] = []
  for (const id of taskIds(given.tasks)) {
    if (plan.entries.has(id)) continue
    const held = given.tasks[id]?.state
    const ref = Object.keys(given.dispatches).find(key => parseRef(key).task === id)
    const ruling = taskRuling(rulings, id)
    if (held !== 'open') {
      faults.push(`Task ${id}: the state holds it as ${held}, and the plan has no entry for it.`)
    } else if (ref !== undefined) {
      faults.push(`Task ${id}: the dispatch ${ref} names it, and the plan has no entry for it.`)
    } else if (ruling !== undefined) {
      faults.push(`Task ${id}: the ruling ${ruling.id} names it, and the plan has no entry for it.`)
    } else {
      removed.push(id)
    }
  }
  if (faults.length > 0) {
    // A fault can come from outside plan.md, such as an item of delivers that closed after the pass, so it holds
    // against the text that passed before as well.
    if (state.plan_checked !== undefined) {
      const next: State = { ...state }
      delete next.plan_checked
      await writeState(locked, lane, next)
    }
    const list = bullets(byTask(faults))
    throw new Refusal(
      `The plan of ${label} does not pass its check:\n${list}`,
      'Hand the faults to the author, then call plan_check again.',
    )
  }

  const tasks: State['tasks'] = { ...given.tasks }
  for (const id of removed) delete tasks[id]
  const titles = new Map(plan.outline?.tasks.map(row => [row.id, row.title]))
  const added: number[] = []
  const rows = blocks.map(block => {
    const existing = tasks[block.task]
    if (existing === undefined) added.push(block.task)
    let task: State['tasks'][number] = existing ?? { state: 'open', class: block.class, round: 0, commits: [] }
    // A dispatch staffs a task by the class in the state, so a task that has not started follows the plan in its
    // class.
    if (task.state === 'open') task = { ...task, class: block.class }
    tasks[block.task] = task
    return {
      task: block.task,
      title: titles.get(block.task) ?? '',
      class: block.class,
      depends: block.depends,
      implementer: implementerOf(profile, option, block.task, block.class),
      state: task.state,
    }
  })
  await writeState(locked, lane, { ...given, tasks, plan_checked: digest })
  await journal(locked, lane, { event: 'plan-check', added, removed, ...endedOf(ended) })
  return print({ tasks: rows, ...endedOf(ended) })
}

function implementerOf(profile: Profile, option: Option, task: number, taskClass: string): string {
  return modelFor(profile, option, { role: 'implementer', purpose: 'implement', taskClass, task })
}

/**
 * The ids of `depends` whose task is not complete. A dropped one counts as complete when `isDropRuled`, which a caller
 * sets when a ruling for the dependent task is in force, because a drop leaves the dependent task without the work it
 * planned on, and someone has to decide that it can go on.
 */
export function unmetDependencies(tasks: State['tasks'], depends: readonly number[], isDropRuled: boolean): number[] {
  return depends.filter(id => {
    const state = tasks[id]?.state
    return !(state === 'complete' || (isDropRuled && state === 'dropped'))
  })
}

// The sort is stable, so the faults of one task keep the order of the plan, and the faults of no task come first.
function byTask(faults: readonly string[]): string[] {
  const task = (fault: string): number => Number(/^Task (\d+):/.exec(fault)?.[1] ?? -1)
  return [...faults].sort((a, b) => task(a) - task(b))
}

/**
 * The shortest path of dependencies from `start` back to it, as in [8, 9, 8], or undefined when none leads back. A task
 * that depends on itself has a fault of its own, so the search follows no dependency of a task on itself.
 */
function cycleOf(blocks: ReadonlyMap<number, TaskBlock>, start: number): number[] | undefined {
  const reachedFrom = new Map<number, number>()
  const queue = [start]
  // The loop also visits the tasks that it appends to the queue, which makes the search breadth first.
  for (const at of queue) {
    for (const next of blocks.get(at)?.depends ?? []) {
      if (next === at) continue
      if (next === start) {
        const chain: number[] = []
        for (let task = at; task !== start; task = reachedFrom.get(task) ?? start) chain.push(task)
        return [start, ...chain.reverse(), start]
      }
      if (reachedFrom.has(next)) continue
      reachedFrom.set(next, at)
      queue.push(next)
    }
  }
  return undefined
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
      const reason = firstLineOf(error)
      broken.push(`the yaml block at line ${fence.line + 1} does not parse (${reason})`)
      continue
    }
    if (isMapping(value) && Object.hasOwn(value, key)) return { value, broken }
  }
  return { broken }
}

/**
 * The outline in `found`, the lookup of the key outline before the first entry, or anywhere in a plan that holds no
 * entry.
 */
function outlineIn(found: ReturnType<typeof blockWith>, faults: string[]): Outline | undefined {
  const { value, broken } = found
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
    if (option === undefined) {
      faults.push(
        `The outline: option ${index + 1} needs a name, and each of its deviations maps the roles ` +
          `${ROLES.join(', ')} to models, by class or by task id, as each of its efforts maps them to the levels ` +
          `${EFFORT_LEVELS.join(', ')}. The efforts of an option take the keys classes and tasks alone.`,
      )
    } else if (
      option.name === RECOMMENDED &&
      (option.classes !== undefined || option.tasks !== undefined || option.efforts !== undefined)
    ) {
      // An order of the owner to skip the approval applies this option alone, so a deviation under it would run a
      // model or an effort that the profile does not name with no word of the owner on it.
      faults.push(
        `The outline: the option ${RECOMMENDED} holds the staffing of the profile and takes no deviation and no ` +
          'effort.',
      )
    } else {
      options.push(option)
    }
  }
  return faults.length === before ? { tasks, options } : undefined
}

function optionOf(value: unknown): Option | undefined {
  if (!isMapping(value) || typeof value['name'] !== 'string') return undefined
  const option: Option = { name: value['name'] }
  const { classes, tasks, efforts } = value
  if (!areRules(classes, tasks, TYPES.string)) return undefined
  if (classes !== undefined) option.classes = classes as NonNullable<Option['classes']>
  if (tasks !== undefined) option.tasks = tasks as NonNullable<Option['tasks']>
  if (efforts !== undefined) {
    if (!isMapping(efforts) || !areRules(efforts['classes'], efforts['tasks'], isEffort)) return undefined
    // The proposal prints the block as written and a run reads these two keys alone, so another key would show the
    // owner an effort that no run takes.
    if (Object.keys(efforts).some(key => key !== 'classes' && key !== 'tasks')) return undefined
    option.efforts = efforts as NonNullable<Option['efforts']>
  }
  return option
}

/**
 * Whether `classes` and `tasks`, each where it is given, map a class or a task id to a mapping of roles whose values
 * `isValue` takes.
 */
function areRules(classes: unknown, tasks: unknown, isValue: (value: unknown) => boolean): boolean {
  const isByRole = (entry: unknown): boolean =>
    isMapping(entry) && Object.entries(entry).every(([role, item]) => ROLES.includes(role as Role) && isValue(item))
  const isClasses = classes === undefined || (isMapping(classes) && Object.values(classes).every(isByRole))
  const isTasks =
    tasks === undefined ||
    (isMapping(tasks) && Object.keys(tasks).every(key => /^\d+$/.test(key)) && Object.values(tasks).every(isByRole))
  return isClasses && isTasks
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
  const pullRequest = value['pull_request']
  if (Object.hasOwn(value, 'pull_request') && !Number.isInteger(pullRequest)) {
    faults.push(`Task ${id}: the key pull_request of the block is not a row number.`)
  }
  if (faults.length > before) return undefined
  const block = Object.fromEntries(BLOCK.map(([key]) => [key, value[key]])) as TaskBlock
  return pullRequest === undefined ? block : { ...block, pull_request: pullRequest as number }
}

/**
 * The faults of the cut of the tasks into pull requests: the block `pull_requests` before the line `to` of the first
 * entry, and the key `pull_request` of each block that reads.
 */
function cutFaults(
  fences: readonly Fence[],
  to: number,
  blocks: ReadonlyMap<number, TaskBlock>,
  hasOutline: boolean,
): string[] {
  const faults: string[] = []
  const ordered = [...blocks.values()].sort((a, b) => a.task - b.task)
  const { value, broken } = blockWith(fences, 0, to, CUT)
  if (value === undefined) {
    // A block of the cut that does not parse reads as no block, so its parse error is the cause to name. Where the
    // outline block is missing, outlineIn names the same lines.
    if (hasOutline) {
      faults.push(...broken.map(fault => `The plan: ${fault}.`))
    }
    for (const { task, pull_request: row } of ordered) {
      if (row !== undefined) {
        faults.push(`Task ${task}: the block names the pull request ${row}, and the plan holds no block ${CUT}.`)
      }
    }
    return faults
  }

  const rows = value[CUT]
  // Each fault of a task would repeat this one.
  if (!Array.isArray(rows)) return [`The plan: the block ${CUT} holds no list of rows.`]
  for (const [index, row] of rows.entries()) {
    if (!isMapping(row) || !isText(row['title'])) {
      faults.push(`The plan: row ${index + 1} of ${CUT} needs a title that is not blank.`)
    }
  }
  for (let row = 1; row <= rows.length; row += 1) {
    if (!ordered.some(block => block.pull_request === row)) faults.push(`The plan: no task names row ${row} of ${CUT}.`)
  }
  let highest: { task: number; row: number } | undefined
  for (const { task, pull_request: row } of ordered) {
    if (row === undefined) {
      faults.push(`Task ${task}: the plan cuts its tasks into pull requests, and the block names none.`)
      continue
    }
    if (row < 1 || row > rows.length) {
      faults.push(`Task ${task}: the block names the pull request ${row}, and ${CUT} holds no row ${row}.`)
    }
    if (highest !== undefined && row < highest.row) {
      faults.push(
        `Task ${task}: its pull request ${row} comes before the pull request ${highest.row} of task ${highest.task}, ` +
          'and the task loop runs the tasks in the order of their ids.',
      )
    } else {
      highest = { task, row }
    }
  }
  return faults
}
