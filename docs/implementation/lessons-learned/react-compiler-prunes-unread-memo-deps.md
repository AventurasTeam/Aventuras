# React Compiler drops a memo dependency the body doesn't read

A value listed in a `useMemo`'s dependencies only to make it run again,
a version or a clock tick, does nothing. The compiler replaces the list
with the one it infers from the body, so a value the body doesn't read
is no dependency of the compiled memo, which then never recomputes.
`void version` is not a read. Lint accepts the list and nothing warns.

## How to apply

Hand the value to something the body calls, and compute from what comes
in: the body reads `nowMs` rather than calling `Date.now()`, and
`useDeltaNameMaps` (`components/diagnostics/delta-log/use-delta-name-maps.ts`)
passes its version to the function that builds a new set of maps, which
never reads it. A test catches it, since the unit project runs the
build's compiler: change the value alone and read what the memo gives.
