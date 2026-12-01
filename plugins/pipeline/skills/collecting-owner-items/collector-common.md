# Template: the common collector brief

Every collector reads this brief first and its own part brief second. Write the text below into the folder of the prep
as `collector-common.md`, with every `<placeholder>` filled, before the first part is dispatched.

## Before you fill it

1. Read the head of the code checkout once and write it into the brief. Every part measures that head and names it.
2. Give the git command in the form that takes the checkout's path as an argument. A collector that changes directory
   first runs every later command somewhere else.
3. List the parts with one line each, so a collector knows which rows belong to another part.
4. Gather the rulings that stand: the owner's standing rules and the rulings of earlier batches that close a class of
   question. Name `rulings.yaml` of the prep before, which holds the last batch's rulings and which every collector
   searches before it writes a question.
5. Name the records that other sessions add to while the collectors read. Add nothing to them yourself during the
   collection, or tell the part what moved.
6. Name each branch in flight that lands before or beside the batch, with the command that lists its files. Where no
   such branch exists, leave out the overlap column and its two sentences.
7. Give each lane one capital letter as its task prefix.

## The brief

```
# Collector brief, the common part: <the batch>

You collect and measure, and change nothing. <N> collectors run at the same time. Each reads this file first and then
its own part, `collector-<letter>.md` beside it, which names its sources and its output file.

## The ground

- The product repository `<path>`, which holds the records: read-only outside your one output file. Every relative path
  in these briefs is a path in it.
- The code checkout `<path>`, branch `<branch>` at `<head>`: read-only. Name the head you measure. Run git as `<the git
  command with the checkout's path as an argument>`, with one read-only command per call. Never `cd`: a changed
  directory moves where every later command runs. Start no worktree tool, no build, no test, no process and no network
  call. `<the code intelligence command>` prints a symbol's source with its callers.
- <Each other checkout, worktree or branch a part may read, with its head and who works in it>: read-only, and name the
  head where you cite it.

Start no subagent.

## The batch

The owner's words of <date>: "<the words as typed>". <What the batch collects, in two or three sentences.>

The batch lands through <the lanes, each with its name and the files it owns>. An item with a half in each lane names
the seam between them.

The parts:

- <letter>: <its sources in one line>.

A row that belongs to another part takes one line in your section 2 with that part's letter, and no item.

## Rulings that stand

No question asks one of these again, and an item that one of them settles is a task with no question:

- Production code that only tests reach is removed with the tests that read it. Such a row is a removal task with no
  question.
- <Each other standing ruling in one line, with its date.>

`<rulings.yaml of the prep before>` holds every ruling of the last batch. Before you write a question, search that file
for the question's site or symbol. Where a ruling answers it, the row goes to section 2 with the ruling's place.

## Citing a record

Other sessions add to <the records that grow> while you work, so their line numbers move. Cite an entry by its heading
and its date, and add a line number only as a hint. Before you finish, read the tail of each of those records again and
take what is new.

## An item

An item is one thing a task can change, or one question the owner can answer. Its heading reads `### M<letter><n> <the
item as a noun phrase>`, numbered from 1 within your part, and it carries four lines:

- Source: the record and its row, by path and heading or by row id.
- Lane: <the lane names>, or both with the seam named.
- Ruling: the owner's or the controller's ruling in one or two sentences, quoted where the record quotes it, or "no
  ruling".
- Today: what the code does at the head you name, cited as `path:line`.

Check every row of your sources against the tree at `<head>` before you list it. List it as an item where the tree still
shows it and no ruling closed it. A row that landed, that a ruling closed, or that another part owns goes to section 2
in one line with the commit, the ruling's place or the part. Fold rows that name one site or one mechanism into one
item. Rows that are a comment's wording, a test's name or a private structure's layout make one item per file at most.

## A question

Every item whose ruling is missing, or whose two readings compete, has a question `Q<letter><n>` in section 4: one
sentence, then the readings, the record's default first. Where your read of the code shows a more correct reading that
the record does not name, add it last and say so. Each question takes these marks:

- "code-only" where a reader of the code can settle it without a product decision, or "product" where the answer changes
  what a client, an operator or a user sees, or how the product behaves: what it prices, records, refuses or sends.
- For a product question, its group for the walk's order: "entry" for an open point of a register item or a live
  finding, "visible" for a held item whose readings differ on a visible surface or in an API answer, and "as built" for
  a held item whose default is the landed code and whose other reading is a revert or a one-line change. A held item
  that fits both visible and as built is as built.
- "owner" for a question that stays with the owner, by this definition: <the product's own definition, the text of
  `owner_mark` in `pipeline/project.yaml`, where the profile holds it, in place of the general one: the owner keeps a
  question whose answer changes a core decision of the product, or a contract that an outside party acts on.> The owner
  rules those, and the controller rules the rest under the owner's delegation.

## A candidate task

Section 3 holds one table per lane, with the task ids `<lane prefix><letter><n>`, and these columns: the task, its
items, the module or area, the tests and docs it needs, the seam where an item has two halves, and the overlap. The
overlap lists the task's files that <the branch in flight> also changes, since that branch lands before or beside the
batch. `<the command that lists its files>` prints them.

Invoke the `conventions:writing-tests` skill before you write a tests column. Each test named carries one clause with
the break it catches: a realistic mutation such as a flipped comparison or a missing check, or a contract that a
docstring, a spec or a caller states. A constant's value, a message's wording, a table's row and the code's own formula
recomputed catch no break. Where no test passes the gate, the column says what covers the change.

## The inventory

Section 5 lists, per module or area of section 3, the functions, types, constants, strings, tests and docs lines each
item touches. The facts follow: the count of items per lane, the items with a half in each lane and their seam, the
items that change an API answer or a wire shape, and the items that need a step before a task (a brainstorm, a capture,
a data pass, a measurement, mocks or a research step).

## The output file

One file, `<prep>/notes/requirements-<letter>.md`. The line under its title names the head you measured. Its sections: 1
The items, 2 Closed, assigned or out, 3 Candidate tasks, 4 Questions, 5 The inventory. Your part may add a section.
Create the file within your first three turns with the title and the section headings. Append each subsection with its
own call the moment it is complete, before you read for the next one, under 300 lines per call. The file is watched
while you work. End it with a last line that reads exactly REPORT COMPLETE, since a file without that line counts as
truncated.

Hard-wrap every line at 120 columns (table rows and paths exempt). Write no em-dash or en-dash and no semicolon between
sentences, and say nothing about who or what wrote the text.

At the end, hand in your report with `mcp__pipeline__report_submit`: the status as `status`, and as `text`, under 8
lines, the path, the head, the item count per lane, the count of rows in section 2, the candidate tasks per lane, and
the questions split into code-only and product, the product ones by group and by the owner mark. The report lands in
`<prep>/notes/` as `collect-<n>.md`, a file of its own beside your output file.
```
