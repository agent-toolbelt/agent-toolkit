---
name: running-review-seats
description: Use when a lane of the plugin `pipeline` reaches a review point, the stage `review-point-1` over its spec and plan before the first task is dispatched or the stage `branch-review` over its whole change after its last task.
---

# Running review seats

A lane of the kind `plan` gets two review points, and `pipeline:running-lanes` holds their cadence. Review point 1, at
`review-point-1`, reads the lane's spec and plan before the first task is dispatched. Review point 2, at
`branch-review`, reads the lane's whole change from its base to the final head, and never runs per task. A seat is one
template, regular or adversarial, on one row of the seat matrix, `seats` of the profile, which holds one row per
launcher, model and effort. At both points run each seat of the matrix over the same range, side by side, and wait for
the verdict of each seat before the lane moves on.

**REQUIRED SUB-SKILL:** Use `pipeline:running-external-reviews` to run the seats. It names the runner, the seat
launcher, the seat matrix, the template of each seat, the efforts of a run, the inputs a run carries, and how a report
is recognised and relayed. A review point is one request to that skill: each seat of the matrix, with the commands from
`mcp__pipeline__seat_commands` with `lane` and `point` (`1` or `2`) in place of `repo`, `base` and `head`. The effort
that the ruling of the choices of the lane names for its review seats, as "The choices of a lane" of
`pipeline:running-lanes` says, goes into `effort` of each call of `mcp__pipeline__seat_commands` of the lane, and the
launcher that it names goes into `launcher`. Without them each seat takes both from its row. The answer names each seat
as `<template>-<row>`, such as `regular-default`, and the report of a seat lands under that name with `.md` in
`reviews/point-1/` or `reviews/point-2/` of the lane.

In a lane you do not tell the owner the scope that you picked, you relay no seat report to the owner, and the reports go
to the fold.

**A launcher that is not installed stops the point.** `mcp__pipeline__seat_commands` refuses it before it commits or
writes a block. Give the owner the line of the refusal in the first line of your next message, and call again when the
owner installed the launcher or named another one. No check goes on record for it, because no seat ran.

**Point 1 reads the documents at a commit.** With `point: 1` the tool commits the lane folder in the product repository,
and the blocks name the product repository, that commit and the paths of `spec.md` and `plan.md` in it. Each seat reads
the documents at that commit, so the seats of the point read the same text while the lane moves on, and the tool writes
nothing into the worktree.

**The adversarial focus is the range's primary target and the failure classes to attack.** Name the file or function the
range centres on and the ways a change of that kind fails, in one line, derived from the diff, and pass it as `focus`.
Nothing from the plan, the task list, or the fix history goes into it. `pipeline:running-external-reviews` keeps that
narrative out of the dispatch, and the focus line is not an exception. The adversarial seats of the rows share the one
focus line.

**Each run of a seat goes on record.** When a seat delivers its complete report, call `mcp__pipeline__check_record` with
`lane`, `kind: seat`, its `name` from the answer of `mcp__pipeline__seat_commands`, `result: pass` and `head`: the
Commit line at point 1 and the Head line at point 2 of the seat's block, the file that the command of the seat names
before its report. The status of the lane names a failed run of a seat of the current stage until a pass of that seat
follows it, so a seat that ran well must be on record under the same name. Until that pass, a move out of the stage
needs `reason` on `mcp__pipeline__lane_stage`, and the journal marks the move for the owner's eye. After the pass of a
seat the answer says to wait for each other seat of the point and then to go on as the skill of the stage orders. With
each seat of a point on record the lane goes on: at `review-point-1` with the fold inside that stage, and at
`branch-review` with the move to the stage `fold` once the whole-branch review is in.

**A failed seat waits for the owner.** A seat that reports exceeded usage limits, a malfunction, a crash, no verdict, or
a truncated report goes to `mcp__pipeline__check_record` with `lane`, `kind: seat`, its `name` and `result: failed-run`,
and into the first line of your next message to the owner. Never let the failure pass silently. Follow the answer of the
tool: the seat runs again when the owner says so. The new run takes the place of the failed one and is no third pass.
The seats of the other rows stay as they are.

**The new run** (`pipeline:running-external-reviews`, "A new run of a failed seat") takes its commands from
`mcp__pipeline__seat_commands` with each input of the first call (`lane`, `point`, and `effort` and `focus` where it had
them), `seats` set to the template of the failed seat, `rows` set to the list of its one row, and `launcher` where the
owner names one for the new run. So the block keeps its focus and the run its effort, and once a seat of the point is on
record, the blocks keep the Commit of the first run at point 1 and its Head at point 2, so the new run reviews what the
other seats reviewed. The fold waits for its report as it would for the first run's. When the lane left the stage of the
point before the new run, as after a move with `reason`, record the new run with that stage (`review-point-1` or
`branch-review`) as `stage`, so that its result counts at the stage of its point. A pass recorded so moves the lane
nowhere, and its answer says to go on as the skill of the lane's current stage orders.

**The fold.** `pipeline:folding-review-findings` folds the reports of point 1 into `fold.md` in `reviews/point-1/`,
inside the stage `review-point-1`. The reports of point 2 go with the whole-branch review into `fold.md` in
`reviews/point-2/`, at the stage `fold`.
