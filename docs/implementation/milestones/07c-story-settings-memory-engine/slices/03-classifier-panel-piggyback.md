# Slice 7c.3 — The classifier panel and the piggyback record

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** nothing left to land
  ([Dependency graph](../milestone.md#dependency-graph)). It rests on
  two pieces of Milestone 7, both on `main`:
  [Slice 7.1](../../07-providers-app-settings-onboarding/slices/01-sdk-v7-abort-contract.md)'s
  bare `classifier_status.lastError`, which the failed line shows, and
  [Slice 7.3](../../07-providers-app-settings-onboarding/slices/03-settings-write-layer.md)'s
  gate, which makes `piggybackMode` alone decide whether piggyback
  fires, and which the toggle rests on.
- **Blocks:** [Slice 7c.9](./09-story-defaults.md), whose Memory mirror
  renders this slice's toggle from the knobs' draft with both slots
  empty.
- **Contracts:** provides
  [C3](../milestone.md#c3--the-memory-tabs-sections-serve-two-hosts)'s
  classifier half: `piggybackMode` in `MemoryKnobsDraft`, its toggle in
  `ClassifierCadenceSection`, and the `recordSlot` and `statusSlot`
  props. Consumes
  [C1](../milestone.md#c1--story-settings-saves-per-tab)'s rule that a
  link out asks first, through the session's `requestLeave`. Follows
  [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon).
- **Gated by C9:** cleared. R5 and R6.3 landed in canon (2026-12-04),
  the button's two extra states with them.
- **Shares files, unordered (C8).** Each has an "If Slice X has landed"
  criterion below (criteria 30 to 32 and 35 to 37).
  - With [Slice 7c.8](./08-memory-headroom.md) (C3):
    `components/story-settings/memory-knob-sections.tsx`,
    `memory-knobs.ts`, `memory-knobs-panel.tsx` and the route's Memory
    branch (`app/story-settings/[storyId].tsx:298-314`), different
    sections of each: 7c.8 adds `summarySlot` to
    `RetrievalBudgetsSection`, `budgetTotalOf` to `memory-knobs.ts` and
    `budgetsSummary` to `MemoryKnobsPanel` (C3). And the estimator's
    `piggybackMode` input, which the second to land wires. And the
    wireframe `docs/ui/screens/story-settings/story-settings.html`: this
    slice moves the Classifier section's `classifier context` row, 7c.8
    edits the Retrieval budgets section; each edits its own section.
  - With [Slice 7c.1](./01-story-settings-per-tab-saves.md) and
    [Slice 7c.2](./02-generation-tab-lead.md): the Story Settings route.
    This slice touches only its Memory branch.
  - With [Slice 7c.7](./07-regenerate-summary.md): `per-turn.ts` (this
    slice the narrative report's build at `:459-468`, 7c.7 the
    `blockedBy` at `:605`), `per-turn.test.ts` (this slice's
    `blockCutOff` cases, 7c.7's `blockedBy` assertion at `:209-213`),
    `hooks/use-memory-run-outcomes.test.tsx` (this slice's three
    expected strings, 7c.7's regen case) and the `lib/pipeline` barrel,
    where both append. Different lines in each.
  - `e2e/locators/story-settings.ts` and `e2e/harness/seed.ts`, which
    most slices here extend; each adds its own (C8).
  - With Milestone 7b's
    [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md)
    (`lib/pipeline/definitions/per-turn.ts`) and
    [Slice 7b.6](../../07b-diagnostics-hub-probe/slices/06-per-turn-inspector.md)
    (`per-turn.ts` and `per-turn-piggyback.ts`).
- **Works in files Milestone 7 left changed:** `per-turn.ts`,
  `per-turn-piggyback.ts`, `lib/db/story-entries/entry-metadata.ts` and
  the Story Settings route. Criteria 33, 34 and 38 list what this slice
  keeps of its code.
- **Shares files with no pair to keep.** Locale files: this slice
  adds keys and changes two values in `locales/en/common.json`, and
  renames none. `lib/pipeline/index.ts` gains exports, appended beside
  7c.7's and 7c.8's; `lib/piggyback/index.ts` gains one, and no other
  slice edits it. No other slice names
  `lib/pipeline/definitions/memory-chain.ts`,
  `lib/actions/classifier/run-now.ts` or `lib/piggyback/report.ts`;
  `hooks/use-memory-run-outcomes.ts` itself is edited by none, and its
  test is shared with 7c.7 (above).
- **Size:** about 14 tasks. `blockCutOff` in the schema and the report
  builder 1; its three write points with their pipeline tests 1; the
  owed read, `passLiveIn` and the parity tests 1; `readClassifierPanel`
  1; the record's read, classifier and builder 1; the draft key, the
  toggle and the slots 1; the panel and Run-now state functions with
  their hook 1; the status view, Run now and their stories 1; the
  record's hook and view 1; the record's empty states, the link and the
  phone story 1; the route's Memory branch 1; the toasts 1; E2E 1;
  canon, mutation checks and gates 1. If planning lands past 18, split
  into two stacked PRs: the engine (the owed read,
  `readClassifierPanel`, `blockCutOff`, the record's read and builder,
  the toasts) as the lower, and the screen (the toggle, the slots, the
  views, the route, E2E) as the upper.

## Goal

Story Settings · Memory tells the truth about the classifier and about
piggyback, and lets the user act on it. The slice delivers the
`piggybackMode` toggle in the Memory knobs' draft and the Classifier
section, two slots there that only a story fills, a status block that
shows what is stored and promises a rerun only when one is owed,
`Run classifier now` with its disabled reasons, a piggyback record that
reads the branch's recent replies and counts each model's turns parsed,
fallen back and cut off, `stateReport.blockCutOff` at its three write
points so the record can tell a cut block from a model that can't write
one, and reader failure toasts that promise nothing.

## Background

Slice 4.4 shipped the Classifier section with the cadence field, its
buffer-aware indicator and `Create mentioned places`, all inside the
`memory-knobs` save section
(`components/story-settings/memory-knob-sections.tsx:265-326`). The
toggle, the record, the status block and `Run classifier now` are
missing. The engine parts exist but don't fit a screen:
`owedWorkAtSend` clears a deferred close as it reads and reads cadence
and close only for the open story
(`lib/pipeline/definitions/memory-chain.ts:114-129`), while Story
Settings is often entered with no story open
(`app/story-settings/[storyId].tsx:196-198`); `runClassifierNow`
refuses off the open story's branch
(`lib/actions/classifier/run-now.ts:17-18`). The stored status holds
four keys and nothing per pass (`lib/db/world-json-types.ts:3-8`), so
R5 cut the status block to what is stored, and an in-block cut is only
logged today (`per-turn.ts:385-386`). Where this summary and canon differ,
canon wins.

## Required reading

- [milestone.md → C3](../milestone.md#c3--the-memory-tabs-sections-serve-two-hosts),
  whole; [C1](../milestone.md#c1--story-settings-saves-per-tab) ("A
  link out asks first", "The run gate is unchanged");
  [C8](../milestone.md#c8--shared-files) (the per-turn files,
  `entry-metadata.ts`, the route, the Memory knobs' files, the E2E
  harness) and [C9](../milestone.md#c9--canon)
- [milestone.md → Open questions](../milestone.md#open-questions): R5
  and R6.3, and "Canon that disagrees with itself" (where
  `classifierContextEntries` sits);
  [Definition of done](../milestone.md#definition-of-done): "The
  classifier panel tells the truth" and "The piggyback record counts
  what happened"
- [classifier.md → Settings · Memory · Classifier panel](../../../../memory/classifier.md#settings--memory--classifier-panel),
  whole:
  [Cadence config](../../../../memory/classifier.md#cadence-config),
  [Piggyback record](../../../../memory/classifier.md#piggyback-record),
  [Status block](../../../../memory/classifier.md#status-block),
  [Manual override](../../../../memory/classifier.md#manual-override),
  [Failure policy](../../../../memory/classifier.md#failure-policy) and
  [Persistence](../../../../memory/classifier.md#persistence)
- [classifier.md → Pipeline framing](../../../../memory/classifier.md#pipeline-framing)
  (a pass started alone chains nothing; deferral)
- [piggyback.md → When piggyback fires](../../../../memory/piggyback.md#when-piggyback-fires)
  and
  [Parse strategy and failure recovery](../../../../memory/piggyback.md#parse-strategy-and-failure-recovery)
- [story-settings.md → Classifier](../../../../ui/screens/story-settings/story-settings.md#classifier)
  and [Prompt context](../../../../ui/screens/story-settings/story-settings.md#prompt-context),
  and the wireframe `docs/ui/screens/story-settings/story-settings.html`
  (its Memory tab's Classifier rows)
- [data-model.md → Entry metadata shape](../../../../data-model.md#entry-metadata-shape):
  `stateReport`, `blockCutOff`, "Cut-off mark" and "One report, two
  possible writers"
- [generation-pipeline.md → Cut-off replies](../../../../generation-pipeline.md#cut-off-replies)
- [reader-composer.md → During a memory update](../../../../ui/screens/reader-composer/reader-composer.md#during-a-memory-update)
  (the two failure toasts)
- [entry-card.md → State problems](../../../../ui/patterns/entry-card.md#state-problems)
  (why the reader alone doesn't point at recovered turns)
- [save-sessions.md → Navigate-away guard](../../../../ui/patterns/save-sessions.md#navigate-away-guard--global-intercept)
- Milestone 7's
  [Slice 7.3 → Piggyback's switch](../../07-providers-app-settings-onboarding/slices/03-settings-write-layer.md#piggybacks-switch-r19)
  (the gate the toggle drives),
  [Slice 7.1 → Bare lastError](../../07-providers-app-settings-onboarding/slices/01-sdk-v7-abort-contract.md#bare-lasterror)
  and
  [Slice 7.7 → The model a failure names](../../07-providers-app-settings-onboarding/slices/07-model-lists-capability-editors.md#the-model-a-failure-names-c9)
  (the `modelRef` on `cutOffMark` and in `entry-metadata.ts`, beside
  this slice's lines)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure),
  [State placement](../../../../code-conventions.md#state-placement),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline)
  and [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Mock LLM](../../../../testing.md#mock-llm),
  [Fixture and seed contract](../../../../testing.md#fixture--seed-contract)
  and [Selector strategy](../../../../testing.md#selector-strategy)
- Lessons:
  [save-session story harness → How to apply](../../../lessons-learned/save-session-harness-sync-refresh.md#how-to-apply)
  (the toggle-saves story),
  [Android text wrap → How to apply](../../../lessons-learned/android-text-subpixel-wrap.md#how-to-apply)
  (the truncated model line),
  [TextClassContext → How to apply](../../../lessons-learned/textclasscontext-bare-strings.md#how-to-apply)
  and
  [Storybook viewport → How to apply](../../../lessons-learned/storybook-viewport-usetier-async.md#how-to-apply)
  (the phone-width story), and
  [A control that disables under focus drops focus on web](../../../lessons-learned/rnweb-disabled-under-focus-blurs.md#a-control-that-disables-under-focus-drops-focus-on-web)
  (`Run classifier now` disables on its own press)
- [observability.md → Logger contract](../../../../observability.md#logger-contract)
  and
  [Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory)
  (the four `app` kinds this slice adds and their levels)

## Scope: in

### The toggle and the slots (C3)

- **`piggybackMode` joins the knobs' draft.** `MemoryKnobsDraft`
  (`components/story-settings/memory-knobs.ts:9-26`) gains
  `piggybackMode: StorySettings['piggybackMode']`. `MEMORY_KNOBS_ORDER`
  (`:35-46`) gains it between `classifierCadence` and
  `classifierMentionedPlaces`, its place on screen and in the save
  bar's labels. `toMemoryKnobsDraft` (`:86-99`) and `toMemoryKnobsPatch`
  (`:136-160`) copy it, and the dirty check compares it by value. The
  `memory-knobs` section still owns every classifier key (C3).
- **The toggle** renders in `ClassifierCadenceSection`
  (`memory-knob-sections.tsx:265-326`) under the cadence field, a
  `SwitchRow` checked when the draft reads `on`. Its hint is canon's
  trade-off
  ([Cadence config](../../../../memory/classifier.md#cadence-config)),
  what on and off do to a turn, worded with no story, branch or model
  in it, since Slice 7c.9 renders the same section in Story Defaults.
  Story Defaults' "seeds new stories" framing is that host's copy, not
  the section's.
  It reads no model, provider or capability: its `disabled` is the
  panel's `disabled` and nothing else, which the run gate sets (C1).
  It saves with the Memory tab.
- **Two slots.** `ClassifierCadenceSection` gains two optional
  `ReactNode` props: `recordSlot`, rendered under the toggle, and
  `statusSlot`, rendered at the section's end, after
  `Create mentioned places`. The
  section's other props stay `MemoryKnobSectionProps`; with neither slot
  it renders what Story Defaults needs (7c.9) and reads no store and no
  database. `MemoryKnobsPanel` (`memory-knobs-panel.tsx:25-31`) gains
  the same two optional props and passes them through, as it passes
  `embedder` (`:30,77`).
- **The section's order** is canon's, less `classifierContextEntries`,
  which stays under Prompt context where the code has it
  (`memory-knob-sections.tsx:244-260`; canon edit below): cadence and
  its indicator, the toggle, the record, `Create mentioned places`, the
  status block and `Run classifier now`.

### `stateReport.blockCutOff`

The mark the record needs to read a turn that fell back with a cut
block as cut off, not as a model that can't write the block
([Entry metadata shape](../../../../data-model.md#entry-metadata-shape)).

- **The schema.** `stateReport` in `entryMetadataSchema`
  (`lib/db/story-entries/entry-metadata.ts:124-198`) gains
  `blockCutOff: z.literal(true).optional()`. The object isn't strict, so
  without this field a written mark is stripped on parse. It is nested
  under `stateReport`, which Milestone 7b's Slice 7b.3 already kinds as
  `structured`, so no top-level key and no history label is added
  ([C8](../milestone.md#c8--shared-files), "Entry metadata keys").
- **The builder.** `buildStateReport` (`lib/piggyback/report.ts:22-102`)
  takes an optional `blockCutOff?: true` and writes it when given. Its
  emptiness check doesn't change: a narrative attempt that fired always
  reports, since a missing or empty block fails `state`
  (`per-turn.ts:356-360`, `lib/piggyback/parse.test.ts:235-250`).
- **Three write points.**
  - **The narrative report** (`per-turn.ts:459-468`) passes
    `blockCutOff: true` when the cut left the last trailing block
    unfinished (`readCutOffReply`'s `blockOpen`). That is narrower than
    the case `per-turn.ts:386` logs as `in-block` and `:520` keeps out
    of `cutOff`: a reply that stops right after a closed block is in
    that case and takes no mark. The log line and `cutOff` stay as they
    are. Only the narrative's own report carries it: with piggyback off
    the narrative writes no report, so the mark has nowhere to go and
    the turn reads as not tried.
  - **The fallback's rebuild after a recovered turn**
    (`per-turn-piggyback.ts:664-675`) passes
    `priorReport?.blockCutOff`, beside the prior `failedFields` and
    `raw` it already carries. `withFoldChanges` (`:433-451`) spreads the
    rebuilt report, so the field survives it. These are the turns the
    record counts.
  - **The fallback's own failure** (`:562-564`) spreads `priorReport`,
    so it already carries the mark. A test pins it.

### The owed read, with no side effect

The failed line's sentence needs Send's answer for a branch whose story
may not be open, without Send's side effect. One function decides for
both, so they can't drift.

```ts
// lib/pipeline/definitions/memory-chain.ts, exported from lib/pipeline
type OwedWorkRead = {
  work: OwedWork // 'held' | 'pass' | 'close' | null, today's union
  closeOwed: boolean | null // null when held: not read, as today
}

/** Send's decision for the branch under the settings given. Reads only. */
function owedWorkOn(
  story: Pick<OpenStory, 'branchId' | 'settings'>,
  ctx: Pick<DbCtx, 'db'>,
): Promise<OwedWorkRead>

/** A periodic-classifier run of this process on the branch; a selector over any `TxState`. */
function passLiveIn(txState: Pick<TxState, 'runs'>, branchId: string): boolean
```

- **`owedWorkOn` is today's body of `owedWorkAtSend`
  (`memory-chain.ts:114-129`) from its held check on, with the open
  story replaced by the argument and the clear removed:** held first
  (`isClassifierHeld`); a deferred pass from
  `generationStore.getTxState().deferred`; `closeOwed(story, ctx)`; the
  status and `unprocessedEntryCount`; then `'pass'` for a deferred pass
  or a close owed over unprocessed entries, `'close'` for a close owed
  with nothing to catch up, and the cadence through
  `shouldCadenceFire` with `story.settings.classifierCadence`. It calls
  no store mutator.
- **`owedWorkAtSend(branchId, ctx)` keeps its signature and its answer
  for every input.** Off the open story's branch it keeps today's rule:
  held, else `'pass'` for a deferred pass, else null. On the open
  story's branch it returns `owedWorkOn(open, ctx).work`, and calls
  `generationStore.clearDeferredClose(branchId)` when `closeOwed` is
  `false`. Today the clear runs before the status read; nothing between
  reads `deferred.close`, so running it after is the same answer.
  `submit-turn.ts:137`, its one caller, doesn't change.
- **`passLive`** (`:93-97`) becomes `passLiveIn(getTxState(), branchId)`,
  so the screen's running state and `isClassifierHeld` read one
  definition of a live pass.
- **`unprocessedEntryCount`'s context widens** from `DbCtx`
  (`:30-34`) to `Pick<DbCtx, 'db'>`, since it reads `ctx.db` alone, so
  `owedWorkOn` and `readClassifierPanel` can call it with the narrower
  context they take. Its callers pass a full `DbCtx` and don't change.
- **What the screen passes** is the story's stored settings and its
  current branch (below), never the Memory draft: the sentence is about
  the next Send, which reads stored settings. On a story that isn't
  open this is the answer Send will give once the story opens on that
  branch.

### The panel's read

```ts
// lib/pipeline/definitions/memory-chain.ts, exported from lib/pipeline
type ClassifierPanelRead = {
  status: ClassifierStatus
  waiting: number // unprocessedEntryCount past status.processedThrough
  work: OwedWork // owedWorkOn(...).work
}
function readClassifierPanel(
  story: Pick<OpenStory, 'branchId' | 'settings'>,
  ctx: Pick<DbCtx, 'db'>,
): Promise<ClassifierPanelRead>
```

It reads the database and the generation store's run and deferral
maps, and writes nothing. It works with no story open.

### The status block (R5)

- **State, a pure function.**
  `components/story-settings/classifier-panel.ts` exports
  `classifierPanelState(read, { passLive, readFailed })`, which returns
  one of `loading`, `unreadable`, `running`, `held`,
  `failed { reason, owed }` and
  `idle { lastRunAt, readThrough, waiting }`, in this order of
  precedence:
  - `running` while `passLive`, whatever the read holds; the hook keeps
    `passLive` true from a pass's end until a read made after it has
    landed;
  - `unreadable` when the last read failed, `loading` before any read;
  - `held` when `work` is `'held'` (a persisted `running` with no live
    pass);
  - `running` when the status reads `running` and the branch isn't
    held: a pass was live at the read and has ended since, and the
    settle re-read below replaces it;
  - `failed` with `reason` = `status.lastError` (bare, Slice 7.1) and
    `owed` = `work === 'pass'`;
  - `idle` with `lastRunAt` = `status.lastSuccessAt`, `readThrough` =
    `status.processedThrough` and `waiting`.
- **The hook.** `components/story-settings/use-classifier-panel.ts`
  exports `useClassifierPanel({ branchId, settings })`. It runs
  `readClassifierPanel` in a React Query keyed by the branch, the
  generation store's `settleCount`, and the three stored settings it
  reads (`classifierCadence`, `chapterAutoClose`,
  `chapterTokenThreshold`), so a run that settles and a save each
  re-read it, as `useEntryIndex` keys on `settleCount`
  (`hooks/use-entry-index.ts:90-110`). It re-reads when the screen
  regains focus, which is how a reader edit underneath reaches it. It
  reads `passLive` through
  `generationStore.useGeneration((s) => passLiveIn(s.txState, branchId))`.
  A failed read logs `app.classifier_panel_read_failed` (warn, with
  `branchId` and `error`).
- **The lines (R5).** As canon words them in
  [Status block](../../../../memory/classifier.md#status-block):
  - idle: the last run's time through `relativeTimeLabel`, the entry it
    read through through `formatEntryRef(processedThrough)`, and how
    many entries wait when more than none. A part whose value is null
    is left out; with neither a time nor a watermark, the line that
    says no update has run on the branch yet, then the count when
    entries wait;
  - running: the running line, with no figure;
  - held: canon's held warning;
  - failed: canon's failed line with the reason (below), and the sentence
    `It runs again before your next turn.` only when `owed`. No
    `View error details` (R5). A failed status with no stored error
    reads the line without a reason;
  - unreadable: a muted line that the state couldn't be read; loading
    renders nothing.
- **The failed line's reason.** `lastError` isn't always a sentence. A
  classifier that doesn't resolve stores the bare `ResolveFailureKind`
  (`lib/pipeline/definitions/periodic-classifier.ts:390`,
  `lib/pipeline/call-error.ts:67-69`), and a reply that never parses
  stores the parser's whole message, which may span lines
  (`lib/ai/transport/call-with-retry.ts:106-109`). So the line maps the
  five kinds to short text of its own, held exhaustive by
  `satisfies Record<ResolveFailureKind, string>`, and prints any other
  reason on one line (`oneLine`, `lib/text`), clamped to three. The
  reader's texts for the same kinds open with `Memory update failed:`
  (`components/reader/system-entry-actions.tsx:117-123`), so they can't
  follow `Last run failed:`.
- **Loading happens once per branch.** The hook keeps its last read
  while a re-read runs (React Query's previous data), so a settle or a
  save doesn't blank the block or flicker Run now; a failed re-read
  shows unreadable.
- **The view and the slot.**
  `components/story-settings/classifier-status-block.tsx` exports
  `ClassifierStatusBlockView`, props only (the state and Run now's
  `disabled`, `reason`, `onPress`), and `ClassifierStatusBlock`, which
  wires the hook and Run now and is what the route passes as
  `statusSlot`. The names keep clear of the `ClassifierStatus` type
  that `@/lib/db` exports (`lib/db/world-json-types.ts:3`).

### `Run classifier now` (R6.3)

- **Canon and R6.3:** enabled in idle and failed; disabled while a run
  is in flight, while the branch is held, and when the story isn't
  open. Two more states, canon's since the pass
  ([Manual override](../../../../memory/classifier.md#manual-override)):
  before the first read lands it is disabled with no
  reason, since the block doesn't know yet whether the branch is held;
  when the status can't be read it is enabled, since a failed read must
  not strand the manual retry and the pass refuses a held branch itself
  (`lib/pipeline/definitions/classifier-pass.ts:22`).
- **`runNowState`** in `classifier-panel.ts` decides it from the
  panel's state, `openOnBranch`, `editBlocked`, `gateReason` and
  `starting`; the first match wins:
  - `editBlocked`: disabled with the run gate's `gateReason`
    (`components/story-settings/generation-run.ts:104-120`), which
    covers a run in flight, a pass included;
  - `starting`: disabled, between the press and the run's start;
  - `loading`: disabled, no reason;
  - `held`: disabled with the held reason (R6.3);
  - not `openOnBranch`: disabled with the not-open reason (R6.3).
    `openOnBranch` is true when the open story is this story and its
    branch is the current branch the panel reads, the condition
    `runClassifierNow` checks (`run-now.ts:17-18`);
  - otherwise enabled: idle, failed, and unreadable.
- **Its own press disables it while it has focus**, which on web drops
  the focus (Required reading); the button keeps no focus-dependent
  behaviour, and focus returning to the panel is not required.
- **The reason** rides the `Button`'s `disabledReason`
  (`components/ui/button.tsx:85,119,127`), the tooltip and accessibility
  hint every gated control uses. On web it shows only as the `title` of
  the button's tooltip wrapper (`components/ui/reason-tooltip.tsx`):
  RN Web drops the hint.
- **A press** calls `runClassifierNow(branchId, ctx)` with the app's
  `db` and `runInTransaction`. The pill and banner show the pass, which
  chains nothing (a pass started alone). On a refused start it toasts
  `retryRefusalText(blockedBy, 'reader:systemEntry.passRetryBlocked')`
  (`components/reader/system-entry-actions.tsx:411-418`), which names
  the remedy and never the code, a pending embedder swap's refusal
  (`run-now.ts:19-20`) included, and logs
  `app.run_classifier_now_refused` (warn, `branchId`, `blockedBy`). A
  failed pass needs nothing here: `useMemoryRunOutcomes` toasts it and
  the status block re-reads on the settle. A throw logs
  `app.run_classifier_now_threw` (error, `branchId`, `error`) and toasts
  the generic failure.

### The piggyback record

- **The read.** `lib/piggyback/record.ts`, exported from the
  `lib/piggyback` barrel:

  ```ts
  type PiggybackRecordRow = {
    entryId: string
    position: number
    model: string | null // metadata.model
    layer: 'piggyback_tagged_block' | 'per_turn_classifier' | null // stateReport.layer
    failedFields: readonly string[] // stateReport.failedFields' field names, in order
    blockCutOff: boolean // stateReport.blockCutOff
    cutCause: CutOffCause | null // metadata.cutOff.cause
  }
  function readPiggybackRecordRows(db: DbCtx['db'], branchId: string): Promise<PiggybackRecordRow[]>
  ```

  One SQL read of the branch's newest 200 `ai_reply` rows, newest first,
  ordered on `story_entries_position_idx`
  (`lib/db/story-entries/story-entries.table.ts:28`), projecting the
  fields above with `json_extract`, as `lib/entry-refs/read.ts:140`
  does, never the whole metadata. The entries store holds a 50-row
  window, so the store can't serve this. A `failedFields` value that
  doesn't parse reads as none.

- **The classifier**, `classifyRecordTurn(row)`, follows canon's
  [Piggyback record](../../../../memory/classifier.md#piggyback-record),
  checked in this order:
  - **fell back** when `failedFields` holds a field other than
    `CLASSIFIER_FAILURE_FIELD` (`lib/piggyback/unapplied.ts:4`). It is
    checked before parsed: a turn whose fold and fallback both failed
    keeps the layer `piggyback_tagged_block`
    (`per-turn-piggyback.ts:562-564`);
  - **cut off** is a fell-back turn with `cutCause` or `blockCutOff`;
  - **parsed** when the layer is `piggyback_tagged_block` (a cut there
    is ignored);
  - **not tried** otherwise, and left out: piggyback off, a fallback
    whose only failure is its own, no report.
- **The builder**, `buildPiggybackRecord(rows)`, pure:
  - takes the 20 newest tried turns: 20 in all, split by model, not 20
    per model;
  - one line per `model` (null groups as an unknown model), ordered by
    each model's newest turn, with three counts that don't overlap: a
    cut-off turn counts under cut off only, so a line's counts sum to
    its turns and the lines to 20 or fewer, as canon's example reads
    (`17 · 2 · 1`);
  - the five newest fell-back turns among those 20, each with its
    failed fields less the classifier's, deduplicated in order, its cut
    (`cutCause`, else `in-block` for `blockCutOff`, else none), and its
    entry id and position;
  - whether any turn in the 200 was tried.
- **The view.** `components/story-settings/piggyback-record.tsx` exports
  `PiggybackRecordView`, props only, and `PiggybackRecord`, wired, which
  the route passes as `recordSlot`:
  - each model line reads like
    `gemma-4-26b · 14 parsed · 3 fell back · 1 cut off`, with a zero
    count left out, as the wireframe's `qwen3-32b · 2 parsed`; the model
    id truncates to one line at phone width;
  - under them, the five fell-back turns: the fields, the cut's copy
    when there is one (`cut off at max output`, by `cutCause`; a plain
    cut-off phrase for `in-block`), and a link named
    `formatEntryRef(position)`;
  - canon's footnote that parsed means the block's format held;
  - **empty states**, read against the stored `piggybackMode`: on with
    nothing tried says no turn on the branch has tried piggyback yet;
    off with earlier tries shows them; off with none renders nothing.
    Loading renders nothing; a failed read shows a muted line and logs
    `app.piggyback_record_read_failed` (warn, `branchId`, `error`).
- **The link** calls the wired component's `onOpenEntry(entryId)`,
  which the route builds as
  `session.requestLeave(() => surfaceNavigate(readerHref(branchId, entryId)))`,
  the breadcrumb's path (`[storyId].tsx:334`). A dirty tab asks first
  (C1); the reader beneath is reused and lands on the entry
  (`app/reader-composer/[branchId].tsx:1896-1905`), or one is pushed
  when none is. A pushed reader opens the story when it isn't the open
  one, and asks first while the open one is busy
  (`hooks/use-open-route-story.ts`), so the link adds no guard of its
  own.
- **The hook.** `components/story-settings/use-piggyback-record.ts`
  exports `usePiggybackRecord(branchId)`: a React Query keyed by the
  branch and `settleCount`, re-read on focus, so the record updates as
  turns commit.

### The route's Memory branch

`app/story-settings/[storyId].tsx:298-314` passes, when
`currentBranchId` (`:208`) is set:

- `recordSlot`: `PiggybackRecord` with `branchId`, the stored
  `piggybackMode` from `data.settings`, and `onOpenEntry` as above;
- `statusSlot`: `ClassifierStatusBlock` with `branchId`, `data.settings`,
  `openOnBranch` (`openBranchId === currentBranchId`, `:147-149`),
  `editBlocked` and `disabledReason` (`:209-215`).

With no current branch both are null. Nothing else in the route
changes.

### The reader's two toasts

`chrome.memoryUpdateFailed` and `chrome.chapterCloseFailed`
(`locales/en/common.json:233-234`) become `Memory update failed.` and
`Chapter close failed.`, as
[During a memory update](../../../../ui/screens/reader-composer/reader-composer.md#during-a-memory-update)
has them. `hooks/use-memory-run-outcomes.ts` doesn't change; its test's
three expected strings (`use-memory-run-outcomes.test.tsx:208,240,577`)
follow.

### Canon edits in this PR

R5's and R6.3's own text landed with the canon pass (C9, 2026-12-04).
This PR makes the rest:

- [story-settings.md → Classifier](../../../../ui/screens/story-settings/story-settings.md#classifier):
  the Cadence config bullet drops `classifierContextEntries`, which
  [Prompt context](../../../../ui/screens/story-settings/story-settings.md#prompt-context)
  already specifies and the code renders there. The wireframe moves its
  `classifier context` row from Classifier to Prompt context, in the
  same commit.
- [classifier.md → Piggyback record](../../../../memory/classifier.md#piggyback-record):
  a turn counts once, a cut-off turn under cut off and not also under
  fell back; a zero count is left out of its line; and the five
  fell-back turns are among the 20 counted (Implementation notes).
- [classifier.md → Status block](../../../../memory/classifier.md#status-block):
  the failed line's reason reads as text when the stored error is a
  resolver code, and any other prints on one line, clamped.
- [observability.md → Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory):
  the four `app` kinds above, with their levels and fields.

### Locale keys

`storySettings`, under `memory.knobs`: the toggle's label and hint and
`field.piggybackMode`; under a new `memory.classifier` group: the status
lines and their parts, the failed line's five resolver reasons, Run now
and its two reasons, the generic start-failed toast, and the record's
lines, counts, cut copy per cause, unknown model, heading, footnote,
empty and failed states. No key is renamed.

### E2E harness

Locators in `e2e/locators/story-settings.ts` for the toggle (role and
name), `Run classifier now`, and the status block's and the record's
scopes (testIDs, Tier 3), and a record row's entry link by
`entryRef`, and a seed helper only if the spec needs a status the app
can't reach from the UI. Both files are shared with most slices here;
each adds its own (C8). The seeded stories have piggyback on
(`lib/db/devtools/seed-dataset.ts:154`), and `setPiggybackMode`
(`e2e/harness/seed.ts:625-627`) sets it per story before launch.

## Scope: out

- What Milestone 7 shipped and this slice only reads: the gate on the
  mode alone (`resolvePiggybackFires`, `per-turn-piggyback.ts:48-51`),
  the bare `lastError` at its three writers, with the `classifier:`
  prefix kept in logs and reader system entries, and `modelRef` on a
  `window` cut-off mark and on `systemFailure`.
- The Story Defaults toggle, with no record and no status
  ([Slice 7c.9](./09-story-defaults.md)).
- Headroom and its estimator; this slice wires only the draft's
  `piggybackMode` into it, and only if 7c.8 has landed
  ([Slice 7c.8](./08-memory-headroom.md), C3).
- Per-tab saves, the guarded tab switch and the rail
  ([Slice 7c.1](./01-story-settings-per-tab-saves.md)); the Generation
  tab ([Slice 7c.2](./02-generation-tab-lead.md)).
- Reconcile's embed timeout ([Slice 7c.6](./06-periodic-pass-window.md)).
- The embedder block, and the Probe section (Milestone 7b's 7b.7),
  whose switch saves with the tab as a section of its own, never as a
  key of `MemoryKnobsDraft`
  ([story-settings.md → Probe](../../../../ui/screens/story-settings/story-settings.md#probe)).
- The cadence field, its buffer-aware indicator and
  `Create mentioned places`, shipped in Slice 4.4. Cadence stays in the
  save session; "in-place" in canon means on the panel.
- A card notice for `blockCutOff`: canon shows none
  ([Entry metadata shape](../../../../data-model.md#entry-metadata-shape)).
- Per-pass counts or progress on `ClassifierStatus`: R5 dropped them.
- `classifierWindowMaxEntries`, which stays internal.
- The stale "follows the narrative model's assignment" comment at
  `lib/prompts/bundled/system-half-stability.test.ts:17-20`
  ([Slice 7c.4](./04-bundled-pack-guard.md), C8).

## Acceptance criteria

**`blockCutOff`.**

1. `lib/db/story-entries/entry-metadata.test.ts`: a `stateReport` with
   `blockCutOff: true` parses and keeps it; `blockCutOff: false` fails
   the parse; a report without it parses unchanged.
2. `lib/piggyback/report.test.ts`: `buildStateReport` writes
   `blockCutOff: true` when given it and leaves it absent otherwise,
   for both layers.
3. `lib/pipeline/definitions/per-turn.test.ts`: with piggyback on, a
   reply that ends inside a trailing block left unfinished commits with
   `stateReport.blockCutOff` true and no `cutOff`; a reply cut in its
   prose commits with `cutOff` and no `blockCutOff`; a reply that stops
   right after a closed block has neither mark, as has an uncut reply;
   with piggyback off, an in-block cut writes no narrative report.
4. `lib/pipeline/definitions/per-turn-piggyback.test.ts`: after a fold
   that failed on a cut block, the fallback's successful rebuild keeps
   `blockCutOff` beside the narrative's `failedFields`, and the
   fallback's failure keeps it beside its `classifier` entry.

**The owed read and the panel read.**

5. `lib/pipeline/definitions/memory-chain.test.ts`: every existing
   `owedWorkAtSend` case passes with no edit to its assertions.
6. Same file, a parity table over those cases on the open story's
   branch: `owedWorkOn(open, ctx).work` equals `owedWorkAtSend`'s answer,
   and `generationStore.getTxState().deferred` is the same object
   before and after `owedWorkOn`, including the case where
   `owedWorkAtSend` clears a close record.
7. Same file: with no story open, `owedWorkOn` under stored settings
   whose cadence is due returns `'pass'` while `owedWorkAtSend` returns
   null; a deferred pass on that branch reads `'pass'` from both; a
   failed status with the cadence due reads `'pass'`, and below it null.
8. Same file: `readClassifierPanel` returns the stored status, the
   unprocessed count past its watermark (system rows excluded), and
   `work`; on a held branch `work` is `'held'`; it writes no row and no
   store state.
9. `grep -n "clearDeferredClose" lib/pipeline/definitions/memory-chain.ts`
   prints one line, inside `owedWorkAtSend`.

**The record.**

10. `lib/piggyback/record.test.ts`, `classifyRecordTurn`, one case per
    row written out: parsed; fell back on a narrative field; both
    failed (layer `piggyback_tagged_block`, a narrative field and the
    `classifier` entry) reads fell back; recovered
    (`per_turn_classifier` with a narrative field) reads fell back; the
    `classifier` entry alone reads not tried; piggyback off reads not
    tried; no report reads not tried; fell back with `cutCause` and
    with `blockCutOff` each read cut off; parsed with `blockCutOff`
    reads parsed.
11. Same file, `buildPiggybackRecord`: of 30 rows with 25 tried, the 20
    newest tried are counted; two models give two lines ordered by
    their newest turn; a line's counts sum to its turns and the lines
    to 20; a null model groups apart; the fell-back list holds at most
    five, newest first, all among the 20, with the classifier's field
    dropped, fields deduplicated, and the cut as `cutCause`, `in-block`
    or none; with no tried row, `anyTried` is false.
12. Same file, on the migrated test database (`createTestDb`):
    `readPiggybackRecordRows` returns at most 200 rows, the branch's
    `ai_reply` rows only (another branch's, a `user_action`, a `system`
    and the opening are excluded), newest first, with each projected
    field read from metadata; its `EXPLAIN QUERY PLAN` names
    `story_entries_position_idx`.

**The panel's state.**

13. `components/story-settings/classifier-panel.test.ts`,
    `classifierPanelState`: a live pass reads running over a failed
    read and over a failed status; held when `work` is `'held'`; a
    `running` status with the branch not held reads running; failed
    carries the bare reason and `owed` exactly when `work` is `'pass'`
    (a `'close'` owes no sentence); idle carries the time, the
    watermark and the waiting count, each null or 0 when absent; no
    read reads loading, a failed read unreadable.
14. Same file, `runNowState`: enabled in idle, failed and unreadable;
    disabled with no reason while loading; disabled with the gate's
    reason when `editBlocked`; disabled while `starting`; disabled with
    the held reason when held; disabled with the not-open reason when
    not `openOnBranch`; each case written out.
15. `components/story-settings/use-classifier-panel.test.tsx` and
    `use-piggyback-record.test.tsx`, the reads mocked: a `settleCount`
    bump re-reads, and the panel keeps its last read while it runs,
    never reading loading again; a branch change reads the new branch; a
    stored cadence change re-reads the panel; a pass started in the
    generation store reads running with no new read.

**The toggle and the slots.**

16. `components/story-settings/memory-knobs.test.ts`: the draft and
    patch carry `piggybackMode`; a toggled draft reports it dirty in its
    place between the cadence and mentioned places; the tab-order case
    lists all eleven keys; every knob key resolves a field label.
17. `components/story-settings/memory-knobs-panel.stories.tsx`: the
    toggle renders enabled and saves through the session, a stored `on`
    switched to a patch carrying `piggybackMode: 'off'` (a
    `PiggybackToggleSaves` story beside `MentionedPlacesToggleSaves`);
    `ThresholdPresetChipWritesTokens` stays as it is: an untouched
    `piggybackMode` isn't in the patch; it disables with the panel in
    `Disabled`; a record slot renders under the toggle and a status slot
    after `Create mentioned places`, and with neither slot the section
    renders as before.

**The views.**

18. `components/story-settings/classifier-status-block.stories.tsx`, one
    story per state, each play asserting its copy through the app's
    i18n keys:
    - idle with all three parts: the line holds the relative time, the
      `entry #n` of the watermark and the waiting count; idle with no
      waiting: the count's text is absent; idle with no run yet: the
      no-update line, and neither time nor entry;
    - running: the running line, and no count or `of` figure;
    - held: the held warning;
    - failed with `owed`: the bare reason and
      `It runs again before your next turn.`; failed without it: the
      reason, and that sentence absent; failed with no stored error:
      the line with no reason; failed with `no-model-selected`: its
      text, and no code; failed with a reason of several lines: one
      paragraph, clamped to three. No failed story has a details
      control;
    - `Run classifier now`: disabled with its reason (asserted as the
      `title` of the button's tooltip wrapper, as `button.stories.tsx`
      reads it) for a run in flight, held and not open; disabled with no
      `title` while loading; enabled in idle, failed and unreadable.
19. `components/story-settings/piggyback-record.stories.tsx`, one story
    per state, each play asserting its copy through the app's i18n keys:
    - on with nothing tried: the none-yet line;
    - a mixed record over two models: the first line reads its model
      with its three counts, the second its model and its parsed count
      alone, with no `0 fell back` or `0 cut off` text anywhere; the
      fell-back lines read their fields, then `cut off at max output`
      for a max-output cut, the in-block cut copy for `blockCutOff`, and
      no cut copy for a turn with neither; canon's footnote shows;
    - all parsed: one line with its parsed count alone;
    - off with earlier tries: the lines show; off with none: the record
      renders nothing; a failed read: the failed line.

    A phone-width story with a 60-character model id keeps its line to
    one line, truncated.

20. Same stories: pressing a fell-back line's `entry #n` calls
    `onOpenEntry` with that entry's id.

**The toasts.**

21. `grep -n "runs again before your next turn" locales/en/common.json`
    prints nothing.
22. `hooks/use-memory-run-outcomes.test.tsx` passes with
    `Memory update failed.` and `Chapter close failed.`;
    `periodic-classifier-failures.spec.ts` and
    `chapter-close-owed.spec.ts`, which read the copy through its keys,
    pass unedited.

**End to end.**

23. `e2e/tests/story-settings-classifier.spec.ts`, on the seeded hero
    story with piggyback on and the cadence set past the backlog
    (`setClassifierCadence`), so no pass chains:
    - before any turn, the record says no turn has tried piggyback;
    - three turns on the mock: one with a parsing `<state>` block, one
      with a malformed block, and one cut right after its `<state>`
      opener (`cutNextNarrative`), since a block cut between two whole
      tags can parse clean and count as parsed. The database shows the third's
      `stateReport.blockCutOff` true and no `cutOff` (Tier 1). The record
      then reads one `seed/narrative` line with one parsed, one fell
      back and one cut off, and lists two fell-back turns;
    - with the toggle switched and unsaved, a fell-back turn's
      `entry #n` raises the leave prompt; Discard lands the reader on
      that entry's row;
    - back on Memory, switching piggyback off and saving writes
      `piggybackMode: 'off'` to `stories.settings`, and the record still
      shows the earlier turns;
    - `Run classifier now` starts a `periodic-classifier` run that
      completes in `pipeline_runs`, and the branch's `processedThrough`
      reaches its newest non-system entry; the idle line then shows no
      waiting count.

    `pnpm test:e2e -- story-settings-classifier` passes after
    `pnpm build:web`.

**Canon.**

24. The canon and wireframe edits under Scope: in are in the PR (review
    check); `pnpm lint:docs` passes.

**Mutation checks**, each recorded in the PR (copy the file aside,
mutate, run, restore with `cp`; never `git stash`):

25. Each turns its named test red: `blockCutOff` passed whenever `cut`
    is set, in-block or not (3); the rebuild dropping
    `priorReport?.blockCutOff` (4); `owedWorkOn` calling
    `clearDeferredClose` (6); parsed checked before fell back (10); the
    `classifier` entry counted as a narrative failure (10); a cut-off
    turn counted under fell back too (11); the fell-back list drawn
    from all 200 rows (11); `runNowState` ignoring `openOnBranch` (14);
    the record's query key without `settleCount` (15); the status view
    appending the rerun sentence whatever `owed` says (18); the record's
    line printing a zero count (19); the narrative report's mark gated on
    `inBlock` instead of `blockOpen` (3).

**Gates.**

26. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs`, `pnpm test:run` and `pnpm test:e2e` pass.

**Shared files, first to land.**

27. `components/story-settings/memory-knob-sections.tsx`'s other four
    sections and `RetrievalBudgetsSection`'s total line are unchanged by
    this slice (diff review), so Slice 7c.8 can replace the line.
28. `ClassifierCadenceSection` with neither slot reads no store and no
    database (its story renders with no providers), so Slice 7c.9 can
    mount it in Story Defaults; the toggle's label and hint name no
    story, branch or model (review check on the locale keys).
29. The route's diff touches only the Memory branch (`:299-315`) and
    its imports.

**What the shared files keep.** Criteria 33, 34 and 38 are Milestone 7's
code, on `main`; the others hold if the other slice landed first.

30. If [Slice 7c.8](./08-memory-headroom.md) has landed:
    `memory-knob-sections.tsx` keeps `RetrievalBudgetsSection`'s
    `summarySlot`; `memory-knobs.ts` keeps `budgetTotalOf`;
    `memory-knobs-panel.tsx` keeps `budgetsSummary` beside `recordSlot`
    and `statusSlot`; the route's Memory branch keeps its
    `budgetsSummary` and the headroom line's `active` beside this
    slice's two props; `lib/pipeline/index.ts` keeps 7c.8's exports.
    7c.8's tests and stories pass unedited. And this slice wires the
    draft's `piggybackMode` into `useMemoryHeadroom`'s settings and its
    debounced re-run (C3), so the assembly derives whether piggyback
    fires, whether suggestions ride it and the ids in brackets from the
    draft: 7c.8's criterion 9 case, toggling the draft's `piggybackMode`
    with a stubbed estimator larger for `on`, passes.
31. If [Slice 7c.1](./01-story-settings-per-tab-saves.md) has landed:
    the route keeps the `requestTab` and `activeTab` it takes from 7c.1's
    tab hook, outside the Memory branch; the Memory branch gains only this
    slice's two props; the record's link still goes through the
    session's `requestLeave`, C1's path for a link out. 7c.1's route and
    session tests pass unedited.
32. If [Slice 7c.2](./02-generation-tab-lead.md) has landed: the route
    keeps its Generation branch, the `'needs lead'` mapping in
    `onCommit`, the Actions menu's props (`gateReason` and the
    `closeChapter` shape), and the `hasTurns` handoff from
    `StorySettingsRoute` to `StorySettingsSurface`.
33. The cut-off marks: `cutOffMark` (`per-turn.ts:129-149`) keeps
    `modelRef` on a `window` mark, and `entry-metadata.ts` keeps it in
    the `cutOff` window arm and in `systemFailure`. `blockCutOff` stays
    in `stateReport`, and the record reads `cutOff.cause` alone.
34. The run's settings: `per-turn.ts:157` and
    `per-turn-piggyback.ts:501` keep reading `ctx.runSettings`, since
    lint bans `appSettingsStore` under `lib/pipeline/definitions/`, and
    new pipeline cases build their context with `phaseContextFor`
    (`lib/pipeline/__tests__/phase-context.ts`).
35. If Milestone 7b's
    [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md)
    has landed: `per-turn.ts`'s `definePipeline` literal (`:599-608`)
    keeps its `anchorMode`.
36. If Milestone 7b's
    [Slice 7b.6](../../07b-diagnostics-hub-probe/slices/06-per-turn-inspector.md)
    has landed: `per-turn.ts:429` and `per-turn-piggyback.ts:627` keep
    `classifierEmbedder(ctx.actionId)`.
37. If [Slice 7c.7](./07-regenerate-summary.md) has landed: `per-turn.ts`
    keeps `'chapter-summary-regen'` in the `blockedBy` at `:605`, and
    `per-turn.test.ts` its assertion of that array (`:209-213`), beside this
    slice's `blockCutOff` cases; `hooks/use-memory-run-outcomes.test.tsx`
    keeps 7c.7's case that a regen's `run_complete` posts nothing,
    beside this slice's three changed strings; `lib/pipeline/index.ts`
    keeps 7c.7's exports beside this slice's. 7c.7's tests pass
    unedited.
38. The route: `app/story-settings/[storyId].tsx` keeps `SettingsShell`
    and its props, the `slot` read beside `tab`, the Models branch's
    landing, and the `active` its Memory branch hands the embedder block
    (`:309`), which rescans the installed models when the tab is shown.
    This slice's `recordSlot` and `statusSlot` sit beside the last
    (review check against the diff), and `tabs.test.ts` and the
    embedder and Models panels' stories pass unedited.

**Milestone 7b's probe slices.** Added when their docs were written
(2026-12-27); the pair is unordered
([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).

39. If Milestone 7b's [Slice 7b.7](../../07b-diagnostics-hub-probe/slices/07-probe-tab-captures.md)
    has landed: the route's Memory branch keeps the Probe section
    (`components/story-settings/probe-section.tsx`) beside
    `MemoryKnobsPanel`, and this slice's `recordSlot` and `statusSlot` go
    on the panel inside whatever wrapper 7b.7 gave the branch. Criterion
    29's "only the Memory branch" is then read against the branch as
    7b.7 left it, not against `:299-315`. `probe-section.test.tsx`
    passes unedited (review check against the diff).

## Tests

- **Unit (vitest, `--project unit`).** The owed read's parity table and
  the panel read in `memory-chain.test.ts`, on its harness; the
  record's classifier, builder and SQL read; `blockCutOff` in the
  schema, the builder and both pipeline tests; the knobs' draft; the
  two state functions. Expected strings and counts are written out,
  never built from the constants under test, and every new assertion is
  mutation-checked: a green run alone doesn't show a test can fail.
- **Hook tests.** The two hooks with their reads mocked, for the
  re-read triggers and the live-pass shortcut.
- **Stories (`storybook` project).** The status view per state with Run
  now's cases, the record per state with the phone width, and the
  Memory knobs panel's toggle and slots. Each status and record story's
  play asserts its copy, so a view that always promises a rerun or
  prints a zero count fails. The toggle-saves story's harness refreshes
  its data synchronously (Required reading).
- **E2E (desktop).** `story-settings-classifier.spec.ts` above, on the
  mock with `setNarrative`, `cutNextNarrative` and `setStructured`, ids
  and metadata read from the database (Tier 1), controls through their
  i18n names (Tier 2), the status block's and the record's scopes by
  testID (Tier 3).
- **Device.** Optional and non-blocking: the record's truncated model
  line and the status block on the slot emulator at phone width,
  recorded in Implementation notes.

## Open questions

None open. Planning settled each question this doc carried
(2026-12-30); the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

One pull request.

### Developer decisions

- **`Run classifier now` asks first over unsaved changes (D1),** against
  the brief's recommendation to leave it. The press goes through the
  save session's `requestLeave`, so a dirty tab gets Save, Discard or
  Cancel and the pass starts once the session is clean.
  `Create mentioned places` sits right above the button. The pass reads
  the stored switch and moves the watermark past the backlog, and no
  later pass revisits that prose, so a press over an unsaved switch
  would have lost those places for good. `Close chapter` already asks
  this way.
- **The five fell-back turns are among the 20 counted (D2),** as the
  brief recommended: the list never names a turn the counts leave out.

### What differs from the brief

- **Both reads pause while the Memory tab is hidden or another screen
  covers this one (I2),** where the brief had no visibility gate. Every
  tab's panel stays mounted, and the embedder block and the Probe
  section beside these two already take the route's `active`. Coming
  back reads again, which is how a turn taken in the reader reaches the
  panel. Both hooks sit on one, `useBranchRead`, which also keeps the
  branch's last good read and never shows another branch's.
- **A press refused because the branch is held toasts the hold's own
  reason,** to restart the app, where the brief sent every refusal
  through the reader's shared copy, which says only that the update
  couldn't start.
- **`blockCutOff` needs a block left unfinished,** where the brief
  passed it on any cut in the trailing block (`cut?.inBlock`). That flag
  is also true for a reply that stops right after a closed block, which
  would count a model's bad block as a setting to raise. Canon's "a cut
  inside the trailing block" backs it, and `data-model.md`'s looser
  sentence was made exact here. `readCutOffReply` now also returns
  `blockOpen`. Three kinds of turn still count as cut off though the cut
  isn't what failed them: a `<state>` that closed with a bad id, or none
  at all, before a cut in `<suggestions>`, and a bad `<state>` followed
  by prose that was cut. Raising the limit shows each for what it is.
- **`running` holds from a pass's end until a read made after it has
  landed,** where the brief would have shown the read from before the
  pass. Seen in the app: an old failure and its rerun promise, for one
  read, after a pass that had succeeded.
- **On a phone the record's counts stand on their own line under the
  model id,** where the brief had one line per model. Beside the counts,
  two of one vendor's models read alike, and the record is there to
  compare them. Kept by the developer, 2027-01-01 (R45). Above a font
  scale of 1.2 they stand there on any screen.
- **The record says what "cut off" means once it counts one,** and for
  which cuts a higher max output is worth trying. The brief had no such
  line, and canon wants the count read as a setting to raise.
- **The status is also read again when the close picked on the branch is
  dropped.** A close refused at its pre-flight drops the pick and runs
  nothing, so no settle followed it. The settings the read turns on are a
  type now, `OwedWorkSettings`, and `OwedWorkRead` a union.
- **A watermark of 0 reads as none,** since an edit of the opening clamps
  it there and no entry has that number.
- **A pending embedder swap refuses the press before it asks to save,**
  so a Discard can't lose an edit for a pass that won't start.

### The brief's other open question

- **The record's empty states follow the stored mode (I1),** as
  recommended: it reports turns run under that mode, so switching
  piggyback on shows the "none yet" line only after Save.

### Provisional, then settled

The coordinator made these four choices while the developer was away,
and the phone layout of the record's counts above. The developer changed
the first (R44) and kept the rest (R45), 2027-01-01.

- **The status block's heading is "Classifier status"** (the developer,
  2027-01-01). It was "Status", as the wireframe's row had it, and on a
  phone, right under `Create mentioned places`, that read as the
  switch's own status.
- **The piggyback toggle's hint says "the fallback classifier" both
  times,** and that a turn whose state doesn't parse "goes to" it. Slice
  7c.9 shows the same hint in Story Defaults. The alternatives are "the
  classifier" and "falls back to".
- **The record's footnote opens with the span it counts,** "Counts up to
  20 of this branch's newest turns that tried piggyback.", the number
  from `RECORD_COUNTED_TURNS`. The alternative is a muted line under the
  heading.
- **The record's list is headed "Newest turns that fell back or were cut
  off".** The alternative is "Newest turns that fell back".

### For later slices

- A new row in `ClassifierCadenceSection` turns the story that counts
  the section's four children red. A new knob key turns two cases of
  `memory-knobs.test.ts` red, and its list of eleven keys wants the key.
- `useBranchRead` is there for another read of a branch on a tab: add its
  name, with the kind its failure logs, to `FAILURE_KIND`.
- Criterion 30's job, the draft's `piggybackMode` in Slice 7c.8's
  estimator, goes to whichever of 7c.3 and 7c.8 merges second.
