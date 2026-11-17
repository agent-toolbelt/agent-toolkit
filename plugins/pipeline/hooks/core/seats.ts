import { laneOf, type LaneRef, REVIEW_COPIES, REVIEWED, readState, trackedReviewPath } from './lanes'
import type { Call, Input, Ports } from './ports'
import { findProject, type Project, projectIn } from './project'
import { nameStamp, numberText, readText, stamp, writeText } from './records'
import { Refusal } from './refusal'
import { textOf } from './schema'
import { print } from './yaml'

export const POINTS = [1, 2] as const
export const SEAT_CHOICES = ['adversarial', 'both', 'regular'] as const

type Seat = 'adversarial' | 'regular'

/** What one call prints the seats with: the route, the effort, the seats and the focus of the adversarial seat. */
type Setup = { route: string; effort: string; seats: Seat[]; focus: string | undefined }

const WORKING_TREE = 'working-tree'

/**
 * Answers the commands of the review seats, one per line, and runs none of them: a seat takes hours, and a command
 * that a hook starts ends after ten minutes.
 */
export async function seatCommands(ports: Ports, call: Call, input: Input): Promise<string> {
  const lane = input['lane'] as number | undefined
  const point = input['point'] as number | undefined
  const repo = textOf(input, 'repo')
  const base = textOf(input, 'base')
  const head = textOf(input, 'head')
  const ofLane = lane !== undefined || point !== undefined
  const ofRange = repo !== undefined || base !== undefined || head !== undefined

  if (lane !== undefined && point !== undefined && !ofRange) {
    const project = await findProject(ports, call.cwd)
    const ref = await laneOf(ports, project, lane)
    const { closed } = await readState(ports, ref)
    if (closed !== undefined) {
      throw new Refusal(
        `The lane ${numberText(lane)} closed at ${closed.at}, so it has no review point left.`,
        'Leave the lane as it is, and open a new lane for work that is left.',
      )
    }
    const setup = setupOf(input, project)
    if (point === 1) return print({ commands: await pointOne(ports, ref, setup) })
    const folder = `${ref.folder}/reviews/point-2`
    const range = [ref.file.worktree, ref.file.base, 'HEAD']
    return print({ commands: await branchCommands(ports, setup, range, folder, 'point2') })
  }

  if (repo !== undefined && base !== undefined && head !== undefined && !ofLane) {
    const project = await projectIn(ports, call.cwd)
    const setup = setupOf(input, project)
    const folder = await reviewFolder(ports, project)
    if (head !== WORKING_TREE) {
      return print({ commands: await branchCommands(ports, setup, [repo, base, head], folder, 'review') })
    }
    await writeWorkingTreeBlocks(ports, repo, folder, 'review', setup.focus)
    return print({ commands: runCommands(ports, setup, folder, 'review') })
  }

  throw new Refusal(
    'seat_commands takes lane and point, or repo, base and head.',
    'Call again with one of the two sets and none of the other.',
  )
}

function setupOf(input: Input, project: Project | undefined): Setup {
  const chosen = input['seats'] as (typeof SEAT_CHOICES)[number] | undefined
  return {
    route: textOf(input, 'route') ?? project?.profile.seats.route ?? 'primary',
    effort: textOf(input, 'effort') ?? project?.profile.seats.effort ?? 'max',
    seats: chosen === undefined || chosen === 'both' ? ['regular', 'adversarial'] : [chosen],
    // The adversarial seat reads its focus from the one line of the block that starts with Focus:.
    focus: textOf(input, 'focus')?.replace(/\s*\n\s*/g, ' '),
  }
}

/** The copies of the spec and the plan go into the lane's worktree, where a working tree diff shows them as new. */
async function pointOne(ports: Ports, lane: LaneRef, setup: Setup): Promise<string[]> {
  const { worktree } = lane.file
  // Before the first write, since the worktree is the owner's code checkout and a copy would overwrite a tracked file.
  const tracked = await trackedReviewPath(ports, worktree)
  if (tracked !== undefined) {
    throw new Refusal(
      `The worktree ${worktree} tracks ${tracked} in ${REVIEW_COPIES}/, the folder of the copies of the spec and the ` +
        'plan for review point 1.',
      'Ask the owner how to review the spec and the plan, since the copies cannot go into a tracked folder.',
    )
  }

  for (const name of REVIEWED) {
    const text = await readText(ports, `${lane.folder}/${name}`)
    if (text === undefined) {
      throw new Refusal(
        `The lane ${numberText(lane.number)} has no ${name}.`,
        `Have the author write ${name} in the folder of the lane, then call again.`,
      )
    }
    await writeText(ports, `${worktree}/${REVIEW_COPIES}/${name}`, text)
  }

  // An ignore rule keeps a copy out of the working tree diff, and the seat would review the plan without reading it.
  const argv = ['git', '-C', worktree, 'status', '--porcelain', '--untracked-files=all', '--', REVIEW_COPIES]
  const status = await ports.host.run(argv)
  if (status.exitCode !== 0) throw new Error(`git status in ${worktree} failed: ${status.stderr.trim()}`)
  const lines = status.stdout.split('\n')
  const hidden = REVIEWED.filter(name => !lines.includes(`?? ${REVIEW_COPIES}/${name}`))
  if (hidden.length > 0) {
    throw new Refusal(
      `Git status in ${worktree} does not show ${hidden.map(name => `${REVIEW_COPIES}/${name}`).join(' and ')} as ` +
        `untracked, so a seat would review a diff that lacks the lane's ${hidden.join(' and ')}.`,
      `Lift what hides ${REVIEW_COPIES}/ in the worktree (git check-ignore -v names an ignore rule), then call again.`,
    )
  }

  const folder = `${lane.folder}/reviews/point-1`
  await writeWorkingTreeBlocks(ports, worktree, folder, 'point1', setup.focus)
  return runCommands(ports, setup, folder, 'point1')
}

/** The call of make-seat-blocks.sh for the range `[repo, base, head]` and the runs of the seats on its blocks. */
async function branchCommands(
  ports: Ports,
  setup: Setup,
  range: readonly string[],
  folder: string,
  prefix: string,
): Promise<string[]> {
  const blocks = [...range, folder, prefix]
  if (setup.focus !== undefined) {
    const file = `${folder}/${prefix}-focus.txt`
    await writeText(ports, file, `Focus: ${setup.focus}\n`)
    blocks.push(file)
  }
  return [command(ports, 'make-seat-blocks.sh', blocks), ...runCommands(ports, setup, folder, prefix)]
}

/** The blocks under the names that make-seat-blocks.sh gives them, and the reports beside them. */
function runCommands(ports: Ports, setup: Setup, folder: string, prefix: string): string[] {
  return setup.seats.map(seat =>
    command(ports, 'run-seat.sh', [
      setup.route,
      seat,
      setup.effort,
      `${folder}/${prefix}-${seat}-seat.md`,
      `${folder}/${seat}.md`,
    ]),
  )
}

/** The two blocks of a working tree diff, in the form of the skill running-codex-reviews. */
async function writeWorkingTreeBlocks(
  ports: Ports,
  repo: string,
  folder: string,
  prefix: string,
  focus: string | undefined,
): Promise<void> {
  const head = await ports.host.run(['git', '-C', repo, 'rev-parse', 'HEAD'])
  if (head.exitCode !== 0) {
    throw new Refusal(
      `The path ${repo} has no commit at HEAD (${head.stderr.trim()}).`,
      `Check that ${repo} is a git checkout with a commit, then call again.`,
    )
  }
  const block = [
    `Repository: ${repo}`,
    'Target: working tree diff',
    'Base ref: HEAD',
    `Merge-base: ${head.stdout.trim()}`,
    'Head: uncommitted; the staged, unstaged and untracked changes against HEAD',
    'Commit log: none',
    '',
  ].join('\n')
  await writeText(ports, `${folder}/${prefix}-regular-seat.md`, block)
  await writeText(ports, `${folder}/${prefix}-adversarial-seat.md`, `${block}Focus: ${focus ?? 'none'}\n`)
}

/** A new folder for the blocks and the reports of a range: under scratch/ of the project, or a temporary one. */
async function reviewFolder(ports: Ports, project: Project | undefined): Promise<string> {
  if (project === undefined) {
    const made = await ports.host.run(['mktemp', '-d'])
    if (made.exitCode !== 0) throw new Error(`mktemp -d failed: ${made.stderr.trim()}`)
    return made.stdout.trim()
  }
  const reviews = `${project.root}/scratch/reviews`
  const made = await ports.host.run(['mkdir', '-p', reviews])
  if (made.exitCode !== 0) throw new Error(`mkdir -p ${reviews} failed: ${made.stderr.trim()}`)
  // Two reviews of one minute get a folder each, since the seats of each write regular.md and adversarial.md. A
  // mkdir without -p fails on a folder that exists, so of two sessions in one minute one claims the name and the other
  // takes the next.
  const at = `${reviews}/${nameStamp(stamp(await ports.clock.now()))}`
  for (let n = 1; ; n += 1) {
    const folder = n === 1 ? at : `${at}-${n}`
    const claimed = await ports.host.run(['mkdir', folder])
    if (claimed.exitCode === 0) return folder
    if (!(await ports.files.exists(folder))) throw new Error(`mkdir ${folder} failed: ${claimed.stderr.trim()}`)
  }
}

/** A command in the form of the README of seats/, which an allow rule of the form `bash <script path> *` matches. */
function command(ports: Ports, script: string, args: readonly string[]): string {
  return ['bash', `${ports.pluginRoot}/seats/${script}`, ...args].map(shellWord).join(' ')
}

// A word with a space or a quote would split or break the command, so it goes into single quotes.
function shellWord(word: string): string {
  return /^[\w%+,./:=@-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`
}
