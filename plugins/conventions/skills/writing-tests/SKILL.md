---
name: writing-tests
description: Use before you write any text that names a test that does not exist yet, wherever it lands: a tests section of a design document, spec, plan or brief, a test file, a review verdict on a test, or an answer to a request for tests or coverage. Also use when you decide whether a change needs a test, when a test fails after your change, and when a test would need a change to production code (a hook, a flag, a helper, a wider visibility) to reach what it checks.
---

# Writing tests

A test exists to catch one concrete break. Most tests an agent writes unasked catch nothing: they restate the data or
the constant they read, recompute the expected value with the code under test, or confirm that a mock was called.
This skill is the gate that keeps those out, then the rules for the tests that pass it.

**REQUIRED SUB-SKILLS:** Use `conventions:writing-prose` and `humanizer:humanizer` before you write the prose this
skill leads you to (a review verdict, a tests section, a written justification), and run the humanizer draft check on
the result. Keep every claim the draft made: the skill edits wording and never adds or drops a fact.

## The gate: justify the test or do not write it

Before you write a test, answer the two questions below. Write the answers down where the reader of your work will see
them: in the plan when there is one, and in the final report always. A test without a written justification is not
written.

**Name the break.** State the production mistake the test catches and the input that exposes it, in one sentence:
"catches a retry loop that makes a sixth attempt after five failures", "catches a parser that accepts an empty name".
A break is a realistic mutation, one a careless edit makes: an off-by-one, a flipped comparison, a wrong branch, a
missing check, a swallowed error, an empty return. A break is also a contract a caller relies on, when the docstring,
the specification, the API documentation, or a caller in the repository states that contract. A decision is not a
break: the value of a constant, the wording of a message, the layout of a private structure, the row a table holds, a
tolerance nobody documented. A test that only a decision can fail is a change detector, and it is not written.

**Name what else catches it.** The compiler, a type, an exhaustive match, a generator that fails on bad input, an
existing test, a test you plan in the same change, the regression harness. When something else already catches the
break, the test is not written, and the report names what covers the change instead. Two new tests that fail for
the same mutation are one test too many: keep the one at the boundary. An existing test that a new test makes
redundant stays in place and is reported, because removing tests is a separate task.

**Answers that fail the gate.** When the honest answer to "what does this test catch?" is one of these, the test is
not written:

| Answer | Why it fails |
|---|---|
| "A caller might rely on it." | A contract is one a docstring, a spec, or a caller states. A guess is a decision. |
| "Coverage goes up" or "the change has tests." | Coverage counts lines run, not checks made. |
| "It catches a rewrite to `!=`." | No careless edit makes that mutation. The boundary pair pins the comparison. |
| "It is the plain case, next to the boundary case." | Both fail for the same mutation. The boundary case stays. |
| "The constant has its value" or "the enum member exists." | The compiler proved it. |
| "The framework does what its documentation says." | Its maintainers test that. |
| "The function runs without an exception." | So does a function that returns the wrong value. |
| "The message text is unchanged" or "the snapshot matches." | Only a decision can fail it. |
| "The mock was called." | The test checks the wiring, not the behavior. |
| "The output is what the code returns today." | A pasted output pins the bug together with the behavior. |
| "The reviewer asked for a test on every line." | A request runs the gate. It does not pass it. |
| "The same formula gives the same result." | The test carries the bug it looks for. |
| "The table and the code must agree." | A loop over the data restates the table. Cover it once, downstream. |
| "The table holds the row" or "the data reads back." | Only an edit to the row can fail it. |
| "The test needs a hook, a flag, a helper or a wider visibility in the production code." | Production code gains nothing for a test. Put a seam in, or test through the public path. |

**A request does not replace the answer.** "Add tests for this change" and "cover every changed line" are requests to
run the gate, not to pass it. Deliver the tests that pass, list each declined test with its failing answer, and leave
the override to the user. A test the user names explicitly is written and marked as requested in the report.

**Existing tests.** A test you meet that fails the gate is reported with its failing answer, not deleted, unless the
task includes its removal. This holds for duplicates too: when your boundary test makes an existing plain case
redundant, both stay, and the report says so.

## Do not write these

**Change detectors.** A test that only an intentional decision can break: the exact wording of a message, the value
of a constant, the shape of a private structure, a snapshot nobody read before committing it, a grep over the source
text. It fires on every redesign and sleeps through every bug. Test the behavior that depends on the decision, "the
sixth attempt never happens" instead of "the retry limit is 5".

**Constants and generated code.** A test that asserts an enum member exists, that a constant has its value, or that a
generated table holds the row the generator just wrote proves the file compiled. The compiler already did that.

**Coverage padding.** A test added so that a change "has tests", or to move a coverage number, pins nothing. A data
change with no new behavior needs no new unit test, and the report says so instead. A test-only change needs an
explicit request.

**Data restated.** A parameterized test that feeds every row of a mapping table through the reader and asserts the
value the table holds copies the table into the test, and so does a loop that checks every row against the code. It
can only fail when someone edits the table and the rows differently. Cover the table once, through the pipeline that
consumes it.

**Duplicates.** A test for a behavior an existing test already guards adds a second place to maintain and no second
chance to catch anything. Two tests that fail for the same realistic mutation are duplicates, the plain case beside
the boundary case included. Extend the existing test or its case table instead. The rule governs the tests you add.
An existing duplicate is reported, not removed.

**Framework mechanics.** A test that the router calls a registered handler, that the ORM writes a row, or that the
serializer round-trips its own types checks the dependency, and its maintainers already did. Test the contract your
code makes at the boundary: the route you register, the query you emit, the payload you produce.

**Hollow assertions.** A test with no assertion, an assertion that cannot fail, a check that "an error was thrown"
without its type or message, a not-null check where a value was expected, an assertion that is never awaited, a
commented-out assertion. Each passes on broken code. Assert the specific value, the specific error, or the specific
state change.

**Logic in the test.** Loops, conditionals, arithmetic, string building, or an expected value computed with the same
formula as the code under test hide what the test checks and carry the same bug as the code. Write inputs and
expected outputs as literals the reader can verify by eye. A helper that holds real logic gets its own test.

**Mock echoes and over-mocking.** A test that asserts a mock was called with the arguments the test itself passed in,
or that asserts on the mock's presence, call count, or call order, pins the current wiring. Nothing about the behavior
is checked. Never mock the module under test. Mock only a real boundary: the clock, the filesystem, the network, a
paid API, a slow service. Keep every side effect the test depends on real. When mock setup is more than half the
test, write an integration test with real components instead.

**Nondeterminism.** A sleep, a wall-clock read, unseeded randomness, a dependency on test order, or a fixture another
test mutates produces a test that fails without a code change and gets ignored. Inject the clock and the seed, own
the data the test creates, and make each test pass alone and in any order.

**Side channels.** A test that reaches around the interface to check the result, by querying the database behind a
repository or a private field behind a method, breaks on refactors that keep the behavior. Verify through the same
interface callers use: create, then retrieve.

**Test-only production code.** A branch that exists for tests, a method only tests call, an internal exported only so
a test can reach it. The section "No production code for tests" below holds the rule and the seams that replace it.

**Trivial logic.** A getter, a pass-through, a constructor that stores its arguments, a one-arm switch: a test of these
costs more to read than the code it covers. They earn a test only when they validate, normalize, default, derive, or
cause a side effect.

**What the build already proves.** An exhaustive switch that throws on an unknown member, a type the compiler checks,
a generator step that fails loudly on the first run: a unit test that repeats the check adds a second place to
maintain and no second chance to catch anything.

## No production code for tests

Production code gains nothing for a test. A test reaches the code through the paths its callers use, and where a
boundary stands in the way, the production design carries a seam that a test can fill. The forms below are forbidden,
whatever the language:

- A branch, a flag, a setting or an environment read that exists so a test can switch a path.
- A constructor, a setter, a reset or a hook that only a test calls.
- A derive, an export, a re-export or a type alias added so a test can import, compare or serialize a value.
- A function, a method, a type, a variant or a field that only tests call or read.
- A member whose visibility is widened so a test can reach it.

**Seams instead.** A seam is a production design, not a test hook: an interface (a trait in Rust, an interface in C# or
TypeScript) at a real boundary such as the clock, the filesystem, the network, a paid API or a slow service, and the
dependency passed in by the constructor or the call, so a test passes a fake or a mock that implements the same
interface and the production build passes the real one. Fakes, mocks, builders, fixtures and helpers live in the test
tree (the test module, the tests directory, a test-utilities crate or package), never in the production tree. A private
helper is covered through the public function that uses it. When the helper holds logic that earns a test of its own, it
is a unit of its own with a public API of its own, not a private function made reachable.

**Visibility.** No member becomes more visible for a test. `pub`, `pub(crate)`, `internal`, `public` or `export` added
so a test in another module can call a private function is test-only production code, and so is a
`@VisibleForTesting`-style annotation. Where the test cannot reach what it checks through the public path, use the
language's own mechanism for test access, and only when the seam cannot do the job:

- C#: `InternalsVisibleTo` on the test assembly, with the member kept `internal`.
- Java and Kotlin: a package-private member with the test in the same package.
- Rust: a `#[cfg(test)] mod tests` in the same file, which reaches private items, with integration tests under `tests/`
  on the public API alone. A test-only compilation feature that compiles helpers into a production crate is the last
  resort, compiled out of the production build, and it adds no behavior the production build lacks.
- TypeScript and JavaScript: the module's public exports alone. No `export` is added for a test.

**What you meet.** Test-only production code already in the tree is reported under its own heading as a removal, the
item and the tests that read it together, never as a test to keep. A seam you add for a change is named in the report
with the production reason it serves.

## Never do these to get a green suite

A failing test is evidence about the code, and the fix goes in the code. When the test encoded a wrong expectation,
change the expectation and say why in the commit message. When a failure repeats without an explanation, stop and
report it. Do not:

- Delete or skip a failing test.
- Loosen a matcher or widen a tolerance.
- Mark a test as focused or ignored.
- Raise a timeout or add a retry.
- Weaken or remove an assertion.

## Write these

**Boundaries and rejections.** The first value out of range, the empty input, the malformed input, the unauthorized
caller, the mode where the feature does not exist. Put one positive case next to each negative one, so a test that
rejects everything cannot pass. Choose an input the code must transform, so a no-op implementation cannot pass
either.

**Entry points.** Test the behavior through the path callers use: this input to the public function, this request to
the handler, this file to the parser. A private helper in between is covered by the same test and needs no test of
its own. A test must survive a refactor that keeps the behavior.

**Expected values from the source.** Derive the expected output from the specification, the data sheet or a hand
computation, and write it as a literal in the test. Running the code and pasting its output into the assertion only
pins today's behavior, bugs included.

**Minimal fixtures.** Give a fixture the fields the behavior needs and nothing else, so the test still reads in a year
and a change to an unrelated field does not break it. Keep the setup next to the assertion it explains.

**One behavior per test, one test per break.** Name the test after the behavior and the condition, and keep the
assertions to that behavior. A test that checks five things fails with one message and hides four. Each decision in
the code gets one pair, the last input that passes and the first that fails. The passing side is the ordinary case,
so no second ordinary case joins it on the same branch. Add the failure path when the code has one, such as an error
that must propagate.

**Regression tests.** Every fixed bug gets one test with the input that failed and a name that says what broke. This
is the one kind of test that is never filler.

**State over interactions.** Assert the result a caller can observe: the return value, or the record read back
through the interface. Assert a call only when the call itself is the contract, such as an outbound notification.

## Prove the tests before you finish

**Mutation check.** Before you finish a test file, mutate the production code in your head: a wrong constant, a wrong
branch, a missing side effect, an empty return, a missing validation for zero, empty, nil, or unauthorized input. At
least one test must fail for each realistic mutation. A mutation nothing catches marks the behavior as unprotected or
the test as tautological.

**Red run.** Every new test fails without the change it covers and passes with it. For a bug fix, stash or revert the
fix, run the test, confirm the failure, and restore. Record the red run in the report. A test that passes without the
fix is not evidence, and a fix with no red run is not done.

## Where coverage goes

**Data changes.** A new row in a definition table, a new enum member, a changed field type: cover it through the
repository's end-to-end harness on real inputs when it has one. The harness exercises the data through the whole
pipeline, which a unit test of the mapping cannot.

**Logic changes.** A new filter, a new rule, a change to an ordering: unit test the function that makes the decision,
with the cases from "Write these" above.

**No new test.** When the existing harness already exercises a change, say so in the report. An honest "covered by
the regression cases" beats a test file that restates the diff.

## The report

The final report carries five lists. The report is the last message of the task to the user, or to the agent that
dispatched the task, and it is internal output for that reader: the lists stay out of pull request descriptions and
commit messages. Each list can be empty, and an empty list is stated as such.

- **Declined.** Each test you considered and did not write, with the answer that failed the gate.
- **Existing tests that fail the gate.** Each one with its failing answer, left in place.
- **Test-only production code.** Each production item that only tests reach, met in the tree as a removal with the tests
  that read it, or avoided in the change with the seam that took its place.
- **Tests added.** Each new test with the break it catches and the red run that proved it.
- **Untested changes.** Each changed behavior without a new test, with what covers it.

## Red flags

Each of these thoughts means stop and run the gate again:

- "A caller may depend on it."
- "A flag for tests is harmless."
- "It documents the table."
- "It is quick to add."
- "It pins the current behavior."
- "Just to be safe."
- "The normal case belongs next to the boundary case."
- "The reviewer wants coverage."
- "The suite looks thin without it."
- "The test only needs this one method public."
