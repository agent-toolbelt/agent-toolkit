import type { LaneRef } from './lanes'
import type { Ports } from './ports'
import { numberText } from './records'
import { Refusal } from './refusal'
import { isText } from './schema'
import { pluginCommand } from './seats'
import type { Stage } from './stages'
import type { LaneFile, Profile } from './types'

/** The stage of kit/stages.yaml at which a lane lands. */
export const LANDING = 'landing'

/** A pull request of a lane in the answers of lane_set and status, with the commands of landing/pull-request.sh. */
export type PullRequest = { url: string; read: string; watch: string; text: string }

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

/** The URLs of the pull requests of `file`, from the bottom of the stack up, none for a lane with none on record. */
function urlsOf(file: LaneFile): string[] {
  return file.pull_requests ?? (file.pull_request === undefined ? [] : [file.pull_request])
}

/**
 * The logins of the list in force for `lane`: the list of lane.yaml where the file holds the key, an empty list
 * included, and the list of `profile` where it does not.
 */
function accountsOf(profile: Profile, lane: LaneRef): readonly string[] {
  const accounts: unknown = lane.file.trusted_accounts
  if (accounts === undefined) return profile.choices.trusted_accounts
  // A person can edit lane.yaml, and a text there would spread into one name per letter, so that the commands trust
  // accounts that nobody named.
  if (Array.isArray(accounts) && accounts.every(isText)) return accounts
  throw new Refusal(
    `The key trusted_accounts in lane.yaml of lane ${numberText(lane.number)} holds ${JSON.stringify(accounts)}, ` +
      'which is no list of texts that are not blank.',
    'Correct trusted_accounts in lane.yaml, or call lane_set with lane and trusted_accounts.',
  )
}

/**
 * The pull requests that lane.yaml of `lane` names, each with its three commands, a view file and a text file of its
 * own, and the logins of the list in force after the file of each command.
 */
export function pullRequestsOf(ports: Ports, profile: Profile, lane: LaneRef): PullRequest[] {
  const urls = urlsOf(lane.file)
  if (urls.length === 0) return []
  const accounts = accountsOf(profile, lane)
  return urls.map((url, index) => {
    const scratch = `${lane.folder}/scratch/pull-request-${index + 1}`
    // The controller runs the command in its shell, and a person can edit the URL in lane.yaml after the check of
    // lane_set, so the quoting stands here, where the URL leaves the module.
    const command = (mode: string, file: string): string =>
      pluginCommand(ports, 'landing/pull-request.sh', [mode, url, file, ...accounts])
    const view = `${scratch}.view`
    return { url, read: command('read', view), watch: command('watch', view), text: command('text', `${scratch}.text`) }
  })
}

/**
 * The step of `lane` at `stage`: the step of the pull requests where the stage is LANDING and lane.yaml names at least
 * one, and the skill of the stage otherwise. The module cannot tell an open pull request from a merged one, so the
 * step of the pull requests serves both.
 */
export function stageStep(lane: LaneRef, stage: Stage): string {
  const urls = urlsOf(lane.file)
  if (stage.id !== LANDING || urls.length === 0) return `Follow the skill ${stage.skill} at the stage ${stage.id}.`
  const count = `${urls.length} pull request${urls.length === 1 ? '' : 's'}`
  return (
    `The lane ${numberText(lane.number)} lands through ${count}, from the bottom of the stack up: ` +
    `${urls.join(', ')}. Run the command read of each entry under pull_requests of status, then follow the skill ` +
    `${stage.skill} at the stage ${stage.id}. The lane moves to close-out once its last pull request is merged and ` +
    'a pass of the full gate counts for the tree of that merge commit.'
  )
}
