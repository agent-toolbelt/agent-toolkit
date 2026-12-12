---
name: showing-plannotator-reviews
description: Use when the user wants to review a branch, a worktree or its commits in the browser before the pull request opens upstream, asks for a Plannotator review or a local code review with inline comments, or when a Plannotator review's output arrives from a background task, or when a Plannotator diff view lists a changed file with no hunks or says a file is too large to preview.
---

# Showing Plannotator reviews

A Plannotator review is one run of `plannotator review` against a checkout. The command starts a web server on a random
loopback port, blocks until the owner (the human user of the session) submits in the browser, prints the feedback to
stdout and exits.

## Setup requirements

**The binary.** `plannotator` is on the `PATH`, installed as a binary alone. The skill was tested with v0.28.38. The
Claude Code plugin is not installed and stays that way: its hooks (a hooks module, a `PermissionRequest` hook on
`ExitPlanMode` that sends every plan to the browser, a `PreToolUse` hook on `EnterPlanMode` and a `SessionStart` compact
hook) would reach every session on the machine. So there is no `/plannotator-review` slash command. Do not suggest
installing the plugin to get one.

**The settings.** The skill needs four variables in the environment of the session, `PLANNOTATOR_BROWSER=none`,
`PLANNOTATOR_GIT_REMOTE_CHECK=0`, `PLANNOTATOR_REMOTE=0` and `PLANNOTATOR_SHARE=disabled`, and the allow rule
`Bash(plannotator review:*)`. `PLANNOTATOR_PORT` stays unset on purpose: each session gets its own random port, so
several reviews can run at the same time.

## Hard rules

**Loopback only.** Never run with `PLANNOTATOR_REMOTE=1` or `--tailscale`, and never bind to `0.0.0.0`. The server has
no authentication, and its endpoints start agent jobs and stage files. In an SSH session Plannotator switches to remote
mode on its own, which is why the settings pin `PLANNOTATOR_REMOTE=0`. The owner reaches the server through an SSH
tunnel only.

**The bare command.** The allow rule matches `plannotator review ...` and nothing around it. Run it with no environment
variable in front, no `cd ... &&`, no `;` or `&&` chain and no wrapper script, and pass the review directory as an
absolute path argument instead of changing directory. A compound call falls through to the classifier, and a refusal
there blocks that outcome for the rest of the session.

**Posting to GitHub is the owner's action.** The owner's rules require explicit per-comment permission before anything
is posted in their name. When a review view offers to post comments to GitHub, that click is the owner's own, and the
session never triggers it.

## Picking the target

```
plannotator review [--base <ref>] [--diff-type <type>] [--gate] [--json] <directory>
```

`<directory>` is the checkout, usually a worktree, whose HEAD is the branch tip to review. A directory inside a repo
selects its root.

**Pre-PR review of a branch, the default.** `--base <upstream base> --diff-type merge-base`, with the base the pull
request will target, for example `main` or `origin/main`. The session opens on the branch's committed work against the
merge base, with no working tree noise. Run the size check from "Files over 5 MB" first.

**No flags** opens on "All changes": the merge base with the default branch against the working tree, uncommitted and
untracked files included.

`--diff-type` accepts `all`, `branch`, `last-commit`, `local-vs-remote`, `merge-base`, `since-base`, `staged`,
`uncommitted` and `unstaged`. `--base` works with the base-relative types `branch`, `merge-base` and `since-base` alone.
With any other type the command exits 1, for example with `--base has no effect with --diff-type last-commit.` Both
flags set the opening view only. The owner can change diff type and base in the browser at any time.

**A branch that is checked out nowhere.** Create a detached worktree and review that:

```
git worktree add --detach <repo>/.claude/worktrees/<name> <commit>
```

`/.claude/` is gitignored in the owner's repos. In another repo, check with `git check-ignore` first. Remove the
worktree with `git worktree remove <path>` once the review is done.

## Starting the review

Run the command through the Bash tool with `run_in_background: true` and `timeout: 7200000`, two hours, the ceiling for
a background command here:

```
plannotator review --base origin/main --diff-type merge-base --gate /abs/path/to/worktree
```

Within a few seconds the background command's output file (the Bash tool names it when the command starts) holds the
ready lines, verbatim:

```
  Plannotator session ready: http://localhost:<port>
  Not opening a browser (PLANNOTATOR_BROWSER=none).
```

Wait for them with one bounded loop:

```
timeout 60 bash -c 'until grep -q "session ready" <output-file>; do sleep 1; done'
```

Then read the output file once for the port. That read is allowed: the port is a line you need before going on. Do not
poll the file with repeated reads.

## Handing over the URL

Give the owner the port, the tunnel command and the URL in one message:

```
ssh -N -L <port>:127.0.0.1:<port> <login>@<address>
http://localhost:<port>/
```

`<login>` is the value of `$USER`. `<address>` is field 3 of `$SSH_CONNECTION`, the address of this machine that the
owner's SSH session reached. `$SSH_CONNECTION` holds four fields: the client address, the client port, the server
address and the server port. Take `<address>` from that field alone, and ask the owner nothing for it.

Tell the owner how commit-by-commit review works in the same message. The left panel has a Commits tab with the branch's
linear history, newest first, and a divider where it meets the base. Clicking a commit shows that commit against its
parent. The list is paged and has no cap at 20 commits: a test branch showed all 38 of its commits plus the base. A
comment made in a commit view shows inline in that commit's view alone, not in the full-branch view, and the reverse.
The sidebar lists every comment of the session, and Send Feedback exports all of them. A comment made on a commit
carries the note

```
_Made on commit `<sha7>` ("<subject>") — anchored to that commit's diff, not the diff above._
```

so its line numbers refer to that commit's diff.

Then wait. The harness re-invokes you when the command exits.

## Files over 5 MB: the static patch, as a last resort

Plannotator caps the content of a reviewed file at 5 MB (`MAX_REVIEW_FILE_CONTENT_BYTES` in the binary) and passes the
same value to git as `core.bigFileThreshold`. A changed file above the cap comes back from git as binary: the diff view
lists the file with no hunks, and the file view says "File is too large to preview". No environment variable, no key in
`~/.plannotator/config.json` and no flag raises the cap.

Check the sizes before the regular session starts, so the owner hears about it in the handover and not in the browser:

```
git diff --name-only <base>...HEAD | xargs -r du -b
```

Stay with the regular session when the files under the cap are what the owner needs to review: the Commits tab and the
diff type switch keep working, and only the oversized file lacks hunks. Switch to a static patch only when the oversized
file is the change itself.

1. Produce the unified diff with session-only git options. `core.bigFileThreshold=64m` makes git diff the file as text.
   The attributes file and `diff.<driver>.xfuncname` are optional: they copy the record's identifying line into each
   hunk header (`@@ -2895,7 +2895,7 @@     "mnemonic": "pblendvb",`), which is the only way to tell which record a hunk
   belongs to in a large data file. Match the path with the glob and the identifying line with the regex. For a range,
   use `git diff <base>...HEAD -- <path>` with the same `-c` options, and `-U<n>` for more context lines.

   ```
   printf 'datafiles/*.json diff=json\n' > <scratchpad>/gitattributes
   git -c core.attributesFile=<scratchpad>/gitattributes \
       -c 'diff.json.xfuncname=^    "mnemonic": .*' \
       -c core.bigFileThreshold=64m \
       show <commit> -- <path> > <scratchpad>/<commit>.diff
   ```

2. Start the session on the file, in the background with the two-hour timeout, then wait for the ready line and hand
   over the URL as above:

   ```
   plannotator review --patch-file /abs/path/<commit>.diff --gate
   ```

   Patch mode reads the diff from the file and runs no git for it, so the cap does not apply.

Tell the owner what the static patch lacks: the Commits tab, the diff type and base switches, the full-file view and
expanded context. Comments anchor to the patch's own line numbers. For a data file, a generated table of the changed
values (record, field, before, after) next to the patch often reviews better than the hunks.

## Acting on the feedback

When the background task notification arrives, read the output file. Feedback has this shape:

```
Review directory: <path>
# Code Review Feedback
**Diff:** <view at submission>
## <file path>
### Line <n> (new)
<comment text>
```

`### Line <n> (old)` numbers a line on the old side of the diff.

Plannotator appends a default instruction after the comments: treat the findings as unverified, check each against the
code and give a verdict (Confirmed / Partly / Not a bug / Intended) with code evidence, say whether the current change
introduced it, review only the submitted findings, and change no code until the verdicts are discussed. Follow it in
that order: verdicts first, then the discussion, then fixes once the owner gives the go-ahead. The owner can replace the
text with `prompts.review.denied` in `~/.plannotator/config.json`.

**Approval.** Approve prints the configured approval prompt. `plannotator review --help` says the approval is printed
either way, and `--gate` makes a bare Approve without notes reach hosts that would otherwise only log it. Pass `--gate`
when the session waits for a go or no-go before it opens the pull request.

**A machine-readable outcome.** `--json` emits one record, `{ "decision": "approved" | "annotated" | "dismissed",
"message": string }`. Branch on `decision`, not on the message text. Pass `--json` when the next step depends on the
outcome.

**Closed without feedback.** `Review session closed without feedback.` or empty output: acknowledge it in one sentence
and do nothing. Closing is not approval.

**Stopped by the timeout.** When the two hours run out before the owner submits, the unsent comments survive as a draft.
Tell the owner, and run the same command again only when they ask, with the same directory, diff type and base, because
drafts are scoped to the worktree, the branch, the diff type and the base. The browser then offers to restore the draft.

**Stopping early.** Stop the background task, or `kill` the `plannotator` process after checking `/proc/<pid>/cwd`.

## Scope

This skill covers local reviews. Plannotator also opens a GitHub pull request by URL (`plannotator review <pr-url>`,
through `gh`), and from that view the browser can post comments to GitHub. The posting rule above applies there.

## Common mistakes

- Binding to `0.0.0.0`, passing `--tailscale` or setting `PLANNOTATOR_REMOTE=1` because the owner is remote. The tunnel
  is the remote path.
- Fixing a finding before its verdict is discussed.
- Judging a `--json` outcome by the message text instead of `decision`.
- Looking for a setting that raises the 5 MB cap. There is none. The static patch is the fallback.
- Passing `--base` with a diff type other than `branch`, `merge-base` or `since-base`.
- Polling the output file in a loop of Bash calls instead of one bounded wait.
- Prefixing the command with an environment variable, a `cd` or a wrapper, so the allow rule no longer matches.
- Re-running a timed-out review without being asked.
- Starting with the static patch when the regular session can show the change. The patch loses the Commits tab and the
  full-file view.
- Telling the owner to install the plugin or offering `/plannotator-review`.
- Treating a closed session as approval.
