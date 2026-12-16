---
name: collecting-owner-items
description: Use when the owner asks for the next batch of open work to be prepared from residuals, held findings, open owner items or recorded requests, when open questions have to be collected, marked and ruled before an owner walk, or when read-only agents are dispatched to prepare the controller's delegated rulings.
---

# Collecting owner items

A collection turns the open work scattered over a project's records into a ruled set of requirements that a spec author
can write from. It starts when the owner asks for the next batch of open work and ends with the hand-over to the spec
author. This skill collects the open work and rules what the controller can rule, and the
`pipeline:presenting-owner-items` skill walks the rest with the owner. The controller is the agent that runs the session
and dispatches the others. A lane is one stream of work that lands part of the batch from one spec.

## The stages

1. **Record.** Record the owner's request in the register with `mcp__pipeline__register_add`: `kind: request`,
   `origin: owner`, the owner's words as typed in `words`, a one-line `title`, and the controller's proposals in `body`:
   the batch's name, its lanes, its sources and what it leaves out. Each proposal stands until the owner cuts it. Then
   start the prep with `mcp__pipeline__prep_set`, the batch's name as `name` and the request's id as `scope_add`.
2. **Collect.** One reader writes the sources of each part into `notes/sources.md`, then read-only collectors run at the
   same time, one per part, and list what is still open (the section "The parts").
3. **Index.** One agent merges the parts into an index and rules nothing (the section "The index").
4. **Scope.** The owner cuts the scope from the index, before anything is ruled. Present the counts, the themes, what
   the controller proposes to leave out, and the plan for the questions: how many the owner walks one per message, how
   many in glance groups, and how many the controller rules. Record the owner's answer as typed and each cut it makes
   with `mcp__pipeline__ruling_add`: `prep`, `by: owner`, the answer or the cut as `text` and the owner's `words`. Then
   compare the register ids that stay in with the `scope` that `mcp__pipeline__status` with `prep` answers, and give
   `mcp__pipeline__prep_set` the prep's `name`, each id that stays in and the scope lacks as `scope_add`, and each id of
   the scope that the owner cut as `scope_remove`.
5. **Rule.** The controller rules the code-only and the delegated questions from one prepared read (the section "The
   delegated read").
6. **Walk.** **REQUIRED SUB-SKILL:** Use `pipeline:presenting-owner-items` for the questions that stay with the owner.
   The walk needs those questions alone, so it can open while the read of stage 5 runs.
7. **Hand over.** One spec author writes the specs of the lanes that share their context from the ruled set, one lane
   after another (the section "The hand-over").

The prep starts at the state `collect`. Each stage from the index to the walk starts with a call of
`mcp__pipeline__prep_set` with the prep's `name`, the stage's state (`index`, `scope`, `rule` or `walk`) and the next
step as `next`, so `mcp__pipeline__status` with `prep` names where the batch stands. While the walk runs beside the read
of stage 5, the state is `walk`. The hand-over ends with its call, which sets `handed-over` with the rows of `lanes`
(the section "The hand-over").

## The briefs

The module cuts the briefs of the sources run, the collectors, the index and the delegated read from the kit of the
plugin.

| Template | Who reads it | Purpose | Model |
|---|---|---|---|
| `kit/brief-sources.md` | The one reader of the sources, before the collectors | `sources` | The profile's model for `sources` |
| `kit/brief-collect-common.md` | Every collector, first | `collect`, cut into `collector-common.md` of the prep | The profile's model for `collect` |
| `kit/brief-collect.md` | One collector per part, second | `collect` | The profile's model for `collect` |
| `kit/brief-index.md` | The index agent | `index` | The profile's model for `index` |
| `kit/brief-delegated-rulings.md` | The one agent of the delegated read | `delegated-rulings` | The model that `runs.delegated-rulings` of the profile staffs |

Each run is a call of `mcp__pipeline__dispatch` with `prep`, the purpose of the table and `slots`, the values of the
call slots below. The module fills the other slots from the records and cuts the brief into `briefs/` of the prep. A
`collect` cut from the kit also cuts the common brief into `collector-common.md` of the prep while the folder of the
prep lacks that file or no collect of the prep was dispatched in this checkout of the records, as when it is the first
collect of the prep or the first after a move of the product repository. Each collect dispatched in this checkout
counts, whatever the source of its brief. A `collect` that cuts `collector-common.md` needs the slots of both templates
of a collector, and its answer names the file as `common`. Each other `collect` gives the slots of its part, and the
module leaves `collector-common.md` as it is, as it does for a `collect` with `brief` or `template`. A correction of the
common brief after the first dispatch is a hand edit of `collector-common.md`.

The call slots of `kit/brief-sources.md` are `batch`, `earlier`, `ground`, `parts` and `standing`, each with the value
that the list of `kit/brief-collect-common.md` below gives it, so you write each value once.

The call slots of `kit/brief-collect-common.md`:

- `batch`: what the batch collects, in two or three sentences.
- `earlier`: the absolute path of `rulings.yaml` of the batch before, or `none` for the first batch.
- `ground`: one `- ` line per other checkout, worktree or branch that a part may read, with its head and who works in
  it, or `none`.
- `growing`: the records that other sessions add to while the collectors read. Add nothing to them during the
  collection, or tell the part what moved.
- `lanes`: one `- ` line per lane, with its name, its task prefix of one capital letter and the files that it owns.
- `overlap`: each branch in flight that lands before or beside the batch, with the command that lists its files, or the
  words that no branch is in flight.
- `parts`: one `- ` line per part, with its letter and its sources in one line.
- `standing`: one `- ` line per ruling that stands, with its date, or `none`: the owner's standing rules and the rulings
  of earlier batches that close a class of question. The template holds the ruling on production code that only tests
  reach.

The call slots of `kit/brief-collect.md`:

- `extra`: the section that the part adds to the common shape, with its number and name, or `none`.
- `letter`: the one lowercase letter of the part. `mcp__pipeline__dispatch` refuses any other value, since the index
  lists the output file of a part by that letter.
- `method`: the walk in a fixed order that the sources need, as the section "The parts" describes it, or `none`.
- `order`: for a part whose rows are mostly records, the order of its checks (the later records before the tree) and
  why, or `none`.
- `prefixes`: the task prefix of each lane with the letter of the part.
- `sources`: the section `## Part <letter>` of `notes/sources.md` of the prep, by the absolute path of the file, and
  then each row that you already know: an entry that needs a second record read with it, a row that another part lists,
  a ruling that binds the part (the section "The parts").

The call slots of `kit/brief-index.md`:

- `changed`: one paragraph per change after the parts were written, or else the one sentence "Nothing changed." Write it
  from `notes/status.md` and `rulings.yaml` of the prep: each item or task that left the batch and where it went, each
  item that the owner added to the register since the first dispatch, with the ids it takes under a letter that no part
  uses, and each question that the owner settled since then.
- `themes`: three or four themes, which the brief names as examples only, since the index agent draws the themes from
  the parts.

The call slots of `kit/brief-delegated-rulings.md`:

- `avoid`: one `- ` line per path that another session works in, where the agent reads nothing, or `none`.
- `earlier`: the absolute path of `rulings.yaml` of the batch before, or `none` for the first batch, as for the common
  brief.
- `left_out`: the questions without the owner mark that are not in the list, and why, or `none`: the questions of a
  theme that the owner cut into a session of its own, named so that the agent does not go looking for them.
- `moved`: for each checkout whose head moved since the parts measured, the head that the parts measured, the commits
  that landed since and the command that lists their files, or `none`. The module fills `code` with each head at the
  dispatch.
- `owner_rows`: the rows of the index's section 5 that hold the questions with the owner mark, as
  `rows <first> to <last> of section 5`.
- `questions`: one `- ` line per theme, `<the theme> (<the lane or lanes>): <the question ids>`, in the order of the
  index's themes. Within a theme the ids stand in the order to rule them, with the questions that hang together next to
  each other: the pairs that the index's section 4 names, the questions on one site, and a question whose answer decides
  another.
- `reading`: what to read for one kind of question, for example for a question on a visible surface the component, its
  style rules, the mock or fixture that draws it and the page's sentence in the docs, or `none`.

The module fills the other slots of the templates from the records, among them `code` with the branch and the head of
each checkout, `common` with the path of `collector-common.md`, `part_files` with the path and the line count of each
part file `notes/requirements-<letter>.md`, and `requests` with the owner's words of each register item of the prep's
scope that the owner raised.

Pass the prompt of each answer of `mcp__pipeline__dispatch` to the Agent tool with the agent type of the answer and no
model. Each agent hands in its report with `mcp__pipeline__report_submit`, and the report lands in `notes/` of the prep
as `<purpose>-<n>.md`, with the number of its reference.

Every other mechanical read of a run (an inventory, a count, a list of places) is a dispatch of the purpose `read` on
the profile's model for it. The kit has no template for it, so the controller writes its brief: what to read, the head
to read it at, and its one output file `notes/read-<topic>.md`, named by a word for its topic, because the report of the
run lands as `notes/read-<n>.md` and replaces a file of that name. Write the filled brief into the folder of the prep
and pass its absolute path as `brief`, or write one template with `{{slot}}` placeholders there and pass its absolute
path as `template` with the values of each run as `slots`. The module fills the slots that the records hold, among them
`code` with the branch and the head of each checkout, and cuts the brief into `briefs/` of the prep. The spec author
runs on the model that the profile gives the run `spec`.

## The parts

Split the sources into parts by kind, so that each collector reads its records whole and still checks every row against
the tree in one context. One collector for every source does not fit a context: an earlier run needed three top-ups to
finish. These sources proved necessary:

- The changes the last batch ruled that did not land. A walk from the last batch's candidate tasks through the specs of
  its lanes to the `ledger/` folder of each lane finds them, and one run found five that no record listed as open.
- The live findings that no item of the register holds.
- The older open owner items.
- The open items of `pipeline/register/INDEX.md` outside the kind `residual`.
- The register items of the kind `residual` from the work that landed since the last collection, and each one that the
  close of a lane left open.

Every id carries its part's letter: `M<letter><n>` for an item, `Q<letter><n>` for a question, a lane's prefix and the
letter for a candidate task. No two parts collide that way, and the index keeps each id as its part wrote it.

A part reads its records and then checks every row against the tree at a head it names. It lists an item only where the
tree still shows it and no ruling closed it. Every other row takes one line under "Closed, assigned or out", with the
commit, the ruling's place or the part that owns it. Once `notes/sources.md` ends with REPORT COMPLETE, call
`mcp__pipeline__dispatch` once per part, the first call with the slots of both templates and each other call after the
answer of the first. Then start every collector in one message, and wait for the last line REPORT COMPLETE in every part
file before the index starts.

Before the collectors, one reader reads the size and the sections of each source and writes `notes/sources.md` of the
prep, so that each brief can say which sections hold questions, which a standing ruling settles, which the work's own
later steps took and which belong to another part. Call `mcp__pipeline__dispatch` with `prep`, `purpose: sources` and
the slots `batch`, `earlier`, `ground`, `parts` and `standing` (the section "The briefs"), and pass the prompt to the
Agent tool with the agent type of the answer and no model. The file holds one section per part, headed
`## Part <letter>`, with the numbered sources of the part. Each source names its file, its size and the range that is
the part's, a range in a record that grows by the heading and the date of its first entry with a line number as a hint,
and then, by section or by kind of row:

- The rows that are questions: every row is a question with the row's readings, checked at the head.
- The rows that a standing ruling settles: each is a task with no question where the tree still holds the code.
- The rows that the work's own later steps took: the records that confirm it, an item only where the tree still shows
  the row, and one line in section 2 for the rest.
- The rows of another part, with its letter.
- The closed rows: nothing to list.

The `sources` slot of a collect names the section of its part and then each row that you already know: an entry that
needs a second record read with it, a row that another part lists, a ruling that binds the part. A part that the owner
adds after the sources run, and a source that a collector of the batch writes, have no section in `notes/sources.md`:
read the size and the sections of such a source yourself and write its `sources` in your own words, in the same form.

What each kind of source needs in `sources` and `method`:

**The changes the last batch ruled that did not land.** The brief orders a walk: one table row per candidate task of the
last batch, with its items, the spec task that carries it and how it closed (the closing line in the `ledger/` folder of
its lane and its commit, "as a record", "half" or "in no spec"). Every ruled change that the table shows open becomes an
item: a task in no spec, a task closed as a record whose ruling still orders a change, a half that waits for its other
half, a step that a spec routed to the owner or to a later vehicle and nobody took, and a ruling that names a later
vehicle. A ruled change takes no question, and its item quotes the ruling. A change whose ruling waited on evidence that
now exists takes a question with the new evidence.

**The live findings that no item holds.** The brief names the notes and their dates. Each finding that was never filed
is checked at the head and listed as an item with a question for the owner. A finding filed since belongs to the part
that reads the register.

**The older open owner items.** Most of these rows are records, and a later walk, batch or piece of work settled most of
what they held open, so the brief orders the search of the later records first. Each open item ends in one of four
places: a later record settled it (section 2, with the record), the tree still lacks a small change (an item with its
question), it is a brainstorm or a feature (one row in a table at the end of section 2, with the item's words), or it
waits for the owner's own hand (a register in a section of its own, with the step, its source, its state and a due date
where one exists).

**The open items of the register.** Every open item of `pipeline/register/INDEX.md` outside the kind `residual` gets one
row: an item, or a line in section 2 that says where it went. An item the last batch took belongs to the part that walks
that batch. A feature item (a brainstorm, a piece of work of its own, a later step of the owner's) goes into a table in
section 2 with its id, its date and where it is meant to land, so the owner can pull it into the batch. The batch's own
item takes no row.

**The residual items of landed work.** The brief names the register items of the kind `residual` from each lane that
landed since the last collection, says whether a walk ever read them, and sorts them as the kinds of row above. It also
names each open item of the kind `residual` whose history holds the line that the close of a lane left it open, since
such an item can come from a lane that landed before the last collection. It names the review reports in the task
folders `tasks/NN/` and in `reviews/` of the lane whose minor findings no fix took. Where a lane's work changed the
other lane's tree too, it says which part keeps such a row and under which lane.

## The shapes

`kit/brief-collect-common.md` holds each shape in full. An item is one thing a task can change or one question the owner
can answer, with four lines: source, lane, ruling, today. A question is one sentence and its readings, the record's
default first, with its marks: code-only or product, a product question's group (entry, visible or as built), and the
owner mark that keeps a question with the owner. A question with a reading that adds handling also names the trigger of
its scenario, as measured at the head. The `pipeline:presenting-owner-items` skill defines the marks. A candidate task
is one row in its lane's table, with the tests it needs named under the `conventions:writing-tests` gate. The inventory
lists what each item touches. The common brief also lists the rulings that stand, so that no question asks a ruled one
again.

## The index

One agent merges the parts and rules nothing: it changes no mark, folds no rows and reads no code. Its brief names what
changed after the parts were written, since the owner's own requests move the scope mid-run (an item leaves for a
hotfix, a new item joins). Once every part file ends with REPORT COMPLETE, call `mcp__pipeline__dispatch` with `prep`,
`purpose: index` and the slots `changed` and `themes` (the section "The briefs"). The module lists the part files with
their line counts in the brief. The index gives:

1. The counts per part, with every difference from a part's own totals.
2. The work by theme, in ten to twenty themes that a reader of the product would name.
3. The candidate tasks per lane, each with a size.
4. The items that two parts both reach, each with a proposal: fold into one, or keep apart.
5. The question register, sorted for the walk.
6. The items that a standing ruling already settles.
7. What stays out, by pointer to the parts' own tables.

## The delegated read

Every question without the owner mark goes to the read: the delegated ones, and the code-only ones of the same themes.
The read is one dispatch: one read-only agent takes every one of these questions, whatever their count and however many
themes they span. Each further agent would pay again for the brief, the index, the part files and the code around its
questions. A theme that the owner cut into a session of its own is not in the read.

The brief lists the questions in one order, theme by theme, with the questions that hang together (one site, one
mechanism, one answer that decides another) next to each other, so that code read once serves the questions beside it.

Call `mcp__pipeline__dispatch` once, with `prep`, `purpose: delegated-rulings` and the slots of
`kit/brief-delegated-rulings.md` (the section "The briefs"), and record the counts of `notes/delegated-rulings.md` in
`notes/status.md` of the prep when the run is done.

The agent runs on the model that `runs.delegated-rulings` of the profile staffs and writes one entry per question into
`notes/delegated-rulings.md`: today, the recorded readings, the scenario under the gate of
`conventions:justifying-handling`, the most correct ruling, what lands, for the owner's eye, escalate. A scenario that
fails the gate gets the ruling that adds no handling. The agent appends each entry the moment the entry is complete, so
the file holds every finished ruling when a long run summarizes the agent's context, and with each entry it appends one
row to `notes/delegated-rows.yaml`: the question, the ruling in one line, what lands, the reason, the sentence for the
owner's eye, the escalation and the question of the owner that the answer hangs on, in the form of
`kit/brief-delegated-rulings.md`. For a question that hangs on one of the owner's, the entry and the row give a ruling
for each answer the owner can give.

When the run is done, read the rows file, one line per entry. Open the entry of a question in
`notes/delegated-rulings.md` where its row leaves a doubt or names an escalation. Then call
`mcp__pipeline__rulings_record` once with `prep`, and with the id of each row that you rule otherwise under `except`. It
records each other row as a ruling of the controller in the form that `pipeline:presenting-owner-items` gives, with the
reason of the row and with `eye` for a row flagged for the owner's eye, and it leaves out each escalated row and each
row that hangs on a question of the owner. Where it refuses the rows file, correct the file from the entries and call
again, since a refusal records nothing. A batch whose questions all stay with the owner runs no delegated read, and you
make no call, since the tool refuses an absent or empty rows file.

The answer names each row that the call left out under its cause, and the tool puts `escalate` and `hangs_on` ahead of
`except`, so go by the answer. Record your own ruling for each id under `left_out.named` at once with
`mcp__pipeline__ruling_add`: `prep`, `by: controller`, the ruling as `text`, its reason as `reason`, and `eye` for a
ruling for the owner's eye. Move each id under `left_out.escalated` into the walk, record the ruling of each id under
`left_out.hangs_on` with `mcp__pipeline__ruling_add` once the owner answered, and keep the rulings flagged for the
owner's eye for the list the walk shows after its last item. Record the rulings of a follow-up read with a brief of your
own with `mcp__pipeline__ruling_add`, since `rulings_record` reads the rows of the kit's read alone and refuses a row
whose question has a ruling on record.

## The records

The prep is the folder `pipeline/preps/<name>/` of the product repository. It holds, in the order a run writes them:

1. `prep.yaml`, which `mcp__pipeline__prep_set` writes: the state, the scope, the next step and at the end the lanes.
   Beside it, `notes/status.md` holds dated paragraphs: what was dispatched, what landed with its counts, what went
   wrong and what comes next.
2. `rulings.yaml` with every decision, which `mcp__pipeline__ruling_add` and `mcp__pipeline__rulings_record` write: the
   owner's rulings with the owner's words as typed, and the controller's rulings with their reasons.
3. The sources of the parts, `notes/sources.md`.
4. One file per part, `notes/requirements-<letter>.md`.
5. The index, `notes/requirements.md`.
6. The one file of the delegated rulings, `notes/delegated-rulings.md`, and its rows, `notes/delegated-rows.yaml`.

The module writes the briefs that it cuts into `briefs/` of the prep and the common brief of the collectors beside
`prep.yaml` as `collector-common.md`, and the next call of `mcp__pipeline__prep_set` commits them. The reports of the
runs lie in `notes/` beside the files of the agents.

The tools commit their own paths, since the same repository can hold other sessions' uncommitted work. Each call of
`mcp__pipeline__prep_set` commits the folder of the prep with the changed register files, and
`mcp__pipeline__register_add` and `mcp__pipeline__register_set` commit the item and `pipeline/register/INDEX.md`. A
ruling, a dispatch, a report, a brief, a note and a file of an agent wait in the working tree for the next call of
`mcp__pipeline__prep_set`, which each stage makes.

## The hand-over

A lane whose rows in the index would need a spec far above the size target of the kit's `spec.md` becomes more than one
lane where its rows split into parts that share no seam, which run side by side, or at a seam where the first part lands
on its own with its tests and the next part builds on the landed code. A lane at such a seam opens once the lane before
it has landed, so its base holds the earlier code and its reviews and seats read the seam in code. Two lanes that run
side by side meet only at the rebase of their landing, where the full gate checks a seam between them, and one scoped
review reads a conflict that an implementer resolved. A lane that builds on the output of another lane, as generated
tables build on a generator in another code repository, runs beside that lane and lands after it. Its hand-over names
the lane that it lands after, what it builds on and its sync step, the step that brings the lane onto the state of the
other lane, such as a run of a generator or a move of a submodule. A lane whose base must hold the code of another lane
stays a lane at a seam, because the branch of a lane starts from the default branch of its code repository. A lane that
splits neither way stays one lane, and its spec stays above the target with a ruling.

One spec author writes the specs of the lanes of a batch, one lane after another, where one controller runs the lanes
and the lanes form one unit or share most of their context: the index, the rulings, a seam. The reason is the cost of
that shared context: one author reads it once, and each further author would read it again. The lanes of one collection
usually share it, whatever their count and the size of the batch. A lane that shares little gets a spec author of its
own, and the owner decides that with the cost in view. So does a lane that another session runs. Either one takes a
`spec` dispatch with `fresh: true`, behind the specs of the lanes that share their context, and
`pipeline:authoring-specs-and-plans` says how the other session sees that those specs are written. The lane whose
changes the other lanes read comes first, so one hand writes both sides of each seam. Each lane then has its own authors
for the outline, the plan and the folds, which run side by side with the authors of the other lanes, since a plan reads
the spec of its own lane and shares no read with the plan of another lane.

For each lane the spec author gets the lane's rows of the index, the part files behind them, `rulings.yaml` of the prep
and the delegated rulings file, whose "What lands" lines name the tasks. Write one hand-over note per lane into the
folder of the prep, `handover-<lane name>.md`, that names these rows and the paths of these files. The rulings flagged
for the owner's eye go into the spec under a heading of their own. Then call `mcp__pipeline__prep_set` with the prep's
`name`, `state: handed-over`, `next` and one row of `lanes` per lane, with its `name` and its note as `handover`. The
rows of `lanes` go by `name`, so a later call gives a row with its `name` and the fields that change, and `lanes_remove`
takes a row out by its name. The author's brief takes the hand-over of a lane from its row alone, and
`mcp__pipeline__lane_open` with `prep` refuses a lane that the rows do not list. From there `pipeline:running-lanes`
opens each lane under the name of its row, and `pipeline:authoring-specs-and-plans` has the spec author write each spec
and then the authors of each lane write its plan.

## What goes wrong

| What goes wrong | The rule that prevents it |
|---|---|
| The delegated read is split over several agents, by theme or by count | One agent takes every question in the brief's one order. Each further agent pays again for the brief, the index, the parts and the code. |
| The delegated read runs on another model than the profile staffs for it | The dispatch of the purpose `delegated-rulings` takes the model that `runs.delegated-rulings` of the profile staffs, which the answer of the dispatch names, and the Agent tool gets no model. |
| Findings are filed after the briefs were written | A part reads the tail of each source that grows again before it finishes. |
| Line numbers move while a collector reads a record | An entry is cited by its heading and date, with a line as a hint. The controller adds nothing to a record that a collector reads, or tells the part what moved. |
| One collector takes every source and runs out of context | The sources are split into parts by kind before the first dispatch. |
| The index folds two parts' rows or changes a mark | The index proposes and notes. The controller and the owner rule. |
| The main branch moves while the parts measure | Every part names its head, and each later reader reads every site again at its own head and names what moved. |
| The owner's request changes the scope mid-run | The index brief names what changed after the parts were written. |
