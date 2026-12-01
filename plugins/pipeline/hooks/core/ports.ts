export interface Clock {
  now(): Promise<number>
  sleep(ms: number): Promise<void>
}

export interface Files {
  exists(path: string): Promise<boolean>
  /** The entry names in order, `[]` for a folder that is absent. */
  list(path: string): Promise<string[]>
  /** Milliseconds since the epoch, of a file or a folder. */
  modified(path: string): Promise<number>
  read(path: string): Promise<string>
  write(path: string, text: string): Promise<void>
}

export type Ran = { exitCode: number; stdout: string; stderr: string }

export interface Host {
  run(argv: readonly string[], cwd?: string): Promise<Ran>
}

export interface Session {
  /** The model of the main loop, as `/model` shows it. */
  model(): Promise<string>
}

export interface Store {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
  keys(): Promise<string[]>
}

export type Ports = {
  clock: Clock
  files: Files
  host: Host
  /** The token of the process, which a lease of a lane names and which the temporary file of a write carries. */
  process: string
  session: Session
  store: Store
  pluginRoot: string
}

export type Call = { sessionId: string; cwd: string; agentId?: string }

export type Input = Record<string, unknown>
