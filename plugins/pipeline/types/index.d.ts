/** A gate, a scan, a seat or the setup whose newest run at the stage of the lane is no pass. */
export type PipelineCheck = { kind: 'gate' | 'scan' | 'seat' | 'setup'; name: string }
/** What a lane waits for: the owner's words for a staffing option, or a ruling for a task. */
export type PipelineWait =
  | { kind: 'staffing'; option: string }
  | { kind: 'task'; task: number }
/** A run of a role agent that has not ended. `since` is the time of its start as the records hold it. */
export type PipelineRun = {
  purpose: string
  task?: number
  /** The number that ends the reference of the run, as 2 of `012/-/simplify-angle/2`. */
  n: number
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
}
/** The row: its lanes in the order of the lane numbers, or the one line of a failed build. */
export type PipelineBand = { lanes: PipelineLane[] } | { fault: string }

export type PipelineTask = {
  id: number
  title: string
  state: 'approved' | 'complete' | 'dropped' | 'fixes' | 'open' | 'review' | 'running' | 'waiting'
  round: number
}
export type PipelineNote = { from: string; text: string }
/** A ruling for the owner's eye under its id, or a marked journal line under its event with its time. */
export type PipelineEye = { label: string; text: string; at?: string }
/** The use of one model in a lane: the four token classes and the part of the cache writes for one hour. */
export type PipelineUse = {
  model: string
  in: number
  out: number
  cache_read: number
  cache_write: number
  cache_write_1h: number
}
/** What the pane shows of one lane: the fields of its line in the row and of its sections. */
export type PipelineDetail = PipelineLane & {
  kind: string
  code: string
  project: string
  stages: string[]
  next: string
  taskRows: PipelineTask[]
  inbox: PipelineNote[]
  items: Array<{ id: string; title: string }>
  /** The use of each model, in the order of the model names. */
  use: PipelineUse[]
  eye: PipelineEye[]
  /** The time of the read that built the detail. */
  at: string
}
/** The pane of the lane that was shown last, or the lane and the one line of a failed build. */
export type PipelinePane = PipelineDetail | { lane: number; fault: string }

declare module 'claude-code' {
  interface PluginState {
    pipeline: { band: PipelineBand | null; pane: PipelinePane; process: string }
  }
}
