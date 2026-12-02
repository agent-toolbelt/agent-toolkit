import { isHeld, type Locked, lostText, withLock } from './lock'
import type { Ports } from './ports'
import { HEADS, headRefOf, leavesRepository, mustRun, readText, revParse, writeText } from './records'
import { errorText, Refusal } from './refusal'
import type { Ledger } from './types'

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
async function commitSteps(
  ports: Ports,
  repo: string,
  paths: readonly string[],
  subject: string,
  onStaged: () => void,
): Promise<void> {
  // With no path, `git commit --` would commit the whole index.
  if (paths.length === 0) return
  // An absolute path or a `.` or `..` segment can name the whole repository and so what another party staged.
  const wide = paths.find(leavesRepository)
  if (wide !== undefined) throw new Error(`The commit path ${wide} is absolute or holds a segment . or ..`)
  await git(ports, repo, ['add', '--', ...paths])
  onStaged()
  if ((await git(ports, repo, ['status', '--porcelain', '--', ...paths])).trim() === '') return
  await git(ports, repo, ['commit', '-m', subject, '--', ...paths])
}

/**
 * Refuses a write while the checkout of the records is not on the product branch, or is in a merge or a rebase, since
 * a commit by path would then land on another branch, beside a merge that the owner has not finished, or on a commit
 * that the rebase drops.
 */
export async function checkLedger(ports: Ports, ledger: Ledger): Promise<void> {
  const { product, branch } = ledger
  // The git folder of the checkout, since a linked worktree keeps its merge and rebase state in a folder of its own.
  const [ref, gitFolder] = await Promise.all([
    headRefOf(ports, product),
    revParse(ports, product, ['--absolute-git-dir']),
  ])
  if (ref !== `${HEADS}${branch}`) {
    const name = ref?.startsWith(HEADS) ? ref.slice(HEADS.length) : ref
    const away = name === undefined ? 'a detached HEAD, as in a rebase' : `the branch ${name}`
    throw new Refusal(
      `The checkout ${product} of the records is not on the product branch ${branch} (${away}), so the records take ` +
        'no write.',
      `Check out ${branch} in ${product}, or finish the rebase there, then call again.`,
    )
  }
  if (gitFolder === undefined) throw new Error(`git rev-parse --absolute-git-dir in ${product} failed.`)
  if (await ports.files.exists(`${gitFolder}/MERGE_HEAD`)) {
    throw new Refusal(
      `The checkout ${product} of the records is in a merge, so the records take no write.`,
      `Finish or abort the merge in ${product}, then call again.`,
    )
  }
  // git rebase -i keeps HEAD on the branch while its todo list waits in the editor, and then replays the todo list that
  // it read before, which drops a commit that landed in the meantime.
  for (const folder of ['rebase-merge', 'rebase-apply']) {
    if (!(await ports.files.exists(`${gitFolder}/${folder}`))) continue
    throw new Refusal(
      `The checkout ${product} of the records is in a rebase, so the records take no write.`,
      `Finish or abort the rebase in ${product}, then call again.`,
    )
  }
}

/** Runs `work` under the product lock, once `checkLedger` passed inside the lock. `until` is the one of `withLock`. */
export async function withRecords<T>(
  ports: Ports,
  ledger: Ledger,
  work: (locked: Locked) => Promise<T>,
  until?: number,
): Promise<T> {
  return withLock(
    ports,
    ledger.gitDir,
    async locked => {
      await checkLedger(locked, ledger)
      return work(locked)
    },
    until,
  )
}

/**
 * Runs `work` in `withRecords` and commits the paths that it answers in the checkout of the records. When the work or
 * the commit fails, each file that the work wrote gets its earlier text back, a file or a folder that it made is
 * removed and the paths leave the index, so that a retry finds the records as they were. Only the writes through the
 * ports that `work` gets are put back, and a file that no longer holds the text of the work stays as it is, with its
 * path in the fault. A call whose lock went to another call during the work commits nothing and puts nothing back.
 */
export async function writeAndCommit<T>(
  ports: Ports,
  ledger: Ledger,
  work: (locked: Locked) => Promise<Written<T>>,
): Promise<T> {
  return withRecords(ports, ledger, locked => commitIn(locked, ledger, work))
}

/**
 * The commit and the put-back of `writeAndCommit`, for a caller that runs `withRecords` itself and has more to do
 * inside the lock once the commit passed.
 */
export async function commitIn<T>(
  locked: Locked,
  ledger: Ledger,
  work: (locked: Locked) => Promise<Written<T>>,
): Promise<T> {
  const repo = ledger.product
  const earlier = new Map<string, string | undefined>()
  const left = new Map<string, string | undefined>()
  const made: string[] = []
  let staged: readonly string[] = []
  try {
    const written = await work(recording(locked, earlier, left, made))
    if (!(await isHeld(locked))) throw new Error(lostText(locked.lock.path))
    // The owner's git checkout takes no pipeline lock and can switch the checkout while the work writes. The instant
    // between this check and git commit stays open.
    await checkLedger(locked, ledger)
    // No step follows the commit in this block, since a step that failed after it would take back records that the
    // commit holds. A failed git add stages nothing, so the paths need a reset only once it passed.
    await commitSteps(locked, repo, written.paths, written.subject, () => {
      staged = written.paths
    })
    return written.answer
  } catch (failure) {
    // Once the lock went to another call, the files and the index belong to that call, so a put-back would write over
    // its writes and a reset would take its paths out of the index.
    if (!(await isHeld(locked))) throw new Error(lostTouched(locked.lock.path, [...earlier.keys(), ...made]))
    const faults = await putBack(locked, repo, staged, earlier, left, made)
    if (faults.length > 0) throw new Error([errorText(failure), ...faults].join(' '))
    throw failure
  }
}

// A record reaches its path through a temporary file that mv moves (records.ts), so the files that a work changes are
// the ones that it writes and the targets of its mv calls. `left` holds the text that the work left at such a path:
// for an mv target the text of the temporary file, and for that file none. A write makes the folders that its path
// lacks, and an empty folder left behind would count as a lane in the numbers of the next one.
function recording(
  ports: Locked,
  earlier: Map<string, string | undefined>,
  left: Map<string, string | undefined>,
  made: string[],
): Locked {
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
        left.set(path, text)
      },
    },
    host: {
      run: async (argv, cwd) => {
        const [command, from, to] = argv
        if (command !== 'mv' || from === undefined || to === undefined) return ports.host.run(argv, cwd)
        await remember(to)
        const ran = await ports.host.run(argv, cwd)
        if (ran.exitCode === 0) {
          left.set(to, left.get(from))
          left.set(from, undefined)
        }
        return ran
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
  left: ReadonlyMap<string, string | undefined>,
  made: readonly string[],
): Promise<string[]> {
  const faults: string[] = []
  for (const [path, text] of earlier) {
    try {
      // A forced switch or a stash of the owner's checkout during the work can leave another text at the path, which
      // a put-back by path would overwrite.
      if (left.has(path) && (await readText(ports, path)) !== left.get(path)) {
        faults.push(`The file ${path} changed after this call wrote it, so it was not put back.`)
        continue
      }
      if (text !== undefined) await writeText(ports, path, text)
      else await remove(ports, path)
    } catch (error) {
      faults.push(`The file ${path} was not put back (${errorText(error)}).`)
    }
  }
  for (const folder of [...made].reverse()) {
    const removed = await ports.host.run(['rmdir', folder])
    if (removed.exitCode !== 0) faults.push(`The folder ${folder} was not removed (${removed.stderr.trim()}).`)
  }
  if (staged.length > 0) {
    await git(ports, repo, ['reset', '-q', '--', ...staged]).catch((error: unknown) => {
      const paths = staged.join(', ')
      faults.push(`The reset failed (${errorText(error)}), so the index of ${repo} can still stage ${paths}.`)
    })
  }
  return faults
}

function lostTouched(lock: string, touched: readonly string[]): string {
  if (touched.length === 0) return lostText(lock)
  return `${lostText(lock)} This call left the paths that its work touched as they are: ${touched.join(', ')}.`
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'))
}

async function remove(ports: Ports, path: string): Promise<void> {
  await mustRun(ports, ['rm', '-f', path], `rm ${path}`)
}
