# Slice 7c.2 — The Generation tab and the lead

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** [Slice 7c.1](./01-story-settings-per-tab-saves.md),
  whose per-tab session and tab hook (`activeTab`, the guarded
  `requestTab(id, slot?)` and the plain `selectTab(id, slot?)`) this
  slice builds on; it calls neither entry itself
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** none.
- **Contracts:** provides
  [C2](../milestone.md#c2--the-definition-save-and-the-lead) whole.
  Consumes [C1](../milestone.md#c1--story-settings-saves-per-tab).
  Follows [C4](../milestone.md#c4--what-story-defaults-writes) (the
  `ComposerControls` pair with 7c.9),
  [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon).
- **Gated by C9:** cleared. R2, R3 and R6.7 landed in canon
  (2026-12-04), R6.7 amended: the story-content warn-box shows before
  the first turn too
  ([milestone Open questions](../milestone.md#open-questions)).
- **Shares files, unordered (C8).** Different lines in each; the second
  to land rebases and keeps the other's (criteria 47 to 51):
  - `components/story-settings/authoring-aids-panel.tsx`, with
    [Slice 7c.9](./09-story-defaults.md), which lifts the four Composer
    controls into `ComposerControls`
    (`components/story-settings/composer-controls.tsx`).
  - `app/story-settings/[storyId].tsx`, with
    [Slice 7c.3](./03-classifier-panel-piggyback.md) and
    [Slice 7c.8](./08-memory-headroom.md) (the Memory branch; 7c.8 also
    reads the stored definition this slice re-types in the panel data).
  - `components/compounds/app-actions-menu.tsx`,
    `app-actions-menu.test.tsx` and `app-actions-menu-pure.stories.tsx`,
    with Milestone 7b's
    [Slice 7b.4](../../07b-diagnostics-hub-probe/slices/04-hub-shell-calls-logs.md),
    which edits the menu's hub push (`app-actions-menu.tsx:106`) while
    this slice edits the group built at `:96-102`.
  - `app/_layout.tsx`, one mount, with
    [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md).
  - One prop line in each in-story route's `AppActionsMenu` (C8, the
    in-story routes): the reader
    (`app/reader-composer/[branchId].tsx:2162`), World
    (`app/world/[branchId].tsx:603`), Plot
    (`app/plot/[branchId].tsx:443`) and the Chapter Timeline
    (`app/chapter-timeline/[branchId].tsx:146`), where
    [Slice 7c.7](./07-regenerate-summary.md) edits the confirm's hook,
    the chapter cards' wiring and the confirm's render (`:95-115`,
    `:179-197`, `:218-230`): the pair 7c.2 ┄ 7c.7.
  - Barrels and locale files: `lib/db/index.ts`, `lib/stores/index.ts`,
    `lib/world/index.ts`, `locales/en/story-settings.json`,
    `locales/en/common.json` and `locales/en/world.json` gain entries;
    nothing is renamed.
- **Edits files App Settings runs on:** the shared session core and its
  snapshot (`components/settings/`), for the confirm note and the typed
  refusal. App Settings' session tests hold them (criterion 52).
- **Size:** about 19 tasks. The definition builder 1; the lead and
  leadless-branch reads with `startsNeedingLead` 1; the action's
  definition write, states, read-back and open-story patch 1; the lock,
  the check and the race tests 1; the session's definition channel,
  rank, confirm note and invalid error 1; the panel data's definition
  states with About 1; the lead query, its refresh and focus hooks and
  its loader provider 1; the definition draft helpers 1; the Generation
  panel's axes, content fields, warn-boxes and states 2; the lead field
  with `useLeadWrite` 1; the flagged fields, the confirm note and its
  count 1; Authoring aids on the draft mode 1; the route 1; the group
  builder, the connected menu and the five routes 1; the picker store,
  host and root mount 1; stories 1; E2E 1; canon, the inventory,
  mutation checks and gates 1. Two stacked PRs from
  the start (planning, 2027-01-01): the definition save and the Generation tab as
  the lower, and `Set lead character…` (the group builder, the
  connected menu, the five routes, the picker store and host, the root
  mount, their stories and E2E criteria 43 and 45) as the upper, which
  needs only the lead query and `useLeadWrite` from the lower.

## Goal

Story Settings' Generation tab edits the story's definition and the
current branch's lead. This slice delivers the definition write that
nothing in the app can make today (a key-by-key builder, a session
channel, the action's write under the lead's lock, a parsed read-back
and the open story's patch), the panel data's ok, missing and corrupt
definition states, the Generation panel's mode, narration, genre, tone
and setting with their two warn-boxes and flagged-field confirm, the
lead field writing at once (R2), the save's typed needs-a-lead refusal,
one lead query every reader shares, Authoring aids on the draft mode,
and `Set lead character…` in the Actions menu with its picker at the
app's root.

## Background

The Generation tab renders Authoring aids alone
(`app/story-settings/[storyId].tsx:279-287`), and a section contributes
settings and columns only (`components/story-settings/save-session.tsx:47`),
so `stories.definition` keeps whatever the wizard wrote. The lead is a
per-branch flag with two logged writers, `setBranchLead` and
`unsetBranchLead` (`lib/actions/stories/set-lead.ts:114-155`), each
serialized by `withBranchLeadLock` (`:56-61`); the unset has no caller
yet. The Actions menu builds `STORY TOOLS` only around a closable
chapter (`components/compounds/story-tools-group.ts:16`), and the close
modal's opener runs the focused screen's leave guard
(`lib/stores/ui/chapter-overlays.ts:130-134,150-153`). Rulings R2, R3
and R6.7 are in canon since its pass (2026-12-04); where canon and this
summary differ, canon wins.

## Required reading

- [milestone.md → C2](../milestone.md#c2--the-definition-save-and-the-lead),
  whole; [C1](../milestone.md#c1--story-settings-saves-per-tab) (what a
  section may assume, the run gate);
  [C4](../milestone.md#c4--what-story-defaults-writes) (the Composer
  controls bullet); [C8](../milestone.md#c8--shared-files) (the Actions
  menu, `app/_layout.tsx` and inside-the-milestone bullets);
  [C9](../milestone.md#c9--canon)
- [milestone.md → Open questions](../milestone.md#open-questions): R2,
  R3, R6.7 and "Unaudited"
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "A story's definition can be edited", "The lead is set from Story
  Settings" and "`Set lead character…` is in the Actions menu"
- [story-settings.md → Generation tab](../../../../ui/screens/story-settings/story-settings.md#generation-tab--definitional-fields--authoring-aids),
  whole: [Orthogonal axes](../../../../ui/screens/story-settings/story-settings.md#orthogonal-axes),
  [Story content](../../../../ui/screens/story-settings/story-settings.md#story-content)
  and [Modal-flagged fields](../../../../ui/screens/story-settings/story-settings.md#modal-flagged-fields)
- [story-settings.md → Definitional-change confirmations](../../../../ui/screens/story-settings/story-settings.md#definitional-change-confirmations),
  whole: [Flagged fields](../../../../ui/screens/story-settings/story-settings.md#flagged-fields),
  [Confirmation copy](../../../../ui/screens/story-settings/story-settings.md#confirmation-copy),
  [Tab-level warn-box vs save-time modal](../../../../ui/screens/story-settings/story-settings.md#tab-level-warn-box-vs-save-time-modal)
  and [When the story is empty](../../../../ui/screens/story-settings/story-settings.md#when-the-story-is-empty);
  [Save session](../../../../ui/screens/story-settings/story-settings.md#save-session);
  and the wireframe's Generation panel
  (`docs/ui/screens/story-settings/story-settings.html`, the
  `data-panel="generation"` block)
- [data-model.md → The lead](../../../../data-model.md#the-lead),
  [Story settings shape](../../../../data-model.md#story-settings-shape)
  and [Entry mutability & rollback](../../../../data-model.md#entry-mutability--rollback)
  (its "One redo stack per branch" paragraph)
- [principles.md → Mode, lead, and narration](../../../../ui/principles.md#mode-lead-and-narration--three-orthogonal-concepts),
  [Story-shaping content](../../../../ui/principles.md#story-shaping-content--genre-tone-setting),
  [Composer mode](../../../../ui/principles.md#composer-mode--send-time-transform-narration-aware)
  (a branch without the lead it needs) and
  [Edit restrictions during in-flight generation](../../../../ui/principles.md#edit-restrictions-during-in-flight-generation)
- [actions-menu.md → Curated core](../../../../ui/patterns/actions-menu.md#curated-core),
  [Behavior](../../../../ui/patterns/actions-menu.md#behavior) and
  [Gating](../../../../ui/patterns/actions-menu.md#gating)
- [overlays.md → Primitive split](../../../../ui/patterns/overlays.md#primitive-split)
  (the picker's Dialog on desktop and Sheet on phone), and
  [searchable-overlay-list.md → Shape 2](../../../../ui/patterns/searchable-overlay-list.md#shape-2--dialog-wrapping-a-combobox-and-listbox)
  and [Per-tier dispatch](../../../../ui/patterns/searchable-overlay-list.md#per-tier-dispatch)
  (canon calls the picker a searchable command)
- [save-sessions.md → Session semantics](../../../../ui/patterns/save-sessions.md#session-semantics),
  [Invalid draft](../../../../ui/patterns/save-sessions.md#invalid-draft)
  and [Navigate-away guard](../../../../ui/patterns/save-sessions.md#navigate-away-guard--global-intercept)
- Slice 7.4's
  [Implementation notes](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#implementation-notes)
  (what the shared session core holds, and where this slice's channel,
  rank and note go)
- [code-conventions.md → State placement](../../../../code-conventions.md#state-placement),
  [Action layer](../../../../code-conventions.md#action-layer),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline)
  and [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Fixture and seed contract](../../../../testing.md#fixture--seed-contract),
  [Mock LLM](../../../../testing.md#mock-llm) and
  [Selector strategy](../../../../testing.md#selector-strategy)
- Lessons:
  [save-session harness → How to apply](../../../lessons-learned/save-session-harness-sync-refresh.md#how-to-apply)
  (the Generation panel's stories),
  [rn-primitives Portal context → How to apply](../../../lessons-learned/rn-primitives-portal-context.md#how-to-apply)
  (the picker resolves its reads above its overlay),
  [portaled overlay outlives focus → How to apply](../../../lessons-learned/portaled-overlay-outlives-screen-focus.md#how-to-apply)
  (the picker is deliberately app-global),
  [A control that disables under focus drops focus on web](../../../lessons-learned/rnweb-disabled-under-focus-blurs.md#a-control-that-disables-under-focus-drops-focus-on-web)
  (the lead field while a write is pending, the picker's rows under the
  gate) and
  [SQLite JSON subtype → How to apply](../../../lessons-learned/sqlite-json-subtype-lost-across-subquery.md#how-to-apply)
  (each definition value binds through `json(?)`)

## Scope: in

### The definition write (C2)

- **The builder.** `setDefinitionKeysOps(storyId, values, nowMs): SqlOp[]`
  and `assertKnownDefinitionKeys(keys)` in a new
  `lib/db/stories/definition-ops.ts`, exported from `lib/db`. They
  mirror `setSettingsKeysOps` and `assertKnownSettingsKeys`
  (`lib/db/stories/settings-ops.ts:85-137`): one
  `UPDATE stories SET definition = json_set(definition, '$.<key>', json(?), …), updated_at = ? WHERE id = ?`,
  each key checked against `storyDefinitionSchema.shape`
  (`lib/db/stories/story-config-schema.ts:41-49`) with `Object.hasOwn`,
  an `undefined` value refused by name, an empty patch giving no op.
  Each value is bound as `JSON.stringify(value)`, so `genre` and `tone`
  are replaced whole. Over a null column `json_set` returns null and
  the update writes nothing: the builder's doc says so, and the action
  checks the column first (below).
- **The patch type.** `StorySettingsSessionPatch`
  (`lib/actions/stories/update-story-settings.ts:51-54`) gains
  `definition?: Partial<StoryDefinition>`.
- **The embedder's keys are refused.** A settings patch that sets
  `embeddingBackend`, `embedding_model_id`, `embedding_provider_id`,
  `effectiveDim` or any `embedding_swap_*` key throws before any write,
  beside `assertKnownSettingsKeys` (`:65`), in `updateStorySettings` too,
  which goes through the same function. All pass the schema today and no
  section sends them; a section that did would write past the checks the
  embedder's own writers hold, that a provider is still stored among
  them. `embedding_upgrade_declined` stays writable: the upgrade prompt
  writes it through `updateStorySettings`
  (`lib/actions/stories/embedding-upgrade.ts:17`).
- **The action.** `saveStorySettingsSession` (`:108-135`), for a patch
  whose `definition` has a defined key:
  1. Drops `undefined` values and runs `assertKnownDefinitionKeys` on
     the rest before any read, so an unknown key throws with nothing
     written, as `savedKeys` does (`:56-67`).
  2. Reads `status` and `current_branch_id` in one select, beside the
     column patch's draft check (`:114-122`). A draft story is
     `{ status: 'rejected', reason: 'draft story' }`; a story with no
     current branch throws.
  3. Takes `withBranchLeadLock(currentBranchId, …)` (exported from
     `set-lead.ts:56-61`), and inside it reads the stored definition,
     parses it with `storyDefinitionSchema`, and returns
     `{ status: 'rejected', reason: 'definition unreadable' }` for a
     null column or one that fails the parse, writing nothing, not even
     the same save's settings and columns.
  4. Computes the merged definition there:
     `storyDefinitionSchema.parse({ ...stored, ...changed })`. A merged
     value the schema refuses throws before any write (a section bug,
     never user input).
  5. Runs the needs-a-lead check (next section), then the existing gate
     check (`update-story-settings.ts:124`), then hands the write to
     `trackUserWrite` in that same tick, as today (`:127-134`), so a run
     reserved right after waits for it before its pre-flight. The write
     takes its turn behind an earlier save of the story, and
     is `commitSession`'s one `runInTransaction` (`:145`), holding the
     settings ops, the column ops and `setDefinitionKeysOps(…)` for the
     changed keys. Nothing awaits between the gate check and the
     tracking. The lock is held until `commitSession` settles, its read-back
     included.
- **Without a definition** the action is today's: no lead lock, no
  definition read, no change to its order.
- **The read-back.** After the write the action re-reads the stories and
  takes the row from the store, `definition` with it. When that read
  fails it reads the row itself (`readStoredSettings`, `:69-75`), which
  then selects `definition` too, and hands it to the story's row beside
  the settings; when no read works, the row takes the merged definition,
  never the patch. So `definition` joins `SavedStoryColumns`
  (`lib/stores/stories/stories.ts`). The settings parse and its corrupt
  path stay as they are (`:162-170`), except that the open story still
  takes the saved definition when the settings don't parse: it parsed on
  its own, and the next turn would run on the old one otherwise. When the save carried a definition, the
  read-back definition is parsed with `storyDefinitionSchema`; a failure
  throws with no copy of its own, since the
  merged value was parsed before the write and this can't be reached
  from the app.
- **The open story.** When the open story is this one
  (`publishToOpenStory`, `:81-85`), its patch carries the parsed
  `definition` beside `settings`, only when the save wrote a definition.
  Both are published in the tick their row is read, as the settings are
  today: a wait between the two would put them over a newer writer's.
  A save whose re-read failed hands both over too, as it hands the
  settings today (`publishUnread`, `:87-92`). A run reads
  `open.definition` (`lib/pipeline/definitions/generation-context.ts:388`),
  so the next turn uses the saved one with no reload.
- **A load the save lands in.** `loadAndPublish`
  (`lib/actions/stories/operational.ts`) keeps settings the open story
  was handed while it read, and publishes the definition it read. It
  keeps the definition by the same rule, or a load overlapping a save
  puts the old mode or genre back. A branch switch already keeps both
  (`fillAndPublish`, `switch-branch.ts`).
- **The rejection union** (`update-story-settings.ts:46-48`) becomes
  `'generation in flight' | 'draft story' | 'needs lead' | 'definition unreadable'`.

### The save's needs-a-lead check (C2, R2)

- **The rule.** `startsNeedingLead(before, after): boolean` in
  `lib/world/lead.ts`, exported from `lib/world`, both arguments
  `Pick<StoryDefinition, 'mode' | 'narration'>`: true when `after` needs
  a lead and `before` doesn't, by `needsLead` (`:19-24`). The action and
  the section share it.
- **In the action**, inside the lock and after the definition read: when
  `startsNeedingLead(stored, merged)`, it reads
  `readBranchLead(currentBranchId, ctx.db)`
  (`lib/db/entities/branch-lead.ts:12-26`; none or two flags read as
  none) and returns `{ status: 'rejected', reason: 'needs lead' }` when
  there is none, writing nothing. A story that already needs a lead is
  never refused by this rule: its Memory save carries no definition and
  takes no lock, and its genre edit or its narration change from first
  to second leaves `startsNeedingLead` false (R3 accepts that state).
- **Why the lock.** The unset reads the stored definition and writes in
  a transaction of its own (`set-lead.ts:141-153`). Unset first: it
  clears the lead under the lock, and the save then reads no lead and
  refuses. Save first: it holds the lock through its transaction, and
  the unset then reads the new definition and refuses as `needs-lead`
  (`:144-146`). Inside it the save takes its turn among the story's
  saves (`storySettings:<storyId>`), and nothing holding that turn takes
  another lock, so the lead lock's order rule (`:52-55`) holds.
- **In the section.** The definition section publishes an invalid
  reason, the lead-required copy, when
  `startsNeedingLead(storedDefinition, draft)` and the lead query (below)
  has read the current branch and found no lead. While that read is
  pending or failed it publishes none, so Save stays enabled and the
  action is the backstop. A draft that returns to the stored mode and
  narration is clean, so its reason is ignored
  (`components/settings/save-session-snapshot.ts:81-83`).
- **A refused save is never silent: the route toasts it.** The bar and
  the leave dialog render only published section reasons, the dialog a
  stale screen's too
  (`save-session-chrome.tsx:17-24,38-48,62-71`), and every caller drops
  the save's outcome (`:49`; `save-session-core.tsx:584,605`). So when the
  section published nothing (its read pending or failed) and the
  action refuses, only a toast can say why. The mapping lives in
  `components/story-settings/save-rejection.ts`:
  `saveRejectionError(reason, client: QueryClient): Error`. For
  `'needs lead'` it shows an error toast with the lead-required copy,
  invalidates every branch's lead query (`refreshBranchLead(client)`),
  and returns a `StorySettingsInvalidSaveError`; for every other reason it returns
  `new Error(reason)`, which keeps the generic failed toast
  (`[storyId].tsx:85-101`), `'definition unreadable'` included. The
  route's `onCommit` (`:75-83`) throws what it returns. The toast shows
  on every `'needs lead'` refusal, not only when the section published
  nothing: the route can't see the session's snapshot, and the refusal
  is rare, since a section whose read has landed refuses Save first.
  When the re-read lands and finds no lead, the bar shows the section's
  reason too. Pinning the error's reason on the section instead was
  rejected: a section whose next read finds a lead publishes nothing
  new, so a pinned reason would hold Save disabled with nothing to
  clear it.

### The session (C2)

Story Settings' session is the shared core
(`components/settings/save-session-core.tsx`, `save-session-snapshot.ts`)
behind a wrapper that holds its contribution and its merge
(`components/story-settings/save-session.tsx`), as 7c.1 leaves them:

- **The definition channel** is the wrapper's, since the core never
  reads a contribution. Its `SectionRegistration` (`:119-169`) gains
  `getDefinitionPatch?: () => Partial<StoryDefinition>`, under
  `getColumnPatch`'s contract: top-level keys, each value replaced
  whole, only the changed keys diffed against the section's own
  baseline, side-effect free (it is read twice). `SectionDraft` (`:47`)
  and the contribution the hook builds (`:175-184`) carry it, and
  `mergeSectionDrafts` (`:50-67`) merges it with a third
  `reportKeyCollision` owner map (`:25-45`), its result gaining
  `definition` when a key is set.
- **Order within a tab** is the core's: `railOrdered`
  (`save-session-snapshot.ts:60-70`) sorts by tab, then a section's
  `rank` (absent reads as 0), then id, for the bar and the merge alike.
  Story Settings' wrapper `SectionRegistration` gains `rank?: number`
  and passes it through. The definition section ranks `-1`, so its
  dirty fields and flagged fields come before Authoring aids', whose id
  sorts first today.
- **The confirm's extra line** goes in the core, beside `flaggedFields`.
  Both `SectionRegistration`s and `SectionDirtyState` gain
  `confirmNote?: string`, compared in `upsertSection`
  (`save-session-snapshot.ts:96-115`) and in the publish effect's
  dependencies (`save-session-core.tsx:708-722`); `SaveSessionSnapshot`
  gains `confirmNotes: readonly string[]`, the dirty sections' notes in
  the same order. `DefinitionalChangeDialog`
  (`components/story-settings/definitional-change-dialog.tsx:25-78`)
  gains `notes?: readonly string[]`, rendered after the bullets inside
  the description, and `StorySettingsConfirmDialog`
  (`save-session-chrome.tsx:79-90`) passes `snapshot.confirmNotes`.
- **The invalid error.** `StorySettingsInvalidSaveError(message)`,
  exported from the wrapper and recognised by its `classifyCommitError`
  (`save-session.tsx:69-73`). The core already turns one kind of commit
  error into `invalid`, with no `onSaveFailed`, no reset and a waiting
  leave still queued: `stale-reference`
  (`save-session-core.tsx:430-460`), which App Settings uses. It returns
  the reason the sections publish, or none, and logs
  `action_layer.story_settings_save_blocked` with its cause. This refusal
  is a kind of its own, `refused`, that takes the same path and logs
  `refused` as the cause. The core never reads the error: nothing on
  either settings surface reads the outcome's reason, and the toast below
  carries the copy. Any other throw is unchanged.

### Definition states (C2)

- `components/story-settings/panel-data.ts` exports
  `StoryDefinitionState`:
  `{ status: 'ok'; definition: StoryDefinition } | { status: 'missing' } | { status: 'corrupt'; mode: StoryMode | null }`.
  The `ready` arm's `definition` (`:35,65`) becomes that state: null is
  `missing`, a value failing `storyDefinitionSchema.safeParse` is
  `corrupt`, whose `mode` is the stored `mode` when `isStoryMode`
  accepts it, else null (Authoring aids gates on it, below). The
  comment at `:27-31` says so. Slice 7c.8's headroom
  line reads this state for the stored definition and parses nothing
  itself (criterion 48). 7c.1 doesn't edit this file.
- `AboutPanel` keeps its `definition: StoryDefinition | null` prop; the
  route passes the `ok` arm's value, else null (its accent fallback,
  `about-panel.tsx:91-92`).
- The Generation panel renders each state (below). `missing` and
  `corrupt` mount no definition section, so no definition patch can be
  built over them; the action's refusal is the backstop.

### The lead query (C2)

- **`hooks/use-branch-lead.ts`** exports:
  - `useBranchLead(branchId: string | null): BranchLeadRead`, where
    `BranchLeadRead` is
    `{ branchId: string | null; retry: () => void }` with either
    `{ status: 'ready'; lead: Entity | null; characters: readonly Entity[] }`
    or `{ status: 'pending' | 'failed'; lead: undefined; characters: readonly [] }`.
    `characters` is every `character` row of the branch, any status;
    `lead` is the one flagged among them, null with none or two, and
    undefined while nobody has read it. A null branch reads nothing and
    stays pending.
  - The query key is
    `['branch-lead', branchId, settleCount, loadedSignature]`.
    `settleCount` is the generation store's
    (`lib/stores/generation/generation.ts:282,306,368`), as
    `useEntryIndex` keys on it (`hooks/use-entry-index.ts:94-111`): it
    rises when a run ends or aborts, so a pass that creates the branch's
    first character refreshes it, and when a reversal ends, which
    covers the reader's undo and redo of a lead write
    (`lib/actions/story-entries/undo.ts:154,276`).
    `loadedSignature` is a string built from the entities store's rows
    when this branch is the loaded one (each character's id, name,
    status and flag), and empty otherwise: it covers World's add,
    delete and `Set as lead`, and the peek's, which settle nothing.
  - A re-read under a new key keeps showing the branch's last read
    (`keepPreviousData`, tagged by branch, so another branch's read
    never shows).
  - `branchLeadQueryKey(branchId?: string)`: `['branch-lead', branchId]`,
    or `['branch-lead']` for every branch, for invalidation.
  - `refreshBranchLead(client: QueryClient, branchId?: string): Promise<void>`,
    the invalidation every writer calls.
  - `useRefetchBranchLeadOnFocus(branchId: string | null): void`, which
    invalidates the branch's key on the screen's `focus` event,
    subscribing through `NavigationContext` as `useIsRouteFocused` does
    (`hooks/use-is-route-focused.ts:13-29`), so it is a no-op outside a
    navigator. The app's query client refetches nothing on its own
    (`lib/cache/query-client.ts:11-12`).
  - `BranchLeadReadProvider`, a context that swaps the two database
    reads for stories, as `EntryIndexReadProvider` does
    (`hooks/use-entry-index.ts:44-63`).
- **The reads**, in `lib/db/entities/branch-lead.ts` beside
  `readBranchLead`, exported from `lib/db`:
  `readBranchCharacters(branchId, db): Promise<Entity[]>` and
  `countLeadlessBranches(storyId, exceptBranchId, db): Promise<number>`,
  which counts the story's other branches whose flagged character count
  is not exactly one.
- **Who refreshes.** The lead field and the picker after each write,
  refused or not (through `useLeadWrite`, below); the route's refusal
  path; the connected Actions menu and the Generation panel each call
  `useRefetchBranchLeadOnFocus` for their branch.

### The Generation panel

- **`GenerationPanel`** in `components/story-settings/generation-panel.tsx`,
  props `storyId`, `branchId` (the row's `currentBranchId`, nullable),
  `settings`, `definition: StoryDefinitionState`, `storyStatus`,
  `hasTurns`, `disabled`, `disabledReason`. It replaces the bare
  `AuthoringAidsPanel` in the route's Generation branch and renders, in
  order: the flagged-fields warn-box, Orthogonal axes (mode, the lead
  field, narration), Story content (its warn-box, genre, tone,
  setting), then `AuthoringAidsPanel`.
- **The definition section** registers
  `{ id: 'definition', tab: 'generation', rank: -1 }` with its dirty
  fields (mode, narration, genre, tone, setting), its flagged fields,
  its invalid reason, its confirm note and `getDefinitionPatch`. Pure
  helpers in `components/story-settings/definition-draft.ts`:
  `toDefinitionDraft`, `definitionDirtyFields`,
  `definitionPatch(edits)`, and `leadSaveRefusal`, which
  returns whether the draft's save would be refused for want of a lead
  from the stored definition, the draft and the lead read. The section
  holds only what was edited, through `useHeldEdits`
  (`components/story-settings/use-held-edits.ts`), as the settings
  sections do: a field with no edit follows the store, and an edit made
  while a save is out stays one. Labels and prose are trimmed on save, as
  the wizard trims them, so an edit of outer spaces alone reads clean.
- **Mode and narration** are `Select` segments: `Adventure | Creative`,
  `1st | 2nd | 3rd`, each cell with the wizard's line for that value
  under its label.
- **Genre and tone** each render a preset picker, a label input and the
  prose textarea; the picker is `PresetBrowser`
  (`components/wizard/preset-browser.tsx:17-22,43`), moved to
  `components/compounds/` and given `disabled` with its reason, over
  `GENRE_PRESETS` and `TONE_PRESETS`. A pick writes
  `presetValue(preset)` (`lib/wizard/presets.ts:20-22`) into the draft.
  The label and the preset button share one line at every width.
  **Setting** is prose only. No AI assist.
- **A pick asks before it replaces typed, unsaved text.** The wizard's
  `Replace genre with "…"?` confirm comes up when the field differs from
  what is stored, isn't blank and isn't a preset's own text: Discard
  brings back the stored text, never what was typed since. Over saved
  text, or from one preset to the next, a pick asks nothing.
- **Nothing on the tab outlives it.** The route hands `GenerationPanel`
  an `active` (the tab shown and the screen focused, as `advancedShown`
  is). When it turns false, Authoring aids' two confirms, the replace
  confirm, the lead field's list and the preset lists close: a link to
  another tab leaves them up otherwise, and a pick there would write the
  lead, or edit a hidden tab.
- **The warn-boxes (R6.7).** The flagged-fields box at the tab's top
  shows once the story has a turn, by the route's `storyHasTurns` read,
  which fails closed (`[storyId].tsx:102-126`), and says a save that
  changes mode, narration or wrap POV asks first. The story-content box
  above Story content shows on every story but a draft, first turn or
  not and during a run, with canon's copy (edits propagate from the next
  turn and replace the text; undo doesn't reach story settings).
- **States.** `missing` and `corrupt` render a line saying the
  definition is missing or can't be read in place of the axes' mode and
  narration and the content fields; the lead field and Authoring aids
  still render. On a draft story the definition fields render disabled
  under a line of the tab's own, since About's speaks of the library
  status.
- **The run gate.** Every field, the lead field included, disables
  with the gate's reason while a run is in flight (C1).

### The lead field (C2, R2)

- **`LeadField`** in `components/story-settings/lead-field.tsx`, between
  mode and narration, on `useBranchLead(branchId)`. Its picker is
  `EntityPicker` (`components/compounds/entity-picker.tsx:20-39`) over
  the branch's active characters plus the current lead whatever its
  status, which shows with its status tag; staged and retired
  characters that aren't the lead aren't listed.
- **Write-through.** Picking a character calls `setBranchLead`; picking
  `No lead` calls `unsetBranchLead`. Neither touches the session: no
  dirty field, no Save. A pick shows pending until the write settles.
- **`No lead`** is offered only when the definition state is `ok` and
  the stored definition doesn't need a lead, whatever the draft says,
  since the unset refuses otherwise (`set-lead.ts:144-146`). It is the
  first row of the picker's list, as World's placement picker lists its
  choices (`components/world/detail/placement-field.tsx`), and the last
  while a search is typed ([Implementation notes](#implementation-notes)).
  The field has no `×`.
- **`useLeadWrite(branchId)`** in `components/entity/use-lead-write.ts`,
  shared with the picker host:
  `{ pending: boolean; set: (entityId: string) => Promise<boolean>; unset: () => Promise<boolean> }`,
  each resolving to whether the write landed.
  It ignores a second press while one is in flight, toasts a refusal
  with `leadRejectionText` (`components/world/world-copy.ts:199-211`),
  logs and toasts a throw as the peek does
  (`components/reader/peek/use-set-lead.ts:14-17`), and calls
  `refreshBranchLead` after every outcome. `LEAD_REJECTION.needsLead`
  gets its own copy (`world:lead.needsLead`) in place of the generic
  failure (`world-copy.ts:205`).
- **The hint** says the lead is per branch, that a change applies at
  once, and that the reader's undo reverses it (R2).
- **The inline prompt.** Under the field, while the draft definition
  needs a lead and the read says the branch has none, a line says the
  story needs a lead on this branch. It shows whether or not the save
  would be refused; the bar's reason shows only when it would be.
- **Pending and failed reads.** The field renders disabled with a
  loading placeholder while pending, and a failed line with Retry
  (`BranchLeadRead.retry`) on failure.

### Flagged fields and the confirm

- `components/story-settings/flagged-fields.ts:6-11` gains `mode` and
  `narration`. `flaggedFieldsFor` takes the draft mode for the `mode`
  row, whose consequence names the role the draft gives the user
  (character in adventure, director in creative), per canon's copy;
  `narration`'s is canon's sentence.
- **The other-branches line.** When
  `startsNeedingLead(storedDefinition, draft)` holds, the section reads
  `countLeadlessBranches(storyId, branchId)` through
  `useLeadlessBranchCount` in
  `components/story-settings/use-leadless-branch-count.ts` (key
  `['leadless-branches', storyId, branchId, settleCount]`, enabled only
  then), and publishes
  `confirmNote` with the plural copy ("1 other branch has no lead…",
  "2 other branches have no lead…") when the count is at least one.
  None at zero, while pending, or when the rule doesn't hold. The
  confirm still fires only on a story with a turn.
- **Its refresh.** `useRefetchBranchLeadOnFocus` invalidates only
  `['branch-lead', branchId]`, and the query client keeps a cached
  count for 30 s with no staleness (`lib/cache/query-client.ts:11,16`),
  so a remount after a sibling branch was deleted or given a lead
  would reuse a wrong count. `useLeadlessBranchCount` therefore
  invalidates `['leadless-branches', storyId]` itself on the screen's
  `focus` event, subscribing through `NavigationContext` the same way.
  That event comes before the panel mounts, so the count also takes
  `staleTime: 0`, and a fresh mount reads again.

### Authoring aids reads the draft mode (C2, C4)

- `AuthoringAidsPanel`'s `definition: StoryDefinition | null` prop
  (`authoring-aids-panel.tsx:82-88`) becomes
  `mode: StoryMode | ComposerModeProblem`, where
  `ComposerModeProblem = 'missing' | 'unrecognized'`. The Generation
  panel passes the draft mode for `ok` and `'missing'` for `missing`.
  For `corrupt` it passes the stored mode the state carries when
  `isStoryMode` accepts it, and `'unrecognized'` only when it doesn't,
  so a definition broken elsewhere (a missing `genre`) gates the
  composer controls on its mode as today
  (`authoring-aids-panel.tsx:166-168`). The composer modes gate, wrap
  POV's inert rule and `Reset to mode defaults` (`:166-197`) read it,
  with their existing missing and unrecognised copies. The panel's
  `action_layer.unrecognized_story_mode` log (`:170-173`) names the raw
  mode, which the new prop doesn't carry: planning moves it beside the
  parse, or drops the raw value from it.
- **If 7c.9 has not landed,** this slice declares and exports
  `ComposerModeProblem` from `authoring-aids-panel.tsx`, and 7c.9 moves
  it to `composer-controls.tsx` when it lifts the controls, keeping
  this prop.
- **If 7c.9 has landed,** `AuthoringAidsPanel` already renders
  `ComposerControls`; this slice passes it the same `mode`, imports
  `ComposerModeProblem` from `composer-controls.tsx`, and keeps 7c.9's
  `value`, `onChange`, `disabled` and `disabledReason` wiring.
- **No re-seeding.** A draft mode switch leaves every Authoring aids
  value as it is, so that section stays clean; Wrap POV unlocks under
  an unsaved switch to adventure.

### The route (C1, C2)

In `app/story-settings/[storyId].tsx`, after 7c.1 (the lines cited are
today's; 7c.1 moves tab selection into its tab hook, and the plan maps
them):

- The Generation branch (`:279-287`) renders `GenerationPanel` with the
  row's `currentBranchId`, the panel data's definition state and story
  status, and `hasTurns`, which the route hands from
  `StorySettingsRoute` (`:102-126`) to `StorySettingsSurface`.
- `onCommit` throws `saveRejectionError(result.reason, client)` for a
  rejected result (above).
- The Actions menu (`:358-376`) gets `gateReason={disabledReason}` and
  `closeChapter={{ branchId: openBranchId, canClose }}` only for an
  open story, and `story` whenever `currentBranchId` is known, as today.
- The Generation panel calls `useRefetchBranchLeadOnFocus(currentBranchId)`
  (the connected menu calls it too), and `useLeadlessBranchCount`
  refreshes its own key on focus (above).

### `Set lead character…` (C2)

- **The builder.** `buildStoryToolsGroup`
  (`components/compounds/story-tools-group.ts:14-31`) takes
  `StoryToolsInput`:
  `{ branchId: string; gateReason: string | undefined; hasCharacter: boolean; openLeadPicker: (request: LeadPickerRequest) => void; close?: { branchId: string; canClose: boolean; openCloseModal: (request: CloseModalRequest) => void } }`.
  It lists `set-lead` (the id `app/dev/actions-menu.tsx:65` uses), then
  `close-chapter`, in canon's order. `set-lead` is present only with
  `hasCharacter`, `close-chapter` only with `close.canClose`; both
  disable with `gateReason`; the group is undefined when neither is
  present. Capability outranks the gate.
- **The connected menu.** `AppActionsMenu`'s `closeChapter` prop
  (`app-actions-menu.tsx:29`) becomes `{ branchId: string; canClose: boolean }`,
  and a new `gateReason: string | undefined` prop, required beside
  `story`, carries the run gate's reason.
  With `story`, the menu builds the group (`:96-102`) whether or not
  `closeChapter` is given, reads `hasCharacter` from
  `useBranchLead(story.branchId)` (true when `characters` is non-empty
  on a ready read) and calls `useRefetchBranchLeadOnFocus` for it. No
  route passes has-a-character: World, Plot and the Timeline show their
  menu before their branch has loaded, and a story that isn't open has
  no loaded rows. `set-lead` activates through `openLeadPicker`
  directly, never `beforeNavigate`.
- **The five hosts.** Each passes its own gate reason as `gateReason`
  and its close inputs without it:
  - reader (`app/reader-composer/[branchId].tsx:2162`): `gateReason`,
    `closeChapter={{ branchId, canClose: chapterProgress.canClose }}`;
  - World (`app/world/[branchId].tsx:603`), Plot
    (`app/plot/[branchId].tsx:443`) and the Timeline
    (`app/chapter-timeline/[branchId].tsx:146`): the same, from
    `useStoryGenerationGate`'s `gateReason`;
  - Story Settings: `disabledReason`, with `closeChapter` only for an
    open story (above).
- **The pure menu** (`app-actions-menu-pure.tsx:63`) assumes nothing
  about close entries and is unchanged; its stories and the connected
  test change.

### The picker overlay (C2)

- **The store.** `leadPickerStore` in `lib/stores/ui/lead-picker.ts`,
  exported from `lib/stores` and reset by `resetAllStores`:
  `type LeadPickerRequest = { branchId: string }`;
  `useRequest<T>(selector)`, `getState()`,
  `openLeadPicker(request: LeadPickerRequest): void`,
  `closeLeadPicker(): void`, `__reset()`. `openLeadPicker` holds the
  request at once: it runs no surface guard, unlike `openCloseModal`
  (`chapter-overlays.ts:130-134,150-153`), since the picker writes at
  once and leaves nothing, and on a dirty Generation tab waiting for a
  lead a guard would offer only to discard the change the lead is for.
- **The host.** `LeadPickerHost(): ReactElement | null` in
  `components/entity/lead-picker-host.tsx`, mounted in `app/_layout.tsx`
  right after `<ChapterOverlaysHost />` (`:163`). It accepts any
  story's branch: no open-branch prune like the close modal's
  (`chapter-overlays-host.tsx:160-164`). It resolves `useBranchLead`,
  `useLeadWrite` and the branch's gate
  (`isUserEditBlocked(txState, branchId)`, the check `set-lead.ts:97`
  makes) above its overlay and passes them down. It invalidates the
  branch's lead query when it opens, so the list is current.
- **What it shows.** A searchable list of the branch's active
  characters plus the current lead, the lead marked as current; no
  `No lead` (the field's alone). Rows disable with the uniform
  in-flight tooltip while the branch's gate holds. A pick calls
  `set`, toasts `world:lead.set` on success as World does
  (`app/world/[branchId].tsx:495`), and closes; a refusal toasts and
  closes. Dismissal closes it. Dialog on desktop, Sheet on phone, per
  the overlays pattern; it registers as a blocking overlay. With no
  active character it says so.
- **The list's centered form.** `SearchableOverlayList` opens off phone
  only as a popover anchored to its trigger, and a root host has none. It
  gains `centered`: off phone the same search field and list render in a
  titled Dialog, with no trigger. Phone keeps its Sheet.
- **On phone the menu's Sheet leaves first:** the `set-lead` entry
  carries `opensSheet`, so the picker's Sheet never presents mid-exit.

### Locale keys

New keys only: `storySettings:generation.*` (the axes and content
labels and hints, the five dirty-field labels, the two warn-boxes, the
definition states, the lead field's hint, `No lead`, the inline prompt
and the lead-required reason); `storySettings:confirm.consequence.mode.adventure`,
`.mode.creative` and `.narration`, and the plural
`storySettings:confirm.otherBranchesNoLead`; `chrome.storyTools.setLead`;
`world:lead.needsLead` and the picker's title and empty line.

### Canon and comments this PR edits

R2's, R3's and R6.7's own text landed with the canon pass (C9,
2026-12-04). This PR makes the rest:

- [actions-menu.md → Curated core](../../../../ui/patterns/actions-menu.md#curated-core):
  `STORY TOOLS` is "present only when a story is open"; it becomes
  present on every in-story surface, the story open or not, and
  `Set lead character…` opens the picker at the app's root for the
  surface's branch. `GO TO` carries the same clause and is built for
  Story Settings of a story that isn't open already, so its sentence
  changes with it.
- [story-settings.md → Story content](../../../../ui/screens/story-settings/story-settings.md#story-content):
  the preset picker is the wizard's preset browser, not a
  Select-primitive variant, and a pick over typed, unsaved text asks
  first.
- [searchable-overlay-list.md → Shape 2](../../../../ui/patterns/searchable-overlay-list.md#shape-2--dialog-wrapping-a-combobox-and-listbox),
  with its API surface and
  [Per-tier dispatch](../../../../ui/patterns/searchable-overlay-list.md#per-tier-dispatch):
  the centered form.
- [code-conventions.md → Read-view immutability](../../../../code-conventions.md#read-view-immutability)
  and
  [story-settings.md → Save session](../../../../ui/screens/story-settings/story-settings.md#save-session):
  what a save hands to the story's row and to the open story, and what a
  load keeps, gain the definition.
- [component-inventory.md → Compounds, shipped](../../../../ui/component-inventory.md#compounds--shipped):
  the `AppActionsMenu` row (STORY TOOLS built with any story in scope,
  `Set lead character…` first), and a `LeadPickerHost` row beside
  `ChapterOverlaysHost`'s.
- Comments: `panel-data.ts:27-31`, `story-tools-group.ts:13-15`, and in
  `app-actions-menu.tsx` the `closeChapter` prop doc (`:24-29`, which
  carries the gate reason and builds `STORY TOOLS` only with the prop)
  and the line beside the builder call (`:95`, which now sits beside
  the picker opener too).

## Scope: out

- Per-tab saves, the tab hook with `requestTab` and `selectTab`, the
  rail, the Advanced tab and its raw view, the route's panel-switch
  fallback, and the `story-settings.md` Actions-menu contribution line
  ([Slice 7c.1](./01-story-settings-per-tab-saves.md), C1).
- The story-wide redo clear: dropped (R3). Nothing here clears a redo
  stack beyond what a lead write already clears on its own branch.
- `ComposerControls` itself, its Story Defaults host and the Composer
  defaults ([Slice 7c.9](./09-story-defaults.md), C4).
- The Memory tab's branch of the route
  ([Slice 7c.3](./03-classifier-panel-piggyback.md),
  [Slice 7c.8](./08-memory-headroom.md)).
- The story language field, canon's group between the axes and Story
  content, its flagged row and its mention in the flagged-fields box
  ([M8.1](../../../roadmap.md#m8--vault-parent-shell--story-language)).
  Until then the tab goes from the axes to Story content and the box
  names mode, narration and wrap POV.
- `Flip era…`, era flips and the Calendar tab (M8.3); the Pack tab and
  `activePackId`'s flagged row (parked).
- AI assist on genre, tone and setting outside the wizard.
- Clearing the lead from the Actions menu's picker.
- A per-branch definition override
  ([parked](../../../../parked.md#per-branch-definition-override)).
- Guarding a lead delete from World against a concurrent save: the
  delete takes no lead lock, a leadless branch is a state R3 accepts,
  and World is never focused while Story Settings is.

## Acceptance criteria

**The definition write.**

1. `lib/db/stories/definition-ops.test.ts`: on a migrated test
   database, `setDefinitionKeysOps` writes only the keys passed, replaces
   `genre`'s object whole, and leaves `calendarSystemId` and
   `worldTimeOrigin` as stored; an unknown key and an `undefined` value
   each throw naming the key; an empty patch returns no op; over a null
   column the op leaves the column null.
2. `lib/actions/stories/update-story-settings.test.ts`: a patch with
   settings, columns and a definition reaches one `runInTransaction`
   call holding all three kinds of op, and the row then holds all three.
3. Same file: an unknown definition key throws with `updated_at`,
   `settings` and `definition` unchanged. A settings patch that sets
   any of the embedder's keys, one case per key, throws the same way,
   through `updateStorySettings` as well; `embedding_upgrade_declined`
   still saves.
4. Same file: a null definition and one failing the schema (an off-enum
   mode; a missing `genre`) each return `'definition unreadable'` with
   the row unchanged, including the same patch's settings; a
   settings-only save on that story returns `ok`.
5. Same file: a definition patch on a draft story returns
   `'draft story'`.
6. Same file: after a save on the open story, `currentStoryStore`'s
   `definition` and `settings` equal the read-back; a settings-only
   save leaves the open story's `definition` the same object; a save on
   another story leaves the open one untouched.

**The needs-a-lead check (R2).**

7. Same file, stored creative and third, current branch with no lead:
   `{ mode: 'adventure' }` (with a settings key beside it) returns
   `'needs lead'` and writes nothing; with a lead flagged it returns
   `ok`. Two flagged characters count as none.
8. Same file, stored adventure, current branch with no lead: a
   settings-only save, a `genre` patch, and a `narration` change from
   `first` to `second` each return `ok` and write.
9. Same file: while a `withBranchLeadLock` body on the current branch is
   held open, a settings-only save resolves and a definition save does
   not, until the body settles; the definition save's read of the
   stored definition and of the lead runs only after the body settles
   (a spy on the reads).
10. Same file, unset first: `unsetBranchLead` and then the save
    (`{ mode: 'adventure' }`, stored creative and third, lead L) are
    started without awaiting between them; the unset returns `ok`, the
    save `'needs lead'`, and the stored mode stays `creative`.
11. Same file, save first: the save is held inside its transaction (a
    `runInTransaction` that waits on a deferred) and the unset is
    started; after release the save returns `ok`, the unset returns
    `needs-lead`, L is still flagged and the stored mode is `adventure`.
12. Same file: a run reserved while a definition save waits for the lock
    makes it return `'generation in flight'` with nothing written. One
    reserved right after its gate check waits for the save, and finds
    the new definition on the open story (`reserveRunAfterGateCheck`, as
    the settings save's case uses it).
13. `lib/world/lead.test.ts`: `startsNeedingLead` is true from creative
    and third to adventure, to first and to second, and false between
    two definitions that both need a lead, two that both don't, and
    from one that needs a lead to one that doesn't.
14. `lib/db/entities/branch-lead.test.ts`: `readBranchCharacters`
    returns every character row of the branch, any status, and no other
    kind or branch; `countLeadlessBranches` counts the story's other
    branches with zero or two flags, not one, and never the excluded
    branch.

**R3.**

15. `update-story-settings.test.ts`: a definition save leaves the redo
    stacks of the current branch and of a sibling branch as they were
    (`undoRedoStore.peekRedoGroup`).

**The session.**

16. `components/story-settings/save-session.test.tsx`: two sections'
    definition patches, both on one tab, merge into `onCommit`'s
    `definition`; a key both
    return throws in dev and logs
    `action_layer.story_settings_key_collision` in prod; a clean
    section's `getDefinitionPatch` is never called; a commit with no
    definition key passes no `definition`.
17. Same file: an `onCommit` throwing `StorySettingsInvalidSaveError`
    returns `{ status: 'invalid' }`, calls no `onSaveFailed`, logs
    `action_layer.story_settings_save_blocked` with the cause `refused`,
    leaves the sections dirty, and keeps a waiting leave queued
    with Save, Discard and Cancel answerable. The same holds when no
    section has published a reason: the snapshot reports nothing
    invalid, so Save stays enabled for a retry.
    `components/story-settings/save-rejection.test.ts`, with the toast
    and the query client mocked: `saveRejectionError('needs lead', …)`
    shows one error toast with the lead-required copy, invalidates
    `['branch-lead']`, and returns a `StorySettingsInvalidSaveError`;
    each other reason returns a plain `Error` and shows no toast.
18. `save-session.test.tsx`: Story Settings' section hook hands the core
    its `rank`, so on one tab a `rank: -1` section's dirty and flagged
    fields come before an unranked section whose id sorts first (the
    order itself is pinned in `save-session-core.test.tsx`).
    `save-session-state.test.ts`: `confirmNotes` lists the notes of
    dirty sections only, in that order.
19. `components/story-settings/panel-data.test.ts`: the `ready` arm's
    definition is `ok` with the parsed value, `missing` for null,
    `corrupt` with `mode: null` for an off-enum mode, and `corrupt` with
    `mode: 'adventure'` for an adventure definition missing its `genre`.

**The lead query.**

20. `hooks/use-branch-lead.test.tsx`, through `BranchLeadReadProvider`
    and a test `QueryClient`: the read returns the lead and the
    characters; a `settleCount` bump re-reads; a change to the loaded
    branch's character rows in the entities store re-reads, a change to
    another kind's row doesn't; `refreshBranchLead` re-reads the named
    branch only, and every branch with none; a navigator `focus` event
    re-reads, and the focus hook renders with no navigator; a re-read
    keeps the last read shown, and a branch change never shows another
    branch's; two flags read as no lead.
21. `components/story-settings/definition-draft.test.ts`:
    `definitionPatch` carries only the keys held as edits, trimmed; an
    edit that saves what is stored is clean; `definitionDirtyFields` lists their labels;
    `leadSaveRefusal` is true for creative and third to adventure with
    no lead, false with a lead, false while the read is pending, false
    for first to second on an adventure story with no lead, and false
    once the draft is back at the stored mode.

**The Generation panel.**

22. `components/story-settings/generation-panel.stories.tsx`, on a save
    harness that refreshes synchronously: a story with a turn shows both
    warn-boxes, one with none shows only the content box, and the
    flagged box sits above the axes and the content box above Story
    content.
23. Same file: on a creative story whose branch has no lead, switching
    the draft to adventure shows the inline prompt under the lead field
    and the bar's `Generation:` lead reason with Save disabled;
    switching back removes the bar.
24. Same file: on a creative story with composer modes on, switching
    the draft to adventure enables the composer modes toggle and Wrap
    POV, and the Authoring aids section stays clean.
25. Same file: `missing` and `corrupt` render their state line with no
    mode, narration or content fields, while the lead field and
    Authoring aids render. With `missing`, and with `corrupt` and an
    off-enum mode, `Reset to mode defaults` is unavailable with its
    missing or unrecognised copy and the composer modes toggle is gated;
    with `corrupt` and a readable adventure mode (a missing `genre`), the
    composer modes toggle is enabled and Reset aims at adventure.
26. Same file: picking a genre preset puts its display name in the label
    and its body in the prose; the label and the preset button share one
    line, at phone width too; with the run gate held every field is
    disabled with the reason.
27. Same file: the lead field lists active characters and a retired
    current lead with its status tag, and no staged or retired
    character that isn't the lead; `No lead` is offered on a stored
    creative and third story and absent on a stored adventure story
    even with a creative and third draft; the hint is shown.
    `components/entity/use-lead-write.test.tsx`: a second press while a
    write runs is ignored; the lead query is refreshed after an `ok`, a
    refused and a thrown write; a refused unset shows the
    `world:lead.needsLead` copy.
28. Same file: with a stubbed leadless count of 2 and a draft that
    starts needing a lead, Save on a story with a turn raises the
    confirm with the mode bullet and "2 other branches have no lead…"
    after it; with a count of 0 the line is absent.
29. `components/story-settings/flagged-fields.test.ts`: `mode` and
    `narration` rows carry their labels and consequences, the `mode`
    consequence naming a character for adventure and a director for
    creative. `definitional-change-dialog.stories.tsx`: notes render
    after the bullets, none without.
30. `components/story-settings/authoring-aids-panel.stories.tsx`: the
    existing plays pass on the `mode` prop; `adventure` enables the
    composer modes toggle, `creative`, `'missing'` and `'unrecognized'`
    show their copies; `Reset to mode defaults` resets to the given
    mode's palette.

**The Actions menu and the picker.**

31. `components/compounds/story-tools-group.test.ts`: with a character
    and no `close` the group holds `set-lead` alone; with
    `close.canClose` it holds `set-lead` then `close-chapter`; with no
    character only `close-chapter`, and with neither the group is
    undefined; a gate reason disables both entries with it, and with no
    character the gate brings back no `set-lead`; activating `set-lead`
    calls `openLeadPicker` once with the branch and never the close
    modal.
32. `components/compounds/app-actions-menu.test.tsx`, with
    `use-branch-lead` mocked: given `story` and no `closeChapter`,
    `storyTools` holds `set-lead` when the read for `story.branchId` is
    ready with a character, and is undefined when it is pending or has
    none; `gateReason` disables it; activating it neither calls
    `beforeNavigate` nor a guard registered with
    `chapterOverlaysStore.registerSurface`; the existing close cases
    pass on the new prop shape.
33. `components/compounds/app-actions-menu-pure.stories.tsx`:
    `InStoryCoreGroups` lists `Set lead character…` before
    `Close chapter…`, and activating it calls the picker opener;
    `StoryToolsWhileARunHolds` shows both disabled with the tooltip; a
    new story with no closable chapter lists `Set lead character…`
    alone.
34. `pnpm typecheck` passes with each of the five hosts passing
    `gateReason` as its own prop, and
    `grep -rn "closeChapter={{" app | grep gateReason` prints nothing.
35. `lib/stores/ui/lead-picker.test.ts`: `openLeadPicker` holds the
    request at once while a surface whose guard is a spy is registered,
    and the spy is never called; a second open replaces the request;
    `closeLeadPicker` and `resetAllStores` clear it.
36. `components/entity/lead-picker-host.stories.tsx`, through
    `BranchLeadReadProvider`: with no open story the host lists the
    branch's active characters and the current lead marked; a pick
    calls the set write and closes; a refused write shows its toast;
    with the branch's gate held every row is disabled with the tooltip.
37. `app/_layout.tsx` mounts `<LeadPickerHost />` right after
    `<ChapterOverlaysHost />` (review check).

**E2E (desktop).** `e2e/tests/story-settings-generation.spec.ts`:

38. From the reader on a seeded story with turns, Story Settings'
    Generation tab: changing mode and pressing Save raises the confirm
    listing mode; `Save anyway` changes
    `json_extract(definition, '$.mode')` in the database; back in the
    reader, a turn on the mock sends a narrative prompt carrying the new
    mode's opening line from `macro_narrator_instructions`
    (`lib/prompts/bundled/narrator-instructions.ts:8-12`): "You are the
    narrator of an interactive story in which the user plays" for
    adventure, "You are the narrator of a story the user directs" for
    creative, and not the other one, with no reload.
39. A genre label and tone prose edit saves with no confirm (no
    alertdialog) and lands in the database.
40. On a creative story, Wrap POV is disabled, and enabled after an
    unsaved switch to adventure.

`e2e/tests/story-settings-lead.spec.ts`:

41. Entering Story Settings from the reader with the story open, as
    criterion 38 does: on a creative and third story with lead A,
    picking B in the lead field flags B in the database with no Save
    bar; back in the reader, its undo flags A again.
42. On a creative and third story with a lead, `No lead` clears the
    flag in the database. On a second story, stored adventure with a
    lead, the field offers no `No lead`, also after the unsaved draft is
    switched to creative and third.
43. On a creative and third story whose branch has no lead, switching
    mode to adventure disables Save with the lead copy; ⚲ →
    `Set lead character…` opens the picker with no unsaved-changes
    dialog; a pick flags the character in the database, Save enables,
    and Save then `Save anyway` stores `adventure`.
44. On an adventure story whose branch has no lead, a Memory knob edit
    saves, and then a genre label edit saves, each landing in the
    database.
45. With no story open, Story Settings reached from the library through
    App Settings · Embedding models, the story's own row: ⚲ lists
    `Set lead character…` and no `Close chapter…`, and a pick flags the
    character in the database. (The library card's `Edit info` opens the
    story on its way, so it can't stand in.)
46. On the seeded fork with the sibling branch's flag cleared and a lead
    on the current branch of a creative and third story, changing
    narration to first and pressing Save raises the confirm with "1
    other branch has no lead…".

**Shared files.** Each holds if the other slice has landed first:

47. If [Slice 7c.9](./09-story-defaults.md) has landed:
    `AuthoringAidsPanel` renders `ComposerControls`, which takes this
    slice's `mode` (the draft mode, `'missing'`, a corrupt definition's
    readable mode, or `'unrecognized'`), with `ComposerModeProblem`
    imported from `composer-controls.tsx` and 7c.9's `value`,
    `onChange`, `disabled` and `disabledReason` wiring kept;
    `Reset to mode defaults` reads the same `mode`;
    `composer-controls.stories.tsx` and
    `authoring-aids-panel.stories.tsx` pass.
48. If [Slice 7c.3](./03-classifier-panel-piggyback.md) or
    [Slice 7c.8](./08-memory-headroom.md) has landed: this slice leaves
    `[storyId].tsx`'s Memory branch as they left it, with 7c.3's
    `recordSlot` and `statusSlot` and 7c.8's `budgetsSummary` and
    `active` (which reads `activeTab`). 7c.8's headroom line reads the
    stored definition as `StoryDefinitionState` from the panel data:
    the `ok` member's `definition`, and `missing` and `corrupt` shown as
    its note for a missing or unreadable one, with its own
    `storyDefinitionSchema` parse removed; its stories for `ok`,
    `missing` and `corrupt` pass.
49. In `app-actions-menu.tsx` the menu still reads
    `useDiagnosticsGate()`'s `effectiveEnabled`, and `Open App Settings`
    keeps its self-omission and its stack rule (`:72-94`), with their
    cases unedited. If
    [Slice 7b.4](../../07b-diagnostics-hub-probe/slices/04-hub-shell-calls-logs.md)
    has landed, the hub push also keeps its route parameter, stack rule
    and self-omission; `app-actions-menu.test.tsx` and
    `app-actions-menu-pure.stories.tsx` keep its cases and plays beside
    this slice's; and `e2e/locators/chrome.ts` and the inventory's
    `AppActionsMenu` row keep its edits.
50. In `app/_layout.tsx` the host sits right after `ChapterOverlaysHost`,
    inside the tree the language rebuild remounts
    (`UiLanguageRebuildRoot`), and nothing else there changes. If
    [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md)
    has landed, its main-log bridge and native ceiling stay outside that
    tree.
51. The reader, World, Plot and Chapter Timeline routes change in their
    `AppActionsMenu` props alone. If
    [Slice 7c.7](./07-regenerate-summary.md) has landed, the Timeline
    keeps its edits to the confirm's hook, the chapter cards' wiring and
    the confirm's render (Metadata has the lines). If
    [Slice 7c.5](./05-close-conversations-lore-cap.md) has landed,
    `lib/db/index.ts` keeps its exports.
52. The definition channel lives in Story Settings' contribution and its
    merge, and the confirm note and the typed refusal in the shared core.
    App Settings' session tests and the core's existing cases pass
    unedited; Story Settings' cases that compare a whole snapshot gain
    `confirmNotes`.

**Gates and canon.**

53. The canon, inventory and comment edits above are in the PR (review
    check).
54. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs`, `pnpm test:run` and `pnpm test:e2e` pass.

**Milestone 7b's probe slices.** Added when their docs were written
(2026-12-27); each pair is unordered
([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).

55. If Milestone 7b's [Slice 7b.7](../../07b-diagnostics-hub-probe/slices/07-probe-tab-captures.md)
    has landed: the route's Memory branch keeps the Probe section
    (`components/story-settings/probe-section.tsx`) as 7b.7 left it, and
    `lib/stores/index.ts` keeps the probe slot's types beside this
    slice's lead picker store (review check against the diff;
    `pnpm typecheck` passes).
56. If Milestone 7b's [Slice 7b.9](../../07b-diagnostics-hub-probe/slices/09-probe-ways-in.md)
    has landed: `app/reader-composer/[branchId].tsx` keeps the probe
    action's and the `Deep` checkbox's props beside this slice's one prop
    line on its `AppActionsMenu`, and
    `e2e/tests/probe-ways-in.spec.ts` passes unedited.

**Added at planning (2027-01-01).**

57. `update-story-settings.test.ts`: after a definition save whose store
    re-read failed, the story's row and the open story both hold the
    merged definition, with the action's own read working and with every
    read failing. With stored settings that don't parse, the open story
    takes the saved definition and keeps the settings it held.
58. `lib/actions/stories/load-open-story.test.ts`: a definition the open
    story is handed during the read stays; one no save touched takes the
    read's; another story's save gives nothing.
59. `generation-panel.stories.tsx`: with `active` turned false, an open
    `Delete category`, `Reset to mode defaults` or replace confirm
    closes, and so do the lead field's list and the preset lists; turned
    true again, none comes back.
60. Same file: a preset picked over typed, unsaved genre text raises the
    replace confirm, whose Cancel keeps the text; over saved text, over
    another preset's own text and over a blank field it applies at once.
61. `components/ui/searchable-overlay-list.stories.tsx`: `centered` opens
    a dialog named by its title with the search field focused; a long
    list scrolls inside it; typing, arrows and Enter pick a row, Escape
    closes it, and on phone it is the Sheet. The existing stories pass
    unedited.

## Tests

- **Unit (vitest, `--project unit`).** The builder, the action, the
  rule and the reads on the migrated test database (`createTestDb`),
  expected values written out, never derived from the constants under
  test. The race tests drive real `withBranchLeadLock` ordering with a
  deferred `runInTransaction`. The session and its state, the panel
  data, the draft helpers, the flagged fields, the group builder and
  the picker store as plain functions or small renders. Every new
  assertion is mutation-checked, by copying the file aside and
  restoring it with `cp`: a green run alone doesn't show a test can
  fail.
- **Hook and component tests.** `use-branch-lead.test.tsx` with a test
  `QueryClient`, `BranchLeadReadProvider` and a fake navigator through
  `NavigationContext`; `app-actions-menu.test.tsx` with the hook
  mocked.
- **Stories (`storybook` project).** The Generation panel's states and
  plays on a save harness that refreshes synchronously, the lead field,
  the confirm's note, Authoring aids on each `mode`, the pure menu's
  STORY TOOLS and the picker host, all reading through
  `BranchLeadReadProvider` with no app database.
- **E2E (desktop).** The two specs above, on the seeded dataset and the
  mock LLM, through the UI and asserting against the database (Tier 1).
  They add their own seed helpers (a definition's mode and narration, a
  null definition if planning wants one, a branch's lead flag cleared)
  beside `flagSeededLead`, and a `setLead` row locator in
  `e2e/locators/chrome.ts`.
- **Device.** The picker as a Sheet and the preset row on the slot
  emulator, and the picker's dialog at a tablet's width.

## Open questions

Planning settled the ones this doc opened with (2027-01-01); the answers
are in Scope and criteria 57 to 61. The one left for the slice that
landed second is settled too:

- **The headroom line over a lead write** (raised on Slice 7c.8's PR).
  The line prices a happening by whose knowledge it is, and a lead write
  moved none of its triggers. 7c.8 landed first, so this slice hands the
  line the lead's id from the lead query as one more trigger, and the
  `ok` member's `definition` by identity.

## Implementation notes

Two stacked pull requests: the definition save and the Generation tab,
then `Set lead character…` with its picker.

### Developer decisions

- **`SearchableOverlayList` gains a centered form (D1),** for the root
  lead picker. Off phone the list opens only as a popover on its trigger,
  and a host at the app's root has none.
- **A preset pick asks before it replaces typed, unsaved text (D2),**
  where this doc first said it wouldn't. Discard brings back what is
  stored, never what was typed since the last save.
- **Two stacked pull requests from the start (D3).**
- **Creative's line is "You direct or write. AI continues the story.",**
  in the wizard and on the Generation tab: a creative turn is a direction
  or prose, as
  [principles.md](../../../../ui/principles.md#mode-lead-and-narration--three-orthogonal-concepts)
  has it, and the wizard's line named prose alone.

### Provisional, for the developer to confirm

- **`No lead` is the list's first row while nothing is typed and the last
  while a search is.** The list highlights its first row on every query,
  so typing `lea` and pressing Enter would take `No lead` and clear the
  lead, where the user typed Lea's name. World's placement picker has the
  same trap and stays as it is ([triage](../../../triage.md#inbox)). The
  alternative: first always.
- **Mode and narration explain themselves with the wizard's own lines,**
  one under each cell's label, through the wizard's locale keys. The
  wireframe had a hint for each that this doc gave no copy for. `Select`
  draws the second line, and the wizard's first step draws its cells
  through it too. The alternative: a hint under each field, with copy of
  its own.

- **Genre's and tone's preset button ends the label's line at every
  width,** as in the wizard. Canon and criterion 26 put it on a line of
  its own below 440 px, a rule made for a wide dropdown; it is an icon
  button now. Android never wrapped, since Yoga
  [drops the basis](../../../lessons-learned/yoga-drops-a-lone-flexible-childs-basis.md)
  the wrap went by. The alternative: a line of its own below 440 px on
  both, which takes two more classes on the row.

- **The centered list keeps the tallest height it has had since it
  opened,** up to its 90% cap. Sized by its rows and centred, it shrank
  round its middle while the user typed, and the search field moved under
  their hands. The alternative: sized by its rows, as every other Dialog
  is.

### Deviations

- **The lead query always reads again (`staleTime: 0`).** Its key repeats:
  World sets one lead, then another, then the first again. With the app's
  default the field then showed the read cached under that key, which a
  later write had already passed. A random run against a real database
  found it, not a test. A query keyed on a signature of the store needs the
  same.
- **The centered list doesn't take the list's `flex: 1`.** Under a panel
  with only a maximum height Yoga gives such a list no height, so no row
  showed on a tablet. It grows and shrinks from its rows' own size.
- **The replace confirm passes `busy`,** or a run that starts under it
  disables Replace and drops the focus out of the dialog.

### Changed after the slice

- **The mode is set once the story has its first turn (developer,
  2027-01-02).** This doc lets a save change it at any time, behind the
  confirm; scope, criteria 28, 29, 38, 40, 42 and 43 and the tests that
  switch the mode of a story with turns describe that.
  [`story-settings.md → Orthogonal axes`](../../../../ui/screens/story-settings/story-settings.md#orthogonal-axes)
  has the rule now: the segment is disabled from the first turn on, the
  save refuses a changed mode, and the confirm has no line for it.

### For later slices

- **The lead's lock comes before a story's save turn.** A definition save
  takes `withBranchLeadLock`, then `storySettings:<storyId>`. Nothing may
  take the lead's lock inside a save's turn.
- **A save checks the lead of the branch that was current as it started.**
  A branch switch that overlaps the save can leave the new branch without
  the lead the story now needs, as a switch to a leadless sibling does:
  its next turn refuses.
- [Slice 7c.9](./09-story-defaults.md) merged first, so Authoring aids
  hands its `mode` to `ComposerControls`, where `ComposerModeProblem` is
  declared (criterion 47).
