# Template: the index brief

One agent writes the index after the last part has landed. Write the text below into the folder of the prep as
`index-brief.md` with every `<placeholder>` filled.

## Before you fill it

1. Check that every part file ends with REPORT COMPLETE, and give the files' line count in the brief.
2. Write the section "What changed after the parts were written" from `notes/status.md` and `rulings.yaml` of the prep:
   every item or task that left the batch, every item the owner added to the register and every question the owner
   settled since the first dispatch. An item the owner added takes ids under a letter that no part uses.
3. Name the themes only as examples. The index agent draws the themes from the parts.

## The brief

```
# Index brief: one index over the <N> parts of <the batch>

You merge and count, and rule nothing. <N> collectors wrote `requirements-<first letter>.md` to
`requirements-<last letter>.md` in `notes/` beside this file (<count> lines in all), each with the sections 1 The items,
2 Closed, assigned or out, 3 Candidate tasks, 4 Questions and 5 The inventory. Read `collector-common.md` first for the
batch, the lanes, the ids and the marks of a question. Then read the part files whole, one after the other. Read-only
everywhere but your one output file, `<prep>/notes/requirements.md`. Never `cd`, run no build, test, process or network
call, and start no subagent. You need no read of the code: the index restates what the parts measured.

The owner plans the batch's scope from this index, so it must let a reader see the whole batch on a few screens and find
each row's source in one step.

## What changed after the parts were written

<One paragraph per change: an item or a task that left the batch and where it went, an item the owner added to the
register (read it whole) with the ids it takes, a question the owner settled. Or the one sentence "Nothing changed.">

## The sections of the index

1. The counts. One table: per part, the items by lane, the candidate tasks by lane, the rows of section 2, and the
   questions by mark (code-only, product by group, and the routing mark). A total row. Count from the files, and say
   where a part's own totals differ from your count.
2. The work by theme. Group every item of every part into themes that a reader of the product would name, between ten
   and twenty of them, for example <three or four themes>. Per theme one table row: the theme, its items (ids), its
   candidate tasks (ids), its lane or lanes, the count of its questions by mark, and what it needs before a task (a
   brainstorm, a capture, a data pass, a measurement, mocks), taken from the parts' inventories. Under the table, two or
   three sentences per theme that say what the work is, in plain words.
3. The candidate tasks, one table per lane, every task of every part in theme order: the id, the title, its items, a
   size (small for a change inside one function or file with at most one test, medium for one module or several files,
   large for a change across modules or one that needs mocks, a migration or a wire change), the questions it waits on,
   and the overlap as the part gives it. Where two tasks of different parts change one site or one mechanism, say so in
   both rows and name the task that should carry both.
4. The same thing reached twice. Every pair or group of items from different parts that name one site, one symbol or one
   mechanism, with the ids, the site and a one-line proposal: fold into one item, or keep apart and say why.
5. The question register. One table row per question, all parts, sorted for the walk: first the questions with the
   routing mark (entry, then visible, then as built), then the other product questions in the same group order, then the
   code-only ones. Columns: a running number, the id, the item, the question in at most twenty words, the default or
   first reading in at most twelve words, the marks. Use the parts' own marks and never change one. Where you believe a
   mark is wrong, say so in a note under the table and leave the mark.
6. The items with no question: every item that a standing ruling or an earlier ruling settles, as a list of ids per
   theme with the ruling in a few words.
7. What stays out: one short table that points at each part's section 2 and at the tables and registers a part added,
   with the row counts. Copy no row.

## The form

Create the file within your first three turns with the title and the seven section headings. Append each section with
its own call when it is complete, under 300 lines per call. End the file with a last line that reads exactly REPORT
COMPLETE. Hard-wrap every line at 120 columns (table rows and paths exempt). Write no em-dash or en-dash and no
semicolon between sentences, and say nothing about who or what wrote the text. Keep every id as its part wrote it.

At the end, hand in your report with `mcp__pipeline__report_submit`: the status as `status`, and as `text`, under 10
lines, the path, the totals of section 1, the number of themes, the number of pairs in section 4, and the three themes
with the most questions for the owner. The report lands in `<prep>/notes/` as `index-<n>.md`, a file of its own beside
your output file.
```
