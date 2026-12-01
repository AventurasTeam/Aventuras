# Roadmap

Planned milestone arc for Aventuras v2 from Milestone 2 through the
v1 ship gate. **This is provisional.** Per
[`conventions.md → When milestones change`](./conventions.md#when-milestones-change),
the _goal_ of a milestone is stable once a `milestone.md` is
authored — but a roadmap entry is the **pre-author** state: each
entry is a working hypothesis about what that milestone will be,
not a commitment to its goal. Roadmap entries can be edited,
re-sequenced, split, or merged freely until they're promoted to a
defined `milestone.md`.

## How to read this doc

- **Defined milestones** with full `milestone.md` files live under
  [`milestones/`](./milestones/README.md). Defined today: M1 (Spine),
  [M1.5 — Data foundation](./milestones/01b-data-foundation/milestone.md)
  (inserted between M1 and M2; no renumber),
  [M2 — First user loop](./milestones/02-first-user-loop/milestone.md),
  [M3 — Memory floor](./milestones/03-memory-floor/milestone.md),
  [M4 — World + Plot read surfaces](./milestones/04-world-plot-read-surfaces/milestone.md),
  [M5 — Chapters + chapter-close](./milestones/05-chapters-chapter-close/milestone.md), and
  [M6 — Branches + diff cache](./milestones/06-branches-diff-cache/milestone.md).
  M1.5 front-loads
  the full relational schema, typed working-set stores, and Tier-1 CRUD
  arms, so the planned milestones below **no longer carry their own
  schema-landing slices** — they consume the M1.5 substrate and build
  feature behavior on top. Three deliberate M1.5 exclusions remain
  downstream work: the vec0 `embeddings` virtual tables (M3.1 — the one
  schema-landing job left in v1), mutators on the config tables
  (stories / branches / app_settings writes, landing with the wizard
  and settings UI), and the `story_entries` delete / content-update
  arms (M2.2).
- **Planned milestones** below are roadmap entries: a one-paragraph
  goal sketch, a likely slice list (titles only, no contracts),
  notes on what gates the milestone and what's intentionally out of
  scope, a parallel-paths sketch, and **slice-authoring notes** —
  parallelism hazards and split candidates recorded here to be
  resolved when the milestone is promoted.
- When a milestone is ready to author, its roadmap entry is
  **promoted**: a `milestones/NN-name/milestone.md` is written, and
  the roadmap entry shrinks to a one-line pointer at the section
  header.

## Sequencing thesis

After M1 (Spine), the largest open question is **whether the base
systems (real-provider integration, memory pipeline, retrieval,
chapter-close, branches) work as their specs describe** when wired
against real story data. Validation, not tuning — prompt + ranker
tuning belongs in a polish era after every base system is online,
and the rich tuning surfaces (memory probe in particular) ship
alongside diagnostics in M7 rather than mid-build. The roadmap is
therefore ordered to build the smallest feasible end-to-end story
loop first (M2), then layer the memory pipeline against real story
data for correctness (M3–M5), then branches (M6), then
settings + diagnostics + onboarding + the rich memory-probe surface
(M7), then translation + vault parent shell (M8), then the ship
gate (M9).

Three consequences worth naming up front:

- **M2 ships a deliberately degraded experience.** No memory, no
  awareness graph, no chapter close — just "send recent entries as
  context." Stories made in M2 are short-and-incoherent by design.
  The point is to validate the loop, not the storytelling.
- **Large UI screens ship incrementally across milestones.** The
  wizard, reader-composer, world panel, plot panel, app settings,
  story settings, and memory probe each span 2–4 milestones rather
  than landing in one shot. See
  [Surfaces that ship incrementally](#surfaces-that-ship-incrementally)
  for the per-screen breakdown.
- **Each milestone applies the visual identity foundations to its
  own surfaces as it ships them** — no batched "VI audit" milestone
  at the end. Foundations are shipped (per
  [`ui/foundations/sessions.md`](../ui/foundations/sessions.md));
  the per-surface work is small enough to fit inside each
  milestone's UI slices.
- **Each milestone ships Storybook stories alongside the compounds
  it introduces.** Same convention as VI application — story
  authorship lives in the slice that adds the compound, not a
  batched end-of-v1 pass. M9.1 is a CI gate that catches gaps,
  not the place stories are written.

## Multi-contributor model

Roadmap assumes 2–3 contributors with **one milestone in flight as
the validation focus at a time** (per
[Project · Implementation vocabulary](./conventions.md#hierarchy)).
Each milestone is sized to have at least two parallel slice paths
after an initial gate slice — same shape as M1. With the data layer
front-loaded in M1.5, that gate slice is now per-milestone wiring
(provider, route, contract), not a schema-landing slice; the tables
and CRUD the milestone needs already exist (the narrow exceptions
are named above).

**Bounded cross-milestone look-ahead is allowed.** The M1.5
substrate decouples more work than a strict one-milestone rule
assumes. A slice from a later milestone may start early when both
hold:

- it depends only on the M1.5 substrate plus already-**merged**
  milestones — nothing in flight; and
- the shapes it builds against are frozen spec (data model,
  screen docs), not implementation-discovered behavior.

Read-heavy UI qualifies most often: the DB can be seeded with mock
rows conforming to frozen shapes, so surfaces like the M4 world /
plot panels can be built before their real-data producers exist.
Two costs to weigh per pick: review focus fragments, and
settings / UX surfaces for not-yet-implemented subsystems carry
rework risk where implementation refines the spec (the M7 embedder
tab is the canonical example — it waits for M3.1; the appearance
tab has no such exposure). Look-ahead changes when work _starts_,
not when milestones _close_: a milestone's definition of done still
gates on its prerequisites' real data even where its surfaces were
built early against seeds, and the
[sequencing thesis](#sequencing-thesis) validation order is
unchanged. Milestone authoring (solo-owner work per
[conventions](./conventions.md#authorship)) overlaps the prior
milestone's tail freely.

Standing look-ahead candidates, by in-flight milestone: during M2 —
M3.1 (embedder infra, independent of the M2 loop), M3.6's editor
build (once M2.3's wizard shell merges), M4 read surfaces on seeded
rows, M7's appearance tab and M7.3 diagnostics screen (M1-era
substrate; turn-capture shape extends later); during M7 — M8.3
vault shell; during M8 — M9.1 and M9.3.

---

## Planned milestones

### M2 — First user loop

**Promoted** — defined in
[`milestones/02-first-user-loop/`](./milestones/02-first-user-loop/milestone.md)
(milestone + ten slice docs).

---

### M3 — Memory floor

**Promoted** — defined in
[`milestones/03-memory-floor/`](./milestones/03-memory-floor/milestone.md)
(milestone + fourteen slice docs).

---

### M4 — World + Plot read surfaces

**Promoted** — defined in
[`milestones/04-world-plot-read-surfaces/`](./milestones/04-world-plot-read-surfaces/milestone.md)
(milestone + nine slice docs).

---

### M5 — Chapters + chapter-close

**Promoted** — defined in
[`milestones/05-chapters-chapter-close/`](./milestones/05-chapters-chapter-close/milestone.md)
(milestone + fourteen slice docs).

---

### M6 — Branches + diff cache

**Promoted** — defined in
[`milestones/06-branches-diff-cache/`](./milestones/06-branches-diff-cache/milestone.md)
(milestone + ten slice docs).

---

### M7 — App settings + diagnostics + onboarding

**Goal.** The app's chrome is complete. App settings exposes
provider management, embedder management, theme picker, density
toggle, data tab (backup / export / restore). Diagnostics screen
ships. Onboarding flow runs on first launch and walks the user
through provider + embedder configuration.

**Why now.** Settings depth is most useful once features are
built (settings without features to configure are noise);
diagnostics is most useful once there's real generation traffic
to inspect; onboarding gates first-launch so it has to ship before
v1 — but it can ship near the end because it's a thin facade over
the underlying configuration surfaces.

**Likely slices.**

- M7.1 — App settings deep: **providers tab** full surface
  (multi-provider config, per-provider collapsible rows, two
  capability-section model lists with virtual scrolling for large
  catalogs like OpenRouter 340+, capability badge click-to-
  override, per-section staggered refresh, `Add custom model id`,
  the text models' context-window chip and its editor, Anthropic's
  typed catalog reading `max_input_tokens` into the detected window
  (and sending its own auth: `fetchModelCatalog` sends every key as
  `Authorization: Bearer`, which only the `openai-compatible` providers
  the setup form creates today take),
  provider `⋯` menu with deletion-semantics AlertDialog,
  reset-profiles action, and the profile line under max output that
  gives the model's window, per
  [`app-settings.md → Context window`](../ui/screens/app-settings/app-settings.md#context-window);
  and `Set window` wired on the surfaces the context window check left
  without it (the turn, pass, and close `context-window` and `window`
  cut-off entries, `ai_reply` `window` cut-off notices, suggestion-strip
  failures, and the
  [truncation toast](../architecture.md#truncation-cross-check), which
  names the provider's display name and routes through the focused
  screen's edit/leave guards), backed by persisted `modelRef` on
  `systemFailure` and `cutOff` per
  [`data-model.md → Entry metadata shape`](../data-model.md#entry-metadata-shape)
  and [`2026-11-29-provider-metadata-overrides-and-window-target.md`](../explorations/2026-11-29-provider-metadata-overrides-and-window-target.md))
  — deletion runs the full embedding-story
  block + `assignments` key removal + `providers[].length ≥ 1`
  invariant per
  [`data-model.md → App settings storage`](../data-model.md#app-settings-storage);
  **embedder tab** full surface (curated catalog + HF-id import +
  custom-file import paths, per-model EP picker, cross-story
  staleness aggregate, download dialog with license fetch +
  SHA256 verify + `.attestation`, remove / test flows, plus the two
  provider-model values the embedder doesn't detect: the **input
  window** and the **tokenizer** the composer counts against, both set
  by hand per
  [`retrieval.md → Capability flags`](../memory/retrieval.md#capability-flags--provider-side));
  **models tab** (agent-to-profile assignments including the
  `suggestion` slot from M3.7); **appearance tab** (theme picker
  - density toggle + reader font scale + `deriveAccent`
    implementation with `accentFg` auto-flip per
    [`accent-hover-contrast exploration`](../explorations/2026-05-21-accent-hover-contrast.md));
    **diagnostics tab** (master toggle + `debug_level_enabled` +
    Actions-menu `Open Diagnostics Hub` entry hidden when toggle
    is off, per
    [`observability.md → UI placement`](../observability.md#ui-placement));
    **data tab** (layout chrome with disabled/stubbed backup, restore,
    and export-all actions pending M9.3 / M9.4).
- M7.2 — Story settings deep: pack tab, definition tab, models
  tab, awareness tab, calendar tab, **Advanced tab** (story id,
  timestamps, branch info, export JSON, view raw settings per
  [`story-settings.md → Section split`](../ui/screens/story-settings/story-settings.md)).
  Era-flip reader affordances (time-chip popover, per-entry
  icon, Actions menu entry, flip-era modal) land here paired
  with the calendar tab's era-flips list (the `branch_era_flips`
  table + CRUD landed in M1.5). Nothing dispatches a flip yet, and the
  readers that would show its era hard-code none: generation's
  `eraName` (`per-turn-retrieval.ts`) and the probe's
  (`probe/payload.ts`) read `null`, so the flip writer wires both. Any flow here that batches multiple
  `at_worldtime` updates into one action must handle the
  non-`DEFERRABLE` `uniqueIndex(branch_id, at_worldtime)` (migration
  `0003`): batched reverse-replay can transiently violate uniqueness
  mid-undo even when the final state is valid, so it needs
  deferred-constraint handling or per-row sequencing (single-action
  writes today are collision-free). Memory tab adds the classifier
  panel
  (cadence in-place
  edit, buffer-aware cadence indicator, status block,
  `[Run classifier now]`) per
  [`memory/classifier.md → Settings · Memory · Classifier panel`](../memory/classifier.md#settings--memory--classifier-panel).
  Pack tab gates on the `templateContextMap.ts` registry and pack
  validator per
  [`architecture.md → Variable registry`](../architecture.md#variable-registry-for-the-prompt-editor).
- M7.3 — Diagnostics screen per
  [`docs/ui/screens/diagnostics/diagnostics.md`](../ui/screens/diagnostics/diagnostics.md).
  The Diagnostics UI renders the structured `action-layer` error fields
  (`tableName` / `targetId` / `constraintViolated`) when present per
  [`generation-pipeline.md → Fatal error categories`](../generation-pipeline.md#fatal-error-categories);
  populating them needs an engine-side SQLite-error mapper to extract
  them from a constraint throw (Slice 1.5b ships those fields optional
  and unpopulated).
- M7.4 — Onboarding flow per
  [`docs/ui/screens/onboarding/onboarding.md`](../ui/screens/onboarding/onboarding.md).
  Seeds `app_settings.ui_language` from the OS locale on first launch:
  the config schema ships a static `'en'` fallback, and the
  data-model's "OS locale on first launch" behavior is this
  boot/onboarding seed (not a schema default).
- M7.5 — Memory probe (rich, user-facing) per
  [`docs/ui/screens/memory-probe/memory-probe.md`](../ui/screens/memory-probe/memory-probe.md).
  Pairs with diagnostics as the transparency / tuning surface
  group.
- M7.6 — App-settings auxiliary surfaces (provider-detection
  override UX; full-backup `AlertDialog` with key-leak acknowledgment
  moved to M9.3 alongside the working backup flow).

**Parallel paths.** Sketch: {M7.1, M7.2, M7.3, M7.4, M7.5} nearly
independent; M7.6 finishes once M7.1 is in.

**Slice-authoring notes.** M7.1 as sketched is several weeks of
work — split it per tab (see the
[sizing rule](./conventions.md#hierarchy)), which also load-balances
the milestone. The appearance tab exposes
`appearance.showJumpToBottom` (landed DB-only post-M2; the reader
already consumes it). The per-tab slices have different true
gates: appearance and data tabs need nothing newer than
foundations; the providers tab needs M2.1's config mutators and
capability detection; the models tab needs M3.7's suggestion slot;
the embedder tab needs M3.1. The first tab slice owns the settings
shell; the rest consume it. The data tab's backup / restore /
export-all actions front-run M9.3 / M9.4 and ship disabled/stubbed in
M7.1 without freezing an IPC seam ahead of M9.3's packaging pass
([`app-settings.md → APP · Data`](../ui/screens/app-settings/app-settings.md#app--data)).
The spec-stable tabs (appearance, data
chrome) plus M7.3's diagnostics screen are look-ahead candidates
long before M7 opens (see
[Multi-contributor model](#multi-contributor-model)); the embedder
tab is the canonical _don't_ — M3.1's implementation will refine
its spec.

Carried deferrals, routed out of [`triage.md`](./triage.md)
2026-08-18, 2026-08-20 and later passes. Each was verified against the
code before it moved; resolve with the slice it names.

- **M7.2 — Story Settings' lead field.** Moved here by the M6
  promotion (2026-11-22). Slice 6.8 makes the lead a flag on the
  branch's character row
  ([`data-model.md → The lead`](../data-model.md#the-lead)) and ships
  unset with no caller. The definition tab's lead field, its `No lead`,
  the save-time check of the current branch and the confirm's
  other-branches line land here. They need what 6.8 leaves: a set and an
  unset that take a branch, the needs-a-lead rule in `lib`, and a read
  of which of the story's other branches have no flagged character,
  which is SQL across branches, since the working-set stores hold one.
- **M7.2 — A story-level write clears every branch's redo stack.**
  Moved here by the M6 promotion (2026-11-22). Canon has a story-level
  write that a redo could contradict clear the stacks of every branch of
  its story
  ([`data-model.md → Entry mutability & rollback`](../data-model.md#entry-mutability--rollback)).
  Slice 6.2 makes the stack a map by branch, and Slice 6.8 turns the one
  story-level clear, `setStoryLead`'s, into a logged write on one
  branch, so M6 ships no story-wide clear. Story Settings' definition
  save is the first such write, and builds it.
- **M7.3 — Diff prose for the tables only the delta log lists.** Moved
  here by the M6 promotion (2026-11-22); settled by the 2026-11-30
  design
  ([`2026-11-30-diagnostics-delta-prose-and-all-branches.md`](../explorations/2026-11-30-diagnostics-delta-prose-and-all-branches.md),
  [`architecture.md → Delta history diff resolution`](../architecture.md#delta-history-diff-resolution),
  [`world.md → Change prose`](../ui/screens/world/world.md#change-prose),
  [`diagnostics.md → Tab 5`](../ui/screens/diagnostics/diagnostics.md#tab-5--delta-log)).
  Widen `DIFF_TABLES` / `DIFF_TABLE_ROWS` to all 12 delta-logged tables
  (adding `story_entries`, `chapters`, `translations`, `branch_era_flips`,
  `entry_assets`), extend `heldCopy` to cascade-deleted `translations`
  via a per-table holder map, record `happening_awareness` retrieval
  bumps only when explicitly `requested`, add `pairIds` on
  `DiffCacheEntry` for `character_relationships`, and add `chapterRef`,
  `worldTime` (with coarse-calendar raw-seconds fallback), and
  `structured` kinds (keeping `termListChange`'s `'exact'` fallback for
  `metadata.retrievalQueries` without registering `termLists` on
  `story_entries`). Sideless `character_relationships` (`side: null`)
  reads `{{name}}'s view` (`Character A's view` / `Character B's view`
  fallback) under target `Relationship · <A> ↔ <B>`; `story_entries.content`
  reuses `Long text` alongside `contentTokens`. Contract settled
  2026-11-30.
- **M7.3 — Electron main has no unhandled-rejection handler.**
  Settled by the 2026-11-28 design
  ([`2026-11-28-electron-main-observability-ipc.md`](../explorations/2026-11-28-electron-main-observability-ipc.md),
  [`observability.md → Main-process emit (Electron)`](../observability.md#main-process-emit-electron)).
  Adds a general renderer-gated `mainLog` emitter with a 100-entry
  pre-attach FIFO buffer over `window.native` (`onMainLog` + single-channel
  drain-on-subscribe handshake), registers `process.on('unhandledRejection')`
  and `process.on('rejectionHandled')` before `boot()` (reusing
  `app.unhandled_rejection` / `app.rejection_handled_late` with
  `'main:<n>'` ids and `fields.process = 'main'`, leaving
  `uncaughtException` to Electron's fatal handling), and drains into
  `ingestMainLog` once `app/_layout.tsx` finishes settings hydration.
  Surfaced by Slice 3.12a review (2026-08-19), routed 2026-08-20,
  contract settled 2026-11-28.
- **M7.1 — A chip's hit slop misses the phone floor at compact
  density.** Settled 2026-12-01
  ([`2026-12-01-m7-small-settings-and-ux-rulings.md`](../explorations/2026-12-01-m7-small-settings-and-ux-rulings.md#1-compact-density-44-px-phone-touch-floor-on-chip-and-iconaction),
  [`touch.md → Touch-target floor on phone`](../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)):
  replace static `CHIP_HIT_SLOP = 4` (`components/ui/chip.tsx`) with a
  density-aware helper/hook (`useDensity()`) shared by `Chip`,
  `BrowseChip`, `ChapterChip`, and `BranchChip` (`{ top: 6, bottom: 6,
left: 4, right: 4 }` at `compact`, `4` uniform at `regular` /
  `comfortable`), and scale `IconAction`'s vertical `HIT_SLOPS` at
  `compact` (`sm/md/lg` vertical `11/10/8`, horizontal `10/8/6`) so
  both hit 44 px vertically without widening horizontal overlap.
  Raised 2026-11-02 by 5.3's task reviews; routed 2026-11-04; settled
  2026-12-01.
- **M7.1 — An accent override would fade the dark landed tint below its
  floor.** Settled by the 2026-11-30 design
  ([`2026-11-30-accent-override-landed-tint-share.md`](../explorations/2026-11-30-accent-override-landed-tint-share.md),
  [`color.md → Accent-derivation algorithm`](../ui/foundations/color.md#accent-derivation-algorithm),
  [`theming.md → Accent override (opt-in)`](../ui/foundations/theming.md#accent-override-opt-in)):
  `--selection-bg` is locked to gamma-encoded sRGB linear channel
  interpolation (`0.20` light / `0.30` dark, matching CSS
  `color-mix(in srgb, ...)`), and `deriveAccent(accent, surface)`
  computes dark `--landed-tint-share` beside `--selection-bg` via
  shared `lib/themes/core/oklab.ts` (smallest whole percent `1..100`
  clearing `LANDED_TINT_FLOOR` with `0.04045` linearization, clamping
  to `100%` on near-canvas custom hexes). `ThemeProvider` applies the
  5 derived color vars plus dark `--landed-tint-share` via inline
  `document.documentElement.style` (web) / `vars(...)` (native), with
  `accentOverride` forwarded to `'use dom'` WebViews (`ReaderDocument`,
  `ModelCardDocument`), and `derive-accent.test.ts` holds the override
  floor invariant. Raised 2026-11-02 by 5.3's Q10 review; routed from
  triage 2026-11-04; contract settled 2026-11-30.
- **M7.1 — The reasoning slider must stay below the model's output cap.**
  The Anthropic SDK sends max output plus the thinking budget as
  `max_tokens`, so the two can't clash on their own, but it then clamps to
  the cap of a model it knows. A budget at or above that cap goes out
  without room under `max_tokens`, and Anthropic requires it lower. Nothing
  writes `thinking` yet, so the slider's range is the place to bound it.
  Surfaced by the PR #673 review (2026-10-31).
- **M7.1 — Every future model-removal path must evict the native session cache.**
  Settled by the 2026-11-30 design
  ([`2026-11-30-local-embedder-manifest-health-and-dim-source.md`](../explorations/2026-11-30-local-embedder-manifest-health-and-dim-source.md),
  [`model-management.md → Removal`](../memory/model-management.md#removal)):
  every local model removal (healthy or damaged/`corruptMeta`) funnels
  through a single `removeInstalledLocal(modelId)` entry point that
  evicts `evictPipeline` (desktop) / `evictBundle` (native) before
  deleting the folder. Surfaced by M3.1a implementation (2026-07-20);
  contract settled 2026-11-30.
- **M7.1 — Custom-import file set may need `config.json` on desktop.**
  Settled by the 2026-11-30 design
  ([`2026-11-30-local-embedder-manifest-health-and-dim-source.md`](../explorations/2026-11-30-local-embedder-manifest-health-and-dim-source.md),
  [`model-management.md → On-disk manifest`](../memory/model-management.md#on-disk-manifest-metajson-and-inventory-scan),
  [`model-management.md → Custom file import`](../memory/model-management.md#custom-file-import)):
  uniform 4-file manifest across both desktop and mobile (`model.onnx`,
  `config.json`, `tokenizer.json`, `tokenizer_config.json`) plus
  optional `*.onnx_data` sidecars preserving their protobuf-referenced
  basename in `meta.files`, plus a collapsed `Advanced` prefix
  disclosure (`documentPrefix` / `queryPrefix`, verbatim whitespace,
  locked post-install; mean pooling + L2 norm fixed in v1). Surfaced by
  M3.1a device review (2026-07-21); contract settled 2026-11-30.
- **M7.1 — A local model whose files are gone still resolves as healthy.**
  Settled by the 2026-11-30 design
  ([`2026-11-30-local-embedder-manifest-health-and-dim-source.md`](../explorations/2026-11-30-local-embedder-manifest-health-and-dim-source.md),
  [`model-management.md → Config resolution and missing-files health pre-flight`](../memory/model-management.md#config-resolution-and-missing-files-health-pre-flight)):
  `listInstalled` verifies `CORE_LOCAL_FILES ∪ meta.files` and surfaces
  `missingFiles` / `corruptMeta` on `InstalledModelInfo` (keeping
  damaged folders visible in App Settings for `Remove` while excluding
  them from pickers); pure `resolveEmbedderConfig(..., { installedLocal })`
  reports `'model-not-installed'` / `'model-files-missing'` /
  `'missing-local-integration'`, paired with `resolveEmbedderConfigLive`
  for imperative/runtime callers (short-circuiting on `'provider'`).
  Surfaced by M3.1b manual smoke (2026-07-25); contract settled
  2026-11-30.
- **M7.1 — The swap resume dialog can trap the user when the target cannot
  embed.** Settled by the 2026-11-30 design
  ([`2026-11-30-local-embedder-manifest-health-and-dim-source.md`](../explorations/2026-11-30-local-embedder-manifest-health-and-dim-source.md),
  [`retrieval.md → Model swap UX`](../memory/retrieval.md#model-swap-ux)):
  decouple `cancelStorySwap` from target resolvability (removing its
  dead `resolveStorySwapConfig` guard), pre-flight target resolvability
  on open in both `SwapResumeDialog` and Story Settings' pending-swap
  card (disabling `Resume` with a specific reason when definitively
  unresolvable), and persist `embedderSwapStore.lastErrorByStory` for
  inline retryable runtime failure display. Surfaced by M3.1b manual
  smoke (2026-07-25); contract settled 2026-11-30.
- **M7.1 — Native-dim-dependent M7 validation remains.** Settled across
  the 2026-11-30 Matryoshka design (wizard Custom-dim bound `1 ≤ dim <
nativeDim`) and the 2026-11-30 local-embedder design
  ([`2026-11-30-local-embedder-manifest-health-and-dim-source.md`](../explorations/2026-11-30-local-embedder-manifest-health-and-dim-source.md),
  [`model-management.md → On-disk manifest`](../memory/model-management.md#on-disk-manifest-metajson-and-inventory-scan)):
  install/import smoke-tests record verified `dim` (plus `source`,
  `files`, and non-catalog prefixes) in `meta.json` and expose them on
  `InstalledModelInfo`, with in-memory catalog backfill for legacy
  curated installs. Surfaced by M3.1b manual smoke (2026-07-25);
  contract settled 2026-11-30.
- **M7.1 — Matryoshka support is not detectable, so M7 should let the user
  assert it.** Settled by the 2026-11-30 design
  ([`2026-11-30-matryoshka-assertion-and-dim-ladder.md`](../explorations/2026-11-30-matryoshka-assertion-and-dim-ladder.md),
  [`retrieval.md → Capability flags — provider-side`](../memory/retrieval.md#capability-flags--provider-side),
  [`app-settings.md → Models — split by capability`](../ui/screens/app-settings/app-settings.md#models--split-by-capability)).
  Manual assertion only in v1 (rank-preservation sweep parked in
  [`parked.md`](../parked.md#matryoshka-rank-preservation-sweep)):
  clicking `🪆` on an Embedding model row in App Settings · Providers
  opens a Popover/Sheet with the enable switch, assertion disclaimer,
  native-dim status + inline `Probe now`, and required comma/space-
  separated `Supported dimensions` input persisted to
  `capabilityOverrides[modelId]` (`matryoshkaSupported` +
  `matryoshkaDims`; disabling clears user `matryoshkaDims`). Delete
  `FALLBACK_LADDER = [512, 1024, 2048]` from `dimLadder`, filter rungs
  strictly `< embeddingDim` once probed, preserve probed `embeddingDim`
  for `customModelIds` across same-endpoint `/models` refreshes, and
  drop `effectiveDim` on cross-model swaps targeting local / non-MRL /
  `nativeDim ≤ effectiveDim` providers. Surfaced by M3.1b manual smoke
  (2026-07-25); contract settled 2026-11-30.
- **M7.1 — Tighten the unprobed-dim escape hatches once M7 makes probing
  mandatory.** Settled by the 2026-11-30 design
  ([`2026-11-30-matryoshka-assertion-and-dim-ladder.md`](../explorations/2026-11-30-matryoshka-assertion-and-dim-ladder.md),
  [`retrieval.md → Capability flags — provider-side`](../memory/retrieval.md#capability-flags--provider-side),
  [`wizard.md → Memory cost`](../ui/screens/wizard/wizard.md#memory-cost--matryoshka-effective-dim)).
  App Settings · Memory and the swap picker run mandatory
  `ensureProviderEmbeddingDim` before committing a provider model
  (clearing `defaultStorySettings.effectiveDim` on backend/model
  switch); `disclosureVisible` requires `embeddingDim != null` and
  `dimLadder.length > 0`; `validateCustomDim` requires known
  `nativeDim` and `1 ≤ dim < nativeDim`; `clampEffectiveDim` maps
  `null`, unprobed `nativeDim == null`, and `effectiveDim ≥ nativeDim`
  to `null`; and Wizard Step 5 seeds from
  `default_story_settings.effectiveDim` before falling back to
  platform suggestion. Surfaced by the M3.4 review (2026-08-07);
  contract settled 2026-11-30.
- **M7.5 — `RankAllInput` carries no `capturedTokens`, so a whole-bundle probe
  replay is impossible.** `rankPerType` takes it; `rankAll` does not,
  and object-literal excess-property checking rejects passing it
  through. Slice 3.5's parity test replays per type, so nothing is
  blocked today — but this is deliberate-by-omission rather than
  designed, and an M7.5 simulator that wants to re-run a whole captured
  pass at once will need `RankAllInput` widened. Surfaced by the Slice
  3.5 Task 2 review (2026-08-08).
- **M7.5 — Queries-tab redundancy warn threshold and out-of-range
  rendering.** Settled by the 2026-12-01 design
  ([`2026-12-01-probe-redundancy-threshold-and-rendering.md`](../explorations/2026-12-01-probe-redundancy-threshold-and-rendering.md),
  [`memory-probe.md → Queries tab`](../ui/screens/memory-probe/memory-probe.md#queries-tab)).
  `assertCaptureShape` stays structural (finite-or-null, no
  `CAPTURE_VERSION` bump); `classifyQueryRedundancy` in
  `lib/probe/redundancy.ts` uses `REDUNDANCY_WARN_THRESHOLD = 0.6`,
  `REDUNDANCY_WARN_MIN_K = 5`, and `REDUNDANCY_K = 10` (re-exported
  from `lib/retrieval`) to separate valid high-redundancy warnings
  (amber `⚠`, suppressed for `k < 5` with a muted `small corpus` note)
  from out-of-range, half-null, inconsistent-count, or fixed-slot
  producer bugs (danger-tone raw values verbatim, never fabricating
  `"n of k"`). Surfaced by the query-stack Q4 review (2026-09-08);
  contract settled 2026-12-01.
- **M7.3 — Non-embedder retrieval fault capture.** Settled by the
  2026-11-28 design
  ([`2026-11-28-retrieval-failure-capture-taxonomy.md`](../explorations/2026-11-28-retrieval-failure-capture-taxonomy.md),
  [`probe.md → Failed captures`](../memory/probe.md#failed-captures)).
  Decouples `CaptureFailureReason` (`'init' | 'call' | 'unexpected'`)
  from `EmbedderErrorKind`, adds `failure_stage` (10 ordered stages;
  in-pass `RetrievalStage` tracked on `RetrievalPartial.stage`) and
  `failure_detail` (1,000-char cap) to `ProbeCapturePayload` (incrementing
  `CAPTURE_VERSION` by `+1`), throws `RetrievalFaultError` for
  non-`VectorInvariantError` throws in `runRetrieval`, and runs whole-
  phase capture-then-rethrow in `retrievalPhase` (covering `resolve`,
  `pre_read`, and the bounded-timeout capture bug) while keeping
  non-embedder faults routed to `orchestrator` rather than **Switch
  embedder**. Surfaced by the Slice 3.5 review (2026-08-09); contract
  settled 2026-11-28.
- **M7.5 — The classifier's tuning signal is `unresolvedRefs`, not
  `window_head_fallback`.**
  [Slice 3.3](./milestones/03-memory-floor/slices/03-classifier.md) called
  head-fallback warnings dominating the log the trigger for the M7.5 prompt
  tuning pass. The first real-provider run says otherwise: against a local
  4B-class Q4 model the pass logged 7 and 19 `classifier.unresolved_refs`
  against a single `classifier.window_head_fallback`. The model invents its
  own handles rather than reusing the `[c1]` placeholders the prompt hands
  it, so the refs it emits point at nothing. These are refs to entities that
  already exist, so the reserved `new:` namespace does not cover them.
  Consequence: the graph gains happenings with sound titles, descriptions
  and resolved story-time anchors, but almost no edges — involvements
  and awareness are what get dropped. **Caveat: two runs, one model.** Enough
  to redirect what M7.5 measures, not to set a threshold — and small-model
  placeholder compliance may not generalise to the frontier models the
  tuning pass will target. Route into the M7.5 slice's Open questions once
  that milestone is authored; it has no owner today. Surfaced by the Slice
  3.3 real-provider smoke (2026-07-31), reproducible via
  `e2e/tests/classifier-real-provider.smoke.spec.ts`.
- **M7.1 — A profile's `structuredOutput: 'force-on'` never reaches the
  provider.** Routed from the Slice 3.12 split (2026-08-19). The flag
  round-trips through the DB but has no UI, and `createProviderModel`
  (`lib/ai/providers.ts`) takes no profile at all, so
  `supportsStructuredOutputs` is never set — while the generate path
  skips prompt-schema injection under force-on, so a forced structured
  call sends a bare `json_object` response format with no schema
  anywhere. Today reachable only by hand-editing SQLite; it becomes a
  footgun labelled "force on" the moment M7.1's profile editor ships,
  which is why it lands with that editor. Wiring: thread the resolved
  settings into provider creation (a story's agent override carries its
  own `structuredOutput`, so not the profile alone), capability-gate on `json_schema`
  support, and convert the structured schemas' optional fields to
  nullable (the classifier's `currentLocation?` / `summary?` at
  minimum — that conversion also changes what the auto path accepts,
  so it needs its own care). `e2e/tests/structured-force-on.spec.ts`
  pins current behavior and flags the change. Surfaced by the M3 E2E
  harness work (2026-07-24); verified 2026-08-19. Under force-on, an
  Anthropic model without native structured output answers through a
  JSON tool, and `@ai-sdk/anthropic` returns the tool's input
  re-serialised as the reply text, which always parses. So the strict
  parse that refuses a cut-off structured reply
  ([`generation-pipeline.md → Cut-off replies`](../generation-pipeline.md#cut-off-replies))
  can't refuse one there, and the periodic pass's reply schema accepts
  an empty object, so a cut pass would commit what's left and advance
  the watermark. Wiring force-on needs to refuse a `length` stop on that
  path outright. What Anthropic sends as a cut tool call's input is
  unverified. Raised by the cut-off replies slice review (2026-10-26).
  Measured 2026-10-29 with the parse probe's `PROBE_STRUCTURED` switch,
  which sends the periodic pass's schema as `json_schema`: on two hosted
  models, DeepSeek v4.1 flash and GLM 5.3 flash, the engine's
  constrained decoding emitted every property in the schema's order,
  required or not, and values slid a slot (`temporal` took the
  category's word, `icon` the turn handle, `sourceTurn` went empty), so
  the evaluation set's rule mean fell from 0.99 to 0.89-0.94. The
  requests the provider forwarded carried the schema verbatim,
  descriptions included and `strict` false. Both models still reasoned,
  DeepSeek about a third as long, and GLM in full slid all the same, so
  the schema does it. The values slid with the reply type in the prompt
  too, its order in sight, so whether the nullable conversion, every
  property required and absence an explicit null, stops the slide is
  unmeasured. The icon catalog sits only in `icon`'s description, and
  `icon` is a tolerated string, not an enum. On llama.cpp (build b11820)
  the dev model reasoned in full before the grammar applied, and the
  grammar put required properties first; in its one call nothing slid.
  DeepSeek's JSON Output, a bare `json_object` with the reply type kept
  in the prompt, slid nothing and kept the reasoning.
- **M7.1 — A profile's `customJson` is never sent.** Routed from triage
  (2026-10-27). `resolveModel` (`lib/ai/resolve-model.ts`) carries a
  profile's `customJson` into the resolved params, and nothing reads it
  after that: `buildCallSettings` (`lib/ai/generate.ts`) maps only
  temperature, max output and the Anthropic-only thinking budget, for
  every provider. Canon calls it a per-field merge over the constructed
  payload
  ([`data-model.md → App settings storage`](../data-model.md#app-settings-storage)).
  On an OpenAI-compatible reasoning model nothing can then disable or
  cap thinking: the cut-off replies smoke on the dev LLM spent a
  narrative max output of 64, 512, 1024 and 2200 entirely on reasoning,
  so every turn failed as cut off before any text until the limit
  (8192) covered the reasoning. Nothing can set a profile's `customJson`
  today: the profile writers the app calls, `quickWireModel` and
  `resetAppSettings`, write none, `upsertProfile` has no caller, and the
  dev seed sets none, so it is reachable only by hand-editing SQLite and
  sending it now would change nothing anyone can observe. That is why it
  lands with M7.1's profile editor, whose "Advanced — custom JSON
  payload" field
  ([`app-settings.md → GENERATION · Profiles`](../ui/screens/app-settings/app-settings.md#generation--profiles))
  is the first thing that sets one. Once sent, its keys count as sent
  for the capability hint
  ([`generation-pipeline.md → Fatal error categories`](../generation-pipeline.md#fatal-error-categories)),
  so `carriedCapabilities` in `lib/ai/generate.ts`, which reads only the
  Anthropic thinking setting, the JSON response format and the tool
  list today, must read them too. A story's override carries its own
  `customJson`
  ([`story-settings.md → An override row`](../ui/screens/story-settings/story-settings.md#an-override-row)),
  which `resolveModel` returns in the same `params`, so the fix reads
  the resolved params rather than the profile.
  Raised by the coordinator from the cut-off replies Task 15 smoke.
- **M7.1 — The blocking embed path has no per-request token budget.**
  Settled by the 2026-11-29 design
  ([`2026-11-29-provider-embed-token-budget.md`](../explorations/2026-11-29-provider-embed-token-budget.md),
  [`data-model.md → App settings storage`](../data-model.md#app-settings-storage),
  [`model-management.md → Embed failure is blocking`](../memory/model-management.md#embed-failure-is-blocking)).
  Adds optional `providers[].embedBatchTokenLimit` (positive integer,
  unset = `DEFAULT_EMBED_BATCH_TOKEN_LIMIT = 64_000` estimated
  `o200k_base` tokens; exposed under a collapsed `Embedding batch limit`
  disclosure on embedding-capable providers in App Settings · Providers).
  `embedViaProvider` (`lib/ai/embedding.ts`, importing `countTokens`
  directly from the leaf `lib/tokens` module with a `texts.length <= 1`
  fast path) packs texts greedily by token budget and
  `MAX_EMBED_BATCH_ROWS = 96` (sending any single oversized item alone),
  runs up to `2` chunks concurrently with sibling abort on first error,
  and preserves all-or-nothing sync commit semantics. Surfaced by M3.4
  Task 12 review (2026-08-02); narrowed 2026-08-19; contract settled
  2026-11-29.
- **M7.2 — `validateRegistry` cannot catch a template using an
  undeclared variable.** Routed from the Slice 3.12 split
  (2026-08-19); settled by the 2026-11-30 design
  ([`2026-11-30-template-context-map-and-validator.md`](../explorations/2026-11-30-template-context-map-and-validator.md),
  [`architecture.md → Variable registry`](../architecture.md#variable-registry-for-the-prompt-editor)).
  Keep `validateRegistry` as the pure registry self-consistency check
  (unmapped templates in `TEMPLATE_GROUPS`/`TEMPLATE_VARIABLES`, unknown
  or duplicate template/group vars, orphaned group vars, bidirectional
  `DISPLAY_GROUPS` parity), extend `validatePackIncludes` to
  macro→macro edges (`staticContent` → `staticContent` only; `G` →
  `G | staticContent`) and `include-cycle` detection, and add
  `validatePackVariables(pack, opts?)` (`lib/prompts/validate-pack.ts`)
  built on LiquidJS's `templateGlobals` (`engine.globalVariablesSync`,
  which tracks scopes, `{% section %}`, `{% include %}` chains, and
  include hash parameters) plus AST filter walking
  (`Template.arguments()` + `Template.children(true, true)` against
  `engine.filters`). `bundled-pack.test.ts` asserts
  `validatePackVariables(bundledPack)` is empty across all 28 templates;
  user-authored packs surface issues as non-blocking warnings. Surfaced
  by the Slice 3.6a Task 9b review (2026-08-10); sized 2026-08-19;
  contract settled 2026-11-30.
- **M7.2 — A context group promises variables some of its templates
  never get.** Settled by the 2026-11-30 design
  ([`2026-11-30-template-context-map-and-validator.md`](../explorations/2026-11-30-template-context-map-and-validator.md),
  [`architecture.md → Variable registry`](../architecture.md#variable-registry-for-the-prompt-editor)).
  Keep the 5 coarse `ContextGroup`s and single-source `VARIABLES[group]`
  definitions; drop `VariableDef.required`; type `category: DisplayGroupName`
  and derive `DISPLAY_GROUPS` from `VARIABLES`; add compile-time-exhaustive
  `TEMPLATE_VARIABLES` mapping all 28 `TemplateId`s to exact runtime
  keys (plus `variablesForTemplate` / `variableNamesForTemplate`);
  delete `CLOSE_ONLY_CHAPTER_VARIABLES`, `MERGE_ONLY_CHAPTER_VARIABLES`,
  and `BOUNDARY_ONLY_CHAPTER_VARIABLES`; omit `guidance` on wizard
  refine calls in `wizardTemplateContext`; and add runtime key parity
  tests for `chapterBoundary`, `chapterMetadataMerge`, wizard
  generate/list/refine, and all 7 close task renderers. Raised in 5.8's
  slice review; routed from triage 2026-11-14; contract settled
  2026-11-30.
- **M7.2 — Window-level headroom accounting in Story Settings · Memory.**
  Routed from the Slice 3.12 split (2026-08-19); settled by the
  2026-11-27 design
  ([`2026-11-27-narrative-window-accounting.md`](../explorations/2026-11-27-narrative-window-accounting.md),
  [`story-settings.md → Retrieval budgets`](../ui/screens/story-settings/story-settings.md#retrieval-budgets)).
  Runtime keeps `stories.settings.retrievalBudgets` literal (no silent
  scaling/clamping; pre-send check stays the sole gate; probe parity
  untouched). Story Settings · Memory adds the read-only dry-run
  empty-retrieval baseline estimator (SQLite `readPromptBuffer` +
  structural floor + Liquid render counted via `countWithStoredProse`)
  and renders live remaining headroom, full-chapter peak projection,
  non-blocking warnings, and the `Set window` link under the five
  `NumberInput`s; App Settings · Story Defaults shows the sum against
  the default narrative window without running the estimator. Lands with
  M7.2's Memory tab once M7.1's providers tab makes the per-model window
  user-editable. Surfaced by M3.4 Task 17 review (2026-08-02); verified
  2026-08-19; re-scoped by Slice 4.4 (2026-09-15); contract settled
  2026-11-27.
- **M7.1 — Provider deletion must decide how it treats story model
  overrides.** Settled by the 2026-11-30 design
  ([`2026-11-30-provider-deletion-story-override-impact.md`](../explorations/2026-11-30-provider-deletion-story-override-impact.md),
  [`app-settings.md → Provider menu`](../ui/screens/app-settings/app-settings.md#provider-menu-),
  [`data-model.md → App settings storage`](../data-model.md#app-settings-storage)).
  `inspectProviderDeletion(providerId, db)` runs one recency-ordered scan
  over non-draft `stories` (`status <> 'draft' AND settings IS NOT NULL`,
  defensive raw-JSON property guards) to collect all active blockers
  (excluding interrupted `embedding_swap_provider_id` targets, which
  `SwapResumeDialog` already pre-flights and cancels) and both impact
  groups: affected `app_settings.profiles[]` count and affected
  `stories.settings.models` stories (deduplicated per story across
  `STORY_OVERRIDE_TARGETS`). The confirm-with-impact `AlertDialog`
  counts and names up to 3 affected stories (`+<K> more`) alongside
  affected profiles, collapsing to a plain confirm when both are 0;
  `deleteProvider(providerId, ctx)` re-enforces blockers on write and
  leaves overrides intact as data (preserving `ModelSettings`, failing
  `override-provider-missing` at pre-flight with `Fix story override`).
  Surfaced by Slice 4.4 execution (2026-09-14); contract settled
  2026-11-30.
- **M7.1 — `Fix profile` on an `unknown` cut-off short of a max
  output.** An `unknown` cut-off that carries the max output the reply
  fell short of keeps `Fix profile`
  ([`generation-pipeline.md → Cut-off replies`](../generation-pipeline.md#cut-off-replies)),
  though raising that limit can't help and only another model can
  (kept for now, developer, 2026-10-27). Revisit with M7.1's profile
  routing, when `Fix profile` stops landing on the interim providers
  tab. Raised by the cut-off replies slice review (2026-10-26).
- **M7.1 — A detected window can go stale and lock a model out.**
  Settled by the 2026-11-29 design
  ([`2026-11-29-provider-metadata-overrides-and-window-target.md`](../explorations/2026-11-29-provider-metadata-overrides-and-window-target.md),
  [`architecture.md → The window figure`](../architecture.md#the-window-figure),
  [`app-settings.md → Context window`](../ui/screens/app-settings/app-settings.md#context-window)).
  Editing or clearing a provider's normalized `endpoint` atomically
  wipes `cachedModels` and `cachedAt` (and clears its truncation-toast
  session dedupe) while preserving `contextWindowOverrides`,
  `capabilityOverrides`, `customModelIds`, and `favoriteModelIds`.
  Same-endpoint refreshes keep last-seen `contextWindow`, `toolCalling`,
  and `embeddingDim` when omitted, with user overrides, per-model
  `Clear detected` in the window popover, and provider-level
  `Clear model cache` in the `⋯` menu as escape hatches. Raised by the
  context window check and its slice review (2026-10-27); `toolCalling`
  case added by Slice 5.10 review (2026-11-18); contract settled
  2026-11-29.
- **M7.1 — A capability editor must store an explicit `false`.**
  Settled by the 2026-11-29 design
  ([`2026-11-29-provider-metadata-overrides-and-window-target.md`](../explorations/2026-11-29-provider-metadata-overrides-and-window-target.md),
  [`data-model.md → App settings storage`](../data-model.md#app-settings-storage),
  [`app-settings.md → Models — split by capability`](../ui/screens/app-settings/app-settings.md#models--split-by-capability)).
  `cachedModels[].capabilities` stays detected/probed-only while all
  user capability overrides (including `toolCalling`, `embedding`, and
  `maxInputTokens`) live in sibling `capabilityOverrides[modelId]`
  merged by `resolveModelCapabilities`. Disabling a detected-on flag
  writes explicit `false`; deleting the key (and pruning empty entries)
  inherits detection again. Raised by the context window check
  (2026-10-27); contract settled 2026-11-29.
- **M7.2 — Story Settings → Memory's embedder block departs from
  canon.** Settled by the 2026-12-01 design
  ([`2026-12-01-story-settings-memory-embedder-block.md`](../explorations/2026-12-01-story-settings-memory-embedder-block.md),
  [`story-settings.md → Embedder`](../ui/screens/story-settings/story-settings.md#embedder),
  [`model-management.md → Staleness UI`](../memory/model-management.md#staleness-ui)):
  fold conditional health/staleness status inline into `Embedder`
  (`MemoryPanel`, outside the save bar) and drop the separate
  `Embedding status` section below Keyword retrieval. Render all four
  canon metadata fields via a pure view-model (backend badge, catalog
  display name or provider display name + raw model id, local resolved
  EP sourced from optional `InstalledModelInfo.runtimeEp` /
  `runtime.json` with catalog `default_ep[platform]` fallback, and
  conditional read-only `effectiveDim` gated on
  `embeddingBackend === 'provider' && effectiveDim != null`). Hide the
  status banner when healthy (removing `"0 rows pending re-embed."`,
  with a `loading` guard while `installed === null`), and show it when
  `staleTotal > 0` (story-wide across all branches) or config is
  structurally broken (local `resolveEmbedderConfig` + provider
  presence/capability/endpoint checks, even at 0 stale rows). Keep the
  confirm-gated secondary `Re-index this story now` button beside
  `Switch embedder` (passing human-friendly `modelLabel` to
  `ReindexConfirmDialog` and disabling `Re-index` when broken/loading).
  The tab's Probe section is M7.5's. Raised 2026-09-15 by Slice 4.4;
  widened 2026-09-23; contract settled 2026-12-01.
- **M7.2 — The Authoring aids gates read the stored `definition.mode`.**
  Settled 2026-12-01
  ([`2026-12-01-m7-small-settings-and-ux-rulings.md`](../explorations/2026-12-01-m7-small-settings-and-ux-rulings.md#6-story-settings-mode-switch-and-composer-defaults),
  [`story-settings.md → Generation tab`](../ui/screens/story-settings/story-settings.md#generation-tab--definitional-fields--authoring-aids)):
  thread the in-session draft `mode` into `AuthoringAidsPanel` so both
  the composer gates (`composerModesEnabled`, `composerWrapPov`) and
  `Reset to mode defaults` follow in-session edits before Save, and
  **do not** silently re-seed `composerWrapPov` or any other authoring
  aid on a mode switch (story owns its values after creation; switching
  `creative → adventure` immediately unlocks the `Wrap POV` control
  right below `mode` on the same tab). Surfaced by Slice 4.4 execution
  (2026-09-14); settled 2026-12-01.
- **M7.1 — Provider list writes are whole-array, and one of them can
  list a model twice.** `components/compounds/provider-setup-form.tsx`
  and Story Settings → Models
  (`components/story-settings/models-panel.tsx`) both compute a new
  `favoriteModelIds` / `customModelIds` array from render-time state
  and write it whole through `updateProvider`; the store only refreshes
  after `persistConfig`'s DB round trip, so a second write inside that
  window overwrites the first. The setup form additionally joins
  `cachedModels` ids and `customModelIds` without de-duplicating and
  appends a custom id without checking for an existing one, so an id a
  later catalog refresh also lists renders twice. Two fixes, one owner:
  SQL-side add and remove, as `upsertCachedModelCapabilities`
  (`lib/actions/settings/providers.ts`) already does for cached
  capabilities, plus the render-time de-dupe Slice 4.4's
  `providerSources` already performs, keeping the catalog entry. Surfaced by Slice 4.4 execution
  (2026-09-14), routed 2026-09-16.
- **M7.1 — `ProviderModelPicker` can't be force-closed.**
  [`provider-model-picker.md`](../ui/patterns/provider-model-picker.md)
  has the host drive the substrate's controlled `open` to `false` when
  a pipeline begins while the picker is open, but the component exposes
  no `open` prop, so no host can. On Story Settings → Models the save
  stays gated by the generation run, so a pick made meanwhile cannot
  commit; the gap is the canon promise, and the picker's full surface
  lands with this slice's providers tab. Surfaced by Slice 4.4
  execution (2026-09-14), routed 2026-09-16.
- **M7.1 — App Settings' phone save bar should come from
  `MasterDetailLayout`, not a copy of Story Settings' shell.** Story
  Settings lifts its save bar below whichever pane the phone shows
  ([`touch.md → Save bar on phone`](../ui/foundations/mobile/touch.md#save-bar-on-phone))
  from `StorySettingsShell` (`components/shells/story-settings-shell.tsx`),
  which calls `useTier()` itself to know when the layout has collapsed.
  [`app-settings.md → Mobile expression`](../ui/screens/app-settings/app-settings.md#mobile-expression)
  makes App Settings' save bar identical, so the save session this
  milestone adds would copy that lift. A `footer` slot on
  `MasterDetailLayout` — in the detail pane on tablet and desktop, below
  both panes on phone — holds it once: about 10 lines in the layout, 6
  out of the shell. Duplication rather than live drift: both tier reads
  are `useTier() === 'phone'`. World and Plot don't need it; their
  per-row sessions guard the collapse instead. Raised 2026-09-14 by
  Slice 4.4.
- **M7.1 — `ProviderModelPicker`'s broken-state scroll behavior.**
  Settled 2026-12-01
  ([`2026-12-01-m7-small-settings-and-ux-rulings.md`](../explorations/2026-12-01-m7-small-settings-and-ux-rulings.md#8-providermodelpicker-broken-state-scroll-wording),
  [`provider-model-picker.md → Trigger`](../ui/patterns/provider-model-picker.md#trigger)):
  on `model-not-in-catalog`, pass that provider's first model row id as
  `initialScrollRowId` (unfiltered, opening at top if that provider has
  0 models); on `provider-missing`, omit `initialScrollRowId` so the
  picker opens at the top of the list. Fix in
  `components/compounds/provider-model-picker.tsx` (~8 lines) with a
  Storybook play on a non-first-provider `model-not-in-catalog` story.
  Raised 2026-09-22 by Slice 4.3; settled 2026-12-01.
- **M7.2 — The era-name input must snap a typed variant at Flip.**
  Its canonical casing
  ([`reader-composer.md`](../ui/screens/reader-composer/reader-composer.md))
  applies only to a committed pick: `Autocomplete` re-cases a suggestion
  the user picks, and Flip submits whatever is typed, so `reiwa` typed
  and flipped stays `reiwa`. Export the canonical match from
  `components/ui/autocomplete.tsx` and call it at submit rather than
  on blur, which would race the Flip click. Raised by 4.2b; routed from
  triage 2026-10-04.
- **M7.2 — The dev seed flips eras on a calendar without eras.**
  `heroEraFlips` in `lib/db/devtools/seed-dataset.ts` writes
  `branch_era_flips` rows for the hero story, whose calendar defines no
  eras. Nothing reads a flip yet, so they are inert; once the flip
  writer wires `eraName`, the seeded story would show eras its calendar
  can't hold. Reseed it with an eras calendar or drop the rows. Raised
  by the 2026-10-24 triage pass's verification; filed by its slice
  review.
- **M7.2 — Implement periodic classifier prompt budget and lean
  baseline.** Wire
  [`classifier.md → Prompt budget`](../memory/classifier.md#prompt-budget)
  into `periodic-classifier`: automatic `targetBudget` from
  `generationWindow()` (with `maxOutput` / 25% reply headroom when
  known, 32k ceiling when unknown), exact parity counting with
  `promptContract` + `countPromptText`, always-on relevance-tiered lean
  baseline (full descriptions on window-relevant rows only, compact
  active/staged roster, retired rows only when mentioned or place
  ancestors, relationships scoped to listed pairs with at least one
  relevant character, closed threads scoped to recent/title-matched),
  the four-stage progressive trim ladder (turn-window shrink with
  `user_action`/`ai_reply` pair preservation → non-relevant compact
  pruning → relevant detail & auxiliary-list trim → 1-turn hard floor
  before pre-send check refusal), and `classifier.prompt_trimmed`
  diagnostics logging. Designed 2026-11-27
  ([exploration](../explorations/2026-11-27-classifier-prompt-budget.md));
  originally routed from triage 2026-09-27.
- **M7.3 — Reader jump-to-entry from the Diagnostics delta log.**
  [Slice 5.3](./milestones/05-chapters-chapter-close/slices/03-reader-chapters.md)
  ships the jump and History's entry link, moved in from here at M5's
  promotion, since three M5 surfaces consume it. M7.3 keeps wiring the
  delta log's rows to it. Surfaced by 4.2b planning (2026-09-28).
- **M7.3 — The delta log's `All branches` scope repeats every copied
  delta.** Settled by the 2026-11-30 design
  ([`2026-11-30-diagnostics-delta-prose-and-all-branches.md`](../explorations/2026-11-30-diagnostics-delta-prose-and-all-branches.md),
  [`diagnostics.md → Tab 5`](../ui/screens/diagnostics/diagnostics.md#tab-5--delta-log),
  [`delta-log-row.md → Meta line`](../ui/patterns/delta-log-row.md#meta-line)).
  Show every branch copy individually (no collapsing), keyed by
  composite `(branchId, id)` across list virtualization,
  `useDiffOutcomes`, and Tab 2 → Tab 5 arrival (`focusBranchId` +
  `focusDeltaId`); pass `branchLabel` to `DeltaLogRow` (leading in meta
  line + pressable accessible label) and prefix the Raw JSON Sheet
  header with `<branch>` in `All branches`; resolve target/entry/chapter/time/diff
  data per row's `delta.branchId`; and paginate `All branches` by
  `created_at DESC, log_position DESC, branch_id ASC, id ASC`. Raised by
  the M6 branch rulings (2026-11-21); contract settled 2026-11-30.
- **M7.5 — A probe capture's floor rows can't be grouped by source.**
  Settled by the 2026-11-30 design
  ([`2026-11-30-probe-structural-floor-source.md`](../explorations/2026-11-30-probe-structural-floor-source.md),
  [`probe.md → What gets captured`](../memory/probe.md#what-gets-captured--light-mode-default),
  [`memory-probe.md → Selected tab`](../ui/screens/memory-probe/memory-probe.md#selected-tab)).
  Extend `StructuralFloorRow` (`lib/db/probe-capture-types.ts`, exported
  from `lib/db`) with `display_name: string` and 7-value
  `source: StructuralFloorSource` (`scene_entity`, `current_location`,
  `scene_faction`, `held_item`, `loose_item`, `active_thread`, `always`),
  tag render-aligned in `floorRowsOf` (leaving `buildStructuralFloor`
  untouched), validate `structural_floor` in `assertCaptureShape`, bump
  `CAPTURE_VERSION` by `+1` (updating `e2e/tests/retrieval-q4.spec.ts:130`),
  and group Selected tab into Recent buffer (scalar), Active+in-scene
  entities, Their factions, Current location, combined Held and loose
  items (`held`/`loose` tags), Active threads, and Always-injected
  (kind tags). Raised 2026-10-19 by the entity-state implementation;
  routed by its slice review; contract settled 2026-11-30.
- **M7.2 — Classifier status block, failure toasts, and bare
  `lastError`.** Settled 2026-12-01
  ([`2026-12-01-m7-small-settings-and-ux-rulings.md`](../explorations/2026-12-01-m7-small-settings-and-ux-rulings.md#7-classifier-status-block-failure-toasts-and-lasterror),
  [`classifier.md → Status block`](../memory/classifier.md#status-block)):
  render a distinct `Held` state (`isClassifierHeld`) on Story Settings
  → Memory → Classifier; append `"It runs again before your next turn."`
  to the `Failed` status line **only when** `owedWorkAtSend` would run
  a pass; drop the unconditional promise from both reader failure
  toasts (`Memory update failed.` and `Chapter close failed.`); and
  standardize `classifier_status.lastError` on **bare causes** across
  `onPreflightFailure`, `onPhaseException`, and `structuredCallFailure`
  (keeping `classifier: timeout after <ms>ms` in logs and system-entry
  `PipelineError.detail`). Raised 2026-10-23 by the pass failure policy
  slice review (close toast added 2026-11-01); settled 2026-12-01.
- **M7.2 — Build piggyback as the user's switch.** Designed 2026-11-17
  ([`piggyback.md → When piggyback fires`](../memory/piggyback.md#when-piggyback-fires),
  [`classifier.md → Piggyback record`](../memory/classifier.md#piggyback-record)):
  the story's `piggybackMode` alone decides, for any model, and stays off
  by default. Builds with the Classifier panel:
  - `resolvePiggybackFires` (`lib/pipeline/definitions/per-turn-piggyback.ts`)
    reads the setting alone, and its callers stop resolving the narrative
    model's capabilities for it; `taggedBlockReliable` leaves
    `providerCapabilitiesSchema`. The description of `piggybackFires`
    in `lib/prompts/templateContextMap.ts`, which pack authors read, and
    the comments in `generation-context.ts` and `per-turn.ts` (which names
    the old section) drop the flag;
  - the dev seed keeps its stories' `piggybackMode: 'on'` and drops the
    flag on `seed/narrative`; the mock server's README and checks stop
    naming it; the e2e harness's helper that clears the flag to force
    the fallback sets the story's `piggybackMode` to `'off'` instead;
  - `stateReport.blockCutOff`, written where `per-turn.ts` now only logs
    an in-block cut (`logCutOff … 'in-block'`);
  - the toggle, never disabled, with its trade-off hint, and the record
    under it: the newest 200 replies scanned, the last 20 tried turns
    by model, the five newest that fell back with an `entry #n` link
    through the reader's `jumpToEntry`;
  - App Settings' story-defaults toggle, never disabled, with the
    trade-off hint and no record.

  Whether a model's blocks hold as the context fills is play testing's
  question, with the record as its instrument
  ([`followups.md → Tuning and play testing`](../followups.md#tuning-and-play-testing)).

- **M7.1 — Reconcile's embeds have no timeout of their own.**
  Settled by the 2026-11-29 design
  ([`2026-11-29-timeout-hierarchy-and-reconcile-embed-timeout.md`](../explorations/2026-11-29-timeout-hierarchy-and-reconcile-embed-timeout.md),
  [`classifier.md → Disambiguation on new-character mentions`](../memory/classifier.md#disambiguation-on-new-character-mentions)).
  Embed timeouts stay code-owned (no new settings knob): `scoreDescriptions`
  (`lib/classifier/reconcile.ts`, shared by `periodic-classifier` and
  `per-turn-creates`) bounds each description-embed call with
  `RECONCILE_EMBED_TIMEOUT_MS = 30_000` (30 s), logs
  `classifier.description_embed_failed` on expiry without failing the
  pass or turn, and degrades to unscored; `periodic-classifier`'s
  sequential loop trips a pass-local circuit breaker on the first
  timeout so remaining candidates in the same pass skip straight to
  unscored. Retrieval and close 3e keep `EMBED_TIMEOUT_MS = 300_000`.
  Raised 2026-10-23 by the pass failure policy slice review; routed by
  the 2026-10-24 triage pass; narrowed to reconcile by Slice 5.9;
  contract settled 2026-11-29.
- **M7.1 — The pass's retry after a timeout can never run.**
  Settled by the 2026-11-29 design
  ([`2026-11-29-timeout-hierarchy-and-reconcile-embed-timeout.md`](../explorations/2026-11-29-timeout-hierarchy-and-reconcile-embed-timeout.md),
  [`generation-pipeline.md → Two retry tiers`](../generation-pipeline.md#two-retry-tiers-both-at-phase-level)).
  Profile/override `timeout` is strictly per-attempt; `generateStructured`
  and `generateToolStep` enforce `resolved.timeoutMs ?? ATTEMPT_TIMEOUT_DEFAULT_MS`
  (`300_000` ms, replacing `CALL_TIMEOUT_DEFAULT_MS = 600_000`) inside
  `callFn`, throw `ProviderTimeoutError(providerTimeoutDetail(...))`
  (with `classifyProviderError` propagating `detail`), and drop the
  duplicate outer call-level `boundedSignal` in `boundedStructuredCall`
  and `generateToolStep` so attempt-2 retries run uniformly while
  `streamText` keeps unset = no limit. Predates the 2026-10-24 triage
  pass; contract settled 2026-11-29.
- **M7.1 — A close's two profile switches.** `closeConversation` and
  `closeTools`
  ([`chapter-close.md → Conversations`](../memory/chapter-close.md#conversations)),
  with their `single` and `shared` drivers. M5 ran `split` and
  `separate` only; contract settled 2026-11-28
  ([exploration](../explorations/2026-11-28-close-conversation-tools.md)).
  Add both optional keys to `modelSettingsSchema` and tag them
  `'lore-mgmt'` in `FIELD_SLOTS` (`lib/ai/model-settings.ts`) so agent
  profiles and `lore-mgmt` story overrides carry them while narrative
  and other agent overrides do not
  ([`story-settings.md → An override row`](../ui/screens/story-settings/story-settings.md#an-override-row)).
  Wire the per-part 14-tool `offeredTools` union and `PartConversation`
  carrier through `chapter-close-agent.ts` and `run-task.ts` (Happenings
  and Awareness stay separate with their own tools; outside-task refusal
  lists the active task's tools and logs `memory.close_tool_outside_task`;
  carried-history overflows reset at `task-start` or `mid-task` with
  re-run `start` and re-seeded `readSet`, early stops / empty finishes /
  system-half divergence clear before the next task, and resets log
  `memory.close_conversation_reset`). Moved here at M5's promotion
  (2026-11-01).
- **M7.1 — The override form on Story Settings' Models tab.** Each
  override row mounts the
  [model settings form](../ui/patterns/model-settings.md), as
  [`story-settings.md → An override row`](../ui/screens/story-settings/story-settings.md#an-override-row)
  describes: open when the override was created in this session,
  collapsed to its summary otherwise, and opened at the slot's row by
  `Fix story override`. It shares the form with the profile editor, and
  the Slider primitive both need: `components/ui` has none (checked
  2026-11-17). The override's data, its copy at creation and the
  routing ship before it, as a followup
  ([`followups.md → UX`](../followups.md#ux)). Developer decision
  2026-11-17.
- **M7.1 — A close's capability surfaces.** The tool badge, the
  `lore-mgmt` warning and `Set window` on a close's entries, none of
  which has a settings surface in M5. Until this slice `Fix profile`
  lands on the Providers tab with `toolCalling` settable only by DB or
  catalog. Moved here at M5's promotion (2026-11-01).
- **M7.1 — The lore cap's setting.** Settled 2026-12-01
  ([`2026-12-01-m7-small-settings-and-ux-rulings.md`](../explorations/2026-12-01-m7-small-settings-and-ux-rulings.md#4-chapter-close-lore-cap-of-3-key-persistence-and-placement),
  [`chapter-close.md → 3a`](../memory/chapter-close.md#3a--lore-creation)):
  persist app-only `app_settings.close_lore_create_cap`
  (`closeLoreCreateCap`, integer `0..20`, `NOT NULL DEFAULT 3`),
  surfaced in App Settings → Memory under an **App-wide limits**
  subsection; snapshot at close start, skip `3a` when `0` and the
  branch has no lore rows (or omit `create_lore` while keeping
  `update_lore` when rows exist), and make `lore-tools.ts`'s refusal
  note and tool description dynamic. Raised 2026-11-01 by the M5
  promotion; settled 2026-12-01.
- **M7.2 — `Regenerate summary`.** Slice 5.7 renders it disabled. Wire
  the `chapter-summary-regen` pipeline and Timeline confirm/chrome
  contract
  ([`chapter-close.md → Regenerating a chapter summary`](../memory/chapter-close.md#regenerating-a-chapter-summary),
  [`chapter-timeline.md → Regenerate summary`](../ui/screens/chapter-timeline/chapter-timeline.md#regenerate-summary)).
  Designed 2026-11-28.
- **M7.2 — `Set lead character…` in the Actions menu.**
  [`actions-menu.md → Curated core`](../ui/patterns/actions-menu.md#curated-core)
  lists it and only the lead picker names it, so it lands with the
  picker. Raised 2026-11-01 by the M5 promotion.
- **M7.3 — `HTTP_CALLS_CAP` under a close.** Settled by the 2026-11-30
  design
  ([`2026-11-30-diagnostics-http-cap-and-close-capture.md`](../explorations/2026-11-30-diagnostics-http-cap-and-close-capture.md),
  [`observability.md → httpCallSink`](../observability.md#httpcallsink),
  [`observability.md → Memory ceiling`](../observability.md#memory-ceiling),
  [`diagnostics.md → Tab 3`](../ui/screens/diagnostics/diagnostics.md#tab-3--call-log)).
  Raise `HTTP_CALLS_CAP` from `200` to `500` (covering a 1-part close
  even at Slice 5.10's raised `CLOSE_TASK_STEP_BUDGET = 64`), replace
  the hard `residentActions` eviction lock (which deadlocked the buffer
  once ≤ 100 resident runs exceeded cap) with 3-tier eviction, enforce
  a retained-body byte ceiling (`50 MiB` desktop/web default; `20 MiB`
  native configured from `app/_layout.tsx` via
  `setHttpBodyByteCeiling`) that strips oldest bodies
  (`bodiesEvicted: true`) while keeping all 500 rows' metadata intact,
  track `lastEvictedTurnCallAt` on `diagnosticsStore` for exact Tab 2
  buffer-truth detection, and thread `ctx.actionId` through
  `composeRetrievalEmbedDeps` (`per-turn-retrieval.ts`,
  `close-happenings.ts`) into `embedViaProvider`. Moved here at M5's
  promotion (2026-11-01); contract settled 2026-11-30.
- **M7.3 — A close's turn capture has no anchor.** Settled by the
  2026-11-30 design
  ([`2026-11-30-diagnostics-http-cap-and-close-capture.md`](../explorations/2026-11-30-diagnostics-http-cap-and-close-capture.md),
  [`observability.md → turnCaptureSink`](../observability.md#turncapturesink),
  [`diagnostics.md → Tab 2`](../ui/screens/diagnostics/diagnostics.md#tab-2--per-turn-inspector)).
  Add `anchorMode?: 'head-entry' | 'produced-entry'` on `Pipeline`
  (default `'head-entry'`; `per-turn` declares `'produced-entry'`),
  have `orchestrator.ts`'s `beginRun` query the branch's head narrative
  entry (`opening | ai_reply`) fail-open when `isDiagnosticsEnabled()`
  for every `'head-entry'` run, add typed `TurnCaptureSummary` +
  `turnCaptureSink.recordSummary` (`chapter-close` with `chapterId`,
  `sequenceNumber`, `rerun`; `chapter-summary-regen`;
  `periodic-classifier`; `suggestion-refresh`; `translation-retry`)
  formatted in Tab 2 (`ch. 3`, `ch. 3 · re-run`, `closing…`, `#44–47`),
  populate `PhaseEvent.durationMs` in `runNode`, and emit concise
  failure reasons in `abortRun`'s `outcomeReason`. Moved here at M5's
  promotion (2026-11-01); contract settled 2026-11-30.
- **M7.5 — The probe's chapter pointer stays null after a close.**
  `chapter_id` is captured from the open-region tail
  (`per-turn-retrieval.ts:205-208`), where
  [`probe.md`](../memory/probe.md#what-gets-captured--light-mode-default)
  and Story Settings' "newest pointer (chapter + turn)" want a real
  chapter. Read the entry's current chapter instead. The null is read
  from the code, not run after a close. Moved here at M5's promotion (2026-11-01).
- **M7.3 — Change prose can show two sides that read identically.** Three
  cases.
  (1) _Term-list display._ `termListChange` in
  `lib/history/diff-prose.ts:273-281` shows each term through `cutTerm`
  (`:218-224`), which collapses whitespace and keeps a head of 40
  characters; free text gets a window cut around its first difference
  ([Long text](../ui/screens/world/world.md#long-text--change-prose)).
  A tail edit past the 40th character of a long agenda item renders as
  `Agenda: added "Seize control of the harbor district…"` followed by
  `removed "Seize control of the harbor district…"`, the same text
  twice. A respelling between NFD and NFC forms in a normalized list
  renders `Tags: respelled "Eldrá" as "Eldrá"`. Needs a design pass on
  how a term list shows two forms that collide once cut or collapsed.
  (2) _Exact-list write side._ The entity `state` term lists (`traits`,
  `drives`, `agenda`) match exactly
  (`lib/actions/entities/register.ts:401-407`, `termKeyOf` in
  `lib/actions/delta/term-list.ts:9-11`) and store terms with no
  whitespace or Unicode normalization, unlike `keywords` and `tags`,
  which key by `normalizeTerm`. `'brave  heart'` and `'brave heart'`, or
  NFD and NFC forms of one term, are distinct values, so a change
  between them reads `Traits: added "brave heart", removed "brave heart"`
  (the display collapses the spacing). Whether those lists should
  normalize on write, and what that does to existing rows and the delta
  history, is a write-side question, not only display.
  (3) _Namesake refs._ A row ref and a ref list's items (and a place's
  parent and a collision partner) compare by id but read by name
  (`rowRefChange` and `refListChange`,
  `lib/history/diff-prose.ts:332-343`), so two live rows sharing a name
  read alike: `Faction: Iron Pact → Iron Pact`, or
  `Carried: added Rope, removed Rope`. The World panel's keep-as-distinct
  resolution keeps both rows of a name
  ([Collision review](../ui/screens/world/world.md#collision-review-and-entity-merge)).
  The code follows canon literally, a row ref reading the row's name; it
  needs the same design pass as (1).
  Slice 6.7 shipped the prose as `world.md → Change prose` reads. Cases
  (1) and (2) found in Slice 6.7's final review (2026-11-23); developer
  ruled to ship canon-literal and route here. Case (3) found in
  Slice 6.7's slice review (2026-11-23).
  Case (2) is the write-side half of
  [Unicode case folding for names and terms](../parked.md#unicode-case-folding-for-names-and-terms)'s
  family. Also verified: a normalized list respelled by whitespace alone
  (`Tags: respelled "iron pact" as "iron pact"`) and free text changed
  only in its NFC form collide the same way. Routed from triage
  2026-11-26, the design pass going with the M7.3 change-prose work above.
- **M7.1 — Diagnostics settings show capture off in a dev build that
  forces it on.** The debug switch in
  `components/compounds/diagnostics-settings-panel.tsx:32` is disabled
  on the stored flag, while a dev build forces capture on
  (`lib/boot/bootstrap.ts:39-42`). So the panel reads capture off and
  debug disabled while capture runs, and turning debug on needs capture
  toggled first. Hit on desktop and the slot AVD in Slice 6.4's device
  passes (2026-11-24).
  Wider than filed, verified in code 2026-11-26: the Actions menu hides
  the Diagnostics Hub entry on the stored flag
  (`components/compounds/app-actions-menu.tsx`), probe captures gate on
  it too and skip the dev force-on (`per-turn-retrieval.ts`), and turning
  the master off in dev clears the buffers while capture keeps running.
  The tab and the hub entry should read the effective gate (stored flag
  or `__DEV__`), the master showing checked and locked in dev; whether
  the dev force-on also covers probe captures is the tab's call, and
  [`app-settings.md`](../ui/screens/app-settings/app-settings.md) says
  nothing of the force-on yet. Dev builds only. Routed from triage
  2026-11-26.

**Gates.** M6 (settings should reflect real branching + multi-
story behavior; diagnostics should inspect real branch-aware
flows).

**Scope: out.** Prompt-pack editor (parked post-v1);
user-authored themes (parked-until-signal); OS dark/light follow
(parked-until-signal).

---

### M8 — Translation + vault parent shell

**Goal.** Translation pipeline runs (per-turn
user-action-translation and display-translation per
[`architecture.md → Translation`](../architecture.md#user-action-translation-pre-narrative)).
Story settings exposes the translation controls. Vault parent
shell ships (calendars already shipped per
[`docs/ui/screens/vault/calendars/calendars.md`](../ui/screens/vault/calendars/calendars.md));
vault navigation surfaces from the story list.

**Why now.** Translation is critical-path for multilingual users
but additive for English-only users — fits well as a late v1
milestone. Vault parent shell is a small wrapping job around the
already-shipped calendar editor.

**Likely slices.**

- M8.1 — Translation pipeline: user-action-translation phase,
  display-translation lookup against the M1.5 substrate — the
  `translations` table, its CRUD arms, and the indexed store with
  its synchronous `getTranslation` selector all landed in the
  M1.5 content slice; the reactive subscription was explicitly
  deferred to M8 and lands in M8.2.
  `translation-retry` pipeline declaration (separate v1 pipeline
  kind with `hard-gate` concurrency per
  [`generation-pipeline.md → V1 declarations`](../generation-pipeline.md#v1-declarations))
  lands alongside.
  Slice-authoring note: two policies pick the run the pill names. The
  reader's pill and its Cancel (`cancelPillRun`) use `pillRunOf` in
  `components/reader/send-run.ts`: `findSendRun`, an allowlist of
  per-turn and Send's deferred pass, then the branch's pass or close
  (`selectMemoryRun`). World, Plot and Story Settings pick theirs by
  interruptibility and gate in `pillRun`
  (`components/story-settings/generation-run.ts`, private to that
  file), through `useStoryGenerationGate`, which returns the pill's run
  kind and a bound `cancelPillRun`. The reader uses `pillRun` too, for
  its gate tooltip: `selectStorySettingsGenerationRunKind` reads it
  across the story, not the branch, and feeds `generationGateReason`.
  The two agree for today's kinds, but `translation-retry` is
  hard-gate, non-interruptible and not a turn, so it would get a Cancel
  on World and Plot and none in the reader, while the reader's tooltip,
  through `pillRun`, still says to cancel it. This slice must export a
  branch-scoped `pillRun` and have the reader's pill, its Cancel and
  its gate tooltip all use it; `findSendRun` stays for the composer's
  Send and Cancel.
- M8.2 — Translation UI: the reactive `useTranslation`
  subscription over the M1.5 store (render reactivity was scoped
  out of the content slice to land with this display-translation
  reader), language picker in story settings,
  graceful degradation contract per
  [`architecture.md`](../architecture.md); miss-toast +
  sticky generation-status-pill surface for user-driven retry
  (invokes the `translation-retry` pipeline from M8.1).
- M8.3 — Vault parent shell: vault home navigation, vault entry
  point from story list, vault chrome. Vault calendar editor
  adds `displayFormat` preview-on-save plus a render-time
  fallback (raw integer + warning chip on template throw), and
  a "this story's origin needs re-confirmation" affordance
  when a tier add / remove invalidates an in-use
  `worldTimeOrigin`, per
  [`calendar-systems/spec.md → Adversarial check`](../calendar-systems/spec.md#adversarial-check).
- M8.4 — Translation-aware retrieval / classifier-on-translation
  edge cases per
  [`memory/edge-cases.md`](../memory/edge-cases.md).

**Parallel paths.** {M8.1} || {M8.2-bulk} || {M8.3} — M8.2's
reactive `useTranslation` subscription and language picker sit over
the M1.5 store and story settings, not the pipeline; only its
miss-toast and sticky retry pill (which invoke `translation-retry`)
wait on M8.1. M8.4 follows M8.1, parallel with M8.3.

Carried deferrals, routed out of [`triage.md`](./triage.md)
2026-08-18, verified against the code first. Resolve with the slice
each names.

- **M8.1 — `abortRun` reverse-replays every delta under a run's `actionId`,
  which would reverse a `suggestion-refresh` run's already-committed
  stage-1 emission.**
  [`reader-composer.md → Next-turn suggestions`](../ui/screens/reader-composer/reader-composer.md#next-turn-suggestions)'s
  "Re-roll cancel during translation stage" edge case states that on a
  translation-stage cancel "the stage-1 emission has already
  committed" — but `abortRun` (`lib/pipeline/runtime/orchestrator.ts`)
  doesn't distinguish committed-and-chained-forward deltas from
  in-flight ones; it reverses everything tagged with the run's
  `actionId`. Unobservable today because `suggestionTranslationPhase`
  (`lib/pipeline/definitions/suggestion-refresh.ts`) is a synchronous
  no-op — there's no window between stage 1 committing and stage 2
  finishing for a cancel to land in. Becomes real once the M8.1
  translation call replaces that no-op. Surfaced by M3.7a Task 7
  (2026-07-25).
- **M8.1 — Translation writers take no key lock, and several delete
  paths leave translations behind.** No `translations` key exists in
  `row-locks.ts`, and `LOCK_KEY` is null for all three translation
  actions (`lib/actions/delta/apply-delta-action.ts`), so once a writer
  exists, a translation written between a cascade's read of a row's
  translations and the cascade's commit would orphan, and could collide
  with `translations_natural_uniq` on undo. `createTranslation`'s
  live-target check (`missingRef` in
  `lib/actions/translations/register.ts`) has the mirror race: it reads
  the target, the write commits later, and a concurrent delete of the
  target could land between them. One per-branch `translations` key
  closes both, taken by the translation writers, by every delete of a
  translatable target (lore, thread, chapter and story-entry deletes
  take no key today; `register-happenings.ts` already notes translations
  aren't locked), and by `deltaLockKeys` for those tables. Cascade
  coverage is also incomplete: `deleteCharacterRelationship`, the
  single-POV upsert that deletes a pair once nulling its last view
  would leave both null, and `deleteStoryEntry` leave the rows'
  translations behind. A reversal's closure takes a removed row's
  translations, but a pair the planner deletes that the closure did not
  remove keeps them: a kept create whose user view was later cleared
  (`userKeptRows` in `lib/actions/delta/row-closure.ts` leaves the
  planner's still-non-null check to the planner), or an update's undo
  that leaves the pair no view. Latent until this slice ships the first
  writer, and maybe after: canon's translation writers run hard-gate,
  which blocks user deletes and reversals while they run, so check
  whether M8.1 adds a writer outside one. Surfaced by 4.2b planning
  (2026-09-28); the live-target race and the reversal half were raised
  in the reversal-integrity PR's review (2026-10-05) and merged here.
- **M8.1 — A rewritten field keeps its old translation.**
  [`architecture.md → display-translation`](../architecture.md#display-translation-post-narrative)
  translates entity names and state fields "as they're created or
  modified", but its
  [graceful degradation contract](../architecture.md#graceful-degradation-contract)
  looks up the existing row and skips the tuple when one is present, so
  a field rewritten after its first translation would keep the old one.
  The AI writer map added writers that rewrite translatable fields: a
  pass's rename (`name`, `renameEntity`) and a faction's standing
  (`state.standing`, `setFactionStanding`), and the per-turn writer's
  conditions (`state.condition`, `updateEntityCondition`), beside its
  earlier visual changes. This slice decides how a modified field's
  translation is replaced (invalidated by the write, or keyed on the
  source text, as suggestion chips are) and fixes the canon to match.
  No translation phase runs before this slice, so nothing is stale yet.
  Raised by the AI writer map's planning (2026-10-22).
- **M8.2 — A translation subscriber can read the old index after a
  hydrate or patch.** `translationsStore.hydrate` and `patch`
  (`lib/stores/translations/translations.ts`) call the factory's, whose
  `setState` notifies subscribers before `rebuildIndex()` runs, and the
  rebuild notifies nothing. A selector that calls `getTranslation` sees
  the new loaded branch with the old index: after a hydrate for another
  branch it can return the old branch's text, and a key only the new
  branch holds reads as a miss until the next change (probed with a
  jsdom hook test, 2026-11-23). Nothing calls `getTranslation` from a
  render today; this slice's reactive `useTranslation` is its first
  subscriber, so it builds the index before the notify, or derives it
  from the rows' identity. It predates Slice 6.2. Found by Slice 6.2's
  slice review (2026-11-23).
- **M8.3 — The wizard's era picker and its Finish-time flip are
  unbuilt.** [`wizard.md → Calendar swap inside wizard`](../ui/screens/wizard/wizard.md#calendar-swap-inside-wizard)
  promises an era selector when the picked calendar has eras, and Finish
  writes the chosen era's `branch_era_flips` row at `at_worldtime = 0`
  ([`→ What Finish does`](../ui/screens/wizard/wizard.md#what-finish-does--atomic-commit)).
  Today `step-calendar.tsx` renders an `EraStub` ("coming soon") and
  Finish writes no flip; unreachable while `earth-gregorian`, with
  `eras: null`, is the only calendar the wizard offers, which this slice
  changes. Routed 2026-10-24 by the triage pass.
- **M8.3 — `getCalendar` consults only code builtins, never the
  `vault_calendars` table.** The registry holds only
  `earth-gregorian`, so a story configured with a `vault_calendars`
  row falls through to the default: it renders Gregorian dates
  regardless of the calendar it was configured with, and because the
  write path gates on `getCalendar` rather than `resolveCalendar`, the
  world-time editor refuses to open at all. The seed pointed at the
  vault-only `cal_default` row until 2026-08-22, which blocked that
  editor on every seeded story; it now uses the builtin, so the
  registry-hit path is exercised and a user-authored calendar would be
  silently ignored only once the vault can hold one. Decide whether
  resolution is meant to be registry-only, DB-backed, or
  registry-with-DB-overlay. Raised 2026-08-15 by the
  Slice 3.8 Task 6 implementation. Extended by the Slice 3.12 split
  (2026-08-19): the fallback now backs a **write path**, not just
  rendering — the world-time edit form's tiers and inverse conversion
  come from the fallback calendar, so on a non-builtin id a user
  edits Minute/Second fields the story's calendar does not have and
  Gregorian-rollover seconds are written into `metadata.worldTime`,
  silently re-meaning if the real calendar ever resolves. Two facts
  for whoever picks it up: no shipped path produces a non-builtin id
  today (the wizard offers builtins only, and the seed now does too),
  and DB-backing is not a lookup change — the seeded `cal_default`
  definition does not match `calendarSystemSchema`, so the persisted shape has to be designed
  first, and every registry consumer is synchronous (two `useMemo`s
  and the wizard), so an async or store-backed registry ripples. The
  reader-versus-prompt disagreement half was fixed in
  [Slice 3.12a](./milestones/03-memory-floor/slices/12a-runtime-integrity.md):
  the context builder now resolves through `resolveCalendar`, so a
  non-builtin id describes the same fallback calendar to the model
  that the reader already shows. That makes this item's stakes
  concrete rather than hypothetical — the seeded story's prompt now
  carries a Gregorian calendar section for a 360-day calendar, and
  it starts describing the real one the moment the registry consults
  `vault_calendars`.
- **M8.3 — `import-dialog.stories.tsx` now imports the World and Plot import
  configs.** (2026-10-08) When M8.3 / M9.4 add more host stories, consider
  domain-owned `world-import.stories.tsx` / `plot-import.stories.tsx` next
  to the configs' tests instead of growing a compound's stories. Found in
  Slice 4.6 review. M8.3's vault calendars are the first likely new host;
  no canon rule bans a compound's stories importing domain configs, and
  this is the only compound story that does. Routed from triage
  2026-10-09.
- **M8.1 — A close's display translation.** Step 9 of
  [`chapter-close.md → Run order`](../memory/chapter-close.md#run-order)
  has no slot until the translation pipeline exists, and M5 ships none.
  M8.1 adds the step and M8.2 shows it. Moved here at M5's promotion (2026-11-01).
- **M8.1 — The close's round-trip snapshot leaves out translations.**
  `WORLD_TABLES` in `lib/pipeline/__tests__/close-round-trip.test.ts`
  compares no `translations`, though a thread's and a happening's are
  link rows their deletes carry in the undo payload and the merge cases
  delete both; the unlisted-table guard sees only tables with deltas, so
  a lost translation restore would pass. Not live while
  `createTranslation` has no caller outside tests. With the first
  translation writer: add `translations` to `WORLD_TABLES` and seed one
  on a merged thread and happening. Raised in 5.5b's review; routed from
  triage 2026-11-14, whose pass dropped the entry's vector-row half (a
  reversed row comes back stale and is embedded again by design).
- **M8.1 — `user-action-translation` recounts `content_tokens`.** It
  rewrites `content`, and M5 stores each entry's token count beside it
  ([Slice 5.1](./milestones/05-chapters-chapter-close/slices/01-token-measure.md)),
  so the chapter threshold would read the old text. Raised 2026-11-01
  by the M5 promotion.

**Gates.** M7 (settings surfaces translation toggles).

**Scope: out.** Outage-mode fallback (parked); translation-miss
persistence table (parked); user-controllable narrative language
(parked); translation wizard (parked); vault import/export at
vault level (parked).

---

### M9 — Storybook + per-surface visual polish + ship gate

**Goal.** Every shipped UI compound has a Storybook story; every
shipped screen has had its per-surface visual identity audit
(replace remaining "deferred to visual identity" notes with final
glyphs / spacing / accents). Full backup + export round-trips
work. v1 ships.

**Why now.** Storybook feature components were gated on visual
identity foundations landing; that gate is met as of 2026-05-01
per
[`ui/foundations/sessions.md`](../ui/foundations/sessions.md).
The per-surface VI audit can only happen once the surface exists.
Backup + export round-trip is the highest-value ship-blocker that
isn't a per-feature concern.

**Likely slices.**

- M9.1 — Storybook story-coverage CI gate (asserts every
  compound has a story). Stories themselves ship per-compound
  inside the milestone that introduces each compound; this slice
  catches gaps + lands the gate.
- M9.2 — Per-surface visual identity audit: each screen reviewed
  against shipped foundations (`ui/foundations/`); final glyph
  picks, spacing finalization, accent application, monochrome
  wireframe holes filled.
- M9.3 — Backup pipeline: `VACUUM INTO` snapshot + failsafe JSON
  dump + restore + App Settings Data tab wiring (including the
  key-leak `AlertDialog` moved here from M7.6). Asset trash-can sweep
  - orphan GC boot-time
    passes per
    [`data-model.md → Assets`](../data-model.md#assets-images--future-media)
    (prevents disk leaks from rolled-back / branch-deleted asset
    rows). First sub-design pass: backup / export packaging shape
    (JSON sidecar location, asset base64-inline vs sidecar) per
    [`parked.md → Backup / export packaging shape`](../parked.md#backup--export-packaging-shape).
    Slice-authoring note: when refcount-driven trashing lands (here
    or an M4 precursor), it must hook the **story-delete cascade
    path** — M2.4's `deleteStory` bulk-removes `entry_assets`
    junction rows without trashing the now-orphaned `assets`, and
    `stories.cover_asset_id` needs clearing on story delete — not
    just the standalone entry/branch delete arms, or deleting a
    story with attached assets or a cover leaks blobs (surfaced by
    Slice 2.4; no live impact before stories carry assets). The count
    spans every story, `entry_assets` rows and `cover_asset_id` both,
    since a story duplicate (M6.6) shares its source's assets: a delete
    that trashes on its own story's count alone would trash an image the
    copy still shows
    ([`data-model.md → Assets`](../data-model.md#assets-images--future-media)).
    The branch-delete arm is this slice's too: Slice 6.6's branch delete
    removes the branch's `entry_assets` rows and trashes nothing (the M6
    promotion, 2026-11-22: nothing writes `assets` yet, so nothing could
    leak before this lands).
- M9.4 — Per-story export `.avts` envelope; per-story import
  `.avts` (story list `[Import story…]` affordance routes through
  the `ImportDialog` compound, built in foundations and first
  wired at M4.6); cross-version
  resilience. Bulk-import embed batching with progress UI for
  `.avts` import and DB-migration paths per
  [`memory/retrieval.md → Compute lifecycle`](../memory/retrieval.md#compute-lifecycle)
  (naive 100k rows would take ~16 min). The envelope carries each
  chapter's `close_report`: M5 names the column in the export manifest
  and exports nothing.
- M9.5 — Cross-platform parity smoke (Linux desktop + Android),
  performance budget audit,
  accessibility audit
  ([`accessibility skill`](./conventions.md) checks).
- M9.6 — v1 ship: changelog, release notes, distribution
  packaging; **app icon + splash screen** replacing Expo
  placeholders (per
  [`tech-stack.md → Pre-launch polish`](../tech-stack.md)).

**Parallel paths.** {M9.1} || {M9.2} || {M9.3, M9.4} || {M9.5};
M9.6 gates on all. M9.3 → M9.4 stays sequenced: the packaging-shape
sub-design pass in M9.3 decides asset handling the `.avts` envelope
inherits.

**Slice-authoring notes.** M9.2 shards naturally per screen-group —
author it as 2–3 slices so the audit spreads across contributors
instead of serializing on one.

Carried deferrals, routed out of [`triage.md`](./triage.md)
(2026-08-18, 2026-09-13 and 2026-09-23), verified against the code first. Several
are a11y-contract rather than visual, so M9.2's audit has to widen
past glyphs and spacing to own them — or they need a slice of their
own.

- **M9.1 — The component inventory is missing about 70 shipped
  components.** `docs/ui/component-inventory.md` has no rows for
  `components/story-settings/` or `components/embedder/`, and a
  name-match sweep on 2026-09-23 found most of `reader/` (7 of 7),
  `wizard/` (23 of 23) and `story/` (6 of 7) absent too, plus four
  `plot/` pieces, about seven `compounds/`, two `shells/` and two `ui/`
  (`Banner`, `KeyboardInsetColumn`). Shipped rows are added by hand when
  a component ships, so these are the ones that skipped the step.
  Backfill in one pass, and consider an inventory-versus-filesystem
  check beside this milestone's story-coverage gate so the list stays
  whole. Raised 2026-09-14 by Slice 4.4; widened 2026-09-23.
- **M9.2 — `disabledReason` never reaches the accessibility tree on web.**
  `Button`, `SwitchRow`, `swap-dialog`'s `CandidateRow` and
  `ColorPicker` all pass the reason to `accessibilityHint`, which RN
  Web drops outright — probed in Chromium, a disabled `Button` carries
  no `title`, `aria-describedby` or `aria-label` of its own. The web
  tooltip works (the `ReasonTooltip` ancestor is reachable by
  hit-test from every point on the control, verified), but an ancestor
  `title` is not a dependable accessible-description source, so screen
  reader users get "dimmed and unavailable" with no reason. Button's
  own prop doc claims both channels; on web only the tooltip half is
  true. RN Web does forward `aria-describedby` (verified), so the fix
  is a visually-hidden reason node plus `useId` in the shared wrapper —
  modest, but it needs a hidden-text primitive the repo lacks and it
  changes a shared UI contract, so it wants a design pass rather than a
  drive-by. Cross-cutting: every `disabledReason` consumer, present and
  future. Predates M3.7b; surfaced by the M3.7b review (2026-08-01).
  On native the reason shows nowhere, `ReasonTooltip` being a no-op there,
  unless a host writes a visible line under the button, as `ReasonButton`
  does at eight call sites in six files; the same pass decides whether every disabled button shows one
  ([Slice 5.10 → Implementation notes](./milestones/05-chapters-chapter-close/slices/10-two-starts.md#implementation-notes)).
  The same pass owns focus: RN Web maps `disabled` to the native
  attribute, so a control that disables under focus drops it to
  `<body>` (`Button`'s `loading`, History's `Load more`;
  [lesson](./lessons-learned/rnweb-disabled-under-focus-blurs.md)). A
  focusable `aria-disabled` control without native `disabled` would
  keep focus and carry the reason, but contradicts
  [`color.md → Disabled`](../ui/foundations/color.md#disabled)
  ("disabled controls aren't focusable"), so it's a developer call.
  Widened from triage 2026-10-09. Run-locked text fields fare worse:
  World's and Plot's `Input` and `Textarea` fields
  (`components/world/detail/fields.tsx`, `awareness-editor.tsx:148`)
  and the Chapter Timeline card's take the gate reason only as a bare
  `accessibilityHint`, with no `ReasonTooltip`, so on web it reaches
  neither a tooltip nor the accessibility tree. Widened from triage
  2026-11-07, raised by Slice 5.7's doc review. Four more controls
  hand-roll a web `title` behind a conditional wrapper, which remounts
  the control as the reason appears, and give native no reason at all:
  the toolbar's search `Input` (`components/compounds/toolbar.tsx`),
  two in `components/compounds/calendar-picker.tsx` (the link-styled
  `Pressable` and the wrapper around its select), and the import
  dialog's clipboard `SourceButton`, which takes a reason but doesn't
  pass it to `Button`. The Actions menu's rows show the native line
  (`components/compounds/actions-menu-row.tsx`). Widened from triage
  2026-11-21. The Timeline's delete confirm and the reader's rollback
  confirm show no native line either, though the re-run confirm on the
  same flow does; about 26 plain `Button` sites with a reason render
  natively (counted 2026-11-22). Inside the reader's DOM component
  (`components/reader/reader-document.tsx`, `'use dom'`) Android runs
  RN Web, so the entry card's reasons reach neither a hint nor a line
  there, and `ReasonButton`, which draws its line only off web, can't
  help. Widened from triage 2026-11-22, raised by Slice 5.13's
  reviews.
- **M9.2 — Emoji stand in for icons across the app; sweep and replace.**
  User-facing chrome carries literal emoji and glyphs where the
  design system has an icon primitive — `✨` prefixes every AI-assist
  heading and several trigger labels, `⭐ Set as lead` and the
  `▼ More options` / `▼ Visual` disclosures are specced as glyphs in
  `wizard.md`, and arrows like `→` are baked into locale strings
  (`common:calendarPicker.manageInVault`, and entries across
  `settings`, `embedder`, `landing`, `reader`). Emoji render
  inconsistently across platforms and font stacks, cannot be themed
  or sized with the rest of the chrome, and land inside translatable
  strings where they are not translatable content. Sweep `components/`,
  `app/`, and `locales/` together: replace with `Icon`/`IconAction`
  where the glyph is decoration or an affordance, keep it only where
  it is genuinely textual. Canon in `wizard.md` specifies some of
  these as glyphs, so amending the doc is part of the work rather
  than a follow-on. Raised 2026-08-11.
- **M9.2 — `Select`'s dropdown trigger drops the current value from its
  accessible name once `label` is set.** `@rn-primitives/select`
  forces `role="button"` on the web trigger, overriding Radix's
  `combobox`, so the element carries no value semantic at all — the
  selected option reaches assistive tech only as the trigger's text
  content. Adding `aria-label` (the fix for triggers that renamed
  themselves on every pick) then suppresses that content: the month
  picker in `tier-tuple-input.tsx` announces "Month, button,
  collapsed" and never "January". Neither state is complete —
  before the label there was a value and no field identity, after it
  there is identity and no value. Reviewed and deliberately kept as
  identity-only: the value is one open away (Radix renders options
  with `role="option"` / `aria-selected` and focuses the selected one),
  while identity is unrecoverable because `FormRow` renders its label
  as plain `Text` with no `htmlFor` / `aria-labelledby`. The real fix
  is a `combobox` role on the trigger, where content is read as the
  value beside the label. Plausible-but-unverified path: the web build
  destructures `role: _role` out of the trigger's props and hardcodes
  `role='button'`, so a `patches/` one-liner deleting that destructure
  would let a caller-supplied `role="combobox"` through — nobody has
  applied or tested it. Applies to every `dropdown`-mode `Select` that
  carries a `label`. Raised 2026-08-13.
- **M9.2 — Select's radio groups don't follow the keyboard on web.**
  `components/ui/select.tsx` builds its segment and radio-row branches on
  `@rn-primitives/radio-group`, whose web side relies on Radix's roving
  focus. RN-Web drops the `data-radix-collection-item` attribute Radix
  finds its items by. Probed on the collision dialog's mode picker (a
  segment): the group is a stray tab stop and an arrow key moves focus
  without checking anything. The radio-row branch uses the same
  primitive and wasn't probed. 4.2c's collision dialog handles Space,
  the arrows and the single tab stop itself for its stacked radios.
  Found in 4.2c's slice review (2026-10-07). The mechanism was verified
  from library source on 2026-10-09: with the attribute gone, Radix's
  collection sorts every item at index -1 and falls back to insertion
  order, which re-shuffles on each render, so arrow targets come out in
  arbitrary order, and the root's roving `tabIndex` is the stray stop.
  The symptom is unreconciled: by that trace an arrow-driven focus still
  checks the radio (Radix's `onFocus` clicks it, and RN-Web's responder
  turns the click into `onPress`). Untested candidate fix:
  `dataSet={{ radixCollectionItem: '' }}` on each item, which RN-Web
  writes as the attribute; if it holds, the collision dialog's own
  roving focus can go. Every segment and radio-row `Select` is affected.
  Routed from triage 2026-10-09.
- **M9.2 — In-flow listboxes have no roving focus.** Two pickers render
  their options in the page rather than in an overlay with a search
  field: `ProviderInlinePicker`
  (`components/compounds/provider-model-picker.tsx`, the composer's
  `Under:`) and the close modal's end picker
  (`components/chapters/close-chapter-modal-view.tsx`). Every option is
  its own tab stop in both. The provider picker takes no arrow keys and
  ignores Space (RN-Web presses on Space only for `<button>` and
  `role="button"`); the end picker handles the arrows, Home, End and
  Space itself. `SearchableOverlayList` is no model for them: its search
  input keeps focus and points at rows through `aria-activedescendant`.
  The in-repo roving shape is `useChoiceKeys` in
  `components/compounds/collision-resolve-dialog.tsx` (one tab stop on
  the selection, arrows, Space), which the radio-group entry above also
  wants, so one roving-focus hook would serve all three. `docs/ui` has
  no keyboard rule for an in-flow listbox; the pass writes one. Routed
  from triage 2026-11-21, raised in 5.10's PR 2 review.
- **M9.2 — Focus-ring canon drift.** (2026-10-09)
  [`color.md → Focus`](../ui/foundations/color.md#focus) (lines 163-164) asks for a 2px
  ring with a 2px offset; none of the `focus-visible:ring-2` usages under
  `components/` has an offset (no `ring-offset` anywhere). `Region`,
  `EntityLink` and `StatusRow` in
  `components/world/overview/overview-parts.tsx` have no focus ring at
  all. Raised in 4.5b's review, 2026-10-09. Wider, verified the same day:
  27 `focus-visible:ring-2` sites, none offset; 7 more use shadcn's 3px
  half-alpha ring (switch, checkbox, select, step frame, picker field,
  input); 2 use `ring-inset`; and `ListRow`, which canon names, has no
  focus style. The three overview parts carry no `outline-none`, so they
  likely show the browser's default outline: off-token rather than absent
  (not checked in a browser). The design call: keep the outset offset,
  which a scroll or `overflow-hidden` container clips (probably why
  `ring-inset` exists), or amend canon to an un-offset ring, then unify
  the 3px variants. Routed from triage 2026-10-09.
- **M9.2 — `ImporterMenu` is a Popover on phone.** (2026-09-11)
  [`world.md → Mobile expression`](../ui/screens/world/world.md#mobile-expression)
  wants a short Sheet on phone but it's a Popover at every size. The
  surface binding it cites has no `ImporterMenu` row, so that sentence
  is the only canon. Slice 4.6 was to re-plumb the menu to host
  `ImportDialog`; a Sheet there makes it the third caller of the phone
  wrap, which is the extraction trigger in
  [the parked tier-wrap entry](../parked.md#duplicated-desktop-popover--phone-sheet-tier-wrap).
  The controlled-open seam drives the trigger ref, so a Sheet needs it
  re-plumbed. Moved from Slice 4.6's Open questions (2026-10-07): 4.6
  did not touch `components/compounds/importer-menu.tsx`. Verified
  2026-10-09: the third-caller claim doesn't hold, since `OverflowMenu`
  already splits Popover and Sheet by tier with its trigger inside the
  Sheet's root and no wrapping View, so the parked trigger isn't
  reached; model the Sheet on `OverflowMenu`. `From JSON file…` opens
  `ImportDialog` in the same press, the native Dialog-under-Sheet case
  in M9.5 above, so this lands after that fix. Decided 2026-10-09
  (developer): build the Sheet per canon, in the World / Plot shard,
  with the shared row below. Routed from triage 2026-10-09.
- **M9.2 — Three hand-copied menu-item rows.** (2026-09-22)
  `ImporterMenuItem` (`components/compounds/importer-menu.tsx`),
  `OverflowMenu`'s `MenuItem` (`components/compounds/overflow-menu.tsx`),
  and the cast-list inline row (`components/wizard/cast-list.tsx`) each
  reimplement the same pressable-row shape. Their disabled naming was
  aligned to `label, reason` on 2026-09-23, but the shapes still
  differ: only the first two have a disabled state. `StoryCard`'s own
  row, a fourth, went when its `⋯` moved onto `OverflowMenu`
  (2026-11-26). Extracting one shared
  `MenuItem` belongs with the `ImporterMenu` Sheet above. The rows' role
  stays with
  [Nested dialog roles in Popover](../parked.md#nested-dialog-roles-in-popover).
  Moved from Slice 4.6's Open questions (2026-10-07). More drift,
  verified 2026-10-09: only `ImporterMenuItem` has the pointer-events
  disabled guard, only `OverflowMenu`'s row shows its reason inline on
  native (`ReasonTooltip` does nothing there), and destructive styling
  and `description` each live in one row. So on an Android phone a
  disabled World or Plot `[+]` row shows no reason. Routed from triage
  2026-10-09.
- **M9.2 — Two save-confirm dialogs repeat one shell.** `RowConfirmDialog`
  (`components/compounds/row-save-session-chrome.tsx`) and Story
  Settings' `DefinitionalChangeDialog`
  (`components/story-settings/definitional-change-dialog.tsx`) build
  the same AlertDialog: a dismiss that cancels unless the write is
  running, Cancel disabled while saving, a plain confirm button rather
  than `AlertDialogAction` so it doesn't also fire a cancel, and the
  bullets inside the description so screen readers announce them. A
  compound in `components/compounds/` taking the title, lines, items
  as `ReactNode`, confirm label, `saving` and `onAnswer` would serve
  both; it simplifies anything only once Story Settings adopts it.
  `delete-confirm-dialog.tsx` shares only the bullet rendering. Raised
  2026-10-15 by the retired and disabled places slice review's
  simplifier pass. Routed from triage 2026-10-25.
- **M9.2 — Five dialogs write out the same inline status and alert lines.**
  The blocked or refused line (`role="status"`) and the failed line
  (`role="alert"`, `accessibilityLiveRegion="assertive"`, `text-danger`)
  repeat in `branch-delete-confirm.tsx`, `duplicate-story-dialog.tsx`,
  `branch-create-modal.tsx`, `scene-edit-form.tsx` and
  `world-time-edit-form.tsx`. A shared compound in
  `components/compounds/` would keep their roles and live regions in
  step; it touches files outside any one slice. Found by Slice 6.6's
  slice review (2026-11-26).
  Narrower than filed, verified on routing: only `branch-delete-confirm`
  and `duplicate-story-dialog` match. `branch-create-modal` puts its
  blocked line and its failed line in one assertive `role="alert"`, the
  blocked one muted, where the other two give a blocked reason
  `role="status"`; that disagreement needs a call before a compound
  can serve all three. `scene-edit-form` and `world-time-edit-form` are
  inline forms with alert lines only, at `xs`. Routed from triage
  2026-11-26.
- **M9.2 — `PlacementPicker` copies `EntityPicker`'s row markup.**
  `PlacementPicker` (`components/world/detail/placement-field.tsx`)
  copies `EntityPicker`'s row markup; sharing it means exporting a row
  component from `components/compounds/entity-picker.tsx`. Raised
  2026-10-24 by the AI writer map's slice review. Routed from triage
  2026-10-25.
- **M9.2 — Link-style buttons disagree on focus ring and tap floor.**
  `TextToggle` (`components/compounds/entry-card-system.tsx`) and the
  cut-off notice's fix link in `entry-card.tsx` share a link-button
  shape: a named group, the web cursor and outline reset, a focus ring
  on the inner text, and phone tap padding cancelled by margins. Five
  more sites look like links and differ:
  `components/ui/banner.tsx`, `overview-parts.tsx`,
  `collision-list-row.tsx`, `peek-head.tsx` and
  `embedder-download-dialog.tsx`, with the ring on the text, on the
  `Pressable` or absent, and the tap floor by padding, `min-h-touch`,
  `hitSlop` or nothing. Extracting a primitive would normalise
  behaviour rather than dedupe, so it wants a call on one variant or
  two.

- **M9.2 — The web Dialog and AlertDialog never animate their close.**
  Both primitives carry `animate-fade-in` and nothing on exit, while
  [`motion.md`](../ui/foundations/motion.md) gives modal open-close
  `--duration-slow`; a modal vanishes in one frame on web at every
  close. A host that unmounts its dialog when it closes (the review
  window) would also need to stay mounted through the exit. Read, not
  run. Raised in the 2026-11-14 triage pass.

- **M9.2 — `ListRow`'s `aria-label` hides its channel content.** The
  row's `aria-label` replaces its child content, so status, lead and
  in-scene never reach screen readers. Only part of that is the label:
  the lead and status tags are text it hides, but in-scene and
  recently-classified are text-less visuals (an `aria-hidden` stripe
  and a tint), so dropping the label would not surface them. They need
  the hidden-text primitive the `disabledReason` entry above is
  missing. Dropping the label also breaks the E2E row locators, which
  match it as the exact accessible name. `ListRow` is pan-domain and
  canon never says what a row announces, so this wants a
  shared-contract design pass. Raised 2026-09-11 by Slice 4.1. Plot's
  rows add the same two classes: the when-marker and a thread's status
  and category are text `Tag`s the label hides, and a happening's ⊙
  common-knowledge glyph is text-less, so it joins in-scene and
  recently-classified in needing the hidden-text primitive. The row's
  `description` line (a happening's category, a lore excerpt) is not
  hidden: it rides beside the name as the row's description, through
  `describedBy` (`components/ui/accessible-description.ts`). Widened
  2026-09-22 by Slice 4.3. A selected row says nothing either:
  `aria-selected` on the row's `role="button"` is invalid ARIA on web
  (`components/compounds/list-row.tsx`, and the phone rail's categories
  in `components/reader/rail/rail-sheet-categories.tsx`), while native maps
  it to `accessibilityState.selected`. RN Web forwards `aria-current` and
  `aria-pressed`; `Chip` already uses the latter. The ⊙ glyph has had a
  label since 4.5b (`plot:commonKnowledgeMarker`, used by the peek), ready
  for the hidden-text primitive. Widened from triage 2026-10-09.
- **M9.4 — A failed desktop save of an `.avts` file goes unreported.**
  On desktop and web, `saveAvtsFile` (`lib/avts/save-file.ts`) hands
  the file over as an anchor download and resolves at the hand-off.
  Electron then shows its own Save dialog, and `electron/` has no
  `will-download` listener, so a download interrupted after that dialog
  (an unwritable folder, a full disk) reaches neither a toast nor
  `app.row_export_failed`. The story export reuses this path with much
  larger files. Fix: a main-process `will-download` watcher reports an
  interrupted download to the renderer over a new `native:` channel,
  and the renderer toasts and logs `app.row_export_failed`; the
  renderer download and the E2E's own `will-download` capture keep
  working. Cost: main, preload and both bridge-type copies, plus one
  renderer listener. Not verified: whether Electron shows any UI of its
  own for an interrupted download. Raised by Slice 4.6's review
  (2026-10-08); the developer accepted the gap until this slice.
- **M9.4 — Importing a story that is still on the machine collides on
  `branches.id`.**
  [`data-model.md → Backup & export format`](../data-model.md#backup--export-format)
  imports story-internal ids verbatim, `branch_id` included, but
  `branches.id` is a single-column primary key across every story
  (`lib/db/stories/stories.table.ts:39`). Re-importing your own export
  while the original exists, or receiving a shared story back, fails on
  that key. Import has to mint fresh story and branch ids and remap
  `branch_id` and `parent_branch_id`, the rule story duplicate takes
  (M6); row ids can stay verbatim under the composite keys. Not
  verified: whether `stories.id` is meant to import verbatim too, which
  canon doesn't say. Raised by the M6 readiness check (2026-11-21).
- **M9.5 — No navigation landmark anywhere.** No `navigation` landmark
  role exists in the app. Breadcrumb is the natural first one, but
  World renders two (the top-bar title and the sub-header), so a role
  on the primitive gives two identically named landmarks: each
  instance needs its own name, or only one takes the role. RN spells
  it `role="navigation"`, which renders a `<nav>` on web and does
  nothing on Android.
  [`mobile/platform.md → Accessibility`](../ui/foundations/mobile/platform.md#accessibility)
  already leaves landmark structure to the per-screen passes. Raised
  2026-09-11 by Slice 4.1.
- **M9.5 — Titles outside Story Settings aren't headings, and no rule
  sets their level.** Story Settings' panel and section titles became
  `Heading` level 3 on 2026-09-23 — a stand-in level, since the screen
  title above them is not a heading either. Elsewhere titles are plain
  `Text`: the screen titles in `app/settings/index.tsx`, `app/index.tsx`
  and `app/diagnostics/index.tsx`, `EmbedderDefaultCard`, `StoryList`,
  `SuggestionStrip`, `SettingsRecoveryScreen`, `WorldDetailPlaceholder`,
  and the Story Settings shell's rail group headers.
  [`mobile/platform.md → Accessibility`](../ui/foundations/mobile/platform.md#accessibility)
  says headings get the `header` role but no doc says which level a
  screen, panel or section title takes; settle that with the landmark
  entry above, then sweep. Raised 2026-09-14 for Story Settings;
  widened 2026-09-23.
- **M9.5 — Dialog titles aren't headings, and a dialog with no
  description warns.** `components/ui/dialog.tsx`'s `DialogTitle` has no
  heading semantics on web: rn-primitives renders `Title` as `Text`
  through `asChild`, and `AlertDialogTitle` is the same; `ReviewWindow`
  works around it locally. Settle the level with
  [Titles outside Story Settings](#m9--storybook--per-surface-visual-polish--ship-gate)
  above. Separately, a `DialogContent` with no `DialogDescription` raises
  Radix's "Missing `Description`" warning, ungated by `NODE_ENV`: the
  review window, the import and embedder-download dialogs, and the
  world-time and scene dialogs in `entry-card`, all above phone width
  (the review window's phone Sheet holds no Radix). The close modal
  renders its description only once its start query has loaded
  (`close-chapter-modal-view.tsx`), and Radix checks once at mount, so
  a cold open likely warns too (inferred, not run). Radix's opt-out,
  `aria-describedby={undefined}` on its Content, can't be reached:
  rn-primitives' web `Content` hands Radix's element only its focus and
  dismiss props. The choice is a real description per dialog or a
  hidden empty one. Raised in 5.11's review; routed from triage
  2026-11-14, whose pass fixed the same entry's raw × label. New
  instance (2026-11-26): the story list's Duplicate dialog
  (`components/story/duplicate-story-dialog.tsx`) warns on every open.
- **M9.5 — A removable `Tag`'s × likely misses the phone tap floor on
  Android.** [`chips.md → Tag`](../ui/patterns/chips.md#tag--pill-labeled-content)
  promises the × its own 44 px target. It is a 20 px circle with
  `hitSlop={8}`, 36 px on paper, and its parent is the bordered pill
  (about 22 px tall); React Native never lets slop reach past the
  parent's bounds, so on Android the target is probably the pill's
  height. Needs a device check first. If the clip is real, the call is
  taller removable Tags on phone (the wizard's cast and lore tag
  fields) or a lower promise in chips.md. Pressable pill bodies took
  `IconAction`'s visible + 2 × slop rule in the same pass, equally
  unverified on a device. Raised 2026-09-11 by Slice 4.1; split
  2026-09-13. Every other slop consumer shares the question —
  `Stepper`'s − / + and `ScreenShell`'s Back and Actions are
  `IconAction`s, and interactive `Chip` took 4 px a side on
  2026-09-23 — so check them in the same device pass. React Native
  0.83's Fabric unions a child's slop into an overflow-visible
  parent's `overflowInset`, which suggests the clip may not happen;
  if the device agrees, the "never lets slop reach past the parent"
  claim here and in `chips.md → Tag` is wrong.
- **M9.5 — `IconAction`s in the reader document sit under the phone
  tap floor.** `IconAction` reaches 44 px through `hitSlop`, which
  RN-Web drops outright, so inside the reader document (Electron, and
  the Android WebView) an `EntryCard` icon button is only its visible
  box: about 22 px at compact density, measured in Storybook. That
  covers the action cluster's edit, regenerate, branch and delete
  buttons and a system entry's two copy buttons. No device check is
  needed, unlike the `Tag` item above. The card's text buttons
  (`Show all`, `Details`, the cut-off notice's fix) already pad to the
  floor on phone with margins that cancel the padding. Raised
  2026-10-27 by the held-text slice review.
- **M9.5 — `ListRow` and `Button` `sm` sit under the phone tap floor.**
  [`touch.md → Touch-target floor on phone`](../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)
  pins a 44 px `min-height` on "any tappable list row", but
  `components/compounds/list-row.tsx` sets only `py-row-y-md` — no
  phone floor, where `OverflowMenu`, the cast list and `Select`'s
  phone rows each add `min-h-control-lg` on phone. `Button` `sm` is
  `h-control-sm`, 40 px at `regular`, with no slop. Measure a
  single-line World and Plot row on a phone before choosing a fix.
  Raised 2026-09-19 by Slice 4.4; split 2026-09-23.
  The same family, routed from triage 2026-11-26: **`Input` has no 44 px
  phone floor at `size="sm"`.** [`touch.md → Touch-target floor on phone`](../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)
  floors phone form inputs at 44 px, through `--control-h-md` and a
  defensive floor at the input wrapper; `components/ui/input.tsx` maps
  `sm` to `h-control-sm`, under 44 px at the compact and regular
  densities, with no floor. The branch rename input was its only
  production `size="sm"` use and now sets its own 44 px floor on phone.
  Pre-existing substrate. Found in Slice 6.4's reviews (2026-11-24).
  Verified on routing: the defensive floor touch.md promises at the input
  wrapper doesn't exist at any size, so `md` and TagInput drop to 40 px
  under a compact density override, reachable once M7.1's density toggle
  lands; and `Select`'s `sm` and `xs` triggers sit under the floor on
  phone today (World and Plot category selects, the composer's mode
  select, the detail tabs, the rail category select, the toolbar sort at
  36 px).
- **M9.5 — `FormRow`'s error line is announced to no one.**
  `components/compounds/form-row.tsx` renders a validation error as
  plain `text-xs text-danger` text below the control: no live region, and
  no `aria-describedby` or `aria-invalid` tying it to the control, so a
  screen reader meets it only by reading on. Canon's forms pattern says
  nothing either way. Whether each error is announced, tied to its
  control, or both, is the audit's call. Read from the code; raised by
  the 2026-11-26 triage pass.
- **M9.5 — A phone Sheet opened over the reader's inline editor lands
  under its keyboard.** Canon says a sheet opened over an open keyboard
  dismisses it first
  ([`overlays.md`](../ui/patterns/overlays.md#sheet--keyboard-handling)),
  and `components/ui/sheet.tsx:390-399` does so through
  `dismissKeyboard()` before `present()`. On the slot AVD (Android 16),
  with an entry's inline editor holding the keyboard, tapping the
  branch chip opened the navigator Sheet under it: its rows sat under
  the keyboard and a tap landed on a key, until Back hid it. With the
  composer's keyboard up the same tap dismissed it as canon says.
  Inferred, not probed: the dismiss doesn't reach the input method of
  the reader's WebView document, so any phone Sheet opened from the
  reader during an inline edit (the chapter chip's too) would do the
  same. Found in Slice 6.4's device pass (2026-11-24).
  The mechanism, verified in code on routing: `dismissKeyboard`
  (`lib/keyboard/dismiss.ts`) calls react-native-keyboard-controller's
  `KeyboardController.dismiss()`, which acts only on the last focused
  native `EditText`; a WebView never sets it, so the call is a no-op and
  the sheet presents after the 400 ms deadline, over the keyboard (a tap
  on a key types into the open draft). A likely fix blurs the DOM editor
  first: a `blurEditor` on `ReaderDocumentRef`, registered as a keyboard
  releaser that `dismissKeyboard` calls. That the DOM blur hides the IME
  is inferred, so it needs the slot AVD. Routed from triage 2026-11-26,
  since only a device can check a fix.
- **M9.5 — Native initial-scroll-to-value has three residual gaps.**
  `SearchableOverlayList` (`components/ui/searchable-overlay-list.tsx`)
  holds its scroll-to-selection anchor until the user drags the list or
  types, as
  [its pattern doc](../ui/patterns/searchable-overlay-list.md) says. A
  wheel or trackpad scroll (DeX, ChromeOS) or a TalkBack scroll action
  never fires `onScrollBeginDrag` — React Native's `ReactScrollView`
  scrolls those without it — so the anchor survives and snaps the list
  back at the next viewport-height change, a keyboard show / hide or a
  resize. A close-then-reopen inside gorhom's dismiss animation carries
  the old anchor over only when the value was cleared or moved to an
  unlisted id in that window; otherwise the next open overwrites it.
  (That window may be gone: since 2026-11-22 the Sheet holds a reopen
  until the earlier dismiss has ended. Unchecked; noted by the
  2026-11-26 triage pass.) On
  a phone sheet with sticky section headers (`ProviderModelPicker`
  only), the target lands one header height, about 24 px, below centre:
  `VirtualizedSectionList` adds the header's height to `viewOffset`.
  Each fix is 5–15 lines; no Storybook play (web) or desktop E2E can
  reach them, so they want a device pass. Raised 2026-09-22 by Slice
  4.3; corrected 2026-09-23.
- **M9.5 — Native tablet pickers' popovers render screen-wide, not under
  their field.** Seen on `EntityPicker` at tablet tier (`wm density 200`
  on the phone AVD): the popover starts at x=0 and covers the list pane.
  Anchoring is not the cause — the rn-primitives native `Portal` renders
  nothing until the trigger is measured. The likely cause is width:
  native `matchTriggerWidth` sets only `minWidth`, so the auto-width
  content grows to its `w-full` rows and search input, which resolve
  against the window, and rn-primitives then clamps `left` to 0. If so,
  every `matchTriggerWidth` consumer shows it on native tablet
  (`EntityPicker`, `EntryRefPicker`, `ProviderModelPicker`,
  `CalendarPicker`) while fixed-width menus (`ActionsMenu`,
  `PresetBrowser`) don't; comparing the two on the AVD settles it. The
  fix is likely a `width` equal to the measured trigger floored as on
  web, about three lines. Cosmetic: the phone Sheet and desktop are
  correct. Raised 2026-09-22 by Slice 4.3; reframed 2026-09-23.
- **M9.5 — A bottom `Sheet` closed while it is still presenting can
  stay mounted.** Probed in the Storybook browser runner on 2026-09-23.
  After a normal close the primitive's content leaves the DOM about
  690 ms later, when gorhom's dismiss animation ends. (A close sent
  before gorhom finished presenting was dropped, and one sent before it
  mounted blocked the next open; since 2026-10-09 the primitive holds
  such a close until the sheet settles, and since 2026-11-22 a reopen
  sent while it dismisses waits for the exit.) But
  `OverflowMenu`'s phone sheet kept its rows mounted and on screen for
  3 s after both an item pick and a disable-close, three runs of three,
  while its trigger reported `aria-expanded="false"`. `sheet.tsx`
  defers `present()` a tick and calls `dismiss()` only once it has
  presented, so a `dismiss()` landing mid-present-animation is the
  likely gap; plays assert dismissal through the trigger's
  `aria-expanded` meanwhile. Check a narrow Electron window and Android
  first — a menu sheet left on screen after picking an item would be
  user-visible. Raised 2026-09-22 by Slice 4.3; probed 2026-09-23.
- **M9.5 — Native tablet pickers render every row unvirtualized.**
  `SearchableOverlayList` sends its dialog shape to the inline native
  list off phone (`RowList variant={isPhone ? 'sheet' : 'inline'}`), a
  plain gesture-handler `ScrollView`. On an Android tablet or an
  unfolded Fold, `EntryRefPicker` then mounts every entry on the branch,
  `ProviderModelPicker` every model of every catalog (hundreds on
  OpenRouter) and loses its sticky provider headers, and `EntityPicker`
  every entity — on each open. The popover is portaled to the root
  `PortalHost`, so the nesting reason that keeps the inline combobox off
  `SectionList` doesn't hold, and
  [the pattern's implementation notes](../ui/patterns/searchable-overlay-list.md#implementation-notes)
  expect `SectionList` there. Porting it means porting the
  initial-scroll anchor too, roughly 40–80 lines. Not measured: profile
  an open on a mid-range tablet first. Raised 2026-09-22 by Slice 4.3;
  widened 2026-09-23.
- **M9.5 — The retrieval pass has never been measured on mobile.** Every
  figure in
  [`retrieval.md → Per-turn cost budget`](../memory/retrieval.md#per-turn-cost-budget)
  is desktop. The only mobile evidence is the PoC's per-query KNN
  numbers, which predate the shipped pass — that PoC issued three KNN
  queries against one family, where the pass issues fifteen across five
  plus a by-id vector fetch. The ranker has never run on-device at all,
  and `retrieval.md`'s own PoC section puts a 384-dim Hermes dot at
  ~24-30 µs, which would make MMR's 19,900 dots ~500 ms per type if it
  holds. That is not turn-dominating against a narrative call measured
  in tens of seconds, but it is unknown rather than small, and it
  cannot be settled from a desktop runner. `bench/retrieval-cost.test.ts`
  is the harness to port. Owner is whoever does Android bring-up;
  desktop is v1 prod alongside it. Re-derived from the M3.4 MMR entry
  (2026-08-08), whose desktop half is now canon.

- **M9.5 — Reversal selection decodes every delete payload.**
  `loadHeldRows` in `lib/actions/delta/held-rows.ts` filters on
  `op = 'delete'` and JSON-decodes every delete payload each time a
  reversal set is selected: every CTRL-Z, redo, prose edit, rollback
  and its preview, abort and boot recovery. The only `deltas` indexes
  are `(branch_id, log_position)` and
  `(branch_id, target_id, log_position)` (`lib/db/system/system.table.ts`,
  migration `0001_striped_prism.sql`), and the log grows every turn
  (awareness bumps add update deltas). Not measured. A fix is a partial
  `(branch_id, log_position) WHERE op = 'delete'` index, measured on
  `pnpm bench:undo`. The reads by `action_id` (an abort's and boot
  recovery's group, CTRL-Z's head group, a re-run's journal group) scan
  without an index too, but cost 1.7 ms at 60k deltas on that bench
  (2026-11-22), and `deltas` takes no `action_id` index: settled by the
  2026-11-07 triage pass and again at Slice 5.13's planning. That pass
  also cut CTRL-Z's whole-log read, 187 ms at 60k, to its head group.
  Raised in the reversal-integrity PR's review (2026-10-05).
- **M9.5 — SQLite never gathers table statistics.** Nothing runs `ANALYZE` or
  `PRAGMA optimize` (`lib/db`, `electron/`), so the planner picks
  indexes without statistics. Measured while planning 4.2c's History
  link-row union: on a 30k-delta branch (node:sqlite, desktop) a
  History chunk takes about 9 ms because the union's OR keeps SQLite off
  `deltas_chain_idx`, and about 2 ms after `ANALYZE`. That's accepted
  for 4.2c. Running `PRAGMA optimize` at boot or on close is
  cross-cutting (desktop main process and the mobile expo-sqlite
  connection), so it's routed here rather than into the slice. Revisit
  if History or another log-shaped query feels slow on a long story,
  Android first. Found during 4.2c planning (2026-10-06). Once the
  History tab reused its link-end scan (#581), this is most of what is
  left: on a 30k-delta branch whose tab row has only old deltas, a
  first chunk or search keystroke still takes about 9 ms while the
  next chunk takes under 1 ms (`pnpm bench:history`). Re-measured
  2026-10-09 (Node 24.14, SQLite 3.51.2): first chunk 7.5–9.7 ms, search
  8.1–8.9 ms, next chunk under 1 ms. Plain `PRAGMA optimize` doesn't
  deliver the gain: its approximate statistics underestimate how many
  rows share a branch on `deltas_chain_idx`, and the chunk stays at
  8.5 ms. `PRAGMA optimize=0x10002` or a full `ANALYZE` brings it to
  about 1.2 ms, on a single-branch fixture. Two queries are written
  around the missing statistics (`lib/history/link-ends.ts`,
  `lib/retrieval/source-rows.ts`) and need their plans re-checked once
  statistics exist. Measure on one bench with the reversal-selection
  entry above, whose index migration shifts the same `deltas` plans.
  Routed from triage 2026-10-09.
- **M9.5 — The unfinished-run reads scan `pipeline_runs` whole.** The table
  has no index on `branch_id` (`lib/db/system/system.table.ts`), and
  nothing prunes finished rows short of a story delete, so it grows with
  every turn. `readUnfinishedRuns` (`lib/actions/delta/unfinished-runs.ts`)
  scans it per branch, the duplicate's check runs it twice per copied
  branch, and the duplicate's in-batch guard scans it once more. On a
  synthetic table the scan took 0.24 ms at 10k rows and 3.8 ms at 100k,
  so it passes 1 ms around 25–30k rows. A partial index on
  `pipeline_runs(branch_id) WHERE finished_at IS NULL` would make each
  read an index probe; it's a schema change, so it waits for an owner.
  Found during Slice 6.6.
  Re-measured with `pnpm bench:scan` (2026-11-27): 0.35 / 1.18 / 2.33 ms
  at 10k / 50k / 100k rows as shipped, 0.05–0.09 ms with that partial
  index, on a branch holding 1 / 3 / 5 unfinished runs. The duplicate's
  check reads once per branch, not twice; and the re-run journal's update
  by `action_id` (`lib/actions/delta/rerun-journal.ts`) is another
  whole-table scan the index doesn't help. Routed from triage 2026-11-26.
- **M9.5 — A vec0 read outside KNN scans the whole table.**
  `vectorsByIdQuery` (`lib/db/embeddings/knn.ts`) and the vector
  deletes (`deleteVecOps`, `deleteVecIdsOps`, `deleteBranchVecOps` in
  `lib/db/embeddings/ops.ts`) filter on `branch_id`, `model_id` and `id`;
  vec0 pushes none of them down outside a KNN match, so each scans every
  row at that dimension, every story's and every fork's copy. With the
  read branch held at 3,000 rows, 100 ids take 8.8 / 27.5 / 100.3 ms over
  3k / 15k / 60k rows, while one `pk =` read takes 0.01 ms
  (`pnpm bench:scan`, 2026-11-26). A read by `pk` would need every row in
  today's `pk` shape: rows from before the model joined it hold
  `branchId:id`. Forks add to the cost as well as the disk
  ([vec0 copy-on-fork storage](../parked.md#vec0-copy-on-fork-storage-optimization)).
  Raised by the 2026-11-26 triage pass.
- **M9.5 — `useRailData` runs in the uncompiled reader route.** The route
  re-renders on lore, thread, happening and chapter writes. Unmeasured.
  Options: each connected rail component calls `useRailData` itself,
  memoized, or a `useReaderRail(branchId)` hook. Raised in 4.5a review,
  2026-10-07. Verified 2026-10-09: the React Compiler bails on the route
  (listed in `scripts/compiler-bailouts.baseline.json` since 2026-09-24)
  over two `try … finally` blocks, and with those removed still bails
  on value blocks inside a try. A third option: a small provider that
  calls `useRailData` and wraps the shell's children, so its re-renders
  reach context consumers only; calling the hook in each consumer
  doubles the work on desktop, where the rail column and the peek both
  mount. Profile a classifier burst first. Routed from triage
  2026-10-09.
- **M9.5 — Route re-renders under a close.** A close's stamps and tool
  writes reach the reader route, on top of the classifier burst the item
  above profiles. Unmeasured, so a full close joins that profile.
  Moved here at M5's promotion (2026-11-01).
- **M9.5 — `useRowSignals` returns new `rowTints` and `inScene` identities on
  unrelated writes.** `hooks/use-row-signals.ts:107-131` changes them on lore,
  thread and entry writes, so rail lists re-render through a classifier
  burst; keep the old value when the contents are equal. Raised in 4.5a
  review, 2026-10-07. Verified 2026-10-09: `rowTints` is `useRailData`'s
  name for `recentlyClassified.rows`, rebuilt on any lore, thread,
  happening or entity write on any branch; `inScene` on entry and entity
  writes. `useRailData`'s own arrays change on the same writes, so this
  spares row-level re-renders only. One budget with the entry above.
  Routed from triage 2026-10-09.
- **M9.5 — A toast fired under a modal Sheet may be hidden from assistive
  tech.** (2026-10-09) Radix's `hideOthers` marks everything outside a
  modal Sheet `aria-hidden`, and the `Toaster` renders in-tree
  (`app/_layout.tsx:107`, `components/ui/toast.tsx:194`), so a toast
  fired while the peek drawer or another modal Sheet is open may sit
  under the scrim and go unannounced; the peek's `Set as lead` refusal
  toast is a new instance. Raised in 4.5b's review, 2026-10-09. Verified
  statically the same day, and wider: the `Toaster` renders nothing while
  empty and puts `aria-live` on each toast, so a Radix modal (Dialog,
  AlertDialog or right Sheet) that opens with no toast showing hides the
  app root, and a toast mounted after inherits it. An always-rendered,
  empty live region would be spared by `hideOthers`. The observation in
  [`parked.md → Why one role locator matched both Discard buttons behind an AlertDialog`](../parked.md#why-one-role-locator-matched-both-discard-buttons-behind-an-alertdialog)
  contradicts this; a browser probe (2026-10-21) sided with
  `hideOthers`: it marks the app root `aria-hidden` while a Radix
  dialog is open, a toast that exists before it runs stays announced,
  one mounted after is hidden, and on screen the toast sits under the
  scrim either way, since RN-Web's `z-index: 0` stacking contexts trap
  the `Toaster`. New instances: the rollback and regenerate
  `counts-changed` refusal toast, the deferral toast an interrupt fires
  before a refusal, and the deferral toast during Story-leave
  Cancel & leave while its confirm spins. The same trap contradicts
  [`toast.md → Z-index`](../ui/patterns/toast.md#z-index), which puts
  the `Toaster` (`z-[100]` in `components/ui/toast.tsx`) above Sheet and
  AlertDialog. Routed from triage 2026-10-09. A further instance
  (2026-11-26): the branch delete confirm lifts its overlay to zIndex
  110 over an open Popover (`AlertDialogContent`'s `aboveOpenPopover`),
  above the `Toaster`'s 100 even as `toast.md` has it.
- **M9.5 — A Dialog opened as a bottom Sheet closes may sit under its scrim.** On
  native, gorhom's sheets render above the app's `PortalHost`, and since 4.5a
  a closing Sheet's scrim keeps catching touches until its animation ends
  (gorhom's backdrop turns `pointerEvents` off only at index -1). A host that
  closes a Sheet and opens a Dialog in one press, like the phone
  `OverflowMenu`, would show the Dialog under the fading scrim for about
  250 ms and lose a tap in that window. Inferred from the code, not observed
  on a device. Raised in 4.5a's slice review, 2026-10-07. Wider, verified
  statically 2026-10-09: on native any Dialog opened over an open bottom
  Sheet renders under it, though
  [`layout.md → Stacking`](../ui/foundations/mobile/layout.md#stacking)
  allows a modal over a Sheet. A shipped instance is World and Plot's
  phone `⋯` → Delete, which closes the menu Sheet and opens the delete
  AlertDialog in one press. Observe it on a device first; deferring the
  action to the Sheet's `onDismiss` is the likelier fix, since lifting the
  `PortalHost` above gorhom would put Select's phone sheet under any
  Dialog. Routed from triage 2026-10-09. The editor sheets'
  unsaved-changes guard avoids the question through a second host,
  `ABOVE_SHEETS_PORTAL_HOST`, mounted after gorhom's provider. Re-read
  while building it, also statically: the Dialog and AlertDialog
  overlays carry `z-50`, and every layer between them and gorhom's
  sheet views is a fragment, so on native the zIndex may already draw
  them over an unindexed sheet. The device check decides between the
  two readings.
- **M9.5 — Narrative reflow on Browse rail toggle jumps the reading position.**
  Measured by hand on desktop at a 1050 px window, hero story scrolled to
  about 45% (`scrollTop` 3548, unchanged by the toggle): the narrative
  scroller's width goes 739 px to 1007 px as the rail collapses, and the
  paragraph at the top of the viewport moves +72 px on expand and -72 px on
  collapse, so the reader loses a few lines of place. The Android tablet
  expand shows the same. Canon's anchor rule
  ([`reader-composer.md → Anchor preservation under shifts`](../ui/screens/reader-composer/reader-composer.md#anchor-preservation-under-shifts))
  names no rail-toggle scenario. Raised in 4.5a, 2026-10-07. Decided
  2026-10-09 (developer): compensate, and canon now names width reflow as
  its fourth, compensated scenario. Any width change does it: resize, a
  Fold unfold, orientation. The jump grows with the text above the
  viewport. The anchor rule can't catch it: it runs on commits, and a
  resize makes none. The rule's anchor is the topmost in-viewport row
  ([`reader-document.md → Entry list`](../ui/patterns/reader-document.md#entry-list-fully-rendered-flow-layout));
  this holds that anchor across the change, through the rail's width
  animation, with a resize observer as the trigger. Routed from triage
  2026-10-09.
- **M9.5 — Bottom Sheets on web move no focus in and return none on close.**
  [`layout.md → Sheet`](../ui/foundations/mobile/layout.md#sheet) says sheets
  trap Tab focus; the primitive neither focuses into the Sheet nor restores
  focus to the trigger. Raised in 4.5a review, 2026-10-07. Verified
  2026-10-09; the fuller canon is
  [`overlays.md → Sheet — ARIA contract`](../ui/patterns/overlays.md#sheet--aria-contract)
  (focus moves in on open and back on close). The bottom path passes
  neither autofocus hook, gorhom has none, and nothing sets `aria-modal`,
  so the page behind stays tabbable. Reached on web at phone tier: a
  narrow desktop window, or the web build. One item with the next
  entry,
  and with the native side in
  [`parked.md → Android bottom sheets are not dialogs for TalkBack`](../parked.md#android-bottom-sheets-are-not-dialogs-for-talkback).
  Routed from triage 2026-10-09.
- **M9.5 — Trigger-less overlay focus return isn't where canon says.**
  (2026-10-09)
  [`overlays.md → Sheet — ARIA contract`](../ui/patterns/overlays.md#sheet--aria-contract)
  (lines 353-358) says a Sheet opened without a trigger returns focus to
  the element focused before the open, "per rn-primitives / Radix
  convention", but Radix's modal Dialog only returns focus to a
  registered trigger (`@radix-ui/react-dialog` `dist/index.mjs:146-149`),
  so every right-anchored Sheet opened through `open` drops focus to
  `<body>` on close. 4.5b's `PeekDrawer` implements the return locally
  (`onOpenAutoFocus` remembers, `onCloseAutoFocus` restores unless it
  routed away); it belongs in `RightSheetContent`
  (`components/ui/sheet.tsx:413`). Related: `demoteRadixDialog`
  (`sheet.tsx:403`) leaves Radix's FocusScope fallback on the
  role-stripped, unnamed wrapper; the bottom Sheet's focus on web is its
  own entry above, "Bottom Sheets on web move no focus in and return
  none on close"; and 4.5a's list and categories swaps drop focus, as
  does the phone row-to-peek swap on web (Chromium blurs the row when its
  layer turns `visibility: hidden`) and the way back, since `←`
  unmounts with the peek level it sits in.
  Known residual in the peek: after a successful `Set as lead` the lead
  row re-parents into `ModuleList`'s pinned slot, so the remembered node
  is disconnected and the next close drops focus to `<body>`; canon
  carves this out ("unless the row has moved"). Fix by
  re-finding the row by id (`ModuleList`'s `focusRef`), or at primitive
  level as above. Raised in 4.5b's review, 2026-10-09. Verified the same
  day, with one shipped instance the entry misses: `JSONViewer`, the row
  detail's "View JSON" Sheet, is right-anchored and trigger-less, so
  closing it on desktop drops focus to `<body>` today. Trigger-less
  `Dialog` and `AlertDialog` take the same Radix path (inferred, not
  run). Routed from triage 2026-10-09. The trigger-less `AlertDialog`s
  are `RollbackConfirmModal` (`components/reader/rollback-confirm.tsx`),
  `components/story/crash-recovery-modal.tsx`,
  `components/story/story-config-recovery-dialog.tsx`, the wizard's
  dialogs (`ai-assist-discard-dialog.tsx`, `step-world.tsx`) and
  `ChapterDeleteConfirm`, so after Cancel or a confirm focus lands on
  `<body>`. The same remember-and-restore fits
  `components/ui/alert-dialog.tsx`: remember the focused element when
  the content opens and, when no trigger takes focus back, restore it on
  close if it's still connected, else hand focus to a stable container.
  Raised by CodeRabbit on PR #742 (Slice 5.12). The commit banner adds
  two more (5.11): its `Review` and `×` clear the close result, the
  banner renders nothing, and the focused button unmounts; the review
  window it opens has no registered trigger, so closing that drops focus
  to `<body>` too. The memory banner's run-state `Cancel` does the same.
  Read, not run; routed from triage 2026-11-14.

**Gates.** M8 (every user-facing surface must exist before the
visual audit, and translation must round-trip cleanly through
backup / export).

**Scope: out.** Image generation, prompt-pack editor, FTS5
upgrade, asset gallery, all post-v1 confirmed work — those are
explicit post-v1 milestones not in this roadmap.

---

## Cross-milestone notes

### Surfaces that ship incrementally

Large UI screens land across multiple milestones rather than
shipping all at once. Each milestone implements only the slice of
the screen its goal requires; later milestones extend.

- **Wizard** ([wizard.md](../ui/screens/wizard/wizard.md)).
  - **M2.3** — Step 1 (definition + model + pack picks); step 2
    (calendar picker against bundled-only registry); step 5
    (opening generation); auto-save + draft persistence.
  - **M3.6** — Step 3 (lore editor) + step 4 (full bespoke cast
    editor — all 4 per-kind editors with disclosures, status /
    lead / staged logic, pick-from-cast pickers); refine /
    regenerate on opening.
  - **M7.1 / M7.2** — Pack selection across multi-provider config;
    provider-plurality in model picker; full settings reflection.
  - **M8.3** — Step 2 picker gains vault-imported calendars once
    the registry merges `vault_calendars` rows, a registry-side
    extension. The first calendar with eras arrives with them, so the
    wizard's era picker and the Finish-time flip it promises land here
    too (see the M8.3 open item below).
- **Reader-composer**
  ([reader-composer.md](../ui/screens/reader-composer/reader-composer.md)).
  - **M2.5** — Entry list (load-older pagination +
    scroll-anchoring on prepend), composer, trigger generation,
    basic edit / delete entry actions, rollback-confirm modal
    compound (single-entry cascade), markdown rendering pipeline,
    Harper.js spellcheck, CTRL-Z basic single-action undo.
  - **M3** — Regenerate affordance on entries (M3.10; the earlier
    "refine on entries" phrase was dropped at promotion — canon
    defines refine only on the wizard opening); next-turn
    suggestions panel between AI replies and the composer (M3.7);
    per-entry worldTime click-to-edit + monotonicity flag (M3.8);
    CTRL-Z action-batched extension across classifier writes
    (M3.9).
  - **M4.5a / M4.5b** — Browse rail (collapsed strip, phone Browse
    chip, rail-as-Sheet) and peek drawer. The earlier "awareness chips
    on entries" phrase was dropped at promotion — no canonical doc
    specs it.
  - **M5** — Chapter chip and popover, inline breaks and jump to
    entry (5.3), the close modal and `Close chapter here` (5.10), the
    review window (5.11), and chapter copy in the rollback and
    regenerate confirms (5.12).
  - **M6.4 / M6.5 / M6.6** — Branch chip and navigator with switching,
    rename and `Browse branches…` (6.4); `⎇ Branch from this entry`, the
    creation modal and `Re-run on new branch` (6.5); branch delete (6.6).
    The refused turn on a branch with no lead (6.8).
  - **M7.2** — Era-flip reader affordances (time-chip popover,
    per-entry icon, Actions menu entry, flip-era modal).
- **World panel** ([world.md](../ui/screens/world/world.md)).
  - **M4.1 / M4.2a–c** — Full v1 scope: shell and list pane (4.1),
    per-kind detail panes (4.2a), lore detail, History and delete
    (4.2b), collision review (4.2c) — except the Assets tab and
    portrait slot, placeholders until the asset gallery pass.
  - **M6.7 / M6.8** — History's before-and-after prose from the diff
    cache (6.7); `Set as lead` on the branch, the lead deletable, and a
    merge that keeps a stamped character's row (6.8).
- **Plot panel** ([plot.md](../ui/screens/plot/plot.md)).
  - **M4.3** — Plot panel shell + threads tab + happenings tab +
    happening awareness tab. Threads come from the periodic
    classifier and the user; M5's chapter close consolidates them.
  - **M6.7** — History's before-and-after prose on threads and
    happenings.
- **App settings**
  ([app-settings.md](../ui/screens/app-settings/app-settings.md)).
  - **M3.1** — Embedder integration with minimal app-settings
    embedder surface (gate-required for story creation).
  - **M7.1 / M7.6** — Full v1 scope (providers tab + embedder tab
    full surfaces + models tab agent assignments + appearance +
    data + auxiliary surfaces). M2.1 ships OAI-compat-only
    config as part of provider abstraction, no dedicated settings
    surface yet.
- **Story settings**
  ([story-settings.md](../ui/screens/story-settings/story-settings.md)).
  - **M4.4** — Basic surface: Models tab (narrative and story-agent
    overrides), About tab, Authoring aids completion, Memory knobs,
    story-open upgrade prompt.
  - **M7.2** — Deep tabs (pack, definition, classifier panel,
    awareness, calendar, translation, **Advanced**); era-flip
    surfaces here.
- **Memory probe**
  ([memory-probe.md](../ui/screens/memory-probe/memory-probe.md)).
  - **M3.5** — Minimal developer-only inspector (logs / impl
    debug).
  - **M7.5** — Rich user-facing probe surface.

When a milestone is promoted to a full `milestone.md`, that doc
owns the precise slice-of-screen contract; this table is
indicative only.

### Subsystems that ship incrementally

Some subsystems thread through multiple milestones — partial
runtimes land early to support the first consumer, then extend as
later consumers arrive. Tracking them here keeps slice
descriptions scannable while making the cross-cutting wiring
explicit.

- **Calendar system**
  ([`calendar-systems/spec.md`](../calendar-systems/spec.md),
  [`patterns/calendar-picker.md`](../ui/patterns/calendar-picker.md)).
  - **M2.3** — Calendar registry (built-ins from code only;
    no `vault_calendars` merging yet); calendar-picker primitive;
    bundled calendar definitions in code. `lib/calendar/`
    arithmetic substrate (`worldTimeToTuple`, era arithmetic,
    per-year cumulative-day cache) scaffolds here per
    [`spec.md → Rendering pipeline`](../calendar-systems/spec.md#rendering-pipeline).
  - **M2.5** — Renderer (`worldTime + worldTimeOrigin → tier-tuple
→ Liquid render`) for reader chrome. Exercised meaningfully
    only after M3.3 begins writing non-zero `worldTime` values.
  - **M3.2** — the per-turn piggyback / fallback-classifier layer
    writes `metadata.worldTime` on each new entry (entry metadata
    is per-turn-owned per the cadence write-set table; an earlier
    M3.3 attribution was corrected at M3 promotion); first
    non-zero worldTime values flow through the renderer.
  - **M2.3** — Wizard's calendar-summary preview samples the
    renderer to show how dates will format (`computeSampleRender`);
    M3.6a confirmed it needed no further work.
  - **M5.7** — Chapter timeline time column consumes the renderer.
  - **M7.1** — App settings calendar tab (`default_calendar_id`
    picker into the registry). Settled 2026-12-01: keep nullable
    (`null` at first init means follow built-in `DEFAULT_CALENDAR_ID` =
    `'earth-gregorian'`, resolved uniformly across App Settings, the
    Wizard, and Vault's `⭐ default` badge; no explicit pick required).
  - **M7.2** — Story settings calendar tab deep: picker + summary
    - era-flips list + swap-warning UX (the `branch_era_flips` table +
      CRUD landed in M1.5).
  - **M8.3** — `vault_calendars` CRUD + vault calendar editor (the
    table landed in M1.5; its `CalendarSystem` Zod ships with
    `lib/calendar`); registry init extends to merge bundled +
    `vault_calendars` rows.
- **Pack-template / Liquid engine**
  ([`architecture.md → Prompt templates`](../architecture.md#prompt-templates-and-authoring)).
  - **M2.6** — Engine lands: minimal Liquid runtime + macro
    resolver + variable binding, the bundled pack, the
    include-compatibility validator. First renders: the wizard's
    opening generation (M2.3) and the per-turn pipeline call
    (M2.7).
  - **M3.4** — Memory templates extend the engine to inject
    retrieved bundles (entities / lore / happenings) into
    rendered context.
  - **M5** — Chapter-close templates render against
    chapter-scoped context.
  - **M7.2** — Pack tab in story settings edits live packs
    (runtime validation surface partial — full pack-format editor
    parked post-v1 per
    [`parked.md`](../parked.md#prompt-pack-editor-desktop-spec--mobile-retrofit)).
    Live packs are the first user-authored macros, so the
    include-compatibility validator extends here per the 2026-11-30
    design
    ([`2026-11-30-template-context-map-and-validator.md`](../explorations/2026-11-30-template-context-map-and-validator.md)):
    `validatePackIncludes` walks macro→macro edges (`staticContent` →
    `staticContent` only; `G` → `G | staticContent`) and detects
    `include-cycle`, and `validatePackVariables` checks per-template
    variable reads and filters. Pack selection also lands
    here as a separate render argument, never encoded in the template
    id (a closed static union — see
    [`architecture.md`](../architecture.md#template-and-macro-id-space)).
- **Observability sinks beyond the logger**
  ([`observability.md`](../observability.md)).
  - **M1.3 / M1.4 / M1.5a** — `logger`, `httpCallSink` (fully
    implemented with value-matching header redaction at sink
    boundary against `app_settings.providers` known keys; no
    denylist), `turnCaptureSink` land and accept their first
    emissions during the stub-LLM smoke. Redaction vitest suite
    (raw / prefixed / query-string / short-key cases) lands with
    the sink in M1.4.
  - **M2.1 / M2.7** — Real OAI-compat provider HTTP traffic flows
    through `httpCallSink` (extends the M1.4 redaction suite with
    OAI-compat scenarios); real per-turn captures populate via
    `turnCaptureSink`.
  - **M3 / M5** — Per-pipeline-kind turn-capture shape extends
    for memory + chapter-close pipelines (classifier / retrieval
    / chapter-close phases each contribute capture content). Each
    capture carries the `kind` + `anchorEntryId` turn-grouping
    stamp per
    [`observability.md → turnCaptureSink`](../observability.md#turncapturesink),
    set generically by the orchestrator.
  - **M7.1 / M7.3** — Settings-side controls land in M7.1's
    diagnostics tab (master + `debug_level_enabled` toggles,
    Actions-menu `Open Diagnostics Hub` entry) per
    [`observability.md → UI placement`](../observability.md#ui-placement);
    diagnostics screen consumes `logEntries`, `httpCallSink`
    history, run timeline in M7.3, and the per-turn inspector
    consumes `turnCaptures` grouped by turn.
  - **M7.5** — Memory probe consumes its own entry-keyed
    `probe_captures` (per [`probe.md`](../memory/probe.md)), **not**
    `turnCaptureSink` — the turn-grouped per-turn inspector that
    consumes `turnCaptureSink` is the M7.3 Diagnostics Hub surface.
- **Undo / rollback system**
  ([`data-model.md → Entry mutability & rollback`](../data-model.md#entry-mutability--rollback)).
  - **M2.5** — Rollback-confirm modal compound (single-entry
    cascade preview); CTRL-Z basic single-action undo + redo
    stack.
  - **M3.9** — CTRL-Z action-batched extension: prose-turn undo
    reverses the positional suffix from the turn's start, skipping
    `periodic_classifier` deltas (survival-anchor-gated).
  - **M5.12** — No new rollback surface: the modal already spans
    closed chapters, so rollback and regenerate gain chapter copy and
    honest counts. Chapter delete isn't a rollback, and keeps the
    chapter's entries
    ([`chapter-close.md → Deleting a chapter`](../memory/chapter-close.md#deleting-a-chapter)).
  - **M6.2** — One redo stack per branch: undo on a branch, look at
    another, and Redo is still there on return; a fork leaves the
    parent's.
- **Import / `ImportDialog` compound**
  ([`patterns/import-dialog.md`](../ui/patterns/import-dialog.md)).
  Design pass landed 2026-05-26
  ([exploration record](../explorations/2026-05-26-import-dialog.md));
  the compound itself is already built (foundations, with
  stories). Consumers wire it:
  - **M4.6** — First consumer: World / Plot per-row entity / lore /
    thread / happening import and export, the per-row `.avts`
    envelope kinds. The picker and file-system modules are already
    installed and imported by the dialog; what the slice adds on
    native is `expo-sharing` for export, with its dev-client
    rebuild.
  - **M8.3** — Vault calendars import.
  - **M9.4** — Story `.avts` import on the story list.

When a milestone is promoted to a full `milestone.md`, that doc
owns the precise per-slice extension; this table is indicative
only.

### Milestones that may merge or split

- **M3 + M4 did not merge** — M3 was authored standalone
  (2026-07-20). The mid-correctness-check inspection need is served
  by M3.5's developer probe and by building M4 read surfaces early
  against seeded rows per the look-ahead rule; M4 remains a
  separate roadmap entry.
- **M9 might split** if Storybook + per-surface audit + backup +
  ship gate are too much for one milestone. Natural split: M9a
  (Storybook + VI audit) → M9b (backup + ship).

### What this roadmap does not commit to

- Specific slice contracts (interfaces, types, behavioral
  boundaries) — those land in each milestone's authored
  `milestone.md`.
- Slice ordering inside a milestone beyond the gate-then-parallel
  shape sketched here.
- Definition-of-done specifics per milestone — those are also
  milestone-level decisions.
- Calendar / timeline commitments — sequencing only.

### What's intentionally out of v1

Everything in
[`parked.md → Post-v1 confirmed`](../parked.md#post-v1-confirmed)
and
[`parked.md → Parked until signal`](../parked.md#parked-until-signal)
is out of v1 by default. If a roadmap milestone needs an item
currently parked, that item moves to
[`followups.md`](../followups.md) and the milestone's authored
`milestone.md` reflects the inclusion.
