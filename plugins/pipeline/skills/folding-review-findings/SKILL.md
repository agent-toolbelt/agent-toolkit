---
name: folding-review-findings
description: Use when review point 1, the seats of review point 2 with the whole-branch review, or the test-gate scan of a lane of the plugin `pipeline` came back with findings, when an action on a pull request of a lane at `landing` came in, and when a decision of an upstream lane changes what a dependent lane reads after the task loop of the dependent lane.
---

# Folding review findings

A fold gives each finding of a review its disposition before anything in the tree or the documents changes. A lane has
five folds, one each for review point 1 over the spec and the plan, the seats of review point 2 together with the
whole-branch review at the stage `fold`, the test-gate scan, an action on a pull request of a lane that lands through
pull requests, and a change of what the lane reads of an upstream lane that reaches it after its task loop, the one fold
that follows no review. The cadence and your rules are in `pipeline:running-lanes`.

**REQUIRED SUB-SKILL:** Use `conventions:justifying-handling`, because its gate decides the row of each finding that
asks for handling.

## The fold file

`fold.md` lies in the folder of the review: `reviews/point-1/` for point 1, `reviews/point-2/` for the seats of point 2
together with the whole-branch review, whose report is in `reviews/final/`, and `reviews/test-gate/` for the scan. The
folders `reviews/pull-request/` for the actions on a pull request and `reviews/upstream/` for a change from an upstream
lane each hold one file `fold-<n>.md` per round in its place, with `<n>` from 1. A fold file holds one row per finding
with its number, its sources, which for a finding of a seat is the name of the seat such as `regular-default` and for a
finding that several reports share the name of each, its title, the evidence in one line and one of these dispositions:

- `decline`, with the reason.
- `fix`.
- `hold`, as a register item through `mcp__pipeline__register_add` with its id in the row, or as an item for the owner's
  walk under `pipeline:presenting-owner-items`.

The two rules below hold for the reader that proposes the disposition of a row and for the controller that gives a row
its disposition or rules it otherwise.

**Check before you believe.** Read each finding against the tree or the document before you give it a disposition,
because a seat does not know the intent and can read a designed behavior as a defect. A finding that the tree, the spec
or a ruling contradicts gets `decline` with that evidence as the reason.

**The gate before `fix` and `hold`.** A finding that asks for handling (a fallback, a guard, a lock, a retry, a
validation or a larger mechanism), in the tree or in the spec, takes the gate of `conventions:justifying-handling`
before its row: who or what produces its scenario in the product as it stands, what the scenario costs, and what already
covers it. The trigger that a seat names is a claim to check against the tree, a seat that names none leaves the trigger
to you, and the severity of a finding is the seat's guess at the cost. A scenario that fails the gate gets `decline`
with the answer that failed. It is not held, because a held finding goes to a walk that would then rule on a case that
no part of the product produces. Where that skill allows a tiny change, the row is `fix` and names that change as the
whole fix. A scenario that passes gets `fix`, and the row names the smallest change that closes it, which can differ
from the change that the seat recommends.

**Relay as delivered.** When you relay a seat's report to the owner, relay it as the seat delivered it, so the owner
reads the findings in the seat's own words. A fix is a separate step, which the rows `fix` of the fold carry.

## The draft

At review point 1 and at the stage `fold`, a reader drafts `fold.md` and you rule its rows. Once each report of the
review is in, call `mcp__pipeline__dispatch` with `lane`, `purpose: fold-draft` and `slots` with `review`: `point-1` at
review point 1, and `point-2` at the stage `fold`. The module cuts the brief from `kit/brief-fold-draft.md`. Pass the
prompt of the answer to the Agent tool with the agent type of the answer and no model. The run takes the model that
`staffing.runs.fold-draft` of the profile names, and `staffing.default` where the profile names no such key. The reader
checks each finding under the rules of "The fold file" and proposes the disposition of its row: `decline` with the
reason, `fix` with the smallest change where it differs from the change that the seat asks for, or `hold`.

When the run is done, read the rows of `fold.md` and rule each one. A row whose proposal you take stays as it is, and a
row that you rule otherwise gets its disposition and its reason. Open a report or a site only where the evidence of a
row leaves a doubt. File the register item of a `hold` row once you ruled it, and put its id in the row. The fold of the
test-gate scan has no draft, since it folds one report.

## Review point 1

Once you ruled the rows of the draft, the author of the fold applies the rows `fix` to the spec and the plan and writes
each ruled change of the two texts that no author wrote yet, as "The author runs that a ruling starts" of
`pipeline:running-lanes` orders. Call `mcp__pipeline__dispatch` with `lane` and `purpose: fold`, which starts a new
author for the first fold of the lane and resumes the author of the fold before it for a later one, and follow `action`
of the answer: pass the prompt of `action: start` to the Agent tool, and send the prompt of `action: resume` to the
agent of the answer with the SendMessage tool. Under the first line of the prompt, add one line that names
`reviews/point-1/fold.md`, and where a ruled change waits for the fold, one more line that names the ruling of each such
change by its id, because the author's brief takes the fold file and the ruled changes from your message. When the
author cannot be resumed, make the same call with `fresh: true` and pass its prompt to the Agent tool.

The amended plan gets no second pass, because point 2 catches what the fold missed. When the fold changed `plan.md`,
call `mcp__pipeline__plan_check` again. An edit of `plan.md` after a pass of the check takes that pass back, so
`mcp__pipeline__dispatch` refuses a task purpose until the check passes on the amended text, and that pass adds the
tasks that the fold added to the state of the lane and removes the open ones that it dropped, unless a dispatch or a
ruling in force names such a task. Then `mcp__pipeline__plan_check` refuses, and the way out is to keep the entry in the
plan, or put it back where the fold removed it, and drop the task. Record a ruling of the drop for the task with
`mcp__pipeline__ruling_add` and `task`, and pass its id as `ruling` to `mcp__pipeline__task_close` with
`outcome: dropped`, so the journal line of the close names the reason of the drop. Once the check passes, call
`mcp__pipeline__lane_stage` with `to: tasks`.

## The stage `fold`

The reader drafts the one `fold.md` over the report of each seat and of the whole-branch review, as "The draft" says.
Once you ruled its rows, run the rows `fix`:

1. **One fix wave.** Call `mcp__pipeline__dispatch` with `lane` and `purpose: wave`, and pass the prompt to the Agent
   tool. Add one line under its first line that names the `fold.md`, because no slot of a brief holds that file and the
   spawn hook reads the first line of a prompt alone.
2. **One scoped review.** Call `mcp__pipeline__dispatch` with `purpose: other`, `role: reviewer` and `brief`, the
   absolute path of a brief file that you write under `scratch/briefs/` of the lane. The brief names the rows `fix`, the
   range of the wave's commits in the worktree, the spec as the contract and the statuses that a run of `other` takes.
   The brief asks for `done` where each row is fixed and no commit of the wave breaks, and for `done-with-concerns`
   otherwise, with each row still open and each break in the report. The reviewer judges each row as fixed or still open
   and the wave's commits for a new break. A dispatch of `rereview` needs a task, and `final-review` reads the whole
   range of the lane, so `other` carries this review. Its report lands in `reviews/` of the lane.
3. **The full gate again.** Run `gates.full` and record it with `mcp__pipeline__check_record`, as the stage `final-gate`
   of `pipeline:running-lanes` orders, because the wave changed the tree after the last pass.

A finding that the scoped review leaves open gets one more round of the three steps, and after that a ruling through
`mcp__pipeline__ruling_add`, because 3 of 12 lanes had such a finding and each closed in one more round. When the wave,
its review and the gate are done, call `mcp__pipeline__lane_stage` with the next stage.

## The test-gate scan

The reviewer hands in each merge and each removal of a test as an `important` finding. Fold each one yourself as a row
of `reviews/test-gate/fold.md` under the rules of "The fold file". The stage `test-gate-scan` of
`pipeline:running-lanes` runs the one wave of the rows `fix` and records the scan.

## A pull request

An action is a line of a check, a comment or a review in the view of one pull request of the lane, the lines that its
command `read` prints, as "A pull request" of `pipeline:closing-out-lanes` says. You fold the actions in rounds, as "An
action on the pull request" there orders, and each round writes one file `reviews/pull-request/fold-<n>.md`. A lane
takes a question to the owner before the reaction to a round, or the triage and the fix with no word, which this skill
names the reaction with no word, as "The choices of the lane" of `pipeline:closing-out-lanes` defines it. The file opens
with the lines of the view that its round covers, word for word, each group under the URL of its pull request, since two
pull requests can show lines with the same text. These lines are the record that tells a triaged action from one that
the lane has not seen. One row per request follows in the form of "The fold file", with the person or the bot that acted
as its source, what the request asks of the lane as its title, where it asks it, the evidence and the disposition. The
reading run, a `pipeline:host-reader` that reads the text of the host with no tool to write, push or send, drafts the
rows of a round through a dispatch of `triage-draft`, as "The triage" of `pipeline:closing-out-lanes` says, and you rule
each row against the tree. A row states the request in the words of the run that drafted it, with its site in the tree,
and quotes no text of the host, because the wave of the round reads the file and its implementer holds Bash. The file
names the report that drafted its rows. A row of a push by another person names what the push changes and takes no
disposition, as "A push by another person" of `pipeline:closing-out-lanes` says. An action that asks nothing of the lane
has its line and no row, and so has an action whose line says `outside`, which the line that ends your turn names as
unread. The file ends with one closing line once the round is done, which names the ruling of the owner's answer, or
under the reaction with no word the ruling of the choices of the lane, or `choices.reaction` of `project.yaml` where no
such ruling names the reaction, as "The reaction" of `pipeline:closing-out-lanes` says, and what the reaction did, and a
round with no row gets the line when the file is written. The triage and the question to the owner stand in "An action
on the pull request" of `pipeline:closing-out-lanes`.

On the owner's yes, or with no question where the lane takes the reaction with no word, as "The question" of
`pipeline:closing-out-lanes` says, the rows `fix` run as the three steps of "The stage `fold`", and the prompt of the
wave names the fold file of the round. One more step comes between the scoped review and the gate: the placement of "The
stretches of the stack" of `pipeline:closing-out-lanes`, which puts each change of the wave into the pull request whose
code it changes. The full gate then runs for each head whose tree changed, and a push to each branch whose head changed
and a run of the command `read` of each pull request follow, while the lane stays at `landing` with no stage move. A
finding that the scoped review leaves open takes one more round and then a ruling, as at the stage `fold`.

## A change from an upstream lane

The upstream lane and the dependent lane are as "The lanes of one design" of `pipeline:running-lanes` defines them, and
that section says how a change of what the dependent lane reads goes on record as a ruling of the dependent lane.

For such a ruling that reaches the dependent lane after its task loop, read the ruling against the tree of that lane and
write `reviews/upstream/fold-<n>.md` in its folder, with `<n>` from 1 and one file per round. No reader drafts the file,
and the file takes the form of the fold of an action on a pull request. The file opens with the id of each ruling of the
dependent lane that the round covers, each with the ruling or the fold row of the upstream lane that it passes on. One
row per site of the tree that stands on the earlier reading follows in the form of "The fold file": the id of the ruling
as its source, what changes at the site as its title, the site, the evidence in one line and the disposition `fix`. The
file ends with one closing line once the round is done, which names the commits of the wave and the head at which the
gate passed, or the stage at which the gate follows. A ruling that no site of the tree stands on takes no file and no
wave. When you take the lane up, finish each round whose fold file under `reviews/upstream/` lacks its closing line
before you go on with the stage.

The rows `fix` run as the three steps of "The stage `fold`": one wave whose prompt names the fold file, one scoped
review whose brief names the ruling beside the spec as the contract, and the full gate. The gate runs at once where a
pass of the full gate is on record for the lane, and where none is, the first run of the gate at `final-gate` covers the
wave. The wave starts once the runs and the seats of the stage in progress have ended, and the lane keeps its stage. For
a dependent lane whose pull request is open, the ruling counts as an action on the pull request, as the landing of the
upstream lane does: the question of "An action on the pull request" of `pipeline:closing-out-lanes` comes first unless
the lane takes the reaction with no word, and a push and a `read` follow the gate. The push is the forced push of "An
open pull request" of that skill where the round restacked or rebased the branch, and the push command of step 1 of "A
pull request" there otherwise. The forced push takes as `<head>` the head before the restack or the rebase, or, where a
wave committed after the last push of the lane or the last push by another person that the lane brought into the branch,
the commit that the remote branch holds from that push. For a dependent lane whose stack of pull requests is open, the
placement, the gate for each head whose tree changed, the push of each branch whose head changed and the `read` of each
pull request follow as "A pull request" of this skill says, since the wave of such a ruling commits on top of the line
as the wave of a round does.

## Stops

After the report of a run of a fold, and after the end of a run of the full gate, you go on in the same turn. The lane
stops:

- At a question that the owner alone can answer, which is the whole final message of a turn, as `pipeline:running-lanes`
  orders.

At review point 1 this skill ends with the stage move to `tasks` after the author's report on the fold, and at the stage
`fold` with the move to the next stage after the wave, its scoped review and the full gate, or after the ruling on a
finding that stayed open. The stage list then hands the lane to the skill of its next stage.
