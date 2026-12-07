# User requests recorded for later work

Each entry holds a request of the owner that no session took up when it was made, with the owner's words, the facts
that the request rests on and the questions that its work starts from. An entry that lands gets a status line under
its heading.

## 2026-11-23: a live check of the author rule in a prep with more than one lane, ahead of the rule's commit (owner)

**Status.** On 2026-11-30 the owner had the change committed ahead of the check, as b9ddc2f "Share one spec author
over the lanes of a prep", with the work of `collecting-owner-items` split into commits of its own. The live check
below stays open.

**The request.** The owner filed the live check of the pipeline plugin's author rule as a task of this repository, and
the commit of the rule's change follows that check. The owner's words: "file 3 as a task in the agent-toolkit repo. we
ahould in general build a short wvaluation test in this repo to make sure the pipeline works and to catch regressions
(potentially using an existing eval framework). but this is not for this esssion. report it dirably in the agenttoolkit
lwdger/user reequests or similar and memlry". The "3" is the third option of the question that the owner answered: a
live check, then the commit. The second half of the answer is the entry below.

**The change that waits.** On 2026-11-23 the change stands uncommitted in the main checkout, in `plugins/pipeline`
(`hooks/core/dispatch.ts`, `spawn.ts`, `tools.ts` and `types.ts`, `tests/dispatch.test.ts` with
`tests/support/preps.ts`, `agents/author.md`, `kit/brief-author.md`, six skills) and in `scripts/smoke.sh`. The skill
`collecting-owner-items` also holds uncommitted work of 2026-11-19 and 2026-11-20 that is no part of the change. The
rule that the change builds:

- In a prep whose `prep.yaml` lists more than one lane, a `spec` dispatch resumes the lane's own newest started spec
  author. Where the lane holds none, it resumes the newest started spec author over the prep's lanes, ranked by the
  start time of the run.
- `fresh: true` starts a new spec author, for a lane that shares little context with the other lanes of its prep and
  for a lane that another session runs.
- `outline`, `plan` and `fold` resume the lane's own plan author.
- A prep with one lane keeps one author for each part.

The reason for the rule is the owner's: specs that share most of their context get one author, so that the shared
context is read once and not once for each author. `claude plugin test plugins/pipeline` passes 116 of 116 on the
change, and two reviews read it.

**What no test and no review verified.** Each point needs real client sessions.

1. Whether the engine calls the spawn hook for a resume by message. `recordSpawn` marks a run as `started` and writes
   its start time and its agent. Where the hook does not run for a resume, the run stays `prepared`, and `isStarted`
   reads it as not started. A second `spec` of that lane then finds no started spec run of its own and resumes the
   newest spec author of the prep. In a prep where a fresh author wrote the spec of a later lane, that is another
   author than the one who wrote the lane's spec.
2. Whether a second session in the same product checkout reads the lane states that the first session wrote, and
   whether it can resume an agent that the first session started. The skills tell a session that runs one lane of a
   shared prep to dispatch that lane's `spec` with `fresh: true`, and only once `mcp__pipeline__status` shows each
   other lane of the prep past the stage `spec`.

**The check.** A scratch product, as `scripts/smoke.sh` builds one, with a prep of three lanes:

1. The `spec` of lane 1, which starts an author.
2. The `spec` of lane 2, which resumes that author by message. Read the run of lane 2 in its lane state: it must read
   `started` with a start time and the author's agent id.
3. The `spec` of lane 3 with `fresh: true`, which starts a second author.
4. The `spec` of lane 2 again. It must resume the first author.
5. A second session in the same checkout calls `mcp__pipeline__status` and dispatches the `spec` of a fourth lane with
   `fresh: true` and without it. Record what each call answers.

The break that the check catches: a resume by message that leaves its run `prepared`, so that step 4 resumes the author
of lane 3. Nothing else catches it. The unit cases call `recordSpawn` themselves, and the smoke run holds a prep with
one lane. The estimate is two client sessions and four short author runs.

**After the check.** A fault goes to the owner with its fix. Where the check passes, the change is committed apart from
the earlier uncommitted work in `collecting-owner-items`, which needs a split of that file by hunk.

## 2026-11-23: a short evaluation run that proves the pipeline and catches regressions (owner)

**The request.** The owner wants a short evaluation in this repository that shows that the pipeline works and that
catches a regression, and names an existing evaluation framework as a possible base. The owner's words are quoted in
the entry above. The owner set it apart from the session of 2026-11-23, so no work on it is started.

**What stands today.** The gate of the README runs the unit cases of the hooks module through `claude plugin test`,
the type check, the validation and the reference check. The smoke run (`scripts/smoke.sh`) drives one headless session
through one lane of the kind `plan` in a scratch product and checks eight points. The README estimates one smoke run at
10 to 15 USD and 30 to 45 minutes, and no run of the whole lane is measured yet. The smoke run holds a prep with one
lane and starts no seat.

**Questions that the work starts from.**

- Which behavior the evaluation proves that the gate and the smoke run do not. The check of the entry above is the
  first candidate: the author rule in a prep with more than one lane.
- Which framework carries it. `claude plugin eval` of the CLI is the first one to read, and its fit is not read yet.
  The other candidate is a shorter profile of `scripts/smoke.sh`.
- What one run may cost in dollars and in minutes, so that it can run ahead of each change to the plugin.
- When it runs: by hand ahead of a commit to `plugins/pipeline`, or on a schedule.

Each case of the evaluation names the regression that it catches and what the gate already catches of it. A case that
the unit cases cover is not written a second time.

## 2026-11-23: a silent controller that calls the owner's attention once, in the chat and in the ledger (owner)

**The request.** The owner wants the controller session of the pipeline to stay as silent as it can, with no update that
the owner did not ask for. The session still needs a way to call the owner's attention, for example to an item that the
owner must rule or that needs the owner's eye. The session prints each such signal one time in the chat. It also writes
the signal to the ledger in a form that lets a mod show a mark, for example next to the progress or the current step.
The owner asked for this record only, so no work on it is started. The owner's words: "the conteoller session should be
as silent as possible. not unasked updates. but we need a way foe the session to signal attention eg for items that must
be ruled by the owner or need owner attention. thesr should be pronted 1 time in chat (never multiple times or after
each tuen) ans also notfed in the live ledger in a soeciaö way that allows the mod to eg show an indicator next to the
progress / current step etc".

**What stands today.** The hooks module of the pipeline plugin (`plugins/pipeline/hooks/register.ts`) sets one status
line through `$.ui.status` after each call of a pipeline tool and at the end of each turn. `statusLineOf` in
`hooks/core/status.ts` builds the line as `lane <n> · stage <id> · tasks <a> closed, <b> open · Fable <n> of <limit> ·
inbox <n> new`. Only a session bound to a lane gets the line, and a session bound to a prep gets none. The line holds no
mark for a point that waits for the owner.

The hooks write the ledger of a lane while the lane runs. It is the folder `ledger/` of the lane, with `inbox/`,
`journal.yaml`, `open-items.yaml`, `rulings.yaml` and `state.yaml`. Two states in `state.yaml` wait for the owner today:
a staffing option above the Fable limit (`staffing.state: waiting`) and a task in the state `waiting` after a report of
blocked or needs-ruling. `mcp__pipeline__status` of the lane lists both under `waiting` and names the step under `next`.

The mark for the owner's eye (`eye: true`) sits on a ruling of `rulings.yaml` or on a journal line, for example the line
of a stage move past the next stage. The lane status lists the marks under `eye` and `eye_journal`. A mark holds no
state of open or seen, so a reader cannot tell a point that the owner saw from one that waits.

One rule of `running-lanes` already prints a point once: a seat that fails goes into the first line of the controller's
next message to the owner.

**Questions that the work starts from.**

- Which points raise the signal. The candidates are a failed seat, an owner item that the sort of
  `presenting-owner-items` leaves to the owner, a ruling or a journal line marked for the owner's eye, and the two
  waiting states above.
- Where the signal lives in the ledger. One candidate is a list of open signals in `state.yaml`, each with an id, its
  kind, a text, the time it was raised and the time it was cleared, so that a mod reads the open signals without a read
  of the journal.
- How the session prints a signal one time. The hook can mark a signal as shown once a tool answer or a status carried
  it, so that a later turn or a second session does not print it again. A further question is what clears a signal: the
  owner's ruling through `ruling_add` with `by: owner`, or a tool call of its own.
- Which mod shows the mark: the status line of the pipeline's own hooks module, next to `stage`, or a separate mod that
  reads the ledger. A session bound to a prep has no status line today.
- What "as silent as possible" removes from the skills. The work lists each message to the owner that a skill of
  `plugins/pipeline` asks the controller to send without a request of the owner.

## 2026-11-23: a handover of the controller session, on its context window, on a signal of the router or by hand (owner)

**The request.** The owner wants the controller session to hand over once its context window fills to a share that the
owner sets. At that share the pipeline tells the model to wrap up. The model writes a continuation block to the ledger
and calls a tool of the mod. The tool clears the session and submits a continuation prompt with a link to the ledger
file. No work on it is started. The owner's words: "i also want a handover functionality that teiggers after a
configurable clntext percentage fill (notify the model to wrap up and add a continuation block to thr ledger and call a
mod tool). the mod tool should clear the session and post a continuation prompt with w link to thr ledger file." In a
later message the owner named the hook of the auto-compaction as a possibly better trigger: "ah maybe the autocompact
hook is the better teigger for the handoff".

**The owner's later points.** The owner added these points, with no ruling yet:

- The compaction window must leave room for the turn that wraps up.
- An update of the handover after each turn costs too many tokens.
- The handover can be a mod of its own, because the owner has a second use: the router tells the Phoebis Companion when
  it is about to shed an agent or a session, and for the main session that can trigger a handover that saves tokens. A
  failover that is close or a pool allowance that is nearly used up can also tell the session to hand over. The owner is
  not sure of this second use, because the timing is critical: an agent must not stop too early, and a session must not
  hand over with no need.
- The ledger is in part a handover document already.
- A manual command `/handoff` restarts the session at the progress that the ledger holds.
- A compromise: the mod tools write more facts to the ledger, so that a handover message in prose can stay short, and a
  missing one does little harm, because the next session recovers the context from the facts of the ledger.
- The mod tools take incremental updates, so that the model writes few output tokens for each update.

The owner's words: "i guess we have to pick a window that leaves room. updating the handover after each turn will waste
lots od tokens. also more brainstoeming whether the habdover should be a separate mod, because i have anltrer usecase in
mind. the phoebis compankon should get notified by the eouter when an agent or a session is about to be shedded. for the
main session this could teigger a handober to save tokens. also if a failover is imminent or thr whole pool allowance is
nearly used a notification to the session to teigger a handoff might be good. not 100% sure since timing is ceitical to
not stop agents too esrly ans to not handoff without meed. the lesger itself is a bit of a handoff document itself
probably. maybe a manual /handoff commans that restsrts thr session at thr current lesger orogress is also goos tomhabe.
maybe wr can habe a compromise that updates the ledger with thr mod tools with more info so that prose habdover messages
can be minimal abs a missing one would not be super bad since context can be recoveted from lesger favts or someting".
In a further message: "lets make sure the mod tools allow for incremental updates so that the model does notnhavw to
oroeucr many output tokens".

**What stands today.** The hooks module of the pipeline (`plugins/pipeline/hooks/register.ts`) registers the
`mcp__pipeline__*` tools and hooks `turn.complete`, where it records the token use of the turn and sets the status line.
It reads no share of the context window, hooks no compaction and has no handover. The engine API of the mods offers the
parts that the request names:

- `$.command.run({ command })` runs a slash command as if the person typed it, queued until the session is idle. Its
  docs say that it rejects inside a hook that the turn waits on.
- `$.prompt.submit({ text })` submits a prompt that the model reads as a user turn, once the session is idle.
- `$.session.usage()` answers `context.percent`, the share of the context window in use, and `autoCompactThreshold`, the
  token count at which the auto-compaction runs.

The engine raises the hook `session.compact` before each compaction. Its `trigger` is `auto` when the engine compacts at
its threshold or on a prompt that is too long, and `manual`, `plugin` or `precompute` for the other causes. A hook can
answer `{ skip: reason }`, which leaves the conversation as it is, or its own `{ messages }`, which take the place of
the transcript, or it can change the `instructions` of the summary. The variable `CLAUDE_CODE_AUTO_COMPACT_WINDOW` or
the settings can set a compaction window below the limit of the model.

A `/clear` ends the conversation, and the process goes on under a new session id. The pipeline binds a session to a lane
or a prep by its session id (`bind` and `boundOf` in `hooks/core/project.ts`), so the session after a clear starts with
no binding.

The ledger already answers much of a handover. `mcp__pipeline__status` of a lane answers its stage, its tasks by state,
its fix rounds, what waits for the owner, its open items and the next step. `nextStep` in `hooks/core/status.ts` derives
that step from the ledger alone: a closed lane, a staffing that waits, a task that waits for a ruling, a failed check,
or the skill of the stage. A prep holds a `next` step in prose, which `mcp__pipeline__prep_set` writes. A lane holds no
such step, so the step inside a skill that a session had reached is not in the ledger. Some tools write in part today:
`mcp__pipeline__item_set` sets the fields that the call gives and keeps the others, and `mcp__pipeline__ruling_add` adds
one ruling. `mcp__pipeline__prep_set` also writes only the fields that the call gives, but its lists `scope` and `lanes`
replace the whole list, so a change of one row sends each row again.

The Phoebis Companion plugin (`daystrom-labs/phoebis-companion`) reports the liveness of the session and the state of
each agent to the router, and the router answers with a lease and the states of the agents. Its tool `allowance` reads
the pool on request: for each window the fit, the runway in minutes and the slow-down in force. No message of the router
about a shed that is close, a failover or a pool near its end reaches the session today.

**Questions that the work starts from.**

- Whether the handover is a mod of its own, which the pipeline, the Phoebis Companion and the command `/handoff` each
  trigger, or a part of the hooks module of the pipeline.
- What triggers the handover on the context window: a share that the mod reads with `$.session.usage()` after each turn,
  or the hook `session.compact` with `trigger: auto`. With the hook, the owner sets the point through the compaction
  window of the engine, which must leave room for the turn that wraps up. Without it, the share sits in
  `pipeline/project.yaml` of the product or in a setting of the plugin.
- What the hook does at a compaction of the kind `auto`. With `skip`, the model gets a turn to wrap up, and a compaction
  on a prompt that is too long can leave no room for that turn. With its own `messages`, the hook can put the
  continuation prompt in place of the transcript with no `/clear`, and the ledger must then hold what the next session
  needs before the compaction starts.
- Whether a compaction keeps the session id, so that the binding to the lane or the prep stays.
- Which facts the mod tools write to the ledger, so that the message in prose stays short and a missing one costs
  little. A candidate is the step inside the skill of the stage, which no record holds today. Each such write is
  incremental: the call carries the field or the row that changed, and the tool keeps the rest.
- Which signals of the router trigger a handover: a shed of the session that is close, a failover that is close, or a
  pool allowance near its end. The router must first send such a message to the Phoebis Companion. The timing decides
  whether an agent stops with no need or the session hands over too late.
- What `/handoff` does: whether it asks the model for a message in prose first, or restarts the session at once from the
  ledger.
- How the pipeline tells the model to wrap up, and how it tells it one time only. The entry above on the owner's
  attention asks the same question for its signals.
- Where the clear runs, for a handover through `/clear`. A call of a mod tool runs inside the turn, so the clear can
  need a later point, for example a hook that runs once the session is idle.
- How the new session takes the work up: the continuation prompt names the ledger file, and the session binds to its
  lane or prep again through `mcp__pipeline__status`. A session bound to no lane and no prep is a case of its own.

## 2026-11-23: a project that the model selects, and repositories that share a product (owner)

**The request.** The owner wants the mod to let the model select the project. A session can start in repository A and
need to work in repository B. A harder case is a repository C that relates to A but is independent of it, for example a
plugin of A. A product repository can also hold several sub-products or parts of one product. The owner wants a
brainstorm of these cases, for example whether the requests and the ledgers get a prefix for each part or the parts
split hard. No brainstorm is started. The owner's words, sent in two parts: "btw thr mod must also sipport a model
selwxting the project. slmetime we are in repo A and want to work in repo B or even more complicated, repo C is related
to repo A (eg a olugin or something related but independent). we habe to brainstorm about tgese cases. like basically a
product repo that holds multiole sub products / parts of a product. whether we can eg habe a prefix in thr rewuwsts
ledgers etc ir a hars solit".

**What stands today.** The pipeline finds the project of each call from the working directory of the session.
`projectIn` in `hooks/core/project.ts` takes the git common directory of that directory and looks it up in the store map
`projects`, which `mcp__pipeline__project_init` writes. A project has one product repository and a list of code
repositories. The product repository holds the records under `pipeline/`: `constraints.md`, the lanes under `lanes/`,
`project.yaml` and the register under `register/`. The code repositories are the list `code` of `project.yaml`, each
with a name, a path, a branch, its sources and its chunks. `project_init` maps the git directory of each code repository
to the product, so a session in a code repository already finds its product.

Apart from `project_init`, which takes the path of the product repository to set a project up, no tool takes the project
as input. A session works on another project only after it changes its working directory. `boundOf` then answers no lane
and no prep for the session, so that the session writes into no lane of the project it left. The ids that a prefix
touches are the register ids (`R-` with four digits) and the lane numbers, which start at `lanes.first` of
`project.yaml`.

**Questions that the brainstorm starts from.**

- How the model names the project: an input of each pipeline tool, a tool that binds the session to a project, or a
  change of the working directory as today.
- What a related repository such as C is to the pipeline: a code repository of A's project, a project of its own with a
  link to A, or a part of a shared product.
- For a product with parts: one register and one set of lanes with a prefix for each part on the ids and the ledgers, or
  one project for each part.
- What a lane that spans two projects or two parts writes, and into which ledger.

## 2026-11-30: tasks of one lane in parallel, in more than one worktree (owner)

**The request.** The owner wants a later feature that splits a lane at run time over several worktrees, so that tasks
of one lane run side by side and the lane finishes sooner. Earlier work did this by hand. The owner asked for no work
on it now, only that the design of the current work keeps it possible. The owner's words: "does one writer mean there
cant be parallel tasks going on in a single lane? i think we had cases where we split a lane dynamically at runzime in
multiple worktrees to speed it up - it doesnt need it now but please keep it in mind for a followup feature".

**What stands today.** A lane has one worktree (`worktree` of `lane.yaml`) and one branch. The rule "One writer" of
`driving-task-loops` lets one implementer work in the worktree at a time, because a commit swept the change of another
agent on 2026-10-21. Reviewers and readers run beside it. The work of 2026-11-30 on the review of the project turns
that rule into a refusal of `dispatch`, with a way out for a run that ended without its record, and keys the check on
the worktree of the run, so that a lane with several worktrees can keep one writer per worktree.

**Questions that the work starts from.**

- Who splits the lane: the plan (a task group per worktree in the outline) or the controller at run time.
- Where the extra worktrees live, which branch each one takes, and how their commits come back to the branch of the
  lane: a merge, a rebase or a cherry-pick, and which run resolves a conflict.
- How the records hold it: a worktree per task in the state of the lane, and which worktree `seat_commands`, the
  branch review and the full gate read.
- How `depends` limits what runs side by side, and how the Fable estimate of the staffing counts parallel runs.

## 2026-11-30: a lane that lands through a pull request in place of a fast-forward merge (owner)

**The request.** The owner asked whether the pipeline covers a lane that opens a pull request where a fast-forward
merge into the default branch does not fit, and set the design of that case apart for later work. The owner's words:
"unrelated: are we settled for scenarios where we dont want a ff to main but rather create a PR?", and on the question
of how to go on: "3" (record it for later).

**What stands today.** `landing` of `project.yaml` (`{merge: ff-only, push: ask}` in the kit) is free text that no code
reads, and it applies to the whole project, not to each code repository. `closing-out-lanes` knows one landing: `git
merge --ff-only` of the lane branch into the default branch of the code checkout and a push on the owner's word for
that lane. `lane_close` takes the landed commit and needs a pass of the full gate at that commit or a ruling of the
owner. A pull request that merges days later with a squash or a merge commit lands a commit that no gate run recorded.
A lane has no state that waits for a merge, and review comments on a pull request have no path back into fix rounds.

**What the work of 2026-11-30 keeps open for it.** The profile patch of the tool convention takes a later key per code
repository, and the lane lease lets a later session take up a lane that waited.

**Questions that the work starts from.**

- A landing mode for each code repository (`ff`, `pr`) or for each lane.
- The stage or state of a lane that waits for the merge, and what the lease does while it waits.
- When a gate pass at the lane head counts for the merge commit, for example when the two trees are equal, and when
  the gate runs again at the merge commit.
- How review comments on the pull request reach fix rounds, and how the controller learns of the merge and the
  comments.
- The push of the branch and the opening of the pull request on the owner's word, with `conventions:writing-pull-requests`
  for its text.

## 2026-12-02: the pipeline on native Windows and under Git Bash (owner)

**The request.** The owner asked whether the pipeline works on Windows, beyond the seat runner, which is bash by design
and whose launcher could in theory be a `.ps1` file or an `.exe`. The owner chose WSL as the supported Windows host for
now and set native Windows apart for later work. The owner's words: "windows: yes do only item 1 / wsl for now but keep
2 in the backlog for "later"". Item 1 was WSL support (`.gitattributes`, CRLF in the YAML heads and in
`check-references.sh`, a README line), item 2 a design and a plan for native Windows.

**What stands today.** A read of the code on 2026-12-02 at `932a531` found that native Windows and Git Bash fail at
setup and WSL works as Linux does. The full survey, with file and line for each site, is in
`/home/administrator/workspace/2026-12-02-agent-toolkit-windows-survey.md` on the owner's machine. Its two root causes:

- The path model is POSIX. `REPO` in `hooks/core/records.ts` and `project.ts` take a path as absolute only where it
  starts with `/`, and the module joins and splits paths on `/`. git on Windows prints `C:/...`, which the checks
  refuse, and the form `/c/...` that passes them is a path that `git.exe` cannot open. `REPO` also refuses a space.
- The module starts POSIX programs where `$.fs` has no operation: `mkdir` and `rmdir` for the lock, `rm`, `mv` for
  each record write, `sleep`, `realpath`, `mktemp` and `bash`. `$.process.run` runs no shell, so on native Windows
  these programs are missing or are commands of the shell alone. Each host program goes through `ports.host.run`.

The seat side adds `seat_commands`, which prints `bash ...` lines, `find-launcher.sh`, whose `-x` check refuses a
`.ps1` launcher under Git Bash, and `run-seat.sh`, which keeps its own copy of the path rule.

**Questions that the work starts from.**

- The path model: record paths in the form that git prints (`C:/...`), accept a drive letter and both separators, and
  allow a space, in the module and in `run-seat.sh` together.
- A host adapter for each platform behind `ports.host.run`, chosen by `$.session.info().platform`, with
  `stat({resolve: true})` in place of `realpath` and `scratchpadDir` in place of `mktemp`. The rename check of
  `recording()` in `hooks/core/commit.ts` reads `argv[0] === 'mv'` and moves with it.
- A seat runner and `find-launcher` in PowerShell or in TypeScript, the form of a launcher (`.exe`, `.ps1` through
  `pwsh -File`), and a `seat_commands` output that PowerShell runs, with allow rules that match it.
- A UTF-8 byte order mark in a YAML head, and a file that Windows PowerShell 5.1 writes as UTF-16.
- The time of a write tool that starts about 20 processes, against the ten seconds of a hook and the 1.5 seconds of
  `session.end`, measured on a Windows host.

## 2026-12-06: a worktree step that runs setup commands, and `guidance.md` in place of `constraints.md` (owner)

**The request.** The owner wants the pipeline to run the setup that a new lane worktree needs, so that no session has
to remember it. The case behind it is a code index such as CodeGraph: a new worktree gets no index of its own, and no
file watcher keeps the index of a worktree current. The toolkit names no such tool, because another user can use a
different one. The owner's words, in four messages:

- "the codegraph init/sync seems importanz. how can we make the model remember it after worktree creation without
  explicitly mention it (since other user might user a different toll comparsd to" (the message ends there)
- "can we also update the agenttoolkit so that it automatically deteczs actions that must be executed on branch
  creation and added to constraints and suggests the user to add these on project creation and/or resuming/starting a
  lane"
- "mhh i think we should add a dedicated create_worktree step and allow to specify a script or multiple commands that
  must be run by the controller (we soecify it during init). the model asks for this. it also asks for extra info
  (which land in constraints.md)(maybe thr name constraintsmd is not accurate anxmore?)"
- "2. also guidance is good, we sont need recommendations - file this as a task im thr agent toolkit repo"

**What the owner ruled.**

- A step of its own makes the worktree of a lane. The owner named it `create_worktree`.
- The profile holds a script or a list of commands for each code repository. The controller runs them in the new
  worktree. `pipeline:init` asks the owner for them.
- A second list of commands runs at each resume of a lane, for example a sync of the index. The owner chose it ("2")
  over no run at a resume and over a new run of the setup list.
- `pipeline:init` also asks the owner for notes for the agents, and the notes go into the file that each brief names.
- That file is `guidance.md` in place of `constraints.md`.
- The model proposes no commands of its own at init. This is the session's reading of "we sont need recommendations",
  which answered a proposal that the model suggests commands from what it finds in the checkout and in the docs.

**What stands today.**

- No skill and no tool of the pipeline makes a worktree. The controller makes it in its own way, and
  `mcp__pipeline__lane_open` takes the path of a worktree that exists and is on the branch of the lane.
- The hooks module runs a process for 30 seconds unless `timeoutMs` says otherwise, and for ten minutes at most
  (`plugins/pipeline/hooks/register.ts`). The first CodeGraph index of a worktree of the Phoebis router took about seven
  minutes on 2026-12-06, so a setup command can need the controller's own shell.
- `pipeline/constraints.md` and the file that the `constraints` key of a code row names reach the briefs of the role
  agents alone, through the slot `{{constraints}}` of `brief-author.md`, `brief-fix.md`, `brief-implementer.md` and
  `brief-reviewer.md` and through the slot `instructions`. The controller, which makes the worktree, reads neither.
- The name `constraints` stands in about 60 places of 15 files of `plugins/pipeline`, most of them in
  `hooks/core/brief.ts`, `tests/profile.test.ts` and `tests/dispatch.test.ts`. One product holds pipeline records with
  the file: `~/workspace/verteron-gateway-product`, set up on 2026-12-06. Its `pipeline/constraints.md` holds a section
  on the CodeGraph index (commit `3bd393bf` of that repository), which stands in for this work until it lands.

**Questions that the work starts from.**

- The form of the step: a tool that makes the branch and the worktree and answers the commands that the controller
  runs, as `mcp__pipeline__seat_commands` answers the commands of the seats, or a stage of `kit/stages.yaml`.
- Where a worktree goes. The profile can name a folder for each code repository. On the owner's machine the worktrees
  of the router go under `.claude/worktrees/` of its checkout, and those of another repository under
  `~/workspace/<repository>.worktrees/`, because cargo cannot run in a worktree of a second Rust repository below the
  router's checkout.
- How the controller records a run of the setup, and what a failed command does to the lane.
  `mcp__pipeline__check_record` records gates, scans and seats today.
- When the resume list runs: at the first `mcp__pipeline__status` with `lane` of a new session, or also after a
  `/clear`, which keeps the process and the lease.
- Where a note for one repository goes: `guidance.md` of the project, or the file of its code row.
- The rename in the one product that holds `constraints.md`. The plugin has no release, so a rename by hand there needs
  no code.

## 2026-12-06: the pipeline's status in the band above the prompt, with each lane that the session holds (owner)

**The request.** The owner wants the pipeline to show its status through the client's `AbovePrompt` hook, and to show
each lane of a session that holds more than one. The owner's words: "also file a second task that is ablut thr visuals:
we want to use the qboveprompt hool and we must do something about lanes with multiple subs. currently onlx one sub is
bisible in the harness output". The owner calls a sub-project a "sub", so the session reads "lanes with multiple subs"
as a session that holds more than one lane. That reading is the session's own.

**What stands today.** The hooks module sets one line through `$.ui.status` after each call of a pipeline tool and at
the end of each turn (`showStatus` in `plugins/pipeline/hooks/register.ts`). `statusLineOf` in `hooks/core/status.ts`
builds the line for the one lane that the session is bound to (`boundOf`). A process keeps each lease that it takes
(`noteLease` in `hooks/core/lease.ts`), so one session can hold several lanes while the line names the lane that it
bound last. On 2026-12-06 a session held the leases of lanes 105 and 106 of `~/workspace/verteron-gateway-product` and
showed `pipeline: lane 106 · stage outline · tasks 0 closed, 0 open · Fable 0 of 0 · inbox 0 new`. A session bound to a
prep gets no line.

The client draws the band above the prompt from the `AbovePrompt` hook, with one row for each plugin that answers it
(`AbovePromptRow` in the type file of the mod API, client 2.1.332). The Phoebis Companion plans a row of its own in that
band, the session line of lanes 105 and 106 of the same product, so two rows can stand there. The entry of 2026-11-23
on a silent controller asks for a mark for the owner's attention next to the progress, and names the status line as
one place for it.

**Questions that the work starts from.**

- Whether the row of the pipeline holds a line for each lane or one line for all lanes of the session, and how many
  lines one row can take.
- What a lane shows: the fields of today's line (the stage, the tasks, the Fable use against the limit and the inbox),
  the mark of the entry of 2026-11-23 and the state of the setup of the worktree step of the entry above.
- What the row shows for a session bound to a prep, and for a session that holds no lane.
- Whether `$.ui.status` keeps its line beside the band, or the band takes its place.
- Whether a click on a lane opens a detail, as the companion's session line opens a dialog.
