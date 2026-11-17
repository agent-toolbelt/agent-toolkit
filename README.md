# agent-toolkit

A marketplace of three Claude Code plugins: the working conventions of each session, one review integration and the
pipeline that runs planned work as lanes. The marketplace file is `.claude-plugin/marketplace.json`, and each plugin has
its manifest under `plugins/<name>/.claude-plugin/`.

## The plugins

**conventions.** A hooks module adds the instruction file `instructions/conventions.md` to the instruction files of each
conversation, as a file of the kind `user` behind the global one, and a line at the session start names the file. The
plugin also holds the output style ASD-STE100 and seven skills for comments, commit messages, issues, Markdown, prose,
pull requests and tests. Each writing skill requires `humanizer:humanizer`, so the manifest names humanizer as a
dependency.

**integrations.** One skill, `integrations:showing-plannotator-reviews`, which opens a branch or a worktree in a
Plannotator review in the browser before its pull request opens.

**pipeline.** Runs a lane of planned work from its spec to its close. The root skill `pipeline:running-lanes` holds the
order of the stages, and twelve more skills hold the work of a stage or of the owner's open items, among them
`pipeline:init`, which sets a project up. The four agent types author, implementer, reader and reviewer start through
`mcp__pipeline__dispatch` alone. A hooks module registers 19 tools under `mcp__pipeline__`. It keeps the records of a
project under `pipeline/` in a product repository and commits them, sets the model of each dispatch from the staffing
of the lane and counts the tokens of each run. `seats/` holds the runner of the review seats, and `kit/` holds the
brief templates, the rubrics and the templates of the project profile, the spec and the plan. The manifest names
`conventions` as a dependency.

## Install on a new machine

```
claude plugin marketplace add <source>
claude plugin install pipeline@agent-toolkit
claude plugin install integrations@agent-toolkit
```

`<source>` is the path of a clone of this repository or the GitHub repository as `owner/repo`. `pipeline` names
`conventions` as a dependency, and `conventions` names humanizer, which the marketplace pins at release 4.0.0 of
`blader/humanizer`. So the first install brings `pipeline`, `conventions` and humanizer. `claude plugin list` shows what
it installed.

A review seat needs two client launchers in the home folder, because `seats/run-seat.sh` starts each seat as a headless
CLI through one of them:

- `~/claude.sh` for the route `primary`, a client that serves the model of the seat templates.
- `~/claude_elastic_gtp.sh` for the route `fallback`, for a seat whose run on `primary` failed on the usage limit.

A machine without them runs the plugins but no seat. The two seat scripts also need the allow rules of the section
"Allow rules" below.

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
starts, `CLAUDE_CODE_PLUGIN_DIRS` names the same three folders: absolute paths (`~` allowed) separated by `:`, read from
the environment of the process or from the `env` block of `~/.claude/settings.json`.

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
3. Clear `~/.claude/CLAUDE.md` at the same time. The instruction file of `conventions` takes its place in each session.
   A line that holds for one machine alone, such as an import of a local note, stays in the global file, because the
   bundled file holds no such line.
4. Turn the plugin superpowers off, because the lanes of `pipeline` take the place of its workflow:
   `claude plugin disable superpowers@claude-plugins-official`.
5. Remove the copies in `~/.claude` that the plugins now hold. Each skill folder of the list below has a twin in a
   plugin, and a session would otherwise list the skill twice, once bare and once with its plugin prefix.

```
~/.claude/output-styles/asd-ste100.md
~/.claude/review-seats/
~/.claude/skills/collecting-owner-items/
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

The rest of `~/.claude` stays: the skills `deploy-vm-from-template` and `staying-on-the-gpt-ladder`, which the bundle
does not hold, the skills that their own installers bring, and the `gpt-*` agent definitions in `~/.claude/agents/`,
whose removal is a decision of its own.

## The gate

Each line is a bare command from the root of the repository:

```
claude plugin validate .
claude plugin validate plugins/<plugin>
bash scripts/typecheck.sh [<type file>]
claude plugin test plugins/<plugin>
shellcheck plugins/pipeline/seats/make-seat-blocks.sh plugins/pipeline/seats/run-seat.sh scripts/*.sh
bash scripts/check-references.sh
```

1. `claude plugin validate .` checks the marketplace file. It needs the CLI.
2. `claude plugin validate plugins/<plugin>` runs once for each of the three plugins and checks its manifest, skills,
   agents and hooks. It needs the CLI.
3. `typecheck.sh` runs `tsc` over the hooks module and the tests of `conventions` and of `pipeline` against the type
   file of the engine. It takes `.claude-plugin/types/` of the plugin where an interactive session laid it, and
   otherwise the file that the argument names. The bundled skill `plugin-authoring` of the CLI writes that file as
   `types/claude-code.d.ts` into its own folder when it loads. The line needs `tsc`.
4. `claude plugin test plugins/<plugin>` runs the tests of `conventions` and of `pipeline`. It needs the CLI.
5. `shellcheck` checks the two seat scripts and the scripts in `scripts/`. It needs `shellcheck`.
6. `check-references.sh` fails on a `<plugin>:<name>` that names no skill and no agent of that plugin, on a bare name
   of a skill of the bundle in a Markdown file of the plugins or in this README, and on a stage id of
   `kit/stages.yaml` that the root skill does not name in a code span. It needs `bash`, `find`, `grep` and `sed`.

## The smoke run

```
bash scripts/smoke.sh <launcher>
```

`<launcher>` is a script that starts the CLI with the owner's credentials and model routing. The script makes a scratch
code repository with one worktree and an empty product repository in a folder of `mktemp -d`. It starts one headless
session on opus in the worktree, with the three plugin folders and the prompt `scripts/smoke-prompt.md`, and the
session calls `mcp__pipeline__project_init`, `mcp__pipeline__register_add`, `mcp__pipeline__lane_open` and
`mcp__pipeline__status` in turn. The script then checks that each commit of the product repository is signed and
touches `pipeline/` alone, that no lock folder is left, that the register holds one item and its index, that the lane
has its `lane.yaml` and that the journal holds a run line of the controller with its four token counts.

The run needs `git` with a configuration that signs commits, and `jq`. It removes the scratch folder when each check
passes and keeps it when one fails. It deletes the store file of `pipeline@inline` when the run made that file and each
of its keys points into the scratch folder, and otherwise names each key that points there. One run costs about 0.37
USD.

## Start context per role

| Role | Start context |
|---|---|
| Author | Not measured yet |
| Implementer | Not measured yet |
| Reader | Not measured yet |
| Reviewer | Not measured yet |

The smoke run prints each figure, as the context of the first turn of one dispatch of the role. The start context holds
the skills that the agent definition preloads:

- Author: `conventions:writing-markdown`, `conventions:writing-prose` and `conventions:writing-tests`.
- Implementer: `conventions:writing-comments`, `conventions:writing-markdown`, `conventions:writing-prose` and
  `conventions:writing-tests`.
- Reader: none.
- Reviewer: `conventions:writing-comments`, `conventions:writing-prose` and `conventions:writing-tests`.

The reader starts without the instruction files (`omitClaudeMd`), and the engine decides whether it still gets the file
that `conventions` adds. What the reader held of the instruction file in the smoke run is not recorded yet.
