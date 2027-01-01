# Implementation triage

Inbox for cross-cutting deferrals surfaced during implementation that
have **no single downstream slice to own them** — the items that would
otherwise be dropped straight into [`followups.md`](../followups.md) or
[`parked.md`](../parked.md) and lost.

Drop them here first. This file is a **queue, not a ledger**: an item
living here means "not yet triaged," not "deferred forever." Triage
happens as a separate pass — each item is read, then routed to its real
home (a specific slice's Open questions, the active
[`followups.md`](../followups.md) ledger, [`parked.md`](../parked.md), a
canonical spec change) or deleted if it dissolves on inspection. Keep
the queue short; a growing inbox is the signal to triage.

A deferral that a **specific downstream slice** will own does not belong
here — it goes straight into that slice's Open questions, where the
slice-planning gate forces its resolution before that slice is planned.

## Inbox

- **A local embed that never settles keeps its model in use.**
  `withLocalModelHold` (`lib/embedder/local/removal-mark.ts`) holds a
  model until the call itself settles, even when its caller has stopped
  waiting, so after a hung embed `Remove…` is refused for that model until
  the app restarts. Read in the code, not seen: no such hang is known.
  Found at Slice 7c.6's final review (2027-01-01); the slice bounds the
  wait and leaves the hold as it was. **Settled by** a hold that a stuck
  call can't keep, or by accepting it.
