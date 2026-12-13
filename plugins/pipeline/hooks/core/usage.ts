import { commitIn, withRecords } from './commit'
import { runOf } from './dispatch'
import { attemptOf, ended, JOURNAL, journal, laneOf, parseRef, pathOf, readState, writeState } from './lanes'
import { isHolder } from './lease'
import type { Call, Ports } from './ports'
import { changePrep } from './preps'
import { boundOf, type Project, type Scope } from './project'
import { numberText, STATE, stamp } from './records'
import { reasonOf } from './refusal'
import type { Dispatch, State, Usage } from './types'

/** The end of a turn of the main loop, or of a run of the agent `agentId`, as the engine reports it. */
export type Turn = {
  agentId?: string
  durationMs: number
  /** Whether the engine parks the agent behind the turn on background work of its own, so that its run goes on. */
  isParked?: boolean
  reason: string
  usage?: {
    input_tokens: number
    output_tokens: number
    cache_read_input_tokens: number
    cache_creation_input_tokens: number
    ephemeral_5m_input_tokens?: number
    ephemeral_1h_input_tokens?: number
    model: string
  }
}

/**
 * The sums of one model, where `runs` counts the turns with a usage and `cache_write` is the whole of the cache writes,
 * whose parts with a named lifetime are `cache_write_5m` and `cache_write_1h`.
 */
type ModelUse = Usage & { model: string; cache_write_5m: number; cache_write_1h: number }

type LaneUse = { roles: State['usage']; models: ModelUse[] }

type Totals = State['usage']
type Counter = keyof Totals
type Dispatches = Record<string, Dispatch>
/**
 * What a turn counts for: the dispatch of a known agent with the attempt of its run key, or the binding of the session
 * under a counter of its own.
 */
type Source = { ref: string; attempt: number } | { counter: 'controller' | 'other' }

/**
 * Counts the tokens of a turn in the lane or the prep of the newest dispatch of `turn.agentId`, or else in the lane or
 * the prep that the session of `call` is bound to, a lane only while the process of the session holds its lease, and
 * ends that dispatch while it is still started as the attempt of the run key. A turn that parks its agent ends no
 * dispatch, since the run goes on when the engine wakes the agent. The turn counts its tokens whichever attempt the
 * dispatch holds now. A lane gets a journal line and its totals, and the time of its lease moves to now where the
 * process of the turn holds it. A prep gets its totals. It makes no commit, so the next commit of the folder takes the
 * records along, except for the first turn of the main loop after the close of its lane, which commits them itself. A
 * turn outside a project, whose `project` is undefined, counts nowhere. A count that fails names the turn and its lane
 * or prep in its fault.
 */
export async function recordTurn(ports: Ports, project: Project | undefined, call: Call, turn: Turn): Promise<void> {
  if (project === undefined) return
  const run = turn.agentId === undefined ? undefined : await runOf(ports, turn.agentId, project.product)
  const source: Source =
    run === undefined
      ? { counter: turn.agentId === undefined ? 'controller' : 'other' }
      : { ref: run.ref, attempt: run.attempt }
  const scope = run === undefined ? await boundOf(ports, call, project) : scopeOfRef(run.ref)
  if (scope === undefined) return
  if ('lane' in scope) {
    const { lane } = scope
    await countedIn(`lane ${numberText(lane)}`, turn, () => countInLane(ports, project, lane, source, turn))
  } else {
    const { prep } = scope
    await countedIn(`prep ${prep}`, turn, () => countInPrep(ports, project, prep, source, turn))
  }
}

function scopeOfRef(ref: string): Scope {
  const { scope, lane } = parseRef(ref)
  return lane === undefined ? { prep: scope } : { lane }
}

/**
 * Runs `count`, which counts `turn` in `place`, and names the turn and the place in its fault, since the note of the
 * hook tells the owner where the use of the turn is missing.
 */
async function countedIn(place: string, turn: Turn, count: () => Promise<void>): Promise<void> {
  try {
    await count()
  } catch (error) {
    const who = turn.agentId === undefined ? 'the main loop' : `the agent ${turn.agentId}`
    const reason = reasonOf(error)
    throw new Error(`The pipeline could not count the turn of ${who} in ${place}: ${reason}`)
  }
}

async function countInLane(ports: Ports, project: Project, number: number, source: Source, turn: Turn): Promise<void> {
  const lane = await laneOf(ports, project, number)
  await withRecords(ports, project, async locked => {
    const state = await readState(locked, lane)
    // The close keeps the lease of its session, so the first turn of its main loop after the close counts in the lane,
    // clears the lease and commits the two files itself, since no other commit of the lane follows the close. Each
    // other turn of a closed lane counts nowhere: a turn of a role agent, and a later turn of the session, which finds
    // no lease.
    if (state.closed !== undefined) {
      if ('ref' in source || source.counter !== 'controller' || !isHolder(locked, state)) return
      const next: State = { ...state, usage: added(state.usage, source.counter, turn.usage) }
      delete next.lease
      await commitIn(locked, project, async written => {
        await writeState(written, lane, next)
        await journal(written, lane, lineOf(source, turn))
        const folder = pathOf(lane)
        return {
          paths: [`${folder}/${STATE}`, `${folder}/${JOURNAL}`],
          subject: `Count the closing turn of lane ${numberText(lane.number)}`,
          answer: undefined,
        }
      })
      return
    }
    // A session stays bound to a lane that another process took, and its turns are no use of the lane's controller.
    if (!('ref' in source) && !isHolder(locked, state)) return
    const counter = counterOf(source, state.dispatches)
    const next: State = {
      ...state,
      dispatches: endedByTurn(state.dispatches, source, turn),
      usage: added(state.usage, counter, turn.usage),
    }
    // An owner reads the time of the lease to tell a holder that ended from one that works, and a controller that only
    // talks with the owner writes the lane with its turns alone.
    if (isHolder(locked, state)) {
      next.lease = { ...state.lease, at: stamp(await locked.clock.now()) }
    }
    await writeState(locked, lane, next)
    await journal(locked, lane, lineOf(source, turn))
  })
}

async function countInPrep(ports: Ports, project: Project, name: string, source: Source, turn: Turn): Promise<void> {
  await changePrep(ports, project, name, file => {
    const counter = counterOf(source, file.dispatches)
    const dispatches = file.dispatches && endedByTurn(file.dispatches, source, turn)
    return { ...file, dispatches, usage: added(file.usage, counter, turn.usage) }
  })
}

function counterOf(source: Source, dispatches: Dispatches | undefined): Counter {
  return 'ref' in source ? (dispatches?.[source.ref]?.role ?? 'other') : source.counter
}

/**
 * A run that hands in no report, as one that the owner interrupts, ends with its turn all the same. The run key is read
 * before the lock, so another call can take the reference again while the turn waits, and the turn then ends no
 * dispatch. A turn that parks the agent on background work of its own ends none, since the engine wakes the agent into
 * the same run, and the spawn hook passes that wake only while the dispatch reads started.
 */
function endedByTurn(dispatches: Dispatches, source: Source, turn: Turn): Dispatches {
  if (!('ref' in source) || turn.isParked === true) return dispatches
  return ended(
    dispatches,
    (ref, record) => ref === source.ref && record.state === 'started' && attemptOf(record) === source.attempt,
  )
}

function added<T extends Totals | undefined>(totals: T, counter: Counter, usage: Turn['usage']): T | Totals {
  // A turn with no usage, as after an interrupt or an error of the API, counts no run, so that the runs by role count
  // the same turns as the runs by model of `modelUse`.
  if (usage === undefined) return totals
  const before = totals?.[counter] ?? { runs: 0, in: 0, cache_write: 0, cache_read: 0, out: 0 }
  const counts = {
    in: usage.input_tokens,
    out: usage.output_tokens,
    cache_read: usage.cache_read_input_tokens,
    cache_write: usage.cache_creation_input_tokens,
  }
  return { ...totals, [counter]: sumOf(before, counts) }
}

/**
 * `before` with one run more and the token counts of a turn added. The keys keep the order of `before`, in which the
 * state of a lane and the answers print them.
 */
function sumOf<T extends Usage>(before: T, counts: Omit<Usage, 'runs'>): T {
  return {
    ...before,
    runs: before.runs + 1,
    in: before.in + counts.in,
    out: before.out + counts.out,
    cache_read: before.cache_read + counts.cache_read,
    cache_write: before.cache_write + counts.cache_write,
  }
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
    cache_write_5m: usage?.ephemeral_5m_input_tokens,
    cache_write_1h: usage?.ephemeral_1h_input_tokens,
    in: usage?.input_tokens,
    out: usage?.output_tokens,
    duration_ms: turn.durationMs,
    reason: turn.reason,
  }
}

/** The sums of the lines `run` of a journal by model, in the order of the model names. */
export function modelUse(journal: ReadonlyArray<Record<string, unknown>>): ModelUse[] {
  const byModel = new Map<string, ModelUse>()
  for (const line of journal) {
    // A turn with no usage gets a line with no model and no counts.
    if (line['event'] !== 'run' || typeof line['model'] !== 'string') continue
    const model = line['model']
    const before = byModel.get(model) ?? {
      model,
      runs: 0,
      in: 0,
      out: 0,
      cache_read: 0,
      cache_write: 0,
      cache_write_5m: 0,
      cache_write_1h: 0,
    }
    const counts = {
      in: line['in'] as number,
      out: line['out'] as number,
      cache_read: line['cache_read'] as number,
      cache_write: line['cache_write'] as number,
    }
    byModel.set(model, {
      ...sumOf(before, counts),
      // A line holds neither part where the engine named no lifetime for the cache writes of its turn, and a line of
      // an older journal holds neither.
      cache_write_5m: before.cache_write_5m + ((line['cache_write_5m'] as number | undefined) ?? 0),
      cache_write_1h: before.cache_write_1h + ((line['cache_write_1h'] as number | undefined) ?? 0),
    })
  }
  return [...byModel.values()].sort((a, b) => (a.model < b.model ? -1 : 1))
}

/** The use of a lane by role from its state and by model from its journal, as status and lane_close answer it. */
export function laneUse(state: State, journal: ReadonlyArray<Record<string, unknown>>): LaneUse {
  return { roles: state.usage, models: modelUse(journal) }
}
