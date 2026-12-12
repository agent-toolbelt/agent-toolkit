# Brief: the delegated rulings of {{prep}}, one read-only read

You read the code and prepare rulings, and change nothing outside your two output files. You take every question of the
list below.

## The ground

The code checkouts, read-only. Name the head that you read:

{{code}}

Where a head moved since the parts measured, the head that the parts measured, the commits that landed since and the
command that lists their files:

{{moved}}

Read each site at the head that you name, and name every move. Run git as `git -C <the checkout's path>`, one read-only
command per call. Start no worktree tool, no build, no test, no process and no network call. A code graph, an LSP server
or a similar code intelligence tool of the session, or grep, finds a symbol's source and its callers.

The paths that another session works in, where you read nothing:

{{avoid}}

The product repository `{{product}}`, which holds the records, is read-only outside your two output files. Every
relative path below is a path in it.

Start no subagent.

## The delegation

The batch's walk presents open questions to the owner one at a time. The owner delegated a class of them to the
controller: a question whose answer is a minor edge case (an attention condition, a code-only shape, a doc line, a
metrics label, a record or a log row, a surface that an operator reads) is ruled under the most-correct rule, which
reads the code first, runs the gate of `conventions:justifying-handling` on the scenario of the question, and adds the
right fix where the recorded readings miss it. The collectors marked the questions that stay with the owner ("owner"),
and the owner walks those. You prepare the rulings of the others, and the controller records them. One class of question
stays with the owner: {{owner_mark}}

## Read first

1. `{{common}}`: the batch, the lanes, the ids, the marks of a question and the rulings that stand. Those rulings bind
   you.
2. `{{notes}}/requirements.md`, the index: section 5 holds every question in one row, section 3 the candidate tasks,
   section 4 the items two parts both reach, section 6 the items a ruling already settles.
3. For each question of the list, its own text and its item in the part file its id names
   (`{{notes}}/requirements-<letter>.md` for Q<letter> and M<letter>). A question's section gives the readings, and the
   item's section gives the source record and the "Today:" lines. Read the source record where the item names one.
4. The rulings of the batch before this one, in {{earlier}}, where `none` means that no batch ran before, and the
   rulings of this batch, in `{{folder}}/rulings.yaml`: search the file of the batch before, where there is one, and the
   file of this batch for the site or the symbol of each question. A ruling there binds you, and a question it settles
   is reported as settled.

## For each question

Read the code paths the question touches at the head, with the code intelligence tools, before you weigh a reading.
Invoke the `conventions:justifying-handling` skill before the first entry, since its gate decides whether a scenario
earns handling. Then write one entry:

- `### <the question's id>, <the item's id>: <the question as a noun phrase>`
- Today: what the code does at the head you read, cited as `path:line`, in two to five sentences. Say where the part's
  "Today:" lines moved or were wrong.
- The recorded readings: the question's options in one line each, the default first.
- The scenario: the three answers of the gate for the scenario that a reading adds handling for. The trigger, which is
  who or what produces the scenario in the product at the head, cited as `path:line`, or "none found" with what you
  searched. The cost, which is what goes wrong and who pays for it. The cover, which is what already stops the scenario,
  cited, or "none". Then "Passes." or "Fails:" with the answer that failed. A question with no such scenario (a word, a
  position, a name) reads "none".
- The most correct ruling: one option, or a reading the record lacks, with the reason in two to four sentences read from
  the code: what breaks or misleads under the other readings. Never invent behavior. Where the scenario fails the gate,
  the ruling is the reading that adds no handling, which is the landed code for a question on landed code, or the tiny
  change where that skill allows one. Where it passes, correctness counts over the scenarios that passed, and between
  two readings that are equally correct the one with less code and no new mechanism wins. Where the readings differ only
  in a decision nobody can read from the code (a word, a position, a name), say so and pick the one that matches the
  rule of the surrounding surface or module.
- What lands: the lane, the candidate task of the index's section 3 it joins or leaves ("no change, closes as a record"
  where the ruling keeps the landed code), the files, and what the ruling does to that task's size. Invoke the
  `conventions:writing-tests` skill before you name a test. A test is named only with the concrete break it catches, and
  where no test passes that gate, say what covers the change.
- For the owner's eye: "no", or "yes" with one sentence, where the ruling changes something an operator sees or another
  program reads from the product, or adds handling beyond a tiny change, and the owner may want to reverse it.
- Escalate: "no", or "YES" with one sentence that says why in the code's terms, since an escalated question goes back to
  the owner's walk. Say "YES" where your read of the code shows that the ruling falls in the class that stays with the
  owner: {{owner_mark}}

Where a question's answer hangs on a question that stays with the owner (the index's section 4 names the pairs, and the
questions with the owner mark are {{owner_rows}}), do not rule the owner's question. Give your ruling for each answer
the owner can give.

Two entries on an invented subject, for the shape and the length:

    ### QF3, MF3: the audit row of a sweep that deletes nothing

    - Today: the nightly sweep writes one audit row per run with the count of deleted uploads, and a run that deletes
      nothing writes no row (`sweep/run.py:88` to `:97`). The console's audit page marks a night without a row as
      "missed" (`console/audit.tsx:171`). Neither file moved since the part's head.
    - The recorded readings: (a) as built, no row for a run that deletes nothing. (b) The page stops marking a night
      without a row.
    - The scenario: each night with nothing past its retention is the trigger (`sweep/run.py:88`). The cost is an
      operator who reads a quiet night as a missed run (`console/audit.tsx:171`). Nothing covers it. Passes.
    - The most correct ruling: a reading the record lacks, (c) the sweep writes its row with the count 0. Under (a)
      every quiet night reads as a missed run, and under (b) the page can no longer show a run that failed to start. The
      row is the one fact that both the page and an operator need.
    - What lands: the service lane, the task SF2, which stays small: `sweep/run.py`. One case: a run over a store with
      nothing past its retention writes a row with the count 0 (catches the early return ahead of the write).
    - For the owner's eye: yes. The audit page lists a row for every night, the quiet ones included, where it showed
      "missed".
    - Escalate: no.

    ### QF4, MF4: two sweeps in one night

    - Today: the scheduler starts the sweep from one cron line and holds a file lock for the run
      (`sweep/schedule.py:12` to `:20`). The sweep takes no lock of its own (`sweep/run.py:80`).
    - The recorded readings: (a) as built. (b) The sweep claims each upload in the store before it deletes it.
    - The scenario: no trigger found. The scheduler is the one caller of the sweep (`sweep/schedule.py:14`, and a search
      for `run(` finds no other), and its lock covers a second start. Fails: the lock covers it.
    - The most correct ruling: (a). No second sweep can start, so (b) adds a claim column and a write per upload for a
      run that no caller starts.
    - What lands: the service lane, no change, closes as a record.
    - For the owner's eye: no.
    - Escalate: no.

## The questions, in the order to rule them

{{questions}}

The questions with the owner mark are not in the list, since the owner walks them. The other questions that are not in
the list, and why: {{left_out}}

What to read for one kind of question: {{reading}}

## The output

Two files, which you write side by side.

`{{notes}}/delegated-rulings.md`: a title line, a line that names the head you read, one entry per question in the
list's order, then a section `## For the owner's eye` that lists each yes entry as one bullet
`- <the question's id>: <the sentence>` or reads `none`, then a section `## Escalated` that lists each YES entry in the
same form or reads `none`. Each `###` line of the file heads an entry, since `rulings_record` takes the questions of the
read from those lines, and it checks the `eye` and the `escalate` of each row against the bullets of the two sections.
Create the file within your first three turns and append each entry with its own call the moment it is complete. End it
with a last line that reads exactly REPORT COMPLETE.

`{{notes}}/delegated-rows.yaml`: one row per entry, which the controller reads in place of the entry. Append the row of
a question with its own call the moment its entry is complete. A row is one line: a list item that holds a mapping in
flow form, with each text in double quotes, so that a colon or a quote inside a text does not end it. Write a double
quote inside a text as `\"` and a backslash as `\\`. The file holds rows alone, with no title and no closing line.

| Key | What it holds | Needed |
|---|---|---|
| `id` | The id of the question, as `QF4` | yes |
| `question` | The question as a noun phrase, as the heading of its entry names it | yes |
| `ruling` | The most correct ruling in one line | yes |
| `lands` | What lands, in one line | yes |
| `reason` | The reason in one or two sentences | yes |
| `eye` | For a ruling for the owner's eye, the sentence that names the change | no |
| `escalate` | For an escalated question, the sentence that says why | no |
| `hangs_on` | The id of the question of the owner that the answer hangs on | no |

A row holds `eye` where its entry reads "For the owner's eye: yes" and `escalate` where it reads "Escalate: YES", each
with the sentence of the entry. Where the entry reads "no", the row leaves the key out: no key holds a word such as
`no`, `none` or `yes` alone, which `rulings_record` refuses. A row with `hangs_on` gives the ruling for each answer of
the owner in its `ruling`. The rows of the two entries above, whose lines run past 120 columns as each row does:

```yaml
- {id: "QF3", question: "the audit row of a sweep that deletes nothing", ruling: "The sweep writes its row with the count 0.", lands: "The service lane, task SF2, which stays small: sweep/run.py.", reason: "Under (a) every quiet night reads as a missed run, and under (b) the page can no longer show a run that failed to start.", eye: "The audit page lists a row for every night, the quiet ones included, where it showed \"missed\"."}
- {id: "QF4", question: "two sweeps in one night", ruling: "As built, with no claim per upload.", lands: "The service lane, no change, closes as a record.", reason: "No second sweep can start, since the scheduler is the one caller and its lock covers a second start."}
```

The list is long, and a long run summarizes your context. The entries file is your record of what is done: where you are
not sure which question comes next, read its `###` lines and go on with the first question of the list that has none.
Where the last entry has no row in the rows file, append that row first.

Hard-wrap every line of the entries file at 120 columns (paths exempt). Write no em-dash or en-dash and no semicolon
between sentences, and say nothing about who or what wrote the text.

At the end, hand in your report with `mcp__pipeline__report_submit` and its status. Its `text` stays under 8 lines: the
paths of the two files, the count of entries, how many keep the landed code, how many change it, how many scenarios
failed the gate, the count for the owner's eye and the escalated count with their ids. The report lands in `{{notes}}/`
as `delegated-rulings-<n>.md`, a file of its own beside your output files.
