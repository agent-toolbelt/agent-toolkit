---
name: writing-comments
description: Use when you are about to write or edit a code comment, when you review the comments of a change, or when an edit to code leaves a comment beside it that may no longer hold.
---

# Writing comments

Comments must earn their place. The code already shows *what* it does. A comment exists to capture *why* - the intent,
rationale, trade-off, or non-obvious constraint that the code itself cannot convey.

**REQUIRED SUB-SKILLS:** Use `conventions:writing-prose` and `humanizer:humanizer` before you write the comment, and run
the humanizer draft check on the result. Keep every claim the draft made: the skill edits wording and never adds or
drops a fact.

**Planning and attribution.** Check each comment against the section "Keep internal planning out of published writing"
of `conventions:writing-prose` and the instruction file `conventions.md` section "Attribution: never mention AI".

## Write a comment only when it adds WHY

Good reasons to keep or add a comment:

- Intent or rationale behind a non-obvious choice.
- A trade-off being made, or an alternative that was rejected for a concrete reason that still matters now.
- A security / trust-boundary invariant the reader must not break.
- A non-obvious ordering, timing, or dependency requirement.
- A workaround for an external bug or limitation (link it where possible).
- A gotcha that will bite the next reader.
- Decoding a genuinely unreadable literal (unicode escapes, ANSI/OSC codes).

## Keep comments short and precise

Once a comment earns its place, make it the shortest text that still carries the essential context. State the rationale
and stop - no filler, no preamble, no restating the surrounding code. Brevity is not omission: keep the constraint,
trade-off, or gotcha that makes the comment worth having, and cut everything else.

## Do not write WHAT comments

Delete comments that merely narrate the code. If the line below it already says it, the comment is noise.

```sh
# BAD - restates the code
# Make python3 resolve to the last requested version.
ln -sf "$def" /usr/local/bin/python3
```

## Do not write out-of-the-blue negative or historical asides

Do not describe what something *is not*, or what it *used to be*, unless that contrast is essential context the reader
needs right now. These creep in when code changes and the comment keeps narrating the old state.
`conventions:writing-prose` lets history stand in the documents whose purpose is history, and a code comment is never
one of them.

- BAD: `# download the binary (not from a local source)` - it was local in a past iteration, and nobody reading the
  current code needs that.
- BAD: `// formerly a separate control container`

Note that stating a present-tense trade-off with "rather than" / "instead of" is fine, because it explains the current
design:

- OK: `// Serialized so concurrent requests queue rather than fight over the TTY.`

## Never narrate the change itself

A comment describes the code as it is now - never the edit that produced it. Mentions of refactoring, removal,
replacement, or "what we used to do" belong in the commit message and the diff, not the source. These get written
*during* an edit and then mislead every later reader.

- BAD: `# removed the old XYZ fallback in this refactor`
- BAD: `// now that bar() handles this, we no longer call foo()`

If a comment only makes sense to someone who saw the previous version, cut it.

## Trim mixed comments

When a comment is part WHY and part WHAT, keep only the WHY.

## Say what a TODO waits for

A TODO names the condition that is missing and the criterion for its removal, so that a later reader can tell when it is
done.

- BAD: `// TODO: handle retries properly`
- OK: `// TODO: remove this fixed 2 s delay when the transport exposes Retry-After (#123).`

## Keep functional directives

Lines that are not prose are not comments in this sense - never remove them: shebangs, `# shellcheck ...`,
`# hadolint ...`, `//go:...`, `pipefail` pragmas, license headers, and similar tooling directives.
