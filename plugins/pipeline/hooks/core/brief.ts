import { type LaneRef, numberText, readLaneItems, readState, taskFolder } from './lanes'
import type { Need } from './models'
import { planOf } from './plan'
import type { Ports } from './ports'
import { loadPrep, prepFolder } from './preps'
import { CONSTRAINTS, type Project } from './project'
import { readText, splitHead } from './records'
import { Refusal } from './refusal'
import { loadRulings, type Ruling, rulingsFile } from './rulings'
import type { Finding, ReportHead } from './types'

type Status = ReportHead['status']

/** The text of a slot that a run has no value for, so that one template serves each of its purposes. */
const NONE = 'none'
const VERDICT_PURPOSES = ['rereview', 'review']
const VERDICTS: readonly Status[] = ['approved', 'needs-fixes']
const STATUSES: readonly Status[] = ['blocked', 'done', 'done-with-concerns', 'needs-ruling']
const DONE: readonly Status[] = ['done', 'done-with-concerns']
/** Each status that a report can hand in. */
export const REPORT_STATUSES: readonly Status[] = [...VERDICTS, ...STATUSES].sort()
// A fix and a rereview take the round as the number of their reference.
const TASK_REPORTS: Readonly<Record<string, (n: number) => string>> = {
  fix: n => `fix-${n}.md`,
  implement: () => 'report.md',
  rereview: n => `rereview-${n}.md`,
  review: () => 'review.md',
}
const RUBRICS: Readonly<Record<string, string>> = {
  'final-review': 'rubric-final-review.md',
  rereview: 'rubric-review.md',
  review: 'rubric-review.md',
  'test-gate-scan': 'rubric-test-gate.md',
}
// Any text between double braces is a slot, so a misspelt slot is refused and does not reach the agent as it stands.
const SLOT = /\{\{([^{}]*)\}\}/g

type Commit = { hash: string; subject: string }

/** The statuses that a report of the purpose takes: a verdict for a review and a rereview, and a status otherwise. */
export function statusesOf(purpose: string): readonly Status[] {
  return VERDICT_PURPOSES.includes(purpose) ? VERDICTS : STATUSES
}

export function isDone(status: string | undefined): boolean {
  return DONE.some(done => done === status)
}

/** A finding that starts a fix round, where a minor one goes to the lane items. */
export function isBlocking(finding: Finding): boolean {
  return finding.severity === 'critical' || finding.severity === 'important'
}

/** The file name of the report of a run, by the purpose and the number of its reference. */
export function reportName(purpose: string, n: number): string {
  return TASK_REPORTS[purpose]?.(n) ?? `${purpose}-${n}.md`
}

export async function reportHeadOf(ports: Ports, path: string): Promise<ReportHead | undefined> {
  const text = await readText(ports, path)
  return text === undefined ? undefined : (splitHead(text).head as ReportHead)
}

// A rereview follows the review and each fix round, so the rereview of the highest round is the newest verdict.
export async function newestReview(ports: Ports, lane: LaneRef, task: number): Promise<ReportHead | undefined> {
  const folder = taskFolder(lane, task)
  const names = await ports.files.list(folder)
  const rounds = names.flatMap(name => /^rereview-(\d+)\.md$/.exec(name)?.[1] ?? []).map(Number)
  const review = reportName('review', 1)
  const newest =
    rounds.length > 0 ? reportName('rereview', Math.max(...rounds)) : names.includes(review) ? review : undefined
  return newest === undefined ? undefined : reportHeadOf(ports, `${folder}/${newest}`)
}

/** The rulings that bind a run: each one that no ruling revises, of the whole lane or of the given task. */
export function inForce(rulings: readonly Ruling[], task: number | undefined): Ruling[] {
  const revised = new Set(rulings.flatMap(ruling => (ruling.revises === undefined ? [] : [ruling.revises])))
  return rulings.filter(ruling => !revised.has(ruling.id) && (ruling.task === undefined || ruling.task === task))
}

/** The template with each `{{name}}` replaced, or a refusal that names the first slot with no value. */
export function fill(template: string, slots: Readonly<Record<string, string>>): string {
  const missing = [...template.matchAll(SLOT)].map(match => match[1] ?? '').find(name => !Object.hasOwn(slots, name))
  if (missing !== undefined) {
    throw new Refusal(
      `The brief template has the slot {{${missing}}}, which the cut leaves without a value.`,
      'Correct the template in the kit, or call dispatch again with a filled brief file as brief.',
    )
  }
  return template.replace(SLOT, (_, name: string) => slots[name] as string)
}

/**
 * The slots of a brief for a run of the lane. A list holds one `- ` line per entry, and `none` stands where the run
 * has no value.
 *
 * `commits` holds the subjects of the worktree's log since the base, newest first. `findings` holds the critical and
 * important findings of the task's newest review. `items` holds the open lane items for a run outside a task, which the
 * minor pass applies. `range` is the git range of the task's commits on record, and `<base>..HEAD` for a run outside a
 * task or before the task has commits. `round` is the round of a fix or a rereview, and `rubric` the rubric of a
 * reviewer's purpose in the kit. The paths are absolute.
 */
export async function slotsFor(
  ports: Ports,
  project: Project,
  lane: LaneRef,
  need: Need & { ref: string },
): Promise<Record<string, string>> {
  const { purpose, task } = need
  const { base, worktree } = lane.file
  const log = await logOf(ports, lane)
  const rulings = inForce(await loadRulings(ports, rulingsFile(lane)), task)
  const rubric = RUBRICS[purpose]
  const range = `${base}..HEAD`
  const slots: Record<string, string> = {
    base,
    checks: NONE,
    commits: listOf(log.map(commit => commit.subject)),
    constraints: `${project.product}/${CONSTRAINTS}`,
    entry: NONE,
    findings: NONE,
    folder: lane.folder,
    handover: (await handoverOf(ports, project, lane)) ?? NONE,
    items: NONE,
    kit: `${ports.pluginRoot}/kit`,
    lane: numberText(lane.number),
    purpose,
    range,
    ref: need.ref,
    round: need.round === undefined ? NONE : String(need.round),
    rubric: rubric === undefined ? NONE : `${ports.pluginRoot}/kit/${rubric}`,
    rulings: listOf(rulings.map(ruling => `${ruling.id}: ${ruling.text}`)),
    spec: `${lane.folder}/spec.md`,
    statuses: statusesOf(purpose).join(', '),
    task: NONE,
    title: NONE,
    worktree,
  }
  if (task === undefined) return { ...slots, items: await itemsOf(ports, lane) }

  const plan = await planOf(ports, lane)
  const entry = plan.entries.get(task)
  if (entry === undefined) {
    throw new Refusal(
      `The plan of lane ${numberText(lane.number)} has no entry for task ${task}.`,
      'Have the author write the entry, call plan_check, then call again.',
    )
  }
  const state = await readState(ports, lane)
  return {
    ...slots,
    checks: listOf(plan.blocks.get(task)?.checks ?? []),
    entry,
    findings: await findingsOf(ports, lane, task),
    range: rangeOf(log, state.tasks[task]?.commits ?? []) ?? range,
    task: String(task),
    title: plan.outline?.tasks.find(row => row.id === task)?.title ?? NONE,
  }
}

function listOf(lines: readonly string[]): string {
  return lines.length === 0 ? NONE : lines.map(line => `- ${line}`).join('\n')
}

async function logOf(ports: Ports, lane: LaneRef): Promise<Commit[]> {
  const { base, worktree } = lane.file
  const ran = await ports.host.run(['git', '-C', worktree, 'log', '--format=%H %s', `${base}..HEAD`])
  if (ran.exitCode !== 0) {
    throw new Refusal(
      `The worktree ${worktree} gives no log from the base ${base} (${ran.stderr.trim()}).`,
      'Check the worktree and the base in lane.yaml of the lane, then call again.',
    )
  }
  return ran.stdout
    .split('\n')
    .filter(line => line !== '')
    .map(line => ({ hash: line.slice(0, line.indexOf(' ')), subject: line.slice(line.indexOf(' ') + 1) }))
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
  return name && row !== undefined ? `${project.product}/${prepFolder(name)}/${row.handover}` : undefined
}

async function itemsOf(ports: Ports, lane: LaneRef): Promise<string> {
  const open = (await readLaneItems(ports, lane)).filter(item => item.state === 'open')
  return listOf(open.map(item => `${item.id}: ${item.title} (${item.site})`))
}

async function findingsOf(ports: Ports, lane: LaneRef, task: number): Promise<string> {
  const findings = (await newestReview(ports, lane, task))?.findings
  const blocking = (Array.isArray(findings) ? findings : []).filter(isBlocking)
  return listOf(blocking.map(finding => `${finding.severity}: ${finding.title} (${finding.site}). Fix: ${finding.fix}`))
}
