---
name: init
description: Use when the owner sets a project up for the plugin `pipeline`, when the owner wants to change the profile of a project, or when a tool of the plugin answers that the session has no product.
---

# Setting a project up

A project keeps its records under `pipeline/` of its product repository, and its code lives in one or more code
repositories. This skill writes the first profile `pipeline/project.yaml` through `mcp__pipeline__project_init`, and
`mcp__pipeline__profile_set` changes it. The cadence and your rules are in `pipeline:running-lanes`.

## What you read first

**The code repository.** Take the repository of the working directory, or the one that the owner names. Read its
default branch (the branch that `origin/HEAD` names, or the checked-out branch when it has no remote) and the command
of its full gate from its documents: the README, the contributing guide, the instruction files and the build files.

**The profile template.** `kit/project.yaml` in the folder of this plugin, two levels above the folder of this skill,
holds the start values and says what the keys of a repository take.

**A profile on record.** When the product repository holds `pipeline/project.yaml` already, the project is set up. A
change of its profile goes through the section "A change of the profile" below. A session in which a tool answered that
the session has no product selects the product as the section "The product of a session" says.

## The four questions

Ask the owner four questions, one per message, in this order, because each answer is the owner's alone and one question
per message gets one clear answer.

**The product repository.** Ask for the absolute path of the product repository, a git repository that holds plans,
ledgers and the register. The project takes its name from the folder name of that path.

**The product repository is the code repository.** Stop when the path that the owner gave is a code repository of the
profile and the owner did not confirm that it holds the records. Plans and ledgers stay out of a code repository, so ask
once whether the owner means it, and call nothing until the owner confirms it.

**The Fable limit of a lane.** Ask for `fable_limit`, the tokens that one lane can spend on Fable-type models. Beside
the question, show what a typical lane uses in the same unit by `staffing.estimates` of the profile. Under the staffing
of the template, a lane of the kind `plan` makes five runs on a Fable-type model beside its tasks: four author runs
(`spec`, and `outline`, `plan` and `fold` under the key `plan`) at `author` each and the whole-branch review at
`reviewer`, so 4 times `author` plus `reviewer`. Each task of a class that staffs its implementer on a Fable-type model
adds `implementer` times one plus `fix_rate`, and each task of a class that staffs its reviewer on one adds `reviewer`
times one plus `fix_rate`. The unit is the fresh input plus the output of a run, without cache reads. Say that a limit
of 0 makes each option with Fable use wait for the owner's words, because the owner then rules on the staffing of each
lane.

**The commands of a worktree.** For each code repository, ask for the commands of `setup`, which run once in a new
worktree, and of `resume`, which run when a session takes a lane up. Propose no command of your own, because the owner
knows what a worktree of the repository needs. Either list can be empty.

**The notes for the role agents.** Ask for the notes that the role agents of a lane read, each for one code repository
or for each.

## The confirmation

Show the rest of the profile once, as the YAML that the call will hold, and ask for one confirmation: the code
repositories with their names, paths, default branches, `worktrees`, `setup` and `resume`, and `guidance` for a row
with a note, `gates.full`, `landing`, the seat matrix `seats` with one row per launcher, model and effort of the review
seats, the `staffing` block and the first lane number. Name the branch that the product checkout is on as
`product_branch` in that YAML, since the call writes that branch and keeps the records on it. A code path is absolute,
or relative to the product repository. `guidance` is the path of a file of notes for the code repository in the
product repository, which each lane brief names, and a row without it names no such file. Propose
`pipeline/guidance-<name>.md` for it, and the owner can change the path there. A change that the owner names goes into
the YAML, and the owner confirms the result.

**The folder of the worktrees.** For `worktrees`, show the resolved path of the checkout with the suffix `.worktrees`,
a folder beside the checkout, which the owner can change in the confirmation, and ask no question for it. A row with
the path `.` gets `../<the name of the product folder>.worktrees`, because the path with the suffix would give
`..worktrees` inside the checkout.

**The owner mark.** In the same message, ask for the optional key `owner_mark`: the product's own definition, in words,
of the questions that stay with the owner. The collectors of open items and the controller of an owner walk read it in
place of the general definition, by which the owner keeps a question whose answer changes a core decision of the
product, or a contract that an outside party acts on. When the owner gives none, the profile holds no `owner_mark`, and
the general definition applies.

## The call

Call `mcp__pipeline__project_init` with `product`, `code`, `gates`, `landing`, `seats` and `staffing`, with `first_lane`
when the owner named one, and with `owner_mark` when the confirmed YAML holds one. Without `first_lane` the call
takes 1.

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
repository, a blank code path, a blank `worktrees` folder, a code path in no git repository, and a profile with a
missing key, a key that the plugin does not know, a value of the wrong type, a role of a class or a key of `runs` that
the plugin does not know, a seat matrix with no row, a seat row with a template that the plugin does not know, with a
name that another row has or that is no word of lowercase letters, digits and hyphens, with a launcher that is no plain
file name, with an effort other than `max` or `xhigh` or with a model that is no single word, a model below the floor or
of no known family, two code repositories of one name, a `fable_limit` or an estimate below zero or no finite number,
such as `.nan` or `.inf`, or a first lane below 1. The refusal names the branch, the key, the model, the name or the
path. Correct a value that you read from the repository yourself, and take a value that the owner gave back to the
owner. Then call again. For the clone, the refusal asks you to merge that remote-tracking branch into the branch of the
checkout, which then holds the records, and to change the profile with `mcp__pipeline__profile_set` in place of a second
`mcp__pipeline__project_init`.

**No remote and no push.** The skill creates no remote and pushes nothing, because a push leaves the machine and waits
for the owner's word for that act.

After the call, call the tool again that answered that the session has no product.

## The product of a session

A session in a checkout of the product repository finds the product by itself. A session in another folder, such as a
checkout of a code repository, calls `mcp__pipeline__project_use` with the absolute path of the product repository
after `mcp__pipeline__project_init` and before it calls the tool again that sent it here, and whenever a tool answers
that the session has no product. The selection holds for the process of the session, so a `/clear` keeps it.

A process holds lanes of one product at a time, so a `mcp__pipeline__project_use` of another product releases the lanes
that the process holds in the first one. The call is refused while one of those lanes holds a run that has not ended.

## A change of the profile

Show the owner the keys that change as YAML, with the path of the product repository, and ask for one confirmation.
Then call `mcp__pipeline__profile_set` with `product`, the absolute path of that product repository, and those keys
alone, in the forms of its description. The lists `setup` and `resume` of a code repository change through it too, and
it replaces a list that it is given.

**Its answer.** It names the changed keys under `changed`, under `plan_check` the lanes whose pass it took back, under
`ended` the prepared task runs that a change under `staffing` ended, and under `staffing` the lanes whose applied
staffing it set back to waiting, because the estimate of their option under the changed profile is above the Fable limit
and, for a staffing applied with the owner's words, also above the estimate that the words approved. For each lane under
`staffing`, call `mcp__pipeline__staffing_propose` with `lane`, show the owner the proposal with its estimates as the
whole final message of a turn, and call `mcp__pipeline__staffing_apply` with the option that the owner chooses and the
owner's words as typed, since `mcp__pipeline__dispatch` refuses each run of the lane until then. The lanes under
`plan_check` run `mcp__pipeline__plan_check` again, a lane under `staffing` once its staffing is applied, and you
dispatch the ended runs again once their lane passes it. A change of `gates.full` makes `mcp__pipeline__lane_close`
refuse the runs of the gate `full` under the earlier command, so each open lane that ran the gate before the change runs
it again.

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
a change of a code path that fails the checks above, a change under `staffing` or of `gates.full` or of a code path
while the state of a lane that it reaches does not read, and a change under `staffing` while the plan of a lane with
applied staffing has no outline that reads. `null` clears `owner_mark` whether or not the profile holds it. For the
state, repair `ledger/state.yaml` of the lane that the refusal names by hand. For the outline, dispatch `outline` for
that lane with the faults of the refusal under the first line of the prompt, as `pipeline:authoring-specs-and-plans`
does for an outline that does not parse. Then call again. `mcp__pipeline__profile_set` has no input for a key at the top
of `project.yaml` that the profile does not know, so remove such a key by hand.

## Stops

- After the answer of `mcp__pipeline__project_init` or `mcp__pipeline__profile_set`, once the call that sent you here
  ran again.
- At each of the four questions and at the confirmation, each the whole final message of a turn.
- At the proposal of each lane under `staffing` in the answer of `mcp__pipeline__profile_set`, until the owner's words.
- When the product repository is the code repository and the owner did not confirm that.
