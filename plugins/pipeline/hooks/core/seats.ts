import { withRecords } from './commit'
import { laneOf, type LaneRef, openState, REVIEW_COPIES, REVIEWED, trackedReviewPath, writeState } from './lanes'
import { leased } from './lease'
import type { Locked } from './lock'
import { MODEL, MODEL_FORM, TEMPLATES } from './models'
import type { Call, Input, Ports } from './ports'
import type { Project } from './project'
import { mustRun, nameStamp, numberText, readText, stamp, writeText } from './records'
import { Refusal } from './refusal'
import { textOf } from './schema'
import { projectFor, projectOfCall } from './selection'
import type { SeatRow, State } from './types'
import { print } from './yaml'

export const POINTS = [1, 2] as const
export const SEAT_CHOICES = ['adversarial', 'both', 'regular'] as const

type Template = (typeof TEMPLATES)[number]

/** One run of a review: a template on a row of the seat matrix. */
type Seat = { template: Template; row: string; launcher: string; model: string | undefined; effort: string }

type Setup = { seats: Seat[]; focus: string | undefined }

const WORKING_TREE = 'working-tree'
/** The stage of kit/stages.yaml at which review point 2 runs. */
const POINT_TWO = 'branch-review'
/**
 * A repository path as run-seat.sh takes it. The seat starts in the folder of its report, from which a relative path
 * names another folder, and the path stands unquoted in the allow rules of the seat, which a space or a quote breaks.
 */
const REPO = /^\/[A-Za-z0-9._+/@-]*$/
/** `REPO` in words, for a refusal or a tool description. */
export const REPO_FORM = 'path that starts with / and holds letters, digits and the marks . _ + / @ - alone'
/** The seat matrix of a call outside a project, which has no profile. */
const DEFAULT_MATRIX: readonly SeatRow[] = [{ name: 'default', launcher: 'default', effort: 'max' }]
/** The order of the seats of a row in an answer. */
const ORDER: readonly Template[] = ['regular', 'adversarial']

/**
 * Answers the names and the commands of the review seats, one command per line, and runs none of them: a seat takes
 * hours, and a command that a hook starts ends after ten minutes.
 */
export async function seatCommands(ports: Ports, call: Call, input: Input): Promise<string> {
  const lane = input['lane'] as number | undefined
  const point = input['point'] as number | undefined
  const repo = textOf(input, 'repo')
  const base = textOf(input, 'base')
  const head = textOf(input, 'head')
  const ofLane = lane !== undefined || point !== undefined
  const ofRange = repo !== undefined || base !== undefined || head !== undefined
  if (repo !== undefined && !REPO.test(repo)) {
    throw new Refusal(
      `The repo ${repo} is no ${REPO_FORM}, so run-seat.sh refuses the blocks that name it.`,
      `Call again with repo as a ${REPO_FORM}.`,
    )
  }

  if (lane !== undefined && point !== undefined && !ofRange) {
    const project = await projectOfCall(ports, call)
    const ref = await laneOf(ports, project, lane)
    const openSetup = async (locked: Locked): Promise<{ state: State; setup: Setup }> => {
      const read = await openState(locked, ref)
      const state = await leased(locked, project.product, call, ref, read)
      // The worktree is the repository of each block of the lane, so it takes the check of a repo before any write.
      const { worktree } = ref.file
      if (!REPO.test(worktree)) {
        throw new Refusal(
          `The worktree ${worktree} of lane ${numberText(lane)} is no ${REPO_FORM}, so run-seat.sh refuses the ` +
            'blocks that name it.',
          'Tell the owner that no seat can review the lane in this worktree, and ask how to review it.',
        )
      }
      const setup = await setupOf(locked, input, project)
      if (state !== read) await writeState(locked, ref, state)
      return { state, setup }
    }
    // The folder reviews/ of the lane is no ignored scratch, and a later commit of the lane folder takes the blocks
    // along, so they take the check of the checkout as each record does.
    if (point === 1) {
      return withRecords(ports, project, async locked => {
        const { setup } = await openSetup(locked)
        return answer(setup, await pointOne(locked, ref, setup))
      })
    }
    return withRecords(ports, project, async locked => {
      const { state, setup } = await openSetup(locked)
      const folder = `${ref.folder}/reviews/point-2`
      const range = [ref.file.worktree, ref.file.base, await pointTwoHead(locked, state, folder)]
      return answer(setup, await branchCommands(locked, setup, range, folder, 'point2'))
    })
  }

  if (repo !== undefined && head === WORKING_TREE && !ofLane) {
    // The blocks of a working tree diff name HEAD as the base, so a seat would review another range than the call asks.
    if (base !== undefined && base !== 'HEAD') {
      throw new Refusal(
        `A working tree review takes HEAD as its base, and the call names ${base}.`,
        'Call again without base.',
      )
    }
    const project = await projectFor(ports, call)
    const setup = await setupOf(ports, input, project)
    const folder = await reviewFolder(ports, project)
    await writeWorkingTreeBlocks(ports, repo, folder, 'review', setup.focus)
    return answer(setup, runCommands(ports, setup, folder, 'review'))
  }

  if (repo !== undefined && base !== undefined && head !== undefined && !ofLane) {
    const project = await projectFor(ports, call)
    const setup = await setupOf(ports, input, project)
    const folder = await reviewFolder(ports, project)
    return answer(setup, await branchCommands(ports, setup, [repo, base, head], folder, 'review'))
  }

  throw new Refusal(
    'seat_commands takes lane and point, or repo and head with base for a range, or repo with head working-tree and ' +
      'no base or the base HEAD.',
    'Call again with one of these sets and no input outside it.',
  )
}

/** The names of the seats come first, since check_record takes a seat by its name. */
function answer(setup: Setup, commands: readonly string[]): string {
  return print({ seats: setup.seats.map(nameOf), commands })
}

/** The name of a seat, which is also the name of its report file. */
function nameOf(seat: Seat): string {
  return `${seat.template}-${seat.row}`
}

/**
 * The seats of a call: each chosen template on each chosen row that runs it. It refuses a launcher that is not
 * installed, so a caller writes nothing before.
 */
async function setupOf(ports: Ports, input: Input, project: Project | undefined): Promise<Setup> {
  const chosen = input['seats'] as (typeof SEAT_CHOICES)[number] | undefined
  const templates = chosen === undefined || chosen === 'both' ? ORDER : [chosen]
  const rows = rowsOf(project?.profile.seats ?? DEFAULT_MATRIX, input['rows'] as readonly string[] | undefined)
  const launcher = textOf(input, 'launcher')
  const model = textOf(input, 'model')
  // run-seat.sh hands the model to the launcher behind --model, where a value such as --some-flag reads as a flag.
  if (model !== undefined && !MODEL.test(model)) {
    throw new Refusal(
      `The model ${model} is no ${MODEL_FORM}.`,
      'Call again with the model as one word, or without model.',
    )
  }
  const effort = textOf(input, 'effort')

  const seats = rows.flatMap(row =>
    templates
      .filter(template => (row.templates ?? TEMPLATES).includes(template))
      .map(template => ({
        template,
        row: row.name,
        launcher: launcher ?? row.launcher,
        // A model belongs to the launcher that serves it, so a launcher of the call takes the model of the call alone.
        model: launcher === undefined ? (model ?? row.model) : model,
        effort: effort ?? row.effort,
      })),
  )
  if (seats.length === 0) {
    throw new Refusal(
      `No row of the call runs the template ${templates.join(' or ')}, so the call would start no seat.`,
      'Call again with rows that run the template, or without seats for each template of the rows.',
    )
  }
  for (const name of new Set(seats.map(seat => seat.launcher))) await mustBeInstalled(ports, name)
  return {
    seats,
    // The adversarial seat reads its focus from the one line of the block that starts with Focus:.
    focus: textOf(input, 'focus')?.replace(/\s*\n\s*/g, ' '),
  }
}

/** The rows of the matrix that the call names, or each row for a call that names none. */
function rowsOf(matrix: readonly SeatRow[], names: readonly string[] | undefined): readonly SeatRow[] {
  if (names === undefined || names.length === 0) return matrix
  const unknown = names.find(name => !matrix.some(row => row.name === name))
  if (unknown !== undefined) {
    throw new Refusal(
      `The seat matrix holds no row ${unknown}. Its rows are ${matrix.map(row => row.name).join(', ')}.`,
      'Call again with rows of the matrix, or without rows for each row.',
    )
  }
  return matrix.filter(row => names.includes(row.name))
}

/** Refuses a launcher that the owner did not install. The runner of a seat would fail on it only when it starts. */
async function mustBeInstalled(ports: Ports, launcher: string): Promise<void> {
  const found = await ports.host.run(['bash', `${ports.pluginRoot}/seats/find-launcher.sh`, launcher])
  if (found.exitCode === 0) return
  // The script ends with 2 and one line for the owner when no such launcher is installed, and else it met a fault.
  if (found.exitCode !== 2) throw new Error(`find-launcher.sh ${launcher} failed: ${found.stderr.trim()}`)
  throw new Refusal(
    found.stderr.trim(),
    'Give this line to the owner in the first line of your next message, start no seat and pick no other launcher. ' +
      'Call again when the owner installed the launcher or named another one.',
  )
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
  const status = await mustRun(ports, argv, `git status in ${worktree}`)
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

/**
 * The head of the blocks of point 2: HEAD for its first run, and the head of the blocks of that run once a seat of the
 * point is on record, since make-seat-blocks.sh writes both blocks again and a new run of a failed seat must review the
 * revision that the other seats reviewed.
 */
async function pointTwoHead(ports: Ports, state: State, folder: string): Promise<string> {
  const isRun = (state.checks ?? []).some(check => check.kind === 'seat' && check.stage === POINT_TWO)
  const block = isRun ? await readText(ports, `${folder}/point2-regular-seat.md`) : undefined
  return /^Head: (\S+)$/m.exec(block ?? '')?.[1] ?? 'HEAD'
}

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

/**
 * One run per seat. The rows share the block of a template, under the name that make-seat-blocks.sh gives it, and each
 * seat writes a report of its own beside the blocks.
 */
function runCommands(ports: Ports, setup: Setup, folder: string, prefix: string): string[] {
  return setup.seats.map(seat =>
    command(ports, 'run-seat.sh', [
      seat.launcher,
      seat.template,
      seat.effort,
      `${folder}/${prefix}-${seat.template}-seat.md`,
      `${folder}/${nameOf(seat)}.md`,
      ...(seat.model === undefined ? [] : [seat.model]),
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

async function reviewFolder(ports: Ports, project: Project | undefined): Promise<string> {
  if (project === undefined) return (await mustRun(ports, ['mktemp', '-d'], 'mktemp -d')).stdout.trim()
  const reviews = `${project.product}/pipeline/scratch/reviews`
  await mustRun(ports, ['mkdir', '-p', reviews], `mkdir -p ${reviews}`)
  // Two reviews of one minute get a folder each, since the seats of each write reports of the same names. A mkdir
  // without -p fails on a folder that exists, so of two sessions in one minute one claims the name and the other takes
  // the next.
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
