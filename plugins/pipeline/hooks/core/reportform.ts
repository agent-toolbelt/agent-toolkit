import { type LaneRef, taskFolder } from './lanes'
import type { Ports } from './ports'
import { bullets, joinHead, readText, splitHead } from './records'
import type { Finding, ReportHead } from './types'

type Status = ReportHead['status']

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
/** The purposes of a run of a task, whose report lands in the folder of the task. */
export const TASK_PURPOSES: readonly string[] = Object.keys(TASK_REPORTS).sort()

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

/** The text of a report file: the head between two `---` lines, then the text and the questions. */
export function reportText(head: ReportHead, text: string, questions: readonly string[]): string {
  if (questions.length === 0) return joinHead(head, `\n${text.trim()}\n`)
  return joinHead(head, `\n${text.trim()}\n\n## Questions\n\n${bullets(questions)}\n`)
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
