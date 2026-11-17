import { stepAfterCheck } from './closes'
import { type LaneRef, laneOf, lanesOf, readLaneItems, readState, takeNew, unseenNotes } from './lanes'
import type { Call, Input, Ports } from './ports'
import { prepOf, prepsOf } from './preps'
import { bind, boundOf, type Project, projectIn } from './project'
import { numberText } from './records'
import { Refusal } from './refusal'
import { KINDS, loadHeads } from './registry'
import { loadRulings, rulingsFile } from './rulings'
import { textOf } from './schema'
import { loadStages, type Stage, stageList, stagesOf } from './stages'
import type { Check, Profile, State } from './types'
import { print } from './yaml'

type Tasks = State['tasks']

/**
 * Answers where a lane or a prep stands, or the project when the input names neither. A call of the main loop that
 * names a lane or a prep binds the session to it, and for a lane takes up the inbox notes that the lane had not seen.
 */
export async function statusText(ports: Ports, project: Project, call: Call, input: Input): Promise<string> {
  const number = input['lane'] as number | undefined
  const prep = textOf(input, 'prep')
  if (number !== undefined && prep !== undefined) {
    throw new Refusal(
      'A status is of one lane or one prep, and the call names both.',
      'Call again with lane or prep, or with neither for the project.',
    )
  }
  if (number !== undefined) return laneStatus(ports, project, call, await laneOf(ports, project, number))
  if (prep !== undefined) return prepStatus(ports, project, call, prep)
  return projectStatus(ports, project)
}

/** The one line of the lane that the session is bound to, or undefined for a session bound to no lane. */
export async function statusLine(ports: Ports, call: Call): Promise<string | undefined> {
  const project = await projectIn(ports, call.cwd)
  const number = project === undefined ? undefined : (await boundOf(ports, call, project)).lane
  if (project === undefined || number === undefined) return undefined
  const lane = await laneOf(ports, project, number)
  const state = await readState(ports, lane)
  const ids = taskIds(state.tasks)
  const closed = ids.filter(id => isClosed(state.tasks[id]?.state)).length
  // Counted without taking the notes up, so that the next status or stage move of the main loop still answers them.
  const notes = (await unseenNotes(ports, lane, state.inbox_seen ?? [])).length
  return [
    `lane ${numberText(lane.number)}`,
    `stage ${state.stage}`,
    `tasks ${closed} closed, ${ids.length - closed} open`,
    `Fable ${state.fable_use ?? 0} of ${project.profile.staffing.fable_limit}`,
    `inbox ${notes} new`,
  ].join(' · ')
}

async function laneStatus(ports: Ports, project: Project, call: Call, lane: LaneRef): Promise<string> {
  const state = await readState(ports, lane)
  const isMainLoop = call.agentId === undefined
  if (isMainLoop) await bind(ports, call, { lane: lane.number })
  // A note that a role agent took up would never reach the controller, and a closed lane gets no further commit to
  // take the journal line of a note along.
  const inbox = isMainLoop && state.closed === undefined ? await takeNew(ports, lane) : undefined
  const stages = stagesOf(await loadStages(ports), lane.file.kind)
  const items = (await readLaneItems(ports, lane)).filter(item => item.state === 'open')
  const eye = (await loadRulings(ports, rulingsFile(lane))).filter(ruling => ruling.eye === true)
  return print({
    lane: lane.number,
    name: lane.file.name,
    stage: state.stage,
    head: await headOf(ports, lane.file.worktree),
    closed: state.closed,
    tasks: tasksByState(state.tasks),
    fix_rounds: fixRounds(state.tasks),
    waiting: waitingOf(state, project.profile),
    inbox,
    items,
    use: useOf(state, project.profile),
    eye: eye.map(ruling => `${ruling.id}: ${ruling.text}`),
    next: await nextStep(ports, lane, state, stages.find(stage => stage.id === state.stage)),
    stages: stageList(stages),
  })
}

async function prepStatus(ports: Ports, project: Project, call: Call, name: string): Promise<string> {
  const file = await prepOf(ports, project, name)
  if (call.agentId === undefined) await bind(ports, call, { prep: name })
  const runs = Object.entries(file.dispatches ?? {}).filter(([, run]) => run.state !== 'ended')
  return print({
    prep: name,
    state: file.state,
    scope: file.scope,
    runs: Object.fromEntries(runs),
    next: file.next ?? 'No next step is on record. Set one with prep_set.',
  })
}

async function projectStatus(ports: Ports, project: Project): Promise<string> {
  const lanes: Array<{ lane: number; name: string; stage: string }> = []
  for (const lane of await lanesOf(ports, project)) {
    const state = await readState(ports, lane)
    if (state.closed === undefined) lanes.push({ lane: lane.number, name: lane.file.name, stage: state.stage })
  }
  // A parked prep keeps its scope assigned in the register, so it stays in the list with its state.
  const preps = (await prepsOf(ports, project))
    .filter(prep => prep.state !== 'handed-over')
    .map(prep => ({ prep: prep.prep, state: prep.state, next: prep.next }))
  const open = (await loadHeads(ports, project)).filter(head => head.state !== 'closed' && head.state !== 'dropped')
  const register: Record<string, string[]> = {}
  for (const kind of KINDS) {
    const items = open.filter(head => head.kind === kind)
    if (items.length > 0) register[kind] = items.map(head => `${head.id} ${head.state}: ${head.title}`)
  }
  return print({ lanes, preps, register })
}

async function headOf(ports: Ports, worktree: string): Promise<string | null> {
  const ran = await ports.host.run(['git', '-C', worktree, 'rev-parse', '--short', 'HEAD'])
  const head = ran.stdout.trim()
  return ran.exitCode === 0 && head !== '' ? head : null
}

function taskIds(tasks: Tasks | undefined): number[] {
  return Object.keys(tasks ?? {})
    .map(Number)
    .sort((a, b) => a - b)
}

function isClosed(state: string | undefined): boolean {
  return state === 'complete' || state === 'dropped'
}

function tasksByState(tasks: Tasks): Record<string, number[]> {
  const byState: Record<string, number[]> = {}
  for (const id of taskIds(tasks)) {
    const state = tasks[id]?.state
    if (state !== undefined) (byState[state] ??= []).push(id)
  }
  return byState
}

function fixRounds(tasks: Tasks): Array<{ task: number; round: number }> {
  return taskIds(tasks).flatMap(task => {
    const row = tasks[task]
    return row !== undefined && row.round > 0 && !isClosed(row.state) ? [{ task, round: row.round }] : []
  })
}

function waitingOf(state: State, profile: Profile): string[] {
  const waiting: string[] = []
  const { staffing } = state
  if (staffing?.state === 'waiting') {
    waiting.push(
      `The staffing option ${staffing.option} waits for the owner's words, at an estimate of ${staffing.estimate} ` +
        `tokens on Fable-type models above the limit ${profile.staffing.fable_limit}.`,
    )
  }
  for (const id of taskIds(state.tasks)) {
    if (state.tasks[id]?.state === 'waiting') {
      waiting.push(`Task ${id} waits for a ruling after a report of blocked or needs-ruling.`)
    }
  }
  return waiting
}

/** The use of the runs of the lane as `cache_write` plus `in` plus `out`, as `fable_use` of the state counts it. */
function useOf(state: State, profile: Profile): Record<string, number> {
  let all = 0
  let controller = 0
  for (const [counter, totals] of Object.entries(state.usage ?? {})) {
    const use = totals === undefined ? 0 : totals.cache_write + totals.in + totals.out
    if (counter === 'controller') controller += use
    else all += use
  }
  return { fable: state.fable_use ?? 0, limit: profile.staffing.fable_limit, all, controller }
}

async function nextStep(ports: Ports, lane: LaneRef, state: State, stage: Stage | undefined): Promise<string> {
  const label = `lane ${numberText(lane.number)}`
  if (state.closed !== undefined) return `None, since ${label} closed at ${state.closed.at}.`
  if (state.staffing?.state === 'waiting') {
    return "Show the owner the proposal of staffing_propose, then call staffing_apply with the owner's words."
  }
  const waiting = taskIds(state.tasks).find(id => state.tasks[id]?.state === 'waiting')
  if (waiting !== undefined) {
    return (
      `Rule on task ${waiting} with ruling_add, or take its question to the owner and record the owner's ruling, ` +
      'then dispatch its next run.'
    )
  }
  const checks = state.checks ?? []
  const failed = failedCheck(checks)
  // A session that takes the lane up again never saw the answer of check_record, so the status gives the same step.
  if (failed !== undefined) {
    return stepAfterCheck(ports, lane, state.stage, checks.slice(0, checks.indexOf(failed)), failed)
  }
  if (stage === undefined) return `Move ${label} to a stage of its kind with lane_stage.`
  return `Follow the skill ${stage.skill} at the stage ${stage.id}.`
}

// A later run of the same gate, scan or seat stands in for an earlier one, so a fail that a pass followed is done with.
function failedCheck(checks: readonly Check[]): Check | undefined {
  const newest = new Map<string, Check>()
  for (const check of checks) newest.set(`${check.kind}/${check.name}`, check)
  return [...newest.values()].find(check => check.result !== 'pass')
}
