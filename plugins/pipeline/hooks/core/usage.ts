import { laneOfScope, parseRef } from './dispatch'
import { journal, laneOf, readState, writeState } from './lanes'
import { isFable } from './models'
import type { Call, Ports } from './ports'
import { changePrep } from './preps'
import { boundOf, type Project, projectIn } from './project'
import { runOf } from './spawn'
import type { Dispatch, Profile, State } from './types'

/** The end of a turn of the main loop, or of a run of the agent `agentId`, as the engine reports it. */
export type Turn = {
  agentId?: string
  durationMs: number
  reason: string
  usage?: {
    input_tokens: number
    output_tokens: number
    cache_read_input_tokens: number
    cache_creation_input_tokens: number
    model: string
  }
}

type Totals = State['usage']
type Counter = keyof Totals
type Dispatches = Record<string, Dispatch>
/** What a turn counts for: the dispatch of a known agent, or the binding of the session under a counter of its own. */
type Source = { ref: string } | { counter: 'controller' | 'other' }

/**
 * Counts the tokens of a turn in the lane or the prep of the newest dispatch of `turn.agentId`, or else in the lane or
 * the prep that the session of `call` is bound to, and ends that dispatch while it is still started. A lane gets a
 * journal line and its totals, and a prep its totals. It makes no commit, so the next commit of the folder takes the
 * records along.
 */
export async function recordTurn(ports: Ports, call: Call, turn: Turn): Promise<void> {
  const project = await projectIn(ports, call.cwd)
  if (project === undefined) return
  const run = turn.agentId === undefined ? undefined : await runOf(ports, turn.agentId)
  if (run !== undefined && run.product === project.product) {
    const { scope } = parseRef(run.ref)
    const lane = laneOfScope(scope)
    const source = { ref: run.ref }
    if (lane === undefined) await countInPrep(ports, project, scope, source, turn)
    else await countInLane(ports, project, lane, source, turn)
    return
  }

  const source: Source = { counter: turn.agentId === undefined ? 'controller' : 'other' }
  const bound = await boundOf(ports, call, project)
  if (bound.lane !== undefined) await countInLane(ports, project, bound.lane, source, turn)
  else if (bound.prep !== undefined) await countInPrep(ports, project, bound.prep, source, turn)
}

// Only the session of the lane writes its journal and its state, and the adapter runs the writes of a session in
// sequence, so the count takes no lock.
async function countInLane(ports: Ports, project: Project, number: number, source: Source, turn: Turn): Promise<void> {
  const lane = await laneOf(ports, project, number)
  const state = await readState(ports, lane)
  // The close made the last commit of the lane, so a record written after it would stay out of each commit.
  if (state.closed !== undefined) return
  const counter = counterOf(source, state.dispatches)
  const next: State = {
    ...state,
    dispatches: ended(state.dispatches ?? {}, source),
    usage: added(state.usage, counter, turn.usage),
  }
  if (counter !== 'controller') next.fable_use = (state.fable_use ?? 0) + fableUse(turn, project.profile)
  await writeState(ports, lane, next)
  await journal(ports, lane, lineOf(source, turn))
}

async function countInPrep(ports: Ports, project: Project, name: string, source: Source, turn: Turn): Promise<void> {
  await changePrep(ports, project, name, file => {
    const counter = counterOf(source, file.dispatches)
    const dispatches = file.dispatches && ended(file.dispatches, source)
    return { ...file, dispatches, usage: added(file.usage, counter, turn.usage) }
  })
}

function counterOf(source: Source, dispatches: Dispatches | undefined): Counter {
  return 'ref' in source ? (dispatches?.[source.ref]?.role ?? 'other') : source.counter
}

// A run that hands in no report, as one that the owner interrupts, ends with its turn all the same.
function ended(dispatches: Dispatches, source: Source): Dispatches {
  const ref = 'ref' in source ? source.ref : undefined
  const record = ref === undefined ? undefined : dispatches[ref]
  if (ref === undefined || record?.state !== 'started') return dispatches
  return { ...dispatches, [ref]: { ...record, state: 'ended' } }
}

function added<T extends Totals | undefined>(totals: T, counter: Counter, usage: Turn['usage']): T | Totals {
  // A turn with no usage, as after an interrupt or an error of the API, counts no run, so that it lowers no mean of
  // the estimate of a staffing.
  if (usage === undefined) return totals
  const before = totals?.[counter] ?? { runs: 0, in: 0, cache_write: 0, cache_read: 0, out: 0 }
  return {
    ...totals,
    [counter]: {
      runs: before.runs + 1,
      in: before.in + usage.input_tokens,
      cache_write: before.cache_write + usage.cache_creation_input_tokens,
      cache_read: before.cache_read + usage.cache_read_input_tokens,
      out: before.out + usage.output_tokens,
    },
  }
}

// The same sum as the means of the staffing estimate, so that the use of a lane compares with its estimate.
function fableUse(turn: Turn, profile: Profile): number {
  const { usage } = turn
  if (usage === undefined || !isFable(usage.model, profile)) return 0
  return usage.cache_creation_input_tokens + usage.input_tokens + usage.output_tokens
}

// The printer leaves out a key whose value is undefined, so a turn with no usage gets a line with no counts.
function lineOf(source: Source, turn: Turn): Record<string, unknown> {
  const { usage } = turn
  return {
    event: 'run',
    ref: 'ref' in source ? source.ref : undefined,
    agent: turn.agentId,
    model: usage?.model,
    cache_read: usage?.cache_read_input_tokens,
    cache_write: usage?.cache_creation_input_tokens,
    in: usage?.input_tokens,
    out: usage?.output_tokens,
    duration_ms: turn.durationMs,
    reason: turn.reason,
  }
}
