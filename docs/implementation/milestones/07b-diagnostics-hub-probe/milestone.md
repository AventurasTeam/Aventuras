# Milestone 7b: Diagnostics Hub and memory probe

## Goal

See what the app did. The
[Diagnostics Hub](../../../ui/screens/diagnostics/diagnostics.md) shows
every provider call, log line, delta and turn, with a run's in-flight
views live while the hub sits over a story. The
[memory probe](../../../memory/probe.md) captures every retrieval fault
with its stage and groups a capture's floor rows by source, and a pure
simulator re-ranks a capture under edited parameters. The probe's
screens follow in two slices this milestone names, designed 2026-12-22
and still to be planned.

## Why now

Everything the hub reads is already written: the delta log, the HTTP
and turn capture sinks, the log buffer, and probe captures. Nothing
shows it. `app/diagnostics/index.tsx` is a stub that says "coming
soon", and the only probe surface is a development route. The sinks
have also aged against canon: the call buffer still locks itself once
resident runs fill it, a chapter close's capture has no anchor, and
Electron main's unhandled rejections reach no log.

It follows [Milestone 7](../07-providers-app-settings-onboarding/milestone.md)
for one thing: that milestone's leave rule and run snapshot (its
[C4](../07-providers-app-settings-onboarding/milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story))
let the hub open over a running story without ending the run. Milestone
7 has shipped whole, so nothing here waits on it.

## Narrative / overview

**Three engines first, then four screens on top of them.** The roadmap
drew one diagnostics slice and one probe slice. Research found the hub
entirely unbuilt (five tab bodies, a selector, a cross-tab substrate, a
gantt) and found that three pieces of pure engine work sit under it,
none of which needs a screen to be proven. So the milestone builds the
engines first and puts each screen on an engine that is already tested.

**The engine track** has three slices that start at once and touch no
screen.

- [Slice 7b.1](./slices/01-capture-engine.md) brings the sinks up to
  canon. The call buffer gets its 500-row cap with three-tier eviction
  and a byte ceiling that strips bodies and keeps rows. Every run gets
  an anchor and a typed summary, so a close or a classifier pass groups
  under the turn it followed. Electron main gets a log emitter and its
  rejection handlers. A failed database write names its table, row and
  constraint in the log.
- [Slice 7b.2](./slices/02-probe-capture-simulator.md) changes the
  probe capture's format once: a failure records its stage and detail,
  whatever threw, and each floor row records its name and source. It
  adds the redundancy classifier and a pure simulator, proven by an
  identity run that must reproduce every captured trace before any
  screen renders one.
- [Slice 7b.3](./slices/03-change-prose.md) makes change prose word all
  twelve delta-logged tables and never show two sides that read alike.
  World's and Plot's History tabs get the second half at once; the
  delta log is the first reader of the first.

**The hub track** builds the screen in the order its tabs depend on
each other.

- [Slice 7b.4](./slices/04-hub-shell-calls-logs.md) builds the hub's
  shell (route, selector, tab strip with badges, the view state that
  the master switch wipes, the cross-tab arrival) and the two
  app-global tabs, Call log and Logs. They read buffers only, so the
  shell is proven on the simplest tabs.
- [Slice 7b.5](./slices/05-delta-log.md) builds the delta log: a paged
  query over a persisted table in two scopes, names resolved from the
  database per row branch, all twelve tables worded through 7b.3, and
  the footer link that opens a row's entry in the reader.
- [Slice 7b.6](./slices/06-per-turn-inspector.md) builds the per-turn
  inspector last, because its detail pane is made of the other three
  tabs' rows: a turn tree over the captures, a gantt, and Calls, Logs
  and Deltas sections scoped to a run or a turn.

**The probe's screens are designed and wait for their slice docs.** The
probe screen doc and the probe contract doc disagreed in ten places, the
first being where the probe lives. The developer ruled at Milestone 7's
promotion that one design session settles them, and it ran 2026-12-22:
the probe is the hub's first tab, and both docs now say the same thing.
The two screen slices are named below with what is settled; their docs
are written in a second planning pass. Until 7b.7 the hub's first tab is
an empty slot.

Sequencing carries most of this milestone. The contracts below pin
only what two slices build side by side or what a later slice must not
have to rediscover.

## Slices

- [Slice 7b.1](./slices/01-capture-engine.md) — the capture engine:
  the call buffer's cap and eviction, run anchors and summaries,
  Electron main's log emitter, the write-error mapper (C1, C6)
- [Slice 7b.2](./slices/02-probe-capture-simulator.md) — the probe
  capture's format and the simulator engine (C5)
- [Slice 7b.3](./slices/03-change-prose.md) — change prose for all
  twelve delta-logged tables, and no two sides that read alike (C3)
- [Slice 7b.4](./slices/04-hub-shell-calls-logs.md) — the hub's shell,
  Call log and Logs (C2)
- [Slice 7b.5](./slices/05-delta-log.md) — the delta log (C4)
- [Slice 7b.6](./slices/06-per-turn-inspector.md) — the per-turn
  inspector
- **Slice 7b.7** — the probe's activation, entry points and capture
  list. No slice doc yet: see [The probe's screen slices](#the-probes-screen-slices).
- **Slice 7b.8** — the probe's inspect and simulate views. No slice
  doc yet.

### The probe's screen slices

Their design is canon since 2026-12-22:
[`memory-probe.md`](../../../ui/screens/memory-probe/memory-probe.md) and
its wireframe for the screens, [`probe.md`](../../../memory/probe.md) for
the capture and the simulator. Their slice docs are written in a second
planning pass with its own audit, which starts from this:

- **7b.7, activation, entry points and the capture list.** Story
  Settings · Memory's Probe section, the only writer of
  `probe_mode_active`, with its stats, `Clear all captures` and the
  failed-write line; the per-story activation link in App Settings ·
  Diagnostics that Milestone 7's Slice 7.10 leaves hidden; the reader's
  per-entry probe action and the `Deep` checkbox beside Send, with its
  request kept per branch; the capture list with its states and the tab's
  badge; an opened capture's header, with export and delete. It follows
  7b.2, 7b.4 and 7b.5.
- **7b.8, inspect and simulate.** The seven sections, the failed
  capture's notice, the settings line, the row Sheet, and compare-only
  simulate under
  [`probe.md`](../../../memory/probe.md#simulator-contract): a light
  capture simulates per-type budgets and `min_score_threshold` only, a
  deep capture everything. It writes nothing to the story: no apply, no
  snapshot, no re-capture. It removes `app/dev/probe-captures.tsx`. It
  follows 7b.7.
- **What that pass must not miss.**
  - The activation link and the probe tab's own links push Story Settings
    above App Settings or the hub, the stacked-route case Milestone 7's
    C4 names: its pop check steps past both to the route below them. When
    that story's Story Settings is already beneath, the link returns to
    it.
  - The Probe section's switch saves with the Memory tab, as a section of
    its own in that tab's save session
    (`useStorySettingsSection`), not a key of the draft in
    `components/story-settings/memory-knobs-panel.tsx`: Milestone 7c's
    Story Defaults builds on that draft, and the probe has no default.
    Its stats and buttons act at once, outside the session.
  - The activation link lands in Slice 7.10's Diagnostics panel
    (`components/compounds/diagnostics-settings-panel.tsx`), whose story
    shows no link today. That panel's probe copy
    (`settings:diagnostics.probeBody`) names the story's "Probe switch"
    and "Story Settings · Memory" as literal text, not through those
    labels' own keys: does 7b.7 reword it to the labels it ships, or
    compose it from their keys?
  - The reader's probe action needs a fourth form of the cross-tab
    arrival (C2): a branch and an entry, resolved to a capture on any
    branch of the story. It moves the selection to that capture's branch,
    as an inspector arrival does.
  - `Not in the story now` needs each capture's reply looked up by its
    create delta. `deltas` has no index on `action_id` (7b.5 measured its
    reads and added none), so the lookup goes, on each of the story's
    branches, from `target_entry_id` to the next reply, then to its create
    through `deltas_chain_idx`.
  - An edit of several budgets at once, which `Use current budgets`
    sends, can mark `entities`, `lore` and `happenings` in one result,
    each with its own reason; and a refused `chapters` marks
    `happenings` too, so more than one line can show above the tables.
    One edit can also refuse both, and then the Chapters notice's
    "Happenings still uses the captured chapters" is wrong: there is no
    Happenings result.
  - A run and its capture can name different reasons on purpose: a probe
    the bound cut off fails the run as `init` and is captured as `call`
    ([`probe.md → Failed captures`](../../../memory/probe.md#failed-captures)).
  - Simulating can fail on a capture that opened: a row the writer never
    produces makes `simulateCapture` throw a plain `Error`, not a
    `SimulationRefusedError`. The Simulate tab shows the damaged state for
    it.
  - A budget lowered below its type's seated keyword rows keeps those
    seats, so a simulated type can use more tokens than its budget
    ("17 of 1"). The funnel line's rule that a type never spends over its
    budget holds for captures alone.
  - A card's rows skipped for budget include keyword matches no pool holds
    ([`probe.md → Capture format`](../../../memory/probe.md#capture-format)).
    The funnel line's count per type follows the same rule, or the two
    disagree.
  - The ranker takes any finite weight, and a sum past the float limit
    scores every row `NaN`. The edit's inputs set the bound.
  - `captureSummarySchema` throws on a damaged `summary`, and no reader
    isolates it per row, as `decodeCaptures` does for payloads. The list
    needs one, or a single bad row blanks it.
  - The cost of a deep capture on a phone is unmeasured: 0.3 to 0.7 s on
    desktop, on the JS thread. 7b.7 measures it on an Android release
    build before the checkbox ships there, and 7b.8 measures opening one,
    about 18 MB of JSON.

## Dependency graph

```
day one:  7b.1   7b.2   7b.3

7b.1 ────────────→ 7b.4
7b.3, 7b.4 ──────→ 7b.5
7b.1, 7b.4, 7b.5 → 7b.6
7b.2, 7b.4, 7b.5 → 7b.7
7b.7 ────────────→ 7b.8
```

Every Milestone 7 slice this milestone leaned on has landed (7.5, 7.6,
7.10, 7.12 and 7.15 among them), so no edge or shared-file pair with
that milestone is left. C7 says what their code holds at the seams these
slices edit.

- **Day-one startable:** 7b.1, 7b.2 and 7b.3. They share no source,
  locale file or migration with each other; 7b.1 and 7b.2 both edit `eslint.config.js`, on different lines
  (C7).
- **7b.4 follows 7b.1** for the fields its rows show: evicted bodies, a
  body that was never captured, main-process log rows and the subsystem
  list.
- **7b.5 follows 7b.3 and 7b.4.** It words rows through 7b.3's prose
  and mounts in 7b.4's shell.
- **7b.6 follows 7b.1, 7b.4 and 7b.5.** Its tree reads 7b.1's anchors
  and summaries, and its sections reuse 7b.4's and 7b.5's rows and the
  delta log's query. The action id on the classifier's description
  embeds ships in its main PR: Slice 7.12 already carries an id through
  the embed layers.
- **7b.7 follows 7b.2, 7b.4 and 7b.5.** It reads 7b.2's capture fields
  and summary column, mounts in 7b.4's shell, and takes 7b.5's entry
  link and refresh hook.
- **Critical path:** 7b.1 → 7b.4 → 7b.5 → 7b.6. The probe's screens hang
  off 7b.5 and are on no one's path.

## Slice contracts

### C1 — What the sinks hold

Provider: [Slice 7b.1](./slices/01-capture-engine.md). Consumers: 7b.4,
7b.6.

The shapes are canon's
([`observability.md → httpCallSink`](../../../observability.md#httpcallsink),
[`turnCaptureSink`](../../../observability.md#turncapturesink),
[`Main-process emit`](../../../observability.md#main-process-emit-electron)).
This contract pins what the code lacks today and what canon leaves
open.

- **`HttpCall`** (`lib/diagnostics/types.ts`) gains
  `bodiesEvicted?: true`, `evictedBodies` and `bodyCaptured?: false`,
  and is a union on `state`: only an ended call has an end, a status or
  an error. `evictedBodies` comes with `bodiesEvicted` and only with it,
  and names each body the row held when the strip took them, at least
  one; an empty or absent body wasn't held (amended at Slice 7b.4's
  review, 2026-12-23: the mark alone claimed a response body on rows
  that never held one). `bodyCaptured` is ruling R4: the native
  streaming branch of `lib/ai/transport/fetch.ts` completes a call at
  its headers with no body, and sets `bodyCaptured: false` so a row can
  tell "never captured" from "evicted" and from "empty". Its
  `durationMs` is then time to headers. No other path sets the field: every other branch
  completes with the body or fails the call. Such a row still holds its
  request body, so byte pressure can strip it too; a row carrying both
  marks shows each body slot's own note, the evicted one for the request
  and the not-captured one for the response (amended at the canon pass,
  2026-12-04: the evicted note alone claimed a response body that never
  existed).
- **A failed call names its error.** Canon's Call log shows an error
  kind such as `TypeError` on a failed row, and `failCall` keeps
  only the message, its secrets redacted (`http-call-sink.ts:131-141`).
  `HttpCall` gains `errorName?: string`, the thrown error's `name` when
  it has one; the redaction stays. A call that failed on its expired
  bound is named `TimeoutError`, read off the caller's signal.
- **Eviction.** `appendHttpCall` (`http-call-sink.ts:48-74`) drops the
  hard lock on resident actions for canon's three tiers, at a cap of 500. The byte ceiling strips bodies only. Both are canon's and are
  not restated here.
- **`lastEvictedTurnCallAt: number | null`** joins the store and
  `DiagnosticsReadState` (`lib/diagnostics/core/store.ts:38-47`), and
  `clearBuffers()` resets it. The caveat it drives is conservative: a
  whole-row eviction of a later run's call can raise the mark past the
  start of an older run that lost nothing. Both canon docs say so; 7b.6
  shows the caveat as canon draws it.
- **`TurnCapture`** (`types.ts:40-54`) gains an optional `summary`, a
  `TurnCaptureSummary` with all five variants typed now. 7b.1 writes four:
  the fresh close, the re-run close, the periodic classifier and the
  suggestion refresh. The summary-regen site is Milestone 7c's, with
  that pipeline; the translation retry's is Milestone 8's. Whichever of
  7b.1 and Milestone 7c's Slices
  [7c.6](../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
  and [7c.7](../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
  lands first builds the type and `recordSummary` whole, and the others
  keep them. If 7c.6 has landed, 7b.1 records nothing at the periodic
  classifier's empty-window return: the pass's summary is 7c.6's, after
  its prompt fit.
- **Anchors.** `Pipeline` (`lib/pipeline/types.ts:226-244`) gains an
  optional `anchorMode`. `beginRun` (`orchestrator.ts:165-186`) reads
  the branch's head narrative entry for every `head-entry` run, only
  while `isDiagnosticsEnabled()` is true, and fails open.
  `recordTargetEntry` (`orchestrator.ts:241-243`) fires only for a
  `produced-entry` run; only `per-turn` emits `createStoryEntry`, so
  nothing else loses a call. Pipeline tests run with the gate on
  (`lib/pipeline/__tests__/harness.ts`), so the read runs there too,
  against a migrated database.
- **`PhaseEvent.durationMs`** is set on exit in `runNode`
  (`orchestrator.ts:323-344`). `abortRun` passes canon's concise reason
  where it passes `cause.reason` today (`:527`). `unwindRun` keeps
  `'unwound'` (`:154`), which canon's list lacks and two tests pin;
  7b.1 adds it to canon.
- **`LOG_SUBSYSTEMS`** becomes a runtime tuple beside the
  `LogSubsystem` type (`lib/diagnostics/kinds.ts`), for the Logs tab's
  filter and for `ingestMainLog`'s validation.
- **A main-process row** is an ordinary `LogEntry` with
  `fields.process === 'main'` and no `actionId`. Main's five
  `console.warn` calls become such rows, under `bootstrap` and
  `embedder`.
- **The main-log bridge mounts above the tree a language change
  rebuilds.** `UiLanguageRebuildRoot` (`app/_layout.tsx`) remounts
  everything under it on a language pick, and main drains its buffer to
  whichever window subscribes. A bridge inside the rebuilt tree would
  subscribe twice.
- **Everything new reaches the barrel** (`lib/diagnostics/index.ts`):
  the read state's new field, `TurnCaptureSummary`, `LOG_SUBSYSTEMS`,
  `LOG_ENTRIES_CAP` (for the inspector's Logs caveat, which since Slice
  7b.6 reads a mark of its own, `lastEvictedTurnLogAt`),
  `setHttpBodyByteCeiling`, `ingestMainLog`.
  Deep imports fail lint.

### C2 — The hub's shell

Provider: [Slice 7b.4](./slices/04-hub-shell-calls-logs.md). Consumers:
7b.5, 7b.6, 7b.7, 7b.8.

- **One route.** The hub stays at `app/diagnostics/index.tsx`. Tabs are
  state inside it, not routes, and so is a detail a tab pushes. Nothing in the hub pushes a route of its own. A route it
  pushed would sit between the hub and a story's route pushed later
  above it (`SwapResumeHost`'s `Resume`), and Milestone 7's pop check,
  which steps past `diagnostics/index` only, would need it in its
  step-past set.
- **Back.** Back leaves the hub unless the active tab holds a pushed
  detail, and then it steps that detail back first. Canon's phone flow
  for the inspector needs this (detail, then tree, then out). The repo's
  pattern is the route-level `useMasterDetailBack`
  (`hooks/use-master-detail-back.ts:21-41`), which needs a navigation
  context and so can't live in a tab body.
- **A tab registry.** 7b.4 creates `components/diagnostics/tabs.ts`
  with one entry per tab: its id (`probe`, `turns`, `calls`, `logs`,
  `deltas`), its label, whether it is story-anchored, its body
  component, a badge component, and optionally its back state (below). Body and badge are
  components, not hooks: a hook reached through an array, or called for
  one tab and not the next, changes the hook order between renders. The
  shell mounts all five badge components wherever it lists the tabs,
  and only the active tab's body. In the strip a badge renders in the
  tab trigger's children, not its `count` prop, which has no tone
  (`components/ui/tabs.tsx:33`, `:64-69`). In the Select form the
  options carry plain labels and the shell renders each row with the
  same badge component through the Select's row renderer
  (`components/ui/select.tsx:540`, `:773-787`); it doesn't reuse
  `DetailTabs`, which takes counts as numbers. A badge reads stores or runs a query of its
  own (the delta log's counts a table) and needs no React context but
  the query client's, whose provider sits above both portal hosts. The
  phone Sheet's rows render in a portal that drops every other context,
  the navigation context included, so a badge calls no hook that needs
  one (`useIsFocused`, `useFocusEffect`). It may read the focus through
  `useIsRouteFocused`, which always reads focused in that portal: the
  delta log's count does, to rest while another screen covers the hub,
  and so does every hub part that reads the capture buffers, through
  `useHubDiagnostics`.
  Catching up on return comes from the hub store's `focusTick` (below).
  All five render the pill the shell exports, `HubTabBadge`. Canon gives two answers for the
  tablet form (the hub doc says a strip, the tabs pattern says a Select
  above three tabs); 7b.4 settles it and corrects the one that loses. A
  later slice adds or replaces its own entry and edits no shell file.
  7b.4 registers `calls` and `logs`, and three placeholders: `turns`
  and `deltas`, each replaced by its slice, and `probe`, which shows a
  neutral empty state until 7b.7.
- **On phone a pushed detail hides the hub's rows.** While the active
  tab's `back` reports a pushed detail, the shell hides the tab Select
  and the story row at the phone tier, for every tab
  ([Mobile expression](../../../ui/screens/diagnostics/diagnostics.md#mobile-expression)).
  The probe pushes its open capture at every tier; the rows hide on phone
  alone. Added 2026-12-22 by the probe's design.
- **A tab's pushed detail lives in the hub store.** Whether a tab
  shows a pushed detail is derived from its slot of the hub store, as
  App Settings derives its own from its selection
  (`app/settings/index.tsx:79`), never held in the tab body's state. A
  registry entry may carry `back`: a selector from its slot to whether
  a detail is pushed, a store action that steps it back, and a subtitle
  component. The route reads the active tab's `back` with one store
  selector and feeds `useMasterDetailBack`, the top bar's back arrow
  and its title. So a body that unmounts on a tab switch leaves its
  detail in the store, to be there on return as canon asks, and the
  route never holds a dead body's callback. The mouse's Back button on
  web calls the router directly
  (`hooks/use-mouse-history-buttons.ts:22-28`) and leaves the hub even
  with a detail pushed, as it does on App Settings today; that gap is
  recorded, not closed here.
- **The first tab.** The hub opens on the tab it was last on. With no
  stored tab it opens on `turns`, and on `probe` once 7b.7 lands.
- **View state lives in `lib/stores/ui/`**, in one hub store 7b.4
  creates: the active tab, the selected story and branch, and a slot
  per tab for its filters, expand state and selection. Each later slice
  adds its tab's slot. `setDiagnosticsEnabled(false)`
  (`lib/actions/settings/diagnostics.ts:16-25`) resets the store in both
  places it calls `clearBuffers()`: after a clean write, and when the
  write landed but the settings store couldn't be re-read. Canon's implementation note puts
  the selection "in the diagnostics store"; `lib/diagnostics` owns only
  the buffers and may not import `lib/stores`, so the note is corrected
  by 7b.4. In a development build the switch is locked on, so the state
  lasts until the app quits.
- **The selector.** The Actions menu passes what the surface knows
  when it pushes the hub from a story
  (`components/compounds/app-actions-menu.tsx:106`): a `branch` route
  param from the reader, World, Plot and the chapter timeline, each of
  which has its branch in its own route; a `story` param from Story
  Settings, whose route holds only the story id
  (`app/story-settings/[storyId].tsx:71-72`). Neither comes from the
  menu's `story` prop, which is undefined until the story resolves. The
  hub applies each param that arrives, at mount or when the entry pops
  back to a mounted hub, then clears it from its route; a repeated param
  reads as none. It resolves the other half: the
  story from a branch, or the story's current branch from a story.
  Without a param the selector keeps its stored pick, or prompts when
  there is none; canon says it always prompts, and 7b.4 corrects that.
  The hub re-reads a stored pick each time its route gains focus, at
  mount and on every return, unless a param was applied for that visit.
  Story-anchored tabs read the selection from the hub store and nowhere
  else.
- **The hub's focus is a store value.** The route's own focus effect
  bumps a counter in the hub store, and anything that must refetch when
  the hub regains focus subscribes to that counter. `useIsFocused` and
  `useFocusEffect` need a navigation context, which a badge in the phone
  Select or in Storybook doesn't have
  (`hooks/use-master-detail-back.ts:17-19`).
- **The hub's branch reads never touch the reader's.** The branches
  store holds one story at a time and a refresh replaces it
  (`lib/stores/branches/branches.ts:20-22`, `:86-97`); the reader's
  branch chip reads it and disappears when its branch is missing. So
  the hub reads a story's branches with the plain `readStoryBranches`
  (`:28`) into the hub store, and never calls the refresh. A story's
  current branch comes from its stories row or
  `readStoryCurrentBranchId` (`:50`). A branch's story comes from the
  open-story store when it is the open branch, else from
  `readBranchStoryId` (`:62`). The inspector's tree and badge cover the
  picked branch alone (`selection.branchId`), so they read no branches
  at all. Amended at Slice 7b.6's planning (2026-12-25): with a story's
  branches in one list, a fork's `entry #47` reads like its parent's.
- **The shell owns "Pick a story".** The selection is `none`,
  `resolving` or `ready`, and a story-anchored tab's body mounts only
  with a ready selection or an arrival held for it. The shell shows the
  pick state, and the loading line whenever the selection is
  `resolving`, a held arrival or not; a body mounts for a held arrival
  only once the selection is `none` or `ready`. No tab builds either.
- **The branch picker on phone.** Canon moves the branch picker into a
  story-anchored tab's filter row on phone. 7b.4 exports the picker;
  7b.5, 7b.6 and 7b.7 each place it in their filter row at that tier.
- **Cross-tab arrival.** One store call, `arrive`, opens a tab with
  an arrival.
  Three forms:
  - `actionId`, optionally with `focusEntryId`, into Call log or Logs;
  - `actionId`, optionally with `focusBranchId` and `focusDeltaId`,
    into the delta log;
  - into the inspector, either `actionId` (a run), or `focusBranchId`
    with `focusDeltaId` and no action id (a user edit, which belongs to
    no run: the inspector reads the delta's position and finds its
    turn).

  7b.7 adds the fourth, into the probe: a branch and an entry.

  The destination tab consumes the arrival once, applies canon's nudge
  rule, and keeps the `actionId` as its Turn tag until the user clears
  it. It passes the arrival it applied, `consumeArrival(held)`, which
  does nothing once a newer one has replaced it: a body reads the
  database first, and an arrival that lands meanwhile must survive.

  An arrival into the inspector also moves the selection, and 7b.4's
  store call owns that: it sets the branch from the run's capture or
  from the delta at once, and the story when that branch's story read
  lands. The inspector holds the arrival until the selected story's
  branches include that branch, showing neither "Pick a story" nor the
  previous story's tree, and only then consumes it. A branch whose
  story can't be read, and a run whose capture has aged out (calls and
  log lines outlive captures and carry no branch), show canon's
  aged-out state whatever is selected; for a user edit that is the state
  of an edit with no turn to show, without its button. Dropping a held
  arrival, as a tab switch does, drops only the arrival: the selection
  move it started still completes, so the selection never stays
  `resolving`.

  Two hubs can be mounted over the one store. Only the focused one
  applies an arrival: a body reads it through 7b.4's
  `useHeldArrival(tab)`, null in a covered hub, and never from the store.
  The selection move is the store's own, made once.

- **Rows other tabs embed.** 7b.4 exports the Call log's and the Logs
  tab's row components, `CallLogRow` and `LogRow`. The host controls a
  row's open state through `expanded` and `onExpandedChange`, and three
  more props serve the inspector: `showActionChip`, `trailingAction`
  for its `↗`, and `sheetAction`, the same action in the phone Sheet's
  header. 7b.4 also gives the Raw JSON viewer its title and header
  action, which the delta log's rows use at every size, and the hub's
  shared formatters in `components/diagnostics/format.ts`. Its row
  list, `HubRowList`, is generic over its items and leaves expansion to
  the host when no expanded id is passed: the inspector keeps a Calls
  row and a Logs row open at once in one list. On web such a host names
  its open rows in `openKeys`: the list keeps them mounted, and measures
  one that closes out of view again. Native ignores the prop, and there
  the inspector adds and removes no row while a row's Sheet is open.
  7b.5 exports the delta
  log's row host the same way (C4). 7b.6 embeds all three and restyles
  none, with one exception: `CallLogRow` and `LogRow` take `stacked`,
  which draws their phone form at any tier, for a pane too narrow for
  the columns. Unset, they follow the tier.
- **The hub's own Actions menu.** The hub mounts the Actions menu as
  App Settings does. The menu omits `Open Diagnostics Hub` on the hub
  itself by passing no handler, as it omits `Open App Settings` on App
  Settings.
- **One hub per story stack.** The hub entry pops back to a hub in the
  stack only when that hub sits on the story's stack, and pushes one over
  the current screen otherwise: Slice 7.15's rule for
  `Open App Settings`. The story is the open one in the stores, never
  the menu's `story` prop; with none open it pops back. The same rule
  covers App Settings' hub entry, the hub's own `Open App Settings` and
  the master-off state's link. `surfaceOnStoryStack`
  (`hooks/story-stack.ts`) takes the route names, which
  `useAboveStoryNavigate` derives from the link.
- **Gate.** The hub reads Milestone 7's `useDiagnosticsGate()` for its
  master-off state and nothing reads the stored switch directly. The
  master-off state's link to App Settings · Diagnostics is built with
  Milestone 7's `components/app-settings/settings-links.ts`.

### C3 — Change prose for twelve tables

Provider: [Slice 7b.3](./slices/03-change-prose.md). Consumers: 7b.5,
7b.6; World's and Plot's History tabs change only by the
identical-sides rules.

The wording is canon's
([`world.md → Change prose`](../../../ui/screens/world/world.md#change-prose),
[`architecture.md → Delta history diff resolution`](../../../architecture.md#delta-history-diff-resolution)).
This contract pins the seams 7b.5 builds against.

- **`DIFF_TABLES` and `DIFF_TABLE_ROWS`** (`lib/history/prose-fields.ts:10`,
  `diff-walk.ts:54-74`) cover all twelve tables. The walk no longer
  throws for the other five (`diff-walk.ts:156`).
- **`ProseTarget`** (`lib/history/diff-prose.ts:19-21`) takes a
  relationship with `side: null`, and `fieldPathLabel`
  (`field-labels.ts:111-117`) stops throwing for it.
- **`ProseContext`** (`diff-prose.ts:23-30`) gains two lookups the host
  supplies: `chapterLabel(chapterId)` and `formatWorldTime(seconds)`.
  Both return null when the host can't resolve one, and the prose falls
  back as canon says. None of World's and Plot's seven tables has a
  chapter or world-time field, so their one host
  (`components/history/history-tab.tsx:207-221`) passes lookups that
  return null. 7b.5 passes its database-backed ones (C4).
- **`liveName` keeps its meaning**: the name of a row that exists on
  the row's branch now, or null. What changes is who answers it in the
  hub (C4), not the renderer.
- **`DiffCacheEntry`** (`diff-walk.ts:27-30`) gains `pairIds` for a
  relationship row. The identical-sides rules add no field.
- **`cleanTerm`** is canon's. 7b.3 creates it in
  `lib/keyword-terms.ts`, beside `dedupeTerms`, and moves the term
  writers onto it. Nearly all already pass through `newTerms` or
  `cleanList`, so few other files change: `lib/world/draft-text.ts`,
  `merge-terms.ts` and `entity-merge.ts`, the close agent's `fields.ts`,
  and `TagInput`, which commits clean terms. Two more writers join
  them by the developer's ruling, and canon now lists them. The wizard's
  finish (`components/wizard/finish.ts`) stored term lists verbatim at
  five sites and passes each through `cleanList`. The `.avts` import
  needs no edit: it creates rows through World's save functions, which
  already clean their lists, so a test covers it. Stored spellings are
  normalized going forward only; nothing is backfilled.
- **Three additions 7b.5 may use.** `refIdsOf` also returns an entry's
  `pairIds`; `fieldPathLabel` takes `side: null` with the two viewers'
  names, or null for the fallback labels; and the barrel exports
  `DIFF_TABLES` and `chapterIdsOf`, the counterpart of `entryIdsOf`.
- **A structured blob is compared after the stored partial is laid
  over the new value.** Object-typed metadata keys are stored for undo
  as nested partials (`lib/actions/delta/delta-encoding.ts:113-120`)
  while the walk's new side holds the whole value, so a raw comparison
  would word an unchanged blob as updated. 7b.3 adds the sentence to
  canon.
- **A requested retrieval bump is recorded; an unrequested one never
  is.** The cache's flood guard rests on the second half
  (`diff-walk.ts:181`).
- **`story_entries.metadata.retrievalQueries` stays unregistered** as a
  term list. Registering one array path on a column forces every array
  path in its schema to register (`lib/actions/delta/registry.ts:199-217`),
  so the renderer defaults to an exact match where `termMatchOf` is
  undefined.

### C4 — The delta log's query, lookups and row

Provider: [Slice 7b.5](./slices/05-delta-log.md). Consumers: 7b.6, and
7b.7 for the entry link and the refresh hook.

- **One query layer.** 7b.5 builds a paged read of `deltas` for a
  story in both scopes, with canon's ordering and keyset cursors, and a
  second read by a set of action ids plus a position span, which is
  what the inspector's Deltas section asks for, on the turn's branch:
  a fork copies deltas with their action ids. The second read is
  7b.5's to build even though 7b.6 is its only caller, so one slice
  owns every read of the table.
- **Every filter applies in the query.** Canon says in one place that
  filters apply "on the rendered rows" and in another that search is
  SQL. On a long log the first hides rows that exist: a filter over
  loaded pages can't find a delta on a page not loaded. So source,
  target table, scope, time range, the action id and the free-text
  filter all narrow the read. 7b.5 corrects the first passage.
- **The free-text filter matches names per branch.** World's search
  matches names in memory, against a name map it already holds for its
  one row (`lib/history/query.ts:149-152`,
  `lib/history/link-ends.ts:28-31`), and hands the matching ids to SQL
  after a 250 ms debounce. The hub has no such map. 7b.5 loads one per
  branch in scope and keeps it until the next refresh, never per
  keystroke, and matches substrings, as canon's Tab 5 filter says,
  where World matches word starts. Its id list keys branch, table and
  row id together: a row renamed on one fork must not match, or miss,
  the other branch's rows. Its field-path arm keeps World's
  label-matched paths and drops the arm that matches old field values
  (`query.ts:61-66`, `:133-139`), which canon excludes for the hub. The
  match reaches whatever name a row shows, ruled at 7b.5's planning: a
  deleted row's from its delete delta's payload, and an entry's label.
- **A focus arrival reads down to its row.** A jump always carries the
  row's action id, and the arrival applies it as the Turn tag, so the
  read is already narrowed to that action's deltas. The arrival first
  reads the focus row itself by `(branchId, id)`: the nudges need its
  source, table and time, which the arrival doesn't carry, and the
  free-text filter is tested against it. A row the free text hides
  shows an empty state that names the text, with no paging. Otherwise
  the list loads from the top of the filtered read until the row is in or the
  read ends. It never starts mid-log: paging runs one way everywhere in
  the app, and no list here prepends rows. One action can hold many
  deltas (a chapter close writes every tool call under one id, and
  `All branches` repeats each copy), so 7b.5 measured this read too: it
  needs no index on `action_id`.
- **Lookups come from the database, per row branch (R1).** One loader
  takes a branch and the ids a page of rows refers to, and returns live
  names for entities, lore, threads and happenings, entry labels,
  chapter labels, and a world-time formatter built from that branch's
  era flips. It answers for every row, the loaded branch included: the
  hub never reads names from the working-set stores, which hold one
  branch (`components/history/history-tab.tsx:54-71`) and would mark
  every other branch's refs deleted
  (`baseRef` in `lib/history/diff-prose.ts`). Entry labels come from a
  read of `(id, position)` by id, not from `readEntryIndex`, which reads
  every entry of the branch with its excerpt.
- **Refresh.** The query layer refetches, once per burst, on the
  pipeline bus's delta events, on `onLogRewritten`
  (`lib/actions/delta/post-commit-hook.ts:9`) and on the hub regaining
  focus, which it reads from the hub store's counter (C2), not from a
  focus hook. A bus delta event names no branch
  (`lib/pipeline/types.ts:89-91`), so any delta event refetches the open
  scope. While another screen covers the hub, neither a delta event nor
  a rewritten log refetches it, and the regained focus catches it up.
  Those three triggers cover every writer that can run while the hub is
  open: a run's writes reach the bus, a redo from a toast and a
  reversal fire `onLogRewritten`, a second window can't exist under the
  single-instance lock, and boot recovery ends before any screen.
- **A twelve-table row host.** `humanizeDelta` is typed to World's
  seven tables and to `HistoryRow` (`lib/history/humanize.ts:53-58`,
  `:116-135`). 7b.5 builds the hub's own: a table-prefixed target name
  for each of the twelve, a keys-only summary until the diff arrives,
  and the prose after. `useDiffOutcomes`
  (`components/history/use-diff-outcomes.ts:43-96`) keys its map by
  delta id; 7b.5 moves it to `branchId:id`. It has one other caller,
  the History tab. The row host reads the navigation stack and the hub's
  own route key through the navigation and route contexts, and treats
  either missing as no reader beneath, so a story or a test supplies
  fake ones.
- **`DeltaLogRow`** (`components/compounds/delta-log-row.tsx`) gains
  the optional `branchLabel` on its `delta` prop, as the pattern doc
  has it, with its accessible-label keys, and an optional
  `cutFieldPathFirst`. World's, Plot's and the review window's rows pass
  neither and don't change.
- **A hub row's controls sit in its footer (R2).** The row's press
  opens the Raw JSON Sheet. Canon draws the turn chip nested inside
  that button, which the row pattern forbids: a control in a
  [footer](../../../ui/patterns/delta-log-row.md#footer) is a control of
  its own, never nested. So the hub's footer holds the row's own
  controls in one line: the turn chip, the entry link, and in the
  inspector the `↗`. The row passes `entryId: null`, as the review
  window's rows do, and the footer names the entry.
- **The entry link (R2).** It shows when a reader of the row's branch
  is in the navigation stack beneath the hub and that branch is the open
  story's (`currentStoryStore`). A press sets `entry` on
  that reader's route and dismisses to it, as `useSurfaceNavigate` does
  for a matched route (`hooks/use-surface-navigate.ts:62-72`), never by
  its push at `:74`. The reader re-reads `entry` when the param
  changes, and the same entry set twice jumps twice. Every other row
  shows `entry #n` as plain text: a row on a branch with no reader in
  the stack, which covers another branch of the story beneath, a
  different story, and the hub opened from the library or from Story
  Settings opened from the library. Only the routes below this hub's own
  route key count, since the stack can hold two hubs. They are read when
  the rows mount and again each time the hub regains focus, from the hub
  store's counter (C2), and the match is resolved again at the press: a
  story opened above a covered hub drops the other story's screens from
  beneath it. The open branch is read at the same three moments. A screen
  with unsaved edits can keep another story's screens in the stack
  (`hooks/use-replace-story-stack.ts`), and a reader opens its story only
  as it mounts, so a link to that one would land on a reader with no open
  story.

  The link opens no story and resets no stack. Opening a story from the
  hub needs the library's own recovery for a story that won't open and a
  rule for unsaved edits beneath, and replacing the hub with a reader
  leaves a second reader over the first. The link goes only to a reader
  of the open story
  ([Stack-aware Return](../../../ui/principles.md#stack-aware-return)),
  so a dismiss to it stays in the story and the hub mounts no leave
  guard of its own. The inspector's Deltas rows get the same link
  from the same host.

- **The exported row host** takes the same three props as 7b.4's rows
  (C2). For a delta row the Sheet is the Raw JSON viewer at every
  size, with the header action 7b.4 adds to it.
- **One read is 7b.6's.** Attributing a user edit to a turn needs each
  entry's create position in the log. `readTurnBoundaries(db, branchId)`
  (`lib/history/turn-boundaries.ts`), beside 7b.5's reads and the one
  read of `deltas` 7b.5 didn't write, returns the branch's entries but
  its `system` ones, by position: id, position, kind, and the
  `log_position` of the delta that created it, null for the opening,
  which has none. It joins each entry to its create through the chain
  index, `deltas_chain_idx`, so it costs by entries and not by deltas;
  `deltas` has one other index, `deltas_log_position_uniq`. The
  inspector's tree labels and its removed-entry test read it too. In the
  module port (`deltaLogReads`) it is `turnBoundaries`, and
  `readTurnDeltas` is `turnDeltas`.
- **The refresh is a hook other reads join.** 7b.5 exports its three
  triggers as one hook that takes a callback, so the inspector's reads
  refetch on the same bursts instead of subscribing a second time.
- **Names 7b.6 builds against.** The second read is
  `readTurnDeltas`, taking a branch, a list of action ids and an
  optional span of log positions for user edits, and returning the
  matching rows newest first, all at once. The row host is
  `DeltaLogHubRow`, fed by `useDeltaRowViews`.

### C5 — The probe capture and the simulator

Provider: [Slice 7b.2](./slices/02-probe-capture-simulator.md).
Consumers: 7b.7, 7b.8.

- **One format bump.** The failure fields and the floor fields land in
  one PR and raise `CAPTURE_VERSION` once, from 7
  (`lib/db/probe-capture-types.ts`). Canon lets them share a bump
  only on that condition. Two tests hard-code the number
  (`e2e/tests/retrieval-q4.spec.ts`, `lib/probe/payload.test.ts`).
  The failure column is free text, so the failure fields need no
  migration of their own.
- **The probe's design adds to the same bump (2026-12-22).** The fields
  are canon's
  ([`probe.md → What gets captured`](../../../memory/probe.md#what-gets-captured--light-mode-default)):
  `action_id`, `entry_number`, `action_excerpt` and `chapter_number` in
  place of `chapter_id`; `keywordRetrieval` in the params snapshot; and on a
  candidate, an entity's `entity_kind` and `status`, a thread's `status`
  and a chapter's `chapter_number`. The table gains `action_id` and
  `summary`, loses `payload_size`, and keeps the payload last. The bump
  makes every stored capture unreadable, so the migration recreates the
  table empty instead of altering it, and no development capture is left
  to list.
- **A failed pass is captured light and keeps the deep request.** Its
  capture can't be simulated, so vectors would be waste. The request's
  move from one module flag to one per branch is 7b.7's, with the
  checkbox.
- **Failure fields.** `failure_reason` is one of `init`, `call` and
  `unexpected`, no longer the embedder's error kind, with
  `failure_stage` and `failure_detail` beside it, all null or all set
  ([`probe.md → Failed captures`](../../../memory/probe.md#failed-captures)).
  The same bump makes `embedding_model_id` nullable in the payload
  (`lib/db/probe-capture-types.ts`, `lib/probe/payload.ts`), since a
  story with no embedder set fails before one is known, and lets
  `prompt_buffer_tokens` default to 0 for a failure that precedes the
  buffer read.
- **Three failure paths, each captured.**
  1. **The resolve.** `resolveStoryEmbedder` returns a failure or throws
     (`lib/pipeline/definitions/blocking-embed.ts`), and before 7b.2
     either ended the phase before the capture closure existed. 7b.2
     captures both, by the resolve rule below.
  2. **A pre-read throw** is captured and rethrown: stage
     `pre_read`, reason `unexpected`.
  3. **A fault inside the pass.** `runRetrieval` throws
     `RetrievalFaultError` for anything that isn't a vector invariant,
     carrying the stage the pass reached; the phase captures and
     rethrows. A timeout inside the pass records its stage the same way.
- **The resolve rule.** One 300 s bound covers the resolve, the
  pre-reads and the pass (`EMBED_TIMEOUT_MS`). Before the pass:
  - a failure the resolve **returns**, the bound not expired, is captured
    at stage `resolve` with reason `init`, and returned unchanged;
  - a **throw** from it (the installed-models listing or the stored-dims
    read rejecting) is captured at stage `resolve` with reason
    `unexpected`, whatever the error's class, then rethrown;
  - a bound that **expires** is captured at the stage the phase had
    reached, `resolve` or `pre_read`, with reason `call` and the timeout
    as its detail, never at a pass stage. If the resolve then returned a
    failure, as a cut-off dimension probe does, the phase returns that
    `init` failure; if the step succeeded, it returns the embedder `call`
    failure a timeout returns, and the pass doesn't start. A step that
    throws follows the throw's rule;
  - a **cancel** read before the capture's write starts writes none, and
    the phase returns `aborted`. An aborted outer signal always wins, the
    bound expired or not; one that lands while the row is being written
    keeps it
    ([`probe.md → When a capture is written`](../../../memory/probe.md#when-a-capture-is-written)).
- **Floor rows.** `StructuralFloorRow` gains `display_name` and a
  seven-value `source`, is validated by `assertCaptureShape`, and is
  exported from `lib/db`.
- **The gate.** `captureProbe` reads `isDiagnosticsEnabled()` where it
  reads the stored switch, and the file loses its exemption from the lint
  rule that keeps phases off `appSettingsStore` (`eslint.config.js`). The unit tests that set
  the gate by writing settings configure the gate thunk instead.
- **`classifyQueryRedundancy`** lives in `lib/probe/redundancy.ts` and
  returns one of `absent`, `ok`, `small_corpus`, `warn`, `invalid`.
- **The simulator** (`simulateCapture`) is a pure function of a decoded
  capture and an edit, and returns, per type, the new selection and each
  row's change against the captured one. It throws
  `SimulationRefusedError` for three cases, and its `refusal.reason` names
  which: `failed-capture`; `out-of-range`, a value the ranker can't take, with
  its `field`; and `light-capture-edit`, on a light capture any edit
  beyond per-type budgets and `min_score_threshold`, with its `field`
  ([`probe.md → Simulatable parameters`](../../../memory/probe.md#simulatable-parameters)).
  A `field` is a path under `params`, such as `ranker.weights.action` or
  `retrievalBudgets.lore`, so a screen can mark the input.
  The deep path is the existing per-type replay
  (`replayType`, `lib/probe/replay.ts`) run over an edited copy. The slice's
  first task is the identity run: an empty edit must reproduce every
  captured trace, in both modes.
- **Not every edit is faithful, and the engine says so.** For each
  type the result carries whether it is faithful, and when it isn't,
  which reason applies. Two reasons:
  - `keyword-seats`, on `entities` and `lore`: any edit to either
    type's budget, up or down, while the capture's
    `keyword_injections` holds a row of the edited kind, seated or cut.
    A type's seat cap is a share of its budget
    (`lib/retrieval/injection.ts:153-159`, `:196-198`), a seated row
    leaves the pool and a cut one stays
    (`rankPerType`, `lib/retrieval/ranker.ts`), and a seated row's scores were
    never captured, so the engine can't recompute who sits. The type
    edited is marked, and the other one too when the captured cascade
    could reach a second depth (`cascade` on and `cascadeMaxDepth` at
    least 2), since a seated row's text is then searched for the other
    type's keywords (`injection.ts:170-209`); at depth 1 the loop runs
    once and nothing crosses types (`injection.ts:79-80`). Until
    2026-12-22 the capture didn't store the cascade, and both were
    always marked.
  - `chapter-boost`, on `happenings`: whenever the simulated chapter
    selection differs from the captured one, whatever edit caused it, a
    threshold edit on a light capture included. Chapters rank first and
    decide the happenings' boost (`rankAll`, `ranker.ts`), and the replay
    rebuilds that boost from a stored flag (`replayType`).

  A third case gives no result at all. A deep edit can lift a row the
  capture pre-filtered into the kept set, and such a row stores no
  text and no token cost, so the replay refuses it. That type's result is then a refusal
  naming the reason, `pre-filtered-row`, and the other types' results
  still come back. It needs a pool larger than the pre-filter's cut.

  The screen's words for all three are canon's
  ([`memory-probe.md → When a result isn't exact`](../../../ui/screens/memory-probe/memory-probe.md#when-a-result-isnt-exact)).

- **The edit's shape leaves room.** It is an object, not a parameter
  list, so per-row `pin_signal` overrides can join it later. They are
  parked, and 7b.2 builds no override input.
- **Exports.** The simulator, its edit and result types and
  `classifyQueryRedundancy` are exported from `lib/probe`'s barrel.
- **`RankAllInput` is not widened.** Canon asks for a per-type replay
  only; the carried item closes with no work.

### C6 — A failed write's table, row and constraint

Provider: [Slice 7b.1](./slices/01-capture-engine.md). Consumers: none
in code; the Logs tab shows the fields as it shows any.

- **Where (R3).** The fields are attached at the orchestrator's two
  catches (`lib/pipeline/runtime/orchestrator.ts:199-201` for a group,
  `:222-226` for one delta). `ActionLayerError` (`:38-45`) carries them
  to `runPhases` (`:592-603`), which already builds the `action-layer`
  error whose type has them (`lib/pipeline/types.ts:48-54`).
- **The action layer describes its own failure.** The orchestrator
  can't read a table or a row off the action it holds: an action's
  shape differs per kind (`lib/actions/types.ts:70-72`), only the
  registry maps a kind to its table, and `lib/pipeline` may not import
  it. And once the transaction throws, the action layer holds nothing
  either: the prepared outcome is a local
  (`lib/actions/delta/apply-delta-action.ts:189-209` for one delta,
  `:322-389` for a group), and the raw SQLite error names no write. So
  the error has to carry them. Both `runInTransaction` calls gain a
  catch that rethrows a typed error holding the cause and the list of
  prepared targets, each a table and a row id, and keeping the cause's
  message, which callers log. The port gains `describeWriteError(e)`
  (`lib/pipeline/runtime/action-port.ts:13-63`), on the precedent of
  `describeReplayError` (`:46`), bound in
  `lib/actions/delta/action-port.ts`. It answers for that typed error
  and for nothing else, so a handler's throw, or a throw after the
  commit, is never described as a failed write. Nothing is stashed at
  module level: two runs on different branches can be inside a
  transaction at once.
- **Table and constraint always come from the message.** Even one
  delta is several statements: the `deltas` row is inserted first, then
  the target row, then any cascade. Naming the action's table would
  blame the wrong one when the log insert fails.
- **The row id is set only when exactly one prepared row is on the
  parsed table**, counting rows, not writes. That holds for one delta
  and for a group alike. A
  relationship create's id is minted by its handler, so it comes from
  the prepared outcome, never from the action.
- **Where they show.** On `pipeline.phase_exception` always. On
  `pipeline.run_aborted` they are read off the failure that entry
  reports: when the reversal throws, `abortRun` replaces that failure
  with the reversal's own error (`:494-502`), committed or not, and the
  entry then carries no write fields. No screen gains a place for them.
- **Parsing.** UNIQUE and NOT NULL name `table.column`, CHECK names
  the constraint and no table, a foreign-key failure names nothing.
  The slice's first task captures one failure of each kind on desktop
  and on Android, whose bindings differ. A shape the mapper can't
  parse leaves all three fields out and keeps the message.
- **What counts as a prepared write.** The target row of each action
  and the rows a delete cascades to. The `deltas` log row doesn't
  count: it logs the action rather than being one of its targets, so a
  failure parsed to `deltas` carries its table and constraint and no
  row.
- **`constraintViolated` names the kind, then what SQLite names**:
  `UNIQUE t.a, t.b`, `UNIQUE index 'name'` for an expression index,
  `NOT NULL t.a`, `CHECK name`, `FOREIGN KEY`. Canon's type comment carries the same shape since the canon pass.
- **Refusals aren't mapped.** Three producers return an `action-layer`
  error as a refusal, not from a database throw
  (`chapter-close-metadata.ts:184`, `close-stackables.ts:115`,
  `close-awareness.ts:346`); they stay as they are. The last two set
  `tableName` already, so the log entries take the write fields only
  from an error that holds `constraintViolated`: every mapped failure
  sets it and no refusal does.

### C7 — Shared files

Milestone 7 has landed, so no slice here shares a file with an open slice
of that milestone. This contract lists the files whose seams its slices
left changed, and what each slice here must keep there. Milestone 7c's
[C8](../07c-story-settings-memory-engine/milestone.md#c8--shared-files)
lists the files that milestone and this one share; each slice doc here
carries its side of those pairs.

- **`lib/pipeline/runtime/orchestrator.ts`:** 7b.1 edits `beginRun`,
  `handleEvent`, `runNode`, `abortRun`, the two catches and
  `runPhases`' catch. It keeps the run's settings snapshot
  (`runSettings: PreflightSnapshot`), threaded through `runPhases`,
  `runNode`, `runParallelGroup` and `phaseContextOf`, and
  `run_aborted`'s level: debug for a cancel, error for a failure.
- **`lib/pipeline/types.ts`:** 7b.1 adds `Pipeline.anchorMode` beside
  the shipped `PhaseContext.runSettings`.
- **Pipeline definitions:** 7b.1 writes summaries in
  `periodic-classifier.ts`, `suggestion-refresh.ts`,
  `chapter-close-boundary.ts` and `chapter-close-metadata.ts`, and
  declares `anchorMode` in `per-turn.ts`. A phase reads settings from
  `ctx.runSettings`: `eslint.config.js` bans `appSettingsStore` in
  `lib/pipeline/definitions/`.
- **`lib/pipeline/definitions/per-turn-retrieval.ts`:** 7b.2 owns the
  capture closure and the phase's failure paths. The resolve is async,
  and one bound spans the resolve, the pre-reads and the pass; C5's
  resolve rule says what is captured. This file is the ban's one
  exemption, for the gate read 7b.2 removes, so 7b.2 ends the exemption.
  7b.7 later reads the deep request per branch in the same closure. 7b.1
  doesn't edit this file.
- **`eslint.config.js`:** 7b.2 drops that exemption (`:371`) and rewords
  its message; 7b.1 narrows where `no-console` is off in `electron/`
  (`:411-427`) to `main.ts`, main's emitter and tests, so `electron/**`
  leaves that list. Unordered; the second to land rebases and keeps the
  narrowed rule.
- **`lib/ai/transport/fetch.ts`:** 7b.1 edits the native streaming
  branch and the three `failCall` sites, and adds a failed row for a
  request that can't be built. In `lib/abort.ts` the first abort's cause
  now stands, in `boundedSignal` and `linkedAbort` alike. It keeps the custom-JSON merge
  (`rewriteBody`) that runs before the request is built, and the branch
  that reads a refused event stream before handing it on.
- **`lib/diagnostics/`:** 7b.1 adds its exports and rewrites the cap
  test. It keeps the provider-secret registration and its header tests,
  `isDevDiagnosticsForced`, `holdGatedLogs` and the seven always-recorded
  kinds.
- **`lib/boot/bootstrap.ts`:** 7b.1 reads the gate wiring there and
  doesn't edit it. Boot itself makes captured calls (the launch catalog
  refresh), so the byte ceiling is set before boot starts, from the root
  layout.
- **`app/_layout.tsx`:** 7b.1 mounts the main-log bridge above
  `UiLanguageRebuildRoot` and sets the native byte ceiling.
- **`electron/main.ts`:** 7b.1 registers the rejection handlers at the
  top of the file, before `boot()` runs, and leaves the boot chain's
  `.catch`, whose dialog reads the stored language's strings, as it is.
- **`electron/db/service.ts` and `electron/embedder/`:** 7b.1 moves
  their five `console.warn` calls to `mainLog.warn`, with nine test
  spies.
- **`electron/native/`, the preload and `types/native.d.ts`:** 7b.1
  adds a channel and `onMainLog`, and widens `bridge-sync.test.ts`. The
  two copies of `NativeApi`, `osVersion` included, must stay identical,
  and Electron compiles under its own config, so 7b.1 runs both
  typechecks.
- **`lib/embedder/download/`:** 7b.1 adds R5's failure log to one helper
  that all four Hugging Face requests call, three in `model-card.ts` and
  the listing in `hf-model.ts`.
- **`components/ui/chip.tsx`:** 7b.4 adds tones and keeps
  `useChipHitSlop`.
- **`components/compounds/app-actions-menu.tsx` and its pure half**,
  with their tests and stories: 7b.4 adds the hub entry's `branch` and
  `story` params, its pop-back rule and its self-omission (C2).
  `Open App Settings`, the gate hook and the unguarded hub push stay.
- **`hooks/story-stack.ts`:** 7b.4 generalises the stack test to take
  route names. `reusesAppSettings` and the pop check's step-past set keep
  their behaviour.
- **Locale keys:** hub strings go in a new `diagnostics` namespace 7b.4
  registers in `lib/i18n/i18n.ts` and in the E2E harness's own list
  (`e2e/harness/i18n.ts`); delta-row strings stay in `history`. A unit
  test fails on any `t()` evaluated at module load, so option lists and
  label tables are functions or built at render.
- **`lib/retrieval/ranker.ts` and `run.ts`:** 7b.2 lifts the light
  walk out of `rankPerType` so the pass and the simulator share it, adds
  the stage a fault names, and in `assembleCandidates` gives a thread
  candidate its status and a chapter candidate its number, which
  `source-rows.ts` now reads. No other slice here edits them.
  Milestone 7c's
  [Slice 7c.8](../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
  makes a three-line edit in `run.ts`: the three row texts
  `assembleCandidates` builds inline move to named functions in
  `rendered-text.ts`, which it calls. That is an unordered pair with
  7b.2, on lines beside the two fields 7b.2 adds to the same thread and
  chapter candidates: the second to land keeps both. 7c.8 edits no line
  of `ranker.ts`.
- **`components/wizard/finish.ts`:** 7b.3 cleans the term lists it
  stores and edits nothing else there.
- **The classifier embeds' action id:** 7b.6 edits `per-turn.ts`,
  `per-turn-piggyback.ts`, `periodic-classifier.ts`, the description
  embedder, `lib/embedder-swap/app-deps.ts` and
  `lib/embedder/service.ts` (the truncation warning's id), with their
  tests and `lib/boot/bootstrap.test.ts`. `embedTexts` already takes an
  `actionId`; since 7b.6 every embed a run makes passes one, the three
  callers of `embedClassifierDescriptions` through
  `classifierEmbedder(ctx.actionId)`.
  Milestone 7c's circuit breaker and moved summary sit beside the same
  lines of `periodic-classifier.ts`; the second to land rebases.
- **`lib/history/`:** 7b.3 edits the walk, the prose and the labels;
  7b.5 adds the hub's humanizer and lookups in files of its own and
  changes `use-diff-outcomes.ts`. 7b.5 follows 7b.3, so no pair.
- **`lib/actions/delta/apply-delta-action.ts` and both
  `action-port.ts` files:** 7b.1, for C6.
- **Migrations.** 7b.2 adds one, which recreates `probe_captures`. 7b.5
  adds none: its measurement asked for no index on `deltas`. 7b.2's is
  generated last, on current `main`, so after Milestone
  7's one migration, `0026_m7_reader_font_scale`. Of it and Milestone
  7c's
  [Slice 7c.5](../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)'s
  (the lore cap column on `app_settings`), each that merges is
  regenerated on top of the ones before it.

### C8 — Canon

- **Five rulings change canon** ([Open questions](#open-questions),
  R1 to R5). They landed in a short pass of their own on 2026-12-04,
  after Milestone 7's canon batch, so no task here waits on them.
- **The hub's wireframe caught up with its doc** in the same pass: run
  summaries, the branch label, the evicted-bodies and not-captured
  notes, main-process rows, and the footer controls R2 adds.
- **Each slice's PR makes the canon edits its doc lists**, among them
  the stale notes this planning found.
- **Removals.** 7b.8 removes `app/dev/probe-captures.tsx` and its
  entry in the dev route list. 7b.4 replaces the hub stub.

## Definition of done

For the six slices planned now. 7b.7 and 7b.8 add their own when their
docs are written.

- **The call buffer never locks.** With 100 resident captures whose
  calls fill the buffer, a new call still records, and a one-part
  chapter close keeps every call it made. Past the byte ceiling the
  oldest bodies go and their rows stay, marked. (7b.1: unit tests on
  the three tiers and on stripping.)
- **Every run groups under a turn.** A turn followed by a classifier
  pass and a chapter close shows one turn with three runs, each with
  its summary; an aborted run names its reason. (7b.1: pipeline tests
  on the captures. 7b.6: the inspector's stories.)
- **Main-process errors reach the log.** A rejection thrown in
  Electron main before the window exists reaches the renderer's log
  once the app is up, marked as main's, and shows in the Logs tab.
  (7b.1: unit tests on the buffer and the drain, an E2E on the
  renderer's log, and a manual check in the packaged app, for which the
  slice adds a command-line switch that raises one. 7b.4: the row in
  the Logs tab.)
- **A failed write names what failed.** A UNIQUE and a NOT NULL
  failure each log their table and constraint on desktop and on
  Android; a CHECK failure logs its constraint; a failure with one
  prepared row on the table logs its row. The fields are on
  `pipeline.phase_exception`. (7b.1: unit tests from the captured
  messages.)
- **A retrieval failure is captured.** A story with no embedder set, a
  failed dimension probe, a rejected read inside the resolve, a bound
  that expires before the pass, a throw in a pre-read and a fault inside
  the pass each write a capture naming its stage, and the turn fails with
  the error it fails with today. A cancel writes none, unless it lands
  while a capture is already being written. (7b.2: unit tests; the dev
  route lists the fields.)
- **The simulator reproduces a capture, and says when it can't.** An
  empty edit gives back every captured trace, light and deep. On a
  light capture with no keyword injections, a lower budget drops the
  rows the ranker would drop. On one with injections, a budget edit
  either way on that type is marked not faithful, and so is the
  happenings' result when a threshold edit changes which chapters are
  selected. (7b.2: unit tests against captured fixtures.)
- **Every delta-logged table is worded.** A table test per table, the
  five new ones included, and no clause shows two sides that read
  alike. In World's History a row whose edit only changed normalization
  or spacing keeps its field-name summary and gains no prose clause.
  (7b.3.)
- **The hub opens over a running story.** From the reader during a
  turn, the Actions menu opens the hub with no leave prompt, the Call
  log shows the call pulsing and then finished, and Back returns to the
  story with the run intact. With a hub in the stack that isn't on that
  story's, the entry opens another over the story, so it never pops past
  the leave guard. (7b.4: E2E on desktop for the first, unit tests over
  stack fixtures for the second.)
- **The hub holds what it should.** Each tab shows its rows, filters,
  badge and empty states on desktop and phone; turning the master
  switch off clears the buffers and every tab's filters and selection.
  (Stories per tab, built by the tab's slice; 7b.4: a unit test on the
  wipe.)
- **The delta log reads any branch.** On a forked story, the
  `All branches` scope lists each branch's copy of a pre-fork delta with its
  branch, names resolved on that branch, and no ref reads as deleted
  only because its branch isn't loaded. A 10,000-delta story pages
  without a full scan, and a focus arrival for a delta far down the
  log lands on it, filtered to its run. (7b.5: E2E on the seeded fork,
  a measured query, and a component test of the arrival over 10,000
  rows. 7b.6: the jump itself, end to end.)
- **A row opens its entry.** With a reader of the row's branch beneath
  the hub, and that branch the open one, the footer link lands that
  reader on the entry and Back from there doesn't return to the hub.
  Opened from the library, and with a
  different story beneath, the row has no link. (7b.5: E2E for the
  first, stories for the other two.)
- **The inspector follows a run live.** Opened during a chapter
  close, the close's run grows on the timeline, and a jump from a run
  reaches its calls, its log lines and its deltas in their own tabs. On
  phone, Back from a run's detail returns to the tree. (7b.6: stories
  for the states; E2E for the jumps.)
- **On Android a streamed call says its body wasn't captured.**
  (7b.4: a device check on the slot emulator, recorded in the slice's
  Implementation notes.)

## Open questions

- **Unaudited.** The contract audit ran its two rechecks and stopped,
  as planned. Nothing rechecked what the second recheck and the slice
  writers' reports then changed: C2's badge components in the Select
  form, its pushed detail in the hub store, its branch reads and its
  arrival that waits for the selection; C4's name map per branch, its
  first read of the focus row, its entry link without a current-branch
  test and its inspector read on the turn's branch; C5's cross-type
  `keyword-seats`, its `pre-filtered-row` refusal and its rule for a
  bound that expires before the pass; C6's `constraintViolated` text
  and what counts as a prepared write; C1's `errorName`; and C3's two
  added term writers. The second recheck also listed what it couldn't
  verify by reading: that setting a param on an unfocused reader
  re-renders it, that a badge renders in the Select's row on the web popover, and
  a chapter close's real delta count. The final audit's own fixes had no
  audit either: the row list left to its host's expansion, the loading
  line kept by the route, the hub's focus as a store value, an arrival
  whose drop leaves the selection to complete, the turn tree's rule for
  a just-landed reply, a failed call's place under the byte ceiling,
  main's drain to whichever window subscribes, the merge's cleaned
  name keyword, and a badge's spoken text reaching the phone Select
  through the hub store. The same goes for what the re-read of 2026-12-22
  added: C2's one hub per story stack, its arrival that only the focused
  hub applies and its route params cleared once applied; C4's re-read of
  the stack; C5's bound over the resolve and the pre-reads; and C6's
  write fields taken only from an error that holds `constraintViolated`.
  Read them all at slice planning.
- **Probe design session: run 2026-12-22.** It settled the probe's
  screens, and canon carries every answer
  ([The probe's screen slices](#the-probes-screen-slices)). Where it
  changed a contract here, the contract says so: C2's phone rule and
  fourth arrival, C5's added fields, its light failure capture and its
  narrower `keyword-seats`, and C7's migration and `assembleCandidates`
  pair. None of those has had an audit; read them at slice planning, with
  the list above.
- **Rulings made after Milestone 7 shipped (2026-12-22).** The six slice
  docs and these contracts were re-read against `main` that day. Where a
  ruling changes canon, its slice's PR makes the edit:
  - **The hub entry pops back only on the open story's stack** (C2,
    7b.4): Slice 7.15's rule for `Open App Settings`, taken for every
    link between the hub and App Settings. Popping back to a hub below
    another story's screens would drop a busy story past both leave
    guards.
  - **A rejected read of the installed models, or of the story's stored
    dimensions, keeps the generic error** (C5, 7b.2): captured at stage `resolve`, reason `unexpected`, and
    rethrown. Switching embedder doesn't repair a failed read.
  - **A dimension probe the 300 s bound cuts off stays `init` on the
    run**, while its capture records `call` with the timeout (C5, 7b.2).
    An embedder that can't answer within the bound is too slow to use,
    so the run reads as having no usable one.
  - **Electron main's `console.warn` calls move to its log emitter**
    (7b.1). A packaged build shows no stdout.
  - **A user edit's turn** (7b.6): a turn's span runs from its first
    entry's create to the next turn's first, and the opening's turn
    starts at log position 0. Canon's "latest anchor entry at or before
    its log position" puts every turn's own user action in the turn
    before it, since that action's create is a user-edit delta written
    just before the reply.
- **Rulings made at promotion (2026-12-02).** Each changes canon. All
  five landed 2026-12-04, R4 with two additions: a row with both body
  marks shows each slot's own note (C1, amended), and a not-captured
  row's duration reads muted as time to headers. R3's pass dropped
  canon's claim that the Diagnostics UI renders the error's structured
  fields, and filed `phase-logic`'s unlogged ones to triage. The same
  pass settled where the story selector strip sits, which 7b.4 had left
  to it: under the tab strip, on the story-anchored tabs only:
  - **R1, names in the hub.** Names, entry labels, chapter labels and
    world time resolve from the database per row branch, for every row.
    Canon: `diagnostics.md` (Tab 5, Tab 2's Deltas and its turn tree,
    whose entry labels come from the same read), `world.md` and
    `architecture.md`, whose "a ref the working set doesn't hold reads
    `(deleted)`" is World's rule, not the hub's.
  - **R2, the delta log's entry link and footer.** A hub row's own
    controls sit in its footer: the turn chip, the entry link, the
    inspector's `↗`. The entry link shows when a reader of the row's
    branch is in the stack beneath the hub; a press returns to that
    reader at the entry. Other rows show the entry as text (C4).
    Amended three times at the contract audit: the first ruling had the
    press replace the hub, the second added opening a story from the
    library, and the navigation code supports neither safely; the last
    dropped a current-branch test that a reader in the stack already
    implies. 7b.5's planning put a test of the open story's branch back,
    for the one path where it doesn't (C4).
    Canon: `diagnostics.md` (Row tap behavior, Tab 2's Deltas,
    Tab 5's Implementation notes and Mobile expression),
    `delta-log-row.md` (Click behavior, which still points at the
    roadmap; Used by; the meta line's entry ref), and the `parked.md`
    entry on cross-hub-out navigation, whose claim about World's and
    Plot's rows was stale.
  - **R3, the write-error mapper.** Attached at the orchestrator's
    catch from a typed error the action layer throws; the fields ride
    two existing log entries; table and constraint from the message;
    the row only when one prepared row is on the table (C6). Canon:
    `generation-pipeline.md` (Fatal error categories), which said the
    Diagnostics UI renders the fields.
  - **R4, streamed bodies on native.** A streamed call on Android is
    marked as not captured, with time to headers as its duration.
    Canon: `observability.md` (Streaming, and the `HttpCall` type
    block), `diagnostics.md` (Row expansion, and Tab 2's claim that a
    pass's output is always in Calls). The `parked.md` entry for capturing streamed bodies on
    native is in this milestone's commit.
  - **R5, what the call log holds.** Every request through the
    provider transport. Embedder downloads and the Hugging Face
    metadata requests stay out; their failures reach the Logs tab.
    Canon: `observability.md` (`httpCallSink`, and the
    `embedder:download` source example), `diagnostics.md` (Tab 3's
    Source filter, which listed embedder sources).
- **Decided before this promotion** (Milestone 7's, 2026-12-02): the
  probe's scope; that the hub over a story isn't leaving it; that
  `RankAllInput` isn't widened.
- **Facts a slice's first task settles.** 7b.1: SQLite's failure text
  on desktop and Android (C6). 7b.2: the identity run (C5). 7b.5: the
  delta query's cost on a 10,000-delta story and whether it needs an
  index migration, since `deltas` has no index on `created_at` or
  `action_id` and no `story_id`. Settled: a desktop bench on an
  in-memory database, with no IPC hop, puts every page, count, focus and
  inspector read at a median under 4 ms, and the free text's name map at
  about 20 ms for one branch and 35 ms for two, mostly mapping and naming
  in JS, so `deltas` keeps its two indexes.
- **What Milestone 7c takes from this one.** `TurnCaptureSummary` and
  `recordSummary`, for two sites: its Regenerate summary slice records
  the `chapter-summary-regen` variant, and its prompt-budget work moves
  the periodic classifier's summary to after the trim, where canon
  wants it. Whichever of 7b.1 and 7c's Slices 7c.6 and 7c.7 lands
  first builds the summary type and sink method whole, to C1, and the
  others keep them; if 7c.6 has landed, 7b.1 records nothing at the
  empty-window return. 7b.6's
  classifier-embed task binds the action id at the three pipeline
  sites and doesn't widen the embed function's signature, which 7c's
  reconcile timeout also edits.
- **What Milestone 8 takes.** The `translation-retry` summary site,
  with that pipeline. Its roadmap entry carries it.
- **Sizes.** By their writers' counts: 7b.1 about 22 tasks, 7b.2 about
  23, 7b.3 about 18, 7b.4 about 20, 7b.5 about 22, 7b.6 about 21. All
  rose from the layout's estimates as the audits added work, the delta
  log's most (from 15). The developer ruled at Milestone 7's promotion
  that a slice a little over twenty stays whole. Each doc names the
  split it would make if its plan lands well past that: main's log out
  of 7b.1; the format and capture apart from the simulator in 7b.2; the
  twelve tables apart from identical sides in 7b.3; the store and
  shell below the two tabs in 7b.4; the data layer below the tab in
  7b.5; Deltas and user edits above the rest in 7b.6.
