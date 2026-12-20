import { writeAndCommit } from './commit'
import { checkPullRequest, pullRequestsOf } from './landing'
import {
  checkBaseHeld,
  checkTop,
  checkWorktree,
  codePathOfLane,
  journal,
  laneFileIn,
  laneOf,
  type LaneRef,
  openLeased,
  openRunOf,
  openState,
  pathOf,
  taskIds,
  worktreeOfInput,
  writeState,
} from './lanes'
import { leased } from './lease'
import type { Locked } from './lock'
import type { Call, Input, Ports } from './ports'
import { type Project, projectIn } from './project'
import { branchOf, gitLine, HEADS, isHeld, numberText, revParse, writeYaml } from './records'
import { Refusal } from './refusal'
import { checkCommit, textOf, textsOf } from './schema'
import type { LaneFile, Profile, State } from './types'
import { print } from './yaml'

/** Refuses while one of the `open` lanes holds a run that is prepared, starting or started. */
function checkIdle(open: ReadonlyArray<{ lane: LaneRef; state: State }>, what: string): void {
  for (const { lane, state } of open) {
    const run = openRunOf(state.dispatches)
    if (run === undefined) continue
    throw new Refusal(
      `The lane ${numberText(lane.number)} holds the run ${run.ref}, which is ${run.state}, and ${what} would move ` +
        'the folder under it.',
      'Let the run end, then call again.',
    )
  }
}

/**
 * Refuses a checkout at `path` that lacks the base or a commit of a task of `lane`, since each range of the lane and
 * the check of the task commits at task_close would then fail in git. With `isOnHead`, as for the worktree of the lane,
 * the base must be an ancestor of HEAD, since a clone can hold a commit on another ref while the branch of the
 * worktree is behind it, and the lane would then go on without that work. A task commit there may also stand in HEAD
 * as a patch-equivalent change, since closing-out-lanes rebases the branch of an open lane onto the default branch
 * when the base moved, which rewrites each task commit.
 */
async function checkCommits(
  ports: Ports,
  path: string,
  lane: LaneRef,
  state: State,
  isOnHead = false,
): Promise<void> {
  const commits = [
    { commit: lane.file.base, of: 'the base', held: isOnHead ? ('ancestor' as const) : ('clone' as const) },
    ...taskIds(state.tasks).flatMap(task =>
      (state.tasks[task]?.commits ?? []).map(commit => ({
        commit,
        of: `a commit of task ${task}`,
        held: isOnHead ? ('change' as const) : ('clone' as const),
      })),
    ),
  ]
  const checked = await Promise.all(
    commits.map(async entry => ({ ...entry, isHeld: await isHeld(ports, path, entry.commit, entry.held) })),
  )
  const missing = checked.find(entry => !entry.isHeld)
  if (missing === undefined) return
  const of = `${missing.of} of lane ${numberText(lane.number)}`
  const next = `Bring that work onto the branch of ${path}, or call again with a worktree whose HEAD holds it.`
  if (missing.held === 'change') {
    throw new Refusal(
      `The HEAD of ${path} neither descends from the commit ${missing.commit}, ${of}, nor holds an equivalent change.`,
      next,
    )
  }
  if (missing.held === 'ancestor') {
    throw new Refusal(`The HEAD of ${path} does not descend from the commit ${missing.commit}, ${of}.`, next)
  }
  throw new Refusal(
    `The checkout ${path} lacks the commit ${missing.commit}, ${of}.`,
    `Fetch the commit into ${path}, or call again with a checkout that holds it.`,
  )
}

/**
 * The URL of the remote origin of the checkout at `path`, or null where git fails. An HTTPS remote can hold a token as
 * its user, its password or a signed query, and the answer lands in the transcript, so the user info after each `://`
 * of the URL goes, and the query and the fragment after the first `://` go as well. That covers the form
 * `<transport>::<address>` of a remote helper too, as `https::https://user:token@host/x.git`, where the address with
 * its token follows a prefix. An address with no `://`, as a local path or the scp form, keeps a `?` or a `#`, which is
 * part of its path there.
 */
async function originOf(ports: Ports, path: string): Promise<string | null> {
  const url = await gitLine(ports, path, ['remote', 'get-url', 'origin'])
  return url?.replace(/:\/\/[^/]*@/g, '://').replace(/(:\/\/[^?#]*)[?#].*$/, '$1') ?? null
}

/**
 * Checks `path`, the resolved new path of the code repository `code`, against `open`, the open lanes of that repository
 * with their states, and answers the origin URL of the checkout for the owner to compare with the former one.
 */
export async function checkCodeMove(
  locked: Locked,
  code: Profile['code'][number],
  path: string,
  open: ReadonlyArray<{ lane: LaneRef; state: State }>,
): Promise<string | null> {
  await checkTop(locked, path)
  // A landing merges into the default branch, and a lane_open takes its merge base from it.
  const { name, branch } = code
  if ((await revParse(locked, path, ['--verify', '--quiet', `${HEADS}${branch}`])) === undefined) {
    throw new Refusal(
      `The checkout ${path} of the code repository ${name} has no branch ${branch}, the default branch of its row.`,
      `Fetch or create ${branch} in ${path}, or call again with the default branch of the checkout as the branch of ` +
        `${name}.`,
    )
  }
  for (const { lane, state } of open) await checkCommits(locked, path, lane, state)
  checkIdle(open, `the new path of ${name}`)
  return originOf(locked, path)
}

/**
 * The branch of `worktree`. Refuses a detached HEAD with the reason `detached`, and a branch other than the one that
 * `lane` records, each with the next step `next`.
 */
async function laneBranchOf(
  locked: Locked,
  lane: LaneRef,
  worktree: string,
  detached: string,
  next: string,
): Promise<string> {
  const recorded = lane.file.branch ?? undefined
  const branch = await branchOf(locked, worktree)
  if (branch === undefined) throw new Refusal(detached, next)
  if (recorded !== undefined && branch !== recorded) {
    throw new Refusal(
      `The worktree ${worktree} is on the branch ${branch}, and lane ${numberText(lane.number)} works on the ` +
        `branch ${recorded}.`,
      next,
    )
  }
  return branch
}

async function writeLaneFile(
  locked: Locked,
  lane: LaneRef,
  file: LaneFile,
  state: State,
  line: Record<string, unknown>,
): Promise<void> {
  await writeYaml(locked, `${lane.folder}/lane.yaml`, file)
  await writeState(locked, lane, state)
  await journal(locked, lane, { event: 'lane', ...line })
}

/**
 * The operation of lane_set: moves the worktree of a lane to another worktree of its code repository, as after the
 * owner moved the worktree or profile_set moved the code repository, records the pull requests that land the lane,
 * records the base of the lane, as after the restack of a stacked lane, or records the trusted accounts of the lane. A
 * base is a commit, since a branch name on record moves with its branch. The worktree is on the branch of the lane,
 * since a rebase that stopped on a conflict leaves a detached HEAD on top of the target, and its HEAD descends from the
 * base, since each range from the base to the head would otherwise hold commits of another lane. The call with a base
 * answers changed and the base.
 */
export async function setLane(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const urls = input['pull_requests'] === undefined ? undefined : textsOf(input['pull_requests'], 'pull_requests')
  const accounts =
    input['trusted_accounts'] === undefined ? undefined : textsOf(input['trusted_accounts'], 'trusted_accounts')
  const base = textOf(input, 'base')
  if ([base, urls, accounts, input['worktree']].filter(value => value !== undefined).length !== 1) {
    throw new Refusal(
      'A lane_set moves the worktree of a lane, records its pull requests, records its base or records its trusted ' +
        'accounts, and the call names none of base, pull_requests, trusted_accounts and worktree or more than one.',
      'Call again with one of base, pull_requests, trusted_accounts and worktree.',
    )
  }
  if (urls !== undefined) return setPullRequests(ports, project, call, input['lane'] as number, urls)
  if (accounts !== undefined) return setTrustedAccounts(ports, project, call, input['lane'] as number, accounts)
  if (base !== undefined) return setBase(ports, project, call, input['lane'] as number, base)
  const worktree = worktreeOfInput(input)
  const given = await laneOf(ports, project, input['lane'] as number)
  const subject = `Move the worktree of lane ${numberText(given.number)}`

  return writeAndCommit(ports, project, async locked => {
    const lane = await laneFileIn(locked, given)
    const read = await openState(locked, lane)
    const from = lane.file.worktree
    // After the lane is read and before the lease, so a repeated call journals no move and meets no run of the lane.
    if (worktree === from) return { paths: [], subject, answer: print({ changed: [] }) }
    const state = await leased(locked, project.product, call, lane, read)
    // From the profile under the lock, since a profile_set can move the code repository while the call waits for it.
    const codePath = codePathOfLane(await projectIn(locked, project), lane)
    await checkWorktree(locked, worktree, lane.file.code, codePath)
    const recorded = lane.file.branch ?? undefined
    const branch = await laneBranchOf(
      locked,
      lane,
      worktree,
      `The worktree ${worktree} has a detached HEAD, and a lane works on a branch.`,
      `Check out ${recorded ?? 'the branch of the lane'} in ${worktree}, then call again.`,
    )
    await checkCommits(locked, worktree, lane, state, true)
    checkIdle([{ lane, state }], 'the new worktree')

    // A lane with no branch on record takes the branch of the new worktree, so each later move holds it to that branch.
    const file: LaneFile = { ...lane.file, worktree, branch: recorded ?? branch }
    await writeLaneFile(locked, lane, file, state, { worktree, from })
    const changed = recorded === undefined ? ['branch', 'worktree'] : ['worktree']
    return { paths: [pathOf(lane)], subject, answer: print({ changed, origin: await originOf(locked, worktree) }) }
  })
}

/**
 * The call of lane_set that records the pull requests of lane `number`, from the bottom of the stack up. It reads no
 * run, since it moves no folder.
 */
async function setPullRequests(
  ports: Ports,
  project: Project,
  call: Call,
  number: number,
  urls: readonly string[],
): Promise<string> {
  if (urls.length === 0) {
    throw new Refusal(
      'The list of the pull requests of a lane holds at least one URL, and the call gives none.',
      'Call again with the URLs that gh pr create printed, from the bottom of the stack up.',
    )
  }
  for (const url of urls) checkPullRequest(url)
  const given = await laneOf(ports, project, number)

  return writeAndCommit(ports, project, async locked => {
    const lane = await laneFileIn(locked, given)
    const state = await openLeased(locked, project, call, lane)
    const file: LaneFile = { ...lane.file, pull_requests: [...urls] }
    await writeLaneFile(locked, lane, file, state, { pull_requests: urls })
    return {
      paths: [pathOf(lane)],
      subject: `Record the pull requests of lane ${numberText(lane.number)}`,
      answer: print({
        changed: ['pull_requests'],
        pull_requests: pullRequestsOf(locked, project.profile, { ...lane, file }),
      }),
    }
  })
}

/**
 * The call of lane_set that records the trusted accounts of lane `number`, which the commands of its pull requests
 * name in place of the list of the profile. It reads no run, since it moves no folder.
 */
async function setTrustedAccounts(
  ports: Ports,
  project: Project,
  call: Call,
  number: number,
  accounts: readonly string[],
): Promise<string> {
  const given = await laneOf(ports, project, number)

  return writeAndCommit(ports, project, async locked => {
    const lane = await laneFileIn(locked, given)
    const state = await openLeased(locked, project, call, lane)
    const file: LaneFile = { ...lane.file, trusted_accounts: [...accounts] }
    await writeLaneFile(locked, lane, file, state, { trusted_accounts: accounts })
    const pullRequests = pullRequestsOf(locked, project.profile, { ...lane, file })
    return {
      paths: [pathOf(lane)],
      subject: `Record the trusted accounts of lane ${numberText(lane.number)}`,
      answer: print({
        changed: ['trusted_accounts'],
        ...(pullRequests.length > 0 ? { pull_requests: pullRequests } : {}),
      }),
    }
  })
}

/**
 * The call of lane_set that records the base of lane `number`. It reads no run, since the restack moved the commits
 * under each run before the call.
 */
async function setBase(ports: Ports, project: Project, call: Call, number: number, base: string): Promise<string> {
  checkCommit('base', base, `lane ${numberText(number)}`, 'the commit of the target of the restack')
  const given = await laneOf(ports, project, number)

  return writeAndCommit(ports, project, async locked => {
    const lane = await laneFileIn(locked, given)
    const state = await openLeased(locked, project, call, lane)
    const { worktree, base: from } = lane.file
    const label = `lane ${numberText(lane.number)}`
    await laneBranchOf(
      locked,
      lane,
      worktree,
      `The worktree ${worktree} of ${label} has a detached HEAD, as inside a rebase that stopped on a conflict.`,
      `Finish or abort the rebase in ${worktree}, check out ${lane.file.branch ?? 'the branch of the lane'} there, ` +
        'then call again.',
    )
    await checkBaseHeld(
      locked,
      worktree,
      base,
      label,
      `Finish the restack onto ${base} in ${worktree}, then call again.`,
    )

    const file: LaneFile = { ...lane.file, base }
    await writeLaneFile(locked, lane, file, state, { base, from })
    return {
      paths: [pathOf(lane)],
      subject: `Record the base of ${label}`,
      answer: print({ changed: ['base'], base }),
    }
  })
}
