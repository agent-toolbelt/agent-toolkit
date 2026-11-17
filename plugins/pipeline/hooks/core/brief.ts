import { type LaneRef, numberText, readState, taskFolder } from './lanes'
import type { Need } from './models'
import { planOf } from './plan'
import type { Ports } from './ports'
import { loadPrep, prepFolder } from './preps'
import { CONSTRAINTS, type Project } from './project'
import { readYaml, splitHead } from './records'
import { Refusal } from './refusal'
import { loadRulings, type Ruling, rulingsFile } from './rulings'

/** The text of a slot that a run has no value for, so that one template serves each of its purposes. */
const NONE = 'none'
const LANE_ITEMS = 'ledger/open-items.yaml'
const VERDICT_PURPOSES = ['rereview', 'review']
const VERDICTS = ['approved', 'needs-fixes']
const STATUSES = ['blocked', 'done', 'done-with-concerns', 'needs-ruling']
const RUBRICS: Readonly<Record<string, string>> = {
  'final-review': 'rubric-final-review.md',
  rereview: 'rubric-review.md',
  review: 'rubric-review.md',
  'test-gate-scan': 'rubric-test-gate.md',
}
// Any text between double braces is a slot, so a misspelt slot is refused and does not reach the agent as it stands.
const SLOT = /\{\{([^{}]*)\}\}/g

type Commit = { hash: string; subject: string }
type Finding = { severity: string; title: string; site: string; fix: string }
type LaneItem = { id: string; title: string; site: string; state: string }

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
    statuses: (VERDICT_PURPOSES.includes(purpose) ? VERDICTS : STATUSES).join(', '),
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
  const items = await readYaml(ports, `${lane.folder}/${LANE_ITEMS}`)
  const open = Array.isArray(items) ? (items as LaneItem[]).filter(item => item.state === 'open') : []
  return listOf(open.map(item => `${item.id}: ${item.title} (${item.site})`))
}

// A rereview follows the review and each fix round, so the rereview of the highest round is the newest verdict.
async function findingsOf(ports: Ports, lane: LaneRef, task: number): Promise<string> {
  const folder = taskFolder(lane, task)
  const names = await ports.files.list(folder)
  const rounds = names.flatMap(name => /^rereview-(\d+)\.md$/.exec(name)?.[1] ?? []).map(Number)
  const newest =
    rounds.length > 0 ? `rereview-${Math.max(...rounds)}.md` : names.includes('review.md') ? 'review.md' : undefined
  if (newest === undefined) return NONE

  const { head } = splitHead(await ports.files.read(`${folder}/${newest}`))
  const findings = (head as { findings?: unknown } | null)?.findings
  const blocking = (Array.isArray(findings) ? (findings as Finding[]) : []).filter(
    finding => finding.severity === 'critical' || finding.severity === 'important',
  )
  return listOf(blocking.map(finding => `${finding.severity}: ${finding.title} (${finding.site}). Fix: ${finding.fix}`))
}
