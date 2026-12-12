import { withRecords } from './commit'
import { journal, type LaneRef, laneOf, openState, readJournal, taskRow, writeState } from './lanes'
import { leased } from './lease'
import type { Locked } from './lock'
import type { Call, Input, Ports } from './ports'
import { prepOf, prepPath } from './preps'
import type { Project } from './project'
import {
  appendLine,
  appendLines,
  firstLineOf,
  joinWith,
  nextId,
  NOTES,
  numberText,
  readList,
  readText,
  stamp,
} from './records'
import { Refusal } from './refusal'
import { isMapping, isText, laneOrPrep, neededText, textOf, textsOf } from './schema'
import { parse, print } from './yaml'

/** A line of `rulings.yaml` of a lane or a prep. */
export type Ruling = {
  id: string
  at: string
  by: 'controller' | 'owner'
  text: string
  reason?: string
  words?: string
  task?: number
  eye?: boolean
  revises?: string
}

export const RULERS: ReadonlyArray<Ruling['by']> = ['controller', 'owner']

type Home = { file: string; label: string; lane?: LaneRef }

export async function loadRulings(ports: Ports, path: string): Promise<Ruling[]> {
  return readList<Ruling>(ports, path, 'rulings')
}

export function rulingsFile(lane: LaneRef): string {
  return `${lane.folder}/ledger/rulings.yaml`
}

export function prepRulingsFile(project: Project, name: string): string {
  return `${prepPath(project, name)}/rulings.yaml`
}

export function rulingLine(ruling: Ruling): string {
  return `${ruling.id}: ${ruling.text}`
}

/** The rulings that no later ruling revises. */
export function unrevised(rulings: readonly Ruling[]): Ruling[] {
  const revised = new Set(rulings.flatMap(ruling => (ruling.revises === undefined ? [] : [ruling.revises])))
  return rulings.filter(ruling => !revised.has(ruling.id))
}

export function inForce(rulings: readonly Ruling[], task: number | undefined): Ruling[] {
  return unrevised(rulings).filter(ruling => ruling.task === undefined || ruling.task === task)
}

/** The line of a ruling in the brief of a run with no task, which names the task of a ruling for one. */
export function rulingLineWithTask(ruling: Ruling): string {
  return ruling.task === undefined ? rulingLine(ruling) : `${ruling.id} (task ${ruling.task}): ${ruling.text}`
}

/** Whether a ruling for `task` itself is in force, which lets a dropped dependency of the task count as complete. */
export function hasTaskRuling(rulings: readonly Ruling[], task: number): boolean {
  return taskRuling(rulings, task) !== undefined
}

export function taskRuling(rulings: readonly Ruling[], task: number): Ruling | undefined {
  return inForce(rulings, task).find(ruling => ruling.task === task)
}

export function eyeLines(rulings: readonly Ruling[]): string[] {
  return rulings.filter(ruling => ruling.eye === true).map(rulingLine)
}

/**
 * The rulings and the journal lines of the lane that carry the mark for the owner's eye, with the whole journal for the
 * sums of its use. It writes nothing, because a lane that closed still answers them and takes no write but the count of
 * its closing turn.
 */
export async function markedForTheEye(
  locked: Locked,
  lane: LaneRef,
): Promise<{ rulings: Ruling[]; lines: Array<Record<string, unknown>>; journal: Array<Record<string, unknown>> }> {
  const rulings = (await loadRulings(locked, rulingsFile(lane))).filter(ruling => ruling.eye === true)
  const journal = await readJournal(locked, lane)
  const lines = journal.filter(line => line['eye'] === true)
  return { rulings, lines, journal }
}

/** The entries of the lane for the owner's eye in the keys of the answer of `status`, with the whole journal. */
export async function forTheEye(
  locked: Locked,
  lane: LaneRef,
): Promise<{
  marks: { eye: string[]; eye_journal: Array<Record<string, unknown>> }
  journal: Array<Record<string, unknown>>
}> {
  const { rulings, lines, journal } = await markedForTheEye(locked, lane)
  return { marks: { eye: rulings.map(rulingLine), eye_journal: lines }, journal }
}

export async function addRuling(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const by = input['by'] as Ruling['by']
  const reason = textOf(input, 'reason')
  const words = textOf(input, 'words')
  const revises = textOf(input, 'revises')
  const task = input['task'] as number | undefined
  if (by === 'owner' && words === undefined) {
    throw new Refusal("An owner's ruling needs the owner's words as typed.", 'Call again with words.')
  }
  if (by === 'controller' && reason === undefined) {
    throw new Refusal("A controller's ruling needs its reason.", 'Call again with reason.')
  }
  const home = await homeOf(ports, project, input)
  const lane = home.lane
  if (task !== undefined && lane === undefined) {
    throw new Refusal(`The ${home.label} has no tasks, so its ruling takes no task.`, 'Call again without task.')
  }

  // Under the lock, so that two sessions that add a ruling at the same moment cannot take the same id.
  return withRecords(ports, project, async locked => {
    const read = lane === undefined ? undefined : await openState(locked, lane)
    const state =
      lane === undefined || read === undefined ? undefined : await leased(locked, project.product, call, lane, read)
    const text = neededText(input, 'text', 'A ruling')
    const rulings = await loadRulings(locked, home.file)
    if (revises !== undefined && !rulings.some(ruling => ruling.id === revises)) {
      throw new Refusal(
        `The ${home.label} has no ruling ${revises} to revise.`,
        `Call again with the id of a ruling in ${home.file}.`,
      )
    }
    const row = state !== undefined && lane !== undefined && task !== undefined ? taskRow(state, lane, task) : undefined

    const id = nextRulingId(rulings, lane === undefined ? 'P-' : 'K-')
    const ruling: Ruling = {
      id,
      at: stamp(await locked.clock.now()),
      by,
      ...(task === undefined ? {} : { task }),
      text,
      ...(reason === undefined ? {} : { reason }),
      ...(words === undefined ? {} : { words }),
      ...(input['eye'] === true ? { eye: true } : {}),
      ...(revises === undefined ? {} : { revises }),
    }
    await appendLine(locked, home.file, ruling)
    if (lane !== undefined && state !== undefined) {
      const next =
        task === undefined || row === undefined
          ? state
          : { ...state, tasks: { ...state.tasks, [task]: { ...row, ruled_round: row.round } } }
      if (next !== read) await writeState(locked, lane, next)
      await journal(locked, lane, { event: 'ruling', id })
    }
    return print({ id })
  })
}

export async function recordRulings(ports: Ports, project: Project, _call: Call, input: Input): Promise<string> {
  const prep = input['prep'] as string
  await prepOf(ports, project, prep)
  const except = textsOf(input['except'], 'except')
  const folder = `${prepPath(project, prep)}/${NOTES}`
  const notes: Notes = { rows: `${folder}/delegated-rows.yaml`, entries: `${folder}/delegated-rulings.md` }
  const file = prepRulingsFile(project, prep)

  // Under the lock, so that two sessions that record rulings of the prep at the same moment cannot take the same ids.
  return withRecords(ports, project, async locked => {
    const entries = entryIdsOf(finishedLines(await readText(locked, notes.entries), notes))
    const rows = rowsOf(await readText(locked, notes.rows), notes)
    const strays = except.filter(id => !rows.some(row => row.id === id))
    if (strays.length > 0) {
      throw new Refusal(
        `No row of ${notes.rows} has the ids ${strays.join(', ')} of except.`,
        'Call again with the ids of rows under except.',
      )
    }
    checkEntries(rows, entries, notes)
    const rulings = await loadRulings(locked, file)
    const again = rows.filter(row => rulings.some(ruling => ruling.text.startsWith(`${row.id} (`)))
    if (again.length > 0) {
      throw new Refusal(
        `Rulings of ${file} head with the ids of the rows ${again.map(row => row.id).join(', ')}.`,
        `The rows of ${notes.rows} are on record. Record the rulings of a later read with mcp__pipeline__ruling_add.`,
      )
    }

    const at = stamp(await locked.clock.now())
    const added: Ruling[] = []
    const recorded: Record<string, string> = {}
    const leftOut: Record<'escalated' | 'hangs_on' | 'named', string[]> = { escalated: [], hangs_on: [], named: [] }
    for (const row of rows) {
      if (row.escalate !== undefined) leftOut.escalated.push(row.id)
      else if (row.hangs_on !== undefined) leftOut.hangs_on.push(row.id)
      else if (except.includes(row.id)) leftOut.named.push(row.id)
      else {
        const id = nextRulingId([...rulings, ...added], 'P-')
        const closing = row.eye === undefined ? '' : ` FOR THE OWNER'S EYE: ${row.eye}`
        added.push({
          id,
          at,
          by: 'controller',
          text: `${row.id} (${row.question}): ${row.ruling} ${row.lands}${closing}`,
          reason: row.reason,
          ...(row.eye === undefined ? {} : { eye: true }),
        })
        recorded[row.id] = id
      }
    }
    if (added.length > 0) await appendLines(locked, file, added)
    return print({ recorded, left_out: leftOut })
  })
}

function nextRulingId(used: readonly Ruling[], prefix: 'K-' | 'P-'): string {
  return nextId(used.map(ruling => ruling.id), prefix, 3, 1)
}

/** The rows file of the delegated read of a prep and its entries file. */
type Notes = { rows: string; entries: string }

/** The ids of the ### headings of the entries file, and those of its sections Escalated and For the owner's eye. */
type Entries = { headed: string[]; escalated: string[]; eye: string[] }

/** A row of notes/delegated-rows.yaml of a prep, which the agent of the delegated read appends for each entry. */
type Row = {
  id: string
  question: string
  ruling: string
  lands: string
  reason: string
  eye?: string
  escalate?: string
  hangs_on?: string
}

export const NEEDED = ['id', 'question', 'ruling', 'lands', 'reason'] as const
export const MARKS = ['eye', 'escalate', 'hangs_on'] as const
const ROW_KEYS: readonly string[] = [...NEEDED, ...MARKS]
// The entries of the same agent answer the questions of these keys with words such as no, which a row in double
// quotes holds as a text.
export const ANSWER_WORDS: readonly string[] = ['false', 'no', 'none', 'true', 'yes']
const COMPLETE = 'REPORT COMPLETE'
const ESCALATED = '## Escalated'
const EYE = "## For the owner's eye"

function fixRows(notes: Notes): string {
  return `Correct ${notes.rows} from the entries in ${notes.entries} and call again.`
}

/** The rows of the rows file, once each check of the rows passed. */
function rowsOf(text: string | undefined, notes: Notes): Row[] {
  if (text === undefined) throw new Refusal(`The prep has no rows file ${notes.rows}.`, fixRows(notes))
  let value: unknown
  try {
    value = parse(text)
  } catch (error) {
    throw new Refusal(`The rows file ${notes.rows} does not parse (${firstLineOf(error)}).`, fixRows(notes))
  }
  if (!Array.isArray(value) || value.length === 0) {
    throw new Refusal(`The rows file ${notes.rows} holds no list with a row.`, fixRows(notes))
  }
  refuseFaults(
    value.flatMap((entry, index) => rowFaults(entry, index + 1)),
    `Rows of ${notes.rows} do not fit the form of a row: the texts ${joinWith(NEEDED, 'and')}, and where they ` +
      `apply ${joinWith(MARKS, 'and')}.`,
    fixRows(notes),
  )
  const rows = value as Row[]
  refuseFaults(
    rows.flatMap((row, index) =>
      MARKS.filter(key => isAnswerWord(row[key])).map(
        key => `Row ${index + 1} (${row.id}) holds ${JSON.stringify(row[key])} under ${key}.`,
      ),
    ),
    `Rows of ${notes.rows} hold the word of an answer under a key that a row leaves out where its entry reads no.`,
    fixRows(notes),
  )
  const numbers = new Map<string, number[]>()
  rows.forEach((row, index) => numbers.set(row.id, [...(numbers.get(row.id) ?? []), index + 1]))
  refuseFaults(
    [...numbers].filter(([, at]) => at.length > 1).map(([id, at]) => `The rows ${at.join(', ')} hold the id ${id}.`),
    `Rows of ${notes.rows} share an id.`,
    fixRows(notes),
  )
  return rows
}

function rowFaults(entry: unknown, number: number): string[] {
  if (!isMapping(entry)) return [`Row ${number} is no mapping.`]
  const label = isText(entry['id']) ? `Row ${number} (${entry['id']})` : `Row ${number}`
  return [
    ...faultOver(
      NEEDED.filter(key => entry[key] === undefined),
      keys => `${label} lacks ${keys}.`,
    ),
    ...faultOver(
      Object.keys(entry).filter(key => !ROW_KEYS.includes(key)),
      keys => `${label} holds the keys ${keys}, which a row does not take.`,
    ),
    ...faultOver(
      ROW_KEYS.filter(key => entry[key] !== undefined && !isText(entry[key])),
      keys => `${label} holds no text that is not blank under ${keys}.`,
    ),
  ]
}

function isAnswerWord(value: string | undefined): boolean {
  return value !== undefined && ANSWER_WORDS.includes(value.trim().replace(/\.$/, '').toLowerCase())
}

function checkEntries(rows: readonly Row[], entries: Entries, notes: Notes): void {
  const { headed, escalated, eye } = entries
  refuseFaults(
    [
      ...faultOver(
        idsOf(rows.filter(row => !headed.includes(row.id))),
        ids => `No ### heading names the rows ${ids}.`,
      ),
      ...faultOver(
        headed.filter(id => !rows.some(row => row.id === id)),
        ids => `No row answers the headings ${ids}.`,
      ),
      ...sectionFaults(rows, escalated, 'escalate', 'Escalated'),
      ...sectionFaults(rows, eye, 'eye', "For the owner's eye"),
    ],
    `The rows of ${notes.rows} disagree with the entries of ${notes.entries}.`,
    fixRows(notes),
  )
}

/** The faults of the rows against the ids that the section `section` of the entries file lists for the mark `key`. */
function sectionFaults(
  rows: readonly Row[],
  listed: readonly string[],
  key: 'escalate' | 'eye',
  section: string,
): string[] {
  return [
    ...faultOver(
      idsOf(rows.filter(row => row[key] === undefined && listed.includes(row.id))),
      ids => `The section ${section} lists ${ids}, whose rows hold no ${key}.`,
    ),
    ...faultOver(
      idsOf(rows.filter(row => row[key] !== undefined && !listed.includes(row.id))),
      ids => `The rows ${ids} hold ${key}, which the section ${section} does not list.`,
    ),
    ...faultOver(
      listed.filter(id => !rows.some(row => row.id === id)),
      ids => `The section ${section} lists ${ids}, which no row has.`,
    ),
  ]
}

function idsOf(rows: readonly Row[]): string[] {
  return rows.map(row => row.id)
}

/**
 * The lines of notes/delegated-rulings.md without their closing spaces, once they show a read that finished. A product
 * with no .gitattributes can hold the file with CRLF. The agent writes the section Escalated and the line REPORT
 * COMPLETE last, so a read that stopped early leaves rows that match a part of the batch alone.
 */
function finishedLines(text: string | undefined, notes: Notes): string[] {
  const lines = (text ?? '').split(/\r?\n/).map(line => line.trimEnd())
  refuseFaults(
    [
      ...(lines.includes(ESCALATED) ? [] : [`It holds no section ${ESCALATED}.`]),
      ...(lines.filter(line => line !== '').at(-1) === COMPLETE ? [] : [`Its last line is not ${COMPLETE}.`]),
    ],
    `The entries file ${notes.entries} is not complete, so the delegated read has not finished.`,
    `Call again once the delegated read has ended ${notes.entries} with ${COMPLETE}, and dispatch the read again ` +
      'where its run ended without that line.',
  )
  return lines
}

/** The ids of the entries of notes/delegated-rulings.md by their ### headings, and those that its sections list. */
function entryIdsOf(lines: readonly string[]): Entries {
  const entries: Entries = { headed: [], escalated: [], eye: [] }
  let section: 'escalated' | 'eye' | undefined
  for (const line of lines) {
    if (line.startsWith('#')) {
      section = line === ESCALATED ? 'escalated' : line === EYE ? 'eye' : undefined
      // The form `### <the question's id>, <the item's id>: <the question>` of kit/brief-delegated-rulings.md.
      if (line.startsWith('### ')) entries.headed.push(line.slice('### '.length).split(',', 1)[0] ?? '')
    } else if (section !== undefined && line.startsWith('- ')) {
      entries[section].push(line.slice('- '.length).split(':', 1)[0] ?? '')
    }
  }
  return entries
}

/** The one sentence that `say` makes of the names that fail a check, or none where no name fails it. */
function faultOver(names: readonly string[], say: (names: string) => string): string[] {
  return names.length === 0 ? [] : [say(names.join(', '))]
}

/** A refusal that lists each fault after `reason`, where a check found one. */
function refuseFaults(faults: readonly string[], reason: string, next: string): void {
  if (faults.length > 0) throw new Refusal(`${reason} ${faults.join(' ')}`, next)
}

async function homeOf(ports: Ports, project: Project, input: Input): Promise<Home> {
  const holder = laneOrPrep(input, 'ruling')
  if ('lane' in holder) {
    const lane = await laneOf(ports, project, holder.lane)
    const label = `lane ${numberText(lane.number)}`
    return { file: rulingsFile(lane), label, lane }
  }
  const { prep } = holder
  await prepOf(ports, project, prep)
  return { file: prepRulingsFile(project, prep), label: `prep ${prep}` }
}
