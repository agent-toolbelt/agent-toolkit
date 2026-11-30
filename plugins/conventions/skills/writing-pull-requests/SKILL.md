---
name: writing-pull-requests
description: Use when you are about to open a pull request, write or update its title or description, open it as a draft, or bring the description of an open PR back in sync with the change.
---

# Writing pull requests

**REQUIRED SUB-SKILLS:** Use `conventions:writing-prose` and `humanizer:humanizer` before you write the title and
description, and run the humanizer draft check on the result. Keep every claim the draft made: the skill edits wording
and never adds or drops a fact.

**REQUIRED SUB-SKILL:** Use `conventions:writing-markdown` for the description, which is Markdown that is no file.

**Title.** One line, imperative mood, capitalized, no trailing period, ideally under ~70 chars. State the change, not
the activity ("Fix transport retry on 429", not "Fixes for retry"). Use a conventional-commit prefix (`feat:`, `fix:`,
`docs:`, `refactor:`, `test:`, `chore:`) only when the repo already uses them. When the repo squash-merges, the title
becomes the commit subject and must also follow the subject rules of `conventions:writing-commit-messages`. The repo
squash-merges when squash is the only method that
`gh repo view --json mergeCommitAllowed,rebaseMergeAllowed,squashMergeAllowed` allows, or when its merged PRs landed as
single commits.

**Description.** Scale it to the change. Do not pad a small PR. Describe the change as it stands, and leave out the
attempts and the changes of direction on the way to it. Write natural paragraphs without hard wraps (see the
`conventions:writing-markdown` skill). Give each section a `##` heading, and leave the heading out when the description
is a Summary alone. Default structure:

- **Summary.** What the PR does. Lead with this. It is mandatory. Maximum 5 sentences. When the change breaks
  compatibility, one of them says what breaks.
- **Intention.** Why the change is needed: the problem it solves, the motivation, or the goal it serves. Answers "why is
  this needed?" rather than restating what changed. Mandatory, except for a bug fix whose reason is self-evident.
  Maximum 5 sentences.
- **Related.** Links to issues (`Closes #123`, `Fixes #123`) or to related PRs. A list of at most 3 items, with no prose
  beyond a 3 to 4 word description in parentheses after each link.

**Stacked PRs.** When the PR builds on the branch of another open PR, set that branch as the base (`--base`), describe
only the diff against it, and name the lower PR in Related ("Depends on #123").

**Planning and attribution.** Check the title and description against the section "Keep internal planning out of
published writing" of `conventions:writing-prose` and the instruction file `conventions.md` section "Attribution: never
mention AI".

Keep PRs focused: one logical change per PR, and if the description needs an "and also", consider splitting. Open as a
draft by default. An explicit instruction overrides this: if told to combine changes, structure the PR a certain way, or
open it ready for review, do exactly that.

When iterating on an open PR, keep the description in sync with the current state of the change. A stale description is
worse than none.
