/** One lane line of the row. `lane` gives the Button of the line its key, `lane-<lane>`. */
export type PipelineBandLane = { lane: number; text: string }
/** The row: its head line and its lane lines in the order of the lane numbers, or the one line of a failed build. */
export type PipelineBand = { head: string; lanes: PipelineBandLane[] } | { fault: string }
/** The pane of the lane that was pressed last: the lane, the title, which the body shows first, and its lines. */
export type PipelinePane = { lane: number; title: string; lines: string[] }

declare module 'claude-code' {
  interface PluginState {
    pipeline: { band: PipelineBand | null; pane: PipelinePane }
  }
}
