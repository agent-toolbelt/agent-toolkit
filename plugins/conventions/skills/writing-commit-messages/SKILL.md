---
name: writing-commit-messages
description: Use when you are about to write a git commit message, or rewrite one after an amend, squash, split, rebase, reorder, or any other history rewrite that changes what a commit contains.
---

# Writing commit messages

**REQUIRED SUB-SKILLS:** Use `conventions:writing-prose` and `humanizer:humanizer` before you write the message, and run
the humanizer draft check on the result. Keep every claim the draft made: the skill edits wording and never adds or
drops a fact.

**Repo style.** Before you write the subject, read `git log --oneline -15`. Where the repo's subjects differ from the
defaults below, for example in prefixes or capitalization, follow the repo.

**Subject.** One line, imperative mood, capitalized, no trailing period, ideally under ~50 chars and never over 72. Say
what the commit does ("Retry 429 responses in transport", not "Retried 429s" or "Bug fix"). Use a conventional-commit
prefix (`feat:`, `fix:`, etc.) only when the repo already uses them.

**Body.** Optional. Skip it for trivial or self-evident changes. When the change needs context, add a blank line after
the subject, then explain *why* the change is needed and anything non-obvious about *how*, wrapped at ~72 chars. Do not
narrate the diff line by line, because the diff already shows what changed. A change that breaks compatibility gets a
body that says what breaks. Leave out the attempts and the changes of direction on the way to the commit, because the
message states the behavior that results and the reason for it.

**Planning and attribution.** Check the message against the section "Keep internal planning out of published writing" of
`conventions:writing-prose` and the instruction file `conventions.md` section "Attribution: never mention AI".

- Reference issues in the body or footer (`Closes #123`, `Refs #123`).
- One logical change per commit, kept small and self-contained. Do not bundle unrelated edits. When the working tree
  holds more than one logical change, stage and commit each one separately (`git add <paths>`).
- When several commits will become one PR, write each so the history reads cleanly on its own. Do not rely on the PR
  description to make a commit legible.
- When an operation changes what a commit contains (amend, squash, split, rebase, reorder, or any other history
  rewrite), rewrite its message to match the new content. Never leave a message describing a state the commit no longer
  reflects.

An explicit instruction overrides these rules: if told to squash, amend, split, or use a specific message or format, do
exactly that.
