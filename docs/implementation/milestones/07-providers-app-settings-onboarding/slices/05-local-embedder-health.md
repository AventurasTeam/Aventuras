# Slice 7.5 — Local embedder health and removal

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** none.
- **Blocks:** [Slice 7.8](./08-local-embedder-install.md),
  [Slice 7.12](./12-provider-embedding-embedder-block.md) and
  [Slice 7.16](./16-story-embedder-block.md).
- **Contracts:** provides the local side of
  [C7](../milestone.md#c7--embedder-state-removal-and-the-probe):
  `InstalledModelInfo` with where its execution provider was chosen, the
  resolver's reasons, the drain's resolution, one removal path with its
  two exports (the removal mark, `isLocalModelRemovalMarked`, and the
  hold, `withLocalModelHold`), R21's refusal and how it holds (the
  drain's story report, each swap operation's target recorded at
  admission, the mark, the per-model count of calls in flight), and the
  ready-only filters on the Memory card's local picker and the swap
  candidates. Consumed by 7.8, 7.12 and 7.16. C7's probe is 7.12's.
  Carries out
  [C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session)'s
  R24 bullet: the Embedding models rows lose `Set as default`; the rest
  of C3 is 7.4's. Follows [C11](../milestone.md#c11--shared-files)
  (embedder IPC in `electron/main.ts`; `memory-panel.tsx`, which 7.12
  and 7.16 edit after this slice lands; no migration expected; locale
  keys) and [C12](../milestone.md#c12--canon-and-flips).
- **Gated by C12:** the remove refusal (R21) starts once the canon batch
  has landed. Everything else starts now, the removal of the rows'
  default control included, which C12 names as startable.
- **Shares a file with Milestone 7b, unordered ([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).**
  `lib/pipeline/definitions/per-turn-retrieval.ts` with
  [Slice 7b.2](../../07b-diagnostics-hub-probe/slices/02-probe-capture-simulator.md), which captures
  the embedder resolve's failures for the probe. Whichever lands second
  keeps this, as an acceptance criterion: every failure the resolve
  returns, this slice's three new reasons included, is captured at stage
  `resolve` with reason `init`; a throw from it, which this slice's
  awaited read of the installed models makes possible, is captured at
  stage `resolve` with reason `unexpected` and rethrown; a cancel during
  it writes no capture
  ([its C5](../../07b-diagnostics-hub-probe/milestone.md#c5--the-probe-capture-and-the-simulator)). `electron/main.ts` is shared with
  [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md), on different lines. `components/wizard/finish.ts` is shared with
  [Slice 7b.3](../../07b-diagnostics-hub-probe/slices/03-change-prose.md), which cleans the term
  lists it stores, on different lines; the second to land rebases.
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  `lib/pipeline/definitions/per-turn-retrieval.ts` with
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md),
  which removes one comment there saying the Story Settings warning
  doesn't exist yet (`:255-258`). And the migration rule: of Slice
  7.9's migration, one this slice may add, one Milestone 7b's Slice
  7b.5 may add, and
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)'s
  (the lore cap column), whichever merges later is regenerated on top
  of the one already merged.
- **Size:** 18 tasks at layout. R24's removal folds into the rows task
  and adds none. Read against the scope below, the plan may reach
  twenty to twenty-two. If it passes twenty, the split is the
  milestone's: the swap trap (the cancel fix, the pre-flight,
  `lastErrorByStory`, the dialog's and the card's states, and its E2E
  spec) becomes a slice of its own.

## Goal

A local embedder whose files are missing or damaged reads as broken
everywhere, can be removed through one path, and never traps a story in
a swap. This slice delivers the full `meta.json` written atomically
after a smoke test that checks the dimension, scanners that report
missing files, a corrupt manifest and the execution provider, the
resolver's three local reasons with the live wrapper and its callers,
one installed-models state every surface reads, a removal funnel with
R21's in-use refusal, Embedding models rows for every install with no
`Set as default` (R24), and the swap-resume pre-flight with a
`Cancel switch` that always works.

## Background

Canon's local-embedder design makes `meta.json` the install's commit
marker and the scan its health check: a folder with a file missing or a
manifest that won't parse stays listed as damaged, removable, and out of
every picker. Today the manifest holds an id and a time, both scanners
skip a folder without `model.onnx`, and the resolver takes a local
model's dimension from the catalog without looking at disk, so a model
whose files are gone resolves as healthy and fails only at embed time
(`lib/embedder/resolve-config.ts:51-60`). Removal exists only as the
download dialog's partial cleanup (`electron/main.ts:400-404`), and a
pending swap whose target is gone can't be cancelled, because
`cancelStorySwap` resolves the target it is abandoning
(`lib/embedder-swap/app-deps.ts:649-651`). R21 adds the one rule canon
doesn't hold yet: since App Settings can open over a running story (C4),
a remove is refused while any story using the model has work in flight.
R24 makes the Memory tab's card the one control that picks the default
embedder, so the rows' `Set as default` goes.

## Required reading

- [milestone.md → C7 — Embedder state, removal and the probe](../milestone.md#c7--embedder-state-removal-and-the-probe)
- [milestone.md → C4 — A run's settings, and what counts as leaving a story](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  (why R21 exists)
- [milestone.md → C3 — The App Settings shell and its save session](../milestone.md#c3--the-app-settings-shell-and-its-save-session)
  (its last bullet, R24)
- [milestone.md → C11 — Shared files](../milestone.md#c11--shared-files)
  and [C12 — Canon and flips](../milestone.md#c12--canon-and-flips)
- [milestone.md → Definition of done](../milestone.md#definition-of-done)
  ("Remove is safe" and "Local embedders")
- [milestone.md → Open questions](../milestone.md#open-questions) (R21,
  R24, and the Unaudited item, which names C7's removal design)
- [model-management.md → Storage layout](../../../../memory/model-management.md#storage-layout)
- [model-management.md → On-disk manifest (`meta.json`) and inventory scan](../../../../memory/model-management.md#on-disk-manifest-metajson-and-inventory-scan)
- [model-management.md → Download flow](../../../../memory/model-management.md#download-flow)
  (step 7 and "Model loads but the graph is rejected")
- [model-management.md → Removal](../../../../memory/model-management.md#removal)
- [model-management.md → Config resolution and missing-files health pre-flight](../../../../memory/model-management.md#config-resolution-and-missing-files-health-pre-flight)
- [model-management.md → Test button](../../../../memory/model-management.md#test-button)
- [retrieval.md → Model swap UX](../../../../memory/retrieval.md#model-swap-ux)
  (Crash recovery: open-time pre-flight, `lastErrorByStory`, Cancel)
- [app-settings.md → GENERATION · Embedding models](../../../../ui/screens/app-settings/app-settings.md#generation--embedding-models)
  and its [Installed local models](../../../../ui/screens/app-settings/app-settings.md#installed-local-models)
- [app-settings.md → Memory](../../../../ui/screens/app-settings/app-settings.md#memory)
  (the default card's local picker lists ready installs only)
- [story-settings.md → Embedder](../../../../ui/screens/story-settings/story-settings.md#embedder)
  (the reason list and the interrupted-swap card)
- [testing.md → Embedder in E2E](../../../../testing.md#embedder-in-e2e),
  [Fixture + seed contract](../../../../testing.md#fixture--seed-contract)
  and [Selector strategy](../../../../testing.md#selector-strategy)
- [code-conventions.md → State placement](../../../../code-conventions.md#state-placement)
- [No "harmless" id leaks → How to apply](../../../lessons-learned/no-harmless-id-leaks.md#how-to-apply)
  (`lastErrorByStory` is keyed by story)
- [Running ONNX inside Electron main → How to apply](../../../lessons-learned/onnx-in-electron-main.md#how-to-apply)
- [Staleness flags are cleared by the drain](../../../lessons-learned/staleness-flags-are-cleared-by-the-drain.md#staleness-flags-are-cleared-by-the-drain-so-a-post-hoc-assertion-races-it)
  (the E2E specs here assert end states, not the flag)
- [`.toThrow(ErrorClass)` needs a typecheck → How to apply](../../../lessons-learned/tothrow-errorclass-needs-typecheck.md#how-to-apply)
  (the removal tests assert rejections by `EmbedderInitError`)

## Scope: in

### First task: the live resolver against the drain

- Today the drain resolves synchronously at a pass's start and again at
  the top of every batch, comparing by identity
  (`lib/embedder/drain.ts:98-106,116,141`), through `resolveDrainConfig`
  (`lib/embedder-swap/app-deps.ts:738-757`). Canon makes the drain a
  live caller, which as written would put an IPC scan in every one of
  those calls, once per 16-row batch.
- The task fixes the resolution shape of `DrainDeps` under C7: a pass
  scans at most once and not at all for a provider backend; the check
  at the top of each batch, and the one before the revalidation clears
  commit (`drain.ts:130`), stay synchronous and compare
  `configIdentity`, so no scan sits between a check and its commit.
- Recommended shape: the pass resolves live once and keeps the listing
  it resolved against; each later check re-resolves synchronously
  against that listing and the story's current settings. A swap
  mid-pass still changes the identity and stops the pass, as today. A
  removal mid-pass can't happen, since R21 refuses while a pass runs
  (Removal, below).
- The chosen shape goes in Implementation notes; 7.8 and 7.12 read it.

### The manifest and the smoke test's dimension

- `DialogDriver.smokeTestEmbed`
  (`components/compounds/embedder-download-dialog-machine.ts:170`)
  returns `{ dim }` on both drivers (`lib/embedder/download/driver.ts:124-129`,
  `lib/embedder/download/driver.native.ts:199-203`); the bridge and
  `smokeTestLocal` already return it. The curated driver, which closes
  over its catalog entry, rejects when the dimension differs from
  `entry.dim`, naming both. The dialog's existing `smoke-test-failed`
  path (`components/compounds/embedder-download-dialog.tsx:997-1003`)
  then deletes the partial, so bytes that hash correctly but disagree on
  dimension never register as installed.
- `persistInstall` writes canon's `LocalModelMeta`:
  `{ id, source, installedAt, dim, files }`, with `documentPrefix` and
  `queryPrefix` when a non-catalog path supplies them. The curated path
  writes `source: 'catalog'`, the smoke test's `dim` and the keys of
  `entry.files`. The writer takes the manifest's fields from its caller,
  so 7.8's two paths call the same writer; whether they write
  `LICENSE.txt` is 7.8's.
- `meta.json` is written last, after `LICENSE.txt` and `.attestation`,
  and atomically: a temporary file in the model's folder, then a rename,
  on desktop (`electron/embedder/downloads.ts:212-225`) and on native
  (`driver.native.ts:205-219`). A failure before the rename leaves no
  `meta.json`, so the folder is a partial the scan skips.
- Main validates the manifest it is handed before writing it: `dim` a
  positive integer, `source` one of the three, every `files` entry
  passing `assertSafeFileName` (`electron/embedder/paths.ts:64-69`), the
  four core files among them. It refuses otherwise and writes no
  `meta.json`: the renderer is not a trusted principal
  (`paths.ts:71-72`).
- Naming: the dialog's `ModelMeta.source` is the model's source URL
  (`embedder-download-dialog-machine.ts:18-24`), not the manifest's
  `source`. Don't route one into the other.

### The inventory

- `InstalledModelInfo` moves out of the hook
  (`hooks/use-installed-models.ts:6`) into `lib/embedder`, exported from
  its barrel, with canon's fields: `id`, `source`, `sizeBytes`,
  `installedAt`, `dim` (null when unknown), `files`, `documentPrefix?`,
  `queryPrefix?`, `runtimeEp?`, `missingFiles`, `corruptMeta`.
  `runtimeEp` is canon's `{ ep, source: 'catalog' | 'user' }`: the
  execution provider and where it was chosen, which 7.16's
  execution-provider line reads (C7). A scanner that keeps `ep` and
  drops `source` doesn't meet it.
  `lib/embedder` also exports the readiness predicate: nothing missing,
  the manifest valid, `dim` a positive integer.
- **What a scan reports**, for every directory under the embedders root:
  - no `meta.json`: skipped, so a partial or in-flight download never
    surfaces;
  - a valid `meta.json`: `missingFiles` lists each of the four core
    files and each of the manifest's `files` absent from the folder;
  - a `meta.json` that fails to parse or validate: an entry with
    `corruptMeta: true`, `dim: null`, its size, and the id
    `dirName.replaceAll('--', '/')`, so the folder stays listed for
    Remove;
  - a non-catalog manifest without a positive integer `dim`:
    `corruptMeta: true`, `dim: null`;
  - `runtime.json` read into `runtimeEp`, `ep` and `source` both, when
    it parses with a valid `source`; absent or malformed leaves it unset
    and marks nothing corrupt. A curated install has no `runtime.json`
    until the user overrides its EP, so its `runtimeEp` stays unset.

  Today desktop skips a corrupt manifest silently, native logs and skips
  it, and both require `model.onnx` before reading anything
  (`electron/embedder/service.ts:262-287`,
  `lib/embedder/local/runtime.native.ts:244-265`).

- **The legacy backfill runs renderer-side.** A curated install written
  before this slice holds `{ id, installedAt }`. Its `source`, `dim` and
  `files` are filled in memory from the bundled catalog and never
  written back. Electron main can't import `lib/`
  (`lib/embedder/bridge-contract.test.ts:8-9`), so on desktop the
  backfill runs in the renderer wrapper of `listInstalledLocal`
  (`lib/embedder/local/runtime.ts:100-103`).
- **Main can't see a legacy install's sidecar.** EmbeddingGemma's
  catalog entry lists `model_quantized.onnx_data`
  (`lib/embedder/catalog-data.json`), which a legacy manifest doesn't
  record. Recommended: main's listing reports each folder's top-level
  file names beside the parsed manifest (or its parse failure) and the
  size, and one pure function in `lib/embedder` turns a listing into
  `InstalledModelInfo` on both platforms: validation, backfill,
  `missingFiles`, `corruptMeta`. The native scanner calls the same
  function, and main needs no copy of the core file list. Planning may
  pick another split; the legacy-Gemma test below pins the outcome.
- The bridge's `EmbedderInstalled` changes in both copies
  (`electron/embedder/types.ts:12`, `types/embedder-bridge.d.ts:17`),
  kept verbatim for the containment test. Each entry keeps an `id`, the
  manifest's or the derived one, which `e2e/tests/embedder.spec.ts:33-40`
  reads.

### The resolver and its callers

- `resolveEmbedderConfig(story, app, opts)` stays pure and synchronous
  and takes `opts.installedLocal`, required, so a caller can't forget it
  and read every model as not installed. Its local arm
  (`resolve-config.ts:51-60`) becomes canon's:
  - absent from `installedLocal`, matched by exact id or, for a
    `corruptMeta` entry, by sanitized folder name: `model-not-installed`;
  - present and not ready: `model-files-missing`, carrying
    `missingFiles` and `corruptMeta`;
  - ready: `dim` from the install, and the prefixes on the config, a
    curated model's from `EMBEDDER_INTEGRATIONS` (failing
    `missing-local-integration` when its row is absent), a non-catalog
    model's from its manifest (`''` when absent).

  `unknown-local-model` goes, with its gate twin `unknown-model`.

- **The matcher is exported.** Finding a model's install (exact id, or
  sanitized folder name for a `corruptMeta` entry) is one function in
  `lib/embedder`, exported from its barrel, which the resolver calls.
  7.16's execution-provider line finds the install the same way.

- **The local config carries its prefixes.** The local arm of
  `EmbedderConfig` (`lib/embedder/types.ts:23-24`) gains
  `documentPrefix` and `queryPrefix`, and `lib/embedder/service.ts`
  reads them from the config. The lookup in `localPrefix`
  (`service.ts:23-32`) goes; its refusal is now the resolver's
  `missing-local-integration`. One helper builds a local config from an
  `InstalledModelInfo`, so the resolver and both panels' `Test` share
  the prefix rule. Today the panels build one from the catalog
  (`components/compounds/embedding-models-panel.tsx:175-179`,
  `components/compounds/embedder-default-card.tsx:202-210`).
- **`resolveEmbedderConfigLive`**, the async wrapper canon names, awaits
  a fresh `listInstalledLocal()` when the resolved backend is `local`
  and does no disk or IPC work for `provider`. Its callers:
  `resolveStoryEmbedder` (`lib/pipeline/definitions/blocking-embed.ts:16-32`,
  so per-turn retrieval and the close's happenings await it),
  `runStagingSwap`, `relabelStory`, `resolveDrainConfig` (and
  `embedClassifierDescriptions` through it), all of them through
  `resolveStorySwapConfig` (`app-deps.ts:292-329`), and the swap-resume
  pre-flight. Relabel keeps treating an unresolvable target as no guard
  (`app-deps.ts:683-686`).
- **The gate.** `resolveEmbedderGate` (`lib/embedder/gate.ts:38-85`)
  takes the listing in place of ids and delegates to the resolver, so a
  ready non-catalog install passes and a damaged one blocks. Its blocked
  reasons lose `unknown-model` and gain `model-files-missing` and
  `missing-local-integration`. `EmbedderGateBlocked`
  (`components/wizard/embedder-gate-blocked.tsx:26-41`) sends
  `model-not-installed` and `model-files-missing` to
  `/settings?tab=embedding-models`, where both are fixed, and gives each
  new reason its copy, naming the missing files. The gate's three
  provider checks (`gate.ts:72-83`: the provider exists, its type
  embeds, it has an endpoint) move into one exported function in
  `lib/embedder/provider-support.ts`, returning the gate's reason or
  none, which the gate and the swap pre-flight (below) both call, so
  7.16 has one to reuse. `app/wizard.tsx:77,256-269`
  and `components/wizard/finish.ts:61,302-331` pass the listing. The two
  links [C6](../milestone.md#c6--settings-deep-links) keeps working,
  `/settings?tab=memory` and `/settings?tab=embedding-models`, are
  unchanged.
- **Story Settings · Memory.** Its reason line
  (`components/story-settings/memory-panel.tsx:59-63,185-196`) names the
  three new reasons and shows none while the inventory loads, rather
  than a false "model removed". Its swap candidates (`:119-155`) list
  ready installs only, as canon's `SwapDialog` does. The embedder
  block's view-model, health helper, banner and action states are
  7.16's, which replaces this reason line with its view-model.
- **App Settings · Memory's card.** Its local picker
  (`embedder-default-card.tsx:106-113`) lists every ready install,
  labelled by catalog display name or else the id, and its local `Test`
  runs on the install's config. The card's provider side is 7.12's.
- **Why the two pickers' filters land here.** This slice puts damaged
  folders in the listing. Without the ready filter in the same PR, the
  card's picker and the swap candidates would offer a damaged install.
  C7 pins both filters as this slice's; 7.12 (the card's provider side,
  the swap picker's probe gate) and 7.16 (the embedder block) build on
  them as done.
- `hooks/use-embed-input-pressure.ts:56` passes the inventory.
  `localModelDim` (`lib/embedder/catalog.ts:92`) keeps no caller outside
  the backfill.

### One installed-models state

- Each `useInstalledModels` consumer holds its own listing today
  (`hooks/use-installed-models.ts:22-60`), so a remove in App Settings
  would leave Story Settings and the default card on the old list. The
  listing moves to one store in `lib/stores/ui/`: `useInstalledModels`
  reads it, a mount asks for a refresh, and an install, a remove and a
  failed remove each refresh it. The loading, ready and error states and
  the generation gate stay: a late listing never overwrites a newer one,
  and a failed listing never reads as empty.
- The live resolver scans for itself and doesn't wait on the store.
- Components keep a seam their stories inject a listing through.

### Removal

- **One entry point per platform.** `removeInstalledLocal(modelId)` in
  the local runtime. Desktop calls a new IPC, for example
  `embedder:remove-installed`, with the model id only; the handler
  resolves the folder through `requireModelDir`
  (`electron/embedder/paths.ts:50-58`), calls `evictPipeline`
  (`electron/embedder/service.ts:60-63`), deletes the folder
  recursively, and returns ok or a failure envelope rather than throwing
  across IPC. Native calls `evictBundle`
  (`runtime.native.ts:59-62`) and then deletes `modelDir(modelId)`.
  Healthy and damaged folders alike: a `corruptMeta` entry's derived id
  resolves back to its own folder. Vectors are untouched, as canon
  keeps them. `embedder:delete-partial` stays the download dialog's
  cleanup.
- **The refusal (R21).** A story uses the model when its settings select
  it on the local backend, its stored swap marker targets it on the
  local backend, or an engine operation in flight on it was admitted
  with it as its local target. The last case is C7's: a swap started in
  this session reaches the stores only when it finishes
  (`runStagingSwap`'s `finally`, `app-deps.ts:580-582`, and the comment
  at `:157-163`), and the database only once the engine commits the
  marker ahead of phase 1 (`lib/embedder-swap/engine.ts:148`), after
  admission; a check on stored settings misses it in between. Each engine
  operation therefore records its target model when it is admitted, in
  a map set synchronously beside `inFlight` in `runAdmittedEmbedder`
  (`app-deps.ts:199-218`) and cleared with it. Start and relabel are
  handed their target (`startStorySwap`, `app-deps.ts:588-594`;
  `relabelStory`, `:668-672`); resume, re-index and cancel take theirs
  from the stored marker or model. Remove is refused while any such
  story has:
  - a run in flight: a run, a pending turn or a turn body on one of its
    branches in the generation store, or a turn holding the story's
    admission (`withTurnAdmission`, `app-deps.ts:127-145`);
  - a swap engine operation in flight: start, resume, re-index, relabel
    or cancel, each registered in `inFlight` (`app-deps.ts:118,199-218`);
  - a drain pass in flight: the drain controller reports which story its
    running pass is for, reached through `app-deps` the way its kick is
    (`app-deps.ts:716-726`, `lib/boot/bootstrap.ts:70-87`).

  A stored swap marker with nothing running doesn't refuse: that is the
  swap trap's case, below. The refusal names the stories and what is
  running, in the copy the canon batch gives R21.

- **It stays true until the delete settles** (C7, How Remove knows).
  The using stories' branch ids are read first; then the check and a
  removal mark run in one synchronous step, before any await. While a
  model is marked, the local runtime refuses `embedLocal`,
  `smokeTestLocal` and `countTokensLocal` for it with
  `EmbedderInitError` before touching the bridge or a session, and
  `resolveEmbedderConfigLive` reads it as not installed. The runtime
  also counts its calls in flight per model (the hold, below), and
  Remove refuses while one runs: that covers `Test embedder` and the
  wizard's Finish embed, which no story check sees. The mark clears when
  the delete settles, ok or not. So a turn or a drain pass that starts
  during the delete resolves `model-not-installed` or fails with a typed
  init error, which is what it meets after the delete anyway, and
  nothing loads a session from a folder being deleted. The runtime's
  refusal is an `EmbedderInitError` whose message says a remove is under
  way, so 7.8, 7.12 and 7.16 can handle it as the embedder error C7
  says it is.
- **The two exports (C7).** The mark and the count live in one
  platform-neutral file under `lib/embedder/local/` (for example
  `removal-mark.ts`), which `runtime.ts` and `runtime.native.ts` both
  import, exported from the `lib/embedder` barrel so `lib/embedder/download/`
  and `lib/embedder-swap` read the same state:
  - `isLocalModelRemovalMarked(modelId)`: whether a remove of the model
    is under way. `resolveEmbedderConfigLive` reads it, and 7.8's
    collision check counts a marked id as installed.
  - `withLocalModelHold(modelId, fn)`: refuses with `EmbedderInitError`
    when the model is marked, and otherwise counts as one call in flight
    for the model for `fn`'s whole duration, across as many steps as
    `fn` takes. `embedLocal`, `smokeTestLocal` and `countTokensLocal`
    wrap themselves in it; 7.8's install and execution-provider change
    hold it from the smoke test through the write and the eviction.
  - The funnel's side, in the same file: one synchronous call that
    refuses while a hold is open and otherwise sets the mark and returns
    its release. The funnel's story check and this call run in the same
    synchronous step.
- **Where it lives.** The story check reads `lib/embedder-swap`'s
  admissions, their recorded targets and the generation store, so the
  funnel (check, mark, remove, refresh) sits in `lib/embedder-swap`
  beside them. The platform primitive, the mark and the hold stay in
  `lib/embedder/local/`: `lib/embedder-swap` imports `lib/embedder`,
  never the other way, so a mark moved into `lib/embedder-swap` would be
  out of the runtime's reach.
- **The Remove dialog.** `⋯ → Remove…` on every row opens canon's
  dialog: the confirm alone when no story uses the model, the
  warn-and-confirm listing the stories by title when some do. While the
  remove runs, `Remove` shows pending and the dialog can't be dismissed;
  a refusal or a failure shows inline with the dialog open, and pressing
  `Remove` again re-checks; success closes it and the row goes. A delete
  that fails half way leaves a damaged folder, which the refresh lists as
  such, with Remove still offered.
- What happens to the app default when it points at the removed model is
  an open question.

### Embedding models rows

- `EmbeddingModelsPanel` iterates the catalog today
  (`embedding-models-panel.tsx:114-132`). It lists one row per
  `InstalledModelInfo` instead, curated, `hf-id` or `custom-import`,
  ready or damaged, per canon's Installed local models:
  - collapsed: the id, a `Custom` or `HF` tag on a non-catalog install,
    the dimension, the size, the status (`✓` last test passed, `⚠` last
    test failed or files missing, `—` never tested), and `⋯`;
  - expanded: backend `local`, the native dimension, the folder, the
    last test's time and outcome, and `Test embedder`, disabled while
    the install isn't ready;
  - damaged: `⚠ Missing files` naming the files, or `⚠ Damaged install`
    for a corrupt manifest, with `Test embedder` disabled and
    `⋯ → Remove…` enabled.
- **The last test persists** per model, so a row reads `—` only for a
  model never tested, across restarts. Where it persists is an open
  question; either way a remove takes it with the model, so a reinstall
  starts at `—`.
- **`Set as default` goes (R24, C3).** The Memory tab's card is the one
  control that picks the default embedder. The rows lose the
  `Set as default` button and the `Default` tag it alternates with
  (`embedding-models-panel.tsx:236-249`), the row's `isDefault` and
  `onSetDefault` props (`:127-128,143-152`), and the
  `settings:embedding` keys `setDefault`, `setDefaultA11y` and
  `isDefault` (`locales/en/settings.json:42-44`), which nothing else
  reads. Canon's row (Installed local models) carries neither control.
  The panel's `setDefault` callback (`:76-85`, the line C3 cites) is not
  the control: it stays as the writer the adoption below calls, or folds
  into it.
- Curated models not installed keep today's `Get` and download dialog,
  listed apart from the installed rows, so the tab still installs until
  7.8's `+ Add model` takes them over. Today's `onInstalled` adoption
  into an empty local default stays (`embedding-models-panel.tsx:87-97`):
  it is the install's rule, not a pick, and it is the one default write
  left on this tab.
- The panel stays an instant tab and doesn't edit
  `app/settings/index.tsx` (C11).

### The swap trap

- `cancelStorySwap` stops resolving the target it abandons: the
  `resolveStorySwapConfig` call and its `SwapConfigError`
  (`app-deps.ts:649-651`) go, and the cancel unwinds from the marker's
  fields alone, as `cancelSwap` already does (`:652-659`).
  `SwapConfigError` stays on start and resume.
- **The open-time pre-flight.** One function in `lib/embedder-swap`
  (for example `swap-preflight.ts`) checks a story's marker target:
  `resolveEmbedderConfigLive` against `markerTarget(settings)`
  (`app-deps.ts:280-290`) for a local target; for a provider target,
  canon's structural checks (the provider exists,
  `providerTypeSupportsEmbedding`, `providerHasEmbeddingEndpoint`),
  through the one provider-checks function the gate calls (above), not
  a copy. It returns resolvable, or unresolvable with the reason and
  any missing file names. A hook runs it when `SwapResumeDialog` or the
  pending-swap card opens, and again when the installed-models state or
  the providers change, so returning after a reinstall re-enables
  `Resume`.
- `SwapResumeDialog` (`components/embedder/swap-resume-dialog.tsx`) and
  the pending-swap card (`memory-panel.tsx:407-439`): `Resume` disabled
  while the check runs and while the target is unresolvable, a callout
  naming the reason, and `Cancel switch` always enabled. `Later` is the
  dialog's alone, and always enabled there: the card has no `Later`, in
  code (`memory-panel.tsx:420-437`) or in canon.
- **The last error.** `embedderSwapStore` (`lib/stores/ui/embedder-swap.ts`)
  gains `lastErrorByStory`. A staging run (start, resume or re-index,
  each of which leaves a marker behind it) that fails with anything but
  `SwapBusyError`, the generation-in-flight rejection or a cancel sets
  it; the next start or resume, a cancel and a completion clear it;
  `deleteStory` prunes it beside `clearDeferredUpgradeFor`
  (`lib/actions/stories/delete-story.ts:105`). Both surfaces show it
  inline with `Resume` enabled; an unresolvable pre-flight takes its
  place. Today a resume failure reaches the user as a generic toast
  (`hooks/use-swap-resume-actions.ts:33-46`).

### The E2E harness

- The `idOverride` copy of `installEmbedderModel`
  (`e2e/harness/embedder.ts:104-120`) writes canon's manifest with
  `source: 'custom-import'`, the dimension and the files. With a legacy
  manifest a non-catalog id reads as `corruptMeta`, and swap candidates
  now list ready installs only, so the relabel target of
  `e2e/tests/embedder-swap.spec.ts` would vanish. The default model's
  cached copy keeps its legacy manifest, so every embedding spec
  exercises the backfill.
- A helper deletes a named file from an installed copy before launch,
  for the damaged-install spec.

### The upgrade prompt and the card's stale default

Folded in at planning as a slice amendment: this slice makes a
dangling or damaged app default reachable (Remove, damaged rows) and
owns the installed-models state both fixes read.

- The story-open upgrade prompt fires only for a usable app default,
  by the creation gate's check (`resolveEmbedderGate` over the
  installed-models state). `embeddingUpgradePromptOpen`
  (`lib/embedder-swap/upgrade-prompt.ts`) compared ids only, so a
  dangling or damaged default prompted every story on another model
  and landed on a swap picker that couldn't offer it. Its per-open
  latch waits for the installed models instead of latching "no
  prompt" while they load.
- App Settings · Memory's card shows a stored local default that
  isn't a ready install as `<id> — not installed`, with `Test`
  disabled.

### Canon edits its PR makes

- [model-management.md → Config resolution and missing-files health pre-flight](../../../../memory/model-management.md#config-resolution-and-missing-files-health-pre-flight):
  the drain resolves live once per pass, and its per-batch check stays
  synchronous and by identity (C7).
- [model-management.md → Removal](../../../../memory/model-management.md#removal):
  the mark and the in-flight count that keep R21's refusal true until
  the delete settles (C7's How Remove knows), unless the canon batch's
  R21 text already carries them, and what removal does to the app
  default.
- [model-management.md → Storage layout](../../../../memory/model-management.md#storage-layout)
  and [app-settings.md → Installed local models](../../../../ui/screens/app-settings/app-settings.md#installed-local-models):
  where the last test persists.
- [testing.md → Embedder in E2E](../../../../testing.md#embedder-in-e2e):
  a model is installed when its folder holds a `meta.json` (`model.onnx`
  is no longer the key); the harness writes canon's manifest for a
  synthetic id; the damaged-install helper.
- [retrieval.md → The story-open upgrade prompt](../../../../memory/retrieval.md#the-story-open-upgrade-prompt):
  the prompt fires only for a usable app default, and the open's
  reading waits for the installed models.
- [app-settings.md → Memory](../../../../ui/screens/app-settings/app-settings.md#memory):
  the card's not-installed state for a stored local default that
  isn't a ready install.
- Stale code comments: `lib/embedder/types.ts:17-22` (a local dimension
  from the catalog), `lib/embedder/resolve-config.ts:23-30`,
  `lib/embedder/gate.ts:7-16,55-57` (catalog-only),
  `lib/embedder/download/driver.native.ts:199-200` (claims the session
  uses the entry's `default_ep`; `runtime.native.ts:139` passes none;
  this slice rewrites that function for the smoke test's dimension, so
  the comment is its, not 7.8's),
  `lib/embedder-swap/app-deps.ts:309-311` and
  `lib/db/stories/settings-ops.ts:4-9` (`unknown-local-model`),
  `e2e/harness/embedder.ts:7-11,96-102`.
- R21's and R24's own text in `model-management.md` and
  `app-settings.md` is the canon batch's.

### Stories and device check

- `components/compounds/embedding-models-panel.stories.tsx` gains a
  missing-files row, a corrupt-manifest row, a non-catalog row with its
  tag, a tested row, the app default's row without `Set as default`, and
  the Remove dialog's unused, used-by-two, pending, refused and failed
  states.
  `components/embedder/swap-resume-dialog.stories.tsx` gains checking,
  unresolvable and last-error states;
  `components/story-settings/memory-panel.stories.tsx` gains the
  pending-swap card's three.
- Device check on the slot's Android emulator: a curated download writes
  the full manifest; `tokenizer.json` deleted through `adb shell run-as`
  marks the row damaged; Remove deletes the folder; a story on the
  removed model names the reason. Recorded in Implementation notes; it
  never blocks the PR.

## Scope: out

- Hugging Face id and file import, the `Advanced` prefix inputs, the
  execution-provider picker and its `runtime.json` writes, the
  cross-story staleness aggregate, and kicking the drain after a test or
  a download: [Slice 7.8](./08-local-embedder-install.md).
- `+ Add model`'s action picker, which takes over the curated `Get`:
  7.8, which adds its other two paths.
- The story-embedder health helper 7.8 and 7.16 share: theirs, second
  to land.
- Provider embedding (the probe, Matryoshka, the token budget, the batch
  limit, the input-window chip), the swap picker's probe gate, and the
  default card's provider side, probe order and effective-dimension row:
  [Slice 7.12](./12-provider-embedding-embedder-block.md).
- Story Settings · Memory's embedder block: its view-model, the health
  helper, the banner rules, the actions' states, the re-index label and
  the execution-provider line:
  [Slice 7.16](./16-story-embedder-block.md). The pending-swap card's
  pre-flight and `lastErrorByStory` stay this slice's, for 7.16's block
  to read.
- Handling an embed refused because a remove is under way, on the
  surfaces that embed: 7.8, 7.12 and 7.16 (C7). This slice makes the
  refusal a typed init error.
- The leave rule and the run snapshot that put App Settings over a
  running story: [Slice 7.15](./15-run-settings-leave-rule.md) (C4).
  This slice builds R21's refusal whether or not 7.15 has landed.
- The App Settings route, shell and tab registry: 7.4 (C3, C11).
- The Memory tab's card as the default embedder's one control (R24):
  its local picker's ready filter is this slice's, the rest of the card
  7.12's.
- R21's and R24's canon text: the canon batch (C12).
- Onboarding's Step 4 embedder: [Slice 7.13](./13-onboarding-banners.md).
- A per-story execution-provider override: parked.

## Acceptance criteria

**The drain.**

- `lib/embedder/drain.test.ts`: a pass over three batches of a local
  story calls the live listing once; a provider story's pass calls it
  never; a settings change between two batches stops the pass before
  the next batch's embed; the existing identity cases pass unchanged.

**The manifest.**

- `lib/embedder/download/driver.test.ts`: `smokeTestEmbed` resolves the
  bridge's `{ dim }` for a matching entry and rejects, naming both
  dimensions, when the bridge reports another.
- `electron/embedder/downloads.test.ts`: `persistInstall` writes
  `meta.json` holding `id`, `source`, `installedAt`, `dim` and `files`,
  after `LICENSE.txt` and `.attestation`; with the rename made to fail,
  no `meta.json` exists afterwards; a manifest with `dim: 0`, with a
  `files` entry `../x`, or without `tokenizer.json` is refused and no
  `meta.json` is written.
- A native driver test (for example `lib/embedder/download/driver.native.test.ts`,
  expo-file-system mocked as `runtime.native.test.ts` does):
  `smokeTestEmbed` resolves the dimension `smokeTestLocal` returns and
  rejects on a mismatch; the same manifest is written through a
  temporary file and a rename.

**The inventory.**

- `lib/embedder/installed.test.ts` (the shared derivation): a legacy
  curated manifest is backfilled with `source: 'catalog'`, the catalog's
  dimension and file names; a legacy EmbeddingGemma listing without
  `model_quantized.onnx_data` has `missingFiles` naming it; a parse
  failure yields `corruptMeta: true`, `dim: null` and the derived id; a
  legacy manifest with a non-catalog id is `corruptMeta`; a valid
  `runtime.json` sets `runtimeEp` to its `ep` and its `source`, asserted
  for both `'catalog'` and `'user'`, and a malformed one (a bad `source`
  among them) leaves it unset and the entry otherwise intact; the
  readiness predicate is false for
  each failing case and true for a complete current manifest.
- `electron/embedder/service.test.ts`: main's listing skips a folder
  without `meta.json`, lists a folder without `model.onnx` with its file
  names, lists a folder holding invalid JSON under its derived id, and
  one bad folder doesn't drop the others.
- `lib/embedder/local/runtime.native.test.ts`: the native scanner's same
  four cases.
- `lib/embedder/bridge-contract.test.ts` passes, and so do
  `pnpm typecheck` and `pnpm exec tsc -p electron/tsconfig.json --noEmit`.

**The resolver and its callers.**

- `lib/embedder/resolve-config.test.ts`: an id absent from the listing
  gives `model-not-installed`; a damaged install gives
  `model-files-missing` with its `missingFiles` and `corruptMeta`; a
  `corruptMeta` entry is matched by sanitized folder name; a curated id
  without an integration row (a fixture) gives
  `missing-local-integration`; a ready curated install resolves with
  the integration's prefixes and the installed dimension; a ready
  non-catalog install resolves with its manifest's prefixes, `''` when
  absent; the provider arm's outcomes are unchanged. The live wrapper
  lists once for a local story and never for a provider one.
- `lib/embedder/service.test.ts`: a local embed prefixes texts with the
  config's `documentPrefix` or `queryPrefix` by intent, and a ready
  non-catalog id embeds.
- `lib/embedder/gate.test.ts`: a ready non-catalog install is usable; a
  damaged one blocks `model-files-missing`; an unknown id not installed
  blocks `model-not-installed`.
- `lib/embedder/provider-support.test.ts`: the provider-checks function
  returns `no-provider` for an absent provider,
  `provider-cannot-embed` for a native type, `provider-missing-endpoint`
  for a blank endpoint, and none for a usable OpenAI-compatible one.
  `grep -n "providerTypeSupportsEmbedding\|providerHasEmbeddingEndpoint" lib/embedder/gate.ts lib/embedder-swap/*.ts`
  prints nothing: the gate and the pre-flight call the function, not
  the two checks.
- The matcher is exported from `lib/embedder`'s barrel, and
  `resolve-config.test.ts`'s folder-name case runs through it.
- `grep -rn "unknown-local-model" lib components app hooks` prints
  nothing, and `locales/en/wizard.json` holds no `unknown-model` body.

**One installed-models state.**

- A hook test (for example `hooks/use-installed-models.test.ts`): with
  two mounted consumers, a refresh after a remove updates both without a
  remount; a listing from an earlier refresh that resolves late doesn't
  overwrite a newer one; a failed listing reports an error, not an empty
  list.

**Removal.**

- A funnel test in `lib/embedder-swap` (for example
  `remove-local-model.test.ts`), the Definition of done's "Remove is
  safe" proof, each refusal evicting and deleting nothing: a registered
  run on a story that selects the model; a pending turn on one of its
  branches; a held turn admission; a swap engine operation in flight on
  a story whose marker targets the model; a drain pass in flight for a
  story on the model; a local embed for the model in flight (a
  `Test embedder`); a `startStorySwap` towards the model on a story
  whose stored settings name another model and hold no marker, held
  between two staging batches; a hold opened through
  `withLocalModelHold` with no story involved. Activity on a story that
  uses another model doesn't refuse, and a stored marker with nothing
  running doesn't refuse.
- The same file: the mark is set before the eviction and the eviction
  runs before the delete; while the delete is pending,
  `resolveEmbedderConfigLive` for a story on the model returns
  `model-not-installed` and `embedLocal` rejects with `EmbedderInitError`
  without calling the bridge; after a delete that fails, the mark is
  clear, the listing refreshed, and the failure returned.
- `electron/embedder/service.test.ts` (or a handlers test): the remove
  handler evicts the cached pipeline and tokenizer before deleting, so a
  reinstall into the same folder builds a fresh session; it deletes a
  corrupt-manifest folder by its derived id; it refuses an id that
  escapes the root and deletes nothing.
- `lib/embedder/local/runtime.native.test.ts`: the native remove calls
  `evictBundle` before deleting the folder.
- `embedding-models-panel.stories.tsx` plays: the dialog lists two
  stories by title; a refused remove shows the refusal with the dialog
  open; `Remove` pending can't be dismissed.
- `lib/embedder/local/removal-mark.test.ts` (or the file's name as
  built): `withLocalModelHold` under the mark rejects with
  `EmbedderInitError` without calling `fn`; a hold whose `fn` spans two
  awaits keeps the funnel's mark call refusing between them and lets it
  through once `fn` settles, rejected or not; `isLocalModelRemovalMarked`
  is true from the mark until its release.
- A mutation check recorded in Implementation notes: removing the drain
  clause of the check, the admission-target clause, or the mark, turns
  a test red.

**Embedding models rows.**

- `embedding-models-panel.stories.tsx` plays: a missing-files row names
  the files and its `Test embedder` is disabled while `Remove…` is
  enabled; a corrupt-manifest row reads `⚠ Damaged install`; a
  non-catalog row carries its tag; an untested row reads `—`; a ready
  row whose model is the app's local default, expanded, holds no
  `Set as default` button and no `Default` tag.
- `grep -rn 'embedding\.setDefault\|embedding\.isDefault\|onSetDefault' components`
  prints nothing, and
  `jq -c '.embedding | [has("setDefault"), has("setDefaultA11y"), has("isDefault")]' locales/en/settings.json`
  prints `[false,false,false]` (both print matches today).
- The adoption survives R24: a curated `Get` that completes while no
  local default is set adopts the model as the default, and one that
  completes under a provider backend or a set default writes nothing.
  `components/compounds/embedding-models-panel.test.tsx` pins it, with
  `setEmbedderDefaults` mocked and the download driver injected,
  mutation-checked by deleting the adoption call.

**The swap trap.**

- `lib/embedder-swap/app-deps.test.ts`: `cancelStorySwap` on a marker
  whose local target isn't installed returns `cancelled` and hands
  `cancelSwap` the marker's fields; it never throws `SwapConfigError`.
- `lib/embedder-swap/swap-preflight.test.ts` (beside the pre-flight's
  own file): a local target not installed is unresolvable with
  `model-not-installed`; a damaged one names its missing files; a
  deleted provider, a provider type that can't embed and a provider
  without an endpoint are unresolvable; a ready target is resolvable.
- `lib/stores/ui/embedder-swap` tests: `lastErrorByStory` is set by a
  failed staging run and cleared by the next start, a cancel and a
  completion; a `SwapBusyError` sets nothing.
  `lib/actions/stories/delete-story.test.ts`: a story delete prunes its
  entry and leaves another story's.
- `swap-resume-dialog.stories.tsx` plays: `Resume` is disabled while
  checking and when unresolvable, with the reason shown; `Cancel switch`
  and `Later` are enabled in every state; a last error shows with
  `Resume` enabled. `memory-panel.stories.tsx` plays show the same three
  states on the pending-swap card, with `Cancel switch` enabled in each
  and no `Later` button.
- `e2e/tests/embedder-swap-trap.spec.ts` (new): the hero story marked
  mid-swap (`markSwapPending`, `e2e/harness/seed.ts:265-277`) towards a
  local id that isn't installed; on opening the story the resume prompt
  shows `Resume` disabled and the reason; `Cancel switch` leaves the
  story's settings with no `embedding_swap_target` (DB). The spec fails
  on the code before this slice, recorded in Implementation notes.

**Damaged installs, end to end.**

- `e2e/tests/embedder-health.spec.ts` (new), the default model installed
  with `tokenizer.json` deleted before launch:
  - App Settings · Embedding models shows its row damaged, naming
    `tokenizer.json`, with `Test embedder` disabled;
  - the wizard's entry gate blocks with the missing-files copy, and its
    settings button lands on Embedding models;
  - Story Settings · Memory for the hero story names the reason;
  - `Remove…` lists the hero story; after `Remove` the model's folder is
    gone from the run's `embedders` directory, the row is gone, and the
    hero story's vector row count is unchanged (DB).
- The same spec, a healthy model: after `Test embedder` and a relaunch,
  the row still shows a passed test and its time.
- `e2e/tests/embedder-swap.spec.ts` passes with the relabel test
  picking the `idOverride` copy from the swap candidates, and
  `e2e/tests/embedder.spec.ts` passes reading each listed entry's `id`.

**Gates.**

- CI parity: `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
  `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
  `pnpm exec tsc -p electron/tsconfig.json --noEmit`, `pnpm lint:docs`,
  `pnpm test:run` and `pnpm test:e2e` pass.

**With Milestone 7b** ([Milestone 7b →
C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)). If
[Slice
7b.2](../../07b-diagnostics-hub-probe/slices/02-probe-capture-simulator.md)
has landed, the retrieval phase's capture of a failed resolve survives
this slice's async resolve ([its
C5](../../07b-diagnostics-hub-probe/milestone.md#c5--the-probe-capture-and-the-simulator)):
each of this slice's three new reasons, returned by the resolve, writes
a capture at stage `resolve` with reason `init`; a rejection from the
awaited read of the installed models writes one at stage `resolve` with
reason `unexpected` and is rethrown; a cancel during the resolve writes
none. That slice's phase tests pass with a case for each. If [Slice
7b.3](../../07b-diagnostics-hub-probe/slices/03-change-prose.md) has
landed, `components/wizard/finish.ts` still cleans the term lists it
stores. If [Slice
7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md) has
landed, main's rejection handlers still register before `boot()` runs.

**With Milestone 7c** ([Milestone 7c →
C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
If [Slice
7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
has landed, the comment it removed from `per-turn-retrieval.ts`
(`:255-258` today, "Until the Story Settings warning exists") stays
removed: `rg -n "Until the Story Settings warning exists" lib` prints
nothing. If this slice adds a migration and
[Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)'s
merged first, it is regenerated on top of that one, as it is on top of
7.9's and any of 7b.5's; `pnpm db:check` passes.

## Tests

- **Unit (vitest, `--project unit`).** The derivation, the resolver and
  its live wrapper, the gate and the provider-checks function, the
  service's prefixes, the drain's scan count, both scanners, the
  manifest writers, the remove handler, the funnel's refusals (the
  admission targets among them), the mark and the hold, the pre-flight,
  the swap store and the story delete. This is the slice's weight: the
  refusal and the drain shape are concurrency rules a UI test can't pin.
  Mutation-check the refusal's clauses, the mark and the one-scan-per-pass
  assertion (copy the file aside, mutate, run, restore with `cp`). The
  `EmbedderInitError` assertions hold only with a typecheck beside them
  (the lesson in Required reading).
- **Component.** `embedding-models-panel.test.tsx`: the adoption after a
  curated install.
- **Storybook.** The panel's rows and dialog states, a default row
  without `Set as default`, the resume dialog's and the pending card's
  pre-flight and last-error states.
- **E2E (desktop).** Two new specs: a damaged install end to end with
  its removal, and the swap trap. They drive the UI and assert the
  database and the filesystem, never the stale flag. A real running turn
  under a remove isn't E2E-tested: its timing would make the spec flaky,
  and the funnel test pins the rule.
- **Manual.** The Android device check above.

## Open questions

The four planning questions are settled (Implementation notes: the
last test's home, what a remove does to the app default, the removal
design's audit, releasing the session before the delete). One is open
with the developer:

- **Does the creation gate name the model?** The Removal paragraph in
  model-management.md says a removed app default leaves new stories
  "blocked at the creation gate with `model-not-installed`, naming the
  model", and D17's reasoning leans on it, but the gate's copy names no
  model. Either the gate's copy gains the model's name, or that
  paragraph drops "naming the model".

## Implementation notes

Shipped as two stacked PRs: #854 (health: Tasks 1–16) and PR 2
(removal and the swap trap: Tasks 17–24). The stack merges together:
PR 1 alone lists damaged rows without `Remove…` and keeps the cancel's
live target resolve.

### Developer decisions

- **Where the last test persists (D16).** `last-test.json`
  (`{ at, ok, message? }`) in the model's folder, written only by
  `Test embedder`, inside the model's hold, through a bridge method on
  desktop; both scanners read it onto `InstalledModelInfo.lastTest`. A
  remove takes it, a reinstall reads `—`, no migration.
- **What a remove does to the app default (D17).** The pointer stays;
  the Remove dialog adds a line when the model is the default for new
  stories. Whether the creation gate's copy names the model is open
  with the developer (see Decisions pending on the PR).
- **The upgrade prompt and the card's stale default (D18).** Folded in
  (Scope: in, "The upgrade prompt and the card's stale default"). The
  prompt also reads every non-inventory blocker at the open, so a
  recovery report at the open still drops it while the inventory loads
  (provisional, from #854's review).
- **Slice size (D19).** Kept whole, shipped as the stack. PR 1 moved
  Task 16's two comment-only spec edits into PR 2 to stay at 98
  non-docs files (provisional).
- **Drafts.** The Remove dialog's story list and count leave out
  `status = 'draft'` stories, as canon's other deletion dialogs do; the
  refusal's read is unchanged.
- **A failed users read** fails closed as `useBranchDeleteConfirm` does:
  log, toast, no dialog.
- **The listing rejection on the live resolve** stays a rethrow (this
  doc's contract with 7b.2), so it reaches the reader as an
  `orchestrator` error; the missing embedder fix action is in triage.

### For 7.8, 7.12 and 7.16

- **The drain's resolution shape (D2).** `DrainDeps.snapshotInstalled`
  lists once per pass (`[]` with no scan for a provider story) and a
  synchronous `resolveConfig(storyId, installed)` serves every later
  check, so no scan sits between a check and its commit. The controller
  reports `runningStoryId()`. The drain is no longer one of
  `resolveEmbedderConfigLive`'s callers (the list under "The resolver
  and its callers" predates this).
- **Identity is the folder (D3).** The mark, the hold, the funnel's
  users and native eviction key on `sanitizeModelDirName(id)`.
- **Admission targets (D4).** Recorded for `startStorySwap` and
  `relabelStory` only (local targets), set before `fn()` and cleared
  with `inFlight`.
- **Relabel's guard.** An installed target whose manifest is readable
  passes its manifest `dim`, even when it is not ready; only an absent
  or corrupt target is unguarded (provisional, from #854's review).
- `localModelDim` has no caller left (filed to triage); "keeps no caller
  outside the backfill" above no longer holds.

### Accepted limitations

- **A load that outlives a failed call (D8).** Not fixed. A delete that
  fails part-way now leaves `meta.json` last, so the folder lists as a
  damaged, removable row. The Windows delete under a mapped file is a
  manual check, not run.
- **Native `last-test.json`** is written in place: expo's `File.rename`
  refuses an existing destination, so a temporary file would still
  delete the old record first (provisional).

### Records

- **Mutation check (Removal criteria).** In
  `remove-local-model.test.ts`, deleting the drain clause, the
  admitted-target loop, the open-story clause or the mark each turned a
  refusal test red, as did the recency order and moving the refresh
  inside the mark.
- **The swap-trap spec on the pre-slice code** (56d563b4c): the
  pre-flight reason was not shown, `Resume` was enabled, and the marker
  poll timed out ("Cancel switch should clear the marker without
  resolving its target").
- **Device check (Android, slot emulator, 2026-12-05).** A curated
  `Get` wrote the full manifest (`source: "catalog"`, `dim: 384`, the
  four files); deleting `tokenizer.json` through `run-as` showed
  `⚠ Missing files: tokenizer.json` with `Test embedder` disabled;
  `Remove…` listed the stories and the default line and deleted the
  folder; a story on the removed model read "isn't installed". Reselecting
  the Memory tab doesn't rescan, so a change made outside the app shows
  only after another rescan (filed to triage).
