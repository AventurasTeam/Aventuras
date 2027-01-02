# Embedding model management

Curated catalog, onboarding, on-disk layout, download flow, license
attestation, removal, init-failure handling, and staleness UI for
the embedding model the retrieval pipeline depends on. Companion to
[`retrieval.md`](./retrieval.md), which covers what retrieval does
with the model once it's installed.

---

## What this doc owns

- The model-side contract — catalog shape, file bundle, on-disk
  layout, where embedder config lives in Settings.
- The user-facing lifecycle — first-launch, swap, removal, license
  attestation, error states.

What it explicitly does not own:

- The retrieval algorithm or per-query KNN flow — see
  [`retrieval.md`](./retrieval.md).
- Wire-level wireframes for the App Settings and Story Settings
  Memory tabs — those land at the per-screen design pass; this doc
  defines the contract those screens have to satisfy.

---

## Curated catalog

A bundled JSON file, shipped with each app release, lists the
embedding models we've vetted for inclusion in the picker. v1 ships
with several entries spanning the size / performance trade-offs;
the user picks one (or imports a custom file, or skips and uses a
provider's embedder). The catalog is metadata only — no model files
are bundled with the app.

Per-entry shape:

```json
{
  "version": "2026-05-08",
  "models": [
    {
      "id": "Xenova/all-MiniLM-L6-v2",
      "displayName": "MiniLM-L6 (lightweight)",
      "shortDescription": "Small, fast, English-focused. Default for mobile.",
      "size_bytes": 25000000,
      "dim": 384,
      "huggingfaceRevision": "<pinned commit hash>",
      "files": {
        "model.onnx": { "repoPath": "onnx/model_quantized.onnx", "sha256": "..." },
        "config.json": { "repoPath": "config.json", "sha256": "..." },
        "tokenizer.json": { "repoPath": "tokenizer.json", "sha256": "..." },
        "tokenizer_config.json": { "repoPath": "tokenizer_config.json", "sha256": "..." }
      },
      "default_ep": {
        "android": "cpu",
        "ios": "cpu",
        "linux": "cpu",
        "macos": "cpu",
        "windows": "cpu"
      },
      "tags": ["mobile", "lightweight", "english", "default"]
    }
  ]
}
```

- **`id`** — canonical Hugging Face id; doubles as the storage folder
  name (sanitized) and the row's `model_id` value in vec0.
- **`huggingfaceRevision`** — a pinned commit hash. The model card
  and files are fetched at this revision. Defends against post-curation
  edits to the model card or weights.
- **`files`** — one entry per file, keyed by the canonical on-disk
  name (the four core files, plus any `*.onnx_data` sidecar), carrying
  the Hugging Face repo-relative `repoPath` and the
  `sha256` verified after that file's download completes. A file
  and its digest are one record so neither can exist without the
  other; a malformed or missing digest fails the import-time parse.
- **`default_ep`** — per-platform execution provider, set at
  curation time based on our pre-release testing, and one of the
  platform's [execution providers](#execution-providers-per-platform):
  a catalog naming any other fails its parse, so a typo never runs CPU
  quietly.
  v1 default posture is `cpu` everywhere unless we have explicit test
  evidence justifying a non-CPU pick. The desktop keys stay `cpu`:
  Electron main can't read the catalog, so it runs a curated model with
  no `runtime.json` on CPU, and a catalog test pins every desktop
  default to it. User-overridable per-model in Settings (see
  [Embedder failures](#embedder-failures)). No runtime detection or
  try-and-fall-back; we ship what we tested.
- **`tags`** — UI filtering hints (mobile, desktop, lightweight,
  heavy, multilingual, etc.). One entry may carry the `default` tag
  for the recommended pick. `english` marks a model that only ranks
  English, and drives the
  [story language](../ui/screens/story-settings/story-settings.md#story-language)
  warning.

Catalog updates ship in app releases. Remote-fetch with bundled-fallback
is a possible later extension; v1 keeps it bundled-only.

### Execution providers per platform

The execution providers each shipped runtime can build a session
under and embed with: `onnxruntime-node` 1.21.0 under transformers.js
in Electron main on desktop, and `onnxruntime-react-native` over the
Android runtime 1.31.0 on Android. The renderer holds this table in
`lib/embedder/execution-providers.ts`, keyed by the catalog's platform
keys, and Electron main a copy in
`electron/embedder/execution-providers.ts`, since main can't import
`lib/`; a test fails when the two disagree.

| Platform | Execution providers | How established                                                                                                                                                                                                                                                                                                                                                                |
| -------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Android  | `cpu`, `nnapi`      | Slot AVD (x86_64), debug build: each built a session through the row's tested change and passed `Test embedder`; the emulator's NNAPI is the reference CPU driver. `xnnpack` is left out: its tested change segfaulted the app in the session's first run, as it crashed the PoC on a Galaxy Fold 7 ([PoC findings](./retrieval.md#performance-characteristics--poc-findings)) |
| iOS      | `cpu`               | Deferred platform; not measured                                                                                                                                                                                                                                                                                                                                                |
| Linux    | `cpu`               | Dev and packaged builds, in Electron main: `cpu` built a session and embedded; `listSupportedBackends()` advertises `cuda` and `tensorrt`, but no provider library for either ships, so neither is offered                                                                                                                                                                     |
| macOS    | `cpu`, `coreml`     | Read from the macOS binaries (`coreml` compiled in; `webgpu` left out as experimental); unverified                                                                                                                                                                                                                                                                             |
| Windows  | `cpu`, `dml`        | Read from the Windows binaries (`DirectML.dll` ships); unverified                                                                                                                                                                                                                                                                                                              |

A platform whose table holds one EP shows no `Execution provider`
picker anywhere, on rows or in dialogs, and neither does a platform the
renderer can't key. A `runtime.json` naming an EP the platform's table
lacks (a folder copied from another device) runs the default instead:
a curated entry's `default_ep[platform]`, else CPU (on desktop always
CPU). The curated entry is the one whose folder the id names, so an id
differing from the catalog's in case only still runs its default. A `runtime.json` with no `catalog` or `user` source reads as
absent on both sides, so it runs the default too. Where the model's row
shows a picker, it starts from that default, never the foreign EP.

On desktop a session builds with `device: 'cpu'`, `dtype: 'fp32'` and
`executionProviders: [ep]`: the `dtype` stops a repo's own
`transformers.js_config` suffixing the graph's file name, and the
`device` stops its configured device throwing before the picked EP
applies.

---

## Onboarding

Onboarding's Step 4 picks the embedder, after provider configuration.
Hard-gated: story creation is blocked until the user configures an
embedder, there or later in Settings. There is no retrieval fallback
in v1 — embedder is required to create a story. LLM-only retrieval is
post-v1 parked-until-signal, see
[`parked.md → Mode-3 (LLM-only retrieval)`](../parked.md#mode-3-llm-only-retrieval).

The step's layout, its single grouped picker, its exits and the
advanced-setup link are
[`onboarding.md → Step 4 — Pick an embedder`](../ui/screens/onboarding/onboarding.md#step-4--pick-an-embedder).
A curated pick runs this doc's [Download flow](#download-flow); the
advanced-setup link lands on App Settings · Embedding models, where
[custom file import](#custom-file-import) and Hugging Face id installs
live.

Provider config and embedder config are the two configuration gates
v1 imposes on first-launch, written together by the wizard's exit
([`onboarding.md → What gets seeded silently`](../ui/screens/onboarding/onboarding.md#what-gets-seeded-silently)).

---

## Storage layout

Each installed model lives in a self-contained folder inside an
app-private embedders directory. Folder name is the model's
canonical `id` lowercased, with `/` replaced by `--` to be
filesystem-safe. While another folder's name differs from an id's
folder name in case only, desktop and Android both refuse that id
rather than act on either folder.

```
<embedders-root>/
  xenova--all-minilm-l6-v2-q8/
    model.onnx
    config.json
    tokenizer.json
    tokenizer_config.json
    meta.json
    LICENSE.txt          # frozen at agreement time (curated and HF-id paths)
    .attestation         # acceptance timestamp + license SHA256 + source URL + revision
    runtime.json         # { ep: 'cpu' | 'nnapi' | ..., source: 'catalog' | 'user' }; absent for curated until user overrides
    last-test.json       # { at, ok, message? } from the last Test embedder; absent until the first test
  baai--bge-base-en-v1.5/
    ...
```

Per-platform `<embedders-root>`:

| Platform | Path                                                 |
| -------- | ---------------------------------------------------- |
| Android  | `<internal>/files/embedders/`                        |
| iOS      | `<documents>/embedders/`                             |
| Linux    | `~/.config/Aventuras/embedders/`                     |
| macOS    | `~/Library/Application Support/Aventuras/embedders/` |
| Windows  | `%APPDATA%\Aventuras\embedders\`                     |

On desktop all three paths are Electron's per-app userData directory
(models live next to the SQLite DB); dev builds use the
`aventuras-dev` userData dir, giving dev/prod separation for free.

The folder is self-contained — removal is a recursive delete, and
copying a folder to a new device transports the agreed-to license
along with the model. Non-catalog installs (Hugging Face id and
custom import) always carry `runtime.json`, written with the picked EP
before their smoke test; a custom import carries no `LICENSE.txt`.

A download writes only the four core files and `*.onnx_data` sidecars,
each name matched exactly: on desktop main refuses any other name, so
no download writes one of the folder's own files (`meta.json`,
`LICENSE.txt`, …), in another casing or with a trailing dot included.

`last-test.json` holds the model's last `Test embedder` outcome: `at`
(epoch ms), `ok`, and the failure's `message` (capped at 500
characters) when it failed. Only that button writes it, after its
smoke test and while it holds the model, and only into a folder that
already holds `meta.json`. A download's own smoke test records
nothing, so a fresh install or a reinstall reads as never tested. The
scan reads it onto `InstalledModelInfo.lastTest`; an absent or
malformed file reads as never tested and marks nothing damaged.

### On-disk manifest (`meta.json`) and inventory scan

Every installed local model — curated catalog, custom HF-id, or custom
file import — carries the same four core files flat in its folder
(`CORE_LOCAL_FILES`: `model.onnx`, `config.json`, `tokenizer.json`,
`tokenizer_config.json`) plus zero or more optional external-weights
sidecars (`*.onnx_data`, kept at their protobuf-referenced basename so
ORT resolves them alongside `model.onnx`). Requiring `config.json` on
mobile as well as desktop keeps one manifest contract, one import
surface, and cross-device folder portability.

`meta.json` is the atomic install-commit marker and single on-disk
metadata/manifest record, written only after the smoke-test embed
succeeds:

```ts
type LocalModelSource = 'catalog' | 'hf-id' | 'custom-import'

type LocalModelMeta = {
  id: string // canonical '<namespace>/<model>'
  source: LocalModelSource
  installedAt: number // epoch ms
  dim: number // positive integer verified by smoke-test
  files: string[] // required filenames on disk (4 core + any *.onnx_data sidecars)
  documentPrefix?: string // non-catalog only; defaults to '' when absent
  queryPrefix?: string // non-catalog only; defaults to '' when absent
}
```

- **Legacy backfill:** Existing curated installs whose `meta.json` holds
  only `{ id, installedAt }` backfill `source: 'catalog'`,
  `dim: entry.dim`, and `files: Object.keys(entry.files)` in memory from
  the bundled catalog — no forced re-download.
- **Immutability:** `dim` and prefixes are locked at install/import
  time. Changing a prefix changes the vector space, so prefixes are not
  editable in place on an installed model (changing requires `Remove` +
  re-import, or importing under a new id and swapping affected stories).
- **Inventory scan (`listInstalled` / `InstalledModelInfo`):** Desktop
  (Electron main) and native (`expo-file-system`) scan every directory
  under `<embedders-root>`:
  - Directories without `meta.json` are skipped (partial/in-flight
    downloads never surface as installed or corrupt).
  - When `meta.json` parses, the scanner checks existence of every file
    in `CORE_LOCAL_FILES ∪ meta.files`, opportunistically reads
    `<model-dir>/runtime.json` into optional
    `runtimeEp?: { ep: string; source: 'catalog' | 'user' }`, the EP
    named as read (a reader filters it through the platform's table)
    (absent or malformed `runtime.json` leaves `runtimeEp` undefined
    without marking the install corrupt), and surfaces
    `InstalledModelInfo` (`{ id, source, sizeBytes, installedAt, dim,
documentPrefix?, queryPrefix?, runtimeEp?, lastTest?, missingFiles,
corruptMeta? }`). A non-catalog entry without a positive integer `dim`
    sets `dim: null, corruptMeta: true`.
  - When `meta.json` exists on disk but fails JSON parse or schema
    validation, is a legacy curated manifest whose id the catalog
    doesn't hold, or names an id whose folder isn't this one (the
    runtime loads a model from the folder its id names), scanning
    continues for other folders and emits an entry
    with `corruptMeta: true`, `dim: null`, `sizeBytes`, and derived id
    (`dirName.replaceAll('--', '/')`) so App Settings · Embedding models
    still exposes the folder for `Remove` rather than stranding disk
    space silently.
  - A model is **ready** iff `missingFiles.length === 0 && !corruptMeta
&& dim != null && Number.isInteger(dim) && dim > 0`. Pickers and
    swap-candidate lists include only ready models.

---

## Download flow

The user-facing dialog for this flow is wireframed in
[`ui/patterns/embedder-download.md`](../ui/patterns/embedder-download.md)
— that pattern carries the per-state UI and copy. This section
captures the data semantics: what the system fetches, writes,
verifies, and persists.

For curated catalog entries:

1. User picks a curated model in onboarding, in App Settings ·
   Embedding models · Add model, or in Story Settings · Memory's
   Switch embedder.
2. App fetches the model card from Hugging Face at the catalog
   entry's pinned `huggingfaceRevision`. If the fetch fails
   (network, HF unreachable), block with `Couldn't reach the model
source. Check your connection and try again.` No cached-license
   substitution — we explicitly want the live one at this revision.
3. **License dialog** renders: model name, total size, license
   title, scrollable license text, source URL, revision hash.
   License text resolves in two tiers, both dynamic (the catalog
   maintains no license URLs): a standard HF license tag
   (`apache-2.0`, `mit`, …) fetches the real license text from the
   HF-staff `choosealicense/licenses` dataset mirror at a pinned
   revision; a tag with no standard text (proprietary tags like
   `gemma`, `license: other`, or no tag) falls back to the model
   card body, labeled as a model card, surfacing the card's
   `license_link` when the author declared one (a repo-relative link,
   `LICENSE` say, opens in the repo at the pinned revision). A non-404
   failure fetching standard text blocks like any card-fetch failure —
   no silent fallback for a license that does have standard text.
4. **Decline** — no download, no state change. User stays on the
   previous selection. Pre-download state.
5. **Accept** — download begins with progress bar, resumable on
   network blip. Each required file is fetched and SHA256-verified
   against the catalog entry's expected hashes — `model.onnx`,
   `config.json`, `tokenizer.json`, `tokenizer_config.json` for a
   typical model; a sharded ONNX export adds a weights sidecar
   (`*.onnx_data`) fetched and verified the same way, keyed in the
   catalog's `files` map by the basename the graph references.
6. **Cancel mid-download** — distinct from Decline. The transfer is
   aborted (desktop through an `AbortSignal` on the main-process
   fetch, Android by pausing the resumable), and only once it has
   settled are the partial files deleted — deleting under a live
   writer races the final rename. No license-acceptance is recorded;
   acceptance is contingent on completion (see
   [License attestation](#license-attestation)). A cancel from a
   retryable failure (the kept bytes of a network drop or a failed
   check) deletes those bytes too; a cancel once the install commit
   (step 7's writes) has started waits for it and reports its real
   outcome, the install or its failure. On desktop a window whose
   document goes (it navigates, a reload included, closes, or its
   renderer crashes) takes its downloads with it: main aborts each,
   since the dialog that would cancel and clean up went with it, and
   what they wrote stays as a leftover partial.
7. **All files verified** — smoke-test embed runs once to verify the
   graph loads and matches `entry.dim`, then `LICENSE.txt` is written
   from the dialog text, `.attestation` is written with timestamp +
   license SHA256 + source URL + revision, and `meta.json` is written
   atomically (`source: 'catalog'`, `dim`, `files`) as the install
   commit marker. The model is now usable.

Failure modes during the run:

- **SHA256 mismatch** on any file — abort the download, delete
  partial files, surface `Verification failed. The downloaded file
doesn't match the expected hash. Try again later.` Don't
  auto-retry; the mismatch may indicate corruption or a rotated
  upstream that the catalog hasn't caught up to. Desktop hashes each
  file as it streams, so its download stops at the first mismatched
  file; Android hashes once every file is down, so its mismatch
  surfaces at the verify step after the whole transfer.
- **Network drop** — transient blips continue in-session without
  user action (desktop resumes the partial via Range, for a file with
  a published hash; Android retries the same resumable with backoff).
  A hard drop surfaces the failed state with a Retry that restarts the manifest. Files
  already complete on disk are re-hashed and skipped, so only the
  unfinished ones transfer again; desktop additionally continues an
  interrupted file from its staged partial via Range, again only for
  a file with a published hash (a file without one downloads from the
  start).
- **Disk-full** mid-download — abort, delete the partials (unlike a
  network drop, keeping them helps nothing and holds the space), and
  surface a clear error.
- **A delete that doesn't happen** — each delete above runs once its
  step has settled. When it fails, or main refuses it (another write
  holds the folder, or a call is running on it), the failure's copy
  says the files couldn't be removed instead of that they were, and
  says how they go: a curated install re-hashes what is on disk and
  keeps the files that match, a Hugging Face id install clears the
  folder before it downloads, and an import clears it before staging.
- **Verification could not run** — distinct from a mismatch. If the
  digest is never computed (missing platform crypto, unreadable
  file), the failure says so and offers Retry, which resumes from
  what is already downloaded rather than discarding it.
- **Model loads but the graph is rejected** — after the digests
  check out, the model is loaded once via smoke-test embed before
  `meta.json` is written (verifying `smoke.dim === entry.dim` for
  curated entries). Bytes that hash correctly but cannot execute or
  disagree on dim never register as installed.

For a Hugging Face id (the
[custom HF id variant](../ui/patterns/embedder-download.md#custom-hf-id-variant)):

1. **Resolve.** `/api/models/<id>?blobs=true` gives the repo's
   canonical id (a request in other casing redirects to it), its
   current commit SHA and the file listing, with each file's size and,
   for files stored in LFS, their SHA256. Every later request (card,
   license, downloads) pins that SHA, never `main`, so the license
   accepted and the files fetched come from one revision, and
   `meta.json` takes the canonical id. A 401 or a 404 reads as not
   found (Hugging Face answers an absent or private repo with 401); a
   gated repo is refused, since v1 sends no Hugging Face token. A
   published SHA256 that isn't 64 hex digits fails the resolve like a
   listing the app can't read, so a published hash is never dropped.
2. **Validate** the listing per the pattern's
   [Validation rules](../ui/patterns/embedder-download.md#validation-rules),
   and refuse an id that names a catalog entry or an install
   ([Naming collision](../ui/patterns/embedder-download.md#naming-collision-with-curated)).
3. **License dialog** at that SHA, as for a curated entry. A card that
   names no license shows the no-license copy and can still be
   accepted; `LICENSE.txt` then holds the card's text.
4. **Download.** A file the listing gives an LFS SHA256 (the graph, its
   sidecars, any JSON file stored in LFS) downloads with that hash as
   its expected one: a mismatch is the SHA256-mismatch failure above,
   and a retry skips completed files and resumes a partial by Range.
   Every other file downloads with no expected hash; its SHA256 is
   computed while it streams, and a retry fetches it again from the
   start, since nothing tells a stale partial from this commit's
   bytes. The first download of a dialog run clears a leftover partial
   under the id (a folder with no `meta.json`) and must succeed in
   doing so before any file downloads; an in-dialog retry keeps what
   is there and resumes. A clear that throws, or that deletes nothing
   (main refuses a folder another write holds or a call of its own
   runs on, and a folder holding `meta.json` stays), fails the step as
   a retryable download failure of its own (the leftover couldn't be
   cleared; nothing downloaded), and the retry clears again.
5. **Install.** The picked EP goes into the staged folder's
   `runtime.json` (`source: 'user'`), the smoke-test embed runs under
   it and returns the dimension, and the commit writes `LICENSE.txt`,
   `.attestation` (license name and kind, license SHA256, source URL,
   the resolved SHA and every file's SHA256) and `meta.json`
   (`source: 'hf-id'`, `dim`, `files` with any sidecars, and any
   non-empty prefix), `meta.json` last.

The download step and the install step each run inside the model's
hold ([Removal](#removal)), so a Remove can't start mid-step; a hold
refused because a remove of the same id is under way ends the install
before anything is cleared or written.

**Implementation note — HF endpoints.** The downloader and
model-card fetch call Hugging Face's documented endpoints directly
(`/api/models/<id>/revision/<rev>` for card metadata,
`/api/models/<id>?blobs=true` for a Hugging Face id's commit and file
listing, `<id>/raw/<rev>/<file>` and `<id>/resolve/<rev>/<file>` for
content) rather than going through the `@huggingface/hub` SDK.
Decided at M3.1a implementation: Range-based resume, incremental
SHA256, and per-file progress all need raw `Response` streaming
control, and the SDK's `downloadFile` / `modelInfo` are thin
wrappers over these same URLs — the dependency added no coverage.
Standard license text comes from the
`datasets/choosealicense/licenses` repo (HF-staff mirror of
choosealicense.com) pinned at a fixed revision; every standard HF
license tag maps 1:1 to `markdown/<tag>.md` there.

### Custom file import

App Settings · Embedding models' `+ Add model` offers
`Import custom files…` for users with local model files outside the
curated catalog. Both desktop and mobile require the same four core
files (`model.onnx` — or another `*.onnx` graph file normalized to
`model.onnx` on copy — `config.json`, `tokenizer.json`,
`tokenizer_config.json`) plus any optional external-weights sidecar(s)
(`*.onnx_data`, copied with their original protobuf-referenced
basename preserved and recorded in `meta.files`).

**The pick comes first.** On desktop Electron main opens the OS file
dialog and keeps the picked paths: the renderer gets each file's name
and size and one opaque pick handle, never sends a path back, and main
copies a pick by its handle. Main refuses a pick from inside
`<embedders-root>`, releases a pick or cancels a stage only for the
window that owns it, and drops everything a window owns, aborting its
running stage and its downloads, when the window's document goes: it
navigates (a reload included), the window closes, or its renderer
crashes. On Android the document picker hands the renderer content
URIs, which it copies itself with the legacy `copyAsync` straight from
the `content://` URI (the `File.copy` of `expo-file-system` 55 refuses
one). A pick lives until the dialog resolves, so a retry copies again
from the same files.

Flow:

1. **Confirmation** — the dialog opens on the picked files: the
   attestation copy, a `Model id` field checked as typed (the id rule
   and the collision check below), the file list with sizes, the
   `Execution provider` picker and a collapsed `Advanced` disclosure,
   per the pattern's
   [Custom-import variant](../ui/patterns/embedder-download.md#custom-import-variant).
   `Import` stays disabled until the id passes and the set is complete:
   exactly one graph and all three JSON files, plus only sidecars. The
   picker lists the platform's
   [execution providers](#execution-providers-per-platform) and shows
   only where there is more than one; with one, that one is used and no
   picker shows, here or on the model's row. Warning copy explains that
   the wrong choice can crash the app on subsequent embed calls.
   `Advanced` holds optional `Document prefix` and `Query prefix` text
   inputs (default empty, preserved verbatim without trimming trailing
   whitespace) and a note that v1 uses mean pooling and L2
   normalization. (The custom Hugging Face id path carries the same
   collapsed `Advanced` prefix disclosure.)
2. **Copy** — the files are copied into
   `<embedders-root>/<sanitized-id>/`, the graph renamed `model.onnx`,
   each file's SHA256 computed as it copies. The model's own folder is
   the staging area: no scan lists it before `meta.json` lands. Main
   serializes writes per model folder: a stage, an install commit and
   a partial delete each claim the folder, and whichever finds it held
   is refused, never queued (the stage as an invalid request, the
   commit with an error, the delete deleting nothing). Every claim is
   released when its write ends, an aborted stage's after its cleanup.
   A stage and a partial delete are also refused while main's
   per-folder call count is above zero (an embed, a token count, a
   smoke test or an execution-provider change running on the folder): a
   renderer reload resets the renderer's hold, not that count. A stage
   and a partial delete, like a remove, then hold the folder alone until
   they end: main refuses any call on the folder meanwhile, and refuses
   an execution-provider change while another runs on the same folder.
3. **Execution provider** — the picked EP is written to the folder's
   `runtime.json` (`source: 'user'`).
4. **Smoke-test embed** runs under that EP and must return a vector
   with a positive integer dimensionality, which becomes the model's
   persisted `dim`. Testing under the chosen EP catches a mismatch at
   import rather than at first turn-time use. On failure the staged
   folder is deleted and the dialog returns to the confirmation with
   the picks and values kept, so the user can try a different EP; the
   retry copies again and builds a fresh session.
5. **Commit** — `.attestation` records the user's attestation, the
   import timestamp and each file's SHA256, and `meta.json` records
   `source: 'custom-import'`, the smoke-tested `dim`, `files[]` and any
   non-empty `documentPrefix` / `queryPrefix`, written last. No
   `LICENSE.txt` is written (none was fetched).

A cancel or a failed copy deletes the staged folder; a cancel once the
commit has started waits for it and reports its real outcome, the
install or its failure, a failed commit's cleanup included. The import, from the copy through the commit,
runs inside the model's hold ([Removal](#removal)); a hold refused
because a remove of the same id is under way ends the import before
anything is copied.

User-supplied id format follows the HF convention
(`<namespace>/<model>`, restricted to safe segment characters
`^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$` with no `..` or `--` and no
segment starting or ending with `.` or `-`, so a folder name maps back
to one id). On desktop main checks every model id the renderer sends by
the same rule, and on Android the download driver and the runtime check
every id they write under, `Remove`'s excepted on both: a damaged
folder's derived id can break the rule, and the folder must stay
removable. Collision checks compare `sanitizeModelDirName(id)` (lowercased
`/` → `--`) against every existing install under `<embedders-root>`
(including damaged folders) and every curated catalog entry, so a
custom import cannot shadow a catalog model or inherit curated
prefixes; an id whose folder is being removed counts as installed. A
folder with no `meta.json` is a leftover partial from an interrupted
install, not a collision: it is cleared before the copy. A folder
holding `meta.json` is never cleared or written into by an install.
On desktop main refuses one at the stage, at the install commit and
at each download, which checks before it starts and again once the
response arrives, before it opens the `.part` file and before each
rename, so a folder that became an install meanwhile is refused. On
Android the download, the stage and the commit refuse one. On both, a
commit never makes the model's folder: it is refused unless every file
its manifest lists is a regular file the download or the stage left
there.

---

## License attestation

Three paths produce different attestation records:

| Path             | License source                                                                                 | Attestation contents                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Curated download | Live fetch — pinned license dataset (standard tags) or model card fallback                     | timestamp, license SHA256, source URL, revision hash, license text in `LICENSE.txt`                                                           |
| Hugging Face id  | Live fetch at the resolved commit, the same two tiers; the model card when it names no license | timestamp, license name and kind, license SHA256, source URL, resolved commit SHA, every file's SHA256, license or card text in `LICENSE.txt` |
| Custom import    | User's assertion                                                                               | timestamp, the user's attestation, file SHA256s, no license text                                                                              |

The license SHA256 is computed by whatever writes `LICENSE.txt`, from
the exact text it writes: Electron main on desktop, the download
driver on Android. The dialog hands over the text, not a hash; main
rebuilds the attestation from checked fields, so a hash in the request
never reaches `.attestation`. Main refuses a source URL that isn't a
`https://huggingface.co/<id>` model page under the id rule, a revision
that isn't a 40-digit lowercase commit SHA, and a timestamp that is
zero, negative or later than the commit. It keeps that timestamp as
the acceptance time and stamps `meta.json`'s `installedAt` from its
own clock. It also refuses a manifest listing a file twice, or
carrying a prefix on a catalog install.

Acceptance is **per model file**, not per-app-version or per-story.
Removing and re-downloading a model triggers fresh license fetch
and re-acceptance — every download is its own agreement. This is
the rationale behind preferring live model-card fetch: it defends
against authors editing model cards post-curation.

If a future app release pins a newer `huggingfaceRevision` for an
existing catalog entry, the user's installed model still works —
its `.attestation` records the older revision. Users who pick that
catalog entry afresh download under the new revision and agree to
its license.

Acceptance is contingent on download completion. Cancelling mid-download
discards the not-yet-finalized acceptance — partial
installs don't count as agreement.

---

## Removal

App Settings · Embedding models list shows installed models. A per-model
overflow menu offers `Remove`. The dialog branches on whether any
story currently has the model selected:

- **Not selected by any story** — confirmation only. `Remove
[model]? This deletes the model file. [Cancel / Remove]`.
- **Selected by N stories** — warn-and-confirm, listing affected
  stories:

  > Stories _Title A_, _Title B_, _Title C_ use this embedding
  > model. After removal, those stories can't generate new
  > embeddings or run retrieval (the query vector needs an embedder
  > too) until you swap them to a different embedder. Already-computed
  > embeddings are preserved.
  >
  > `[ Cancel ]` `[ Remove ]`

**Remove is refused while the model is in use.** App Settings can
open above a running story
([`app-settings.md → During a run`](../ui/screens/app-settings/app-settings.md#during-a-run)),
and a run's settings snapshot doesn't cover files on disk, so a remove
could delete a model under a turn that is embedding with it. `Remove`
is refused, with a message naming why, while any story using the model
has a run, a drain or a swap in flight, or while any call on the model
is running, `Test embedder` and an execution-provider change among
them. A call that never settles holds its model, and a turn or a close
that waits on it, until the app restarts: its session can't be released under it, and
every later call on the model waits for the same one. The message names
what is running:

- A story: `<model> is in use: "<story title>" is <generating | updating memory | re-indexing>. Remove it when that finishes.`
  Several stories list up to three titles in recency order, then
  `+<K> more`, as the deletion dialogs do.
- A call no story owns: `<model> is in use by a test. Try again in a moment.`

The in-use check and the mark
that a remove is under way are one step, and while the mark stands the
runtime refuses embeds, smoke tests and token counts on that model and
the live resolver reads it as not installed, so an embed admitted after
the check fails as an embedder error rather than reading deleted files.
On desktop main keeps the same pair for its own calls, which outlive a
renderer reload: it refuses a remove while one runs on the folder,
answering `busy`, which shows as the test line, and refuses every call
on the folder while its delete runs.

The removal dialog deliberately does **not** offer an inline
re-index. Re-indexing requires picking a replacement embedder
first, which is a per-story decision living in Story Settings ·
Memory — not the global model list. After Remove, affected stories
start producing `embedding_stale = 1` rows on subsequent embedded-field
writes, and the recovery path runs through:

1. User opens an affected story; the
   [top-bar status pill](#top-bar-status-pill--discovery-surface-in-the-affected-story)
   surfaces the staleness.
2. Tap routes to Story Settings · Memory, where the
   [resolution panel](#settings--memory-tab--resolution-surface)
   names the missing model and offers `Switch embedder`.
3. Picking a new embedder fires the
   [`Model swap UX`](./retrieval.md#model-swap-ux) dialog, where
   `Re-index this story` does the actual rebuild.

Removal runs through a single `removeInstalledLocal(modelId)` runtime
/ IPC entry point (covering both healthy and damaged/`corruptMeta`
folders): it **evicts the in-memory session and tokenizer caches first**
(`evictPipeline` on desktop, `evictBundle` on native) so a subsequent
reinstall into the same directory never serves stale inferences from a
deleted model, then recursively deletes the model's folder (including
`LICENSE.txt`, `.attestation`, `runtime.json`, and `meta.json`), and
refreshes installed-models state. The user has to drive recovery
explicitly per story; we don't auto-migrate or auto-reassign.

Removing the model the app default names (`app_settings.embedding_model_id`)
leaves that pointer as it is, as a story's own pointer is left. New stories
are then blocked at the creation gate with `model-not-installed`, naming the
model, until it is reinstalled, which restores the default with no pick, or
another default is picked on
[App Settings · Memory](../ui/screens/app-settings/app-settings.md#memory).
The Remove dialog adds a line saying so when the model is the default for
new stories.

### Config resolution and missing-files health pre-flight

`resolveEmbedderConfig(story, app, opts)` stays pure and synchronous
for React surfaces and unit tests by taking `opts.installedLocal` (the
`InstalledModelInfo[]` snapshot from `useInstalledModels` or a live
scan):

- **Local resolution** matches `modelId` against `installedLocal`
  (exact `id`, or `sanitizeModelDirName` for `corruptMeta` entries):
  - Absent from `installedLocal` → `{ ok: false, reason: 'model-not-installed' }`
    (covers both un-downloaded/removed catalog entries and removed
    custom imports uniformly).
  - Present on disk but not ready (`missingFiles.length > 0`,
    `corruptMeta`, or invalid `dim`) →
    `{ ok: false, reason: 'model-files-missing', missingFiles, corruptMeta }`.
  - Ready on disk → resolves `dim = installed.dim` (curated or
    smoke-tested custom dim) and threads `documentPrefix` /
    `queryPrefix` onto `EmbedderConfig` (curated models strictly from
    `EMBEDDER_INTEGRATIONS[modelId]`, failing with
    `'missing-local-integration'` if omitted; non-catalog models from
    `installed.documentPrefix ?? ''` and `installed.queryPrefix ?? ''`).
    `lib/embedder/service.ts` reads prefixes directly from
    `EmbedderConfig` rather than looking up `EMBEDDER_INTEGRATIONS` at
    embed time.
- **Live async wrapper (`resolveEmbedderConfigLive`):** Imperative and
  runtime call sites (`resolveStoryEmbedder`, `runStagingSwap`,
  `relabelStory`, `embedClassifierDescriptions`, and the swap-resume
  pre-flight) await a fresh `listInstalledLocal()` scan when the resolved backend is `'local'` —
  short-circuiting with zero disk/IPC work when the backend is
  `'provider'`.
- **The drain lists once per pass.** A drain pass takes one listing as
  it starts (none for a `'provider'` story), and `resolveDrainConfig`
  resolves every later check against it — each batch's top and the
  commit of the revalidation clears — synchronously, with the story's
  current settings, comparing the config's identity. No scan sits
  between a check and its commit. A swap mid-pass still changes the
  identity and stops the pass; a remove can't land mid-pass, since it
  is refused while a drain runs for a story on the model
  ([Removal](#removal)).
- **Wizard gate (`resolveEmbedderGate`):** Accepts `installedLocal:
readonly InstalledModelInfo[]` and delegates to
  `resolveEmbedderConfig`, so ready custom/HF-id models pass the gate
  and damaged folders block with `'model-files-missing'`.

---

## Embedder failures

**Init is lazy.** The embedder doesn't initialize at app launch.
First call (test button, story-creation finalization, turn-time
embed, retrieval query embed) brings the session up under the
configured EP. If init or any subsequent embed call fails, the
failure surfaces at the action that triggered it — never at boot.
This eliminates the "app crashes on launch from a misconfigured
EP" failure mode entirely; recovery is just opening Settings and
adjusting.

### Test button

App Settings exposes a `Test embedder` affordance per active
embedder configuration: a local model on the Embedding models tab,
and the selected default, local or provider, on App Settings ·
Memory's
[default-embedder card](../ui/screens/app-settings/app-settings.md#memory).
Tapping it runs init + a smoke-test embed and
reports success or failure with diagnostics. Lets users verify
proactively rather than waiting for the first turn-time use.
For a local model the outcome is kept in its folder's `last-test.json`
([Storage layout](#storage-layout)), which its Embedding models row
reads.

### Failure surfaces

Possible failure points:

- **Init failure** — corrupt model file, missing native lib,
  EP-incompatible quant, OS API gap (the PoC's `xnnpack` hard-crash
  was an extreme example for our default model).
- **Embed call failure** post-init — provider mode network
  failure, rare on-device failure. A local embed or smoke test whose
  vectors hold a non-finite value fails as one, on desktop and Android
  alike, rather than storing it.

Both surface at the action that triggered them. Story-creation
finalization that fails to embed initial cast surfaces in the
wizard's commit step:
`Couldn't initialize the embedder. [Retry] [Settings] [Cancel]`.
The story isn't created until an embed succeeds; cancelling
discards wizard state.

### Embed failure is blocking

**This section defers to
[`retrieval.md → Compute lifecycle`](./retrieval.md#compute-lifecycle)
on when embedding happens.** No embedded-field write embeds inline:
a turn-time emit or a user-edit save writes its metadata row and
sets `embedding_stale = 1`, and the embed happens later, in the
pre-retrieval sync stage. When that stage can't embed a dirty row
the row stays flagged and the user-facing UX is **identical to a
failed LLM call**: blocking, must be resolved, no ignore path.

**There is no per-row half-commit.** The sync stage hands the whole
dirty batch to the embedder in one call and applies its ops in one
transaction, so it writes every row or none. The local backend sends
that as a single request; a provider one packs texts greedily in input
order into chunks bounded by both `providers[].embedBatchTokenLimit`
(defaulting to `64,000` estimated `o200k_base` tokens; single-item calls
skip token counting, and any single item exceeding the limit goes alone
as a 1-item chunk) and `96` items per request, running at most `2`
chunks concurrently (aborting the sibling on first failure), which
changes the request count and not the
all-or-nothing commit. The "5 rows
emitted, 3 embed and 2 fail — 3 in vec0, 2 stale-flagged" state
this section once described is unreachable under the no-inline-embed
contract above, and so is the `Roll back this turn` action it
justified.

**The turn is already rolled back when the user sees the error.**
Any phase failure
[reverse-replays](../generation-pipeline.md#reverse-replay) every
delta written under the run's action id, and the turn's `user_action`
entry shares that id, so the rollback lands before the system entry
is written.
Nothing survives that a user would want reverted: a _failed_ sync
wrote nothing, and a sync that _succeeded_ inside a later-failing
turn repaired rows dirtied by **earlier** turns — embeddings are
deliberately outside the delta log
([`retrieval.md → Storage`](./retrieval.md#storage)), and reversing
them would discard correct work.

The user sees:

> The embedder failed, so memory retrieval couldn't run.
> `[Switch embedder]` `[Retry]` `[Dismiss]`

with the turn's text, which a failed turn keeps, quoted above the
buttons, and the failure detail behind the entry's `Details`
disclosure, as on every system entry
([`entry-card.md → System entry`](../ui/patterns/entry-card.md#system-entry)).

- **Switch embedder** routes to Story Settings · Memory · Switch,
  firing the [Model swap UX](./retrieval.md#model-swap-ux) dialog.
  Re-index processes the staleness as part of the swap.
- **Retry** re-submits the turn, which re-runs the sync stage.
- **Dismiss** clears the system entry, not the condition. The
  composer is deliberately **not** gated: a resubmit re-runs this
  same blocking sync stage, so a still-broken embedder fails the turn
  again and no reply commits. The no-ignore-path invariant holds by
  construction rather than by a disabled control — and a genuinely
  transient failure that has since cleared simply proceeds, which is
  the correct outcome.

The worker may still drain stale rows opportunistically (if the
embedder recovers and the next normal embed call succeeds, the
worker catches up the staleness in the same path). The blocking
UX is the user-facing contract; the worker is the same machinery
running under the hood. Staleness from the same embedder failing
is not a "queue for later, ignore for now" condition — see
[`retrieval.md → Compute lifecycle`](./retrieval.md#compute-lifecycle)
for the worker contract and the lifecycle-level framing.

---

## Staleness UI

The `embedding_stale` flag (per
[`retrieval.md → Compute lifecycle`](./retrieval.md#compute-lifecycle))
is surfaced in two places, layered for discovery and resolution:

### Settings · Memory tab — resolution surface

Rendered inline inside Story Settings · Memory ·
[`Embedder`](../ui/screens/story-settings/story-settings.md#embedder)
between the model metadata rows and the action row (`Switch embedder`
and `Re-index this story now`) — hidden when healthy (zero stale rows
and config resolves cleanly), shown whenever this story has stale rows
across any of its branches or its configured embedder is structurally
unresolvable (missing/damaged local model or removed/unconfigured
provider, even at 0 stale rows):

> 12 rows pending re-embed under MiniLM-L6 (lightweight).
> The current embedding model isn't installed on this device.

At zero stale rows with a broken config, the headline reads
`Current embedder unavailable.` with the same specific reason. The
action row sits directly beneath the banner without duplicating
`Switch embedder` (`Switch embedder` opens the
[Model swap UX](./retrieval.md#model-swap-ux) dialog where
`Re-index this story` runs the rebuild; `Re-index this story now`
disables while the current embedder is unresolvable so broken configs
steer straight to `Switch embedder`).

The cross-story staleness aggregate appears in
[App Settings · Embedding models](../ui/screens/app-settings/app-settings.md#embedding-status--across-stories),
where each row's `Open story settings` action navigates here.

If the blocking reason is recoverable on its own (provider network
blip, embedder mid-init), the user may not need to take action —
the worker drains pending rows automatically once the embedder
becomes available again. Rows on a healthy embedder need no action
either: they wait for their branch's next sync, since the background
drain warms only the open branch of the open story, or, while the
story's switch is pending or a re-index runs (a re-index runs as a
same-model switch), for the switch to finish or be cancelled.
The banner says which (`They embed before their branch's next turn.`
or `They embed once the switch finishes or is cancelled.`). The
panel still shows the state so the user knows why retrieval is
degraded; the action is offered for the cases where the user wants
to actively switch rather than wait.

### Top-bar status pill — discovery surface in the affected story

When the user is reading a story whose `embedding_stale` row count
is non-zero, an error-state pill appears in the top bar (same
visual language as other error pills — not a new vocabulary).
Tapping routes to the Memory settings panel for that story.

Two surfaces total: **where you fix it** (Settings panel) and
**where you discover it** (top-bar pill in the affected story).
Story list deliberately does not carry a per-row badge — too much
clutter for an indicator that's only relevant when the user is
actively in that story.

---

## Embedder config — where it lives in Settings

Embedder configuration is **not** routed through the Profiles tab.
Profiles are LLM-agent-shaped (temperature, max output, reasoning
level, structured output) — embedders share none of those
parameters. Forcing them into the profile shape would create UI
noise and a misleading conceptual link between two unrelated
concerns.

Three surfaces, three concerns (per
[`app-settings.md → Embedding models`](../ui/screens/app-settings/app-settings.md#generation--embedding-models)):

**App Settings · Embedding models tab** — manages the **installed
local models** themselves (infrastructure under Generation, not a
story default):

- `+ Add model` (the curated catalog, a Hugging Face id, or custom
  files) and Remove. Each installed model carries:
  - A `Test embedder` button that runs init then a smoke-test embed.
  - An `Execution provider` picker, shown only where the
    [platform's table](#execution-providers-per-platform) holds more
    than one EP. It reads the model's `runtime.json` EP when the table
    holds it, else the catalog `default_ep[platform]` for a curated
    entry, else `cpu`; a custom entry's comes from its pick at import.
    A change is tested before it persists: inside the model's hold
    (on desktop, inside main's per-folder call count, so a Remove, a
    partial delete and an import's stage are each refused until the
    change ends) the runtime builds a session under the new EP outside
    its cache and embeds once, and only on success writes
    `runtime.json` (`source: 'catalog'` when the pick equals a
    curated entry's default, else `'user'`) and retires the cached
    session, released once no call on the model is running. On
    desktop the test passes only on a non-empty vector of finite
    values; native's pooling already throws on a non-finite one. A
    failed test writes nothing, shows under the picker, and the picker
    returns to the stored value. On desktop main turns a change away
    untested while a remove, a partial delete or an import's stage
    holds the folder, or while another change runs on it; each refusal
    reaches the renderer as a reason and shows under the picker in the
    app's own copy. `Test embedder` and an EP change
    exclude each other on a row. Warning copy on the picker explains that picking
    the wrong EP can crash the app on next embed call (which surfaces
    at action time per [Embedder failures](#embedder-failures), not at
    app launch); a hard native crash during the test leaves the old EP
    on disk.
- The cross-story staleness aggregate, routing each affected story
  to its Story Settings · Memory ·
  [`Embedder`](../ui/screens/story-settings/story-settings.md#embedder)
  section via `Open story settings`.

Provider-side embedding models are not installed here — they live on
each provider's Embedding models list under
[`Providers`](../ui/screens/app-settings/app-settings.md#generation--providers).

**App Settings · Memory tab** — the **default selection only** that
seeds new stories' settings, and App Settings' one control that picks
the default embedder: the Embedding models rows carry no
`Set as default`. Onboarding's Step 4 sets it too, once.

- Embedder backend default (`local | provider`).
- The default-model selector: which installed local model (backend
  `local`), or which provider embedding model when backend is
  `provider`: one picker grouped by provider, listing each provider's
  Embedding models, whose pick commits only once its dimension probe
  succeeds.
- Per-type retrieval budgets (see
  [`retrieval.md → Per-type retrieval budgets`](./retrieval.md#per-type-retrieval-budgets)
  — already in scope).

**Story Settings · Memory tab** — the story's own embedder,
read-only, with the EP a local model runs under (per-story EP override
is parked — limited divergence data justifies one surface in v1). The
model changes only through `Switch embedder`'s
[model swap](./retrieval.md#model-swap-ux): the selection is locked
once the story has any embedded content (any vec0 rows for its
branches), and the swap's re-index or relabel is the explicit path
past the lock.

---

## Open items

- **Per-story embedding provider id.** Schema landed in
  [`data-model.md`](../data-model.md#app-settings-storage) —
  `embedding_provider_id` is FK into `app_settings.providers[].id`,
  required when `embeddingBackend === 'provider'`. UI surfaces in
  App Settings · Memory (one model picker grouped by provider,
  listing each provider's embedding-capable models). Story
  Settings · Memory shows the
  story's provider read-only and changes it only through
  `Switch embedder`.
- **Per-story EP override.** Parked. The app-level `Execution
provider` picker covers the v1 use case; per-story override
  could revisit if real signal shows users wanting a different EP
  per story (unlikely with one device datapoint on EP divergence).
- **Catalog remote update path.** v1 ships catalog updates in app
  releases. If curation cadence ever needs to outpace app
  releases, a remote-fetched catalog with bundled fallback is the
  natural extension.
- **Encryption at rest for the model file and license text.** Not
  v1 — same posture as provider API keys.
