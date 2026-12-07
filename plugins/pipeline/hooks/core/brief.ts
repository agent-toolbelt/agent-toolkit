import { chunkFoldersOf, codeOf, type LaneRef, readLaneItems, SPEC } from './lanes'
import type { Locked } from './lock'
import type { Need } from './models'
import { type Plan, planOf } from './plan'
import type { Ports } from './ports'
import { loadPrep, prepPath } from './preps'
import { CONSTRAINTS, codePathOf, type Project } from './project'
import { bullets, hasDotSegment, kitOf, mustRun, NOTES, numberText, readText, revParse } from './records'
import { Refusal } from './refusal'
import { loadHeads } from './registry'
import { isBlocking, newestReview, statusesOf } from './reportform'
import { inForce, loadRulings, type Ruling, rulingLine, rulingLineWithTask, rulingsFile, unrevised } from './rulings'
import { NAME, trimSlashes } from './schema'
import type { Dispatch } from './types'

/** The text of a slot that a run has no value for, so that one template serves each of its purposes. */
const NONE = 'none'
/** The owner mark of a profile with no `owner_mark` of its own. */
const GENERAL_OWNER_MARK =
  'the owner keeps a question whose answer changes a core decision of the product, or a contract that an outside ' +
  'party acts on.'
const RUBRICS: Readonly<Record<string, string>> = {
  'final-review': 'rubric-final-review.md',
  rereview: 'rubric-review.md',
  review: 'rubric-review.md',
  'test-gate-scan': 'rubric-test-gate.md',
}
// Any text between double braces is a slot, so a misspelt slot is refused and does not reach the agent as it stands.
const SLOT = /\{\{([^{}]*)\}\}/g
/** The instruction files of a code repository at the top of its worktree, in the order that a brief names them. */
const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md']
// The name that the part brief gives the output file of a part. The index, a report and a copy such as
// requirements-a-backup.md share the folder, and the index agent would count each of them as a part.
const PART_FILE = /^requirements-[a-z]\.md$/

type Commit = { hash: string; subject: string }
/**
 * The run that a brief is cut for, with the dispatches of its lane. `plan` and `rulings` hold what the dispatch read
 * already, and the cut reads what they leave out.
 */
export type BriefNeed = Need & {
  dispatches: Readonly<Record<string, Dispatch>>
  plan?: Plan
  rulings?: readonly Ruling[]
}

export function fill(template: string, slots: Readonly<Record<string, string>>): string {
  const missing = [...template.matchAll(SLOT)].map(match => match[1] ?? '').find(name => !Object.hasOwn(slots, name))
  if (missing !== undefined) {
    throw new Refusal(
      `The brief template has the slot {{${missing}}}, which the cut leaves without a value.`,
      `Call dispatch again with ${missing} in slots, correct the template, or pass a filled brief file as brief.`,
    )
  }
  return template.replace(SLOT, (_, name: string) => slots[name] as string)
}

/**
 * The record slots with the slots of the call. A call slot holds a value that no record holds, so one that a record
 * slot names would replace a value of the records, such as the worktree that the agent works in.
 */
export function withCallSlots(
  records: Readonly<Record<string, string>>,
  given: Readonly<Record<string, string>>,
): Record<string, string> {
  const taken = Object.keys(given).find(name => Object.hasOwn(records, name))
  if (taken !== undefined) {
    throw new Refusal(
      `The call gives the slot ${taken}, which the module fills from the records.`,
      `Call again without ${taken} in slots, or give your value a slot name of its own in the template.`,
    )
  }
  return { ...records, ...given }
}

/**
 * The slots of a brief for a run of the lane. A list holds one `- ` line per entry, and `none` stands where the run
 * has no value.
 *
 * `branch` is the branch of `lane.yaml`, or else the branch that the worktree holds, and `head` is the head of the
 * worktree. `commits` holds the subjects of the worktree's log since the base, newest first. `findings` holds the
 * critical and important findings of the task's newest review. `instructions` holds the files that `instructionsOf`
 * names. `items` holds the open lane items for a run outside a task, which the minor pass applies. `range` is the git
 * range of the task's commits on record, and `<base>..HEAD` for a run outside a task or before the task has commits.
 * `round` is the round of a fix or a rereview, and `rubric` the rubric of a reviewer's purpose in the kit. `rulings`
 * holds the rulings in force for the task. A run outside a task, such as the minor pass or the final review, works over
 * each task, so its `rulings` holds each ruling that no later ruling revises and names the task of a ruling for one.
 * The paths are absolute. A simplify angle adds `angle_text` and `files` from the slots `chunk` and `angle` of the
 * call, which `given` holds.
 */
export async function slotsFor(
  locked: Locked,
  project: Project,
  lane: LaneRef,
  need: BriefNeed & { ref: string; n: number; commits: readonly string[]; given: Readonly<Record<string, string>> },
): Promise<Record<string, string>> {
  const { purpose, task } = need
  const { base, worktree } = lane.file
  const [log, recorded, { branch, head }, instructions] = await allInOrder([
    logOf(locked, lane),
    need.rulings ?? loadRulings(locked, rulingsFile(lane)),
    checkoutOf(locked, worktree, lane.file.branch),
    instructionsOf(locked, project, lane),
  ])
  const rulings =
    task === undefined ? unrevised(recorded).map(rulingLineWithTask) : inForce(recorded, task).map(rulingLine)
  const rubric = RUBRICS[purpose]
  const range = `${base}..HEAD`
  const code = bullets([`${lane.file.code}: the worktree ${worktree} on the branch ${branch} at ${head}`])
  const slots: Record<string, string> = {
    ...sharedSlots(locked, project, lane.folder, { purpose, ref: need.ref, n: need.n }, code),
    base,
    branch,
    checks: NONE,
    commits: listOf(log.map(commit => commit.subject)),
    constraints: `${project.product}/${CONSTRAINTS}`,
    entry: NONE,
    findings: NONE,
    handover: (await handoverOf(locked, project, lane)) ?? NONE,
    head,
    instructions,
    items: NONE,
    lane: numberText(lane.number),
    range,
    round: need.round === undefined ? NONE : String(need.round),
    rubric: rubric === undefined ? NONE : `${kitOf(locked)}/${rubric}`,
    rulings: listOf(rulings),
    spec: `${lane.folder}/${SPEC}`,
    task: NONE,
    title: NONE,
    worktree,
    ...(purpose === 'simplify-angle' ? await angleSlotsOf(locked, project, lane, head, need.given) : {}),
  }
  if (task === undefined) return { ...slots, items: await itemsOf(locked, lane) }

  const plan = need.plan ?? (await planOf(locked, lane))
  const entry = plan.entries.get(task)
  if (entry === undefined) {
    throw new Refusal(
      `The plan of lane ${numberText(lane.number)} has no entry for task ${task}.`,
      'Have the author write the entry, call plan_check, then call again.',
    )
  }
  return {
    ...slots,
    checks: listOf(plan.blocks.get(task)?.checks ?? []),
    entry,
    findings: await findingsOf(locked, project, lane, need.dispatches, task),
    range: rangeOf(log, need.commits) ?? range,
    task: String(task),
    title: plan.outline?.tasks.find(row => row.id === task)?.title ?? NONE,
  }
}

/**
 * The instruction files of the code repository of the lane, one `- ` line each, or `none`: AGENTS.md and CLAUDE.md of
 * the worktree where they exist, then the constraints file that the code row of the profile names in the product
 * repository. A constraints file that the product repository lacks refuses the cut, since the agent would fail to read
 * it in the middle of its run. So does one that a symbolic link leads out of the product repository, since the
 * profile check stops an absolute path and a `..` segment alone, and each brief of the lane would hand a file from
 * elsewhere to its agent as the rules of the code repository.
 */
export async function instructionsOf(ports: Ports, project: Project, lane: LaneRef): Promise<string> {
  const { code, worktree } = lane.file
  const paths: string[] = []
  for (const name of INSTRUCTION_FILES) {
    const path = `${worktree}/${name}`
    if (await ports.files.exists(path)) paths.push(path)
  }
  const constraints = codeOf(project, lane)?.constraints
  if (constraints === undefined) return listOf(paths)
  const path = `${project.product}/${constraints}`
  // A read, since exists answers true for a folder.
  await ports.files.read(path).catch(() => {
    throw new Refusal(
      `The profile names the constraints file ${constraints} of the code repository ${code}, which the product ` +
        'repository lacks as a file.',
      'Add the file, or clear constraints of the row with profile_set, then call again.',
    )
  })
  const [real, product] = await Promise.all([realPathOf(ports, path), realPathOf(ports, project.product)])
  if (!real.startsWith(`${product}/`)) {
    throw new Refusal(
      `The constraints file ${constraints} of the code repository ${code} leads to ${real}, outside the product ` +
        `repository ${project.product}.`,
      'Put the file itself in the product repository, or clear constraints of the row with profile_set, then call ' +
        'again.',
    )
  }
  return listOf([...paths, path])
}

/** The absolute path that `path` leads to with each symbolic link followed. */
async function realPathOf(ports: Ports, path: string): Promise<string> {
  return (await mustRun(ports, ['realpath', path], `realpath ${path}`)).stdout.trim()
}

/**
 * The slots of a brief for a run of the prep. `code` holds one line per code repository of the profile with the branch
 * and the head that its checkout holds, since a reader of the prep reads the files of the checkout, whatever branch the
 * profile names as its default. `common` is the path of the common brief of the collectors, `part_files` holds the
 * output files of the collector parts with their line counts, and `requests` holds the owner's words of the prep's
 * scope.
 */
export async function prepSlotsFor(
  ports: Ports,
  project: Project,
  prep: string,
  scope: readonly string[],
  need: { purpose: string; ref: string; n: number },
): Promise<Record<string, string>> {
  const lines = await allInOrder(
    project.profile.code.map(async code => {
      const path = codePathOf(project, code)
      const { branch, head } = await checkoutOf(ports, path)
      return `${code.name}: the checkout ${path} on the branch ${branch} at ${head}`
    }),
  )
  const folder = prepPath(project, prep)
  const [partFiles, requests] = await allInOrder([
    partFilesOf(ports, `${folder}/${NOTES}`),
    requestsOf(ports, project, scope),
  ])
  return {
    ...sharedSlots(ports, project, folder, need, listOf(lines)),
    common: commonBriefOf(project, prep),
    part_files: partFiles,
    prep,
    requests,
  }
}

/** One line per output file of a collector part in `notes`, in the order of the names, with its count of line breaks. */
async function partFilesOf(ports: Ports, notes: string): Promise<string> {
  const names = (await ports.files.list(notes)).filter(entry => PART_FILE.test(entry))
  const lines = await allInOrder(
    names.map(async name => {
      const path = `${notes}/${name}`
      return `${path}: ${(await ports.files.read(path)).split('\n').length - 1} lines`
    }),
  )
  return listOf(lines)
}

/**
 * Refuses the letter of a collect cut from the kit whose output file the part_files slot of the index would leave out.
 * A missing letter passes, since the fill refuses it by the name of its slot.
 */
export function checkPartLetter(letter: string | undefined): void {
  if (letter === undefined || PART_FILE.test(`requirements-${letter}.md`)) return
  throw new Refusal(
    `The letter ${letter} names the output file requirements-${letter}.md, and the part_files slot of the index lists ` +
      'the output file of a part by one lowercase letter.',
    'Call again with one lowercase letter as letter.',
  )
}

/** The common brief of a prep's collectors, which the first collect cuts from the kit and each part brief names. */
export function commonBriefOf(project: Project, prep: string): string {
  return `${prepPath(project, prep)}/collector-common.md`
}

/**
 * One line per register item of the prep's scope that the owner raised, in the order of the scope. An item of another
 * origin holds no words of the owner, and a brief quotes these lines as the owner's.
 */
async function requestsOf(ports: Ports, project: Project, scope: readonly string[]): Promise<string> {
  const heads = new Map((await loadHeads(ports, project)).map(head => [head.id, head]))
  const lines = scope.flatMap(id => {
    const origin = heads.get(id)?.origin
    return origin?.by === 'owner' ? [`${id} (${origin.at.slice(0, 10)}): "${origin.words}"`] : []
  })
  return listOf(lines)
}

/** The slots that a run of a lane and a run of a prep share. `folder` is the folder of the lane or the prep. */
function sharedSlots(
  ports: Ports,
  project: Project,
  folder: string,
  need: { purpose: string; ref: string; n: number },
  code: string,
): Record<string, string> {
  return {
    code,
    folder,
    kit: kitOf(ports),
    n: String(need.n),
    notes: `${folder}/${NOTES}`,
    owner_mark: project.profile.owner_mark ?? GENERAL_OWNER_MARK,
    product: project.product,
    purpose: need.purpose,
    ref: need.ref,
    skills: `${ports.pluginRoot}/skills`,
    statuses: statusesOf(need.purpose).join(', '),
  }
}

/**
 * The branch and the head of the checkout at `path`, each `none` where git fails or prints nothing. A branch on record
 * wins over the branch that git reads.
 */
async function checkoutOf(
  ports: Ports,
  path: string,
  branch?: string | null,
): Promise<{ branch: string; head: string }> {
  const [read, head] = await allInOrder([
    branch ?? revParse(ports, path, ['--abbrev-ref', 'HEAD']),
    revParse(ports, path, ['HEAD']),
  ])
  return { branch: read ?? NONE, head: head ?? NONE }
}

/**
 * Awaits reads that the caller started at once, since none depends on another, and answers their values in order. The
 * fault that surfaces is the one of the first read in that order that faults, whichever fails first in time, as with
 * the reads in turn.
 */
async function allInOrder<T extends readonly unknown[] | []>(
  reads: T,
): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  for (const read of await Promise.allSettled(reads)) {
    if (read.status === 'rejected') throw read.reason
  }
  return Promise.all(reads)
}

function listOf(lines: readonly string[]): string {
  return lines.length === 0 ? NONE : bullets(lines)
}

async function logOf(ports: Ports, lane: LaneRef): Promise<Commit[]> {
  const { base } = lane.file
  const log = await laneGit(ports, lane, ['log', '--format=%H %s', `${base}..HEAD`], `log from the base ${base}`)
  return log
    .split('\n')
    .filter(line => line !== '')
    .map(line => ({ hash: line.slice(0, line.indexOf(' ')), subject: line.slice(line.indexOf(' ') + 1) }))
}

async function laneGit(ports: Ports, lane: LaneRef, args: readonly string[], what: string): Promise<string> {
  const { worktree } = lane.file
  const ran = await ports.host.run(['git', '-C', worktree, ...args])
  if (ran.exitCode !== 0) {
    throw new Refusal(
      `The worktree ${worktree} gives no ${what} (${ran.stderr.trim()}).`,
      'Check the worktree and the base in lane.yaml of the lane, then call again.',
    )
  }
  return ran.stdout
}

// The order comes from the log, since a report can list the commits of its task in any order.
function rangeOf(log: readonly Commit[], commits: readonly string[]): string | undefined {
  const ours = log.filter(({ hash }) => commits.some(commit => commit !== '' && hash.startsWith(commit)))
  const newest = ours[0]
  const oldest = ours[ours.length - 1]
  return newest === undefined || oldest === undefined ? undefined : `${oldest.hash}^..${newest.hash}`
}

async function handoverOf(ports: Ports, project: Project, lane: LaneRef): Promise<string | undefined> {
  const name = lane.file.prep
  const prep = name ? await loadPrep(ports, project, name) : undefined
  const row = prep?.lanes.find(entry => entry.lane === lane.number)
  return name && row !== undefined ? `${prepPath(project, name)}/${row.handover}` : undefined
}

async function itemsOf(locked: Locked, lane: LaneRef): Promise<string> {
  const open = (await readLaneItems(locked, lane)).filter(item => item.state === 'open')
  return listOf(open.map(item => `${item.id}: ${item.title} (${item.site})`))
}

async function findingsOf(
  ports: Ports,
  project: Project,
  lane: LaneRef,
  dispatches: Readonly<Record<string, Dispatch>>,
  task: number,
): Promise<string> {
  const findings = (await newestReview(ports, project.product, dispatches, task))?.findings ?? []
  if (!Array.isArray(findings)) {
    throw new Error(`The newest review of task ${task} of lane ${numberText(lane.number)} holds no list of findings.`)
  }
  const blocking = findings.filter(isBlocking)
  return listOf(blocking.map(finding => `${finding.severity}: ${finding.title} (${finding.site}). Fix: ${finding.fix}`))
}

/**
 * The slots of a simplify angle: `angle_text`, the text of the angle's file in the kit, and `files`, the files of the
 * chunk that the range from the base to `head` added, changed or renamed and that the head holds. The list ends at the
 * head of the brief's range, so the list and the range of the brief name one commit.
 */
async function angleSlotsOf(
  ports: Ports,
  project: Project,
  lane: LaneRef,
  head: string,
  given: Readonly<Record<string, string>>,
): Promise<Record<string, string>> {
  const { angle, chunk } = given
  if (angle === undefined || chunk === undefined) {
    throw new Refusal('A simplify-angle needs the slots chunk and angle.', 'Call again with chunk and angle in slots.')
  }
  checkChunk(project, lane, chunk)
  const angles = `${kitOf(ports)}/angles`
  // The name check keeps the path of the angle inside the folder of the angles.
  const text = NAME.test(angle) ? await readText(ports, `${angles}/${angle}.md`) : undefined
  if (text === undefined) {
    throw new Refusal(`The kit has no angle ${angle}.`, `Call again with the name of a file of ${angles}, without .md.`)
  }

  const range = `${lane.file.base}..${head}`
  // A literal pathspec keeps a folder such as src/[id] from matching as a glob, and -z keeps the bytes of a path that
  // git would quote.
  const diff = ['--literal-pathspecs', 'diff', '--name-only', '-z', '--diff-filter=d', range, '--', chunk]
  const changed = await laneGit(ports, lane, diff, `diff of the range ${range}`)
  const files = changed.split('\0').filter(path => path !== '')
  if (files.length === 0) {
    throw new Refusal(
      `The range ${range} changed no file of the chunk ${chunk} that the head holds.`,
      'Call again with a chunk in which the range changed a file.',
    )
  }
  return { angle_text: text, files: bullets(files) }
}

/**
 * Refuses a chunk outside the folders that a simplify round reviews: the chunks of the lane's code repository, or its
 * sources where the profile names no chunks. The check reads the text of the path, so a `.` or `..` segment could reach
 * a folder that the text does not name. A folder of the profile may name the top of the repository as `.`, or a folder
 * with a leading `./`, since nothing in the profile refuses those forms.
 */
function checkChunk(project: Project, lane: LaneRef, chunk: string): void {
  const path = trimSlashes(chunk)
  if (hasDotSegment(path)) {
    throw new Refusal(
      `The chunk ${chunk} holds a . or .. segment.`,
      'Call again with the path of the chunk from the top of the worktree.',
    )
  }
  const folders = chunkFoldersOf(project, lane)
  const isInside = folders.some(folder => {
    const top = trimSlashes(folder.replace(/^(\.\/+)+/, ''))
    return top === '' || top === '.' || path === top || path.startsWith(`${top}/`)
  })
  if (!isInside) {
    throw new Refusal(
      `The chunk ${chunk} lies at or below no chunk of the code repository ${lane.file.code}: ` +
        `${folders.length === 0 ? NONE : folders.join(', ')}.`,
      'Call again with one of these folders or a path below one.',
    )
  }
}
