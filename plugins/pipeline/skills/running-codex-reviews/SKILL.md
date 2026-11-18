---
name: running-codex-reviews
description: Use when the user asks for a codex code review, a codex adversarial review, or a regular or adversarial review seat over a branch, a commit range, or uncommitted changes, with or without a named effort level.
---

# Running codex reviews

A codex review is one run of the seat runner `run-seat.sh` per seat, and `mcp__pipeline__seat_commands` prints the
call of each run. The runner starts a headless `claude` CLI through a seat launcher with the seat's template from the
folder `seats/templates/` of the plugin as the system prompt, and the launcher sets the model. A seat never runs as an
in-session subagent, so the run takes no Agent tool dispatch, no model override, no effort text in the prompt, no
hand-written review prompt, and no `/codex:review` or `/codex:adversarial-review` slash command. Those commands run the
Codex CLI, a different mechanism, and are not a substitute or a cheaper alternative. Nothing in the codex plugin or in
`~/.codex/config.toml` affects a seat, so there is nothing there to read before a run.

The runner's seat argument picks the template, `adversarial.md` or `regular.md`, and its effort argument sets the
effort of the run, `max` or `xhigh`.

**The launcher.** A seat launcher is an executable file in `~/.claude/seat-launchers/` that the user installed, and its
file name is its name. A request that names a launcher runs each of its seats through that one. Without a name the tool
takes the launcher of the project's profile, or `default` outside a project. The tool refuses a launcher that is not
installed, before it writes anything, with a line that names the launcher, its path and the launchers that are
installed. Give the user that line in the first line of your next message and say that no seat started. Pick no other
launcher then, because the user decides which launcher a seat runs through.

**One effort per request.** The effort the user names applies to every seat that request dispatches, wherever in the
sentence it appears. A request that names no effort runs at max. Only max and xhigh exist: a request that names
"xhigh" runs at xhigh; "lighter", "cheaper", "high", "quick", or "don't burn the expensive model" name no
effort and run at max, because the seat's value is the depth of its read and a lighter pass is a different
request (say so and offer the regular seat alone). Per-seat efforts apply only when the user names one for each
seat.

**Which seats.** "Codex review" or "code review" is the regular seat. "Adversarial review" is the adversarial seat.
"Both", "the review seats", or a bare "review it" runs both. Start every seat of one request in a single message so
they run concurrently.

## Scope

Resolve the scope with read-only git before dispatching. When the user named no scope, tell them which one you picked.

**Working tree diff** when the user asks about uncommitted, staged, or working-tree changes, or when they named no
scope and `git status --porcelain --untracked-files=all` prints anything. It covers staged, unstaged and untracked
files against HEAD.

**Branch diff against a base** when the user names a branch, a base ref, or a range, or when they named no scope and
the tree is clean. The base is the ref they named; otherwise it is the default branch: `origin/HEAD` where set, else
`main`, `master`, or `trunk`, whichever exists.

**Nothing** when the working tree is clean and the range is empty. Say so and dispatch nothing.

Collect the inputs with `git -C <repository>`:

| Input      | Command                                          |
|------------|--------------------------------------------------|
| repository | `git rev-parse --show-toplevel`                  |
| merge-base | `git merge-base HEAD <base>`                     |
| head       | `git rev-parse HEAD`                             |
| commit log | `git log --oneline --reverse <merge-base>..HEAD`  |

## The dispatch

The block below is the whole prompt for the regular seat. It carries scope only. The templates already tell the seat
how to run git, that it is read-only, and how to end its report, so the prompt repeats none of that.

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

The adversarial seat takes the same block plus one closing line, `Focus: <the focus text the request carries,
verbatim>`, or `Focus: none` when it carries none. A focus names what to attack: a file, a function, a failure class.
A focus you add on your own, from what you know about the change, steers the seat, and a seat cannot refuse the
framing it is handed.

For a working tree diff the block reads:

```
Repository: /abs/path/to/repo
Target: working tree diff
Base ref: HEAD
Merge-base: d6f2b7fdd617b5862626fbe6bb4444c745216997
Head: uncommitted; the staged, unstaged and untracked changes against HEAD
Commit log: none
```

Call `mcp__pipeline__seat_commands` with `repo`, the repository, `base`, the base ref, and `head`, the head of the
range. Add `effort` with the effort of the request, `max` when it names none, `seats` with `regular` or `adversarial`
when the request runs one seat, `launcher` with the name of the launcher when the request names one, and `focus` with
the focus text when the request carries one. A request that names an effort for each seat takes one call per seat. For
a working tree diff, `base` is `HEAD` and `head` is `working-tree`, and the tool writes both blocks of a working tree
diff itself. For a branch diff, the first command of its answer calls `make-seat-blocks.sh`, which writes both blocks,
and the README in the folder `seats/` of the plugin documents its arguments. Each other command starts one seat:

```
bash <plugin root>/seats/run-seat.sh <launcher> <regular|adversarial> <max|xhigh> <block-file> <report-file>
```

Run each command as printed, by its absolute path as the bare command, one call per command, with no leading `cd`, no
`; echo` suffix and no `&&` chain, so its allow rule matches and the call never reaches the classifier. Where the
answer calls `make-seat-blocks.sh`, run that call first and wait for it, then each seat with `run_in_background`.

**Intent stays with you.** The plan, the task list, what the change was meant to do, why an earlier attempt failed,
and "I tested it by hand" are narrative. None of it goes into either dispatch, the focus line included. The diff
defines the review.

## Waiting and relaying

The report is the seat's final message, written to the report file, and the harness re-invokes you when the runner
exits. Leave the working tree untouched while a working tree review runs, because the seat reads the tree live.

A complete report ends with a line reading `REVIEW COMPLETE`, and the runner then exits 0. It exits 3 when the report
lacks that line, 2 when it refuses an argument or finds no launcher, and with the CLI's own code when the CLI fails. A
non-zero exit is a failed or truncated seat: say in the first line of your next message which seat failed and what the
runner printed, and start no new run on your own. A runner that ends with 2 and a line of its own refused the call
before the seat started, and a report file at that path is then from an earlier run. In each other case read the report
file and say what it holds. Relay each complete report to the user as delivered, verdict first, and stop there. Fixing
a finding is a separate request.

## A new run of a failed seat

A failed seat runs again when the user says so. Call `mcp__pipeline__seat_commands` again with the same inputs, `seats`
set to the failed seat, and `launcher` when the user names another launcher for the run. Then run the commands of its
answer as above. The run keeps the block, the seat and the effort. The call rules above apply to it, and its report
file must also end with `REVIEW COMPLETE`. This is the same seat once more, and no lighter pass.

## Common mistakes

- Adding a focus the request did not carry.
- Applying the named effort to one seat and running the other at the default.
- Dispatching a seat as a subagent through the Agent tool instead of starting the runner.
- Offering a slash command or a cheaper agent tier when the user asks for a lighter pass.
- Picking another launcher when the tool refuses the launcher of the request or of the profile.
- Reading plugin internals or `~/.codex/config.toml` to decide the effort.
- Repeating template instructions in the prompt.
- Running at xhigh because the request named no effort, or because a project instruction written before the
  default changed still says xhigh: the default is max, and only an explicit "xhigh" in the request lowers it.
