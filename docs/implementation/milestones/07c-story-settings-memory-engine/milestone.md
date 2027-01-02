# Milestone 7c: Story Settings, Story Defaults and the memory engine

## Goal

Every story setting is real. Story Settings' Generation tab edits a
story's mode, narration, genre, tone and setting, and its lead field
sets the branch's lead. Its Memory tab shows what the classifier is
doing, lets the user switch piggyback and see how it fared, and says
how much of the model's window the budgets have to share. App
Settings' Story Defaults mirror those controls for new stories. Behind
the screens the memory engine's remaining switches work: a close runs
one conversation or shared tools when its profile says so, the lore
cap is a setting, a hung embedder no longer stalls a turn or a pass,
and a closed chapter's summary can be regenerated.

## Why now

These settings configure engines Milestones 3 to 6 built, and most have
had a stored value with no control since.
[Milestone 7](../07-providers-app-settings-onboarding/milestone.md)
shipped the three things the screens needed: the settings shell and its
save session (its
[C3](../07-providers-app-settings-onboarding/milestone.md#c3--the-app-settings-shell-and-its-save-session)),
the settings write operations (its
[C2](../07-providers-app-settings-onboarding/milestone.md#c2--settings-writes)),
and the shared model settings form.

## Narrative / overview

**Four engines that need no screen, then five screen slices.** The
roadmap drew eight slices. Research kept the count but moved work
between them, and the contract audit split the largest in two.

**The engine track.**

- [Slice 7c.4](./slices/04-bundled-pack-guard.md) makes CI prove that
  every bundled template names only the variables its caller supplies
  and every include is allowed. It lands early so the other slices'
  prompt edits are checked as they rebase.
- [Slice 7c.5](./slices/05-close-conversations-lore-cap.md) gives a
  chapter close its two profile switches, one conversation per part and
  shared tools, and turns the lore cap from a constant into a stored
  setting the close reads at its start.
- [Slice 7c.6](./slices/06-periodic-pass-window.md) bounds the
  description embeds a hung embedder can stall a turn or a periodic
  pass on today.
- [Slice 7c.7](./slices/07-regenerate-summary.md) adds the
  `chapter-summary-regen` run and wires the Chapter Timeline's
  `Regenerate summary` button, which has rendered disabled since Slice
  5.7.

**The screen track.**

- [Slice 7c.1](./slices/01-story-settings-per-tab-saves.md) moves Story
  Settings to one save per tab, as App Settings has. It also removes
  the two rail entries that left v1 and builds the Advanced tab.
- [Slice 7c.2](./slices/02-generation-tab-lead.md) builds the
  Generation tab on it: the definition save that nothing in the app can
  make today, the lead field, and `Set lead character…` in the Actions
  menu.
- [Slice 7c.3](./slices/03-classifier-panel-piggyback.md) builds the
  Memory tab's classifier panel: the piggyback toggle and its record,
  the status block, and `Run classifier now`.
- [Slice 7c.8](./slices/08-memory-headroom.md) puts live window
  headroom under the retrieval budgets, with its warnings and its
  `Set window` link.
- [Slice 7c.9](./slices/09-story-defaults.md) builds App Settings'
  Story Defaults last, because it mirrors sections the others build:
  the Memory mirror, Composer preferences, the Suggestion categories
  editor, and the lore cap's row.

**Six rulings at promotion shaped this.** Story Settings saves per tab
(R1). The lead writes at once, outside the save (R2). No write clears
every branch's redo stack (R3). Four bundled macros change group (R4).
The classifier's status block shows only what is stored (R5). A batch
of smaller ones is R6. Each changes canon; all but R6.6 and one part of R1,
both 7c.8's own, landed by 2026-12-04 ([C9](#c9--canon)).

Milestone 7 has shipped, and these docs read its code. Their line
numbers date from when each was written, and the code keeps moving:
find the place by the name beside the number.
[Milestone 7b](../07b-diagnostics-hub-probe/milestone.md) is built
beside this one, so its contracts are read on paper.
[C8](#c8--shared-files) lists every file two slices edit.

## Slices

- [Slice 7c.1](./slices/01-story-settings-per-tab-saves.md) — Story
  Settings on per-tab saves, the rail, the Advanced tab (C1)
- [Slice 7c.2](./slices/02-generation-tab-lead.md) — the Generation
  tab and the lead (C2)
- [Slice 7c.3](./slices/03-classifier-panel-piggyback.md) — the
  classifier panel and the piggyback record (C3)
- [Slice 7c.4](./slices/04-bundled-pack-guard.md) — the bundled pack
  guard: the variable registry and three validators (C7)
- [Slice 7c.5](./slices/05-close-conversations-lore-cap.md) — a close's
  conversations and shared tools, and the lore cap (C5)
- [Slice 7c.6](./slices/06-periodic-pass-window.md) — the reconcile
  embed bound and its breaker
- [Slice 7c.7](./slices/07-regenerate-summary.md) — the
  `Regenerate summary` run and its Timeline button (C6)
- [Slice 7c.8](./slices/08-memory-headroom.md) — memory headroom and
  budget warnings (C3)
- [Slice 7c.9](./slices/09-story-defaults.md) — Story Defaults: the
  Memory mirror, Composer, Suggestion categories, App-wide limits (C4)

## Dependency graph

```
day one:  7c.1   7c.3   7c.4   7c.5   7c.6   7c.7   7c.8

7c.1 ────────────→ 7c.2
7c.3, 7c.8 ──────→ 7c.9
7c.5 ────────────→ 7c.9      (7c.5's lore cap PR alone)

7c.1, 7c.2 ┄ 7c.3, 7c.8   (no edge: the Story Settings route, C8)
7c.3 ┄ 7c.8           (no edge: the Memory knobs' files, the route's
                       memory branch, the estimator's piggyback
                       input, C3)
7c.2 ┄ 7c.9           (no edge: the Composer controls, C4)
7c.2 ┄ 7c.7           (no edge: the Chapter Timeline route, C8)
7c.4 ┄ 7c.8           (no edge: `generation-context.ts` and its test,
                       C8)
7c.5 ┄ 7c.7           (no edge: `chapter-close-metadata.ts`, C8)
7c.6 ┄ 7c.7           (no edge: `periodic-classifier.ts`, C8)
7c.3 ┄ 7c.6           (no edge: one assertion in `per-turn.test.ts`,
                       C8)
7c.4 ┄ 7c.5, 7c.7     (no edge: a prompt edit after the guard lands
                       is declared in the registry, and 7c.4's
                       parity tests pin renders the other two
                       change, C7)
7c.5 ┄ M7b's 7b.2         (no edge: the migrations, C8)
7c.6 ┄ M7b's 7b.1, 7b.6   (no edge: one pass body, C8)
7c.7 ┄ M7b's 7b.1, 7b.3, 7b.6   (no edge: the summary type, two
                           pipeline literals, the undo copy, C6 and C8)
7c.3 ┄ M7b's 7b.1, 7b.6   (no edge: the per-turn files, C8)
7c.2 ┄ M7b's 7b.4     (no edge: the Actions menu, C8)
7c.3 ┄ 7c.7           (no edge: `per-turn.ts` and two test files, C8)
7c.8 ┄ M7b's 7b.2     (no edge: three row texts in the retrieval run,
                       C8)
7c.1, 7c.2, 7c.3, 7c.8 ┄ M7b's 7b.7   (no edge: the Story Settings
                       route's Memory branch, C8)
7c.2 ┄ M7b's 7b.9     (no edge: the reader route, C8)
7c.8 ┄ M7b's 7b.7, 7b.9   (no edge: the capture closure, C8)
```

The dotted lines name the pairs that share logic. C8 lists every
shared file, and a pair that only appends to one barrel, test table or
mount list is there and not here.

- **Day-one startable:** all but 7c.2 and 7c.9. Everything they took from
  Milestone 7 is on `main`, and none waits for a slice of Milestone 7b.
  They do share files with each other, each under a pair above.
- **7c.1 waits for nothing.** Milestone 7 left it the shared save
  session, the settings shell and the Models tab's `slot` landing, which
  the per-tab guard has to cover.
- **7c.2 follows 7c.1.** Both edit the route and the session, and the
  Generation tab's sections are the first new ones under the per-tab
  rule.
- **7c.9 follows 7c.3, 7c.5 and 7c.8** for the toggle, the cap's column
  and the budgets' summary slot. Of 7c.5 it needs the lore cap alone: the
  column, the schema key and its bounds. If 7c.5 lands as the stacked
  PRs its fallback split names, 7c.9 waits for the first.
- **7c.8 and 7c.1 share no edge.** 7c.8's headroom reads stored values
  for the other tabs. Until 7c.1 lands that ignores an unsaved change on
  another tab; after, no such change can exist.
- **Longest chains:** 7c.1 → 7c.2, and 7c.3, 7c.5 or 7c.8 → 7c.9.

## Slice contracts

Sequencing carries most of this milestone. The contracts pin what two
slices build side by side, what a later slice must not have to
rediscover, and what this milestone shares with Milestone 7b's.

### C1 — Story Settings saves per tab

Provider: [Slice 7c.1](./slices/01-story-settings-per-tab-saves.md).
Consumers: 7c.2, 7c.3, 7c.8.

Today one session covers the whole screen. Every panel stays mounted so
a draft survives a tab switch
(`components/shells/settings-shell.tsx:107-113`), the route
selects a tab with no guard (`app/story-settings/[storyId].tsx:167-173`),
and a save merges every dirty section into one write
(`components/settings/save-session-core.tsx:406-429`, the core App
Settings shares).

- **One tab is dirty at a time (R1).** A change of tab while the
  session is dirty goes through the session's leave request, which
  raises Save, Discard or Cancel and runs the change once the session is
  clean (`save-session-core.tsx:552-587`). The guard needs no change in
  the core: a commit already merges only dirty sections
  (`:373,410-411`), and with one tab dirty those are the tab's own. The
  core's `singleDirtyTab` checks the rule, throwing in dev on a second
  dirty tab; App Settings turns it on, and 7c.1 turns it on for Story
  Settings.
- **One guarded entry selects a tab for the user:** `requestTab`, which
  takes a tab id and an optional slot. Every press and every arriving
  link calls it: the rail (`[storyId].tsx:391`), the
  phone's back from a tab to the list (`:229-232`), the breadcrumb's
  settings segment (`:343`), the status pill's jump to Memory (`:385`),
  and a `tab` parameter arriving on the mounted screen (`:159-161`). It
  switches nothing when its target is already shown; a slot link to the
  shown Models tab still lands.
- **What the guard released selects plainly.** The switch a leave
  request queued, and the pin below, call the unguarded `selectTab`,
  the route's existing select. The tab the shell shows stays
  `activeTab`; other slices read it under that name. A
  queued switch runs in the same tick as Discard or as a save's end
  (`save-session-core.tsx:494-512,577-580`), before the sections have
  published clean, so sent back through the guard it would raise the
  prompt a second time over a clean session.
- **A parameter that arrives while dirty is deferred, not held.** The
  session tells nobody when a queued leave is cancelled
  (`save-session-core.tsx:571-576,597-602`), so the route can't restore a
  parameter on Cancel. Instead, when a switch is deferred the route
  sets `tab` back to the shown tab at once, and the queued switch sets
  it forward when it runs. The sync runs in an effect, after the
  sections have published their dirty state, not during render, where
  it runs today. It compares against the last parameter it saw, as
  `syncTabParam` does (`components/story-settings/tabs.ts:78-88`), so
  the forward write doesn't come back through the guard, and a second
  press of the same link changes the parameter again and re-raises the
  prompt. The parameter present at mount still seeds the first render
  (`[storyId].tsx:159`), so a cold link doesn't flash another tab. Two
  prompts at the app's root bring such a link today: the swap prompt's
  `Resume` and the upgrade prompt's `Upgrade`, both to Memory.
- **A `slot` rides with its tab.** The Models tab's landing lives in the
  tab state (`landingSlot`, `components/story-settings/tabs.ts`), set by
  the select that shows Models. The slot is handed to the panel only
  when the switch has run, and cleared with the `tab` reset when the
  switch is deferred; the queued switch carries it into the state.
  Handing it to the hidden, mounted panel would consume the landing
  where nobody sees it. Every select rewrites the landing and writes the
  `slot` parameter empty, so a slot can't outlive the switch it came
  with and doesn't come back as a second arrival.
- **A save that lands with a stale store hands over all it wrote.** The
  action gives the story's row the settings and the columns it wrote, so
  every section reads the saved values, and 7c.1 turns on
  `resetOnStaleStore`, as App Settings has it. A writer that joins this
  save hands its part over too, 7c.2's definition among them: left out,
  the reset would show the old value, clean, over the saved one.
- **On phone the bar sits on the tab's own pane,** and the collapse to
  the tab list is guarded. The shell puts the bar below both panes on
  phone for a caller that passes `barBelowPanes`
  (`settings-shell.tsx:54-58`), which is Story Settings' route alone;
  7c.1 removes the prop.
- **A tab shown by default is selected once it is dirty.** Desktop
  shows the first tab without selecting it (`[storyId].tsx:183-184`).
  When the session turns dirty with no tab selected, `usePinDirtyTab`
  (`components/settings/use-pin-dirty-tab.ts`), which App Settings
  already uses, selects the shown tab, plainly. Without this a window
  narrowed past the phone breakpoint, or a folded device, would show the
  tab list over a dirty tab with no bar.
- **Panels stay mounted.** A clean tab's draft is its stored values, so
  nothing is lost, and the embedder block keeps its state. A section on
  the settings keys holds a field only once it is edited
  (`components/story-settings/use-held-edits.ts`), so another screen's
  save shows through a clean tab and isn't written back. An edit that
  would save what is stored, a space typed after a label, reads clean,
  so it gives way to that save too. About keeps a baseline instead, and
  a column with no edit follows the store the same way.
- **What a section may assume.** A section on one tab reads stored
  values for everything another tab owns. 7c.8's headroom line reads
  the Memory tab's draft, the stored `definition` and the stored
  narrative override.
- **A link out asks first.** A control that leaves the screen from a
  dirty tab goes through the session's leave request: the breadcrumb
  does today (`[storyId].tsx:334`), and 7c.3's `entry #n` links and
  7c.8's `Set window` do the same. The Models panel's `Set window` on an
  override row is the same push, written inline
  (`components/story-settings/models-panel.tsx:266-273`). The shared
  form is `useSetWindowPush()` in
  `components/story-settings/set-window.ts`, which returns a function
  taking one reference, a provider id and a model id together, as the
  model settings form hands it; 7c.8 builds it and points that row at
  it.
- **App Settings' tab hook is not shared.** It guards its switches the
  same way, but applies a link once and clears its parameters
  (`components/app-settings/use-app-settings-tabs.ts`), where Story
  Settings mirrors the shown tab in `?tab=`. 7c.1 builds its own hook
  and shares the leave request, the pin and the shell.
- **The run gate is unchanged.** Every field and Save disable while a
  run is in flight (`[storyId].tsx:209-215`).
- **The rail.** `pack` and `calendar` leave `STORY_SETTINGS_TAB_GROUPS`
  (`components/story-settings/tabs.ts:10-13`), and so does
  `translation`, whose tab is
  [parked](../../../parked.md#display-translation): an id kept in the
  list without a rail entry would let a link select a pane the shell never renders. `advanced`
  gets its panel (R6).

### C2 — The definition save and the lead

Provider: [Slice 7c.2](./slices/02-generation-tab-lead.md). Consumers:
7c.8, which reads the stored definition; 7c.9, through the Composer
controls ([C4](#c4--what-story-defaults-writes)).

Nothing writes `stories.definition` after creation. A section
contributes a settings patch and a column patch and nothing else
(`components/story-settings/save-session.tsx:47`).

- **A section can patch the definition.** `SectionRegistration`
  (`save-session.tsx:119-169`) gains
  `getDefinitionPatch?: () => Partial<StoryDefinition>`, under the
  contract `getColumnPatch` has: top-level keys, each value replaced
  whole, disjoint across sections, checked by `reportKeyCollision`
  (`:25-45`). `StorySettingsSessionPatch` gains `definition?`.
- **The definition is written with the rest.**
  `saveStorySettingsSession`
  (`lib/actions/stories/update-story-settings.ts:108-181`) writes the
  definition keys in the transaction that writes settings and columns
  and refuses unknown keys as it does for settings. It parses the
  definition it reads back, then patches the open story's `definition`
  beside its `settings` (`:81-85`). A run reads the open story's
  definition (`lib/pipeline/definitions/generation-context.ts:388`), so
  without that patch the next turn would use the old one.
- **A missing or unreadable definition is a state, not a crash.** The
  panel data hands `definition` through unparsed today
  (`components/story-settings/panel-data.ts:65`). 7c.2 parses it into
  `StoryDefinitionState`: ok with the definition, missing, or corrupt
  with the stored mode when that much is readable, so a definition
  broken elsewhere doesn't gate the Composer controls off. 7c.8's
  headroom line reads that state and parses nothing itself. The
  Generation panel renders each, and the action refuses a definition
  patch over a missing or corrupt column: a key-by-key write into a null
  column writes nothing and would report success.
- **The lead is not in the save (R2).** The field calls `setBranchLead`
  or `unsetBranchLead` (`lib/actions/stories/set-lead.ts:113-155`) when
  the user picks. `No lead` is offered when the stored definition
  doesn't need one, since the unset refuses otherwise (`:144-146`).
- **A save is refused only when it is what makes the story need a
  lead.** The check runs when the save carries a definition, and
  refuses when the saved definition would need a lead, the stored one
  doesn't, and the current branch has none. Every tab saves through
  this one action, and a story that already needs a lead on a branch
  without one is a state R3 accepts: its Memory save, and a genre edit,
  go through.
- **The check runs under the lead's lock.** The section publishes the
  refusal as an invalid draft from the stored lead, so Save refuses
  before any write. Behind it the action repeats the check on the
  story's current branch inside `withBranchLeadLock` (`:56-61`), held
  until the write settles. That is what serializes it against
  an unset: the unset reads the stored definition and writes in a
  transaction of its own (`:141-153`), so a check folded into the
  save's batch could still commit inside that gap. The action reads the
  current branch before taking the lock, reads the stored definition
  and the lead inside it, and keeps its gate check after those reads,
  with the write tracked from that same tick
  (`update-story-settings.ts:123-134`), so a run reserved right after
  waits for it. Inside the lock it takes its turn among the story's
  saves, which holds no other, so the lock's order rule holds. A save
  with no definition takes that turn alone.
- **One read of the branch's lead, refreshed by every writer.** A
  story that isn't open has its lead and its characters only in the
  database, and a lead write there fires no signal a screen can hear.
  7c.2 builds one query for the branch's lead and characters,
  `useBranchLead` in `hooks/use-branch-lead.ts`. Its key holds the
  branch; the generation store's settle counter, as the entry index's
  does (`hooks/use-entry-index.ts:94-108`), so a run that creates the
  branch's first character, an undo and a redo refresh it; and the
  loaded branch's character rows from the entities store, because
  World's add, delete and `Set as lead` settle nothing. The field, the
  picker and the save's refusal path refresh it after they write or
  refuse, and it refetches on the screen's focus event: the query
  client refetches nothing on its own
  (`lib/cache/query-client.ts:11-12`). Without the query the tab would
  keep Save disabled after the picker had set the lead it was waiting
  for.
- **That refusal is typed.** The action's rejection reasons are a
  closed union and the route turns any of them into the generic failed
  toast (`[storyId].tsx:79,97-98`). The new reason is its own member
  and the route maps it to the lead copy. The shared core already turns
  one kind of commit error into `invalid`, App Settings' stale reference
  (`save-session-core.tsx:430-460`); 7c.2 adds an error class and a
  commit-error kind of its own, `refused`, on the same path with its own
  log cause, so the session reports the refusal as neither `rejected`
  nor a stale reference. The bar shows only a section's own published reason, and
  a section whose lead read is pending or failed publishes none, so the
  route also toasts the lead copy on that refusal and refreshes the
  lead query: a refused save is never silent.
- **One tab, two sections.** The Generation panel owns the definition
  draft and hands its `mode` to the Composer controls as a prop, where
  Authoring aids reads the stored one today
  (`components/story-settings/authoring-aids-panel.tsx:166-168`); that
  panel's `definition` prop becomes `mode`. No session API crosses
  sections. The core orders a tab's sections by `rank`, then by id;
  7c.2 gives the definition section the rank that puts it first.
- **The save refuses the embedder's own keys.** `embeddingBackend`,
  `embedding_model_id`, `embedding_provider_id`, `effectiveDim` and the
  `embedding_swap_*` keys pass the action's checks today, though no
  section sends them. They belong to the embedder's guarded writers, and
  7c.2 has `saveStorySettingsSession` refuse them.
  `embedding_upgrade_declined` stays writable, for the upgrade prompt.
- **Nothing clears another branch's redo (R3).**
- **`Set lead character…` opens one picker, hosted at the app's root.**
  The picker is `LeadPickerHost`
  (`components/entity/lead-picker-host.tsx`), mounted in
  `app/_layout.tsx` right after `ChapterOverlaysHost` (`:163`) and
  opened through `leadPickerStore` in `lib/stores/ui/lead-picker.ts`. It
  uses the lead query above, so it works where the story's rows aren't
  loaded, and the Generation tab's field uses the same query and the
  same two actions.
- **The picker's opener is not the close modal's.** That opener runs
  the focused screen's unsaved-changes guard first
  (`lib/stores/ui/chapter-overlays.ts:130-153`), and its host drops a
  request for a story that isn't open. The picker writes at once and
  leaves nothing, so its opener runs no guard: on a dirty Generation
  tab waiting for a lead, a guard would offer only to discard the
  change the lead is for. Its host accepts any story's branch.
- **The menu's group no longer hangs on the close entry.** The Actions
  menu builds its story tools only when given a closable chapter
  (`components/compounds/app-actions-menu.tsx:96-102`,
  `components/compounds/story-tools-group.ts:16`), which is also where
  the gate reason comes from, and Story Settings passes it only for an
  open story (`[storyId].tsx:363-371`). 7c.2 builds the group whenever
  a story is in scope and gives it the gate reason and whether the
  branch has a character as inputs of their own. Each of the five
  screens that show the menu over a story passes its own gate reason as
  a prop, one line in each route. Has-a-character is read inside the
  connected menu from the lead query, never from the loaded rows, so no
  screen can forget it: three of them show the menu before their branch
  has loaded.

### C3 — The Memory tab's sections serve two hosts

Providers: [Slice 7c.3](./slices/03-classifier-panel-piggyback.md) and
[Slice 7c.8](./slices/08-memory-headroom.md). Consumer:
[Slice 7c.9](./slices/09-story-defaults.md).

The five Memory sections already take a draft, a baseline and a change
handler and read no store
(`components/story-settings/memory-knob-sections.tsx:27-36`). One
session section owns their keys, in a panel bound to Story Settings'
session (`components/story-settings/memory-knobs-panel.tsx:48-60`).

- **`piggybackMode` joins the Memory knobs' draft** (7c.3). It becomes
  a key of `MemoryKnobsDraft`
  (`components/story-settings/memory-knobs.ts:9-26`) and its toggle
  renders in `ClassifierCadenceSection`
  (`memory-knob-sections.tsx:265-326`), so the `memory-knobs` section
  still owns every classifier key and no second section splits them.
  The toggle is never disabled by the model's capability; it disables
  with the panel during a run, as every field does. The tab's Probe
  switch (Milestone 7b's 7b.7) never joins this draft: it saves with the
  tab as a section of its own, since the probe has no default for Story
  Defaults to mirror.
- **What only a story has goes in slots** (7c.3).
  `ClassifierCadenceSection` gains two optional props, each a node:
  `recordSlot`, rendered under the toggle, and `statusSlot`, rendered
  at the section's end. `MemoryKnobsPanel` passes them through as it passes
  `embedder` (`memory-knobs-panel.tsx:30,77`), and the route supplies
  them in its Memory branch (`[storyId].tsx:298-314`) with the story's
  current branch and run gate. Story Settings fills them with the
  piggyback record and with the status block and `Run classifier now`;
  these read the database and the generation store, and sit outside the
  save session. Story Defaults leaves both empty.
- **The budgets' summary is a slot** (7c.8). `RetrievalBudgetsSection`
  (`memory-knob-sections.tsx:328-374`) gains an optional `summarySlot`
  that replaces its plain total line. `budgetTotalOf` in
  `memory-knobs.ts` takes the draft's budgets and returns their sum, or
  null while one is invalid. The headroom line needs the draft, which
  `MemoryKnobsPanel` owns (`memory-knobs-panel.tsx:43-44`), so the panel
  takes `budgetsSummary`, a function from the draft to the node it puts
  in the slot, and the route supplies it. Story Defaults, which
  composes the sections itself, passes its own node: the total against
  the default narrative window.
- **The estimator reads `piggybackMode` from the draft.** The mode alone
  decides whether piggyback fires
  (`lib/pipeline/definitions/per-turn-piggyback.ts:48-51`), and with it
  whether the prompt carries the state-emission instructions, the
  suggestion instructions and the ids in brackets; the estimator
  derives all three from the draft. Whichever of 7c.3 and 7c.8 lands
  second wires the draft's key into the assembly and its debounced
  re-run.
- **7c.3 and 7c.8 edit the same four files:**
  `memory-knob-sections.tsx`, `memory-knobs.ts`,
  `memory-knobs-panel.tsx` and the route's Memory branch. Different
  sections of each; the second to land rebases and keeps the other's
  props.
- **7c.9 composes the sections itself.** It doesn't mount
  `MemoryKnobsPanel`, which is bound to Story Settings' session. It
  builds its draft with the knobs' own helpers from the stored defaults
  laid over the code defaults, mounts the five sections in its own
  panel, and returns C4's operation. It adds nothing to the four files
  above.

### C4 — What Story Defaults writes

Provider: [Slice 7c.9](./slices/09-story-defaults.md). It extends
Milestone 7's
[C2](../07-providers-app-settings-onboarding/milestone.md#c2--settings-writes)
and
[C3](../07-providers-app-settings-onboarding/milestone.md#c3--the-app-settings-shell-and-its-save-session),
both shipped.

Today two writers touch the default story settings, and they write the
backend and the effective dimension alone
(`lib/actions/settings/embedder.ts:86-99,135-155`). The default
suggestion categories have no writer, and the lore cap is a constant.

- **Memory and Composer are form tabs (R6).** The registry's tests pin
  what 7c.9 changes: every tab but Providers and Profiles is instant, and
  `composer` is among the ids and outside the rail
  (`components/app-settings/tabs.test.ts`); Memory's panel is the
  embedder card alone (`tab-panels.test.tsx`); a link to `composer` opens
  nothing (`settings-links.test.ts`, `save-session.test.tsx`); and a save
  section sits on Providers or Profiles (`save-session.test.tsx`). 7c.9 makes both form tabs,
  puts `composer` in the rail, and gives Memory a panel that holds the
  card. The embedder card and its effective-dimension row stay
  write-at-once inside the Memory tab, as the Providers tab already
  mixes a saved form with immediate actions.
- **Three operations join `AppSettingsOp`.** The union holds
  `patch-provider`, `patch-profile` and `set-assignment`
  (`lib/actions/settings/commit-ops.ts:39-42`); 7c.9 adds three:
  - **Patch the default story settings.** The keys the user changed, to
    set or to remove, typed to an allow-list: the Memory knobs' keys, Keyword
    retrieval's among them, `piggybackMode`, and the four Composer
    keys. It never carries `embeddingBackend` or `effectiveDim`, which
    the card's own writers own, or any per-story operational key. A
    Save that could write them would put back a dimension the card had
    just cleared.
  - **Set one mode's default suggestion categories.** The mode's array
    is replaced whole; the other mode's is untouched. The value lives
    beside the default story settings, not inside them
    (`lib/db/app-settings/app-settings-schema.ts:206-209,226-229`).
  - **Set the lore cap.** An integer from 0 to 20.
- **They follow 7.3's rules for an operation:** the stored value is
  patched in JS and parsed before any SQL is built, an unknown key
  throws, and an explicit `undefined` leaves its key as it is.
- **Two of Slice 7.3's tests change.** Its type test pins exactly three
  operation kinds, and 7c.9 makes it six. Its rehydrate test holds a
  table of writers, whose names must equal the barrel's exported
  functions (`rehydrate-invariant.test.ts:430-437`). The three operations
  go through the one commit function and export no writer of their own,
  so nothing forces a row; 7c.9 adds one per kind anyway, in a table
  beside it that runs through the same check.
- **The cap's column is 7c.5's** ([C5](#c5--a-closes-switches-and-the-lore-cap)).
  Until 7c.9 lands nothing in the app writes it. The reset restores its
  default with no code of its own, since it writes the defaults whole.
- **An empty default palette reads as not configured.** A new story
  made while a mode's default list is empty gets the built-in
  categories (`lib/db/stories/story-settings-defaults.ts:105-108`).
  Story Defaults allows the empty list, where a story must keep one
  row, and its copy says what empty means.
- **The Composer controls are one component for two hosts.** Story
  Defaults has no story and no mode, and Authoring aids is bound to
  Story Settings' session and gates on the story's mode
  (`authoring-aids-panel.tsx:147-160,166-197`). 7c.9 lifts the four
  Composer controls into `ComposerControls`
  (`components/story-settings/composer-controls.tsx`), which takes
  `value`, `onChange`, `mode`, and `disabled` with its reason. `mode` is
  a story mode, one of the two problems Authoring aids reports today, a
  missing definition and an unrecognized mode
  (`authoring-aids-panel.tsx:166-182`), or `new-stories` for Story
  Defaults. There nothing is gated on it, and the wrap POV control shows
  first person when no default is
  stored. Its copy says the default reaches new adventure stories only:
  a creative story always starts in third person
  (`lib/db/stories/story-settings-defaults.ts:101-104`). 7c.2 passes
  the draft mode to the same controls. Whichever lands second keeps the
  other's prop.
- **The suggestion categories editor exists**
  (`components/compounds/suggestion-categories-editor.tsx`), with its
  draft helpers in `components/story-settings/suggestion-categories-draft.ts`.
  Story Defaults mounts it once per mode.

### C5 — A close's switches and the lore cap

Provider: [Slice 7c.5](./slices/05-close-conversations-lore-cap.md).
Consumer: 7c.9.

- **Two optional keys join the model settings.** `closeConversation`
  (`split` or `single`) and `closeTools` (`separate` or `shared`) join
  `modelSettingsSchema`. `single` forces `shared`. Unset reads as
  `split` and `separate`, what a close runs today.
- **A third slot value.** `FIELD_SLOTS` (`lib/ai/model-settings.ts:6-13`)
  types each field as `'all'` or `'agents'`; the two keys take a new
  value, `'lore-mgmt'`. `slotHolds` (`:26-36`), which `overrideFieldsOf`
  and `ownerFieldsOf` both read, gains a third arm, so an agent profile
  and a `lore-mgmt` override hold the keys and no other owner does.
  `modelSettingsOf` keeps only listed fields (`:39-43`); the table's
  type makes a schema key missing from it a compile error (`:13`), so
  the two can't drift. The profile card's dirty-field order
  (`components/app-settings/profiles-panel-state.ts:38-45`) is typed the
  same way and takes both keys.
- **The form shows them.** The two switches go in `ModelSettingsForm`
  under a Chapter close label, shown where the owner table says, with
  the Tools switch's state under `single`. A story's override rows
  render the same form, so `lore-mgmt`'s shows them with no edit of its
  own.
- **A carried conversation never holds a system message.** A part's
  later tasks get their instructions through the call's system half or
  a user message: the AI SDK rejects a system message inside the
  messages a step sends (`lib/ai/tool-step.ts:184`). The carrier fits
  the request's existing `messages`, and the resets read the window stop
  a non-first call already returns (`:244-251`) and the cause a
  `cut-off` stop already carries, so 7c.5 edits no code in that file,
  only three comments and its test.
- **The lore cap is stored.** `app_settings.close_lore_create_cap`,
  integer, `NOT NULL DEFAULT 3`; `closeLoreCreateCap` in the config
  schema, the defaults and the store's field lists
  (`lib/stores/app-settings/app-settings.ts:39-54,67-85`), with its
  bounds exported from `lib/db` as `CLOSE_LORE_CREATE_CAP_MIN` and
  `CLOSE_LORE_CREATE_CAP_MAX` for 7c.9's operation and control. The
  constant goes (`lib/pipeline/definitions/close-agent/lore-tools.ts:27`).
  7c.5 builds no writer and no control: C4's operation and row are
  7c.9's.
- **A close runs on the cap it started with.** The agent phase reads
  `ctx.runSettings.appSettings.closeLoreCreateCap`, the snapshot the run
  took at pre-flight, which no later change reaches, and hands it to
  every part. Phase 0's catch-up passes are runs of their own and read
  nothing here.
- **The migration** follows C8's rule.

### C6 — A new run kind and its summary

Provider: [Slice 7c.7](./slices/07-regenerate-summary.md). The other
side is Milestone 7b's
[C1](../07b-diagnostics-hub-probe/milestone.md#c1--what-the-sinks-hold).

- **`chapter-summary-regen` joins the framework** (7c.7): `BlockingKind`
  (`lib/pipeline/types.ts:177-182`), `PipelineInputMap` with
  `{ chapterId: string }` (`:122-124`), and the `blockedBy` of the four
  mutating pipelines: `per-turn.ts:605`, `periodic-classifier.ts:427`,
  `chapter-close.ts:45` and `suggestion-refresh.ts:262`. Five tests pin
  those arrays. It declares no `anchorMode`, so it takes Milestone 7b's
  default.
- **It is not interruptible, and nothing is exhaustive over run
  kinds,** so every site below compiles unchanged and does the wrong
  thing unless 7c.7 edits it:
  - The banner picks its run through a selector that skips a run that
    isn't interruptible (`lib/stores/generation/generation.ts:466-476`).
    Undo, rollback and the reader's Send share that selector, so 7c.7
    adds a selector for the banner and leaves that one alone.
  - The banner's label is null for a kind it doesn't know, and a null
    label hides the banner
    (`components/compounds/use-memory-run-banner.ts:71-78`).
  - The banner's Cancel aborts interruptible runs only (`generation.ts:495-501`).
    For this run it goes through `awaitRunTerminal` with `'cancel'`
    (`generation.ts:481-492`), as the reader cancels a turn
    (`components/reader/send-run.ts:38-42`).
  - The reader's pill falls back to the same selector
    (`send-run.ts:28-30`), and its phase table has no entry for the
    kind, so the run would read as generating narrative
    (`components/reader/generation-phase.ts:17-21,44-49`).
  - A start refused because this run is in flight reads from a table
    of blockers that lacks the kind
    (`components/reader/system-entry-actions.tsx:402-408`).
  - Story Settings' and the Timeline's gate reason and pill phase fall
    to their generic text
    (`components/story-settings/generation-run.ts:114-119,164-169`).
  - Boot recovery's line falls to its generic text
    (`lib/recovery/copy.ts:13-32`).

  Milestone 7 added no site that needs the kind. Its guards (leaving a
  story, opening another, removing a local model, an embedder switch)
  count any run on the story, and its fix actions serve system entries,
  which this run never writes.

- **It has one phase (R6).** `chapter-metadata` only.
- **Its inputs come through the close's own read.** The metadata phase's
  input read (`chapter-close-metadata-call.ts:93-119`) reads the run's
  settings snapshot (`ctx.runSettings`, `:100`) and takes the latest
  chapter's summary as the previous one (`:111`). 7c.7 parameterises
  that read; it doesn't fork it, so the run has one settings read.
- **The run summary.** 7c.7 records
  `{ kind: 'chapter-summary-regen', chapterId, sequenceNumber }` through
  `turnCaptureSink.recordSummary(actionId, summary)`.
- **Whichever of 7b.1 and 7c.7 lands first builds the type whole:** all
  five variants and the sink method, in `lib/diagnostics/types.ts`, the
  turn-capture sink and the diagnostics barrel, to 7b's C1. The other
  keeps it. 7b.1 landed first (2026-12-23).

### C7 — Prompts after the guard lands

Provider: [Slice 7c.4](./slices/04-bundled-pack-guard.md). Consumers:
7c.5 and 7c.7.

- **Four macros change group (R4).** `macro_memory_blocks`,
  `macro_state_emission`, `macro_suggestion_emission` and
  `macro_suggestion_emission_json` move from `staticContent` to
  `generationContext` (`lib/prompts/bundled/index.ts:143-152`). Every
  template that includes one is a generation-context template
  (`lib/prompts/templateContextMap.ts:852-856`), so no template
  changes.
- **Once 7c.4 has landed, a prompt edit declares itself.** A slice that
  adds a variable to a template's context, or a macro, or an include,
  adds it to `TEMPLATE_VARIABLES` or the macro's group in the same PR,
  and CI's zero-issue check on the bundled pack holds it to that.
  Before 7c.4 lands, the same slice follows today's `VARIABLES` and
  7c.4 picks the entry up.
- **The parity tests pin render sites other slices change.** 7c.4 adds
  a run-time key test at the seven close task renders
  (`close-agent/render-parity.test.ts`), at the boundary, metadata and
  merge renders (`chapter-render-parity.test.ts`), and at the wizard's,
  and re-points the existing ones, the classifier context's among them,
  at `TEMPLATE_VARIABLES`. 7c.5 changes what a close task is told, and
  7c.7 parameterises the metadata call. Whichever lands second keeps the
  test passing on the keys it supplies.
- **What the check can't see.** It compares variable names, never the
  field after a dot: `lead.nmae` passes, so a prompt edit needs a test
  that renders the prompt and reads what the field prints. The template
  library analyses each macro once, at its first include site, so a
  name a second site leaves unbound goes unreported, whether the first
  site bound it by an argument or by a loop around the include. It also
  never reads the expression string of its six expression filters, nor
  the macro an include names by a variable. 7c.4 closes all three for
  the bundled pack in its test: every include site of a macro passes the
  same arguments, and at every site each name the macro reads is an
  argument there or a variable the template's caller supplies; every
  name in an expression string is the filter's loop variable or a
  variable the template's caller supplies, and every filter in it one
  the engine knows; and every include names its macro as a literal. The
  same test reports the text LiquidJS leaves unread in a tag, a filter on
  a `for` say, and a `staticContent` macro that reads a context variable.
  A name only a branch assigns counts as bound after it, which no check
  closes. Canon names the gaps.
- **Who edits prompts here.** 7c.5 adds the cap's wording at 0 to the
  lore task's template, which would otherwise read "at most 0 new lore
  rows". 7c.7 reuses the chapter metadata templates.

### C8 — Shared files

This milestone and Milestone 7b are built over one tree. This lists
every file two of their slices edit, and what Milestone 7 left that has
to survive. Each unordered pair's "second to land" job is an acceptance
criterion in both slice docs. An ordered pair needs none: the later
slice reads the earlier one's result.

**What Milestone 7 left.**

- **What App Settings runs on too.** 7c.1 removes `barBelowPanes` from
  `components/shells/settings-shell.tsx`; 7c.1 and 7c.2 edit the shared
  save session (`components/settings/`), 7c.1 for the session items its
  Implementation notes carry, and 7c.2 for the confirm note and the typed
  refusal. App Settings' stories and session tests hold them.
- **`components/story-settings/memory-panel.tsx`.** This milestone
  doesn't edit the file: the classifier's slots are on the knobs panel
  (C3). The route's Memory branch hands it `active`
  (`[storyId].tsx:308`), which rescans the installed models each time the
  tab is shown; 7c.1, 7c.3 and 7c.8 keep it.
- **`locales/en/story-settings.json`.** This milestone adds keys, removes
  five dead ones (7c.1) and renames none.
- **Run-time settings reads.** A phase reads the run's snapshot,
  `ctx.runSettings.appSettings`, and a lint fence bans the live store
  under `lib/pipeline/definitions/` (`eslint.config.js:386-416`). 7c.5's
  lore cap reads it there; 7c.7's run reads through the existing read
  (`chapter-close-metadata-call.ts:100`).
- **A phase's context in tests.** Every test that drives a phase builds
  its context with `phaseContextFor`
  (`lib/pipeline/__tests__/phase-context.ts`), whose default
  `runSettings` is read from the stores when it is called. 7c.4's two new
  parity test files do too.
- **The tool step.** 7c.5 edits no code in `lib/ai/tool-step.ts`
  ([C5](#c5--a-closes-switches-and-the-lore-cap)) and adds one
  carried-history case per wire to its test.
- **The model settings schema, `lib/ai/model-settings.ts` and
  `components/compounds/model-settings-form.tsx`.** 7c.5 alone
  ([C5](#c5--a-closes-switches-and-the-lore-cap)), with
  `components/app-settings/profiles-panel-state.ts` and its
  `settings:profiles.dirty.fields` labels.
- **`lib/db/app-settings/`, the app settings store and the reset.** 7c.5
  adds one top-level key to the schema, the defaults and the store. The
  reset needs no edit: it writes the defaults whole, the language aside
  (`lib/actions/settings/reset.ts:9-17`).
- **`lib/actions/settings/`, its barrel and the two pinned tests; the tab
  registry, its panel map and the tests that pin them.** 7c.9 alone
  ([C4](#c4--what-story-defaults-writes)), keeping the entries, rows and
  exports Milestone 7 left. It doesn't edit `app/settings/index.tsx`.
- **`components/app-settings/settings-links.ts`.** 7c.8 uses
  `settingsWindowEditHref` (`:133-138`) through `openSetWindow`
  (`components/reader/set-window.ts`) and adds no builder.
- **The resolver's failure kinds.** There are five
  (`lib/ai/resolve-model.ts:40`), and every exhaustive copy map holds them
  all. 7c.7 adds such a map for its toast, and 7c.3 one for the status
  block's failed line.

**With Milestone 7b.**

- **The Actions menu.** `components/compounds/app-actions-menu.tsx`: 7b.4
  edits the hub push (`:106`), and 7c.2 the story tools group built at
  `:96-102`, with `components/compounds/story-tools-group.ts`. They share
  its test and the pure menu's stories.
- **`app/_layout.tsx`.** 7b.1 mounts the main-log bridge in
  `RootLayout`'s own effect; 7c.2 adds the lead picker's host
  ([C2](#c2--the-definition-save-and-the-lead)) inside the tree the
  language rebuild remounts.
- **The Story Settings route.** Milestone 7b's
  [Slice 7b.7](../07b-diagnostics-hub-probe/slices/07-probe-tab-captures.md)
  adds the Memory tab's Probe section
  (`components/story-settings/probe-section.tsx`), a section of its own
  in the save session and a sibling of `MemoryKnobsPanel` in the route's
  Memory branch. It pairs, unordered, with every slice here that edits
  the route: 7c.1, 7c.2, 7c.3 and 7c.8. Each carries an "If Slice 7b.7
  has landed" criterion, added 2026-12-27, that the section survives its
  rebase; 7b.7's doc carries the other half.
- **Milestone 7b's other probe pairs**
  ([its C7](../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)
  lists them all). The reader route: 7c.2's one prop line, beside
  [Slice 7b.9](../07b-diagnostics-hub-probe/slices/09-probe-ways-in.md)'s
  probe action and `Deep` checkbox.
  `lib/pipeline/definitions/per-turn-retrieval.ts`: 7c.8's removed
  comment, beside 7b.7's and 7b.9's edits to the capture closure.
  `lib/stores/index.ts`: 7c.2's lead picker store, beside the probe
  slot's types. The append-only files (locale files, the component
  inventory, the E2E seed and locators, `observability.md`'s emission
  inventory) take each slice's own entries and need no criterion.
- **`lib/pipeline/definitions/periodic-classifier.ts`.** 7b.1 records its
  summary after `:204-212`, 7b.6 edits `:283`, 7c.6 adds the breaker to
  the `deps` beside it, and 7c.7 edits `:427-432`; whichever lands later
  keeps the others' lines. In its test file, 7b.6 and 7c.6 both edit the
  assertion at `:1836-1839`.
- **`lib/pipeline/definitions/per-turn.ts` and
  `per-turn-piggyback.ts`.** 7b.1 (`anchorMode`) and 7b.6 (`:429`) edit
  the first, 7b.6 (`:627`) the second. 7c.3 writes the in-block cut-off
  mark into the narrative report the first builds (`:459-468`), which it
  only logs today (`:386`), and at the second's fallback rebuild
  (`:664-675`). 7c.7 edits the `blockedBy` at `per-turn.ts:605`, inside
  the literal 7b.1 adds `anchorMode` to; each of those slices keeps the
  new entry there and in `periodic-classifier.ts`.
- **The chapter-close files.** `chapter-close-metadata-call.ts` reads the
  run's snapshot (`:100`) and its tests pin the per-attempt bound; both
  stay. 7b.1 records the close's summary in `chapter-close-metadata.ts`
  after `:145` and in the boundary phase's two park functions
  (`chapter-close-boundary.ts:30-76`). 7c.7 parameterises the call,
  reuses the part cut (`chapter-close-metadata.ts:81-107`) and gives the
  window lookup a phase name (`:31-49`); 7c.4 pins the merge render
  (`chapter-close-metadata-call.ts:186-189`).
- **`lib/pipeline/types.ts`, the orchestrator and `eslint.config.js`.**
  7b.1 edits the first two; 7c.7 adds a kind, an input and a progress
  event. 7c.7 also adds one name to a list in `eslint.config.js`
  (`:55-58`), where 7b.1 narrows the `no-console` override
  (`:411-427`) and 7b.2 the
  settings-store rule (`:371`, `:382`).
- **`lib/pipeline/definitions/per-turn-retrieval.ts`.** 7b.2 edits it;
  7c.8 removes one comment that says the Story Settings warning doesn't
  exist yet (`:389-392`).
- **The retrieval run.** Milestone 7b's contract has no other slice
  edit `lib/retrieval/run.ts`, and 7b.2 instruments it. 7c.8 makes one
  small edit there: the three row texts built inline where candidates
  are assembled (`:843-901`) become `happeningRenderedText`,
  `threadRenderedText` and `chapterRenderedText` in
  `lib/retrieval/rendered-text.ts`, which the run calls and 7c.8's
  row-cost measure calls too, so the two can't drift. 7b.2 adds a status
  and a chapter number to the thread and chapter candidates beside two of
  those texts, so the second to land keeps both. 7c.8 touches no other
  line 7b.2 adds. Its copy of the structural-floor read stays a copy,
  held by a parity test: an export there would sit on the lines 7b.2
  instruments. Both slices append to the retrieval barrel.
- **The classifier's description embeds.** 7b.6 binds the action id at
  three pipeline sites and leaves `lib/classifier` and
  `per-turn-creates.ts` untouched for this milestone; 7c.6 edits
  `lib/classifier/reconcile.ts` and the periodic pass that calls it. 7c.6 does not edit
  `lib/embedder-swap/app-deps.ts` or `lib/boot/bootstrap.ts`, which are
  7b.6's: the bound wraps the call in `reconcile.ts`.
- **Run summaries, the diagnostics type files and the new kind**
  ([C6](#c6--a-new-run-kind-and-its-summary)).
- **Entry metadata keys.** 7b.3 fails on a new top-level key of the
  entry metadata schema that has no kind and label. `blockCutOff` is
  nested under `stateReport` and needs none; a slice here that adds a
  top-level key adds both.
- **Undo copy.** 7b.3 holds the reader's undo copy tests to pass
  unedited on its own PR. 7c.7 adds a variant and its copy; if 7b.3 is
  open then, 7b.3 rebases.

**Inside this milestone.**

- **The Story Settings route:** 7c.1 (tab selection), 7c.2 (the
  Generation branch, the save's refusal mapping, the Actions menu's
  props and the confirm's turn check), 7c.3 and 7c.8 (the
  Memory branch, and 7c.8's read of which tab is shown). 7c.2 follows
  7c.1; 7c.3 and 7c.8 are unordered with both and with each other.
- **The in-story routes.** 7c.2 changes one prop line of the Actions
  menu in the reader, World, Plot and the Chapter Timeline
  ([C2](#c2--the-definition-save-and-the-lead)). Of the four, only the
  Timeline's is a pair, with 7c.7 (below).
- **Canon docs.** Slices edit different sections of `observability.md`,
  `classifier.md`, `chapter-close.md`, `retrieval.md`,
  `component-inventory.md` and `story-settings.md` with its wireframe;
  each keeps the others' text. In the wireframe, 7c.3 has the classifier
  rows and 7c.8 the budgets.
- **`components/app-settings/save-session.test.tsx`:** 7c.1 (the
  snapshot's one `invalid` field) and 7c.9 (`composer` as a tab, a
  section's tab type), different cases.
- **The Memory knobs' files:** 7c.3 and 7c.8, then 7c.9 as a reader
  ([C3](#c3--the-memory-tabs-sections-serve-two-hosts)).
- **`authoring-aids-panel.tsx`:** 7c.2 and 7c.9
  ([C4](#c4--what-story-defaults-writes)).
- **`periodic-classifier.ts`:** 7c.6 and 7c.7.
- **`per-turn.ts`, its test, the memory-run outcomes hook's test and
  the pipeline barrel:** 7c.3 and 7c.7, different lines of each. 7c.6
  changes one assertion in the first's test (`per-turn.test.ts:2907`),
  which Milestone 7b's 7b.6 edits too.
- **Append-only barrels:** `lib/db` (7c.1, 7c.2, 7c.5) and
  `lib/pipeline` (7c.3, 7c.7, 7c.8). Each keeps the others' exports.
- **The Chapter Timeline's route:** 7c.2 (the menu's props, `:144-149`)
  and 7c.7 (the confirm's hook, the cards' wiring and the confirm's
  render: `:95-115`, `:179-197`, `:218-230`).
- **`lib/prompts/templateContextMap.ts`:** 7c.4, with 7c.5
  ([C7](#c7--prompts-after-the-guard-lands)).
- **`lib/ai/index.ts` and `lib/ai/window-check.test.ts`:** 7c.8 alone
  appends an export and adds parity cases to the test, whose existing
  cases are the net for an SDK move. A blank system half leaves the
  request's `instructions` out (`lib/ai/generate.ts:237-242`).
- **The parity test files** 7c.4 adds or re-points, with 7c.5 and 7c.7
  ([C7](#c7--prompts-after-the-guard-lands)), and
  `system-half-stability.test.ts`, which 7c.4 rewrites and 7c.5 edits;
  7c.4 also fixes its stale piggyback comment.
- **`chapter-close.test.ts`:** 7c.5 adds cases and 7c.7 edits the pinned
  array.
- **`chapter-close-metadata.ts`:** 7c.7 reuses its part cut, in which
  the close parks its model config (`:98`). 7c.5 reads that config and
  writes nothing there
  ([C5](#c5--a-closes-switches-and-the-lore-cap)); if 7c.7 moves the
  cut into a helper, the close's line stays with the close.
- **The close agent's task files:** 7c.5, then 7c.9, which has the ledger
  note that a step was sent. 7c.5's two halves, the
  switches and the cap, meet where a task's tool list is sent
  (`lib/pipeline/definitions/close-agent/run-task.ts:191-192`), which
  is why they are one slice. 7c.4 adds tests beside
  `close-agent/turns.ts`.
- **`lib/pipeline/definitions/generation-context.ts`:** 7c.8 splits
  the builder into a read and a pure assembly, keeping its signature;
  7c.4 re-points the parity test in `generation-context.test.ts`. The
  split is 7c.8's recommended path; its first task confirms it.
- **The E2E harness and the mock.** `e2e/harness/seed.ts`,
  `e2e/harness/mock-llm.ts` and the locator files gain helpers from most
  slices here; each adds its own. 7c.5 alone reads which close task a
  request belongs to in `scripts/mock-llm/routing.ts`, queues tool-step
  replies per task in the E2E harness, for when five tasks share one tool
  list, and logs a request's task in `scripts/mock-llm/completions.ts`
  (`:168-188`); the dev mock's lanes stay keyed by tool list.
- **Locale files:** each slice adds its own keys; none renames
  another's. 7c.1 removes five keys nothing reads once the rail
  shrinks.

**The migration rule.** 7c.5 adds this milestone's only migration,
generated on current `main`, so after `0026_m7_reader_font_scale`. It
waits for no other: of it and Slice 7b.2's, whichever merges later is
regenerated on top of the other. Slice 7b.5 added none.

### C9 — Canon

- **Six rulings change canon** ([Open questions](#open-questions), R1
  to R6). R1 and R6.5 landed with Milestone 7's canon batch
  (2026-12-03), and the rest with this milestone's canon pass
  (2026-12-04), except R6.6 and R1's Retrieval budgets sentences, which
  are 7c.8's PR. No slice waits on canon any more.
- **Each slice's PR makes the canon edits its doc lists,** among them
  the stale notes this planning found.
- **Removals.** 7c.1 removes the `pack`, `calendar` and `translation`
  tab ids and five locale keys nothing then reads.
  7c.5 removes `LORE_CREATE_CAP`. 7c.4 removes the three chapter-only
  variable sets and `VariableDef.required`. 7c.7 removes the locale key
  `chapters:actions.regenerateLandsLater`.

## Definition of done

- **Story Settings saves one tab at a time.** With a dirty Memory tab,
  picking another tab, following a link to another tab, and the phone's
  back to the tab list each raise Save, Discard or Cancel. Cancel keeps
  the tab and the draft, and the same link pressed again asks again. A
  `slot` link deferred by the prompt lands on its row after Save or
  Discard. Narrowing a dirty desktop window to phone width shows the
  dirty tab with its bar. (7c.1: session and route tests; E2E for the
  rail and a landing; stories for the phone.)
- **The rail and the Advanced tab.** The rail has no Pack, Calendar or
  Translation entry; Advanced shows the story's id, times, branch line
  and raw settings with copy. (7c.1: a registry test and a story.)
- **A story's definition can be edited.** Changing narration on a story
  with turns raises the confirm and the save lands. A changed mode lands
  on a story without a turn, and the next turn's prompt carries it with
  no reload; a story with one
  [keeps its mode](../../../ui/screens/story-settings/story-settings.md#orthogonal-axes)
  (developer, 2027-01-02, after the slice). Genre, tone and setting save
  with no confirm. Wrap POV unlocks under an unsaved switch to
  adventure. A story whose definition is missing or unreadable renders
  a state and refuses the save. (7c.2: E2E on desktop; unit tests on
  the open story's patch and the refusal.)
- **The lead is set from Story Settings.** Picking a character sets the
  branch's lead at once and the reader's undo reverses it. A save that
  would make the story need a lead on a branch with none is refused
  with copy that says why. `No lead` appears only when the stored story
  doesn't need one, and an unset racing a save can't leave an adventure
  story's branch without a lead unrefused. On a story that already
  needs a lead its branch lacks, a Memory save and a genre edit still
  go through, and a lead set from the Actions menu re-enables a Save
  that was waiting for it. With other branches lacking
  a lead, the confirm says how many. (7c.2: E2E; unit tests on the
  cross-branch read and on both orders of the race.)
- **`Set lead character…` is in the Actions menu** on every in-story
  surface that has a character, with or without a closable chapter, and
  disabled with the standard tooltip during a run. (7c.2: stories and a
  unit test on the group builder.)
- **The classifier panel tells the truth.** Idle, running, held and
  failed each render from seeded state; the failed line promises a
  rerun only when a pass is owed; the two reader toasts promise
  nothing. `Run classifier now` runs a pass from an open story and is
  disabled with a reason while held and from a story that isn't open.
  The piggyback toggle saves with the Memory tab. (7c.3: stories per
  state; E2E for Run now.)
- **The piggyback record counts what happened.** After turns that
  parsed, fell back and were cut off inside the block, the record shows
  each under its model, and a fallback's `entry #n` opens the reader at
  that entry. With nothing tried it says so. (7c.3: a unit test on the
  classifier of rows; E2E on the mock; a story per state.)
- **The bundled pack is checked.** CI fails when a bundled template
  reads a variable its caller doesn't supply, uses an unknown filter,
  includes a macro its group may not, or passes one macro different
  arguments at two sites; it passes on the pack as shipped. What the
  template library's analysis can't read, a filter's expression string
  and an include by variable, the same test checks itself. (7c.4: the
  test, and mutations of the bundled sources that turn it red.)
- **A close honours its profile.** With `single` and `shared` set, a
  part's five prose tasks run in one conversation with the 14-tool
  union, a tool outside the active task is refused with that task's
  tools named, and each reset path logs. With `split` and `shared`,
  each task starts a conversation and sees the union. Unset, a close
  runs as it does today. (7c.5: driver unit tests per path; one E2E
  close on the mock.)
- **The lore cap is a setting.** With the cap at 0 a close creates no
  lore and still updates existing rows; at 5 it allows five. A change
  made during a close doesn't reach that close. (7c.5: unit tests; an
  E2E close at 0. 7c.9: the control.)
- **A hung description embed doesn't stall a turn.** The turn finishes
  after the 30-second bound with the candidate unscored and one
  `classifier.description_embed_failed`; the periodic pass skips its
  remaining candidates after the first timeout. A cancel logs none. (7c.6: unit tests with fake
  timers.)
- **A summary can be regenerated.** From a closed chapter's card, the
  confirm starts a run, the pill and banner show it, the banner's
  Cancel stops it, the summary changes, undo restores the old one, and
  Send is disabled until it ends. An unchanged result writes nothing.
  Regenerating the latest chapter doesn't read its own summary as the
  previous one. (7c.7: E2E on the mock; unit tests on the inputs and
  the guard.)
- **Headroom is live.** Under the budgets the line shows what remains
  of the narrative model's window, recomputes as the Memory draft
  changes, the piggyback toggle included, warns without blocking Save,
  and offers `Set window` when the window is unknown. It renders from a
  story that isn't open. With empty retrieval the estimator's count
  equals a real turn's prompt on the same branch. (7c.8: the parity
  test; stories per state; E2E for the link.)
- **A budget too small for its rows says so.** A story with a type's
  budget below its rows shows the warning, and Save still works. (7c.8:
  a story and a unit test on the measure.)
- **Story Defaults seed new stories.** A changed Memory default, a
  changed Composer default and a changed palette each reach a story
  made by the wizard afterwards and no existing story. A Memory save
  never changes the default embedder or its dimension. The palette's
  `Reset to bundled defaults` restores a mode's list. The budgets show
  their total against the default narrative window. (7c.9: E2E; a unit test
  on the operation's keys; stories.)
- **Milestone 7b's criteria still hold.** Each "if Slice 7c.N has
  landed" criterion in its docs passes on the slice that lands second.

## Open questions

- **Rulings made at promotion (2026-12-02 and 2026-12-03).** Each
  changes canon. R1 and R6.5 landed with Milestone 7's canon batch
  (2026-12-03); the rest with this milestone's canon pass (2026-12-04),
  R6.4 and R6.7 amended there (below), except R6.6, which is 7c.8's PR.
  That pass also fixed a line R4's list missed: `architecture.md` →
  System and user halves said the memory blocks macro reads no context
  variable.
  - **R1, Story Settings saves per tab.** As C1. It extends Milestone
    7's R4 and joins that ruling's edits, except the Retrieval budgets
    sentences, which 7c.8's PR rewrites with the estimator it builds.
    Canon: `story-settings.md` (Save session; Retrieval budgets, whose
    estimator reads unsaved drafts from the Generation and Models tabs;
    Mobile expression,
    whose bar rides below the tab list and whose collapse is unguarded)
    and its wireframe's phone list state; `save-sessions.md` (Session
    semantics, Save bar positioning, Where applied); `collapse.md`
    (Two-pane navigation surfaces); `touch.md` (Save bar on phone).
  - **R2, the lead writes at once.** As C2. Canon: `story-settings.md`
    (Orthogonal axes, which has the save check "the lead picked in the
    session included"; Save session, which commits "under one
    `action_id`"; the field's hint) and its wireframe's lead hint;
    `principles.md` (Mode, lead, and narration, which lists the Story
    Settings save among the places the rule is checked); and
    `data-model.md` (The lead,
    whose "a Story Settings save checks the current branch" narrows to
    a save that makes the story need a lead).
  - **R3, no story-wide redo clear.** The rule dates from the lead
    living in the story's definition. The only redo a definition save
    can contradict leaves a branch without a lead, a state
    [`data-model.md → The lead`](../../../data-model.md#the-lead)
    already treats as normal: the turn refuses and says why. The
    roadmap's bullet is dropped. Canon: `data-model.md` (Entry
    mutability & rollback, "a story-level write a redo could contradict
    every branch of its story's").
  - **R4, four macros change group.** As C7. Canon: `architecture.md`
    (Macros, the example list).
  - **R5, the status block shows what is stored.** Idle shows the last
    run's time, the entry it read through, and how many entries wait.
    Running shows no figure. Held and failed are as canon has them,
    less the failed line's `View error details` link, which has nothing
    to open: the stored error is the line's text. Canon:
    `classifier.md` (Status block) and the Story Settings wireframe's
    idle, running and failed lines.
  - **R6, a batch.**
    1. The Advanced tab holds the story's id, when it was created and
       when its settings last changed, the current branch's line, the
       branch count and `View raw settings JSON` with copy. The second
       time's label is `Settings changed`, not `Updated`: no turn moves
       it (the developer, 2027-01-01). No story export: M9.4 owns
       it. Canon: `story-settings.md` (Section split, Mobile
       expression, Screen-specific open questions) and its wireframe.
    2. The pack validator is built whole and holds the bundled pack to
       zero issues. Its custom-variables option and any screen that
       shows its warnings park with the Pack tab. Canon:
       `architecture.md` (Variable registry), `parked.md`.
    3. `Run classifier now` is disabled with a reason when the story
       isn't open, and while the branch is held. Canon: `classifier.md`
       (Manual override), `story-settings.md` (Classifier). 7c.3 adds
       two states canon didn't name: before the status's first read
       the button is disabled, and when the status can't be read it
       stays enabled. Both written into Manual override at the canon
       pass (2026-12-04).
    4. `chapter-summary-regen` ships with its metadata phase; M8 adds
       display translation. Canon: `chapter-close.md` (Regenerating a
       chapter summary), `principles.md` (where it lists the run's two
       phases), `architecture.md` (display-translation, which says the
       run reuses it). Amended at the canon pass (2026-12-04): canon
       keeps the second phase and marks it as arriving with M8, since
       M8 is a v1 milestone and canon describes v1. The reuse line
       stays, true of v1; one sentence in `architecture.md` →
       Translation as a pipeline concern stages every translation
       phase, the close's included. Superseded 2026-12-31: display
       translation is
       [parked](../../../parked.md#display-translation), so canon gives
       the run its one phase.
    5. Story Defaults' Memory and Composer tabs save through App
       Settings' per-tab session; the embedder card stays immediate;
       the lore cap saves with Memory and its helper copy reads
       "Applies from the next chapter close". Canon: `app-settings.md`
       (Story Defaults, Save session).
    6. The warning canon promises for a type budget smaller than its
       rows lands with headroom. Canon: `story-settings.md` (Retrieval
       budgets), which never specified it, and `retrieval.md`, which
       names a measure the slice may change. 7c.8's PR makes both
       edits once its planning settles the measure; the canon pass
       skips them.
    7. The Generation tab keeps both of canon's warn-boxes, one for
       mode and narration and one for genre, tone and setting, and
       shows them once the story has a turn, the rule the confirm
       already uses. Canon gives them two other triggers, and under
       either both would show on a story that has only its opening.
       Canon: `story-settings.md` (Story content, Modal-flagged fields,
       Tab-level warn-box vs save-time modal) and its wireframe;
       `principles.md` (Story-shaping content, which places the
       warn-box). Amended at the canon pass (2026-12-04): the genre,
       tone and setting box shows before the first turn too, on every
       story but a draft. Its no-undo sentence holds as soon as
       the wizard has written the prose, and `data-model.md` requires
       that disclosure wherever a field holds prose.
    8. Keyword retrieval joins the Story Defaults mirror. Canon lists
       four Memory sections; the code has a fifth, which would
       otherwise have no default. Canon: `app-settings.md` (Story
       Defaults, Memory).
- **Rulings made after Milestone 7 shipped (2026-12-22).** The nine slice
  docs and these contracts were re-read against `main` that day. Where a
  ruling changes canon, its slice's PR makes the edit:
  - **A Story Defaults Save writes only what changed** (C4, 7c.9), and
    removes a key set back to the code default. The slice had recommended
    writing the whole group, which could undo an earlier Save whose
    re-read failed.
  - **The classifier's failed line reads as text** (7c.3): short text for
    the five resolver codes, any other reason on one line, clamped to
    three.
  - **A stale-store save keeps Story Settings' drafts** (C1, 7c.1). Ruled
    a reset first, as App Settings' does, and reversed the same day: the
    review ran it, and the next Save undid the one that had landed. That
    no longer happens (2026-12-29), and 7c.1's planning ruled the reset
    back (2026-12-30), with the save handing About's columns to the
    story's row beside its settings.
- **Unaudited.** The contract audit ran its two rechecks and stopped,
  as planned. Nothing rechecked the second recheck's four suggestions,
  applied after it: the lead query keyed on the settle counter with a
  focus refetch, has-a-character read from that query on every screen,
  the stored definition read inside the lead's lock, and every select
  writing `slot`. The slice writers checked those four against the code
  and they held, with one addition: the lead query's key also holds the
  loaded branch's character rows. What the writers' reports then
  changed in the contracts had no audit of its own before the final
  one: the names C1 to C5 now pin (`requestTab`, `useSetWindowPush`,
  `useBranchLead`, `LeadPickerHost`, `StoryDefinitionState`,
  `budgetsSummary`, `ComposerControls`, the cap's bounds), the error
  class that makes a refused save `invalid`, the tool step needing no
  source edit, and the shared files C8 gained. The final audit's own
  fixes had no audit either: the toast on a refused save, the corrupt
  state carrying its mode, the stricter include-site test, the
  regenerate start's two refusal codes and its own failure-copy map, the estimator's
  exported render step, the row texts as named functions in the
  retrieval run, the symmetric migration rule, and the criteria and
  amendments added to Milestone 7's and 7b's docs. Nor did what the
  re-read of 2026-12-22 changed: the rulings above, C1's slot carried in the state, C2's
  `refused` kind and its refusal of the embedder's keys, C4's rows for
  the new operation kinds in a table of their own, C5's cap read from the
  run's snapshot with nothing parked, and C8, rewritten for a shipped
  Milestone 7. Read them all at slice planning.
- **Decided at the final audit (2026-12-03).** A summary regeneration
  is not refused while an embedder swap is pending or while the
  classifier hold is up: canon disables its button only in flight or
  while the branch is held until restart.
- **Slice 7c.6 cut to its embed bound (2026-12-31).** It was to list
  only what the turns need and trim the periodic pass's prompt to its
  model's window. Tried at planning on one hard scene with one model,
  the shorter prompt lost the characters the prose means by their
  description, so no pass drops a description, and the small-window
  problem is parked until it shows in real use
  ([`parked.md → The pass lists the whole roster`](../../../parked.md#the-pass-lists-the-whole-roster)).
  Canon's Prompt budget section and `classifier.prompt_trimmed` are gone.
- **Decided before this promotion.** Era flips and both Calendar tabs
  are M8.3's; both Translation forms and the Pack tab are parked;
  `classifierWindowMaxEntries` stays internal (2026-12-01).
- **Facts a slice's first task settles.**
  - 7c.8: whether the estimator and a turn assemble their context
    through one function, or the estimator is a second builder held to
    the first by the parity test. Its doc recommends the first and
    writes both out.
- **Canon that disagrees with itself, for the slice that touches it.**
  - How the Tools switch shows under `single`: `model-settings.md` has
    it disabled with no effect, `chapter-close.md` has the effective
    mode always `shared`. 7c.5 settles what the control shows and
    whether picking `single` writes `closeTools`.
  - Where `classifierContextEntries` sits: canon lists it under both
    Prompt context and Classifier, the wireframe under Classifier, the
    code under Prompt context. 7c.3 fixes the doc to the code.
  - Which change marks a chapter's embedding stale: `chapter-close.md`
    says title or summary; `retrieval.md` and the code say summary or
    theme. 7c.7 fixes the first.
  - The reset log's trigger list has no value for the empty-finish
    clear 7c.5 builds. 7c.5 adds one.
  - `story-settings.md` says the screen adds tab-jump and reset
    commands to the Actions menu; `actions-menu.md` says its contextual
    zone is empty. 7c.1 fixes the first.
  - `observability.md` and `chapter-close.md` log an event at `info`, a
    level the logger doesn't have and the first doc's own logger
    contract rules out. 7c.5 logs it at `debug` and fixes the lines.
  - `actions-menu.md` has the story tools present only when a story is
    open; C2 builds them for any story in scope. It says the same of
    `GO TO`, which the menu already builds for Story Settings of a story
    that isn't open. 7c.2 rewords both.
- **Milestone 7b's contracts exist only on paper** until its slices
  land, the run summary type among them. A slice that shares a file with
  one re-checks it against `main` at planning.
- **What M8 takes.** The story-language field
  ([M8.1](../../roadmap.md#m8--vault-parent-shell--story-language)),
  which joins the Generation tab (7c.2) and the Composer tab (7c.9).
- **Sizes.** About 12, 19, 14, 14, 22, 3, 18, 18 and 18 tasks, as the
  slice docs count them. 7c.5 is the largest, and stays one slice
  because its two halves meet where a task's tool list is sent. Its doc
  writes out a fallback split, should its plan land well past that:
  two stacked PRs, the lore cap, then the switches with their controls
  in the form.
  7c.1 and 7c.2 were one slice until the contract audit priced it well
  past twenty.
