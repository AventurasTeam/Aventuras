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

- **At phone width a pill covers the breadcrumb's last word.** In Story
  Settings, 390 px wide, with the `Memory incomplete` pill up, the bar
  reads `/ Story Settings / Mod`, the pill over the rest, with no
  ellipsis. Of the segments only the first, the story title, shrinks:
  the middle one doesn't, nor does the last, which is capped at 70% of
  the row (`components/compounds/breadcrumb.tsx`), and the title's box
  doesn't clip (`components/shells/screen-shell.tsx`). Seen in the
  desktop app in a narrow window at Slice 7c.5's screenshots
  (2027-01-01), not on a phone; that slice doesn't touch the bar.
  **Settled by** the middle segment shrinking too, or dropping out on a
  phone. Each changes canon: the first,
  [`component-inventory.md`](../ui/component-inventory.md#compounds--shipped),
  where of a breadcrumb's parents only the first shrinks; the second,
  [`story-settings.md → Mobile expression`](../ui/screens/story-settings/story-settings.md#mobile-expression),
  whose tab route shows all three segments.
