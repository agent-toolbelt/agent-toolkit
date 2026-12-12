### Angle: altitude

Check that the code in your chunk solves each problem at the right depth. The tell is a special case layered on shared
infrastructure, or a check that patches a symptom where a change to the mechanism underneath removes the whole class of
problem.

Count as altitude findings:

- A flag or option threaded through many layers to change one leaf, when the leaf could read it from the context it
  already has, or when the layers could be split.
- A special case in a caller for one input that the callee could handle generally: a hard-coded exception in a loop, an
  `if name == "..."` branch, a per-customer or per-tenant exception in shared code.
- A type that allows invalid states and the checks that compensate: a `String` where an enum exists, an `Option` pair
  that is always both-or-neither, a `bool` pair with three valid combinations.
- A validation or normalization repeated at several entry points when one choke point (a constructor, a parser, a
  newtype) would guarantee the invariant.
- A workaround for a limitation of the code base's own code (as opposed to an external library), where fixing the
  underlying function is the same size as the workaround.
- Data derived at read time in several consumers when the producer could store it once.
- Error handling that converts and re-converts the same error through several layers where one `From` impl, or one error
  type, removes the ladder.

Do not count a special case that a comment justifies with a reason that still holds (an external API quirk, a measured
client behavior, a deliberate product rule). A change that needs a schema migration or a wire change is `large` with
that note, so the fixer can decide.

Name the simpler, more general change to the underlying mechanism, and the special cases it removes.
