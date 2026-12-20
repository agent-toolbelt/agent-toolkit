#!/usr/bin/env bash
# Reads a pull request on GitHub through gh, with the login of gh on the machine, and prints its view, one fact per
# line: its state, with the merge commit once it is merged, its head commit, its merge state, each finished check of
# the head, each comment of the conversation and each submitted review.
# Usage: pull-request.sh read <url> <view file> [<account>...]
#        pull-request.sh watch <url> <view file> [<account>...]
# The trusted set of the pull request holds each author at the association COLLABORATOR, MEMBER or OWNER, the login
# of gh and each account of the arguments, which is the login of an author. The line of a comment and the line of a
# review give the login and the association of their author and the word trusted for an author in the set or outside
# for each other author:
#   comment <id> <login> <association> <word>
#   review <id> <login> <association> <word> <state>
# An account matches a login only where each letter has the same case.
# read writes the view to the view file and prints it. watch reads the view at once and then every 60 seconds, and at
# the first view with a line that the view file lacks, it prints those lines and writes the view to the view file. A
# line that left the view ends no watch. A watch keeps the login of gh and the accounts of its start.
# Exit codes: 0 read wrote the view or watch found a new line, 2 a mode other than read and watch, a missing argument,
# an account that is empty or holds white space or a view file that watch cannot read, and the status of gh where a
# read of its login or of the pull request failed.
set -euo pipefail

if [ "$#" -lt 3 ] || [[ "$1" != read && "$1" != watch ]]; then
  echo "pull-request.sh takes the mode read or watch, the URL of a pull request and a view file, not \"$*\"." >&2
  exit 2
fi
# An empty account would match an author whose login the view prints empty, and a line break would make two names out
# of one in TRUSTED_LOGINS below.
for account in "${@:4}"; do
  if [[ -z "$account" || "$account" =~ [[:space:]] ]]; then
    printf 'pull-request.sh takes each account as a login that is not empty and holds no white space, not %q.\n' \
      "$account" >&2
    exit 2
  fi
done
mode="$1"
url="$2"
file="$3"

# gh pr view --jq takes no variable of jq, so the names reach the program through the environment of gh, one per line,
# and a name stays data of the program and never becomes its text.
login="$(gh api user --jq .login)"
trusted_logins="$(printf '%s\n' "$login" "${@:4}")"

# A program that prints the line of a comment or a review takes these definitions, so that each line of one action
# reads alike.
# shellcheck disable=SC2016 # Each $ names a variable of jq, which gh evaluates.
action_lines='
  def word($trusted):
    if (.authorAssociation | IN("COLLABORATOR", "MEMBER", "OWNER")) or (.author.login | IN($trusted[]))
    then "trusted" else "outside" end;
  def trusted_logins: $ENV.TRUSTED_LOGINS | split("\n");
  def comment_line: "comment \(.id) \(.author.login) \(.authorAssociation) \(word(trusted_logins))";
  def review_line: "review \(.id) \(.author.login) \(.authorAssociation) \(word(trusted_logins)) \(.state)";'

# gh answers statusCheckRollup as null for a head with no check. A status context in the state PENDING or EXPECTED has
# not finished, and a review in the state PENDING is one that its author has not submitted.
program="$action_lines"'
  (if .state == "MERGED" then "state MERGED \(.mergeCommit.oid)" else "state \(.state)" end),
  "head \(.headRefOid)",
  "merge-state \(.mergeStateStatus)",
  (.statusCheckRollup // [] | .[]
    | if .__typename == "CheckRun"
      then select(.status == "COMPLETED") | "check \(.name) \(.conclusion) \(.completedAt)"
      else select(.state != "PENDING" and .state != "EXPECTED") | "check \(.context) \(.state) \(.startedAt)"
      end),
  (.comments[] | comment_line),
  (.reviews[] | select(.state != "PENDING") | review_line)'

view() {
  local lines rereads=0
  while :; do
    # Bash runs the command substitution that takes the view without set -e, so the status of a failed gh leaves view
    # here, and the assignment of the view ends the script with it.
    lines="$(TRUSTED_LOGINS="$trusted_logins" \
      gh pr view "$url" --json state,mergeCommit,headRefOid,mergeStateStatus,statusCheckRollup,comments,reviews \
      --jq "$program")" || return $?
    # GitHub answers UNKNOWN until it has computed the merge state after a push, and a watch that ended on that line
    # would tell the controller nothing.
    if ! grep -Fxq 'state OPEN' <<<"$lines" || ! grep -Fxq 'merge-state UNKNOWN' <<<"$lines"; then
      break
    fi
    if [ "$rereads" -eq 5 ]; then
      lines="$(grep -Fxv 'merge-state UNKNOWN' <<<"$lines")"
      break
    fi
    rereads=$((rereads + 1))
    sleep 2
  done
  printf '%s\n' "$lines"
}

if [ "$mode" = read ]; then
  current="$(view)"
  printf '%s\n' "$current" >"$file"
  printf '%s\n' "$current"
  exit 0
fi

while :; do
  # A failed read ends the watch with no retry, because a watch behind a login that expired would wait with no end and
  # no word.
  current="$(view)"
  status=0
  new="$(grep -Fxv -f "$file" <<<"$current")" || status=$?
  case "$status" in
    0)
      printf '%s\n' "$new"
      printf '%s\n' "$current" >"$file"
      exit 0
      ;;
    1) sleep 60 ;;
    # A view file that grep cannot read would otherwise read as a view with no new line, and the watch would wait with
    # no end.
    *) exit "$status" ;;
  esac
done
