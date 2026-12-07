/** A gate, a scan, a seat or the setup whose newest run at the stage of the lane is no pass. */
export type PipelineCheck = { kind: 'gate' | 'scan' | 'seat' | 'setup'; name: string }
/** What a lane waits for: the owner's words for a staffing option above the Fable limit, or a ruling for a task. */
export type PipelineWait =
  | { kind: 'staffing'; option: string; estimate: number; limit: number }
  | { kind: 'task'; task: number }
/** A run of a role agent that has not ended. `since` is the time of its start as the records hold it. */
export type PipelineRun = {
  purpose: string
  task?: number
  role: string
  model: string
  state: 'prepared' | 'starting' | 'started'
  since?: string
}
/** One lane of the row. `lane` gives the Button of its line the key `lane-<lane>`. */
export type PipelineLane = {
  lane: number
  name: string
  stage: string
  /** The count of the tasks, and of those that are complete or dropped. */
  tasks: { closed: number; total: number }
  failed: PipelineCheck[]
  waiting: PipelineWait[]
  runs: PipelineRun[]
  /** The count of the inbox notes that the lane has not seen. */
  notes: number
  /** The tokens of the role agents of the lane on Fable-type models. */
  fable: number
}
/** The row: its lanes in the order of the lane numbers, or the one line of a failed build. */
export type PipelineBand = { lanes: PipelineLane[] } | { fault: string }
/** The pane of the lane that was pressed last: the lane, the title, which the body shows first, and its lines. */
export type PipelinePane = { lane: number; title: string; lines: string[] }

declare module 'claude-code' {
  interface PluginState {
    pipeline: { band: PipelineBand | null; pane: PipelinePane }
  }
}
