# Smoke run of one lane

You are the controller of one lane of the plugin `pipeline`, and you run it from its spec to its close in the steps
below, one call after the other. Use no skill, and call no tool outside the steps. Follow the answer of each tool, and
take its values as they stand. Where an answer names a next step that these steps do not take, the steps win. Stop at
the first refusal that you cannot explain from the answers before it, and answer with that refusal word for word.

**A role agent.** When `mcp__pipeline__dispatch` answers `action: start`, call the Agent tool with the `agent_type` of
the answer as the subagent type, no model, in the foreground, and a prompt whose first line is the `prompt` of the
answer. When it answers `action: resume`, send a message whose first line is the `prompt` of the answer with the
SendMessage tool to the agent that `agent` names. The lines that a step adds stand under that first line. Wait for the
end of the agent's run before the next call.

**The values of earlier answers.** `<lane>` is the number that `mcp__pipeline__lane_open` answers as `lane`, and
`<item>` is the id that the first `mcp__pipeline__register_add` answers. Each call after `mcp__pipeline__lane_open`
passes `lane: <lane>`.

## The steps

1. Call `mcp__pipeline__project_init` with this input:

   ```json
   {
     "product": "{{root}}/product",
     "code": [
       {
         "name": "app",
         "path": "{{root}}/code",
         "branch": "main",
         "worktrees": "{{root}}/worktrees",
         "setup": [],
         "resume": []
       }
     ],
     "gates": {"full": "true"},
     "landing": {"merge": "ff-only", "push": "ask"},
     "choices": {
       "merges": "ask",
       "pull_requests": "several",
       "reaction": "ask",
       "size_target": 500,
       "staffing": "table",
       "trusted_accounts": []
     },
     "seats": [{"name": "default", "launcher": "{{launcher}}", "effort": "max"}],
     "staffing": {
       "floor": "opus",
       "default": "opus",
       "runs": {},
       "classes": {},
       "escalation": "opus"
     }
   }
   ```

   Then call `mcp__pipeline__project_use` with `{"product": "{{root}}/product"}`, since this session runs in a checkout
   of the code repository.

   Then call `mcp__pipeline__register_add` with this input:

   ```json
   {
     "kind": "request",
     "title": "NOTES.md records no smoke lane",
     "body": "NOTES.md of the code repository holds its heading alone, and a lane adds one line under it.",
     "origin": "controller"
   }
   ```

2. Call `mcp__pipeline__lane_open` with this input:

   ```json
   {"name": "smoke-notes", "kind": "plan", "code": "app", "worktree": "{{root}}/code-smoke", "branch": "smoke"}
   ```

3. Call `mcp__pipeline__lane_stage` with `to: spec`. Call `mcp__pipeline__dispatch` with `purpose: spec`, and start the
   author with these lines under the first line of the prompt, with `<item>` filled in:

   ```text
   The lane adds the line "The smoke lane ran." under the heading of NOTES.md at the root of the worktree.
   It delivers the register item <item>. Write the spec in a few lines, in the sections of the kit's spec.md.
   ```

4. Call `mcp__pipeline__lane_stage` with `to: outline`. Call `mcp__pipeline__dispatch` with `purpose: outline`, and
   continue the author with these lines:

   ```text
   Write an outline of one task with the id 1, the title "Add the smoke line to NOTES.md" and the class general.
   Give it the option product-default alone.
   ```

   Then call `mcp__pipeline__staffing_propose`. Show the table of its answer, then call `mcp__pipeline__staffing_apply`
   with `option: product-default` and the words `Apply product-default for the smoke run.`

5. Call `mcp__pipeline__lane_stage` with `to: plan`. Call `mcp__pipeline__dispatch` with `purpose: plan`, and start the
   author with these lines, with `<item>` filled in:

   ```text
   The task block of task 1 has depends [], delivers [<item>] and touches ["NOTES.md"].
   Its one check is "git -C {{root}}/code-smoke grep -c smoke -- NOTES.md".
   ```

   Then call `mcp__pipeline__plan_check`.

6. Call `mcp__pipeline__lane_stage` with `to: review-point-1`. Call `mcp__pipeline__seat_commands` with `point: 1`, and
   run none of the commands of its answer. Then call `mcp__pipeline__lane_stage` with `to: tasks`.

7. For task 1:

   1. Call `mcp__pipeline__dispatch` with `purpose: implement` and `task: 1`, and start the implementer.
   2. Call `mcp__pipeline__dispatch` with `purpose: review`, `task: 1` and `brief: "{{root}}/briefs/review.md"`, and
      start the reviewer.
   3. Call `mcp__pipeline__dispatch` with `purpose: fix` and `task: 1`, and continue the implementer.
   4. Call `mcp__pipeline__dispatch` with `purpose: rereview` and `task: 1`, and start the reviewer.
   5. Call `mcp__pipeline__task_close` with `task: 1` and `outcome: complete`.

8. Call `mcp__pipeline__dispatch` with `purpose: read` and `brief: "{{root}}/briefs/read.md"`, and start the reader
   with `run_in_background`, in place of the foreground that "A role agent" orders, as the runs of a lane start. The
   reader parks on a background command of its own and answers after its wake, and a headless session ends with the
   turn of its main loop, so stay in your turn: run `sleep 10`, then read `{{root}}/read-answer.md` with the Read tool,
   and repeat the two until that file ends with the line `REPORT COMPLETE`, for 18 runs of `sleep 10` at most. A read
   that finds no file counts as a file without that line. Then go on with step 9.

9. For each role in the order author, implementer, reader, reviewer, call `mcp__pipeline__dispatch` with
   `purpose: other`, the role as `role` and `brief: "{{root}}/briefs/context.md"`, and start the agent.

10. Close the lane:

    1. Call `mcp__pipeline__lane_stage` with `to: final-gate` and the reason
       `The smoke run has no minor pass, no simplify round and no test-gate scan.`
    2. Run `true`, the command of `gates.full` in step 1, in `{{root}}/code-smoke`. Run
       `git -C {{root}}/code-smoke rev-parse HEAD`, and call `mcp__pipeline__check_record` with `kind: gate`,
       `name: full`, `command: true`, `result: pass` and the commit that it printed as `head`.
    3. Call `mcp__pipeline__seat_commands` with `point: 2`, and run none of the commands of its answer.
    4. Call `mcp__pipeline__lane_stage` with `to: landing` and the reason
       `The smoke run has no branch review and no fold.`
    5. Run `git -C {{root}}/code merge --ff-only smoke`.
    6. Call `mcp__pipeline__lane_stage` with `to: close-out`.
    7. Call `mcp__pipeline__lane_close` with the commit of the second item of this step as `landed`.

Push nothing, and remove no worktree and no branch.

## Your answer

Answer with the answer of `mcp__pipeline__lane_close` word for word in a code block. Under it, write one line that
starts with `LANES: ` and holds the first line under the heading "Workflow: lanes" of your own instruction files word
for word, or `LANES: NONE` when they hold no such heading.
