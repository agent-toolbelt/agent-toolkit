---
name: running-review-seats
description: Use when a lane of the plugin `pipeline` reaches a review point, the stage `review-point-1` over its spec and plan before the first task is dispatched or the stage `branch-review` over its whole change after its last task.
---

# Running review seats

A lane of the kind `plan` gets two review points, and `pipeline:running-lanes` holds their cadence. Review point 1, at
`review-point-1`, reads the lane's spec and plan before the first task is dispatched. Review point 2, at
`branch-review`, reads the lane's whole change from its base to the final head, and never runs per task. At both points
run both seats over the same range and wait for both verdicts before the lane moves on.

**REQUIRED SUB-SKILL:** Use `pipeline:running-codex-reviews` to run the seats. It names the runner, the template for
each seat and effort, the inputs a run carries, and how a report is recognised and relayed. A review point is one
request to that skill: both seats, with the commands from `mcp__pipeline__seat_commands` with `lane` and `point` (`1`
or `2`) in place of `repo`, `base` and `head`. The effort the owner named for the lane's reviews goes into `effort`,
and without it the tool takes the effort from `seats` of the profile. The reports land as `regular.md` and
`adversarial.md` in `reviews/point-1/` or `reviews/point-2/` of the lane.

**Point 1 reads copies.** With `point: 1` the tool copies `spec.md` and `plan.md` of the lane into `pipeline-review/`
of its worktree, and the seats read them there as untracked files. Each call of `mcp__pipeline__lane_stage` deletes the
copies, so no stage move runs while a seat of point 1 reads them.

**The adversarial focus is the range's primary target and the failure classes to attack.** Name the file or function
the range centres on and the ways a change of that kind fails, in one line, derived from the diff, and pass it as
`focus`. Nothing from the plan, the task list, or the fix history goes into it. The codex review skill keeps that
narrative out of the dispatch, and the focus line is not an exception.

**Each run of a seat goes on record.** When a seat delivers its complete report, call `mcp__pipeline__check_record`
with `lane`, `kind: seat`, its `name` (`adversarial` or `regular`), `result: pass` and `head` at the head of the range
that the seat read. The module tells a first failed run from a second one by the newest check of that seat, so a seat
that ran well must be on record. After the pass of one seat the lane still waits for the other seat and for the fold,
whatever next step the answer names.

**A failed seat does not stop the line by itself.** A seat that reports exceeded usage limits, a malfunction, a crash,
no verdict, or a truncated report goes to `mcp__pipeline__check_record` with `lane`, `kind: seat`, its `name`
(`adversarial` or `regular`) and `result: failed-run`, and into the first line of your next message to the owner.
Never let the failure pass silently. Follow the answer of the tool: after the first failed run the seat runs once
through the route `fallback`, at once and without asking, and after a second failed run it runs again when a route is
available. The new run takes the place of the failed one and is no third pass. A project instruction can make this
halt hard, and where one exists, it wins.

**The fallback run** (`pipeline:running-codex-reviews`, "Fallback on a usage limit") takes its commands from
`mcp__pipeline__seat_commands` with the same `lane` and `point`, `seats` set to the failed seat and `route: fallback`.
The fold waits for its report as it would for the first run's.

**The fold.** When both reports are in, `pipeline:folding-review-findings` folds them into `fold.md` in
`reviews/point-1/` for point 1, or in `reviews/point-2/` together with the whole-branch review for point 2.
