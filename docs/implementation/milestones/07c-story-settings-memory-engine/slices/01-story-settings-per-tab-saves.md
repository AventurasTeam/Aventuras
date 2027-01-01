# Slice 7c.1 — Story Settings on per-tab saves, the rail and the Advanced tab

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** nothing left to wait for
  ([Dependency graph](../milestone.md#dependency-graph)). What it builds
  on is on `main`: from Milestone 7's
  [Slice 7.4](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md),
  the shared save session (`components/settings/save-session-core.tsx`),
  the settings shell (`components/shells/settings-shell.tsx`) and the
  dirty-tab pin (`components/settings/use-pin-dirty-tab.ts`); from
  [Slice 7.14](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md),
  the Models tab's `slot` landing (`components/story-settings/tabs.ts`),
  which this slice guards.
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
  (2026-12-03) and R6.1 with this milestone's pass (2026-12-04).
- **Edits files App Settings runs on:** the settings shell and its
  stories, and, for the session items in Implementation notes, the shared core
  and its snapshot. App Settings' own stories and tests hold them
  (criterion 12).
- **Shares files with Slice 7c.2, which follows, so no pair:** the
  route `app/story-settings/[storyId].tsx`,
  `components/story-settings/tabs.ts`, the session
  (`components/story-settings/save-session.tsx`),
  `locales/en/story-settings.json` and
  `e2e/locators/story-settings.ts`. Each slice adds its own keys and
  entries and renames none of another's.
- **Shares one append-only barrel, unordered:** `lib/db/index.ts`, where
  this slice appends `readBranchCounts` and
  [Slice 7c.5](./05-close-conversations-lore-cap.md) appends its own
  exports (7c.2, which also appends there, follows this slice).
  Criterion 29 holds the second to land.
- **Size:** about 12 tasks. The first task (the tab hook moved out of
  the route with no behaviour change) 1; `requestTab` and its press
  sites 1; the arriving parameter 1; the `slot` 1; the pin, with the
  session's per-tab rule and the tests it moves 1; the session items in
  Implementation notes 1; the phone bar and the shell's stories 1; the rail,
  its tests, the panel switch and the locale keys 1; `readBranchCounts`
  and the branch-line hook 1; the Advanced panel and its stories 1; the
  E2E spec 1; canon, comments, gates and the device check 1. Fallback split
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
the change behind Save, Discard or Cancel. The shared session has the
per-tab rule as an option App Settings turns on; the work is in the
route, which has to guard every way a tab changes without guarding the
switch the prompt itself releases. Canon carries R1 and R6.1; where it
and this summary differ, canon wins.

## Required reading

- [milestone.md → C1](../milestone.md#c1--story-settings-saves-per-tab)
  (every rule here comes from it), [C8](../milestone.md#c8--shared-files)
  (the shell, the session and the route), [C9](../milestone.md#c9--canon)
  and [Open questions](../milestone.md#open-questions) (R1, R6.1, the
  Unaudited entry naming the `slot` rule, and the stale Actions-menu
  line)
- [milestone.md → C3](../milestone.md#c3--the-memory-tabs-sections-serve-two-hosts)
  (the Memory branch's props this slice must leave alone)
- Slice 7.4's
  [Implementation notes](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#implementation-notes),
  whose first part is written for this slice, with
  [The save session (C3)](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-save-session-c3)
  and [The shell (C3, C6)](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-shell-c3-c6)
- App Settings' tab hook, `components/app-settings/use-app-settings-tabs.ts`,
  the same guard over a surface that consumes its link parameters
- Slice 7.14:
  [The `slot` landing on Story Settings](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md#the-slot-landing-on-story-settings)
  and
  [What a later slice must remember](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md#what-a-later-slice-must-remember)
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

### What it shares with App Settings

- **One session core.** Story Settings' provider
  (`components/story-settings/save-session.tsx:75-113`) wraps
  `createSaveSession` (`components/settings/save-session-core.tsx`) with
  its own contribution, merge and error classifier, as App Settings'
  does. The `getColumnPatch` channel and the `confirm` outcome are
  there.
- **The per-tab rule is the core's `singleDirtyTab`**
  (`save-session-core.tsx:75-76,231-248,276-283`): a second dirty tab
  throws in dev and logs
  `action_layer.story_settings_cross_tab_dirty` in production. App
  Settings turns it on
  (`components/app-settings/save-session.tsx:107`) and Story Settings
  doesn't. This slice does, once every switch is guarded: a check, not
  the guard. Thirteen of the session's tests hold two dirty tabs and
  move onto one (criterion 11).
- **A stale-store save hands over all it wrote, and resets.** When a save
  lands but the store re-read fails, the action hands the settings it
  wrote to the story's row (`publishUnread`,
  `lib/actions/stories/update-story-settings.ts`). About's columns join
  them, so every section reads the saved values and is clean, and a
  released switch leaves no dirty tab behind it. With that,
  `resetOnStaleStore` comes on, as App Settings has it, and the core
  needs no exception. An edit made while the write was out stays an edit
  over the saved value, one put back on the old value included, and
  keeps the leave waiting; Save writes it.
- **So does a save whose settings no longer parse.** When the re-read
  fails and the action's own read finds unreadable settings, the row
  takes them as read, with the columns, and the screen drops to its
  corrupt state, as it does when the re-read lands. Today the row keeps
  the old settings: the tab stays dirty behind the released switch, and
  the next one to turn dirty would throw. The open story takes nothing,
  as today.
- **No shared tab-switch guard.** App Settings' hook
  (`components/app-settings/use-app-settings-tabs.ts:64-95`) calls the
  session's leave request itself, and applies a link once and clears its
  parameters. Story Settings mirrors its shown tab in `?tab=`, which C1
  pins, so it gets a hook of its own, whose `requestTab` calls
  `useStorySettingsSaveSession().requestLeave`. The two hooks share the
  leave request and `usePinDirtyTab` (below).
- **One shell.** `barBelowPanes`
  (`components/shells/settings-shell.tsx:54-58,73,115,129`) is the old
  phone placement, which Story Settings' route alone asks for
  (`[storyId].tsx:394`); it goes (below).

### First task: the hook, with no behaviour change

Move tab selection out of the route into the tab hook: the hook's
`selectTab` is the route's one select
(`app/story-settings/[storyId].tsx:167-173`), its state is 7.14's
`TabParamState`, landing included, and the route reads `activeTab` from
the hook. Every later task lands on a seam with tests.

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

- `activeTab`: the tab shown, by today's rule (`[storyId].tsx:183-184`):
  the selection, else the first rail tab on desktop and tablet, else
  none on phone. The route keeps a variable of this name bound to it.
- `selectedTab`: the selection itself.
- `requestTab(id, slot?)`: the guarded entry.
- `selectTab(id, slot?)`: the plain select.
- The landing: the state's `landingSlot`, and `onLandingDone`, which
  consumes it (`[storyId].tsx:176-179`). The route hands the slot to the
  Models panel only while Models is shown and the panel data is ready
  (`:205-207`), as today.

### The guarded entry: `requestTab` (C1)

- **Every press and every arriving link calls it:** the rail
  (`[storyId].tsx:391`), the phone's back from a tab to the list
  (`:229-232`, reached from the chrome `←` and from Android back through
  `useMasterDetailBack`, `:236`), the breadcrumb's settings segment
  (`:343`), the status pill's jump to Memory (`:385`), and a `tab`
  parameter arriving on the mounted screen (below).
- **It switches nothing when its target is already shown,** `activeTab`
  included: a rail press on the shown tab writes no parameter and raises
  no prompt, on desktop with no selection as well. A slot link to the
  shown Models tab still lands (The `slot`, below).
- **Otherwise it asks the session.** It calls the leave request with a
  proceed that runs `selectTab(id, slot)`. The session runs that proceed
  at once when it is clean and no save is out
  (`components/settings/save-session-core.tsx:552-561`), so the entry
  knows the switch was deferred when its proceed hasn't run by the time
  the leave request returns. Then, at once, it writes `tab` back to
  `activeTab` and `slot` empty.
- **The phone's collapse to the list is guarded.** On phone with a tab
  selected, back calls `requestTab(null)`; on every other tier back
  leaves the surface through the dirty guard as today
  (`[storyId].tsx:224,230`).

### The plain select: `selectTab` (C1)

- **It applies `selectTabState` with the switch's slot and writes `tab`,
  with `slot` empty, together.** The reducer (`tabs.ts:66-72`) sets the
  selection and rewrites the landing, keeping a slot for Models alone.
  Today the route's `selectTab` takes no slot, since a link's arrives
  through the parameters, and always writes `slot` empty
  (`[storyId].tsx:167-173`). A queued switch now brings its own, which
  goes to the state alone: written into the parameters too, it would come
  back as an arrival on the shown Models tab and could land a second
  time. React
  Navigation's `setParams` merges into the route's parameters, so a
  select that wrote only `tab` would leave a link's unconsumed slot
  behind, for a later rail press back to Models to land on.
  `navigation.setParams` still rewrites the focused route's parameters
  rather than pushing, so a switch adds no history entry.
- **Only what the guard released calls it:** the switch a leave request
  queued, and the pin below. A queued switch runs in the same tick as
  Discard or as a save's end (`save-session-core.tsx:494-512,577-580`,
  and the unreadable settle at `:465-471`), before the
  sections have published clean from their effects (`:708-722`). Sent
  back through the guard it would raise the prompt a second time over a
  clean session.
- The route calls `selectTab` nowhere itself.

### An arriving parameter (C1)

- **The render-time sync goes.** The `setState` during render at
  `[storyId].tsx:160-161` moves into an effect. It compares the `tab`
  and `slot` parameters against the last ones it saw, as `syncTabParam`
  does (`components/story-settings/tabs.ts:78-88`), and on a change to a
  registered id calls `requestTab(param, slot)`, the slot through
  `parseLandingSlot`. `syncTabParam` does two things in one fold today:
  it records the parameters and selects the tab they name. An arrival
  now records at once and selects only through the guard, so the fold
  splits; the tests at `components/story-settings/tabs.test.ts:109-225`
  keep their cases, the one at `:112-120` among them, which pins why the
  comparison is against the last parameters and not the shown tab.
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
  moving the selection (`tabs.test.ts:132-143`), which covers links to
  the removed `pack`, `calendar` and `translation`.
- **The mount parameters still seed the first render**
  (`[storyId].tsx:159`) and what the effect compares against, so a cold
  link renders its tab first, with no flash of About on desktop or the
  list on phone, and isn't requested a second time.
- The effects carry no `exhaustive-deps` suppression: one opts the
  whole component out of React Compiler
  ([lessons-learned](../../../lessons-learned/exhaustive-deps-suppression-disables-the-compiler.md#how-to-apply)),
  which `pnpm compiler:check` catches.
- **Two links arrive over the mounted screen today,** both from prompts
  hosted at the app's root, which ask no screen first. The swap prompt's
  `Resume` (`components/embedder/swap-resume-host.tsx:52-59`) can arrive
  dirty: a swap that fails while the user edits another tab raises the
  prompt over it (`lib/embedder-swap/resume-prompt.ts:13-17`). The
  upgrade prompt's `Upgrade`
  (`components/embedder/embedding-upgrade-host.tsx:127-135`) arrives
  over the About tab `Edit info` opened, clean unless the user typed
  before the prompt came up. Both land on Memory. Everything else that
  leaves the screen asks first, so a link from another screen finds it
  clean (a reload is a cold mount).

### The `slot` (C1)

- **Handed over only once its switch has run.** The landing lives in
  the tab state (`landingSlot`), set by the select that shows Models,
  and the panel gets it only while Models is shown; `onLandingDone`
  clears the state and the parameter. The hook keeps all of it, so the
  hidden, mounted panel never consumes a landing nobody sees.
- **Cleared with the `tab` reset when the switch is deferred;** the
  queued switch carries it (`selectTab` above).
- **Every select rewrites the landing and writes `slot` empty,** so a slot
  can't outlive the switch it came with (above).
- **A slot link to the Models tab when it is already shown** lands with
  no prompt, dirty or not: the entry applies the landing and switches
  nothing, since opening a row drops no draft. `syncTabParam` lands it
  today, so an entry that returned early on a shown target would lose
  it.

### The pin (C1)

- **A tab shown by default is selected once it is dirty.** The hook
  calls `usePinDirtyTab` (`components/settings/use-pin-dirty-tab.ts`),
  as App Settings' does, with its own `selectTab`, so the pin writes
  `tab` too. Only desktop and tablet show a tab with none selected. A
  window narrowed past the phone breakpoint, or a Fold folded, then
  shows the dirty tab with its bar rather than the tab list over a
  session it can't save.
- **On the change from clean to dirty,** as C1 words it. On phone it
  fires only when the layout turned phone in the very render that turned
  the session dirty, and pins the tab last shown; on the tab list it
  never does, so a guarded back with Discard or Save leaves the user on
  the list.
- The hook reads dirtiness from `session.snapshot.dirtyFields`, not from
  `holdsLeave`, which is true over a clean session too while a save is
  out. The session gains nothing.

### Phone: the bar on the tab's pane (C1)

- **Story Settings stops passing `barBelowPanes`.** Its route is the
  prop's only caller outside the stories, so the prop and its branch go,
  and the shell has one placement: in the detail pane below the panel
  scroller on every tier, where App Settings already has it.
- `KeyboardInsetColumn` still wraps the shell, so on phone the bar rides
  above the soft keyboard on the tab's pane.
- **The shell's stories follow**
  (`components/shells/settings-shell.stories.tsx`).
  `PhoneListStateShowsSaveBar` (`:256`) pins the old placement and
  becomes its opposite: on phone with no tab open, a supplied bar is not
  visible. `PhoneTabOpenShowsSaveBar` (`:288`) also asserts the bar sits
  inside the detail pane. `DesktopKeepsSaveBarInDetailPane` (`:315`) and
  the Story Settings phone harness (`:383`) drop the prop.
  `AppSettingsPhoneBarOnTabPaneOnly` (`:537`) already pins both halves
  on App Settings.

### Panels and the run gate (C1)

- **Panels stay mounted** (`settings-shell.tsx:107-113`). A clean
  tab's draft is its stored values, a Cancel keeps the dirty tab's
  draft, and the embedder block keeps its state. Its `active` keeps
  reading `activeTab` (`[storyId].tsx:308`): each change from hidden to
  shown rescans the installed models, and a press on the shown Memory
  tab rescans nothing.
- **The run gate is unchanged.** Every field and Save disable while a run
  is in flight (`[storyId].tsx:209-215`); the prompt's Save disables
  with the gate's reason and Discard and Cancel stay live
  (`components/story-settings/save-session-chrome.tsx:60-77`). A tab
  change during a run is allowed, as today, and raises the prompt when
  dirty.

### The rail (C1, Milestone 7's R12)

- **`STORY_SETTINGS_TAB_GROUPS`** (`tabs.ts:10-13`): the settings group
  becomes `models`, `memory`, `advanced`. `pack` and `calendar` leave.
  `translation` leaves the id list too, as it did App Settings' rail
  under R12: a tab in the id list but not in the rail would select a
  pane the shell never renders. Its tab is
  [parked](../../../../parked.md#display-translation). The
  `translation` override target, a `slot` value, is another list and
  stays.
- **The phone list** shows About and Generation under Story, and Models,
  Memory and Advanced under Settings, with no secondary line: canon's
  only one is Calendar's. Story Settings' shell stories read their
  groups and row count from `STORY_SETTINGS_TAB_GROUPS`
  (`settings-shell.stories.tsx:46-53`), so `StoryPhoneRows` shows the
  same five rows with no edit.
- **Type-forced edits outside the panels.** `tabs.test.ts`' rail-order
  and rank tests (`:32-48,50-55`) take the five ids. Two session tests
  use a removed id as a section's tab (`save-session-state.test.ts:67`,
  `'pack'`; `save-session.test.tsx:375`, `'translation'`), and the
  shell's `PlaceholderTab` story opens on `pack`
  (`settings-shell.stories.tsx:166,173`); each takes a registered id.
- **The panel switch.** The route's `landsLater` fallback
  (`[storyId].tsx:315-320`) goes, since every rail tab has a panel; the
  chain ends on the missing-story state, which only a Memory tab with no
  story id could reach. The Advanced branch joins the chain. These edits
  stay outside the Memory branch (`:298-314`), which 7c.3 and 7c.8 edit.

### The Advanced tab (R6.1)

- **`components/story-settings/advanced-panel.tsx`**, testID
  `advanced-panel`, rows as the wireframe's Advanced panel draws them:
  - Story id.
  - Created and Settings changed: the stories row's `createdAt` and
    `updatedAt`, formatted with `common:relativeTime.dateWithYear`, as
    `components/chapters/chapter-copy.ts:65` formats a close time.
  - Current branch: `<name> · <n> entries · <n> chapters`, with plural
    keys (Implementation notes has what counts).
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
  (`lib/db/app-settings/app-settings-schema.ts:160`), not in a story. A
  model override stores a provider id, a model id and call settings
  (`lib/db/stories/story-config-schema.ts:95-99`); its only free-form
  value, `customJson`, is the user's own text, which the Models tab's
  form already shows.
- **The reads, all working with the story not open.**
  - The current branch's id: the stories store row's `currentBranchId`,
    which the route already holds (`[storyId].tsx:208`).
  - The branch's name and the branch count: `readStoryBranches`
    (`lib/stores/branches/branches.ts:28-44`, exported from
    `@/lib/stores`), not `branchesStore`, which holds the open story's
    branches only.
  - The entry and chapter counts: nothing reads them today (the nearest,
    `countBranchOnlyEntries` in `lib/actions/stories/delete-branch.ts:41-65`,
    counts only the entries no other branch holds). A new read,
    `readBranchCounts(branchId, db)` in
    `lib/db/story-entries/branch-counts.ts`, exported from `lib/db`
    beside `readEntryPosition` (`lib/db/index.ts:180`), returns the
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
  returns (`tabs.ts:3-9`).

### Canon and comments this PR edits

- `story-settings.md`'s opening list says the screen contributes
  tab-jump and reset commands to the Actions menu's contextual zone;
  `actions-menu.md → Contextual zone` has Story Settings' zone empty.
  The line says it contributes nothing there.
- `component-inventory.md`'s `SettingsShell` row says `barBelowPanes`
  puts the bar below both panes for Story Settings until this milestone;
  the sentence goes with the prop.
- The rail in `story-settings.md` and its wireframe needs nothing: it
  draws v1's, Calendar included, and says that one is hidden until
  M8.3.
- Code comments this slice makes wrong: the shell's `saveBar` and
  `barBelowPanes` prop docs (`settings-shell.tsx:52-58`); the route's
  back comment, "within-session, unguarded" (`[storyId].tsx:226-227`),
  and its parameter and select comments (`:157-158`, `:164-166`); and in
  `tabs.ts` the ones on the tab select and on `syncTabParam`'s
  render-time sync (`:62-65`, `:74-77`).

### Canon the C9 pass changes for R1 and R6.1

Both landed: R1 with Milestone 7's canon batch (2026-12-03), R6.1 with
this milestone's pass (2026-12-04). A line either left stale that this
slice finds is this PR's to fix, except the three sentences on unsaved
drafts in Retrieval budgets, which are
[Slice 7c.8](./08-memory-headroom.md)'s. This PR widens one sentence of
[code-conventions.md → Syncing a store after a write](../../../../code-conventions.md#syncing-a-store-after-a-write):
the Story Settings save hands the story's row the settings and the
columns it wrote, not the settings alone.

### What this slice leaves for 7c.2, 7c.3 and 7c.8

- **For 7c.2, which follows.** The route parts 7c.2 edits stay as they
  are today: the Generation branch (`[storyId].tsx:279-287`), `onCommit`
  (`:75-83`), where 7c.2 maps its `'needs lead'` refusal, the
  `hasTurns` read and its `confirmFlagged` handoff (`:102-132`), which
  7c.2 also hands to `StorySettingsSurface`, the split between
  `StorySettingsRoute` and `StorySettingsSurface` that handoff crosses,
  and the Actions menu's props (`:357-377`). `panel-data.ts` is
  untouched, since the Advanced tab takes its values from the stories
  row. 7c.2 builds on the tab hook and reads `activeTab`; it calls
  neither entry.
- **For 7c.3 and 7c.8, unordered.** The Memory branch
  (`[storyId].tsx:298-314`) keeps whatever props either has given it
  (`recordSlot` and `statusSlot`; `budgetsSummary`), and `activeTab`
  stays the name of the tab the shell shows, which 7c.8's headroom line
  reads as `active` (criteria 27 and 28).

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
  it. Slice 7c.8 builds it and points the Models panel's inline push
  (`models-panel.tsx:266-273`) at it.
- The override form, the row landing inside the Models panel, the slot's
  parser and its link builder. This slice changes only when the slot is
  handed over.
- The embedder block, and the two root prompts that link to it.
- App Settings' tab hook and the shell's phone rows.
- The Pack and Translation tabs (parked), the Calendar tab and era
  flips (M8.3).
- Story export (M9.4) and raw editing (`Edit raw — coming later`).
- Story Defaults ([Slice 7c.9](./09-story-defaults.md)).
- Any change to the session core beyond the ones Implementation notes routes
  here: C1's guard and the stale-store case need none.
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
   deferral left them. With Models itself dirty and shown, a link with a
   slot hands it over with no prompt and keeps the draft.
4. Two switches queued behind one prompt, the first to Models with slot
   `narrative` and the second to About with none, run on Save and land
   on About with no `slot` in the parameters; a later rail press to
   Models hands the panel no slot. Clean, a slot link whose landing the
   panel hasn't consumed, then a rail press to About and one back to
   Models, hands none either. The PR records a mutation check:
   `selectTab` writing only `tab` turns the second walk red (copy aside,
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
11. Story Settings' session sets `singleDirtyTab`: a test in
    `save-session.test.tsx` has a second tab turning dirty throw. The
    thirteen tests there that hold two dirty tabs put their sections on
    one tab, or go where they are about order across tabs, which
    `save-session-state.test.ts` keeps. It sets `resetOnStaleStore` too:
    the test that has a stale store keep the draft expects its reset.
    The rest change only at the two tab ids above and where Implementation
    notes' session items say so.

    Over the real action on a test database, with the store's re-read
    failing, once alone and once with every read after it:
    - The real `AboutPanel` (its fields stubbed): a new title saved from a
      waiting switch shows the new title, reads clean, runs the switch,
      and a section on another tab then turns dirty without a throw. The
      title put back on its old value while that save is out reads dirty
      and keeps the switch waiting; Save writes it and runs the switch.
    - The real `MemoryKnobsPanel` (its sections stubbed): after such a
      save of one knob, a Save of another leaves the first one's value in
      the row.
    - With the stored settings unreadable and the store's re-read alone
      failing, the panel data turns `corrupt`, the session is clean, and
      the switch runs.

    In the action's own tests, such a save leaves the story's row with
    every column it wrote, a favorite as the row stores it, and no other
    story's row changed.

12. The shared shell's stories, with plays at the phone tier: with no tab
    open, a supplied bar is not visible; with a tab open, exactly one bar
    shows, inside the detail pane, at the frame's bottom; the desktop
    story and `DraftSurvivesTabSwitch` still pass. `StoryPhoneRows`
    shows the phone list's five rows under the two headers. App
    Settings' shell stories and session tests pass unedited, but for
    what Implementation notes' session items change.
13. `grep -rn "barBelowPanes" app components docs/ui` finds nothing, and
    no branch of the shell renders the bar below both panes (review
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
    Story Settings, `embedding-upgrade-prompt.spec.ts`' link over the
    mounted screen among them, under `pnpm test:e2e`.

Canon:

24. `story-settings.md`'s Actions-menu line says Story Settings
    contributes nothing to the contextual zone, the inventory's
    `SettingsShell` row no longer names `barBelowPanes`, and
    `code-conventions.md` says the save hands the row its columns too;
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
    (review check against the diff; `pnpm typecheck` passes). If
    [Slice 7c.9](./09-story-defaults.md) has landed,
    `components/app-settings/save-session.test.tsx` keeps its cases, and
    only the snapshot's field names change in them.

What 7c.2 builds on:

30. The route's Generation branch, `onCommit`, the `hasTurns` read and
    its `confirmFlagged` handoff, the `StorySettingsRoute` and
    `StorySettingsSurface` split, the Actions menu's props, and
    `components/story-settings/panel-data.ts` are unchanged by this
    slice; the hook exports `requestTab`, `selectTab` and `activeTab`
    under those names (review check against the diff).

**Milestone 7b's probe slices.** Added when their docs were written
(2026-12-27); the pair is unordered
([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).

31. If Milestone 7b's [Slice 7b.7](../../07b-diagnostics-hub-probe/slices/07-probe-tab-captures.md)
    has landed: the route's Memory branch keeps the Probe section
    (`components/story-settings/probe-section.tsx`) beside
    `MemoryKnobsPanel`. The section keeps its own registration with
    `useStorySettingsSection` and saves with the Memory tab under the
    per-tab rule, its `Open probe` and its gate-off hint's link still go
    through the session's leave request, and a `tab=memory` arrival from
    the probe tab's links goes through `requestTab` like any other.
    `probe-section.test.tsx` and `e2e/tests/diagnostics-probe.spec.ts`
    pass unedited (review check against the diff). Criterion 23's four
    specs are still four: 7b.7's takes another prefix.

## Tests

- **Unit (vitest, `--project unit`).** The tab hook against the real
  session provider: criteria 1 to 8, with criterion 4's mutation check.
  `readBranchCounts` against `createTestDb`. The tab registry. The
  session's existing tests under the per-tab rule (criterion 11), and
  the shared core's for the session items in Implementation notes. Mutation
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
    `story-settings-models.spec.ts` (`:85-154`, `:200-269`): one tab
    each, saved before leaving.
  - Elsewhere: `reload-guard.spec.ts`, `mouse-back.spec.ts`,
    `world.spec.ts` and `chapter-close-starts-guards.spec.ts` (whose
    press on About, already shown, now writes nothing) dirty one tab and
    leave; the status-pill jump in `embedder-drain.spec.ts`
    (`:163-167`) and the upgrade prompt's link over the mounted screen
    in `embedding-upgrade-prompt.spec.ts` (`:156-177`) run clean.
- **Device.** The slot AVD check, recorded in the PR.

## Open questions

None open. Planning settled each question this doc carried
(2026-12-30); the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

One pull request.

### Developer decisions

- **A save that lands but can't be re-read hands the story's row all it
  wrote, and resets (D1).** The brief weighed a reset alone, which shows
  the old title, clean, over the saved one, against none, which leaves
  About dirty behind a released switch, where the next dirty tab throws.
  About's columns, `updatedAt` and settings that no longer pass the
  schema now go to the row through `storiesStore.applySaved`, which
  `applySettings` became, so `resetOnStaleStore` is safe and the core
  needed no exception. The open story takes settings alone, and none
  that don't parse, as before.
- **This binds 7c.2.** Its `definition` joins `SavedStoryColumns`
  (`lib/stores/stories/stories.ts`) and the hand-over in
  `commitSession`, or the reset shows the old one, clean, over the
  saved one.

### Recorded choices

The developer confirmed these defaults at planning (2026-12-30).

- **The branch line counts** every entry but `system` rows, the opening
  included, and closed chapters. A story in its first chapter reads
  `0 chapters`, where the reader calls it Chapter 1.
- **`Settings changed` is `stories.updated_at`.** Planning confirmed it
  as `Updated`. The slice review found that no turn moves it, and the
  developer renamed it (2027-01-01). A re-index moves it too, with no
  setting changed.
- **The session items.** The snapshot carries one
  `invalid?: { reason, sectionId, tab }`. Story Settings' copy of the
  churning-section test went, since it couldn't fail; the core's is the
  pin. The tab's name stays before an invalid reason, redundant now that
  it always names the shown tab.
- **An arrival on the shown tab with no slot leaves a pending landing
  alone.** A queued switch to Models writes `tab` with an empty `slot`
  into the parameters, and that write comes back as such an arrival: clearing
  there loses the row.
- **The raw viewer closes for good when its tab or the screen's focus
  goes.** A root prompt's link can move to Memory under it.
- **The branch line is a query keyed on the story and the branch,** read
  again each time the tab shows. A refresh that fails shows the failed
  line, not the figures from before.

### What differs from the brief

- **After a save whose re-read failed, an open Models row folds,** as
  after every other save: the reset folds the rows. One existing story,
  `ARowSavedOverAStaleStoreFollowsTheStoryAgain`, opens the row again
  before it reads the field, and a new one pins an edit that lets go
  without a save (the coordinator).
- **The last parameters seen live in a ref of the hook,** not in the tab
  state, so `tabs.ts` holds no sync: `tabRequestOf` reads a link and
  `openTabState` gives the state a select leaves. A link to the tab
  desktop shows by default still selects nothing.
- **The branch line follows a run's settle too** (the slice review,
  2027-01-01). Its key carries the settle counter, as the app's other reads
  of entries do, so a chapter closed from this screen's Actions menu moves
  the counts.
- **The raw view can hold a secret** (the slice review, 2027-01-01). A
  model override starts as a copy of the App Settings profile, its custom
  JSON included, where an `api_key` can stand, and a model id can be a file
  path. A hint by the button says to check both before sharing a copy.
- **Over stored settings that aren't JSON at all,** a save of About's
  columns whose re-read failed still reads as a stale store and the
  screen stays editable, as before. It takes the text breaking while the
  screen is open.

### Provisional decisions

- **The upgrade prompt's `Upgrade` over an unsaved tab leaves two dialogs
  up** (the coordinator, provisional). It sends the link and opens the
  swap dialog in one press. The guard holds the link, so the swap dialog
  stands behind the unsaved-changes prompt, and after Cancel over the
  kept tab. Nothing is lost, and it takes an edit made in the moment
  before the prompt comes up. The embedder block is out of this slice's
  scope; the fix is in [triage](../../../triage.md).
