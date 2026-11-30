# Review seats: the runner

Every review seat runs as a headless `claude` CLI process started by `run-seat.sh`, never as an in-session subagent.
The runner passes the dispatch block as the prompt and `templates/<seat>.md` as the system prompt, with the effort of
its third argument and a read-only tool set. The report lands in a file and ends with `REVIEW COMPLETE`. The runner
exits 3 when it does not.

The first argument names the seat launcher: an executable file in `~/.claude/seat-launchers/` that starts the CLI with
its own credentials and routing, and hands its arguments on. `find-launcher.sh` finds the file. It refuses a name that
is no plain file name and a launcher that is not installed, with exit 2 and one line that names the launcher, its path
and the launchers that are installed. The runner then ends with the same exit and the same line.

The sixth argument, where a call has one, is the model of the seat. The runner hands it to the launcher as `--model`
behind the launcher's own arguments. Without it the launcher sets the model.

## The seat matrix

A seat is one template on one row of the seat matrix, and the seats of a review run side by side. The matrix is `seats`
of the profile of a project, one row per launcher, model and effort:

```yaml
seats:
  - {name: first, launcher: default, effort: max}
  - {name: second, launcher: default, model: "<model>", effort: xhigh, templates: [adversarial]}
```

`mcp__pipeline__seat_commands` answers one `run-seat.sh` call for each template of each row. The rows share the block
of a template, and each seat writes a report of its own, `<template>-<row>.md`. With the two rows above a review is
three seats: `regular-first`, `adversarial-first` and `adversarial-second`.

## The files

- `find-launcher.sh <name>`: the path of a seat launcher.
- `make-seat-blocks.sh REPO BASE_REF HEAD OUT_DIR PREFIX [FOCUS_FILE]`: the two dispatch blocks for a range.
- `run-seat.sh <launcher> <regular|adversarial> <max|xhigh> <block-file> <report-file> [<model>]`: one seat.
- `seat-block.example.md`: the shape of a block.
- `templates/`: the two seat templates, `adversarial.md` and `regular.md`.

Call `make-seat-blocks.sh` and `run-seat.sh` by their absolute path as bare commands, one per call, with no leading
`cd`, no `; echo` suffix and no `&&` chain. The allow rules in settings.json match the bare command only, and a
compound falls through to the classifier. Run the seats in the background, all of them concurrently. A seat takes about
two and a half hours on a range of twenty commits.

bash <plugin root>/seats/make-seat-blocks.sh <worktree> main HEAD <workspace>/dispatch-drafts point2 <workspace>/dispatch-drafts/point2-focus.txt
bash <plugin root>/seats/run-seat.sh default regular max <workspace>/dispatch-drafts/point2-regular-seat.md <workspace>/regular-first.md
bash <plugin root>/seats/run-seat.sh default adversarial max <workspace>/dispatch-drafts/point2-adversarial-seat.md <workspace>/adversarial-first.md
bash <plugin root>/seats/run-seat.sh default adversarial xhigh <workspace>/dispatch-drafts/point2-adversarial-seat.md <workspace>/adversarial-second.md '<model>'

A seat that failed runs again with the same arguments when the owner says so, or with another launcher that the owner
names.
