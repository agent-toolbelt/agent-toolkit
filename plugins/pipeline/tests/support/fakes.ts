import type { AgentStatus } from 'claude-code'
import type { Clock, Files, Host, Ports, Ran, Session, Store } from '../../hooks/core/ports'

type Entry = { kind: 'file' | 'folder'; text: string; modified: number }

/** What a `git` or a `bash` call answers: a fixed answer, or one made from the call's arguments. */
export type Script = Ran | ((argv: readonly string[], cwd?: string) => Ran)

const DONE: Ran = { exitCode: 0, stdout: '', stderr: '' }

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/')) || '/'
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * One world in memory with the five ports over it. Its files carry the time of the fake clock at their last write, and
 * its folders the time of the last entry added, moved or removed in them. Its host runs `mkdir`, `mv`, `rm`, `rmdir`
 * and `sleep` against the files and the clock and answers `git` and `bash` from the scripts that a test sets. It
 * answers `realpath` from a script as well, and else with each path itself where it exists, since the world holds no
 * symbolic links. Its session answers `sessionModel` as the model of the main loop.
 */
export class World {
  now: number
  cwd = '/'
  sessionId = 'session-1'
  sessionModel = 'opus'
  process = 'process-1'
  /** The agents that the engine lists, by id and status, none where a test names none. */
  readonly agents: Array<{ id: string; status: AgentStatus }> = []
  /**
   * The panes that the plugin opened, in the order of their first open, as the engine records them. `isShown: false`
   * marks a pane that stands behind another pane.
   */
  readonly panes: Array<{ id: string; title?: string; isShown?: false }> = []
  /** Each call of `ui.open` in its order, which tells a second open of a pane from none, as `panes` cannot. */
  readonly opened: Array<{ id: string; title?: string; focus?: true }> = []
  /** The text of each call of `ui.log` in its order. */
  readonly logged: string[] = []

  readonly clock: Clock
  readonly files: Files
  readonly host: Host
  readonly session: Session
  readonly store: Store

  private readonly entries = new Map<string, Entry>([['/', { kind: 'folder', text: '', modified: 0 }]])
  private readonly values = new Map<string, unknown>()
  private readonly scripts: Array<{ lead: readonly string[]; script: Script }> = []

  constructor(now = 0) {
    this.now = now

    this.clock = {
      now: async () => this.now,
      sleep: async ms => {
        this.now += ms
      },
    }

    this.files = {
      exists: async path => this.entries.has(this.absolute(path)),
      list: async path => this.childrenOf(this.absolute(path)).map(nameOf),
      modified: async path => this.entryAt(this.absolute(path)).modified,
      read: async path => {
        const entry = this.entryAt(this.absolute(path))
        if (entry.kind === 'folder') throw new Error(`EISDIR: ${path}`)
        return entry.text
      },
      write: async (path, text) => {
        const at = this.absolute(path)
        if (this.entries.get(at)?.kind === 'folder') throw new Error(`EISDIR: ${path}`)
        this.makeFolders(parentOf(at))
        const isNew = !this.entries.has(at)
        this.entries.set(at, { kind: 'file', text, modified: this.now })
        if (isNew) this.touch(at)
      },
    }

    this.host = { run: async (argv, cwd) => this.run(argv, cwd) }
    this.session = { model: async () => this.sessionModel }

    // The engine's store answers a copy through JSON, so a caller that changes what it read changes nothing stored.
    const copy = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))
    this.store = {
      get: async key => copy(this.values.get(key)),
      set: async (key, value) => {
        this.values.set(key, copy(value))
      },
      delete: async key => {
        this.values.delete(key)
      },
      keys: async () => [...this.values.keys()],
    }
  }

  /** The ports over this world, as the adapter builds them over `$`. */
  ports(pluginRoot = '/plugin'): Ports {
    const { clock, files, host, process, session, store } = this
    return { clock, files, host, process, session, store, pluginRoot }
  }

  /** Puts a file with its missing folders, as written at `modified`. */
  put(path: string, text: string, modified = this.now): void {
    const at = this.absolute(path)
    this.makeFolders(parentOf(at))
    this.entries.set(at, { kind: 'file', text, modified })
    this.touch(at)
  }

  /** Puts a folder with its missing parents, as made at `modified`. */
  folder(path: string, modified = this.now): void {
    const at = this.absolute(path)
    this.makeFolders(at)
    this.entries.set(at, { kind: 'folder', text: '', modified })
  }

  /**
   * Sets what a `git` or a `bash` call answers whose arguments start with `lead`, as `['git', '-C', '/repo', 'commit']`
   * does.
   */
  script(lead: readonly string[], script: Script): void {
    this.scripts.push({ lead, script })
  }

  stat(path: string): { kind: 'file' | 'folder'; size: number; modified: number } | undefined {
    const entry = this.entries.get(this.absolute(path))
    return entry === undefined ? undefined : { kind: entry.kind, size: entry.text.length, modified: entry.modified }
  }

  // The module passes absolute paths, and $.fs would resolve a relative one against the session's directory, so a
  // relative path with no cwd of a host command is a fault of the caller.
  private absolute(path: string, cwd?: string): string {
    const at = path.startsWith('/') ? path : cwd === undefined ? undefined : `${cwd}/${path}`
    if (at === undefined) throw new Error(`The world takes absolute paths alone: ${path}`)
    return at.length > 1 && at.endsWith('/') ? at.slice(0, -1) : at
  }

  private entryAt(path: string): Entry {
    const entry = this.entries.get(path)
    if (entry === undefined) throw new Error(`ENOENT: ${path}`)
    return entry
  }

  private childrenOf(path: string): string[] {
    return [...this.entries.keys()].filter(key => key !== '/' && parentOf(key) === path).sort()
  }

  private makeFolders(path: string): void {
    if (this.entries.has(path)) {
      if (this.entries.get(path)?.kind !== 'folder') throw new Error(`ENOTDIR: ${path}`)
      return
    }
    this.makeFolders(parentOf(path))
    this.entries.set(path, { kind: 'folder', text: '', modified: this.now })
    this.touch(path)
  }

  // The lock reads the age of a folder, so a folder's time moves as it does on Linux.
  private touch(path: string): void {
    const parent = path === '/' ? undefined : this.entries.get(parentOf(path))
    if (parent !== undefined) parent.modified = this.now
  }

  private run(argv: readonly string[], cwd?: string): Ran {
    const [command = '', ...rest] = argv
    if (command === 'git' || command === 'bash') return this.scripted(argv, cwd)
    if (command === 'realpath') return this.realpath(argv, cwd)
    if (command === 'sleep') {
      const seconds = Number(rest[0])
      if (rest.length !== 1 || !Number.isFinite(seconds)) throw new Error(`The fake sleep takes seconds: ${rest}`)
      this.now += Math.round(seconds * 1000)
      return DONE
    }

    const flags = rest.filter(arg => arg.startsWith('-')).join('')
    const paths = rest.filter(arg => !arg.startsWith('-')).map(path => this.absolute(path, cwd))
    switch (command) {
      case 'mkdir':
        return this.each(paths, path => this.mkdir(path, flags.includes('p')))
      case 'mv':
        return this.mv(paths)
      case 'rm':
        return this.each(paths, path => this.rm(path, flags.includes('r'), flags.includes('f')))
      case 'rmdir':
        return this.each(paths, path => this.rmdir(path))
      default:
        throw new Error(`The fake host has no command ${command}.`)
    }
  }

  private scriptOf(argv: readonly string[]): Script | undefined {
    let found: Script | undefined
    let length = -1
    for (const { lead, script } of this.scripts) {
      if (lead.length > length && lead.every((arg, index) => argv[index] === arg)) {
        found = script
        length = lead.length
      }
    }
    return found
  }

  private scripted(argv: readonly string[], cwd?: string): Ran {
    const found = this.scriptOf(argv)
    if (found === undefined) return DONE
    return typeof found === 'function' ? found(argv, cwd) : found
  }

  private realpath(argv: readonly string[], cwd?: string): Ran {
    if (this.scriptOf(argv) !== undefined) return this.scripted(argv, cwd)
    const paths = argv.slice(1).map(path => this.absolute(path, cwd))
    const missing = paths.find(path => !this.entries.has(path))
    if (missing !== undefined) {
      return { exitCode: 1, stdout: '', stderr: `realpath: ${missing}: No such file or directory\n` }
    }
    return { exitCode: 0, stdout: paths.map(path => `${path}\n`).join(''), stderr: '' }
  }

  private each(paths: readonly string[], work: (path: string) => string | undefined): Ran {
    const errors = paths.map(work).filter(error => error !== undefined)
    return errors.length === 0 ? DONE : { exitCode: 1, stdout: '', stderr: `${errors.join('\n')}\n` }
  }

  private mkdir(path: string, isParents: boolean): string | undefined {
    const entry = this.entries.get(path)
    if (entry !== undefined) {
      return isParents && entry.kind === 'folder' ? undefined : `mkdir: cannot create directory '${path}': File exists`
    }
    if (!isParents && this.entries.get(parentOf(path))?.kind !== 'folder') {
      return `mkdir: cannot create directory '${path}': No such file or directory`
    }
    this.makeFolders(path)
    return undefined
  }

  private mv(paths: readonly string[]): Ran {
    const [from, to] = paths
    if (from === undefined || to === undefined || paths.length !== 2) throw new Error('The fake mv takes two paths.')
    if (!this.entries.has(from)) return { exitCode: 1, stdout: '', stderr: `mv: cannot stat '${from}': No such file\n` }

    const target = this.entries.get(to)?.kind === 'folder' ? `${to}/${nameOf(from)}` : to
    if (this.entries.get(parentOf(target))?.kind !== 'folder') {
      return { exitCode: 1, stdout: '', stderr: `mv: cannot move '${from}' to '${target}': No such directory\n` }
    }
    for (const [key, entry] of [...this.entries]) {
      if (key === from || key.startsWith(`${from}/`)) {
        this.entries.delete(key)
        this.entries.set(`${target}${key.slice(from.length)}`, entry)
      }
    }
    this.touch(from)
    this.touch(target)
    return DONE
  }

  private rm(path: string, isRecursive: boolean, isForced: boolean): string | undefined {
    const entry = this.entries.get(path)
    if (entry === undefined) return isForced ? undefined : `rm: cannot remove '${path}': No such file or directory`
    if (entry.kind === 'folder' && !isRecursive) return `rm: cannot remove '${path}': Is a directory`
    for (const key of [...this.entries.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) this.entries.delete(key)
    }
    this.touch(path)
    return undefined
  }

  private rmdir(path: string): string | undefined {
    const entry = this.entries.get(path)
    if (entry === undefined) return `rmdir: failed to remove '${path}': No such file or directory`
    if (entry.kind !== 'folder') return `rmdir: failed to remove '${path}': Not a directory`
    if (this.childrenOf(path).length > 0) return `rmdir: failed to remove '${path}': Directory not empty`
    this.entries.delete(path)
    this.touch(path)
    return undefined
  }
}
