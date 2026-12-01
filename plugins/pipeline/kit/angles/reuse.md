# Angle: reuse

Flag code in your chunk that re-implements something the code base already has. For each candidate, find the
existing implementation: search the shared and utility modules of the same crate or package, the neighbouring crates
or packages of the workspace, and for a user interface its shared component and utility folders. Look up the operation's
name and its likely synonyms with a code graph, an LSP server or a similar code intelligence tool of the session, or
grep, then grep for the distinctive literal (a constant, a format string, a header name) when the names differ.

Count as reuse findings:

- A constant or table defined in two places.
- A hand-rolled loop or match that a helper, a std or library method, or an existing trait impl already covers.
- A helper written twice: the same logic under a different name or with a slightly different signature.
- A test fixture or builder duplicated across test files when a shared one exists.
- Parsing, formatting, clamping, bucketing or conversion logic that exists elsewhere in the tree.

Do not count two implementations that differ for a documented reason (read the comment), nor a helper that would
need a new dependency between crates against the current dependency direction. Report the latter as `large` with
the dependency note rather than as a plain reuse.

Name the existing helper to call instead, with its file and symbol, and state what the call site becomes.
