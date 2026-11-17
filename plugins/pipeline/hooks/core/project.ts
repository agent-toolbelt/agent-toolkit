import { gitDirOf, writeAndCommit } from './commit'
import { checkProfile } from './models'
import type { Call, Input, Ports } from './ports'
import { readYaml, stamp, writeText, writeYaml } from './records'
import { Refusal } from './refusal'
import { writeIndex } from './registry'
import { pathOfInput } from './schema'
import type { Profile } from './types'
import { print } from './yaml'

export type Project = { product: string; root: string; gitDir: string; profile: Profile }

/** The store key of the map from the git common directory of a repository to the root of its product repository. */
const PROJECTS = 'projects'
const SESSION = 'session/'
const SESSION_KEEP_MS = 30 * 86_400_000
const INIT = 'Set the project up with the skill pipeline:init.'

// Relative to the product repository, as writeAndCommit takes them.
const PROFILE = 'pipeline/project.yaml'
export const CONSTRAINTS = 'pipeline/constraints.md'
const IGNORE = 'pipeline/.gitignore'

const CONSTRAINTS_STUB = `# Constraints

The permanent rules of this project for its implementers and reviewers. A brief that the pipeline cuts names this file.
`

async function projectsOf(ports: Ports): Promise<Record<string, unknown>> {
  const projects = await ports.store.get(PROJECTS)
  const isMap = typeof projects === 'object' && projects !== null && !Array.isArray(projects)
  return isMap ? (projects as Record<string, unknown>) : {}
}

async function productOf(ports: Ports, cwd: string): Promise<string> {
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
  const raw = await readYaml(ports, `${product}/${PROFILE}`)
  if (raw === undefined) throw new Refusal(`The product repository ${product} has no ${PROFILE}.`, INIT)
  return { product, root: `${product}/pipeline`, gitDir, profile: checkProfile(raw) }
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

export async function initProject(ports: Ports, call: Call, input: Input): Promise<string> {
  const product = pathOfInput(input, 'product')
  // The map keeps the path for sessions in other directories, and git -C '' takes the directory of the call.
  if (!product.startsWith('/')) {
    throw new Refusal(
      `The product path ${String(input['product'])} is no absolute path below the root.`,
      'Call project_init again with the absolute path of the product repository.',
    )
  }
  const gitDir = await gitDirOf(ports, product)
  if (gitDir === undefined) {
    throw new Refusal(
      `The product path ${product} is in no git repository.`,
      'Call project_init again with the path of a git repository as product.',
    )
  }

  const { gitDirs, index } = await writeAndCommit(ports, gitDir, product, async ports => {
    // A file that does not parse is one that this call repairs, and the folders give the next lane once a lane exists.
    const earlier = await readYaml(ports, `${product}/${PROFILE}`).catch(() => undefined)
    const kept = (earlier as { lanes?: { first?: unknown } } | null | undefined)?.lanes?.first
    const profile = checkProfile({
      // The input names no project, so the project takes the folder name of its product repository.
      project: product.slice(product.lastIndexOf('/') + 1),
      lanes: { first: input['first_lane'] ?? (Number.isInteger(kept) ? kept : 1) },
      code: input['code'],
      gates: input['gates'],
      landing: input['landing'],
      seats: input['seats'],
      staffing: input['staffing'],
    })

    const gitDirs = [gitDir]
    for (const { name, path } of profile.code) {
      const codeGitDir = path.startsWith('/') ? await gitDirOf(ports, path) : undefined
      if (codeGitDir === undefined) {
        throw new Refusal(
          `The path ${path} of the code repository ${name} is no absolute path in a git repository.`,
          'Call project_init again with the absolute path of a git repository for each code repository.',
        )
      }
      gitDirs.push(codeGitDir)
    }

    await writeYaml(ports, `${product}/${PROFILE}`, profile)
    const written = [PROFILE]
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
    const index = await writeIndex(ports, { product, root: `${product}/pipeline`, gitDir, profile })
    return { paths: [...written, index], subject: 'Set up the pipeline records', answer: { gitDirs, index } }
  })

  const projects = await projectsOf(ports)
  for (const dir of gitDirs) projects[dir] = product
  await ports.store.set(PROJECTS, projects)
  return print({ paths: [PROFILE, CONSTRAINTS, IGNORE, index].map(path => `${product}/${path}`) })
}

export async function bind(ports: Ports, call: Call, scope: { lane: number } | { prep: string }): Promise<void> {
  const now = await ports.clock.now()
  const product = await productOf(ports, call.cwd)
  await ports.store.set(`${SESSION}${call.sessionId}`, { product, ...scope, at: stamp(now) })

  for (const key of await ports.store.keys()) {
    if (!key.startsWith(SESSION)) continue
    const at = Date.parse(String(((await ports.store.get(key)) as { at?: unknown } | null | undefined)?.at))
    // An entry with no time to read goes too, since the next bind of its session writes it again.
    if (Number.isNaN(at) || now - at > SESSION_KEEP_MS) await ports.store.delete(key)
  }
}

export async function boundOf(ports: Ports, call: Call, project: Project): Promise<{ lane?: number; prep?: string }> {
  const entry = (await ports.store.get(`${SESSION}${call.sessionId}`)) as
    | { product?: unknown; lane?: unknown; prep?: unknown }
    | null
  const bound: { lane?: number; prep?: string } = {}
  // A session that changed its folder to another project must not write into a lane of the project it left.
  if (entry?.product !== project.product) return bound
  if (typeof entry?.lane === 'number') bound.lane = entry.lane
  if (typeof entry?.prep === 'string') bound.prep = entry.prep
  return bound
}
