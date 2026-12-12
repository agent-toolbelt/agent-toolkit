### Angle: simplification

Flag unnecessary complexity in your chunk: code that does its job in a more involved way than the job needs.

Count as simplification findings:

- A long function that is three functions wearing one signature, when a split gives each a name and removes shared
  mutable locals.
- Boolean parameters that select behavior at every call site when two functions would be clearer.
- Copy-paste with slight variation: two or more blocks that differ in one or two values and want one function with a
  parameter, or one match arm.
- Dead code: branches that cannot be reached and unused feature gates, fields, functions, imports, parameters or
  variants. Confirm with a code graph, an LSP server or a similar code intelligence tool of the session, or grep, that
  nothing calls them, tests included.
- Deep nesting that an early return, a `let ... else`, a `?`, a guard clause, or an iterator chain flattens.
- Defensive code: a check of a value that the trust boundary already validated, a fallback for a value that the type or
  the constructor guarantees, a guard for a state that no caller produces, a catch that only logs or wraps an error.
  Confirm that no caller produces the state with a code graph, an LSP server or a similar code intelligence tool of the
  session, or grep. A removal that changes what a caller in the tree can observe carries the `behavior-change` flag. A
  control against a breach that stands at a different boundary from the first one (a different component, a second entry
  point, the place where a value leaves) is no finding.
- Over-general abstraction with one user: a trait with one impl, a generic with one instantiation, a config knob with
  one value in the tree, a builder for a struct built once.
- Redundant or derivable state: a field, variable, or cache that can be computed from what is already held, or two
  fields that must be kept in sync by hand.

Do not count complexity that a comment explains when the explanation still holds, nor a split that only moves lines
around without removing state or branching.

Name the simpler form that does the same job.
