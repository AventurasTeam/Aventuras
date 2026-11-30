# Local embedder manifest, missing-files health, and custom-model dim source

- **Date:** 2026-11-30
- **Status:** Integrated (2026-11-30)
- **Scope:** Settle the local embedding model on-disk manifest (`config.json` and external-weights sidecars), `meta.json` / `InstalledModelInfo` dim and prefix source for non-catalog local models, full-manifest health pre-flight in `resolveEmbedderConfig`, session-cache eviction on removal, and `SwapResumeDialog` / `cancelStorySwap` recovery safety for M7.1.
- **Resolves:** [`followups.md → Local embedder custom-import manifest, missing-files health, and custom-model dim source (M7.1)`](../followups.md#data-model) (plus the M7.1 roadmap items at [`roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding): custom-import `config.json`, missing-files health, swap-resume dialog trap, custom-model dim source on `InstalledModelInfo`, and removal cache-eviction contract).

---

## Problem statement

Four M3.1a / M3.1b findings converged on the same local-embedder seam ahead of M7.1:

1. **Manifest mismatch (`model-management.md` / `embedder-download.md` vs desktop runtime).** Custom file import and custom HF-id validation still specify three files (`model.onnx`, `tokenizer.json`, `tokenizer_config.json`), whereas desktop's `@huggingface/transformers` pipeline (`electron/embedder/service.ts`) fatally requires `config.json` alongside them. Mobile (`lib/embedder/local/runtime.native.ts`) loads `model.onnx` with `onnxruntime-react-native` and builds `PreTrainedTokenizer` directly from `tokenizer.json` + `tokenizer_config.json`, so it does not currently read `config.json`. Meanwhile `model-management.md → Storage layout` promises self-contained folders portable across devices.
2. **No dim or prefix source for non-catalog local models.** On-disk `meta.json` stores only `{ id, installedAt }`, and `InstalledModelInfo` (`hooks/use-installed-models.ts`) carries only `{ id, sizeBytes }`. `resolveEmbedderConfig` (`lib/embedder/resolve-config.ts`) reads `localModelDim(modelId)` exclusively from the bundled catalog (`EMBEDDER_CATALOG`), `EmbedderDefaultCard` filters out non-catalog local models, `EmbeddingModelsPanel` iterates only `EMBEDDER_CATALOG.models`, and `lib/embedder/service.ts` (`localPrefix`) throws `EmbedderInitError('No embedder integration registered')` for any local id absent from `EMBEDDER_INTEGRATIONS`.
3. **Missing-files health blind spot.** `listInstalled()` (`electron/embedder/service.ts`, `lib/embedder/local/runtime.native.ts`) checks only `model.onnx` and `meta.json` (ignoring `config.json`, tokenizers, and `*.onnx_data` sidecars), and `resolveEmbedderConfig` never checks on-disk presence at all. A catalog model removed from disk (or missing a file) resolves `ok: true`, stays selectable in pickers, and produces no `modelMissing` reason in `MemoryPanel`.
4. **Swap-resume failure loop & broken cancel guard.** When a pending swap's target cannot embed (files deleted, provider removed, or runtime error), `SwapResumeDialog` (`components/embedder/swap-resume-dialog.tsx`) surfaces no failure reason and keeps `Resume` enabled without distinguishing definitively unresolvable targets from transient runtime failures. Worse, `cancelStorySwap` (`lib/embedder-swap/app-deps.ts:650-651`) calls `resolveStorySwapConfig(storyId, target)` and throws `SwapConfigError` on `!resolution.ok` even though `cancelSwap` never uses `resolution.config` — which would actively block `Cancel switch` once missing files fail resolution.

---

## Approaches considered

### Approach A (Selected) — Self-contained `meta.json` + pure `resolveEmbedderConfig` with `installedLocal` snapshot (and live async wrapper)

- `meta.json` is the single on-disk manifest/metadata source for every installed local model (`catalog`, `hf-id`, `custom-import`), storing `id`, `source`, `installedAt`, smoke-tested `dim`, `files[]`, and (for non-catalog models) optional `documentPrefix` / `queryPrefix`.
- `listInstalled` verifies the full required manifest (`CORE_LOCAL_FILES ∪ meta.files`) and returns `InstalledModelInfo` carrying `dim`, `source`, prefixes, `missingFiles`, and `corruptMeta` so damaged folders remain removable in App Settings instead of leaking disk space silently.
- `resolveEmbedderConfig` stays pure and synchronous by accepting `opts.installedLocal` (sourced from `useInstalledModels` in React renders and pure tests), paired with an async live wrapper (`resolveEmbedderConfigLive`) for imperative/runtime paths that skips disk/IPC entirely when the backend is `'provider'`.

### Approach B (Rejected) — Make `resolveEmbedderConfig` async and probe disk/IPC on every call

Eliminates threading `installedLocal`, but forces every synchronous UI consumer (`MemoryPanel`, `EmbedderDefaultCard`, `resolveEmbedderGate`) into async loading states and issues redundant per-call IPC round-trips instead of reusing the mounted installed-models list.

### Approach C (Rejected) — Store custom local model metadata in SQLite (`app_settings`)

Violates `model-management.md`'s self-contained folder portability invariant, splits truth between SQLite and `<embedders-root>/` (drifting on DB restore, external deletion, or folder copy), and still requires an on-disk manifest check for missing-files health.

---

## Settled design

### 1. Uniform 4-file manifest, `meta.json` schema, and install/import flows

#### Uniform on-disk manifest (desktop + mobile)

Every local embedding model — curated catalog, custom HF-id, or custom file import — requires the same four core files flat in `<embedders-root>/<sanitized-id>/`:

```ts
export const CORE_LOCAL_FILES = [
  'model.onnx',
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
] as const
```

Plus zero or more optional external-weights sidecars (`*.onnx_data`). Because ORT opens `model.onnx` by path and resolves protobuf-referenced external weights by their embedded filename (`electron/embedder/service.ts:146-152`, `lib/embedder/local/runtime.native.ts:133-135`), the ONNX graph file is normalized to `model.onnx` on disk while any `*.onnx_data` sidecar **keeps its original protobuf-referenced basename** (e.g. `model_quantized.onnx_data`) and is recorded verbatim in `meta.files`.

Requiring `config.json` on mobile as well as desktop keeps one manifest contract, one import/validation UI, and cross-device folder portability.

#### `meta.json` schema

Written atomically at the end of install/import, only after smoke-test validation succeeds:

```ts
export type LocalModelSource = 'catalog' | 'hf-id' | 'custom-import'

export type LocalModelMeta = {
  id: string // canonical '<namespace>/<model>'
  source: LocalModelSource
  installedAt: number // epoch ms
  dim: number // positive integer verified by smoke-test
  files: string[] // required filenames on disk (4 core + any *.onnx_data sidecars)
  documentPrefix?: string // non-catalog only; defaults to '' when absent
  queryPrefix?: string // non-catalog only; defaults to '' when absent
}
```

- **Legacy compatibility:** Existing curated installs whose `meta.json` holds only `{ id, installedAt }` backfill `source: 'catalog'`, `dim: entry.dim`, and `files: Object.keys(entry.files)` in memory from `EMBEDDER_CATALOG` — no forced re-download.
- **Immutability:** `dim` and prefixes are locked at install/import time. Changing a prefix alters the model's vector space, so prefixes are not editable in place on an installed model (changing requires `Remove` + re-import, or importing under a new id and swapping affected stories).
- **Id validation & collision rules (custom import / HF-id):** User-supplied ids must match `<namespace>/<model>` with safe segment characters (`^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`, rejecting `..`, leading/trailing dots, and path separators). Collision checks compare `sanitizeModelDirName(candidateId)` (lowercased `/` → `--`) against both every existing directory under `<embedders-root>` (including damaged/`corruptMeta` folders) and every curated `EMBEDDER_CATALOG` entry so a custom import cannot shadow a catalog entry or inherit `EMBEDDER_INTEGRATIONS`.

#### Install & import flow updates

- **Curated catalog:** Unchanged file set (catalog entries already require all 4 core files + sidecars). After SHA256 verification, the install-time smoke-test verifies `smoke.dim === entry.dim` before writing `meta.json` (`source: 'catalog'`, `dim: entry.dim`, `files: Object.keys(entry.files)`). Prefix fields are omitted from `meta.json`; curated entries continue to resolve prefixes strictly from `EMBEDDER_INTEGRATIONS[id]`.
- **Custom HF-id (`From HuggingFace id…`):**
  - Repo validation requires an ONNX graph (`model.onnx` or `onnx/model.onnx` / quantized ONNX export), `config.json`, `tokenizer.json`, and `tokenizer_config.json` (plus auto-detected companion `*.onnx_data` sidecars alongside the graph). Missing any of the 4 core files enters `validation-failed` listing the absent filenames.
  - The EP-picker / confirmation step adds a collapsed `Advanced` disclosure with optional `Document prefix` and `Query prefix` text inputs (default empty, preserved **verbatim without trimming trailing whitespace**, since models like EmbeddingGemma use space-terminated prefixes such as `'title: none | text: '`) plus a muted note that v1 uses mean pooling + L2 normalization.
  - After download + SHA256 computation, runs smoke-test embed under the picked EP to validate execution and measure native `dim` (must be a positive integer). Writes `.attestation`, `runtime.json`, and `meta.json` (`source: 'hf-id'`, `dim`, `files`, prefixes).
- **Custom file import (`Import custom files…`):**
  - User selects the 4 required core files (`model.onnx` or another `*.onnx` graph normalized to `model.onnx`, `config.json`, `tokenizer.json`, `tokenizer_config.json`) plus any optional `*.onnx_data` external-weights sidecar(s) (preserving sidecar basenames).
  - Confirmation state shows model id, picked file list + sizes, `Execution provider` picker, and the same collapsed `Advanced` disclosure (`Document prefix`, `Query prefix`, verbatim whitespace, mean-pooling + L2-norm note).
  - On `Import`: copies files into `<embedders-root>/<sanitized-id>/` (cleaning up on failure), runs smoke-test embed under the picked EP to confirm execution and learn native `dim`, computes SHA256s, and writes `.attestation`, `runtime.json`, and `meta.json` (`source: 'custom-import'`, `dim`, `files`, prefixes). No `LICENSE.txt` is written.

---

### 2. `InstalledModelInfo`, full-manifest scan, `resolveEmbedderConfig`, and consumers

#### `InstalledModelInfo` (shared across Electron bridge, native runtime, and hooks)

```ts
export type InstalledModelInfo = {
  id: string
  source: LocalModelSource
  sizeBytes: number
  installedAt: number
  /** Positive integer dim from meta.json (or catalog backfill); null when corrupt/missing. */
  dim: number | null
  /** Non-catalog models' prefixes; undefined for catalog entries (which read EMBEDDER_INTEGRATIONS). */
  documentPrefix?: string
  queryPrefix?: string
  /** Missing required filenames from CORE_LOCAL_FILES ∪ meta.files; empty = manifest intact. */
  missingFiles: string[]
  /** True when meta.json exists on disk but fails parse or lacks valid required metadata. */
  corruptMeta?: boolean
}

export function isInstalledModelReady(info: InstalledModelInfo): boolean {
  return (
    info.missingFiles.length === 0 &&
    !info.corruptMeta &&
    info.dim != null &&
    Number.isInteger(info.dim) &&
    info.dim > 0
  )
}
```

#### Full-manifest scan in `listInstalled` (Electron main + native)

For each subdirectory in `<embedders-root>`:

1. **No `meta.json`:** skip. `meta.json` is the atomic commit marker of an install, so in-flight or aborted partial downloads never appear as installed or corrupt.
2. **`meta.json` exists and parses:**
   - If legacy curated (`id` in `EMBEDDER_CATALOG` and missing `source` / `dim` / `files`), backfill `source: 'catalog'`, `dim: entry.dim`, and `files: Object.keys(entry.files)` in memory.
   - Check file existence for every entry in `CORE_LOCAL_FILES ∪ meta.files` (deduplicated). Collect absent filenames in `missingFiles`.
   - If non-catalog and `dim` is missing or not a positive integer, set `dim: null` and `corruptMeta: true`.
3. **`meta.json` exists but fails JSON parse or schema validation:** do not abort scanning other directories; emit `{ id: dirName.replaceAll('--', '/'), source: 'custom-import', sizeBytes, installedAt: 0, dim: null, missingFiles: <missing CORE_LOCAL_FILES>, corruptMeta: true }` so App Settings · Embedding models still exposes the folder for `Remove` rather than silently stranding hundreds of megabytes on disk.

#### Pure `resolveEmbedderConfig`, prefix threading, and live async wrapper

- **Signature:** `resolveEmbedderConfig(story, app, opts)` takes `opts.installedLocal: readonly InstalledModelInfo[]` (typed as required on `opts` whenever `resolveEmbedderConfig` may resolve a local backend so TypeScript prevents callers from omitting the on-disk check).
- **Failure reasons (`EmbedderConfigFailureReason`):**
  - `'no-model'` | `'no-provider'` (unchanged)
  - `'model-not-installed'` — local `modelId` absent from `installedLocal` (replaces `'unknown-local-model'`; covers un-downloaded/removed catalog models and removed custom imports uniformly)
  - `'model-files-missing'` — local `modelId` matches an entry in `installedLocal` (exact `id` match, or `sanitizeModelDirName` match for `corruptMeta` entries) that fails `isInstalledModelReady`, carrying `missingFiles: string[]` and `corruptMeta?: boolean`
  - `'missing-local-integration'` — catalog model is ready on disk but has no `EMBEDDER_INTEGRATIONS[modelId]` entry (preserves the catalog prefix safety net loudly at resolution time)
- **Local `EmbedderConfig` arm:** gains `documentPrefix: string` and `queryPrefix: string`:
  - Curated models resolve prefixes strictly from `EMBEDDER_INTEGRATIONS[modelId]`.
  - Non-catalog models (`hf-id` / `custom-import`) resolve prefixes from `installed.documentPrefix ?? ''` and `installed.queryPrefix ?? ''`.
  - `lib/embedder/service.ts` reads `intent === 'query' ? config.queryPrefix : config.documentPrefix` directly from `EmbedderConfig` rather than re-querying `EMBEDDER_INTEGRATIONS` inside `embedRaw`.
- **Live async wrapper (`resolveEmbedderConfigLive` / `resolveStorySwapConfigLive`):**
  - Short-circuits with zero disk/IPC work when the resolved backend is `'provider'`.
  - Fetches fresh `await listInstalledLocal()` only when the resolved backend is `'local'`.
  - Used by imperative/runtime callers: `resolveStoryEmbedder` (`lib/pipeline/definitions/blocking-embed.ts`, widened to `async`), `runStagingSwap` and `relabelStory` (`lib/embedder-swap/app-deps.ts`, already `async`), `resolveDrainConfig` (`DrainDeps['resolveConfig']` widened to `EmbedderConfigResolution | Promise<EmbedderConfigResolution>`), and `SwapResumeHost` pre-flight.
  - Preserves the cross-model `effectiveDim` drop rule settled in [`2026-11-30-matryoshka-assertion-and-dim-ladder.md`](./2026-11-30-matryoshka-assertion-and-dim-ladder.md).

#### Removal & session cache eviction

A single `removeInstalledLocal(modelId)` runtime/IPC entry point handles every local model deletion (both healthy and damaged/`corruptMeta` folders):

1. Evicts the in-memory session and tokenizer caches first (`evictPipeline(modelDir)` on desktop, `evictBundle(modelId)` on native) — mechanically enforcing the M3.1a eviction invariant on every removal path.
2. Recursively deletes `<embedders-root>/<sanitized-id>/`.
3. Refreshes installed-models state so App Settings, Story Settings, and the wizard gate update immediately.

#### Consumer updates

- **App Settings · Embedding models (`EmbeddingModelsPanel`):** renders all installed local models — curated and custom (`hf-id` / `custom-import`) — showing `dim`, `sizeBytes`, and source tag for non-catalog entries. Damaged/incomplete folders render with `⚠ Missing files` (naming the missing files) or `⚠ Damaged install`, `Test embedder` disabled, and `Remove…` enabled.
- **App Settings · Memory (`EmbedderDefaultCard`):** local picker lists all **ready** installed models (curated + custom/HF-id; stops dropping non-catalog entries and hides damaged folders); `Test embedder` passes `installed.dim` instead of `getCatalogEntry()?.dim ?? 0`.
- **Story Settings · Memory (`MemoryPanel`):** passes `installed` from `useInstalledModels` to `resolveEmbedderConfig`, surfacing explicit `model removed / not installed` or `model files missing` reasons for missing/damaged local models; local swap candidates include only **ready** installed models.
- **Wizard gate (`resolveEmbedderGate`):** accepts `installedLocal: readonly InstalledModelInfo[]` (replacing `installedLocalIds: readonly string[]`) and delegates to `resolveEmbedderConfig`, allowing ready custom/HF-id models through and blocking damaged folders with `model-files-missing`.

---

### 3. `SwapResumeDialog` pre-flight, inline failure state, and `cancelStorySwap` safety

#### Decouple `cancelStorySwap` from target resolvability

`cancelStorySwap` (`lib/embedder-swap/app-deps.ts:650-651`) currently calls `resolveStorySwapConfig(storyId, target)` and throws `SwapConfigError` on `!resolution.ok`, even though `cancelSwap` never consumes `resolution.config` (it unwinds solely from the swap marker's `targetModelId`, `sourceDim`, and `targetDim`). Removing that dead guard ensures `Cancel switch` always works regardless of whether target files were deleted, damaged, or the target provider was removed.

#### Open-time target resolvability pre-flight (shared by `SwapResumeHost` & `MemoryPanel`)

Whenever a story has a pending `embedding_swap_target` — in both `SwapResumeDialog` (`SwapResumeHost`) and Story Settings · Memory's inline `memory-swap-pending` card (used on cold reload):

1. Run a fresh live pre-flight check against `markerTarget(settings)`:
   - For `backend === 'local'`: `resolveEmbedderConfigLive` (fresh `listInstalledLocal()`). Unresolvable on `'no-model'`, `'model-not-installed'`, `'model-files-missing'`, or `'missing-local-integration'`.
   - For `backend === 'provider'`: `resolveEmbedderConfig` plus the structural provider checks (`no-provider`, `provider-cannot-embed`, `provider-missing-endpoint`).
2. While the pre-flight is in flight, disable `Resume` (preventing a clickable-then-disabled flash); `Cancel switch` and `Later` stay immediately active.
3. **When definitively unresolvable:**
   - `Resume` is **disabled** (with `disabledReason` matching the failure).
   - Render an explicit warning callout naming the exact reason (e.g. missing files with filenames, model removed, or deleted provider) and steering to `Cancel switch` (to revert cleanly to the source model) or `Later` (to reinstall/reconfigure in App Settings first).
   - If the user picks `Later`, reinstalls the model in App Settings, and returns or reopens the story, the next pre-flight sees the restored files and re-enables `Resume`.

#### Inline runtime failure state on `embedderSwapStore`

When a **resolvable** target fails mid-Resume (network error, provider 5xx/auth failure, ONNX/EP init crash):

- `embedderSwapStore` (`lib/stores/ui/embedder-swap.ts`) stores `lastErrorByStory: Record<string, string>`, updated by `useSwapResumeActions` with the concrete error message (while continuing to log via `logger.error`) and cleared when a new Resume/swap begins, when Cancel succeeds, or when the swap completes.
- Both `SwapResumeDialog` and `MemoryPanel`'s inline pending-swap card display `lastError` inline in a warning/error callout (instead of an unchanged dialog plus a generic `That didn't work` toast), keeping `Resume` enabled for retry alongside `Cancel switch` and `Later`.
- If a subsequent open-time pre-flight finds the target definitively unresolvable, the pre-flight reason takes precedence over any stale `lastError`.

---

## Adversarial checks & edge cases verified

1. **`cancelStorySwap` dead guard (`lib/embedder-swap/app-deps.ts:650-651`).** Verified `cancelSwap` only reads `{ storyId, branchIds, targetModelId, currentModelId, sourceDim, targetDim }` — removing the guard has zero effect on rollback correctness and prevents trapping users on unresolvable targets.
2. **Async widening of imperative resolvers.** Verified `resolveStoryEmbedder` (`lib/pipeline/definitions/blocking-embed.ts`) is only called from async pipeline phases, `runStagingSwap` and `relabelStory` are already async, and `resolveDrainConfig` is invoked inside async drain ticks (widening `DrainDeps['resolveConfig']` to allow `Promise`). Provider-backend calls skip `listInstalledLocal()` altogether.
3. **External-weights sidecar basename preservation.** Verified desktop (`electron/embedder/service.ts:146-152`) and mobile (`lib/embedder/local/runtime.native.ts:133-135`) both rely on ORT resolving protobuf-referenced `*_data` files by basename next to `model.onnx` — custom import and custom HF-id therefore normalize the graph to `model.onnx` while preserving sidecar basenames verbatim in `meta.files`.
4. **Prefix whitespace preservation & catalog shadowing.** Verified `EMBEDDER_INTEGRATIONS` uses trailing spaces (`'title: none | text: '`), so custom prefix inputs must not trim trailing whitespace; verified `sanitizeModelDirName` lowercases ids, so collision checks must compare sanitized names against both on-disk folders and `EMBEDDER_CATALOG`.
5. **Input window for custom local models (`lib/embedder/input-window.ts`).** Already returns `{ tokens: null, source: 'unknown' }` for uncatalogued local models (with `inputPressure` returning `'ok'` while actual truncation is still reported per embed) — no change needed, matches `retrieval.md`.
6. **Wireframe parity.** Checked `docs/ui/patterns/embedder-download.html` and `docs/ui/screens/app-settings/app-settings.html` — both still mention "3 files" / `.onnx + tokenizer` and lack `config.json` and the collapsed Advanced prefix disclosure; both will be updated alongside their markdown specs.
