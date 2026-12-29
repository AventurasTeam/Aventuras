# Memory probe

**Wireframe:** [`memory-probe.html`](./memory-probe.html) — interactive

Power-user diagnostic surface for inspecting what memory retrieval did
on a turn and re-ranking it under edited values. It is the first tab of
the [Diagnostics Hub](../diagnostics/diagnostics.md) and has no route or
chrome of its own. Captures write only while two switches are on: App
Settings · Diagnostics' master gate and the story's own Probe switch in
Story Settings · Memory. Both are off by default.

The capture model and simulator math contract live in
[`docs/memory/probe.md`](../../../memory/probe.md). This doc owns the
tab's UX.

Cross-cutting patterns this screen consumes:

- [`patterns/tabs.md`](../../patterns/tabs.md) — an open capture's seven
  sections, a Select on tablet and phone.
- [`patterns/toolbar.md`](../../patterns/toolbar.md) — `Toolbar.Sort`, in
  a filter row the capture list lays out itself.
- [`patterns/chips.md`](../../patterns/chips.md) — the list's and the
  score tables' filters, and a deep capture's mark and the
  `Not in the story now` tag, on the card and in the header.
- [`patterns/forms.md → Select primitive`](../../patterns/forms.md#select-primitive)
  — the sort dropdown, and an open capture's sections on tablet and phone.
  The [values panel](#values-panel) takes its numeric inputs, with their
  [`aria-invalid` error state](../../patterns/forms.md#error-state-via-aria-invalid),
  and leaves its
  [stacked form row](../../patterns/forms.md#form-rows--stacked-on-narrow-container).
- [`patterns/data.md`](../../patterns/data.md) — `JSONBlock` for the scan
  text and a row's priced text, and the raw JSON viewer's Sheet around a
  row's detail.
- [`patterns/lists.md`](../../patterns/lists.md) — the score tables'
  virtualization, empty and no-results states.
- [`patterns/overlays.md`](../../patterns/overlays.md) — the row detail
  Sheet, and the values Sheet on phone.
- [`patterns/alert-dialog.md`](../../patterns/alert-dialog.md) — the
  delete, clear-all and export confirms.

Cross-refs:

- [`memory/retrieval.md → The ranker`](../../../memory/retrieval.md#the-ranker)
  — the terms the probe surfaces (`sim_blend`, `recency_factor`,
  `kw_boost`, `pin_signal`, `chapter_boost`, MMR, budget-fill).
- [`reader-composer.md → Per-entry actions`](../reader-composer/reader-composer.md#per-entry-actions)
  — the reader's probe action and the Deep checkbox.
- [`story-settings.md → Probe`](../story-settings/story-settings.md#probe)
  — the story's switch, its stats and `Clear all captures`.
- [`app-settings.md → APP · Diagnostics`](../app-settings/app-settings.md#app--diagnostics)
  — the master gate.

## Surfaces

The tab has three modes:

- **Capture list** — the landing view: the selected branch's captures.
- **Inspect** — one capture, opened read-only.
- **Simulate** — the same capture re-ranked under edited values.

The hub's [story selector](../diagnostics/diagnostics.md#story-selector)
picks the story and branch; the tab adds no picker of its own, except
that on phone the branch picker sits in its filter row, as on the hub's
other story-anchored tabs. An open capture is the tab's pushed detail at
every tier: it replaces the list, the top bar reads
`Diagnostics · entry #46`, and Back steps simulate → inspect → list
before it leaves the hub. On phone the hub's tab picker and story row hide while it is
open ([Mobile expression](../diagnostics/diagnostics.md#mobile-expression)).
An open capture belongs to the selected branch: when the selected story
or branch changes, whatever changed it, the capture closes and the new
selection's list shows. The filter and the sort stay.

[`No capture for this turn`](#from-reader-composer) is a pushed state too,
at every tier: the top bar reads the entry pressed in the reader, and one
Back shows the list of that entry's branch. A change of the selected
story or branch clears it too, as it closes a capture, and so does leaving
the tab or the hub. A screen opened over the hub doesn't.

**The tab writes nothing to the story.** Its only writes are deleting
captures, so nothing here waits for a running turn.

## Capture list

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│ [←] Diagnostics                                                             [⚲] │ ← the hub
│ Memory probe (12) │ Per-turn inspector │ Call log │ …                           │
│ Story [Aria's Descent ▾]   Branch [main ▾]                                      │
├─────────────────────────────────────────────────────────────────────────────────┤
│ Probe on · 47 of 100 captures · 12 on this branch · 14 MB                       │ ← status line
│ [All] [Failed] [Deep]   Sort [Newest ▾]                    [Clear all captures] │ ← filter row
├─────────────────────────────────────────────────────────────────────────────────┤
│  ┌───────────────────────────────────────────────────────────────────────────┐  │
│  │ ch. 4 · entry #46 · 14:22:07 · light · 97 KB                              │  │
│  │ "Aria reaches for the locked drawer, hesitates…"                          │  │
│  │ 4 entities · 3 lore · 4 happenings · 1 thread · 2 chapter summaries       │  │
│  │ 3,965 / 5,500 tokens · 2 skipped for budget                               │  │
│  └───────────────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────────────────────┐  │
│  │ ch. 4 · entry #42 · 21 Dec 13:58:31 · light · 4 KB  Not in the story now  │  │
│  │ "We go down to the crypt before the lamps are lit."                       │  │
│  │ Failed (unexpected · KNN & pools): SQLITE_BUSY: database is locked        │  │
│  └───────────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

The list reads each capture's
[summary](../../../memory/probe.md#capture-format) and never unpacks a
capture. It follows new captures, deletions and reversals by itself, so
it has no Refresh. A new card on top shows at once while the list is at
its top; further down, the cards in view keep their place.

### Status line

- **On:** `Probe on · 47 of 100 captures · 12 on this branch · 14 MB`.
  The cap and the size are the story's, across its branches; the size is
  what the captures take on disk.
- **At the cap** it adds `each new capture replaces the oldest`.
- **On, with no captures:** `Probe on · 0 of 100 captures`, and nothing
  after it.
- **Story switch off:** `Probe off for this story · 47 captures kept`,
  then the branch's count and the size, with a link to Story Settings ·
  Memory. The captures stay inspectable. With none kept it is
  `Probe off for this story` and the link.

Until the captures have been counted, or when they can't be, the line is
its first part alone: `Probe on`, or `Probe off for this story` with the
link. While the switch isn't known yet the line is the counts alone, or
nothing until they land too. Settings that are missing or can't be read
count as off.

There is no state for the app's switch being off: the hub shows its own
master-off state then
([Diagnostics off](#diagnostics-off)).

### Filter row

- **Filters:** `All` (default), `Failed`, `Deep`. The list is the only
  way to a failed capture: its turn was undone with it, so no entry in
  the reader leads there.
- **Sort:** newest (default), tokens used, rows skipped for budget, size.
  Another filter or sort starts the list at its top.
- **Clear all captures** — destructive. Its confirm names the count and
  the size, and covers every branch of the story. It is disabled until
  the captures have been counted.

On tablet and desktop this is one row: the filters from the left, the
sort, then `Clear all captures` at the far end. Phone stacks it
([Mobile expression](#mobile-expression)).

### Capture cards

One card per capture, so users can scan for "the turn where retrieval
went weird". A long list shows its first ten cards at once and the rest
just after, in steps. A capture that arrives or goes leaves the cards in
view where they are, except at the list's top, which shows the new one.

Each card has:

- **Pointer line:** `ch. <n> · entry #<n> · <time> · <mode> · <size>`.
  Chapter and entry are the ones at capture: the chapter that was open,
  and the user action the turn answered. The time is the clock for a
  capture of today, `14:22:07`, and the date with it for an older one,
  `22 Dec 14:22:07`, or `22 Dec 2025 14:22:07` when the year isn't this
  one. The seconds tell a failed take from a retry within the minute.
- **The action's first words,** ending in `…` when they were cut. Entry
  numbers are reused after a rollback, so the number alone can't say which
  turn this was, and the card's accessible name holds the words too. Two
  takes of one action share them; the time and the tag below tell those
  apart.
- **Counts:** rows seated per type, in fixed order (entities, lore,
  happenings, threads, chapter summaries).
- **Budget line:** tokens used of the five budgets' total, and the rows
  skipped for budget when there are any. A type never spends over its
  budget.

Card states:

- **Default** — press opens the capture.
- **Not in the story now** — a tag beside the pointer line, on a capture
  whose reply no branch of the story holds: regenerated away, rolled
  back, or never landed. A running turn's capture carries no tag, and no
  capture does until every branch of the story has been read.
- **Deep** — the mode reads `deep` in an info-toned pill.
- **Failed** — a red left edge, and one line, cut where it doesn't fit,
  showing reason, stage and detail in place of the counts and the budget:
  - `init` → `Failed (embedder init · <stage>): <detail>`
  - `call` → `Failed (embedder call · <stage>): <detail>`
  - `unexpected` → `Failed (unexpected · <stage>): <detail>`

  Stage display labels map 1:1 from `CaptureFailureStage`
  ([`memory/probe.md → Failed captures`](../../../memory/probe.md#failed-captures)):
  `embedder config` (`resolve`), `pre-pass read` (`pre_read`),
  `embedding sync` (`sync`), `source load` (`source_load`),
  `floor & queries` (`floor_queries`), `query embed` (`query_embed`),
  `KNN & pools` (`knn`), `chapter rank` (`rank_chapters`),
  `happenings pool` (`happenings_pool`), `ranking` (`rank_all`).

- **Unreadable** — "Unreadable: written by an older version of the app",
  or "Unreadable: this capture is damaged", beside what its row still
  says: the time, the mode and the size. `Delete` is its only action, and
  the card doesn't open. The first shows from the summary, and so does a
  summary that is itself damaged. A damaged capture under a sound summary
  shows once it is opened, or at Simulate for a row the unpack doesn't
  prove. The button's accessible name carries the card's time,
  `Delete, 14:22:07`, since several cards can offer one, and its confirm
  names the time too.

  An unreadable card is always listed under `All`, under `Failed` only
  when its retrieval failed, and under `Deep` only when it is a deep
  capture. Newest and size sort it like any other. Tokens used and rows
  skipped for budget, which its summary would have told, put it last.

### Empty states

- **Probe on, no captures:** "No captures yet. The next turn in this
  story writes one."
- **Probe off, no captures:** "The probe is off for this story, so its
  turns write no captures. Turn it on in Story Settings · Memory.", with
  the place's name a link. The tab has no switch of its own.
- **None on this branch,** while the story's other branches hold some:
  "No captures on this branch. A fork starts with none; the branch it came
  from keeps its own."
- The filter row stays in every one of these but the two with no captures
  at all: on phone it holds the branch picker, the way off an empty
  branch.
- **No match for a filter:** the
  [no-results state](../../patterns/lists.md#no-results-state-search--filter-narrowed-to-zero),
  "No captures match this filter.", with no button: the filters stand
  right above it.

The [failed-write line](#capture-write-failure) shows above every one of
these, as it does above the cards.

**Reading, and a read that fails.** While the captures are being read, a
quiet loading line stands in the list's place; a story with no captures
shows it too until its switch is known. When that read fails with
nothing on screen to keep, the list says so, with `[Retry]`, as the
[Delta log](../diagnostics/diagnostics.md#empty-states-delta-log) does,
and never shows one of the states above: each of them says the captures
aren't there. A branch with no cards says it too when the story's captures
couldn't be counted, since only the counts tell those states apart. A
refresh that fails keeps the cards; with no card to keep, the list says
that it couldn't be read. An opened capture keeps its header while it is
read; when its read fails, a line under the header says so, with
`[Retry]`.

## Capture detail (inspect mode)

```
┌───────────────────────────────────────────────────────────────────────┐
│ [←] Diagnostics · entry #46                                       [⚲] │
├───────────────────────────────────────────────────────────────────────┤
│ ch. 4 · entry #46 → · main · 22 Dec 14:22:07 · light · 97 KB · 92c41f │
│ "Aria reaches for the locked drawer, hesitates, and looks…"           │
│ ▸ 3 settings have changed since this capture                          │ ← settings line
│ [Simulate] [Export] [Delete]                                          │
├───────────────────────────────────────────────────────────────────────┤
│ Selected │ Queries │ Entities │ Lore │ Happenings │ Threads │ …       │
├───────────────────────────────────────────────────────────────────────┤
│  (the section: `Selected` and `Queries` scroll whole; on a            │
│   type tab the rows scroll and what is above them stays)              │
└───────────────────────────────────────────────────────────────────────┘
```

### Header strip

- **Pointer line** — the card's, the size included, with the branch and
  always the date: `22 Dec 14:22:07`, and the year when it isn't this one.
- **The action's first words** — the card's, under the pointer line.
- **`Not in the story now`** — the card's tag, shown here too.
- **The entry link** follows the
  [delta log's rule](../diagnostics/diagnostics.md#row-tap-behavior):
  it is a link only while a reader of the capture's branch is beneath the
  hub and that branch is the open story's, and plain text otherwise or
  once the entry is gone.
- **The run's action chip** opens the turn's run in the per-turn
  inspector, with its calls and log lines, or the inspector's aged-out
  state once the run has left the buffer.
- **The settings line** — shown when what the capture ran under differs
  from now. Quiet, and it opens to a table of name, captured value and
  current value. Its number counts the rows it opens to. A long table
  scrolls down inside itself under a still heading, and never sideways:
  its three columns share a phone's width, and a long value wraps in its
  cell. It compares the five budgets, the buffer settings, the keyword
  settings, the embedding model by its id, the tokenizer, and the app's
  own ranker values, which only an app update changes. It belongs to
  inspect alone: [simulate](#simulate-mode) hides it, since it changes
  nothing a simulation computes, and it comes back with `Done`, open if
  it was. When the story's settings can't be read, the line says "This
  story's settings can't be read", by itself or after the count, and
  compares the tokenizer and the ranker's values alone
  ([Param drift](../../../memory/probe.md#param-drift)).
- **Actions:**
  - **Simulate** — see [Simulate mode](#simulate-mode).
  - **Export** — saves the capture as JSON
    ([Export format](#export-format)).
  - **Delete** — this capture only, behind a confirm. The turn isn't
    touched.

An unreadable capture keeps this header with what its row still says, and
its `Delete`. While a capture is being read, or when the read fails, the
header holds the entry, the branch and `Delete`. One whose summary alone
is damaged has a card that doesn't open, and the
[reader's probe action](#from-reader-composer) opens it like any other:
its header takes the chapter and the first words from the capture itself.

There is no re-capture. Retrieval reads the branch as it is now, and once
a turn's reply lands the latest entry is that reply, so a re-run would
answer for the next turn under this one's label.

### Tabs

Seven, `Selected` first and the default: "what actually got sent" is the
most common question. The rest follow the diagnostic flow, query →
candidates → why they ranked.

#### Queries tab

```
Q1 — User action                                   18 tokens
┌─────────────────────────────────────────────────────┐
│ "Aria reaches for the locked drawer, hesitates,..." │
└─────────────────────────────────────────────────────┘
Best match 0.92 · Linde's vow                      [copy]

Q2 — Scene digest                                  28 tokens
┌─────────────────────────────────────────────────────┐
│ "Aria, Kael, the study. Active threads: the locked  │
│  letter, who sent it."                              │
└─────────────────────────────────────────────────────┘
Best match 0.86 · Linde's vow                      [copy]

Q3 — Last summary                                  21 tokens
┌─────────────────────────────────────────────────────┐
│ "Aria found the diary open to page seven and hid    │
│  it from Kael."                                     │
└─────────────────────────────────────────────────────┘
Best match 0.81 · Linde's vow                      [copy]
from the previous reply

Q4 — Asked for by the last reply          2 of 3 · 19 tokens
┌─────────────────────────────────────────────────────────────────────────┐
│ 1  "House Eldrin's history and its sigil"                               │
│    Best match 0.88 · House Eldrin succession                            │
│    redundancy 0.10 · 1 of 10 top-K already seated                       │
│ 2  "who else has read the diary"                                        │
│    Best match 0.85 · Linde's vow                                        │
│    ⚠ redundancy 0.80 · 8 of 10 top-K already seated — spent weight on   │
│      rows the turn already had                                          │
└─────────────────────────────────────────────────────────────────────────┘

▸ Keyword scan text                           never embedded
```

One block per live query — between one and six, since
[the stack is variable-length](../../../memory/retrieval.md#query-construction--the-query-stack).
An absent slot renders as a muted "not present this turn" row rather
than being omitted, so a reader can tell "the model emitted no
summary" from "the panel forgot to draw it." A fixed slot with no text
that still holds a redundancy value draws its `Unexpected metric` line
under that row. With no Q4 kept, the whole Q4 block is one such row;
otherwise its head says how many of the three a turn can have were kept,
and no row stands for a missing one. Each present block shows full text,
token count, a copy button and its **best match**: the highest
similarity it reached in any pool, with the row's name. It answers "did
this query find anything at all", and reads from the captured
similarities, so light and deep captures both have it. In Q4 the token
count is the head's total, and each query has its own best match and
copy button. With every pool empty a best match says there was nothing
to rank. Q3 says it comes from the previous reply. Q2 names no source:
no field records which parts fed the digest, and the digest's own text
names them.

**On a failed capture** a slot, and the Q4 block, reads "not built:
retrieval failed first" when the failure came before the queries were
built, at `resolve`, `pre_read`, `sync`, `source_load` or
`floor_queries`: "not present this turn" would say the slot was empty.
The best match reads "Matches weren't captured" whenever any of the five
types was never ranked. A failed pass stores only the pools it ranked,
whatever else it had searched, so the best of what is left could name the
wrong row.

**Keyword scan text**, at the end: a collapsed block marked as never
embedded, with its own copy button. It is the narrative text a
[keyword boost](../../../memory/retrieval.md#keyword-scan-surface) was
matched against, and no query. An empty one reads "not present this
turn", or at `resolve` and `pre_read`, where the failure can come before
it was read, "not built: retrieval failed first".

**Q4 carries a redundancy ratio per query**, the share of that query's
own top-K the structural floor had already seated — see
[`retrieval.md → Redundancy`](../../../memory/retrieval.md#redundancy--reporting-a-degenerate-query).
The cut is `REDUNDANCY_K = 10` (re-exported from `lib/retrieval`),
and the panel renders the captured `redundancy_k` rather than a
literal `10`, because a corpus too small to fill the cut realises
fewer. It is the panel's most load-bearing number: a high ratio means
the model asked for context the turn already had, and the query spent
its weight retrieving duplicates.

**Classification and rendering (`classifyQueryRedundancy`).**
`assertCaptureShape` (`lib/probe/validate.ts`) deliberately proves
`redundancy` and `redundancy_k` finite-or-null and no further so a
capture with a bad redundancy value stays listable, inspectable across
its other tabs, and deletable. The Queries tab classifies each
`CaptureQuery` through `classifyQueryRedundancy` in
`lib/probe/redundancy.ts` using `REDUNDANCY_WARN_THRESHOLD = 0.6`
(inclusive), `REDUNDANCY_WARN_MIN_K = 5`, and `REDUNDANCY_K = 10`,
with NaN-safe positive range checks (see
[`2026-12-01-probe-redundancy-threshold-and-rendering.md`](../../../explorations/2026-12-01-probe-redundancy-threshold-and-rendering.md)):

- **`absent` (`fixed_slot`)** — Q1–Q3 with both fields `null`: renders
  no redundancy line.
- **`absent` (`unmeasured`)** — Q4 with both fields `null`: renders
  muted `redundancy not measured · capture failed before KNN completed`
  when `failure_reason !== null` and `failure_stage` is `resolve`,
  `pre_read`, `sync`, `source_load`, `floor_queries`, `query_embed`,
  or `knn`; otherwise renders muted
  `redundancy not measured · no floor-seatable hits` (including
  captures that failed after `knn` completed).
- **`ok`** — valid Q4 (`0 ≤ redundancy ≤ 1`, integer
  `1 ≤ redundancy_k ≤ 10`, integer-consistent count
  `|redundancy * redundancy_k - Math.round(redundancy * redundancy_k)| ≤ 1e-6`)
  with `redundancy_k ≥ 5` and `redundancy < 0.60`: renders muted
  `redundancy <ratio.toFixed(2)> · <matched> of <k> top-K already seated`.
- **`small_corpus`** — valid Q4 with `redundancy_k < 5`: suppresses
  the amber `⚠` even when `redundancy ≥ 0.60` so tiny early-story
  corpora do not cry wolf, rendering muted
  `redundancy <ratio.toFixed(2)> · <matched> of <k> top-K already seated · small corpus (k < 5)`.
- **`warn`** — valid Q4 with `redundancy_k ≥ 5` and
  `redundancy ≥ 0.60`: renders in primary text on the warning fill at
  12 %, with a leading `⚠` in the warning colour,
  `⚠ redundancy <ratio.toFixed(2)> · <matched> of <k> top-K already seated — spent weight on rows the turn already had`.
  (`redundancy` excludes rows seated by `keywordRetrieval.mode === 'inject'`,
  so `0.60` stays a conservative warn floor under both modes.)
- **`invalid`** — any domain or slot violation: half-null pair,
  `redundancy` outside `[0, 1]`, `redundancy_k` non-integer / `< 1` /
  `> REDUNDANCY_K`, non-integer implied numerator (e.g. `0.5` over
  `k = 3`), or any non-null redundancy field on a fixed slot (Q1–Q3).
  Renders in primary text on the danger fill at 12 %, with a mark in the
  danger colour that isn't the `⚠`, never computing `"n of k"`, never
  clamping or rounding raw values (printed via `String(val)` with
  literal `null`), and never lighting the high-redundancy `⚠`:
  - Q4: `Out of range · redundancy <raw> · k <raw> (<reason>)` where
    `<reason>` is `incomplete pair`,
    `expected 0–1 over integer k in 1–10`, `expected ratio in 0–1`,
    `expected integer k in 1–10`, or
    `ratio does not match integer count for k`.
  - Q1–Q3: `Unexpected metric on <slot> · redundancy <raw> · k <raw>`.

Both tinted lines sit on the base or the raised surface, never the
sunken one, and hold no muted text
([`color.md`](../../foundations/color.md#text-on-background)).

#### Per-type tabs (Entities / Lore / Happenings / Threads / Chapter summaries)

Each tab follows the same shape, with type-specific score columns.

```
pool 1,248 → kept 200 → above threshold 4 → seated 4   705 of 1,500 tokens

[All] [Seated] [Dropped] [Revived]

┌──────────────────────────────────────────────────────────────────────────────────────┐
│ Name                    result             score rank   Q1   Q2   Q3 Q4·1 Q4·2 blend │
├──────────────────────────────────────────────────────────────────────────────────────┤
│ Kael's confession       ✓ seated            0.93    1 0.76 0.71 0.62 0.52 0.69  0.68 │
│ The first letter opened ✓ seated            0.64    2 0.71 0.68 0.59 0.50 0.61  0.64 │
│ The river ambush        ✓ seated            0.41    3 0.41 0.38 0.35 0.27 0.30  0.36 │
│ Linde's vow        rev. ✓ seated            0.17    6 0.92 0.86 0.81 0.84 0.85  0.86 │
│ Old Hael's warning      below threshold     0.25    4 0.36 0.33 0.31 0.29 0.30  0.33 │
│ The boundary dispute    below threshold     0.21    5 0.29 0.27 0.24 0.22 0.23  0.26 │
│ The market fire         cut before ranking  0.04      0.12 0.11 0.10 0.09 0.12  0.11 │
│ …                                                                                    │
└──────────────────────────────────────────────────────────────────────────────────────┘
  scrolls right → age (ch.) · decay · pin · keyword · chapter
  scrolls down → the rest of the 1,248, a row each
```

**Funnel line** — the pool, what the
[pre-filter](../../../memory/retrieval.md#diversity--mmr) kept, what
cleared the threshold, what was seated, and the tokens used of the type's
budget. It adds the rows skipped for budget and the rows left out for
having no fresh embedding, each only when it isn't zero. A type's seated
count and tokens include its keyword matches, which skip the ranking but
spend its budget; the line then says how many: `seated 5 (1 by keyword)`.
A figure that wasn't recorded, which a budget that is no number leaves
behind, draws as `–` and is spoken "not recorded". `Selected` does the
same, and there a total that would include the figure draws as `–` too. A
negative figure is drawn as it is.

**Keyword matches** — on Entities and Lore, a collapsed block under the
funnel line whenever the type has any, with `2 seated · 1 cut` beside its
label. It opens to each match in the order the pass took them: seated, or
cut by the keyword budget, with its tokens, its priority and the terms
that matched. Opened, it takes at most a third of the section and scrolls
inside itself. No table row stands for a seated match, so this is where
`seated 5 (1 by keyword)` over four seated rows explains itself, and
where a cut match that no pool holds can be read. Under a type that
[can't be simulated](#when-a-result-isnt-exact) it is called
`Captured matches`, since its counts are the capture's.

**Filters:** `All` (default), `Seated`, `Dropped` (every row that isn't
seated) and `Revived`: the rows the
[high-similarity bypass](../../../memory/retrieval.md#high-similarity-bypass--revival-of-decayed-memories)
exempted from the minimum. Those are the bypassed rows ranked at or
behind the first row that fell under the minimum, whatever the budget
then made of them, and they carry `rev.` beside their name. A fresh row
over the bypass similarity, ranked ahead of that first one, isn't
revived, and neither is a row cut before ranking.

**Every pool row is listed,** none summed into a line: the ranked rows by
rank, then the ones below the threshold by rank, then the ones cut before
ranking by score. The columns don't sort.

**Columns put the outcome first:** name, result, score, rank, then the
inputs that explain them, one similarity column per live query. By type:

- **Entities:** kind and status in one column, similarities, blend, age,
  decay, keyword.
- **Lore:** priority, similarities, blend, pin, keyword.
- **Happenings:** similarities, blend, age, decay, pin
  (`decay_resistance`), keyword, chapter boost.
- **Threads:** status, similarities, blend, age, decay.
- **Chapter summaries:** chapter number, similarities, blend, keyword.

Kind, status and chapter number are the ones at capture. Age is counted
in chapters and is what the decay read. Lore's priority is its captured
pin times 100, rounded. A common-knowledge happening shows `–` for age,
decay and pin, which the ranker forces for it.

**Results:**

- `✓ seated`
- `below threshold` — its score after the diversity step fell under the
  minimum, or it ranked behind a row that did. A row too close to one
  already picked lands here: the diversity step lowers a score, it never
  drops a row.
- `over budget` — it needed more tokens than were left.
- `too large for budget` — it alone needs more than the type's whole
  budget.
- `cut before ranking` — outside the pre-filter's cut. These rows are the
  most of a large pool, so `All` and `Dropped` list them last.

**Nothing to list.** An empty pool keeps its funnel line, its filters and
the table's header row, and says in the rows' place that there was
nothing to rank
([`lists.md`](../../patterns/lists.md#empty-list--table-state)). A filter
with no match shows its no-results line there. A type a failed pass never
ranked says in one line that nothing was ranked, in place of the funnel
line, the filters and the table. Its keyword matches stand above that
line, if the pass had made any: a cut one shows nowhere else.

**Wide-table containment.** Score tables run 8 to 16 columns. The table
lives inside its own wrapper with `overflow-x: auto`, so only the table
scrolls sideways while the notices, funnel, filters and tabs stay put.
Its name column stays put too, so a scrolled row still says which row it
is. Down, only its rows scroll: the header row, the funnel line and the
filters stay.

**When a short screen can't hold every part,** they give way in order:
the opened keyword matches first, down to their toggle and the top of a
line, then the notice over the table, a failed capture's or an
approximate result's, then the table. The funnel line, the filters and a
closed block of keyword matches keep their height. With all of them
there, at the default text size and from 360 px wide, the table still has
its header row and at least two rows in a section about 330 px high. In a lower one it shrinks too, and its last
row can be scrolled to as long as there is room for more than the header
row. So on a very small phone the notice over a table can shrink to
nothing. A failed capture's stands whole in `Selected` and `Queries`, and
an approximate type is still named on its tab and in the diff line.

**A row press opens its detail** in a Sheet:

- under its name what it is, in `Selected`'s words: an entity's kind and
  status, a lore entry's priority, a thread's status or a chapter's
  number. A happening has none;
- its score worked step by step: the blend, then decay, pin, keyword,
  revival and chapter boost, each only when it changed the running score.
  Revival is the rare one: it lifts a bypassed row to its similarity less
  the bypass value, and most are above that already. A common-knowledge
  happening says it has no decay and no pin;
- the diversity step: the scaling every ranked row takes, then the
  penalty, the score after them beside the minimum, and the rank. The
  capture doesn't say which row caused a penalty;
- its result. A revived row's says it was exempted from the threshold,
  because its similarity is at least the bypass value. A row that reads
  `below threshold` over a score that isn't says it ranked behind one that
  fell under the minimum;
- the full text the ranker priced, with its token cost. A row cut before
  ranking has no rank or diversity step, and the Sheet says so. A deep
  capture holds its text and cost all the same, since a simulation can
  lift it; a light one holds neither, and the Sheet says that only the
  rows the pre-filter keeps are priced.

Rows carry no link into World or Plot.

#### Selected tab

```
6,655 tokens of memory      2,690 always sent · 3,965 retrieved

Always sent
    Recent buffer                                    1,820
  ▸ Active and in-scene entities (2)                   320
  ▸ Their factions (1)                                  90
    Current location — The study                       110
  ▸ Held and loose items (2 held · 1 loose)             60
  ▸ Active threads (2)                                 150
  ▸ Always injected (2)                                140

Retrieved, in prompt order
  Entities · 990 of 1,200
    Vael — character · staged                          310
    House Eldrin — faction · staged                    260
    ...
  Lore · 1,610 of 1,800
    The locked-letter custom — priority 60             520
    ...
```

The unified output view: what went into the prompt, in injection order,
with per-row token cost. A hairline under each row joins its name to its
figure.

**Structural floor grouping.** The structural section sums
`prompt_buffer_tokens` plus every row in `structural_floor` and renders
up to seven groups in fixed order, omitting any `structural_floor` group
with zero rows:

1. **Recent buffer** — from the top-level `prompt_buffer_tokens` scalar
   (non-expandable, no entry count; see
   [`probe.md → Prompt buffer cost`](../../../memory/probe.md#what-gets-captured--light-mode-default)).
2. **Active+in-scene entities** (`source === 'scene_entity'`) —
   expandable list of `display_name` and `tokens`.
3. **Their factions** (`source === 'scene_faction'`) — expandable list.
4. **Current location** (`source === 'current_location'`) — singleton
   row, with the place's name.
5. **Held and loose items** (`source === 'held_item'` followed by
   `source === 'loose_item'`, preserving capture order within each) —
   one combined group showing a `held` / `loose` count breakdown when
   collapsed and a per-item `held` or `loose` tag when expanded.
6. **Active threads** (`source === 'active_thread'`) — expandable list.
7. **Always-injected** (`source === 'always'`) — `injection_mode='always'`
   entities, lore, and threads; expanding shows each row's `display_name`,
   a kind tag (`entity` / `lore` / `thread` from `target_kind`) and
   `tokens`.

Every floor row renders its capture-time `display_name` directly from
the payload rather than joining live tables, so renamed, deleted, or
cross-branch rows stay readable. When `keyword_injections` holds seated
rows (`keywordRetrieval.mode === 'inject'`), a `Keyword matches`
subsection renders between Always sent and Retrieved (omitted when empty),
each row with its kind tag and the terms that matched. Their tokens are
already in their type's figure, whose header names the share
(`Entities · 990 of 1,200, 130 of it keyword matches`), so the top total
line counts them once. On a failed capture a type that was never ranked
has no figure: its matches are listed, and no total holds their tokens.

A ranked type with no ranked row seated says `Nothing seated`, or
`Keyword matches alone` when keyword matches are all it seated.

The entry's own
[token panel](../../patterns/entry-card.md#token-panel) is the
coarser view of the same prompt, on every turn: the whole of it by
section, instructions and Places included, priced as rendered, where
this tab prices each floor and retrieved row as captured.

## Simulate mode

`Simulate` keeps the capture's tabs, shows the re-ranked result in the
same tables, and adds a panel of values:

```
┌───────────────────────────────────────────────────────────────────────┐
│ ch. 4 · entry #46 → · main · 22 Dec 14:22:07 · light · 97 KB · 92c41f │
│ "Aria reaches for the locked drawer, hesitates, and looks…"           │
│ [Done]   Story Settings · Memory                                      │
├───────────────────────────────────────────────────────────────────────┤
│ +0 seated · −2 dropped · 0 changed                                    │ ← diff line
│ Selected │ Queries │ Entities │ Lore │ Happenings │ …                 │
├──────────────────────────────────────────────────────┬────────────────┤
│ [Changes only] [All] [Seated] …                      │ Budgets        │
│                                                      │ Entities [700]↶│
│ Name        result           score   rank            │ Lore    [1800] │
│ ──────────────────────────────────────────           │ …              │
│ Maelis      over budget       0.47      3            │ Threshold      │
│             DROPPED                                  │ Lowest  [0.15] │
│ The crypt   over budget       0.40      4            │                │
│             DROPPED                                  │                │
└──────────────────────────────────────────────────────┴────────────────┘
```

It opens on the captured values, so it starts with no differences and
with `Changes only` picked. The edits are the hub's own view state, as a
filter is: they stay through a switch of the hub's tab and after leaving
the hub, and none is ever saved to the story. `Done` returns to inspect
and discards them, as Back does. So does whatever closes the capture or
moves the hub's selection, and opening a capture, this one included,
always lands on inspect with no edits. Leaving turns `Changes only` into
`All`, since inspect has no such filter, and keeps any other filter.

The header keeps its pointer line and the action's first words. The
settings line isn't shown: what changed since the capture changes nothing
here, where a run takes the captured values and the edits. The row of
actions holds `Done`, a link to Story Settings · Memory and, on phone,
`Values ↑`; `Export` and `Delete` belong to inspect. When the hub comes
back to a capture left in simulate, the row holds `Done` alone until the
capture has been read again, or when that read fails. One found
unreadable then drops the edits and shows
[its own state](#capture-cards), with `Delete`.

A result stands where inspect draws the capture:

- **The score tables** list the simulated rows in their new order, marked
  as below. The funnel line reads the simulated figures against the edited
  budget. A type can use more than its budget here, though a capture never
  does: keyword matches keep their seats when an edit puts the budget
  under them, so the line can read `17 of 1 tokens`. It is drawn as it is.
- **A row's Sheet** works the simulated score step by step, under the
  edited values. It doesn't repeat the captured steps: the row it opens
  from has the earlier score and rank where they moved. A row the edit
  brings into the ranking has a rank and a diversity step there, over its
  captured text and cost. One the edit pushes out has neither step nor
  rank, and keeps them too.
- **`Selected`** lists what the simulated prompt would hold, with no mark
  on what joined or left. In place of the rows of a type the capture can't
  simulate it says "Can't be simulated under this edit. Its own section
  says why.", and that type's seated keyword matches leave the
  `Keyword matches` list with it. The type's figures and both totals draw
  as `–`, spoken "not simulated": a sum never leaves a type out. The rows,
  figures and totals can follow a new result a moment later, always
  together, so that seating hundreds of rows doesn't hold up typing.
  `Done` puts the captured ones back at once.
- **`Queries`** doesn't change: no value here moves a similarity.

### Why single-table-with-diffs and not side-by-side

Two parallel tables (captured | simulated) don't fit: a score table runs
8 to 16 columns, and two of them beside the panel exceed a desktop
container before any column gets readable padding. One table with inline
marks carries the same comparison:

- **Score cell:** the simulated score with `▲` or `▼`, and `was 0.91` on a
  second line, when the two scores differ as shown. A change too small to
  show gets neither.
- **Result cell:** the simulated result, with a word on a second line when
  the row changed: `NEW` or `DROPPED` when its seat flipped, `CHANGED` for
  any other change.
- **Rank cell:** `was 5` on a second line when the rank moved. A row the
  edit cuts before ranking has it under an empty rank; one the edit brings
  into the ranking had no rank, so it has no `was`.
- **Row tint:** the success fill at 12 % for a newly seated row, the
  danger fill for a newly dropped one, the warning fill for any other
  change. It covers the fixed name cell too, over the table's own surface,
  so nothing shows through as the cells scroll. A tinted row is in primary
  text throughout ([contrast](../../foundations/color.md#contrast-targets)):
  its result has no colour of its own, it is never muted, and `was` is
  primary text at the table's size, not faint.

The words carry the meaning without the colour, and a row's spoken name
says them too: new, dropped or changed, its earlier score and its earlier
rank. For a row the edit cuts that is `was rank 5`: with no rank before it,
`was 5` would read as the earlier score. To hold the second line every
row is 44 px high while simulating, at any width, so a wide table shows
about a third fewer rows than in inspect.

**What counts as a change.** A row is newly seated or newly dropped when
its seat flipped. It is changed when its seat didn't and its result, its
score as shown, or its `rev.` mark did. The tint, the word, `Changes only`
and the diff line all read this one rule. A moved rank is marked and not
counted: one row that falls far moves every row it passes, and counting
those would bury the few that matter.

What's lost is scanning two unchanged values side by side, which isn't
what tuners do.

### Diff line

One plain line of text above the tabs: rows newly seated, rows newly
dropped and rows changed across the whole capture, by the rule above,
then the types the capture can't fully answer, in words:
"Approximate: Happenings", "Can't simulate: Chapter summaries". On a
narrow screen it breaks between these parts, and inside only one longer
than the line. Once the capture has been read it is there for as long as
it is simulated, unless something stands in its place: the notice over a
[captured budget that can't be used](#values-panel), or the words for a
capture [found damaged at `Simulate`](#when-a-result-isnt-exact). A
screen reader hears whichever of the three stands there, as it comes
under an open capture and as it changes. What already stands there as
the capture is drawn, on a return to one left in simulate, isn't
announced.

With nothing edited, and only then, it reads "No differences. These are
the captured values." An edit that moves nothing shows its three zeros.
A type that can't be simulated counts nothing, since it has no rows to
compare; an approximate one's rows count.

While a [value is bad](#values-panel) the line says that what stands under
it isn't the answer to it: after the counts and the types, "A value can't
be used, so this is an earlier result.", or with no edit applied yet, in
place of the no-edit sentence, "A value can't be used. These are the
captured values."

`Changes only` is the default filter while simulating: a single edit
moves a handful of rows out of hundreds. With nothing to list it says why,
and never as a filter without a match:

- "Nothing is edited. Change a value to see what moves."
- "No result to show: a value can't be used.", when a bad value is the
  first edit.
- "The edit changes no seat, result or score in this type."
- In an approximate type, "No ranked row changed, but this result still
  uses the captured chapters." on Happenings; on Entities and Lore it ends
  in "the captured keyword seats."

An empty pool still says there was nothing to rank.

### Values panel

A column beside the open section on desktop and tablet, under the tabs
and the diff line; a Sheet on phone. The column scrolls on its own and
stays through a change of section. It is drawn on the section's right but
comes before it in the tree, so that on web the keyboard reaches it
without passing every row.

- **Any capture:** the five budgets and the minimum score.
- **A deep capture adds:** the four query weights (user action, scene
  digest, last summary, asked-for queries), decay per chapter (entities,
  happenings, threads), the keyword, matched-chapter and lore-priority
  boosts, the similarity that revives a row, and diversity.
- **On a light capture** one line stands in for those: "Weights, decay,
  boosts, revival and diversity need a deep capture." Where the box can be
  ticked, which takes an app that
  [offers `Deep`](#from-reader-composer) and this story's probe switched
  on, it adds "Tick Deep beside Send before the next turn." The panel
  draws no disabled inputs.

Each input stands on its label's line at every width. That leaves the
[stacked form row](../../patterns/forms.md#form-rows--stacked-on-narrow-container),
which would make the panel about a third taller. On phone an input, and
in the native app the area that takes a tap on `↶`, is at least 44 px high
at every density, the
[touch floor](../../foundations/mobile/touch.md#touch-target-floor-on-phone).

The weights are relative: the ranker divides by the total of the queries
present, so editing one never moves another. Diversity runs against its
name: it is the share a row's own score keeps (`λ_div`), so 1 turns the
diversity step off and a lower value spreads the picks more.

Each edited value is tinted and has a `↶` back to the captured one.
`Use current budgets` fills in the story's five. It shows only when they
differ from the captured ones, and not when the story's settings can't be
read. The tables answer once nothing has changed for 250 ms, so a
half-typed budget isn't run.

**Ranges.**

| Value                               | Takes                     |
| ----------------------------------- | ------------------------- |
| A budget                            | a whole number, 0 or more |
| Lowest score, revive from           | 0 to 1                    |
| A query weight                      | 0 to 100                  |
| Decay, keyword match, lore priority | 0 to 10                   |
| Matched chapter                     | 1 to 10                   |
| Diversity (1 = none)                | above 0 and at most 1     |

A value out of range marks its input. So does an empty field, text that
isn't a number, and a fraction where a whole number is wanted. Every such
input is marked at once, each with its range under its label. The range
is in the input's own row, so that on phone the keyboard never hides it
while the input shows. On a deep capture, when
every query it has would weigh 0, their weights are marked too, with one
line that one of them has to be above 0: every row's similarities would
blend to 0, so only a keyword match would still score and there is nothing
to rank by.

**While any value is bad** nothing is applied, the good edits beside it
included: the tables, the marks and the counts keep the result already
shown. The [diff line](#diff-line) says so after the same 250 ms, and not
on the keystroke. Once every value is good the pause starts again, and the
sentence goes with the next result. After a switch of the hub's tab with a
value still bad, the tables open on the last edit whose every value was in
range.

**A captured value is marked only when the ranker would refuse it,** never
for the panel's own ranges. In a stored capture that is a budget that
isn't a number or is below 0, and it refuses the very first result, with
nothing edited. No earlier result stands then: the tables list every
captured row, unmarked, the input is marked, and a notice in the diff
line's place names the budget: "Budgets · Lore: the capture holds no
budget here that the ranker can use, so there is no result to compare.
Enter a whole number of 0 or more." On phone, with the panel closed, the
only words that say so are that notice's. With several such budgets it
names one that still needs mending. Once each is mended the first result
appears, or, while another value is bad, the diff line takes the notice's
place.

### When a result isn't exact

A capture can't answer every edit
([`memory/probe.md → Simulatable parameters`](../../../memory/probe.md#simulatable-parameters)).
The affected type says so on its tab, in the diff line and in a notice,
which opens with "Approximate." or "Can't simulate." in heavier type. One
edit can mark several types and refuse several, so each sentence is
written from the whole result:

- **Approximate** (`≈`) — the result is shown, with the reason above its
  table:
  - "This turn had keyword matches. How many of them get a seat depends on
    the budget, and the capture can't recompute that." A budget edit on a
    type with keyword matches; the other of entities and lore too, when
    keyword cascading was on with a depth of 2 or more.
  - "The edit changes which chapters are selected, and those decide which
    happenings are boosted. This result still uses the captured chapters."
    On Happenings.
  - "Which chapters this edit would select isn't known, and those decide
    which happenings are boosted. This result uses the captured chapters."
    On Happenings, when Chapters can't be simulated.
- **Can't simulate** (`✕`) — no result for this type: "The edit could
  bring in a row that was cut before ranking, and such a row is stored
  without its text or token cost." A row brought in that ends
  `below threshold` needs no cost, so it refuses nothing and is listed
  like any other. The notice stands in place of the funnel line, the
  filters and the table, with the type's
  [`Captured matches`](#per-type-tabs-entities--lore--happenings--threads--chapter-summaries)
  kept under it. It goes on with what holds of the other types:
  - With others refused too it names them: "Also can't be simulated:
    Happenings."
  - With Chapters refused and Happenings not: "Happenings still uses the
    captured chapters.", and Happenings shows as approximate for that
    reason.
  - "The other types' results are exact.", of the types these two
    sentences leave. It isn't said when none is left, or when one of them
    is approximate.

**Damage that shows only here.** A row the unpack doesn't prove can still
fail a simulation. The words are the damaged capture's, "Unreadable: this
capture is damaged", under the header, in place of the diff line, the tabs
and the panel, with no partial result. This isn't the
[unreadable card's](#capture-cards) state: `Done` and the link to Story
Settings · Memory stay, without `Values ↑`, and `Done` leads back to an
inspect that reads as it did.

### Nothing here changes the story

Only the five budgets are story settings, and `Story Settings · Memory`
links to them. Every other value is the app's own and has no setting in
v1 ([parked](../../../parked.md#tier-2-retrieval-ranker-knob-tuning-surface));
those are what the
[retrieval tuning pass](../../../followups.md#tuning-and-play-testing)
settles, in code.

There is no "apply". One turn isn't representative, and the panel says so
above its values: "Try an edit on several captures. One turn isn't enough
to judge it." The Memory tab is also where a budget shows the room it has
left.

A cross-capture view is out of scope for v1
([`memory/probe.md → Cross-capture aggregation`](../../../memory/probe.md#cross-capture-aggregation--out-of-scope-for-v1)).

## Mobile expression

The probe is desktop-primary; phone is there so the user isn't locked
out.

- **Capture list** — the same cards. The filter row stacks: the branch
  picker and the sort first, the filters and `Clear all captures` second.
- **Capture detail** — the seven tabs become a Select on tablet and phone
  per the [Tabs pattern](../../patterns/tabs.md#tab-strip-overflow-rule),
  whose options name a type marked `approximate` or `can't simulate` in
  words.
- **Score tables** scroll sideways inside their own container and never
  reflow into cards. Name, result and score fit without scrolling.
- **Simulate** — the values panel moves into a Sheet, 60 % tall, opened by
  `Values ↑` in the header. Its heading repeats the diff line's three
  counts, on a line of their own under the title: the Sheet's scrim dims
  the line at all times, and with the keyboard up the Sheet rises over it.
  The heading shows none until an edit is applied, and always keeps the
  line's room, so the inputs don't move as the counts come. While a value
  is bad it keeps the earlier result's counts, and only the line behind the
  Sheet says so. The Sheet closes when the window or a foldable leaves
  phone width, and
  [stays closed](../../foundations/mobile/collapse.md#state-preservation-on-reflow)
  after.

## Entry points

### From reader-composer

A per-entry probe action, in the entry's action cluster, visible only
while the app's gate and the story's switch are both on; hidden, not
greyed, otherwise. The reader is the daily-use surface, so the probe stays
out of the way of users who don't tune.

On either half of a turn it opens the hub on the capture behind the
standing reply: the one that reply's own run wrote. That holds across
branches, so a turn from before a fork opens the parent branch's capture,
and the hub's selection moves to that branch. While the reply is still
being written it opens the newest capture taken for that user action.
The capture is titled by its own entry, the user action it answers,
whichever half was pressed.

With no such capture the tab says **No capture for this turn**, "The
probe was off when it ran, its capture was replaced at the cap or
deleted, or it failed to save. A copied story or a new branch starts with
none.", with `Show all captures`, which shows the list under `All`. The
second sentence covers a turn that did write one: a copied story takes no
captures along, and on a fork a user action with no reply is looked for
on its own branch alone. The turn's own story and branch are selected,
and the top bar names the pressed entry ([Surfaces](#surfaces)).

The newest user action, while no reply answers it, can be pressed before
its capture exists. While its turn runs, the state says "This turn's
capture isn't written yet." in place of the reasons, and opens the
capture by itself once it is written, which a screen reader is told. That
holds for a turn that fails too: its user action is gone then, and its
capture is titled by that entry's number all the same.

**Deep.** A small `Deep` checkbox beside Send, shown under the same two
switches, captures the next turn in
[deep mode](../../../memory/probe.md#deep-mode-per-capture-opt-in). It
belongs to the branch it was ticked on. It clears once a deep capture of
a successful retrieval is saved: a turn whose retrieval fails leaves it
ticked for the next try. A regenerate counts as the next turn.

It is disabled whenever Send is held, and gives Send's reason: whatever
holds the generation gate (a turn, a memory update, a chapter close), or
an embedder swap that isn't finished. While the story is still loading it
isn't drawn yet. An empty draft or a missing lead doesn't disable it,
since the request outlives both. While `Cancel` stands in Send's place
the box stays drawn.

A deep capture holds up the turn while it is written, about 0.03 s on
desktop ([`probe.md → Capture cost`](../../../memory/probe.md#capture-cost)).
On an Android phone neither that nor what opening one costs is measured
yet, and until both are the Android app doesn't offer the checkbox.

### From Story Settings · Memory · Probe

The section holds the story's switch, the capture stats, `Open probe`,
which opens the hub on this tab with this story selected, on the list
whatever the tab had open, and `Clear all captures`. See
[`story-settings.md → Probe`](../story-settings/story-settings.md#probe).

The tab's own links to Story Settings return to that story's Story
Settings when it is already beneath the hub, and push it otherwise.

### From the Diagnostics Hub

The first tab, and the one the hub opens on when it has no stored tab.
Its badge counts the selected branch's captures, in the neutral tone.

## Edge cases

### Branch fork while the probe is on

The fork starts with no captures; the parent keeps its own. Any branch's
capture can be inspected and simulated whatever branch the story is on:
both read only the capture.

### Embedding model swap mid-tuning

A capture stays valid for inspection and simulation after a swap: its
similarities are numbers, and a deep capture's vectors are compared only
with each other. The settings line names the model it ran under and the
current one.

### Diagnostics off

With the app's gate off the hub shows its own
[master-off state](../diagnostics/diagnostics.md#empty-states), so no
capture can be opened. None is deleted: they are there when the gate is
back on, and Story Settings · Memory still counts and clears them.

### Failed retrieval capture

A capture with a non-null `failure_reason` (`init`, `call`, or
`unexpected`) renders a red notice above every tab's content: the reason
label (`Embedder init`, `Embedder call`, or `Unexpected fault`), the
stage display label (the map under [Capture cards](#capture-cards)), the
verbatim `failure_detail`, wrapping as needed, and what was captured
before it:

```
Retrieval failed at capture time.
Unexpected fault at KNN & pools: SQLITE_BUSY: database is locked
Captured before it failed: what is always sent, the queries, and the keyword scan text.
```

The last line names what the tabs have to show and nothing else; with
nothing it reads "Nothing was captured before it failed." In `Selected`
and `Queries`, and for a type that was never ranked, the notice is whole
and scrolls with the tab. Above a score table it takes at most a third of
the tab's height and scrolls inside itself, so a long detail leaves the
table its rows. On a short screen it
[gives way before the table does](#per-type-tabs-entities--lore--happenings--threads--chapter-summaries).

Tabs render whatever partial data exists
([`memory/probe.md → Failed captures`](../../../memory/probe.md#failed-captures)):

- nothing for a failure at `resolve`;
- the recent buffer and the keyword scan text from `sync` on, and at
  `pre_read` each whose read had finished;
- what is always sent, if it was built, at `floor_queries`, and with the
  query texts from `query_embed` on;
- keyword matches, seated and cut, from `happenings_pool` on, and at
  `rank_chapters` if the matching had finished;
- ranked chapters when `happenings_pool` or `rank_all` failed, and all
  five types when the fault came after the ranking.

`Selected` then totals the always-sent part alone and says nothing was
retrieved, unless a type was ranked. When the pass failed before that part
was built, it leaves the total out, and the recent buffer, if it was read,
stands alone: its tokens are not the part's. `Simulate` is disabled for every
failed capture, with the reason. The notice offers no embedder fix in v1,
whatever the reason, and the settings line stays hidden.

### Capture write failure

A capture that fails to save never fails its turn. The probe tab and
Story Settings · Memory both show how many in a row have failed for the
story: "The last 3 captures couldn't be saved. The Logs tab has the
errors.", or for one, "The last capture couldn't be saved. The Logs tab
has the errors." In the probe tab `Logs` is a link that opens that tab; in
Story Settings it is plain text. The count is kept in memory: the next
capture that saves clears it, and so does a restart.

### A capture deleted while it is open

At the cap, a turn running beneath the hub can replace the capture being
read. It stays open and readable for as long as it stays on screen; Back
returns to a list without it. When the tab comes back to it after that,
from another of the hub's tabs, from a screen above the hub, or in a hub
opened again, its row is gone and the list shows instead.

Its own `Delete` returns to the list too, once the capture is deleted. A
delete that fails leaves it open.

### Export format

Exported capture is a JSON file:

```
{
  "version": 1,
  "id": "...",
  "branch_id": "...",
  "captured_at": 1746792120000,
  "payload": { /* the capture, unpacked: probe.md → What gets captured */ }
}
```

It includes prose (the keyword scan text, which holds the latest entries
word for word, display fields, query texts, the rows' priced text, in a
deep capture the cut rows' too) and, for a
failed retrieval, the error's text, which can name a local path or a
provider's address. The confirm says so, in one text for every capture:
"It holds prose from the turn: the latest entries' text, the queries, the
text of the rows that were ranked (in a deep capture, of the cut ones
too), and, if retrieval failed, its error. Read it before you share
it."

Import is not in v1 — the export shape is for sharing /
support / archiving, not for re-running on a different machine.
