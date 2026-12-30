# Diagnostics Hub

Power-user / dev surface for inspecting what the AI pipeline did.
Tabbed page hosting the family of observability surfaces designed
around the contracts in
[`docs/observability.md`](../../../observability.md).

Gated by the effective diagnostics master gate
(`app_settings.diagnostics.enabled`, or forced on in `__DEV__` builds;
see [`observability.md → Store ownership and gate wiring`](../../../observability.md#store-ownership-and-gate-wiring)).
When the effective gate is off, the hub entry is absent from the
[Actions menu](../../principles.md#top-bar-design-rule) — the
toggle itself is the discovery point.

Surface inventory plus per-tab detail for Tabs 2, 3, 4, and 5. The
doc names the structural pieces (top-bar, tab strip, story-anchor
selector, cross-tab nav, empty states, mobile expression) plus the
full body spec for each of those tabs. Tab 1 (Memory probe) has a doc of
its own, [`memory-probe.md`](../memory-probe/memory-probe.md).

## Top-bar

App-level chrome `[←] [Diagnostics] [⚲]`. No status pill, no
chapter chip, no story chrome — even when a tab body pivots into
per-story content. Tab body owns its own story context.

Hub entry point lives in the **Actions (⚲) menu** as
`Open Diagnostics Hub`, visible only when the effective master gate is
on (`app_settings.diagnostics.enabled` or `__DEV__`). The entry pops
back to a hub already on the open story's stack (with no story open,
to any), and otherwise opens a new one over the current screen, so it
never asks to leave the story
([Stack-aware Return](../../principles.md#stack-aware-return)). The
hub's own menu omits it. Links that lead to one tab open the hub the same
way: the memory probe's, from a reader entry and from Story Settings
([Entry points](../memory-probe/memory-probe.md#entry-points)).

## Story selector

Three of the five tabs are story-anchored. The hub renders a
**story selector strip** below the tab strip, on those three tabs only,
at every tier:

```
Story  [The Tower of Aria ▾]   Branch  [main ▾]
```

Single source of truth for "which story are we inspecting"; the
three story-anchored tabs subscribe to it. With no story to pick, its
Story picker is disabled and reads "No stories yet", and so does the
tab's body, in place of "Pick a story". App-global tabs
ignore the selector and don't show it. It sits under the tabs, not above
them, so a switch between a story-anchored tab and an app-global one
never moves the tab strip.

Opened from an in-story screen, the hub selects that screen's story
and branch: the reader, World, Plot and Chapter Timeline hand it
their branch, and Story Settings its story, for which the hub selects
the current branch, or keeps the branch it already holds for that
story. A reader entry's probe action selects the branch its capture was
taken on, which a fork can make another one
([Cross-tab nav substrate](#cross-tab-nav-substrate)).
Opened from out-of-story chrome (App Settings, Story List),
the selector keeps the pick it already holds, and prompts only when
it holds none: the story-anchored tabs show an inline "Pick a story"
empty state until a story is picked. The pick is hub view state, kept
while master is on like the tabs' filters
([Cross-tab nav substrate](#cross-tab-nav-substrate)). A held pick is
re-read whenever the hub opens or comes back into view, unless a story
or branch handed to it was just applied: a branch forked since shows, a
deleted story falls back to "Pick a story", and a deleted branch to
the story's current branch. A hub opened with master off selects and
re-reads nothing until master is turned on.

While another story is being read, a story-anchored tab shows
`Loading the story…` in place of its body. A read that fails, or finds
no such story or branch, goes back to the earlier pick, or to "Pick a
story" when there was none. The pick that a `story` or `branch` param
falls back to is then re-read, as on opening.

The picker lists the stories that have a current branch. A switch
applies at once, with no confirmation, since nothing in the hub is
unsaved; each story-anchored tab decides what of its own state
survives one. The Memory probe closes its open capture, on a switch of
branch too, and keeps its filter and sort
([Surfaces](../memory-probe/memory-probe.md#surfaces)). On phone the
strip is a single row, the story's name with a tap-to-switch picker
([Mobile expression](#mobile-expression)).

## Tab strip

Five tabs, in order:

| #   | Tab                | Anchor                | Source                       | Spec                                                 |
| --- | ------------------ | --------------------- | ---------------------------- | ---------------------------------------------------- |
| 1   | Memory probe       | Story                 | `probe_captures` (persisted) | [`memory-probe.md`](../memory-probe/memory-probe.md) |
| 2   | Per-turn inspector | Story + turn          | `turnCaptures` (in-memory)   | [Tab 2](#tab-2--per-turn-inspector)                  |
| 3   | Call log           | App-global            | `httpCalls` (in-memory)      | [Tab 3](#tab-3--call-log)                            |
| 4   | Logs               | App-global            | `logEntries` (in-memory)     | [Tab 4](#tab-4--logs)                                |
| 5   | Delta log          | Story (branch-scoped) | `deltas` (persisted)         | [Tab 5](#tab-5--delta-log)                           |

Tab strip renders via the
[Tabs primitive](../../patterns/tabs.md), a dropdown Select on tablet
and phone ([Mobile expression](#mobile-expression)); optional per-tab
count badges render to the right of each label. A badge is the hub's
own toned pill, not the primitive's `count`, which has no tone
([tabs.md → Counts](../../patterns/tabs.md#counts)); a warning or
danger pill leads with a glyph (`AlertTriangle`, `AlertCircle`), and its
accessible label puts the severity in words (`42, errors present`), so
severity is never colour alone, seen or spoken. Per-tab rules:

- Tab 1 (Memory probe): the selected branch's captures, neutral color.
  A failed capture doesn't tone it: captures persist, so an old failure
  would keep it red for good.
- Tab 2 (Per-turn inspector): the picked branch's turns (render-time
  filter by `branchId`), max-severity color over the outcome ladder
  (`failed` → danger, else `aborted` → warn, else neutral).
- Tab 3 (Call log): unfiltered buffer count, max severity color
  (any failed call or 5xx → danger, 4xx → warn, else neutral).
- Tab 4 (Logs): unfiltered buffer count, max severity color
  (error → danger, warn → warn, debug-only → neutral).
- Tab 5 (Delta log): scope-respecting count (branch-toggle aware),
  neutral color (no severity dimension on `deltas`).

### Tab 1 — Memory probe

Specified in [`memory-probe.md`](../memory-probe/memory-probe.md): the
capture list, and one capture opened to inspect or simulate. Anchored to
the story selector, branch included. An open capture is the tab's pushed
detail at every tier. The inspector's runs, the Call log and Logs read the
current session; this tab, like the Delta log, reads the database.

### Tab 2 — Per-turn inspector

Story + turn-anchored. Sources the `turnCaptures` slice, grouped into
turns by `anchorEntryId` (see
[`observability.md → turnCaptureSink`](../../../observability.md#turncapturesink)).
Two-pane shape: a **turn tree** of recent turns on the left, a detail
pane on the right. The list pane follows the
[story selector](#story-selector)'s branch: it lists the turns captured
on the picked branch alone, a render-time filter against the global
`turnCaptures` buffer, so the buffer survives a switch. After a fork two
branches can each hold an `entry #47` that reads alike, so the turns of
several branches never share the list. An arrival moves the pick to its
run's branch ([Cross-tab nav substrate](#cross-tab-nav-substrate)).

The capture is per **run**; a user turn spans several runs (the
per-turn run, an optionally-chained chapter-close, the turn-counted
periodic classifier). The list groups them into one turn; the detail
pane renders one run or the whole turn depending on selection.

#### Two-pane shape (Per-turn inspector)

```
┌─ Outcome [completed][aborted][failed] ──┬─ entry #47 · 23 Dec 14:02:18 · 3 runs ───┐
│ ▾ entry #47 · 14:02:18          3 runs  │                                          │
│    [●] per-turn      8.40s → entry #47  │  Timeline                                │
│    [●] classifier    1.20s #44–47       │  [gantt bars — all runs on one axis]     │
│    [●] chapter close 412s  ch. 3        │                                          │
│ ▸ entry #46 · 14:01:34   ● ●    2 runs  │  Calls (5)                               │
│ ▸ entry #45 · 13:58:02   ○      1 run   │  ▾ 14:02:18  POST api…  200  0.34s    ↗  │
│                                         │                                          │
│                                         │  Logs (6)                                │
│                                         │  ▾ 14:02:18  WARN  retrieval.…       ↗   │
│                                         │                                          │
│                                         │  Deltas (12)                             │
│                                         │  [●update] Entity · Kael · state         │
│                                         │  a3f81c  entry #47 →                 ↗   │
└─────────────────────────────────────────┴──────────────────────────────────────────┘
```

List pane width ~320–360px on desktop/tablet; detail fills the
remainder. Phone collapses list-first; see
[Phone tier (Per-turn inspector)](#phone-tier-per-turn-inspector).

#### Turn tree — list pane (Per-turn inspector)

One row per **turn** (grouped on `(branchId, anchorEntryId)`),
expandable to its **run children**. Default **collapsed**.

- **Turn parent row** — identity only: `entry #<index> · HH:MM:SS`
  plus a run-count. **No outcome dot or in-flight state of its own**
  — those belong to the runs. The header, open or collapsed, carries
  every run's severity dot in run order, those the chips hide included
  (a compact preview), so an out-of-place failure is spotted on a scan;
  expand to see which run. Where the label has no room it is cut at its
  start on native (`…#47`), since the number is what names the turn.
  A run with no `anchorEntryId` renders as a singleton turn keyed on its
  `actionId`. A per-turn run has none until its reply lands, so every
  turn opens as one: it reads `no entry yet` while the run is in flight,
  and `no entry` once the run has ended without a reply. When the reply
  lands the run joins its turn, and a selection or an expansion made on
  the singleton goes with it. Entry labels (the parent's, a run's
  `→ entry #<index>` and the context header's) resolve from the database
  on the capture's branch, as the Delta log's names do
  ([Row identity and branch attribution](#row-identity-and-branch-attribution-all-branches-scope)).
  Until a read holds the entry, its label is a muted placeholder,
  `entry …`. It reads `entry (removed)`, the turn still grouping on
  `(branchId, anchorEntryId)`, only when a read issued after the entry
  is known to have existed lacks it: the entry was reversed or deleted.
  A per-turn run's entry is known to exist by the run's end, and any
  other run's by its start. An earlier read can predate a reply that has
  just landed, so what it lacks proves nothing.
  A turn whose per-turn capture is absent (a pass
  anchored to the opening, or a turn whose per-turn capture
  evicted) is a **memory-only turn** — a normal parent with only the
  runs that followed it.
- **Run child row** — five fields: outcome dot, kind, duration,
  one-line summary, and (right edge) the run's short `actionId`.
  - **Outcome dot** — 8px circle, **per run**: `completed` →
    success-tint, `aborted` → warn-tint, `failed` → danger-tint,
    in-flight (`endedAt` undefined) → neutral pulsing dot (same 1.5s
    ease used by the Tab 3 status pulse).
  - **Kind** — `per-turn` / `classifier` / `chapter close` /
    `summary regen` / `suggestions` / `translation retry`, from the
    capture's `kind`.
  - **Duration** — `8.40s`, or `——` for in-flight.
  - **Summary** — for `failed` / `aborted`, the first line of the
    `outcomeReason`, truncated (muted italic); the detail pane shows all
    of it ([Detail-pane composition](#detail-pane-composition-per-turn-inspector)).
    A reason shows as stored: `user-cancel` also names a run that another
    action preempted or interrupted. For `completed` or
    in-flight runs, formatted in the UI from `targetEntryId` /
    [`TurnCaptureSummary`](../../../observability.md#turncapturesink):
    `→ entry #<index>` for `per-turn` (`—` while in-flight before the
    reply lands) and `suggestion-refresh`; `#<from>–<to>` (or `#<from>`
    for a single-entry window) for `periodic-classifier`; `ch. <seq>`
    (or `ch. <seq> · re-run` when `rerun: true`, and `closing…` while
    in-flight before Phase 2 assigns `sequenceNumber`, the model call
    that draws its boundary included) for
    `chapter-close`; `ch. <seq>` for `chapter-summary-regen`; target
    label resolved from `targetTable` / `targetId` (e.g. `entry #47`,
    `ch. 3`, or row name; wired when M8 lands) for `translation-retry`.

Turns order reverse-chrono by their earliest resident run's `startedAt`:
the per-turn run's while the buffer holds it, since every other run of a
turn starts after it. Children order by `startedAt` within the turn
(per-turn first, then its chained / triggered runs).

On desktop and tablet, header tap → expand and select the turn
(turn-scope detail); the header's chevron is a control of its own, and
toggles the expansion alone. Child tap → select that run (run-scope
detail). On phone the header has an open action in place of the select
([Phone tier](#phone-tier-per-turn-inspector)). The selected row gets a
tint background and an accent bar on its left edge. World's and Plot's
rows carry theirs on the right, since scene presence owns their left
([entity.md](../../patterns/entity.md#entity-row-indicators--four-orthogonal-channels)).

#### List-pane filter (Per-turn inspector)

Single chip cluster above the tree. Three
[Chip primitives](../../patterns/chips.md) — `completed` / `aborted` /
`failed` — severity-color-coded. All three default-selected; the chips
filter **child runs**, and a turn with zero visible children hides.

**In-flight runs ignore the outcome filter** — no bucket to match
against; they remain visible regardless and join the appropriate
bucket on resolve (live-state predicate, same rule as Tab 3's State
filter).

**No min-selection enforcement.** Zero selected → the
`filters-hide-all` empty state fires.

Free-text search on `actionId` / `outcomeReason` and time-range
presets stay parked-until-signal — the ~100-capture buffer with
reverse-chrono ordering serves the realistic "show me the failed
turns" workflow via the outcome chips alone.

#### Selection mechanic (Per-turn inspector)

Two selectable levels, setting the detail-pane scope:

- **Turn parent** → **turn-scope** detail: every section aggregates
  across the turn's runs (Timeline shows all runs' bars on one axis;
  Calls / Logs / Deltas union across the turn's `actionId`s, plus —
  for Deltas — the user-edit deltas attributed to the turn).
- **Run child** → **run-scope** detail: every section scoped to that
  run's `actionId`.

A selection stays on its own branch. While another one is picked the
detail pane shows the no-selection state and, unless the selection ages
out meanwhile, no aged-out note goes up and picking the branch again
brings the selection back.

Selection persists across hub close/reopen while master is on;
**wipes on master toggle off** alongside the `turnCaptures` buffer.
**Aged out mid-session** — when the selected capture evicts (oldest
finalized capture evicts when a new one pushes over cap), selection
clears on next render and the detail pane falls back to the
no-selection empty state with a transient `Selected turn aged out.`
note that clears on the next interaction: a press in the tab, a pick of
another branch or story, or leaving the tab. When a turn's last capture
evicts, the turn leaves the tree.

#### Detail-pane composition (Per-turn inspector)

At run-scope a `failed` or `aborted` run's `outcomeReason` comes first,
whole, in a block above the Timeline: an error's detail can span several
lines, and the run row has room for one. Then **four flat sections**,
fixed order, **identical shape at turn-scope and run-scope** — only the
data scope differs:

1. **Timeline** — gantt.
2. **Calls** — cross-cut HTTP / LLM calls.
3. **Logs** — cross-cut log entries.
4. **Deltas** — cross-cut persisted writes.

Sections render as plain heading rows in section-uppercase tone; the
only rows in the pane that expand are those of Calls / Logs (one open
at a time in each section). A Deltas row opens the
[Raw JSON viewer](../../patterns/data.md#raw-json-viewer--shared-modal-pattern),
as Tab 5's does. Section-level collapse is omitted — the gantt is
bounded, and the pane is one virtualized list per
[`patterns/lists.md`](../../patterns/lists.md): the reason, the gantt,
each section's heading and each row are its items. A list per section
would nest a list in a scrolling pane, which doesn't scroll on native. A
new selection starts at the pane's top.

A previous pass carried a dedicated **Classifier raw output** section;
it is removed. A periodic classifier's structured output is its LLM
call's response body, and a per-turn run's piggyback output is part of
the narrative call's body — both already appear in **Calls**, the
general "all LLM calls" view, except on mobile, where the narrative
call streams and its body isn't captured
([Row expansion](#row-expansion--tablet-call-log)). `httpCallSink` retains up to 500 rows
with tiered eviction (preferring unattributed/non-resident calls first,
and stripping oldest bodies past the memory ceiling while keeping row
metadata intact), so recent runs' outputs stay inspectable in Calls.

#### Detail-pane context header (Per-turn inspector)

A thin header strip shows the selection's identity always:

```
entry #47 · 23 Dec 14:02:18 · 3 runs                               (turn-scope)
chapter close · 92b07e · failed · ch. 3 · 23 Dec 14:01:34 · 2.10s  (run-scope)
```

The time carries its date, which the tree's rows leave out.
Turn-scope: anchor entry, time, run-count. Run-scope: kind, `actionId`
(monospace), outcome badge (severity-coded
[Tag](../../patterns/chips.md#tag--pill-labeled-content)), formatted
run summary when present (e.g., `ch. 3`, `ch. 3 · re-run`, `#44–47` —
so failed/aborted runs still name what they targeted), and
`startedAt · duration`. The strip is **load-bearing when the selected
child is hidden by the outcome chip filter** — without it the detail
pane would lack a list anchor. Hidden on `hub-no-selection`,
`hub-aged-out` and `hub-edit-unplaced`, where the pane shows no turn or
run.

#### Phase timeline gantt (Per-turn inspector)

Gantt-style horizontal bars positioned by `phaseEvents`:

```
           0.00s          1.05s         2.10s
pre        ▓░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░   0.09s
retrieval  ░▓▓▓▓░░░░░░░░░░░░░░░░░░░░░░░░░░░░░   0.46s
narrative  ░░░░░▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░░░   0.80s
```

- **One bar per phase enter/exit pair.** Retried phases render as
  multiple bars on the same row.
- **At run-scope**, the axis fits the run (`endedAt − startedAt`). **At
  turn-scope**, the axis spans the turn's runs end to end and bars are
  grouped by run (a thin run label per group), so the whole turn's
  pipeline activity reads on one axis. Within a turn its per-turn run,
  its pass and a close chain run one after another; a suggestion refresh
  can run beside a pass or a close. Each run has rows of its own, so no
  bar covers another's. A run started by hand long after the reply
  stretches the axis over the wait between, and the turn's other bars
  shrink to their least width: the durations and run-scope stay
  readable.
- **In-flight** = open-ended bar with a pulsing leading edge; axis
  spans `[startedAt, now]` recomputed ~200ms (coarse tick).
- **Failed phase** styled danger: in a `failed` run, the last bar of the
  last phase entered, its exit recorded or not. A run that fails after
  its last phase colours that bar too, and its reason names the cause.
  **Aborted-mid-phase** renders the unmatched enter truncated at the
  run's `endedAt`.
- **Per-bar duration label** on the right; bars below 4px clamp to 4px
  (the label is the source of truth). A screen reader hears each bar's
  phase, duration and state from the bar, and the texts beside it are
  hidden from it.

**Empty `phaseEvents`** (orchestrator threw before any phase enter, or a
run in flight has entered none yet): `No phase events recorded.`

#### Cross-cut Calls / Logs sections (Per-turn inspector)

Embedded HTTP-call + log-entry rows filtered by `actionId` — the
selected run's at run-scope, the union of the turn's runs' at
turn-scope. Row shapes reuse Tabs 3 + 4 verbatim with two
modifications:

- **No `actionId` chip column at run-scope** (every row shares the
  run's id). **At turn-scope**, where rows span several runs, the chip
  slot shows each row's run `actionId` so the originating run stays
  legible.
- **`↗` icon-action** at the row's right edge → navigate to the source
  tab focused on this row (`actionId=X, focusEntryId=Y_callId|Y_logId`,
  existing cross-tab nav substrate). In the two-line form below, it is a
  button in the Sheet's header instead, `Call log` or `Logs`: a longer
  label pushes the time out of the Sheet's title.

**In a narrow pane both rows take their two-line form.** Beside the tree
a tablet's pane can be under about 580 px, where the columns have no room
(a log row's kind gets none at 360 px). The rows then draw as
[on phone](#row-shape--phone-call-log), the body in a Sheet, which is a
drawer on tablet. The two panes stay.

One row open at a time per section (independent scopes); in the two-line
form, one Sheet at a time over the whole pane, kept nowhere. On native
no row joins or leaves the pane while a Sheet is open: rows landing above
would push the open one out of the list's window and take its Sheet with
it. What landed shows once the Sheet closes.
Section headers carry counts (`Calls (5)` / `Logs (6)`). No local
filter chrome — turn-scoped volume is small; the `↗` routes to the
source tab for filtering. Empty sections render muted lines
(`No HTTP calls captured for this turn.` /
`No log entries captured for this turn.`). Rows list newest first, as in
their source tabs; live append during in-flight runs inserts at the top,
scroll-anchored not yanked, per the project virtualization stack
(`@tanstack/react-virtual` on web, `FlatList` on native) per
[`patterns/lists.md`](../../patterns/lists.md).

#### Deltas (Per-turn inspector)

The persisted writes emitted during the turn. Reuses
[`DeltaLogRow`](../../patterns/delta-log-row.md) verbatim (the
table-prefixed unscoped variant, same as Tab 5).

- **Run-scope** → the selected run's deltas (by `action_id`).
- **Turn-scope** → the union of the turn's runs' deltas **plus the
  `user_edit` deltas inside the turn's span** in the log ([the
  rule](#cross-tab-nav-per-turn-inspector)). A turn's own user action, a
  user edit written under its run's id until a regenerate replaces the
  run, shows once. After a regenerate the kept user action shows under
  both takes for as long as the old one's capture is resident: by its
  run's id under the old, by its place in the log under the new. A turn
  with no span, whose anchor was removed or
  which has none, shows its runs' deltas alone.

Each row shows its `source` (`user` / `periodic classifier` /
`chapter close` / …) in its meta line and its `entry #N` provenance in
its footer, so a classifier fact about an _earlier_ entry is
visible-but-labeled, not hidden — the attribution is by _when_ the
write happened (this turn), the target line shows _what_ it wrote.
Rows resolve their names on their own branch, as Tab 5's do
([Row identity and branch attribution](#row-identity-and-branch-attribution-all-branches-scope)).
A row's press opens the
[Raw JSON viewer](../../patterns/data.md#raw-json-viewer--shared-modal-pattern),
as in Tab 5. Its footer holds the actionId chip (at turn-scope only, as
in Calls / Logs), the entry ([Row tap behavior](#row-tap-behavior)), and
the `↗` → Tab 5 (Delta log) focused on that delta, which the viewer's
header carries too.
Section header carries a count (`Deltas (12)`). Empty:
`No deltas emitted during this turn.` The other sections don't wait for
it. Until a first read lands the section says `Loading…`; once one has
failed it says `The deltas couldn't be read.`, through the later reads
too, until one lands. A turn whose entries were never read says that
line too, since its edits' span comes from them; one that only a failed
later read lacks shows its runs' deltas without its edits, unmarked, as
any failed refresh is. The heading has no
count while either line stands (`Deltas`). A refresh that fails keeps the
rows already read, unless what the turn covers has changed since (a run
joined or left it, or its span moved): then those rows go and the failed
line shows.

Unlike Calls / Logs, the Deltas section sources the **persisted** delta
log, so its data never ages out of a ring buffer — see the buffer-truth
note for the one residual partiality.

#### Buffer-truth indication on cross-cut sections (Per-turn inspector)

`turnCaptures` (~100 cap) and `httpCalls` / `logEntries` (their own
caps) evict independently. A live capture may outlive its cross-cut
data — the Calls / Logs section count then reflects "what's in the
buffer," not "what the run emitted."

**Detection**:

- **Calls:** `lastEvictedTurnCallAt !== null && earliestRunStartedAt <= lastEvictedTurnCallAt`,
  where `lastEvictedTurnCallAt` is tracked on `diagnosticsStore`
  whenever a turn-attributed `HttpCall` is whole-row evicted past the
  500-row cap (reset on `clearBuffers()`) and `earliestRunStartedAt` is
  `run.startedAt` (run-scope) or `min(runs.startedAt)` (turn-scope).
  The watermark is conservative, not exact: a run that lost a call
  shows the caveat (unless the system clock was set back since), but a whole-row eviction of a later run's
  call raises the watermark past any older run, one that made no calls
  included, which shows it too. Calls whose bodies were
  stripped on byte pressure remain in the list and carry an inline
  eviction note on expand (see
  [Row expansion — tablet+ (Call log)](#row-expansion--tablet-call-log)).
- **Logs:** the same test on `lastEvictedTurnLogAt`, the largest
  `emittedAt` among the entries the FIFO `logEntries` buffer has dropped
  that carried an `actionId`, tracked and reset as the calls' mark is.
  Losing an entry of no run moves nothing, since none ever shows here.
  The buffer's first entry can't stand in for the mark: `logEntries` is
  in arrival order, and an entry that arrived late sits there with an
  earlier time.

**Visual**: a muted italic line below the section header, the same for
both. It names no cause: a run that lost a row can still hold older ones.

```
Calls (3)
(some may have aged out)
```

Independent per section. **Deltas partiality is narrower**: the delta
data is persisted, so it never ages out; only the **grouping link** is
buffer-bound — if a grouped run's _capture_ evicted, its `actionId` is
unknown and its deltas can't be surfaced. Same muted caveat, different
cause (`some writes may not be shown — a run's capture aged out`). It
shows at turn-scope alone, when no resident run of the turn is its
`per-turn` run. That run starts first in its turn and ends before any
other of the turn's starts, so eviction, which takes the oldest
finished capture, takes it first. Two turns never show the line: the
opening's, which had no per-turn run, and one keyed on its own run. Like
the calls' mark it is conservative: a per-turn run made in an earlier
session or with diagnostics off raises it too, and those deltas are
missing indeed.

#### In-flight UX (Per-turn inspector)

The selected run (or, at turn-scope, any child) may be in-flight
(`endedAt` undefined):

- **Timeline** — open-ended bar with pulsing leading edge; axis spans
  `[startedAt, now]` re-fitted on render.
- **Calls / Logs / Deltas** — rows append live at their section's top,
  and the rows in view keep their place, however many land at once: on
  native, those that landed under an open Sheet come in as one update
  when it closes.
- **Child row** — neutral pulsing dot; the outcome dot fades in over
  ~200ms on resolve (uuid identity preserved). A turn whose per-turn run
  completed but whose classifier is still running shows a completed
  per-turn child and an in-flight classifier child — the turn parent
  has no aggregate state of its own to mislead.

The inspector is read-only in v1; force-cancel-turn stays
parked-until-signal (see
[`parked.md → Diagnostics Per-turn inspector — force-cancel-turn affordance`](../../../parked.md#diagnostics-per-turn-inspector--force-cancel-turn-affordance)).

#### Cross-tab nav (Per-turn inspector)

**Inbound** from a Tab 3 / 4 / 5 row's `actionId` chip → arrive with
`actionId=X`. Resolve `X` to its capture → its `anchorEntryId` →
**expand that turn and select the run child whose `actionId === X`**,
scroll into view. More precise than selecting the turn alone. A run
whose outcome is off in the
[outcome chips](#list-pane-filter-per-turn-inspector) gets it added,
never another taken off, as the [nudge rule](#nudge-rule) has it. On
phone the arrival pushes the run's detail, and the tree scrolls to the
run once Back shows it.

If `X` is not in the `turnCaptures` buffer (aged out), its branch's
story can't be read or is gone, or the picked branch has moved off the
run's while the arrival was held: the **aged-out arrival** empty state.
In the first case the anchor went with the capture, so the turn is
unresolvable. The chips of the Call log and Logs
lead there, and an
[open probe capture's](../memory-probe/memory-probe.md#header-strip). A
Delta log chip whose run has aged out sends no arrival
([Row tap behavior](#row-tap-behavior)):

```
Turn 92b07e aged out — its in-memory diagnostic capture is no
longer in the buffer.

Cross-cut HTTP calls, log entries, and deltas for this actionId may
still exist. Open the source tab to inspect them.

[Open Call log]   [Open Logs]   [Open Delta log]
```

In the other cases the buffer may still hold the run's capture. While it
does the run hasn't aged out, and the title says instead `Turn 92b07e
can't be shown here: its branch couldn't be opened.` The rest of the
state is the same.

The state takes the detail pane, with the tree beside it still in use
and its selected row still marked; on phone it is pushed as a detail is,
and with no story picked it fills the tab. It stands until the next
press in the tab, a phone's Back included, or until the tab or the hub is
left.

A **user-edit delta** in Tab 5 with no run capture has no run to land
on. Its `actionId` chip targets the **turn whose span in the log holds
it**, selected at turn-scope, where the edit appears in the Deltas
section. Where the chips would hide every run of that turn, its runs'
outcomes are added to them.

- **An entry's place in the log** is the `log_position` of the delta that
  created it, on the delta's own branch. The opening is written with no
  delta and comes before every other; `system` entries don't count.
- **A turn's span** starts at the create of its first entry, the first
  one created after the previous `ai_reply`, and ends one position before
  the next entry created after its own `ai_reply`, whether or not that
  next turn's reply has landed. In practice a turn is its user action and
  its reply. The last turn's span runs to the head of the log, and the
  opening's from position 0 to the first create.
- **An edit made between a pending user action and its reply** belongs to
  no turn yet. While a regenerate is in flight the old reply is gone, so
  that holds from the kept user action's create on, as it does once the
  last reply alone has been deleted, until the next one lands. Such an
  edit has no turn to show (below).
- **A reversal** leaves gaps and keeps the order. An entry it removed
  has no span, and what its span held falls to the turn before it,
  unless a user action stands there without its reply.
- **Shared action ids say nothing here.** A regenerate keeps the user
  action's create under the old take's id, and it still sits in the new
  reply's span.

The arrival reads the delta and the branch's entries first; the tab keeps
showing what it showed until both have landed. An edit with **no turn to
show** (no span holds it, no capture of that turn is resident, its row is
gone, a read failed, or the picked branch has moved off the edit's) gets a
state of its own, which goes as the aged-out one does:

```
This edit's turn has no capture in the buffer

[Open Delta log]
```

The button lands on that delta, and is left out when there is no row to
open: it is gone, its read failed, or the branch's story can't be read.
The state stands where the aged-out one does: in the detail pane, pushed
on phone, and filling the tab with no story picked.

**Outbound** from a cross-cut row's `↗` → Calls row → Tab 3 (`actionId=X, focusEntryId=Y`),
Logs row → Tab 4 (`actionId=X, focusEntryId=Y`), Deltas row → Tab 5
(`actionId=X, focusBranchId=B, focusDeltaId=Y`, where `B` is the delta's
`branchId`), per the [Cross-tab nav substrate](#cross-tab-nav-substrate).
The slot stays as it is, so picking the tab again finds the selected turn
or run, the expansion and the open rows. Back from the other tab leaves
the hub.

#### Count badge (Per-turn inspector)

**Turn** count of the picked branch: `turnCaptures` grouped by
`(branchId, anchorEntryId)`, filtered render-time by the story
selector's branch, so 0 on a branch with none. Hidden when no story is
selected. Color by max child severity across all turns: any `failed` →
danger, else any `aborted` → warn, else (all `completed` / in-flight
only) → neutral. Decoupled from the outcome chip filter (matches the
Tab 3 / Tab 4 ambient-signal rule).

#### Empty states (Per-turn inspector)

- **No story selected** — hub-level rule; the
  [story selector strip](#story-selector) shows the "Pick a story"
  empty state, or "No stories yet" with none to pick.
- **No turn on the picked branch**: "No turns captured on this branch
  yet — trigger a turn to start." The outcome chips stay above it, as
  they do above the next one.
- **Filters hide all** (outcome chips): "No runs match your filter ·
  `[Clear filter]`."
- **No selection (detail pane)**: "Select a turn or run from the list
  to inspect." With the transient `Selected turn aged out.` note below it
  when a selection was just evicted.
- **Aged-out arrival** (an arrival whose capture was evicted): per
  [Cross-tab nav](#cross-tab-nav-per-turn-inspector) above.
- **A user edit with no turn to show**: "This edit's turn has no capture
  in the buffer · `[Open Delta log]`", per the same section.

Inside detail-pane sections, empty cases are muted inline lines, not
full empty-states: `No phase events recorded.` /
`No HTTP calls captured for this turn.` /
`No log entries captured for this turn.` /
`No deltas emitted during this turn.`

#### Wizard carve-out (Per-turn inspector)

The wizard is not a pipeline (no `actionId`, no deltas, no phases — see
[`generation-pipeline.md → Wizard exemption`](../../../generation-pipeline.md#wizard-exemption)),
so its LLM calls never become turn captures and never appear here. They
surface only in **Tab 3 (Call log)** as app-global HTTP calls carrying
a `source` but no `actionId`. Turn-anchoring begins at the **opening
entry**: a post-creation pipeline run can anchor to it, but the
opening's own generation is invisible to this tab — the documented
answer to "where did the opening-generation call go?" is Tab 3,
unanchored.

#### State persistence (Per-turn inspector)

Selected turn / run ID + outcome chip filter + per-section row expand
state + per-turn expand/collapse state persist while master is on; all
wipe on master toggle off alongside the in-memory `turnCaptures`
buffer. A row open in a Sheet is the pane's own state and isn't kept, as
on Tabs 3 and 4.

#### Phone tier (Per-turn inspector)

The two-pane collapses to list-first push, with the tree's extra level
handled by progressive push:

- The tab strip falls back to a Select
  ([Mobile expression](#mobile-expression)).
- The turn tree fills the viewport; tapping a **turn header** toggles
  its runs inline, and selects nothing; tapping a **run child** pushes
  the detail view. The header's trailing open action pushes the
  turn-scope detail.
- Pushed top-bar: `[←] Diagnostics · entry #47` (turn-scope) or
  `· classifier 92b07e` (run-scope) — the sub-title carries the
  selection's identity. While a user edit's arrival is held, its reads
  still out included, the sub-title reads `· user edit`; one with no turn
  to show is pushed under it.
- Back steps detail → tree, then leaves the hub. The outcome chip row
  stays at the top of the tree view, the branch picker beside it, or
  below it where the row is too narrow.
- An arrival pushes what it opens, its aged-out state included
  ([Cross-tab nav](#cross-tab-nav-per-turn-inspector)); the sub-title
  then reads `turn <short id> aged out`, or `turn <short id> not shown`
  while the buffer still holds the run. A selection that ages out under
  the pushed detail leaves it pushed, with the note, and the sub-title
  reads `nothing selected`. A selection the picked branch doesn't hold is
  no detail to show: the push steps back to the tree. With no story
  picked, or one being read, only an arrival's state is pushed, so a
  story deleted under a detail leaves the tab picker and the story row
  up.
- Only the phone form pushes. A window that widens to two panes steps
  the detail back, and shows it beside the tree.
- Detail sub-sections: gantt scrolls horizontally when needed; Calls /
  Logs rows use the Tab 3 / 4 phone shapes (two-line row → Raw JSON
  viewer Sheet), the `↗` becoming a button in the Sheet's header. Deltas
  rows keep Tab 5's phone shape, footer and `↗` included.

#### Implementation notes (Per-turn inspector)

- **Grouping**: the list pane groups the global `turnCaptures` buffer
  by `(branchId, anchorEntryId)` with a memoized selector over the
  picked branch — the filter is the source of truth, no separate
  per-branch partition. Captures with no `anchorEntryId` are singleton
  turns keyed on `actionId`, and a key stored as one resolves to the
  turn that holds the run now.
- **Gantt rendering** is novel — no existing primitive. One code path on
  both platforms: absolute-positioned `View`s whose `left` and `width`
  are percentages of the axis, laid out again on each tick, since a
  re-fitted axis moves every bar. The pulse at an open bar's edge is the
  only animation: CSS on web, Reanimated on native. Turn-scope groups bars by run with a
  per-group label.
- **Tick rate for in-flight axis**: ~200ms via a single `setInterval`
  while a run in the selected scope is in flight and the hub is on
  screen; no per-bar timer. The gantt alone reads the clock, so a tick
  renders no row.
- **Open rows**: Calls and Logs each keep a row open, more than the
  shared row list's `expandedId` can say. On web the pane names its open
  rows in the list's `openKeys`: each stays mounted while scrolled away,
  and one that closes out of view is measured again. On native the pane
  holds its items still while a Sheet is open, and what landed joins in
  one update as it closes.
- **Deltas query**: sources the persisted delta log (Tab 5's query
  layer), filtered by the turn's run `actionId`s plus the `user_edit`
  rows inside its [span](#cross-tab-nav-per-turn-inspector); cheap, runs
  on selection and again on Tab 5's refresh. The spans come from the read
  behind the tree's entry labels: the branch's entries, each with its
  position and its create's `log_position`.
- **Cross-cut row identity**: uuid-keyed for Calls / Logs and composite
  `(branchId, delta.id)` for Deltas (same contract as Tab 3 / 4 / 5 row
  identity), so in-flight rows updating in place don't churn React keys.
- **Selection lifecycle**: the selected turn or run lives in the tab's
  slot in the hub store (`lib/stores/ui/diagnostics-hub.ts`), beside
  its outcome filter; the diagnostics store holds no view state.
  Cleared on master toggle off, and pruned with the expanded turns once
  the buffer holds none of their captures on any branch.

### Tab 3 — Call log

App-global. Sources `httpCalls` slice. Single-list view,
reverse-chronological by `startedAt`.

#### Row shape — desktop and tablet (Call log)

Seven-column grid: chevron, time, method, URL, status slot,
duration, actionId chip.

```
[▸] 14:02:18  POST  api.anthropic.com/v1/messages              [○]      ——        a3f81c
[▾] 14:02:17  POST  api.anthropic.com/v1/messages              [200]    1.84s     a3f81c
[▸] 14:02:16  POST  api.anthropic.com/v1/messages              [503]    12.3s     a3f81c
[▸] 14:01:58  POST  api.anthropic.com/v1/messages              [ERR]    8.42s     92b07e
```

Visual treatment:

- **Chevron** — left edge, 24px column. Rotates -90° collapsed →
  0° expanded per [`patterns/accordion.md → Chevron direction`](../../patterns/accordion.md#chevron-direction).
  Muted while the row is closed.
- **Time** — `ui-monospace`, formatted `HH:MM:SS`. `--fg-muted`,
  except on an [open row](#open-row-call-log-and-logs).
- **Method** — short label (`GET`, `POST`, `PUT`, etc.),
  monospace, ~50px column. `--fg-secondary`, except on an open row.
- **URL** — host + path. `ui-monospace`, truncates with ellipsis
  at column width. A key is redacted wherever it stands but the host,
  in a query parameter, as Google's catalog fetch and `Test` carry one,
  in userinfo or in the path
  ([`observability.md → Header redaction`](../../../observability.md#header-redaction)).
- **Status slot** — focal state-aware visual. See
  [Row state-aware visual](#row-state-aware-visual-tab-3) below.
- **Duration** — `1.84s` or `——` for in-flight. Right-aligned,
  `--fg-secondary` (`——` muted). On a row whose body wasn't captured
  (`bodyCaptured: false`) it is the time to headers, muted italic,
  named `time to headers` on hover and to a screen reader. An
  [open row](#open-row-call-log-and-logs) draws each of these in
  `--fg-primary`.
- **ActionId chip** — same treatment as Tab 4: labeled box with
  `--info` tone when present, dashed-border placeholder when
  empty.

A press anywhere from the chevron to the duration toggles the row's
expansion. The ActionId chip, and any trailing action a host adds
(the per-turn inspector's `↗`), sit beside that trigger in the same
row, never inside it, so no control nests in another.

#### Row state-aware visual (Tab 3)

The status slot adapts per `state`:

- **In-flight** — `[○]` pulsing dot, neutral tone. ~14-16px,
  1.5s ease-in-out opacity (0.4 → 1 → 0.4) + subtle scale
  (1 → 1.05 → 1). Replaces the chip slot during in-flight; same
  position, different visual. Duration column shows `——`.
- **Completed** — solid chip with specific status code (`200`,
  `404`, `503` — not the bucket label). Tone keyed to bucket:
  `2xx` success, `3xx` info, `4xx` warn, `5xx` danger; `1xx` is
  neutral and outlined.
- **Failed** — `[ERR]` chip, danger tone, whether or not the call
  holds a status. Most failed calls hold none (the request couldn't
  be built, or the fetch or its body read threw). A refused event
  stream whose body couldn't be read holds its status and headers:
  its slot still reads `[ERR]`, and its status puts it in that bucket
  for the Status filter.

**Transition**: in-flight → completed/failed = the chip fades in
over ~200ms in the status slot; the dot goes at once. Duration
populates simultaneously. Row position stable (reverse-chrono by
`startedAt`); identity is uuid-keyed per the
[Row identity stability](#row-identity-stability-call-log)
contract below. No list re-sort, no React-key churn.

##### Row identity stability (Call log)

Per-row state (expand, hover) is keyed on the call's uuid, not
on its rendering state. Filter predicates evaluate against the
live row's current state (not a snapshot), so a call that completes
can leave a filtered list, or join it: it goes once the State or
Status filter hides what it has become. On phone a row that leaves
takes its open Sheet with it.

#### Row expansion — tablet+ (Call log)

One row opens at a time. The expanded body's first line is the call's
start with its date, muted (`23 Dec 14:02:17`), since the row says the
clock alone. Under it the body renders
[`JSONBlock`](../../patterns/data.md#json-content-block--inline-use)s,
each with its own Copy, that adapt per state. A body holding a JSON
object or array shows as parsed, so a repeated key or an integer past
2^53 reads as `JSON.parse` gives it, in Copy too; any other body shows
as its text.

- **In-flight**: request section only (method, URL, headers with
  redaction, request body). Response section reads `Waiting for
response…` muted line.
- **Completed**: request section + `─── Response ───` divider +
  response section (status, response headers with redaction and, on
  desktop, without the ones the app itself sets, duration, response
  body).
- **Not captured (`bodyCaptured: false`)**: a streamed call on mobile
  ([`observability.md → Streaming`](../../../observability.md#streaming)).
  Renders as completed, the duration reading `0.42s (to headers)`, with
  a muted italic note in place of the response body:
  `(response body not captured: streamed responses aren't recorded on mobile)`.
- **Failed**: request section + `─── Error ───` divider + error
  section (error message, and the error kind, `errorName`, when the
  thrown value had one: `TypeError`, `AbortError`, `TimeoutError`),
  then the status and redacted response headers when the call holds
  them, and any response body it captured, by the body rules below.
- **Bodies evicted (`bodiesEvicted: true`)**: request/response metadata
  (method, URL, redacted headers, status, duration, error) renders
  normally. A slot that held nothing gets no eviction note and keeps its
  own reading: a `GET` or `HEAD` request carries no body, so its slot
  shows none; an empty or unread response shows none; and a row also
  marked `bodyCaptured: false` keeps the not-captured note in the
  response slot. Each slot whose body was held (`evictedBodies`) shows
  its own muted italic note: in place of `requestBody`,
  `(request body evicted to stay under the memory ceiling)`, and in
  place of `responseBody`,
  `(response body evicted to stay under the memory ceiling)`.

Expand state survives the in-flight → resolved transition per
the stable-identity contract: if the user expanded while
in-flight, response/error data appears inline on resolution
without collapsing.

##### Open row (Call log and Logs)

Tablet and desktop, on both tabs. The open row and its body sit on
`--bg-raised`, the header line adds the `--tint-hover` tint, and a
`--border` rule runs between header and body across the row's width.
All of the open header's text is `--fg-primary`: the time, the
chevron, the method, the duration and its `——`, a kind's prefix, the
fields preview, the dashed empty chip's `—` and an outlined chip's
label (`1xx`, `DEBUG`), since muted and secondary text fall below
[`color.md`'s floors](../../foundations/color.md#text-on-background)
on that tint in some themes. Filled chips keep their own colour. A
closed row keeps its muted and secondary text. Phone rows get none
of this: the Sheet stands in for the body.

##### Header redaction

Redacted headers per [`observability.md → Header redaction`](../../../observability.md#header-redaction)
render their literal mask value `'***'` in the JSONBlock. No
special chrome on the redacted line — `'***'` is the signal. No
inline disclaimer, no banner.

#### Row shape — phone (Call log)

Two-line shape, no chevron. Whole row tappable; tap opens the
[Raw JSON viewer Sheet](../../patterns/data.md#raw-json-viewer--shared-modal-pattern)
(bottom, tall ~95%). Sheet content adapts per state same as the
tablet+ inline body.

```
14:02:18  POST  [200]   1.84s                a3f81c
https://api.anthropic.com/v1/messages
───────────────────────────────────────────────────
14:02:17  POST  [○]     ——                   a3f81c
https://api.anthropic.com/v1/messages
```

Top line: time, method, status slot, duration, and the actionId chip
at the row's right end. Bottom line: URL (full, scheme and query
included, no truncate), spanning the whole row under the chip. Cells
that don't fit beside the chip, at a large font size or in a narrow
pane, take a line of their own between the two, never under the chip. A
not-captured row's duration is muted as on desktop: time to headers,
named `time to headers`.

The whole row presses, both lines. The chip is a control of its own
at the first line's end: a tap on it goes to the inspector, and one
on the dashed empty chip opens the row.

Sheet header for the opened entry: `HTTP · <method> · <URL host>
· <time>` (e.g., `HTTP · POST · api.anthropic.com · 14:02:17`).

#### Filters (Call log)

Four dimensions composing the [Toolbar pattern](../../patterns/toolbar.md):

- **URL/body** (free-text) — `Toolbar.Search` slot. Substring
  match against URL string + request body content, ignoring case and
  the spaces around the text (matches URL only on rows with
  `bodiesEvicted: true`). The body is matched as sent, and quotes or
  backslashes typed plainly also match their escaped form; text copied
  with an open body's line breaks and spacing doesn't match.
- **State** (multi-select chips: `in-flight`, `completed`,
  `failed`) — fills `Toolbar.FilterChips`. Each chip uses the
  severity-coded [Chip primitive](../../patterns/chips.md):
  in-flight neutral, completed success, failed danger. Three
  fixed values → chips by the Tab 4 precedent.
- **Source** ([MultiSelect](../../patterns/multi-select.md)) — the
  `source` values in the buffer, today one per provider
  (`provider:<id>`), each named by the provider's name, or by the raw
  value once the provider is removed. The log holds the provider
  transport's calls only
  ([`observability.md → httpCallSink`](../../../observability.md#httpcallsink)).
  Grows with providers, so MultiSelect.
- **Status range** (MultiSelect) — five fixed buckets `1xx / 2xx /
3xx / 4xx / 5xx`. Five is at the chip boundary; chose
  MultiSelect to keep the chrome cluster manageable on phone.
  Inside the overlay, each row carries a small leading
  severity-color dot so the bucket-tone is visible when the
  overlay is open. A row with no status (in flight, or failed
  without one) passes this filter; State governs it.

Desktop (≥ 1024px) renders as one horizontal row:

```
[⌕ Filter URL or body…   ⓘ]   State [in-flight][completed][failed]   [Source: 3 of 8 ▾]   [Status: 4 of 5 ▾]
```

The search field carries its placeholder and the ⓘ button that lists
what it searches
([`Toolbar.Search`](../../patterns/toolbar.md#toolbarsearch)), and no
label.

Phone / narrow tablet (< 1024px) follows the
[Toolbar cross-tier overflow rule](../../patterns/toolbar.md#cross-tier-overflow-rule).
The State chips, both MultiSelects and the Turn tag sit in
`Toolbar.FilterChips`, so they wrap together onto the row below the
search.

**No min-selection enforcement**: Source / State / Status filters
allow 0 selected. User toggling to clear-all-then-pick-one is a
normal mid-interaction state. Empty visible set → filters-hide-all
empty state fires naturally.

#### Cross-tab nav (Call log)

Outbound: the actionId chip on any row that has an actionId → the
per-turn inspector for that turn. A run whose capture has left the
ring buffer lands on the inspector's aged-out arrival
([Cross-tab nav](#cross-tab-nav-per-turn-inspector)). A row with no
actionId shows the dashed empty chip, which isn't a tap target.

Inbound from the per-turn inspector's `↗` on a specific HTTP call:
an arrival with actionId X and `focusEntryId` Y, the call's id
([Cross-tab nav substrate](#cross-tab-nav-substrate)). Nudges per
the [Tab 4 nudge substrate](#nudge-rule):

- Multi-select chips and dropdowns (State, Source, Status) ADD
  the focus call's values to the selection if missing.
- URL/body free-text does NOT auto-clear. If it would hide the
  focus call, fall through to the empty-state with `[Clear URL]`
  button ([Empty states](#empty-states-call-log)).

Auto-scroll + auto-expand the focused call; on phone, its Sheet
opens once. Turn Tag chip appended to the filter row's secondary
cluster.

Inbound broad (actionId X alone): apply filter, preserve other
filters, empty-state with clear-buttons if intersection is empty.

#### Count badge (Call log)

Unfiltered `httpCalls` buffer total, always rendered. Color by
max severity present:

- Any failed call, with or without a status, OR any completed 5xx →
  danger.
- Any completed 4xx → warn.
- Else (in-flight, completed 2xx/3xx only) → neutral.

Decoupled from filter state — same rule as Tab 4 with the
severity ladder mapped to HTTP outcome instead of log level.

#### Empty states (Call log)

Four flavors, mirroring Tab 4:

- **Buffer empty** (master on, no calls captured yet): "No HTTP
  calls captured yet — trigger a turn or wait for a background
  call."
- **Filters hide all, no actionId**: "No calls match your filters
  · `[Clear filters]`."
- **Filters hide all, actionId arrival**: "No calls match your
  filters for Turn `a3f81c` · `[Clear other filters]`
  `[Clear actionId]`." `Clear other filters` shows only while
  another filter is off its default; otherwise `Clear actionId`
  stands alone.
- **The search hides the arrival's focus call** (the
  [nudge rule](#nudge-rule) leaves the URL/body text as typed): a
  line that names the search, with `[Clear URL]`, shown in place of
  the list until the search changes. `Clear URL` clears the text, adds
  the call's own State, Source and Status back where a filter changed
  since hides it, and keeps the arrival's focus and the Turn tag as it
  is, so the call is then scrolled to and expanded (on phone, its Sheet
  opens); typing in the field drops the focus instead, and closes the
  row the arrival opened.

All four render below the filter row, in place of the call list.
Every filter starts all-on; `Clear filters` and `Clear other
filters` return to that.

#### State persistence (Call log)

Same as Tab 4: filter + expand state persist as long as master
is on; clear on master toggle-off. On phone the open Sheet is the
list's own state and isn't kept: it never reopens with the hub.

#### Mobile expression (Call log)

Call log is app-global, so neither the story selector nor the
branch picker shows ([Story selector](#story-selector)). Filter row
follows the
[Toolbar cross-tier overflow rule](../../patterns/toolbar.md#cross-tier-overflow-rule).
The tab strip falls back to a Select
([Mobile expression](#mobile-expression)).

#### Implementation notes (Call log)

- **Stable uuid-keyed identity** across the in-flight →
  completed/failed transition. Filter predicates evaluate live
  state per render, not snapshot.
- **Pulse animation**: web via CSS keyframes; native via
  Reanimated `withRepeat(withTiming(...))`. ~1.5s loop.
- **Fade-in transition**: simple opacity ease ~200ms on the status
  slot's new mark when state field updates; the old one unmounts at
  once.
- **Virtualization** per [`patterns/lists.md`](../../patterns/lists.md)
  for the call list, through the hub's shared row list
  (`HubRowList`, `components/diagnostics/row-list.tsx`). The
  single-open expansion lives in the tab's slot in the hub store
  (`expandedId`), so a row scrolled out and back, or the hub closed
  and reopened, keeps it.
- **Rows added above don't move the rows in view.** At the top of the
  list (on native, within 96 px of it, and while rows go on landing
  there faster than the list glides back up) a new row shows. On native
  that waits, from the start of a drag, until the list rests, or until a
  new touch, a cover or leaving the app shows that the finger has gone
  (Android reports no end for a drag it takes away). Scrolled
  down, the row in view keeps its place: on web one owner restores the
  anchor row's offset after an insert or a size change above it, never
  mid-gesture and never through the engine's scroll anchoring; on native
  `FlatList`'s `maintainVisibleContentPosition` holds it, and the list's
  mounted rows are made to follow the row at the top of the view, so any
  number of rows can land at once, in a full buffer or below a first
  item that stays put. On both, a row that closes with its header above
  the view leaves the row after it in place, so a row pressed below an
  open one stays under the finger. On native it ends there: under an open
  row several screens tall, other rows and then a blank list can show
  first ([parked](../../../parked.md#the-hubs-native-row-list-faults-nobody-has-met-in-use)).
  On native an open row, or one an arrival is still scrolling to, holds the list at
  the top too: following would push the row out of the window and
  unmount its Sheet. It follows again once no row is open and the list
  is back at the top. Web follows at the top with a row open, since that
  row stays mounted. Rows that landed while another screen covered the
  hub come in as it shows, and the row in view keeps its place through
  those too. Android anchors no list it isn't drawing, so a native list
  that is scrolled, or holds a row open, takes them a few frames after it
  shows.
- **Header redaction** is sink-side per
  [`observability.md`](../../../observability.md#header-redaction);
  this surface just renders what it receives.

### Tab 4 — Logs

App-global. Sources `logEntries` slice. Single-list,
reverse-chronological by `emittedAt`.

#### Row shape — desktop and tablet

Six-column grid: chevron, time, level, kind, fields-preview,
actionId chip.

```
[▸] 14:02:18  WARN   classifier.delta_clamped  {"originalDelta":-1800,"finalDelta":0,…     a3f81c
[▾] 14:02:17  WARN   provider.reply_cut_off    {"cause":"unknown","outputTokens":2048,…    a3f81c
    └─ expanded JSON block (see below)
[▸] 14:02:16  ERROR  retrieval.knn_error       {"reason":"vec0_index_corrupt",…            a3f81c
```

Visual treatment:

- **Chevron** — left edge, 24px column. Rotates -90° collapsed →
  0° expanded per [`patterns/accordion.md → Chevron direction`](../../patterns/accordion.md#chevron-direction).
  Muted while the row is closed.
- **Time** — `ui-monospace`, formatted `HH:MM:SS`. `--fg-muted`,
  except on an [open row](#open-row-call-log-and-logs).
- **Level** — uppercase short tag (`WARN`, `ERROR`, `DEBUG`), tone
  per severity. `warn` → `--warn`; `error` → `--danger`; `debug` →
  neutral.
- **Kind** — `ui-monospace`. Sub-namespace prefix (`classifier.`)
  renders muted, except on an open row; suffix (`delta_clamped`)
  renders at `--fg-primary`. Conveys the namespace/event split
  visually. A long kind wraps to a second line rather than clipping,
  breaking after a `.` or a `_`, on phone too.
- **Fields preview** — `ui-monospace`, `--fg-muted` (except on an
  open row): the `fields` object as one line of JSON, in its own key
  order, truncated with ellipsis at column width. Past 300 characters
  its middle is cut, so the row's accessible name holds no whole stack
  and keeps its end, where a main-process entry names its origin.
- **ActionId chip** — labeled box, `--info` toned when present,
  `—` placeholder dashed-border when empty. Tap behavior: see
  [Cross-tab nav](#cross-tab-nav-logs).

A tap anywhere from the chevron to the fields preview toggles the
row's expansion. The ActionId chip sits beside that trigger in the
same row, not nested in it, as in
[Tab 3](#row-shape--desktop-and-tablet-call-log).

#### Row expansion — tablet+

One row opens at a time. Opening a row collapses
any previously expanded row. Reasoning: log inspection is
per-entry; multi-open creates dense vertical noise on a list that
may carry hundreds of rows. The open row looks as
[on the Call log](#open-row-call-log-and-logs).

Expanded body opens with a muted line, the whole kind and the time with
its date, since a narrow row cuts the kind and no row shows the day.
Under it, a `JSONBlock` containing the full `fields` JSON:

```
┌────────────────────────────────────────────────────┐
│ [▾] 14:02:17  WARN  …                              │
├────────────────────────────────────────────────────┤
│ provider.reply_cut_off · 23 Dec 14:02:17           │
│                                          [📋 Copy] │
│ {                                                  │
│   "cause": "unknown",                              │
│   "outputTokens": 2048,                            │
│   "outcome": "marked",                             │
│   "providerId": "anthropic-main"                   │
│ }                                                  │
└────────────────────────────────────────────────────┘
```

Pretty-printed JSON, monospace, full-width within the row. Copy
button at top-right. Reuses the
[Raw JSON viewer body content shape](../../patterns/data.md#json-content-block--inline-use)
(JSONBlock) — the inline use is the same content as the Sheet body,
sans drawer chrome.

**Empty fields case**: row still expandable; body renders `{}`
plus a muted line "No fields recorded for this entry." No special
row treatment.

#### Row shape — phone

Two-line row, no chevron. Whole row tappable; tap opens the
[Raw JSON viewer Sheet](../../patterns/data.md#raw-json-viewer--shared-modal-pattern)
(bottom, tall ~95%).

```
14:02:18  WARN                                        a3f81c
classifier.delta_clamped
─────────────────────────────────────────────────────────────
14:02:17  WARN                                        a3f81c
provider.reply_cut_off
```

Top line: time, level, and the actionId chip at the row's right end.
Bottom line: kind (full, no truncation), spanning the whole row under
the chip. The row and the chip press as on the
[Call log's phone row](#row-shape--phone-call-log). Fields preview is
dropped on phone — users tap to see the full payload in the Sheet,
not a teaser in the row.

Sheet header for the opened entry: `Log fields · <kind> · <time>`
(e.g., `Log fields · classifier.delta_clamped · 14:02:17`).
Disambiguates which entry the Sheet is for.

#### Filters — Toolbar composition

The filter row composes the [Toolbar pattern](../../patterns/toolbar.md).
Three filter dimensions slot in:

- **Kind** (free-text substring match against `kind`, ignoring case and
  the spaces around the text) — fills the `Toolbar.Search` slot. Primary
  input at `md` height.
- **Level** (multi-select chips: `warn`, `error`, `debug`) —
  fills `Toolbar.FilterChips`. Each chip uses the severity-coded
  [Chip primitive](../../patterns/chips.md) — warn-tone, danger-tone,
  neutral respectively. The `debug` chip is listed while
  `debug_level_enabled` is on or the buffer holds a `debug` entry,
  so it shows exactly when it can filter something: entries captured
  earlier outlive the toggle. Unlisted, `debug` keeps whatever
  selection the tab holds.
- **Subsystem** (multi-select against the
  [`LogSubsystem` union](../../../observability.md#kind-namespace)) —
  renders as a [MultiSelect](../../patterns/multi-select.md) trigger
  (`Subsystem: 4 of 13 ▾`) in the secondary chrome cluster. Replaces
  the chip-row treatment from the prior surface inventory: as the
  union grows, the trigger stays constant-width, the overlay
  scrolls.

Desktop (≥ 1024px) renders as one horizontal row:

```
[⌕ Filter by kind…   ⓘ]   Level [warn][error][debug]   [Subsystem: 4 of 13 ▾]
```

The search field has no label, as on the
[Call log](#filters-call-log).

Phone / narrow tablet (< 1024px) follows Toolbar's cross-tier
overflow rule: Kind on its own row at `md`, Level chips + Subsystem
trigger wrap below at `xs`.

#### Cross-tab nav (Logs)

Two arrival shapes, each a hub store call, not a route parameter
([Cross-tab nav substrate](#cross-tab-nav-substrate)):

| Arrival                                                                             | Behavior                                                                                                                                                              |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| actionId X with `focusEntryId` Y (a log entry's `↗` in the per-turn inspector)      | Apply actionId filter. Nudge other filters to make Y visible (see [Nudge rule](#nudge-rule)). Auto-scroll to Y; auto-expand the row, or on phone open its Sheet once. |
| actionId X alone (broad nav: the per-turn inspector's aged-out state's `Open Logs`) | Apply actionId filter. User's other filters preserved as-is. If intersection is empty: arrived-empty empty-state (see [Empty states](#empty-states-logs)).            |

##### Nudge rule

When `focusEntryId` is provided and existing filters would hide
the entry, nudge filters minimally to make the entry visible.
Splits by filter type:

- **Multi-select chips and dropdowns (Level, Subsystem)**: ADD the
  focus entry's value to the selected set if missing. Always
  additive — never removes from the selection.
- **Free-text Kind input**: does NOT auto-clear. If Kind would
  hide the focus entry, fall through to the
  [Filters-hide-with-Kind empty-state](#empty-states-logs) — user
  decides whether to drop their typed value.

Nudge is silent. The Turn Tag chip's presence (see below) is the
explicit signal that filter state was modified by the arrival. Toast
on every nudge would create noise on repeated nav; the chip is
enough.

##### Turn Tag chip

A [Tag](../../patterns/chips.md#tag--pill-labeled-content), accent-toned,
appended to the secondary chrome cluster of the filter row:

```
… Level [warn][error][debug]   [Subsystem: 4 of 13 ▾]   [Turn: a3f81c ×]
```

Uses the user-facing term "Turn" — the schema's internal `actionId`
maps to the hub's "Story + turn" anchor in the tab table.

Tap × removes the actionId filter. Nudged-in filter values stay
(the user's filter state is theirs once they're in Logs). No
"undo the nav arrival" behavior — explicit toggling is the floor.

Tag chip position on phone-tier wrap-flow is positionally flexible
— accent tone provides the visual disambiguation, not spatial
pinning.

##### Outbound nav

Tap the actionId chip on a Log row → open per-turn inspector
focused on that turn (per the cross-tab nav substrate).

#### Count badge (Logs)

Two semantically distinct decisions:

- **Count source**: unfiltered total of the in-memory `logEntries`
  buffer. Always rendered, even when 0. Decouples the badge from
  filter state — the badge is a buffer-level indicator. User
  filtering narrowly sees the filtered list, but the badge tells
  them how many entries are in the buffer overall.
- **Color rule**: matches the chip color of the highest severity
  level present in the buffer. `error` > `warn` > `debug` (neutral).
  Empty buffer → neutral, count 0. Shares the severity-to-color
  palette with the Level filter chips.

When the buffer has any `error` entries the badge is danger-toned
even if the user is filtered to debug-only — informing them that a
high-severity entry exists but is currently hidden by filters.

#### Empty states (Logs)

Four flavors:

- **Buffer empty** (master on, no logs captured yet): "No log
  entries captured yet — trigger a turn or wait for a background
  event to populate the log."
- **Filters hide all, no actionId**: "No entries match your filters
  · `[Clear filters]`."
- **Filters hide all, actionId arrival**: "No entries match your
  filters for Turn `a3f81c` · `[Clear other filters]`
  `[Clear actionId]`." `Clear other filters` shows only while
  another filter is off its default; otherwise `Clear actionId`
  stands alone.
- **The Kind text hides the arrival's focus entry** (the
  [nudge rule](#nudge-rule) leaves the text as typed): a line that
  names the Kind text, with `[Clear Kind]`, shown in place of the
  list until the text changes. `Clear Kind` clears the text, adds the
  entry's own Level and Subsystem back where a filter changed since
  hides it, and keeps the arrival's focus and the Turn tag as it is, so
  the entry is then scrolled to and expanded (on phone, its Sheet
  opens); typing in the field drops the focus instead, and closes the
  row the arrival opened.

All four render below the filter row, replacing the log list area.
Every filter starts all-on. `Clear filters` resets Level /
Subsystem / Kind to their defaults; `Clear actionId` removes the Turn
Tag chip; `Clear other filters` preserves the Turn chip while
resetting the others.

#### State persistence

Filter state + single-open expand state **persist as long as
master is on**. Closing the hub via back-arrow preserves state;
reopening finds it intact. On phone the open Sheet is the list's own
state and isn't kept: it never reopens with the hub. State clears on
master toggle-off
(consistent with the in-memory ring-buffer wipe semantics from
[`observability.md → Wipe semantics`](../../../observability.md#wipe-semantics)).

#### Mobile expression (Logs)

Logs is app-global, so neither the story selector nor the branch
picker shows ([Story selector](#story-selector)) — Logs doesn't care
about story selection, and showing them would be misleading chrome.

Filter row follows the [Toolbar cross-tier overflow rule](../../patterns/toolbar.md#cross-tier-overflow-rule)
(Kind own row, Level chips + Subsystem trigger wrap below). Row
layout follows the [phone two-line shape](#row-shape--phone). Tab
strip renders via the [Tabs primitive's](../../patterns/tabs.md)
phone substitution to Select at narrow tiers.

#### Implementation notes (Logs)

- **Log list needs virtualization** per [`patterns/lists.md`](../../patterns/lists.md)
  — buffer can grow to hundreds of entries during heavy inspection.
- **Single-open expansion lives in the tab's slot in the hub store**
  (`expandedId`), not per-row state. Virtualized scroll
  unmounts off-screen rows; per-item state would lose expansion when
  the user scrolls out and back. On phone the open Sheet is the
  list's own state and isn't kept.
- **Cross-tab arrivals** are a hub store call
  ([Cross-tab nav substrate](#cross-tab-nav-substrate)), not a route
  parameter; `focusEntryId` is optional and drives the auto-focus +
  auto-expand arrival shape.
- **Rows added above don't move the rows in view**, as in
  [Tab 3](#implementation-notes-call-log), its limits on Android
  included.

### Tab 5 — Delta log

Story-anchored. Branch-scoped by default (inherits the story
selector's branch), with a scope-override toggle to expand to
all branches in the story. Sources the canonical `deltas` table
(persisted by design — see
[`data-model.md → Entry mutability & rollback`](../../../data-model.md#entry-mutability--rollback)).

#### Row shape — unscoped DeltaLogRow variant

Reuses the [DeltaLogRow pattern](../../patterns/delta-log-row.md)
as-is. Same primitive World and Plot per-entity History tabs
use; Tab 5 is the **unscoped-across-rows** consumer
(every delta in the story, not one entity's lineage). The host
prefixes `targetDisplayName` with table type to disambiguate
across all twelve registered `deltas.target_table` values:

- `entities`: `Entity · <name>` (fallback `Entity · Unknown row`)
- `lore`: `Lore · <title>`
- `threads`: `Thread · <title>`
- `happenings`: `Happening · <title>`
- `character_relationships`: `Relationship · <name A> ↔ <name B>`
  (canonical `a_id < b_id` order; each unresolved end reads `Unknown row`;
  fallback `Relationship · Unknown row`)
- `happening_involvements`: `Involvement · <entity name> · <happening title>`
- `happening_awareness`: `Awareness · <character name> · <happening title>`
- `story_entries`: `Entry · entry #<n>` (fallback `Entry · Unknown entry`)
- `chapters`: `Chapter · Chapter <seq> · <title>` (or `Chapter · Chapter <seq>`
  if untitled; fallback `Chapter · Unknown chapter`)
- `translations`: `Translation · <target label> (<language>)` (e.g.,
  `Translation · entry #47 (es)`, `Translation · Kael (es)`)
- `branch_era_flips`: `Era flip · <eraName>` (fallback `Era flip · Unknown row`)
- `entry_assets`: `Asset · entry #<n>` (or `Asset · entry #<n> (<role>)`
  when `role` is non-null; fallback `Asset · Unknown entry`)

The column is free text, so a value outside the twelve can turn up: its
row shows the raw table name and `Modified` for an update, with no prose.

Per [`delta-log-row.md → Target line`](../../patterns/delta-log-row.md):
"the host can supply 'Entity · Kael' or 'Thread · Iron Pact'
prefixed strings." Tab 5 is the first consumer adopting this
variant.

Diff cache pending fallback is built into the pattern's
`summary: string` contract: cache miss → host produces a
keys-only summary (e.g., `Modified Traits, Drives`); cache
populate → host upgrades to rich prose (e.g.,
`Traits: added "former soldier"`). Tab 5 words all twelve tables
with [World → Change prose](../world/world.md#change-prose),
including the five Diagnostics-only tables (`story_entries` with
whole-prose `Long text` snippets and compact `structured` clauses
for `metadata` diagnostic blobs, `chapters`, `translations`,
`branch_era_flips`, and `entry_assets`), sideless
`character_relationships` (`side: null`, naming each viewer:
`Aria's view: "rival" → "ally"` / `Kael's view: …`, falling back
to `Character A's view` / `Character B's view` when unnamed), and
all display-collision rules (`updated` for a field that still reads the
same, on-collision diff-centered term windows, whole terms where those
still match, and a `#<shortId>` on
[refs and viewers that read alike](../world/world.md#look-alikes--change-prose)
across every table and `All branches`, with no extra `DiffCacheEntry`
fields).

#### Row identity and branch attribution (`All branches` scope)

Forking and story duplication copy pre-fork `deltas` rows with their
original `id` and `log_position` under a new `branch_id` (composite PK
`(branch_id, id)` in [`data-model.md → Diagram`](../../../data-model.md#diagram)),
and a fork's rewind can later rewrite a surviving copy's `undo_payload`
independently. In `All branches` scope, Tab 5 **shows every branch row
individually** (no collapsing or deduplication) under these rules:

- **Composite row identity:** every row identifies by `(branchId, id)`
  (`${delta.branchId}:${delta.id}`) across list virtualization keys,
  diff-outcome maps (`useDiffOutcomes`), and cross-tab focus arrival.
- **Branch attribution:** in `All branches`, each row passes
  `branchLabel` (the branch's name, e.g., `main`, `fork-1`) to
  [`DeltaLogRow`](../../patterns/delta-log-row.md#meta-line), rendering
  leading in the meta line (`fork-1 · classifier · 2h ago`)
  and included in the pressable row's accessible label. In `This branch`,
  `branchLabel` is `null` (omitted).
- **Per-row branch-local resolution:** every row, in either scope,
  resolves its `targetDisplayName`, `entry #n` label, `chapterLabel`,
  `formatWorldTime` (with that branch's `branch_era_flips`), live
  entity / lore / thread / happening names, and `diffCache` entry
  against **`delta.branchId`**, never against the story selector's
  active branch. The names and labels come from reads of the row's
  branch in the database, made as loaded rows ask for them, the loaded
  branch included:
  the hub never reads the reader's working set, which holds one branch
  and would mark every other branch's refs deleted. Until a row's read
  lands, its target line shows the table's word alone (`Entity`) and its
  footer no entry: `Unknown row` says the row is gone. A ref the row's
  branch doesn't hold reads `(deleted)`, under
  [World → Change prose](../world/world.md#change-prose)'s rule.
- **Deterministic ordering and cursor paging:** `This branch` orders by
  `log_position DESC`. `All branches` orders by
  `created_at DESC, log_position DESC, branch_id ASC, id ASC` with a
  four-column keyset cursor `(createdAt, logPosition, branchId, id)` so
  copied pre-fork rows sit adjacent in stable `branch_id` order with no
  paging drift.

#### Row tap behavior

A Tab 5 row's press opens its Sheet; the row's own controls sit in a
[footer](../../patterns/delta-log-row.md#footer) line under it, outside
the row's button, each a control of its own:

```
┌──────────────────────────────────────────────────┐
│ [● update]  Entity · Kael · state.traits         │
│             Traits: added "former soldier"       │
│             classifier · 2h ago                  │
│             [a3f81c]  entry #47 →                │
└──────────────────────────────────────────────────┘
```

- **Row body** → opens the [Raw JSON viewer Sheet](../../patterns/data.md#raw-json-viewer--shared-modal-pattern)
  showing the whole stored delta as JSON, its `undoPayload` inside it: a
  create stores no undo payload, and a row draws none of its ids but the
  action's, cut short. Sheet header:
  - `This branch`: `Delta · <op> · <target> · <time>` (e.g.,
    `Delta · update · Entity · Kael · 2h ago`).
  - `All branches`: `Delta · <branch> · <op> · <target> · <time>` (e.g.,
    `Delta · fork-1 · update · Entity · Kael · 2h ago`).
    A branch name over 20 characters is cut in the title, to its first
    20 and `…`, so that a long one doesn't push the time out.
- **ActionId chip** (first in the footer) → cross-tab nav to the
  per-turn inspector while the run's capture is still in the ring
  buffer, and always for a user edit
  ([Cross-tab nav](#cross-tab-nav-delta-log)). When the turn has aged
  out the chip goes nowhere. A press toasts, at every tier, "This turn's
  diagnostic data has aged out — only its deltas remain", and on web the
  chip's hover title says the same.
- **Entry** (after the chip) → a link, `entry #47 →`, when a reader of
  the row's branch is in the navigation stack beneath the hub and that
  branch is the open story's. A press sets that reader's entry and
  dismisses down to it, so the reader lands on the entry; Back from
  there doesn't return to the hub. Every other row shows `entry #47` as
  plain text: a branch with no reader beneath, another branch of the
  story beneath, a different story, and the hub opened from the Story
  List, or from Story Settings opened from the Story List. The open
  branch is a test of its own because a screen with unsaved edits can
  keep another story's reader in the stack, and a reader opens its story
  only as it mounts: a link to that one would land on a reader with no
  open story. The link opens no story and resets no stack, and the hub
  mounts no leave guard of its own; a World, Plot, Story Settings or App
  Settings screen with unsaved edits between the hub and the reader asks
  first through its own guard. An entry whose label doesn't resolve
  shows nothing, as World's rows drop it.

The row passes `entryId: null` to the pattern, as the
[review window](../chapter-timeline/chapter-timeline.md#review-window)'s
rows do, so the entry sits in the footer alone (the pattern's
[Click behavior](../../patterns/delta-log-row.md#click-behavior)).

**No inline accordion expansion.** Tab 5 rows are already four
lines (op badge + target line, summary, meta, footer). Stacking a
tall expanded body below would dominate the list; the Sheet
overlay is the right surface for the whole record. The
previously-deferred [DeltaLogRow inline-diff-expansion](../../patterns/delta-log-row.md#what-this-design-defers)
followup stays deferred.

**Divergence from World/Plot tap behavior.** World's and Plot's
History rows wire DeltaLogRow's `onPress` to open the row's entry in
the reader. Tab 5 wires it to "open Raw JSON viewer Sheet" (stays in
hub for inspection) and carries the entry link in its footer, as the
review window does. Per the [pattern doc's host-wired contract](../../patterns/delta-log-row.md#click-behavior),
divergence is allowed. Opening a row's target (the entity, lore,
thread or happening) from the hub is parked-until-signal (see
[`parked.md → Diagnostics Delta log — cross-hub-out detail-pane navigation`](../../../parked.md#diagnostics-delta-log--cross-hub-out-detail-pane-navigation)).

#### Filters (Delta log)

Six dimensions composing the [Toolbar pattern](../../patterns/toolbar.md):

```
[⌕ Filter by name or field path…   ⓘ]   [Source: 3 of 7 ▾]   [Target: 2 of 12 ▾]   [This branch | All branches]   [Time: Last 1h ▾]
```

The search field has no label, as on the
[Call log](#filters-call-log). With a Turn tag set, the toolbar takes its
narrow form, the search on a row of its own, below 1088 px rather than
the pattern's 1024, so the search input keeps at least 160 px.

Each of the six narrows the paged query, never the loaded rows: a filter
over loaded rows can't find a delta on a page not loaded yet.

- **Filter** (free-text) — `Toolbar.Search` slot. Substring match,
  ignoring case, against target display names and field paths. A name
  matches as the row shows it on its own branch, table word included, so
  `Entity` finds every entity row. That covers whatever name a row can
  show: a deleted row's, the name of a link row or a translation that a
  parent's delete took with it, and the `entry #n` in an entry's name.
  The footer's entry isn't part of a name, and a raw table name, or the
  `Unknown row` of a row found nowhere, doesn't match. A field path
  matches by its raw path or its label, on `update` rows; a
  relationship's two views by `Character A's view` and `Character B's
view`, since the names in the row's own label belong to its target,
  which they find. Old and new values don't match
  ([Search is orthogonal](../../../architecture.md#search-is-orthogonal)).
  Typing applies once it has held still for 250 ms and clearing the
  field applies at once; a text of only spaces filters nothing.
- **Source** ([MultiSelect](../../patterns/multi-select.md)) —
  the 7 `deltas.source` values (`ai_classifier`,
  `piggyback_tagged_block`, `per_turn_classifier`,
  `periodic_classifier`, `user_edit`, `lore_agent`,
  `chapter_close`).
- **Target table** MultiSelect — the 12 registered
  `deltas.target_table` values (`story_entries`, `entities`,
  `lore`, `threads`, `happenings`, `happening_involvements`,
  `happening_awareness`, `character_relationships`, `chapters`,
  `branch_era_flips`, `entry_assets`, `translations`).
- **Branch segment** — 2-segment Select `[This branch | All
branches]`. Inherits the story-selector's current branch; the
  segment is a _scope override_, not a branch picker. The story
  selector continues to pick the working branch.
- **Time range** Select — `Toolbar.Sort` slot. Single-select
  dropdown with presets `All time / Last 5m / Last 15m / Last 1h
/ Last 6h / Last 24h`. Default `All time`.
- **Turn tag** (the action id) — set by an arrival, never picked here.
  A removable `Turn: a3f81c` chip after the Branch segment narrows to
  that action until its `×` or `Clear actionId` clears it
  ([Cross-tab nav](#cross-tab-nav-delta-log)).

##### Branch segment — semantic two-option pick

`[This branch | All branches]` is a semantic two-option pick (not
a boolean on/off), per the [forms.md SwitchRow precedent](../../patterns/forms.md#switchrow-pattern):
segment is valid for semantic two-option picks, off-limits for
`[off | on]` booleans. The labels make the scope explicit at a
glance; chip-toggle alternative (`[All branches]` alone, off =
implicit current) was rejected for off-state ambiguity.

##### Time range — wall-clock anchor

Presets anchor to wall-clock-now, not to story activity.
"Last 1h" = deltas with `created_at` between `(now - 1h)` and
`now`. Reasoning: users read "last hour" with literal recency
semantics; anchoring to story activity creates surprise when
reopening across days. A user wanting "the last hour of activity
in this story" picks `All time`.

Absolute date-range picker (`From [date] To [date]`) parked —
power-user shape, low v1 demand.

##### No min-selection enforcement

Source / Target table filters allow 0 selected. Empty visible
set → filters-hide-all empty state fires naturally.

#### Cross-tab nav (Delta log)

Outbound: the footer's actionId chip → per-turn inspector. A **run-emitted**
delta (its `actionId` matches a buffer-resident capture) resolves to
that capture's turn and selects the run child (`actionId=X`). A
**user-edit** delta (`source = user_edit`, no run capture) routes to
the turn whose span in the log of **`delta.branchId`** holds it
([the rule](#cross-tab-nav-per-turn-inspector)),
selected at turn-scope, where it appears in that turn's
[Deltas section](#deltas-per-turn-inspector). Aged-out fallback
(a run-emitted delta whose capture has evicted): the note
[Row tap behavior](#row-tap-behavior) gives, and no navigation.

Inbound from per-turn inspector clicking a specific delta:
`actionId=X, focusBranchId=B, focusDeltaId=Y` arrival (composite
`(branchId, deltaId)` so a copied pre-fork `delta.id` highlights the
exact branch's row). The tab reads that row first, by the composite: the
nudges need its source, table and time, which the arrival doesn't carry.
A row that no longer exists, since a reversal took it, that can't be
read, or whose branch isn't one of the selected story's, makes the
arrival a broad one: the Turn tag alone, with no nudge. Nudges per the
Tab 4 substrate, with one Tab 5-specific addition:

- **Branch toggle nudge**: if `focusBranchId` differs from the
  story selector's active branch while `[This branch]` is selected,
  the Branch segment expands to `[All branches]` silently. Additive
  scope-expansion mirrors the Level / Subsystem additive nudge.
- Multi-select chips and dropdowns (Source, Target) ADD the
  focus delta's values if missing.
- Free-text Filter does NOT auto-clear. If it would hide the focus row,
  no page loads and the
  [empty state that names it](#empty-states-delta-log) shows.
- Time range nudges to `All time` if the focus delta's
  `created_at` falls outside the current window, or within 10 s of
  leaving it: the list reads its window a moment after the nudge.

The list then loads from the top of the filtered log down to the focus
row, in one read sized by a count of the rows down to it (read again if
new writes push the row past it). It never starts mid-log. A focus row
the list doesn't hold once it has loaded (deleted meanwhile, say) ends
the arrival: the Turn tag stays, with no scroll and no tint, then or
later.

**Auto-emphasis without accordion**: Tab 5 has no inline expand.
Focus-row emphasis is a scroll into view, then a transient ~1.5s
ease-out background tint that fades to normal, starting when the scroll
is done. The loading line stands until then: the list scrolls out of
sight, so none of the rows it passes show. After the fade, the row is
visually indistinct from neighbors. The Turn Tag chip, the scroll and the
tint together communicate the arrival.

Inbound broad (`actionId=X` only): apply filter, preserve other
filters, empty-state with clear-buttons if intersection is
empty.

#### Count badge (Delta log)

Unfiltered count of persisted `deltas` rows in the current scope
(respects the Branch segment's setting — current branch only, or the
sum across all branches of the selected story, matching the list's 1:1
row cardinality including copied pre-fork rows). Other within-scope
filters (Source, Target, Time, Filter, actionId) do not affect the
badge. With no story selected there is no badge.

**No severity dimension**: color stays neutral. The
[`deltas` source / op enums](../../../data-model.md#diagram)
don't carry a severity ordering equivalent to log-level or HTTP
status. Confirms the Tab 4 close-out's per-tab note.

#### Empty states (Delta log)

Four flavors, as on the [Call log](#empty-states-call-log):

- **Scope empty** (no delta in the scope, whatever the filters): "No
  deltas in this scope yet — turns produce deltas after the classifier
  runs."
- **Filters hide all, no actionId**: "No deltas match your
  filters · `[Clear filters]`."
- **Filters hide all, actionId arrival**: "No deltas match your
  filters for Turn `a3f81c` · `[Clear other filters]`
  `[Clear actionId]`." `Clear other filters` shows only while another
  filter, the scope aside, is off its default; otherwise
  `Clear actionId` stands alone.
- **The free text hides the arrival's focus row** (the
  [nudge rule](#nudge-rule) leaves the text as typed): a line that names
  the text, with `[Clear filter]`, shown in place of the list until the
  text changes, or a switch takes the row's branch out of the scope.
  `Clear filter` clears the text, adds the row's own Source, Target and
  Time back where a filter changed since hides it, and keeps the
  arrival's focus and the Turn tag as it is, so the row is then
  scrolled to and tinted; typing in the field drops the focus instead.

All four render below the filter row, in place of the list.
`Clear filters` and `Clear other filters` reset the free text, Source,
Target and Time and keep the scope; `Clear other filters` keeps the
Turn tag too.

**A failed load** follows
[World's History tab](../world/world.md#history-tab). When the first
page can't be read, "The delta log couldn't be read" shows in place of
the list, with `[Retry]`, which reads the tab's badge again too. A
failed refresh keeps the rows. A failed `Load older` keeps them too,
toasts, and leaves the button. Names that can't be read leave a row what
it showed, at first its table's word, until the next refresh.

#### State persistence (Delta log)

Same as Tabs 3 and 4: filter + branch-toggle + time-range state
persist as long as master is on; clear on master toggle-off.

#### Mobile expression (Delta log)

Delta log is story-anchored — the story selector + branch picker
remain visible on phone (consistent with the hub-level mobile
expression rule). Phone-tier row inherits DeltaLogRow's natural
layout (op badge + target line / summary / meta line) and its footer
line (actionId chip, entry); no separate phone-tier shape needed. The
footer's controls take the touch floor on phone, as the review
window's footer link does.

Filter row follows the [Toolbar cross-tier overflow rule](../../patterns/toolbar.md#cross-tier-overflow-rule):
Filter on own row at `md`, and below it a secondary cluster that wraps
at `xs`: Source MS, Target MS, Branch segment, the Turn Tag chip after
an arrival, the branch picker on phone, and the Time Select. The
cluster takes 3 lines from 360 to 414 px wide and 4 at 320 px, with or
without the Turn Tag (measured on web, and at 411 dp on Android). The
tightest filter chrome in the hub, but acceptable for Tab 5's
inspection focus.

#### Cost notes

Unlike the other tabs, Tab 5 queries a persisted, growing table.
Active stories accumulate dozens of deltas per turn. Query
needs `LIMIT` + virtualization per
[`patterns/lists.md`](../../patterns/lists.md). Tab 5 inherits
the [delta diff cache](../../../architecture.md#delta-history-diff-resolution)
prerequisite for `(old → new)` rendering; doesn't add new
dependencies.

#### Implementation notes (Delta log)

- **Single-tap-target on row body**: `Pressable` row wires
  `onPress` to open the Raw JSON viewer Sheet on the whole
  delta record. The actionId chip and the entry link sit in
  the pattern's footer, outside the row's `Pressable`, never nested in it.
- **The entry link reads the stack and the open story's branch** when
  the rows mount and each time the hub regains focus, over the routes
  below this hub alone: the stack can hold two hubs, and it can change
  while this one is covered. A press tests both again on the stack as it
  is then, sets `entry` on the matched reader's route and dismisses to
  it, never pushing a reader; with no match left it does nothing.
- **Auto-emphasis tint** on focus-row arrival: ~1.5s ease-out
  background tint via CSS keyframe (web) / Reanimated
  `withTiming` (native). One-shot, started when the list reports the
  focus done, not at the arrival: a deep scroll on native outlasts
  1.5 s. The user's own scroll ends the focus early, and the tint then
  starts on the row wherever it is. So does a search that can't reach
  its row, after about 2 s on web and after 15 s without progress on
  native: the list always comes back into sight.
- **Virtualization** per [`patterns/lists.md`](../../patterns/lists.md).
  Row data comes from a paged query against the `deltas` table, 50 rows
  a page, the next page on an explicit `Load older`
  ([Composing virtualization with load-older](../../patterns/lists.md#composing-virtualization-with-load-older)).
  Every filter is a condition of that query. The loaded rows render
  through the hub's shared row list, as the
  [Call log's](#implementation-notes-call-log) do.
- **Refresh**: the list and the badge read again once per burst of
  writes to the log, reversals and redos included, and when the hub
  regains focus. The list reads from the top down to its last loaded
  row, so that row stays and the loaded rows grow with the writes above
  it; once that row is gone, it reads at least as many rows as it had
  loaded. The old rows stay up until the new ones land. A refresh that
  comes during a read lets it land and show, then reads once more, so a
  slow read still shows under a long run. The badge, the rows' names and
  the per-turn inspector refresh the same way. Under another screen the
  hub reads nothing for a write: the focus catches it up.
- **Branch toggle nudge** on cross-tab arrival: implementation
  hooks the same arrival-handling code path that nudges
  multi-select chips, just operating on the branch-segment
  state.

## Cross-tab nav substrate

A tab opens another with an **arrival**: a hub store call
(`diagnosticsHubStore.arrive`), not a route parameter. The hub's
route reads only the story it opened on (`branch` or `story`; see
[Story selector](#story-selector)). An arrival carries an `actionId`
and, optionally, the row to focus: `focusEntryId` for Tabs 3 and 4
(driving auto-scroll + auto-expand at the destination — see
[Tab 4 → Cross-tab nav](#cross-tab-nav-logs) for the worked
example), and composite `(focusBranchId, focusDeltaId)` for Tab 5
(driving branch-segment nudge, auto-scroll, and transient highlight
on the exact `(branchId, id)` copy — see
[Tab 5 → Cross-tab nav](#cross-tab-nav-delta-log)). Two forms have no
`actionId`. A user edit's arrival into the per-turn inspector belongs
to no run, and names the delta by that composite alone. The reader's
arrival into the memory probe names a branch and an entry, with the
entry's number.

Into Tabs 3 and 4 an arrival applies at once: the Turn tag, the
nudges and the focus land in the tab's state in the same update that
switches the tab. Into Tabs 1, 2 and 5 it is held until the tab's body
consumes it, and an arrival into the per-turn inspector also moves
the story selection to the run's or the delta's branch (an aged-out
run has none, and leaves the selection). A newer arrival replaces an
unconsumed one, and switching tab, picking a story or branch, or leaving
the hub drops it, a hub popped from under another screen included. Only
a hub on the focused screen consumes an arrival or acts on a row's focus;
a hub covered by another screen leaves both for when it is focused again. A covered hub rests altogether: it hears no captured
call, log line, run or write, its timeline and pulsing dots stand still,
and it catches up as it shows again.

Into Tab 1 the arrival comes from the reader, whose
[probe action](../memory-probe/memory-probe.md#from-reader-composer) asks
for the capture behind a turn. It is held, and moves the story selection
twice: to the entry's branch at the press, and to the capture's branch
once the tab has looked the capture up, which is another one for a turn
from before a fork. That second move, what the tab then opens and the
arrival's end are one update. Until then the tab's body is empty, with no
loading line of its own. A capture left open earlier closes at the press,
so nothing older stands as the answer: not while the lookup runs, nor when
it fails and the branch's list shows. Leaving the tab or the hub drops an
arrival that hasn't landed, or the next hub would open on a turn asked
about earlier; a screen opened over the hub drops nothing.

Per-tab filter and view state (active filter chips, expand state,
selected row) **persist as long as master is on** — they live in the
hub store (`lib/stores/ui/diagnostics-hub.ts`), one slot per tab,
which the master switch's off-write resets. Closing the hub via
back-arrow preserves state, reopening finds it intact. An open Sheet,
at any tier, is a component's own state, not the slot's, so it never
reopens with the hub. State clears on master toggle-off, consistent with the
in-memory ring-buffer wipe semantics from
[`observability.md → Wipe semantics`](../../../observability.md#wipe-semantics).

## Empty states

- **Master OFF + deep link to hub** — "Diagnostics is off — turn
  on the master toggle to enable capture" with a link to App
  Settings · Diagnostics, which follows the entry's stack rule
  ([Top-bar](#top-bar)): an App Settings on the open story's stack
  is popped back to, and with one off it a fresh one opens. The hub
  entry in the Actions menu is hidden when master is off, so this
  state is reached by direct route navigation, or by turning the
  switch off in an App Settings above the hub and going back to it.
- **No story picked, or one still being read** — the shell's own lines,
  "Pick a story" ("No stories yet" with none to pick) and
  `Loading the story…`
  ([Story selector](#story-selector)).
- **Master ON + buffers empty** — each tab's own copy, in its Empty
  states: [Per-turn inspector](#empty-states-per-turn-inspector),
  [Call log](#empty-states-call-log), [Logs](#empty-states-logs) and
  [Delta log](#empty-states-delta-log). Memory probe's empty states
  are in [its own doc](../memory-probe/memory-probe.md#empty-states).

## Mobile expression

Tab strip via the [Tabs primitive](../../patterns/tabs.md): a
horizontal strip on desktop, and a dropdown Select on tablet and
phone, as the pattern's
[overflow rule](../../patterns/tabs.md#tab-strip-overflow-rule) has
it for more than three tabs; five labels with their badges overflow
a 640 px tablet. The closed trigger shows the active tab's label
alone. Each open row shows its label and its badge, and on native an
option's accessible name carries the badge's spoken text after the
label (`Logs, 42, errors present`), so the badge isn't colour alone.

Each tab body inherits whatever list-pane / two-pane pattern fits
its shape: per-turn inspector uses two-pane (collapses to
list-first on phone per the standard rule); Call log and Logs are
single lists whose rows expand, and Delta log a single list whose rows
open the Raw JSON viewer. Memory probe's is in
[its own doc](../memory-probe/memory-probe.md#mobile-expression).

**A pushed detail hides the hub's own rows on phone.** While the active
tab holds one (the inspector's detail, an open capture,
`No capture for this turn`), the tab picker and the story row are hidden,
and Back brings them back with the tab's list. The top bar or the detail's
own header names what is open; two more rows above the detail would leave
little of a phone's height for the content.

Story selector strip on phone collapses to a single-row affordance
showing only the active story name with a tap-to-switch picker;
branch picker moves to the per-tab filter row when a
story-anchored tab is active. An **app-global** tab (Logs, Call log)
shows neither, as on every tier ([Story selector](#story-selector)).

## Screen-specific open questions

- **Cross-window aggregation on Electron** — each window has its
  own diagnostics store. If a user opens the hub in window A
  while turns run in window B, hub A's buffers are empty. Parked
  as
  [Cross-window aggregator](../../../parked.md#observability--cross-window-aggregator-on-electron).
  Until then: open the hub in the window where the work is
  happening.

## Top-bar Actions menu

The hub's entry point is the Actions menu — a global affordance
specified in
[`patterns/actions-menu.md`](../../patterns/actions-menu.md). The
hub contributes a single entry, `Open Diagnostics Hub`, gated by
the diagnostics master toggle; the menu's broader inventory and
organization live in that pattern doc.
