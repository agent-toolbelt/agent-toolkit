import type { Color, EngineInterface, RenderElement, RenderInput } from 'claude-code'
import type { PipelineBand, PipelineLane, PipelinePane, PipelineRun } from '../types'
import { numberText } from './core/records'

const LABEL = 'pipeline'
const GAP = 3
const BAR = 10
/** The widest name column of the row. A longer name is cut. */
const NAME = 28

/** A run of text of one style, the unit that the row is set from. */
type Span = { text: string; color?: Color; dim?: boolean; bold?: boolean }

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

/** The spans of a bar of `BAR` cells with the share `done` of `total` filled. */
function bar(done: number, total: number): Span[] {
  const filled = total <= 0 ? 0 : Math.min(BAR, Math.round((done / total) * BAR))
  return [
    { text: '━'.repeat(filled), color: 'success' },
    { text: '━'.repeat(BAR - filled), dim: true },
  ]
}

function countOf(lane: PipelineLane): string {
  return `${lane.tasks.closed}/${lane.tasks.total}`
}

function runOf(run: PipelineRun): string {
  return run.task === undefined ? run.purpose : `${run.purpose} ${run.task}`
}

/** What a lane needs or does now, the loudest first: the failed checks, what waits, the runs that started. */
function conditionOf(lane: PipelineLane): Span[] {
  const chips: Span[] = []
  const [check, ...more] = lane.failed
  if (check !== undefined) {
    const name = check.kind === check.name ? check.kind : `${check.kind} ${check.name}`
    const text = more.length > 0 ? `${lane.failed.length} checks` : name
    chips.push({ text: `✗ ${text} failed`, color: 'error' })
  }
  if (lane.waiting.length > 0) {
    chips.push({ text: lane.waiting.length === 1 ? '● waiting' : `● ${lane.waiting.length} waiting`, color: 'warning' })
  }
  const started = lane.runs.filter(run => run.state !== 'prepared')
  const [run] = started
  if (run !== undefined) {
    chips.push({ text: `▸ ${started.length > 1 ? `${started.length} runs` : runOf(run)}`, color: 'claude' })
  }
  return chips
}

/**
 * The cells of the line of `lane` in the row, in their order. The first three are as wide for each lane of the row, so
 * the lines stand in columns, and each later cell is left out where the lane has nothing to say in it.
 */
function cellsOf(lane: PipelineLane, lanes: readonly PipelineLane[], isShown: boolean): Span[][] {
  const nameWidth = Math.min(NAME, Math.max(...lanes.map(each => each.name.length)))
  const stageWidth = Math.max(...lanes.map(each => each.stage.length))
  const countWidth = Math.max(...lanes.map(each => countOf(each).length))
  const cells: Span[][] = [
    [
      { text: isShown ? '› ' : '  ', bold: true },
      { text: numberText(lane.lane), bold: true },
      { text: ` ${clip(lane.name, nameWidth)}` },
    ],
    [{ text: lane.stage.padEnd(stageWidth) }],
  ]
  if (lanes.some(each => each.tasks.total > 0)) {
    const { closed, total } = lane.tasks
    if (total === 0) cells.push([{ text: ' '.repeat(BAR + 1 + countWidth) }])
    else cells.push([...bar(closed, total), { text: ' ' }, { text: countOf(lane).padEnd(countWidth) }])
  }
  cells.push(...conditionOf(lane).map(chip => [chip]))
  const { notes } = lane
  if (notes > 0) cells.push([{ text: `${notes} new ${notes === 1 ? 'note' : 'notes'}` }])
  if (lane.fable > 0) cells.push([{ text: `Fable ${tokens(lane.fable)}`, dim: true }])
  return cells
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
 * the lane that the open pane shows, which the row marks.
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
  return (
    <Box flexDirection="column">
      {lanes.map((lane, index) => (
        <Box flexDirection="row">
          {/* The label keeps its width, so a line that is wider than the band wraps below its own cells. */}
          <Box flexShrink={0}>
            <Text dimColor>{index === 0 ? `${LABEL} ` : ' '.repeat(LABEL.length + 1)}</Text>
          </Box>
          <Button plain key={`lane-${lane.lane}`} onPress={() => onPress(lane.lane)}>
            {cellsOf(lane, lanes, lane.lane === shown).flatMap((cell, at) => [
              ...(at === 0 ? [] : [<Text>{' '.repeat(GAP)}</Text>]),
              ...cell.map(span => textOf(Text, span)),
            ])}
          </Button>
        </Box>
      ))}
    </Box>
  )
}

/** The body of the lane pane: the title line and under it one line of text per line of the detail. */
export function paneOf($: EngineInterface, e: RenderInput<'Pane'>, pane: PipelinePane): RenderElement {
  const { Box, Text } = $.ui.resolve(e)
  return (
    <Box flexDirection="column">
      <Text>{pane.title}</Text>
      {pane.lines.map(line => (
        <Text>{line}</Text>
      ))}
    </Box>
  )
}
