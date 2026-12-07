# Slice 7.8 — Installing local embedders

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.5](./05-local-embedder-health.md): the
  manifest and its install commit with `meta.json` written last, both
  scanners and the `runtimeEp` they read, `InstalledModelInfo`, the
  resolver reasons, shared installed-models state, the smoke test's
  dimension on both drivers, the Embedding models rows, and the two
  exports C7 has this slice take: the removal mark
  (`isLocalModelRemovalMarked`) and the hold (`withLocalModelHold`)
  ([C7](../milestone.md#c7--embedder-state-removal-and-the-probe)).
- **Blocks:** none.
- **Pairs without an edge** ([dependency graph](../milestone.md#dependency-graph)):
  [Slice 7.16](./16-story-embedder-block.md), where the second to land
  moves both onto one story-embedder health helper, with the model
  label and reason text it also exports, and onto one helper for the
  renderer's platform key; and
  [Slice 7.13](./13-onboarding-banners.md), where both touch the
  embedder download dialog and the second to land rebases. 7.9 also
  edits that dialog (the model card's accent, C11).
- **Contracts:** consumes C7's local side, R21's removal mark included
  (an embed can be refused while a remove is under way); works under
  [C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  (App Settings open over a running story); follows
  [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips).
- **Gated by C12:** the execution-provider picker and the dialogs' EP
  rows wait for the canon pass to land R17. The first task and the rest
  of the slice start once 7.5 merges.
- **Shares files with Milestone 7b, unordered ([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).**
  `lib/embedder/download/model-card.ts` with
  [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md), which adds one helper
  that logs a failed Hugging Face request. If 7b.1 has landed, the
  requests this slice adds call it; if not, 7b.1 moves them onto it.
  `electron/main.ts` is shared with 7b.1 on different lines.
- **Size:** 14-15 tasks at the skeleton; the scope below reads as
  16-18. If planning passes 20, the cut is the cross-story aggregate
  with its health function: it shares no code with the install paths.

## Goal

Users install local embedders beyond the curated list, by Hugging Face
id or from files they pick, choose the execution provider where the
runtime offers a choice, and see which stories wait on re-embeds. This
slice delivers the HF-id and custom-import paths of the shared download
dialog on desktop and Android, a main-process file pick and copy that
keeps renderer paths out of Electron main, the execution-provider
picker with its `runtime.json` and session eviction, `+ Add model`, the
cross-story staleness aggregate on App Settings · Embedding models, and
a drain kick when a model becomes usable.

## Background

Canon has three install paths sharing one dialog, and all of them end
on one folder shape: four core files, any `*.onnx_data` sidecars, and a
`meta.json` written last as the install's commit. Only the curated path
runs today. The HF-id card fetch and `resolveHfModel` reject as
unimplemented (`lib/embedder/download/model-card.ts:121,157`), the
dialog's card, download and verify effects return early for any init
but a catalog entry
(`components/compounds/embedder-download-dialog.tsx:856,912,961`),
`embedder:download-file` refuses a request without a 64-hex expected
hash (`electron/main.ts:343-353`), and no import IPC exists. Neither
runtime hands its session an execution provider
(`electron/embedder/service.ts:157`,
`lib/embedder/local/runtime.native.ts:139`), and nothing reads or
writes `runtime.json`. Slice 7.5 lands first with the manifest, the
scanners, the resolver reasons and the Embedding models rows; this
slice adds what creates non-catalog installs and what runs a model
under a chosen provider.

## Required reading

- [milestone.md → C7 — Embedder state, removal and the probe](../milestone.md#c7--embedder-state-removal-and-the-probe)
- [milestone.md → C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  (App Settings over a running story, where the drain kick and the
  aggregate's link run)
- [milestone.md → C11 — Shared files](../milestone.md#c11--shared-files)
  and [C12 — Canon and flips](../milestone.md#c12--canon-and-flips)
- [milestone.md → Open questions](../milestone.md#open-questions) (R17,
  and the first-task facts)
- [model-management.md → Curated catalog](../../../../memory/model-management.md#curated-catalog)
  (`default_ep`)
- [model-management.md → Storage layout](../../../../memory/model-management.md#storage-layout)
  (`runtime.json`; no `LICENSE.txt` for imports)
- [model-management.md → On-disk manifest and inventory scan](../../../../memory/model-management.md#on-disk-manifest-metajson-and-inventory-scan)
- [model-management.md → Download flow](../../../../memory/model-management.md#download-flow)
  and [Custom file import](../../../../memory/model-management.md#custom-file-import)
- [model-management.md → License attestation](../../../../memory/model-management.md#license-attestation)
- [model-management.md → Config resolution and missing-files health pre-flight](../../../../memory/model-management.md#config-resolution-and-missing-files-health-pre-flight)
  (the reasons the aggregate shows)
- [model-management.md → Embedder config — where it lives in Settings](../../../../memory/model-management.md#embedder-config--where-it-lives-in-settings)
  and [Staleness UI](../../../../memory/model-management.md#staleness-ui)
- [embedder-download.md → Custom HF id variant](../../../../ui/patterns/embedder-download.md#custom-hf-id-variant),
  with its [Validation rules](../../../../ui/patterns/embedder-download.md#validation-rules),
  [Sharded ONNX](../../../../ui/patterns/embedder-download.md#sharded-onnx),
  [License copy when none specified](../../../../ui/patterns/embedder-download.md#license-copy-when-none-specified)
  and [Naming collision with curated](../../../../ui/patterns/embedder-download.md#naming-collision-with-curated)
- [embedder-download.md → Custom-import variant](../../../../ui/patterns/embedder-download.md#custom-import-variant),
  [Invocation contract](../../../../ui/patterns/embedder-download.md#invocation-contract)
  and [Open items](../../../../ui/patterns/embedder-download.md#open-items)
  (the driver-effects item this slice closes)
- [app-settings.md → Installed local models](../../../../ui/screens/app-settings/app-settings.md#installed-local-models)
  and [Embedding status — across stories](../../../../ui/screens/app-settings/app-settings.md#embedding-status--across-stories)
- [story-settings.md → Embedder](../../../../ui/screens/story-settings/story-settings.md#embedder)
  (the banner's reason set, which the aggregate shares)
- [Slice 7.16 → The story-embedder health helper (shared with 7.8)](./16-story-embedder-block.md#the-story-embedder-health-helper-shared-with-78)
  and its platform key under
  [The view-model](./16-story-embedder-block.md#the-view-model): the
  names and signatures this slice imports or creates
- [retrieval.md → Compute lifecycle](../../../../memory/retrieval.md#compute-lifecycle)
  (the drain is a warm cache, not correctness)
- [testing.md → Embedder in E2E](../../../../testing.md#embedder-in-e2e)
  and [Clipboard, file chooser and downloads](../../../../testing.md#clipboard-file-chooser-and-downloads)
- [Running ONNX inside Electron main → How to apply](../../../lessons-learned/onnx-in-electron-main.md#how-to-apply)
  (the session options an EP change must keep)
- [electron-builder packs every production dependency → How to apply](../../../lessons-learned/electron-builder-packs-every-dependency.md#how-to-apply)
  (which runtime binaries a packaged build carries)
- [Staleness flags are cleared by the drain → How to apply](../../../lessons-learned/staleness-flags-are-cleared-by-the-drain.md#how-to-apply)
- [`.toThrow(ErrorClass)` needs a typecheck → How to apply](../../../lessons-learned/tothrow-errorclass-needs-typecheck.md#how-to-apply)
  (criterion 6's `EmbedderInitError` assertions)
- [code-conventions.md → Forms](../../../../code-conventions.md#forms),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)

## Scope: in

### First task: the execution providers each shipped runtime offers (R17)

- For Android, Linux, macOS and Windows: the execution providers the
  shipped runtime can build a session under. On desktop that is
  `onnxruntime-node` 1.21.0 under transformers.js in Electron main; on
  Android, `onnxruntime-react-native` over the 1.31.0 Android runtime its
  patch pins (`patches/onnxruntime-react-native.patch`). iOS is a
  deferred platform and stays out.
- Where a machine exists (the Linux desktop in dev and packaged mode,
  the slot AVD), each candidate is proven by building a session under it
  and embedding once. Elsewhere the answer is read from the shipped
  binaries and recorded as unverified. Starting points, not answers:
  `onnxruntime-node` exports `listSupportedBackends()`; its Linux x64
  binaries in `node_modules` carry no CUDA provider library and its
  Windows x64 ones carry `DirectML.dll`; a packaged build keeps only its
  target's binaries (`electron-builder.ts:108-114`); whether
  transformers.js's device option reaches an EP in Electron main is what
  the run proves.
- The result is one table per platform, held in `lib/embedder` for the
  renderer (exported through `lib/embedder/index.ts`) and copied into
  `electron/embedder` for main's validation (main can't import `lib/`),
  with a test that fails when the copies disagree. Per R17 a platform
  whose table holds one EP shows no picker anywhere, on rows or in
  dialogs.
- **The platform key.** The renderer picks its table, and a curated
  model's `default_ep[platform]`, by the catalog's platform keys, and
  the native runtime picks its fallback the same way. Both read the key
  through `embedderPlatformKey` (`lib/embedder/platform-key.ts`), the
  one helper this slice shares with 7.16 (Second to land):
  `Platform.OS` on native, and on web the bridge's
  `window.native?.platform` with `darwin` mapped to `macos` and `win32`
  to `windows`, anything else `null`. A `null` key shows no picker.
  Electron main keeps its own `process.platform` reading for its table
  copy, since it can't import `lib/`.

### The execution provider at run time

- Both runtimes read `<model-dir>/runtime.json` when they build a
  session. Desktop passes its EP to the transformers.js pipeline beside
  today's options, which stay (`enableCpuMemArena: false` and the flat
  layout's loader options, per the lessons entry); native passes it as
  `executionProviders` to `InferenceSession.create`.
- A missing or unreadable file, or an EP the platform's table doesn't
  hold (a folder copied from another device), runs the default: the
  catalog's `default_ep[platform]` for a curated model on native, CPU
  for anything else.
- Electron main can't read the catalog, so on desktop a curated model
  with no `runtime.json` runs CPU. A `lib/embedder/catalog.test.ts` case
  pins every entry's `linux`, `macos` and `windows` `default_ep` to that
  default, so a non-CPU desktop default fails a test before it ships
  unhonoured.
- The desktop driver's stale EP comment goes
  (`lib/embedder/download/driver.ts:125-126`). The native one
  (`driver.native.ts:199-200`) is 7.5's, which rewrites that function
  first.

### The execution-provider picker (R17)

- On each installed model's row on Embedding models (7.5's rows), where
  the table for `embedderPlatformKey`'s key holds more than one EP: an
  `Execution provider`
  select, its value `InstalledModelInfo.runtimeEp`, else the catalog
  default for a curated model, else CPU. Canon's warning copy sits under
  it: a wrong choice can crash the app on the next embed. Disabled on a
  damaged install.
- A change writes `runtime.json` as `{ ep, source }`, with
  `source: 'catalog'` when the pick equals a curated model's catalog
  default and `'user'` otherwise. Desktop writes it through a new main
  IPC keyed by model id (`electron/embedder/runtime-ep.ts`), which
  validates the EP against main's table, refuses an id with no folder
  (it never creates one), writes atomically and calls `evictPipeline`. Native writes it and calls `evictBundle`.
  The next embed builds a session under the new EP; an embed already
  running finishes on the session it holds. The HF-id and import paths
  write a staged folder's `runtime.json` through the same IPC.
- **A change takes 7.5's hold (C7).** The write is a local runtime
  call beside `embedLocal` and `smokeTestLocal`, and the whole change
  runs inside 7.5's `withLocalModelHold` on the model: from its first
  step (the smoke test, if Open question 4 keeps one, whose own hold
  nests inside) through the write and the eviction. The hold refuses with `EmbedderInitError`, before
  anything touches the bridge, while 7.5's removal mark is set; the
  refusal shows under the select as an embedder error, and the select
  returns to the stored value. While the hold is open a Remove is
  refused, so none can start mid-change and meet a `runtime.json`
  landing in a folder it is deleting.
- Installed-models state (7.5's) refreshes after the write, so every
  surface reads the new `runtimeEp`.
- Whether a change smoke-tests under the new EP before it persists is
  Open question 4.

### Hugging Face id import

- **Input.** `From Hugging Face id…` opens the dialog on `hf-input`. It
  takes `<namespace>/<model>` or a `huggingface.co` model URL, dropping
  any trailing `/tree/…` or `/blob/…`, and refuses before any request an
  id that breaks canon's rule (`^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`, no
  `..`, no segment starting or ending with a dot).
- **Resolution.** A pure module in `lib/embedder/download/`, shared by
  both drivers, resolves the model at its current commit: the API's
  canonical id, the commit SHA, and the file listing with sizes. Every
  later step (card, license, downloads, attestation) uses that SHA, as
  the curated path uses `huggingfaceRevision`, so the license accepted
  and the files fetched come from one revision. `meta.id` is the API's
  id, not the typed casing.
- **Validation.** Canon's four files, the graph at the root or under
  `onnx/` (which graph wins when there are several is Open question 3).
  The sidecars are the `*.onnx_data` files beside the chosen graph that
  carry its basename (`model_quantized.onnx_data` for
  `model_quantized.onnx`); they keep that name on disk and join
  `meta.files`. A missing file reaches `validation-failed` with canon's
  copy, naming it. A gated repo is refused at resolution with its own
  copy, since v1 sends no Hugging Face token; a private or absent one
  reads as not found (`resolve-failed`). Canon has neither case yet
  (canon edits below).
- **Collision.** The sanitized id is compared with every catalog entry
  (canon's "already in your curated catalog" copy, routing to the
  curated path) and with every install 7.5's scan lists, damaged ones
  included (new copy: already installed, remove it first). An id under
  7.5's removal mark (`isLocalModelRemovalMarked`) counts as installed,
  so no install clears or stages into a folder a remove is deleting. A
  folder with no `meta.json` is a leftover partial, not a collision. The
  HF-id path clears it before the first download of a dialog run, and
  never on an in-dialog retry, which resumes.
- **The machine.** `resolving` gains canon's exits beside `license`:
  `validation-failed` and the collision outcome. After `license`, the
  reserved `ep-picker` state runs with the EP select (where shown) and
  the `Advanced` disclosure, and `ep-confirmed` enters `downloading`.
  The dialog's card, download and verify effects drive the HF-id init
  to completion on both drivers, from the resolved plan.
- **License.** The card fetch takes the HF-id source with its resolved
  SHA. A card with no license renders canon's no-license copy and the
  user can still accept; the attestation records the empty license and
  the card text.
- **Download.** `embedder:download-file` accepts `expectedSha256: null`
  (main's `downloadFile` already tolerates it at
  `electron/embedder/downloads.ts:198`; only the handler's
  `assertSha256` refuses it), still refuses a malformed non-null value,
  and returns the SHA-256 it computed while streaming. With nothing to
  check against, the verify step shows each file hashed with no
  pass/fail, as canon draws it. Native hashes after the download, as
  today. The origin allowlist stays.
- **Install.** After the downloads the picked EP goes into the staged
  `runtime.json`, the smoke test runs (its session reads that file) and
  returns the dimension, and the install commit writes `LICENSE.txt`,
  `.attestation` (license SHA-256, source URL, the resolved SHA and
  every file's computed SHA-256) and `meta.json` with `source: 'hf-id'`,
  `dim`, `files` and any non-empty prefix, `meta.json` last.

### File import

- **Desktop: main picks and copies.** A main IPC opens the OS file
  dialog with multiple selection and returns each picked file's name and
  size and one opaque pick handle; main keeps the paths. A second IPC
  stages a pick for a model id: it copies each file into that model's
  folder, the `*.onnx` graph renamed `model.onnx` and sidecars under
  their own names, hashing each file as it copies, and returns the
  hashes. The renderer never sends a path, the rule
  `electron/embedder/types.ts:28-29` states. Main refuses an unknown
  handle, a pick from inside the embedders root, an id that breaks the
  rule, and a set without exactly one graph or without any of
  `config.json`, `tokenizer.json` and `tokenizer_config.json`. A handle
  lives until the dialog resolves, so a retry stages again from the same
  picks.
- **Android: the document picker.** `expo-document-picker` with multiple
  selection (already linked: `components/compounds/import-dialog.tsx`
  uses it). The renderer copies the picks into the model folder through
  `expo-file-system` with the same renaming, and hashes them with the
  native driver's streaming hash.
- **Staging.** The model's own folder is the staging area, as for
  downloads: no scan lists a folder before its `meta.json` lands. A
  leftover partial under the id is cleared before staging. A cancel, a
  failed copy or a failed smoke test deletes the folder.
- **The dialog.** `Import custom files…` picks first, then opens the
  dialog on `import-confirm`, which gains a `Model id` field (checked by
  the id rule and the collision check as typed; `Import` stays disabled
  until both pass), the file list with sizes, the EP select where shown,
  and the `Advanced` disclosure. `ImportBundle` stops carrying paths
  (`components/compounds/embedder-download-dialog-machine.ts:13-16`):
  each file carries its name and size, and the bundle carries the
  platform's handle.
- **Order.** Confirm, copy, write the picked EP to `runtime.json`, smoke
  test under it, commit. This is the pattern doc's order.
  `model-management.md` puts the smoke test before the confirm, which
  can't run before the files sit in a folder the runtime loads from
  (canon edit below). A smoke-test failure deletes the staged folder and
  returns to `import-confirm` with the picks kept, so the user can
  choose another EP; the retry builds a fresh session, since a failed
  load never stays cached.
- **Install commit.** `.attestation` with the user's attestation, the
  timestamp and each file's SHA-256; `runtime.json` with the picked EP
  and `source: 'user'`; `meta.json` with `source: 'custom-import'`,
  `dim`, `files` and any non-empty prefix, written last. No
  `LICENSE.txt`.

### What both non-catalog paths share

- **The install commit** is 7.5's (atomic, `meta.json` last), widened
  for the two sources: `.attestation` becomes a union of the curated,
  HF-id and import records in both bridge copies
  (`electron/embedder/types.ts`, `types/embedder-bridge.d.ts`), and
  `runtime.json` is always written for a non-catalog install, with
  `source: 'user'`, as canon's storage layout asks. New IPC handlers
  live in `electron/embedder/` modules, registered from `main.ts` (C11).
- **The hold (C7).** Each install on either path runs inside 7.5's
  `withLocalModelHold` on its model id, from clearing a leftover partial
  and staging (the first download or copy) through the smoke test and
  the commit; the smoke test's own hold nests inside it. A hold refused
  under the removal mark ends the run as a failed install before
  anything is cleared or staged, and the dialog shows it as an embedder
  error.
- **`Advanced` prefixes.** A collapsed `Advanced (prefixes & pooling)`
  disclosure in `ep-picker` and `import-confirm`: `Document prefix` and
  `Query prefix`, empty by default and stored verbatim, trailing
  whitespace kept, with the muted note that v1 uses mean pooling and L2
  normalization. An empty prefix is left out of `meta.json`. Nothing
  edits them after install (canon: locked).
- **The resolution.** An `installed` result from either path refreshes
  7.5's installed-models state and adopts the model as the local
  default the way a curated install does: only into an empty local
  default, with the provider-backend guard
  (`components/compounds/embedding-models-panel.tsx:87-97`). R24 takes
  the rows' `Set as default` button away, and the callback behind it
  stays for this adoption (C3, 7.5).

### `+ Add model`

- Canon's action picker on Embedding models, with three paths: the
  curated catalog (entries not yet installed, each opening the curated
  dialog), `From Hugging Face id…` and `Import custom files…`. 7.5 keeps
  uninstalled catalog entries as rows with `Get` and leaves the picker to
  this slice; those entries move into its curated path, so the tab's rows
  are installs only.

### The cross-story staleness aggregate

- **The count.** A query beside `countStaleRows` in
  `lib/db/embeddings/field-rows.ts` counts `embedding_stale = 1` rows
  per story, across all five kinds and every branch, joining `branches`
  for the story id, and leaves out draft stories. One pass over the
  database, not one query set per story.
- **The rows.** Under the installed models on Embedding models, one row
  per listed story, ordered by title: the title,
  `N rows pending re-embed under <model>`, the reason, and
  `Open story settings`, which pushes `/story-settings/<storyId>?tab=memory`.
  The empty state reads `No stories have pending re-embeds.` The model
  label is `storyEmbedderModelLabel`'s, Story Settings' rule: a local
  catalog model's display name, any other id raw.
- **The reason** comes from `resolveStoryEmbedderHealth` over the
  story's settings, the installed inventory (7.5's shared state, or
  `null` while it loads) and the providers, giving canon's reason set
  (story-settings → Embedder), and its line from
  `storyEmbedderReasonText`, passed the result and whether the story's
  swap marker is stored. While the inventory loads,
  a local story's reason waits instead of reading "not installed", as
  Story Settings' banner does. The aggregate defines none of the three
  (Second to land). Which stories are listed is Open question 1; what a
  story whose config resolves shows is Open question 2.
- **Freshness.** The aggregate re-reads on mount and when an install, a
  removal or an EP change resolves.
- **Another story's settings.** The link can open a story other than
  the one open under App Settings (C4). The stale-count store
  (`lib/stores/ui/embedding-status.ts`) holds a count per story:
  `setStatus(storyId, n)` writes one story's, `staleTotalFor` reads
  one, and a deleted story's is dropped. `refreshEmbeddingStatus`
  keeps "the most recent call wins" per story, so a slower count for a
  story can't overwrite a newer one for it, and a count for another
  story never touches it. Story Settings' memory panel counting the
  linked story on mount leaves the open story's pill on its own count,
  and the reader route is not edited.

### Kicking the drain

- When `Test embedder` succeeds on a local model's row, and when an
  install on any of the three paths resolves `installed`, the panel
  calls `kickStoryDrain` (`lib/embedder-swap/app-deps.ts:724`) with the
  open story's id, read when it fires. With no story open it calls
  nothing. The drain resolves the open story only and passes on a config
  that doesn't resolve, so a kick after an unrelated model is harmless.
  A test the runtime refuses because a remove is under way (C7) is a
  failed test and kicks nothing.

### Second to land

- **With 7.16: one health helper, its label and reason text, and one
  platform key** (graph). The names and files are 7.16's, all exported
  through `lib/embedder/index.ts`: `resolveStoryEmbedderHealth`,
  `storyEmbedderModelLabel` and `storyEmbedderReasonText` in
  `lib/embedder/story-embedder-health.ts` (its test beside it), and
  `embedderPlatformKey` in `lib/embedder/platform-key.ts`.
  - If 7.16 has landed, the aggregate imports the three, and the EP
    table, the picker and the native runtime's fallback import
    `embedderPlatformKey`. This slice defines none of the four.
  - If not, this slice creates all four under those names, files and
    signatures: the health function taking the settings, the inventory
    or `null` and the providers, and returning `loading`, `healthy`, or
    broken with one of canon's eight reasons; the label function with
    7.16's rule; the reason text taking a result and whether a switch
    is pending; the platform key taking `Platform.OS` and the bridge's
    platform as defaulted arguments and returning a catalog key or
    `null`. 7.16 then extends them rather than adding its own.
- **With 7.13: the download dialog.** If 7.13 has landed, the rebase
  keeps its Step 4 curated install unchanged.
- **With 7.9: the model card's accent.** C11 has 7.9 pass the accent to
  the dialog's model card. If 7.9 has landed, the rebase keeps it.

### Canon and doc edits in this PR

- [`model-management.md → Curated catalog`](../../../../memory/model-management.md#curated-catalog)
  and [Embedder config](../../../../memory/model-management.md#embedder-config--where-it-lives-in-settings):
  the first task's per-platform table, in place of "filtered to what the
  ORT build supports". [Custom file import](../../../../memory/model-management.md#custom-file-import):
  the confirm-copy-smoke-commit order, the main-owned pick on desktop,
  and the leftover-partial rule beside the collision check.
- [`model-management.md → Embedder config`](../../../../memory/model-management.md#embedder-config--where-it-lives-in-settings)
  and [`app-settings.md → Installed local models`](../../../../ui/screens/app-settings/app-settings.md#installed-local-models):
  an EP change is tested before it persists (Open question 4).
  [Download flow](../../../../memory/model-management.md#download-flow),
  [License attestation](../../../../memory/model-management.md#license-attestation)
  and [`embedder-download.md → Custom HF id variant`](../../../../ui/patterns/embedder-download.md#custom-hf-id-variant):
  the Hugging Face id path, the listing's LFS hashes checked and the
  rest computed (Open question 5).
- [`story-settings.md → Embedder`](../../../../ui/screens/story-settings/story-settings.md#embedder)
  and its wireframe: the banner's line for a healthy config with stale
  rows (Open question 2), which binds Slice 7.16.
- [`testing.md → Clipboard, file chooser and downloads`](../../../../testing.md#clipboard-file-chooser-and-downloads):
  main's file dialog, stubbed through `app.evaluate`.
- [`embedder-download.md`](../../../../ui/patterns/embedder-download.md):
  Validation rules gain the gated refusal and Open question 3's answer;
  Naming collision gains the already-installed copy; the State machine
  extension gains the resolving exits; the Invocation contract's import
  bundle carries names, sizes and a platform handle, not paths; the
  driver-effects entry leaves Open items.
- [`app-settings.md → Embedding status — across stories`](../../../../ui/screens/app-settings/app-settings.md#embedding-status--across-stories):
  Open questions 1 and 2 as settled.
- [`testing.md → Embedder in E2E`](../../../../testing.md#embedder-in-e2e):
  file import is E2E-tested through a stub of main's file dialog; the
  HF-id download stays a manual check.
- [`component-inventory.md`](../../../../ui/component-inventory.md): the
  `EmbedderDownloadDialog` row (HF-id and import paths wired, no stub
  driver left), and a row for each new compound.
- Code comments: the desktop driver's stale EP comment above, and the
  machine's note that no transition enters `ep-picker`
  (`components/compounds/embedder-download-dialog-machine.ts:71-74`).

## Scope: out

- The manifest's shape, both scanners, `InstalledModelInfo`, the
  resolver reasons, the removal funnel and its dialog, R21's in-use
  refusal and its mark, the rows themselves with `Test embedder` and
  their status, R24's removal of the rows' `Set as default`, the
  ready-only filters, and the swap trap
  ([Slice 7.5](./05-local-embedder-health.md), C7). This slice widens
  7.5's install commit; it doesn't redefine `meta.json`.
- Provider-side embedding: the probe, Matryoshka, the input-window
  chip, the batch limit, the swap picker's probe gate, and the Memory
  tab's default-embedder card
  ([Slice 7.12](./12-provider-embedding-embedder-block.md)).
- Story Settings · Memory's embedder block: its view-model, banner,
  actions, re-index label and execution-provider line, with that
  line's label after an EP change made here (canon's
  `(selected at import)` reads wrong then) and the banner's copy for a
  healthy config with stale rows (Open question 2)
  ([Slice 7.16](./16-story-embedder-block.md)).
- The leave rule and run snapshot that put App Settings over a running
  story
  ([C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story),
  Slice 7.15). This slice's drain kick and aggregate link work either
  way.
- Onboarding's Step 4 and its advanced-setup link
  ([Slice 7.13](./13-onboarding-banners.md)). The HF-id and file paths
  live in App Settings only.
- The App Settings route and its tab registry
  ([Slice 7.4](./04-app-settings-shell-session.md), C11). This slice
  edits the Embedding models panel, never `app/settings/index.tsx`.
- A per-story EP override (parked:
  [model-management.md → Open items](../../../../memory/model-management.md#open-items)).
- A Hugging Face token for gated or private repos: refused, not
  supported.
- Editing an installed model's prefixes (canon: locked at install), and
  pooling other than mean with L2 normalization.
- Assigning a tokenizer to a provider embedder (parked, R10).
- Embedder requests in the HTTP call log: ruled out at Milestone 7b's
  promotion ([its R5](../../07b-diagnostics-hub-probe/milestone.md#open-questions)). The log holds
  requests through the provider transport only; a failed Hugging Face
  request reaches the Logs tab through one helper Milestone 7b's Slice
  7b.1 adds (see the shared-files line in Metadata). The log's cap and
  eviction are Milestone 7b's.
- A remote catalog (canon's open item).
- A migration: `runtime.json` lives on disk and the aggregate is a
  query (C11).

## Acceptance criteria

Execution providers:

1. The first task's table (platform, each EP, and how it was
   established: run on the packaged build, the dev build or the slot
   AVD, or read from the binaries and marked unverified) is in this
   doc's Implementation notes and in `model-management.md`.
2. A vitest reading both copies of the EP table fails when they disagree
   (beside `lib/embedder/bridge-contract.test.ts`).
3. With `runtime.json` naming an EP the table holds, the desktop pipeline
   factory and native `InferenceSession.create` receive it; with no file,
   a malformed one or an EP the table lacks, they receive the default
   (`electron/embedder/service.test.ts`,
   `lib/embedder/local/runtime.native.test.ts`).
4. Every catalog entry's desktop `default_ep` equals the desktop
   runtime's default (`lib/embedder/catalog.test.ts`).
5. The picker shows on an installed model's row only where the table
   for `embedderPlatformKey`'s key holds more than one EP, and on no row
   for an unknown key; it is disabled on a damaged install, and starts
   from the fallback order above
   (`components/compounds/embedding-models-panel.stories.tsx` plays, one
   story per case with the table injected, run by
   `pnpm exec vitest run --project storybook components/compounds/embedding-models-panel.stories.tsx`).
   The table and the picker read the platform only through
   `embedderPlatformKey` (criterion 24).
6. A change writes `runtime.json` with `source: 'catalog'` for a curated
   model's catalog default and `'user'` otherwise, evicts so the next
   embed builds a new session, and refreshes installed state; main
   refuses an EP outside its table and an id with no folder, creating
   none (`electron/embedder/runtime-ep.test.ts` against a temp root with
   the pipeline factory counted; `lib/embedder/local/runtime.native.test.ts`
   for `evictBundle`). The
   change runs inside `withLocalModelHold`: with
   `isLocalModelRemovalMarked` true for the model it rejects with
   `EmbedderInitError` and writes nothing, and while its write is
   pending 7.5's removal funnel refuses
   (`lib/embedder/local/runtime.test.ts` and
   `lib/embedder/local/runtime.native.test.ts`); the select shows the
   refusal and returns to the stored value (a play in
   `embedding-models-panel.stories.tsx`).

Hugging Face id:

7. `<ns>/<model>`, a model URL and a URL ending in `/tree/main` resolve
   to the id; `..`, a segment starting with a dot, a third segment and a
   space are refused with no request made
   (`lib/embedder/download/hf-model.test.ts`).
8. Against fixture API responses: the graph Open question 3 settles is
   chosen; the chosen graph's sidecars are found and another graph's are
   ignored; each missing core file reaches `validation-failed` naming
   it; a gated repo is refused with its copy; and the card, the license
   and every download URL carry the resolved SHA, never `main`
   (`hf-model.test.ts`, `lib/embedder/download/model-card.test.ts`).
9. A catalog id in other casing, an installed id, a damaged install's
   id and an id `isLocalModelRemovalMarked` reports are refused; a
   folder with no `meta.json` is not, and it is cleared before the
   first download but kept on an in-dialog retry (`hf-model.test.ts`
   for the check; `components/compounds/embedder-download-dialog.test.tsx`
   for the clear).
10. `embedder:download-file` with `expectedSha256: null` downloads and
    returns the streamed SHA-256; a malformed non-null value is still
    `invalid-request` and a non-null mismatch is still `hash-mismatch`
    (`electron/embedder/downloads.test.ts` for the download, and
    `electron/embedder/paths.test.ts` for the request check, where
    `assertSha256` and its test live).
11. With a fake driver the HF-id path runs `hf-input`, `resolving`,
    `license`, `ep-picker`, `downloading`, `verifying`, `done`, and the
    install commit receives `source: 'hf-id'`, the resolved SHA, the
    computed hashes, the smoke test's dimension, the picked EP and the
    prefixes verbatim; `validation-failed` and the collision outcome
    are reachable from `resolving`
    (`components/compounds/embedder-download-dialog-machine.test.ts`,
    `embedder-download-dialog.test.tsx`, and a story per new state in
    `embedder-download-dialog.stories.tsx`).
12. A card with no license renders the no-license copy with `Accept`
    enabled, and the attestation records the empty license
    (`model-card.test.ts`, a story in
    `embedder-download-dialog.stories.tsx`).

File import:

13. Main's pick IPC returns names, sizes and a handle and never a path;
    the stage IPC copies by handle with the graph renamed `model.onnx`
    and sidecars kept under their names, and returns each file's
    SHA-256; it refuses an unknown handle, a pick under the embedders
    root, an id breaking the rule, two graphs, and a missing JSON file
    (`electron/embedder/imports.test.ts` against a temp root). No import
    method of the bridge takes a path, and
    `lib/embedder/bridge-contract.test.ts` passes.
14. On Android a picked set lands in the model folder with the same
    renaming and hashes (`lib/embedder/download/driver.native.test.ts`,
    `expo-file-system` mocked).
15. On `import-confirm`, `Import` enables only with a valid,
    non-colliding id and a complete set, and the file list shows sizes
    (`components/compounds/embedder-download-dialog.stories.tsx` plays,
    run by
    `pnpm exec vitest run --project storybook components/compounds/embedder-download-dialog.stories.tsx`).
16. A failing smoke test deletes the staged folder and returns to
    `import-confirm` with the picks kept; importing again under another
    EP stages again and installs
    (`components/compounds/embedder-download-dialog.test.tsx`, the smoke
    test failing then passing).

Installs:

17. After an HF-id install the folder holds the files, `LICENSE.txt`,
    `.attestation` with the revision and each file's hash, `runtime.json`
    with `source: 'user'`, and `meta.json` with `source: 'hf-id'`, `dim`,
    `files` (sidecars included) and only non-empty prefixes; after a file
    import the same with `source: 'custom-import'`, the user's
    attestation and no `LICENSE.txt`. A failure before `meta.json`
    leaves a folder no scan lists (`electron/embedder/downloads.test.ts`
    and `electron/embedder/imports.test.ts` against a temp root;
    `lib/embedder/download/driver.native.test.ts`). Each install runs
    inside `withLocalModelHold` on its id: with the mark set for that
    id, the run fails before any clear, download or copy call and the
    dialog shows an embedder error
    (`components/compounds/embedder-download-dialog.test.tsx`, the fake
    driver counting calls).
18. A prefix with trailing whitespace reaches `meta.json` unchanged, and
    an embed through 7.5's resolver on that model sends it
    (`lib/embedder/service.test.ts` with an installed fixture).
19. With main's `dialog.showOpenDialog` stubbed through `app.evaluate`
    to return the harness's cached MiniLM files, copied to a temp dir
    with the graph renamed `model_quantized.onnx`,
    `+ Add model → Import custom files…` as `e2e-org/minilm-import` lists
    a `Custom` row at 384 dim, its `Test embedder` succeeds, and the
    folder holds `meta.json` (`source: 'custom-import'`), `runtime.json`
    and `.attestation` and no `LICENSE.txt`
    (`e2e/tests/embedder-import.spec.ts`, run by
    `pnpm test:e2e -- embedder-import.spec.ts`).
20. On the slot AVD a model imported from files passes `Test embedder`
    and a story on it takes a turn; one HF-id install of a non-catalog
    model completes on the desktop dev build and on the AVD. Both are
    recorded in Implementation notes.

`+ Add model`, the aggregate and the drain:

21. `+ Add model` offers three paths; the curated one lists only
    uninstalled catalog entries and opens the curated dialog; the HF-id
    one opens `hf-input`; the import one opens the platform's pick
    (`embedding-models-panel.stories.tsx` plays).
22. The per-story count covers all five kinds and every branch, lists
    each story with stale rows once, and leaves out stories with none and
    drafts, archived stories handled as Open question 1 settles
    (`lib/db/embeddings/field-rows.test.ts` on a real test database).
23. Rows show the title, count, model label and reason; the empty state
    reads canon's copy; `Open story settings` pushes
    `/story-settings/<storyId>?tab=memory`; while the inventory loads, a
    local story's row never reads "not installed"
    (`embedding-models-panel.stories.tsx` plays for the rows, the empty
    state and loading; `components/compounds/embedding-models-panel.test.tsx`
    for the push).
24. The aggregate's reason, reason line and label come from
    `resolveStoryEmbedderHealth`, `storyEmbedderReasonText` and
    `storyEmbedderModelLabel`, and the EP table, the picker and the
    native fallback take the platform from `embedderPlatformKey`, all
    imported from `@/lib/embedder`. This command prints four lines, one
    per name, each under `lib/embedder/`:
    `grep -rnE "(function|const) (resolveStoryEmbedderHealth|storyEmbedderModelLabel|storyEmbedderReasonText|embedderPlatformKey)\b" lib components`.
    If 7.16 has landed, this slice's diff defines none of the four. If
    not, `lib/embedder/story-embedder-health.test.ts` covers loading,
    healthy and each of the eight broken reasons with a literal line
    each, and the label's catalog, non-catalog and blank-id cases; and
    `lib/embedder/platform-key.test.ts` maps `darwin` to `macos`,
    `win32` to `windows`, `linux` and `android` to themselves, and `web`
    without a bridge to `null`.
25. With one story's stale count stored, a count written for another
    story leaves it; an earlier, slower count for a story resolving
    after a newer one for it doesn't overwrite it; and a story's
    pending count still lands when another story's count finishes
    first (`lib/stores/ui/embedding-status.test.ts`,
    `lib/embedder-swap/app-deps.test.ts`). Deleting a story drops its
    count (`lib/actions/stories/delete-story.test.ts`).
26. The aggregate re-reads after an install, a removal and an EP change
    (`components/compounds/embedding-models-panel.test.tsx`).
27. A successful `Test embedder` and an install resolving `installed` on
    each of the three paths call `kickStoryDrain` once with the open
    story's id, and each such install refreshes 7.5's installed-models
    state; a failed test (one refused under 7.5's removal mark among
    them), a cancelled or failed install, and no open story call nothing
    (`components/compounds/embedding-models-panel.test.tsx`, the kick
    mocked).
28. If 7.13 has landed, after the rebase its Step 4 call opens the
    catalog init unchanged, the onboarding stories' curated install story
    passes, and 7.13's onboarding spec passes, named by its full file
    name after `pnpm test:e2e --` (the filter matches the absolute path).
    If 7.9 has landed, the dialog's model card still takes the accent,
    and the model-card stories 7.9 adds pass.

Canon and hygiene:

29. The canon and doc edits under Scope: in are in the PR, and
    `pnpm lint:docs` passes.
30. Every new string routes through `t()`, and no other slice's locale
    key is renamed. `pnpm lint`, `pnpm typecheck`,
    `pnpm exec tsc -p electron/tsconfig.json --noEmit`,
    `pnpm format:check`, `pnpm compiler:check` and `pnpm test:run` pass.
31. `lib/db/migrations/` is unchanged (`git diff --stat main -- lib/db/migrations`
    prints nothing).

32. If [Slice
    7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md)
    has landed ([Milestone 7b →
    C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)):
    every Hugging Face request this slice adds reports a failure through
    that slice's one log helper, and none of them appears in the HTTP
    call log. If it hasn't, this slice adds no logging of its own for
    them.
33. This slice's diff leaves `app/reader-composer/[branchId].tsx`
    untouched (`git diff --stat main -- 'app/reader-composer/[branchId].tsx'`
    prints nothing), so 7c.2's `AppActionsMenu` props there are its
    own whichever lands first.

## Tests

- **Unit (vitest, `--project unit`).** Under `electron/embedder/`: the
  null-hash download, the pick and stage IPCs, the EP write and its
  eviction, the session's EP choice. Under `lib/embedder/`: HF-id
  resolution against fixture API JSON, the card at the resolved SHA and
  the no-license card, the native runtime's EP and eviction, the EP
  write inside `withLocalModelHold` (refused under the removal mark,
  holding off a Remove until the write settles) on both runtimes, the
  collision check's marked id, the catalog's desktop defaults, the two
  EP tables. If 7.16 hasn't landed: the health function, the label and
  the reason text, and the platform key.
  `lib/db/embeddings/field-rows.test.ts` for the per-story count. The
  stale-count store's per-story map and `refreshEmbeddingStatus`'s
  per-story ordering (`lib/stores/ui/embedding-status.test.ts`,
  `lib/embedder-swap/app-deps.test.ts`). The dialog machine's new
  transitions. Mutation-check the null-hash, the
  EP-fallback and the per-story-count assertions, restoring by copy:
  a green run alone proves little in this repo.
- **Component (vitest).** `components/compounds/embedder-download-dialog.test.tsx`:
  the HF-id and import paths with a fake driver, the leftover clear,
  the smoke-test retry and the install hold.
  `components/compounds/embedding-models-panel.test.tsx`: the drain
  kicks, the aggregate's re-reads and its push.
- **Storybook**, plays in the browser project.
  `embedding-models-panel.stories.tsx`: `+ Add model`, the EP select
  shown, hidden and refused, the aggregate's rows, empty state and
  loading. `embedder-download-dialog.stories.tsx`: `hf-input`,
  `validation-failed`, collision, `ep-picker` with `Advanced`, the
  no-license card, and `import-confirm` with the id field.
- **E2E (desktop).** `e2e/tests/embedder-import.spec.ts`, stubbing main's
  file dialog. The HF-id download stays out of E2E: the download origin
  is allowlisted to Hugging Face ([testing.md → Embedder in E2E](../../../../testing.md#embedder-in-e2e)).
  Assert the settled folder and rows, never the stale flags the drain
  clears (lessons entry).
- **Manual and device.** The first task's runs; an HF-id install on the
  desktop dev build and the slot AVD; a file import and a turn on the
  AVD. Recorded in Implementation notes; a Fold check is optional and
  never blocks.

## Open questions

None open. The ten planning questions are settled in Implementation
notes: 1 to 5 under
[Developer decisions](#developer-decisions), 6 to 10 under
[Deviations from the brief](#deviations-from-the-brief).

## Implementation notes

Shipped as three stacked PRs by layer: the execution providers (Tasks
1–5), the install paths (Tasks 6–15), and `+ Add model`, the aggregate
and the stale-count store (Tasks 16–23). Planning ran to 23 tasks with
no split (developer, 2026-12-06).

### Execution providers per platform

| Platform | Execution providers | How established                                                                                                                                                                                                                                                                                                             |
| -------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android  | `cpu`, `nnapi`      | Slot AVD (x86_64), debug build: each built a session through the row's tested change and passed `Test embedder`. The emulator's NNAPI is the reference CPU driver, so `nnapi` shows the runtime takes it, not a speed-up. `xnnpack` is left out: its tested change segfaulted the app, twice.                               |
| iOS      | `cpu`               | Deferred platform; not measured.                                                                                                                                                                                                                                                                                            |
| Linux    | `cpu`               | Dev and packaged builds, in Electron main: the import spec's `Test embedder` passed under `runtime.json` `cpu` (`pnpm test:e2e`, `pnpm test:e2e:packaged`), and a `coreml` `runtime.json` ran CPU. `listSupportedBackends()` advertises `cuda` and `tensorrt`, but the packaged build ships no provider library for either. |
| macOS    | `cpu`, `coreml`     | Read from the shipped binaries (`coreml` compiled in; `webgpu` left out as experimental); unverified.                                                                                                                                                                                                                       |
| Windows  | `cpu`, `dml`        | Read from the shipped binaries (`DirectML.dll`); unverified.                                                                                                                                                                                                                                                                |

Desktop passes the EP as `session_options.executionProviders` with
`device: 'cpu'` (transformers.js's device table has no CoreML, and a
repo config naming another device can throw or switch the file it
loads) and `dtype: 'fp32'` pinned, so a repo's `transformers.js_config`
can't move the loader off `model.onnx`; `enableCpuMemArena: false` and
the flat layout's loader options stay. Android passes no
`executionProviders` for CPU: an explicit `['cpu']` turns the CPU arena
off. `effectiveExecutionProvider` is the one fallback rule the native
runtime and the row's picker share; a `runtime.json` with no `catalog`
or `user` source reads as absent on both sides.

### Developer decisions

- **Which stories the aggregate lists (D1, Open question 1).** Every
  non-draft story with stale rows, and every non-draft story whose
  embedder config is broken at zero rows, archived ones included; such
  a row reads `Current embedder unavailable.` A story whose embedding
  settings can't be read lists too, at zero rows, with its own reason
  (Q37).
- **A healthy config with stale rows (D2, Open question 2).**
  `They embed before their branch's next turn.`, or
  `They embed once the switch finishes or is cancelled.` with the
  swap marker stored, from `storyEmbedderReasonText`. Binds 7.16,
  whose slice doc now says so.
- **Which graph an HF-id install uses (D3, Open question 3).** A
  `Model file` select in `ep-picker` when the repo ships more than one
  graph at its root or under `onnx/`, defaulting to root `model.onnx`,
  then `onnx/model.onnx`, then `onnx/model_quantized.onnx`, else the
  first listed.
- **An EP change is tested first (D4, Open question 4).** Inside the
  model's hold the runtime builds an uncached session under the new EP
  and embeds once; only then is `runtime.json` written and the cached
  session retired. A crash during the test leaves the old EP on disk:
  on the AVD, `runtime.json` still held `nnapi` after an `xnnpack`
  change crashed the app.
- **HF-id downloads check LFS files (D5, Open question 5).** Files the
  listing gives an `lfs.sha256` download with it as the expected hash;
  the rest record the streamed hash. A file with no listed hash never
  resumes: main discards its `.part` and downloads it again.
- **The stale-count store is per story (D6).** `storyId → staleTotal`,
  "the most recent call wins" per story, a deleted story's count
  dropped. The reader's focus hook and every reader-route edit went:
  criterion 25 is tested on the store and criterion 33 pins the route
  untouched. Milestone 7's C11 line and Slice 7c.2's two mentions were
  amended with it, and `deleteBranch` now recounts its story even when
  another opens during its branch-list refresh.
- **A local patch of `@huggingface/transformers` 3.8.1 (Q32).**
  `createInferenceSession` cached the first session's promise, so a
  failed first ORT session in Electron main (a D4 test build under an
  EP the machine can't run, a corrupt import, a damaged install) failed
  every later session until restart.
  `patches/@huggingface__transformers.patch` (registered in
  `pnpm-workspace.yaml`) drops a rejected first session from the cache;
  `electron/embedder/transformers-session.test.ts` and the import E2E,
  which runs the corrupt graph first, pin it. It stays a local patch.
- **A failed aggregate read says so (Q31).** The cross-story aggregate
  shows `Couldn't read stories' embedding status.` when its read fails,
  after rows were shown too, so stale rows never read as current; the
  next successful read clears it.
- **The overlay primitive fixes stay app-wide (Q33).** The native
  `Select` layer order, the phone `Select` closing an open keyboard, and
  the keyboard frame `DialogContent` and `AlertDialogContent` share. An
  AVD pass with the keyboard up checked the embedder download dialog,
  the close-chapter modal, the review window at tablet width, the
  collision and import dialogs, and an `AlertDialog` (rollback, whose
  Cancel sat under the keyboard until the frame reached
  `AlertDialogContent`). AI assist was checked only in part: its result
  list stayed out of reach, since wizard assist calls fail on Android
  against the mock (triaged).
- **A dialog closes a keyboard beneath it (Q34).** On native a Dialog
  or AlertDialog opening over a soft keyboard closes it, as a Sheet
  does, unless an `Input` or `Textarea` of its own focuses itself on
  open: that field claims the keyboard through
  `OverlayFieldClaimContext` before the dialog's open check. On the AVD
  the close-chapter modal and the rollback confirm, opened over the
  composer's keyboard, closed it (the modal's list at full height),
  while New branch, opened over that keyboard, kept it for its
  autofocused Name field. Duplicate story's Name kept its own keyboard;
  its opener had already closed the one beneath. New canon in `overlays.md` and `alert-dialog.md`.
- **AI assist's result list stays unchecked on Android (Q35).** One run
  against the dev endpoint failed as the mock did: the first listed
  model failed to load (HTTP 500), and the next returned the same
  empty-body `Invalid JSON response`. The keyboard check of the result
  list stays open with the triaged failure.
- **A curated card shows its input window (Q36).** Each card in the
  curated picker shows the catalog's `maxInputTokens` as one
  translated field, `up to 512 tokens`, beside its size and dim.
- **Unreadable settings list at zero rows (Q37).** A non-draft story
  whose embedding settings can't be read is listed by the aggregate at
  any count, as D1 lists a broken config, with the reason
  `Its embedding settings can't be read.`
- **A deleted story's count can't land after it (Q38).** `deleteStory`
  calls `forgetEmbeddingStatus`, which ends the story's refresh
  generation in `refreshEmbeddingStatus`'s own sequencing before it
  drops the count, so a refresh already in flight publishes nothing;
  this replaces the race the plan's Monitor had accepted.

### Deviations from the brief

Two implementer choices keep their plan ids (IC2, IC20).

- **The install hold is per step.** The download step and the commit
  step each run inside `withLocalModelHold`, not one hold from the
  clear through the commit: the hold wraps one async function, and a
  user-paced retry sits between the steps. A refusal under the removal
  mark fails the run before that step touches disk.
- **An EP change releases its retired session once idle (IC2, Open
  question 6).** Desktop runs the change (the test build, the write and
  the retire) inside main's per-folder call count, as every other call
  on the folder runs since Slice 7.5, so a Remove after a renderer
  reload is still refused mid-change; the retired pipeline is released
  when that count returns to zero. Native releases through
  `onLocalModelIdle`. Two sessions of a model can briefly coexist. The
  release stays per folder, not per pipeline: an EP change is
  user-initiated, and the drain's passes and turns leave the folder
  idle between bursts.
- **Cleanups go through a per-model registry (Open question 7).**
  Every `deletePartial` runs through `runModelCleanup`, and each
  attempt's first disk step awaits the model's pending cleanup. An
  abandoned run registers its cleanup at once, and a cleanup deletes
  only after the cleanups registered before it.
- **No install starts while an installed-models rescan is pending
  (Open question 8).** A `use-curated` resolved meanwhile waits for
  the listing to land and rechecks its collision there; a failed
  listing drops it and says so under `+ Add model`.
- **A committed install is never a partial (IC20).** `deletePartial`
  on both platforms keeps a folder holding a regular `meta.json`, and
  a download or stage into one is refused. So a Cancel landing during
  the commit can leave a committed install: Cancel then waits for the
  commit and resolves with its real outcome. The panel refreshes its
  listing after a failed install, whose commit may have landed before
  the error arrived, and not after a cancel. Criterion 27's "call
  nothing" is read as the drain kick, which a failure never makes.
- **Each native download attempt starts uncancelled (Open question
  9).**
- **An `lstat` guard on every main write path (Open question 10)**:
  `inspectForWrite` on the install commit, the downloads, `runtime-ep`
  and the stage copy, and `holdsManifest` (a real folder holding a
  regular `meta.json`) on the last-test write. Main also claims a model
  folder for each write (a stage, a commit, a partial delete) and
  refuses, never queues, a write that finds it claimed; a stage and a
  partial delete are also refused while main's call count for the
  folder is above zero. A pick, a stage or a download is released or
  cancelled only by the window that owns it, and all three end with its
  document.
- **`download-file` returns the streamed hash** and the renderer
  compares it, so a desktop mismatch reaches `hash-mismatch` rather
  than a retryable `verify-error`. Cancel from a retryable download or
  verify failure discards the kept bytes.
- **`runtime-ep` accepts a staged folder** (no `meta.json`) for the
  install paths, refusing only a missing or linked folder.
- **The import stage.** Desktop's copy checks its `AbortSignal` with
  `throwIfAborted` on entry, before it opens the read stream and after
  the copy loop, and hands the signal to the read stream, which stops
  the copy between chunks, so a Cancel never surfaces as an uncaught
  exception in main, and macOS picks pass `noResolveAliases`
  so a file picked through a link keeps the link's name. Android
  copies each pick from its content URI with legacy `copyAsync`
  (`File.copy` in `expo-file-system` 55 refuses a content URI), so a
  Cancel lands between files.
- **A failed smoke test says the files were removed**, or that they
  couldn't be and how a later install clears them, and with more than
  one EP on the platform names the EP and suggests another.
- **The dialog has one mount at panel level**, keyed per open, so a
  rescan that drops a row can't unmount an open dialog; hosts memoize
  `init`. An `installed` resolution carries the canonical model id, and
  an HF id naming a catalog entry resolves `use-curated`. The license
  state and its card action carry a `variant` union (`catalog`, or
  `hf-id` with its seed), so an HF-id license without a seed can't be
  built.
- **A row's EP change and its `Test embedder` state live in an
  app-wide UI store** (`lib/stores/ui/installed-model-runs.ts`), keyed
  by folder, so neither a failed listing that unmounts the rows nor
  closing and reopening App Settings drops them; the two exclude each
  other on a row.
- **"The open story" for the drain kick is `currentStoryStore`'s
  story**, which is never cleared: after a story has been open, a kick
  from the landing warms that story's open branch, harmlessly.
- **The aggregate also re-reads when App Settings regains focus**, so
  a re-index done in a Story Settings it opened shows on return.
- **The dialog's option fields are one react-hook-form form**
  (`InstallOptionsForm`), shared by `ep-picker` and the import
  confirmation.
- **Native `runtime.json` writes have no link check.** `expo-file-system`
  exposes no link information, so Open question 10's refusal is
  desktop-only.
- **A native `Select` opens above a dialog**: its layer sits at
  `zIndex` 60, between `Dialog`'s overlay (50) and the Toaster (100),
  on the phone sheet and the tablet popover alike. The phone sheet also
  closes a keyboard already up first. That part is new canon for
  `Select`: `forms.md` had its sheet lift with the keyboard, and the
  lesson called its gap accepted. It aligns `Select` with the rule
  `overlays.md` already set for `Sheet`.
- **A phone dialog stays above the soft keyboard.** `DialogContent`
  and `AlertDialogContent` reserve the keyboard's height and cap the
  panel against the space left, and `InstallOptionsForm` scrolls its
  fields above pinned actions, so `Cancel` stays reachable with
  `Advanced` open. Also new canon, in `overlays.md` and
  `alert-dialog.md`; before, a dialog's cap ignored the keyboard.

### Monitor outcomes

- **The execution-provider facts** came from plain Node at planning;
  on the slot AVD `xnnpack` crashed the app during its test (a SIGSEGV
  in `libonnxruntime.so` inside the session's first run, twice), so it
  left Android's table, as it had crashed the PoC on a Galaxy Fold 7
  ([PoC findings](../../../../memory/retrieval.md#performance-characteristics--poc-findings)).
  The Electron-main and packaged runs agreed with Linux's row.
- **The `dtype: 'fp32'` pin held:** the E2E specs that embed with the
  cached MiniLM pass with it.
- **Android picks keep `copyToCacheDirectory: false`:** `copyAsync`
  copied a ~90 MB graph from its content URI on the slot AVD, and five
  imports left the app's open file count flat.
- **The E2E stub of `dialog.showOpenDialog` reaches main** because main
  looks the method up at call time; with a reference bound at import
  the spec fails at the stub's call count.
- **A truncated graph fails its smoke test:** ORT rejects it with
  `Protobuf parsing failed`, and main doesn't crash.
- **A `refreshEmbeddingStatus` straddling `deleteStory` stores no count
  for the deleted story (Q38).** `forgetEmbeddingStatus` ends the
  story's refresh in flight: its generation is no longer the latest,
  so the count is dropped, and a refresh begun later publishes as
  usual.

### Records

- **Hugging Face id installs (criterion 20).**
  `Xenova/all-MiniLM-L12-v2` (outside the catalog; its card names no
  license) installed on the desktop dev build and on the slot AVD with
  `onnx/model_quantized.onnx` picked: the no-license card took
  `Accept & install`, `verifying` showed `hash matches` for the LFS
  graph and recorded hashes for the three JSON files, and the row listed
  `HF` at 384 dim and passed `Test embedder`.
- **A file import and a turn on the AVD (criterion 20).** The fp32
  MiniLM-L6 graph (~90 MB) and its three JSON files, picked from
  Downloads through the document picker, imported as
  `device-org/minilm-fp32`, listed `Custom` at 384 dim and passed
  `Test embedder`; `The Veilstone Courier` switched to it, re-indexed,
  and took a turn against the mock LLM. The Fold check was not run
  (optional).
