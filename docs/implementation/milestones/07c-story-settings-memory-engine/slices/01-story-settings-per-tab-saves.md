# Slice 7c.1 — Story Settings on per-tab saves, the rail and the Advanced tab

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** Milestone 7's
  [Slice 7.14](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md),
  which follows
  [Slice 7.4](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md)
  and
  [Slice 7.11](../../07-providers-app-settings-onboarding/slices/11-profiles-model-settings-form.md)
  ([Dependency graph](../milestone.md#dependency-graph)). 7.4 renames
  the settings shell and decides the session's shape; 7.14 adds the
  Models tab's `slot` landing, which this slice guards.
- **Blocks:** [Slice 7c.2](./02-generation-tab-lead.md), which builds the
  Generation tab on the per-tab rule and on the tab hook, reads
  `activeTab`, calls neither `requestTab` nor `selectTab`, and edits
  route parts this slice leaves untouched (criterion 30).
- **Pairs with, no edge:** [Slice 7c.3](./03-classifier-panel-piggyback.md)
  and [Slice 7c.8](./08-memory-headroom.md), on the route
  ([C8](../milestone.md#c8--shared-files)): both edit its Memory branch,
  and 7c.8 reads which tab is shown. Criteria 27 and 28 hold the second
  to land.
- **Contracts:** provides
  [C1](../milestone.md#c1--story-settings-saves-per-tab) whole. Follows
  [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon).
- **Gated by C9:** cleared. R1 landed with Milestone 7's canon batch
  (2026-12-03) and R6.1 with this milestone's pass (2026-12-04). The
  slice still waits on Slice 7.14.
- **Shares files, all ordered by the graph, so no pair:**
  - The settings shell `components/shells/story-settings-shell.tsx`,
    which 7.4 renames with `git mv` (C8). This doc cites today's path
    and lines; the plan maps them to the renamed file.
  - `components/story-settings/save-session.tsx` and its tests, which
    Slice 7.4 may generalize (C8).
  - The route `app/story-settings/[storyId].tsx` and
    `components/story-settings/tabs.ts`, where 7.14 adds `slot` and its
    parser beside `syncTabParam`. 7c.2 edits both after this slice.
  - `locales/en/story-settings.json` and
    `e2e/locators/story-settings.ts`: each slice adds its own keys and
    entries and renames none of another's.
- **Shares one append-only barrel, unordered:** `lib/db/index.ts`, where
  this slice appends `readBranchCounts` and
  [Slice 7c.5](./05-close-conversations-lore-cap.md) appends its own
  exports (7c.2, which also appends there, follows this slice).
  Criterion 29 holds the second to land.
- **Size:** about 11 tasks. The first task (7.4's path, and the tab
  hook moved out of the route with no behaviour change) 1; `requestTab`
  and its press sites 1; the arriving parameter 1; the `slot` 1; the
  pin 1; the phone bar and the shell's stories 1; the rail, its tests,
  the panel switch and the locale keys 1; `readBranchCounts` and the
  branch-line hook 1; the Advanced panel and its stories 1; the E2E
  spec 1; canon, comments, gates and the device check 1. Fallback split
  if planning lands past 20: the rail and the Advanced tab as one PR,
  the per-tab work as the other; they share only the route's panel
  switch and `tabs.ts`.

## Goal

Story Settings saves one tab at a time, shows only the tabs v1 has, and
has its Advanced tab. This slice delivers a tab hook with one guarded
entry and one plain select, a `tab` parameter that a dirty session
defers rather than holds, a `slot` that rides with its tab, a pin that
selects a default tab once it is dirty, the bar on the tab's own pane on
phone, a rail without Pack, Calendar and Translation, and the Advanced
tab with its branch line and raw settings view.

## Background

Story Settings runs one save session across the whole surface: every
panel stays mounted so a draft survives a tab switch, the route selects
a tab with no guard and syncs `?tab=` during render, and on phone the
bar rides below the tab list so a dirty session collapsed to the list
stays saveable ([C1](../milestone.md#c1--story-settings-saves-per-tab)
cites each line). R1 makes a save cover one tab: a change of tab while
dirty goes through the session's leave request, which already queues
the change behind Save, Discard or Cancel. The session's core needs
nothing new; the work is in the route, which has to guard every way a
tab changes without guarding the switch the prompt itself releases.
Canon carries R1 and R6.1; where it and this summary differ, canon
wins.

## Required reading

- [milestone.md → C1](../milestone.md#c1--story-settings-saves-per-tab)
  (every rule here comes from it), [C8](../milestone.md#c8--shared-files)
  (the shell, the session and the route), [C9](../milestone.md#c9--canon)
  and [Open questions](../milestone.md#open-questions) (R1, R6.1, the
  first-task fact, the Unaudited entry naming the `slot` rule, and the
  stale Actions-menu line)
- [milestone.md → C3](../milestone.md#c3--the-memory-tabs-sections-serve-two-hosts)
  (the Memory branch's props this slice must leave alone)
- Slice 7.4:
  [The save session (C3)](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-save-session-c3),
  [The shell (C3, C6)](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-shell-c3-c6),
  [Open questions](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#open-questions)
  (generalize or a second session) and its
  [Implementation notes](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#implementation-notes),
  which the first task reads
- Slice 7.14:
  [The `slot` landing on Story Settings](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md#the-slot-landing-on-story-settings)
- Milestone 7:
  [C3](../../07-providers-app-settings-onboarding/milestone.md#c3--the-app-settings-shell-and-its-save-session)
  (the shared shell, one session per tab) and
  [C6](../../07-providers-app-settings-onboarding/milestone.md#c6--settings-deep-links)
  (the Story Settings `slot` row)
- [story-settings.md → Layout](../../../../ui/screens/story-settings/story-settings.md#layout),
  [Two sections under one roof](../../../../ui/screens/story-settings/story-settings.md#two-sections-under-one-roof--wizard-editable-vs-post-creation-tuning)
  (Section split, the Advanced line),
  [Save session](../../../../ui/screens/story-settings/story-settings.md#save-session),
  [Top-bar](../../../../ui/screens/story-settings/story-settings.md#top-bar),
  [Mobile expression](../../../../ui/screens/story-settings/story-settings.md#mobile-expression)
  and
  [Screen-specific open questions](../../../../ui/screens/story-settings/story-settings.md#screen-specific-open-questions);
  the wireframe `story-settings.html` (its Advanced panel and its phone
  list state)
- [save-sessions.md → Session semantics](../../../../ui/patterns/save-sessions.md#session-semantics),
  [Visual](../../../../ui/patterns/save-sessions.md#visual),
  [Invalid draft](../../../../ui/patterns/save-sessions.md#invalid-draft),
  [Navigate-away guard](../../../../ui/patterns/save-sessions.md#navigate-away-guard--global-intercept)
  and [Where applied](../../../../ui/patterns/save-sessions.md#where-applied)
- [collapse.md → Two-pane navigation surfaces](../../../../ui/foundations/mobile/collapse.md#two-pane-navigation-surfaces-world-plot-settings)
  and [State preservation on reflow](../../../../ui/foundations/mobile/collapse.md#state-preservation-on-reflow)
- [touch.md → Save bar on phone](../../../../ui/foundations/mobile/touch.md#save-bar-on-phone)
- [actions-menu.md → Contextual zone](../../../../ui/patterns/actions-menu.md#contextual-zone)
- [data.md → Raw JSON viewer](../../../../ui/patterns/data.md#raw-json-viewer--shared-modal-pattern)
- [data-model.md → Chapters / memory system](../../../../data-model.md#chapters--memory-system)
  (an open chapter has no row)
- [testing.md → Coverage](../../../../testing.md#coverage-thorough-not-exhaustive)
  and [Selector strategy](../../../../testing.md#selector-strategy)
- [The `unit` project cannot render RN-Web chrome → How to apply](../../../lessons-learned/unit-project-no-rn-web-chrome.md#how-to-apply)
  (why the hook takes the tier as an input) and
  [Storybook viewport → `useTier` is asynchronous → How to apply](../../../lessons-learned/storybook-viewport-usetier-async.md#how-to-apply)
  (the phone stories)

## Scope: in

### First task: which way 7.4 went

Read
[7.4's Implementation notes](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#implementation-notes)
for the three facts C9 has 7.4 record there: whether it generalized the
session or built a second one; the name of the switch through which
Story Settings alone keeps its phone bar below both panes until this
slice
([7.4 → The save session (C3)](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-save-session-c3),
[The shell (C3, C6)](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-shell-c3-c6));
and where any shared tab-switch guard lives. Where the notes are silent,
the code says it: whether `save-session.tsx` still holds its own
provider body or wraps a shared core.

- **The session, path A: 7.4 generalized it.** Story Settings' provider
  wraps the shared core with its own contribution, merge, commit and
  confirm. C1's per-tab rule is then the shared core's, and this slice
  turns it on for Story Settings: if the shared tab-switch guard the
  notes name can serve Story Settings, `requestTab` below calls it; if
  App Settings guards its switches in its own route, `requestTab` calls
  the shared core's leave request directly. Either way Story Settings
  keeps its own `?tab=` mirror below, since App Settings consumes its
  parameters instead (7.4's link-while-open rule), and C1 pins the
  mirror. Confirm the `getColumnPatch` channel and the `confirm` outcome
  survived (C8; 7.4's criterion that Story Settings' session tests pass
  with only import edits).
- **The session, path B: 7.4 built a second session.** Story Settings'
  `save-session.tsx` is as it is today. The hook below calls
  `useStorySettingsSaveSession().requestLeave` and the session file
  changes not at all.
- **The phone bar.** Whichever path, this slice stops Story Settings
  selecting the switch the notes name and removes the branch it selects
  (below).
- Record the path and the switch's name in Implementation notes.
- Then move tab selection out of the route into the tab hook with no
  behaviour change: the hook's `selectTab` is the route's one select as
  [7.14's landing](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md#the-slot-landing-on-story-settings)
  leaves it (today's `app/story-settings/[storyId].tsx:169-175`, carrying
  the slot), and the route reads `activeTab` from the hook. Every later
  task lands on a seam with tests.

### The tab hook (C1)

A hook in `components/story-settings/`, for example
`use-story-settings-tabs.ts` (the file name is the plan's). It takes the
`tab` and `slot` parameters, whether the tier is phone, the session, and
a parameter writer; the route passes `useTier() === 'phone'` and
`navigation.setParams`. Taking the tier and the writer as inputs keeps
it renderable in the `unit` project beside the session provider, as
`components/story-settings/save-session.test.tsx` renders the session.

It returns these, by these names. 7c.2 builds on the hook, and 7c.2
and 7c.8 read `activeTab`; neither calls `requestTab` or `selectTab`.

- `activeTab`: the tab shown, by today's rule (`[storyId].tsx:179-180`):
  the selection, else the first rail tab on desktop and tablet, else
  none on phone. The route keeps a variable of this name bound to it.
- `selectedTab`: the selection itself.
- `requestTab(id, slot?)`: the guarded entry.
- `selectTab(id, slot?)`: the plain select.
- The slot to hand the Models panel (7.14's landing prop).

### The guarded entry: `requestTab` (C1)

- **Every press and every arriving link calls it:** the rail
  (`[storyId].tsx:382`), the phone's back from a tab to the list
  (`:222-225`, reached from the chrome `←` and from Android back through
  `useMasterDetailBack`, `:229`), the breadcrumb's settings segment
  (`:333`), the status pill's jump to Memory (`:375`), and a `tab`
  parameter arriving on the mounted screen (below).
- **It does nothing when its target is already shown,** `activeTab`
  included: a rail press on the shown tab writes no parameter and raises
  no prompt, on desktop with no selection as well.
- **Otherwise it asks the session.** It calls the leave request with a
  proceed that runs `selectTab(id, slot)`. The session runs that proceed
  at once when it is clean (`components/story-settings/save-session.tsx:412-415`),
  so the entry knows the switch was deferred when its proceed hasn't run
  by the time the leave request returns. Then, at once, it writes `tab`
  back to `activeTab` and `slot` empty.
- **The phone's collapse to the list is guarded.** On phone with a tab
  selected, back calls `requestTab(null)`; on every other tier back
  leaves the surface through the dirty guard as today (`:218,224`).

### The plain select: `selectTab` (C1)

- **It sets the selection and writes `tab` and `slot` together,** with
  `slot` empty unless the switch carries one. React Navigation's
  `setParams` merges into the route's parameters, and today's function
  writes only `tab` (`[storyId].tsx:172`), so without this a slot could
  outlive the switch it came with: two switches queued behind one
  prompt, the first with a slot and the second without, run in order on
  Save and leave the first's slot in the parameters for a later rail
  press to Models to land on. `navigation.setParams` still rewrites the
  focused route's parameters rather than pushing, so a switch adds no
  history entry.
- **Only what the guard released calls it:** the switch a leave request
  queued, and the pin below. A queued switch runs in the same tick as
  Discard or as a save's end (`save-session.tsx:377-389,435-438`, and the
  stale and unreadable settles at `:345-353`), before the sections have
  published clean from their effects (`:606-620`). Sent back through the
  guard it would raise the prompt a second time over a clean session.
- The route calls `selectTab` nowhere itself.

### An arriving parameter (C1)

- **The render-time sync goes.** The `setState` during render at
  `[storyId].tsx:162-163` moves into an effect. It compares the `tab`
  parameter against the last one it saw, kept in a ref, as
  `syncTabParam` does (`components/story-settings/tabs.ts:47-50`), and
  on a change to a registered id calls `requestTab(param, slot)`.
  `syncTabParam` stays as the pure fold; the test at
  `components/story-settings/tabs.test.ts:71-74` pins why the
  comparison is against the last parameter and not the shown tab.
- **An effect, not render,** for two reasons: the sections' effects run
  before the route's in the same commit, so the session's dirty state is
  current when the entry asks; and the leave request's state update is
  never made during a render, so it can't update the provider from a
  child's render or queue twice.
- **The route's own writes come back harmless.** The deferral's write
  back, the queued switch's write forward and the pin's write each
  arrive with their target already shown, so the entry does nothing. A
  second press of the same link changes the parameter again and raises
  the prompt again.
- **An unknown id requests nothing.** `syncTabParam` records it without
  moving the selection (`tabs.test.ts:83-92`), which covers links to the
  removed `pack`, `calendar` and `translation`.
- **The mount parameter still seeds the first render**
  (`[storyId].tsx:159-161`) and the ref, so a cold link renders its tab
  first, with no flash of About on desktop or the list on phone, and
  isn't requested a second time.
- The effects carry no `exhaustive-deps` suppression: one opts the
  whole component out of React Compiler
  ([lessons-learned](../../../lessons-learned/exhaustive-deps-suppression-disables-the-compiler.md#how-to-apply)),
  which `pnpm compiler:check` catches.
- No link reaches a mounted, dirty Story Settings through the UI today:
  every control that leaves the screen asks first, so the screen is
  clean whenever a link can arrive (a reload is a cold mount). The
  deferral is built and unit-tested as C1 pins it, against a link a
  later control could bring.

### The `slot` (C1)

- **Handed over only once its switch has run.** 7.14 already hands the
  Models panel the `slot` parameter only while Models is shown, and
  clears `slot` once the panel reports the landing done; the hook keeps
  both, so the hidden, mounted panel never consumes a landing nobody
  sees. 7.14's parser stays beside `syncTabParam`.
- **Cleared with the `tab` reset when the switch is deferred;** the
  queued switch writes both forward (`selectTab` above).
- **Every select writes `slot`,** empty unless the switch carries one
  (above).
- A slot link to the Models tab when it is already shown lands with no
  prompt, dirty or not: the entry has nothing to guard, and the landing
  opens a row without dropping a draft.

### The pin (C1)

- **A tab shown by default is selected once it is dirty.** When the
  session turns dirty with no tab selected and a tab shown, the hook
  calls `selectTab(activeTab)`. Only desktop and tablet show a tab with
  none selected. A window narrowed past the phone breakpoint, or a Fold
  folded, then shows the dirty tab with its bar rather than the tab list
  over a session it can't save.
- **On the change from clean to dirty,** as C1 words it. On phone no
  tab is shown while none is selected, so the pin never fires there,
  and a guarded back with Discard or Save leaves the user on the list.
- It reads `session.snapshot.dirtyFields`, which the route already reads
  (`[storyId].tsx:215`); the session gains nothing.

### Phone: the bar on the tab's pane (C1)

- **Story Settings stops selecting the old placement** 7.4 kept for it,
  through the switch 7.4's Implementation notes name. Today the shell
  renders the bar below both panes on phone
  (`components/shells/story-settings-shell.tsx:114,128`, with its
  reason at `:55-56`). Story Settings is that switch's only caller, so
  the switch and its branch go, and the shell has one placement: in the
  detail pane below the panel scroller on every tier.
- `KeyboardInsetColumn` still wraps the shell, so on phone the bar rides
  above the soft keyboard on the tab's pane.
- **The shell's stories follow.** `PhoneListStateShowsSaveBar` (in
  today's `story-settings-shell.stories.tsx:230`) pins the old placement
  and becomes its opposite: on phone with no tab open, a supplied bar is
  not visible. `PhoneTabOpenShowsSaveBar` (`:264`) also asserts the bar
  sits inside the detail pane.

### Panels and the run gate (C1)

- **Panels stay mounted** (`story-settings-shell.tsx:102-104`). A clean
  tab's draft is its stored values, a Cancel keeps the dirty tab's
  draft, and the embedder block keeps its state.
- **The run gate is unchanged.** Every field and Save disable while a run
  is in flight (`[storyId].tsx:202-208`); the prompt's Save disables
  with the gate's reason and Discard and Cancel stay live
  (`components/story-settings/save-session-chrome.tsx:60-75`). A tab
  change during a run is allowed, as today, and raises the prompt when
  dirty.

### The rail (C1, Milestone 7's R12)

- **`STORY_SETTINGS_TAB_GROUPS`** (`tabs.ts:8-11`): the settings group
  becomes `models`, `memory`, `advanced`. `pack` and `calendar` leave.
  `translation` leaves the id list too, as App Settings' `translation`
  does under R12 (7.4's rail): a tab in the id list but not in the rail
  would select a pane the shell never renders. M8 adds it back with its
  panel.
- **The phone list** shows About and Generation under Story, and Models,
  Memory and Advanced under Settings, with no secondary line: canon's
  only one was Calendar's. Story Settings' shell story, which 7.4 adds,
  reads its groups from `STORY_SETTINGS_TAB_GROUPS` so it shows the
  same five rows.
- **Type-forced test edits.** `tabs.test.ts`' rail-order and rank tests
  (`:20-36,38-43`) take the five ids. Two session tests use a removed id
  as a section's tab (`save-session-state.test.ts:67`, `'pack'`;
  `save-session.test.tsx:375`, `'translation'`); each takes a registered
  id and nothing else in those files changes.
- **The panel switch.** The route's `landsLater` fallback
  (`[storyId].tsx:306-311`) goes, since every rail tab has a panel; the
  chain ends on the missing-story state, which only a Memory tab with no
  story id could reach. The Advanced branch joins the chain. These edits
  stay outside the Memory branch (`:290-305`), which 7c.3 and 7c.8 edit.

### The Advanced tab (R6.1)

- **`components/story-settings/advanced-panel.tsx`**, testID
  `advanced-panel`, rows as the wireframe's Advanced panel draws them:
  - Story id.
  - Created and updated: the stories row's `createdAt` and `updatedAt`,
    formatted with `common:relativeTime.dateWithYear`, as
    `components/chapters/chapter-copy.ts:65` formats a close time.
  - Current branch: `<name> · <n> entries · <n> chapters`, with plural
    keys (Open questions has what counts).
  - Branches: how many the story has.
  - Diagnostics: a `View raw settings JSON` button.
- **The raw view.** The button opens `JSONViewer`
  (`components/compounds/json-viewer.tsx`) named by the story's title,
  showing `{ settings, definition }` as the stories store row holds
  them, not the panel data's parsed settings, which carry defaults the
  column may lack. The viewer's `JSONBlock` has the Copy button
  (`components/ui/json-block.tsx:24`), which copies through
  `lib/clipboard` and confirms as every copy does. No export button:
  M9.4 owns story export (R6.1).
- **It shows nothing secret.** Provider keys live in `app_settings`
  (`lib/db/app-settings/app-settings-schema.ts:62`), not in a story. A
  model override stores a provider id, a model id and call settings
  (`lib/db/stories/story-config-schema.ts:95-99`); its only free-form
  value, `customJson`, is the user's own text, which the Models tab's
  form already shows.
- **The reads, all working with the story not open.**
  - The current branch's id: the stories store row's `currentBranchId`,
    which the route already holds (`[storyId].tsx:201`).
  - The branch's name and the branch count: `readStoryBranches`
    (`lib/stores/branches/branches.ts:28-44`, exported from
    `@/lib/stores`), not `branchesStore`, which holds the open story's
    branches only.
  - The entry and chapter counts: nothing reads them today (the nearest,
    `countBranchOnlyEntries` in `lib/actions/stories/delete-branch.ts:41-65`,
    counts only the entries no other branch holds). A new read,
    `readBranchCounts(branchId, db)` in
    `lib/db/story-entries/branch-counts.ts`, exported from `lib/db`
    beside `readEntryPosition` (`lib/db/index.ts:161`), returns the
    branch's entry count and chapter count in one call.
- **When it reads.** A hook beside the panel reads while the Advanced tab
  is shown, and again on the screen's focus while it is, keyed on the
  story and the current branch. The panel takes the resolved line as a
  prop (loading, failed, no current branch, ready), so its stories need
  no database. A failed read shows an unavailable line, logs
  `action_layer.story_settings_branch_line_failed`, and leaves the rest
  of the tab rendered.
- **Not a section, not gated.** The tab registers no section and never
  dirties the session; nothing on it writes, so it takes no run gate.
- On phone its rows stack under the form-row rule, and the diagnostics
  row wraps as a chip row.

### Locale keys

- New, under `storySettings:advanced`: the row labels, the branch-line
  format with plural entry and chapter counts, the no-branch and
  unavailable lines, and the button.
- Removed, with nothing left reading them: `storySettings:tabs.pack`,
  `tabs.calendar`, `tabs.translation`, `landsLater` and
  `landsLaterBody`. A tab added back fails the typecheck until its label
  returns (`tabs.ts:1-7`).

### Canon and comments this PR edits

- `story-settings.md`'s opening list says the screen contributes
  tab-jump and reset commands to the Actions menu's contextual zone;
  `actions-menu.md → Contextual zone` has Story Settings' zone empty.
  The line says it contributes nothing there.
- Milestone 7's R12 text for Story Settings, if its canon batch left
  any: the Layout diagram's rail, Section split's Settings list, Mobile
  expression's list-state rows and its `Calendar → Earth (Gregorian)`
  secondary-line example.
- Code comments this slice makes wrong: the shell's phone-bar comment
  (`story-settings-shell.tsx:55-56`) and its `renderPanel` note that
  unmounting would break "the one-session-per-surface contract"
  (`:31-36`); the route's back comment, "within-session, unguarded"
  (`[storyId].tsx:220-221`), and its parameter comments (`:157-158`,
  `:166-168`).

### Canon the C9 pass changes for R1 and R6.1

Both landed: R1 with Milestone 7's canon batch (2026-12-03), R6.1 with
this milestone's pass (2026-12-04). A line either left stale that this
slice finds is this PR's to fix.

### What 7.4 and 7.14 leave for this slice

C9 has both land before this slice with Story Settings' behaviour as it
is today. This slice turns on:

- From
  [7.4 → The save session (C3)](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-save-session-c3)
  and its
  [Implementation notes](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#implementation-notes):
  Story Settings keeps its surface-wide session and its bar below both
  panes on phone, through the switch the notes name. This slice turns on
  the per-tab rule (path A or B above) and puts the bar on the tab's
  pane, removing that switch.
- From
  [7.14 → The `slot` landing on Story Settings](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md#the-slot-landing-on-story-settings):
  the landing switches tabs through the route's one `selectTab`,
  carrying the slot, unguarded; it hands the slot to the Models panel
  only while Models is shown, and clears it once the landing is done.
  This slice puts `requestTab` in front of `selectTab`, clears `slot`
  with the `tab` reset when a switch is deferred, and has every select
  write `slot`, if 7.14's `selectTab` doesn't already.

### What this slice leaves for 7c.2, 7c.3 and 7c.8

- **For 7c.2, which follows.** The route parts 7c.2 edits stay as they
  are today: the Generation branch (`[storyId].tsx:273-281`), `onCommit`
  (`:71-79`), where 7c.2 maps its `'needs lead'` refusal, the
  `hasTurns` read and its `confirmFlagged` handoff (`:106-133`), which
  7c.2 also hands to `StorySettingsSurface`, the split between
  `StorySettingsRoute` and `StorySettingsSurface` that handoff crosses,
  and the Actions menu's props (`:347-366`). `panel-data.ts` is
  untouched, since the Advanced tab takes its values from the stories
  row. 7c.2 builds on the tab hook and reads `activeTab`; it calls
  neither entry.
- **For 7c.3 and 7c.8, unordered.** The Memory branch (`:290-305`)
  keeps whatever props either has given it (`recordSlot` and
  `statusSlot`; `budgetsSummary`), and `activeTab` stays the name of the
  tab the shell shows, which 7c.8's headroom line reads as `active`
  (criteria 27 and 28).

### Device check

On the slot AVD, never blocking: a dirty tab's bar above the keyboard on
the tab's pane, Android back from it raising the prompt, Discard landing
on the list with no bar, and the list's five rows.

## Scope: out

- The Generation tab, the definition save, the lead field,
  `Set lead character…` and the save's lead refusal
  ([Slice 7c.2](./02-generation-tab-lead.md)).
- The Memory tab's classifier panel and piggyback record
  ([Slice 7c.3](./03-classifier-panel-piggyback.md)); its headroom line
  ([Slice 7c.8](./08-memory-headroom.md)). The shared `Set window` push,
  `useSetWindowPush()` in `components/story-settings/set-window.ts`,
  goes through the session's leave request as C1's link-out rule has
  it. Slice 7c.8 builds it; whichever of 7c.8 and Slice 7.14 lands
  second moves 7.14's inline push into it or calls it.
- The override form, the `slot` landing, its parser and its link builder
  ([Slice 7.14](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md)).
  This slice changes only when the slot is handed over.
- The embedder block (Milestone 7's Slices 7.5, 7.12 and 7.16).
- The shell's rename, its phone rows and App Settings' session
  ([Slice 7.4](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md)).
- The Pack tab (parked), the Calendar tab and era flips (M8.3), the
  Translation tab (M8).
- Story export (M9.4) and raw editing (`Edit raw — coming later`).
- Story Defaults ([Slice 7c.9](./09-story-defaults.md)).
- Any change to the session core: C1 needs none.
- Actions-menu entries for Story Settings: canon has none (the line
  above is a canon fix).

## Acceptance criteria

The tab hook, in a vitest beside it (for example
`components/story-settings/use-story-settings-tabs.test.tsx`, jsdom),
rendered under the real session provider with sections that can be
dirtied and a parameter writer that merges as React Navigation's
`setParams` does and feeds the result back as the next parameters:

1. Clean, a rail press switches at once and writes `tab` and an empty
   `slot`. A press on the shown tab writes nothing and raises nothing,
   on desktop with no tab selected as well.
2. Dirty Memory, a rail press to Models raises the prompt and keeps
   Memory. Cancel keeps Memory and its draft; the same press raises the
   prompt again; Discard lands on Models; and across the whole walk the
   session's `pendingLeave` turns true once per press and never after
   Discard. Save behaves the same, landing on Models after the commit.
3. Dirty Memory, `?tab=models&slot=narrative` arrives: the prompt rises;
   at once the parameters read `tab=memory` with no `slot`, and the
   Models panel is handed no slot. Cancel keeps Memory and its draft with
   no prompt. The same link again raises the prompt again. Save lands on
   Models, hands the slot over once, and raises no second prompt. The
   same walk with Discard does the same. With a flagged field dirty and
   turns on the story, Save parks behind the confirmation, and that
   dialog's Cancel leaves the shown tab and the parameters as the
   deferral left them.
4. Two switches queued behind one prompt, the first to Models with slot
   `narrative` and the second to About with none, run on Save and land
   on About with no `slot` in the parameters; a later rail press to
   Models hands the panel no slot. The PR records a mutation check:
   `selectTab` writing only `tab` turns this test red (copy aside,
   restore by copy).
5. `pack`, `calendar` and `translation` arriving on the mounted screen,
   clean or dirty, raise no prompt and leave the shown tab; as the mount
   parameter, desktop shows About and phone the list.
6. A mount parameter naming a tab is the first render's `activeTab`, on
   both tiers.
7. Phone, a dirty tab, `requestTab(null)` raises the prompt. Cancel keeps
   the tab and its draft. Discard lands on the list and stays there over
   the renders that follow; Save does the same after the commit.
8. Desktop, no tab selected, a section on the shown tab turns dirty: the
   shown tab becomes the selection and `tab` is written. Switching the
   tier input to phone keeps that tab shown.

The route, the session and the shell:

9. Every press site (the rail, back on phone, the breadcrumb's settings
   segment, the status pill's jump) and the arriving parameter call
   `requestTab`; the route calls `selectTab` nowhere
   (`grep -n "selectTab(" "app/story-settings/[storyId].tsx"` finds no
   call; review check against the diff).
10. The run gate behaves as before: fields and Save disable during a run,
    and the prompt's Save disables with the gate's reason while Discard
    and Cancel stay live (review check; the existing
    `save-session-chrome.stories.tsx` plays pass).
11. The session's existing tests pass, changed only at the two tab ids
    above (`git diff` of `save-session.test.tsx` and
    `save-session-state.test.ts` shows nothing else). On path B,
    `save-session.tsx` is untouched. Implementation notes name the path
    taken and the old-placement switch this slice removed.
12. The shared shell's stories, with plays at the phone tier: with no tab
    open, a supplied bar is not visible; with a tab open, exactly one bar
    shows, inside the detail pane, at the frame's bottom; the desktop
    story and `DraftSurvivesTabSwitch` still pass. Story Settings' shell
    story (7.4's criterion 13 adds one per surface), its groups read
    from `STORY_SETTINGS_TAB_GROUPS`, shows the phone list's five rows
    under the two headers.
13. The switch 7.4's Implementation notes name for Story Settings' old
    phone placement is gone, with the branch of the shared shell it
    selected, and no branch renders the bar below both panes (review
    check against the diff).

The rail:

14. `components/story-settings/tabs.test.ts` registers five tabs in the
    order `about`, `generation`, `models`, `memory`, `advanced`, under
    `story` (`about`, `generation`) and `settings` (`models`, `memory`,
    `advanced`); `advanced` ranks 4; every label resolves; and
    `isStorySettingsTabId` rejects `pack`, `calendar` and `translation`.
15. The route has no `landsLater` branch, and
    `grep -rn "landsLater" app components locales` finds nothing.

The Advanced tab:

16. `lib/db/story-entries/branch-counts.test.ts`, against
    `createTestDb`: `readBranchCounts` counts the named branch's entries
    of every kind but `system`, the opening included, and its chapter
    rows, ignoring a sibling branch's rows; it returns zeros for a branch
    with none and for an unknown id.
17. `components/story-settings/advanced-panel.stories.tsx`, with plays:
    the ready state shows the id, both times, the branch line and the
    branch count; loading; failed, with the unavailable line and the
    other rows rendered; no current branch. `View raw settings JSON`
    opens the viewer showing the `settings` and `definition` keys and a
    Copy button. No export control renders.
18. The panel registers no section and takes no `disabled` prop (review
    check).

E2E, on the seeded launch, asserting the database first:

19. A new `e2e/tests/story-settings-per-tab.spec.ts`: on Memory, Inject
    picked for keyword mode, a rail press to Models raises the unsaved
    dialog. Cancel leaves the Memory panel with Inject picked, the stored
    mode `boost` and the URL on `tab=memory`. Models again, Discard:
    the Models panel shows, the mode is still `boost`, the URL is on
    `tab=models`. Memory, Inject again, then About, Save: the About panel
    shows and the stored mode is `inject`.
20. Same spec: on About by default (no `tab` in the URL), editing the
    title puts `tab=about` in the URL (the pin), and `setWindowWidth`
    (`e2e/harness/window.ts`) below 640 px then leaves the title field
    and Save visible and the tab list hidden. The
    chrome `←` raises the dialog; Discard shows the tab list with no
    Save, and the stored title is unchanged. The width is restored.
21. Same spec: the Advanced tab names the hero's current branch and shows
    the entry and chapter counts and the branch count that a query in
    the test reads from the database.
22. Slice 7.14's `Fix story override` landing case in
    `e2e/tests/story-settings-models.spec.ts` passes on this route
    unchanged. Only criterion 4 guards the rule that every select writes
    `slot`: 7.14's landing clears `slot` on its own, so no E2E step can
    tell the two apart.
23. The four existing `e2e/tests/story-settings-*.spec.ts` pass with no
    step changed (Tests says why), as do the other specs that drive
    Story Settings, under `pnpm test:e2e`.

Canon:

24. `story-settings.md`'s Actions-menu line says Story Settings
    contributes nothing to the contextual zone, and any R12 text for
    Story Settings that Milestone 7's batch left is edited;
    `pnpm lint:docs` passes.

Device:

25. The device check above, recorded in the PR, never blocking.

Gates:

26. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck`, `tsc -p electron/tsconfig.json`, `pnpm test:run`,
    `pnpm test:e2e` and `pnpm lint:docs` pass.

The second to land:

27. If [Slice 7c.3](./03-classifier-panel-piggyback.md) has landed: the
    route's Memory branch keeps the `recordSlot` and `statusSlot` it
    passes `MemoryKnobsPanel` (C3) exactly as 7c.3 wrote them, the
    record's `entry #n` link still goes through the session's leave
    request, and this slice's route edits sit outside that branch
    (review check against the diff; 7c.3's tests pass unedited).
28. If [Slice 7c.8](./08-memory-headroom.md) has landed: the Memory
    branch keeps the `budgetsSummary` it passes `MemoryKnobsPanel` (C3),
    and the headroom line's `active` reads the hook's `activeTab`, the
    value the shell's `activeTab` receives, never the `tab` parameter,
    with `useIsFocused` as 7c.8 wrote it. The route keeps the name
    `activeTab` bound to the hook's value, so 7c.8's
    `activeTab === 'memory'` needs no edit (review check against the
    diff; 7c.8's tests and stories pass unedited).

29. If [Slice 7c.5](./05-close-conversations-lore-cap.md) has landed:
    `lib/db/index.ts` keeps every export 7c.5 added, and this slice's
    `readBranchCounts` export is appended beside `readEntryPosition`
    (review check against the diff; `pnpm typecheck` passes).

What 7c.2 builds on:

30. The route's Generation branch, `onCommit`, the `hasTurns` read and
    its `confirmFlagged` handoff, the `StorySettingsRoute` and
    `StorySettingsSurface` split, the Actions menu's props, and
    `components/story-settings/panel-data.ts` are unchanged by this
    slice; the hook exports `requestTab`, `selectTab` and `activeTab`
    under those names (review check against the diff).

## Tests

- **Unit (vitest, `--project unit`).** The tab hook against the real
  session provider: criteria 1 to 8, with criterion 4's mutation check.
  `readBranchCounts` against `createTestDb`. The tab registry. The
  session's existing tests with their two tab ids swapped. Mutation
  checks copy the file aside and restore it by copy, never `git stash`.
- **Storybook.** The shared shell's phone and desktop stories; the
  Advanced panel per state, with the viewer. Phone plays wait for the
  tier, which lags the viewport.
- **E2E (desktop).** The new spec's rail walk, window narrowing and
  branch line; 7.14's landing case, unchanged. A renderer
  edit needs `pnpm build:web` before a run means anything.
- **Why the existing specs need no step changed.** None switches tabs
  while dirty.
  - `story-settings-edit-info.spec.ts`: the clean switches that mirror
    `?tab=` and add no history entry (`:143-154`) still go through
    `navigation.setParams`; the dirty leaves through the story segment
    (`:182-230`) leave the surface; the saves (`:99-120`, `:232-257`,
    `:284-341`) are on one tab.
  - `story-settings-suggestions.spec.ts`: a save on Generation, then a
    clean Memory and Generation round trip (`:99-106`); the back arrow
    and Actions-menu guards (`:147-174`, `:200-235`) leave the surface.
  - `story-settings-keyword-inject.spec.ts` (`:109-118`) and
    `story-settings-models.spec.ts` (`:88-141`): one tab each, saved
    before leaving.
  - Elsewhere: `reload-guard.spec.ts`, `mouse-back.spec.ts` and
    `chapter-close-starts-guards.spec.ts` (whose press on About, already
    shown, now writes nothing) dirty one tab and leave; the status-pill
    jump in `embedder-drain.spec.ts` (`:163-167`) runs clean.
- **Device.** The slot AVD check, recorded in the PR.

## Open questions

- **A save that lands with a stale store, on a released switch.** When
  the commit lands but the store re-read fails, the session keeps the
  drafts dirty and still settles the queued switch
  (`save-session.tsx:345-348`). The switch then runs: on desktop the old
  tab stays dirty behind a new one, so a second tab could turn dirty
  before the next save; on phone the list shows over a session whose
  bar sits on a hidden pane. The drafts match what is on disk, so a
  later Save rewrites the same values and a Discard loses nothing.
  Recommended: accept, and say so in Implementation notes; guarding it
  would need the session to report the stale outcome to the switch.
  Since Slice 7.4 the session is the shared core
  (`components/settings/save-session-core.tsx`), which already has that
  guard as an option: `resetOnStaleStore` resets the drafts on a
  stale-store save, so a released switch leaves nothing dirty (App
  Settings turns it on). It is separate from `singleDirtyTab`, the
  one-dirty-tab dev check this slice turns on, and the two can
  disagree: with the check on and the drafts kept, the second tab
  turning dirty throws in dev (probed at 7.4's review). Accepting needs
  the check relaxed for that case; otherwise turn both on, and fold
  them into one option, which `code-conventions.md → Type design` asks
  for. Found at Slice 7.4's review (2026-12-06).
- **Story Settings' churning-section test can't fail.** In
  `components/story-settings/save-session.test.tsx` (`ChurningSection`,
  about `:144-157`) the section never reads the session, so no publish
  re-renders it and the republish loop the test guards against can't
  start: with the publish effect keyed on the array rather than its
  serialized key, the core's own test fails (`publish loop: 28
renders`) and this one stays green, on main as well. The core's test
  (`components/settings/save-session-core.test.tsx`, the churning
  case) is the real pin. Default: rework or drop the Story copy with
  this slice's test changes. Found at Slice 7.4's review (2026-12-06).
- **The snapshot's invalid fields are three optionals that go
  together.** `SaveSessionSnapshot`
  (`components/settings/save-session-snapshot.ts:19-29`) carries
  `invalidReason`, `invalidSectionId` and `invalidTab`, always set or
  absent as one, and Story Settings' chrome still branches on a reason
  without a tab (`components/story-settings/save-session-chrome.tsx:17-19`),
  a state that can't occur. Default: one `invalid?: { reason, sectionId,
tab }`, changing Story Settings' exported snapshot type with this
  slice's session work. Older than Slice 7.4; found at its review
  (2026-12-06).
- **What the branch line counts.** Recommended: every entry on the
  branch but `system` rows, the opening included, since a system notice
  is transient
  ([story-settings.md → When the story is empty](../../../../ui/screens/story-settings/story-settings.md#when-the-story-is-empty));
  and chapter rows, which are the closed chapters, since an open chapter
  has no row.
- **What "updated" means.** `stories.updated_at` moves when the story's
  row is written (a settings save, an About edit, a settings reset), not
  on a turn. Recommended: show it labelled "Updated", as R6.1 asks;
  a "last played" time would be `last_opened_at`, which the story list
  already shows.

- **A leave taken during a save can skip the guard after a revert.**
  `requestLeave`'s clean fast path
  (`components/settings/save-session-core.tsx:502-511`, Story Settings'
  code moved verbatim from `components/story-settings/save-session.tsx:410-419`)
  proceeds while a commit is in flight if the draft was reverted to the
  stored value during the write. On a route leave the reverted value is
  lost and the written one lands; on an App Settings tab switch nothing
  is lost, but the old tab republishes dirty. The window is a revert
  within the write (tens of milliseconds). Found during Slice 7.4's
  CodeRabbit review (2026-12-06). Owner: Milestone 7c's Slice 7c.1, which
  reworks Story Settings' session for per-tab saves. **Settled by**
  queueing a leave while `committing`, and counting a committed but not
  persisted section as still dirty in the post-write release, with tests
  on both surfaces. Routed here from the triage inbox (2026-12-20); this slice's `requestTab` calls `requestLeave`.

- **Story saves accept engine-owned embedder keys unguarded.**
  `saveStorySettingsSession` and `updateStorySettings`
  (`lib/actions/stories/update-story-settings.ts`) accept
  `embeddingBackend` and `embedding_provider_id`, since both are in
  `storySettingsSchema`, so a future section that contributes them
  writes a reference to a provider a delete may just have removed,
  with no check that it is stored; no section does today. Routed here
  from the triage inbox (2026-12-20), since this slice rewrites the save
  path: settle it with a reference guard on the save (`persist.ts`'s
  guarded shape, or `runProviderGuardedBatch` in
  `lib/db/app-settings/provider-stored-ops.ts`) once a section writes
  them, or by refusing those keys in the save. `setDefaultProvider`,
  the live half of the same triage item, was guarded in that pass.

## Implementation notes

_Populated at finish: notable deviations from the plan and resolved developer decisions._
