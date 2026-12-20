---
name: init
description: Use when the owner sets a project up for the plugin `pipeline`, when the owner wants to change the profile of a project, or when a tool of the plugin answers that the session has no product.
---

# Setting a project up

A project keeps its records under `pipeline/` of its product repository, and its code lives in one or more code
repositories. This skill writes the first profile `pipeline/project.yaml` through `mcp__pipeline__project_init`, and
`mcp__pipeline__profile_set` changes it. The cadence and your rules are in `pipeline:running-lanes`.

## What you read first

**The code repository.** Take the repository of the working directory, or the one that the owner names. Read its default
branch (the branch that `origin/HEAD` names, or the checked-out branch when it has no remote) and the command of its
full gate from its documents: the README, the contributing guide, the instruction files and the build files.

**The profile template.** `kit/project.yaml` in the folder of this plugin, two levels above the folder of this skill,
holds the start values and says what the keys of a repository take.

**A profile on record.** When the product repository holds `pipeline/project.yaml` already, the project is set up. A
change of its profile goes through the section "A change of the profile" below. A session in which a tool answered that
the session has no product selects the product as the section "The product of a session" says.

## The three questions

Ask the owner three questions, one per message, in this order, because each answer is the owner's alone and one question
per message gets one clear answer.

**The product repository.** Ask for the absolute path of the product repository, a git repository that holds plans,
ledgers and the register. The project takes its name from the folder name of that path.

**The product repository is the code repository.** Stop when the path that the owner gave is a code repository of the
profile and the owner did not confirm that it holds the records. Plans and ledgers are working records and no
deliverable, and the module commits them on the product branch, so in a code repository they land in the history of the
code. Ask once whether the owner means it, and call nothing until the owner confirms it.

**The commands of a worktree.** For each code repository, ask for the commands of `setup`, which run once in a new
worktree, and of `resume`, which run when a session takes a lane up. Propose no command of your own, because the owner
knows what a worktree of the repository needs. Either list can be empty.

**The notes for the role agents.** Ask for the notes that the role agents of a lane read, each for one code repository
or for each.

## The defaults of a lane

After the three questions and before the confirmation, send the owner one message with the defaults of a lane for the
project, as the whole final message of a turn. A lane shows these defaults before it opens, as "The choices of a lane"
of `pipeline:running-lanes` says, so the profile holds what tends to hold for each lane of the product. The message:

> The defaults of a lane for this project: 7 choices, each with the default of the plugin. Answer with the numbers that
> you change, or with "defaults". Each lane shows these as its defaults before it opens, and you can change one there
> for that lane.
>
> 1. **Landing.** `ff-only`, a fast-forward merge of the lane branch (default), or `squash-pr`, pull requests that land
>    as a squash.
> 2. **Staffing.** A lane shows you its staffing table and waits (default), or takes `product-default` with no stop.
> 3. **The landing word.** A lane waits for your word before it pushes, opens its pull requests or merges by
>    fast-forward (default), or goes on with no word.
>
> With `squash-pr`:
>
> 4. **Pull requests.** Several for a lane, cut by meaning, with a target of 500 changed lines (default), several with
>    a figure of yours, or one for each lane.
> 5. **A review, a comment or a failed check on a pull request.** The controller triages it and asks you before it
>    reacts (default), or it triages and fixes with no word.
> 6. **Merges.** The controller merges on your word for each merge (default), it merges a pull request once the host
>    shows it ready, or the merge happens on the host.
> 7. **Trusted accounts.** A lane reads the text of a review or a comment on its pull requests where the owners,
>    members and collaborators of the repository or your own login wrote it (default), or also where accounts that
>    you name wrote it, as a review bot.
>
> The seat matrix, the models of the staffing and the owner mark follow in the confirmation.

The owner answers with the numbers to change, each with its answer where the default has more than two answers or takes
a figure or logins, or with "defaults". Each answer is a word of a key of the profile, the default of the plugin first:

| Default | Key | Words |
|---|---|---|
| 1. Landing | `landing.merge` | `ff-only`, `squash-pr` |
| 2. Staffing | `choices.staffing` | `table`: the table and a stop. `product-default`: no stop |
| 3. The landing word | `landing.push` | `ask`: the owner's word. `go`: no word |
| 4. Pull requests | `choices.pull_requests`, `choices.size_target` | `several`, `one`. 500, or a figure |
| 5. A review, a comment or a failed check | `choices.reaction` | `ask`: a question. `fix`: no word |
| 6. Merges | `choices.merges` | `ask`: the owner's word. `ready`: once the host shows it ready. `host`: on the host |
| 7. Trusted accounts | `choices.trusted_accounts` | `[]`: none, or a list of logins |

Where the owner keeps `ff-only`, the keys of the defaults 4 to 7 take the defaults of the plugin, the default 7 the
empty list, since each profile holds each key, and the answer `one` of the default 4 keeps 500 under
`choices.size_target` for the same reason. The kind of a lane has no default of a project, since it follows from the
work of the lane, and the seat matrix stands in the confirmation as the default of the review seats.

## The confirmation

Show the rest of the profile once, as the YAML that the call will hold, and ask for one confirmation: the code
repositories with their names, paths, default branches, `worktrees`, `setup` and `resume`, and `guidance` for a row with
a note, `gates.full`, `landing` with `merge` and `push` and the block `choices`, both from the answers to the message of
"The defaults of a lane", the seat matrix `seats` with one row per launcher, model and effort of the review seats, the
`staffing` block and the first lane number. Name the branch that the product checkout is on as `product_branch` in that
YAML, since the call writes that branch and keeps the records on it. A code path is absolute, or relative to the product
repository. `guidance` is the path of a file of notes for the code repository in the product repository, which each
lane brief names, and a row without it names no such file. Propose `pipeline/guidance-<name>.md` for it, and the owner
can change the path there. `landing.merge` is `ff-only`, the fast-forward merge of the lane branch into the default
branch, or `squash-pr`, the pull requests that the plan of a lane cuts, one for a plan with no cut and else a stack
whose lowest pull request opens against the default branch, each of which lands as a squash. `landing.push` is `ask`,
under which a lane waits for the owner's word before it pushes, opens its pull requests or merges by fast-forward, or
`go`, under which a lane goes on with no word, and `choices` holds the keys of the defaults 2 and 4 to 7 in the words
of the table of "The defaults of a lane". A change that the owner names goes into the YAML, and the owner confirms the
result.

**The folder of the worktrees.** For `worktrees`, show the resolved path of the checkout with the suffix `.worktrees`, a
folder beside the checkout, which the owner can change in the confirmation, and ask no question for it. A row with the
path `.` gets `../<the name of the product folder>.worktrees`, because the path with the suffix would give `..worktrees`
inside the checkout.

**The effort of a run.** The block `efforts` of `staffing` names the effort of the runs of the role agents, one of
`low`, `medium`, `high`, `xhigh` and `max`, by `default`, by the keys of `runs` and by class and role under `classes`,
as the comment in `kit/project.yaml` shows. Put it into the YAML only where the owner names an effort. A product with no
named effort writes no block, and a run that no rule gives an effort goes at the effort of the session.

**The owner mark.** In the same message, ask for the optional key `owner_mark`: the product's own definition, in words,
of the questions that stay with the owner. The collectors of open items, the controller of an owner walk and the reader
of a ruling draft of a lane read it in place of the general definition, by which the owner keeps a question whose answer
changes a core decision of the product, or a contract that an outside party acts on. When the owner gives none, the
profile holds no `owner_mark`, and the general definition applies.

## The call

Call `mcp__pipeline__project_init` with `product`, `choices`, `code`, `gates`, `landing`, `seats` and `staffing`, with
`first_lane` when the owner named one, and with `owner_mark` when the confirmed YAML holds one. Without `first_lane` the
call takes 1.

**What it writes.** It writes `pipeline/project.yaml`, with the branch of the product checkout as `product_branch`, and
the register index, and a stub of `pipeline/guidance.md`, the rule for LF line endings in `pipeline/.gitattributes` and
the ignore rules for `scratch/` and `*.tmp` in `pipeline/.gitignore` each only when its file is absent, because the
owner edits those three files. It commits what it wrote on that branch of the product repository and answers the paths.

**The notes.** After the call, write each note for each code repository into `pipeline/guidance.md`, and each note for
one code repository into the file that `guidance` of its row in the confirmed YAML names. Commit these files by path on
the product branch of the product repository.

**What it refuses.** It refuses a product repository whose `pipeline/project.yaml` holds a profile in the product
checkout or in another checkout, or does not parse in another checkout, or whose other branch, a remote-tracking one
included, holds `pipeline/project.yaml` in its commit, a product checkout that lacks `pipeline/project.yaml` while the
remote-tracking branch of its own branch holds it, as a clone that fetched the records and did not merge them, a product
path in no checkout with a working tree, such as a bare repository or a path inside `.git`, a product path below the top
of its checkout, a product checkout with a detached HEAD, a product path that is no absolute path or is in no git
repository, a blank code path, a blank `worktrees` folder, a blank `gates.full`, a code path in no git repository, and a
profile with a missing key, a key that the plugin does not know, a value of the wrong type, a role of a class or a key
of `runs` or of `efforts.runs` that the plugin does not know, an effort of the staffing that is none of `low`, `medium`,
`high`, `xhigh` and `max`, a `landing.merge` other than `ff-only` and `squash-pr`, a `landing.push` other than `ask` and
`go`, a word of a key of `choices` that the table of "The defaults of a lane" does not hold, a class under
`efforts.classes` that `classes` does not name, a seat matrix with no row, a seat row with a template that the plugin
does not know, with a name that another row has or that is no word of lowercase letters, digits and hyphens, with a
launcher that is no plain file name, with an effort that is none of `low`, `medium`, `high`, `xhigh` and `max` or with a
model that is no single word, a model below the floor or of no known family, two code repositories of one name, or a
first lane below 1. The refusal names the branch, the key, the model, the name or the path. Correct a value that you
read from the repository yourself, and take a value that the owner gave back to the owner. Then call again. For the
clone, the refusal asks you to merge that remote-tracking branch into the branch of the checkout, which then holds the
records, and to change the profile with `mcp__pipeline__profile_set` in place of a second `mcp__pipeline__project_init`.

**No remote and no push.** The skill creates no remote and pushes nothing, because a push leaves the machine and waits
for the owner's word for that act.

After the call, call the tool again that answered that the session has no product. A session outside the product
checkout calls `mcp__pipeline__project_use` first, as the section "The product of a session" below says.

## The product of a session

A session in a checkout of the product repository finds the product by itself. A session in another folder, such as a
checkout of a code repository, calls `mcp__pipeline__project_use` with the absolute path of the product repository after
`mcp__pipeline__project_init` and before it calls the tool again that sent it here, and whenever a tool answers that the
session has no product. The selection holds for the process of the session, so a `/clear` keeps it.

A process holds lanes of one product at a time, so a `mcp__pipeline__project_use` of another product releases the lanes
that the process holds in the first one. The call is refused while one of those lanes holds a run that has not ended.

## A change of the profile

Show the owner the keys that change as YAML, with the path of the product repository, and ask for one confirmation. Then
call `mcp__pipeline__profile_set` with `product`, the absolute path of that product repository, and those keys alone, in
the forms of its description. The lists `setup` and `resume` of a code repository change through it too, and it replaces
a list that it is given.

**Its answer.** It names the changed keys under `changed`, under `plan_check` the lanes whose pass it took back, and
under `ended` the prepared task runs that a change under `staffing` ended. A change under `staffing` holds no lane and
takes back no pass, so each open lane follows the changed profile under its applied option. A change of a key of
`choices` or of `landing.push` ends no run and takes back no pass, and each lane follows the changed key for each choice
that its ruling of the choices does not name, as "The choices of a lane" of `pipeline:running-lanes` says, apart from
`choices.staffing` and the cut of the pull requests. The message of each lane that opens later shows a changed
`choices.staffing` as the default, and no open lane follows it, since a lane whose ruling names no staffing keeps the
table and the stop. A changed `choices.pull_requests` or `choices.size_target` reaches a lane up to its plan, and a lane
past its plan keeps the cut of its `plan.md` unless a word of the owner for that lane goes to the plan author, as "The
author runs that a ruling starts" of `pipeline:running-lanes` says. The lanes under `plan_check` run
`mcp__pipeline__plan_check` again. Dispatch the ended runs again, those of a lane under `plan_check` once that lane
passes it. A change of `gates.full` makes `mcp__pipeline__lane_close` refuse the runs of the gate `full` under the
earlier command, so each open lane that ran the gate before the change runs it again.

**A profile that lacks the block.** Where a tool refuses a product because its profile lacks the key `choices`, send the
message of "The defaults of a lane" as the whole final message of a turn, with the answers in their order and the mark
"(default)" at the answer that the profile holds for each default, or at the default of the plugin for a key that the
profile lacks. Its first line then says "each with the default of the project" in place of "each with the default of
the plugin", and its last line says "The keys that change follow in the confirmation." in place of the line on the seat
matrix, the models of the staffing and the owner mark, since the confirmation of this path shows the keys that change
alone. Then show the keys that change as YAML for one confirmation, as the first paragraph of this section says, and
call `mcp__pipeline__profile_set` once with `choices` with its six keys, and with `landing` where the owner changed the
default 1 or 3.

**A change of a code path.** A change of the `path` of a code repository is checked against the open lanes of that
repository: the new path is the top of its checkout, that checkout holds the default branch of the row as well as the
base and the task commits of each such lane, and no run of such a lane is prepared, starting or started. A repository
that no open lane names gets the same checks, since a lane can open on it next. The answer names under `origin` the
origin URL of each moved checkout, with no user, password, query or fragment, so show it to the owner to compare with
the remote of the former checkout. Then each open lane of that repository moves its worktree to a worktree of the new
path with `mcp__pipeline__lane_set`, because `mcp__pipeline__dispatch` refuses its runs until then.

**Its refusals.** It refuses what `mcp__pipeline__project_init` refuses in a profile, an input that it does not take, a
key that the profile does not know, `null` for a key that cannot be empty, `null` for a key other than `owner_mark` that
the profile lacks, a remove of a name that the profile lacks, the removal of a code repository that an open lane names,
a change of a code path that fails the checks above, and a change under `staffing` or of `gates.full` or of a code path
while the state of a lane that it reaches does not read. `null` clears `owner_mark` whether or not the profile holds it.
For the state, repair `ledger/state.yaml` of the lane that the refusal names by hand, or remove the folder of that lane
where it never finished opening, then call again. `mcp__pipeline__profile_set` has no input for a key at the top of
`project.yaml` that the profile does not know, so remove such a key by hand.

## Stops

- After the answer of `mcp__pipeline__project_init` or `mcp__pipeline__profile_set`, once the call that sent you here
  ran again.
- At each of the three questions, at the message of the defaults and at the confirmation, each the whole final message
  of a turn.
- When the product repository is the code repository and the owner did not confirm that.
