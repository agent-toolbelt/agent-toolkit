# Angle: efficiency

Flag wasted work in your chunk. Read the project's documentation or its CLAUDE.md for the hot paths before you
start: in a service they are the queries that each request runs, the request and response handling and the storage
writes, and in a user interface they are the fetches and the renders that repeat on every update or poll.

Count as efficiency findings:

- Blocking work on startup or on a hot path: a synchronous file or network call inside an async handler, a large
  clone where a borrow or an `Arc` serves, a `collect` that an iterator avoids, a `String` built where `&str`
  suffices, an allocation per event in a stream.
- In a user interface: a derived array rebuilt per render and passed down without `useMemo`, a derived value computed in
  render that could be computed once when its inputs change, an effect that refetches without a dependency change, a
  list re-sorted on every render.
- Independent operations run sequentially where a `join` or a batch is available and the order carries no meaning.
- Long-lived objects built from closures or captured environments that keep a large enclosing scope alive for the
  object's lifetime (a closure stored in a struct, a callback that captures a whole request). Prefer a struct that
  copies the fields it needs.
- Redundant computation: the same value computed twice in one path, a sort or a parse repeated per item, a regex
  or a format compiled per call, a conversion done and undone.
- Repeated I/O: a query inside a loop that one query answers, a file read per request for data that does not
  change, a lock taken and released per item.

Do not count micro-optimizations off the hot path (a clone of a short string in a startup routine is fine), nor a
change that trades clarity for a few allocations off the request path. Say which path the waste sits on.

Name the cheaper alternative.
