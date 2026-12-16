# The form of plan.md

The author writes `plan.md` in the folder of a lane in two runs: the outline first, and the entries after the controller
applied the staffing. `mcp__pipeline__plan_check` reads the two kinds of YAML block that this file shows, and
`mcp__pipeline__dispatch` cuts the entry of a task word for word into the brief of each run for that task. The example
below is a plan of the invented project `shop` and passes the check. Write a plan in its form: copy from the heading
`## Plan of lane` on, and leave out this title and the section "How the module reads the file".

## How the module reads the file

**The outline block.** One fenced `yaml` block with the key `outline`, before the first entry. Under `tasks` it holds
one row per task with an integer `id`, a `title` and a `class`. The class of a row is a class of `staffing.classes` in
the profile, or `general` for a task that fits none. Under `options` it holds `product-default`, which holds the
staffing of the profile and takes no deviation and no effort, and each other option with its `name` and its deviations:
by class under `classes`, or by task id under `tasks`. A deviation maps the roles `author`, `implementer`, `reader` and
`reviewer` to models. Beside its deviations an option can hold `efforts`, which maps the same roles to an effort of
`low`, `medium`, `high`, `xhigh` or `max`, by class under `classes` or by task id under `tasks`, as in
`{name: low-on-8, efforts: {tasks: {8: {implementer: low}}}}`.

**The entry.** An entry starts at a heading of the form `### Task <id>: <title>` and runs to the next heading of the
same or a higher level. A part inside an entry takes a heading of level four, so that the entry keeps it. Each row of
the outline has one entry, and each entry has one row. Start no other heading with the word "Task".

**The task block.** The first fenced `yaml` block of the entry with the key `task`. It holds six keys:

- `checks`: the commands that the implementer runs, each one narrower than the full gate of the profile.
- `class`: the class of the row in the outline.
- `delivers`: the register ids that the task closes, each one open or assigned in the register. The id of an item that
  several lanes build stands in the plan of one lane alone, the lane that the hand-over names for the item, and in no
  plan where the hand-over names the last landing, because the close of a lane closes each id in `delivers` of its
  complete tasks.
- `depends`: the ids of the tasks that come before it.
- `task`: the id of the heading.
- `touches`: the symbols and the files that the task changes.

**The detail.** Each entry holds the design, the interfaces with their code where the author decided them, and the tests
with the break that each one catches, all by symbol. No entry holds a line list or a command transcript, because the
brief is cut at the dispatch and the lines move before then. Each test passes the gate of `conventions:writing-tests`.

**The end.** The line `PLAN COMPLETE` stands under a heading of level two of its own after the last entry. An entry runs
to the next heading of its level or a higher one, so under a lower heading the line would go into its brief.

## Plan of lane 012: the order list

The order list of `shop-api` sorts by creation time alone, so two orders of the same minute swap places when the list
reloads (R-0412).

```yaml
outline:
  tasks:
    - {id: 7, title: Stable sort key for the order list, class: design}
    - {id: 8, title: The sort order in the API reference, class: docs}
  options:
    - {name: product-default}
    - {name: fable-on-7, tasks: {7: {implementer: fable}}}
```

### Task 7: Stable sort key for the order list

```yaml
task: 7
class: design
depends: []
delivers: [R-0412]
touches: ["orders::sort_key", "orders::list"]
checks: ["make -C /work/shop-api test-orders"]
```

#### Design

`orders::list` sorts by `orders::sort_key`, which returns the creation time and then the order id. The id breaks a tie,
so two orders of one minute keep one order, whatever order the store returns them in.

#### Interfaces

```rust
pub fn sort_key(order: &Order) -> (DateTime<Utc>, OrderId)
```

`orders::list` keeps its signature and sorts with `sort_by_key(sort_key)`.

#### Tests

- `orders::tests::equal_times_sort_by_id`: two orders created at `2026-11-16T10:12Z`, read from the store with the ids 2
  and 1, list as 1 and 2. It catches a key that leaves the id out, with which the store's order decides.

Declined: a test that `sort_key` returns a pair, because the compiler checks the type.

### Task 8: The sort order in the API reference

```yaml
task: 8
class: docs
depends: [7]
delivers: []
touches: ["docs/api/orders.md"]
checks: ["make -C /work/shop-api docs-check"]
```

**Leaves behind.** The section "List orders" of `docs/api/orders.md` says that the list sorts by creation time and then
by order id, so that two reads of the same orders give one order. The check passes.

## End of the plan

PLAN COMPLETE
