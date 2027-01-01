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

- **At a lore cap of 1 the close's prompt says "At most 1 new lore rows".**
  The Creates line of `lib/prompts/bundled/close-lore.ts` has one wording
  for every cap above 0. Nothing can set 1 until Slice 7c.9 adds the
  control, and only the model reads it. Found at Slice 7c.5's review
  (2027-01-01), which kept every cap above 0 byte-identical. **Settled by**
  a singular in that line, or by leaving it.
