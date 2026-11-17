import type { Ports } from './ports'
import { readYaml } from './records'

/** A stage of `kit/stages.yaml`. A lane of a kind that `skip` names leaves the stage out. */
export type Stage = { id: string; skill: string; skip?: string[] }

export async function loadStages(ports: Ports): Promise<Stage[]> {
  const path = `${ports.pluginRoot}/kit/stages.yaml`
  const stages = ((await readYaml(ports, path)) as { stages?: unknown } | null | undefined)?.stages
  if (!Array.isArray(stages) || !stages.every(isStage)) throw new Error(`The file ${path} holds no list of stages.`)
  return stages
}

export function stagesOf(stages: readonly Stage[], kind: string): Stage[] {
  return stages.filter(stage => !stage.skip?.includes(kind))
}

/** The stages as the answers of the tools print them. */
export function stageList(stages: readonly Stage[]): Array<{ id: string; skill: string }> {
  return stages.map(({ id, skill }) => ({ id, skill }))
}

export function needsReason(stages: readonly Stage[], kind: string, from: string, to: string): boolean {
  const ids = stagesOf(stages, kind).map(stage => stage.id)
  const at = ids.indexOf(from)
  return at === -1 || ids[at + 1] !== to
}

function isStage(value: unknown): value is Stage {
  if (typeof value !== 'object' || value === null) return false
  const { id, skill, skip } = value as Record<string, unknown>
  const isSkip = skip === undefined || (Array.isArray(skip) && skip.every(kind => typeof kind === 'string'))
  return typeof id === 'string' && typeof skill === 'string' && isSkip
}
