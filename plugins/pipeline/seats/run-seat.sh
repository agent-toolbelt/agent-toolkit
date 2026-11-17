#!/usr/bin/env bash
# Runs one review seat as a headless claude CLI and writes its report to a file.
# Usage: run-seat.sh <primary|fallback> <regular|adversarial> <max|xhigh> <dispatch-block-file> <report-output-file>
# The primary route is ~/claude.sh, the local proxy that serves gpt-6-astra. The fallback route is the
# OpenRouter-backed ~/claude_elastic_gtp.sh, for a seat whose primary run failed on the gpt-6-astra usage limit.
# The dispatch block is the scope block (Repository, Target, Base ref, Merge-base, Head, Commit log, and for the
# adversarial seat a closing Focus line). The template's body (everything under its frontmatter) becomes the system prompt,
# and its frontmatter pins the model and the effort. The report must end with REVIEW COMPLETE.
set -euo pipefail

route="${1:?route: primary or fallback}"
seat="${2:?seat: regular or adversarial}"
effort="${3:?effort: max or xhigh}"
block="${4:?dispatch block file}"
out="${5:?report output file}"
template="$(dirname "${BASH_SOURCE[0]}")/templates/gpt-review-${seat}-astra-${effort}.md"
[ -f "$template" ] || { echo "no template at $template" >&2; exit 2; }
[ -f "$block" ] || { echo "no dispatch block at $block" >&2; exit 2; }

frontmatter() {
  awk -v key="$1:" 'BEGIN{fm=0} /^---$/{fm++; next} fm==1 && $1==key {sub(/^[^:]*:[ \t]*/, ""); gsub(/"/, ""); print; exit}' "$template"
}

case "$route" in
  primary) client=("$HOME/claude.sh" --model "$(frontmatter model)") ;;
  # claude_elastic_gtp.sh sets the OpenRouter id of the same model itself.
  fallback) client=("$HOME/claude_elastic_gtp.sh") ;;
  *) echo "route must be primary or fallback, not $route" >&2; exit 2 ;;
esac

body="$(mktemp)"
trap 'rm -f "$body"' EXIT
# The frontmatter is the first block between two --- lines, and the body is what follows it.
awk 'BEGIN{fm=0} /^---$/{fm++; next} fm>=2{print}' "$template" > "$body"

# CLAUDECODE is unset so the nested CLI does not refuse to start inside a running session, and CLAUDE_EFFORT so the
# calling session's effort cannot reach the seat.
env -u CLAUDECODE -u CLAUDE_EFFORT "${client[@]}" -p "$(cat "$block")" \
  --system-prompt-file "$body" \
  --effort "$(frontmatter effort)" \
  --tools "Bash,Glob,Grep,Read" \
  --allowedTools "Bash(git:*)" "Bash(cat:*)" "Bash(sed:*)" "Bash(head:*)" "Bash(tail:*)" "Bash(wc:*)" \
                 "Bash(grep:*)" "Bash(rg:*)" "Bash(find:*)" "Bash(ls:*)" "Bash(codegraph:*)" "Glob" "Grep" "Read" \
  --output-format text > "$out"

if tail -n 1 "$out" | grep -q '^REVIEW COMPLETE$'; then
  echo "seat $seat ($route, $effort) complete: $out"
else
  echo "seat $seat ($route, $effort) TRUNCATED (no REVIEW COMPLETE): $out" >&2
  exit 3
fi
