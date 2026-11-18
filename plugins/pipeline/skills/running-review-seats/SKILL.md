---
name: running-review-seats
description: Use when a lane of the plugin `pipeline` reaches a review point, the stage `review-point-1` over its spec and plan before the first task is dispatched or the stage `branch-review` over its whole change after its last task.
---

# Running review seats

A lane of the kind `plan` gets two review points, and `pipeline:running-lanes` holds their cadence. Review point 1, at
`review-point-1`, reads the lane's spec and plan before the first task is dispatched. Review point 2, at
`branch-review`, reads the lane's whole change from its base to the final head, and never runs per task. At both points
run both seats over the same range and wait for both verdicts before the lane moves on.

**REQUIRED SUB-SKILL:** Use `pipeline:running-codex-reviews` to run the seats. It names the runner, the seat launcher,
the template of each seat, the efforts of a run, the inputs a run carries, and how a report is recognised and relayed.
A review point is one request to that skill: both seats, with the commands from `mcp__pipeline__seat_commands` with
`lane` and `point` (`1` or `2`) in place of `repo`, `base` and `head`. The effort the owner named for the lane's
reviews goes into `effort`, and a launcher that the owner named goes into `launcher`. Without them the tool takes both
from `seats` of the profile. The reports land as `regular.md` and `adversarial.md` in `reviews/point-1/` or
`reviews/point-2/` of the lane.

**A launcher that is not installed stops the point.** `mcp__pipeline__seat_commands` refuses it before it writes a copy
or a block. Give the owner the line of the refusal in the first line of your next message, and call again when the
owner installed the launcher or named another one. No check goes on record for it, because no seat ran.

**Point 1 reads copies.** With `point: 1` the tool copies `spec.md` and `plan.md` of the lane into `pipeline-review/`
of its worktree, and the seats read them there as untracked files. Each call of `mcp__pipeline__lane_stage` deletes the
copies, so no stage move runs while a seat of point 1 reads them.

**The adversarial focus is the range's primary target and the failure classes to attack.** Name the file or function
the range centres on and the ways a change of that kind fails, in one line, derived from the diff, and pass it as
`focus`. Nothing from the plan, the task list, or the fix history goes into it. The codex review skill keeps that
narrative out of the dispatch, and the focus line is not an exception.

**Each run of a seat goes on record.** When a seat delivers its complete report, call `mcp__pipeline__check_record` with
`lane`, `kind: seat`, its `name` (`adversarial` or `regular`), `result: pass` and `head`: at point 1 the `HEAD` of the
worktree at the time of the call of `mcp__pipeline__seat_commands`, and at point 2 the Head line of the seat's block.
The status of the lane names a failed run of a seat until a pass of that seat follows it, so a seat that ran well must
be on record. After the pass of a seat the answer says to wait for the other seat of the point and then to go on as the
skill of the stage orders. With both seats of a point on record the lane goes on: at `review-point-1` with the fold
inside that stage, and at `branch-review` with the move to the stage `fold` once the whole-branch review is in.

**A failed seat waits for the owner.** A seat that reports exceeded usage limits, a malfunction, a crash, no verdict,
or a truncated report goes to `mcp__pipeline__check_record` with `lane`, `kind: seat`, its `name` (`adversarial` or
`regular`) and `result: failed-run`, and into the first line of your next message to the owner. Never let the failure
pass silently. Follow the answer of the tool: the seat runs again when the owner says so. The new run takes the place
of the failed one and is no third pass.

**The new run** (`pipeline:running-codex-reviews`, "A new run of a failed seat") takes its commands from
`mcp__pipeline__seat_commands` with each input of the first call (`lane`, `point`, and `effort` and `focus` where it had
them), `seats` set to the failed seat, and `launcher` where the owner names one for the new run. So the block keeps its
focus and the run its effort. The fold waits for its report as it would for the first run's.

**The fold.** `pipeline:folding-review-findings` folds the reports of point 1 into `fold.md` in `reviews/point-1/`,
inside the stage `review-point-1`. The reports of point 2 go with the whole-branch review into `fold.md` in
`reviews/point-2/`, at the stage `fold`.
