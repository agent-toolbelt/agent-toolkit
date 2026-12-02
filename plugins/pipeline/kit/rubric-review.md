# Rubric of a task review

A review and a rereview of a task judge the range of the brief against the entry of the task. The entry is the
contract, and the rulings in force of the brief bind over it. Judge what the range holds, and grade each finding by
the scale at the end.

## The contract

- Each changed behavior that the spec names reads as the spec says.
- Each part of the entry is in the range: what the task must leave behind, and at the detail `full` also the design,
  the interfaces and the tests that the entry names.
- The implementer's report holds each check of the brief with its command and its result, and each mismatch between
  the brief and the tree. A check with no result in the report counts as not run.
- The range holds nothing that the entry does not ask for. An unrequested change is a finding, even when it looks
  right, because no contract covers it.

## The tests

Judge each test that the range adds or changes under the gate of `conventions:writing-tests`:

- A test passes the gate when it catches a break that it names, with an input that shows it, nothing else in the tree
  catches that break, and the report holds its red run. A named break that is a decision, or that another test or the
  compiler catches, fails the gate.
- A test that fails the gate is a finding for its removal, with the answer of the gate that it fails.
- A test that the entry names and the range lacks is a finding.
- A weakened, skipped or deleted test that made a suite green is a finding, because a failing test is evidence about
  the code.

**Test-only production code.** An export, a flag, a branch, a helper or a wider visibility that only a test reaches is
a finding for its removal, together with the tests that read it. The finding names the seam that would take its place
when one is needed.

## The handling

Judge the handling that the range adds, and each finding of yours that asks for handling, under the gate of
`conventions:justifying-handling`:

- Handling that the entry or a ruling names is the contract and takes no gate here.
- Each other piece of handling (a catch, a fallback, a guard, a retry, a validation) passes the gate when its scenario
  has a trigger in the product as it stands, a cost and no cover. Handling that fails the gate is a finding for its
  removal, with the answer that it fails: a check of a value that the trust boundary validated, a fallback for a value
  that the type guarantees, a guard for a state that no caller produces, a catch that hides an error.
- A finding that asks for handling names the trigger of its scenario by symbol, its cost and that nothing covers it. A
  scenario without the three is no finding, and a doubt about it goes into `questions`.
- The `fix` of a finding is the smallest change that closes it.

## The comments

Judge each comment that the range adds or changes under `conventions:writing-comments`. A comment that says what the
code does, narrates the change or names a label of the plan is a finding. A comment that a change left untrue is a
finding of its own.

## A rereview

The findings of the brief come from the task's newest review. Judge each one by its title as fixed or still open, with
the evidence. Then judge the commits of the fix round under this rubric, since a fix can break what the review passed.
A finding that the implementer answered with evidence from the tree, the answers of the gate of
`conventions:justifying-handling` included, stands only when that evidence does not hold.

## The severity of a finding

**Critical.** The range breaks what the contract promises: a wrong result, lost or corrupted data, a hole in a check
of access or of input at a trust boundary, a check of the brief that fails, or a build that does not pass.

**Important.** The task cannot close as it stands, though nothing breaks yet: a part of the contract that is missing,
a test that fails the gate or a test that the entry names and the range lacks, test-only production code, an
unrequested change, handling that fails its gate and adds a path or a mechanism (a fallback, a lock, a retry), or a
comment that misleads.

**Minor.** A point of wording, naming or form that changes no behavior and no contract, or one check that fails the
gate of the handling and changes no result. It becomes a lane item for the minor pass and starts no fix round.

A review ends with `needs-fixes` when it holds a critical or an important finding, and with `approved` otherwise.
