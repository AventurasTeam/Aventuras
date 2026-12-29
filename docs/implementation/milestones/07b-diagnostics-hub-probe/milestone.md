# Milestone 7b: Diagnostics Hub and memory probe

## Goal

See what the app did. The
[Diagnostics Hub](../../../ui/screens/diagnostics/diagnostics.md) shows
every provider call, log line, delta and turn, with a run's in-flight
views live while the hub sits over a story. The
[memory probe](../../../memory/probe.md) captures every retrieval fault
with its stage and groups a capture's floor rows by source, and a pure
simulator re-ranks a capture under edited parameters. The probe's
screens follow in four slices, designed 2026-12-22 and planned in a
second pass on 2026-12-27.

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

**The probe's screens are four slices, cut by surface.** The probe
screen doc and the probe contract doc disagreed in ten places, the first
being where the probe lives. The developer ruled at Milestone 7's
promotion that one design session settles them, and it ran 2026-12-22:
the probe is the hub's first tab, and both docs now say the same thing.
This doc first named two screen slices. A second planning pass
(2026-12-27) priced them at about 30 tasks each, because the code under
the design is thinner than it reads: no read that leaves a capture's
payload alone, no signal that a capture was written, a deep request no
checkbox can follow, and no table. It cut them into four.

- [Slice 7b.7](./slices/07-probe-tab-captures.md) builds the tab: the
  reads and the change signal under it, the capture list, an opened
  capture with its header, and Story Settings' Probe section, the switch
  that turns it all on.
- [Slice 7b.8](./slices/08-probe-inspect.md) fills an opened capture
  with its seven sections. It needs only a decoded capture, which 7b.2
  shipped, so it starts beside 7b.7. It builds the repo's first wide
  table, and has the last word on the capture's format.
- [Slice 7b.9](./slices/09-probe-ways-in.md) adds the ways in: the
  reader's per-entry action and its arrival, the `Deep` checkbox with a
  request kept per branch, App Settings' activation link, a capture's
  export, and two navigation fixes those links need.
- [Slice 7b.10](./slices/10-probe-simulate.md) is simulate, over 7b.8's
  table: the values panel, the marks and tints, and the notices for a
  result the capture can't answer exactly.

7b.7 fills the hub's first tab, an empty slot until then.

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
- [Slice 7b.7](./slices/07-probe-tab-captures.md) — the probe tab: its
  captures, the list, an opened capture and the story's switch (C9)
- [Slice 7b.8](./slices/08-probe-inspect.md) — inspect: the score table
  and the seven sections
- [Slice 7b.9](./slices/09-probe-ways-in.md) — the ways in: the reader's
  action, `Deep`, the activation link, Back
- [Slice 7b.10](./slices/10-probe-simulate.md) — simulate

### The probe's screen slices

Their design is canon since 2026-12-22:
[`memory-probe.md`](../../../ui/screens/memory-probe/memory-probe.md) and
its wireframe for the screens, [`probe.md`](../../../memory/probe.md) for
the capture and the simulator. The second planning pass (2026-12-27) cut
them into four, ruled on what canon left open
([Open questions](#open-questions), R6 to R18), and pinned what crosses
them in [C9](#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount).

- **7b.7, the probe tab.** The reads that leave a payload alone (a
  branch's list from `summary`, the story's counts and size, one capture
  by id), a signal for a capture written, deleted or cleared, and the
  count of failed writes in a row; the capture list with its status line,
  filters, sorts, cards, states and badge; an opened capture, with its
  header and `Delete`; Story Settings · Memory's Probe section,
  the only control that turns a story's probe on, with its stats, `Open probe`,
  `Clear all captures` and the failed-write line. It follows 7b.2, 7b.4
  and 7b.5, which have merged.
- **7b.8, inspect.** The seven sections of an opened capture, read-only:
  `Selected`, `Queries` with the redundancy lines and the keyword scan
  text, and the five score tables over the repo's first wide table, with
  the funnel line, the row Sheet and the failed capture's notice. It
  opens with the capture's format: the unpack fix, and the vectors'
  encoding if its first check holds (C5). It starts beside 7b.7.
- **7b.9, the ways in.** The reader's per-entry probe action and the
  fourth arrival, with `No capture for this turn`; the `Deep` checkbox
  and its request, kept per branch; App Settings · Diagnostics'
  activation link; a capture's `Export`; the mouse's Back through the
  focused screen's step, and a leave guard that judges a pop by what
  stays on the stack. It removes `app/dev/probe-captures.tsx`. It
  follows 7b.7.
- **7b.10, simulate.** Compare-only simulate under
  [`probe.md`](../../../memory/probe.md#simulator-contract): the values
  panel, the marks and tints in 7b.8's table, the diff line, the notices
  for an approximate or refused type, and the settings line, which reads
  the story's current settings as `Use current budgets` does. A light
  capture simulates per-type budgets and `min_score_threshold` only, a
  deep capture everything. It writes nothing to the story: no apply, no
  snapshot, no re-capture. It follows 7b.7 and 7b.8.

**What each slice must not miss.** Found by the two passes' research, and
checked against the merged code on 2026-12-26.

- **7b.7**
  - The Probe section's switch saves with the Memory tab, as a section of
    its own in that tab's save session (`useStorySettingsSection`), not a
    key of the draft in `components/story-settings/memory-knobs-panel.tsx`:
    Milestone 7c's Story Defaults builds on that draft, and the probe has
    no default. Its stats and buttons act without Save. A button that
    leaves the screen still asks first on a dirty tab, through the
    session's leave request.
  - Nothing tells a screen that a capture was written: the writer runs a
    raw transaction and emits no event (`lib/probe/writer.ts`), and the
    delta log's refresh hook hears delta events only. The list, the badge
    and Story Settings' stats need the new signal. That hook still fits
    the `Not in the story now` tag, which changes with the log.
  - The only capture read selects every payload of the story
    (`capturesForStoryQuery`, `lib/probe/read.ts`). The list reads
    `summary` and `length(payload)` and never a payload.
  - `captureSummarySchema` throws on a damaged `summary`, and nothing
    reads `summary` in the app yet. The list isolates a bad row, or one
    blanks it. It reads `capture_version` before it parses the rest, or
    an older capture reads as damaged.
  - `Not in the story now` tests the reply's create delta, never any
    delta of the action: a first submission's action id also covers the
    user action, which outlives a regenerate (C9).
  - The writer has no story id, and the failed-write count is per story.
  - A run and its capture can name different reasons on purpose: a probe
    the bound cut off fails the run as `init` and is captured as `call`
    ([`probe.md → Failed captures`](../../../memory/probe.md#failed-captures)).
  - `Duplicate story` copies the switch on, against "the only control
    that sets it".
  - The tab's own links to Story Settings, in the status line and the
    empty state, return to that story's Story Settings when it is
    already beneath and push otherwise: `useSurfaceNavigate`
    (`hooks/use-surface-navigate.ts:51-78`) with
    `storySettingsTabHref(storyId, 'memory')`. A plain push would put a
    second Story Settings, with a second save session, over the first.
  - The list and the badge rest while another screen covers the hub and
    catch up as it shows again, as every hub read does.
- **7b.8**
  - A card's rows skipped for budget include keyword matches no pool
    holds
    ([`probe.md → Capture format`](../../../memory/probe.md#capture-format)).
    The funnel line's count per type follows the same rule, or the two
    disagree. The rule is private and summed over types today
    (`skippedForBudget`, `lib/probe/summary.ts`).
  - The shape guard proves only what the simulator reads. The views read
    more: query texts and token counts, keyword terms, stale counts, a
    candidate's scores, `drop_reason` and `display_text`.
  - `bypass_triggered` is `sim_blend >= tauRevive`, true for a fresh top
    row too. `Revived` is the rows the bypass saved.
  - A row of `SimulatedRow` holds the capture's own candidate object. A
    view that changes it corrupts the next simulation.
  - Opening a capture on Android unpacks through Expo's JavaScript
    `TextDecoder`, about 1.2 s for a deep capture on a desktop against
    0.06 s for a plain decoder.
- **7b.9**
  - A link to Story Settings pushed above another story's Story
    Settings, with a turn running, has its Back ask `Cancel & leave` for
    nothing until R7's fix. 7b.7's links can already reach that.
  - The reader's action opens `/diagnostics` with no route param: a
    param drops a held arrival. `Open probe` in Story Settings carries the
    story, so the two can't share a link.
  - The fourth arrival can't take the inspector's path through the
    store: its branch is known only after a database read, the mount's
    selection refresh supersedes a read made under the old selection, and
    `pickBranch` drops a held arrival
    (`lib/stores/ui/diagnostics-hub-selection.ts`). And the other way
    round: a hub that mounts with no param starts a refresh holding the
    selection it found, and writes that branch back after the arrival
    lands unless the sequence number moved
    (`diagnostics-hub-selection.ts:167-185`, `:244-249`), which R8 then
    reads as a change and closes the capture just opened. The lookup
    carries a token of its own, and the write that lands it advances the
    selection's sequence in the same step, as the inspector's path does
    (`diagnostics-hub-arrival.ts:43-52`). The store's end-of-read write
    can return an arrival only, not a slot (`EndWrite`).
  - Two presses in quick succession: before it lands, logs or consumes,
    the tab checks that the hub still holds the arrival it started with,
    or the older lookup lands over the newer one. `No capture for this
turn` is held in the slot (C9), not as a held arrival as the
    inspector's dead end is: leaving the tab clears it, but not when a
    covering screen took the tab away, and `Show all captures` clears it
    and shows the list in the same tab. Slice 7b.6's Implementation notes record the
    inspector's form of both rules.
  - The opening has no capture and shows no probe action.
  - From a user entry the lookup goes to the next reply. The user
    action's own create carries the first take's action id.
  - The entry card disables its whole action cluster during a run, and
    the probe action answers while the reply is being written.
  - The activation link lands in Slice 7.10's Diagnostics panel
    (`components/compounds/diagnostics-settings-panel.tsx`), which knows
    no story, and App Settings never loads the story list. Three stories
    there assert that no link shows. The panel's copy
    (`settings:diagnostics.probeBody`) names the story's "Probe switch"
    and "Story Settings · Memory" as literal text.
  - The deep request is one module flag with no branch, no way to un-ask
    and nothing to subscribe to (`lib/probe/mode.ts`).
- **7b.10**
  - An edit of several budgets at once, which `Use current budgets`
    sends, can mark `entities`, `lore` and `happenings` in one result,
    each with its own reason; and a refused `chapters` marks
    `happenings` too, so more than one line can show above the tables.
    One edit can also refuse both, and then the Chapters notice's
    "Happenings still uses the captured chapters" is wrong: there is no
    Happenings result. "The other types' results are exact." fails the
    same way whenever a deep edit refuses or marks another type, so each
    notice's sentence is built from the whole result.
  - Simulating can fail on a capture that opened: a row the writer never
    produces makes `simulateCapture` throw a plain `Error`, a `RangeError`
    or a `TypeError`, not a `SimulationRefusedError`. Whatever isn't a
    refusal shows the damaged state.
  - A refusal names one field, the first found. Two bad inputs mark one.
  - A budget lowered below its type's seated keyword rows keeps those
    seats, so a simulated type can use more tokens than its budget
    ("17 of 1"). The funnel line's rule that a type never spends over its
    budget holds for captures alone.
  - The ranker takes any finite weight, boost and decay. A sum past the
    float limit scores a row `NaN` or 0, the row drops as below the
    threshold, and the result reads as a faithful empty selection with no
    error. The edit's inputs set the bounds.
  - `scoreMoved` compares every score part exactly. A diversity edit
    moves only `mmr_score`, and a change too small to show still counts.
  - An empty edit can refuse: a stored budget the guard didn't prove
    returns `out-of-range` on a field nobody touched.
  - The simulator takes fractional budgets; a story's are whole.
  - Simulate opens with no edit and `Changes only` as its filter, so
    every table starts empty. An empty list has four wordings: no edit
    yet, a bad value as the first edit, an edit that changes nothing in
    this type, and an approximate type with no change.
  - A refused empty edit has no earlier result to leave standing: the
    tables show the captured rows, the named input is marked, and an
    edit to it repairs it. That holds for a budget whose value is bad. A
    budget whose key is missing can't be repaired, since the merge walks
    the captured keys (`lib/probe/simulate.ts:213-221`), so 7b.8's
    widened shape guard requires the five keys and such a capture opens
    as damaged.
  - The header links to Story Settings · Memory, canon's stand-in for
    "apply", by 7b.7's rule for the tab's links.
  - The light capture's line tells the user to tick `Deep` beside Send.
    The checkbox doesn't exist before 7b.9 lands, and is hidden on
    Android after (C5).

## Dependency graph

```
day one:  7b.1   7b.2   7b.3

7b.1 ────────────→ 7b.4
7b.3, 7b.4 ──────→ 7b.5
7b.1, 7b.4, 7b.5 → 7b.6
7b.2, 7b.4, 7b.5 → 7b.7, 7b.8
7b.7 ────────────→ 7b.9
7b.7, 7b.8 ──────→ 7b.10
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
- **7b.8 follows 7b.2 alone in code,** and 7b.4 and 7b.5 for the hub's
  conventions. Everything it shows comes from a decoded `StoredCapture`
  (`lib/probe/read.ts:11-20`), so it has no edge from 7b.7. The two
  start together and meet at one mount
  ([C9](#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount)):
  whichever lands second mounts the sections under the header.
- **7b.9 follows 7b.7.** Its arrival lands in 7b.7's slot and opened
  capture, its lookup reuses 7b.7's read of a standing reply, and its
  links lead to 7b.7's Probe section. It doesn't wait for 7b.8.
- **7b.10 follows 7b.7 and 7b.8.** It adds a step to 7b.7's slot, header
  and Back, and draws in 7b.8's table, strip and `Selected`. It doesn't
  wait for 7b.9: a deep capture for its tests comes from a fixture.
- **7b.9 and 7b.10 are unordered.** Both extend the probe's slot and the
  header (C9); the second to land rebases and keeps both.
- **Critical path:** 7b.1 → 7b.4 → 7b.5 → 7b.6, all merged. Of the
  probe's four, the longest path is 7b.7 or 7b.8, then 7b.10.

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
7b.5, 7b.6 and the probe's four, 7b.7 to 7b.10.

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
  with a detail pushed, as it does on App Settings today. 7b.4 recorded
  that gap and 7b.9 closes it (R6): the mouse's Back goes through the
  focused screen's step, as Android's does, on every route that
  registers one. Amended at the second planning pass (2026-12-27): the
  probe's `isPushed` reads the selection beside its own slot, which the
  entry's type allows, because its open capture closes when the selected
  story or branch changes (R8,
  [C9](#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount)).
- **The first tab.** The hub opens on the tab it was last on. With no
  stored tab it opens on `probe`: 7b.7 moved the default there from
  `turns`.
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

  7b.9 adds the fourth, into the probe: a branch and an entry (amended
  2026-12-27; this doc first gave it to 7b.7). It can't take the
  inspector's path, which knows its branch before any read: the probe's
  target is a capture, found by a read across the story's branches. C9
  says what it lands in. How it is held and resolved is 7b.9's to
  design, against the three shipped behaviours its part of
  [The probe's screen slices](#the-probes-screen-slices) lists.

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
7b.7 for the entry link and the refresh hook. Amended 2026-12-27: the
refresh hook serves the probe's `Not in the story now` tag alone, since
it never hears a capture written; `useEntryLink`
(`components/diagnostics/delta-log/use-entry-link.ts`) is reused as it
is; and 7b.7 lifts the row's private `EntryRef`
(`delta-log-hub-row.tsx:56-84`) into a shared control, the capture's
header being its third user.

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
Consumers: 7b.7 to 7b.10.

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
  move from one module flag to one per branch is 7b.9's, with the
  checkbox (amended 2026-12-27).
- **One more bump, 7b.8's, and the last (R11).** A deep capture stores
  each row's vector as a JSON array of numbers (`lib/probe/payload.ts`),
  and the replay rebuilds a `Float32Array` from it
  (`lib/probe/replay.ts:129`). On a desktop, with a synthetic capture of
  1,070 rows at 768 dimensions, stringify and gzip took about 750 ms
  that way and about 105 ms with each vector as base64 of its `Float32`
  bytes; the stored size fell from 7.7 MB to 3.4 MB. Hermes has no
  `Buffer`, and base64 there is unmeasured. So 7b.8's first task
  measures the encode and the decode on the emulator's Hermes. The gain
  holds if writing a deep capture takes at most half as long as with
  number arrays, and opening one with its vectors rebuilt takes no
  longer. Then 7b.8 moves the vectors to base64 and raises
  `CAPTURE_VERSION` once; otherwise the encoding stays and nothing
  bumps. The bump changes the payload alone: no column, no migration,
  and an older row lists as written by an older version, the state canon
  already draws. No slice after 7b.8 changes a captured field. Four
  places pin the number today: `lib/probe/payload.test.ts:407`,
  `summary.test.ts:154`, `read.test.ts:376`, and
  `e2e/tests/retrieval-q4.spec.ts:143`, the last on purpose, so that a
  bump must touch it. New fixtures and tests read `CAPTURE_VERSION`.
- **The unpack drops the polyfilled decoder (7b.8),** whatever that
  check finds. `decompressPayload` (`lib/probe/compress.ts:49-66`) calls
  `TextDecoder`, which on native is Expo's JavaScript polyfill
  (`expo/src/winter/runtime.native.ts`): about 1.2 s for a deep capture
  on a desktop, against 0.06 s for a plain decoder giving the same text.
  fflate's own `strFromU8` is no way out: it calls the same global
  whenever one exists. 7b.8 writes the decoder and checks it against
  `TextDecoder` on multi-byte text.
- **`Deep` (R13, 7b.9).** The request stays in `lib/probe/mode.ts`,
  kept per branch, with a way to withdraw it and a subscription the
  checkbox follows; `lib/probe` keeps its own state in its module, as
  the repo's infrastructure modules do, and gains no store. It is still
  read when the capture is written (`per-turn-retrieval.ts:108`), and
  the checkbox is disabled whenever Send is held: the reader's
  `actionsBlocked` (`app/reader-composer/[branchId].tsx:865`). "While a
  run is live" would leave gaps after Send, between an owed close and
  the turn and during a regenerate's sweep, when no run is registered
  (`components/reader/send-run.ts`). That makes canon's "before the turn
  is sent" true without threading the mode through submit, regenerate
  and retry. Whether `Deep` is offered at all is one constant exported
  from `lib/probe`, `DEEP_CAPTURE_OFFERED`: false on native until a
  physical device has measured both writing and opening a deep capture,
  in the manual pass after Milestone 7c closes. It is two sibling files,
  true in `.ts` and false in `.native.ts`, never a read of React Native's
  `Platform`: `lib/probe`'s barrel is loaded under Node by the bench and
  by `e2e/tests/retrieval-q4.spec.ts`, which can't parse React Native's
  source (`lib/embedder/runtime-os.ts` records the rule). 7b.9 creates it with the
  checkbox. 7b.10's light-capture line reads it, and drops "Tick Deep
  beside Send" where it is false; if 7b.10 lands first it creates both
  files as false, and 7b.9 turns the `.ts` one on.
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
  capture pre-filtered into the kept set, and such a row stores no text
  and no token cost, so the simulator refuses the type if its result
  needs that cost (7b.10 narrowed it from any lifted row). That type's
  result is then a refusal naming the reason, `pre-filtered-row`, and
  the other types' results still come back. It needs a pool larger than
  the pre-filter's cut.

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
  7b.7 passes the story's id for the failed-write count, at the
  writer's call; the change signal is raised in the writer (C9). 7b.9
  reads the deep request per branch in the same closure (`:108`,
  `:141`). Milestone 7c's Slice 7c.8
  removes one comment there (`:390-392`); each is a few lines, and the
  later to land rebases. 7b.1 doesn't edit this file.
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
- **The probe's four, among themselves.** Three pairs run at once:
  7b.7 with 7b.8, 7b.9 with 7b.10, and 7b.8 with 7b.9. In each the
  second to land rebases and keeps both, and each slice's doc says so
  for the files below.
  - **The hub store** (`lib/stores/ui/diagnostics-hub.ts`,
    `diagnostics-hub-slots.ts`, the stores barrel,
    `diagnostics-hub.test.ts`, and
    `lib/stores/__tests__/public-api.typecheck.ts`, which pins the
    arrival forms): 7b.7 adds the `probe` slot, 7b.9 the fourth arrival
    and the slot's missing-capture variant, 7b.10 the simulate step (C9).
    R8's clear is in the store's own subscription, in
    `diagnostics-hub.ts` (C9); 7b.9 edits `diagnostics-hub-selection.ts`
    and `diagnostics-hub-arrival.ts`, for the arrival.
  - **The registry.** 7b.7 replaces the `probe` placeholder in
    `components/diagnostics/tabs.ts`, the last one, so
    `placeholder-tab.tsx` and the `placeholder` locale group go with it,
    and moves `DEFAULT_HUB_TAB` to `probe`. Four test files mock every
    registry module and gain the new body, badge and `back`
    (`tabs.test.ts`, `hub-tab-strip.test.tsx`, `hub-route.test.tsx`,
    `hub-view.native.test.tsx`). The default's move also turns red plays
    in `hub-view.stories.tsx`, two in `hub-tab-strip.stories.tsx`, and
    those of `inspector/turns-tab.stories.tsx`, which mounts the real
    registry and never opens its tab.
  - **`lib/probe/`.** 7b.7: `read.ts`, `writer.ts`, the change signal,
    the failed-write count, a stale comment in `summary.ts`, and one
    export from `payload.ts` (`ACTION_EXCERPT_LENGTH`). 7b.8:
    `compress.ts`, `payload.ts`, `validate.ts`, `replay.ts`, and one
    export from `summary.ts`. 7b.9: `mode.ts`, the offered constant, two
    reads beside 7b.7's in `read.ts` (a capture by action id over a
    story's branches, and the newest for a target entry), and the
    export's builder. All four add to the barrel, and 7b.7 and 7b.8 both
    add cases to `read.test.ts`.
  - **`lib/actions/stories/delete-branch.ts` and `delete-story.ts`,**
    with a new actions file for delete and clear: 7b.7 (the signal after
    a branch delete; the failed-write count dropped with its story).
    7b.9 drops a branch's deep request in the same two.
  - **`components/compounds/toolbar.tsx`:** none of the four; 7b.7's
    filter row is its own and takes `Toolbar.Sort` as it is.
  - **`lib/history/turn-boundaries.ts`,** with `deltaLogReads.turnBoundaries`
    and its stand-in, which the inspector reads: 7b.7 adds the create's
    action id (C9); 7b.9 reads it. About a dozen inspector tests and
    stories build a `TurnBoundary` by hand and take the new field.
  - **`components/diagnostics/probe/`.** 7b.7 creates the folder; 7b.8
    works in `probe/sections/`, 7b.10 in `probe/simulate/`. The folder's
    shared parts are C9's. 7b.9 and 7b.10 both edit 7b.7's tab body, its
    header's action row and its `back` module with its test, the opened
    capture's stories, the wireframe and `e2e/locators/diagnostics.ts`;
    the read port is 7b.9's alone (C9). 7b.9 also edits the hub's route
    (`app/diagnostics/index.tsx`), for an arrival held while no body is
    mounted (C9).
    7b.10 also edits 7b.8's sections: their layout, for the values
    panel's column, and the table, for a tone on each row.
  - **`locales/en/diagnostics.json`.** One key group each under `probe`:
    `list` and `capture` (7b.7), `sections` (7b.8), `noCapture` (7b.9),
    `simulate` (7b.10), with `stages` and `types` shared (C9).
  - **`memory-probe.md` and its wireframe.** Each slice edits the
    passages its rulings name.
  - **`probe.md`.** 7b.8 rewrites Capture format and Capture cost if the
    encoding moves, and 7b.9 the same paragraph's "reachable only from a
    developer affordance today" (`:456-466`); 7b.10's Param drift
    follows 7b.8. The second of 7b.8 and 7b.9 keeps the other's
    sentences in that paragraph. The same pair meets in
    `memory-probe.md`'s deep-capture cost (`:635`, in a passage 7b.9
    rewrites and whose figure is 7b.8's), in `observability.md`
    ([Privacy](../../../observability.md#privacy), 7b.9's export;
    [Performance budget](../../../observability.md#performance-budget),
    7b.8's figure), in `lib/probe`'s
    barrel and `read.test.ts`, in `diagnostics.json` (7b.9's export keys
    sit in `probe.capture`), in the component inventory and the
    wireframe, and in 7b.7's opened capture and its stories: 7b.8 writes
    the mount there and moves the stories onto its fixtures, and 7b.9
    adds `Export` and the `missing` state to the same files. Whichever
    lands second keeps the other's stories and cases; a story a rebase
    drops turns nothing red.
- **With Milestone 7c,** none of whose slices has merged. Its
  [C8](../07c-story-settings-memory-engine/milestone.md#c8--shared-files)
  names 7c.3 and 7c.8 for the Story Settings route; the pairs are wider.
  Each is unordered, and carries a second-to-land criterion in both
  slices' docs: this pass's commit adds 7c's half where a rebase could
  lose something, an "If Slice 7b.7 has landed" criterion in 7c.1,
  7c.2, 7c.3 and 7c.8 and one for 7b.9 in 7c.2, since a rebase that
  dropped the Probe section would pass every criterion 7c had. The
  append-only files below need no half of their own: their rule is the
  same on both sides.
  - **`app/story-settings/[storyId].tsx`.** 7b.7 adds the Probe section
    under the Memory branch (`:299-315`), as a sibling of
    `MemoryKnobsPanel`, and edits no knobs file. 7c.1 moves tab selection
    to a hook and adds the per-tab rule; 7c.2 edits the Generation
    branch and the menu's props; 7c.3 and 7c.8 add props to
    `MemoryKnobsPanel` on the same branch.
  - **`locales/en/story-settings.json`, `story-settings.md`,
    `story-settings.html`, `e2e/locators/story-settings.ts`.** 7b.7 adds
    its own keys, section and locators beside 7c.1's, 7c.2's, 7c.3's and
    7c.8's.
  - **`app/reader-composer/[branchId].tsx`.** 7b.9 adds the probe
    action's and the checkbox's props; 7c.2 changes one prop line on the
    route's `AppActionsMenu` (`:2159-2167`).
  - **`lib/stores/index.ts`.** 7b.7 exports the slot's types, and 7b.10
    the simulate step's, through the barrel 7c.2 adds its lead picker
    store to.
  - **Append-only files,** where each slice adds its own entries and
    renames none: `docs/ui/component-inventory.md` (all four, against
    7c.1, 7c.2, 7c.7 and 7c.9), `locales/en/settings.json` (7b.9, 7c.5),
    `locales/en/reader.json` (7b.9, 7c.7), `e2e/harness/seed.ts` (7b.7,
    7b.9, against 7c.3 and 7c.5), `docs/observability.md`'s emission
    inventory (7b.7's and 7b.9's log kinds, against 7c.3, 7c.5 and
    7c.6), and
    `story-settings.json` again, for 7c.9's key.
  - **`app-settings.md`** (7b.9's R14, against 7c.9's Story Defaults)
    **and `app-settings.html`** (7b.9, 7c.5): different sections.
  - **`docs/followups.md` → Tuning and play testing.** 7b.10 corrects
    one entry; 7c.6 adds one.
  - **7c.1's criterion 23** counts the E2E specs named
    `story-settings-*`. 7b.7's spec takes another prefix.
  - **`per-turn-retrieval.ts`:** above.
- **Migrations.** 7b.2 adds one, which recreates `probe_captures`. 7b.5
  adds none: its measurement asked for no index on `deltas`. 7b.2's is
  generated last, on current `main`, so after Milestone
  7's one migration, `0026_m7_reader_font_scale`. Of it and Milestone
  7c's
  [Slice 7c.5](../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)'s
  (the lore cap column on `app_settings`), each that merges is
  regenerated on top of the ones before it.
  The probe's four expect none: 7b.8's bump changes the payload alone
  (C5). If 7b.7's measurement of the standing-reply read asks for an
  index, its migration follows the same rule.

### C8 — Canon

- **Five rulings change canon** ([Open questions](#open-questions),
  R1 to R5). They landed in a short pass of their own on 2026-12-04,
  after Milestone 7's canon batch, so no task here waits on them.
- **The hub's wireframe caught up with its doc** in the same pass: run
  summaries, the branch label, the evicted-bodies and not-captured
  notes, main-process rows, and the footer controls R2 adds.
- **Each slice's PR makes the canon edits its doc lists**, among them
  the stale notes this planning found.
- **Removals.** 7b.9 removes `app/dev/probe-captures.tsx`, its entry in
  the dev route list (`app/dev/index.tsx`), its line in
  `scripts/compiler-bailouts.baseline.json`, which fails the compiler
  check once the file is gone, and the sample path in
  `electron/bundle-path.test.ts`: one file removed and three edited.
  `armDeepCapture` and `peekCaptureMode` go with `mode.ts`'s rewrite.
  `capturesForStoryQuery`, `decodeCaptures` and `CorruptCapture` then
  have no caller outside `lib/probe`: they leave the barrel and stay in
  the module, whose fixtures and parity tests use them. Until then 7b.7
  and 7b.8 leave the route working. 7b.4 replaced the hub stub.
- **The second pass's rulings change canon** (R6 to R18,
  [Open questions](#open-questions)). Each rides the PR of the slice that
  builds it, as the rulings of 2026-12-22 did, and that slice's doc lists
  the passages.

### C9 — The probe tab: its slot, an opened capture, and the mount

Provider: [Slice 7b.7](./slices/07-probe-tab-captures.md). Consumers:
7b.8, 7b.9, 7b.10. Added at the second planning pass (2026-12-27) and
amended at its contract audit the same day.

- **The slot.** 7b.7 adds `probe` to `HubSlots`
  (`lib/stores/ui/diagnostics-hub.ts:56-61`), with its types and defaults
  in `diagnostics-hub-slots.ts`, exported through the stores barrel:

  ```ts
  type ProbeSectionId = 'selected' | 'queries' | RetrievalType
  type ProbeRowFilter = 'all' | 'seated' | 'dropped' | 'revived'
  type ProbeView = {
    section: ProbeSectionId
    rowFilter: ProbeRowFilter
    /** Open groups, by key: `Selected`'s, a type's keyword matches, the scan block, the settings line. */
    expanded: readonly string[]
  }
  type ProbeSlot = {
    filter: 'all' | 'failed' | 'deep'
    sort: 'newest' | 'tokens' | 'skipped' | 'size'
    /** Null shows the list. The number is the top bar's `entry #<n>`. */
    open: {
      kind: 'capture'
      branchId: string
      captureId: string
      entryNumber: number
    } | null
    view: ProbeView
  }
  ```

  `open` is a union on `kind` so that later slices add to it: 7b.9 a
  `missing` variant holding the branch and entry of
  `No capture for this turn`, 7b.10 a simulate step on the `capture`
  variant and `changes` among the row filters. `entryNumber` is there
  because the subtitle renders in the top bar, outside the body and with
  no props (`components/diagnostics/tabs.ts:39`), and must keep its
  number when the capture's row is evicted or its payload is damaged.
  It is the capture's own number, its user action's position
  (`per-turn-retrieval.ts:117`): a card passes its summary's, and the
  reader's arrival passes the position of the capture's
  `target_entry_id`, which its lookup holds, never the pressed entry's,
  or a press on reply #47 would title the capture `entry #47` over a
  header reading `entry #46`. It is never missing: the one card with no
  number, a damaged summary's, has `Delete` as its only action and
  doesn't open. The `missing` variant carries the pressed entry's own
  number. The row filter and the
  open groups are in the slot because canon keeps a tab's filters and
  expand state in the hub store
  ([`diagnostics.md → Cross-tab nav substrate`](../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-substrate)),
  and a tab's body unmounts on a tab switch. The store's `reset()`
  restores the whole initial state (`diagnostics-hub.ts:180-184`), so
  the master switch wipes the slot with no further code.

- **Opening is one function.** 7b.7 exports one slot updater that opens
  a capture, from `lib/stores/ui/diagnostics-hub-slots.ts`, beside
  `nudgeCallLog` and `nudgeLogs`, which store-side arrivals already
  call: 7b.9's arrival writes the selection and the slot together, and
  only the store can make that write. It sets `open` and puts `view`
  back to `selected`, `all`, nothing expanded. The list calls it, 7b.9's arrival calls it, and once
  7b.10 lands it also means inspect with no edits: an arrival at a
  capture left in simulate lands on inspect.
- **An open capture is on the selected branch (R8).** Any change of the
  selected story or branch closes it and shows the new selection's list:
  a pick in the strip, a route param applied to a hub whose slot still
  holds a capture, a story deleted. Both halves are pinned, since either
  alone fails:
  - **The store clears `open`** in its own subscription, which already
    hears every write (`diagnostics-hub.ts:104-107`): when `open` is set
    and the new selection is neither `resolving` nor ready on
    `open.branchId`. In the subscription and not in the selection's
    writes, because one of them is in another file: an inspector arrival
    into another branch of the same story moves the selection at
    `diagnostics-hub-arrival.ts:46-50`. It compares with `open.branchId`,
    never with the selection before, which is often `resolving`. It
    doesn't clear on `resolving`: a param that finds nothing restores the
    earlier selection (`diagnostics-hub-selection.ts:77-79`). An effect in the
    tab can't do this, because the shell mounts no body while the
    selection is `none` or `resolving`, or while another tab is active
    (`components/diagnostics/hub-view.tsx:73-82`).
  - **`isPushed` reads the selection too:** pushed while `open` is set
    and the selection is ready on `open.branchId`. Derived alone, a pick
    of another branch and back would reopen the capture; with the clear
    alone, a phone would show the pushed bar over `Pick a story` for a
    moment. The comment at `components/diagnostics/tabs.ts:30` changes
    with it.

  The reader's arrival moves the selection and opens its capture in one
  write, so the rule never closes what an arrival opened. An arrival
  that finds no capture lands the `missing` variant the same way and is
  then consumed: `No capture for this turn` is held in the slot and not
  as a held arrival. It is a pushed state, like an open capture. Leaving
  the tab clears a `missing` `open`, unless a covering screen took the
  tab away, or a hub opened later would show it for a turn asked about
  earlier. For the same reason the lookup writes nothing unless the
  arrival it started with is still held, and a probe body that unmounts
  consumes the arrival it holds: a Back pressed before the lookup lands
  would otherwise leave `missing` in the slot with no tab to clear it.
  No body is mounted while the selection is `resolving`
  (`components/diagnostics/hub-view.tsx:77`), which is the first press of
  a session, so the hub's route consumes a held probe arrival as it
  unmounts too, and clears a `missing` `open`, both whether a screen
  covered it or not: a hub popped from under another screen is left for
  good (`useProbeEndsWithHub`). A lookup that
  fails clears `open` with the arrival, or an older capture left open on
  that branch would read as the answer. For the same reason the arrival
  clears `open` as it starts, before any read: if the story then can't
  be read the store restores the earlier pick, and a capture left open
  there would stand as the answer too. R8's clear leaves `open` alone
  through `resolving`; an arrival, which asks for another capture,
  doesn't. For a user action that no reply
  answers yet, while a run is live on its branch, the state says the
  capture isn't written yet, in place of canon's three reasons, which
  are untrue for a first take whose retrieval hasn't ended (R18); the
  variant carries that as `unanswered`. A run writes one capture, for
  the branch's tail, so no older turn has one coming. That one state
  looks again when captures change and opens the capture once it is
  written, the single case where a lookup writes with no arrival held.

- **Showing the list is one function too.** `withCaptureClosed` closes a
  capture by its id and leaves anything else alone. `withListShown`
  clears `open` whatever its kind, a capture, `missing` or a simulate
  step. `Open probe` in Story Settings, `Show all captures` and the
  entry's `stepBack` to the list use it: a `story` param for the story
  already selected touches no slot, so without it `Open probe` would
  return to `No capture for this turn`.

- **Back.** The entry's `back` reports a push while a capture is open.
  One step returns to the list, and the next leaves the hub. 7b.10 adds
  the step from simulate to inspect. The top bar's subtitle is the
  capture's `entry #<n>`.
- **The opened capture is 7b.7's.** It reads one capture by
  `(branchId, id)`, decodes it with `decodeCapture`
  (`lib/probe/read.ts:71-89`), and shows the two unreadable states: an
  older version, known from the summary before any unpack, and damage,
  known when the unpack or the shape guard throws. It keeps the decoded
  capture while it stays on screen, so a capture evicted at the cap
  stays readable, as canon asks. It asks whether its row still exists at
  two moments, when its body mounts and each time the hub regains focus,
  and closes to the list when it doesn't: after a hub tab switch and an
  eviction, after `Clear all captures` pressed on a screen above the
  hub, or in a hub reopened later (R16). It never asks on the change
  signal below: a write and its eviction are one batch
  (`lib/probe/writer.ts:28-34`), so that would close the capture being
  read. The check is a read of the row alone, not a second unpack, and
  not left to the query cache, which keeps an unused read for 30 s and
  would make the same act end two ways. It closes from an effect, only
  while its hub's route is focused, through an update that leaves the
  slot alone unless `open` still names that capture. A capture is
  readable or not by its payload alone: one whose summary is damaged and
  whose payload is sound, which only the reader's arrival can reach,
  opens whole, and the header takes from the payload what the summary
  would have given. Two more ways end
  in the list by that same update: its own read of the capture finding
  no row, which is neither unreadable state, and its header's `Delete`,
  once the delete commits. A confirm is no focus change and the body
  doesn't hear the signal, so nothing else would close a capture the
  user just deleted; a delete that fails leaves it open. Its header
  holds the pointer line, the action's first words,
  the `Not in the story now` tag, the entry link, the run's chip and
  `Delete`. 7b.9 adds `Export` to that row, and 7b.10 adds `Simulate`
  and the settings line above it; those two are unordered, and the
  second to land keeps both.
- **The entry link checks its entry.** `useEntryLink`
  (`components/diagnostics/delta-log/use-entry-link.ts`) tests the reader
  beneath and the open branch, never the entry, and the delta log drops
  a dead entry outside the hook, by a label that didn't resolve. A
  capture stores its own label, and a failed turn's user action is
  reversed with it. So the header reads whether
  `(branchId, target_entry_id)` exists, with the tag's refresh, and
  shows plain text without it. The tag can't stand in: after a
  regenerate the capture is tagged while its user action still stands.
- **The mount.** 7b.8 exports `CaptureSections` from
  `components/diagnostics/probe/sections/`, taking
  `{ capture: StoredCapture; view: ProbeView; onViewChange: (view: ProbeView) => void }`.
  It never changes the capture it is given. 7b.7's opened capture
  renders it under the header for a capture that decoded, fed from the
  slot's `view`, in a box of bounded height that doesn't scroll itself
  and is keyed on the capture's branch and id: the table is virtualized
  and scrolls inside it, and nothing above the sections scrolls with
  them. The two slices run at once, so each spells the three
  view types as written above and neither imports the other's until the
  mount, which deletes the sections' copy and imports the store's.
  **Whichever lands second writes the mount,** with an E2E step from a
  card to a seated row in `Selected`. **A PR of either slice that is
  still open when the other merges goes back for the mount and that
  step before it merges,** whatever its review said earlier. Until the
  mount, 7b.7's opened capture is its header alone, with no placeholder
  copy, and 7b.8's sections show in stories.
- **What the two day-one slices share,** in
  `components/diagnostics/probe/`, each built by the first to land and
  used by the other:
  - `stageLabel`, the display label of each of the ten failure stages,
    with its strings in the locale group `probe.stages`: the card and
    the failed notice show the same ten;
  - the five type names, in `probe.types`;
  - one notice component with a warning and a danger tone: the
    failed-write line and the failed capture's notice are both drawn
    with it;
  - one light payload fixture that loads in a browser, for the opened
    capture's stories.

  Both slices put the `probe` locale group at `placeholder`'s place
  (`locales/en/diagnostics.json:9-11`), so the second to land meets a
  conflict there and not a duplicate key that git merged. 7b.7 replaces
  `placeholder` with it; if 7b.8 lands first it puts the group directly
  after `placeholder`, which the placeholder tab still reads
  (`components/diagnostics/placeholder-tab.tsx:9-27`).

- **Names.** 7b.7's doc gives the contract its names, and the other
  three use them: `withCaptureOpen`, `withCaptureClosed` and
  `withListShown` (`lib/stores/ui/diagnostics-hub-slots.ts`); `onCapturesChanged`,
  `capturesChanged` and `failedCaptureWrites(storyId)` (`lib/probe`);
  `createActionId` on `TurnBoundary` (`lib/history`); `probeReads` and
  `__setProbeReads` (`components/diagnostics/probe/reads.ts`);
  `useCaptureChanges`, with its resting option; the header's action row
  in `components/diagnostics/probe/capture-header.tsx`; the shared entry
  link in `components/diagnostics/entry-ref.tsx`. For the four parts
  the day-one slices share, the first to land names them.

- **When a reply stands.** A capture's reply stands while some branch of
  its story holds the `ai_reply` whose create delta carries the
  capture's `action_id`. `system` entries are skipped, the user action's
  own create never counts, and a capture whose run is still live
  (`generationStore`'s runs, by action id) carries no tag; that
  exemption holds until a read begun after the run ended has landed, or
  a good turn's card shows the tag for a moment. The tag refetches on
  7b.5's hook and on the pipeline bus's `run_complete`: in a failed turn
  the log is rewritten inside the reversal and the run leaves the store
  after it (`lib/pipeline/runtime/orchestrator.ts:543-570`), so with the
  hook alone its capture stays untagged until some unrelated write. The
  read is pinned:
  `readTurnBoundaries` (`lib/history/turn-boundaries.ts`) gains each
  entry's create `action_id`, and both questions are answered from its
  rows, one call for each branch of the story. 7b.7 asks it of a
  capture, for the tag; 7b.9 asks it of an entry, for the reader's
  action; so a capture opened from a standing reply never carries the
  tag. One opened from a user action during a regenerate can: the newest
  for that action is then the discarded take's.
  Two notes in shipped slice docs prescribe other reads and are
  re-addressed. `deltas` has no index on `action_id`; this read goes
  through `deltas_chain_idx`, and 7b.7's first task measures it at the
  cap over several branches, with the query plan pinned by a test,
  since an `ORDER BY log_position` has steered SQLite off that index
  before (`lib/history/link-ends.ts:281-283`).
- **The read port.** The tab's reads go through a module port with a
  stand-in for stories and tests, as the delta log's do
  (`components/diagnostics/delta-log/reads.ts:53-83`): a badge mounts in
  a portal with no context to carry them. 7b.9 adds its two reads to
  the same port. 7b.10 adds none: the story's current settings are
  already in the stories store, which the hub loads at mount.
- **Capture changes.** `lib/probe` exports one subscription. It fires
  after a capture's write commits, after a write that failed, after a
  delete, after a clear, and after a branch delete commits, which
  removes its captures through a table list and no probe function
  (`lib/actions/stories/delete-branch.ts`). The writer raises it after
  its batch and outside its `try`, with a catch around each listener, as
  `logRewritten` has (`lib/actions/delta/post-commit-hook.ts:21-31`): a
  listener that threw inside would turn a saved capture into a failed
  write. Every screen that shows captures refetches on it: the list, the
  badge, and Story Settings' stats, which sit outside the hub and never
  see its focus tick. The opened capture isn't among them. In the hub
  the list and the badge rest while the hub is covered and catch up on
  the focus tick, as the delta log's reads do; Story Settings' reader
  keeps listening while covered, since nothing bumps a tick when it
  shows again. So resting is an option of the shared hook that the hub's
  two readers take. The function that raises the signal is on
  `lib/probe`'s barrel, for the branch delete. The
  count of failed writes in a row is kept in `lib/probe`, per story, and
  dropped when the story is deleted. Later slices subscribe to this
  signal and add no second one.
- **Fixtures.** 7b.7 builds list-row fixtures and 7b.8 payload fixtures
  that load in a browser; the simulator's own
  (`lib/probe/__tests__/sim-fixtures.ts`) need a database. 7b.10 reuses
  7b.8's. Each reads `CAPTURE_VERSION` (C5).
- **Settled by order, 7b.8 before 7b.10.** The table takes its columns
  as data and one row shape for a captured row with an optional
  simulated one; a 7b.8 test feeds it the rows of an empty
  `simulateCapture` edit, so the shape is proven before 7b.10 rests on
  it. The section strip and its Select take a mark per section,
  approximate or refused, with its words, which 7b.10 supplies.
  `CaptureSections` gains one optional prop in 7b.10, for the
  simulation's outcome, the values it ran under, the marks, and the
  values panel as a node; without it every section draws as 7b.8
  shipped it, and the three pinned props stay as they are. Canon draws
  the panel beside the table and under the tabs, which is inside the
  sections' box, so 7b.10 also edits that component's layout to give
  the node its column on desktop and tablet. On phone the panel is a
  Sheet 7b.10 opens from the header, and the node isn't passed.

## Definition of done

The first thirteen are the six slices planned at promotion. The rest,
from "The probe turns on from the interface", are the probe's four.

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

- **The probe turns on from the interface.** With the switch saved in
  Story Settings · Memory, a turn's card appears in the hub's first tab
  with no refresh, and it opens and deletes. Story Settings' stats count
  the same capture, and then its deletion. (7b.7: one E2E for all of
  it, the first to set the switch through the interface; stories for
  every card and empty state.)
- **A card opens to its sections.** An opened capture shows its header
  and, under it, `Selected` with the rows that were seated. (Whichever
  of 7b.7 and 7b.8 lands second: E2E.)
- **The score table holds at scale.** At 1,250 rows by 16 columns the
  name column stays in place, only the table scrolls sideways, and the
  rows are virtualized, on web and on Android. (7b.8: a story at that
  size, and a check on the slot emulator.)
- **A capture's format is final after 7b.8.** The unpack no longer goes
  through the polyfilled decoder; the vectors' encoding is decided by the
  Hermes check and, if it changed, the identity tests pass on it.
  (7b.8: the bench and `lib/probe`'s tests.)
- **The reader reaches a turn's capture.** The probe action on a turn
  from before a fork opens the parent branch's capture and moves the
  hub's selection there; with none it shows `No capture for this turn`.
  (7b.9: E2E on the seeded fork.)
- **`Deep` asks once.** Ticked and sent, the turn's card reads `deep`
  and the box is clear again. It is disabled whenever Send is held and
  absent on Android. (7b.9: E2E, and unit tests on the request.)
- **A capture exports.** `Export`, behind its confirm, saves the opened
  capture as a JSON file in canon's shape. (7b.9: E2E on desktop, as the
  `.avts` export's spec catches its download.)
- **App Settings leads to the switch.** The activation link names the
  open story, or the most recently opened, and lands on its Story
  Settings · Memory; with no story it doesn't show. (7b.9: stories for
  the three cases, a component test of the choice.)
- **Back means back.** With a capture open the mouse's Back returns to
  the list, and a story's screen no longer asks `Cancel & leave` while
  another of its screens stays on the stack. (7b.9: unit tests over
  stack fixtures for both, and an E2E step for the mouse on the probe's
  opened capture.)
- **Simulate compares and writes nothing.** Lowering a budget marks rows
  `DROPPED` and the diff line agrees; `Done` and Back show the captured
  values again; the story's rows are unchanged after. Every inexact
  result says so. (7b.10: E2E, and a story per notice.)
- **The settings line names what changed.** A capture taken under other
  budgets than the story's current ones says so on one line that opens
  to both values, and `Use current budgets` fills them in. (7b.10: unit
  tests on the comparison, stories for a story whose settings are
  missing or corrupt.)
- **The dev route is gone.** (7b.9.)
- **Pending, in the manual pass after Milestone 7c closes:** the cost of
  writing and of opening a deep capture on a physical Android device,
  as one procedure. `Deep` stays hidden on Android until it has run.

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
  Read them all at slice planning. The second planning pass
  (2026-12-27) audited its own contracts, with two rechecks, and nothing
  rechecked what the second of those and the four slice writers then
  changed: in C9, the entry number as the capture's own and never
  missing, `Delete` and a read with no row both closing to the list, a
  late `missing` kept out by a lookup that writes only for a held
  arrival, `missing` as a pushed state, the box of bounded height at
  the mount, the sections' fourth prop, the tag's refetch on
  `run_complete`, and the names 7b.7's doc gave the contract; in C5,
  the threshold for the encoding; R12's invalid line as primary text,
  and its rule for a tinted row's surface; and R18. Nor did anything
  recheck what the final audit's fixes added: `withListShown`, the
  route consuming an arrival held while the selection resolves, a
  failed lookup clearing `open`, an arrival clearing it as it starts,
  R18's narrower condition and its second look when the capture lands. Read these at each of the four
  slices' planning.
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
- **Rulings made at the second planning pass (2026-12-27).** The
  developer approved the four-slice cut and ruled on what canon left
  open. Each ruling that changes canon rides its slice's PR.
  - **R6, the mouse's Back** (7b.9). It goes through the focused screen's
    master-detail step, as Android's does, so it equals the header arrow
    on the seven routes that register one. Until 7b.9 merges it still
    leaves the hub from an open capture. Canon: `diagnostics.md` and
    `memory-probe.md` already say Back steps a detail back; the triage
    entry closes.
  - **R7, the leave guard** (7b.9). A pop leaves a story only when no
    screen of that story stays on the stack beneath the one being
    popped, where it was judged by the one screen beneath
    (`hooks/use-story-leave-guard.ts`). `storyOnStack`
    (`hooks/story-stack.ts`) tests the whole stack, the popped route
    included, and takes a branch the guard doesn't always have, so it is
    the rule's model and not its call. The probe tab's link to
    Story Settings made the false prompt reachable by ordinary taps. The
    triage entry closes.
  - **R8, an open capture** (7b.7, C9). It closes when the selected
    story or branch changes. The hub is no story's page: opening another
    story keeps it on the stack (`hooks/use-open-route-story.ts:61-66`),
    its strip picks any story, and its state outlives its screen. Canon:
    `memory-probe.md` (Surfaces), `diagnostics.md` (Story selector).
  - **R9, the score tables list every row** (7b.8), cut and
    below-threshold rows last, as `memory-probe.md`'s prose says. Its
    drawing and the wireframe summed them into two lines and are
    corrected.
  - **R10, Q2's "built from" line is dropped** (7b.8). The capture holds
    a query's slot, no field records which parts fed the digest, and its
    text already names them (`lib/retrieval/queries.ts:52-64`). No field
    is added. Canon: `memory-probe.md` (Queries tab), and `probe.md`,
    whose "source pointer" becomes the slot.
  - **R11, the vectors' encoding** (7b.8, C5). Base64 of the `Float32`
    bytes, behind a first-task check on Hermes. Canon: `probe.md`
    (Deep mode, Capture cost, Capture format).
  - **R12, the tints are the existing fills** (7b.8, 7b.10). Seated is
    the success fill at the repo's 12% tint, dropped the danger fill, a
    change and the redundancy warning the warning fill, and the invalid
    line primary text on the danger tint with a mark in the danger
    colour (amended when the slice docs were written: danger text on
    that tint reads 4.10 to 1 in the default light theme, under
    `color.md`'s 4.5). A tinted row sits on the base or the raised
    surface: over the sunken one, primary text on the danger tint falls
    to 4.32 in one theme. `--diff-add`, `--diff-rem`,
    `--diff-mod` and `--danger-bg` exist in no theme and leave canon. A
    tinted row uses primary text, each slice checks its tinted text in
    every theme, and the fixed name cell paints the surface under its
    tint, or scrolled cells show through.
  - **R13, `Deep`** (7b.9, C5). Disabled whenever Send is held (reworded
    at the contract audit: "while a run is live on its branch" left gaps
    after Send); hidden on native by platform, behind one constant; both
    Android costs measured as one procedure in the manual pass after
    Milestone 7c closes. Canon: `memory-probe.md` (From reader-composer),
    where "phones" becomes Android, and `probe.md` (Deep mode).
  - **R14, the activation link** (7b.9). It names its story and points
    to the open story when there is one, else the most recently opened;
    with neither, the copy stands alone. No story picker. Canon:
    `app-settings.md` (Memory probe — per-story activation).
  - **R15, the keyword scan text** (7b.8). A collapsed block at the end
    of the Queries tab, marked as never embedded, with the copy button.
    Canon: `memory-probe.md` (Queries tab).
  - **R16, a capture whose row is gone** (7b.7, C9; ruled at the
    contract audit). An evicted capture stays readable while it stays on
    screen. Read again with no row, after a hub tab switch, a clear or a
    reopened hub, the tab returns to the list. Canon: `memory-probe.md`
    (A capture deleted while it is open).
  - **R17, a failed capture offers no embedder fix** (7b.8; ruled at the
    contract audit). Canon's "no embedder remediation shows for
    `unexpected`" implied one for `init` and `call` and described none.
    There is none in v1. Canon: `memory-probe.md` (Failed retrieval
    capture), `probe.md` (Failed captures).
  - **R18, a capture not written yet** (7b.9; ruled when the slice docs
    were written). On a turn's first take, the probe action pressed
    before retrieval ends finds no capture, and canon's reasons for
    `No capture for this turn` are untrue. For a user action that no
    reply answers yet, while a run is live on its branch, the state reads
    "This turn's capture isn't written yet", with the same button, and it
    opens the capture once it is written. Narrowed at the final audit
    from "while a run is live on the branch": a run writes one capture,
    for the newest turn, so an older turn with none would have said so
    during any later run. Canon: `memory-probe.md` (From
    reader-composer).
  - **Also decided at that audit:** `Export` is 7b.9's, not 7b.7's, for
    size; the deep request stays in `lib/probe` (C5); and Milestone 7c's
    docs gain their half of the shared-file pairs (C7).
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
  The probe's four: 7b.7, the standing-reply read at the cap and its
  query plan (C9), settled: a desktop bench on an in-memory database, with
  no IPC hop, puts the six branches' medians at 4.77 ms summed, and no plan
  scans or sorts, so no index; 7b.8, base64 on Hermes (C5), settled: the
  vectors are base64 and the replay decodes them, and whether a fixed name
  column stays in step with a virtualized list on Android, settled: in all
  but two rare cases, which the developer accepted; 7b.10, the cost of one edit on a deep
  capture, settled: about 87 ms at 768 dimensions on the desktop, so every
  capture answers after a 250 ms pause.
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
  The probe's four, by their writers' counts: 7b.7 about 24 tasks, 7b.8
  about 24, 7b.9 about 23, 7b.10 about 23. The layout estimated 22, 21,
  18 and 21, and the contract audit counted 25, 23, 20 and 22 at a finer
  grain, after which `Export` moved from 7b.7 to 7b.9. Three proposers priced the two slices this doc first named at
  27 to 40 tasks each. The splits each would make if its plan lands well
  past that: Story Settings' stats, buttons and failed-write line out of
  7b.7 into 7b.9, the switch staying; the table, type sections and row
  Sheet apart from `Queries`, `Selected` and the notice in 7b.8; the
  reader's side apart from the navigation fixes, the activation link
  and export in 7b.9; the settings line out of 7b.10.
