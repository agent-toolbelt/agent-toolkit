---
name: authoring-specs-and-plans
description: Use when a lane of the plugin `pipeline` reaches the stage `spec`, `outline` or `plan`, once the lane is open and its hand-over or its register items are ruled.
---

# Authoring specs and plans

Authors write the spec, the outline block and the entries of `plan.md` in the folder of the lane, and you drive them
from part to part. Each part has an author of its own, the lanes of one prep share one spec author, and the first
outline of a lane on its own continues the spec author where both run on one model (the section "The authors of a
lane"). The author's brief, `kit/brief-author.md`, and the kit's `spec.md` and `plan.md` tell the author what to write
and in which form, so this skill holds what you do around the author. The cadence and your rules are in
`pipeline:running-lanes`.

**REQUIRED SUB-SKILL:** Use `conventions:writing-tests`, because you judge each test that the spec and the entries name
and you write the entry of a hotfix.

## The authors of a lane

At `spec`, `outline` and `plan`, call `mcp__pipeline__dispatch` with `lane` and that purpose. Where the answer says
`action: start`, pass its prompt to the Agent tool with the agent type of the answer and no model. Where it says
`action: resume`, send the prompt as a message to the agent of the answer with the SendMessage tool. A `fold` at review
point 1 goes the same way. A ruling starts a run of a part only where "The author runs that a ruling starts" of
`pipeline:running-lanes` orders one, and from `outline` to the fold of review point 1 that run writes a ruled change of
the spec as well.

**A lane on its own.** A lane with no prep, and the one lane of a prep, has an author for each part. The first `spec`
starts the spec author. The first `outline` resumes it where the model that the staffing gives `outline` is the model of
that author by name or by rank, and starts a new author on the staffed model otherwise. The first `plan` and the first
`fold` each start a new author on the model of their part, and a second run of a part resumes the author of that part.
The reason: a resumed author carries the context of each part before it into each later run, and the outline reads what
the spec author read, so the outline is the one part that continues the author of another part.

**The lanes of a prep that hands over several lanes.** One spec author writes the specs of the lanes that share their
context, one lane after another: the `spec` dispatch of the first lane starts it, and the first `spec` dispatch of each
further lane resumes it. The reason: one controller runs these lanes, and they share most of their context, the index,
the rulings and the seams, so one author reads that context once, where an author per lane would read it once each. A
measurement shows the cost: twelve spec authors, each for one part of the specs of one batch, used 200,000 to 348,000
tokens each, about three million tokens together. Dispatch the specs one lane after another and never two at a time,
because the one author takes one run at a time, and start with the lane whose changes the other lanes read, so one hand
writes both sides of each seam. This author starts in the folder of the session and reaches the worktree of each lane by
the path of its brief, since its later runs write the specs of lanes on other code repositories, while each other role
agent of a lane starts in the worktree of its lane. Each lane then has its own authors for the outline, the plan and the
folds: the first dispatch of a part starts its author, and a second run of the part resumes it. The authors of the lanes
run side by side, since a plan reads the spec of its own lane and shares no read with the plan of another lane.

**A lane that reads another lane of its prep** opens later than the lane that it reads, its upstream lane, as "The lanes
of one design" of `pipeline:running-lanes` orders. Once it opens, its first `spec` dispatch resumes the spec author of
the prep, as for each further lane. That author wrote the upstream spec before review point 1 of the upstream lane, so
its context holds the spec as it stood before the fold of that review point. The ruling of the order, which you record
in the lane at its open as `pipeline:running-lanes` says, is part of the brief of that dispatch. It names the reviewed
spec and the rulings in force of the upstream lane, and the author reads both again before it writes.

**A lane that shares little context with the other lanes of its prep** gets a spec author of its own, and the owner
decides that with the cost of one more author in view. Dispatch its `spec` with `fresh: true`, behind the specs of the
lanes that share their context, because the first `spec` dispatch of a lane resumes the newest spec author of the prep.
A session that runs one lane of a prep while another session runs the others does the same for that lane, since the rule
holds where one controller runs the lanes. It reads the other lanes of the prep from `lanes` of `mcp__pipeline__status`
with `prep`, a call that keeps the session bound to its lane, and dispatches that `spec` only once each other row there
has a lane at a stage past `spec`, apart from a row that the hand-over names as a lane that reads this lane, directly or
through another lane of the prep, since such a lane opens after review point 1 of this one, as "The lanes of one design"
of `pipeline:running-lanes` orders. After a collection, a lane that reads this lane through another lane stands in the
hand-over note `handover-<lane name>.md` of that other lane in the folder of the prep, since the note of a lane holds
the blocks that name that lane alone. A fresh spec that starts earlier becomes the newest spec author of the prep, and
the other session's next first `spec` dispatch of a lane would resume it.

When an author cannot be resumed, make the same call with `fresh: true`. It starts a new author on the model of the old
one, or on the model of the staffing where that model ranks below the floor of the profile, and you pass its prompt to
the Agent tool.

## Questions and decisions

The author ends each run with `mcp__pipeline__report_submit`, and its report in `reviews/` of the lane names its
decisions and its questions with the assumption of each. An author hands in `done-with-concerns` where its report holds
a question or a decision marked for the owner's eye, so read the report at that status, and go on from the status after
`done`, as `pipeline:running-lanes` rules. Each report whose file holds the section `## Questions`, and each report at
`needs-ruling`, takes a ruling draft with no `task`, as "A report with questions goes to a ruling draft" of
`pipeline:running-lanes` orders: a reader drafts one row per question, you record each row with
`mcp__pipeline__ruling_add` and `by: controller`, and a row that the reader escalates goes to the owner with
`pipeline:presenting-owner-items`, whose answer you record with `by: owner` and the owner's `words` as typed. The
reason: the module cuts each ruling in force into the brief of each later run, so a ruling on record reaches each
author, implementer and reviewer after it, and "The author runs that a ruling starts" of `pipeline:running-lanes` names
the author that writes it into the spec or the plan. For a report of `outline`, the draft, the record of its rows and a
dispatch of `outline` for a ruled change come before `mcp__pipeline__staffing_propose`, because
`mcp__pipeline__dispatch` refuses each run of the lane while the staffing waits. A decision that the author marks
`FOR THE OWNER'S EYE` is no question and takes no draft: it gets your ruling with `eye: true` and does not stop the
lane, because `mcp__pipeline__status` lists each ruling for the owner's eye and the close-out lines of
`mcp__pipeline__lane_close` name it.

## The spec

The spec binds the plan and each task of the lane, and it stays short. The kit's `spec.md` gives the author the sections
and the target of 40 KB, because earlier specs had a median of 148 KB and gained nothing from that size. When the report
is in, check that the spec ends with `SPEC COMPLETE` and count it with `wc -c`. For a spec above the target, record a
ruling with `mcp__pipeline__ruling_add`: the author shortens the spec to the target, or the spec stays above it with the
reason and `eye: true`. The reason: you can rule on a target, the author goes on, and a stop at the owner makes the lane
wait. An unfinished spec and a ruling to shorten go back to the author of the spec as a line under the first line of the
prompt of one more `spec` dispatch, because the `spec` job of the author's brief covers the whole spec and its size. In
a lane on its own that dispatch resumes the spec author of the lane, and in a lane of a prep with several lanes it
resumes the author of that lane's spec. Check and count the spec again when that report is in. Only a spec that ends
with `SPEC COMPLETE` moves on, because the plan builds on it, and `mcp__pipeline__lane_stage` refuses the move until
then, with or without `reason`. Call it with `to: outline`, which commits the folder of the lane.

## The outline

The outline comes before the entries, and the owner approves the staffing between them. Dispatch `outline`, and the
author writes the outline block at the head of `plan.md` with the classes of the tasks and the options. Read the classes
against `staffing` of the profile `project.yaml`: the class of a row is a class of `staffing.classes`, or `general` for
a task that fits none, which takes `runs` and `default` of the profile.

When the report is in, call `mcp__pipeline__staffing_propose` with `lane`. It writes the staffing of the lane as waiting
and answers its table: under `tasks` the class of each task, the models of its implementer and its reviewer under
`product-default` and, where the staffing names one, the effort of each of the two under `efforts`, and under `options`
each option with its deviations and its efforts. Show the owner that table as the final message of your turn. The lane
waits until the owner's words as typed reach `mcp__pipeline__staffing_apply` with the `option` that the owner chose,
because `mcp__pipeline__dispatch` refuses each run of the lane while the staffing waits. An order of the owner to skip
the approval is the `words` of the apply, and it applies `product-default` alone with no stop of the lane.

Where the ruling of the choices of the lane, as "The choices of a lane" of `pipeline:running-lanes` defines it, answers
the staffing with `product-default` with no stop, call `mcp__pipeline__staffing_propose` once the report of the outline
is in and the draft, the record of its rows and a dispatch of `outline` for a ruled change that "Questions and
decisions" puts before the proposal are done. Then call `mcp__pipeline__staffing_apply` in the same turn with
`option: product-default` and the `words` of that ruling, with no table to the owner and no stop. That answer is the
order to skip the approval, given ahead of the proposal. Where the ruling answers the staffing with the table and a
stop, or the lane holds no ruling of its choices, the table and the stop hold as the paragraph above says.

**A staffing that no option holds.** Where the owner answers the table with a staffing that no option of the outline
holds, add that option in the owner's terms to `options` of the outline block of `plan.md` yourself, and call
`mcp__pipeline__staffing_propose` again, because `mcp__pipeline__dispatch` refuses the outline author while the staffing
waits. Then apply the new option with the owner's words.

**The form of an option.** An option holds its `name` and its deviations, which map the roles to models by class under
`classes` or by task id under `tasks`. An effort that the owner names goes under `efforts` of the option, by class under
`classes` or by task id under `tasks`, each mapping a role to `low`, `medium`, `high`, `xhigh` or `max`:
`{name: low-on-8, efforts: {tasks: {8: {implementer: low}}}}` runs the implementer of task 8 at the effort `low`. The
option `product-default` takes no deviation and no effort, as the kit's `plan.md` describes.

Send each refusal of the first proposal back to the author as a line under the first line of the prompt of a new
dispatch of `outline`: an option with a model below the floor or of no known family, an outline with no option
`product-default`, or an outline that does not parse. A refusal while the staffing waits follows your own edit of the
outline, since `mcp__pipeline__dispatch` refuses the author then, so repair that edit yourself and call
`mcp__pipeline__staffing_propose` again. Where it names a model that the owner gave, below the floor or of no known
family, take the model back to the owner, who names another model, or lowers the floor with `mcp__pipeline__profile_set`
for a model that ranks below it. For a model of no known family the owner names another model, since no floor admits it.
Once the staffing is applied, call `mcp__pipeline__lane_stage` with `to: plan`.

## The entries

Dispatch `plan`. Each test in an entry passes the gate of `conventions:writing-tests` with its break named, because the
implementer writes each test that its entry names. An entry cites symbols and no line numbers and holds no command
transcript, because the module cuts a brief at the dispatch and a line list is stale by then.
`mcp__pipeline__plan_check` reads neither the tests nor the citations, so you read the entries for them and send a fault
back to the author with a dispatch of `plan`, the fault under the first line of the prompt.

Where the plan holds the block `pull_requests`, read the cut with the entries: each title names one change, the tasks of
each pull request belong to its change, and a pull request that the author kept whole above the size target of the lane
holds its reason under `whole`. A plan with no block lands through one pull request, so under
`landing.merge: squash-pr` read such a plan for one change only where the lane takes several pull requests. Where the
lane takes one pull request, a plan with the block goes back to the author as a fault of the cut. "The size of a pull
request" of the kit's `plan.md` names the two places that hold the size target of the lane and say whether the lane
takes several pull requests or one. A fault of the cut goes back to the author as a fault of an entry does. The seats
of review point 1 read `plan.md` whole, so they read the cut before code exists.

## The plan check

Call `mcp__pipeline__plan_check` with `lane` before the stage moves on. A pass answers the task table and adds each task
to the state of the lane, and `mcp__pipeline__dispatch` refuses a task purpose until then. A refusal names a fault of a
task by its task and a fault of a row of the block `pull_requests` by its row. The faults of the cut are the ones that
`kit/plan.md` names: a block whose value is no list, a row with no title that is not blank, a row that no task names, a
task that names a pull request with no row, a task with no pull request in a plan with the block, and a task whose pull
request comes before the pull request of a task with a lower id. Each fault goes back to the author by message: a
dispatch of `plan` with the faults under the first line of the prompt, then the check again. An edit of `plan.md` after
a pass, the line `PLAN COMPLETE` included, takes the pass back, so the check runs again before the next task is
dispatched. A change of the applied staffing takes back no pass. After a pass, call `mcp__pipeline__lane_stage` with the
next stage. It refuses a move out of `plan` or past it until a pass of the check for the current text of `plan.md` is on
record and the last line of `plan.md` is `PLAN COMPLETE`, and no `reason` lifts that refusal.

## A hotfix

A `hotfix` lane has no stage `spec` or `outline` and no author. At `plan` you write `plan.md` in the folder of the lane
in the form of the kit's `plan.md`: first the outline block with the one row and the option `product-default`, then
`mcp__pipeline__staffing_propose`, then the one entry, then `mcp__pipeline__plan_check`. You call the proposal before
the check because the lane has no stage `outline` and the check refuses while no staffing is applied. The proposal stops
a hotfix until the owner's words reach `mcp__pipeline__staffing_apply`, as it stops a lane of the kind `plan`, unless
the ruling of the choices of the lane answers the staffing with `product-default` with no stop, as "The outline" says.
Like the kit's `plan.md`, the plan ends with the line `PLAN COMPLETE` under a heading of level two of its own, because
`mcp__pipeline__lane_stage` refuses to move the lane out of `plan` without it.

## Stops

After the report of a part you go on in the same turn. The lane stops:

- At the proposal, whose table is the final message of your turn, until the owner's words reach
  `mcp__pipeline__staffing_apply`, unless an order of the owner to skip the approval stands, or the ruling of the
  choices of the lane answers the staffing with `product-default` with no stop.
- At a question that the owner alone can answer, which is the whole final message of a turn, as `pipeline:running-lanes`
  orders.

This skill ends with the pass of `mcp__pipeline__plan_check`, after which the stage list hands the lane to the skill of
its next stage.
