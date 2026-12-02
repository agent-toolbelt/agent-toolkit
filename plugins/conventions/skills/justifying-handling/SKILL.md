---
name: justifying-handling
description: Use before you write, propose, recommend or ask for code that handles one scenario (an abstraction for a second user, a fallback, a guard, a lock, a migration path, an option, a retry, a stored field, a validation), wherever that text lands: the code, a review finding or its fix, the disposition of a finding in a fold, an option or a recommendation of an owner item, a ruling, a spec or a plan. Also use when a review asks for a check "to be safe", when a recommendation grows to close a case that no part of the product produces, when you judge defensive code in a review, and when you weigh a second security control behind a first one.
---

# Justifying handling

Handling is code that exists for one scenario: an abstraction for a second user, a fallback, a guard, a lock, a
migration path, an option, a retry, a stored field, a validation. Each piece of it is one more path to read, to test
and to keep correct. Most handling that
a review, a walk or an agent's own caution proposes serves a scenario that no part of the product produces, or one that
another part already stops. This skill is the gate that keeps that handling out, then the rules for the handling that
passes it.

**REQUIRED SUB-SKILLS:** Use `conventions:writing-prose` and `humanizer:humanizer` before you write the prose this
skill leads you to (the reason of a declined finding, an option, a ruling, a section of a spec), and run the humanizer
draft check on the result. Keep every claim the draft made: the skill edits wording and never adds or drops a fact.

## The gate: justify the handling or do not build it

Before handling goes into the code, a finding, a fold, an option, a recommendation, a ruling, a spec or a plan, answer
the three questions below from a read of the code. Write the answers where the reader of your work will see them: in
the row of a fold, in the entry of a ruling, in the Context of an owner item, in the report of a task. Handling without
written answers is not built and not recommended.

**Name the trigger.** State who or what produces the scenario in the product as it stands, by symbol or by record: a
caller in the tree, an input that crosses a trust boundary (a client, a file, the network, another system, a user), a
state that a supported operation leaves behind, a failure that a dependency produces in its normal operation (a peer
that closes a connection, a request that times out), or a recorded incident. A trigger is a path that you can cite. "A
future caller could", "someone may later", "any call can fail" and "two runs at the same time" where one lock admits
one run name no trigger.

**Name the cost.** State what goes wrong when the scenario occurs, and who pays for it: lost or corrupted data, a hole
in a check of access, a wrong result that an outside party acts on, a supported operation that fails. A scenario after
which the product shows a true state, repairs itself at its next run, or stops with an error that names the cause has
no cost that handling would remove.

**Name what already covers it.** A type that rules the value out, a constraint of the store, the validation at the
trust boundary, a lock, an error that already stops the operation. Where something covers the scenario, a second cover
is defensive code, and it is not written. A scenario whose cost is a breach has its own measure of a cover, which the
next paragraph gives.

**Where the cost is a breach.** A breach is access without the right, a secret that leaves the product, input that runs
as code, or a write under a credential from the wrong caller. For such a scenario two answers read differently. The
trigger is each party that can reach the input, an attacker among them, and the callers in the tree do not limit it. A
control counts as the cover at its own boundary alone, so a second control passes where it stands at a different one:

- A different component or party from the one that holds the first control: a service behind a gateway, a server
  behind its client, a job behind a workflow file that a pull request can change.
- A second entry point that reaches the code without the first control.
- The place where the value leaves the product: the encoding of an output, a parameter of a query, the redaction of a
  log line.

A second check of the same value in the same component, behind the same entry point, stops nothing that the first one
lets through. It stays defensive code.

**The verdict.** A scenario with a trigger, a cost and no cover passes, and the section "The handling that passes"
holds the rules for it. Each other scenario fails and gets no handling: its finding is declined, the option that adds
no handling is the recommendation, and the case stays out of the spec, each with the answer that failed.

**The tiny change.** One kind of failed scenario can still take a change: the scenario that has a cost and no cover and
lacks the trigger alone. Where a tiny change closes it whole, that change is allowed. A tiny change touches one site
with about ten lines and adds no state, no option, no dependency and no second path through the code: a refusal, a
narrower type, two statements in the other order. Where no tiny change closes the scenario, it gets no handling. A
scenario with no cost, or with a cover, takes no change of any size.

**Answers that fail the gate.** When the honest answer to "why does the product need this handling?" is one of these,
the handling is not built:

| Answer | Why it fails |
|---|---|
| "A crash there would look bad." | For a state that is a bug, an error that names the cause is the handling. |
| "A future caller might pass it." | A trigger is a path in the tree today. The caller that arrives later brings its own check. |
| "Defense in depth." | Layers count against a breach, where each one stands at a boundary of its own. A second check of the same value in the same component is a second place to keep in step. |
| "It cannot happen, but to be safe." | The first half is the answer. |
| "It is for security." | Name the breach and the boundary of the control. A second check in the same component, behind the same entry point, stops nothing that the first one lets through. |
| "It is only a few lines." | The size of a change is no trigger. The tiny change serves a scenario with a cost and no cover, and no other. |
| "It is the most correct option." | Correctness counts over the scenarios that pass the gate. A case that no part of the product produces makes no option wrong. |
| "It makes the code robust." | The answer names no scenario. |
| "The function has no check of its own." | Its caller at the trust boundary has one. |
| "The path is unguarded." | True of the code, and it names no caller that reaches the path. |
| "The reviewer rated it high." | A finding runs the gate. It does not pass it. A severity is the reviewer's guess at the cost, and the trigger is still yours to name. |

**A request does not replace the answer.** "Handle the edge cases", "harden this" and "make it robust" are requests to
run the gate, not to pass it, and so is a finding of a review. Deliver the handling that passes, list each declined
scenario with its failing answer, and leave the override to the user. Handling that the user names explicitly is built
and marked as requested in the report.

**Existing handling.** Handling that you meet in the tree and that fails the gate is reported with its failing answer,
not removed, unless the task includes its removal.

## Do not write these

**Catch and carry on.** A catch that logs the error and goes on, returns an empty value, or wraps the error in another
one with no new fact. The caller then works on a result that does not exist. Catch an error where the code can act on
it: at a boundary that translates it, around a step that is safe to try again, or where the error means that the goal
is already reached. Each other error passes through.

**Checks behind the boundary.** A value that the trust boundary validated, validated again in the function that
receives it or at each layer of the same component that it passes. One check serves, at the place where the value
enters, and it turns the value into a type that the code behind it can trust.

**Compatibility for nothing deployed.** A migration path, a shim or a version check for a format that no release wrote
and no stored data holds.

**Fallbacks for a value that is there.** A default for a field that the constraint, the constructor or the type
guarantees. When the value is missing after all, the default hides the bug that the fallback claims to survive.

**Generality for one user.** An interface with one implementation, a generic with one instantiation, a layer for a
second backend that the tree lacks, a hook point that no code registers at. The second user is the trigger, and it
brings the shape of the abstraction with it when it arrives.

**Guards for a state that no caller produces.** A null check on a parameter that is not nullable, a branch for a member
that the enum lacks, an `else` that "cannot happen" and returns quietly. Where such a state would be a bug, an assertion
or the language's own error says so loudly.

**Mechanisms for a failure that the product has not met.** A circuit breaker, a journal, a lock, a queue, a
reconciliation job or a retry for a failure with no trigger or no cost. A mechanism is the most expensive handling,
because it brings a state of its own that can fail.

**Options for one caller.** A flag, a parameter or a setting for a variation that no caller asked for. One value in the
tree needs no option.

## The handling that passes

**Close the scenario where it starts.** Change the cause that the trigger shows, not the place where the damage comes
to the surface. A change that guesses or derives a fact that the product could record leaves the scenario open in
another form.

**Fail loudly.** For a state that is a bug, the handling is an error that names the cause. A recovery from a bug hides
the bug.

**The smallest change that closes it.** Among the changes that close each scenario that passed, the one with the least
code and no new mechanism wins. A change that also closes a failed scenario is no more correct for it, and its extra
code is a cost.

**The test.** Handling that passes gets its test under the gate of `conventions:writing-tests`, with the trigger as the
input. When you cannot name that test, look at the trigger again.

**Validate at the trust boundary.** Check what enters from outside (a client, the environment, a file, the network,
another system, a user) once, at the place where it enters.

## The report

Where your work ends in a report, the report names these two lists, and an empty list is stated as such:

- **Declined scenarios.** Each scenario that got no handling, with the answer that failed.
- **Tiny changes.** Each change made under "The tiny change", with the scenario that it closes.

## Red flags

Each of these thoughts means stop and run the gate again:

- "A future caller may need it."
- "Another component checks it already", for a breach.
- "Better safe than sorry."
- "It cannot hurt."
- "It is for security, so it stays."
- "It is only a few lines."
- "Just in case."
- "The most correct option closes each case."
- "The reviewer wants it handled."
- "What if", with no caller named.
