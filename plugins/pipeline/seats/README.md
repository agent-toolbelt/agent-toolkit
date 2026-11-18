# Review seats: the runner

Every review seat runs as a headless `claude` CLI process started by `run-seat.sh`, never as an in-session subagent.
The runner passes the dispatch block as the prompt and `templates/<seat>.md` as the system prompt, with the effort of
its third argument and a read-only tool set. The report lands in a file and ends with `REVIEW COMPLETE`. The runner
exits 3 when it does not.

The first argument names the seat launcher: an executable file in `~/.claude/seat-launchers/` that starts the CLI with
its own credentials, routing and model, and hands its arguments on. The runner starts the seat through that file and
passes no model. `find-launcher.sh` finds the file. It refuses a name that is no plain file name and a launcher that is
not installed, with exit 2 and one line that names the launcher, its path and the launchers that are installed. The
runner then ends with the same exit and the same line.

The files:

- `find-launcher.sh <name>`: the path of a seat launcher.
- `make-seat-blocks.sh REPO BASE_REF HEAD OUT_DIR PREFIX [FOCUS_FILE]`: the two dispatch blocks for a range.
- `run-seat.sh <launcher> <regular|adversarial> <max|xhigh> <block-file> <report-file>`: one seat.
- `seat-block.example.md`: the shape of a block.
- `templates/`: the two seat templates, `adversarial.md` and `regular.md`.

Call `make-seat-blocks.sh` and `run-seat.sh` by their absolute path as bare commands, one per call, with no leading
`cd`, no `; echo` suffix and no `&&` chain. The allow rules in settings.json match the bare command only, and a
compound falls through to the classifier. Run them in the background, both seats concurrently. A seat takes about two
and a half hours on a range of twenty commits.

bash <plugin root>/seats/make-seat-blocks.sh <worktree> main HEAD <workspace>/dispatch-drafts point2 <workspace>/dispatch-drafts/point2-focus.txt
bash <plugin root>/seats/run-seat.sh default regular max <workspace>/dispatch-drafts/point2-regular-seat.md <workspace>/point2-regular.md
bash <plugin root>/seats/run-seat.sh default adversarial max <workspace>/dispatch-drafts/point2-adversarial-seat.md <workspace>/point2-adversarial.md

A seat that failed runs again with the same arguments when the owner says so, or with another launcher that the owner
names.
