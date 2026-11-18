#!/usr/bin/env bash
# Prints the path of a seat launcher: the executable file of that name in ~/.claude/seat-launchers/. A launcher starts
# the Claude Code CLI with its own credentials, routing and model, and hands its arguments on.
# Usage: find-launcher.sh <name>
# Ends with exit 2 and one line on stderr when the name is no plain file name or no launcher of that name is installed.
set -euo pipefail

name="${1:?name of the launcher}"
folder="$HOME/.claude/seat-launchers"
# The name goes into a path, and the allow rule of run-seat.sh must start no file outside the folder.
case "$name" in
  *[!A-Za-z0-9._-]* | .* | -*)
    echo "The launcher name $name is no plain file name of digits, dots, hyphens, letters and underscores." >&2
    exit 2
    ;;
esac
launcher="$folder/$name"
if [ -f "$launcher" ] && [ -x "$launcher" ]; then
  printf '%s\n' "$launcher"
  exit 0
fi

installed=()
for file in "$folder"/*; do
  if [ -f "$file" ] && [ -x "$file" ]; then installed+=("${file##*/}"); fi
done
list=none
[ "${#installed[@]}" -eq 0 ] || list="${installed[*]}"
echo "No seat launcher $name is installed: $launcher is no executable file. Installed launchers: $list." >&2
exit 2
