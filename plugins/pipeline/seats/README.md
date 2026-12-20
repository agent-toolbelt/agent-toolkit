# Review seats: the runner

Each review seat runs as a headless CLI process that `run-seat.sh` starts through a seat launcher, never as an
in-session subagent. The runner passes the dispatch block as the prompt and `templates/<seat>.md` as the system prompt,
with the effort of its third argument and the tool set below: four built-in tools under the allow and deny lists of the
runner, and the MCP tools and allow rules of the user settings, which load as well. The report lands in a file and ends
with `REVIEW COMPLETE`.

The first argument names the seat launcher: an executable file that starts the CLI with its own credentials and routing,
and hands its arguments on. It lies in the folder `seat-launchers` of the config folder of Claude Code, which is the
folder that `CLAUDE_CONFIG_DIR` names where the environment of the session sets it, and `~/.claude` otherwise.
`find-launcher.sh` finds the file. It refuses a name that is no plain file name and a launcher that is not installed,
with exit 2 and one line that names the launcher, its path and the launchers that are installed. The runner then ends
with the same exit and the same line.

The sixth argument, where a call has one, is the model of the seat. The runner hands it to the launcher as `--model`
behind the launcher's own arguments. Without it the launcher sets the model. The model is one word that starts with a
letter or a digit and holds letters, digits and the marks `. _ : / @ [ ] -` alone. `mcp__pipeline__project_init` and
`mcp__pipeline__profile_set` check that form on each row of the seat matrix, and `mcp__pipeline__seat_commands` on the
model of a call, before a model reaches the runner.

## The tool set of a seat

A seat has the four built-in tools `Bash`, `Glob`, `Grep` and `Read`, and the CLI runs with `--permission-mode dontAsk`,
which denies each call that would otherwise ask for permission. The allow list of the runner holds:

- `Bash(git -C <repository> <subcommand> *)` for `blame`, `cat-file`, `diff`, `log`, `ls-files`, `merge-base`,
  `rev-parse`, `show` and `status`, with `<repository>` the literal path of the first `Repository: ` line of the block.
- `Bash(git -C <product> show *)` for a block with a `Product: ` line, with `<product>` the literal path of the first
  such line.
- `Bash(<command> *)` for `cat`, `grep`, `head`, `ls`, `tail` and `wc`.
- `Glob`, `Grep` and `Read`.

The templates tell a seat to run each git command as `git -C <repository path> ...`, the form that these rules match.
The path stands in each rule as a literal, because a wildcard between `-C` and the subcommand would also admit an option
there, such as `-c core.pager=<program>`. The runner refuses a block whose first `Repository: ` line is missing, names a
path that does not start with `/`, names a path with a character other than a letter, a digit or one of the marks
`. _ + / @ -`, names no folder, or names a folder that is not the top of a git checkout, because
`git -C <path> rev-parse --show-toplevel` prints another path or fails. The CLI starts in the folder of the report file,
from which a relative path names another folder, and the path stands unquoted in the rules, which a space or a quote
breaks. `mcp__pipeline__seat_commands` refuses a `repo` that does not start with `/` or holds another character than
those, and a lane whose worktree does either, before it writes a block.

A block of a document target, which review point 1 writes, names a product repository on a `Product: ` line, the commit
that holds the documents on a `Commit: ` line and their paths in that repository on a `Documents: ` line. The runner
applies the checks of the repository path to the path of the first `Product: ` line, and each refusal names that path.
`mcp__pipeline__seat_commands` refuses a call of point 1 whose `Product: ` path breaks the form above before it writes a
block. That path is the checkout of the records, or the worktree of the lane where it shares the git folder of the
product repository.

None of the listed subcommands runs a program that an option names. `git grep` stays off the list, because its
`--open-files-in-pager` option (`-O`) runs a program, and git accepts that option abbreviated or inside a cluster of
short options, in forms that no deny rule matches. `rg` stays off the list as well, because its `--pre` and
`--hostname-bin` options run a program. A seat searches the tree with the `Grep` tool or `grep`, and reads a file at a
revision with `git show <rev>:<path>`.

The deny list holds the rules for a push and for the options of the listed subcommands that write a file, start a
program or set a configuration value: `Bash(git * --ext-diff*)`, `Bash(git * --filters*)`,
`Bash(git * --open-files-in-pager*)`, `Bash(git * --output*)`, `Bash(git * --textconv*)`, `Bash(git * -O*)`,
`Bash(git -C * -c *)`, `Bash(git -C * push *)`, `Bash(git -c *)` and `Bash(git push:*)`. The option `--ext-diff` starts
the external diff program of the git configuration, and the options `--filters` and `--textconv` make `git cat-file` run
its filter and textconv drivers.

The user settings still load, so a seat gets the owner's env vars and allow rules. A deny rule wins over an allow rule,
so no allow rule of the owner lifts the deny list. The MCP tools of the user settings are in the tool list of a seat as
well, because `--tools` limits the built-in tools alone. The allow list of the runner names no MCP tool, so a call of
one needs an allow rule of the settings that load, since `dontAsk` denies each call that would ask.

The working directory of the CLI is the folder of the report file, which keeps the project settings and the hooks of the
reviewed checkout out of the seat. The reports of a lane lie in the folder of the lane, and the reports of a range or
working tree review of a project lie under `<product>/pipeline/scratch/reviews/`. Both lie inside the product
repository, so the project settings and the hooks of the product repository load into those seats. In a project whose
product and code live in one repository, these are the settings and the hooks of the reviewed repository.

Beside the reviewed repository, a seat reads the folder of its report, which is its working directory: the dispatch
blocks, the focus line and the reports of the other seats of the same review, as far as they are written. At review
point 1 the product repository is a directory that the runner adds with `--add-dir` where it is another repository than
the reviewed one, so the file tools reach each file of the product checkout as it lies on disk, beyond the documents at
the commit of the block. In a project whose product and code live in one repository, the block names the worktree as the
product, and the seat gets no second directory.

The runner passes the repository to the CLI with `--add-dir`, which grants the seat file access to the whole folder. So
it takes the top of a git checkout alone, and a folder above it, such as one that holds several checkouts, ends the run
with 2 before the CLI starts. `Read`, `Grep`, `Glob` and the read-only Bash commands ask for permission on a path
outside the working directories, which `dontAsk` turns into a denial. Without the added directory the CLI denies
`git -C <repository> diff <base>..<head>`, `ls <repository>` and `grep` on a file of the repository, although an allow
rule names each command. Of an added directory the CLI loads only the `enabledPlugins` and `extraKnownMarketplaces` keys
of its `.claude/settings.json` and `.claude/settings.local.json` and the skills, commands and agents under its
`.claude/`. Its `CLAUDE.md` files load only with `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`.

Where the product repository of a block differs from its repository, the runner passes it with a second `--add-dir`. The
CLI starts in the folder of the report below the product repository, and `dontAsk` denies
`git -C <product> show <commit>:<path>` on a path outside the working directories, although the allow rule names it.
Where the worktree of a lane shares the git folder of the product repository, as in a project whose product and code
live in one repository, `mcp__pipeline__seat_commands` names the worktree on the `Product: ` line. The worktree reads
the commit from the shared objects, and the main checkout, which holds the uncommitted and ignored files of each
worktree inside it, gets no `--add-dir`.

The tool list, the permission mode, the allow list, the deny list and the added directories are arguments that the
runner hands to the launcher. They bind a launcher that hands them on to the `claude` CLI, and a launcher that starts
another CLI sets the reach of its seat itself.

## The exit codes

| Code | Meaning |
|---|---|
| 0 | The report is complete. |
| 2 | The runner refused the call and started no CLI. |
| 3 | The CLI ended with 0, and the report lacks `REVIEW COMPLETE`. |
| 4 | The CLI ended with a code other than 0. |

A report is complete when its last line that is not blank, with trailing spaces and carriage returns cut, reads
`REVIEW COMPLETE`. The runner refuses an argument that it does not take, a missing block, report folder or template, a
block with no repository folder or with a repository or product path outside the form above, a launcher that is not
installed, and a report file that it cannot open for writing, each with one stderr line that names the cause. It opens
the report file last, right before the CLI starts, so a report file after a 2 is from an earlier run, and after a 3 or a
4 it holds the output of this run. On a 4 the stderr line names the code of the CLI and the report file.

## The seat matrix

A seat is one template on one row of the seat matrix, and the seats of a review run side by side. The matrix is `seats`
of the profile of a project, one row per launcher, model and effort:

```yaml
seats:
  - {name: first, launcher: default, effort: max}
  - {name: second, launcher: default, model: "<model>", effort: xhigh, templates: [adversarial]}
```

`mcp__pipeline__seat_commands` answers one `run-seat.sh` call for each template of each row. The rows share the block of
a template, and each seat writes a report of its own, `<template>-<row>.md`. With the two rows above a review is three
seats: `regular-first`, `adversarial-first` and `adversarial-second`.

## The files

- `find-launcher.sh <name>`: the path of a seat launcher.
- `make-seat-blocks.sh REPO BASE_REF HEAD OUT_DIR PREFIX [FOCUS_FILE]`: the two dispatch blocks for a range.
- `run-seat.sh <launcher> <regular|adversarial> <low|medium|high|xhigh|max> <block-file> <report-file> [<model>]`: one
  seat.
- `seat-block.example.md`: the shape of a block.
- `session-env.sh`: `env_without_session`, which runs `env` without the session variables of the calling session, so a
  nested CLI starts a session of its own.
- `templates/`: the two seat templates, `adversarial.md` and `regular.md`.

Call `make-seat-blocks.sh` and `run-seat.sh` by their absolute path as bare commands, one per call, with no leading
`cd`, no `; echo` suffix and no `&&` chain. The allow rules in settings.json match the bare command only, and a compound
falls through to the classifier. Run the seats in the background, all of them concurrently. A seat takes about two and a
half hours on a range of twenty commits.

```bash
bash <plugin root>/seats/make-seat-blocks.sh <worktree> main HEAD <workspace>/dispatch-drafts point2 <workspace>/dispatch-drafts/point2-focus.txt
bash <plugin root>/seats/run-seat.sh default regular max <workspace>/dispatch-drafts/point2-regular-seat.md <workspace>/regular-first.md
bash <plugin root>/seats/run-seat.sh default adversarial max <workspace>/dispatch-drafts/point2-adversarial-seat.md <workspace>/adversarial-first.md
bash <plugin root>/seats/run-seat.sh default adversarial xhigh <workspace>/dispatch-drafts/point2-adversarial-seat.md <workspace>/adversarial-second.md '<model>'
```

A seat that failed runs again with the same arguments when the owner says so, or with another launcher that the owner
names.
