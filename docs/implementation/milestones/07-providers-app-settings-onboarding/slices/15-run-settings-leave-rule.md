# Slice 7.15 — A run's settings and the leave rule

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.3](./03-settings-write-layer.md) (landing:
  starts at once, lands after it). Once App Settings opens over a
  running story, a key replaced mid-run keeps going out on the run's
  snapshot, and only 7.3's redaction set that only grows keeps it hidden
  in a captured call ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** [Slice 7.7](./07-model-lists-capability-editors.md) (its
  `Set window` links push App Settings with no story-leave guard) and
  [Slice 7.14](./14-story-overrides-fix-actions.md) (its fix landings
  push under this rule). Milestone 7b's Diagnostics Hub opens over a
  running story on this rule and reads the run's snapshot.
- **Pairs with:** [Slice 7.4](./04-app-settings-shell-session.md), no
  edge: both edit the reader's App Settings fixes, 7.4 their target and
  this slice their guard; the second to land rebases and keeps both
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Shares files, unordered
  ([C11](../milestone.md#c11--shared-files)):**
  `lib/pipeline/definitions/per-turn.ts`, `periodic-classifier.ts`,
  `lib/pipeline/runtime/orchestrator.ts` and `lib/pipeline/types.ts`
  with [Slice 7.1](./01-sdk-v7-abort-contract.md); `per-turn.ts` with
  7.3, which lands first and removes the capability read beside this
  slice's settings read (R19); `lib/ai/model.ts` and
  `lib/ai/generate.ts` with [Slice 7.6](./06-provider-adapters.md);
  `components/compounds/app-actions-menu.tsx` with
  [Slice 7.10](./10-language-data-about-diagnostics.md);
  `app/reader-composer/[branchId].tsx` with 7.7, 7.8, 7.9, 7.10 and
  7.14. Different lines; the second to land rebases.
- **Contracts:** provides
  [C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  whole. Consumes [C2](../milestone.md#c2--settings-writes)'s redaction
  set that only grows and its test reset, for the mid-run key test.
  Follows C11 and [C12](../milestone.md#c12--canon-and-flips).
- **Gated by C12:** the snapshot (the first task, the phase reads, the
  model lookup and their tests) starts now. The leave rule,
  `Open App Settings`, the E2E spec and the spec flip rest on R5 and wait
  for the canon batch. They never land before the snapshot (C4's
  Order bullet), and nothing of this slice lands before 7.3.
- **Shares files with Milestone 7b, unordered ([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).** With
  [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md): `runNode` and
  `runPhases` in `lib/pipeline/runtime/orchestrator.ts`, where 7b.1
  stamps a phase's duration and attaches a failed write's fields;
  `lib/pipeline/types.ts`; and `periodic-classifier.ts`,
  `suggestion-refresh.ts` and `per-turn.ts`, where 7b.1 records run
  summaries and declares the turn's anchor mode. The second to land
  rebases and keeps the other's lines. Milestone 7b's Slice 7b.2 moves
  the retrieval phase's diagnostics read from the settings store onto
  the gate function; if it has landed, this slice's check that the read
  stays live looks for that call instead of the store read. Milestone 7b's
  [Slice 7b.4](../../07b-diagnostics-hub-probe/slices/04-hub-shell-calls-logs.md) edits
  `app-actions-menu-pure.tsx`, its test and its stories after this slice
  lands, for the hub's own menu.
- **Shares files with Milestone 7c, unordered ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md):
  `per-turn.ts` and `per-turn-piggyback.ts`, where this slice moves the
  reads at `:151` and `:513` and 7c.3 writes `stateReport.blockCutOff`
  into the narrative report and the fallback's rebuild. With
  [Slice 7c.4](../../07c-story-settings-memory-engine/slices/04-bundled-pack-guard.md):
  its two new parity tests, `chapter-render-parity.test.ts` and
  `close-agent/render-parity.test.ts`, which build a `PhaseContext` this
  slice's required field breaks. With
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md):
  `chapter-close-boundary.ts`, where its lore cap read is a seventh
  snapshot site; the close agent's phase-context helper and the close
  awareness fixture, which this slice moves onto `phaseContextFor` and
  7c.5 makes park the cap; and `lib/ai/tool-step.test.ts`. With
  [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md):
  `periodic-classifier.ts`, whose pass body 7c.6 rewrites around the
  read at `:193`. With
  [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md):
  `chapter-close-metadata-call.ts`, whose read at `:106` 7c.7
  parameterises; `lib/pipeline/types.ts` and the orchestrator, where it
  adds a run kind, its input and a progress event; and the `blockedBy`
  literals it widens in `per-turn.ts` and `periodic-classifier.ts`.
  Slice 7c.2 always lands after this slice, so the Actions menu needs
  no criterion. The second to land keeps the other's lines (criterion
  19).
- **Size:** 8 tasks: the snapshot and its builder 1, the phase reads 1,
  the model lookup 1, the snapshot suite 1, the leave rule 1, the
  reader's fixes 1, `Open App Settings` 1, the E2E specs with the canon
  and comment edits 1.

## Goal

A run reads the settings it started with, and opening App Settings or
the Diagnostics Hub over a story is no longer leaving it. This slice
delivers the run's settings snapshot on `PhaseContext` with one builder
for the contexts tests build by hand, the six phase reads and the model
lookup moved onto it, the leave rule (two route names, the hub's push and
the reader's App Settings fixes taken off the story-leave guard), canon's
`Open App Settings` in the Actions menu, and the tests the Definition of
done names. The snapshot comes first because the leave rule is safe only
on top of it: without it, an edit made in App Settings during a run would
change that run's later phases.

## Background

Pre-flight already validates a run against one settings snapshot
(`lib/pipeline/runtime/orchestrator.ts:607-615`,
`lib/pipeline/runtime/preflight.ts:8-10`), but the phases then read the
live store again, and `getModel` looks its provider up in the live store
on every call (`lib/ai/model.ts:9-16`), so a settings write made mid-run
reaches that run's later phases and tool steps. That is why opening App
Settings from a story counts as leaving it today: the Actions menu's hub
entry and the reader's App Settings fixes push through
`useStoryLeaveGuard`'s `guardLeave`, which offers `Cancel & leave` while
the story is busy (`components/compounds/app-actions-menu.tsx:68-71,84`,
`components/reader/system-entry-actions.tsx:533,592`). R5 turns this
around: a run keeps the settings it started with, so App Settings and
the hub open over a running story with no prompt, and App Settings needs
no lock during generation. Canon predates R5; where the two disagree, the
ruling stands.

## Required reading

- [milestone.md → C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story),
  whole
- [milestone.md → C2](../milestone.md#c2--settings-writes): its
  Redaction bullet (the set that only grows, and why a run on its
  snapshot needs it)
- [milestone.md → C11](../milestone.md#c11--shared-files),
  [C12](../milestone.md#c12--canon-and-flips) and the
  [Dependency graph](../milestone.md#dependency-graph) (the landing edge
  from 7.3 and the 7.4 ┄ 7.15 pair)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "A run keeps its settings" and "No key in the call log"
- [milestone.md → Open questions](../milestone.md#open-questions): R5
- [generation-pipeline.md → Config pre-flight validation](../../../../generation-pipeline.md#config-pre-flight-validation)
- [generation-pipeline.md → Transaction lifecycle](../../../../generation-pipeline.md#transaction-lifecycle)
- [generation-pipeline.md → Run-scoped state](../../../../generation-pipeline.md#run-scoped-state--intermediates-and-per-kind-contexts)
- [principles.md → Edit restrictions during in-flight generation](../../../../ui/principles.md#edit-restrictions-during-in-flight-generation),
  [What's not gated](../../../../ui/principles.md#whats-not-gated) and
  [Affordance loci](../../../../ui/principles.md#affordance-loci) (the
  story-leave modal R5 narrows)
- [principles.md → Settings icon scope](../../../../ui/principles.md#settings-icon-scope)
  (App Settings is reached from a story through the Actions menu) and
  [Stack-aware Return](../../../../ui/principles.md#stack-aware-return)
- [actions-menu.md → Curated core](../../../../ui/patterns/actions-menu.md#curated-core)
  (the `APP` group and its order),
  [Behavior](../../../../ui/patterns/actions-menu.md#behavior) and
  [Gating](../../../../ui/patterns/actions-menu.md#gating)
- [observability.md → Header redaction](../../../../observability.md#header-redaction)
- [testing.md → Mock LLM](../../../../testing.md#mock-llm) and
  [Selector strategy](../../../../testing.md#selector-strategy)
- [code-conventions.md → Testing discipline](../../../../code-conventions.md#testing-discipline)
  and [i18n discipline](../../../../code-conventions.md#i18n-discipline)
- [A portaled overlay keeps rendering over the screen you pushed → How to apply](../../../lessons-learned/portaled-overlay-outlives-screen-focus.md#how-to-apply):
  App Settings now sits over a reader whose run keeps going

## Scope: in

### First task: the snapshot on the context, and one builder

- **The field.** `PhaseContext` (`lib/pipeline/types.ts:121`) gains a
  required field holding the run's `PreflightSnapshot`, named
  `runSettings` here (the name isn't part of C4; Milestone 7b reads
  it). It is the object `driveRun` already builds for pre-flight
  (`orchestrator.ts:607-615`), handed down through `runPhases` to
  `phaseContextOf` (`:292-304`), so every phase of the run, parallel
  branches included, gets that one object. Each run in a chain takes its
  own at its own pre-flight, since `driveRun` runs once per run
  (`:690,731`). Required, so no phase can fall back to the live store by
  leaving it out.
- **Not on `RunState`.** Passing it down from `driveRun` keeps it off
  `RunState`, whose literals about 50 test and story files build; no
  code outside the run's phases needs it.
- **No copy.** The snapshot holds the store's collections by reference.
  That is safe: a write replaces the state (`apply`), and `ReadonlyConfig`
  makes an in-place mutation of a collection a type error
  (`lib/stores/app-settings/app-settings.ts:14-28`); a nested write
  still compiles, so writers keep to copy-and-rehydrate by convention
  ([code-conventions.md → State placement](../../../../code-conventions.md#state-placement)).
- **One builder.** A test-side builder, for example
  `lib/pipeline/__tests__/phase-context.ts` exporting
  `phaseContextFor(overrides)`, fills every field and takes any of them
  as an override. Its `runSettings` default is `preflightSnapshot`'s
  reading of the store at the moment the builder is called, so a test
  that seeds or spies the store before building its context keeps
  working.
- **The hand-built contexts move to it.** About 25 files under `lib/`
  build a whole context by hand (C4), and `pnpm typecheck` lists every
  one once the field is required. The per-file helpers (the `phaseCtx` and `closePhaseFor`
  family, `closePhaseContext` in
  `lib/pipeline/definitions/close-agent/__tests__/agent-loop.ts`, the
  close awareness fixture's) delegate to the builder instead of
  spelling the context out. `scripts/close-probe.ts:815-830` builds one
  too and passes the field. A helper typed on a `Pick` of `PhaseContext`
  that now reads the field adds it to its pick (`readBoundaryInputs`,
  `lib/pipeline/definitions/chapter-close-boundary-call.ts:56-57`).
- A test that changes the store after building its context, and expects
  the phase to see the change, now passes its own `runSettings`. That is
  the behaviour this slice changes, not a test to loosen.

### The phases read the snapshot (C4)

- The six reads C4 lists, all under `lib/pipeline/definitions/`, read
  the context's snapshot: `per-turn.ts:151`, `periodic-classifier.ts:193`,
  `chapter-close-boundary-call.ts:65`, `chapter-close-metadata-call.ts:106`,
  `suggestion-refresh.ts:119` and `per-turn-piggyback.ts:513`. Each
  file's `appSettingsStore` import goes with its read.
- **Milestone 7c's reads.** If its
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
  has landed, its lore cap read at the top of `closeBoundaryPhase`
  (`chapter-close-boundary.ts`) is a seventh site, moved the same way.
  [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)'s
  window resolve reads through the `cfg` of `periodic-classifier.ts:193`,
  and
  [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)'s
  run through the read at `chapter-close-metadata-call.ts:106`, which
  it parameterises rather than forks, so moving those two covers both
  and adds no site.
- A close's tool steps follow with no edit of their own: the metadata
  phase stores the config it built (`chapter-close-metadata.ts:138`), and
  the agent prepares each step from it
  (`chapter-close-agent.ts:133`, `lib/ai/tool-step.ts:155`).
- Story settings stay where the phases read them today, the open story's
  store: Story Settings keeps its run gate (R5), so they can't change
  under a run.

### The model from the resolved config (C4)

- `getModel` stops reading `appSettingsStore` (`lib/ai/model.ts:9-16`).
  `prepareGeneration` (`lib/ai/generate.ts:119-137`) gives it the
  provider for the resolved id from the config it resolved against,
  which carries the run's snapshot. The test-provider registry stays the
  fallback for an id the given providers lack, so the direct
  `getModel('stub-1', …)` calls in
  `lib/pipeline/__tests__/fault-scenarios.test.ts` keep reaching the
  stub.
- The exact signature is the plan's. Two tests pin `getModel`'s
  arguments and move with it: `lib/ai/tool-step.test.ts:774` and
  `lib/ai/generate.test.ts:446`. `lib/ai/model.test.ts`' case "resolves
  a real openai-compatible provider from app settings" flips to the
  providers it is handed.
- 7.6 rewrites the adapter switch behind `getModel`. The test this slice
  adds for the read observes the request a prepared model sends, never
  `createProviderModel`'s arguments, so it passes unedited after that
  rewrite, as 7.6's doc expects.

### What stays live (C4)

- **The diagnostics gate.** Retrieval reads it per call on purpose
  (`per-turn-retrieval.ts:159-162`); it is not a generation setting. No
  phase reads the snapshot's copy of `diagnostics`.
- **A run's provider embeds.** The retrieval embed and sync, the close's
  happening embeds and the classifier's description embed resolve their
  provider through `providerFor`
  (`lib/embedder-swap/app-deps.ts:331-336`) from the live store, as the
  drain and the swap do outside any run. Moving only the in-run calls
  to the snapshot would split one story's embeds across two provider
  values; C2's redaction set covers a replaced key either way. Recorded
  as a one-line comment at `providerFor` and in canon (below).
- **No App Settings setting gains a run gate (R5).** The Data tab's
  actions do (R5's amendment), but they are stubs until Milestone 9.3,
  which wires the gate with them.

### Leaving a story (C4)

- **The pop check.** A back steps past App Settings and Diagnostics
  routes (`settings/index`, `diagnostics/index`) to the first route
  below them and tests that one against `IN_STORY_ROUTES`
  (`hooks/use-story-leave-guard.ts`), so a back that lands on either
  from a story's stack isn't leaving, and one opened from the Library
  under a story's route still is. The widening is needed because
  `SwapResumeHost`'s `Resume` navigates to the open story's Story
  Settings from any screen, App Settings opened from the Library
  included. `IN_STORY_ROUTES` holds only the in-story surfaces.
- **The hub.** `Open Diagnostics Hub` stops routing through `leaveStory`
  (`app-actions-menu.tsx:84`) and keeps going through `beforeNavigate`,
  the surface's unsaved-changes guard.
- **The reader's App Settings fixes.** `useConfigFixAction` and
  `useProfileFixAction` push App Settings with no story-leave guard
  (`system-entry-actions.tsx:533,592`). Their leave parameter goes, with
  `useSystemEntryActions`' and the `LeaveStory` type (`:51`), and so
  does the argument at the reader's three call sites
  (`app/reader-composer/[branchId].tsx:507-512,1392-1414,1895-1900`). The
  reader's `guardEdit` around a fix stays. The in-story fixes
  (`Fix story override`, `Switch embedder`) already navigate unguarded.
- **What stays (C4).** `useStoryLeaveGuard` with its dialog and its pop
  check, `guardLeave`, the menu's `beforeLeaveStory` prop and every
  route's wiring of it. Once the hub stops calling it, no entry does, so
  the connected menu stops reading the prop, and its doc comment
  (`app-actions-menu.tsx:31-35`) names the exit it is kept for: canon's
  `Return to Library`, which no code builds yet and which guards itself.

### `Open App Settings` (C4)

- **The entry.** `AppActionsMenuPure`
  (`components/compounds/app-actions-menu-pure.tsx:36-48`) takes an
  optional `onOpenAppSettings`. Given, the `APP` group lists
  `Open App Settings` ahead of the hub entry, in canon's order; omitted,
  the entry is absent, not disabled. It isn't gated on diagnostics. Its
  label is a new `settings` locale key, canon's `Open App Settings`.
- **Absent on App Settings.** The connected `AppActionsMenu` passes the
  handler on every surface but App Settings. It tells it is on App
  Settings from the route it renders in, read without throwing outside a
  navigator, as `hooks/use-is-route-focused.ts` reads its navigator, and
  not from a prop: a route can't forget, and `app/settings/index.tsx`,
  which 7.4 owns (C11), needs no edit. If 7.4 spreads App Settings over
  more than one route, each counts.
- **Navigation.** Activation runs through `beforeNavigate`, so a dirty
  Story Settings asks first, then `useSurfaceNavigate` to `/settings`,
  so an App Settings already in the stack is popped back to rather than
  pushed twice. Never through `beforeLeaveStory`.

### Flips

- `components/compounds/app-actions-menu.test.tsx`: the case "wraps
  only the jump that leaves the story in beforeLeaveStory" becomes the
  hub never calling `beforeLeaveStory`.
- `components/reader/system-entry-actions.test.tsx` (the
  `useConfigFixAction`, `useProfileFixAction` and `useSystemEntryActions`
  cases from `:1218`) and `components/reader/resolver-failure-copy.test.tsx:88`:
  the leave parameter goes; the guard cases assert a push with no guard.
- `hooks/use-story-leave-guard.test.tsx`: the in-story pop case (`:134-147`)
  keeps its five names; App Settings and the hub get stack fixtures with a
  reader below them (a back goes through), plus held cases for a stack
  with no story under them.
- `lib/ai/model.test.ts`, `lib/ai/tool-step.test.ts:774`,
  `lib/ai/generate.test.ts:446`: `getModel`'s provider source and
  arguments.
- `e2e/tests/periodic-classifier-gated.spec.ts:182-190`: World's hub
  jump mid-pass no longer asks. The test that leaves for the story list
  mid-pass (`:344`) still asks and stays as it is.

### Canon and comments this PR edits

The canon batch lands R5's edits: `generation-pipeline.md` (Transaction
lifecycle), `principles.md` (Edit restrictions, and the story-leave
modal under Affordance loci), `app-settings.md`, `observability.md`,
`architecture.md` (Truncation cross-check) and `toast.md`. This PR makes
the rest:

- `docs/ui/component-inventory.md`: the `AppActionsMenu` row (`APP`
  holds `Open App Settings`, absent on App Settings; the hub no longer
  leaves the story) and the `StoryLeaveDialog` row (raised by a back
  that leaves the story's stack, no longer by the hub or the App
  Settings fixes).
- `generation-pipeline.md → Transaction lifecycle`: a run's provider
  embeds read live settings, with C4's reason, if the batch left it out.
- Comments this slice makes wrong: `use-story-leave-guard.ts:16`;
  `app-actions-menu.tsx:31-35`; `system-entry-actions.tsx:134-135`,
  `:507` and `:569-575` (each names the story-leave guard);
  `lib/ai/model.ts:14-15`; `e2e/locators/chrome.ts:31`, which calls the
  hub row "the menu's jump out of the story".

## Scope: out

- The App Settings shell, its tabs, its save session and the provider
  cards; App Settings registering its leave guard with
  `useOverlaySurface` so the chapter overlays press through it
  ([Slice 7.4](./04-app-settings-shell-session.md)).
- Retargeting the reader's config fixes to `tab=profiles`
  ([Slice 7.4](./04-app-settings-shell-session.md); the second of the
  pair to land rebases).
- `Set window` on the reader and the toast, and their unguarded push
  ([Slice 7.7](./07-model-lists-capability-editors.md)).
- The fixes landing on the failing slot or profile, and the `slot`
  parameter ([Slice 7.14](./14-story-overrides-fix-actions.md)).
- The redaction set that only grows, `registerProviderSecrets` and its
  test reset ([Slice 7.3](./03-settings-write-layer.md)); registering
  per call (7.2, 7.6, 7.12).
- Removing the capability read in `per-turn.ts` that R19 deletes
  ([Slice 7.3](./03-settings-write-layer.md)).
- The adapter switch inside `createProviderModel`
  ([Slice 7.6](./06-provider-adapters.md)).
- Refusing to remove a local embedder while a story using it has work in
  flight, which this rule makes reachable (R21,
  [Slice 7.5](./05-local-embedder-health.md)).
- The hub entry gated on the effective diagnostics gate, and
  `useDiagnosticsGate`
  ([Slice 7.10](./10-language-data-about-diagnostics.md)).
- The Diagnostics Hub's content, its in-flight views and its own Actions
  menu (Milestone 7b).
- `Return to Library`: no code builds it, and it guards itself when built
  (C4).
- The open story's lifetime: a story stays open after the user leaves
  it for the Library (the [triage inbox](../../../triage.md)). This
  slice covers only another story opening over it.
- Moving a run's provider embeds onto the snapshot (decided against,
  C4), and Story Settings' run gate, which stays (R5).
- The live reads before a run starts, which a run's own pre-flight
  re-checks: a click's pre-flight (`lib/actions/chapters/picked-close.ts:35`)
  and the close re-run preview's lore model
  (`lib/actions/chapters/close-rerun.ts:290-296`).

## Acceptance criteria

The snapshot:

1. `PhaseContext`'s snapshot field is required, `pnpm typecheck` passes,
   and every hand-built context goes through the shared builder or
   passes the field; no test helper spells a whole `PhaseContext` out
   beside the builder (review check against the diff).
2. Through the orchestrator with stub phases: each phase's snapshot is
   the object pre-flight validated; a settings write made during the
   first phase doesn't reach the second phase's snapshot; a chained
   successor's phases see a write made before its own pre-flight
   (`lib/pipeline/__tests__/run-settings-snapshot.test.ts`).
3. With the story's piggyback off (its default), so the fallback
   classifier runs: the classifier slot pointed at another profile
   between the turn's pre-flight and the fallback classifier phase
   leaves that phase's request on the old profile's model, and the next
   turn's request on the new one (same file).
4. A provider's key replaced between two tool steps of a chapter close
   leaves the later step's request on the old key, and the next close
   sends the new one (same file).
5. Mutation check, recorded in the PR (copy aside, restore with `cp`,
   never `git stash`): criterion 3 fails with `per-turn-piggyback.ts`'s
   read put back on the live store; criterion 4 fails with `getModel`'s
   lookup put back on the live store; criterion 2 fails with
   `phaseContextOf` reading the store per phase; criterion 8 fails with
   the rehydrate replacing the redaction set wholesale again, as it did
   before 7.3 (`lib/diagnostics/sinks/http-redaction.ts`).
6. `grep -rn appSettingsStore lib/pipeline/definitions --include='*.ts' | grep -v -e '\.test\.ts' -e '__tests__'`
   prints lines of `per-turn-retrieval.ts` only, and
   `grep -n appSettingsStore lib/ai/model.ts` prints nothing.
7. A model prepared from a config whose provider differs from the live
   store's under the same id sends its request to the config provider's
   endpoint with its key, and `getModel` given an id only the test
   registry holds still builds that stub (`lib/ai/model.test.ts`,
   observing the request through a stubbed `fetch`).
8. In criterion 4's close, whose later step sends the old key after a
   real settings write replaced it, the later step's captured call shows
   that key redacted, and it appears nowhere in the capture (URL,
   headers, body) (`run-settings-snapshot.test.ts`, on 7.3's grow-only
   set).
9. `providerFor` (`lib/embedder-swap/app-deps.ts`) carries a one-line
   comment giving C4's reason it reads live settings (review check).

Leaving a story:

10. A back from World that lands on `settings/index` or
    `diagnostics/index` while the story is busy goes through with no
    dialog, and one landing on the story list is still held
    (`hooks/use-story-leave-guard.test.tsx`, the route names written out,
    not read from the constant).
11. The hub entry runs through `beforeNavigate` and never through
    `beforeLeaveStory`; `Open App Settings` reaches `/settings` through
    `beforeNavigate` and the surface navigate, never through
    `beforeLeaveStory`; the entry is offered on an in-story surface and
    on the story list, and absent on App Settings
    (`components/compounds/app-actions-menu.test.tsx`).
12. The reader's App Settings fixes push with no leave guard, the fix
    hooks take no leave parameter, and the override fix still navigates
    in-story. They push `/settings?tab=profiles` if 7.4 has landed and
    `/settings?tab=providers` if it hasn't
    (`components/reader/system-entry-actions.test.tsx`).
13. `Open App Settings` is listed ahead of the hub entry and calls its
    handler on activation; it is absent with no handler, and present
    with diagnostics off
    (`components/compounds/app-actions-menu-pure.stories.tsx` plays).
14. On a seeded launch with an embedder installed and the narrative held
    open by the mock: from the reader with no failure entry, the Actions
    menu's `Open App Settings` opens App Settings with no dialog of any
    kind while the turn's `pipeline_runs` row is unfinished; App
    Settings' own Actions menu offers no `Open App Settings`; the turn,
    released while App Settings is focused, commits (read from the
    database) with no dialog over App Settings; Back returns to the
    reader, which shows the reply
    (`e2e/tests/app-settings-over-story.spec.ts`).
15. In `e2e/tests/periodic-classifier-gated.spec.ts`, the hub jump from
    World mid-pass shows no leave dialog, opens the hub, and Back returns
    to World with the pass still running (no outcome yet, the memory
    banner showing); the mid-pass leave for the story list still asks.
    `pnpm test:e2e -- periodic-classifier-gated` passes.

Docs and gates:

16. The canon, inventory and comment edits under Scope: in are in the
    PR (review check).
17. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck`, `pnpm test:run`, `pnpm test:e2e` (after
    `pnpm build:web`) and `pnpm lint:docs` pass.

18. If [Slice
    7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md)
    has landed ([Milestone 7b →
    C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)):
    `runNode` still stamps a phase's duration on its exit event and
    `runPhases`' catch still attaches a failed write's fields;
    `Pipeline` keeps its anchor mode beside this slice's context field;
    and `periodic-classifier.ts`, `suggestion-refresh.ts` and
    `per-turn.ts` keep their summary and anchor lines. If [Slice
    7b.2](../../07b-diagnostics-hub-probe/slices/02-probe-capture-simulator.md)
    has landed, criterion 6's check that the retrieval phase reads the
    gate live looks for the gate function's call, not the store read.
19. If a Milestone 7c slice has landed ([Milestone 7c →
    C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)),
    the second to land keeps the other's lines:
    - [Slice
      7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md):
      `per-turn.ts`'s narrative report keeps passing `blockCutOff: true`
      on an in-block cut (`:466-475` today), and `per-turn-piggyback.ts`'s
      fallback rebuild keeps carrying `priorReport?.blockCutOff`
      (`:676-687` today), beside the two reads this slice moves; 7c.3's
      `blockCutOff` tests pass.
    - [Slice
      7c.4](../../07c-story-settings-memory-engine/slices/04-bundled-pack-guard.md):
      `chapter-render-parity.test.ts` and
      `close-agent/render-parity.test.ts` build every `PhaseContext`
      through `phaseContextFor`, or a helper that delegates to it, and
      pass with their expected keys unchanged; this slice moves them.
    - [Slice
      7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md):
      the lore cap read at the top of `closeBoundaryPhase` reads the
      run's snapshot, above the re-run branch, and criterion 6's grep
      still prints `per-turn-retrieval.ts` alone; `closePhaseContext`
      and the close awareness fixture delegate to `phaseContextFor` and
      keep parking the cap; 7c.5's mid-close cap test in
      `chapter-close.test.ts` passes; and 7c.5's carried-history case
      in `lib/ai/tool-step.test.ts` stays beside this slice's `:774`
      change.
    - [Slice
      7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md):
      the `cfg` at `periodic-classifier.ts:193` is the run's snapshot,
      7c.6's resolve reads through it with no read of its own, and
      `grep -c appSettingsStore` on the file prints 0.
    - [Slice
      7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md):
      the one read in the parameterised `readMetadataInputs` (`:106`
      today) reads `ctx.runSettings`, for the close and the regen alike;
      `lib/pipeline/types.ts` keeps `chapter-summary-regen` in
      `BlockingKind`, its `PipelineInputMap` entry and the
      `metadata_progress` member of `PhaseEmittedEvent`; the
      orchestrator's `handleEvent` keeps its `metadata_progress` branch;
      7c.7's tests build contexts with `phaseContextFor`; and
      `per-turn.ts` (`:612` today) and `periodic-classifier.ts` (`:431`)
      keep `chapter-summary-regen` in their `blockedBy`.

## Tests

- **Unit (vitest, `--project unit`).**
  - The new `lib/pipeline/__tests__/run-settings-snapshot.test.ts` holds
    criteria 2, 3, 4 and 8. The stub-phase case runs on
    `lib/pipeline/__tests__/harness.ts`. The classifier and close cases
    run real phases on the close fixture
    (`lib/pipeline/definitions/__tests__/close-fixture.ts`) and the
    per-turn pipeline, and, unlike the suites built on
    `lib/pipeline/__tests__/close-harness.ts`, don't mock `@/lib/ai`:
    `getModel` is what criterion 4 proves. The calls go to the mock-LLM
    server (`e2e/harness/mock-llm.ts`, which
    `scripts/mock-llm/harness-calls.ts` already starts under vitest) or
    to a stubbed `fetch`, and the key sent is read off the request the
    server received; the mock server records no headers today, so using
    it means recording them.
  - Every settings change in that suite goes through a real write and
    rehydrate (`hydrateAppSettings`, or a settings writer against
    `createTestDb`), never `vi.spyOn(appSettingsStore, 'getAppSettings')`.
    A spy skips the rehydrate, so criterion 8 couldn't catch the set
    going back to being replaced wholesale. The suite empties the set
    between tests with 7.3's `__resetHttpCallKnownSecrets()`.
  - `lib/ai/model.test.ts` (criterion 7), `use-story-leave-guard.test.tsx`,
    `app-actions-menu.test.tsx`, `system-entry-actions.test.tsx` and
    `resolver-failure-copy.test.tsx` as above. Each new assertion is
    mutation-checked: a green run alone doesn't show it can fail.
- **Storybook.** `app-actions-menu-pure.stories.tsx` gains the entry's
  stories with plays; the existing `DiagnosticsOff` play keeps passing.
  Plays run in the `storybook` project under `pnpm test:run`.
- **E2E (desktop).** The new `e2e/tests/app-settings-over-story.spec.ts`
  follows `e2e/tests/reader-cancel.spec.ts`' setup (an installed
  embedder, since retrieval runs ahead of narrative; the mock's
  `holdNextNarrative`, then `releaseNarrative`), waits on the mock
  recording the streamed request before opening the menu, and reads the
  run and the reply from the database. The new row's locator, and App
  Settings' title as the screen's anchor, go in `e2e/locators/chrome.ts`
  through i18n keys, or in 7.4's App Settings locator file if 7.4 has
  landed with one. The flip in `periodic-classifier-gated.spec.ts`. A
  renderer edit needs `pnpm build:web` before a run means anything.
- **Device.** None: nothing here is native-specific.

## Open questions

None open. The builder's default snapshot, the review cap and the kept
`beforeLeaveStory` prop are settled under
[Implementation notes](#implementation-notes).

## Implementation notes

Shipped as one PR, about 60 non-docs files, under CodeRabbit's cap.

### Developer decisions

- **Criterion 5's fourth mutation (D1).** Since
  [Slice 7.6](./06-provider-adapters.md), `createProviderModel`
  registers its provider's secrets on every model build, and the close
  agent builds a model for every tool step, so a rehydrate that empties
  the redaction set is undone before the next request goes out. The
  amended criterion: criterion 8 fails with both protections removed
  together, the rehydrate replacing the set wholesale (empty it, then
  register the stored keys) and `createProviderModel` no longer calling
  `registerProviderSecrets`. Each half alone survives, as the PR's
  mutation record shows: the two layers back each other up, so neither
  can go on the belief that it was the only protection.
- **The pop check steps past App Settings and the hub.** The brief had
  the two route names join `IN_STORY_ROUTES`, with the check reading
  only the route directly below, and put a story's route pushed above
  App Settings or the hub out of scope because nothing did that. Something
  does: `SwapResumeHost`'s `Resume` navigates to the open story's Story
  Settings from any screen, and `currentStoryStore.clear()` has no
  production caller, so an App Settings opened from the Library can sit
  under a story's routes, and a busy story's back onto it would leave
  unguarded. The developer chose to widen the check here: `popLeavesStory`
  steps past `settings/index` and `diagnostics/index`
  (`ABOVE_STORY_ROUTES`) and tests the first route below them against
  the in-story set. Criterion 10 changes with it: a back onto App
  Settings or the hub goes through only when a reader or another
  in-story route sits below them, one deep or two (the hub above App
  Settings), and one onto an App Settings that sits on the Library is
  held. The Scope: out bullet is gone, and
  [C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  says the same. The open story's lifetime is in the
  [triage inbox](../../../triage.md).
- **`Open App Settings` pushes when popping back would leave the story
  (R10).** [`Open App Settings`](#open-app-settings-c4) pops back to an
  App Settings already in the stack rather than pushing a second one
  only when that App Settings is on the story's stack: the route below
  it, past App Settings and the hub, is one of this story's in-story
  routes. One opened from the Library or over another story's screen can
  sit under the story's screens (App Settings' Embedding models story
  row, `Resume`), and popping back to it would remove them in one step
  past both leave guards: the screen on top finds an in-story route
  below it, and the screens under it aren't focused. There the entry
  pushes a fresh App Settings over the current screen instead, so it
  never prompts and Back returns to the story; two App Settings then sit
  in the stack. The slice review found it; the developer chose this
  over holding the pop with `Cancel & leave`, which reaching App
  Settings must not do.
- **The pop check compares stories (R11 A).** Stepping past App Settings
  and the hub made another story's route reachable below them: App
  Settings opened over story A's reader pushes story B's Story Settings
  from its Embedding models story row, and once B's reader has opened B
  and a turn runs, a back from B's Story Settings stepped past App
  Settings onto A's reader with no prompt, where the one-route check
  held it. The check now lets a busy back through only onto one of this
  story's in-story routes: Story Settings by its story id, the others by
  their branch, the guard's own or one `branchesStore` holds for the
  story (branch routes carry no story id). A branch neither names counts
  as another story's, so the back is held (provisional; the alternative
  lets it through). The slice review found it.
- **Opening another story asks first (R11 C).** From App Settings over
  a busy story A, the Embedding models story row pushes story B's Story
  Settings, and opening B's reader there replaced A's working set
  unasked, so A's later phases failed. The ask lives where an in-story
  route opens its story, `useOpenRouteStory`
  (`hooks/use-open-route-story.ts`), which the reader's hydration and
  `useColdOpenStory` (World, Plot, Chapter Timeline) call instead of
  `loadOpenStory`, so it covers the row, deep links and any other way
  in. It asks only when the open story is busy, by the leave guard's
  rule, and the branch belongs to another story or to none
  (`readBranchStoryId`; a gone branch's failed open would leave for the
  story list past the busy story's screens); with nothing open, an idle
  story or a branch of the same story it loads at once, and the same-branch reloads (a Chapter Timeline
  delete's resync, a close re-run's) still call `loadOpenStory`. It
  reuses the story-leave dialog: `Cancel & leave` cancels A's runs,
  waits until A is idle, then loads B; `Stay` loads nothing and goes
  back, and the hook never hands its caller a result for it
  (provisional, as is blocking each entry point instead, which
  can't reach deep links). Canon's
  [Affordance loci](../../../../ui/principles.md#affordance-loci) gains
  the case. The developer took this with the pop check above, in this
  PR.
- **One story at a time in the stack (Q53).** The follow-up's own review
  found the surface navigate could still leave a busy story unasked: with
  B opened over A's screens and running, a second App Settings, A's
  Embedding models row, then A's Story Settings' `GO TO` Reader found
  A's reader still in the stack and dismissed down to it, past B's
  screens and both guards, while that reader, still mounted, never
  opened A. The developer chose one story's screens at a time over
  making the pop-back conditional: when `useOpenRouteStory` opens a
  story other than the open one, it drops every other story's screens
  from the stack in one reset (`dropStackRoutes`,
  `hooks/use-replace-story-stack.ts`), Story Settings included, and
  keeps App Settings and the hub in place, in order, so Back from the
  new story walks back through them to the Library. Viewing another
  story's Story Settings doesn't trigger it, and neither does a branch
  of the same story; while the open story is busy it runs after
  `Cancel & leave`. A screen it would drop that holds unsaved work
  skips the reset, as `replaceStoryStack` does, since its guard would
  swallow it. The pop check's story test stays as a backstop.
  [Stack-aware Return](../../../../ui/principles.md#stack-aware-return)
  gains the rule.

### Implementer choices

- **The builder's default snapshot.** `phaseContextFor` reads the store
  when it is called. Only `periodic-classifier.test.ts`' per-attempt
  tests wrote settings after building their context; they now take
  `runSettings` after the write, as the pass's pre-flight would. The
  builder and `driveRun` share `runPreflightSnapshot`, so the open-story
  rule lives once.
- **`getModel(providerId, modelId, options, providers)`**, with
  `providers` required, so no caller can quietly read another provider
  source. The test registry stays the fallback.
- **The transport for criteria 3, 4 and 8** is a stubbed global `fetch`
  that records each request (`lib/pipeline/__tests__/recording-fetch.ts`),
  as `submit-turn.test.ts` runs real turns, not the mock-LLM server,
  which records no headers and is shared with E2E.
- **Criterion 6 is also a lint gate.** `eslint.config.js` bans
  importing `appSettingsStore` from the stores barrel, by its alias or
  a relative path, and a dynamic import of the barrel, under
  `lib/pipeline/definitions/**`, except `per-turn-retrieval.ts` and
  tests: only the piggyback read has a runtime test, and Milestone 7c
  edits the other read sites. `lib/ai/model.ts` stays on criterion 6's
  grep and criterion 7's test.
- **The field is typed `RunSettings`:** the snapshot's app settings
  without `diagnostics`, and no story settings, so a phase can't read
  what canon keeps live (the diagnostics gate, the open story's
  settings). The orchestrator still hands every phase the one
  `PreflightSnapshot` object pre-flight validated.
- **App Settings is detected from the route name** through
  `hooks/use-route-name.ts` (`NavigationRouteContext`, which doesn't
  throw outside a navigator), against `APP_SETTINGS_ROUTE_NAMES`
  (`components/app-settings/settings-links.ts`), which the pop check's
  step-past set reads too. Of the ways into App Settings and the hub,
  only the menu's `Open App Settings` uses the surface navigate; the
  reader's fixes and the hub entry keep `router.push`.
- **The kept `beforeLeaveStory` prop** has no scheduled consumer:
  `Return to Library` is in the [triage inbox](../../../triage.md).
