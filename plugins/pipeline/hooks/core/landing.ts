import type { LaneRef } from './lanes'
import type { Ports } from './ports'
import { numberText } from './records'
import { Refusal } from './refusal'
import { shellWord } from './seats'

/** The stage of kit/stages.yaml at which a lane lands. */
export const LANDING = 'landing'

/** The pull request of a lane in the answers of lane_set and status, with the commands of landing/pull-request.sh. */
export type PullRequest = { url: string; read: string; watch: string }

/** The form of a URL of a pull request that lane_set takes, in words, for a refusal or a tool description. */
export const PULL_REQUEST_FORM = 'URL that starts with https:// and holds neither white space nor a single quote'

/**
 * Refuses a URL that `gh pr view` would read as the name of a branch, as the short form `owner/repo#7` of the records,
 * or whose single quote would end the quotes around it in a gh command that the controller builds.
 */
export function checkPullRequest(url: string): void {
  if (/^https:\/\/[^\s']+$/.test(url)) return
  throw new Refusal(
    `The pull request ${url} is no ${PULL_REQUEST_FORM}, so the gh commands of the landing cannot name it.`,
    'Call again with the URL that gh pr create printed.',
  )
}

/** The pull request that lane.yaml of `lane` names, with its two commands, or undefined for a lane with none. */
export function pullRequestOf(ports: Ports, lane: LaneRef): PullRequest | undefined {
  const url = lane.file.pull_request
  if (url === undefined) return undefined
  const view = `${lane.folder}/scratch/pull-request.view`
  // The controller runs the command in its shell, and a person can edit the URL in lane.yaml after the check of
  // lane_set, so the quoting stands here, where the URL leaves the module.
  const command = (mode: string): string =>
    ['bash', `${ports.pluginRoot}/landing/pull-request.sh`, mode, url, view].map(shellWord).join(' ')
  return { url, read: command('read'), watch: command('watch') }
}

/**
 * The step of `lane` at `stage` where its lane.yaml names a pull request and the stage is LANDING, and undefined
 * otherwise. The module cannot tell an open pull request from a merged one, so the step serves both.
 */
export function pullRequestStep(lane: LaneRef, stage: string): string | undefined {
  const url = lane.file.pull_request
  if (stage !== LANDING || url === undefined) return undefined
  return (
    `The lane ${numberText(lane.number)} lands through the pull request ${url}. Run the command read under ` +
    `pull_request of status, then follow the skill pipeline:closing-out-lanes at the stage ${LANDING}. The lane ` +
    'moves to close-out once the pull request is merged and the full gate passed at its merge commit.'
  )
}
