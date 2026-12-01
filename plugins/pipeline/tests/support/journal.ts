import { parse } from '../../hooks/core/yaml'
import type { World } from './fakes'

/** The newest line of `ledger/journal.yaml` of the lane in `folder`. */
export async function lastJournalLine(world: World, folder: string): Promise<unknown> {
  const lines = parse(await world.files.read(`${folder}/ledger/journal.yaml`)) as unknown[]
  return lines[lines.length - 1]
}
