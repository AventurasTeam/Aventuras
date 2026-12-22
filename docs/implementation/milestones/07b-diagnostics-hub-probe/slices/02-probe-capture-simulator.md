# Slice 7b.2 — Probe capture format and simulator engine

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** none. Startable on day one
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** Slices 7b.7 and 7b.8, the probe's screens, which have no
  slice docs yet ([The probe's screen slices](../milestone.md#the-probes-screen-slices)).
  7b.7 reads the capture format; 7b.8 reads the simulator.
- **Pairs with Milestone 7, no edge
  ([C7](../milestone.md#c7--shared-files)).**
  `lib/pipeline/definitions/per-turn-retrieval.ts` with
  [Slice 7.5](../../07-providers-app-settings-onboarding/slices/05-local-embedder-health.md),
  which makes the embedder resolve async, and
  [Slice 7.12](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md),
  which puts a dimension probe and the run's bound inside it. This slice
  owns the capture closure and the phase's failure paths. Whichever of
  the three lands later keeps all four parts of C5's resolve rule
  (criteria 17 to 19, 25 and 26).
- **Pairs with Milestone 7's
  [Slice 7.15](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md),
  no edge.** Its criterion 6 checks that the retrieval phase's
  diagnostics read stays live, by grepping the store read at
  `per-turn-retrieval.ts:159-162`, which this slice moves onto
  `isDiagnosticsEnabled()`. 7.15's doc looks for the gate call instead
  if this slice landed first; criterion 27 keeps the read live if 7.15
  landed first.
- **Shares one doc line with
  [Slice 7b.1](./01-capture-engine.md), unordered.**
  `observability.md`'s `retrieval.*` inventory line (`:284`): 7b.1
  rewrites it from the code's kinds and this slice adds
  `retrieval.unexpected_failed`. The second to land keeps both
  (criterion 28, the mirror of 7b.1's criterion 38).
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  Three files with
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md);
  the second to land keeps the other's lines (criterion 35):
  - `lib/retrieval/run.ts`. 7c.8 turns the three inline row texts in
    `assembleCandidates` (`:843-847`, `:878`, `:901`) into named
    functions in `lib/retrieval/rendered-text.ts` and calls them there,
    a three-line edit, so its row-cost measure and the ranker price one
    text. This slice adds its stages in `runRetrievalPass`; neither
    touches the other's lines, and 7c.8 edits no line of `ranker.ts`.
  - The retrieval barrel, `lib/retrieval/index.ts`: both append exports.
  - `lib/pipeline/definitions/per-turn-retrieval.ts`: 7c.8 removes the
    stale comment (`:255-258`) that says the Story Settings warning
    doesn't exist yet; this slice owns the capture closure and the
    phase's failure paths.
- **Contracts:** provides
  [C5](../milestone.md#c5--the-probe-capture-and-the-simulator) whole.
  Follows C7 and [C8](../milestone.md#c8--canon).
- **Gated by C8:** nothing.
- **Size:** about 20 tasks: the identity run 3 (captured fixtures, the
  light walk, the deep path), the edit, its refusals and the result 2,
  the two faithfulness reasons 2, the format 4 (failure types and the
  payload, floor rows, the validator and decode, the bump with its
  fixture sweep), the pass's stages 2, the phase's failure paths 3, the
  gate 1, the redundancy classifier 1, the dev route and canon 2. If
  planning lands well past twenty-four, the split is in two:
  the capture format, failure capture, gate, classifier and dev route as
  one slice (one PR, the one bump, blocking 7b.7), and the simulator as
  the other (blocking 7b.8). Neither reads the other's work: the
  simulator reads only fields a version-7 capture already has.

## Goal

Every retrieval fault writes a capture naming its stage and detail,
every structural-floor row records its name and source, and a pure
simulator re-ranks a decoded capture under edited parameters and says,
per type, when its answer can't be trusted. This slice delivers the one
`CAPTURE_VERSION` bump that carries the failure taxonomy and the floor
fields, the failure stage tracked through the retrieval pass, the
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
embedder resolve returns before the capture closure exists, and any
other throw escapes the pass with no capture at all. Floor rows carry
an id and a token count, no name and no source. Deep captures replay
per type (`replayType`), but nothing simulates a light capture, nothing
compares a replay with the captured result, and nothing marks the edits
a capture can't answer faithfully. The probe's screens are designed in
a later session, so this slice builds engine only and adds no captured
field beyond the two designs already in canon.

## Required reading

- [milestone.md → C5](../milestone.md#c5--the-probe-capture-and-the-simulator),
  whole
- [milestone.md → C7](../milestone.md#c7--shared-files): the
  `per-turn-retrieval.ts` bullet
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "A retrieval failure is captured" and "The simulator reproduces a
  capture, and says when it can't"
- [milestone.md → Open questions](../milestone.md#open-questions):
  "Probe design session", for what this slice must not decide
- [probe.md → Scope](../../../../memory/probe.md#scope) (the effective
  gate)
- [probe.md → When a capture is written](../../../../memory/probe.md#when-a-capture-is-written)
- [probe.md → What gets captured](../../../../memory/probe.md#what-gets-captured--light-mode-default):
  the per-type pool, the structural floor and keyword injections
- [probe.md → Simulator contract](../../../../memory/probe.md#simulator-contract),
  whole: what the simulator does, the simulatable parameters, the
  [two traps](../../../../memory/probe.md#two-traps-in-re-walking-the-threshold)
  and the [non-simulatable parameters](../../../../memory/probe.md#non-simulatable-parameters)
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
- Slice 7.5 → [The resolver and its callers](../../07-providers-app-settings-onboarding/slices/05-local-embedder-health.md#the-resolver-and-its-callers)
  and Slice 7.12 → [The probe](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md#the-probe)
  (R17's run-time probe and the bound), for the resolve this slice
  wraps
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
  not tuned. A value equal to the captured one is no edit. A later
  field for per-row `pin_signal` overrides joins the object without
  changing a caller; this slice builds none.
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
  text and no token cost, so `replayType` refuses it
  (`replay.ts:52-56`), and that refusal stays the mechanism. The
  simulator doesn't let it end the call: that type's result is a
  refusal naming the reason `pre-filtered-row`, and the other four
  types' results come back as usual. It needs a pool larger than
  `preFilterTopN`, so it happens only at scale.
- **Only that refusal is caught.** `replayType` throws a plain `Error`
  for a promoted row, and plain errors too for a row with no vector
  (`:103-105`) and a happening with no `common_knowledge` (`:124-126`),
  which mean a corrupt capture. So the simulator passes its own
  `countTokens` (`ReplayOptions`, `:49`, called at `:162`) that throws a
  typed sentinel, and maps only that sentinel to `pre-filtered-row`.
  Every other throw from the replay propagates out of the call.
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

- **`keyword-seats`, on `entities` and `lore` together.** The edit
  changes either type's budget, in either direction, while the
  capture's `keyword_injections` holds a row of the edited kind, seated
  or cut. Both types are then marked, the untouched one included. A
  type's seat cap is a share of its budget
  (`lib/retrieval/injection.ts:153-159`, the cut at `:196-198`), a
  seated row leaves the ranked pool and a cut one stays
  (`ranker.ts:220-224`), and the capture stores neither the keyword
  mode nor the share (`lib/db/probe-capture-types.ts:102-108`). The
  other type is marked because, with the cascade on, a seated row's
  text is searched for both types' keywords at the next depth
  (`injection.ts:170-209`), and the capture doesn't record whether the
  cascade was on.
- **`chapter-boost`, on `happenings`.** The simulated chapter
  selection, compared as a set of ids, differs from the captured one,
  whatever edit caused it: a light threshold edit or a chapters budget
  edit included. `rankAll` derives the happenings' boost from the
  chapters that won budget (`ranker.ts:300-312`), the pass admits
  happenings by the same set (`lib/retrieval/run.ts:466-476`), and the
  replay rebuilds the boost from the stored flag (`replay.ts:91-97`).
- **Every other type is faithful.** A type marked not faithful still
  returns the result the engine computed; only `pre-filtered-row`
  withholds one. How a screen says any of this is the design session's.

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
  exported from `lib/db` (`lib/db/index.ts:67-73`).
- **The bump.** `CAPTURE_VERSION` goes from 7 to 8, once
  (`probe-capture-types.ts:122`), and its comment's history gains
  version 8. Both hard-coded 7s become 8
  (`e2e/tests/retrieval-q4.spec.ts:132`, `lib/probe/payload.test.ts:402`).
  Every capture written before it lists as corrupt and deletable. No
  migration: `probe_captures.embedding_model_id` and `failure_reason`
  are nullable `TEXT` already (`lib/db/system/system.table.ts:24-25`).
- **`CaptureOutcome`.** `CapturePayloadInput.outcome`
  (`lib/probe/payload.ts:52`) becomes a probe-owned union with no
  cancelled arm: a success arm carrying the pass's success, and a
  failure arm carrying `{ reason, stage, detail }` and the partial the
  pass reached, or null when it never started. `embeddingModelId`
  becomes `string | null` (`:38`). `failure_detail` is the error's
  message, trimmed, `'unknown error'` when empty, and capped at 1,000
  characters ending in `'…'`. A failure with no partial writes the
  three absent fixed query slots (`:125-134`), an empty floor, empty
  pools and injections, and zero stale counts. The cancelled branch at
  `:298-300` goes with the arm.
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

- **The capture closure moves above the resolve** (today `:158-207`,
  after the pass) and takes a `CaptureOutcome`. It reads only what the
  phase has reached: the tail and the story's settings from the working
  set (`:34-36`, `:43`), the prompt buffer's tokens as 0 and the scan
  text as empty until their reads finish, and the model id of the
  resolved config, else the story setting's, null when that is empty.
- **The resolve.** A failure `resolveStoryEmbedder` returns (`:40-41`)
  is captured at stage `resolve`, reason `init`, with its detail, and
  the phase returns it unchanged. That covers an unconfigured embedder
  and an unknown dimension (`blocking-embed.ts:25`, `:29-30`).
- **The pre-reads.** A throw from `readSceneSource`, `readPromptBuffer`,
  `readScanEntries` or the scan text's build (`:47-77`) is captured at
  stage `pre_read`, reason `unexpected`, keeping the buffer tokens or
  scan text already read, logged as `retrieval.unexpected_failed`
  (warn, with the stage and detail), and rethrown as it was.
- **The pass.** Around `runRetrieval` (the `finally` that disposes the
  bound stays): a `RetrievalFaultError` is logged the same way, captured
  at its stage with reason `unexpected` and its partial, and the phase
  rethrows `error.cause`, never the wrapper. Any other throw from that
  block, such as composing the embed deps (`:108`), is captured at stage
  `sync` with no partial and rethrown as it was.
- **An embedder failure the pass returns** is captured with its reason,
  `outcome.partial.stage` and its detail. A bounded timeout
  (`:212-219`) is captured as reason `call` with the timeout's detail at
  the stage the pass reached; today the raw cancelled outcome goes to
  the capture (`:224`), which writes `failure_reason: null`. The phase's
  return value doesn't change.
- **A cancel writes nothing.** On every path above, an aborted outer
  signal returns `aborted` with no capture and no rethrow, as canon has
  it for every cancel.
- **What the orchestrator sees** doesn't change: a non-embedder fault
  still arrives as the same thrown error, so the run fails with kind
  `orchestrator` (`lib/pipeline/runtime/orchestrator.ts:586`), never on
  the embedder surface. An empty pool still writes all three failure
  fields null. The deep arm is still committed only on a written capture
  (`:206`).

### The resolve rule, for the slices that rebuild it (C5)

Built now, against today's synchronous resolve, so that whichever of
7b.2, 7.5 and 7.12 lands later keeps it:

- a failure the resolve **returns** is captured at stage `resolve`,
  reason `init` (above);
- a **throw** from the resolve is captured at stage `resolve`, reason
  `unexpected`, then rethrown. Today only a programming fault throws
  there; after 7.5 the awaited listing read can reject
  (`lib/embedder/local/runtime.ts:100-103`, `runtime.native.ts:244-250`);
- a **cancel** during the resolve writes no capture and the phase
  returns `aborted`. The phase checks its outer signal after the resolve,
  which it doesn't today (`:41`). The outer signal aborted with the bound
  not expired is a cancel;
- a **bound that expires** before the pass starts is captured at the
  stage the phase had reached, `resolve` or `pre_read`, with reason
  `call` and the timeout as its detail. It is never captured as a pass
  timeout. The phase checks the bound after the resolve and again
  before calling `runRetrieval`. Its return value stays what it is for
  each case today: the resolve's own failure, or, once past the
  resolve, the embedder `call` failure a timeout returns (`:212-219`).
  This exists only once 7.12 starts the bound before the resolve.

### The gate (C5)

- `captureProbe` reads `isDiagnosticsEnabled()` from `lib/diagnostics`
  where it reads the stored switch (`:162`), at capture time, so a
  development build captures with the stored switch off. The story gate
  stays the pass-start snapshot (`:163`). The file's `appSettingsStore`
  import goes.
- The tests' seam: `setAppGate` in
  `lib/pipeline/definitions/per-turn-retrieval.test.ts:342-348` writes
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
  JSON viewer. 7b.8 removes the route.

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
- probe.md → Followups → v1-internal: "Simulator math validation" is
  resolved by the identity tests. The resolution goes into the
  Simulator contract's text and the entry goes.
- `data-model.md:339` and `:1839`: "no-op while enabled is off" becomes
  the effective gate (`isDiagnosticsEnabled()`).
- [observability.md → Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory):
  the `retrieval.*` line (`:284`) gains `unexpected_failed`. Slice 7b.1
  rewrites the same line from the code's kinds; the second to land
  keeps both (criterion 28).
- Comments this slice makes wrong: the version history in
  `probe-capture-types.ts:117-121`; the gate comment at
  `per-turn-retrieval.ts:159-161`; the `finally` comment at `:83-85`;
  the cancelled-arm comment at `payload.ts:298-299`.

## Scope: out

The probe's screens wait for one design session
([milestone.md → Open questions](../milestone.md#open-questions)). Its
items stay out of this slice, and no captured field is added for any of
them (C5):

- the probe's host and branch picker, the capture list, inspect,
  simulate's table and parameter panel, the failure banner and its
  stage labels, how a screen says an edit isn't faithful, and the
  Queries tab's rendering of the classifier (7b.7, 7b.8);
- the chapter pointer and `turn <m>`, which 7b.7 edits in the same
  closure later (C7);
- the per-type columns the capture doesn't carry, and how the list
  decodes payloads or gains summary columns;
- what the probe action opens on an AI entry, and the deep arm's scope;
- Re-capture, kept or dropped, with its `RetrievalFaultError` catch;
- per-row `pin_signal` overrides, beyond the edit's room for them;
- what the drift badge means, and the eviction and write-failure counts,
  which nothing records;
- correcting `memory-probe.md` against `probe.md`, and `retrieval.md`'s
  "probe reader-model is still open" note (`retrieval.md:238-242`),
  which turns on the Re-capture ruling and is one of the session's
  items ([milestone.md → Open questions](../milestone.md#open-questions),
  "Probe design session").

Owned elsewhere:

- Story Settings · Memory's Probe section, the only writer of
  `probe_mode_active`, its stats, `Clear all captures` and the
  write-failure banner; the reader's probe action and the `deep`
  checkbox (7b.7).
- `Apply to story settings`, which writes the five budgets only, and
  removing `app/dev/probe-captures.tsx` (7b.8).
- The hub's `probe` tab, a placeholder until 7b.7
  ([Slice 7b.4](./04-hub-shell-calls-logs.md)).
- `useDiagnosticsGate()` and the locked master switch (Milestone 7's
  [Slice 7.10](../../07-providers-app-settings-onboarding/slices/10-language-data-about-diagnostics.md)).
- The async resolve and its three reasons
  ([Slice 7.5](../../07-providers-app-settings-onboarding/slices/05-local-embedder-health.md));
  the run-time dimension probe, the bound before the resolve and the
  action id on the embed deps
  ([Slice 7.12](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md)).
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
   hold rows of both kinds, a budget edit up and one down on `entities`
   mark both `entities` and the untouched `lore` not faithful with reason
   `keyword-seats`, and the same with the edit on `lore`. On a capture
   whose injections hold entity rows only, an `entities` budget edit
   still marks `lore`, and a `lore` budget edit marks neither. A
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
17. An unconfigured embedder and an unknown dimension each write a
    capture with reason `init`, stage `resolve` and the returned detail,
    `embedding_model_id` null for an empty model id and the setting's
    otherwise, `prompt_buffer_tokens` 0, the three absent query slots and
    an empty floor and pools; the phase's result is what it is today
    (`lib/pipeline/definitions/per-turn-retrieval.test.ts`).
18. A resolve that throws writes a capture with reason `unexpected` and
    stage `resolve`, and the phase rejects with that same error (same
    file).
19. A cancel landing during the resolve returns `aborted` and writes no
    capture (same file, the signal aborted from a stubbed resolve).
20. A pre-read that throws writes a capture with reason `unexpected`
    and stage `pre_read`, logs `retrieval.unexpected_failed`, and the
    phase rejects with that same error; with the signal aborted it
    returns `aborted`, writes nothing and doesn't reject (same file).
21. A pass that rejects with a `RetrievalFaultError` at `knn` writes a
    capture with reason `unexpected`, stage `knn` and the partial's
    queries and floor, and the phase rejects with the cause itself, not
    the wrapper; with the signal aborted it returns `aborted`, writes
    nothing and doesn't reject (same file).
22. A bounded timeout writes reason `call`, the stage the pass reached
    and the timeout's detail, where today's capture reads null; a failed
    sync embed writes stage `sync` (same file).
23. With the gate thunk on and the stored switch off, a pass with
    `probe_mode_active` writes a capture; with the thunk off and the
    stored switch on, it writes none; the mid-pass toggle tests pass
    (same file).
24. An empty pool writes all three failure fields null (same file).

The resolve rule's pairs (C5, C7). The four parts: a returned failure
is captured at `resolve` with reason `init`; a throw at `resolve` with
reason `unexpected`, then rethrown; an expired bound at the stage
reached, `resolve` or `pre_read`, with reason `call` and the timeout as
its detail, never as a pass timeout; a cancel writes no capture and the
phase returns `aborted`. Whichever of 7b.2, 7.5 and 7.12 lands later
keeps all four.

25. **If Slice 7.5 has landed:** each of 7.5's three new reasons is
    captured at `resolve` with reason `init`; a resolve whose listing
    read rejects is captured at `resolve` with reason `unexpected` and
    the phase rejects with that error; a cancel landing during the
    awaited resolve returns `aborted` with no capture. If 7.5 hasn't
    landed, criteria 17 to 19 hold the returned, thrown and cancel
    parts against today's resolve, and 7.5 keeps them when it lands.
26. **If Slice 7.12 has landed:** a bound that expires during the
    resolve's probe is captured at `resolve` with reason `call` and the
    timeout as its detail; a bound that expires after the resolve and
    before the pass is captured at `pre_read` the same way; neither
    capture reads a pass stage or a pass timeout, and the phase returns
    what Scope: in (The resolve rule) names for each case. A
    probe failure the resolve returns, with the bound not expired, is
    captured at `resolve` with reason `init`; the outer signal aborted
    during the probe, with the bound not expired, returns `aborted`
    with no capture. If 7.12 hasn't landed, 7.12 keeps all four parts
    when it lands.

The other pairs (C7):

27. **Slice 7.15:** the capture's gate stays a live read at capture
    time, never a value from the run's settings snapshot.
    `grep -n "isDiagnosticsEnabled()" lib/pipeline/definitions/per-turn-retrieval.ts`
    prints the gate read and
    `grep -n appSettingsStore lib/pipeline/definitions/per-turn-retrieval.ts`
    prints nothing, whichever slice landed first; criterion 23's
    mid-pass toggle tests pass. If 7.15 has landed, its criterion 6's
    grep then prints no line of this file, which its doc expects.
28. **Slice 7b.1:** the `retrieval.*` line of
    `observability.md`'s Subsystem emission inventory names
    `retrieval.unexpected_failed`. If 7b.1 has landed, the kind is
    added to its rewritten line and the rewrite stays; if not, 7b.1
    keeps the kind when it rewrites the line (its criterion 38).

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
    removed, and with it marking the edited type alone; criterion 6
    fails with the chapter comparison removed; criterion 8 fails with
    `replayType`'s refusal let through as a throw, and with every
    replay throw mapped to the refusal; criterion 21 fails
    with the wrapper rethrown; criterion 23 fails with the gate put back
    on the stored switch.
34. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck`, `pnpm test:run`, `pnpm bench:probe` and
    `pnpm lint:docs` pass.

35. If [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
    has landed
    ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)):
    `assembleCandidates` in `lib/retrieval/run.ts` keeps its three calls
    of 7c.8's `happeningRenderedText`, `threadRenderedText` and
    `chapterRenderedText`, and this slice's diff there touches none of
    them; `lib/retrieval/index.ts` keeps the names 7c.8 appends
    (`readStructuralFloor`, `readRowCosts` and the three row texts)
    beside this slice's `REDUNDANCY_K` and `RetrievalFaultError`; the
    comment at `per-turn-retrieval.ts:255-258` stays removed; and 7c.8's
    tests under `lib/retrieval/` pass unedited.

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
    back.
  - Every new assertion is mutation-checked; a green run alone doesn't
    show it can fail.
- **E2E (desktop).** No new spec. `e2e/tests/retrieval-q4.spec.ts`
  moves to version 8.
- **Storybook.** None: no component.
- **Device.** None: nothing here is native-specific.

## Open questions

- **A failure before the pools spends an armed deep capture** on a
  capture with no vectors, as a failed sync does today. This slice
  keeps that; the deep arm's scope is the session's.

- **A rejected installed-models listing on the live resolve reaches the
  reader as an `orchestrator` error, so no embedder fix action is
  offered.** A desktop IPC failure reading the installed models rejects
  `resolveStoryEmbedder`; the phase rethrows and the orchestrator maps
  it to `orchestrator` (once 7b.2 lands it is also captured at stage
  `resolve` with reason `unexpected`, which is the slice doc's contract
  with 7b.2), so the reader shows a generic error rather than an
  `embedder` failure with its fix action. Found at Slice 7.5's PR
  review (2026-12-05). **Settled by** a fix action for that case, or a
  decision that a failed read keeps the generic error. Routed here from the triage inbox (2026-12-20), since this slice rebuilds that catch: its own criterion that the phase rejects with that error changes with the settle. The pass's recommended default is mapping the rejection to an `embedder` init failure (its fix action opens the Memory tab, which already has failed-listing copy), captured at stage `resolve` with reason `unexpected`.

- **The abort-aware embedder resolve is written twice.** Per-turn
  retrieval (`lib/pipeline/definitions/per-turn-retrieval.ts`) and the
  close's happenings (`lib/pipeline/definitions/close-agent/close-happenings.ts`)
  each wrap the awaited resolve in the same catch: a cancel ends the
  phase aborted whatever the listing raised, anything else is rethrown,
  and a cancel after the resolve outranks its failure. Slice 7.5's
  review left them apart because Slice 7b.2 adds its probe capture
  inside the retrieval copy's catch. Found at Slice 7.5's review
  (2026-12-05). **Settled by** one helper taking the signal and the
  resolve, once 7b.2's capture has landed, or a decision that the two
  stay apart. Routed here from the triage inbox (2026-12-20); settle it after the question above, which changes the catch's shape.

## Implementation notes

_Populated at finish: notable deviations from the plan and resolved developer decisions._
