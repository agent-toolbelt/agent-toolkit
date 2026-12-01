import { gitDirOf, writeAndCommit } from './commit'
import { checkProfile } from './models'
import type { Call, Input, Ports } from './ports'
import { readYaml, stamp, writeText, writeYaml } from './records'
import { Refusal } from './refusal'
import { writeIndex } from './registry'
import { isMapping, pathOfInput, textOf } from './schema'
import type { Profile } from './types'
import { print } from './yaml'

export type Project = { product: string; gitDir: string; profile: Profile }

/** The lane or the prep that a session is bound to. */
export type Scope = { lane: number } | { prep: string }

/** The store key of the map from the git common directory of a repository to the root of its product repository. */
const PROJECTS = 'projects'
const SESSION = 'session/'
const SESSION_KEEP_MS = 30 * 86_400_000
const INIT = 'Set the project up with the skill pipeline:init.'

// Relative to the product repository, as writeAndCommit takes them.
export const PROFILE_PATH = 'pipeline/project.yaml'
export const CONSTRAINTS = 'pipeline/constraints.md'
const IGNORE = 'pipeline/.gitignore'

const CONSTRAINTS_STUB = `# Constraints

The permanent rules of this project for its implementers and reviewers. A brief that the pipeline cuts names this file.
`

async function projectsOf(ports: Ports): Promise<Record<string, unknown>> {
  const projects = await ports.store.get(PROJECTS)
  return isMapping(projects) ? projects : {}
}

export async function productOf(ports: Ports, cwd: string): Promise<string> {
  const gitDir = await gitDirOf(ports, cwd)
  if (gitDir === undefined) throw new Refusal(`The working directory ${cwd} is in no git repository.`, INIT)
  const product = (await projectsOf(ports))[gitDir]
  if (typeof product !== 'string') throw new Refusal(`No project is set up for the repository at ${gitDir}.`, INIT)
  return product
}

export async function findProject(ports: Ports, cwd: string): Promise<Project> {
  return projectAt(ports, await productOf(ports, cwd))
}

async function projectAt(ports: Ports, product: string): Promise<Project> {
  const gitDir = await gitDirOf(ports, product)
  if (gitDir === undefined) {
    throw new Refusal(`The product path ${product} of the project is in no git repository.`, INIT)
  }
  const raw = await readYaml(ports, `${product}/${PROFILE_PATH}`)
  if (raw === undefined) throw new Refusal(`The product repository ${product} has no ${PROFILE_PATH}.`, INIT)
  return { product, gitDir, profile: checkProfile(raw) }
}

/**
 * The project of a working directory, or undefined where no project is set up, for a hook with no one to refuse. A
 * project whose records do not read is a fault, so that the failure of the hook reaches the debug log.
 */
export async function projectIn(ports: Ports, cwd: string): Promise<Project | undefined> {
  let product: string
  try {
    product = await productOf(ports, cwd)
  } catch (error) {
    if (error instanceof Refusal) return undefined
    throw error
  }
  try {
    return await projectAt(ports, product)
  } catch (error) {
    if (error instanceof Refusal) throw new Error(`The project of ${product} does not read: ${error.reason}`)
    throw error
  }
}

/** The product repository that `input` names, with its git folder, or a refusal whose next step calls `tool` again. */
export async function productRepository(
  ports: Ports,
  input: Input,
  tool: string,
): Promise<{ product: string; gitDir: string }> {
  const product = pathOfInput(input, 'product')
  // The map keeps the path for sessions in other directories, and git -C '' takes the directory of the call.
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

/** The git folder of each code repository of `profile`, or a refusal whose next step calls `tool` again. */
export async function codeGitDirs(ports: Ports, profile: Profile, tool: string): Promise<string[]> {
  const gitDirs: string[] = []
  for (const { name, path } of profile.code) {
    const gitDir = path.startsWith('/') ? await gitDirOf(ports, path) : undefined
    if (gitDir === undefined) {
      throw new Refusal(
        `The path ${path} of the code repository ${name} is no absolute path in a git repository.`,
        `Call ${tool} again with the absolute path of a git repository for each code repository.`,
      )
    }
    gitDirs.push(gitDir)
  }
  return gitDirs
}

/**
 * Maps each of `gitDirs` to `product` and drops each other entry of the product, so a session in a code repository
 * that the profile no longer names finds no project. The entries of other products stay.
 */
export async function mapRepositories(ports: Ports, product: string, gitDirs: readonly string[]): Promise<void> {
  const projects = await projectsOf(ports)
  for (const [dir, mapped] of Object.entries(projects)) {
    if (mapped === product && !gitDirs.includes(dir)) delete projects[dir]
  }
  for (const dir of gitDirs) projects[dir] = product
  await ports.store.set(PROJECTS, projects)
}

export async function initProject(ports: Ports, call: Call, input: Input): Promise<string> {
  const { product, gitDir } = await productRepository(ports, input, 'project_init')

  const { gitDirs, index } = await writeAndCommit(ports, gitDir, product, async ports => {
    // A file that does not parse is one that this call repairs. A profile on record would lose each key that the input
    // leaves out, so it changes through profile_set.
    if ((await recordedProfile(ports, product)) !== undefined) {
      throw new Refusal(
        `The product repository ${product} holds a profile in ${PROFILE_PATH} already.`,
        'Change it with profile_set, which takes the keys that change, or call profile_set with product alone to ' +
          'map its repositories again.',
      )
    }
    const ownerMark = textOf(input, 'owner_mark')
    const profile = checkProfile({
      project: projectNameOf(product),
      lanes: { first: input['first_lane'] ?? 1 },
      code: input['code'],
      gates: input['gates'],
      landing: input['landing'],
      seats: input['seats'],
      staffing: input['staffing'],
      ...(ownerMark === undefined ? {} : { owner_mark: ownerMark }),
    })
    const gitDirs = [gitDir, ...(await codeGitDirs(ports, profile, 'project_init'))]

    await writeYaml(ports, `${product}/${PROFILE_PATH}`, profile)
    const written = [PROFILE_PATH]
    // The owner edits these two files, so a later call leaves them as they are.
    for (const [path, text] of [
      [CONSTRAINTS, CONSTRAINTS_STUB],
      [IGNORE, 'scratch/\n'],
    ] as const) {
      if (await ports.files.exists(`${product}/${path}`)) continue
      await writeText(ports, `${product}/${path}`, text)
      written.push(path)
    }
    // From the items on disk, so a later call keeps the open items of a register that holds some.
    const index = await writeIndex(ports, { product, gitDir, profile })
    return { paths: [...written, index], subject: 'Set up the pipeline records', answer: { gitDirs, index } }
  })

  await mapRepositories(ports, product, gitDirs)
  return print({ paths: [PROFILE_PATH, CONSTRAINTS, IGNORE, index].map(path => `${product}/${path}`) })
}

export async function bind(ports: Ports, call: Call, project: Project, scope: Scope): Promise<void> {
  const now = await ports.clock.now()
  await ports.store.set(`${SESSION}${call.sessionId}`, { product: project.product, ...scope, at: stamp(now) })

  for (const key of await ports.store.keys()) {
    if (!key.startsWith(SESSION)) continue
    const at = Date.parse(String(((await ports.store.get(key)) as { at?: unknown } | null | undefined)?.at))
    // An entry with no time to read goes too, since the next bind of its session writes it again.
    if (Number.isNaN(at) || now - at > SESSION_KEEP_MS) await ports.store.delete(key)
  }
}

export async function boundOf(ports: Ports, call: Call, project: Project): Promise<Scope | undefined> {
  const entry = (await ports.store.get(`${SESSION}${call.sessionId}`)) as
    | { product?: unknown; lane?: unknown; prep?: unknown }
    | null
  // A session that changed its folder to another project must not write into a lane of the project it left.
  if (entry?.product !== project.product) return undefined
  if (typeof entry?.lane === 'number') return { lane: entry.lane }
  if (typeof entry?.prep === 'string') return { prep: entry.prep }
  return undefined
}
