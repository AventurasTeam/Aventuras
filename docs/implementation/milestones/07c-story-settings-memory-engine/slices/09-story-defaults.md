# Slice 7c.9 — Story Defaults

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:**
  [Slice 7c.3](./03-classifier-panel-piggyback.md): `piggybackMode` in
  the Memory knobs' draft and `ClassifierCadenceSection`'s two optional
  slots.
  [Slice 7c.5](./05-close-conversations-lore-cap.md)'s lore cap PR
  alone (the first of its two stacked PRs under its split, else its one
  PR; never its switches): the `close_lore_create_cap` column,
  `closeLoreCreateCap` in the config schema, the defaults and the
  store, and the bounds `CLOSE_LORE_CREATE_CAP_MIN` and
  `CLOSE_LORE_CREATE_CAP_MAX` from `lib/db`.
  [Slice 7c.8](./08-memory-headroom.md): `RetrievalBudgetsSection`'s
  `summarySlot` (a node) and `budgetTotalOf` in `memory-knobs.ts`
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Builds on Milestone 7,** which has shipped: `commitAppSettingsOps`
  and its operation union
  ([Slice 7.3](../../07-providers-app-settings-onboarding/slices/03-settings-write-layer.md)),
  the tab registry and the per-tab session
  ([Slice 7.4](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md)),
  and the Memory tab's `EmbedderDefaultCard` with its
  effective-dimension row
  ([Slice 7.12](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md)),
  mounted unedited. Criterion 23 lists what this slice keeps of its
  code. It doesn't edit `app/settings/index.tsx`
  ([C8](../milestone.md#c8--shared-files)).
- **Blocks:** none.
- **Pairs with, no edge:** [Slice 7c.2](./02-generation-tab-lead.md), on
  `components/story-settings/authoring-aids-panel.tsx` and the Composer
  controls ([C4](../milestone.md#c4--what-story-defaults-writes)); and
  [Slice 7c.1](./01-story-settings-per-tab-saves.md), on
  `components/app-settings/save-session.test.tsx`. The "second to land"
  jobs are criterion 22.
- **Shares files with ordered slices, so no mirror:** 7c.3's and 7c.8's
  knob files (`memory-knobs.ts`, `memory-knob-sections.tsx`), read and
  never edited; 7c.5's store field, read.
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
- **Gated by C9:** cleared. R6.5 landed with Milestone 7's canon batch
  (2026-12-03) and R6.8 with this milestone's pass (2026-12-04).
- **Size:** about 18 tasks: the default-story-settings operation with
  its allow-list and interleaved test 2; the categories and cap
  operations 1; the two pinned tests, the rehydrate rows and the
  collision check 1; the Composer controls' lift 1; the draft helpers
  and the default window 1; the Memory panel 1; the budgets' summary 1;
  the lore cap's section 1; the Composer prefs section 1; the
  categories section, its tabs, empty copy and reset 2; the registry
  and the tests that pin it 1; stories 1; E2E 1; canon, the inventory,
  the stale comment and gates 1; and, added at planning, the close's
  no-tool note 1 and the held edits' shared core 1. If planning passes 20, split into two stacked PRs: the
  operations, the pinned tests and the Composer controls' lift (no App
  Settings surface) as the lower; the two panels, the registry, the
  stories and the E2E as the upper.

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
Today the Memory tab renders only the default-embedder card
(`components/app-settings/panels/memory-tab-panel.tsx:12-14`), and
`composer` is a tab id with no rail entry and no panel
(`components/app-settings/tabs.ts:84-85`). The writers of
`default_story_settings` set the backend and the effective dimension
alone (`lib/actions/settings/embedder.ts:86-99,135-155`), the palettes
have no writer, and the lore cap is a constant until Slice 7c.5 stores
it. The wizard's Finish hands the store's defaults to
`buildStorySettings` (`app/wizard.tsx:245-251`,
`components/wizard/finish.ts:312`), which spreads them over the code
defaults key by key, takes a stored wrap POV for adventure only, and
substitutes the built-in palette for an empty one
(`lib/db/stories/story-settings-defaults.ts:82-127`). An absent key
tracks the current code default, which is why the partial schema
unwraps the inner defaults
(`lib/db/stories/story-config-schema.ts:162-177`). Canon is
authoritative; it carries R6.5 and R6.8.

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
  9 (the registry test this slice edits); read its
  [Implementation notes](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#implementation-notes)
  first
- [Slice 7.12 → App Settings · Memory: the default-embedder card](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md#app-settings--memory-the-default-embedder-card)
- [app-settings.md → STORY DEFAULTS](../../../../ui/screens/app-settings/app-settings.md#story-defaults),
  whole:
  [Memory](../../../../ui/screens/app-settings/app-settings.md#memory),
  [Composer prefs](../../../../ui/screens/app-settings/app-settings.md#composer-prefs)
  and
  [Suggestion categories](../../../../ui/screens/app-settings/app-settings.md#suggestion-categories);
  and [Save session](../../../../ui/screens/app-settings/app-settings.md#save-session)
  (the form tabs, and the write-at-once controls on them)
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
  and [Tool calling](../../../../memory/chapter-close.md#tool-calling)
  (the review's no-tool note)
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

### What Milestone 7 shipped

The seams this slice builds on:

- **The section hook is `useAppSettingsSection`**
  (`components/app-settings/save-session.tsx:142-180`): `id`, `tab`,
  `rank`, `dirtyFields`, `getOps`, `getDraftSnapshot`, `invalidReason`
  and `reset`. The session reads `getOps` once, to build the write, and
  compares `getDraftSnapshot()` before the commit and after it; a
  section whose draft didn't move is reset
  (`components/settings/save-session-core.tsx:408-429,473-496`).
  `getDraftSnapshot` is required, and each section here returns its
  draft.
- **Sections order by tab, `rank`, then `id`**
  (`components/settings/save-session-snapshot.ts:56-70`), in the save
  bar's list and in the commit. Each panel ranks its sections in the
  order they show: by id alone the lore cap would lead the Memory knobs,
  and the categories the Composer prefs.
- **A Save that lands with a failed re-read resets its drafts,** and a
  second dirty tab throws in dev (`resetOnStaleStore` and
  `singleDirtyTab`, `components/app-settings/save-session.tsx:96-109`).
- **A panel switches tabs through `requestTab`,** in the
  `AppSettingsPanelData` every tab's panel gets
  (`components/app-settings/tab-panels.tsx:17-24`). The card's `Manage`
  uses it today.
- **`AppSettingsOp` holds three kinds,** `patch-provider`,
  `patch-profile` and `set-assignment`
  (`lib/actions/settings/commit-ops.ts:39-42`). The kinds below follow
  their naming.

### The three operations (C4)

In a new `lib/actions/settings/story-defaults.ts`, dispatched by
`commitAppSettingsOps` beside 7.3's three kinds.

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
  `{ kind: 'patch-default-story-settings', patch }`, `patch` shaped as
  the element patches are: an optional `set` typed
  `Partial<Pick<StorySettings, DefaultStorySettingsKey>>` and an
  optional `remove`, `readonly DefaultStorySettingsKey[]`. Never
  `embeddingBackend`, `effectiveDim`, an embedder id, a swap marker,
  `models`, `probe_mode_active`, `activePackId`, `packVariables`,
  `translation` or `suggestionCategories`: the card's writers own the
  first two, and the rest are per-story or another slice's.
- **Set one mode's default palette:**
  `{ kind: 'set-default-suggestion-categories', mode, categories }`, with
  `mode` a `StoryMode` and `categories` stored rows. The mode's array is
  replaced whole, an empty one included; the other mode is untouched.
- **Set the lore cap:** `{ kind: 'set-lore-create-cap', value }`, an
  integer from 0 to 20.
- **7.3's rules, applied to each.**
  - Before any SQL is built, the op is applied in JS to the value the
    store holds (`defaultStorySettings`, `defaultSuggestionCategories`,
    `closeLoreCreateCap`) and the result parsed: through
    `storySettingsPartialSchema` for the first, the config schema's
    `defaultSuggestionCategories` field for the second, and the config
    schema's `closeLoreCreateCap` field for the third, which holds the
    integer between `CLOSE_LORE_CREATE_CAP_MIN` and
    `CLOSE_LORE_CREATE_CAP_MAX` (0 and 20). The column carries no check
    (7c.5), so this parse is the write path's one bound. A failure throws and
    writes nothing; the values written are the parsed ones.
  - A key outside the allow-list in `set` or `remove`, a key in both,
    or a mode other than `adventure` or `creative`, each cast past the
    type, throws before any SQL, as `checkedPatch` does for an element
    patch (`lib/actions/settings/element-patch.ts:82-103`). As there, an
    explicit `undefined` in `set` leaves its key as it is.
  - Ops apply in list order to a working copy (`commit-ops.ts:66-99`),
    so a second op on the same value sees the first's result.
- **The statements edit in SQL, key by key.** The first is one
  `UPDATE` of `default_story_settings` through `json_remove` for each
  removed key and `json_set` for each set key, each value through
  `json(?)` and replaced whole (`retrievalBudgets` and
  `keywordRetrieval` included), as `setSettingsKeysOps` writes story
  settings (`lib/db/stories/settings-ops.ts:112-137`); the keys
  interpolated are allow-listed literals only. The second is
  `json_set` on `$.adventure` or `$.creative` alone. Neither writes a
  whole column built in JS, so a card write that lands between the
  store read and the commit survives it. The third sets
  `close_lore_create_cap`; its test reads the value back, since Drizzle
  drops a key it has no column for without an error.
- **Commit.** No new kind names a provider or profile, so none adds to
  `referencesOf` (`commit-ops.ts:49-64`), which feeds the in-batch
  guard. They commit in list order inside the one transaction with its
  one rehydrate, and raise `AppSettingsStaleStoreError` as its kinds do.
  This slice exports no new writer function from the
  `lib/actions/settings` barrel: the operations go through
  `commitAppSettingsOps`.
- **7.3's two pinned tests.** `patch-keys.typecheck.ts`' record of kinds
  (`_opKinds`) holds six; the file gains `@ts-expect-error` lines for the
  allow-list (Acceptance criteria). `rehydrate-invariant.test.ts` gains
  one row per new kind, each committed through `commitAppSettingsOps`,
  in a table of their own that runs through the same check: the barrel
  check holds `CASES`' names equal to the barrel's exported functions
  (`:430-437`), so a row named for a kind can't join it.
- **7.4's collision check.** `writtenKeys`
  (`components/app-settings/save-session.tsx:37-46`), which feeds the
  dev check that refuses two sections writing one key on one element,
  gains a case per kind: one default story settings key set or removed
  by two sections, one mode set by two sections, and two cap operations.

### The Composer controls (C4)

- **`ComposerControls`**, in
  `components/story-settings/composer-controls.tsx`, holds the four
  controls lifted out of `AuthoringAidsPanel`
  (`components/story-settings/authoring-aids-panel.tsx:247-303`, gated
  at `:175-186`): composer modes, wrap POV, suggestions and suggestions
  per turn, with their test ids and copy keys unchanged. Props:
  - `value: ComposerPrefs`, where `ComposerPrefs` is
    `Pick<StorySettings, 'composerModesEnabled' | 'composerWrapPov' | 'suggestionsEnabled' | 'suggestionCount'>`,
    exported with `COMPOSER_PREFS_KEYS`;
  - `onChange: (next: ComposerPrefs) => void`;
  - `mode: StoryMode | ComposerModeProblem | 'new-stories'`, where
    `ComposerModeProblem` is `'missing' | 'unrecognized'`, today's two
    problem copies (`authoring-aids-panel.tsx:166-182`), declared and
    exported here; if Slice 7c.2 landed first, it moves here from
    `authoring-aids-panel.tsx`, where 7c.2 declared it, and its
    importers follow;
  - `disabled?: boolean` and `disabledReason?: string`, the host's run
    gate.
- **The gates move with the controls.** `modesGateHint` and
  `wrapPovInert` (`:177-186`) become the component's. With
  `new-stories` nothing gates on mode: the modes switch is live and wrap
  POV is inert only while modes and suggestions are both off. `creative`
  and the two problems gate as today. With `new-stories`, wrap POV's
  hint says the default reaches new adventure stories only and a new
  creative story starts in third person; one new key in
  `locales/en/story-settings.json`.
- **`AuthoringAidsPanel` renders it** with the four values it holds
  today and its mode: the one it derives from its `definition` prop
  today (`:156-158`), or, once Slice 7c.2 has landed, its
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
- **A draft is held only once edited,** as the Providers and Profiles
  tabs hold theirs (`components/app-settings/use-provider-drafts.ts:25-45`):
  with none held, a section shows the store's values and reads clean,
  and its `reset` drops the held one. `MemoryKnobsPanel` holds its own
  the same way (`components/story-settings/use-held-edits.ts`), through a
  hook that reads Story Settings' own session for `saving`. Its core
  moves to `components/settings/` and takes `saving`, and both screens'
  sections use it; the Story Settings file keeps its exports and their
  signatures. A draft
  seeded into state at mount would turn this tab dirty with no edit:
  a Save whose re-read failed re-seeds it from the old values, and the
  next write that re-reads the store moves the baseline under it.
- **The Memory draft and its operation, with the knobs' own helpers.**
  The draft is `toMemoryKnobsDraft(filled)` and the sections' baseline
  the same, read live (`memory-knobs.ts:86-99`); dirty is
  `memoryKnobsDirtyKeys(draft, filled)` and the invalid reason
  `validateMemoryKnobs(draft)` (`:122-133,167-178`). The operation, built
  when the session asks for it, takes the dirty keys at that moment: one
  whose draft value equals the code default is removed, any other is set
  from `toMemoryKnobsPatch(draft)` (`:136-160`).
- **Composer prefs:** the filled values for three keys, and wrap POV as
  the stored `composerWrapPov`, else `defaultComposerWrapPov('adventure')`
  (first person), never `STORY_SETTINGS_DEFAULTS`' mode-agnostic third.
  The operation splits its changed keys the same way, against those
  defaults.
- **An operation holds only what changed,** as the Providers and Profiles
  tabs' sections build theirs
  (`components/app-settings/provider-draft-section.tsx:42-48`,
  `assignments-zone.tsx:149-151`). The session compares drafts after the
  commit, never operations, so a diff the reload empties does no harm.
  Writing the whole group instead would undo a save: one that lands with
  a failed re-read leaves the store behind the row and resets the draft
  to it, and the next Save would write those old values back. That still
  holds inside one key: `retrievalBudgets`, `keywordRetrieval` and a
  mode's palette are each written whole, so a second edit in the same one
  writes its older neighbours back. Accepted: it takes a failed re-read
  first, the fields show the old values, and the toast has asked for a
  restart. Keys and removals come out in `MEMORY_KNOBS_KEYS` order.
- **The default narrative window:** `resolveModel('narrative', …)`
  over `modelConfigOf(app, undefined)`
  (`lib/ai/resolve-model.ts:19-29,77-107`), then `generationWindow` for
  the model it lands on (`lib/ai/context-window.ts:71-78`); any resolve
  failure, `no-model-selected` included, is unknown.
- **The budgets' summary state:** from 7c.8's
  `budgetTotalOf(draft)` (the five budgets summed, null while one is
  invalid) and the window: total only when the window is unknown;
  total of the window when the total fits; total of the window with a
  warning when the total alone exceeds it; nothing for a null total.
  The window comes from 7c.8's `headroomWindowOf`
  (`components/story-settings/memory-headroom-state.ts`), whose unknown
  and unconfigured both read as no window.
  `RetrievalBudgetsSection` keeps the slot mounted while a budget is
  invalid (7c.8), so the null case is what hides it.

### The Memory tab (C3, C4, R6.5, R6.8)

`StoryDefaultsMemoryPanel`, in
`components/app-settings/story-defaults-memory-panel.tsx`, a form tab's
panel. It doesn't mount `MemoryKnobsPanel` and adds nothing to the
knobs' files.

- **A line at the top** says these are defaults for new stories and that
  existing stories keep their own, as Composer's does, and that the
  app-wide limits at the end apply to every story.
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
  `summarySlot`: canon's total line, "Budgets: T tokens", then "of W
  default narrative window (before scene, history & prompt overhead)"
  when the window is known, and a warning when the total exceeds it
  that never disables Save. With no window the line is 7c.8's own total
  (`memory.headroom.total`, `5,500`), and the warning is its tag and
  sentence (`overTag`, `budgetsOver`), with no `Set window` link. It
  recomputes as the draft and the narrative profile change.
- **The embedder card** after Keyword retrieval, unedited, its
  effective-dimension row included, writing at once through its own
  actions. Its `Manage` switches to Embedding models through
  `requestTab`, the guarded switch the rail uses, so a dirty Memory tab
  raises Save, Discard or Cancel first. A card write rehydrates the
  store and leaves the Memory draft and its dirty fields as they were,
  since their keys are disjoint. A new story whose wizard pick is native
  takes no stored default dimension: `buildStorySettings` overrides it
  (`lib/db/stories/story-settings-defaults.ts:109-113,120-125`).
- **App-wide limits,** below the card under its own heading with R6.5's
  helper copy "Applies from the next chapter close.": the
  `Lore creates per chapter` row, a `Stepper` bounded by
  `CLOSE_LORE_CREATE_CAP_MIN` and `CLOSE_LORE_CREATE_CAP_MAX` over the
  store's `closeLoreCreateCap`, captioned "0 disables automatic lore
  creation; existing lore can still be updated."
- **Two sections, through `useAppSettingsSection`, on tab `memory`,
  ranked in this order:** the knobs (id `story-defaults-memory`, dirty
  labels from `storySettings:memory.knobs.field.<key>`, its invalid
  reason from `storySettings:memory.knobs.invalid.<problem>`) returning
  the patch operation, and the cap (`story-defaults-lore-cap`) returning
  the cap operation. One Save commits both in one `commitAppSettingsOps`
  call.

### The Composer tab (C4, R6.5)

`StoryDefaultsComposerPanel`, in
`components/app-settings/story-defaults-composer-panel.tsx`, a form
tab's panel.

- **Composer prefs:** `ComposerControls` with `new-stories`, over the
  Composer draft above, under canon's heading and a line saying these
  are defaults for new stories. Section `story-defaults-composer`,
  dirty labels from `storySettings:generation.field.*`, returning the
  patch operation.
- **Suggestion categories:** `Tabs` (`components/ui/tabs.tsx`), one
  per mode, each mounting `SuggestionCategoriesEditor` once over that
  mode's draft (`toDraft`, `toStored` and `sameStoredCategories` from
  `components/story-settings/suggestion-categories-draft.ts`), with
  `minRows={0}`, the shared swatches, and delete behind a confirm shaped
  as Authoring aids', whose body is its own: new stories of that mode
  start without the category, or with the built-in set when it is the
  last one, and existing stories keep their list. Authoring aids'
  body speaks of chips a story already shows. Not dimmed by the default
  `suggestionsEnabled`: the list still seeds a story that turns
  suggestions on later.
- **Two sections, one per mode,** `story-defaults-categories-adventure`
  and `-creative`, both registered by the panel above the `Tabs` with
  their drafts held there, so switching the mode tab unmounts no section
  and keeps the other mode's edits. They rank after the Composer prefs,
  Adventure first, and their dirty labels name the mode. Each returns its
  mode's operation whenever it is dirty.
- **An empty list is allowed and says so.** The invalid reason runs
  `validateDraft` only on a non-empty list, since its `empty-list`
  problem is the story's floor (`suggestion-categories-draft.ts:56-66`);
  an empty or duplicate label names its mode. An empty tab shows copy
  saying new stories of that mode start with the built-in categories.
- **`Reset to bundled defaults`** in the section's overflow,
  confirmation-gated, fills the shown mode's draft with
  `DEFAULT_SUGGESTION_CATEGORIES[mode]`, leaves the other mode's draft
  alone, and saves with the tab.

### The registry and the rail (C4)

- **`components/app-settings/tabs.ts`.** `memory` becomes a form tab.
  `composer` becomes an entry of `TABS`, a form tab after `memory` in
  the STORY DEFAULTS group, labelled by `settings:tabs.composer`, which
  the locale already holds. Its special case goes with it: the extra
  member of `AppSettingsTabId` (`:84-85`) and the id appended to
  `APP_SETTINGS_TAB_IDS` (`:115-118`), which the module's duplicate-id
  check would refuse. The rail then holds ten tabs. `translation`
  (parked) and `calendar` (M8.3) stay out.
- **`components/app-settings/tab-panels.tsx`.** Memory's tab renders
  `StoryDefaultsMemoryPanel` where it renders the bare card today, and
  hands it `requestTab`; Composer's renders
  `StoryDefaultsComposerPanel`. The tabs' adapters sit in
  `components/app-settings/panels/`, `memory-tab-panel.tsx` among them.
- **The tests that pin today's registry change with it:**
  - `tabs.test.ts`: the rail list, the groups, `composer` outside the
    rail, the form and instant lists, the rail order and the type
    unions;
  - `tab-panels.test.tsx`: `composer` unmapped, and Memory's body;
  - `settings-links.test.ts` (`:47`) and `save-session.test.tsx`
    (`:1301-1326`), which use `composer` as a tab no link opens;
  - `save-session.test.tsx` (`:790-793`), which types a section's tab as
    Providers or Profiles.

### The close's no-tool note

At a cap of 0, on a branch with no lore row and nothing for the other
tasks to start from, a close sends no step, and its Review still says
"No task called a tool, so this close wrote only the chapter itself. The
model may not support tool calling." This slice's stepper is what makes a
cap of 0 reachable, so it fixes the note.

- **`noToolCalls` stays `true` only when a step was sent and none called
  a tool.** `runCloseTask` (`close-agent/run-task.ts`) tells the ledger
  of a step as it sends it, `CloseLedgerWriter` (`close-agent/ledger.ts`)
  keeps that, and `closeAgentPhase` (`chapter-close-agent.ts`) clears the
  flag as it completes when no step was sent. No schema change.
- A close with no slot filled, which only a test sets up, keeps `true`,
  as
  [Milestone 5's C4](../../05-chapters-chapter-close/milestone.md#c4--close_report-v1)
  has it. One with only a code step now reports `false`.

### Canon, comments and inventory its PR makes

R6.5 and R6.8 are in `app-settings.md` and its wireframe (the helper
copy for App-wide limits, the Keyword retrieval block). This PR makes
the edits no ruling lists:

- `app-settings.md → Suggestion categories`: the reset fills the tab's
  draft and Save commits it; an empty list reads as not configured and
  new stories take the built-in set.
- `data-model.md → App settings storage`, the Story Defaults paragraph:
  the keys the allow-list holds, and that a Save writes only the keys the
  user changed and removes one set back to the code default.
  [Story settings shape](../../../../data-model.md#story-settings-shape)
  already says an absent key follows it.
- `chapter-close.md → Tool calling`: the review's note needs a step that
  was sent; a close whose tasks had nothing to start from says nothing of
  the model.
- `app-settings.html`, the Story Defaults rows that lag the spec: cadence
  in entries, a partial chapter buffer and a protected buffer row where
  `recent buffer` stands, and a `classifier context` row. Its entry in
  [`triage.md`](../../../triage.md#inbox) keeps the
  `story-settings.html` half.
- The stale comment at `lib/db/stories/story-settings-defaults.ts:49-56`,
  which says the app-level defaults carry only `activePackId`.
- `docs/ui/component-inventory.md`: `ComposerControls` shipped.

## Scope: out

- The embedder card, its picker, probe-then-commit, the
  effective-dimension row and its writers: shipped with Milestone 7, and
  mounted unedited.
- The registry's other entries, the session core, the shell, the guards
  and `app/settings/index.tsx`. `resetAppSettings`
  (`lib/actions/settings/reset.ts`) stays as it is: it writes the
  defaults whole, so it covers the three new values.
- Story Settings' Probe section and `probe_mode_active`: per story, with
  no default
  ([Milestone 7b → The probe's screen slices](../../07b-diagnostics-hub-probe/milestone.md#the-probes-screen-slices)).
- The default story language, which M8.1 adds to Composer, and Story
  Defaults · Calendar with `default_calendar_id` (M8.3).
- The classifier status block, the piggyback record and
  `Run classifier now`, and the toggle's place in
  `ClassifierCadenceSection`: [Slice 7c.3](./03-classifier-panel-piggyback.md).
- The headroom estimator, `Set window`, `summarySlot` and
  `budgetTotalOf`: [Slice 7c.8](./08-memory-headroom.md). This slice
  passes its own summary into the slot.
- The cap's column, its migration, its config key and bounds, the
  close's read at its start and the lore template's wording, which stays
  plural at a cap of 1:
  [Slice 7c.5](./05-close-conversations-lore-cap.md)'s lore cap PR. Its
  close switches and their controls in the model settings form, which
  this slice doesn't wait for, are 7c.5's too.
- Authoring aids reading the draft `mode`, the Generation tab and the
  definition save: [Slice 7c.2](./02-generation-tab-lead.md). Story
  Settings' per-tab saves: [Slice 7c.1](./01-story-settings-per-tab-saves.md).
- Story Settings' `Reset to defaults`, which reads the Story Defaults as
  they stand (`lib/actions/stories/reset-settings.ts:101-108`):
  unchanged.
- `classifierWindowMaxEntries`: internal by the 2026-12-01 ruling, no
  control.

## Acceptance criteria

Every vitest file below runs with `pnpm vitest run --project unit`
followed by its path. Mutation checks copy the file aside and restore it
by copy, never `git stash`, and are recorded in the PR.

**The operations** (`lib/actions/settings/story-defaults.test.ts`, new,
on `createTestDb`):

1. A `patch-default-story-settings` op setting `classifierCadence: 7`
   and a whole `retrievalBudgets` and removing `chapterTokenThreshold`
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
6. After a commit of all three kinds,
   `resetAppSettings(ctx, uiLanguage)` leaves `default_story_settings`
   equal to `APP_SETTINGS_DEFAULTS.defaultStorySettings`, the cap at 3,
   and both palettes at `DEFAULT_SUGGESTION_CATEGORIES`.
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
   lines for a default story settings `set` naming `embeddingBackend`,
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
   new kind, in a table beside `CASES` that runs through the same check,
   and passes; its barrel check passes with this slice's exports and no
   new name in `EXCLUDED`.

**The Composer controls:**

10. `components/story-settings/composer-controls.stories.tsx` (new),
    plays: with `new-stories`, the modes switch and wrap POV are enabled and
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
    stored values yields no op; cadence 7 over nothing stored sets
    `classifierCadence` alone; the code default over a stored 7 removes
    it alone; with 7 stored, an edit to the protected buffer alone yields
    an op that doesn't name `classifierCadence`; one budget changed sets
    the whole `retrievalBudgets`.
14. With nothing stored the Composer draft reads first person, modes on,
    suggestions on and a count of 3; wrap POV `third` over
    nothing stored sets `composerWrapPov`, and `first` over a stored
    `third` removes it.
15. The summary state, on literal numbers: total only with the window
    unknown or the narrative profile unresolved; total of the window at
    3000 of 8192; the warning at 9000 of 8192; nothing for a null
    total.

**The Memory and Composer tabs:**

16. A vitest on App Settings' session with the real commit against
    `createTestDb` (for example
    `components/app-settings/story-defaults-session.test.tsx`), the
    sections and the card stubbed as `providers-panel.test.tsx` stubs
    its cards, since the unit project can't load their chrome: a cadence
    edit on the Memory panel commits one `commitAppSettingsOps` call
    whose op sets `classifierCadence`; after it the tab is clean and a
    leave queued behind the Save proceeds; a cadence and a cap edit
    commit two ops in one call, the bar listing the cadence first;
    Discard restores the stored values; after a Save that landed with a
    failed re-read, a second Save of another knob leaves the first one's
    value in the row; with nothing edited, a cadence
    changed in the row and rehydrated leaves the tab clean and shows the
    new value; a `setEmbedderDefaults` call while the tab is dirty leaves
    the draft and its dirty fields unchanged; with the tab dirty, the
    card's `Manage` raises the guard and Cancel keeps Memory; a Save with
    two test sections on one tab returning `patch-default-story-settings`
    ops that set one key is `rejected` in dev by `mergeAppSettingsOps`
    with nothing written, and two with disjoint keys commit.
17. `components/app-settings/story-defaults-memory-panel.stories.tsx`,
    plays: the new-stories line, then the five sections in order,
    Keyword retrieval among them, then the card, then App-wide limits with its helper and caption; the
    piggyback toggle enabled, and no status block, record or
    `Run classifier now`; the summary with the window unknown, fitting
    and exceeded, Save enabled under the warning, and absent with a
    budget blank; the cap stepper stops at 0 and 20.
18. `components/app-settings/story-defaults-composer-panel.stories.tsx`,
    plays: the controls with first person shown from an empty store; an
    edit on Adventure survives a switch to Creative and back; an emptied
    Adventure list shows the not-configured copy with Save enabled; a
    duplicate label makes the tab invalid with a reason naming the
    mode; with suggestions off the editor stays live; `Reset to bundled defaults`, after its confirm, restores the
    Adventure list and leaves a Creative edit in place; a delete asks
    first, with the defaults' own body; with both modes dirty the bar
    names each.

**The registry:**

19. `components/app-settings/tabs.test.ts`: ten rail tabs; `composer` in
    STORY DEFAULTS after `memory`; Providers, Profiles, Memory and
    Composer form tabs and the rest instant; no `translation`.
    `components/app-settings/tab-panels.test.tsx`: Memory's body
    `StoryDefaultsMemoryPanel` and Composer's
    `StoryDefaultsComposerPanel`, and Memory's `Manage` still routed
    through `requestTab`. `settings-links.test.ts` reads `tab=composer`
    as the Composer tab.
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
    adventure pass. If
    [Slice 7c.1](./01-story-settings-per-tab-saves.md) has landed,
    `components/app-settings/save-session.test.tsx` keeps the snapshot
    shape it left.

**What Milestone 7 left:**

23. The branch's diff keeps every registry entry but `memory`'s kind,
    with a secondary line on Appearance and Language alone
    (`tabs.test.ts`' case for it passes unedited); every row of `CASES`
    in the rehydrate test; and every export of
    `lib/actions/settings/index.ts`. It edits no line of
    `lib/actions/settings/reset.ts`.

**Gates:**

24. `grep -rn "carries just activePackId" lib` prints nothing (the
    stale comment); `grep -n "ComposerControls" docs/ui/component-inventory.md`
    prints its shipped row; the canon edits under Scope: in are in the
    diff (review check).
25. `pnpm typecheck` with `tsc -p electron/tsconfig.json`, `pnpm lint`,
    `pnpm format:check`, `pnpm compiler:check`, `pnpm test:run`,
    `pnpm test:e2e` and `pnpm lint:docs` pass on the branch's tip.

**Added at planning:**

26. `lib/pipeline/definitions/close-agent/lore.test.ts`: a close at a cap
    of 0 with no lore row and no other start sends no step and reports
    `noToolCalls: false`; one whose model answers in plain text reports
    `true`. Removing the clear turns the first red (mutation check).
    `driver.test.ts`' case with no slot filled passes unedited.
27. `components/story-settings/use-held-edits.ts` keeps its exports, and
    the tests and stories of the four panels that import it pass
    unedited.

## Tests

- **Unit (vitest, `--project unit`).** The three operations against
  `createTestDb` and the real commit: the allow-list, both parse
  failures, the unknown key, the in-SQL key-scoped writes with their
  interleaved cases, the empty palette through `buildStorySettings`,
  the cap's bounds and read-back, and the reset. The draft helpers and
  the summary state on literal values. The session test through App
  Settings' session. Mutation checks: the allow-list check, the JS
  parse, the key-scoped write (criterion 2), the mode-scoped write
  (criterion 4), the op built from the whole draft instead of its
  changed keys, which must turn criterion 13's protected-buffer case red
  and criterion 16's second Save with it, and
  the draft seeded at mount, which must turn criterion 16's rehydrate
  case red.
- **Typecheck.** `patch-keys.typecheck.ts` and
  `story-defaults-keys.typecheck.ts` under `pnpm typecheck`.
- **Storybook.** `ComposerControls`, both panels at desktop and
  `phone390`, and Authoring aids' existing stories unchanged. The
  panels' harnesses commit into `appSettingsStore`, as
  `profiles-panel.stories.tsx` does (`restoreWith`, `:1040-1046`), so a
  Save play sees the refreshed values at once. Plays run in the
  `storybook` project under `pnpm test:run`, several times slower on CI.
- **E2E (desktop).** `app-settings-story-defaults.spec.ts` only, on the
  wizard's existing adventure flow (`e2e/flows/create-story.ts`), its
  locators beside `memoryTab` in `e2e/locators/settings.ts`: roles and
  names through i18n, a `testID` only to scope a section or a mode's
  tab. The emptied palette stays a unit test.
- **Device.** On the slot AVD, never blocking: both tabs' pushed screens
  with the bar above the keyboard, and the mode tabs at phone width.

## Open questions

None open. Planning settled each question this doc carried
(2027-01-01); the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

One pull request.

### Developer decisions

- **A close that sent no step says nothing of the model (D1).** This
  slice's stepper makes a cap of 0 reachable, and the Review then blamed
  the model for a request that never went out
  ([The close's no-tool note](#the-closes-no-tool-note)).
- **The default palettes don't dim with the default suggestions switch
  off (D2).** They still seed a story that turns suggestions on later,
  and canon names no gate.
- **The Creates line keeps its plural at a cap of 1 (D3).** The line
  (`lib/prompts/bundled/close-lore.ts`) has one wording for every cap
  above 0, and only the model reads it.
- **The links that exist for the embedder land on its card
  (2027-01-02).** The story list's banner, the wizard's embedder gate and
  its failed Finish opened the Memory tab, whose only content used to be
  that card. The five knob sections put it 1,700 to 2,400 px down
  the tab, so those links now open
  `/settings?tab=memory&highlight=embedder` (`settingsEmbedderHref`,
  `components/app-settings/settings-links.ts`): the card's head scrolls
  into view and focus moves to it, as a Providers or Profiles link lands
  (`components/app-settings/use-embedder-landing.ts`). The reading order
  stays canon's, and a plain `tab=memory` link still means the tab. A
  double click lands too: its second press arrives while App Settings
  renders, so on web the landing hears input only from its first scroll
  on. It has an E2E spec of its own, `app-settings-embedder-link.spec.ts`.

### The brief's other open question

- **With no known window the budgets' line is 7c.8's own total
  (`memory.headroom.total`),** so one place has one number format. Over
  the window it takes 7c.8's tag and sentence, with no `Set window`
  link, since canon puts none here.

### What differs from the brief

- **`ComposerPrefs` and `COMPOSER_PREFS_KEYS` live in
  `composer-prefs.ts`,** where the brief had them in
  `composer-controls.tsx`. The draft helpers need the keys at run time,
  and the unit project can't load the controls' chrome.
- **A section's `getDraftSnapshot` returns its held edits,** where the
  brief had its whole draft. A stored value that moves while a Save is
  out would otherwise make the whole draft read as edited.
- **An operation is built from the draft and the stored values that
  draft sits on,** not from the store read again. A store that moved
  since the last render would otherwise make unedited keys read as
  changed.
- **A change keeps only what differs from the draft its section
  rendered,** so two controls pressed before a redraw both hold.
  Compared with the newest draft, the second would put the first one
  back. Authoring aids does the same through the lifted controls.
- **`AppSettingsTabId` and `APP_SETTINGS_TAB_IDS` are gone.** Without
  `composer`'s special case both equal the rail's own.
- **The mode tabs are `DetailTabs`, and the section's `⋯` is
  `OverflowMenu`,** where the brief named bare `Tabs`. Canon gives two
  tabs on phone a `Select` segment
  ([Tab-strip overflow rule](../../../../ui/patterns/tabs.md#tab-strip-overflow-rule)),
  and the sibling tabs' menu is a Sheet there.

### For later slices

- **A setting added to Story Defaults** joins `DefaultStorySettingsKey`
  and `DEFAULT_STORY_SETTINGS_KEYS`
  (`lib/actions/settings/story-defaults.ts`). A Memory knob or a Composer
  pref that doesn't fails `pnpm typecheck`
  (`story-defaults-keys.typecheck.ts`). `storyLanguage` is the next one
  (M8.1).
- **`calendar` stands in the App Settings tests for a tab no link
  opens.** The slice that builds the tab (M8.3) picks another id there.
- **[Slice 7c.2](./02-generation-tab-lead.md)** hands its `mode` to
  `ComposerControls` unchanged and imports `ComposerModeProblem` from
  `composer-controls.tsx` (criterion 22).
