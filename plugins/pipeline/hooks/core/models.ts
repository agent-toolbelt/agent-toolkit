import type { Option } from './plan'
import { PURPOSES, ROLES, WALK_DRAFT } from './purposes'
import { leavesRepository } from './records'
import { Refusal } from './refusal'
import { isMapping, NAME, NAME_FORM, TYPES } from './schema'
import type { Effort, Profile, Role, SeatRow } from './types'

/** The efforts of a run, which the engine takes on a request. */
export const EFFORT_LEVELS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
/** The templates of seats/templates/, each the system prompt of one kind of seat. */
export const TEMPLATES = ['adversarial', 'regular'] as const
/** The landing modes of landing.merge, each one that pipeline:closing-out-lanes holds a rule for. */
export const LANDING_MERGES: ReadonlyArray<Profile['landing']['merge']> = ['ff-only', 'squash-pr']
/** The words that a key of the profile takes, by the path of the key, the default of the plugin first. */
export const PROFILE_WORDS: {
  'choices.merges': ReadonlyArray<Profile['choices']['merges']>
  'choices.pull_requests': ReadonlyArray<Profile['choices']['pull_requests']>
  'choices.reaction': ReadonlyArray<Profile['choices']['reaction']>
  'choices.staffing': ReadonlyArray<Profile['choices']['staffing']>
  'landing.push': ReadonlyArray<Profile['landing']['push']>
} = {
  'choices.merges': ['ask', 'ready', 'host'],
  'choices.pull_requests': ['several', 'one'],
  'choices.reaction': ['ask', 'fix'],
  'choices.staffing': ['table', 'product-default'],
  'landing.push': ['ask', 'go'],
}
/** The name of a seat launcher as find-launcher.sh takes it: a plain file name, which stays inside one folder. */
const LAUNCHER = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/
/** A model as one argument of the command of a seat, with the square brackets of a context window mark. */
export const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]*$/
/** `MODEL` in words, for a refusal or a tool description. */
export const MODEL_FORM =
  'single word that starts with a digit or a letter and holds digits, letters and the marks . _ : / @ [ ] - alone'
/** The fix round that starts an agent on the escalation model, where the other rounds resume the implementer. */
export const ESCALATION = 3
/**
 * The model that a dispatch records for a run on the model of the main loop: the engine's word for the model of the
 * parent of a spawn, which the spawn hook replaces with the parent's model that the engine names.
 */
export const INHERIT = 'inherit'

/** A run that needs a model. `round` is the round of a fix. */
export type Need = { role: Role; purpose: string; taskClass?: string; task?: number; round?: number }

/**
 * The rules that give a run one value, from the most specific: the tasks and the classes of the option, the classes of
 * the profile and the run keys of the profile.
 */
type Rules<T> = {
  tasks?: Record<number, Partial<Record<Role, T>>>
  optionClasses?: Record<string, Partial<Record<Role, T>>>
  classes?: Record<string, Partial<Record<Role, T>>>
  runs?: Record<string, T>
}

type Leaf = 'integer' | 'number' | 'string'
type Shape = Leaf | [Shape] | { [key: string]: Shape }

/** A key of a shape that stands for each key of a mapping whose keys the project chooses, as the names of classes. */
const EACH = '*'
/** The end of a key of a shape that a mapping can leave out. */
const MAYBE = '?'

/**
 * The shape of a value of the type `T`, so that the type checker refuses a key that the shape or the type lacks. A type
 * keyed by each string is a dictionary, while a type whose keys are all optional, as the block of efforts, keeps its
 * keys.
 */
type ShapeOf<T> = T extends string
  ? 'string'
  : T extends number
    ? 'integer' | 'number'
    : T extends ReadonlyArray<infer Item>
      ? [ShapeOf<Item>]
      : string extends keyof T
        ? { [EACH]: ShapeOf<NonNullable<T[keyof T]>> }
        : {
            [Key in keyof T as {} extends Pick<T, Key> ? `${Key & string}${typeof MAYBE}` : Key]-?: ShapeOf<
              NonNullable<T[Key]>
            >
          }

const PROFILE: ShapeOf<Profile> = {
  project: 'string',
  product_branch: 'string',
  lanes: { first: 'integer' },
  code: [
    {
      name: 'string',
      path: 'string',
      branch: 'string',
      worktrees: 'string',
      setup: ['string'],
      resume: ['string'],
      'guidance?': 'string',
    },
  ],
  gates: { full: 'string' },
  landing: { merge: 'string', push: 'string' },
  choices: {
    merges: 'string',
    pull_requests: 'string',
    reaction: 'string',
    size_target: 'integer',
    staffing: 'string',
    trusted_accounts: ['string'],
  },
  seats: [{ name: 'string', launcher: 'string', effort: 'string', 'model?': 'string', 'templates?': ['string'] }],
  staffing: {
    floor: 'string',
    default: 'string',
    runs: { [EACH]: 'string' },
    classes: {
      [EACH]: {
        text: 'string',
        'author?': 'string',
        'host-reader?': 'string',
        'implementer?': 'string',
        'reader?': 'string',
        'reviewer?': 'string',
      },
    },
    escalation: 'string',
    'efforts?': {
      'default?': 'string',
      'runs?': { [EACH]: 'string' },
      'classes?': {
        [EACH]: {
          'author?': 'string',
          'host-reader?': 'string',
          'implementer?': 'string',
          'reader?': 'string',
          'reviewer?': 'string',
        },
      },
    },
  },
  'owner_mark?': 'string',
}

const FIX = 'Correct the profile through the skill pipeline:init.'

/** The key of `staffing.runs` that a purpose shares with the other purposes of its group. */
const GROUP_OF: Readonly<Record<string, string>> = { fix: 'implement', fold: 'plan', outline: 'plan' }

/** The keys of `staffing.runs`: each purpose outside a group and the key of each group, but the walk draft. */
const RUN_KEYS: readonly string[] = PURPOSES.filter(
  purpose => purpose !== WALK_DRAFT && !Object.hasOwn(GROUP_OF, purpose),
)

export function isEffort(value: unknown): value is Effort {
  return EFFORT_LEVELS.some(level => level === value)
}

/** The fields that a new row of the list `list` of the profile needs, in the order of the shape. */
export function rowFields(list: 'code' | 'seats'): string[] {
  return Object.keys(PROFILE[list][0]).filter(key => !key.endsWith(MAYBE))
}

// A model ranks by its name, so an id such as claude-fable-5-2 ranks as the family that its name holds.
function rank(model: string): number | undefined {
  if (model.includes('fable')) return 3
  if (model.includes('opus')) return 2
  if (model.includes('sonnet')) return 1
  if (model.includes('haiku')) return 0
  return undefined
}

/**
 * Whether two names name one model: the same text, or two names of one rank, as the record of a run and the staffing
 * name one model in two forms. A model of no known family has no rank, so only its own text matches it.
 */
export function isSameModel(a: string, b: string): boolean {
  if (a === b) return true
  const ranked = rank(a)
  return ranked !== undefined && ranked === rank(b)
}

/**
 * The model of a run under an option of the plan: the most specific rule that names one. A walk-draft runs on the model
 * of the main loop.
 */
export function modelFor(profile: Profile, option: Option, need: Need): string {
  const { staffing } = profile
  if (need.purpose === WALK_DRAFT) return INHERIT
  if (need.purpose === 'fix' && need.round === ESCALATION) return staffing.escalation
  const rules = { tasks: option.tasks, optionClasses: option.classes, classes: staffing.classes, runs: staffing.runs }
  return mostSpecific(rules, need) ?? staffing.default
}

/**
 * The effort of a run under an option of the plan, or undefined where no rule names one. A walk-draft runs on the model
 * of the main loop, so it goes at the effort of the session.
 */
export function effortFor(profile: Profile, option: Option, need: Need): Effort | undefined {
  if (need.purpose === WALK_DRAFT) return undefined
  const { efforts } = profile.staffing
  const rules = {
    tasks: option.efforts?.tasks,
    optionClasses: option.efforts?.classes,
    classes: efforts?.classes,
    runs: efforts?.runs,
  }
  return mostSpecific(rules, need) ?? efforts?.default
}

function mostSpecific<T>(rules: Rules<T>, need: Need): T | undefined {
  const { role, purpose, taskClass, task } = need
  return (
    (task === undefined ? undefined : rules.tasks?.[task]?.[role]) ??
    (taskClass === undefined ? undefined : rules.optionClasses?.[taskClass]?.[role]) ??
    (taskClass === undefined ? undefined : rules.classes?.[taskClass]?.[role]) ??
    rules.runs?.[GROUP_OF[purpose] ?? purpose]
  )
}

/**
 * What keeps the floor of the profile from admitting `model`, as the end of a sentence about the model, or undefined
 * when the floor admits it.
 */
export function floorFault(model: string, profile: Profile): string | undefined {
  const { floor } = profile.staffing
  const least = rank(floor)
  const ranked = rank(model)
  if (ranked === undefined) return `is of no known family, so the floor ${floor} cannot rank it`
  if (least === undefined) return `cannot be held to the floor ${floor}, which is of no known family`
  if (ranked < least) return `ranks below the floor ${floor}`
  return undefined
}

/**
 * `floorFault` of the model that a run starts on where `rank` places the model, and undefined where it cannot. That
 * model can be one that the profile does not name, as the model of the main loop or the model that the engine started
 * an earlier agent of the run on. Such a model is the owner's choice, so only one that ranks below the floor is
 * refused.
 */
export function startFloorFault(model: string, profile: Profile): string | undefined {
  return rank(model) === undefined ? undefined : floorFault(model, profile)
}

export function checkProfile(raw: unknown): Profile {
  const fault = faultIn(raw, PROFILE, '')
  if (fault !== undefined) throw new Refusal(fault, FIX)

  const profile = raw as Profile
  checkRunKeys(profile.staffing.runs, 'staffing.runs')
  checkEfforts(profile.staffing)
  // A floor of no known family admits no model, so the first model of the profile names it.
  for (const [key, model] of modelsOf(profile)) {
    const below = floorFault(model, profile)
    if (below !== undefined) throw new Refusal(`The model ${model} of ${key} ${below}.`, FIX)
  }
  checkSeats(profile.seats)
  // A lane holds the name of its code repository alone, so of two repositories of one name it would find the first.
  const codeNames = new Set<string>()
  for (const { name, path, worktrees, guidance } of profile.code) {
    if (codeNames.has(name)) {
      throw new Refusal(`Two code repositories have the name ${name}, so a lane could not tell them apart.`, FIX)
    }
    codeNames.add(name)
    // A relative path resolves against the product repository, so a blank one names the product repository itself.
    if (path.trim() === '') throw new Refusal(`The code repository ${name} has a blank path.`, FIX)
    // A relative folder resolves against the product repository, so a blank one, as the kit template holds, would put
    // each worktree into it.
    if (worktrees.trim() === '') throw new Refusal(`The code repository ${name} has a blank worktrees folder.`, FIX)
    // A cut joins the path to the product repository and hands the file to each agent of a lane as the notes for the
    // code repository. An absolute path or a .. segment would hand it a file from elsewhere, and a blank path names the
    // product repository itself.
    if (guidance !== undefined && (guidance.trim() === '' || leavesRepository(guidance))) {
      throw new Refusal(
        `The guidance file ${guidance} of the code repository ${name} leaves the product repository.`,
        FIX,
      )
    }
  }
  // check_record takes no blank command for a run of the gate full, so under a blank gate no lane with a complete task
  // could close without a ruling of the owner. The kit template holds one.
  if (profile.gates.full.trim() === '') {
    throw new Refusal('The command gates.full is blank, so no run of the gate full can go on record.', FIX)
  }
  // A text that pipeline:closing-out-lanes holds no rule for would leave the controller of a landing without one.
  const { merge } = profile.landing
  if (!LANDING_MERGES.some(known => known === merge)) {
    throw new Refusal(
      `The landing.merge ${merge} is none of ${LANDING_MERGES.join(', ')}, the landing modes that ` +
        'pipeline:closing-out-lanes holds a rule for.',
      FIX,
    )
  }
  // The profile is where a word of the owner enters the module, through an input or a hand edit. A word that no skill
  // holds a rule for would leave the controller with no rule for the act that its key sets.
  for (const [path, words] of Object.entries(PROFILE_WORDS)) {
    const [block, key] = path.split('.') as [keyof Profile, string]
    const word = (profile[block] as Record<string, unknown>)[key]
    if (!words.some(known => known === word)) {
      throw new Refusal(
        `The ${path} ${word} is none of ${words.join(', ')}, the words that the skills of the plugin hold a rule for.`,
        FIX,
      )
    }
  }
  if (profile.lanes.first < 1) throw new Refusal(`The first lane ${profile.lanes.first} is below 1.`, FIX)
  return profile
}

// A misspelt key, or the purpose of a group in place of its key, would staff its runs at the default with no message.
function checkRunKeys(runs: Readonly<Record<string, string>>, at: string): void {
  const run = Object.keys(runs).find(key => !RUN_KEYS.includes(key))
  if (run === undefined) return
  throw new Refusal(
    `The profile staffs the run ${run} under ${at}, and a key of ${at} is one of ${RUN_KEYS.join(', ')}, where plan ` +
      'staffs outline, plan and fold and implement staffs implement and fix.',
    FIX,
  )
}

// A level that the engine does not know would go out with each request of the run, with no check before the request,
// and a misspelt class would apply no effort and say nothing.
function checkEfforts({ classes, efforts }: Profile['staffing']): void {
  if (efforts === undefined) return
  checkRunKeys(efforts.runs ?? {}, 'staffing.efforts.runs')
  const levels: Array<[string, string]> = []
  if (efforts.default !== undefined) levels.push(['staffing.efforts.default', efforts.default])
  for (const [key, level] of Object.entries(efforts.runs ?? {})) levels.push([`staffing.efforts.runs.${key}`, level])
  for (const [name, entry] of Object.entries(efforts.classes ?? {})) {
    if (!Object.hasOwn(classes, name)) {
      throw new Refusal(
        `The profile names an effort for the class ${name} under staffing.efforts.classes, and staffing.classes ` +
          `holds no class ${name}.`,
        FIX,
      )
    }
    for (const role of ROLES) {
      const level = entry[role]
      if (level !== undefined) levels.push([`staffing.efforts.classes.${name}.${role}`, level])
    }
  }
  const [key, level] = levels.find(([, given]) => !isEffort(given)) ?? []
  if (key !== undefined) throw new Refusal(`The effort ${level} of ${key} is none of ${EFFORT_LEVELS.join(', ')}.`, FIX)
}

// The values of a row go into the command of each of its seats, and run-seat.sh fails on a wrong one hours later.
function checkSeats(rows: readonly SeatRow[]): void {
  if (rows.length === 0) {
    throw new Refusal('The seat matrix of the profile holds no row, so a review point would start no seat.', FIX)
  }
  const names = new Set<string>()
  for (const row of rows) {
    const { name, launcher, effort, model, templates } = row
    const label = `The seat row ${name}`
    if (!NAME.test(name)) {
      throw new Refusal(
        `The name ${name} of a seat row is no ${NAME_FORM}, and the name goes into the file name of each report of ` +
          'the row.',
        FIX,
      )
    }
    if (names.has(name)) {
      throw new Refusal(`Two seat rows have the name ${name}, so their seats would write the same report files.`, FIX)
    }
    names.add(name)
    if (!LAUNCHER.test(launcher)) {
      throw new Refusal(
        `The seat launcher ${launcher} is no plain file name. A launcher is a file in the folder seat-launchers of ` +
          'the config folder ($CLAUDE_CONFIG_DIR, or ~/.claude without it), and its name holds digits, dots, ' +
          'hyphens, letters and underscores alone.',
        FIX,
      )
    }
    if (!isEffort(effort)) {
      throw new Refusal(`The seat effort ${effort} is none of ${EFFORT_LEVELS.join(', ')}.`, FIX)
    }
    if (model !== undefined && !MODEL.test(model)) {
      throw new Refusal(`${label} names the model ${model}, which is no ${MODEL_FORM}.`, FIX)
    }
    if (templates === undefined) continue
    const other = templates.find(template => !TEMPLATES.some(known => known === template))
    if (other !== undefined) {
      throw new Refusal(`${label} names the template ${other}, and a template is one of ${TEMPLATES.join(', ')}.`, FIX)
    }
    if (templates.length === 0) throw new Refusal(`${label} names no template, so it would start no seat.`, FIX)
  }
}

function modelsOf({ staffing }: Profile): Array<[string, string]> {
  const models: Array<[string, string]> = [
    ['staffing.escalation', staffing.escalation],
    ['staffing.default', staffing.default],
  ]
  for (const [name, entry] of Object.entries(staffing.classes)) {
    for (const role of ROLES) {
      const model = entry[role]
      if (model !== undefined) models.push([`staffing.classes.${name}.${role}`, model])
    }
  }
  for (const [key, model] of Object.entries(staffing.runs)) models.push([`staffing.runs.${key}`, model])
  return models
}

function faultIn(value: unknown, shape: Shape, path: string): string | undefined {
  const where = path === '' ? 'The profile' : `The key ${path} of the profile`
  if (typeof shape === 'string') return TYPES[shape](value) ? undefined : `${where} is no ${shape}.`

  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return `${where} is no list.`
    for (const [index, item] of value.entries()) {
      const fault = faultIn(item, shape[0], `${path}.${index}`)
      if (fault !== undefined) return fault
    }
    return undefined
  }

  if (!isMapping(value)) return `${where} is no mapping.`
  const pathTo = (key: string): string => (path === '' ? key : `${path}.${key}`)
  const bare = (key: string): string => (key.endsWith(MAYBE) ? key.slice(0, -MAYBE.length) : key)
  const each = shape[EACH]
  if (each === undefined) {
    // A misspelt key leaves the key that it meant at its value with no message, so a seat row with the key modle runs
    // on the model of its launcher.
    const known = Object.keys(shape).map(bare)
    const unknown = Object.keys(value).find(key => !known.includes(key))
    if (unknown !== undefined) return `The profile holds the key ${pathTo(unknown)}, which a profile does not know.`
  }
  for (const key of each === undefined ? Object.keys(shape) : Object.keys(value)) {
    const canLack = each === undefined && key.endsWith(MAYBE)
    const name = canLack ? bare(key) : key
    const at = pathTo(name)
    if (!Object.hasOwn(value, name)) {
      if (canLack) continue
      return `The profile lacks the key ${at}.`
    }
    const fault = faultIn(value[name], each ?? (shape[key] as Shape), at)
    if (fault !== undefined) return fault
  }
  return undefined
}
