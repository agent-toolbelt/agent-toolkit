#!/usr/bin/env bash
# Runs one review seat as a headless claude CLI and writes its report to a file.
# Usage: run-seat.sh <launcher> <regular|adversarial> <max|xhigh> <dispatch-block-file> <report-output-file>
# The launcher is the name of an executable file in ~/.claude/seat-launchers/, which starts the CLI with its own
# credentials, routing and model and hands its arguments on. find-launcher.sh beside this script finds it.
# The dispatch block is the scope block (Repository, Target, Base ref, Merge-base, Head, Commit log, and for the
# adversarial seat a closing Focus line). The seat's template, templates/<seat>.md, becomes the system prompt, and the
# effort argument sets the effort of the run. The report must end with REVIEW COMPLETE.
set -euo pipefail

launcher="${1:?launcher: the name of a file in ~/.claude/seat-launchers/}"
seat="${2:?seat: regular or adversarial}"
effort="${3:?effort: max or xhigh}"
block="${4:?dispatch block file}"
out="${5:?report output file}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The seat goes into the path of its template, so another value could name another file as the system prompt.
case "$seat" in
  regular | adversarial) ;;
  *) echo "seat must be regular or adversarial, not $seat" >&2; exit 2 ;;
esac
# Absolute, because the path goes to the CLI, and a launcher can start the CLI in another working directory.
template="$here/templates/${seat}.md"
[ -f "$template" ] || { echo "no template at $template" >&2; exit 2; }
# The CLI accepts other efforts too, and a report from a run at one of them reads like any other report.
case "$effort" in
  max | xhigh) ;;
  *) echo "effort must be max or xhigh, not $effort" >&2; exit 2 ;;
esac
[ -f "$block" ] || { echo "no dispatch block at $block" >&2; exit 2; }
client="$(bash "$here/find-launcher.sh" "$launcher")"

# CLAUDECODE is unset so the nested CLI does not refuse to start inside a running session, and CLAUDE_EFFORT so the
# calling session's effort cannot reach the seat.
env -u CLAUDECODE -u CLAUDE_EFFORT "$client" -p "$(cat "$block")" \
  --system-prompt-file "$template" \
  --effort "$effort" \
  --tools "Bash,Glob,Grep,Read" \
  --allowedTools "Bash(git:*)" "Bash(cat:*)" "Bash(sed:*)" "Bash(head:*)" "Bash(tail:*)" "Bash(wc:*)" \
                 "Bash(grep:*)" "Bash(rg:*)" "Bash(find:*)" "Bash(ls:*)" "Bash(codegraph:*)" "Glob" "Grep" "Read" \
  --output-format text > "$out"

if tail -n 1 "$out" | grep -q '^REVIEW COMPLETE$'; then
  echo "seat $seat ($launcher, $effort) complete: $out"
else
  echo "seat $seat ($launcher, $effort) TRUNCATED (no REVIEW COMPLETE): $out" >&2
  exit 3
fi
