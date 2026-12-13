import type {
  AgentSpawnResult,
  CommandRunResult,
  EngineInterface,
  HookFailure,
  Register,
  ToolCallInput,
  ToolCallResult,
  UiPane,
} from 'claude-code'
import type { PipelineBand, PipelineDetail, PipelineLane, PipelinePane } from '../types'
import { paneOf, rowOf } from './band'
import { withRecords } from './core/commit'
import { effortOfRun } from './core/dispatch'
import { journal, readState } from './core/lanes'
import { isSameModel } from './core/models'
import type { Call, Input, Ports } from './core/ports'
import type { Project } from './core/project'
import { agentTypeOf, ROLES } from './core/purposes'
import { reasonOf, Refusal } from './core/refusal'
import { faultOf } from './core/schema'
import { projectFor, releaseLeases } from './core/selection'
import { decideSpawn, isPipelineAgent, type Recorded, recordSpawn, refOf, releaseStart } from './core/spawn'
import { bandOf } from './core/status'
import { TOOLS, type ToolDef } from './core/tools'
import type { Effort } from './core/types'
import { recordTurn, type Turn } from './core/usage'

// The token holds the lease of each lane that the process controls, and $.state keeps it over a reload of the module. A
// /clear and a /resume empty the state, so the handler of session.load writes the token again. A load that finds none,
// as a new process does, writes its own token, after which the lanes of the old token need take.
const TOKEN = { plugin: 'pipeline', key: 'process' } as const
/** The token of the process, which the handler of session.start takes from $.state before any other work. */
let processToken = crypto.randomUUID()

const RESERVED = new Set(['agentId', 'consent', 'requestMeta', 'tool', 'tool_use_id'])

const ROLE_TYPES = new Set<string | undefined>(ROLES.map(agentTypeOf))

type Started = Exclude<AgentSpawnResult, { deny: string }>

// Two writes of a session to the same record must not interleave, so each tool run, each decision and record of a start
// and each record of a turn waits for the one before.
let queue: Promise<unknown> = Promise.resolve()

function queued<T>(work: () => Promise<T>): Promise<T> {
  const done = queue.then(work)
  queue = done.catch(() => undefined)
  return done
}

// The calls that wait in the queue, by tool_use_id. The catch handler of a timeout takes its call out, so the run is
// skipped even before the signal aborts, and the deny can say that nothing changed.
const waiting = new Set<string>()

// A call that the engine gave up on while it waited runs nothing, so no record changes after the model got a deny, and
// a repeated call is not applied twice. A start or a turn happened already, so its record takes the queue with no
// check.
function inQueue<T>(id: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  const abandoned = 'The call was abandoned while it waited in the queue.'
  waiting.add(id)
  const run = queued(() => {
    if (!waiting.delete(id) || signal.aborted) throw new Error(abandoned)
    return work()
  })
  // The engine reports a hook that it gave up on as lingering until the hook settles, so a waiting call settles at the
  // abort and leaves its place in the queue to the skip.
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => waiting.has(id) && reject(new Error(abandoned)), { once: true })
  })
  run.catch(() => undefined)
  return Promise.race([run, aborted])
}

// The references whose start the spawn hook has in hand, from its entry to the record of the start. The engine can run
// the hooks of two Agent calls of one message at once. The claim in the records refuses the second start as well, and
// this set gives it a deny that names the start in progress.
const starting = new Set<string>()

/**
 * The effort of the newest spawn decision by agent, undefined for none, which the step hook reads before the store key.
 * The record of a start, which writes the store key, can wait in the queue behind the other starts of one message while
 * the agent makes its first requests.
 */
const stepEfforts = new Map<string, Effort | undefined>()

function portsOf($: EngineInterface): Ports {
  return {
    clock: {
      now: () => $.clock.now(),
      // A wait on $.clock counts against the ten seconds of a hook, and a wait on a process does not. The engine kills
      // a process after 30 seconds unless timeoutMs says otherwise, and takes ten minutes at most.
      sleep: async ms => {
        const slept = await $.process.run(['sleep', String(ms / 1000)], { timeoutMs: Math.min(ms + 5_000, 600_000) })
        if (slept.exitCode !== 0) throw new Error(`sleep ${ms / 1000} failed: ${slept.stderr.trim()}`)
      },
    },
    files: {
      exists: path => $.fs.exists(path),
      list: async path => ((await $.fs.exists(path)) ? (await $.fs.list(path)).map(entry => entry.name).sort() : []),
      // A listing answers 0 as the time of a folder, and stat answers the real one.
      modified: async path => (await $.fs.stat(path)).mtimeMs,
      read: path => $.fs.read(path),
      write: (path, text) => $.fs.write(path, text),
    },
    host: {
      run: async (argv, cwd) => {
        const ran = await $.process.run(argv, cwd === undefined ? undefined : { cwd })
        return { exitCode: ran.exitCode, stdout: ran.stdout, stderr: ran.stderr }
      },
    },
    process: processToken,
    session: { model: () => $.session.model() },
    store: {
      get: key => $.store.get(key),
      set: (key, value) => $.store.set(key, value),
      delete: key => $.store.delete(key),
      keys: () => $.store.keys(),
    },
    pluginRoot: $.plugin.root,
  }
}

async function callOf($: EngineInterface, agentId?: string): Promise<Call> {
  const call: Call = { sessionId: await $.session.id(), cwd: await $.session.cwd() }
  if (agentId !== undefined) call.agentId = agentId
  return call
}

/**
 * The effort of the run of `agentId`: the map where it holds the agent, and else the store key of the agent, which
 * serves after a reload of the module emptied the map.
 */
async function stepEffortOf($: EngineInterface, agentId: string): Promise<Effort | undefined> {
  if (stepEfforts.has(agentId)) return stepEfforts.get(agentId)
  return effortOfRun(portsOf($), agentId)
}

function denial(reason: string, nextStep: string): { deny: string } {
  return { deny: new Refusal(reason, nextStep).message }
}

const BAND = { plugin: 'pipeline', key: 'band' } as const
const PANE = { plugin: 'pipeline', key: 'pane' } as const
const LANE_PANE = 'pipeline-lane'
const PANE_OPEN = { id: LANE_PANE, title: 'Pipeline', columns: 72 } as const

/** The entry of the lane pane in the engine's list of open panes, or undefined where the pane is closed. */
async function lanePane($: EngineInterface): Promise<UiPane | undefined> {
  return (await $.ui.panes()).find(pane => pane.id === LANE_PANE)
}

/** The lanes of the stored row, none where the store holds no row or the fault line of a failed build. */
function rowLanes(band: PipelineBand | null | undefined): readonly PipelineLane[] {
  return band === undefined || band === null || 'fault' in band ? [] : band.lanes
}

/**
 * Writes the row of the band and the detail of the lane that the caller names, or with no such lane the detail of the
 * lane of the open pane. Answers the row that it wrote, null where the process holds no lane, with the detail where the
 * process holds that lane. Closes the open pane where its lane has no line in the row.
 */
async function showBand(
  $: EngineInterface,
  ports: Ports,
  named?: number,
  known?: Project,
): Promise<{ row: PipelineBand | null; detail?: PipelineDetail }> {
  let open: PipelinePane | undefined
  try {
    // The engine's record rather than a flag of the module, since it holds over a reload of the module and over a close
    // by the person. The id alone counts, since a pane behind another one still takes the new values.
    const isOpen = (await lanePane($)) !== undefined
    if (isOpen) open = (await $.state.get(PANE)).value
    const band = await bandOf(ports, named ?? open?.lane, known)
    const row = band === undefined ? null : { lanes: band.lanes }
    await $.state.set(BAND, row)
    if (band?.detail !== undefined) {
      await $.state.set(PANE, band.detail)
      return { row, detail: band.detail }
    }
    if (isOpen && !band?.lanes.some(line => line.lane === open?.lane)) await $.ui.close({ id: LANE_PANE })
    return { row }
  } catch (error) {
    const fault = `pipeline: no status (${reasonOf(error)})`
    try {
      await $.state.set(BAND, { fault })
      // The sections of the lane would read as its state while the row says that the build cannot read it.
      if (open !== undefined) await $.state.set(PANE, { lane: open.lane, fault })
    } catch {
      // The row comes after a change that landed, and a tool call that answered as failed would send the controller
      // into a second run of that change.
    }
    return { row: { fault } }
  }
}

/** Opens the lane pane, or puts it in front where it stands behind another pane. */
async function openPane($: EngineInterface, focus?: { focus: true }): Promise<void> {
  // A second open of an open pane leaves it behind the other pane.
  if ((await lanePane($))?.isShown === false) await $.ui.close({ id: LANE_PANE })
  await $.ui.open({ ...PANE_OPEN, ...focus })
  // The mark of the row reads $.ui.panes() at a draw, and the engine documents no draw of the band at an open of a
  // pane.
  $.ui.invalidate('ui.render')
}

/**
 * The press on the line of `lane`, in the queue: closes the pane where the surface shows it on that lane and writes the
 * row, and else writes the row and the detail of the lane and opens the pane on it.
 */
function pressLane($: EngineInterface, lane: number): Promise<void> {
  return queued(async () => {
    const isShown = (await lanePane($))?.isShown === true
    if (isShown && (await $.state.get(PANE)).value?.lane === lane) {
      await $.ui.close({ id: LANE_PANE })
      await showBand($, portsOf($))
      return
    }
    const { detail } = await showBand($, portsOf($), lane)
    if (detail !== undefined) await openPane($)
  })
}

/**
 * The press on the tab of `lane`, in the queue: writes the row and the detail of that lane. The pane is open, so the
 * press opens nothing.
 */
function pressTab($: EngineInterface, lane: number): Promise<void> {
  return queued(async () => {
    await showBand($, portsOf($), lane)
  })
}

/**
 * The command `/lanes`, in the queue: opens the pane with the keys on the lane that the pane showed last, or on the
 * held lane with the lowest number where the pane showed no lane or the process no longer holds that one. Where it
 * shows no lane, it logs the fault line of the row or that the session holds no lane. It answers no text.
 */
function runLanes($: EngineInterface): Promise<CommandRunResult> {
  return queued(async () => {
    const ports = portsOf($)
    const { value: pane } = await $.state.get(PANE)
    let shown = await showBand($, ports, pane?.lane)
    if (shown.detail === undefined) {
      const [lowest] = rowLanes(shown.row)
      if (lowest !== undefined) shown = await showBand($, ports, lowest.lane)
    }
    if (shown.detail !== undefined) {
      await openPane($, { focus: true })
      return {}
    }
    // The answer of a command that runs during a turn keeps its text in the requests, whatever isTextDisplayOnly says,
    // and the line is for the person alone.
    $.ui.log(shown.row !== null && 'fault' in shown.row ? shown.row.fault : 'This session holds no lane.')
    return {}
  })
}

async function answer(
  $: EngineInterface,
  e: ToolCallInput,
  tool: ToolDef,
  signal: AbortSignal,
): Promise<ToolCallResult> {
  if (e.agentId !== undefined && !tool.isForRoleAgents) {
    return denial(
      `The tool ${tool.name} is for the main loop, and a role agent may not call it.`,
      'Hand the step to the controller in your report.',
    )
  }

  const input: Input = Object.fromEntries(Object.entries(e).filter(([key]) => !RESERVED.has(key)))
  const fault = faultOf(tool.inputSchema, input)
  if (fault !== undefined) return denial(fault, `Call ${tool.name} again with an input that its schema allows.`)

  const call = await callOf($, e.agentId)
  const ports = portsOf($)
  try {
    const result = await inQueue(e.tool_use_id, signal, async () => {
      const text = await tool.run(ports, call, input)
      await showBand($, ports)
      return text
    })
    return { result }
  } catch (error) {
    if (error instanceof Refusal) return { deny: error.message }
    throw error
  }
}

function failed(tool: ToolDef, e: ToolCallInput, failure: HookFailure): ToolCallResult {
  if (failure.kind === 'throw') {
    return denial(`The tool ${tool.name} failed (${failure.message ?? 'no message'}).`, 'Report the fault.')
  }
  if (waiting.delete(e.tool_use_id)) {
    return denial(
      `The tool ${tool.name} waited behind other calls past the time of a hook and changed nothing.`,
      `Call ${tool.name} again.`,
    )
  }
  return denial(
    `The tool ${tool.name} ran past the time of a hook, and its change may still land.`,
    `Check its records before you call ${tool.name} again.`,
  )
}

// A session can force one model on each subagent, so the engine can answer a model of another rank than the staffed
// one. A prep has no journal to mark, and a lane that closed after the start takes no more lines.
async function markModel(
  ports: Ports,
  { project, lane }: Recorded,
  ref: string,
  staffed: string,
  started: Started,
): Promise<void> {
  if (lane === undefined || isSameModel(started.model, staffed)) return
  await withRecords(ports, project, async locked => {
    if ((await readState(locked, lane)).closed !== undefined) return
    const line = { event: 'spawn', ref, agent: started.agentId, staffed, model: started.model, eye: true }
    await journal(locked, lane, line)
  })
}

function agentText(started: Started): string {
  return started.agentId === undefined ? 'an agent' : `the agent ${started.agentId}`
}

async function tell($: EngineInterface, text: string): Promise<void> {
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
}

function landsText(ref: string, isResume: boolean): string {
  return isResume
    ? `A report_submit of the agent goes to its earlier dispatch and not to ${ref}`
    : 'A report_submit of the agent finds no dispatch'
}

// The agent runs already, and a deny after next would fail the hook, so the controller learns of the fault from a note.
async function tellUnrecorded(
  $: EngineInterface,
  ref: string,
  attempt: number,
  started: Started,
  isResume: boolean,
  error: unknown,
): Promise<void> {
  const agent = agentText(started)
  const text =
    `The pipeline started ${agent} for attempt ${attempt} of the dispatch ${ref} and could not record the start: ` +
    `${reasonOf(error)} The dispatch reads as starting, so neither a second spawn nor a change of the plan or the ` +
    `staffing takes it back. ${landsText(ref, isResume)}, so have the agent hand its report back in its answer, and ` +
    `call report_submit with ref ${ref}, attempt ${attempt} and that report.`
  await tell($, text)
}

// A close, a reason, a take of the lane or another attempt took the claim while the engine started the agent, so the
// records hold no run for an agent that works.
async function tellUnclaimed(
  $: EngineInterface,
  ref: string,
  attempt: number,
  started: Started,
  isResume: boolean,
): Promise<void> {
  const agent = agentText(started)
  const text =
    `The pipeline started ${agent} for attempt ${attempt} of the dispatch ${ref}, and the records hold no start of ` +
    'it, since a close, a reason, a take of the lane or another attempt of the reference ended that attempt while ' +
    'the engine started the agent. The agent works with no run on record. ' +
    `${landsText(ref, isResume)}, so take what it hands back in its answer, and stop it where another run took over ` +
    'its work.'
  await tell($, text)
}

// The engine started no agent, so the claim of the decision goes back, and a fault leaves the run reading as starting.
async function release($: EngineInterface, ports: Ports, product: string, ref: string, attempt: number): Promise<void> {
  try {
    await queued(() => releaseStart(ports, product, ref, attempt))
  } catch (error) {
    const fault = reasonOf(error)
    await tell(
      $,
      `The pipeline could not set the dispatch ${ref} back to prepared after its start failed: ${fault} Call ` +
        'dispatch for the run again with reason.',
    )
  }
}

async function tellUnmarked(
  $: EngineInterface,
  ref: string,
  staffed: string,
  started: Started,
  error: unknown,
): Promise<void> {
  const agent = agentText(started)
  const text =
    `The pipeline started ${agent} for the dispatch ${ref} on the model ${started.model}, staffed on ${staffed}, ` +
    `and could not mark a model of another rank for the owner's eye: ${reasonOf(error)} If the two models differ ` +
    `in rank, tell the owner that the agent ran on ${started.model}.`
  await tell($, text)
}

// A failed record of a turn refuses nothing, since the turn is over. The use of the lane then misses the turn, so the
// controller tells the owner.
async function tellUncounted($: EngineInterface, error: unknown): Promise<void> {
  await tell($, `${reasonOf(error)} Tell the owner that the usage figures of the pipeline miss this turn.`)
}

/**
 * Whether the engine parks `agentId` on background work of its own behind the turn that ends. At the `turn.complete` of
 * an agent, the engine lists it as `completed` where its run is over and as `running` where it parks the agent, which
 * turns within seconds to `waiting`, the status that the engine's type file gives an agent held on its own background
 * work.
 */
async function isParked($: EngineInterface, agentId: string): Promise<boolean> {
  const status = (await $.agent.list()).find(agent => agent.id === agentId)?.status
  return status === 'running' || status === 'waiting'
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const { value: kept } = await $.state.get(TOKEN)
    if (kept === undefined) await $.state.set(TOKEN, processToken)
    else processToken = kept
    for (const tool of TOOLS) {
      await $.tool.register({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        isDeferred: false,
      })
    }
    // The main conversation asks the reloaded offer hook again, as the engine asks of a plugin.
    $.ui.invalidate('tool.offer')
    // The controller of a lane works in turns of many minutes, and the owner looks at the lanes during them.
    await $.command.register({
      name: 'lanes',
      description: 'Show the lanes that this session holds in the pipeline pane',
      immediate: true,
    })
    // A reload keeps the row in $.state as the code before it built the row, and a token that this load wrote holds no
    // lane yet, so the row is built at once rather than at the end of the first turn.
    await queued(() => showBand($, portsOf($)))
    return next(e)
  })

  // The write stands only behind next, once the swap of the conversation emptied $.state.
  on('session.load', async ($, e, next) => {
    const loaded = await next(e)
    await $.state.set(TOKEN, processToken)
    return loaded
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // The read subscribes the row, so it comes before each pass.
    const { value } = await $.state.get(BAND)
    if (e.props.hasSurvey || value === undefined || value === null) return next(e)
    // This read subscribes the row as well, so the mark moves with the lane of the pane.
    const { value: pane } = await $.state.get(PANE)
    const isShown = (await lanePane($))?.isShown === true
    return rowOf($, e, value, isShown ? pane?.lane : undefined, lane => pressLane($, lane))
  })

  on('ui.render', { component: 'Pane', requestId: LANE_PANE }, async ($, e, next) => {
    const { value } = await $.state.get(PANE)
    if (value === undefined) return next(e)
    // The read subscribes the pane, so the tabs follow a change of the held lanes.
    const { value: band } = await $.state.get(BAND)
    return paneOf($, e, value, rowLanes(band), lane => pressTab($, lane))
  })

  // The engine draws the band at a close only where the close changes a prop of the band, which the close of a pane
  // above the prompt does not, so the mark of the row would stay on the line of the lane up to the next refresh.
  on('ui.close', { id: LANE_PANE }, async ($, e, next) => {
    const closed = await next(e)
    $.ui.invalidate('ui.render')
    return closed
  })

  on('command.run', { command: 'lanes' }, $ => runLanes($))

  for (const tool of TOOLS) {
    const qualified = `mcp__pipeline__${tool.name}` as const
    // A role agent calls only the tools marked for role agents, and the texts of the others would ride in each of its
    // requests. ROLE_TYPES holds the role types rather than the prefix of the plugin, so an agent type of the plugin
    // that is no role gets none. The matcher takes the list alone and leaves each call to the guard of the tool.call
    // handler. A fork keeps the list of the loop that it forks from, and a loop that started before a load of the
    // plugin keeps the list that it was sent until a new thread or a compaction, whatever this hook answers.
    on('tool.offer', { tool: qualified, for: 'list' }, (_, e, next) =>
      e.agentId === undefined || (tool.isForRoleAgents && ROLE_TYPES.has(e.subagentType))
        ? next(e)
        : { isOffered: false },
    )
    // The engine skips a hook that fails and lets the call go on unchecked, so the handler refuses in its place.
    on('tool.call', { tool: qualified }, ($, e, next) => answer($, e, tool, next.signal)).catch(
      ($, e, next) => (next.called ? next(e) : failed(tool, e, next.error)),
    )
  }

  on('agent.spawn', async ($, e, next) => {
    // Before any other work, so that no fault of this plugin stands in the way of a start of another plugin's agent.
    if (!isPipelineAgent(e.subagentType)) return next(e)
    // No await between the check and the claim, so that a second start of the dispatch cannot pass in between.
    const claimed = refOf(e.prompt)
    if (claimed !== undefined && starting.has(claimed)) {
      return denial(`The dispatch ${claimed} is starting in another call.`, 'Wait for that start, and spawn it once.')
    }
    if (claimed !== undefined) starting.add(claimed)
    try {
      const ports = portsOf($)
      // The claim notes the lease in the key of the process, which a project_use, a lane_close and the end of a session
      // write in the queue as well. The start stays outside, since its record and its release take the queue.
      // The wait in the queue counts against the budget of the hook. Once the engine gave up on the hook, the model has
      // its answer, and a start that the hook still passed on would run an agent that the model takes as never started.
      // So an aborted hook claims nothing, and a claim made before the abort goes back.
      const decision = await queued(async () => {
        if (next.signal.aborted) return denial('The engine gave up on the start.', 'Spawn the dispatch again.')
        return decideSpawn(ports, await callOf($), {
          subagentType: e.subagentType,
          prompt: e.prompt,
          resumeAgentId: e.resume?.agentId,
          parentModel: e.parentModel,
        })
      })
      if ('deny' in decision) return { deny: decision.deny }
      // The run goes on as the records hold it, so nothing is claimed, released or recorded, and the step hook already
      // holds the effort of the run.
      if ('goesOn' in decision) return next(e)

      // A resume keeps the model and the folder of its agent's first start, and the engine ignores a rewrite of either.
      const { ref, attempt, product, start, effort } = decision
      if (next.signal.aborted) {
        await release($, ports, product, ref, attempt)
        return denial('The engine gave up on the start.', 'Spawn the dispatch again.')
      }
      // The store key of a resumed agent names its run before this one up to the record of this start.
      if (e.resume !== undefined) stepEfforts.set(e.resume.agentId, effort)
      const spawned = start === undefined ? e : { ...e, ...start }
      const started = await next(spawned).catch(async (error: unknown) => {
        await release($, ports, product, ref, attempt)
        throw error
      })
      if (started.deny !== undefined) {
        await release($, ports, product, ref, attempt)
        return started
      }
      const isResume = e.resume !== undefined
      if (!isResume && started.agentId !== undefined) stepEfforts.set(started.agentId, effort)
      let recorded: Recorded | undefined
      try {
        recorded = await queued(() => recordSpawn(ports, product, ref, attempt, started.agentId, started.model))
      } catch (error) {
        await tellUnrecorded($, ref, attempt, started, isResume, error)
        return started
      }
      if (recorded === undefined) {
        await tellUnclaimed($, ref, attempt, started, isResume)
        return started
      }
      if (start !== undefined) {
        try {
          await queued(() => markModel(ports, recorded, ref, start.model, started))
        } catch (error) {
          await tellUnmarked($, ref, start.model, started, error)
        }
      }
      // No pipeline tool call and no turn end writes the row between the dispatch of a run and its report, so the run
      // would read as prepared up to then. A start in a prep changes nothing that the row shows.
      if (recorded.lane !== undefined) await queued(() => showBand($, ports, undefined, recorded.project))
      return started
    } finally {
      if (claimed !== undefined) starting.delete(claimed)
    }
  }).catch(($, e, next) =>
    next.called || !isPipelineAgent(e.subagentType)
      ? next(e)
      : denial(
          `The pipeline could not check the start of ${e.subagentType} (${next.error.message ?? next.error.kind}).`,
          'Report the fault.',
        ),
  )

  // Outside the queue and with no read of a lane, since it runs before each model request. A request of the main loop
  // and one of an agent with no run on record, as an agent of another plugin, go down as they came.
  on('turn.step', async function* ($, e, next) {
    const effort = e.agentId === undefined ? undefined : await stepEffortOf($, e.agentId)
    return yield* next(effort === undefined ? e : { ...e, effort })
  })

  // The process goes on after a /clear and keeps its lanes. After a resume it goes on with another session, which keeps
  // the selection of project_use and takes the lanes anew, except a lane whose start may be under way. The engine gives
  // the whole end 1.5 seconds, hooks and its own step together, so a lease that the release did not reach stays for
  // take, and the handler passes the end on, since an end that the plugin held up would hold up the exit.
  on('session.end', async ($, e, next) => {
    if (e.reason !== 'clear') {
      const ports = portsOf($)
      // The clock of the bound runs on through each call on $ and through the wait in the queue, so the deadline is
      // fixed before both.
      const deadline = (await ports.clock.now()) + next.budget.remainingMs
      await queued(() => releaseLeases(ports, e.reason === 'resume', deadline))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // The turn is over, so a fault refuses nothing, and the handler passes the turn's result on.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    const ports = portsOf($)
    const turn: Turn = { durationMs: e.durationMs, reason: e.reason }
    // recordTurn reads the agent of a turn from the turn alone, so a run of a role agent counts under its role.
    if (e.agentId !== undefined) turn.agentId = e.agentId
    // The list is read ahead of the queue, since a record that waits there behind other calls would read the list of a
    // later moment, at which the engine may have woken the agent.
    if (e.agentId !== undefined && (await isParked($, e.agentId))) turn.isParked = true
    if (e.usage !== undefined) turn.usage = e.usage
    const call = await callOf($)
    await queued(async () => {
      let project: Project | undefined
      // A product that does not read, as while the checkout of the records is off the product branch, leaves the turn
      // uncounted as a failed record does, so its fault gets the same note.
      try {
        // A turn of a role agent counts in the product of its run.
        project = await projectFor(ports, { ...call, agentId: e.agentId })
        await recordTurn(ports, project, call, turn)
      } catch (error) {
        await tellUncounted($, error)
      }
      await showBand($, ports, undefined, project)
    })
    return done
  }).catch(($, e, next) => (next.called ? next(e) : undefined))
}
