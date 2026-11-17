---
name: authoring-specs-and-plans
description: Use when a lane of the plugin `pipeline` reaches the stage `spec`, `outline` or `plan`, once the lane is open and its hand-over or its register items are ruled.
---

# Authoring specs and plans

One author writes the spec, the outline block and the entries of `plan.md` in the folder of the lane, and you drive it
from part to part. Its brief, `kit/brief-author.md`, and the kit's `spec.md` and `plan.md` tell the author what to
write and in which form, so this skill holds what you do around the author. The cadence and your rules are in
`pipeline:running-lanes`.

**REQUIRED SUB-SKILL:** Use `conventions:writing-tests`, because you judge each test that the spec and the entries name
and you write the entry of a hotfix.

## One author per lane

At `spec`, call `mcp__pipeline__dispatch` with `lane` and `purpose: spec`. It starts the author: pass the prompt of the
answer to the Agent tool with the agent type of the answer and no model. At `outline` and `plan` the same call with
that purpose answers `action: resume` and the agent to resume, and you send the prompt as a message to that agent with
the SendMessage tool. A `fold` at review point 1 continues the author the same way. The reason: twelve authors for one
spec cost about three million tokens on 2026-11-13.

When the author cannot be resumed, make the same call with `fresh: true`. It starts a new author on the model of the
old one, and you pass its prompt to the Agent tool as at `spec`.

## Questions and decisions

The author ends each run with `mcp__pipeline__report_submit`, and its report in `reviews/` of the lane names its
decisions and its questions with the assumption of each. Rule what you can with `mcp__pipeline__ruling_add`,
`by: controller` and the `reason`. Take the rest to the owner with `pipeline:presenting-owner-items`, and record each
answer with `by: owner` and the owner's `words` as typed. The reason: the module cuts each ruling in force into the
next brief of the author, so a ruling on record reaches it at its next run. A decision that the author marks
`FOR THE OWNER'S EYE` gets a ruling with `eye: true` and does not stop the lane, because `mcp__pipeline__status` lists
each ruling for the owner's eye and the close-out lines of `mcp__pipeline__lane_close` name it.

## The spec

The spec binds the plan and each task of the lane, and it stays short. The kit's `spec.md` gives the author the
sections and the target of 40 KB, because earlier specs had a median of 148 KB and gained nothing from that size. When
the report is in, check that the spec ends with `SPEC COMPLETE` and count it with `wc -c`. For a spec above the
target, record a ruling with `mcp__pipeline__ruling_add`: the author shortens the spec to the target, or the spec stays
above it with the reason and `eye: true`. The reason: you can rule on a target, the one author goes on, and a stop at
the owner makes the lane wait. An unfinished spec and a ruling to shorten reach the author as a line under the first
line of the prompt of the `outline` dispatch, because the outline job of its brief names the outline block alone.
Check and count the spec again when that report is in. Only a spec that ends with `SPEC COMPLETE` moves on, because
the plan builds on it: call `mcp__pipeline__lane_stage` with `to: outline`, which commits the folder of the lane.

## The outline

The outline comes before the entries, because the detail of an entry follows its implementer. Dispatch `outline`, and
the author writes the outline block at the head of `plan.md` with the classes of the tasks and the options. Read the
classes against `staffing` of the profile `project.yaml`, which gives the classes and the models of the outline,
because a class that the profile lacks staffs its task at the default of each role and the proposal estimates it so.

When the report is in, call `mcp__pipeline__staffing_propose` with `lane`. Its table, one row per option with the
estimate beside the limit and the state, is the final message of your turn, so the owner sees the staffing before
the author writes an entry.

**`applied`.** The option `recommended` is at or below the Fable limit of the profile, and the journal marks it for
the owner's eye. When the owner chooses another option, record it with `mcp__pipeline__staffing_apply`, the `option`
and the owner's `words` as typed.

**`waiting`.** The option `recommended` is above the limit. `mcp__pipeline__dispatch` refuses each run of the lane
until the owner's `words` as typed reach `mcp__pipeline__staffing_apply` with the `option`, because the Fable limit is
the owner's to spend.

Send each refusal of the proposal back to the author as a line under the first line of the prompt of a new dispatch
of `outline`: an option with a model below the floor or of no known family, an outline with no option `recommended`,
or an outline that does not parse. Once the staffing is applied, call `mcp__pipeline__lane_stage` with `to: plan`.

## The entries

Dispatch `plan`. Under the first line of the prompt, add one line per task with the model of its implementer under
the applied staffing, because the author learns it from your message alone and no slot of a brief holds it. The answer
of `mcp__pipeline__staffing_apply` lists the models of each task. When `mcp__pipeline__staffing_propose` applied
`recommended`, take them from `staffing` of `project.yaml`: `purposes.implement`, else the class of the task under
`classes`, else `roles`.

Each entry follows the applied staffing: `full` for an opus implementer and `contract` for a Fable-type one, which is
the alias `fable` or a model that a pattern of `fable_models` matches, because `mcp__pipeline__plan_check` refuses a
detail that does not fit. Each test in an entry passes the gate of `conventions:writing-tests` with its break named,
because the implementer writes each test that its entry names. An entry cites symbols and no line numbers and holds no
command transcript, because the module cuts a brief at the dispatch and a line list is stale by then. The check reads
neither the tests nor the citations, so you read the entries for them and send a fault back to the author with a
dispatch of `plan`, the fault under the first line of the prompt.

## The plan check

Call `mcp__pipeline__plan_check` with `lane` before the stage moves on. A pass answers the task table and adds each task
to the state of the lane, and `mcp__pipeline__dispatch` refuses a task purpose until then. A refusal names the faults by
task, and each fault goes back to the author by message: a dispatch of `plan` with the faults under the first line of
the prompt, then the check again. A change of the applied staffing after a pass takes the pass back, so the check runs
again before the next task is dispatched. After a pass, call `mcp__pipeline__lane_stage` with the next stage.

## A hotfix

A `hotfix` lane has no stage `spec` or `outline` and no author. At `plan` you write `plan.md` in the folder of the lane
in the form of the kit's `plan.md`: first the outline block with the one row and the option `recommended`, then
`mcp__pipeline__staffing_propose`, then the one entry at the detail of its implementer, then
`mcp__pipeline__plan_check`. You call the proposal before the check because the lane has no stage `outline` and the
check refuses while no staffing is applied. A waiting proposal stops a hotfix as it stops a lane of the kind `plan`.

## Stops

After the report of a part you go on in the same turn. The lane stops:

- At the outline, where the table of `mcp__pipeline__staffing_propose` is the final message of your turn.
- At a waiting proposal, until the owner's words reach `mcp__pipeline__staffing_apply`.
- At a question that the owner alone can answer, which is the whole final message of a turn, as
  `pipeline:running-lanes` orders.

This skill ends with the pass of `mcp__pipeline__plan_check`, after which the stage list hands the lane to the skill of
its next stage.
