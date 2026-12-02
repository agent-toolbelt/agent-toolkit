import { CHECK_KINDS, CHECK_RESULTS, closeLane, closeTask, OUTCOMES, recordCheck } from './closes'
import { dispatch, LANE_KIT_PURPOSES, PREP_KIT_PURPOSES, runOf } from './dispatch'
import { sendInbox } from './inbox'
import { LANE_KINDS, moveStage, openLane, parseRef } from './lanes'
import { EFFORTS, MODEL_FORM, rowFields, TEMPLATES } from './models'
import { setLane } from './moves'
import { checkPlan } from './plan'
import type { Call, Input, Ports } from './ports'
import { PREP_STATES, setPrep } from './preps'
import { setProfile } from './profile'
import { boundOf, initProject, type Project } from './project'
import { PURPOSES, ROLES } from './purposes'
import { REPO_FORM } from './records'
import { addItem, KINDS, ORIGINS, setItem, STATES } from './registry'
import { REPORT_STATUSES } from './reportform'
import { ITEM_STATES, SEVERITIES, setLaneItem, submitReport } from './reports'
import { addRuling, RULERS } from './rulings'
import { POINTS, SEAT_CHOICES, seatCommands } from './seats'
import { projectOfCall, useProduct } from './selection'
import { apply, propose } from './staffing'
import { statusText } from './status'

export type ToolDef = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  /**
   * A role agent of the plugin, a subagent of one of the four agent types of the roles, is offered the tool and may
   * call it. A subagent of another type is offered no pipeline tool, apart from a fork, which keeps the list of the
   * loop that it forks from.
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

function joinWithAnd(items: readonly string[]): string {
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}

const LANE = { type: 'integer', description: 'The number of the lane.' }
const STRINGS = { type: 'array', items: { type: 'string' } }

/** The fields of a row of code in project_init and profile_set. */
const CODE_ROW = {
  name: { type: 'string' },
  path: { type: 'string', description: 'The absolute path, or the path relative to the product repository.' },
  branch: { type: 'string', description: 'The default branch.' },
  sources: { ...STRINGS, description: 'The source folders.' },
  chunks: { ...STRINGS, description: 'The folders that a simplify round reviews as one chunk each.' },
  constraints: {
    type: 'string',
    description:
      'The path of a file of rules of the code repository in the product repository, which each lane brief names.',
  },
}

/** The fields of a row of seats in project_init and profile_set. */
const SEAT_ROW = {
  name: {
    type: 'string',
    description:
      'The name of the row, of lowercase letters, digits and hyphens. It goes into the name and the report file of ' +
      'each seat of the row.',
  },
  launcher: { type: 'string', description: 'The name of a seat launcher, a file in ~/.claude/seat-launchers/.' },
  effort: { type: 'string', enum: [...EFFORTS] },
  model: {
    type: 'string',
    description: 'The model that goes to the launcher as --model. Without it the launcher sets its own.',
  },
  templates: {
    type: 'array',
    items: { type: 'string', enum: [...TEMPLATES] },
    description: 'The templates that the row runs. Without it each of them.',
  },
}

const TARGET = {
  type: 'object',
  description: 'The prep, the lane or both that take the item up.',
  properties: {
    prep: { type: ['string', 'null'], description: 'The name of a prep.' },
    lane: { type: ['integer', 'null'], description: 'The number of a lane.' },
  },
}

/** The end of the description of each tool of the main loop that a lease of a lane holds back. */
const HELD = ' Refuses a lane that another process holds, as status describes.'

/** What a changed staffing does to a plan_check pass and to prepared runs, in staffing_apply and staffing_propose. */
const STAFFING_CHANGE =
  'A staffing other than the one that a passed plan_check saw takes the pass back, and the journal line and the ' +
  'answer say to run plan_check again. A staffing other than the one on record also ends each prepared run of a ' +
  'task purpose of the lane, whether or not a pass is on record: a task whose implement and fix runs never started ' +
  'goes back to open, and a fix round that never started gives its round back. The journal line and the answer ' +
  'name the ended runs under ended, and the controller dispatches them again after the next pass of plan_check. '

export const TOOLS: ToolDef[] = [
  {
    name: 'check_record',
    description:
      "Records a run of a gate, a scan or a seat of a lane in the checks of the lane's state, with its time and the " +
      'stage at which it ran, and in the journal, and answers the check and the next step: after a pass at a stage ' +
      "other than the lane's the skill of the lane's stage, which the pass moves nowhere, after a pass of a seat " +
      'the wait for the other seats, after another pass the stage that follows the current one, after a fail the ' +
      'fix and a new run, after a failed run of a gate or a scan a new run, and after a failed run of a seat a line ' +
      'to the owner, who says when the seat runs again. status and lane_stage weigh the checks of the current ' +
      'stage. A check with no stage counts at each stage until a later run of the same kind and name replaces it. ' +
      'A run of the gate full also records the command of gates.full that the profile holds. lane_close takes the ' +
      'newest run of the gate full with head at the landed commit under the command that gates.full holds at the ' +
      'close, which needs to be a pass. Refuses a lane that closed, and a stage that the kind of the lane lacks, ' +
      'before it records anything. It makes no commit, and the next commit of the lane takes the records along.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        kind: { type: 'string', enum: [...CHECK_KINDS] },
        name: {
          type: 'string',
          description:
            'What ran: the name of a gate of the profile such as full, a scan, or a seat by its name in the answer ' +
            'of seat_commands, such as regular-default.',
        },
        result: {
          type: 'string',
          enum: [...CHECK_RESULTS],
          description: 'failed-run for a run that ended before it gave a result, such as a seat on a usage limit.',
        },
        head: { type: 'string', description: 'The commit that the run checked.' },
        note: { type: 'string', description: 'What the run showed, such as the failing test.' },
        stage: {
          type: 'string',
          description:
            "The stage at which the run ran, one of the stages of the lane's kind, such as review-point-1 for a " +
            'retry of a seat of review point 1 after the lane moved on. The stage of the lane when left out.',
        },
      },
      required: ['lane', 'kind', 'name', 'result'],
    },
    isForRoleAgents: false,
    run: inProject(recordCheck),
  },
  {
    name: 'dispatch',
    description:
      'Prepares the run of a role agent of a lane or a prep, which is the one way to start one. Takes the filled ' +
      'brief file of the call as it stands, or else cuts the brief from the template file of the call, or else from ' +
      "the kit's template of the purpose. The kit has templates for these purposes of a lane: " +
      `${joinWithAnd(LANE_KIT_PURPOSES)}, and for these purposes of a prep: ${joinWithAnd(PREP_KIT_PURPOSES)}. A ` +
      'cut fills each {{slot}} of the template from the records and from slots, the values of the call that no ' +
      'record holds. The record slots of a lane and of a prep are code, folder, kit, n (the number that ends the ' +
      'reference of the run), notes, owner_mark (the owner_mark of the profile, or the general definition of the ' +
      'owner mark), product, purpose, ref, skills (the skills folder of the plugin) and statuses. A walk-draft cut ' +
      'from the kit needs the call slot walk_items, which holds only the items to draft, the ones behind the first ' +
      "item of the walk, in the walk's order with their source records. For a lane, code is one line with the code " +
      'repository of the ' +
      'lane, its worktree, its branch and its head, and the lane adds base, branch (the branch of lane.yaml, or ' +
      'else the branch that the worktree holds), checks, commits, constraints, entry, findings, handover, head, ' +
      'instructions, items, lane, range, round, rubric, rulings, spec, task, title and worktree. instructions holds ' +
      'one line - <path> per instruction file of the code repository of the lane: AGENTS.md and CLAUDE.md of the ' +
      'worktree where they exist, then the file that constraints of the code row of the profile names in the product ' +
      'repository, or none. A cut of a simplify-angle needs ' +
      'the call slots chunk and angle. chunk is a path from the top of the worktree at or below a folder of the ' +
      "chunks of the lane's code repository, or of its sources where it names no chunks, and angle names a file " +
      'kit/angles/<angle>.md of the plugin. The cut adds angle_text, the text of that file, and files, one line ' +
      'per file of the chunk that the range from base to head added, changed or renamed and that head holds. For ' +
      'a prep, code holds one line per code repository of the profile with the branch and the head that its ' +
      'checkout holds, and the prep adds common (the path of collector-common.md in the folder of the prep), ' +
      'part_files, one line - <path>: <n> lines per output file of a collector part in notes/ of the prep, named ' +
      'requirements-<one lowercase letter>.md, in the order of the names, with its count of line breaks as n, prep ' +
      'and requests, one line - <id> (<date>): "<words>" per register item of the scope of the prep that the owner ' +
      'raised, in the order of the scope, with the first ten characters of its origin time as the date. A collect ' +
      'cut from the kit of a prep whose folder lacks collector-common.md, or whose collects were all cut in another ' +
      'checkout of the records, as before a move of the product repository, also cuts kit/brief-collect-common.md ' +
      'into that file from the same slots, since the file names the paths of the place of its cut. It fills both ' +
      'templates before it writes either file, so a slot that either template names and that neither the records ' +
      'nor slots fill refuses the call with no file written. A later collect at the same place leaves that file as ' +
      'it is, and a collect with brief or template leaves it alone. A collect cut from ' +
      'the kit refuses a call slot letter that is not one lowercase letter before it writes either file, since ' +
      'part_files lists the output file of a part by that letter. ' +
      'A run of a lane with brief, cut from the template of the call, or a walk-draft, gets a wrapper brief in ' +
      'scratch/wrappers/ of the lane, named <purpose>-<task in two digits>-<n>.md for a run of a task and ' +
      '<purpose>-<n>.md otherwise, ' +
      'which the dispatch cuts from kit/brief-wrapper-implementer.md for a run of the role implementer and from ' +
      'kit/brief-wrapper.md for each other role. The wrapper names the worktree, the instruction files and the ' +
      'brief of the call or of the cut, the record names the wrapper as the brief of the run, and so does the ' +
      'prompt, since the module cannot check a brief of the controller for the rules of the worktree. A run cut ' +
      "from the kit's template gets no wrapper, since the kit's templates of a lane hold those rules, apart from " +
      'the walk-draft template, which preps share, and a run of a prep keeps its brief as it stands. ' +
      'A cut writes the brief ' +
      'into tasks/NN/brief.md for the first implement of a task, into tasks/NN/brief-<n>.md for implement/<n> from ' +
      'n 2 on, into scratch/briefs/ of the lane for each other purpose of a lane, and into briefs/ of the folder of ' +
      'the prep for a run of a prep, which the next prep_set commits. A run of a prep takes its reference and cuts ' +
      'its brief under the lock before its record, so a refused cut records no run. Records the dispatch as ' +
      'prepared with its attempt, which counts the dispatches of its reference, its role, its model, its brief and ' +
      'the checkout of the records, sets the task of an implement or a fix to running, adds a journal ' +
      'line for a lane and binds the session to the lane or the prep. It makes no commit, and the next commit of ' +
      'the folder of the lane ' +
      'or the prep takes the records along. A fix takes the next round: rounds 1 and 2 resume the ' +
      "task's implementer, round 3 starts on the escalation model of the profile, and a later round needs a ruling " +
      'for the task after the round before and resumes the implementer. A rereview takes the round of the task, and ' +
      'is refused before the first fix round, while the rereview of the round is starting or started with no ' +
      'report unless the call gives reason, and once that rereview has its report on record. A rereview whose ' +
      'dispatch is prepared, or whose run ended with no report, takes the round again, and the agent of an ended ' +
      'run then has no dispatch. A rereview whose run is starting or started with no report takes the round again ' +
      'with reason, as after its session ended before the record of the run, and the journal marks that dispatch ' +
      "for the owner's eye. In a lane with no prep and in the one lane " +
      "of a prep, fold, outline, plan and spec resume the agent of the lane's newest author run. In a lane of a " +
      "prep that hands over more than one lane, a spec resumes the agent of the lane's newest spec run or, where the " +
      "lane has none, of the newest spec run of the prep's lanes, the first outline starts the lane's plan author, " +
      'and fold, outline and plan resume the newest of those three ' +
      'runs. A walk-draft runs on the model of the main loop: the dispatch records the model inherit, and the spawn ' +
      'starts the run on the model of the main loop as the engine names it. The dispatch and the spawn each refuse ' +
      'a walk-draft while that model ranks below the floor of the profile, and a model of no known family passes. ' +
      'The dispatch refuses a walk-draft with task, since the number of its drafts file counts the walk-drafts of ' +
      'its lane or prep. ' +
      'Refuses a lane that closed. Refuses a run of a lane whose code repository the profile does not name, and ' +
      'one whose worktree shares no git folder with the code repository of the lane at its path in the profile, as ' +
      'after profile_set changed that path, until lane_set moves the lane to a worktree of the new path. A run of a ' +
      'lane reads lane.yaml under the lock, so a lane_set of another session while the dispatch or the spawn waits ' +
      'for the lock gives the run the new worktree. ' +
      'Refuses brief beside template or slots, a call slot that holds no text or a ' +
      'blank one, a call slot whose name a record slot holds, since it would replace a value of the records, and a ' +
      'purpose with no kit template for its lane or prep when the call gives neither brief nor template. Refuses ' +
      'the cut of a simplify-angle with no chunk or no angle, with a chunk outside those folders or with a . or .. ' +
      'segment, with an angle that the kit lacks, and with a chunk in which the range changed no file that the ' +
      'head holds. Refuses a run of a lane while the file that constraints of its code row names is no file of the ' +
      'product repository, as a missing file, a folder or a symbolic link that leads out of it. Refuses ' +
      'while the staffing of the lane waits, a task purpose before plan_check passed or for a complete or dropped ' +
      'task, and a template slot that neither the records nor slots fill. A pass of plan_check holds for the text ' +
      'of plan.md that passed and the staffing that it saw, so a change of either after the pass needs plan_check ' +
      'again. A dispatch of a task purpose records the digest of the text whose pass it read, and the spawn of its ' +
      'prepared run is refused unless that pass holds for the current text. A pass of plan_check for another text ' +
      'ends the run, and the controller dispatches it again. The spawn of a start is refused while its model ' +
      'ranks below the floor of the profile at the spawn, and a model of no known family passes. The spawn refuses ' +
      'a run that was dispatched while the records lay in another checkout, as before a move of the product ' +
      'repository, since its brief names paths of the old place. The controller then dispatches the run again. That ' +
      'refusal ends the run and gives back what it took in its task row, so the new dispatch needs no reason for ' +
      'it. A spawn that passes claims its run as starting in the same span as its checks, so neither a pass of ' +
      'plan_check, a change of the staffing or the profile nor a second spawn ends the run or starts it again, and ' +
      'the record of the start marks it started. A start that the engine denies sets the run back to prepared, or ' +
      'ends it where its task closed or the pass of plan_check on record does not cover it in the meantime, and a ' +
      'task that such an end gives back to open needs plan_check again, since a pass during the start read the task ' +
      'as running. In a lane that another process took in the meantime, the ' +
      'record and the release of the start leave the run as it is, since that process can hold a claim of the same ' +
      'attempt. ' +
      'Refuses a writer ' +
      'run, which is a run of the role ' +
      'implementer, while another writer run reads as prepared, starting or started in the worktree of the lane, in ' +
      'the lane ' +
      'or in another open lane with the same worktree, unless the call gives reason. A reason ends each writer run ' +
      'that it passes, in this lane and in each other lane of the worktree, and the journal of each such lane marks ' +
      "the dispatch for the owner's eye. A prepared run that it ends gives back what its dispatch took in its task " +
      'row: a task none of whose writer runs started goes back to open, and a fix round that never started gives ' +
      'its round back. Refuses a writer run, with reason or without, while the lane.yaml of a lane or the state of ' +
      'another lane of the worktree does not read, since a writer may run in that lane. Refuses an implement or a ' +
      'fix while a task that its task depends on is not complete. A dropped one counts as complete with a ruling for ' +
      'the task, and reason does not lift this refusal. Refuses a fix of a task that has no implement on record ' +
      'that started or waits to start, since an implement that ended before it started did none of the work, and ' +
      'a review or a rereview of a task while the newest implement or fix of the task has no report. ' +
      'Answers the reference, the attempt, the action (resume or start), the agent type, the model, the one-line ' +
      'prompt, for a resume the agent to resume, and for a collect that wrote collector-common.md its path as ' +
      'common. The prompt goes to the Agent tool with the agent type and no model. Its first line names the ' +
      'reference, from attempt 2 on the attempt, and the brief, and the spawn refuses a prompt whose first line is ' +
      'not the one of the dispatch on record for that reference, such as the prompt of an earlier attempt that a ' +
      'later dispatch of the same reference replaced. The spawn starts the agent of a run of a lane in the ' +
      'worktree of the lane, and a resume keeps the folder of its first start. The spawn of such a run is refused ' +
      'while the worktree is on another branch than the one that lane.yaml records, or has a detached HEAD. A spec ' +
      'of a lane of a prep that ' +
      'hands over more than one lane starts in the folder of the session, since the later resumes of its author ' +
      'write the specs of lanes on other code repositories. A writer dispatch is refused, with reason or without, ' +
      'while another lane of the worktree with a writer run is held by another process, since the reason would end ' +
      'a run that the controller of that lane does not know of. The spawn of a run of a lane is refused while ' +
      'another process holds the lane, and a spawn on a free lane takes its lease for the session.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: { type: 'integer', description: 'The number of the lane. Give lane or prep.' },
        prep: { type: 'string', description: 'The name of the prep. Give lane or prep.' },
        purpose: { type: 'string', enum: [...PURPOSES], description: 'The kind of run, which fixes the role.' },
        task: {
          type: 'integer',
          description: 'The task of the lane that the run is for. Needed for fix, implement, rereview and review.',
        },
        role: { type: 'string', enum: [...ROLES], description: 'The role of a run of the purpose other.' },
        brief: {
          type: 'string',
          description:
            'The absolute path of a filled brief file, which the dispatch takes as it stands. A run of a lane reads ' +
            'it through its wrapper brief. It wins over each template, and the call then gives no template and no ' +
            'slots.',
        },
        template: {
          type: 'string',
          description:
            "The absolute path of a template file with {{slot}} placeholders, which wins over the kit's template. " +
            'Needed, where the call gives no brief, for a purpose with no kit template for its lane or prep. A run ' +
            'of a lane reads the brief cut from it through its wrapper brief.',
        },
        slots: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description:
            'The values of the slots of the template that no record holds, by slot name, each a text that is not ' +
            'blank. A slot that the template does not name is no fault.',
        },
        fresh: {
          type: 'boolean',
          description:
            'Starts a new agent where the dispatch would resume one that cannot be resumed, for the spec of a lane ' +
            'that shares little context with the other lanes of its prep, and for the spec of a lane that runs in ' +
            'another session than the other lanes of its prep. The new agent runs on the model of the agent that it ' +
            'replaces, or on the model of the staffing where that model ranks below the floor of the profile. A fix ' +
            'with fresh or with reason takes its round again while the dispatch of that round has not started, and ' +
            'a fold, an outline, a plan or a spec with fresh takes the reference of the newest dispatch of its ' +
            'purpose again while that dispatch is prepared.',
        },
        reason: {
          type: 'string',
          description:
            'Why a writer dispatch goes ahead while a writer run of the worktree reads as prepared, starting or ' +
            'started, for a run that will not start or that ended without its record. Each writer run that the ' +
            'reason passes ends, in this lane and in each other lane of the worktree, and the journal of each such ' +
            "lane marks the dispatch for the owner's eye.",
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
      'file. The sender is the lane or the prep that the session is bound to. For a session bound to a lane, status ' +
      'with a prep and bind makes that prep the sender. The lane gets the note in the answer of the next of three ' +
      'calls of its main loop: lane_stage, status with the lane, or task_close. That call adds the journal line of ' +
      'the note. Refuses a blank text and a lane that closed. Answers the path of the note.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'integer', description: 'The number of the lane that gets the note.' },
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
      'the call gives and keeps the others, and null in task or note clears it. Adds a journal line and answers the ' +
      'id and the state of the item. It makes no commit, and the next commit of the lane takes the records along. ' +
      'lane_close files each item that is still open as a residual of the register. Refuses a lane that closed.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        id: { type: 'string', description: 'The id of the item to change, as M-03. Without it the call adds an item.' },
        title: { type: 'string', description: 'One line on the point.' },
        site: { type: 'string', description: 'Where the point is, by symbol, as orders::sort_key.' },
        task: { type: ['integer', 'null'], description: 'The task of the lane that the point belongs to.' },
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
      'Closes a lane whose tasks are each complete or dropped, at the commit that landed it, and refuses a lane that ' +
      'closed already, and a landed that is no commit of 7 to 40 lowercase hex digits. A lane with a complete task ' +
      'needs the newest run of the gate full at that commit in its checks to be a pass, or a ruling of the owner ' +
      "with words, and a close by such a ruling gets a journal line marked for the owner's eye. It counts a run of " +
      'the gate full only under the command that gates.full of the profile holds at the close, or a run with no ' +
      'command on record. ' +
      'Closes each register id in delivers of a complete task that the register holds as open or assigned with the ' +
      'lane and the commit, and leaves an id in another state as it is. Files each open lane item as a register ' +
      'item of the kind residual, ends each prepared dispatch of the lane, records the close in the state with a ' +
      'journal line, clears the lease of the lane, and commits the lane with the register files. Answers the landed ' +
      'commit, the filed points with their register ids, each id of delivers that it left with its state, the ' +
      'rulings marked for the eye under eye, the journal lines marked for it under eye_journal and the token use. ' +
      'Refuses a lane whose journal or rulings file does not read as a list, and the close then leaves its records ' +
      'as they were.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        landed: { type: 'string', description: 'The commit that landed the lane, in hex digits as git prints it.' },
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
      'of the session and its process, as status describes. A call with no branch records the branch that the ' +
      'worktree holds, or none for a worktree with a detached HEAD, and lane_set holds a later move of the lane to ' +
      'the branch on record. Binds the session to the lane and answers the number, the folder and the stages of the ' +
      'kind.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Lowercase letters, digits and hyphens. The folder of the lane takes it.',
        },
        kind: {
          type: 'string',
          enum: [...LANE_KINDS],
          description: 'A hotfix lane leaves out the stages that kit/stages.yaml of the plugin skips for hotfix.',
        },
        code: { type: 'string', description: 'The name of a code repository in project.yaml.' },
        worktree: {
          type: 'string',
          description:
            'The absolute path of the worktree of that code repository that the lane works in, a ' +
            `${REPO_FORM}, since the lane briefs and the seats name it unquoted. It is the top of its checkout, and ` +
            'the call refuses a folder below it and a path of another form before any other check.',
        },
        base: {
          type: 'string',
          description:
            "The commit that the lane starts from. Without it the merge base of the worktree's HEAD and the default " +
            'branch of the code repository.',
        },
        branch: {
          type: 'string',
          description:
            'The branch of the lane in the worktree. Without it the branch that the worktree holds, or none for a ' +
            'worktree with a detached HEAD.',
        },
        prep: {
          type: 'string',
          description:
            'The name of the prep that handed the lane over. Its lanes need a row with the name of the lane, which ' +
            'gets the number of the lane.',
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
      'Moves a lane to another worktree of its code repository, as after the owner moved its worktree or ' +
      'profile_set changed the path of the code repository. A call with the worktree on record answers changed as ' +
      'an empty list before any other check and writes nothing. Refuses an input other than lane and worktree, a ' +
      'worktree of another form than lane_open takes, a lane that closed, a worktree that shares no git folder with ' +
      'the code repository of the lane at its path in the profile, a folder below the top of its checkout, a ' +
      'worktree with a detached HEAD, one on another branch than the branch of lane.yaml where lane.yaml holds one, ' +
      'one whose HEAD does not descend from the base of the lane, or for a commit of a task of the lane neither ' +
      'descends from it nor holds an equivalent change, as a rebase of the lane branch leaves, even where the clone ' +
      'holds that commit on another ref, and a lane that holds a run that is prepared, ' +
      'starting or started, since its agent starts or works in the worktree. Writes the new worktree into ' +
      'lane.yaml, and the branch of the new worktree where lane.yaml holds none, so each later move holds the lane ' +
      'to that branch. Adds a journal line with the new and the former worktree and commits the folder of the lane. ' +
      'Answers the changed keys of lane.yaml under changed and the origin URL of the new worktree under origin, ' +
      'with the user, the password, the query and the fragment of a URL with a scheme taken out, or null where git ' +
      'names no origin.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        worktree: {
          type: 'string',
          description:
            `The absolute path of the new worktree of the lane, a ${REPO_FORM}, at the top of its checkout, as ` +
            'lane_open takes it.',
        },
      },
      required: ['lane', 'worktree'],
    },
    isForRoleAgents: false,
    run: inProject(setLane),
  },
  {
    name: 'lane_stage',
    description:
      'Moves a lane to a stage of its kind, adds a journal line and commits the lane. A move to another stage than ' +
      'the next one needs a reason. So does a move out of a stage whose newest run of a gate, a scan or a seat at ' +
      'that stage failed, until a pass of it is on record. A check with no stage counts at each stage until a later ' +
      'run of the same kind and name replaces it. A move that leaves or skips the stage spec is refused until the ' +
      'last line of spec.md that is not blank is SPEC COMPLETE, and one that leaves or skips the stage plan until ' +
      'plan_check passed for the current text of plan.md and the last such line of plan.md is PLAN COMPLETE, so a ' +
      'change of plan.md after the pass needs plan_check again. No reason lifts these two refusals. A ' +
      "move with a reason gets a journal line marked for the owner's eye, and where the reason passed failed " +
      'checks, the line and the answer list the kind and the name of each under failed_checks. Refuses a lane that ' +
      'closed. Answers the stage, its skill, the stages of the kind and the inbox entries that the lane had not ' +
      'seen, each with a journal line.' +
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
      "Checks plan.md of a lane against the register, the profile, the lane's applied staffing and the tasks of " +
      'its state, and refuses with the faults by task: a task id below 1, a task without an entry or an outline ' +
      'row, a task block with a missing key or with another class than its outline row, an id in delivers that the ' +
      'register holds neither open nor assigned, a dependency on an unknown task or on the task itself, a chain of ' +
      'dependencies that leads back to its task (the fault names the path), a check that is the full gate, for a ' +
      'task that has not started a detail other than full for an opus implementer or contract for a Fable-type ' +
      'one, and a task with no entry that the state holds past open, or open with a dispatch or a ruling in force ' +
      'that names it. Refuses a lane that closed. Refuses while the staffing is not applied. A check that faults ' +
      'takes back an earlier pass. A pass ends each prepared run of a task purpose whose brief was cut from another ' +
      'text of plan.md, since the spawn would refuse it: a task whose implement and fix runs never started goes back ' +
      'to open, and a fix round that never started gives its round back. The detail check counts such a task as ' +
      'not started. A pass also adds each new task to the state as open, removes each open task that has no entry, ' +
      'no dispatch and no ruling in force, records the SHA-256 of the text of plan.md that passed, adds a journal ' +
      'line with the added and the removed tasks and the ended runs, and answers the task table and the ended runs ' +
      'under ended, which it leaves out when it ended none. The controller dispatches the ended runs again, and an ' +
      'ended run no longer counts as the writer of the worktree. The pass holds for that text alone, so a change of ' +
      'plan.md after it needs plan_check again. It makes no commit, and the next commit of the lane takes the ' +
      'records along.' +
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
      'Each id that leaves it becomes open again with no target, except one that a lane holds that has not closed, ' +
      'which stays assigned to that lane. lanes takes rows by name: a row of a name on record changes the fields ' +
      'that it gives, and a row of a new name needs handover. lanes_remove takes names. null or a blank text in next ' +
      'clears the next step. Refuses scope, an input that the tool does not take, a remove of an id or a name that ' +
      'the prep lacks, an id or a name that the call both gives and removes, and the removal of an id from the scope ' +
      'while the state of the lane that holds it does not read, since the item may still belong to that lane. ' +
      'Commits the folder of the prep with ' +
      'the changed register files and answers the name of the prep and the paths that changed, such as ' +
      'lanes.<name>.handover.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description:
            'Lowercase letters, digits and hyphens, with a letter or a hyphen in it, since a reference reads digits ' +
            'alone as a lane number and the call refuses them. The folder of the prep takes it.',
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
    },
    isForRoleAgents: false,
    run: inProject(setPrep),
  },
  {
    name: 'profile_set',
    description:
      'Changes the profile pipeline/project.yaml of a project by the keys that the call gives. Without product it ' +
      "changes the profile of the session's product, and product names a product for this one call. product can " +
      'name any checkout of the product repository, and the call changes the profile in the checkout on the product ' +
      'branch, which product_branch of the profile names and no input changes. A key that the call leaves out keeps ' +
      'its value, and gates, landing and staffing change key by key. code and seats take rows by name: a row of a ' +
      'name on record changes the fields that it ' +
      'gives, a list field that it gives (chunks, sources, templates) replaces that list, and a row of a new name ' +
      'follows the rows on record and needs the fields that project_init needs. code_remove and seats_remove take ' +
      'names. null clears a key that can be empty, as the constraints of a code row, the model or the templates of ' +
      'a seat row, or an entry of ' +
      'staffing.classes or staffing.purposes, and it clears owner_mark whether or not the profile holds it. ' +
      'staffing.fable_models_add and staffing.fable_models_remove change the Fable-type model patterns by entry. ' +
      'The result passes the full profile check of project_init. Refuses an input that the tool does not take, ' +
      'staffing.fable_models, a key that the profile does not know, null for a key that cannot be empty, null for a ' +
      'key other than owner_mark that the profile lacks, a remove of a name that the profile lacks, a name that the ' +
      'call both gives and removes, the removal of a code repository that an open lane names, and a change under ' +
      'staffing or of gates.full while the state of a lane does not read, since such a change reaches each open ' +
      'lane. A change of the path of a code repository is refused where the new path is not the top of its ' +
      'checkout, where that checkout lacks the default branch of the row or the base or a commit of a task of an ' +
      'open lane of the repository, where the state of a lane of the repository does not read, and while an open ' +
      'lane of the repository holds a run that is prepared, starting or started. A repository that no open lane ' +
      'names gets the same checks, since a lane can open on it next. Each open lane of the repository then moves to ' +
      'a worktree of the new path with lane_set, and dispatch refuses its runs until then. ' +
      'It reads a profile that fails the check as it stands, so a call can repair it, and a profile without ' +
      'project takes the folder name of the product repository. A change under staffing or of gates.full takes ' +
      'back the pass of plan_check of each open lane that holds one, since plan_check reads both. ' +
      'A change under staffing ' +
      'also ends each prepared run of a task purpose of each open lane, whether or not the lane holds a pass: a ' +
      'task whose implement and fix runs never started goes back to open, a fix round that never started gives its ' +
      'round back, and the controller dispatches the ended runs again after the next pass of plan_check. With such a ' +
      'change it estimates the applied staffing option of each open lane again under the changed profile. A lane ' +
      "whose estimate is now above staffing.fable_limit goes back to the staffing state waiting without the owner's " +
      'words, since those words approved the option under the earlier profile, and dispatch and the spawn refuse ' +
      "each run of the lane until staffing_apply gets the owner's words. Such a change is refused while the plan of " +
      'a lane with applied staffing has no outline that reads, since no estimate shows its option under the limit, ' +
      'and the author repairs the outline through a dispatch of outline. ' +
      'Each lane that it changes gets a journal line, which names the ended runs under ended and, for a lane that it ' +
      'set to waiting, has the event staffing with the option and the estimate. Commits project.yaml with the folder ' +
      'of each such lane, and a call that changes nothing writes and commits nothing. Answers the changed paths ' +
      'under changed, such as staffing.roles.reviewer or code.web, under origin the origin URL of the checkout of ' +
      'each code repository whose path changed by its name, with the user, the password, the query and the ' +
      'fragment of a URL with a scheme taken out, or null where git names no origin, the lanes whose pass it took ' +
      'back under plan_check, the ended ' +
      'runs under ended and the lanes that it set to waiting under staffing. The skill pipeline:init calls it.',
    inputSchema: {
      type: 'object',
      properties: {
        product: {
          type: 'string',
          description:
            'The absolute path of the product repository, which holds the records, for this one call. Without it the ' +
            "session's product.",
        },
        code: {
          type: 'array',
          description: 'Code repositories as rows by name.',
          items: {
            type: 'object',
            properties: { ...CODE_ROW, constraints: { ...CODE_ROW.constraints, type: ['string', 'null'] } },
            required: ['name'],
          },
        },
        code_remove: { ...STRINGS, description: 'The names of the code repositories that leave the profile.' },
        gates: { type: 'object', description: 'The keys of gates that change, as full.' },
        landing: { type: 'object', description: 'The keys of landing that change, as merge or push.' },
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
            'The keys of the staffing block that change, in the form of kit/project.yaml of the plugin, with ' +
            'fable_models_add and fable_models_remove in place of fable_models.',
        },
        first_lane: { type: 'integer', minimum: 1, description: 'The number of the first lane, as lanes.first.' },
        owner_mark: {
          type: ['string', 'null'],
          description:
            "The product's own definition, in words, of the questions that stay with the owner. null or a blank " +
            'text clears it.',
        },
      },
    },
    isForRoleAgents: false,
    run: setProfile,
  },
  {
    name: 'project_init',
    description:
      'Sets up the records of a project under pipeline/ of its product checkout: project.yaml from the input, with ' +
      'the branch of the product checkout as product_branch, a stub of constraints.md, a .gitignore with the rules ' +
      'for scratch/ and *.tmp, and the register index. It leaves constraints.md or the .gitignore that exists as it ' +
      'is, since the owner edits them, and writes a project.yaml of the product checkout that does not parse anew. ' +
      'Refuses a product path in no checkout with a working tree, as a bare repository or a path inside .git, a ' +
      'product path below the top of its checkout, a product checkout with a detached HEAD, a repository one of ' +
      'whose checkouts holds a profile in pipeline/project.yaml, which profile_set changes, or whose other checkout ' +
      'holds a pipeline/project.yaml that does not parse, and a repository one of whose other branches, a ' +
      'remote-tracking one included, holds pipeline/project.yaml in its commit, with that branch named without its ' +
      'remote. Commits what it wrote on the branch of the product checkout and answers ' +
      'the paths. It selects no product, so a session outside the product repository then selects it with ' +
      'project_use. The skill pipeline:init calls it.',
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
          properties: { merge: { type: 'string' }, push: { type: 'string' } },
          required: ['merge', 'push'],
        },
        seats: {
          type: 'array',
          description:
            'The seat matrix, one row per launcher, model and effort. Each template of each row is one seat of a ' +
            'review point.',
          items: { type: 'object', properties: SEAT_ROW, required: rowFields('seats') },
        },
        staffing: { type: 'object', description: 'The staffing block, in the form of kit/project.yaml of the plugin.' },
        first_lane: {
          type: 'integer',
          minimum: 1,
          description: 'The number of the first lane. Without it the call takes 1.',
        },
        owner_mark: {
          type: 'string',
          description:
            "The product's own definition, in words, of the questions that stay with the owner, which the " +
            'collectors and the controller of an owner walk read in place of the general one. Without it, or with ' +
            'a blank text, project.yaml holds no owner_mark.',
        },
      },
      required: ['product', 'code', 'gates', 'landing', 'seats', 'staffing'],
    },
    isForRoleAgents: false,
    run: initProject,
  },
  {
    name: 'project_use',
    description:
      'Selects a product repository for the process of the session, so that each later call of the main loop takes ' +
      'that product, whatever the folder of the session, also in a new session of the same process after a /clear. ' +
      'A session in a checkout of the product repository finds its product with no selection, and a selection wins ' +
      'over that folder. A role agent takes the product of its run. product can name any checkout of the product ' +
      'repository, and the calls read and write the records in the checkout on the product branch, which ' +
      'product_branch of the profile names. The selection keeps that checkout, which the answer names as product. ' +
      'Refuses a product path that is no absolute path or lies in no git ' +
      'repository, a repository with no profile in a checkout, with the branch named that holds ' +
      'pipeline/project.yaml where one does, a remote-tracking one named without its remote, a checkout on the ' +
      'product branch that git lists as a worktree of the repository while its git folder is that of another ' +
      'repository, as a clone placed where the owner deleted a worktree by hand, and a profile that ' +
      'fails the check of project_init. The product that the ' +
      'session had is the selection of its process, else the product of its folder, else the product of its binding, ' +
      'which a session resumed in a new process keeps. A switch to another product is refused while the lane or the ' +
      'prep that the session is bound to there, or a lane there whose lease the process holds, holds a run that has ' +
      'not ended, and the switch drops that binding. A ' +
      'lane that closed lets the switch pass, since it refuses each spawn and each report of its runs, and so does a ' +
      'lane that the product no longer holds, as after a lane_open whose commit failed. A ' +
      'selection of the same product keeps the binding. ' +
      'A product of the session that does not read now, as after a move of the product repository, gives way with no ' +
      'check of its runs, and the answer names its path under unchecked. Answers the name of the project, the ' +
      'checkout of the records under product, the product branch under branch, the code repositories with name, ' +
      'branch and the path resolved against the product repository, and under missing the resolved code paths that ' +
      'are in no git repository.',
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
      'Adds an item to the register of the project, for a point that the current work does not take up. Writes ' +
      'pipeline/register/items/<id>.md with the head and the body, writes the index pipeline/register/INDEX.md ' +
      'again, commits both and answers the id. The item is open, or assigned when target names a prep or a lane. ' +
      'Refuses a blank body and a blank title.',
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
      'Changes a register item. Adds a history line with the time, the state and the note, and sets the state and ' +
      "the target that the call gives. A key of target replaces the item's value, and null clears it. Refuses a " +
      "blank note, closed without a lane in the target and a commit, and dropped without the owner's words. Writes " +
      'the index again, commits the item and the index and answers the id, the state and the target.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id of the item, as R-0412.' },
        note: { type: 'string', description: 'Why the item changes. The history line holds it.' },
        state: { type: 'string', enum: [...STATES] },
        target: TARGET,
        commit: { type: 'string', description: 'The commit that delivered the item. Needed with state closed.' },
        words: { type: 'string', description: "The owner's words as typed. Needed with state dropped." },
      },
      required: ['id', 'note'],
    },
    isForRoleAgents: false,
    run: inProject(setItem),
  },
  {
    name: 'report_submit',
    description:
      'Hands in the report of a run. A role agent calls it once at the end of its run, and the module finds the ' +
      'dispatch by the agent. Writes the report with a YAML head into the folder of the task, into reviews/ of the ' +
      'lane or into notes/ of the prep. In the folder of a task, the first implement and review write report.md ' +
      'and review.md, a repeated run of either writes report-<n>.md or review-<n>.md, and a fix and a rereview ' +
      'write fix-<round>.md and rereview-<round>.md. A review and a rereview take approved or needs-fixes, and ' +
      'needs-fixes needs a critical or important finding. Each other run takes blocked, done, done-with-concerns or ' +
      'needs-ruling. Each minor finding becomes a lane item. Marks the dispatch ended, records the commits on the ' +
      "task and sets the task's state: review after a done report of an implementer, fixes after needs-fixes, " +
      'approved after approved, and waiting after blocked or needs-ruling. A report of an implement, fix, review or ' +
      'rereview moves the state of its task, unless a later implement, fix, review or rereview of the task followed ' +
      'it, and a report of another purpose with a task records its commits alone. A report on a task that is ' +
      'complete or dropped leaves the task as it is, its commits included, and its journal line names the commits ' +
      'of the report. Refuses a lane that closed. The main loop gives ref and attempt, as the answer of dispatch ' +
      'names them. Refuses a report for another attempt than the dispatch on record, since a later dispatch of the ' +
      'same reference took its place, a report for a dispatch whose report is on record, and a report for a ' +
      'dispatch with no start on record, as a prepared one or one that ended before its start, and takes the first ' +
      'report of a run that ended with its turn. It makes no commit, and answers the path of the report and the ' +
      'ids of the lane items that its minor findings made. A report that the main loop hands in for a run of a lane ' +
      'is refused while another process holds the lane, as status describes, and the report of a role agent lands ' +
      'whatever process holds it.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: [...REPORT_STATUSES] },
        text: { type: 'string', description: 'The report: what was done or found, and the evidence.' },
        commits: { ...STRINGS, description: 'The commits that the run made.' },
        findings: {
          type: 'array',
          description: 'The findings of a review, each with its severity, title, site by symbol and fix.',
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
        questions: { ...STRINGS, description: 'The questions for the controller.' },
        ref: {
          type: 'string',
          description: 'The reference of the dispatch, for a report that the main loop hands in for a run.',
        },
        attempt: {
          type: 'integer',
          minimum: 1,
          description:
            'The attempt of the dispatch, for a report that the main loop hands in for a run, as the answer of ' +
            'dispatch gave it.',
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
      'Records a ruling of a lane or of a prep as a line of its rulings.yaml and answers the id. Refuses a blank ' +
      "text, a controller's ruling without its reason and an owner's ruling without the owner's words as typed. A " +
      "ruling for a task records the task's current round, which the fix ladder reads. For a lane it adds a journal " +
      'line. Refuses a lane that closed. It makes no commit, and the next commit of the folder of the lane or of the ' +
      'prep takes the ruling along.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: { type: 'integer', description: 'The number of the lane. Give lane or prep.' },
        prep: { type: 'string', description: 'The name of the prep. Give lane or prep.' },
        by: { type: 'string', enum: [...RULERS] },
        text: { type: 'string', description: 'The ruling.' },
        reason: { type: 'string', description: 'Why the ruling holds. Needed when by is controller.' },
        words: { type: 'string', description: "The owner's words as typed. Needed when by is owner." },
        task: { type: 'integer', description: 'The task of the lane that the ruling is for.' },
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
    name: 'seat_commands',
    description:
      'Answers the names and the commands of the review seats, one command per line, each a bare Bash command with ' +
      'the absolute path of make-seat-blocks.sh or run-seat.sh in seats/ of the plugin, and starts no seat. A seat ' +
      'is one template on one row of the seat matrix, seats of the profile, and its name is <template>-<row>, which ' +
      'is also the name of its report file and its name for check_record. The answer holds each template of each ' +
      'row, and the seats run side by side. With lane and point, it refuses a lane that closed. With lane and ' +
      "point 2: the blocks of the branch diff of the lane's worktree against its base into reviews/point-2/ of the " +
      'lane, and one run per seat with its report there. The blocks take HEAD as the head, and once a seat check of ' +
      'the stage branch-review is on record they keep the Head of the earlier blocks, so that a new run of a failed ' +
      'seat reviews the revision of the other seats. With lane and point 1, at any stage: commits the lane folder ' +
      'in the product repository, refuses when that commit lacks spec.md or plan.md of the lane, as where an ignore ' +
      'rule kept one out, or holds one as a symbolic link, of which a seat would read the link text alone, writes ' +
      'the blocks of a document target into reviews/point-1/ and answers the runs alone. ' +
      "The blocks name the lane's worktree as the repository, the commit and the paths of spec.md and plan.md in " +
      'it, so that each seat reads the documents as that commit holds them. They name the checkout of the records ' +
      'as the product, or the worktree where it shares the git folder of the product repository, so that the seat ' +
      'gets no folder that holds the other worktrees of that repository. Once a seat check of the stage ' +
      'review-point-1 is on record they keep the Commit of the earlier blocks, so that a new run of a failed seat ' +
      'reads the documents of the other seats. With repo, base and head: the commands of point 2 for that range, in ' +
      'pipeline/scratch/reviews/<time>/ of the project or in a folder of mktemp -d with no product. With repo and ' +
      'head working-tree, and no base or the base HEAD: it writes the blocks of the working tree diff itself into ' +
      'that folder and answers the runs alone, and it refuses another base, since the blocks take HEAD as the base. ' +
      'The launcher, the model and the effort of a seat come from its row, and a call with no product has the one ' +
      'row default with the launcher default and the effort max. Before it writes anything, it refuses a repo, or ' +
      'the worktree of the lane of a call with lane and point, or at point 1 the product that its blocks name, ' +
      `that is no ${REPO_FORM}, a row that the matrix lacks, a model of the call that is no ${MODEL_FORM}, a call ` +
      'whose rows run none of its templates, and a launcher that is no executable file in ' +
      '~/.claude/seat-launchers/, with a line that names it and the launchers that are installed. At point 2 and ' +
      'for a range or a working tree it ' +
      'makes no commit. The blocks of point 1 follow its commit, and the next commit of the lane takes them along, ' +
      'as it takes the files of point 2.' +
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
          description:
            `The absolute path of the checkout to review, a ${REPO_FORM}, since run-seat.sh writes it unquoted ` +
            'into the allow rules of the seat.',
        },
        base: {
          type: 'string',
          description:
            'The base ref of the branch diff, needed with repo and a head other than working-tree. A working tree ' +
            'review takes no base or the base HEAD, since its blocks take HEAD as the base.',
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
          enum: [...EFFORTS],
          description: 'The effort of each seat of the call. Without it the effort of the row of the seat.',
        },
        launcher: {
          type: 'string',
          description:
            'The name of the seat launcher that starts each seat of the call, in place of the launcher and the ' +
            'model of its row. Without it the launcher of the row.',
        },
        model: {
          type: 'string',
          description:
            'The model that goes to the launcher of each seat of the call. Without it the model of the row, and ' +
            `with launcher and no model the launcher sets its own. Refused when it is no ${MODEL_FORM}, since the ` +
            'launcher would read a model such as --some-flag as a flag of its own.',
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
      "Applies an option of the outline in the lane's plan.md as the staffing of the lane: records the option with " +
      "its deviations, its estimated Fable use and the owner's words, and adds a journal line with the words. It " +
      'makes no commit, and the next commit of the lane takes the records along. Refuses a lane that closed. ' +
      'Refuses an option that the outline lacks, an option whose deviation names a model below the floor of the ' +
      "profile or of no known family, and an option above the Fable limit of the profile without the owner's " +
      "words. An option at or below the limit passes without words, and its journal line is marked for the owner's " +
      'eye. ' +
      STAFFING_CHANGE +
      'Answers the models of each task by role.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        option: { type: 'string', description: 'The name of an option of the outline.' },
        words: {
          type: 'string',
          description: "The owner's words as typed. Needed for an option above the Fable limit.",
        },
      },
      required: ['lane', 'option'],
    },
    isForRoleAgents: false,
    run: inProject(apply),
  },
  {
    name: 'staffing_propose',
    description:
      "Estimates the Fable use of each option of the outline in the lane's plan.md, from the mean use of a run " +
      "per role in the project's closed lanes or the profile's start values. Refuses a lane that closed. Refuses an " +
      'outline with no option recommended, and an outline with an option whose deviation names a model below the ' +
      'floor of the profile or of no known family. Writes the option ' +
      "recommended as the staffing of the lane: applied, with a journal line marked for the owner's eye, at or below " +
      "the Fable limit of the profile, and waiting above it, which holds the lane until staffing_apply gets the " +
      "owner's words. " +
      STAFFING_CHANGE +
      'It makes no commit, and the next commit of the lane takes the records along. ' +
      'Answers one row per option with its deviations and its estimate, the limit and the state, and under replaced ' +
      "an applied staffing that the write took the place of, with the owner's words." +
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
      'Answers where a lane, a prep or the project stands. For a lane: its stage, the HEAD of its worktree, the path ' +
      'of its code repository resolved against the product repository under code_path (null where the profile names ' +
      'no such repository, as for a closed lane whose code repository left the profile), its tasks by state with ' +
      "the fix round of each open task, what waits for a ruling or for the owner's words, the " +
      "inbox notes that the lane had not seen, its open lane items, its use, the rulings marked for the owner's eye " +
      'under eye and the journal lines marked for it under eye_journal, the next step and the stages of its kind. ' +
      'The next step after a failed run of a gate, a scan or a seat comes from the newest run of each at the current ' +
      'stage. A check with no stage counts at each stage until a later run of the same kind and name replaces it. ' +
      'The use counts cache writes, input and output: of the role agents on Fable-type models against the Fable ' +
      'limit, of the role agents on all models, and of the main loop. For a prep: its state, its scope, its lanes, ' +
      "its runs that have not ended, the rulings marked for the owner's eye under eye and its next step. Each row " +
      'of lanes holds name, lane, stage and closed, a boolean. A row that names no lane has lane and stage null, and ' +
      'a lane whose records do not read has stage null and closed false. ' +
      'Without lane and prep: the open lanes with their stages, the preps that are not handed over with their ' +
      'states and next steps, and the register items that are neither closed nor dropped, by kind. ' +
      'Each lane is held by the main loop of one process at a time through the lease of the lane, which names the ' +
      'session, its process and the time of its last turn or call that wrote the lane. The first call of the main ' +
      'loop on a lane that no process holds takes the lease, and each later call of the same process that writes the ' +
      'lane refreshes it, so the lease stays with the process over a /clear. Each turn that the process counts in ' +
      'the lane moves the time of the lease. A status of the holder writes only where its session ' +
      'changed or new inbox notes wait, so it answers while the checkout of the records is in a merge or on another ' +
      'branch. A call of another process that would write the lane is refused with the holder and the time ' +
      'of its last turn or call named. A status from such a process answers with no binding and no inbox take and ' +
      "writes nothing. take true with lane moves the lease to this session on the owner's word, for a holder that " +
      "ended without a release, and adds a journal line marked for the owner's eye. A move from another process sets " +
      'each run that the former holder claimed and never started back to prepared, answered under released with its ' +
      'ref and the prompt of its dispatch, or ends it where its task closed or the pass of plan_check on record does ' +
      'not cover it, answered under ended, where a task that the end gives back to open needs plan_check again, and ' +
      "a second journal line marked for the owner's eye names both. take is " +
      'refused without lane, from a role agent and on a lane that closed. The end of a session releases the leases ' +
      'of its process unless the end is a /clear, and an end by a resume keeps the selection of project_use for the ' +
      'session that goes on in the process. The release sets back or ends each run that the process claimed and ' +
      'never started by the rule of a move, with the same journal line. An end by a resume leaves a lane that holds ' +
      'such a claim with its lease and the claim, since the start can still be under way in the process, and the ' +
      'release at the exit of the process sets the claim back. A lease that the release has no time for ' +
      'stays for take. The answer of a lane holds lease with the session, the time and ' +
      'yours, which tells whether the process of the call holds it, or null. ' +
      'A call of the main loop that names a lane, from the process that holds it or on a free lane, binds the ' +
      'session to it, and for a lane that has not closed it takes up the new inbox notes, each with a journal line. ' +
      'A call of the main loop that names a prep binds the session to the prep, except a session bound to a lane of ' +
      'the project that has not closed, which keeps its lane unless the call gives bind. A role agent gets no inbox ' +
      'notes, which stay for the controller. It makes no commit, and the next commit of the lane takes the records ' +
      'along.',
    inputSchema: {
      type: 'object',
      properties: {
        lane: { type: 'integer', description: 'The number of the lane. Give lane, prep or neither.' },
        prep: { type: 'string', description: 'The name of the prep. Give lane, prep or neither.' },
        take: {
          type: 'boolean',
          description:
            "With lane, moves the lease of the lane to this session on the owner's word, for a holder that ended " +
            'without a release, as after a crash or a reload of the plugin.',
        },
        bind: {
          type: 'boolean',
          description:
            'With prep, binds a session of the main loop to the prep even while it is bound to a lane that has not ' +
            'closed, for a session that takes up the work of the prep. Without prep it changes nothing, since a ' +
            'status of a lane binds the session to the lane in any case and a status of the project binds none.',
        },
      },
    },
    isForRoleAgents: true,
    run: inProject(statusText),
  },
  {
    name: 'task_close',
    description:
      'Closes a task of a lane as complete or dropped, ends each prepared dispatch of the task, adds a journal line ' +
      'and commits the lane. Refuses a lane that closed, and a task that is complete or dropped. A close as ' +
      'complete reads the newest report of an implement or a fix of the task, which needs the status done or ' +
      'done-with-concerns, and the newest report of a review or rereview of the task, which needs to be approved. ' +
      'Newest means the run dispatched last among ' +
      'those that handed in a report. The approving run needs a dispatch after the last dispatch of an implement or ' +
      'a fix of the task, with a report or not. The close also needs each commit of the task below the HEAD of the ' +
      'worktree, and a ruling for the task stands in for the approving verdict. A drop needs such a ruling. A close ' +
      "by a ruling gets a journal line marked for the owner's eye. Answers the inbox entries that the lane had not " +
      'seen, each with a journal line, and the next task: the lowest open one whose dependencies are complete, where ' +
      'a dropped dependency counts as complete with a ruling for that next task.' +
      HELD,
    inputSchema: {
      type: 'object',
      properties: {
        lane: LANE,
        task: { type: 'integer', description: 'The task of the lane.' },
        outcome: { type: 'string', enum: [...OUTCOMES] },
        ruling: { type: 'string', description: 'The id of a ruling of the lane for the task.' },
      },
      required: ['lane', 'task', 'outcome'],
    },
    isForRoleAgents: false,
    run: inProject(closeTask),
  },
]
