import type { On } from 'claude-code'
import type { World } from './fakes'

type Answer<T> = { value: T; deny?: undefined } | { deny: string; value?: undefined }

// A fault of the world answers a deny, which the module's call on $ meets as a rejection, as it meets a real failure.
async function settle<T>(work: () => Promise<T> | T): Promise<Answer<T>> {
  try {
    return { value: await work() }
  } catch (error) {
    return { deny: error instanceof Error ? error.message : String(error) }
  }
}

function found(world: World, path: string): { kind: 'file' | 'dir'; size: number; mtimeMs: number; isLink: false } {
  const stat = world.stat(path)
  if (stat === undefined) throw new Error(`ENOENT: ${path}`)
  return { kind: stat.kind === 'folder' ? 'dir' : 'file', size: stat.size, mtimeMs: stat.modified, isLink: false }
}

/**
 * Answers the calls of the pipeline module on `$` from `world`, standing where the engine stands beneath the plugin:
 * `agent.list`, `clock.*`, `command.register`, `fs.*`, `process.run`, `session.*`, `store.*`, `tool.register`,
 * `ui.close`, `ui.log`, `ui.open` and `ui.panes`.
 */
export function beneath(on: On, world: World): void {
  // The module reads the id and the status of an agent alone, so the other fields hold fixed values.
  on('agent.list', () => ({
    value: world.agents.map(agent => ({
      id: agent.id,
      description: agent.id,
      type: 'general-purpose',
      status: agent.status,
      kind: 'local_agent',
      taskStatus: 'completed',
      label: agent.id,
      startTime: 0,
      cwd: world.cwd,
      tokenCount: 0,
      tokenSamples: [],
      hasRow: false,
    })),
  }))

  on('clock.now', () => settle(() => world.clock.now()))
  on('clock.sleep', (_, e) => settle(() => world.clock.sleep(e.ms)))

  on('command.register', (_, e) => ({ value: { command: e.name } }))

  on('fs.exists', (_, e) => settle(() => world.files.exists(e.path)))
  on('fs.list', (_, e) =>
    settle(async () => {
      if (found(world, e.path).kind !== 'dir') throw new Error(`ENOTDIR: ${e.path}`)
      const folder = e.path.replace(/\/$/, '')
      return (await world.files.list(e.path)).map(name => {
        const entry = found(world, `${folder}/${name}`)
        // The engine's listing reads the size and the time of a file alone, and $.fs.stat answers a folder's.
        return entry.kind === 'dir' ? { ...entry, name, size: 0, mtimeMs: 0 } : { ...entry, name }
      })
    }),
  )
  on('fs.read', (_, e) =>
    settle(() => {
      if (e.as === 'bytes') throw new Error(`The world holds text alone: ${e.path}`)
      return world.files.read(e.path)
    }),
  )
  on('fs.stat', (_, e) => settle(() => found(world, e.path)))
  on('fs.write', (_, e) => settle(() => world.files.write(e.path, e.text)))

  on('process.run', (_, e) =>
    settle(async () => ({
      ...(await world.host.run(e.argv, e.init?.cwd)),
      isStdoutTruncated: false,
      isStderrTruncated: false,
    })),
  )

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.id', () => ({ value: world.sessionId }))
  on('session.cwd', () => ({ value: world.cwd }))
  on('session.model', () => ({ value: world.sessionModel }))

  on('store.get', (_, e) => settle(() => world.store.get(e.key)))
  on('store.set', (_, e) => settle(() => world.store.set(e.key, e.value)))
  on('store.delete', (_, e) => settle(() => world.store.delete(e.key)))
  on('store.keys', () => settle(() => world.store.keys()))

  on('tool.register', (_, e) => ({ value: { tool: `mcp__pipeline__${e.name}` } }))
  // The test engine answers no pane call beneath a plugin, so the world keeps the record that the engine keeps: one
  // pane per id, which a later open retitles.
  on('ui.open', (_, e) => {
    const { id, title, focus } = e
    world.opened.push({ id, ...(title === undefined ? {} : { title }), ...(focus === undefined ? {} : { focus }) })
    const open = world.panes.find(pane => pane.id === id)
    if (open === undefined) world.panes.push({ id, title })
    else open.title = title
    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({
    value: world.panes.map(pane => ({
      id: pane.id,
      title: pane.title ?? pane.id,
      isShown: pane.isShown ?? true,
      isFocused: false,
      isPlaced: true,
    })),
  }))
  on('ui.close', (_, e) => {
    const index = world.panes.findIndex(pane => pane.id === e.id)
    if (index !== -1) world.panes.splice(index, 1)
    return { value: undefined }
  })
  on('ui.log', (_, e) => {
    world.logged.push(e.text)
    return { value: undefined }
  })
}

/** The props of a mount of the row above the prompt. A test that needs another value spreads it over these. */
export const ROW_PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 12,
  bodyColumns: 115,
  scroll: { offset: 0, bodyRows: 12 },
  view: {},
}
