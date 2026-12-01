#!/usr/bin/env bash
# Type-checks the hooks module and the tests of each plugin that has a module, against the engine's type file.
# A session that loads a plugin interactively lays the types into its .claude-plugin/types/. Where that folder is
# missing, as after a headless load or in a fresh clone, pass the type file that the plugin-authoring skill writes when
# it loads.
#
# Usage: bash scripts/typecheck.sh [<type file>]
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
type_file=${1:-}
if [[ -n $type_file && $type_file != /* ]]; then
  type_file=$PWD/$type_file
fi

scratch=''
trap '[[ -z $scratch ]] || rm -rf "$scratch"' EXIT

failed=0
for plugin in conventions pipeline; do
  dir=$root/plugins/$plugin
  if [[ ! -f $dir/hooks/register.ts ]]; then
    echo "$plugin: skipped, no hooks/register.ts"
    continue
  fi

  if [[ -d $dir/.claude-plugin/types ]]; then
    against=.claude-plugin/types/
    config=$dir
  elif [[ -n $type_file && ! -f $type_file ]]; then
    # The folder of the type file changes with each build of the CLI, so a stale path is likely, and tsc names only the
    # module that it cannot find.
    echo "$plugin: failed, no type file at $type_file"
    failed=1
    continue
  elif [[ -n $type_file && $dir$type_file == *[\"\\]* ]]; then
    # The paths go into the scratch config as JSON strings, which a quote ends, and tsc reads a backslash in an include
    # as a separator.
    echo "$plugin: failed, a quote or a backslash in $dir or $type_file"
    failed=1
    continue
  elif [[ -n $type_file ]]; then
    against=$type_file
    scratch=$(mktemp -d)
    config=$scratch/tsconfig.json
    # The include of an extending config resolves against the scratch folder, so each path is absolute.
    cat >"$config" <<EOF
{
  "extends": "$dir/tsconfig.json",
  "include": ["$type_file", "$dir/hooks", "$dir/tests"]
}
EOF
  else
    # The run fails even with a type file at hand, so the gate checks only against a file that the caller names. Older
    # folders of the bundled skill stay behind, so the newest file is the one to suggest.
    newest=''
    while IFS= read -r file; do
      if [[ -z $newest || $file -nt $newest ]]; then
        newest=$file
      fi
    done < <(find "${TMPDIR:-/tmp}/claude-$(id -u)/bundled-skills" -path '*/plugin-authoring/types/claude-code.d.ts' \
      2>/dev/null)
    if [[ -n $newest ]]; then
      echo "$plugin: failed, no .claude-plugin/types/ and no type file given." \
        "The newest bundled type file is $newest, which the argument can name."
    else
      echo "$plugin: failed, no .claude-plugin/types/ and no type file given"
    fi
    failed=1
    continue
  fi

  # The diagnostics go to stderr, so stdout keeps one line per plugin.
  if tsc -p "$config" >&2; then
    echo "$plugin: passed against $against"
  else
    echo "$plugin: failed against $against"
    failed=1
  fi

  if [[ -n $scratch ]]; then
    rm -rf "$scratch"
    scratch=''
  fi
done

exit "$failed"
