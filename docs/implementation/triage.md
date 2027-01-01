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
- **The doc comment on `ChapterContext` describes it as "less the close- and merge-only ones", which is stale.**
  The comment at `lib/pipeline/definitions/chapter-context.ts:19` names
  the sets `CLOSE_ONLY_CHAPTER_VARIABLES` and `MERGE_ONLY_CHAPTER_VARIABLES`,
  which Slice 7c.4 removed in favour of `TEMPLATE_VARIABLES`
  (`lib/prompts/templateContextMap.ts`). It never names the boundary
  variables, which `buildChapterContext` also leaves out. Found at Slice
  7c.4's task reviews (2027-01-01); the slice doc lists the file as read,
  not edited. **Settled by** the comment naming the metadata calls'
  entries in `TEMPLATE_VARIABLES`.
- **LiquidJS silently drops a filter on a `for` collection, an include argument or a `when` value.**
  `{% for i in xs | reverse %}`, `{% include 'p' x: v | upcase %}` and
  `{% when w | upcase %}` render as if the filter weren't there, and an
  unknown name (`| nosuch`) raises nothing either. Confirmed with a scratch
  script on LiquidJS 10.27.0 (`for`, `include` and `when` rendered the same
  with and without the filter, and with an unknown one). The filter walk
  the validator uses (`filtersOf` in `lib/prompts/template-walk.ts`) sees
  none of the three, though it sees an output filter (`{{ v | nosuch }}`),
  so `validatePackVariables` doesn't tell the author either. The bundled
  sources have none. Found at Slice 7c.4's task reviews (2027-01-01).
  **Settled by** an issue kind, or a parse check, for a filter LiquidJS
  drops, once packs are user-made.
