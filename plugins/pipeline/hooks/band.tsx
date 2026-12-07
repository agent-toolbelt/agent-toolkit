import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'
import type { PipelineBand, PipelinePane } from '../types'

/** The row of the band: the one line of a failed build, or the head line over one plain Button per lane line. */
export function rowOf(
  $: EngineInterface,
  e: RenderInput<'AbovePrompt'>,
  band: PipelineBand,
  onPress: (lane: number) => Promise<void>,
): RenderElement {
  const { Box, Button, Text } = $.ui.resolve(e)
  if ('fault' in band) return <Text>{band.fault}</Text>
  return (
    <Box flexDirection="column">
      <Text>{band.head}</Text>
      {band.lanes.map(line => (
        <Box paddingLeft={2}>
          <Button plain key={`lane-${line.lane}`} onPress={() => onPress(line.lane)}>
            {line.text}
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
