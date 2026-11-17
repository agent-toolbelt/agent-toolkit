import type { Call, Input, Ports } from './ports'

export type ToolDef = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  isForRoleAgents: boolean
  run(ports: Ports, call: Call, input: Input): Promise<string>
}

export const TOOLS: ToolDef[] = []
