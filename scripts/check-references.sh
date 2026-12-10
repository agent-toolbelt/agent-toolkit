#!/usr/bin/env bash
# Fails on a reference that nothing in the bundle defines. A rename of a skill or an agent leaves such references
# behind, and `claude plugin validate` of one plugin folder cannot see a reference into another one. The script checks
# four things:
#
# - each <plugin>:<name> of the three plugins names a skill folder or an agent file of that plugin,
# - no Markdown file names a skill of the bundle bare, outside the name line of a frontmatter,
# - each stage id of kit/stages.yaml stands as a code span in the root skill, which ties its rules to the ids,
# - each kit/<path> that a Markdown file of the pipeline skills names exists under plugins/pipeline/kit, as a file or
#   as a folder such as kit/angles/.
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

# Succeeds when a code span of the text $2 holds the name $1 alone. A span closes at the next run of backticks of the
# length that opened it, so a word between two spans stays outside both, and an opening run with no such close is
# plain text.
span_holds() {
  local name=$1 rest=$2 open='' content='' resume='' before run
  local span_re="^([^\`]*)(\`+)(.*)\$"
  while :; do
    if [[ $rest =~ $span_re ]]; then
      before=${BASH_REMATCH[1]}
      run=${BASH_REMATCH[2]}
      rest=${BASH_REMATCH[3]}
      if [[ -z $open ]]; then
        open=$run
        content=''
        resume=$rest
      elif [[ $run == "$open" ]]; then
        content+=$before
        # A code span strips one space from each side.
        [[ $content != "$name" && $content != " $name " ]] || return 0
        open=''
      else
        content+=$before$run
      fi
    elif [[ -n $open ]]; then
      rest=$resume
      open=''
    else
      return 1
    fi
  done
}

# Prints the line number of the closing --- of the file's frontmatter, or nothing when the file has none. A fence line
# may end in CR, as each line does in a checkout with CRLF line endings.
frontmatter_end() {
  sed -n '1{/^---\r\?$/!q};2,${/^---\r\?$/{=;q}}' "$1"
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
    else
      span_holds "$name" "$text" || continue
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
if ! mapfile -t stage_lines <"$stages"; then
  echo "check-references: the read of $stages failed" >&2
  exit 2
fi

# A stage that yields no id is a fault of its own, so no form of an entry lets it through unchecked.
check_stage() {
  if [[ -n $written ]]; then
    fault "$stages" "$entry" "the stage id $written goes on past what this script reads, so it would check $id"
  elif [[ -z $id ]]; then
    fault "$stages" "$entry" "a stage with no id"
  elif [[ $root_text != *"\`$id\`"* ]]; then
    fault "$stages" "$entry" "the stage id $id stands in no code span of $root_skill"
  fi
}

# Each item of the list under stages: is one stage, in flow form ({id: open, ...}) or in block form (- id: open), with
# its id bare or quoted. The indent of the first item tells an item from one of a deeper list such as skip.
id_re="(^|[-{,[:space:]])id:[[:space:]]*([\"']?)([A-Za-z0-9_-]+)(.*)"
in_list=0
indent=none
entry=0
id=''
written=''
for i in "${!stage_lines[@]}"; do
  text=${stage_lines[i]}
  [[ ! $text =~ ^[[:space:]]*(#|$) ]] || continue
  if [[ $text =~ ^stages: ]]; then
    in_list=1
    continue
  fi
  [[ ! $text =~ ^[^[:space:]#-] ]] || in_list=0
  [[ $in_list -eq 1 ]] || continue
  if [[ $text =~ ^([[:space:]]*)-([[:space:]]|$) && ( $indent == none || ${BASH_REMATCH[1]} == "$indent" ) ]]; then
    indent=${BASH_REMATCH[1]}
    [[ $entry -eq 0 ]] || check_stage
    entry=$((i + 1))
    id=''
    written=''
  fi
  if [[ $entry -gt 0 && -z $id && $text =~ $id_re ]]; then
    quote=${BASH_REMATCH[2]}
    id=${BASH_REMATCH[3]}
    tail=${BASH_REMATCH[4]}
    # The read stops at the first character outside the class, and a check of that part would pass for an id that the
    # module reads whole. A comment ends a plain scalar in either form, and a comma or a brace ends one in flow form
    # alone.
    flow=0
    [[ ${text%%id:*} != *\{* ]] || flow=1
    if [[ -n $quote ]]; then
      [[ $tail == "$quote"* ]] || written=$id${tail%%"$quote"*}
    elif [[ ! $tail =~ ^([[:space:]]*\$|[[:space:]]+#) && ! ( $flow -eq 1 && $tail =~ ^[[:space:]]*[,}] ) ]]; then
      written=$id${tail%%[[:space:]]#*}
      [[ $flow -eq 0 ]] || written=${written%%[,\}]*}
      written=${written%"${written##*[![:space:]]}"}
    fi
  fi
done
if [[ $entry -gt 0 ]]; then
  check_stage
else
  fault "$stages" 1 "no stage found in the list under stages:"
fi

# A letter, a digit, an underscore, a period or a hyphen before kit/ makes the token part of a longer name, such as
# toolkit/notes.md. That class leaves / out, so a path such as plugins/pipeline/kit/stages.yaml is checked as
# kit/stages.yaml. The token ends at a letter, a digit, an underscore or a hyphen, so the period that ends a sentence
# and the slash of a folder stay out of it, while kit/brief-author.md.bak is checked whole.
kit_token='(^|[^A-Za-z0-9_.-])kit/[A-Za-z0-9._/-]*[A-Za-z0-9_-]'
while IFS= read -r hit; do
  file=${hit%%:*}
  rest=${hit#*:}
  line=${rest%%:*}
  [[ $rest =~ kit/([A-Za-z0-9._/-]*[A-Za-z0-9_-])$ ]] || continue
  path=${BASH_REMATCH[1]}
  [[ -e plugins/pipeline/kit/$path ]] || fault "$file" "$line" "kit/$path names no file of plugins/pipeline/kit"
done < <(grep -rHnoE --include='*.md' "$kit_token" plugins/pipeline/skills)
read_status "$!" 1 'the search for kit/<path>'

exit "$failed"
