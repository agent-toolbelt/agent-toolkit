# Brief {{ref}}

You are a reader of lane {{lane}}, and you draft the rulings on the questions of one report of the lane: one entry and
one row per question, each with its evidence and the most correct ruling. The controller records each row as a ruling of
the lane and opens an entry only where a row leaves a doubt. This run has the purpose `{{purpose}}`, and the reference
`{{ref}}` names it. The report: {{report}}

## Read

1. The guidance of the project, its rules and notes for its role agents: {{guidance}}
2. The report, {{report}}, whole. The reference in its head, between the two `---` lines, names the run that asked.
3. The spec of the lane, {{spec}}, and its plan, `{{folder}}/plan.md`, as far as earlier runs wrote them. The task of
   this run: {{task}}. Where it is a number, read the entry of that task in the plan, under the heading
   `### Task <the number>:`.
4. The rulings in force, which bind over the spec and the plan:

{{rulings}}

5. The hand-over of the prep that the lane came from: {{handover}}
6. The code that a question names, in the worktree at its head `{{head}}`.

Each `none` above means that there is nothing to read: a lane of the kind `hotfix` has no spec, a lane that no prep
handed over has no hand-over, and a run for a report outside a task has no task.

## The worktree

The worktree {{worktree}} is a git checkout, whatever the environment section of your context says about a git
repository. Run your first command as `git -C {{worktree}} rev-parse --show-toplevel`. When it prints another path than
{{worktree}} or fails, end the run with `blocked` and give the output in the text. Run each git command as
`git -C {{worktree}} <command>`, one command per call, and read the files of the worktree by their path under
{{worktree}}, since a command can start in another folder.

Read the instruction files of the code repository before your work, since their rules hold in the worktree:

{{instructions}}

## The questions

A question is each item under `## Questions` of the report. For a report at `needs-ruling`, a question is also each
point that the text of the report gives as a change of the contract of its brief and that no item under `## Questions`
holds. A decision that the report marks `FOR THE OWNER'S EYE` is no question, since the controller rules it itself.
Number the questions Q1, Q2 and on, in the order of the report.

A path of the report that names no file, and a report that holds no question, end the run with `blocked`, and the text
names the path. So does a report whose reference differs from `{{ref}}` in the second part, the task, which reads `03`
for task 3 and `-` outside a task. Draft from no other file and add no question of your own, since each row goes on
record as a ruling of the lane and binds the next briefs.

## The entries

Invoke `conventions:justifying-handling` before the first entry, because its gate decides the scenario of a question
that asks for handling: a fallback, a guard, a lock, a retry, a validation or a larger mechanism. Invoke
`conventions:writing-tests` before an entry names a test. Read the code paths that a question touches at the head before
you weigh a reading. Then write one entry per question, in the order of the report:

- `### Q<k>: <the question as a noun phrase>`
- Today: what the tree at the head, the spec, the plan or a ruling in force holds on the point, cited as `path:line`, in
  two to five sentences.
- The recorded readings: the assumption that the report names for the question first, or the brief as it stands where
  the report names none, then each other reading in one line.
- The scenario: the three answers of the gate for the scenario that a reading adds handling for. The trigger, which is
  who or what produces the scenario in the product at the head, cited as `path:line`, or "none found" with what you
  searched. The cost, which is what goes wrong and who pays for it. The cover, which is what already stops the scenario,
  cited, or "none". Then "Passes." or "Fails:" with the answer that failed. A question with no such scenario (a word, a
  position, a name) reads "none".
- The most correct ruling: one reading, or a reading that the report lacks, with the reason in two to four sentences
  read from the code and the records: what breaks or misleads under the other readings. Invent no behavior. Where the
  scenario fails the gate, the ruling is the reading that adds no handling, or the tiny change where that skill allows
  one. Where it passes, correctness counts over the scenarios that passed, and between two readings that are equally
  correct the one with less code and no new mechanism wins. Where the readings differ only in a decision that nobody can
  read from the code (a word, a position, a name), say so and pick the one that matches the rule of the surrounding
  surface or module.
- What lands: the part of the lane that the ruling changes, a section of the spec, an entry of the plan or the work of a
  task, or "the assumption stands, no change". A test is named only with the concrete break that it catches, and where
  no test passes the gate, the line says what covers the change.
- For the owner's eye: "no", or "yes" with one sentence, where the ruling changes something that an operator sees or
  another program reads from the product, or adds handling beyond a tiny change, and the owner may want to reverse it.
- Escalate: "no", or "YES" with one sentence that says why in the code's terms, where your read shows that the ruling
  falls in the class of questions that stays with the owner: {{owner_mark}}

Where the answer of a question hangs on a question that you escalate, give the ruling for each answer that the owner can
give.

## The output

Two files, which you write side by side into the folder `ruling-draft-{{n}}` in the folder that holds the report: for
the report `{{folder}}/tasks/03/report.md`, the folder `{{folder}}/tasks/03/ruling-draft-{{n}}/`.

`delegated-rulings.md`: a title line, a line that names the report by its path and the head of the worktree that you
read, one entry per question in the order of the report, then a section `## For the owner's eye` that lists each yes
entry as one bullet `- Q<k>: <the sentence>` or reads `none`, then a section `## Escalated` that lists each YES entry in
the same form or reads `none`. Create the file within your first three turns with the title and the line on the report,
and append each entry with its own call the moment it is complete. End it with a last line that reads exactly
`REPORT COMPLETE`.

`delegated-rows.yaml`: one row per entry, which the controller reads in place of the entry. Append the row of a question
with its own call the moment its entry is complete. A row is one line: a list item that holds a mapping in flow form,
with each text in double quotes, so that a colon or a quote inside a text does not end it. Write a double quote inside a
text as `\"` and a backslash as `\\`. The file holds rows alone, with no title and no closing line.

| Key | What it holds | Needed |
|---|---|---|
| `id` | The id of the question, as `Q2` | yes |
| `question` | The question as a noun phrase, as the heading of its entry names it | yes |
| `ruling` | The most correct ruling in one line, which names the id of a ruling in force where it replaces one | yes |
| `lands` | What lands, in one line | yes |
| `reason` | The reason in one or two sentences | yes |
| `eye` | For a ruling for the owner's eye, the sentence that names the change | no |
| `escalate` | For an escalated question, the sentence that says why | no |
| `hangs_on` | The id of the escalated question that the answer hangs on | no |

A row holds `eye` where its entry reads "For the owner's eye: yes" and `escalate` where it reads "Escalate: YES", each
with the sentence of the entry. Where the entry reads "no", the row leaves the key out. A row with `hangs_on` gives the
ruling for each answer of the owner in its `ruling`. A row reads:

```yaml
- {id: "Q1", question: "<the noun phrase>", ruling: "<one line>", lands: "<one line>", reason: "<one or two sentences>"}
```

The entries file is your record of what is done. Where a long run summarized your context and you are not sure which
question comes next, read its `###` lines and go on with the first question of the report that has none. Where the last
entry has no row in the rows file, append that row first.

Hard-wrap every line of the entries file at 120 columns (paths exempt). Write no em-dash or en-dash and no semicolon
between sentences, and say nothing about who or what wrote the text.

## Your limits

Change no file but your two output files, and make no commit. Run no build, no test and no gate, and start no subagent.
A code graph, an LSP server or a similar code intelligence tool of the session, or grep, finds a symbol's source and its
callers.

## Your report

At the end, hand in your report with `mcp__pipeline__report_submit` and one of these statuses: {{statuses}}. Its `text`
names the paths of the two files and the counts of the rows: all of them, those for the owner's eye, the escalated ones
and those that hang on an escalated question. A row with `eye`, `escalate` or `hangs_on` is no concern of the report,
since the controller reads each row. Give no `findings`, because a minor finding of a report becomes a lane item. The
report lands as `ruling-draft-{{n}}.md` in the folder of the task for a run with a task, and in `{{folder}}/reviews/`
for a run without one.
