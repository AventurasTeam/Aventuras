# Story Settings → Memory Embedder Block & Conditional Status

- **Date:** 2026-12-01
- **Status:** Integrated (2026-12-01)
- **Follow-up:** `Story Settings → Memory embedder block vs canon (M7.2)`
  ([`docs/followups.md`](../followups.md#ux), lifted from
  [`docs/implementation/roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding))
- **Scope:** Reconciling the shipped `MemoryPanel`
  (`components/story-settings/memory-panel.tsx`) against
  [`story-settings.md → Memory tab`](../ui/screens/story-settings/story-settings.md#memory-tab),
  [`story-settings.html`](../ui/screens/story-settings/story-settings.html),
  [`retrieval.md → Model swap UX`](../memory/retrieval.md#model-swap-ux),
  and [`model-management.md → Staleness UI`](../memory/model-management.md#staleness-ui).

---

## Context & Problem

Slice 3.1b introduced `MemoryPanel` as the per-story embedder resolution
surface (with unconditional stale count, raw model id, `Switch embedder`,
and `Re-index this story now`), and Slice 4.4 seated it in `MemoryKnobsPanel`'s
`embedder` slot unchanged. That left four concrete divergences between code
and canon:

1. **Split vs inline staleness status:** `story-settings.md` put
   `Embedding status` in a separate conditional section below
   `Keyword retrieval` with its own `[Switch embedder]` button, whereas
   `MemoryPanel` renders `{{count}} row(s) pending re-embed.` unconditionally
   (including `"0 rows pending re-embed."` when healthy) inside the `Embedder`
   section.
2. **Stale-count scope drift:** `story-settings.md` described staleness as
   "when the active branch has stale embedding rows", whereas
   `refreshEmbeddingStatus` (`lib/embedder-swap/app-deps.ts:521-534`),
   `embeddingStatusStore`, `StoryStatusPill`, `countStoryEmbeddableRows`,
   `startSwap`, and `reindexStory` all operate **story-wide across all
   branches** of the story.
3. **Missing metadata fields & provider health blind spot:** `story-settings.md`
   lists four display fields (backend, display name / provider + raw model id,
   local resolved execution provider, conditional `effectiveDim`), whereas
   `MemoryPanel` renders only the raw `embedding_model_id` and checks only
   `resolveEmbedderConfig` (which misses deleted or non-embedding providers
   and has no loading guard while `useInstalledModels` resolves).
4. **Missing `Re-index this story now` in UI canon:** `retrieval.md`
   (lines 678–692) and `parked.md` already canonize the confirm-gated
   standalone `Re-index this story now` button, and `MemoryPanel` ships it
   with `ReindexConfirmDialog`, but `story-settings.md` and
   `story-settings.html` omit it — and `MemoryPanel` does not disable it when
   the story's current embedder is unresolvable.

---

## Approaches Considered

### Approach 1 (Chosen) — Single cohesive `Embedder` section with pure display & health view-model

Fold the conditional status banner directly into `Embedder` (`MemoryPanel`),
keep all four canon metadata fields, keep confirm-gated `Re-index this story now`
alongside `Switch embedder` (disabling `Re-index` when the current embedder
is broken/loading), and remove the separate `Embedding status` section below
`Keyword retrieval`.

- **Pros:** Zero duplicate `Switch embedder` buttons; zero layout jump between
  healthy and stale/broken states; broken-config-with-zero-stale-rows surfaces
  immediately beside `Switch embedder`; single self-contained slot outside
  `useStorySettingsSection`.
- **Cons:** Removes the `story-settings.md#embedding-status` heading (verified
  zero inbound links across `docs/` outside `roadmap.md`'s deferral note).

### Approach 2 — Self-contained `Embedding status` alert card with its own `Switch embedder` CTA

Render `model-management.md`'s boxed staleness sketch verbatim (including its
own `[Switch embedder]` button) either inside or below `Embedder`.

- **Cons:** Places two `[Switch embedder]` buttons 16 px apart whenever stale
  or broken, or forces hiding the main button while stale and shifting layout.

---

## Design

### 1. Display fields, EP provenance, and `resolveStoryEmbedderDisplay`

All four canon metadata fields live at the top of `Embedder`, computed by a
pure view-model helper (`resolveStoryEmbedderDisplay`) so every state is
deterministic in unit tests and Storybook:

- **Backend badge:** Monospace `local` or `provider` badge from
  `settings.embeddingBackend`.
- **Model label + raw id:**
  - `local`, curated catalog model: `catalogEntry.displayName` (e.g.,
    `MiniLM-L6 (lightweight)`) paired with monospace `settings.embedding_model_id`
    when distinct.
  - `local`, non-catalog (`hf-id` / `custom-import`) or unrecognized id:
    monospace `settings.embedding_model_id` alone.
  - `provider`: `provider.displayName` (or muted `"Removed provider"` when
    absent from `providers`) paired with monospace `settings.embedding_model_id`.
  - Blank / missing model id (`no-model`): muted `"No model configured"`.
  - The same human-friendly `modelLabel` (catalog display name when curated,
    otherwise `provider.displayName · modelId` or raw `modelId`) is passed to
    `ReindexConfirmDialog` and the staleness headline.
- **Resolved execution provider (`local` backend only):**
  - Extend `InstalledModelInfo` (settled in
    [`2026-11-30-local-embedder-manifest-health-and-dim-source.md`](./2026-11-30-local-embedder-manifest-health-and-dim-source.md))
    with optional `runtimeEp?: { ep: ExecutionProvider; source: 'catalog' | 'user' }`,
    read opportunistically from `<model-dir>/runtime.json` during the existing
    `listInstalled` directory scan (absent or malformed `runtime.json` leaves
    `runtimeEp` undefined without marking the install corrupt).
  - Pure helper `resolveExecutionProvider(installed, catalogEntry, platform)`
    (platform derived from `Platform.OS` on mobile and `window.native.platform`
    from `electron/preload.ts` on desktop, mapped to `CatalogModelEntry['default_ep']`
    keys):
    1. `installed?.runtimeEp` present → `<ep> (override)` if
       `source === 'user' && catalogEntry != null`; `<ep> (selected at import)`
       if `source === 'user' && catalogEntry == null`; `<ep> (catalog default)`
       if `source === 'catalog'`.
    2. Else `catalogEntry != null` → `<catalogEntry.default_ep[platform]> (catalog default)`.
    3. Else `installed != null` → `cpu (default)`.
    4. Else (uninstalled non-catalog model, or `installed === null` while
       inventory is loading) → omit the EP line.
  - Hidden for `provider` stories; read-only here (per-story EP override stays
    parked; editing lives in App Settings · Embedding models).
- **Effective dim row (conditional, read-only):**
  - Renders only when `settings.embeddingBackend === 'provider' && settings.effectiveDim != null`
    (local backends never truncate and `resolveEmbedderConfig` ignores
    `effectiveDim` on `local`).
  - Native dim lookup via `resolveModelCapabilities(providerId, modelId, providers)?.embeddingDim`:
    - When `nativeDim != null && nativeDim > effectiveDim`:
      `<N> dim (truncated from <native> dim, Matryoshka)`.
    - Fallback when `nativeDim == null` or `nativeDim <= effectiveDim`:
      `<N> dim (Matryoshka)`.
  - Hint: `"Locked at story creation"` (not re-picked inside `Switch embedder`,
    per [`2026-11-30-matryoshka-assertion-and-dim-ladder.md`](./2026-11-30-matryoshka-assertion-and-dim-ladder.md)).

### 2. Conditional status banner, health pre-flight, and action / swap states

- **Story-wide staleness scope:** Stale counts (`refreshEmbeddingStatus`),
  confirm row counts (`countStoryEmbeddableRows`), and swaps/re-indexes
  operate across **all branches** of the story. `story-settings.md` is updated
  from "active branch" to "this story" (across all of its branches).
- **Pure health check (`resolveStoryEmbedderHealth`, no network calls):**
  - **Loading guard (`backend === 'local' && installed === null`):** returns
    `broken ('no-model')` if `embedding_model_id` is blank; otherwise returns
    `loading` so tab open never flashes a false `"model removed"` warning.
  - **Resolved (`installed !== null` for local, immediate for provider):**
    runs `resolveEmbedderConfig(settings, appDefaults, { installedLocal: installed, providerDim, matryoshkaSupported })`
    (`'no-model' | 'no-provider' | 'model-not-installed' | 'model-files-missing' | 'missing-local-integration'`).
    When `backend === 'provider'` and `resolveEmbedderConfig` succeeds, also
    checks provider structure against `providers`:
    - `'provider-missing'` — `embedding_provider_id` absent from `providers`
    - `'provider-cannot-embed'` — `!providerTypeSupportsEmbedding(provider.type)`
    - `'provider-missing-endpoint'` — `!providerHasEmbeddingEndpoint(provider)`
- **Conditional status banner (inline between metadata rows and action row):**
  - **Hidden when healthy:** `staleTotal === 0 && health.state !== 'broken'`.
    Removes the unconditional `"0 rows pending re-embed."` line.
  - **Shown when `staleTotal > 0` OR `health.state === 'broken'`:**
    - Headline:
      - `staleTotal > 0`: `{{count}} row(s) pending re-embed under {{modelLabel}}.`
      - `staleTotal === 0 && health.state === 'broken'`: `Current embedder unavailable.`
    - Reason line:
      - `'no-model'` → `"No embedding model configured."`
      - `'no-provider'` → `"No embedding provider configured."`
      - `'provider-missing'` → `"Configured provider was removed."`
      - `'provider-cannot-embed'` → `"Configured provider does not support embeddings."`
      - `'provider-missing-endpoint'` → `"Configured provider has no embedding endpoint."`
      - `'model-not-installed'` → `"Model is not installed on this device."`
      - `'model-files-missing'` → `"Model install is damaged."` (`corruptMeta`) or
        `"Model files missing: {{files}}."`
      - `'missing-local-integration'` → `"Local model integration is unavailable."`
      - `health.state === 'ok'` (with `staleTotal > 0`) → `"Embed failures — retrying automatically."`
      - `health.state === 'loading'` (with `staleTotal > 0`) → reason omitted until inventory resolves.
    - No duplicate `Switch embedder` button inside the banner.
- **Action row & live swap states:**
  - **`Switch embedder`** (primary): opens `SwapDialog` (ready local models +
    usable app-default provider embedder). Disabled during in-flight
    generation, pending swap marker, or active progress; stays **enabled**
    when `health.state === 'broken'`.
  - **`Re-index this story now`** (`variant="secondary"`): confirm-gated via
    `ReindexConfirmDialog` (story-wide row count fetched on open; runs
    `reindexStoryNow` preserving locked `effectiveDim`). Disabled during
    in-flight generation, pending swap marker, active progress, **OR when
    `health.state === 'broken'` (with `disabledReason` steering to
    `Switch embedder`) OR `health.state === 'loading'`**.
  - **Active progress (`progress != null`):** inline
    `"Re-indexing {{done}} / {{total}}"` + `Cancel` below the action row.
  - **Interrupted swap (`settings.embedding_swap_target != null && progress == null`):**
    inline `memory-swap-pending` recovery card below the action row with
    open-time target pre-flight + inline `lastErrorByStory[storyId]` +
    `Resume` / `Cancel switch` (settled in
    [`2026-11-30-local-embedder-manifest-health-and-dim-source.md`](./2026-11-30-local-embedder-manifest-health-and-dim-source.md)).
    Pending-swap state is surfaced via `disabledReason` on the disabled buttons
    and the card itself rather than a duplicate `"A switch is already pending"`
    text line.
  - **Save-session independence:** `MemoryPanel` stays outside
    `useStorySettingsSection`; swap, re-index, relabel, and keep commit
    immediately via the embedder engine.

---

## Adversarial Checks Verified

1. **Inbound anchors:** Grepped `docs/` for `#embedding-status` and
   `Embedding status`. Zero canonical docs link to
   `story-settings.md#embedding-status` (only `roadmap.md:753`'s deferral note);
   `app-settings.md:751` mentions `Story Settings · Memory · Embedding status`
   in prose and will be updated to `Story Settings · Memory · Embedder`.
2. **Platform detection for catalog `default_ep`:** Verified
   `electron/preload.ts:9` (`types/native.d.ts:6`) already exposes
   `window.native.platform: NodeJS.Platform`; paired with `Platform.OS` on
   mobile, no new preload IPC is needed.
3. **`effectiveDim` on `local` stories:** `resolveEmbedderConfig` ignores
   `effectiveDim` on `local`, and `retrieval.md` excludes local models from
   Matryoshka truncation, so gating the `Effective dim` row on
   `settings.embeddingBackend === 'provider' && settings.effectiveDim != null`
   guards against malformed settings JSON.
4. **Mid-swap crash while current model is removed:** If the story's current
   model is broken AND `embedding_swap_target` is set, the inline banner shows
   the current model's unavailable/stale state, both action-row buttons disable
   for the pending swap, and the `memory-swap-pending` card directly beneath
   keeps `Resume` (pre-flighted against the _target_) and `Cancel switch`
   immediately usable — no trap.
5. **Real catalog model id in wireframe:** `lib/embedder/catalog-data.json`
   uses `Xenova/all-MiniLM-L6-v2` (`displayName: "MiniLM-L6 (lightweight)"`),
   not `Xenova/all-MiniLM-L6-v2-q8`; `story-settings.html` will be aligned.
6. **`ReindexConfirmDialog` label parity:** `memory-panel.tsx:372` passes raw
   `settings.embedding_model_id` as `modelLabel`; passing the view-model's
   human-friendly `modelLabel` keeps the confirm dialog consistent with the
   panel.
