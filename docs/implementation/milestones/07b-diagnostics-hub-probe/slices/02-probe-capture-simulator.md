# Slice 7b.2 — Probe capture format and simulator engine

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** none. Startable on day one
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** Slices 7b.7 to 7b.10, the probe's screens
  ([The probe's screen slices](../milestone.md#the-probes-screen-slices)).
  7b.7 and 7b.8 read the capture format; 7b.10 reads the simulator.
- **Builds on Milestone 7's retrieval phase
  ([C7](../milestone.md#c7--shared-files)).**
  `lib/pipeline/definitions/per-turn-retrieval.ts` as
  [Slice 7.5](../../07-providers-app-settings-onboarding/slices/05-local-embedder-health.md)
  and
  [Slice 7.12](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md)
  left it: the embedder resolve is async and can reject, a provider
  model with no known dimension is probed inside it, and one 300 s bound
  covers the resolve, the pre-reads and the pass. This slice owns the
  capture closure and the phase's failure paths, and keeps all four
  parts of C5's resolve rule (criteria 17 to 19, 25 and 26).
- **Keeps
  [Slice 7.15](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md)'s
  live gate.** The phase's diagnostics read stays live, outside the
  run's settings snapshot. This slice moves it from the settings store
  (`per-turn-retrieval.ts:180-183`) onto `isDiagnosticsEnabled()` and
  ends the file's exemption from 7.15's lint fence (criterion 27).
- **Shares `eslint.config.js` with
  [Slice 7b.1](./01-capture-engine.md), unordered.** 7b.1 narrows the
  console rule (`electron/**` leaves its off-list, and main's logger and
  boot file and electron's tests get a block of their own) and this
  slice edits the settings-store rule (`:371`, `:382`). The second to
  land keeps both (criterion 28, the mirror of 7b.1's criterion 38).
  7b.1 landed first. Milestone 7c's Slice 7c.7 adds a
  name to a list in the same file (`:55-58`).
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  Three files with
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md);
  the second to land keeps the other's lines (criterion 35):
  - `lib/retrieval/run.ts`. 7c.8 turns the three inline row texts in
    `assembleCandidates` (`:843-847`, `:878`, `:901`) into named
    functions in `lib/retrieval/rendered-text.ts` and calls them there,
    a three-line edit, so its row-cost measure and the ranker price one
    text. This slice adds its stages in `runRetrievalPass`, and a status
    and a chapter number to the thread and chapter candidates beside two
    of those row texts: the second to land keeps both. 7c.8 edits no line
    of `ranker.ts`.
  - The retrieval barrel, `lib/retrieval/index.ts`: both append exports.
  - `lib/pipeline/definitions/per-turn-retrieval.ts`: 7c.8 removes the
    stale comment (`:276-279`) that says the Story Settings warning
    doesn't exist yet; this slice owns the capture closure and the
    phase's failure paths.
- **Adds a migration ([C7](../milestone.md#c7--shared-files)).** It
  recreates `probe_captures`. Slice 7b.5 may add one and Milestone 7c's
  Slice 7c.5 adds one; each is generated last, on current `main`, and
  regenerated on top of the ones that merged before it.
- **Contracts:** provides
  [C5](../milestone.md#c5--the-probe-capture-and-the-simulator) whole.
  Follows C7 and [C8](../milestone.md#c8--canon).
- **Gated by C8:** nothing.
- **Size:** about 23 tasks: the identity run 3 (captured fixtures, the
  light walk, the deep path), the edit, its refusals and the result 2,
  the two faithfulness reasons 2, the format 4 (failure types and the
  payload, floor rows, the validator and decode, the bump with its
  fixture sweep), the probe design's fields 1, the table and the summary
  2, the pass's stages 2, the phase's failure paths 3, the
  gate 1, the redundancy classifier 1, the dev route and canon 2. If
  planning lands well past twenty-four, the split is in two:
  the capture format, failure capture, gate, classifier and dev route as
  one slice (one PR, the one bump, blocking 7b.7 and 7b.8), and the
  simulator as the other (blocking 7b.10). The simulator reads one field the format
  half adds, the captured `cascade`, so it lands second.

## Goal

Every retrieval fault writes a capture naming its stage and detail,
every structural-floor row records its name and source, and a pure
simulator re-ranks a decoded capture under edited parameters and says,
per type, when its answer can't be trusted. This slice delivers the one
`CAPTURE_VERSION` bump that carries the failure taxonomy, the floor
fields and what the probe's screens need, the summary column their list
reads, the failure stage tracked through the retrieval pass, the
capture-then-rethrow paths in the retrieval phase, the capture gate on
the effective diagnostics gate, `classifyQueryRedundancy`, and the
simulator with its light and deep paths. The simulator is proven first:
an empty edit must reproduce every captured trace before any screen
renders one.

## Background

The probe writes one capture per retrieval pass (`lib/probe/writer.ts`),
and `decodeCapture` refuses any payload whose version isn't current, so
older captures list as corrupt and stay deletable. Today a capture
records a failure only when an embedder call fails inside the pass: the
embedder resolve returns or throws before the capture closure exists,
any other throw escapes with no capture at all, and a bound that expires
in the listing or a pre-read is recorded as the pass's own timeout.
Floor rows carry an id and a token count, no name and no source. Deep
captures replay per type (`replayType`), but nothing simulates a light
capture, nothing compares a replay with the captured result, and nothing
marks the edits a capture can't answer faithfully. The probe's screens
were designed 2026-12-22 and are Slices 7b.7 to 7b.10: this slice builds
engine only, and captures what those screens show.

## Required reading

- [milestone.md → C5](../milestone.md#c5--the-probe-capture-and-the-simulator),
  whole
- [milestone.md → C7](../milestone.md#c7--shared-files): the
  `per-turn-retrieval.ts` bullet
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "A retrieval failure is captured" and "The simulator reproduces a
  capture, and says when it can't"
- [milestone.md → The probe's screen slices](../milestone.md#the-probes-screen-slices),
  for what 7b.7 to 7b.10 take from this one
- [probe.md → Scope](../../../../memory/probe.md#scope) (the effective
  gate)
- [probe.md → When a capture is written](../../../../memory/probe.md#when-a-capture-is-written)
- [probe.md → What gets captured](../../../../memory/probe.md#what-gets-captured--light-mode-default):
  the per-type pool, the structural floor and keyword injections
- [probe.md → Simulator contract](../../../../memory/probe.md#simulator-contract),
  whole: what the simulator does, the simulatable parameters, the
  [two traps](../../../../memory/probe.md#two-traps-in-re-walking-the-threshold)
  and the [non-simulatable parameters](../../../../memory/probe.md#non-simulatable-parameters)
- [probe.md → Capture format](../../../../memory/probe.md#capture-format):
  the table and the summary
- [probe.md → Edits a capture can't answer exactly](../../../../memory/probe.md#edits-a-capture-cant-answer-exactly)
- [probe.md → Common-knowledge happenings](../../../../memory/probe.md#common-knowledge-happenings)
- [probe.md → Failed captures](../../../../memory/probe.md#failed-captures)
  and [Capture write failure](../../../../memory/probe.md#capture-write-failure)
- [memory-probe.md → Queries tab](../../../../ui/screens/memory-probe/memory-probe.md#queries-tab):
  the classification rules only; the rendering is 7b.8's
- [retrieval.md → Keyword injection](../../../../memory/retrieval.md#keyword-injection)
  and [Keyword injection budget](../../../../memory/retrieval.md#keyword-injection-budget)
- [retrieval.md → Chapter-match boost on happenings](../../../../memory/retrieval.md#chapter-match-boost-on-happenings)
- [retrieval.md → Diversity (MMR)](../../../../memory/retrieval.md#diversity--mmr),
  [Budget-fill termination](../../../../memory/retrieval.md#budget-fill-termination)
  and [Pseudocode](../../../../memory/retrieval.md#pseudocode)
- [retrieval.md → Redundancy](../../../../memory/retrieval.md#redundancy--reporting-a-degenerate-query)
- [observability.md → Store ownership and gate wiring](../../../../observability.md#store-ownership-and-gate-wiring)
  and [Memory probe gate consolidation](../../../../observability.md#memory-probe-gate-consolidation)
- [generation-pipeline.md → Fatal error categories](../../../../generation-pipeline.md#fatal-error-categories)
  (why a non-embedder fault must not reach Switch embedder)
- `lib/pipeline/definitions/blocking-embed.ts` and
  `run-time-embedding-probe.ts`, the resolve this slice wraps, with
  Slice 7.12 →
  [Implementer choices](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md#implementer-choices)
  ("The run-time probe's seam") for the one bound
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure)
  and [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [`.toThrow(ErrorClass)` needs a typecheck → How to apply](../../../lessons-learned/tothrow-errorclass-needs-typecheck.md#how-to-apply):
  the refusal and fault errors are asserted by class
- [Token fixtures need real prose → How to apply](../../../lessons-learned/token-fixtures-need-real-prose.md#how-to-apply):
  the fixtures price rows with the real tokenizer

## Scope: in

### First task: the identity run

- **Fixtures built by the production ranker, never by hand.** Captures
  are made at test time and round-tripped through `writeProbeCapture`
  and `decodeCapture`, as `lib/probe/parity.test.ts` does. A whole
  capture comes from the real pass, following that file's decaying
  story (its "a pass whose rows decay" block, which runs `runRetrieval`
  over a seeded database), under `keywordRetrieval.mode` `boost` and
  `inject`. States the pass can't reach cheaply come from `rankPerType`
  over a crafted pool, as that file's `STATES` do: a pre-filtered tail,
  a row over budget and a row too large for its whole budget, and the
  two traps together (a bypassed row below the floor, then a row
  scoring above the floor that the ranker still drops, which needs a
  negative cosine between candidates). One fixture's chapter selection
  boosts some of its happenings.
- **Each fixture exists in both modes.** The same ranked bundle is
  captured light and deep, so the light path and the deep path answer
  for one pool, and a test keeps the pool with its vectors to run the
  production ranker as the oracle.
- **The identity.** An empty edit, run over every fixture, returns
  every type faithful, every row unchanged, and the captured selection
  order, `drop_reason`, `mmr_rank`, `mmr_score`, `final_score` and
  funnel. This is canon's "Simulator math validation" followup
  ([probe.md → Followups](../../../../memory/probe.md#v1-internal)),
  closed by the test.

### The simulator

- **One pure function** in `lib/probe/simulate.ts` (for example
  `simulateCapture(payload, edit)`; the function's and the types' names
  are the plan's). It takes a decoded `ProbeCapturePayload` and an edit
  and returns a result for all five types. No database, no store, no
  write, and the payload is never mutated.
- **The edit is an object** (C5), with optional per-type budgets and
  optional ranker-parameter overrides. The overrides cover canon's
  simulatable list: `weights`, `lambda`, `pinBoost` (canon's `k_pin`),
  `lambdaDiv`, `kwBoost`, `tauRevive`, `minScoreThreshold` and
  `chapterBoost`. `preFilterTopN` and `typeOverhead` have no field:
  canon makes the first non-simulatable and calls the second measured,
  not tuned. A value equal to the captured one is no edit. Per-row
  `pin_signal` overrides are
  [parked](../../../../parked.md#per-row-pin-overrides-in-the-probe-simulator);
  the object has room for them.
- **Refusals.** The function throws one typed error, carrying which
  refusal applies, for:
  - a failed capture (`failure_reason` not null);
  - a light capture with any edit beyond budgets and
    `minScoreThreshold`
    ([probe.md → Simulatable parameters](../../../../memory/probe.md#simulatable-parameters));
  - a value outside `assertRankerParams`' ranges
    (`lib/probe/validate.ts:151-170`), or a budget that isn't a finite
    non-negative number (`lib/probe/replay.ts:80-88`), on either path.
- **One type refused, the others returned (C5).** A deep edit can lift
  a row the capture pre-filtered into the kept set. Such a row stores no
  text and no token cost, so `replayType` refused it
  (`replay.ts:52-56`), and that was the mechanism until 7b.10, which
  refuses a type only when the budget walk reads that cost. The
  simulator doesn't let it end the call: that type's result is a
  refusal naming the reason `pre-filtered-row`, and the other four
  types' results come back as usual. It needs a pool larger than
  `preFilterTopN`, so it happens only at scale.
- **Only that refusal is caught.** `replayType` throws a plain `Error`
  for a promoted row, and plain errors too for a row with no vector
  (`:103-105`) and a happening with no `common_knowledge` (`:124-126`),
  which mean a corrupt capture. So the simulator passed its own
  `countTokens` (`ReplayOptions`, `:49`, called at `:162`) that threw a
  typed sentinel, and mapped only that sentinel to `pre-filtered-row`.
  Since 7b.10 it hands back an endless cost instead, and the refusal
  comes after the walk. Every other throw from the replay propagates out
  of the call.
- **The light path.** Per type, over the rows with a non-null
  `mmr_rank`, in `mmr_rank` order (never pool order, never score order:
  the second trap), it re-latches the threshold over the stored
  `mmr_score`, where a bypassed row is exempt from the drop but still
  arms the latch (the first trap), then fills the budget against the
  stored `tokens_estimated`. Entities and lore start the fill net of the
  tokens their seated `keyword_injections` spent, and count those seats
  in the selection, as `rankPerType` does (`lib/retrieval/ranker.ts:234-238`).
  Pre-filtered rows stay pre-filtered.
- **One walk, not two.** The latch-and-fill loop in `rankPerType`
  (`ranker.ts:238-264`) moves into one exported pure function in
  `lib/retrieval` that `rankPerType` and the light path both call, so
  the simulator can't drift from the ranker
  ([probe.md → What the simulator does](../../../../memory/probe.md#what-the-simulator-does)).
  If planning keeps a mirror instead, the oracle criteria below still
  bind, and Implementation notes record why.
- **The deep path** is `replayType` (`replay.ts:63-169`) over a copy of
  the payload with the edit applied to `params.ranker` and
  `params.retrievalBudgets` (C5).
- **The result, per type,** is either a refusal naming
  `pre-filtered-row` (above) or a simulation holding:
  - the selection in seat order: keyword seats first, then ranked rows
    in rank order, as `rankPerType`'s `selected`;
  - the funnel: pool and pre-filter sizes as captured, the selected
    count, tokens used and the type budget;
  - per row, the captured row beside the simulated values an edit can
    move (`sim_blend`, `recency_factor`, `kw_boost_value`,
    `bypass_triggered`, `final_score`, `mmr_score`, `mmr_rank`,
    `selected`, `drop_reason`), and whether its selection flipped (and
    which way), any score moved, its drop reason changed or its bypass
    changed. That is what canon's diff banner counts;
  - whether the type is faithful, and when it isn't, its reason
    (below).
- **Exports** through `lib/probe`'s barrel (C5): the simulator, its
  edit and result types, the refusal error and
  `classifyQueryRedundancy`.

### Which results are faithful (C5)

- **`keyword-seats`, on `entities` and `lore`.** The edit changes
  either type's budget, in either direction, while the capture's
  `keyword_injections` holds a row of the edited kind, seated or cut. The
  edited type is marked. The other one is marked too when the captured
  cascade can reach a second depth (`params.keywordRetrieval.cascade` on
  and `cascadeMaxDepth` at least 2), since a seated row's text is then
  searched for both types' keywords at the next depth
  (`lib/retrieval/injection.ts:170-209`). A type's seat cap is a share of
  its budget (`injection.ts:153-159`, the cut at `:196-198`), a seated
  row leaves the ranked pool and a cut one stays (`rankPerType`,
  `lib/retrieval/ranker.ts`), and a seated row was never scored, so the
  capture can't put one back.
- **`chapter-boost`, on `happenings`.** The simulated chapter
  selection, compared as a set of ids, differs from the captured one,
  whatever edit caused it: a light threshold edit or a chapters budget
  edit included. `rankAll` derives the happenings' boost from the
  chapters that won budget (`ranker.ts:300-312`), the pass admits
  happenings by the same set (`lib/retrieval/run.ts:466-476`), and the
  replay rebuilds the boost from the stored flag (`replay.ts:91-97`).
- **Every other type is faithful.** A type marked not faithful still
  returns the result the engine computed; only `pre-filtered-row`
  withholds one. The screen's wording is
  [canon's](../../../../ui/screens/memory-probe/memory-probe.md#when-a-result-isnt-exact)
  and 7b.10's to render.

### The capture format: one bump (C5)

- **Types**, in `lib/db/probe-capture-types.ts` beside `DropReason`:
  `CaptureFailureReason` (`init`, `call`, `unexpected`), the eight
  in-pass `RetrievalStage`s, `CaptureFailureStage` (`resolve`,
  `pre_read`, then the eight), and `StructuralFloorSource` (seven
  values), each with its runtime tuple for the validator. The file's
  import of `lib/embedder` (`:1`) goes. A compile-time check in
  `lib/probe` asserts `EmbedderErrorKind` extends `CaptureFailureReason`
  ([probe.md → Failed captures](../../../../memory/probe.md#failed-captures)).
- **The payload.** `failure_reason` takes `CaptureFailureReason | null`
  (`:162`). `failure_stage` and `failure_detail` join it, required and
  nullable, all three null or all three set. `embedding_model_id`
  becomes nullable (`:131`). A floor row gains `display_name` and
  `source` (`:76-80`). `StructuralFloorRow` and the new types are
  exported from `lib/db` (`lib/db/index.ts:70-76`).
- **The bump.** `CAPTURE_VERSION` goes from 7 to 8, once
  (`probe-capture-types.ts:122`), and its comment's history gains
  version 8. Both hard-coded 7s become 8
  (`e2e/tests/retrieval-q4.spec.ts:132`, `lib/probe/payload.test.ts:402`).
  No capture survives it: the table below is recreated empty. A payload
  of an older version still decodes into the corrupt lane, for the next
  bump.
- **`CaptureOutcome`.** `CapturePayloadInput.outcome`
  (`lib/probe/payload.ts:52`) becomes a probe-owned union with no
  cancelled arm: a success arm carrying the pass's success, and a
  failure arm carrying `{ reason, detail }` and what the pass reached, its
  partial or the stage alone when it never started. The success arm holds
  the mode and the model id; a failure is always light, and its
  `embeddingModelId` is `string | null`. `failure_detail` is the error's
  message, redacted, trimmed, `'unknown error'` when empty, and capped at
  1,000 code points ending in `'…'`
  ([Developer decisions](#developer-decisions)). A failure with no partial writes the
  three absent fixed query slots (`:125-134`), an empty floor, empty
  pools and injections, and zero stale counts. The cancelled branch at
  `:298-300` goes with the arm.
- **What the probe's screens need**
  ([probe.md → What gets captured](../../../../memory/probe.md#what-gets-captured--light-mode-default)).
  - `chapter_id` goes (`probe-capture-types.ts:128`), and with it the
    input's `chapterId` and the phase's read of `tail.chapterId`. In its
    place, `entry_number` is the tail's `position`, `action_excerpt` the
    first 120 characters of its content, and `chapter_number` is
    `openChapterNumber` over the chapters store's rows
    (`lib/chapters/open-chapter-number.ts`). All three are at hand before
    the resolve, so a failure at any stage has them. The excerpt can't
    come from the first query, whose slot is absent when a pass fails
    before the queries are built.
  - `action_id` is `ctx.actionId`, the id the orchestrator writes the
    reply's create delta under.
  - `params.keywordRetrieval` is the story's whole setting.
  - A candidate gains `entity_kind` and `status` for an entity, read off
    `EntityCandidate.entity`; `status` for a thread and `chapter_number`
    for a chapter, which `assembleCandidates` (`lib/retrieval/run.ts`)
    adds to the two candidates. The thread's source row holds its status.
    The chapter's holds no number, so `lib/retrieval/source-rows.ts`
    gains `sequence_number` there: the row type (`:24-30`), the selected
    columns (`:83`), the mapper (`:160-170`) and the shape
    `source-rows.test.ts` pins (`:256`). The ranker reads neither field,
    and they are absent on the other types, as `common_knowledge` is. If
    the candidate types require them, `replayType` fills them from the
    capture row.
- **The table and the summary**
  ([probe.md → Capture format](../../../../memory/probe.md#capture-format)).
  `probe_captures` gains `action_id` and `summary`, both required, and
  loses `payload_size`; `payload` moves last. The migration drops and
  recreates the table: the bump makes every stored capture unreadable, so
  copying the rows would keep nothing. `writeProbeCapture` builds
  `summary` from the payload it is about to store, by one exported pure
  function with a Zod schema for its shape. Readers of `payload_size`
  move to `length(payload)`: `lib/probe/read.ts` and the dev route. 7b.7
  writes the list's own read, which selects no payload.
- **Floor rows, tagged where they're priced.** `floorRowsOf`
  (`payload.ts:196-247`) sets `display_name` to the entity's name, the
  lore's title or the thread's title, and tags `source` as canon's
  table does: an item in `floor.sceneEntities` that an in-scene holder
  lists is `held_item`, else one lying here is `loose_item`, else the
  row is `scene_entity`; an item both held and lying here (an older
  write) is `held_item`; `currentLocation` is `current_location`;
  `sceneFactions` is `scene_faction`; `heldItems` is `held_item`;
  `looseItems` is `loose_item`; `activeThreads` is `active_thread`; the
  three `always` arrays are `always`. `buildStructuralFloor` and the
  token pricing don't change.
- **The validator.** `assertCaptureShape` (`validate.ts:81-142`) checks
  `failure_reason` and `failure_stage` against their sets,
  `failure_detail` as a string or null, and the all-or-none rule, and
  checks `structural_floor` as an array of plain objects with string
  `target_kind`, `target_id` and `display_name`, a known `source`, and
  finite non-negative `tokens`. Each refusal lands in `decodeCaptures`'
  corrupt lane. The redundancy fields stay finite-or-null, as canon
  rules.
- **`StoredCapture.failureReason`** widens to the new reason
  (`lib/probe/read.ts:17`, the tuple at `:77`).
- **Every consumer moves with the shapes:** the writer and its tests,
  `lib/probe/__tests__/fixtures.ts` and every caller of `captureInput`
  (`lib/db/__tests__/two-branch.ts` among them), the compress, read,
  fork, parity and payload tests, `lib/retrieval/__tests__/outcome.ts`,
  `lib/pipeline/definitions/close-agent/awareness-tools-score.test.ts`,
  `bench/probe-capture-cost.test.ts`, and the types `e2e/harness/db.ts`
  reads.

### Failure stages in the pass (`lib/retrieval/run.ts`)

- `RetrievalPartial` (`:173-183`) gains `stage`, which starts at `sync`
  and advances, never back, at each of the eight boundaries in
  `runRetrievalPass`: `sync` (`:288`), `source_load` (`:315`),
  `floor_queries` (`:323`), `query_embed` (`:355`), `knn` (`:398`),
  `rank_chapters` (`:428`), `happenings_pool` (`:466`) and `rank_all`
  (`:479`).
- `RetrievalFaultError`, exported from `lib/retrieval`, carries the
  cause, the stage and the partial. `runRetrieval`'s catch keeps a
  `VectorInvariantError` on the failure arm (`:268-274`) and wraps every
  other throw (`:275`).
- The embedder failures the pass returns (the sync's, the query
  embed's, a vector invariant's) read their stage off `partial.stage`.

### The retrieval phase's failure paths (C5)

In `lib/pipeline/definitions/per-turn-retrieval.ts`:

- **The capture closure moves to the top of `boundedRetrieval`**, above
  the resolve (today `:179-228`, after the pass), and takes a
  `CaptureOutcome`. It reads only what the phase has reached: the tail
  and the story's settings from the working set (`:33-34`, `:54`,
  `:69`), `ctx.actionId`, the chapters store for the open chapter's
  number, the prompt buffer's tokens as 0 and the scan text as empty
  until their reads finish, and the model id of the resolved config,
  else the story setting's, null when that is empty.
- **The resolve**, and a bound that expires before the pass, follow
  [the resolve rule](#the-resolve-rule-c5) below.
- **The pre-reads.** A throw from `readSceneSource`, `readPromptBuffer`,
  `readScanEntries` or the scan text's build (`:73-103`) is captured at
  stage `pre_read`, reason `unexpected`, keeping the buffer tokens or
  scan text already read, logged as `retrieval.unexpected_failed`
  (warn, with the stage and detail), and rethrown as it was.
- **The pass.** Around `runRetrieval` (the `finally` that disposes the
  bound stays, `:170-172`): a `RetrievalFaultError` is logged the same
  way, captured at its stage with reason `unexpected` and its partial,
  and the phase rethrows `error.cause`, never the wrapper. Any other
  throw from that block, such as composing the embed deps (`:129`), is
  captured at stage `sync` with no partial and rethrown as it was.
- **An embedder failure the pass returns** is captured with its reason,
  `outcome.partial.stage` and its detail. A timeout inside the pass
  (`:233-240`) is captured as reason `call` with the timeout's detail at
  the stage the pass reached. It has two arms, and both are captured
  alike:
  - The failure arm, the one real embedders take: both backends raise an
    expiry as an `EmbedderCallError` (`lib/ai/embedding.ts:137-185`,
    `lib/embedder/local/cancel.ts:13-17`). Today's capture of it already
    reads `call`, with no stage and no detail.
  - The cancelled arm with the bound expired, a guard no shipped
    embedder reaches. Today the raw outcome goes to the capture
    (`per-turn-retrieval.ts:245`), which writes `failure_reason: null`.

  The phase's return value doesn't change.

- **A cancel writes nothing.** On every path here and in the resolve
  rule, an outer signal found aborted before the capture's write starts
  returns `aborted` with no capture and no rethrow, whether the bound has
  expired or not. One that lands during the write keeps the row
  ([What differs from the brief](#what-differs-from-the-brief)).
- **What the orchestrator sees** doesn't change: a non-embedder fault
  still arrives as the same thrown error, so the run fails with kind
  `orchestrator` (`lib/pipeline/runtime/orchestrator.ts:596`), never on
  the embedder surface. An empty pool still writes all three failure
  fields null.
- **A failed pass is captured light and spends no deep arm.** The closure
  passes `light` for every failure outcome, whatever is armed, and
  commits the arm only when a successful pass's capture was written
  (today any written capture spends it, `per-turn-retrieval.ts:227`). The
  arm stays one module flag here; 7b.9 makes it one per branch.

### The resolve rule (C5)

`retrievalPhase` arms the bound (`per-turn-retrieval.ts:40`), and
`boundedRetrieval` runs the resolve, the pre-reads and the pass under
it. Only the provider probe and the pass take the bounded signal: the
installed-models listing, the stored-dims read and the pre-reads run on
past an expiry. So the phase reads `bounded.expired()` as soon as the
resolve settles, before any other await, and again before it calls
`runRetrieval`. Four outcomes before the pass:

- **The resolve returns a failure**, the bound not expired
  (`per-turn-retrieval.ts:67`): captured at stage `resolve`, reason
  `init`, with its detail, and returned unchanged. `resolveStoryEmbedder`
  (`lib/pipeline/definitions/blocking-embed.ts:25-51`) returns four
  kinds, all reason `init`:
  - a config that doesn't resolve (`:37`), its detail naming one of the
    five reasons in `lib/embedder/resolve-config.ts:22-30`;
  - a provider the settings no longer hold (`blocking-embed.ts:63-66`);
  - a failed dimension probe (`:67-72`), "no probe wired" included;
  - a served dimension none of the story's vectors are stored at
    (`:44-49`).
- **The resolve throws** (`per-turn-retrieval.ts:59-63`): captured at
  stage `resolve`, reason `unexpected`, then rethrown as it was. Two
  reads inside it can reject: the installed-models listing for a local
  story, and the stored-dims read for a provider one (`storyVectorDims`,
  `lib/embedder-swap/app-deps.ts:658-673`). The reason never comes from
  the error's class: a missing desktop bridge throws an
  `EmbedderInitError` (`lib/embedder/local/runtime.ts:24-30`) and is
  still `unexpected`. Settled 2026-12-22: both reads keep the generic
  `orchestrator` error, with no fix action. Switching embedder doesn't
  repair a failed read, and canon keeps such a fault off the embedder
  surface
  ([generation-pipeline.md → Fatal error categories](../../../../generation-pipeline.md#fatal-error-categories)).
- **The bound expires before the pass**: captured at the stage the phase
  had reached, `resolve` or `pre_read`, with reason `call` and the
  timeout (`per-turn-retrieval.ts:235`) as its detail. It is never
  captured at a pass stage, and the pass doesn't start. What the phase
  returns depends on the step the expiry landed in:
  - _The resolve returns a failure after it_, as it does when the bound
    cuts off the provider probe: the phase returns that `init` failure
    unchanged. The run reads `init` and the capture `call`, on purpose
    (settled 2026-12-22): an embedder that can't answer within the bound
    is too slow to use, so the run reads it as unusable, and the capture
    keeps the timeout.
  - _The step itself succeeds_, as the listing, the stored-dims read or
    a pre-read can: the phase returns the embedder `call` failure a
    timeout returns (`:233-240`). Today it goes on and starts the pass
    under an aborted signal.
  - _The step throws_: the throw's own rule holds, `unexpected` and
    rethrown.
- **A cancel lands** before the capture's write: no capture, and the
  phase returns `aborted`. It
  checks its outer signal in the resolve's catch and again after the
  resolve (`:61`, `:66`); both checks stay ahead of every capture.

### The gate (C5)

- `captureProbe` reads `isDiagnosticsEnabled()` from `lib/diagnostics`
  where it reads the stored switch (`per-turn-retrieval.ts:183`), at
  capture time, so a development build captures with the stored switch
  off. The story gate stays the pass-start snapshot (`:184`). The
  file's `appSettingsStore` import goes, and so does its exemption from
  the lint rule that keeps phases off the live settings store: the file
  leaves the rule's `ignores` (`eslint.config.js:371`), and the rule's
  message (`:382`) stops naming it.
- The tests' seam: `setAppGate` in
  `lib/pipeline/definitions/per-turn-retrieval.test.ts:404-410` writes
  settings and rehydrates, which the default-off thunk
  (`lib/diagnostics/core/gate.ts:3-5`) ignores. It configures the gate
  thunk instead, reading a test-owned value on each call, so the two
  mid-pass toggle tests keep their meaning, and the gate is reset after
  each test.

### The redundancy classifier

- `classifyQueryRedundancy` in `lib/probe/redundancy.ts` takes a capture
  query's `source`, `redundancy` and `redundancy_k` and returns one of
  five kinds, by the rules in
  [memory-probe.md → Queries tab](../../../../ui/screens/memory-probe/memory-probe.md#queries-tab):
  `absent` (a fixed slot, or an unmeasured Q4), `ok`, `small_corpus`
  (with whether it would have warned), `warn`, and `invalid` (with its
  reasons and the raw values, never clamped). The constants are
  `REDUNDANCY_WARN_THRESHOLD = 0.6` (inclusive),
  `REDUNDANCY_WARN_MIN_K = 5` and `REDUNDANCY_K = 10`. Range checks are
  written positively so `NaN` can't pass, and the implied count must be
  an integer within `1e-6`.
- `REDUNDANCY_K` joins `lib/retrieval`'s barrel. It is exported from
  `lib/retrieval/constants.ts:43` but not from the barrel
  (`lib/retrieval/index.ts:5`), which canon's "re-exported from
  `lib/retrieval`" assumes.
- The `unmeasured` line's two wordings, which read `failure_stage`, are
  the screen's.

### The dev route

- `app/dev/probe-captures.tsx` shows a failed capture's reason, stage
  and detail on its row (`:107-110`), so the format can be checked
  before the screens exist. Floor names and sources show in its existing
  JSON viewer. 7b.9 removes the route.

### Canon and comments this PR edits

- [probe.md → Capture cost](../../../../memory/probe.md#capture-cost):
  "Capture write is in-transaction with the ranker output" becomes the
  capture's own transaction, as
  [When a capture is written](../../../../memory/probe.md#when-a-capture-is-written)
  already says.
- probe.md's two bump passages (the floor bullet under What gets
  captured, and the co-occurrence paragraph under Failed captures) name
  the one bump to version 8 that carried both, in place of the
  either-or wording.
- [probe.md → Failed captures](../../../../memory/probe.md#failed-captures):
  it places a bounded timeout at `query_embed` only. It gains the expiry
  before the pass: a bound that expires at `resolve` or `pre_read`
  writes reason `call` with the timeout as its detail, and the run still
  returns the resolve's own `init` failure when the resolve returned
  one.
- probe.md → Followups → v1-internal: "Simulator math validation" is
  resolved by the identity tests. The resolution goes into the
  Simulator contract's text and the entry goes.
- `data-model.md:340` and `:1845`: "no-op while enabled is off" becomes
  the effective gate (`isDiagnosticsEnabled()`).
- [observability.md → Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory):
  the `retrieval.*` line (`:296`) gains `unexpected_failed`.
- Comments this slice makes wrong: the version history in
  `probe-capture-types.ts:117-121`; the gate comment at
  `per-turn-retrieval.ts:180-182`; the cancelled-arm comment at
  `payload.ts:298-299`; and `lib/embedder/types.ts:81-86`, which says
  `EmbedderErrorKind` is what the capture's `failure_reason` stores.

## Scope: out

The probe's screens are Slices 7b.7 to 7b.10
([milestone.md → The probe's screen slices](../milestone.md#the-probes-screen-slices)),
as the second planning pass cut them (2026-12-27).
Theirs, not this slice's:

- the capture list and its payload-free read, the header and delete,
  the `Not in the story now` tag, the tab's badge, and the count of
  failed writes (7b.7);
- the seven sections, the failed capture's notice and its stage labels,
  and the Queries tab's rendering of the classifier (7b.8);
- the deep arm per branch, and export (7b.9);
- the values panel, and how the screen says a result isn't exact
  (7b.10).

Owned elsewhere:

- Story Settings · Memory's Probe section, the only writer of
  `probe_mode_active`, its stats, `Clear all captures` and the
  failed-write line (7b.7); the reader's probe action and the `deep`
  checkbox (7b.9).
- Removing `app/dev/probe-captures.tsx` (7b.9).
- The hub's `probe` tab, a placeholder until 7b.7
  ([Slice 7b.4](./04-hub-shell-calls-logs.md)).
- The resolve itself, its reasons, its probe and the bound, which Slices
  7.5 and 7.12 shipped. This slice captures around them.
- The close's own embed
  (`lib/pipeline/definitions/close-agent/close-happenings.ts`), which
  writes no capture. A probe the bound cuts off stays `init` there too,
  and `close-happenings.test.ts:901-921`, which pins it, doesn't change.
- Widening `RankAllInput`: decided against, and the carried item closes
  with no work (C5).
- Cross-capture aggregation and multi-turn playback (parked by
  [probe.md → Followups](../../../../memory/probe.md#followups)).
- A cheaper deep encoding, which canon names as a lever only
  ([probe.md → Capture cost](../../../../memory/probe.md#capture-cost)).

## Acceptance criteria

The simulator, in `lib/probe/simulate.test.ts` unless named:

1. **Identity.** Over every fixture, light and deep, an empty edit
   returns all five types faithful, every row unchanged, and the
   captured selection order, `drop_reason`, `mmr_rank`, `mmr_score`,
   `final_score` and funnel. This test is the first task's and lands
   before the rest of the simulator.
2. **Light budgets.** On a light capture with no keyword injections, a
   lower and a higher budget for each type return the selection, drop
   reasons and funnel that `rankPerType` returns over the same pool
   with that budget.
3. **Light threshold.** On the two-trap fixture, a raised and a lowered
   `minScoreThreshold` return what `rankPerType` returns with that
   threshold, the bypassed row seated and the later higher-scoring row
   dropped where the ranker does so.
4. **Deep edits.** On a deep capture, a `weights` edit and a
   `lambdaDiv` edit return what `rankPerType` returns over the pool with
   those parameters.
5. **`keyword-seats`.** On light and deep captures under `inject` that
   hold rows of both kinds, with the cascade on at a depth of 2 or more, a
   budget edit up and one down on `entities` mark both `entities` and the
   untouched `lore` not faithful with reason `keyword-seats`, and the same
   with the edit on `lore`. With the cascade off, or on at depth 1, each
   marks the edited type alone. On a
   cascade capture whose injections hold entity rows only, an `entities`
   budget edit still marks `lore`, and a `lore` budget edit marks
   neither. A
   `minScoreThreshold` edit alone leaves both faithful; on a capture
   with no injections a budget edit leaves both faithful; an edit equal
   to the captured budget leaves both faithful.
6. **`chapter-boost`.** On a light capture, a threshold edit that changes
   which chapters are selected marks `happenings` not faithful with
   reason `chapter-boost`, and one that leaves the chapter set unchanged
   leaves it faithful; on a deep capture, an edit that changes the
   chapter set does the same. `chapters`, `threads` and an untouched
   `entities` stay faithful.
7. **Refusals.** The typed error, asserted by class, for: a failed
   capture; a light capture with a `weights` edit; a
   `minScoreThreshold` of 1.5; a budget of -1.
8. **`pre-filtered-row`.** On a deep capture whose happenings hold a
   pre-filtered tail, a `kwBoost` edit that lifts a tail row into the
   kept set returns `happenings` as a refusal naming `pre-filtered-row`
   and the other four types as simulations, without throwing. A deep
   capture with one row's `vector` removed, or one happening's
   `common_knowledge` removed, throws out of the call instead of
   returning that type as `pre-filtered-row`.
9. **Pure.** With the payload deep-frozen, a simulation succeeds and the
   payload is unchanged after it. `grep -n "lib/stores" lib/probe/simulate.ts`
   prints nothing, and the module imports only types from `@/lib/db`
   (review check).
10. **Exported.** The simulator, its edit, result and error types, and
    `classifyQueryRedundancy` import from `@/lib/probe` in the tests, and
    `pnpm lint` passes (deep imports fail `boundaries/dependencies`).

The format:

11. `CAPTURE_VERSION` is 8; a version-7 payload lands in
    `decodeCaptures`' corrupt lane and its row deletes
    (`lib/probe/read.test.ts`).
12. `assertCaptureShape` refuses, each into the corrupt lane: an unknown
    reason, an unknown stage, a non-string detail, a reason set with a
    null stage, a floor row with no `display_name`, an unknown `source`,
    and negative `tokens` (`lib/probe/validate.test.ts`).
13. `floorRowsOf` writes every row's name and source: all seven sources,
    with an in-scene item a holder lists as `held_item`, one lying here
    as `loose_item`, one both held and lying here as `held_item`, a plain
    in-scene item as `scene_entity`, and the three `always` kinds told
    apart by `target_kind` (`lib/probe/payload.test.ts`, which imports
    `StructuralFloorRow` and the sources' tuple from `@/lib/db`).
14. `failure_detail` reads `'unknown error'` for an empty message, and a
    1,001-character message is stored as 1,000 characters ending in `'…'`
    (`payload.test.ts`).
15. `grep -n "lib/embedder" lib/db/probe-capture-types.ts` prints nothing,
    and `pnpm typecheck` fails if `EmbedderErrorKind` gains a member the
    capture reasons lack (checked once by hand, recorded in the PR).

The pass and the phase:

16. A non-invariant throw at each of the eight stages rejects with
    `RetrievalFaultError` carrying that stage, the original error as its
    cause and the partial reached; a `VectorInvariantError` in the KNN
    stage returns the failure arm with `partial.stage` `knn`; a failed
    sync embed and a failed query embed read `sync` and `query_embed`
    (`lib/retrieval/run.test.ts`).
17. Each failure the resolve returns writes a capture with reason
    `init`, stage `resolve` and the returned detail,
    `embedding_model_id` null for an empty model id and the setting's
    otherwise, `prompt_buffer_tokens` 0, the three absent query slots
    and an empty floor and pools: an unconfigured embedder, a provider
    the settings no longer hold, a dimension probe that fails inside the
    bound, and a served dimension none of the story's vectors are stored
    at. The phase's result is what it is today
    (`lib/pipeline/definitions/per-turn-retrieval.test.ts`).
18. A resolve that throws writes a capture with reason `unexpected` and
    stage `resolve`, and the phase rejects with that same error: the
    installed-models listing rejecting with a plain `Error`, the same
    with an `EmbedderInitError`, and the stored-dims read rejecting on a
    provider story (same file).
19. A cancel landing during the resolve returns `aborted` and writes no
    capture, with both gates on: during the listing, during a listing
    that then rejects, and during the probe (same file, whose cases at
    `:597`, `:618` and `:693` assert the return alone). A cancel landing
    after the bound has expired reads the same.
20. A pre-read that throws writes a capture with reason `unexpected`
    and stage `pre_read`, logs `retrieval.unexpected_failed`, and the
    phase rejects with that same error; with the signal aborted it
    returns `aborted`, writes nothing and doesn't reject (same file).
21. A pass that rejects with a `RetrievalFaultError` at `knn` writes a
    capture with reason `unexpected`, stage `knn` and the partial's
    queries and floor, and the phase rejects with the cause itself, not
    the wrapper; with the signal aborted it returns `aborted`, writes
    nothing and doesn't reject (same file).
22. A timeout inside the pass writes reason `call`, the stage the pass
    reached and the timeout's detail, from the failure arm and from the
    cancelled arm with the bound expired; a failed sync embed writes
    stage `sync` (same file).
23. With the gate thunk on and the stored switch off, a pass with
    `probe_mode_active` writes a capture; with the thunk off and the
    stored switch on, it writes none; the mid-pass toggle tests pass
    (same file).
24. An empty pool writes all three failure fields null (same file).

The rest of [the resolve rule](#the-resolve-rule-c5) (same file):

25. Each of the five config reasons, `no-model`, `no-provider`,
    `missing-local-integration`, `model-not-installed` and
    `model-files-missing`, is captured at `resolve` with reason `init`
    and named in the detail.
26. A bound that expires before the pass is captured with reason `call`
    and the timeout as its detail, and `runRetrieval` isn't called:
    - during the provider probe: stage `resolve`, and the phase returns
      the resolve's own `init` failure;
    - during the listing, and during the stored-dims read, each then
      succeeding: stage `resolve`, and the phase returns the embedder
      `call` failure a timeout returns;
    - during a pre-read that then succeeds: stage `pre_read`, and the
      phase returns the same `call` failure.

What the other slices need kept (C7):

27. **The gate stays live (Slice 7.15).** It is read at capture time,
    never from the run's settings snapshot, whose type leaves
    `diagnostics` out (`lib/pipeline/types.ts:160`).
    `grep -n "isDiagnosticsEnabled()" lib/pipeline/definitions/per-turn-retrieval.ts`
    prints the gate read,
    `grep -n appSettingsStore lib/pipeline/definitions/per-turn-retrieval.ts`
    prints nothing, `grep -n per-turn-retrieval eslint.config.js` prints
    nothing, and `pnpm lint` passes. Criterion 23's mid-pass toggle
    tests pass.
28. **Slice 7b.1:** the `retrieval.*` line of
    `observability.md`'s Subsystem emission inventory names
    `retrieval.unexpected_failed`. `eslint.config.js` keeps 7b.1's narrowed
    console rule, and Slice 7c.7's added name, if either has landed.

The classifier, the route, canon and gates:

29. `lib/probe/redundancy.test.ts` covers each kind at its boundaries:
    0.6 at k 5 (3 of 5) warns; 0.5 at k 10 (5 of 10) is `ok`; 0.75 at
    k 4 (3 of 4) is `small_corpus` that would have warned; 1 at a k of
    11 and 0.5 at a k of 0.5 are `invalid` on their k; 0.5 at k 3 (1.5
    of 3) is `invalid` on its count; `NaN` is `invalid`; a fixed slot with a value is
    `invalid`; a half-null pair is `invalid`; a fixed slot with both
    null and a Q4 with both null are `absent` with their reasons.
    `lib/probe/redundancy.ts` takes `REDUNDANCY_K` from `@/lib/retrieval`,
    and `pnpm lint` passes.
30. On the dev route in a desktop development build, a capture from a
    turn whose embedder is unconfigured shows its reason, stage and
    detail (manual check, recorded in the PR).
31. `pnpm test:e2e -- retrieval-q4` passes with the version at 8, after
    `pnpm build:web`.
32. The canon and comment edits under Scope: in are in the PR (review
    check).
33. Mutation checks, recorded in the PR (copy aside, restore with `cp`,
    never `git stash`): criterion 1 fails with the light walk skipping
    the latch on a bypassed row, and with it ordering rows by
    `mmr_score`; criterion 5 fails with the `keyword-seats` check
    removed, with it marking the edited type alone, and with it ignoring
    the captured cascade; criterion 6
    fails with the chapter comparison removed; criterion 8 fails with
    `replayType`'s refusal let through as a throw, and with every
    replay throw mapped to the refusal; criterion 18 fails with the
    reason read off the error's class; criterion 21 fails
    with the wrapper rethrown; criterion 23 fails with the gate put back
    on the stored switch; criterion 26 fails with either expiry check
    removed.
34. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck`, `pnpm test:run`, `pnpm bench:probe` and
    `pnpm lint:docs` pass. On a many-core
    machine the whole Storybook project aborts
    ([parked](../../../../parked.md#the-storybook-project-aborts-on-many-core-machines)):
    there, run `--project unit` whole and the stories in about six
    chunks, with CI as the whole-project run.

35. If [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
    has landed
    ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)):
    `assembleCandidates` in `lib/retrieval/run.ts` keeps its three calls
    of 7c.8's `happeningRenderedText`, `threadRenderedText` and
    `chapterRenderedText`, and this slice's diff there touches none of
    them; `lib/retrieval/index.ts` keeps the names 7c.8 appends
    (`readStructuralFloor`, `readRowCosts` and the three row texts)
    beside this slice's `REDUNDANCY_K` and `RetrievalFaultError`; the
    comment at `per-turn-retrieval.ts:276-279` stays removed; and 7c.8's
    tests under `lib/retrieval/` pass unedited.

What the probe's screens need:

36. A capture of a normal turn carries the run's action id, the tail's
    position, the first 120 characters of the user action, the open
    chapter's number (one past the highest closed, 1
    with none closed), and the story's whole `keywordRetrieval`; so does a
    capture of a failure at `resolve`, whose query slots are absent. No payload has a `chapter_id`
    (`lib/pipeline/definitions/per-turn-retrieval.test.ts`,
    `lib/probe/payload.test.ts`).
37. After a whole turn, the capture's `action_id` equals the `action_id`
    on the reply's `story_entries` create delta, and after a regenerate
    the new capture's equals the new reply's while the first capture's
    matches no reply (an integration test over `submitTurn` and
    `regenerateTurn`).
38. Entity candidates carry kind and status, thread candidates status,
    chapter candidates their number, and the other types none of them;
    the ranker's results over the existing fixtures don't change
    (`lib/probe/payload.test.ts`, `lib/retrieval/source-rows.test.ts`,
    `lib/retrieval/ranker.test.ts`).
39. The written `summary` parses under its schema and agrees with the
    payload stored beside it, for a light, a deep and a failed capture;
    a capture failed at `resolve` still names its action's words
    (`writer.test.ts`). The migration leaves `probe_captures` empty with
    `payload` its last column, and
    `grep -rn --exclude-dir=migrations "payload_size\|payloadSize" lib app e2e`
    prints nothing: the old migrations keep the name.
40. With the arm set, a failed pass writes a light capture with no
    vectors and leaves the arm set, and the next successful pass writes a
    deep one and clears it (`per-turn-retrieval.test.ts`). It fails with
    the failure path passing the armed mode through (mutation check,
    recorded in the PR).
41. If [Slice 7b.5](./05-delta-log.md) has landed with its index, or
    Milestone 7c's
    [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
    with its column: `lib/db/migrations` keeps theirs, this slice's
    journal entry follows them, and `pnpm db:check` passes.

## Tests

- **Unit (vitest, `--project unit`).**
  - `lib/probe/simulate.test.ts`, new, holds criteria 1 to 9. Its
    fixtures come from the production ranker and pass through the real
    write and decode path; the oracle for every edit is `rankPerType`
    run over the same pool with the edited parameters, never an
    expected value derived from the code under test.
  - `lib/probe/redundancy.test.ts`, new, a table of cases per kind.
  - `lib/probe/payload.test.ts`, `validate.test.ts` and `read.test.ts`
    for the format; `lib/retrieval/run.test.ts` for the stages, a stage
    reached by failing a dependency where one exists and by mocking the
    stage's function where the stage is pure;
    `lib/retrieval/ranker.test.ts` keeps passing over the lifted walk.
  - `lib/pipeline/definitions/per-turn-retrieval.test.ts` for the
    phase's paths and the gate, on its `probeDb` with real captures read
    back. Its `storyVectorDims` mock (`:94`), which always answers an
    empty list, becomes one each test can set.
  - Every new assertion is mutation-checked; a green run alone doesn't
    show it can fail.
- **E2E (desktop).** No new spec. `e2e/tests/retrieval-q4.spec.ts`
  moves to version 8.
- **Storybook.** None: no component.
- **Device.** None: nothing here is native-specific.

## Open questions

None open. Both questions this doc carried were decided at planning; the
answers are in [Implementation notes](#implementation-notes).

## Implementation notes

### Developer decisions

- **`failure_detail` redacts secrets.** `captureFailureDetail`
  (`lib/probe/payload.ts`) builds every one: redact, trim,
  `'unknown error'` when empty, then the cap. Redaction comes first so a
  key the cap would split still matches whole.
  `retrieval.unexpected_failed` logs the same text. For a query Drizzle
  wrapped, the text is SQLite's reason, not the wrapper's SQL.
  _Provisional:_ the alternative keeps both.
- **One abort-aware resolve.** `settleResolve`
  (`lib/pipeline/definitions/blocking-embed.ts`) serves the retrieval
  phase and the chapter close, so the rule that a cancel outranks
  whatever the resolve raised or returned lives once. The close ignores
  the `expired` it returns.
- **`keyword-seats` reads the cascade that can run, not the flag.** The
  other type is marked only with `cascadeMaxDepth` at least 2: at depth 1
  nothing crosses types, and the flag alone would mark an exact result.
- **Rows skipped for budget include cut keyword rows.** Planning's rule
  (I6) counted pool rows alone, on the reason that a cut keyword row stays
  in its ranked pool and counts there. A match outside every query's KNN
  cut is in no pool, so it was counted nowhere. It now adds one to
  `skipped_for_budget`; one a pool holds still counts by its pool outcome
  alone. `CAPTURE_VERSION` stays 8: no version 8 capture was written on
  `main` before the change.
- **A provider key is redacted from a failure's text.** The capture hid
  a key that an embed error quoted, while the same text went raw into the
  logs and the story's failure entry. That gap was older than the slice.
  The text is now redacted where it is built, in
  `describeProviderError` and `recognizeOverflow`
  (`lib/ai/transport/classify-provider-error.ts`), for every provider
  call ([observability.md → Privacy](../../../../observability.md#privacy)).
  The call log's copy of a refused response's body is redacted too
  ([Header redaction](../../../../observability.md#header-redaction)), so
  an error body on 7b.4's Call log can show `***`.

### What differs from the brief

- **A cancel that lands during a capture's write keeps the row**, and the
  phase still returns `aborted`. The check sits once, around the whole
  phase, so every failure path obeys it. _Provisional:_ the alternative
  is to delete the row when the signal is aborted after the write, which
  can't bring back a capture the write evicted.
- **The prompt buffer is counted only for a capture being written**, in
  `buildCapturePayload`, inside the writer's `try`. Counting it where the
  buffer is read would cost every turn, probe on or off.
- **A bound that expires before the pass logs `retrieval.embed_failed`**
  when the phase returns the timeout, as an in-pass timeout does. A
  resolve failure returned after an expiry stays unlogged.
- **Both length caps count code points** (`failure_detail`,
  `action_excerpt`), so neither splits a surrogate pair. The excerpt is
  `''` when the branch's last entry isn't a user action.
- **A refused `chapters` marks `happenings` `chapter-boost`**: the
  simulated chapter set is unknown, so it can't be shown unmoved.
- **A damaged capture fails loudly instead of simulating.** A read checks
  the blob's checksum. The shape guard also proves `funnels`,
  `params.retrievalBudgets`, the captured cascade, each keyword
  injection's kind, identity, seat and cost, and each pool row's kind and
  identity. Both paths throw on a pool that doesn't match its funnel, on an
  id a type holds twice, on a row with no `selected` flag, on a ranked row that lost its rank, score,
  bypass flag or cost, and on a pre-filtered row that carries one. Without
  that, such a row came back as a faithful result or as
  `pre-filtered-row`. An edit can't supply a budget the
  capture lacks: the call is refused.
- **Raising the threshold moves nothing on the two-trap fixture**: every
  row after the bypassed one is already dropped. Criterion 3's raised
  move is shown on the chapter-boost fixture.
- **The migration was generated in two passes and merged.** One pass that
  drops and adds columns in one table makes drizzle-kit ask whether a
  column was renamed, and that prompt refuses without a TTY, so an
  unattended run writes nothing.

### For the probe's screens

- `SimulationRefusedError.refusal` is a union on `reason`:
  `failed-capture`, or `out-of-range` and `light-capture-edit` with the
  `field` they refuse, a path under `params` (`ranker.weights.action`,
  `retrievalBudgets.lore`).
- `StoredCapture.storedSize` is `length(payload)`, and
  `captureSummarySchema` parses the row's `summary`; both come from
  `@/lib/probe`.
- What the simulator's results ask of the screens is in the milestone's
  [The probe's screen slices](../milestone.md#the-probes-screen-slices).
