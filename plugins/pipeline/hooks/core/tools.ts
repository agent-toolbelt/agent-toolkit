import { dispatch, laneOfScope, parseRef, PURPOSES, ROLES } from './dispatch'
import { sendInbox } from './inbox'
import { LANE_KINDS, moveStage, openLane } from './lanes'
import { checkPlan } from './plan'
import type { Call, Input, Ports } from './ports'
import { PREP_STATES, setPrep } from './preps'
import { boundOf, findProject, initProject, type Project } from './project'
import { addItem, KINDS, ORIGINS, setItem, STATES } from './registry'
import { addRuling, RULERS } from './rulings'
import { runOf } from './spawn'
import { apply, propose } from './staffing'

export type ToolDef = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  isForRoleAgents: boolean
  run(ports: Ports, call: Call, input: Input): Promise<string>
}

type Operation = (ports: Ports, project: Project, call: Call, input: Input) => Promise<string>

function inProject(operation: Operation): ToolDef['run'] {
  return async (ports, call, input) => operation(ports, await findProject(ports, call.cwd), call, input)
}

/**
 * The lane that a call comes from: for a role agent the lane of its newest dispatch, and for the main loop the lane
 * that the session is bound to. The binding is the main loop's, which can look at another lane than the one that a role
 * agent works in, so a role agent's lane comes from its dispatch alone, and a run of a prep has none.
 */
async function laneOfCall(ports: Ports, call: Call): Promise<number | null> {
  if (call.agentId !== undefined) {
    const run = await runOf(ports, call.agentId)
    return run === undefined ? null : (laneOfScope(parseRef(run.ref).scope) ?? null)
  }
  return (await boundOf(ports, call)).lane ?? null
}

const STRINGS = { type: 'array', items: { type: 'string' } }

const TARGET = {
  type: 'object',
  description: 'The prep, the lane or both that take the item up.',
  properties: {
    prep: { type: ['string', 'null'], description: 'The name of a prep.' },
    lane: { type: ['integer', 'null'], description: 'The number of a lane.' },
  },
}

export const TOOLS: ToolDef[] = [
  {
    name: 'dispatch',
    description:
      'Prepares the run of a role agent of a lane or a prep, which is the one way to start one. Cuts the brief from ' +
      "the kit's template of the purpose into tasks/NN/brief.md for implement and into scratch/briefs/ of the lane " +
      'for each other purpose, or takes the filled brief file of the call. Records the dispatch as prepared with its ' +
      'role, model and brief, sets the task of an implement or a fix to running, adds a journal line for a lane and ' +
      'binds the session to the lane or the prep. It makes no commit, and the next commit of the folder of the lane ' +
      'or the prep takes the records along. A fix takes the next round: rounds 1 and 2 resume the ' +
      "task's implementer, round 3 starts on the escalation model of the profile, and a later round needs a ruling " +
      'for the task after the round before and resumes the implementer. fold, outline and plan resume the agent of ' +
      "the lane's newest author run. Refuses while the staffing of the lane waits, a task purpose before plan_check " +
      'passed or for a complete or dropped task, and a template slot that the cut leaves without a value. Answers ' +
      'the reference, the action (resume or start), the agent type, the model, the one-line prompt and, for a ' +
      'resume, the agent to resume. The prompt goes to the Agent tool with the agent type and no model.',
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
            "The absolute path of a filled brief file, which wins over the kit's template. Needed for a purpose " +
            'with no template and for each run of a prep.',
        },
        fresh: {
          type: 'boolean',
          description:
            'Starts a new agent on the same model where the dispatch would resume one that cannot be resumed. A fix ' +
            'with fresh takes its round again while the dispatch of that round has not started.',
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
      'of its next lane_stage, which adds the journal line of the note. Answers the path of the note.',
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
    name: 'lane_open',
    description:
      'Opens a lane in the project. Takes the next lane number, writes pipeline/lanes/<nnn>-<name>/ with lane.yaml, ' +
      'ledger/state.yaml at the stage open and the first journal line, and commits the folder. With prep it writes ' +
      "the number into the prep's row of the lane and commits prep.yaml with the folder. Binds the session to the " +
      'lane and answers the number, the folder and the stages of the kind.',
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
          description: 'The absolute path of the worktree of that code repository that the lane works in.',
        },
        base: {
          type: 'string',
          description:
            "The commit that the lane starts from. Without it the merge base of the worktree's HEAD and the default " +
            'branch of the code repository.',
        },
        branch: { type: 'string', description: 'The branch of the lane in the worktree.' },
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
    name: 'lane_stage',
    description:
      'Moves a lane to a stage of its kind, adds a journal line and commits the lane. A move to another stage than ' +
      "the next one needs a reason, and a move with a reason gets a journal line marked for the owner's eye. " +
      'Answers the stage, its skill, the stages of the kind and the inbox entries that the lane had not seen, each ' +
      'with a journal line.',
    inputSchema: {
      type: 'object',
      properties: {
        lane: { type: 'integer', description: 'The number of the lane.' },
        to: { type: 'string', description: "The id of a stage of the lane's kind." },
        reason: { type: 'string', description: 'Why the lane leaves the order of the stages.' },
      },
      required: ['lane', 'to'],
    },
    isForRoleAgents: false,
    run: inProject(moveStage),
  },
  {
    name: 'plan_check',
    description:
      "Checks plan.md of a lane against the register, the profile and the lane's applied staffing, and refuses " +
      'with the faults by task: a task without an entry or an outline row, a task block with a missing key or with ' +
      'another class than its outline row, an id in delivers that the register holds neither open nor assigned, a ' +
      'dependency on an unknown task, a check that is the full gate, and for a task that has not started a detail ' +
      'other than full for an opus implementer or contract for a Fable-type one. Refuses while the staffing is not ' +
      'applied. On a pass it adds each new task to the state as open, marks the plan as checked, adds a journal ' +
      'line and answers the task table. It makes no commit, and the next commit of the lane takes the records along.',
    inputSchema: {
      type: 'object',
      properties: { lane: { type: 'integer', description: 'The number of the lane.' } },
      required: ['lane'],
    },
    isForRoleAgents: false,
    run: inProject(checkPlan),
  },
  {
    name: 'prep_set',
    description:
      'Starts a prep at the state collect, or changes it. Writes pipeline/preps/<name>/prep.yaml with the fields ' +
      'that the call gives. Each id that enters the scope becomes assigned to the prep in the register, and each id ' +
      'that leaves it becomes open again. Commits the folder of the prep with the changed register files and ' +
      'answers the prep.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Lowercase letters, digits and hyphens. The folder of the prep takes it.',
        },
        state: { type: 'string', enum: [...PREP_STATES] },
        scope: {
          ...STRINGS,
          description: 'The register ids that the prep takes up, each open or assigned. The list replaces the scope.',
        },
        lanes: {
          type: 'array',
          description:
            'The lanes that the prep hands over. The list replaces the lanes, and a row with no lane keeps the ' +
            'number that its name had.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'The name that lane_open gets for the lane.' },
              handover: { type: 'string', description: 'The file of the handover note in the folder of the prep.' },
              lane: {
                type: ['integer', 'null'],
                description: 'The number of the lane, which lane_open with prep writes.',
              },
            },
            required: ['name', 'handover'],
          },
        },
        next: { type: 'string', description: 'The next step of the prep.' },
      },
      required: ['name'],
    },
    isForRoleAgents: false,
    run: inProject(setPrep),
  },
  {
    name: 'project_init',
    description:
      'Sets up the records of a project under pipeline/ of its product repository: project.yaml from the input, a ' +
      'stub of constraints.md when it is absent, the ignore rule for scratch/ and the register index. Commits them, ' +
      'maps the product repository and each code repository to the project, and answers the paths. The skill ' +
      'pipeline:init calls it.',
    inputSchema: {
      type: 'object',
      properties: {
        product: {
          type: 'string',
          description: 'The absolute path of the product repository, which holds the records.',
        },
        code: {
          type: 'array',
          description: 'One entry per code repository.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              path: { type: 'string', description: 'The absolute path.' },
              branch: { type: 'string', description: 'The default branch.' },
              sources: { ...STRINGS, description: 'The source folders.' },
              chunks: { ...STRINGS, description: 'The folders that a simplify round reviews as one chunk each.' },
            },
            required: ['name', 'path', 'branch', 'sources', 'chunks'],
          },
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
          type: 'object',
          properties: { route: { type: 'string' }, effort: { type: 'string' } },
          required: ['route', 'effort'],
        },
        staffing: { type: 'object', description: 'The staffing block, in the form of kit/project.yaml of the plugin.' },
        first_lane: {
          type: 'integer',
          description:
            'The number of the first lane. Without it a later call keeps the number in project.yaml, and a first ' +
            'call takes 1.',
        },
      },
      required: ['product', 'code', 'gates', 'landing', 'seats', 'staffing'],
    },
    isForRoleAgents: false,
    run: initProject,
  },
  {
    name: 'register_add',
    description:
      'Adds an item to the register of the project, for a point that the current work does not take up. Writes ' +
      'pipeline/register/items/<id>.md with the head and the body, writes the index pipeline/register/INDEX.md ' +
      'again, commits both and answers the id. The item is open, or assigned when target names a prep or a lane.',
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
        words: { type: 'string', description: "The owner's words as typed. Needed when origin is owner." },
      },
      required: ['kind', 'title', 'body', 'origin'],
    },
    isForRoleAgents: true,
    run: async (ports, call, input) =>
      addItem(ports, await findProject(ports, call.cwd), call, input, await laneOfCall(ports, call)),
  },
  {
    name: 'register_set',
    description:
      'Changes a register item. Adds a history line with the time, the state and the note, and sets the state and ' +
      "the target that the call gives. A key of target replaces the item's value, and null clears it. Refuses " +
      "closed without a lane in the target and a commit, and dropped without the owner's words. Writes the index " +
      'again, commits the item and the index and answers the head.',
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
    name: 'ruling_add',
    description:
      'Records a ruling of a lane or of a prep as a line of its rulings.yaml and answers the id. Refuses an ' +
      "owner's ruling without the owner's words as typed and a controller's ruling without its reason. A ruling " +
      "for a task records the task's current round, which the fix ladder reads. For a lane it adds a journal line. " +
      'It makes no commit, and the next commit of the folder of the lane or of the prep takes the ruling along.',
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
    name: 'staffing_apply',
    description:
      "Applies an option of the outline in the lane's plan.md as the staffing of the lane: records the option with " +
      "its deviations, its estimated Fable use and the owner's words, and adds a journal line. It makes no commit, " +
      'and the next commit of the lane takes the records along. Refuses an option that the outline lacks, an option ' +
      'whose deviation names a model below the floor of the profile or of no known family, and an option above the ' +
      "Fable limit of the profile without the owner's words. An option at or below the limit passes without words, " +
      "and its journal line is marked for the owner's eye. A staffing other than the one that a passed plan_check " +
      'saw takes the pass back, and the journal line and the answer say to run plan_check again. Answers the models ' +
      'of each task by role.',
    inputSchema: {
      type: 'object',
      properties: {
        lane: { type: 'integer', description: 'The number of the lane.' },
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
      "per role in the project's closed lanes or the profile's start values. Refuses an outline with an option " +
      'whose deviation names a model below the floor of the profile or of no known family. Writes the option ' +
      "recommended as the staffing of the lane: applied, with a journal line marked for the owner's eye, at or below " +
      "the Fable limit of the profile, and waiting above it, which holds the lane until staffing_apply gets the " +
      "owner's words. A staffing other than the one that a passed plan_check saw takes the pass back, and the " +
      'journal line and the answer say to run plan_check again. It makes no commit, and the next commit of the lane ' +
      'takes the records along. Answers one row per option with its deviations and its estimate, the limit and the ' +
      'state.',
    inputSchema: {
      type: 'object',
      properties: { lane: { type: 'integer', description: 'The number of the lane.' } },
      required: ['lane'],
    },
    isForRoleAgents: false,
    run: inProject(propose),
  },
]
