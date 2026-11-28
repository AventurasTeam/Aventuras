# `Regenerate summary` pipeline and lifecycle contract

**Date:** 2026-11-28
**Status:** Integrated
**Resolves:** [`followups.md → Regenerate summary pipeline and lifecycle contract (M7.2)`](../followups.md#data-model)

## Problem

[`chapter-timeline.md → Per-card actions`](../ui/screens/chapter-timeline/chapter-timeline.md#per-card-actions)
names `Regenerate summary` on every closed chapter card (shipped disabled in
Slice 5.7), and
[`chapter-close.md → Re-running a close`](../memory/chapter-close.md#re-running-a-close)
delegates metadata re-generation to it so `Re-run close…` leaves title,
summary, theme, and keywords untouched. However, canon defined no pipeline
kind, concurrency gate (the Edit restrictions bullet omitted it while the
wireframe drew it live mid-run), cancel behavior, toast copy, delta source,
undo/redo semantics, or multi-part chapter behavior.

## Approaches considered

1. **Dedicated `chapter-summary-regen` pipeline kind (chosen).** Registers
   `'chapter-summary-regen'` as a v1 pipeline kind (`pill-and-banner`,
   `hard-gate`, non-interruptible), reusing the extracted
   `readCloseRangeEntries`, `cutChapterParts`, and `requestChapterMetadata`
   helpers (`lib/pipeline/definitions/chapter-close-metadata-call.ts`) plus
   the standard `display-translation` phase. Cleanly decoupled from
   `chapter-close`'s `toolCalling` pre-flight requirement, deferral slots,
   `close_report`, and `readChapterCloseGroups`.
2. **Third `runSlot` mode (`'summary-only'`) on `chapter-close` (rejected).**
   Avoids a sixth pipeline kind, but forces conditional pre-flight guards
   around `CHAPTER_CLOSE_AGENT_RESOLVES`, extra branches in
   `interruptMemoryRuns`, `useMemoryRunBanner`, `closeResult`, and
   diagnostics capture grouping — coupling an independent, any-chapter
   metadata refresh to close-only machinery when the shared metadata caller
   is already extracted.
3. **Non-pipeline one-shot action like the Story Wizard (rejected).** Breaks
   every in-story pipeline invariant: no `pipeline_runs` crash-recovery
   marker, no hard edit gate across surfaces, no `pill-and-banner` across
   navigation, no pre-flight framework, no diagnostics turn capture, and no
   display-translation phase.

## Settled design

### 1. Pipeline declaration, concurrency, and multi-part execution

- **Kind:** `'chapter-summary-regen'` (`lib/pipeline/definitions/chapter-summary-regen.ts`).
- **Caller inputs (`PipelineInputMap`):** `'chapter-summary-regen': { chapterId: string }`.
- **Phases:**
  1. `chapter-metadata` — `resolves: [{ target: 'lore-mgmt' }]` (no
     `requires: 'toolCalling'`: structured output only). Reads the target
     chapter row and its non-`system` entries from SQLite after taking the
     gate; fails `phase-logic` if the chapter or its range is missing.
  2. `display-translation` — populates `intermediates.intendedTranslations`
     for updated `title` and `summary` when `story.settings.translation.targetLanguage`
     is set (same per-call graceful degradation as `chapter-close`; no-op
     slot until M8.1).
- **Affordance & gate:** `affordance: 'pill-and-banner'`,
  `gateBehavior: 'hard-gate'`, no `interruptible`, no `runSlot`, no
  `chainsTo`. Head reversals wait (`runBlocksHeadReversal` returns `true`
  for non-interruptible hard-gate runs); Cancel aborts cleanly and defers
  nothing.
- **Concurrency policy:** Mutually exclusive (`blockedBy`) with every other
  mutating pipeline on the branch: `per-turn`, `periodic-classifier`,
  `chapter-close`, `translation-retry`, `chapter-summary-regen`, and
  `suggestion-refresh` (and each of those adds `'chapter-summary-regen'` to
  its own `blockedBy`). Does **not** require an owed close to finish first:
  regenerating metadata on an already-closed chapter touches only that
  chapter row's four metadata columns.
- **Inputs for arbitrary closed chapters:**
  - `previousChapterSummary`: `summary` of the immediately preceding closed
    chapter on the branch (`MAX(sequence_number) < target.sequence_number`),
    or `null` for Chapter 1 (not `chaptersStore.getLatest()`, which assumes
    a new chapter at the tail).
  - `threads`: current open (`pending` / `active`) threads on the branch.
  - `mode`, `narration`, `lead`, `nameOf`: current open story and branch
    entities; `buildChapterContext` walks each entry's persisted lead stamp
    (`leadStampOf`).
- **Chapters closed in parts:** Chapters do not persist original part cuts.
  Like `cutRerunParts`, `chapter-summary-regen` cuts the chapter's entries
  dynamically against the current `lore-mgmt` model's `generationWindow()`
  via `cutChapterParts` (<= half the window, or 32k when unknown):
  - 1 part: single `chapter-metadata` call.
  - Multiple parts (`N > 1`): one `chapter-metadata-part` call per part in
    order, then one `chapter-metadata-merge` call, polling `abortSignal`
    before each call.
  - Emits `{ type: 'metadata_progress'; part: number; total: number; stage: 'part' | 'merge' }`
    before each part call and before the merge call when `parts.length > 1`
    (stored on `RunState.metadataProgress` for `MemoryRunBanner`).
- **Write & retry policy:** Uses `boundedStructuredCall` (same retry,
  timeout, and cut-off policy as `chapter-close` Phase 2). Never runs
  Phase 0 catch-up passes, never touches `close_report`, `token_count`,
  `closed_at`, `start_entry_id`, `end_entry_id`, or entry `chapter_id`
  stamps, and works on any closed chapter.

### 2. Delta source, survival anchor, undo/redo, and interactions

- **`deltas.source = 'lore_agent'`** — reuses the existing `'lore_agent'`
  value in `DeltaSource` (`lib/db/system/system.table.ts`,
  `lib/actions/types.ts`, `data-model.md`, `DeltaLogRow` -> `lore agent`),
  which has zero live writers today and matches the `lore-mgmt` agent
  ownership.
  - **Not `'chapter_close'`:** `readChapterCloseGroups`
    (`lib/actions/chapters/close-groups.ts`) filters `target_table = 'chapters' AND source = 'chapter_close'`
    for chapter delete and close re-run sets, and `describeUndoGroup`
    classifies `chapter_close` updates on `chapters` as close re-runs.
- **Survival anchor:** `deltas.entry_id = chapter.end_entry_id` on both
  `updateChapter` and any `display-translation` deltas. Rollback to or
  after `end_entry_id` spares the regenerated summary; rollback into the
  chapter sweeps both the chapter row and its regenerated summary deltas.
- **Embedding staleness:** `updateChapter`'s handler
  (`lib/actions/chapters/register.ts`) flips `embedding_stale = 1` whenever
  `title` or `summary` changes, and `reverse-replay` flips `embedding_stale = 1`
  when undoing a `chapters` update. Pre-retrieval sync embeds before the
  next turn.
- **No-op guard:** If normalized `{ title, summary, theme, keywords }` match
  the stored row verbatim, emit no delta and skip `display-translation`.
- **Undo & redo:**
  - Single `action_id` covering `updateChapter` + optional translation
    deltas. `selectUndoTarget` treats `lore_agent` as a normal undo target.
  - `describeUndoGroup` matches a `lore_agent` group with a `chapters`
    `update` (and no `create`) as **unseen** (`seen: false`), target
    `regenerating chapter N's summary`:
    - Menu: `Undo regenerating chapter N's summary…` /
      `Redo regenerating chapter N's summary`
    - Confirm: `Undo regenerating chapter N's summary?` listing the chapter
      row's changed fields (via existing `UNDO_NAMED_TABLES` + `undo-copy.ts`
      support for `chapters`)
    - Toasts: `Undid regenerating chapter N's summary` (with `Redo` action)
      / `Redid regenerating chapter N's summary`
  - Full CTRL-Z / CTRL-Shift-Z round-trip (no reversal journal).
- **Chapter delete, close re-run & crash recovery:**
  - **Delete chapter:** `selectReversalSet` row-closure prunes later
    `updateChapter` deltas when the chapter `create` reverses; `chapters` is
    in `DIVIDER_TABLES`, so `chapter-delete-preview.ts` never inflates
    `otherChanges` counts.
  - **Re-run close:** Reverses only non-`DIVIDER_TABLES` deltas, leaving a
    regenerated summary intact. Regenerating after a close re-run never
    drops the re-run's reversal journal (`journal-drop.ts` excludes every
    `chapters` delta on `head.chapterId`).
  - **Crash recovery:** Standard `pipeline_runs` marker; boot recovery
    reverses the `action_id` and restores prior metadata, with kind-specific
    copy in `Recovery modal` (`lib/recovery/copy.ts`).

### 3. UX lifecycle, chrome, toasts, and wireframe

- **Edit restrictions & dirty-card guard:**
  - `Regenerate summary` disables with `gateReason` during any in-flight
    hard-gate pipeline (and on a held branch) across desktop/tablet and the
    phone `⋯` Sheet. `chapter-timeline.html` disables `.card-action-regen`
    under `body[data-gen-state="in-flight"]`.
  - Pressing `Regenerate summary` on a dirty card runs the save-session
    navigate-away guard (`Save / Discard / Cancel`) first, matching
    `Re-run close…` and `Delete…`: `Save` commits the draft as its own
    `user_edit` delta before regen overwrites it (preserving it on CTRL-Z);
    `Discard` drops the draft and opens the confirm; `Cancel` stays on the
    card.
- **Confirm modal (`AlertDialog`):**
  - Title: `Regenerate chapter <N>'s summary?`
  - Body: `Re-runs metadata generation on <model> for chapter <N>'s range (<tokenCount> tok). This overwrites the current title, summary, theme, and keywords.` (omits `on <model>` if `lore-mgmt` is unresolved) plus `Lore and world state aren't changed. CTRL-Z in the reader restores the previous metadata.`
  - Footer: `Cancel` (secondary) + `Regenerate` (primary, not destructive).
    `Regenerate` disables with `gateReason` if a run starts while open;
    leaving the Timeline closes the confirm; pressing `Regenerate` closes
    immediately and starts the pipeline.
- **In-flight chrome (`pill-and-banner`):**
  - **Status pill (`GenerationStatusPill`):** new blocking phase
    `'regenerating-summary'`, label `regenerating summary…` (spinner-only
    on phone), cancel popover `Cancel summary regeneration`.
  - **Banner (`MemoryRunBanner`):** selects any in-flight `pill-and-banner`
    run on the open branch (not only `run.interruptible`). Copy:
    - Single-part (or before first part event):
      `Regenerating chapter <N> summary… [Cancel]`
    - Multi-part part step:
      `Regenerating chapter <N> summary: part <k> of <M>… [Cancel]`
    - Multi-part merge step (held through commit):
      `Regenerating chapter <N> summary: merging parts… [Cancel]`
    - `Cancel` calls `awaitRunTerminal('chapter-summary-regen', branchId, 'cancel')`.
    - Dismisses immediately on commit, cancel, or failure (no `[Review]`
      done state; any prior close's done banner underneath returns).
  - **Gate tooltip:** `Regenerating chapter summary. Cancel to edit.`
- **Live card refresh & toasts:**
  - On commit, `chaptersStore` patches the chapter row; because the card is
    clean and fields are disabled during the run, `useRowSaveSession`
    refreshes untouched fields in place without collapsing or dirtying the
    card.
  - Pre-flight failure: error toast naming the `lore-mgmt` config issue (no
    reader system entry, nothing owed).
  - Commit (changed): success toast `Chapter <N> summary regenerated.`
  - Commit (unchanged): info toast `Chapter <N> summary unchanged.`
  - Cancel: info toast `Summary regeneration cancelled. Chapter <N> is as it was.`
    (no toast if Cancel lands after commit).
  - Mid-run failure: warning toast `Couldn't regenerate chapter <N>'s summary.`
    with the failure reason (no reader system entry, nothing owed).
- **Observability:** Add `'chapter-summary-regen'` to `TurnCapture.kind` and
  anchor attribution in `docs/observability.md`.

## Adversarial checks verified against code

- `useRowSaveSession` (`hooks/use-row-save-session.ts:43-44`) refreshes
  untouched fields on same-row committed value changes -> live card refresh
  works automatically once the dirty-card guard ensures a clean baseline.
- `chapter-delete-preview.ts:145-150` skips every `DIVIDER_TABLES`
  (`chapters`) delta in `countsNowhere` -> regen deltas never inflate
  chapter-delete counts.
- `lib/actions/delta/journal-drop.ts:9` marks every `chapters` write on
  `head.chapterId` as `outsideAnyJournal` -> regenerating summary after a
  close re-run never drops its journal.
- `lib/actions/delta/reverse-replay.ts:602,629,719` and
  `lib/actions/chapters/register.ts:110-116` already flip `embeddingStale = 1`
  on both forward updates and reversals of `chapters`.
- `components/reader/suggestion-refresh-gate.ts:22` checks
  `isHeadReversalBlocked` -> suggestion refresh's ⟳ automatically disables
  while `chapter-summary-regen` runs.
- `components/reader/undo-copy.ts:289-336` already includes `chapters` in
  `UNDO_NAMED_TABLES` and formats chapter row names and field diffs.
