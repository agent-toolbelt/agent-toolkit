#!/usr/bin/env bash
# Reads a pull request on GitHub through gh, with the login of gh on the machine. Its view holds one fact per line: its
# state, with the merge commit once it is merged, its head commit, its merge state, each finished check of the head,
# each comment of the conversation and each submitted review.
# Usage: pull-request.sh read <url> <view file> [<account>...]
#        pull-request.sh watch <url> <view file> [<account>...]
#        pull-request.sh text <url> <text file> [<account>...]
#        pull-request.sh commits <worktree> <old head> <head> <commits file>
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
# text writes the text file anew, with one section per comment of the conversation and per submitted review whose line
# says trusted and that holds text, and per check run of the head that completed with a conclusion other than NEUTRAL,
# SKIPPED and SUCCESS and whose link names a job of GitHub Actions in the repository of the pull request. A section
# opens with "=== " and the line of the view of its action or its check. The body of a comment or a review follows it,
# then for a review each comment in the code under a line "--- <path>:<line>", and for a check the log of the failed
# steps of its job with "| " at the head of each line, since the code of the pull request writes the log and a line of
# it could otherwise stand as a header. text prints the line of each section that it wrote and nothing else.
# commits writes the log of the commits of <old head>..<head> to the commits file, each with its message and its diff,
# and a merge commit with the difference between a new merge of its parents and the commit. It prints the hash of each
# commit of the range and nothing else, and it writes no file for a range with a merge of more than two parents.
# Exit codes: 0 a mode that ended its work, 2 a mode other than these four, a count of arguments that the mode does not
# take, an account that is empty or holds white space, a view file that watch cannot read or a range of commits with a
# merge of more than two parents, 5 from jq where text finds a trusted review of the view that the list of the reviews
# lacks, and the status of gh or of git where a read failed.
set -euo pipefail

refuse() {
  printf 'pull-request.sh takes %s, or %s, not "%s".\n' \
    'the mode read, watch or text with the URL of a pull request, a file and accounts' \
    'the mode commits with a worktree, an old head, a head and a file' "$1" >&2
  exit 2
}
case "${1-}" in
  read | watch | text) [ "$#" -ge 3 ] || refuse "$*" ;;
  commits) [ "$#" -eq 5 ] || refuse "$*" ;;
  *) refuse "$*" ;;
esac

if [ "$1" = commits ]; then
  worktree="$2"
  range="$3..$4"
  file="$5"
  # git shows the resolution of a merge of two parents alone, so an edit inside a merge of more parents would stand in
  # no diff of the file.
  merges="$(git -C "$worktree" rev-list --min-parents=3 "$range")"
  if [ -n "$merges" ]; then
    echo "pull-request.sh commits takes no merge of more than two parents, and $range holds ${merges//$'\n'/ }." >&2
    exit 2
  fi
  # A diff driver of the git configuration would show the change in another form than the commits hold it.
  git -C "$worktree" log --reverse --patch --diff-merges=remerge --no-ext-diff --no-textconv "$range" >"$file"
  git -C "$worktree" rev-list --reverse "$range"
  exit 0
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

# gh pr view --jq takes no variable of jq, so the names reach each program through the environment of the process that
# evaluates it, one per line, and a name stays data of the program and never becomes its text.
login="$(gh api user --jq .login)"
trusted_logins="$(printf '%s\n' "$login" "${@:4}")"

# A program that prints the line of a comment, a review or a check run takes these definitions, so that a line of text
# equals the line of the view. A review in the state PENDING is one that its author has not submitted.
# shellcheck disable=SC2016 # Each $ names a variable of jq, which gh or jq evaluates.
line_definitions='
  def trusted_logins: $ENV.TRUSTED_LOGINS | split("\n");
  def word:
    if (.authorAssociation | IN("COLLABORATOR", "MEMBER", "OWNER")) or (.author.login | IN(trusted_logins | .[]))
    then "trusted" else "outside" end;
  def comment_line: "comment \(.id) \(.author.login) \(.authorAssociation) \(word)";
  def review_line: "review \(.id) \(.author.login) \(.authorAssociation) \(word) \(.state)";
  def check_run_line: "check \(.name) \(.conclusion) \(.completedAt)";
  def submitted_reviews: .reviews[] | select(.state != "PENDING");'

# gh answers statusCheckRollup as null for a head with no check. A status context in the state PENDING or EXPECTED has
# not finished.
program="$line_definitions"'
  (if .state == "MERGED" then "state MERGED \(.mergeCommit.oid)" else "state \(.state)" end),
  "head \(.headRefOid)",
  "merge-state \(.mergeStateStatus)",
  (.statusCheckRollup // [] | .[]
    | if .__typename == "CheckRun"
      then select(.status == "COMPLETED") | check_run_line
      else select(.state != "PENDING" and .state != "EXPECTED") | "check \(.context) \(.state) \(.startedAt)"
      end),
  (.comments[] | comment_line),
  (submitted_reviews | review_line)'

# The inputs are the view and the two lists of gh api, each an array of its pages. The view names a review by its node
# id and a comment in the code names its review by number, so the reviews of the REST endpoint join the two. A trusted
# review that this list lacks ends the program, since its comments in the code would stay out of the file with no word,
# and an approval would read as one with no text. A comment in the code takes the word of its review, so the script
# decides on the fields of the view alone, and an outdated one names its line as original_line alone. An app with the
# right to write checks sets the link of a check run, so a job counts only in the link that GitHub Actions gives it in
# the repository of the pull request: another form could pass gh run view a word that starts with - or the log of
# another repository.
# shellcheck disable=SC2016 # Each $ names a variable of jq, which jq evaluates.
text_program="$line_definitions"'
  def holds_text: .body | test("\\S");
  input as $view | [input[][]] as $reviews | [input[][]] as $code
  | $view
  | {actions: [
      (.comments[] | select(word == "trusted" and holds_text) | {line: comment_line, text: .body}),
      (submitted_reviews | select(word == "trusted")
        | .id as $node
        | [$reviews[] | select(.node_id == $node) | .id] as $numbers
        | if $numbers == [] then error("the list of the reviews holds no entry for the line \(review_line)") else . end
        | [$code[] | select(.pull_request_review_id | IN($numbers[]))] as $in_code
        | select(holds_text or ($in_code | length > 0))
        | {line: review_line,
           text: ([.body] + [$in_code[] | "--- \(.path):\(.line // .original_line)\n\(.body)"] | join("\n"))})],
    checks: [
      .statusCheckRollup // [] | .[]
      | select(.__typename == "CheckRun" and .status == "COMPLETED"
          and (.conclusion | IN("NEUTRAL", "SKIPPED", "SUCCESS") | not)
          and (.detailsUrl | startswith($runs)))
      | {line: check_run_line,
         job: (.detailsUrl | ltrimstr($runs) | capture("\\A(?<run>[0-9]+)/job/(?<job>[0-9]+)\\z") | .job)}]}'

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

if [ "$mode" = text ]; then
  pr="$(gh pr view "$url" --json url,comments,reviews,statusCheckRollup)"
  canonical="$(jq -r .url <<<"$pr")"
  IFS=/ read -r _ _ _ owner repository _ number <<<"$canonical"
  repo="$owner/$repository"
  # gh api takes no --jq with --slurp, and gh evaluates --jq on one input, so jq joins the three reads.
  reviews="$(gh api --paginate --slurp "repos/$repo/pulls/$number/reviews")"
  code="$(gh api --paginate --slurp "repos/$repo/pulls/$number/comments")"
  sections="$(printf '%s\n' "$pr" "$reviews" "$code" \
    | TRUSTED_LOGINS="$trusted_logins" jq -n --arg runs "https://github.com/$repo/actions/runs/" "$text_program")"
  jq -r '.actions[] | "=== \(.line)\n\(.text)"' <<<"$sections" >"$file"
  # A job holds digits alone, so the first space of an entry ends it. A failed gh run view ends the mode, for a run that
  # has not completed too, since a section with no log would let the round of its check close with the cause unread.
  while IFS= read -r -u 3 check; do
    printf '=== %s\n' "${check#* }" >>"$file"
    gh run view --job "${check%% *}" --repo "$repo" --log-failed | sed 's/^/| /' >>"$file"
  done 3< <(jq -r '.checks[] | "\(.job) \(.line)"' <<<"$sections")
  jq -r '.actions[].line, .checks[].line' <<<"$sections"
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
