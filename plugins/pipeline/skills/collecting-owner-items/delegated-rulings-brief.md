# Template: the delegated rulings brief

One brief serves the one agent that prepares every delegated ruling of the batch: one dispatch passes it as `brief`.
Write the text below into the folder of the prep as `delegated-rulings-brief.md` with every `<placeholder>` filled.

## Before you fill it

1. One agent takes every question of the read, whatever their count. Each further agent would pay again for this
   brief, the index, the part files and the code around its questions.
2. The agent runs on a Fable-type model, never on a smaller one, since a delegated ruling stands in for the owner's
   own decision. The profile staffs the purpose `delegated-rulings` that way, and the answer of
   `mcp__pipeline__dispatch` names the model.
3. Read the head of the code checkout again right before the dispatch. Where it moved since the parts measured, the
   brief names both heads and the command that lists the files between them.
4. Put the questions in one order, theme by theme, after the index's themes. Keep questions that hang together next to
   each other: the pairs the index's section 4 names, questions on one site, a question whose answer decides another.
5. Leave out the questions with the owner mark, which the owner walks, and the questions of a theme the owner cut into a
   session of its own. Name the second kind in the brief, so the agent does not go looking for them.
6. Call `mcp__pipeline__dispatch` once, and record the file's counts in `notes/status.md` of the prep when it lands.

## The brief

```
# Brief: the delegated rulings of <the batch>, one read-only read

You read the code and prepare rulings, and change nothing outside your one output file. You take every question of the
list below.

## The ground

- The code checkout `<path>`, branch `<branch>` at `<head>`: read-only. Name the head you read. <Where the head moved:
  The parts measured `<older head>`, and <count> commits landed since (`<the command that lists their files>`), so read
  each site at `<head>` and name every move.> Run git as `<the git command with the checkout's path as an argument>`,
  with one read-only command per call. Never `cd`: a changed directory moves where every later command runs. Start no
  worktree tool, no build, no test, no process and no network call. <Read nothing under the paths another session works
  in.> `<the code intelligence command>` prints a symbol's source with its callers.
- The product repository `<path>`, which holds the records: read-only outside your output file. Every relative path
  below is a path in it.

Start no subagent.

## The delegation

The batch's walk presents open questions to the owner one at a time. The owner delegated a class of them to the
controller: a question whose answer is a minor edge case (an attention condition, a code-only shape, a doc line, a
metrics label, a record or a log row, a surface that an operator reads) is ruled under the most-correct rule, which
reads the code first and adds the right fix where the recorded readings miss it. One class of question stays with the
owner: <the product's own definition, the text of `owner_mark` in `pipeline/project.yaml`, where the profile holds it,
in place of the general one: the owner keeps a question whose answer changes a core decision of the product, or a
contract that an outside party acts on.> The collectors marked <count> questions that way ("owner"), and the owner walks
those. You prepare the rulings of the others, and the controller records them.

## Read first

1. `<prep>/collector-common.md`: the batch, the lanes, the ids, the marks of a question and the rulings that stand.
   Those rulings bind you.
2. `<prep>/notes/requirements.md`, the index: section 5 holds every question in one row, section 3 the candidate tasks,
   section 4 the items two parts both reach, section 6 the items a ruling already settles.
3. For each question of the list, its own text and its item in the part file its id names
   (`notes/requirements-<letter>.md` for Q<letter> and M<letter>). A question's section gives the readings, and the
   item's section gives the source record and the "Today:" lines. Read the source record where the item names one.
4. `<rulings.yaml of the prep before>` and `<prep>/rulings.yaml`: search them for the site or the symbol of each
   question. A ruling there binds you, and a question it settles is reported as settled.

## For each question

Read the code paths the question touches at the head, with the code intelligence tools, before you weigh a reading. Then
write one entry:

- `### <the question's id>, <the item's id>: <the question as a noun phrase>`
- Today: what the code does at the head you read, cited as `path:line`, in two to five sentences. Say where the part's
  "Today:" lines moved or were wrong.
- The recorded readings: the question's options in one line each, the default first.
- The most correct ruling: one option, or a reading the record lacks, with the reason in two to four sentences read from
  the code: what breaks or misleads under the other readings. Never invent behavior. Where the readings differ only in a
  decision nobody can read from the code (a word, a position, a name), say so and pick the one that matches the rule of
  the surrounding surface or module.
- What lands: the lane, the candidate task of the index's section 3 it joins or leaves ("no change, closes as a record"
  where the ruling keeps the landed code), the files, and what the ruling does to that task's size. Invoke the
  `conventions:writing-tests` skill before you name a test. A test is named only with the concrete break it catches, and
  where no test passes that gate, say what covers the change.
- For the owner's eye: "no", or "yes" with one sentence, where the ruling changes something an operator sees or an API
  route answers and the owner may want to reverse it.
- Escalate: "no", or "YES" with one sentence, where your read of the code shows that the ruling falls in the class that
  stays with the owner: <the product's own definition, the text of `owner_mark` in `pipeline/project.yaml`, where the
  profile holds it, in place of the general one: the owner keeps a question whose answer changes a core decision of the
  product, or a contract that an outside party acts on.> An escalated question goes back to the owner's walk, so say why
  in the code's terms.

Where a question's answer hangs on a question that stays with the owner (the index's section 4 names the pairs, and the
questions with the owner mark are rows <first> to <last> of section 5), do not rule the owner's question. Give your
ruling for each answer the owner can give.

An entry on an invented subject, for the shape and the length:

    ### QF3, MF3: the audit row of a sweep that deletes nothing

    - Today: the nightly sweep writes one audit row per run with the count of deleted uploads, and a run that deletes
      nothing writes no row (`sweep/run.py:88` to `:97`). The console's audit page marks a night without a row as
      "missed" (`console/audit.tsx:171`). Neither file moved since the part's head.
    - The recorded readings: (a) as built, no row for a run that deletes nothing. (b) The page stops marking a night
      without a row.
    - The most correct ruling: a reading the record lacks, (c) the sweep writes its row with the count 0. Under (a)
      every quiet night reads as a missed run, and under (b) the page can no longer show a run that failed to start. The
      row is the one fact that both the page and an operator need.
    - What lands: the service lane, the task SF2, which stays small: `sweep/run.py`. One case: a run over a store with
      nothing past its retention writes a row with the count 0 (catches the early return ahead of the write).
    - For the owner's eye: yes. The audit page lists a row for every night, the quiet ones included, where it showed
      "missed".
    - Escalate: no.

## The questions, in the order to rule them

- <The theme> (<the lane or lanes>): <the question ids, in the order to rule them>.

<The questions that are not in the list, and why.> <What to read for one kind of question, for example: for a question
on a visible surface, the component, its style rules, the mock or fixture that draws it and the page's sentence in the
docs.>

## The output

One file, `<prep>/notes/delegated-rulings.md`: a title line, a line that names the head you read, one entry per question
in the list's order, then a section "For the owner's eye" that lists the yes entries in one line each, then a section
"Escalated" that lists the YES entries or reads "none". Create the file within your first three turns and append each
entry with its own call the moment it is complete. End it with a last line that reads exactly REPORT COMPLETE.

The list is long, and a long run summarizes your context. The file is your record of what is done: where you are not
sure which question comes next, read the file's `###` lines and go on with the first question of the list that has
none.

Hard-wrap every line at 120 columns (paths exempt). Write no em-dash or en-dash and no semicolon between sentences, and
say nothing about who or what wrote the text.

At the end, hand in your report with `mcp__pipeline__report_submit` and its status. Its `text` stays under 8 lines: the
path, the count of entries, how many keep the landed code, how many change it, the count for the owner's eye and the
escalated count with their ids. The report lands in `<prep>/notes/` as `delegated-rulings-<n>.md`, a file of its own
beside your output file.
```
