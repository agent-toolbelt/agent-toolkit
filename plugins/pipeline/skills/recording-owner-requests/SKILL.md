---
name: recording-owner-requests
description: Use when the owner says "record", "file" or "for later" about a point, when a ruling defers a part of the work, or when a session of the plugin `pipeline` finds a point outside each running task.
---

# Recording owner requests

A point that no running task takes up goes into the register of the project, so that a later prep finds it. A point
recorded outside the register can be lost, so the register is the one place for such a point. The cadence and your rules
are in `pipeline:running-lanes`.

## Find the item first

Read `pipeline/register/INDEX.md` of the product repository. It holds one section per kind with a table of the items
that are neither closed nor dropped. When an item there covers the point, the point goes onto that item, because a
second item for one point splits its history. A closed or dropped item covers nothing, and the point gets a new item.

## Record the point

**A new item.** Call `mcp__pipeline__register_add` with these inputs:

- `body`: what was seen, where and the evidence.
- `kind`: `defect`, `idea`, `question`, `request` or `residual`.
- `origin`: `owner` for a point that the owner raised, and `controller` for one that you found.
- `target`: an object such as `{prep: <name>}`, only when the owner named the prep. The tool refuses a bare string.
- `title`: one line, which the index shows.
- `words`: the owner's words as typed, with `origin: owner` alone.

The tool refuses `origin: owner` without `words`, and `words` with another origin. Keep the words as the owner typed
them, because a later walk rules on what the owner said and a paraphrase changes it. For a ruling of the owner that
defers a part, the words are those of the ruling. For a ruling of yours, the origin is `controller` and the body names
the id of the ruling.

**A note on an existing item.** Call `mcp__pipeline__register_set` with the id of the item as a list of one under `ids`
and the new point as `note`, which the item's history keeps with the time. Add `words` when the owner raised the point.
Change no `state` and no `target` here, because a change of either is a ruling of its own.

Each of the two tools writes the item and the index and commits both, so the record needs no commit of yours.

## Answer

Answer the owner in one line with the id and the target, as `R-0412, target: none`. The tool answers the id for a new
item, and for a note the row of the item under `items`, with its id, its state and its target.

## What stays out

The skill plans nothing and puts nothing into a running lane. A target never names a lane that is open, and the point
starts no dispatch and no change of a plan, because a request that enters a lane with no ruling changes the scope of
that lane. A prep takes the point up later from the register.

## Stops

After the record and the one line of answer.
