# Brief {{ref}}: the sources of the collection of {{prep}}

You read the records that the collectors of {{prep}} will read, and you write one file that tells the collector of each
part what its sources hold. You read records alone, read no code and rule nothing. The product repository
`{{product}}`, which holds the records, is read-only outside your one output file. Every relative path below is a path
in it.

## The batch

The owner's words as typed, each with its register item and its date:

{{requests}}

{{batch}}

The parts, each with its letter and its sources:

{{parts}}

The other checkouts, worktrees and branches that a part may read, each with its head and who works in it, read-only. A
source that a part names by a description lies in one of them:

{{ground}}

## What settles a row

The rulings that stand, each with its date:

{{standing}}

The rulings of the batch before this one are in {{earlier}}, where `none` means that no batch ran before. A ruling of
that file that answers a row settles the row as a ruling that stands does.

## For each source

Read the size of the source and its sections first, then the rows of the range that is the part's. Say what its rows
are by section, or by kind of row where a section mixes them. The kinds, each with what the collector does with it:

- The rows that are questions: each row is a question with the readings of the row, which the collector checks at the
  head.
- The rows that a ruling that stands settles: each is a task with no question where the tree still holds the code.
  Name the ruling and its date.
- The rows that the work's own later steps took: name the later records that confirm it. The collector lists an item
  only where the tree still shows the row, and one line in its section 2 for the rest.
- The rows of another part: name the letter of that part.
- The closed rows: nothing to list.

Name each row that needs a second record read with it, such as a finding whose ruling stands in another record, with
that record.

A record that other sessions add to while the collection runs, such as a log of dated entries or the register, is a
record that grows, and its line numbers move. Name a range in it by the heading and the date of its first entry, with a
line number beside it as a hint and the length of the file in lines at which the hint held.

## The output file

One file, `{{notes}}/sources.md`: a title line, then one section per part in the order of the parts, headed
`## Part <letter>`. A section holds the numbered sources of its part, and each source names its file, its size in lines
and in bytes and the range that is the part's, and then what its rows are, by section or by kind of row. Create the
file within your first three turns with its title alone, and append each section together with its heading, with its
own call, the moment the section is complete. End the file with a last line that reads exactly REPORT COMPLETE.

Hard-wrap every line at 120 columns (paths exempt). Write no em-dash or en-dash and no semicolon between sentences, and
say nothing about who or what wrote the text.

## Your limits

Run read-only commands alone, one per call, such as `wc` for a size and `git -C <path> log` where a record names a
commit. Start no build, no test, no subagent and no network call.

## Your report

At the end, hand in your report with `mcp__pipeline__report_submit` and one of these statuses: {{statuses}}. Its
`text` names the path of the file and the count of the sources per part. The report lands in `{{notes}}/` as
`sources-{{n}}.md`, a file of its own beside your output file.
