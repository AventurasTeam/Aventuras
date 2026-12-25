# Slice 7b.6 — The per-turn inspector

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** [Slice 7b.1](./01-capture-engine.md) (anchors,
  summaries, the eviction mark, `LOG_ENTRIES_CAP`),
  [Slice 7b.4](./04-hub-shell-calls-logs.md) (the shell, the registry,
  `diagnosticsHubStore` with its selection and `arrive`, `CallLogRow`
  and `LogRow`, `HubBranchPicker`, `HubRowList`, `PulseDot`,
  `HubTabBadge`, the format helpers, Chip's tones) and
  [Slice 7b.5](./05-delta-log.md) (`readTurnDeltas`,
  `readDeltaRow`, `useDeltaLogRefresh`, `useDeltaRowViews` and
  `DeltaLogHubRow`).
- **Blocks:** none.
- **Contracts:** consumes
  [C1](../milestone.md#c1--what-the-sinks-hold),
  [C2](../milestone.md#c2--the-hubs-shell) and
  [C4](../milestone.md#c4--the-delta-logs-query-lookups-and-row),
  which also pins this slice's one addition to 7b.5's query module,
  `readTurnBoundaries`, and the refresh hook its reads join. Follows
  [C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon).
- **Gated by C8:** no task of its own. R1, R2 and R4 reach this slice
  through the rows 7b.4 and 7b.5 build, and both land after the canon
  pass. The user-edit rule is a settled canon change this slice's PR
  makes ([User edits and their turn](#user-edits-and-their-turn)).
- **Shares files.** Ordered, so no pair:
  `lib/stores/ui/diagnostics-hub.ts`, `components/diagnostics/tabs.ts`
  and `locales/en/diagnostics.json` with 7b.4 and 7b.5; 7b.5's query
  module in `lib/history/`, which gains `readTurnBoundaries` (C4).
  The classifier task's files are C7's: `per-turn.ts`,
  `per-turn-piggyback.ts`, `periodic-classifier.ts`, the description
  embedder, `lib/embedder-swap/app-deps.ts` and
  `lib/embedder/service.ts`, their tests, and
  `lib/boot/bootstrap.test.ts`. 7b.1 edits `per-turn.ts` and
  `periodic-classifier.ts` first. Unordered, C7's pair:
  `periodic-classifier.ts` with Milestone 7c, whose circuit breaker and
  moved summary sit beside the `deps` object this slice edits. The
  second to land rebases and keeps the other's lines (Acceptance
  criteria, "Shared files").
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  All three are the classifier task's files (criterion 28):
  - `periodic-classifier.ts` with
    [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md),
    which adds `embedBreaker` to the pass's `deps` beside the embedder
    this slice binds (`:283`), moves the run summary to after its
    prompt fit, and gives `scoreDescriptions` in `lib/classifier` a
    trailing `opts.breaker`; and with
    [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md),
    which adds `chapter-summary-regen` to its `blockedBy` (`:427`).
  - `per-turn.ts` with 7c.7 (the `blockedBy` at `:605`) and with
    [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md),
    which passes `blockCutOff` into the narrative report's build
    (`:459-468`); `per-turn-piggyback.ts` with 7c.3, at its fallback
    rebuild (`:664-675`). This slice binds the action id
    at `per-turn.ts:429` and `per-turn-piggyback.ts:627`.
- **Size:** about 21 tasks. The slot updaters and registry entry 1;
  grouping, keys and selection resolution 1; labels and summaries 1;
  the turn tree 2; the badge 1; the detail pane on `HubRowList` 2; the
  gantt's layout, view and tick 2; Calls and Logs with their caveats 1;
  the turn boundaries read and spans 1; the Deltas section and its
  caveat 1; the run arrival 1; the user-edit arrival 1; the phone tier
  1; stories 2; the E2E spec 1; canon, wireframe, inventory and locale
  1; the classifier embeds 1. If planning lands past 26, split into two
  stacked PRs after 7b.5: the tree, badge, gantt, Calls, Logs, run
  arrival, phone tier and classifier task as the lower; the Deltas
  section, user-edit attribution, the user-edit arrival and the E2E
  spec as the upper.

## Goal

A turn's runs, their phases, and everything they called, logged and
wrote, read as one view, live while they run. This slice replaces 7b.4's
`turns` placeholder with the Per-turn inspector: a turn tree grouped from
the turn captures, outcome chips, two-level selection, a context header,
a phase gantt with an in-flight tick, Calls, Logs and Deltas sections
built from the other tabs' rows with their buffer-truth lines, user
edits attributed to turns by log position, arrivals in both directions,
the badge, the empty states and the phone push flow. It also gives the
classifier's description embeds the run's action id, so their calls
land under the run that made them.

## Background

The hub's Tab 2 has no code. 7b.4 builds the shell, the tab registry and
a hub store with a slot per tab, and leaves `turns` a placeholder. The
capture, call and log buffers join on the action id at render time,
never by stored links
([No explicit cross-slice linking](../../../../observability.md#no-explicit-cross-slice-linking));
after 7b.1 every run carries an anchor entry and a summary, so captures
group into turns. Deltas are persisted and read through 7b.5's query
layer. A user edit belongs to no run, so canon attributes it to a turn
by its log position, and the opening entry, which every story starts
from, is written with no delta at all
(`lib/actions/stories/create-story.ts:174-188`).

## Required reading

- [milestone.md → C1](../milestone.md#c1--what-the-sinks-hold),
  [C2](../milestone.md#c2--the-hubs-shell) and
  [C4](../milestone.md#c4--the-delta-logs-query-lookups-and-row),
  whole; [C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon)
- The seams this slice builds on:
  [7b.4 → Exports for 7b.5, 7b.6 and 7b.7](./04-hub-shell-calls-logs.md#exports-for-7b5-7b6-and-7b7)
  (the binding names),
  [The hub store](./04-hub-shell-calls-logs.md#the-hub-store-c2),
  [The selection](./04-hub-shell-calls-logs.md#the-selection-c2),
  [The cross-tab arrival](./04-hub-shell-calls-logs.md#the-cross-tab-arrival-c2),
  [The tab registry](./04-hub-shell-calls-logs.md#the-tab-registry-c2),
  [The route](./04-hub-shell-calls-logs.md#the-route-c2) (what the
  shell shows before a body mounts),
  [The row list](./04-hub-shell-calls-logs.md#the-row-list),
  [Format helpers](./04-hub-shell-calls-logs.md#format-helpers),
  [Primitives this slice extends](./04-hub-shell-calls-logs.md#primitives-this-slice-extends)
  (Chip's tone), and the exported rows in
  [Tab 3, Call log](./04-hub-shell-calls-logs.md#tab-3-call-log) and
  [Tab 4, Logs](./04-hub-shell-calls-logs.md#tab-4-logs), and
  [For later slices](./04-hub-shell-calls-logs.md#for-later-slices), its
  notes for this slice;
  [7b.5 → The query layer](./05-delta-log.md#the-query-layer-c4),
  [Refresh: a hook other reads join](./05-delta-log.md#refresh-a-hook-other-reads-join-c4)
  and
  [The row's views and host](./05-delta-log.md#the-rows-views-and-host-c4-r2)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "Every run groups under a turn" and "The inspector follows a run
  live"
- [milestone.md → Open questions](../milestone.md#open-questions):
  "Unaudited" and "What Milestone 7c takes from this one"
- [diagnostics.md → Tab 2, Per-turn inspector](../../../../ui/screens/diagnostics/diagnostics.md#tab-2--per-turn-inspector),
  whole, through its
  [Implementation notes](../../../../ui/screens/diagnostics/diagnostics.md#implementation-notes-per-turn-inspector)
- [diagnostics.md → Cross-tab nav substrate](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-substrate),
  [Nudge rule](../../../../ui/screens/diagnostics/diagnostics.md#nudge-rule),
  [Cross-tab nav (Delta log)](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-delta-log)
  and [Mobile expression](../../../../ui/screens/diagnostics/diagnostics.md#mobile-expression)
- [observability.md → `turnCaptureSink`](../../../../observability.md#turncapturesink),
  its [Anchor attribution](../../../../observability.md#anchor-attribution),
  [Run summary and outcome reporting](../../../../observability.md#run-summary-and-outcome-reporting)
  and [Eviction](../../../../observability.md#eviction);
  [Ring buffer behavior](../../../../observability.md#ring-buffer-behavior)
  for the Calls mark; [`actionId` threading](../../../../observability.md#actionid-threading)
- [data-model.md → Entry mutability & rollback](../../../../data-model.md#entry-mutability--rollback)
  (log positions, prunes and their gaps) and the `deltas` table in
  [Diagram](../../../../data-model.md#diagram)
- [lists.md → Library choice](../../../../ui/patterns/lists.md#library-choice)
  and [Threshold](../../../../ui/patterns/lists.md#threshold)
- [entity.md → Entity row indicators](../../../../ui/patterns/entity.md#entity-row-indicators--four-orthogonal-channels)
  (the row states the selected tint and left-edge bar mirror) and
  [chips.md → Tag tone vocabulary](../../../../ui/patterns/chips.md#tag--tone-vocabulary)
  (the outcome Tag, the chips' tones)
- [Slice 7.12 → The provider embed path](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md#the-provider-embed-path)
  (its action id paragraph) and
  [classifier.md → Disambiguation on new-character mentions](../../../../memory/classifier.md#disambiguation-on-new-character-mentions)
- [code-conventions.md → State placement](../../../../code-conventions.md#state-placement),
  [Component folder taxonomy](../../../../code-conventions.md#component-folder-taxonomy),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Mock LLM](../../../../testing.md#mock-llm) (holding a
  call open) and [Selector strategy](../../../../testing.md#selector-strategy)
- Lessons:
  [Chrome scroll anchoring doesn't fire for RN-Web trees → How to apply](../../../lessons-learned/scroll-anchoring-rnweb-tree.md#how-to-apply),
  [Wide-table scroll containment → How to apply](../../../lessons-learned/table-scroll-containment.md#how-to-apply),
  [No "harmless" id leaks → How to apply](../../../lessons-learned/no-harmless-id-leaks.md#how-to-apply)
  and
  [The `unit` Vitest project cannot render RN-Web component chrome → How to apply](../../../lessons-learned/unit-project-no-rn-web-chrome.md#how-to-apply)

## Scope: in

Files below are new under `components/diagnostics/inspector/` unless
named otherwise. View components take their data as props, with thin
store-connected wrappers, so stories render every state from fixtures.

### The tab's slot and registry entry (C2)

- **The registry entry.** The `turns` entry in
  `components/diagnostics/tabs.ts` replaces 7b.4's placeholder, as a
  `HubTabEntry`: `id: 'turns'`, `label` from the `diagnostics`
  namespace, `storyAnchored: true`, `Body: TurnsTab`,
  `Badge: TurnsBadge`, and `back`. No shell file changes (C2).
  - `back.isPushed(state)` takes the whole hub state and reads
    `state.slots.turns.detailPushed` alone; `back.stepBack` clears it
    through `setSlot`; `back.Subtitle` renders the pushed selection's
    identity (below, Phone tier).
- **The `turns` slot** is a key in 7b.4's `HubSlots` and its initial
  value in the store's initial state, nothing else in
  `lib/stores/ui/diagnostics-hub.ts`. It holds:
  - the outcome set, all three on by default;
  - the expanded turn keys;
  - the selection: a turn key, a run's action id, or none;
  - `detailPushed`, the phone push;
  - `agedOutNote`, the transient note;
  - the open row of Calls and of Logs on tablet and desktop. On phone a
    row's expansion is its Sheet, which is the body's own state, never
    the slot's, so a Sheet never reopens with the hub (7b.4's rule for
    its own tabs).

  `reset()` replaces the whole state with the initial state, so every
  wipe the master switch makes covers the slot by construction (C2).

- **Updaters.** Pure functions of the slot in `turns-slot.ts`, applied
  through 7b.4's generic `setSlot('turns', update)`, so the store gains
  no setter: select a turn (it also expands), select a run, toggle a
  turn's expansion, toggle an outcome, clear the outcome filter, open a
  row in a section, step back, land an arrival, and prune. Every
  updater a press calls clears `agedOutNote`, which is canon's "clears
  on the next interaction".
- **Prune.** One updater takes the resident turn keys and run ids. It
  drops expanded keys with no resident capture and clears a selection
  with none, raising `agedOutNote`. The body applies it whenever the
  resident set changes, so a key that a later capture re-creates on the
  same anchor starts collapsed and unselected (lesson in Required
  reading). A selection whose captures are resident on another story's
  branch is kept: a story switch isn't an eviction.
- **`detailPushed` is phone-only**, as 7b.4's registry asks of a body
  that pushes on phone alone. Only the phone form sets it, and the
  two-pane form clears it whenever the tier leaves phone (a Fold opened
  mid-view), so Back on a two-pane hub never steps a detail that isn't
  pushed.

### Grouping and the turn tree

- **`groupTurns`** (`group-turns.ts`), a pure function of the
  `turnCaptures` buffer and the ids of the `branches` a `ready`
  selection carries (C2):
  - keeps captures whose `branchId` is one of those branches;
  - keys a turn `<branchId>:<anchorEntryId>`, and a capture with no
    anchor a singleton `run:<actionId>`;
  - orders a turn's runs by `startedAt`, and turns by their earliest
    resident run's `startedAt`, newest first. For a turn with its
    per-turn run, that run is the earliest: every other run anchored to
    it starts after its commit;
  - gives each turn its run count and its runs' outcome dots in order.
- **A `run:` key follows its run.** A per-turn run is a singleton until
  its reply lands, when `recordTargetEntry` sets its anchor
  (`lib/diagnostics/sinks/turn-capture-sink.ts:61-63`). A selection or
  expansion stored under `run:<id>` resolves to whichever turn holds
  that run now, so a run selected in flight stays selected when its
  turn forms.
- **The turn header** is identity only: its label, `HH:MM:SS` of its
  earliest run, the run count, and the runs' dots, the in-flight one
  pulsing. A chevron toggles expansion. Turns start collapsed.
- **The run row**: outcome dot, kind, duration, summary and the short
  action id. The in-flight dot pulses on canon's 1.5 s ease and
  crossfades to the outcome dot in about 200 ms on resolve, keyed on
  the action id so the row keeps its identity. The selected row takes
  the tint and the left-edge bar.
- **The pulsing dot** is 7b.4's `PulseDot` at `size="sm"` (8 px), the
  same dot as the Call log status slot's; the gantt's leading edge uses
  it too.
- **The tree is a `HubRowList`** of turn headers and the run rows of
  expanded turns, keyed `turn:<key>` and `run:<actionId>`, without the
  single-open props. Its one-shot focus scrolls an arrival's row into
  view.
- **Empty states.** The buffer holding no turn for the story ("No turns
  captured for this story yet", canon's copy), and the outcome filter
  hiding every run, as canon draws them. "Pick a story" and the loading
  line are the route's (C2); the body builds neither.

### Labels and summaries

- **Entry labels come from the database on the capture's branch (R1),**
  never from the entries store: `entry #<n>` through `formatEntryRef`
  (`lib/entry-refs/format.ts:4`), from the turn boundaries read below,
  which lists every non-system entry of a branch with its position and
  kind. One read per branch that holds a turn.
  - **`entry (removed)` only on a read issued after the anchor was
    set.** A reply's capture gets its anchor in `handleEvent`
    (`lib/pipeline/runtime/orchestrator.ts:241-242`), before the bus
    emit that triggers the refetch (`:264`), and the refetch runs on a
    trailing 150 ms burst while the run keeps writing. So a read can
    predate a just-landed reply. Each read keeps the time it was
    issued, the body notes when it first sees each anchor on a capture,
    and an anchor reads `entry (removed)` only when a read issued after
    that is missing it. Otherwise, a read in flight or none yet
    included, the label shows a muted placeholder. One pure function,
    `anchorLabel`, makes the call.
  - A singleton labels `no entry`.
- **Kinds:** `per-turn`, `classifier`, `chapter close`, `summary regen`,
  `suggestions`, `translation retry`, from the capture's `kind`; an
  unknown kind shows as stored. The labels resolve inside a function:
  `lib/i18n/module-scope-t.test.ts` fails a `t()` at module scope.
- **Summaries**, one pure function over `TurnCaptureSummary` (C1) and
  `targetEntryId` (`run-labels.ts`):
  - `failed` and `aborted` runs: the `outcomeReason`, muted italic,
    truncated;
  - `per-turn`: `→ entry #<n>` from `targetEntryId`, `—` in flight
    before the reply lands;
  - `suggestion-refresh`: `→ entry #<n>` from its summary;
  - `periodic-classifier`: `#<from>–<to>`, or `#<from>` when the two
    match;
  - `chapter-close`: `ch. <seq>`, `ch. <seq> · re-run` when `rerun`, and
    `closing…` in flight before `sequenceNumber` is set;
  - `chapter-summary-regen`: `ch. <seq>`. Milestone 7c writes it; the
    formatting is here because the variant is typed now;
  - `translation-retry`: no text until Milestone 8 wires its target
    label. The switch stays exhaustive;
  - no summary: an empty cell.
- **Times, durations and short ids** come from 7b.4's
  `components/diagnostics/format.ts`: `formatClock` for `HH:MM:SS`,
  `formatDuration` for every run, header, bar and axis duration, and
  `shortActionId`, so a run's id reads the same in the tree, the headers
  and the Call log's chip. Canon's Tab 2 samples (`8.4s`, `88ms`) are
  illustrations; the hub keeps one duration form.
- **What `formatDuration` has to cover here:**
  - runs and headers: a refresh of a second or two (`1.84s`) up to a
    close of many minutes (`412s`);
  - bars: a phase of a few milliseconds. Canon makes a clamped bar's
    label its source of truth, so a duration above zero and under 10 ms
    reads `<0.01s`, never `0.00s`;
  - the axis: zero at its start (`0.00s`).

  An in-flight run has no duration, so its row and header render `——`
  themselves and don't call the helper. This slice builds no formatter
  of its own.

### The outcome filter and the badge

- **Outcome chips** (`completed`, `aborted`, `failed`), each a `Chip`
  with 7b.4's `tone` (`success`, `warning`, `danger`), all on by
  default, filter run rows; a turn with no visible run hides. An
  in-flight run ignores the filter and joins its bucket on resolve, as
  a live predicate. Zero chips on is allowed and shows the
  filters-hide-all state with `[Clear filter]`.
- **`TurnsBadge`** reads stores only (C2): the hub store's selection
  and `turnCaptures`. It counts turns grouped as the tree groups them
  over a `ready` selection's branches, ignores the outcome chips,
  renders nothing unless the selection is `ready`, and is danger with
  any `failed` run, else warning with any `aborted`, else neutral. It
  renders 7b.4's `HubTabBadge` with `tab`, `count` and `tone`, the pill
  and accessible label every hub badge uses.

### Selection, the aged-out note and the context header

- **Desktop and tablet.** A header press selects the turn
  (turn-scope) and expands it; a run press selects the run (run-scope).
- **Resolution.** A selection resolves while a capture it names is
  resident on a branch of the selected story. One with nothing resident
  is cleared by the prune, and the detail pane shows the no-selection
  state with the note "Selected turn aged out." until the next press.
  When a turn's last capture evicts, the turn leaves the tree.
- **The context header**, pinned above the pane: turn-scope shows the
  anchor's label, the time and the run count; run-scope shows the kind,
  the short id (monospace), the outcome Tag, the summary when present,
  and `startedAt · duration`. It shows when the outcome chips hide the
  selected run, and hides on the no-selection, aged-out and dead-end
  states.

### The detail pane

- **One virtualized list per pane,** not one per section: a list
  nested in a scrolling pane doesn't work on native. Its items are the
  gantt, then each section's heading with its count, its caveat line,
  its rows or its empty line.
- **The list is 7b.4's `HubRowList`**, generic over its item type:
  `@tanstack/react-virtual` with measured rows on web, `FlatList` on
  native, one-shot focus, and rows added above held in place. The pane
  passes its own item union and leaves `expandedId` and
  `onExpandedChange` unset, so its `renderRow` gives each Calls and
  Logs row its section's open id, and the two sections keep their own
  open rows.
- **Row order and identity.** Each section lists newest first, as its
  source tab does. Keys are the call's or log's id, and
  `<branchId>:<deltaId>` for a delta, so a row updating in flight keeps
  its key.
- **Live rows insert at a section's top without moving what's read.**
  At the top new rows show; scrolled down, the rows in view stay. On
  native that is `maintainVisibleContentPosition` with
  `minIndexForVisible: 0`, checked on the slot emulator (criterion 21).
  On web nothing anchors for us (lesson): one owner restores the anchor
  row's offset, as 7b.4's list does.

### The phase gantt (no primitive exists)

- **Built from `View`s on both platforms.** A label column and a bar
  track per phase row; each bar an absolutely positioned `View` whose
  `left` and `width` are percentages of the axis, with a 4 px minimum
  width. No SVG: the bars are rectangles that need theme tokens and
  accessible labels, which a `View` gives on both platforms in one code
  path.
- **`layoutGantt(runs, now)`** (`gantt-layout.ts`), pure:
  - the axis: run-scope from `startedAt` to `endedAt`, or to `now` in
    flight; turn-scope from the earliest run's start to the latest end,
    `now` while any run is in flight;
  - one group per run at turn-scope, labelled with its kind;
  - rows: phase names in first-enter order;
  - bars: each `exit` closes the latest open `enter` of its phase, so a
    retried phase gives two bars on one row. A parallel group is one
    node with one pair (`lib/pipeline/runtime/orchestrator.ts:323-344`);
  - an unmatched `enter` is open, ending at `now`, while its run is in
    flight, and truncated at the run's `endedAt` once it ended. A phase
    that throws leaves its `enter` unmatched, since `consumePhase`
    rethrows before the exit is appended (`orchestrator.ts:279-283`);
  - in a `failed` run, the last bar of the last phase entered is
    `failed`. A run that fails after its last phase (a marker write)
    still colours that bar; its reason names the cause;
  - each bar's duration: the exit's `durationMs`, else end minus start;
  - empty `phaseEvents` give no rows, and the view shows canon's
    `No phase events recorded.`
- **The open bar's leading edge pulses** with 7b.4's `PulseDot`, as
  the run row's in-flight dot does.
- **The tick.** `useNow(active)` (`use-now.ts`) re-renders every 200 ms
  through one `setInterval` while `active`, and clears it when inactive
  or unmounted. `active` is true while any run in the selected scope is
  in flight. Each tick re-lays out the gantt. Canon's note puts the
  native tick in Reanimated; the axis re-fits on every tick, which moves
  every bar, so a transform per bar saves nothing over re-rendering a
  bounded tree five times a second, and one code path is testable in
  the unit project. The note changes in this PR.
- **The clock is a prop.** The view takes `now` from its wrapper, which
  reads `useNow`, so a story pins an in-flight bar.
- **Axis labels** at the start, middle and end, and a duration label
  on each bar's right, through `formatDuration`.
- **Each bar's accessible label** names its phase and duration, and
  "running" for an open bar.
- **Narrow widths.** The bar track has a minimum width; below it the
  gantt scrolls horizontally inside its own container, never the pane
  (lesson).

### Calls and Logs sections

- **Rows in scope.** `httpCalls` and `logEntries` whose `actionId` is
  the selected run's, or any resident run's of the selected turn,
  through `useDiagnosticsStore` with a memoized selector.
- **Rows are 7b.4's `CallLogRow` and `LogRow`** (C2), restyled in
  nothing:
  - `showActionChip`: false at run-scope, true at turn-scope. The chip
    calls `arrive({ tab: 'turns', actionId }, db)` (7b.4's row), which
    inside the inspector selects that run;
  - `trailingAction`: the `↗`, calling
    `arrive({ tab: 'calls', actionId, focusEntryId }, db)`, or `logs` with
    the log's id, which 7b.4 applies at once;
  - `sheetAction`: the same `{ label, onPress }` in the phone Sheet's
    header.
- **Single-open rows per section** through `expanded` and
  `onExpandedChange`: on tablet and desktop the section's open id lives
  in the slot; on phone the expansion is the row's Sheet and lives in
  the body's state, as 7b.4's hosts keep theirs.
- **Headings** carry counts (`Calls (5)`, `Logs (6)`). Empty sections
  show canon's muted lines. No filter chrome.

### Buffer-truth lines

Pure predicates in `buffer-truth.ts`, each a muted italic line under
its heading with canon's copy:

- **Calls:** `lastEvictedTurnCallAt !== null` and the scope's earliest
  run start at or before it. The mark comes from `useDiagnosticsStore`
  (C1). The line is conservative, as 7b.1's canon edit says; the copy
  stays canon's (C1).
- **Logs:** `logEntries` holds `LOG_ENTRIES_CAP` rows (from the barrel,
  C1) and the scope's earliest run start is before
  `logEntries[0].emittedAt`.
- **Deltas, turn-scope only:** no resident capture of the turn is a
  `per-turn` run, and its anchor isn't the opening. A per-turn run
  starts first in its turn and ends before any run anchored to it
  starts, and the sink evicts the oldest finished capture first
  (`turn-capture-sink.ts:38-49`), so a turn that lost any run lost its
  per-turn run first. A turn on the opening never had one. A per-turn
  run made while diagnostics was off also raises the line, and its
  deltas are indeed missing. Run-scope has no Deltas line: the run's id
  is known and deltas don't age out.

### User edits and their turn

The rule below is settled
([milestone.md → Open questions](../milestone.md#open-questions),
2026-12-22). It changes canon, and this PR edits both passages that state
the attribution
([Canon, wireframe and docs](#canon-wireframe-and-docs-this-pr-edits)).
Canon attributes a user edit to "the latest anchor entry ≤ the edit's
`log_position`" without saying where an entry sits in the log, and
read literally that puts each turn's own user action in the turn
before it. What the code does:

- The opening has no delta (`create-story.ts:174-188`). Every other
  entry is created by a `createStoryEntry` delta
  (`lib/actions/story-entries/register.ts:71-98`), whose log position
  places it. Positions start at 1 (`lib/actions/delta/delta-row.ts:11`).
- A turn's user action is a `createStoryEntry` delta with
  `source: 'user_edit'` under the run's action id
  (`lib/actions/turns/submit-turn.ts:146`, `:175-196`), and the reply's
  create follows under the same id
  (`lib/pipeline/definitions/per-turn.ts:536-555`). So a `user_edit`
  delta sits just before each turn's reply, inside a run.
- Seeded stories give each entry's create its own action id
  (`lib/db/devtools/seed-dataset.ts:1400-1416`), so no rule may lean on
  shared action ids.
- A reversal prunes deltas and leaves gaps; the survivors keep their
  order. It can also re-own a kept write as a user edit
  (`lib/actions/delta/reverse-replay.ts:205`), which then attributes
  like any other.

**The rule.**

1. On a branch, take the entries other than `system` in the log order
   of their creates. A turn's entries are those created after the
   previous `ai_reply`, up to and including its own `ai_reply`: in
   practice the user action and the reply.
2. A turn's span starts at its first entry's create and ends where the
   next entry's create is, whether or not that next turn's reply has
   landed. The last turn's span is open-ended.
3. The opening's turn spans everything before the branch's first entry
   create, from position 0.
4. A user edit at position `q` belongs to the turn whose span holds
   `q`. One between a pending user action and its reply belongs to no
   anchored turn yet.
5. A turn's positional set is the `user_edit` deltas inside its span. A
   user action's create is in its own turn's span and in its run's
   action set; the section dedupes on `(branchId, id)`.
6. An anchor that no longer exists (reversed, deleted) has no span. Its
   turn shows its runs' deltas only, and edits from its old span fall to
   the turn before it. An entry other than the opening with no create
   delta (none should exist) places nothing.

**The read.** `readTurnBoundaries(db, branchId)`, shaped like the
other reads in 7b.5's module, joins the branch's
non-system entries to their create deltas: each entry's id, position,
kind and create log position, null for the opening. It reads from
`story_entries` and probes `deltas` through `deltas_chain_idx`
(`branch_id, target_id, log_position`;
`lib/db/system/system.table.ts:90-94`), so it scales with entries, not
deltas. C4 pins it as this slice's one addition to 7b.5's query module
in `lib/history/`, beside `readTurnDeltas` and exported from that
barrel, and requires its plan to use the chain index. Its test runs
against the migrated test database. It refetches through 7b.5's
`useDeltaLogRefresh` (C4).

**The spans,** `turnSpans(rows)` and `turnOfPosition(rows, q)` in
`turn-spans.ts`, are pure. A span is handed to `readTurnDeltas` in its
bounds, which are inclusive with `to: null` running to the branch's
head: a turn's `to` is the next turn's start minus one, or null for the
last turn, and the opening's `from` is 0. The same read gives the tree's
labels, the removed test and the opening test.

### The Deltas section

- **The read is C4's, `readTurnDeltas`, on the turn's branch** (a fork
  copies deltas with their action ids:
  `lib/db/branch-copy/manifest.ts:91`). It returns the rows whose action
  id is in the set, plus the `user_edit` rows inside `userEdits`,
  newest first and unpaged:
  - run-scope: the run's action id, `userEdits: null`;
  - turn-scope: the resident runs' action ids and the turn's span.

  A user action's create matches both arms; the section keys rows on
  `<branchId>:<id>`, so it shows once.

- **Rows through 7b.5's host** (C4): `useDeltaRowViews` humanizes them
  with names resolved on the row's branch (R1), and `DeltaLogHubRow`
  renders each with `showActionChip` at turn-scope only, the `↗` as
  `trailingAction` calling
  `arrive({ tab: 'deltas', actionId, focusBranchId, focusDeltaId }, db)`
  with the delta's own action id, and the same action as
  `sheetAction` in the Raw JSON viewer's header. The turn chip
  and the entry link are the host's.
- **Refresh:** both reads, `readTurnDeltas` and `readTurnBoundaries`,
  pass their refetch to 7b.5's `useDeltaLogRefresh(onRefresh)` (C4),
  so a run's deltas append live on the same coalesced bursts the delta
  log refetches on.
- **Heading** `Deltas (12)`; empty: canon's muted line.

### Cross-tab arrivals

An arrival into the inspector comes through 7b.4's
`diagnosticsHubStore.arrive(arrival, db)` and is held in the store,
carrying `targetBranchId` and `resolution` (C2). The body reads it
through 7b.4's `useHeldArrival('turns')`, never from the store, so a hub
covered by another plans and consumes nothing. 7b.4's
store call moves the selection. The route shows its loading line
whenever the selection is `resolving`, and mounts this body for a held
arrival only while the selection is `none` or `ready`, so the body
never draws a loading line or "Pick a story" of its own. It decides
through one pure function, `planArrival` (`arrival.ts`), of the
arrival, the captures, the delta row and the boundaries:

- **Not decided yet.** An arrival still `resolving`, or a user edit
  whose row and boundaries reads are in flight, plans `wait`: the tab
  shows what it showed, and nothing lands.
- **`resolution: 'aged-out'`**, whatever is selected:
  - a run arrival: canon's aged-out arrival state, naming the turn by
    `shortActionId`, with `[Open Call log]`, `[Open Logs]` and
    `[Open Delta log]`, each `arrive({ tab, actionId }, db)` into
    `calls`, `logs` or `deltas`;
  - a user-edit arrival (its branch's story couldn't be read): the
    dead-end state below, without its button.
- **`resolution: 'ready'`, a run arrival.** With the capture still
  resident: expand its turn, select the run, add its outcome to the
  chips if missing (the nudge rule, additive), scroll its row into
  view through the tree's `HubRowList` focus, on phone push the
  detail, then call `consumeArrival(held)` with the arrival it applied:
  one that replaced it during the reads stays held and is applied next.
  A capture that evicted since shows the aged-out state.
- **`resolution: 'ready'`, a user-edit arrival.** Read the row through
  7b.5's `readDeltaRow(db, focusBranchId, focusDeltaId)` and the
  branch's boundaries, find the turn by the rule above, then land as a
  run arrival does but at turn-scope, adding its runs' outcomes to the
  chips if the turn would hide. With no anchored turn, or none
  resident: the dead-end state, "This edit's turn has no capture in the
  buffer", with `[Open Delta log]` calling `arrive(…, db)` into
  `deltas` with the row's action id, `focusBranchId` and
  `focusDeltaId`. A row that can't be read shows the state without the
  button.
- **A state that can't land stays held.** The aged-out and dead-end
  states show while the arrival is held, and the next press in the tab
  calls `consumeArrival(held)`, so the state goes with the next
  interaction. 7b.4's `openTab`, a manual pick, `reset()`, an applied
  route param and a newer arrival drop it too.
- **Outbound** (`↗`) leaves the slot as it is, so returning to the tab
  finds the selection, expansion and open rows intact.

### The phone tier

- **List-first push** through `MasterDetailLayout`
  (`components/shells/master-detail-layout.tsx:55-67`) with
  `isRowSelected` bound to `detailPushed`.
- **Presses.** A header press toggles expansion. A trailing open action
  on the header pushes its turn-scope detail; canon says a header "may"
  push, and the press is taken by expansion. A run press selects and
  pushes.
- **The top bar** shows `back.Subtitle` after `Diagnostics · `:
  `entry #47` at turn-scope, `classifier <short id>` at run-scope.
- **Back** steps the detail back to the tree, then leaves the hub (C2).
- **The filter row** holds the outcome chips and 7b.4's
  `HubBranchPicker` with `size="xs"` (C2).
- **Sections** use the rows' phone shapes. Calls and Logs rows carry
  `↗` in the Sheet header alone, through `sheetAction`; a Deltas row
  keeps it at the end of its footer too, as canon has it. The gantt
  scrolls horizontally in its own container.

### Locale strings

The `turns.*` keys in the `diagnostics` namespace 7b.4 registers: the
kind labels, summary forms, `no entry`, `entry (removed)`, the run
count with plurals, section headings, caveat lines, empty lines, the
aged-out and dead-end states and their buttons, the open action and
the accessible labels. The registry entry's `label` reads the tab's
name from the same namespace.

### The action id on the classifier's description embeds

The provider embed path stamps a run's action id on every request it
captures: `EmbedCallOptions.actionId` (`lib/embedder/service.ts:21-27`),
in the options `embedTexts` and `embedRowsToVecOps` take last, reaches
`embedViaProvider` (`:55-59`). Per-turn retrieval, the close's range
embed and the run-time dimension probe pass it. The classifier's
description embeds are the one provider call a run makes without it. The
task's files and its unordered pair with Milestone 7c on
`periodic-classifier.ts` are C7's.

- **Bind at the three sites.** `classifierEmbedder()`
  (`lib/pipeline/definitions/description-embedder.ts:20-22`) becomes
  `classifierEmbedder(actionId)`, returning an `EmbedDescriptions` that
  closes over it. The three callers pass `ctx.actionId`:
  `per-turn.ts:429`, `per-turn-piggyback.ts:627` and
  `periodic-classifier.ts:283`.
- **The slot carries the id; the embed function doesn't.**
  `configureClassifierEmbedder` (`:11-13`) takes a function of
  `(texts, signal, actionId)`. `EmbedDescriptions`
  (`lib/classifier/reconcile.ts:36-39`) and every call of it in
  `lib/classifier` and `per-turn-creates.ts` stay as they are:
  `lib/classifier` is where Milestone 7c's reconcile timeout works.
- **`embedClassifierDescriptions`** (`lib/embedder-swap/app-deps.ts:512-530`)
  takes the id as an optional third parameter and adds `actionId` to the
  options it hands `embedTexts` (`:526-529`).
  `lib/boot/bootstrap.ts:248` wires it unchanged.
- **Two existing assertions change.** A test's two-argument stub still
  assigns to the slot, but:
  - `periodic-classifier.test.ts:1836` checks the embedder's exact
    arguments, so it gains `h.ctx.actionId`;
  - `lib/boot/bootstrap.test.ts:512` compares `classifierEmbedder()` to
    `embedClassifierDescriptions` by identity, which a closure can't
    meet. It calls the wired function and checks that
    `embedClassifierDescriptions` received the id, as the run-time
    probe's test below it does with its own mock. The returned value
    proves nothing: with no story open, the wired function and the
    unwired default both give empty vectors.
- **A cut row's warning joins its run.** `embedRowsToVecOps` logs
  `embedder.input_truncated` through the module logger with the id
  already in its options (`service.ts:163`). It passes
  `{ actionId: opts.actionId }`, so a row the local model cut short
  during a run shows in that run's Logs. Outside a run the line stays
  unattributed. Both assertions on the kind in `service.test.ts`
  (`:708`, `:724`) gain the third argument: at two, the one for a run
  that cut nothing could no longer fail.

### Canon, wireframe and docs this PR edits

- `diagnostics.md` → Tab 2:
  - Turn tree: beside R1's sentence, which the canon pass landed
    (entry labels from the database on the capture's branch), a
    placeholder while the read is loading and `entry (removed)` only
    from a read issued after the anchor was set; the singleton's
    `no entry` label; turns ordered by their earliest resident run; a
    selection made on a singleton follows its run into its turn.
  - Selection mechanic and Phone tier: the header's open action on
    phone; an arrival pushes the detail on phone.
  - Detail-pane composition: one virtualized list per pane, not one per
    section.
  - Phase timeline gantt: the failed bar is the last bar of the last
    phase entered.
  - Deltas: the positional set is the `user_edit` deltas inside the
    turn's span.
  - Buffer-truth indication: the Deltas line's test.
  - Cross-tab nav: an entry's place in the log and the span rule, in
    place of "latest anchor entry ≤ the edit's `log_position`"; the
    dead-end state for a user edit with no turn; the arrival's additive
    outcome nudge; a Delta log chip whose run has aged out sends no
    arrival, so the inbound sentence keeps the aged-out state for the
    Call log's and Logs' chips and for the
    [open capture's action chip](../../../../ui/screens/memory-probe/memory-probe.md#header-strip).
  - Implementation notes: the gantt is percentage-positioned `View`s
    re-rendered by one 200 ms interval, with Reanimated for the pulse
    only; the Deltas query's span is the rule's.
- `diagnostics.md` → Cross-tab nav (Delta log): its "latest anchor
  entry on `delta.branchId`" gives way to a pointer at the rule.
- `diagnostics.html`: the Tab 2 states this slice adds (the `no entry`
  singleton, the dead-end state, the phone open action), in the same
  commit as the prose. The catch-up the canon pass owns (C8) is not
  repeated.
- `docs/ui/component-inventory.md`: rows for the inspector's new
  components (the tab body, `TurnsBadge`, the turn tree, the detail
  pane and its context header, the phase gantt), with any build-ready
  row they replace dropped in the same commit.

## Scope: out

- The capture fields, anchors, summaries, the eviction mark and
  `LOG_ENTRIES_CAP`'s export: [Slice 7b.1](./01-capture-engine.md).
  Writing the `chapter-summary-regen` summary: Milestone 7c. The
  `translation-retry` summary and its label: Milestone 8.
- The hub's route, top bar, Back wiring, tab strip, registry, the
  story and branch selector with its "Pick a story" and loading states,
  `diagnosticsHubStore` with `setSlot`, `reset()` and the wipe,
  `arrive` and the pending arrival's `resolution`, the master-off
  state, `CallLogRow` and `LogRow` with their Sheets, `HubBranchPicker`,
  `HubRowList`, `PulseDot`, `HubTabBadge`, `format.ts`, Chip's tones,
  and the mouse Back button that leaves the hub with a detail pushed
  (recorded, not closed): [Slice 7b.4](./04-hub-shell-calls-logs.md).
- The delta query layer (`readTurnDeltas`, `readDeltaRow` and the
  rest), `useDeltaLogRefresh`, the lookups, `useDeltaRowViews`, and
  `DeltaLogHubRow` with its footer, turn chip and entry link:
  [Slice 7b.5](./05-delta-log.md). This slice adds `readTurnBoundaries`
  to that layer only (C4).
- Force-cancel from the inspector, and free-text or time filters on
  the tree: parked until signal, as canon has them.
- Cross-window aggregation on Electron: parked.
- Reconcile's embed timeout: Milestone 7c.
- Calls made outside a run: the wizard's (canon's Wizard carve-out),
  catalog fetches, `Test`, the settings screens' and the wizard's
  dimension probes, and the drain's, the swap's and story creation's
  embeds. They carry no action id, make no capture and show in the Call
  log only; nothing to build.
- The action id on the log lines a run still writes through the module
  logger, `embedder.input_truncated` aside
  ([Open questions](#open-questions)).
- The R1 to R5 canon text and the wireframe's catch-up to the
  2026-11-30 and 2026-12-01 designs: the canon pass (C8).

## Acceptance criteria

Unit tests run with `pnpm vitest run --project unit <file>`, stories
with `pnpm vitest run --project storybook <file>`. Story files are under
`components/diagnostics/inspector/`.

**The slot and the tree.**

1. `components/diagnostics/inspector/turns-slot.test.ts`: the initial
   slot has all three outcomes on, nothing expanded, no selection, no
   push and no note; each press updater clears `agedOutNote`; prune
   drops an expanded key and a selection whose captures are gone,
   raises the note, and keeps a selection resident on another story's
   branch. 7b.4's `lib/stores/ui/diagnostics-hub.test.ts` passes with
   the slot added: its reset case compares against the exported
   initial state, so the wipe covers the slot.
2. `components/diagnostics/inspector/group-turns.test.ts`: captures on
   branches outside the story are dropped; three runs on one anchor
   form one turn, runs in start order; turns order newest first by
   their earliest run; a capture with no anchor is a `run:` singleton; a
   turn whose per-turn capture is gone is a normal turn with the rest; a
   fork's copy of an entry id on another branch is another turn; a
   selection and an expansion stored under `run:<id>` resolve to the
   turn the run joins once its anchor is set.
3. `components/diagnostics/inspector/run-labels.test.ts`: each summary
   form above, the in-flight `—` and `closing…`, `· re-run`, `#<from>`
   for one entry, an aborted run's reason, `translation-retry` and a
   missing summary empty; durations through `formatDuration`, `——` in
   flight. `anchorLabel`: a read issued before the anchor was first
   seen gives the placeholder even when it lacks the anchor; a read
   issued after, missing it, gives `entry (removed)`; one holding it
   gives `entry #<n>`; no read yet gives the placeholder.
4. `turns-badge.stories.tsx`: danger with one `failed` run among
   completed ones, warning with an `aborted` and no `failed`, neutral
   with in-flight and completed only, the count unchanged by the
   outcome chips, and nothing rendered while the selection is `none` or
   `resolving`; the pill is `HubTabBadge`'s.
5. `turn-tree.stories.tsx` (play functions, role and accessible name):
   a turn with a per-turn run, a classifier pass and a chapter close
   shows one turn with three runs and `→ entry #47`, `#44–47` and
   `ch. 3`, and an aborted run shows its reason (Definition of done,
   "Every run groups under a turn"); a singleton shows `no entry`; a
   removed anchor shows `entry (removed)`; an anchor set after the
   branch's read was issued shows the placeholder, then `entry #<n>`
   once a later read holds it, never `entry (removed)` between; the
   buffer holding no turn for the story shows canon's empty state; an
   in-flight run ignores an outcome filter that excludes everything
   else; turning all three chips off shows the filters-hide-all state,
   and `[Clear filter]` restores them; the selected row has the tint
   and the left-edge bar.

**Selection and the detail pane.**

6. `detail-pane.stories.tsx`: turn-scope and run-scope headers with
   canon's fields; the header still shows when the chips hide the
   selected run; the no-selection state; the aged-out note after the
   selected capture is removed from the fixture, gone after the next
   press.
7. `components/diagnostics/inspector/gantt-layout.test.ts`: run-scope
   and turn-scope axes; a retried phase gives two bars on one row; an
   exit closes the latest open enter of its phase; an in-flight run's
   open bar ends at `now`; an ended run's unmatched enter ends at
   `endedAt`; a failed run's last bar is `failed`; a bar's duration is
   its exit's `durationMs`; a run with no events gives no rows.
8. `components/diagnostics/inspector/use-now.test.tsx` (jsdom, fake
   timers): re-renders every 200 ms while active, holds one interval
   however many renders, stops when inactive and on unmount.
9. `phase-gantt.stories.tsx` with a pinned clock: an in-flight run's
   open bar with its pulsing edge, turn-scope groups with run labels, a
   failed bar, a truncated bar, `No phase events recorded.`; a 1 ms
   phase on a 10 s axis renders 4 px wide (its measured box) and its
   label reads `<0.01s`; and a phone-width canvas where the gantt scrolls
   horizontally and the pane doesn't.
10. `components/diagnostics/inspector/buffer-truth.test.ts`: the Calls
    line on with the mark at or after the earliest start and off before
    it or `null`; the Logs line on only with a full buffer whose oldest
    entry is newer than the earliest start; the Deltas line on for a
    turn with no resident per-turn run, off for a turn anchored to the
    opening, off at run-scope.
11. `detail-pane.stories.tsx`, the sections: `showActionChip` false at
    run-scope and true at turn-scope; counts; each caveat line; each
    empty line; `↗` on each row kind as `trailingAction`, calling
    `arrive(…, db)` with the row's tab, action id and focus; on tablet
    the open Calls row and the open Logs row are independent, and each
    survives a tab switch and back through the slot.
12. `detail-pane.stories.tsx`: rows inserted at the top of Calls while
    the pane is scrolled to Logs leave the first visible row where it
    was (web).

**User edits and the Deltas section.**

13. `components/diagnostics/inspector/turn-spans.test.ts`: on a
    production-shaped log (the user action and reply sharing an action
    id) and a seed-shaped one (one action id per entry), an edit after a
    reply belongs to that reply's turn; the next turn's user action
    belongs to its own turn; an edit before the first turn belongs to
    the opening; an edit after a pending user action belongs to no turn;
    a turn's span ends at a pending user action's create; a removed
    anchor has no span and its edits fall to the turn before; gaps from
    prunes change nothing.
14. `readTurnBoundaries`' test in `lib/history/`, against the migrated
    test database: on a branch with an opening, two turns and a fork,
    `readTurnBoundaries(db, branchId)` returns each non-system entry
    with its position, kind and create position, the opening's null,
    and only the branch's own rows. Its query plan
    (`EXPLAIN QUERY PLAN`) shows `deltas_chain_idx`, as C4 requires.
15. `detail-pane.stories.tsx`, the Deltas section: turn-scope lists the
    runs' deltas and a user edit inside the span once each; run-scope
    lists the run's only; the footer's `↗` and turn chip per scope.

**Arrivals.**

16. `components/diagnostics/inspector/arrival.test.ts`, `planArrival`:
    an arrival still `resolving`, and a user edit whose reads are in
    flight, plan `wait`, never a loading state; a `ready` run arrival
    with its capture resident lands on that run, its outcome added to
    the chips; one whose capture evicted since gives the aged-out
    state; `aged-out` gives it for a run and the dead end without a
    button for a user edit; a `ready` user edit lands on its turn at
    turn-scope, or gives the dead end, with the button only when the
    row was read; on phone a landing sets `detailPushed`.
17. `turns-tab.stories.tsx`, run arrivals seeded through `arrive` onto
    a branch of a ready story (no read) and the user-edit plans rendered
    from `planArrival`'s results: a landed arrival calls
    `consumeArrival(held)` once; the aged-out state shows canon's copy with
    the short id and three buttons, each calling `arrive(…, db)` into
    its tab with the action id; while a plan is `wait` the body shows
    what it showed, with no loading line and no "Pick a story"; the
    dead end shows until the next press in the tab, which consumes the
    arrival; a turn-scope row's chip selects its run.

**The phone tier.**

18. `turns-slot.test.ts`: `back.isPushed(state)` follows
    `state.slots.turns.detailPushed` and ignores every other slot;
    `stepBack` clears it and keeps the selection. A hook test,
    `components/diagnostics/inspector/use-clear-push-off-phone.test.tsx`:
    the two-pane form clears `detailPushed` when the tier leaves phone.
19. `turns-tab.stories.tsx` at phone width: the tree with the outcome
    chips and `HubBranchPicker` at `xs`; a run press pushes the detail;
    a row's expansion opens its Sheet, with `↗` in its header, and isn't
    in the slot; the header's open action pushes turn-scope; the
    subtitle names the selection (`Diagnostics · entry #47`, or the kind
    and short id at run-scope).

**End to end and device.**

20. New `e2e/tests/diagnostics-inspector.spec.ts`, diagnostics on,
    `pnpm test:e2e -- diagnostics-inspector` passing after
    `pnpm build:web`:
    - a turn run under the mock's `cutNextNarrative()`, so the per-turn
      run logs `provider.reply_cut_off` through its run logger
      (`lib/pipeline/definitions/per-turn.ts:123`, `:368`, `:386`); a
      clean mocked turn may log nothing, since the logger records only
      error, warn and debug and the seed turns on `enabled` alone
      (`e2e/harness/seed.ts:250-264`). The inspector's turn holds the
      per-turn run; its Calls row's `↗` opens the Call log with the
      Turn tag and the call expanded; back on the inspector the run is
      still selected; the same for the `provider.reply_cut_off` row into
      Logs, and a Deltas row into the Delta log on its row;
    - with a chapter close held open by the mock (`holdNextStructured`),
      the hub opened over the reader shows the close's run as running
      with an open bar, and after the release as completed with its
      `ch. N`, its Deltas section holding the close's writes with no
      reload (Definition of done, "The inspector follows a run live");
    - a user edit made after the turn, reached from its Delta log row's
      chip, selects that turn at turn-scope, and its Deltas section
      lists the edit;
    - at phone width (`setWindowWidth`), a run press pushes the detail
      and the top bar's back arrow returns to the tree, still in the
      hub.
21. The device check, recorded in Implementation notes and never
    blocking the PR: on the slot emulator at phone width, with a run's
    detail pushed, Android's hardware back returns to the tree and a
    second press leaves the hub (C2 wires `useMasterDetailBack` for
    this); and a turn's Calls section growing while the pane is
    scrolled to Logs keeps the rows in view
    (`maintainVisibleContentPosition`).

**The classifier's description embeds.**

22. New `lib/pipeline/definitions/description-embedder.test.ts`:
    `classifierEmbedder('act_1')` hands the configured function the
    texts, the signal and `act_1`; with nothing configured it returns
    empty vectors.
23. `lib/embedder-swap/app-deps.test.ts`, on a provider-backed story:
    `embedClassifierDescriptions` with an action id reaches
    `embedViaProvider` with it, and with none, none. The file's spy on
    `@/lib/ai/embedding` shows it, as in the case for
    `composeRetrievalEmbedDeps`; a mock of the `@/lib/ai` barrel doesn't
    reach the embedder's lazy import.
24. `per-turn.test.ts`, `per-turn-piggyback.test.ts` and
    `periodic-classifier.test.ts`: a configured embedder receives the
    run's action id. `lib/boot/bootstrap.test.ts`: the embedder boot
    wires is `embedClassifierDescriptions`, called with the id.
25. `git diff --stat main -- lib/classifier` prints nothing for this
    slice's PR.
26. `lib/embedder/service.test.ts`: `embedRowsToVecOps` with an action id
    logs `embedder.input_truncated` with that id, and with none, with
    none; a run that cut nothing logs no such line.

**Mutation checks**, each recorded in the PR (copy the file aside,
mutate, run, restore with `cp`; never `git stash`):

27. Each turns its named test red: the in-flight bypass of the outcome
    filter removed (5); the `run:` key resolution dropped (2); prune
    keeping a gone key (1); `anchorLabel` trusting a read issued before
    the anchor was seen (3); the pairing closing the earliest open
    enter (7); `useNow` starting an interval per render (8); the Logs
    line skipping its full-buffer test (10); the Deltas line ignoring
    the opening (10); a span ending at the next reply instead of the
    next entry (13); the opening's span starting at 1 (13);
    `planArrival` landing without checking the capture is still
    resident (16); `formatDuration` giving a 1 ms bar `0.00s` (9); the
    id dropped in `classifierEmbedder` (22), in
    `embedClassifierDescriptions` (23), at each of the three sites (24)
    and on the truncation warning (26).

**Shared files** ([C7](../milestone.md#c7--shared-files)).

28. Milestone 7c
    ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)):
    if its reconcile timeout or prompt-budget work landed first,
    `periodic-classifier.ts` keeps its circuit breaker and its moved
    summary beside `classifierEmbedder(ctx.actionId)`; if this slice
    landed first, 7c keeps the bound id. `EmbedDescriptions` is 7c's to
    change either way. If
    [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
    has landed, the pass's `deps` keeps `embedBreaker` beside
    `embedDescriptions: classifierEmbedder(ctx.actionId)`, and
    `scoreDescriptions` keeps its trailing `opts.breaker`, since
    criterion 25 still holds. If
    [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
    has landed, `per-turn.ts:429` and `per-turn-piggyback.ts:627` sit
    beside its `blockCutOff` lines, which stay: the narrative report's
    build (`per-turn.ts:459-468`) and the fallback rebuild
    (`per-turn-piggyback.ts:664-675`). If
    [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
    has landed, `periodic-classifier.ts:427` and `per-turn.ts:605` keep
    `chapter-summary-regen` in their `blockedBy`. 7c.3's, 7c.6's and
    7c.7's docs carry the mirrors.

**Docs and gates.**

29. The canon, wireframe and component-inventory edits under Scope: in
    are in the PR, the wireframe in the same commit as the prose
    (review check).
30. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs`, `pnpm test:run` and `pnpm test:e2e` pass. On a
    many-core machine, where a whole-project Storybook run aborts, the
    unit project and the Storybook project in chunks stand in for
    `pnpm test:run` locally, and CI runs it whole
    ([lesson](../../../lessons-learned/storybook-load-flake-zero-failed-tests.md#how-to-apply)).

## Tests

- **Unit (vitest, `--project unit`).** The pure parts carry the logic:
  grouping, labels and `anchorLabel`, the gantt layout, the caveats, the
  spans, the slot updaters, `planArrival`, the tick and the phone push
  hook. The unit project can't render RN-Web chrome (lesson), so view
  tests are stories. Every new assertion is mutation-checked; green
  alone proves nothing here.
- **Database.** `readTurnBoundaries` against the migrated test
  database, with its query plan.
- **Stories (storybook project, play functions).** Every state named
  above, on the view components with fixture data, at desktop and phone
  widths; the in-flight states with a pinned clock. Stories seed the
  diagnostics store through its sinks and the hub store through its
  actions, as 7b.4's do.
- **E2E (desktop).** The four cases of criterion 20: the jumps the
  milestone names, the live close, the user-edit jump through the
  database read, and phone Back.
- **Device.** Criterion 21 on the slot emulator: Android's hardware
  back on a pushed detail, and `maintainVisibleContentPosition` under a
  burst of rows. It never blocks the PR.
- **The classifier task** is unit-tested alone, by criteria 22 to 26.

## Open questions

- **Log lines a run writes with no action id.** Canon wants the run's
  id on every line logged during a run
  ([`actionId` threading](../../../../observability.md#actionid-threading)),
  and a line without it is missing from the inspector's Logs. Three go
  through the module logger today:
  - `embedder.local_runtime_failed`
    (`lib/embedder/local/runtime.ts:41`, `local/cancel.ts:15`):
    `embedLocal` takes no id. The run reports the failure with its id
    all the same, in `pipeline.phase_failed`, or in
    `classifier.description_embed_failed` for a description embed;
  - `retrieval.duplicate_entry_positions`
    (`lib/retrieval/buffer.ts:41`): the id would pass through
    `readPromptBuffer` and `readScanEntries`;
  - `retrieval.status_sink_failed` (`lib/retrieval/run.ts:298`): the id
    would join `RetrievalDeps`. Per-turn retrieval's callback catches
    its own failure and logs it with the id
    (`per-turn-retrieval.ts:117-128`), so the app doesn't reach this
    line.

  Default: the classifier task fixes any that is a one-line change, and
  the rest are accepted. As read above, none is one line.

- **Scroll anchoring on native.** `maintainVisibleContentPosition` on
  React Native 0.83 is the assumption `HubRowList` rests on. The later
  fix for holding position through rapid updates is backported
  (`patches/@react-native__virtualized-lists.patch`), so whether a
  close's burst of rows still jitters on Android is for the device check
  (criterion 21); the fallback is to hold inserts while scrolled away
  from the top and show them on return to it.
- **An arrival into the Delta log can end before its row is reached.**
  The native list steps down to a deep row for seconds, about 6 s to one
  250 deep on the emulator ([triage](../../../triage.md)).
  `onFocusDone` doesn't prove that the row was reached: the user's own
  scroll ends the focus before that, and on Android those seconds are the
  ones in which a user is likely to scroll. The Delta log's tint then
  plays off screen and the arrival is over. This slice's `↗` sends the
  first such arrival. Found in Slice 7b.5 (2026-12-25).
- **Open rows the list doesn't know of.** The pane leaves `expandedId`
  unset so that a Calls row and a Logs row stay open at once
  ([The detail pane](#the-detail-pane)). On native `HubRowList` holds its
  place at the top only for the row `expandedId` or `focusId` names, so
  arriving rows can push an open row out of the window and unmount it,
  its phone Sheet with it; on web the row isn't kept mounted either
  ([7b.4 → For later slices](./04-hub-shell-calls-logs.md#for-later-slices)).
  Default: a `HubRowList` prop that names every open key, each treated
  as `expandedId` is. Planning settles it. Found at Slice 7b.4's review
  (2026-12-24). A Deltas row belongs here too: its viewer is a Sheet at
  every tier.
- **The Logs caveat reads index 0 as the oldest entry.** Scope: in and
  canon
  ([Buffer-truth indication](../../../../ui/screens/diagnostics/diagnostics.md#buffer-truth-indication-on-cross-cut-sections-per-turn-inspector))
  compare the scope's earliest run start with
  `logEntries[0].emittedAt`. `logEntries` is ordered by arrival: a main
  record drained late, or an entry `holdGatedLogs` released, sits at its
  arrival index with an earlier `emittedAt`. At index 0 it hides the
  caveat from a run that did lose lines. Default: the store keeps the
  largest `emittedAt` it has dropped, as `lastEvictedTurnCallAt` does
  for calls, and the caveat reads that. Found at Slice 7b.1's canon pass
  (2026-12-23).
- **The Calls caveat's copy no longer fits its rule.** The muted line
  says "predates the call buffer's oldest entry". Under tiered eviction
  a run can lose a call and still have older ones in the buffer, so the
  sentence can be false when the caveat is right. Default: keep "some may
  have aged out" and drop the rest, in canon, in the wireframe
  (`diagnostics.html:844`) and in the i18n key. Found with the entry
  above.
- **What Slice 7b.1's captures hold that this doc doesn't say.** Found
  at its review (2026-12-23).
  - An `outcomeReason` backed by an error's detail can span several
    lines, and the run row shows it on one. Default: the row takes the
    first line, and the detail pane the whole text.
  - `'user-cancel'` also names a preempted run, a head-reversal
    interrupt and a cancel at a chain's swap, so copy that says the user
    cancelled can be false.
  - The head read runs before the run settles user writes, so an anchor
    can name an entry a user write just removed. `entry (removed)`
    covers it.
  - `handleEvent` records a produced entry only for a `produced-entry`
    run (`per-turn` alone), and an `exit` always carries `durationMs`,
    so the bar's "else end minus start" is for an open or unmatched
    `enter` only.
- **Which held arrival to consume.** `consumeArrival(held)` compares by
  identity with the arrival the store holds now, and the store replaces
  that object when a `resolving` turns arrival becomes `ready` or
  `aged-out` (`lib/stores/ui/diagnostics-hub-arrival.ts`). An earlier one
  consumes nothing, and the arrival stays held. Default: the body consumes
  the object `useHeldArrival('turns')` gives at that moment, and drops a
  plan made from an earlier one. Found in Slice 7b.5 (2026-12-25).
- **The viewer's title loses its time beside a header button.** The title
  takes two lines at most. At 320 px a button labelled `Open in Delta log`
  leaves it 128 px, and `Delta · update · Entity · Kael · 2h ago` already
  loses its time; with a dated time it is lost on desktop too, from a
  target name of 8 or 9 characters. `Delta log` fits for `Kael` at
  `2h ago`. With no button a long target name does it too. Measured
  behind a branch label cut at 20 characters: at 320 px from about 31
  characters at `2h ago`, 26 at a dated time and 20 with a year. This
  slice's rows carry no branch label, and a 40-character name without one
  still fit at 320 px. `JSONViewer` has no title suffix that never
  shrinks. Default: a short label for this slice's button; whether the
  viewer gains a suffix is this slice's call. Found in Slice 7b.5
  (2026-12-25).
- **The review cap.** About 53 non-doc files at this scope, 13 of them
  the classifier task's, well under CodeRabbit's 100.

## Implementation notes

_Populated at finish: notable deviations from the plan and resolved developer decisions._
