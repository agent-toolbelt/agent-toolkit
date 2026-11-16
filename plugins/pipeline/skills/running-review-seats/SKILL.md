---
name: running-review-seats
description: Use when the superpowers plan-and-execute workflow reaches a review point, either after a plan is authored and amended but before task 1 dispatches, or after all of a plan's tasks are complete.
---

# Running review seats

Two review seats accompany every implementation plan, at two points: after the plan is authored and amended (over the
plan document's commits, before task 1 dispatches), and after all of the plan's tasks are complete (over the plan's
full change range; never per task). At both points run BOTH seats over the same range and wait for both verdicts
before the workflow continues.

**REQUIRED SUB-SKILL:** Use `running-codex-reviews` to run the seats. It names the runner, the template for each seat
and effort, the inputs a run carries, and how a report is recognised and relayed. A review point is one request
to that skill: both seats, the range above as a branch diff against the commit the plan started at, and the effort the
user named for the plan's reviews, max when none was named.

**The adversarial focus is the range's primary target and the failure classes to attack.** Name the file or function
the range centres on and the ways a change of that kind fails, in one line, derived from the diff. Nothing from the
plan, the task list, or the fix history goes into it; the codex review skill keeps that narrative out of the dispatch,
and the focus line is not an exception.

**A failed seat does not stop the line by itself.** A review that reports exceeded usage limits, a malfunction, a
crash, no verdict, or a truncated report is recorded where the work is tracked (the ledger), stated in the first line
of the next message to the user, and the pipeline continues; re-run the seat when it is available and fold its verdict
when it lands. Never let the failure pass silently. A project instruction can make this halt hard; where one exists,
it wins.

**A usage-limit failure re-runs at once through the OpenRouter fallback** (`running-codex-reviews`, "Fallback on a
usage limit"), both seats, without asking; the fold waits for the fallback's reports as it would for the seats'.
