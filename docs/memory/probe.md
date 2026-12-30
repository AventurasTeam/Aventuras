# Memory probe

Diagnostic affordance for inspecting per-turn retrieval state and
re-tuning ranker parameters against captured state. Load-bearing for
the empirical-tuning pass against the
[scale-assumed pool sizes](./retrieval.md#scale-assumptions) —
without it, calibrating `λ_type`, `λ_div`, `kw_boost`, `τ_revive`,
per-query weights, and per-type budgets is guesswork.

This doc owns the **capture model** and the **simulator contract**.
The user-facing screen (capture browse, inspect, simulate) lives in
[`docs/ui/screens/memory-probe/memory-probe.md`](../ui/screens/memory-probe/memory-probe.md).

Cross-refs:

- [`retrieval.md`](./retrieval.md) — the ranker the probe inspects.
  All terminology (`sim_blend`, `recency_factor`, `kw_boost`,
  `pin_signal`, `chapter_boost`, MMR, budget-fill) is anchored
  there.
- [`edge-cases.md → v1 limitations`](./edge-cases.md#v1-limitations)
  — the probe was previously listed as parked; this design moves it
  to v1-blocking and lands the contract.
- [`data-model.md`](../data-model.md) — schema delta lives there
  (table shape, settings fields).

---

## Scope

Embedding-mode retrieval only — v1 embedder is hard-required at
story creation, so every story has a numeric ranker to inspect.
LLM-only retrieval (Mode-3) is out of v1; if it returns post-v1
the probe needs a different per-row body — see
[`parked.md → Mode-3 (LLM-only retrieval)`](../parked.md#mode-3-llm-only-retrieval).

Off by default, opt-in via a two-level gate:

- **App level** — the effective diagnostics master gate
  (`isDiagnosticsEnabled()`: `app_settings.diagnostics.enabled`, or
  forced on in `__DEV__` builds; see
  [`observability.md → Gating model`](../observability.md#gating-model)).
  Memory probe captures only write when this is on AND the per-story
  toggle below is on.
- **Story level** — `stories.settings.probe_mode_active`.
  Per-story toggle in Story Settings · Memory (default `false`). No-op
  when the effective app-level master gate is off.

Both must be on for new captures to write. Existing captures stay
inspectable when the story's toggle flips off; only new-capture writes
stop. The app-level gate also closes the
[Diagnostics Hub](../ui/screens/diagnostics/diagnostics.md) the probe is
a tab of, so no capture can be opened while it is off. Flipping a toggle
never removes a capture: user-initiated
removal is always explicit (per-capture delete or "clear all"), and
the only implicit removal is
[FIFO eviction](#eviction--fifo-at-100-captures-per-story) once a
story is at the cap.

**Probe code is never stripped from production bundles.** The probe
ships in production; both runtime gates above default `false` in
production builds (in `__DEV__`, the dev force-on satisfies the
app-level gate while per-story `probe_mode_active` stays `false` until
opted in per story). Opt-in plus explicit clear-all per
[`observability.md`](../observability.md) make the storage cost a
user-controllable choice — see also the per-story toggle's
storage-cost help text in
[`story-settings.md → Memory`](../ui/screens/story-settings/story-settings.md).

---

## Capture model

### When a capture is written

A capture is written immediately after the per-turn ranker emits its
selection, before prompt assembly. It is an independent, best-effort
write — there is no ranker transaction to join, because the ranker is
pure, and a failed turn does not roll a capture back:

1. Pre phase commits the user-action delta.
2. Retrieval pass runs: queries embed, candidates score, MMR ranks,
   budget-fill selects.
3. **Capture writer** assembles a record from in-flight ranker state
   and writes a `probe_captures` row in its own transaction.
4. If the per-story FIFO cap is hit, the oldest capture for the
   **story** — across all its branches, per
   [Eviction](#eviction--fifo-at-100-captures-per-story) — is dropped
   in that same transaction, so write-and-evict is atomic.
5. Turn proceeds to generation.

Every write, saved or failed, raises one signal, and so do a delete, a
clear and a branch delete, each once its transaction has committed
(`onCapturesChanged`, `lib/probe`). The screens that show captures read
again on it. A story delete raises none: no screen shows that story's
captures by then.

A retrieval pass that fails — whether in the embedder family (config/dim
resolution, init, sync/query embed call, bounded timeout, or
`VectorInvariantError`) or on a non-embedder fault (SQLite/vec0 error,
dead IPC bridge, or ranker/assembly bug) — still captures, with explicit
`failure_reason`, `failure_stage`, and `failure_detail` fields. Debugging
failures is a primary use case, and a missing capture for the failed turn
would be the worst possible UX.

Non-embedder faults use **capture-then-rethrow**: `runRetrieval` wraps
any non-`VectorInvariantError` throw in `RetrievalFaultError` (carrying
the `cause`, the active `stage`, and `partial`), and `retrievalPhase`
writes a best-effort `'unexpected'` capture before unwrapping and
rethrowing `error.cause` so the orchestrator handles it as
`orchestrator` rather than routing it to **Switch embedder**
([`generation-pipeline.md → Fatal error categories`](../generation-pipeline.md#fatal-error-categories)).
Pre-pass DB reads (`readSceneSource`, `readPromptBuffer`,
`readScanEntries`) and the scan text's build (`buildScanText`) follow
the same capture-then-rethrow path at stage `'pre_read'`, and so does a
throw from the embedder resolve (the installed-models listing or the
stored-dims read) at stage `'resolve'`. Both are `'unexpected'` whatever
the error's class: a failed read says nothing about the embedder. If the turn's
abort signal fired concurrently (user cancel), no capture is written and
the phase returns `aborted`. A cancel that lands while a capture is
already being written, a good pass's or a failure's, keeps that row, and
the phase still returns `aborted`.

A failed pass is always captured light, whatever was asked for: it can't
be simulated, so its vectors would be waste, and the
[deep request](#deep-mode-per-capture-opt-in) stays for the next try.

An empty pool is **not** a failure: a pass over an empty pool succeeds,
writing `failure_reason`, `failure_stage`, and `failure_detail` as `null`
with zero-size funnels. Turn 1 of a fresh story reads this way.

### What gets captured — light mode (default)

Per capture:

- **Identity.** `capture_version`, `branch_id`, `target_entry_id`
  (the user action this pass answered), `action_id`, `entry_number`,
  `action_excerpt`, `chapter_number`, `captured_at`, `capture_mode = 'light' | 'deep'`,
  `embedding_model_id` active at capture.
  - `action_id` is the run's, the one its reply's create delta carries, so
    a capture and the reply it fed can always be matched: only a reversal
    removes that delta, and a fork copies it with its action id. The match
    is against the reply's create, never any delta of the action: a first
    submission's action id also covers the user action, which outlives a
    regenerate.
  - `entry_number` is the position of the branch's last entry, the user
    action the turn answers, `action_excerpt` its first 120 code points,
    and `chapter_number` the chapter open at the time. The excerpt is
    empty when that last entry isn't a user action. All three are stored, not joined: a failed turn takes its user
    action with it, and a later turn reuses the number. The excerpt is its
    own field because the first query, which holds the whole action, is
    absent from a capture that failed before the queries were built.
    There is no chapter id, since the driving entry is always in the open
    region.

  The version is bumped whenever a captured field's shape or meaning
  changes, and a decode refuses any payload that is not current rather
  than silently misreading it (see [one capture format](#two-traps-in-re-walking-the-threshold)).

- **Tokenizer identity.** `tokenizer: { encoding, version }` — which
  vocabulary priced `tokens_estimated`. A capture priced by another one
  can then be told apart: its unpack logs it at `debug`, and the settings
  line of an opened capture names it ([Param drift](#param-drift)). It
  changes no replay, which spends the captured counts.
- **Params snapshot.** `params.ranker` embeds the ranker's own
  `RankerParams` **verbatim**, in its declared camelCase: `weights`,
  per-type `lambda`, per-type `pinBoost`, `lambdaDiv`, `kwBoost`,
  `tauRevive`, `minScoreThreshold`, `chapterBoost`, `preFilterTopN`,
  `typeOverhead`. Beside it sit the story-settings knobs the ranker
  does not own — `retrievalBudgets`, `fullChapterInBuffer`,
  `partialChapterBuffer`, `protectedBuffer`, and `keywordRetrieval`
  whole (mode, budget share, scan entries, cascade and its depth).
  What `assertCaptureShape` proves of these is in
  [one capture format](#two-traps-in-re-walking-the-threshold). Embedding the type
  rather than restating its fields is what makes a newly added
  tunable a type error here instead of a silently absent capture
  field. Frozen to capture-time values; inspect compares them with the
  story's current ones ([Param drift](#param-drift)).
- **The queries.** Three to six of them — the fixed Q1-Q3 slots,
  absent ones included, plus one per emitted Q4. The
  [query stack](./retrieval.md#query-construction--the-query-stack) is
  variable-length, so this is a list, not a fixed triple. Each carries
  its text, its token count and its `source`, the slot it fills: the
  user action, the structural digest, the previous reply's summary, or a
  query the classifier emitted. Nothing records what a slot was built
  from, so a view names the slot and no more; the digest's own text names
  its parts. Every
  [Q4 entry](./retrieval.md#q4-classifier-emitted-queries) additionally
  carries its
  [redundancy ratio](./retrieval.md#redundancy--reporting-a-degenerate-query)
  — the share of its own top-K that the structural floor had already
  seated. That number is the only way to tell a degenerate query from a
  useful one after the fact, which is the failure the removed
  prose-extract slot could never report. The cut is the **ten nearest
  rows**, merged across
  [the kinds the floor can seat](./retrieval.md#structural-floor--always-inject)
  — entities, lore and threads, and no others — and `redundancy_k`
  stores the realised size of that cut beside the ratio. Both are
  needed: at small `k` the ratio describes the corpus as much as the
  query, since one duplicate reads as 0.33 over three rows and 0.10
  over ten, and `funnels.pool_size` cannot stand in for the
  denominator because that is the post-filter pool rather than the cut
  the ratio was taken over. `assertCaptureShape` checks `redundancy`
  and `redundancy_k` as finite-or-null only so malformed captures stay
  listable and deletable; display classification (warn threshold
  `≥ 0.60` gated on `redundancy_k ≥ 5`, plus danger-tone out-of-range
  rendering) lives in
  [`memory-probe.md → Queries tab`](../ui/screens/memory-probe/memory-probe.md#queries-tab).
  Query **vectors are never stored**, in either mode — see
  [Deep mode](#deep-mode-per-capture-opt-in).
- **Keyword scan surface.** `scan_text` — the narrative text
  `kw_boost_value` was matched against, per
  [`retrieval.md → Keyword scan surface`](./retrieval.md#keyword-scan-surface).
  Captured in both modes, because a keyword hit adjusts a ranked score
  under `boost` as much as it seats a row under `inject`. It is a
  separate field rather than a fourth query because it is not one: the
  queries are embedded and the scan surface is not, and it is defined
  independently of them by design. Without it a non-zero
  `kw_boost_value` has no readable cause anywhere in the capture — the
  matched term lives in neither the candidate row nor the queries.
- **Per-type candidate pool.** For each type
  (entities / lore / happenings / threads / chapters), one row per
  candidate that entered the type's ranker pool:
  - Candidate id (`target_kind`, `target_id`).
  - `display_name` — denormalized name / title at capture time.
    Survives row deletion / edit so the probe stays readable
    indefinitely. `assertCaptureShape` proves it and both id fields, the
    kind against the pool it sits in.
  - What the row was at capture time, where the scores don't say it: an
    entity's `entity_kind` and `status`, a thread's `status`, a chapter's
    `chapter_number`. Snapshots for the same reason as the name; joined
    live, they would print today's status beside an old turn's scores.
    Lore's priority needs no field (it is `pin_signal` times 100), and a
    happening's age is `chapters_old`.
  - `display_text` — the exact string the ranker priced, or, for a row
    cut before ranking, would have. A deep capture holds it on every
    row, since a simulation can lift any of them into the ranking; a
    light one holds **null on a pre-filtered row**, which
    none of its edits can lift.
  - `sims` — per-query cosine similarities, positionally aligned with
    the capture's query list, each **null where that query produced no
    vector**, a state a `0` cannot express. For a row, which queries
    were present is read off this list and nowhere else; when every pool
    is empty there is no list to read, and a view takes a query's
    presence from its text. A list rather than `sim_q1..3` fields because
    the stack's length varies per turn.
  - `sim_blend` — weighted-avg blend at capture-time weights.
  - `recency_factor`, `pin_signal`, `chapters_old`, `kw_boost_value`,
    `chapter_boost_applied` (bool), `bypass_triggered` (bool).
    `keyword_hit` (bool) says whether the row had a keyword match at
    all, which `kw_boost_value` can't under a `kw_boost` of 0. It joined
    the payload in capture version 10, with a deep capture's text and
    cost of the pre-filtered rows.
    `chapters_old` is stored clamped exactly as the decay exponent
    read it, so a `λ` or `pin_signal` replay recomputes the factor
    instead of trying to invert it.
  - `common_knowledge` (bool) — happenings only, absent on the other
    four types. The ranker forces `pin_signal = 0` and
    `recency_factor = 1` on those rows, which the captured pair alone
    cannot tell apart from an unpinned recent one.
  - `final_score` (pre-MMR), `mmr_score` (post-MMR; null if
    pre-filtered out), `mmr_rank` (or null if pre-filtered out).
  - `selected` (bool), `drop_reason` (enum):
    `pre_filtered | below_threshold | over_budget |`
    `candidate_too_large | not_dropped`.
  - `tokens_estimated` — the pass defers tokenization past the
    pre-filter cut (see
    [`retrieval.md → Token estimation`](./retrieval.md#token-estimation)).
    A light capture holds **null on a pre-filtered row**; a deep one
    prices those rows as it is written, with the ranker's own
    `tokenCost`.
  - `embedding_stale` flag at capture time
    (per [`retrieval.md → Compute lifecycle`](./retrieval.md#compute-lifecycle)).
    Always false: a stale row is left out of the pool and only
    [counted](#stale-rows).
- **Pool funnel summary per type.** `pool_size`,
  `pre_filtered_size` (capped at 200 per
  [pre-filter rule](./retrieval.md#diversity--mmr)),
  `selected_count`, `tokens_used`, `type_budget`. `selected_count` and `tokens_used`
  include the type's keyword seats, which spend its budget without being
  ranked; `pool_size` doesn't.
- **Structural floor.** List of must-inject rows (`StructuralFloorRow`,
  owned in `lib/db/probe-capture-types.ts` and exported from `lib/db`)
  carrying `{ target_kind, target_id, display_name, source, tokens }`:
  - `display_name` snapshots `e.name` / `l.title` / `t.title` at capture
    time (matching `CaptureCandidate` and `CaptureKeywordInjection`), so
    renamed, deleted, and cross-branch rows stay legible without live DB
    joins.
  - `source` (`StructuralFloorSource`) takes one of seven values:
    `scene_entity`, `current_location`, `scene_faction`, `held_item`,
    `loose_item`, `active_thread`, or `always` (`alwaysEntities`,
    `alwaysLore`, and `alwaysThreads` share `always`, distinguished by
    `target_kind`). Tagging is **render-aligned** in `floorRowsOf`
    (`lib/probe/payload.ts`), leaving `buildStructuralFloor` untouched:
    an item in `floor.sceneEntities` that an in-scene holder lists under
    `Holds:` tags `held_item`, an unheld one listed under `Here:` tags
    `loose_item`, and only an item rendered as its own `# In scene` block
    tags `scene_entity` (matching `per-turn.ts`'s template rules and
    `floorRowsOf`'s pricing; a legacy dual held+loose item tags
    `held_item`).
  - `assertCaptureShape` (`lib/probe/validate.ts`) verifies that
    `structural_floor` is an array of plain objects with a `target_kind`
    of `entity`, `lore` or `thread`, a string `target_id` and
    `display_name`, a `source` member of
    `STRUCTURAL_FLOOR_SOURCES`, and finite non-negative `tokens`. A
    capture with a malformed row is refused, and shows as damaged when it
    is opened.
  - `source` and `display_name` joined the payload in capture version 8,
    the one bump that also carried the [failure taxonomy](#failed-captures),
    under the [one capture format](#two-traps-in-re-walking-the-threshold)
    rule.
  - The token cost **excludes the `[id]` affixes** the templates add to
    entity rows and to held and loose items on a piggyback turn — whether
    piggyback fires is decided after retrieval, so a capture cannot know
    it. On those turns the floor's cost reads as a lower bound.
- **Keyword injections.** `keyword_injections` — one entry per row
  that [keyword injection](./retrieval.md#keyword-injection) matched,
  seated or cut, present only while `keywordRetrieval.mode` is `inject`
  and empty otherwise. Each
  carries `target_kind`, `target_id`, `display_name`, the matched
  `terms`, `tokens_estimated`, and `seated` (false when the row
  matched but the
  [budget cap](./retrieval.md#keyword-injection-budget) cut it, with
  its `priority` recorded so the overflow order is inspectable).
  Deliberately not a candidate record: a seated match leaves its type's
  pool before the ranking, so it has no `sim_blend`, `final_score` or
  `kw_boost_value`, and a capture that filed it as a candidate would
  invent scores that never existed. A match the cap cut stays in its
  type's pool and is ranked when a query found it, so it can hold a
  candidate record as well as its entry here. Without this list the probe
  under-reports what actually reached the prompt. A seat charges its
  type's budget and is listed in the simulated selection, so a damaged
  entry could give a plausible selection the pass never made; what
  `assertCaptureShape` proves of an entry is in
  [one capture format](#two-traps-in-re-walking-the-threshold).
- **Prompt buffer cost.** `prompt_buffer_tokens` — the buffer window
  (mode-dependent rule plus protected-buffer spillover) priced as one
  scalar, not as floor rows: buffered entries carry no retrieval
  identity, so a row each would add bulk without adding a tunable.
  Normally the largest floor term, and the one per-type budget tuning
  is measured against — a capture without it under-reports what the
  pools competed over. Priced on the prose alone; the per-turn
  template wraps entries in bare newlines, so it reads as a lower
  bound the way the floor's own rows do.
- **Stale-row count per type** — rows still `embedding_stale` at
  retrieval, excluded from the pool because the pre-retrieval sync
  stage couldn't embed them (their vec0 entry was missing at
  retrieval time). Counts only; no per-row data, since stale rows
  weren't candidates.

### Deep mode (per-capture opt-in)

Adds to a light capture what a replay needs to rank the pool again: on
every candidate in it the per-row vector, as base64 of its `Float32`
bytes (`lib/probe/vector-codec.ts`, one codec for every platform), and
on each one cut before ranking its `display_text` and
`tokens_estimated`. The payload keeps the vector's string. Opening a
capture decodes no vector; a replay does, and refuses by the row's id
one that is absent, unreadable or of another length than the first
row's.

No query vector is needed. A replay re-blends the per-row
`sims` the capture already stores, and MMR needs only
candidate-vs-candidate cosines, so a query vector would never be read.

Storage cost is 29-49x light mode — measured at dim 384 and dim 768
respectively on the fixture under [Capture cost](#capture-cost), which
also says why a deep capture is stored uncompressed. The text and token
cost of the pre-filtered rows are about 0.25 MB of it: 695 such rows of
1,190 there, some 330 B each. Lets the simulator
re-tune `λ_div` (MMR diversity) — see
[Simulatable parameters](#simulatable-parameters). Asked for with the
reader's Deep checkbox **before the turn is sent**; can't be retrofitted
onto a light capture. The Android app doesn't offer the checkbox until
writing and opening a deep capture have been measured on a phone
([`memory-probe.md → From reader-composer`](../ui/screens/memory-probe/memory-probe.md#from-reader-composer)).

The request belongs to the branch it was made on and is spent by one
saved deep capture. A turn on another branch, a failed retrieval, a
failed write and a turn the gates keep from capturing all leave it
standing.

### Capture format

Stored in a new `probe_captures` table:

```sql
probe_captures {
  branch_id TEXT, id TEXT,                    -- composite PK; branch-scoped, NOT copied on fork
  target_entry_id TEXT,                       -- FK-less story_entries.id (branch-scoped, resolved via (branch_id, id)); the user action whose retrieval this drove
  action_id TEXT,                             -- the run's; matches the reply's create delta
  captured_at INTEGER,
  capture_mode TEXT,                          -- 'light' | 'deep'
  embedding_model_id TEXT,                    -- nullable; model active at capture (null on resolve failure when unset)
  failure_reason TEXT,                        -- nullable CaptureFailureReason ('init' | 'call' | 'unexpected')
  summary TEXT,                               -- JSON: what a list row shows, so the list never unpacks a payload
  payload BLOB,                               -- gzipped JSON of the per-capture record; last, so reading any other column never walks it
  PRIMARY KEY (branch_id, id)
  -- No FK on (branch_id, target_entry_id): story_entries has a composite
  -- PK so a single-column FK is impossible, and entry refs are FK-less
  -- by design (entries are hard-deleted on rollback). Resolved in app code.
}
```

**`summary`** holds the capture version, `entry_number`,
`chapter_number`, `action_excerpt`, the seated count per type, tokens
used and budgeted over the five types (a figure that isn't finite adds
nothing), the rows skipped for budget, and `failure_stage` with
`failure_detail`. The rows skipped for budget are
the pool rows dropped `over_budget` or `candidate_too_large`, plus each
keyword match its cap cut that no pool holds. The writer builds the
summary from the payload it is about to store, so the two differ in one
case alone: where a bad budget left a figure missing, the card adds up the
others and the open capture's total is missing. A list that unpacked its payloads instead would read about
5.9 MB of JSON per deep capture to draw one card.

**A capture's size** is its stored size, `length(payload)`, which SQLite
answers from the row's header without reading the blob. A deep capture's
payload is a gzip too, with its content stored in it uncompressed.

Branch-scoped, but a fork skips it, as it does `pipeline_runs` — see
the branch-copy manifest under
[`data-model.md` → Branch model](../data-model.md#branch-model).
**Captures are NOT delta-logged** — they're diagnostic, not story
state. A delta-logged capture would mean rollback unwinds probe
data, which is the opposite of what a tuner wants.

**Forking does NOT copy captures to the new branch.** The new
branch starts empty; new turns there get fresh captures if probe
mode is on. A capture is only meaningful against the candidate pool
that existed when it was written, and forks immediately diverge that
pool.

### Eviction — FIFO at 100 captures per story

When a new capture would push the per-story count over 100, the
oldest capture for that story (across all branches) is dropped in
the same transaction as the new write. The oldest is the one written
first, whatever `captured_at` says: by time, a capture taken after the
clock was set back would be evicted by its own write. Per-capture
delete and "clear all captures for this story" remain available as
user actions; eviction is the no-thought floor.

The cap is per-story, not per-branch — branching shouldn't multiply
the capture budget. A user fork-and-explore pattern would otherwise
let captures balloon.

Cap is fixed at 100 in v1, not user-tunable. If real signal shows
tuning sessions need more headroom, a setting follows. Storage
overhead at 100 light captures is ~12 MB at scale-assumption
volumes, at the ~121 KB gzipped each measured under
[Capture cost](#capture-cost). A hundred deep ones would be ~350 MB
at dim 384 and ~590 MB at dim 768, which is why they are expected to
be used sparingly. A deep capture grows with the rows it stores and with
the story's [effective dim](./retrieval.md#matryoshka-effective-dim): a
row's vector takes about 5.3 bytes a dimension, and the rest of the row
about 0.85 KB. Those figures are for 1,190 rows. Packed in the same way,
as many took 20 MB at a provider model's 3,072, so a hundred there would
be about 2 GB, and 2,190 rows took 10 MB at dim 768. Both were measured
before the cut rows held their text, which adds some 330 B to each.

### Capture cost

A capture is written in its own transaction once the ranker has
emitted its selection ([When a capture is written](#when-a-capture-is-written)),
so it adds to per-turn latency. Measured, not estimated:
`bench/probe-capture-cost.test.ts` (`pnpm bench:probe`) builds and
packs a capture over the same
[cost-budget](./retrieval.md#per-turn-cost-budget) fixture the
retrieval bench uses — a ~1190-row pool at 6000 happenings / 60
chapters, desktop Node 24, median of seven warm builds after two
discarded:

| Stage                           | light  | deep, dim 384 | deep, dim 768 |
| ------------------------------- | ------ | ------------- | ------------- |
| Payload assembly                | <1ms   | ~44ms         | ~46ms         |
| `JSON.stringify` + UTF-8 encode | ~1ms   | ~4ms          | ~5ms          |
| Gzip, a deep one uncompressed   | ~12ms  | ~9ms          | ~15ms         |
| **Build and pack, end to end**  | ~14ms  | ~55ms         | ~67ms         |
| Payload, unpacked               | ~800KB | ~3.5MB        | ~5.9MB        |
| Payload, as stored              | ~121KB | ~3.5MB        | ~5.9MB        |

Plus one row insert, and one row delete when FIFO eviction fires.
Neither is in the table: one statement against a PK-only table, the
same statement in both modes.

**Light mode is cheap; deep mode is large.** ~14 ms against a ~136 ms
retrieval pass is the price of the default path, and assembly stays
there because the tokenization a light capture pays for is the three query
texts and the structural-floor rows — its pool rows reuse
`tokens_estimated` off the trace. A deep one also counts each row cut
before ranking, which the pass did only for one its keyword pre-pass
had to price. The prompt buffer is counted too, in the payload's build,
which only a capture being written reaches, inside the writer's `try`. On
the desktop, with the repo's tokenizer, that costs about 1 ms at 2,100
tokens and 12 to 15 ms at 25,600 for plain prose; dense Markdown costs
about four times as much, about 50 ms at 26,500. These sit outside the
table's numbers, because the bench fixture passes an empty buffer. The
fixture's floor is 4 rows, so assembly is not stressed by these numbers;
at
[`retrieval.md`'s measured ~45-60 µs per row](./retrieval.md#token-estimation)
a floor in the dozens still leaves a light one's assembly under 5 ms, not
counting the prompt buffer.

Deep mode costs **~55 ms at dim 384 and ~67 ms at dim 768** on
the same fixture, four to five times a light capture. Most of it is
counting the fixture's 695 rows cut before ranking; the rest is the vector
it stores for every pool row.

A deep capture is stored uncompressed because base64 text hardly packs:
compressing it took most of the time of both writing and opening it, and
at dim 768 saved about 30 % of its size. The figures from here to the
end of the next paragraph were measured before the cut rows held their
text and were priced. By the same bench, a compressed one took ~78 ms and
~135 ms to write, ~47 ms and ~88 ms to open, and ~2.0 MB and ~3.9 MB to
store. On the Android emulator's Hermes, in a non-dev bundle over 1,190
rows at dim 768:

| Emulator, dim 768                           | Compressed   | Uncompressed |
| ------------------------------------------- | ------------ | ------------ |
| Stringify, encode and pack, three runs      | 2.5 to 2.9 s | ~0.5 s       |
| Opening: the longest block of the JS thread | 1,425ms      | 619ms        |
| Opening: from the press to the sections     | 1,819ms      | 1,023ms      |

The vectors are base64 rather than JSON number arrays, compared with both
compressed: as number arrays the bench's captures took ~471 ms and
~947 ms to write and ~4.4 MB and ~8.7 MB to store, and on the same
emulator base64 took 16 % of the number arrays' time to write a capture
and 38 % to open one with its vectors rebuilt. Rebuilding them is about
11 % of a deep replay on a desktop.

The write is synchronous, on the JS thread, and runs before the
capture's transaction opens, so the turn waits on it. Deep mode is
per-capture opt-in, asked for one turn at a time with the reader's
checkbox, which the Android app doesn't offer until the write and the
opening have been measured on a phone. The larger lever left, if it ever
needs to be cheaper, is counting the cut rows when a capture is
simulated instead: their text is stored. Storing vectors only for rows
that survive the pre-filter would save less, and leave an edit that lifts
a cut row without a result.

**Opening a capture** is priced by the same bench: it decodes each
capture it wrote, in the parts `decodeCapture` runs and as the one call.
No turn waits on it:

| Stage                           | light | deep, dim 384 | deep, dim 768 |
| ------------------------------- | ----- | ------------- | ------------- |
| Gunzip                          | ~2ms  | <1ms          | <1ms          |
| Checksum                        | ~1ms  | ~5ms          | ~9ms          |
| UTF-8 decode                    | ~4ms  | ~15ms         | ~27ms         |
| `JSON.parse`                    | ~1ms  | ~2ms          | ~2ms          |
| Shape guard                     | <1ms  | <1ms          | <1ms          |
| Ranker-params guard             | <1ms  | <1ms          | <1ms          |
| **`decodeCapture`, end to end** | ~8ms  | ~24ms         | ~40ms         |

The UTF-8 decode is the repo's own (`lib/probe/utf8.ts`), one for every
platform, so what the tests cover on Node is what Android runs. On a
desktop that costs more than the native `TextDecoder`: about 27 ms
against 1 ms on the 5.9 MB of a deep capture at dim 768. Hermes has no
`TextDecoder`, and the polyfill Expo installs in its place takes about
0.3 s over the same text on the same desktop.

The capture is best-effort: if the write fails (disk full,
constraint error), the turn proceeds without a capture and the
failure is logged. Probe mode is diagnostic; it must not block
generation.

---

## Simulator contract

### What the simulator does

Re-runs the ranker against captured state with edited parameters.
Outputs the new selected set + per-row score deltas relative to the
captured selection. The simulator is **pure** — it reads the
capture, reads the user-edited param set, computes the new ranker
output in memory, returns the diff. No DB writes, no mutation of
the original capture.

The simulator must mirror the prod ranker bit-for-bit. Implementation
shape: extract the ranker (the
[`rank_per_type` / `rank_all` pseudocode](./retrieval.md#pseudocode))
into a pure-function module that both the prod retrieval pass and
the simulator import. Any divergence between them is a correctness
bug that produces misleading tuning. This is an implementation note,
not a UX one — but it determines whether the probe is trustworthy.

`simulateCapture` (`lib/probe/simulate.ts`) is that simulator. Its
light path fills each budget through `walkBudget`, the walk
`rankPerType` runs (`lib/retrieval/ranker.ts`), and its deep path is
`replayType`, which calls `rankPerType` itself. Identity tests hold
both to the ranker (`lib/probe/simulate.test.ts`): over captures the
production ranker built, round-tripped through the real write and
decode, light and deep, an empty edit returns every type faithful with
the captured selection order, drop reasons, ranks, scores and funnels.

### Simulatable parameters

Light mode reproduces only what a light capture stores. Every
parameter that feeds `score` changes MMR's greedy pick order, and
recomputing that order needs the candidate-vs-candidate cosines that
only a deep capture's per-row vectors carry — so the blend weights,
decay rates, boosts, `τ_revive`, `k_pin` and `pin_signal` overrides
are deep-mode parameters. Settled during Slice 3.12b planning after
Slice 3.5's parity work found the earlier light-mode list
unreachable; `mmr_score` was added to the capture (format version 3)
to recover the threshold.

From a light capture:

- **Per-type budgets** — re-run greedy budget-fill against stored
  `tokens_estimated` in `mmr_rank` order. Neither the latch condition
  nor the bypass test reads a budget, so the captured
  `below_threshold` classification holds under any budget; read each
  row's stored `drop_reason` rather than reconstructing a suffix.
  `typeOverhead` is not listed here or below because it is measured
  rather than tuned, so it is not a knob to simulate.
- **`min_score_threshold`** — re-walk `mmr_rank` order and re-latch
  where the stored `mmr_score` first falls below the new threshold.
  MMR runs before the threshold walk, so the order itself does not
  move. A `bypass_triggered` row is exempt from the
  `below_threshold` drop but still arms the latch. See
  [Two traps in re-walking the threshold](#two-traps-in-re-walking-the-threshold).

Adds in a deep capture, where the per-row vectors let MMR re-run:

- `w_action`, `w_digest`, `w_summary`, `w_direct` — re-blend stored
  per-query sims into a new `sim_blend`. `w_direct` is pooled across
  every emitted Q4, so editing it moves all of them together.
- Per-type `λ` decay rates — re-compute `recency_factor` from stored
  `chapters_old`, which every captured candidate carries.
- `kw_boost` magnitude — add the new value to each row whose
  `keyword_hit` is set.
- `τ_revive` — re-evaluate the bypass branch against stored
  `sim_blend`.
- `chapter_boost` magnitude — re-apply where stored
  `chapter_boost_applied=1`.
- `k_pin` per-type — re-scale the pin multiplier against stored
  `sim_blend`, `recency_factor` and `pin_signal`. Needs no field the
  capture does not already carry.
- `pin_signal` overrides — simulate "what if I pin / unpin this row?" by
  overriding `pin_signal` per-row. The capture supports it and v1 builds
  no control for it
  ([parked](../parked.md#per-row-pin-overrides-in-the-probe-simulator)).
  Rests on the
  same field `λ` does: an override has to recompute `recency_factor`,
  and the captured `(recency_factor, pin_signal)` pair pins down the
  underlying age only while `pin_signal < 1` — at exactly 1 the factor
  is 1 regardless of age. `chapters_old` is what closes that.
- `λ_div` (MMR diversity) — the candidate-vs-candidate cosines
  themselves.

**Only the per-type budgets are story settings.** The rest are the app's
constants
([Tier-2](../parked.md#tier-2-retrieval-ranker-knob-tuning-surface)), so
simulating them serves the
[retrieval tuning pass](../followups.md#tuning-and-play-testing), which
changes them in code. The probe writes neither.

#### Edits a capture can't answer exactly

Every type of every simulation has a result: a deep capture holds each
pool row's text, cost, vector and keyword flag, so a row an edit lifts
out of the pre-filtered tail is ranked and budgeted as the ranker would.
Two results are approximate, worked out with the captured seats or
boost, and the simulator says so per type:

- **`keyword-seats`** — a budget edit on entities or lore while
  `keyword_injections` holds a row of the edited kind, seated or cut. A
  type's seat cap is a share of its budget, and a seated row left the pool
  with no scores to put back. The other of the two types is marked as well
  when the captured cascade can reach a second depth
  (`keywordRetrieval.cascade` on and `cascadeMaxDepth` at least 2), since
  a seated row's text is then searched for the other type's keywords. At
  depth 1 the cascade scans once and nothing crosses types.
- **`chapter-boost`** — on happenings, whenever the simulated chapter
  selection differs from the captured one: the selected chapters decide
  which happenings are boosted.

#### Two traps in re-walking the threshold

**The bypass exempts the drop, not the arming.** The ranker updates
`belowFloor` unconditionally and only then tests `bypassTriggered`
(`lib/retrieval/ranker.ts`), so a bypassed row seats itself while
still arming the latch for every row after it. Note the mechanism is
that the latch update is unconditional, not that one statement
precedes the other — reordering the two tests would change nothing.

**`mmr_score` is not monotone over `mmr_rank`.** Cosine is clamped to
`[-1, 1]`, so a negative similarity to an already-picked row raises a
later row's MMR score. With scores 1.0 and 0.9 on two candidates at
`cos(a, b) = -1` and `λ_div = 0.75`, the emitted sequence is 0.75
then 0.925 — rank 1 above rank 0. Together with the rule above, a
bypassed row below the floor can be followed by a row scoring above
it that the ranker nonetheless drops, so a simulator that skips
arming diverges on real inputs rather than only in principle.

**There is one capture format.** A payload written by an older
`capture_version` carries fields the current type says are present —
`mmr_score` is typed `number | null`, where `null` means "never
reached MMR", but a pre-v3 payload has it **absent**, decoding as
`undefined`. A simulator that branches on `mmr_score === null` would
read such a row as scored, compare `undefined < threshold` as
`false`, and never arm the latch, returning a plausible wrong
selection with no error.

Rather than gate each field, `decodeCapture` refuses any payload
whose `capture_version` is not current. That is safe because the row
stays listed and deletable: the capture list reads the summary, which
names the version, and a payload that turns out damaged says so when it
is opened. The unpack compares the gzip checksum, which the library
ignores, so a stored blob that changed by one bit is refused rather than
read as another capture. Downstream code may therefore assume every
decoded payload is current, and no consumer carries a version branch.

The shape guard (`assertCaptureShape`) proves a field where a wrong
value would crash a screen or a simulation, or pass there for a sound
one. That is every value the sections read: the queries with their order
and count, each pool row's scores, flags, result and identity (on a
deep row its text and token cost too, which can't be null), the
funnels, the floor, each keyword match's `target_kind` (`entity` or
`lore`), `target_id`, `display_name`, `seated`, `tokens_estimated`,
`terms` and `priority`, the scan text and the counts. It is also what an
opened capture's header and settings line read: the tokenizer, the buffer
and keyword settings, the embedding model, the entry and chapter numbers
and the action's first words. For the simulator it proves the keyword
cascade and its depth, without which a type whose seats an edit can move
would be called faithful. The five keys of `retrievalBudgets` must be
there and their values stay unproven, because an edit can repair a bad
budget and can't supply a missing one; under a bad budget, that type's
`tokens_used` and `type_budget` need only be a number or null, whatever
the sign. A query's `redundancy` pair has to be numbers or null and no
more, so that a capture with a bad pair opens and says so. A pool row's
fields are each proven alone: whether they agree with each other, and
with other rows', is the simulator's to test, so a row a writer bug left
at odds with itself can still open and then make a simulation throw. A
deep row's vector is proven to be a string and decoded by none of this; a
replay refuses one it can't read by the row's id.

### Non-simulatable parameters

Even in deep mode, the simulator can't re-derive the candidate pool
itself, nor change how many of its rows the cut lets reach MMR (which
ones, it works out again):

- The structural floor (computed from current scene at capture).
- Keyword injections. Lexical and deterministic — there is no score
  to re-derive, and the rows they seated consumed budget the ranked
  pools then competed for. `keyword_injections` is read-only context
  for the funnel, not a tunable; changing `budgetShare` or the mode
  changes which rows exist and needs fresh turns.
- Pool exclusions (common-knowledge happenings,
  pending / resolved / failed thread mode, same-name suppression
  per [edge-cases](./edge-cases.md#name-collision-and-disambiguation)).
- Awareness-graph filter (POV characters in scene at capture).
- `preFilterTopN` — re-slicing the top-N by raw score changes which
  rows reach MMR and so its greedy pick order, which needs the
  per-row vectors a light capture does not store. Raising it is out
  of reach in light mode. A deep capture holds what a change would
  need, but no simulation edit sets it.

These are captured-state, not parameter-state. The simulator
operates on the pool that **was** there. Tuning that affects pool
composition (e.g., switching `fullChapterInBuffer`, adjusting
`partialChapterBuffer` or `protectedBuffer`) requires fresh
turns.

### Cross-capture aggregation — out of scope for v1

A user can simulate against one capture at a time. "Across the last
20 captures, how does bumping `τ_revive` to 0.9 change average
selection size?" — that aggregate view is the natural next ask but
introduces a query / filter / chart UX that's much heavier than
single-capture inspection. v1 ships single-capture only; the
empirical-tuning workflow is "browse captures, simulate the
suspicious ones, compare the diffs across several, then change the
setting or the constant."

If aggregate analysis becomes load-bearing for tuning beyond v1,
follows as a separate surface. Documented as a v1 limitation rather
than a planned feature.

---

## Cross-cuts

### Stale rows

A row whose embedding is stale never enters the pool, so it has no
candidate record. The per-type **stale-row count** is all a capture says
about it, and it is the answer to "why isn't X being retrieved?" when X
exists in the metadata table but its vector is degraded. It normally
reads zero: the pre-retrieval sync embeds every dirty row first.

### Branch fork and capture portability

A capture belongs to the branch it was written on, and captures don't
copy on fork: the candidate pool it records diverges with the fork.
Reading one needs nothing from that branch. Inspect and simulate use only
the capture, so both work whichever branch the story is on.

A turn from before a fork stands on both branches, and its capture stays
with the parent. The reader's probe action on the fork finds it there by
`action_id`.

### Embedding model swap

Captured `sims` and `sim_blend` values are pre-computed cosines —
just numbers. They remain valid for inspection and simulation
indefinitely, regardless of subsequent model swaps. The simulator
re-blends and re-decays freely.

What's not portable: the candidate vectors themselves (deep mode
only). They live in the vector space of the model active at
capture. If the story's `embedding_model_id` swaps after a deep
capture, the captured vectors no longer share a space with the
current store. `λ_div` simulation stays valid, since it compares captured
vectors only with each other. Inspect names both models on its settings
line ([Param drift](#param-drift)).

Light captures are entirely model-agnostic post-capture; the swap
doesn't affect them at all.

### Param drift

What a capture ran under can differ from now: the story's budgets, buffer
or keyword settings, its embedding model, the tokenizer, or the ranker's
own constants after an app update. Inspect shows the **captured** values,
the configuration that produced these scores, and lists what changed
since on one line that opens to both values.

The model is compared by its id, the one thing a capture records about
it. So a move to another backend or provider under the same id, or a
changed dimension, goes unreported, and a relabel to a new id that kept
every vector is reported. A change to the ranker's code goes unreported
too, though a simulation runs today's code, and so does one to a constant
no capture holds, such as `KNN_K`. A setting that does nothing in its
mode, the keyword budget share under `Boost` say, still counts. When the
story's settings can't be read, the line says so and lists what changed
in the tokenizer and the ranker's constants alone: the story's own
settings and its model are never counted as changed.

The simulator starts from the captured values too, so an empty edit shows
no differences. One control fills in the story's current budgets, which
is how "as captured" is compared with "as configured now".

### Common-knowledge happenings

Their score path (`score = sim_blend + kw_boost`, no recency, no
pin) is captured the same way as awareness-routed happenings, but
with `recency_factor = 1.0` and `pin_signal = 0`. The simulator
preserves this branching — params that don't apply to common-knowledge
happenings (per-type `λ`, `pin_signal` overrides) are
no-ops on those rows.

### Failed captures

If retrieval fails at capture time, the capture carries its own
decoupled failure taxonomy (`CaptureFailureReason` in
`lib/db/probe-capture-types.ts`, separate from `EmbedderErrorKind` in
`lib/embedder/types.ts`, which stays locked to the IPC error envelope):

- **`failure_reason`** (`'init' | 'call' | 'unexpected' | null`) —
  mirrored on the `probe_captures` row **and** inside the payload so
  `replayType` can refuse a failed capture without the row. `'init'` and
  `'call'` cover embedder-family faults (a config or dim the resolve
  returns as a failure, init, sync/query embed calls, bounded embed
  timeouts, and `VectorInvariantError`); `'unexpected'` covers any
  non-embedder fault (SQLite/vec0 error, dead IPC bridge,
  ranker/assembly bug) and any throw from the resolve. A
  compile-time check in `lib/probe` asserts
  `EmbedderErrorKind extends CaptureFailureReason`.
- **`failure_stage`** (`CaptureFailureStage | null`, payload-only) —
  deterministic execution stage where the fault occurred, ordered as:
  `resolve` (`resolveStoryEmbedder`), `pre_read` (`readSceneSource`,
  `readPromptBuffer`, `readScanEntries`, `buildScanText`), `sync`
  (`runSyncStage` and `onRowsSynced`, or a throw while composing the embed
  deps before the pass begins), `source_load` (parallel branch reads),
  `floor_queries` (structural floor + query stack), `query_embed`,
  `knn` (non-happening pools + Q4 redundancy), `rank_chapters` (keyword
  injections + chapter rank), `happenings_pool`, and `rank_all`. The
  last eight (`RetrievalStage`) are tracked monotonically on
  `RetrievalPartial.stage` inside `runRetrievalPass`.
- **`failure_detail`** (`string | null`, payload-only) — the error's
  message (`messageOf`, `lib/thrown.ts`, which reads a query Drizzle
  wrapped as its cause, since the wrapper's message is only the SQL it
  ran), with every registered secret of
  six or more characters redacted, and a shorter one only as a URL's
  whole query value or userinfo part (`redactSecretsInText`; see
  [`observability.md → Privacy`](../observability.md#privacy)), then
  trimmed, falling back to `'unknown error'` if empty, and capped at
  1,000 code points (truncated with `'…'`). `captureFailureDetail`
  (`lib/probe/payload.ts`) builds every one, from a thrown value or from
  the detail a returned failure carries, and `retrieval.unexpected_failed`
  logs the same text.
  Redaction runs first so a key the cap would cut still matches whole:
  an embed failure's detail is the provider's error text, and a capture
  is stored and can be exported.

A failed turn is reversed with its user action, so a failed capture's
`target_entry_id` normally names an entry that is gone. The capture list
is the way to it, and the reader's
[probe action](../ui/screens/memory-probe/memory-probe.md#from-reader-composer)
when it was pressed while the turn ran.

The payload body contains whatever partial state was reached:

- Failure at `resolve`, `pre_read`, `sync`, or `source_load` — absent
  fixed query slots, empty floor, pools, and keyword injections
  (`embedding_model_id` may be `null` on a `resolve` failure if unset;
  `prompt_buffer_tokens` defaults to `0` if `readPromptBuffer` has not
  completed).
- Failure at `floor_queries` — the floor if it was built, and absent
  query slots.
- Failure at `query_embed` (including a bounded timeout, which
  synthesizes `'call'` rather than passing `cancelled: true` to the
  capture writer) — captures the floor and query text with no sims;
  pools and keyword injections are empty because the pre-pass runs after
  query embed
  ([`retrieval.md → Compute lifecycle`](./retrieval.md#compute-lifecycle)).
- Failure at `knn`, `rank_chapters`, `happenings_pool`, or `rank_all`
  (either `VectorInvariantError` or an `'unexpected'` fault) — captures
  queries, floor, and whatever bundles / keyword injections completed up
  to the failure point.

**A bound that expires before the pass.** One bound
(`EMBED_TIMEOUT_MS`, 300 s) covers the resolve, the pre-reads and the
pass, and only the provider's dimension probe and the pass take its
signal, so the phase reads it as soon as the resolve settles and again
before the pass. An expiry found there is captured at the stage the
phase had reached, `resolve` or `pre_read`, with reason `call` and the
timeout (`embed timed out after 300000ms`) as its detail, and the pass
never starts. The run returns the resolve's own `init` failure when the
resolve returned one, as it does when the bound cuts off the probe, and
otherwise the embedder `call` failure a timeout returns: an embedder
too slow to answer within the bound reads as unusable to the run, while
the capture keeps the timeout. A step that throws after the expiry
keeps its own rule, `unexpected` and rethrown, and a cancel read before
the capture still writes nothing. A timeout inside the pass is captured
as `call` too, at the stage the pass had reached, whatever reason the
run keeps.

An empty pool is not a failure (`failure_reason`, `failure_stage`, and
`failure_detail` are all `null`). A user cancel is never captured as an
outcome: `CapturePayloadInput` accepts a probe-owned `CaptureOutcome`
union with no cancelled arm. One that lands while a capture is already
being written
[leaves that row](#when-a-capture-is-written).

The three failure fields are required-and-nullable and satisfy an
**all-null or all-non-null co-occurrence invariant**. `failure_stage`
and `failure_detail` joined the payload in capture version 8, the one
bump that also carried the structural floor's `display_name` and
`source`. `assertCaptureShape` checks membership in the known reason and
stage sets plus the co-occurrence invariant, refusing any payload that
omits or mixes them rather than backfilling off the row column — the
payload is the single source `replayType` consults, and a stale column
deciding a replay's outcome is worse than the capture reading as damaged
when it is opened.

Stale counts read zero on a failure arm. The failure carries at most one
un-split scalar with no per-type breakdown, so spreading it across five
types would be a guess — read `failure_reason`, `failure_stage`,
`failure_detail`, and the pipeline log instead.

The probe surface renders failure captures with a prominent banner
showing the reason, stage, verbatim detail, and reached partial state
([`memory-probe.md → Failed retrieval capture`](../ui/screens/memory-probe/memory-probe.md#failed-retrieval-capture)).
Simulation is disabled for every `failure_reason !== null` capture (no
complete ranking to re-run), and v1 offers no embedder fix from a failed
capture, whatever its reason.

### Capture write failure

A capture write that fails (disk full, schema constraint, gzip
error) does NOT block the turn. The failure logs and the turn
proceeds without a capture. The writer counts consecutive failures per
story in memory, cleared by the next capture that saves and by a restart,
and the count shows in the probe tab and in Story Settings · Memory ·
Probe.

### No re-capture

An earlier turn's retrieval can't be run again. The pass reads the branch
as it is now, and its scene, last summary and emitted queries all come
from the latest narrative entry. Once a turn's reply lands, that entry is
the reply, so even the newest turn's re-run would answer for the next
turn. A turn that ran with the probe off has no capture, for good.

---

## Schema delta

Landed in [`data-model.md`](../data-model.md):

- New table `probe_captures` per the
  [Capture format](#capture-format) shape above. `action_id` and `summary`
  are required, joined it with capture version 8, and `payload_size` left.
  That migration recreates the table empty: the version makes every older
  capture unreadable, so there is nothing to carry over.
- Memory probe's app-level gate is the effective diagnostics master gate,
  `isDiagnosticsEnabled()`: `app_settings.diagnostics.enabled`, or forced
  on in `__DEV__` builds. The setting itself is a boolean inside the
  existing diagnostics JSON, not promoted to a column — matches the
  placement pattern of every other debug toggle. Default `false`. This is
  the same master gate that controls the broader diagnostics layer per
  [`observability.md → Gating model`](../observability.md#gating-model).
- New field `stories.settings.probe_mode_active` (boolean inside
  the existing settings JSON). Default `false`.

Both settings fields are explicit booleans rather than enum / mode
strings — there's no third state. The settings UI surfaces them as
toggles.

The `probe_captures` table is excluded from delta-log replay (per
the [Capture format](#capture-format) note). Bulk-clear operations
("clear all captures for this story") are direct deletes, not
delta-logged.

---

## Followups

### v1-internal

None open.

### Post-v1 / parked-until-signal

- **Cross-capture aggregation.** Rolling per-tuning-experiment
  metrics across N captures (mean selection size, mean tokens used,
  delta vs baseline). Lands if single-capture simulation proves
  insufficient for the empirical-tuning pass.
- **Mode-3 probe shape.** Tracked under
  [`parked.md → Mode-3 (LLM-only retrieval)`](../parked.md#mode-3-llm-only-retrieval)
  — probe support returns alongside Mode-3 itself if it ships
  post-v1.
- **Multi-turn simulator playback.** Simulate a parameter change
  forward across the next N captured turns to see how cumulative
  retrieval evolves. Heavier; not in v1.
