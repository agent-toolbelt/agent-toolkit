import { entryLine, STATE } from '../../hooks/core/records'
import type { State } from '../../hooks/core/types'
import { parse, print } from '../../hooks/core/yaml'
import type { World } from './fakes'

/** The parsed `ledger/state.yaml` of the lane in `folder`. */
export async function laneState(world: World, folder: string): Promise<State> {
  return parse(await world.files.read(`${folder}/${STATE}`)) as State
}

/**
 * Writes the lane in `folder` as another session does: `edit` changes its state, and `line` goes to the end of its
 * journal.
 */
export async function writeLane(
  world: World,
  folder: string,
  edit: (state: State) => State,
  line: Record<string, unknown>,
): Promise<void> {
  world.put(`${folder}/${STATE}`, print(edit(await laneState(world, folder))))
  const journal = `${folder}/ledger/journal.yaml`
  const head = (await world.files.exists(journal)) ? await world.files.read(journal) : ''
  world.put(journal, `${head}${entryLine(line)}`)
}
