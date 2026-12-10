import type { Ports } from './ports'
import { bullets, fromRecord, joinHead, readText, splitHead } from './records'
import type { Dispatch, Finding, ReportHead } from './types'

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
  implement: n => numberedName('report', n),
  rereview: n => `rereview-${n}.md`,
  review: n => numberedName('review', n),
}
/** The purposes of a run of a task, whose report lands in the folder of the task. */
export const TASK_PURPOSES: readonly string[] = Object.keys(TASK_REPORTS).sort()

// The first run keeps the name with no number, which the lanes on record use.
export function numberedName(stem: string, n: number): string {
  return n === 1 ? `${stem}.md` : `${stem}-${n}.md`
}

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

async function reportHeadOf(ports: Ports, path: string): Promise<ReportHead | undefined> {
  const text = await readText(ports, path)
  return text === undefined ? undefined : (splitHead(text).head as ReportHead)
}

// Each dispatch goes to the end of the map, so the last match is the newest.
export function newestDispatch(
  dispatches: Readonly<Record<string, Dispatch>>,
  isMatch: (ref: string, dispatch: Dispatch) => boolean,
): Dispatch | undefined {
  return Object.entries(dispatches).reverse().find(([ref, dispatch]) => isMatch(ref, dispatch))?.[1]
}

/** The head of the report of the review or rereview of `task` that was dispatched last and has a report. */
export async function newestReview(
  ports: Ports,
  product: string,
  dispatches: Readonly<Record<string, Dispatch>>,
  task: number,
): Promise<ReportHead | undefined> {
  // The reference is split here, since `parseRef` lives in lanes.ts, which imports this module for `TASK_PURPOSES`.
  const isVerdict = (ref: string): boolean => {
    const [, of, purpose] = ref.split('/')
    return Number(of) === task && VERDICT_PURPOSES.includes(purpose ?? '')
  }
  return newestReportHead(ports, product, dispatches, isVerdict)
}

export async function newestReportHead(
  ports: Ports,
  product: string,
  dispatches: Readonly<Record<string, Dispatch>>,
  isMatch: (ref: string) => boolean,
): Promise<ReportHead | undefined> {
  const report = newestDispatch(dispatches, (ref, dispatch) => isMatch(ref) && dispatch.report !== undefined)?.report
  return report === undefined ? undefined : reportHeadOf(ports, fromRecord(product, report))
}
