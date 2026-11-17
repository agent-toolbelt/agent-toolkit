# Rubric of the test-gate scan

The scan judges each test that the lane added, from its base to its head, under the gate of
`conventions:writing-tests`. Tests that existed at the base are out of its scope. It hands in a report with no
verdict, and the controller folds its findings.

## One disposition per test

Give each added test one of these:

- **Keep.** The test catches a break that it names, with an input that shows it, and nothing else in the tree catches
  that break. Name the break.
- **Merge.** The test fails for the same mutation as another test of the lane. Name the test that stays, which is the
  one at the boundary, and the mutation that the two share.
- **Remove.** The test fails the gate. Name the answer of the gate that it fails, such as "the constant", "the data",
  "the mock was called", "the same formula", "the type" or "today's output".

Judge a test as the tree holds it at the head, since a later task can have made an earlier test redundant.

## Test-only production code

A production item that only the added tests reach, such as an export, a flag or a helper, goes with the tests that
read it into one disposition: remove the item and those tests together, or name the seam that takes its place.

## The report

The text holds one row per added test: its file, its name, its disposition and the reason. Hand in each merge and each
removal also as a finding with the severity `important`, the test as `site` and the change as `fix`, so that the fold
takes it up. A keep is a row of the text and no finding.
