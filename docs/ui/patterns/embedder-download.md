# Embedder download dialog pattern

**Wireframe:** [`embedder-download.html`](./embedder-download.html) — interactive

Multi-state modal that walks the user through installing an
embedding model — license fetch + presentation, accept/decline,
download with progress, SHA256 verification, and the various
failure modes that can interrupt any of those steps. Three install
paths share the dialog: **curated catalog** (the default), **HF id
input** (power-user, fetches from any Hugging Face model that
exposes the right files), and **custom file import** (filesystem-supplied).

Used by (single canonical component invoked from three surfaces):

- [Onboarding · Step 4 — Pick an embedder](../screens/onboarding/onboarding.md#step-4--pick-an-embedder),
  triggered when the user picks a curated entry and hits `Finish`,
  unless that model is already installed and ready.
- [App Settings · Embedding models · Add model](../screens/app-settings/app-settings.md#installed-local-models),
  triggered by `+ Add model`: a curated catalog entry, a Hugging Face
  id, or picked files (one mount at panel level).
- [Story Settings · Memory · Switch embedder](../screens/story-settings/story-settings.md#memory-tab) →
  [Model swap UX](../../memory/retrieval.md#model-swap-ux),
  triggered when picking a non-installed curated entry as the
  story's new embedder.

Design context for what each step actually does on disk lives in
[`memory/model-management.md → Download flow`](../../memory/model-management.md#download-flow)
and
[`memory/model-management.md → License attestation`](../../memory/model-management.md#license-attestation).
This pattern doc owns the **dialog UI shape** — the host docs own
the data semantics, and the dialog uses the same machinery
regardless of caller.

## Why a pattern, not three copies

The dialog is invoked from three surfaces but the contract is
identical at every callsite: the host hands the dialog an init payload
(a catalog entry, a Hugging Face id, or a pick of files, per the
[Invocation contract](#invocation-contract)); the dialog drives the
state machine end-to-end and resolves with
`installed | declined | cancelled | error(reason)`, or `use-curated`
when a typed Hugging Face id names a catalog entry. The host
takes the resolution and routes accordingly (onboarding seeds
defaults; App Settings adds to inventory; Switch embedder fires
re-index). Single component, single state machine, three
invocation sites — pattern doc carries the canonical shape.

## State machine

```
                    ┌──────────┐
                    │   open   │
                    └────┬─────┘
                         │ fetch model card
                         ▼
            ┌────────────────────────┐
       ┌────│  card-fetch in-flight  │────┐
       │    └────────────┬───────────┘    │
       │                 │ ok             │ network / 5xx / not-found
       │                 ▼                ▼
       │       ┌──────────────────┐  ┌──────────────┐
       │       │  license dialog  │  │ fetch failed │
       │       └──────┬───────┬───┘  └──────┬───────┘
       │       Decline│       │Accept        │ retry
       │              │       ▼              └────────┐
       └──────────────┘  ┌────────────┐               │
                         │ downloading│◄──────────────┘
                         └─────┬──────┘
                  cancel       │ all files done
                  ┌────────────┘
                  │           ▼
                  │     ┌──────────────┐
                  │     │   verifying  │ (SHA256 per file)
                  │     └──────┬───┬───┘
                  │       ok   │   │ mismatch
                  │            ▼   ▼
                  │      ┌─────────┐ ┌──────────────┐
                  │      │  done   │ │ verification │
                  │      └────┬────┘ │   failed     │
                  │           │      └──────┬───────┘
                  │           │             │
                  ▼           ▼             ▼
              dismissed   resolved      dismissed
              (cancelled) (installed)   (error: hash-mismatch)
```

Resolutions handed back to the host:

- `installed` — carrying the installed model's id; model files
  written, `LICENSE.txt` + `.attestation` alongside per
  [model-management.md → Storage layout](../../memory/model-management.md#storage-layout).
- `declined` — license declined pre-download. No state change on
  disk, no acceptance recorded.
- `cancelled` — cancel hit while downloading, verifying or importing,
  before the install commit (the writes of `LICENSE.txt`,
  `.attestation` and `meta.json`) has started. Partial files deleted,
  no acceptance recorded. A cancel once the commit has started waits
  for it and resolves with its real outcome: `installed`, or the
  commit's `error(persist-failed)`, even for a Cancel landing during a
  failed commit's cleanup.
- `error(reason)` — fetch / verify / disk failure, or a step that
  couldn't run ([The install couldn't run](#the-install-couldnt-run)).
  Detail surfaces in the dialog; host gets the reason for any logging or follow-up
  routing it owns. Cancelling out of a retryable failure (fetch,
  download, verification that couldn't run) resolves this way too,
  and deletes the bytes the failure kept for a retry.
- `use-curated` — a Hugging Face id that names a catalog entry; the
  host opens the curated dialog for that entry
  ([Naming collision with curated](#naming-collision-with-curated)).

## Per-state UI

No header × on any state — every state carries an explicit footer
affordance, and a header close would bypass the machine's cancel
path (partial-file cleanup). Escape / system back still close
(amended at M3.1a device review).

### License dialog

The center of the flow. License content is fetched **live** (per
model-management.md's defense against post-curation edits) in two
tiers: a standard HF license tag renders the real license text
from the pinned `choosealicense/licenses` dataset mirror; a tag
with no standard text (proprietary tags like `gemma`,
`license: other`, or none) falls back to the model card body at
the catalog entry's pinned `huggingfaceRevision`, with the region
retitled `Model card — license: <tag>` and the card's
`license_link` rendered when present as a link on its own line under
the review notice (a repo-relative link opens in the repo at the pinned
revision). See
[model-management.md → Download flow](../../memory/model-management.md#download-flow).

```
┌─────────────────────────────────────────────────────────────┐
│ Install MiniLM-L6 (lightweight)                             │
│ ─────────────────────────────────────────────────────       │
│ Source:  huggingface.co/Xenova/all-MiniLM-L6-v2-q8          │
│ Revision: abc123def456…                                      │
│ Size: 25 MB · 4 files                                        │
│                                                               │
│ License — Apache 2.0                                         │
│ ┌─────────────────────────────────────────────────────────┐ │
│ │ Apache License                                           │ │
│ │ Version 2.0, January 2004                                │ │
│ │ ...                                                      │ │
│ │ <scrollable license text — standard tags fetch real    │ │
│ │  text from the pinned license dataset; otherwise the   │ │
│ │  model card body, labeled as such>                     │ │
│ └─────────────────────────────────────────────────────────┘ │
│                                                               │
│                            [ Decline ]  [ Accept & download ] │
└─────────────────────────────────────────────────────────────┘
```

- Source URL + revision hash visible so users can cross-check.
- License text scrolls inside a fixed-height region; no user-interaction-blocking
  inside the text.
- `Decline` resolves with `declined` immediately. No on-disk
  changes.
- `Accept & download` advances to the downloading state.

### Card-fetch in-flight

Brief loading state between trigger and license rendering. Live HF
fetch shouldn't take long but isn't instant.

```
┌─────────────────────────────────────────────────────────────┐
│ Install MiniLM-L6 (lightweight)                             │
│ ─────────────────────────────────────────────────────       │
│                                                               │
│   Fetching model card from huggingface.co…                   │
│                                                               │
└─────────────────────────────────────────────────────────────┘
```

Cancel during this state resolves as `cancelled`.

### Fetch failed

```
┌─────────────────────────────────────────────────────────────┐
│ ⚠ Couldn't reach the model source                           │
│ ─────────────────────────────────────────────────────       │
│ Aventuras tried to fetch the license from                    │
│ huggingface.co. The request failed:                          │
│                                                               │
│   Network unreachable (no response after 3 retries)          │
│                                                               │
│ The license is fetched live to defend against post-          │
│ curation edits — we can't proceed with a cached copy.        │
│ Check your connection and try again.                         │
│                                                               │
│                                  [ Cancel ]  [ Retry ]        │
└─────────────────────────────────────────────────────────────┘
```

Retry returns to the in-flight state and re-attempts the fetch.
Cancel resolves with `error(card-fetch-failed)`.

### Downloading

The catalog entry's files download in sequence. The full manifest
renders as `waiting…` rows before the first byte arrives, and the
running total (against the catalog's total size) stays visible for
the whole phase. A finished file counts its full size toward it: one
already on disk, one finalized from a complete partial, and one whose
response named no length all report that size when they finish. Resumable on network blip (continuation, not
restart). Cancel is a dedicated footer button, not header chrome
(amended at M3.1a device review).

```
┌─────────────────────────────────────────────────────────────┐
│ Downloading MiniLM-L6 (lightweight)                          │
│ ─────────────────────────────────────────────────────       │
│                                                               │
│   model.onnx              ████████████░░░░░  72%              │
│   config.json             waiting…                            │
│   tokenizer.json          waiting…                            │
│   tokenizer_config.json   waiting…                            │
│                                                               │
│   Total: 18 MB / 25 MB                                        │
│                                                               │
│                                       [ Cancel download ]    │
└─────────────────────────────────────────────────────────────┘
```

Cancel mid-download deletes any partial files and resolves as
`cancelled`. License acceptance is **contingent on completion** —
cancellation discards the not-yet-finalized acceptance, the user
re-accepts on a future retry. Per
[model-management.md → License attestation](../../memory/model-management.md#license-attestation).

### Verifying

After all manifest files arrive, SHA256 verification per file. Brief.

```
┌─────────────────────────────────────────────────────────────┐
│ Verifying MiniLM-L6 (lightweight)                            │
│ ─────────────────────────────────────────────────────       │
│                                                               │
│   ✓ model.onnx              hash matches                     │
│   ✓ config.json             hash matches                     │
│   ✓ tokenizer.json          hash matches                     │
│   …  tokenizer_config.json  verifying…                       │
│                                                               │
└─────────────────────────────────────────────────────────────┘
```

A `Cancel` button sits in the footer, as in downloading, so a slow
hash of a large file doesn't read as a hang. Before the install commit
starts it deletes the files and resolves `cancelled`; once the commit
has started it waits for it and resolves with the commit's real outcome.

On the [custom HF id variant](#custom-hf-id-variant), a file the
listing publishes no SHA256 for shows its computed hash as recorded,
with no pass or fail (the hash itself is written to `.attestation`):

```
┌─────────────────────────────────────────────────────────────┐
│ Verifying Xenova/all-MiniLM-L12-v2                          │
│ ─────────────────────────────────────────────────────────   │
│                                                             │
│   ✓ model.onnx              hash matches                    │
│   · config.json             hash recorded (none published   │
│                             to check)                       │
│   · tokenizer.json          hash recorded (none published   │
│                             to check)                       │
│   … tokenizer_config.json   verifying…                      │
│                                                             │
│                                             [ Cancel ]      │
└─────────────────────────────────────────────────────────────┘
```

### Verification failed

```
┌─────────────────────────────────────────────────────────────┐
│ ⚠ Verification failed                                        │
│ ─────────────────────────────────────────────────────       │
│ One of the downloaded files doesn't match the expected      │
│ hash:                                                         │
│                                                               │
│   ✗ tokenizer.json   sha256 mismatch                         │
│                                                               │
│ This may indicate a corrupted download or an upstream        │
│ change the bundled catalog hasn't caught up to. The          │
│ partial install has been deleted.                            │
│                                                               │
│                                              [ Close ]        │
└─────────────────────────────────────────────────────────────┘
```

No auto-retry, and no Retry affordance: the bytes on disk are known
bad, so retrying them cannot help. Per model-management.md →
Failure modes, a mismatch may indicate corruption or a rotated
upstream. Close resolves with `error(hash-mismatch)`. Desktop hashes
each file as it streams, so it lands here straight from `downloading`
at the first mismatched file; Android lands here from `verifying`
([Download flow](../../memory/model-management.md#download-flow)).

### Download failed

```
┌─────────────────────────────────────────────────────────────┐
│ ⚠ Download failed                                            │
│ ─────────────────────────────────────────────────────       │
│ A file failed to download:                                   │
│                                                               │
│   model.onnx: network request failed                         │
│                                                               │
│ Downloaded files are kept so a retry resumes where this      │
│ left off. Retry when the network is back, or cancel to       │
│ discard them.                                                │
│                                                               │
│                                   [ Cancel ]  [ Retry ]      │
└─────────────────────────────────────────────────────────────┘
```

Retryable. Retry restarts the manifest, but files already complete
on disk are re-hashed and skipped, so only the unfinished ones
transfer again. On the HF id path a file with no published hash
downloads from the start again. Cancel discards the kept bytes and
resolves with `error(download-failed)`. Disk-full is the exception to
keeping the bytes — see model-management.md → Failure modes.

### Verification couldn't run

```
┌─────────────────────────────────────────────────────────────┐
│ ⚠ Couldn't verify the download                               │
│ ─────────────────────────────────────────────────────       │
│ A downloaded file couldn't be checked:                       │
│                                                               │
│   model.onnx: crypto module unavailable                      │
│                                                               │
│ The file itself may be fine — the check couldn't run.        │
│ Retrying resumes from what's already downloaded.             │
│                                                               │
│                                   [ Cancel ]  [ Retry ]      │
└─────────────────────────────────────────────────────────────┘
```

Distinct from the mismatch above, and retryable where that one is
not: a digest that was never computed says nothing about the bytes.
Collapsing the two would tell a user with a missing platform module
that their download is corrupt.

### The install couldn't run

```
┌─────────────────────────────────────────────────────────────┐
│ ⚠ The install couldn't run                                  │
│ ─────────────────────────────────────────────────────       │
│ The embedder refused to work on this model, so the install  │
│ stopped.                                                    │
│                                                             │
│ Technical detail                                            │
│ Can't use Xenova/all-MiniLM-L6-v2: a remove of this model   │
│ is under way.                                               │
│                                                             │
│                                              [ Close ]      │
└─────────────────────────────────────────────────────────────┘
```

Reachable on every path when a step can't start: the download step,
the install commit or the import finds its model hold refused because
a remove of the same id is under way, or the download has nothing to
install (a curated entry missing from the bundled catalog, a Hugging
Face id never resolved). The refused step touches nothing on disk.
Terminal, with Close only, which resolves `error(embedder-error)`. An
import ends here too, in the failed state, unlike the import's other
failures, which return to its confirmation
([Custom-import variant](#custom-import-variant)).

### Smoke test failed

Reachable on the curated and HF id paths when the files verify but the
smoke-test embed under the install's EP fails (the import path returns
to its confirmation instead). Terminal, with Close — the downloaded
files are deleted, since bytes that hash correctly but can't run must
never read as installed
([Files that couldn't be removed](#files-that-couldnt-be-removed)).
The title is `⚠ Model couldn't be loaded`. On the HF id path, where the platform offers more than one EP, the failure
names the picked EP and suggests another:

> The model downloaded and verified, but couldn't run under CPU.
> The downloaded files were removed. Install it again and pick another
> execution provider.

A curated run, or a platform with one EP, keeps a plain lead:

> The model downloaded correctly but couldn't be loaded.
> The downloaded files were removed. This device couldn't run the
> model: check the model card for supported hardware, or try a
> different model.

Either lead shows the smoke test's error as technical detail beneath
the copy, as the import path's does.

### Dimension mismatch

Reachable on the curated path when the smoke-test embed runs but its
vectors' dimension isn't the catalog entry's `dim`. The device ran the
model, so the copy doesn't blame the device: it names both dimensions
and points at the bundled catalog. Terminal, with Close — the
downloaded files are deleted, since a model whose dimension
disagrees with the catalog must never read as installed. The title is
`⚠ Model doesn't match the catalog`:

> The model ran, but its embeddings have 512 dimensions where the
> catalog declares 384.
> The downloaded files were removed. This is a problem with the
> bundled catalog, not your device: try a different model.

### Runtime write failed

Reachable on the HF id path when writing the picked EP's
`runtime.json` into the staged folder fails (a permission error, say),
before the smoke test runs. Terminal, with Close — the downloaded
files are deleted. The title is `⚠ Couldn't save the execution
provider`; the copy says the EP couldn't be saved, asks the user to
check that Aventuras can write to its data folder, and shows the
write's error as technical detail.

### Persist failed

Reachable when the files verify but writing `LICENSE.txt` /
`.attestation` / `meta.json` fails. Terminal, with Close — the
partial install is removed, since a half-written install must never
read as complete. Its hint says whether the downloaded files went
([Files that couldn't be removed](#files-that-couldnt-be-removed)),
suggests checking free space and offers no retry, and the write's error
shows as technical detail.

### Files that couldn't be removed

A failure that deletes its files (a hash mismatch, a full disk, a
failed smoke test, a dimension mismatch, a failed runtime write, a
failed commit, and the import's failures) deletes
them once its step has settled. When the delete fails, or main refuses
it (another write holds the folder, or a call is running on it), the
copy says the files couldn't be removed instead of that they were, and
says how they go: a curated install re-hashes what is on disk and keeps
the files that match, a Hugging Face id install clears the folder
before it downloads, and an import clears it before staging. The
full-disk copy says only that the partial download couldn't be removed
to reclaim the space.

### Done

After verification passes, files are persisted with their
`LICENSE.txt` and `.attestation` artifacts. Brief success state
before auto-dismiss, or no separate state at all (dialog closes
immediately and the host surfaces success in its own UI — toast
in onboarding, list refresh in App Settings · Embedding models,
re-index trigger in Switch embedder).

## Custom HF id variant

A power-user path: instead of picking a curated entry, the user
types a Hugging Face model id (`<namespace>/<model>`) or pastes a HF
URL. The dialog fetches the model card + file listing live,
validates the model exposes the files we need, and then proceeds
through the standard license → download → verify flow.

The variant sits between curated (catalog-managed) and custom file
import (filesystem-supplied) on the convenience-vs-flexibility
axis: users get HF's auto-fetch without having to download files
manually, but without curated metadata (display name, dim,
recommended tags, default EP, and pre-known SHA256s for files outside
LFS).

### State machine extension

Pre-license phase replaces curated's catalog-driven entry:

```
        ┌──────────────┐
        │   hf-input   │  <namespace>/<model> or a URL; Continue
        └──────┬───────┘  stays off while the id breaks the rule
               │ continue
               ▼
   ┌────────────────────────────┐
   │ resolving (id, SHA, files) │
   └──────────────┬─────────────┘
                  ├─ not found / gated / unreachable / rate limited ──► resolve-failed ── Retry ──► hf-input
                  ├─ refused (403 / 451) ──────────────► resolve-failed ── Close
                  ├─ files missing ────────────────────► validation-failed ── Close
                  ├─ a catalog id ─────────────────────► collision ── Use curated entry ──► curated dialog
                  ├─ an installed id ──────────────────► collision ── Close
                  │ ok
                  ▼
             ┌─────────┐ accept ┌───────────┐ continue ┌─────────────┐
             │ license │───────►│ ep-picker │─────────►│ downloading │──► verifying ──► done
             └─────────┘        └───────────┘          └─────────────┘
```

Cancel leaves any state before `downloading`, writing nothing: from
`hf-input`, `resolving` and `ep-picker` it resolves `cancelled`, and
`Decline` on the license resolves `declined`. From `resolve-failed` it
resolves `error(resolve-failed)`, and `Close` on a refused resolve,
`validation-failed` or a collision resolves `error(...)` too. After license accept, `ep-picker` runs, then the flow rejoins the curated
path's downloading → verifying → done states with these differences:

- **The listing's LFS hashes are checked; the rest are computed.** A
  file the listing gives an LFS SHA256 (the graph, its sidecars, any
  JSON file in LFS) is verified against it like a curated file: a
  mismatch is `Verification failed`, and a retry skips completed
  files. A published SHA256 that isn't 64 hex digits fails the resolve
  as Unreachable ([Validation rules](#validation-rules)), so a
  published hash is never dropped. Every other file has its SHA256
  computed as it downloads and shows it as recorded in `verifying`, with no pass or fail (see
  [Verifying](#verifying)); a retry downloads it from the start again,
  since nothing tells a stale partial from this commit's bytes.
  `.attestation` records every file's SHA256 either way. A mismatch's
  hint names a change on Hugging Face since the resolve, not the
  bundled catalog, and so does a rejected download request's.
- **`ep-picker` holds the pre-download options**, since there's no
  catalog `default_ep` or curated integration entry to fall back on: a
  `Model file` select when the repo ships more than one graph
  ([Validation rules](#validation-rules)), the EP picker where the
  platform's runtime offers more than one execution provider (with
  one, that one is used and the row is absent), and the collapsed
  `Advanced` disclosure (`Document prefix` / `Query prefix`, default
  empty, preserved verbatim without trimming trailing whitespace, plus
  a note that v1 uses mean pooling and L2 normalization), as in the
  custom-import variant. It always renders on this path, since it
  holds `Advanced`. The license dialog's total size reads the default
  graph; the progress line totals the graph picked.
- **After download** the picked EP goes into the staged `runtime.json`,
  and a smoke-test embed under it records the native `dim` in
  `meta.json`. A failed smoke test deletes the downloaded files and
  ends in [Smoke test failed](#smoke-test-failed); a failed
  `runtime.json` write does too and ends in
  [Runtime write failed](#runtime-write-failed).
- **A leftover partial** (a folder under the id with no `meta.json`)
  is cleared before the first download of a dialog run, and the
  download doesn't start if the clear fails or deletes nothing (main
  refuses a folder another write holds or a call of its own runs on,
  and a folder holding `meta.json` stays): the step ends in
  [Download failed](#download-failed), whose Retry clears again. Its
  copy says files left from an earlier attempt couldn't be cleared and
  nothing was downloaded, not that the disk is full. Once
  the clear has succeeded, an in-dialog retry keeps what is there and
  resumes the files that publish a hash.

### Validation rules

The dialog rejects models that don't satisfy the uniform 4-file
manifest contract before getting to the license dialog:

- **A graph**: any `*.onnx` at the repo root or directly under
  `onnx/`. With more than one, `ep-picker` shows a `Model file` select
  listing each with its size (sidecars included), defaulting to the
  first present of root `model.onnx`, `onnx/model.onnx` and
  `onnx/model_quantized.onnx`, else the first listed. The chosen graph
  is saved as `model.onnx`.
- `config.json`, `tokenizer.json` and `tokenizer_config.json` at the
  repo root.
- **Safe file names**: every sidecar it would install named by main's
  rule (`^[A-Za-z0-9][A-Za-z0-9._-]*$`). A sidecar's name is fixed by
  the graph that references it, so a repo whose sidecar breaks the rule
  can't be installed.

If a graph or a JSON file is missing, `validation-failed` (titled
`⚠ Missing required files`) names the missing files:

> **This model doesn't have the required ONNX exports.**
> Missing: `model.onnx`, `tokenizer.json`
> Some models ship in Python-only formats (PyTorch / safetensors).
> Check the model card for ONNX export instructions, or try the
> curated catalog.

A sidecar name breaking the rule fails the same way, naming that file.

Before validation the resolve itself can fail, as `resolve-failed`
(titled `⚠ Couldn't resolve model`) with `Cancel` and `Retry`, which
returns to `hf-input` (a refused resolve has `Close` only). The failure's detail, when it has one, shows
under the copy as technical detail:

- **Not found** — the API answers 401 or 404 (Hugging Face answers an
  absent or private repo with 401):

  > **No public model with that id exists on huggingface.co.** Check
  > the id: private models can't be installed.

- **Gated** — the repo requires accepting its author's terms, and v1
  sends no Hugging Face token:

  > **This model is gated: its author asks you to accept terms on
  > huggingface.co before downloading.** Aventuras doesn't sign in to
  > Hugging Face, so gated models can't be installed.

- **Rate limited** — the API answers 429:

  > **Hugging Face is limiting requests right now.** Wait a few
  > minutes and try again.

- **Refused** — the API answers 403 or 451. Terminal, with `Close`
  only, since asking again gets the same answer:

  > **Hugging Face refused to list this model.** Its author or
  > Hugging Face may restrict it, or it may be unavailable in your
  > region.

- **Unreachable** — a network failure, a timeout, a 5xx or any other
  status, or a listing the app can't read (a published SHA256 that
  isn't one, say):

  > **Aventuras couldn't reach huggingface.co.** Check your connection
  > and try again.

The detail of a rate-limited, refused or unreachable status names the
HTTP status. The model card and license fetches that follow the resolve
read a 429, a 403 or a 451 the same way; any other failure of theirs
reads as Unreachable.

### Sharded ONNX

Larger ONNX models can split weights into a sidecar `*.onnx_data`
file referenced by `model.onnx` (e.g. `model_quantized.onnx_data`).
A graph's sidecars are the files beside it named
`<graph basename>.onnx_data` or `<graph basename>.onnx_data_<n>`;
another graph's are ignored. The dialog fetches the chosen graph's
alongside it, keeps their original protobuf-referenced basename on
disk, and records them in `meta.files`. Embedder-sized
models (typically 25-500 MB) usually fit in a single file, so this is
rare.

### License copy when none specified

Some HF models lack a clear license declaration in their model
card. When the card names no license, the license dialog renders:

> **⚠ No license specified by the model author.** Proceed at your
> own risk: you're responsible for complying with whatever terms the
> author intends, if any.

The user can still proceed; the warning is informational.
`.attestation` records an empty license name with
`licenseKind: 'model-card'`, and `LICENSE.txt` holds the model card's
text.

### Naming collision with curated

After resolving, the API's canonical id is compared, as its folder
name (`sanitizeModelDirName`: lowercased, `/` → `--`), with the
catalog and with the installs on disk. A collision ends in its own
state, with nothing downloaded:

- **A curated entry** (titled `Already in your curated catalog`):

  > **This model is already in your curated catalog.** Use the
  > curated entry instead: you'll get pre-verified hashes and known
  > metadata.

  `Use curated entry` closes this dialog and opens the curated one for
  that entry (the `use-curated` resolution). Doesn't double-install.

- **An install** (titled `Already installed`; a folder holding
  `meta.json`, damaged ones included, or one being removed):

  > **`<model>` is already installed.** Remove it under Embedding
  > models first to install it again.

  With `Close` only.

A folder with no `meta.json` is a leftover partial from an
interrupted install, not a collision: the first download clears it.

## Custom-import variant

The custom-file-import path (App Settings · Embedding models ·
`+ Add model` · `Import custom files…`) reuses the same dialog
component but skips the license-fetch state. Path:

1. The user picks the files first: the four required files
   (`model.onnx` or another `*.onnx` graph normalized to `model.onnx`,
   `config.json`, `tokenizer.json`, `tokenizer_config.json`) plus any
   `*.onnx_data` sidecar(s). On desktop Electron main opens the OS
   picker and hands the host names, sizes and a pick handle, never a
   path; on Android the document picker does. A cancelled pick opens
   nothing.
2. The dialog opens directly on a **confirmation state** (see below).
3. On Import, the dialog copies the files into the model's folder (the
   graph renamed `model.onnx`, sidecar basenames kept, each file hashed
   as it copies), writes the picked EP to `runtime.json`, runs the
   smoke test under it per
   [model-management.md → Custom file import](../../memory/model-management.md#custom-file-import)
   to validate execution and measure native `dim`, and writes
   `.attestation` and `meta.json` (with `source: 'custom-import'`,
   `dim`, `files[]`, and any prefixes), `meta.json` last.

The confirmation state replaces the license dialog:

```
┌─────────────────────────────────────────────────────────────┐
│ Import custom embedding model                               │
│ ─────────────────────────────────────────────────────       │
│ You're importing a custom model. By using it, you assert     │
│ that you have a license to do so. The file SHA256 hashes     │
│ are recorded for your reference.                             │
│                                                               │
│   Model id          [ my-org/my-finetune ]                   │
│   Files             model.onnx (42 MB)                       │
│                     config.json (1 KB)                       │
│                     tokenizer.json (1.2 MB)                  │
│                     tokenizer_config.json (3 KB)             │
│   Execution         [ cpu ▾ ]   ⚠ wrong choice may crash     │
│   provider                                                    │
│   ▸ Advanced (prefixes & pooling)                            │
│                                                               │
│                                  [ Cancel ]  [ Import ]       │
└─────────────────────────────────────────────────────────────┘
```

Expanding `▸ Advanced (prefixes & pooling)` reveals optional
`Document prefix` and `Query prefix` text inputs (default empty,
preserved verbatim without trimming trailing whitespace, locked after
import) plus a muted note that v1 uses mean pooling + L2
normalization.

The `Model id` field is checked as typed: an id breaking the rule, one
already in the catalog and one already installed each show their
refusal under it. `Import` stays disabled until the id passes and the
set is complete: exactly one graph and all three JSON files, and
otherwise only `*.onnx_data` sidecars named by main's file-name rule,
no name picked twice. A set that breaks it reads
`These files don't make a complete model.` and names its first
problem, checked in this order: the graph count
(`Pick exactly one .onnx graph (found 2).`), the missing files
(`Missing: tokenizer.json`), then any other file, a name picked twice
included (`Not part of a model: notes.txt`).

`Import` runs `importing` through copying, testing and saving, then
`done`. A failure there deletes the staged folder and returns to the
confirmation with the picks and the values kept and the failure shown:
a smoke test that failed under an EP says so and invites another EP
(where the platform offers one EP, it says only that the test failed);
either way the copy says the copied files were removed, or that they
couldn't be and importing again under the id clears them first
([Files that couldn't be removed](#files-that-couldnt-be-removed)). Importing again
copies the files again and builds a fresh session.

The license-related states (fetch in-flight, fetch failed) don't
apply — there's no live license to fetch, and the user's
self-attestation doesn't need a hash check beyond the file SHA256s
already shown in the confirmation.

A failed stage (the copy, or the `runtime.json` write after it) shows
the lead `The model's folder couldn't be prepared.` with the error as
technical detail. A hold refused because a remove of the id is under
way doesn't return to the confirmation: the import ends in
[The install couldn't run](#the-install-couldnt-run), with Close only.

## Invocation contract

The host hands the dialog one of three init payloads:

- **Catalog entry** (curated path) — model id, file sources,
  expected SHA256s, `default_ep[platform]`, display metadata. The
  dialog skips file-listing validation (catalog already pre-verified)
  and uses the catalog default for EP unless overridden.
- **HF id** (power-user path) — a `<namespace>/<model>` string.
  The dialog resolves the repo at its current commit, validates its
  files, then runs the standard flow at that commit, the listing's LFS
  SHA256s checked and the rest computed, with a user-picked EP.
- **Import bundle** (filesystem path) — each picked file's name and
  size, and one pick handle naming the pick on its platform (main's on
  desktop, the document picker's on Android); never a path, since the
  renderer never sends a path to main. The model id, the EP and the
  prefixes come from the confirmation state. The dialog skips license
  fetch entirely; the user attests license at the confirmation step.

The host also passes the collision check the HF-id and import paths
run (App Settings builds it from its installed listing; without one,
the catalog and the removal mark are still checked) and the platform's
execution providers.

Plus a **resolution callback** — `(result) => void` — that fires
when the dialog resolves with one of the values listed under
[State machine](#state-machine). The host owns what to do with each
outcome. A host may also pass a **commit callback** —
`(modelId) => void` — that fires once an install's commit lands,
before the `installed` resolution, and fires even when the dialog
unmounted mid-commit, which skips the resolution: what a host does
after an install belongs there.

## Mobile expression

Renders as a Modal at every tier per
[`overlays.md`](./overlays.md) and
[mobile/layout.md → Modal](../foundations/mobile/layout.md#modal).
Phone gets the modal with margin gutters (`max-w-[calc(100%-2rem)]`),
desktop gets a 560px-capped centered shape.

The license-text scroll region fills the viewport-height minus the
header and footer at every tier; touch scroll inside the region
works the same as desktop scroll.

`Cancel` button is always reachable — even when the dialog body
is scrolled, the action footer stays anchored at the bottom of the
modal frame, and on a phone the frame stays above the soft keyboard
([overlays.md → Dialog — height and scroll](./overlays.md#dialog--height-and-scroll)).
The option fields of `ep-picker` and the import confirmation scroll
above that footer.

The footer stays inside the panel at every size from 320 × 568 up.
Short of height, the license region gives way first, down to a floor,
and only then do the source, revision, size and heading above it
scroll. The notice and the terms link below it stay put. A failed
state's text scrolls above the footer too.

It holds with the soft keyboard up. The steps with a text field (the
id step, `ep-picker`, the import confirmation) scroll their title along
with everything else above the footer, which leaves the focused field
its room.

## Accessibility

Standard modal contract: focus trap inside the dialog while open;
Escape closes as the state's own dismissing button does (`declined`
from the license, `error(reason)` from a failed state, a collision
included, `cancelled` from any other; once the install commit has
started it waits for the commit and resolves with its real outcome);
title bound to `aria-labelledby`; license text region has its own
`aria-label` so screen readers can navigate into it. License text
is not paraphrased — it's read verbatim as fetched.

## Open items

- **License re-fetch on retry.** When the user cancels mid-download
  then re-opens for the same model, the license fetch
  re-runs (live; not cached). Acceptable cost. Caching the most
  recent fetch within a session would be a nice-to-have but adds
  complexity and risks the user agreeing to a stale snapshot.
  Park the optimization until real signal.
- **Pinned-revision invalidation.** When the catalog ships a new
  app version with a bumped `huggingfaceRevision` for an existing
  model, the dialog fetches the new revision on subsequent
  installs. Existing on-disk attestations record the older revision
  per
  [model-management.md → License attestation](../../memory/model-management.md#license-attestation);
  the dialog never disturbs them.
- **`init` prop referential stability.** Four container effects
  (the card fetch, the download, the verify and the import steps)
  depend on the whole `init` object reference. If a host re-renders
  mid-step with a structurally-equal but newly-allocated `init`
  object, the effect's cleanup arm cancels the running step and it
  starts over (a download from `files[0]`). The cancellation flag
  preserves correctness-of-state but resets user progress. Hosts
  memoize `init` (App Settings' panel builds one per open); narrowing
  the effect deps to stable primitives stays open until a host can't.
  Only a catalog init carries an id and a revision
  (`init.entry.id`, `init.entry.revision`); a Hugging Face id init
  has its `input` string, and an import init its pick's
  `bundle.handle`.
