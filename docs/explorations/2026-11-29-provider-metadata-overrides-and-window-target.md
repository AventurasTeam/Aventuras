# Provider detected-value staleness, capability overrides, and failure-entry model target

**Status:** Integrated (2026-11-29)
**Date:** 2026-11-29
**Scope:** Settle three coupled M7.1 provider-metadata contracts before Milestone 7 promotion: detected-value staleness on endpoint edits and refreshes, explicit-`false` capability overrides, and persisting `modelRef` on failure entries and cut-off marks for `Set window` plus provider-qualified truncation toast copy.
**Resolves:** [`docs/followups.md → Provider detected-value staleness, explicit-false overrides, and failure-entry model target (M7.1)`](../followups.md#data-model).

## Context & problem

Three M7.1 provider-metadata gaps were raised across M3–M5 reviews and lifted into [`docs/followups.md`](../followups.md):

1. **Stale detected values:** `normalizeModelCatalog` (`lib/ai/catalog.ts`) keeps prior `contextWindow` and `toolCalling` whenever a `/models` refresh omits them (so unloaded llama.cpp router models do not lose `meta.n_ctx`). However, editing a provider's `endpoint` leaves old-server `cachedModels` intact (contaminating matching model IDs on the new server with stale `contextWindow`, `toolCalling: false`, and probed `embeddingDim`), and on the same endpoint a router restarted with a larger `n_ctx` while unloaded can lock itself out pre-send with no way to drop the stale figure.
2. **Explicit-`false` overrides vs detected metadata:** `normalizeModelCatalog` layers `...detectCapabilities(id)` before `...existing.capabilities`, requiring explicit `false` to turn off `/embed/i` detection, while `toolCalling` and `contextWindow` are overwritten by fresh catalog values. Mixing user overrides into `cachedModels[].capabilities` conflicts with wiping `cachedModels` on endpoint changes, prevents rendering **detected-on** vs **user-overridden-on** badge states once M7.1 adds catalog capability adapters, and leaves `customModelIds` unable to carry capability flags.
3. **Missing `modelRef` on persisted failure entries and cut-off marks + unattributed truncation toast:** `systemFailure` and `cutOff` (`lib/db/story-entries/entry-metadata.ts`) omit `providerId` and `modelId`, so `useSystemEntryActions` and `ReaderSurface` withhold `Set window` across turn, pass, and close failures and `ai_reply` window cut-off notices. Meanwhile `ensureTruncationNotice` (`lib/boot/bootstrap.ts`) ignores `TruncationNotice.providerId`, so the same model ID on two providers reads like a duplicate toast and carries no `Set window` action.

## Approaches considered

- **Approach A (Chosen) — Separate detected (`cachedModels`) from user overrides (`capabilityOverrides` + existing `contextWindowOverrides`):** `cachedModels[].capabilities` holds server-detected and probed facts only; a new `capabilityOverrides?: Record<string, ModelCapabilityOverrides>` sibling map beside `contextWindowOverrides` holds all user-authored capability overrides (explicit `true`/`false`, `matryoshkaDims`, `maxInputTokens`). Endpoint edits wipe `cachedModels` + `cachedAt` atomically while preserving user overrides, `customModelIds`, and `favoriteModelIds`. Works uniformly for `cachedModels` and `customModelIds`, gives the UI clean two-layer badge state, and requires zero migration of shipped `contextWindowOverrides`.
- **Approach B (Rejected) — Unified `modelOverrides` replacing `contextWindowOverrides`:** Slightly tidier schema (one override map per provider instead of two), but forces renaming/migrating the already-shipped `contextWindowOverrides` field across schema, runtime, tests, and canon docs for marginal gain.
- **Approach C (Rejected) — Keep mixed `cachedModels[].capabilities` + add `toolCallingOverrides`:** Smallest diff against `normalizeModelCatalog`'s current comment, but breaks clean endpoint-change cache wipes (destroying user-edited flags), cannot distinguish detected-on vs user-overridden-on badges once catalog adapters detect `reasoning`/`structuredOutput`, and leaves `customModelIds` unable to carry non-`toolCalling` capability flags.

## Settled design

### 1. Provider metadata schema, capability override layer, and explicit-`false` contract

- **Storage on `ProviderInstance` (`lib/db/app-settings/app-settings-schema.ts`):**
  - `cachedModels[].capabilities` stores **detected and probed facts only** (`contextWindow`, `toolCalling`, `embedding`, `embeddingDim`, plus future catalog-adapter detected flags). User edits never mutate `cachedModels[].capabilities`, except the explicit per-model `Clear detected` action in Section 2.
  - Add sibling **`capabilityOverrides?: Record<string, ModelCapabilityOverrides>`** beside existing `contextWindowOverrides?: Record<string, number>`:
    ```ts
    type ModelCapabilityOverrides = {
      reasoning?: boolean
      structuredOutput?: boolean
      toolCalling?: boolean
      embedding?: boolean
      taggedBlockReliable?: boolean
      matryoshkaSupported?: boolean
      matryoshkaDims?: number[]
      maxInputTokens?: number
    }
    ```
  - `contextWindow` stays in `contextWindowOverrides`; `embeddingDim` remains server-probed only (never user-overridden).
  - `maxInputTokens` (user-supplied embedder window, never detected) writes to `capabilityOverrides[modelId]` in M7.1 so it survives endpoint wipes and works on `customModelIds`.
- **Resolution (`resolveModelCapabilities`):** looks up `detected = cachedModels.find(modelId)?.capabilities` and `override = capabilityOverrides[modelId]` (guarded with `Object.hasOwn` against prototype keys, matching `generationWindow`), returning `undefined` when both are absent and `{ ...detected, ...override }` otherwise. Legacy DB rows holding `maxInputTokens` or flags inside `cachedModels[].capabilities` continue to resolve with zero migration. All consumers — runtime (`preflight.ts`, `per-turn.ts`, wizard, embedder-swap, `embedderInputWindow`), Providers-tab Text/Embedding split, Memory-tab embedder picker (`embedder-default-card.tsx`), and `ProviderModelPicker` (`models-panel-state.ts`) — read through `resolveModelCapabilities`.
- **Explicit-`false` rule & minimal-override toggle semantics:**
  - Disabling a detected-on capability writes an **explicit `false`** in `capabilityOverrides[modelId][flag]` so catalog refreshes never re-enable it. Absent key means _inherit detected_; empty per-model override objects are pruned.
  - **2-state flags (`reasoning`, `structuredOutput`, `embedding`, `matryoshkaSupported`):** clicking flips the effective boolean; if the resulting value equals `detected` (or `false` when `detected` is `undefined`), delete the override key; otherwise write explicit `true` or `false`.
  - **3-state `toolCalling`:** when `detected === undefined`, cycles `unknown` (no override) → `user-on` (`true`) → `user-off` (`false`) → `unknown` (delete key); when `detected === true`, toggles `detected-on` ↔ `user-off` (`false`); when `detected === false`, toggles `detected-off` ↔ `user-on` (`true`).
  - **Badge visual states:** `detected-on` (filled), `user-on` (filled, marked), `detected-off` / unset (outline), `user-off` (outline, marked), and `unknown` (`toolCalling` only, dashed outline).
- **SQLite write contract:** `updateProvider` uses RFC 7386 `json_patch` (`jsonMergeArrayElementById`), which merges nested objects rather than removing omitted keys and rejects `null` under Zod optional schemas. Key deletions inside `capabilityOverrides`, `contextWindowOverrides`, or `cachedModels[].capabilities` must use dedicated action helpers that replace the parent map or emit explicit SQLite `json_patch` `null` tombstones.

### 2. Detected-value staleness lifecycle

- **Endpoint change → atomic cache wipe:** Whenever a provider's normalized endpoint `normalizeEndpoint(ep) = (ep ?? '').trim().replace(/\/+$/, '')` changes — including adding, modifying, or clearing an optional endpoint override on a native provider — `updateProvider` removes `cachedModels` and `cachedAt` (via explicit `null` in the SQLite `json_patch` payload; clearing an optional endpoint likewise removes `endpoint`) in the same transaction. User-authored `contextWindowOverrides`, `capabilityOverrides`, `customModelIds`, and `favoriteModelIds` are preserved. The provider's entries in the in-memory truncation-toast `notified` set are cleared.
- **Unsaved-form guard:** If a catalog fetch runs against an edited endpoint that differs from the saved `provider.endpoint`, `normalizeModelCatalog` is called with `existing = undefined` so old-endpoint detected values never merge into the new endpoint's catalog.
- **Same-endpoint refresh (`normalizeModelCatalog`):** Fresh published values (`contextWindow`, `toolCalling`, and future catalog-adapter flags) overwrite prior detected values; omitted fields keep prior detected values (`contextWindow`, `toolCalling`, probed `embeddingDim`), preserving unloaded llama.cpp router models. Unlisted models are dropped from `cachedModels`; user overrides are untouched. Keeping `...detectCapabilities(id)` before `...existingById.get(id)?.capabilities` preserves legacy pre-M7.1 rows while new overrides live in `capabilityOverrides`.
- **Same-endpoint staleness escape hatches:**
  1. **Per-model override (primary):** set `contextWindowOverrides[modelId]` or toggle the capability badge (`capabilityOverrides[modelId]`).
  2. **Per-model `Clear detected` in the context-window popover:** when a model has a detected `contextWindow` and no user override, the popover shows `Server reports <N>` beside a secondary **`Clear detected`** action that deletes `cachedModels[i].capabilities.contextWindow` (returning the model to `ctx ?` so a router can load it and report its new `meta.n_ctx`). When a user override is active, the popover keeps `Reset to detected` (when detected exists) or `Clear` (when none exists).
  3. **Provider-level `Clear model cache` in the provider `⋯` menu:** non-destructive action (no confirm dialog) that clears `cachedModels` and `cachedAt` on that provider (and its truncation-toast `notified` entries) while preserving user overrides, favorites, and custom model IDs — one-click recovery after swapping local servers on the same URL.

### 3. Failure-entry & cut-off mark model target (`systemFailure` & `cutOff`) and `Set window` routing

- **Persisted schema additions (`data-model.md → Entry metadata shape`, `lib/db/story-entries/entry-metadata.ts`):**
  - `systemFailure.modelRef?: { providerId: string; modelId: string }` — written by `failureMetaOf` whenever `error.kind === 'context-window'` or `error.kind === 'reply-cut-off'`, automatically covering turn, pass, and close failure entries (`toSystemFailureMeta`, `toPassFailureMeta`, `toCloseFailureMeta`).
  - `cutOff.modelRef?: { providerId: string; modelId: string }` — optional on the `cause: 'max-output' | 'window'` `z.strictObject` arm (retaining optional `fromOverride?: true` on that arm so pre-M7.1 `window` rows written by `per-turn.ts` keep parsing strictly). `cutOffMark` writes `modelRef` (and omits `fromOverride`) on `cause === 'window'` only.
  - Both fields are authored, never inherited, untranslated, carried across fork/export/backup, and removed with `cutOff` on content edit.
- **`Set window` target resolution across surfaces:**
  - **System failure entry** (`kind === 'context-window'`, or `kind === 'reply-cut-off' && failure === 'window'`): `failure.modelRef`, else (pre-M7.1 row) live `resolveModel(profileFixSlot(failure))`, else bare Providers tab.
  - **`ai_reply` cut-off notice** (`cutOff.cause === 'window'`): per-entry `cutOff.modelRef` (routed via an entry-scoped `onSetWindow(modelRef)` callback on `ReaderSurface` and across the expo-dom reader bridge, guarded by `guardEdit` + `leaveStory`), else (pre-M7.1 row) live `resolveModel('narrative')`, else bare Providers tab.
  - **Suggestion strip failure** (`context-window` or `reply-cut-off` with `cause === 'window'`): in-memory `error.providerId` / `error.modelId`.
  - **Story Settings · Memory** (unknown window) and **Truncation toast**: `{ providerId, modelId }` directly.
- **Shared deep-link route & graceful degradation:**
  - All `Set window` actions push `/settings?tab=providers&providerId=<encoded>&modelId=<encoded>&edit=window` (or `/settings?tab=providers` when a legacy entry has no resolvable target).
  - App Settings · Providers consumes the deep-link params once on landing:
    1. Provider exists and `modelId` is in Text models (`cachedModels` not classified as embedding, or `customModelIds`): expand provider card, expand Text models (and `View all` if not pinned), scroll to `modelId`, and open its context-window Popover/Sheet.
    2. Provider exists and `modelId` is not in Text models (removed on refresh, uncached, or flagged `embedding: true`): expand provider card and show an informational toast naming the model and provider.
    3. Provider no longer exists: land on Providers tab and show an informational toast (`"That provider is no longer configured"`).

### 4. Truncation cross-check toast provider name & `Set window` action

- **Provider-qualified copy (`ensureTruncationNotice` in `lib/boot/bootstrap.ts`):** look up `provider = appSettingsStore.getAppSettings().providers.find((p) => p.id === providerId)` and use `provider?.displayName.trim()`. When non-empty, render `"{{model}} on {{provider}} may have dropped part of the prompt: it counted {{reported, number}} tokens where about {{estimate, number}} were sent. Set its context window."`; when missing or blank, fall back to the model-only string rather than printing a raw `providerId`.
- **`Set window` action & guard-safe navigation:** attach `{ label: t('common:setWindow'), onPress }` to `toast.warning(...)`. Keep `lib/boot/` free of `expo-router` imports by invoking a root navigation handler registered from `app/_layout.tsx`. Extend `OverlaySurface` (`hooks/use-overlay-surface.ts`, `lib/stores/ui/chapter-overlays.ts`) so story-scoped routes register `guardLeave` alongside their unsaved-edit `guard` — ensuring tapping `Set window` on a global toast mid-run or mid-edit runs both guards before navigating to App Settings, while non-story routes push directly.
- **Dedupe reset:** endpoint changes and `Clear model cache` clear that `providerId`'s entries from `notified` in `lib/ai/truncation-check.ts`.

## Adversarial pass notes

- **SQLite RFC 7386 `json_patch` vs Zod (`lib/actions/settings/json-write.ts`):** verified `updateProvider` validates with `providerInstanceSchema.partial().parse(patch)` and passes the result to `json_patch`. Deleting `cachedModels`/`cachedAt`/`endpoint` on endpoint change or removing keys inside `capabilityOverrides`/`contextWindowOverrides` cannot rely on omitted keys or Zod-parsed `null`; explicit SQLite `json_patch` `null` tombstones or map replacement in dedicated action helpers is required.
- **`useOverlaySurface` gap (`hooks/use-overlay-surface.ts`):** verified `useOverlaySurface` registers only the unsaved-edit guard (`guardEdit` / `session.requestLeave`), not `guardLeave` (`useStoryLeaveGuard`). Global toast navigation therefore needs `guardLeave` registered on `OverlaySurface` for story routes so tapping `Set window` mid-close does not bypass `Cancel & leave`.
- **`cutOff` `z.strictObject` legacy rows (`lib/db/story-entries/entry-metadata.ts`, `lib/pipeline/definitions/per-turn.ts`):** verified pre-M7.1 `cutOffMark` wrote `fromOverride: true` on `cause: 'window'`. Keeping `fromOverride?: true` tolerated on the `max-output | window` strict arm avoids breaking persisted pre-M7.1 entries.
- **Reader DOM bridge (`components/reader/reader-document-types.ts`, `components/reader/reader-surface.tsx`):** verified `ReaderSurface` currently passes a single `cutOffFixLabel` + `onFixCutOff()` for all `ai_reply` cards; `window` cut-off notices require a per-entry `onSetWindow(modelRef)` path across the DOM bridge.
- **Parked/followup check:** `docs/parked.md` entries (`Calibrating the token estimate per model`, `A per-provider switch for stream usage`, `Pre-filling the embedder's window from the catalog`) remain consistent with zero contradictions.

## Integration plan

- [`docs/data-model.md`](../data-model.md):
  - `App settings storage`: add `capabilityOverrides?: Record<string, ModelCapabilityOverrides>` beside `contextWindowOverrides`, clarify `cachedModels[].capabilities` is detected/probed-only, document explicit-`false` override semantics and endpoint-change cache wipe.
  - `Entry metadata shape`: add optional `modelRef?: { providerId: string; modelId: string }` to `cutOff` (`max-output | window` arm, written on `window` only) and `systemFailure` (`context-window` and `reply-cut-off`), plus prose notes in **Cut-off mark**.
- [`docs/architecture.md`](../architecture.md):
  - `The window figure` & `Detection`: document endpoint-change wipe of `cachedModels`/`cachedAt` (preserving overrides), same-endpoint preservation + `Clear detected` / `Clear model cache` escape hatches, and `capabilityOverrides[modelId].toolCalling` replacing the "lives beside the detected value" placeholder.
  - `Truncation cross-check`: add provider display name (with model-only fallback), `Set window` guard-safe navigation, and dedupe reset on endpoint change / cache clear.
- [`docs/memory/chapter-close.md`](../memory/chapter-close.md):
  - `Tool calling`: name `capabilityOverrides[modelId].toolCalling`, explicit `false`, endpoint-change wipe, and `Clear model cache`.
- [`docs/memory/retrieval.md`](../memory/retrieval.md):
  - `Capability flags — provider-side`: note `capabilityOverrides[modelId]` carries user-supplied overrides (`maxInputTokens`, `matryoshkaSupported`, `matryoshkaDims`, `embedding`) merged via `resolveModelCapabilities`, while `cachedModels[].capabilities` stays detected/probed-only.
- [`docs/generation-pipeline.md`](../generation-pipeline.md):
  - `Fatal error categories`: note persisted `modelRef` on failure entries and `window` cut-off marks routes `Set window` across restarts.
- [`docs/ui/screens/app-settings/app-settings.md`](../ui/screens/app-settings/app-settings.md) & [`app-settings.html`](../ui/screens/app-settings/app-settings.html):
  - `Models — split by capability`: document `capabilityOverrides`, explicit-`false` rule, 2-state vs 3-state (`toolCalling`) click toggle cycle, and `user-off` marked-outline badge state.
  - `Context window`: document `Clear detected` action when detected-only, plus deep-link landing & degradation rules for `/settings?tab=providers&providerId=...&modelId=...&edit=window`.
  - `Provider menu (⋯)`: add `Clear model cache` action; document endpoint-change cache wipe preserving overrides.
  - Wireframe `app-settings.html`: add `Clear detected` on the detected-only window popover and `Clear model cache` in the provider `⋯` menu.
- [`docs/ui/screens/reader-composer/reader-composer.md`](../ui/screens/reader-composer/reader-composer.md) & [`reader-composer.html`](../ui/screens/reader-composer/reader-composer.html):
  - `Transient pipeline failures`: note `Set window` routes via persisted `modelRef` across turn, pass, and close `context-window` and `window` cut-off entries (with legacy fallback).
  - Wireframe `reader-composer.html`: qualify the truncation toast sample with the provider name (`qwen2.5-coder:32b on Ollama (local)`).
- [`docs/ui/patterns/entry-card.md`](../ui/patterns/entry-card.md):
  - `Cut-off notice`: note `window` notice's `Set window` routes via `cutOff.modelRef` (with legacy fallback).
- [`docs/ui/patterns/toast.md`](../ui/patterns/toast.md):
  - `Used by`: update truncation toast bullet to `once per provider and model per app session`, naming both provider and model.
- [`docs/followups.md`](../followups.md): remove the resolved **Provider detected-value staleness, explicit-`false` overrides, and failure-entry model target (M7.1)** item.
- [`docs/implementation/roadmap.md`](../implementation/roadmap.md): update the M7.1 bullet and the two carried deferrals (`A detected window can go stale and lock a model out`, `A capability editor must store an explicit false`) to mark the contracts settled with pointers to this exploration record and canonical sections.
