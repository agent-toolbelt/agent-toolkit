---
name: writing-markdown
description: Use when you are about to write or edit Markdown, as a file on disk (documentation, a README, a spec, a plan, a skill) or as text that is no file (a pull request description, an issue body, review text).
---

# Writing Markdown

**REQUIRED SUB-SKILLS:** Use `conventions:writing-prose` and `humanizer:humanizer` before you write the text, and run
the humanizer draft check on the result. Keep every claim the draft made: the skill edits wording and never adds or
drops a fact.

**Lists.** Bullet and numbered lists are for short, scannable items. When an entry runs to multiple sentences or a long
paragraph, the list loses its scannability and becomes difficult to read. In that case prefer sub-headings, or a bold
lead-in label followed by prose (as in this skill), so each point has room to breathe. Such a label carries the point,
so the humanizer rule against decorative bold labels leaves it alone. Reserve lists for genuinely terse, parallel items.
Order the items as the instruction file `conventions.md` section "Lists: alphabetical unless semantically ordered" says.

**Line length.** Hard-wrap Markdown files at 120 columns: fill each line up to that width before breaking, and never
wrap at a narrower width like 72 or 80. This governs Markdown written to disk - docs, READMEs, and similar files. Do not
hard-wrap Markdown that is not a file, such as PR descriptions, issue and review text, or chat replies. Write natural
paragraphs there. Commit messages keep their own ~72-column wrap (see the `conventions:writing-commit-messages` skill).

**Documentation.** Documentation legitimately describes what a feature does, so keep normal descriptive prose. Still
drop redundant restatement, and drop out-of-the-blue negative or historical asides as `conventions:writing-prose` rules
them. State the status of a feature explicitly, in the status words of the project where it defines some. Give evidence
as conditions, measurement, result and conclusion, and leave out the story of how the work went.

**Planning and attribution.** Check the text against the section "Keep internal planning out of published writing" of
`conventions:writing-prose` and the instruction file `conventions.md` section "Attribution: never mention AI".
