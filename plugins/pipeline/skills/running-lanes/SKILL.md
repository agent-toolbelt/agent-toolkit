---
name: running-lanes
description: Use when the owner asks for planned implementation work, when a session takes a lane up again, or when a skill of the plugin `pipeline` needs the order of the stages of a lane.
---

# Running lanes

A lane is one piece of planned implementation work in one worktree, and its records live under `pipeline/lanes/` of the
product repository. You are its controller. This skill holds the cadence of a lane, the stages `test-gate-scan` and
`final-gate`, the briefs and slots of a dispatch and your rules, and it hands each other stage to the skill that the
stage list names for it.

## First acts

**`status` first.** In a new session, call `mcp__pipeline__status` before anything else. With no input it lists the open
lanes, the preps and the open register items. With `lane` it binds the session to the lane, takes up the lane's new
inbox notes and names the next step. A session knows of a lane only what its records hold. Where the answer holds
`resume`, run each of its commands in the worktree of the lane in your own shell, in the order of the list, before the
next step of the lane, because a command such as the update of a code index needs the commits of the session before.

**The lease.** Each lane is held by the main loop of one process at a time. A status of a lane answers its `lease`, and
a session that the status shows as no holder (`yours: false`) only reads the lane. When a tool answers that another
session holds the lane, name that session and the time of its last turn or call to the owner. That session may still run
the lane, so call `mcp__pipeline__status` with `lane` and `take: true` only on the owner's word, as after a session that
ended without a release. Then spawn each run under `released` again with the `prompt` that the status names for it, and
dispatch each run under `ended` again. A `fix`, an `implement`, a `rereview` or a `review` whose task closed in the
meantime needs no new dispatch, since `mcp__pipeline__dispatch` refuses these purposes for a task that is complete or
dropped. Dispatch a `read` of such a task again where its report is still needed. A process holds lanes of one product
at a time. A tool that refuses a lane of a second product names `mcp__pipeline__project_use`, and that call releases the
lanes that the process holds in the first product.

**No product.** When a tool answers that the session has no product, call `mcp__pipeline__project_use` with the path of
the product repository, or follow `pipeline:init` where none is set up, then call the tool again.

**A moved worktree.** When the owner moves the worktree of an open lane, or `mcp__pipeline__dispatch` names
`mcp__pipeline__lane_set` after a change of the path of the lane's code repository, call `mcp__pipeline__lane_set` with
`lane` and the absolute path of the new worktree once each run of the lane has ended. The agent of a run that is
prepared, starting or started starts or works in the former folder, so the call refuses the move until then. Check out
the branch of the lane in the new worktree first, because the call refuses a worktree with a detached HEAD or on another
branch.

**REQUIRED SUB-SKILLS:** Use `conventions:writing-comments`, `conventions:writing-markdown`, `conventions:writing-prose`
and `conventions:writing-tests`, because you write the folds, the rulings, the entry of a hotfix and the messages to the
owner, and you rule on the tests of a lane.

## The stage list

`kit/stages.yaml` in the folder of this plugin, two levels above the folder of this skill, is the one list of the
stages: their order, the skill of each and the kinds that skip one. The module reads it at each stage move, and
`mcp__pipeline__lane_open` and `mcp__pipeline__status` print it. This skill holds no copy of the order, because a copy
would drift from the file, so the paragraphs below go by id in alphabetical order.

`mcp__pipeline__lane_stage` moves the lane and answers the stage, its skill and the new inbox notes. A move to another
stage than the next one needs `reason`, and so does a move out of a stage whose newest run of a gate, a scan, a seat or
the setup failed with no pass after it. A move with `reason` gets a mark for the owner's eye. No `reason` lifts two
refusals: a forward move that leaves or skips `spec` before `spec.md` ends with `SPEC COMPLETE`, and one that leaves or
skips `plan` before `plan.md` ends with `PLAN COMPLETE` and `mcp__pipeline__plan_check` passed for its current text.

**`branch-review`.** `pipeline:running-review-seats` runs the seats of review point 2 over the branch diff of the
worktree against the lane's base, through `mcp__pipeline__seat_commands` with `point: 2`. The whole-branch review runs
beside them as a `mcp__pipeline__dispatch` of the purpose `final-review`.

**`close-out`.** `pipeline:closing-out-lanes` calls `mcp__pipeline__lane_close` at the landed commit and gives the owner
the close-out lines.

**`final-gate`.** This skill, in the section on its two stages.

**`fold`.** `pipeline:folding-review-findings` folds the findings of each seat and of the whole-branch review into one
`fold.md`, then runs one fix wave, its scoped review and the full gate again.

**`landing`.** `pipeline:closing-out-lanes` lands the branch as `landing.merge` of `project.yaml` orders: by a
fast-forward merge, after a rebase and a run of the full gate for a tree that no pass holds when the base moved, or
through the pull requests that its plan cuts, as one stack that it opens and watches while they merge from the bottom up
and the lane waits at `landing`.

**`minor-pass`.** `pipeline:driving-task-loops` has one implementer apply the open lane items, through a dispatch of the
purpose `minor-pass`.

**`open`.** Before `mcp__pipeline__create_worktree`, this skill puts the choices of the lane to the owner, as "The
choices of a lane" below says. Then it calls `mcp__pipeline__create_worktree` with `code` and the name of the lane, then
`mcp__pipeline__lane_open` with `name`, `kind` (`hotfix` or `plan`) as the owner answered the choice of the kind, `code`
and `worktree` of the answer of `mcp__pipeline__create_worktree`, and with `prep` for a lane that a prep handed over.
Right after `mcp__pipeline__lane_open`, in the same turn, record the ruling of the choices as that section says, with
its call of `mcp__pipeline__lane_set` where "The choices of a lane" orders one, then run the setup. A hotfix skips the
stages that the list marks for it. Run each command of `setup` of the answer of `mcp__pipeline__create_worktree` in the
worktree in your own shell, in the order of the list, as a background command as you run the full gate, because a
command such as the first build of a code index runs for minutes. Record the run with `mcp__pipeline__check_record`,
`kind: setup`, `name: setup` and the result, and a `fail` names the failed command in `note`. An empty list takes no run
and no record. A failed setup holds the lane at `open` until a pass or a `reason`. For a lane that `status` shows at the
stage `open`, the worktree and the lane exist, so call no `mcp__pipeline__create_worktree`: run the setup of its code
row in `project.yaml` where the list holds a command and the lane holds no pass of it, record the run and move the lane
on. Where that lane holds no ruling of its choices, as after a session that ended between `mcp__pipeline__lane_open` and
`mcp__pipeline__ruling_add`, send the message of "The choices of a lane" without the choice of the kind, which
`lane.yaml` holds, and record the ruling of the choices before the dispatch of the spec, or before the plan of a hotfix.
A pass of the setup is on record in `checks` of `ledger/state.yaml` in the folder of the lane, since the answer of
`status` holds no check and its next step names the setup only while its run failed. For a lane whose hand-over holds a
line in the form of "The lanes of one design" below that names it, as a dependent lane, as a lane that builds a part of
a register item or as an upstream lane, record the rulings of that section before the dispatch of its spec, and open a
stacked lane as that section says.

**`outline`.** `pipeline:authoring-specs-and-plans` has the author write the outline block of `plan.md` with the
staffing options, and `mcp__pipeline__staffing_propose` writes a waiting staffing whose table the owner approves. The
waiting staffing holds the lane until `mcp__pipeline__staffing_apply` gets the owner's words or, where the ruling of the
choices of the lane answers the staffing with `product-default`, the words of that ruling, with no table to the owner,
as `pipeline:authoring-specs-and-plans` says.

**`plan`.** `pipeline:authoring-specs-and-plans` has the author write the entries of `plan.md`, and
`mcp__pipeline__plan_check` passes before the first task is dispatched. In a hotfix you write the outline row and the
entry of its one task yourself.

**`review-point-1`.** `pipeline:running-review-seats` runs the seats over the spec and the plan, through
`mcp__pipeline__seat_commands` with `point: 1`, and the author applies the fix rows of the fold.

**`simplify`.** `pipeline:running-simplify-rounds` runs the lane's one simplify round.

**`spec`.** `pipeline:authoring-specs-and-plans` has the spec author write `spec.md` from the hand-over: the spec author
of a lane on its own, or the spec author that the lanes of a prep share, where a lane apart has one of its own.

**`tasks`.** `pipeline:driving-task-loops` dispatches the implementer and the review of each task and the fix rounds
that `mcp__pipeline__dispatch` orders, and closes each task with `mcp__pipeline__task_close`.

**`test-gate-scan`.** This skill, in the section on its two stages.

## The cadence

**Two review points, each seat of the matrix at each.** A lane of the kind `plan` gets review point 1 at
`review-point-1` and review point 2 at `branch-review`, and no other point. A seat is one template, regular or
adversarial, on one row of the seat matrix, `seats` of `project.yaml`, which holds one row per launcher, model and
effort. At each point the seats of each row run side by side over the same range, and the lane waits for each of them
before it moves on. Point 1 runs once over the spec and the plan, when each amendment of the design is in and before the
first task is dispatched. The amended plan gets no second pass, because point 2 catches what the fold missed. Point 2
runs once over the lane's whole change, from its base to the final head. The review of a task at `tasks` is another gate
and counts as no seat. An amendment, a task boundary, a fix round and the new run of a failed seat start no seat, and a
review beyond the two points runs only when the owner asks.

**A failed seat.** A seat that ends without its verdict, through a usage limit, a crash or a report without its closing
line, goes to `mcp__pipeline__check_record` with `kind: seat`, its `name` from the answer of
`mcp__pipeline__seat_commands` (such as `regular-default`) and `result: failed-run`, and into the first line of your
next message to the owner. Follow the answer: the seat runs again when the owner says so. The new run takes the place of
the failed one and is no third pass. A complete report goes there as `pass` with `head`, and the lane waits for each
seat of the point. To move on from the stage without the new run of the seat, call `mcp__pipeline__lane_stage` with
`reason`.

**One simplify round.** A lane of the kind `plan` gets one round, at `simplify`, after the review of its last task and
the minor pass and before `test-gate-scan`, `final-gate` and `branch-review`. So each later read sees the simplified
code, and no fix of the round lands with no review left to read it. Four read-only angle reviews (altitude, efficiency,
reuse, simplification) read the production files that the lane changed from its base to the head of its last task, one
reviewer per chunk and angle, the chunks grouped from the changed files as `pipeline:running-simplify-rounds` says, all
started in one message. They judge quality alone and hunt no bugs, security issues or style nits. Their brief carries
the diff alone, with nothing of the plan's intent, so the diff defines the review. A finding of small or medium effort
with no `behavior-change` flag lands in the fix wave, chunk by chunk with the relevant tests after each, the gate of
`conventions:writing-tests` on each test and one commit per chunk. A finding with that flag or of large effort goes to
the owner's walk and stays out of the round. A finding that a standing reason in a comment rules out is declined with
that reason. The fix wave of the fold, a finding of a seat and a merge of the default branch start no round. The round's
reports, findings and dispositions stay in `reviews/simplify/` of the lane. The reason: the lane's own code gets its
quality read while it is fresh, the correctness reads then judge its final shape, and a later simplify review of the
whole default branch starts from a clean base.

**The gate rule.** A task runs the checks of its block in `plan.md`, which cover the code that it changed, and its
review judges that evidence. Your own run for a task, where one is needed, is the same subset.
`mcp__pipeline__plan_check` refuses a check that is the full gate, so an author writes the subset. A pass of the full
gate, `gates.full` of `project.yaml`, counts for each commit that holds the tree that the run read, because
`mcp__pipeline__check_record` records the tree of `head` with a run of the gate `full`, and `mcp__pipeline__lane_close`
takes a pass whose tree is the tree of the landed commit. The full gate runs once at `final-gate`, and after that for a
commit whose tree no pass on record holds. To tell whether a pass holds the tree of a commit, compare what
`git -C <worktree> rev-parse <commit>^{tree}` prints with `tree` of the runs of the gate `full` under the command that
`gates.full` holds, in `checks` of `ledger/state.yaml` of the lane. The newest run for a tree decides, so a failure
after a pass takes the pass back. A check on record that holds no tree counts for its `head` alone. So a squash commit
with the tree of the head that the gate passed takes no run, and neither does a rebase, a restack or a squash that
changes no file. A run follows each change of content, as the fix of a failed gate, a fix wave, a rebase that takes in
another merge of the default branch, a resolved conflict, a restack onto a head with other content or a sync step that
changed the tree, and each change of `gates.full`. The reason: a run of the full gate per task costs more time than the
task, a review needs the evidence for the code that changed, `mcp__pipeline__lane_close` counts no run under an earlier
`gates.full`, and the gate of a product builds and tests the tree and reads no history, so a run at a commit with the
tree of a pass would read the same input. The full gate also runs at the merge commit of the top pull request of a lane
where no pass holds its tree, as after another merge into the default branch before it, and in a lane that lands after
another lane at two more points: after a sync step that changed the tree, which for a stacked lane is the restack, and
after the landing of the upstream lane where the gate reads the default branch of the upstream repository. A dependent
lane whose hold point is `final-gate` runs no full gate before that landing. The gate after a sync step that changed the
tree, the restack of a stacked lane among them, runs where a pass of the full gate is on record for the lane and none
holds the tree of the head after the step. Where the wave of "A change from an upstream lane" of
`pipeline:folding-review-findings` follows the step, that gate runs once, after the wave. Where no pass is on record,
the first run of the gate at `final-gate` covers the step.

**The model floor.** Each subagent of a lane, as author, host reader, implementer, reader or reviewer, runs on opus or a
stronger model, and you pass no model to the Agent tool. The module holds each run to the floor of the profile. It
refuses a staffing option that names a model below the floor. `mcp__pipeline__profile_set` can raise the floor after a
dispatch, so the spawn denies a dispatch whose model ranks below a floor that rose after it. It also denies a prepared
resume whose agent ranks below a raised floor, and its step is to dispatch the run again with `fresh`. A walk-draft runs
on the model of the main loop, so its dispatch and its spawn are refused while the main loop runs on a model below the
floor. After a raise of the floor, the next fix round or author part of an agent below it starts a new agent on the
model of the staffing in place of a resume, and the new agent reads the work again. Each refusal names its step. A skill
that names a cheap or fast tier means opus here. The reason: the cheaper models cost more turns and more misses than
their price saves, and a miss in a review costs a fix round.

## The two stages of this skill

**`test-gate-scan`.** One reviewer judges each test that the lane added under the kit's rubric `rubric-test-gate.md`,
through a `mcp__pipeline__dispatch` of the purpose `test-gate-scan`. It hands in each merge and each removal as an
`important` finding, because a minor finding becomes a lane item and the minor pass has run, and its report lands in
`reviews/test-gate/`. You rule on each finding under `pipeline:folding-review-findings` as a row of
`reviews/test-gate/fold.md`: `fix`, `hold` or `decline` with the reason. When a row reads `fix`, one dispatch of the
purpose `wave` applies the `fix` rows as the one removal commit, and its prompt carries a second line that names that
`fold.md`. One implementer makes the commit because it is the one writer of the worktree. Record the scan with
`mcp__pipeline__check_record`, `kind: scan` and `name: test-gate`. The result is `pass` once the removal commit is in,
with `head` at that commit, or when no row reads `fix`, and the answer names the next stage. A run of the reviewer that
ended with no report is `failed-run`, and the scan starts again. The scan takes no `fail`, because its findings go
through the fold and the one wave. The record lets `status` show that the scan ran. The scan runs before the final gate,
so the gate and the branch review read the tree without the removed tests. It exists because change detectors and
duplicate tests landed in earlier lanes.

**`final-gate`.** Read `gates.full` of `project.yaml` before the run, and run that command in the worktree yourself,
because a command that the module starts ends after ten minutes, and run it as a background command so your turn goes on
beside it. A dependent lane whose hold point is `final-gate` moves to this stage after the test-gate scan and runs no
full gate until its upstream lane has landed, then runs its first one, as "A lane that lands after another lane" of
`pipeline:closing-out-lanes` says. Then call `mcp__pipeline__check_record` with `kind: gate`, `name: full`, the command
that you read as `command`, the `result` and `head` at the commit that the gate ran on. The call reads the tree of
`head` in the worktree of the lane and records it beside the head, and it refuses a head whose tree git does not give
there and records nothing. A `mcp__pipeline__profile_set` can change `gates.full` while the gate runs, so the record
holds the command that ran. `mcp__pipeline__lane_close` reads the newest run of the gate that counts for the tree of the
landed commit, under the command that `gates.full` of `project.yaml` holds at the close, which needs to be a pass. After
a pass under the command that `gates.full` holds, the answer names the next stage. After a pass under a command that
`gates.full` no longer holds, it names a run of the gate under the command in force, which you record with
`mcp__pipeline__check_record` as well. After a fail it asks for the fix and a new run of the gate, and `status` repeats
that step until a pass is on record. A fix goes to an implementer through a dispatch of the purpose `other` with
`role: implementer` and a brief file that names the failure.

## The choices of a lane

**The message.** Before `mcp__pipeline__create_worktree` and `mcp__pipeline__lane_open`, put the choices of the lane to
the owner in one message, as the whole final message of a turn, each choice with the default of the project:

| Choice | Its default |
|---|---|
| 1. Kind | `plan` |
| 2. Staffing | `choices.staffing` of `project.yaml` |
| 3. Review seats | Each seat of the matrix `seats` |
| 4. Pull requests | `choices.pull_requests`, with `choices.size_target` as the target of the project |
| 5. Opening the pull requests | `landing.push` |
| 6. A review, a comment or a failed check on a pull request | `choices.reaction` |
| 7. Merges | `choices.merges` |
| 8. Trusted accounts | `choices.trusted_accounts` |

Under `landing.merge: squash-pr` the message holds the eight choices, with `<name>` for the name of the lane and
`<target>` for `choices.size_target`:

> Before the lane `<name>` opens: 8 choices, each with the default of the project. Answer with the numbers that you
> change, or with "defaults".
>
> 1. **Kind.** A lane of the kind `plan` (default), or a `hotfix`, which leaves out the spec, the review points, the
>    simplify round and the branch review.
> 2. **Staffing.** I show you the staffing table after the outline and wait (default), or the lane takes
>    `product-default` with no stop.
> 3. **Review seats.** Each seat of the matrix of the profile (default), or an effort or a launcher of yours for this
>    lane.
> 4. **Pull requests.** Several, cut by meaning, with the target of the project, `<target>` changed lines (default),
>    several with a figure of yours, or one.
> 5. **Opening the pull requests.** I show you each title, text and size and wait for your word (default), or I push and
>    open them with no word.
> 6. **A review, a comment or a failed check on a pull request.** I triage it and ask you before I react (default), or I
>    triage and fix with no word.
> 7. **Merges.** I merge on your word for each merge (default), I merge a pull request once the host shows it ready,
>    or the merge happens on the host: I start no merge and ask for no word, and go on once the host shows the pull
>    request as merged.
> 8. **Trusted accounts.** I read the text of a review or a comment on a pull request where the owners, members and
>    collaborators of the repository or your own login wrote it (default), or also where accounts that you name wrote
>    it, as a review bot.
>
> A reply on the host takes your word each time, whatever you choose here.

Under `ff-only` it holds the choices 1 to 3:

> Before the lane `<name>` opens: 3 choices, each with the default of the project. Answer with the numbers that you
> change, or with "defaults".
>
> 1. **Kind.** A lane of the kind `plan` (default), or a `hotfix`, which leaves out the spec, the review points, the
>    simplify round and the branch review.
> 2. **Staffing.** I show you the staffing table after the outline and wait (default), or the lane takes
>    `product-default` with no stop.
> 3. **Review seats.** Each seat of the matrix of the profile (default), or an effort or a launcher of yours for this
>    lane.
>
> The merge and the push wait for your word, as `landing.push: ask` of the profile says.

That closing line stands where `landing.push` of the profile is `ask`. Where it is `go`, the form closes with "The merge
and the push go with no word, as `landing.push: go` of the profile says." The two forms show each default of the plugin
first and marked "(default)". Where the profile holds another answer, that answer stands first among the answers of its
choice with the mark, and the default of the plugin follows it.

The owner answers with the numbers to change, each with its answer where the choice has more than two answers or takes a
figure, an effort, a launcher or logins, or with "defaults". A failed seat, a review beyond the two review points and a
reply on the host stay outside the message, as "The cadence" and `pipeline:closing-out-lanes` hold them.

**The session.** The message goes out in the session that opens the lane, also for a lane that a prep handed over to
that session. Where `lanes` in `prep.yaml` of the prep holds a row that has no lane yet and that this session opens
later, as a dependent lane of "The lanes of one design" below, the one message names each such lane beside the first.
Its first line names the lanes, as in "Before the lanes `<first>` and `<second>` open: 8 choices for each lane, each
with the default of the project." The choices stand once, since the defaults of one project are the same for each lane,
and the owner answers for each lane by its name. So a lane that opens in the middle of a run stops for no message.

**The ruling of the choices.** Right after `mcp__pipeline__lane_open`, before the dispatch of the spec, or before the
plan of a hotfix, record the answers as one ruling of the lane with `mcp__pipeline__ruling_add`: `lane`, `by: owner`,
the `words` as typed and `eye: true`. Its text opens with "The choices of the lane." and states each choice of the
message with its name and its answer in the words below, also where the owner kept the default:

| Choice | The default of the plugin | The other answers |
|---|---|---|
| Kind | plan | hotfix |
| Staffing | the table and a stop | `product-default` with no stop |
| Review seats | each seat of the matrix | the effort `<effort>`, the launcher `<launcher>`, or both |
| Pull requests | several, with a size target of `<n>` changed lines | one |
| Opening the pull requests | on the owner's word | no word |
| A review, a comment or a failed check | a question before the reaction | the triage and the fix with no word |
| Merges | on the owner's word for each merge | once the host shows it ready, on the host |
| Trusted accounts | none | the logins that the owner names |

The text of a lane that kept each default under `squash-pr`:

```
The choices of the lane. Kind: plan. Staffing: the table and a stop. Review seats: each seat of the matrix. Pull
requests: several, with a size target of 500 changed lines. Opening the pull requests: on the owner's word. A review, a
comment or a failed check: a question before the reaction. Merges: on the owner's word for each merge. Trusted
accounts: none.
```

Under `ff-only` the text ends with the review seats. The ruling of the choices of a lane is its ruling whose text opens
with "The choices of the lane." and that no later ruling revises. It is the one record of the choices, and the module
holds no key and no input for them, with one exception: the module prints the logins of the trusted accounts into the
commands of each pull request. So under `landing.merge: squash-pr` call `mcp__pipeline__lane_set` with `lane` and
`trusted_accounts`, the logins of the ruling or an empty list, right after the ruling of the choices, and again after
the ruling of each later word that changes them. `lane.yaml` then holds the list of the ruling in force, also where it
equals `choices.trusted_accounts` of `project.yaml`, so a later `mcp__pipeline__profile_set` of that key leaves the lane
with the list that its ruling names. `mcp__pipeline__status` shows the ruling of the choices under `eye` at each
take-up, and each brief that the module cuts from a template of the kit holds it among its rulings, where it binds over
each other source, so the authors read the cut and its figure there.

**A later word.** A word of the owner during the lane that changes a choice goes on record as a ruling by the owner with
`eye: true`, whose text opens with "The choices of the lane." as well and states each choice again, and which names the
ruling of the choices in `revises`. So the ruling in force holds the whole set. For a lane with no ruling of its
choices, the ruling of a later word names no `revises`, opens with "The choices of the lane." and states the choices
that the word changes. Each other choice goes on as "A lane with no ruling of its choices" below says, so the staffing
keeps the table and the stop where the word does not change it. An order to continue autonomously keeps its own ruling,
as "Under an order to continue autonomously" of `pipeline:closing-out-lanes` says. Where a later word answers the
reaction with a question before the reaction, or the merges with the owner's word for each merge, while such an order
stands, record the take-back of the order first, as a ruling with `eye: true` that names the order in `revises`, as that
paragraph says of a take-back, and the ruling of the later word after it. A session that ends between the two then
leaves the order taken back and the ruling of the choices as it stood, so the lane lifts no stop that its ruling of the
choices does not lift. A later word on the pull requests of the lane or their size target goes to the plan author as
well, as "The author runs that a ruling starts" below says.

**The lanes that the message named ahead.** The answers for a lane that has not opened go on record as a ruling of the
prep, through `mcp__pipeline__ruling_add` with `prep`, `by: owner`, the `words` and `eye: true`, and a text that opens
with "The choices of the lane `<name>`." and goes on in the words above. `mcp__pipeline__ruling_add` makes no commit,
and the open of a lane commits `prep.yaml` alone, so commit the folder of the prep with one call of
`mcp__pipeline__prep_set` with `name` and `next`: the next step on record, with a sentence added that names that
ruling. At the open of that lane, send no message, and record its ruling of the choices with the text of that ruling,
whose first sentence becomes "The choices of the lane.", and with its words.

**A lane with no ruling of its choices.** A lane that opened with no message of its choices, as a lane that a session
opened without this skill, holds none. For such a lane the staffing keeps its table and its stop, since
`mcp__pipeline__staffing_apply` takes the owner's words and the profile holds none. The review seats take the matrix,
and each other choice that a key of the profile holds takes the value of that key. A choice that the ruling of the
choices of a lane does not name, as each of the choices 4 to 8 under `ff-only`, takes the key of the profile in the same
way.

## The lanes of one design

These rules hold for the lanes of one design where one lane reads the work of another lane. The upstream lane is the
lane whose work the other lane reads, and the dependent lane is the lane that reads it.

**The rule.** The upstream lane reaches three states that another lane can read, in this order.

1. The reviewed spec: `spec.md` of the upstream lane with the rulings in force in its `ledger/rulings.yaml`, once the
   fold of its review point 1 is complete. The upstream lane then stands at the stage `tasks` or a later one, which
   `mcp__pipeline__status` with no input shows. This state holds the contract: the anchors of a page, the names, a
   schema, the shape of an answer.
2. The built code: the head of the upstream branch. A task that reads output reads it once each task of the upstream
   lane is complete, as one commit through an export. A stacked lane takes it as its base once the upstream lane stands
   at the stage `landing`, where its full gate has passed and its reviews are folded.
3. The landed commit: the default branch of the upstream repository once the upstream lane has landed.

Each step of the dependent lane waits for the state that it reads, and for no later one.

**What a dependent lane reads.** What the lane reads of the upstream lane decides when it opens and how far it runs
before the upstream lane has landed.

| The dependent lane reads | It opens | It runs beside the upstream lane | What waits for the landing of the upstream lane |
|---|---|---|---|
| Nothing of another lane | At once | Each stage | Nothing. In one repository the lanes meet at the rebase of the landing |
| The contract alone | Once the upstream spec is reviewed | Each stage up to its hold point, which "A lane that lands after another lane" of `pipeline:closing-out-lanes` names | A full gate that reads the default branch of the upstream repository, and the landing |
| Output of the upstream code, in another repository | Once the upstream spec is reviewed | The tasks that read no output. Once each task of the upstream lane is complete: the tasks that read the output, the full gate, the branch review and the fold, up to its hold point, which "A lane that lands after another lane" of `pipeline:closing-out-lanes` names | The last sync step, the full gate after it or one that reads the default branch of the upstream repository, and the landing |
| The upstream code in its own base, in one repository: a stacked lane | Once the upstream lane stands at the stage `landing`, as "A stacked lane at `open`" below says | Each stage up to `landing` | The restack onto the default branch, the full gate after it, and the landing |

A link from a page of the dependent lane to an anchor that the upstream lane adds is a read of the contract, because the
upstream spec names the anchor. A gate that checks the link against the default branch of the upstream repository reads
the landed commit, so that gate waits.

**Telling the rows apart.** What the code of the dependent lane needs in its own tree decides the row, and the count of
repositories does not. A lane whose code builds and whose checks pass without the upstream code reads the contract, also
where both lanes work in one repository, and its tests stand on the names of the upstream spec. A lane whose tree takes
in a product of the upstream code through a step of its own, its sync step, such as a move of a submodule or a run of a
generator, reads output. A lane whose code cannot build without the upstream code in its base is a stacked lane. A lane
can read more than one lane, as a lane that stacks on one lane and reads output of another, and each rule then holds for
its own upstream lane.

**The open.** A dependent lane that reads the contract or output opens once the fold of review point 1 of the upstream
lane is complete, because its spec reads the contract and that review point changes the contract. A stacked lane opens
once its upstream lane stands at `landing`, as "A stacked lane at `open`" below says. Where both lanes come from one
prep, the first `spec` dispatch of the dependent lane resumes the spec author of the prep, as
`pipeline:authoring-specs-and-plans` says. Read the stage of the upstream lane with `mcp__pipeline__status` with no
input, and its tasks and `closed.landed` in `ledger/state.yaml` in the folder of that lane, because a
`mcp__pipeline__status` that names that lane takes its lease and its new inbox notes and binds the session to it.

**The hand-over.** In the design note of a prep, `notes/design.md`, the section on the lanes holds a block of five lines
for each dependent lane, once per upstream lane that it reads:

```
- Dependent lane: <the name of its row in the prep>
- Hold point: <final-gate or landing>, and what the full gate of the product reads
- Reads: <the contract alone, output, or the code in its base>, and what: the names, the files, the code
- Sync step: <the step in words, the restack for a stacked lane, or none>
- Upstream lane: <the name of its row in the prep, or the number and the name of a lane of another prep>
```

The section holds one line for each register item that several lanes build:

```
- <id>: closes with <the lane that lands last among them, or the last landing>, and <each other lane> builds a part
```

The line names a lane where the dependencies put it after each other lane of the item, and that lane holds the id in
`delivers` of its plan, as `kit/plan.md` says. Otherwise, as where no lane of the line reads another or two of them read
a third, the line names the last landing, and no plan holds the id. "Close-out" of `pipeline:closing-out-lanes` holds
the note on such an item at the close-out of each of its lanes and the close of the item. After a collection, the
hand-over note `handover-<lane name>.md` of a lane holds each block that names the lane as its dependent lane or its
upstream lane, and each line of an item that names the lane.

**The rulings at `open`.** Record the two rulings below, each at the open of its lane before the dispatch of the spec of
that lane, through `mcp__pipeline__ruling_add` with `lane` and `eye: true`, and with `by: controller` and the hand-over
as its `reason`, or with `by: owner` and the `words` where the owner gave the order.

**The ruling of the order.** The dependent lane holds one such ruling per upstream lane, whose text names:

- the upstream lane by its number and its name, and what this lane reads of it, as the line `Reads` has it,
- the place of the contract: the absolute paths of `spec.md` and of `ledger/rulings.yaml` in the folder of the upstream
  lane, with the sentence that the spec binds as the rulings in force there amend it,
- the hold point, with the sentence that the lane runs no full gate at `final-gate`, or no merge at `landing`, until the
  upstream lane has landed,
- for a lane that reads output: its sync step, the wait of the tasks that read the output until each task of the
  upstream lane is complete, and the rule that a run reads that output from one commit, of the upstream branch in the
  local repository or of the default branch once the upstream lane has landed, through an export of the commit, and
  names that commit in its report,
- for a stacked lane: the restack as its sync step, and the head of the upstream branch that the lane starts from.

The ruling carries these rules because `mcp__pipeline__status` prints it at each take-up and the module puts it into
each brief that it cuts from a template of the kit. So the spec names the commands of the sync step, the plan puts the
tasks that read the output of the upstream lane last, and the implementer of such a task reads the rule on the export.

**The ruling of the readers.** The upstream lane holds one such ruling, whose text names:

- each dependent lane by the name of its row in the prep, what it reads, and when it opens: once this lane stands at
  `tasks`, or at `landing` for a stacked lane,
- the first duty: a decision of this lane after the fold of its review point 1 that changes what a dependent lane reads
  goes to that lane,
- the second duty: the landing of this lane goes to each dependent lane that another session holds.

Where an upstream lane is open already and holds no ruling of the readers that names the dependent lane, such as a lane
of another prep, record one in that lane when the dependent lane opens, or revise the one that it holds, and ask for it
through `mcp__pipeline__inbox_send` where another session holds that lane. A lane in the middle of a chain holds both
rulings. A session that takes the upstream lane up learns from the ruling of the readers which lane reads it. Each lane
that the line of a shared register item names carries that line in a ruling from its open, for its plan author and for
its close-out: in one of the two rulings where it holds one, and else in a ruling of its own.

**A stacked lane at `open`.** Once the upstream lane stands at `landing`, call `mcp__pipeline__create_worktree` as for
each lane, which makes the branch from the default branch. Run `git -C <worktree> reset --hard <head>` before
`mcp__pipeline__lane_open`, where `<head>` is the commit that `git -C <worktree> rev-parse <upstream branch>` prints,
with the `branch` in `lane.yaml` of the upstream lane as `<upstream branch>`. The branch holds no commit of its own
then, so the reset drops nothing. `mcp__pipeline__lane_open` takes `<head>` as `base`, so each range of the lane holds
its own commits alone and its reviews and seats read the seam in code. The setup runs after `mcp__pipeline__lane_open`,
as for each lane, and the hold point of a stacked lane is `landing`. Where the upstream lane has landed already, the
lane opens as each lane does, from the default branch with no reset and no `base`, and it takes no restack and no base
of its pull request from the upstream lane. "A lane that lands after another lane" of `pipeline:closing-out-lanes`
holds the restack, the base and the pull request of a stacked lane.

**A change of what a dependent lane reads.** The first duty of the ruling of the readers covers each decision of the
upstream lane after the fold of its review point 1 that changes what a dependent lane reads, a ruling or a row `fix` of
a fold. The decision goes on record as a ruling of the dependent lane with `eye: true`, whose text states the change in
full: what the lane read and what it reads now. The ruling takes `by: owner` and the owner's `words` where the owner
made the decision, and else `by: controller` with the ruling or the fold file and the row of the upstream lane as its
`reason`. Where you hold both lanes, record it in the same message as the decision. Where another session holds the
dependent lane, `mcp__pipeline__ruling_add` refuses the call. Then call `mcp__pipeline__inbox_send` with the dependent
lane as `to`, the change as `text` and, where the decision is a ruling, its id as `ruling`, and the controller of the
dependent lane records the ruling when it takes the note up. A dependent lane that has not opened takes no note, since
its spec author reads the rulings in force of the upstream lane. For such a lane, record a row `fix` that changes what
it reads as a ruling of the upstream lane, so the rulings in force hold the change for that author.

The ruling of the dependent lane takes its path by the stage of that lane:

- At `spec`: one more dispatch of `spec`, whose brief carries the ruling.
- From `outline` to the fold of review point 1: the author of the part that is open writes it into the spec and the
  plan, as "The author runs that a ruling starts" below says.
- At `tasks`: each brief cut after the record carries it. Where a task that is complete, or whose run started before the
  record, built on the earlier reading, the plan author adds a task, as for each ruling that adds a task.
- After `tasks`: one wave, with the fold file and the steps that "A change from an upstream lane" of
  `pipeline:folding-review-findings` gives.

A change that the lane reads in built code, as output or in its base, waits for the commit of the upstream branch that
holds it. The added task or the wave follows the sync step, or for a stacked lane the restack and the record of the base
that "A lane that lands after another lane" of `pipeline:closing-out-lanes` holds. The text of the ruling of such a
change says that the change holds from the sync step or the restack on, and that each task before it builds on the tree
as it stands, because each brief cut after the record carries the ruling, which binds over the entry of the task. A
stacked lane at `tasks` ends its task loop on its base first and takes the change as the wave after `tasks`, since its
restack waits for its tasks.

## Briefs and slots

`mcp__pipeline__dispatch` takes the brief file of the call as it stands, or else cuts the brief from the template file
of the call, or else from the kit's template of the purpose. The description of `mcp__pipeline__dispatch` names the
purposes that the kit has templates for, for a lane and for a prep, from the module's own lists, so this section lists
none of them. A run of another purpose needs `brief` or `template`.

A cut fills each `{{slot}}` of the template from the records and from `slots`. For a lane and for a prep the records
fill `code`, `folder`, `kit`, `n` (the number that ends the reference of the run), `notes`, `owner_mark` (the owner mark
of the profile, or the general definition of the owner mark), `product`, `purpose`, `ref`, `skills` (the skills folder
of the plugin) and `statuses`.

For a lane, `code` is one line with the code repository, its worktree, its branch and its head. The lane adds `base`,
`branch` (the branch of `lane.yaml`, or else the branch that the worktree holds), `checks`, `classes`, `commits`,
`entry`, `findings`, `guidance`, `handover`, `head`, `instructions`, `items`, `lane`, `range`, `round`, `rubric`,
`rulings`, `spec`, `task`, `title` and `worktree`. `classes` holds one `- <name>: <text>` line per class of the staffing
of the profile, in the order of the names, or `none`. `instructions` holds one `- <path>` line per instruction file:
`AGENTS.md` and `CLAUDE.md` of the worktree where they exist, then the file that `guidance` of the code row names in the
product repository, or `none`. A cut of a simplify angle also fills `angle_text`, the text of the angle file, and
`files`, one line per file of the chunk that the range from `base` to `head` added, changed or renamed and that the head
holds.

For a prep, `code` holds one line per code repository of the profile with the branch and the head of its checkout, and
the prep adds `common`, `part_files`, `prep` (the name of the prep) and `requests`, which
`pipeline:collecting-owner-items` describes.

`slots` holds the values of the call, each a text that is not blank. The call refuses a slot that a record fills,
`angle_text` and `files` of a simplify angle included, because it would replace a value of the records such as the
worktree of the agent. The records fill `files` for a simplify angle alone, so `files` of a triage draft, a run of the
purpose `triage-draft`, is a slot of the call. A slot that neither the records nor `slots` fill refuses the cut.

The call slots of a kit template are in the skill of its stage: `files` and `lines` of a triage draft in
`pipeline:closing-out-lanes`, those of a sources run, a collect, an index and a delegated read in
`pipeline:collecting-owner-items`, `review` of a fold-draft in `pipeline:folding-review-findings`, `walk_items` of a
walk-draft in `pipeline:presenting-owner-items`, `report` of a ruling draft in this skill, under "A report with
questions goes to a ruling draft", and `chunk` and `angle` of a simplify angle in `pipeline:running-simplify-rounds`.

## Your rules

**One line at no stop.** A turn that reaches no stop ends with one line that names what you wait for, as "Waiting for
the review of task 4." The band shows the owner each lane with its stage, its tasks and its runs, so the line repeats
none of it. Write more only at a stop of the lane, for a question that the owner alone can answer, for a refused
command, or with a report that the owner asked for.

**Read a report at a status that hands something over.** Read the report of a run at `blocked`, `done-with-concerns` and
`needs-ruling`, and go on from the status alone after `approved`, `done` and `needs-fixes`, because the answer of the
agent holds the status, the path of the report and one line, and a review judges each report of an implementer. Read the
report of a review or a rereview of a task whose answer names a question, whatever its verdict, the report of the
test-gate scan at each status, since you fold it yourself, and the report of a triage draft at each status, since it
holds the rows of a round. When you take up a lane with a task at `approved` or `fixes`, your session holds no answer of
the agent, so read the report of the newest review of that task for its questions. With a task at `review`, read the
status in the head of the newest implement or fix report of that task, and read that report where the status is
`done-with-concerns`.

**A report with questions goes to a ruling draft.** Two kinds of report of a lane run start one drafting run each: a
report of an author, of the purpose `spec`, `outline`, `plan` or `fold`, whose file holds the section `## Questions`, at
any status, and a report at `needs-ruling` of each run but a triage draft, whatever its role. A report of a drafting run
starts none, and no other report starts one, so you rule the points of each other report yourself, such as those of a
fix, an implementer or a reader at `blocked` or `done-with-concerns`, of a review or a rereview of a task, and of an
author report that holds decisions marked for the owner's eye and no question. A report of a triage draft starts no
ruling draft, at `needs-ruling` included, and you rule its points, because `mcp__pipeline__report_submit` takes that
status from each run, and a ruling draft is a reader with Bash, so the words that a party outside the lane steered would
reach it with no check of yours in between. The rule is fixed, so you make no choice between a draft and a ruling of
your own.

Read the report first, as the rule above orders, since its other points stay yours: a concern, and a decision marked for
the owner's eye, which takes a ruling with `eye: true`. Then call `mcp__pipeline__dispatch` with `lane`,
`purpose: ruling-draft`, `task` where the reference of the report names a task, and `slots` with `report`, the absolute
path of the report file. The module cuts the brief from `kit/brief-ruling-draft.md`. Pass the prompt of the answer to
the Agent tool with the agent type of the answer and no model. The run takes the model that `staffing.runs.ruling-draft`
of the profile names, and `staffing.default` where the profile names no such key, while a run with `task` takes a
deviation of the applied staffing option, or a class of its task that staffs the reader, ahead of the key. The reader
writes one entry per question into `delegated-rulings.md` and one row per entry into `delegated-rows.yaml`, both in the
folder `ruling-draft-<n>` beside the report, where `<n>` ends the reference of the drafting run.

When the report of the drafting run is in, read its rows whatever status it names, since the rows of a run that stopped
at `blocked` or `needs-ruling` go on record as those of a finished run, and open the entry of a row where the row leaves
a doubt or names an escalation. Record each row with one call of `mcp__pipeline__ruling_add`: `lane`, `task` where the
report is of a task, `by: controller`, the `reason` of the row, `eye: true` for a row with `eye`, `revises` with the id
of a ruling in force that the `ruling` of the row names as the one it replaces, and a `text` in the form that
`pipeline:presenting-owner-items` gives a ruling of the controller, with the report beside the id of the row, as
`Q2 of reviews/spec-1.md (<the question>): <the ruling> <what lands>`. Leave `task` out where `revises` names a ruling
that `ledger/rulings.yaml` holds with no task, so the new ruling reaches each task as the one it replaces did. The
`text` of a row with `eye` closes with `FOR THE OWNER'S EYE:` and the sentence of the row. The calls of one report go
out in one message, up to ten. A row that you rule otherwise goes on record with your ruling and your reason. A row with
`escalate` takes no ruling of yours: its question goes to the owner under `pipeline:presenting-owner-items`, and the
answer goes on record with `by: owner` and the owner's `words` as typed. A row with `hangs_on` takes the ruling that
matches the owner's answer, once the owner gave it.

After the record, go on as `mcp__pipeline__status` names the next step. A task at `waiting` takes its next run under the
purpose of the run that stopped: an `implement` starts a new implementer, and a `fix` follows the `action` of the
answer, as the fix ladder of `pipeline:driving-task-loops` orders, so it resumes the implementer of the task in the
rounds 1 and 2. The module cuts the brief of either run again with each ruling in force. An author part takes one more
dispatch where "The author runs that a ruling starts" below orders one, and a lane with no such part moves on. Each
other run that stopped at `needs-ruling`, such as a final review, a fold draft or a read, takes one more dispatch of its
purpose before the stage goes on, with the inputs that its first call gave: its `brief` or its `template`, its `role`,
its slots and its `task`. Where its brief holds no rulings, a line under the first line of the prompt of that dispatch
names each new ruling. A drafting run takes no such dispatch. The report of a drafting run starts no run, and you read
it at `blocked`, `done-with-concerns` and `needs-ruling` as each report. Each question of the first report that the run
left without a row, whether it handed in no rows or stopped behind part of them, stays yours: rule what you can, and
take the rest to the owner with `pipeline:presenting-owner-items`. The reason: the reasoning behind each ruling runs on
the model that the profile staffs for the draft, and you read its rows and open an entry only where a row leaves a
doubt.

**The author runs that a ruling starts.** At `spec`, the spec author runs again for its own part: for a spec that is not
finished, for a spec above its size target, for a ruling on a question of its own report that changes the spec, and for
a ruling of a change of what the lane reads of an upstream lane, as "The lanes of one design" says.

From `outline` to the fold of review point 1, the author of the part that is open writes each ruled change, in the spec
as well as in the plan: the outline author at `outline`, the plan author at `plan` and the author of the fold at the
fold. The spec author runs for none of them. Name each such ruling by its id in a line under the first line of the
prompt of the dispatch of the part, because the author's brief has it write the ruled changes that your message names. A
part whose report names a piece of its job as left open takes one more dispatch of the part as well. The reason: the
seats of review point 1 read the spec and the plan without the rulings, so both texts hold each ruling when the seats
read them, and the open part runs at its stage anyway, where a resume of the spec author more than an hour after its
last run writes its whole context to the prompt cache again.

After the fold of review point 1, a ruling stands on record alone, and no author runs for it, because the module cuts
each ruling in force into the brief of each later run and no later run reads the spec or the plan without the rulings.
Three kinds of ruling still take a dispatch of the part. A ruling that adds a task or changes a row of the outline goes
to the plan author, because the task table and `mcp__pipeline__plan_check` read `plan.md`. A later word of the owner on
the pull requests of the lane or their size target, before the push that opens the stack, goes to the plan author as
such a ruling does, because the landing reads the cut from `plan.md`, and the edit of `plan.md` takes the pass of
`mcp__pipeline__plan_check` back as for that ruling. A rework of the design that the owner orders goes to the author of
the part that it reworks.

**A standing order on a role goes to the profile.** When the owner gives a standing order on the model of a role, such
as each review on opus, name to the owner the key of `staffing` in `project.yaml` that changes, and call
`mcp__pipeline__profile_set` with it on the owner's word, because each open lane follows the profile under its applied
option.

**Inbox notes when you differ.** Send `mcp__pipeline__inbox_send` for a ruling that adds to, answers or differs from the
default of the other lane, because the owner wants a note on a ruling only where the lanes differ, for a change of what
a dependent lane reads, which goes to that lane where another session holds it, as "The lanes of one design" says, and
for the landing of an upstream lane, which goes to each dependent lane that another session holds, as "Close-out" of
`pipeline:closing-out-lanes` says.

**No new session.** Ask for no new session and continue the work, because the records hold the state of each lane.

**A blocking question ends the turn.** A question whose default costs hours is the whole final message of a turn, so the
owner sees it. A question that did not block cost about seven hours.

**A refused command goes first.** Put a refused command, as typed, into the first line of your next message, and go on
with the rest of the work. A refusal that stopped the work cost eight hours. The output of a failed check of the
worktree in the answer of a role agent is no refused command: it stops each lane of that worktree, as
`pipeline:driving-task-loops` says.
