# Slice 7b.7 — The probe tab: captures, the list, an opened capture, and the story's switch

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** [Slice 7b.2](./02-probe-capture-simulator.md) (the
  capture's fields, its `summary` column, `decodeCapture`, the delete
  ops), [Slice 7b.4](./04-hub-shell-calls-logs.md) (the shell, the
  registry, the hub store, `HubBranchPicker`, `HubTabBadge`,
  `ActionIdChip`, the format helpers) and
  [Slice 7b.5](./05-delta-log.md) (`useEntryLink`, `EntryRef`,
  `useDeltaLogRefresh`, the module port's shape). All three have merged.
- **Blocks:** [Slice 7b.9](./09-probe-ways-in.md), whose arrival lands in
  this slice's slot and opened capture, and
  [Slice 7b.10](./10-probe-simulate.md), which adds a step to both.
- **Contracts:** provides
  [C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount).
  Consumes [C2](../milestone.md#c2--the-hubs-shell),
  [C4](../milestone.md#c4--the-delta-logs-query-lookups-and-row) and
  [C5](../milestone.md#c5--the-probe-capture-and-the-simulator). Follows
  [C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon).
- **Rulings** ([Open questions](../milestone.md#open-questions), decided):
  R8 (a change of the selected story or branch closes the open capture)
  and R16 (an open capture whose row is gone closes to the list). R6 and
  R7 are 7b.9's; until it merges this slice ships two known gaps
  ([Scope: out](#scope-out)).
- **Unordered with [Slice 7b.8](./08-probe-inspect.md).** The two start
  together. They share the mount of the sections under the header, the
  small parts C9 lists, the `probe` locale group, `lib/probe`'s barrel,
  `summary.ts`, `read.test.ts`, `memory-probe.md` with its wireframe, and
  the component inventory (criteria 34 to 36).
- **Ordered, so no pair (C7):** 7b.9 adds to `lib/probe/read.ts`, the read
  port, `delete-branch.ts` and `delete-story.ts` after this slice, and
  7b.10 to the slot, the header and `back`. The new actions file is this
  slice's alone. `components/compounds/toolbar.tsx` isn't touched
  ([What differs from the brief](#what-differs-from-the-brief)).
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  None of its slices has merged. Each pair has a second-to-land criterion
  (37 to 41):
  - `app/story-settings/[storyId].tsx`:
    [7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md)
    moves tab selection to a hook,
    [7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
    edits the Generation branch and the menu's props, and
    [7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
    and
    [7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
    add props to `MemoryKnobsPanel` on the branch this slice adds a
    sibling to.
  - `locales/en/story-settings.json` and
    `e2e/locators/story-settings.ts` with 7c.1, 7c.2, 7c.3 and 7c.8, the
    locale file with
    [7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md)
    too; `story-settings.md` with 7c.1, 7c.2, 7c.3 and 7c.8;
    `story-settings.html` with 7c.3 and 7c.8.
  - `lib/stores/index.ts` with 7c.2;
    `lib/pipeline/definitions/per-turn-retrieval.ts` with 7c.8.
  - Append-only, which C7 gives one rule on both sides and no mirror in
    7c's docs: `docs/ui/component-inventory.md` with 7c.1, 7c.2,
    [7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
    and 7c.9; `e2e/harness/seed.ts`, if this slice adds a helper, with
    7c.3 and
    [7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md);
    `docs/observability.md`'s emission inventory with those two and
    [7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md),
    which rewords a line of it.
  - A migration, only if the first task asks for one, with 7c.5's.
- **Size:** about 24 tasks, 25 with the mount. The measurement with the
  create's action id 1; the payload-free reads 2; the signal, the
  failed-write count and the writer 1; the delete and clear actions with
  the two story deletes 1; the slot, the opener, the two closers and R8's
  clear 1; the read port, the refresh hook and the fixtures 1; the list's
  and totals' queries with their failed states 1; the standing replies and
  the tag's rule 1; the parts shared with 7b.8 and the lifted entry link
  1; the card 1; the status line and the failed-write line 1; the filter
  row and its model 1; the empty states and the confirms 1; the registry
  entry, the badge, `back` and the placeholder's removal 1; the plays the
  default tab's move turns red 1; the opened capture 1; its header and
  what closes it 1; Story Settings' switch 1; its stats and buttons 1; the
  tab's stories 1; the E2E spec 1; the emulator pass 1; canon, wireframes,
  inventory and triage 1.
  It isn't split, though it passes twenty: 7b.9 and 7b.10 both wait on
  the slot, the list and the opened capture together, so half of it frees
  neither. If planning lands well past 25 tasks, Story Settings' stats,
  buttons and failed-write line move to 7b.9; the switch stays. Expect
  two or three stacked PRs: the three hub slices before this one each
  passed 100 non-docs files, and the new field on `TurnBoundary` alone
  touches about fifteen.

## Goal

A user turns the probe on in Story Settings, plays a turn, and finds its
capture in the hub's first tab; they open it and delete it, and the list
follows new captures by itself. This slice delivers the reads that leave
a payload alone, a signal for a capture written, deleted or cleared, the
count of failed writes in a row, the `probe` slot with its opener and its
close, the capture list, an opened capture with its header, and Story
Settings · Memory's Probe section, whose switch is the first writer of
`probe_mode_active` in the interface.

## Background

Captures have been written, read back and deleted since Milestone 3, by a
switch that only a test's database edit can turn on and a development
route that lists them by a typed story id. Slice 7b.2 gave each row a
`summary` so that a list never unpacks a payload, and nothing reads it
yet. The hub's first tab is an empty slot. The code under the tab is
thinner than canon reads: the one capture query selects every payload of
the story (`lib/probe/read.ts:23-33`), the writer runs a raw transaction
that tells no one (`lib/probe/writer.ts:36-77`), and a failed write is
only logged. C9 pins what the next slices build on. Where this summary
and canon differ, canon wins.

## Required reading

- [milestone.md → C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount),
  whole; [C2](../milestone.md#c2--the-hubs-shell) (the registry, the phone
  rule, the pushed detail in the store, the first tab, the selector, the
  hub's focus as a store value);
  [C4](../milestone.md#c4--the-delta-logs-query-lookups-and-row) (the
  entry link, the refresh hook, `readTurnBoundaries`);
  [C5](../milestone.md#c5--the-probe-capture-and-the-simulator) (the
  failure fields, `CAPTURE_VERSION`); [C7](../milestone.md#c7--shared-files)
  ("The probe's four", "With Milestone 7c") and
  [C8](../milestone.md#c8--canon)
- [milestone.md → The probe's screen slices](../milestone.md#the-probes-screen-slices),
  "What each slice must not miss", 7b.7's list
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "The probe turns on from the interface" and "A card opens to its
  sections"
- [milestone.md → Open questions](../milestone.md#open-questions): R8,
  R16, R6, R7 and R12, "Facts a slice's first task settles", and the end
  of "Unaudited", whose C9 items this slice's planning reads against the
  code
- The seams this slice builds on:
  [7b.4 → The hub store](./04-hub-shell-calls-logs.md#the-hub-store-c2),
  [The selection](./04-hub-shell-calls-logs.md#the-selection-c2),
  [The tab registry](./04-hub-shell-calls-logs.md#the-tab-registry-c2),
  [The route](./04-hub-shell-calls-logs.md#the-route-c2) and
  [For later slices](./04-hub-shell-calls-logs.md#for-later-slices);
  [7b.5 → Refresh: a hook other reads join](./05-delta-log.md#refresh-a-hook-other-reads-join-c4),
  [The row's views and host](./05-delta-log.md#the-rows-views-and-host-c4-r2)
  and [For later slices](./05-delta-log.md#for-later-slices);
  [7b.6 → Labels and summaries](./06-per-turn-inspector.md#labels-and-summaries)
  (a read says "gone" only when it was issued after the entry is known to
  have existed) and
  [For later slices](./06-per-turn-inspector.md#for-later-slices);
  [7b.2 → For the probe's screens](./02-probe-capture-simulator.md#for-the-probes-screens)
- [memory-probe.md → Surfaces](../../../../ui/screens/memory-probe/memory-probe.md#surfaces),
  [Capture list](../../../../ui/screens/memory-probe/memory-probe.md#capture-list)
  with its
  [Status line](../../../../ui/screens/memory-probe/memory-probe.md#status-line),
  [Filter row](../../../../ui/screens/memory-probe/memory-probe.md#filter-row),
  [Capture cards](../../../../ui/screens/memory-probe/memory-probe.md#capture-cards)
  and
  [Empty states](../../../../ui/screens/memory-probe/memory-probe.md#empty-states),
  [Header strip](../../../../ui/screens/memory-probe/memory-probe.md#header-strip),
  [Mobile expression](../../../../ui/screens/memory-probe/memory-probe.md#mobile-expression),
  [From Story Settings · Memory · Probe](../../../../ui/screens/memory-probe/memory-probe.md#from-story-settings--memory--probe),
  [From the Diagnostics Hub](../../../../ui/screens/memory-probe/memory-probe.md#from-the-diagnostics-hub),
  [Capture write failure](../../../../ui/screens/memory-probe/memory-probe.md#capture-write-failure)
  and
  [A capture deleted while it is open](../../../../ui/screens/memory-probe/memory-probe.md#a-capture-deleted-while-it-is-open)
- [probe.md → Scope](../../../../memory/probe.md#scope) (the two gates),
  [When a capture is written](../../../../memory/probe.md#when-a-capture-is-written),
  [Capture format](../../../../memory/probe.md#capture-format),
  [Eviction](../../../../memory/probe.md#eviction--fifo-at-100-captures-per-story),
  [Failed captures](../../../../memory/probe.md#failed-captures) and
  [Capture write failure](../../../../memory/probe.md#capture-write-failure)
- [diagnostics.md → Story selector](../../../../ui/screens/diagnostics/diagnostics.md#story-selector),
  [Tab strip](../../../../ui/screens/diagnostics/diagnostics.md#tab-strip),
  [Tab 1, Memory probe](../../../../ui/screens/diagnostics/diagnostics.md#tab-1--memory-probe),
  [Row tap behavior](../../../../ui/screens/diagnostics/diagnostics.md#row-tap-behavior)
  (the entry link),
  [Cross-tab nav substrate](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-substrate)
  (what a slot keeps, and that a covered hub rests) and
  [Mobile expression](../../../../ui/screens/diagnostics/diagnostics.md#mobile-expression)
- [story-settings.md → Probe](../../../../ui/screens/story-settings/story-settings.md#probe)
  and
  [Save session](../../../../ui/screens/story-settings/story-settings.md#save-session);
  [save-sessions.md → Session semantics](../../../../ui/patterns/save-sessions.md#session-semantics)
- [Milestone 7c → C1](../../07c-story-settings-memory-engine/milestone.md#c1--story-settings-saves-per-tab):
  "A link out asks first" and "A save that lands with a stale store hands
  over all it wrote", which bind the Probe section whichever lands first; its
  [C3](../../07c-story-settings-memory-engine/milestone.md#c3--the-memory-tabs-sections-serve-two-hosts)
  on the Probe switch
- [observability.md → Store ownership and gate wiring](../../../../observability.md#store-ownership-and-gate-wiring),
  [`actionId` threading](../../../../observability.md#actionid-threading),
  [Ingress](../../../../observability.md#ingress) and
  [Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory)
- [principles.md → Stack-aware Return](../../../../ui/principles.md#stack-aware-return)
  and [What's not gated](../../../../ui/principles.md#whats-not-gated)
- [data-model.md → Branch model](../../../../data-model.md#branch-model)
  (a fork copies deltas with their action ids and skips captures) and
  [Entry mutability & rollback](../../../../data-model.md#entry-mutability--rollback)
- [lists.md → Threshold](../../../../ui/patterns/lists.md#threshold) and
  [No-results state](../../../../ui/patterns/lists.md#no-results-state-search--filter-narrowed-to-zero);
  [toolbar.md → Mechanism](../../../../ui/patterns/toolbar.md#mechanism);
  [forms.md → SwitchRow pattern](../../../../ui/patterns/forms.md#switchrow-pattern);
  [alert-dialog.md → Copy contract](../../../../ui/patterns/alert-dialog.md#copy-contract)
  and
  [Destructive CTA via Button composition](../../../../ui/patterns/alert-dialog.md#destructive-cta-via-button-composition)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure),
  [State placement](../../../../code-conventions.md#state-placement),
  [Action layer](../../../../code-conventions.md#action-layer),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Mock LLM](../../../../testing.md#mock-llm) and
  [Selector strategy](../../../../testing.md#selector-strategy)
- Lessons, each at How to apply, with what it guards against here:
  - [rn-primitives' native Portal drops custom contexts](../../../lessons-learned/rn-primitives-portal-context.md#how-to-apply):
    below desktop the badge renders in the tab Select's portal, so its
    read comes from a module port and never a provider;
  - [Android flattens a `View` that has only a role and a label](../../../lessons-learned/android-flattens-labelled-views.md#how-to-apply):
    the marks in the header and on a card, silent without it;
  - [An Android view keeps an `accessibilityLabel` it no longer has](../../../lessons-learned/android-keeps-a-dropped-label.md#how-to-apply):
    the header's entry as it turns from link to text, and a card's tag;
  - [Android wraps content-sized text into a clipped second line](../../../lessons-learned/android-text-subpixel-wrap.md#how-to-apply):
    the subtitle, the tag and the short labels on a card;
  - [One `exhaustive-deps` suppression opts the whole component out of React Compiler](../../../lessons-learned/exhaustive-deps-suppression-disables-the-compiler.md#how-to-apply):
    the effects that close a capture;
  - [The `unit` Vitest project cannot render RN-Web component chrome](../../../lessons-learned/unit-project-no-rn-web-chrome.md#how-to-apply):
    which of this doc's checks are plays;
  - [Keep `vitest.setup.ts`'s import graph thin](../../../lessons-learned/test-setup-import-graph-breaks-mocks.md#how-to-apply):
    the actions start importing `lib/probe`, which must not reach what
    setup loads;
  - [A save-session story harness must refresh its data synchronously](../../../lessons-learned/save-session-harness-sync-refresh.md#how-to-apply):
    a Probe section story that stays dirty after a good Save;
  - [No "harmless" id leaks](../../../lessons-learned/no-harmless-id-leaks.md#how-to-apply):
    component state keyed by a capture that was evicted or deleted.

## Scope: in

Files below are new under `components/diagnostics/probe/` unless named
otherwise. View components take their data as props, with thin connected
wrappers, so stories render every state from fixtures.

### First task: the standing-reply read, measured (C9)

- **`readTurnBoundaries` gains the create's action id.** `TurnBoundary`
  (`lib/history/turn-boundaries.ts:6-12`) gets `createActionId`, a string,
  or null for the opening, read off the delta row the join already
  visits, so it adds no lookup. The inspector's reads carry it unused.
  About a dozen of the inspector's tests and stories build a
  `TurnBoundary` by hand and take the field.
- **The measurement.** New `bench/standing-replies-cost.test.ts`, run by a
  new `pnpm bench:standing` and shaped like `bench/delta-log-cost.test.ts`,
  times one call for each branch of a story at the cap: 100 captures over
  at least six branches, on a story of 10,000 deltas and at least 600
  entries a branch. The cost follows entries times branches, not captures.
  It prints each median, p90 and plan.
- **The plan is pinned by a test.** `lib/history/turn-boundaries.test.ts`
  already holds that the read probes `deltas` through `deltas_chain_idx`
  once per entry and sorts nothing; that case passes with the new column.
  Sorting by `log_position` has steered SQLite off this index before
  (`lib/history/link-ends.ts:281-283`).
- **The decision.** Slice 7b.5's rule: an index is asked for only when a
  plan scans `deltas` or sorts a whole story and the story's calls
  together pass 20 ms at the median. If one is, its migration follows
  C7's rule and criterion 41. Calls that are slow with no scan are slow in
  mapping rows, which no index helps: raise that with the developer, since
  C9 pins the read. The numbers and the decision go in Implementation
  notes.

### Reads that leave a payload alone (C9)

In `lib/probe/read.ts`, each a `RowQuery` with its row decoder, as the
module's shipped reads are. `queryRows` on native rebuilds a row from
`Object.values`, so every column is named and unique
(`lib/db/runtime/exec.native.ts`).

- **A branch's list**, newest first: id, branch, `captured_at`,
  `capture_mode`, `failure_reason`, `action_id`, `target_entry_id`,
  `length(payload)` and `summary`. It never names `payload` alone.
- **A list row is one of three.** The decoder parses `summary` as JSON,
  reads `capture_version` before anything else, and only then parses the
  rest with `captureSummarySchema`:
  - _readable_: the summary's fields beside the columns;
  - _older version_: a `capture_version` other than `CAPTURE_VERSION`.
    Parsing the whole first would report it as damaged;
  - _damaged_: text that isn't JSON, a missing or non-numeric version, or
    a current one whose rest doesn't parse.

  A bad row never fails the read: the others stay, and so does its own
  `Delete`.

- **The story's totals**: rows and stored bytes per branch, with the
  oldest and newest capture's `summary` for their pointers. One read feeds
  the badge, the status line, the confirms and Story Settings. A pointer
  whose summary doesn't parse is left out.
- **One capture** by `(branch_id, id)`: the seven columns `decodeCapture`
  reads, in its order (`lib/probe/read.ts:71-89`), then `summary`,
  `action_id` and `target_entry_id` for the header.
- **Whether a capture's row exists**, by the same key and nothing else.
- `capturesForStoryQuery`, `decodeCaptures` and the development route stay
  as they are ([Scope: out](#scope-out)).

### Capture changes and the failed-write count (C9)

- **One subscription**, in `lib/probe`, exported from its barrel with the
  function that raises it. It names no capture, branch or cause. A
  listener that throws is logged and never stops the next one or reaches
  the caller, as in `logRewritten`
  (`lib/actions/delta/post-commit-hook.ts:21-31`).
- **When it fires:** after a capture's write commits, its eviction
  included; after a write that failed; after a delete; after a clear; and
  after a branch delete commits, which `deleteBranch` raises once its
  batch lands (`lib/actions/stories/delete-branch.ts:94-107`), since that
  delete goes through a table list and no probe function.
- **The writer raises it** in `writeProbeCapture`, after the batch and
  outside its `try` (`lib/probe/writer.ts:42-76`): inside, a listener's
  throw would turn a saved capture into a failed write and leave the deep
  request standing. A gated turn writes nothing and raises nothing.
- **The count of failed writes in a row** is module state in `lib/probe`,
  per story, as
  [State placement](../../../../code-conventions.md#state-placement) has
  an infrastructure module keep its own. A failed write adds one, a saved
  one drops the story's count, and both happen before the signal, so a
  listener reads the new number. A gated turn and `capture_skipped` are
  neither. `deleteStory` drops it beside the story's other records
  (`lib/actions/stories/delete-story.ts:111-114`). The hub's wipe doesn't
  touch it. A screen reads it with `useSyncExternalStore` over the signal;
  `lib/probe` gains no React import.
- **The story's id reaches the writer.** `CaptureWriteInput` gains
  `storyId`, and `captureProbe` passes `open.storyId`
  (`per-turn-retrieval.ts:109-138`; the phase holds it at `:163`). Nothing
  else in the phase changes.
- **The failed-write log line names its run and its cause.**
  `memory.probe_capture_write_failed` passes `{ actionId }`, so it shows
  in the run's Logs, and adds the thrown error's `cause` when it has one:
  "could not be encoded" is the same text for a payload that can't be
  serialized and one too large to compress. Both are triage entries, and
  this PR closes them.

### Delete and clear

Two actions, `deleteProbeCapture` and `clearProbeCaptures`, in a new
`lib/actions/stories/probe-captures.ts` and exported from `lib/actions`,
over the shipped ops (`deleteCaptureOp`, `clearCapturesForStoryOp`): one
capture by branch and id, and every capture of a story. Each runs its
op, then raises the signal. Neither takes the edit gate, since captures
aren't story state and canon has nothing here wait for a turn. A failure
rejects to the caller, which toasts it and logs it: unlike the writer's,
it is the user's own press.

### The slot, opening, and R8's close (C9)

- **The slot** is C9's `ProbeSlot`, in
  `lib/stores/ui/diagnostics-hub-slots.ts` with its defaults (`all`,
  `newest`, `open: null`, and a view on `selected`, `all`, nothing
  expanded). `HubSlots` and `HUB_INITIAL_STATE` take it, and its types go
  through the stores barrel. `reset()` restores the whole initial state,
  so the master switch wipes it with no further code. Whatever a card's
  confirm or a pending press holds is component state.
- **One opener**, `withCaptureOpen`, a slot updater beside `nudgeCallLog`
  and `nudgeLogs` in the same file: it sets `open` to a `capture` with its
  branch, id and entry number, and puts `view` back to its default. The
  list calls it with the summary's `entry_number`, and
  [7b.9's arrival](./09-probe-ways-in.md#the-fourth-arrival-c2-c9) will
  with the position of the capture's `target_entry_id`. The number is
  required: the one card without one, a damaged summary's, doesn't open.
- **Two ways back to the list** beside it (C9), both leaving the filter
  and the sort alone:
  - `withCaptureClosed` takes a capture's id and returns the slot it was
    given unless `open` still names that capture, so a late answer never
    closes a newer one. The opened capture's own three closes use it;
  - `withListShown` clears `open` whatever its kind, and asks for no id. A
    press that means "the list" uses it: `Open probe →` and the step back
    here, and 7b.9's `Show all captures`. By id, `Open probe →` would
    leave 7b.9's `No capture for this turn` standing.

  A pick uses neither: the store does that.

- **The store clears `open`** in its own subscription
  (`lib/stores/ui/diagnostics-hub.ts:104-107`), when `open` is set and
  the new selection is neither `resolving` nor ready on `open.branchId`.
  Not in the selection's writes: an inspector arrival moves the selection
  from another file (`diagnostics-hub-arrival.ts:46-50`). It compares with
  `open.branchId`, never with the selection before, and `resolving` clears
  nothing, since a param the held story doesn't know restores the earlier
  pick when it finds nothing. One naming a branch the ready story still
  lists, deleted since, never goes through `resolving`: the selection
  moves onto it first and then back
  (`lib/stores/ui/diagnostics-hub-selection.ts:209-213`, `:178-183`), so
  `open` clears and the branch comes back on its list.
- **`isPushed`** is true while `open` is set, whatever its kind, and the
  selection is ready on `open.branchId`. 7b.9's
  [`missing` variant](./09-probe-ways-in.md#no-capture-for-this-turn) is
  pushed the same way with no edit here. The comments at
  `components/diagnostics/tabs.ts:30` and `:46-47` change with it.
- **The filter and the sort outlive a pick.** Only the open capture closes
  when the story or branch changes.

### The registry entry, the badge and Back (C2, C9)

- **The entry** replaces `placeholderEntry('probe', true)`
  (`components/diagnostics/tabs.ts:49`): `storyAnchored: true`, `ProbeTab`,
  `ProbeBadge`, and a `back` in a module of its own, as `turnsBack` is.
  `probe` is the last placeholder, so `placeholder-tab.tsx`, the
  `placeholder` locale group and their cases in `tabs.test.ts` go. The
  `probe` locale group replaces `placeholder` where it stands
  (`locales/en/diagnostics.json:9-11`), so a second slice adding one meets
  a conflict. If 7b.8 landed first, its `probe` group sits directly after
  `placeholder`: this slice adds its keys to that group and removes
  `placeholder`.
- **`DEFAULT_HUB_TAB` becomes `probe`.** With no stored tab the hub opens
  on it.
- **`back`:** `stepBack` is `withListShown`. The subtitle reads `entry #<n>`
  from the slot's `entryNumber`, through `formatEntryRef`, whatever the
  capture's own read says: an evicted, damaged or still-opening capture
  keeps its number. Its text takes one line, `shrink`, `!leading-[20px]`
  and `LABEL_SLACK`, as `TurnsSubtitle` does
  (`inspector/turns-back.tsx:53-61`).
- **`ProbeBadge`** shows the selected branch's captures from the totals
  read, always neutral, whatever the filter hides: a failed capture never
  tones it. Like the delta log's it shows a zero, renders nothing without
  a ready selection or before a read lands, and calls no hook that needs a
  navigation context.
- **What turns red and is updated here:** the four files that mock every
  registry module (`tabs.test.ts`, `hub-tab-strip.test.tsx`,
  `hub-route.test.tsx`, `hub-view.native.test.tsx`) gain the body, badge
  and `back` mocks; the default's move breaks two cases in
  `tabs.test.ts`, the hardware-back case in `hub-route.test.tsx`, the
  plays in `hub-view.stories.tsx` that open on the default tab
  (`DesktopStripOpensOnTurns` first), two in `hub-tab-strip.stories.tsx`
  (`DesktopStrip`, `TabletSelect`), whose entries are stubs and whose
  selected tab is still the default, and the plays in
  `inspector/turns-tab.stories.tsx`, which mounts `HUB_TABS` and never
  opens its tab.

### Reading and refreshing

- **A module port**, `probeReads` with its stand-in, shaped like
  `deltaLogReads` (`components/diagnostics/delta-log/reads.ts:53-83`): the
  list, the totals, one capture, the row check. The badge mounts in a
  portal with no context to carry them. A read the stand-in lacks rejects,
  and `resetHub` (`components/diagnostics/stories/tab-plays.tsx`) resets
  it. 7b.9 adds
  [its two](./09-probe-ways-in.md#from-an-entry-to-its-capture) beside
  these, here and in `read.ts`.
- **One refresh hook over the signal,** for the list, the badge and Story
  Settings. Resting is an option: with it, the hub's two readers hear
  nothing while another screen covers the hub and read again on the hub
  store's `focusTick`, as the delta log's reads do. Story Settings' reader
  leaves it off and keeps listening while covered, since nothing bumps a
  tick when it shows again. The opened capture never subscribes to the
  signal.
- **Queries** follow the hub's shipped ones: `staleTime: 0`, a refresh
  cancels a read in flight before it reads again, a failure is logged once
  in the shared fetch, and a superseded read stays quiet
  (`delta-log/use-delta-log-count.ts:11-45`). The new log kinds join the
  emission inventory.
- **A read that fails is no empty state and no damage.** A failed refresh
  keeps what is on screen. With no rows to keep, the list shows a failed
  state with `Retry`, as the delta log does
  (`components/diagnostics/delta-log/delta-log-tab.tsx:156-159`). An empty
  list whose totals failed shows it too, since only the totals say which
  empty state is true; over rows, totals that never landed cost the status
  line its counts and nothing else. `Retry` reads again whatever failed.
  An opened capture whose own read failed says so under its header, with
  `Retry`, and closes nothing.
- **No log line from an effect that depends on the diagnostics store**: the
  store's guard swallows React's update-depth error, so a loop never
  stops.

### `Not in the story now` (C9)

- **The rule.** A capture's reply stands while some branch of its story
  holds an `ai_reply` whose create carries the capture's `action_id`. One
  `turnBoundaries` read for each branch of the ready selection, through
  `deltaLogReads`, gives the set of standing action ids. A user action's
  create never counts: it carries the first take's id and outlives a
  regenerate.
- **An unknown is never "gone".** Until every branch's read has landed, or
  while one has failed with none before it, no capture is tagged.
- **A live run's capture carries no tag,** by `generationStore`'s runs, and
  that holds until a read begun after the run ended has landed. Each read
  keeps when it was issued, as `BoundariesRead.issuedAt` does
  (`inspector/use-turn-boundaries.ts:12-17`); the run's end is its turn
  capture's `endedAt`. A list mounted again within 30 s shows cached reads
  first, and the same comparison covers those.
- **The tag refetches on `useDeltaLogRefresh` and on the pipeline bus's
  `run_complete`** (`lib/pipeline/types.ts:95-105`). In a failed turn the
  log is rewritten inside the reversal and the run leaves the store after
  it (`lib/pipeline/runtime/orchestrator.ts:543-570`), so with the hook
  alone its capture stays untagged until some unrelated write. That second
  trigger takes the hook's settle, so its read is issued after the run's
  end and not in the same millisecond, and it rests and catches up with
  the hook.
- **One pure function** takes the capture's action id, the live runs, the
  end times and the reads, and answers tagged or not, for the card and the
  header alike.

### The parts shared with 7b.8 (C9)

If [7b.8 built them](./08-probe-inspect.md#the-parts-shared-with-7b7-c9)
they exist, and this slice uses them under its names. If not, this slice
builds them, in `components/diagnostics/probe/`:

- **`stageLabel`**, an exhaustive map from `CaptureFailureStage` to the ten
  labels under
  [Capture cards](../../../../ui/screens/memory-probe/memory-probe.md#capture-cards),
  with its strings in `probe.stages`;
- **the five type names** in `probe.types`;
- **one notice** with a `warning` and a `danger` tone, over the repo's 12%
  tint of the fill (`components/ui/banner.tsx:29`), its text in the
  primary colour, on the base or the raised surface and never the sunken
  one (R12). It has no button, and its text is children, not a string:
  the failed-write line below holds a link. If 7b.8 built one that takes a
  string, this slice widens it;
- **one light payload fixture** that loads in a browser and reads
  `CAPTURE_VERSION`, for the opened capture's stories.
  `lib/probe/__tests__` can't serve: it opens `node:sqlite`.

### The capture list

The tab's landing view, over the picked branch. A story keeps at most 100
captures, which is under the virtualization threshold, so the cards are a
plain scroller, `keyboardShouldPersistTaps` set.

- **The status line** has canon's forms. The switch is the story's row in
  `storiesStore`, which the hub loads and Story Settings' save refreshes;
  the hub shows any story, not only the open one. `100` is `CAPTURE_CAP`,
  the size is `byteSizeLabel`'s, and the counts come from the totals:
  - on: `Probe on · 47 of 100 captures · 12 on this branch · 4.6 MB`, at
    the cap with `each new capture replaces the oldest` after it, and with
    none `Probe on · 0 of 100 captures`;
  - off: `Probe off for this story · 47 captures kept`, then the branch's
    count, the size and a link to Story Settings · Memory; with none, the
    first part and the link. A story whose settings are missing or don't
    parse reads as off.

  Until the totals land it shows the switch's half alone, and the list a
  neutral loading line of its own: the hub's covers only the selection.

- **The links to Story Settings,** there and in the empty state, use
  `useSurfaceNavigate` (`hooks/use-surface-navigate.ts:51-78`) with
  `storySettingsTabHref(storyId, 'memory')`: back to that story's Story
  Settings when it is beneath the hub, a push otherwise. A plain push
  would put a second one, with a save session of its own, over the first.
  In one rare stack that return pops another story's running reader
  without asking. The links ship as they are, and this PR files the
  [triage entry](#canon-comments-and-records-this-pr-edits): the fix
  belongs in the shared hook, through which Embedding models' rows do the
  same today.
- **The filter row:** the chips `All`, `Failed` and `Deep`, one at a time,
  as the story list's are; a `Sort` select with newest, tokens used,
  skipped for budget and size; and `Clear all captures`. On tablet and
  desktop the chips lead from the left: with no search, `Toolbar`'s wide
  form keeps an empty growing slot that would push them right
  (`components/compounds/toolbar.tsx:213-216`), so it drops that slot
  when it has none. On phone the row stacks as canon has it, the branch
  picker and the sort first, the chips and the clear button second, which
  is not `Toolbar`'s narrow order. `HubBranchPicker` takes `size="xs"` and
  a set width there, as in the delta log
  (`delta-log-toolbar.tsx:97-102`): unbounded it collapses on native.
- **Sorting** is stable and falls back to newest first. A row with no
  summary has no tokens and no skipped count (criterion 13 has where it
  goes).
- **The failed-write line** is the warning notice, above the list and
  above every empty state: "The last 3 captures couldn't be saved. The
  Logs tab has the errors", with a form for one. `Logs` in it is a link
  that opens that tab.
- **`Clear all captures`** opens `DeleteConfirmDialog` titled
  `Delete all captures for this story?`, with the count and the size, that
  it covers every branch, and, while the switch is on, that the probe
  stays on. One component serves this row and Story Settings.

### The cards

- **Default:** the pointer line (chapter, entry, time, mode, size), the
  action's first words in quotes, the rows seated per type in
  canon's order with plural keys, and the budget line, with the rows
  skipped only when there are some. An empty excerpt draws no line. The
  whole card is one button that opens the capture, and its accessible name
  says the entry, the time, the mode, and the tag or the failure when it
  has one, so neither is colour or place alone.
- **Formats follow the app.** The time is `formatClock`'s `HH:MM:SS`, the
  size `byteSizeLabel`'s, token counts are grouped.
- **`Not in the story now`** is a tag beside the pointer line.
- **Deep:** the mode reads `deep` in the info tone.
- **Failed:** a danger left edge and one line in danger text, reason, stage
  and detail as canon words them, in place of the counts and the budget.
  The card takes no tint: computed over the ten themes, danger text reads
  at least 4.9:1 on the base and the raised surface as they are, and under
  4.5 on the danger tint in the default light one (R12). The reason is
  the row's column and the stage and detail its summary's. The run beside
  it may read another reason on purpose: a dimension probe the 300 s bound
  cut off fails the run as `init` and is captured as `call`. A story pins
  that card, so nobody "fixes" it.
- **Unreadable:** canon's sentence for an older version, or for damage when
  the summary itself is damaged, with what the columns still say (time,
  mode, size). `Delete` is its only action and the card doesn't open. A
  damaged payload under a sound summary shows only once the capture is
  opened, as canon has it.
- **One capture's delete** opens `DeleteConfirmDialog` titled
  `Delete this capture?`, naming the entry when the row has a number and
  saying the turn isn't touched.

### Empty states

Four, in this order of precedence:

1. the story has no capture and its switch is on: "No captures yet. The
   next turn in this story writes one."
2. the story has none and its switch is off: canon's sentence, with
   `Story Settings · Memory` a link;
3. the branch has none: "No captures on this branch. A fork starts with
   none; the branch it came from keeps its own.";
4. the filter hides every row: the pattern's `No results` line, with no
   button.

The filter row shows in the last two and not in the first two. The status
line shows in all four. The first three wait until the totals land, which
alone tell them apart.

### An opened capture (C9)

- **It replaces the list** at every tier, for the capture the slot names,
  whatever opened it.
- **Reading it.** The capture's version is checked from its summary before
  any unpack: another one shows the older-version state and decodes
  nothing. No card opens one, so only 7b.9's arrival reaches it. A summary
  that doesn't parse settles nothing here, and the payload decides (C9).
  `decodeCapture` does the rest, and whatever it throws, or a row with no
  payload, shows the damaged state and is logged once for that open, with
  the cause. A read that finds no row is neither: it closes to the list.
  Nor is a read that itself fails, which offers `Retry`
  ([Reading and refreshing](#reading-and-refreshing)). The two states are
  values of the read, not its errors, and the result opts out of
  TanStack's structural sharing, which would walk a deep payload.
- **It stays while it is on screen.** The decoded capture is kept through
  an eviction, and never asks on the change signal: a write and its
  eviction are one batch, so that would close the capture being read.
- **Three things close it to the list,** all through `withCaptureClosed`:
  - _R16's check._ It asks whether its row still exists when its body
    mounts and on each `focusTick`, by the row check alone, never from the
    query cache. That covers a hub tab switch after an eviction, captures
    cleared from a Story Settings above the hub, and a hub reopened later.
    A check that fails closes nothing;
  - _its own read finding no row,_ which can answer before the check does;
  - _its header's `Delete`,_ once the delete commits. A confirm is no
    focus change and the body doesn't hear the signal, so nothing else
    would close it. A delete that fails leaves it open.

  The first two close from an effect, only while the hub's route is
  focused.

- **The header,** from the slot's entry number and the row's columns and
  summary, so it stands before the unpack ends and in both unreadable
  states. A capture is readable or not by its payload alone (C9): one
  whose summary is damaged and whose payload is sound, which only
  [7b.9's arrival](./09-probe-ways-in.md#the-fourth-arrival-c2-c9)
  reaches, opens whole, and the header takes from the decoded payload
  what the summary would have given. What neither can give is left out:
  - the pointer line with the branch's name and the date, the entry as a
    link or text, the mode, the size and the run's chip. The date is the
    app's own form, `common:relativeTime.date` or `dateWithYear`
    (`lib/i18n/relative-time.ts:17-20`), so it needs no new formatter;
  - the action's first words under it;
  - `Not in the story now`, by the card's rule;
  - an action row holding `Delete` alone, with the card's confirm. 7b.9
    adds [`Export`](./09-probe-ways-in.md#export) before it and 7b.10
    [`Simulate`](./10-probe-simulate.md#the-header) first, with
    [the settings line](./10-probe-simulate.md#the-settings-line) above
    the row.
- **The entry link** is `useEntryLink`'s, drawn by a shared control lifted
  from the delta log's private `EntryRef`
  (`delta-log/delta-log-hub-row.tsx:56-84`), which moves to it. The hook
  tests the reader and the open branch, never the entry, so the header
  passes no press unless the capture's branch still holds its
  `target_entry_id`, read from the same `turnBoundaries` rows as the tag.
  Until they land it is text. The tag can't stand in: after a regenerate
  the capture is tagged and its user action still stands.
- **The run's chip** is `ActionIdChip`, sending
  `arrive({ tab: 'turns', actionId }, db)`. A run that left the buffer
  lands on the inspector's aged-out state, as canon has it here. The run
  is on the capture's own branch, so the selection doesn't move and the
  capture is still open on return.
- **Its layout leaves the sections a box of bounded height:** the header
  takes its own height and stays, the rest of the pane fills under it, and
  neither the pane nor the box scrolls. The sections scroll inside
  themselves, so nothing above them scrolls with them.
- **Until the sections are mounted** an opened capture is its header alone,
  with no placeholder copy.

### The mount, if 7b.8 has landed (C9)

[`CaptureSections`](./08-probe-inspect.md#the-strip-and-capturesections)
renders under the header for a capture that decoded, fed `capture`, the
slot's `view` and an `onViewChange` that writes it. Its table is
virtualized, so it goes in the box above, which has a bounded height and
is no scroller, keyed on the capture's branch and id: a later arrival can
put another capture under a mounted body. An optional fourth prop is
7b.10's and not passed here.

The mount deletes the sections' copy of the three view types, imports the
store's, and moves the opened capture's stories onto 7b.8's payload
fixtures. It adds an E2E step from a card to a seated row in `Selected`.
If 7b.8 merges while any PR of this slice is still open, that PR goes back
for the mount and the step before it merges, whatever its review said.
7b.8's doc has [its side](./08-probe-inspect.md#the-mount-c9).

### Story Settings · Memory · Probe

A new `components/story-settings/probe-section.tsx`, rendered by the
route's Memory branch (`app/story-settings/[storyId].tsx:299-315`) after
`MemoryKnobsPanel`, as its sibling. No knobs file changes.

- **The switch saves with the tab** as a section of its own:
  `useStorySettingsSection` with a new id, `tab: 'memory'`,
  `getPatch` returning `probe_mode_active` alone, and a `reset` that
  re-derives the draft from the stored settings. An id sorting after
  `memory-knobs` lists it last in the save bar. It is no key of
  `MemoryKnobsDraft`: Milestone 7c's Story Defaults mirrors that draft,
  and the probe has no default. Its hint is canon's help text, storage
  cost included, and it disables with the tab's other fields while a run
  holds the edit gate.
- **It reads the effective gate,** `useDiagnosticsGate().effectiveEnabled`,
  never the stored switch. While the gate is off the switch is disabled
  and keeps the story's own value, and canon's hint stands under it with
  `App Settings · Diagnostics` a link. `SwitchRow`'s `hint` and
  `disabledReason` are strings inside one press target, so the hint is a
  line of its own under the row.
- **The stats:** count, size, and the oldest and newest capture's pointer,
  from the totals read, across the story's branches; `No captures` with
  none. They follow the signal while another screen covers Story Settings,
  and read only while the Memory tab is shown, by the route's
  `activeTab === 'memory'`: every tab's panel stays mounted.
- **`Open probe →`** opens the hub's probe tab on this story and on the
  list. It opens the tab, shows the list with `withListShown` and then
  follows `/diagnostics?story=<id>` through `useAboveStoryNavigate`, all in
  one press. The param alone isn't enough: it moves only the selection, the
  hub reopens on its last tab, and for a story already selected it touches
  no slot, so the hub keeps whatever it had open. Absent while the gate is
  off.
- **`Clear all captures`** opens the shared confirm. It stays live while
  the gate is off and during a run, so it never takes the panel's
  `disabled`; it is disabled with no capture to clear.
- **The failed-write line,** as in the tab, with `Logs` plain text.
- **A link that leaves the screen asks first on a dirty tab.** The hub's
  link and the hint's run inside the session's `requestLeave`, the hub
  store's writes included, so `Cancel` changes nothing. The stats and
  `Clear all captures` never touch the session. The hint's goes through
  `useAboveStoryNavigate` with `settingsTabHref('diagnostics')`.

### Exports for 7b.9 and 7b.10

C9's "Names" pins all but the last row, and the later slices use them. One
that needs a name changed raises it instead of adding a second.

| Name                                                    | Where                                                          |
| ------------------------------------------------------- | -------------------------------------------------------------- |
| `withCaptureOpen`, `withCaptureClosed`, `withListShown` | `lib/stores/ui/diagnostics-hub-slots.ts`                       |
| `onCapturesChanged`, `capturesChanged`                  | `lib/probe`                                                    |
| `failedCaptureWrites(storyId)`                          | `lib/probe`                                                    |
| `createActionId` on `TurnBoundary`                      | `lib/history`                                                  |
| `probeReads`, `__setProbeReads`                         | `components/diagnostics/probe/reads.ts`                        |
| `useCaptureChanges`, with its resting option            | `components/diagnostics/probe/use-capture-changes.ts`          |
| the header's action row                                 | `components/diagnostics/probe/capture-header.tsx`              |
| the shared entry link                                   | `components/diagnostics/entry-ref.tsx`                         |
| `deleteProbeCapture`, `clearProbeCaptures`              | `lib/actions/stories/probe-captures.ts`, through `lib/actions` |

The slot's types go by C9's own names, through `lib/stores`. Milestone
7c's criteria name three more: `components/story-settings/probe-section.tsx`,
`probe-section.test.tsx` beside it, and
`e2e/tests/diagnostics-probe.spec.ts`. The other files named in this doc
are the plan's to change.

### Fixtures and locators

List-row fixtures for every card state and a `createProbeStoryReads` over
them, whose rows a play can add, delete and fail; both load in a browser
and read `CAPTURE_VERSION`. `e2e/locators/diagnostics.ts` gains the cards,
the header and the confirms, and `e2e/locators/story-settings.ts` the
section's controls, by role and i18n key where a role reaches them.

### Locale strings

- `diagnostics` namespace, under `probe`: `list` and `capture` are this
  slice's, and 7b.9 puts the export's strings in `capture`; `stages` and
  `types` are shared. `sections` is 7b.8's, `noCapture` 7b.9's, `simulate`
  7b.10's.
- `storySettings:memory.probe` for the section. The switch's label is the
  name App Settings' copy uses for it
  (`settings:diagnostics.probeBody`).
- Labels resolve at render: a `t()` at module scope fails a unit test.

### Canon, comments and records this PR edits

- `memory-probe.md`:
  - Surfaces, R8: an open capture closes, and the list shows, when the
    selected story or branch changes;
  - A capture deleted while it is open, R16: it stays readable while it
    stays on screen, read again with no row the tab returns to the list,
    and so does its own `Delete`;
  - Header strip: a bullet for the action's first words;
  - the two capture headers' drawings, and the list's: run ids are the six
    characters after `act_`, times `HH:MM:SS`, the date the app's form;
  - Capture cards and Empty states: that a damaged summary shows as damage
    on the card, where an unreadable card falls under the filters and
    sorts, the failed-write line's form for one and that it shows over an
    empty list too;
  - From Story Settings: `Open probe` lands on the list.
- `memory-probe.html`: the same formats, and the failed-write line in the
  empty states.
- `diagnostics.md` → Story selector: the probe closes its open capture on
  a switch and keeps its filter and sort.
- `story-settings.md` → Probe: the hint's link and `Open probe` ask first
  on a dirty tab; `story-settings.html`: the gate-off state and the
  failed-write line.
- `toolbar.md` → Mechanism, if `Toolbar` drops its empty search slot: the
  wide form without a search.
- `observability.md` → Subsystem emission inventory: this slice's kinds,
  and `probe_capture_write_failed` with its new fields.
- `component-inventory.md`: rows for the probe tab's components, the
  Probe section and the shared entry link.
- Stale comments: `lib/probe/summary.ts:7` and
  `lib/db/system/system.table.ts:29` ("No capture list yet"),
  `lib/probe/writer.test.ts:238` (the failure banner "counts" the message),
  `components/diagnostics/tabs.ts:30` and `:46-47`.
- `docs/implementation/triage.md`:
  - closed: the entry on the failed write's missing run id, and under
    "Small gaps beside the probe and the retrieval pass" the bullet on the
    encode fault's cause, whose last sentence is about the dev route 7b.9
    deletes;
  - cut to what is left: that entry's "Two comments are wrong", to
    `CaptureKeywordInjection`'s (`lib/db/probe-capture-types.ts:88-91`),
    which 7b.8's PR corrects. If 7b.8 has landed, the bullet closes. And
    the run-id drawing's entry loses its memory-probe half;
  - kept: "A story deleted under the inspector's pushed detail", which this
    slice closes for the probe alone;
  - filed: one entry for a link to a story's Story Settings that pops
    another story's running reader unasked, covering this tab's links and
    Embedding models' rows in App Settings
    (`components/compounds/embedding-models-panel.tsx:297-300`).
    `useSurfaceNavigate` pops every screen above its match without asking
    whose they are, and the leave guard holds only a focused screen
    (`hooks/use-story-leave-guard.ts`). It takes story S's Story Settings
    holding unsaved work, story T's reader running above it, and S picked
    in the hub. That is rare: opening T drops S's screens unless one holds
    unsaved work (`hooks/use-replace-story-stack.ts`), and leaving a dirty
    screen asks first, so it needs a save that landed over a store that
    couldn't be re-read (`components/settings/save-session-core.tsx`).
    7b.9's R7 doesn't change it. Settled by a fix in the shared hook.

## Scope: out

- The seven sections, `CaptureSections`,
  [the failed capture's notice](./08-probe-inspect.md#the-failed-captures-notice),
  [the shape guard](./08-probe-inspect.md#the-shape-guard-proves-what-the-sections-read)
  and [the unpack's decoder, the vectors' encoding and any
  `CAPTURE_VERSION` bump](./08-probe-inspect.md#first-tasks-the-format-c5):
  Slice 7b.8.
- [The reader's probe action](./09-probe-ways-in.md#the-readers-probe-action),
  its arrival with the two reads that find a capture from an entry, and
  [`No capture for this turn`](./09-probe-ways-in.md#no-capture-for-this-turn),
  the slot's `missing` variant and a pushed state;
  [the `Deep` checkbox](./09-probe-ways-in.md#the-deep-checkbox-r13) and
  its request; [`Export`](./09-probe-ways-in.md#export);
  [App Settings' activation link](./09-probe-ways-in.md#the-activation-link-r14);
  and [removing `app/dev/probe-captures.tsx`](./09-probe-ways-in.md#the-dev-route-goes-c8)
  with the barrel exports only it uses: Slice 7b.9. The route keeps
  working until then. For a user action no reply answers yet, while a run
  is live on its branch, that `missing` state says the capture isn't
  written yet (R18). It then looks again through this slice's
  `onCapturesChanged` and opens the capture once it is written.
- `Simulate`, [its step in the slot](./10-probe-simulate.md#the-simulate-step-in-the-slot-c9)
  and [the settings line](./10-probe-simulate.md#the-settings-line):
  Slice 7b.10.
- **Two gaps 7b.9 closes, shipped as they are.** With a capture open the
  mouse's Back leaves the hub instead of returning to the list
  ([R6](./09-probe-ways-in.md#the-mouses-back-r6)); the hub, opened again,
  shows the capture still open. And with story T running, a tab link that
  pushes T's Story Settings above another story's makes its Back ask
  `Cancel & leave` for nothing
  ([R7](./09-probe-ways-in.md#the-leave-guard-r7)). Neither gets a
  workaround here.
- The per-turn inspector's untrue aged-out state for a run still resident:
  [triage](../../../triage.md).
- Re-capture, a cross-capture view and import: dropped or out of v1 by
  canon.

## Acceptance criteria

Unit tests run with `pnpm vitest run --project unit <file>`, stories with
`pnpm vitest run --project storybook <file>`. Files with no folder are
under `components/diagnostics/probe/`.

**The reads.**

1. `pnpm bench:standing` (`bench/standing-replies-cost.test.ts`) prints
   every median, p90 and plan. The numbers and the index decision are in
   Implementation notes (review check). With no index,
   `git diff --stat main -- lib/db/migrations` prints nothing.
2. `lib/history/turn-boundaries.test.ts`: each entry comes with its
   create's action id, the opening with null; on a fork, a copied entry
   carries the parent's id; the plan case still shows `deltas_chain_idx`,
   one search per entry and no sort. The inspector's tests and stories
   pass with only the new field added to their rows.
3. `lib/probe/read.test.ts`, on the test database:
   - the branch's list holds that branch's rows alone, newest first, with
     its size, and the text of its query names `payload` only inside
     `length(…)`;
   - among good rows, one whose `summary` isn't JSON, one with a missing
     field and one with another `capture_version` come back as damaged,
     damaged and older version, and the good rows are unchanged. The
     older-version row also lacks a field the current schema requires;
   - the totals give rows and bytes per branch of the story alone, and the
     oldest and newest pointers, a damaged one left out;
   - one capture's row decodes through `decodeCapture`; the row check is
     true for it and false for an id on another branch.

**The writer, the signal and the count.**

4. `lib/probe/writer.test.ts`: the signal fires once after a saved write
   and once after a failed one, and not for a gated one; a listener that
   throws leaves the write `written`, logs, and doesn't stop the next
   listener; a listener reading the store finds the new row.
5. Same file: two failures make the story's count 2 when the signal fires,
   a saved write drops it, another story's count is untouched, and a gated
   turn changes neither. The failed line carries the run's action id, and
   the cause of an encode fault.
   `per-turn-retrieval.test.ts`: a pass whose write fails counts for the
   open story.
6. `lib/actions/stories/probe-captures.test.ts`: `deleteProbeCapture` and
   `clearProbeCaptures` each delete their own rows only, raise the signal
   after the commit, run while a run holds the edit gate, and reject with
   the signal silent when the transaction fails.
   `lib/actions/stories/delete-branch.test.ts`: a landed delete raises the
   signal and a refused one doesn't. `delete-story.test.ts`: the story's
   count is gone.

**The slot and R8.**

7. `lib/stores/ui/diagnostics-hub.test.ts`: the slot starts at C9's
   defaults and `reset()` returns it there; `withCaptureOpen` sets `open`,
   its entry number included, and restores the default view;
   `withCaptureClosed` clears `open` when it names the capture and returns
   the same slot when it names another; `withListShown` clears it whatever
   it holds. The last two leave the filter and the sort.
8. Same file, with a capture open on `main`: a pick of another branch, a
   pick of another story, a `branch` param, a story deleted (the refresh
   settles on `none`) and an inspector arrival to a run on another branch
   of the same story each clear `open`; picking `main` again shows no
   capture. A param the held story doesn't know, naming a branch in no
   story, a refresh that keeps the branch, and a pick of another story and
   back that settles on the capture's branch before the first read lands
   all keep it. A param naming a branch the story still lists, deleted
   since, is the other kind: it ends back on `main` with `open` cleared.
   The filter and the sort survive every case.
9. `probe-back.test.tsx`: `isPushed` is false while the selection is
   `none`, `resolving` or on another branch, with `open` still set;
   `stepBack` shows the list; the subtitle reads the slot's `entry #46`
   while the capture's read is pending, and when it found damage.

**The tab.**

10. `components/diagnostics/tabs.test.ts`: `DEFAULT_HUB_TAB` is `probe`;
    the entry mounts `ProbeTab`, `ProbeBadge` and its step back;
    `grep -rn "placeholderEntry" components` prints nothing. The four
    registry test files, `hub-view.stories.tsx`,
    `hub-tab-strip.stories.tsx` and `inspector/turns-tab.stories.tsx` pass.
11. `use-capture-changes.test.tsx`: resting, a signal while the route is
    covered calls nothing and the next `focusTick` calls once; not resting,
    the same signal calls at once; unmounting unsubscribes; with no
    navigation context it works.
12. `standing.test.ts`: a reply on any branch stands; a create that is the
    user action's doesn't count; a regenerate's first take is tagged and
    its second isn't; with one branch unread nothing is tagged; a live run
    isn't tagged; a run that ended after the read was issued isn't, and is
    once a later read lacks its reply. `use-standing-replies.test.tsx`:
    `run_complete` with no delta after it starts a read.
13. `capture-list-model.test.ts`: the filters and the four sorts, ties
    falling to newest first. An unreadable row shows under `All` always,
    under `Failed` only when its `failure_reason` is set, and under `Deep`
    only when its `capture_mode` is `deep`; newest and size sort it by its
    columns, tokens used and skipped put it last.
14. `capture-card.stories.tsx`: every state above, with the plural forms
    at one and two; a capture of today reads `14:22:07` and one of an
    older day `22 Dec 14:22:07`; a `call` capture of the bound's timeout at
    `resolve` reads `Failed (embedder call · embedder config): …`; an
    unreadable card, of an older version or with a damaged summary, has one
    control, `Delete`, and a press elsewhere on it opens nothing. A unit
    test over every theme (`themes` and `contrastRatio`, `lib/themes`)
    holds the failed line's danger text on the card's surface, and primary
    text on the notice's two tints if this slice builds it, at 4.5:1 or
    more.
15. `probe-tab.stories.tsx` at desktop, tablet and phone width: each form
    of the status line; the four empty states with and without the filter
    row, as Scope: in has them; the failed-write line over the list and
    over an empty one, its `Logs` opening that tab; the stacked phone row
    with the branch picker, which moves the selection on an empty branch;
    the clear confirm naming the count and size.
16. Same file: a capture written while the tab shows adds its card, and
    the badge's count, with no press; under a covering screen nothing is
    read, and both catch up as the hub shows.
17. `use-surface-navigate`'s rule on the tab's links, in
    `status-line.test.tsx` over a fake stack: with that story's Story
    Settings beneath the hub the press returns to it with `tab=memory`;
    with another story's, or none, it pushes.
18. Failed reads, in `probe-tab.stories.tsx` and
    `opened-capture.stories.tsx` over the stand-in, one at a time: the
    list's first read, the totals' first read over an empty branch, and the
    opened capture's. Each shows its failed state with `Retry`, no empty
    state and no damaged state, and `Retry` reads again and shows what
    lands. A failed refresh of the list keeps the cards on screen, and
    totals that never landed over cards leave the status line its switch
    half.

**An opened capture.**

19. `opened-capture.stories.tsx`: the header's fields and formats, its
    time `22 Dec 14:22:07`, with the year when it isn't this one's; the
    entry as a link with a reader of the capture's branch beneath and its
    story open, and as text without one, on another open branch, and when
    the branch no longer holds the entry; a tagged capture whose user
    action still stands keeps its link; both unreadable states, each with
    `Delete`; a damaged summary over a sound payload, whose header has its
    entry, its size, and the chapter and first words the payload gives
    (C9); phone hides the hub's tab picker and story row, tablet and
    desktop keep them.
20. `use-opened-capture.test.tsx`: an older version decodes nothing; a
    corrupt blob, a payload the shape guard refuses and a null payload are
    damaged; a summary that isn't JSON over a sound payload opens, with no
    damaged state, and over a corrupt one is damaged; the cause is logged
    once per open. A read that finds no row closes to the list, is never
    damaged and logs nothing.
21. Same file, R16: the change signal with the row gone keeps the capture;
    a mount and a `focusTick` with the row gone close it, also within 30 s
    of the body's last mount; a covered hub closes nothing until it is
    focused; an answer that arrives after another capture was opened leaves
    the new one; a check that throws leaves it open.
22. `capture-header.test.tsx`: the chip calls
    `arrive({ tab: 'turns', actionId }, db)`; a confirmed delete closes the
    capture to the list once it commits, with no focus change and no signal
    heard, and not before; one that commits after another capture was
    opened leaves that one; a failed one toasts, logs and leaves it open.

**Story Settings.**

23. `components/story-settings/probe-section.stories.tsx`: off, on, dirty;
    the gate off, with the switch disabled at the story's own value, the
    hint and its link, no `Open probe →`, and `Clear all captures` live;
    the edit gate held, with the switch disabled and the clear button live;
    the stats with none, one and many; the failed-write line.
24. `probe-section.test.tsx`, with the real save session: a toggle marks
    the Memory tab dirty under the switch's name; Save writes
    `probe_mode_active` with a dirty knob in one patch and no key
    collision; Discard restores it; `Clear all captures` leaves the session
    clean.
25. Same file: on a dirty tab `Open probe →` and the hint's link raise the
    prompt and change no hub state; `Cancel` leaves the hub's tab and what
    it had open as they were; Discard opens the hub on `probe`, on the list,
    whatever the slot's `open` held for that story. The press names no
    capture, so 7b.9's `missing` clears by the same call, and 7b.9 tests
    that case.
26. Same file: the stats aren't read while another tab is shown, read as
    the tab shows, and follow a signal that fires while another screen
    covers this one.
27. `grep -rln "probe_mode_active" components/story-settings app` finds the
    section and its test and stories, and no knobs file. The tab reads the
    same key, for its status line and its empty states, so a wider grep
    finds `components/diagnostics/probe/` too.

**End to end.**

28. New `e2e/tests/diagnostics-probe.spec.ts`, diagnostics on, the switch
    never set in the database,
    `pnpm build:web && pnpm electron:compile && pnpm test:e2e -- diagnostics-probe.spec`
    passing with one test run. The file's name keeps outside
    `story-settings-*`, which 7c.1's criterion 23 counts:
    - Story Settings · Memory: the switch turned on and saved, and the
      story's stored `probe_mode_active` true;
    - a Send whose turn waits for an owed classifier pass the mock holds
      (`holdNextStructured('periodic-classifier')`, with the watermark
      parked behind the cadence before launch). The hub opened over it
      shows Memory probe, untouched, with no captures yet; on release the
      turn's card appears with no press, and `probe_captures` holds one row
      carrying the reply's action id;
    - Story Settings' stats read one capture; `Open probe →` lists it; the
      card opens to a header with its entry and first words; `Delete`
      empties the list, and Back shows the stats with none.

**Device.**

29. On the slot emulator, recorded in Implementation notes and never
    blocking the PR: the switch, a turn's card, a light capture opened, and
    hardware Back from it to the list and then out; the stacked filter row
    and the picker's value at 360 dp; no label losing a character at font
    scales 1.0 and 1.3; the header's marks and the cards' names in a UI
    dump. TalkBack, a physical phone and the packaged desktop app wait for
    the manual pass after Milestone 7c closes, listed in the notes as
    pending.

**Mutation checks**, each recorded in the PR (copy the file aside, mutate,
run, restore with `cp`; never `git stash`):

30. Each turns its named test red: `capture_version` read after the parse
    (3); the signal raised before the batch resolves, and apart from it the
    catch around each listener dropped (4); the count changed after the
    signal (5); the clear moved out of the subscription into
    `pickBranch` (8), or clearing on `resolving` (8); `isPushed` ignoring
    the selection (9); the user action's create counted (12); the live-run
    hold ended with the run, or `run_complete` not heard (12); a failed
    list read shown as no captures (18); a missing row, or a summary that
    doesn't parse, read as damage (20); the opened capture listening to the
    signal (21); the closer ignoring the id (21); the header's `Delete` not
    closing (22); the entry link shown without the entry (19); Story
    Settings' reader resting (26); `Open probe →` leaving `open` as it was
    (25).

**Docs and gates.**

31. The canon, wireframe, comment, inventory and triage edits under Scope:
    in are in the PR, each wireframe in the same commit as its prose
    (review check).
32. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs` and `pnpm test:e2e` pass, and `pnpm test:run` passes
    in CI. On a many-core machine its Storybook half aborts
    ([parked](../../../../parked.md#the-storybook-project-aborts-on-many-core-machines)),
    so the local run is the `unit` project whole and the story files in
    chunks.
33. `app/dev/probe-captures.tsx` still lists, opens and deletes captures,
    and `git diff --stat main -- app/dev lib/probe/mode.ts` prints nothing.

**The second to land.**

34. **The mount, with [Slice 7b.8](./08-probe-inspect.md#the-mount-c9).**
    If it has landed, or lands while a PR of this slice is open, an opened
    capture renders `CaptureSections` under the header from the slot's
    `view`, in a box of bounded height that doesn't scroll, keyed on the
    capture's branch and id: a story at desktop and phone width scrolls a
    type table while the header and the strip stay, and opening a second
    capture under the mounted body shows none of the first's rows. The
    sections' copy of `ProbeSectionId`, `ProbeRowFilter` and `ProbeView` is
    gone; `opened-capture.stories.tsx` uses 7b.8's payload fixtures; and
    `diagnostics-probe.spec.ts` goes from the card to a seated row in
    `Selected`. If it hasn't, an opened capture is its header alone and
    7b.8 writes the mount.
35. The shared parts, with 7b.8: if it has landed, `stageLabel`,
    `probe.stages`, `probe.types`, the notice and the light fixture exist
    once, under its names, and this slice's cards use them; its keys in the
    `probe` locale group are kept, this slice's join them, and
    `placeholder` is gone. If it hasn't, this slice builds the parts and
    puts the group where `placeholder` was. Either way
    `locales/en/diagnostics.json` holds one `probe` group.
36. The other shared files, with 7b.8: if it has landed, `lib/probe`'s
    barrel and `summary.ts` keep its export, `read.test.ts` keeps its cases
    beside this slice's, its version and shape guard included,
    `memory-probe.md`, its wireframe and `component-inventory.md` keep its
    passages and rows, and `triage.md`'s "Two comments are wrong" closes. If
    it hasn't, 7b.8 keeps this slice's, and that bullet is left with
    `CaptureKeywordInjection`'s comment alone.
37. **The Story Settings route.** The Memory branch holds the Probe section
    after `MemoryKnobsPanel` in every case.
    - If [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md)
      has landed, tab selection is its hook's, the section's `active` reads
      that hook's `activeTab`, the section is on the `memory` tab under
      `singleDirtyTab`, and the route calls `selectTab` nowhere.
    - If
      [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
      has landed, the Generation branch and the menu's props are as it left
      them.
    - If
      [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
      has landed, `MemoryKnobsPanel` keeps its `recordSlot` and
      `statusSlot`; if
      [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
      has, its `budgetsSummary` and that prop's `active`. The wrapper that
      takes the sibling re-indents both and changes neither.
    - If one hasn't, the Probe section survives its rebase, by the
      criterion its own doc carries.
38. Story Settings' other files: if 7c.1, 7c.2, 7c.3, 7c.8 or 7c.9 has
    landed, its keys in `story-settings.json`, its locators, and its
    passages in `story-settings.md` and `story-settings.html` are
    unchanged, and this slice adds its own beside them and renames none. If
    one hasn't, it adds beside this slice's.
39. `lib/stores/index.ts`: if 7c.2 has landed, its lead picker store stays
    exported and in `resetAllStores`; if it hasn't, 7c.2 keeps the probe
    slot's exports. `per-turn-retrieval.ts`: if 7c.8 has landed, the comment
    it removed stays gone; if it hasn't, 7c.8 keeps `storyId` at the
    writer's call.
40. Append-only files (C7): if 7c.1, 7c.2, 7c.7 or 7c.9 has landed, its
    rows in `component-inventory.md` stay; if 7c.3 or 7c.5 has, its helpers
    in `e2e/harness/seed.ts` and its kinds in `observability.md`'s emission
    inventory stay; if 7c.6 has, so does its wording of `prompt_trimmed`'s
    level there. This slice adds its own entries and renames none. If
    one hasn't, C7's one rule has it do the same.
41. Only if the first task asks for an index: if 7c.5 has landed, its lore
    cap migration stays and this slice's is regenerated on top, and
    `pnpm db:check` and `pnpm db:check:format` pass; if it hasn't, 7c.5
    regenerates on top of this one.

## Tests

- **Unit (vitest, `--project unit`).** `lib/probe`'s reads, writer, signal
  and count on the test database, with corrupted rows written by SQL, never
  built by the code under test. The slot's updaters and the store's clear
  through the real selection calls. The filter and sort model, the tag's
  rule and the opened capture's states as pure functions or hooks over the
  stand-in reads. Every new assertion is mutation-checked: a green run
  alone doesn't show it can fail.
- **Hook and component tests.** The refresh hook's two modes, the standing
  reads, R16's two triggers, the links over a fake stack given through
  `NavigationContext` and `NavigationRouteContext`, and the Probe section
  inside the real save session.
- **Stories (storybook project, play functions).** Every card, status line,
  empty state, failed read, header and section state named above, at the
  widths named, from list-row fixtures that load in a browser and read
  `CAPTURE_VERSION`.
- **Bench.** The first task's, which asserts nothing.
- **E2E (desktop).** Criterion 28: the switch, the owed pass that lets the
  hub be open before the capture is written, the card, the header, the
  delete and both ends of the stats. It is the first spec to turn the probe
  on through the interface; the three that set it in the database stay.
- **Device.** Criterion 29, on the slot emulator.

## Open questions

None open. Planning settled each question this doc carried
(2026-12-27); the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

Three stacked pull requests, #938, #939 and #941: the data layer and the
slot; the tab; Story Settings, the E2E spec and the last of the canon, with
the fixes of the slice's review.

### First task: the measurement

`pnpm bench:standing`, in memory and through Drizzle, with no IPC hop, on
an Intel i9-12900K with Node 24.22: one `readTurnBoundaries` call for each
of six branches of a story at the cap, each branch of 601 entries and
10,000 deltas. A branch took 0.75 to 0.87 ms at the median and at most
0.97 ms at p90, and the six medians add up to 4.77 ms. Each plan searches
`deltas` through `deltas_chain_idx` (`branch_id`, `target_id`), once per
entry, with no scan and no sort.

- **No index and no migration.** Slice 7b.5's rule asks for an index only
  when a plan scans `deltas` or sorts a whole story and the story's calls
  together pass 20 ms at the median. The join already fetched the delta's
  row, so `action_id` added no lookup. Criterion 41 doesn't apply.
- **The tab reads every branch again after each settled burst of a run's
  writes,** as C9 has it. That holds the JS thread for 138 ms on the
  emulator, nearly all of it the six reads, and for less than 20 ms on
  desktop. A plain turn settles three times, one that closes a chapter
  eight, and most of those reads find nothing new
  ([triage](../../../triage.md)). Under the reader the tab reads nothing,
  and with the hub closed nothing of it listens.

### What it costs at the cap

100 captures on a story of that size, on the slot's Android emulator (a
non-dev bundle) and on the production desktop bundle, 2026-12-27. Each cell
is the longest block of the JS thread in ms, the median and the maximum of
five runs; 0 means that none reached 50 ms on the emulator or 20 on
desktop. "Before" is the list as it was first built, every card in one
render. Marked †: three runs on the final list, its cards coming
[in steps](#provisional-decisions). The other "after" numbers are from just
before the steps.

| Action                             | Emulator, before | Emulator, after | Desktop, before | Desktop, after |
| ---------------------------------- | ---------------- | --------------- | --------------- | -------------- |
| The first landing in a new process | 1,118 / 1,148    | 280 / 309 †     | 134 / 144       | 42 / 45        |
| The first landing, app warm        | 802 / 896        | 261 / 289 †     | 36 / 132        | 27 / 35        |
| `Failed` back to `All`             | 518 / 569        | 71 / 72 †       | 59 / 104        | 20 / 24        |
| A settled burst of a run           | 145 / 150        | 138 / 143       | 0 / 31          | 0 / 0          |
| A capture written                  | 166 / 196        | 0 / 0           | 25 / 26         | 22 / 24        |
| Opening a light capture            | 600 / 622        | 452 / 454       | 21 / 33         | 0 / 0          |
| Opening a deep one of 4.4 MB       | 5,973 / 6,165    | 6,136 / 6,306   | 106 / 106       | 123 / 157      |

- **The unpack is most of both openings, and 7b.8 has the fix** (the
  coordinator): it owns the decoder and the vectors' encoding, so nothing
  in `lib/probe/compress.ts` changed here. Measured on format 8 with Expo's
  decoder: Hermes has no `TextDecoder` of its own, and Expo's builds the
  text one character at a time, 3.9 s of the deep opening. The gunzip takes
  1.0 s of it and the checksum 0.6.
- **Nothing is kept after three deep openings,** on either platform.

### Developer decisions

- **An unreadable card is filtered by its columns (D1).** Always under
  `All`; under `Failed` only when its `failure_reason` is set, and under
  `Deep` only when its `capture_mode` is `deep`. The list's read returns
  both columns whatever the summary holds, so each chip is one test and
  `Failed` means a retrieval that failed. The brief had it under `Failed`
  always; criterion 13 changed with it.
- **Every time carries its seconds (D2).** A card reads `14:22:07` for a
  capture of today and `22 Dec 14:22:07` for an older one; the header
  always has the date, with the year when it isn't the current one. A
  failed take and its retry can fall in one minute, and the time is what
  tells two takes of one action apart. The app's own date form has no
  seconds, so `components/diagnostics/format.ts` gained two formatters,
  where the brief wanted none. Criteria 14 and 19 changed with it.
- **A duplicate keeps the switch on (D3).** No code changed: canon now
  says the switch is the only control a user turns the probe on or off
  with. A duplicate of a probed story writes up to 100 captures of its own
  until it is switched off.
- **The `deep` mark is a small pale pill, as the wireframe draws it (R22).**
  The first build's filled `Chip` looked like something to press. `Tag`
  gained an unfilled `info` tone for it, without the wireframe's faint tint.

### Provisional decisions

The coordinator's; the developer may overrule each.

- **A long list draws its first ten cards at once and the rest in steps of
  20,** in renders React can interrupt (`useDrawnRows`,
  `probe-list-pane.tsx`). The alternative is every card in one render,
  which froze the emulator for about 1.1 s at 100 cards. It comes in steps
  because an update starts an unfinished render over: in one go, a run that
  wrote every 400 ms kept the list at ten cards until it ended. The last
  card came after 9,270 ms, and in steps after 1,885, on the emulator. With
  no run it comes up to 0.2 s later in steps. Four conditions hold, each
  pinned by a test: a change of the data never takes away a card the list
  keeps; the cards never belong to another filter, sort or branch than the
  controls show; Back finds the list where it was; and nothing is tagged
  before every branch has landed. One gap in the first: a capture that lands
  in the moment between a new filter or sort and its first step can hide the
  tenth card for that step.
- **A new filter or sort starts the list at its top** (the review). It used
  to keep its offset, so `Tokens used` showed from its middle. The
  alternative is that, as the app's other lists do.
- **A failed card keeps the usual hover and press tint,** so its red line
  reads 3.86:1 hovered and 3.19:1 pressed in Default Light, against 5.02 at
  rest. The alternative is to answer a hover with the border, as the
  wireframe's `.card:hover` does.
- **An unreadable card's button is named `Delete, <time>` for a screen
  reader,** since a list can hold several; the visible word stays `Delete`,
  and so does the name in the opened capture's header. The alternative is
  to name every one `Delete`.
- **The confirm for an unreadable card names its time** (the review):
  "Removes the capture from 21 Dec 12:31:09." It said "Removes this
  capture.", which a list with several can't tell apart.
- **The gate-off hint ends "to use this switch."** (the review). It ended
  "to start capturing per-turn retrieval state.", which isn't so while the
  story's own switch is off too.

### The coordinator's, from canon

- **A cut excerpt ends in `…`,** on the card and in the header, as canon
  draws it. One helper, `excerptLabel` (`excerpt-label.ts`), decides it on
  the stored value's code points: a cut excerpt can come out shorter than
  the cap once its whitespace collapses. An action of exactly 120 gets one
  too, since the stored value can't tell.
- **A story delete raises no capture signal,** as C9 lists what does.

### The brief's open questions

- **Story Settings with totals that never landed:** one muted line in the
  stats' place and no `Retry`, since the next change reads again.
  `Clear all captures`, there and in the tab, is disabled until a count
  lands, because its confirm names one.
- **The list's place after Back:** the list stays mounted behind an opened
  capture, hidden from sight and from the accessibility tree.
- **The tokenizer warning is `debug`.** Each open of such a capture added
  a Logs row and toned that tab's badge; 7b.10's settings line is the
  warning a user sees.
- **An opened capture's read is dropped as its body unmounts**
  (`gcTime: 0`), with no structural sharing: a deep capture is about 18 MB
  of JSON.
- **The primitive faults this tab meets** stay in
  [triage](../../../triage.md). The emulator met three, and none blocks the
  filter row: the `xs` Selects under the phone's touch floor, a sort Sheet
  that hides its last option, and a sort trigger that grows with its value.
- **Room at the tablet's 640 px** waits for the mount, so for the second
  of this slice and 7b.8 to land.

### What differs from the brief

- **The filter row is built by hand at every tier (I19),** from `Chip`,
  `Toolbar.Sort` and a button. The row has no search, its phone order
  isn't `Toolbar`'s narrow one, and `Toolbar`'s wide form is desktop
  alone, so a tablet would put the button on a line of its own. So
  `Toolbar` is untouched, where the brief changed its wide form,
  `toolbar.md` changes in its Used by alone, and
  [C7](../milestone.md#c7--shared-files) no longer gives the file to this
  slice.
- **`run_complete` joined the refresh hook, not a second listener (I14):**
  `useDeltaLogRefresh(onRefresh, { onRunEnd: true })` puts it on the same
  settle and the same resting rule. Without the option the hook hears what
  it did.
- **The boundaries query is shared with the inspector (I15).** It moved to
  `components/diagnostics/turn-boundaries-query.ts` under the same key, so
  both tabs share one read and one log kind.
- **The tag's reads start with the list's,** in `ProbeListPane`: when they
  started with the cards, a phone's cards grew by the tag's line 0.7 s
  after they showed, under a finger about to press.
- **A run the buffer no longer holds counts as ended when its capture was
  taken (I16).** After a wipe, an eviction or a restart there is no
  `endedAt`, so the tag compares the read with the capture's own time. Its
  known reach: with diagnostics switched on, or off and on again, during a
  turn, and the hub opened before that turn ends, a good turn's card can
  show the tag from the run's end until the refresh that end sets off has
  landed. CodeRabbit raised it on #939 and it was reproduced; the
  coordinator kept it.
- **`deleteStory` needed a function C9 doesn't name:**
  `forgetFailedCaptureWrites(storyId)`.
- **The cards' times count from the list's last landing**
  (`CaptureListRead.landedAt`), not from `Date.now()` in render, which
  React Compiler memoizes. A refetch that brings the same rows keeps their
  reference, so a clock that follows the rows would miss it, and a hub left
  open past midnight would go on calling yesterday's captures today's. The
  opened header takes its clock once, as it mounts: it always shows the
  date, so only the year can go stale.
- **The list shares its rows by id, not by place** (`use-capture-list.ts`).
  TanStack's own sharing compares by place, so one capture written on top
  gave every row a new object and drew every card again.
- **One signal reads each query once,** whatever the number of readers:
  the list's and the totals' invalidate takes `cancelRefetch: false` after
  the cancel. The hub's older reads and the tag's (`useStandingRefresh`)
  don't have it ([triage](../../../triage.md)).
- **A refresh that fails keeps the cards, after a clear too.** When
  `Clear all captures` commits and the read after it fails, the deleted
  cards stay until the next read (the coordinator).
- **On native the cards in view stay put as a capture lands on top**
  (`maintainVisibleContentPosition`), but for a list within about a card of
  its top, which follows it. Not in the commit of another filter or sort,
  which goes to the top, nor before the cards have been laid out: anchored
  then, the list would follow a card to its new place, or Back would jump
  to the end. On the
  emulator the first card in view stays to the pixel. Two things it doesn't
  hold: in a story at its cap the list can show a card lower for one frame
  ([triage](../../../triage.md)), and two writes 30 to 60 ms apart near the
  top stop it from following. One turn writes one capture.
- **While the story's switch isn't known,** a story with no captures shows
  the loading line, not that the probe is off. If the stories never load,
  that line stays, with no `Retry`.
- **`No captures on this branch` shows only while the story's other
  branches hold some.** One case is left: `Clear all captures` over several
  branches can show it until the new count lands.
- **An empty list whose refresh failed is the failed state,** with
  `Retry`: with no card to keep, "no captures" would claim what the failed
  read couldn't tell. So is an empty branch while the last count of the
  story's captures failed, since the empty states go by that count.
- **An opened capture's header shows before its unpack on Android too:** the
  read waits one task between the two (`use-opened-capture.ts`), since the
  row read is synchronous there and a commit is drawn only once its task
  ends. On the emulator the header comes with the next frame, where the list
  stood frozen until the unpack had ended.
- **The list behind an opened capture stays laid out on web,** invisible
  instead of taken out (`probe-tab.tsx`), so the browser holds the cards in
  view as a capture lands there too.
- **The Probe switch has a draft only while it differs from what is
  stored** (`probe-section.tsx`), so a second Story Settings screen of the
  story follows the first one's save. The knobs beside it don't yet
  ([triage](../../../triage.md)).
- **The switch is the first control that can turn the probe on, not the
  first writer of `probe_mode_active`:** the story list's settings reset
  already writes it `false`.
- **With both gates closed the diagnostics reason shows (I28),** since it
  outlasts a run.
- **A link inside a sentence is a nested text link (I22),** since canon
  makes the place's name the link. The three that stand in a sentence keep
  it one string with a slot for the name, so a translator places it; the
  status line's ends a list of parts. A card's failed line keeps to one
  line, whole in the card's spoken name (I23).
- **`app.probe_capture_damaged` logs the fault's `cause`,** since an unpack
  fault's own message is one text for all of them.
- **Two details of the opened header.** On phone the run's chip has a
  44 px box of its own, since a floor on the pointer line doesn't reach a
  chip that wrapped below it. And `EntryRef` takes a tone for its plain
  form: muted, as the delta log has it, the entry would be fainter than
  the line it stands in.
- **The E2E command also compiles Electron,** since this slice edits
  `package.json`, and filters on `diagnostics-probe.spec`: the filter is a
  pattern over absolute paths, and Slice 7b.10 adds a
  `diagnostics-probe-simulate.spec.ts`.
- **The E2E spec always holds the narrative as well as the pass,** so the
  card is seen before the reply exists: the capture's own write brings it,
  not the run's end.

### Accepted on purpose

- A capture evicted at the cap also closes on any round trip of the
  selection through `resolving`, not only on a tab switch: the shell
  unmounts the body, and the check at its next mount finds no row.
- On a dirty tab, `Save` over a store that can't be re-read, then a pop to
  a hub beneath, asks twice, after the press has already moved the hub's
  tab. The breadcrumb does the same.
- Until Slice 7c.1, a dirty tab other than Memory also raises the prompt
  from the Probe section's links.
- The failed-write count outlives the hub's wipe, so its line can point at
  an emptied Logs tab.
- A capture whose `target_entry_id` is a `system` entry shows its entry as
  text.
- The development route deletes without raising the signal, until 7b.9
  removes it.
- `Open probe →` lands on the selected branch, which can read "No captures
  on this branch" under stats that count the story.
- A capture from a newer version of the app reads as written by an older
  one.
- A link inside a sentence (I22) can sit under the phone's 44 px floor:
  a nested `Text` takes neither `hitSlop` nor a minimum height, and
  `touch.md` has no rule for one. This slice ships four, as the embedder
  download dialog ships its own ([triage](../../../triage.md)).

### The device check

On the slot's Android emulator (API 36), a debug client on a dev bundle
(the gate-off hint and its link on a non-dev one), 2026-12-27, at font
scales 1.0 and 1.3, mostly at 360 dp. The costs and the list's anchor above
come from a load test on the same emulator with a non-dev bundle.

- The switch saves, and the story's stored value with it.
- A card comes by itself under an open hub, over `No captures yet.` and
  over a listed card. Both seen arriving were captures of failed
  retrievals. The one successful turn's was already there when the hub
  drew, so a successful one was never seen arriving.
- A light capture opens to its header, a tagged one with its tag, and
  hardware Back goes to the list, then out of the hub.
- Nothing of the hidden list is in the accessibility tree under an opened
  capture.
- The filter row takes two lines, the branch picker showing its value. With
  `Skipped for budget` it takes two at 1.0 and three at 1.3.
- No label lost a character, the failed line's intended ellipsis aside.
- Each card's name says its entry, time and mode, and its tag and failure
  when it has them.
- The header's run chip took a tap at either edge of its 44 dp box and
  opened the inspector on its aged-out state, the app having been relaunched
  since. Opening a run still in the buffer wasn't seen. Story Settings' two
  buttons are 44 dp high.
- Both confirms name what they delete, and after a clear the tab and Story
  Settings both show none.
- The four links in a sentence are 14 to 21 dp high, and each took its first
  tap. Back from the settings they open takes two presses to the hub: the
  first goes to the section list.
- The open tab wasn't seen through a turn that lands: both turns under it
  failed at the query embed, so no reply and no classifier write came. What
  a run's writes cost there is the load test's settled burst, above.

Not covered: TalkBack, a physical phone, a release build and the packaged
desktop app beyond the E2E suite. They wait for the manual pass after
Milestone 7c closes.

### For later slices

- **7b.8, the shared parts (C9):** `stageLabel` in `stage-label.ts` over
  `probe.stages.<stage>`; the type names at `probe.types.<type>`;
  `ProbeNotice` in `probe-notice.tsx`, with a `warning` and a `danger`
  tone and a glyph of its own for each, so colour never stands alone; the
  light payload in `fixtures/light-capture.ts`, whose `lightCaptureRow()`
  gives the raw row the read port serves. Give `ProbeNotice` one string,
  which it wraps in `Text`, or elements. JSX text with a value in it,
  `Failed ({reason})`, is several children, which would stand bare in a
  `View`, unstyled on web and, by React Native's source, missing on native:
  put it in a `Text`.
- **7b.8, the mount:** `OpenedCapture` (`opened-capture.tsx`) already has
  the box, bounded, not scrolling, keyed on the capture's branch and id,
  and empty for a readable capture. `opened-capture.test.tsx` pins that key.
- **7b.9 and 7b.10:** the header's buttons are `CaptureActionRow`'s
  children, `Delete` among them and last: a new one goes before it. A capture's row without its payload
  is `CaptureColumns`, and `readCaptureSummary` is the only reader of a
  `summary`: readable, older version or damaged, and it never throws. The
  slot's filter and sort are `ProbeFilter` and `ProbeSort`, with ordered
  constants beside them.
- **7b.9:** Story Settings' stats, buttons and failed-write line shipped
  here, so the overrun split wasn't used. No E2E helper writes a capture row
  before launch.
- **7b.9: a deep request still reads as armed when the capture signal
  fires.** It fires inside `writeProbeCapture`, before `captureProbe` calls
  `commitCaptureMode`, so a listener must not read `peekCaptureMode()` on
  it.
- **A listener on the capture signal must be synchronous.** The catch
  around each doesn't hear a rejected promise.
- **The tag's reads refresh once:** `ProbeTab` mounts `useStandingRefresh()`,
  and `useStandingFacts()` only reads. Each mount of it reads every branch,
  though: one that mounts beside the list, as the header does, passes
  `{ refetchOnMount: false }`.
- **`useCaptureTotals` with `enabled: false` can still return totals,**
  those another reader of the story has cached. Null doesn't mean disabled.
  Its `failed` speaks of the last read to settle, with or without totals
  held.
- **A small part to reuse:** `ReadFailed` (`read-failed.tsx`), a failed
  read with a `Retry` that reaches the phone's floor and scrolls where the
  window is too short for it.
- **To scope a query to the list, an opened capture or its header:** the
  `testID`s `diagnostics-capture-list`, `diagnostics-opened-capture` and
  `diagnostics-capture-header`.
- **A closer of an opened capture goes through `withCaptureClosed`,** with
  the id it was asked about, or a late answer closes a newer capture.
- **Tests of anything that hears captures** reset with
  `__resetCaptureChanges()`, which `resetHub` calls: listeners and counts
  are module state. `__setFailedCaptureWrites` sets a count for a screen
  that shows one. `createProbeStoryReads` never raises the signal, so a
  play calls `capturesChanged()` as the writer would.
- **A test that the signal comes after the commit** needs a deferred
  `runInTransaction` and a synchronous read: the test database commits
  inside the call, so a signal raised too early finds the row anyway.
