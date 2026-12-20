import type { Locked } from './lock'
import type { Ports, Ran } from './ports'
import { errorText, Refusal } from './refusal'
import { isMapping } from './schema'
import type { State } from './types'
import { parse, print, printLine } from './yaml'

const FENCE = '---\n'
// The head is the lines between the first two fences. A fence may end in CRLF, which a checkout by Git for Windows
// writes by default.
const YAML_HEAD = /^---\r?\n((?:[^\n]*\n)*?)---\r?\n/

// Relative to the product repository, as writeAndCommit takes it.
export const LANES = 'pipeline/lanes'
/** The folder of notes, relative to the folder of a lane or a prep. */
export const NOTES = 'notes'
/** The state file of a lane, relative to the folder of the lane. */
export const STATE = 'ledger/state.yaml'

/** The time of a record: UTC to the minute, as in `2026-11-16T21:55Z`. */
export function stamp(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16)}Z`
}

/** The time of a record to the second, as in `2026-11-17T09:00:40Z`, for a time that ranks runs of one minute. */
export function stampToSecond(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`
}

/** The SHA-256 of the UTF-8 bytes of `text`, as lower-case hex. */
export async function digestOf(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

// A file name holds no colon.
export function nameStamp(at: string): string {
  return at.replace(':', '')
}

export async function readText(ports: Ports, path: string): Promise<string | undefined> {
  return (await ports.files.exists(path)) ? ports.files.read(path) : undefined
}

export async function readYaml(ports: Ports, path: string): Promise<unknown> {
  const text = await readText(ports, path)
  return text === undefined ? undefined : parse(text)
}

/** The entries of a YAML list file, none for a file that is absent or empty. */
export async function readList<T>(ports: Ports, path: string, what: string): Promise<T[]> {
  const list = await readYaml(ports, path)
  if (list === undefined || list === null) return []
  if (!Array.isArray(list)) throw new Error(`The file ${path} holds no list of ${what}.`)
  return list as T[]
}

/** Runs a host command and throws `<what> failed: <stderr>` when it exits with another code than 0. */
export async function mustRun(ports: Ports, argv: readonly string[], what: string): Promise<Ran> {
  const ran = await ports.host.run(argv)
  if (ran.exitCode !== 0) throw new Error(`${what} failed: ${ran.stderr.trim()}`)
  return ran
}

/** The trimmed output of git `args` in the checkout at `path`, or undefined where git fails or prints nothing. */
export async function gitLine(ports: Ports, path: string, args: readonly string[]): Promise<string | undefined> {
  const ran = await ports.host.run(['git', '-C', path, ...args])
  const line = ran.stdout.trim()
  return ran.exitCode === 0 && line !== '' ? line : undefined
}

/** The line that `git rev-parse` prints for the checkout at `path`, or undefined where git fails or prints nothing. */
export async function revParse(ports: Ports, path: string, args: readonly string[]): Promise<string | undefined> {
  return gitLine(ports, path, ['rev-parse', ...args])
}

/**
 * How a checkout holds a commit of a lane: in its clone, as an ancestor of its HEAD, or as an ancestor of its HEAD or
 * a patch-equivalent change in it.
 */
type Held = 'clone' | 'ancestor' | 'change'

export async function isHeld(ports: Ports, path: string, commit: string, held: Held): Promise<boolean> {
  const git = (args: readonly string[]) => ports.host.run(['git', '-C', path, ...args])
  if (held === 'clone') return (await git(['cat-file', '-e', `${commit}^{commit}`])).exitCode === 0
  if ((await git(['merge-base', '--is-ancestor', commit, 'HEAD'])).exitCode === 0) return true
  if (held === 'ancestor') return false
  // git cherry lists the commit with - where HEAD holds a patch-equivalent change and with + where it does not.
  const cherry = await git(['cherry', 'HEAD', commit, `${commit}^`])
  const lines = cherry.stdout.split('\n').filter(line => line !== '')
  return cherry.exitCode === 0 && lines.length > 0 && lines.every(line => line.startsWith('- '))
}

/** The prefix of the full ref of a branch. */
export const HEADS = 'refs/heads/'

/**
 * The full ref that HEAD of the checkout at `path` names, as `refs/heads/main`, or undefined for a detached HEAD or
 * where git fails. A caller takes off `HEADS` itself, since `--short` answers `heads/main` where a tag `main` exists
 * too.
 */
export async function headRefOf(ports: Ports, path: string): Promise<string | undefined> {
  return gitLine(ports, path, ['symbolic-ref', '--quiet', 'HEAD'])
}

/** The branch that the checkout at `path` is on, or undefined for a detached HEAD, a ref outside `HEADS` or a fault. */
export async function branchOf(ports: Ports, path: string): Promise<string | undefined> {
  const ref = await headRefOf(ports, path)
  return ref?.startsWith(HEADS) ? ref.slice(HEADS.length) : undefined
}

// The move replaces the file in one step, so a reader never meets a record that is half written. Each process has its
// own temporary file, since two processes can write one record at once.
export async function writeText(ports: Ports, path: string, text: string): Promise<void> {
  const temporary = `${path}.${ports.process}.tmp`
  await ports.files.write(temporary, text)
  await mustRun(ports, ['mv', temporary, path], `mv ${temporary} ${path}`)
}

export async function writeYaml(ports: Ports, path: string, value: unknown): Promise<void> {
  await writeText(ports, path, print(value))
}

export function entryLine(mapping: Record<string, unknown>): string {
  return `- ${printLine(mapping)}\n`
}

export async function appendLine(ports: Ports, path: string, mapping: Record<string, unknown>): Promise<void> {
  await appendLines(ports, path, [mapping])
}

export async function appendLines(
  ports: Ports,
  path: string,
  mappings: ReadonlyArray<Record<string, unknown>>,
): Promise<void> {
  let head = (await readText(ports, path)) ?? ''
  if (head !== '' && !head.endsWith('\n')) head += '\n'
  const lines = mappings.map(entryLine).join('')
  const last = lastLine(head)
  // A head whose last line is an entry of the block form written here takes the new entries after it, so a journal with
  // entries costs no parse at each append.
  if (!last.startsWith('- ')) {
    const list = parse(head)
    // An empty list prints in the flow form `[]`, which a block entry cannot follow, so the entries take its place.
    if (Array.isArray(list) && list.length === 0) head = ''
    else if (Array.isArray(list) && !parses(`${head}${lines}`)) {
      throw new Error(`The file ${path} holds a flow list with entries, which a block entry cannot follow.`)
    }
  }
  await writeText(ports, path, `${head}${lines}`)
}

// Blank lines and trailing white space after the line count for nothing, since an editor or a CRLF file adds them.
export function lastLine(text: string): string {
  const trimmed = text.trimEnd()
  return trimmed.slice(trimmed.lastIndexOf('\n') + 1)
}

// js-yaml throws on a block entry after a flow list, which a parse of the list alone does not show.
function parses(text: string): boolean {
  try {
    parse(text)
    return true
  } catch {
    return false
  }
}

export function splitHead(text: string): { head: unknown; body: string } {
  const match = YAML_HEAD.exec(text)
  if (match === null) throw new Error('The text has no YAML head between two --- lines.')
  return { head: parse(match[1] ?? ''), body: text.slice(match[0].length) }
}

export function joinHead(head: unknown, body: string): string {
  return `${FENCE}${print(head)}${FENCE}${body}`
}

/**
 * The one allocator of ids and numbers: the highest one in use plus one, or `first` when none is in use, written as
 * the prefix and `width` digits. A name in use counts by the digits that follow the prefix, so `R-0412.md` and the
 * folder `012-batch-15-api` count as 412 and 12.
 */
export function nextId(used: readonly string[], prefix: string, width: number, first: number): string {
  let highest: number | undefined
  for (const name of used) {
    const digits = name.startsWith(prefix) ? /^\d+/.exec(name.slice(prefix.length))?.[0] : undefined
    if (digits !== undefined) highest = Math.max(highest ?? 0, Number(digits))
  }
  return `${prefix}${String(highest === undefined ? first : highest + 1).padStart(width, '0')}`
}

export function bullets(lines: readonly string[]): string {
  return lines.map(line => `- ${line}`).join('\n')
}

export function joinWith(items: readonly string[], conjunction: 'and' | 'or'): string {
  return `${items.slice(0, -1).join(', ')} ${conjunction} ${items.at(-1)}`
}

export function numberText(number: number): string {
  return String(number).padStart(3, '0')
}

// js-yaml puts a snippet of the file below the first line of its message.
export function firstLineOf(error: unknown): string {
  return errorText(error).split('\n', 1)[0] ?? ''
}

/**
 * The refusal of a call that meets `file` of lane `number` in a form that does not read, where `reach` says what the
 * call needs from that lane. A lane folder whose open broke off can hold such a file.
 */
export function unreadableLane(number: number, file: string, fault: unknown, reach: string): Refusal {
  const first = firstLineOf(fault)
  return new Refusal(
    `The ${file === STATE ? 'state' : 'file'} ${file} of lane ${numberText(number)} does not read (${first}), and ` +
      `${reach}.`,
    `Repair ${file} of the lane by hand, or remove the folder of a lane that never finished opening, then call again.`,
  )
}

/**
 * The state of lane `number` in `folder`. With `reach`, what the call needs from the state, a file that is absent or
 * does not read is refused through `unreadableLane`.
 */
export async function readLaneState(locked: Locked, folder: string, number: number, reach?: string): Promise<State> {
  const state = await readYaml(locked, `${folder}/${STATE}`).catch((error: unknown) => {
    throw reach === undefined ? error : unreadableLane(number, STATE, error, reach)
  })
  if (isMapping(state)) return state as State
  const fault = new Error(`The lane ${numberText(number)} has no ${STATE}.`)
  throw reach === undefined ? fault : unreadableLane(number, STATE, fault, reach)
}

export function numberOfLane(name: string): number | undefined {
  const digits = /^(\d+)-/.exec(name)?.[1]
  return digits === undefined ? undefined : Number(digits)
}

export async function laneFolderOf(ports: Ports, product: string, number: number): Promise<string | undefined> {
  const lanes = `${product}/${LANES}`
  const name = (await ports.files.list(lanes)).find(entry => numberOfLane(entry) === number)
  return name === undefined ? undefined : `${lanes}/${name}`
}

/**
 * A repository path as run-seat.sh and the lane briefs take it. The seat starts in the folder of its report, from which
 * a relative path names another folder. The path stands unquoted in the allow rules of the seat and in the `cd` and
 * `git -C` commands of a lane brief, which a space or a quote breaks.
 */
export const REPO = /^\/[A-Za-z0-9._+/@-]*$/
/** `REPO` in words, for a refusal or a tool description. */
export const REPO_FORM = 'path that starts with / and holds letters, digits and the marks . _ + / @ - alone'

export function kitOf(ports: Ports): string {
  return `${ports.pluginRoot}/kit`
}

function hasDotSegment(path: string): boolean {
  return path.split('/').some(segment => segment === '.' || segment === '..')
}

export function leavesRepository(path: string): boolean {
  return path.startsWith('/') || hasDotSegment(path)
}

/**
 * `path` joined to `base` where it is relative, with each empty and `.` segment dropped and each `..` segment taking
 * the segment before it away, for an absolute path as for a relative one.
 */
export function resolvePath(base: string, path: string): string {
  const segments: string[] = []
  for (const segment of (path.startsWith('/') ? path : `${base}/${path}`).split('/')) {
    if (segment === '..') segments.pop()
    else if (segment !== '' && segment !== '.') segments.push(segment)
  }
  return `/${segments.join('/')}`
}

/**
 * A path as a record holds it: relative to the product repository for a file inside it, so that the record still names
 * the file after a move of the repository, and absolute for a file outside it.
 */
export function toRecord(product: string, path: string): string {
  return path.startsWith(`${product}/`) ? path.slice(product.length + 1) : path
}

/** The absolute path of a path that a record holds, which `toRecord` wrote. */
export function fromRecord(product: string, stored: string): string {
  return resolvePath(product, stored)
}
