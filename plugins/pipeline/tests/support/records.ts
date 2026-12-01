import { STATE } from '../../hooks/core/records'
import type { State } from '../../hooks/core/types'
import { parse } from '../../hooks/core/yaml'
import type { World } from './fakes'

/** The parsed `ledger/state.yaml` of the lane in `folder`. */
export async function laneState(world: World, folder: string): Promise<State> {
  return parse(await world.files.read(`${folder}/${STATE}`)) as State
}
