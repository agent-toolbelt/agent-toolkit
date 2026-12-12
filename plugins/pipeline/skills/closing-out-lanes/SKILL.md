---
name: closing-out-lanes
description: Use when a lane of the plugin `pipeline` reaches the stage `landing` or `close-out`, once the full gate passed at its final head and the fold of its branch review is complete.
---

# Closing out lanes

At `landing` you merge the lane's branch into the default branch of its code repository. At `close-out` you close the
lane's records at the landed commit and give the owner the close-out message. The cadence and your rules are in
`pipeline:running-lanes`.

## Landing

Call `mcp__pipeline__status` with `lane` first. It names the HEAD of the worktree, the next step and, under `code_path`,
the path of the lane's code repository resolved against the product repository, which is the `<code path>` below. Take
it from there in place of the `path` in `project.yaml`, because that path can be relative to the product repository, and
a git command reads a relative path from the folder of your session, which can lie in another checkout. `lane.yaml` of
the lane names its worktree. The `<lane branch>` below is the branch that the worktree has checked out, as
`git -C <worktree> branch --show-current` prints it, because `lane.yaml` holds no branch for a lane whose worktree had a
detached HEAD at `mcp__pipeline__lane_open`. `landing` of `project.yaml` names how the lane lands.

**A fast-forward merge.** The lane lands by this merge alone, because it gives the default branch the commits that the
gate and the reviews read, with no merge commit. Before the merge, check that the checkout at `<code path>` has the
default branch checked out, because the merge goes into the branch that the checkout holds. Then merge with
`git -C <code path> merge --ff-only <lane branch>`.

**When the base moved.** When `git -C <worktree> merge-base --is-ancestor <default branch> HEAD` fails, another lane
landed first and the merge cannot go fast forward. Close each task of the lane that is neither complete nor dropped with
`mcp__pipeline__task_close` before the rebase, because a rebase changes the commits that a task has on record, and
`mcp__pipeline__task_close` then refuses the task. Rebase the lane's branch onto the default branch in the worktree
yourself while no run of the lane is active, because a clean rebase decides nothing on the content. A rebase that stops
on a conflict is aborted, and the conflict goes to an implementer through a `mcp__pipeline__dispatch` of the purpose
`other` with `role: implementer` and a brief file that names the conflicting paths. After the rebase, read `gates.full`
of `project.yaml` and run that command again as the stage `final-gate` of `pipeline:running-lanes` orders, and record it
with `mcp__pipeline__check_record`, `kind: gate`, `name: full`, the command that you read as `command` and `head` at the
new HEAD. `mcp__pipeline__lane_close` reads that pass at the landed commit, and a pass at the old head no longer names
the commit that lands. A run of the gate under an earlier `gates.full` of `project.yaml` does not count either, because
`mcp__pipeline__lane_close` counts a run only under the command that `gates.full` holds at the close.

**The owner's word.** With `landing.push: ask`, the merge and the push wait for the owner's word for this lane. Show the
owner the two commands with the lane's number, and wait. A word for another lane does not count, because the owner gives
it for the state of that lane. Record the word with `mcp__pipeline__ruling_add`, `lane`, `by: owner`, a `text` such as
`Land lane 012` and the `words` as typed, because a later session knows of the lane only what its records hold. Then
merge, and push the default branch to the remote that it tracks.

**A refused merge or push.** A merge or a push that the harness refuses goes to the owner as the exact command in the
first line of your next message, under the rule on a refused command in `pipeline:running-lanes`.

After the merge, move the lane with `mcp__pipeline__lane_stage` and `to: close-out`.

## Close-out

Call `mcp__pipeline__lane_close` with `lane` and `landed`, the commit that the default branch holds after the merge.
After a fast-forward merge that is the lane's HEAD.

**What the close does.** It closes each register id in `delivers` of a complete task that the register holds as open or
assigned, with the lane and the landed commit, and leaves an id in another state as it is. It opens each register item
assigned to the lane that no complete task delivered, with no target and a history line that names the close, and
answers their ids under `opened`, so you find such an item among the open items of the register at the next collection
with `pipeline:collecting-owner-items`. It files each lane item that is still open as a register item of the kind
`residual`. It ends each prepared dispatch of the lane, since no such run can start once the lane closed. It records the
close in the lane's state with a journal line and commits the lane with the register files. It keeps the lease of your
session until the next turn of your main loop counts in the use of the lane.

**What it refuses.** It refuses a lane that closed already, and a lane with a task that is neither complete nor dropped,
which you close first with `mcp__pipeline__task_close`. It refuses a `landed` that is no commit of 7 to 40 lowercase hex
digits, as `git rev-parse` prints it, because a branch name keeps its name while commits land on it. It refuses a lane
with a complete task when the newest run of the gate `full` in its checks at `landed` under the command that
`gates.full` of `project.yaml` holds at the close is no pass, or no run is on record there, so a failure after a pass at
the same commit counts. Run the gate at the landed commit and record it, or take the missing gate to the owner. Record
the owner's answer with `mcp__pipeline__ruling_add`, `lane`, `by: owner`, a `text` and the `words` as typed, and call
`mcp__pipeline__lane_close` again with the id of that ruling as `ruling`. That ruling must be the owner's word on a
close without the gate, so the ruling of the landing word does not serve for it, although the module takes each ruling
of the owner with words. A close by such a ruling gets a journal line marked for the owner's eye. It refuses a lane with
a complete task that has no block in `plan.md` that reads, as after a hand edit that follows the last pass of
`mcp__pipeline__plan_check`, since the close cannot read which items the task delivered, and it lists the faults of that
task. Repair the entry of the task in `plan.md` so that its block reads, and call `mcp__pipeline__lane_close` again. It
refuses a lane whose `ledger/journal.yaml` or `ledger/rulings.yaml` does not read as a list, as after a hand edit that
broke an entry, and leaves the lane open. Repair the file by hand, and call `mcp__pipeline__lane_close` again.

**The close-out message.** The answer of the tool is the close-out message, and you pass it to the owner as it stands:
the landed commit, each filed point with its register id (`open_points`), each id of `delivers` that the close left with
its state (`not_closed`), the ids of the register items of the lane that no task delivered, which the close opened
(`opened`), the rulings marked for the owner's eye (`eye`), the journal lines marked for it (`eye_journal`) and the
token use. The journal marks a close of a task or of the lane by a ruling, a dispatch of a writer that a reason let past
another writer run of its worktree, a move to another stage than the next one, a move with a reason past failed checks,
each of which its line names, a move of the lease by `take` with the claims that it released, the claims that the
release of a lease at the end of a session released and a start on a model of another rank than the staffed one. The
owner reads the lane's open ends there, so a summary of your own would drop what the records hold.

**The worktree and the branch.** Remove the worktree and delete the lane's branch only after `mcp__pipeline__lane_close`
answered, because a refusal of the tool can still need a fix in the worktree. Use
`git -C <code path> worktree remove <worktree>`, because git knows the worktree from its code repository alone, and
`git -C <code path> branch -d <lane branch>`, which refuses a branch that the default branch does not hold.

## Stops

- At `landing`, before the merge and the push, while `landing.push` is `ask` and the owner gave no word for this lane.
- At `close-out`, after the close-out message and the removal of the worktree and the branch.
- At a question that the owner alone can answer, which is the whole final message of a turn, as `pipeline:running-lanes`
  orders.
