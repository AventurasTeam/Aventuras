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

- **A route-focus stub for tests is copied around.** `stubNavigation`,
  which drives a route's focus in a test, is in
  `components/diagnostics/stories/stub-navigation.ts` and again in
  `hooks/use-is-route-focused.test.tsx`,
  `components/compounds/row-detail-frame.stories.tsx` and
  `components/diagnostics/row-list.native.test.tsx`. Found at Slice 7b.4's
  review (2026-12-24). **Settled by** one shared copy.

- **On a 320 dp phone the reader has no height while the keyboard is up.**
  On the emulator (320 by 711 dp, comfortable density) the top bar, the chip
  row, the open suggestions strip, the composer and the keyboard fill the
  screen, so an entry's editor just opened from its pencil is out of sight
  until the keyboard is hidden. By reading, `KeyboardInsetColumn`
  (`app/reader-composer/[branchId].tsx`) pads for the keyboard, and only the
  reader in it gives way: the strip and the composer keep their height. Not
  tried with the strip collapsed. Seen at Slice 7b.9's emulator check
  (2026-12-28), not compared with `main`; that slice doesn't change the
  composer's height on Android. **Settled by** the strip, the composer or
  both giving way while an entry is edited.
