import { commitIn, gitDirOf, withRecords } from './commit'
import { laneFileIn, laneOf, type LaneRef, openState, pathOf, PLAN, SPEC, writeState } from './lanes'
import { leased } from './lease'
import type { Locked } from './lock'
import { MODEL, MODEL_FORM, TEMPLATES } from './models'
import type { Call, Input, Ports } from './ports'
import { type Project, projectIn } from './project'
import { mustRun, nameStamp, numberText, readText, REPO, REPO_FORM, stamp, writeText } from './records'
import { Refusal } from './refusal'
import { textOf } from './schema'
import { projectOfCall, projectOrNone } from './selection'
import type { SeatRow, State } from './types'
import { print } from './yaml'

export const POINTS = [1, 2] as const
export const SEAT_CHOICES = ['adversarial', 'both', 'regular'] as const

type Template = (typeof TEMPLATES)[number]

/** One run of a review: a template on a row of the seat matrix. */
type Seat = { template: Template; row: string; launcher: string; model: string | undefined; effort: string }

type Setup = { seats: Seat[]; focus: string | undefined }

/**
 * The lane with its lane.yaml read under the lock, its state under the lease of the call, the seats of the call, and
 * for point 1 the product of its blocks.
 */
type Opened = { lane: LaneRef; state: State; setup: Setup; product: string }

const WORKING_TREE = 'working-tree'
/** The stage of kit/stages.yaml at which review point 1 runs. */
const POINT_ONE = 'review-point-1'
/** The stage of kit/stages.yaml at which review point 2 runs. */
const POINT_TWO = 'branch-review'
/** The files of a lane's folder that review point 1 reviews. */
const DOCUMENTS = [SPEC, PLAN]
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
    const given = await laneOf(ports, project, lane)
    const openSetup = async (locked: Locked): Promise<Opened> => {
      const ref = await laneFileIn(locked, given)
      const read = await openState(locked, ref)
      const state = await leased(locked, project.product, call, ref, read)
      // The worktree is the repository of each block of the lane, and `product` the product of each block of point 1,
      // so they take the check of a repo before any write.
      const { worktree } = ref.file
      if (!REPO.test(worktree)) {
        throw new Refusal(
          `The worktree ${worktree} of lane ${numberText(lane)} is no ${REPO_FORM}, so run-seat.sh refuses the ` +
            'blocks that name it.',
          'Tell the owner that no seat can review the lane in this worktree, and ask how to review it.',
        )
      }
      const product = point === 1 ? await pointOneProduct(locked, project, worktree) : project.product
      if (point === 1 && !REPO.test(product)) {
        throw new Refusal(
          `The checkout ${product} of the records is no ${REPO_FORM}, so run-seat.sh refuses the blocks of point 1 ` +
            'that name it.',
          'Tell the owner that no seat can review the spec and the plan of the lane in this checkout, and ask how to ' +
            'review them.',
        )
      }
      // From the profile under the lock, since a profile_set can change the seat matrix while the call waits for it.
      const setup = await setupOf(locked, input, await projectIn(locked, project))
      if (state !== read) await writeState(locked, ref, state)
      return { lane: ref, state, setup, product }
    }
    // The folder reviews/ of the lane is no ignored scratch, and a later commit of the lane folder takes the blocks
    // along, so they take the check of the checkout as each record does. The commit of point 1 takes the lock itself.
    if (point === 1) return pointOne(ports, project, given, openSetup)
    return withRecords(ports, project, async locked => {
      const { lane: ref, state, setup } = await openSetup(locked)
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
    const project = await projectOrNone(ports, call)
    const setup = await setupOf(ports, input, project)
    const folder = await reviewFolder(ports, project)
    // The lines of the two blocks of a working tree diff, in the form of the skill pipeline:running-external-reviews.
    const lines = [
      `Repository: ${repo}`,
      'Target: working tree diff',
      'Base ref: HEAD',
      `Merge-base: ${await headOf(ports, repo)}`,
      'Head: uncommitted; the staged, unstaged and untracked changes against HEAD',
      'Commit log: none',
    ]
    await writeBlocks(ports, folder, 'review', lines, setup.focus)
    return answer(setup, runCommands(ports, setup, folder, 'review'))
  }

  if (repo !== undefined && base !== undefined && head !== undefined && !ofLane) {
    const project = await projectOrNone(ports, call)
    const setup = await setupOf(ports, input, project)
    const folder = await reviewFolder(ports, project)
    return answer(setup, await branchCommands(ports, setup, [repo, base, head], folder, 'review'))
  }

  throw new Refusal(
    'seat_commands takes lane and point, or repo and head with base for a range, or repo with head working-tree and ' +
      'no base or the base HEAD.',
    'Call again with one of these sets. Each set also takes effort, focus, launcher, model, rows and seats.',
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

/**
 * Commits the lane folder and answers the runs over the spec and the plan at a commit of the product repository, so
 * that each seat of the point reads the same text, whatever changes in the lane folder after the call.
 */
async function pointOne(
  ports: Ports,
  project: Project,
  lane: LaneRef,
  open: (locked: Locked) => Promise<Opened>,
): Promise<string> {
  const folder = `${lane.folder}/reviews/point-1`
  const documents = DOCUMENTS.map(name => `${pathOf(lane)}/${name}`)
  return withRecords(ports, project, async locked => {
    const { lane: opened, state, setup, product } = await commitIn(locked, project, async locked => {
      const opened = await open(locked)
      for (const name of DOCUMENTS) {
        if (await locked.files.exists(`${lane.folder}/${name}`)) continue
        throw new Refusal(
          `The lane ${numberText(lane.number)} has no ${name}.`,
          `Have the author write ${name} in the folder of the lane, then call again.`,
        )
      }
      const subject = `Commit lane ${numberText(lane.number)} for review point 1`
      return { paths: [pathOf(lane)], subject, answer: opened }
    })
    // Another call can commit to the product repository once the lock is free, so the commit of the blocks comes from
    // inside the lock of the commit of the lane folder. The steps below run outside the put-back of commitIn, so a
    // refusal of one leaves the commit of the lane folder standing and puts no file back.
    const commit = await pointOneCommit(locked, project, state, folder)
    for (const name of DOCUMENTS) {
      const document = `${pathOf(lane)}/${name}`
      const held = await locked.host.run(['git', '-C', project.product, 'cat-file', '-e', `${commit}:${document}`])
      if (held.exitCode !== 0) {
        throw new Refusal(
          `The commit ${commit} of the product repository holds no ${document}, since an ignore rule or a hand edit ` +
            'kept it out of the commit of the lane folder.',
          `Lift what keeps ${name} out of the commit, as git check-ignore -v names an ignore rule, then call again.`,
        )
      }
      // plan_check follows a symbolic link to its target, while git show prints the text of the link alone, so the
      // seats would read a path in place of the document.
      const entry = await mustRun(
        locked,
        ['git', '-C', project.product, 'ls-tree', commit, '--', document],
        `git ls-tree in ${project.product}`,
      )
      if (!entry.stdout.startsWith('120000 ')) continue
      throw new Refusal(
        `The commit ${commit} of the product repository holds ${document} as a symbolic link, and a seat reads the ` +
          'text of the link alone.',
        `Put the text of ${name} in place of the link in the folder of the lane, then call again.`,
      )
    }
    const { worktree } = opened.file
    const lines = [
      `Repository: ${worktree}`,
      `Target: the spec and the plan of lane ${numberText(lane.number)} at a commit of the product repository`,
      `Product: ${product}`,
      `Commit: ${commit}`,
      `Documents: ${documents.join(' ')}`,
      `Head: ${await headOf(locked, worktree)}`,
    ]
    await writeBlocks(locked, folder, 'point1', lines, setup.focus)
    return answer(setup, runCommands(locked, setup, folder, 'point1'))
  })
}

/**
 * The product of the blocks of point 1: the worktree where it shares the git folder of the product repository, since it
 * then reads the commit with git show itself, and else the checkout of the records. The main checkout would go to the
 * seat as a second folder, and with it the uncommitted and ignored files of each worktree inside it.
 */
async function pointOneProduct(ports: Ports, project: Project, worktree: string): Promise<string> {
  return (await gitDirOf(ports, worktree)) === project.gitDir ? worktree : project.product
}

/**
 * The value of the line `key` of `block`, the regular block of an earlier run of a point, once a seat check of `stage`
 * is on record, and `fallback` before. Each call writes both blocks of its point again, and a new run of a failed seat
 * must review what the other seats of the point reviewed.
 */
async function earlierLine(
  ports: Ports,
  state: State,
  stage: string,
  block: string,
  key: string,
  fallback: () => Promise<string>,
): Promise<string> {
  const isRun = state.checks.some(check => check.kind === 'seat' && check.stage === stage)
  const text = isRun ? await readText(ports, block) : undefined
  return new RegExp(`^${key}: (\\S+)$`, 'm').exec(text ?? '')?.[1] ?? fallback()
}

/** The commit of the blocks of point 1, by `earlierLine`: HEAD of the product repository for its first run. */
async function pointOneCommit(locked: Locked, project: Project, state: State, folder: string): Promise<string> {
  const block = blockOf(folder, 'point1', 'regular')
  return earlierLine(locked, state, POINT_ONE, block, 'Commit', () => headOf(locked, project.product))
}

/** The head of the blocks of point 2, by `earlierLine`: HEAD for its first run. */
async function pointTwoHead(ports: Ports, state: State, folder: string): Promise<string> {
  const block = blockOf(folder, 'point2', 'regular')
  return earlierLine(ports, state, POINT_TWO, block, 'Head', async () => 'HEAD')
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
  return [pluginCommand(ports, 'seats/make-seat-blocks.sh', blocks), ...runCommands(ports, setup, folder, prefix)]
}

/**
 * One run per seat. The rows share the block of a template, under the name that make-seat-blocks.sh gives it, and each
 * seat writes a report of its own beside the blocks.
 */
function runCommands(ports: Ports, setup: Setup, folder: string, prefix: string): string[] {
  return setup.seats.map(seat =>
    pluginCommand(ports, 'seats/run-seat.sh', [
      seat.launcher,
      seat.template,
      seat.effort,
      blockOf(folder, prefix, seat.template),
      `${folder}/${nameOf(seat)}.md`,
      ...(seat.model === undefined ? [] : [seat.model]),
    ]),
  )
}

/** The regular block of `lines`, and the adversarial block, which adds the line of the focus. */
async function writeBlocks(
  ports: Ports,
  folder: string,
  prefix: string,
  lines: readonly string[],
  focus: string | undefined,
): Promise<void> {
  const block = [...lines, ''].join('\n')
  await writeText(ports, blockOf(folder, prefix, 'regular'), block)
  await writeText(ports, blockOf(folder, prefix, 'adversarial'), `${block}Focus: ${focus ?? 'none'}\n`)
}

function blockOf(folder: string, prefix: string, template: Template): string {
  return `${folder}/${prefix}-${template}-seat.md`
}

/** The commit at HEAD of the checkout `repo`. */
async function headOf(ports: Ports, repo: string): Promise<string> {
  const head = await ports.host.run(['git', '-C', repo, 'rev-parse', 'HEAD'])
  if (head.exitCode !== 0) {
    throw new Refusal(
      `The path ${repo} has no commit at HEAD (${head.stderr.trim()}).`,
      `Check that ${repo} is a git checkout with a commit, then call again.`,
    )
  }
  return head.stdout.trim()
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

/**
 * The command that runs `script`, a path under the plugin root, in the form that an allow rule of the form
 * `bash <script path> *` matches.
 */
export function pluginCommand(ports: Ports, script: string, args: readonly string[]): string {
  return ['bash', `${ports.pluginRoot}/${script}`, ...args].map(shellWord).join(' ')
}

// A word with a space or a quote would split or break the command, so it goes into single quotes.
function shellWord(word: string): string {
  return /^[\w%+,./:=@-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`
}
