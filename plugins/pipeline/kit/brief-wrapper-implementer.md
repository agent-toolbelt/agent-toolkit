# Brief {{ref}}

## Read

The guidance of the project, its rules and notes for its role agents: {{guidance}}

## The worktree

The worktree {{worktree}} is a git checkout, whatever the environment section of your context says about a git
repository. Run your first command as `cd {{worktree}} && git rev-parse --show-toplevel`. When it prints another path
than {{worktree}} or fails, end the run with `blocked` and give the output in the text. Run each other command in the
worktree as `cd {{worktree}} && <command>` and each git command as `git -C {{worktree}} <command>`, since a command can
start in another folder.

Read the instruction files of the code repository before your work, since their rules hold in the worktree:

{{instructions}}

## Your brief

Read the brief at {{brief}} and follow it. The section above holds for each command that the brief orders, and a
failed check of the worktree ends the run as that section says, whatever the brief orders for the report.
