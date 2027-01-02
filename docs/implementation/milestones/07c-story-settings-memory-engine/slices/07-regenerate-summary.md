# Slice 7c.7 — Regenerate summary

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** none. Day-one startable
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** none.
- **Contracts:** provides
  [C6](../milestone.md#c6--a-new-run-kind-and-its-summary)'s new
  run kind, its chrome and its run summary. Follows
  [C7](../milestone.md#c7--prompts-after-the-guard-lands),
  [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon). Writes Milestone 7b's
  [C1](../../07b-diagnostics-hub-probe/milestone.md#c1--what-the-sinks-hold)
  summary type when no other slice has.
- **Gated by C9:** cleared. R6.4 landed in canon (2026-12-04), and
  display translation has been
  [parked](../../../../parked.md#display-translation) since
  (2026-12-31), so the run has one phase.
- **Pairs, unordered (each has an acceptance criterion under "The
  pairs"):**
  - [Slice 7c.2](./02-generation-tab-lead.md) on the Chapter Timeline's
    route: it changes the Actions menu's props (`:144-149`), this slice
    the cards and the confirm (C8).
  - [Slice 7c.3](./03-classifier-panel-piggyback.md) on `per-turn.ts`,
    `per-turn.test.ts`, `hooks/use-memory-run-outcomes.test.tsx` and the
    `lib/pipeline` barrel (C8).
  - [Slice 7c.5](./05-close-conversations-lore-cap.md) on
    `lib/pipeline/definitions/chapter-close-metadata.ts` (C8).
  - [Slice 7c.6](./06-periodic-pass-window.md) on
    `periodic-classifier.ts` and `per-turn.test.ts` (C8).
  - [Slice 7c.4](./04-bundled-pack-guard.md) on the chapter metadata
    templates and the merge render's parity test (C7).
  - Milestone 7b's
    [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md)
    (the `per-turn.ts` pipeline literal, `lib/pipeline/types.ts`, the
    orchestrator's event handling, the summary type, and
    `eslint.config.js`, where this slice adds one name to the list at
    `:55-58` and 7b.1 narrows the `no-console` override at
    `:428-444`) and
    [Slice 7b.3](../../07b-diagnostics-hub-probe/slices/03-change-prose.md)
    (the reader's undo copy tests).
  - The two `blockedBy` literals this slice widens sit in files Slices
    7b.1 and 7b.6 also edit (`per-turn.ts` and
    `periodic-classifier.ts`).
- **Works in files Milestone 7 left changed.** That milestone has
  shipped. Criteria 47, 48, 53 and 54 list what this slice keeps of its
  code: the per-attempt bound's tests, the run's settings snapshot, the
  resolver's failure kinds, and the two pipeline literals it widens.
- **Shares files with no pair to keep:** `locales/en/common.json`,
  `reader.json` and `chapters.json` (own keys only, C8);
  `e2e/harness/` (own helpers only, C8); `docs/ui/component-inventory.md`,
  its own rows; `eslint.config.js` with Milestone 7b's
  [Slice 7b.2](../../07b-diagnostics-hub-probe/slices/02-probe-capture-simulator.md),
  whose edit is to the settings-store rule (`:388`, `:399`).
- **Size:** about 18 tasks. The kind, its declaration and the five
  pinned tests 1; the progress event, its run state and fence 1; the
  metadata call parameterised 1; the shared part cut 1; the run's phase
  with its guard and write 2; the summary type when unbuilt 1; the start
  action 1; the undo variant and copy 1; the interplay with delete,
  re-run, rollback and recovery 1; the pill, gate reason and blockers
  1; the banner and the reader pill 1; the card's button 1; the confirm
  1; its hook, the route and the toasts 1; the card's in-place refresh
  1; E2E 1; canon, inventory and the gates 1. Fallback split, as two
  stacked PRs: the run (the kind through recovery, no screen) below,
  the chrome and the Timeline above.

## Goal

A closed chapter's title, summary, theme and keywords can be
regenerated from the Chapter Timeline as a run of their own, with their
own undo. This slice delivers the `chapter-summary-regen` pipeline with
its one `chapter-metadata` phase, the close's metadata call and part cut
parameterised for it, a progress event for multi-part chapters, a
`lore_agent` write with a no-op guard, an undo target and its copy, the
run's chrome on every in-story surface, the live `Regenerate summary`
button with its confirm and toasts, its run summary and its recovery
copy.

## Background

The card renders `Regenerate summary` disabled for every chapter
(`components/chapters/chapter-card.tsx:87-93`), and no code knows the
kind. Canon defines the run as the close's Phase 2 alone, on any closed
chapter, under a hard gate with a pill and a banner, never
interruptible, and undone as its own unseen target. Most of the engine
is reuse: the close's metadata call is the close's in four places
(`lib/pipeline/definitions/chapter-close-metadata-call.ts:98,104,111,136`)
and its re-run cut writes close intermediates
(`chapter-close-metadata.ts:81-107`). Most of the chrome selects runs in
ways that skip a run that isn't interruptible, and nothing is
exhaustive over run kinds, so each site compiles unchanged and fails
quietly (C6). Canon wins wherever this summary differs.

## Required reading

- [milestone.md → C6](../milestone.md#c6--a-new-run-kind-and-its-summary),
  whole; [C8](../milestone.md#c8--shared-files) (the chapter-close
  metadata files, `lib/pipeline/types.ts` and the orchestrator,
  `periodic-classifier.ts`, `per-turn.ts`, Undo copy, Run-time settings
  reads); [C7](../milestone.md#c7--prompts-after-the-guard-lands);
  [C9](../milestone.md#c9--canon)
- [milestone.md → Open questions](../milestone.md#open-questions): R6.4,
  and "Canon that disagrees with itself" (the embedding-stale line)
- [chapter-close.md → Regenerating a chapter summary](../../../../memory/chapter-close.md#regenerating-a-chapter-summary),
  whole
- [chapter-close.md → Phase 2 — chapter metadata](../../../../memory/chapter-close.md#phase-2--chapter-metadata)
  and [Parts](../../../../memory/chapter-close.md#parts)
- [chapter-close.md → Re-running a close](../../../../memory/chapter-close.md#re-running-a-close),
  for what the two runs share: the part cut, the journal, the hold
- [chapter-timeline.md → Regenerate summary](../../../../ui/screens/chapter-timeline/chapter-timeline.md#regenerate-summary),
  [Expanded state](../../../../ui/screens/chapter-timeline/chapter-timeline.md#expanded-state)
  and [Per-card actions](../../../../ui/screens/chapter-timeline/chapter-timeline.md#per-card-actions)
- [generation-status-pill.md → Compound API](../../../../ui/patterns/generation-status-pill.md#compound-api)
  and [Copy mapping](../../../../ui/patterns/generation-status-pill.md#copy-mapping)
- [principles.md → Pipelines covered](../../../../ui/principles.md#pipelines-covered)
  and [Affordance loci](../../../../ui/principles.md#affordance-loci)
  (the banner's three regen labels, its end, the tooltip table)
- [generation-pipeline.md → V1 declarations](../../../../generation-pipeline.md#v1-declarations),
  [Resolution table](../../../../generation-pipeline.md#resolution-table),
  [Run-scoped state](../../../../generation-pipeline.md#run-scoped-state--intermediates-and-per-kind-contexts)
  (its `PipelineInputMap` text),
  [Config pre-flight validation](../../../../generation-pipeline.md#config-pre-flight-validation),
  [A run's settings](../../../../generation-pipeline.md#a-runs-settings)
  and [Recovery modal](../../../../generation-pipeline.md#recovery-modal)
- [observability.md → Run summary and outcome reporting](../../../../observability.md#run-summary-and-outcome-reporting)
  and [Anchor attribution](../../../../observability.md#anchor-attribution)
- [reader-composer.md → Undo and redo](../../../../ui/screens/reader-composer/reader-composer.md#undo-and-redo),
  the description table's `lore_agent` row
- [retrieval.md → What gets embedded per type](../../../../memory/retrieval.md#what-gets-embedded-per-type)
- Milestone 7b's
  [C1](../../07b-diagnostics-hub-probe/milestone.md#c1--what-the-sinks-hold)
  and [Slice 7b.1 → Run summaries (C1)](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md#run-summaries-c1)
- Milestone 7's
  [Slice 7.15 → Implementer choices](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md#implementer-choices):
  `phaseContextFor`, the `RunSettings` type, and the lint rule that
  keeps `appSettingsStore` out of a phase's file
- [Portaled overlays outlive screen focus → How to apply](../../../lessons-learned/portaled-overlay-outlives-screen-focus.md#how-to-apply):
  the confirm closes when the Timeline loses focus
- [Staleness flags are cleared by the drain → How to apply](../../../lessons-learned/staleness-flags-are-cleared-by-the-drain.md#how-to-apply):
  a test of `embedding_stale` races the drain unless it holds it off

## Scope: in

### The kind in the framework (C6)

- `CHAPTER_SUMMARY_REGEN_KIND = 'chapter-summary-regen'` in
  `lib/chapters/kind.ts`, beside `CHAPTER_CLOSE_KIND`, whose comment
  applies to it too: `pipeline_runs.kind` persists it and boot recovery
  reads it back. Exported through `lib/chapters` and `lib/pipeline`, as
  the close's kind is (`lib/pipeline/index.ts:9`).
- `BlockingKind` (`lib/pipeline/types.ts:177-182`) gains the kind.
  `PipelineInputMap` (`:122-124`) gains
  `'chapter-summary-regen': { chapterId: string }`, so `runPipeline`
  requires the input at its call site.
- The four mutating pipelines' `blockedBy` gain it: `per-turn.ts:605`,
  `periodic-classifier.ts:427`, `chapter-close.ts:45` and
  `suggestion-refresh.ts:262`. The five tests pinning those arrays
  change with them: `lib/pipeline/definitions/per-turn.test.ts:209`,
  `lib/actions/turns/submit-turn.test.ts:119`,
  `lib/pipeline/definitions/chapter-close.test.ts:253`,
  `lib/pipeline/definitions/periodic-classifier.test.ts:2291` and
  `lib/pipeline/definitions/suggestion-refresh.test.ts:218`.
- **The declaration,** in a new
  `lib/pipeline/definitions/chapter-summary-regen.ts`, registered by
  `ensureChapterSummaryRegenPipelineRegistered()`, idempotent, called at
  each start as suggestion refresh's is
  (`lib/actions/suggestions/refresh-suggestions.ts:24`). Nothing chains
  to the kind, so boot doesn't register it and `lib/boot/bootstrap.ts`
  is not edited. As canon's V1 declaration:
  - one phase, `chapter-metadata` (`CHAPTER_SUMMARY_REGEN_PHASE`),
    resolving `{ target: 'lore-mgmt' }` with no `requires`, so a model
    flagged off for tool calling passes pre-flight;
  - `affordance: 'pill-and-banner'`, `gateBehavior: 'hard-gate'`;
  - no `interruptible`, `runSlot`, `chainsTo`, hook or `anchorMode`
    (it takes Milestone 7b's `head-entry` default);
  - `blockedBy`: `per-turn`, `periodic-classifier`, `chapter-close`,
    `chapter-summary-regen`, `suggestion-refresh`.
- `chapterSummaryRegenInputs(inputs: unknown)` returns
  `{ chapterId }` or null. The phase fails `phase-logic` on null; the
  banner reads the chapter through it.

### Progress for the banner

- `MetadataProgress`, `Readonly<{ part; total; stage }>` with `stage`
  `'part' | 'merge'`, beside `CloseProgress` in
  `lib/stores/generation/generation.ts` (`:15-20`). `RunState`
  (`:22-46`) gains `metadataProgress?`. `generationStore.setMetadataProgress(runId, progress)`
  stores a copy of the run with it, a no-op for an unknown run, as
  `setCloseProgress` does (`:357-364`).
- `PhaseEmittedEvent` (`lib/pipeline/types.ts:87-94`) gains canon's
  `metadata_progress`, `({ type: 'metadata_progress' } & MetadataProgress)`.
- `handleEvent` (`lib/pipeline/runtime/orchestrator.ts:204-266`) sets it
  in a branch beside `close_task_start`'s (`:247-250`), and the bus
  forwards it as it does every event.
- `setMetadataProgress` joins `CLOSE_PROGRESS_MUTATORS`
  (`eslint.config.js:55-58`), so only `lib/pipeline/runtime/**` calls it.

### The metadata call, parameterised (C6)

The four close-only places become one argument and one option. The
close's values are today's literals, so its calls, failures, logs and
events don't change.

```ts
export type MetadataCallSite = {
  /** Every call's phaseName, and a failure's. */
  phaseName: string
  /** The prefix of a failure's detail. */
  label: string
  /** resolveLeadLogged's site. */
  leadSite: string
  /** Yield metadata_progress before each part call and before the merge. */
  progress: boolean
}
```

- Both sites are exported constants of
  `lib/pipeline/definitions/chapter-close-metadata-call.ts`, beside the
  type, since 7c.4's `chapter-render-parity.test.ts` imports both:
  - `CLOSE_METADATA_SITE`: `CLOSE_PHASE.metadata` (`:136`),
    `'chapter-close'` (`:98`), `'chapter-close-metadata'` (`:104`),
    `progress: false`;
  - `REGEN_METADATA_SITE`: phase name `chapter-metadata`, label and lead
    site `chapter-summary-regen`, `progress: true`.
- `readMetadataInputs(ctx, site, previous?)` (`:93-119`). `site.label`
  and `site.leadSite` replace `:98` and `:104`. With no `previous`, the
  previous summary is the latest chapter's (`:111`), the close's case.
  With `{ before: sequenceNumber }` it is the summary of the branch's
  chapter with the highest `sequenceNumber` below that one in
  `chaptersStore`, or null. It stays one synchronous section with its
  `storesHoldBranch` check, and keeps its one settings read,
  `ctx.runSettings.appSettings` (`:100`): parameterised, not forked
  (C6).
- `metadataCall` (`:128-146`) takes `site.phaseName` where `:136` names
  `CLOSE_PHASE.metadata`.
- `requestChapterMetadata(ctx, range, parts, inputs, site)`
  (`:153-193`). With `site.progress` and more than one part, it yields
  `{ type: 'metadata_progress', part, total, stage: 'part' }` before
  each part's call (`part` from 1, `total` the part count), and
  `{ stage: 'merge', part: total, total }` before the merge. A single
  part yields none. The cancel polls, templates, schemas and context
  builders are untouched, so the regen renders exactly what a close
  does (C7).

### The part cut, shared (C8)

- `cutRerunParts` (`chapter-close-metadata.ts:81-107`) splits. An
  exported `cutChapterRangeParts(ctx, range, config, site)` resolves
  the window (`closeWindowTokens`), reads the range's rows
  (`readCloseRangeEntries`), fails `phase-logic` on an empty range under
  `site.phaseName` with a `site.label` detail, and returns the cut
  (`cutChapterParts`, `lib/chapters/cut-parts.ts:47`) over each row's
  `contentTokens ?? 0`. It writes no intermediate.
- `cutRerunParts` calls it and keeps its own two writes,
  `setCloseModelConfig` (`:98`) and `setCloseParts` (`:105`). The
  close's parked config stays where Slice 7c.5 reads it, and the re-run
  still returns before `nextSequenceNumber` (`:145`), where Slice 7b.1
  records the close's summary.
- `closeWindowTokens` (`:31-49`) takes an optional `phaseName`,
  defaulting to `CLOSE_PHASE.metadata`; no existing caller passes one.

### The run's phase

`summaryRegenPhase` runs canon's steps (Inputs and chapters closed in
parts) under `REGEN_METADATA_SITE`.

- **The target.** It reads the `chapters` row by branch and id from
  SQLite. A missing row fails `phase-logic`
  (`chapter-summary-regen: chapter <id> not found`).
- **The run summary.** On reading the row it records
  `{ kind: 'chapter-summary-regen', chapterId, sequenceNumber }` through
  `turnCaptureSink.recordSummary(ctx.actionId, …)`, so a run that then
  fails still names its chapter.
- **The inputs.**
  `readMetadataInputs(ctx, REGEN_METADATA_SITE, { before: row.sequenceNumber })`:
  the preceding chapter's summary, the current threads, the open story's
  mode and narration, the lead and names from the branch's stores, and
  lore-mgmt's config: the run's settings snapshot with the open story's
  override. Lead marks walk each entry's stamp, as a close's do. The
  store reads run in their own synchronous section after the row read,
  which is what the function's rule asks
  (`chapter-close-metadata-call.ts:89-92`).
- **No live settings.** The phase's file imports no `appSettingsStore`:
  `eslint.config.js:386-416` bans it under `lib/pipeline/definitions/`.
  An App Settings edit made mid-run reaches the next run, never this
  one's later calls.
- **The parts.** `cutChapterRangeParts` on the row's range and the
  inputs' config, so on the window of the model that config resolves,
  not on the parts the close cut; an empty range fails `phase-logic`.
  Then `requestChapterMetadata` with the same site. A cancel returns
  `aborted`, a failed call `failed`.
- **The no-op guard.** The normalized `{ title, summary, theme, keywords }`
  equal to the row read at the start, keywords in order, completes the
  phase with nothing emitted.
- **The write.** After an abort check, one `delta_emitted`
  `updateChapter` with `source: 'lore_agent'` and `entryId` the row's
  `endEntryId`. Its patch holds only the fields that differ, as a
  Timeline save's does (`lib/actions/chapters/save-chapter.ts:17`). The
  handler flips `embedding_stale` when `summary` or `theme` changed
  (`lib/actions/chapters/register.ts:109-116`,
  `lib/db/embeddings/stale.ts:46`), not on a title-only change.
- **Untouched:** `close_report`, `token_count`, `closed_at`, every
  entry's `chapter_id`, lore and world state.

### The write's source

- **`lore_agent`, never `chapter_close`.** This is load-bearing.
  `shapedChapterId` (`lib/actions/delta/rerun-journal.ts:302-315`)
  reads a group whose every delta is `chapter_close`, with no `chapters`
  create, anchored on a chapter's end entry, as a re-run whose journal
  is gone, and `planWriteBack` (`:411-428`) then undoes the chapter's
  close when that group reverses. A regen sourced `chapter_close` would
  match it, so its CTRL-Z, Cancel or failure would undo the close.
  `readChapterCloseGroups` (`lib/actions/chapters/close-groups.ts:17-28`)
  would also count it as a close group, and `describeUndoGroup` would
  name it a re-run (`lib/undo/describe.ts:138`).
- Under `lore_agent` every reversal of the group goes the ordinary way.
  A re-run's journal survives a regen and its reversal, since no journal
  covers the chapter's own row (`lib/actions/delta/journal-drop.ts:7-12`).

### Undo and redo

- `UndoDescription` (`lib/undo/describe.ts:20-30`) gains
  `{ kind: 'summaryRegen'; seen: false; chapterId: string }`.
  `describeUndoGroup` returns it for a `lore_agent` group with a
  `chapters` update and no create, after the `chapter_close` rule and
  before the user-group rule, canon's table order. Any other
  `lore_agent` group stays `latest`.
- `components/reader/undo-copy.ts`: `SENTENCES` gains `summaryRegen` in
  all five places (menu, title, notice, redo menu, redo notice), and
  the exhaustive `phraseOf` (`:140-171`) maps it by chapter number as
  it maps `close`. `locales/en/reader.json` gains
  `undo.menu.summaryRegen` (`Undo regenerating chapter {{number}}'s summary…`),
  `undo.title.summaryRegen` (`… summary?`), `undo.notice.summaryRegen`
  (`Undid regenerating …`), `undo.redoMenu.summaryRegen`
  (`Redo regenerating …`) and `undo.redoNotice.summaryRegen`
  (`Redid regenerating …`).
- The confirm's body is the generic row list, since `CLOSE_KINDS`
  (`components/reader/use-reader-undo.tsx:66`) doesn't hold the kind;
  redo works as it does for any group.

### Starting a regeneration

- `startChapterSummaryRegen(branchId, chapterId, ctx)` in a new
  `lib/actions/chapters/regenerate-summary.ts`, exported from
  `lib/actions`. In one synchronous section before the run reserves, as
  `startCloseChain` takes its refusals (`close-chain.ts:103-112`): the
  branch must be the open story's (`BRANCH_NOT_OPEN`), not held until a
  restart (`RERUN_HELD`), and not busy (`MANUAL_CLOSE_REFUSAL.busy`):
  `isStoryBusy`, or a turn body still writing, as the re-run's parent
  check reads them (`close-rerun.ts:479`). Then pre-flight against the open
  story's settings (`runPreflight`, `preflightSnapshot(open.settings)`),
  which returns a `PreflightFailedStart` before any run or marker
  exists. Then `runPipeline` with `inputs: { chapterId }`.
- No refusal for a close owed on the open region (canon). None while an
  embedder swap is pending or the classifier hold is up either (the
  developer's decision at promotion): canon disables the button only in
  flight or while the branch is held until restart, the regen embeds
  nothing, and it writes only what a Timeline save writes, which
  refuses neither. The switch keeps a flip made under it
  (Implementation notes).
- Its result: a refusal, a pre-flight failure, `aborted`, `failed` with
  its error, or a commit resolved into `updated` or `unchanged` by
  whether the run's action id left a delta on the branch, one read after
  the commit.
- `loreModelOf` (`lib/actions/chapters/close-rerun.ts:290-296`) is
  exported for the confirm's model line; the re-run's preview keeps
  calling it.

### The chrome (C6)

Every site below compiles unchanged today and does the wrong thing.

- **The banner's selector.** `selectBannerRun(txState, scope)` beside
  `selectMemoryRun` (`lib/stores/generation/generation.ts:466-476`):
  the scope's pass or close as `selectMemoryRun` finds it, else its
  `chapter-summary-regen` run. `useMemoryRunBanner`
  (`components/compounds/use-memory-run-banner.ts:98-100`) selects
  through it. `selectMemoryRun` stays as it is, with its callers in
  `lib/actions/story-entries/undo.ts:122` and `operational.ts:327`.
- **The banner's labels.** `bannerLabel` (`:71-78`) returns null for an
  unknown kind, which hides the banner even when selected. For the kind
  it reads `chrome.memoryBanner.regenerating`
  (`Regenerating chapter {{number}} summary…`) with no progress yet,
  `regeneratingPart` (`…: part {{part}} of {{total}}…`) on a `part`
  stage, and `regeneratingMerge` (`…: merging parts…`) from the merge
  event to the end. The number is the run's chapter in `chaptersStore`.
  No `Before your turn` form: it never runs under a Send.
- **The banner's Cancel.** For a run with no `interruptible`, `onCancel`
  calls `awaitRunTerminal(run.kind, run.branchId, 'cancel')`
  (`generation.ts:481-492`), as `cancelSendRun` does
  (`components/reader/send-run.ts:38-42`). `interruptMemoryRuns` (`:109`)
  filters on `interruptible` and would abort nothing
  (`generation.ts:495-501`); a pass or close keeps it.
- **The banner's end.** No done state. When the run leaves the store the
  banner falls back to a held close result (`:112-123`), which the regen
  leaves alone: it writes neither `closeResult` nor the chapter's report.
- **The reader pill's run.** `pillRunOf` (`send-run.ts:28-30`) falls back
  to `selectBannerRun`. `cancelPillRun` (`:88-93`) then ends it through
  `cancelSendRun`'s `awaitRunTerminal` arm.
- **The reader pill's phase.** `PILL_PHASE_BY_RUN_KIND`
  (`components/reader/generation-phase.ts:17-21`) gains the kind as
  `regenerating-summary`; without it `readerPillPhase` reads the run as
  generating narrative (`:44-49`).
- **The pill.** `GenerationPhase`
  (`components/compounds/generation-status-pill.tsx:12-19`) gains
  `regenerating-summary`, blocking in `PHASE_APPEARANCE` (`:23-34`).
  `phaseCopy` reads `regenerating summary…`
  (`chrome.generationStatusPill.phase.regeneratingSummary`) and
  `cancelCopy` (`:92-106`) `Cancel summary regeneration`
  (`chrome.generationStatusPill.cancelSummaryRegen`).
- **The blockers table.** `RUN_BLOCKERS`
  (`components/reader/system-entry-actions.tsx:402-408`) gains the kind,
  so a pass Retry, close Retry or manual close it refuses toasts
  `Unavailable while generating.`, not the entry's own line.
- **Story Settings' and the Timeline's gate reason.**
  `generationGateReason`
  (`components/story-settings/generation-run.ts:109-120`) maps the kind
  to `generationGate.summaryRegen`, canon's
  `Regenerating chapter summary. Cancel to edit.` `pillRun`'s order
  already picks a hard-gate run that isn't interruptible (`:42-48`) and
  its Cancel already uses `awaitRunTerminal` (`:96-101`). The reader's
  tooltips and its head-reversal reason go through the same function
  (`app/reader-composer/[branchId].tsx:873-886`), and so do its branch
  switch's and branch delete's refusals.
- **Story Settings' and the Timeline's pill phase.**
  `StorySettingsGenerationPhase` (`:20-24`) and
  `storySettingsGenerationPhase` (`:164-169`) map the kind to
  `regenerating-summary`. World and Plot get it through `storyPillPhase`.
- **Unchanged, checked:** the root outcome toasts
  (`hooks/use-memory-run-outcomes.ts:23-29,75-84`) post nothing for the
  kind, since its start posts its own; `isUserEditBlocked` and
  `isHeadReversalBlocked` already hold a hard-gate run that isn't
  interruptible (`generation.ts:91-108`), so undo, edits, Send and head
  reversals wait. The guards that count any run on the story need no
  entry for the kind either:
  - **Leaving.** The leave guard and an in-story route opening another
    story ask while `isStoryBusy` holds
    (`hooks/use-story-leave-guard.ts:24-26`,
    `hooks/use-open-route-story.ts:50-56`). `Cancel & leave` ends a
    regen through `cancelStoryRuns` (`generation.ts:517-531`), and its
    cancelled toast shows on the screen the user left for. App Settings
    and the Diagnostics Hub open above a running regen without asking.
  - **The embedder.** A switch, a re-index or a relabel is refused while
    a regen runs (`lib/embedder-swap/app-deps.ts:272`), and removing a
    local model the story uses is refused with the story `generating`
    (`lib/embedder-swap/remove-local-model.ts:141-147`). The drain waits
    for the run to end, then embeds the row it flagged
    (`lib/boot/bootstrap.ts:110-115`).
  - **The reader's failure copy and fixes.** The worker vocabularies,
    `FIX_LABEL` and `profileFixSlot`
    (`components/reader/system-entry-actions.tsx:138-145,314-341,595-600`)
    serve system entries, and a regen writes none.

### The Timeline

- **The button.** `ChapterCardProps` (`chapter-card.tsx:38-57`) gains
  `onRegenerate`. The `regenerate` entry (`:87-93`) is live on every
  closed card, disabled with `blockedReason`, which is the route's gate
  reason and carries the hold until restart
  (`generation-run.ts:152-156`). It stays an `OverflowMenu` entry with no
  `opensSheet` on phone, as `Re-run close…` is.
  `chapters:actions.regenerateLandsLater` goes.
- **The dirty card.** The route
  (`app/chapter-timeline/[branchId].tsx:179-197`) wires
  `onRegenerate` through `guard`, the Timeline's Save, Discard or
  Cancel, so a Save commits the draft as its own `user_edit` group
  before the confirm opens. The route's other lines this slice adds are
  the confirm's hook beside the delete confirm's (`:95-115`) and its
  render beside the delete confirm's (`:218-230`). It leaves the
  Actions menu's props (`:144-149`) to Slice 7c.2.
- **The confirm.** `ChapterRegenerateConfirm` in
  `components/chapters/chapter-regenerate-confirm.tsx`, an
  `AlertDialog` with props only: `open`, `chapterNumber`,
  `model: string | null`, `tokens`, `blockedReason?`, `onCancel`,
  `onConfirm`. Title `Regenerate chapter <N>'s summary?`; canon's body,
  `The AI` in the model's place when it is null; `tokens` is the row's
  `tokenCount`, in full. Canon draws the close-time count there,
  though the cut reads current sizes; this keeps canon. `Cancel`
  secondary, `Regenerate` primary and disabled with `blockedReason`;
  Esc cancels.
- **Its hook.** `useChapterRegenerateConfirm`, route-local as
  `useChapterDeleteConfirm` is (Implementation notes): `open(row)` takes the
  model from `loreModelOf(open.settings)`; losing focus dismisses it,
  and the route renders it only while focused, as it does the delete
  confirm (`[branchId].tsx:218-219`). `Regenerate` closes the confirm
  at once, then starts.
- **The toasts.** `runSummaryRegen` in
  `components/chapters/run-summary-regen.ts` starts the run and toasts
  its end, from whatever surface the user is on by then, as
  `runCloseRerun` does. A pure `summaryRegenNotice(result, chapterNumber)`
  maps each result, as `rerunEndNotice` does
  (`components/chapters/run-close-rerun.ts:84-104`):
  - pre-flight failure: error, naming lore-mgmt's issue, from
    `SUMMARY_REGEN_RESOLVER_COPY`, one key per `ResolveFailureKind`
    (`lib/ai/resolve-model.ts:40`, five of them), held exhaustive by
    `satisfies Record<ResolveFailureKind, string>`, as the reader's turn
    and pass maps are held
    (`components/reader/system-entry-actions.tsx:108-123`). It doesn't
    reuse the close's copy, whose lines open `Chapter close failed:`. A
    `tool-calling-off` failure can't occur, since the phase requires no
    capability; the type still admits it, and it reads as the failed
    toast below;
  - `updated`: success, `Chapter <N> summary regenerated.`;
  - `unchanged`: info, `Chapter <N> summary unchanged.`;
  - `aborted`: info, `Summary regeneration cancelled. Chapter <N> is as it was.`
    A Cancel that lands after the commit gets the commit's toast;
  - `failed`: warning, `Couldn't regenerate chapter <N>'s summary.` with
    the error detail's first line, as the re-run's notice adds it, and
    without it when that line is empty. No toast here carries a fix
    action, as none of the re-run's does;
  - refusals: `reader:actions.blockedWhileGenerating` for busy or a
    blocking kind, `generationGate.rerunHeld` for `RERUN_HELD`, and a
    `chapters:regenerateNotice.startFailed` otherwise;
  - a start that throws, on a failed marker insert for one
    (`lib/pipeline/runtime/orchestrator.ts:175-178,704-707`): an error
    log and the `startFailed` toast, as `runCloseRerun` does
    (`components/chapters/run-close-rerun.ts:218-235`). The confirm has
    closed by then and nothing else would say so.
- **The card refreshes in place.** The delta patches `chaptersStore`
  (`register.ts:145`), and the clean row session refreshes untouched
  fields on a change to its own row
  (`hooks/use-row-save-session.ts:268-301`). The expanded card shows the
  new fields, stays expanded and stays clean.

### The run summary (C6)

- The phase's record call is above. If Slice 7b.1 has landed, this
  slice uses its type and sink method as built.
- If it hasn't, this slice builds them whole, to 7b's C1:
  `TurnCaptureSummary` in `lib/diagnostics/types.ts` with canon's five
  variants; `TurnCapture.summary?`; the kind comment (`:42`) naming
  `chapter-summary-regen`;
  `turnCaptureSink.recordSummary(actionId, summary)` replacing the
  capture's summary and doing nothing for a capture that isn't resident,
  the gate off included (the sink's `update`,
  `lib/diagnostics/sinks/turn-capture-sink.ts:8-16`); and
  `TurnCaptureSummary` exported from `lib/diagnostics/index.ts`. It writes
  only its own site.

### Recovery

- `runLine` (`lib/recovery/copy.ts:13-32`) gains the kind, with canon's
  lines as `crashRecovery.chapterSummaryRegenNamed` and `…Unnamed`. Boot
  recovery reverses the orphan by its action id and needs no kind of its
  own (`lib/pipeline/runtime/recovery.ts`).

### Canon and docs this PR edits

- `docs/memory/chapter-close.md` → Regenerating a chapter summary, the
  no-op guard bullet: the flag flips when `summary` or `theme` changed,
  not `title` or `summary`, as `retrieval.md`, `data-model.md` and the
  code have it (milestone Open questions).
- `docs/memory/retrieval.md` → What gets embedded per type, the Chapter
  row: a summary regeneration re-embeds, as a user edit does.
- `docs/ui/patterns/generation-status-pill.md` → Compound API: the
  reader derives a summary regeneration's phase by its kind, as it does
  a close's and a pass's.
- `docs/ui/component-inventory.md`: the ChapterCard row (`onRegenerate`;
  the button live), a shipped row for `ChapterRegenerateConfirm`, and
  the MemoryRunBanner row (the three regen labels and their Cancel).
- `docs/ui/patterns/toast.md` → Used by: Chapter Timeline, a summary
  regeneration's end. Updated, success; unchanged or cancelled, info;
  failed, warning; a pre-flight failure or a start that failed, error. No
  action.
- `docs/parked.md` → Display translation, its note on the two rules that
  pick the pill's run: the reader's fallback is `selectBannerRun`, and the
  two rules agree on a summary regeneration only because that fallback
  names its kind.
- **Not this PR:** the run's phases, which canon already gives as one.
  `generation-pipeline.md`'s `PipelineInputMap` text becomes true with
  this slice and needs no edit.

## Scope: out

- Translating the new title and summary:
  [parked](../../../../parked.md#display-translation).
- The close, its re-run and a chapter's delete: shipped. This slice adds
  only tests of how they meet a regen.
- A close's conversations, shared tools and lore cap:
  [Slice 7c.5](./05-close-conversations-lore-cap.md). The close's
  parked config line stays where it is.
- Reconcile's embed bound: [Slice 7c.6](./06-periodic-pass-window.md).
- The other four summary sites: Milestone 7b's Slice 7b.1. The
  inspector's `ch. <seq>` formatting: its Slice 7b.6.
- The bundled pack guard and its parity tests:
  [Slice 7c.4](./04-bundled-pack-guard.md). No template changes here.
- The metadata call's per-attempt bound and the run's settings snapshot:
  shipped, and used as they stand.
- History's prose for a chapter row: Milestone 7b's Slice 7b.3.
- Steering a regeneration, or comparing the old and new metadata: not
  in canon.

## Acceptance criteria

**The kind (C6)**

1. `lib/pipeline/definitions/chapter-summary-regen.test.ts`: the
   registered pipeline has the kind, one phase `chapter-metadata`
   resolving `lore-mgmt` with no `requires`, `pill-and-banner`,
   `hard-gate`, no `interruptible`, `runSlot`, `chainsTo` or
   `anchorMode`, and `blockedBy` equal to canon's five kinds.
2. The five tests named in Scope expect the kind in their arrays, and
   each fails when the kind is removed from its own declaration
   (mutation-checked).
3. `pnpm typecheck` passes with a new
   `lib/pipeline/__tests__/summary-regen.typecheck.ts`, beside
   `blocked-by.typecheck.ts`, that holds a policy naming
   `chapter-summary-regen` and a `@ts-expect-error` on a
   `runPipeline('chapter-summary-regen', …)` call without `inputs`.
4. Same test file: with lore-mgmt's model flagged off for tool calling,
   `runPreflight` on the pipeline returns null; with lore-mgmt
   unassigned it returns a `config-resolver` error whose `phaseName` is
   `chapter-metadata`.

**Progress**

5. `lib/pipeline/__tests__/orchestrator.happy.test.ts`: a stub phase
   yielding `metadata_progress` sets the run's `metadataProgress`, and
   the bus receives the event. `lib/stores/generation/generation.test.ts`:
   `setMetadataProgress` does nothing for an unknown run.
6. `lib/stores/__tests__/generation-mutators-lint.test.ts` flags
   `setMetadataProgress` everywhere `setCloseProgress` is flagged, and
   leaves the orchestrator alone.

**The metadata call and the cut (C6, C8)**

7. `lib/pipeline/definitions/chapter-close-metadata-call.test.ts`: the
   close's existing cases pass with only the site argument added to
   their calls (`git diff main` on the file changes no expected value).
   New cases: with `{ before: n }`, `readMetadataInputs` returns chapter
   `n - 1`'s summary on a branch that also holds chapter `n + 1`, and
   null for chapter 1; a three-part request with `progress` yields part
   1, 2, 3 and then merge, each before its call; without `progress` it
   yields none. Under `REGEN_METADATA_SITE`, the branch-not-loaded
   failure's detail starts `chapter-summary-regen:`, and a call whose
   model isn't configured fails with a `config-resolver` error whose
   `phaseName` is `chapter-metadata`.
8. `lib/pipeline/definitions/chapter-close-metadata.test.ts`:
   `cutChapterRangeParts` leaves `intermediates` unchanged, and under
   `REGEN_METADATA_SITE` an empty range fails `phase-logic` with
   `phaseName` `chapter-metadata` and a `chapter-summary-regen:` detail;
   a re-run's metadata phase still parks the model config and the parts,
   makes no metadata call and emits no `createChapter`.

**The run**

9. `chapter-summary-regen.test.ts`, through the pipeline harness on a
   migrated database: regenerating chapter 2 of 3 with a reply that
   differs writes one delta, `updateChapter`, `source = 'lore_agent'`,
   `entry_id` the chapter's end entry, under the run's action id, its
   patch holding only the differing fields. `close_report`,
   `token_count`, `closed_at` and every entry's `chapter_id` are
   unchanged.
10. Same file: regenerating the latest chapter renders a prompt that
    holds the previous chapter's summary and not its own.
11. Same file: on a lore-mgmt window that cuts the chapter in three
    parts, the run makes three part calls and one merge, and the bus
    carries `metadata_progress` part 1, 2, 3 and merge in that order.
12. Same file: a reply equal to the stored row emits no delta and the
    run completes.
13. Same file, with the drain held off: a title-only change leaves
    `embedding_stale` as it was; a summary change sets it to 1.
14. Same file: a missing chapter and an empty range each fail
    `phase-logic` with no delta; a call failing after its retries fails
    the run with the row unchanged; a Cancel during a held part call
    ends `aborted` with the row unchanged, no deferral recorded and no
    system entry.

**The source and undo**

15. `lib/actions/delta/rerun-journal.test.ts`: for a regen's group,
    `closeUndoneBy` returns null and `rerunWriteBack` returns `none`.
    The same group with its source set to `chapter_close` returns
    `undone`, which pins the trap.
16. `lib/undo/describe.test.ts`: a `lore_agent` group with a `chapters`
    update and no create describes as `summaryRegen` with its chapter
    id; a `lore_agent` group without one stays `latest`; the close and
    re-run cases are unchanged.
17. `components/reader/undo-copy.test.ts`: `summaryRegen` reads
    `Undo regenerating chapter 2's summary…` in the menu, with its own
    title, notice, redo menu and redo notice; a chapter that can't be
    read falls to `the latest change`.
18. `lib/actions/chapters/regenerate-summary.test.ts`: after a Timeline
    save and then a regen of the same chapter, `undoLastAction` restores
    the saved version, and `redoLastAction` puts the regenerated fields
    back.

**Interplay (canon's delete, re-run and crash bullet)**

19. `lib/actions/story-entries/undo-rerun.test.ts`: a re-run commits,
    then a regen; CTRL-Z undoes the regen, and a second CTRL-Z undoes
    the re-run with its journal written back. A regen cancelled after a
    re-run leaves the re-run's journal row in place.
20. `lib/actions/chapters/regenerate-summary.test.ts`: deleting the
    latest chapter after a regen of it removes the regen's delta with
    the chapter row, and the delete preview's counts equal those without
    the regen.
21. Same file: re-running the latest chapter's close after a regen
    leaves its title, summary, theme and keywords as the regen wrote
    them.
22. Same file: a rollback to the chapter's end entry keeps the regen's
    delta; one into the chapter sweeps it with the chapter row.
23. `lib/pipeline/__tests__/recovery.test.ts`: an open
    `chapter-summary-regen` marker with its delta reverses at boot and
    restores the row. `lib/recovery/copy.test.ts`: its named and unnamed
    lines read canon's copy.

**Starting**

24. `lib/actions/chapters/regenerate-summary.test.ts`: the start refuses
    a branch that isn't open, a held branch and a busy story (a pending
    turn, and a re-run's pending mark with its `pendingRerun` set),
    writing no `pipeline_runs` row. A pass in this story refuses it as
    `story-busy`, its own check, and a pass on another story's branch as
    `periodic-classifier`, the orchestrator's. With lore-mgmt unassigned
    it returns `preflight-failed` and writes no marker. With an embedder
    swap pending, and with the classifier hold up, it starts. It
    resolves a commit as `updated` or `unchanged`.
25. Same file, with a regen held mid-call, each refuses and starts no
    run: `submitTurn` with no work owed, `Run classifier now` and a
    suggestion refresh with `chapter-summary-regen`, the orchestrator's
    refusal; a manual close with `story-busy`, its own check
    (`lib/actions/chapters/close-chain.ts:107-109`); `removeChapter`
    with `in-flight` (`lib/actions/chapters/remove-chapter.ts:35`); a
    re-run's start with `story-busy`. `cancelStoryRuns`, the story-leave
    dialog's cancel, ends that regen `aborted` with the row unchanged.

**The chrome, one criterion per site (C6)**

26. Banner selector, `lib/stores/generation/generation.test.ts`:
    `selectBannerRun` returns a regen run on the scope's branch, nothing
    for a regen on another branch, and a pass or close as
    `selectMemoryRun` does; `selectMemoryRun` still returns nothing for
    a lone regen run.
27. Banner labels, `components/compounds/memory-run-banner.test.tsx`:
    with no progress `Regenerating chapter 2 summary…`; on part 2 of 3
    `Regenerating chapter 2 summary: part 2 of 3…`; on merge
    `Regenerating chapter 2 summary: merging parts…`.
28. Banner Cancel, same file: Cancel on a regen aborts its controller
    through `awaitRunTerminal` and records no deferral; Cancel on a pass
    still interrupts and defers it.
29. Banner end, same file: a held close result shows again once the
    regen leaves the store.
30. Reader pill's run, `components/reader/send-run.test.ts`: `pillRunOf`
    returns a lone regen run, and `cancelPillRun` aborts it.
31. Reader pill's phase, `components/reader/generation-phase.test.ts`:
    `readerPillPhase` gives `regenerating-summary` for the kind in its
    `chapter-metadata` phase.
32. The pill, a play in
    `components/compounds/generation-status-pill.stories.tsx`: the tag
    reads `regenerating summary…` and its popover's action
    `Cancel summary regeneration`.
33. Blockers table, `components/reader/system-entry-actions.test.tsx`:
    `retryRefusalText('chapter-summary-regen', …)` is
    `Unavailable while generating.`
34. Gate reason, `components/story-settings/generation-run.test.tsx`:
    `generationGateReason(true, 'chapter-summary-regen')` is
    `Regenerating chapter summary. Cancel to edit.`;
    `useStoryGenerationGate` over a lone regen reports that reason and
    the kind, and its `cancelPillRun` aborts the run.
35. Pill phase, same file: `storyPillPhase('chapter-summary-regen')` is
    `regenerating-summary`.
36. Root toasts, `hooks/use-memory-run-outcomes.test.tsx`: a regen's
    `run_complete` posts nothing, whatever its outcome.

**The Timeline**

37. `components/chapters/chapter-card.stories.tsx`: `Regenerate summary`
    is enabled on the latest card and an earlier one and calls
    `onRegenerate`, is disabled with the gate's reason when
    `blockedReason` is set, keeps canon's order, and does the same as a
    phone menu entry. `grep -rn regenerateLandsLater locales components`
    prints nothing.
38. `components/chapters/chapter-regenerate-confirm.stories.tsx`: the
    title, the body with the model and `12,140 tok`; with no model the
    body says `The AI`; `Regenerate` disabled with its reason; Esc calls
    `onCancel`.
39. `components/chapters/use-chapter-regenerate-confirm.test.tsx`: losing
    focus dismisses it; `Regenerate` closes it before the start
    resolves.
40. `components/chapters/run-summary-regen.test.ts`: each result maps to
    canon's toast and severity, each refusal to its copy, and each
    `ResolveFailureKind` to a line of `SUMMARY_REGEN_RESOLVER_COPY` naming
    lore-mgmt, none of them the close's; a `runPipeline` that rejects logs
    one error and shows the `startFailed` toast.
41. `components/chapters/use-chapter-row-session.test.tsx`: a store
    patch of the expanded, clean row's four fields refreshes the form,
    which stays clean on the same row.
42. `e2e/tests/chapter-summary-regen.spec.ts`, desktop, the hero seed on
    the mock LLM, asserting the database:
    - A dirty chapter 2 card's `Regenerate summary` raises the leave
      dialog; Save commits the draft and opens the confirm, which names
      the model and the token count.
    - With the metadata call held, the Timeline's pill reads
      `regenerating summary…` and the banner
      `Regenerating chapter 2 summary…`. In the reader the banner shows
      and Send is disabled with the regen's tooltip; the banner's Cancel
      ends the run, toasts the cancel copy and leaves the row unchanged.
    - With new metadata the run toasts `Chapter 2 summary regenerated.`,
      writes one `lore_agent` delta on the end entry, and its prompt
      holds chapter 1's summary and not chapter 2's. The reader's
      CTRL-Z confirm reads `Undo regenerating chapter 2's summary?`, and
      Undo restores the version saved in the first step.
    - With the stored metadata as the reply, it toasts
      `Chapter 2 summary unchanged.` and writes no delta.

**The run summary, both ways (C6)**

43. If Slice 7b.1 hadn't landed:
    `lib/diagnostics/types.ts` holds `TurnCaptureSummary` with five
    variants and `TurnCapture.summary?`; `lib/diagnostics/index.ts`
    exports the type;
    `lib/diagnostics/sinks/turn-capture-sink.test.ts` shows
    `recordSummary` replacing a resident capture's summary and doing
    nothing for an unknown id and with the gate off. If it had landed,
    those lines are as it built them, unedited by this PR.
    Either way, `chapter-summary-regen.test.ts` with the gate on shows
    the regen's capture holding
    `{ kind: 'chapter-summary-regen', chapterId, sequenceNumber }`,
    also for a run that then fails.

**The pairs**

44. Slice 7c.5: if it has landed, `cutRerunParts` still makes both
    `setCloseModelConfig` and `setCloseParts` calls after this slice's
    helper, `closeMetadataPhase` keeps its own `setCloseModelConfig`
    (`chapter-close-metadata.ts:138` today), no close intermediate is
    written by the regen, `chapter-close.test.ts` keeps 7c.5's cases
    beside this slice's pinned array, and 7c.5's tests pass unedited.
45. Slice 7c.6: if it has landed, `periodic-classifier.ts` keeps its
    `embedBreaker` in the pass's `deps` and this slice changes only the
    `blockedBy` literal (`:427` today); `per-turn.test.ts` keeps its
    assertion at `:2907`.
46. Slice 7c.4: if it has landed, the regen renders the three chapter
    metadata templates through the unchanged builders, so it adds no
    `TEMPLATE_VARIABLES` entry, and 7c.4's
    `lib/pipeline/definitions/chapter-render-parity.test.ts` passes on
    the parameterised call, for a close (`CLOSE_METADATA_SITE`) and for
    a regen (its site and `{ before }`), with its assertions unchanged.
47. The per-attempt bound: its cases in
    `chapter-close-metadata-call.test.ts` (`:682-735`, `:936-994`) keep
    their assertions and pass with the close's site argument.
48. The run's settings: `readMetadataInputs` still reads
    `ctx.runSettings` once, `PhaseContext` and the orchestrator keep
    their `runSettings` threading, `pnpm lint` passes with no exemption
    for the regen's file, and its tests build contexts with
    `phaseContextFor` (`lib/pipeline/__tests__/phase-context.ts`). In
    `chapter-summary-regen.test.ts`, an App Settings write that moves
    lore-mgmt to another model during the first of three part calls
    leaves the later calls and the merge on the first model.
49. Slice 7b.1: if it has landed, `per-turn.ts`'s `definePipeline`
    literal keeps `anchorMode: 'produced-entry'` beside the widened
    `blockedBy`; `handleEvent` keeps 7b.1's produced-entry check beside
    the new `metadata_progress` branch; the close's summary record after
    `nextSequenceNumber` stays in `closeMetadataPhase`, past the
    re-run's return; `eslint.config.js` keeps 7b.1's narrowed
    `no-console` override beside this slice's added name and, if Slice 7b.2 has landed, its edit to
    the settings-store rule; and 7b.1's capture tests pass unedited.
    With the gate on, the regen's capture anchors at the head entry.
50. Slice 7b.3: if it has landed, `undo-copy.test.ts`,
    `use-reader-undo.test.tsx` and the `undo-confirm` story plays keep
    7b.3's assertions unedited, with this slice's `summaryRegen` cases
    added beside them. If 7b.3 is still open, it rebases (C8).
51. Slice 7c.2: if it has landed, the Timeline's `AppActionsMenu` keeps
    `gateReason` as its own prop and `closeChapter={{ branchId, canClose }}`
    (`app/chapter-timeline/[branchId].tsx:144-149` today); this slice's
    diff touches none of those lines, the cards and the confirm still
    take `gateReason` from `useStoryGenerationGate` as before, and
    7c.2's cases in `components/compounds/app-actions-menu.test.tsx`
    pass unedited.
52. Slice 7c.3: if it has landed, `per-turn.ts` keeps 7c.3's in-block
    cut-off mark in the narrative report (`:459-468` today) beside the
    widened `blockedBy`; `per-turn.test.ts` keeps 7c.3's piggyback cases
    beside this slice's array at `:209`;
    `hooks/use-memory-run-outcomes.test.tsx` keeps 7c.3's three expected
    strings (`:208,240,577` today) beside this slice's regen case; and
    `lib/pipeline/index.ts` keeps 7c.3's exports beside this slice's. If
    [Slice 7c.8](./08-memory-headroom.md) has landed, the barrel keeps its
    exports too.
53. The resolver's failure kinds: `SUMMARY_REGEN_RESOLVER_COPY` holds
    all five, `no-model-selected` among them with a line saying
    lore-mgmt's profile has no model, and `pnpm typecheck` passes.
54. The widened `blockedBy` literals: this slice's diff in `per-turn.ts`
    and `periodic-classifier.ts` is one array element each
    (`per-turn.ts:605`, `periodic-classifier.ts:427` today) and, if the
    constant is used, its import, so both keep Milestone 7's lines and,
    where they have landed, Slice 7b.1's and 7b.6's. The tests in those
    files pass with only the two pinned arrays changed
    (`per-turn.test.ts:209`, `periodic-classifier.test.ts:2291` today).

**Canon and gates**

55. The six doc edits in Scope are in, `toast.md`'s and `parked.md`'s by
    review. These each print a line:

    ```sh
    grep -nE 'when .summary. or .theme. changed' docs/memory/chapter-close.md
    grep -n 'Chapter.*summary regeneration' docs/memory/retrieval.md
    grep -n 'ChapterRegenerateConfirm' docs/ui/component-inventory.md
    ```

    and these print nothing:

    ```sh
    grep -n 'a close or a pass by its' docs/ui/patterns/generation-status-pill.md
    grep -n 'Regenerate summary` (disabled)' docs/ui/component-inventory.md
    ```

56. The CI gate passes: `pnpm lint`, `pnpm format:check`,
    `pnpm typecheck`, `tsc -p electron/tsconfig.json`,
    `pnpm compiler:check`, `pnpm test:run`, `pnpm lint:docs` and
    `pnpm test:e2e`.

## Tests

- **Unit, `--project unit`.** The new
  `lib/pipeline/definitions/chapter-summary-regen.test.ts` and
  `lib/actions/chapters/regenerate-summary.test.ts` carry the run, its
  start and its interplay. The edited suites: the five `blockedBy`
  tests, the two metadata files' tests, the orchestrator's happy path,
  the generation store and its lint fence, `rerun-journal.test.ts`,
  `undo-rerun.test.ts`, `describe.test.ts`, `undo-copy.test.ts`,
  `recovery.test.ts`, `copy.test.ts`, the chrome tests named per site,
  `use-memory-run-outcomes.test.tsx`, `run-summary-regen.test.ts` and
  the row session's test. Tests of `embedding_stale` hold the drain
  off. Each new assertion is mutation-checked against the line it
  guards: green alone doesn't prove the test can fail.
- **Storybook plays.** The card's, the confirm's and the pill's.
- **E2E (desktop).** `e2e/tests/chapter-summary-regen.spec.ts`, with
  `holdNextStructured('chapter-metadata')` for the held run and
  `setStructured` for the replies. A regen confirm locator joins
  `e2e/locators/chapter-timeline.ts`, the banner's label
  `e2e/locators/memory-banner.ts`, and the pill's phase
  `e2e/locators/status-pill.ts`, which holds only its error states
  today. Rows are found by title and id, never by position.
- **Manual smoke.** On the desktop dev app, a regen of a multi-part
  chapter shows the part and merge labels. Optional and non-blocking:
  the same on the slot emulator, recorded in Implementation notes.

## Open questions

None open. Planning settled each question this doc carried
(2026-12-31), every one as recommended; the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

Two stacked pull requests, cut where the fallback split cuts: the run,
which nothing in the app starts by itself, then the chrome and the
Timeline.

### Developer decisions

- **Two pull requests from the start (D1),** where the brief had one
  with a fallback split: the file counts of earlier slices had run low
  at planning.
- **A regeneration of an old chapter lists the branch's open threads as
  they stand today (D2),** as canon has it. A close never sees a later
  chapter's threads, and a regeneration of chapter 2 does. Tried on the
  dev model with the real template, one hand-written chapter and five
  open threads, three of which give away later twists: none of six
  replies mentioned one. That is one scene, one model and the single
  call. The merge reads the same threads and wasn't tried.
- **Both confirms in plain words (R49; the developer, 2027-01-02).** The
  regenerate confirm spoke of metadata, left the user's own edits implied
  and named CTRL-Z, which a phone lacks. It now says that the new text
  replaces the current one, "your edits included", and ends on World's
  undo sentence (`common:deleteUndoHint`). With no model resolved,
  `The AI` stands in the model's place. The re-run's undo line names the
  reader's menu too and keeps its limit.

### The brief's open questions

- **No hold against a pending re-run of the same chapter.** The regen's
  `blockedBy`, canon's five kinds, covers every run of the re-run's
  chain, and the gap before the first of them sits under the start's
  pending mark, which the busy check refuses. Suggestion refresh has
  such a hold because it runs beside a pass or a close.
- **The diagnostics `phaseName` is `chapter-metadata`,** the run's own
  phase. A close keeps `metadata`.
- **The confirm sits on the Timeline's route,** as the delete confirm
  does. The overlay host serves what several screens open.
- **A delete or a re-run of the chapter being regenerated is refused,**
  and nothing queues.
- **A pending embedder switch refuses nothing, and never loses the stale
  flag this run sets.** A staged batch clears a row's flag only while the
  row still holds the text it embedded (`embeddedSourceGuard`,
  `lib/db/embeddings/stale.ts`), so a row staged before the write reads
  stale until the next sync or drain embeds it.

### What the brief didn't say

- **A commit whose check can't be read counts as updated (I5).** One read
  after the commit tells `updated` from `unchanged`. If it throws, the
  result is `updated` and a warning is logged: the run landed, so it must
  not read as a start that failed.
- **The confirm also closes when the review window opens (I6),** as the
  delete confirm does.
- **A failed run whose own reversal didn't commit gets the ordinary
  failed toast (I7).** The card shows the new text until boot recovery
  reverses the run, as with a turn. Only a re-run holds its branch.
- **The confirm's hook keeps its chapter in a ref beside the state
  (I12).** Two presses in one frame would otherwise start twice, and the
  second would toast a refusal.

### What differs from the brief

- **A Cancel that lands with an equal reply reads as cancelled.** The
  phase's one abort check sits ahead of the no-op guard, where the brief
  had it after.
- **The close's helpers have no default a caller can forget.**
  `readMetadataInputs` takes its previous-chapter rule as a required
  argument, `'latest'` or `{ before }`, and `closeWindowTokens` its phase
  name. Left out, either would have fallen back on the close's.
- **The failed toast words two reasons itself:** a cut-off reply and a
  prompt over the window. Any other is the error's first line, cut at 240
  characters. A close re-run's toast does the same. A regeneration's
  config failure keeps the pre-flight's line.
- **The undo confirm's line names a chapter row's changed fields,** a
  Timeline edit's included. It read `Modified` alone.
- **Provisional: a reason with no letter or digit counts as none.** A
  reply that misses its schema gives a detail whose first line is `[`, so
  the failed toast is the plain sentence, as for an empty line. A close
  re-run's toast follows the same rule, though the re-run is otherwise
  out of scope. The other way is a readable reason, built where the parse
  detail is made.
- **Provisional: the suggestion strip is held too,** a surface Scope's
  chrome list lacks. ⟳, `Generate suggestions` and a failed refresh's
  Retry disable with the regeneration's tooltip, the chips stay live and
  nothing spins, as under a close's re-run
  ([reader-composer.md → Next-turn suggestions](../../../../ui/screens/reader-composer/reader-composer.md#next-turn-suggestions)).
  The other way was to leave the strip locked and spinning, and file it.
  A later run that blocks a refresh and replaces no chips has to be left
  out of the strip's lock the same way
  (`components/reader/suggestion-refresh-gate.ts`).
- **After `Regenerate`, focus goes to the page** on desktop, as it does
  after `Roll back & re-run` and `Re-run close` in the re-run's confirm
  opened from the card: the run's gate has already disabled the button each
  would return to. At phone width it returns to the `⋯` button in each
  case. Roadmap M9.2's `disabledReason` entry owns focus under a disabled
  control.
- **Canon changed beyond the brief's list.** `generation-pipeline.md` and
  `code-conventions.md` name the progress field and its mutator,
  `data-model.md`'s branch fork names the run, `observability.md` lists
  its three log events, `chapter-timeline.md` cites `toast.md` and words
  a late Cancel, a refused start and a failure's reason, which
  `chapter-close.md`, `toast.md` and `reader-composer.md` toast "when it
  has words", and `reader-composer.md` covers the strip. Lists and rules
  that named a close alone now name the run, in `data-model.md`,
  `generation-pipeline.md`, `architecture.md`, `principles.md`,
  `branch-navigator.md` and `app-settings.md`. `parked.md` loses its entry
  on a typed `PipelineInputMap`.

### Not covered

- **Undo restores a chapter's keywords as a set.** A regeneration that
  only reorders them is a write, and undoing it leaves the new order, as
  undoing a Timeline save does.
- **No run on the slot emulator.** The banner's part and merge labels
  were read on desktop, at desktop and phone width; Android waits for the
  M7 series' manual pass.
