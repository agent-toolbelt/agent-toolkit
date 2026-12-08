import type { Color, EngineInterface, RenderElement, RenderInput } from 'claude-code'
import type {
  PipelineBand,
  PipelineCheck,
  PipelineLane,
  PipelinePane,
  PipelineRun,
  PipelineTask,
  PipelineWait,
} from '../types'
import { isTaskClosed } from './core/lanes'
import { numberText } from './core/records'

const LABEL = 'pipeline'
const GAP = 3
const BAR = 10
/** The widest name column of the row. A longer name is cut. */
const NAME = 28
/** The narrowest name column that a narrow band cuts the names to. */
const NARROWEST_NAME = 8
/** The widest line of the pane, so that a pane as wide as the terminal keeps each aside near its label. */
const PANE_COLUMNS = 80

/** A run of text of one style, the unit that the row is set from. */
type Span = { text: string; color?: Color; dim?: boolean; bold?: boolean }

/** What a narrow band leaves out of each line of the row, the same for each lane so that the columns hold. */
type Fit = { name: number; hasBar: boolean; hasCount: boolean; hasNotes: boolean; hasFable: boolean }

/**
 * The widths of the stage, count, condition and notes columns over each lane of the row, and whether a lane of the row
 * has tasks. `condition` counts the gaps between the chips of a lane, and a column that no lane fills is 0 wide.
 */
type Columns = { stage: number; count: number; hasTasks: boolean; condition: number; notes: number }

/** The cells of the line of one lane, with the lane that a press on the line names. */
type Line = { lane: number; cells: Span[][] }

type TextTag = ReturnType<EngineInterface['ui']['resolve']>['Text']

/** A count of tokens in at most four characters: 912k, 1.2M, 12M. */
function tokens(count: number): string {
  if (count < 1000) return String(count)
  if (count < 999_500) return `${Math.round(count / 1000)}k`
  if (count < 9_950_000) return `${(count / 1_000_000).toFixed(1)}M`
  return `${Math.round(count / 1_000_000)}M`
}

function clip(text: string, width: number): string {
  return text.length <= width ? text.padEnd(width) : `${text.slice(0, width - 1)}…`
}

/** The spans of a bar of `BAR` cells with the share `done` of `total` filled in `color`. */
function bar(done: number, total: number, color: Color = 'success'): Span[] {
  const filled = Math.min(BAR, Math.round((done / total) * BAR))
  return [
    { text: '━'.repeat(filled), color },
    { text: '━'.repeat(BAR - filled), dim: true },
  ]
}

function countOf(lane: PipelineLane): string {
  return `${lane.tasks.closed}/${lane.tasks.total}`
}

function runOf(run: PipelineRun): string {
  return run.task === undefined ? run.purpose : `${run.purpose} ${run.task}`
}

/** The runs in the state `starting` or `started`, which the chip of the row and the aside of Runs count. */
function startedOf(runs: readonly PipelineRun[]): PipelineRun[] {
  return runs.filter(run => run.state !== 'prepared')
}

/** A check by its kind and its name, or by its kind alone where the two are one word, as for the setup. */
function checkText(check: PipelineCheck): string {
  return check.kind === check.name ? check.kind : `${check.kind} ${check.name}`
}

/** What a lane needs or does now, the loudest first: the failed checks, what waits, the runs that started. */
function conditionOf(lane: PipelineLane): Span[] {
  const chips: Span[] = []
  const [check, ...more] = lane.failed
  if (check !== undefined) {
    const text = more.length > 0 ? `${lane.failed.length} checks` : checkText(check)
    chips.push({ text: `✗ ${text} failed`, color: 'error' })
  }
  if (lane.waiting.length > 0) {
    chips.push({ text: lane.waiting.length === 1 ? '● waiting' : `● ${lane.waiting.length} waiting`, color: 'warning' })
  }
  const started = startedOf(lane.runs)
  const [run] = started
  if (run !== undefined) {
    chips.push({ text: `▸ ${started.length > 1 ? `${started.length} runs` : runOf(run)}`, color: 'claude' })
  }
  return chips
}

/** The chips of the condition of `lane` as one cell of the condition column, `GAP` spaces apart. */
function conditionCell(lane: PipelineLane): Span[] {
  return conditionOf(lane).flatMap((chip, at) => (at === 0 ? [chip] : [{ text: ' '.repeat(GAP) }, chip]))
}

function notesText(notes: number): string {
  return `${notes} new ${notes === 1 ? 'note' : 'notes'}`
}

/**
 * The fits of the row from the widest on: each cell, then without the Fable use, also without the notes, also without
 * the bar, also without the count, then the name column one character narrower per step. `narrowest` is the bare fit
 * at `NARROWEST_NAME`, or at the name column where each name is shorter. It stands apart from `wider`, so a band that
 * no fit of `wider` serves still gets a fit by its type.
 */
function fitsOf(lanes: readonly PipelineLane[]): { wider: Fit[]; narrowest: Fit } {
  const widest = Math.min(NAME, Math.max(...lanes.map(each => each.name.length)))
  const full: Fit = { name: widest, hasBar: true, hasCount: true, hasNotes: true, hasFable: true }
  const bare: Fit = { name: widest, hasBar: false, hasCount: false, hasNotes: false, hasFable: false }
  const wider: Fit[] = [
    full,
    { ...full, hasFable: false },
    { ...full, hasFable: false, hasNotes: false },
    { ...bare, hasCount: true },
  ]
  for (let name = widest; name > NARROWEST_NAME; name--) wider.push({ ...bare, name })
  return { wider, narrowest: { ...bare, name: Math.min(widest, NARROWEST_NAME) } }
}

/**
 * The cells of the line of `lane` in the row at `fit`, in their order, each in a column of the row. The name, the stage
 * and the task count are as wide for each lane. The condition, the notes and the Fable use behind them take no cell
 * where no lane of the row has a text in them at `fit`. The line ends with the last text of its lane, so that it gets
 * no wider for a column in which it has nothing to say, and each column before that text is as wide as the widest text
 * of the row in it.
 */
function cellsOf(lane: PipelineLane, columns: Columns, isShown: boolean, fit: Fit): Span[][] {
  const cells: Span[][] = [
    [
      { text: isShown ? '› ' : '  ', bold: true },
      { text: numberText(lane.lane), bold: true },
      { text: ` ${clip(lane.name, fit.name)}` },
    ],
    [{ text: lane.stage.padEnd(columns.stage) }],
  ]
  if (fit.hasCount && columns.hasTasks) {
    const { closed, total } = lane.tasks
    const count = { text: countOf(lane).padEnd(columns.count) }
    if (total === 0) cells.push([{ text: ' '.repeat((fit.hasBar ? BAR + 1 : 0) + columns.count) }])
    else if (fit.hasBar) cells.push([...bar(closed, total), { text: ' ' }, count])
    else cells.push([count])
  }
  const { notes } = lane
  // No text stands behind the Fable use, so its column needs no width. A fit leaves the notes out only after the Fable
  // use, so no line reaches past the notes column at a fit without the notes.
  const later: Array<{ cell: Span[]; width: number }> = [
    { cell: conditionCell(lane), width: columns.condition },
    { cell: fit.hasNotes && notes > 0 ? [{ text: notesText(notes) }] : [], width: columns.notes },
    { cell: fit.hasFable && lane.fable > 0 ? [{ text: `Fable ${tokens(lane.fable)}`, dim: true }] : [], width: 0 },
  ]
  const last = later.findLastIndex(({ cell }) => cell.length > 0)
  later.forEach(({ cell, width }, at) => {
    if (at === last) cells.push(cell)
    else if (at < last && width > 0) cells.push([...cell, { text: ' '.repeat(width - widthOf([cell])) }])
  })
  return cells
}

/** The columns of a line: the text of each span and `GAP` for each gap between two cells. */
function widthOf(cells: readonly Span[][]): number {
  return cells.flat().reduce((width, span) => width + span.text.length, 0) + GAP * (cells.length - 1)
}

function textOf(Text: TextTag, span: Span): RenderElement {
  return (
    <Text
      {...(span.color === undefined ? {} : { color: span.color })}
      {...(span.dim === true ? { dimColor: true } : {})}
      {...(span.bold === true ? { weight: 'bold' as const } : {})}
    >
      {span.text}
    </Text>
  )
}

/**
 * The row of the band: the one line of a failed build, or one line per lane in columns, each a plain Button. `shown` is
 * the lane that the open pane shows, which the row marks. Each line takes the widest fit in which each line of the row
 * fits the room behind the label.
 */
export function rowOf(
  $: EngineInterface,
  e: RenderInput<'AbovePrompt'>,
  band: PipelineBand,
  shown: number | undefined,
  onPress: (lane: number) => Promise<void>,
): RenderElement {
  const { Box, Button, Text } = $.ui.resolve(e)
  if ('fault' in band) return <Text color="error">{band.fault}</Text>
  const { lanes } = band
  const room = e.props.bodyColumns - LABEL.length - 1
  const { wider, narrowest } = fitsOf(lanes)
  const columns: Columns = {
    stage: Math.max(...lanes.map(each => each.stage.length)),
    count: Math.max(...lanes.map(each => countOf(each).length)),
    hasTasks: lanes.some(each => each.tasks.total > 0),
    condition: Math.max(...lanes.map(each => widthOf([conditionCell(each)]))),
    notes: Math.max(...lanes.map(each => (each.notes > 0 ? notesText(each.notes).length : 0))),
  }
  const linesAt = (fit: Fit): Line[] =>
    lanes.map(lane => ({ lane: lane.lane, cells: cellsOf(lane, columns, lane.lane === shown, fit) }))
  let lines: Line[] | undefined
  for (const fit of wider) {
    const atFit = linesAt(fit)
    if (atFit.every(line => widthOf(line.cells) <= room)) {
      lines = atFit
      break
    }
  }
  lines ??= linesAt(narrowest)
  return (
    <Box flexDirection="column">
      {lines.map(({ lane, cells }, index) => (
        <Box flexDirection="row">
          {/* The label keeps its width, so a line that is wider than the band wraps below its own cells. */}
          <Box flexShrink={0}>
            <Text dimColor>{index === 0 ? `${LABEL} ` : ' '.repeat(LABEL.length + 1)}</Text>
          </Box>
          <Button plain key={`lane-${lane}`} onPress={() => onPress(lane)}>
            {cells.flatMap((cell, at) => [
              ...(at === 0 ? [] : [<Text>{' '.repeat(GAP)}</Text>]),
              ...cell.map(span => textOf(Text, span)),
            ])}
          </Button>
        </Box>
      ))}
    </Box>
  )
}

/** The mark of each task state. Three states share `▸` and two share `✓`, so the note of a task tells them apart. */
const TASK_MARK: Record<PipelineTask['state'], Span> = {
  approved: { text: '✓', color: 'success' },
  complete: { text: '✓', color: 'success' },
  dropped: { text: '-', dim: true },
  fixes: { text: '▸', color: 'claude' },
  open: { text: '○', dim: true },
  review: { text: '▸', color: 'claude' },
  running: { text: '▸', color: 'claude' },
  waiting: { text: '●', color: 'warning' },
}

function noteOf(task: PipelineTask): string {
  // The state fixes asks for the round after the one that the task holds, which the dispatch of the fix then counts.
  if (task.state === 'fixes') return `needs fix round ${task.round + 1}`
  if (task.state === 'review') return task.round > 0 ? `in review, round ${task.round}` : 'in review'
  if (task.state === 'running') return task.round > 0 ? `fix round ${task.round}` : 'running'
  if (task.state === 'approved' || task.state === 'waiting' || task.state === 'dropped') return task.state
  return ''
}

function waitOf(wait: PipelineWait): string {
  if (wait.kind === 'task') return `Task ${wait.task} waits for a ruling.`
  return (
    `The staffing option ${wait.option} waits for your words. Its estimate is ${tokens(wait.estimate)} tokens on ` +
    `Fable-type models, above the limit of ${tokens(wait.limit)}.`
  )
}

/**
 * A time of the records, to the minute as `stamp` writes it or to the second as `stampToSecond` writes the start of a
 * run, drawn to the minute: `21:02Z` on the UTC day of `read`, and `12-06 21:02Z` on another.
 */
function timeText(at: string, read: string): string {
  const time = `${at.slice(11, 16)}Z`
  return at.slice(0, 10) === read.slice(0, 10) ? time : `${at.slice(5, 10)} ${time}`
}

/**
 * The body of the lane pane: the fault line of a failed build alone, or a head with the lane and its condition, the
 * sections, which scroll between the head and the foot, and a foot with the time of the read. Where `lanes`, the lanes
 * of the row, holds two lanes or more, the head holds a tab per lane in place of the name of the lane, and `onTab`
 * takes the press on a tab.
 */
export function paneOf(
  $: EngineInterface,
  e: RenderInput<'Pane'>,
  pane: PipelinePane,
  lanes: readonly PipelineLane[],
  onTab: (lane: number) => Promise<void>,
): RenderElement {
  const { Box, Button, Text } = $.ui.resolve(e)
  if ('fault' in pane) return <Text color="error">{pane.fault}</Text>

  const firstLine =
    lanes.length < 2 ? (
      <Text weight="bold">{`${numberText(pane.lane)} ${pane.name}`}</Text>
    ) : (
      <Box flexDirection="row" flexWrap="wrap" columnGap={GAP}>
        {lanes.map((lane, index) => (
          <Button
            plain
            key={`tab-${lane.lane}`}
            // The engine refuses a hotkey of two characters, so a tab past the ninth holds none.
            {...(index < 9 ? { hotkey: String(index + 1) } : {})}
            onPress={() => onTab(lane.lane)}
          >
            <Text {...(lane.lane === pane.lane ? { weight: 'bold' as const } : { dimColor: true })}>
              {`${numberText(lane.lane)} ${lane.name}`}
            </Text>
          </Button>
        ))}
      </Box>
    )

  const head = (title: string, aside?: string): RenderElement => (
    <Box flexDirection="row" justifyContent="space-between" marginTop={1}>
      <Text weight="bold">{title}</Text>
      {aside === undefined ? null : <Text dimColor>{aside}</Text>}
    </Box>
  )

  /** A row of a list: its mark in a column of `width` cells, its text, and a dim note at the right end. */
  const row = (mark: Span | Span[], width: number, text: RenderElement, note?: string): RenderElement => (
    <Box flexDirection="row" columnGap={1}>
      <Box width={width} flexShrink={0} flexDirection="row">
        {(Array.isArray(mark) ? mark : [mark]).map(span => textOf(Text, span))}
      </Box>
      <Box flexGrow={1} flexShrink={1}>
        {text}
      </Box>
      {note === undefined || note === '' ? null : (
        <Box flexShrink={0}>
          <Text dimColor>{note}</Text>
        </Box>
      )}
    </Box>
  )

  const useRow = (label: string, count: number, rest?: RenderElement): RenderElement => (
    <Box flexDirection="row" columnGap={2}>
      <Text>{label.padEnd(11)}</Text>
      <Text weight="bold">{tokens(count).padStart(5)}</Text>
      {rest ?? null}
    </Box>
  )

  const hasFailed = pane.failed.length > 0
  const frame =
    !hasFailed && pane.waiting.length === 0 ? null : (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor={hasFailed ? 'error' : 'warning'}
        paddingX={1}
        marginTop={1}
      >
        {pane.failed.map(check =>
          row(
            { text: '✗', color: 'error' },
            1,
            <Text>{`The check ${checkText(check)} failed at the stage ${pane.stage}.`}</Text>,
          ),
        )}
        {pane.waiting.map(wait => row({ text: '●', color: 'warning' }, 1, <Text>{waitOf(wait)}</Text>))}
      </Box>
    )

  // A stage that the list of its kind lacks gets no bar, since its index of -1 would count a negative width of cells, and
  // the draw would throw.
  const at = pane.stages.indexOf(pane.stage)
  const then = pane.stages[at + 1]
  const stage =
    at === -1 ? (
      <Text weight="bold">{pane.stage}</Text>
    ) : (
      // The bar keeps its width, and the two names wrap behind it where the pane is narrower than all three.
      <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
        <Box flexDirection="row" flexShrink={0}>
          <Text color="success">{'━'.repeat(at)}</Text>
          <Text color="claude">●</Text>
          <Text dimColor>{'━'.repeat(pane.stages.length - at - 1)}</Text>
        </Box>
        <Text weight="bold">{pane.stage}</Text>
        {then === undefined ? null : <Text dimColor>{`then ${then}`}</Text>}
      </Box>
    )

  const { closed, total } = pane.tasks
  const tasks =
    total === 0 ? (
      <Text dimColor>None yet. The plan of the lane adds them.</Text>
    ) : (
      pane.taskRows.map(task =>
        row(
          [{ text: `${String(task.id).padStart(2)} `, dim: true }, TASK_MARK[task.state]],
          4,
          <Text wrap="truncate-end" {...(isTaskClosed(task.state) ? { dimColor: true } : {})}>
            {task.title}
          </Text>,
          noteOf(task),
        ),
      )
    )

  const inFlight = startedOf(pane.runs).length
  const runs = pane.runs.map(run => {
    const model = run.model.replace(/^claude-/, '')
    const since = run.since === undefined ? run.state : `since ${timeText(run.since, pane.at)}`
    return (
      // The note goes below the run, with the indent of the text of the run, where the pane is narrower than both.
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {textOf(Text, run.state === 'prepared' ? TASK_MARK.open : TASK_MARK.running)}
        <Box flexGrow={1}>
          <Text>{runOf(run)}</Text>
        </Box>
        <Box paddingLeft={2}>
          <Text dimColor>{`${run.role} · ${model} · ${since}`}</Text>
        </Box>
      </Box>
    )
  })

  const idWidth = Math.max(...pane.items.map(item => item.id.length))
  const labelWidth = Math.max(...pane.eye.map(entry => entry.label.length))

  const { fable } = pane
  const { limit } = pane.use
  // From 80 percent of the limit, compared in whole numbers so that no rounded share moves the bound.
  const fableColor: Color = fable > limit ? 'error' : fable * 5 >= limit * 4 ? 'warning' : 'success'
  const fableRest =
    limit > 0 ? (
      <Box flexDirection="row" columnGap={1}>
        {/* The bar is one child of the row, since the gap of the row would split its two spans. */}
        <Box flexDirection="row" flexShrink={0}>
          {bar(fable, limit, fableColor).map(span => textOf(Text, span))}
        </Box>
        <Text dimColor>{`of ${tokens(limit)}`}</Text>
      </Box>
    ) : (
      <Text dimColor>limit 0</Text>
    )

  return (
    <Box flexDirection="column" paddingX={1} width={Math.min(e.props.bodyColumns, PANE_COLUMNS)}>
      {firstLine}
      {/* The condition goes to a line of its own where it does not fit beside the names, and its chips wrap there. */}
      <Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" columnGap={2}>
        <Text dimColor wrap="truncate-end">
          {`${pane.code} · ${pane.project} · ${pane.kind} lane`}
        </Text>
        <Box flexDirection="row" flexWrap="wrap" columnGap={GAP}>
          {conditionOf(pane).map(chip => textOf(Text, chip))}
        </Box>
      </Box>
      <Box overflowY="scroll" flexDirection="column">
        {frame}

        {at === -1 ? head('Stage') : head('Stage', `${at + 1} of ${pane.stages.length}`)}
        {stage}
        <Box flexDirection="row" columnGap={1}>
          <Text dimColor>next</Text>
          <Box flexShrink={1}>
            <Text>{pane.next}</Text>
          </Box>
        </Box>

        {head('Tasks', total === 0 ? undefined : `${closed} of ${total} closed`)}
        {tasks}

        {pane.runs.length === 0 ? null : head('Runs', inFlight === 0 ? undefined : `${inFlight} in flight`)}
        {runs}

        {pane.inbox.length === 0 ? null : head('Inbox', `${pane.inbox.length} new`)}
        {pane.inbox.map(note => (
          <Text>
            <Text dimColor>{`${note.from}  `}</Text>
            {note.text}
          </Text>
        ))}

        {pane.items.length === 0 ? null : head('Lane items', `${pane.items.length} open`)}
        {pane.items.map(item => row({ text: item.id, dim: true }, idWidth, <Text>{item.title}</Text>))}

        {head('Use', 'tokens')}
        {useRow('Fable', fable, fableRest)}
        {useRow('Subagents', pane.use.agents)}
        {useRow('Controller', pane.use.controller)}

        {pane.eye.length === 0 ? null : head("For the owner's eye", String(pane.eye.length))}
        {pane.eye.map(entry =>
          row(
            { text: entry.label, color: 'warning' },
            labelWidth,
            <Text>
              {entry.text}
              {entry.at === undefined ? null : <Text dimColor>{` · ${timeText(entry.at, pane.at)}`}</Text>}
            </Text>,
          ),
        )}
      </Box>
      <Box flexDirection="row" justifyContent="flex-end" marginTop={1}>
        <Text dimColor>{`as of ${timeText(pane.at, pane.at)}`}</Text>
      </Box>
    </Box>
  )
}
