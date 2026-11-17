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

readme=()
[[ ! -f README.md ]] || readme=(README.md)

mapfile -d '' markdown < <(find plugins -type f -name '*.md' -print0)
mapfile -d '' yaml < <(find plugins -type f \( -name '*.yaml' -o -name '*.yml' \) -print0)
mapfile -d '' modules < <(find plugins/*/hooks -path '*/vendor' -prune -o -type f -name '*.ts' -print0)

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
done < <(grep -HnoE '(^|[^A-Za-z0-9_-])(conventions|integrations|pipeline):[A-Za-z0-9_-]+' \
  "${markdown[@]}" "${yaml[@]}" "${modules[@]}" "${readme[@]}" || true)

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
  if [[ $name == *-* ]]; then
    pattern=(-E "(^|[^A-Za-z0-9_:/-])$name(\$|[^A-Za-z0-9_-])")
  else
    pattern=(-F "\`$name\`")
  fi
  while IFS= read -r hit; do
    file=${hit%%:*}
    rest=${hit#*:}
    line=${rest%%:*}
    text=${rest#*:}
    if [[ $text =~ ^name: ]]; then
      end=$(frontmatter_end "$file")
      [[ -z $end || $line -ge $end ]] || continue
    fi
    fault "$file" "$line" "bare name of the skill $plugin:$name"
  done < <(grep -Hn "${pattern[@]}" "${markdown[@]}" "${readme[@]}" || true)
done

stages=plugins/pipeline/kit/stages.yaml
root_skill=plugins/pipeline/skills/running-lanes/SKILL.md
ids=0
while read -r line id; do
  ids=$((ids + 1))
  grep -qF "\`$id\`" "$root_skill" || fault "$stages" "$line" "the stage id $id stands in no code span of $root_skill"
done < <(grep -n '{id: ' "$stages" | sed -n 's/^\([0-9]*\):.*{id: \([A-Za-z0-9_-]*\).*/\1 \2/p')
# A change of the file's form would otherwise let each stage id through unchecked.
[[ $ids -gt 0 ]] || fault "$stages" 1 "no stage id found in the form {id: <id>, ...}"

exit "$failed"
