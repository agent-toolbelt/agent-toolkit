# agent-toolkit

A marketplace of three Claude Code plugins: the working conventions of each session, one review integration and the
pipeline that runs planned work as lanes. The marketplace file is `.claude-plugin/marketplace.json`, and each plugin has
its manifest under `plugins/<name>/.claude-plugin/`.

## The plugins

**conventions.** A hooks module adds the instruction file `instructions/conventions.md` to the instruction files of each
conversation, as a file of the kind `user` behind the global one, and a line at the session start names the file. The
plugin also holds the output style ASD-STE100 and eight skills for comments, commit messages, handling, issues,
Markdown, prose, pull requests and tests. Each writing skill requires `humanizer:humanizer`, so the manifest names
humanizer as a dependency.

**integrations.** One skill, `integrations:showing-plannotator-reviews`, which opens a branch or a worktree in a
Plannotator review in the browser before its pull request opens.

**pipeline.** Runs a lane of planned work from its spec to its close. The root skill `pipeline:running-lanes` holds the
order of the stages, and twelve more skills hold the work of a stage or of the owner's open items, among them
`pipeline:init`, which sets a project up. The four agent types author, implementer, reader and reviewer start through
`mcp__pipeline__dispatch` alone. A hooks module registers 22 tools under `mcp__pipeline__`. A role agent, an agent of
one of the four types, is offered the three tools that it calls (`register_add`, `report_submit` and `status`), and a
subagent of another type is offered no tool of the plugin, apart from a fork, which keeps the list of the loop that it
forks from. A loop that started before a load of the plugin keeps the list that it was sent until a new thread or a
compaction. The hooks module keeps the records of a project under `pipeline/` on the product branch of its product
repository and commits them there, sets the model of each dispatch from the staffing of the lane, or from the model of
the main loop for the agent that drafts the items of an owner walk, and counts the tokens of each run. Each lane is held
by the main loop of one process at a time through the lease of the lane, so a session of another process reads the lane
and writes nothing into it. A process holds lanes of one product at a time. For the lanes that a process holds, the
hooks module draws a row in the band above the prompt, with the name of the project and one line per lane, and a press
on the line of a lane opens a pane with the detail of that lane. `seats/` holds the runner of the review seats, and
`kit/` holds the angle texts of a simplify round, the brief templates, the rubrics and the templates of the project
profile, the spec and the plan. The manifest names `conventions` as a dependency.

## Install on a new machine

```
claude plugin marketplace add <source>
claude plugin install pipeline@agent-toolkit
claude plugin install integrations@agent-toolkit
```

`<source>` is the path of a clone of this repository or the GitHub repository as `owner/repo`. The manifest of
`pipeline` names `conventions` as a dependency, and the manifest of `conventions` names humanizer, which the marketplace
pins at release 4.0.0 of `blader/humanizer`. No install from the marketplace has been run yet, so no run shows that the
dependencies come along. `claude plugin list` shows what an install brought.

On Windows the pipeline runs under WSL, with the clone of this repository and the product and code repositories in the
WSL file system. Native Windows and Git Bash are not supported, because the hooks module of `pipeline` takes POSIX paths
and starts POSIX programs.

Git for Windows sets `core.autocrlf=true` by default, so a checkout that it makes or touches can hold text with CRLF
line endings. The `.gitattributes` of this repository keeps each checkout of it in LF, since bash stops at the line
`set -euo pipefail` of a script when that line ends in CR. `mcp__pipeline__project_init` writes
`pipeline/.gitattributes` with the line `* text=auto eol=lf` into the product repository, so the records keep LF as
well. `project_init` refuses a product that holds records already, so a product whose records were set up without that
file gets none from the plugin. Its owner adds the file with that line and commits it on the product branch.

## Seat launchers

A review seat starts through a seat launcher, because `seats/run-seat.sh` runs each seat as a headless CLI, and the
bundle holds no credentials and no model name. A seat launcher is an executable file in `~/.claude/seat-launchers/`
that starts the CLI with its own credentials, routing and model, and hands its arguments on:

```
#!/usr/bin/env bash
exec claude --model <model> "$@"
```

A launcher can also be a link to a script in another folder. The profile of a project and a call of
`mcp__pipeline__seat_commands` name a launcher by its file name, which holds digits, dots, hyphens, letters and
underscores. A call that names none takes the launcher of each row of the seat matrix, and a call outside a project
takes `default`.

A machine with no seat launcher runs the plugins but no seat. `mcp__pipeline__seat_commands` then refuses, before it
writes anything, with a line that names the launcher that is missing and the launchers that are installed, and the
session gives that line to the owner. The two seat scripts that a session runs also need the allow rules of the
section "Allow rules" below.

## The seat matrix

`seats` of the profile of a project is the seat matrix, one row per launcher, model and effort. Each template of each
row is one seat, and the seats of a review point run side by side, each with a report of its own:

```yaml
seats:
  - {name: first, launcher: default, effort: max}
  - {name: second, launcher: shared, model: "<model>", effort: xhigh}
```

| Key         | What it holds                                                                                        |
|-------------|------------------------------------------------------------------------------------------------------|
| `effort`    | The effort of the seats of the row, `max` or `xhigh`.                                                |
| `launcher`  | The name of the seat launcher that starts the seats of the row.                                      |
| `model`     | The model that the runner hands to the launcher as `--model`. Without it the launcher sets its own.  |
| `name`      | The name of the row, of lowercase letters, digits and hyphens. A seat is named `<template>-<name>`.  |
| `templates` | The templates that the row runs, `adversarial`, `regular` or both. Without it both.                  |

The runner puts the model of a row behind the arguments of the launcher itself. So a launcher that the rows of more
than one model share sets no model, and ends with `exec claude "$@"`. A call of `mcp__pipeline__seat_commands` picks
rows with `rows` and a template with `seats`, and its `effort`, `launcher` and `model` take the place of those of each
row of the call. A `launcher` of the call also leaves the model of the row out, because another launcher need not serve
that model.

## Launcher lines

On a machine that holds the repository, a launcher script loads the three plugin folders, one flag per folder. Each
session then runs the folders as they stand and takes an update with no install step:

```
claude --plugin-dir <repository>/plugins/conventions \
  --plugin-dir <repository>/plugins/integrations \
  --plugin-dir <repository>/plugins/pipeline \
  "$@"
```

`<repository>` is the absolute path of the clone. Where no flag can be given, as for a session that the desktop app
starts, `CLAUDE_CODE_PLUGIN_DIRS` names the same three folders: absolute paths (`~` allowed) separated by the path-list
separator of the platform, which is `:` on Linux and macOS. The variable is read from the environment of the process or
from the `env` block of `~/.claude/settings.json`.

This form needs humanizer installed, for example with `claude plugin install humanizer@agent-toolkit` after the
marketplace is added. No session has shown that a plugin folder loaded this way brings its dependencies.

## Allow rules

The rules go into `permissions.allow` of `~/.claude/settings.json`:

```json
"permissions": {
  "allow": [
    "Bash(bash <plugin root>/seats/make-seat-blocks.sh *)",
    "Bash(bash <plugin root>/seats/run-seat.sh *)",
    "mcp__pipeline__*"
  ]
}
```

`mcp__pipeline__seat_commands` answers each seat command as `bash <plugin root>/seats/<script> <arguments>`. An allow
rule matches the bare command alone, so the controller runs each command as the tool printed it, one per call, with no
leading `cd`, no `&&` chain and no suffix. `<plugin root>` is the absolute folder that the session loaded `pipeline`
from, and it depends on how the plugin got there:

- **A plugin folder.** With `--plugin-dir` or `CLAUDE_CODE_PLUGIN_DIRS` the root is `<repository>/plugins/pipeline`.
- **An install from a clone.** A plugin whose marketplace was added from a folder runs from that folder itself and not
  from a copy, so the root is `<clone>/plugins/pipeline`. `claude plugin list` shows it after `Read from:`.
- **An install from GitHub.** The plugin runs from the copy that the install made under `~/.claude/plugins/cache/`, and
  `installPath` in `~/.claude/plugins/installed_plugins.json` records that folder. Its path holds the version, so an
  update of the plugin changes the two rules. Take the exact path from the first answer of
  `mcp__pipeline__seat_commands`.

## The cut-over

The owner cuts over all sessions at once, in these steps:

1. Add the three `--plugin-dir` flags of the section "Launcher lines" to each launcher script in the home folder that
   starts a working session, or set `CLAUDE_CODE_PLUGIN_DIRS` in the `env` block of `~/.claude/settings.json`. Keep
   humanizer installed.
2. In `~/.claude/settings.json`, replace the two allow rules of the seat scripts in `~/.claude/review-seats/` with the
   two rules for `<repository>/plugins/pipeline`, and add `mcp__pipeline__*`.
3. Make the folder `~/.claude/seat-launchers/` and put the seat launcher `default` there, as the section "Seat
   launchers" shows it, with one more launcher for each other client that a seat is to start through. Give the seat
   matrix of each project one row for each model that a seat is to run on, as the section "The seat matrix" shows it.
4. Clear `~/.claude/CLAUDE.md` at the same time. The instruction file of `conventions` takes its place in each session.
   Text that holds for one machine alone stays in the global file, because the bundled file holds no such text. That
   covers the sections "Code Intelligence" and "CodeGraph" and a line such as an import of a local note.
5. Remove the copies in `~/.claude` that the plugins now hold. The eleven skill folders of the list below and the seat
   runner differ from their versions in the plugins, so a session that loads a copy reads the older text. The output
   style copy, `~/.claude/output-styles/asd-ste100.md`, equals its version in the plugins and falls behind at the next
   change of a plugin.

```
~/.claude/output-styles/asd-ste100.md
~/.claude/review-seats/
~/.claude/skills/collecting-owner-items/
~/.claude/skills/justifying-handling/
~/.claude/skills/presenting-owner-items/
~/.claude/skills/running-codex-reviews/
~/.claude/skills/running-review-seats/
~/.claude/skills/running-simplify-rounds/
~/.claude/skills/showing-plannotator-reviews/
~/.claude/skills/writing-commit-messages/
~/.claude/skills/writing-issues/
~/.claude/skills/writing-pull-requests/
~/.claude/skills/writing-tests/
```

Each other file under `~/.claude` stays.

## The gate

Each line is a bare command from the root of the repository:

```
claude plugin validate .
claude plugin validate plugins/<plugin>
bash scripts/typecheck.sh [<type file>]
claude plugin test plugins/<plugin>
shellcheck plugins/pipeline/seats/*.sh scripts/*.sh
bash scripts/check-references.sh
```

1. `claude plugin validate .` checks the marketplace file. It needs the CLI.
2. `claude plugin validate plugins/<plugin>` runs once for each of the three plugins and checks its manifest, skills,
   agents and hooks. It needs the CLI.
3. `typecheck.sh` runs `tsc` over the hooks module and the tests of `conventions` and of `pipeline` against the type
   file of the engine. It takes `.claude-plugin/types/` of the plugin where an interactive session laid it, and
   otherwise the file that the argument names. The bundled skill `plugin-authoring` of the CLI writes that file as
   `types/claude-code.d.ts` into its own folder when it loads. With neither the folder nor an argument, the script names
   the newest of those files under `${TMPDIR:-/tmp}/claude-<user id>/bundled-skills/` for the argument and still fails.
   The line needs `tsc`.
4. `claude plugin test plugins/<plugin>` runs the tests of `conventions` and of `pipeline`. It needs the CLI.
5. `shellcheck` checks the seat scripts and the scripts in `scripts/`. It needs `shellcheck`.
6. `check-references.sh` fails on a `<plugin>:<name>` that names no skill and no agent of that plugin, on a bare name
   of a skill of the bundle in a Markdown file of the plugins or in this README, on a stage id of `kit/stages.yaml`
   that the root skill does not name in a code span, and on a `kit/<path>` that a skill of `pipeline` names and the
   kit lacks, as a file or as a folder. The path ends at its last letter, digit, underscore or hyphen, so
   `kit/angles/` is checked as the folder `kit/angles`, a period that ends a sentence stays out of the path, and
   `kit/brief-author.md.bak` is checked whole. It needs `bash`, `find`, `grep` and `sed`.

## The smoke run

```
bash scripts/smoke.sh <launcher> [<seat launcher>]
```

`<launcher>` is a script that starts the CLI with the owner's credentials and model routing, and `<seat launcher>` is
the seat launcher that the profile of the session names, `default` without it. The script makes a scratch code
repository with one worktree on a branch of its own and an empty product repository in a folder of `mktemp -d`. It
starts one headless session on opus in the primary checkout of the code repository, with the three plugin folders and
the prompt `scripts/smoke-prompt.md`. The runs that report their start context show the folder in which each role agent
started, which tells a start in the worktree of the lane from one in the folder of the session. The session sets up a
project that staffs each role on opus under a Fable limit of zero, adds a register item and runs one lane of the kind
`plan` from its spec to its close. The lane has one task, which adds a line to `NOTES.md`. One author writes the spec,
the outline and the plan, and the task gets an implementer, a review whose brief orders a fix, a fix round that resumes
the implementer and a rereview. A reader answers one question, one run per role reports what its start context holds,
and the implementer among those runs adds one register item. The lane lands by a fast-forward merge and closes. The
session starts no seat. The script then runs the `make-seat-blocks.sh` command of review point 2 that the session got,
and it starts two sessions at the same time that add five register items each.

The script checks these points, one printed line each:

1. The session loaded `pipeline` with `conventions` from their folders.
2. `mcp__pipeline__lane_open` answered the 14 stages of the kind `plan` and recorded the merge base of the worktree.
3. Each commit of the product repository is signed and touches `pipeline/` alone, no lock folder is left, and the
   register holds the request item of the lane and the 10 items of the two register sessions.
4. The journal holds a run line per role with four counts and an opus model, and a resumed agent keeps its id.
5. The spec ends with `SPEC COMPLETE`, each of the four brief templates gave a brief, task 1 holds its brief, report
   and review, and the register item is closed with the lane and the landed commit.
6. Each role agent named the skills that its definition preloads, holds no tool that its definition disallows, and named
   `register_add`, `report_submit` and `status` as its pipeline tools and no other. Each role agent but the reader, and
   the session itself, quoted the section "Workflow: lanes" of the bundled instruction file. Each role agent whose tools
   hold Bash printed the worktree of the lane as the top of the checkout that it started in. The script prints the
   instruction files that the reader named and its quote of that section, and does not fail on them.
7. The register holds the item of the implementer in a commit of the product repository, and the origin of the item
   names `agent` and the lane of its run.
8. The blocks of review point 1 name the product commit, and `make-seat-blocks.sh` wrote the two blocks of point 2.
9. The journal holds a run line with counts for the run of each role. The script prints the cache writes and the
   uncached input of each role's run, summed over its requests, as `cache_write` plus `in`. The figure leaves out the
   input read from the cache and holds the tool calls of the run, so it is no measure of the start context.

`claude plugin validate` passes an agent definition with a key that the engine does not know. So that a warning of the
engine about such a key would show, each session writes a debug log (`--debug-file`), and the script prints each line
of the logs that warns about an agent or a skill of the three plugins.

The run needs `git` with a configuration that signs commits, `jq`, and the seat launcher of the second argument,
`default` without one, because the session calls `mcp__pipeline__seat_commands`, which refuses a launcher that is not
installed. The script looks for that launcher before it starts a session, and no session starts it. The run removes the
scratch folder when each check passes and keeps it when the session of the lane or a check fails. It deletes the store
file of `pipeline@inline` when the run made that file and each of its keys points into the scratch folder, and otherwise
names each key that points there. One run is estimated at 10 to 15 USD and 30 to 45 minutes, and no run of the whole
lane is measured yet.

## Start context per role

| Role | Start context |
|---|---|
| Author | Not measured yet |
| Implementer | Not measured yet |
| Reader | Not measured yet |
| Reviewer | Not measured yet |

No figure is measured yet. The start context of a role holds the skills that its agent definition preloads:

- Author: `conventions:justifying-handling`, `conventions:writing-markdown`, `conventions:writing-prose` and
  `conventions:writing-tests`.
- Implementer: `conventions:justifying-handling`, `conventions:writing-comments`, `conventions:writing-markdown`,
  `conventions:writing-prose` and `conventions:writing-tests`.
- Reader: none.
- Reviewer: `conventions:justifying-handling`, `conventions:writing-comments`, `conventions:writing-prose` and
  `conventions:writing-tests`.

The reader starts without the instruction files (`omitClaudeMd`), and that includes the file that `conventions` adds. In
the smoke run at `2694770` the reader named no instruction file and quoted nothing of the section "Workflow: lanes",
which the other three roles and the session each quoted.
