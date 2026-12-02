import { writeAndCommit } from './commit'
import {
  checkTop,
  codePathOfLane,
  isWorktreeOf,
  journal,
  laneFileIn,
  laneOf,
  type LaneRef,
  openState,
  pathOf,
  readState,
  taskIds,
  worktreeOfInput,
  writeState,
} from './lanes'
import { leased } from './lease'
import type { Locked } from './lock'
import type { Call, Input, Ports } from './ports'
import { type Project, profileIn } from './project'
import { branchOf, HEADS, numberText, writeYaml } from './records'
import { Refusal } from './refusal'
import { checkInputNames } from './schema'
import type { Dispatch, LaneFile, State } from './types'
import { print } from './yaml'

const INPUTS = ['lane', 'worktree']
/** The states of a run whose agent works in the folder of its lane, or starts there at its spawn. */
const IN_FLIGHT: ReadonlyArray<Dispatch['state']> = ['prepared', 'starting', 'started']

/** Refuses while one of the open `lanes` holds a run that is prepared, starting or started. */
async function checkIdle(locked: Locked, lanes: readonly LaneRef[], what: string): Promise<void> {
  for (const lane of lanes) {
    const dispatches = (await readState(locked, lane)).dispatches ?? {}
    const [ref, run] = Object.entries(dispatches).find(([, dispatch]) => IN_FLIGHT.includes(dispatch.state)) ?? []
    if (ref === undefined || run === undefined) continue
    throw new Refusal(
      `The lane ${numberText(lane.number)} holds the run ${ref}, which is ${run.state}, and ${what} would move the ` +
        'folder under it.',
      'Let the run end, then call again.',
    )
  }
}

/**
 * Refuses a checkout at `path` that lacks the base or a commit of a task of `lane`, since each range of the lane and
 * the check of the task commits at task_close would then fail in git.
 */
async function checkCommits(ports: Ports, path: string, lane: LaneRef, state: State): Promise<void> {
  const commits = [
    { commit: lane.file.base, of: 'the base' },
    ...taskIds(state.tasks).flatMap(task =>
      (state.tasks[task]?.commits ?? []).map(commit => ({ commit, of: `a commit of task ${task}` })),
    ),
  ]
  for (const { commit, of } of commits) {
    const held = await ports.host.run(['git', '-C', path, 'cat-file', '-e', `${commit}^{commit}`])
    if (held.exitCode === 0) continue
    throw new Refusal(
      `The checkout ${path} lacks the commit ${commit}, ${of} of lane ${numberText(lane.number)}.`,
      `Fetch the commit into ${path}, or call again with a checkout that holds it.`,
    )
  }
}

/**
 * The URL of the remote origin of the checkout at `path`, or null where git fails. An HTTPS remote can hold a token as
 * its user or its password, and the answer lands in the transcript, so the user info after each `://` of the URL goes.
 * That covers the form `<transport>::<address>` of a remote helper as well, as `https::https://user:token@host/x.git`,
 * where the address with its token follows a prefix.
 */
async function originOf(ports: Ports, path: string): Promise<string | null> {
  const ran = await ports.host.run(['git', '-C', path, 'remote', 'get-url', 'origin'])
  const url = ran.stdout.trim()
  return ran.exitCode === 0 && url !== '' ? url.replace(/:\/\/[^/]*@/g, '://') : null
}

/**
 * Checks `path`, the resolved new path of the code repository `name` of `project`, against `lanes`, the open lanes of
 * that repository, and answers the origin URL of the checkout for the owner to compare with the former one.
 */
export async function checkCodeMove(
  locked: Locked,
  project: Project,
  name: string,
  path: string,
  lanes: readonly LaneRef[],
): Promise<string | null> {
  const code = project.profile.code.find(entry => entry.name === name)
  if (code === undefined) throw new Error(`The profile names no code repository ${name} to move.`)
  await checkTop(locked, path)
  // A landing merges into the default branch, and a lane_open takes its merge base from it.
  const { branch } = code
  const verified = await locked.host.run(['git', '-C', path, 'rev-parse', '--verify', '--quiet', `${HEADS}${branch}`])
  if (verified.exitCode !== 0) {
    throw new Refusal(
      `The checkout ${path} of the code repository ${name} has no branch ${branch}, the default branch of its row.`,
      `Fetch or create ${branch} in ${path}, or call again with the default branch of the checkout as the branch of ` +
        `${name}.`,
    )
  }
  for (const lane of lanes) await checkCommits(locked, path, lane, await readState(locked, lane))
  await checkIdle(locked, lanes, `the new path of ${name}`)
  return originOf(locked, path)
}

/**
 * The operation of lane_set: moves the worktree of a lane to another worktree of its code repository, as after the
 * owner moved the worktree or profile_set moved the code repository.
 */
export async function setLane(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  checkInputNames(input, 'lane_set', INPUTS)
  const worktree = worktreeOfInput(input)
  const given = await laneOf(ports, project, input['lane'] as number)
  const subject = `Move the worktree of lane ${numberText(given.number)}`

  return writeAndCommit(ports, project, async locked => {
    const lane = await laneFileIn(locked, given)
    const read = await openState(locked, lane)
    const from = lane.file.worktree
    // Before the lease and each check, so a repeated call journals no move and meets no run of the lane.
    if (worktree === from) return { paths: [], subject, answer: print({ changed: [] }) }
    const state = await leased(locked, project.product, call, lane, read)
    // From the profile under the lock, since a profile_set can move the code repository while the call waits for it.
    const codePath = codePathOfLane({ ...project, profile: await profileIn(locked, project) }, lane)
    if (!(await isWorktreeOf(locked, worktree, codePath))) {
      throw new Refusal(
        `The path ${worktree} is no worktree of the code repository ${lane.file.code} at ${codePath}.`,
        `Call again with a worktree of ${codePath}.`,
      )
    }
    await checkTop(locked, worktree)
    const recorded = lane.file.branch ?? undefined
    const branch = await branchOf(locked, worktree)
    if (branch === undefined) {
      throw new Refusal(
        `The worktree ${worktree} has a detached HEAD, and a lane works on a branch.`,
        `Check out ${recorded ?? 'the branch of the lane'} in ${worktree}, then call again.`,
      )
    }
    if (recorded !== undefined && branch !== recorded) {
      throw new Refusal(
        `The worktree ${worktree} is on the branch ${branch}, and lane ${numberText(lane.number)} works on the ` +
          `branch ${recorded}.`,
        `Check out ${recorded} in ${worktree}, then call again.`,
      )
    }
    await checkCommits(locked, worktree, lane, state)
    await checkIdle(locked, [lane], 'the new worktree')

    // A lane with no branch on record takes the branch of the new worktree, so each later move holds it to that branch.
    const file: LaneFile = { ...lane.file, worktree, branch: recorded ?? branch }
    await writeYaml(locked, `${lane.folder}/lane.yaml`, file)
    await writeState(locked, lane, state)
    await journal(locked, lane, { event: 'lane', worktree, from })
    const changed = recorded === undefined ? ['branch', 'worktree'] : ['worktree']
    return { paths: [pathOf(lane)], subject, answer: print({ changed, origin: await originOf(locked, worktree) }) }
  })
}
