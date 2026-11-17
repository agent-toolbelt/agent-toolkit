#!/usr/bin/env bash
# Usage: make-seat-blocks.sh REPO BASE_REF HEAD OUT_DIR PREFIX [FOCUS_FILE]
# Writes OUT_DIR/PREFIX-regular-seat.md (the scope block) and OUT_DIR/PREFIX-adversarial-seat.md (the block plus
# the Focus line from FOCUS_FILE, or "Focus: none") for the range BASE_REF..HEAD of the checkout REPO.
set -euo pipefail
REPO=$1; BASE_REF=$2; HEAD=$(git -C "$REPO" rev-parse "$3"); OUT=$4; PREFIX=$5; FOCUS=${6:-}
MB=$(git -C "$REPO" merge-base "$BASE_REF" "$HEAD")
LOG=$(git -C "$REPO" log --oneline --reverse "$MB..$HEAD")
mkdir -p "$OUT"
{ echo "Repository: $REPO"; echo "Target: branch diff against $BASE_REF"; echo "Base ref: $BASE_REF"
  echo "Merge-base: $MB"; echo "Head: $HEAD"; echo "Commit log, oldest first:"; echo "$LOG"; } > "$OUT/$PREFIX-regular-seat.md"
{ cat "$OUT/$PREFIX-regular-seat.md"
  if [ -n "$FOCUS" ] && [ -f "$FOCUS" ]; then cat "$FOCUS"; else echo "Focus: none"; fi; } > "$OUT/$PREFIX-adversarial-seat.md"
echo "$OUT/$PREFIX-regular-seat.md"; echo "$OUT/$PREFIX-adversarial-seat.md"
