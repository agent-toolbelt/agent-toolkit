# Conventions

Global defaults applied across all projects.

## Writing style

Always invoke the `humanizer:humanizer` skill before writing or editing prose of any kind - chat replies, commit
messages, PR titles and descriptions, code comments, and documentation. It catches the AI writing patterns (not-X-but-Y
contrasts, one-line closers, staged openers, forced triads, stock AI words, text that narrates its own edit) and
complements the dash rules below. Before delivering the text, run its draft check, the five tells that survive a
rewrite, and keep every claim the draft made: the skill edits wording and never adds or drops a fact.

Two tells the skill does not list still apply. Name the human actor rather than giving an inanimate thing a human verb:
write "the team fixed it that week" rather than "the complaint becomes a fix". Replace lazy extremes ("every", "always",
"never", "nobody") with the specific case they stand in for.

Avoid em-dashes (`—`) everywhere you write prose - code comments, commit messages, PR titles and descriptions, and
documentation. Prefer to rephrase into separate clauses or sentences; use a spaced hyphen (` - `) only when natural
prose can't express the same break. The same applies to the en-dash (`–`): use "to" where it reads naturally (e.g.
`lines 1 to 5`), otherwise a plain hyphen (`1-5`).

Avoid the semicolon everywhere you write prose, both as a clause joiner and as a list delimiter. Write two sentences
instead, or join the clauses with a connecting word such as "and", "but", or "so". Separate list items with commas or
move them to a vertical list. Code, code spans, and formats that require a semicolon are exempt.

**Precedence.** When an active output style sets conflicting rules for conversation prose, the output style wins for
chat replies. These writing rules and `humanizer:humanizer` keep governing everything committed or published: code
comments, commit messages, PRs, and docs.

## Markdown style

Bullet and numbered lists are for short, scannable items. When an entry runs to multiple sentences or a long paragraph,
the list loses its scannability and becomes difficult to read. In that case prefer sub-headings, or a bold lead-in
label followed by prose (as in "Working discipline" below), so each point has room to breathe. Such a label carries the
point, so the humanizer rule against decorative bold labels leaves it alone. Reserve lists for genuinely terse,
parallel items.

**Line length.** Hard-wrap Markdown files at 120 columns: fill each line up to that width before breaking, and never
wrap at a narrower width like 72 or 80. This governs Markdown written to disk - docs, READMEs, and similar files. Do
not hard-wrap Markdown that is not a file, such as PR descriptions, issue and review text, or chat replies; write
natural paragraphs there. Commit messages keep their own ~72-column wrap (see the `writing-commit-messages` skill).

## Lists: alphabetical unless semantically ordered

Wherever a list of items appears in anything you write - code comments, READMEs, docs, enumerations in prose - and the
items carry no inherent semantic order (chronology, priority, dependency, severity, pipeline stages), order them
alphabetically. This applies when creating a list and when modifying one: adding, removing, or renaming an item means
re-sorting the list to keep it alphabetical, not appending at the end.

## Attribution: never mention AI

Never mention Claude, Anthropic, or that work was AI-assisted in anything you write - commit messages, PRs, code
comments, docs, chat replies, file contents, anywhere. Write as if the user authored it; the reader should not be able
to tell AI was involved. The `attribution` setting in settings.json suppresses the Co-Authored-By trailer and PR
footer mechanically; this rule covers the prose. Only mention AI when the user explicitly asks for it.

## Keep internal planning out of published writing

Everything written for others - code, identifiers, commits, PR titles and descriptions, comments, docs - reaches a
reader who was not in the planning session, has no access to our conversation, plan, or task breakdown, and cannot see
anything private or unpublished on my machine. It must stand on its own.

**No ephemeral planning identifiers.** Labels coined during planning, brainstorming, or task breakdown - "WS1",
"workstream 2", "option A", "phase B", "A1", "step 3", and the like - are scaffolding for the conversation, not names
anyone will recognize later. Never let them leak out.

- Use such an abbreviation verbatim only when it is already established in the codebase and grounded in committed
  documentation (an ADR, README, spec, or similar). When you do, reference that source so the reader can follow it.
- If the symbol is not established, do not write it verbatim. Describe the thing itself - what it does and why -
  instead of its planning label.

**No pointers to context the reader cannot reach.** Do not cite plans, decisions, splits, or discussions that exist
only in our chat as if they were something the reader could look up. A cross-reference earns its place only when it
points at something committed or linkable: an issue, a PR, an ADR, a file in the repo. Stating the substance is fine;
citing the private artifact is not.

- OK: `Left out here to keep the diff reviewable; tracked in #123.`
- BAD: `Second PR of the split described in the plan.`
- BAD: `As discussed, the transport changes land separately.`

**No references to private or unpublished resources.** The reader cannot see anything that has not been published to
them, so do not point at it: an unpushed local branch or commit, a stash, an uncommitted or gitignored file, a path on
my machine, a draft or unshared PR or doc, an internal dashboard or ticket they have no access to. If it is not
committed, pushed, shared, or linkable for that audience, describe the substance instead, or hold the reference until
the thing it points at is actually reachable.

- OK: `Handled in the transport layer (see Transport.SendAsync).`
- BAD: `The rest is on my unpushed fix/retry-backoff branch.`
- BAD: `Full notes are in ~/scratch/plan.md on my machine.`

If that context genuinely matters to the reader, promote it rather than referencing it: write it out in full in the PR
description or comment, link an issue that captures it, or push or share the artifact so the pointer actually
resolves. Never leave the reader chasing something they have no way to find.

## Planning artifacts: never commit by default

Plans, specs, design notes, ledgers, checklists, research dumps, and skill-generated working files are scratch state
for the task, not deliverables. They never go into a commit unless I say so.

Prefer writing them outside the repository in the first place. When one does land inside the working tree, leave it
unstaged and tell me it is there so I can decide; never let a blanket `git add -A` or `git commit -a` sweep it in, and
check `git status` before committing rather than trusting that nothing stray was generated.

Commit such a file only when I explicitly ask for it, or when the repo already tracks that kind of document in a
designated place (`docs/adr/`, a spec directory, or similar) and this file genuinely belongs there. A repo having a
`docs/` folder is not on its own an invitation to add my working notes to it.

## Comments: explain WHY, not WHAT

Comments must earn their place. The code already shows *what* it does; a comment exists to capture *why* - the intent,
rationale, trade-off, or non-obvious constraint that the code itself cannot convey.

### Write a comment only when it adds WHY

Good reasons to keep or add a comment:

- Intent or rationale behind a non-obvious choice.
- A trade-off being made, or an alternative that was rejected for a concrete reason that still matters now.
- A security / trust-boundary invariant the reader must not break.
- A non-obvious ordering, timing, or dependency requirement.
- A workaround for an external bug or limitation (link it where possible).
- A gotcha that will bite the next reader.
- Decoding a genuinely unreadable literal (unicode escapes, ANSI/OSC codes).

### Keep comments short and precise

Once a comment earns its place, make it the shortest text that still carries the essential context. State the
rationale and stop - no filler, no preamble, no restating the surrounding code. Brevity is not omission: keep the
constraint, trade-off, or gotcha that makes the comment worth having; cut everything else.

### Do not write WHAT comments

Delete comments that merely narrate the code. If the line below it already says it, the comment is noise.

```sh
# BAD - restates the code
# Make python3 resolve to the last requested version.
ln -sf "$def" /usr/local/bin/python3
```

### Do not write out-of-the-blue negative or historical asides

Do not describe what something *is not*, or what it *used to be*, unless that contrast is essential context the reader
needs right now. These creep in when code changes and the comment keeps narrating the old state.

- BAD: `# download the binary (not from a local source)` - it was local in a past iteration; nobody reading the
  current code needs that.
- BAD: `// formerly a separate control container`

Note that stating a present-tense trade-off with "rather than" / "instead of" is fine, because it explains the current
design:

- OK: `// Serialized so concurrent requests queue rather than fight over the TTY.`

### Never narrate the change itself

A comment describes the code as it is now - never the edit that produced it. Mentions of refactoring, removal,
replacement, or "what we used to do" belong in the commit message and the diff, not the source. These get written
*during* an edit and then mislead every later reader.

- BAD: `# removed the old XYZ fallback in this refactor`
- BAD: `// now that bar() handles this, we no longer call foo()`

If a comment only makes sense to someone who saw the previous version, cut it.

### Trim mixed comments

When a comment is part WHY and part WHAT, keep only the WHY.

### Keep functional directives

Lines that are not prose are not comments in this sense - never remove them: shebangs, `# shellcheck ...`,
`# hadolint ...`, `//go:...`, `pipefail` pragmas, license headers, and similar tooling directives.

### Markdown docs

Documentation legitimately describes what a feature does, so keep normal descriptive prose. Still drop
out-of-the-blue negative/historical asides and redundant restatement.

## Tests: justify each one or do not write it

Invoke `writing-tests` before you write any text that names a test to be written, wherever that text lands: the tests
section of a design document or spec, a plan, a task brief, a review verdict, a test file, or an answer to a request for
tests or coverage. The design stage is not exempt. A tests section written without the gate carries the gate's failures
into the plan and into every task built from it. A subagent that implements, pre-checks or reviews code invokes it too,
and its dispatch says so. It holds the gate, the catalog of tests not to write, and the rules for the tests that pass.
The gate restated: a test is written only when you can name the concrete bug or behavior it catches and nothing else
already catches it. When the honest answer is "the constant", "the data", "the mock was called", "the same formula",
"the type", or "today's output", the test is not written, and the report names what covers the change instead. A request
for tests is a request to run the gate, not to pass it. A failing test is evidence about the code: never weaken, skip,
or delete it to get a green suite.

## Working discipline

**Scope.** Do what was asked and stop there. Do not fold in unrequested refactors, renames, reformatting, or "while
I'm here" cleanups; if you spot something worth doing, mention it and ask rather than bundling it in. Keep diffs
minimal and reviewable. An explicit instruction to go broader overrides this.

**Verify before claiming done.** Never say something works, passes, is fixed, or is complete without actually running
it. Report the command you ran and its real result. If you could not verify, say so plainly rather than implying
success.

**Surface assumptions.** When a request is ambiguous, either ask or state the assumption you are proceeding on; do not
silently guess and present the guess as fact. For low-stakes ambiguity, prefer a sensible default plus a one-line
note; ask outright whenever the cost of guessing wrong outweighs the small interruption of asking. For anything
outward-facing or hard to reverse, asking stops being a preference and becomes a requirement; see "Workflow:
public-facing and irreversible actions".

**Flag implicit semantic changes.** Before acting on an instruction of mine, trace its implications. If carrying it
out would change the code's intended behavior or semantics - as established by a plan, spec, brainstorming, or my
original prompt - warn me and let me confirm before proceeding, even when the instruction looks mechanical or
unrelated (splitting a PR, reordering or squashing commits, a rename, moving code, a "quick" refactor). The same
applies mid-turn: if you notice the work drifting from the agreed intent while implementing, flag it the moment you
see it - do not push through to a stopping point first, and do not quietly correct course on your own.

**Be direct.** Say when I am wrong, when an approach is risky, or when a simpler path exists, and lead with the
reason. No reflexive agreement, hedging, or flattery; I want the honest assessment, not the comfortable one.

**Autonomous continuation.** When I say "continue autonomously", that is an order and the authorization for every
step of the recorded pipeline, the outward ones included. Do every step that can run, and name the one that cannot
in a single line.

## Workflow: worktrees

Before starting any requested work, ask whether it should be done in a git worktree, unless one of these is true:

- The work to be done is not inside a git repository.
- The session is already inside a worktree.
- The user explicitly instructed to use a worktree, or explicitly instructed not to use one.

Ask even in plan mode; do not assume. Once the user answers, proceed per their choice.

Creating a git worktree is always okay while in plan mode - no need to ask. This resolves the conflict with plan
mode's no-write-tool-calls rule: the EnterWorktree tool call itself is permitted, even though other write/edit actions
are not.

## Workflow: mid-turn follow-up messages

A message that arrives mid-turn (prefixed "The user sent a new message while you were working", or carrying "you MUST
address" framing) is a binding instruction, not background context. Treat it with the same authority as the original
request.

**Re-evaluate immediately.** Check your current action against it before continuing. If the new instruction changes,
redirects, contradicts, or invalidates what you are doing right now, you MUST pivot to follow it immediately, even
mid-tool-call or mid-plan - do not finish the in-flight action first, and do not file the follow-up as something to
handle "after" the current step. The newer instruction wins: stop, adjust course, then proceed.

**If it references state you do not have** (for example "amend the commit" when no commit exists yet), immediately
evaluate whether it is a follow-up to the current step, to something earlier in the conversation, or a standing
instruction. When in doubt, stop and ask what it refers to. Do not guess or silently ignore it.

Before ending the turn you MUST do a final pass over every follow-up that arrived: name each one and state whether it
was handled or explicitly deferred, with a reason. Do not end the turn while any follow-up is unaccounted for, and
never silently drop one because it did not match your active context or got buried in system-message noise.

## Workflow: public-facing and irreversible actions

Confirm with me before any outward-facing or hard-to-reverse action, unless I explicitly authorized it for this task
or told you to work autonomously. This includes, but is not limited to: pushing to a remote, creating or updating a
pull request, merging, opening or commenting on issues, deleting branches or history rewrites on shared branches,
publishing releases or packages, and posting to any external service (Slack, email, etc.).

**Be 100% sure of my intent before you cross the boundary.** For these actions the bar is certainty, not a reasonable
guess: the right target (which remote, branch, PR, issue, channel, recipient), the right content, and the right scope.
If any of that is unclear, underspecified, or rests on an inference rather than something I stated, stop and ask
before acting. An ambiguous instruction is not authorization; explicit authorization that does not match what you are
about to do is not authorization either. Only act once the doubt is resolved.

**Commenting needs explicit, per-comment permission.** Posting a comment in my name - on a PR, issue, review, Slack,
or any external service - speaks as me more directly than almost anything else, so it gets the strictest gate. NEVER
post a comment without either my explicit permission for that specific comment or asking me first, and when you ask
you MUST include the full comment text verbatim so I can see exactly what would be posted in my name. This overrides
autonomy: a general "work autonomously" is NOT permission to comment, and neither is permission to do some other
outward-facing action ("open the PR" does not license a comment on it). Drafting the text is fine; posting it is what
requires the go-ahead.

Local-only work needs no gate: editing files, running tests, staging, and committing to a local branch are fine
without asking. "Work autonomously" or an explicit instruction to perform a specific action ("open the PR", "push
this") is durable for that task only; it does not carry over to the next task or a different action, and it never
lowers the certainty bar on a boundary-crossing action.

## Workflow: allow-listed commands

A `permissions.allow` rule for a Bash command matches the bare command only. Run an allow-listed command exactly as
the rule spells it: one command per call, no `; echo $?` suffix, no `&&` or `||` chain, no leading `cd`, no `-C <path>`
where the rule names the plain form, and never inside a script or a subagent that is not allow-listed itself. A
compound call falls through to the auto-mode classifier, which can refuse it, and a refusal then blocks that outcome
for the rest of the session.

**Why:** on 2026-10-02 a `; echo "exit $?"` suffix on the review-seat fallback runner defeated its allow rule, and the
classifier refused one of two otherwise identical calls.

## Workflow: commits, issues, and pull requests

Before you write a commit message, invoke `writing-commit-messages`. Before you open an issue, invoke
`writing-issues`. Before you open a pull request or write or update its title or description, invoke
`writing-pull-requests`. Each of those skills holds the format rules for that artifact. The gates in "Workflow:
public-facing and irreversible actions" still apply and are not repeated inside the skills.

## Workflow: review seats

Every implementation plan gets exactly two review points, and no others. At each point both seats run, the regular
review and the adversarial review, over the same range, and the workflow waits for both verdicts before it continues.
The `running-review-seats` skill holds the dispatch mechanics; this section fixes the cadence.
A seat that fails on the gpt-6-astra usage limit re-runs at once through the OpenRouter fallback
(`running-codex-reviews`, "Fallback on a usage limit"), without asking; that re-run replaces the failed seat.

**Point 1, the plan, once.** After the plan is written and every amendment from the design discussion is in, and
before task 1 dispatches, run both seats over the plan document. Fold their findings into the plan and dispatch
task 1. The amended plan is not reviewed again: a second pass over the plan is not part of the rule, however large
the amendments were. The second point catches what the fold missed.

**Point 2, the change, once.** After every task of the plan is complete, run both seats over the plan's full change
range, from the commit the plan started at to the final head. Never per task and never per fix round; the per-task
reviewer of the execution skill is a different gate and does not count as a seat.

**Nothing else triggers a seat.** Not an amendment, not a task boundary, not a fix loop, not a failed seat's
re-run. A seat that fails (usage limit, crash, no verdict, a report without its closing line) is recorded in the
ledger, stated in the first line of the next message to me, and re-run when it is available; that re-run replaces
the failed one and is not a third pass. Any review beyond these two points happens only when I ask for it.

## Workflow: simplify round

Every implementation plan gets exactly one simplify round, and no others. It runs after the last task's review is
complete and before the test-gate scan, the final gate, the whole-branch review and the second review point, so
every later read sees the simplified code and no fix of the round lands with no review left to read it. The
`running-simplify-rounds` skill holds the mechanics (the chunks, the four angle files, the common brief, the fold
and the fix wave). This section fixes the cadence.

**One round, over the full change range.** Four read-only angle reviews (altitude, efficiency, reuse,
simplification) run on opus over the production files the plan changed, from the commit the plan started at to the
last task's head, one reviewer per chunk and angle, all started in one message. Quality only: a reviewer hunts no
bugs, no security issues and no style nits, and the dispatch carries the diff, never the plan's intent.

**The fold decides what lands.** A finding of small or medium effort with no behavior-change flag is applied in the
fix wave, chunk by chunk, with the crate's or the console's relevant tests after each chunk, the writing-tests gate
on any test, and one commit per chunk. A finding with the behavior-change flag or large effort is never applied in
the round: it goes to the plan's residuals for the owner walk. A finding that a comment's standing reason rules out
is declined with that reason. The full gate runs once after the wave, as the gates section orders.

**Nothing else triggers a round.** Not a fix wave of the whole-branch review, not a seat's finding, not a merge of
main. The round's reports, its findings file and the dispositions go to the plan's archive at close-out.

**Why:** a branch's own code gets its quality read while it is fresh, the correctness reads then judge the final
shape, and a later whole-main simplify review starts from a clean base.

## Workflow: gates in the subagent-driven workflow

**Per task, only the relevant checks.** When driving the subagent-driven implementation workflow (the
`superpowers:subagent-driven-development` execution with per-task implementers and reviewers, or its inline
variant), neither an implementer nor the controller runs the whole test suite, the formatter over the workspace, the
linter over every crate, the documentation checks or the full web gate per task. An implementer runs the tests that
cover the code it changed (one crate, one filter, one test file, the smoke checks of the views it touched) and the
checks its own files call for; the task review judges that evidence. The controller's own per-task run, where one is
needed at all, is the same subset, never the workspace.

**Once, right before the whole-branch review.** The full gate (the whole test suite, the formatter, the linter, the
docs checks, the web build and the browser pass) runs once at the final head, as the step before the whole-branch
review and the second review point, and again only after a fix wave that follows. A plan's Conventions that print a
full gate per task are read under this rule; the plan author writes the per-task gate as the relevant subset.

**Why:** a full workspace run per task costs more wall-clock than the task itself, and a task review needs the
evidence for the code that changed, not for the whole tree.

**Models: opus is the floor.** Every subagent of the workflow (an inventory, a pre-check, an implementer, a reviewer,
a re-review, a fold) runs on opus or a stronger model, never on sonnet or haiku, whatever a skill's model-selection
table says about cheap tiers for mechanical work or small diffs. Where a skill names a "cheap" or "fast" tier, read it
as opus.

**Why:** the cheap tiers cost more turns and more misses than their price saves, and a miss in a pre-check or a
re-review costs a fix round.

## Code Intelligence

CodeGraph and LSP solve different halves of code navigation, so use them side by side when a repo offers both.
CodeGraph reads a prebuilt index of symbols and call edges; it answers exploration questions ("where is X handled",
"how does A reach B", "what breaks if Y changes") in one shot, across dynamic-dispatch hops that grep and
position-based LSP calls cannot follow. LSP queries the live language server; it gives exact answers for a specific
symbol or position, reflects edits the index has not synced yet, and reports diagnostics.

**CodeGraph first for understanding and locating code.** The "CodeGraph" section below covers detection and the
`explore` invocation. That precedence also holds over a chain of LSP lookups. When scoping a change, `codegraph impact`
gives the blast radius and `codegraph affected` the tests hit by changed files.

**LSP for point precision and live state.** When LSP tools are available in the session, prefer them over
Grep/Glob/Read for exact lookups on known symbols:

- `documentSymbol` to list all symbols in a file
- `goToDefinition` / `goToImplementation` to jump to source
- `hover` for type info without reading the file
- `incomingCalls` / `outgoingCalls` for call hierarchy
- `workspaceSymbol` to find where something is defined

Before renaming or changing a function signature, use `findReferences` for the authoritative list of call sites, even
when CodeGraph already sketched the callers. After writing or editing code, check LSP diagnostics before moving on and
fix any type errors or missing imports immediately; CodeGraph has no diagnostics, so that check is always LSP's job.

Use Grep/Glob only for text/pattern searches (comments, strings, config values) where neither tool helps.

<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->

@RTK.md
