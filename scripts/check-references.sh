#!/usr/bin/env bash
# Fails on a reference that nothing in the bundle defines. A rename of a skill or an agent leaves such references
# behind, and `claude plugin validate` of one plugin folder cannot see a reference into another one. The script checks
# three things:
#
# - each <plugin>:<name> of the three plugins names a skill folder or an agent file of that plugin,
# - no Markdown file names a skill of the bundle bare, outside the name line of a frontmatter,
# - each stage id of kit/stages.yaml stands as a code span in the root skill, which ties its rules to the ids.
#
# The skill names come from the folders at each run, so a new skill needs no edit here.
#
# Usage: bash scripts/check-references.sh
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"

failed=0
fault() {
  echo "$1:$2: $3"
  failed=1
}

# A file that a search could not read went unchecked, so the gate fails then. The shell drops the status of a process
# substitution, so each caller hands in the pid and the highest status that is no failure: 1 for grep, which means no
# match, and 0 for find.
read_status() {
  local rc=0
  wait "$1" || rc=$?
  if [[ $rc -gt $2 ]]; then
    echo "check-references: $3 failed with status $rc" >&2
    exit 2
  fi
}

readme=()
[[ ! -f README.md ]] || readme=(README.md)

mapfile -d '' markdown < <(find plugins -type f -name '*.md' -print0)
read_status "$!" 0 'the search for Markdown files'
mapfile -d '' yaml < <(find plugins -type f \( -name '*.yaml' -o -name '*.yml' \) -print0)
read_status "$!" 0 'the search for YAML files'
mapfile -d '' modules < <(find plugins/*/hooks -path '*/vendor' -prune -o -type f -name '*.ts' -print0)
read_status "$!" 0 'the search for TypeScript files'

token='(^|[^A-Za-z0-9_-])(conventions|integrations|pipeline):[A-Za-z0-9_-]+'
while IFS= read -r hit; do
  file=${hit%%:*}
  rest=${hit#*:}
  line=${rest%%:*}
  [[ $rest =~ (conventions|integrations|pipeline):([A-Za-z0-9_-]+)$ ]] || continue
  plugin=${BASH_REMATCH[1]}
  name=${BASH_REMATCH[2]}
  if [[ ! -d plugins/$plugin/skills/$name && ! -f plugins/$plugin/agents/$name.md ]]; then
    fault "$file" "$line" "$plugin:$name names no skill folder and no agent file of the plugin $plugin"
  fi
done < <(grep -HnoE "$token" "${markdown[@]}" "${yaml[@]}" "${modules[@]}" "${readme[@]}")
read_status "$!" 1 'the search for <plugin>:<name>'

# Prints the line number of the closing --- of the file's frontmatter, or nothing when the file has none.
frontmatter_end() {
  sed -n '1{/^---$/!q};2,${/^---$/{=;q}}' "$1"
}

for dir in plugins/*/skills/*/; do
  dir=${dir%/}
  name=${dir##*/}
  plugin=${dir#plugins/}
  plugin=${plugin%%/*}
  # A one-word name such as init is a common word in prose, so it counts only as the whole of a code span.
  bare="(^|[^A-Za-z0-9_/-])$name(\$|[^A-Za-z0-9_-])"
  if [[ $name == *-* ]]; then
    pattern=(-E "$bare")
  else
    # A code span may pad its text with one space on each side, as in `` init ``.
    pattern=(-E "(\`+)( ?)$name\\2\\1")
  fi
  while IFS= read -r hit; do
    file=${hit%%:*}
    rest=${hit#*:}
    line=${rest%%:*}
    text=${rest#*:}
    if [[ $name == *-* ]]; then
      # Only a prefix of the three plugins makes a name not bare, so a misspelt or foreign prefix stays a fault.
      while [[ $text =~ $token ]]; do
        text=${text/"${BASH_REMATCH[0]}"/"${BASH_REMATCH[1]}"}
      done
      [[ $text =~ $bare ]] || continue
    fi
    if [[ $text =~ ^name: ]]; then
      end=$(frontmatter_end "$file")
      [[ -z $end || $line -ge $end ]] || continue
    fi
    fault "$file" "$line" "bare name of the skill $plugin:$name"
  done < <(grep -Hn "${pattern[@]}" "${markdown[@]}" "${readme[@]}")
  read_status "$!" 1 "the search for the bare name $name"
done

stages=plugins/pipeline/kit/stages.yaml
root_skill=plugins/pipeline/skills/running-lanes/SKILL.md
if ! root_text=$(<"$root_skill"); then
  echo "check-references: the read of $root_skill failed" >&2
  exit 2
fi
ids=0
while read -r line id; do
  ids=$((ids + 1))
  [[ $root_text == *"\`$id\`"* ]] || fault "$stages" "$line" "the stage id $id stands in no code span of $root_skill"
done < <(grep -n '{id: ' "$stages" | sed -n 's/^\([0-9]*\):.*{id: \([A-Za-z0-9_-]*\).*/\1 \2/p')
read_status "$!" 1 "the read of $stages"
# A change of the file's form would otherwise let each stage id through unchecked.
[[ $ids -gt 0 ]] || fault "$stages" 1 "no stage id found in the form {id: <id>, ...}"

exit "$failed"
