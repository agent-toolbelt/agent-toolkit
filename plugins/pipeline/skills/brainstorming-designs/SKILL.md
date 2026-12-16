---
name: brainstorming-designs
description: Use when the owner asks for a change whose shape is open, or when the owner goes on with a parked design brainstorm of the plugin `pipeline`.
---

# Brainstorming designs

A brainstorm turns a request whose shape is open into a design that the owner has ruled. Its work lives in a prep of the
project, and it ends at the ruled design, before a spec and before a lane. The cadence and your rules are in
`pipeline:running-lanes`.

## The prep

**Start or take up the prep.** For a new brainstorm, call `mcp__pipeline__prep_set` with `name`, the request's register
ids as `scope_add` and the first step as `next`. The name takes lowercase letters, digits and hyphens with at least one
letter, because `mcp__pipeline__prep_set` refuses a name of digits alone, which reads as a lane number in a reference.
The call starts the prep at the state `collect` and assigns each id of the scope to it. A request that the register
lacks goes in first through `pipeline:recording-owner-requests`, because the scope takes register ids alone. To go on
with a parked brainstorm, call `mcp__pipeline__status` with `prep`, which names its next step and binds the session to
the prep. A session bound to a lane that is still open keeps the lane unless the call adds `bind: true`, so such a
session adds it to go on with the brainstorm. Then call `mcp__pipeline__prep_set` with the state that the next step
names. Such a session comes back to its lane through a `mcp__pipeline__status` or a `mcp__pipeline__dispatch` of the
lane, which binds it to the lane again.

**The states.** A brainstorm uses the states of a prep in their meaning: `collect` from the start, `walk` from the first
decision that goes to the owner, `handed-over` at the ruled design, and `parked` while the owner has parked it. So
`mcp__pipeline__status` shows where each brainstorm stands beside the other preps.

**Where the work lives.** Under `pipeline/preps/<name>/` of the product repository, `mocks/` holds what the owner looks
at, `notes/design.md` holds the design as it stands, and `rulings.yaml` holds each decision. Keep these files current as
the work goes, because a later session goes on from the record and from nothing else. Each call of
`mcp__pipeline__prep_set` commits the whole folder of the prep, so call it with a new `next` after each step that
changed the design or the mocks.

## Read before the first question

Read the request's register items under `pipeline/register/`, the rulings of the prep, and the code that the design
touches, before you ask the owner anything. A question that the tree already answers costs the owner a turn and gives
nothing that you could not have read.

## A research step that costs agents

A research step that costs agents is a run of a role agent of the prep, such as a reader through
`mcp__pipeline__dispatch` with `prep` and the purpose `read`. Before such a step, show the owner the names of what the
run will look at (the files, the modules, the outside sources or the records) and wait for the owner's answer, so the
owner can cut a source or add one before agents are spent on it.

A read has no kit template, so its brief is yours to write: what to read and its one output file under `notes/` of the
prep. Write the filled brief into the folder of the prep and pass its absolute path as `brief`, or write one template
with `{{slot}}` placeholders there and pass its absolute path as `template` with the values of each run as `slots`. The
module fills the slots that the records hold, such as `code`, `notes` and `prep`, and cuts the brief into `briefs/` of
the prep. Pass the prompt of the answer to the Agent tool with the agent type of the answer and no model. The reader's
report lands in `notes/` of the prep.

## Decisions

**Product decisions go to the owner.** A decision that changes what the product does or shows goes to the owner as one
item of `pipeline:presenting-owner-items`, with the recommendation as that skill defines it: the gate of
`conventions:justifying-handling` on each scenario first, then the most correct option over the scenarios that passed.
The shape of that skill lets the owner compare the items of one sitting. Its rule on the recommendation keeps the cheap
option from passing as the correct one, and an option for a case that no part of the product produces from passing as
the more correct one. In a brainstorm each product decision goes to the owner and `mcp__pipeline__ruling_add` is its
record, so the sort of that skill delegates none of them and no second record stands beside `rulings.yaml`. With the
first item that goes out, call `mcp__pipeline__prep_set` with `state: walk`. A question that a read of the code settles
is yours to rule.

**Each decision is a ruling.** Record each decision with `mcp__pipeline__ruling_add` and `prep`. An answer of the owner
takes `by: owner` and the owner's `words` as typed, because the tool refuses an owner's ruling without them and a later
session rules on what the owner said. A ruling of yours takes `by: controller` and its `reason`. A decision that changes
an earlier one names it in `revises`, so the record shows which ruling stands. Then bring `notes/design.md` in line with
the ruling.

## The smallest design

Propose the smallest design that meets the request. A wider design goes beside it as an option and not as the default,
because each part beyond the request adds work and review to the lane that later builds it, and that cost is the owner's
to choose. A part of the design that handles one scenario (a fallback, a retry, a validation, an option) passes the gate
of `conventions:justifying-handling` or stays out of the design. Propose with the design the name of each lane that will
build it.

A design whose spec would run far above the size target of the kit's `spec.md` gets more than one lane where it splits
into parts that share no seam, which run side by side, or at a seam where the first part lands on its own with its tests
and the next part builds on the landed code. A lane at such a seam opens once the lane before it has landed, so its base
holds the earlier code and its reviews and seats read the seam in code. Two lanes that run side by side meet only at the
rebase of their landing, where the full gate checks a seam between them, and one scoped review reads a conflict that an
implementer resolved. A lane that builds on the output of another lane, as generated tables build on a generator in
another code repository, runs beside that lane and lands after it. Its hand-over names the lane that it lands after,
what it builds on and its sync step, the step that brings the lane onto the state of the other lane, such as a run of a
generator or a move of a submodule. A lane whose base must hold the code of another lane stays a lane at a seam, because
the branch of a lane starts from the default branch of its code repository. A design that splits neither way stays one
lane, and its spec stays above the target with a ruling.

## Stops

**At the ruled design.** The brainstorm ends when each product decision of the design has a ruling and `notes/design.md`
holds the design as ruled. Call `mcp__pipeline__prep_set` with `state: handed-over`, `next` set to the step that
follows, and one row of `lanes` per lane that will build the design, with its `name` and `notes/design.md` as its
`handover`. The rows of `lanes` go by `name`, so a later call gives a row with its `name` and the fields that change,
and `lanes_remove` takes a row out by its name. The row is the one path from the prep to the lane:
`mcp__pipeline__lane_open` with `prep` refuses a lane that the prep does not list, and the author's brief takes its
hand-over from that row alone. The call opens no lane and writes no spec. `pipeline:running-lanes` later opens each lane
under the name of its row, and an author writes its spec under `pipeline:authoring-specs-and-plans` from the ruled
design.

**When the owner parks it.** Call `mcp__pipeline__prep_set` with `state: parked` and `next` set to the step where the
work goes on, with the state to return to. The call commits the folder, so the next session finds the design, the mocks
and the rulings as they stood.
