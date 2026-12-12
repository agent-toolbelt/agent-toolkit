---
name: running-simplify-rounds
description: Use when an implementation plan's last task is complete and reviewed and the minor pass is done, before the test-gate scan, the final gate, the whole-branch review and the second review point, to run the plan's one simplify round over its full change range, with four read-only angle reviews that the profile staffs at or above its floor of opus, the fold of their findings and the fix wave under the pipeline's gates.
---

# Running simplify rounds

One simplify round accompanies every implementation plan. It runs after the last task's review is complete and
after the minor pass, before the test-gate scan, the final gate, the whole-branch review and the second review point,
so every later read sees the simplified code and no fix of the round lands unreviewed. The skill
`pipeline:running-lanes` fixes that cadence. This skill holds the mechanics: the range, the chunks, the reviewers, the
fold and the fix wave.

## The range and the chunks

- The range runs from the base of the lane, in `lane.yaml`, to the head of its worktree. The module reads the head
  with `git rev-parse` at each dispatch, and the reviewers of the round start in one message before the fix wave, so
  they share one head.
- A chunk is one or more paths of the change, folders or files, from the top of the worktree. The controller lists the
  files that the range changed with `git -C <worktree> diff --numstat --no-renames --diff-filter=d <base>..<head>`,
  which names each changed file that the head holds by its path at the head, so a deleted file and the former path of
  a renamed file stay out of the chunks, as they stay out of `files`. It leaves the tests, the documents and the
  generated files out of that list before it groups, because the reviewer leaves them out. Where no other file is left,
  the controller starts no reviewer and no reader of the fold, and writes in `findings.md` that the range changed no
  production file. It groups the rest by folder up to about 3,000 changed lines for one chunk, joins small folders into
  one chunk and splits a larger folder by naming folders or files below it. The module computes no groups. One reviewer
  reads one chunk under one angle.
- The module lists the files of the chunk that the range changed and that the head holds, and the reviewer leaves the
  tests, the documents and the generated files of that list out. The tests the branch added belong to the test-gate
  scan, which runs after the round.

## The reviewers

- Four angles, one file each in `kit/angles/` of the plugin: `altitude.md`, `efficiency.md`, `reuse.md` and
  `simplification.md`. The angle file tells the reviewer what counts and what does not.
- Each reviewer runs on the model that the profile staffs for `simplify-angle`, at or above the floor of opus,
  read-only in the lane's worktree, with no build, no test and no subagent. It reads its chunk's changed files in full,
  compares against the rest of the tree with a code graph, an LSP server or a similar code intelligence tool of the
  session, or grep, and hands in its report through `mcp__pipeline__report_submit`. The report lands in the lane as
  `reviews/simplify/simplify-angle-<n>.md`, where n is the last part of the reference of its dispatch.
- Each reviewer starts through `mcp__pipeline__dispatch` with `lane`, `purpose: simplify-angle` and `slots` with
  `chunk`, the paths of the chunk, one per line, and `angle`, the name of the angle file without `.md`. The module cuts
  the brief from `kit/brief-simplify-angle.md` with the angle text as the record slot `angle_text`, the changed files
  of the chunk as `files`, the range from the lane's base to the head, the branch and the worktree. A template of the
  controller can name both record slots, and its call gives neither in `slots`. The module refuses an angle that the
  kit lacks, a path that git does not take, in the words of git, and a chunk in which the range changed no file that
  the head holds. Pass the prompt of the answer to the Agent tool with the agent type of the answer and no model. The
  brief holds nothing of the plan's intent, its tasks or its fix history, since the diff defines the review.
- Start every reviewer of the round in one message, up to the harness's concurrency limit, and wait for all of their
  reports before the fold.

## The fold

A reader merges the reports into `reviews/simplify/findings.md` of the lane, beside the reports, and you rule its rows.
Once each report of the round is in, call `mcp__pipeline__dispatch` with `lane`, `purpose: fold-draft` and `slots` with
`review: simplify`, and pass the prompt of the answer to the Agent tool with the agent type of the answer and no model,
as `pipeline:folding-review-findings` says for the other folds. The file holds one row per finding with its number,
title, sites, fix, effort and flags, the evidence in one line and a proposed disposition, two reports' findings on the
same site with the same fix merged into one row. When the run is done, read the rows and rule each one: a row whose
proposal you take stays as it is, and a row that you rule otherwise gets its disposition and its reason. Each row gets
one disposition:

- **fix**: small or medium effort, no `behavior-change` flag, and a fix that stays inside the range's files or
  reaches a helper the range's code already calls. A `needs-test` flag is no bar when the test it needs passes the
  gate of `conventions:writing-tests`.
- **walk**: the `behavior-change` flag or large effort. The row is never applied in the round. Once you ruled it, it
  becomes a register item for the owner walk (`pipeline:presenting-owner-items`) through `mcp__pipeline__register_add`
  with `kind: residual`, `origin: controller`, the row's title as `title` and the row with its sites named by symbol as
  `body`, and the row takes the item's id.
- **decline**: a fix that a comment's standing reason rules out, that a task of the same plan already landed, or
  that would need a new dependency edge, with the reason in the row.

## The fix wave

- One implementer per chunk, dispatched in sequence through `mcp__pipeline__dispatch` with `lane` and `purpose: wave`,
  on the model that the profile staffs, at or above the floor of opus. Pass the prompt to the Agent tool, and add one
  line under its first line that names `reviews/simplify/findings.md` and the chunk whose `fix` rows the wave applies,
  because no slot of a brief holds them and the spawn hook reads the first line of a prompt alone. Each implementer
  runs the gate of `conventions:writing-tests` before any test edit, and the relevant tests of the chunk after it
  (never the full gate, which runs once after the round). One commit per chunk, staged by path, whose subject names
  what it does.
- A row that turns out to change behavior when applied is reverted inside the chunk and moved to `walk` with the
  reason. A row the implementer cannot apply for a permission reason is noted once, never retried, and the
  controller lands it. A wave that reverted a row or could not apply one hands in `done-with-concerns`, so that you
  read its report.
- No per-chunk review beyond the implementer's report: the whole-branch review and the second review point read the
  wave's commits as part of the plan's range.
- After the wave: the test-gate scan, the final gate, the whole-branch review and the second review point, in the
  pipeline's order.

## The record

- The ledger entries are the journal lines that the tools add: `mcp__pipeline__dispatch` adds one for each dispatch
  of a reviewer and of a wave, and `mcp__pipeline__report_submit` one for each report with its file. The report of
  each wave names its commit, and `findings.md` gives the counts per disposition.
- The reports, `findings.md` and the dispositions are in `reviews/simplify/` of the lane from the start, and the
  `walk` rows are register items of the kind `residual`.

## Common mistakes

- Applying a `behavior-change` row because its fix is small.
- Letting a reviewer hunt bugs, security issues or style, or feeding it the plan's intent.
- Running a round after the review seats, where its fixes land with no seat left to read them.
- Running the full gate per chunk of the wave.
- Triggering a second round after a fix wave of the whole-branch review or after a merge of main.
