import type { Ports } from './ports'

/** The git directory that a worktree shares with its repository, or undefined for a path in no repository. */
export async function gitDirOf(ports: Ports, path: string): Promise<string | undefined> {
  const ran = await ports.host.run(['git', '-C', path, 'rev-parse', '--path-format=absolute', '--git-common-dir'])
  return ran.exitCode === 0 ? ran.stdout.trim() : undefined
}

// A literal pathspec keeps a path such as `:/` or `lanes/01*` from matching files beyond the path itself.
async function git(ports: Ports, repo: string, args: readonly string[]): Promise<string> {
  const ran = await ports.host.run(['git', '-C', repo, '--literal-pathspecs', ...args])
  if (ran.exitCode !== 0) throw new Error(`git ${args[0]} in ${repo} failed: ${ran.stderr.trim()}`)
  return ran.stdout
}

/**
 * Commits the changes under `paths` and answers the new head, or undefined when they hold no change. A commit by path
 * leaves what the owner or another lane staged elsewhere in the index.
 */
export async function commitPaths(
  ports: Ports,
  repo: string,
  paths: readonly string[],
  subject: string,
): Promise<string | undefined> {
  // With no path, `git commit --` would commit the whole index.
  if (paths.length === 0) return undefined
  await git(ports, repo, ['add', '--', ...paths])
  if ((await git(ports, repo, ['status', '--porcelain', '--', ...paths])).trim() === '') return undefined
  await git(ports, repo, ['commit', '-m', subject, '--', ...paths])
  return (await git(ports, repo, ['rev-parse', 'HEAD'])).trim()
}
