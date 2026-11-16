---
name: collecting-owner-items
description: Use when the owner asks for the next batch of open work to be prepared from residuals, held findings, open owner items or recorded requests, when open questions have to be collected, marked and ruled before an owner walk, or when read-only agents are dispatched to prepare the controller's delegated rulings.
---

# Collecting owner items

A collection turns the open work scattered over a project's records into a ruled set of requirements that a spec author
can write from. It starts when the owner asks for the next batch of open work and ends with the hand-over to the spec
authors. This skill collects the open work and rules what the controller can rule, and the `presenting-owner-items`
skill walks the rest with the owner. The controller is the agent that runs the session and dispatches the others. A lane
is one stream of work that lands part of the batch from one spec.

## The stages

1. **Record.** Write the owner's request into the project's request record, the words quoted as typed, with the
   controller's proposals beside them: the batch's name, its lanes, its sources and what it leaves out. Each proposal
   stands until the owner cuts it.
2. **Collect.** Read-only collectors run at the same time, one per part, and list what is still open (the section "The
   parts").
3. **Index.** One agent merges the parts into an index and rules nothing (the section "The index").
4. **Scope.** The owner cuts the scope from the index, before anything is ruled. Present the counts, the themes, what
   the controller proposes to leave out, and the plan for the questions: how many the owner walks one per message, how
   many in glance groups, and how many the controller rules. Record the owner's answer as typed and each cut it makes.
5. **Rule.** The controller rules the code-only and the delegated questions from prepared reads (the section "The
   delegated reads").
6. **Walk.** **REQUIRED SUB-SKILL:** Use `presenting-owner-items` for the questions that stay with the owner. The walk
   needs those questions alone, so it can open while the reads of stage 5 run.
7. **Hand over.** One spec author per lane writes from the ruled set (the section "The hand-over").

## The briefs

Four templates sit beside this file. Write each into the batch's prep set with every `<placeholder>` filled, and
dispatch from the filled file. A brief with a placeholder left in it is not dispatched.

| Template | Who reads it | Model |
|---|---|---|
| `collector-common.md` | Every collector, first | The workflow's floor model |
| `collector-part.md` | One collector per part, second | The workflow's floor model |
| `index-brief.md` | The index agent | The workflow's floor model |
| `delegated-rulings-brief.md` | One agent per group of questions | A Fable-type model, always |

Every other mechanical read of a run (an inventory, a count, a list of places) runs on the floor model. The spec authors
run on the model that the owner's rule for documents names.

## The parts

Split the sources into parts by kind, so that each collector reads its records whole and still checks every row against
the tree in one context. One collector for every source does not fit a context: an earlier run needed three top-ups to
finish. These sources proved necessary:

- The changes the last batch ruled that did not land. A walk from the last batch's candidate tasks through its specs to
  its ledgers finds them, and one run found five that no record listed as open.
- The live findings that no entry of the request record holds.
- The older open owner items.
- The open entries of the request record.
- The residual files of the work that landed since the last collection.

Every id carries its part's letter: `M<letter><n>` for an item, `Q<letter><n>` for a question, a lane's prefix and the
letter for a candidate task. No two parts collide that way, and the index keeps each id as its part wrote it.

A part reads its records and then checks every row against the tree at a head it names. It lists an item only where the
tree still shows it and no ruling closed it. Every other row takes one line under "Closed, assigned or out", with the
commit, the ruling's place or the part that owns it. Start every collector in one message, and wait for the last line
REPORT COMPLETE in every part file before the index starts.

## The shapes

`collector-common.md` holds each shape in full. An item is one thing a task can change or one question the owner can
answer, with four lines: source, lane, ruling, today. A question is one sentence and its readings, the record's default
first, with its marks: code-only or product, a product question's group (entry, visible or as built), and the routing
mark that keeps a question with the owner. The `presenting-owner-items` skill defines the marks. A candidate task is one
row in its lane's table, with the tests it needs named under the `writing-tests` gate. The inventory lists what each
item touches. The common brief also lists the rulings that stand, so that no question asks a ruled one again.

## The index

One agent merges the parts and rules nothing: it changes no mark, folds no rows and reads no code. Its brief names what
changed after the parts were written, since the owner's own requests move the scope mid-run (an item leaves for a
hotfix, a new entry joins). The index gives:

1. The counts per part, with every difference from a part's own totals.
2. The work by theme, in ten to twenty themes that a reader of the product would name.
3. The candidate tasks per lane, each with a size.
4. The items that two parts both reach, each with a proposal: fold into one, or keep apart.
5. The question register, sorted for the walk.
6. The items that a standing ruling already settles.
7. What stays out, by pointer to the parts' own tables.

## The delegated reads

Every question without the routing mark goes to a read: the delegated ones, and the code-only ones of the same themes.
Group them by theme, ten to twenty to a group, and keep questions that hang together (one site, one mechanism, one
answer that decides another) with one agent. A theme that the owner cut into a session of its own is in no group.

Each agent is read-only, runs on a Fable-type model and writes one file with one entry per question: today, the recorded
readings, the most correct ruling, what lands, for the owner's eye, escalate. For a question that hangs on one of the
owner's, the entry gives a ruling for each answer the owner can give. These agents never run on a smaller model,
whatever floor the workflow sets, since a delegated ruling stands in for the owner's own decision.

When a file lands, the controller reads every entry and records each ruling in the rulings file. It moves each escalated
question into the walk, and it keeps the entries flagged for the owner's eye for the list the walk shows after its last
item.

## The records

The prep set is one directory where the project keeps its planning records. It holds, in the order a run writes them:

1. A status file of dated paragraphs: what was dispatched, what landed with its counts, what went wrong and what comes
   next.
2. A rulings file with every decision: the owner's words quoted as typed, and the controller's rulings with their
   reasons.
3. One file per part.
4. The index.
5. One file per group of delegated rulings.

Nothing of the prep set is committed without the owner's word, and neither is the request record's new entry. A finished
stage is no such word. When the word comes, the commit names the prep set's own paths, since the same repository can
hold other sessions' uncommitted work.

## The hand-over

A spec author gets its lane's rows of the index, the part files behind them, the rulings file and the delegated rulings
files, whose "What lands" lines name the tasks. The rulings flagged for the owner's eye go into the spec under a heading
of their own. From there the plan-and-execute skills of superpowers take over: `superpowers:writing-plans` from each
spec, then the execution skill the owner chose.

## What goes wrong

| What goes wrong | The rule that prevents it |
|---|---|
| A collector runs a command after a `cd`, against its brief | The common brief gives the one command form with its reason, and the status file names a breach when a part's report shows one. |
| A delegated read runs on the floor model | The dispatch names a Fable-type model for every group. |
| Findings are filed after the briefs were written | A part reads the tail of each source that grows again before it finishes. |
| Line numbers move while a collector reads a record | An entry is cited by its heading and date, with a line as a hint. The controller adds nothing to a record that a collector reads, or tells the part what moved. |
| One collector takes every source and runs out of context | The sources are split into parts by kind before the first dispatch. |
| The index folds two parts' rows or changes a mark | The index proposes and notes. The controller and the owner rule. |
| The main branch moves while the parts measure | Every part names its head, and each later reader reads every site again at its own head and names what moved. |
| The owner's request changes the scope mid-run | The index brief names what changed after the parts were written. |
| The prep set is committed with the work | Nothing is committed until the owner says so. |
