# Slice 7b.5 — The delta log

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** [Slice 7b.3](./03-change-prose.md), whose prose words
  every row, and [Slice 7b.4](./04-hub-shell-calls-logs.md), whose shell
  the tab mounts in
  ([Dependency graph](../milestone.md#dependency-graph)). The first
  task, the measurement, needs neither and may start before they land.
- **Blocks:** [Slice 7b.6](./06-per-turn-inspector.md), whose Deltas
  section calls this slice's second read and embeds its row host;
  Slice 7b.7, which takes the entry link and the refresh hook; and
  Slice 7b.8, which follows the hub's conventions.
- **Contracts:** provides
  [C4](../milestone.md#c4--the-delta-logs-query-lookups-and-row) whole.
  Consumes [C2](../milestone.md#c2--the-hubs-shell) and
  [C3](../milestone.md#c3--change-prose-for-twelve-tables). Follows
  [C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon).
- **Gated by C8:** no. R1's and R2's canon text is written.
- **Shares files, all ordered by the graph but the migrations (C7):**
  - `lib/history/` (the barrel, and `prose-fields.ts` if the path arm
    below needs its known paths exported),
    `components/history/history-tab.tsx`,
    `components/history/use-diff-outcomes.ts` and
    `locales/en/history.json`, after 7b.3.
  - The hub store (`lib/stores/ui/diagnostics-hub.ts`),
    `components/diagnostics/tabs.ts`, `locales/en/diagnostics.json` and
    the hub's E2E locators, after 7b.4. 7b.6 adds its own slot and entry
    after this slice.
  - This slice's delta query module, to which 7b.6 adds
    `readTurnBoundaries` after this slice lands (C4).
  - `package.json` gains one `bench:` script line.
  - A migration, only if the measurement asks for one, under C7's rule:
    generated last, on current `main`, so after Milestone 7's one
    migration, `0026_m7_reader_font_scale`. Of it,
    [Slice 7b.2](./02-probe-capture-simulator.md)'s (`probe_captures`
    recreated) and Milestone 7c's Slice 7c.5's (the lore cap column on
    `app_settings`), each that merges is regenerated on top of the ones
    before it. No edge orders the three.
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  The migrations alone:
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
  adds one, the lore cap column on `app_settings`, and starts on day
  one. If this slice adds its index, the migration rule above holds the
  two (criterion 29).
- **Size:** about 22 tasks. The measurement 1; the index decision with
  the plan test 1; the page read in both scopes 1; the SQL filters with
  the count, the focus read and the inspector's read 1; the name map and
  text match 2; the lookups loader 2; the humanizer 1; `useDiffOutcomes`
  1; `branchLabel` 1; the row views and host 2; the turn chip and the
  entry link 1; the refresh hook 1; the store slot, registry entry and
  badge 1; the toolbar with its empty and failed states 1; the list on
  7b.4's `HubRowList` 1; the arrival 1; stories 1; E2E 1; canon, the
  wireframe and the inventory, mutation checks and gates 1. The layout's 15
  counted the name map, the lookups and the list as one task each. If
  planning lands well past 24, split into two stacked PRs: the data
  layer (the measurement through `useDiffOutcomes`, and the refresh
  hook, no screen) as the lower, and the tab and row host as the upper.

## Goal

The Diagnostics Hub's Delta log lists every persisted write of the
selected story, on one branch or all of them, each row worded and named
on its own branch. This slice delivers a measured, paged query layer
over `deltas` in both scopes with every filter in SQL, the inspector's
read by action ids and a position span, a refresh hook other reads
join, a per-branch name map for the free-text filter, a database loader
for names, entry and chapter labels and world time per row branch (R1),
a twelve-table row host with its footer controls and entry link (R2),
`DeltaLogRow.branchLabel`, and the tab itself: its filters, scope,
badge, focus arrival, empty states and virtualized load-older list.

## Background

Nothing reads `deltas` the way the hub needs. World's and Plot's
History read one row's lineage on one branch (`lib/history/query.ts`),
name refs from the working-set stores, which hold one branch
(`components/history/history-tab.tsx:54-71`), and humanize seven tables
(`lib/history/humanize.ts:53-58,116-135`). The table's indexes serve
the chain walk and the log position, nothing else (`deltas_chain_idx`
and `deltas_log_position_uniq`), so the hub's reads have an
unknown cost on a long story until measured. Slice 7b.3 words all
twelve tables and leaves the host its lookups. The shell, the store,
the registry, the arrival call, the branch picker, the format helpers,
the shared row list and the Raw JSON viewer's title and header action
are 7b.4's. Where this summary and canon differ, canon wins.

## Required reading

- [milestone.md → C4](../milestone.md#c4--the-delta-logs-query-lookups-and-row),
  whole; [C2](../milestone.md#c2--the-hubs-shell) (the registry, the
  store, the selector, branch reads, cross-tab arrival, rows other tabs
  embed) and [C3](../milestone.md#c3--change-prose-for-twelve-tables)
- [Slice 7b.4 → Exports for 7b.5, 7b.6 and 7b.7](./04-hub-shell-calls-logs.md#exports-for-7b5-7b6-and-7b7),
  whose names are binding, with
  [The cross-tab arrival](./04-hub-shell-calls-logs.md#the-cross-tab-arrival-c2),
  [The route](./04-hub-shell-calls-logs.md#the-route-c2) (what the
  shell shows before a body mounts),
  [The row list](./04-hub-shell-calls-logs.md#the-row-list) and
  [For later slices](./04-hub-shell-calls-logs.md#for-later-slices), its
  notes for this slice
- [milestone.md → C7](../milestone.md#c7--shared-files) (the
  `lib/history/` and Migrations bullets) and
  [C8](../milestone.md#c8--canon)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "The delta log reads any branch" and "A row opens its entry"
- [milestone.md → Open questions](../milestone.md#open-questions): R1,
  R2, "Unaudited" (its C4 items are read at this slice's planning) and
  "Facts a slice's first task settles"
- [diagnostics.md → Tab 5, Delta log](../../../../ui/screens/diagnostics/diagnostics.md#tab-5--delta-log),
  whole, and
  [Cross-tab nav substrate](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-substrate)
- [diagnostics.md → Nudge rule](../../../../ui/screens/diagnostics/diagnostics.md#nudge-rule)
  and [Turn Tag chip](../../../../ui/screens/diagnostics/diagnostics.md#turn-tag-chip),
  which Tab 5's arrival inherits
- [diagnostics.md → Deltas (Per-turn inspector)](../../../../ui/screens/diagnostics/diagnostics.md#deltas-per-turn-inspector)
  and [Cross-tab nav (Per-turn inspector)](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-per-turn-inspector):
  what 7b.6 asks of the second read and where the turn chip lands
- [diagnostics.md → Story selector](../../../../ui/screens/diagnostics/diagnostics.md#story-selector)
  and [Mobile expression](../../../../ui/screens/diagnostics/diagnostics.md#mobile-expression)
- [delta-log-row.md](../../../../ui/patterns/delta-log-row.md), whole:
  [Compound API](../../../../ui/patterns/delta-log-row.md#compound-api),
  [Meta line](../../../../ui/patterns/delta-log-row.md#meta-line),
  [Footer](../../../../ui/patterns/delta-log-row.md#footer) and
  [Click behavior](../../../../ui/patterns/delta-log-row.md#click-behavior)
- [architecture.md → Delta history diff resolution](../../../../architecture.md#delta-history-diff-resolution),
  whole; above all
  [Consumer flow](../../../../architecture.md#consumer-flow) (the duties
  a second host owes the cache) and
  [Search is orthogonal](../../../../architecture.md#search-is-orthogonal)
- [world.md → Change prose](../../../../ui/screens/world/world.md#change-prose)
  (a chapter ref, world time, sideless views) and
  [History tab](../../../../ui/screens/world/world.md#history-tab)
  (search, refresh and failed load, which the hub adapts)
- [data-model.md → Diagram](../../../../data-model.md#diagram) (`deltas`
  and its two indexes), [Branch model](../../../../data-model.md#branch-model)
  (the branch-copy manifest: copies keep id, position, action id and
  time) and [Era flips](../../../../data-model.md#era-flips)
- [principles.md → Stack-aware Return](../../../../ui/principles.md#stack-aware-return)
  (one story's screens on the stack at a time, with App Settings and the
  hub kept in place), which the entry link rests on
- [lists.md → Load-older](../../../../ui/patterns/lists.md#load-older--log-shaped-unbounded-lists),
  [Composing virtualization with load-older](../../../../ui/patterns/lists.md#composing-virtualization-with-load-older)
  and [Library choice](../../../../ui/patterns/lists.md#library-choice)
- [data.md → Raw JSON viewer](../../../../ui/patterns/data.md#raw-json-viewer--shared-modal-pattern),
  [toolbar.md → Compound API](../../../../ui/patterns/toolbar.md#compound-api)
  (which children the narrow layout wraps together) and
  [Cross-tier overflow rule](../../../../ui/patterns/toolbar.md#cross-tier-overflow-rule)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure),
  [State placement](../../../../code-conventions.md#state-placement),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Fixture and seed contract](../../../../testing.md#fixture--seed-contract)
  (the seeded hero fork) and
  [Selector strategy](../../../../testing.md#selector-strategy)
- [rn-primitives' native Portal drops custom contexts → How to apply](../../../lessons-learned/rn-primitives-portal-context.md#how-to-apply)
  (the badge renders in the phone Select's portal) and
  [`className` on a Reanimated view → How to apply](../../../lessons-learned/nativewind-classname-on-animated-view.md#how-to-apply)
  (the focus tint on native)

## Scope: in

### First task: the measurement (C4, C7)

- **The fixture.** A 10,000-delta story, built by a bench file on the
  migrated test database, as `bench/history-cost.test.ts` builds its
  30,000-delta branch: `createTestDb`, prepared inserts in one
  transaction, `seededRandom` from `bench/fixture.ts`. It is not a
  `scripts/seed` mode: the dev and E2E seeds stay as they are.
  - `main` holds 10,000 deltas over about 1,250 turns: each turn an
    entry create and its fold's writes under the turn's action id;
    user edits under their own; retrieval bumps on awareness rows; a
    chapter close every 60 turns writing about 300 deltas under one
    action id; `created_at` rising with the position.
  - A fork at row 6,000 copies those rows verbatim (id, position,
    action id, time) and adds 1,000 of its own, so `All branches`
    reads 17,000 rows.
  - A second story of 10,000 deltas shares the table, so a read that
    scans more than its own story shows it.
- **The runner.** `bench/delta-log-cost.test.ts` in the `bench` vitest
  project, run with a new `pnpm bench:delta-log`. Like the other
  benches it asserts nothing. For each read it prints the median and
  p90 and `EXPLAIN QUERY PLAN`:
  - `This branch` and `All branches`: the first page and a page 9,000
    rows down;
  - each filter alone: one source, one table, `Last 1h` with few rows
    in the window, the action id of a 300-delta close, and a free text
    matching about 30 targets;
  - the count in both scopes;
  - the free text's name-map load (`loadDeltaNameMap`) for one branch,
    and for both branches as `All branches` loads them;
  - the focus row's read by `(branchId, id)`, the free text's test on
    it, and the arrival's load down to a row 250 deep inside a close's
    action, in both scopes;
  - the inspector's read: a turn's three action ids, and a close's
    action with a user-edit span.
- **The decision.** The app never runs `ANALYZE` (no `sqlite_stat1`;
  nothing in `lib/db` or `electron/db` issues it), so SQLite plans these
  reads without statistics, and a plan's shape doesn't depend on the
  table's size. Proposed rule, for planning to confirm with the
  developer: a read needs an index when its plan scans `deltas`, or
  sorts a whole story's rows, and its median exceeds 20 ms on the
  desktop bench. Candidates the bench prices: one on branch, action id
  and position for the Turn tag, the arrival and the inspector's read;
  one serving `All branches`' `created_at` ordering and the time range.
  The numbers, the plans and the decision go in Implementation notes.
- **If an index is added**, it is declared in `system.table.ts`, the
  migration is generated with `pnpm db:generate` last, on current
  `main`, under C7's rule, and the plan test below names it.
- **Android.** Plans run on expo-sqlite's bundled SQLite, also without
  statistics. Recording them once on the slot emulator is optional and
  never blocks the slice.

### The query layer (C4)

New files under `lib/history/`, exported from its barrel. C4 pins
`readTurnDeltas`; the other names are this slice's, and 7b.6's planning
reads them here. The reads live in one module, `delta-log-query.ts`,
which 7b.6 later extends with `readTurnBoundaries` (C4): a read of each
entry's create position, whose plan must use the chain index
(`deltas_chain_idx`). So the module keeps its shared
pieces (the scope type, the plan test's helper) where a new read can
use them without changing the existing signatures, and the plan test
file takes 7b.6's case beside these.

```ts
type DeltaLogScope =
  | { kind: 'branch'; branchId: string } // This branch
  | { kind: 'story'; branchIds: readonly string[] } // All branches

type DeltaLogFilters = {
  sources: readonly Delta['source'][] | null // null: every source
  tables: readonly DiffTable[] | null // 7b.3's twelve; null: every table
  since: number | null // created_at lower bound (ms); null: all time
  actionId: string | null // the Turn tag
  text: DeltaLogTextMatch | null // from matchDeltaLogText
}

// The last row of a page: its four ordering columns.
type DeltaLogCursor = { createdAt: number; logPosition: number; branchId: string; id: string }

function loadDeltaLogPage(
  db: DbCtx['db'],
  query: {
    scope: DeltaLogScope
    filters: DeltaLogFilters
    cursor: DeltaLogCursor | null
    limit?: number
  },
): Promise<{ rows: Delta[]; next: DeltaLogCursor | null }>

function readDeltaRow(db: DbCtx['db'], branchId: string, id: string): Promise<Delta | null>

function countDeltaLog(db: DbCtx['db'], scope: DeltaLogScope): Promise<number>

// 7b.6's read. Bounds are log positions, both inclusive; `to: null` runs to the branch's head.
function readTurnDeltas(
  db: DbCtx['db'],
  query: {
    branchId: string
    actionIds: readonly string[]
    userEdits: { from: number; to: number | null } | null
  },
): Promise<Delta[]>
```

- **Ordering and cursors**, canon's. `This branch` orders by
  `log_position DESC` and pages on the position, which the unique index
  `(branch_id, log_position)` serves. `All branches` orders by
  `created_at DESC, log_position DESC, branch_id ASC, id ASC` and pages
  on all four. The four don't sort one way, so the cursor condition is
  spelled out column by column, not as one row-value comparison. Pages
  hold 50 rows, World's chunk size.
- **Every filter narrows the read (C4).** Source and target table are
  `IN` lists, and an empty selection returns no rows (canon's "No
  min-selection enforcement"). The target tables are typed as 7b.3's
  `DiffTable`, and the Target filter's options come from its
  `DIFF_TABLES`, so the twelve are listed in one place. The time range is
  `created_at >= since`, with `since` computed from the preset at each
  read, so a refresh moves the window. The action id is an equality.
  The free text is below.
- **Retrieval bumps are listed.** World's query leaves them out
  (`NOT_RETRIEVAL_BUMP`, `lib/history/query.ts:127-130`); the hub lists
  every delta, and canon has Diagnostics inspect visible bumps
  ([Walk algorithm](../../../../architecture.md#walk-algorithm)). Its
  rows request the bump's walk, which the cache records because it was
  requested.
- **The focus row's read** is a primary-key lookup on
  `(branch_id, id)`.
- **The free text's test on the focus row** runs the filtered read
  itself, restricted to that row's `(branch_id, id)`: the page read with
  the slot's free text and the row's key, so the one predicate the list
  uses decides whether the text hides the row. An empty result means
  hidden.
- **The count** is the unfiltered row count of the scope: one branch,
  or the sum over the story's branches, copies included.
- **The inspector's read** (C4) returns the rows on `branchId` whose
  action id is one of `actionIds`, and, when `userEdits` is set, the
  `user_edit` rows whose position falls in the span. It filters on the
  branch, since a fork copies deltas with their action ids
  (`lib/db/branch-copy/manifest.ts:91`). Ordered `log_position DESC`,
  unpaged: a turn's writes are bounded by its runs, and the measurement
  prices a close's. 7b.6 computes the span; this slice only reads it.

### The free-text filter (C4)

```ts
function loadDeltaNameMap(db: DbCtx['db'], branchId: string): Promise<DeltaNameMap>
function matchDeltaLogText(text: string, maps: ReadonlyMap<string, DeltaNameMap>): DeltaLogTextMatch
```

- **A name map per branch in scope**, loaded only while the free text
  isn't empty: when the text turns non-empty, again on each refresh while
  it stays so, and on a scope change for the branches not held yet, never
  per keystroke. With no
  text, no map loads, so a live run's refresh bursts read none. A map
  holds, for each target row on the branch, the target display name the
  row shows (below), keyed by `(table, id)`. `All branches` loads one
  per branch of the story. The bench prices the load.
- **The match** runs in memory, on substrings, as canon's Tab 5 filter
  says, where World matches word starts
  (`startsAWord` in `lib/history/field-labels.ts`). Text is compared
  through `searchText`, beside it. The matched text is the whole display
  name, table prefix included, so `Entity` matches every entity row.
- **The ids reach SQL keyed on branch, table and row id together.**
  `inJsonList` keys one column (`lib/history/link-ends.ts:113-115`), so
  the arm binds one JSON array of the three joined, or of triples; a
  row renamed on one fork matches, or misses, only that branch's rows.
- **The field-path arm** keeps World's label-matched paths and its
  `json_type` presence test (`query.ts:84-87`), on `update` rows only,
  and drops `freeTextCondition` (`query.ts:61-66`, `:133-139`), which
  matches old values and which canon excludes for the hub
  ([Search is orthogonal](../../../../architecture.md#search-is-orthogonal)).
  Per table, the arm tests the known paths whose raw path or label
  contains the term, which also covers the raw paths a row's target
  line shows. A relationship's paths match its sideless labels
  (`Character A's view`), through 7b.3's sideless `fieldPathLabel`.
- **The name match reaches whatever name the row shows:** a live row's,
  a deleted row's from its latest delete payload on the branch, that of a
  link row or a translation a parent's delete took with it, and an
  entry's label. One function builds the name for the row and for the
  filter.
- The read waits 250 ms after the last keystroke, as World's search
  does (`components/history/history-tab.tsx:31`).

### Refresh: a hook other reads join (C4)

```ts
// components/diagnostics/delta-log/use-delta-log-refresh.ts
function useDeltaLogRefresh(onRefresh: () => void): void
```

- **One hook, three triggers.** It calls `onRefresh` at most once per
  burst on: the pipeline bus's `delta_emitted` and
  `delta_group_emitted` (`pipelineEventBus.subscribe`,
  `lib/pipeline/runtime/event-bus.ts:20-29`), which the orchestrator
  emits after the write commits (`orchestrator.ts:263-264`);
  `onLogRewritten` (`lib/actions/delta/post-commit-hook.ts:9`), for any
  branch; and the hub route regaining focus. A delta event names no
  branch (`lib/pipeline/types.ts:89-91`), so any fires it.
- **The regained focus comes from the hub store, not a navigation
  hook.** 7b.4's route bumps `focusTick` in the hub store each time it
  regains focus, and the hook subscribes to that value. The hook runs
  where no navigation context exists: in the badge inside the phone
  Select's portal, which mounts outside the navigator
  (`app/_layout.tsx:155-164`), and in Storybook, where `useFocusEffect`
  throws (`hooks/use-master-detail-back.ts:17-19`). So it calls no
  `useIsFocused` or `useFocusEffect`. It rests while another screen
  covers the hub, which it reads through `useIsRouteFocused`: with no
  navigation context that always reads focused, so the badge in the
  portal refreshes on every burst.
- **A burst** is coalesced with World's 150 ms (`REFRESH_COALESCE_MS`,
  `history-tab.tsx:34`), trailing. The callback is read through a ref,
  so a new callback each render neither resubscribes nor loses a burst.
- **Who joins it.** This slice's list, lookups and badge count each
  refetch through it, and the name maps while the free text is set;
  7b.6's two reads
  (`readTurnDeltas` and `readTurnBoundaries`) call it rather than
  subscribing a second time (C4).
- **The list's refetch** reads from the top down to the last loaded row
  and swaps the rows in, so that row stays and the loaded rows grow with
  the writes above it. Once that row is gone it reads at least as many
  rows as were loaded. A `Load older` pressed meanwhile runs after it
  lands, as in `useHistoryChunks`
  (`components/history/use-history-chunks.ts`), which reads the loaded
  count instead.

### Lookups per row branch (C4, R1)

```ts
function loadDeltaLookups(
  db: DbCtx['db'],
  branchId: string,
  refs: DeltaRefIds,
): Promise<DeltaLookups>
```

- **One loader per branch** takes the ids a page of rows refers to on
  that branch and returns, from the database:
  - target display names for the twelve tables (below), with a link
    row's two ends read from the link row;
  - live names for entities, lore, threads and happenings: a row that
    exists on the branch now, else null, which is C3's `liveName`;
  - entry labels (`entry #n`, `formatEntryRef`) for the rows' anchors,
    `story_entries` and `entry_assets` targets, and the entries the
    prose names (`entryIdsOf`);
  - chapter labels, `Chapter <seq>`, or `Chapter <seq> · <title>` when
    titled, for the chapters the prose names (`chapterIdsOf`);
  - `formatWorldTime(seconds)`: `formatWorldTime` from `lib/calendar`
    (`render.ts:57-62`) with the story's calendar and origin
    (`stories.definition`, as `useCalendarFrame` resolves them) and the
    branch's `branch_era_flips`. The hub can select a story that won't
    open, and the column's JSON mapper throws on a malformed blob, so the
    definition is read behind a `json_valid` guard, as a story's open
    reads it (`lib/actions/stories/operational.ts:139-145`), and one that
    doesn't parse gives no calendar. No calendar, a format miss or an
    empty label is null.
- **It answers for every row, the loaded branch included.** The hub
  never reads the working-set stores
  (`components/history/history-tab.tsx:54-71`), which hold one branch
  and would mark every other branch's refs deleted
  (`baseRef` in `lib/history/diff-prose.ts`).
- **Two passes.** A page's own ids load with the page; the ids the
  prose names (`refIdsOf`, which 7b.3 widens to `pairIds`) are known
  only once its diffs land. A row whose prose names an id its lookups
  don't hold yet keeps the keys-only summary until they do, the rule
  World applies to a stale entry index and canon to an unloaded chapter
  ([Change prose](../../../../ui/screens/world/world.md#change-prose)).
- **Entry labels** come from a read of `(id, position)` for the page's
  entry ids. `readEntryIndex` (`lib/entry-refs/read.ts:109`) would read
  every entry of the branch with its excerpt.
- **A deleted target** names itself from its latest delete payload on
  the branch, a read the chain index serves, else the table's
  fallback. A delete row names itself from its own payload.

### The twelve-table row host (C4)

- **The humanizer**, `lib/history/hub-humanize.ts` (C7: its own file).
  `humanizeDelta` stays World's and Plot's. For one delta and its
  branch's lookups it returns the `DeltaLogRow` `delta` prop:
  - the table-prefixed target name for each of the twelve tables, and
    each fallback, as
    [Row shape](../../../../ui/screens/diagnostics/diagnostics.md#row-shape--unscoped-deltalogrow-variant)
    lists them;
  - `fieldPath` from `changedPaths`, as World's;
  - the summary: `Created`, `Deleted`, or for an update the keys-only
    summary (`Modified <labels>`) through `fieldPathLabel` for the
    twelve tables. A relationship takes the sideless labels, with the
    pair's names when the lookups hold them (7b.3's fourth argument:
    `Modified Aria's view`);
  - `branchLabel`: the branch's name in `All branches`, null otherwise;
  - `entryId: null` always (R2, below); `createdAtRelative` through
    `relativeTimeLabel`.
- **Prose.** An update row whose outcome has landed reads
  `diffProse(entry, …)` with the sideless target for a relationship and
  its branch's `liveName`, `entryLabel`, `chapterLabel` and
  `formatWorldTime`. Null keeps the keys-only summary. A mistyped path
  warns once per walk result, as World's host does
  (`history-tab.tsx:158-172`).

### `useDiffOutcomes` on composite keys (C4)

- `useDiffOutcomes` (`components/history/use-diff-outcomes.ts:43-96`)
  returns its map keyed `branchId:id` (`:76` keys `delta.id` today),
  through one exported helper both hosts use. Its query keys
  (`['diff', branchId, id]`, `:32`) and its eviction duties stay.
- Its input widens so the hub can pass its deltas; the History tab,
  its one other caller (`history-tab.tsx:116,202,233`), reads outcomes
  by the same key.

### `DeltaLogRow.branchLabel`

- `delta.branchLabel?: string | null`, where the pattern's Compound API
  places it, rendered as the meta line's leading item when non-null.
  `components/compounds/delta-log-row.tsx` gains it and nothing else
  (C4).
- A pressable row with a branch label is named through
  `history:rowLabelWithBranch` (`update Entity · Kael, fork-1`), and
  with an entry too through `history:rowLabelWithEntryAndBranch`, as
  [Click behavior](../../../../ui/patterns/delta-log-row.md#click-behavior)
  names them. Today's two keys stay (`:94-102`).
- World's, Plot's and the review window's rows pass nothing and don't
  change.

### The row's views and host (C4, R2)

The seam 7b.6 embeds, in `components/diagnostics/delta-log/`. C4 pins
`useDeltaRowViews` and `DeltaLogHubRow`; the row's props are 7b.4's
rows' names (C2,
[7b.4's Exports](./04-hub-shell-calls-logs.md#exports-for-7b5-7b6-and-7b7)):

```ts
function useDeltaRowViews(
  deltas: readonly Delta[],
  options?: { branchLabels?: boolean }, // true in All branches
): readonly DeltaRowView[]

type DeltaRowView = {
  key: string // `${branchId}:${id}`
  delta: Delta
  row: DeltaLogRowProps['delta'] // humanized, prose applied when landed
  sheetTitle: string // the Raw JSON viewer's title, per scope
  entry: { label: string; open: (() => void) | null } | null // null: no anchor label
}

function DeltaLogHubRow(
  props: {
    view: DeltaRowView
    expanded: boolean // its Raw JSON viewer is open
    onExpandedChange: (expanded: boolean) => void
    showActionChip: boolean // C2
    // C2, 7b.4's `RowActionProps`, both or neither: `trailingAction`, an element at the end of the
    // footer line (the inspector's ↗), and `sheetAction`, the same action in the viewer's header.
  } & RowActionProps,
): ReactElement
```

- **`useDeltaRowViews`** groups the deltas by branch, loads each
  branch's lookups, reads the diff outcomes, and humanizes. It reads
  the navigation stack for the entry links (below) through
  `useContext(NavigationContext)`, and the hub's own route key through
  `useContext(NavigationRouteContext)`, as `useRouteName` reads its
  route (`hooks/use-route-name.ts`), never `useNavigation` or
  `useRoute`. Either context null means "no reader beneath", as
  `useSurfaceNavigate` treats a null navigation
  (`hooks/use-surface-navigate.ts:52-53`). So it runs in stories and
  tests, which supply a fake navigation and route through those contexts
  when a case needs a reader beneath. Views come back at once, with
  fallbacks, and upgrade as lookups and prose land.
- **The props** are 7b.4's rows': `expanded` and `onExpandedChange`
  hand the open state to the host, and the three C2 props say whether
  the action chip shows and carry the trailing action and the same
  action for the Sheet's header. For a delta row the Sheet is the Raw
  JSON viewer at every tier, the row's only sheet, so `sheetAction`
  feeds its header. The host keeps the open row in its own state, never
  in the slot: a Sheet must not reopen when the hub does (7b.4's hub
  store). The delta log passes one open id to `HubRowList`, so opening
  a row closes the last, as the pattern asks.
- **The row's press opens the Raw JSON viewer** (`JSONViewer`,
  `components/compounds/json-viewer.tsx`) on the whole stored delta,
  through the props 7b.4 adds to it: `title` is canon's
  header, `Delta · update · Entity · Kael · 2h ago`, and in
  `All branches` `Delta · fork-1 · update · Entity · Kael · 2h ago`;
  `headerAction` is `sheetAction`, which closes the viewer and then
  calls its `onPress`. This slice adds no slot to the viewer. The row
  mounts it on its first open, through 7b.4's `useRowSheet`.
- **The footer (R2).** One line under the row, outside its button, per
  the pattern's [Footer](../../../../ui/patterns/delta-log-row.md#footer):
  the turn chip, the entry link or label, then `trailingAction`. The
  row passes `entryId: null`, as the review window's rows do
  (`components/chapters/review-window.tsx:329-349`), so its name stays
  `<op> <target>` and the footer names the entry. Controls take the
  touch floor on phone, as the review window's footer link does
  (`:290-327`).
- **The turn chip** is 7b.4's `ActionIdChip`
  (`components/diagnostics/action-id-chip.tsx`, props `actionId` and
  `onPress`), which shows `shortActionId` from
  `components/diagnostics/format.ts`. This slice passes its own
  `onPress`, through
  `diagnosticsHubStore.arrive(arrival, db)`:
  - a `user_edit` row sends the inspector's user-edit arrival,
    `{ tab: 'turns', focusBranchId, focusDeltaId }` with no action id.
    It never shows the aged-out note: a user edit has no capture to age
    out;
  - any other row whose action has a capture in `turnCaptures` sends
    `{ tab: 'turns', actionId }`;
  - any other row shows canon's aged-out note instead: a toast on press
    at every tier, on web also the chip's hover title, and no arrival.
- **Times are relative.** A delta row's time is the pattern's
  `createdAtRelative`, so `formatClock` and `formatDuration` from the
  same file go unused here.
- **The entry link (R2).** `entry.open` is set only when a reader of
  the row's branch is in the stack beneath the hub and that branch is
  the open story's (`currentStoryStore`):
  - both are read when the views mount and again on every
    `focusTick` change. The stack can change while the hub is covered: a story
    opened from an App Settings above the hub drops every other story's
    screens and leaves the hub where it was
    (`hooks/use-open-route-story.ts:57-67`), so a reader that was beneath
    can be gone when the hub shows again;
  - only the root stack's routes below this hub's own route count. The
    hub is found by its route key, never by its route name: the stack can
    hold two hubs, since the hub entry pushes a second one when the lower
    one isn't on the open story's stack (7b.4). A reader between the two
    is beneath the upper hub and not the lower. They are matched with
    `stackIndexOfPath` and `routePathname`
    (`hooks/use-surface-navigate.ts:10-20,39-45`) against
    `readerHref(branchId)`. A pure function over the routes and the
    hub's key carries the rule, so it tests without a navigator;
  - a press tests both again, on the stack as it is then, sets
    `entry` on that reader's route and dismisses to it, as
    `useSurfaceNavigate` does for a matched route (`:62-72`): the
    params through `linkParams` and `CommonActions.setParams` with the
    route's key as source, then `router.dismiss` by the distance from
    this hub to the reader. A small hook of this slice's composes those
    exports, reads the same two contexts as the views do, and does
    nothing when nothing matches or a context is null, so the push at
    `:74` is unreachable from the hub.
    `use-surface-navigate.ts` itself doesn't change;
  - the reader already lands on a changed `entry` and clears it, so
    the same entry set twice jumps twice
    (`app/reader-composer/[branchId].tsx:1892-1905`); no reader edit;
  - every other row shows its `entry #n` as plain text: a branch with
    no reader beneath, another branch of the story beneath, another
    story, a reader beneath whose story is no longer the open one, the
    hub opened from the library or from Story Settings opened from the
    library;
  - no story is opened, no stack is reset, nothing is replaced, and the
    hub mounts no leave guard (C4). The link goes only to a reader of the
    open story, so a dismiss to it stays in the story and owes no leave
    prompt. A World, Plot, Story Settings or App Settings screen
    with unsaved edits between the hub and the reader still asks first:
    its `useUnsavedChangesGuard` holds the dismiss
    (`hooks/use-unsaved-changes-guard.ts:119-121`).
- **7b.7 takes the same link.** The pure stack rule and the press hook
  are exported from their own files, and so is `useDeltaLogRefresh`: the
  probe's open capture links its entry under this rule, and its list's
  `Not in the story now` tag refetches on these triggers.
- **An entry whose label doesn't resolve** shows nothing in the footer,
  as World's rows drop it (`humanize.ts:130-131`).

### The tab (C2)

- **The registry entry.** `deltas` in `components/diagnostics/tabs.ts`
  replaces 7b.4's placeholder with a full `HubTabEntry`: its `label`
  (the tab's name in the `diagnostics` namespace), story-anchored, a
  `Body` and a `Badge` component, and no `back` (the viewer is a Sheet,
  which handles Back itself). No shell file changes.
- **What the shell shows first.** 7b.4's route owns the loading line
  whenever the selection is `resolving`, and "Pick a story" while it is
  `none`. It mounts this body with a `ready` selection, or for a held
  `deltas` arrival at `none` or `ready`, never while `resolving`. The
  body has no such state of its own. Mounted for a held arrival at
  `none`, it applies the Turn tag alone and calls `consumeArrival(held)`,
  and the shell's "Pick a story" takes over.
- **The store slot.** A `deltas` key in `HubSlots` with its initial
  value in the store's initial state, nothing else (7b.4's hub store),
  written through `setSlot('deltas', …)`: scope (`branch` or `all`),
  free text, sources, tables, time preset, the Turn tag and an arrival's
  focus row. Defaults:
  `This branch`, empty text, every source and table, `All time`, no
  tag, no focus. Loaded pages, scroll and the open viewer stay out of it and
  reset with the body. `reset()` covers the slot.
- **A story or branch switch** applies at once (7b.4), and each slot
  decides what of it survives: here, the whole slot but an arrival's
  focus, dropped once its row's branch is out of scope. A Turn tag from
  another story then shows the filters-hide-all state for that tag,
  whose `Clear actionId` drops it.
- **The scope.** `This branch` reads the selection's branch;
  `All branches` the ready selection's `branches`, whose names are the
  branch labels (C2).
- **The badge** counts the scope through `countDeltaLog` and renders
  the count in 7b.4's `HubTabBadge` pill, neutral, hidden with no ready
  selection. It reads the selection and scope from the hub store and
  runs its count as a query of its own, which C2's badge rule allows: a
  badge reads stores or runs a query of its own, never a hub context.
  The query provider sits above both portal hosts
  (`app/_layout.tsx:145,164,168`), so the count works in the phone
  Select's portaled rows. It refetches through `useDeltaLogRefresh`,
  whether or not the tab is active.
- **The toolbar**, canon's six dimensions on the Toolbar compound
  (`components/compounds/toolbar.tsx`):
  - the free text in `Toolbar.Search`;
  - in `Toolbar.FilterChips`, in this order: the Source and Target
    table MultiSelects, the `[This branch | All branches]` segment
    Select, then 7b.4's `TurnTag` (`components/diagnostics/turn-tag.tsx`,
    props `actionId` and `onClear`) while an action id is set, whose
    `×` clears it and keeps nudged values;
  - the Time range Select in `Toolbar.Sort`.

  In the narrow layout the compound wraps only the FilterChips children
  and the Sort slot together, and puts any other child on a line of its
  own (`components/compounds/toolbar.tsx:188-212`); canon's Tab 5 Mobile
  expression needs that one wrapping cluster, so nothing in it sits
  outside FilterChips. On phone, `HubBranchPicker` with `size="xs"`
  joins the FilterChips too (C2).

- **The list**: load-older fetching (an explicit `Load older` under
  the newest row, never on scroll) and virtualized rendering past
  lists.md's 100-row threshold, on 7b.4's generic `HubRowList`
  (`components/diagnostics/row-list.tsx`): `keyOf` gives `branchId:id`,
  `renderRow` renders `DeltaLogHubRow`, the one open id goes in its
  optional `expandedId` with its setter, the arrival's one-shot
  `focusId` with `onFocusDone`, and `Load older` is its `footer`. The
  list keeps rows in view when a refresh adds rows above them, and
  scrolls a focus row into view on both platforms.
- **Empty states**, canon's four: scope empty, filters hide all,
  filters hide all after an arrival with `Clear other filters` and
  `Clear actionId`, and the free text hiding the arrival's focus row,
  which names the text and offers `Clear filter`. `Clear filters` resets
  the free text, Source, Target and Time and keeps the scope.
- **A failed load** follows
  World's History tab: a failed first page shows a failed state with
  Retry; a failed `Load older` keeps the rows, toasts, and leaves the
  button.

### The focus arrival (C2, C4)

- **Consumed once.** `arrive(arrival, db)` holds a `deltas` arrival as
  the store's `arrival`, with the tab switched and the selection
  untouched (7b.4). The body reads it through 7b.4's
  `useHeldArrival('deltas')`, never from the store, so a hub covered by
  another applies nothing. Mounted at `ready`, it reads the focus row,
  writes the slot and calls `consumeArrival(held)` with it, before the
  list loads, so an arrival that landed during the read stays held and
  is applied next; at `none`, it keeps only the Turn tag (The
  tab, above). A broad arrival (`actionId` only) sets the Turn tag and
  keeps the other filters.
- **The focus row is read first** by `(focusBranchId, focusDeltaId)`:
  the nudges need its source, table and time, which the arrival
  doesn't carry. Then canon's nudges:
  - the scope widens to `All branches` when `focusBranchId` isn't the
    selected branch and `This branch` is set;
  - Source and Target add the row's values if missing;
  - the Time range goes to `All time` when the row's `created_at` is
    outside the window;
  - the free text is kept. When it hides the row, the tab shows the
    empty state that names it, with no paging.
- **Otherwise the list loads from the top of the filtered read** until
  the row is in or the read ends, then hands the row to the list as its
  one-shot focus, which scrolls it into view, and tints it for about
  1.5 s. It never starts mid-log (C4). The arrival
  loads in one read, sized by a count of the rows down to the row plus a
  page.
- **A focus row that no longer exists** (a reversal took it), or whose
  branch isn't one of the selected story's, arrives as the broad form:
  the Turn tag, no nudge, no tint.
- The tint is a plain `View`'s background under the row, a CSS
  keyframe on web and Reanimated's `withTiming` on native, never a
  class on an `Animated` view (Required reading).

### Locale keys

- `history`: `rowLabelWithBranch`, `rowLabelWithEntryAndBranch`, the
  twelve table prefixes and their fallbacks, and a titled chapter label
  if none exists (`chapters:label` has no title form). Row strings stay
  in `history` (C7).
- `diagnostics` (7b.4 registers it): the tab's toolbar labels and
  presets, the empty and failed states, the viewer's header shapes, the
  turn chip's label and aged-out note, the `Load older` and Retry
  labels.
- The option lists (Source, Target, the scope, the time presets) and the
  table prefixes are functions or built at render, never `t()` at module
  scope
  ([i18n discipline](../../../../code-conventions.md#i18n-discipline));
  `lib/i18n/module-scope-t.test.ts` fails on one.

### Canon and comments this PR edits

R1's and R2's own text is written (C8). This PR corrects two sentences
of R2's and makes the rest:

- [diagnostics.md → Implementation notes (Delta log)](../../../../ui/screens/diagnostics/diagnostics.md#implementation-notes-delta-log):
  "The entry link reads the stack once" becomes: read when the rows
  mount and each time the hub regains focus, over the routes below this
  hub alone, with the match resolved again at the press. Its reason, that
  the stack can't change while the hub is on top, goes: the stack can
  change while the hub is covered.
- [diagnostics.md → Row tap behavior](../../../../ui/screens/diagnostics/diagnostics.md#row-tap-behavior):
  App Settings joins World, Plot and Story Settings among the screens
  that ask first when they hold unsaved edits between the hub and the
  reader. The link also needs the open story's branch, so its
  "no separate current-branch test is made" goes too.
- [diagnostics.md → Implementation notes (Delta log)](../../../../ui/screens/diagnostics/diagnostics.md#implementation-notes-delta-log):
  "Filter predicates apply on the rendered rows" becomes: every filter
  narrows the paged query (C4).
- [diagnostics.md → Filters (Delta log)](../../../../ui/screens/diagnostics/diagnostics.md#filters-delta-log):
  what the free text's name match covers (each row branch's names, the
  table prefix, deleted rows and entry labels), and the 250 ms wait.
- [diagnostics.md → Cross-tab nav (Delta log)](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-delta-log):
  the focus row is read first; a row the free text hides shows the
  empty state that names it, with no paging; otherwise the list loads from
  the top until the row is in; a focus row that no longer exists
  arrives as the broad form.
- [diagnostics.md → Empty states (Delta log)](../../../../ui/screens/diagnostics/diagnostics.md#empty-states-delta-log):
  the fourth state, a focus row the free text hides; the failed load;
  and that `Clear filters` keeps the scope.
- [diagnostics.md → Count badge (Delta log)](../../../../ui/screens/diagnostics/diagnostics.md#count-badge-delta-log):
  hidden with no story selected.
- [lists.md → Composing virtualization with load-older](../../../../ui/patterns/lists.md#composing-virtualization-with-load-older):
  the delta log composes the two, since its scale is past the
  threshold; the sentence keeping "delta logs" on plain load-older
  narrows to the History tabs.
- [data-model.md → Diagram](../../../../data-model.md#diagram): the new
  index's comment line, only if the measurement adds one.
- The wireframe, `docs/ui/screens/diagnostics/diagnostics.html`, in the
  same commit as the canon edits above: Tab 5's failed-load state, and
  the Delta log tab's count badge, which it doesn't draw, hidden with no
  story. The row footer's controls are drawn already and stay.
- [component-inventory.md → Compounds, shipped](../../../../ui/component-inventory.md#compounds--shipped):
  the `DeltaLogRow` row gains `branchLabel`, and the hub components
  this slice adds get rows of their own, in `components/diagnostics/`,
  per that doc's convention: `DeltaLogHubRow`, the tab's body and its
  badge.
- Comments: `use-diff-outcomes.ts:42` ("by delta id"), and two in
  `lib/history/diff-prose.ts` that name the working set as every host's
  source of live names, which the hub's isn't: `liveName`'s doc on
  `ProseContext`, and `baseRef`'s (a ref the working set lacks is gone).

## Scope: out

- The prose engine: the twelve-table walk, kinds and labels, the
  sideless `fieldPathLabel` and `ProseTarget`, `chapterIdsOf`, the
  identical-sides rules and `cleanTerm`
  ([Slice 7b.3](./03-change-prose.md), C3).
- The shell: the route, the selector, the tab strip and Select, the
  registry file and the hub store file with its wipe, the arrival call,
  the branch reads, the master-off, "Pick a story" and loading states,
  and registering the `diagnostics` namespace. Also the pieces this
  slice reuses: `HubBranchPicker`, `TurnTag`, `ActionIdChip`,
  `HubRowList`, `HubTabBadge`, the format helpers, the route's
  `focusTick`, and `JSONViewer`'s `title` and `headerAction` with their
  `data.md` canon edit
  ([Slice 7b.4](./04-hub-shell-calls-logs.md), C2).
- The inspector's Deltas section, the turn span a user edit is
  attributed by, the `↗` it passes into the row host, consuming the
  user-edit arrival, and the jump itself from the inspector to the
  delta log, which 7b.6's E2E drives from a turn just made
  ([Slice 7b.6](./06-per-turn-inspector.md)). An arrival whose row sits
  deep in the log is this slice's, proved by its component test
  (criterion 23).
- `readTurnBoundaries`, each entry's create position for user-edit
  attribution, whose plan must use the chain index: 7b.6 adds it to
  this slice's query module, with its case in the plan test
  ([Slice 7b.6](./06-per-turn-inspector.md), C4).
- Opening a story from the hub, a branch switch, a stack reset, a
  replace, and a leave guard of the hub's own (ruled out, R2).
- Cross-hub-out navigation to a World or Plot detail pane
  ([parked](../../../../parked.md#diagnostics-delta-log--cross-hub-out-detail-pane-navigation)).
- R1's and R2's canon text and the hub's wireframe, already written
  ([C8](../milestone.md#c8--canon)), apart from the corrections under
  Canon and comments this PR edits.
- An absolute date-range picker (parked in canon's Time range), action
  grouping and inline diff expansion (the pattern's
  [deferrals](../../../../ui/patterns/delta-log-row.md#what-this-design-defers)).
- World's and Plot's History: their query, search and rows stay; only
  the outcome map's key changes.
- Showing C6's write-error fields: no screen gains a place for them
  ([C6](../milestone.md#c6--a-failed-writes-table-row-and-constraint)).

## Acceptance criteria

**The measurement and the index.**

1. `pnpm bench:delta-log` runs `bench/delta-log-cost.test.ts` on the
   fixture above and prints, for every read Scope: in lists, its median,
   p90 and `EXPLAIN QUERY PLAN`. The numbers, the plans and the index
   decision are in Implementation notes (review check).
2. `lib/history/delta-log-query.test.ts`: `EXPLAIN QUERY PLAN` for the
   page read in both scopes and with each filter, the count, the focus
   read and the inspector's read never shows a plain `SCAN deltas`; with
   an index added, the reads it serves name it. The test runs without
   statistics, as the app does.
3. With an index: `lib/db/system/system.table.ts` declares it,
   `pnpm db:check` and `pnpm db:check:format` pass, and the migration
   was generated on current `main`, on top of any migration that
   merged before it (C7). Without one:
   `git diff --stat main -- lib/db/migrations` prints nothing.

**The query layer.**

4. `delta-log-query.test.ts`, `This branch`: three pages concatenate to
   the branch's rows in `log_position DESC` order with no gap or repeat,
   also when a delta commits between two page reads.
5. Same file, `All branches` on a forked story: the order is
   `created_at DESC, log_position DESC, branch_id ASC, id ASC`; a copied
   pre-fork delta's two rows sit adjacent in branch order; a page
   boundary falling between rows that tie on `created_at` drops and
   repeats nothing. The cursor written as one row-value comparison
   fails this case (mutation check).
6. Same file: each of source, table, time range and action id narrows
   the read in both scopes; a row matching a filter that sits past the
   unfiltered log's first page comes back on the filtered first page;
   an empty source or table selection returns no rows; a retrieval bump
   is listed.
7. Same file: the focus read returns the given branch's copy; the
   filtered read restricted to one row's `(branch_id, id)` returns it
   when the free text matches its target and nothing when it doesn't;
   `countDeltaLog` counts each branch's copies and ignores filters;
   `readTurnDeltas` returns the action ids' rows on the given branch
   only, not the fork's copies, plus `user_edit` rows inside the span
   with both bounds included, with `to: null` running to the head,
   ordered `log_position DESC`.
8. `lib/history/delta-log-text.test.ts`: `ael` matches `Kael`; `Entity`
   matches every entity row; an entity renamed on the fork matches the
   fork's rows by the new name and main's by the old; a term found only
   in an old value matches nothing; the path arm matches a raw path
   substring and a label substring on `update` rows only, and a
   relationship's sideless label.
9. `components/diagnostics/delta-log/use-delta-name-maps.test.tsx`:
   with an empty free text no map loads, across a scope change and a
   refresh burst; the text turning non-empty loads one per branch in
   scope, and four more keystrokes load none; while it is set, a refresh
   loads one per branch and a scope change the branches not held yet;
   clearing it stops the loads.
10. `components/diagnostics/delta-log/use-delta-log-refresh.test.tsx`,
    rendered with no navigation context: three bus delta events and an
    `onLogRewritten` within 150 ms call the callback once; a
    `focusTick` bump in the hub store calls it; a callback replaced
    between renders is the one called, through one subscription;
    unmounting unsubscribes all three.
    `components/diagnostics/delta-log/use-delta-log-pages.test.tsx`: a
    refetch reads down to the last loaded row, a page at least, also when
    a write lands between its count and its read; once that row is gone
    it reads at least the loaded count; and a `Load older` pressed during
    it runs after it lands, with no gap and no repeat in both scopes.
    `components/diagnostics/delta-log/delta-log-tab.stories.tsx`: a
    viewer open on the oldest loaded row stays open through a write, and
    a list scrolled to its end shows the same rows after 40.

**Lookups, humanizer and outcomes.**

11. `lib/history/delta-log-lookups.test.ts`, on a database whose stores
    hold nothing: names, entry labels and chapter labels (titled and
    untitled) come from the given branch; an entity renamed on the fork
    resolves per branch; a ref deleted on the branch returns null; world
    time formats through the story's calendar, and an era flip on one
    branch changes that branch's label only; a calendar format miss is
    null; a story whose `definition` is malformed JSON formats no world
    time and still resolves every name and label.
12. `lib/history/hub-humanize.test.ts`: each of the twelve tables'
    target names and fallbacks as canon's Row shape lists them, written
    out in the test; the keys-only summary per table, a relationship's
    reading `Modified Aria's view` when the pair resolves and
    `Modified Character A's view` when not; `Created` and `Deleted`;
    `branchLabel` set in `All branches` only; `entryId` always null.
13. `components/diagnostics/delta-log/use-delta-row-views.test.tsx`: an
    update row upgrades to prose when its outcome lands; a row whose
    prose names a chapter or an entity its lookups don't hold yet keeps
    the keys-only summary until they load; a retrieval bump reads
    `Retrieval count: 3 → 4`; with no navigation context every view's
    `entry.open` is null; with a reader beneath and its story open it is
    set, with another story open it is null, and once that
    reader has left the stack a `focusTick` bump makes it null.
14. `components/history/use-diff-outcomes.test.tsx`: two copies of one
    delta id on two branches hold two outcomes under `branchId:id`;
    the existing cases pass under the new key. The History tab's tests
    and stories pass with no edit to their assertions.

**`DeltaLogRow`.**

15. `components/compounds/delta-log-row.stories.tsx`: a branch label
    leads the meta line; a pressable row with one is named
    `update Entity · Kael, fork-1`, and with an entry too through
    `rowLabelWithEntryAndBranch`; the existing stories pass unchanged,
    and so do `history-tab.stories.tsx` and `review-window.stories.tsx`.

**The row host.**

16. `components/diagnostics/delta-log/delta-log-hub-row.stories.tsx`,
    the reader case through a fake navigation and hub route supplied in
    `NavigationContext` and `NavigationRouteContext`: the footer holds
    the turn chip, the entry link and a trailing action in one line, and
    pressing any of them never fires the row's press; the row's press
    calls `onExpandedChange(true)`, and with `expanded` the viewer is
    titled `Delta · update · Entity · Kael · 2h ago`, with no
    `Raw JSON ·` lead, and in `All branches` with the branch after
    `Delta ·`; `showActionChip={false}` drops the chip; `sheetAction`
    shows in the viewer's header, and its press closes the viewer and
    calls its `onPress`.
17. `components/diagnostics/delta-log/delta-log-hub-row.test.tsx`, the
    turn chip: with the action's capture resident it calls
    `arrive({ tab: 'turns', actionId }, db)`; with it gone it calls
    nothing and shows the aged-out note; a `user_edit` row calls
    `arrive` with `focusBranchId` and `focusDeltaId` and no action id,
    and never shows the note.
18. `components/diagnostics/delta-log/readers-beneath.test.ts`, the
    stack rule over route arrays and the hub's route key: a reader of the
    row's branch beneath the hub yields its index, directly, under World,
    under App Settings, and under App Settings with another story's Story
    Settings above it; the library alone, Story Settings over the
    library, and a reader of another branch or story yield none. With two
    hubs, a reader between them yields its index for the upper hub's key
    and none for the lower's.
19. `components/diagnostics/delta-log/use-entry-link.test.tsx`, with a
    fake navigation and hub route in the two contexts: a press sets
    `entry` on the matched route's key and dismisses by the distance; a
    press after the reader has left the stack, with no `focusTick` bump
    since, dispatches nothing and pushes nothing, as with no match at
    all; with either context missing, or another story open, the hook
    returns no link, and a press after the open story changed does nothing.
20. `delta-log-hub-row.stories.tsx`, each case's stack given as a fake
    navigation and hub route in the two contexts: rows with no reader
    beneath (the hub over the library) and with another story's reader
    beneath show `entry #n` as plain text, and so does a row rendered
    with no navigation context at all.

**The tab.**

21. `lib/stores/ui/diagnostics-hub.test.ts`: `HubSlots.deltas` starts
    at its defaults, and `reset()` returns it there.
22. `components/diagnostics/delta-log/delta-log-tab.stories.tsx`, on
    desktop and phone: rows in both scopes; each empty state and the
    failed load with Retry; at `xs` the Source and Target MultiSelects,
    the scope segment, `TurnTag` and the Time range wrapping as one
    cluster, with `HubBranchPicker` in it on phone; the badge's count in
    `HubTabBadge` in the strip and in the phone Select's portaled rows,
    which have no navigation context, and hidden with no ready
    selection; more than 100 rows rendering a window.
23. `components/diagnostics/delta-log/delta-log-arrival.test.tsx`, with
    a fake loader over 10,000 rows: an arrival whose focus row sits 250
    rows deep inside its action is consumed (`consumeArrival(held)`) once
    the slot holds it, loads until the row is in, hands it to
    the list as its focus and tints it;
    with the free text hiding it, the empty state that names it shows, and
    only the focus read and its restricted filtered read ran; on another
    branch with `This branch` set the scope widens; Source, Target and
    Time nudge as canon says; a missing focus row arrives broad. Mounted
    for a held arrival at `none`, the body sets the Turn tag, consumes
    the arrival and renders nothing of its own. With `useHeldArrival`
    null, as in a covered hub, the body applies and consumes nothing.

**End to end.**

24. `e2e/tests/diagnostics-delta-log.spec.ts`, on the seeded hero
    fork: with `All branches` set, a pre-fork delta read from the
    database shows once per branch, each row named with its branch,
    and its prose's chapter or entity ref reads its name on both, never
    `Unknown chapter` or `(deleted)`.
25. Same spec: from the reader on `br_hero_main`, the hub's Delta log,
    a row's footer link lands that reader on its entry, the hub is gone,
    and Back from the reader doesn't return to the hub.
    `pnpm test:e2e -- diagnostics-delta-log` passes after
    `pnpm build:web`.

**Mutation checks**, each recorded in the PR (copy aside, mutate, run,
restore with `cp`; never `git stash`):

26. Each turns its named test red: the outcome key back to `delta.id`
    (14); word-start matching (8); the text arm keyed without the branch
    (8); World's `freeTextCondition` kept (8); `NOT_RETRIEVAL_BUMP`
    copied in (6); the cursor's tiebreak dropped (5); the link's hook
    pushing when nothing matches (19); a `user_edit` chip sending its
    action id (17); the name map loaded per keystroke, or with an empty
    free text (9); the refresh hook calling back once per event instead
    of once per burst (10); `useDeltaRowViews` treating a null
    navigation context as a reader beneath (13), or reading the stack
    only at mount (13); the hub found by its route name instead of its
    key (18); the press using the match its view was built with (19).

**Docs and gates.**

27. The canon and comment edits under Scope: in are in the PR (review
    check).
28. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs` and `pnpm test:e2e` pass, and `pnpm test:run` passes
    in CI. On a many-core machine its Storybook half aborts
    ([parked](../../../../parked.md#the-storybook-project-aborts-on-many-core-machines)),
    so the local run is the `unit` project whole and the story files in
    about six chunks.

29. If [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
    ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files))
    or [Slice 7b.2](./02-probe-capture-simulator.md) has landed and this
    slice adds a migration: `lib/db/migrations` keeps 7c.5's lore cap
    migration and 7b.2's `probe_captures` one, this slice's journal entry
    follows them (generated or regenerated on top), and criterion 3's
    checks pass.

## Tests

- **Unit (vitest, `--project unit`).** The query layer, the text match,
  the lookups and the humanizer on the migrated test database
  (`createTestDb`), with expected strings written out, never built from
  the constants under test. The plan test asserts `EXPLAIN QUERY PLAN`
  text. The stack rule with plain route arrays, and the dismiss hook with
  a fake navigation and route. Every new assertion is mutation-checked: a
  green run alone doesn't show a test can fail.
- **Hook and component tests.** The refresh coalescing, the name-map
  loads, the turn chip, the arrival over a fake loader, and
  `use-diff-outcomes.test.tsx`. A loader context like
  `HistoryLoaderProvider` (`components/history/history-loader.tsx`)
  lets them, and the stories, run without the app database. A stack
  with a reader beneath is a fake navigation and hub route given through
  `NavigationContext` and `NavigationRouteContext`; focus is a
  `focusTick` bump in the hub store.
- **Stories (`storybook` project).** `DeltaLogRow`'s branch label; the
  row host's footer, viewer and no-link rows; the tab's states on both
  tiers. They run in the `storybook` project (criterion 28).
- **Bench.** `pnpm bench:delta-log`, which asserts nothing, run for the
  first task and whenever a change moves a read.
- **E2E (desktop).** `e2e/tests/diagnostics-delta-log.spec.ts`, the two
  cases above, on the seeded hero fork, opening the hub as 7b.4's spec
  does, ids and positions read from the database (Tier 1).
- **Device.** Optional and non-blocking: on the slot emulator, scroll,
  `Load older` and an arrival's scroll-into-view on the `FlatList`
  path, recorded in Implementation notes.

## Open questions

None open. Planning settled each question this doc carried; the answers
are in [Implementation notes](#implementation-notes).

## Implementation notes

### First task: the measurement

`pnpm bench:delta-log`, in memory and through Drizzle, with no IPC hop,
on an i9-12900K with Node 24.22.3. The plans are shortened:

- **log:** `SEARCH deltas USING INDEX deltas_log_position_uniq (branch_id=?)`,
  with any further term of the index named after it;
- **key:** `SEARCH deltas USING INDEX sqlite_autoindex_deltas_1 (branch_id=? AND id=?)`;
- **ids:** `LIST SUBQUERY 1; SCAN json_each VIRTUAL TABLE INDEX 1:; CREATE BLOOM FILTER`;
- **sort:** `USE TEMP B-TREE FOR ORDER BY`.

| Read (rows)                                      | Median ms | p90 ms | Plan                                                |
| ------------------------------------------------ | --------- | ------ | --------------------------------------------------- |
| This branch: first page (50)                     | 0.14      | 0.17   | log                                                 |
| This branch: a page 9,000 rows down (50)         | 0.14      | 0.16   | log `log_position<?`                                |
| This branch: source `user_edit` (50)             | 0.35      | 0.37   | log                                                 |
| This branch: table `lore` (50)                   | 0.21      | 0.22   | log                                                 |
| This branch: `Last 1h` (41)                      | 1.15      | 1.19   | log                                                 |
| This branch: a close's action (50)               | 0.65      | 0.66   | log                                                 |
| This branch: free text, 30 targets (40)          | 1.98      | 2.01   | log; ids                                            |
| This branch: count (10,000)                      | 0.15      | 0.16   | log, covering                                       |
| This branch: arrival 250 deep in a close (300)   | 1.68      | 1.72   | log `log_position>?`; log                           |
| All branches: first page (50)                    | 3.59      | 3.63   | log; sort                                           |
| All branches: a page 9,000 rows down (50)        | 2.69      | 2.73   | log; sort                                           |
| All branches: source `user_edit` (50)            | 1.06      | 1.10   | log; sort                                           |
| All branches: table `lore` (50)                  | 1.20      | 1.26   | log; sort                                           |
| All branches: `Last 1h` (41)                     | 0.80      | 0.81   | log; sort                                           |
| All branches: a close's action (50)              | 0.95      | 0.97   | log; sort                                           |
| All branches: free text, 60 targets (50)         | 2.49      | 2.55   | log; ids; sort                                      |
| All branches: count (17,000)                     | 0.25      | 0.27   | log, covering                                       |
| All branches: arrival 250 deep in a close (550)  | 2.44      | 2.50   | log; log; sort                                      |
| Name map, one branch (11,440)                    | 20.12     | 21.86  | an index search per live table (12), log five times |
| Name map, both branches (21,023)                 | 35.47     | 37.24  | the one-branch plan, twice                          |
| Focus row (1)                                    | 0.05      | 0.06   | key                                                 |
| Focus row, under a text that hides it (0)        | 0.07      | 0.08   | key; ids                                            |
| Inspector: a turn's three actions (7)            | 1.18      | 1.20   | log                                                 |
| Inspector: a close's action and user edits (348) | 1.61      | 1.66   | log                                                 |

- **No index and no migration (I1).** The proposed rule held: a read
  needs an index when its plan scans `deltas` or sorts a whole story, and
  its median passes 20 ms. No plan scans the table. `All branches` sorts
  the story's rows, in at most 3.6 ms here, and at planning still did with
  an index on branch, `created_at` and position in place; only one query
  per branch, merged in memory, would use one. The only reads near or past
  20 ms are the name maps, over four runs 18.7 to 20.1 ms for one branch
  and 34.7 to 35.7 ms for two. About 3.4 ms of the one-branch load is on
  `deltas` and 3.7 ms on the live tables, the rest, by subtraction, rows
  mapped and named in JS, so no index would bring it under. An index on
  branch, action and position took a close's read at planning from 0.95 ms
  to 0.04 ms, which no one would see and every write would pay for. So
  criterion 3 takes its second half and criterion 29 doesn't apply.
- **Names come from one template per table (I15).** One `t()` call per
  row took 54 ms for 11,300 names on desktop at planning, nearly three
  times what the whole load takes now.

### Developer decisions

- **The free text matches whatever name the row shows (D1).** The brief's
  default left out the older updates of a deleted row, though those rows
  show its name. `targetNamer` (`lib/history/delta-target-names.ts`) words
  the name for the row and for the filter, from live rows, from the
  branch's latest delete payloads, and for a link row or a translation
  from the payload of the parent whose delete took it. The limit: the
  `Unknown row` of a row found nowhere doesn't match, though the table's
  word finds it, and a raw table name doesn't, so no text finds a row of a
  table outside the twelve.
- **The entry link also needs the open story's branch (D2).** A screen
  with unsaved edits keeps another story's screens in the stack, and that
  story's reader opens its story only as it mounts, so a press would land
  on a reader with no open story. The stack and the open branch are read
  as the views mount and on each `focusTick`, and again at the press.
- **A row's press shows the whole stored delta (D3),** at every op. A
  create has no `undo_payload` (440 of a real story's 1,017 rows), and a
  row draws none of its ids but the action's, cut short.
- **A refresh reads down to the last loaded row** (decided 2026-12-25).
  The brief had it read as many rows as were loaded, so each write pushed
  the oldest one out: one write closed the viewer open on that row, and
  40 writes moved a list scrolled to rows 13 to 11 to rows 53 to 51. The
  arrival's `readDownTo` does it, with no page past the row; when writes
  push the row out of all three reads, the loaded rows stay as they are
  until the next refresh, which a run's write, a reversal or a redo
  brings; a user's own save sends no event, so it waits for one of those
  or the next focus. World's and Plot's History keep the old rule
  ([triage](../../../triage.md)). What follows from it:
  - **Known limit:** the loaded rows grow with the writes while the tab
    stays open, from 50 to 350 over a 300-delta close. The cost is under
    [Monitor outcomes](#monitor-outcomes), M1. A growing list also
    brought out a native list that never came to rest after a landing,
    fixed in `row-list.native.tsx`: FlatList's first rows, kept mounted
    far above, made the gap below them the wrong size by 20 dp here.
  - On the emulator both cases hold: the viewer stays open, and the same
    rows stay in view, 82 to 88 px lower after 40 writes in four bursts
    and 147 px after 40 at once, where a row is 334 px high.
  - When the last loaded row is gone, a reversal's or one the time range
    has passed, the refresh reads at least the loaded count, or to the
    log's end. If writes made up for the row, the read down to its place
    is already that long and stays.
  - A reversal above the last loaded row shortens the list, since the
    read ends at that row, but never under a page while the log has one.

### What differs from the brief

- **`consumeArrival(held)` (I2)** takes the arrival the caller applied and
  does nothing once another is held, so one that lands during this body's
  reads is applied in its turn. It changed 7b.4's store call.
- **The arrival is consumed before the list loads (I17).** The Turn tag,
  the nudges and the focus row go into the slot and the arrival is
  consumed with no `await` between, so no render shows rows under the old
  filters.
- **The nudge reads the time window 10 s ahead** (`WINDOW_SLACK_MS`): the
  page read works out its own floor a moment later, and a row about to
  leave `Last 1h` would drop out of it.
- **A focus row the loaded list lacks ends the arrival.** The tag stays,
  with no scroll and no tint, then or later. A focus kept would scroll and
  tint at whatever later refresh brought the row back.
- **A fourth empty state (I3)** names the text that hides the arrival's
  row and offers `Clear filter`, as Call log and Logs do. "No deltas
  match" would be false while the run's other rows do.
- **The arrival loads in one read (I5),** sized by a count of the rows
  down to the focus row, plus a page, against twelve paged reads for 600
  rows. Writes between the two can push the row past it, so it counts and
  reads again, three reads at most.
- **The tint starts when the list reports the focus done (I6),** since a
  deep native scroll outlasts 1.5 s.
- **The aged-out note is a toast at every tier (I8),** on web also the
  chip's hover title: the app has no tooltip that opens on a press.
- **The badge and the hooks read through a module port (I16),**
  `deltaLogReads` with `__setDeltaLogReads`
  (`components/diagnostics/delta-log/reads.ts`). A loader context, as the
  Tests section suggests, doesn't reach the badge in the phone Select's
  portal.
- **A name map is kept per branch until the next refresh (I18),** so a
  scope change loads only the branches not held.
- **A term inside a table's own word matches the whole table (I19),** by
  `target_table IN`. `Entity` then finds rows whose name doesn't resolve,
  and no id list is bound for them.
- **`null` means every one in the slot's Source and Target (I20),** as in
  the query's filters: `lib/stores` can't import a value from
  `lib/history`. The slot's helpers that need the twelve live beside the
  tab, in `delta-log-slot.ts`.
- **Until a row's names land, its target line shows the table's word
  alone (I4),** and a table outside the twelve its raw name (I10).
- **The viewer mounts on a row's first open (I9),** through 7b.4's
  `useRowSheet`, which also closes it when the hub is covered.
- **Entry labels come from a read of `(id, position)` (I7),** not from
  `readEntryIndex`, which reads every entry with its excerpt.
- **`Select`'s segment mode honours `size="xs"` (I21),** so the scope
  segment is at the toolbar cluster's height. Every other size draws as
  before.
- **The count cancels a read in flight before it reads again,** since a
  refetch alone joins a first read that may predate the write. A failed
  count logs once, however many badges read it.
- **Two races in the planned paging hook** are fixed in
  `use-delta-log-pages.ts`: a page landing between a refresh's commit and
  its effects was taken for a first read, and a `Load older` pressed
  between a landed refresh and its render paged from the old cursor. The
  applied state now goes into a ref as it is set, and `loadMore` reads
  that. World's and Plot's History has both patterns
  ([triage](../../../triage.md)).
- **Where the exports differ.** `readDeltaRow` takes an optional `text`,
  answering null for a row it hides, which the signature above lacks.
  `NamingRows` has no `live`, `worldTimeLabel` and `WorldClock` aren't on
  the barrel, and a link row's two ends join through
  `history:target.ends`.
- **`updateChapter` is unchanged (I11).** Neither caller hands it an
  unchanged column, so no chapter row misreads; the
  [parked entry](../../../../parked.md#a-chapter-updates-undo-payload-keeps-unchanged-columns)
  waits for one that does.
- **A cancelled dismiss is accepted (I13).** If the user presses an entry
  link and cancels a dirty screen's dialog further down, the reader keeps
  the entry and jumps when next focused.
- **The milestone's unaudited C4 items** were read against the code at
  planning. The link without a current-branch test was the one that
  didn't hold (D2).

### The row and the toolbar

- **A branch label is cut before the rest of the meta line**
  (`BranchMetaLine`, `components/compounds/delta-log-row.tsx`): it is a
  text of its own, the source gives way next, and the time never.
  **Provisional:** the coordinator chose it and the developer may
  overrule. The alternative is one line cut at its end, where a long
  branch name pushes the source and time out.
- **A field path is cut before the target's name**
  (`cutFieldPathFirst` on `DeltaLogRow`, which the hub's rows alone
  pass). On a phone an entry's metadata update read `Entry · ent…`, its
  number lost. **Provisional:** the slice review chose it. The
  alternative is both cut in proportion, as every other host draws them.
- **The turn chip tests for a capture before it tests for a user edit,**
  as canon orders them, so a turn's own user entry opens its run.
  **Provisional:** the slice review's. The brief's criterion 17 has every
  `user_edit` row open by its own delta.
- **The viewer's title cuts a branch name at 20 characters,** or a long
  one pushes the time out of its two lines.
- **With a Turn tag the toolbar takes its narrow form below 1088 px** (M4).
- **The phone branch picker is 144 px wide** (`w-36`, about 126 dp on
  Android): unbounded it is as wide as its branch name on web and
  collapses on native. With a Turn tag it follows the tag, not the scope
  segment: the other order costs a fourth line at 360 px.
- **Two more shared primitives changed.** `Input`'s field takes `min-w-0`, or
  on web a narrow one pushes its trailing control, the search's ⓘ here,
  outside. The Android label slack moved to
  `components/ui/android-label-slack.ts`, which `Tag` and `DeltaLogRow`
  share.

### Monitor outcomes

- **Diffs landing on many loaded rows (M1)** passed on desktop and hid a
  fault. The packaged app's longest task stayed under 100 ms at 1,000
  rows, while on Android the press that loaded the 300th row cost 7 s of
  JS. `useDiffOutcomes` runs a query
  per update row, and TanStack recorded each of `combine`'s reads on
  every one of them, on every landing. `notifyOnChangeProps` in
  `components/history/use-diff-outcomes.ts`, which the History tabs share,
  stops it, so the planned fallback, diffs for the rows near the window
  alone, wasn't needed. After the fix:
  - Android, non-dev bundle: the `Load older` to 300 rows takes 0.83 to
    0.85 s of JS CPU (was 7.1), and an arrival 250 rows deep draws its
    first rows 1.0 to 2.0 s after the press (was 17 to 19.5) and tints at
    about 7 s (was 23 to 26). A page still passes 1 s of CPU from about
    450 loaded rows;
  - desktop, dev bundle: the page reaching 1,000 rows takes 296 ms of
    main-thread time (was 1,812), and coming back to the hub at 1,050 rows
    has a longest task of 96 ms (was 122).

  **What a refresh costs** was measured with that fix in, for the old rule
  (as many rows as loaded) and the new one (down to the last loaded row).
  Lowest to highest run, in ms; the sum counts every block of 50 ms or
  more in one refresh:

  | Refresh                             | Longest, old | New     | Sum, old | New     |
  | ----------------------------------- | ------------ | ------- | -------- | ------- |
  | Emulator, 350 rows, nothing new     | 222–268      | 225–256 | 222–295  | 225–278 |
  | Emulator, 350 rows, 10 landing      | 344–423      | 336–399 | 701–883  | 649–790 |
  | Emulator, 50 rows, nothing new      | 0–57         | 0–52    | 0–57     | 0–52    |
  | Emulator, 50 rows, 10 landing       | 122–178      | 137–209 | 305–440  | 272–429 |
  | Desktop packaged, 1,000, no new     | 70–84        | 72–94   | 127–189  | 123–205 |
  | Desktop packaged, 1,000, 40 landing | 69–84        | 74–94   | 138–250  | 202–283 |

  The row counts are the ones each series started from: where rows land,
  the old rule stays there and the new one grows, to 100, 400 and 1,200
  rows over five refreshes. The emulator ran a non-dev bundle, its
  refreshes set off by a delta event; the desktop's by coming back to the
  hub. On the emulator coming back costs about twice as much, under both
  rules (sums of 458 to 751 ms at 350 rows, nothing new), since the focus
  alone words the rows again.
  - **At one row count the new rule costs under 1 ms more,** the count.
    What it changes is how many rows a list holds: one nobody paged stayed
    at 50 and now reaches the 350-row cost over a long close.
  - **The two blocks of a landing run back to back,** so on the emulator
    the app is busy for up to 0.8 s, with no single block past 0.4 s.
  - **A mid-range phone will be slower.** The emulator runs on a fast
    desktop CPU (i9-12900K), and no phone was measured.
  - **Most of it was wording, and is gone.** `useDeltaRowViews` worded
    every loaded row again on each landing, twice per refresh. A row is
    now worded when a mounted row first reads its view. On the emulator,
    350 rows with 10 landing, medians of five or six refreshes on a busy
    machine: the blocks sum to 209 ms, from 887 and 1,000 before, and the
    longest is 125 ms, from 473 and 580. The table above predates it.

  **Watch the whole thread time a page costs.** The longest task, and even
  the sum of the long tasks, barely showed the fault: it sat in many
  tasks under 50 ms.

- **The name maps on Android (M2):** no stutter. The last key to filtered
  rows, the 250 ms settle included, took 0.5 to 0.6 s, with the maps cold
  or warm and with 2,000 delete payloads to read. A live turn with a text
  set wasn't run.
- **`All branches` on Android (M3):** the first page's read took 17 to
  18 ms, median, and 4 to 5 ms on one branch, on about 10,200 deltas,
  10,138 of them on main. Far under the 200 ms that would have asked for a
  per-branch merge.
- **The toolbar at 1024 px with a Turn tag (M4):** on one line the search
  input had 111 to 169 px, by the chips' labels, under the 160 it needs.
  Narrow below 1088 px, it keeps 160 with the longest labels. Measure the
  `input`, not the field around it, which is 78 px wider.
- **The viewer's title with a branch (M5):** with the branch cut at 20 the
  time shows from 320 px to desktop for `Entity · Kael`, and on Android
  beside a long branch name. A long target name still pushes it out
  (below).

### The emulator pass

Run on the slot's Android emulator, on the debug client, before M1's fix;
only M1 was measured again after it. Covered: an arrival, scrolling and
`Load older`, the viewer, M2, M3, the phone toolbar, the `All branches`
meta line at font scale 1.0 and 1.3, the turn chip's touch floor, the
entry link, a live turn against the mock, and the names in a UI dump. Not
covered: TalkBack, a physical phone, a release build, and a live turn with
a text set.

### Questions other slices asked

- **A deep focus** ([7b.4](./04-hub-shell-calls-logs.md#for-later-slices))
  lands: the arrival reads down to the row and `HubRowList` scrolls to it,
  on Android 250 rows deep about 7 s after the press, some 6 s of them the
  list stepping down. `onFocusDone` still doesn't prove the row was
  reached; the tab tints the row if it is still listed, in view or not.
- **What a cached `story_entries` entry weighs**
  ([7b.3](./03-change-prose.md)): on a real 66-turn story an
  entry-metadata update averaged about 2 KB, with no reasoning stored, and
  one chapter's close report reached 17.5 KB, beside 409 to 424 bytes for
  an average entry. The cap stays at 2,000 (I12);
  [Cache shape and lifecycle](../../../../architecture.md#cache-shape-and-lifecycle)
  has the figures.

### For later slices

- **7b.6:** call `consumeArrival(held)` right after the slot write, with
  no `await` between. It compares by identity, so pass the arrival
  `useHeldArrival('turns')` gives now, never an earlier one
  ([its answer](./06-per-turn-inspector.md#questions-other-slices-asked)).
- **7b.6 and 7b.7:** a new body and badge need mocks in four test files:
  the three
  [7b.4's notes](./04-hub-shell-calls-logs.md#for-later-slices) name, and
  `hub-view.native.test.tsx`, which they leave out.
- **7b.6:** `useDeltaRowViews(deltas)`, with no `branchLabels`, feeds
  `DeltaLogHubRow`. It loads the lookups and the diffs itself and
  refreshes through `useDeltaLogRefresh`. Hand it a memoized array. A
  view words its `row` and `sheetTitle` when they are first read, so
  read them in a mounted row alone, never over the whole list. The
  row takes `showActionChip`, and `trailingAction` with `sheetAction` or
  neither.
- **7b.6:** `readTurnDeltas` returns nothing for no action ids and no
  span. A chip whose run is captured sends `{ tab: 'turns', actionId }`,
  also on a turn's own user entry, which is written as a `user_edit`
  under its run's action id. Any other user edit's sends
  `{ tab: 'turns', focusBranchId, focusDeltaId }`, and an aged-out run's
  sends nothing.
- **7b.6:** `plannedQueries` (`lib/db/__tests__/query-plans.ts`) gives
  each query a function issues with its plan, for `readTurnBoundaries`'
  case: its plan must name `deltas_chain_idx`.
- **7b.6 and 7b.7:** in `DeltaLookups`, an absent key wasn't answered yet.
  A null one was, by a branch that lacks the row, as was a target name's
  `Unknown row`. Only an answer may read as gone.
- **7b.6 and 7b.7:** a badge's own query goes through a module-level port,
  as `deltaLogReads` does, or no story can fake it in the phone Select.
- **7b.6:** the viewer's title loses its time beside a header button, or
  behind a long target name
  ([its answer](./06-per-turn-inspector.md#questions-other-slices-asked)).
- **7b.6:** a long arrival on native steps down to its row, for about 6 s
  to a row 250 deep, with blank frames, and on desktop shows its first
  rows, some unnamed, for about 250 ms ([triage](../../../triage.md)).
- **7b.6:** a list that keeps a row's viewer open drops its key once the
  row has left the list, as `DeltaLogList` does, or a redo that brings
  the row back opens the viewer again.
- **7b.6:** a story of rows from `useDeltaRowViews` needs both
  `__setDeltaLogReads({ lookups })` (`createDeltaLogStoryReads` has one)
  and a `DiffLoaderProvider`, or its names stay on the table's word.
- **7b.6:** an action in a row's footer takes the phone touch floor from
  the row; don't add another.
- **7b.7:** `useEntryLink()` gives the press for a branch and an entry, or
  null, with D2's test in it; `readerBeneath` is its stack rule alone.
- **7b.7:** the footer's link (`EntryRef` in `delta-log-hub-row.tsx`)
  copies the review window's. A third copy is the time to share one.
- **7b.7:** `useDeltaLogRefresh(onRefresh)` needs no navigation context,
  and calls back for nothing while another screen covers the hub.
- **7b.7:** `deltas` has no index on `action_id`, so
  `Not in the story now` reads each entry's create through the chain
  index: `readTurnBoundaries` with the create's action id, as the
  second planning pass pinned it
  ([C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount)).
