import { numberText } from '../../hooks/core/records'
import type { LaneFile, PrepFile } from '../../hooks/core/types'
import { print } from '../../hooks/core/yaml'
import type { World } from './fakes'
import { laneStateText } from './records'

/**
 * A lane that a prep hands over: an open lane by its number, with the text of its `ledger/state.yaml`, or a lane that
 * has not opened by the name of its row.
 */
export type PrepLane = { lane: number; state: string } | { lane: null; name: string }

/**
 * Puts the prep `prep` into the product repository at `product` with one row for each of `lanes` in their order, each
 * row of an open lane linked to it, and the folder of each open lane with a `lane.yaml` that names the prep and with
 * its state.
 */
export function putPrep(world: World, product: string, prep: string, lanes: readonly PrepLane[]): void {
  const nameOf = (row: PrepLane): string => (row.lane === null ? row.name : `${prep}-${row.lane}`)
  const file: PrepFile = {
    prep,
    state: 'handed-over',
    scope: [],
    lanes: lanes.map(row => ({ name: nameOf(row), handover: `handover-${nameOf(row)}.md`, lane: row.lane })),
    next: null,
  }
  world.put(`${product}/pipeline/preps/${prep}/prep.yaml`, print(file))
  for (const row of lanes) {
    if (row.lane === null) continue
    const name = nameOf(row)
    const folder = `${product}/pipeline/lanes/${numberText(row.lane)}-${name}`
    const laneFile: LaneFile = {
      lane: row.lane,
      name,
      kind: 'plan',
      prep,
      code: 'api',
      base: '7652c3e',
      worktree: `/work/${name}`,
      branch: null,
    }
    world.put(`${folder}/lane.yaml`, print(laneFile))
    world.put(`${folder}/ledger/state.yaml`, laneStateText(row.state))
  }
}
