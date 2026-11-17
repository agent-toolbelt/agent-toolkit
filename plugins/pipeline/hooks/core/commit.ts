import { withLock } from './lock'
import type { Ports } from './ports'
import { writeText } from './records'

/** What the work of `writeAndCommit` answers: the paths to commit, relative to the repository, and the subject. */
export type Written<T> = { paths: readonly string[]; subject: string; answer: T }

/** The git directory that a worktree shares with its repository. */
export async function gitDirOf(ports: Ports, path: string): Promise<string | undefined> {
  const ran = await ports.host.run(['git', '-C', path, 'rev-parse', '--path-format=absolute', '--git-common-dir'])
  return ran.exitCode === 0 ? ran.stdout.trim() : undefined
}

// A literal pathspec keeps a path such as `:/` or `lanes/01*` from matching files beyond the path itself.
async function git(ports: Ports, repo: string, args: readonly string[]): Promise<string> {
  const ran = await ports.host.run(['git', '-C', repo, '--literal-pathspecs', ...args])
  // git commit writes "nothing to commit" to stdout.
  if (ran.exitCode !== 0) throw new Error(`git ${args[0]} in ${repo} failed: ${ran.stderr.trim() || ran.stdout.trim()}`)
  return ran.stdout
}

/** A commit by path leaves what the owner or another lane staged elsewhere in the index. */
export async function commitPaths(
  ports: Ports,
  repo: string,
  paths: readonly string[],
  subject: string,
): Promise<string | undefined> {
  if (!(await commitSteps(ports, repo, paths, subject))) return undefined
  return (await git(ports, repo, ['rev-parse', 'HEAD'])).trim()
}

/** Stages and commits the changes under `paths`, and answers false when they hold no change. */
async function commitSteps(
  ports: Ports,
  repo: string,
  paths: readonly string[],
  subject: string,
  onStaged: () => void = () => undefined,
): Promise<boolean> {
  // With no path, `git commit --` would commit the whole index.
  if (paths.length === 0) return false
  // An absolute path or a `.` or `..` segment can name the whole repository and so what another party staged.
  const wide = paths.find(path => path.startsWith('/') || path.split('/').some(part => part === '.' || part === '..'))
  if (wide !== undefined) throw new Error(`The commit path ${wide} is absolute or holds a segment . or ..`)
  await git(ports, repo, ['add', '--', ...paths])
  onStaged()
  if ((await git(ports, repo, ['status', '--porcelain', '--', ...paths])).trim() === '') return false
  await git(ports, repo, ['commit', '-m', subject, '--', ...paths])
  return true
}

/**
 * Runs `work` under the lock and commits the paths that it answers. When the work or the commit fails, each file that
 * the work wrote gets its earlier text back, a file or a folder that it made is removed and the paths leave the index,
 * so that a retry finds the records as they were. Only the writes through the ports that `work` gets are put back.
 */
export async function writeAndCommit<T>(
  ports: Ports,
  gitDir: string,
  repo: string,
  work: (ports: Ports) => Promise<Written<T>>,
): Promise<T> {
  return withLock(ports, gitDir, async () => {
    const earlier = new Map<string, string | undefined>()
    const made: string[] = []
    let staged: readonly string[] = []
    try {
      const written = await work(recording(ports, earlier, made))
      // No step follows the commit in this block, since a step that failed after it would take back records that the
      // commit holds. A failed git add stages nothing, so the paths need a reset only once it passed.
      await commitSteps(ports, repo, written.paths, written.subject, () => {
        staged = written.paths
      })
      return written.answer
    } catch (failure) {
      const faults = await putBack(ports, repo, staged, earlier, made)
      if (faults.length > 0) throw new Error([messageOf(failure), ...faults].join(' '))
      throw failure
    }
  })
}

// A record reaches its path through a temporary file that mv moves (records.ts), so the files that a work changes are
// the ones that it writes and the targets of its mv calls. A write makes the folders that its path lacks, and an empty
// folder left behind would count as a lane in the numbers of the next one.
function recording(ports: Ports, earlier: Map<string, string | undefined>, made: string[]): Ports {
  const remember = async (path: string): Promise<void> => {
    if (earlier.has(path)) return
    earlier.set(path, (await ports.files.exists(path)) ? await ports.files.read(path) : undefined)
  }
  const rememberFolders = async (path: string): Promise<void> => {
    const missing: string[] = []
    for (let folder = parentOf(path); folder !== '' && !(await ports.files.exists(folder)); folder = parentOf(folder)) {
      missing.unshift(folder)
    }
    made.push(...missing)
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
        await rememberFolders(path)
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

/**
 * Answers what could not be put back, one sentence each. The files go back first and whatever the reset does, because
 * an index.lock that someone holds fails the reset as it failed the commit.
 */
async function putBack(
  ports: Ports,
  repo: string,
  staged: readonly string[],
  earlier: ReadonlyMap<string, string | undefined>,
  made: readonly string[],
): Promise<string[]> {
  const faults: string[] = []
  for (const [path, text] of earlier) {
    try {
      if (text !== undefined) await writeText(ports, path, text)
      else await remove(ports, path)
    } catch (error) {
      faults.push(`The file ${path} was not put back (${messageOf(error)}).`)
    }
  }
  for (const folder of [...made].reverse()) {
    const removed = await ports.host.run(['rmdir', folder])
    if (removed.exitCode !== 0) faults.push(`The folder ${folder} was not removed (${removed.stderr.trim()}).`)
  }
  if (staged.length > 0) {
    await git(ports, repo, ['reset', '-q', '--', ...staged]).catch((error: unknown) => {
      const paths = staged.join(', ')
      faults.push(`The reset failed (${messageOf(error)}), so the index of ${repo} can still stage ${paths}.`)
    })
  }
  return faults
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'))
}

async function remove(ports: Ports, path: string): Promise<void> {
  const removed = await ports.host.run(['rm', '-f', path])
  if (removed.exitCode !== 0) throw new Error(`rm ${path} failed: ${removed.stderr.trim()}`)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
