import { withLock } from './lock'
import type { Ports } from './ports'
import { writeText } from './records'

/** What the work of `writeAndCommit` answers: the paths to commit, relative to the repository, and the subject. */
export type Written<T> = { paths: readonly string[]; subject: string; answer: T }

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

/**
 * Runs `work` under the lock and commits the paths that it answers. When the work or the commit fails, each file that
 * the work wrote gets its earlier text back, a file that it made is removed and the paths leave the index, so that a
 * retry finds the records as they were. Only the writes through the ports that `work` gets are put back.
 */
export async function writeAndCommit<T>(
  ports: Ports,
  gitDir: string,
  repo: string,
  work: (ports: Ports) => Promise<Written<T>>,
): Promise<T> {
  return withLock(ports, gitDir, async () => {
    const earlier = new Map<string, string | undefined>()
    let staged: readonly string[] = []
    try {
      const written = await work(recording(ports, earlier))
      staged = written.paths
      await commitPaths(ports, repo, written.paths, written.subject)
      return written.answer
    } catch (failure) {
      try {
        await putBack(ports, repo, staged, earlier)
      } catch (error) {
        const files = [...earlier.keys()].join(', ')
        throw new Error(`${messageOf(failure)} The records were not put back (${messageOf(error)}): ${files}`)
      }
      throw failure
    }
  })
}

// A record reaches its path through a temporary file that mv moves (records.ts), so the files that a work changes are
// the ones that it writes and the targets of its mv calls.
function recording(ports: Ports, earlier: Map<string, string | undefined>): Ports {
  const remember = async (path: string): Promise<void> => {
    if (earlier.has(path)) return
    earlier.set(path, (await ports.files.exists(path)) ? await ports.files.read(path) : undefined)
  }
  return {
    ...ports,
    files: {
      exists: path => ports.files.exists(path),
      list: path => ports.files.list(path),
      modified: path => ports.files.modified(path),
      read: path => ports.files.read(path),
      write: async (path, text) => {
        await remember(path)
        await ports.files.write(path, text)
      },
    },
    host: {
      run: async (argv, cwd) => {
        if (argv[0] === 'mv' && argv[2] !== undefined) await remember(argv[2])
        return ports.host.run(argv, cwd)
      },
    },
  }
}

async function putBack(
  ports: Ports,
  repo: string,
  staged: readonly string[],
  earlier: ReadonlyMap<string, string | undefined>,
): Promise<void> {
  if (staged.length > 0) await git(ports, repo, ['reset', '-q', '--', ...staged])
  for (const [path, text] of earlier) {
    if (text !== undefined) {
      await writeText(ports, path, text)
      continue
    }
    const removed = await ports.host.run(['rm', '-f', path])
    if (removed.exitCode !== 0) throw new Error(`rm ${path} failed: ${removed.stderr.trim()}`)
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
