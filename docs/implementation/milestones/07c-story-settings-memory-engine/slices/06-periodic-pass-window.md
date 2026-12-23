# Slice 7c.6 — The periodic pass fits its window

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** none. Day one
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** none.
- **Contracts:** provides the periodic half of
  [C6](../milestone.md#c6--a-new-run-kind-and-two-run-summaries): the
  pass's run summary moved to after the fit, and the summary type if
  this slice lands first. Follows
  [C7](../milestone.md#c7--prompts-after-the-guard-lands),
  [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon).
- **Gated by C9:** no. None of the six rulings touches this slice.
- **Shares files, every pair unordered (C8).** The second to land keeps
  the other's lines (Acceptance criteria, "Shared files"):
  - `lib/pipeline/definitions/periodic-classifier.ts` with
    [Slice 7c.7](./07-regenerate-summary.md) (the `blockedBy` array,
    `:427-432`), and Milestone 7b's
    [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md)
    (its summary after `:204-212`, and `turnCaptureSink` in the
    diagnostics import, `:37`) and
    [Slice 7b.6](../../07b-diagnostics-hub-probe/slices/06-per-turn-inspector.md)
    (`:283`). This slice edits the pass body (`:194-332`), the import
    block, and `readKnownHappenings` (`:90-107`), which no other slice
    names.
  - `lib/pipeline/definitions/periodic-classifier.test.ts` with 7c.7
    (the pinned array, `:2291`), 7b.1 (its summary cases) and 7b.6 (the
    embedder's exact arguments, `:1836-1839`, which this slice also
    edits).
  - `lib/pipeline/definitions/per-turn.test.ts` with 7c.3, 7c.7 and
    7b.6: this slice changes one assertion (`:2907`) and keeps their
    cases.
  - `lib/diagnostics/types.ts`, the turn-capture sink and the
    diagnostics barrel with 7b.1 and 7c.7 (C6), only if this slice
    lands first of the three.
  - `lib/ai/index.ts` with
    [Slice 7c.8](./08-memory-headroom.md), which exports
    `promptEstimateOf`: append-only, two names here.
  - `lib/ai/window-check.test.ts` with 7c.8, which adds its own parity
    case: this slice adds its structured cases.
  - With [Slice 7c.4](./04-bundled-pack-guard.md):
    `lib/pipeline/definitions/classifier-context.test.ts`, whose
    variable-set case (`:23-37`) 7c.4 re-points at the periodic
    classifier's registry entry while this slice rewrites the other
    cases; and `lib/prompts/templateContextMap.ts`, whose
    `classifierContext` entries 7c.4 restructures (no `required`, a typed
    `category`) while this slice rewrites six of their descriptions.
    This slice adds no template variable and edits nothing under
    `lib/prompts/bundled`.
  - Not shared: `lib/classifier/reconcile.ts` and its test, which 7b.6
    leaves to this slice. Of `reconcile.ts`'s callers only
    `periodic-classifier.ts` is edited; `per-turn-creates.ts`,
    `per-turn.ts`, `per-turn-piggyback.ts`,
    `lib/embedder-swap/app-deps.ts` and `lib/boot/bootstrap.ts` are not.
- **Size:** about 19 tasks. The `lib/ai` count and its parity test 1;
  the resolve, the budget and the order before `running` 1; the
  relevance set 1; the lean baseline 2 (entities and relationships;
  places and threads); render-and-count with the planner's narrowing 1;
  Stage 1 with its pairs 1; Stage 2 2 (the half-budget shrink and the
  drop sequence; the leaf peel); Stage 3 1; Stage 4 with the log 1; the
  run summary, and the type if first, 1; the existing suites 1; the two
  scripts 1; the pipeline test on the mock model 1; the reconcile bound
  1; the breaker 1; the per-turn item tests and the stale comment 1;
  canon, the registry's six descriptions, mutation checks and the CI
  gate 1. **Fallback split:** the
  reconcile bound (its three tasks) is independent of the rest and
  ships as its own PR, leaving 16. Both PRs stay far under CodeRabbit's
  file cap.

## Goal

The periodic classifier builds a lean prompt on every pass and trims it
to a budget taken from its model's window, before it marks the branch
`running`, so a large roster or a long backlog can no longer fail every
owed pass and with it every Send. Only a single turn too large for the
window still does, as canon accepts. The planner resolves only what the sent prompt
listed. The pass's run summary records the window it actually sent.
Reconcile's description embeds get a 30-second bound with a pass-local
breaker, so a hung embedder delays a turn or a pass once instead of
holding it until the user cancels.

## Background

Today the pass lists the whole branch (every entity of any status with
its description, the whole place tree, every thread and relationship),
renders once, writes `running`, then calls
(`periodic-classifier.ts:191-253`, `classifier-context.ts:121-166`).
Once that prompt passes a known window the pre-send check refuses it,
and since an owed pass must succeed before the next turn, the branch
stops. Canon's Prompt budget replaces this with a deterministic lean
baseline and a four-stage trim ladder against a budget derived from the
classifier's window, fitted before `running`. Separately,
`scoreDescriptions` embeds under the run's signal alone
(`lib/classifier/reconcile.ts:132-166`), so a hung embedder stalls the
pass and the narrative turn's item matching. Canon is the authority;
where this summary differs, canon wins.

## Required reading

- [milestone.md → C6](../milestone.md#c6--a-new-run-kind-and-two-run-summaries),
  [C7](../milestone.md#c7--prompts-after-the-guard-lands),
  [C8](../milestone.md#c8--shared-files) (the `periodic-classifier.ts`,
  `lib/ai/index.ts` and classifier-embeds bullets) and
  [C9](../milestone.md#c9--canon)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "The periodic pass fits a small window" and "A hung description
  embed doesn't stall a turn"
- [classifier.md → Prompt budget](../../../../memory/classifier.md#prompt-budget),
  whole:
  [Target budget & counting](../../../../memory/classifier.md#target-budget--counting),
  [Always-on lean baseline](../../../../memory/classifier.md#always-on-lean-baseline)
  and
  [Progressive trim ladder](../../../../memory/classifier.md#progressive-trim-ladder)
- [classifier.md → What the classifier reads](../../../../memory/classifier.md#what-the-classifier-reads)
  (what each list holds) and
  [ID handling in classifier output](../../../../memory/classifier.md#id-handling-in-classifier-output)
- [classifier.md → Disambiguation on new-character mentions](../../../../memory/classifier.md#disambiguation-on-new-character-mentions)
  (the Similarity signal),
  [Embedding compute boundary](../../../../memory/classifier.md#embedding-compute-boundary),
  [Failure policy](../../../../memory/classifier.md#failure-policy) and
  [Persistence](../../../../memory/classifier.md#persistence) (the
  watermark on a truncated window)
- [architecture.md → The window figure](../../../../architecture.md#the-window-figure)
  and [The pre-send check](../../../../architecture.md#the-pre-send-check)
- [chapter-close.md → Parts](../../../../memory/chapter-close.md#parts)
  (the 32,000-token unknown-window ceiling the budget matches)
- [generation-pipeline.md → ID placeholder substitution](../../../../generation-pipeline.md#id-placeholder-substitution)
  and
  [A run's settings](../../../../generation-pipeline.md#a-runs-settings)
- [observability.md → Logger contract](../../../../observability.md#logger-contract)
  (three levels, no `info`),
  [Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory)
  (`classifier.*`),
  [`turnCaptureSink`](../../../../observability.md#turncapturesink) and
  [Run summary and outcome reporting](../../../../observability.md#run-summary-and-outcome-reporting)
- [Milestone 7b → C1](../../07b-diagnostics-hub-probe/milestone.md#c1--what-the-sinks-hold),
  [Slice 7b.1 → Run summaries (C1)](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md#run-summaries-c1)
  and
  [Slice 7b.6 → The action id on the classifier's description embeds](../../07b-diagnostics-hub-probe/slices/06-per-turn-inspector.md#the-action-id-on-the-classifiers-description-embeds)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure)
  (`lib/pipeline` imports `lib/ai` and `lib/classifier` through their
  barrels) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [Token-counting fixtures must be prose → How to apply](../../../lessons-learned/token-fixtures-need-real-prose.md#how-to-apply):
  every fixture here reaches the real `countTokens`

## Scope: in

### The window and the budget, before `running`

The phase keeps its reads and its empty-window return
(`periodic-classifier.ts:174-212`) and then runs, in this order: the
resolve, the fit, the run summary, the `running` write (`:243` today),
the call. Nothing between the empty-window return and the `running`
write writes the status, except a failed resolve.

- **The resolve.** `modelConfigOf(cfg, open.settings)` moves up from
  `:240`; `resolveModel('classifier', …)` and
  `generationWindow(modelConfig.providers, providerId, modelId)` follow,
  as `closeWindowTokens` does for the close
  (`lib/pipeline/definitions/chapter-close-metadata.ts:31-49`). A story's
  classifier override resolves to its own model and that model's window.
- **No live settings read.** The resolve reads through the `cfg`
  binding of `periodic-classifier.ts:191`, the run's own app settings
  (`ctx.runSettings.appSettings`). `eslint.config.js:370-386` refuses an
  `appSettingsStore` import in every source file under
  `lib/pipeline/definitions/` but one, so in the two this slice adds.
- **A failed resolve** fails the phase before `running`: the status
  takes `nextStatusOnFailure` with the bare kind as `lastError`, and the
  phase returns a `config-resolver` error for target `classifier` and
  phase `classify`, the shape `structuredCallFailure` gives its
  `not-configured` arm (`lib/pipeline/call-error.ts:67-76`). Pre-flight
  already resolved the target from the same settings, and nothing
  changes them while the run is in flight
  ([generation-pipeline.md → A run's settings](../../../../generation-pipeline.md#a-runs-settings)),
  so no user action reaches this arm. `resolveModel` returns it, and the
  phase handles it as `closeWindowTokens`' callers do.
- **The budget.** `classifierTargetBudget(window, maxOutput)` in the new
  `lib/pipeline/definitions/classifier-budget.ts`: for a known window
  `W`, `max(0, W − max(maxOutput ?? 0, min(4096, floor(W / 4))))`; for an
  unknown one, `UNKNOWN_WINDOW_PART_TOKENS` (32,000,
  `lib/chapters/cut-parts.ts:4`, through the `lib/chapters` barrel the
  file already imports). `maxOutput` is `resolved.params.maxOutput`: the
  pass passes no `defaultMaxOutput`, so the call's ceiling is the
  settings' alone (`lib/ai/generate.ts:562`).
- **A cancel during the fit** returns `aborted` at the next await,
  having written nothing; `onInterrupt` restores the status the run
  found, which is unchanged. **A throw during the fit** reaches
  `onPhaseException` (`periodic-classifier.ts:394-406`), which records the failure; `running`
  was never written.

### Counting as the pre-send check counts

- **Two names join the `lib/ai` barrel** (`lib/ai/index.ts:12-24`, the
  context-window block): `countPromptText`, which exists
  (`lib/ai/context-window.ts:141-143`; its doc comment, `:140`, keeps it
  to `lib/ai`'s own counting and follows), and a new
  `countStructuredPrompt` beside it in `context-window.ts`:

  ```ts
  /** The pre-send check's count of a structured call's prompt, before the call is made. */
  export function countStructuredPrompt(
    prompt: PromptHalves,
    schema: z.ZodType,
    params: Pick<ModelSettings, 'structuredOutput'>,
  ): number
  ```

- **It counts the two texts the request will carry, not four parts.**
  Unless `structuredOutput` is `'force-on'` (`generate.ts:582`), the
  system text is the system half with the contract's system text joined
  as `appendToLastSystem` joins it (`prompt-schema.ts:133-141`), or the
  contract's text alone when the half is blank, since `promptParams`
  leaves a blank half out (`generate.ts:237-242`); the user text is
  `withClosing(user, closing)` (`prompt-schema.ts:129-131`). Under
  `'force-on'` they are the non-blank system half and the user half as
  they are: the schema goes out as the request's response format (about
  2,000 tokens), which the check doesn't count, so the fit doesn't
  either. Each text goes
  through `countPromptText`, and the two counts are summed: what
  `countPromptTokens` makes of the request
  (`context-window.ts:188-210`), so the fit's figure is the check's
  estimate, not an approximation of it. Summing the system half, the
  user half and the two contract texts apart, as canon words it, isn't:
  the tokenizer merges across the joins.
- **Why not prime the count.** `phaseStructuredCall` forbids
  `sections` (`phase-structured-call.ts`, its `sections?: never` option), and the fit needs the
  figure before it sends anyway. The sent texts are in the cache, so the
  check's count of them is a cache hit.
- `prompt-schema.ts` stays unedited (C8). The system join is repeated in
  `context-window.ts`; the parity test below holds it to the middleware.
- The pass builds `classifierReplySchema(mentionedPlaces)` once and
  hands the same schema to every count and to the call.

### The lean baseline, on every pass

A new `lib/pipeline/definitions/classifier-listing.ts` decides what a
pass lists and at which detail, by canon's per-list table, through one
builder, `leanClassifierListing`, which the pass, the ladder's every
candidate and the two scripts below call. It makes no embedder call and
no LLM call.

- **The relevance set:**
  - every entity id in a turn's `sceneEntities` or `currentLocationId`,
    the branch's lead, and every character a turn's lead stamp names
    (`lib/classifier/window.ts:68`);
  - every entity of any kind and status whose name or a keyword,
    normalized with `normalizeTerm`, `matchTerms` hits
    (`lib/retrieval/name-index.ts:68`) in a turn's prose, each turn
    matched on its own so no hit spans two turns;
  - the faction of every relevant character (`characterFactionId`).
- **The lists.** Known entities: relevant rows full; non-relevant
  `active` and `staged` rows compact, with no description; non-relevant
  `retired` rows left out. Places: the same, plus every retired ancestor
  of a listed place, compact with its retired reason. Known
  relationships: a view whose two characters are listed and one of whom
  is relevant. Known happenings: as today. Threads: every `pending` and
  `active` one; a `resolved` or `failed` one when its `resolvedAtEntryId`
  or `triggeredAtEntryId` is a recent entry, or `matchTerms` hits its
  title in a turn's prose.
- **Recent entries, read once per window.** `readKnownHappenings`
  (`periodic-classifier.ts:90-107`) also returns the recent entry ids it
  reads, and the threads' rule reads that set. Its other caller is
  `scripts/classifier-parse-probe.ts:140-146`.
- **Two invariants the renders keep.** Every listed place's ancestors
  are listed, so the tree is built over every location and then
  filtered, and each row keeps its full-tree depth. Every id the prompt
  carries names a listed row: a character's faction is shown only when
  that faction is listed (today any faction qualifies,
  `classifier-context.ts:103-110`), and a relationship only when both
  its characters are; scene, location, lead and lead-mark ids are
  relevant, so always listed.
- **`buildClassifierContext` renders a listing.** It takes the rows to
  list and each row's detail (full, compact, description stripped,
  keywords capped, standing and retired reason dropped), and stops
  choosing membership itself (`:124-160` list every row today). Its
  output keys and the template stay as they are: the template already
  guards `description`, `keywords`, `standing` and `retiredReason`
  (`lib/prompts/bundled/periodic-classifier.ts:66,74,79`). Its doc
  comments that say "every thread" (`:82`) follow.
- **The registry's descriptions follow too.** Six `classifierContext`
  descriptions in `lib/prompts/templateContextMap.ts`, which the prompt
  editor shows, describe the whole-branch listing: `entities` (`:442`,
  "any status"), `places` (`:450`, every place "whatever its status"),
  `placesUnplaced` (`:458`, "whatever their status or mode"),
  `happenings` (`:474`), `relationships` (`:490`) and `threads`
  (`:482`, "Every thread on the branch"). Each says what the lean
  baseline lists instead, and `happenings`, `relationships` and
  `threads` add that a trimmed pass drops the oldest of them (an
  injected happening never). Only the description strings change: no
  key, type or category.

### The trim ladder

`classifier-budget.ts` fits the baseline to the budget. Canon's four
stages, with what canon leaves open settled as below. The fit takes the
budget, the window figure, the counter and the per-window reads (recent
entries and known happenings) as inputs, so its tests set a budget
directly and run on the test database.

- **Render and count.** Every candidate renders with a fresh `IdBiMap`
  and is counted with `countStructuredPrompt`. A render carries its
  window, listing, prompt, map and count together. The pass sends the
  fitted render's prompt and hands on that same render's map, window and
  listing. `substituteIds` numbers in walk order
  (`classifier-context.ts:122,167`), so a probe render's `c3` can name
  another row in the sent prompt, and no probe's map reaches the reply.
- **Fast path.** A baseline at or under the budget is sent: one render,
  no log beyond the check's `provider.prompt_estimate`.
- **Stage 1, the turns.** When the baseline of the window cut at `k = 1`
  fits, binary-search the largest `k` in `1 … N − 1` that fits. A cut
  window is `buildClassifierWindow` over the fetched entries with
  `maxEntries` set to the index of turn `k` among them plus one, since
  the cap counts entries, system rows included (`window.ts:48-50`). Each
  candidate recomputes the recent entries, the known happenings, the
  relevance set and the listing. **Pairs:** when a cut at `k ≥ 2` ends
  on a `user_action` whose next fetched entry is an `ai_reply`, `k`
  steps back by one; at `k = 1` a pair breaks only because `k = 2`
  didn't fit. When `k = 1` doesn't fit, Stage 2 starts from all `N`
  turns.
- **Stage 2, non-relevant compact rows.**
  - **Turns first.** The turns' own measure is the sum of their prose,
    each turn's counted with `countPromptText`. When the `N` turns'
    measure exceeds `floor(budget / 2)`, `k` shrinks to the largest
    whose measure fits that half, under the pair rule, floor 1, and the
    cut window's recent entries, known happenings, relevance set and
    listing are recomputed, as in Stage 1.
  - **The drop sequence.** Tier one: non-relevant items. Tier two:
    non-relevant staged entities, then non-relevant staged leaf places.
    Tier three: non-relevant active characters, then active factions,
    then active leaf places. Kind first: within each kind of a tier,
    oldest `updatedAt` first, then id, so an old place never drops
    before a newer character.
  - **A staged place left a leaf late.** A non-relevant staged place
    whose only listed children are non-relevant active places isn't a
    leaf while tier two runs. It joins tier three's place peel once its
    last child drops, so it can still go. Canon has the same gap; the
    canon edit below closes it.
  - **Leaf places peel bottom-up,** in both the tree and the unplaced
    group, against `parentOfLocations`: a place joins the sequence only
    after every listed place under it, so no kept place loses its
    parent. A retired ancestor listed only for a descendant leaves with
    its last listed descendant, and a relationship leaves with either
    character. A relevant row and a kept place's ancestor never drop.
  - **The search.** Binary search over the sequence's prefix: the
    shortest prefix that fits, with one fewer drop over budget. When the
    whole sequence still doesn't fit, Stage 3 runs.
- **Stage 3, relevant detail and auxiliary lists,** in order, stopping
  at the first fit: strip the description from relevant entities and
  places; cap keywords at the first five; drop standing and retired
  reason; then one sequence, searched as Stage 2's: relationships whose
  characters aren't both relevant, then the rest, oldest `updatedAt`
  first; threads, `resolved` and `failed`, then `pending`, then
  `active`, oldest `updatedAt` first within each; known happenings not
  injected into a window turn's prompt, oldest `createdAt` first, then
  id. An injected happening is never dropped.
- **Stage 4, the floor.** When Stage 3 ends over budget with `k > 1`,
  `k` becomes 1 (a pair may break), the window's relevance and listing
  are recomputed, and Stages 2 and 3 run again on that window, stopping
  at the first fit, as canon's "stopping as soon as" rule has every
  stage do. When nothing fits, the fully reduced one-turn prompt goes to
  `phaseStructuredCall`, still holding the turn, the system half, the
  contract, the lead line and the rows of the turn's scene and location.
  Over a known window the check then refuses it and the pass fails as
  any `context-window` failure does.
- **The watermark on a cut window.** A cut window is truncated and
  covers through turn `k`'s position, never a system row's. Every later
  read of the window in the phase is the fitted one: `sceneOf` in the
  reconcile loop (`periodic-classifier.ts:308`), the planner's `window` (`:323`) and
  `writeSuccess` (`:365`).

### What reconcile and the planner receive

- **Entities stay the full branch** (`periodic-classifier.ts:182`): reconcile's namesakes,
  `name-taken`, placement and sibling matching see every stored row.
- **The fitted render's map, happenings and threads** replace the full
  sets: the map handed to `substituteClassifierIds` (`:269-277`), the
  happenings and threads given to `idNames` (`:267`), and the planner's
  `threads` and `happenings` (`:328-329`). A reference to a happening or
  thread the sent prompt didn't list lands in `unseenRefs`
  (`lib/classifier/plan-plot.ts:130-142,249-256`) and writes nothing.

### `classifier.prompt_trimmed`

- Logged through `ctx.log` after a fit in which any stage ran: `debug`
  when Stage 1 ran alone, `warn` when Stage 2, 3 or 4 ran. The logger
  has no `info` level (`lib/diagnostics/types.ts:3`,
  `lib/diagnostics/core/logger.ts:14`), and the milestone rules that an
  event canon logs at `info` logs at `debug`
  ([Open questions](../milestone.md#open-questions), "Canon that
  disagrees with itself"). This PR fixes canon's line (Canon below).
- Fields: `stage` (the highest that ran), `targetBudget`, `window` (null
  when unknown), `windowSource`, `initialTokens` (the first baseline's
  count), `finalTokens`, `initialTurns`, `finalTurns`, and
  `droppedEntities`, `droppedPlaces`, `strippedDescriptions`,
  `droppedRelationships`, `droppedThreads` and `droppedHappenings`,
  counted against the baseline of the window sent, so a Stage 1 fit
  reports zero for each. Each counts stored rows: a relationship row
  counts once, though it can render two views
  (`classifier-context.ts:29-55`).
- No toast and no banner.

### The run summary (C6)

- **After the fit, before `running`:**
  `turnCaptureSink.recordSummary(ctx.actionId, { kind: 'periodic-classifier', fromPosition, toPosition })`,
  from the first and last turn of the fitted window. Nothing on the
  empty-window return, and nothing when the phase ends before a window
  is fitted.
- **If Slice 7b.1 has landed,** its call after the empty-window return
  moves here; the file holds one call.
- **If neither 7b.1 nor Slice 7c.7 has landed,** this slice builds the
  type whole, to Milestone 7b's C1: `TurnCaptureSummary` in
  `lib/diagnostics/types.ts` with the five variants of
  [`observability.md → turnCaptureSink`](../../../../observability.md#turncapturesink),
  `TurnCapture` gaining `summary?`, the `kind` comment (`:42`) naming
  `chapter-summary-regen`; `turnCaptureSink.recordSummary`, which
  replaces a resident capture's summary and does nothing for a capture
  that isn't resident, the gate being off included; and
  `TurnCaptureSummary` exported from `lib/diagnostics/index.ts`. If
  either has landed, this slice keeps what it built and adds only the
  call.

### The reconcile embed bound

- **`RECONCILE_EMBED_TIMEOUT_MS = 30_000`** in
  `lib/classifier/reconcile.ts`, exported from the `lib/classifier`
  barrel beside `scoreDescriptions`.
- **`scoreDescriptions` bounds its call.** It takes
  `boundedSignal(signal, RECONCILE_EMBED_TIMEOUT_MS)` (`lib/abort.ts:14-49`),
  calls the embedder with the bounded signal, and races the call against
  that signal's abort, so the wait ends at the bound even when an
  embedder ignores its signal. The one boot wires does, in part, on a
  local model: it lists the installed models first, a read that takes no
  signal (`lib/embedder-swap/app-deps.ts:523`), and one inference can't
  be interrupted (`lib/embedder/service.ts:40-42`). The losing call's
  later rejection is caught, and the bound is disposed in `finally`.
- **Telling an expiry from a cancel.** After a failed or abandoned call,
  in this order: the outer `signal` aborted is a cancel, unscored with no
  log, as today (`:150`); `bounded.expired()` is an expiry, which logs
  `classifier.description_embed_failed` at `warn` with
  `{ error: 'description embed timed out after 30000ms' }`, trips the
  breaker and returns unscored; any other error logs its message as
  today and leaves the breaker alone. Passing the bounded signal as
  `signal` instead would read an expiry as a cancel and log nothing. The
  order reads the signals, not the error's class. A provider embed and a
  local one do throw `EmbedderCancelledError` for a cancel and
  `EmbedderCallError` for an expiry (`lib/ai/embedding.ts:137-140`,
  `lib/embedder/local/cancel.ts:13-20`), but an abandoned call has thrown
  nothing yet. The local runtime logs an expiry too, as
  `embedder.local_runtime_failed` at `error`; that line stays.
- **`EmbedDescriptions` is unchanged** (`:35-39`), so Slice 7b.6's
  `classifierEmbedder(actionId)` and the boot wiring
  (`lib/embedder-swap/app-deps.ts:512-530`, `lib/boot/bootstrap.ts:248`)
  need nothing from this slice.
- **The per-turn item matcher gets the bound with no edit.** `itemFlag`
  (`lib/pipeline/definitions/per-turn-creates.ts:298-315`) and its two
  callers, the turn (`per-turn.ts:429`) and the fallback
  (`per-turn-piggyback.ts:627`), reach the bound through the default.
  They score items concurrently (`per-turn-creates.ts:328-336`), so
  several items share one 30-second window, and they pass no breaker.
- **The stale comment** at `reconcile.ts:6-7` says the thresholds' tuning
  surface is "parked until the M7.5 probe work"; it points at the
  followups' tuning and play-testing section instead, which this PR gives
  an entry for the two name-match bands (0.75 and 0.5).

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
- The pass creates one `{ tripped: false }` per run in `deps`
  (`periodic-classifier.ts:280-286`), beside the embedder, and both
  loops share it, characters then factions (`:287-318`).
- Only an expiry trips it. A slow call that returns, or a call that
  throws, leaves the next candidate its own full bound.

### Scripts and existing suites

- `scripts/classifier-eval/render.ts:70-84` and
  `scripts/classifier-parse-probe.ts:396-409` build the classifier
  prompt with `buildClassifierContext`. They build it through
  `leanClassifierListing`, untrimmed, so the eval and the probe see what
  a pass sends; a script with no database passes its window's own entry
  ids as the recent ones.
- `classifier-context.test.ts` is rewritten to render listings. The
  cases of `periodic-classifier.test.ts` that rely on an unmentioned
  retired row or an old closed thread being listed give that row the
  relevance the case means (in a turn's scene, or named in its prose),
  rather than asserting it absent.
- **`ctxWith` wires a classifier.** The harness of
  `periodic-classifier.test.ts` (`:128-236`) leaves the app settings at
  their defaults, which assign no profile, and `generateStructured` is
  mocked, so nothing resolves a model today. With the resolve in the
  phase, every case that reaches a window would fail on
  `no-profile-assigned`. `ctxWith` hydrates `CLASSIFIER_WIRED_CONFIG`
  (`:95-117`) after its `resetAllStores()` and before `phaseContextFor`,
  which takes the run's settings as it builds the context
  (`lib/pipeline/__tests__/phase-context.ts:29`).
- **Assertions that the embedder got the run's own signal.** It gets the
  bounded one, and Vitest never finds two `AbortSignal`s equal, so these
  go red: `reconcile.test.ts:448,643,720`,
  `per-turn-creates.test.ts:1327,1400,1426-1429,1457-1460`,
  `per-turn.test.ts:2907` and `periodic-classifier.test.ts:1836-1839`.
  Each keeps its texts. Those about a cancel (`reconcile.test.ts:720`,
  `per-turn-creates.test.ts:1400`, `per-turn.test.ts:2907`) assert that
  aborting the run's signal while the embed waits aborts the signal the
  embedder was given.

### Canon this PR edits

- `classifier.md` →
  [Target budget & counting](../../../../memory/classifier.md#target-budget--counting):
  the pass counts the system text and the user text as the request
  carries them, the contract joined to each, through `countPromptText`;
  it no longer reads as four parts summed.
- `classifier.md` →
  [Progressive trim ladder](../../../../memory/classifier.md#progressive-trim-ladder):
  Stage 2's "turns alone" is the turns' prose, counted; tier two takes
  staged entities before staged leaf places, and tier three characters,
  then factions, then leaf places, oldest `updatedAt` first within each
  kind of a tier; a staged place left a leaf by tier three joins its
  place peel; Stage 4 reruns Stages 2 and 3 on the one-turn window and
  stops at the first fit; the closing paragraph logs Stage 1 at
  `debug`.
- `observability.md` →
  [Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory):
  `prompt_trimmed` is `debug` for Stage 1, `warn` for Stages 2 to 4.
- `followups.md` →
  [Tuning and play testing](../../../../followups.md#tuning-and-play-testing):
  an entry for the reconcile's two name-match bands, which nothing there
  names today.

## Scope: out

- The status block, `Run classifier now` and the piggyback record:
  [Slice 7c.3](./03-classifier-panel-piggyback.md).
- The structured call's own bound, which `generateStructured` sets per
  attempt (`ATTEMPT_TIMEOUT_DEFAULT_MS`), unchanged.
- The action id on description embeds, `classifierEmbedder(actionId)`
  and `embedClassifierDescriptions` (`lib/embedder-swap/app-deps.ts`):
  Milestone 7b's Slice 7b.6.
- `chapter-summary-regen`, its `blockedBy` entry at `:427-432`, and its
  summary site: [Slice 7c.7](./07-regenerate-summary.md).
- The bundled pack guard and `TEMPLATE_VARIABLES`:
  [Slice 7c.4](./04-bundled-pack-guard.md). This slice changes no
  template.
- `classifierWindowMaxEntries`, which stays the turn cap it is, internal
  (decided 2026-12-01).
- The piggyback fallback classifier's prompt, which canon leaves outside
  the budget; chapter close's Threads task listing every open thread
  ([`parked.md`](../../../../parked.md#a-chapter-closes-threads-task-lists-every-open-thread)).
- Retrieval's and close 3e's embed bound (`EMBED_TIMEOUT_MS`), unchanged.
- The narrative prompt's headroom in Story Settings:
  [Slice 7c.8](./08-memory-headroom.md).
- Slice 7c.5's `close_conversation_reset` log and its canon line, which
  the same ruling moves to `debug`:
  [Slice 7c.5](./05-close-conversations-lore-cap.md).

## Acceptance criteria

Unit runs are `pnpm vitest run --project unit <file>`. Fixtures are
prose; budgets the stage tests set are counts the test measures of
named renders, and each such test also asserts the boundary's other side,
so no case passes on a budget that never constrained it.

**The budget and the order.**

1. `lib/pipeline/definitions/classifier-budget.test.ts`,
   `classifierTargetBudget`: window 8,192 with no max output gives
   6,144; 32,768 with none gives 28,672; 32,768 with 8,000 gives 24,768;
   4,000 with 6,000 gives 0; an unknown window gives 32,000.
2. `periodic-classifier.test.ts`: with a story classifier override whose
   model has a configured window of 8,192, an app profile whose model has
   200,000, and a 20-turn backlog, the pass's `classifier.prompt_trimmed`
   reads `targetBudget` 6,144, `window` 8,192 and `windowSource`
   `configured`.
3. Same file, calling the phase directly (through the orchestrator,
   pre-flight's resolve of `PERIODIC_CLASSIFIER_RESOLVES`,
   `periodic-classifier.ts:63`, fails first), with no profile assigned
   to `classifier`: the phase returns `failed` with a `config-resolver`
   error (`no-profile-assigned`, target `classifier`, phase `classify`),
   the status reads `failed` with `lastError` `no-profile-assigned`, no
   status write in the run has state `running`, and no structured call
   is made.
4. Same file: a run whose signal aborts while the fit awaits its window
   reads returns `aborted`, writes no `running` and leaves the status as
   it found it.
5. The fit reads the run's app settings, not the live store: with the
   classifier's configured window changed in `appSettingsStore` after the
   run's context is built, case 2's log still reads `window` 8,192.

**Counting.**

6. `lib/ai/window-check.test.ts`: for a structured call with
   `structuredOutput` `auto`, `force-off` and `force-on`, and with a
   blank system half under `auto`, `countStructuredPrompt` on the same
   prompt and schema equals the estimate the pre-send check reports for
   the call. Summing the halves and the contract's texts apart instead
   fails it (mutation check).
7. `git diff main -- lib/ai/index.ts` adds `countPromptText` and
   `countStructuredPrompt` and removes nothing;
   `git diff --stat main -- lib/ai/prompt-schema.ts lib/pipeline/phase-structured-call.ts`
   prints nothing.

**The lean baseline.**

8. `lib/pipeline/definitions/classifier-listing.test.ts`, the relevance
   set over a two-turn window: a scene entity, a location, the lead, a
   character a turn's lead stamp names, a retired character named by a
   stored keyword in turn 2's prose, a CJK-named place hit inside an
   unspaced sentence, and the faction of a relevant character are
   relevant; a character whose name only spans the end of turn 1 and the
   start of turn 2 is not; a retired character named only by a new
   epithet is not.
9. Same file, the lists: a relevant active character is listed with its
   description; a non-relevant active or staged one is listed without
   it; a non-relevant retired one is left out; a retired place that is
   the parent of a listed active place is listed compact with its retired
   reason, and each listed place keeps its full-tree depth; a
   relationship between a relevant and a compact character is listed,
   between two compact ones is not, and with one character left out is
   not; a compact character whose faction is retired and unmentioned
   shows no faction; `pending` and `active` threads are listed, a
   `resolved` one resolved at a recent entry is listed, a `failed` one
   whose title turn 1 names is listed, an older unmentioned `resolved`
   one is not; the known happenings are today's.
10. `classifier-context.test.ts`, one row at each detail, rendered
    through the bundled template:
    - full: `- [c1] Kael (character) — A scarred ranger. (also called: the Ranger)`;
    - compact, and a relevant row's description stripped: the same line
      with no `— …` part, keywords, faction and standing kept;
    - keywords capped: a row with seven keywords shows its first five
      after `also called:`;
    - standing dropped: the faction's line has no `(standing: …)`;
    - retired reason dropped: a retired place reads
      `- [l1] The Ford (retired)` where it read
      `- [l1] The Ford (retired: washed away)`.

    The context's keys are exactly the pinned `classifierContext` set,
    as today.

**The ladder** (`classifier-budget.test.ts`, the real template and
counter).

11. Fast path: with a budget at the baseline's count, one render is made
    and sent, its map is the one handed on, and nothing is logged.
12. Stage 1: a backlog of six turns from position 1 (`user_action`,
    `ai_reply` alternating, Kael in every scene), a small roster, budget
    the count of the window cut at five turns (the test also shows six
    turns over it). The cut at five ends on a `user_action` followed by
    an `ai_reply`, so four turns are sent: the window reads
    `truncated` true and `coversThrough` 4, the roster is the four-turn
    baseline, and the log is `debug`, stage 1, `initialTurns` 6,
    `finalTurns` 4, every drop count 0. Without the pair rule the case
    sends five (mutation check).
13. Stage 1, a broken pair: four turns from a `user_action`, budget the
    one-turn window's count with two turns over it: one turn is sent,
    `coversThrough` 1.
14. Stage 1 skipped: with a budget below the one-turn window's baseline
    and the `N` turns' measure within half of it, the fit sends all `N`
    turns (`finalTurns` equals `initialTurns`) and the log reports stage
    2 or later.
15. Stage 2, the drops: two short turns (Kael in the scene, the Ford as
    turn 2's location under the active Region); non-relevant items Lamp
    and Rope, a staged character Wren, active characters Oda (`updatedAt`
    100, holding a relationship with Kael) and Bram (200), an active
    faction the Watch (50), and the active places Town (30, under
    Region) and Inn (10, under Town), the faction and the leaf place
    older than either character. Budget: the count with Lamp, Rope, Wren
    and Oda gone. The test asserts the count with Oda restored, and the
    one-turn window's baseline, both over it, and the two turns' measure
    within half of it. Sent: Kael, Bram, the Watch and every place; no
    Oda–Kael line; `coversThrough` 2, `truncated` false; `warn`, stage 2,
    `droppedEntities` 4, `droppedRelationships` 1. Ordering tier three
    by age across kinds drops Inn first and fails the case (mutation
    check).
16. Stage 2, the leaf peel: case 15's roster plus a retired Old Keep
    whose one child is the active Gate (20), and a budget that requires
    every tier-three character and faction gone and two place drops.
    Inn drops first, then Gate, and Old Keep leaves with Gate; Town,
    Region and the Ford stay; every sent place's parent is sent. Then,
    with a non-relevant staged Tower (5) whose only child is the
    non-relevant active Stair (25) added, and a budget that requires
    every tier-three row gone: Stair drops, then Tower, and the log
    reports stage 2. Leaving Tower out of tier three's peel sends it and
    fails the case (mutation check).
17. Stage 2, the turns: four turns from a `user_action`, alternating,
    of about 1,000 words each, and about 150 compact characters; budget
    twice the first three turns' measure. The test asserts the four
    turns' measure over half the budget, the one-turn window's baseline
    over the budget (so Stage 1 cuts nothing), and the two-turn window
    fitting once compact rows drop. `k` shrinks to three, steps back to
    two at the pair, and `coversThrough` reads 2 with `truncated` true.
18. Stage 3: one turn naming Kael and Aria (relevant, seven keywords
    each), Aria's faction the Watch with a standing, their relationship,
    threads T1 `active`, T2 `pending`, T3 `resolved` at that turn, and
    known happenings H1 (injected), H2 and H3 (occurring at that turn,
    not injected, `createdAt` 10 and 20), with no non-relevant row. Each
    budget the test measures
    stops the stage at its step: descriptions stripped with keywords and
    standing kept; then five keywords a row; then standing gone; then the
    relationship and T3 gone with T2, T1 and every happening kept; then
    every thread gone, `active` last, and H2 gone with H1 and H3 kept.
19. Stage 4: three turns, turn 1 a `user_action` with Kael, the lead, in
    its scene, turns 2 and 3 long and naming Aria and Bram, and about 60
    compact characters. Budget: the one-turn window's count once Stage 2
    has dropped enough of them. The test asserts the one-turn window's
    baseline over the budget (so Stage 1 cuts nothing), the three turns'
    measure within half of it, and the fully reduced three-turn prompt
    over it. One turn is sent: Aria and Bram aren't relevant to it,
    `coversThrough` 1, `truncated` true, `warn`, stage 4, `finalTurns` 1.
    With budget 0 the fully reduced one-turn prompt is sent, still
    holding turn 1, the lead line and Kael's row; the contract isn't in
    the render (the call's middleware adds it at send,
    `lib/ai/prompt-schema.ts:181-199`), and the fit's count includes it.
20. Fresh maps: after case 15's fit, every `[id] name` line of the sent
    user text resolves through the handed-on map to that row, and the
    map holds no id the sent prompt doesn't list. Handing on the
    baseline render's map fails it (mutation check).
21. The watermark: a cut placed just before a system row covers through
    the cut turn's position, not the system row's, and a successful pass
    writes that position to `processedThrough`
    (`periodic-classifier.test.ts`).

**Reconcile and the planner** (`periodic-classifier.test.ts`).

22. A reply whose `threadStatuses` names an unlisted `resolved` thread by
    its stored id logs `classifier.unseen_ref` with list `threadStatuses`
    and writes no status; with the thread in a turn's prose, so listed,
    the same reply writes it. Passing the planner every thread fails the
    first case (mutation check). A `knownAwareness` entry naming, by its
    stored id, a happening Stage 3 dropped is an unseen ref too.
23. A new character `Mara` while an unmentioned retired `Mara` is on the
    branch and left out of the prompt is created flagged, with the
    retired row as its partner.

**The log** (`classifier-budget.test.ts`).

24. Cases 12 to 19 log one `classifier.prompt_trimmed` each, with every
    field of Scope: in; a fit under an unknown window logs `window` null
    and `windowSource` `unknown`; case 11 logs none.

**On the mock model.**

25. New `lib/pipeline/definitions/periodic-classifier-window.test.ts`,
    through the orchestrator, with `getModel` returning a
    `MockLanguageModelV4`, as `chapter-close-boundary.test.ts` does, and
    a window configured for the classifier's model (16,384 suggested):
    big enough that the system half, the contract and one turn fit its
    budget, small enough that the 20-entry baseline doesn't, both
    asserted. Over a backlog of 24 entries of about 250 words each and a
    roster of 80 characters, the pass trims, logs
    `classifier.prompt_trimmed`, and the check's `provider.prompt_estimate`
    equals the log's `finalTokens` and is at most its `targetBudget`. The
    reply's writes land, `processedThrough` reads the cut, and a second
    run starts after it.
26. Same file, a single turn whose prose alone outweighs the window: the
    check refuses the call, the run fails with a `context-window` error,
    the status ends `failed` and `processedThrough` is unchanged.

**The run summary.**

27. `periodic-classifier.test.ts`, with the diagnostics gate on: a pass
    trimmed to four of six turns (case 12's backlog, the model's window
    configured so the budget cuts there) holds
    `{ kind: 'periodic-classifier', fromPosition: 1, toPosition: 4 }`; an
    untrimmed pass holds its window's first and last turn; an empty
    window and a failed resolve hold none.
28. If this slice built the type:
    `lib/diagnostics/sinks/turn-capture-sink.test.ts` shows
    `recordSummary` replacing a resident capture's summary and doing
    nothing for an unknown action id or with the gate off, and
    `pnpm typecheck` accepts all five variants of canon's type. If 7b.1
    or 7c.7 built it: `git diff main -- lib/diagnostics` shows no change
    to the type, the sink or the barrel.

**The reconcile bound** (`lib/classifier/reconcile.test.ts`, fake
`setTimeout` and `clearTimeout`).

29. An embedder that never settles and ignores its signal: after 30
    seconds `scoreDescriptions` returns every namesake unscored, logs one
    `classifier.description_embed_failed` `warn` with
    `{ error: 'description embed timed out after 30000ms' }`, trips the
    given breaker, and no unhandled rejection follows when the call
    later rejects. Guarding the log on the bounded signal fails this
    (mutation check).
30. The outer signal aborted at 10 seconds: unscored, no log, the
    breaker untripped, and the signal the embedder was given aborted. An
    embedder that throws: its message is logged, the breaker untripped. A
    call answering at 29 seconds scores.
31. A tripped breaker: unscored with no embedder call and no log;
    `reconcileNewEntity` with an exact namesake then flags `no-signal`.
32. `periodic-classifier.test.ts`: three new characters with namesakes
    and a hanging embedder. The pass calls the embedder once, completes
    after 30 seconds of fake time, logs one embed warning, and creates
    all three flagged `no-signal`. With the first call answering at 29
    seconds, the second candidate's call is made. Not consulting the
    breaker fails the first case (mutation check).
33. `lib/pipeline/definitions/per-turn-creates.test.ts`: `planTurnCreates`
    with a new item whose namesake exists and an embedder that never
    settles resolves after 30 seconds with the item created unflagged and
    one embed warning; two such items resolve together after one bound.
34. `git diff --stat main -- lib/pipeline/definitions/per-turn-creates.ts lib/pipeline/definitions/per-turn.ts lib/pipeline/definitions/per-turn-piggyback.ts lib/embedder-swap/app-deps.ts lib/boot/bootstrap.ts`
    prints nothing, and `reconcile.ts:6-7` no longer says "M7.5" or
    "parked".

**Scripts, prompts and canon.**

35. `pnpm typecheck` covers both scripts, and
    `grep -c leanClassifierListing` prints at least 1 for each of
    `scripts/classifier-eval/render.ts` and
    `scripts/classifier-parse-probe.ts`.
    `git diff --stat main -- lib/prompts/bundled` prints nothing.
    `git diff main -- lib/prompts/templateContextMap.ts` changes only
    the six `classifierContext` descriptions of Scope: in, and none of
    them still says "any status", "whatever its status", "whatever their
    status" or "Every thread on the branch".
36. The canon edits of Scope: in are in this PR, and `pnpm lint:docs`
    passes.

**Shared files.** Each holds if the other slice landed first.

37. Slice 7c.7: `periodic-classifier.ts`'s `blockedBy` keeps
    `chapter-summary-regen` (`:427-432`), and the test that pins the array
    keeps it (`periodic-classifier.test.ts:2291`); the summary type stays
    as 7c.7 built it.
38. Slice 7b.1: no `recordSummary` call sits at the empty-window return;
    the one call follows the fit; 7b.1's case that an empty window holds
    no summary passes, and its cases on a pass's positions read the
    fitted window.
39. Slice 7b.6: `deps` holds `embedDescriptions: classifierEmbedder(ctx.actionId)`
    beside `embedBreaker`, and its case that a configured embedder
    receives the run's action id passes: at
    `periodic-classifier.test.ts:1836-1839` the assertion checks the
    texts, a signal and `h.ctx.actionId`.
40. Slice 7c.8: `lib/ai/index.ts` keeps `promptEstimateOf` beside this
    slice's two names, and `lib/ai/window-check.test.ts` its `streamText`
    case beside this slice's structured ones.
41. Slice 7c.4: the variable-set case of `classifier-context.test.ts`
    (`:23-37` today) keeps 7c.4's form, the builder's keys equal to the
    periodic classifier's registry entry both ways, every key present,
    with its context built from a listing.
    `lib/prompts/templateContextMap.ts`'s `classifierContext` entries
    keep 7c.4's form (no `required`, its typed `category`) with this
    slice's six descriptions; `TEMPLATE_VARIABLES` is unchanged by this
    PR, and CI's zero-issue check on the bundled pack passes.

**The gate.**

42. Each mutation check above is recorded in the PR: the file copied
    aside, mutated, the named test run red, the file restored with `cp`,
    never `git stash`. Also red: `running` written before or during the
    fit (case 4); the planner given every happening (case 22's second
    half). The tier-order and staged-place mutations are cases 15 and
    16's.
43. `pnpm lint`, `pnpm format:check`, `pnpm typecheck`,
    `pnpm compiler:check`, `pnpm test:run`, `pnpm lint:docs` and
    `pnpm test:e2e` pass; the existing periodic-classifier specs pass
    unedited.

## Tests

- **Unit, `--project unit`.**
  - `lib/ai/window-check.test.ts`: the count's parity with the check.
  - `lib/pipeline/definitions/classifier-listing.test.ts` (new): the
    relevance set and the per-list baseline.
  - `lib/pipeline/definitions/classifier-budget.test.ts` (new): the
    budget, each stage, the pairs, the leaf peel, fresh maps, the log.
  - `lib/pipeline/definitions/classifier-context.test.ts`: rendering a
    listing.
  - `lib/pipeline/definitions/periodic-classifier.test.ts`: the order
    before `running`, the resolve failure, the narrowing, the watermark,
    the summary, the breaker in the pass.
  - `lib/pipeline/definitions/periodic-classifier-window.test.ts` (new):
    the pass through the orchestrator on `MockLanguageModelV4`, where
    the real pre-send check runs. The other pass suites mock
    `generateStructured` (`periodic-classifier.test.ts:82-85`), so the
    check never runs there.
  - `lib/classifier/reconcile.test.ts`: the bound, a cancel, the breaker.
  - `lib/pipeline/definitions/per-turn-creates.test.ts`: the item bound.
  - `lib/diagnostics/sinks/turn-capture-sink.test.ts`: only if this
    slice builds the type.
- **Fake timers** fake `setTimeout` and `clearTimeout` only, so the
  test database's promises still settle.
- **No E2E and no story.** The fit is `lib` logic, and the window figure
  reaches it through settings the existing harness already seeds; the
  existing periodic-classifier specs are the regression check on the
  live path.

## Open questions

- **The fit's cost on the JS thread.** Each probe render is a Liquid
  render and an encode of its user text, and each lands in the count
  cache (4,096 texts, 2,000,000 characters), where a large world's
  renders can push out the narrative's cached sections. Recommended:
  time the fit in case 25's fixture and on a seeded long story with a
  small window, record the figures in Implementation notes, and only
  if a fit passes about 100 ms on desktop, count probe renders without
  recording them and record the sent one.

## Implementation notes

_Populated at finish: notable deviations from the plan and resolved developer decisions._
