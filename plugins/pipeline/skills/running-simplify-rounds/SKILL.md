---
name: running-simplify-rounds
description: Use when an implementation plan's last task is complete and reviewed, before the test-gate scan, the final gate, the whole-branch review and the second review point, to run the plan's one simplify round over its full change range, with four read-only angle reviews on opus, the fold of their findings and the fix wave under the pipeline's gates.
---

# Running simplify rounds

One simplify round accompanies every implementation plan. It runs after the last task's review is complete and
before the test-gate scan, the final gate, the whole-branch review and the second review point, so every later read
sees the simplified code and no fix of the round lands unreviewed. The global CLAUDE.md section "Workflow: simplify
round" fixes that cadence. This skill holds the mechanics: the range, the chunks, the reviewers, the fold and the fix
wave.

## The range and the chunks

- The base is the commit the plan started at. The head is the last task's head after its fix rounds, read once with
  `git rev-parse` and written into every dispatch.
- The files are the production files the range changed: `git diff --name-only <base>..<head>` kept to the source
  trees (for this workspace `crates/*/src` and `web/src`), with the tests, the docs, the scripts and the generated
  files left out. The tests the branch added belong to the test-gate scan, which runs after the round.
- A chunk is one crate or one console area (`web/src/lib`, `web/src/api`, `web/src/components`, `web/src/pages`),
  split further when its changed files pass about 3,000 lines together. One reviewer reads one chunk under one angle.

## The reviewers

- Four angles, one file each under `angles/` beside this skill: `reuse.md`, `simplification.md`, `efficiency.md`
  and `altitude.md`. The angle file tells the reviewer what counts and what does not.
- Each reviewer runs on opus (the floor of the workflow), read-only in the plan's worktree, with no cargo, no npm, no
  build and no subagent. It reads its chunk's changed files in full, compares against the rest of the tree with
  `codegraph explore`, and writes its report to the plan's workspace under `simplify/<chunk>-<angle>.md`.
- The dispatch prompt is the common brief below, then the angle file's text, then the chunk's file list, the range,
  the worktree path and the report path. Nothing about the plan's intent, its tasks or its fix history goes into the
  prompt: the diff defines the review.
- Start every reviewer of the round in one message, up to the harness's concurrency limit, and wait for all of their
  reports before the fold.

## The common brief

Give each reviewer this text, with the placeholders filled:

```
You are one review agent of a code-quality round over the branch <branch> of <repository>, in the worktree
<worktree> at <head>. Your working directory is that worktree. Treat it as read-only: do not edit, create or delete
any file inside it. Your only output is the report file named below.

Quality only. Flag reuse, simplification, efficiency and altitude issues as your angle defines them. Do not hunt for
correctness bugs, security issues or style nits (formatting, naming, comment wording): other reviews hold those.
Every finding names a concrete, mechanical fix that keeps the observable behavior identical, or carries the
`behavior-change` flag when it cannot.

Read your chunk's files in full, top to bottom: a finding depends on seeing the whole file. The range
<base>..<head> is what the branch changed, and `git diff <base>..<head> -- <file>` shows the hunks. A finding sits on
a line the range added or rewrote, or on a line the range's code now duplicates elsewhere in the tree. Before you
claim that a helper exists or that nothing calls a function, look it up with `codegraph explore` from the worktree
and name the file and the symbol, or state that the search came back empty. Call git as `/usr/bin/git -C <worktree>`,
one command per call.

Project conventions that bear on a fix: comments explain why, never what. Lists without a semantic order are
alphabetical. Production code carries no mock-specific override. Behavior that a comment justifies with a reason that
still holds is deliberate, so read the comments before you flag the code below them.

Effort: small is one file, local, under about 30 changed lines and no new helper. Medium is several files, a helper
extraction, or a signature change with few callers. Large is cross-cutting, a mechanism change, a new dependency
edge, or anything a schema or a wire format touches.

Write the report to <report path> as Markdown in this shape, then hand it back as your final message:

    # <chunk> / <angle> (<base>..<head>)

    Files read: <list>
    Findings: <count> (small <n>, medium <n>, large <n>)

    ## F1. <one-line summary>
    - File: `<path>:<line>` (every other site too, each with its line)
    - Cost: what is duplicated, wasted or harder to maintain, in one or two sentences
    - Fix: the simpler form, the existing helper, the cheaper alternative or the deeper change, concrete enough to
      apply without re-deriving it, with the helper's file and symbol when one exists
    - Effort: small | medium | large
    - Flags: none | behavior-change | cross-chunk | needs-test

    ## F2. ...

End the report with the line REPORT COMPLETE.
```

## The fold

The controller merges the reports into `simplify/findings.md` in the plan's workspace: one row per finding with
its number, title, sites, fix, effort and flags, two reports' findings on the same site with the same fix merged
into one row. Each row gets one disposition:

- **apply**: small or medium effort, no `behavior-change` flag, and a fix that stays inside the range's files or
  reaches a helper the range's code already calls. A `needs-test` flag is no bar when the test it needs passes the
  writing-tests gate.
- **walk**: the `behavior-change` flag or large effort. The row is never applied in the round. It goes to the plan's
  residuals for the owner walk (the `presenting-owner-items` skill), with its sites named by symbol.
- **decline**: a fix that a comment's standing reason rules out, that a task of the same plan already landed, or
  that would need a new dependency edge, with the reason in the row.

## The fix wave

- One implementer per chunk on opus, dispatched in sequence, each with its chunk's `apply` rows, the writing-tests
  skill invoked before any test edit, and the crate's or the console's relevant tests after the chunk (never the full
  gate, which runs once after the round). One commit per chunk, staged by path, whose subject names what it does.
- A row that turns out to change behavior when applied is reverted inside the chunk and moved to `walk` with the
  reason. A row the implementer cannot apply for a permission reason is noted once, never retried, and the
  controller lands it.
- No per-chunk review beyond the implementer's report: the whole-branch review and the second review point read the
  wave's commits as part of the plan's range.
- After the wave: the test-gate scan, the final gate, the whole-branch review and the second review point, in the
  pipeline's order.

## The record

- The ledger gets one entry for the dispatch of the reviewers, one for the fold with the counts per disposition, and
  one per chunk of the wave with its commit.
- The reports, `findings.md` and the dispositions go to the plan's archive in the product repository at close-out,
  and the `walk` rows go to the archive's residuals.

## Common mistakes

- Applying a `behavior-change` row because its fix is small.
- Letting a reviewer hunt bugs, security issues or style, or feeding it the plan's intent.
- Running a round after the review seats, where its fixes land with no seat left to read them.
- Running the full gate per chunk of the wave.
- Triggering a second round after a fix wave of the whole-branch review or after a merge of main.
