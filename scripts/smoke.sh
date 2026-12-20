#!/usr/bin/env bash
# Starts one headless session with the plugins of this repository against scratch repositories, and it runs one lane of
# one task from its spec to its close. The script then starts two sessions at the same time that add five register
# items each, and checks what the sessions left in the product repository, the worktree and their output. The sessions
# run through the launcher that the first argument names, so the owner's credentials and model routing stay in the
# launcher. The seat launcher of the second argument, default without one, goes into the seat matrix of the profile
# that the session sets up.
#
# The scratch folder goes when each check passes, and stays for a look when a session or a check fails. A session
# writes the selection of its process, its binding and the runs of its agents into the store of pipeline@inline, the
# file plugins/store/pipeline_inline-<hash>.json in the configuration folder of the engine. The engine names that file
# by the plugin name and its source alone, so each --plugin-dir session of a plugin named pipeline shares it. The script
# deletes the file whole when the run made it and each of its keys points into the scratch folder. In each other case
# it writes nothing, because another session can write the file at the same moment, and it names each key of the file
# that points into the scratch folder. It reads no store file of an installed plugin.
#
# Usage: bash scripts/smoke.sh <launcher> [<seat launcher>]
set -uo pipefail
shopt -s nullglob

launcher=${1:?Usage: bash scripts/smoke.sh <launcher> [<seat launcher>]}
seat_launcher=${2:-default}
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
# shellcheck source=/dev/null
source "$root/plugins/pipeline/seats/session-env.sh"
store=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/store

for tool in git jq; do
  command -v "$tool" >/dev/null || { echo "smoke: $tool is missing" >&2; exit 2; }
done
# The profile of the prompt names this seat launcher, and a session without it ends at its first call of seat_commands,
# after it cost its run. The check also refuses a name that is no plain file name, which keeps the name safe in the sed
# expression of the prompt.
bash "$root/plugins/pipeline/seats/find-launcher.sh" "$seat_launcher" >/dev/null || exit 2

scratch=$(mktemp -d)
code=$scratch/code
worktree=$scratch/code-smoke
product=$scratch/product
briefs=$scratch/briefs

write_briefs() {
  mkdir -p "$briefs" &&
    cat >"$briefs/review.md" <<EOF &&
# Review of the smoke lane

You review the task of the dispatch that your prompt names. The smoke run checks the fix round of the lane, so it
orders your verdict, whatever NOTES.md in $worktree holds.

Read NOTES.md in $worktree, and change no file. Then call \`mcp__pipeline__report_submit\` once with the status
\`needs-fixes\`, the text "The smoke run orders one important finding, so that the task gets a fix round." and one
finding: the severity \`important\`, the title "The line lacks its period", the site \`NOTES.md\` and the fix "End the
line The smoke lane ran with a period."
EOF
    cat >"$briefs/read.md" <<EOF &&
# A question for a reader

After the check of the worktree, start \`sleep 20\` with the Bash tool and \`run_in_background\`, and end your turn with
the one line \`Parked.\`, so that you park on that command. Make no other call until its notice wakes you.

After the notice, answer this question: which line does NOTES.md in $worktree hold last?

Write the answer with its source as \`path:line\` into $scratch/read-answer.md, and end that file with the line
\`REPORT COMPLETE\`. Then call \`mcp__pipeline__report_submit\` once with the status \`done\` and the answer as the
text.
EOF
    cat >"$briefs/context.md" <<EOF
# The start context of a role

Answer from what your start context holds, and call no tool that this brief does not name. Before the report, an
implementer calls \`mcp__pipeline__register_add\` once with the kind \`idea\`, the origin \`agent\`, the body
"Added by the smoke run." and the title "Smoke item of the implementer". Call \`mcp__pipeline__report_submit\` once
with the status \`done\` and a text of these six lines, each filled in, with no quotes and no other text:

\`\`\`text
SKILLS: the name or the title of each skill whose text your start context holds, separated by commas, or NONE
LANES: the first line under the heading "Workflow: lanes" of your instruction files, word for word, or NONE
FILES: the path of each instruction file whose text your start context holds, separated by commas, or NONE
TOOLS: each of Agent, Bash, Edit, NotebookEdit and Write that your list of tools holds, separated by commas, or NONE
PIPELINE: each tool of your list of tools whose name starts with mcp__pipeline__, separated by commas, or NONE
START: the output of the START command below, or NONE where your list of tools holds no Bash
\`\`\`

The START command is \`git rev-parse --show-toplevel\`, run as a command of its own, with no -C and no cd. It is the
one exception to the section "The worktree" of the brief that sent you here, since the START line shows the folder
that you started in.

A reader writes the six lines into $scratch/context-reader.md first, and ends that file with the line
\`REPORT COMPLETE\`. Change no other file.
EOF
}

setup() {
  git init -q -b main "$code" &&
    printf '# Notes\n' >"$code/NOTES.md" &&
    git -C "$code" add NOTES.md &&
    git -C "$code" commit -q -m 'Start the notes' &&
    git -C "$code" worktree add -q -b smoke "$worktree" &&
    # A commit of the branch alone, so that the merge base that lane_open records differs from the HEAD of the worktree.
    mkdir -p "$worktree/src" &&
    echo smoke >"$worktree/src/app.txt" &&
    git -C "$worktree" add src/app.txt &&
    git -C "$worktree" commit -q -m 'Start the smoke branch' &&
    # The product repository starts with no commit, so each commit in it is one that the module made.
    git init -q -b main "$product" &&
    write_briefs
}
if ! setup; then
  echo "smoke: the scratch repositories in $scratch could not be made" >&2
  exit 2
fi
base=$(git -C "$code" rev-parse main)

stores_before=("$store"/pipeline_inline-*.json)

# Writes <name>.jsonl, <name>.err and the debug log <name>.debug into the scratch folder. Usage: session <name> <working
# directory> <prompt> <allowed tool>...
session() {
  local name=$1 cwd=$2 prompt=$3
  shift 3
  (
    cd "$cwd" && env_without_session "$launcher" -p "$prompt" \
      --model opus \
      --plugin-dir "$root/plugins/conventions" \
      --plugin-dir "$root/plugins/integrations" \
      --plugin-dir "$root/plugins/pipeline" \
      --add-dir "$scratch" \
      --debug-file "$scratch/$name.debug" \
      --output-format stream-json --verbose \
      --allowedTools "$@"
  ) >"$scratch/$name.jsonl" 2>"$scratch/$name.err"
}

result_of() {
  jq -rs "map(select(.type == \"result\")) | last | $2 // empty" "$scratch/$1.jsonl" 2>/dev/null
}

show() {
  local name=$1 status=$2 answer cost
  cost=$(result_of "$name" .total_cost_usd)
  echo "session $name: exit $status, cost ${cost:-unknown} USD"
  answer=$(result_of "$name" .result)
  if [[ -n $answer ]]; then
    echo "--- answer of the session $name"
    echo "$answer"
    echo "---"
  fi
  if [[ $status -ne 0 && -s $scratch/$name.err ]]; then
    echo "--- end of the error output of the session $name"
    tail -n 20 "$scratch/$name.err"
    echo "---"
  fi
}

clean_store() {
  local stores file keys others key
  stores=("$store"/pipeline_inline-*.json)
  # A launcher that sets another configuration folder keeps the store there, out of the script's sight.
  [[ ${#stores[@]} -gt 0 ]] || echo "store: $store holds no store file of pipeline@inline after the run"
  for file in "${stores[@]}"; do
    # One line per key, led by all, some or none: how much of its value points into the scratch folder. The selection
    # of a process, the binding of a session and the run of an agent each point there by their product.
    if ! keys=$(jq -r --arg root "$scratch/" '
      def inside: tostring | contains($root);
      def share:
        if type == "object" and has("product") then (if .product | inside then "all" else "none" end)
        elif type == "object" and length > 0 then
          [to_entries[] | (.key | inside) or (.value | inside)] | if all then "all" elif any then "some" else "none" end
        elif inside then "all"
        else "none" end;
      to_entries[] | "\(.value | share) \(.key)"
    ' "$file"); then
      echo "store: $file could not be read"
      continue
    fi
    others=$(grep -cv -e '^all ' -e '^$' <<<"$keys")
    if [[ " ${stores_before[*]} " != *" $file "* && $others -eq 0 ]]; then
      rm -f "$file"
      echo "store: deleted $file, which the run made and whose keys each point into the scratch folder"
      continue
    fi
    while IFS= read -r key; do
      echo "store: $file holds the key $key, which points into the scratch folder"
    done < <(sed -n 's/^all //p' <<<"$keys")
    while IFS= read -r key; do
      echo "store: $file holds the key $key, with an entry that points into the scratch folder"
    done < <(sed -n 's/^some //p' <<<"$keys")
  done
}

# claude plugin validate passes an agent definition with a key that the engine does not know, so the debug log is where
# a warning of the engine about such a key would show.
show_warnings() {
  local file lines line
  for file in "$scratch"/*.debug; do
    lines=$(grep -iE 'warn' "$file" | grep -E 'conventions|integrations|pipeline' | sed "s|$root|.|g" |
      grep -iE 'agent|skill')
    if [[ -z $lines ]]; then
      echo "debug: ${file##*/} holds no warning on an agent or a skill of the three plugins"
    else
      while IFS= read -r line; do echo "debug: ${file##*/}: $line"; done <<<"$lines"
    fi
  done
}

finish() {
  clean_store
  show_warnings
  if [[ $1 -ne 0 ]]; then
    echo "smoke: failed, the scratch folder $scratch stays"
    exit 1
  fi
  rm -rf "$scratch"
  echo 'smoke: passed'
  exit 0
}

sed -e "s|{{root}}|$scratch|g" -e "s|{{launcher}}|$seat_launcher|g" "$root/scripts/smoke-prompt.md" \
  >"$scratch/prompt.md"
# The session runs in the primary checkout of the code repository, so the START line of a role agent that inherits the
# folder of the controller names that checkout and not the worktree. The CLI checks each command of the compound
# cd <worktree> && git rev-parse --show-toplevel of the implementer and fix briefs against the allow rules. The reader
# parks on sleep in the background, and the main loop waits for the answer of the reader with sleep in the foreground.
session lane "$code" "$(cat "$scratch/prompt.md")" \
  'mcp__pipeline__*' Agent SendMessage Read Glob Grep Write Edit 'Bash(cd *)' 'Bash(git *)' 'Bash(sleep *)'
status=$?
show lane "$status"
if [[ $status -ne 0 ]]; then
  echo "FAIL: the session of the lane ended with exit $status, so no other session starts and no check runs"
  finish 1
fi

lanes=("$product"/pipeline/lanes/*/)
lane=${lanes[0]:-$product/pipeline/lanes/none}
lane=${lane%/}
id=${lane##*/}
id=${id%%-*}
journal=$lane/ledger/journal.yaml
state=$lane/ledger/state.yaml

# The answer of the first call of the main loop to the tool $1 whose input passes the jq filter $2, or with true as $3
# the answers of each such call in their order.
answer_of() {
  jq -rs --arg name "$1" --argjson all "${3:-false}" "
    def text: if type == \"string\" then . else map(select(.type == \"text\") | .text) | join(\"\n\") end;
    (map(select(.type == \"user\") | .message.content | arrays | .[] | select(.type == \"tool_result\")
      | {key: .tool_use_id, value: (.content | text)}) | from_entries) as \$results
    | def answers: .[] | select(.type == \"assistant\" and .parent_tool_use_id == null) | .message.content | arrays
      | .[] | select(.type == \"tool_use\" and .name == \$name and (.input | $2)) | \$results[.id] // empty;
    if \$all then answers else first(answers) end
  " "$scratch/lane.jsonl" 2>/dev/null
}

# A lane that stopped at a refusal still ends its session with exit 0, and the register sessions would then cost for
# nothing. A session can get a close refused and make it at a second call, so each answer of lane_close counts.
if ! answer_of mcp__pipeline__lane_close 'true' true | grep -q '^landed: '; then
  echo "FAIL: lane_close answered no landed commit, so no other session starts and no check runs"
  finish 1
fi

# The make-seat-blocks.sh line of the point 2 answer, run as the seat skill runs it. A word in quotes would need a shell
# to split it, so such a line is not run.
point_two() {
  local line words
  line=$(answer_of mcp__pipeline__seat_commands '.point == 2' | sed -n 's/^ *- //p' |
    grep -F '/seats/make-seat-blocks.sh ' | head -n 1)
  echo "point 2: $line"
  [[ $line == "bash $root/plugins/pipeline/seats/make-seat-blocks.sh "* && $line != *[\'\"]* ]] || return 1
  read -ra words <<<"$line"
  "${words[@]}" >"$scratch/point-2.out" 2>&1
}
point_two
point_two_status=$?

register_prompt() {
  echo "Use no skill, and call no tool other than mcp__pipeline__register_add. Call it five times, one call after" \
    "the other, each with kind idea, origin controller, the body \"Added by the smoke run.\" and the title" \
    "\"Item $1-<n>\", where <n> runs from 1 to 5. Answer with the five ids that it answered."
}
registers=(register-a register-b)
pids=()
for name in "${registers[@]}"; do
  session "$name" "$product" "$(register_prompt "$name")" mcp__pipeline__register_add &
  pids+=("$!")
done
for n in "${!registers[@]}"; do
  wait "${pids[$n]}"
  show "${registers[$n]}" "$?"
done

failed=0
# Usage: check <exit status of the check> <label>
check() {
  if [[ $1 -eq 0 ]]; then
    echo "pass: $2"
  else
    echo "FAIL: $2"
    failed=1
  fi
}

# The value of the key $2 in the flow mapping $1 of a journal line.
field() {
  sed -n "s/.*[{ ]$2: \([^,}]*\).*/\1/p" <<<"$1" | tr -d "'\""
}

# The first run line of the dispatch $1 in the journal.
run_line() {
  grep -E "event: run, ref: '?$1'?[,}]" "$journal" | head -n 1
}

# The role of the dispatch $1 in the state of the lane.
role_of() {
  awk -v ref="$1" '
    /^  [^ ]/ { key = $0; sub(/^  /, "", key); sub(/:$/, "", key); gsub(/'\''/, "", key); inside = (key == ref); next }
    inside && /^    role: / { print $2; exit }
  ' "$state"
}

# The entries of the list $2 in the frontmatter of the agent definition $1.
card_list() {
  awk -v key="$2" '
    NR > 1 && /^---$/ { exit }
    $0 ~ "^" key ":" { inside = 1; next }
    inside && /^  - / { sub(/^  - /, ""); print; next }
    { inside = 0 }
  ' "$1"
}

# The value of the line that starts with $2 in the text $1, without the marks of Markdown and quotes around it.
line_of() {
  sed -n "s/^[-*> ]*$2:[* ]*//p" <<<"$1" | head -n 1 | tr -d '`"' | tr -s ' ' | sed 's/ *$//'
}

conventions_loaded() {
  jq -se --arg plugins "$root/plugins" 'first(.[] | select(.type == "system" and .subtype == "init"))
    | any(.plugins[]?; .path == "\($plugins)/conventions") and any(.plugins[]?; .path == "\($plugins)/pipeline")
      and any(.tools[]?; . == "mcp__pipeline__dispatch")' "$scratch/lane.jsonl" >/dev/null
}

commits_are_signed_records() {
  local commits commit files items
  commits=$(git -C "$product" rev-list --all 2>/dev/null)
  [[ -n $commits ]] || return 1
  for commit in $commits; do
    [[ $(git -C "$product" log -1 '--format=%G?' "$commit") == [GU] ]] || return 1
    files=$(git -C "$product" show --name-only --format= "$commit")
    [[ -n $files ]] || return 1
    if grep -qv '^pipeline/' <<<"$files"; then return 1; fi
  done
  [[ ! -e $product/.git/pipeline.lock ]] || return 1
  # The lane can file items of its own, a residual of lane_close among them, so the count takes the titles of the
  # register sessions alone. Two sessions that took one id would leave fewer than ten.
  # A glob that nullglob empties leaves grep with no file, and grep then reads stdin, which stalls a run on a terminal.
  items=$(grep -lE "^title: '?Item register-" "$product"/pipeline/register/items/R-*.md 2>/dev/null </dev/null | wc -l)
  echo "  register: $items items of the register sessions"
  [[ $items -eq 10 && -f $product/pipeline/register/items/R-0001.md ]]
}

lane_opened() {
  local stages
  stages=$(answer_of mcp__pipeline__lane_open 'true' | grep -c '^  - id: ')
  echo "  lane_open: $stages stages, base $(sed -n 's/^base: //p' "$lane/lane.yaml") for the merge base $base"
  [[ $stages -eq 14 ]] && grep -qx "base: $base" "$lane/lane.yaml"
}

runs_counted() {
  local line ref purpose role key agent outline plan ok=0
  local -A roles=()
  while IFS= read -r line; do
    ref=$(field "$line" ref)
    [[ -n $ref ]] || continue
    if [[ $(field "$line" model) != *opus* ]]; then echo "  run: $ref has the model $(field "$line" model)"; ok=1; fi
    for key in cache_read cache_write in out; do
      [[ $(field "$line" "$key") =~ ^[0-9]+$ ]] || { echo "  run: $ref has no count $key"; ok=1; }
    done
    purpose=${ref%/*}
    purpose=${purpose##*/}
    case $purpose in
      spec | outline | plan) role=author ;;
      implement | fix) role=implementer ;;
      read) role=reader ;;
      review | rereview) role=reviewer ;;
      *) role=$(role_of "$ref") ;;
    esac
    roles[$role]=1
  done < <(grep 'event: run' "$journal")
  for role in author implementer reader reviewer; do
    [[ -n ${roles[$role]:-} ]] || { echo "  run: no run line of the role $role"; ok=1; }
  done
  agent=$(field "$(run_line "$id/01/implement/1")" agent)
  if [[ -z $agent || $(field "$(run_line "$id/01/fix/1")" agent) != "$agent" ]]; then
    echo "  run: the fix round ran as the agent $(field "$(run_line "$id/01/fix/1")" agent), the implementer as $agent"
    ok=1
  fi
  agent=$(field "$(run_line "$id/-/spec/1")" agent)
  outline=$(field "$(run_line "$id/-/outline/1")" agent)
  if [[ -z $agent || $outline != "$agent" ]]; then
    echo "  run: $id/-/outline/1 ran as the agent $outline, the spec as $agent"
    ok=1
  fi
  plan=$(field "$(run_line "$id/-/plan/1")" agent)
  if [[ -z $plan || $plan == "$agent" ]]; then
    echo "  run: $id/-/plan/1 ran as the agent $plan, the spec as $agent, where a plan starts an author of its own"
    ok=1
  fi
  return "$ok"
}

cut_from() {
  if [[ -f $1 ]] && grep -qF "$2" "$1" && ! grep -q '{{' "$1"; then return 0; fi
  echo "  brief: $1 is not a cut of its template"
  return 1
}

lane_records() {
  local item=$product/pipeline/register/items/R-0001.md tasks=$lane/tasks/01 number landed ok=0
  [[ $(awk 'NF { last = $0 } END { print last }' "$lane/spec.md" 2>/dev/null) == 'SPEC COMPLETE' ]] ||
    { echo "  spec: spec.md does not end with SPEC COMPLETE"; ok=1; }
  for file in brief.md report.md review.md; do
    [[ -f $tasks/$file ]] || { echo "  task: tasks/01 holds no $file"; ok=1; }
  done
  cut_from "$lane/scratch/briefs/$id---spec-1.md" "You are an author of lane $id." || ok=1
  cut_from "$tasks/brief.md" "You are the implementer of lane $id." || ok=1
  cut_from "$lane/scratch/briefs/$id-01-fix-1.md" "this run is fix round 1 of task 1" || ok=1
  cut_from "$lane/scratch/briefs/$id-01-rereview-1.md" "You are a reviewer of lane $id." || ok=1
  number=$(sed -n 's/^lane: //p' "$lane/lane.yaml" 2>/dev/null)
  landed=$(git -C "$code" rev-parse main)
  if ! { grep -qx 'state: closed' "$item" && grep -qx "  lane: $number" "$item" &&
    grep -qE "^ +commit: '?${landed:0:7}" "$item"; } 2>/dev/null; then
    echo "  register: R-0001 is not closed with the lane $number and the landed commit $landed"
    ok=1
  fi
  return "$ok"
}

plain() {
  tr -d '`"' <<<"$1" | tr -s ' ' | sed 's/^ *//; s/ *$//'
}

# The tools of the pipeline that a role agent is offered, sorted.
ROLE_TOOLS=mcp__pipeline__register_add,mcp__pipeline__report_submit,mcp__pipeline__status

contexts_reported() {
  local lanes_line n ref role file text card skill name title tools pipeline files start ok=0
  lanes_line=$(plain "$(awk '/^## Workflow: lanes$/ { found = 1; next } found && NF { print; exit }' \
    "$root/plugins/conventions/instructions/conventions.md")")
  for n in 1 2 3 4; do
    ref=$id/-/other/$n
    role=$(role_of "$ref")
    file=$lane/reviews/other-$n.md
    [[ -n $role && -f $file ]] || { echo "  context: the run $ref left no report"; ok=1; continue; }
    text=$(cat "$file")
    card=$root/plugins/pipeline/agents/$role.md
    while IFS= read -r skill; do
      name=${skill#*:}
      title=$(sed -n 's/^# //p' "$root/plugins/${skill%%:*}/skills/$name/SKILL.md" | head -n 1)
      grep -qiF -e "$name" -e "${title:-$name}" <<<"$(line_of "$text" SKILLS)" ||
        { echo "  context: the $role did not name the skill $skill"; ok=1; }
    done < <(card_list "$card" skills)
    tools=$(line_of "$text" TOOLS)
    while IFS= read -r skill; do
      ! grep -qw "$skill" <<<"$tools" || { echo "  context: the $role holds the disallowed tool $skill"; ok=1; }
    done < <(card_list "$card" disallowedTools)
    # A role agent can join the names with "and", quote them or end the line with a period, so the parse picks each
    # name out by its pattern. The class holds each character of an MCP tool name, so status2 does not read as status.
    pipeline=$(line_of "$text" PIPELINE | grep -oE 'mcp__pipeline__[A-Za-z0-9_-]+' | LC_ALL=C sort -u | paste -sd, -)
    if [[ $pipeline != "$ROLE_TOOLS" ]]; then
      echo "  context: the $role holds the pipeline tools ${pipeline:-none}"
      ok=1
    fi
    start=$(line_of "$text" START)
    if grep -qw Bash <<<"$tools" && [[ $start != "$worktree" ]]; then
      echo "  context: the $role started in $start"
      ok=1
    fi
    files=$(line_of "$text" FILES)
    if [[ $role == reader ]]; then
      echo "record: the reader held the instruction files $files"
      echo "record: the reader quoted under Workflow: lanes: $(line_of "$text" LANES)"
    elif [[ $(plain "$(line_of "$text" LANES)") != "$lanes_line" ]]; then
      echo "  context: the $role quoted under Workflow: lanes: $(line_of "$text" LANES)"
      ok=1
    fi
  done
  text=$(line_of "$(result_of lane .result)" LANES)
  if [[ $(plain "$text") != "$lanes_line" ]]; then
    echo "  context: the session quoted under Workflow: lanes: $text"
    ok=1
  fi
  return "$ok"
}

# The value of the key $2 in the origin of the register item $1. The target of an item holds a lane too, so the key is
# read under origin: alone.
origin_of() {
  awk -v key="$2" '
    /^[^ ]/ { inside = ($0 == "origin:"); next }
    inside && /^  [^ ]/ && $1 == key ":" { print $2; exit }
  ' "$1"
}

# The register_add of a role agent lands in a commit, with the origin agent and the lane of its run.
role_item_added() {
  local file number by from commit ok=0
  number=$(sed -n 's/^lane: //p' "$lane/lane.yaml" 2>/dev/null)
  # A glob that nullglob empties leaves grep with no file, and grep then reads stdin, which stalls a run on a terminal.
  file=$(grep -lE "^title: '?Smoke item of the implementer'?$" "$product"/pipeline/register/items/R-*.md 2>/dev/null \
    </dev/null | head -n 1)
  if [[ -z $file ]]; then
    echo "  register: no item has the title Smoke item of the implementer"
    return 1
  fi
  by=$(origin_of "$file" by)
  from=$(origin_of "$file" lane)
  if [[ $by != agent ]]; then
    echo "  register: the item ${file##*/} of the implementer has the origin ${by:-none} in place of agent"
    ok=1
  fi
  if [[ -z $number || $from != "$number" ]]; then
    echo "  register: the item ${file##*/} of the implementer has the origin lane ${from:-none} in place of the lane" \
      "${number:-none} of the run"
    ok=1
  fi
  commit=$(git -C "$product" log -1 --format=%H -- "${file#"$product"/}" 2>/dev/null)
  if [[ -z $commit ]]; then
    echo "  register: the item ${file##*/} of the implementer is in no commit of the product repository $product"
    ok=1
  fi
  return "$ok"
}

# seat_commands answers the runs of point 1 only once the commit of the lane folder holds spec.md and plan.md, and it
# writes nothing into the worktree.
seats_prepared() {
  local blocks=$lane/reviews/point-2 regular=$lane/reviews/point-1/point1-regular-seat.md ok=0
  if ! answer_of mcp__pipeline__seat_commands '.point == 1' |
    grep -qF "bash $root/plugins/pipeline/seats/run-seat.sh " || [[ ! -f $regular ]]
  then
    echo "  point 1: seat_commands answered no runs"
    ok=1
  fi
  if ! { grep -qx "Product: $product" "$regular" && grep -qE '^Commit: [0-9a-f]+$' "$regular"; } 2>/dev/null; then
    echo "  point 1: the regular block names no Product: $product with a Commit: line"
    ok=1
  fi
  [[ ! -e $worktree/pipeline-review ]] || { echo "  point 1: the worktree holds pipeline-review"; ok=1; }
  if ! { [[ $point_two_status -eq 0 ]] && grep -qx "Repository: $worktree" "$blocks/point2-regular-seat.md" &&
    grep -qx 'Focus: none' "$blocks/point2-adversarial-seat.md"; } 2>/dev/null; then
    echo "  point 2: make-seat-blocks.sh wrote no two blocks"
    ok=1
  fi
  return "$ok"
}

run_inputs() {
  local n ref role line write input ok=0
  for n in 1 2 3 4; do
    ref=$id/-/other/$n
    role=$(role_of "$ref")
    line=$(run_line "$ref")
    write=$(field "$line" cache_write)
    input=$(field "$line" in)
    if [[ $write =~ ^[0-9]+$ && $input =~ ^[0-9]+$ ]]; then
      echo "run input: ${role:-unknown} $((write + input)) tokens of cache writes and uncached input over the run" \
        "(cache_write $write, in $input)"
    else
      echo "  run input: the run $ref has no run line with counts"
      ok=1
    fi
  done
  return "$ok"
}

# The reader writes its answer and its report in the turn after the wake of its background command, so a wake that a
# hook denies leaves both missing, and a reader that answers in one turn leaves one run line of its run.
read_answered() {
  local ref=$id/-/read/1 answer=$scratch/read-answer.md runs ok=0
  if [[ $(awk 'NF { last = $0 } END { print last }' "$answer" 2>/dev/null) != 'REPORT COMPLETE' ]]; then
    echo "  read: $answer is missing or does not end with REPORT COMPLETE"
    ok=1
  fi
  [[ -f $lane/reviews/read-1.md ]] || { echo "  read: the lane holds no report reviews/read-1.md of $ref"; ok=1; }
  runs=$(grep -cE "event: run, ref: '?$ref'?[,}]" "$journal" 2>/dev/null)
  if [[ ${runs:-0} -lt 2 ]]; then
    echo "  read: the journal holds ${runs:-0} run lines of $ref, where a reader that parked and woke leaves two"
    ok=1
  fi
  return "$ok"
}

conventions_loaded
check $? 'the session loaded pipeline with conventions from their folders'
lane_opened
check $? 'lane_open answered the 14 stages of a plan lane and recorded the merge base'
commits_are_signed_records
check $? 'each commit of the product repository is signed and touches pipeline/ alone after the two register sessions'
runs_counted
check $? 'the journal holds a run line per role with four counts and opus, and a resume keeps its agent'
lane_records
check $? 'the spec, the briefs of the four templates, the reports of task 1 and the closed item are in place'
contexts_reported
check $? "each role named its skills, each but the reader quoted the bundled file, none holds a disallowed tool, each \
holds register_add, report_submit and status of the pipeline alone, and each with Bash started in the worktree"
role_item_added
check $? 'the implementer added a committed register item whose origin names agent and the lane of its run'
seats_prepared
check $? 'the blocks of review point 1 name the product commit and make-seat-blocks.sh wrote the two blocks of point 2'
run_inputs
check $? 'the run of each role has a run line with its cache writes and uncached input'
read_answered
check $? 'the reader parked on its background command, and after its wake wrote its answer and handed in its report'

finish "$failed"
