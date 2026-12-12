import { writeAndCommit } from './commit'
import type { Call, Input, Ports } from './ports'
import type { Project } from './project'
import { joinHead, nextId, numberText, readText, splitHead, stamp, writeText } from './records'
import { Refusal } from './refusal'
import { neededText, textOf, textsOf } from './schema'
import type { ItemHead } from './types'
import { print } from './yaml'

/**
 * An item's id, the paths that its change wrote, relative to the product repository as `writeAndCommit` takes them,
 * and its head as written.
 */
export type Change = { id: string; paths: string[]; head: ItemHead }

type Target = ItemHead['target']
type Line = ItemHead['history'][number]
type Item = { head: ItemHead; body: string }

/** The fields of a new item. Its target starts with no prep and no lane. */
export type NewItem = {
  kind: ItemHead['kind']
  title: string
  body: string
  origin: ItemHead['origin']['by']
  target?: Partial<Target>
  words?: string
}

/** The fields of a change of an item. The target merges over the item's target, and a change with no state keeps it. */
export type ItemChange = {
  note: string
  state?: ItemHead['state']
  target?: Partial<Target>
  commit?: string
  words?: string
}

/** In the order of the sections of the index. */
export const KINDS: ReadonlyArray<ItemHead['kind']> = ['defect', 'idea', 'question', 'request', 'residual']
export const ORIGINS: ReadonlyArray<ItemHead['origin']['by']> = ['agent', 'controller', 'owner']
export const STATES: ReadonlyArray<ItemHead['state']> = ['assigned', 'closed', 'dropped', 'open', 'parked']

const ITEMS = 'pipeline/register/items'
const INDEX = 'pipeline/register/INDEX.md'
// An id becomes part of a path, so an id such as `../x` must not reach the files.
const ID = /^R-\d+$/

// The break keeps the line inside the 120 columns of a Markdown file.
const INTRO =
  'The pipeline module writes this file from the heads in `items/` at each change of an item, so an edit by hand is\n' +
  'lost at the next change.'

/**
 * The new item, with no lock, no commit and no write of the index, so that a caller can run it inside its own lock and
 * write the index once after its changes. `lane` is the lane that the point came up in, which the caller finds.
 */
export async function putItem(ports: Ports, project: Project, item: NewItem, lane: number | null): Promise<Change> {
  const target = { prep: null, lane: null, ...item.target }
  const id = nextId(await ports.files.list(`${project.product}/${ITEMS}`), 'R-', 4, 1)
  const head: ItemHead = {
    id,
    kind: item.kind,
    state: target.prep === null && target.lane === null ? 'open' : 'assigned',
    title: item.title,
    origin: { by: item.origin, at: stamp(await ports.clock.now()), lane, words: item.words ?? null },
    target,
    history: [],
  }
  return saveItem(ports, project, head, `\n${item.body.trimEnd()}\n`)
}

/**
 * The change of an item, with no lock, no commit and no write of the index, so that a caller can run it inside its own
 * lock and write the index once after its changes.
 */
export async function changeItem(ports: Ports, project: Project, id: string, change: ItemChange): Promise<Change> {
  return applyChange(ports, project, id, await itemOf(ports, project, id), change)
}

async function applyChange(
  ports: Ports,
  project: Project,
  id: string,
  { head, body }: Item,
  change: ItemChange,
): Promise<Change> {
  const state = change.state ?? head.state
  const target = { ...head.target, ...change.target }
  const { commit, words } = change
  // A later call on a closed item may not take its lane away, and only the move into closed names a commit.
  if ((state === 'closed' && target.lane === null) || (change.state === 'closed' && commit === undefined)) {
    throw new Refusal(
      `A close of ${id} needs a lane in its target and the commit that delivered it.`,
      'Call again with target.lane and commit.',
    )
  }
  if (change.state === 'dropped' && words === undefined) {
    throw new Refusal(`A drop of ${id} needs the owner's words as typed.`, 'Ask the owner, then call again with words.')
  }

  const line: Line = { at: stamp(await ports.clock.now()), state, note: change.note }
  if (commit !== undefined) line.commit = commit
  if (words !== undefined) line.words = words
  const changed: ItemHead = { ...head, state, target, history: [...head.history, line] }
  return saveItem(ports, project, changed, body)
}

async function saveItem(ports: Ports, project: Project, head: ItemHead, body: string): Promise<Change> {
  const path = itemPath(head.id)
  await writeText(ports, `${project.product}/${path}`, joinHead(head, body))
  return { id: head.id, paths: [path], head }
}

function itemPath(id: string): string {
  return `${ITEMS}/${id}.md`
}

export async function addItem(
  ports: Ports,
  project: Project,
  call: Call,
  input: Input,
  lane: number | null,
): Promise<string> {
  return writeAndCommit(ports, project, async ports => {
    const { id, paths } = await putItem(ports, project, newItemOf(call, input), lane)
    const index = await writeIndex(ports, project)
    return { paths: [...paths, index], subject: `Add register item ${id}`, answer: print({ id }) }
  })
}

function newItemOf(call: Call, input: Input): NewItem {
  const origin = input['origin'] as ItemHead['origin']['by']
  // The owner's words reach the main loop alone, so words that a role agent hands in as the owner's are its own.
  if (origin === 'owner' && call.agentId !== undefined) {
    throw new Refusal(
      'A role agent cannot name the owner as the origin of an item.',
      "Report the point to the controller, which records it with the owner's words.",
    )
  }
  const words = textOf(input, 'words')
  if (origin === 'owner' && words === undefined) {
    throw new Refusal("An item that the owner raised needs the owner's words as typed.", 'Call again with words.')
  }
  // The field holds the owner's words as typed, so words of another origin would pass as the owner's.
  if (origin !== 'owner' && words !== undefined) {
    throw new Refusal(
      `An item of the origin ${origin} takes no words, which hold the owner's words alone.`,
      'Call again without words.',
    )
  }
  return {
    kind: input['kind'] as ItemHead['kind'],
    title: neededText(input, 'title', 'The title of an item'),
    body: neededText(input, 'body', 'The body of an item'),
    origin,
    target: targetOf(input['target']),
    words,
  }
}

export async function setItem(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const id = textOf(input, 'id')
  const listed = textsOf(input['ids'], 'ids')
  const ids = [...new Set([...(id === undefined ? [] : [id]), ...listed])]
  if (ids.length === 0) throw new Refusal('The call names no register item.', 'Call again with id or ids.')
  return writeAndCommit(ports, project, async ports => {
    const changes: Change[] = []
    for (const named of ids) {
      // Read before the parse, so that a first id that the register lacks is refused ahead of the faults of the other
      // fields.
      const item = await itemOf(ports, project, named)
      changes.push(await applyChange(ports, project, named, item, changeOf(input, named)))
    }
    const index = await writeIndex(ports, project)
    const rows = changes.map(({ head }) => ({ id: head.id, state: head.state, target: head.target }))
    return {
      paths: [...changes.flatMap(change => change.paths), index],
      subject: `Change register ${ids.length === 1 ? 'item' : 'items'} ${ids.join(', ')}`,
      answer: listed.length === 0 ? print(rows[0]) : print({ items: rows }),
    }
  })
}

function changeOf(input: Input, id: string): ItemChange {
  return {
    note: neededText(input, 'note', `The note of a change of ${id}`),
    state: input['state'] as ItemHead['state'] | undefined,
    target: targetOf(input['target']),
    commit: textOf(input, 'commit'),
    words: textOf(input, 'words'),
  }
}

export async function loadHeads(ports: Ports, project: Project): Promise<ItemHead[]> {
  // A write that failed before its mv leaves `<id>.md.<process token>.tmp` beside the items.
  const ids = (await ports.files.list(`${project.product}/${ITEMS}`)).flatMap(
    name => /^(R-\d+)\.md$/.exec(name)?.[1] ?? [],
  )
  return Promise.all(ids.map(async id => (await itemOf(ports, project, id)).head))
}

/** The head of each item by its id, in the order that loadHeads reads them. */
export async function headsById(ports: Ports, project: Project): Promise<Map<string, ItemHead>> {
  return new Map((await loadHeads(ports, project)).map(head => [head.id, head]))
}

/** Whether a lane can deliver the item or a prep take it into its scope. */
export function isTakeable(state: ItemHead['state'] | undefined): boolean {
  return state === 'open' || state === 'assigned'
}

/** Whether the item is done with, so that the index and the status leave it out of the open items. */
export function isSettled(state: ItemHead['state']): boolean {
  return state === 'closed' || state === 'dropped'
}

/**
 * The path that it answers is relative to the product repository. A caller that passes `heads` passes the head of each
 * item as written, in the order that loadHeads reads them.
 */
export async function writeIndex(ports: Ports, project: Project, heads?: readonly ItemHead[]): Promise<string> {
  await writeText(ports, `${project.product}/${INDEX}`, indexOf(heads ?? (await loadHeads(ports, project))))
  return INDEX
}

function indexOf(heads: readonly ItemHead[]): string {
  const sections = KINDS.map(kind => {
    const items = heads.filter(head => head.kind === kind)
    const open = items.filter(head => !isSettled(head.state))
    const count = (state: ItemHead['state']): number => items.filter(head => head.state === state).length
    const rows = open.map(
      head =>
        `| ${head.id} | ${head.state} | ${cellOf(head.title)} | ${targetText(head.target)} | ` +
        `${head.origin.at.slice(0, 10)} |`,
    )
    const table =
      rows.length === 0
        ? 'No open item.'
        : ['| Id | State | Title | Target | Date |', '|---|---|---|---|---|', ...rows].join('\n')
    return `## ${kind}\n\n${table}\n\nClosed: ${count('closed')}, dropped: ${count('dropped')}.\n`
  })
  return `# Register\n\n${INTRO}\n\n${sections.join('\n')}`
}

async function itemOf(ports: Ports, project: Project, id: string): Promise<Item> {
  const text = ID.test(id) ? await readText(ports, `${project.product}/${itemPath(id)}`) : undefined
  if (text === undefined) {
    throw new Refusal(`The register holds no item ${id}.`, 'Find the id in pipeline/register/INDEX.md and call again.')
  }
  const { head, body } = splitHead(text)
  return { head: head as ItemHead, body }
}

// The schema check of the adapter stops at the top level of an input, so the keys inside a target are checked here.
function targetOf(value: unknown): Partial<Target> | undefined {
  if (value === undefined) return undefined
  const target: Partial<Target> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'prep' && (entry === null || typeof entry === 'string')) target.prep = entry
    else if (key === 'lane' && (entry === null || Number.isInteger(entry))) target.lane = entry as number | null
    else {
      throw new Refusal(
        `The target holds ${key}: ${JSON.stringify(entry)}, and a target takes a prep name and a lane number.`,
        'Call again with a target of prep, lane or both.',
      )
    }
  }
  return target
}

// A pipe or a line break in a title would end the cell or the row.
function cellOf(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/\|/g, '\\|')
}

function targetText({ prep, lane }: Target): string {
  const parts: string[] = []
  if (prep !== null) parts.push(`prep ${prep}`)
  if (lane !== null) parts.push(`lane ${numberText(lane)}`)
  return parts.length === 0 ? 'none' : parts.join(', ')
}
