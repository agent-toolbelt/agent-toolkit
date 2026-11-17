import type { Call, Input, Ports } from './ports'
import { initProject } from './project'

export type ToolDef = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  isForRoleAgents: boolean
  run(ports: Ports, call: Call, input: Input): Promise<string>
}

const STRINGS = { type: 'array', items: { type: 'string' } }

export const TOOLS: ToolDef[] = [
  {
    name: 'project_init',
    description:
      'Sets up the records of a project under pipeline/ of its product repository: project.yaml from the input, a ' +
      'stub of constraints.md when it is absent and the ignore rule for scratch/. Commits them, maps the product ' +
      'repository and each code repository to the project, and answers the paths. The skill pipeline:init calls it.',
    inputSchema: {
      type: 'object',
      properties: {
        product: {
          type: 'string',
          description: 'The absolute path of the product repository, which holds the records.',
        },
        code: {
          type: 'array',
          description: 'One entry per code repository.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              path: { type: 'string', description: 'The absolute path.' },
              branch: { type: 'string', description: 'The default branch.' },
              sources: { ...STRINGS, description: 'The source folders.' },
              chunks: { ...STRINGS, description: 'The folders that a simplify round reviews as one chunk each.' },
            },
            required: ['name', 'path', 'branch', 'sources', 'chunks'],
          },
        },
        gates: {
          type: 'object',
          properties: { full: { type: 'string', description: 'The command of the full gate.' } },
          required: ['full'],
        },
        landing: {
          type: 'object',
          properties: { merge: { type: 'string' }, push: { type: 'string' } },
          required: ['merge', 'push'],
        },
        seats: {
          type: 'object',
          properties: { route: { type: 'string' }, effort: { type: 'string' } },
          required: ['route', 'effort'],
        },
        staffing: { type: 'object', description: 'The staffing block, in the form of kit/project.yaml of the plugin.' },
        first_lane: {
          type: 'integer',
          description:
            'The number of the first lane. Without it a later call keeps the number in project.yaml, and a first ' +
            'call takes 1.',
        },
      },
      required: ['product', 'code', 'gates', 'landing', 'seats', 'staffing'],
    },
    isForRoleAgents: false,
    run: initProject,
  },
]
