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

- **Undo in a number field can bring back text nobody typed, on web and
  desktop.** After the app itself rewrites a field, the browser's own undo
  replays its old steps over the new text. In Story Settings, clear Lore
  budget with Backspace, type `700`, press Discard, click the field and
  press Ctrl+Z three times: it holds `18001800`, as an unsaved change. In
  the probe's values panel `↶` puts the focus back in its field, so Ctrl+Z
  is a natural next key: 1200, Backspaces, `90`, `↶` and Ctrl+Z three times
  end as a budget of `12001200`, tinted and simulated. Typing over a
  selection doesn't do it, and nothing is saved without a Save. The field is
  `components/compounds/number-input.tsx`, and perhaps every controlled one.
  Run with real keys in Chromium at Slice 7b.10's review (2026-12-29);
  Story Settings did the same with `main`'s file. **Settled by** putting
  the app's own text in through `document.execCommand('insertText')`, which
  worked on the one case tried (Ctrl+Z then gave `700`, and the next one
  `1200`), or by ruling it fine.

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
