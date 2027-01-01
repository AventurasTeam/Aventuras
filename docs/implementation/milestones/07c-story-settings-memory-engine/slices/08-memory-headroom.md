# Slice 7c.8 — Memory headroom and budget warnings

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** nothing left to land
  ([Dependency graph](../milestone.md#dependency-graph)). It builds on
  Milestone 7, all on `main`: the `edit=window` landing with its builder
  `settingsWindowEditHref`
  (`components/app-settings/settings-links.ts:133-138`) and
  `openSetWindow` (`components/reader/set-window.ts:71-81`), the push
  every `Set window` goes through; `SettingsShell`, which mounts every
  panel; the gate that makes `piggybackMode` alone decide whether
  piggyback fires; and the leave rule under which a push to App Settings
  isn't leaving the story. Of all that, the `lib/` layer below reads only
  the gate.
- **Blocks:** [Slice 7c.9](./09-story-defaults.md), which passes its
  own summary into `summarySlot` and reads `budgetTotalOf`.
- **Contracts:** provides the budgets half of
  [C3](../milestone.md#c3--the-memory-tabs-sections-serve-two-hosts).
  Consumes [C1](../milestone.md#c1--story-settings-saves-per-tab)
  ("What a section may assume", "A link out asks first") and
  [C2](../milestone.md#c2--the-definition-save-and-the-lead) (the
  stored definition). Follows
  [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon).
- **Gated by C9:** nothing waits for the canon pass. R1's sentences in
  `story-settings.md → Retrieval budgets` and R6.6's two edits are this
  PR's alone, and the pass skips them (the milestone's R1 and R6.6;
  [Slice 7c.1](./01-story-settings-per-tab-saves.md) leaves R1's here
  too). The row-size warning's measure (R6.6) was settled at planning
  ([Implementation notes](#implementation-notes)).
- **Shares files, unordered (C8):**
  - [Slice 7c.3](./03-classifier-panel-piggyback.md):
    `memory-knob-sections.tsx`, `memory-knobs.ts`,
    `memory-knobs-panel.tsx`, the route's Memory branch and the
    estimator's `piggybackMode` input (C3). And the wireframe
    `docs/ui/screens/story-settings/story-settings.html`, each slice in
    its own section.
  - [Slice 7c.1](./01-story-settings-per-tab-saves.md) and
    [Slice 7c.2](./02-generation-tab-lead.md): the Story Settings route.
  - 7c.3 and [Slice 7c.7](./07-regenerate-summary.md): the
    `lib/pipeline` barrel, append-only.
  - [Slice 7c.4](./04-bundled-pack-guard.md): `generation-context.ts`
    and `generation-context.test.ts`, whose key cases 7c.4 re-points;
    7c.4 edits only the test.
  - Milestone 7b's
    [Slice 7b.2](../../07b-diagnostics-hub-probe/slices/02-probe-capture-simulator.md):
    `lib/retrieval/run.ts`, where 7b.2 instruments `runRetrievalPass` and
    adds a field to the thread and the chapter candidate in
    `assembleCandidates`, beside two of the three row-text expressions
    this slice replaces there: the second to land keeps both;
    `lib/pipeline/definitions/per-turn-retrieval.ts`, where this slice
    removes one comment; and the retrieval barrel, append-only. 7b.2 also
    edits `lib/retrieval/ranker.ts` and `source-rows.ts`, which this
    slice only calls.
- **Works in files Milestone 7 left changed:** the Models tab's override
  row, whose inline `Set window` push this slice moves
  ([C1](../milestone.md#c1--story-settings-saves-per-tab)), the Story
  Settings route, the `lib/ai` barrel and `lib/ai/window-check.test.ts`.
  Criteria 23, 26 and 27 list what stays.
- **Size:** about 18 tasks. The context split 1; the count helper 1;
  the floor read 1; the three row texts named 1; the estimator and its
  render step 1; the parity test 1; the window and state function 1;
  the slot, the total and the panel prop 1; the hook 2; the line, its
  view and stories 2; the route 1; `useSetWindowPush` 1; the E2E 1;
  the row-cost measure 1; the warning 1; canon and the wireframe 1. The
  layout's 15 counted the hook and the line as one each and had no
  row-text task. If planning lands past 20, the row-size warning (the
  row texts, the measure, the warning and their canon) splits off as a
  slice of its own after this one: it shares only the summary slot.

## Goal

Under Story Settings · Memory's retrieval budgets, a line says how much
of the narrative model's window the budgets leave, recomputed as the
Memory draft changes, with canon's non-blocking warnings and a
`Set window` link when the window is unknown, and a warning per type
whose budget is smaller than its rows. This delivers a read-only
estimator in `lib/` that assembles the per-turn narrative prompt the
way a turn does, from SQLite, with empty retrieval, and counts it the
way the pre-send check does; a parity test that holds it to a real
turn; the summary slot and `budgetTotalOf` that Story Defaults reuses;
and the one `Set window` push Story Settings shares with the Models
tab.

## Background

The budgets render as five inputs and a plain total
(`components/story-settings/memory-knob-sections.tsx:328-374`), and
nothing compares them with the narrative model's window, which only the
pre-send check enforces, at send time. Canon's headroom line subtracts
a baseline from that window: the per-turn narrative prompt rendered
with every retrieved bucket empty but the structural floor in place.
The one builder of that prompt, `buildGenerationContext`, reads the
open story's stores and refuses any branch but the open one
(`lib/pipeline/definitions/generation-context.ts:380-388`), while
Story Settings may show a story that isn't open, and the estimate must
reflect an unsaved draft. Under R1 only the Memory tab can hold an
unsaved change when the line computes, so it reads that tab's draft and
stored values for the rest. Canon wins where this summary differs.

## Required reading

- [milestone.md → C3](../milestone.md#c3--the-memory-tabs-sections-serve-two-hosts),
  whole; [C1](../milestone.md#c1--story-settings-saves-per-tab) ("What
  a section may assume", "A link out asks first");
  [C2](../milestone.md#c2--the-definition-save-and-the-lead) (a
  missing or unreadable definition is a state)
- [milestone.md → C8](../milestone.md#c8--shared-files) (the Story
  Settings route, the Memory knobs' files, `generation-context.ts`,
  `per-turn-retrieval.ts`, `settings-links.ts`) and
  [C9](../milestone.md#c9--canon)
- [milestone.md → Definition of done](../milestone.md#definition-of-done)
  ("Headroom is live", "A budget too small for its rows says so") and
  [Open questions](../milestone.md#open-questions) (R1, R6.6, and
  "Facts a slice's first task settles")
- [story-settings.md → Retrieval budgets](../../../../ui/screens/story-settings/story-settings.md#retrieval-budgets),
  whole, and
  [Prompt context](../../../../ui/screens/story-settings/story-settings.md#prompt-context)
- [retrieval.md → Per-type retrieval budgets](../../../../memory/retrieval.md#per-type-retrieval-budgets),
  [Structural floor takes budget first](../../../../memory/retrieval.md#structural-floor-takes-budget-first),
  [Structural floor — always inject](../../../../memory/retrieval.md#structural-floor--always-inject),
  [Budget-fill termination](../../../../memory/retrieval.md#budget-fill-termination)
  (its edge cases) and
  [Token estimation](../../../../memory/retrieval.md#token-estimation)
- [architecture.md → The window figure](../../../../architecture.md#the-window-figure),
  [The pre-send check](../../../../architecture.md#the-pre-send-check)
  and [Prompt sections](../../../../architecture.md#prompt-sections)
- [cadence.md → User-tunable knobs](../../../../memory/cadence.md#user-tunable-knobs)
  (the buffer window the estimate renders)
- [save-sessions.md → Navigate-away guard](../../../../ui/patterns/save-sessions.md#navigate-away-guard--global-intercept)
- Milestone 7's
  [C6](../../07-providers-app-settings-onboarding/milestone.md#c6--settings-deep-links)
  and [C4](../../07-providers-app-settings-onboarding/milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story);
  [Slice 7.7 → The Providers landings](../../07-providers-app-settings-onboarding/slices/07-model-lists-capability-editors.md#the-providers-landings-c6s-second-and-third-rows);
  [Slice 7.14 → Story Settings · Models: the override form](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md#story-settings--models-the-override-form)
  (the window line's `Set window`) and its
  [What a later slice must remember](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md#what-a-later-slice-must-remember)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure),
  [State placement](../../../../code-conventions.md#state-placement),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline)
  and [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Fixture and seed contract](../../../../testing.md#fixture--seed-contract)
  and [Selector strategy](../../../../testing.md#selector-strategy)
- Lessons:
  [Token-counting fixtures must be prose](../../../lessons-learned/token-fixtures-need-real-prose.md#how-to-apply)
  (the parity and measure fixtures),
  [A save-session story harness must refresh synchronously](../../../lessons-learned/save-session-harness-sync-refresh.md#how-to-apply),
  [Storybook viewport → `useTier` is asynchronous](../../../lessons-learned/storybook-viewport-usetier-async.md#how-to-apply)
  and
  [One `exhaustive-deps` suppression opts out of the compiler](../../../lessons-learned/exhaustive-deps-suppression-disables-the-compiler.md#how-to-apply)
  (the hook's effects)

## Scope: in

### First task: one assembly, or a second builder

The milestone left this to the first task; planning settled it as
**Option A**, and [Implementation notes](#implementation-notes) record
it. The parity test below holds either way.

**Why the turn's builder can't serve as it is.**
`buildGenerationContext` takes run identity and flags only
(`generation-context.ts:366-369`). It refuses unless the open story is
this branch and the entities store holds it (`:380-386`), takes
`definition` and `settings` from the open story (`:388`), the branch's
entities and lead from `entitiesStore` (`:411`, `:498-502`), and the
floor and ranked rows from the retrieval phase's intermediate
(`:430-431`). With no intermediate the floor renders empty, not
missing. The estimator runs from a story that may not be open, over a
draft, with a floor no pass ranked.

**Option A: one pure assembly both callers feed (chosen).**

- `generation-context.ts` splits in three. `readGenerationSources`
  holds today's SQLite reads of the buffer, the last turns and the
  scene source (`:395-410`). `assembleGenerationContext(sources, flags)`
  holds the transform (`:413-593`) and reads no store: it takes the
  `definition`, the `settings`, those reads, the branch's `Entity[]`,
  the id map, and a retrieval input of the floor, the selected rows per
  type and `selectedLocationIds`, or none. `buildGenerationContext`
  keeps its signature, its guards and its store reads, and calls the
  two. Its three callers (`per-turn.ts:171`,
  `per-turn-piggyback.ts:486`, `suggestion-refresh.ts:127`) don't
  change. The names are this slice's; only the file is shared.
- The estimator calls the same two with the branch's entities read
  from SQLite, as the working-set load reads them
  (`lib/actions/stories/operational.ts:195`), and with the floor below
  and every selected list empty.
- Touches `generation-context.ts` alone among existing pipeline files;
  7c.4 edits its test. No behaviour changes:
  `generation-context.test.ts` passes with additions only.
- What stays duplicated is the narrative phase's glue: the two flags,
  the two renders and the sections input (`per-turn.ts:162-191`,
  `:211-216`), about twenty lines of calls to exported functions.
  `per-turn.ts` is a hotspot C8 doesn't list for this slice, so it is
  not edited; the parity test holds the glue.

**Option B: a second builder held by the parity test.**

- A builder in the estimator's file rebuilds the context from SQLite,
  copying the transform (`generation-context.ts:413-593`): about 180 lines with the entity,
  floor and lead projections.
- Touches no existing file.
- Every later change to the context, a variable, a projection or a
  lead rule, must land twice. The parity test catches only what its
  seeded branch exercises, and the existing key tests
  (`generation-context.test.ts:239`, `:631`) cover the first builder
  only.

**Why A.** B's cost recurs with every prompt change and its
only guard is a fixture; A's cost is one refactor whose behaviour the
existing tests already pin.

### The count the pre-send check would make

- `promptEstimateOf(prompt: PromptHalves, sections?: PromptSectionsInput): number`
  in `lib/ai/prompt-sections.ts`, exported from `lib/ai`. It returns
  what the window check counts for that request: the system half
  through the count cache when it isn't blank (`promptParams`, which
  leaves a blank half's `instructions` out, `lib/ai/generate.ts:237-242`;
  `countPromptTokens`, `lib/ai/context-window.ts:188-210`), plus the user half as
  `countSections` prices it (`prompt-sections.ts:41-97`), its history
  from stored counts through `countWithStoredProse`. Without
  `sections`, the user text is counted whole.
- `countSections` keeps its log. The counting moves into a helper both
  call, so `promptEstimateOf` logs nothing and primes nothing: the
  check primes the user half (`generate.ts:301`) only for a text it will
  send.
- Like the check, it reserves nothing for the reply and adds no margin.

### The floor without a pass

- `readStructuralFloor(queryAll, input)` in
  `lib/retrieval/floor-read.ts`, exported from `lib/retrieval`, with
  `input` of `branchId`, `storeEntities`, `sceneEntityIds` and
  `currentLocationId`. It composes `loadSourceRows`, the places
  disabled around the scene through `placeModes`, and
  `buildStructuralFloor` as `runRetrievalPass` does
  (`lib/retrieval/run.ts:316-342`), with no sync stage, no embed and no
  write. It returns the floor and the source rows, which the row-cost
  measure also reads for every type but happenings.
- **It stays a copy**, about ten lines of glue over functions already
  exported, held to `runRetrieval`'s floor by a test. An export from
  `run.ts:316-342` would sit on the very lines Milestone 7b's Slice
  7b.2 instruments (its `source_load` stage at `:315` and
  `floor_queries` at `:323`), so the two slices would collide there.
  The only `run.ts` lines this slice changes are the three row texts
  below.

### The estimator

```ts
// lib/pipeline/definitions/narrative-baseline.ts, both exported from lib/pipeline
type NarrativeBaselineInput = {
  branchId: string
  definition: StoryDefinition
  settings: StorySettings
}

// Reads, assembles and renders; counts nothing. The parity test's seam.
function narrativeBaselinePrompt(
  ctx: { db: DbCtx['db']; queryAll: QueryAll },
  input: NarrativeBaselineInput,
): Promise<{ prompt: PromptHalves; sections: PromptSectionsInput }>

type NarrativeBaseline =
  | { status: 'ok'; baselineTokens: number; bufferTokens: number }
  | { status: 'error'; detail: string }

// narrativeBaselinePrompt, then promptEstimateOf over its result.
function estimateNarrativeBaseline(
  ctx: { db: DbCtx['db']; queryAll: QueryAll },
  input: NarrativeBaselineInput,
): Promise<NarrativeBaseline>
```

- **Reads**, all from SQLite: the scene source
  (`readSceneSource`, through `inheritedEntryMetadata`), the branch's
  entities, the floor through `readStructuralFloor`, and the buffer and
  last turns through `readGenerationSources`. The caller passes
  `settings` with the Memory draft already laid over the stored values
  (below).
- **Assembly** through `assembleGenerationContext` with the
  `perTurnNarrative` template, a fresh id map, `priceHistory: true`, the
  floor and empty selected lists. The flags are a turn's:
  `piggybackFires` from `resolvePiggybackFires({ piggybackMode })` and
  `suggestionsFire` from that and
  `resolveSuggestionEmission(settings).settingsAllowEmission`, as
  `per-turn.ts:162-177` composes them.
- **Render**, in `narrativeBaselinePrompt`, as the narrative phase
  does: the sectioned render and the render with every entry's content
  blank (`per-turn.ts:180-190`), returned as the prompt halves and the
  sections input the call gets (`:211-216`), history prose included.
- **Count**, in `estimateNarrativeBaseline`: `baselineTokens` is
  `promptEstimateOf` over that prompt and those sections;
  `bufferTokens` is the sections' history prose tokens, read from the
  buffer and not from the rendered `history` section, so a pack
  without that section still projects
  ([Retrieval budgets](../../../../ui/screens/story-settings/story-settings.md#retrieval-budgets)).
- **The bundled pack.** `renderTemplate` renders the bundled pack only
  (`lib/prompts/index.ts:42-50`); the Pack tab is parked.
- **No store.** It reads none, so a story that isn't open estimates as
  an open one does. Lint already bans `appSettingsStore` under
  `lib/pipeline/definitions/`.
- **Failures are a state.** `narrativeBaselinePrompt` may throw;
  `estimateNarrativeBaseline` turns a throwing read or render into
  `{ status: 'error' }`, logs one warning, and never rejects.
- The excluded user action: the estimate renders the branch as it
  stands, so the next action isn't in it, as canon says.

### The parity test

`lib/pipeline/definitions/narrative-baseline.test.ts`, on the phase
database (`lib/pipeline/definitions/__tests__/phase-db.ts`):

- **The branch.** Entries of real prose, one with a null
  `content_tokens`, the buffer spilling across a closed chapter under
  `protectedBuffer`, a `user_action` at the tail; an in-scene character
  with a faction and a held item; a current location with a loose item;
  an active thread; `always` lore and entity rows; a flagged lead; a
  place on the map with no parent. The same rows go to SQLite and to
  the stores a turn reads.
- **The turn.** The per-turn pipeline's narrative phase runs, as
  `per-turn.test.ts:162-181` runs it, its context built with
  `phaseContextFor` (`lib/pipeline/__tests__/phase-context.ts`), with a mocked `streamText` that
  records its options, and with a retrieval intermediate whose floor is
  `readStructuralFloor`'s and whose every bundle selected nothing.
- **The assertions.** `narrativeBaselinePrompt`'s `prompt` equals the
  `prompt` the turn passed to `streamText`, and its `sections` equal
  the turn's `sections` (the halves, the blank halves and the history
  prose; `renderMs` aside). `estimateNarrativeBaseline`'s
  `baselineTokens` equals `promptEstimateOf` over the turn's recorded
  prompt and sections, and its `bufferTokens` the turn's
  `sections.history.prose.tokens`. Each holds with piggyback `on` and
  suggestions enabled, with piggyback `off`, and in full mode.
- **The other links.** `promptEstimateOf` equals the check's estimate
  (`lib/ai/window-check.test.ts`), and `readStructuralFloor` equals
  `runRetrieval`'s floor (`lib/retrieval/floor-read.test.ts`), so the
  chain from the estimator to the check is closed.

### The figure and its states

- **The window** comes from the stored narrative target:
  `resolveModel('narrative', modelConfigOf(appSettings, storedSettings))`
  (`lib/ai/resolve-model.ts:19-29`, `:77-107`), then
  `generationWindow` (`lib/ai/context-window.ts:72-78`). App settings
  come through `appSettingsStore.useAppSettings`, so a window set in
  App Settings shows on return without a new estimate. The Models tab's
  draft is never read (R1).
- **A pure state function**, `memoryHeadroomState(input)` in
  `components/story-settings/memory-headroom-state.ts`, over the budget
  total (`budgetTotalOf`), the latest estimate (none yet, pending,
  `ok` or `error`), the window resolution, `fullChapterInBuffer` and
  `chapterTokenThreshold`. It returns one of: `loading`, `fits`,
  `peak`, `over`, `baselineOver`, `unknownWindow`, `unconfigured`,
  `error`, each with the figures its copy needs.
- **Canon's rules**
  ([Retrieval budgets](../../../../ui/screens/story-settings/story-settings.md#retrieval-budgets)),
  in this order: a target that doesn't resolve is `unconfigured`, with
  no link; an unknown window is `unknownWindow`, with `Set window`; no
  estimate yet is `loading`; an error is `error`, still warning when
  the total alone exceeds a known window; `remainingNow <= 0` is
  `baselineOver`; a total above `remainingNow` is `over`; the peak
  projection, when full mode is on, the threshold is valid and above
  `bufferTokens`, and the total exceeds `remainingAtThreshold`, is
  `peak`; else `fits`. `over` beats `peak`. The two unestimated states
  show the baseline's figure when there is one, and the loading or
  error note when there isn't.
- **Rounding never overstates headroom.** Figures over 1,000 round to
  the hundred: a remaining figure down, a used or over figure up, as
  `displayEstimate` already rounds (`lib/ai/context-window.ts:326-328`).
- **Copy and treatment** are canon's: the total line, and the warnings
  as `Tag tone="warning"` with a muted explanation, the cadence
  indicator's treatment (`memory-knob-sections.tsx:301-308`).
- **Never blocking.** The line registers nothing with the save session
  and publishes no `invalidReason`; Save works in every state.

### When it runs

`useMemoryHeadroom` in `components/story-settings/use-memory-headroom.ts`
owns the estimate's lifecycle.

- **Only while shown.** It takes `active` from the route (below) and
  starts no estimate while that is false. Every panel stays mounted, so
  without it the estimate would run on screen open behind any tab.
- **An estimate starts** when the line turns active; on a branch
  change; on a new head entry of the branch, from the entries store's
  tail when the story is open; when a run or a reversal settles (the
  generation store's `settleCount`, which `hooks/use-entry-index.ts`
  reads for the same reason), since a classifier pass or a close changes
  the floor without moving the head; when the stored `settings` or
  `definition` change, as a save on any tab does; and when the screen
  regains focus. A cold story's head can't move while this screen is
  focused, so focus covers it.
- **A draft change** to `fullChapterInBuffer`, `partialChapterBuffer`,
  `protectedBuffer` or `piggybackMode` starts one estimate about 200 ms
  after the last change. While `partialChapterBuffer` or
  `protectedBuffer` fails its rule (`components/story-settings/memory-knobs.ts:110-120`),
  none starts and the last figure holds.
- **No estimate for the synchronous inputs.** A change to a budget,
  the threshold, full mode's projection or the app settings' window
  recomputes the state in the same render.
- **Stale responses are dropped:** only the newest start counts; an estimate
  that lands after a newer one started, or after the line went
  inactive, changes nothing. A branch change drops the held figure, so
  one branch's estimate never shows on another.
- **The draft laid over the stored values.** The estimate's settings
  are the stored settings with the draft's three buffer keys, and
  `piggybackMode` (the draft's once 7c.3 has added it, the stored one
  until then). Everything else is stored: the definition with its
  calendar, the suggestion settings, `composerWrapPov`.
- **Cost.** No read is cached. One estimate took 6 to 9 ms on desktop,
  and the reads that don't depend on the draft (entities, scene, floor)
  were to be cached per branch and refresh trigger only if one estimate
  passed about 100 ms on the slot AVD. The check there passed 100 ms and
  the cache was not built
  ([Implementation notes](#implementation-notes), with the figures).
- **The token encoder.** Only opening a story warms it
  (`afterBranchPublished`, `lib/actions/stories/operational.ts`), and
  building it blocks the JS thread for about 285 ms on desktop and a
  second on the emulator. On a screen entered cold the first estimate
  waits two animation frames, so `Estimating prompt headroom…` has
  painted, and warms it then. Not an idle callback: on Android that can
  run ahead of the paint
  ([lesson](../../../lessons-learned/rn-requestidlecallback-has-no-idle-signal.md)).

### The slot, the total and the panel (C3)

- **`summarySlot?: ReactNode`** on `RetrievalBudgetsSection`
  (`memory-knob-sections.tsx:328-374`). Given, it renders where the
  plain total line renders (`:365-371`), and stays mounted while a
  budget is invalid: `budgetTotalOf` is null then, and the host's node
  shows nothing. Unmounted instead, the line would lose its figure each
  time a field is emptied to retype it, and flash its loading note.
  Absent, the plain line renders as today, under the same condition and
  testID.
- **`budgetTotalOf(draft: Pick<MemoryKnobsDraft, 'retrievalBudgets'>): number | null`**
  in `components/story-settings/memory-knobs.ts`: the five summed,
  null when any fails `KNOB_RULES.budget`. The plain line uses it.
- **`budgetsSummary?: (draft: MemoryKnobsDraft) => Exclude<ReactNode, undefined>`** on
  `MemoryKnobsPanel` (`memory-knobs-panel.tsx:25-31`). The panel owns
  the draft (`:43-44`), so the route can't build a node from it; the panel
  calls this with its live draft and passes the result as `summarySlot`,
  as it passes `embedder` (`:77`).
- These three names are read by 7c.9 and sit in files 7c.3 also
  edits; they are not renamed after this slice.

### `Set window` (C1)

- **One push.** `useSetWindowPush()` in
  `components/story-settings/set-window.ts` returns
  `(ref: { providerId: string; modelId: string }) => void`. It calls
  `openSetWindow` (`components/reader/set-window.ts:71-81`) with the
  link `settingsWindowEditHref` builds for the ref, Story Settings'
  session's `requestLeave`
  (`components/settings/save-session-core.tsx:552-561`) as the guard and
  `router.push` as the open. Clean, it pushes at once; dirty, the
  Unsaved changes dialog decides. `openSetWindow` never throws at its
  caller: it logs `reader.set_window_failed` and toasts. The fields it
  logs are the ref, as the truncation toast's are
  (`app/_layout.tsx:116`). No story-leave modal: a push to App Settings
  isn't leaving the story under Milestone 7's leave rule (its C4).
- **The line's link** shows in `unknownWindow` only, with the resolved
  narrative target's provider and model as the ref.
- **Shared with the Models tab's override row**, which pushes the same
  link inline: `setWindowFor(target)` in
  `components/story-settings/models-panel.tsx:266-273`, handed to the
  form as `onSetWindow` (`:353`). This slice moves that push into
  `useSetWindowPush` and hands the row the function it returns.
  `setWindowFor` goes, and with it the panel's `useRouter`,
  `useStorySettingsSaveSession`, `openSetWindow` and
  `settingsWindowEditHref`, which nothing else there reads. The one
  difference is the failure log, which names the ref where the row's
  named its slot. After it one function emits the link from Story
  Settings, and this slice adds no builder (C8).

### The route

- **The Memory branch** (`app/story-settings/[storyId].tsx:298-314`)
  passes `budgetsSummary`, which renders `MemoryHeadroomLine` with the
  story id, the current branch (`:208`), the stored settings and
  definition from the panel data (`:200-203`), the draft, and `active`.
- **`active`** is true only while the shell shows the Memory tab and
  the screen is focused: `activeTab === 'memory'` (`:183-184`) and
  `useIsFocused` (`:144`). The embedder block in the same branch takes
  an `active` of its own (`:309`), the shown tab without the focus, and
  rescans the installed models each time it turns true: it stays as it
  is. Until 7c.1 lands, `activeTab` is the route's current selection;
  after it, the value 7c.1's tab hook returns, which the route keeps
  bound to that name
  ([Slice 7c.1](./01-story-settings-per-tab-saves.md)). A
  `requestTab('memory')` that the leave prompt defers changes no
  `activeTab` until the queued `selectTab` runs, and the line never
  reads the `tab` parameter, so no estimate starts behind a dirty tab.
- **The definition.** Once 7c.2 has landed, the line reads
  `StoryDefinitionState` from the panel data
  (`components/story-settings/panel-data.ts`, 7c.2's): it estimates over
  the `ok` member's `definition`, shows the `error` note for `missing`
  and `corrupt` without estimating, and parses nothing itself. Until
  then, `data.definition` is unparsed (`panel-data.ts:65`), so the
  line's file derives the same three states with
  `storyDefinitionSchema.safeParse` in one small function, which 7c.2's
  landing deletes.
- **Another tab's unsaved change** is ignored until 7c.1 lands; after
  it, none can exist (C1).

### The line

- `components/story-settings/memory-headroom.tsx`: `MemoryHeadroomLine`
  runs the hook, which returns the state; `MemoryHeadroomView` renders a
  state, takes `onSetWindow`, and reads no store, so stories render it
  without a database.
- First load shows `Estimating prompt headroom…`; a recompute keeps the
  previous figure with no layout jump.
- At phone width the copy wraps with no horizontal scroll.

### The budget-below-row-size warning (R6.6)

It counts the rows that cost more than their type's whole budget, and
names the largest: settled at planning
([Implementation notes](#implementation-notes)).

- **The three row texts get names.** `assembleCandidates` composes the
  happening, thread and chapter texts inline
  (`lib/retrieval/run.ts:843-847`, `:878`, `:901`). They become
  `happeningRenderedText`,
  `threadRenderedText` and `chapterRenderedText` in
  `lib/retrieval/rendered-text.ts`, beside `entityRenderedText` and
  `loreRenderedText` (`:171-182`), exported from `lib/retrieval`. Each
  returns exactly the string its line builds today: a happening's
  title, description and knowers line (`happeningKnowersLine`, the
  line's input); a thread's `title (status)` and description; a
  chapter's title, summary and theme. `assembleCandidates` calls them
  in place of its three `lines(...)` expressions: three call sites in
  `run.ts`, no candidate changed, and Slice 7b.2's two added candidate
  fields kept if it has landed.
  The measure calls the same functions, so the ranker and the measure
  can't price different texts.
- **The measure.** `readRowCosts(queryAll, input)` in
  `lib/retrieval/row-costs.ts`, exported from `lib/retrieval`, reads
  each type's poolable rows: id, name and the text the ranker would
  price, which is an entity's `entityRenderedText` over the floor read's
  views (`rendered-text.ts:171-176`), lore's `loreRenderedText`, and the
  three named above. The source rows leave happenings out on purpose
  (`lib/retrieval/source-rows.ts:32-39`) and `loadHappeningRows` reads
  them by id, so the measure reads the branch's happenings itself, in
  this file, with the awareness of the scope a turn takes
  (`awarenessScope`, `per-turn-retrieval.ts:78-83`).
  `rowsOverBudget(rows, budget)` prices a row as the ranker prices a
  candidate, `tokenCost` (`lib/retrieval/ranker.ts:143-149`), and
  returns the count of rows over the budget, the type's row count, and
  the largest row's name and cost.
- **A budget of 0 warns about nothing.** It is valid
  (`KNOB_RULES.budget`) and reads as the type turned off, so
  `rowsOverBudget` returns no rows for it. Any budget of 1 or more
  warns.
- **Pool by a row's own attributes**: not `disabled`, not `always`
  (floor rows spend no budget), a poolable status; happenings priced
  at the branch's current scene. The current scene's floor seating is
  ignored, since a seated row returns to the pool when the scene moves.
- **Cost bounds.** An o200k token spans at least one byte, so a row
  whose UTF-8 length plus its type's overhead fits the budget can't
  exceed it and needs no encoding. A row is encoded only once a budget
  could be too small for it, and its count is kept until the next
  refresh, so no row is encoded twice per refresh.
- **Refresh** re-reads the rows with the estimate's triggers, not with
  draft edits: the texts don't depend on the draft. The comparison with
  the draft's budgets runs about 600 ms after the last budget edit,
  since a budget typed digit by digit passes through values every row
  exceeds. The total and the headroom line still follow each edit at
  once.
- **Rendered in the summary slot**, under the headroom line, one
  warning per type with a row over its budget: `Tag tone="warning"`
  and a muted line giving the type, how many of its rows are over, the
  budget, and the largest row by name with its cost, so the user knows
  which row to shorten. No per-input prop: the warning stays inside C3's
  slot, which Story Defaults fills without it. It never blocks Save.
- **The stale comment.** The comment at
  `lib/pipeline/definitions/per-turn-retrieval.ts:389-392`, which says
  the Story Settings warning doesn't exist yet, goes. The
  `retrieval.type_seated_nothing` and `retrieval.candidate_too_large`
  logs stay.

### Locale keys

`locales/en/story-settings.json` gains keys under
`memory.headroom.*` for the line's states, `Set window`, and the
row-size warning; none is renamed (C8).

### Canon and comments this PR edits

- **R1, in
  [story-settings.md → Retrieval budgets](../../../../ui/screens/story-settings/story-settings.md#retrieval-budgets),
  this PR's alone:** the milestone's R1 has C9's pass skip these
  sentences, and 7c.1's PR leaves them to the slice that builds the
  estimator. Three sentences change:
  - "assembles the `per-turn` narrative context using Story Settings'
    current unsaved draft (`fullChapterInBuffer`,
    `partialChapterBuffer`, `protectedBuffer`, `piggybackMode`,
    `definition`, suggestions, active pack, calendar)" becomes: the
    Memory tab's unsaved draft of those four Memory keys, over the
    story's stored values for the rest (the definition and its
    calendar, the suggestion settings, the bundled pack).
  - "Editing any of the five budget inputs, `chapterTokenThreshold`, or
    the draft narrative model on the Models tab recomputes
    synchronously" loses the Models tab: a change to the stored window
    in App Settings recomputes synchronously instead.
  - "`window`: resolved via `generationWindow()` from the draft
    narrative target" becomes the stored narrative target: the story's
    saved override if set, else the narrative profile.
- **This slice's own, in the same section:** the triggers gain a run
  ending, a save, and the screen regaining focus; the rounding rule;
  the line runs only while the Memory tab is shown.
- **R6.6, this PR's alone**, since its measure is settled at this
  slice's planning; the milestone's R6.6 has the pass skip both:
  - [story-settings.md → Retrieval budgets](../../../../ui/screens/story-settings/story-settings.md#retrieval-budgets)
    gains the warning: what it measures, where it renders, its copy,
    that it never blocks Save, and when it refreshes.
  - [retrieval.md → Budget-fill termination](../../../../memory/retrieval.md#budget-fill-termination):
    the edge case's "below the median happening size" becomes the
    settled measure.
  - The wireframe, `story-settings.html`, gains the warning beside the
    headroom line's preview cycle (`:1003-1012`, and its script at
    `:1550-1603`), in the same commit. Slice 7c.3 edits the same file's
    classifier panel; neither touches the other's section.
- **Comments.** The comment at `per-turn-retrieval.ts:389-392` (above).

## Scope: out

- **Story Defaults' total line** against the default narrative window,
  and its warning: [Slice 7c.9](./09-story-defaults.md), which passes
  its own node into `summarySlot`.
- **The `piggybackMode` key, its toggle and its record**:
  [Slice 7c.3](./03-classifier-panel-piggyback.md). This slice only
  reads the key once it exists.
- **Tab selection, the guarded entry and the deferred `tab`
  parameter**: [Slice 7c.1](./01-story-settings-per-tab-saves.md).
- **The definition save and its parsed states**:
  [Slice 7c.2](./02-generation-tab-lead.md).
- **The `Set window` landing, its builder and the window editor**, and
  **the Models tab's override form and its window line**, all shipped in
  Milestone 7, apart from the shared push.
- **The Probe section** of the same tab (Milestone 7b's 7b.7), whose
  switch saves as a section of its own and is no key of the draft the
  line reads
  ([story-settings.md → Probe](../../../../ui/screens/story-settings/story-settings.md#probe)).
- **The budgets' runtime behaviour**, which stays literal: no clamping
  against the window, no spillover
  ([Structural floor takes budget first](../../../../memory/retrieval.md#structural-floor-takes-budget-first)).
- **The pre-send check and a turn's own count**, unchanged; probe
  captures, unchanged.
- **Other tabs' drafts.** None exists once 7c.1 lands (R1).
- **Custom packs.** The estimate renders the bundled pack; the Pack tab
  is parked.
- **The budgets' defaults**, which followups'
  [Tuning and play testing](../../../../followups.md#tuning-and-play-testing)
  expects to rise.

## Acceptance criteria

**The assembly and the count.**

1. `lib/pipeline/definitions/generation-context.test.ts` passes, and
   `git diff main -- lib/pipeline/definitions/generation-context.test.ts`
   shows added lines only. A new case assembles the narrative context
   through `assembleGenerationContext` with `currentStoryStore` and
   `entitiesStore` empty.
2. `lib/ai/window-check.test.ts`: for a `streamText` call with a priced
   history, one with a blank system half, and one with no sections,
   `promptEstimateOf` over the same prompt and sections equals
   `call.promptEstimate()`; `promptEstimateOf` writes no
   `provider.prompt_sections` log and primes no count.
3. `lib/retrieval/floor-read.test.ts`: on a branch with an in-scene
   character holding an item, its faction, a current location with a
   loose item, an active thread, `always` entity, lore and thread rows,
   and a place disabled through its ancestor, `readStructuralFloor`'s
   floor equals `runRetrieval`'s `floor` field by field, views aside.

**The parity test.**

4. `lib/pipeline/definitions/narrative-baseline.test.ts`, on the branch
   Scope: in describes: `narrativeBaselinePrompt`'s `prompt` equals the
   `prompt` the turn passed to `streamText` and its `sections` equal the
   turn's (`renderMs` aside); `estimateNarrativeBaseline`'s
   `baselineTokens` equals `promptEstimateOf` over the turn's recorded
   prompt and sections, and its `bufferTokens` the turn's
   `sections.history.prose.tokens`; each with piggyback `on` and
   suggestions enabled, with piggyback `off`, and in full mode. Passing
   no floor to the render step turns it red (mutation check, copy aside
   and restore).
5. Same file: with every store empty the estimate's figures equal the
   ones with the story open; a read or render that throws returns
   `{ status: 'error' }` and logs one warning, and the promise resolves.

**The figure.**

6. `components/story-settings/memory-headroom-state.test.ts` returns
   each state from its inputs: `fits`; `peak`, including a custom-pack
   baseline smaller than `bufferTokens`, floored at zero; `over`;
   `baselineOver` at `remainingNow` of zero and below; `unknownWindow`;
   `unconfigured` for each failure `resolveModel` returns; `loading`;
   `error` with and without the total over a known window. `over` beats
   `peak`; no `peak` with full mode off, an invalid threshold, or a
   threshold at or below `bufferTokens`. Rounding: remaining rounds
   down, used and over round up, above 1,000.
7. Same file: the window comes from the stored narrative override when
   one is set, else the narrative profile; a Models-tab draft passed in
   changes nothing.

**When it runs.**

8. `components/story-settings/use-memory-headroom.test.tsx`, with fake
   timers and a stubbed estimator: nothing runs while `active` is
   false; one estimate on turning active; one for two buffer edits
   within 200 ms; none for a budget, threshold or full-mode projection
   edit, whose state changes in the same render; none while a buffer
   field is invalid, with the figure held; one each for a branch change,
   a new head entry, a settled run, changed stored settings
   and regained focus; an estimate resolving after a newer one changes
   nothing; a branch change drops the held figure; a new app settings
   snapshot with a window changes the state with no estimate.
9. If Slice 7c.3 has landed: same file, toggling the draft's
   `piggybackMode` starts one debounced estimate whose settings carry
   the draft's mode, and a stubbed estimator returning a larger figure
   for `on` changes the line. Until then the estimate carries the
   stored mode.

**The slot and the panel.**

10. `components/story-settings/memory-knobs.test.ts`: `budgetTotalOf`
    sums the five and returns null when any fails `KNOB_RULES.budget`.
11. `components/story-settings/memory-knobs-panel.stories.tsx`: without
    `budgetsSummary` the plain total line renders as today; with it, a
    play edits a budget and the slot shows the new total from the live
    draft; with a budget invalid, neither shows a line. In
    `memory-headroom.stories.tsx`, a play empties a budget and types it
    again, and the figure comes back with no loading note.

**The line.**

12. `components/story-settings/memory-headroom.stories.tsx`: a story
    per state, each play asserting the copy through its i18n key;
    `unknownWindow` shows `Set window` and `unconfigured` doesn't; a
    recompute keeps the previous figure; a stored definition that is
    `ok` estimates, and one `missing` or `corrupt` shows the `error`
    note with no estimate, a story each, whether the states come from
    7c.2's `StoryDefinitionState` or this slice's own parse; at phone
    width no state scrolls horizontally.
13. Same stories, with the save-session harness: in `over` with a dirty
    draft, Save is enabled and its commit carries the draft.

**`Set window`.**

14. `components/story-settings/set-window.test.tsx`: clean, the push
    goes at once to `settingsWindowEditHref`'s link for the ref; dirty,
    the Unsaved changes dialog opens, Discard pushes, Cancel pushes
    nothing; a push that throws is logged and toasted, not thrown.
    Outside tests and stories, `rg -ln "settingsWindowEditHref"` over
    `components/story-settings` and `app/story-settings` prints
    `set-window.ts` alone, where it prints `models-panel.tsx` today.
15. `e2e/tests/story-settings-headroom.spec.ts`, on the seeded dataset,
    whose `seed/narrative` model has no window
    (`lib/db/devtools/seed-dataset.ts:2134-2145`): App Settings ·
    Embedding models opens the hero story's Memory tab, which opens no
    story, and the line shows the unknown-window copy with a figure.
    A budget edit, `Set window`, then Discard in the Unsaved changes
    dialog lands on App Settings with `seed/narrative`'s window editor
    open, and the story's stored budgets are unchanged in the database.
    Setting 65,536 there writes `contextWindowOverrides` on `prov_local`
    in the database, and back on Story Settings the line shows the
    known-window copy for 65,536. The editor's locators exist
    (`windowEditor`, `windowInput` and `windowSave` in
    `e2e/locators/settings.ts`).

**The row-size warning.**

16. `lib/retrieval/rendered-text.test.ts`: `happeningRenderedText`,
    `threadRenderedText` and `chapterRenderedText` return the strings
    `assembleCandidates` built inline, a common-knowledge happening and
    one with knowers among the cases; `run.test.ts` passes unedited; and
    `rg -n "renderedText: lines\(" lib/retrieval/run.ts` prints nothing.
    `lib/retrieval/row-costs.test.ts`: on a seeded branch with tiny
    budgets, each type's cost for a row equals the `tokensEstimated`
    `runRetrieval`'s trace gives the same row; `rowsOverBudget` counts
    the rows over the budget and gives the largest row's name and cost;
    a budget of 1 counts every row and a budget of 0 none; `disabled`
    and `always` rows are not counted; a type with no rows warns
    nothing; with a spy on the tokenizer, no row whose UTF-8 length plus
    overhead fits the budget is encoded, and lowering the budget twice
    encodes no row a second time.
17. `memory-headroom.stories.tsx`: a happenings budget below some
    happenings shows the warning with the type, the count, the budget
    and the largest happening's name and cost, and Save still commits
    (play); the same budget at 0 shows none. In
    `use-memory-headroom.test.tsx`, budget edits within 600 ms compare
    once, with the last value.
18. `rg -n "Until the Story Settings warning exists" lib` prints
    nothing, and `git diff main -- lib/pipeline/definitions/per-turn-retrieval.ts`
    shows only that comment's lines removed, whether or not 7b.2 has
    landed.

**The pairs.**

19. If [Slice 7c.3](./03-classifier-panel-piggyback.md) has landed:
    its `piggybackMode` key and toggle, `recordSlot` and `statusSlot`
    on `ClassifierCadenceSection` and `MemoryKnobsPanel`, and the
    route's props for them stay; `useMemoryHeadroom`'s settings take
    the draft's `piggybackMode` (criterion 9); its tests pass unedited.
20. If [Slice 7c.1](./01-story-settings-per-tab-saves.md) has landed:
    `active` reads the `activeTab` its hook returns, and the route's use
    of the hook stays outside the Memory branch (review check against
    the diff), and its route and session tests pass unedited.
21. If [Slice 7c.2](./02-generation-tab-lead.md) has landed: its
    Generation branch, its refusal mapping in `onCommit` and its menu
    props stay; the line reads `StoryDefinitionState` and its own parse
    is gone (`rg -n "storyDefinitionSchema" components/story-settings/memory-headroom.tsx`
    prints nothing); criterion 12's `ok`, `missing` and `corrupt`
    stories pass on 7c.2's state; a definition save re-runs the
    estimate (criterion 8's stored-values case, on the definition).
22. If [Slice 7c.4](./04-bundled-pack-guard.md) has landed: the key
    cases it re-pointed in `generation-context.test.ts` (each
    `generationContext` template's keys) pass unedited, run on
    `buildGenerationContext`, which keeps its signature.
23. The Models tab's override row: its `onSetWindow` is the function
    `useSetWindowPush` returns and no inline push of the link remains
    (review check against the diff), and the four `SetWindow…` plays in
    `models-panel.stories.tsx` (Slice 7.14's criterion 8) pass unedited.
    In `app/story-settings/[storyId].tsx` the route keeps the `slot`
    read beside `tab`, the Models branch's landing and the embedder
    block's `active`, and this slice's Memory-branch props
    (`budgetsSummary`, `active`) sit beside them (review check against
    the diff); the `slot` landing tests in `tabs.test.ts` and, since
    7c.1, `use-story-settings-tabs.test.tsx` pass unedited.
24. `git diff main -- lib/ai/index.ts` adds `promptEstimateOf` and
    removes nothing.
25. If Milestone 7b's
    [Slice 7b.2](../../07b-diagnostics-hub-probe/slices/02-probe-capture-simulator.md)
    has landed: `assembleCandidates`' three calls sit beside its stage
    instrumentation in `lib/retrieval/run.ts`, the diff there touches
    only those three expressions and no line 7b.2 added (review check
    against the diff), `ranker.ts` is untouched
    (`git diff --stat main -- lib/retrieval/ranker.ts` prints nothing),
    and 7b.2's tests, `run.test.ts` and the ranker's among them, pass
    unedited.
26. The barrels, append-only: `git diff main` over
    `lib/retrieval/index.ts`, `lib/ai/index.ts` and
    `lib/pipeline/index.ts` adds this slice's names and removes none.
    If Slice 7b.2 has landed, the retrieval barrel keeps its exports
    (`REDUNDANCY_K` and `RetrievalFaultError` among them); if Slices
    7c.3 or 7c.7 have landed, `lib/pipeline/index.ts` keeps theirs.
27. `lib/ai/window-check.test.ts`' existing cases pass unedited beside
    criterion 2's, on `ai` 7: the file is the SDK's regression net.
28. If [Slice 7c.3](./03-classifier-panel-piggyback.md) has landed:
    `docs/ui/screens/story-settings/story-settings.html` keeps its
    classifier panel edits, and this slice's diff there stays in the
    budgets' headroom block and its preview script (review check
    against the diff).

**Canon and gates.**

29. The canon edits Scope: in lists are in the PR, the wireframe's in
    the same commit, and `pnpm lint:docs` passes. Checks: R1's three
    sentences are gone, so
    `rg -n -U "current unsaved draft|draft narrative\s+model|from the draft\s+narrative target" docs/ui/screens/story-settings/story-settings.md`
    prints nothing;
    `rg -n "below the median happening size" docs/memory/retrieval.md`
    prints nothing; and the wireframe's new warning element,
    `id="budget-row-warn"`, is found once by `rg -c` in
    `story-settings.html`.
30. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
    `pnpm compiler:check`, `pnpm test:run` and `pnpm test:e2e` pass.

**Milestone 7b's probe slices.** Added when their docs were written
(2026-12-27); each pair is unordered
([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).

31. If Milestone 7b's [Slice 7b.7](../../07b-diagnostics-hub-probe/slices/07-probe-tab-captures.md)
    has landed: the route's Memory branch keeps the Probe section
    (`components/story-settings/probe-section.tsx`) beside
    `MemoryKnobsPanel`, with this slice's `budgetsSummary` and `active`
    on the panel inside it. In
    `lib/pipeline/definitions/per-turn-retrieval.ts` the capture closure
    keeps the story id 7b.7 passes at the writer's call and, if
    [Slice 7b.9](../../07b-diagnostics-hub-probe/slices/09-probe-ways-in.md)
    has landed too, the deep request read per branch, beside the one
    comment this slice removes (review check against the diff).

## Tests

- **Unit (Vitest, `--project unit`):** `generation-context.test.ts`
  (additions), `lib/ai/window-check.test.ts`,
  `lib/retrieval/floor-read.test.ts`, `lib/retrieval/rendered-text.test.ts`,
  `lib/retrieval/row-costs.test.ts`, `lib/retrieval/run.test.ts`
  (unedited),
  `lib/pipeline/definitions/narrative-baseline.test.ts`,
  `components/story-settings/memory-headroom-state.test.ts`,
  `use-memory-headroom.test.tsx`, `memory-knobs.test.ts`,
  `set-window.test.tsx`. Fixtures are prose, per the lesson above. Each
  new assertion is mutation-checked: the parity test against a dropped
  floor and a dropped `piggybackFires`, the state test against a
  swapped `over` and `peak` order, the hook test against a removed
  check for the newest start.
- **Storybook:** `memory-headroom.stories.tsx` (states, the definition's
  `ok`, `missing` and `corrupt`, phone, the warning, Save with the
  session harness);
  `memory-knobs-panel.stories.tsx` (the slot).
- **E2E (desktop):** `e2e/tests/story-settings-headroom.spec.ts`, the
  link and the cold entry, with locators added to
  `e2e/locators/story-settings.ts`. No new seed helper: the seeded
  model has no window.
- **Manual:** the line on the slot AVD at phone width, and the
  estimate's time on the seeded hero branch
  ([Implementation notes](#implementation-notes)); neither blocks the
  slice.

## Open questions

None open. Planning settled each question this doc carried
(2026-12-31); the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

One pull request.

### Developer decisions

- **The row-size warning counts the rows that cost more than their
  type's whole budget, and names the largest (D1),** where canon spoke of
  the median row (R6.6). On the seeded stories the median row costs 23 to
  110 tokens and the largest 186, against default budgets of 400 to
  1,800, so a warning on the median would practically never show. What
  does outgrow a budget is a row the user invested in, the case
  [followups → Tuning and play testing](../../../../followups.md#tuning-and-play-testing)
  names: a character with 80 words in each visual field and a 500-word
  description costs 1,366 against 1,200, and lore reaches its 1,800 at
  about 1,500 words (both built for the measurement). It is usually one
  row, so a count alone would leave the user to find it. Accepted trade:
  one large row keeps the warning up until the budget rises, the row
  shrinks, or the user accepts it.
- **A budget of 0 warns about nothing (D2):** it reads as the type turned
  off. Any budget of 1 or more warns.
- **The E2E spec reaches the cold screen through App Settings · Embedding
  models (D3),** not by URL: testing.md allows `page.goto` only where no
  in-app path exists.
- **The line says what its figure is for** (the developer, 2027-01-01,
  after the slice review). Canon's first wording was read as what is left
  once the budgets are spent, and didn't say that the reply has to fit in
  there too. Every form of the line now starts with `Budgets:`, the plain
  total and Story Defaults' total ([Slice 7c.9](./09-story-defaults.md))
  included, and the figure is "free for them and the reply". The words
  alone changed: it is still what is free before the budgets, and nothing
  is set aside for the reply.

### The brief's other open questions

- **One assembly, not a second builder (Option A).**
  `generation-context.ts` is a read, `readGenerationSources`, and a pure
  assembly, `assembleGenerationContext`, which the turn's builder and the
  estimator both call. A variable or a projection added there reaches the
  estimate by itself; only the narrative phase's glue, its flags and its
  two renders, is written twice, and the parity test holds it. Tried in
  a scratch copy at planning, the split typechecked, and
  `generation-context.test.ts` and the tests of its three callers passed
  unedited.
- **No read is cached, although an estimate passes 100 ms on the
  emulator.** Planning timed 6 ms on the hero branch and on Treasure
  Island and 9 ms in full mode with 278 entries and 46,466 tokens of
  history (Node, in-memory database, the token encoder warm and the count
  cache empty). On the slot's emulator, in a non-dev bundle at a load of
  7 to 12, the median was 84 ms on the hero branch (238 ms for the first
  in the process) and 251 ms on that full-mode chapter (322 ms the first
  time it was read), the encoder build not counted.
  [When it runs](#when-it-runs) names a cache of the entity, scene and
  floor reads past about 100 ms, which would hardly help here: in Node
  those reads are under a tenth of that chapter's estimate, the two
  renders over half and the entry read about a quarter. Those figures are
  one process's; a second, at a load of 26 to 52, gave 197 and 493 ms,
  and an emulator's times say nothing about a phone
  ([dev-environment.md](../../../../dev-environment.md#comparing-on-a-slots-emulator)).
  No cache was built, and the slice review settled it at that: the
  estimate runs as the tab shows, after a run or a save and 200 ms after
  a buffer edit, and a field keeps what is typed while the JS thread is
  busy. Counting from the blank render alone would save under a third and
  hold only for a template that puts entry prose nowhere but in its
  history. Timing it on a phone is in
  [followups → UX](../../../../followups.md#ux).

### What differs from the brief

- **The token encoder is built two animation frames after the loading
  note's commit,** not on an idle callback: on Android that can run ahead
  of the first paint
  ([lesson](../../../lessons-learned/rn-requestidlecallback-has-no-idle-signal.md)).
  On a cold entry on the emulator the note painted before the figure.
- **The summary slot stays mounted while a budget is invalid.** Its node
  shows nothing then. Unmounted, the line lost its figure each time a
  field was emptied to retype it, and flashed its loading note. Slice
  7c.9's node has to render nothing for a null total by itself. An
  `undefined` `summarySlot` counts as absent and brings the plain total
  back: to show nothing, pass `null`, which is what `budgetsSummary`'s
  type asks for.
- **An invalid recent or protected buffer holds every estimate start,**
  not the draft edit's alone: a settled run, a save, a new head entry or
  regained focus starts nothing until both are valid again.
- **Past the count cache's 2,000,000 characters, both halves together,
  the check encodes the user half whole,** so `promptEstimateOf` no
  longer equals its count as Scope and criterion 2 say. Past that size
  the two figures can part, usually with the estimate low: 2% in the
  largest gap measured (531,716 against 542,315), under half a percent
  in eleven others. So the line can promise room the check then refuses.
  Encoding the whole half in the estimate as well would block the UI for
  half a second and more on each one (0.56 s for 2.1 million characters
  on the desktop, under load), so it is left as a limit: a provisional
  choice.
- **The row comparison rests 600 ms, not the estimate's 200.** A phone
  keyboard takes longer than 200 ms between digits, so a budget typed
  there warned about every row at `1` and at `15`, and encoded them all
  for it. A provisional choice of the slice review.
- **The estimate reads the stored `piggybackMode` for now,** though canon
  names the draft's: `MemoryKnobsDraft` has no such key before Slice 7c.3.
  The second of 7c.3 and 7c.8 to land wires it (7c.3's criterion 30).
- **"A run ended" is the generation store's `settleCount`,** not the run
  gate going idle: one number that covers reversals too, as
  `hooks/use-entry-index.ts` reads it.
- **The row pools are the ranker's own filters** over a floor of the
  `always` rows alone, so a rule added to a pool reaches the warning.
- **A story with no current branch shows the error note,** as one with no
  readable definition does: nothing is read for either, so the loading
  note would have stood for good.
