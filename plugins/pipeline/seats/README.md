# Review seats: the runner

Every review seat runs as a headless `claude` CLI process started by `run-seat.sh`, never as an in-session subagent.
The runner passes the dispatch block as the prompt and the body of `templates/gpt-review-<seat>-astra-<effort>.md` as
the system prompt, with the model and the effort from that template's frontmatter and a read-only tool set. The report
lands in a file and ends with `REVIEW COMPLETE`. The runner exits 3 when it does not.

The first argument picks the route to the model:

- `primary`: `~/claude.sh`, the local proxy that serves `gpt-6.2-astra[1m]`.
- `fallback`: `~/claude_elastic_gtp.sh`, the OpenRouter-backed client, for a seat whose primary run failed on the
  gpt-6.2-astra usage limit ("All credentials for model gpt-6.2-astra are cooling down").

The files:

- `make-seat-blocks.sh REPO BASE_REF HEAD OUT_DIR PREFIX [FOCUS_FILE]`: the two dispatch blocks for a range.
- `run-seat.sh <primary|fallback> <regular|adversarial> <max|xhigh> <block-file> <report-file>`: one seat.
- `seat-block.example.md`: the shape of a block.
- `templates/`: the four seat templates, one per seat and effort.

Call both scripts by their absolute path as bare commands, one per call, with no leading `cd`, no `; echo` suffix
and no `&&` chain. The allow rules in settings.json match the bare command only, and a compound falls through to the
classifier. Run them in the background, both seats concurrently. A seat takes about two and a half hours on a range
of twenty commits.

bash <plugin root>/seats/make-seat-blocks.sh <worktree> main HEAD <workspace>/dispatch-drafts point2 <workspace>/dispatch-drafts/point2-focus.txt
bash <plugin root>/seats/run-seat.sh primary regular max <workspace>/dispatch-drafts/point2-regular-seat.md <workspace>/point2-regular.md
bash <plugin root>/seats/run-seat.sh primary adversarial max <workspace>/dispatch-drafts/point2-adversarial-seat.md <workspace>/point2-adversarial.md

A seat that fails on the usage limit re-runs with the same arguments and `fallback` in place of `primary`.
