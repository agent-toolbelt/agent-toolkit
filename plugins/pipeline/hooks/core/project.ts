import { gitDirOf, writeAndCommit } from './commit'
import type { Locked } from './lock'
import { checkProfile } from './models'
import type { Call, Input, Ports } from './ports'
import {
  branchOf,
  firstLineOf,
  HEADS,
  mustRun,
  readYaml,
  resolvePath,
  revParse,
  stamp,
  writeText,
  writeYaml,
} from './records'
import { Refusal } from './refusal'
import { writeIndex } from './registry'
import { isMapping, pathOfInput, textOf } from './schema'
import type { Ledger, Profile } from './types'
import { print } from './yaml'

export type Project = Ledger & { profile: Profile }

/** The lane or the prep that a session is bound to. */
export type Scope = { lane: number } | { prep: string }

const SESSION = 'session/'
/**
 * The store key of a process, by its token, which holds a `ProcessEntry`. A /clear keeps the process and so the
 * selection and the leases.
 */
const PROCESS_KEY = 'process/'

/** A lane whose lease a process took, by the checkout of the records of its product. */
type LeaseNote = { product: string; lane: number }
/**
 * The value of the key of a process: `product` is the checkout of the records that project_use selected, and `leases`
 * the lanes that the process took the lease of, which the end of its session releases.
 */
type ProcessEntry = { at: string; product?: string; leases?: LeaseNote[] }

/** The leases that the value of the key of a process notes, none where it holds no list of them. */
export function leasesIn(entry: unknown): LeaseNote[] {
  const leases = isMapping(entry) ? entry['leases'] : undefined
  if (!Array.isArray(leases)) return []
  return leases.filter(
    (note): note is LeaseNote =>
      isMapping(note) && typeof note['product'] === 'string' && typeof note['lane'] === 'number',
  )
}

/** The noted lanes of the value of the key of a process, by the path of their product. */
export function lanesByProduct(entry: unknown): Map<string, number[]> {
  const byProduct = new Map<string, number[]>()
  for (const { product, lane } of leasesIn(entry)) byProduct.set(product, [...(byProduct.get(product) ?? []), lane])
  return byProduct
}

export function processKeyOf(ports: Ports): string {
  return `${PROCESS_KEY}${ports.process}`
}

export function sessionKeyOf(call: Call): string {
  return `${SESSION}${call.sessionId}`
}

export async function mergeProcessEntry(
  ports: Ports,
  fields: (entry: unknown) => Omit<Partial<ProcessEntry>, 'at'>,
): Promise<void> {
  const key = processKeyOf(ports)
  const entry = await ports.store.get(key)
  const next: ProcessEntry = {
    ...(isMapping(entry) ? entry : {}),
    ...fields(entry),
    at: stamp(await ports.clock.now()),
  }
  await ports.store.set(key, next)
}
const SESSION_KEEP_MS = 30 * 86_400_000
export const INIT = 'Set the project up with the skill pipeline:init.'

// Relative to the product repository, as writeAndCommit takes them.
export const PROFILE_PATH = 'pipeline/project.yaml'
export const GUIDANCE = 'pipeline/guidance.md'
const ATTRIBUTES = 'pipeline/.gitattributes'
const IGNORE = 'pipeline/.gitignore'

const GUIDANCE_STUB = `# Guidance

The rules and the notes of this project for its role agents. A brief that the pipeline cuts names this file.
`

/** The ledger of the repository of `path` with the checked profile of its checkout of the records. */
export async function projectAt(ports: Ports, path: string): Promise<Project> {
  const found = await recordsAt(ports, path)
  if (found === undefined) {
    if ((await gitDirOf(ports, path)) === undefined) {
      throw new Refusal(`The product path ${path} of the project is in no git repository.`, INIT)
    }
    throw new Refusal(`The product repository ${path} has no ${PROFILE_PATH}.`, INIT)
  }
  return projectOf(found)
}

/** The ledger of the records that `recordsAt` found, with the checked profile of their checkout. */
export function projectOf(found: Records): Project {
  return { ...found.ledger, profile: checkProfile(found.raw) }
}

/**
 * The checked profile in the checkout of the records of `ledger`, read under the product lock, for a decision that a
 * profile_set of another session can take back while the call waits for the lock.
 */
export async function profileIn(locked: Locked, ledger: Ledger): Promise<Profile> {
  const file = `${ledger.product}/${PROFILE_PATH}`
  const raw = await readYaml(locked, file).catch((error: unknown) => {
    throw unreadProfile(file, firstLineOf(error))
  })
  return checkProfile(raw)
}

/** `ledger` with the checked profile that `profileIn` reads under the product lock. */
export async function projectIn(locked: Locked, ledger: Ledger): Promise<Project> {
  return { ...ledger, profile: await profileIn(locked, ledger) }
}

/** A checkout that `git worktree list --porcelain` lists, with its branch where it is on one. */
type Checkout = { path: string; branch?: string }

function checkoutsOf(porcelain: string): Checkout[] {
  const checkouts: Checkout[] = []
  for (const block of porcelain.split(/\n\s*\n/)) {
    const lines = block.split('\n')
    // A path can hold spaces, so it is the rest of its line.
    const path = lines.find(line => line.startsWith('worktree '))?.slice('worktree '.length)
    if (path === undefined || lines.includes('bare')) continue
    const branch = lines.find(line => line.startsWith(`branch ${HEADS}`))?.slice(`branch ${HEADS}`.length)
    checkouts.push({ path, ...(branch === undefined ? {} : { branch }) })
  }
  return checkouts
}

/** The ledger of a repository and the profile of its checkout of the records as it parsed, before its check. */
export type Records = { ledger: Ledger; raw: Record<string, unknown> }

/** The ledger of the checkout of the records that `recordsAt` finds. */
export async function ledgerOf(ports: Ports, path: string, repaired?: string): Promise<Ledger | undefined> {
  return (await recordsAt(ports, path, repaired))?.ledger
}

/**
 * The checkout of the records of the repository of `path`: the one checkout that `git worktree list` names whose own
 * profile names its branch as `product_branch`. Undefined where git lists no checkout or no checkout holds a profile
 * file, and a refusal where checkouts hold one and none or more than one of them matches, or where the match has the git
 * folder of another repository. A checkout whose profile names no product branch stays out while another one matches,
 * as a worktree on a branch made before the profile does.
 * A profile file that does not read counts as no profile only where it is `repaired`, which project_init writes anew.
 */
export async function recordsAt(ports: Ports, path: string, repaired?: string): Promise<Records | undefined> {
  const listed = await ports.host.run(['git', '-C', path, 'worktree', 'list', '--porcelain'])
  if (listed.exitCode !== 0) return undefined
  const reads = await Promise.all(
    checkoutsOf(listed.stdout).map(async checkout => {
      const file = `${checkout.path}/${PROFILE_PATH}`
      try {
        return { checkout, file, profile: await readYaml(ports, file) }
      } catch (error) {
        return { checkout, file, fault: firstLineOf(error) }
      }
    }),
  )
  const profiled: Array<Checkout & { named: string | undefined; profile: Record<string, unknown> }> = []
  const unread: Array<{ file: string; fault: string }> = []
  for (const { checkout, file, profile, fault } of reads) {
    if (fault !== undefined) {
      if (file !== repaired) unread.push({ file, fault })
      continue
    }
    if (!isMapping(profile)) continue
    const named = profile['product_branch']
    profiled.push({ ...checkout, profile, named: typeof named === 'string' && named.trim() !== '' ? named : undefined })
  }
  if (profiled.length === 0 && unread.length === 0) return undefined
  const gitDir = await gitDirOf(ports, path)
  if (gitDir === undefined) return undefined

  const matches = profiled.filter(checkout => checkout.named !== undefined && checkout.branch === checkout.named)
  const [match] = matches
  if (matches.length > 1) {
    throw new Refusal(
      `The checkouts ${matches.map(checkout => checkout.path).join(', ')} of the repository at ${gitDir} are each on ` +
        'the product branch that their own profile names.',
      'Leave product_branch in the profile of one checkout, then call again.',
    )
  }
  if (match?.branch !== undefined) {
    // git keeps listing a linked worktree that the owner deleted by hand while a .git entry exists at its path, so a
    // clone placed there would take the writes of this repository under its lock.
    const matchDir = await gitDirOf(ports, match.path)
    if (matchDir !== gitDir) {
      throw new Refusal(
        `The checkout ${match.path}, which git lists as a worktree of the repository at ${gitDir}, belongs to ` +
          `${matchDir === undefined ? 'no git repository' : `the repository at ${matchDir}`}.`,
        `Remove the registration of ${match.path} under ${gitDir}/worktrees, which git keeps for a worktree deleted ` +
          'by hand, then call again.',
      )
    }
    return { ledger: { product: match.path, gitDir, branch: match.branch }, raw: match.profile }
  }

  // A profile file that does not read can be the one of the checkout of the records, which the refusals below and the
  // refusal of a missing profile would hide.
  const [first] = unread
  if (first !== undefined) throw unreadProfile(first.file, first.fault)
  const branch = profiled.find(checkout => checkout.named !== undefined)?.named
  if (branch !== undefined) {
    throw new Refusal(
      `No checkout of the repository at ${gitDir} is on the product branch ${branch} that its profile names, or the ` +
        'checkout on it is in a rebase.',
      `Check out ${branch} in a checkout of the repository, or finish the rebase there, then call again.`,
    )
  }
  throw new Refusal(
    `The profile ${profiled[0]?.path}/${PROFILE_PATH} names no product_branch, so the records of the repository have ` +
      'no branch.',
    'Add product_branch with the branch that holds the records to that file by hand, then call again.',
  )
}

function unreadProfile(file: string, fault: string): Refusal {
  return new Refusal(`The profile ${file} does not read (${fault}).`, `Correct ${file} by hand, then call again.`)
}

const REMOTES = 'refs/remotes/'

/**
 * The name of the first branch of the repository of `path` other than the branch `except` whose commit holds
 * pipeline/project.yaml, or undefined where none does. Remote-tracking branches count, since a fresh clone holds the
 * records branch only as `origin/<branch>`. Such a branch is named without its remote, as `git checkout <branch>` then
 * creates the local branch from it, and so `except` leaves out the remote-tracking branches of that name too. The
 * symbolic ref `<remote>/HEAD` stays out, since no checkout takes HEAD as its branch. A caller leaves `except` out
 * where the checkout of `path` holds no pipeline/project.yaml, so that the remote-tracking branch of its own branch
 * counts, as in a clone that fetched the records and did not merge them.
 */
export async function branchWithProfile(ports: Ports, path: string, except?: string): Promise<string | undefined> {
  const listed = await mustRun(
    ports,
    ['git', '-C', path, 'for-each-ref', '--format=%(refname)', HEADS, REMOTES],
    `git for-each-ref in ${path}`,
  )
  for (const ref of listed.stdout.split('\n').map(line => line.trim())) {
    if (ref === '') continue
    const name = ref.startsWith(REMOTES) ? ref.slice(REMOTES.length).replace(/^[^/]*\//, '') : ref.slice(HEADS.length)
    if (name === 'HEAD' || name === except) continue
    const held = await ports.host.run(['git', '-C', path, 'cat-file', '-e', `${ref}:${PROFILE_PATH}`])
    if (held.exitCode === 0) return name
  }
  return undefined
}

/** The refusal of a product repository at `path` with no profile, which names a branch that holds one. */
export async function noProfile(ports: Ports, path: string): Promise<Refusal> {
  const branch = await branchWithProfile(ports, path)
  if (branch === undefined) return new Refusal(`The product repository ${path} holds no profile.`, INIT)
  const reason = `The product repository ${path} holds no profile. Its branch ${branch} holds ${PROFILE_PATH}, and`
  if ((await branchOf(ports, path)) === branch) {
    return new Refusal(
      `${reason} the checkout ${path} on that branch lacks it.`,
      `Merge the remote-tracking branch of ${branch} into ${branch} in ${path}, which then holds the records, then ` +
        'call again.',
    )
  }
  return new Refusal(
    `${reason} no checkout is on that branch.`,
    `Check out ${branch} in a checkout of the repository, which then holds the records, then call again.`,
  )
}

/** The product repository that `input` names, with its git folder, or a refusal whose next step calls `tool` again. */
export async function productRepository(
  ports: Ports,
  input: Input,
  tool: string,
): Promise<{ product: string; gitDir: string }> {
  const product = pathOfInput(input, 'product')
  // The selection keeps the path for sessions in other directories, and git -C '' takes the directory of the call.
  if (!product.startsWith('/')) {
    throw new Refusal(
      `The product path ${String(input['product'])} is no absolute path below the root.`,
      `Call ${tool} again with the absolute path of the product repository.`,
    )
  }
  const gitDir = await gitDirOf(ports, product)
  if (gitDir === undefined) {
    throw new Refusal(
      `The product path ${product} is in no git repository.`,
      `Call ${tool} again with the path of a git repository as product.`,
    )
  }
  return { product, gitDir }
}

/**
 * The profile in project.yaml of `product` as it stands, with no check, or undefined for a file that is absent, does
 * not parse or holds no mapping.
 */
export async function recordedProfile(ports: Ports, product: string): Promise<Record<string, unknown> | undefined> {
  const raw = await readYaml(ports, `${product}/${PROFILE_PATH}`).catch(() => undefined)
  return isMapping(raw) ? raw : undefined
}

/** The name of a project, which no input gives: the folder name of its product repository. */
export function projectNameOf(product: string): string {
  return product.slice(product.lastIndexOf('/') + 1)
}

export type Code = Profile['code'][number]

/**
 * The path of the code repository `code`, resolved against the product repository, since git would read a relative
 * path from the folder of the session.
 */
export function codePathOf(project: Project, code: Code): string {
  return resolvePath(project.product, code.path)
}

async function missingCode(ports: Ports, project: Project): Promise<Code[]> {
  const missing: Code[] = []
  for (const code of project.profile.code) {
    if ((await gitDirOf(ports, codePathOf(project, code))) === undefined) missing.push(code)
  }
  return missing
}

/** The resolved paths of the code repositories of `project` that are in no git repository. */
export async function missingCodePaths(ports: Ports, project: Project): Promise<string[]> {
  return (await missingCode(ports, project)).map(code => codePathOf(project, code))
}

/** Refuses a code path of `project` that is in no git repository, with `tool` in the next step. */
export async function checkCodePaths(ports: Ports, project: Project, tool: string): Promise<void> {
  const [missing] = await missingCode(ports, project)
  if (missing === undefined) return
  throw new Refusal(
    `The path ${codePathOf(project, missing)} of the code repository ${missing.name} is in no git repository.`,
    `Call ${tool} again with the path of a git repository for each code repository, absolute or relative to the ` +
      'product repository.',
  )
}

export async function initProject(ports: Ports, call: Call, input: Input): Promise<string> {
  const { product, gitDir } = await productRepository(ports, input, 'project_init')
  const top = await revParse(ports, product, ['--show-toplevel'])
  if (top === undefined) {
    throw new Refusal(
      `The product path ${product} is in no checkout with a working tree, so it can hold no records.`,
      'Call project_init again with the top of a checkout of the product repository as product.',
    )
  }
  if (top !== product) {
    throw new Refusal(
      `The product path ${product} is not the top ${top} of its checkout, and the module reads the profile at the ` +
        'top of each checkout.',
      `Call project_init again with ${top} as product.`,
    )
  }
  const branch = await branchOf(ports, product)
  if (branch === undefined) {
    throw new Refusal(
      `The product checkout ${product} has a detached HEAD, as in a rebase, so the records would have no branch.`,
      `Check out the branch that is to hold the records in ${product}, then call again.`,
    )
  }
  const ledger: Ledger = { product, gitDir, branch }
  await checkNoRecords(ports, ledger)

  const index = await writeAndCommit(ports, ledger, async ports => {
    // A file that does not parse is one that this call repairs. A profile on record would lose each key that the input
    // leaves out, so it changes through profile_set. A second project_init, in this checkout or in another worktree of
    // the repository, can commit one while this call waits for the lock.
    if ((await recordedProfile(ports, product)) !== undefined) throw profileOnRecord(product)
    await checkNoRecords(ports, ledger)
    const ownerMark = textOf(input, 'owner_mark')
    const profile = checkProfile({
      project: projectNameOf(product),
      product_branch: ledger.branch,
      lanes: { first: input['first_lane'] ?? 1 },
      code: input['code'],
      gates: input['gates'],
      landing: input['landing'],
      seats: input['seats'],
      staffing: input['staffing'],
      ...(ownerMark === undefined ? {} : { owner_mark: ownerMark }),
    })
    await checkCodePaths(ports, { ...ledger, profile }, 'project_init')

    await writeYaml(ports, `${product}/${PROFILE_PATH}`, profile)
    const written = [PROFILE_PATH]
    // The owner edits these three files, so a later call leaves them as they are. The attributes keep the records in LF
    // in a checkout by Git for Windows, which writes CRLF by default. The rule for *.tmp keeps a temporary file of a
    // write that a crashed process left behind (records.ts) out of each commit.
    for (const [path, text] of [
      [GUIDANCE, GUIDANCE_STUB],
      [ATTRIBUTES, '* text=auto eol=lf\n'],
      [IGNORE, 'scratch/\n*.tmp\n'],
    ] as const) {
      if (await ports.files.exists(`${product}/${path}`)) continue
      await writeText(ports, `${product}/${path}`, text)
      written.push(path)
    }
    // From the items on disk, so a later call keeps the open items of a register that holds some.
    const index = await writeIndex(ports, { ...ledger, profile })
    return { paths: [...written, index], subject: 'Set up the pipeline records', answer: index }
  })

  return print({ paths: [PROFILE_PATH, GUIDANCE, ATTRIBUTES, IGNORE, index].map(path => `${product}/${path}`) })
}

/**
 * Refuses a repository that holds records already: a checkout whose profile names its branch, a profile in another
 * checkout that does not read, another branch than the branch of `ledger` whose commit holds a profile, or, where the
 * checkout of `ledger` holds no profile file, the remote-tracking branch of its own branch with one. A profile of the
 * checkout of `ledger` that does not read is one that project_init repairs, so a pushed copy of it on that
 * remote-tracking branch stays out of the scan.
 */
async function checkNoRecords(ports: Ports, ledger: Ledger): Promise<void> {
  const { product, gitDir, branch } = ledger
  const file = `${product}/${PROFILE_PATH}`
  const recorded = await ledgerOf(ports, product, file)
  if (recorded !== undefined) throw profileOnRecord(recorded.product)
  const other = await branchWithProfile(ports, product, (await ports.files.exists(file)) ? branch : undefined)
  if (other === undefined) return
  if (other === branch) {
    throw new Refusal(
      `The remote-tracking branch of ${branch} of the repository at ${gitDir} holds ${PROFILE_PATH}, and the ` +
        `checkout ${product} on ${branch} lacks it.`,
      `Merge that remote-tracking branch into ${branch} in ${product}, which then holds the records, and change the ` +
        'profile with profile_set.',
    )
  }
  throw new Refusal(
    `The branch ${other} of the repository at ${gitDir} holds ${PROFILE_PATH}, so the repository has a product ` +
      'branch already.',
    `Check out ${other} in a checkout of the repository, which then holds the records, and change the profile with ` +
      'profile_set.',
  )
}

function profileOnRecord(product: string): Refusal {
  return new Refusal(
    `The checkout ${product} of the product repository holds a profile in ${PROFILE_PATH} already.`,
    'Change it with profile_set, which takes the keys that change. A session outside the product repository ' +
      'selects the product with project_use.',
  )
}

export async function bind(ports: Ports, call: Call, project: Project, scope: Scope): Promise<void> {
  const now = await ports.clock.now()
  await ports.store.set(sessionKeyOf(call), { product: project.product, ...scope, at: stamp(now) })

  const keys = (await ports.store.keys()).filter(key => key.startsWith(SESSION) || key.startsWith(PROCESS_KEY))
  await Promise.all(
    keys.map(async key => {
      const at = Date.parse(String(((await ports.store.get(key)) as { at?: unknown } | null | undefined)?.at))
      // An entry with no time to read goes too, since the next bind of its session or the next project_use of its
      // process writes it again.
      if (Number.isNaN(at) || now - at > SESSION_KEEP_MS) await ports.store.delete(key)
    }),
  )
}

export async function boundOf(ports: Ports, call: Call, project: Project): Promise<Scope | undefined> {
  const entry = (await ports.store.get(sessionKeyOf(call))) as
    | { product?: unknown; lane?: unknown; prep?: unknown }
    | null
  // A session that changed its folder to another project must not write into a lane of the project it left.
  if (entry?.product !== project.product) return undefined
  if (typeof entry?.lane === 'number') return { lane: entry.lane }
  if (typeof entry?.prep === 'string') return { prep: entry.prep }
  return undefined
}
