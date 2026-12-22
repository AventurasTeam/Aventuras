# Milestone 7c: Story Settings, Story Defaults and the memory engine

## Goal

Every story setting is real. Story Settings' Generation tab edits a
story's mode, narration, genre, tone and setting, and its lead field
sets the branch's lead. Its Memory tab shows what the classifier is
doing, lets the user switch piggyback and see how it fared, and says
how much of the model's window the budgets leave. App Settings' Story
Defaults mirror those controls for new stories. Behind the screens the
memory engine's remaining switches work: a close runs one conversation
or shared tools when its profile says so, the lore cap is a setting, the
periodic pass sizes its prompt to its model's window, and a closed
chapter's summary can be regenerated.

## Why now

These settings configure engines Milestones 3 to 6 built, and most have
had a stored value with no control since. The screens wait on
[Milestone 7](../07-providers-app-settings-onboarding/milestone.md)
for three things: the settings shell and its save session (its
[C3](../07-providers-app-settings-onboarding/milestone.md#c3--the-app-settings-shell-and-its-save-session)),
the settings write operations (its
[C2](../07-providers-app-settings-onboarding/milestone.md#c2--settings-writes)),
and the shared model settings form. The four engine slices wait on
nothing and can start before Milestone 7 lands.

## Narrative / overview

**Four engines that need no screen, then five screen slices.** The
roadmap drew eight slices. Research kept the count but moved work
between them, and the contract audit split the largest in two.

**The engine track** starts at once.

- [Slice 7c.4](./slices/04-bundled-pack-guard.md) makes CI prove that
  every bundled template reads only the variables its caller supplies
  and every include is allowed. It lands early so the other slices'
  prompt edits are checked as they rebase.
- [Slice 7c.5](./slices/05-close-conversations-lore-cap.md) gives a
  chapter close its two profile switches, one conversation per part and
  shared tools, and turns the lore cap from a constant into a stored
  setting the close reads at its start.
- [Slice 7c.6](./slices/06-periodic-pass-window.md) makes the periodic
  classifier build a lean prompt and trim it to its model's window,
  and bounds the description embeds a hung embedder can stall a turn
  on today.
- [Slice 7c.7](./slices/07-regenerate-summary.md) adds the
  `chapter-summary-regen` run and wires the Chapter Timeline's
  `Regenerate summary` button, which has rendered disabled since Slice
  5.7.

**The screen track** follows Milestone 7.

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
of smaller ones is R6. Each changes canon; all but R6.6, a slice's
own, landed by 2026-12-04 ([C9](#c9--canon)).

Milestone 7 and
[Milestone 7b](../07b-diagnostics-hub-probe/milestone.md) are planned
and not built, so this milestone reads their contracts on paper.
[C8](#c8--shared-files) lists every file two of the three milestones
edit.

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
- [Slice 7c.6](./slices/06-periodic-pass-window.md) — the periodic
  pass fits its window, and the reconcile embed timeout (C6)
- [Slice 7c.7](./slices/07-regenerate-summary.md) — the
  `Regenerate summary` run and its Timeline button (C6)
- [Slice 7c.8](./slices/08-memory-headroom.md) — memory headroom and
  budget warnings (C3)
- [Slice 7c.9](./slices/09-story-defaults.md) — Story Defaults: the
  Memory mirror, Composer, Suggestion categories, App-wide limits (C4)

## Dependency graph

```
day one:  7c.4   7c.5   7c.6   7c.7

M7's 7.14 ───────→ 7c.1
7c.1 ────────────→ 7c.2
M7's 7.1, 7.3 ───→ 7c.3
M7's 7.7 ────────→ 7c.8
M7's 7.12 ───────→ 7c.9
7c.3, 7c.8 ──────→ 7c.9
7c.5 ────────────→ 7c.9      (7c.5's lore cap PR alone)
M7's 7.11 ───────→ 7c.5      (one task, which may land as a later PR)

7c.1, 7c.2 ┄ 7c.3, 7c.8   (no edge: the Story Settings route, C8)
7c.3 ┄ 7c.8           (no edge: the Memory knobs' files, the route's
                       memory branch, the estimator's piggyback
                       input, C3)
7c.2 ┄ 7c.9           (no edge: the Composer controls, C4)
7c.2 ┄ 7c.7           (no edge: the Chapter Timeline route, C8)
7c.4 ┄ 7c.8           (no edge: `generation-context.ts` and its test,
                       C8)
7c.6 ┄ 7c.8           (no edge: the `lib/ai` barrel, C8)
7c.5 ┄ 7c.7           (no edge: `chapter-close-metadata.ts`, C8)
7c.6 ┄ 7c.7           (no edge: `periodic-classifier.ts` and the run
                       summary type, C6)
7c.4 ┄ 7c.5, 7c.6, 7c.7   (no edge: a prompt edit after the guard
                           lands is declared in the registry, and
                           7c.4's parity tests pin renders the other
                           three change, C7)
7c.5 ┄ M7's 7.1, 7.6, 7.15   (no edge: the tool step's test file and
                              two close test helpers, C8)
7c.5 ┄ M7b's 7b.1     (no edge: the close's boundary phase, C8)
7c.5 ┄ M7's 7.6, 7.11, 7.14  (no edge: the owner table and the form,
                              C5)
7c.5, 7c.6, 7c.7 ┄ M7's 7.15 (no edge: an app-settings read inside a
                              run takes the run's snapshot, C8)
7c.6 ┄ M7's 7.1, 7.15, M7b's 7b.1, 7b.6   (no edge: one pass body, C8)
7c.7 ┄ M7's 7.1, M7b's 7b.1, 7b.3   (no edge: the metadata call's
                           tests, the summary type, a pipeline
                           literal, the undo copy, C6 and C8)
7c.3 ┄ M7's 7.7, 7.15, M7b's 7b.1, 7b.6   (no edge: the per-turn
                                             files, C8)
7c.2 ┄ M7's 7.10, M7b's 7b.4  (no edge: the Actions menu, C8)
7c.3 ┄ 7c.7           (no edge: `per-turn.ts` and two test files, C8)
7c.4 ┄ M7's 7.3, 7.15 (no edge: one description line; the context
                       the new parity tests build, C7 and C8)
7c.8 ┄ M7b's 7b.2     (no edge: three row texts in the retrieval run,
                       C8)
7c.8 ┄ M7's 7.14      (no edge: both push the `Set window` link from
                       Story Settings, C1)
7c.9 ┄ M7's 7.9, 7.10, 7.11, 7.13   (no edge: the tab registry, its
                                      test, the settings barrel, C4)
```

The dotted lines name the pairs that share logic. C8 lists every
shared file, and a pair that only appends to one barrel, test table or
mount list is there and not here.

- **Day-one startable:** 7c.4, 7c.5, 7c.6 and 7c.7. None reads anything
  Milestone 7 or 7b builds. They do share files with each other, each
  under a pair above: `periodic-classifier.ts`, two chapter-close
  metadata files, the prompt files 7c.4 guards, and the run summary
  type.
- **7c.1 follows Milestone 7's Slice 7.14,** which follows 7.4, 7.11
  and 7.15. So every one of those is ordered before 7c.1 and 7c.2, and
  none is a pair of theirs. 7.4 renames the settings shell and decides whether the save
  session is generalized; 7.14 adds the Models tab's `slot` landing,
  which the per-tab guard has to cover.
- **7c.2 follows 7c.1.** Both edit the route and the session, and the
  Generation tab's sections are the first new ones under the per-tab
  rule.
- **7c.3 follows 7.1 and 7.3,** which take the bare `lastError` and the
  piggyback gate out of this milestone's roadmap bullets. Its status
  block reads the first and its toggle rests on the second.
- **7c.8 follows 7.7,** which builds the `Set window` landing. It
  doesn't wait for 7.14: that slice pushes the same link inline and
  exports no helper, so the two are a pair.
- **7c.9 follows 7.12,** which follows 7.3, 7.4 and 7.7, for the
  operations, the tab registry and the Memory tab's embedder card; and
  **7c.3, 7c.5 and 7c.8** for the toggle, the cap's column and the
  budgets' summary slot. Of 7c.5 it needs the lore cap alone: the
  column, the schema key and its bounds. If 7c.5 lands as the stacked
  PRs its fallback split names, 7c.9 waits for the first.
- **One task of 7c.5 waits for 7.11**: the two close switches' controls
  in the model settings form. If 7.11 hasn't landed when the engine is
  ready, that task ships as a PR of its own, and 7c.9 doesn't wait for
  it.
- **7c.8 and 7c.1 share no edge.** 7c.8's headroom reads stored values
  for the other tabs. Until 7c.1 lands that ignores an unsaved change on
  another tab; after, no such change can exist.
- **Critical path:** inside this milestone, 7c.1 → 7c.2 and 7c.8 →
  7c.9. Counting Milestone 7 it is 7.3 → 7.4 → 7.7 → 7.12 → 7c.9, or
  7.7 → 7.11 → 7.14 → 7c.1 → 7c.2.

## Slice contracts

Sequencing carries most of this milestone. The contracts pin what two
slices build side by side, what a later slice must not have to
rediscover, and what this milestone changes under Milestone 7's and
7b's slice docs.

### C1 — Story Settings saves per tab

Provider: [Slice 7c.1](./slices/01-story-settings-per-tab-saves.md).
Consumers: 7c.2, 7c.3, 7c.8, and Milestone 7's Slices 7.4 and 7.14,
whose docs this milestone's commit amends.

Today one session covers the whole screen. Every panel stays mounted so
a draft survives a tab switch
(`components/shells/settings-shell.tsx:105-107`), the route
selects a tab with no guard (`app/story-settings/[storyId].tsx:169-175`),
and a save merges every dirty section into one write
(`components/story-settings/save-session.tsx:305-331`).

- **One tab is dirty at a time (R1).** A change of tab while the
  session is dirty goes through the session's leave request, which
  raises Save, Discard or Cancel and runs the change once the session is
  clean (`save-session.tsx:410-447`). The session core needs no change:
  a commit already merges only dirty sections (`:270,309-310`), and
  with one tab dirty those are the tab's own.
- **One guarded entry selects a tab for the user:** `requestTab`, which
  takes a tab id and an optional slot. Every press and every arriving
  link calls it: the rail (`[storyId].tsx:382`), the
  phone's back from a tab to the list (`:222-225`), the breadcrumb's
  settings segment (`:333`), the status pill's jump to Memory (`:375`),
  and a `tab` parameter arriving on the mounted screen (`:159-163`). It
  does nothing when its target is already shown.
- **What the guard released selects plainly.** The switch a leave
  request queued, and the pin below, call the unguarded `selectTab`,
  the route's existing select. The tab the shell shows stays
  `activeTab`; other slices read it under that name. A
  queued switch runs in the same tick as Discard or as a save's end
  (`save-session.tsx:377-389,435-438`), before the sections have
  published clean, so sent back through the guard it would raise the
  prompt a second time over a clean session.
- **A parameter that arrives while dirty is deferred, not held.** The
  session tells nobody when a queued leave is cancelled
  (`save-session.tsx:429-433,457-461`), so the route can't restore a
  parameter on Cancel. Instead, when a switch is deferred the route
  sets `tab` back to the shown tab at once, and the queued switch sets
  it forward when it runs. The sync runs in an effect, after the
  sections have published their dirty state, not during render, where
  it runs today. It compares against the last parameter it saw, as
  `syncTabParam` does (`components/story-settings/tabs.ts:47-50`), so
  the forward write doesn't come back through the guard, and a second
  press of the same link changes the parameter again and re-raises the
  prompt. The parameter present at mount still seeds the first render
  (`[storyId].tsx:159-161`), so a cold link doesn't flash another tab.
- **A `slot` rides with its tab.** Milestone 7's Slice 7.14 adds the
  Models tab's `slot` landing beside `tab`. The slot is handed to the
  panel only when the switch has run, and cleared with the `tab` reset
  when the switch is deferred; the queued switch sets both forward.
  Handing it to the hidden, mounted panel would consume the landing
  where nobody sees it. Every select writes `slot`, empty unless the
  switch carries one, so a slot can't outlive the switch it came with.
- **On phone the bar sits on the tab's own pane,** and the collapse to
  the tab list is guarded. The shell renders the bar below both panes
  on phone today (`settings-shell.tsx:69`, `barBelowPanes`); whichever form
  Slice 7.4 gives that in the shared shell, Story Settings keeps the
  old placement until 7c.1 turns it off.
- **A tab shown by default is selected once it is dirty.** Desktop
  shows the first tab without selecting it (`:179-180`). When the
  session turns dirty with no tab selected, the route selects the shown
  tab, plainly. Without this a window narrowed past the phone
  breakpoint, or a folded device, would show the tab list over a dirty
  tab with no bar. The session's snapshot already says whether it is
  dirty, so this needs nothing new from it.
- **Panels stay mounted.** A clean tab's draft is its stored values, so
  nothing is lost, and the embedder block keeps its state.
- **What a section may assume.** A section on one tab reads stored
  values for everything another tab owns. 7c.8's headroom line reads
  the Memory tab's draft, the stored `definition` and the stored
  narrative override.
- **A link out asks first.** A control that leaves the screen from a
  dirty tab goes through the session's leave request: the breadcrumb
  does today (`:325`), and 7c.3's `entry #n` links and 7c.8's
  `Set window` do the same. Slice 7.14's `Set window` on an override
  row is the same push, written inline there. The shared form is
  `useSetWindowPush()` in `components/story-settings/set-window.ts`,
  which returns a function taking one reference, a provider id and a
  model id together, as Slice 7.11's form hands it;
  whichever of 7.14 and 7c.8 lands second moves the push into it or
  calls it.
- **If 7.4 generalized the session,** its per-tab rule is the shared
  core's and 7c.1 turns it on for Story Settings. **If 7.4 built a
  second session,** 7c.1 makes the route-level change above against
  Story Settings' own. 7.4's Implementation notes say which; 7c.1's plan
  reads them first.
- **The run gate is unchanged.** Every field and Save disable while a
  run is in flight (`[storyId].tsx:202-208`).
- **The rail.** `pack` and `calendar` leave `STORY_SETTINGS_TAB_GROUPS`
  (`components/story-settings/tabs.ts:8-11`), and so does `translation`
  until M8 brings it back: an id kept in the list without a rail entry
  would let a link select a pane the shell never renders. `advanced`
  gets its panel (R6).

### C2 — The definition save and the lead

Provider: [Slice 7c.2](./slices/02-generation-tab-lead.md). Consumers:
7c.8, which reads the stored definition; 7c.9, through the Composer
controls ([C4](#c4--what-story-defaults-writes)).

Nothing writes `stories.definition` after creation. A section
contributes a settings patch and a column patch and nothing else
(`save-session.tsx:36-40`).

- **A section can patch the definition.** `SectionRegistration`
  (`save-session.tsx:519-570`) gains
  `getDefinitionPatch?: () => Partial<StoryDefinition>`, under the
  contract `getColumnPatch` has: top-level keys, each value replaced
  whole, disjoint across sections, checked by `reportKeyCollision`
  (`:113-134`). `StorySettingsSessionPatch` gains `definition?`.
- **The definition is written with the rest.**
  `saveStorySettingsSession`
  (`lib/actions/stories/update-story-settings.ts:76-126`) writes the
  definition keys in the transaction that writes settings and columns
  and refuses unknown keys as it does for settings. It parses the
  definition it reads back, then patches the open story's `definition`
  beside its `settings` (`:123-124`). A run reads the open story's
  definition (`lib/pipeline/definitions/generation-context.ts:390`), so
  without that patch the next turn would use the old one.
- **A missing or unreadable definition is a state, not a crash.** The
  panel data hands `definition` through unparsed today
  (`components/story-settings/panel-data.ts:65`). 7c.2 parses it into
  `StoryDefinitionState`: ok with the definition, missing, or corrupt
  with the stored mode when that much is readable, so a definition
  broken elsewhere doesn't gate the Composer controls off. 7c.8's
  headroom line reads that state and parses nothing itself. The Generation panel renders each, and the
  action refuses a definition patch over a missing or corrupt column: a
  key-by-key write into a null column writes nothing and would report
  success.
- **The lead is not in the save (R2).** The field calls `setBranchLead`
  or `unsetBranchLead` (`lib/actions/stories/set-lead.ts:113-154`) when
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
  across the awaited transaction. That is what serializes it against
  an unset: the unset reads the stored definition and writes in a
  transaction of its own (`:141-153`), so a check folded into the
  save's batch could still commit inside that gap. The action reads the
  current branch before taking the lock, reads the stored definition
  and the lead inside it, and keeps its gate check after those reads
  with no await before the write (`update-story-settings.ts:91-95`). It takes no other lock, so the
  lock's order rule holds. A save with no definition takes no lock.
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
  toast (`[storyId].tsx:75,93-98`). The new reason is its own member
  and the route maps it to the lead copy. Nothing in the session turns
  a commit error into `invalid` today (`save-session.tsx:332-355`), so
  7c.2 adds an error class the session reports as `invalid`, not
  `rejected`. The bar shows only a section's own published reason, and
  a section whose lead read is pending or failed publishes none, so the
  route also toasts the lead copy on that refusal and refreshes the
  lead query: a refused save is never silent.
- **One tab, two sections.** The Generation panel owns the definition
  draft and hands its `mode` to the Composer controls as a prop, where
  Authoring aids reads the stored one today
  (`components/story-settings/authoring-aids-panel.tsx:139-141`); that
  panel's `definition` prop becomes `mode`. No session API crosses
  sections. The two sections' order in the save bar
  is by section id today; 7c.2 picks ids or a rank that puts the
  definition first.
- **Nothing clears another branch's redo (R3).**
- **`Set lead character…` opens one picker, hosted at the app's root.**
  The picker is `LeadPickerHost`
  (`components/entity/lead-picker-host.tsx`), mounted in
  `app/_layout.tsx` right after `ChapterOverlaysHost` (`:121`) and
  opened through `leadPickerStore` in `lib/stores/ui/lead-picker.ts`. It uses the lead query above, so it works where the story's
  rows aren't loaded, and the Generation tab's field uses the same
  query and the same two actions.
- **The picker's opener is not the close modal's.** That opener runs
  the focused screen's unsaved-changes guard first
  (`lib/stores/ui/chapter-overlays.ts:130-153`), and its host drops a
  request for a story that isn't open. The picker writes at once and
  leaves nothing, so its opener runs no guard: on a dirty Generation
  tab waiting for a lead, a guard would offer only to discard the
  change the lead is for. Its host accepts any story's branch.
- **The menu's group no longer hangs on the close entry.** The Actions
  menu builds its story tools only when given a closable chapter
  (`components/compounds/app-actions-menu.tsx:74-80`,
  `components/compounds/story-tools-group.ts:16`), which is also where
  the gate reason comes from, and Story Settings passes it only for an
  open story (`[storyId].tsx:354-362`). 7c.2 builds the group whenever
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
session (`components/story-settings/memory-knobs-panel.tsx:44-52`).

- **`piggybackMode` joins the Memory knobs' draft** (7c.3). It becomes
  a key of `MemoryKnobsDraft`
  (`components/story-settings/memory-knobs.ts:9-26`) and its toggle
  renders in `ClassifierCadenceSection`
  (`memory-knob-sections.tsx:265-326`), so the `memory-knobs` section
  still owns every classifier key and no second section splits them.
  The toggle is never disabled by the model's capability; it disables
  with the panel during a run, as every field does.
- **What only a story has goes in slots** (7c.3).
  `ClassifierCadenceSection` gains two optional props, each a node:
  `recordSlot`, rendered under the toggle, and `statusSlot`, rendered
  at the section's end. `MemoryKnobsPanel` passes them through as it passes
  `embedder` (`memory-knobs-panel.tsx:27,69`), and the route supplies
  them in its Memory branch (`[storyId].tsx:290-305`) with the story's
  current branch and run gate. Story Settings fills them with the
  piggyback record and with the status block and `Run classifier now`;
  these read the database and the generation store, and sit outside the
  save session. Story Defaults leaves both empty.
- **The budgets' summary is a slot** (7c.8). `RetrievalBudgetsSection`
  (`memory-knob-sections.tsx:328-374`) gains an optional `summarySlot`
  that replaces its plain total line. `budgetTotalOf` in
  `memory-knobs.ts` takes the draft's budgets and returns their sum, or
  null while one is invalid. The headroom line needs the draft, which
  `MemoryKnobsPanel` owns (`memory-knobs-panel.tsx:40`), so the panel
  takes `budgetsSummary`, a function from the draft to the node it puts
  in the slot, and the route supplies it. Story Defaults, which
  composes the sections itself, passes its own node: the total against
  the default narrative window.
- **The estimator reads `piggybackMode` from the draft.** After Slice
  7.3 the mode alone decides whether piggyback fires, and with it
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
which exist on paper only: names below that those slices' plans change
follow the plans.

Today one writer touches the default story settings, and it writes the
backend alone (`lib/actions/settings/embedder.ts:17-33`). The default
suggestion categories have no writer, and the lore cap is a constant.

- **Memory and Composer are form tabs (R6).** Slice 7.4's registry test
  pins three things 7c.9 changes: every tab but Providers and Profiles
  is instant, `composer` is among the ids and outside the rail, and
  Memory's panel is the embedder card alone. 7c.9 makes both form tabs,
  puts `composer` in the rail, and gives Memory a panel that holds the
  card. The embedder card and its effective-dimension row stay
  write-at-once inside the Memory tab, as the Providers tab already
  mixes a saved form with immediate actions.
- **Three operations join `AppSettingsOp`.** Slice 7.3 builds the union
  with three kinds and writes that this milestone adds a fourth; it
  adds three:
  - **Patch the default story settings.** Keys to set and keys to
    remove, typed to an allow-list: the Memory knobs' keys, Keyword
    retrieval's among them, `piggybackMode`, and the four Composer
    keys. It never carries `embeddingBackend` or `effectiveDim`, which
    the card's own writers own, or any per-story operational key. A
    Save that could write them would put back a dimension the card had
    just cleared.
  - **Set one mode's default suggestion categories.** The mode's array
    is replaced whole; the other mode's is untouched. The value lives
    beside the default story settings, not inside them
    (`lib/db/app-settings/app-settings-schema.ts:109-113`).
  - **Set the lore cap.** An integer from 0 to 20.
- **They follow 7.3's rules for an operation:** the stored value is
  patched in JS and parsed before any SQL is built, and an unknown key
  throws.
- **Two of Slice 7.3's tests change.** Its type test pins exactly three
  operation kinds, and 7c.9 makes it six. Its rehydrate test holds a
  table of writers; the three operations go through the one commit
  function and export no writer of their own, so nothing forces a row,
  and 7c.9 adds one per kind anyway.
  Slices 7.9, 7.10 and 7.13 add rows to the same table and entries to
  the same registry; whichever lands later keeps the others'.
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
  (`authoring-aids-panel.tsx:111-130,139-169`). 7c.9 lifts the four
  Composer controls into `ComposerControls`
  (`components/story-settings/composer-controls.tsx`), which takes
  `value`, `onChange`, an optional `mode`, and `disabled` with its
  reason. `mode` is a story mode or one of the two problems Authoring
  aids reports today, a missing definition and an unrecognized mode
  (`authoring-aids-panel.tsx:139-155`). With no mode nothing is gated
  on it, and the wrap POV control shows first person when no default is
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
Consumers: 7c.9, and Milestone 7's Slices 7.6, 7.11 and 7.14.

- **Two optional keys join the model settings.** `closeConversation`
  (`split` or `single`) and `closeTools` (`separate` or `shared`) join
  `modelSettingsSchema`. `single` forces `shared`. Unset reads as
  `split` and `separate`, what a close runs today.
- **A third slot value.** `FIELD_SLOTS` (`lib/ai/model-settings.ts:6-13`)
  types each field as `'all'` or `'agents'`; the two keys take a new
  value, `'lore-mgmt'`. `overrideFieldsOf` (`:25-27`) gains a third
  branch, so an agent profile and a `lore-mgmt` override hold the keys
  and no other override does. `modelSettingsOf` keeps only listed
  fields (`:17-22`); the table's type makes a schema key missing from
  it a compile error (`:13`), so the two can't drift.
- **Milestone 7 edits the same table.** Slice 7.6 renames `thinking` to
  `reasoning` there, and Slice 7.11 adds `ownerFieldsOf` beside
  `overrideFieldsOf`, with tests that list each owner's fields. The
  second to land keeps both: if 7.11 has landed, 7c.5 gives
  `ownerFieldsOf` the new value and updates those lists. 7.11's draft
  helper carries a field its owner doesn't show through untouched, so a
  stored close key survives a form that doesn't render it.
- **The form's controls are one task** of 7c.5, in Slice 7.11's
  `ModelSettingsForm`: the two switches under a Chapter close label,
  shown where the owner table says, with the Tools switch's state under
  `single`. It waits for 7.11, and if it ships as a later PR that PR
  has a review of its own, recorded in the slice's Implementation
  notes. Slice 7.14 adds a prop and a story to the same form; the
  second to land keeps the other's. 7.14's override
  rows then show the switches on `lore-mgmt` with no edit of their own.
- **A carried conversation never holds a system message.** A part's
  later tasks get their instructions through the call's system half or
  a user message. The AI SDK version Slice 7.1 moves to rejects a
  system message inside the messages a step sends
  (`lib/ai/tool-step.ts:181`). The carrier fits the request's existing
  `messages`, and the resets read the window stop a non-first call
  already returns (`:240-247`), so 7c.5 edits no line of that file,
  only its test.
- **The lore cap is stored.** `app_settings.close_lore_create_cap`,
  integer, `NOT NULL DEFAULT 3`; `closeLoreCreateCap` in the config
  schema, the defaults and the store's field lists
  (`lib/stores/app-settings/app-settings.ts:37-52,64-82`), with its
  bounds exported from `lib/db` as `CLOSE_LORE_CREATE_CAP_MIN` and
  `CLOSE_LORE_CREATE_CAP_MAX` for 7c.9's operation and control. The
  constant goes (`lib/pipeline/definitions/close-agent/lore-tools.ts:27`). 7c.5
  builds no writer and no control: C4's operation and row are 7c.9's.
- **A close reads the cap once, at the top of its first phase,** before
  the boundary call and before the early return a re-run takes, and
  parks it for every part. Phase 0's catch-up passes are runs of their
  own and read nothing here. If Milestone 7's Slice 7.15 has landed,
  the read is the run's settings snapshot
  ([its C4](../07-providers-app-settings-onboarding/milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story));
  if not, 7.15's doc gains the site. The read is not in
  `chapter-close-metadata.ts`, which 7c.7 reuses
  ([C8](#c8--shared-files)).
- **The migration** follows C8's rule.

### C6 — A new run kind, and two run summaries

Providers: [Slice 7c.7](./slices/07-regenerate-summary.md) and
[Slice 7c.6](./slices/06-periodic-pass-window.md). The other side is
Milestone 7b's
[C1](../07b-diagnostics-hub-probe/milestone.md#c1--what-the-sinks-hold).

- **`chapter-summary-regen` joins the framework** (7c.7): `BlockingKind`
  (`lib/pipeline/types.ts:169-174`), `PipelineInputMap` with
  `{ chapterId: string }` (`:117-119`), and the `blockedBy` of the four
  mutating pipelines: `per-turn.ts:612`, `periodic-classifier.ts:431`,
  `chapter-close.ts:45` and `suggestion-refresh.ts:256`. Five tests pin
  those arrays. It declares no `anchorMode`, so it takes Milestone 7b's
  default.
- **It is not interruptible, and nothing is exhaustive over run
  kinds,** so every site below compiles unchanged and does the wrong
  thing unless 7c.7 edits it:
  - The banner picks its run through a selector that skips a run that
    isn't interruptible (`lib/stores/generation/generation.ts:459-469`).
    Undo, rollback and the reader's Send share that selector, so 7c.7
    adds a selector for the banner and leaves that one alone.
  - The banner's label is null for a kind it doesn't know, and a null
    label hides the banner
    (`components/compounds/use-memory-run-banner.ts:71-78`).
  - The banner's Cancel aborts interruptible runs only (`:488-494`).
    For this run it goes through `awaitRunTerminal` with `'cancel'`
    (`:474-486`), as the reader cancels a turn
    (`components/reader/send-run.ts:38-42`).
  - The reader's pill falls back to the same selector
    (`send-run.ts:28-30`), and its phase table has no entry for the
    kind, so the run would read as generating narrative
    (`components/reader/generation-phase.ts:17-21,44-49`).
  - A start refused because this run is in flight reads from a table
    of blockers that lacks the kind
    (`components/reader/system-entry-actions.tsx:352-358`).
  - Story Settings' and the Timeline's gate reason and pill phase fall
    to their generic text
    (`components/story-settings/generation-run.ts:114-119,164-169`).
- **It ships with one phase (R6).** `chapter-metadata` only.
  `display-translation` is M8's to add.
- **Its inputs come through the close's own read.** The metadata
  phase's input read (`chapter-close-metadata-call.ts:99-125`) holds one
  of the six app-settings reads Slice 7.15 moves, and takes the latest
  chapter's summary as the previous one (`:117`). 7c.7 parameterises
  that read; it doesn't fork it, so the run keeps one settings read
  that 7.15 moves once.
- **The run summaries.** 7c.7 records
  `{ kind: 'chapter-summary-regen', chapterId, sequenceNumber }` through
  `turnCaptureSink.recordSummary(actionId, summary)`. 7c.6 moves the
  periodic pass's summary to after the fit, with the fitted window's
  positions, where Slice 7b.1 records it after the empty-window return.
- **Whichever of 7b.1, 7c.6 and 7c.7 lands first builds the type
  whole:** all five variants and the sink method, in
  `lib/diagnostics/types.ts`, the turn-capture sink and the diagnostics
  barrel, to 7b's C1. The others keep it. If 7c.6 has landed, 7b.1
  records nothing at the empty-window return.
- **7c.6 and 7c.7 both edit `periodic-classifier.ts`:** 7c.6 the pass
  body (`:196-334`), 7c.7 one array (`:431`). Different lines.

### C7 — Prompts after the guard lands

Provider: [Slice 7c.4](./slices/04-bundled-pack-guard.md). Consumers:
7c.5, 7c.6, 7c.7, and Milestone 7's Slice 7.3.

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
  at `TEMPLATE_VARIABLES`. 7c.5 changes what a close task is told, 7c.6
  what the classifier's context lists, and 7c.7 parameterises the
  metadata call. Whichever lands second keeps the test passing on the
  keys it supplies.
- **What the check can't see.** The template library analyses each
  macro once, at its first include site, so a name a second site leaves
  unbound goes unreported, whether the first site bound it by an
  argument or by a loop around the include. It also never reads the
  expression string of its six expression filters. 7c.4 closes the
  first for the bundled pack with two tests: every include site of a
  macro passes the same arguments, and at every site each name the
  macro reads is an argument there or a variable the template's caller
  supplies. It pins the second with a test over every such filter and
  a line of canon.
- **Who edits prompts here.** 7c.5 adds the cap's wording at 0 to the
  lore task's template, which would otherwise read "at most 0 new lore
  rows", and may change what a carried conversation's later tasks are
  told. 7c.7 reuses the chapter metadata templates. 7c.6 changes no
  template: the lean baseline nulls fields the template already guards.
  It does reword three variable descriptions in the registry, which
  describe the whole-branch listing it removes, inside the entries 7c.4
  restructures.
- **One shared line with Milestone 7.** Slice 7.3 rewrites the
  `piggybackFires` description (`templateContextMap.ts:385`) inside the
  definitions 7c.4 restructures. The second to land rebases and keeps
  7.3's wording.

### C8 — Shared files

Three milestones are planned over one tree. This lists every file two
of them edit. Each unordered pair's "second to land" job is an
acceptance criterion in both slice docs, and Milestone 7's and 7b's
docs gain theirs in this milestone's commit. An ordered pair needs
none: the later slice reads the earlier one's result.

**With Milestone 7.**

- **The settings shell.** Slice 7.4 renames
  `components/shells/story-settings-shell.tsx` and makes its test id
  and rail constant generic. 7c.1 follows it and edits the renamed
  file.
- **The Story Settings session and route.** 7.4 may generalize
  `components/story-settings/save-session.tsx` and edits the route's
  shell import and props; 7.14 adds the `slot` parameter to
  `app/story-settings/[storyId].tsx` and a parser beside `syncTabParam`
  in `components/story-settings/tabs.ts`. 7c.1 follows both
  ([C1](#c1--story-settings-saves-per-tab)). The session's
  `getColumnPatch` channel and its `confirm` outcome are Story
  Settings' own and must survive a generalization; 7.4's criterion that
  Story Settings' tests pass with only import edits is what holds them.
- **`components/story-settings/memory-panel.tsx`.** 7.5, 7.12 and 7.16
  edit the embedder block. This milestone doesn't edit the file: the
  classifier's slots are on the knobs panel (C3).
- **`locales/en/story-settings.json`.** 7.3 and 7.16 add and remove
  keys in it. This milestone adds keys, removes five dead ones (7c.1)
  and renames none.
- **The Actions menu.** `components/compounds/app-actions-menu.tsx` is
  edited by 7.10 (`:63`), 7.15 and 7b.4 (`:84`); 7c.2 edits the story
  tools group it builds at `:74-80` and
  `components/compounds/story-tools-group.ts`. The pure menu's stories
  and test are shared with 7.15 and 7b.4.
- **`app/_layout.tsx`.** 7.7, 7.9, 7.10, 7.13 and 7b.1 each add a
  mount there; 7c.2 adds the lead picker's host
  ([C2](#c2--the-definition-save-and-the-lead)). One line each.
- **`lib/ai/tool-step.test.ts`.** 7.1 rewrites the function under it:
  the system parameter (`tool-step.ts:188`), the run bound, which
  becomes one per attempt (`:183-204`), and `outcome`, whose expired arm
  goes (`:257-269`); 7.15 changes an argument the test pins. 7c.5 edits
  no source line there ([C5](#c5--a-closes-switches-and-the-lore-cap))
  and adds one carried-history case, which must pass under 7.1's
  version with no system message in the messages.
- **Two close test helpers.** 7.15 makes the close agent's
  phase-context helper and the close awareness fixture delegate to its
  shared builder; 7c.5 makes the same two park the lore cap.
- **`lib/ai/model-settings.ts`, the model settings schema and
  `components/compounds/model-settings-form.tsx`.** 7.6, 7.11 and 7.14
  ([C5](#c5--a-closes-switches-and-the-lore-cap)).
- **`lib/ai/index.ts`.** 7.1, 7.2, 7.3, 7.6 and 7.11 append exports;
  7c.6 appends two and 7c.8 one.
- **`lib/ai/context-window.ts` and `lib/ai/window-check.test.ts`.** 7.1
  edits one literal and adds two `case` labels in the first, edits two
  lines of the second and runs the test file as its regression net for
  the SDK move. 7c.6 adds a count helper to the first and both
  7c.6 and 7c.8 add their parity cases to the second. If either has
  landed, 7.1 keeps those cases passing, and the helper follows any
  change to how the system half reaches a request.
- **`scripts/mock-llm/routing.ts` and its test.** 7.6 changes how a
  forced-structured request is routed; 7c.5 adds the read of which
  close task a request belongs to.
- **`lib/db/app-settings/` (schema, defaults), the app settings store
  and `lib/actions/settings/reset.ts`.** 7.3 owns the provider and
  profile shapes, 7.9 the appearance block, 7.10 the language seed and
  the reset. 7c.5 adds one top-level key to the first three, in no
  block another slice owns.
- **`lib/actions/settings/`, its barrel and the two pinned tests; the
  tab registry and its test.** 7c.9, with 7.9, 7.10, 7.11 and 7.13
  ([C4](#c4--what-story-defaults-writes)). No slice edits
  `app/settings/index.tsx` after 7.4.
- **`components/app-settings/settings-links.ts`.** 7c.8 uses 7.7's
  `Set window` builder and adds none.
- **Run-time settings reads.** 7.15 moves six reads of the app
  settings store onto the run's snapshot. 7c.5's lore cap is a seventh
  read of that kind: if 7.15 has landed it reads the snapshot, and if
  not, 7.15's doc gains the site. 7c.6's window resolve reads through
  the pass's existing read (`periodic-classifier.ts:193`) and 7c.7's
  run through the metadata call's (`chapter-close-metadata-call.ts:106`),
  so each moves with 7.15's own edit and adds no site.
- **`lib/pipeline/definitions/periodic-classifier.ts`.** 7.1 removes
  `PASS_TIMEOUT_DEFAULT_MS` and edits `:391-409`, the call at `:247`
  and its imports, 7.15 `:193`, 7b.1 `:201-214`, 7b.6 `:285`, 7c.6
  `:196-334` with the import (`:3`) and the known-happenings read
  (`:92-109`), and 7c.7 `:431`. 7c.6's edits surround 7.15's read
  and 7b.1's summary and sit beside 7b.6's embedder binding; whichever
  lands later keeps the others' lines.
- **`lib/pipeline/definitions/per-turn.ts` and
  `per-turn-piggyback.ts`.** 7.1, 7.3, 7.7, 7.15, 7b.1 and 7b.6 edit
  the first; 7.3, 7.15 (`:513`) and 7b.6 (`:639`) the second. 7c.3
  writes the in-block cut-off mark into the narrative report the first
  builds (`:466-475`), which it only logs today (`:393`), near 7.7's
  cut-off mark, and at the second's fallback rebuilds
  (`:445-463,676-687`). 7c.7 edits the `blockedBy` at
  `per-turn.ts:612`, inside the literal 7b.1 adds `anchorMode` to; each
  of those slices keeps the new entry there and in
  `periodic-classifier.ts`.
- **The chapter-close files.** 7.15 moves the settings read in
  `chapter-close-metadata-call.ts` (`:106`), 7.1 pins its bound tests
  there, and 7b.1 records the close's summary in
  `chapter-close-metadata.ts` after `:145` and in the boundary phase's
  two park functions (`chapter-close-boundary.ts:30-76`). 7c.7
  parameterises the call, reuses the part cut
  (`chapter-close-metadata.ts:81-107`) and gives the window lookup a
  phase name (`:31-49`); 7c.4 pins the merge render
  (`chapter-close-metadata-call.ts:192-195`); 7c.5 reads the lore cap
  at the top of the boundary phase (`chapter-close-boundary.ts:82-87`).
- **`lib/pipeline/types.ts` and the orchestrator.** 7.15 and 7b.1 edit
  both; 7c.7 adds a kind, an input and a progress event. 7c.7 also adds
  one name to a list in `eslint.config.js` (`:55-58`), where 7b.1 edits
  a comment.
- **A phase's context in tests.** 7.15 adds a required field to the
  phase context and a shared builder for tests. 7c.4's two new parity
  test files build contexts by hand; whichever lands second moves them
  onto the builder.
- **The resolver's failure kinds.** 7.3 adds one, and every exhaustive
  copy map over them must take it. 7c.7 adds such a map for its toast.
- **The in-story routes.** 7c.2 changes one prop line of the Actions
  menu in the reader, World, Plot and the Chapter Timeline
  ([C2](#c2--the-definition-save-and-the-lead)). Six Milestone 7 slices
  edit the reader's route; none edits that line.
- **`lib/prompts/templateContextMap.ts`.** 7.3, with 7c.4 and 7c.6
  ([C7](#c7--prompts-after-the-guard-lands)).
- **`lib/db/story-entries/entry-metadata.ts`.** 7.7 adds `modelRef` to
  two arms; 7c.3 adds `blockCutOff` inside `stateReport`. Different
  arms.
- **`lib/pipeline/definitions/per-turn-retrieval.ts`.** 7.5, 7.12 and
  7b.2 edit it; 7c.8 removes one comment that says the Story Settings
  warning doesn't exist yet (`:255-258`).
- **The Story Settings wireframe and screen doc.** The canon pass
  edited both for the rulings (2026-12-04); 7.16 edits the Embedder section of each,
  and 7c.3 and 7c.8 each their own section.
- **The Story Settings route, across milestones.** 7.4 edits its shell
  import and props and 7.14 its `slot` read and Models branch; 7c.3
  edits its Memory branch with neither ordered before it, and 7c.8 is
  unordered with 7.14. Different lines; the second to land keeps the
  other's.
- **Two schema test files.** 7.6 and 7c.5 both add cases to the story
  config schema's test and the app settings schema's test.
- **Read, not edited.** 7c.6 reads `phase-structured-call.ts` and
  `prompt-schema.ts`, which 7.1 edits; 7c.4's parity test reads
  `chapter-close-boundary-call.ts`, which 7.15 edits.
- **E2E harness and mock.** `e2e/harness/seed.ts`,
  `e2e/harness/mock-llm.ts` and the locator files gain helpers from
  7.2, 7.3, 7.6, 7.10 and 7.11, and from most slices here; each adds
  its own. 7c.5 queues tool-step replies per task in the E2E harness,
  for when five tasks share one tool list. In
  `scripts/mock-llm/completions.ts`, which 7.3 edits (`:110-114`), it
  only logs a request's task (`:141`); the dev mock's lanes stay keyed
  by tool list.

**With Milestone 7b.**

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
  `lib/embedder-swap/app-deps.ts` or `lib/boot/bootstrap.ts`, which
  7b.6 and 7.12 change: the bound wraps the call in `reconcile.ts`.
- **Run summaries, the diagnostics type files and the new kind**
  ([C6](#c6--a-new-run-kind-and-two-run-summaries)).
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
- **The Memory knobs' files:** 7c.3 and 7c.8, then 7c.9 as a reader
  ([C3](#c3--the-memory-tabs-sections-serve-two-hosts)).
- **`authoring-aids-panel.tsx`:** 7c.2 and 7c.9
  ([C4](#c4--what-story-defaults-writes)).
- **`periodic-classifier.ts`:** 7c.6 and 7c.7.
- **`per-turn.ts`, its test, the memory-run outcomes hook's test and
  the pipeline barrel:** 7c.3 and 7c.7, different lines of each.
- **Append-only barrels:** `lib/db` (7c.1, 7c.2, 7c.5), `lib/pipeline`
  (7c.3, 7c.7, 7c.8), `lib/ai` (7c.6, 7c.8). Each keeps the others'
  exports.
- **The Chapter Timeline's route:** 7c.2 (the menu's props, `:142-149`)
  and 7c.7 (the confirm's hook, the cards' wiring and the confirm's
  render: `:94-114`, `:178-196`, `:217-229`).
- **The parity test files** 7c.4 adds or re-points, with 7c.5, 7c.6 and
  7c.7 ([C7](#c7--prompts-after-the-guard-lands)), and
  `system-half-stability.test.ts`, which 7c.4 rewrites and 7c.5 edits;
  7c.4 also fixes its stale piggyback comment.
- **`chapter-close-metadata.ts`:** 7c.7 reuses its part cut, in which
  the close parks its model config (`:98`). 7c.5 reads that config and
  writes nothing there
  ([C5](#c5--a-closes-switches-and-the-lore-cap)); if 7c.7 moves the
  cut into a helper, the close's line stays with the close.
- **The close agent's task files:** 7c.5 alone. Its two halves, the
  switches and the cap, meet where a task's tool list is sent
  (`lib/pipeline/definitions/close-agent/run-task.ts:191-192`), which
  is why they are one slice. 7c.4 adds tests beside
  `close-agent/turns.ts`.
- **`lib/pipeline/definitions/generation-context.ts`:** 7c.3 fixes one
  stale comment (`:53-56`), which Slice 7.3's sweep misses; 7c.8 splits
  the builder into a read and a pure assembly, keeping its signature;
  7c.4 re-points the parity test in `generation-context.test.ts`. The
  split is 7c.8's recommended path; its first task confirms it.
- **Locale files:** each slice adds its own keys; none renames
  another's. 7c.1 removes five keys nothing reads once the rail
  shrinks.

**The migration rule.** 7c.5 adds this milestone's only migration,
generated on current `main`. It waits for none of the others: whichever
of it, Milestone 7's Slice 7.9's, one Slice 7.5 may add, Slice 7b.2's and
one Slice 7b.5 may add merges later is regenerated on top of the ones
before it.

### C9 — Canon

- **Six rulings change canon** ([Open questions](#open-questions), R1
  to R6). R1 and R6.5 landed with Milestone 7's canon batch
  (2026-12-03), and the rest with this milestone's canon pass
  (2026-12-04), except R6.6, which is 7c.8's PR. No slice waits on
  canon any more.
- **Each slice's PR makes the canon edits its doc lists,** among them
  the stale notes this planning found.
- **Milestone 7's and 7b's docs change in this milestone's commit.**
  - Slice 7.4's and 7.14's canon text follows R1. Their behaviour
    doesn't: both land before 7c.1, and a phone user would lose the
    Save bar in between. 7.4 keeps Story Settings' bar where it is, and
    7.14 routes its `slot` landing through the one function that
    selects a tab, unguarded, for 7c.1 to guard.
  - Each slice in an unordered pair of C8 gains an "if Slice 7c.N has
    landed" criterion.
  - Slice 7.12 gains a fix this planning found: a new story, or a
    repaired one, took the stored default embedding dimension where its
    own pick was native. Slice 7.4 gains the narrowed-window rule C1
    gives Story Settings, for App Settings.
  - Milestone 7b's contract on the retrieval run names 7c.8's edit.
  - Milestone 7's line that `classifierWindowMaxEntries` is in
    followups is corrected: the 2026-12-01 design already ruled it
    internal. Its C11's note that the close switches come "later" is
    corrected too, since 7c.5 can land first. Slice 7.3's "a fourth
    member" becomes three.
- **The roadmap changes in this commit too.** M8's entry takes the
  regenerate run's second phase and the `translation` tab id; the
  Pack-template row moves the validators from the parked Pack tab to
  7c.4; the story-wide redo clear leaves with this milestone's entry.
- **Removals.** 7c.1 removes the `pack`, `calendar` and `translation`
  tab ids and five locale keys nothing then reads.
  7c.5 removes `LORE_CREATE_CAP`. 7c.4 removes the three chapter-only
  variable sets and `VariableDef.required`.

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
- **A story's definition can be edited.** Changing mode on a story with
  turns raises the confirm, the save lands, and the next turn's prompt
  carries the new mode with no reload. Genre, tone and setting save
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
  arguments at two sites; it passes on the pack as shipped. The one
  thing it can't read, a filter's expression string, is pinned by a
  test. (7c.4: the test, and a mutation of one template that turns it
  red.)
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
- **The periodic pass fits a small window.** On a mock model with a
  small window and a long backlog, the pass trims, logs
  `classifier.prompt_trimmed`, advances the watermark to its cut, never
  resolves a reference the prompt didn't list, and is never left
  `running` by a prompt that can't fit. (7c.6: unit tests per stage; a
  pipeline test on the mock.)
- **A hung description embed doesn't stall a turn.** The turn finishes
  after the 30-second bound with the candidate unscored and one log
  line; the periodic pass skips its remaining candidates after the
  first timeout. A cancel logs nothing. (7c.6: unit tests with fake
  timers.)
- **A summary can be regenerated.** From a closed chapter's card, the
  confirm starts a run, the pill and banner show it, the banner's
  Cancel stops it, the summary changes, undo restores the old one, and
  a Send during the run waits. An unchanged result writes nothing.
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
- **Milestone 7's and 7b's criteria still hold.** Each "if Slice 7c.N
  has landed" criterion this commit adds to their docs passes on the
  slice that lands second.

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
    1. The Advanced tab holds the story's id, its created and updated
       times, the current branch's line, the branch count and
       `View raw settings JSON` with copy. No story export: M9.4 owns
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
       phase, the close's included.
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
  state carrying its mode, the stricter include-site test, the cap's
  mid-close test moved off the manual-close harness, the trim ladder's
  kind-first order and its staged-place rule, the regenerate start's
  two refusal codes and its own failure-copy map, the estimator's
  exported render step, the row texts as named functions in the
  retrieval run, the symmetric migration rule, and the criteria and
  amendments added to Milestone 7's and 7b's docs. Read them at slice
  planning.
- **Decided at the final audit (2026-12-03).** A summary regeneration
  is not refused while an embedder swap is pending or while the
  classifier hold is up: canon disables its button only in flight or
  while the branch is held until restart. The two helpers that count a
  prompt as the pre-send check would, one in 7c.6 and one in 7c.8, stay
  two, each held to the real check by its own parity test.
- **Decided before this promotion.** Era flips and both Calendar tabs
  are M8.3's; both Translation forms are M8's; the Pack tab is parked;
  `classifierWindowMaxEntries` stays internal (2026-12-01).
- **Facts a slice's first task settles.**
  - 7c.1: which way Slice 7.4 went on the session and on the shell's
    phone bar, read from its Implementation notes.
  - 7c.5: whether a 0 to 20 check on the cap's column forces a table
    rebuild, and if it does, whether the range is held by the schema
    and the writer alone.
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
  - `observability.md`, `classifier.md` and `chapter-close.md` log two
    events at `info`, a level the logger doesn't have and the first
    doc's own logger contract rules out. 7c.5 and 7c.6 log them at
    `debug` and fix the lines.
  - `actions-menu.md` has the story tools present only when a story is
    open; C2 builds them for any story in scope. 7c.2 rewords it.
- **Milestone 7's and 7b's contracts exist only on paper.** This
  milestone reads the tab registry, the per-tab session, the settings
  operations, the model settings form and its owner table, the
  `Set window` landing, the run's settings snapshot, and the run
  summary type. Each slice re-checks what it reads against the shipped
  code at planning.
- **What M8 takes.** The `display-translation` phase of
  `chapter-summary-regen`, and the `translation` rail entry of Story
  Settings. Its roadmap entry carries both.
- **Sizes.** About 11, 19, 14, 14, 23, 19, 18, 18 and 16 tasks, as the
  slice docs count them. 7c.5 is the largest, and stays one slice
  because its two halves meet where a task's tool list is sent. Its doc
  writes out a fallback split, should its plan land well past that:
  three stacked PRs, the lore cap, the switches, the form task.
  7c.1 and 7c.2 were one slice until the contract audit priced it well
  past twenty.
