---
name: driving-task-loops
description: Use when a lane of the plugin `pipeline` reaches the stage `tasks` or `minor-pass`, once `mcp__pipeline__plan_check` passed for its plan.
---

# Driving task loops

At `tasks` you take each task of the lane through its implementer, its review and its close. At `minor-pass` one
implementer applies the open lane items. The kit's briefs and rubrics tell the agents what to do, so this skill holds
what you do around them. The cadence and your rules are in `pipeline:running-lanes`.

## The loop of a task

Take the tasks in the order of the task table of `mcp__pipeline__plan_check`. For each task:

1. Call `mcp__pipeline__dispatch` with `lane`, `purpose: implement` and `task`. Pass the prompt of the answer to the
   Agent tool with the agent type of the answer and no model, because the module took the model from the applied
   staffing.
2. With `done`, go on from the status, since the agent's answer holds the status, the path of the report file and one
   line. With `done-with-concerns`, read the report from the file that `mcp__pipeline__report_submit` wrote in the
   folder of the task first, then go on. For `blocked` and `needs-ruling`, follow the section on stopped tasks, where a
   report at `needs-ruling` takes a ruling draft first.
3. Call `mcp__pipeline__dispatch` with `purpose: review` and the task, and pass its prompt the same way.
4. With `approved`, call `mcp__pipeline__task_close` with `outcome: complete`. With `needs-fixes`, start a fix round.
   Where the answer of the review names questions, read its report from its file in the folder of the task first, as the
   section on stopped tasks says for a refused command.

**One line at no stop.** A turn that reaches no stop ends with one line that names what you wait for, as "Waiting for
the review of task 4." The band shows the owner each lane with its stage, its tasks and its runs, so the line repeats
none of it. Write more only at a stop of the lane, for a question that the owner alone can answer, for a refused
command, or with a report that the owner asked for.

When a run of the loop ended with no report on record, its agent's answer holds the whole report where
`mcp__pipeline__report_submit` refused it. Hand in that report with `mcp__pipeline__report_submit`, the `ref` and the
`attempt` of its dispatch, or dispatch the run again when the answer holds none. An answer that gives the output of a
failed check of the worktree in place of a report is the exception, and the section on stopped tasks holds what you do.

`mcp__pipeline__task_close` answers the next task, the lowest open one whose dependencies are complete, and the inbox
notes that the lane had not seen. A dropped dependency counts as complete with a ruling for the task that depends on it.
The same rule holds for `mcp__pipeline__dispatch`, which refuses an implement or a fix while a dependency of its task is
not complete, and a fix of a task with no implement on record that started or waits to start. An implement that a change
of the staffing or a pass of `mcp__pipeline__plan_check` ended before it started counts as none, so dispatch the
implement again. `mcp__pipeline__dispatch` refuses a review or a rereview while the newest implement or fix of the task
has no report, because a verdict judges the work of that run. `mcp__pipeline__task_close` refuses a close as `complete`
unless the newest report of an implement or a fix of the task is done or done-with-concerns, the newest report of a
review or rereview of the task approves and comes from a run dispatched after the last dispatch of an implement or a fix
of the task, and the worktree holds each commit of the task below its HEAD. The newest report is the one of the run
dispatched last among those that handed one in. A ruling for the task stands in for the approving review, and a close as
`dropped` needs one. Such a call carries the id of the ruling as `ruling`. The journal marks a close by a ruling for the
owner's eye. `mcp__pipeline__task_close` refuses a task that is complete or dropped already, so the first close of a
task stands. A close ends each prepared run of the task, which then can no longer start.

**A plan that changed.** The spawn of a prepared run of a task is refused while `plan.md` has no pass of
`mcp__pipeline__plan_check` for its current text, as after an edit of the plan. After an edit of the plan, a pass of
`mcp__pipeline__plan_check` ends each prepared run of a task whose brief was cut from the text before and names it under
`ended` in the answer. A task whose implement and fix runs never started goes back to `open`, and a fix round that never
started gives its round back. Dispatch the ended runs again, so that their briefs come from the current plan. An ended
run no longer counts as the writer of the worktree, so its new dispatch needs no `reason` for it.

A change of the staffing through `mcp__pipeline__profile_set`, `mcp__pipeline__staffing_apply` or
`mcp__pipeline__staffing_propose` ends each prepared run of a task and names it under `ended` in the answer, because the
run would otherwise start on the model of the old staffing. A task whose implement and fix runs never started goes back
to `open`, and a fix round that never started gives its round back. Dispatch the ended runs again with no wait for a
pass of `mcp__pipeline__plan_check`, since a change of the staffing takes back no pass. An ended run no longer counts as
the writer of the worktree, so its new dispatch needs no `reason` for it.

A new dispatch of an ended run can take its reference again as its next attempt, so spawn the prompt of the new answer.
Its first line names the attempt from attempt 2 on, and the spawn refuses the prompt of an earlier attempt, whose first
line differs from the one of the dispatch on record. The spawn also refuses a run that was dispatched before a move of
the product repository, because its brief names paths of the old place. That refusal ends the run, so its new dispatch
needs no `reason` for it. Dispatch it again, which cuts its brief at the new place, and spawn the prompt of that answer.

A start that the engine denies goes back to prepared, so spawn its prompt again. Where the pass of
`mcp__pipeline__plan_check` on record no longer covers the run, the start ends instead, and its task goes back to `open`
where none of its implement and fix runs started. Dispatch such a run again. Where its brief came from another text of
`plan.md` than the one that passed and its task went back to `open`, the pass goes as well, so that a new pass gives the
task the class of its block, and the dispatch waits for that pass of `mcp__pipeline__plan_check`. Where its task closed
in the meantime, the start ends, and a `fix`, an `implement`, a `rereview` or a `review` needs no new dispatch, since
`mcp__pipeline__dispatch` refuses these purposes for a task that is complete or dropped.

**One writer.** One implementer works in the worktree at a time, and reviewers and readers can run beside it, because a
commit of one agent can sweep the change of another. `mcp__pipeline__dispatch` refuses a run of the purpose `fix`,
`implement`, `minor-pass` or `wave`, or of the purpose `other` with the role implementer, while another such run is
prepared, starting or started in the worktree, in this lane or in another lane that shares the worktree. When that run
will not start or ended without its record, call again with `reason`. The journal marks the dispatch for the owner's
eye. Each run that the reason passes ends, also a run of another lane, whose journal then gets a line with the mark for
the owner's eye, and a prepared run that it ends gives its task back as a change of the staffing does. A lane of the
worktree that another process holds with such a run stops the dispatch with or without `reason`, since the reason would
end a run that the controller of that lane does not know of. Leave that lane to its controller, or take it on the
owner's word as `pipeline:running-lanes` says. A lane folder whose `lane.yaml` does not read, or a lane of the worktree
whose state does not read, stops the dispatch with or without `reason` until the owner repairs the file or removes the
folder of a lane that never finished opening.

**No pre-check.** The implementer checks its brief against the tree before its first edit, and no run of its own checks
the brief before the implementer starts, because 207 of 207 pre-checks found mismatches at 11% of the cached input.

## Fix rounds

**Critical and important findings alone.** A fix round starts for a critical or an important finding alone, and
`mcp__pipeline__report_submit` refuses `needs-fixes` without one. A minor finding becomes a lane item when the review
comes in and waits for the minor pass, because 23 of 30 approved tasks of one lane still got a fix round for minor
points. A hotfix skips `minor-pass`, so its minor findings stay lane items, and `mcp__pipeline__lane_close` files each
open one as a residual.

A round is a `mcp__pipeline__dispatch` with `purpose: fix` and the task, then the scoped review: a dispatch with
`purpose: rereview` and the task, which judges each finding of the newest review and the commits of the round. After it,
close the task or start the next round, as after the review.

A rereview takes the round of its task, so it waits for the first fix round, and a round whose rereview handed in its
report takes no second one. A rereview whose dispatch is prepared, or whose run ended with no report, takes the round
again. One whose run is starting or started with no report takes it again with `reason` alone, as after its session
ended before the record of the run, and the journal marks that dispatch for the owner's eye.

**The ladder.** The module orders the rounds, and you follow its answer:

1. Rounds 1 and 2 answer `action: resume` and the implementer's agent only where an implementer of the task started, and
   `action: start` otherwise. Follow the `action` of the answer. Send the prompt of a resume to that agent with the
   SendMessage tool, because it holds the task in its context, and pass the prompt of a start to the Agent tool.
2. Round 3 answers `action: start` on `staffing.escalation` of the profile. Pass the prompt to the Agent tool, so a new
   agent on that model reads the task after two rounds of one agent left it open.
3. A fourth round is refused until a ruling for the task is on record after round 3. Record it with
   `mcp__pipeline__ruling_add` and `task`. After the ruling the task closes with it through `mcp__pipeline__task_close`
   with the id of the ruling as `ruling`, or it gets one more round, and each later round needs a ruling after the one
   before.

When an agent cannot be resumed, make the same call with `fresh: true`. It starts a new agent on the same model, or on
the model of the staffing where that model ranks below the floor of the profile, and takes the round again while the
dispatch of that round is prepared. A call with `reason` in place of `fresh` takes a prepared round again when its run
will not start, and the round keeps its number. The answer is `action: resume` only where an implementer of the task
started, and never in the third round, so follow the `action` of the answer.

## Stopped tasks

**`needs-ruling`.** The implementer found a point that changes the contract of its brief. Its report takes a ruling
draft, as "A report with questions goes to a ruling draft" of `pipeline:running-lanes` orders: a dispatch of the purpose
`ruling-draft` with `task` where the report is of a task and the path of the report as the slot `report`, then one call
of `mcp__pipeline__ruling_add` per row of the draft, with that `task` unless the row replaces a ruling that names no
task, or the owner's answer with `by: owner` and the owner's `words` as typed for a row that the draft escalates. Then
dispatch the run of the task again. The new dispatch cuts the brief again with the rulings in it, because the module
cuts each ruling in force into the brief. A question that only the owner can answer is the whole final message of your
turn.

**A refused command.** An implementer hands it in as `blocked` with the command in the text. Run the command yourself,
or hand it to the owner in the first line of your next message, and go on with the next task that does not depend on the
waiting one. Once the command ran, rule on the task and dispatch its next run, as `mcp__pipeline__status` names it. A
review or a rereview of a task has no such status, so it names the command in `questions`, and the task is `approved` or
`fixes` after it. Run the command or hand it to the owner in the same way, and go on with the next task that does not
depend on the reviewed one while the command waits. Once the command ran, go on from the verdict of the review with the
result of the command.

**A failed check of the worktree.** The first command of each lane brief checks that the worktree of the lane is the top
of its checkout. When that check prints another path or fails, an implementer hands in `blocked` with the output, and a
review or a rereview of a task answers with no report and the output in its answer. Each task of the lane runs in that
worktree, and so does each task of an open lane whose `lane.yaml` names the same worktree, so each of their runs would
fail the same check. Stop the task loop of the lane and of each such lane, and dispatch none of their runs until the
owner repaired the worktree or the worktree that `lane.yaml` records. Name the output in the first line of your next
message, and go on with work that does not run in that worktree, such as another lane or an owner item. Such a `blocked`
report is no refused command for you to run.

## The minor pass

After the last task closed and the lane moved to `minor-pass`, call `mcp__pipeline__dispatch` with `lane` and
`purpose: minor-pass`, which cuts the open lane items into the brief, and start the implementer. One run takes the minor
points of each task, because they need no fix round of their own. Its report gives each item that the run fixed or
declined under `item_states`, with the reason of a decline, and `mcp__pipeline__report_submit` records the state and the
note of each item. A run that declined an item or left one open hands in `done-with-concerns`, and its text names each
such item with the reason: read the report, and correct an item that you rule otherwise with `mcp__pipeline__item_set`,
`lane`, `id` and the `state`, with the reason as `note`. A report of `done` or `done-with-concerns` ends the stage, and
one of `blocked` or `needs-ruling` goes to the section on stopped tasks. `mcp__pipeline__lane_close` files each item
that is still open as a residual of the register.

## Stops

After the report of a run of a task or of the minor pass you go on in the same turn. The lane stops:

- At a failed check of the worktree, which stops the task loop of each open lane of that worktree until the owner
  repaired it, as the section on stopped tasks says.
- At a question that only the owner can answer, which is the whole final message of a turn.

`tasks` ends when each task is complete or dropped, and `minor-pass` ends with a report of its run at `done` or
`done-with-concerns`. Then call `mcp__pipeline__lane_stage` with the next stage, and the stage list hands the lane to
the skill of that stage.
