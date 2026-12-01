import { type LaneRef, readLaneItems } from './lanes'
import type { Need } from './models'
import { type Plan, planOf } from './plan'
import type { Ports } from './ports'
import { loadPrep, prepFolder } from './preps'
import { CONSTRAINTS, type Project } from './project'
import { bullets, numberText } from './records'
import { Refusal } from './refusal'
import { isBlocking, newestReview, statusesOf } from './reportform'
import { loadRulings, type Ruling, rulingLine, rulingsFile } from './rulings'
import type { Dispatch } from './types'

/** The text of a slot that a run has no value for, so that one template serves each of its purposes. */
const NONE = 'none'
const RUBRICS: Readonly<Record<string, string>> = {
  'final-review': 'rubric-final-review.md',
  rereview: 'rubric-review.md',
  review: 'rubric-review.md',
  'test-gate-scan': 'rubric-test-gate.md',
}
// Any text between double braces is a slot, so a misspelt slot is refused and does not reach the agent as it stands.
const SLOT = /\{\{([^{}]*)\}\}/g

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

export function inForce(rulings: readonly Ruling[], task: number | undefined): Ruling[] {
  const revised = new Set(rulings.flatMap(ruling => (ruling.revises === undefined ? [] : [ruling.revises])))
  return rulings.filter(ruling => !revised.has(ruling.id) && (ruling.task === undefined || ruling.task === task))
}

/** Whether a ruling for `task` itself is in force, which lets a dropped dependency of the task count as complete. */
export function hasTaskRuling(rulings: readonly Ruling[], task: number): boolean {
  return inForce(rulings, task).some(ruling => ruling.task === task)
}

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
  need: BriefNeed & { ref: string; commits: readonly string[] },
): Promise<Record<string, string>> {
  const { purpose, task } = need
  const { base, worktree } = lane.file
  const log = await logOf(ports, lane)
  const rulings = inForce(need.rulings ?? (await loadRulings(ports, rulingsFile(lane))), task)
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
    rulings: listOf(rulings.map(rulingLine)),
    spec: `${lane.folder}/spec.md`,
    statuses: statusesOf(purpose).join(', '),
    task: NONE,
    title: NONE,
    worktree,
  }
  if (task === undefined) return { ...slots, items: await itemsOf(ports, lane) }

  const plan = need.plan ?? (await planOf(ports, lane))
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
    findings: await findingsOf(ports, lane, need.dispatches, task),
    range: rangeOf(log, need.commits) ?? range,
    task: String(task),
    title: plan.outline?.tasks.find(row => row.id === task)?.title ?? NONE,
  }
}

function listOf(lines: readonly string[]): string {
  return lines.length === 0 ? NONE : bullets(lines)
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

async function findingsOf(
  ports: Ports,
  lane: LaneRef,
  dispatches: Readonly<Record<string, Dispatch>>,
  task: number,
): Promise<string> {
  const findings = (await newestReview(ports, dispatches, task))?.findings ?? []
  if (!Array.isArray(findings)) {
    throw new Error(`The newest review of task ${task} of lane ${numberText(lane.number)} holds no list of findings.`)
  }
  const blocking = findings.filter(isBlocking)
  return listOf(blocking.map(finding => `${finding.severity}: ${finding.title} (${finding.site}). Fix: ${finding.fix}`))
}
