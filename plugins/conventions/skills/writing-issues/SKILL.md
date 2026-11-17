---
name: writing-issues
description: Use when you are about to open an issue for a bug report or a feature request, or write or edit an issue title or body.
---

# Writing issues

**REQUIRED SUB-SKILLS:** Use `conventions:writing-prose` and `humanizer:humanizer` before you write the title and body,
and run the humanizer draft check on the result. Keep every claim the draft made: the skill edits wording and never adds
or drops a fact.

**REQUIRED SUB-SKILL:** Use `conventions:writing-markdown` for the body, which is Markdown that is no file.

**Before you open one.** Search the open and closed issues for the same problem
(`gh issue list --state all --search "<keywords>"`). When an issue already covers it, tell the user and link it instead
of opening a duplicate.

**Title.** One line, capitalized, no trailing period, ideally under ~70 chars, specific enough to find in a search. For
a bug, state the observed symptom ("Transport hangs on 429 when the retry budget is exhausted", not "Retry bug"). For a
feature, state the capability ("Add per-host retry budgets", not "Improve retries"). Use a conventional-commit prefix
only when the repo already uses them on issues. Otherwise rely on the repo's labels.

**Labels.** Read the repo's labels with `gh label list` and apply the ones that fit with `--label`. Use only labels that
exist.

**Body.** Scale it to the issue. A reproducible one-liner needs no structure. Write natural paragraphs without hard
wraps (see the `conventions:writing-markdown` skill). Give each section a `##` heading, and leave the headings out when
the body is a single short paragraph. Default structure:

- **Summary.** The problem or request in a few sentences. Lead with this. It is the only mandatory part.
- **Reproduction (bugs).** Minimal steps, expected versus actual behavior, and the environment: affected version or
  commit, OS, relevant configuration. Put exact error output in a code block, trimmed to the relevant lines.
- **Motivation (features).** The problem the feature solves or the goal it serves, which answers "why is this needed?".
  Maximum 5 sentences.
- **Proposal (features, optional).** The suggested solution or API, plus alternatives you considered when they shaped
  the proposal. Keep it concise and focused on the core proposal. Add it only when the solution needs discussion, and
  keep it abstract: high-level concepts, no implementation details.
- **Related.** Links to related issues and PRs (`#123`) or to upstream reports by URL. A list of at most 3 items, with
  no prose beyond a 3 to 4 word description in parentheses after each link.

**Planning and attribution.** Check the title and body against the section "Keep internal planning out of published
writing" of `conventions:writing-prose` and the instruction file `conventions.md` section "Attribution: never mention
AI".

One problem or request per issue. If the body needs an "and also", file a second issue and link the two. Report what you
observed, and mark guesses about the cause as guesses. An explicit instruction overrides this: if told to structure the
issue a certain way, do exactly that.
