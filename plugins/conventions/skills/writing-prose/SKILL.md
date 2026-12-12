---
name: writing-prose
description: Use when you are about to write or edit text that another person will read, such as a changelog, a code comment, a commit message, documentation, an error message, an issue or pull request text or a README. The writing skills for one kind of text build on this skill.
---

# Writing prose

These rules hold for each text that another person will read. The skill for one kind of text
(`conventions:writing-comments`, `conventions:writing-commit-messages`, `conventions:writing-issues`,
`conventions:writing-markdown`, `conventions:writing-pull-requests`) adds its own rules on top.

**The reader.** Write each text for a technically capable reader who has the repository and none of the conversation or
of the history of the work. This holds for a comment, a commit message, a docstring, a document, an error message, a
name, a plan, a pull request text, a report and a technical summary. The test for each sentence: when the reader had to
be there to understand it, rewrite it.

## Wording

**REQUIRED SUB-SKILL:** Use `humanizer:humanizer` before you write or edit the text. It catches the AI writing patterns
(not-X-but-Y contrasts, one-line closers, staged openers, forced triads, stock AI words, text that narrates its own
edit) and complements the dash rules below. Before delivering the text, run its draft check, the five tells that survive
a rewrite, and keep every claim the draft made: the skill edits wording and never adds or drops a fact.

Two tells the skill does not list still apply. Name the human actor rather than giving an inanimate thing a human verb:
write "the team fixed it that week" rather than "the complaint becomes a fix". Replace lazy extremes ("every", "always",
"never", "nobody") with the specific case they stand in for.

Avoid em-dashes (`—`) everywhere you write prose - code comments, commit messages, PR titles and descriptions, and
documentation. Prefer to rephrase into separate clauses or sentences. Use a spaced hyphen (` - `) only when natural
prose can't express the same break. The same applies to the en-dash (`–`): use "to" where it reads naturally (e.g.
`lines 1 to 5`), otherwise a plain hyphen (`1-5`).

Avoid the semicolon everywhere you write prose, both as a clause joiner and as a list delimiter. Write two sentences
instead, or join the clauses with a connecting word such as "and", "but", or "so". Separate list items with commas or
move them to a vertical list. Code, code spans, and formats that require a semicolon are exempt.

## Keep internal planning out of published writing

Everything written for others - code, identifiers, commits, PR titles and descriptions, comments, docs - reaches a
reader who was not in the planning session, has no access to our conversation, plan, or task breakdown, and cannot see
anything private or unpublished on my machine. It must stand on its own.

**No ephemeral planning identifiers.** Labels coined during planning, brainstorming, or task breakdown - "WS1",
"workstream 2", "option A", "phase B", "A1", "step 3", and the like - are scaffolding for the conversation, not names
anyone will recognize later. Never let them leak out.

- Use such an abbreviation verbatim only when it is already established in the codebase and grounded in committed
  documentation (an ADR, README, spec, or similar). When you do, reference that source so the reader can follow it.
- If the symbol is not established, do not write it verbatim. Describe the thing itself - what it does and why - instead
  of its planning label.

**No pointers to context the reader cannot reach.** Do not cite plans, decisions, splits, or discussions that exist only
in our chat as if they were something the reader could look up. A cross-reference earns its place only when it points at
something committed or linkable: an issue, a PR, an ADR, a file in the repo. Stating the substance is fine. Citing the
private artifact is not.

- OK: `Left out here to keep the diff reviewable. Tracked in #123.`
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
description or comment, link an issue that captures it, or push or share the artifact so the pointer actually resolves.
Never leave the reader chasing something they have no way to find.

## Use names and references that the reader can resolve

**Explain the concept before its identifier.** Say what a thing means before you use its identifier. An internal
codename, an experiment label, a profile number or a shorthand of the implementation stays out of the vocabulary of the
text. Write the literal identifier after the description, and only where the reader must use it. An identifier that the
codebase has established, which "No ephemeral planning identifiers" above lets stand, gets its meaning stated at the
first reference too.

- BAD: `Profile 7 is the default for batch hosts.`
- OK: `Batch hosts default to the profile with a retry budget of zero (profile 7 in profiles.yaml).`

**Give the role and the durable identifier at the first reference.** The first reference to a thing says what the thing
is for. Where the reader has to find it, the reference also gives the identifier that lasts: an artifact name, a hash, a
manifest, a path, a revision or a schema. The identifier is one that the reader can open, as "No references to private
or unpublished resources" above rules.

**Introduce a thing before you point at it.** "The experiment", "this approach" and "the 10,000-request run" each point
at one exact thing, so the same text introduces that thing first and leaves no doubt which one it is. A count, a date or
a version is an attribute that more than one thing can share, so it does not tell the reader which thing is meant.

- BAD: `The benchmark shows that the retry budget holds.`
- OK: `The retry benchmark (bench/retry_budget.rs) answers 10,000 requests with 429, and the retry budget holds.`

**Name a thing by what it is.** Used as the name of a thing, `current`, `latest`, `new`, `next`, `old`, `Phase 2`,
`pilot` and words like them say where the thing stood in the work on the day of writing, and that position changes while
the text stays. Name the thing by what it is or does. When a document itself defines a label, as a plan does for its
task numbers, use that label inside that document.

- BAD: `The new scheduler drops a job after three failed runs.`
- OK: `The queue scheduler drops a job after three failed runs.`

## Describe the present, not the history

Do not describe what something *is not*, or what it *used to be*, unless that contrast is essential context the reader
needs right now. A text describes its subject as it is now, never the edit that produced it. Mentions of refactoring,
removal, replacement, or "what we used to do" belong in the commit message and the diff.

History has documents of its own. A changelog, release notes, a migration guide and an ADR exist to say what changed and
why, so history is their content. In a README, in reference documentation and in a guide it misleads a reader who never
saw the earlier state. A code comment never holds it (see `conventions:writing-comments`).

When a claim in a README, a reference document or a guide goes stale, replace the claim, because a correction beside it
keeps the old state in the text. An account of the order of events, a rejected attempt and a retrospective belong in a
document whose purpose is history.

Stating a present-tense trade-off with "rather than" or "instead of" is fine, because it explains the current design.

## Attribution and list order

The instruction file `conventions.md` sections "Attribution: never mention AI" and "Lists: alphabetical unless
semantically ordered" apply to each text this skill covers.
