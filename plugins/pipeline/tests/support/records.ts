import { entryLine, STATE } from '../../hooks/core/records'
import type { State } from '../../hooks/core/types'
import { parse, print } from '../../hooks/core/yaml'
import type { World } from './fakes'

/** `yaml`, the text of a lane state, with the keys that lane_open writes added where the text lacks one. */
export function laneStateText(yaml: string): string {
  const state = parse(yaml) as Partial<State>
  const { dispatches = {}, usage = {}, checks = [], inbox_seen = [] } = state
  return print({ ...state, dispatches, usage, checks, inbox_seen })
}

/** The parsed `ledger/state.yaml` of the lane in `folder`. */
export async function laneState(world: World, folder: string): Promise<State> {
  return parse(await world.files.read(`${folder}/${STATE}`)) as State
}

/**
 * Scripts `git -C <worktree> rev-parse --verify --quiet <commit>^{commit}^{tree}` to print the tree of each commit of
 * `trees`. The world answers another commit with an empty line, which the module reads as no tree.
 */
export function scriptTrees(world: World, worktree: string, trees: Readonly<Record<string, string>>): void {
  for (const [commit, tree] of Object.entries(trees)) {
    const lead = ['git', '-C', worktree, 'rev-parse', '--verify', '--quiet', `${commit}^{commit}^{tree}`]
    world.script(lead, { exitCode: 0, stdout: `${tree}\n`, stderr: '' })
  }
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
