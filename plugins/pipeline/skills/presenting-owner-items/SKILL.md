---
name: presenting-owner-items
description: Use when presenting held findings, open questions or residuals to the owner for a ruling, when sorting such questions before a walk into the ones the controller rules and the ones the owner rules, when recording delegated rulings or showing the owner the flagged ones, or when walking items one at a time and recording the owner's answers.
---

# Presenting owner items

A walk is how open questions reach the owner, the person who rules on the project. Each question is one item, every
item has the same shape, and the owner's answer is recorded before the next item goes out. The owner reads many items
in one sitting and relies on the shape to compare them. An item names the record it came from in its source line (a
register item, a review finding, a spec default, an earlier ruling). A held finding is a register item, which
`mcp__pipeline__register_add` files and `mcp__pipeline__register_set` changes. The `pipeline:collecting-owner-items`
skill holds how those records are collected and marked before a walk, and the slots of the brief for the read that
prepares the controller's rulings.

## Sort before the walk: three destinations

Before a walk, each open question carries marks that send it to one of three places. A collection sets the marks (the
`pipeline:collecting-owner-items` skill). Where no collection ran, the controller sets them before the first item goes
out.

**Code-only: the controller rules it.** A reader of the code can settle the question without a product decision: a
comment's wording, a duplicated helper, a test's name, the layout of an internal structure. The controller (the agent
that runs the walk) rules it, records the ruling with its reason through `mcp__pipeline__ruling_add` (the section "The
record of each answer"), and does not walk it.

**Product.** The answer changes what a client, an operator or a user sees, or how the product behaves: what it prices,
records, refuses or sends. A product question goes to one of the next two places, and the controller applies the owner
mark to decide which.

**Delegated: the controller rules it for the owner.** A product question without the owner mark. Its answer is a minor
edge case: an attention condition, a doc line, a metrics label, a record or a log row, a surface that an operator reads.
The owner delegated this class to the controller, which rules it from a prepared read of the code (the section "The
delegated rulings") and does not walk it.

**Owner: the owner rules it.** A product question carries the owner mark when its answer changes a core decision of the
product, or a contract that an outside party acts on. Where `owner_mark` of `pipeline/project.yaml` holds the product's
own definition in words, that definition takes the place of this general one. The question stays with the owner, however
small the change looks, and the walk presents it.

The owner's questions go out in three groups, in this order:

1. Entry: an open point of a recorded request.
2. Visible: a held item whose readings differ on a visible surface or in an API answer.
3. As built: a held item whose default is the landed code and whose other reading is a revert or a one-line change. A
   held item that fits both visible and as built is as built.

Entry and visible questions go out one per message. As built questions confirm landed behavior, so they go out in glance
groups (the section "The glance group").

## The opening line

The walk's first message opens with one line above the first item. It gives the total once, with its split: "<M>
questions for you: <K> one per message, then <J> confirmations of landed behavior in <G> glance groups." A walk with no
glance group reads "<M> questions for you, one per message." M counts every question the owner rules, the grouped ones
included, and it is the M of each title. The line is not repeated in a later message. When an escalated question joins a
running walk, the next message says so in one line and gives the new total.

## The item

One item per message, and the walk waits for the owner's answer before the next item goes out. An item has these
parts, in this order.

**The opener.** One line that closes the previous item: "Item N is recorded as option K, <meaning>." It appears only
when there was a previous item.

**The title.** One bold line: `**Item N of M. <the question as a noun phrase> (<source: the record and its
number>).**` The source names the record the item came from, for example a register item by its id, a review finding
or a spec default.

**Context.** The label `Context:` and one plain paragraph of five to eight sentences. It says what exists today, what
the default does, and which alternative was weighed. It cites the owner's earlier rulings inline by item number and
date, and it gives the state of in-flight work when that matters. It carries no file quotes, no line numbers, and no
argument for an option.

**Options.** The label `Options:` and a numbered list of two to four mutually exclusive options. Option 1 is the
default or the status quo. Each option has a bold label of three to seven words, then `Pro:` on its own line with one
sentence, then `Con:` on its own line with one sentence.

A Con names a cost the owner would pay. A visible change whose new reading is the correct one is not a cost, so the
Con that names it carries the mark `(which is the correct display)` right after the change, and the owner does not
read a correction as a loss. When a Con holds a real cost and such a change, the mark sits on the change alone, for
example "A pin that read warm now reads cold (which is the correct display), and the field's documentation sentence
changes."

**Scenario, when the outcomes differ.** Below an option's Con, on its own line, `Scenario:` describes one concrete
situation whose outcome depends on which option the owner picks, and what happens in that situation under this
option. Use the same situation across all options of the item, so the owner compares the outcomes. A scenario
describes behavior read from the code, never invented behavior, in a situation that a part of the product produces as
it stands. When no situation differs between the options, for example a comment's wording or a test's name, the item has
no Scenario lines.

**Recommendation.** `Recommendation: option N, <at most one clause of reason>.` N is the option that the section "The
recommendation" names: the one that adds no handling where the scenario of the item fails the gate, and else the most
correct one. When the most correct option is not also the smallest change, one more line follows: `Smallest change:
option M, <at most one clause of reason>.` It tells the owner which option costs the least, so the owner trades
correctness for cost knowingly, and it never replaces the Recommendation line. A deadline note follows when there is
one.

An item runs 150 to 250 words, Scenario lines not counted. It has no code blocks, headers or tables. The one exception
is a fenced block when the owner asks for an example.

## The recommendation

**REQUIRED SUB-SKILL:** Use `conventions:justifying-handling`, because its gate decides whether a scenario earns
handling before the options are weighed.

**Read the code first.** Before presenting an item, read the code paths it touches, with the code intelligence tools
the session has. Decide which option is the most correct, not which is the cheapest or the quickest to land. When
none of the listed readings is the most correct, add it as the last option and recommend it.

**The gate before the pick.** An option that adds handling exists to close a scenario. Run the gate of
`conventions:justifying-handling` on that scenario from the read of the code: who or what produces it in the product as
it stands, what it costs when it occurs, and what already covers it. A scenario that fails the gate earns no handling,
so the recommendation is the option that adds none, which is the landed code for a held item, and its clause of reason
names the answer that failed. Where that skill allows a tiny change, the option with that change is the recommendation.
Context states the trigger and the cost, or that the read found none, so the owner sees the answers. A question that
fails the gate and has no owner mark is ruled that way by the controller and not walked. One with the owner mark stays
with the owner and goes into the glance group of its theme as a confirmation of landed behavior.

**One agent drafts ahead.** The first item is the controller's own read. While the owner reads it, one background agent
starts on the items behind it and writes one draft per item, in the walk's order: the notes on the code it read, with
file and line, then the item in the shape above. The controller sends a draft once it recorded the answer to the item
before it, so the owner waits for no read and the reads stay out of the controller's context. The notes let the
controller answer a follow-up question. Exactly one agent drafts. A second one, side by side or by theme, pays again for
the context, the records and the code, and the owner pays for each of those reads. The agent starts through
`mcp__pipeline__dispatch` with the `lane` or the `prep` of the walk, `purpose: walk-draft` and `slots` with
`walk_items`, the items behind the first one in the walk's order with their source records. The prompt of the answer
goes to the Agent tool with the agent type of the answer and no model. The module cuts the brief from
`kit/brief-walk-draft.md`, which names the shape of "The item", the drafts file `notes/walk-drafts-<n>.md` of the lane
or the prep, with the number of the run's reference as `<n>`, and `conventions:writing-prose` for the drafts. The agent
runs on the controller's own model, since the owner reads its recommendation as the controller's: the module starts
`walk-draft` on the model of the main loop as the engine names it at the spawn, and refuses one below the floor of the
profile at the dispatch and at the spawn. The dispatch also refuses `task`, because `<n>` counts the walk-drafts of the
lane or the prep. The agent hands in its report with `mcp__pipeline__report_submit`.

**Most correct, defined.** The most correct option is the one under which the product behaves as its reference says
(the spec, the documented contract, the system the product mirrors) in each scenario that passed the gate, and that
keeps the reference's own semantics where two options are correct. A scenario that failed the gate makes no option less
correct, and an option that exists to close such a scenario is not recommended for it. Between two options of different
correctness, effort, size, risk, the number of callers an option costs and the owner's known taste for speed do not
decide the pick. They belong on the Smallest change line and in the Con lines. Between two options that are equally
correct over the scenarios that passed, the one with less code and no new mechanism (a state, an option, a dependency
or a path of its own) is the recommendation. The reference stands as it is: an option that amends the spec or the
documented contract to match a cheaper behavior is listed for the owner, who can rule that way, and is never
recommended as the most correct one.

**The check before the item goes out.** Read the Con of the recommended option. A Con that names an input of a
scenario that passed the gate, which the reference decides one way and the option still decides the other way, or a
semantic the reference does not have, disqualifies that option from the Recommendation line. Then another option is the
most correct, or the most correct option is missing from the list and goes in as the last option. An input that no part
of the product produces disqualifies no option.

**Why the list is often short of the right fix.** The readings usually come from records (register items, earlier
rulings, reviews) rather than from a fresh read of the code, so the right fix is often missing from the list, and a
pick among the listed readings hides it. The rule grew from an item that recommended a fallback derived from two
timestamps to cover a gap. The owner's follow-up question exposed the clean fix, a stored column that no reading had
named.

## A worked example

An item on an invented subject, with every part of the shape in use.

> Item 3 is recorded as option 1, the nightly schedule stays.
>
> **Item 4 of 9. The retention sweep and a paused project's uploads (spec default 3.2, review finding 7).**
>
> Context: The retention sweep runs nightly and deletes every upload older than the workspace's retention period, 30
> days by default. A project can be paused from its settings page, which calls it frozen until resumed. The sweep
> reads no pause state, so a paused project's uploads leave like any other project's. Review finding 7 asked whether a
> paused project is exempt. The owner's ruling of 2026-10-12 on item 2 kept a paused project's storage quota.
> The project row already stores the latest pause and resume times. No work on the sweep is in flight.
>
> Options:
>
> 1. **Sweep paused projects like active ones**
>    Pro: Nothing changes, and retention means one thing everywhere.
>    Con: The settings page promises a frozen project, and the sweep breaks that.
>    Scenario: A project paused 40 days ago holds uploads made 20 days before the pause. Tonight's sweep deletes them.
> 2. **Skip paused projects entirely**
>    Pro: The frozen promise holds for the whole pause.
>    Con: A project paused for a year keeps uploads a year past their retention.
>    Scenario: The same project keeps its uploads while paused, and the first sweep after the resume deletes them all.
> 3. **Stop the retention clock while paused**
>    Pro: Uploads age only while the project is active, and the stored pause and resume times feed the sweep.
>    Con: The sweep gains a per-project age computation.
>    Scenario: The same project's uploads stay at 20 days of age through the pause and leave on the tenth night after
>    the resume.
>
> Recommendation: option 3, it keeps the frozen promise without keeping storage forever. The next sweep runs tonight,
> so a ruling today spares those uploads.
> Smallest change: option 2, one condition on the sweep.

Option 3 is the one the records lacked. It came from reading the sweep and the project row. The scenario passes the
gate: the settings page pauses a project (the trigger), the sweep deletes what the page calls frozen (the cost), and the
sweep reads no pause state (no cover). Options 2 and 3 both stop that loss, and option 2 gives a paused project a
retention that the reference does not have, so option 3 is the more correct one and its size does not count against
it. A reading that locks the sweep against a second run in the same night is no option of this item, because the
scheduler starts one sweep per night and that scenario has no trigger.

## The glance group

A glance group is one message for several items that the owner can close with one answer. It serves two kinds of item.

**Settled items.** Items already settled where they were recorded go in one message: "Items A to C, one glance.", one
bullet each, and "Recommendation: close all as scheduled."

**Confirmations of landed behavior.** The as built questions go out after the last item that goes out alone, in groups
by theme: "Items A to C, one glance: <the theme>.", one bullet each, and "Recommendation: keep all as built." A bullet
names the question, says what the code does as built, and says what the other reading would revert or change. What the
code does is read from the code, as a Scenario is. A question leaves its group and goes out as an item of its own, in
the shape of "The item", in two cases: the read of the code recommends anything other than keeping the code as built, or
the owner asks for it one per message. A question with the owner mark whose scenario failed the gate of "The
recommendation" joins the group of its theme, whatever group its mark names, and its bullet gives the answer that
failed.

## The delegated rulings

The controller rules a delegated question from a prepared read of the code, under the rule of "The recommendation": the
gate decides whether the scenario earns handling, then the most correct reading wins, and the right fix is added where
the recorded readings miss it.

**The read.** One read-only agent reads the code paths and prepares one entry per question, for every delegated
question of the walk, whatever their count. Each further agent would pay again for the brief, the records and the code
around its questions. The kit template `kit/brief-delegated-rulings.md` holds the brief and the entry's shape, and it
orders one row per entry in `notes/delegated-rows.yaml`, which the controller reads in place of the entries. A
code-only question rides in the same read, beside the questions of its theme. The agent starts through
`mcp__pipeline__dispatch` with `purpose: delegated-rulings`. A prep gives `prep` and the slots of
`kit/brief-delegated-rulings.md`, which `pipeline:collecting-owner-items` lists, and the module cuts the brief from that
template. A walk of a lane, which holds no collection, gives `lane` and its own filled brief as `brief`, or its own
template as `template` with its `slots`, and records each ruling with `mcp__pipeline__ruling_add`, since
`mcp__pipeline__rulings_record` takes a prep alone. The prompt of the answer goes to the Agent tool with the agent type
of the answer and no model, so the run takes the model that `runs.delegated-rulings` of the profile staffs.

**For the owner's eye.** A ruling that changes something an operator sees or another program reads from the product, or
that adds handling beyond a tiny change, carries the flag "for the owner's eye" and one sentence that names the change.
After the walk's last item, the flagged rulings go to the owner in one list, one line each, so the owner can reverse any
of them. The flagged rulings come from `mcp__pipeline__status` with the `lane` or the `prep` of the walk, under `eye`. A
reversal is recorded like an answer of the walk, with the id of the reversed ruling as `revises`. A ruling without the
flag is recorded and not shown.

**Escalation.** Where the read shows that the ruling of a delegated question changes a core decision of the product, or
a contract that an outside party acts on, the controller does not rule it. Where `owner_mark` of `pipeline/project.yaml`
holds the product's own definition, that definition takes the place of this general one. The question goes back into
the owner's walk as an item, with the reason in the code's terms.

**A question that hangs on one of the owner's.** The read prepares a ruling for each answer the owner can give. The
controller records the matching one with `mcp__pipeline__ruling_add` once the owner has answered, since
`mcp__pipeline__rulings_record` leaves its row out.

## The record of each answer

Each answer takes one call of `mcp__pipeline__ruling_add` with the `lane` or the `prep` of the walk, which writes a line
of its `rulings.yaml` with the time: `by: owner`, the owner's words as typed in `words`, and this `text`:

`item N (<title>): option K, <meaning>. <Where it lands>.`

An answer outside the options is recorded as "RULED beyond the options". A ruling that changes a running lane's default
says "This REVISES <the lane>'s default <number>".

An answer to a glance group takes one call per question of the group. Where the item came from a held finding, its
register item takes the ruling too: `mcp__pipeline__register_set` with its `id`, the ruling as `note`, and the `state`
or the `target` that the ruling gives. A drop also takes the owner's words as `words`, the same words as the ruling,
and a close takes the lane in `target` and the `commit`. Where several register items take one change, such as a drop
on one sentence of the owner or the ruling of one glance group, one call of `mcp__pipeline__register_set` carries their
ids as `ids`, with the one `note`.

A ruling of the controller, code-only or delegated, takes `by: controller`, the reason in one or two sentences as
`reason`, and this `text`:

`<the question> (<title>): <the ruling>. <Where it lands>.`

A flagged ruling takes `eye: true`, and its `text` ends with "FOR THE OWNER'S EYE: <the change in one sentence>". The
rows of the delegated read of a prep go on record in one call of `mcp__pipeline__rulings_record`, which writes each
ruling in this form, as `pipeline:collecting-owner-items` describes. Its answer names the rows that it left out by
their cause: each id under `left_out.named` takes your ruling at once, each id under `left_out.escalated` goes into the
walk, and each id under `left_out.hangs_on` takes its ruling once the owner answered. Each of those rulings, and each
other ruling of the controller, takes one call of `mcp__pipeline__ruling_add`. An escalated question takes no ruling of
the controller. Its answer is recorded with the walk's answers.

The record calls of one step that do not read each other's answer go out in one message, up to ten calls: the calls for
the questions of one glance group, or the rulings of the controller for the ids under `left_out.named` of one prepared
read.

## Telling a running lane

Send a ruling to a running lane only when the ruling adds to the lane's default, answers a question that the lane's
session asked, or differs from its default. A plain confirmation is recorded and not sent. Send it with
`mcp__pipeline__inbox_send`: the lane's number as `to`, the ruling as `text` and the id that `mcp__pipeline__ruling_add`
answered for the ruling as `ruling`. The note names the lane or the prep that the session is bound to as its sender, so
a session bound to a lane that walks the questions of a prep first calls `mcp__pipeline__status` with that prep and
`bind: true`. After the walk, a `mcp__pipeline__status` or a `mcp__pipeline__dispatch` of the lane binds the session to
the lane again. Landed work takes a follow-up task rather than a rework, and the spec is amended where that is worth it.

## Common mistakes

| Mistake | Instead |
|---|---|
| A code-only question walked | Rule it, record the reason, and walk the owner's questions. |
| A confirmation of landed behavior walked one per message unasked | Put it in its theme's glance group, with "keep as built" as the default. |
| A confirmation sent to the running lane | Record it and send nothing. |
| A delegated question walked | Rule it from the prepared read and record it. Flag it where an operator would see the change. |
| The delegated read run on another model than the profile staffs for it | Dispatch it with `delegated-rulings`, whose model `runs.delegated-rulings` of the profile staffs, and pass no model to the Agent tool. |
| The delegated questions split over several read agents | One agent prepares every delegated ruling of the walk. |
| A flagged ruling recorded and never shown | Show the flagged rulings as one list after the walk's last item. |
| A recommendation picked for its size, its cost or the callers it spares | The Recommendation line names the most correct option. The smallest change gets its own line. |
| A recommendation picked from the readings alone | Read the code first and add the missing most correct option. |
| A recommended option whose Con leaves open a case that passed the gate | Recommend the option that closes it, or add that option as the last one. |
| An option recommended because it closes a case that no part of the product produces | Run the gate of `conventions:justifying-handling`. A scenario with no trigger, no cost or a cover makes no option wrong, and the option that adds no handling is the recommendation. |
| The larger of two equally correct options recommended | Recommend the one with less code and no new mechanism. |
| A question whose scenario failed the gate walked one per message | Without the owner mark, rule it as built and record the answer that failed. With the owner mark, put it into the glance group of its theme. |
| An option that amends the reference recommended as the most correct | Judge correctness against the reference as it stands. List the amendment for the owner, recommend the option that meets the reference. |
| A question with the owner mark ruled by the controller because the change is small | It stays with the owner. Walk it. |
| A Scenario that describes behavior nobody read from the code | Read the path, or leave the Scenario lines out. |
| Several agents started to draft the walk's items, side by side or by theme | One background agent drafts every item ahead, in the walk's order. Each further agent pays again for the context, the records and the code. |
| A table of defaults with letters to reply | One item per message, in the shape above. |
| A visible correction stated as a loss in a Con | Mark it `(which is the correct display)`. A Con names a cost the owner would pay. |
| A walk that opens on its first title | Open with the one line that gives the total and its split. |
| An option argued inside Context | Context states what exists. The Pro and Con lines carry the argument. |
