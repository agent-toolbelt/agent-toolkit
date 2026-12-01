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
2. **Collect.** Read-only collectors run at the same time, one per part, and list what is still open (the section "The
   parts").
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
step as `next`, so `mcp__pipeline__status` with `prep` names where the batch stands. While the walk runs beside the
read of stage 5, the state is `walk`. The hand-over ends with its call, which sets `handed-over` with the rows of
`lanes` (the section "The hand-over").

## The briefs

Four templates sit beside this file. Write each into the folder of the prep with every `<placeholder>` filled, and
dispatch from the filled file: call `mcp__pipeline__dispatch` with `prep`, the purpose of the table and the filled
file's absolute path as `brief`, then pass the prompt of the answer to the Agent tool with the agent type of the answer
and no model. A brief with a placeholder left in it is not dispatched. Each agent hands in its report with
`mcp__pipeline__report_submit`, and the report lands in `notes/` of the prep as `<purpose>-<n>.md`, with the number of
its reference.

| Template | Who reads it | Purpose | Model |
|---|---|---|---|
| `collector-common.md` | Every collector, first | `collect`, read from the part brief | The profile's model for `collect` |
| `collector-part.md` | One collector per part, second | `collect`, as `brief` | The profile's model for `collect` |
| `index-brief.md` | The index agent | `index` | The profile's model for `index` |
| `delegated-rulings-brief.md` | The one agent of the delegated read | `delegated-rulings` | A Fable-type model, which the profile staffs for `delegated-rulings` |

Every other mechanical read of a run (an inventory, a count, a list of places) is a dispatch of the purpose `read` on
the profile's model for it. The kit has no template for it, so the controller writes its brief: what to read, the head
to read it at, and its one output file `notes/read-<topic>.md`, named by a word for its topic, because the report of the
run lands as `notes/read-<n>.md` and replaces a file of that name. Write the filled brief into the folder of the prep
and pass its absolute path as `brief`, or write one template with `{{slot}}` placeholders there and pass its absolute
path as `template` with the values of each run as `slots`. The module fills the slots that the records hold, among them
`code` with the branch and the head of each checkout, and cuts the brief into `briefs/` of the prep. The spec author
runs on the profile's model of the author.

## The parts

Split the sources into parts by kind, so that each collector reads its records whole and still checks every row against
the tree in one context. One collector for every source does not fit a context: an earlier run needed three top-ups to
finish. These sources proved necessary:

- The changes the last batch ruled that did not land. A walk from the last batch's candidate tasks through the specs of
  its lanes to the `ledger/` folder of each lane finds them, and one run found five that no record listed as open.
- The live findings that no item of the register holds.
- The older open owner items.
- The open items of `pipeline/register/INDEX.md` outside the kind `residual`.
- The register items of the kind `residual` from the work that landed since the last collection.

Every id carries its part's letter: `M<letter><n>` for an item, `Q<letter><n>` for a question, a lane's prefix and the
letter for a candidate task. No two parts collide that way, and the index keeps each id as its part wrote it.

A part reads its records and then checks every row against the tree at a head it names. It lists an item only where the
tree still shows it and no ruling closed it. Every other row takes one line under "Closed, assigned or out", with the
commit, the ruling's place or the part that owns it. Call `mcp__pipeline__dispatch` once per part, start every collector
in one message, and wait for the last line REPORT COMPLETE in every part file before the index starts.

## The shapes

`collector-common.md` holds each shape in full. An item is one thing a task can change or one question the owner can
answer, with four lines: source, lane, ruling, today. A question is one sentence and its readings, the record's default
first, with its marks: code-only or product, a product question's group (entry, visible or as built), and the owner mark
that keeps a question with the owner. The `pipeline:presenting-owner-items` skill defines the marks. A candidate task is
one row in its lane's table, with the tests it needs named under the `conventions:writing-tests` gate. The inventory
lists what each item touches. The common brief also lists the rulings that stand, so that no question asks a ruled one
again.

## The index

One agent merges the parts and rules nothing: it changes no mark, folds no rows and reads no code. Its brief names what
changed after the parts were written, since the owner's own requests move the scope mid-run (an item leaves for a
hotfix, a new item joins). The index gives:

1. The counts per part, with every difference from a part's own totals.
2. The work by theme, in ten to twenty themes that a reader of the product would name.
3. The candidate tasks per lane, each with a size.
4. The items that two parts both reach, each with a proposal: fold into one, or keep apart.
5. The question register, sorted for the walk.
6. The items that a standing ruling already settles.
7. What stays out, by pointer to the parts' own tables.

## The delegated read

Every question without the owner mark goes to the read: the delegated ones, and the code-only ones of the same themes.
The read is one dispatch: one read-only agent takes every one of these questions, whatever their count and however
many themes they span. Each further agent would pay again for the brief, the index, the part files and the code around
its questions. A theme that the owner cut into a session of its own is not in the read.

The brief lists the questions in one order, theme by theme, with the questions that hang together (one site, one
mechanism, one answer that decides another) next to each other, so that code read once serves the questions beside it.

The agent runs on the Fable-type model that the profile staffs for `delegated-rulings` and writes one file with one
entry per question: today, the recorded readings, the most correct ruling, what lands, for the owner's eye, escalate. It
appends each entry the moment the entry is complete, so the file holds every finished ruling when a long run
summarizes the agent's context. For a question that hangs on one of the owner's, the entry gives a ruling for each
answer the owner can give. The agent never runs on a smaller model, whatever floor the profile sets, since a delegated
ruling stands in for the owner's own decision.

When the file lands, the controller reads every entry and records each ruling with `mcp__pipeline__ruling_add`: `prep`,
`by: controller`, the entry's most correct ruling as `text`, its reason as `reason`, and `eye` for an entry flagged for
the owner's eye. It moves each escalated question into the walk, and it keeps the entries flagged for the owner's eye
for the list the walk shows after its last item.

## The records

The prep is the folder `pipeline/preps/<name>/` of the product repository. It holds, in the order a run writes them:

1. `prep.yaml`, which `mcp__pipeline__prep_set` writes: the state, the scope, the next step and at the end the lanes.
   Beside it, `notes/status.md` holds dated paragraphs: what was dispatched, what landed with its counts, what went
   wrong and what comes next.
2. `rulings.yaml` with every decision, which `mcp__pipeline__ruling_add` writes: the owner's rulings with the owner's
   words as typed, and the controller's rulings with their reasons.
3. One file per part, `notes/requirements-<letter>.md`.
4. The index, `notes/requirements.md`.
5. The one file of the delegated rulings, `notes/delegated-rulings.md`.

The briefs lie in the folder of the prep, and the reports of the runs lie in `notes/` beside the files of the agents.

The tools commit their own paths, since the same repository can hold other sessions' uncommitted work. Each call of
`mcp__pipeline__prep_set` commits the folder of the prep with the changed register files, and
`mcp__pipeline__register_add` and `mcp__pipeline__register_set` commit the item and `pipeline/register/INDEX.md`. A
ruling, a dispatch, a report, a brief, a note and a file of an agent wait in the working tree for the next call of
`mcp__pipeline__prep_set`, which each stage makes.

## The hand-over

One spec author writes the specs of the lanes of a batch, one lane after another, where one controller runs the lanes
and the lanes form one unit or share most of their context: the index, the rulings, a seam. The reason is the cost of
that shared context: one author reads it once, and each further author would read it again. The lanes of one collection
usually share it, whatever their count and the size of the batch. A lane that shares little gets a spec author of its
own, and the owner decides that with the cost in view. So does a lane that another session runs. Either one takes a
`spec` dispatch with `fresh: true`, behind the specs of the lanes that share their context, and
`pipeline:authoring-specs-and-plans` says how the other session sees that those specs are written. The lane whose
changes the other lanes read comes first, so one hand writes both sides of each seam. Each lane then gets a plan author
of its own, and the plan authors run side by side, since a plan reads the spec of its own lane and shares no read with
the plan of another lane.

For each lane the spec author gets the lane's rows of the index, the part files behind them, `rulings.yaml` of the prep
and the delegated rulings file, whose "What lands" lines name the tasks. Write one hand-over note per lane into the
folder of the prep, `handover-<lane name>.md`, that names these rows and the paths of these files. The rulings flagged
for the owner's eye go into the spec under a heading of their own. Then call `mcp__pipeline__prep_set` with the prep's
`name`, `state: handed-over`, `next` and one row of `lanes` per lane, with its `name` and its note as `handover`. The
rows of `lanes` go by `name`, so a later call gives a row with its `name` and the fields that change, and `lanes_remove`
takes a row out by its name. The author's brief takes the hand-over of a lane from its row alone, and
`mcp__pipeline__lane_open` with `prep` refuses a lane that the rows do not list. From there `pipeline:running-lanes`
opens each lane under the name of its row, and `pipeline:authoring-specs-and-plans` has the spec author write each spec
and then the plan author of each lane write its plan.

## What goes wrong

| What goes wrong | The rule that prevents it |
|---|---|
| A collector runs a command after a `cd`, against its brief | The common brief gives the one command form with its reason, and `notes/status.md` names a breach when a part's report shows one. |
| The delegated read is split over several agents, by theme or by count | One agent takes every question in the brief's one order. Each further agent pays again for the brief, the index, the parts and the code. |
| The delegated read runs on the floor model | The profile staffs the purpose `delegated-rulings` on a Fable-type model, which the answer of the dispatch names. |
| Findings are filed after the briefs were written | A part reads the tail of each source that grows again before it finishes. |
| Line numbers move while a collector reads a record | An entry is cited by its heading and date, with a line as a hint. The controller adds nothing to a record that a collector reads, or tells the part what moved. |
| One collector takes every source and runs out of context | The sources are split into parts by kind before the first dispatch. |
| The index folds two parts' rows or changes a mark | The index proposes and notes. The controller and the owner rule. |
| The main branch moves while the parts measure | Every part names its head, and each later reader reads every site again at its own head and names what moved. |
| The owner's request changes the scope mid-run | The index brief names what changed after the parts were written. |
