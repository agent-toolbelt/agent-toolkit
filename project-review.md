# Project review of agent-toolkit

Date: 2026-11-30
Scope: Full review of `conventions`, `integrations`, `pipeline`, `scripts/`, `later/`, and all test suites on the
working tree as it stood on 2026-11-30 (HEAD `d818abd` plus 36 modified files and 2 untracked paths).

## 1. Gate and verification results

| Check | Result |
|---|---|
| `bash scripts/check-references.sh` | Pass |
| `shellcheck plugins/pipeline/seats/*.sh scripts/*.sh` | Pass |
| `bash scripts/typecheck.sh <claude-code.d.ts>` | Pass (`conventions`, `pipeline`) |
| `claude plugin validate` (marketplace and all 3 plugins) | Pass with warnings (missing `author` and `description`; directory checks flag missing `LICENSE` and `icon`) |
| `claude plugin test plugins/conventions` | 3/3 pass |
| `claude plugin test plugins/pipeline` | 123/123 pass across 17 files |
| Cross-audit of `mcp__pipeline__*` names, brief `{{slot}}` names, `plugin.json` dependencies | All valid (19/19 tools, 22/22 brief slots, all dependencies resolve in `marketplace.json`) |

## 2. Strengths of approach and engineering

- **Hexagonal ports-and-adapters seam in `pipeline`.** Core logic lives in `plugins/pipeline/hooks/core/` behind narrow
  `Ports` (`plugins/pipeline/hooks/core/ports.ts`), while `plugins/pipeline/hooks/register.ts` adapts the engine hooks.
  This yields 123 fast, deterministic tests through the in-memory `World` fake
  (`plugins/pipeline/tests/support/fakes.ts`) with zero test-only production code, matching `conventions:writing-tests`.
- **Fail-closed hook enforcement.** `plugins/pipeline/hooks/register.ts` (lines 239 to 294) gates all `pipeline:*`
  agents behind prepared dispatches, enforces role and resume identity, injects staffed models, logs silent rank drift
  for the owner's eye (`markModel`), deduplicates concurrent spawns (`starting`), and cancels queued tool calls on hook
  abort (`inQueue`).
- **Isolated git commits with rollback.** `plugins/pipeline/hooks/core/commit.ts` (lines 15 to 70) uses
  `--literal-pathspecs`, rejects absolute paths and `.` or `..` segments, skips empty commits, and rolls back modified
  files, newly created files and folders, and staged paths when a commit fails.
- **Single-source-of-truth discipline.** `plugins/pipeline/kit/stages.yaml` owns stage order and hotfix skips,
  `plugins/pipeline/hooks/core/brief.ts` (lines 30 to 39) refuses any unfilled `{{slot}}`, and
  `plugins/pipeline/hooks/core/models.ts` (lines 30 to 61) ties the runtime profile shape to the TypeScript `Profile`
  type through `ShapeOf<Profile>`.

## 3. Code and functional bugs

### Failed checks permanently hijack `status.next` across later stages

`Check` (`plugins/pipeline/hooks/core/types.ts:4-12`) stores no `stage` or review `point`, and `failedCheck`
(`plugins/pipeline/hooks/core/status.ts:207-211`) clears a failure only when a later check with the exact same
`kind/name` records `pass`. If a seat fails at `review-point-1` (for example on a usage limit) and the owner moves on to
`tasks` without retrying it, or if a gate or scan is bypassed via `lane_stage` with a reason, `mcp__pipeline__status`
keeps returning the failed-seat retry instruction as `next` for the rest of the lane.

### Re-dispatched task runs silently overwrite dispatch entries and prior reports

- In `plugins/pipeline/hooks/core/dispatch.ts` (lines 251 to 253 and 336 to 346), `rereview` sets `n = row.round`
  instead of `count + 1`. Re-dispatching a crashed `rereview` deletes and overwrites the existing dispatch record, and
  calling `rereview` before any fix round produces `rereview/0` and `rereview-0.md`.
- In `plugins/pipeline/hooks/core/reportform.ts` (lines 15 to 20), `implement` always maps to `report.md` and `review`
  always maps to `review.md` regardless of `n`. When an implementer stops with `needs-ruling` or `blocked` and the
  controller dispatches `implement` again (as `plugins/pipeline/skills/driving-task-loops/SKILL.md:72` instructs),
  `implement/2` overwrites `tasks/NN/brief.md` and `tasks/NN/report.md`, erasing `implement/1`'s evidence while
  `state.yaml` still points `implement/1.report` at that overwritten file.

### Most lane mutation tools do not guard against already-closed lanes

`plugins/pipeline/hooks/core/seats.ts:43-49`, `plugins/pipeline/hooks/core/usage.ts:60`, and `closeLane`
(`plugins/pipeline/hooks/core/closes.ts:98`) reject or skip closed lanes. By contrast, `moveStage`
(`plugins/pipeline/hooks/core/lanes.ts:192-228`), `laneDispatch` (`plugins/pipeline/hooks/core/dispatch.ts:120-181`),
`closeTask` (`plugins/pipeline/hooks/core/closes.ts:59-90`), `recordCheck`
(`plugins/pipeline/hooks/core/closes.ts:43-57`), `setLaneItem` (`plugins/pipeline/hooks/core/reports.ts:86-101`), and
`addRuling` (`plugins/pipeline/hooks/core/rulings.ts:55-107`) never check `state.closed`, allowing post-close mutations
and commits.

In addition, `dispatch.ts:133` checks `isTaskClosed` only for `TASK_PURPOSES`. A `read` or `other` dispatch with
`task: N` that reports `blocked` or `needs-ruling`, or an `other` implementer reporting `done`, overwrites a `complete`
or `dropped` task's state in `taskStateAfter` (`plugins/pipeline/hooks/core/reports.ts:233-238`).

### `run-seat.sh` bugs: trailing blank lines, parent session variables, and exit code 2

- `plugins/pipeline/seats/run-seat.sh:48` runs `tail -n 1 "$out" | grep -q '^REVIEW COMPLETE$'`. If the CLI emits a
  trailing blank line, a valid multi-hour review falsely exits `3` (truncated). Compare `scripts/smoke.sh:396`, which
  reads the last non-blank line with `awk`.
- `plugins/pipeline/seats/run-seat.sh:39` unsets only `CLAUDECODE` and `CLAUDE_EFFORT`. `scripts/smoke.sh:107-109`
  unsets six more parent-session variables (`CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_SESSION_ID`,
  `CLAUDE_CODE_MESSAGING_SOCKET`, `CLAUDE_CODE_MESSAGING_TOKEN`, `CLAUDE_CODE_SESSION_ATTENDED`,
  `CLAUDE_CODE_ENTRYPOINT`) because leaving them set causes a child CLI to attach to the calling session.
- `plugins/pipeline/seats/run-seat.sh:22-45` overloads exit code `2` for both runner refusals (bad arguments or missing
  launcher) and a headless CLI exiting `2` after creating or truncating `$out`, forcing
  `plugins/pipeline/skills/running-codex-reviews/SKILL.md:141-142` to distinguish them heuristically from stderr text.

### Minute-granularity timestamps used for cross-lane dispatch ordering

`recordSpawn` (`plugins/pipeline/hooks/core/spawn.ts:126`) writes `started_at` using `stamp`
(`plugins/pipeline/hooks/core/records.ts:7-9`), which truncates to the minute (`YYYY-MM-DDTHH:MMZ`). When lane 2 starts
at `:10s` and lane 1 starts a fresh spec at `:40s` in the same minute, `newestOverLanes`
(`plugins/pipeline/hooks/core/dispatch.ts:322-333`) ties on the minute and breaks by row order, resuming the older
author. Full ISO seconds or milliseconds remove the tie window.

### Targeted validation gaps

- `plugins/pipeline/hooks/core/plan.ts:133-135`: `plan_check` does not detect self-dependencies or dependency cycles
  (which deadlock `nextTask`), accepts `id <= 0` (`plan.ts:271`), and keeps stale `open` tasks in `state.tasks` when a
  fold removes them (`plan.ts:156`).
- `plugins/pipeline/hooks/core/preps.ts:95,111`: `prep_set` cannot clear `next` back to `null` because `textOf` maps
  blank strings to `undefined` and keeps `earlier.next`. In `moveScope` (`preps.ts:177-179`), removing an item from
  scope resets its state to `open` even when `target.lane` is non-null.
- `plugins/pipeline/hooks/core/tools.ts:38-45`: `laneOfCall` omits the `run.product === project.product` guard used in
  `reports.ts:198` and `usage.ts:39`.
- `plugins/pipeline/hooks/core/seats.ts:93,169-183`: `seat_commands` does not validate an override `model` against
  `MODEL` from `models.ts:13`, and `pointOne` copies files into `pipeline-review/` before checking `git status`, leaving
  stray files in the worktree when the check refuses.
- `plugins/pipeline/hooks/core/models.ts:144-145,224`: `checkProfile` rejects unknown keys on `SeatRow`, `classes`, and
  `purposes`, but silently accepts unknown keys on `Profile`, `code[]`, `gates`, `landing`, and `staffing`, and does not
  reject negative `estimates.*` or duplicate `code[].name`.
- Blank strings (`"   "`) are accepted by `register_add` (`title`, `body`), `register_set` (`note`), `ruling_add`
  (`text`), and `inbox_send` (`text`), while `report_submit`, `check_record`, and `lane_close` reject blanks through
  `textOf`.

## 4. Concurrency, locking, and state integrity

- **Inconsistent `withLock` protection on shared files.** In-session calls serialize through `queue` in
  `plugins/pipeline/hooks/register.ts:27-33`, which does not guard cross-session writes:
  - `open-items.yaml`: `addItems` (`plugins/pipeline/hooks/core/reports.ts:275`) holds `withLock`, while `changedItem`
    (`plugins/pipeline/hooks/core/reports.ts:251`) reads and writes the same file without a lock.
  - `state.yaml` and `journal.yaml`: `moveStage`, `closeTask`, `closeLane`, and `addRuling` hold `withLock`, while
    `checkPlan`, `staffing_propose`, `staffing_apply`, `laneDispatch`, `recordSpawn`, `submitReport`, `recordCheck`,
    `takeNew` (in `status`), and `recordTurn` mutate them without `withLock`. A second session calling `ruling_add` or
    `status` can silently clobber writes from the primary session.
- **TOCTOU before lock acquisition in close paths.** `closeLane` (`plugins/pipeline/hooks/core/closes.ts:97-130`) and
  `closeTask` (`plugins/pipeline/hooks/core/closes.ts:64-76`) check preconditions (`state.closed`, open tasks, reviews,
  gates) before acquiring `withLock` inside `writeAndCommit` and do not re-check inside the lock.
- **Stale lock takeover race.** In `plugins/pipeline/hooks/core/lock.ts:22-23`, two processes that concurrently observe
  `isStale` and call `rmdir` can race so the second `rmdir` deletes the first process's freshly acquired lock.
- **Worktree side effect before product commit.** `moveStage` (`plugins/pipeline/hooks/core/lanes.ts:216`) deletes
  `pipeline-review/` copies in the worktree before committing the product repo. When the product commit fails, product
  files roll back while the deleted worktree copies do not.

## 5. Consistency and contract gaps

### Single-lane versus multi-lane `spec` re-dispatch asymmetry

In `plugins/pipeline/hooks/core/dispatch.ts:255-266`, a second `spec` dispatch resumes the lane's own spec author only
in a multi-lane prep (`isShared`). In a standalone lane or one-lane prep, a second `spec` starts a brand-new author.
This forces `plugins/pipeline/skills/authoring-specs-and-plans/SKILL.md:66-70` to piggyback unfinished or oversized spec
revisions onto the `outline` dispatch while still in stage `spec`. Checking `newestStarted(dispatches, isSpec)` first
for `spec` in all lanes removes both the wasted author run and the split rule.

### `status(prep)` lacks fields that two skills expect

`prepStatus` (`plugins/pipeline/hooks/core/status.ts:103-114`) returns `{ prep, state, scope, runs, next }`, omitting
`lanes` and `eye`. As a result, `plugins/pipeline/skills/authoring-specs-and-plans/SKILL.md:42-44` tells a second
session to verify via `mcp__pipeline__status` that every other lane of the prep is open and past `spec` (which neither
`status(prep)` nor `status()` answers without reading `prep.yaml`), and
`plugins/pipeline/skills/presenting-owner-items/SKILL.md:199-200` works around the missing `eye` field by reading
`rulings.yaml` directly.

### Drafting agent in `presenting-owner-items` conflicts with `pipeline` dispatch governance

`plugins/pipeline/skills/presenting-owner-items/SKILL.md:105-111` calls for one background agent running on the
controller's own model without naming `mcp__pipeline__dispatch` or a `purpose` (unlike `delegated-rulings` at line
190). A `pipeline:*` agent started without `dispatch` is denied by `agent.spawn`, while an untracked built-in agent
bypasses staffing, briefs, and role attribution. The same skill also uses legacy "work stream" terminology (lines 218
and 233 to 237) and omits `mcp__pipeline__inbox_send`.

### Host-specific and product-specific leakage in a general-purpose bundle

- `plugins/integrations/skills/showing-plannotator-reviews/SKILL.md` (lines 10 and 97 to 105) hardcodes a private host
  and login (`administrator@192.168.100.248`), exact local binary version (`v0.28.38`), and "this server's" framing,
  conflicting with the machine-independent bundle model in `README.md:42-45` and `conventions:writing-prose`.
- `plugins/pipeline/skills/running-simplify-rounds/angles/efficiency.md:4-14`, `angles/altitude.md:12`,
  `angles/reuse.md:5`, `plugins/pipeline/skills/presenting-owner-items/SKILL.md:30-37,81`, and
  `plugins/pipeline/skills/collecting-owner-items/delegated-rulings-brief.md:45-49` embed one specific Rust and React
  routing proxy ("request proxy", "per-pool", "console", "warm/cold pin", "routing / pricing / upstream") as universal
  definitions.
- `plugins/pipeline/skills/running-simplify-rounds/SKILL.md:60` hardcodes `/usr/bin/git -C <worktree>` while every other
  file uses `git -C <worktree>`, breaking portability and `Bash(git *)` allow rules.
- Several skills (`running-lanes`, `init`, `brainstorming-designs`, `driving-task-loops`, `closing-out-lanes`,
  `folding-review-findings`, `authoring-specs-and-plans`, `conventions.md`) cite unpublished personal dates and counts
  ("on 2026-09-28", "cost eight hours on 2026-09-30", "207 of 207 pre-checks"). Keeping the rationale without opaque
  private dates aligns them with `conventions:writing-prose`.

### Claimed read-only tool set in review seats is not read-only

`plugins/pipeline/seats/README.md:5` describes a read-only tool set, but `plugins/pipeline/seats/run-seat.sh:43-44`
allow-lists `Bash(git:*)`, `Bash(sed:*)`, and `Bash(find:*)`. Each permits mutating commands (`git reset --hard`,
`sed -i`, `find -delete` or `-exec`), so read-only safety relies on prompt obedience alone.

### Self-conformance drift against `conventions` rules

- `plugins/conventions/instructions/conventions.md:215-224` contains a raw `<!-- CODEGRAPH_START -->` block with lines
  up to 356 columns, em-dashes, and contractions, plus about 11 prose semicolons elsewhere in the same file.
- `plugins/conventions/skills/writing-tests/SKILL.md:12,244-253` omits `conventions:writing-prose` from its required
  sub-skills (unlike the other five writing skills) and puts `"A flag for tests is harmless."` out of alphabetical
  order.
- `plugins/pipeline/seats/README.md:44-47` omits code fences around the four example `bash` commands, collapsing them
  into one paragraph in Markdown.
- Lines exceed 120 columns in `plugins/pipeline/skills/running-review-seats/SKILL.md:41,56` and
  `plugins/pipeline/skills/running-codex-reviews/SKILL.md:150`.
- `plugins/pipeline/skills/running-simplify-rounds/SKILL.md:27` lists the four angles out of alphabetical order
  (unlike `plugins/pipeline/skills/running-lanes/SKILL.md:98`).
- `plugins/pipeline/hooks/core/seats.ts:57-66` requires callers to pass a throwaway `base` when `head: 'working-tree'`,
  then ignores it and writes `Base ref: HEAD`.

## 6. Approach, testing, and repository hygiene

- **High-value invariants still enforced only in prose.** Moving three remaining rules into `hooks/core/` would harden
  the pipeline further: refusing concurrent writer dispatches (`implement`, `fix`, `minor-pass`, `wave`) while one is
  `started`, refusing `implement` for a task with incomplete `depends`, and checking `SPEC COMPLETE` or `PLAN COMPLETE`
  before leaving `spec` or `plan`.
- **Unverified `omitClaudeMd` interaction.** `plugins/pipeline/agents/reader.md:7` sets `omitClaudeMd: true`, while
  `plugins/conventions/hooks/register.ts:12-30` injects `conventions.md` even when `instructionFiles` is `[]` (and
  `PromptContextInput` in `claude-code.d.ts` carries neither `agentId` nor `omitClaudeMd`). Unless the engine skips
  `prompt.context` when `omitClaudeMd: true`, `reader` still receives `conventions.md`.
- **Append overhead on long lanes.** `plugins/pipeline/hooks/core/usage.ts:69` logs every main-loop turn to
  `journal.yaml`, and `appendLine` (`plugins/pipeline/hooks/core/records.ts:51-58`) parses the full file with `js-yaml`
  on each append only to detect an empty `[]`. Checking `head.trim() === '[]'` avoids repeated full-file parses.
- **Testing and script gaps.**
  - The three seat shell scripts (`find-launcher.sh`, `make-seat-blocks.sh`, `run-seat.sh`) have no behavioral tests
    (`seats.test.ts` stubs `bash` calls via `world.script`).
  - `scripts/check-references.sh` skips `scripts/smoke*.{sh,md}` and could also verify `mcp__pipeline__*` tool names,
    brief `{{slot}}` names, and `purpose` names.
  - `scripts/typecheck.sh` fails with no argument whenever `.claude-plugin/types/` is absent, even when
    `claude-code.d.ts` exists locally under `/tmp/claude-*/bundled-skills/...`.
- **Dirty working tree with mixed logical changes.** `git status` shows 36 modified files and 2 untracked paths
  (`later/`, `plugins/pipeline/tests/support/preps.ts`) combining at least four separate changes (conventions prose
  rules, multi-lane prep shared spec author, seat matrix redesign, and owner-item collection edits, plus local request
  notes in `later/`). Splitting these into separate commits keeps history aligned with
  `conventions:writing-commit-messages`.

## 7. Suggested priority order

1. **Correctness first:** Scope `failedCheck` by stage or point (`status.ts`, `closes.ts`), prevent `rereview`,
   `implement`, and `review` overwrites (`dispatch.ts`, `reportform.ts`), refuse writes on closed lanes, fix
   `run-seat.sh` trailing-newline handling and session env var unsetting, and increase `started_at` precision to
   seconds or milliseconds.
2. **Locking and state safety:** Guard all `state.yaml` and `open-items.yaml` writers with `withLock`, re-check close
   preconditions inside the lock in `closeLane` and `closeTask`, and run `removeReviewCopies` after the `moveStage`
   commit.
3. **Contract alignment:** Unify single-lane and multi-lane `spec` resume, add `lanes` and `eye` to `status(prep)`,
   align the `presenting-owner-items` drafting agent with pipeline dispatch, and remove host-specific and
   product-specific hardcoding (`administrator@192.168.100.248`, `/usr/bin/git`, proxy/console rules).
4. **Repository hygiene and polish:** Split the 36-file working tree into logical commits, fix `conventions`
   self-conformance drift, and add tests for `seats/*.sh`.
