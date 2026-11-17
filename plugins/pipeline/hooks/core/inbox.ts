import { writeAndCommit } from './commit'
import { INBOX, laneOf, NOTE, pathOf } from './lanes'
import type { Call, Input, Ports } from './ports'
import { boundOf, type Project } from './project'
import { numberText, stamp, writeText } from './records'
import { Refusal } from './refusal'
import { textOf } from './schema'
import type { InboxEntry } from './types'
import { print, printLine } from './yaml'

export async function sendInbox(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const to = await laneOf(ports, project, input['to'] as number)
  const bound = await boundOf(ports, call, project)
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
    let name = `${base}${NOTE}`
    for (let n = 2; names.includes(name); n += 1) name = `${base}-${n}${NOTE}`

    const entry: InboxEntry = { at, from, ...(ruling === undefined ? {} : { ruling }), text: input['text'] as string }
    await writeText(ports, `${folder}/${name}`, `${printLine(entry)}\n`)
    return {
      // The note alone, as a file that no other writer touches. The other files of the lane belong to the lane's own
      // session, which adds the journal line when it takes the note up, so that two sessions do not write one file.
      paths: [`${pathOf(to)}/${INBOX}/${name}`],
      subject: `Send lane ${numberText(to.number)} a note from ${label}`,
      answer: print({ path: `${folder}/${name}` }),
    }
  })
}
