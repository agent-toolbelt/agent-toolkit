import { writeAndCommit } from './commit'
import { journal, type LaneRef, laneOf, numberText, pathOf, readState, writeState } from './lanes'
import type { Call, Input, Ports } from './ports'
import { boundOf, type Project } from './project'
import { readYaml, stamp, writeText } from './records'
import { Refusal } from './refusal'
import { textOf } from './schema'
import type { InboxEntry } from './types'
import { print, printLine } from './yaml'

// Relative to the folder of a lane.
const INBOX = 'ledger/inbox'
const SUFFIX = '.yaml'

export async function sendInbox(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const to = await laneOf(ports, project, input['to'] as number)
  const bound = await boundOf(ports, call)
  const from: InboxEntry['from'] | undefined =
    bound.lane !== undefined ? { lane: bound.lane } : bound.prep !== undefined ? { prep: bound.prep } : undefined
  if (from === undefined) {
    throw new Refusal(
      'The session is bound to no lane and no prep, so the note would have no sender.',
      'Call status with the lane or the prep of the session, then call again.',
    )
  }
  const sender = 'lane' in from ? numberText(from.lane) : from.prep
  const label = 'lane' in from ? `lane ${sender}` : `prep ${sender}`
  const ruling = textOf(input, 'ruling')

  return writeAndCommit(ports, project.gitDir, project.product, async ports => {
    const at = stamp(await ports.clock.now())
    const folder = `${to.folder}/${INBOX}`
    const names = await ports.files.list(folder)
    // A file name holds no colon, and the notes of one sender in one minute need a name each.
    const base = `${at.replace(':', '')}-${sender}`
    let name = `${base}${SUFFIX}`
    for (let n = 2; names.includes(name); n += 1) name = `${base}-${n}${SUFFIX}`

    const entry: InboxEntry = { at, from, ...(ruling === undefined ? {} : { ruling }), text: input['text'] as string }
    await writeText(ports, `${folder}/${name}`, `${printLine(entry)}\n`)
    const journaled = await journal(ports, to, { event: 'inbox', file: name })
    return {
      // By path, since the folder of the lane can hold its own uncommitted work.
      paths: [`${pathOf(to)}/${INBOX}/${name}`, journaled],
      subject: `Send lane ${numberText(to.number)} a note from ${label}`,
      answer: print({ path: `${folder}/${name}` }),
    }
  })
}

/**
 * Answers the entries of the lane's inbox that the lane has not seen and records them as seen, with no lock and no
 * commit, so that a caller runs it inside its own lock and commits the folder of the lane.
 */
export async function takeNew(ports: Ports, lane: LaneRef): Promise<InboxEntry[]> {
  const state = await readState(ports, lane)
  const seen = state.inbox_seen ?? []
  // A write that failed before its mv leaves `<name>.yaml.tmp` beside the entries. The stems sort a name before its
  // `-2`, which a listing of the full names puts first.
  const stems = (await ports.files.list(`${lane.folder}/${INBOX}`))
    .filter(name => name.endsWith(SUFFIX))
    .map(name => name.slice(0, -SUFFIX.length))
  const names = stems
    .sort()
    .map(stem => `${stem}${SUFFIX}`)
    .filter(name => !seen.includes(name))
  if (names.length === 0) return []

  const entries: InboxEntry[] = []
  for (const name of names) entries.push((await readYaml(ports, `${lane.folder}/${INBOX}/${name}`)) as InboxEntry)
  await writeState(ports, lane, { ...state, inbox_seen: [...seen, ...names] })
  return entries
}
