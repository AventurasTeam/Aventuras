# Matryoshka user-assertion contract, dim ladder, and unprobed-dim tightening

**Status:** Integrated (2026-11-30)
**Date:** 2026-11-30
**Scope:** Settle the M7.1 manual Matryoshka capability-assertion and user-supplied dim-ladder contract (removing the hardcoded `[512, 1024, 2048]` fallback), park the optional rank-preservation sweep, tighten unprobed-dim escape hatches once probing is mandatory before selection, and align cross-model swap `effectiveDim` behavior across docs and wireframes.
**Resolves:** [`docs/followups.md → Matryoshka user-assertion contract and dim ladder (M7.1)`](../followups.md#data-model).

## Context & problem

OpenAI-compatible `/models` endpoints do not advertise Matryoshka representation learning (MRL) support, and probing by sending `dimensions: N` is a false-positive trap: any server that naively slices a non-MRL model's vector passes the probe while silently destroying retrieval quality. True MRL verification requires rank-correlating pairwise similarity matrices across a probe set against a judgment threshold, which is statistical rather than a safe automatic boolean.

Three coupled M7.1 gaps follow from moving to an explicit user-assertion contract:

1. **No editor for `matryoshkaDims` & fabricated fallback ladder:** [`app-settings.md`](../ui/screens/app-settings/app-settings.md#models--split-by-capability) currently treats `🪆` (`matryoshkaSupported`) as a 1-click boolean toggle and says the badge is the only knob on the Providers tab, leaving users with nowhere to enter `matryoshkaDims`. Meanwhile `dimLadder` (`components/wizard/memory-cost-logic.ts`) falls back to `FALLBACK_LADDER = [512, 1024, 2048]`, fabricating rungs nobody asserted and potentially offering dimensions at or above the model's native dimension.
2. **Unprobed-dim escape hatches & duplicate native radio:** `validateCustomDim` skips its `above-native` check and `clampEffectiveDim` leaves values untouched whenever `embeddingDim` is absent, creating a representable failure cell where an unprobed provider with `effectiveDim > native` writes to the clamped native family while query-read resolves `effectiveDim`. Additionally, `dimLadder` does not exclude `nativeDim`, so a ladder ending in `nativeDim` renders duplicate `<nativeDim> dim` and `Native` radios in `MemoryCostDisclosure`, and `EmbedderDefaultCard` currently saves provider defaults before probing `embeddingDim`.
3. **Downstream & cross-model swap drift:** `MemoryCostDisclosure` seeds only from `suggestedDim(ladder, platform)` and ignores `app_settings.default_story_settings.effectiveDim`. `resolveStorySwapConfig` and `setEmbeddingTargetOp` drop `effectiveDim` only when swapping to `local`, leaving a cross-model swap onto a non-Matryoshka or smaller-dim provider model able to truncate it silently; and [`story-settings.md`](../ui/screens/story-settings/story-settings.md#embedder) contradicts [`retrieval.md`](../memory/retrieval.md#edge-cases) by claiming `[Switch embedder]` lets users re-pick `effectiveDim`.

## Approaches considered

- **Approach A (Chosen) — Dedicated Matryoshka Popover/Sheet on `🪆` + strict user-asserted ladder:** Clicking `🪆` on an Embedding model row in App Settings → Providers opens a Popover (desktop/tablet) / Sheet (phone) matching the Text model Context window editor (`patterns/overlays.md`), holding the enable switch, assertion disclaimer, native-dim status + inline `Probe now`, required comma/space-separated `Supported dimensions` input, and `Save` / `Reset to detected` or `Clear`. Deletes `FALLBACK_LADDER`, enforces strictly `< nativeDim` rungs once probed, mandates probing before provider-embedder selection, and parks the rank-preservation sweep until user signal.
- **Approach B (Rejected) — Inline expandable sub-row inside the model list:** Participates in the Providers tab save bar with no overlay, but breaks symmetry with Context window and introduces variable-height rows inside virtualized model lists (`View all` on large gateway catalogs).
- **Approach C (Rejected) — Bare `🪆` boolean toggle + separate `dims` chip:** Preserves 1-click toggling on `🪆`, but either allows a broken "enabled with no dims" intermediate state or forces clicking `🪆` to open the `dims` popover anyway, adding redundant chrome for a power-user feature.

## Settled design

### 1. Data model, ladder contract, and unprobed-dim tightening

- **Storage (`app_settings.providers[].capabilityOverrides[modelId]`):** Reuses the sibling `capabilityOverrides` map settled in [`2026-11-29-provider-metadata-overrides-and-window-target.md`](./2026-11-29-provider-metadata-overrides-and-window-target.md). `cachedModels[].capabilities` stores detected/probed facts only (`embeddingDim`, plus any future catalog-detected `matryoshkaSupported` / `matryoshkaDims`); user assertions live in `capabilityOverrides[modelId]` (`matryoshkaSupported?: boolean`, `matryoshkaDims?: number[]`), surviving refreshes and endpoint wipes and applying equally to `customModelIds`.
- **Schema tightening:** Narrow `matryoshkaDims` in both `providerCapabilitiesSchema` and `modelCapabilityOverridesSchema` (`lib/db/app-settings/app-settings-schema.ts`) to `z.array(z.number().int().positive()).optional()`.
- **Atomic enable/disable/reset semantics:**
  - **Enable:** requires at least one valid positive integer rung (deduplicated, sorted ascending). When `embeddingDim` is known, every rung must satisfy `1 <= d < embeddingDim` (native is always offered separately). Stores only keys differing from `detected` and prunes empty per-model override objects.
  - **Disable:** deletes `override.matryoshkaDims` (never retains orphaned custom rungs behind a disabled flag); writes explicit `matryoshkaSupported: false` when `detected?.matryoshkaSupported === true`, or deletes `override.matryoshkaSupported` otherwise (pruning empty entries).
  - **Reset to detected / Clear:** deletes both `matryoshkaSupported` and `matryoshkaDims` from `capabilityOverrides[modelId]` via explicit SQLite `json_patch` `null` tombstones in a dedicated settings action helper, then prunes empty objects.
  - `resolveModelCapabilities` continues merging `{ ...detected, ...override }`.
- **Ladder derivation (deleting `FALLBACK_LADDER`):**
  - Delete `FALLBACK_LADDER = [512, 1024, 2048]` and lift the pure helpers (`dimLadder`, `disclosureVisible`, `suggestedDim`, `validateCustomDim`, `clampEffectiveDim`, `storagePreviewBytes`) into a shared module consumed by both Wizard Step 5 and App Settings · Memory.
  - `dimLadder(capabilities)` returns `[]` when `capabilities?.matryoshkaDims` is absent or empty; otherwise returns sorted, unique positive integers filtered strictly to `d < capabilities.embeddingDim` whenever `embeddingDim` is known (eliminating duplicate `<nativeDim>` + `Native` radios).
  - `suggestedDim(ladder, platform)` keeps its platform rule (`null` on desktop; smallest rung `>= 512` on mobile, else `Math.max(...ladder)`).
- **Tightening unprobed-dim escape hatches:**
  - `disclosureVisible(settings, capabilities)` requires all four: `embeddingBackend === 'provider'`, `capabilities?.matryoshkaSupported === true`, `capabilities?.embeddingDim != null`, and `dimLadder(capabilities).length > 0`.
  - `validateCustomDim(raw, nativeDim)` requires a known `nativeDim` (returning `{ ok: false, reason: 'unprobed' }` defensively if absent) and enforces `1 <= dim < nativeDim` (values `>= nativeDim` reject with inline copy directing the user to `Native` for `nativeDim` itself).
  - `clampEffectiveDim(effectiveDim, nativeDim)` returns `null` (native) whenever `effectiveDim == null`, `nativeDim == null`, or `effectiveDim >= nativeDim`.
- **Rank-preservation sweep:** parked in [`docs/parked.md`](../parked.md#matryoshka-rank-preservation-sweep) (`Matryoshka rank-preservation sweep`) until user signal; v1 ships manual assertion only.

### 2. Providers tab editor UI (`App Settings → Providers → Embedding models`)

- **`🪆` badge as a Popover/Sheet trigger:** On every embedding model row (`cachedModels` classified as embedding and `customModelIds` classified as embedding), clicking `🪆` opens a **Popover** (desktop/tablet) / **Sheet** (phone) per [`overlays.md`](../ui/patterns/overlays.md) — matching Text models' **Context window** chip rather than 1-click toggling like `🧠`/`⚙`/`🔧`. Saves independently via its own buttons (does not dirty the Providers tab save bar).
- **Badge visual states:**
  - **detected-on** (filled): `Matryoshka · <rungs> (detected)`.
  - **user-on** (filled, marked): `Matryoshka · <rungs> (set by you)` — or a warning state/tooltip when `embeddingDim` is known and all configured rungs are `>= embeddingDim`.
  - **off** (outline): `Matryoshka — click to configure`.
  - **user-off** (outline, marked): `Matryoshka disabled by you — click to configure`.
- **Popover / Sheet anatomy:**
  - **Header:** model id + `Matryoshka truncation`.
  - **Native dim row:** shows `Native dim: <N> (probed)` when cached, or `Native dim: not probed` + inline `Probe now` button (`probeProviderEmbeddingDim` with `dim: null, truncation: null`). On success, persists `embeddingDim` immediately and re-validates draft rungs; on failure, surfaces the typed error inline without closing or losing draft input. Disabled with `"Save provider changes before probing"` when the provider card has unsaved endpoint or API-key edits.
  - **Enable switch + disclaimer:** `Supports Matryoshka truncation` (`SwitchRow`) with muted warning copy (_"Only enable if this model was trained for Matryoshka representation learning. Truncating a non-Matryoshka model silently degrades retrieval quality."_).
  - **Supported dimensions input** (shown when switch is on): text input (`e.g. 256, 512, 1024`), seeded from effective `matryoshkaDims`, parsing comma- and/or whitespace-separated positive integers (deduplicated and sorted ascending on save).
    - Inline validation (gates `Save`): empty → `"Enter at least one dimension."`; non-integer / `≤ 0` → `"Enter positive whole numbers separated by commas."`; known `embeddingDim` with any rung `≥ embeddingDim` → `"Each dimension must be smaller than native (<N>). Native is always included automatically."`; unprobed with valid positive integers → saves allowed with muted hint `"Native dim isn't probed yet — dimensions ≥ native will be ignored once probed."`.
    - Reopening a popover whose offline-entered rungs were later invalidated by a probe immediately displays the `<N>` inline error so the user can edit or prune them.
  - **Footer actions:** primary `Save` (disabled while invalid or unchanged); state-dependent secondary action when a user override exists: `Reset to detected` (when detected Matryoshka data exists) or `Clear` (when none exists).

### 3. Downstream consumers, mandatory probing, runtime truncation, and edge cases

- **Mandatory probe-before-select:** Selecting a provider embedding model in **App Settings → Story Defaults → Memory** (`EmbedderDefaultCard`) or the **Story Settings swap picker** runs `ensureProviderEmbeddingDim` **before** committing/proceeding, showing inline probing state and blocking selection with the typed `EmbedderInitError` / `EmbedderCallError` on failure. Switching App Default backend to `local` or switching to a different `(providerId, modelId)` clears `defaultStorySettings.effectiveDim` so a prior model's truncation dim never leaks onto another model.
- **App Settings · Memory & Wizard Step 5:** Both render the shared radio group when `disclosureVisible` is true: rungs from `dimLadder(capabilities)` (`< nativeDim`), `<nativeDim> dim (native)` with its storage preview (never duplicated), and `Custom…` (`1 <= dim < nativeDim`). Storage preview stays storage-only (`dim × 4 × 2,250` for 30 chapters; no latency preview). At wizard load (while `!effectiveDimTouched`), pre-selection checks `app_settings.default_story_settings.effectiveDim` first (when `1 <= d < nativeDim`) before falling back to `suggestedDim(ladder, platform)`. `Finish` clamps via tightened `clampEffectiveDim` (`null` when `!disclosureVisible`, `nativeDim == null`, or `effectiveDim >= nativeDim`).
- **Runtime truncation (`lib/embedder/service.ts`, `resolve-config.ts`):** Unchanged single `EmbedderTruncation = { effectiveDim, serverSide }` shape (`serverSide = matryoshkaSupported === true`). Disabling `matryoshkaSupported` on a model with existing truncated stories preserves those stories' locked `effectiveDim` and sets `serverSide = false`, switching them to pure client-side `slice(0, effectiveDim) + l2Normalize` without invalidating stored vec0 tables.
- **Cross-model swap & `customModelIds` probe durability:**
  - On a cross-model swap (`target.modelId !== story.embedding_model_id || target.backend !== story.embeddingBackend`), `resolveStorySwapConfig` resolves `effectiveDim = null` whenever the target is `local`, non-Matryoshka (`caps.matryoshkaSupported !== true`), or `nativeDim <= story.effectiveDim`, and Phase 2 (`setEmbeddingTargetOp`) drops `stories.settings.effectiveDim` whenever `targetConfig.truncation === null` so Phase 1 and Phase 2 can never diverge. Same-model re-index keeps the story's locked `effectiveDim`.
  - On same-endpoint `/models` refreshes, `normalizeModelCatalog` preserves cached probed `embeddingDim` entries for IDs present in `provider.customModelIds` so app-launch refreshes do not wipe probed dims for custom embedding models (endpoint edits and `Clear model cache` still wipe them cleanly).
  - Align [`story-settings.md`](../ui/screens/story-settings/story-settings.md#embedder) and [`story-settings.html`](../ui/screens/story-settings/story-settings.html) with [`retrieval.md`](../memory/retrieval.md#edge-cases): in v1, `effectiveDim` is set at story creation (seeded from App Settings · Memory default) and locked thereafter, not re-picked inside `[Switch embedder]`.

## Adversarial pass notes

- **Phase-1 / Phase-2 swap divergence (`lib/embedder-swap/app-deps.ts`, `lib/embedder-swap/engine.ts`, `lib/db/stories/settings-ops.ts`):** Verified `setEmbeddingTargetOp` currently clears `effectiveDim` only on `target.backend === 'local'`, while `resolveStorySwapConfig` always copies `...settings` (`effectiveDim` intact). Without dropping `effectiveDim` when swapping cross-model to a non-Matryoshka or smaller-dim provider model (and syncing Phase 2's deletion with `targetConfig.truncation === null`), Phase 1 could silently truncate a non-Matryoshka model or leave `stories.settings.effectiveDim` disagreeing with the staged vec0 family.
- **Custom embedding model `embeddingDim` wiped on refresh (`lib/ai/catalog.ts`, `lib/actions/settings/providers.ts`):** Verified `recordProviderEmbeddingDim` inserts a synthetic `cachedModels` entry for a `customModelIds` id, while `normalizeModelCatalog` drops every `existing` entry absent from `/models`. Same-endpoint refreshes must preserve probed `embeddingDim` for `customModelIds` so staggered launch refreshes do not strip their probed dim and break `disclosureVisible` / `embedderReadDim`.
- **Existing doc & wireframe drift caught:**
  - `docs/ui/screens/app-settings/app-settings.md:721` still said `storage / latency preview` despite `wizard.md` and `retrieval.md` specifying storage-only.
  - `docs/ui/screens/story-settings/story-settings.md:591-597` and `story-settings.html:938` claimed `[Switch embedder]` re-picks `effectiveDim`, contradicting `retrieval.md:893-896` and `roadmap.md:494-495`.
  - `docs/ui/screens/app-settings/app-settings.html:828` showed `mxbai-embed-large` on Ollama with a detected-on `cap-badge on` and no Matryoshka popover sample.
- **Pattern `Used by` & `parked.md` check:** Adding the Matryoshka Popover/Sheet adds a new consumer to [`docs/ui/patterns/overlays.md`](../ui/patterns/overlays.md); `docs/parked.md` has no conflicting Matryoshka entries (`Unset affordance for optional story-settings keys` remains consistent).

## Integration plan

- [`docs/memory/retrieval.md`](../memory/retrieval.md):
  - `Capability flags — provider-side`: replace the "badge itself is the only knob" / fabricated fallback ladder assumptions with the user-assertion Popover/Sheet contract, mandatory ≥ 1 rung `< nativeDim` once probed, `dimLadder` deleting `[512, 1024, 2048]`, `disclosureVisible` four-part gate, tightened `validateCustomDim` / `clampEffectiveDim`, mandatory probe-before-select, `customModelIds` probed-dim retention across same-endpoint refresh, and cross-link to the parked rank-preservation sweep.
  - `Matryoshka effective dim → Edge cases`: document `serverSide = false` client-side fallback when disabling Matryoshka on existing stories, offline-entered rungs invalidated after probe, and cross-model swap dropping `effectiveDim` when targeting local / non-Matryoshka / `nativeDim <= effectiveDim`.
- [`docs/data-model.md`](../data-model.md):
  - `App settings storage`: tighten `matryoshkaDims` annotation to positive integers `< nativeDim` (user-asserted via `capabilityOverrides`, required ≥ 1 rung when enabled, no fabricated fallback ladder) and note same-endpoint refresh preserves probed `embeddingDim` for `customModelIds`.
- [`docs/ui/screens/app-settings/app-settings.md`](../ui/screens/app-settings/app-settings.md) & [`app-settings.html`](../ui/screens/app-settings/app-settings.html):
  - `Models — split by capability`: separate `🪆` from 1-click Text boolean toggles; specify the Matryoshka Popover/Sheet anatomy, offline editing + `Probe now`, validation rules, `Save` / `Reset to detected` / `Clear`, and warning state for stale offline rungs; remove the `[512, 1024, 2048, native]` fallback prose.
  - `STORY DEFAULTS → Memory`: add mandatory probe-before-select on provider model pick, clearing `defaultStorySettings.effectiveDim` on model/backend switch, `disclosureVisible` gate (`embeddingDim` known + ≥ 1 rung `< nativeDim`), and fix `storage / latency preview` → `storage preview`.
  - Wireframe `app-settings.html`: mark Ollama's `mxbai-embed-large` `🪆` badge as `user-on` (set by you), add an interactive Matryoshka Popover sample mirroring the Context window popover, and update the Embedding models footnote.
- [`docs/ui/screens/wizard/wizard.md`](../ui/screens/wizard/wizard.md) & [`wizard.html`](../ui/screens/wizard/wizard.html):
  - `Memory cost — Matryoshka effective dim`: update visibility gate (`embeddingDim` probed + ≥ 1 rung `< nativeDim`), remove `[512, 1024, 2048, native]` fallback, document app-default `effectiveDim` pre-selection before platform suggestion, tighten `Custom…` bound to `1 ≤ N < native_dim` (pointing to `Native` for `native_dim`), and note tightened `Finish` clamping.
- [`docs/ui/screens/story-settings/story-settings.md`](../ui/screens/story-settings/story-settings.md) & [`story-settings.html`](../ui/screens/story-settings/story-settings.html):
  - `Embedder`: align locked-at-creation wording with `retrieval.md` (no per-swap `effectiveDim` re-pick in v1; cross-model swap drops `effectiveDim` when targeting local / non-Matryoshka / smaller-dim provider).
- [`docs/ui/patterns/overlays.md`](../ui/patterns/overlays.md):
  - `Used by`: add `App Settings · Matryoshka truncation` beside `App Settings · Context window`.
- [`docs/parked.md`](../parked.md):
  - `Parked-until-signal`: add `Matryoshka rank-preservation sweep`.
- [`docs/followups.md`](../followups.md):
  - Remove the resolved **Matryoshka user-assertion contract and dim ladder (M7.1)** item.
- [`docs/implementation/roadmap.md`](../implementation/roadmap.md):
  - Mark both M7.1 deferrals (`Matryoshka support is not detectable, so M7 should let the user assert it` and `Tighten the unprobed-dim escape hatches once M7 makes probing mandatory`) settled with pointers to this exploration record and canonical sections.
