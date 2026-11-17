import { writeAndCommit } from './commit'
import { journal, type LaneRef, laneOf, numberText, pathOf, readState, writeState } from './lanes'
import type { Call, Input, Ports } from './ports'
import { loadPrep, prepFolder } from './preps'
import type { Project } from './project'
import { appendLine, nextId, readYaml, stamp } from './records'
import { Refusal } from './refusal'
import { textOf } from './schema'
import { print } from './yaml'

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

/** The file of the rulings, the folder to commit relative to the product repository, and a name for the texts. */
type Home = { file: string; folder: string; label: string; lane?: LaneRef }

export async function loadRulings(ports: Ports, path: string): Promise<Ruling[]> {
  const rulings = await readYaml(ports, path)
  if (rulings === undefined || rulings === null) return []
  if (!Array.isArray(rulings)) throw new Error(`The file ${path} holds no list of rulings.`)
  return rulings as Ruling[]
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

  return writeAndCommit(ports, project.gitDir, project.product, async ports => {
    const rulings = await loadRulings(ports, home.file)
    if (revises !== undefined && !rulings.some(ruling => ruling.id === revises)) {
      throw new Refusal(
        `The ${home.label} has no ruling ${revises} to revise.`,
        `Call again with the id of a ruling in ${home.file}.`,
      )
    }
    const state = lane !== undefined && task !== undefined ? await readState(ports, lane) : undefined
    const row = task === undefined ? undefined : state?.tasks[task]
    if (task !== undefined && row === undefined) {
      throw new Refusal(`The ${home.label} holds no task ${task}.`, 'Call again with a task of the lane.')
    }

    const id = nextId(rulings.map(ruling => ruling.id), 'K-', 3, 1)
    const ruling: Ruling = {
      id,
      at: stamp(await ports.clock.now()),
      by,
      ...(task === undefined ? {} : { task }),
      text: input['text'] as string,
      ...(reason === undefined ? {} : { reason }),
      ...(words === undefined ? {} : { words }),
      ...(input['eye'] === true ? { eye: true } : {}),
      ...(revises === undefined ? {} : { revises }),
    }
    await appendLine(ports, home.file, ruling)
    if (lane !== undefined) {
      if (state !== undefined && task !== undefined && row !== undefined) {
        const tasks = { ...state.tasks, [task]: { ...row, ruled_round: row.round } }
        await writeState(ports, lane, { ...state, tasks })
      }
      await journal(ports, lane, { event: 'ruling', id })
    }
    return { paths: [home.folder], subject: `Add ruling ${id} to ${home.label}`, answer: print({ id }) }
  })
}

async function homeOf(ports: Ports, project: Project, input: Input): Promise<Home> {
  const number = input['lane'] as number | undefined
  const prep = textOf(input, 'prep')
  if (number !== undefined && prep === undefined) {
    const lane = await laneOf(ports, project, number)
    const label = `lane ${numberText(lane.number)}`
    return { file: `${lane.folder}/ledger/rulings.yaml`, folder: pathOf(lane), label, lane }
  }
  if (prep !== undefined && number === undefined) {
    if ((await loadPrep(ports, project, prep)) === undefined) {
      throw new Refusal(`The project holds no prep ${prep}.`, 'Find the name in pipeline/preps/ and call again.')
    }
    const folder = prepFolder(prep)
    return { file: `${project.product}/${folder}/rulings.yaml`, folder, label: `prep ${prep}` }
  }
  throw new Refusal(
    'A ruling belongs to one lane or one prep, and the call names both or neither.',
    'Call again with lane or prep.',
  )
}
