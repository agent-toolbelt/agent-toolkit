import type { EngineInterface, Register, ToolCallInput, ToolCallResult } from 'claude-code'
import type { Call, Input, Ports } from './core/ports'
import { Refusal } from './core/refusal'
import { faultOf } from './core/schema'
import { TOOLS, type ToolDef } from './core/tools'

const RESERVED = new Set(['agentId', 'consent', 'requestMeta', 'tool', 'tool_use_id'])

// Two calls of a session that write the same record must not interleave, so each tool run waits for the one before.
let queue: Promise<unknown> = Promise.resolve()

function inQueue<T>(work: () => Promise<T>): Promise<T> {
  const done = queue.then(work)
  queue = done.catch(() => undefined)
  return done
}

function portsOf($: EngineInterface): Ports {
  return {
    clock: {
      now: () => $.clock.now(),
      // A wait on $.clock counts against the ten seconds of a hook, and a wait on a process does not.
      sleep: async ms => {
        const slept = await $.process.run(['sleep', String(ms / 1000)])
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
    store: {
      get: key => $.store.get(key),
      set: (key, value) => $.store.set(key, value),
      delete: key => $.store.delete(key),
      keys: () => $.store.keys(),
    },
    pluginRoot: $.plugin.root,
  }
}

function denial(reason: string, nextStep: string): ToolCallResult {
  return { deny: new Refusal(reason, nextStep).message }
}

async function answer($: EngineInterface, e: ToolCallInput, tool: ToolDef): Promise<ToolCallResult> {
  if (e.agentId !== undefined && !tool.isForRoleAgents) {
    return denial(
      `The tool ${tool.name} is for the main loop, and a role agent may not call it.`,
      'Hand the step to the controller in your report.',
    )
  }

  const input: Input = Object.fromEntries(Object.entries(e).filter(([key]) => !RESERVED.has(key)))
  const fault = faultOf(tool.inputSchema, input)
  if (fault !== undefined) return denial(fault, `Call ${tool.name} again with an input that its schema allows.`)

  const call: Call = { sessionId: await $.session.id(), cwd: await $.session.cwd() }
  if (e.agentId !== undefined) call.agentId = e.agentId

  try {
    return { result: await inQueue(() => tool.run(portsOf($), call, input)) }
  } catch (error) {
    if (error instanceof Refusal) return { deny: error.message }
    throw error
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    for (const tool of TOOLS) {
      await $.tool.register({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        isDeferred: false,
      })
    }
    return next(e)
  })

  for (const tool of TOOLS) {
    // The engine skips a hook that fails and lets the call go on unchecked, so the handler refuses in its place.
    on('tool.call', { tool: `mcp__pipeline__${tool.name}` }, ($, e) => answer($, e, tool)).catch(($, e, next) =>
      next.called
        ? next(e)
        : denial(`The tool ${tool.name} failed (${next.error.message ?? next.error.kind}).`, 'Report the fault.'),
    )
  }
}
