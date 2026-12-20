export type Role = 'author' | 'host-reader' | 'implementer' | 'reader' | 'reviewer'

/** How hard a run asks its model to think: the levels of `ModelEffort` of the engine. */
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** An entry of `checks` in the state of a lane: one run of a gate, a scan, a seat or the setup of a worktree. */
export type Check = {
  at: string
  kind: 'gate' | 'scan' | 'seat' | 'setup'
  name: string
  result: 'fail' | 'failed-run' | 'pass'
  /** The commit that the run checked. */
  head?: string
  /** The tree of `head`, for a run of the gate full, so that a pass counts for each commit that holds that tree. */
  tree?: string
  /** The command that a run of the gate `full` ran, as check_record got it. */
  command?: string
  note?: string
  /** The stage at which the run ran. A lane on record can hold checks without one. */
  stage?: string
}

/** A run of a role agent, by its reference in `dispatches` of a lane's state or of a prep's file. */
export type Dispatch = {
  /** `starting` is a run whose spawn passed its decision and whose start has no record yet. */
  state: 'ended' | 'prepared' | 'starting' | 'started'
  /**
   * The count of the dispatches of the reference, since a dispatch can take a reference again after an earlier run of
   * it ended. A record with no key reads as attempt 1.
   */
  attempt?: number
  role: Role
  model: string
  /**
   * The effort that the step hook sets on each request of the agent. A run with none goes at the effort of the
   * session.
   */
  effort?: Effort
  /**
   * The path of the brief that the prompt of the run names: relative to the product repository for a file inside it,
   * and absolute for a file outside it.
   */
  brief: string
  /**
   * The checkout of the records in which the dispatch cut its brief, absolute. The spawn compares it with the checkout
   * of the records now, and no reader resolves a path against it, so a move of the product repository makes each run
   * prepared before the move fail at its spawn on purpose. A dispatch on record can lack it, and its spawn skips the
   * comparison.
   */
  checkout?: string
  /** The agent of a run that started, or the agent that a prepared resume continues. */
  agent?: string
  /**
   * The time at which the run started, to the second as `stampToSecond` writes it, because the spec runs of two lanes
   * of a prep can start in one minute. A lane on record can hold a time to the minute. The order of one map ranks the
   * runs of one state file alone, so this time ranks the runs of several lanes against one another.
   */
  started_at?: string
  /**
   * The path of the report of the run, once one came in: relative to the product repository for a file inside it, and
   * absolute for a file outside it. A run can end with its turn and no report.
   */
  report?: string
  /** The SHA-256 of the text of plan.md that the brief of a run of a task purpose was cut from. */
  plan_digest?: string
}

/** A finding of a report. A minor one becomes a lane item, and the others start a fix round. */
export type Finding = { severity: 'critical' | 'important' | 'minor'; title: string; site: string; fix: string }

/** A file of `ledger/inbox/` of a lane, which another lane or a prep sent. */
export type InboxEntry = {
  at: string
  from: { lane: number } | { prep: string }
  /** The ruling of the sender that the note passes on. */
  ruling?: string
  text: string
}

/** The YAML head of `pipeline/register/items/<id>.md`. */
export type ItemHead = {
  id: string
  kind: 'defect' | 'idea' | 'question' | 'request' | 'residual'
  state: 'assigned' | 'closed' | 'dropped' | 'open' | 'parked'
  title: string
  origin: { by: 'agent' | 'controller' | 'owner'; at: string; lane: number | null; words: string | null }
  target: { prep: string | null; lane: number | null }
  /** A close carries its commit and a drop the owner's words, so the record shows what allowed each. */
  history: Array<{ at: string; state: ItemHead['state']; note: string; commit?: string; words?: string }>
}

/** The keys of `pipeline/lanes/<nnn>-<name>/lane.yaml`. */
export type LaneFile = {
  lane: number
  name: string
  kind: 'hotfix' | 'plan'
  prep: string | null
  /** The name of a code repository of the profile. */
  code: string
  base: string
  worktree: string
  branch: string | null
  /** The URLs of the pull requests that land the lane, from the bottom of the stack up, once lane_set recorded them. */
  pull_requests?: string[]
  /** The one URL of a lane.yaml that holds no list, which reads as a list of that URL. */
  pull_request?: string
  /**
   * The logins whose text the lane reads on its pull requests beside the trusted standing, in place of
   * choices.trusted_accounts of the profile, once lane_set recorded them. An empty list names none.
   */
  trusted_accounts?: string[]
}

/** A line of `ledger/open-items.yaml` of a lane: a minor finding of a report, or a point that the controller added. */
export type LaneItem = {
  id: string
  task?: number
  /** The purpose of the report that found the point, or `controller` for a point of `item_set`. */
  source: string
  title: string
  site: string
  fix?: string
  state: 'declined' | 'filed' | 'fixed' | 'open'
  note?: string
  /** The register item that the close of the lane filed the point as. */
  register?: string
}

/**
 * The checkout of the records and its repository: `product` is the checkout of the product repository on the product
 * branch `branch`, and `gitDir` the git directory that its worktrees share.
 */
export type Ledger = { product: string; gitDir: string; branch: string }

/** The keys of `pipeline/preps/<name>/prep.yaml`. */
export type PrepFile = {
  prep: string
  state: 'collect' | 'handed-over' | 'index' | 'parked' | 'rule' | 'scope' | 'walk'
  /** The register ids that the prep takes up. */
  scope: string[]
  /** The lanes that the prep hands over, each with the number of its lane once `lane_open` opened it. */
  lanes: Array<{ name: string; handover: string; lane: number | null }>
  next: string | null
  /** By reference, as `batch-15/-/collect/1`. */
  dispatches?: Record<string, Dispatch>
  /** In the form of the state of a lane, for the runs of the prep and the turns of a session bound to it. */
  usage?: State['usage']
}

/** A row of the seat matrix of a profile. Each template of a row is one seat of a review. */
export type SeatRow = {
  /** Names the row in the name and the report file of each of its seats. */
  name: string
  /**
   * The name of a seat launcher, a file in the folder seat-launchers of the config folder ($CLAUDE_CONFIG_DIR, or
   * ~/.claude without it).
   */
  launcher: string
  effort: string
  /** The model that the runner hands to the launcher. Without it the launcher sets its own. */
  model?: string
  /** The templates that the row runs. Without it each template of seats/templates/. */
  templates?: string[]
}

/** The keys of `pipeline/project.yaml`. */
export type Profile = {
  project: string
  /** The branch of the product repository that holds the records. */
  product_branch: string
  lanes: { first: number }
  code: Array<{
    name: string
    /** The checkout of the code repository: absolute, or relative to the product repository. */
    path: string
    branch: string
    /** The folder of the worktrees of the lanes on the repository: absolute, or relative to the product repository. */
    worktrees: string
    /** The commands that the controller runs once in a new worktree of a lane, in this order. */
    setup: string[]
    /** The commands that the controller runs in the worktree of a lane when a session takes the lane up. */
    resume: string[]
    /** The file of notes for the code repository, relative to the product repository, which each lane brief names. */
    guidance?: string
  }>
  gates: { full: string }
  landing: { merge: 'ff-only' | 'squash-pr'; push: 'ask' | 'go' }
  /** The default of the project for each choice of a lane that the message before a lane opens shows. */
  choices: {
    merges: 'ask' | 'host' | 'ready'
    pull_requests: 'one' | 'several'
    reaction: 'ask' | 'fix'
    /** The size target of a pull request, in changed lines. */
    size_target: number
    staffing: 'product-default' | 'table'
    /**
     * The logins of the accounts whose text a lane reads on its pull requests beside the owners, members and
     * collaborators of the repository and the login of gh, empty where the product names none.
     */
    trusted_accounts: string[]
  }
  seats: SeatRow[]
  staffing: {
    floor: string
    /** The model of each run that no other key of the staffing names. */
    default: string
    /** The model of a run by the key of its purpose, one of `RUN_KEYS` of models.ts. */
    runs: Record<string, string>
    /**
     * The task classes by name: under `text` what belongs to the class, in words, and beside it the model of each role
     * that the class staffs, which wins over `runs`.
     */
    classes: Record<string, { text: string } & Partial<Record<Role, string>>>
    /** The model of the third fix round. */
    escalation: string
    /**
     * The effort of a run by the keys of the model map, where a class wins over `runs` and `runs` over `default`. A run
     * that no key names goes at the effort of the session.
     */
    efforts?: {
      default?: Effort
      runs?: Record<string, Effort>
      classes?: Record<string, Partial<Record<Role, Effort>>>
    }
  }
  /**
   * The product's own definition, in words, of the questions that stay with the owner. The collectors, the controller
   * of an owner walk and the reader of a ruling draft of a lane read it in place of the general definition of the owner
   * mark.
   */
  owner_mark?: string
}

/** The YAML head of the report of a run, which the readers of a report take its status and findings from. */
export type ReportHead = {
  ref: string
  agent: string | null
  status: 'approved' | 'blocked' | 'done' | 'done-with-concerns' | 'needs-fixes' | 'needs-ruling'
  at: string
  commits: string[]
  findings: Finding[]
}

/** The deviations of an option of the outline from the profile, which the staffing of a lane records as they are. */
export type StaffingRules = {
  classes?: Record<string, Partial<Record<Role, string>>>
  tasks?: Record<number, Partial<Record<Role, string>>>
  efforts?: {
    classes?: Record<string, Partial<Record<Role, Effort>>>
    tasks?: Record<number, Partial<Record<Role, Effort>>>
  }
}

/** The keys of `ledger/state.yaml` of a lane. */
export type State = {
  stage: string
  /**
   * The SHA-256 of the text of `plan.md` that passed `plan_check`, so that an edit of the plan after the pass takes it
   * back. A lane checked before the key held a digest holds `true`, which equals no digest and so counts as no pass.
   */
  plan_checked?: string
  /** The option of the plan's outline that staffs the lane, with its deviations. */
  staffing?: {
    state: 'applied' | 'waiting'
    option: string
    /** The owner's words that applied the option. */
    words?: string
  } & StaffingRules
  /** The landed commit and the time of the lane's close. */
  closed?: { landed: string; at: string }
  /**
   * The controller of the lane: the session of the main loop that called last, the token of its process, which decides
   * who holds the lane, and the time of that call.
   */
  lease?: { session: string; token: string; at: string }
  tasks: Record<
    number,
    {
      state: 'approved' | 'complete' | 'dropped' | 'fixes' | 'open' | 'review' | 'running' | 'waiting'
      class: string
      round: number
      /** The round of the task when its newest ruling was added, so a later fix round can tell that one came after. */
      ruled_round?: number
      commits: string[]
    }
  >
  /** By reference, as `012/07/implement/1`. */
  dispatches: Record<string, Dispatch>
  /** By role, with `controller` for the main loop and `other` for an agent that no dispatch names. */
  usage: Partial<Record<Role | 'controller' | 'other', Usage>>
  checks: Check[]
  /** The names of the files in `ledger/inbox/` that the lane has seen. */
  inbox_seen: string[]
}

export type Usage = { runs: number; in: number; cache_write: number; cache_read: number; out: number }
