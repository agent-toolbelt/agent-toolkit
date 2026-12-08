import { writeAndCommit } from './commit'
import { INBOX, laneOf, NOTE, openState, pathOf } from './lanes'
import type { Call, Input, Ports } from './ports'
import { boundOf, type Project } from './project'
import { nameStamp, numberText, stamp, writeText } from './records'
import { Refusal } from './refusal'
import { neededText, textOf } from './schema'
import type { InboxEntry } from './types'
import { print, printLine } from './yaml'

/** The sender of a note as the subject of its commit and the lane pane name it: `lane 004` or `prep maintenance-2`. */
export function senderLabel(from: InboxEntry['from']): string {
  return 'lane' in from ? `lane ${numberText(from.lane)}` : `prep ${from.prep}`
}

export async function sendInbox(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const to = await laneOf(ports, project, input['to'] as number)
  const from = await boundOf(ports, call, project)
  if (from === undefined) {
    throw new Refusal(
      'The session is bound to no lane and no prep, so the note would have no sender.',
      'Call status with the lane or the prep of the session, then call again.',
    )
  }
  const sender = 'lane' in from ? numberText(from.lane) : from.prep
  const label = senderLabel(from)
  const text = neededText(input, 'text', 'A note')
  const ruling = textOf(input, 'ruling')

  return writeAndCommit(ports, project, async locked => {
    await openState(locked, to)
    const at = stamp(await locked.clock.now())
    const folder = `${to.folder}/${INBOX}`
    const names = await locked.files.list(folder)
    // The notes of one sender in one minute need a name each.
    const base = `${nameStamp(at)}-${sender}`
    let name = `${base}${NOTE}`
    for (let n = 2; names.includes(name); n += 1) name = `${base}-${n}${NOTE}`

    const entry: InboxEntry = { at, from, ...(ruling === undefined ? {} : { ruling }), text }
    await writeText(locked, `${folder}/${name}`, `${printLine(entry)}\n`)
    return {
      // The note alone, as a file that no other writer touches. The other files of the lane belong to the lane's own
      // session, which adds the journal line when it takes the note up, so that two sessions do not write one file.
      paths: [`${pathOf(to)}/${INBOX}/${name}`],
      subject: `Send lane ${numberText(to.number)} a note from ${label}`,
      answer: print({ path: `${folder}/${name}` }),
    }
  })
}
