# Slice 7c.9 — Story Defaults

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:**
  [Milestone 7's Slice 7.12](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md),
  which follows 7.3, 7.4 and 7.7: `commitAppSettingsOps` and its
  operation union (7.3), the tab registry and the per-tab session
  (7.4), and the Memory tab's `EmbedderDefaultCard` with its
  effective-dimension row (7.12).
  [Slice 7c.3](./03-classifier-panel-piggyback.md): `piggybackMode` in
  the Memory knobs' draft and `ClassifierCadenceSection`'s two optional
  slots.
  [Slice 7c.5](./05-close-conversations-lore-cap.md)'s lore cap PR
  alone (the first of its three stacked PRs under its split, else its
  engine PR; never its form task): the `close_lore_create_cap` column,
  `closeLoreCreateCap` in the config schema, the defaults and the
  store, and the bounds `CLOSE_LORE_CREATE_CAP_MIN` and
  `CLOSE_LORE_CREATE_CAP_MAX` from `lib/db`.
  [Slice 7c.8](./08-memory-headroom.md): `RetrievalBudgetsSection`'s
  `summarySlot` (a node) and `budgetTotalOf` in `memory-knobs.ts`
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** none.
- **Pairs with, no edge:**
  - [Slice 7c.2](./02-generation-tab-lead.md), on
    `components/story-settings/authoring-aids-panel.tsx` and the
    Composer controls ([C4](../milestone.md#c4--what-story-defaults-writes)).
  - Milestone 7's
    [Slice 7.9](../../07-providers-app-settings-onboarding/slices/09-appearance.md),
    [Slice 7.10](../../07-providers-app-settings-onboarding/slices/10-language-data-about-diagnostics.md),
    [Slice 7.11](../../07-providers-app-settings-onboarding/slices/11-profiles-model-settings-form.md)
    and
    [Slice 7.13](../../07-providers-app-settings-onboarding/slices/13-onboarding-banners.md),
    on 7.4's tab registry and its test, 7.3's rehydrate test table and
    the `lib/actions/settings` barrel
    ([C8](../milestone.md#c8--shared-files)).
  - Each pair's "second to land" job is an acceptance criterion below.
- **Shares files with ordered slices, so no mirror:** 7.3's commit
  module, union and two pinned tests; 7.4's registry, its test and its
  session's collision check; 7.12's card, mounted unedited; 7c.3's and
  7c.8's knob files (`memory-knobs.ts`, `memory-knob-sections.tsx`),
  read and never edited; 7c.5's store field, read. This slice doesn't
  edit `app/settings/index.tsx`
  ([C8](../milestone.md#c8--shared-files)).
- **Contracts:** provides
  [C4](../milestone.md#c4--what-story-defaults-writes). Consumes
  [C3](../milestone.md#c3--the-memory-tabs-sections-serve-two-hosts)
  and [C5](../milestone.md#c5--a-closes-switches-and-the-lore-cap), and
  Milestone 7's
  [C2](../../07-providers-app-settings-onboarding/milestone.md#c2--settings-writes)
  and
  [C3](../../07-providers-app-settings-onboarding/milestone.md#c3--the-app-settings-shell-and-its-save-session).
  Follows [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon).
- **Gated by C9:** R6.5 (Memory and Composer as form tabs, the
  embedder card immediate, the cap saving with Memory, its helper copy)
  and R6.8 (Keyword retrieval in the mirror) govern the two panels and
  the registry change. Once the dependencies above have landed, the
  three operations with the two pinned tests, the Composer controls'
  lift and the draft helpers can start before the canon pass.
- **Size:** about 16 tasks: the default-story-settings operation with
  its allow-list and interleaved test 2; the categories and cap
  operations 1; the two pinned tests, the rehydrate rows and the
  collision check 1; the Composer controls' lift 1; the draft helpers
  and the default window 1; the Memory panel 1; the budgets' summary 1;
  the lore cap's section 1; the Composer prefs section 1; the
  categories section, its tabs, empty copy and reset 2; the registry
  and its test 1; stories 1; E2E 1; canon, the wireframe, the
  inventory, the stale comment and gates 1. That sums to the
  milestone's figure of 16. If planning passes 20, split into two
  stacked PRs: the operations, the pinned tests and the Composer
  controls' lift (no App Settings surface) as the lower; the two
  panels, the registry, the stories and the E2E as the upper.

## Goal

App Settings' Story Defaults configure what a new story starts with.
This slice delivers three settings operations (patch the default story
settings through a key allow-list, set one mode's default palette, set
the lore cap); the Composer controls lifted out of Authoring aids into
one component both hosts mount; a Memory tab that mirrors Story
Settings' five Memory sections, holds the default-embedder card, shows
the budgets' total against the default narrative window and carries
the `Lore creates per chapter` limit; a Composer tab with the Composer
preferences and a per-mode Suggestion categories editor; and both tabs
as form tabs on App Settings' per-tab session, with `composer` in the
rail.

## Background

Story Defaults hold the values a new story copies at creation and never
re-reads
([principles → Settings architecture](../../../../ui/principles.md#settings-architecture--split-by-location)).
Today the Memory tab renders only the default-embedder card and
Composer renders "Coming soon" (`app/settings/index.tsx:165-168`), the
one writer of `default_story_settings` sets the backend alone
(`lib/actions/settings/embedder.ts:17-33`), the palettes have no
writer, and the lore cap is a constant until Slice 7c.5 stores it.
`buildStorySettings` spreads the stored defaults over the code defaults
key by key, takes a stored wrap POV for adventure only, and substitutes
the built-in palette for an empty one
(`lib/db/stories/story-settings-defaults.ts:82-124`). An absent key
tracks the current code default, which is why the partial schema
unwraps the inner defaults
(`lib/db/stories/story-config-schema.ts:162-177`). Milestone 7's
operations, registry, session and card exist on paper only; where a
name below is "7.3's" or "7.4's", the shipped name wins. Canon is
authoritative, and R6.5 and R6.8 win over it until the canon pass.

## Required reading

- [milestone.md → C4](../milestone.md#c4--what-story-defaults-writes),
  whole; [C3](../milestone.md#c3--the-memory-tabs-sections-serve-two-hosts)
  (its last bullet and the two slot bullets);
  [C5](../milestone.md#c5--a-closes-switches-and-the-lore-cap) (the cap
  and its store field); [C8](../milestone.md#c8--shared-files) (the
  `lib/actions/settings/` bullet and the `authoring-aids-panel.tsx`
  bullet); [C9](../milestone.md#c9--canon)
- [milestone.md → Definition of done](../milestone.md#definition-of-done),
  "Story Defaults seed new stories" and "The lore cap is a setting"
- [milestone.md → Open questions](../milestone.md#open-questions): R6.5
  and R6.8
- Milestone 7's
  [C2](../../07-providers-app-settings-onboarding/milestone.md#c2--settings-writes)
  and
  [C3](../../07-providers-app-settings-onboarding/milestone.md#c3--the-app-settings-shell-and-its-save-session)
- [Slice 7.3 → Patch writers](../../07-providers-app-settings-onboarding/slices/03-settings-write-layer.md#patch-writers-c2)
  (parse first, unknown keys throw) and
  [Session operations](../../07-providers-app-settings-onboarding/slices/03-settings-write-layer.md#session-operations-c2-r4);
  its
  [Acceptance criteria](../../07-providers-app-settings-onboarding/slices/03-settings-write-layer.md#acceptance-criteria)
  for `patch-keys.typecheck.ts` (Session operations) and
  `rehydrate-invariant.test.ts` (Redaction)
- [Slice 7.4 → The save session](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-save-session-c3),
  [The shell](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-shell-c3-c6)
  and its
  [Acceptance criteria](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#acceptance-criteria)
  9 (the registry test this slice edits); read its Implementation notes
  first
- [Slice 7.12 → App Settings · Memory: the default-embedder card](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md#app-settings--memory-the-default-embedder-card)
- [app-settings.md → STORY DEFAULTS](../../../../ui/screens/app-settings/app-settings.md#story-defaults),
  whole:
  [Memory](../../../../ui/screens/app-settings/app-settings.md#memory),
  [Composer prefs](../../../../ui/screens/app-settings/app-settings.md#composer-prefs)
  and
  [Suggestion categories](../../../../ui/screens/app-settings/app-settings.md#suggestion-categories);
  and [Save session](../../../../ui/screens/app-settings/app-settings.md#save-session),
  which Milestone 7's R4 (one session per tab) and this milestone's
  R6.5 replace
- [story-settings.md → Generation tab](../../../../ui/screens/story-settings/story-settings.md#generation-tab--definitional-fields--authoring-aids)
  (Authoring aids),
  [Suggestion categories](../../../../ui/screens/story-settings/story-settings.md#suggestion-categories)
  (the row anatomy and the host's floor),
  [Memory tab](../../../../ui/screens/story-settings/story-settings.md#memory-tab),
  [Classifier](../../../../ui/screens/story-settings/story-settings.md#classifier),
  [Retrieval budgets](../../../../ui/screens/story-settings/story-settings.md#retrieval-budgets)
  and
  [Keyword retrieval](../../../../ui/screens/story-settings/story-settings.md#keyword-retrieval)
- [principles.md → Composer mode](../../../../ui/principles.md#composer-mode--send-time-transform-narration-aware)
- [data-model.md → App settings storage](../../../../data-model.md#app-settings-storage)
  (`default_story_settings`, `close_lore_create_cap`,
  `default_suggestion_categories`) and
  [Story settings shape](../../../../data-model.md#story-settings-shape)
- [chapter-close.md → 3a — lore creation](../../../../memory/chapter-close.md#3a--lore-creation)
- [save-sessions.md → Session semantics](../../../../ui/patterns/save-sessions.md#session-semantics)
  and [Invalid draft](../../../../ui/patterns/save-sessions.md#invalid-draft);
  [tabs.md → API](../../../../ui/patterns/tabs.md#api)
- [testing.md → Selector strategy](../../../../testing.md#selector-strategy)
  and [Fixture + seed contract](../../../../testing.md#fixture--seed-contract)
- Lessons:
  [Drizzle drops keys the table has no column for](../../../lessons-learned/drizzle-drops-unknown-keys.md#how-to-apply)
  (the cap's write),
  [A JSON value that crosses a scalar subquery needs `json()`](../../../lessons-learned/sqlite-json-subtype-lost-across-subquery.md#how-to-apply),
  [A save-session story harness must refresh its data synchronously](../../../lessons-learned/save-session-harness-sync-refresh.md#how-to-apply)
  (the panels' stories) and
  [`.toThrow(ErrorClass)` needs a typecheck beside it](../../../lessons-learned/tothrow-errorclass-needs-typecheck.md#how-to-apply)

## Scope: in

### First task

Read 7.4's and 7.3's Implementation notes and record in the plan: the
session's section hook (the App Settings counterpart of
`useStorySettingsSection`) and whether it re-reads a section's
operations after the commit as Story Settings' session does
(`components/story-settings/save-session.tsx:363-388`); how the
registry keeps `composer` out of the rail and how a panel receives the
tab switch the card's `Manage` uses; the operation kind names 7.3
shipped. The names below follow those.

### The three operations (C4)

In a new `lib/actions/settings/story-defaults.ts`, dispatched by
`commitAppSettingsOps` beside 7.3's three kinds. The kind names here
are this doc's; follow 7.3's naming.

- **The allow-list.** `DEFAULT_STORY_SETTINGS_KEYS`, a record
  `satisfies Record<DefaultStorySettingsKey, true>` as
  `MEMORY_KNOBS_ORDER` does (`components/story-settings/memory-knobs.ts:35-46`),
  and the type `DefaultStorySettingsKey`, a union of fifteen literal
  keys of `StorySettings`: `chapterTokenThreshold`, `chapterAutoClose`,
  `fullChapterInBuffer`, `partialChapterBuffer`, `protectedBuffer`,
  `classifierContextEntries`, `classifierCadence`,
  `classifierMentionedPlaces`, `piggybackMode`, `retrievalBudgets`,
  `keywordRetrieval`, `composerModesEnabled`, `composerWrapPov`,
  `suggestionsEnabled` and `suggestionCount`. It is written out in
  `lib/`, never derived from the knobs' types in `components/`, and
  both leave through the barrels. Structural typing alone wouldn't hold
  the two together, so a type-level assertion in
  `components/app-settings/__tests__/story-defaults-keys.typecheck.ts`
  holds `MemoryKnobsKey` and the Composer keys inside
  `DefaultStorySettingsKey`: a knob added to the draft without joining
  the list fails `pnpm typecheck`.
- **Patch the default story settings:**
  `{ kind: 'default-story-settings', set, remove }`, with `set` typed
  `Partial<Pick<StorySettings, DefaultStorySettingsKey>>` and `remove`
  `readonly DefaultStorySettingsKey[]`. Never `embeddingBackend`,
  `effectiveDim`, an embedder id, a swap marker, `models`,
  `probe_mode_active`, `activePackId`, `packVariables`, `translation`
  or `suggestionCategories`: the card's writers own the first two, and
  the rest are per-story or another slice's.
- **Set one mode's default palette:**
  `{ kind: 'default-suggestion-categories', mode, categories }`, with
  `mode` a `StoryMode` and `categories` stored rows. The mode's array is
  replaced whole, an empty one included; the other mode is untouched.
- **Set the lore cap:** `{ kind: 'lore-create-cap', value }`, an
  integer from 0 to 20.
- **7.3's rules, applied to each.**
  - Before any SQL is built, the op is applied in JS to the value the
    store holds (`defaultStorySettings`, `defaultSuggestionCategories`,
    `closeLoreCreateCap`) and the result parsed: through
    `storySettingsPartialSchema` for the first, the config schema's
    `defaultSuggestionCategories` field for the second, and the config
    schema's `closeLoreCreateCap` field for the third, which holds the
    integer between `CLOSE_LORE_CREATE_CAP_MIN` and
    `CLOSE_LORE_CREATE_CAP_MAX` (0 and 20). Whether the column also
    carries a check is 7c.5's first-task answer, recommended none; this
    parse is the write path's bound either way. A failure throws and
    writes nothing; the values written are the parsed ones.
  - A key outside the allow-list in `set` or `remove`, a key in both,
    a `set` value of `undefined`, or a mode other than `adventure` or
    `creative`, each cast past the type, throws before any SQL, as
    `assertKnownSettingsKeys` does for story settings
    (`lib/actions/stories/update-story-settings.ts:50-58`).
- **The statements edit in SQL, key by key.** The first is one
  `UPDATE` of `default_story_settings` through `json_remove` for each
  removed key and `json_set` for each set key, each value through
  `json(?)` and replaced whole (`retrievalBudgets` and
  `keywordRetrieval` included), as `setSettingsKeysOps` writes story
  settings (`lib/db/stories/settings-ops.ts:84-108`); the keys
  interpolated are allow-listed literals only. The second is
  `json_set` on `$.adventure` or `$.creative` alone. Neither writes a
  whole column built in JS, so a card write that lands between the
  store read and the commit survives it. The third sets
  `close_lore_create_cap`; its test reads the value back, since Drizzle
  drops a key it has no column for without an error.
- **Commit.** No new kind names a provider or profile, so none takes
  7.3's stale-reference guard. They commit in list order inside 7.3's
  one transaction with its one rehydrate, and raise its stale-store
  error as its kinds do. This slice exports no new writer function from
  the `lib/actions/settings` barrel: the operations go through
  `commitAppSettingsOps`.
- **7.3's two pinned tests.** `patch-keys.typecheck.ts`' record of kinds
  holds six; it gains `@ts-expect-error` lines for the allow-list
  (Acceptance criteria). `rehydrate-invariant.test.ts` gains one row per
  new kind, each committed through `commitAppSettingsOps`.
- **7.4's collision check.** Its dev check, which refuses two sections
  setting one key on one element, covers the three kinds: one default
  story settings key set or removed by two sections, one mode set by
  two sections, and two cap operations.

### The Composer controls (C4)

- **`ComposerControls`**, in
  `components/story-settings/composer-controls.tsx`, holds the four
  controls lifted out of `AuthoringAidsPanel`
  (`components/story-settings/authoring-aids-panel.tsx:217-271`, gated
  at `:148-159`):
  composer modes, wrap POV, suggestions and suggestions per turn, with
  their test ids and copy keys unchanged. Props:
  - `value: ComposerPrefs`, where `ComposerPrefs` is
    `Pick<StorySettings, 'composerModesEnabled' | 'composerWrapPov' | 'suggestionsEnabled' | 'suggestionCount'>`,
    exported with `COMPOSER_PREFS_KEYS`;
  - `onChange: (next: ComposerPrefs) => void`;
  - `mode?: StoryMode | ComposerModeProblem`, where
    `ComposerModeProblem` is `'missing' | 'unrecognized'`, today's two
    problem copies (`authoring-aids-panel.tsx:139-155`), declared and
    exported here; if Slice 7c.2 landed first, it moves here from
    `authoring-aids-panel.tsx`, where 7c.2 declared it, and its
    importers follow;
  - `disabled?: boolean` and `disabledReason?: string`, the host's run
    gate.
- **The gates move with the controls.** `modesGateHint` and
  `wrapPovInert` (`:150-159`) become the component's. With `mode`
  absent nothing gates on mode: the modes switch is live and wrap POV
  is inert only while modes and suggestions are both off. `creative`
  and the two problems gate as today. With `mode` absent, wrap POV's
  hint says the default reaches new adventure stories only and a new
  creative story starts in third person; one new key in
  `locales/en/story-settings.json`.
- **`AuthoringAidsPanel` renders it** with the four values it holds
  today and its mode: the one it derives from its `definition` prop
  today (`:139-141`), or, once Slice 7c.2 has landed, its
  `mode: StoryMode | ComposerModeProblem` prop, which replaces
  `definition`. It keeps its session registration, flagged wrap POV,
  the categories editor, the suggestions gate on the editor and
  `Reset to mode defaults`, which reads the same mode. Its behaviour
  doesn't change; its stories prove it.
- A story file of its own and a shipped row in
  `docs/ui/component-inventory.md`.

### Story Defaults' drafts

Pure helpers in `components/app-settings/story-defaults-draft.ts`,
unit-tested:

- **The filled baseline:** the store's `defaultStorySettings` spread
  over `STORY_SETTINGS_DEFAULTS`, the shallow spread `buildStorySettings`
  makes (`story-settings-defaults.ts:98-100`); a stored
  `retrievalBudgets` or `keywordRetrieval` is whole by its schema.
- **The Memory draft and its operation, with the knobs' own helpers.**
  The draft is `toMemoryKnobsDraft(filled)` and the sections' baseline
  the same, read live (`memory-knobs.ts:86-99`); dirty is
  `memoryKnobsDirtyKeys(draft, filled)` and the invalid reason
  `validateMemoryKnobs(draft)` (`:122-133,167-178`). The operation takes
  `toMemoryKnobsPatch(draft)` (`:136-160`) and splits `MEMORY_KNOBS_KEYS`
  by `memoryKnobsDirtyKeys(draft, STORY_SETTINGS_DEFAULTS)`: a key whose
  draft value differs from the code default is set, a key equal to it
  is removed (the recommended answer under
  [Open questions](#open-questions)).
- **Composer prefs:** the filled values for three keys, and wrap POV as
  the stored `composerWrapPov`, else `defaultComposerWrapPov('adventure')`
  (first person), never `STORY_SETTINGS_DEFAULTS`' mode-agnostic third.
  The operation splits the four keys the same way, against those
  defaults.
- **An operation is a function of its section's draft alone.** Story
  Settings' session reads each committed section's contribution again
  after the store refresh and resets only those that read the same
  (`save-session.tsx:363-388`; the knobs panel's comment at
  `memory-knobs-panel.tsx:49`). An operation diffed against the stored
  baseline would read empty after its own save, so the tab would keep a
  stale bar and a queued leave would wait. Keys and removals come out
  in `MEMORY_KNOBS_KEYS` order, so two reads compare equal.
- **The default narrative window:** `resolveModel('narrative', …)`
  over `modelConfigOf(app, undefined)`, then `generationWindow` for the
  model it lands on (`lib/ai/context-window.ts:42-55`); any resolve
  failure, `no-model-selected` included, is unknown.
- **The budgets' summary state:** from 7c.8's
  `budgetTotalOf(draft)` (the five budgets summed, null while one is
  invalid) and the window: total only when the window is unknown;
  total of the window when the total fits; total of the window with a
  warning when the total alone exceeds it; nothing for a null total.
  `RetrievalBudgetsSection` shows the slot only while every budget is
  valid, as it shows the plain line today
  (`memory-knob-sections.tsx:365-371`), so the null case is a guard.

### The Memory tab (C3, C4, R6.5, R6.8)

`StoryDefaultsMemoryPanel`, in
`components/app-settings/story-defaults-memory-panel.tsx`, a form tab's
panel. It doesn't mount `MemoryKnobsPanel` and adds nothing to the
knobs' files.

- **The five sections, in canon's order:** `ChapterCloseSection`,
  `PromptContextSection`, `ClassifierCadenceSection`,
  `RetrievalBudgetsSection` and `KeywordRetrievalSection` (R6.8), each
  handed the draft, the live baseline, the change handler, the problem
  and `disabled={false}`: App Settings has no run gate, and the cap is
  read once at a close's start (C5). `ClassifierCadenceSection` gets no
  `recordSlot` and no `statusSlot`, so the piggyback toggle shows,
  enabled, with no record, no status block and no `Run classifier now`.
  Its hint is 7c.3's, canon's trade-off
  ([classifier.md → Cadence config](../../../../memory/classifier.md#cadence-config)),
  which names no story and reads as written here; the panel passes no
  copy of its own.
- **The budgets' summary,** passed as `RetrievalBudgetsSection`'s
  `summarySlot`: canon's total line, "Total: T tokens", then "of W
  default narrative window (before scene, history & prompt overhead)"
  when the window is known, and a warning when the total exceeds it
  that never disables Save. It recomputes as the draft and the
  narrative profile change.
- **The embedder card** after Keyword retrieval, as 7.12 leaves it,
  effective-dimension row included, writing at once through its own
  actions. Its `Manage` switches to Embedding models through the same
  guarded switch the rail uses, so a dirty Memory tab raises Save,
  Discard or Cancel first. A card write rehydrates the store and leaves
  the Memory draft and its dirty fields as they were, since their keys
  are disjoint. That a new story whose wizard pick is native takes no
  stored default dimension rests on 7.12's fix to `buildStorySettings`
  (`lib/db/stories/story-settings-defaults.ts:116`); this slice adds no
  workaround.
- **App-wide limits,** below the card under its own heading with R6.5's
  helper copy "Applies from the next chapter close": the
  `Lore creates per chapter` row, a `Stepper` bounded by
  `CLOSE_LORE_CREATE_CAP_MIN` and `CLOSE_LORE_CREATE_CAP_MAX` over the
  store's `closeLoreCreateCap`, captioned "0 disables automatic lore
  creation; existing lore can still be updated."
- **Two sections, through 7.4's hook, on tab `memory`:** the knobs (id
  `story-defaults-memory`, dirty labels from
  `storySettings:memory.knobs.field.<key>`, its invalid reason from
  `storySettings:memory.knobs.invalid.<problem>`) returning the patch
  operation, and the cap (`story-defaults-lore-cap`) returning the cap
  operation. One Save commits both in one `commitAppSettingsOps` call.

### The Composer tab (C4, R6.5)

`StoryDefaultsComposerPanel`, in
`components/app-settings/story-defaults-composer-panel.tsx`, a form
tab's panel.

- **Composer prefs:** `ComposerControls` with no `mode`, over the
  Composer draft above, under canon's heading and a line saying these
  are defaults for new stories. Section `story-defaults-composer`,
  dirty labels from `storySettings:generation.field.*`, returning the
  patch operation.
- **Suggestion categories:** `Tabs` (`components/ui/tabs.tsx`), one
  per mode, each mounting `SuggestionCategoriesEditor` once over that
  mode's draft (`toDraft`, `toStored` and `sameStoredCategories` from
  `components/story-settings/suggestion-categories-draft.ts`), with
  `minRows={0}`, the shared swatches, and delete behind the same
  confirm Authoring aids uses. Not dimmed by the default
  `suggestionsEnabled` (see [Open questions](#open-questions)).
- **Two sections, one per mode,** `story-defaults-categories-adventure`
  and `-creative`, both registered by the panel above the `Tabs` with
  their drafts held there, so switching the mode tab unmounts no section
  and keeps the other mode's edits. Each returns its mode's operation
  whenever it is dirty, built from its draft alone.
- **An empty list is allowed and says so.** The invalid reason runs
  `validateDraft` only on a non-empty list, since its `empty-list`
  problem is the story's floor (`suggestion-categories-draft.ts:66-76`);
  an empty or duplicate label names its mode. An empty tab shows copy
  saying new stories of that mode start with the built-in categories.
- **`Reset to bundled defaults`** in the section's overflow,
  confirmation-gated, fills the shown mode's draft with
  `DEFAULT_SUGGESTION_CATEGORIES[mode]`, leaves the other mode's draft
  alone, and saves with the tab.

### The registry and the rail (C4)

In 7.4's registry (`components/app-settings/tabs.ts` in its doc):

- `memory` becomes a form tab whose panel is `StoryDefaultsMemoryPanel`.
- `composer` becomes a form tab whose panel is
  `StoryDefaultsComposerPanel`, and joins the rail after `memory` in
  the STORY DEFAULTS group, by undoing whichever mechanism 7.4 used to
  keep it out. The rail then holds ten tabs. `translation` (M8) and
  `calendar` (M8.3) stay out.
- 7.4's registry test changes its three assertions to match.

### Canon, comments and inventory its PR makes

The canon pass lands R6.5 and R6.8 in `app-settings.md`. This PR makes
the edits no ruling lists, and any of those the pass left out:

- `app-settings.md → Suggestion categories`: the reset fills the tab's
  draft and Save commits it; an empty list reads as not configured and
  new stories take the built-in set.
- `data-model.md → App settings storage`, the Story Defaults paragraph:
  the keys the allow-list holds, and, if the developer takes the
  recommended answer, that an absent key tracks the current code
  default and App Settings stores only the keys that differ from it.
- `app-settings.html`, the Memory panel: R6.5's helper copy for App-wide
  limits, a Keyword retrieval block and the budgets' total line, if
  the canon pass left them; neither ruling's canon list names the
  wireframe.
- The stale comment at `lib/db/stories/story-settings-defaults.ts:49-56`,
  which says the app-level defaults carry only `activePackId`.
- `docs/ui/component-inventory.md`: `ComposerControls` shipped.

## Scope: out

- The embedder card, its picker, probe-then-commit, the
  effective-dimension row and `setEmbedderDefaults`: Milestone 7's
  [Slice 7.12](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md)
  (the local side, 7.5), with its fix to `buildStorySettings` so a
  stored default `effectiveDim` doesn't reach a story whose pick is
  native. This slice mounts the card unedited.
- The registry's other entries, the per-tab session, the shell, the
  guards and `app/settings/index.tsx`: Milestone 7's
  [Slice 7.4](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md).
  The reset's rewrite: [Slice 7.10](../../07-providers-app-settings-onboarding/slices/10-language-data-about-diagnostics.md);
  this slice relies on it writing the defaults whole.
- `commitAppSettingsOps`, its three kinds and the stale-reference
  guard: [Slice 7.3](../../07-providers-app-settings-onboarding/slices/03-settings-write-layer.md).
- Story Defaults · Translation (M8) and · Calendar with
  `default_calendar_id` (M8.3).
- The classifier status block, the piggyback record and
  `Run classifier now`, and the toggle's place in
  `ClassifierCadenceSection`: [Slice 7c.3](./03-classifier-panel-piggyback.md).
- The headroom estimator, `Set window`, `summarySlot` and
  `budgetTotalOf`: [Slice 7c.8](./08-memory-headroom.md). This slice
  passes its own summary into the slot.
- The cap's column, its migration, its config key and bounds, the
  close's read at its start and the lore template's wording at 0:
  [Slice 7c.5](./05-close-conversations-lore-cap.md)'s lore cap PR. Its
  close switches and their controls in the model settings form: 7c.5's
  later PRs, which this slice doesn't wait for.
- Authoring aids reading the draft `mode`, the Generation tab and the
  definition save: [Slice 7c.2](./02-generation-tab-lead.md). Story
  Settings' per-tab saves: [Slice 7c.1](./01-story-settings-per-tab-saves.md).
- Story Settings' `Reset to defaults`, which reads the Story Defaults as
  they stand (`lib/actions/stories/reset-settings.ts:82`): unchanged.
- `classifierWindowMaxEntries`: internal by the 2026-12-01 ruling, no
  control.

## Acceptance criteria

Every vitest file below runs with `pnpm vitest run --project unit`
followed by its path. Mutation checks copy the file aside and restore it
by copy, never `git stash`, and are recorded in the PR. The operation
cases of criteria 13 and 14, criterion 21's "no
`chapterTokenThreshold`", and the op mutation check under Tests assume
the recommended answer (c) to the first Open question; if planning
answers otherwise, criteria written to planning's answer replace them.

**The operations** (`lib/actions/settings/story-defaults.test.ts`, new,
on `createTestDb`):

1. A default-story-settings op setting `classifierCadence: 7` and a
   whole `retrievalBudgets` and removing `chapterTokenThreshold`
   commits through `commitAppSettingsOps` in one `runInTransaction`
   call and one rehydrate. The row's `default_story_settings` then holds
   both set keys, no `chapterTokenThreshold`, and every other key it
   held before, `activePackId` and `embeddingBackend` among them, equal
   to before; the store equals a fresh parse of the row.
2. With the store holding `embeddingBackend: 'provider'` and
   `effectiveDim: 512`, and `effectiveDim` removed from the row in SQL
   after the store was read, committing a Memory op leaves the row
   without `effectiveDim` and with `embeddingBackend` `'provider'`.
   Building the write as a whole column in JS turns it red (mutation
   check).
3. A `set` naming `effectiveDim`, one naming `embeddingBackend`, a
   `remove` naming `effectiveDim`, a key in both `set` and `remove`, and
   a `set` with a key `StorySettings` lacks, each cast past the type,
   throw before any SQL with the row byte-identical; removing the
   allow-list check turns the first red. A `set` of
   `classifierCadence: 0` throws before any SQL with the row unchanged;
   removing the JS parse turns it red.
4. A categories op for `adventure` replaces that list whole and leaves
   `creative` as the row held it, also when `creative` was changed in
   SQL after the store was read. An empty list stores `[]`, and
   `buildStorySettings('adventure', …)` over the rehydrated store then
   gives the new story `DEFAULT_SUGGESTION_CATEGORIES.adventure`. A mode
   of `'horror'` cast past the type throws before any SQL.
5. Cap ops of 0 and 20 land, read back from `close_lore_create_cap` in
   SQL and from the store; -1, 21 and 2.5 throw before any SQL with the
   row unchanged.
6. After a commit of all three kinds, `resetAppSettings` (with 7.10's
   arguments if it has landed) leaves `default_story_settings` equal to
   `APP_SETTINGS_DEFAULTS.defaultStorySettings`, the cap at 3, and both
   palettes at `DEFAULT_SUGGESTION_CATEGORIES`.
7. The allow-list's keys equal a fifteen-name list written out in the
   test, not derived from the constant, and include none of
   `embeddingBackend`, `embedding_model_id`, `embedding_provider_id`,
   `effectiveDim`, any `embedding_swap_*` key,
   `embedding_upgrade_declined`, `probe_mode_active`, `models`,
   `activePackId`, `packVariables`, `translation` and
   `suggestionCategories`.

**7.3's two pinned tests, and the allow-list's link:**

8. `lib/actions/settings/__tests__/patch-keys.typecheck.ts` pins exactly
   six kinds in its `satisfies` record, and holds `@ts-expect-error`
   lines for a default-story-settings `set` naming `embeddingBackend`,
   `effectiveDim`, `embedding_model_id`, `models` and
   `suggestionCategories`, a `remove` naming `effectiveDim`, and a
   categories op with mode `'horror'`: `pnpm typecheck` fails if the
   allow-list loosens. Beside it,
   `components/app-settings/__tests__/story-defaults-keys.typecheck.ts`
   (new) asserts at the type level that `MemoryKnobsKey` and
   `keyof ComposerPrefs` each extend `DefaultStorySettingsKey`; adding a
   key to `MemoryKnobsDraft` that the allow-list lacks fails
   `pnpm typecheck` (mutation check).
9. `lib/actions/settings/rehydrate-invariant.test.ts` holds one row per
   new kind and passes; its barrel check passes with this slice's
   exports.

**The Composer controls:**

10. `components/story-settings/composer-controls.stories.tsx` (new),
    plays: with no `mode`, the modes switch and wrap POV are enabled and
    wrap POV's hint is the new-stories copy; with `creative`, the modes
    switch is disabled with the creative hint and wrap POV is disabled;
    `missing` and `unrecognized` each show their copy; with modes and
    suggestions both off wrap POV is inert; with suggestions off the
    count stepper is disabled.
11. `components/story-settings/authoring-aids-panel.stories.tsx` passes
    under `pnpm test:run` with its play bodies unedited, and
    `grep -n "wrapPovInert\|modesGateHint" components/story-settings/authoring-aids-panel.tsx`
    prints nothing.
12. After `pnpm build:web`,
    `pnpm test:e2e -- story-settings-suggestions.spec` passes with no
    edit from this slice.

**The drafts** (`components/app-settings/story-defaults-draft.test.ts`,
new):

13. With nothing stored the Memory draft equals
    `toMemoryKnobsDraft(STORY_SETTINGS_DEFAULTS)` and with
    `classifierCadence: 7` stored it carries 7; a draft equal to the
    code defaults yields an op that sets nothing and removes every knob
    key; cadence 7 alone sets `classifierCadence` and removes the rest;
    one budget changed sets the whole `retrievalBudgets`; the op built
    from one draft over two different stored values is the same,
    compared with `toEqual`.
14. With nothing stored the Composer draft reads first person, modes on,
    suggestions on and a count of 3; wrap POV `first` removes
    `composerWrapPov` and `third` sets it.
15. The summary state, on literal numbers: total only with the window
    unknown or the narrative profile unresolved; total of the window at
    3000 of 8192; the warning at 9000 of 8192; nothing for a null
    total.

**The Memory and Composer tabs:**

16. A vitest on 7.4's session with the real commit against
    `createTestDb` (for example
    `components/app-settings/story-defaults-session.test.tsx`): a cadence
    edit on the Memory panel commits one `commitAppSettingsOps` call
    whose op sets `classifierCadence`; after it the tab is clean and a
    leave queued behind the Save proceeds; a cadence and a cap edit
    commit two ops in one call; Discard restores the stored values; a
    `setEmbedderDefaults` call while the tab is dirty leaves the draft
    and its dirty fields unchanged; with the tab dirty, the card's
    `Manage` raises the guard and Cancel keeps Memory; two test sections
    on one tab returning `default-story-settings` ops that set one key
    throw in dev through 7.4's collision check, and two with disjoint
    keys commit.
17. `components/app-settings/story-defaults-memory-panel.stories.tsx`,
    plays: the five sections in order, Keyword retrieval among them,
    then the card, then App-wide limits with its helper and caption; the
    piggyback toggle enabled, and no status block, record or
    `Run classifier now`; the summary with the window unknown, fitting
    and exceeded, Save enabled under the warning, and absent with a
    budget blank; the cap stepper stops at 0 and 20.
18. `components/app-settings/story-defaults-composer-panel.stories.tsx`,
    plays: the controls with first person shown from an empty store; an
    edit on Adventure survives a switch to Creative and back; an emptied
    Adventure list shows the not-configured copy with Save enabled; a
    duplicate label makes the tab invalid with a reason naming the
    mode; `Reset to bundled defaults`, after its confirm, restores the
    Adventure list and leaves a Creative edit in place; a delete asks
    first.

**The registry:**

19. 7.4's registry test (`components/app-settings/tabs.test.ts`, or
    wherever 7.4 put it): ten rail tabs; `composer` in STORY DEFAULTS
    after `memory`; Providers, Profiles, Memory and Composer form tabs
    and the rest instant; Memory's panel `StoryDefaultsMemoryPanel` and
    Composer's `StoryDefaultsComposerPanel`; no `translation`.
20. The branch's diff leaves `app/settings/index.tsx` untouched
    (`git diff --stat origin/main...HEAD -- app/settings/index.tsx`
    prints nothing).

**End to end:**

21. `e2e/tests/app-settings-story-defaults.spec.ts` (new), on a seeded
    launch with the embedder installed, as `wizard.spec.ts` does,
    asserting the database first:
    - Before: `story_hero`'s `settings`, the app's
      `embedding_model_id` and `embedding_provider_id`, and
      `default_story_settings`' `embeddingBackend` and `effectiveDim`.
    - Memory: cadence 7, piggyback on and the cap at 0, then Save. The
      row's defaults hold `classifierCadence` 7 and `piggybackMode`
      `on`, no `chapterTokenThreshold`, and the four embedder values
      as before; `close_lore_create_cap` is 0.
    - Composer: wrap POV third person, five suggestions, the first
      Adventure category renamed, then Save. The defaults hold
      `composerWrapPov` `third` and `suggestionCount` 5; the Adventure
      list's first label is the new one and the Creative list is as
      before.
    - `createAdventureStory`: the new story's settings hold cadence 7,
      piggyback on, third person, five suggestions, the renamed
      category first and a `chapterTokenThreshold` of 24000;
      `story_hero`'s `settings` equal the value read before.
    - `pnpm build:web` runs before `pnpm test:e2e -- app-settings-story-defaults`.

**Second to land:**

22. If [Slice 7c.2](./02-generation-tab-lead.md) has landed:
    `AuthoringAidsPanel` keeps 7c.2's
    `mode: StoryMode | ComposerModeProblem` prop (the draft mode,
    `'missing'` or `'unrecognized'`) and passes it unchanged to
    `ComposerControls`; `ComposerModeProblem` moves from
    `authoring-aids-panel.tsx` into `composer-controls.tsx`, and
    `grep -rn "ComposerModeProblem" components` shows it declared only
    there; `Reset to mode defaults` keeps reading the same `mode`; 7c.2's
    stories and tests for wrap POV unlocking under an unsaved switch to
    adventure pass.
23. If Milestone 7's Slice 7.9 has landed: the registry keeps 7.9's
    Appearance entry, panel and secondary line;
    `rehydrate-invariant.test.ts` keeps its appearance setters' rows;
    `lib/actions/settings/index.ts` keeps their exports.
24. If Slice 7.10 has landed: the registry keeps its Language, Data,
    About and Diagnostics entries; the registry test keeps "Appearance's
    and Language's entries carry a secondary line and no other entry
    does"; the rehydrate table and the barrel keep `setUiLanguage`;
    criterion 6 calls `resetAppSettings` with its signature, and this
    slice edits no line of `lib/actions/settings/reset.ts`.
25. If Slice 7.11 has landed: the registry keeps Profiles as a form tab
    with its panel; the barrel doesn't regain `setAssignments` or
    `quickWireModel`; the rehydrate table keeps 7.11's rows.
26. If Slice 7.13 has landed: the barrel keeps the onboarding exit
    action's export and the rehydrate table its row or named exclusion.

**Gates:**

27. `grep -rn "carries just activePackId" lib` prints nothing (the
    stale comment); `grep -n "ComposerControls" docs/ui/component-inventory.md`
    prints its shipped row; the canon and wireframe edits under Scope: in
    are in the diff (review check).
28. `pnpm typecheck` with `tsc -p electron/tsconfig.json`, `pnpm lint`,
    `pnpm format:check`, `pnpm compiler:check`, `pnpm test:run`,
    `pnpm test:e2e` and `pnpm lint:docs` pass on the branch's tip.

## Tests

- **Unit (vitest, `--project unit`).** The three operations against
  `createTestDb` and the real commit: the allow-list, both parse
  failures, the unknown key, the in-SQL key-scoped writes with their
  interleaved cases, the empty palette through `buildStorySettings`,
  the cap's bounds and read-back, and the reset. The draft helpers and
  the summary state on literal values. The session test through 7.4's
  session. Mutation checks: the allow-list check, the JS parse, the
  key-scoped write (criterion 2), the mode-scoped write (criterion 4),
  and the op built from the stored baseline instead of the code
  defaults, which must turn criterion 13's stability case red, and
  criterion 16's clean-after-save case too where 7.4's session re-reads
  a section after its commit.
- **Typecheck.** `patch-keys.typecheck.ts` and
  `story-defaults-keys.typecheck.ts` under `pnpm typecheck`.
- **Storybook.** `ComposerControls`, both panels at desktop and
  `phone390`, and Authoring aids' existing stories unchanged. The
  panels' harnesses model the store, not the prop, so a Save play sees
  the refreshed values at once. Plays run in the `storybook` project
  under `pnpm test:run`, several times slower on CI.
- **E2E (desktop).** `app-settings-story-defaults.spec.ts` only, on the
  wizard's existing adventure flow (`e2e/flows/create-story.ts`), with
  a locator module beside 7.4's App Settings locators: roles and names
  through i18n, a `testID` only to scope a section or a mode's tab. The
  emptied palette stays a unit test.
- **Device.** On the slot AVD, never blocking: both tabs' pushed screens
  with the bar above the keyboard, and the mode tabs at phone width.

## Open questions

- **What the default-story-settings operation writes.** Developer, at
  planning; recommended (c).
  - (a) Every key of the knobs' patch, as Story Settings saves: the
    first Save freezes today's code defaults into the row, and a later
    code default never reaches new stories, against the partial
    schema's rule that an absent key tracks the code default
    (`story-config-schema.ts:162-167`).
  - (b) Only the keys that changed against the stored baseline, with a
    remove for a key set back to its default: the op reads empty when
    the session re-reads it after the store refresh
    (`save-session.tsx:363-388`), so the tab keeps a stale bar and a
    queued leave waits, unless 7.4's session drops that rule.
  - (c) The draft against the code defaults: set a key whose value
    differs, remove one equal to it. A function of the draft alone, so
    the re-read compares equal; no code default is frozen; a key set
    back to its default is removed. Its cost: a Save rewrites the
    group's other non-default keys with the values they hold, and the
    only other writers of the column, the card's, touch disjoint keys.
    `data-model.md` then gains the sentence under Scope: in.
- **Whether the default palette dims with the default suggestions
  switch off.** Story Settings dims its editor
  (`authoring-aids-panel.tsx:284`), but a default palette still seeds a
  story that turns suggestions on later, and canon's Story Defaults
  section names no gate. Recommended: not dimmed. Developer, at
  planning.

## Implementation notes

_Populated at finish: notable deviations from the plan and resolved developer decisions._
