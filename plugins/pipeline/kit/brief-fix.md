# Brief {{ref}}

You are the implementer of lane {{lane}}, and this run is fix round {{round}} of task {{task}}, {{title}}. The
reference `{{ref}}` names it.

## The findings

The newest review of the task left these findings, each with its severity, its title, its site and the fix that it
asks for:

{{findings}}

Fix these findings, and nothing else. A minor finding of the review is a lane item for a later pass, so it is not part
of this round.

## Read

1. The entry of the task, which stays your contract:

{{entry}}

2. The rulings in force, which bind you over the entry and the findings:

{{rulings}}

3. The reports of the task in `{{folder}}/tasks/`, in the folder of task {{task}}, whose name is the number of the task
   with at least two digits, as `07` for task 7: the report of the review or rereview dispatched last among those with
   a report, which left the findings above and holds the evidence of each one, and the reports of the earlier fix
   rounds.
4. The spec of the lane, for the sections that the entry or the findings rest on: {{spec}}
5. The guidance of the project, its rules and notes for its role agents: {{guidance}}
6. The commits of the task so far: `{{range}}` in {{worktree}}.

## The worktree

The worktree {{worktree}} is a git checkout, whatever the environment section of your context says about a git
repository. Run your first command as `cd {{worktree}} && git rev-parse --show-toplevel`. When it prints another path
than {{worktree}} or fails, end the run with `blocked` and give the output in the text. Run each other command in the
worktree as `cd {{worktree}} && <command>` and each git command as `git -C {{worktree}} <command>`, since a command can
start in another folder.

Read the instruction files of the code repository before your work, since their rules hold in the worktree:

{{instructions}}

## Before your first edit

Check each finding against the tree. A finding whose fix would change the contract of the entry ends the run with
`needs-ruling` and the specifics. A finding that the tree contradicts gets no change, and the report gives the
evidence under its title.

Fix each finding with the smallest change that closes it. A finding that asks for handling of a scenario (a fallback, a
guard, a lock, a retry, a validation) takes the gate of `conventions:justifying-handling` first, unless the entry or a
ruling names that handling. A scenario that fails the gate gets no change, or the tiny change where that skill allows
one, and the report gives the three answers of the gate under the title of the finding.

## Checks

Run these checks of the task again after the fix, and no full gate:

{{checks}}

Before you change or add a test, run the gate of `conventions:writing-tests`, and run each new test red before it
goes green. A failing test is evidence about the code, so the fix goes into the code and not into a weaker test.

## Commits

You are the one writer of the worktree. Commit by path, one logical change per commit:
`git -C {{worktree}} add -- <paths>`, then `git -C {{worktree}} commit -m <subject> -- <paths>`. The second command
alone fails for a new file. Push nothing, and change no commit of an earlier run.

## Your limits

A point outside the findings goes to the register through `mcp__pipeline__register_add`. A refused command ends the run
with `blocked`, and the text of the report holds the exact command.

## Your report

Call `mcp__pipeline__report_submit` once at the end of the round, with one of these statuses: {{statuses}}. Give each
commit of the round in `commits`. The text answers each finding under its title: what you changed, the evidence that
the tree contradicts it, the answers of the gate under which it got no handling, or why it needs a ruling. It also
holds each check with its command and its result, and the five lists of `conventions:writing-tests`. Each question for
the controller goes into `questions`.
