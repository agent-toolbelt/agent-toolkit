# Template: a part brief

One part brief per collector, written into the folder of the prep as `collector-<letter>.md` and passed as `brief` to
the dispatch of its collector. A part holds one kind of source. Its collector reads `collector-common.md` first, so the
part brief names only what is the part's own: its sources, by file and by section, and what each kind of row becomes.

## Before you fill it

1. Read each source's size and its sections yourself, so the brief can say which sections hold questions, which a
   standing ruling settles, which the work's own later steps took and which belong to another part.
2. Name a range in a record that grows by the heading and the date of its first entry. A line number beside it is a
   hint, and the brief says at which length of the file it held.
3. Name the rows you already know: an entry that needs a second record read with it, a row another part lists, a ruling
   that binds the part.
4. Say what the part adds to the common shape: a section of its own, a table for another part, a method.

## The brief

```
# Collector brief, part <letter>: <the part's sources in a phrase>

Read `collector-common.md` beside this file first. Your output file is `<prep>/notes/requirements-<letter>.md`, and your
ids are M<letter>, Q<letter> and <each lane's prefix with the letter>. <A section this part adds, with its number and
name.>

<Where most of the part's rows are records: the check against the later records comes before the check against the tree,
and why.>

## Sources

1. <The source: its file, its size and the range that is this part's.> By section or by kind of row:
   - <The rows that are questions: every row is a question with the row's readings, checked at the head.>
   - <The rows a standing ruling settles: each is a task with no question where the tree still holds the code.>
   - <The rows the work's own later steps took: the records that confirm it, an item only where the tree still shows the
     row, and one line in section 2 for the rest.>
   - <The rows that are another part's, with its letter.>
   - <The rows that are closed: nothing to list.>
2. <The next source, in the same form.>

## The method

<Only where the sources need a walk in a fixed order: the table to build, a row per what, and which rows of it become
items.>
```

## What each kind of source needs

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
landed since the last collection, says whether a walk ever read them, and sorts them as the template above does. It
names the review reports in the task folders `tasks/NN/` and in `reviews/` of the lane whose minor findings no fix took.
Where a lane's work changed the other lane's tree too, it says which part keeps such a row and under which lane.
