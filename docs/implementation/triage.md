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

- **A content edit moves a cut-off turn to "fell back" in the piggyback
  record.** The edit removes `metadata.cutOff`
  (`lib/actions/story-entries/operational.ts`), and the record reads a
  turn as cut off from that mark or `stateReport.blockCutOff` alone
  (`lib/piggyback/record.ts`). So a turn whose prose was cut, and which
  so brought no block, counts as fell back once edited, as if the model
  couldn't write it. Canon has both rules
  ([data-model.md → Entry metadata shape](../data-model.md#entry-metadata-shape),
  [classifier.md → Piggyback record](../memory/classifier.md#piggyback-record))
  and doesn't say how they meet. Found at Slice 7c.3 (2027-01-01).
  **Settled by** canon accepting it, or the report keeping the cut where
  an edit doesn't reach.

- **`Run classifier now` waiting on a Save that ends unreadable starts
  over the old settings.** `commitSession`
  (`lib/actions/stories/update-story-settings.ts`) throws on a stored
  blob that fails the schema before it publishes to the open story, while
  the save session counts that Save as committed and runs the queued
  leave (`components/settings/save-session-core.tsx`). The pass then
  reads the open story's settings from before the Save,
  `Create mentioned places` among them. It needs a blob that goes bad
  while the tab is open. Found at Slice 7c.3 (2027-01-01). **Settled
  by** the start refusing while the story's settings are flagged
  unreadable, or the session telling a queued leave how its Save ended.

- **Two wireframes lag the Memory tab's spec.**
  [`story-settings.html`](../ui/screens/story-settings/story-settings.html)
  and the Story Defaults of
  [`app-settings.html`](../ui/screens/app-settings/app-settings.html)
  count the classifier cadence in turns, where the spec and the field
  count entries. Their Prompt context has one `recent buffer` row and no
  protected buffer row, which
  [story-settings.md → Prompt context](../ui/screens/story-settings/story-settings.md#prompt-context)
  specifies beside the partial chapter buffer. `app-settings.html` has
  no `classifier context` row there either, and Slice 7c.9 builds from
  it. Found at Slice 7c.3 (2027-01-01). **Settled by** redrawing those
  rows.

- **Fourteen hook and component tests wait a fixed 20 or 30 ms for a
  read.** `settle`, `flush` or `idle` is such a timer in
  `components/history/` (`history-tab`, `use-diff-outcomes`),
  `components/story-settings/probe-section`, and
  `components/diagnostics/` (`read-since`; `use-turn-deltas` under
  `inspector/`; `delta-log-arrival` and
  `use-delta-log-count` under `delta-log/`; `capture-header`,
  `probe-badge`, `use-capture-list`, `use-capture-totals`,
  `use-missing-capture`, `use-opened-capture` and `use-probe-arrival`
  under `probe/`). A
  stalled run can pass it before TanStack sets its zero timer: an
  expected change then fails, and a "nothing changed" check can't fail.
  The same wait failed one of the classifier panel's hook tests under
  load. Found at Slice 7c.3 (2027-01-01). **Settled by** waiting on the
  state where a change is expected, and on timer order where none is, as
  `components/story-settings/use-branch-read.test.tsx` does.

- **Four small pieces are written by hand in several places.** A guarded
  JSON read (`CASE WHEN json_valid(…) THEN json_extract(…) END`) in
  `lib/piggyback/record.ts`, `lib/db/story-entries/lead-stamps.ts` and
  `lib/embedder-swap/app-deps.ts`, where `lib/db/readable-json.ts` could
  hold it; an E2E read of a story's stored settings in about a dozen
  specs; the `tablet640` viewport in `close-chapter-modal.stories.tsx`
  and `piggyback-record.stories.tsx`, where `.storybook/preview.tsx` has
  `phone360`; and the setup of the four branch-read hook tests in
  `components/story-settings/`. None misbehaves. Found at Slice 7c.3's
  review (2027-01-01). **Settled by** one helper for each.

- **A reply can stream below the fold for a reader at the bottom.** A new
  stream is judged by `lastDistance`, the last scroll event's reading,
  not live geometry (`onStreamUpdate`, `lib/reader-scroll/arbiter.ts`),
  against "At bottom → engaged"
  ([reader-composer.md → Autoscroll](../ui/screens/reader-composer/reader-composer.md#autoscroll)).
  Two E2E runs with the code instrumented: in every missed turn the live
  distance as the card mounted was 80 px, within the tolerance, and
  `lastDistance` was 142 px, so the stream started disengaged. Judging
  by live geometry is not a safe fix: turns that were followed read 80
  to 286 px live at the mount. Nor does 142 px always cause a miss: 4 of
  7 turns that started disengaged at it were still followed. Found at
  Slice 7c.3 (2027-01-01). **Settled by** judging a stream by where the
  reader stood before the turn's own rows, or canon accepting the miss.
