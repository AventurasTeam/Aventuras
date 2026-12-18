# Slice 7.12 — Provider embedding and the default-embedder card

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.1](./01-sdk-v7-abort-contract.md) (the embed
  call on AI SDK v7 and the one-signal rule, C5),
  [Slice 7.5](./05-local-embedder-health.md) (`InstalledModelInfo`, the
  resolver's local reasons, the ready-only filters on the card's local
  picker and the swap candidates, the removal mark, C7) and
  [Slice 7.7](./07-model-lists-capability-editors.md) (the Embedding
  models rows and the window popover this slice's two editors reuse).
  Through 7.7: [Slice 7.3](./03-settings-write-layer.md) (C2),
  [Slice 7.4](./04-app-settings-shell-session.md) (C3) and
  [Slice 7.15](./15-run-settings-leave-rule.md) (C4, which keeps a run's
  embedding paths on live settings).
- **Blocks:** [Slice 7.13](./13-onboarding-banners.md), whose Step 4
  probes through this slice's value form (C7).
- **Pairs with, no edge:** [Slice 7.16](./16-story-embedder-block.md).
  Both edit `components/story-settings/memory-panel.tsx` and its
  stories, this slice the swap picker's probe gate and 7.16 the block
  around it; the second to land rebases (C11).
- **Shares a file with Milestone 7b, unordered ([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).**
  `lib/pipeline/definitions/per-turn-retrieval.ts` with
  [Slice 7b.2](../../07b-diagnostics-hub-probe/slices/02-probe-capture-simulator.md), which captures
  the embedder resolve's failures for the probe. Whichever lands second
  keeps this, as an acceptance criterion: a probe failure the resolve
  returns is captured at stage `resolve` with reason `init`; a throw
  from the resolve at stage `resolve` with reason `unexpected`, then
  rethrown; a bound
  that expires before the pass is captured at the stage reached,
  `resolve` or `pre_read`, with reason `call`, never as a pass timeout;
  and a cancel during the probe writes no capture and ends the phase as
  aborted, not as an embedder failure ([its C5](../../07b-diagnostics-hub-probe/milestone.md#c5--the-probe-capture-and-the-simulator)). `components/wizard/finish.ts` is shared with
  [Slice 7b.3](../../07b-diagnostics-hub-probe/slices/03-change-prose.md), which cleans the term
  lists it stores, on different lines; the second to land rebases.
- **Shares a file with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  `lib/pipeline/definitions/per-turn-retrieval.ts` with
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md),
  which removes one comment there saying the Story Settings warning
  doesn't exist yet (`:255-258`). The second to land keeps the other's
  lines (the last paragraph of Acceptance criteria). Milestone 7c's
  [Slice 7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md)
  follows this slice and mounts its card unedited.

## Goal

Embedding through a provider is finished. Its native dimension is probed
before a default or a swap target is committed, and probed once at run
time instead of failing a turn. Matryoshka support, its dimensions and the
input window are the user's to set on the Providers tab. A large embed
splits by token budget, carries the provider's custom headers and the
run's action id, and hands the SDK one abort signal. App Settings ·
Memory's default-embedder card probes before it commits and reads
capabilities through the override merge, and Story Settings' swap picker
offers no re-index or relabel onto a provider target until that
target's probe has succeeded.

## Background

Provider embedding runs on one OpenAI-compatible transport,
`embedViaProvider` (`lib/ai/embedding.ts`), which Slice 7.1 moves to v7
and this slice rebuilds. Today it sends every text in one `embedMany`
call, sends no custom header, and receives `undefined` for the action id
(`lib/embedder/service.ts:58-65`). A provider model's native dimension is
a probed fact on `cachedModels[].capabilities.embeddingDim`; Matryoshka
support, its rungs and the input window are user assertions in
`capabilityOverrides` (C2). Canon makes the probe mandatory before a
selection lands, but the Memory card commits first and only logs a failed
probe (`components/compounds/embedder-default-card.tsx:140-174`), and
Story Settings' swap picker logs a failed probe and lets the later commit
throw (`components/story-settings/memory-panel.tsx:204-225`). The
wizard's helpers still carry a fabricated `[512, 1024, 2048]` ladder
(`components/wizard/memory-cost-logic.ts:14`).

## Required reading

- [`retrieval.md → Matryoshka effective dim`](../../../../memory/retrieval.md#matryoshka-effective-dim)
  whole:
  [`Capability flags — provider-side`](../../../../memory/retrieval.md#capability-flags--provider-side),
  [`Truncation contract`](../../../../memory/retrieval.md#truncation-contract),
  [`Defaults — platform-aware suggestion`](../../../../memory/retrieval.md#defaults--platform-aware-suggestion)
  and [`Edge cases`](../../../../memory/retrieval.md#edge-cases); and
  [`Model swap UX`](../../../../memory/retrieval.md#model-swap-ux)
- [`model-management.md → Config resolution and missing-files health pre-flight`](../../../../memory/model-management.md#config-resolution-and-missing-files-health-pre-flight)
  (the live wrapper `resolveStoryEmbedder` calls),
  [`Test button`](../../../../memory/model-management.md#test-button),
  [`Embed failure is blocking`](../../../../memory/model-management.md#embed-failure-is-blocking)
  and
  [`Embedder config — where it lives in Settings`](../../../../memory/model-management.md#embedder-config--where-it-lives-in-settings)
- [`app-settings.md → Provider list`](../../../../ui/screens/app-settings/app-settings.md#provider-list)
  (the `Embedding batch limit` bullet),
  [`Models — split by capability`](../../../../ui/screens/app-settings/app-settings.md#models--split-by-capability)
  (the Matryoshka editor),
  [`Context window`](../../../../ui/screens/app-settings/app-settings.md#context-window)
  and [`Memory`](../../../../ui/screens/app-settings/app-settings.md#memory)
  (the embedder default, a backend toggle and one model picker grouped
  by provider, and the effective-dim default)
- [`story-settings.md → Embedder`](../../../../ui/screens/story-settings/story-settings.md#embedder):
  the effective-dim row's swap rule and `Switch embedder`'s `SwapDialog`
  (the rest of the block is 7.16's)
- [`wizard.md → Memory cost — Matryoshka effective dim`](../../../../ui/screens/wizard/wizard.md#memory-cost--matryoshka-effective-dim)
  and
  [`Validation gate on Finish`](../../../../ui/screens/wizard/wizard.md#validation-gate-on-finish)
- [`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage):
  `embedBatchTokenLimit`, `cachedModels[].capabilities` and
  `capabilityOverrides`
- [`observability.md → actionId threading`](../../../../observability.md#actionid-threading)
  and [`Header redaction`](../../../../observability.md#header-redaction)
- [`save-sessions.md → Session semantics`](../../../../ui/patterns/save-sessions.md#session-semantics)
  and [`Invalid draft`](../../../../ui/patterns/save-sessions.md#invalid-draft),
  for the batch-limit field;
  [`overlays.md → Popover — API surface`](../../../../ui/patterns/overlays.md#popover--api-surface)
- [`code-conventions.md → Module structure`](../../../../code-conventions.md#module-structure)
  (`lib/pipeline` takes no value import of `lib/actions`) and
  [`Action layer`](../../../../code-conventions.md#action-layer)
- [`testing.md → Coverage`](../../../../testing.md#coverage-thorough-not-exhaustive),
  [`Embedder in E2E`](../../../../testing.md#embedder-in-e2e) and
  [`Mock LLM`](../../../../testing.md#mock-llm)
- The milestone's contracts it uses:
  [C2](../milestone.md#c2--settings-writes) (the override writers and
  merge, removal, the guarded dimension writer and its landed or
  endpoint-changed result, the one normalizer, a custom id added under
  Embedding with its `embedding` override, `registerProviderSecrets`),
  [C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session)
  (the Providers session, discard by provider id with every section on
  a card keyed to its provider, refresh waiting for a save, Memory as
  an instant tab),
  [C5](../milestone.md#c5--model-settings-on-the-wire) (one abort signal)
  and [C7](../milestone.md#c7--embedder-state-removal-and-the-probe),
  whose probe this slice provides (the value form, probe before commit,
  one probe per endpoint, onboarding's dimension, an embed refused during
  a remove); and
  [C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  (embedding calls stay on live settings),
  [C10](../milestone.md#c10--provider-defaults) (a probe never sets
  `cachedAt`), [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips). Rulings R9, R10, R17, R21
  and R24 under [Open questions](../milestone.md#open-questions), and the
  Provider embedding and No key in the call log bullets of the
  [Definition of done](../milestone.md#definition-of-done)
- Lessons:
  [Hermes lacks some recent builtins](../../../lessons-learned/hermes-missing-builtins.md#hermes-lacks-some-recent-builtins)
  and
  [A JSON value that crosses a scalar subquery needs `json()`](../../../lessons-learned/sqlite-json-subtype-lost-across-subquery.md#a-json-value-that-crosses-a-scalar-subquery-needs-json)

## Scope: in

The slice starts once 7.1, 7.5 and 7.7 have merged. R10's input-window
chip and R17's run-time probe also wait for the canon batch (C12); by
then it has landed.

### The Matryoshka helpers, shared

`dimLadder`, `disclosureVisible`, `validateCustomDim`,
`clampEffectiveDim`, `suggestedDim`, `storagePreviewBytes` and their
constants move from `components/wizard/memory-cost-logic.ts` to
`lib/embedder/matryoshka.ts`, exported through `lib/embedder/index.ts`,
with their test file. The wizard, the Memory card and the Providers
editor all import them from there. Each changes to canon's rule
([`retrieval.md → Capability flags — provider-side`](../../../../memory/retrieval.md#capability-flags--provider-side)):

- `FALLBACK_LADDER` goes. `dimLadder(capabilities)` returns the sorted,
  unique positive integers of the merged `matryoshkaDims`, strictly
  below `embeddingDim` when it is known, and `[]` when there are none.
- `disclosureVisible` takes the four conditions: backend `provider`,
  `matryoshkaSupported === true`, `embeddingDim` known, and a non-empty
  ladder. Today it checks the first two (`memory-cost-logic.ts:17-22`).
- `validateCustomDim(raw, nativeDim)` requires a known native dimension
  and accepts `1 ≤ N < nativeDim`. Today an unknown ceiling accepts
  anything and `N = nativeDim` passes (`:51-61`).
- `clampEffectiveDim` maps `null`, an unknown native dimension and
  `≥ nativeDim` to `null`. Today an unknown native leaves the value and
  `= nativeDim` survives (`:71-77`).
- New, for the Providers editor: a rung parser (comma- or
  whitespace-separated positive integers, deduplicated and sorted, with
  the at-least-one rule and the `< embeddingDim` rule when the dimension
  is known), and a pure plan of the override writes each footer action
  makes (below).

### The wizard's Memory cost

- `MemoryCostDisclosure`
  (`components/wizard/memory-cost-disclosure.tsx`) pre-selects
  `default_story_settings.effectiveDim` when it is valid for the model
  (`1 ≤ d < nativeDim`), and the platform suggestion only otherwise.
  Today it seeds the suggestion alone (`:96-102`). The native row reads
  `<nativeDim> dim (native)`.
- Its radio list moves into a presentational picker that takes the
  capabilities, a value, the suggestion and an `onChange`, so the
  Memory card's effective-dim row renders the same control. Its
  `commitCustomOn` says when a typed `Custom…` dim reaches `onChange`:
  the wizard takes every valid keystroke, while the card, which writes
  each one, takes it once the field blurs, so a draft that ends invalid
  writes nothing. Its `modelKey` names the model the dim is for: a
  change starts the picker afresh, so a draft typed for one model never
  carries to the next. The
  wizard's store writes, its touched flag and the custom draft's invalid
  flag stay in the disclosure.
- `finish.ts:212-235` clamps through `disclosureVisible`: the committed
  `effectiveDim` is `null` whenever the disclosure wouldn't show, the
  native dimension is unknown, or the value is `≥ nativeDim`.
- **`buildStorySettings` overrides `effectiveDim` unconditionally.** It
  spreads the whole stored default template, `effectiveDim` included
  (`lib/db/stories/story-settings-defaults.ts:100`), and overrides the
  key only when its argument is non-null (`:116`). Once this slice
  stores a default `effectiveDim`, a wizard story whose pick resolves to
  native (`finish.ts` commits `null`) would keep the default's
  dimension; so would a value the clamp above turns to `null` because
  it is no longer below native; and Story Settings' repair path
  (`lib/actions/stories/reset-settings.ts:93-110`) would rebuild a story
  whose own vectors are native at the template's dimension. The
  override becomes `effectiveDim: effectiveDim ?? undefined`, so the
  existing prune (`:118-122`) drops the key, and the comment above the
  embedder fields (`:109-111`) names it beside the two ids it already
  names.

### The probe

- **The value form (C7).** A new function in
  `lib/actions/settings/embedder.ts`, exported through `lib/actions`,
  takes a provider value, a model id and an optional signal, and
  returns the same result as today's probe: ok with the dimension, or a
  typed `init` or `call` failure. The provider value may never have been
  stored. It writes nothing, to SQLite or to a store. It probes native
  and untruncated (`dim: null`, `truncation: null`) through the embed
  path below, so that path's `registerProviderSecrets` call covers it,
  a key typed in onboarding included. A dimension that isn't a positive
  integer is a failure, not a result. The plan names it; 7.13 consumes it
  as C7's value form, and stores what it returns by putting the dimension
  in the cached models of the provider value its exit inserts (C7).
- **The stored forms stay** (C7), with their signatures, and delegate to
  the value form with the stored provider:
  - `probeProviderEmbeddingDim` (`embedder.ts:41-67`) records the
    dimension through C2's guarded dimension writer
    (`recordProviderEmbeddingDim` as 7.3 leaves it), passing the
    endpoint of the provider value it probed with. The writer reports
    whether it landed or found the endpoint changed (C2). On
    endpoint-changed the probe returns a typed `endpoint-changed`
    failure, never ok: a silent refusal would read as success to
    everything above it. The writer reports a refresh or a
    `Clear model cache` landing between its write and its read-back the
    same way, so the kind's copy covers any concurrent change: "The
    provider changed while this ran. Try again." (planning, IC4). The
    writer still throws on a
    provider the store no longer holds (C7); the probe catches that and
    returns a typed `init` failure saying the provider was removed, so
    the card, the `🪆` editor and the swap picker each get a result to
    show, never a rejection. The record never sets `cachedAt` (C10): a
    probe on a provider with no fetched list doesn't make it count as
    fetched.
  - `ensureProviderEmbeddingDim` (`:69-89`) reads the cached dimension
    through `resolveModelCapabilities`, and keys its in-flight dedupe by
    provider id, model id and the endpoint normalized by C2's one
    normalizer (C7, one probe per endpoint). Today the key is
    `providerId:modelId` (`:80`): a pick made right after an endpoint
    save would join the old endpoint's probe and take its dimension.
- **Probe, then commit** (C7). A new action in the same file takes a
  provider id and a model id, runs `ensureProviderEmbeddingDim`, and
  calls `setEmbedderDefaults` only on an ok result, which by then means
  the dimension is stored: it was cached, or the guarded write landed.
  It returns ok or the typed failure, and on failure writes nothing. The
  card commits every provider pick through it.
- **The effective-dim default.** `setEmbedderDefaults` (`:17-39`)
  removes `default_story_settings.effectiveDim` when the stored backend,
  provider id or model id changes; a write of the same three keeps it.
  `json_patch` deletes a key whose patch value is `null`
  (`lib/actions/settings/json-write.ts:17-19`).
  - **The statement is exported.** Its statement moves out of the action
    (built inline today, `:21-33`) into `setEmbedderDefaultsOps`, which
    takes the action's input and a database and returns the statement
    without running it, exported through `lib/actions` beside 7.3's
    `addProviderOps`. The drop is inside
    the statement: it compares the row's stored backend, provider id
    and model id with the input in SQL, where an `UPDATE`'s `SET` reads
    the row as it was. `setEmbedderDefaults` runs it and rehydrates.
    7.13's exit composes the same builder into its one transaction, so
    onboarding keeps the rule without an action around it.
  - A new immediate writer sets the key to a positive integer or
    removes it, validates before building SQL, and rehydrates, as every
    C2 write does.
- **R17: probed once at run time.** `resolveStoryEmbedder`
  (`lib/pipeline/definitions/blocking-embed.ts:16-32`) fails the run
  when an untruncated provider config has no known dimension. 7.5 has
  already made it async, awaiting `resolveEmbedderConfigLive`, so its
  two callers await it.
  - **The seam: one boot-wired function.** `lib/pipeline` takes no
    value import of the `lib/actions` barrel (`eslint.config.js:225-240`,
    a require cycle), so `resolveStoryEmbedder` can't call the value
    form or the writer itself. `lib/pipeline/definitions/` gains a
    run-time probe slot, configured at boot as
    `configureClassifierEmbedder` is
    (`lib/pipeline/definitions/description-embedder.ts`, wired at
    `lib/boot/bootstrap.ts:150`). Its function lives in
    `lib/actions/settings/embedder.ts`: it takes a provider value, a
    model id and a signal, probes once through the value form, records
    an ok result through C2's guarded writer, and returns the probe's
    result. A record that reports endpoint-changed, or throws because
    the provider was deleted meanwhile, is logged there and the probe's
    ok result still returns. Until boot wires it, the slot returns an
    `init` failure, so a run fails as it does today.
  - In that case `resolveStoryEmbedder` calls the slot once, with the
    provider value the run's embeds use, which is the live store's (C4
    keeps a run's embedding paths on live settings), under a signal
    bounded as the run's embed is: the phase's signal and
    `EMBED_TIMEOUT_MS` through `boundedSignal`, which today the callers
    compose only after resolving (`per-turn-retrieval.ts:82`,
    `close-happenings.ts:191`).
  - On ok it returns the config with `dim` set to the probed dimension,
    not the unprobed `null` (`resolve-config.ts:68-69`). `embedTexts`
    skips its dimension check for a `null` dim (`service.ts:113-116`); with
    the probed one set, an endpoint changed during the probe that now
    serves another dimension fails the embed as `EmbedderCallError`
    instead of reaching vec0 at the wrong width.
  - On a failed probe it fails the run with the same
    `embedderInitFailure`, its detail carrying the probe's message, and
    probes no second time.
  - It leaves a truncating story whose native dimension is unknown
    alone, since it already reads at `effectiveDim` (`embedderReadDim`,
    `lib/embedder/resolve-config.ts:31-36`).

  The callers, per-turn retrieval
  (`lib/pipeline/definitions/per-turn-retrieval.ts:40`) and the close's
  range embed (`lib/pipeline/definitions/close-agent/close-happenings.ts:49-66`),
  pass that signal in.

### The provider embed path

In `lib/ai/embedding.ts` and `lib/embedder/service.ts`, per
[`model-management.md → Embed failure is blocking`](../../../../memory/model-management.md#embed-failure-is-blocking):

- **Packing.** `embedViaProvider` packs texts greedily, in input order,
  into chunks bounded by the provider's `embedBatchTokenLimit` (unset:
  `DEFAULT_EMBED_BATCH_TOKEN_LIMIT = 64_000`) estimated tokens, counted
  with `countTokens` imported from `lib/tokens`, and by
  `MAX_EMBED_BATCH_ROWS = 96` texts. A text over the token limit goes
  alone. A call of one text counts nothing. At most
  `MAX_PARALLEL_EMBED_BATCHES = 2` chunks are in flight, each one
  `embedMany` with `maxParallelCalls: 1`. Vectors come back in input
  order, and the mismatched-dimension check runs across all chunks
  (`embedding.ts:97-101`).
- **Failure.** The first failing chunk aborts its sibling and the call
  rejects with that chunk's error, classified as today (auth as
  `EmbedderInitError`, anything else `EmbedderCallError`,
  `:87-95`). The caller's all-or-nothing commit is unchanged.
- **One signal per SDK call (C5).** Each chunk's `embedMany` gets one
  signal, composed by hand from the caller's signal and the batch's
  sibling-abort controller, as `boundedSignal` composes
  (`lib/abort.ts`). Never `AbortSignal.any`: C5's rule is that the app
  composes its own, and 7.1's native shim exists for the SDK's calls.
- **Custom headers (C7).** `buildEmbeddingModel` (`embedding.ts:24-49`)
  sends the provider's `customHeaders` on every embed and probe call.
- **Redaction (C2).** Before its first request `embedViaProvider` calls
  `registerProviderSecrets` (`lib/diagnostics`) with the provider value
  it was handed. That covers a key typed in onboarding and probed before
  it is stored, and a key a run keeps sending after the user replaced it.
- **Local embeds keep their errors (C7, R21).** While 7.5's removal mark
  is set, the local runtime refuses an embed with `EmbedderInitError`.
  The reworked `embedTexts` passes it up as it is, so `testEmbedder`
  reports an `init` failure and every other caller meets the error it
  meets today for a failed init.
- **The action id.** `embedRaw` passes the action id it is handed, where
  it passes `undefined` today (`service.ts:58-65`). `embedTexts` and
  `embedRowsToVecOps` take it; whether their positional tails become an
  options object is the plan's call. `composeRetrievalEmbedDeps`
  (`lib/embedder-swap/app-deps.ts:387-408`) takes it beside the config
  and threads it into both its embed functions. Per-turn retrieval
  (`per-turn-retrieval.ts:108`) passes `ctx.actionId`, and the close's
  range embed (`close-happenings.ts:59`) passes `phase.actionId`. R17's
  run-time probe runs inside a run: it carries the run's action id on
  its embed call and its warns. The drain, the swap engine,
  `Test embedder` and the stored and UI probes run outside a run and
  pass none: unattributed by construction
  ([`observability.md → actionId threading`](../../../../observability.md#actionid-threading)).

### The swap rule

Per [`retrieval.md → Edge cases`](../../../../memory/retrieval.md#edge-cases),
bulk re-index and cross-model swap:

- `resolveStorySwapConfig` (`app-deps.ts:292-329`) spreads the story's
  settings, so `effectiveDim` survives every swap. On a cross-model
  target, a model id other than the story's or a backend switch, it
  resolves `effectiveDim` to `null` when the target is local, isn't
  Matryoshka (`matryoshkaSupported !== true` through C2's merge), or has
  a known native dimension `≤ effectiveDim`. A target naming the story's
  own model keeps it (a re-index, the run's own config, the drain)
  unless that model's known native dimension is now `≤ effectiveDim`,
  which resolves it to `null` too: the native comparison applies to
  every target (planning, D2).
- `setEmbeddingTargetOp` (`lib/db/stories/settings-ops.ts`) removes
  `effectiveDim` on a local target, as today, and on a provider target
  when its caller asks: Phase 2 (`lib/embedder-swap/engine.ts`) asks
  when the flip's target config has `truncation === null`. Relabel
  keeps it on a provider target: canon has relabel assert the dimension
  unchanged, and its read guard already refuses a change of read
  dimension.

### App Settings · Memory: the default-embedder card

`components/compounds/embedder-default-card.tsx`, on the Memory tab,
which commits through its own actions (C3). Its shape is canon's, a
backend toggle and one model picker
([`app-settings.md → Memory`](../../../../ui/screens/app-settings/app-settings.md#memory)),
as the developer ruled at the final audit:

- **One picker, grouped by provider.** On the `provider` backend the
  provider picker and the model picker (`:297-326`) become one picker:
  `Select` with each option's `group` set to its provider's display
  name (`components/ui/select.tsx:449-455`). An option's value names
  the provider and the model both, since two providers can list one
  id. Its label is the model id.
- **Which providers.** Only those that can embed:
  `providerTypeSupportsEmbedding` and an endpoint
  (`lib/embedder/provider-support.ts`). Today the provider picker lists
  every provider (`:115-118`).
- **Which models.** Each provider's models whose `embedding` resolves
  true through `resolveModelCapabilities`, over cached models and custom
  ids. An override of `false` hides a detected model; a custom id marked
  `embedding` shows. Today the card reads `cachedModels` raw
  (`:121-127`). The free-text model id field (`:328-344`) goes: canon's
  picker is the selection, and an unlisted model is added under
  Embedding models on its Providers card (7.7), which C2 writes as a
  custom id with its `embedding` override in one write, so it resolves
  `embedding` true and the picker lists it.
- **The backend toggle writes nothing by itself.** It switches which
  list the picker shows; the default changes on a pick, local at once
  and provider after its probe, so a failed probe leaves the previous
  default working. Today a switch commits at once, local with its first
  install and provider with no model (`:176-186`). See Open questions.
- **Probe before commit (C7).** A provider pick runs the probe-then-commit
  action. While it runs the card shows a probing line and the toggle
  and the picker are disabled. On failure the typed error shows inline,
  with the kind's copy and the technical detail as the Test row shows
  them; the stored default stays as it was, and the pick stays shown so
  the user can retry. Today the card commits, then probes, and only
  logs a failure (`:140-174`).
- **Local.** The local picker's ready-only filter, its labels and local
  `Test embedder` on the install's config are 7.5's and in place before
  this slice starts (C7). This slice leaves the local side as 7.5 left
  it.
- **The effective-dim default row.** Shown while the stored backend and
  the toggle are both `provider` and `disclosureVisible` holds for the
  stored model's merged capabilities. It renders the shared picker bound to
  `default_story_settings.effectiveDim` through the new writer. With
  nothing stored it shows the platform suggestion selected, since the
  wizard falls back to the same suggestion and the two mean one thing,
  and it writes only when the user picks. A stored value the current
  model makes invalid shows what the wizard pre-selects, the suggestion
  once `clampEffectiveDim` drops it: native on desktop, the suggestion
  on a phone. The stored value stays stored.
- A pick on the other backend or of another model clears the stored
  effective dim, through `setEmbedderDefaults` (above).

### App Settings · Providers: the embedder's editors

On 7.7's Embedding models rows, listed and custom alike, which render
only on OpenAI-compatible cards (R9), the `🪆` badge and the
input-window chip sit inline on
[7.7's single-line row](./07-model-lists-capability-editors.md#developer-decisions),
whose native list scrolls by a uniform measured row height:

- **`🪆` badge and the Matryoshka editor.** The badge shows canon's
  tooltip states (detected, set by you, click to configure, disabled by
  you) and its warning when every user rung is `≥` the probed native
  dimension. It opens 7.7's popover, a Sheet at phone width, which
  commits on its own through C2's capability override writers and never
  dirties the Providers session. Inside, per
  [`app-settings.md → Models — split by capability`](../../../../ui/screens/app-settings/app-settings.md#models--split-by-capability):
  - The native dim row: `Native dim: <N> (probed)`, or `not probed` with
    `Probe now` (`probeProviderEmbeddingDim`). A success re-validates
    the draft. A failure shows inline and keeps the draft. `Probe now`
    is disabled with `Save provider changes before probing` while the
    card's key, endpoint or custom headers are dirty, the read that
    disables the card's refresh (C3): the probe sends the stored values.
  - The enable switch and its disclaimer; the Supported dimensions input,
    seeded from the merged rungs and validated by the shared parser;
    `Save` disabled while invalid or unchanged.
  - The footer, from the pure plan: off and `Save` writes
    `matryoshkaSupported: false` and removes the user's rungs when
    detection says on, or removes both keys when it doesn't;
    `Reset to detected` (detected Matryoshka metadata exists) or `Clear`
    (none does) removes both keys. Empty per-model objects are pruned by C2's
    writer.
  - Reopened after a probe, the input flags the rungs now `≥` native.
- **The input-window chip (R10).** The user's `maxInputTokens`, marked
  as set by you, or an unset state that doesn't show the 8,192
  assumption as the endpoint's figure (retrieval.md: an `assumed` window
  must not render as the endpoint's answer). It opens 7.7's popover with
  a positive-integer input and `Clear`, writing
  `capabilityOverrides[modelId].maxInputTokens` through C2's override
  writer, committing on its own. The composer's counter needs no change:
  `useEmbedInputPressure` already reads the merged capabilities
  (`hooks/use-embed-input-pressure.ts:84-90`).
- **`Embedding batch limit`.** The collapsed disclosure on
  embedding-capable cards, per
  [`app-settings.md → Provider list`](../../../../ui/screens/app-settings/app-settings.md#provider-list):
  the summary shows the figure when set; one positive-integer input,
  placeholder `64,000 (default)`, with canon's helper text. It is in the
  Providers session (C3): its dirty state, an invalid reason for zero, a
  negative or a fraction, and on Save a patch-provider operation that
  sets `embedBatchTokenLimit` or removes it (C2). Discard restores the
  stored value. It registers under its card's provider id, whether the
  plan makes it a field of the card's section or a section of its own
  (7.4 leaves both open): every section on a card is keyed to its
  provider (C3), so the session's discard by provider id, which 7.14's
  deletion calls for the card it removes, takes the limit's draft with
  the card and leaves no draft naming a provider that's gone.

### Story Settings · Memory: the swap picker's probe gate

Per
[`retrieval.md → Capability flags — provider-side`](../../../../memory/retrieval.md#capability-flags--provider-side)
(the probe is mandatory before a swap target lands) and C7. In
`components/story-settings/memory-panel.tsx` and
`components/embedder/swap-dialog.tsx`:

- Picking a provider target in `SwapDialog`, or the dialog seating one
  on open, runs `ensureProviderEmbeddingDim`; a cached dimension returns
  at once. While it runs, the options pane shows a probing line and
  `Re-index this story` and `Relabel` are disabled. On failure the
  typed error shows inline, as the card shows it, and both stay
  disabled until another pick, the same target picked again included,
  reruns the probe. `Keep` isn't gated. A result applies only to the
  target it was started for, so a pick changed mid-probe never enables
  the new target on the old one's dimension.
- The probe state reaches `SwapDialog` as a prop. `MemoryPanel` gains an
  injectable probe, as it takes `listInstalled` and the card takes
  `runTest`, so a story can hold or fail it.
- Today a failure is logged (`memory-panel.tsx:204-225`) and the later
  commit throws a bare `Error` into a toast.

### With Slice 7.16

7.16 rebuilds the rest of the Memory panel's embedder block in the same
file and its stories, with no edge between the two. If 7.16 has landed,
the probe gate goes onto its panel and its plays still pass; if not, 7.16
rebases onto the gate.

### Canon and comments

The PR makes these edits (C12):

- [`model-management.md → Test button`](../../../../memory/model-management.md#test-button):
  the provider embedder's `Test embedder` sits on App Settings · Memory's
  card, as
  [`app-settings.md → Memory`](../../../../ui/screens/app-settings/app-settings.md#memory)
  has it, not on its Providers list.
- [`model-management.md → Embedder config — where it lives in Settings`](../../../../memory/model-management.md#embedder-config--where-it-lives-in-settings)
  and its Open items: App Settings · Memory's provider selection is one
  picker grouped by provider, not a provider dropdown and a model
  dropdown (planning, IC15).
- [`retrieval.md → Edge cases`](../../../../memory/retrieval.md#edge-cases)
  and the effective-dim row in
  [`story-settings.md → Embedder`](../../../../ui/screens/story-settings/story-settings.md#embedder):
  a same-model re-index keeps the stored `effectiveDim` unless the
  model's known native dimension is now `≤` it, which drops it to
  native (planning, D2).
- [`testing.md → Mock LLM`](../../../../testing.md#mock-llm): the
  harness's opt-in `/embeddings` route (planning, D1).
- [`app-settings.md → Models — split by capability`](../../../../ui/screens/app-settings/app-settings.md#models--split-by-capability):
  `Probe now` is disabled while the card has unsaved endpoint, API-key
  or custom-header edits, as milestone C3's refresh read has it
  (planning).
- Code comments: `lib/db/stories/settings-ops.ts:153-156` ("dim
  selection is wizard-only until M7"); `blocking-embed.ts:10` and
  `:27-28`, which say an unprobed provider fails the run; the
  `embedViaProvider` docblock and its `maxParallelCalls` comment
  (`embedding.ts:51-59,76-77`); and, found at planning, the probe
  dedupe comment in `lib/actions/settings/providers.ts` (the key it
  names), the locked-dim comment in `storySwapResolveInput`
  (`lib/embedder-swap/app-deps.ts`) and the "(M7)" pointer on
  `embeddingSlot` in `components/app-settings/model-row.tsx`.

The `maxInputTokens` notes that said what "M7.1 writes", in
`retrieval.md` and `data-model.md`, were already gone at planning: the
canon batch removed them.

## Scope: out

- Embedding on native provider types: parked (R9). Their cards'
  `Embedding models · none`: [Slice 7.7](./07-model-lists-capability-editors.md).
- Assigning a tokenizer to a provider embedder: parked (R10).
- The model lists, their rows, the window chip's popover component,
  favourites, and `+ Add custom model id` under Embedding models, which
  calls C2's custom-id-with-override write:
  [Slice 7.7](./07-model-lists-capability-editors.md). This slice adds
  two controls to its embedding rows.
- The override and removal writers, the merge, the guarded dimension
  writer and its result, the normalizer, the schema's `customHeaders`,
  `embedBatchTokenLimit` and `capabilityOverrides`, the known-secret
  set behind `registerProviderSecrets`, `addProviderOps`, and `cachedAt`
  with C10's fetched-list predicate:
  [Slice 7.3](./03-settings-write-layer.md).
- The Providers session, its discard by provider id, and the card's
  key, endpoint and header fields:
  [Slice 7.4](./04-app-settings-shell-session.md). Provider deletion,
  which calls that discard: [Slice 7.14](./14-story-overrides-fix-actions.md).
- A run's settings snapshot, which a run's embedding paths don't read
  (C4): [Slice 7.15](./15-run-settings-leave-rule.md).
- `InstalledModelInfo`, the resolver's local reasons, shared installed
  state, removal with its in-use refusal and removal mark (R21), the
  ready-only filters on the card's local picker and on the swap
  candidates, the card's local labels and local `Test embedder`, the
  Embedding models rows' `Set as default` going (R24), the pending-swap
  card's pre-flight and `lastErrorByStory`, `cancelStorySwap`'s guard
  and the swap-resume dialog: [Slice 7.5](./05-local-embedder-health.md),
  landed before this slice starts.
- Story Settings · Memory's embedder block: its view-model, the
  story-embedder health helper and its pairing with 7.8, the banner
  rules, the action states, the re-index label, the swap candidates'
  labels and the execution-provider line:
  [Slice 7.16](./16-story-embedder-block.md).
- The execution-provider picker, Hugging Face and file import, and the
  cross-story staleness aggregate:
  [Slice 7.8](./08-local-embedder-install.md).
- Onboarding's Path B and its one-transaction exit, which composes
  `setEmbedderDefaultsOps` and stores the probed dimension in the cached
  models of the provider value it inserts (C7), that provider carrying
  `cachedAt` (C10): [Slice 7.13](./13-onboarding-banners.md).
- Story Defaults' Memory mirror, the rest of App Settings · Memory and
  its `Lore creates per chapter` limit: Milestone 7c.
- Story Settings' Probe section, the HTTP-call cap and eviction, and the
  action id on the classifier's description embeds
  (`embedClassifierDescriptions`, `lib/embedder-swap/app-deps.ts:416-425`,
  reached through `classifierEmbedder()` from three pipeline sites):
  Milestone 7b.
- A per-story execution-provider override: parked, as canon has it.

## Acceptance criteria

Every expectation below is a literal value, not one derived from the
constant under test.

**The Matryoshka helpers.** `lib/embedder/matryoshka.test.ts`, moved from
`components/wizard/memory-cost-logic.test.ts`:

- `dimLadder`: no rungs gives `[]`; rungs `[1024, 256, 1024, 3072]` with
  `embeddingDim: 3072` give `[256, 1024]`, and with no `embeddingDim`
  give `[256, 1024, 3072]`.
- `disclosureVisible` is true for backend `provider`,
  `matryoshkaSupported: true`, `embeddingDim: 1536` and rungs `[512]`,
  and false with each removed in turn: backend `local`,
  `matryoshkaSupported` absent, `embeddingDim` absent, rungs `[1536]`
  only.
- `validateCustomDim`: `'1535'` with native 1536 accepted; `'1536'`,
  `'0'`, `'12.5'` and `''` rejected; `'512'` with no native rejected.
- `clampEffectiveDim`: `(512, 1536)` gives 512; `(1536, 1536)`,
  `(2048, 1536)`, `(512, undefined)` and `(null, 1536)` give `null`.
- The rung parser: `'1024, 256  512,512'` gives `[256, 512, 1024]`;
  `'256, abc'` is invalid; an empty input is invalid when enabling;
  `'512, 1536'` is invalid with native 1536, naming it, and valid with
  native unknown.
- The footer plan: off over detected-on writes
  `matryoshkaSupported: false` and removes `matryoshkaDims`; off with
  nothing detected removes both; `Reset to detected` and `Clear` remove
  both; on with `[256, 512]` writes both.

**The wizard.**

- `components/wizard/memory-cost-disclosure.stories.tsx`, plays, on a
  model with native 1536 and rungs `[512, 1024]`: an app default of 512
  is selected at load on the desktop tier, and on the phone tier an app
  default of 256 on rungs `[256, 512, 1024]`, below the phone floor so
  no suggestion picks it; an app
  default of 1536 falls back to the platform suggestion; the native row
  reads `1536 dim (native)`; `Custom…` with 1536 shows the too-large
  error. With no `embeddingDim` the disclosure isn't rendered.
- `components/wizard/finish.test.ts`: a working state at 512 commits 512
  on that model, and `null` when the default model's dimension is
  unprobed, when native is 512, and when the default backend is local.
- With a stored default `effectiveDim` of 512,
  `buildStorySettings(mode, app, null)` yields no `effectiveDim` key
  (`lib/db/stories/story-settings-defaults.test.ts`); the wizard's
  native pick, and a pick the clamp turns to `null`, yield a story with
  none (`finish.test.ts`); and the repair path keeps a story's own
  dimension, none for a story on native vectors, over that template
  (`lib/actions/stories/reset-settings.test.ts`). Putting the
  conditional spread back turns each red (mutation check).

**The probe and the default writers.** `lib/actions/settings/embedder.test.ts`,
on the test DB:

- The value form, handed a provider that isn't in the stored settings,
  returns the stub's dimension; the `app_settings` row read from the DB
  and the store are unchanged. A stub answering dimension 0 returns a
  typed failure.
- `probeProviderEmbeddingDim` stores the dimension on the stored
  provider. When the stub changes the stored endpoint while it runs,
  no dimension is stored and the probe returns an `endpoint-changed`
  failure, not ok.
  When the stub removes the provider from the store while it runs, the
  probe resolves to an `init` failure and doesn't reject.
- A probe on a provider with no cached models stores the one entry with
  its dimension, and the provider's `cachedAt` is still unset, read
  back from the DB (C10).
- `ensureProviderEmbeddingDim`: a cached dimension returns without
  calling the stub; two concurrent calls for one model probe once; a
  call made after the endpoint changed doesn't join the pending probe
  (the stub runs twice), while one made after it changed from
  `http://x/v1` to `http://x/v1/` joins it (the stub runs once).
- Probe, then commit: a failing probe leaves `embedding_model_id`,
  `embedding_provider_id` and the stored backend as they were, and so
  does a probe whose record finds the endpoint changed; a succeeding
  one writes them and the dimension.
- `setEmbedderDefaultsOps`, its statement run on its own through
  `runInTransaction` with no action around it: with `effectiveDim: 512`
  stored, another model id removes the key, a backend switch removes it,
  and the same backend, provider and model keep it. `setEmbedderDefaults`
  gives the same three results and rehydrates. The new writer stores
  512, and its `null` leaves no `effectiveDim` key (not a `null` value).
- The run-time probe function, on the test DB with the probe stubbed:
  an ok probe stores its dimension through the guarded writer and
  returns it; with the stub changing the stored endpoint while it runs,
  and again with the stub removing the provider, it still returns the
  probed dimension, stores none, and logs the refusal or the failure.

**R17.** A new `lib/pipeline/definitions/blocking-embed.test.ts`, with a
stub configured into the run-time probe slot:

- A story on an untruncated provider model with no cached dimension
  calls the slot once, with the live store's provider value and the
  story's model id, and resolves at the probed dimension, its returned
  `config.dim` set to that dimension, not `null`.
- A failing probe returns the init failure whose detail holds the
  probe's message, after one call.
- With the slot left unconfigured, the same story returns an init
  failure.
- A truncating story with an unknown native dimension, and a story with
  a cached dimension, don't call the slot.
- `pnpm lint` passes: no file under `lib/pipeline` takes a value import
  of `@/lib/actions` for the probe.

**The embed path.** `lib/ai/embedding.test.ts`, through the capture fetch
with a stubbed network and `countTokens` mocked:

- 200 texts counted at 900 tokens each, with no limit set, go out as
  three requests of 71, 71 and 58 texts; with an
  `embedBatchTokenLimit` of 8,192 on the provider value, as 23 requests,
  the last of 2 texts.
- 200 texts counted at 10 tokens each go out as 96, 96 and 8.
- A text counted at 70,000 among short ones goes out alone.
- A call of one text calls `countTokens` zero times.
- Each stubbed vector encodes its input's index, and with the chunks
  answering out of order the result's vector `i` is input `i`'s.
- With every response held, two requests are in flight and never three.
- A chunk answering 500 aborts its in-flight sibling and the call
  rejects with `EmbedderCallError`; a 401 rejects with
  `EmbedderInitError`. Two chunks answering different dimensions reject.
- With `AbortSignal.any` stubbed to throw, a two-chunk call succeeds, and
  aborting the caller's signal aborts every request in flight.
- The captured requests carry the provider's custom header. The
  provider value is one never stored, and the call log shows its key and
  that header's 20-character value redacted (Definition of done, No key
  in the call log).
- The captured calls carry the action id passed, and none when none is
  passed.

**Local errors.** `lib/embedder/service.test.ts`: with the local runtime
rejecting `EmbedderInitError`, `embedTexts` rejects with that same error
and `testEmbedder` returns an `init` failure carrying its message.

**The action id.**

- `lib/embedder-swap/app-deps.test.ts`: both embed functions of
  `composeRetrievalEmbedDeps(config, 'act_1')` reach `embedViaProvider`
  with `act_1` (`@/lib/ai` mocked).
- `lib/pipeline/definitions/per-turn-retrieval.test.ts` and
  `close-agent/close-happenings.test.ts`: the production resolution
  composes the deps with the run's action id.

**The swap rule.**

- `lib/embedder-swap/app-deps.test.ts`, a story at `effectiveDim: 512`
  on provider model A (Matryoshka, native 1536): a target B (Matryoshka,
  native 1024) keeps 512; a target not Matryoshka resolves no
  truncation; a target with native 512 resolves none; a local target
  resolves none; A itself keeps 512; B with an override
  `matryoshkaSupported: false` resolves none. With A's cached native
  dimension now 512, A itself resolves none, and again at 384; with it
  unknown, A keeps 512 (D2).
- `lib/embedder-swap/engine.test.ts`: Phase 2 to a provider target whose
  config has no truncation leaves no `effectiveDim` key in the stored
  settings, and with truncation 512 keeps it; relabel to a provider
  target keeps it, and relabel to a local target removes it; a
  same-model re-index after A's native dimension dropped to 384 leaves
  no key (D2).

**App Settings · Memory.** `components/compounds/embedder-default-card.stories.tsx`,
plays, with the card's probe and commit injected as its test already
is:

- On the `provider` backend one picker renders, and no provider picker
  and no free-text model id field. With two OpenAI-compatible providers
  and an Anthropic one seeded, it holds a group for each of the first
  two, named by display name, and none for the third.
- A model id both OpenAI-compatible providers list shows in both
  groups, and picking it under the second commits the second provider's
  id.
- A detected embedding model overridden to `embedding: false` is absent
  from the picker, and a custom id overridden to `embedding: true` is
  present.
- On a stored local default, switching the toggle to `provider` leaves
  the store's backend and embedder pointers unchanged until a pick.
- A held probe shows the probing line with the toggle and the picker
  disabled; a failing one shows the typed error and the store's
  embedder pointers are unchanged.
- The effective-dim row shows for a model with Matryoshka,
  `embeddingDim: 1536` and rungs `[512, 1024]`, and is absent with no
  `embeddingDim` and on the local backend.

**App Settings · Providers.** A `*.stories.tsx` for the `🪆` editor and
one for the input-window chip, in the folder holding 7.7's model rows,
plays:

- The `🪆` badge's four tooltip states and its mismatch warning.
- In the editor: `Probe now` disabled with its copy while the card's key
  is dirty, and again while only a custom header is dirty; a failing
  probe keeps the typed rungs and shows the error;
  rungs `512, 1536` on native 1536 disable `Save` with the native copy;
  each footer action calls the override writer with the plan's writes.
- The input-window chip unset shows no 8,192; entering 512 calls the
  override writer with `maxInputTokens: 512`; `Clear` removes it.
  `lib/embedder/input-window.test.ts`: with that override merged, the
  window is `{ tokens: 512, source: 'configured' }`.
- `Embedding batch limit` is absent on an Anthropic card and present on
  an OpenAI-compatible one. A vitest beside 7.4's provider-card section
  test: 8192 marks the tab dirty and Save emits a patch-provider
  operation setting
  `embedBatchTokenLimit: 8192`; clearing emits its removal; 0 and 1.5
  publish an invalid reason. With only card A's limit dirty and card B's
  key dirty, the session's discard for A's provider id leaves A's
  limit at its stored value and B still dirty; with only A's limit
  dirty, the same discard leaves the tab clean (C3).

**The swap picker's probe gate.**

- `components/embedder/swap-dialog.stories.tsx`, plays: a probing provider
  target disables `Re-index this story` and `Relabel` and leaves `Keep`
  enabled; a failed probe shows the error and keeps both disabled; a
  succeeded one enables them.
- `components/story-settings/memory-panel.stories.tsx`, plays, with the
  panel's probe injected and a provider target whose model has no cached
  dimension: a held probe shows the probing line; a failing one shows its
  message in the dialog, and picking the same target again reruns it (the
  stub runs twice); a probe for target A that settles after the user
  picked target B leaves B's actions as B's own probe sets them.
- `e2e/tests/embedder-swap.spec.ts`,
  `e2e/tests/retrieval-embed-failure.spec.ts` and
  `e2e/tests/embedding-upgrade-prompt.spec.ts` pass unchanged.

**E2E (D1).** `e2e/tests/provider-embedder.spec.ts`, DB-first: with
the mock's `/embeddings` failing the next request, a provider pick on
App Settings · Memory shows the error, and `app_settings`' embedder
pointers and stored backend are unchanged; `Retry` commits them, and
the provider's cached entry carries the served dimension. A turn on a
story switched to the provider embedder with no cached dimension sends
exactly one probe, first among its embed requests, completes, and
stores the dimension.

**With Slice 7.16.** If 7.16 has landed, its `memory-panel.stories.tsx`
plays pass with the probe gate in place.

**Canon.** The PR's diff holds the canon edits and comment fixes listed
under Scope: in, and `pnpm lint:docs` passes.

**Gates.** `pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
`pnpm compiler:check`, `vitest run --project unit`, and the storybook
project over the changed stories, all green.

**Manual.** Recorded in Implementation notes:

- Desktop, against a real OpenAI-compatible server that serves
  `/embeddings`: the Memory card commits a provider model only after its
  probe; a turn on a story on that model shows its embed calls in the
  call log under the turn's action id, with the key redacted; after
  `Clear model cache` on the provider, the next turn runs after one probe.
- Android dev client: one turn on a provider-backed story, which runs the
  packed call and its composed signal on Hermes.

**With Milestone 7b** ([Milestone 7b →
C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)). If
[Slice
7b.2](../../07b-diagnostics-hub-probe/slices/02-probe-capture-simulator.md)
has landed, the retrieval phase's capture of a failed resolve survives
this slice's probe ([its
C5](../../07b-diagnostics-hub-probe/milestone.md#c5--the-probe-capture-and-the-simulator)):
a probe failure the resolve returns writes a capture at stage `resolve`
with reason `init`; a throw from the resolve writes one at stage
`resolve` with reason `unexpected` and is rethrown; a bound that expires
before the pass writes one at the stage reached, `resolve` or
`pre_read`, with reason `call`, never as a pass timeout; a cancel during
the probe writes none and the phase ends as aborted. That slice's phase
tests pass with a case for each. If [Slice
7b.3](../../07b-diagnostics-hub-probe/slices/03-change-prose.md) has
landed, `components/wizard/finish.ts` still cleans the term lists it
stores and `finish.test.ts` keeps its cases.

**With Milestone 7c** ([Milestone 7c →
C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
If [Slice
7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
has landed, the comment it removed from `per-turn-retrieval.ts`
(`:255-258` today, "Until the Story Settings warning exists") stays
removed beside this slice's resolve and action-id edits:
`rg -n "Until the Story Settings warning exists" lib` prints nothing.

## Tests

- **Unit, `--project unit`.** The helpers, the wizard's Finish,
  `buildStorySettings`' effective dimension and the repair path over a
  template holding one, the probe and default writers on the test DB
  (the exported defaults statement run on its own among them), the
  run-time probe function and its slot,
  the embed path through the capture fetch, the local error passthrough,
  the swap rule, the batch-limit section and its discard by provider.
  Tests seed through the DB where a write is under test and read the
  result back from it.
- **Storybook, browser project.** The disclosure, the card, the `🪆`
  editor and the window chip, the swap dialog and the Memory panel's
  probe gate.
- **E2E.** `e2e/tests/provider-embedder.spec.ts`, over an opt-in
  `/embeddings` route in the mock LLM (`e2e/harness/mock-llm.ts`): the
  Memory card's probe failing (nothing committed), then committing
  through `Retry` with the served dimension cached; and a turn on a
  story switched to the provider embedder with no cached dimension,
  probing once before its embeds, completing and storing the
  dimension. The three specs above still guard the swap flows and the
  embed failure path. Resolved at planning (D1); see Open questions.
- **Manual.** The desktop and Android runs above.
- **Mutation check.** Most likely to pass vacuously, break each once:
  `<` against `≤` in `validateCustomDim` and `clampEffectiveDim`; the
  unconditional `effectiveDim` override in `buildStorySettings`; the
  endpoint in the dedupe key; the landed check on the dimension
  writer's result; the success check before the commit; the
  cross-model condition, the native comparison and its same-model
  branch (D2) in `resolveStorySwapConfig`; the `truncation === null`
  drop in Phase 2;
  the sibling abort; the action id at each of the two call sites; the
  swap picker's per-target result check; the drop inside
  `setEmbedderDefaultsOps`'s statement; the probed `dim` on R17's
  returned config; the catch of the record's throw in
  `probeProviderEmbeddingDim`.

## Open questions

Each has a default this doc builds on. Slice planning confirms it, and a
change amends the scope above.

- **Size.** With Story Settings' embedder block moved to 7.16 and the
  ready-only filters landed by 7.5, the scope above reads near 18 to 19
  tasks, the grouped picker and the run-time probe's slot included.
  If the plan passes 20, the next seam is the Providers tab's three
  editors (the `🪆` editor, the window chip and the batch limit), which
  need the helpers and the probe but nothing else here.
- **The default-embedder card's Test, as 7.3 left it.** Three gaps in
  `components/compounds/embedder-default-card.tsx`, found at Slice
  7.3's review (2026-12-05), for the rebuilt card to settle or carry
  forward. Its `onTest` (`:235-248`) maps any throw to an `init`
  failure, `AppSettingsStaleStoreError` included, though the dimension
  was stored. It probes with the untrimmed model draft (`:237`) while
  the save trims it, so a padded model id's probe appends its entry
  under the untrimmed id. And its two result aliases
  (`:27-29`) are swapped: `ProbeResult` names `testEmbedder`'s result,
  `TestResult` the probe's.
- **The dimension probe's dedupe key, once it holds the endpoint.**
  `ensureProviderEmbeddingDim` keys its in-flight probes by
  `${providerId}:${modelId}` today, unambiguous only because generated
  provider ids hold no `:`. Model ids and endpoints both do
  (`llama3:8b`, `http://…`), so a key joining all three with `:` can
  give two probes one key. Decide the join (a tuple through
  `JSON.stringify`, say) with a test pairing two such ids. Found at
  Slice 7.3's review (2026-12-05).
- **A bound on the probes the UI starts.** Nothing bounds a probe today;
  a server that accepts the connection and stalls leaves the card, the
  `🪆` editor or the swap picker probing with no end. Default: those three
  probe through the value form's signal with a 30 second bound, C1's
  catalog bound, a timeout reading as a `call` failure. The run-time
  probe rides the run's bounded embed signal.
- **No E2E for provider embedding.** Default: vitest through the capture
  fetch, Storybook, and the manual runs above. The alternative is an
  `/embeddings` route in the mock LLM, which would let an E2E prove the
  probe, a provider turn and its attribution; planning weighs it.
  Resolved at planning (D1): the route and one spec,
  `e2e/tests/provider-embedder.spec.ts` ([Tests → E2E](#tests)), since the
  run-time probe and the provider embed path are a seam only a running
  app reaches, where a regression would be silent.
- **The card's backend toggle.** Default: it writes nothing by itself,
  as above, so a failed probe never leaves a default with no model.
  Canon's "Switching backend to `local` ... clears" can also be read as
  the switch committing, which is today's behaviour; planning confirms
  the reading, and a change becomes a canon edit.
- **Relabel and the drop rule.** Default: relabel keeps its local-only
  drop, as above.
- **A stored effective-dim default the model no longer supports.** Rungs
  edited or Matryoshka turned off on the default model leave
  `default_story_settings.effectiveDim` stored. Default: leave it; the
  wizard validates and clamps it, and the card's row shows what the
  wizard will pre-select (decided in
  [Decisions from PR 2's review](#decisions-from-pr-2s-review)).
  The clamp holds only with `buildStorySettings` overriding
  `effectiveDim` unconditionally
  ([The wizard's Memory cost](#the-wizards-memory-cost)): without it
  the stored value reaches a story the clamp sent to native.
- **A default change during a Test shows the old result against the
  new default.** In `components/compounds/embedder-default-card.tsx`
  (the Test, about `:233-253`) the reset effect clears `testState` when
  the default changes mid-test, before the awaited result arrives; the
  old result then lands against the new default. The provider arm has
  the same race, and the pickers stay enabled while a test runs. Older
  than Slice 7.5; found at its review (2026-12-05) and moved here from
  triage. Default: key the result to the model it was run for, or drop
  a result whose model is no longer the default. Since Slice 7.4, App
  Settings keeps its panels mounted, so leaving Memory mid-test (its
  `Manage` to Embedding models, say) and returning is a second path to
  the race. Found during Slice 7.4's CodeRabbit review (2026-12-06).
  Default for both paths: the rebuilt card commits a result only for the
  request and configuration that started it.

- **Where the batch limit's draft lives** (from Slice 7.4's
  Implementation notes, its D1). 7.4 holds every provider card's draft
  in the Providers panel, keyed by provider id, so a section outlives
  its card (`components/app-settings/use-provider-drafts.ts`,
  `provider-draft-section.tsx`). Default: the batch limit's draft is
  held there the same way, keyed to its provider, whichever shape the
  plan picks above; a card-local draft would unmount with its provider.
  Its patch omits an unchanged key rather than setting it to
  `undefined`: the session's dev collision check counts every `set`
  key, while C2's apply skips an `undefined` one, so such a key can
  refuse a save in dev as a false collision. Routed here at Slice 7.4's
  review (2026-12-06).

- **The probe's refusal reason.** `probeProviderEmbeddingDim` reports
  any write `recordProviderEmbeddingDim` didn't land as
  `endpoint-changed` (`lib/actions/settings/embedder.ts:75-81`, copy
  `settings:embedderDefault.testFailed.endpoint-changed`). A catalog
  refresh landing between the probe's write and its read-back, which
  drops an unlisted probed entry as C1's merge does, or the provider
  leaving the row, shows "endpoint changed" though it didn't; a retry
  lands. Default: the rebuilt probe tells them apart, or its copy
  covers both. Found at Slice 7.3's review (2026-12-05). Resolved at
  planning (IC4): `endpoint-changed` stays its own kind and its copy
  covers any concurrent change ("The provider changed while this ran.
  Try again."); a provider removed mid-probe is a caught `init`
  failure.

- **The default embedder card's heading has no heading role.**
  `components/compounds/embedder-default-card.tsx` renders its section
  heading as `Text`, not `Heading`. Found at Slice 7.8's review
  (2026-12-07) and moved here from triage. Default: `Heading` at the
  panel's section level.

- **The embedding adapter names its provider by display name.**
  `lib/ai/embedding.ts:43` passes `provider.displayName` as
  `createOpenAICompatible`'s `name`, where the generation registry uses
  a fixed name per type (`lib/ai/providers.ts`); the comment at
  `:81-84` works around it with a literal `openaiCompatible` option key.
  Found at Slice 7.6's final review (2026-12-13) and moved here from
  triage at its slice review, since this slice reworks
  `buildEmbeddingModel`. Default: the fixed name, the workaround
  comment going with it.

- **The standalone re-index drops the probe's failure kind.**
  `MemoryPanel`'s `ensureTargetDimension`
  (`components/story-settings/memory-panel.tsx`) rethrows a failed
  `ensureProviderEmbeddingDim` result as a plain `Error`, dropping its
  `kind` (`init`, `call`, `endpoint-changed`), so the toast reads
  `memory.actionFailed`. This slice's probe gate stops the swap
  dialog's `Re-index this story` and `Relabel` before their commit, but
  `Re-index this story now` probes the story's own model at its commit,
  ungated. Found at Slice 7.16's review (2026-12-15). Default: map
  `kind: 'init'` to `EmbedderInitError`, so the toast names the
  embedder.

- **A re-probe below a story's effective dim.** A provider model
  re-probed at a smaller native dimension under the same id leaves a
  story's `effectiveDim` above it: `Test embedder` on the default card
  overwrites the stored dimension (`recordProviderEmbeddingDim`'s
  `json_patch`, `lib/actions/settings/providers.ts`), and so does a
  model-list refresh that reports one
  (`lib/actions/settings/catalog-store.ts`).
  [The swap rule](#the-swap-rule) keeps `effectiveDim` for a target
  naming the story's own model, as `storySwapResolveInput`
  (`lib/embedder-swap/app-deps.ts`) keeps it for every target today, so
  a re-index stores vectors at the smaller dimension while the story
  declares the larger one, and Story Settings reads
  `<N> dim (Matryoshka)`. Found at Slice 7.16's review
  (2026-12-15). Default: the probe's write, or the next re-index, drops
  an `effectiveDim` the new native dimension can't serve. Resolved at
  planning (D2): the next re-index drops it. [The swap rule](#the-swap-rule)'s
  native comparison applies to the story's own model too, so a known
  native dimension `≤ effectiveDim` resolves no truncation and Phase 2
  removes the key. The probe's write touches no story, and runs are
  unchanged: they already read at the native dimension.

## Implementation notes

Shipped as two stacked PRs by layer: the lib layer and the wizard
(#884), then the UI, the E2E spec and the docs on top.

### Developer decisions

- **E2E coverage (D1).** Settled at planning under
  [Open questions](#open-questions) → **No E2E for provider
  embedding**. `startMockLlm` serves an opt-in `POST …/embeddings`
  (`serveEmbeddings`, `failNextEmbeddings`, `embeddingRequests`),
  documented in [`testing.md → Mock LLM`](../../../../testing.md#mock-llm), and
  `e2e/tests/provider-embedder.spec.ts` runs the Memory card's failed
  and retried probe and a turn whose run-time probe goes out once,
  first. The failure the spec arms is a `400`: the AI SDK retries a
  `5xx` on its own unless the call sets `maxRetries: 0`.
- **A re-probe below a story's effective dim (D2).** Settled at
  planning under [Open questions](#open-questions) → **A re-probe
  below a story's effective dim**. `storySwapResolveInput`
  (`lib/embedder-swap/app-deps.ts`) resolves `effectiveDim` to `null`
  for any target whose known native dimension is `≤` it, the story's
  own model included, and Phase 2 removes the key for a target with no
  truncation (`setEmbeddingTargetOp`'s `dropEffectiveDim`). The
  probe's write touches no story. Canon:
  [`retrieval.md → Edge cases`](../../../../memory/retrieval.md#edge-cases)
  and its [Schema](../../../../memory/retrieval.md#schema) bullet,
  [`data-model.md → Story settings shape`](../../../../data-model.md#story-settings-shape),
  and
  [`story-settings.md → Embedder`](../../../../ui/screens/story-settings/story-settings.md#embedder).
- **The phone-tier native default (D3).** Found writing the plan. An
  absent `default_story_settings.effectiveDim` means the platform
  suggestion, so on phone a `Native` pick on the Memory card's
  effective-dim row removes the key, and the row then shows the
  suggestion the phone wizard pre-selects. Accepted for this slice;
  the follow-up is in [`triage.md`](../../../triage.md) → **App
  Settings · Memory can't store a native effective-dim default on
  phone**.
- **A stored provider default that isn't listed.** Asked while the
  Memory card was in review; the developer's reply to the "not
  available" question, in the developer's words "Q72: 1", mirrors canon's local
  rule. A stored provider default whose provider and model aren't in
  the grouped picker's list stays stored, the picker shows no
  selection, a line under it reads
  `<model> (<provider>) — not available`, and `Test embedder` stays
  disabled until a listed model is picked or that model is listed
  again. Canon:
  [`app-settings.md → Memory`](../../../../ui/screens/app-settings/app-settings.md#memory),
  provider bullet.
- **The manual runs used the mock, not a real server (provisional).**
  None of the developer's router presets serves embeddings, so the
  desktop and Android manual checks ran against the E2E harness mock's
  `/embeddings` route (below), and running them against a real
  OpenAI-compatible embeddings server is an optional pending check for
  the developer, non-blocking. If a preset
  that serves embeddings appears before the final review, the runs
  repeat against it.
- **The capture wrapper's native rebuild is fixed in this slice.** The
  first Android run found a bug that predates the slice:
  `lib/ai/transport/fetch.ts`, last changed in M7.6 (#872) and untouched
  by this branch, rebuilds a non-streamed response it can't clone
  (expo/fetch's `clone()` throws `Not implemented`) as a global
  `Response`. On Hermes that is whatwg-fetch's, which has no `body`, and
  `@ai-sdk/provider-utils` 5.0.87 reads a JSON reply, and a refusal's
  JSON, only from `body`, so it read `''`. The developer's answer
  (DEVELOPER), in the developer's words "Q78: 1": fix it here, as one task
  on PR 2. Measured in the AVD's Hermes runtime before the fix: a provider
  embed through `embedViaProvider` and a non-streamed `generateText`
  through `runProviderCall` (a structured request and a tool-step request
  to `pnpm mock`) each failed `Invalid JSON response` with an empty
  `responseBody`, and a `400` with a JSON error body surfaced as
  `Bad Request` with its message and body lost. So on Android every
  provider embed, structured call and tool step failed, and every
  provider refusal lost its detail. The model catalog was unaffected (it
  reads `.text()` itself), and so were streamed narrative calls (an event
  stream is handed on as expo's own response). The fix gives the rebuilt
  response a `ReadableStream` of the recorded text when the platform's
  `Response` has no `body`; a bodyless status keeps none, and a platform
  `Response` with a `body` (web, Electron, Node) is left as built, a path
  those platforms never take since their `clone()` works. After the fix
  the same four calls read their full bodies (the embed a 768-dim vector,
  the refusal its own message and body).
- **The batch limit stays a plain `Input`.** The Providers panel's batch
  limit field is an `Input` over the string draft the panel holds (IC8,
  section `provider:<id>:batch`), not canon's `NumberInput`. The
  developer's answer (DEVELOPER), in the developer's words "Q75: 1": keep
  it, and canon's
  [`app-settings.md → Provider list`](../../../../ui/screens/app-settings/app-settings.md#provider-list)
  now reads "one positive-integer numeric `Input`". The card's
  `Disclosure` unmounts its body when collapsed and `NumberInput` keeps
  its text in local state, so a typed invalid figure would come back
  empty on reopen while the section still flags it; the string draft
  survives the collapse and drives the inline fault and Save's invalid
  reason.
- **The latest default-embedder pick wins.** Found at the slice review:
  a provider pick whose probe outlasted a close and reopen of App
  Settings committed over the newer pick made meanwhile. The
  developer's answer (DEVELOPER), in the developer's words "R14: 1":
  each default write takes a ticket as it begins
  (`setEmbedderDefaultsOps` takes one each time it's built, and
  `commitProviderEmbedderDefault` one before its probe), and a provider
  pick writes only while its ticket is the latest. One overtaken by a
  newer write keeps the dimension it measured, leaves the default alone
  and returns `superseded`, which the card reads as no failure. A newer
  pick that fails still overtakes an older one, so the default stays as
  it was. Canon:
  [`app-settings.md → Memory`](../../../../ui/screens/app-settings/app-settings.md#memory),
  provider bullet.
- **An effective-dim edit is bound to the model shown.** Found at the
  slice review: after a pick whose store re-read failed, a reopened card
  showed the old model's row, and an edit there landed on the new
  default. The developer's answer (DEVELOPER), in the developer's words
  "R15: 1": `setDefaultEffectiveDim` takes the default the row shows and
  refuses in its own batch (the in-batch guard rule, 7.11's Q79 and
  Q80) when the row's default is another, with
  `AppSettingsStaleViewError` and nothing written. The card shows the
  refusal in the stale copy's warning style as "Not saved: the app's
  copy is stale. Restart the app to see the current default." That copy
  is the coordinator's (PROVISIONAL), since the stale copy's "Saved"
  would be false. Canon:
  [`app-settings.md → Memory`](../../../../ui/screens/app-settings/app-settings.md#memory),
  effective-dim default.

### Answers from canon

- **The run-time probe is attributed (ANSWER B).** Asked while the
  run-time probe was built; the coordinator answered from canon: the
  contract in
  [`observability.md → actionId threading`](../../../../observability.md#actionid-threading)
  says every HTTP call during a run carries the run's action id, and
  the slice text said the probes run outside one. The run-time probe's `/embeddings` call and its two warns
  carry the run's action id; the out-of-run probes (the Memory card, the
  swap gate, `Probe now`) pass none.

### Implementer choices

- **The backend toggle writes nothing by itself (IC1).** Settled at
  planning under [Open questions](#open-questions) → **The card's
  backend toggle**. A pick commits: a local model at once, a provider
  model after its probe (`commitProviderEmbedderDefault`). While the
  toggle differs from the stored backend the picker shows no selection
  and the effective-dim row hides. Canon's "Switching backend to
  `local` … clears `effectiveDim`" is the other backend's pick
  committing, which `setEmbedderDefaultsOps`' SQL drop handles. 7.5's
  local side changed only here: switching to local no longer commits
  the first install. The toggle also resets the Test result and bumps
  its token, so an in-flight Test can't land on the other side, and
  provider Test is disabled while a pick is probing, failed or stale.
- **Probe result kinds (IC4).** Settled at planning under
  [Open questions](#open-questions) → **The probe's refusal reason**.
  `endpoint-changed` stays its own kind, since
  `runGuardedProviderWrite` reports any failed read-back that way, and
  its copy reads "The provider changed while this ran. Try again." A
  provider removed mid-probe is a caught `init` failure, never a
  rejection. This departs from the brief's "returns a `call` failure";
  its intent, never ok, holds. The value form never records, so 7.13
  sees only `init` and `call`.
- **The run-time probe's seam (IC7).** `lib/embedder-swap` exports its
  live provider lookup as `embeddingProviderFor`, and
  `resolveStoryEmbedder` hands that value to the boot-wired slot in
  `lib/pipeline/definitions/run-time-embedding-probe.ts`, since 7.15's
  fence keeps the store out of `blocking-embed.ts`. Per-turn retrieval
  and the close compose one
  `boundedSignal(phaseSignal, EMBED_TIMEOUT_MS)` before the resolve,
  spanning the probe, the reads and the pass; whichever of this slice
  and 7b.2 lands second keeps its capture stages on that one bound. A
  failed run-time probe stays `init`, as the slice's acceptance
  criterion says, and a probe the 300 s bound cuts off reads `init` too
  (pending for the developer, under [Pending](#pending)).
- **The batch limit's own section (IC8).** `Embedding batch limit`
  registers as `provider:${id}:batch`, its drafts held in the Providers
  panel by provider id (`useBatchLimitDrafts`), outside
  `ProviderCardDraft`, which would leak it into
  `providerDraftTouchesWire` and `providerWireFault`. Its patch omits
  an unchanged key, so the session's dev collision check meets no
  `undefined`-valued `set`.
- **`Probe now` keeps its editor open (IC9).** `rowsOf`
  (`components/app-settings/model-sections.ts`) keeps a probe-appended
  cached entry of a custom id at the custom id's position, so the
  probe's write doesn't reorder the rows and close its own editor. The
  row's two editors register under `${rowId}:matryoshka` and
  `${rowId}:window`, and opening one closes the other. `RowEditor`
  skips its close focus-return when focus already sits in another
  dialog, since on web Radix would otherwise hand focus back to the old
  trigger after the new popover mounted and dismiss it.
- **The swap gate (IC10).** `MemoryPanel` takes `ensureDimension` and
  keeps the gate's state per target key: a result lands only for the
  request that started it and only while its target is a candidate,
  and closing the dialog drops nothing, so a reopened dialog shows what
  settled. A cached dimension reads ready at once. A target whose
  cached dimension is gone is probed again on a re-pick: canon
  ([`retrieval.md → Capability flags — provider-side`](../../../../memory/retrieval.md#capability-flags--provider-side):
  a failed probe blocks selection and reports the typed error inline)
  overrode the plan's "a ready target starts no second probe". A stale store after
  the probe's write reads ready and toasts the stale copy with
  `toast.warning`, never as a failure (C2). The commit handlers'
  re-check does the same, then both re-index paths go on while
  Relabel stops: its dimension guard reads the target's dimension from
  the store, which a stale one lacks. The gate probes under the
  generation gate too: skipping it there would leave a seated target
  probing with nothing running once the gate lifts.
  `ensureTargetDimension` maps an `init` failure to `EmbedderInitError`,
  so `Re-index this story now`'s toast names the embedder.
- **A relabel onto a non-Matryoshka target (IC11 edge).** A relabel
  onto a provider model that is not Matryoshka and has a known native
  dimension refuses a story whose stored vectors are truncated
  (`RelabelDimMismatchError`). With no stored vectors the read guard
  doesn't run, so the relabel keeps the dimension.

### Decisions from PR 1's review

The coordinator's rulings (ANSWER) on CodeRabbit's findings on #884 that
constrain later work:

- **Custom-header changes don't wipe a provider's cached dimensions.**
  The wipe keys on the normalized endpoint only, and a header wipe would
  change [the endpoint wipe](../milestone.md#c2--settings-writes).
  Triaged in [`triage.md`](../../../triage.md), with the silent same-size
  case (a swapped upstream model that returns the same dimension stores
  incompatible vectors).
- **A swap resume trusts the staged rows across a dim-family change.**
  Pre-existing; triaged in [`triage.md`](../../../triage.md).
- **A default can commit with no cached dimension.** If the endpoint
  changes between the probe and the `UPDATE`, the pick commits without a
  stored dimension. Declined: the run-time probe resolves a default with
  no known dimension at the next run, by design, and no vectors are
  written at a wrong one.
- **The run-time probe returns ok after an `endpoint-changed` refusal.**
  Kept as the plan has it: the dimension is returned but not stored,
  nothing is written at a wrong one, and the next run probes again.

### Decisions from PR 2's review

The coordinator's rulings on CodeRabbit's findings on #888 that constrain
later work:

- **The card's effective-dim row shows what the wizard pre-selects
  (ANSWER B2).** The row shows the stored value through
  `clampEffectiveDim`, else the suggestion, on both tiers. A stored
  value the current model makes
  invalid therefore reads as the suggestion on a phone and as native on
  desktop, where the suggestion is null; the stored value is never
  rewritten. The plan's implementer default (IC12) that the row reads
  such a value as native yields to the developer's D3, "the Memory card's
  row shows what the wizard will pre-select"; IC12's other half stands.
- **A default moves after a stale dimension record only when the row holds
  the dimension (ANSWER C1).** When the dimension record landed but its
  store re-read failed, the default's write carries an in-SQL guard in
  its own batch: the row must hold the provider at the endpoint probed
  (compared as `normalizeEndpoint` reads it, so a trailing slash is the same),
  with a cached entry for the model carrying `embeddingDim`. Otherwise
  nothing is written and `endpoint-changed` returns. When the batch
  lands and the store re-reads, the call returns ok with the dimension
  (`ms` is 0, the probe's timing being lost with its error); it rethrows
  `AppSettingsStaleStoreError` only when that re-read fails.
- **A stale dimension record is confirmed at the source (ANSWER).**
  `probeProviderEmbeddingDim` reads the row when the record throws
  `AppSettingsStaleStoreError`: the stale error stands only if the row holds
  the dimension at the probed endpoint (compared as `normalizeEndpoint`
  reads it); otherwise it returns the `endpoint-changed` failure. Every
  caller can therefore read stale as landed (C2). The card's in-batch guard
  and the commit handlers' `ensureTargetDimension` re-check stay as the
  second line. A confirming read that itself fails confirms nothing, so it returns
  `endpoint-changed` too, with a warning logged.
- **Same-named providers are told apart in the grouped picker
  (PROVISIONAL E1).** When two providers that offer an embedding model
  share a display name, each group's label becomes `name (host)`, with
  the endpoint's port kept and its credentials, path, query and fragment
  left out; an endpoint with no parseable host falls back to the
  provider's type, and groups that still share a label (one name on one
  host) are numbered in provider order, `name (host) · 1`. A label an
  earlier group already holds, such as a provider literally named
  `name (host) · 1`, gets a further ordinal appended
  (`name (host) · 1 · 2`), so the final labels are unique.
- **A pending `Probe now` can put a removed custom id back (ANSWER A,
  declined).** A dimension probe in flight when the custom id's remove
  lands appends a cached entry for it. Slice 7.7 accepted exactly this
  residual (its D3), and the entry clears with `Clear model cache`.
- **The defaults writer doesn't recheck list eligibility (ANSWER D,
  declined).** A stored default that is no longer listed already reads
  `not available` with `Test embedder` disabled (Q72), and checking the
  picker's list in the defaults writer would move card-list logic into
  `lib/actions`.

### Pending

- A probe the 300 s bound cuts off reads `init`, like any failed
  run-time probe. Held for the developer.
- Optional: the desktop and Android manual checks against a real
  OpenAI-compatible embeddings server.

### Mutation checks

Every mutation check a task or a review recorded with the test it
turned red: the checks that pin a task's acceptance, a review-focus item,
a developer decision or a settled departure, and the reviewers' E2E runs.
Each row groups related mutants and names their files. A mutant that
stayed green (a guard no test pins) is not a row, and neither is a
check whose test was later removed. Four reviews' runs name no test,
so they are not rows either: the Matryoshka helpers', the provider
embed call's, the swap dialog's and the mock's. Each check copied the
file aside, mutated it, ran the tests and restored it with `cp`. The named test
failed while mutated and passed once restored. The slice review's own
checks (2026-12-17) are recorded with its fixes in the stack's top PR,
under Slice review.

| Mutation                                                                                                                                                                                                                                                                     | File                                                                                                                                                                                                                                               | Failed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<` as `≤` in `validateCustomDim`                                                                                                                                                                                                                                            | `lib/embedder/matryoshka.ts`                                                                                                                                                                                                                       | `validateCustomDim > rejects the native dim itself and anything above it`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `<` as `≤` in `clampEffectiveDim`                                                                                                                                                                                                                                            | `lib/embedder/matryoshka.ts`                                                                                                                                                                                                                       | `clampEffectiveDim > resolves native, above native, an unknown native and null to null`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The conditional `effectiveDim` spread put back                                                                                                                                                                                                                               | `lib/db/stories/story-settings-defaults.ts`                                                                                                                                                                                                        | `a native pick commits no effectiveDim over a stored default of 512`, `a pick the clamp turns to native commits no effectiveDim over a stored default`, `drops a stored default effectiveDim when the story resolves to native`, `repairs a story on native vectors to no effectiveDim over a template holding one`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| The sibling abort removed                                                                                                                                                                                                                                                    | `lib/ai/embedding.ts`                                                                                                                                                                                                                              | `aborts the sibling in flight when a chunk answers 500, and rejects as a call error` (timed out at 5000 ms)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The action id dropped at per-turn retrieval                                                                                                                                                                                                                                  | `lib/pipeline/definitions/per-turn-retrieval.ts`                                                                                                                                                                                                   | `composes the embed deps under the run's action id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| The action id dropped at the close's range embed                                                                                                                                                                                                                             | `lib/pipeline/definitions/close-agent/close-happenings.ts`                                                                                                                                                                                         | `composes the production embed deps under the run's action id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The endpoint out of the dedupe key                                                                                                                                                                                                                                           | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `does not join a pending probe once the endpoint changed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| The landed check on the writer's result                                                                                                                                                                                                                                      | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | both `fails as endpoint-changed and stores no dimension when the endpoint moves … while it probes` cases                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The catch of the record's throw                                                                                                                                                                                                                                              | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `fails as init, never rejecting, when the provider is removed with the store re-read while it probes`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| The drop inside `setEmbedderDefaultsOps`' statement                                                                                                                                                                                                                          | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | the six `removes` rows of `setEmbedderDefaultsOps, its statement run on its own`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| The success check before the commit                                                                                                                                                                                                                                          | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | the two `leaves the stored default as it was when …` cases of `commitProviderEmbedderDefault (probe, then commit)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| R17's config returns the unprobed `null` dim                                                                                                                                                                                                                                 | `lib/pipeline/definitions/blocking-embed.ts`                                                                                                                                                                                                       | `probes once with the live provider value and the story model, and resolves at the probed dim`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The cross-model condition                                                                                                                                                                                                                                                    | `lib/embedder-swap/app-deps.ts`                                                                                                                                                                                                                    | `drops it on another model that is not Matryoshka`, `drops it on a model whose Matryoshka support the user turned off`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| The native comparison                                                                                                                                                                                                                                                        | `lib/embedder-swap/app-deps.ts`                                                                                                                                                                                                                    | `drops it on another Matryoshka model whose native dim is 512` and both D2 own-model cases                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| The native comparison's same-model branch                                                                                                                                                                                                                                    | `lib/embedder-swap/app-deps.ts`                                                                                                                                                                                                                    | both `drops it on the story's own model once its known native dim is … (D2)` cases                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The `truncation === null` drop in Phase 2                                                                                                                                                                                                                                    | `lib/embedder-swap/engine.ts`                                                                                                                                                                                                                      | `11. phase 2 onto a provider target whose config has no truncation drops effectiveDim`, `11c. a same-model re-index the target now serves natively drops effectiveDim (D2)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The swap dialog's probe gate off                                                                                                                                                                                                                                             | `components/embedder/swap-dialog.tsx`                                                                                                                                                                                                              | story `ProbingProviderTargetGatesCommits`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A settle writes to every target key                                                                                                                                                                                                                                          | `components/story-settings/memory-panel.tsx`                                                                                                                                                                                                       | story `SwapGateLateResultForAnotherTargetChangesNothing`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `init` rethrown as a plain `Error`                                                                                                                                                                                                                                           | `components/story-settings/memory-panel.tsx`                                                                                                                                                                                                       | story `ReindexNowInitProbeFailureNamesTheEmbedder`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The run-time probe left unwired at boot                                                                                                                                                                                                                                      | `lib/boot/bootstrap.ts`                                                                                                                                                                                                                            | E2E `provider-embedder.spec.ts` › `probes once, first, then completes and stores the dimension`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| The `ready` early return put back                                                                                                                                                                                                                                            | `components/story-settings/memory-panel.tsx`                                                                                                                                                                                                       | story `SwapGateWipedCacheReprobesOnRepick`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `toast.warning` back to `toast.error`                                                                                                                                                                                                                                        | `components/story-settings/memory-panel.tsx`                                                                                                                                                                                                       | story `SwapGateStaleStoreIsNotAFailure`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `bounded.dispose()` emptied from the retrieval phase's `finally`                                                                                                                                                                                                             | `lib/pipeline/definitions/per-turn-retrieval.ts`                                                                                                                                                                                                   | `disposes the bound when a failed probe ends the phase before the pass`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `bounded.dispose()` emptied from `embedRange`'s `finally`                                                                                                                                                                                                                    | `lib/pipeline/definitions/close-agent/close-happenings.ts`                                                                                                                                                                                         | `disposes the bound once the embed ends`, `disposes the bound when a failed probe ends the step before the sync stage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `rowsOf` without its filter                                                                                                                                                                                                                                                  | `components/app-settings/model-sections.ts`                                                                                                                                                                                                        | `keeps a custom id at its place …` and story `ProbeNowKeepsItsEditorOpenOnACustomId`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| The one-open-editor close removed from `editorOpenChanged`                                                                                                                                                                                                                   | `components/app-settings/model-section.tsx`                                                                                                                                                                                                        | story `OpeningTheWindowEditorClosesTheMatryoshkaEditor`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `providerId` dropped from the batch limit's discard call                                                                                                                                                                                                                     | `components/app-settings/batch-limit-section.tsx`                                                                                                                                                                                                  | `discards A's limit by A's provider id and leaves B's key dirty`, `leaves the tab clean when A's limit was all that was dirty`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Both section ranks set to `index`                                                                                                                                                                                                                                            | `components/app-settings/providers-panel.tsx`                                                                                                                                                                                                      | `lists a card's own fields before its batch limit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| An unchanged figure returns `{ set: { embedBatchTokenLimit: undefined } }`                                                                                                                                                                                                   | `components/app-settings/batch-limit-draft.ts`                                                                                                                                                                                                     | `writes nothing for an unchanged figure, or an empty draft over none`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `batchLimitPatch` spreads `...provider` into `set` (a wide patch)                                                                                                                                                                                                            | `components/app-settings/batch-limit-draft.ts`                                                                                                                                                                                                     | `marks the tab dirty for 8192 and saves one patch setting it`, `survives the limit's Save, which writes the limit alone`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `rung >= nativeDim` as `rung > nativeDim` in the badge                                                                                                                                                                                                                       | `components/app-settings/matryoshka-badge.ts`                                                                                                                                                                                                      | `warns when every rung is at or above the known native`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The no-op Save guard deleted from the editor (`storedOn && sameRungs(…)`)                                                                                                                                                                                                    | `components/app-settings/matryoshka-editor.tsx`                                                                                                                                                                                                    | story `OffOverDetectedOnWritesFalse`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| The `AppSettingsStaleStoreError` block deleted from `probeOutcome`                                                                                                                                                                                                           | `components/app-settings/matryoshka-editor.tsx`                                                                                                                                                                                                    | story `StaleProbeShowsTheStaleCopyNotAFailure`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The swap gate's probe settle dropped while its dialog is closed (Review Focus 5)                                                                                                                                                                                             | `components/story-settings/memory-panel.tsx`                                                                                                                                                                                                       | story `SwapGateFailureSettledWhileClosedRerunsOnReopen`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The unlisted stored default's line and Test gate altered (the developer's not-available decision): Test disabled by `storedPair === null`, the line's condition `false`, the line always shown, Test disabled with `\|\| true`, the dim row not gated on listing             | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | stories `UnlistedStoredDefaultReadsNotAvailable` and `ListedStoredDefaultHasNoNotice`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| The toggle's Test reset and token bump dropped                                                                                                                                                                                                                               | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | stories `LocalTestResultClearsOnToggle`, `ProviderTestResultClearsOnToggle` and `InFlightTestDoesNotFollowTheToggle`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Provider Test disabled only while probing, not while a pick is failed or stale                                                                                                                                                                                               | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | stories `FailedPickDisablesTestUntilItSettles` and `StalePickDisablesTestUntilTheStoredModelIsPickedAgain`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| The run's action id dropped at each of the eight hops of the run-time probe's embed call (the coordinator's ANSWER B): `testEmbedder`, the value form, the run-time call into it, its two warns' logger, the resolve's slot call, per-turn retrieval, the close, boot wiring | `lib/embedder/service.ts`, `lib/actions/settings/embedder.ts`, `lib/pipeline/definitions/blocking-embed.ts`, `lib/pipeline/definitions/per-turn-retrieval.ts`, `lib/pipeline/definitions/close-agent/close-happenings.ts`, `lib/boot/bootstrap.ts` | `testEmbedder`: `stamps the run's action id on the provider embed it runs`. The value form and the run-time call: `probes once under the run signal, stores the dimension and returns it` and the two out-of-run argument checks (3 red). The warns' logger: `returns the probed dimension, stores none and logs the refusal when the endpoint moves meanwhile` and `… logs the failure when the provider is removed meanwhile` (2 red). The slot call: `probes once with the live provider value and the story model, and resolves at the probed dim`. Per-turn: `probes once under the bound the pass then runs under, and reads at the probed dim`. The close: `probes an unprobed provider embedder under the range bound`. Boot: `wires the run-time embedding probe, handing it the run's action id` |
| `!isProvider \|\|` removed from `setEmbeddingTargetOp`'s drop                                                                                                                                                                                                                | `lib/db/stories/settings-ops.ts`                                                                                                                                                                                                                   | `setEmbeddingTargetOp drops effectiveDim on a flip to local, told dropEffectiveDim: %s`; `11e. relabel onto a local target drops effectiveDim`; `11f. phase 2 onto a local target drops effectiveDim`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Only the last pick counts as landing in the picker's write queue; the sync block's `else` emptied                                                                                                                                                                            | `components/embedder/effective-dim-picker.tsx`                                                                                                                                                                                                     | stories `QueuedWritesKeepTheTypedDraft`, `OutsideOffLadderValueFillsTheDraft`, `OutsideChangeClearsAStaleDraft`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `preselection = suggestion`; the body unmounted while collapsed                                                                                                                                                                                                              | `components/wizard/memory-cost-disclosure.tsx`                                                                                                                                                                                                     | stories `AppDefaultPreselectedOnDesktop`, `AppDefaultOutranksThePhoneSuggestion`, `AppDefaultOffLadderShowsAsCustom`, `CollapsingKeepsAnInvalidDraftBlocking`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `visible ? s.effectiveDim : null` as `matryoshkaSupported === true ? …`                                                                                                                                                                                                      | `components/wizard/finish.ts`                                                                                                                                                                                                                      | `commits no effectiveDim when no rung sits below the native dim`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| The one-text short-circuit in `packEmbedBatches` deleted; the last failure made to win; the abort guards dropped from the worker loop                                                                                                                                        | `lib/ai/embedding.ts`                                                                                                                                                                                                                              | `counts nothing for one text`, `counts no tokens for a call of one text`; `rejects as an init error when a chunk answers 401`; `sends nothing under a signal that already aborted`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `registerProviderSecrets(provider)` removed; the custom headers removed from the adapter                                                                                                                                                                                     | `lib/ai/embedding.ts`                                                                                                                                                                                                                              | `sends the key and the custom header, and the call log holds neither`; `sends the provider's custom headers on every request`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The action id or the signal dropped in `embedRaw`, `testEmbedder`, `embedRowsToVecOps` or `embedAndBuildVecOps`                                                                                                                                                              | `lib/embedder/service.ts`                                                                                                                                                                                                                          | `forwards the action id and the signal to the provider call`, `hands the signal to the embed it runs`, `embedRowsToVecOps forwards the action id`, `embedAndBuildVecOps forwards its provider`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `composeRetrievalEmbedDeps` drops the action id, first from `embedTexts`, then from `embedRows`                                                                                                                                                                              | `lib/embedder-swap/app-deps.ts`                                                                                                                                                                                                                    | `hands both embeds' provider calls the provider, the caller's signal and the run's action id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The removal's `held ? CHANGED : REMOVED` as `CHANGED`; `normalizeEndpoint` dropped from the key; `bounded.expired()` dropped; `> 0` as `>= 0`; the cache read removed                                                                                                        | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `fails as init, never rejecting, when the provider is removed from the row alone, the store left stale while it probes`; `joins a pending probe when the endpoint only gained a trailing slash`; `fails a probe still running at 30 seconds as a timed-out call, storing nothing`; `fails as a call when the probe answers dimension 0`; `uses a cached native dimension without probing again`                                                                                                                                                                                                                                                                                                                                                                                                            |
| `IS NOT` as `<>`; the backend clause deleted; `${input.providerId}` compared instead of `${providerId}`                                                                                                                                                                      | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `a provider id where none was stored removes it`; `a stored provider backend switched to local alone removes it`; `a switch to the local backend naming no provider removes it, and stores no provider id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| The new writers' rehydrate dropped, or their cases removed from the invariant's list                                                                                                                                                                                         | `lib/actions/settings/embedder.ts` and `lib/actions/settings/rehydrate-invariant.test.ts`                                                                                                                                                          | in `rehydrate-invariant.test.ts`: `holds every function the settings barrel exports, as a case or by name as excluded`, `setDefaultEffectiveDim leaves the store equal to a fresh parse of the row, its secrets registered`, `commitProviderEmbedderDefault leaves the store equal to a fresh parse …`, `setEmbedderDefaults leaves the store …`                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| The run signal passed to the probe's resolve in place of the composed bound                                                                                                                                                                                                  | `lib/pipeline/definitions/per-turn-retrieval.ts` and `lib/pipeline/definitions/close-agent/close-happenings.ts`                                                                                                                                    | `probes once under the bound the pass then runs under, and reads at the probed dim`; `probes an unprobed provider embedder under the range bound`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The provider filter as `if (false) continue`                                                                                                                                                                                                                                 | `components/compounds/embedder-default-options.ts`                                                                                                                                                                                                 | `offers no group for a provider type that cannot embed`, `offers nothing for an OpenAI-compatible provider with no endpoint`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| A failed probe treated as landed; `storedLocalId` ungated; the toggle not following the store; the stale branch of `saveNotice` off; `\|\| committing` removed from the provider Test row's `disabled`                                                                       | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | stories `FailedProbeKeepsTheDefault`, `LocalPickerEmptyOnStoredProvider`, `ToggleFollowsAStoredBackendChange`, `StaleLocalCommitReadsAsSaved`, `HeldProbeDisablesTheCard`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Both `applyTest` guards removed; the row's value as `stored < nativeDim ? stored : null` (an out-of-range value reading native); the idle gate on the stored model's row; the picker's initial draft `''`                                                                    | `components/compounds/embedder-default-card.tsx` and `components/embedder/effective-dim-picker.tsx`                                                                                                                                                | stories `TestResultForAnOldDefaultIsDropped`, `StoredDimAboveNativeReadsTheSuggestion`, `FailedPickHidesTheStoredModelsRow`, `StoredDimOffTheLadderOpensCustom`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| The pending dimension write read straight from the stored value; the reset effect without its pending, notice and run resets                                                                                                                                                 | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | stories `EffectiveDimWriteFailureShowsInline`, `ModelChangeDropsAHeldDimWrite`, `ModelChangeClearsADimWriteNotice`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `\|\| probe.status === 'running'` removed from `holdOpen`; the `init` kind in `probeOutcome`'s catch as `call`; the `else toast.error(…)` deleted; the switch fallback removed from the focus handoff                                                                        | `components/app-settings/matryoshka-editor.tsx`                                                                                                                                                                                                    | stories `AHeldProbeShowsItsLineAndHoldsTheEditor`, `AThrowingProbeShowsAnInitFailure`, `AWriteFailingAfterTheEditorClosedToasts`, `FocusStaysInTheEditorWhenProbeNowDisables`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The unset label as `windowChipLabel(8192)`; the pre-write focus call removed; the after-close toast removed                                                                                                                                                                  | `components/app-settings/input-window-editor.tsx`                                                                                                                                                                                                  | stories `UnsetShowsNoFigure`, `FocusStaysInTheEditorWhileSaving`, `AWriteFailingAfterTheEditorClosedToasts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `wireDirty={false}` passed in place of `providerDraftTouchesWire(provider, draft)`                                                                                                                                                                                           | `components/app-settings/provider-card.tsx`                                                                                                                                                                                                        | stories `ProbeNowWaitsForASavedKey`, `ProbeNowWaitsForSavedHeaders`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `onCloseAutoFocus={keepFocusInAnotherDialog}` removed, then the guard made to always `preventDefault` (the settled `RowEditor` option)                                                                                                                                       | `components/app-settings/row-editor.tsx`                                                                                                                                                                                                           | stories `OpeningTheWindowEditorClosesTheMatryoshkaEditor`, `ClosingReturnsFocusToTheChip`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `removed[key] = null` dropped; the `.sort` dropped                                                                                                                                                                                                                           | `lib/actions/settings/model-overrides.ts`                                                                                                                                                                                                          | `stores the input window, then clears it and keeps the embedding flag`; `stores the Matryoshka editor’s switch and rungs beside the embedding flag`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Every probe failure mapped to `EmbedderInitError`                                                                                                                                                                                                                            | `components/story-settings/memory-panel.tsx`                                                                                                                                                                                                       | story `ReindexNowCallProbeFailureToastsActionFailed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| The `commitProviderEmbedderDefault` commit with the probe failed; the run-time probe's record skipped; `resolveStoryEmbedder` probing twice (the reviewer's E2E runs)                                                                                                        | `lib/actions/settings/embedder.ts`, `lib/pipeline/definitions/blocking-embed.ts`                                                                                                                                                                   | E2E `provider-embedder.spec.ts`: `a failed probe commits nothing; Retry probes again and commits` (its `the stored default is untouched` check); `probes once, first, then completes and stores the dimension` (its `the run-time probe stored the dimension` and `exactly one probe` checks)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The mock's one-shot flag kept, the vector seeded from text plus index, the default dimension 4, a failed request not recorded, `dim + 1` served                                                                                                                              | `e2e/harness/mock-llm.ts`                                                                                                                                                                                                                          | in `scripts/mock-llm/harness-embeddings.test.ts`: `fails the next request once with the armed status, recording it`, `answers one vector per input, in input order, with the CORS headers`, `answers /embeddings 404 until the opt-in, recording nothing`, `reaches the app as a call failure on an armed 400, with no retry`, `parses through the app's provider embed call at the served dimension`                                                                                                                                                                                                                                                                                                                                                                                                      |
| `holdOpen={false}`; a `stale` store no longer closing the editor; the open-counter check dropped; Clear's `disabled={false}`; the `try`/`catch` around `onWrite` removed; the `save()` validity guard removed                                                                | `components/app-settings/input-window-editor.tsx`                                                                                                                                                                                                  | stories `AHeldSaveRefusesAnOutsideClose`, `AStaleStoreClosesItAsSaved`, `AWriteLandingAfterAReopenLeavesTheNewEditorOpen` and `AWriteFailingAfterAReopenToasts`, `ClearIsOffWhileASaveRuns`, `ARejectingWriterKeepsItOpen`, `RefusesAFraction`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `...batchLimits.held.keys()` deleted from `sectionIds`; the held-only `BatchLimitSection` branch replaced with `null`                                                                                                                                                        | `components/app-settings/providers-panel.tsx`                                                                                                                                                                                                      | `keeps a dirty batch limit’s save section after its provider leaves the store`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The embedding gate always true; `error={batchError}` removed from the batch row; the help text removed; the summary inverted                                                                                                                                                 | `components/app-settings/provider-card.tsx`                                                                                                                                                                                                        | stories `BatchLimitIsAbsentOnANativeCard`, `BatchLimitOnACompatibleCard`, `BatchLimitSummaryShowsTheStoredFigure`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The blank-draft clause dropped from the ladder-key sync (CodeRabbit's first finding)                                                                                                                                                                                         | `components/embedder/effective-dim-picker.tsx`                                                                                                                                                                                                     | story `CapabilitiesChangeSeedsABlankOpenDraft`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The catch of the record's throw replaced by a catch-all `return PROVIDER_REMOVED` (the final review)                                                                                                                                                                         | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `rejects with AppSettingsStaleStoreError, the dimension in the row, when the store re-read fails (C2)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `abortSignal` dropped from each of the two composed embeds (the final review)                                                                                                                                                                                                | `lib/embedder-swap/app-deps.ts`                                                                                                                                                                                                                    | `hands both embeds' provider calls the provider, the caller's signal and the run's action id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The native rebuild's `body` stream removed (the old `rebuildResponse` restored, and its `if` made `if (false)`); `!bodyless` dropped from that `if`; `rebuilt.body == null` dropped from it                                                                                  | `lib/ai/transport/fetch.ts`                                                                                                                                                                                                                        | in `lib/ai/transport/fetch.native.test.ts`: `parses an embedding reply in full, and logs the body it read`, `parses a non-streamed generation reply in full`, `keeps a refusal's JSON body for the SDK's error`; `hands back a 204 with no body`; in `lib/ai/transport/fetch.test.ts`: `keeps the platform's own body on a rebuilt response that has one`                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| The stale error from the dimension step swallowed, the call returning ok (the final review); the default's commit skipped in that catch                                                                                                                                      | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `rejects stale with the default written when the commit’s own re-read fails too`; `moves the default and resolves ok when the row holds the dimension and the store re-reads` in `lib/actions/settings/embedder.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `writeMatryoshka` called with `'zz'` for the row's id; `maxInputTokens` passed as `undefined`; `writeInputWindow` called with `'zz'` for the row's id (the final review)                                                                                                     | `components/app-settings/model-section.tsx`                                                                                                                                                                                                        | story `EmbeddingRowWiresItsEditorsToItsModel` in `components/app-settings/model-list.stories.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The `setTestState(IDLE_TEST)` reset removed from `runProviderCommit`; its `testRun` bump removed (the final review)                                                                                                                                                          | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | stories `FailedPickDropsTheStoredModelsTestResult` (the reset) and `InFlightTestDoesNotLandAfterAPick` (the bump) in `components/compounds/embedder-default-card.stories.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `batchLimitDirty` as the trimmed-digits comparison (`08192` over a stored `8192` dirty)                                                                                                                                                                                      | `components/app-settings/batch-limit-draft.ts`                                                                                                                                                                                                     | `is clean for %j over a stored 4096` in `batch-limit-draft.test.ts`; `is clean for a draft whose digits differ but whose figure is the stored one`, `drops a held limit that only re-spells the stored figure once its provider leaves` in `use-batch-limit-drafts.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| The editors' close made unconditional after an `ok` or `stale` write; the switch comparison replaced by `true`; the draft comparison replaced by `true`                                                                                                                      | `components/app-settings/input-window-editor.tsx`, `components/app-settings/matryoshka-editor.tsx`                                                                                                                                                 | stories `AnEditDuringAHeldSaveKeepsTheEditorOpen`, `AnEditDuringAHeldClearKeepsTheEditorOpen`, `AnEditDuringAHeldResetKeepsTheEditorOpen`, `FlippingTheSwitchDuringAHeldSaveKeepsTheEditorOpen`, and the `...OnStale` pair, in the two editors' stories                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `if (run === localRun.current)` removed from the local pick; the toggle's `localRun` bump removed                                                                                                                                                                            | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | stories `ALateLocalFailureDoesNotReplaceALaterPicksOutcome`, `ALateLocalFailureAfterABackendToggleShowsNothing`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| The blank checks reverted to `=== ''` in the parser and absent from the option builder; the provider-id check removed                                                                                                                                                        | `components/compounds/embedder-default-options.ts`                                                                                                                                                                                                 | `offers no row for a blank model id, listed or custom`, `reads %s as no pick`, `nonBlankId`, `offers nothing under a blank provider id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `shownEffectiveDim` reading an out-of-range stored value as native                                                                                                                                                                                                           | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | story `StoredDimAboveNativeReadsTheSuggestion`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The guard's `CASE WHEN` made `1`; the endpoint clause deleted; the stale throw after a landing; a rehydrate that doesn't throw; the default's ops dropped from the batch                                                                                                     | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `commitProviderEmbedderDefault (probe, then commit)` → `when the dimension record cannot re-read the store (C2)`: `writes nothing and reports the endpoint changed when the row does not hold the dimension`, `writes nothing when the endpoint moves after the record landed and the read-back fails`, `moves the default and resolves ok ...`, `rejects stale with the default written ...`                                                                                                                                                                                                                                                                                                                                                                                                              |
| `lastIndexOf('@') + 1` as `0`; the authority regex as `([^/]*)`; the collision threshold as `> 2`; the listed-providers count as every eligible provider                                                                                                                     | `components/compounds/embedder-default-options.ts`                                                                                                                                                                                                 | `shows no credentials, path, query or fragment of the endpoint`, `stops the host at a query or fragment with no path`, `suffixes each colliding group with its endpoint host and port`, `does not suffix a name whose twin offers no embedding model`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| The same-label ordinal threshold as `> 5` (two same-name same-host groups left alike)                                                                                                                                                                                        | `components/compounds/embedder-default-options.ts`                                                                                                                                                                                                 | `numbers groups that still share a label after the host, in provider order`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The stale-pick lift's `status === 'stale'` guard made never true                                                                                                                                                                                                             | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | story `AStaleStoreCatchingUpWithThePickClearsTheNotice`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The recovery guard's endpoint comparison made always true                                                                                                                                                                                                                    | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `writes nothing when the endpoint moves after the record landed and the read-back fails`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The record's stale branch confirming nothing (always rethrowing); its confirmation inverted                                                                                                                                                                                  | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `reports the endpoint changed, storing nothing, when a failed read-back and re-read leave no dimension at the probed endpoint`; `rejects with AppSettingsStaleStoreError, the dimension in the row, when the store re-read fails (C2)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| The final label pass's taken-label test made `false` (a provider named like a numbered group merging into it)                                                                                                                                                                | `components/compounds/embedder-default-options.ts`                                                                                                                                                                                                 | `keeps the final labels unique when a provider is named like a numbered group`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The commit's stale result kept when the live store already holds the pick                                                                                                                                                                                                    | `components/compounds/embedder-default-card.tsx`                                                                                                                                                                                                   | story `AStoreRefreshedBeforeTheStaleResultLeavesNoStaleNotice`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The recovery guard's row-side endpoint normalization removed (the respelling before and after the record)                                                                                                                                                                    | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `moves the default when the endpoint gained a trailing slash before the dimension record`, `... after the dimension record`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The confirming read's failure counted as confirmed                                                                                                                                                                                                                           | `lib/actions/settings/embedder.ts`                                                                                                                                                                                                                 | `reports the endpoint changed, not stale, when the confirming read of a stale record also fails`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### Records

- **Desktop check.** 2026-12-17, dev slot 2, run against the E2E
  harness mock's `/embeddings` route (`serveEmbeddings({ dim: 768 })`,
  a scratch launcher beside the dev mock), not a real server: a second
  OpenAI-compatible provider, `Embed mock`, with the dummy key
  `sk-manual-redaction-check-7-12` and the embedding id
  `manual/embed-768`; generation stayed on the seeded provider and
  `pnpm mock`. Memory card: after the pick the card showed "Checking the
  model's dimension…" with `Test embedder` disabled, then kept the pick
  with no error and `Test embedder` enabled. The stored default read
  `["provider", "prov_93b256d8-…", "manual/embed-768"]` and the
  provider's cached entry held `embeddingDim` 768. A new Adventure story
  and one turn: the turn's run was `per-turn` with `action_id`
  `act_c89e2847-…`. The call log held three `/embeddings` calls: the
  card's probe and the creation drain's embed of the lead, both with
  `actionId: null`, and the turn's retrieval embed carrying the turn's id;
  every `authorization` read `***`. After `Clear model cache` the cached
  entry was gone and the default stayed. The next turn (`act_1b44e7c7-…`)
  made two calls under its id, the probe first, then the retrieval
  embed; the reply appeared and the dimension read 768 again. The call
  log snippet's by-name `__r('lib/diagnostics/core/store.ts')` threw
  `Requiring unknown module` in this Metro build, so the run looked the
  numeric id up through `__r.getModules()` by `verboseName`. Optional
  check: after another `Clear model cache`, Story Settings → Memory →
  `Switch embedder` on a seeded local-embedder story, picking
  `manual/embed-768` enabled `Re-index this story` and stored 768 again. The mock logged
  one `embedder health check` for the dialog; a second one in the same
  log came later from the Android pick. The mock answers too fast to
  catch the dialog's probing line, and the run cancelled before any
  re-index.
- **Android check.** 2026-12-17, the slot's AVD, on the x86_64 debug APK
  rebuilt for the first run (the installed one predated 7.10). The
  first run failed on the app: the Memory card showed "Checking the
  model's dimension…", then "The embedder started but the test embed
  failed." with
  `APICallError: Invalid JSON response ← JSONParseError … Text: .`,
  though the mock answered 200 with the vectors, and a turn
  ended in the "The embedder failed, so memory retrieval couldn't run."
  card. The cause and its fix are under
  [Developer decisions](#developer-decisions) → **The capture wrapper's
  native rebuild is fixed in this slice**. The re-run after the fix, the
  same APK with Metro serving the fixed bundle, against the harness
  mock's `/embeddings` and `pnpm mock` over `adb reverse`: with the
  stored default cleared and the provider's cached models emptied in the
  device database (a `Clear model cache` tap in the app first did not
  take: the pulled database still held `embeddingDim 768`, and what
  went wrong is unexplained, so the action itself is unchecked on
  Android), and the embed calls passed through a 4 s delay proxy
  so the probing line could be caught, picking `manual/embed-768` showed
  "Checking the model's dimension…" with the picker and `Test embedder`
  disabled, then kept the pick with no error, `Test embedder` enabled and
  the effective-dim row listing `768 dim (native)`. The stored default
  read `manual/embed-768` on `prov_b07770b9-…`. A turn on a creative story
  whose embedder is that provider model: the reply appeared, then the
  suggestions, with no embedder card. The call log held the pick's
  probe (`/embeddings`, 200, no action id), the turn's retrieval embed
  (`/embeddings`, 200, `act_3ef4218e-…`), the streamed narrative call and
  a non-streamed `/chat/completions` (200) under the same id.
  `adb logcat -d -s ReactNativeJS` was empty, since this run's JS console
  went to Metro; Metro's log held no `AbortSignal`, `TypeError`,
  `retrieval.embed_failed`, `pipeline.phase_failed` or
  `pipeline.run_aborted`, only `provider.catalog_refresh_failed` warns
  for the embed mock, which serves no `/models`.
- **Wizard Memory cost on Android.** A provider default with a
  Matryoshka override (128, 256, 512) and a native 768: the disclosure
  listed those rungs, `768 dim (native)` and `Custom…`, with 512
  suggested. With `Custom…` selected, its numeric field focused and `3`
  typed, collapsing the disclosure left the soft keyboard up (it
  switched to the text layout), moved focus to the Title field, and
  typing then went to the Title, not to the hidden field. The hidden
  field kept `3`, and the header read `3 dim` throughout.
- **E2E.** The whole dev suite passed at `630c4f766`: 291 passed, 3
  skipped (the existing environment-conditional skips). It includes the
  four specs: `provider-embedder` 2, `embedder-swap` 1,
  `retrieval-embed-failure` 2, `embedding-upgrade-prompt` 3.
- **With Milestone 7b / 7c.** 7b.2, 7b.3 and 7c.8 had not landed, so
  those criteria did not apply.
