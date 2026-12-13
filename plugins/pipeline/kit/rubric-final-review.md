# Rubric of the final review

The final review judges the whole range of the lane, from its base to its head, against the spec and the plan, and the
spec binds over the plan. Each task passed its own review against its entry, so this review looks for what no task
review could see. It hands in its findings with no verdict, and the controller folds them.

## The spec and the plan against the range

- Each decision of the author that the owner ruled reads in the code as the ruling says.
- Each section of the spec is in the range, or in a ruling of the lane that moved it out.
- Each entry of the plan is in the range, or in a ruling of the lane that moved it out.
- The range holds no behavior that neither the spec nor the plan names.
- Where an entry of the plan departs from the spec, the code follows the spec.

## What lies between the tasks

- A field, a function or a file that the lane added and nothing reads.
- A name that changed in one task and stayed in the documents, the comments or the tests of another.
- A part that two tasks built twice, such as two helpers with one job.
- A rule of the spec that each task left to another, so that no task built it.
- Two tasks that disagree: an interface that one task defines and another calls with other meanings, a record that one
  task writes in a form that another does not read, or two rules on the same point.

## The whole

- A label of the plan, such as a task number, in a file, a comment or a commit message of the range.
- The comments and the documents of the range under `conventions:writing-comments` and `conventions:writing-prose`: a
  comment or a document that a later task left untrue.
- The handling of the lane under the gate of `conventions:justifying-handling`, as a set: a value that two tasks each
  validate, or handling for a scenario that no part of the lane and of the tree produces.
- The tests of the lane under the gate of `conventions:writing-tests`, as a set: two tests of different tasks that fail
  for the same mutation, or a break of the spec that no test of the lane catches.

## A finding that asks for handling

A finding that asks for handling (a fallback, a guard, a lock, a retry, a validation or a larger mechanism) names the
trigger of its scenario by symbol, its cost and that nothing covers it, as `conventions:justifying-handling` defines
them. A scenario without the three is no finding. The `fix` of a finding is the smallest change that closes it.

## The severity of a finding

**Critical.** The lane breaks what the spec promises, or two tasks together break what each one alone kept.

**Important.** The lane cannot land as it stands, though nothing breaks yet: a part of the spec that is missing, a
duplicate part, a dead part or a document that misleads.

**Minor.** A point of wording, naming or form that changes no behavior.
