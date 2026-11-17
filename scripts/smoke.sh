#!/usr/bin/env bash
# Starts one headless session with the plugins of this repository against scratch repositories, and checks the records
# that the pipeline module leaves in the product repository. The session runs through the launcher that the argument
# names, so the owner's credentials and model routing stay in the launcher.
#
# The scratch folder goes when each check passes, and stays for a look when one fails. The session writes the project
# map and its binding into the store of pipeline@inline, the file plugins/store/pipeline_inline-<hash>.json in the
# configuration folder of the engine. The engine names that file by the plugin name and its source alone, so each
# --plugin-dir session of a plugin named pipeline shares it. The script deletes the file whole when the run made it and
# each of its keys points into the scratch folder. In each other case it writes nothing, because another session can
# write the file at the same moment, and it names each key of the file that points into the scratch folder. It reads no
# store file of an installed plugin.
#
# Usage: bash scripts/smoke.sh <launcher>
set -uo pipefail

launcher=${1:?Usage: bash scripts/smoke.sh <launcher>}
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
store=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/store

for tool in git jq; do
  command -v "$tool" >/dev/null || { echo "smoke: $tool is missing" >&2; exit 2; }
done

scratch=$(mktemp -d)
code=$scratch/code
worktree=$scratch/code-smoke
product=$scratch/product

setup() {
  git init -q -b main "$code" &&
    mkdir -p "$code/src" &&
    echo smoke >"$code/src/app.txt" &&
    git -C "$code" add src/app.txt &&
    git -C "$code" commit -q -m 'Start the code' &&
    git -C "$code" worktree add -q -b smoke "$worktree" &&
    # The product repository starts with no commit, so each commit in it is one that the module made.
    git init -q -b main "$product"
}
if ! setup; then
  echo "smoke: the scratch repositories in $scratch could not be made" >&2
  exit 2
fi

shopt -s nullglob
stores_before=("$store"/pipeline_inline-*.json)

sed "s|{{root}}|$scratch|g" "$root/scripts/smoke-prompt.md" >"$scratch/prompt.md"

# The session variables of a calling session would make the launcher join that session instead of starting its own.
env -C "$worktree" \
  -u CLAUDECODE -u CLAUDE_EFFORT -u CLAUDE_CODE_CHILD_SESSION -u CLAUDE_CODE_SESSION_ID \
  -u CLAUDE_CODE_MESSAGING_SOCKET -u CLAUDE_CODE_MESSAGING_TOKEN -u CLAUDE_CODE_SESSION_ATTENDED \
  -u CLAUDE_CODE_ENTRYPOINT \
  "$launcher" -p "$(cat "$scratch/prompt.md")" \
  --model opus \
  --plugin-dir "$root/plugins/conventions" \
  --plugin-dir "$root/plugins/integrations" \
  --plugin-dir "$root/plugins/pipeline" \
  --allowedTools 'mcp__pipeline__*' \
  --debug-file "$scratch/session.debug" \
  --output-format json >"$scratch/session.json" 2>"$scratch/session.err"
status=$?
cost=$(jq -r '.total_cost_usd // "unknown"' "$scratch/session.json" 2>/dev/null)
echo "session: exit $status, cost $cost USD, folder $scratch"
echo "--- answer of the session"
jq -r '.result // "(no result)"' "$scratch/session.json" 2>/dev/null || cat "$scratch/session.json"
echo "---"

stores=("$store"/pipeline_inline-*.json)
# A launcher that sets another configuration folder keeps the store there, out of the script's sight.
[[ ${#stores[@]} -gt 0 ]] || echo "store: $store holds no store file of pipeline@inline after the run"
for file in "${stores[@]}"; do
  # One line per key, led by all, some or none: how much of its value points into the scratch folder. A record of a
  # session or an agent points there by its product, and a map such as projects by each of its entries, because another
  # session can add its own project to the map of a file that the run made.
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

failed=0
check() {
  local label=$1
  shift
  if "$@"; then
    echo "pass: $label"
  else
    echo "FAIL: $label"
    failed=1
  fi
}

commits_are_signed_records() {
  local commits commit files
  commits=$(git -C "$product" rev-list --all 2>/dev/null)
  [[ -n $commits ]] || return 1
  for commit in $commits; do
    [[ $(git -C "$product" log -1 '--format=%G?' "$commit") == [GU] ]] || return 1
    files=$(git -C "$product" show --name-only --format= "$commit")
    [[ -n $files ]] || return 1
    if grep -qv '^pipeline/' <<<"$files"; then return 1; fi
  done
}

no_lock_left() {
  [[ ! -e $product/.git/pipeline.lock ]]
}

register_written() {
  local items=("$product"/pipeline/register/items/R-*.md)
  [[ ${#items[@]} -eq 1 && -f $product/pipeline/register/INDEX.md ]]
}

lane_written() {
  local lanes=("$product"/pipeline/lanes/*/lane.yaml)
  [[ ${#lanes[@]} -eq 1 ]]
}

# The main loop's run line names no agent, and a turn with usage gives it the four counts.
controller_run_counted() {
  local journals=("$product"/pipeline/lanes/*/ledger/journal.yaml)
  [[ ${#journals[@]} -eq 1 ]] || return 1
  grep 'event: run' "${journals[0]}" | grep -v 'agent:' | grep -E 'cache_read: [0-9]+' |
    grep -E 'cache_write: [0-9]+' | grep -E '[{ ]in: [0-9]+' | grep -E 'out: [0-9]+' >/dev/null
}

check 'each commit of the product repository is signed and touches pipeline/ alone' commits_are_signed_records
check 'no pipeline.lock folder is left' no_lock_left
check 'the register holds one item file and INDEX.md' register_written
check 'the folder of the one lane holds lane.yaml' lane_written
check 'the journal holds a run line of the controller with four counts' controller_run_counted

if [[ $failed -ne 0 ]]; then
  echo "smoke: failed, the scratch folder $scratch stays"
  exit 1
fi
rm -rf "$scratch"
echo 'smoke: passed'
