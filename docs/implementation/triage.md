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

- **Two tests can't see what they name.**
  `lib/pipeline/definitions/generation-context.test.ts`, "reads no
  entities from a roster another branch publishes during the buffer
  reads", also passes when the builder reads the roster before the entry
  reads: `openStory()` loads an empty `b1` roster, so both orders give
  `[]`. `lib/ai/prompt-sections.test.ts`, "counts every history piece
  directly without a price, and when it sits in the system half", also
  passes with that condition removed from `pricesHistory`, since its
  fixture's user half holds no history. Both by mutation, at Slice 7c.8's
  task reviews (2027-01-01). **Settled by** a `b1` roster with a row in
  it, and a user half with history.

- **An Android build writes into pnpm's shared store.**
  `@react-native-community/slider` 5.1.2 ships files under
  `android/build/generated/`. Gradle's codegen overwrites them in place,
  and they are hard links into the store, so every other worktree's copy
  changes with them, and the next `pnpm install --offline` anywhere fails
  with `ERR_PNPM_NO_OFFLINE_TARBALL`. A plain
  `pnpm install --frozen-lockfile` fetches the package again, which mends
  the store. Seen at Slice 7c.8's emulator check (2027-01-01). **Settled
  by** a line in `dev-environment.md`, or by copying instead of linking:
  for this package alone with the pnpmfile hook `importPackage`, since
  `packageImportMethod` covers the whole install.

- **At phone width the status pill covers the end of Story Settings'
  title.** In a 390 px wide desktop window with `Memory incomplete` up,
  the Memory tab's top bar reads `/ Story Settings / Mem`, the rest under
  the pill. Seen in Slice 7c.8's pictures (2027-01-01), not compared with
  `main`; that slice doesn't touch the top bar. The story's title has
  given way already, as
  [Title truncation on phone](../ui/foundations/mobile/navigation.md#title-truncation-on-phone)
  asks; what runs under the pill are the breadcrumb's other segments,
  both `shrink-0` (`components/compounds/breadcrumb.tsx`). **Settled by**
  the last segment shortening too once the title is gone.

- **The structural floor is composed twice.** `readStructuralFloor`
  (`lib/retrieval/floor-read.ts`) repeats about ten lines of
  `runRetrieval`'s (`lib/retrieval/run.ts`), and `floor-read.test.ts`
  holds the two equal. Slice 7c.8 kept the copy to stay off lines that
  Slice 7b.2 was changing, but 7b.2 was on `main` already. One shared
  function, tried at the slice's review (2027-01-01), is nine lines
  shorter with every test of both passing. `row-costs.ts` and `run.ts`
  also each group awareness rows by happening and build the name map.
  **Settled by** sharing the three.

- **At a large font scale a field's own text is cut on Android.** At 2.0
  on the emulator, every number field on Story Settings · Memory shows
  the lower half of its value; at 1.3 it is whole. The control's height
  is fixed (`h-control-*`, `components/ui/input.tsx`). Parked as
  [The Delta log filter's placeholder is cut at large font scale](../parked.md#the-delta-log-filters-placeholder-is-cut-at-large-font-scale)
  with "seen again" as its signal, so that has come, and for every
  `Input`, not one placeholder. Seen at Slice 7c.8's review
  (2027-01-01). **Settled by** a height that grows with the text.
