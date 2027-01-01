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

- **Two comments tell how the code used to work,** which
  `.claude/rules/code.md` bans: the one over `PipelineInputMap`
  (`lib/pipeline/types.ts`, "it used to fail at runtime") and the one over
  the suggestion refresh's `yieldsTo`
  (`lib/pipeline/definitions/suggestion-refresh.ts`, "now a framework
  backstop rather than the live path"). Found at Slice 7c.7's task reviews
  (2027-01-01). **Settled by** rewording both to what holds.

- **Two gaps in the tests of a close's progress.** No case shows that
  another run survives `setCloseProgress`
  (`lib/stores/generation/generation.test.ts`), and none that the lint
  keeps it out of `lib/embedder-swap/` and the settings-save files:
  dropping `CLOSE_PROGRESS_MUTATORS` from either block of
  `eslint.config.js` leaves `generation-mutators-lint.test.ts` green. Found
  at Slice 7c.7's task reviews (2027-01-01). **Settled by** a case for
  each.

- **A branch-list test sits close to its timeout.** The case of
  `lib/actions/stories/duplicate-story.test.ts` that copies a story with
  more branches than an SQL function takes arguments needs about 3 of its
  5 seconds alone, and timed out once beside other suites at Slice 7c.7
  (2027-01-01). **Settled by** fewer rows, if the limit it tests allows,
  or a longer timeout for the case.
