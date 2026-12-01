# Memory probe

**Wireframe:** [`memory-probe.html`](./memory-probe.html) — interactive

Power-user diagnostic surface for inspecting per-turn retrieval state
and re-tuning ranker parameters against captured state. Embedding-
mode only; gated behind a two-level toggle (App Settings · Diagnostics
master gate + Story Settings · Memory · Probe). Off by default.

The capture model and simulator math contract live in
[`docs/memory/probe.md`](../../../memory/probe.md). This doc owns the
screen UX.

Cross-cutting patterns this screen consumes:

- [`patterns/chips.md`](../../patterns/chips.md) — filter chips
  in the capture-list filter row.
- [`patterns/forms.md → Select primitive`](../../patterns/forms.md#select-primitive)
  — sort dropdown + branch dropdown.
- [`patterns/lists.md`](../../patterns/lists.md) — large capture
  table virtualization + empty / no-results states.
- [`patterns/alert-dialog.md`](../../patterns/alert-dialog.md) —
  `Clear all captures` destructive confirm.

Cross-refs:

- [`memory/probe.md`](../../../memory/probe.md) — capture model,
  simulator contract, schema delta.
- [`memory/retrieval.md → The ranker`](../../../memory/retrieval.md#the-ranker)
  — terminology (`sim_blend`, `recency_factor`, `kw_boost`,
  `pin_signal`, `chapter_boost`, MMR, budget-fill) the probe
  surfaces.
- [`memory/edge-cases.md → v1 limitations`](../../../memory/edge-cases.md#v1-limitations)
  — probe was previously parked; this design lands it.
- [Edit restrictions during in-flight generation](../../principles.md#edit-restrictions-during-in-flight-generation)
  — applies to "Apply to story settings" from the simulator.
- [`reader-composer.md`](../reader-composer/reader-composer.md) —
  per-turn probe entry point lives there.
- [`app-settings.md`](../app-settings/app-settings.md) — diagnostics
  master gate under the Diagnostics tab governs probe writes.
- [`story-settings.md`](../story-settings/story-settings.md) — per-
  story Probe activation + capture-list entry point in Memory tab.

## Surfaces

The screen has three modes, navigated within one route:

- **Capture list** — default landing view. Browse and filter
  captures for the current story / branch.
- **Inspect** — a single capture opened for read-only viewing.
- **Simulate** — same capture, side-by-side with a re-run under
  edited parameters.

Inspect and simulate share the capture-detail layout; simulate
augments it with a param panel and diff highlighting.

## Capture list

```
┌──────────────────────────────────────────────────────────────┐
│ <story> / Memory probe          [status][actions][⛭][←]      │ ← top bar
├──────────────────────────────────────────────────────────────┤
│ Probe mode: ON · 47 / 100 captures · 12.4 MB                 │ ← status strip
│ Branch: [main ▾]   Sort: [recency ▾]   [⟳]   [clear all]     │ ← filter row
├──────────────────────────────────────────────────────────────┤
│ Captures                                                      │
│  ┌──────────────────────────────────────────────────────┐    │
│  │ ch.4 · turn 87 · 2026-05-09 14:22 · light · 42 KB    │    │
│  │ 12 entities · 5 lore · 8 happenings · 2 threads · 1 cs│    │
│  │ 1840 / 1800 budget · 3 over-budget skipped            │    │
│  └──────────────────────────────────────────────────────┘    │
│  ┌──────────────────────────────────────────────────────┐    │
│  │ ch.4 · turn 86 · ...                                  │    │
│  │ ...                                                   │    │
│  └──────────────────────────────────────────────────────┘    │
│  ...                                                          │
└──────────────────────────────────────────────────────────────┘
```

### Status strip

Shows current state of the probe-mode toggles plus storage usage.
Click → opens Story Settings · Memory · Probe.

States:

- `Probe mode: ON · N / 100 captures · X MB` — both toggles on,
  captures accumulating.
- `Probe mode: OFF (story) · N existing captures · X MB` — app-
  level on, story-level off. Captures stop; existing inspectable.
- `Probe mode: OFF (app) · N existing captures · X MB` — app-level
  off. Same behavior; click → opens App Settings · Diagnostics.
- `Probe mode never on · no captures` — never enabled. Empty state
  with link to enable.

### Filter row

- **Branch dropdown** — defaults to current branch. Select a
  different branch to see captures from that branch (read-only;
  simulate stays disabled until the user switches branches).
- **Sort** — recency (default), tokens used, drop count, capture
  size, capture age.
- **Refresh** — re-reads the captures list. Useful if a turn just
  landed and the list hasn't auto-updated.
- **Clear all** — destructive. Confirm dialog: "Delete all N
  captures for this story? Cannot be undone." On confirm, deletes
  all captures across all branches of this story.

### Capture cards

One card per capture. Compact summary so users can scan for
"the turn where retrieval went weird":

- Pointer line: `ch.<n> · turn <m> · <timestamp> · <mode> · <size>`
- Selection summary: per-type counts in fixed order (entities,
  lore, happenings, threads, chapter summaries).
- Budget line: total tokens used / total budget across all per-type
  pools, plus a tail noting drop counts ("3 over-budget skipped").

Card states:

- **Default** — clickable, hover lifts.
- **Failed capture** — red left-edge accent, replaces the budget
  line with a single truncated line showing reason, stage, and
  detail:
  - `init` → `Failed (embedder init · <stage>): <detail>`
  - `call` → `Failed (embedder call · <stage>): <detail>`
  - `unexpected` → `Failed (unexpected · <stage>): <detail>`
    Stage display labels map 1:1 from `CaptureFailureStage`
    ([`memory/probe.md → Failed captures`](../../../memory/probe.md#failed-captures)):
    `embedder config` (`resolve`), `pre-pass read` (`pre_read`),
    `embedding sync` (`sync`), `source load` (`source_load`),
    `floor & queries` (`floor_queries`), `query embed`
    (`query_embed`), `KNN & pools` (`knn`), `chapter rank`
    (`rank_chapters`), `happenings pool` (`happenings_pool`),
    `ranking` (`rank_all`).
- **Deep capture** — small `deep` badge after the mode marker.
- **From other branch** — gray dim, branch pill `(branch: <name>)`
  in pointer line; clicking opens read-only inspect with a "switch
  to branch X to simulate" CTA.

Click → opens inspect for that capture.

### Empty states

- **Probe mode just enabled, no captures yet:**
  "Probe mode is on but no captures yet. Generate the next turn to
  capture." Link to reader.
- **Probe mode off, no historical captures:**
  "Probe mode is off. Captured turns will appear here when enabled."
  - Activate button (toggles story-level on; app-level on if needed,
    with a confirm explaining both gates).
- **Filtered out by branch:** "No captures for branch X", with a
  link to the current-branch view.

## Capture detail (inspect mode)

```
┌───────────────────────────────────────────────────────────────┐
│ <story> / Memory probe / ch.4 · turn 87  [status][⛭][←]      │ ← top bar
├───────────────────────────────────────────────────────────────┤
│ ch.4 · turn 87 · 2026-05-09 14:22 · light                     │ ← header strip
│ branch: main · entry: e_2876 [→ open in reader]               │
│ ⚠ params differ from current story · 3 changes [▾]            │ ← drift badge
│ [Simulate] [Re-capture] [Export] [Delete capture]             │ ← actions
├───────────────────────────────────────────────────────────────┤
│ Tabs: Queries | Entities | Lore | Happenings | Threads | CS | Selected │
├───────────────────────────────────────────────────────────────┤
│                                                                │
│  (selected tab content, scrolls)                              │
│                                                                │
└───────────────────────────────────────────────────────────────┘
```

### Header strip

- Pointer line: chapter / turn / timestamp / capture mode.
- Branch and entry id; entry id is a deep link that opens the
  reader scrolled to that entry.
- **Drift badge** — only shown when captured params differ from
  current story params. Expandable: shows the diff (param name,
  captured value, current value). Inspect mode treats captured
  params as the live state being inspected.
- Action buttons:
  - **Simulate** — switch to simulate mode (see below).
  - **Re-capture** — re-runs the retrieval pass against the current
    story state under current params, writes a new capture
    pointing at the same `target_entry_id`. Useful for "is this
    still missing X under current params?" Costs a fresh embed of
    each present query — one to six of the three to six the capture
    stored (~20-100 ms local each; ~50-300 ms provider). Does
    NOT regenerate the prose turn.
  - **Export** — downloads the capture as a JSON blob (gzipped
    payload + metadata). Includes prose snippets — user is
    responsible for redaction before sharing.
  - **Delete capture** — removes this capture only; confirm dialog.

### Tabs

Seven tabs. Default to **Selected** when arriving fresh — that's
the "what actually got injected" view, the most common entry
question. Switching to a per-type tab drills into the ranker
mechanics.

#### Queries tab

```
Q1 — User action                       embedded · 18 tokens
┌─────────────────────────────────────────────────────┐
│ "Aria reaches for the locked drawer, hesitates,..." │
└─────────────────────────────────────────────────────┘
[copy]  cosine histogram (deep mode only) ▁▂▅▇▆▃▁

Q2 — Structural digest                 embedded · 28 tokens
┌─────────────────────────────────────────────────────┐
│ "Aria, Kael, the study. Active threads: the locked  │
│  letter, betrayal arc. Era: Reform."                │
└─────────────────────────────────────────────────────┘
sources: scene=2 entities · location=the_study ·
         threads=2 active
[copy]  histogram ▁▂▄▆▇▆▄▂

Q3 — Piggyback summary                 embedded · 21 tokens
┌─────────────────────────────────────────────────────┐
│ "Aria found the diary open to page seven and hid    │
│  it from Kael."                                     │
└─────────────────────────────────────────────────────┘
written by: piggyback tagged block
[copy]  histogram ▁▃▆▇▅▂▁

Q4 — Classifier-emitted                2 of 3 · 19 tokens
┌─────────────────────────────────────────────────────────────────────────┐
│ 1  "House Eldrin's history and its sigil"                               │
│    redundancy 0.10 · 1 of 10 top-K already seated                       │
│ 2  "who else has read the diary"                                        │
│    ⚠ redundancy 0.80 · 8 of 10 top-K already seated — spent weight on   │
│      rows the turn already had                                          │
└─────────────────────────────────────────────────────────────────────────┘
[copy]  histograms ▁▂▅▇▆▂▁ · ▇▆▂▁▁▁▁
```

One block per live query — between one and six, since
[the stack is variable-length](../../../memory/retrieval.md#query-construction--the-query-stack).
An absent slot renders as a muted "not present this turn" row rather
than being omitted, so a reader can tell "the model emitted no
summary" from "the panel forgot to draw it." Each present block shows
full text, token count, copy button, and (in deep mode) a tiny
cosine-similarity histogram across the candidate pool — useful for
spotting "this query had no high-sim hits anywhere."

The Q2 source breakdown lists which structural fields fed the
template (sceneEntities count, location, active thread count).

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
  `redundancy ≥ 0.60`: renders in amber warning tone (`--diff-mod`)
  with a leading `⚠`,
  `⚠ redundancy <ratio.toFixed(2)> · <matched> of <k> top-K already seated — spent weight on rows the turn already had`.
  (`redundancy` excludes rows seated by `keywordRetrieval.mode === 'inject'`,
  so `0.60` stays a conservative warn floor under both modes.)
- **`invalid`** — any domain or slot violation: half-null pair,
  `redundancy` outside `[0, 1]`, `redundancy_k` non-integer / `< 1` /
  `> REDUNDANCY_K`, non-integer implied numerator (e.g. `0.5` over
  `k = 3`), or any non-null redundancy field on a fixed slot (Q1–Q3).
  Renders in danger tone (`--danger` on `--danger-bg`), distinct from
  amber `⚠`, never computing `"n of k"`, never clamping or rounding
  raw values (printed via `String(val)` with literal `null`), and
  never lighting the high-redundancy `⚠`:
  - Q4: `Out of range · redundancy <raw> · k <raw> (<reason>)` where
    `<reason>` is `incomplete pair`,
    `expected 0–1 over integer k in 1–10`, `expected ratio in 0–1`,
    `expected integer k in 1–10`, or
    `ratio does not match integer count for k`.
  - Q1–Q3: `Unexpected metric on <slot> · redundancy <raw> · k <raw>`.

#### Per-type tabs (Entities / Lore / Happenings / Threads / Chapter summaries)

Each tab follows the same shape, with type-specific score columns.

**Layout note — wide-table containment.** Score tables have 12-14
columns and easily exceed available width at narrower viewports
(phone tier, desktop simulate mode with the param panel taking
280 px). The table MUST live inside a per-table wrapper element
with `overflow-x: auto`; horizontal scroll stays scoped to the
table while the chrome (diff banner, funnel summary, filter chips,
tabs strip, top-bar) stays anchored. A bare `<table>` without the
wrapper lets the surrounding surface widen — the user scrolls
horizontally and the entire view slides off, banner included.

```
Funnel: pool 1248 → pre-filter 200 → MMR 18 → selected 12
Tokens: 1840 / 1800 budget · 3 over-budget skipped
Stale excluded from pool: 7

Filter: [all] [selected] [dropped] [bypassed] [stale]

┌──────────────────────────────────────────────────────────────────┐
│ Name      Sts Q1 Q2 Q3 Q4… blend rec pin kw byp score MMR result │
├──────────────────────────────────────────────────────────────────┤
│ Aria      ▣  .82 .91 .77 .81  .83  1.0 .90 .10  -    .85    1  ✓ │
│ Kael      ▣  .79 .85 .73 .78  .79  1.0 .80 .10  -    .81    2  ✓ │
│ the_study ⌂  .58 .76 .42 .57  .59  1.0  -  .00  -    .59    3  ✓ │
│ Vael      ◌  .61 .54 .38 .45  .51  .67  -  .10  -    .44    7  - │ ← pre-filtered
│ Maelis    ◌  .42 .38 .31 .35  .37  .55  -  .00  -    .20    -  ↓ │ ← below threshold
│ ...                                                              │
└──────────────────────────────────────────────────────────────────┘
```

Funnel summary — same numbers as the capture card, broken out per
type. Stale-row count below: rows that exist in metadata but didn't
make it into the vec0 pool.

Filter chips — narrow the table to a subset:

- **all** (default) — everything.
- **selected** — only rows that made it into injection.
- **dropped** — only rows that didn't make it, with the drop reason.
- **bypassed** — rows whose `bypass_triggered=1` (high-similarity
  revival).
- **stale** — rows with `embedding_stale=1` at capture (uncommon —
  most stale rows aren't even pool candidates, but the edge case
  where a row goes stale during a retrieval pass shows here).

Table columns vary by type:

- **Entities**: name, status, per-query sims, sim blend, recency,
  pin (status-derived), kw boost, bypass, score, MMR rank, result.
- **Lore**: title, priority, per-query sims, blend, kw boost, score,
  MMR rank, result.
- **Happenings**: title, chapter, per-query sims, blend, recency,
  pin (`decay_resistance`), kw boost, chapter boost, bypass, score,
  MMR rank, result.
- **Threads**: title, status, per-query sims, blend, recency, kw
  boost, score, MMR rank, result.
- **Chapter summaries**: chapter, title, per-query sims, blend, kw
  boost, score, MMR rank, result.

Result cell glyphs:

- `✓` selected (green)
- `-` pre-filtered (gray; tooltip: rank/pool size, "below pre-
  filter cut at 200")
- `⊘` MMR-deduped (gray; tooltip: "redundant with `<other row>`")
- `↓` below score threshold (gray; tooltip: "score 0.11 < 0.15")
- `⤴` over-budget (yellow; tooltip: "needs 380 tokens; 200
  remaining when scanned")
- `⤴⤴` candidate too large for type (red; tooltip: "needs 800
  tokens; type budget 500")
- `⚠` failed-capture marker (when failure occurred mid-type)

Click a row → opens a detail drawer with:

- Full row text (the candidate's display content, untruncated).
- Full score formula applied step-by-step (raw sims → blend →
  recency × pin → kw → chapter boost → bypass check → MMR drop /
  budget result).
- Deep-link button: "Open in World" / "Open in Plot" — jumps to
  the row's location in the relevant panel.

#### Selected tab

```
Total injected: 1840 + structural 2690 = 4530 tokens

Structural floor (fixed):
  ▸ Recent buffer ····················· 1820 tokens
  ▸ Active+in-scene entities (Aria, Kael) · 320 tokens
  ▸ Their factions (the Silver Hand) ···· 90 tokens
  ▸ Current location (the_study) ······· 110 tokens
  ▸ Held and loose items (2 held · 1 loose) · 60 tokens
  ▸ Active threads (2) ················ 150 tokens
  ▸ Always-injected (2) ··············· 140 tokens

Retrieved (per type, in injection order):
  Entities (1200 / 1200 budget):
    ▸ Vael — staged, retrieved off scene match ····· 280 tokens
    ▸ Maelis — staged, retrieved off scene match ··· 240 tokens
    ▸ ...
  Lore (1800 / 1800 budget):
    ▸ The locked-letter custom ····················· 320 tokens
    ▸ ...
  Happenings (1500 / 1500 budget):
    ▸ Kael's confession at chapter 2 ·············· 180 tokens
    ▸ ...
  Threads (400 / 400 budget):
    ▸ The betrayal arc ····························· 220 tokens
    ▸ ...
  Chapter summaries (300 / 300 budget):
    ▸ Chapter 2 — "The first letter" ·············· 210 tokens
```

The unified output view. Shows what actually went into the prompt
context, in injection order, with per-row token cost.

**Structural floor grouping.** The structural section sums
`prompt_buffer_tokens` plus every row in `structural_floor` and renders
up to seven groups in fixed order, omitting any `structural_floor` group
with zero rows:

1. **Recent buffer** — from the top-level `prompt_buffer_tokens` scalar
   (non-expandable, no entry count and no deep link; see
   [`probe.md → Prompt buffer cost`](../../../memory/probe.md#what-gets-captured--light-mode-default)).
2. **Active+in-scene entities** (`source === 'scene_entity'`) —
   expandable list of `display_name`, `tokens`, and deep link to World.
3. **Their factions** (`source === 'scene_faction'`) — expandable list
   with deep links to World.
4. **Current location** (`source === 'current_location'`) — singleton
   row with deep link to World.
5. **Held and loose items** (`source === 'held_item'` followed by
   `source === 'loose_item'`, preserving capture order within each) —
   one combined group showing a `held` / `loose` count breakdown when
   collapsed and a per-item `held` or `loose` tag when expanded, with
   deep links to World.
6. **Active threads** (`source === 'active_thread'`) — expandable list
   with deep links to Plot.
7. **Always-injected** (`source === 'always'`) — `injection_mode='always'`
   entities, lore, and threads; expanding shows each row's `display_name`,
   a kind tag (`entity` / `lore` / `thread` from `target_kind`), `tokens`,
   and deep link to World (`entity` / `lore`) or Plot (`thread`).

Every floor row renders its capture-time `display_name` directly from
the payload rather than joining live tables, so renamed, deleted, or
cross-branch rows stay readable; deep links resolve
`(branch_id, target_kind, target_id)` on click and flag/disable rows
deleted since capture. When `keyword_injections` holds seated rows
(`keywordRetrieval.mode === 'inject'`), a `Keyword-injected`
subsection renders between Structural floor and Retrieved (omitted when
empty) and adds its tokens to the top total line.

The entry's own
[token panel](../../patterns/entry-card.md#token-panel) is the
coarser view of the same prompt, on every turn: the whole of it by
section, instructions and Places included, priced as rendered, where
this tab prices each floor and retrieved row as captured.

This tab is the most common entry-point question's answer ("what
did the model see for this turn?"); putting it first in the tab
order would compete with the per-type tabs for "first read"
attention. Default-tab to **Selected**, but type tabs sit
immediately to the right of Queries so the diagnostic flow
(query → which candidates → why they ranked → what got injected)
reads left-to-right.

## Simulate mode

Toggling the **Simulate** action in the header switches the layout
to a single full-width score table with inline diff annotations,
plus a sticky parameter panel:

```
┌───────────────────────────────────────────────────────────────┐
│ <story> / Memory probe / ch.4 · turn 87 · SIMULATING          │
│ branch: main · entry: e_2876                                  │
│ +1 selected · -1 selected · 4 score deltas · 1 bypass change  │ ← diff banner
│ [Apply to story settings] [Save snapshot] [Cancel]            │
├──────────────────────────────────────────────────────────────┤
│ Tabs: Selected | Queries | Entities | Lore | ...              │
├──────────────────────────────────────────────┬────────────────┤
│ Filter: [changes only] [all] [selected] ...  │ Param panel    │
│                                              │ Query weights  │
│ Name      Sts Q1 Q2 Q3 Q4… BL rec pin kw ... │ w_action  ▢   │
│ ─────────────────────────────────────────    │ w_digest  ▢   │
│ Vael       ◌ .61 ... ...    ▲.45 was .44  ✓  │ w_summary ▢   │
│ Linde      ◌ .91 ... ...↗  ▲.07 was .05  ✓  │ w_direct  ▢   │
│ Cap. Roen  ◌ .40 ...        ▲.39 was .38  ✓ NEW │ λ_happen ▢ │
│ Sera       ◌ .29 ...        ▼.14 was .15  ↓ DROP│ ...        │
│ ...                                          │ Bypass         │
│                                              │ τ_revive  ▢   │
│                                              │ ...            │
└──────────────────────────────────────────────┴────────────────┘
```

### Why single-table-with-diffs and not side-by-side

Two parallel tables (captured | simulated) was the obvious framing
but doesn't fit. The score table runs 12-17 columns — it varies,
because the query stack does (name + status + one column per live
query + blend + recency + pin + kw + chapter
boost + bypass + final score + MMR rank + result). Two of those
side-by-side plus the 280-pixel parameter panel exceeds desktop
container width before any column gets readable padding. Phone tier
collapses to one or the other anyway.

A single table with inline annotations carries the same comparison
signal more compactly:

- **Score cell**: simulated value with `▲` or `▼` delta arrow plus
  a faint `was X.XX` tail for changed scores.
- **Result cell**: glyph for the new result, plus a `NEW` or `DROP`
  badge when the selection state itself flipped.
- **Row tinting**: green for newly-selected (`diff-add`), red for
  newly-dropped (`diff-rem`), yellow for score-only changes
  (`diff-mod`), blue for bypass-state changes (`diff-bypass`).

The "see them next to each other" intuition is preserved through
the per-row "was X.XX" annotation; the loss is the ability to scan
two unchanged values side-by-side, which isn't actually what tuners
do.

### Diff banner

Always visible above the type tabs. Counts changed cells across the
whole capture (added selections, removed selections, score moves,
bypass state changes). Each type tab repeats this banner scoped to
its own pool.

### Default filter — "changes only"

Filter chips in simulate mode default to `changes only`, hiding
unchanged rows. The remaining chips (`all`, `selected`, `dropped`,
`bypassed`, `stale`) work the same as inspect mode. The default
keeps the diff scannable — for a typical pool of hundreds of
candidates, only ~5-15 rows actually move under a single param
edit.

### Action buttons

- **Apply to story settings** — opens a confirm dialog showing the
  param diff vs current story settings ("These 4 params will change
  on this story"). On confirm, writes the simulated params to
  `stories.settings` and exits simulate mode (returning to inspect
  on the same capture, with the drift badge updated). **Disabled
  during in-flight generation** per
  [Edit restrictions during in-flight generation](../../principles.md#edit-restrictions-during-in-flight-generation)
  — the write would compete with the active pipeline for the
  single-writer gate; tooltip explains and routes to "wait for
  generation to finish."
- **Save snapshot** — persists the current simulator state
  alongside the parent capture (counts toward the FIFO cap as a
  separate row pointing at the parent). Useful for "I want to
  compare three different param sets against this capture later."
  Snapshots are inspect-only; they can't be re-simulated (would be
  simulating against a simulated state, a meaning-loss).
- **Cancel** — discards the simulator state, returns to inspect
  mode with no changes.

### Param panel

Sticky right-side column on desktop and tablet, slide-up sheet on
phone. Param groups in fixed order:

- **Query weights** — `w_action`, `w_digest`, `w_summary`,
  `w_direct`. Sum-to-one re-normalization across _present_ slots on
  edit (edit one, others rebalance). `w_direct` is pooled, not
  per-query.
- **Decay** — per-type `λ` (happenings, entities off-scene,
  threads). Lore and chapter-summary `λ` are 0 by design and not
  shown.
- **Boosts** — `kw_boost` magnitude, `chapter_boost` magnitude.
- **Bypass** — `τ_revive`.
- **Threshold** — `min_score_threshold`.
- **Budgets** — per-type token budgets (5 inputs).
- **MMR** — `λ_div`. **Disabled in light captures** with the
  explanation: "Light captures don't store candidate vectors.
  Recapture this turn with deep mode to tune MMR diversity."

Each param input shows:

- Current simulated value.
- A reset arrow ↶ that snaps the input back to the captured
  value. A header-level "Reset all to current story" button covers
  the bulk-revert case.
- Diff highlight: yellow background when the input differs from
  the captured value.

### Single-capture-only — explicit limitation

A simulator pass operates on one capture at a time. The intuition
"if this param helps on this turn, ship it" is the failure mode —
a single turn isn't representative. The recommended tuning workflow
(documented in the surface as a one-line hint above the param
panel):

> Simulate against multiple captures before applying. One turn's
> diff isn't enough signal.

If real signal shows users tune off a single capture and regret,
add a "saved snapshot per applied param-set" cross-capture
aggregate view. Parked until then — see
[`memory/probe.md → Cross-capture aggregation`](../../../memory/probe.md#cross-capture-aggregation--out-of-scope-for-v1).

## Mobile expression

Probe is desktop-primary. Phone-tier reflows:

- **Capture list** — card list (already cards on desktop; mobile
  uses the same shape with tighter padding). Filter row collapses
  to a two-row stack: branch / sort first, refresh / clear actions
  second.
- **Capture detail** — tabs become a horizontally-scrollable strip;
  per-type score tables overflow horizontally inside their column
  rather than reflowing into stacked cards (the dense numerical
  grid doesn't reduce well to phone width — accept the horizontal
  scroll).
- **Selected tab** — natural fit on phone; structural floor and
  per-type sections stack vertically.
- **Simulate mode** — same single-table layout as desktop. Diff
  banner stays above the table; the param panel collapses to a
  slide-up sheet (Sheet pattern, ~65 % height). An `Edit params ↑`
  button above the table opens the sheet; a close button inside
  the sheet header dismisses it.
- **Drift badge / failure banner** — wrap onto two lines on phone.

The mobile shape lets a user **inspect** comfortably (review
captures, see what fell off, read scores) and run a basic
simulation cycle (edit params in the sheet, see deltas in the
table). Power-users doing serious empirical tuning are expected on
desktop; the phone shape exists so the user isn't locked out, not
because it's the intended primary surface.

## Entry points

### From reader-composer

Per-entry "Probe this turn" affordance, only visible when Probe
mode is on at app + story level. Sits with the per-entry options
(rollback, regenerate). Click → opens this surface scoped to that
entry's capture (or the failure capture, or "no capture" state).

When Probe mode is off, the affordance is hidden — not greyed-out.
The reader is the daily-use surface; gating the probe behind dev
mode keeps it out of the way for users who don't tune.

If the entry has no capture (probe mode was off when it
generated), clicking "Probe this turn" lands on a stub state:
"No probe data — this turn was generated with probe mode off."
A `Re-run retrieval to capture now` button beneath it captures the
turn fresh under current params and lands the user on inspect.

Per-turn deep capture toggle: a small "deep" checkbox next to the
generation button when probe mode is on, off by default. Captures
the next turn in deep mode. Resets to off after one use — deep is
opt-in per-turn, not a sticky preference.

### From Story Settings · Memory · Probe

Sub-section under the existing Memory tab (alongside per-type
budgets, classifier cadence, etc.):

- Probe mode toggle (per-story).
- Capture stats: count, size, oldest / newest.
- "Open probe" button → capture list.
- "Clear all captures" button (destructive, confirm).

When the effective app-level gate (`app_settings.diagnostics.enabled` or
`__DEV__`) is off, the per-story toggle is disabled with a hint linking
to App Settings · Diagnostics.

### From App Settings · Diagnostics

The effective master diagnostics gate (`app_settings.diagnostics.enabled`
or `__DEV__`) governs probe writes alongside the rest of the diagnostics
layer (log sinks, http capture sinks, Actions-menu Hub entry). When the
gate is on, memory-probe captures accumulate; when it flips off,
in-memory ring buffers clear immediately, but persisted
`probe_captures` rows stay until explicitly cleared.

The Diagnostics panel surfaces:

- What the gate covers (probe captures plus the diagnostics layer).
- That capture adds per-turn cost (small).
- That existing probe captures persist when the gate is toggled off.
- Link to memory-probe screen (top-level, opens story-list and a
  probe-scope picker if no current story).

## Edge cases

### Branch fork while probe mode is on

The fork starts with no captures. Existing captures stay on their
branch. Switching back to the parent branch surfaces them as
before; switching to the fork shows an empty list (with the same
"no captures yet" empty state).

A capture from branch A can be **inspected** while on branch B
(read-only mode). Simulating is disabled. The drift badge upgrades
to a branch-mismatch warning: "This capture is from branch A.
Switch to branch A to simulate, or use this view for read-only
inspection." The "Open in reader" deep-link in the header switches
branches with a confirm.

### Embedding model swap mid-tuning

If the story's `embedding_model_id` changes after captures exist,
existing captures are still valid for inspection — captured `sim_*`
values are post-cosine numbers, not vector-space-dependent.
Simulation continues to work for everything except deep-mode
λ_div (the captured vectors are now in a stale space).

The drift badge surfaces the model mismatch alongside param drift:
"Captured under model X · current model is Y." Clicking opens
[Story Settings · Memory · Embedding model](../story-settings/story-settings.md).

### Probe mode disabled mid-session

App-level flag flips off:

- Capture writes stop immediately on the next turn.
- Existing captures stay inspectable.
- The reader's per-turn probe affordance hides on subsequent
  turns; existing captured turns retain their affordance.

Story-level flag flips off: same behavior, scoped to one story.

### Failed retrieval capture

A capture with a non-null `failure_reason` (`init`, `call`, or
`unexpected`) renders with a red banner at the top of inspect showing
the reason label (`Embedder init`, `Embedder call`, or `Unexpected
fault`), the stage display label (same 1:1 map as
[Capture cards](#capture-cards)), the verbatim `failure_detail`
(wrapping onto multiple lines as needed), and a partial-state summary
derived from populated payload fields:

```
⚠ Retrieval failed at capture time
Reason: Unexpected fault at KNN & pools — SQLITE_BUSY: database is locked
Captured state: floor & queries assembled · pools incomplete
```

Tabs render whatever partial data exists (e.g., `no partial state
reached` for failures at `resolve` / `pre_read` / `sync` /
`source_load`, queries populated at `query_embed`, or chapters ranked
when `happenings_pool` / `rank_all` failed). The `Simulate` button is
disabled for every `failure_reason !== null` capture; `Re-capture`
stays enabled. No embedder-remediation CTA is shown for `'unexpected'`
captures, and drift / branch-mismatch banners stay hidden on failed
captures (which also avoids showing a model-mismatch line when
`embedding_model_id` is `null` on a `resolve` failure).

### Capture write failure

If the in-transaction capture write fails while the turn proceeds,
the next inspect of that turn lands on the "no capture" stub. A
banner in Story Settings surfaces persistent failures: "Last 5
captures failed to write. Check disk space."

### Storage warnings

- At 80 / 100 captures: inline banner in capture list — "Approaching
  capture cap. Oldest captures will be evicted on the next turn."
- After eviction: brief toast on the capture list view next time
  it's opened — "Evicted N old capture(s) to make room."

### Re-capture vs original capture

Re-capture creates a new capture pointing at the same
`target_entry_id`. The capture list shows both; pointer line
distinguishes via timestamp + a small `recap` badge on the newer
one. Inspect on the original still shows captured-time params; the
re-capture shows current-time params. Simulate mode on the
re-capture works against current state.

### Export format

Exported capture is a JSON file:

```
{
  "version": 1,
  "branch_id": "...",
  "id": "...",
  "target_entry_id": "...",
  "captured_at": 1746792120000,
  "capture_mode": "light",
  "embedding_model_id": "...",
  "failure_reason": null,
  "payload": { /* the gzipped payload, decompressed; includes failure_stage and failure_detail */ }
}
```

Includes prose snippets (display fields, query texts, summary
extracts). The user is responsible for redaction before sharing.
A note in the export confirm dialog: "Exports include prose from
the turn. Review before sharing externally."

Import is not in v1 — the export shape is for sharing /
support / archiving, not for re-running on a different machine.
