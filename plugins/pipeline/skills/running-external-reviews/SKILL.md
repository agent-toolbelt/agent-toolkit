---
name: running-external-reviews
description: Use when the user asks for a codex code review, a codex adversarial review, a review by an external CLI through a seat launcher, or a regular or adversarial review seat over a branch, a commit range, or uncommitted changes, with or without a named effort level, model or row of the seat matrix.
---

# Running external reviews

An external review is one run of the seat runner `run-seat.sh` per seat, and `mcp__pipeline__seat_commands` prints the
call of each run. A seat is one template on one row of the seat matrix, and the seats of a request run side by side. The
runner starts a headless CLI process through the seat launcher of the row, with the seat's template from the folder
`seats/templates/` of the plugin as the system prompt. The row names the model, and where it names none the launcher
sets it. A seat never runs as an in-session subagent, so the run takes no Agent tool dispatch, no model override, no
effort text in the prompt, no hand-written review prompt, and no `/codex:review` or `/codex:adversarial-review` slash
command. Those commands run the Codex CLI, a different mechanism, and are not a substitute or a cheaper alternative.
Nothing in the codex plugin or in `~/.codex/config.toml` affects a seat, so there is nothing there to read before a run.

The runner's seat argument picks the template, `adversarial.md` or `regular.md`, and its effort argument sets the effort
of the run, one of `low`, `medium`, `high`, `xhigh` and `max`.

**The seat matrix.** `seats` of the project's profile holds the matrix, one row per launcher, model and effort. A row
has a `name`, a `launcher` and an `effort`. It can also name a `model`, which the runner hands to the launcher, and its
`templates`, without which it runs both. Outside a project the matrix is the one row `default` with the launcher
`default` and the effort `max`. The tool answers one run for each template of each row, and it names each seat
`<template>-<row>`, such as `regular-default`. You do not read the profile for the rows, because the answer of the tool
holds each seat. The tool refuses a row that the matrix lacks and a call whose rows run none of its templates. Give the
user the line of such a refusal, and pick no other row or template on your own.

**The launcher.** A seat launcher is an executable file that the user installed in the folder `seat-launchers` of the
config folder of Claude Code, and its file name is its name. The config folder is the folder that `CLAUDE_CONFIG_DIR`
names where the environment of the session sets it, and `~/.claude` otherwise. Each seat starts through the launcher of
its row. A request that names a launcher runs each of its seats through that one, and the model of a row then stays
behind, because another launcher need not serve it. Such a request passes a model of its own as `model` where the user
names one. The tool refuses a launcher that is not installed, before it writes anything, with a line that names the
launcher, its path and the launchers that are installed. Give the user that line in the first line of your next message
and say that no seat started. Pick no other launcher then, because the user decides which launcher a seat runs through.

**One effort per request.** The effort the user names applies to every seat that request dispatches, wherever in the
sentence it appears. A request that names no effort passes none, and each seat runs at the effort of its row. A request
that names `low`, `medium`, `high`, `xhigh` or `max` runs each seat at that effort. "Lighter", "cheaper", "quick" or
"don't burn the expensive model" name no effort and run each seat at the effort of its row, because the user decides the
effort of a seat and a lighter pass is a different request. Say so, and offer what the user can name for a lighter pass:
a lower effort, or the template `regular` alone. Per-seat efforts apply only when the user names one for each seat.

**Which seats.** "Codex review" or "code review" is the template `regular`. "Adversarial review" is the template
`adversarial`. "Both", "the review seats", or a bare "review it" runs both. Each template of the request runs on each
row that lists it. A request runs fewer rows only when the user names the rows or their models. Start every seat of one
request in a single message so they run concurrently.

## Scope

Resolve the scope with read-only git before dispatching. When the user named no scope, tell them which one you picked.

**Working tree diff** when the user asks about uncommitted, staged, or working-tree changes, or when they named no scope
and `git status --porcelain --untracked-files=all` prints anything. It covers staged, unstaged and untracked files
against HEAD.

**Branch diff against a base** when the user names a branch, a base ref, or a range, or when they named no scope and the
tree is clean. The base is the ref they named; otherwise it is the default branch: `origin/HEAD` where set, else `main`,
`master`, or `trunk`, whichever exists.

**Nothing** when the working tree is clean and the range is empty. Say so and dispatch nothing.

Collect the inputs with `git -C <repository>`:

| Input      | Command                                          |
|------------|--------------------------------------------------|
| repository | `git rev-parse --show-toplevel`                  |
| merge-base | `git merge-base HEAD <base>`                     |
| head       | `git rev-parse HEAD`                             |
| commit log | `git log --oneline --reverse <merge-base>..HEAD`  |

## The dispatch

The block below is the whole prompt for a seat of the template `regular`. It carries scope only. The templates already
tell the seat how to run git, that it is read-only, and how to end its report, so the prompt repeats none of that.

```
Repository: /abs/path/to/repo
Target: branch diff against master
Base ref: master
Merge-base: 9e8ee3fc346e532a035f6b681dc4273fb40d41f2
Head: d6f2b7fdd617b5862626fbe6bb4444c745216997
Commit log, oldest first:
3c361ad Retry 429 responses in transport
d6f2b7f Cap retries at three
```

A seat of the template `adversarial` takes the same block plus one closing line, `Focus: <the focus text the request
carries, verbatim>`, or `Focus: none` when it carries none. A focus names what to attack: a file, a function, a failure
class. A focus you add on your own, from what you know about the change, steers the seat, and a seat cannot refuse the
framing it is handed. The rows share the block of a template.

For a working tree diff the block reads:

```
Repository: /abs/path/to/repo
Target: working tree diff
Base ref: HEAD
Merge-base: d6f2b7fdd617b5862626fbe6bb4444c745216997
Head: uncommitted; the staged, unstaged and untracked changes against HEAD
Commit log: none
```

Call `mcp__pipeline__seat_commands` with `repo`, the absolute path of the repository, `base`, the base ref, and `head`,
the head of the range. For a working tree diff, `head` is `working-tree` and the call takes no `base`. The path is the
top of the checkout as `git rev-parse --show-toplevel` prints it, because `run-seat.sh` refuses another folder with
exit 2. Add these inputs where the request calls for them:

- `effort`, when the request names an effort.
- `focus`, with the focus text, when the request carries one.
- `launcher`, with the name of the launcher, when the request names one, and `model` with it when the request names a
  model for that launcher.
- `rows`, with the list of the names of the rows, when the request names rows or their models.
- `seats`, with the one word `regular` or `adversarial`, when the request runs one template.

A request that names an effort for each seat takes one call per seat. The tool writes both blocks of a working tree diff
itself. The answer holds `seats`, the name of each seat of the call, and `commands`. For a branch diff, the first
command calls `make-seat-blocks.sh`, which writes both blocks, and the README in the folder `seats/` of the plugin
documents its arguments. Each other command starts one seat and writes its report to `<name of the seat>.md`:

```
bash <plugin root>/seats/run-seat.sh <launcher> <regular|adversarial> <low|medium|high|xhigh|max> <block-file> <report-file> [<model>]
```

Run each command as printed, by its absolute path as the bare command, one call per command, with no leading `cd`, no
`; echo` suffix and no `&&` chain, so its allow rule matches and the call never reaches the classifier. Where the answer
calls `make-seat-blocks.sh`, run that call first and wait for it, then each seat with `run_in_background`.

**Intent stays with you.** The plan, the task list, what the change was meant to do, why an earlier attempt failed, and
"I tested it by hand" are narrative. None of it goes into a dispatch, the focus line included. The diff defines the
review.

## Waiting and relaying

The report is the seat's final message, written to the report file, and the harness re-invokes you when the runner
exits. Leave the working tree untouched while a working tree review runs, because the seat reads the tree live.

A complete report ends with a line reading `REVIEW COMPLETE`, and the runner then exits 0. It exits 2 when it refuses
the call and starts no CLI, 3 when the CLI ends with 0 and the report lacks that line, and 4 when the CLI ends with
another code. A non-zero exit is a failed or truncated seat: say in the first line of your next message which seat
failed, by its name, and what the runner printed, and start no new run on your own. A failed seat leaves the other seats
as they are. After an exit 2 a report file at that path is from an earlier run. In each other case read the report file
and say what it holds. Relay each complete report to the user as delivered, under the name of its seat, verdict first,
and stop there. Fixing a finding is a separate request.

## A new run of a failed seat

A failed seat runs again when the user says so. Call `mcp__pipeline__seat_commands` again with the same inputs, `seats`
set to the template of the failed seat, `rows` set to the list of its one row, and `launcher` when the user names
another launcher for the run. Then run the commands of its answer as above. The run keeps the block, the seat and the
effort. The call rules above apply to it, and its report file must also end with `REVIEW COMPLETE`. This is the same
seat once more, and no lighter pass.

## Common mistakes

- Adding a focus the request did not carry.
- Applying the named effort to one seat and running the other seats at the efforts of their rows.
- Dispatching a seat as a subagent through the Agent tool instead of starting the runner.
- Offering a slash command or a cheaper agent tier when the user asks for a lighter pass.
- Passing `effort` when the request named none, which runs each row at that effort in place of its own.
- Passing `rows` when the request named no row, which leaves the other rows out of the review.
- Picking another launcher when the tool refuses the launcher of the request or of a row.
- Reading plugin internals or `~/.codex/config.toml` to decide the effort.
- Repeating template instructions in the prompt.
- Starting the seats of each row again for the new run of one failed seat.
