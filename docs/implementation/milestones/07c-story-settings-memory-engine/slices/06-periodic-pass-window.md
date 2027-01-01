# Slice 7c.6 — The reconcile embed bound

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** none. Day one
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** none.
- **Contracts:** follows [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon).
- **Gated by C9:** no. None of the six rulings touches this slice.
- **Shares files, every pair unordered (C8).** The second to land keeps
  the other's lines (Acceptance criteria, "Shared files"):
  - `lib/pipeline/definitions/periodic-classifier.ts` with
    [Slice 7c.7](./07-regenerate-summary.md), which widens the pass's
    `blockedBy` array. This slice adds one field to the pass's `deps`.
  - `lib/pipeline/definitions/per-turn.test.ts` with 7c.7 and
    [Slice 7c.3](./03-classifier-panel-piggyback.md): this slice changes
    one test, the run's signal reaching the item match embed, and keeps
    their cases.
  - Milestone 7b's
    [Slice 7b.6](../../07b-diagnostics-hub-probe/slices/06-per-turn-inspector.md)
    has landed: the pass's embedder is `classifierEmbedder(ctx.actionId)`,
    which stays.
- **Size:** about 3 tasks: the bound with the item matcher's tests and
  the stale comment 1; the breaker 1; the eval window and the gates 1.
- **Cut on 2026-12-31.** This slice was "The periodic pass fits its
  window". The file keeps its name; Implementation notes say what went
  and why.

## Goal

Reconcile's description embeds get a 30-second bound with a pass-local
breaker, so a hung embedder delays a turn or a pass once instead of
holding it until the user cancels. The classifier's evaluation set gains
a window with a large cast off scene, so a change to what a pass lists
is measured on the characters a shorter list loses.

## Background

`scoreDescriptions` embeds under the run's signal alone
(`lib/classifier/reconcile.ts`), so a hung embedder stalls the periodic
pass and the narrative turn's item matching until the user cancels.
Canon already gives the call its 30 seconds and the pass its breaker;
only the code is missing. Separately, every character, faction and
place the eight evaluation windows list is named in their turns or in
scene, so a change to how a pass lists the ones that aren't never shows
in them.

## Required reading

- [milestone.md → C8](../milestone.md#c8--shared-files) (the
  `periodic-classifier.ts` and classifier-embeds bullets)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "A hung description embed doesn't stall a turn"
- [classifier.md → Disambiguation on new-character mentions](../../../../memory/classifier.md#disambiguation-on-new-character-mentions)
  (the Similarity signal),
  [Embedding compute boundary](../../../../memory/classifier.md#embedding-compute-boundary)
  and [Failure policy](../../../../memory/classifier.md#failure-policy)
- [observability.md → Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory)
  (`classifier.description_embed_failed`)
- [testing.md → Real-provider checks](../../../../testing.md#real-provider-checks)
  (`PROBE_EVAL` and what an evaluation window is)
- [parked.md → The pass lists the whole roster](../../../../parked.md#the-pass-lists-the-whole-roster)
  (what the new window is kept for)

## Scope: in

### The reconcile embed bound

- **`RECONCILE_EMBED_TIMEOUT_MS = 30_000`** in
  `lib/classifier/reconcile.ts`, exported from the `lib/classifier`
  barrel beside `scoreDescriptions`.
- **`scoreDescriptions` bounds its call.** It takes
  `boundedSignal(signal, RECONCILE_EMBED_TIMEOUT_MS)` (`lib/abort.ts`),
  calls the embedder with the bounded signal, and races the call against
  that signal's abort, so the wait ends at the bound even when an
  embedder ignores its signal. The one boot wires does, in part, on a
  local model: it lists the installed models first, a read that takes no
  signal (`lib/embedder-swap/app-deps.ts`), and one inference can't be
  interrupted (`lib/embedder/service.ts`). The losing call's later
  rejection is caught, and the bound is disposed in `finally`.
- **Telling an expiry from a cancel.** After a failed or abandoned call,
  in this order: the outer `signal` aborted is a cancel, unscored with no
  log, as today; `bounded.expired()` is an expiry, which logs
  `classifier.description_embed_failed` at `warn` with
  `{ error: 'description embed timed out after 30000ms' }`, trips the
  breaker and returns unscored; any other error logs its message as
  today and leaves the breaker alone. Passing the bounded signal as
  `signal` instead would read an expiry as a cancel and log nothing. The
  order reads the signals, not the error's class: an abandoned call has
  thrown nothing yet. The local runtime logs an expiry too, as
  `embedder.local_runtime_failed` at `error`; that line stays.
- **`EmbedDescriptions` keeps its type,** so the boot wiring
  (`lib/embedder-swap/app-deps.ts`, `lib/boot/bootstrap.ts`) needs
  nothing from this slice.
- **The per-turn item matcher gets the bound with no edit.** `itemFlag`
  (`lib/pipeline/definitions/per-turn-creates.ts`) and its two callers,
  the turn (`per-turn.ts`) and the fallback (`per-turn-piggyback.ts`),
  reach the bound through the default. They score items concurrently, so
  several items share one 30-second window, and they pass no breaker.
- **The stale comment** at the top of `reconcile.ts` says the
  thresholds' tuning surface is "parked until the M7.5 probe work"; it
  points at the followups' tuning and play-testing section instead,
  which this PR gives an entry for the two name-match bands (0.75 and
  0.5).

### The circuit breaker

`reconcileNewEntity` returns only a decision, so the breaker travels in
as a mutable object the pass owns:

```ts
// lib/classifier/reconcile.ts, both exported from the lib/classifier barrel
export const RECONCILE_EMBED_TIMEOUT_MS = 30_000

/** Pass-local: the first expired bound trips it; once tripped, no embed call is made. */
export type EmbedBreaker = { tripped: boolean }

export async function scoreDescriptions(
  candidate: string,
  descriptions: readonly (string | null)[],
  embed: EmbedDescriptions,
  log: Pick<Logger, 'warn'>,
  signal: AbortSignal,
  opts?: { breaker?: EmbedBreaker },
): Promise<(number | null)[]>

// ReconcileDeps gains:
embedBreaker?: EmbedBreaker
```

- `reconcileNewEntity` passes `deps.embedBreaker` through. A tripped
  breaker makes `scoreDescriptions` return unscored with no call and no
  log; the namesakes are still found and decided on null scores.
- The pass creates one `{ tripped: false }` per run in `deps`, beside
  the embedder, and both loops share it, characters then factions.
- Only an expiry trips it. A slow call that returns, or a call that
  throws, leaves the next candidate its own full bound.

### The crowd evaluation window

- **`scripts/classifier-eval/windows/crowd.ts`,** added to
  `EVAL_WINDOWS`: four turns in a harbour town with 18 characters, 2
  factions and 5 places, most of whom the turns never name. The prose
  means four of them by what their description says (the harbourmaster
  by his lost eye, the toll clerk by his inky arms, the shipwright by
  what she sold, a retired physician by her burned hands) and one by
  surname.
- **Its checks:** each of the five is referred to by the listed ID and
  isn't added again, and the physician is active again.
- **What it's for:** a change to which characters a pass lists, or in
  how much detail, is run on it before it's built. This slice runs no
  model.

### Ledger this PR edits

- `followups.md` →
  [Tuning and play testing](../../../../followups.md#tuning-and-play-testing):
  an entry for the reconcile's two name-match bands, which nothing there
  names today.
- `parked.md` →
  [The pass lists the whole roster](../../../../parked.md#the-pass-lists-the-whole-roster):
  it names `crowd` as the window to measure a cut to the characters on.

## Scope: out

- What the pass lists, and fitting its prompt to the classifier model's
  window:
  [parked](../../../../parked.md#the-pass-lists-the-whole-roster).
- The status block, `Run classifier now` and the piggyback record:
  [Slice 7c.3](./03-classifier-panel-piggyback.md).
- The structured call's own bound, which `generateStructured` sets per
  attempt (`ATTEMPT_TIMEOUT_DEFAULT_MS`), unchanged.
- `chapter-summary-regen` and its `blockedBy` entry:
  [Slice 7c.7](./07-regenerate-summary.md).
- `classifierWindowMaxEntries`, which stays the turn cap it is, internal
  (decided 2026-12-01).
- Retrieval's and close 3e's embed bound (`EMBED_TIMEOUT_MS`), unchanged.

## Acceptance criteria

Unit runs are `pnpm exec vitest run --project unit <file>`.

**The reconcile bound** (`lib/classifier/reconcile.test.ts`, fake
`setTimeout` and `clearTimeout`).

1. An embedder that never settles and ignores its signal: after 30
   seconds `scoreDescriptions` returns every namesake unscored, logs one
   `classifier.description_embed_failed` `warn` with
   `{ error: 'description embed timed out after 30000ms' }`, trips the
   given breaker, and no unhandled rejection follows when the call
   later rejects. Guarding the log on the bounded signal fails this
   (mutation check).
2. The outer signal aborted at 10 seconds: unscored, no log, the
   breaker untripped, and the signal the embedder was given aborted. An
   embedder that throws: its message is logged, the breaker untripped. A
   call answering at 29 seconds scores.
3. A tripped breaker: unscored with no embedder call and no log;
   `reconcileNewEntity` with an exact namesake then flags `no-signal`.
4. `periodic-classifier.test.ts`: three new characters with namesakes
   and a hanging embedder. The pass calls the embedder once, completes
   after 30 seconds of fake time, logs one embed warning, and creates
   all three flagged `no-signal`. With the first call answering at 29
   seconds, the second candidate's call is made. Not consulting the
   breaker fails the first case (mutation check).
5. `lib/pipeline/definitions/per-turn-creates.test.ts`: `planTurnCreates`
   with a new item whose namesake exists and an embedder that never
   settles resolves after 30 seconds with the item created unflagged and
   one embed warning; two such items resolve together after one bound.
6. `git diff --stat main -- lib/pipeline/definitions/per-turn-creates.ts lib/pipeline/definitions/per-turn.ts lib/pipeline/definitions/per-turn-piggyback.ts lib/embedder-swap/app-deps.ts lib/boot/bootstrap.ts`
   prints nothing, and the comment above `TAU_HIGH` in `reconcile.ts` no
   longer says "M7.5" or "parked".

**The crowd window** (`scripts/classifier-eval/windows.test.ts`).

7. The set's own cases pass for `crowd`: its ideal reply passes every
   check, an empty reply fails every expect check, its bad reply fails
   every avoid check, and every turn is in the prompt.
8. At least ten of `crowd`'s characters have neither a word of their
   name nor a keyword in its turns' text, and are in no turn's scene (a
   test), which is what makes it differ from the other eight.

**The ledger.**

9. The followups entry is in this PR, and `pnpm lint:docs` passes.

**Shared files.** Each holds if the other slice landed first.

10. Slice 7c.7: the pass's `blockedBy` and the test that pins it keep
    `chapter-summary-regen`.
11. Slice 7b.6 (landed): `deps` holds
    `embedDescriptions: classifierEmbedder(ctx.actionId)` beside
    `embedBreaker`, and its case that a configured embedder receives the
    run's action id passes, the assertion checking the texts, a signal
    and the action id.
12. Slices 7c.3 and 7c.7: `per-turn.test.ts` keeps their cases.

**The gate.**

13. Each mutation check above is recorded in the PR: the file copied
    aside, mutated, the named test run red, the file restored with `cp`,
    never `git stash`.
14. `pnpm lint`, `pnpm format:check`, `pnpm typecheck`,
    `pnpm compiler:check`, `pnpm test:run`, `pnpm lint:docs` and
    `pnpm test:e2e` pass; the existing periodic-classifier specs pass
    unedited.

## Tests

- **Unit, `--project unit`.**
  - `lib/classifier/reconcile.test.ts`: the bound, a cancel, the breaker.
  - `lib/pipeline/definitions/periodic-classifier.test.ts`: the breaker
    in the pass.
  - `lib/pipeline/definitions/per-turn-creates.test.ts`: the item bound.
  - `scripts/classifier-eval/windows.test.ts`: the crowd window.
- **Assertions that the embedder got the run's own signal.** It gets the
  bounded one, and Vitest never finds two `AbortSignal`s equal, so cases
  in `reconcile.test.ts`, `per-turn-creates.test.ts`, `per-turn.test.ts`
  and `periodic-classifier.test.ts` go red. Each keeps its texts. Those
  about a cancel assert that aborting the run's signal while the embed
  waits aborts the signal the embedder was given.
- **Fake timers** fake `setTimeout` and `clearTimeout` only, so the
  test database's promises still settle.
- **No E2E and no story.** The bound is `lib` logic; the existing
  periodic-classifier specs are the regression check on the live path.

## Open questions

None.

## Implementation notes

- **What this slice was, and why it was cut (2026-12-31).** It was to
  list only what the turns need, without descriptions on rows they don't
  name, and to trim that prompt to its model's window. Tried at planning
  on the crowd window, ten replies per prompt on a local Gemma 4 26B
  A4B, the shorter prompt lost every character the prose means by their
  description. The developer ruled that no pass drops a description and
  that the small-window problem waits for a signal from real use
  ([parked.md](../../../../parked.md#the-pass-lists-the-whole-roster)).
- **The bound ends the wait, not the call.** An embedder that ignores
  its signal runs on. On desktop a local model's load and each inference
  hold the main process, where the database also runs, so once the 30
  seconds are up a turn or a pass still waits at its next read or write
  until the process is free. A local call that never settles also keeps
  its model in use ([triage](../../../triage.md)).
- **The pass's breaker cases hold a faction beside criterion 4's three
  characters.** With characters alone, a breaker of its own for the
  faction loop passed every test.
- **Two cases beyond criteria 1 and 2:** a run already cancelled when the
  embed starts, and its call rejecting later. A turn can get there, since
  it reads the story's place between its last abort check and the item
  matcher.
- **`crowd` has no check on Renna's brother.** The test on 2026-12-31 had
  two, and neither prompt linked him (0 and 1 of 10), so they told
  nothing apart.
