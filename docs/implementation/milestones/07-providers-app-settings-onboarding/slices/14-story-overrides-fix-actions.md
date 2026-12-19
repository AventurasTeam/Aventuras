# Slice 7.14 — Story overrides, fix actions, the model picker and provider deletion

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.11](./11-profiles-model-settings-form.md)
  (the model settings form, the Profiles landings for `slot`,
  `LIVE_AGENT_IDS`, the picker's sources moved to one module) and
  [Slice 7.15](./15-run-settings-leave-rule.md) (C4: the reader's fix
  actions push without the story-leave guard, and App Settings over a
  story is not leaving it). Through 7.11,
  [Slice 7.3](./03-settings-write-layer.md) (the capability merge, the
  `no-model-selected` kind, the favourites and custom-id writers, and
  the rehydrate and redaction rules every settings writer follows),
  [Slice 7.4](./04-app-settings-shell-session.md) (the shell, its
  once-only link consumption, the Providers session and its
  discard-by-provider-id, the provider card and its `⋯` menu, C6's
  builders module with the `add=1` builder),
  [Slice 7.6](./06-provider-adapters.md) (`reasoning` in the settings
  shape) and [Slice 7.7](./07-model-lists-capability-editors.md)
  (`Set window`, the persisted model a failure names, the C6 link
  builders, the Text and Embedding split).
- **Blocks:** none.
- **Contracts:** provides the Story Settings row of
  [C6](../milestone.md#c6--settings-deep-links) and emits its
  `tab=profiles&slot=`, `tab=providers&add=1` and `edit=window` rows;
  builds the
  provider deletion inspector and writer
  [C2](../milestone.md#c2--settings-writes) names as this slice's;
  consumes C2,
  [C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session),
  [C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story),
  C6 and [C9](../milestone.md#c9--which-model-a-failure-names); follows
  [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips).
- **Gated by C12:** the hidden `translation` and `retrieval` rows follow
  R12, the form's reasoning and structured-output controls follow R3
  and R2, the picker's embedding filter follows R26, and a deleted
  provider's edits leaving the Providers session follow R4. Canon
  doesn't gate the deletion itself: its rules are already there
  ([app-settings.md → Provider menu](../../../../ui/screens/app-settings/app-settings.md#provider-menu-)),
  as C12 notes, though the graph holds the slice.
  7.11 waits on the same canon pass, so in practice it has landed before
  this slice starts.
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)'s
  form task: `components/compounds/model-settings-form.tsx` and its
  stories, where this slice adds `onRefreshProvider` and 7c.5 the
  Chapter close segments. With
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md):
  the one `Set window` push from Story Settings, which this slice writes
  inline on an override row and 7c.8 builds as `useSetWindowPush()` in
  `components/story-settings/set-window.ts`. With
  [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
  and 7c.8: `app/story-settings/[storyId].tsx`, where this slice adds
  the `slot` read and edits the Models branch, and both edit the Memory
  branch (7c.3 its `recordSlot` and `statusSlot`, 7c.8 its
  `budgetsSummary` and its read of which tab is shown). The second to
  land keeps the other's lines (criterion 36). Milestone 7c's
  [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md)
  follows this slice and guards its
  [`slot` landing](#the-slot-landing-on-story-settings).
- **Size:** 16 to 18 tasks.

## Goal

A story's model overrides are edited through the same form as profiles,
every failure in the reader that a setting fixes opens the place that
fixes it, and a provider can be deleted with its consequences shown
first. This slice delivers the model settings form on each override row
of Story Settings · Models, with its collapse, its summary line and the
`slot` landing; each reader fix action and the wizard's assist link on
its C6 target; the model picker's force-close, broken-state scroll,
section refresh, capability icons read through C2's merge, and the rule
that keeps embedding models out of it (R26); and provider deletion
whole: `inspectProviderDeletion`, `deleteProvider` with its in-batch
guard, the blocker and impact dialogs on the provider card's `⋯` menu,
and the deleted card's unsaved edits leaving the Providers session.

## Background

Story Settings · Models shows a row per overridden slot with a label,
`×`, a status line and a `ProviderModelPicker`
(`components/story-settings/models-panel.tsx:157-213`). An override
already copies the chain's settings when it is made (`pickedOverride`,
`models-panel-state.ts:127-139`), but nothing shows or edits them.
Slice 7.11 builds the one form profiles and overrides share; this slice
mounts it on each row inside the collapse canon gives an override. In the
reader every `Fix profile`, `Assign profile` and `Fix default` (the
code's label for a missing provider) pushes
`/settings?tab=providers` through the leave guard, and
`Fix story override` opens the Models tab with no slot
(`components/reader/system-entry-actions.tsx:132-138,533,592`); 7.4 moves
the first three to `tab=profiles` and 7.15 takes the guard off, and C6
gives each its slot. The picker lacks three things canon gives it (a
force-close, a scroll anchor per broken state, the section refresh), and
its capability icons read detected flags only. Provider deletion is
designed in canon and built nowhere: the card's `⋯` menu 7.4 builds has
no `Remove`, and no inspector or writer exists.

## Required reading

- [milestone.md → Narrative / overview](../milestone.md#narrative--overview)
- [milestone.md → C6 — Settings deep links](../milestone.md#c6--settings-deep-links)
- [milestone.md → C4 — A run's settings, and what counts as leaving a story](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
- [milestone.md → C2 — Settings writes](../milestone.md#c2--settings-writes)
  (the merge, the unset profile, the immediate writers, every write
  rehydrates)
- [milestone.md → C3 — The App Settings shell and its save session](../milestone.md#c3--the-app-settings-shell-and-its-save-session)
  (one session per tab, a draft naming something gone)
- [milestone.md → C9 — Which model a failure names](../milestone.md#c9--which-model-a-failure-names)
- [milestone.md → C11 — Shared files](../milestone.md#c11--shared-files)
  and [C12 — Canon and flips](../milestone.md#c12--canon-and-flips)
- [milestone.md → Definition of done](../milestone.md#definition-of-done)
  (One tab, one save: deleting one asks first; Fix links land)
- [milestone.md → Open questions](../milestone.md#open-questions)
  (R2, R3, R4, R12 and R26)
- [app-settings.md → Provider menu (⋯)](../../../../ui/screens/app-settings/app-settings.md#provider-menu-)
  (`Remove`, the scan, both dialogs) and
  [Default provider](../../../../ui/screens/app-settings/app-settings.md#default-provider)
- [data-model.md → App settings storage](../../../../data-model.md#app-settings-storage)
  (**Provider / profile deletion semantics**: what blocks, what stays
  as data)
- [alert-dialog.md → Body text](../../../../ui/patterns/alert-dialog.md#body-text),
  [Destructive CTA via Button composition](../../../../ui/patterns/alert-dialog.md#destructive-cta-via-button-composition),
  [Busy](../../../../ui/patterns/alert-dialog.md#busy),
  [Over an open Popover](../../../../ui/patterns/alert-dialog.md#over-an-open-popover)
  and [Copy contract](../../../../ui/patterns/alert-dialog.md#copy-contract)
- [code-conventions.md → Action layer](../../../../code-conventions.md#action-layer)
  and [Syncing a store after a write](../../../../code-conventions.md#syncing-a-store-after-a-write)
- [story-settings.md → Models tab — overrides only](../../../../ui/screens/story-settings/story-settings.md#models-tab--overrides-only),
  through [An override row](../../../../ui/screens/story-settings/story-settings.md#an-override-row)
  and [Insulation from profile changes](../../../../ui/screens/story-settings/story-settings.md#insulation-from-profile-changes)
- [model-settings.md → Fields](../../../../ui/patterns/model-settings.md#fields)
  and [Which fields an owner shows](../../../../ui/patterns/model-settings.md#which-fields-an-owner-shows)
- [provider-model-picker.md → API](../../../../ui/patterns/provider-model-picker.md#api)
  (`ModelEntry`, which gains the not-offered mark),
  [Trigger](../../../../ui/patterns/provider-model-picker.md#trigger)
  (broken variants, the disabled state),
  [Sections + rows](../../../../ui/patterns/provider-model-picker.md#sections--rows),
  [Edge states](../../../../ui/patterns/provider-model-picker.md#edge-states)
  and [Storybook](../../../../ui/patterns/provider-model-picker.md#storybook)
- [generation-pipeline.md → Cut-off replies](../../../../generation-pipeline.md#cut-off-replies)
  (Whose setting it was) and
  [Fatal error categories](../../../../generation-pipeline.md#fatal-error-categories)
- [reader-composer.md → Transient pipeline failures](../../../../ui/screens/reader-composer/reader-composer.md#transient-pipeline-failures--system-entries-in-chat)
- [entry-card.md → Cut-off notice](../../../../ui/patterns/entry-card.md#cut-off-notice)
- [wizard.md → No provider configured](../../../../ui/screens/wizard/wizard.md#no-provider-configured)
- [data-model.md → Entry metadata shape](../../../../data-model.md#entry-metadata-shape)
  (`systemFailure.target`, the slot a fix follows)
- [principles.md → Affordance loci](../../../../ui/principles.md#affordance-loci)
  (disabled controls during a run) and
  [Models are override-only](../../../../ui/principles.md#models-are-override-only-per-story)
- [save-sessions.md → Navigate-away guard](../../../../ui/patterns/save-sessions.md#navigate-away-guard--global-intercept)
- [layout.md → Stacking](../../../../ui/foundations/mobile/layout.md#stacking)
  (no Sheet over the picker's Sheet)
- [app-settings.md → Context window](../../../../ui/screens/app-settings/app-settings.md#context-window)
  and [Assignments](../../../../ui/screens/app-settings/app-settings.md#assignments)
  (where the links land)
- [gorhom drops a present sent while its modal dismisses](../../../lessons-learned/gorhom-present-during-dismiss.md#gorhom-drops-a-present-sent-while-its-modal-dismisses)
  and [A control that disables under focus drops focus on web](../../../lessons-learned/rnweb-disabled-under-focus-blurs.md#a-control-that-disables-under-focus-drops-focus-on-web)
  (both bite the force-close; the second, the deletion dialog's busy
  state)
- [A JSON value that crosses a scalar subquery needs `json()`](../../../lessons-learned/sqlite-json-subtype-lost-across-subquery.md#a-json-value-that-crosses-a-scalar-subquery-needs-json)
  (the element removal) and
  [No "harmless" id leaks](../../../lessons-learned/no-harmless-id-leaks.md#no-harmless-id-leaks--prune-on-disappearance)
  (the open-state map, the deleted card's draft)
- [testing.md → Coverage](../../../../testing.md#coverage-thorough-not-exhaustive),
  [Selector strategy](../../../../testing.md#selector-strategy) and
  [Tier 1 — assert in the database](../../../../testing.md#tier-1--assert-in-the-database)

## Scope: in

### Story Settings · Models: the override form

- **The form on every row that holds an override.** Each row mounts
  7.11's `ModelSettingsForm` (`components/compounds/model-settings-form.tsx`)
  with `owner: { kind: 'override', target: <slot> }`, so the owner table
  decides the fields
  ([Which fields an owner shows](../../../../ui/patterns/model-settings.md#which-fields-an-owner-shows)):
  the narrative override without structured output, an agent's override
  with it. `lore-mgmt` shows as an agent override in this milestone; its
  Chapter close segments come with Milestone 7c's close slice.
- **The row.** Label, `×`, then the form: the picker first and always
  visible, the settings below it in a collapsible block, which the row
  builds through the form's `settingsWrapper`. Collapsed, one summary line
  names temperature, max output and timeout, an unset one as `default`
  (`temp 0.8 · max 4,096 · timeout default`). The summary is a pure
  function in `models-panel-state.ts`; its words go through `t()`. Custom
  JSON sits under the form's collapsed Advanced, as on a profile card.
- **Open or collapsed.** The block is open when the override was created
  in this session (a model picked where the draft held no override,
  including after a `×` in the same session), and collapsed otherwise.
  The user can open or close any row, and the `slot` landing opens one
  (below). The state is the panel's own, keyed by slot, and a slot's entry
  goes when its override does, so a Discard or a `×` can't leave a stale
  open mark for the next override on that slot.
- **The section's draft.** Each row holds a `ModelSettingsDraft`, made
  from the stored override or the copy at creation with 7.11's
  `draftOf` (`components/compounds/model-settings-draft.ts`). `getPatch`
  builds `models` from each row through `parseDraft(draft, owner, stored)`,
  `stored` being the row's stored override settings. Dirty
  labels stay one per slot, comparing each row's parsed draft with the
  stored override as `modelsDirtyTargets` does today, so a changed
  setting marks the slot as a new model does, and Discard rolls the row
  back whole. The save replaces `models` whole
  (`saveStorySettingsSession`), so unsetting a field leaves the stored
  override without that key.
- **The picker's app-level writes move into the form.** The panel's own
  favourite and custom-id handlers (`models-panel.tsx`, `toggleFavorite`
  and `addCustom`) go: 7.11's form calls C2's writers by id, and a custom
  id it adds becomes the row's pick through `onChange`.
- **Re-picking** keeps the settings, as `pickedOverride` does today.
  Reasoning's control follows the new model's capability through the
  form; the stored level stays.
- **An invalid row refuses the save.** A row whose draft doesn't parse
  (custom JSON that isn't an object, a number out of bounds) counts as
  dirty, and the Models section publishes an `invalidReason` naming the
  slot and `parseDraft`'s reason through `useStorySettingsSection`, so
  Save refuses with it.
- **Disabled during a run.** The form disables with the panel
  (`editBlocked`, `app/story-settings/[storyId].tsx:281-287`) and shows
  the gate's reason; an open picker closes (the model picker, below).
- **The window line's `Set window`.** The form calls `onSetWindow(ref)`;
  the row pushes C6's `edit=window` row, which C6 lists this slice as
  an emitter of, through 7.7's builder, with no story-leave modal (C4),
  and through the session's
  `requestLeave` when the surface is dirty, as the Memory tab's
  `Set window` does
  ([story-settings.md → Retrieval budgets](../../../../ui/screens/story-settings/story-settings.md#retrieval-budgets)).
  "The surface" holds until Milestone 7c's Slice 7c.1; after it only
  one tab can be dirty, so the guard asks about the Models tab alone.
- **A row whose provider is gone** keeps its form under the broken
  picker, its summary read from the stored settings; `×` clears it, and
  re-picking a live model repairs it with its settings kept
  ([Insulation from profile changes](../../../../ui/screens/story-settings/story-settings.md#insulation-from-profile-changes)).
- **Hidden rows (R12).** The `+ Add override` select no longer offers
  `translation` or `retrieval`: `availableAgents`
  (`models-panel-state.ts:148`) keeps only the story agents in 7.11's
  `LIVE_AGENT_IDS` (`lib/ai/agents.ts`), the list its Assignments zone
  reads. As R12 reads, only `+ Add override` hides them: a story that
  already stores an override on either slot still renders that row,
  form and `×` included, so it can be cleared.
- The narrative row with no override keeps its App-default sentinel.

### The `slot` landing on Story Settings

- **The link.** `/story-settings/<storyId>?tab=models&slot=<slot>`
  (C6's last row). Its builder joins C6's one builders module,
  `components/app-settings/settings-links.ts` (7.4 creates it), ids
  passed through `encodeURIComponent` as the others there are. The
  landing's parser stays in `components/story-settings/`.
- **The route reads `slot` beside `tab`** (`app/story-settings/[storyId].tsx:152-175`)
  and follows it as it changes, as `syncTabParam` follows `tab`, so a
  navigation that reuses the mounted screen lands too.
- **One select, unguarded.** The landing's switch to Models goes
  through the route's one tab-select function (`[storyId].tsx:169-175`
  today), which takes the slot with the tab; no second path selects a
  tab. It runs no guard: Story Settings' session spans every tab until
  Milestone 7c's
  [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md),
  which puts its guard in front of that function.
- **Consumed once.** The route hands the slot to `ModelsPanel` as a
  landing prop once the panel data is `ready`, and only while Models is
  the shown tab, so the mounted panel never consumes a landing behind
  another tab; the panel opens that row's
  settings block, scrolls it into view in the detail pane and reports the
  landing done, and the route then clears `slot` from its params
  (`navigation.setParams`), so a re-render, a return to the tab or a back
  navigation doesn't reopen it. A cold entry waits for the hydration the
  route already runs before it hands the slot over.
- **Ignored without an error:** a value that isn't a story override
  target, or a slot with no row in the draft; the tab still opens (C6).
- On phone the tab opens as its pushed pane, as `?tab=` does today.
- `?tab=models` with no `slot`, and `?tab=memory` from the embedder fix,
  keep working (C6).

### The reader's fix actions and the wizard's link

Every link below is C6's; `<slot>` is the agent the failure names.

| Action               | Raised by                                                                                                                                                                                                                                 | Link                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `Fix profile`        | `profile-missing`, `provider-missing` on any slot (R8's amendment), `tool-calling-off`, `no-model-selected` (7.3); a reply cut off at `max-output` or `unknown`, on a failure entry or an `ai_reply` notice; a provider's capability hint | `/settings?tab=profiles&slot=<slot>`               |
| `Assign profile`     | `no-profile-assigned`                                                                                                                                                                                                                     | `/settings?tab=profiles&slot=<slot>`               |
| `Fix story override` | `override-provider-missing`, and every `Fix profile` when the story overrides the slot now                                                                                                                                                | `/story-settings/<storyId>?tab=models&slot=<slot>` |
| `Set up in Settings` | the wizard's assist with no usable `wizard-assist` model, a provider stored                                                                                                                                                               | `/settings?tab=profiles&slot=wizard-assist`        |
| `Set up in Settings` | the same, no provider stored                                                                                                                                                                                                              | `/settings?tab=providers&add=1`                    |

- **A missing provider reads `Fix profile`** (R8, amended at the canon
  batch, 2026-12-03): `FIX_LABEL` (`system-entry-actions.tsx:124-130`)
  maps `provider-missing` to `Fix profile` in place of `Fix default`,
  and the `fixDefault` locale key goes. It pushes the failing slot
  (C6) and, like every `Fix profile`, reads `Fix story override` when
  the story overrides the slot now; a slot the story overrode at the
  failure fails `override-provider-missing` instead.
- **The slot.** A system entry's is `profileFixSlot(failure)`
  (`system-entry-actions.tsx:563`): the persisted `systemFailure.target`,
  else a pass's `classifier`, a close's `lore-mgmt`, else `narrative`.
  The suggestion strip's config failure names `suggestion`
  (`app/reader-composer/[branchId].tsx:507-512`); the cut-off notice names
  `narrative` (`:1895-1900`). `useConfigFixAction` and
  `useProfileFixAction` take the slot, and `PROFILE_SETTINGS_ROUTE` (7.4's
  rename of `PROVIDER_SETTINGS_ROUTE`, `system-entry-actions.tsx:137`) goes.
- **The builders (C6).** Every link comes from C6's one module,
  `components/app-settings/settings-links.ts`, which 7.4 creates. This
  slice imports 7.11's `slot` builder, 7.4's `add=1` builder and 7.7's
  `edit=window` builder, and adds only two: the wizard's chooser (below)
  and the Story Settings link's builder (above). No emitter writes a
  link by hand.
- **The fix follows the slot, not the model.** Per
  [Whose setting it was](../../../../generation-pipeline.md#cut-off-replies)
  and C9, `Fix profile` needs no record of the model: it follows the
  failure's slot as the slot stands when the surface renders. It never
  reads C9's persisted `modelRef`, which routes `Set window` (7.7).
- **`Fix profile` on an `unknown` cut-off stays**, with and without the
  max output the reply fell short of, as canon has it. It now lands on the
  slot's profile card, which holds the max output and the model both; the
  roadmap's revisit of 2026-10-27 noted that only another model helps a
  cut short of the max output, and the card is where the model changes
  (Open questions).
- **Unguarded (C4).** App Settings is pushed with `router.push` and Story
  Settings navigated to with `router.navigate`, neither through
  `guardLeave`. 7.15 takes the guard and the hook parameter that carries
  it off today's fix actions (C4, C11), and has landed when this slice
  starts; every push this slice writes stays off it. The reader's own
  dispatch gating
  around a fix press (`guardEdit` in `handleFixCutOff` and the system
  entry's handler) stays.
- **The wizard (C6).** The three `onSetupAssist` callbacks
  (`app/wizard.tsx:397-402`) push the link the wizard's chooser returns,
  reading the app settings store at press time: 7.11's `slot` builder's
  `wizard-assist` link when a provider is stored, 7.4's `add=1` link
  when none is, since Assignments
  offers nothing to do without one. Reading at press, not at render,
  keeps the choice right after the user adds a provider and comes back.
  The embed-failure button's `/settings?tab=memory` (`:424`) stays.
- `Set window` on every reader surface is 7.7's, and the hooks' handling
  of it is left as 7.7 leaves it.

### The model picker

`components/compounds/provider-model-picker.tsx` and the source builder
its hosts use.

- **Capabilities through C2's merge.** `providerSources`, which 7.11
  moves from `models-panel-state.ts:55` to
  `components/compounds/provider-model-picker-sources.ts`, gives each
  listed model and each custom id the capabilities
  `resolveModelCapabilities` returns, overrides merged. An override of
  `false` hides a detected icon, and a custom id the user flagged shows
  its icons. The trigger reads the same source.
- **Embedding models aren't offered (R26).** Every host of the picker
  fills a generation slot. A model whose resolved `embedding` capability
  (C2's merge) is `true`, the rule that puts it in App Settings'
  Embedding section (7.7), stays in its source marked not offered (a
  flag on its `ModelEntry`, absent meaning offered), so:
  - the provider sections, the Favorites section and search list no
    such row; a favourite naming one is skipped, not drawn as a broken
    favourite (App Settings' Embedding rows carry a star, 7.7);
  - the trigger and its broken mark still read every entry, so a
    profile or override stored on an embedding model before this slice
    shows that model as its value, not `⚠`. The broken mark stays on
    C10's exported fetched-list predicate, which 7.11's
    `hasFetchedList` carries into the source, the same predicate 7.11's
    card error states (`profileProblemsOf`) read, so a card and its
    picker agree (C10);
  - an id typed in the custom-add composer is the user's explicit
    pick and goes through as it does today.

  An override of `embedding: false` brings a detected embedding model
  back, as it moves the row to Text in App Settings.

- **The structured-output glyph.** Structured output is drawn with the
  gear canon names (`⚙`), the icon App Settings' structured-output badge
  uses (7.7), not `Wrench` (`provider-model-picker.tsx:116`), which those
  badges use for tool calling.
- **Broken-state scroll.** `initialScrollRowId` is the value's own row
  when the list holds it (`:567`); otherwise its provider's first
  provider-section row, which covers `model-not-in-catalog`, a value the
  list doesn't offer (R26) and one on a provider with no fetched list
  by C10's predicate (7.11's `hasFetchedList`: after `Clear model cache`,
  or with only a probed entry cached); otherwise, on `provider-missing` or a
  provider listing no row, it is omitted and the list opens at the top.
  The choice is a pure helper.
- **Force-close.** The picker drives the substrate's controlled `open`
  (`components/ui/searchable-overlay-list.tsx:87-88`) and closes it when
  `disabled` turns true while it is open, through the substrate's normal
  dismiss, so focus and the phone Sheet settle as on any close. Hosts pass
  `disabled` as today; no new prop.
- **Section refresh.** Each provider section's header shows `(N)`, its
  visible-row count, and, when the host passes `onRefreshProvider`
  (declared at `:55`, unused today), a `⋯` whose menu holds
  `Refresh fetch ↻`. The menu opens as a Popover on every tier, never a
  Sheet over the picker's own Sheet. Pressing calls
  `onRefreshProvider(providerId)`, and when the refreshed list arrives
  the list re-anchors to the top of that provider's section; if the
  substrate can't re-anchor an open list, this slice adds the smallest
  seam that can (a scroll request the substrate honours once). The
  Favorites header has no `⋯`.
- **The refresh is the form's.** 7.11's form reads the providers from
  the store and builds the picker's sources itself, so it, not each host,
  passes the picker an `onRefreshProvider` running the stored-provider
  refresh the provider card's control runs (7.4's, storing through C2's
  catalog-store writer). Story Settings' override rows and the profile
  cards get the `⋯` through it. A failure toasts the failure's kind.

### What this slice adds to 7.11's form

7.11's `ModelSettingsForm` already takes the owner, a `ModelSettingsDraft`
and `onChange`, `onSetWindow`, a `settingsWrapper` for the host's
collapsible block, and `disabled` with its reason, and its draft helpers
return the invalid reason. This slice adds only the picker's
`onRefreshProvider` (above), without changing what a profile card
renders. If 7.11 ships without any of the props named here, this slice
adds that one the same way.

### Provider deletion

Canon designs it whole
([app-settings.md → Provider menu](../../../../ui/screens/app-settings/app-settings.md#provider-menu-),
[Default provider](../../../../ui/screens/app-settings/app-settings.md#default-provider),
[data-model.md → App settings storage](../../../../data-model.md#app-settings-storage)):
deleting is refused while an active default or an active embedder
points at the provider, and otherwise removes the provider alone,
leaving every reference to it as data that fails at next use. C2 names
the inspector and the writer as this slice's, built with the dialogs
that call them. Deleting writes at once and is never part of the
Providers session (C3, R4).

**The inspector.** `inspectProviderDeletion(providerId, db)` in
`lib/actions/settings/provider-deletion.ts`, exported through the
`lib/actions` barrel, reads only. It returns `missing` when no stored
provider has the id; otherwise the blockers, or with none, the impact.

- **Blockers**, every one that holds:
  - the provider is `default_provider_id`;
  - it is `embedding_provider_id` while the app's default backend is
    `provider`: the stored `defaultStorySettings.embeddingBackend`, which
    is partial, so an absent key reads as the code default `local`
    (`lib/db/stories/story-settings-defaults.ts:31`) and doesn't block;
  - the non-draft stories (`active` or `archived`) whose settings have
    `embeddingBackend` `provider` and a matching `embedding_provider_id`,
    each with its id and title. A story whose `embedding_swap_provider_id`
    alone names the provider doesn't block.
- **Impact:** the profiles whose `modelRef.providerId` names it, the
  narrative profile included and unset profiles not; and the non-draft
  stories with any `STORY_OVERRIDE_TARGETS` slot in `settings.models` on
  it, each once. The hidden `translation` and `retrieval` slots count
  too, since their stored rows stay visible (R12).
- **One scan** reads the stories for both, as canon gives it:
  `WHERE status <> 'draft' AND settings IS NOT NULL`, ordered by
  `COALESCE(last_opened_at, updated_at) DESC, updated_at DESC, id ASC`.
  The raw `settings` JSON is read with plain property guards, so a
  malformed blob degrades to "no blocker, no override" and never fails
  the inspection. The cut to three titles and `Untitled story` are the
  dialog's.

**The writer.** `deleteProvider(providerId, ctx)` in the same file.

- It runs the inspection first: `missing` and `blocked` (with the
  blockers) return without writing.
- It then removes only the provider's element from
  `app_settings.providers`, by id in SQL (`json-write.ts`'s style; a
  `json()` around any subquery result, per the lesson above). `profiles`,
  `assignments`, `default_provider_id`, `embedding_provider_id` and
  every story's settings are left as they are.
- **The in-batch guard.** The inspection's reads are awaited, so a
  blocker can land between them and the write, such as a swap committing
  a story onto this provider in the background. The statement sets
  `providers` to `NULL` when any of the three blockers holds, read in
  SQL by the same rules (an absent backend key not blocking) in the same
  batch, which fails the column's `NOT NULL` and rolls the batch back, as
  `deleteBranch` guards its title
  (`lib/actions/stories/delete-branch.ts:93-101`). The story blocker's
  SQL tests `json_valid(settings)` before `json_extract`. On that
  failure the writer inspects again and returns `blocked` with what it
  finds; a constraint failure whose second inspection finds no blocker
  is thrown, not reported as blocked.
- It rehydrates the store through 7.3's shared persist path, as every
  settings write must (C2). It returns `deleted`, `blocked` with the
  blockers, or `missing`. A re-read that fails after the batch committed
  throws `AppSettingsStaleStoreError`, as every immediate writer does
  (C2); the provider is gone, so the dialog treats it as deleted
  (below).
- A run in flight keeps its snapshot's provider (C4) and finishes; the
  next run on a profile or override naming the provider fails
  `provider-missing` or `override-provider-missing` at pre-flight, as
  canon has it.

**The dialogs.** `components/app-settings/provider-delete-dialog.tsx`,
two [AlertDialog](../../../../ui/patterns/alert-dialog.md#alertdialog-pattern)
shapes picked by a pure copy builder from the inspection and the
provider's display name, with plurals through i18n:

- **Blocker** (one `OK`): every blocker, as a bulleted list inside
  `AlertDialogDescription` when there are several. The default provider
  points at App Settings → Providers → Default, the app's embedder at
  App Settings → Memory, the stories' embedders at Story Settings →
  Memory, naming up to three stories in the inspection's order,
  `+<K> more` for the rest and `Untitled story` for a blank title. No
  "fix this for me" action.
- **Confirm with impact:** title `Delete provider "<displayName>"?`,
  destructive `Delete provider`, `Cancel` focused by default. The body
  lists, omitting a zero, `<N> model profile(s)` (their model selection
  will fail at next use) and `<M> story / stories` with model overrides,
  named as above (their overridden slots will fail at next use). Both
  zero reads `This can't be undone.`
- **Confirm** calls `deleteProvider` with the dialog `busy`
  ([Busy](../../../../ui/patterns/alert-dialog.md#busy)): both buttons
  disabled and Escape ignored while it runs. `blocked` turns the dialog
  into the blocker for what the writer found. A thrown failure keeps the
  dialog open with an inline line and both buttons live. `deleted` and
  `missing` close it. `AppSettingsStaleStoreError` closes it too, with
  C2's "saved, but the app's copy is stale" notice, never a failure: a
  user told the delete failed would try it again on a provider that is
  gone.

**The menu item.** `Remove` joins the provider card's `⋯` menu after
the items 7.4 builds, in the destructive tone, on every card. Pressing
it runs `inspectProviderDeletion` and opens the dialog its result picks;
a failed inspection toasts and logs and opens nothing. The menu closes
on the press, so the dialog opens over nothing; if 7.4's menu stays open
under it, the dialog passes `aboveOpenPopover`
([Over an open Popover](../../../../ui/patterns/alert-dialog.md#over-an-open-popover)).

**The deleted card's unsaved edits leave the Providers session.** C3
keeps a draft naming a provider no longer stored dirty with an invalid
reason, on purpose, so a vanished provider is never written back
silently. A provider this flow deleted is the exception: on `deleted`
(or `AppSettingsStaleStoreError`) the handler calls 7.4's
discard-by-provider-id with the deleted provider's id (C3), so the save
bar stops counting the card and the tab's next Save writes nothing for
that id. Every section on a card registers with its provider's id,
7.12's batch limit included (C3), so the one call takes them all; this
slice enumerates no sections. `blocked`, a failure and `Cancel` keep
the draft, and another card's draft is never touched.

### Canon edits its PR makes

- `story-settings.md → An override row`: "thinking's visibility follows
  the new model's capability" reads reasoning's (R3's canon list misses
  this site); `Fix story override`'s link carries the slot
  (`?tab=models&slot=<agent>`) and is consumed once.
- `story-settings.md → Agent overrides`: the `+ Add override` list drops
  `translation` and `retrieval` until a pipeline reads them, if the R12
  canon pass left this list as it is.
- `provider-model-picker.md → Trigger`: under Disabled state, the picker
  closes itself when `disabled` turns true while it is open.
- `provider-model-picker.md → Sections + rows`: the `⋯` menu opens as a
  Popover on every tier, never a Sheet; `Refresh fetch` stores through the
  provider's catalog writer.
- `provider-model-picker.md → API` and `→ Edge states`: a row's
  capabilities are the merged ones; a custom-added model shows what the
  user set on it in Providers, blank otherwise; `ModelEntry` carries the
  not-offered mark R26's rule uses, and a stored value on a model not
  offered shows as a plain value, if the R26 canon pass left either out.
- `wizard.md → No provider configured`: `[Set up in Settings]` opens App
  Settings · Profiles at the `wizard-assist` slot, or Providers' add
  step when no provider is stored.
- `reader-composer.md → Transient pipeline failures`: the narrative
  profile's and an assigned agent profile's `provider missing` rows read
  `Fix profile` (R8's amendment), landing on the failing slot's
  profile; the `Agent default model's provider missing` row goes, since
  the resolver walks override, assignment and profile and has no
  per-agent default model (`lib/ai/resolve-model.ts:71-100`). The
  canon batch made both edits; check, don't redo.
- `app-settings.md → Provider menu (⋯)`: a removed provider's unsaved
  card edits leave the Providers session with it, if the R4 canon pass
  left this out.

### Stories, inventory and hygiene

- `components/story-settings/models-panel.stories.tsx`: the comment
  "unseen until M7.1's form" (`:234`) goes; `AddOverrideOffersStoryAgentsOnly`
  asserts the two hidden agents absent; new plays per Acceptance criteria.
- `components/compounds/provider-model-picker.stories.tsx`: the plays
  canon's Storybook list names for the broken triggers, and new ones for
  force-close, section refresh and the embedding filter.
- `components/app-settings/provider-delete-dialog.stories.tsx` (new):
  both dialogs and their states, at desktop and `phone390`.
- `docs/ui/component-inventory.md`: the `ProviderModelPicker` row gains
  force-close, section refresh, merged capabilities and the embedding
  filter; a shipped row for the provider delete dialog; the
  `ModelSettingsForm` row names Story Settings' override rows as a host if
  7.11 left that out.

## Scope: out

- The model settings form itself, its fields, its validation and its
  window line ([Slice 7.11](./11-profiles-model-settings-form.md)); this
  slice mounts it and adds only what a host needs (above).
- The Profiles landings: resolving `slot` to a profile card or the
  Assignments row, `profileId`, the narrative card
  ([Slice 7.11](./11-profiles-model-settings-form.md), C6).
- `Set window` on the reader's surfaces, its landing, its builder, and
  the persisted `modelRef`
  ([Slice 7.7](./07-model-lists-capability-editors.md), C6, C9); this
  slice emits the link from an override row's window line only.
- The Profiles `slot` and `profileId` builders and their landings
  ([Slice 7.11](./11-profiles-model-settings-form.md), C6); this slice
  imports the `slot` builder.
- Profile deletion: `deleteProfile`
  ([Slice 7.3](./03-settings-write-layer.md)) and its dialog on the
  profile card ([Slice 7.11](./11-profiles-model-settings-form.md)).
- The provider card itself, its other `⋯` items (Rename,
  `Set as default`, `Clear model cache`), the Providers session and its
  invalid-draft rule, and the `add=1` landing
  ([Slice 7.4](./04-app-settings-shell-session.md), C3, C6).
- What a deleted provider surfaces afterwards: the profile cards'
  `Provider missing` state
  ([Slice 7.11](./11-profiles-model-settings-form.md)) and the story
  list's banner ([Slice 7.13](./13-onboarding-banners.md)). The broken
  override row on Story Settings · Models is this slice's (above).
- Clearing a blocker: the Memory tab's default-embedder card
  ([Slice 7.12](./12-provider-embedding-embedder-block.md)), a story's
  embedder swap (shipped) and Story Settings' embedder block
  ([Slice 7.16](./16-story-embedder-block.md)). The blocker dialog only
  points at them.
- The Providers session's discard-by-provider-id
  ([Slice 7.4](./04-app-settings-shell-session.md), C3); this slice
  calls it.
- The embedding batch-limit field on the provider card
  ([Slice 7.12](./12-provider-embedding-embedder-block.md)); it registers
  under its provider's id, so the discard takes it (C3).
- The capability badges and their override writers
  ([Slice 7.7](./07-model-lists-capability-editors.md),
  [Slice 7.3](./03-settings-write-layer.md)).
- The favourites and custom-id writers and the move of this panel's two
  whole-array callers onto them
  ([Slice 7.3](./03-settings-write-layer.md), C2).
- The `no-model-selected` kind, its reader copy and its sentinel copy
  ([Slice 7.3](./03-settings-write-layer.md)); this slice only retargets
  its fix.
- Retargeting the reader's config fix links and the wizard's link to
  `tab=profiles` ([Slice 7.4](./04-app-settings-shell-session.md), C3);
  this slice adds the slot.
- Removing the story-leave guard from today's fix actions, the
  pop check's step-past set, the run's settings snapshot and
  `Open App Settings` in the Actions menu
  ([Slice 7.15](./15-run-settings-leave-rule.md), C4).
- The story list's banner and its links
  ([Slice 7.13](./13-onboarding-banners.md)).
- The Chapter close segments on the `lore-mgmt` override (Milestone 7c's
  close slice).
- Story Settings' save scope and its other tabs (Milestone 7c).
- What an override's settings send: `customJson`, the reasoning level and
  native structured output on the wire
  ([Slice 7.6](./06-provider-adapters.md), C5).
- Moving the picker's sources out of `models-panel-state.ts`
  ([Slice 7.11](./11-profiles-model-settings-form.md)); this slice changes
  what the builder reads, wherever it sits.

## Acceptance criteria

The override form:

1. Each override row renders the form for its owner: the narrative row
   shows no structured-output control, an agent's row shows one
   (`components/story-settings/models-panel.stories.tsx`, a play each).
2. A stored override renders collapsed with the summary line; a model
   picked on a slot with no override opens its block with the copied
   values; `×` then a new pick opens it again; Discard removes the created
   row and its open state (stories plays).
3. The summary reads `temp 0.8 · max 4,096 · timeout default` for those
   values, `default` for each unset one, and a set timeout in seconds
   (`components/story-settings/models-panel-state.test.ts`).
4. Changing one setting on one row marks that slot's label dirty and no
   other; Save commits `models` with the change, and unsetting a field
   commits an override without that key (stories plays asserting
   `onCommit`'s payload).
5. Re-picking a model keeps every stored setting; on a model whose
   reasoning capability resolves off, the reasoning control hides and Save
   still commits the stored level (stories play).
6. A row whose custom JSON doesn't parse makes Save refuse with a reason
   naming the slot, and nothing commits (stories play).
7. With the panel `disabled`, the form's controls are disabled with the
   reason, and an open picker closes (stories play).
8. With the surface dirty, the window line's `Set window` raises the
   Unsaved changes dialog before it navigates; clean, it navigates at once
   (stories play with the session provider, or a component test of the
   host wrapper).
9. `+ Add override` offers `classifier`, `suggestion` and `lore-mgmt`
   only; a story storing a `translation` override renders that row with
   its `×` (`models-panel-state.test.ts` for `availableAgents`, stories
   play for the row).

The `slot` landing:

10. `?tab=models&slot=classifier` on a story overriding `classifier`
    opens the Models tab with that row's block open and scrolled into
    view; `slot` is gone from the params afterwards, and leaving the tab
    and coming back leaves the row as the user left it (the landing
    parser's test, for example `components/story-settings/tabs.test.ts`,
    and a stories play driving the panel's landing prop). The switch
    goes through the route's one tab-select function with its slot and
    no guard in front of it, and `ModelsPanel` receives the slot only
    while Models is the shown tab (review check against the diff).
11. An unknown `slot`, or a slot with no row, opens the tab and raises no
    error (the parser's test).
12. Through the UI, a story with a narrative override and a reply cut
    off before any text offers `Fix story override`; pressing it lands on
    Story Settings · Models with the narrative row's settings open, with
    no story-leave dialog (`e2e/tests/story-settings-models.spec.ts`).

The reader's fix actions:

13. For each reader row of the fix-action table, the hook pushes exactly
    that link, under that row's label (a `provider-missing` failure
    reads `Fix profile`, and the `fixDefault` locale key is gone), for a
    failure naming `narrative`, `classifier` and `lore-mgmt`, a missing
    provider's `Fix profile` included,
    and for an entry with no target (a pass's, a close's, a turn's)
    (`components/reader/system-entry-actions.test.tsx`, the
    `useConfigFixAction`, `useProfileFixAction` and
    `useSystemEntryActions` blocks).
14. With the story overriding the slot, each `Fix profile` reads
    `Fix story override` and navigates to the Story Settings link with
    that slot, a missing provider's included; `Assign profile` doesn't
    follow the override (same test file).
15. The suggestion strip's config failure links `slot=suggestion`, and
    the `ai_reply` cut-off notice's fix links `slot=narrative` (same test
    file, driving the hooks as the reader calls them).
16. An `unknown` cut-off offers `Fix profile` with and without a
    `maxOutput`, on a failure entry and on the notice; `window`,
    `interrupted` and `content-filter` offer none (same test file).
17. No fix action takes or calls the story-leave guard:
    `grep -n "LeaveStory\|leaveStory" components/reader/system-entry-actions.tsx`
    finds nothing, and each hook test asserts the push or navigate on the
    first press, with no guard callback in reach.
18. Through the UI, `Fix profile` on a reply cut off before any text
    lands on App Settings · Profiles at the narrative profile's card with
    no story-leave dialog, and Back returns to the reader with the entry in
    place (`e2e/tests/reader-failure-retry.spec.ts`).
19. `grep -rn "PROFILE_SETTINGS_ROUTE" components app` and
    `grep -n "settingsTabHref('profiles')" app/wizard.tsx` find nothing; the
    wizard's three callbacks push what the wizard's chooser returns,
    whose test in `components/app-settings/settings-links.test.ts` pins
    `/settings?tab=profiles&slot=wizard-assist` with a provider stored
    and `/settings?tab=providers&add=1` with none, and the Story
    Settings link's builder's test beside it pins its encoded ids. The
    chooser calls 7.11's `slot` builder and 7.4's `add=1` builder and
    holds no link literal of its own, so the module keeps one builder
    per C6 row. In the dev app,
    `Set up in Settings` from the wizard's assist overlay with no provider
    stored opens Providers with the add picker open (noted in the PR).

The model picker:

20. With a model detected as reasoning and structured and an override of
    `structuredOutput: false`, the source carries reasoning only; a custom
    id with an override of `reasoning: true` carries it
    (`components/compounds/provider-model-picker-sources.test.ts`, or
    wherever 7.11 moved `providerSources`' tests).
21. Structured output renders with the gear icon and no `Wrench` import
    remains in the picker (`grep -n "Wrench" components/compounds/provider-model-picker.tsx`
    finds nothing), and a `Default` play finds the structured-output icon
    on a structured model's row through the label or test id the icon
    gains.
22. A `model-not-in-catalog` value on a non-first provider opens scrolled
    to that provider's first row; one on a provider with no models opens
    at the top; a `provider-missing` value opens at the top
    (`provider-model-picker.stories.tsx`, `BrokenTriggerModelNotInCatalog`
    and `BrokenTriggerProviderMissing` plays, and a unit test of the
    helper). The helper's test also pins a healthy value on its own row,
    and a value the list doesn't offer (R26) or whose provider has no
    fetched list on that provider's first row.
23. Opened, then `disabled` set true, the picker's dialog closes, the
    value is unchanged, and the trigger can't reopen it; set false again,
    it opens (`provider-model-picker.stories.tsx`, `Disabled` play).
24. Each provider header shows its visible-row count, which follows a
    filter; with `onRefreshProvider`, its `⋯` menu's `Refresh fetch` calls
    it with that provider's id and the list re-anchors to that section's
    top when the source changes; without it, no `⋯` renders
    (`provider-model-picker.stories.tsx`, plays at desktop and
    `phone390`). The form passes it: the `⋯` renders on an override row's
    picker and on a profile card's (a play in 7.11's form stories).
25. With a model detected as embedding, a source marks it not offered,
    and an override of `embedding: false` marks it offered; a custom id
    with an override of `embedding: true` is not offered
    (`provider-model-picker-sources.test.ts`). In the picker, such a
    model has no row in its provider's section, in Favorites while
    starred, or under a search for its id; a value naming it renders as
    a plain value without `⚠`; a typed custom-add of its id still
    commits it (`provider-model-picker.stories.tsx`, an
    `EmbeddingModelsNotOffered` play).

Provider deletion:

26. `lib/actions/settings/provider-deletion.test.ts` (new), on a test
    database: each blocker fires alone (the default; the app embedder
    while `defaultStorySettings.embeddingBackend` is `provider`, and not
    while it is `local` or absent; an `active` and an `archived` story
    embedding through it). A `draft` story and a story whose
    `embedding_swap_provider_id` alone names the provider don't block.
    The impact lists the profiles on the provider (an unset one not) and
    the stories with an override on it, each story once, a `translation`
    override counting, in the scan's order with `last_opened_at` unset
    on one; a story whose settings are malformed JSON neither blocks nor
    throws; an unknown id returns `missing`.
27. Same file: `deleteProvider` removes the element, the store no longer
    holds it, and `profiles`, `assignments`, `default_provider_id`,
    `embedding_provider_id` and every story's settings are byte-identical.
    A blocker written after the writer's own inspection (a test ctx whose
    `runInTransaction` writes it first) returns `blocked` with the row
    unchanged, and removing the in-batch guard turns that test red. A
    batch that fails while no blocker holds makes the writer throw, not
    return `blocked`.
28. `components/app-settings/provider-delete-dialog.test.ts` (new), on
    the copy builder: five stories name three and `+2 more` in the
    inspection's order; a blank title reads `Untitled story`; several
    blockers yield one list; a zero count's bullet is absent; both zero
    yields `This can't be undone.`; one profile and one story read
    singular.
29. `provider-delete-dialog.stories.tsx`, plays at desktop and
    `phone390`: the blocker shows `OK` alone; the confirm focuses
    `Cancel`; `Delete provider` disables both buttons while pending and
    ignores Escape; a thrown failure shows the inline line with both
    buttons live; a `blocked` result on confirm turns the dialog into the
    blocker.
30. The deleted card's draft: in the Providers panel's stories or a
    component test of the menu handler, with drafts on two cards,
    deleting one card's provider calls 7.4's discard with that id,
    leaves the other card's draft dirty and the deleted one counted
    nowhere; if 7.12 has landed, a dirty batch limit on the deleted card
    is gone too. `blocked` and `Cancel` keep the draft; a writer throwing
    `AppSettingsStaleStoreError` closes the dialog with the stale notice,
    discards the draft and shows no failure; a failed inspection toasts
    and opens no dialog. Skipping the discard makes the tab's Save refuse
    with C3's invalid reason, which turns the test red.
31. Through the UI, `Remove` on the default provider shows the blocker
    with `OK` alone, and `app_settings.providers` is unchanged after it
    (`e2e/tests/app-settings-providers.spec.ts`, 7.4's spec, extended).
32. Through the UI, on a second provider added through the add step,
    `Remove` asks first; `Cancel` keeps its row; `Delete provider`
    removes it from `app_settings.providers` with `profiles` byte-equal,
    and the card leaves the list (same spec: the Definition of done's
    "deleting one asks first").
33. Through the UI, with a key typed on the second provider's card,
    deleting that provider leaves no save bar, and opening Profiles
    raises no unsaved-changes dialog (same spec).

Canon and hygiene:

34. The canon edits listed under Scope: in are in the PR, "M7.1" no
    longer appears in `models-panel.stories.tsx`, and `pnpm lint:docs`
    passes.
35. Every new chrome string goes through `t()`; `pnpm lint`,
    `pnpm typecheck`, `pnpm format:check`, `pnpm compiler:check` and
    `pnpm test:run` pass.

36. If [Slice
    7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)'s
    form task has landed ([Milestone 7c →
    C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)):
    `model-settings-form.tsx` keeps its Chapter close segments and note
    beside this slice's `onRefreshProvider`, the form's stories keep
    7c.5's plays beside this slice's, and a play on the override rows
    shows the segments on the `lore-mgmt` row and none on the
    `classifier` row. If [Slice
    7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
    has landed: the override row's `onSetWindow` is the function
    `useSetWindowPush()` (`components/story-settings/set-window.ts`)
    returns, the row holds no inline push of the link (review check
    against the diff), and criterion 8 passes unedited. If [Slice
    7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
    or 7c.8 has landed: the Story Settings route's Memory branch keeps
    their props (7c.3's `recordSlot` and `statusSlot`, 7c.8's
    `budgetsSummary` and its read of the shown tab) beside this slice's
    `slot` read and Models branch, and their route tests and stories
    pass unedited.

## Tests

- **Unit (vitest, `--project unit`).**
  `components/reader/system-entry-actions.test.tsx`: the fix-action table
  by kind, slot and override, the strip and notice slots, the `unknown`
  cut-off, the absence of a guard. `components/story-settings/models-panel-state.test.ts`:
  the summary line and `availableAgents` without the hidden agents.
  `providerSources` through the merge and the not-offered mark, with
  C2's `resolveModelCapabilities` on a fixture provider, beside the
  builder 7.11 moved. The landing parser's test beside it. The wizard's
  chooser and the Story Settings link's builder in the C6 builders'
  test (`components/app-settings/settings-links.test.ts`, 7.4's module);
  7.11's `slot` builder keeps its own test there. The picker's
  scroll-anchor helper. `lib/actions/settings/provider-deletion.test.ts`
  on a test database for the inspector and the writer, and the dialog's
  copy builder. Each expectation is a literal, never read from the
  constant under test.
- **Mutation checks.** Green isn't covered in this repo. Mutate, see
  red, restore by copying the file aside, never `git stash`: the
  sources builder reading `cachedModels` directly again (criterion 20);
  the not-offered mark ignored by the list (25); the in-batch guard
  removed (27); the draft discard skipped (30).
- **Component (Storybook, `storybook` project under `pnpm test:run`).**
  `models-panel.stories.tsx` for criteria 1 to 10 at desktop and
  `phone390`; `provider-model-picker.stories.tsx` for 21 to 25;
  `provider-delete-dialog.stories.tsx` for 29, and the Providers panel's
  stories or a component test for 30. CI runs these plays several times
  slower than locally, so a play waits on state, never on a fixed delay.
- **E2E (desktop).** `e2e/tests/story-settings-models.spec.ts` gains a
  custom JSON key (for example `seed`) set in the narrative override's
  form, saved, and found in the next narrative request body the mock
  receives (C5 merges it), then the `Fix story override` landing
  (criterion 12) on the same launch. `e2e/tests/reader-failure-retry.spec.ts`
  gains the `Fix profile` landing (criterion 18) before its existing
  Retry. 7.4's `e2e/tests/app-settings-providers.spec.ts` gains the
  deletion cases (criteria 31 to 33), on the second provider its own add
  test writes or one this slice adds the same way. Each asserts the
  request or the database where one carries the fact, and role
  selectors through `t()` for the landing and the dialogs; a renderer
  edit needs `pnpm build:web` before a run means anything.
- **Device.** On the slot AVD, never blocking: a `Fix profile` press
  lands on Profiles, and `Remove` on a provider card opens the confirm
  on the phone tier. A picker open on an override row closing when a
  chained pass starts can't be reached in the app: the run gate holds
  from Send through the chain, and the one run Story Settings starts
  (`Close chapter`, from its Actions menu) needs a press outside the
  picker, which closes it first. A device check would
  need a temporary, uncommitted trigger that flips `disabled` on the
  dev route's picker (`app/dev/provider-model-picker.tsx`).

## Open questions

None open. Each question this doc carried was decided during the run;
the answers are in [Implementation notes](#implementation-notes).

## Implementation notes

Decided at planning or during the run (developer), unless a line says
otherwise.

### Developer decisions

- **Section refresh is a direct `↻`.** Each provider section header in
  the picker carries a `↻` button named `Refresh <provider>`, with no
  `⋯` menu and no Popover. Criterion 24's `⋯` menu and its `Refresh
fetch` read `↻` in what shipped, and the picker's canon changed with
  it.
- **A session-created override judges against its creation copy.**
  `parseDraft`'s `stored` argument for a row this session created is
  the copy made at creation (`baseline` in
  `components/story-settings/models-panel-state.ts`); after `×` and a
  new pick it is the fresh copy. Only a field the user changed can
  refuse the save, so a copied out-of-bounds value doesn't.
- **`Fix profile` on `translation` or `retrieval`** has no Assignments
  row to land on, so it links to `/settings?tab=profiles` with no
  landing (`profilesLinkSlotOf` returns null). `Fix story override` on
  those slots is unchanged.
- **`Fix profile` on an `unknown` cut-off stays**, with and without a
  `maxOutput`: it lands on the profile card, which holds both the
  model and the max output. This closes the 2026-10-27 revisit as
  kept.
- **A delete racing an embedder pick.** `commitProviderEmbedderDefault`'s
  normal path writes the default in one batch that the row refuses
  unless the provider still holds the probed dimension at the probed
  endpoint (`heldDimensionCommitOps` in
  `lib/actions/settings/embedder.ts`). A refused batch writes nothing
  and returns `PROVIDER_REMOVED` (the provider is gone) or
  `PROVIDER_CHANGED` (its endpoint or dimension moved). DEVELOPER, in
  the developer's words "Q89 = A".
- **A swap's final write refuses a removed provider.** Phase 2's flip
  batch in `lib/embedder-swap/engine.ts` runs through
  `runProviderGuardedBatch` (`lib/db/app-settings/provider-stored-ops.ts`)
  when the target is provider-backed: it leads the batch with
  `providerStoredGuardOp`, so a delete landing during the final batch
  rolls the flip back whole, then re-reads the row, never the error
  text, and throws the writer's refusal, here
  `SwapProviderRemovedError`: the marker stays, the resume pre-flight
  reads it as unresolvable and `Cancel switch` cleans up, and the toast
  reads as a `no-provider` config failure. A failure while the provider
  is still stored rethrows as is. This overturns the slice's earlier
  "adds no swap guard" stance. Unit-tested on a test DB, not driven on
  the dev app. DEVELOPER, in the developer's words "Q93/94: 1".
- **Wizard Finish's creation batch refuses a removed provider.**
  `createStoryWithBranch` (`lib/actions/stories/create-story.ts`)
  runs its batch through the same `runProviderGuardedBatch` when the
  story's settings say `embeddingBackend: 'provider'`, embed rows or not, so a delete
  landing between Finish's gate and the batch rolls it back whole, the
  draft and its session intact. A failed batch re-reads the row and
  throws `StoryProviderRemovedError`; Finish maps it to the existing
  `embed-blocked` gate result with reason `no-provider` (that gate's
  copy, no new string), and the next Finish reads the app's embedder
  default again. A failure while the provider is still stored, or a
  read that can't say, rethrows as is. Unit-tested on a test DB, not
  driven on the dev app. DEVELOPER, in the developer's words
  "Q93/94: 1".
- **Relabel and the settings repair refuse a removed provider; the
  other writers were swept.** `relabelModel`
  (`lib/embedder-swap/engine.ts`) runs through `runProviderGuardedBatch`
  for a provider-backed target, so a delete landing first, or a provider
  already gone, rolls back both the vec identity rewrite and the
  settings write. It throws `RelabelProviderRemovedError`, which the
  Memory block's toast reads as its target's `no-provider` (the switch
  target's existing copy; the relabel's toast subject became `target`).
  `resetStorySettings`' corrupt-blob repair guards the same way when it
  copies the app's embedder from the store, throwing
  `StorySettingsProviderRemovedError` under the existing
  `Couldn't reset this story's settings. Please try again.`; a retry
  reads the store again. A repair carrying the story's own embedder
  stays unguarded: that reference blocks the delete itself. The sweep
  of every other writer of a deletion blocker left `setDefaultProvider`
  and the latent `setEmbedderDefaults` in triage, and found no race in
  `duplicateStory` (copies a non-draft source in its own batch),
  `addProvider` (inserts the provider it defaults to), the Models save
  (overrides never block) or the swap marker (never blocks).
  Unit-tested on a test DB, not driven on the dev app. DEVELOPER, in
  the developer's words "Q95: 3".
- **The E2E claims less than criteria 12 and 18 say (provisional,
  Q90 = A).** The narrative card is the Profiles panel's first child,
  so the E2E can't tell a landing on it from opening the tab, and the
  story-leave guard only shows while the story is busy. Both specs keep
  their assertions but claim only a cross-route open, no dialog on this
  path, and Back returning to the entry. Criterion 13's unit tests
  carry the slot in the link, and criterion 17's grep and hook tests
  carry the guard's absence.

### What a later slice must remember

- **One tab-select reducer.** `selectTabState`
  (`components/story-settings/tabs.ts`) is the one select that both the
  render-time `syncTabParam` and the route's `selectTab` apply. Only
  `selectTab` and the landing's done callback call
  `navigation.setParams`, and each clears `slot`. `selectTab(id)` takes
  no slot: a link's slot arrives through the params.
  [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md)'s
  guard goes in front of that select; its doc expects "the route's one
  select … carrying the slot", and this is it.
- **`Set window` on an override row** calls `openSetWindow` inline,
  with the window-edit link, the session's `requestLeave` and
  `router.push` (`components/story-settings/models-panel.tsx`). The
  Memory tab's `Set window` this slice's scope cites doesn't exist yet;
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
  specs it.
- **Story Settings links.** `storySettingsSlotHref` joined
  `components/app-settings/settings-links.ts` and the reader's
  hand-built route went. The other hand-built `/story-settings/...`
  links are filed in [`triage.md`](../../../triage.md).
- **A capability-hinted provider error carries `target`** only when it
  is raised through the pipeline's call-error mapping
  (`lib/pipeline/call-error.ts`). Narrative's stream error
  (`lib/pipeline/definitions/per-turn.ts`) carries none, so the fix
  action falls back to `narrative`.
- **The form's props.** Planning confirmed the form's props and
  helpers against 7.11 as shipped. The form took `value`, not `draft`;
  this slice added `onRefreshProvider` and `placeholder`.
- **The Models panel's app-level writes** moved into the form's shared
  writers (`components/compounds/model-list-writes.ts`), and the
  panel's own handlers went. A stale store reports as a warning toast,
  never a failure, and the custom add's listed-id guard
  (`providerListsModel`) counts only entries a fetched list flags.
- **The row's scroll into view** is a panel-local per-slot view ref
  handed to `useSettingsPaneScroll().scrollIntoView`.

### The picker

- **Sources merge capabilities per provider** (`mergeModelCapabilities`).
  An embedding model is kept in the sources but marked not offered.
  `providerListsModel` without a fetched list counts only custom ids.
- **The `↻` busy state lives in a picker-held store**, not in the
  sections: a press then doesn't make the list's highlight-follow
  yank a searched list. `aria-busy` is always a boolean, since Android
  kept a stale ", busy" when the key was dropped. The same shape in
  `components/ui/button.tsx` and `components/reader/peek/peek-head.tsx`
  is filed in triage.
- **`scrollRequest`** (`components/ui/searchable-overlay-list.tsx`)
  names a section. The phone Sheet's version was reworked on the
  device: with sticky headers RN measures each header cell at y 0, so
  the request targets the section's first row, lands from each cell's
  own measured layout (`LayoutReportingCell`, a
  `CellRendererComponent`), and stops re-landing after the first apply
  that reads fresh layout. The row anchor (`initialScrollRowId`) still
  goes through `scrollToLocation`; triage holds that.

### The deletion writer and dialog

- **The writer** (`lib/actions/settings/provider-deletion.ts`) runs
  `runGuarded` with one `before` guard whose refusal is null. On a
  failed batch it inspects again, and returns `blocked` or rethrows.
  Its `blocked` comes from its own inspection, so the stale-reference
  question Slice 7.11 left open (a refusal whose reload fails) isn't
  this writer's; canon settles it in
  [`app-settings.md → Save session`](../../../../ui/screens/app-settings/app-settings.md#save-session)
  (the refusal reports as a failure) and the Profiles tab's dialogs
  already follow it.
- **`Remove` passes no `aboveOpenPopover`:** 7.4's `⋯` menu closes
  before its action runs.
- **A delete landing during a Save commit** leaves the deleted card's
  draft behind, dirty and invalid until Discard.
- **Criterion 28's copy test** is `provider-delete-copy.test.ts`, not
  the dialog file the criterion names: the dialog's UI stays out of
  the unit project.
- **Criterion 30's 7.12 branch.** The batch-limit section registers
  under its provider's id, so the one discard takes it;
  `use-batch-limit-drafts.test.tsx` pins it.

### Verified on the dev app

- Criterion 19: a fresh database first asks for a local embedder before
  the wizard opens; `Set up in Settings` then opened Providers with the
  add picker open.
- A swap toward a deleted provider: after `Later` and a delete,
  `Resume` was disabled with "The target's provider was removed" (the
  pre-flight's `unresolvable`), and `Cancel switch` cleans up. No crash
  and no unhandled rejection; the batch-level `EmbedderInitError`
  isn't reachable through the UI.
