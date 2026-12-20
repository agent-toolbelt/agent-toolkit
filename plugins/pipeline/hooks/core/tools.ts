import { CHECK_KINDS, CHECK_RESULTS, closeLane, closeTask, OUTCOMES, recordCheck } from './closes'
import { dispatch, LANE_KIT_PURPOSES, PREP_KIT_PURPOSES, runOf } from './dispatch'
import { sendInbox } from './inbox'
import { PULL_REQUEST_FORM } from './landing'
import { createWorktree, LANE_KINDS, moveStage, openLane, parseRef } from './lanes'
import { EFFORT_LEVELS, LANDING_MERGES, MODEL_FORM, PROFILE_WORDS, rowFields, TEMPLATES } from './models'
import { LANE_SET_KEYS, setLane } from './moves'
import { checkPlan, RECOMMENDED } from './plan'
import type { Call, Input, Ports } from './ports'
import { PREP_STATES, setPrep } from './preps'
import { setProfile } from './profile'
import { boundOf, initProject, type Project } from './project'
import { PURPOSES, ROLES } from './purposes'
import { joinWith, REPO_FORM } from './records'
import { addItem, KINDS, ORIGINS, setItem, STATES } from './registry'
import { REPORT_STATUSES, statusesOf } from './reportform'
import { ITEM_STATES, PASS_STATES, SEVERITIES, setLaneItem, submitReport } from './reports'
import { addRuling, ANSWER_WORDS, MARKS, NEEDED, recordRulings, RULERS } from './rulings'
import { COMMIT_DIGITS, NAME_FORM } from './schema'
import { POINTS, SEAT_CHOICES, seatCommands } from './seats'
import { projectOfCall, useProduct } from './selection'
import { apply, propose } from './staffing'
import { statusText } from './status'

export type ToolDef = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  /**
   * A role agent of the plugin, a subagent of one of the five agent types of the roles, is offered the tool and may
   * call it, but for the host reader, which holds the tools that its definition lists. A subagent of another type is
   * offered no pipeline tool, apart from a fork, which keeps the list of the loop that it forks from.
   */
  isForRoleAgents: boolean
  run(ports: Ports, call: Call, input: Input): Promise<string>
}

type Operation = (ports: Ports, project: Project, call: Call, input: Input) => Promise<string>

function inProject(operation: Operation): ToolDef['run'] {
  return async (ports, call, input) => operation(ports, await projectOfCall(ports, call), call, input)
}

/**
 * The binding is the main loop's, which can look at another lane than the one that a role agent works in, so a role
 * agent's lane comes from its dispatch alone, and a run of a prep has none.
 */
async function laneOfCall(ports: Ports, project: Project, call: Call): Promise<number | null> {
  if (call.agentId !== undefined) {
    const run = await runOf(ports, call.agentId, project.product)
    return run === undefined ? null : (parseRef(run.ref).lane ?? null)
  }
  const bound = await boundOf(ports, call, project)
  return bound !== undefined && 'lane' in bound ? bound.lane : null
}

const LANE = { type: 'integer' }
const CODE_NAME = { type: 'string', description: 'The name of a code repository in project.yaml.' }
const STRINGS = { type: 'array', items: { type: 'string' } }

/** The fields of a row of code in project_init and profile_set. */
const CODE_ROW = {
  name: { type: 'string' },
  path: { type: 'string', description: 'The absolute path, or the path relative to the product repository.' },
  branch: { type: 'string', description: 'The default branch.' },
  worktrees: {
    type: 'string',
    description:
      'The folder of the worktrees of the lanes on the repository, absolute or relative to the product repository.',
  },
  setup: { ...STRINGS, description: 'The commands that the controller runs once in a new worktree, in this order.' },
  resume: {
    ...STRINGS,
    description: 'The commands that the controller runs in the worktree of a lane when a session takes the lane up.',
  },
  guidance: {
    type: 'string',
    description:
      'The path, relative to the product repository, of a file of notes for the code repository, which each lane ' +
      'brief names.',
  },
}

const LAUNCHER_FILE =
  'The file name of a seat launcher in the folder seat-launchers of the config folder ($CLAUDE_CONFIG_DIR, or ' +
  '~/.claude without it)'

/** Whom landing/pull-request.sh trusts beside the accounts of a list of trusted accounts. */
const TRUSTED_STANDING = 'the owners, members and collaborators of the repository and the login of gh'

/** The fields of a row of seats in project_init and profile_set. */
const SEAT_ROW = {
  name: {
    type: 'string',
    description: `A ${NAME_FORM}. Each seat of the row and its report file take the name <template>-<name>.`,
  },
  launcher: { type: 'string', description: `${LAUNCHER_FILE}.` },
  effort: { type: 'string', enum: [...EFFORT_LEVELS] },
  model: {
    type: 'string',
    description: 'The model that goes to the launcher as --model. Without it the launcher sets its own.',
  },
  templates: {
    type: 'array',
    items: { type: 'string', enum: [...TEMPLATES] },
    description: 'Without it each template.',
  },
}

/** The keys of the block choices in project_init and profile_set. */
const CHOICES = {
  merges: {
    type: 'string',
    enum: [...PROFILE_WORDS['choices.merges']],
    description:
      "The merges of the pull requests of a lane. ask: on the owner's word for each merge. ready: once the host " +
      'shows a pull request ready. host: on the host, with no merge of the controller.',
  },
  pull_requests: {
    type: 'string',
    enum: [...PROFILE_WORDS['choices.pull_requests']],
    description: 'The pull requests of a lane. several: as the plan cuts them by meaning. one: one for the lane.',
  },
  reaction: {
    type: 'string',
    enum: [...PROFILE_WORDS['choices.reaction']],
    description:
      'The reaction to a review, a comment or a failed check on a pull request. ask: a question before the ' +
      'reaction. fix: the triage and the fix with no word.',
  },
  size_target: { type: 'integer', description: 'The size target of a pull request, in changed lines.' },
  staffing: {
    type: 'string',
    enum: [...PROFILE_WORDS['choices.staffing']],
    description:
      'The staffing of a lane. table: the staffing table after the outline, and a stop. product-default: the ' +
      'option product-default with no stop.',
  },
  trusted_accounts: {
    ...STRINGS,
    description:
      `The logins whose text a lane reads on its pull requests beside ${TRUSTED_STANDING}, as a review bot. An empty ` +
      'list names none. A lane takes a list of its own with lane_set.',
  },
}

const TARGET = {
  type: 'object',
  description: 'The prep, the lane or both that take the item up.',
  properties: {
    prep: { type: ['string', 'null'] },
    lane: { type: ['integer', 'null'] },
  },
}

/** The lane and the prep of dispatch and ruling_add, of which `laneOrPrep` takes one. */
const LANE_OR_PREP = {
  lane: { ...LANE, description: 'Give lane or prep.' },
  prep: { type: 'string', description: 'Give lane or prep.' },
}

/** The end of the description of each tool of the main loop that a lease of a lane holds back. */
const HELD = ' Refuses a lane that another process holds, as lane_open describes.'

/** The end that `releasedClaim` gives a starting run, in dispatch and status. */
const CLAIM_END = 'where its task closed or the pass of plan_check no longer covers it'

/** The form of an entry of `staffing.classes`, in project_init and profile_set. */
const CLASS_ENTRY =
  'An entry of classes holds text, which says in words what belongs to the class, and the model of each role that ' +
  `the class staffs under the name of the role: ${joinWith(ROLES, 'or')}.`

/** What `givenBack` gives back for a run that `endPrepared` ends, in plan_check and staffing_apply. */
const GIVEN_BACK =
  'a task whose implement and fix runs never started goes back to open, and a fix round that never started gives ' +
  'its round back'

/** The table of the tasks under an option, in staffing_propose and staffing_apply. */
const TASK_TABLE =
  'one row per task of the outline, in its order, with the task, its title, its class and the models of its ' +
  'implementer and its reviewer, and under efforts the effort of each of the two where the staffing names one'

export const TOOLS: ToolDef[] = [
  {
    name: 'check_record',
    description:
      "Records a run of a gate, a scan, a seat or the setup of a lane in the checks of the lane's state, with its " +
      'time and the stage at which it ran, and in the journal, and answers the check and the next step. A pass at ' +
      'landing answers no move to close-out: the step of the pull requests where lane.yaml names them, and the step ' +
      'of the stage otherwise. status and lane_stage weigh the checks of the current stage. A check with no stage ' +
      'counts at each stage until a later run of the same kind and name replaces it. A run of the gate full needs ' +
      'command, which the check records. Such a run with head also records the tree of the head, as git prints it ' +
      'in the worktree of the lane, so that a pass counts for each commit that holds that tree, and the call refuses ' +
      'a head whose tree git does not give there and records nothing. Makes no commit, and the next commit of the ' +
      'lane takes the records.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        kind: { type: 'string', enum: [...CHECK_KINDS] },
        name: {
          type: 'string',
          description:
            'A gate of the profile such as full, a scan, a seat by its name in the answer of seat_commands such as ' +
            'regular-default, or setup for the setup of a lane.',
        },
        result: {
          type: 'string',
          enum: [...CHECK_RESULTS],
          description: 'failed-run for a run that ended before it gave a result, such as a seat on a usage limit.',
        },
        head: {
          type: 'string',
          description:
            'The commit that the run checked. For a run of the gate full, a commit of ' +
            `${COMMIT_DIGITS} that the worktree of the lane holds, as git rev-parse prints the commit that the gate ` +
            'ran on, and the call refuses a name such as HEAD or a branch there.',
        },
        command: { type: 'string', description: 'The command that ran, which a run of the gate full needs.' },
        note: { type: 'string', description: 'What the run showed, such as the failing test.' },
        stage: {
          type: 'string',
          description:
            "One of the stages of the lane's kind, for a run of an earlier stage such as the retry of a seat of " +
            "review point 1, and the lane's stage when left out.",
        },
      },
      required: ['lane', 'kind', 'name', 'result'],
    },
    isForRoleAgents: false,
    run: inProject(recordCheck),
  },
  {
    name: 'create_worktree',
    description:
      'Makes the worktree of a lane before lane_open: the branch name, from the default branch of the code ' +
      'repository code, in the worktree <worktrees>/<name>, where worktrees of the code row resolves against the ' +
      'product repository, through one git worktree add in the checkout of the repository. Answers the absolute ' +
      'path of the worktree under worktree, the branch under branch and the setup commands of the row under setup. ' +
      'lane_open then takes worktree of the answer. After lane_open, run each setup command in the worktree in your ' +
      'own shell, in the order of the list, and record the run with check_record, kind setup and name setup, where ' +
      'the list holds a command. Refuses a code that the profile lacks, a name that lane_open refuses, and a ' +
      `worktree path that is no ${REPO_FORM}, each before any git call. A refusal of git, as for a branch or a ` +
      'folder that exists, names the words of git. Writes no record and makes no commit, since the lane does not ' +
      'exist yet.',
    inputSchema: {
      type: 'object',
      properties: {
        code: CODE_NAME,
        name: {
          type: 'string',
          description:
            `A ${NAME_FORM}. The name of the lane that lane_open opens next. The branch and the folder of the ` +
            'worktree take it.',
        },
      },
      required: ['code', 'name'],
    },
    isForRoleAgents: false,
    run: inProject(createWorktree),
  },
  {
    name: 'dispatch',
    description:
      'Prepares the run of a role agent of a lane or a prep, the one way to start one. Takes the brief file of the ' +
      "call as it stands, or else cuts the brief from the template file of the call, or else from the kit's template " +
      'of the purpose. The kit has templates for these purposes of a lane: ' +
      `${joinWith(LANE_KIT_PURPOSES, 'and')}, and of a prep: ${joinWith(PREP_KIT_PURPOSES, 'and')}. A cut fills each ` +
      '{{slot}} from the records and from slots, the values of the call that no record holds, as ' +
      'pipeline:running-lanes describes. A run of a lane with brief or template, or a walk-draft of a lane, gets a ' +
      'wrapper brief that names the guidance of the project, the worktree, the instruction files and that brief, and ' +
      'the record and the prompt ' +
      'name the wrapper. A run of a prep gets no wrapper. A cut writes the brief into the folder of the task for an ' +
      'implement, into scratch/briefs/ for another run of a lane, and into briefs/ of the prep, which the next ' +
      'prep_set commits. Records the dispatch as prepared ' +
      'with its attempt, role, model, effort, brief and the checkout of the records, sets the task of an ' +
      'implement or a fix to running, adds a journal line for a lane and binds the session to the lane or the prep. ' +
      'It makes no commit, and the next commit of the folder takes the records. A run is prepared after the ' +
      'dispatch, starting while its spawn runs, started once the spawn recorded its agent, and ended after its ' +
      'report or an end. A ' +
      `start that the engine denies goes back to prepared, or ends ${CLAIM_END}. Refuses a run of ` +
      "a lane while its staffing waits for the owner's words, and a task purpose before a pass of plan_check for the " +
      'current text of plan.md. Refuses a writer run, a run of the role implementer, while another writer run in ' +
      'this lane or another open lane of the worktree is prepared, starting or started, unless reason passes it, and ' +
      'with or without reason while another process holds such a lane. An implement or a fix waits for the ' +
      'dependencies of its task, a fix for an implement on record that started or waits to start, and a review or a ' +
      'rereview for the report of the newest implement or fix of its task, where one is on record. Answers the ' +
      'reference, the attempt, the ' +
      'action (resume or start), the agent type, the model, the effort where the staffing names one, which the ' +
      'pipeline sets on each request of the agent, the one-line prompt, for a resume the agent, for a collect that ' +
      'wrote collector-common.md its path as common, and last next, the line that ends the turn after the launch, ' +
      'which the answers of a walk-draft and of a delegated-rulings dispatch leave out, since the walk can open in ' +
      'that turn. Pass the prompt to the Agent tool with the agent ' +
      'type and no model, or for a resume to that agent with SendMessage. Lines that a caller adds go under the ' +
      'first line, since the spawn checks that line against the dispatch on record. The spawn starts a run of a lane ' +
      'in the worktree of the lane, and a resume keeps the folder of its first start, but the spec of a lane of a ' +
      'prep that hands over more than one lane starts in the folder of the session.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        ...LANE_OR_PREP,
        purpose: {
          type: 'string',
          enum: [...PURPOSES],
          description: 'It fixes the role, and the purpose other takes it from role.',
        },
        task: { type: 'integer', description: 'Needed for fix, implement, rereview and review.' },
        role: { type: 'string', enum: [...ROLES], description: 'For the purpose other.' },
        brief: {
          type: 'string',
          description: 'The absolute path of a filled brief, taken as it stands, with no template and no slots.',
        },
        template: {
          type: 'string',
          description:
            "The absolute path of a template with {{slot}} placeholders in place of the kit's template, needed " +
            'without brief for a purpose with no kit template.',
        },
        slots: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description:
            'The values of the template slots that no record fills, by slot name, each a text that is not blank.',
        },
        fresh: {
          type: 'boolean',
          description:
            'Starts a new agent where the dispatch would resume one. With fresh a fix takes its round again while ' +
            'the dispatch of that round is prepared, and a fold, an outline, a plan or a spec takes the ' +
            'reference of its newest dispatch again while that dispatch is prepared.',
        },
        reason: {
          type: 'string',
          description:
            'Why a writer run goes ahead past another writer run of the worktree that will not start or that ended ' +
            'without its record. Each writer run that it passes ends, in each lane of the worktree, with a journal ' +
            "line for the owner's eye. A fix with reason takes its prepared round again and keeps its round number. " +
            'Its action is resume only where an implementer of the task started, and never in the third round. A ' +
            'rereview takes its round again while its run is starting or started with no report.',
        },
      },
      required: ['purpose'],
    },
    isForRoleAgents: false,
    run: inProject(dispatch),
  },
  {
    name: 'inbox_send',
    description:
      'Leaves a note in the inbox of a lane of the project as ledger/inbox/<time>-<sender>.yaml and commits the ' +
      'file. The sender is the lane or the prep that the session is bound to. The lane gets the note in the answer ' +
      'of the next of three calls of its main loop: lane_stage, status with the lane, or task_close. That call adds ' +
      'the journal line of the note. Answers the path of the note.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'integer', description: 'The lane that gets the note.' },
        text: { type: 'string', description: 'The note, such as a landing that the lane has to rebase onto.' },
        ruling: { type: 'string', description: 'The id of the ruling of the sender that the note passes on.' },
      },
      required: ['to', 'text'],
    },
    isForRoleAgents: false,
    run: inProject(sendInbox),
  },
  {
    name: 'item_set',
    description:
      'Adds a lane item to ledger/open-items.yaml of a lane, or changes the item that id names. A new item needs ' +
      'title and site, takes the next M- id and is open unless state says otherwise. A change sets the fields that ' +
      'the call gives and keeps the others. Null in task clears the task, and null or a blank text in note clears ' +
      'the note. Adds a journal line and answers the id and the state of the item. Makes no commit, and the next ' +
      'commit of the lane takes the records along.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        id: { type: 'string', description: 'The id of the item to change, as M-03. Without it the call adds an item.' },
        title: { type: 'string', description: 'One line on the point.' },
        site: { type: 'string', description: 'Where the point is, by symbol, as orders::sort_key.' },
        task: { type: ['integer', 'null'], description: 'The task that the point belongs to.' },
        state: { type: 'string', enum: [...ITEM_STATES] },
        note: { type: ['string', 'null'], description: 'Why the item changes, such as the reason of a decline.' },
      },
      required: ['lane'],
    },
    isForRoleAgents: false,
    run: inProject(setLaneItem),
  },
  {
    name: 'lane_close',
    description:
      'Closes a lane whose tasks are each complete or dropped, at the commit that landed it. With a complete task, ' +
      'the call reads the tree of the commit in the worktree of the lane and refuses a commit whose tree git does ' +
      'not give there, before it reads a ruling. The newest run of the gate full that counts for the commit then ' +
      'needs to pass, a run whose tree is that tree or a run with no tree at that commit, or the call names a ' +
      "ruling of the owner's words, and such a close gets a journal line for the owner's eye. A run counts only " +
      'under the command of gates.full at the close. Closes each id in delivers of a complete task that ' +
      'the register holds as open or assigned, and leaves the others. Opens each item assigned to the lane that no ' +
      'complete task delivered, with no target and a history line. Files each open lane item as a register ' +
      'residual, ends each prepared dispatch, records the close with a journal line and commits the lane with the ' +
      'register files. The close keeps the lease of its session until the next turn of its main loop counts in the ' +
      'use of the lane. Answers the landed commit, the filed points with their register ids, each id of delivers ' +
      'that it left with its state, the ids that it opened under opened, the rulings and journal lines for the ' +
      "owner's eye under eye and eye_journal, and under usage the totals by role from the state under roles and the " +
      'sums of the run lines of the journal by model under models, with the four token classes and the parts of ' +
      'the cache writes for five minutes and for one hour, as status answers them under use.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        landed: { type: 'string', description: `The commit that landed the lane, of ${COMMIT_DIGITS}.` },
        ruling: {
          type: 'string',
          description: "The id of a ruling of the owner's words that lets the lane close without the full gate.",
        },
      },
      required: ['lane', 'landed'],
    },
    isForRoleAgents: false,
    run: inProject(closeLane),
  },
  {
    name: 'lane_open',
    description:
      'Opens a lane in the project. Takes the next lane number, writes pipeline/lanes/<nnn>-<name>/ with lane.yaml, ' +
      'ledger/state.yaml at the stage open and the first journal line, and commits the folder. With prep it writes ' +
      "the number into the prep's row of the lane and commits prep.yaml with the folder. The state holds the lease " +
      'of the session and its process. Binds the session to the lane and answers the number, the folder and the ' +
      'stages of the kind. The main loop of one process at a time holds a lane through the lease, which names the ' +
      'session, the process and the time of its last turn or writing call on the lane. The first call of the main ' +
      'loop on a free lane takes the lease, and each later writing call of that process refreshes it. The lease ' +
      'stays over a /clear and over a reload of the plugin. Another process is refused each writing call on the ' +
      'lane, with the holder and that time named. A take through status moves the lease to the session of the call ' +
      "on the owner's word. From a session of another process it marks the move for the owner's eye and sets each " +
      'starting run of the lane back to prepared or ends it, and from a session of the same process it moves the ' +
      'lease alone. A session end other than a /clear releases the leases of its process, except after a resume ' +
      'the lease of a lane with a starting run, and a lease that the release had no time for stays for take.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: `A ${NAME_FORM}. The folder of the lane takes it.`,
        },
        kind: {
          type: 'string',
          enum: [...LANE_KINDS],
          description: 'A hotfix lane leaves out the stages that kit/stages.yaml of the plugin skips for hotfix.',
        },
        code: CODE_NAME,
        worktree: {
          type: 'string',
          description:
            `The absolute path of the worktree of that code repository, a ${REPO_FORM}, at the top of its ` +
            'checkout, as create_worktree answers it.',
        },
        base: {
          type: 'string',
          description:
            `The commit that the lane starts from, of ${COMMIT_DIGITS}, as git rev-parse prints it. The call ` +
            'refuses a text that is no such commit and a commit that the HEAD of the worktree does not descend ' +
            "from. Without it the merge base of the worktree's HEAD and the default branch of the code repository.",
        },
        branch: {
          type: 'string',
          description:
            'The branch of the lane in the worktree. Without it the branch that the worktree holds, or none for a ' +
            'worktree with a detached HEAD.',
        },
        prep: {
          type: 'string',
          description: 'The prep that handed the lane over, whose lanes hold a row of the name of the lane.',
        },
      },
      required: ['name', 'kind', 'code', 'worktree'],
    },
    isForRoleAgents: false,
    run: inProject(openLane),
  },
  {
    name: 'lane_set',
    description:
      'Moves a lane to another worktree of its code repository, records the pull requests that land the lane, ' +
      'records the base of the lane after a restack, or records the trusted accounts of the lane. A call names one ' +
      `of ${joinWith(LANE_SET_KEYS, 'and')}. ` +
      'On an open lane, a call with the worktree on ' +
      'record answers changed as an empty list before the lease and the checks of the move, and writes nothing. ' +
      'Refuses a lane with a run that is prepared, starting or started. Writes the worktree into lane.yaml, and its ' +
      'branch where lane.yaml holds none, so each later move keeps that branch. Adds a journal line with both ' +
      'worktrees and commits the lane folder. ' +
      'Answers the changed keys under changed and the origin URL of the worktree under origin, with the user, the ' +
      'password, the query and the fragment of a URL with a scheme taken out, or null where git names no origin. ' +
      'A call with pull_requests reads no run of the lane. It refuses a closed lane, an empty list and a list with a ' +
      `text that is no ${PULL_REQUEST_FORM}, writes the list into lane.yaml beside the keys that the file holds, ` +
      'adds a journal line with the URLs and commits the lane folder. It answers changed and pull_requests, one ' +
      'entry per URL with url and the commands read, watch and text, as status does. A second call replaces the ' +
      'list. ' +
      'A call with base reads no run of the lane. It refuses a closed lane, a text that is no commit of ' +
      `${COMMIT_DIGITS}, a worktree of the lane with a detached HEAD or on another branch than the one of the lane, ` +
      'and a base that the HEAD of that worktree does not descend from. It writes the base into lane.yaml beside the ' +
      'keys that the file holds, adds a journal line with the base and the base before it, commits the lane folder ' +
      'and answers changed and base. ' +
      'A call with trusted_accounts reads no run of the lane. It refuses a closed lane and a list with a blank ' +
      'text, writes the list into lane.yaml beside the keys that the file holds, adds a journal line with the list ' +
      'and commits the lane folder. It answers changed and, for a lane with pull requests on record, pull_requests ' +
      'as status does. A second call replaces the list.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        worktree: {
          type: 'string',
          description:
            `The absolute path of the new worktree, a ${REPO_FORM}, at the top of its checkout, as lane_open takes ` +
            'it.',
        },
        pull_requests: {
          ...STRINGS,
          description:
            'The URLs of the pull requests that land the lane, from the bottom of the stack up, each a ' +
            `${PULL_REQUEST_FORM}, as gh pr create printed them, and a list of one for a lane with one pull request.`,
        },
        base: {
          type: 'string',
          description:
            `The commit that the lane stands on after a restack, of ${COMMIT_DIGITS}, as git rev-parse prints it.`,
        },
        trusted_accounts: {
          ...STRINGS,
          description:
            `The logins whose text the lane reads on its pull requests beside ${TRUSTED_STANDING}, in place of ` +
            'choices.trusted_accounts of the profile. An empty list names none.',
        },
      },
      required: ['lane'],
      additionalProperties: false,
    },
    isForRoleAgents: false,
    run: inProject(setLane),
  },
  {
    name: 'lane_stage',
    description:
      'Moves a lane to a stage of its kind, adds a journal line and commits the lane. A move to another stage than ' +
      'the next one needs a reason, and so does a move out of a stage whose newest run of a gate, a scan, a seat or ' +
      'the setup there failed. No reason lifts two refusals: a forward move that leaves or skips spec before the ' +
      'last line of spec.md that is not blank is SPEC COMPLETE, and one that leaves or skips plan before plan_check ' +
      'passed for the current text of plan.md and its last such line is PLAN COMPLETE. A move with a reason gets a ' +
      "journal line for the owner's eye, and the line and the answer name each failed check that the reason passed " +
      'under failed_checks. Answers the stage, its skill and the unseen inbox entries, each with a journal line. ' +
      'lane_open and status answer the stages of the kind.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        to: { type: 'string', description: "The id of a stage of the lane's kind." },
        reason: {
          type: 'string',
          description: 'Why the lane leaves the order of the stages, or leaves its stage past a failed check.',
        },
      },
      required: ['lane', 'to'],
    },
    isForRoleAgents: false,
    run: inProject(moveStage),
  },
  {
    name: 'plan_check',
    description:
      'Checks plan.md of a lane against the register, the full gate of the profile and the tasks of its state, and ' +
      'refuses with the faults by task. A plan that cuts its tasks into pull requests has the faults of its block ' +
      'pull_requests named by row. Refuses while the staffing is not applied. A check that ' +
      'faults takes back an earlier pass. A pass ends each prepared run of a task purpose whose brief was cut from ' +
      `another text of plan.md: ${GIVEN_BACK}. A pass also adds each new task to the state as open, removes each ` +
      'open task with no entry, no dispatch and no ruling in force, records the SHA-256 of the text, adds a journal ' +
      'line, and answers the task table and the ended runs under ended. The pass holds for that text alone, so a ' +
      'change of plan.md after it needs plan_check again. Makes no commit.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: { lane: LANE },
      required: ['lane'],
    },
    isForRoleAgents: false,
    run: inProject(checkPlan),
  },
  {
    name: 'prep_set',
    description:
      'Starts a prep at the state that the call gives, or at collect without one, or changes it. Writes ' +
      'pipeline/preps/<name>/prep.yaml with the fields that the call gives and keeps the others. scope_add and ' +
      'scope_remove take register ids. Each id that enters the scope becomes assigned to the prep in the register. ' +
      'Each id that leaves it becomes open again with no target, except one that an open lane holds, which stays ' +
      'assigned to that lane. Commits the folder of the prep with the changed register files and ' +
      'answers the name of the prep and the paths that changed, such as lanes.<name>.handover.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description:
            `A ${NAME_FORM} with a letter or a hyphen in it, since a reference reads digits alone as a lane number, ` +
            'and the folder of the prep takes it.',
        },
        state: { type: 'string', enum: [...PREP_STATES] },
        scope_add: {
          ...STRINGS,
          description: 'The register ids that enter the scope, each open or assigned. An id of the scope stays.',
        },
        scope_remove: { ...STRINGS, description: 'The register ids of the scope that leave it.' },
        lanes: {
          type: 'array',
          description:
            'The lanes that the prep hands over, as rows by name. A row of a name on record changes the fields that ' +
            'it gives and keeps the others, and a row of a new name follows the rows on record.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'The name that lane_open gets for the lane.' },
              handover: {
                type: 'string',
                description: 'The file of the handover note in the folder of the prep. A row of a new name needs it.',
              },
              lane: {
                type: ['integer', 'null'],
                description: 'The number of the lane, which lane_open with prep writes.',
              },
            },
            required: ['name'],
          },
        },
        lanes_remove: { ...STRINGS, description: 'The names of the rows of lanes that leave the prep.' },
        next: { type: ['string', 'null'], description: 'The next step of the prep. null or a blank text clears it.' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    isForRoleAgents: false,
    run: inProject(setPrep),
  },
  {
    name: 'profile_set',
    description:
      'Changes pipeline/project.yaml in the checkout on product_branch by the keys that the call gives. A key left ' +
      'out keeps its value, and choices, gates, landing and staffing change key by key. A profile without the block ' +
      'choices takes its six keys in one call. code and seats take rows by name: a row on record changes the ' +
      'fields that it gives, a list field that it gives (resume, setup, templates) replaces that list, and a new row ' +
      'needs the fields of project_init. code_remove and seats_remove take names. null clears a key that can be ' +
      'empty, as an entry of staffing.classes or staffing.runs, and owner_mark whether or not the profile holds it. ' +
      'The result passes the profile check of project_init, while the profile on record may fail it, so a call can ' +
      'repair it, and a profile without project takes the folder name of the product repository. A change of the ' +
      'path of a code repository is checked against its open lanes and refused while one holds a run that has not ' +
      'ended. Each open lane of the repository then moves to a worktree of the new path with lane_set, and dispatch ' +
      'refuses its runs until then. A change of gates.full takes back the pass of plan_check of each open lane. A ' +
      'change under staffing ends the prepared task runs of each open lane, as staffing_apply describes. Each ' +
      'changed lane gets a journal line with the ended runs under ended. Commits project.yaml with the folder of ' +
      'each changed lane, and a call that changes nothing writes nothing. Answers the changed paths under changed, ' +
      'the origin URL of each moved code repository by name under origin, as lane_set answers it, the lanes whose ' +
      'pass it took back under plan_check and the ended runs under ended.',
    inputSchema: {
      type: 'object',
      properties: {
        product: {
          type: 'string',
          description:
            'The absolute path of any checkout of the product repository, for this one call, and without it the ' +
            "session's product.",
        },
        code: {
          type: 'array',
          description: 'Code repositories as rows by name.',
          items: {
            type: 'object',
            properties: { ...CODE_ROW, guidance: { ...CODE_ROW.guidance, type: ['string', 'null'] } },
            required: ['name'],
          },
        },
        code_remove: { ...STRINGS, description: 'The names of the code repositories that leave the profile.' },
        gates: { type: 'object', description: 'The keys of gates that change, as full.' },
        landing: {
          type: 'object',
          description:
            'The keys of landing that change, as merge or push, where push takes ' +
            `${joinWith(PROFILE_WORDS['landing.push'], 'or')}.`,
        },
        choices: {
          type: 'object',
          properties: CHOICES,
          description:
            'The keys of choices that change, the defaults of the project for the choices of a lane. A profile ' +
            'without the block takes its six keys in one call.',
        },
        seats: {
          type: 'array',
          description: 'Rows of the seat matrix by name.',
          items: {
            type: 'object',
            properties: {
              ...SEAT_ROW,
              model: { ...SEAT_ROW.model, type: ['string', 'null'] },
              templates: { ...SEAT_ROW.templates, type: ['array', 'null'] },
            },
            required: ['name'],
          },
        },
        seats_remove: { ...STRINGS, description: 'The names of the rows of the seat matrix that leave it.' },
        staffing: {
          type: 'object',
          description:
            `The keys of the staffing block that change, in the form of kit/project.yaml of the plugin. ${CLASS_ENTRY}`,
        },
        first_lane: { type: 'integer', minimum: 1, description: 'The number of the first lane, as lanes.first.' },
        owner_mark: {
          type: ['string', 'null'],
          description:
            "The product's own definition, in words, of the questions that stay with the owner. null or a blank " +
            'text clears it, after which the general definition of the owner-item skills holds.',
        },
      },
      additionalProperties: false,
    },
    isForRoleAgents: false,
    run: setProfile,
  },
  {
    name: 'project_init',
    description:
      'Sets up the records of a project under pipeline/ of its product checkout: project.yaml from the input, with ' +
      'the branch of the product checkout as product_branch, a stub of guidance.md, a .gitattributes that keeps LF ' +
      'line endings, a .gitignore with the rules for scratch/ and *.tmp, and the register index. project.yaml holds ' +
      'under choices the defaults of the project for the choices of a lane. It leaves guidance.md, the ' +
      '.gitattributes or the .gitignore that exists as it is, and writes a project.yaml of the product checkout that ' +
      'does not parse anew. Commits what it wrote on the branch of the product checkout and answers the paths. It ' +
      'selects no product, so a session outside the product repository then selects it with project_use.',
    inputSchema: {
      type: 'object',
      properties: {
        product: {
          type: 'string',
          description:
            'The absolute path of the top of the product checkout, whose branch is to hold the records of the ' +
            'project.',
        },
        code: {
          type: 'array',
          description: 'One entry per code repository.',
          items: { type: 'object', properties: CODE_ROW, required: rowFields('code') },
        },
        gates: {
          type: 'object',
          properties: { full: { type: 'string', description: 'The command of the full gate.' } },
          required: ['full'],
        },
        landing: {
          type: 'object',
          properties: {
            merge: { type: 'string', enum: [...LANDING_MERGES] },
            push: { type: 'string', enum: [...PROFILE_WORDS['landing.push']] },
          },
          required: ['merge', 'push'],
        },
        choices: { type: 'object', properties: CHOICES, required: Object.keys(CHOICES) },
        seats: {
          type: 'array',
          description: 'One row per launcher, model and effort.',
          items: { type: 'object', properties: SEAT_ROW, required: rowFields('seats') },
        },
        staffing: {
          type: 'object',
          description: `The staffing block, in the form of kit/project.yaml of the plugin. ${CLASS_ENTRY}`,
        },
        first_lane: {
          type: 'integer',
          minimum: 1,
          description: 'The number of the first lane. Without it the call takes 1.',
        },
        owner_mark: {
          type: 'string',
          description:
            "The product's own definition, in words, of the questions that stay with the owner. Without it or with a " +
            'blank text the profile holds none, and the general definition of the owner-item skills holds.',
        },
      },
      required: ['product', 'code', 'gates', 'landing', 'choices', 'seats', 'staffing'],
    },
    isForRoleAgents: false,
    run: initProject,
  },
  {
    name: 'project_use',
    description:
      'Selects a product repository for the process, so that each later call of the main loop takes it, whatever ' +
      'the folder, also after a /clear. A session in a checkout of the product repository finds its product with no ' +
      'selection, and a selection wins over that folder. A role agent takes the product of its run. product can ' +
      'name any checkout of the product repository, and the records live in the checkout on product_branch, which ' +
      'the selection keeps and the answer names as product. A process holds the lanes of one product, so the call ' +
      'releases the leases that the process holds in another product. It is refused while one of those lanes, or ' +
      'the prep or the open lane that the session is bound to in a product whose leases the call releases or in the ' +
      'product before a switch to another product, holds a run that has not ended, or while the process notes a ' +
      'lane at a path in a git repository whose records do not read. Otherwise a product of the session that does ' +
      'not read, as after a move of the product repository, gives way with no check of its runs, and the answer ' +
      'names its path under unchecked. A noted path that no longer exists or is in no git repository counts as a ' +
      'moved product: a lane noted there stays noted where the selected product holds it for the process, and the ' +
      'other notes of that path drop. A switch that passes drops the binding of the session to another checkout ' +
      'than the one of the selected records. Answers the name of the project, the product branch under branch, the ' +
      'code repositories with name, branch and the path resolved against the product repository, under missing the ' +
      'resolved code paths that are in no git repository, and under released each product with the lanes whose ' +
      'lease the call released.',
    inputSchema: {
      type: 'object',
      properties: {
        product: {
          type: 'string',
          description: 'The absolute path of a checkout of the product repository.',
        },
      },
      required: ['product'],
    },
    isForRoleAgents: false,
    run: useProduct,
  },
  {
    name: 'register_add',
    description:
      'Adds an item to the register of the project. Writes pipeline/register/items/<id>.md with the head and the ' +
      'body, writes the index pipeline/register/INDEX.md again, commits both and answers the id. The item is open, ' +
      'or assigned when target names a prep or a lane.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...KINDS] },
        title: { type: 'string', description: 'One line, which the index shows.' },
        body: { type: 'string', description: 'What was seen, where, and the evidence.' },
        origin: {
          type: 'string',
          enum: [...ORIGINS],
          description: 'Who raised the point. A role agent cannot name the owner.',
        },
        target: TARGET,
        words: {
          type: 'string',
          description: "The owner's words as typed. Needed when origin is owner, and refused for another origin.",
        },
      },
      required: ['kind', 'title', 'body', 'origin'],
    },
    isForRoleAgents: true,
    run: inProject(async (ports, project, call, input) =>
      addItem(ports, project, call, input, await laneOfCall(ports, project, call)),
    ),
  },
  {
    name: 'register_set',
    description:
      'Changes one register item, or several that take one change. The call names the items under ids, a list of ' +
      'one for one item, and an id that the list names twice changes once. Adds a history line with the time, the ' +
      'state and the note to each item, and sets the state and the target that the call gives. A key of target ' +
      "replaces the item's value, and null clears it. The state closed needs a lane in the target. Writes the index " +
      'once, commits the items and the index in one commit, and a refusal for one item changes none. Answers items, ' +
      'one row per item in the order of ids with its id, its state and its target.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { ...STRINGS, description: 'The ids of the items that take the change, as [R-0412] or [R-0412, R-0413].' },
        note: { type: 'string', description: 'Why the items change. The history line of each holds it.' },
        state: { type: 'string', enum: [...STATES] },
        target: TARGET,
        commit: { type: 'string', description: 'The commit that delivered the items. Needed with state closed.' },
        words: { type: 'string', description: "The owner's words as typed. Needed with state dropped." },
      },
      required: ['ids', 'note'],
    },
    isForRoleAgents: false,
    run: inProject(setItem),
  },
  {
    name: 'report_submit',
    description:
      'Hands in the report of a run. A role agent calls it once at the end of its run, except a review or a ' +
      'rereview of a task whose check of the worktree, the first command of its brief, prints another path or ' +
      'fails, which calls no report_submit and gives the output of the check in its answer. The module finds the ' +
      'dispatch by the agent, and the main loop gives ref and attempt instead. Writes the report with a YAML head ' +
      'into reviews/ of the lane, notes/ of the prep or the folder of the task, where the first implement and review ' +
      'write report.md and review.md, later ones report-<n>.md and review-<n>.md, a fix fix-<round>.md and a ' +
      `rereview rereview-<round>.md. A review and a rereview take ${joinWith(statusesOf('review'), 'or')}, and ` +
      'needs-fixes needs a critical or important finding. Each other run takes ' +
      `${joinWith(statusesOf('implement'), 'or')}, and done takes no question. Each ` +
      'minor finding of a lane run becomes a lane item. A report of minor-pass gives each lane item of its brief ' +
      'that the run fixed or declined under item_states, and the module sets the state and the note of each named ' +
      'item with a journal line per item, as item_set does. It refuses item_states in a report of another purpose, ' +
      'findings in a report of triage-draft, ' +
      'an entry declined with no note, an id that two entries share, an id that names no open item of the lane, ' +
      'and a report of minor-pass at done that declines an item or leaves an item of the lane open, before it ' +
      'writes the report. Marks the dispatch ended and records the commits on the ' +
      'task. A report of an implement, fix, review or rereview sets the state of its task (approved after approved, ' +
      'fixes after needs-fixes, waiting after blocked or needs-ruling, and review after done or done-with-concerns ' +
      'of an implementer), unless a later implement, fix, review or rereview of the task followed it. A report of ' +
      'another purpose records its commits alone. A report on a complete or dropped task leaves the task as it is, ' +
      'and its journal line names the commits. It makes no commit, and answers the path of the report and the ids of ' +
      'the lane items of its minor findings. A report of the main loop for a lane run is refused while another ' +
      'process holds the lane, as lane_open describes.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: [...REPORT_STATUSES] },
        text: { type: 'string', description: 'The report: what was done or found, and the evidence.' },
        commits: { ...STRINGS, description: 'The commits that the run made.' },
        findings: {
          type: 'array',
          description: 'The findings of a review.',
          items: {
            type: 'object',
            properties: {
              severity: { type: 'string', enum: [...SEVERITIES] },
              title: { type: 'string' },
              site: { type: 'string', description: 'Where, by symbol, as orders::sort_key.' },
              fix: { type: 'string' },
            },
            required: ['severity', 'title', 'site', 'fix'],
          },
        },
        item_states: {
          type: 'array',
          description:
            'For a report of minor-pass: each lane item of the brief that the run fixed, or declined with the reason ' +
            'as note.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'The id of the lane item, as M-03.' },
              state: { type: 'string', enum: [...PASS_STATES] },
              note: { type: 'string', description: 'The reason of a decline, which the item keeps.' },
            },
            required: ['id', 'state'],
          },
        },
        questions: { ...STRINGS, description: 'The questions for the controller.' },
        ref: {
          type: 'string',
          description: 'The reference of the dispatch, for a report that the main loop hands in for a run.',
        },
        attempt: {
          type: 'integer',
          minimum: 1,
          description: 'With ref, as the answer of dispatch gave it.',
        },
      },
      required: ['status', 'text'],
    },
    isForRoleAgents: true,
    run: inProject(submitReport),
  },
  {
    name: 'ruling_add',
    description:
      'Records a ruling of a lane or of a prep as a line of its rulings.yaml and answers the id. A ruling of a lane ' +
      "takes K-001 and up, and one of a prep P-001 and up. A ruling for a task records the task's current round, " +
      'which the fix ladder reads. For a lane it adds a journal line. Makes no commit, and the next commit of the ' +
      'folder of the lane or the prep takes the ruling.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        ...LANE_OR_PREP,
        by: { type: 'string', enum: [...RULERS] },
        text: { type: 'string' },
        reason: { type: 'string', description: 'Why the ruling holds. Needed when by is controller.' },
        words: { type: 'string', description: "The owner's words as typed. Needed when by is owner." },
        task: { type: 'integer', description: 'The task that the ruling is for.' },
        eye: { type: 'boolean', description: "Marks the ruling for the owner's eye." },
        revises: {
          type: 'string',
          description: 'The id of an earlier ruling of the same lane or prep that the ruling revises.',
        },
      },
      required: ['by', 'text'],
    },
    isForRoleAgents: false,
    run: inProject(addRuling),
  },
  {
    name: 'rulings_record',
    description:
      'Records the rows of the delegated read of a prep as rulings of the controller, in one call. Reads ' +
      'notes/delegated-rows.yaml of the prep, a YAML list with one flow mapping per row: the texts ' +
      `${joinWith(NEEDED, 'and')}, and where they apply ${joinWith(MARKS, 'and')}. Adds one line per row to ` +
      'rulings.yaml of the prep, in the order of the rows, with the next P- id, by controller, the reason of the row ' +
      'and the text ' +
      "<id> (<question>): <ruling> <lands>, which a row with eye closes with FOR THE OWNER'S EYE: <eye> and marks with " +
      'eye true. Leaves out each row with escalate or hangs_on and each row whose id except names, which the ' +
      "controller rules with ruling_add. Also reads the ### headings, the sections For the owner's eye and " +
      'Escalated and the last line of notes/delegated-rulings.md and the rulings on record. Checks them and except ' +
      'before its one write, so a ' +
      'refusal records nothing: an entries file with no section Escalated or whose last line is not REPORT ' +
      'COMPLETE, no rows file or no row, a file that does not parse, a row that is no mapping, that ' +
      'lacks one of the five texts, that holds a key outside the eight or a value that is no text or a blank one, an ' +
      `${joinWith(MARKS, 'or')} that reads ${joinWith(ANSWER_WORDS, 'or')}, an id that two rows share, an id of ` +
      'except that no row has, a row whose id no heading has, a heading with no row, a row whose escalate and the ' +
      "section Escalated disagree or whose eye and the section For the owner's eye disagree, an id of either " +
      'section that no row has, and a row whose id heads the text of a ruling on record. Makes no commit, and the ' +
      'next prep_set commits the rulings. ' +
      'Answers recorded, the id of the ruling by the id of each recorded row, and left_out, the ids of the rows that ' +
      'it left out under escalated, hangs_on and named.',
    inputSchema: {
      type: 'object',
      properties: {
        prep: { type: 'string', description: 'The prep whose delegated read wrote the rows.' },
        except: {
          ...STRINGS,
          description: 'The ids of the rows that the controller rules otherwise and records with ruling_add.',
        },
      },
      required: ['prep'],
      additionalProperties: false,
    },
    isForRoleAgents: false,
    run: inProject(recordRulings),
  },
  {
    name: 'seat_commands',
    description:
      'Answers the names and the commands of the review seats, one bare Bash command per line with the absolute path ' +
      'of make-seat-blocks.sh or run-seat.sh, and starts no seat. A seat is one template on one row of the seat ' +
      'matrix, seats of the profile, named <template>-<row>, the name of its report file and its name for ' +
      'check_record. The answer holds each template of each row. With lane and point 2: the blocks of the branch ' +
      "diff of the lane's worktree from its base to HEAD into reviews/point-2/ of the lane, and one run per seat " +
      'with its report there. Once a seat check of the stage branch-review is on record, the blocks keep their Head. ' +
      'With lane and point 1, at any stage: commits the lane folder in the product repository, writes the blocks of ' +
      'a document target into reviews/point-1/ and answers the runs alone. Once a seat check of the stage ' +
      'review-point-1 is on record, the blocks keep their Commit. With repo, base and head: the commands of point 2 ' +
      'for that range, in pipeline/scratch/reviews/<time>/ of the project or in a folder of mktemp -d with no ' +
      'product. With repo and head working-tree: it writes the blocks of the working tree diff itself into that ' +
      'folder and answers the runs alone. The launcher, the model and the effort of a seat come from its row, and a ' +
      'call with no product has the one row default with the launcher default and the effort max. It makes no ' +
      'commit at point 2 or for a range or a working tree, and the next commit of the lane takes the blocks of ' +
      'either point.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: {
          type: 'integer',
          description:
            'The number of the lane. Give lane and point, or repo and head, with base unless head is working-tree.',
        },
        point: {
          type: 'integer',
          enum: [...POINTS],
          description: "The review point: 1 over the lane's spec and plan, 2 over its branch diff against its base.",
        },
        repo: {
          type: 'string',
          description: `The absolute path of the checkout to review, a ${REPO_FORM}.`,
        },
        base: {
          type: 'string',
          description:
            'The base ref of the branch diff, needed with repo and a head other than working-tree, whose review ' +
            'takes no base or the base HEAD.',
        },
        head: {
          type: 'string',
          description:
            'The head of the range, or working-tree for the staged, unstaged and untracked changes against HEAD.',
        },
        seats: {
          type: 'string',
          enum: [...SEAT_CHOICES],
          description: 'The template to run on each row of the call. Without it both.',
        },
        rows: {
          ...STRINGS,
          description: 'The names of the rows of the seat matrix to run. Without it each row.',
        },
        effort: {
          type: 'string',
          enum: [...EFFORT_LEVELS],
          description: 'The effort of each seat of the call. Without it the effort of the row of the seat.',
        },
        launcher: {
          type: 'string',
          description:
            `${LAUNCHER_FILE}, in place of the launcher and the model of each row. Without it the launcher of the row.`,
        },
        model: {
          type: 'string',
          description:
            `The model of each seat of the call, a ${MODEL_FORM}, and without it the model of the row, or with ` +
            "launcher and no model the launcher's own.",
        },
        focus: {
          type: 'string',
          description:
            'What each adversarial seat attacks, as the Focus line of its block. Without it Focus: none.',
        },
      },
    },
    isForRoleAgents: false,
    run: seatCommands,
  },
  {
    name: 'staffing_apply',
    description:
      "Applies an option of the outline in plan.md as the lane's staffing on the owner's words: checks the option " +
      'against the floor of the profile and records it with its deviations, its efforts and the words, with a ' +
      'journal line. The ' +
      "words are the owner's choice of the option, or the owner's order to skip the approval, which applies " +
      `${RECOMMENDED} alone. A change of the staffing takes back no pass of plan_check. A staffing other than the ` +
      `one on record ends each prepared run of a task purpose of the lane: ${GIVEN_BACK}. The journal line and the ` +
      `answer name the ended runs under ended. Answers under tasks ${TASK_TABLE} under the applied option. Makes no ` +
      'commit.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        option: { type: 'string', description: 'The name of an option of the outline.' },
        words: {
          type: 'string',
          description:
            "The owner's words as typed: the owner's choice of the option, or the owner's order to skip the approval.",
        },
      },
      required: ['lane', 'option', 'words'],
    },
    isForRoleAgents: false,
    run: inProject(apply),
  },
  {
    name: 'staffing_propose',
    description:
      'Checks each option of the outline in plan.md against the floor of the profile and writes the staffing of the ' +
      `lane as waiting for the option ${RECOMMENDED}, the staffing of the profile, with a journal line. Applies no ` +
      'option, also over an applied staffing, so dispatch and the spawn refuse the runs of the lane until ' +
      "staffing_apply gets the owner's words. A staffing other than the one on record ends prepared task runs, as " +
      `staffing_apply describes. Makes no commit. Answers under tasks ${TASK_TABLE} under ${RECOMMENDED}, each ` +
      'option with its deviations and its efforts under options, the state waiting, under replaced the applied ' +
      'staffing that it ' +
      "replaced with the owner's words, and the ended runs under ended." +
      HELD,
    inputSchema: {
      type: 'object',
      properties: { lane: LANE },
      required: ['lane'],
    },
    isForRoleAgents: false,
    run: inProject(propose),
  },
  {
    name: 'status',
    description:
      'Answers where a lane, a prep or the project stands. For a lane: its stage, head (of its worktree), code_path ' +
      '(the absolute path of its code repository, null where the profile names none), pull_requests where lane.yaml ' +
      'names them, from the bottom of the stack up (each with its url and the commands read, watch and text of ' +
      'landing/pull-request.sh with a view file and a text file of its own, each followed by the logins of the list ' +
      'in force for the lane, which is the list that lane_set recorded or else choices.trusted_accounts of the ' +
      'profile, and each a bare command for the shell of the controller), tasks by state, fix_rounds, ' +
      "what waits for a ruling or the owner's words, the new inbox notes, open lane items, use, the rulings and " +
      "journal lines for the owner's eye under eye and eye_journal, the next step and the stages of its kind. The " +
      'next step of a lane at landing with pull requests names them. The ' +
      'use holds the totals by role from the state under roles, and under models the sums of the run lines of the ' +
      'journal by model in the order of the model names, each with its runs, the four token classes in, out, ' +
      'cache_read and cache_write, and the parts of the cache writes for five minutes and for one hour under ' +
      'cache_write_5m and cache_write_1h. For a prep: its state, scope, lanes, runs that have not ended, the rulings ' +
      "for the owner's eye under eye and the next step. A row of lanes holds name, lane, stage and closed, with lane " +
      'and stage null for a row with no lane, and stage null and closed false for a lane whose records do not read. ' +
      'Without lane and prep: open lanes with their stages, preps not handed over with their states and next steps, ' +
      'and register items neither closed nor dropped, by kind. A call of the main loop that names a lane binds the ' +
      'session to it and takes up the new inbox notes of an open lane, each with a journal line. One that names a ' +
      'prep binds the session to the prep, except a session bound to an open lane of the project. Makes no commit. A ' +
      'role agent gets no inbox notes. A status of a lane that another process holds binds nothing and writes ' +
      'nothing, and lane_open describes the lease. A call with take answers each starting run that the take set ' +
      'back to prepared under released with its prompt, and each run that it ended under ended, ' +
      `${CLAIM_END}. The answer of a lane holds lease with session, at and yours, whether this process holds it, ` +
      'or null. A call of the main loop that moves the lease of a lane into its session, as a new holder, as a new ' +
      'session of the holder or by a take from another holder, answers resume with the resume commands of the code ' +
      'row of the lane, where the row names one.',
    inputSchema: {
      type: 'object',
      properties: {
        lane: { type: 'integer', description: 'Give lane, prep or neither.' },
        prep: { type: 'string', description: 'Give lane, prep or neither.' },
        take: {
          type: 'boolean',
          description:
            "With lane, moves the lease to this session of the main loop on the owner's word, for a holder that " +
            'ended without a release.',
        },
        bind: {
          type: 'boolean',
          description:
            'With prep, binds a session of the main loop to the prep even while it is bound to a lane that has not ' +
            'closed, and without prep it changes nothing.',
        },
      },
    },
    isForRoleAgents: true,
    run: inProject(statusText),
  },
  {
    name: 'task_close',
    description:
      'Closes a task as complete or dropped, ends its prepared dispatches, adds a journal line and commits the lane. ' +
      'A close as complete needs the newest implement or fix report to be done or done-with-concerns, the newest ' +
      'review or rereview report to be approved and dispatched after the last dispatch of an implement or a fix, ' +
      'newest meaning dispatched last among the runs with a report, and each commit of the task below the HEAD of ' +
      'the worktree. A ruling for the task stands in for the approving verdict, and a drop needs one. A close by a ' +
      "ruling gets a journal line for the owner's eye. Answers the unseen inbox entries, each with a journal line, " +
      'and the next task: the lowest open one whose dependencies are complete, where a dropped dependency counts as ' +
      'complete with a ruling for that next task.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        task: { type: 'integer' },
        outcome: { type: 'string', enum: [...OUTCOMES] },
        ruling: { type: 'string', description: 'The id of a ruling of the lane for the task.' },
      },
      required: ['lane', 'task', 'outcome'],
    },
    isForRoleAgents: false,
    run: inProject(closeTask),
  },
]
