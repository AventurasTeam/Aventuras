# Slice 7b.4 — The hub's shell, Call log and Logs

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** [Slice 7b.1](./01-capture-engine.md), to start: the
  Call log shows its body marks and error name, and the Logs tab its
  main-process rows and subsystem list. The Milestone 7 pieces it builds
  on are on `main`: the gate hook (`hooks/use-diagnostics-gate.ts`), the
  settings links (`components/app-settings/settings-links.ts`), the
  leave rule and its stack helpers (`hooks/story-stack.ts`), and the
  Actions menu with `Open App Settings`
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** [Slice 7b.5](./05-delta-log.md) and
  [Slice 7b.6](./06-per-turn-inspector.md), which mount in this shell,
  add their slots to its store and embed its rows; Slice 7b.7, which
  replaces the `probe` placeholder, and Slice 7b.8, which follows the
  hub's conventions.
- **Contracts:** provides
  [C2](../milestone.md#c2--the-hubs-shell) whole. Consumes
  [C1](../milestone.md#c1--what-the-sinks-hold) (`bodiesEvicted`,
  `bodyCaptured`, `errorName`, `LOG_SUBSYSTEMS`, the main-process row),
  and Milestone 7's
  [C4](../../07-providers-app-settings-onboarding/milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  (the leave rule),
  [C6](../../07-providers-app-settings-onboarding/milestone.md#c6--settings-deep-links)
  (the settings-links module) and
  [C8](../../07-providers-app-settings-onboarding/milestone.md#c8--app-level-controls-and-the-diagnostics-gate)
  (`useDiagnosticsGate()`). Follows [C7](../milestone.md#c7--shared-files)
  and [C8](../milestone.md#c8--canon).
- **Canon:** the not-captured note's wording is canon's (R4). The Source
  filter takes its options from the buffer, so R5 changes no code here.
- **Shares files** ([C7](../milestone.md#c7--shared-files)), in order:
  - `e2e/tests/main-process-log.spec.ts`: 7b.1 creates it, this slice
    adds a case.
  - `lib/stores/ui/diagnostics-hub.ts` and
    `components/diagnostics/tabs.ts`: this slice creates both; 7b.5,
    7b.6 and 7b.7 later add their slot and replace their entry.
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  The second to land keeps the other's lines (criterion 40):
  - `components/compounds/app-actions-menu.tsx`, its test
    `app-actions-menu.test.tsx`, the pure menu's stories
    `app-actions-menu-pure.stories.tsx`, `e2e/locators/chrome.ts` and
    the inventory's `AppActionsMenu` row, with
    [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md).
    7c.2 builds the story tools group for any story in scope, not only
    with a closable chapter; adds a `gateReason` prop; reshapes
    `closeChapter` to `{ branchId, canClose }`; reads has-a-character
    from `useBranchLead` inside the connected menu; and adds the
    `set-lead` entry. It leaves `app-actions-menu-pure.tsx` itself
    unchanged. This slice adds the hub link's route param, the stack
    rule and the hub's self-omission. Neither slice is an ancestor of
    the other: this one follows 7b.1, and 7c.2 follows 7c.1.
  - A consumer, not a shared file:
    [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md)'s
    Advanced tab opens `JSONViewer`, which this slice extends, and
    passes none of the new props.
- **Size:** about 20 tasks. The first task's checks 1; the primitive
  extensions (Chip tone, MultiSelect leading mark, JSONViewer slots) 1;
  the hub store with the wipe 1; the selection 1; the arrival 1; the
  registry, placeholders and format helpers 1; the route (gate,
  master-off, params, top bar, back) 1; the tab strip and its Select form with
  badges 1; the selector strip and branch picker 1; the stack rule and
  its three callers 1; the Actions menu's param and self-omission 1; the
  namespace 1; the row list 1; the Call log row and Sheet 1; its
  expansion 1; its filters, arrival and empty states 1; the Logs row,
  expansion and Sheet 1; its filters, arrival and empty states 1; the
  E2E specs 1; the device check, canon edits and mutation checks 1. The
  layout's 16 had the selection, the arrival and the Actions menu inside
  the shell, and no primitive or list task. If planning lands well past
  that, about 24 or more, the split is two stacked PRs at C2: the lower
  holds the store, the selection, the arrival, the registry with all five
  entries as placeholders, the route, the selector strip and the Actions
  menu, which is everything 7b.5 and 7b.6 build against, so 7b.5 can
  start on it; the upper holds the primitives, the row list, both tabs
  and the E2E specs.

## Goal

The Diagnostics Hub opens over a story or from the library, knows which
story it came from, and shows every provider call and every log line,
live while a run goes. This slice delivers the route that replaces the
stub, its top bar and own Actions menu, the master-off state, the story
and branch selector, the tab strip with badges (a Select on tablet and
phone), the hub store in `lib/stores/ui/` that the master switch wipes,
the tab registry, the cross-tab arrival, and the two app-global tabs,
Call log and Logs, whose rows the inspector embeds. The other three tabs
are placeholders their slices replace.

## Background

The hub is a stub (`app/diagnostics/index.tsx:9-22`), and the Actions
menu pushes it with nothing about the surface it came from
(`components/compounds/app-actions-menu.tsx:106`). The two buffers it
shows first already exist and, once 7b.1 lands, carry every field canon
draws: `httpCalls` and `logEntries`, read through `useDiagnosticsStore`.
No view state exists anywhere: `lib/diagnostics` owns only the buffers
and may not import `lib/stores`, and the master switch's off-write
clears the buffers alone (`lib/actions/settings/diagnostics.ts:16-25`).
The primitives exist, but Chip has no tone, a MultiSelect option has no
leading mark, and JSONViewer's header and body are fixed, all of which
canon's hub rows need. Where this summary and canon differ, canon wins,
and C2 pins what canon leaves open.

## Required reading

- [milestone.md → C2](../milestone.md#c2--the-hubs-shell), whole; this
  slice is its provider
- [milestone.md → C1](../milestone.md#c1--what-the-sinks-hold): the
  `HttpCall` fields, `LOG_SUBSYSTEMS` and a main-process row
- [milestone.md → C7](../milestone.md#c7--shared-files) (the Chip,
  Actions menu and locale-key bullets) and [C8](../milestone.md#c8--canon)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "Main-process errors reach the log", "The hub opens over a running
  story", "The hub holds what it should" and "On Android a streamed call
  says its body wasn't captured"
- [milestone.md → Open questions](../milestone.md#open-questions): R4,
  R5, "Unaudited" and "Rulings made after Milestone 7 shipped"
- Milestone 7:
  [C4](../../07-providers-app-settings-onboarding/milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story),
  [C6](../../07-providers-app-settings-onboarding/milestone.md#c6--settings-deep-links),
  [C8](../../07-providers-app-settings-onboarding/milestone.md#c8--app-level-controls-and-the-diagnostics-gate);
  [7.10 → Diagnostics (R15)](../../07-providers-app-settings-onboarding/slices/10-language-data-about-diagnostics.md#diagnostics-r15);
  [7.15 → Leaving a story](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md#leaving-a-story-c4),
  [Open App Settings](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md#open-app-settings-c4)
  and
  [Developer decisions](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md#developer-decisions)
  (when `Open App Settings` pushes, and one story at a time in the
  stack);
  [7.4 → The shell](../../07-providers-app-settings-onboarding/slices/04-app-settings-shell-session.md#the-shell-c3-c6)
  (the settings-links module)
- [diagnostics.md → Top-bar](../../../../ui/screens/diagnostics/diagnostics.md#top-bar),
  [Story selector](../../../../ui/screens/diagnostics/diagnostics.md#story-selector),
  [Tab strip](../../../../ui/screens/diagnostics/diagnostics.md#tab-strip),
  [Cross-tab nav substrate](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-substrate),
  [Empty states](../../../../ui/screens/diagnostics/diagnostics.md#empty-states)
  and [Mobile expression](../../../../ui/screens/diagnostics/diagnostics.md#mobile-expression)
- [diagnostics.md → Tab 3, Call log](../../../../ui/screens/diagnostics/diagnostics.md#tab-3--call-log)
  and [Tab 4, Logs](../../../../ui/screens/diagnostics/diagnostics.md#tab-4--logs),
  each whole
- The arrival's other destinations, for the forms the store call takes:
  [Tab 2 → Cross-tab nav](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-per-turn-inspector),
  [State persistence](../../../../ui/screens/diagnostics/diagnostics.md#state-persistence-per-turn-inspector),
  [Phone tier](../../../../ui/screens/diagnostics/diagnostics.md#phone-tier-per-turn-inspector)
  and [Implementation notes](../../../../ui/screens/diagnostics/diagnostics.md#implementation-notes-per-turn-inspector);
  [Tab 5 → Cross-tab nav](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-delta-log)
- [principles.md → Stack-aware Return](../../../../ui/principles.md#stack-aware-return)
  and [Affordance loci](../../../../ui/principles.md#affordance-loci)
- [observability.md → `httpCallSink`](../../../../observability.md#httpcallsink),
  its [Streaming](../../../../observability.md#streaming),
  [Ring buffer behavior](../../../../observability.md#ring-buffer-behavior)
  and [Header redaction](../../../../observability.md#header-redaction);
  [Record shape](../../../../observability.md#record-shape) and
  [Kind namespace](../../../../observability.md#kind-namespace)
- [observability.md → Store ownership and gate wiring](../../../../observability.md#store-ownership-and-gate-wiring),
  [Wipe semantics](../../../../observability.md#wipe-semantics) and
  [Renderer ingestion](../../../../observability.md#renderer-ingestion-and-boot-subscription)
  (its Diagnostics Hub bullet)
- Patterns: [tabs.md → Tab-strip overflow rule](../../../../ui/patterns/tabs.md#tab-strip-overflow-rule)
  and [Counts](../../../../ui/patterns/tabs.md#counts);
  [toolbar.md → Compound API](../../../../ui/patterns/toolbar.md#compound-api),
  [Height contract](../../../../ui/patterns/toolbar.md#height-contract--primary-input-vs-secondary-chrome-cluster)
  and [Cross-tier overflow rule](../../../../ui/patterns/toolbar.md#cross-tier-overflow-rule);
  [multi-select.md → Trigger](../../../../ui/patterns/multi-select.md#trigger),
  [Overlay content](../../../../ui/patterns/multi-select.md#overlay-content)
  and [Compound API](../../../../ui/patterns/multi-select.md#compound-api-informative-finalize-at-component-implementation);
  [chips.md → Chip](../../../../ui/patterns/chips.md#chip--square-toggleable)
  and [Tag tone vocabulary](../../../../ui/patterns/chips.md#tag--tone-vocabulary);
  [data.md → Raw JSON viewer](../../../../ui/patterns/data.md#raw-json-viewer--shared-modal-pattern)
  and its [inline use](../../../../ui/patterns/data.md#json-content-block--inline-use);
  [accordion.md → Single vs multi-open](../../../../ui/patterns/accordion.md#single-vs-multi-open)
  and [Chevron direction](../../../../ui/patterns/accordion.md#chevron-direction);
  [lists.md → Large lists](../../../../ui/patterns/lists.md#large-lists--virtualization-rule)
  and [Library choice](../../../../ui/patterns/lists.md#library-choice);
  [actions-menu.md → Anatomy](../../../../ui/patterns/actions-menu.md#anatomy),
  [Curated core](../../../../ui/patterns/actions-menu.md#curated-core),
  [Behavior](../../../../ui/patterns/actions-menu.md#behavior) and
  [Gating](../../../../ui/patterns/actions-menu.md#gating)
- [code-conventions.md → State placement](../../../../code-conventions.md#state-placement),
  [Module structure](../../../../code-conventions.md#module-structure),
  [Component folder taxonomy](../../../../code-conventions.md#component-folder-taxonomy),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Mock LLM](../../../../testing.md#mock-llm),
  [Selector strategy](../../../../testing.md#selector-strategy) and
  [Launch modes](../../../../testing.md#launch-modes)
- Lessons, each at How to apply:
  [rn-primitives' native Portal drops custom contexts](../../../lessons-learned/rn-primitives-portal-context.md#how-to-apply)
  (why a badge uses no custom context),
  [`className` on a Reanimated view is dropped](../../../lessons-learned/nativewind-classname-on-animated-view.md#how-to-apply)
  (`PulseDot`'s native loop),
  [TextClassContext and bare strings](../../../lessons-learned/textclasscontext-bare-strings.md#how-to-apply)
  (a tab label beside its badge),
  [scroll anchoring in RN-Web trees](../../../lessons-learned/scroll-anchoring-rnweb-tree.md#how-to-apply),
  [Storybook viewport and `useTier`](../../../lessons-learned/storybook-viewport-usetier-async.md#how-to-apply)
  and [the unit project can't render RN-Web chrome](../../../lessons-learned/unit-project-no-rn-web-chrome.md#how-to-apply)

## Scope: in

### First task: two checks

No product code. Each result goes in Implementation notes.

- **A badge in the Select's row on web.** A throwaway story renders the
  `Select` primitive in `dropdown` mode with a `renderRow` whose row
  holds a component reading a Zustand store, and a play changes the
  store while the popover is open. The row must render the component and
  follow the change (`components/ui/select.tsx:540`, `:773-787`; web
  rows are Radix items with `customContent`).
  - It does: the Select form renders badges as C2 pins it.
  - It doesn't (the row drops custom content, or doesn't re-render while
    open): the shell builds its own picker for the Select form, a
    trigger with a Popover on web and tablet and a Sheet on native
    phone, whose rows are the same label and badge component. C2's badge
    rule holds either way (below). Raise it with the developer as a
    deviation from C2's wording.
  - The native phone Sheet's half runs at the device check: the Sheet is
    a portal that drops custom contexts, which is why a badge reads
    stores or runs a query of its own and needs no React context but the
    query client's (C2).
- **A row accordion inside the virtualized list.** A throwaway story puts
  one-item controlled `Accordion` rows inside a `@tanstack/react-virtual`
  list (web), expands and collapses rows, and scrolls them out and back.
  The native half runs in a `FlatList` at tablet width, where native
  rows expand inline.
  - Web holds (heights re-measure as content opens, no overlap): rows
    are one-item controlled Accordions.
  - Native glitches, or no tablet-width device is at hand: native rows
    expand with their own chevron and content, drawn as the accordion
    pattern draws them, without the Accordion's `LinearTransition`
    (`components/ui/accordion.tsx:30`, `:49`), which a `FlatList` cell
    may fight.
- **Not checked: a second hub pushed from App Settings**, which the
  milestone's recheck asked about. The stack rule decides it (The
  Actions menu): its unit cases cover each stack (criterion 17), and the
  E2E spec proves one hub over a story (criterion 28).

### Exports for 7b.5, 7b.6 and 7b.7

Every symbol and file the later hub slices import from this slice. Each
is specified in the section named beside it; the names are binding, so
a later slice that finds one missing raises it rather than building a
second.

- **The hub store**, `lib/stores/ui/diagnostics-hub.ts`, through the
  `lib/stores` barrel: `diagnosticsHubStore` with `useHub`, `getHub`,
  `openTab`, `setSlot`, `arrive(arrival, db)`, `consumeArrival(held)`,
  `selectFromParam`, `pickStory`, `pickBranch`, `refreshSelection`,
  `bumpFocusTick` and `reset`, and the state's `focusTick`; the types
  `HubTabId`, `HubState`, `HubSlots`, `HubSelection`, `HubArrival` and
  `PendingArrival` (The hub store, The selection, The cross-tab
  arrival). The inspector arrival's `resolution` is the
  unreadable-branch signal 7b.6 asked for: `aged-out` covers both a
  capture gone and a branch whose story can't be read. `focusTick` is
  the hub's focus signal for code with no navigation context, such as
  7b.5's `useDeltaLogRefresh` behind its badge.
- **The registry**, `components/diagnostics/tabs.ts`: `HubTabEntry`
  (`id`, `label`, `storyAnchored`, `Body`, `Badge`, optional `back`
  with `isPushed`, `stepBack` and `Subtitle`), `HUB_TABS` and
  `DEFAULT_HUB_TAB` (The tab registry).
- **`useHeldArrival(tab)`**, `components/diagnostics/use-held-arrival.ts`:
  the tab's held arrival, null in a hub that isn't focused (The
  cross-tab arrival).
- **The rows**, with their props `expanded`, `onExpandedChange`,
  `showActionChip`, `trailingAction` and `sheetAction` (the last two are
  `RowActionProps`, `components/diagnostics/row-disclosure.tsx`: both or
  neither): `CallLogRow`
  (`components/diagnostics/call-log/call-log-row.tsx`) and `LogRow`
  (`components/diagnostics/logs/log-row.tsx`) (Tab 3, Tab 4). 7b.5's
  row host takes the same three C2 props under these names.
- **`HubBranchPicker`**, `components/diagnostics/branch-picker.tsx`,
  with its `size` prop (The selector strip).
- **The format helpers**, `components/diagnostics/format.ts`:
  `formatClock`, `formatDuration`, `shortActionId`, `statusBucket`
  (Format helpers).
- **The tab badge**, `HubTabBadge` in
  `components/diagnostics/tab-badge.tsx`, props `tab`, `count` and
  `tone`, with its accessible-label rule (The tab strip and its Select
  form). 7b.5's and 7b.6's badge components render it.
- **The shared row list**, `HubRowList<T>` in
  `components/diagnostics/row-list.tsx` with its native half, generic
  over its item type, its single-open props optional (The row list).
- **`JSONViewer`'s new props**, `title`, `headerAction` and `children`
  (Primitives this slice extends), and **Chip's `tone`** with its five
  values (same section).

The four pieces the other two docs asked about:

- **The Turn tag chip: exported.** `TurnTag` in
  `components/diagnostics/turn-tag.tsx`, props `actionId` and
  `onClear`.
- **The action-id chip: exported.** `ActionIdChip` in
  `components/diagnostics/action-id-chip.tsx`, props `actionId?` and
  `onPress?`. 7b.5 passes its own `onPress` for a user edit's arrival
  and for the aged-out note.
- **The in-flight pulsing dot: exported.** `PulseDot` in
  `components/diagnostics/pulse-dot.tsx`, props `size` (`sm`, 8 px, for
  7b.6's run dots; `md`, canon's 14-16 px, for the Call log's status
  slot) and `accessibilityLabel`.
- **Scroll-anchored live append on web: exported**, as `HubRowList`'s
  own behaviour on both platforms (The row list). 7b.6's sections reuse
  it rather than building a second compensation, and hold a Calls row
  and a Logs row open at once by leaving expansion to their own
  `renderRow`.

### The hub store (C2)

`lib/stores/ui/diagnostics-hub.ts`, exported from `lib/stores` as
`diagnosticsHubStore`, with its types. View state only; buffers stay in
`lib/diagnostics`.

```ts
type HubTabId = 'probe' | 'turns' | 'calls' | 'logs' | 'deltas'

type HubSelection =
  | { status: 'none' }
  | { status: 'resolving'; storyId: string; branchId: null }
  | { status: 'resolving'; storyId: null; branchId: string }
  | { status: 'ready'; storyId: string; branchId: string; branches: readonly BranchRow[] }

type HubState = {
  activeTab: HubTabId | null // null: never chosen, the registry's default applies
  selection: HubSelection
  arrival: PendingArrival | null // below
  slots: HubSlots // { calls: CallLogSlot; logs: LogsSlot } in this slice
  focusTick: number // advanced each time the hub route gains focus
  badgeLabels: Partial<Record<HubTabId, string>> // HubTabBadge's spoken text, per tab
}
```

- **The selection is one value, never a loose pair.** A story-anchored
  tab can't read a branch of one story beside another story's id: while
  a read is in flight the selection is `resolving`, and a ready one
  carries the branches it was resolved with. `BranchRow` is the branches
  store's row type (`lib/stores/branches/branches.ts:8`).
- **Slots.** One per tab, holding its filters, expand state and focus.
  This slice adds `calls` and `logs` (their fields under each tab
  below). 7b.5, 7b.6 and 7b.7 each add theirs: a key in `HubSlots` and
  its initial value in the store's initial state. 7b.9 adds one thing
  more, the probe's arrival (below).
- **Actions.** Read with `useHub(selector)` and `getHub()`.
  - `openTab(id)`: the strip's and the Select's switch. Drops a pending
    arrival meant for another tab.
  - `setSlot(tab, update)`: one generic updater, typed per slot, so a
    later slot needs no setter of its own here. `update` is a function
    from the tab's current slot to its next slot, never a partial, so a
    nudge that adds to a set reads the set it adds to.
  - The selection's actions and `arrive` (below), and
    `consumeArrival(held)`, which 7b.5 and 7b.6 call with the arrival they
    applied. It does nothing once another has replaced that one (7b.5
    added the argument).
  - `bumpFocusTick()`: advances `focusTick`. The route calls it from its
    own focus effect each time the hub gains focus. Code that can't
    reach a navigation context subscribes to `focusTick` instead: a
    badge in the phone Select's portal or in Storybook has none, and the
    navigation hooks need one (`hooks/use-master-detail-back.ts:17-19`).
    7b.5's `useDeltaLogRefresh` refetches on it.
  - `reportBadgeLabel(tab, text)`: `HubTabBadge`'s own report of its
    spoken text (The tab strip and its Select form), returning its
    release. Two hubs can be mounted over this one store, the lower one
    under a story's screens (The Actions menu), so the store keeps each
    live report: `badgeLabels` shows the tab's newest, and a release
    drops that report alone. An upper hub that unmounts leaves the lower
    one's labels standing. The reports sit beside the store, outside its
    state, as `surfaceSlot` does (`lib/stores/ui/chapter-overlays.ts:122-123`).
    Nothing else calls it.
  - `reset()`: replaces the whole state with the initial state. Every
    slot is wiped by construction, a later slice's included;
    `focusTick` returns to 0, and no badge report is left.
- **The wipe.** `setDiagnosticsEnabled(false)` calls
  `diagnosticsHubStore.reset()` in both places it calls
  `clearBuffers()` (`lib/actions/settings/diagnostics.ts:16-25`): after
  a clean write, and when the write landed but the settings store
  couldn't be re-read. A write of `true`, and one that saved nothing,
  touch nothing. `resetAllStores` (`lib/stores/index.ts`) resets it
  too. In a development build the switch is locked on, so the state
  lasts until the app quits (C2).
- **What isn't in it.** An open Sheet is a component's own state: a
  Sheet must not reopen when the hub does. The phone tier's expansion is
  that Sheet, so the list hosts keep it out of the slot (Tab 3 below).

### The selection (C2)

- **The reads exist.** `readStoryBranches`, `readStoryCurrentBranchId`
  and `readBranchStoryId` (`lib/stores/branches/branches.ts:28`, `:50`,
  `:62`), all from the `lib/stores` barrel. The last gives a branch's
  story, null for a branch that is gone; each throws on a read failure.
- **The reader's branches stay the reader's.** The hub reads a story's
  branches with `readStoryBranches` into its own selection and never
  calls `refreshBranches` or reads `branchesStore`, which hold one story
  and drive the reader's branch chip
  (`components/reader/reader-branch-navigator.tsx:62`).
- **From a route param**, `selectFromParam(param, db)`, for each param
  that arrives, at mount or on a mounted hub (The route):
  - `branch`: the story from the open-story store when that branch is
    the open one (`currentStoryStore`), else from `readBranchStoryId`;
    then the story's branches.
  - `story`: the current branch from the story's row in `storiesStore`,
    else `readStoryCurrentBranchId`; then the branches.
  - A param naming the selected story or one of its branches moves the
    selection in place, with a branch re-read; any other goes through
    `resolving`. A param that resolves to nothing (a deleted branch, a
    story with no current branch) keeps the stored pick and logs
    `app.hub_selection_not_found`.
- **Without a param** the hub keeps its stored pick, or shows "Pick a
  story" when there is none; canon's "always prompts" is corrected
  (Canon below). Each time the route gains focus without one, at mount
  and on every return, it calls `refreshSelection(db)`,
  which refreshes a ready selection in place: its
  branches are re-read (a fork made in the reader since), a deleted
  story falls to `none`, a deleted branch to the story's current branch.
- **Picks.** `pickStory(storyId, db)` resolves the story's current
  branch and branches through `resolving`; `pickBranch(branchId)` moves
  within the ready story's branches with no read.
- **Order.** A sequence number advances on every selection change (a
  param, a pick, an inspector arrival's move) and on `reset()`; a read
  that lands under an older number is dropped. `openTab`, and dropping a
  held arrival, advance nothing. A failed read logs at warn and leaves
  the selection as it was before the change.
- **The selection never stays `resolving`.** Every `resolving` state has
  one read in flight under the current number, and that read always
  ends it, in `ready` or back at the earlier selection; a newer change
  replaces it with its own read, and `reset()` with `none`.
- **Story rows.** The hub rehydrates `storiesStore` on mount
  (`rehydrateStories`), as Story Settings does, so the story picker is
  complete on a deep link. The picker lists stories that have a current
  branch.

### The cross-tab arrival (C2)

One store call, `diagnosticsHubStore.arrive(arrival, db)`, opens a tab
with an arrival. It returns nothing and never rejects. A new arrival
replaces an unconsumed one.

```ts
type HubArrival =
  | { tab: 'calls' | 'logs'; actionId: string; focusEntryId?: string }
  | { tab: 'deltas'; actionId: string; focusBranchId?: never; focusDeltaId?: never }
  | { tab: 'deltas'; actionId: string; focusBranchId: string; focusDeltaId: string }
  | { tab: 'turns'; actionId: string; focusBranchId?: never; focusDeltaId?: never }
  | { tab: 'turns'; actionId?: never; focusBranchId: string; focusDeltaId: string } // a user edit: no run

type PendingArrival =
  | Extract<HubArrival, { tab: 'deltas' }>
  | (Extract<HubArrival, { tab: 'turns' }> &
      (
        | { targetBranchId: string; resolution: 'resolving' | 'ready' }
        // No resident capture (a null target), or a branch whose story can't be read.
        | { targetBranchId: string | null; resolution: 'aged-out' }
      ))
```

The delta forms carry both focus fields or neither. 7b.9 adds a
member for the reader's probe action, a branch and an entry, and its
case to `arrive`; how it is held and how the selection moves are
[C2](../milestone.md#c2--the-hubs-shell)'s and 7b.9's to say, since it
can't take an inspector arrival's path. Nothing here is built for it, but `arrive`
switches on the arrival's `tab` so a case can join without rewriting the
others.

- **Into Call log or Logs: applied at once.** The store call applies the
  arrival to the tab's slot in the same update that switches the tab, so
  no render shows the list before it. That is how these two tabs consume
  it: nothing is left pending.
  - The `actionId` becomes the slot's Turn tag, replacing any earlier
    one, and stays until the user clears it.
  - With `focusEntryId` naming a row still in the buffer, canon's nudge
    rule: the row's value is added to each chip and MultiSelect
    selection that lacks it, and nothing is removed; the free text is
    never cleared. The row becomes the slot's expanded row and its
    one-shot focus (each tab below).
  - A focus row that has left the buffer makes the arrival a broad one:
    the Turn tag alone.
- **Into the delta log: held.** It is stored as `arrival` with the tab
  switch and the selection untouched. 7b.5 reads it through
  `useHeldArrival('deltas')`, applies its nudges and focus read (C4), and
  calls `consumeArrival(held)`.
- **Into the inspector: held, and the selection moves.** The store call
  works out the target branch: the run's capture's `branchId` from
  `turnCaptures` (`getDiagnosticsSnapshot()`), or the user edit's
  `focusBranchId`.
  - No resident capture for the `actionId` (calls and log lines outlive
    captures and carry no branch): `targetBranchId: null`,
    `resolution: 'aged-out'`, selection untouched.
  - A branch of the ready story: the selection moves to it in place, and
    `resolution: 'ready'`.
  - Any other branch: the selection becomes `resolving` with that branch
    at once, and the story follows when the branch's story read lands,
    with its branches; then `resolution: 'ready'`. A branch whose story
    can't be read restores the previous selection and sets
    `resolution: 'aged-out'`.
  - The arrival's `resolution` and the selection change in the same
    store update. While the selection is `resolving` the route shows
    its loading line and no body (The route), so 7b.6's body only ever
    meets a `ready` or `aged-out` arrival: it consumes a `ready` one
    (the selection then holds that branch) and shows canon's aged-out
    state for `aged-out`, whatever is selected. No tab body draws a
    loading line of its own.
- **The focused hub consumes it.** Two hubs can be mounted over the one
  store (The Actions menu), each with the active tab's body mounted.
  Only the hub whose route is focused applies an arrival. A body reads
  its held arrival through `useHeldArrival(tab)`
  (`components/diagnostics/use-held-arrival.ts`), never from the state's
  `arrival`: it returns null in a covered hub. The route's own check for
  a held arrival at `none` (The route) reads it the same way. The
  one-shot focus an
  arrival leaves in a slot follows the same rule: `HubRowList` scrolls
  to it and reports it done, and a phone host opens its Sheet, only in
  the focused hub. Both read `useIsRouteFocused`
  (`hooks/use-is-route-focused.ts:13-29`), which answers true with no
  navigator, so a story needs no setup. An arrival held while its hub is
  covered waits for a hub to be focused again.
- **The selection moves once.** The store has one selection, and `arrive`
  moves it itself: no hub performs the move, both show it, and covering
  or unmounting either doesn't stop it.
- **What drops a held arrival.** `openTab` to another tab, a manual
  story or branch pick, a route param applied (The route), `reset()`,
  and a newer arrival. Dropping discards the arrival alone. The
  selection move it started keeps its own sequence number and
  completes: after `openTab`, or a newer arrival into another tab, the
  selection ends `ready` on the target's story (or back where it was,
  if that read fails). A manual pick, a route param or a newer inspector
  arrival supersedes the move with a change of its own, and `reset()`
  leaves `none`. A landing read updates an arrival's `resolution` only
  while that arrival is still held.

### The tab registry (C2)

`components/diagnostics/tabs.ts`, one entry per tab in canon's strip
order:

```ts
type HubTabEntry = {
  id: HubTabId
  label: () => string // resolved at render
  storyAnchored: boolean
  Body: ComponentType // no props; reads the hub store
  Badge: ComponentType // no props; renders HubTabBadge (the badge rule below)
  back?: {
    isPushed: (state: HubState) => boolean // reads the tab's own slot
    stepBack: () => void // a hub store action
    Subtitle: ComponentType // the pushed top bar's subtitle
  }
}

const HUB_TABS: readonly HubTabEntry[]
const DEFAULT_HUB_TAB: HubTabId = 'turns'
```

- **Components, never hooks.** A hook reached through the array, or
  called for one tab and not the next, changes the hook order between
  renders; the React Compiler is on (`app.json:48`) and
  `pnpm compiler:check` reads its bailouts.
- **`isPushed` reads the whole state** and looks only at its own slot.
  It answers for the tier the body pushed on: a body that pushes a
  detail on phone alone sets that in its slot on phone alone.
- **Entries in this slice.** `calls` and `logs` (story-anchored false),
  and three placeholders, each story-anchored: `turns` and `deltas`,
  which 7b.6 and 7b.5 replace, and `probe`, whose neutral empty state
  stays until 7b.7. A placeholder's badge renders nothing.
- **The first tab.** The hub opens on the stored `activeTab`; with none,
  on `DEFAULT_HUB_TAB`. 7b.7 changes the constant to `probe` in this
  file when it replaces its entry, so no shell file changes (C2).
- A later slice adds or replaces its own entry here and edits no shell
  file.

### The route (C2)

`app/diagnostics/index.tsx` replaces the stub and stays the only route.
Tabs, and any detail a tab pushes, are state.

- **Pure view and connected route.** The view
  (`components/diagnostics/hub-view.tsx`) takes the entry list, the
  gate's value and its navigation callbacks as props, so stories drive
  it with a stub entry. The route passes `HUB_TABS`, reads
  `useDiagnosticsGate()` and wires navigation.
- **Params: each arrival applied once, then cleared.** `branch` or
  `story`, each through `singleParam` (`lib/route-param.ts`), so a
  repeated or empty one reads as none; `branch` wins over `story`. The
  route hands it to `selectFromParam`, then clears both from its own
  params, as App Settings does with a link's
  (`components/app-settings/use-app-settings-tabs.ts:80-95`,
  `app/settings/index.tsx:70-78`). A mounted hub that the entry pops
  back to gets the new param set on it
  (`hooks/use-surface-navigate.ts:63-68`) and applies it the same way;
  uncleared, the same story's param arriving again would change nothing.
  Gaining focus with no param runs the refresh. While the gate is off
  neither happens; both wait for it to turn on.
  `components/diagnostics/use-hub-params.ts` takes the params, the
  clear and the gate as arguments, so a unit test drives it.
- **The gate.** `useDiagnosticsGate().effectiveEnabled` decides between
  the hub and canon's master-off state; nothing here reads the stored
  switch (C2). A development build is always on, so the master-off
  state shows only in a production build or a story. Its link is
  `settingsTabHref('diagnostics')`
  (`components/app-settings/settings-links.ts:124-126`), followed under
  the stack rule (The Actions menu): an App Settings on the open story's
  stack is popped back to, and with one off it a fresh one is pushed.
- **The top bar.** `ScreenShell` with `variant="app"`, titled
  `Diagnostics` (canon's top bar), and while the active tab's detail is
  pushed, `Diagnostics · <Subtitle>`.
- **Back.** One store selector reads the active entry's
  `back?.isPushed(state)`. The result and the entry's `stepBack` feed
  `useMasterDetailBack` (`hooks/use-master-detail-back.ts:21-41`) for
  Android's hardware back, and the top bar's arrow: step the detail back
  when pushed, else leave as the stub does. The route never holds a body's
  callback, so a body unmounted by a tab switch leaves its detail in
  the store, there on return. The web mouse's Back calls the router
  directly (`hooks/use-mouse-history-buttons.ts:22-28`) and leaves even
  with a detail pushed, as on App Settings today: recorded in
  `docs/implementation/triage.md`, not closed (C2).
- **On phone a pushed detail hides the hub's rows (C2).** While the
  active entry's `isPushed` is true, the view renders neither the tab
  Select nor the story row at the phone tier, for every tab. Tablet and
  desktop keep both.
- **The overlay surface.** The route calls `useOverlaySurface()`
  (`hooks/use-overlay-surface.ts`) with no guard, as App Settings and
  every in-story route call it with theirs. Without it a toast's
  `Set window` pressed on the hub always pushes an App Settings, even
  over one already on the story's stack (`app/_layout.tsx:105-119`).
- **Focus.** The route's own focus effect calls
  `diagnosticsHubStore.bumpFocusTick()` each time the hub gains focus,
  its first included; nothing else advances `focusTick`.
- **The hub's own Actions menu**, mounted as App Settings mounts it
  (`app/settings/index.tsx:121-125`), with `beforeLeaveStory={null}` and
  no `beforeNavigate`: nothing in the hub is unsaved.
- **The body.** Only the active entry's `Body` mounts. For a
  story-anchored entry, by the selection:
  - `resolving`: a neutral loading line and no body, an arrival held
    for the tab or not;
  - `none`: "Pick a story" (canon's inline state), unless an arrival is
    held for that tab, which mounts the body so the inspector can show
    its aged-out arrival whatever is selected (C2);
  - `ready`: the body.

  The route draws the only loading line; no tab body draws its own.

- **Badges.** Every entry's `Badge` mounts wherever the tabs are listed:
  the strip, or each row of the Select form. **The badge rule (C2):** a
  badge reads stores or runs a query of its own, and uses no React
  context but the query client's, whose provider sits above both portal
  hosts. The phone Select's rows render in a portal that drops custom
  contexts, and Storybook has no navigation context.

### The tab strip and its Select form (C2)

- **Desktop: the strip.** `TabsList` with one `TabsTrigger` per entry,
  the label in a `<Text>` and the badge beside it as the trigger's
  children, never its `count` prop, which has no tone
  (`components/ui/tabs.tsx:33`, `:64-69`).
- **Tablet and phone: the Select.** Canon's two answers for tablet
  disagree: the hub doc draws a strip on tablet and up
  (`diagnostics.md` Mobile expression), the Tabs pattern a Select for
  more than three tabs on tablet (`tabs.md:51-55`), which `DetailTabs`
  implements (`components/compounds/detail-tabs.tsx:24`). The pattern
  wins: five labels with badges overflow a 640 px tablet, and the hub
  doc is corrected (Canon below). The `Select` takes `mode="dropdown"`,
  plain option labels, and a `renderRow` that renders the label and the
  same `Badge` component (`select.tsx:540`, `:773-787`). Not
  `DetailTabs`, which takes counts as numbers (`detail-tabs.tsx:46-52`).
- **On Android the option speaks its badge.** A native option's
  accessible name is its `label`, followed by its `description` when it
  has one (`select.tsx:780-784`). The shell sits outside the portal and
  can't call each tab's badge hooks (C2), so it reads each tab's spoken
  text from the hub store's `badgeLabels`, which `HubTabBadge` fills
  (below), and passes it as that option's `description`. `renderRow`
  draws the label and the badge and leaves the description unrendered;
  on web the row's own content names it. Setting a description can't
  flip the form to radio mode: `resolveMode` returns an explicit mode
  (`:561`) before it looks at descriptions (`:562`), and the shell
  passes `mode="dropdown"`; criterion 14 confirms it. Were it to flip,
  the descriptions go, the loss is recorded in Implementation notes,
  and the badge is visual on native.
- **`HubTabBadge`** (`components/diagnostics/tab-badge.tsx`, exported):
  a small pill (Tag's geometry) taking `tab: HubTabId`, `count: number`
  and `tone: 'neutral' | 'warning' | 'danger'`, Tag's `default`,
  `warning` and `danger` colours.
  - **Its accessible label** is the count, and for a non-neutral tone
    the tone's meaning after it, from the `diagnostics` namespace: `42`
    when neutral, else `42` followed by `warnings present` or
    `errors present`. A non-neutral pill also leads with a decorative
    glyph, so severity is never colour alone.
  - **It reports that label** with `reportBadgeLabel(tab, text)`, again
    when it changes, and releases the report on unmount, so the Select's
    descriptions follow whichever badge is mounted. In the Select form a
    row's badge mounts when the Select opens, so its description lands
    one render later. A tab whose badge renders nothing (a placeholder,
    7b.6's with no story) has no description.
  - The Call log's and Logs' badges render it; so do 7b.5's and 7b.6's.

### The selector strip and the branch picker (C2)

- **Where.** Under the tab strip, on the three story-anchored tabs
  only, at every tier; Call log and Logs don't show it, and a tab switch
  never moves the tab strip (canon's
  [Story selector](../../../../ui/screens/diagnostics/diagnostics.md#story-selector),
  settled at the canon pass, 2026-12-04).
- **Tablet and desktop.** `Story [▾]` and `Branch [▾]`, two dropdown
  Selects over the stories with a current branch and the selected
  story's branches, showing "Pick a story" and an empty branch until a
  pick.
- **Phone.** One row with the story's name and a tap-to-switch picker.
  The branch picker leaves the strip.
- **The exported branch picker.** `HubBranchPicker`
  (`components/diagnostics/branch-picker.tsx`) reads the hub store's
  selection and calls `pickBranch`; it takes `size` (`xs` in a Toolbar's
  secondary cluster). 7b.5 and 7b.6 place it in their filter row on
  phone (C2).
- **A switch applies at once.** No confirmation: nothing in the hub is
  unsaved. Each story-anchored slot decides what of its state survives a
  switch (7b.5, 7b.6, 7b.7). Canon left the switch "for the per-tab
  detail passes"; this settles it (Canon below).

### The Actions menu (C2)

- **The param comes from the route, not the `story` prop.** The
  connected `AppActionsMenu` already reads its route's name through
  `useRouteName` (`hooks/use-route-name.ts:5-8`), which reads
  `NavigationRouteContext` and doesn't throw outside a navigator. It
  returns the name alone, so this slice adds a read of the route's
  params beside it. On
  `reader-composer/[branchId]`, `world/[branchId]`, `plot/[branchId]`
  and `chapter-timeline/[branchId]` the hub link carries
  `branch=<branchId>`; on `story-settings/[storyId]`,
  `story=<storyId>` (`app/story-settings/[storyId].tsx:71-72`); anywhere
  else, nothing. The `story` prop, undefined until the story resolves,
  plays no part in the param. No route file changes.
- **One hub per story stack (settled 2026-12-22).** The hub entry takes
  the rule `Open App Settings` has
  (`components/compounds/app-actions-menu.tsx:80-94`). It pops back,
  through `useSurfaceNavigate`, to a hub that sits on the story's stack:
  the route below it, past App Settings and the hub, is one of that
  story's. Otherwise it pushes a hub over the current screen, so it
  never prompts and Back returns to the story. Popping to a hub off that
  stack would remove a busy story's screens past both leave guards, as
  from Library → hub → App Settings → a story row on its Embedding
  models tab → that story's reader, with a turn running.
  - **Which story.** The open story, from `currentStoryStore` with its
    branches from `branchesStore`, never the menu's `story` prop
    ([R19](#developer-decisions)). With no open story there is nothing
    to leave, and the entry pops back.
  - **The same rule covers the surfaces with no `story` prop**: the hub
    entry on App Settings, `Open App Settings` on the hub, and the
    master-off state's link. The shipped check skips itself with no
    `story` prop (`:84`), so mounting the menu on the hub as it stands
    would open the hole for `Open App Settings` too.
  - **One helper, one hook.** `surfaceOnStoryStack`
    (`hooks/story-stack.ts`) takes the route names it looks for;
    `reusesAppSettings`, its other caller, keeps its behaviour, which
    pushes with no open story and so can't stand in for the rule. The
    decision and the navigation live in one hook,
    `useAboveStoryNavigate`, which derives the names from the link and
    which the menu's two entries and the route's master-off link share.
  - The entry still runs inside `beforeNavigate`, never
    `beforeLeaveStory`.
- **Absent on the hub.** On `diagnostics/index` the menu omits
  `Open Diagnostics Hub` the way it omits `Open App Settings` on App
  Settings: the connected menu passes no handler, and the pure menu's
  `onOpenDiagnosticsHub` becomes optional beside `onOpenAppSettings`
  (`app-actions-menu-pure.tsx:9-12`, `:43-56`). The hub's route name
  becomes one exported constant, read here, by the stack rule and by the
  pop check's step-past set, which holds it as a literal
  (`hooks/story-stack.ts:18-21`). `Open App Settings` stays on the hub's
  menu.
- **The label.** The entry reads canon's `Open Diagnostics Hub`; the
  `settings:diagnosticsHub.actionLabel` value says `Diagnostics Hub`
  today. The key stays, so the locators keep resolving it.

### Primitives this slice extends

Each with a story, its existing stories passing, and its pattern doc
edited (Canon below).

- **Chip tone.** `Chip` (`components/ui/chip.tsx:17-25`) gains
  `tone?: 'neutral' | 'success' | 'info' | 'warning' | 'danger'`,
  defaulting to `neutral`, today's look. A selected chip, or a static
  one, fills with the tone token and its `-fg` pair (`bg-success` with
  `text-success-fg`, and so on), as Tag's filled tones do; an
  unselected interactive chip keeps today's outline in every tone.
  Canon's severity-coded chips use it: State (`neutral`, `success`,
  `danger`), Level (`warning`, `danger`, `neutral`), the status slot's
  codes (`success`, `info`, `warning`, `danger`), and 7b.6's outcome
  chips (`success`, `warning`, `danger`).
- **A leading mark on MultiSelect options.** `MultiSelectOption`
  (`components/ui/multi-select-state.ts`) gains `leading?: ReactElement`,
  rendered before the row's label, for the Status range's severity dots.
  The primitive stays policy-neutral.
- **JSONViewer slots.** `JSONViewer`
  (`components/compounds/json-viewer.tsx:40-67`) gains three optional
  props, at every tier (the right drawer and the phone sheet alike):
  - `title?: string` replaces the whole header text. Without it the
    header stays `Raw JSON · <name>`. The Call log passes
    `HTTP · <method> · <host> · <time>`, Logs
    `Log fields · <kind> · <time>`, and 7b.5's delta rows canon's
    `Delta · <op> · <target> · <time>`.
  - `headerAction?: { label: string; onPress: () => void }` renders one
    text button in the header, beside the close button where there is
    one. A press closes the viewer, then calls `onPress`. The rows'
    `sheetAction` feeds it.
  - `children?: ReactNode` replaces the single `JSONBlock` body; the
    Call log's sectioned expansion uses it.

  Its three consumers (`row-detail-frame.tsx:185`,
  `app/dev/probe-captures.tsx:137`, `app/dev/json-viewer.tsx:97`) pass
  none and don't change. 7b.5
  uses these props for the delta log's viewer and adds no slot of its
  own.

### The row list

`HubRowList<T>` in `components/diagnostics/row-list.tsx`, with its
native half, shared by both tabs and exported for 7b.5's list and
7b.6's sections. It is generic over its item type, so one list can hold
section headings and rows of several kinds.

```ts
type RowExpansion = { expanded: boolean; onExpandedChange: (expanded: boolean) => void }

type HubRowListProps<T> = {
  items: readonly T[]
  keyOf: (item: T) => string // 7b.5's keys are `branchId:id`
  renderRow: (item: T, expansion: RowExpansion | undefined) => ReactNode
  footer?: ReactNode // 7b.5's `Load older`
} & ExpansionProps &
  FocusProps

// Each pair both or neither. With the first, the list holds single-open.
type ExpansionProps =
  | { expandedId: string | null; onExpandedChange: (id: string | null) => void }
  | { expandedId?: never; onExpandedChange?: never }

type FocusProps =
  | { focusId: string | null; onFocusDone: () => void } // one-shot
  | { focusId?: never; onFocusDone?: never }
```

- `@tanstack/react-virtual` with measured rows on web, `FlatList` on
  native, keyed by `keyOf`, so a call completing in place keeps its key
  and its expansion. Web precedent:
  `components/app-settings/model-virtual-list.tsx`, generic over its
  items, which scrolls to a key, tells the user's scrolling from its own
  and keeps the row holding focus mounted when it scrolls away. Its
  native half gives every row the first one's height, so rows that
  expand can't use it; the native precedent, with rows of varying height
  and a scroll that retries as cells measure, is
  `components/chapters/close-chapter-modal-view.tsx:334-380`.
- **Expansion, two ways.** Given `expandedId` and `onExpandedChange`,
  the list holds one open row and hands each row its `RowExpansion`;
  the Call log and Logs use this. Without them it passes `undefined`,
  and the host's `renderRow` gives each row its own expansion: 7b.6's
  pane keeps a Calls row and a Logs row open at once in one list, as
  canon's independent section scopes ask (`diagnostics.md:324`).
- **Focus.** Given a one-shot focus id, the list scrolls that row into
  view and reports it done; the host then clears it. A list in a covered
  hub does neither (The cross-tab arrival).
- **Rows added above.** At the top, new rows show. Scrolled down, the
  rows in view stay where they are: native through `FlatList`'s
  `maintainVisibleContentPosition`, web by one owner restoring the
  anchor row's offset, never the engine's scroll anchoring (the lesson
  in Required reading). Canon asks this of the inspector's sections,
  which reuse these rows; the Call log gets many inserts during a close,
  so it holds here too (Canon below).

### Tab 3, Call log

Canon's [Tab 3](../../../../ui/screens/diagnostics/diagnostics.md#tab-3--call-log),
over `httpCalls`, newest `startedAt` first.

- **The desktop and tablet row.** Chevron, time (`HH:MM:SS`), method,
  host and path, the status slot, duration, actionId chip. The trigger
  spans chevron to duration; the chip and any trailing action sit beside
  it in the same row, never inside it, so no control nests in another.
- **The status slot.** In flight: `PulseDot` at `md`, neutral, a 1.5 s
  opacity and scale loop (web keyframes, native Reanimated `withRepeat`,
  as `components/ui/skeleton.tsx:28,39` do). Completed: a static Chip
  in its bucket's tone (2xx `success`, 3xx `info`, 4xx `warning`, 5xx
  `danger`) showing the code. Failed: `ERR` in `danger`. A ~200 ms
  crossfade on the change, the row keeping its key. Its accessible label
  names the state (`In flight`, the code, `Failed`).
- **The actionId chip.** `ActionIdChip`: info-toned with
  `shortActionId(actionId)` when the call has one, the full id in its
  accessible label; pressable when given `onPress`, which the Call log
  row sets to `arrive({ tab: 'turns', actionId }, db)`. Without an
  `actionId`, canon's dashed empty placeholder, not pressable.
- **The phone row.** Two lines (time, method, status, duration, chip;
  then the full URL). A press opens the row's Sheet: `JSONViewer` titled
  `HTTP · <method> · <host> · <time>`, its body the expansion below.
- **The exported row (C2).** `CallLogRow`
  (`components/diagnostics/call-log/call-log-row.tsx`):

  ```ts
  type CallLogRowProps = {
    call: HttpCall
    expanded: boolean // inline on tablet and desktop; the Sheet on phone
    onExpandedChange: (expanded: boolean) => void
    showActionChip: boolean // C2
  } & RowActionProps

  // C2, both or neither: the inspector's ↗ beside the row on tablet and desktop, and the same
  // action in the phone Sheet's header.
  type RowActionProps =
    | { trailingAction: ReactElement; sheetAction: { label: string; onPress: () => void } }
    | { trailingAction?: undefined; sheetAction?: undefined }
  ```

  The Call log host keeps `expanded` in its slot on tablet and desktop
  and in its own state on phone, so a Sheet never reopens with the hub.
  7b.6 embeds the row and restyles nothing.

- **The expansion**, one section per part, each a `JSONBlock` or a note:
  - Request: method, URL, redacted headers (canon: `***` is the signal),
    body.
  - In flight: the response reads `Waiting for response…`.
  - Completed: `─── Response ───`, then status, redacted headers,
    duration, body.
  - Failed: `─── Error ───`, then the message (`error`), the kind
    (`errorName`, C1) when present, the status and redacted headers when
    the call holds them, and any response body captured. A refused event
    stream whose body couldn't be read is a failed call with both
    (`lib/ai/transport/fetch.ts:141-160`); its slot still reads `ERR`,
    and its status puts it in that bucket.
  - `bodiesEvicted`: each body that was held gives way to its own
    muted italic note, canon's wording; a `GET` or `HEAD` request slot
    shows no body, as before; everything else renders.
  - `bodyCaptured: false` (R4): the response body gives way to a muted
    italic note that it wasn't captured, worded as R4's canon text has
    it; the duration is time to headers, muted italic in the row and
    named `time to headers`, and the expansion reads `0.42s (to headers)`.
  - **Both marks: each slot's own note** (C1): the request's evicted
    note, the response's not-captured note.
  - **Bodies are text** (`lib/ai/transport/fetch.ts:26`, `:145`, `:165`,
    `:183`, `:193`). A body that parses as JSON shows as that JSON; any other
    text (an event stream) shows as its text, monospace with the same
    Copy, never as a quoted JSON string.
  - Expanded while in flight, it stays open when the call resolves and
    fills in.
- **Filters**, a `Toolbar`:
  - `Toolbar.Search`: URL and request body, substring, ignoring case; on
    a row with `bodiesEvicted`, the URL alone.
  - `Toolbar.FilterChips` holds the State chips (`in-flight` neutral,
    `completed` success, `failed` danger), then the Source and Status
    MultiSelects and the Turn tag, so the narrow layout wraps them into
    one row (`components/compounds/toolbar.tsx:202-212`; any other child
    renders on a line of its own).
  - Source: the `source` values present in the buffer, labelled by the
    provider's name when `provider:<id>` resolves in the settings store,
    else the raw value. The slot stores the sources the user hid, so a
    source first seen later shows.
  - Status: the five buckets, each with a leading dot in its tone. A row
    with no status (in flight, failed in transport) passes this filter;
    State governs it (Canon below).
  - Every predicate reads the live row (canon's Row identity stability).
    No filter enforces a minimum selection.
- **Its slot.** Search text, selected states, hidden sources, selected
  buckets, the Turn tag's `actionId`, the expanded row, and the one-shot
  focus.
- **An arrival's focus.** Scrolled into view and, on tablet and desktop,
  expanded; on phone its Sheet opens once. The focus clears once
  scrolled to, or when the user types in the search, which also closes
  the row the arrival opened.
- **The Turn tag.** `TurnTag`: a removable `accent` Tag reading
  `Turn: <short id> ×`, in the secondary cluster; × calls `onClear`,
  which clears the slot's `actionId` and keeps every nudged value
  (canon's Turn Tag chip). Logs and 7b.5's toolbar mount the same
  component.
- **Empty states**, below the filter row:
  - buffer empty: canon's copy;
  - filters hide all with no Turn tag: `Clear filters` resets search,
    State, Source and Status;
  - filters hide all with a Turn tag: `Clear other filters` keeps the
    tag, `Clear actionId` removes it;
  - **the search hides the arrival's focus row**, the state canon's
    nudge rule falls through to but its list omits: it names the search
    and offers `Clear URL`. Shown in place of the list until the search
    changes (Canon below).
- **The badge.** The unfiltered buffer count, always shown: danger with
  any failed call or any 5xx, else warning with any 4xx, else neutral.

### Tab 4, Logs

Canon's [Tab 4](../../../../ui/screens/diagnostics/diagnostics.md#tab-4--logs),
over `logEntries`, newest `emittedAt` first.

- **The desktop and tablet row.** Chevron, time, level (`WARN`, `ERROR`,
  `DEBUG` in their tones), kind (the `subsystem.` prefix muted, the rest
  primary), a one-line fields preview, actionId chip. Trigger and chip
  as in Tab 3.
- **Main-process rows.** An ordinary entry with `fields.process` set to
  `main` and no `actionId` (C1): `ActionIdChip`'s dashed empty form, and
  `"process":"main"` in the preview, the expansion and the Sheet. No
  column, chip or filter of its own (canon's Renderer ingestion).
- **The expansion.** A `JSONBlock` of `fields`; an empty `fields` shows
  `{}` and canon's muted line.
- **The phone row and Sheet.** Two lines (time, level, chip; then the
  full kind), no preview. The Sheet is titled
  `Log fields · <kind> · <time>`.
- **The exported row (C2).** `LogRow`
  (`components/diagnostics/logs/log-row.tsx`), with `entry: LogEntry` in
  place of `call` and the same five other props as `CallLogRow`.
- **Filters**, a `Toolbar`:
  - `Toolbar.Search`: substring of `kind`, ignoring case.
  - Level chips `warn` (warning), `error` (danger), `debug` (neutral). The
    `debug` chip is listed only while debug-level capture is on
    (`appSettingsStore`'s `debug_level_enabled`); unlisted, `debug` keeps
    whatever selection the slot holds, default included.
  - Subsystem: a MultiSelect over `LOG_SUBSYSTEMS` in its order (C1).
  - `TurnTag`, as in Tab 3. Level, Subsystem and the tag sit in
    `Toolbar.FilterChips`.
- **Its slot.** Kind text, selected levels, selected subsystems, the
  Turn tag's `actionId`, the expanded row, the one-shot focus.
- **An arrival** nudges Level and Subsystem, never the Kind text, and
  focuses as Tab 3 does.
- **Empty states.** Canon's three, and the focus row hidden by the Kind
  text, with `Clear Kind`, as in Tab 3.
- **The badge.** The unfiltered count, always shown: danger with any
  error, else warning with any warn, else neutral.

### Format helpers

`components/diagnostics/format.ts`, exported for 7b.5 and 7b.6:

- `formatClock(ms)`: local `HH:MM:SS`.
- `formatDuration(ms)`: seconds, the hub's one duration form, for a
  call, a run, a header, a gantt bar and an axis label alike. Two
  decimals under 10 s (`0.09s`, `1.84s`, `8.42s`), one from 10 s to
  under 100 s (`12.3s`), whole seconds from 100 s (`412s`). The step is
  picked on the rounded value, so 9,996 ms reads `10.0s`. Zero, an
  axis's start, reads `0.00s`; above zero and under 10 ms reads
  `<0.01s`, since canon makes a clamped bar's label the source of truth
  and a 1 ms phase mustn't read as none. An in-flight `——` is the
  caller's.
- `shortActionId(id)`: one short form of an `act_<uuid>` id for every
  hub surface (chips, the Turn tag, 7b.6's headers), the full id in the
  accessible label. The length is the plan's; canon's examples show
  four characters.
- `statusBucket(status)`: `1xx` to `5xx`, or none.

### The `diagnostics` namespace

`locales/en/diagnostics.json` holds the title, tab labels, selector,
master-off and Pick-a-story copy, placeholders, both tabs' columns,
filters, notes, Sheet titles, empty states and badge labels. It is
registered in two places:

- `lib/i18n/i18n.ts`: the import, the `resources.en` entry and the `ns`
  list;
- `e2e/harness/i18n.ts`'s own `NAMESPACES` (`:18-31`). Without it a
  locator built on a `diagnostics:` key looks for the key itself.

The stub's `settings:diagnosticsHub.title` and `.comingSoon` go, with
the `comingSoon` assertion at `lib/i18n/i18n.test.ts:26`;
`settings:diagnosticsHub.actionLabel` stays in `settings` for the menu.
Option lists and label tables (State, Status, Level) are built at
render: `lib/i18n/module-scope-t.test.ts` fails any `t()` evaluated at
module load. The registry's `label` is a function for the same reason.
Delta-row strings stay in `history` (C7).

### Canon, docs and records this PR edits

R4's and R5's text and the hub wireframe's catch-up are in canon (C8).
This PR makes the rest, each wireframe change in the same commit as its
doc edit:

- `diagnostics.md`:
  - Top-bar: the entry reuses a hub on the open story's stack and opens
    another over the story otherwise (`principles.md`, below).
  - Story selector: without a param the selector keeps its stored pick,
    or prompts when there is none; a switch applies at once with no
    confirmation; the deferred "Detail" sentence gives way to the phone
    form Mobile expression already draws.
  - Mobile expression: the strip on desktop, the Select on tablet and
    phone, per the Tabs pattern's dispatch for five tabs.
  - Tab 2's Implementation notes: the selection lives in the hub store
    in `lib/stores/ui/`, not "the diagnostics store", which holds
    buffers only (C2).
  - Tab 3:
    - Row shape (`:582-583`): the action chip, and any trailing action,
      sit beside the row's trigger, not nested in it; the trigger spans
      chevron to duration;
    - Row expansion: a failed call shows its status and headers when it
      holds them;
    - Filters: a row with no status passes the Status filter;
    - Empty states: the focus-hidden state with `Clear URL`;
    - Cross-tab nav: on phone the focus row's Sheet opens once;
    - Implementation notes: rows added above don't move the rows in
      view.
  - Tab 4:
    - Row shape (`:830-834`): the action chip beside the trigger, not
      nested in it, as in Tab 3;
    - Empty states: the focus-hidden state with `Clear Kind`;
    - Cross-tab nav: on phone the focus row's Sheet opens once; the
      broad arrival comes from the inspector or its aged-out state, not
      "the Call log actionId chip", which opens the inspector (Tab 3's
      Cross-tab nav);
    - Implementation notes: rows added above don't move the rows in
      view.
  - Empty states: the master-off state is also reached by turning the
    switch off in an App Settings above the hub and going back, not only
    by direct route navigation.
- `principles.md` → Stack-aware Return, "A link to a surface already
  open": App Settings and the Diagnostics Hub are reused only when the
  one in the stack sits on the open story's stack; otherwise a second
  opens over the story, since popping back would leave it past both
  guards. Canon states the rule for neither surface today.
- `actions-menu.md` → Curated core: `Open App Settings` and
  `Open Diagnostics Hub` follow that rule, with a link to it.
- `docs/ui/screens/diagnostics/diagnostics.html`, for what this PR
  changes on screen: the tab Select form at tablet width (a tablet
  viewport mode beside the desktop and phone ones), and the
  focus-hidden empty state in the Call log and Logs bodies.
- `observability.md` → Kind namespace: the Logs tab iterates
  `LOG_SUBSYSTEMS`, the tuple the type derives from.
- `chips.md` → Chip: the `tone` prop (`neutral`, `success`, `info`,
  `warning`, `danger`), filled when selected or static, an unselected
  interactive chip outlined in every tone.
- `multi-select.md` → Compound API: the option's `leading` mark.
- `data.md` → Raw JSON viewer: a host may replace the header's text with
  its own title (`title`) and add one header action beside the close
  button (`headerAction`), which closes the viewer before it acts; the
  Diagnostics Hub's Call log, Logs and Delta log rows do, at every
  tier. The inline-use paragraph gains that a host may compose its own
  body from `JSONBlock`s (`children`), as the Call log's sectioned
  expansion does. "One component reused everywhere" stands.
- `docs/ui/component-inventory.md`: the `AppActionsMenu` row (the hub
  param from the route, one hub per story stack, absent on the hub),
  `JSONViewer`, `Chip`, `MultiSelect`, and rows for the hub's new
  components.
- `docs/implementation/triage.md`: the mouse's Back leaving a pushed
  detail, on the hub and App Settings alike (C2).

## Scope: out

- Tab 2's body, its slot, its `back` entry, badge, phone push, aged-out
  state and buffer caveats; consuming a `turns` arrival
  ([Slice 7b.6](./06-per-turn-inspector.md)).
- Tab 5's body, slot, badge, query, row host, entry link, branch-scope
  nudge and focus read; consuming a `deltas` arrival
  ([Slice 7b.5](./05-delta-log.md)).
- Tab 1's body, the story's Probe switch and `DEFAULT_HUB_TAB` becoming
  `probe` (Slice 7b.7); the reader's probe action and App Settings'
  activation link (Slice 7b.9).
- The sink fields, `LOG_SUBSYSTEMS`, `ingestMainLog` and the main-log
  bridge ([Slice 7b.1](./01-capture-engine.md)).
- What Milestone 7 shipped, which this slice uses and doesn't rebuild:
  `useDiagnosticsGate()` and the Diagnostics tab's switch, the leave
  guard and its pop check, `Open App Settings`' rule on in-story
  surfaces, and `settings-links.ts`.
- The mouse's Back with a pushed detail: recorded, not closed (C2).
- Cross-window aggregation on Electron (parked in canon).
- `Return to Library`: no code builds it, and the roadmap's M8.3 carries
  it.

## Acceptance criteria

Unit tests run with `pnpm vitest run --project unit <file>`, stories
with `pnpm vitest run --project storybook <file>`.

**The store and the wipe.**

1. `lib/stores/ui/diagnostics-hub.test.ts`: the initial state has no
   active tab, a `none` selection, no arrival, both slots at their
   defaults and `focusTick` 0; `setSlot` hands its function the tab's
   current slot and changes that slot alone; `bumpFocusTick()` advances
   `focusTick` by one; `reset()` returns the whole state to the
   module's exported initial state, compared by value, not against a
   literal, so a slot added later is covered. With two badge labels
   reported for one tab, releasing either leaves the other's text, and
   releasing both leaves none.
2. `lib/actions/settings/diagnostics.test.ts`: after
   `setDiagnosticsEnabled(false)` the hub store equals its initial state
   and the buffers are empty, also when the write landed and the re-read
   failed (beside the shipped case for the buffers);
   `setDiagnosticsEnabled(true)`, and an off-write that saved nothing,
   leave a populated hub store as it was.

**The selection.**

3. New `components/diagnostics/use-hub-params.test.tsx`: a `branch` or a
   `story` param is handed to `selectFromParam` once and cleared; the
   same param arriving again on the mounted hub is applied again; a
   repeated param reads as none; with both, `branch` wins; a mount with
   none runs the mount refresh once, and clearing an applied param
   doesn't run it.
4. `diagnostics-hub.test.ts`, on `createTestDb`: a `branch` param
   resolves its story and branches; the open story's branch resolves
   with no `readBranchStoryId` call (a spy on it); a `story` param
   takes the stories row's current branch, falling back to
   `readStoryCurrentBranchId`; a param naming nothing keeps the stored
   pick; no param keeps it; the mount refresh adds a branch forked
   since, drops a deleted story to `none` and a deleted branch to the
   current branch; `pickBranch` reads nothing.
5. Same file: a read that lands after a later pick, a later arrival or
   `reset()` changes nothing; a read that throws leaves the earlier
   selection and logs at warn.
6. `grep -rn -e refreshBranches -e branchesStore app/diagnostics components/diagnostics lib/stores/ui/diagnostics-hub.ts`
   prints nothing, and `grep -rn "diagnostics.enabled" app/diagnostics components/diagnostics`
   prints nothing.

**The arrival.**

7. `diagnostics-hub.test.ts`, Call log: one `arrive` sets the tab, the
   Turn tag, and, for a resident focus row, adds its state, its hidden
   source back and its status bucket, removing nothing and leaving the
   search as typed; the expanded row and focus are the focus row; a
   focus row that left the buffer sets the tag alone; no `arrival` is
   left pending. Logs: Level and Subsystem added the same way.
8. Same file, delta log: the arrival is held with its fields and the
   selection is untouched; `consumeArrival(held)` clears it, and one that
   is no longer held clears nothing. New
   `components/diagnostics/use-held-arrival.test.tsx`, with two readers
   under navigation contexts of their own: the focused one gets the
   tab's arrival and the covered one null; when the focus moves, so does
   the arrival; with no navigator the reader gets it; an arrival for
   another tab is null.
9. Same file, inspector: a resident capture on another story's branch
   makes the selection `resolving` with that branch at once, then
   `ready` with the story and branches when the read lands, and
   `resolution: 'ready'`; a branch of the ready story moves the
   selection in place with no read; no resident capture gives
   `aged-out` and an untouched selection; an unreadable branch restores
   the previous selection and gives `aged-out`; the user-edit form
   targets `focusBranchId`.
10. Same file, with an inspector arrival's read held open: `openTab` to
    another tab drops the arrival, and once the read lands the
    selection ends `ready` on the target's story with no arrival held;
    a manual pick drops it, and the selection ends on the pick; a route
    param drops it, and the selection ends on the param's; `reset()`
    drops it, and the selection ends `none`. In none of the four does
    the selection stay `resolving`, and a dropped arrival's
    `resolution` is never written.

**The registry and the route.**

11. `components/diagnostics/tabs.test.ts`: five entries in canon's
    order with unique ids; `probe`, `turns` and `deltas` story-anchored,
    `calls` and `logs` not; `DEFAULT_HUB_TAB` is `turns`.
12. `components/diagnostics/hub-view.stories.tsx` plays: the gate off
    shows canon's master-off state, and its link calls the settings
    navigation with the Diagnostics tab's link; on desktop the strip
    lists five tabs, each with its badge, and only the active body is in
    the tree; a story-anchored tab with no selection shows "Pick a story"
    and Call log doesn't; with no stored tab the hub opens on `turns`.
    For a story-anchored stub entry: a `resolving` selection shows the
    loading line and no body, with an arrival held for it and without;
    a `none` selection with an arrival held mounts the body; a `ready`
    selection mounts it.
13. Same file: a stub entry whose `back` reports a pushed detail shows
    `Diagnostics · <subtitle>`, and the top bar's back calls its
    `stepBack` and not the leave callback; with nothing pushed it calls
    the leave callback. At phone width the pushed entry shows neither the
    tab Select nor the story row, and stepping back shows both again; at
    tablet and desktop width both stay.
14. Same file, at tablet and phone width: the tabs are a dropdown Select
    whose open rows each show their badge, and it stays a dropdown with
    the badges' descriptions set; each option's `description` equals its
    badge's spoken text once the Select is open; on phone the selector
    row hides on Call log and Logs and shows on a story-anchored tab,
    which has no branch picker in it. `HubTabBadge`: its accessible
    label is the count alone when neutral and the count with
    `warnings present` or `errors present` otherwise, and unmounting it
    clears its tab's entry in `badgeLabels`.
15. `components/diagnostics/selector-strip.stories.tsx` plays: picking a
    story selects its current branch and lists its branches; picking a
    branch moves the selection; the exported `HubBranchPicker` renders
    at `xs` and moves the same selection.
16. `app/diagnostics/index.tsx` feeds `useMasterDetailBack` from the one
    store selector, reads its params through criterion 3's hook, calls
    `bumpFocusTick()` from its own focus effect and `useOverlaySurface()`
    with no guard, and takes the gate from `useDiagnosticsGate()`
    (review check). The hub's strings resolve from
    the `diagnostics` namespace, which `pnpm typecheck` checks, and
    `locales/en/settings.json`'s `diagnosticsHub` block holds
    `actionLabel` alone.

**The Actions menu.**

17. The path and the stack rule:
    - `components/compounds/app-actions-menu.test.tsx`: the hub entry's
      path is `/diagnostics?branch=<id>` from each of the four
      `[branchId]` routes, `/diagnostics?story=<id>` from Story Settings
      and `/diagnostics` from the library and App Settings; a `story`
      prop that disagrees with the route doesn't change it; the entry
      runs inside `beforeNavigate` and never through `beforeLeaveStory`.
      The four shipped assertions that it calls `router.push` (`:99`,
      `:121`, `:145`, `:159`) become the surface navigate. The params
      read is stubbed as `useRouteName` is (`:39-41`).
    - Same file, over stack fixtures: the hub entry calls the surface
      navigate with no hub in the stack, with one on the story's stack,
      and with no story open; it calls `router.push` with one on the
      Library below a running story, and with one on another story's
      screen. The same holds with no `story` prop and the open story in
      `currentStoryStore`, for the hub entry on App Settings and for
      `Open App Settings` on the hub.
    - The shared hook's own test: the master-off link's
      `/settings?tab=diagnostics` pops back to an App Settings on the
      open story's stack and is pushed over one below it.
    - `hooks/story-stack.test.ts`: the generalised helper for each route
      name; `reusesAppSettings`' shipped cases pass unedited.
18. `app-actions-menu.test.tsx`: on `diagnostics/index` the hub entry is
    absent and `Open App Settings` is offered.
19. `components/compounds/app-actions-menu-pure.stories.tsx`: the entry
    reads `Open Diagnostics Hub`, and is absent without its handler. The
    five shipped queries for `Diagnostics Hub` (`:24`, `:37`, `:47`,
    `:62`, `:73`) take the new label; two of them (`:37`, `:73`) assert
    absence, so left on the old one they'd pass whatever renders.

**Primitives.**

20. `components/ui/chip.stories.tsx`: each tone fills when selected and
    when static, an unselected chip keeps the outline, and the existing
    plays pass. `components/ui/multi-select.stories.tsx`: a leading mark
    renders in its row. `components/compounds/json-viewer.stories.tsx`:
    the title replaces the header text, the header action closes the
    viewer and fires once, children replace the body; the
    `row-detail-frame` stories pass unedited.

**Call log.**

21. `components/diagnostics/call-log/call-log-model.test.ts`: each
    filter predicate, the search ignoring case and reading the URL alone
    on an evicted row, a statusless row passing Status, the badge's
    three tones, `statusBucket`, and the expansion's sections per state:
    both body marks give the request's evicted note and the response's
    not-captured note; `errorName` shows on a
    failed call, and its status and headers when it holds them; a JSON
    body parses, an event-stream body stays text. New
    `components/diagnostics/format.test.ts`: `formatDuration` at each
    step and across both boundaries (9,996 ms and 99,960 ms), and zero,
    1 ms, 9 ms and 10 ms; `formatClock`; `shortActionId`.
22. `components/diagnostics/call-log/call-log-tab.stories.tsx` plays: a
    row in each state and its expansion; an in-flight row's status reads
    `In flight` and, completed in the store, reads its code with the
    same row element and its expansion still open; the not-captured and
    evicted notes, and a not-captured row's duration muted, named
    `time to headers`, reading `0.42s (to headers)` in its expansion; each empty state, each of whose buttons does what its
    label says; the Turn tag's × keeps the nudged values; an arrival
    with a focus row far down scrolls it into view expanded; a call
    added while the list is scrolled down leaves the visible row in
    place (web).
23. Same file, at phone width: a press opens the Sheet titled
    `HTTP · <method> · <host> · <time>` with the state's body, and a
    `sheetAction` shows in its header; an arrival's focus row opens its
    Sheet once, and opens none under a navigation context that isn't
    focused.
24. Same file: `CallLogRow` with `showActionChip` false and a
    `trailingAction` renders no chip and the action as a sibling of the
    row's trigger, not inside it (queried by role). The shared parts:
    `PulseDot` renders at `sm` and `md`; `ActionIdChip` is a button only
    with `onPress` and shows the dashed empty form without an
    `actionId`; `TurnTag`'s × calls `onClear` once. `HubRowList` given
    no `expandedId` or `onExpandedChange` passes `undefined` to
    `renderRow`, and a host that expands a Calls row and a Logs row in
    one list shows both open at once. Under a navigation context that
    isn't focused, the list neither scrolls to its focus nor reports it
    done.

**Logs.**

25. `components/diagnostics/logs/logs-model.test.ts`: the predicates and
    the badge's tones. `logs-tab.stories.tsx`: Subsystem's options equal
    to `LOG_SUBSYSTEMS` in its order.
26. `components/diagnostics/logs/logs-tab.stories.tsx` plays: rows per
    level with the kind split; a main-process row shows the empty chip
    and `"process":"main"` in its preview and expansion; empty fields
    show `{}` and the line; the `debug` chip is listed only with
    debug-level capture on; each empty state, each of whose buttons does
    what its label says; the phone Sheet titled
    `Log fields · <kind> · <time>`; `LogRow` with `showActionChip` false
    and a `trailingAction` renders as criterion 24 has `CallLogRow`.

**End to end and device.**

27. New `e2e/tests/hub-over-story.spec.ts`, on a seeded launch with the
    diagnostics gate on (`enableDiagnostics`), an embedder installed and
    the narrative held by the mock: from the reader during a turn, the
    Actions menu opens the hub with no leave dialog; the strip shows the story's title and
    branch; the Call log row for the narrative call reads `In flight`
    while the turn's `pipeline_runs` row is unfinished, and its status
    code once released; Back lands on the reader, the run's row is
    finished and the reply shows.
28. Same spec: the hub's own menu offers no hub entry; from the hub,
    `Open App Settings` and then the hub entry land on the same hub
    (Call log still active), and Back from it lands on the reader.
29. `e2e/tests/main-process-log.spec.ts` (7b.1's) gains a case with the
    gate seeded on: once the raised rejection has drained, the hub's
    Logs tab lists `app.unhandled_rejection` with the empty actionId
    chip and `"process":"main"` in its preview.
30. Both specs pass with `pnpm test:e2e -- hub-over-story main-process-log`
    after `pnpm build:web` and `pnpm electron:compile`. Locators live in
    a new `e2e/locators/diagnostics.ts`, through i18n keys.
31. The device check, recorded in Implementation notes: on the slot
    emulator (Android dev client, phone), after a streamed turn, the
    Call log's narrative row opens a Sheet with the not-captured note
    and a duration that is time to headers; the tab Select's open rows
    show their badges, and each open option's accessible name
    (uiautomator's `content-desc`) carries its badge's spoken text.

**What the shared code keeps.**

32. `components/compounds/app-actions-menu.tsx`: the connected menu reads
    `useDiagnosticsGate()`'s `effectiveEnabled`; the hub entry never
    runs through `beforeLeaveStory`; the shipped
    `Open App Settings` cases, its stack fixtures included
    (`app-actions-menu.test.tsx:163-303`), pass unedited.
33. `components/compounds/app-actions-menu-pure.tsx`:
    `Open App Settings` stays ahead of the hub entry, absent without its
    handler, its plays changed only in the hub's label (19);
    `e2e/locators/chrome.ts` keeps `openAppSettingsRow` and
    `diagnosticsHubRow`; the inventory's `AppActionsMenu` row keeps its
    account of `Open App Settings`.
34. `lib/i18n/i18n.ts` keeps its structure, with `diagnostics` in
    `resources.en` and in `ns`.
35. `components/ui/chip.tsx`: `Chip`'s `useChipHitSlop()` call
    (`components/ui/hit-slop.ts`) stays, and the toned chips take it as
    every chip does; the shipped chip stories pass beside the tone's.

**Mutation checks**, each recorded in the PR (copy the file aside,
mutate, run, restore with `cp`; never `git stash`):

36. Each turns its named test red: `setDiagnosticsEnabled(false)`
    without the hub reset, on the clean path and on the stale one (2); a
    release dropping a tab's label while another report is live (1); an
    applied param left uncleared (3); a covered hub's reader given the
    held arrival (8); a read applied under an older sequence number (5);
    the nudge replacing a selection instead of adding to it (7); the
    nudge clearing the search (7); the response's not-captured note
    replaced by the evicted note when both marks are set (21); a 1 ms
    duration reading `0.00s` (21); 4xx toned danger (21); the hub link
    taking its param from the `story` prop (17); the hub entry always
    popping back, and always pushing (17); the open story ignored where
    there is no `story` prop (17); dropping an arrival advancing the
    selection's sequence number (10).

**Docs and gates.**

37. The canon, wireframe, inventory and triage edits under Scope: in are
    in the PR, each wireframe change in its doc edit's commit (review
    check).
38. Every symbol in "Exports for 7b.5, 7b.6 and 7b.7" exists at the
    path and under the name given there, with the props given there,
    and this slice's own code imports it from that path, never a copy
    (review check against the diff). In particular `HubRowList` is
    generic over its item type with `expandedId` and `onExpandedChange`
    optional, `HubTabBadge` takes `tab`, `count` and `tone`, and the
    store exposes `focusTick` and `bumpFocusTick`.
39. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs`, `pnpm test:run` and `pnpm test:e2e` pass. On a
    many-core machine the whole Storybook project aborts
    ([parked](../../../../parked.md#the-storybook-project-aborts-on-many-core-machines)):
    there, run `--project unit` whole and the stories in about six
    chunks.

40. If [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
    has landed
    ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)):
    `app-actions-menu.tsx` keeps the story tools group built for any
    story in scope, the `gateReason` prop, `closeChapter` as
    `{ branchId, canClose }`, has-a-character read from `useBranchLead`
    in the connected menu, and the `set-lead` entry, beside this slice's
    route param and self-omission. `app-actions-menu.test.tsx` mocks
    `@/hooks/use-branch-lead`, and 7c.2's cases pass unedited beside
    this slice's; `app-actions-menu-pure.stories.tsx` keeps its
    `Set lead character…` stories and plays; `e2e/locators/chrome.ts`
    keeps its `setLead` locator, and the inventory's `AppActionsMenu`
    row its story tools wording. If
    [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md)
    has landed, its Advanced panel
    (`components/story-settings/advanced-panel.tsx`) is a fourth
    `JSONViewer` consumer: `title`, `headerAction` and `children` stay
    optional, it passes none and doesn't change, and its stories pass
    unedited.

## Tests

- **Unit (vitest, `--project unit`).** The store, the selection and the
  arrival on `createTestDb`, with the diagnostics store seeded through
  its sinks; the route's params; the wipe through the real action; the
  registry; the two tabs' pure models (predicates, badges, the
  expansion's sections, body display) and the format helpers; the
  Actions menu's navigation with the route context and the stack
  supplied, and the stack rule. The unit
  project can't render RN-Web chrome (lesson in Required reading), so
  rendering is the stories'. Every new assertion is mutation-checked.
- **Storybook (`storybook` project, under `pnpm test:run`).** The hub
  view, the selector strip, both tabs, the three primitive extensions
  and the pure menu, with plays. Stories seed `diagnosticsStore` through
  `httpCallSink` and `logger`, and the hub store through its actions,
  never by hand-built state, and reset both after each story. Tier
  changes follow the viewport lesson.
- **E2E (desktop).** `hub-over-story.spec.ts` follows
  `e2e/tests/app-settings-over-story.spec.ts`, the same scenario for App
  Settings: an installed embedder, since retrieval runs before the
  narrative; `holdNextNarrative`, then `heldRun`
  (`e2e/flows/classifier-pass.ts:37`), which waits for the mock's
  streamed request and gives the run's action id; the run's row read
  from the database; `releaseNarrative`; Back.
  `enableDiagnostics` (`e2e/harness/seed.ts:250`) turns the gate on,
  since the suite runs a production web build. The menu's rows and the
  no-dialog check are `e2e/locators/chrome.ts`'s. The call's status is
  read through its accessible label, since the buffer is in the
  renderer. `e2e/tests/periodic-classifier-gated.spec.ts:182-191`
  already opens the hub over a running pass from World and goes back; it
  passes unedited.
- **Device.** The slot emulator check (criterion 31). The first task's
  native accordion half needs tablet width and is optional; without it
  native rows take the own-expand path.

## Open questions

- **The viewer's edit hint on the hub's Sheets.** Canon's viewer shows
  its disabled "edit raw, coming later" footer on every surface; on a
  log line or a call nothing will ever be edited. Planning asks the
  developer whether the hub's Sheets drop it (a viewer prop) or keep
  canon's shape; the default is canon's.
- **The short action id's length.** Canon draws four characters; with a
  hundred resident captures, four hex characters collide often enough to
  mislead. Planning picks the length once for every hub surface.
- **A very large body on Android.** A full prompt can run to hundreds of
  kilobytes in one `JSONBlock` text node inside a phone Sheet. If the
  device check stalls on one, planning raises it; canon fixes the
  component.
- **Anchoring rows added above on web.** One owner adjusting the scroll
  by the anchor row's offset is the lesson's answer; if it fights the
  virtualizer's own measurements, planning reports it before narrowing
  the requirement.
- **The review cap.** About 60 non-doc files at this scope, under
  CodeRabbit's 100. Past it, the C2 split under Size.
- **The pushed title's form.** Canon's top bar reads
  `Diagnostics · <Subtitle>` with a detail pushed
  (`diagnostics.md:510`), and this doc follows it. App Settings on phone
  shows a breadcrumb instead, `App Settings / <tab>`, whose first segment
  is tappable and goes back to the list
  (`components/app-settings/title-segments.ts`). The default is canon's,
  which changes nothing here. Taking the breadcrumb would render
  `Breadcrumb` with `Diagnostics` stepping the detail back through the
  entry's `stepBack`, turn the registry's `Subtitle` component into text
  for its last segment, and edit `diagnostics.md`, criterion 13 and
  7b.6's top bar. Planning asks the developer.

## Implementation notes

### First task

The two web checks ran at `949c52b8a` as throwaway stories under
`components/diagnostics/__check__/`, deleted afterwards. Story files
sit outside React Compiler, so the second story's row and list both
ran uncompiled, while `Select` and `Accordion` ran compiled.

- **A badge in a Select row, web.**
  - Held. A `mode="dropdown"` Select whose `renderRow` drew a
    component reading a Zustand store showed it in every open
    option, and the option followed a store change while the
    listbox stayed open. Options with a `description` stayed a
    dropdown. Route: the tab Select renders each tab's `Badge` in
    its rows, as C2 pins it.
- **The open option's accessible name, web.**
  - A badge's `aria-label` reached the option's name as
    testing-library computes it (`Call log 12, errors present`), so
    the tab strip's plays can query a row by its badge's spoken
    text.
- **A row Accordion inside the virtual list, web.**
  - Failed:
    `collapse: 92 frames, header off its slot by up to 68.8px (at 7ms header 5.2-11.7px, slot 74-111px, scaleY 0.18), distance to the row below 0px to 107.2px`.
    Settled heights did re-measure and the open state survived
    unmounting, but the drawn row left its slot on 9 of 15 watched
    collapses.
    `Accordion`'s root runs its `LinearTransition` on web too. With
    that prop removed as a control, no header left its slot, though
    the row below still ran out of step on some frames. Route: web
    rows draw their own chevron and content too, and
    `AccordionTrigger` doesn't change.
- **The native half.**
  - Not run: the AVDs at hand are phone-width (`medium_phone`,
    1080 px at 420 dpi), and the check needs a tablet-width
    `FlatList`.

  Native rows expand with their own chevron and content, drawn as
  the accordion pattern draws them, without the Accordion's
  `LinearTransition`. The phone Sheet's badge half held at
  [the device check](#the-device-check-criterion-31).

### Developer decisions

- **Two stacked pull requests (D1),** split at planning's fallback
  boundary: the shell, the row list and the primitives below, with
  Call log and Logs still placeholders; the two tabs, their rows and
  the E2E specs above. The Size bullet's boundary would have left
  `HubRowList`, `TurnTag`, `ActionIdChip` and `JSONViewer`'s `title`
  and `headerAction`, which 7b.5 imports, out of the lower one. The
  lower one has 70 non-doc files and the upper one 62 on top of it.
  Planning's estimate of about 70 for the whole slice was low. The slice
  review's fixes outgrew the upper one and came as two more on top.
- **The `debug` Level chip (D2)** is listed while debug-level capture
  is on or the buffer holds a `debug` entry; unlisted, the tab keeps
  `debug`'s selection. Entries captured earlier outlive the toggle,
  and under canon's old rule, which listed the chip by the toggle
  alone, they couldn't be hidden. Canon's sentence changed with it.
- **The hub's Sheets drop the viewer's edit hint (D3).** `JSONViewer`
  gained `editHint?: boolean`, `true` by default; the Call log and
  Logs Sheets pass `false`, since a call or a log line is never
  edited.
- **The pushed title is canon's `Diagnostics · <Subtitle>` (D4)**, not
  App Settings' phone breadcrumb. The arrow and Android's Back step
  the detail back.
- **The Actions menu follows the open story (R19, 2026-12-24).** The
  brief and C2 took the menu's `story` prop first. App Settings'
  Embedding models rows show another story's Story Settings without
  opening that story, and from there `Open App Settings` and
  `Open Diagnostics Hub`, pressed in turn, added a screen a press: ten
  deep after six. `useAboveStoryNavigate` now takes no story and reads
  the open one, as canon already said, and the stack never passes four. So
  `Open App Settings` on that screen pops back and closes it, once its
  unsaved-changes guard has asked. The `story` prop still builds `GO TO`
  and `STORY TOOLS`.
- **React Native's `VirtualizedList` stays patched (R20, 2026-12-24)**
  (`patches/@react-native__virtualized-lists.patch`), with one upstream
  fix backported and one change of ours, so that the native list's
  render window stays with the rows in view. What the React Native
  upgrade does with it is in [followups](../../../../followups.md#ux).
  The alternative was to file the faults and wait for the upgrade.

### Provisional choices

The developer hasn't ruled on these yet.

- **`HubRowList` on web corrects for no row the scroll mounts.** Any
  row that the user's scroll mounts takes its height without a
  correction, whether it was never measured or was resized while
  unmounted. Inserts, and size changes of rows already mounted, are
  still corrected above the view, at rest if the user is scrolling. The
  alternative, correcting for those rows too, moved the view 440 px once
  the user stopped in a measured case, against about 8 px a row while
  moving.
- **A correction owed on web belongs to the rows it pushed,** so
  scrolling up among rows that just arrived, or past one that grew, drops
  it. Any other scroll, and a finger held still, keeps it. Alternative:
  always pay it whole at rest, which throws a reader who stopped among
  the new rows back down past them.
- **A closed top row hands the anchor on.** When the row at the top of
  the view closes and no longer reaches the top, the row after it is
  held if it was in view, so the header just pressed stays; otherwise
  the closed row's own header comes to the top. The alternative, always
  holding the top row by its start, moved that header from 61 px to
  -259 px.
- **A top row that leaves the list hands it on too.** When a filter
  hides the row at the top of the view on web, the next row still listed
  is held. Alternative: hold nothing.
- **A filled `Tag`'s × and its focus ring take the tone's label
  colour,** since the muted × and `--focus-ring` vanish into the fill
  ([Focus](../../../../ui/foundations/color.md#focus)). Alternatives:
  draw the Turn tag in the `default` tone, against canon's `accent`;
  keep the `--focus-ring` ring.
- **On tablet and desktop an open row is raised,** its header tinted
  with all its text in the primary colour, and a rule runs between
  header and body
  ([Open row](../../../../ui/screens/diagnostics/diagnostics.md#open-row-call-log-and-logs)).
  Muted and secondary text fall under `color.md`'s floors on that tint
  in four themes. Alternatives: the raised background alone, which
  `default-light` barely shows; the rule alone.
- **The search fields have no drawn label,** only their placeholder
  and info button, since Toolbar's Search has no label slot. On
  Android the placeholder is a hint and the field has no
  `content-desc`; TalkBack wasn't tried. Alternative: a label slot on
  Toolbar.
- **A `MultiSelect` with no options reads `all`,** since nothing is
  filtered out; the Call log's Source shows it until a call with a
  source arrives. Alternative: hide Source until then.
- **On native, a list with an open row holds its place** instead of
  following new rows at the top, which would unmount the row and its
  Sheet. It holds for any open row, also one off screen or, on tablet,
  one kept from an earlier visit, though no Sheet is at stake there: at
  the top no new rows show until that row closes. Alternative: the tab
  hosts the phone Sheet outside the list, which changes the row contract
  7b.6 embeds.
- **A store subscriber's fault never reaches the code that writes,** on
  the diagnostics store and the hub's alike; it is reported on the
  console, once a burst (`lib/diagnostics/core/guard-subscribers.ts`,
  [Ingress](../../../../observability.md#ingress)). Zustand runs
  subscribers inside the write, so React's "Maximum update depth
  exceeded" from the hub came out of 7b.1's `beginCall` on the
  emulator, where it would have failed the request. Alternative: a
  triage entry, with the hazard left in.

### What differs from the brief

- **`ActionIdChip` is a pressable around a static chip (I1).** A Chip
  with `onPress` announces itself as a toggle, and under the tone
  rule an unselected pressable chip stays outlined, so it would show
  no info colour. The chip is a `Pressable` with role `button` and
  the full id in its label, around a static info `Chip`. The empty
  form is its own dashed box reading `—`, never pressable; Chip
  gained no dashed prop.
- **Neutral is today's chip in every state (I2).** The four colour
  tones fill when selected or static and are outlined when unselected
  and pressable. The brief's "a static one fills" applies to the
  colour tones only, so every static chip shipped before looks as it
  did.
- **`JSONBlock` gained a text form (I3).** `text` beside `data`, shown
  verbatim in the same monospace with the same Copy. A string passed
  as `data` is JSON-quoted with its newlines escaped, which the brief
  forbids for an event-stream body. A body string that parses to an
  object or an array shows as `data`, any other as `text`.
- **`JSONViewer`'s props are a union (I4):** `name` or `title`, and
  `data` or `children`, so neither is a dummy. Existing consumers
  compile unchanged.
- **`shortActionId` keeps six characters after `act_` (I5)**, with no
  prefix shown. With 500 ids resident, four hex characters collide
  about 85% of the time and six about 0.7%. Canon's `tr_a3kf`
  examples predate `act_` ids.
- **`Clear other filters` shows only while another filter is off its
  default (I9);** otherwise the tagged empty state offers
  `Clear actionId` alone, since the other button would do nothing.
- **`HubState`'s `slots` and `badgeLabels` are typed read-only,**
  against the listing above
  ([Read-view immutability](../../../../code-conventions.md#read-view-immutability)).
- **The store reads through a port (I21).**
  `diagnosticsHubStore.__setReads(reads?)` swaps the three branch
  reads, and restores the real ones with no argument.
  `createHubStoryReads(fixture)` and `HUB_STORY_DB`
  (`components/diagnostics/stories/hub-story-reads.ts`) give stories a
  fixture-backed port with `hold()`, since no story has a database.
- **The async actions return a promise that never rejects (I22).**
  `arrive`, `selectFromParam`, `pickStory` and `refreshSelection`
  resolve once their read lands or is dropped, so tests await the
  settle; UI callers `void` it. The brief's "returns nothing" is read
  as "no result".
- **`statusBucket` lives in the store's slot module (I23),**
  `lib/stores/ui/diagnostics-hub-slots.ts`, for `arrive`'s nudge, and
  `components/diagnostics/format.ts` re-exports it: a `lib/` store
  can't import `components/`.
- **Each component's plays live in its own stories file (I24)**
  (`hub-tab-strip`, `hub-parts`, `row-list`, `call-log-row`,
  `log-row`), so each shipped its test before its tab existed. The tab
  stories keep the tab-level plays the criteria name.
- **The registry's unit tests mock every body and badge module it
  imports (I25)**, `tabs.test.ts`, `hub-tab-strip.test.tsx` and
  `hub-route.test.tsx`, since the unit project can't import RN
  components.
- **The rows draw canon's leading chevron (I26)** on tablet and
  desktop, with their own expansion on web and native and no
  `Accordion`, since the first task's web check failed.
  `AccordionTrigger` doesn't change.
- **`Clear URL` and `Clear Kind` keep the arrival's focus (I27).** They
  clear the text and add the row's own values back to the other filters,
  and the row is then scrolled to and expanded, or its Sheet opened;
  typing in the field still drops the focus. The brief's
  "the focus clears … when the search changes" would drop the very
  row the user cleared the search to see.
- **[Slice 7b.1](./01-capture-engine.md)'s sink records which bodies
  an eviction took.** `evictedBodies` comes with `bodiesEvicted` or
  not at all and names at least one body (`lib/diagnostics/types.ts`,
  `lib/diagnostics/sinks/http-body-bytes.ts`), so an evicted `204` or
  refused event stream no longer claims a response body it never had.
- **`.gitignore` has an exception for `components/diagnostics/logs/`,**
  which its `logs` rule ignored.

### The device check (criterion 31)

2026-12-24, the slot AVD `Aventuras_Slot_1` (Android 16), the debug
dev client, phone width, after streamed turns in The Veilstone Courier
against the slot's mock LLM. The list, arrival, open-Sheet and tablet
checks used synthetic calls pushed through the real `httpCallSink`.
The tablet tier is the same AVD at `wm density 200`.

- **The narrative call.** Its row's duration was named
  `time to headers`. Its Sheet, titled
  `HTTP · POST · localhost:4319 · 04:08:28`, read `0.23s (to headers)`
  and
  `(response body not captured: streamed responses aren't recorded on mobile)`.
- **The tab Select.** Its open rows drew each badge beside its label
  once in view (its Sheet is too short for all five, below), so a
  badge in a native portal's row renders (the first task's native
  half). The options' `content-desc`: `Memory probe`,
  `Per-turn inspector`, `Call log, 2`, `Logs, 4, warnings present`,
  `Delta log`.
- **A full prompt in a phone Sheet (M2):** no stall on the narrative
  call's Sheet. A body of hundreds of kilobytes wasn't tried.
- **Found and fixed.** A phone Sheet's long body didn't scroll by
  touch
  ([plain `ScrollView` in a Sheet](../../../lessons-learned/plain-scrollview-in-sheet.md)).
  A focus arrival stopped short of its row in a run of more than about
  60 rows; it now lands at any distance. On the emulator's dev bundle
  500 rows took about 9 s and 188 rows 4.0 s, neither timed again
  after the later fixes to how an arrival lands. An open Sheet vanished
  when arriving calls pushed its row out of `FlatList`'s window. Later
  rounds fixed, on native, arrivals and holds in a list shorter than
  the screen, the row's place after an arrival, and React's
  update-depth error under a steady stream of calls. The review then
  fixed a full buffer going blank, or losing its open Sheet, when a
  filter changed; several rows landing in one frame leaving a long list
  blank; a covered hub coming back blank; and the soft keyboard covering
  the last rows. All but the last rest on
  `patches/@react-native__virtualized-lists.patch`. The phone call row's
  method cell grows with its text, so `DELETE` and `OPTIONS` keep to one
  line.
- **TalkBack,** run on the same AVD at the review. A call row reads
  `13:12:45, POST, 200, 0.00s, <url>`, a failed one `Failed` in place of
  the code; a log row its time, level and kind; a State chip
  `selected, in-flight`; an open tab option
  `selected, Call log, 9, errors present`; the run chip `Turn act_…`.
  The closed tab Select reads `Diagnostics tab, Combo Box`, never the
  active tab
  ([roadmap](../../../roadmap.md#m9--storybook--per-surface-visual-polish--ship-gate)).
  The search fields weren't heard.
- **Not run.** A `debug` log row (debug capture is off in the seed); a
  real `DELETE` call (no code sends one); a fling up over rows never
  drawn (the list had drawn every row above); a release build or a
  physical phone.
- **Left as it is.** All are filed in [triage](../../../triage.md#inbox).
  - On a native tablet, pressing a row below an open one whose header
    is off screen moves the pressed header by the closing body's height
    (4,729 px, measured before the native hold landed). A native scroll
    owner like web's `row-list-anchor.ts` would fix it.
  - The tab Select's phone Sheet is too short for five options. "Delta
    log" is below the fold at the default density, and at comfortable
    density "Logs" and its badge are too, even as the active tab.
  - The top bar clips the "g" in "Diagnostics" and "App Settings".

### The desktop check

2026-12-24, the Electron dev app against the mock LLM: every tab
state, filter and key path held, and a hub covered by App Settings
came back to its tab, open row and scroll place.

- **Found and fixed,** all in the web `HubRowList`: rows missing for a
  moment on coming back from a covering screen, or until the next
  scroll when it was covered mid-scroll; a new body drawn over the rows
  below for a frame; a gap for a frame on closing.
- **Left as it is.** An open row that grows by its own state, with no
  render of the list, overlaps the row below for one frame. A list that
  gets its first rows while covered is empty for one frame on return.

### Monitor outcomes

- **Rows added above, web (M1):** held. One owner,
  `components/diagnostics/row-list-anchor.ts`, keeps the anchor row in
  view through inserts and size changes above it, with TanStack's own
  size-change correction off.
- **The first task's checks (M3):** in [First task](#first-task)
  above.
- **The review cap (M4):** 110 non-doc files against `origin/main` at
  `45965d157`, over CodeRabbit's 100. Some files are in both pull
  requests.

### For later slices

- **7b.5:** its delta-log viewer passes `editHint={false}` (its slice
  names only `title` and `headerAction`), and its stories drive the
  hub store through `createHubStoryReads` and `HUB_STORY_DB`.
- **7b.5:** its
  [deep focus](./05-delta-log.md#questions-other-slices-asked): a
  native focus lands at any distance (188 rows in 4.0 s on the dev
  bundle, before the last fix to how it lands). `onFocusDone` doesn't
  prove the row was reached: the row leaving the list ends a focus too,
  and so does the user's own scroll (on native, a drag), or opening
  another row on native. Web gives up after 120 frames.
- **7b.5:** its delta viewer takes `sheetAction` in the drawer as well
  as the phone Sheet, so the title, two lines at most, gives way to the
  button at every tier. Check that the time still shows.
- **7b.5:** its search has no drawn label either: `Toolbar.Search` has no
  slot for one, and Tab 5's drawing shows none, as Tabs 3 and 4
  ([Provisional choices](#provisional-choices)).
- **7b.5:** its empty states use `emptyStateOf`, `TabEmptyState` and
  `sameMembers` (`components/diagnostics/tab-model.ts`), and its tab
  stories the helpers in `components/diagnostics/stories/tab-plays.tsx`.
- **7b.5 and 7b.6:** on an aged-out run, 7b.5's row shows the note and
  sends no arrival, as canon's
  [Row tap behavior](../../../../ui/screens/diagnostics/diagnostics.md#row-tap-behavior)
  and
  [Delta log nav](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-delta-log)
  have it. Only the
  [inspector's inbound sentence](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-per-turn-inspector),
  which expects an aged-out arrival from that chip too, is wrong, and
  7b.6 corrects it.
- **7b.5 to 7b.7:** a slice that replaces a registry entry adds its
  body's and badge's mocks to `tabs.test.ts`, `hub-tab-strip.test.tsx`
  and `hub-route.test.tsx` (`components/diagnostics/`). One that
  replaces a placeholder also drops its id (`probe`, `turns` or
  `deltas`) from the `it.each` in `tabs.test.ts`, deletes its
  `placeholder.<id>` string, and updates the `placeholderEntry` type
  test there if it names that id (`turns` does).
- **7b.5 to 7b.7:** slot types added to `HubSlots` have read-only
  arrays, records and maps.
- **7b.5 to 7b.7:** a tab or badge that throws as the diagnostics store
  notifies it misses that update, and the call or log line that
  triggered it goes on. The fault is on the console alone, once a
  burst, never in the Logs tab. So never log or record from an effect
  that depends on this store: React resets its nested-update counter
  when it throws, the guard swallows that throw, and a loop of log
  lines or of calls that finish no longer stops by itself (54 writes
  without the guard; still going at 3,000 with it). One that only
  begins calls ends at 501, once the buffer is full of calls in flight.
  The hub store has the same guard: a layout effect that writes the slot
  it depends on never stops, nor do two components that write in turn (54
  and 108 writes without the guard; 1.37 million in 6 s with it). Both
  test setups fail a test in which the guard caught a fault, and stop such
  a loop
  ([Testing discipline](../../../../code-conventions.md#testing-discipline)).
- **7b.6:** `CallLogRow` and `LogRow` already draw the open row's
  raise, tint, rule and primary header text, through `RowDisclosure`.
  Another row type built on it takes them for free when its muted and
  secondary cells are `RowText`.
- **7b.6 and 7b.9:** `useHeldArrival`'s return type is
  `Extract<PendingArrival, { tab }>`, so a member a slice adds to
  `PendingArrival` (7b.9's probe arrival) types its tab's held arrival
  with no change to the hook.
- **7b.6 and 7b.7:** a pushed `Subtitle` needs `numberOfLines={1}` and
  its own `shrink` to truncate.
- **7b.6:** a `ready` arrival and the selection may stop naming the
  same branch: an in-place inspector move does no read, so a later
  `refreshSelection` can move the selection off a deleted branch.
- **7b.6:** the phone Sheet's title wraps to two lines, but a long kind
  still loses its time beside a `sheetAction`'s button. Shorten the
  label.
- **7b.6:** an embedded row's pane needs a minimum width: at 360 px
  with a trailing action, a log row's kind column is 0 px.
- **7b.6:** a host that holds its own expansion (no `expandedId`) gets
  no hold on native, since the list doesn't know a row is open: on a
  phone, arriving rows can unmount the open row, so its Sheet vanishes
  and later reopens by itself. On web, a row that closed while unmounted
  comes back at its open height and the view jumps (row 10 to row 43 with
  a 2,000 px body)
  ([7b.6 → Questions other slices asked](./06-per-turn-inspector.md#questions-other-slices-asked)).
- **7b.6:** `HubRowList`'s rows are memoized, and skip a render
  only while `renderRow` and their item keep their identity. The pane
  ticks `now` every 200 ms, so a `renderRow` that captures it
  re-renders every mounted row, an open Sheet included.
- **7b.6:** on web, `HubRowList` can't hold a pressed header once the
  scroll offset reaches zero, near the list's start (61 px to 41 px,
  still in view).
- **7b.6:** on web, a row landing in the middle of the list during a
  scroll can leave a correction unpaid once the reader has scrolled up
  past it in the same gesture (found in a simulation). The hub's two tabs
  insert at the top; the pane's sections don't.
- **7b.6:** pressing a run chip drops keyboard focus to the page, since
  the chip's tab unmounts, and an arrival opens its row without moving
  focus to it.
- **7b.9:** the reader's probe action opens `/diagnostics` with no
  `branch` or `story` param: applying one drops a held arrival.
- **7b.7:** changing `DEFAULT_HUB_TAB` turns red two cases in
  `tabs.test.ts`, the hardware-back case in `hub-route.test.tsx`, and
  the seven plays in `hub-view.stories.tsx` that open on the default
  tab, `DesktopStripOpensOnTurns` first.
