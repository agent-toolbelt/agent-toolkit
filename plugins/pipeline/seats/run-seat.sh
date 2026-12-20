#!/usr/bin/env bash
# Runs one review seat as a headless CLI process that it starts through a seat launcher. The report goes to a file.
# Usage: run-seat.sh <launcher> <regular|adversarial> <low|medium|high|xhigh|max> <dispatch-block-file>
#   <report-output-file> [<model>]
# The launcher is the name of an executable file in the folder seat-launchers of the config folder ($CLAUDE_CONFIG_DIR,
# or ~/.claude without it), which starts the CLI with its own credentials and routing and hands its arguments on.
# find-launcher.sh beside this script finds it. With a model, the launcher gets it as --model behind its own arguments,
# and without one the launcher sets the model.
# The dispatch block is the scope block of a branch, a working tree or a document target: Repository and Target, then
# Base ref, Merge-base, Head and Commit log for a branch or a working tree, or Product, Commit, Documents and Head for
# the documents at a commit of a product repository, and for the adversarial seat a closing Focus line. The seat's
# template, templates/<seat>.md, becomes the system prompt, and the effort argument sets the effort of the run. The
# report must end with REVIEW COMPLETE.
# Exit codes: 0 the report is complete, 2 the runner refused the call and started no CLI, 3 the report lacks
# REVIEW COMPLETE, 4 the CLI ended with a code other than 0.
set -euo pipefail

launcher="${1:?launcher: the name of a file in the folder seat-launchers of the config folder \
(\$CLAUDE_CONFIG_DIR, or ~/.claude without it)}"
seat="${2:?seat: regular or adversarial}"
effort="${3:?effort: low, medium, high, xhigh or max}"
block="${4:?dispatch block file}"
out="${5:?report output file}"
model="${6:-}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "$here/session-env.sh"
# The seat goes into the path of its template, so another value could name another file as the system prompt.
case "$seat" in
  regular | adversarial) ;;
  *) echo "seat must be regular or adversarial, not $seat" >&2; exit 2 ;;
esac
# Absolute, because the path goes to the CLI, which starts in the folder of the report file.
template="$here/templates/${seat}.md"
[ -f "$template" ] || { echo "no template at $template" >&2; exit 2; }
# The list holds the efforts of a run that the module takes for a seat row and for seat_commands. A CLI that does not
# take one of them ends with a code other than 0, so its seat fails with exit 4.
case "$effort" in
  low | medium | high | xhigh | max) ;;
  *) echo "effort must be low, medium, high, xhigh or max, not $effort" >&2; exit 2 ;;
esac
[ -f "$block" ] || { echo "no dispatch block at $block" >&2; exit 2; }
# Ends the run with 2 and one line that names <what> and <path> where that checkout path breaks a rule below.
check_checkout() {
  local what="$1" path="$2" top
  # The CLI starts in the folder of the report file, from which a relative path names another folder, and the path
  # stands unquoted in the git rules of the allow list, which a space or a quote breaks.
  case "$path" in
    [!/]*) echo "the $what $path of the dispatch block $block is no absolute path" >&2; exit 2 ;;
    *[!A-Za-z0-9._+/@-]*)
      echo "the $what $path of the dispatch block $block holds a character other than a letter, a digit or one" \
        "of the marks . _ + / @ -" >&2
      exit 2
      ;;
  esac
  [ -d "$path" ] || { echo "the $what $path of the dispatch block $block is no folder" >&2; exit 2; }
  # The path goes to --add-dir, which grants the seat file access to the whole folder, so a folder above the checkout,
  # such as one that holds several checkouts, would open each of them to the seat.
  top="$(git -C "$path" rev-parse --show-toplevel 2>/dev/null)" || top=''
  [ "$top" = "$path" ] || {
    echo "the $what $path of the dispatch block $block is not the top of a git checkout" >&2
    exit 2
  }
}
repo="$(awk 'sub(/^Repository: /, "") { print; exit }' "$block")"
[ -n "$repo" ] || { echo "the dispatch block $block names no repository on a Repository: line" >&2; exit 2; }
check_checkout repository "$repo"
# A document target names the product repository that holds the documents at their commit.
product="$(awk 'sub(/^Product: /, "") { print; exit }' "$block")"
[ -z "$product" ] || check_checkout "product repository" "$product"
# The CLI starts in the folder of the report file and not in the checkout, so that the project settings and the hooks of
# the reviewed checkout do not load into the seat. The reports of a lane and of a range or working tree review of a
# project lie inside the product repository, so the project settings and the hooks of the product repository do load. In
# a project whose product and code live in one repository, those are the settings and the hooks of the reviewed
# repository. The repository goes to the CLI as an added directory for the seat's reads: Read, Grep, Glob and the
# read-only Bash commands ask for permission on a path outside the working directories, which dontAsk turns into a
# denial. Of an added directory the CLI loads only the enabledPlugins and extraKnownMarketplaces keys of
# .claude/settings.json and .claude/settings.local.json and the skills, commands and agents under .claude/. Its
# CLAUDE.md files load only with CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1.
report_dir="$(cd "$(dirname "$out")" 2>/dev/null && pwd)" || {
  echo "no folder for the report file $out" >&2
  exit 2
}
found="$(bash "$here/find-launcher.sh" "$launcher")"
client=("$found")
[ -z "$model" ] || client+=(--model "$model")

# The repository stands in each git rule as a literal. A wildcard between -C and the subcommand would also admit an
# option there, such as -c core.pager=<program>. None of the listed subcommands runs a program that an option names.
# git grep stays off the list: its -O runs a program, and git accepts that option abbreviated or inside a cluster of
# short options, in forms that no deny rule matches.
allowed=()
for sub in blame cat-file diff log ls-files merge-base rev-parse show status; do
  allowed+=("Bash(git -C $repo $sub *)")
done
[ -z "$product" ] || allowed+=("Bash(git -C $product show *)")
# rg stays off the list, because its --pre and --hostname-bin options run a program.
for command in cat grep head ls tail wc; do
  allowed+=("Bash($command *)")
done
allowed+=(Glob Grep Read)
# A deny rule wins over an allow rule of the user settings, which still load for their env vars. These keep a seat from
# a push and from the options of the listed subcommands that write a file, start a program or set a configuration
# value. --ext-diff starts the external diff program of the git configuration, and --filters and --textconv make
# git cat-file run its filter and textconv drivers.
denied=(
  "Bash(git * --ext-diff*)"
  "Bash(git * --filters*)"
  "Bash(git * --open-files-in-pager*)"
  "Bash(git * --output*)"
  "Bash(git * --textconv*)"
  "Bash(git * -O*)"
  "Bash(git -C * -c *)"
  "Bash(git -C * push *)"
  "Bash(git -c *)"
  "Bash(git push:*)"
)

# dontAsk denies a read command on a path outside the working directories even where an allow rule names it, and the
# CLI starts in the folder of the report below the product repository, so git show of a document needs the product
# repository as an added directory.
dirs=(--add-dir "$repo")
[ -z "$product" ] || [ "$product" = "$repo" ] || dirs+=(--add-dir "$product")

run="$launcher${model:+, $model}, $effort"
# The block is read and the report redirected outside the subshell, so a relative path of either resolves from the
# folder of the caller and not from the folder of the report.
prompt="$(cat "$block")"
# The last refusal before the CLI starts. A report file that the redirect below cannot open would fail before the CLI
# and end as exit 4, and the controller would read the earlier report as the output of this run.
{ : >"$out"; } 2>/dev/null || { echo "the report file $out cannot be opened for writing" >&2; exit 2; }
status=0
# errexit does not hold on the left of ||, so the && keeps a failed cd from starting the CLI in the caller's folder.
(
  cd "$report_dir" && env_without_session "${client[@]}" -p "$prompt" \
    --system-prompt-file "$template" \
    --effort "$effort" \
    --tools "Bash,Glob,Grep,Read" \
    --permission-mode dontAsk \
    "${dirs[@]}" \
    --allowedTools "${allowed[@]}" \
    --disallowedTools "${denied[@]}" \
    --output-format text
) > "$out" || status=$?
if [ "$status" -ne 0 ]; then
  echo "seat $seat ($run) FAILED: the CLI ended with $status, report file $out" >&2
  exit 4
fi

# A CLI can end its text with a blank line or a carriage return after the closing line.
last="$(awk '{ sub(/[ \r]+$/, "") } NF { line = $0 } END { print line }' "$out")"
if [ "$last" = "REVIEW COMPLETE" ]; then
  echo "seat $seat ($run) complete: $out"
else
  echo "seat $seat ($run) TRUNCATED (no REVIEW COMPLETE): $out" >&2
  exit 3
fi
