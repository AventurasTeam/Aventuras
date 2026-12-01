# Diagnostics `HTTP_CALLS_CAP` Sizing, Body Eviction, and Close Turn-Capture Anchor

**Date:** 2026-11-30
**Status:** Integrated (2026-11-30)
**Scope:** M7.3 — [`docs/observability.md`](../observability.md), [`docs/ui/screens/diagnostics/diagnostics.md`](../ui/screens/diagnostics/diagnostics.md), [`docs/implementation/roadmap.md`](../implementation/roadmap.md), [`docs/followups.md`](../followups.md)

## Problem

Two M7.3 items lifted from the roadmap into [`followups.md`](../followups.md#ux) left the Diagnostics Hub's runtime substrate underspecified:

1. **`HTTP_CALLS_CAP` vs. chapter close and memory ceiling.** `httpCallSink` (`lib/diagnostics/sinks/http-call-sink.ts:9`) caps `httpCalls` at `200` rows. The original Nov 1 roadmap note cited 7 tasks × 24 steps = 168 calls/part, but Slice 5.10 raised `CLOSE_TASK_STEP_BUDGET` to `64` (`lib/pipeline/definitions/close-agent/run-task.ts:20`), giving a 1-part close a ceiling of `7 × 64 = 448` tool steps plus boundary, metadata, range-embed, and retry calls (~450–470 calls, plus `5 × 64 = 320` per extra part). Typical closes emit ~15–60 calls, each carrying a 60–150 KB+ chapter/part request body.
2. **Existing `residentActions` eviction deadlock.** `http-call-sink.ts:48-58` refuses to evict _any_ completed call whose `actionId` is still present in `turnCaptures` (cap `100` runs). Because normal turns emit 2+ calls (narrative + classifier/embed) and a single close can emit dozens to hundreds of calls under one `actionId`, all `HTTP_CALLS_CAP` slots lock up as turn-resident well before `turnCaptures` rotates; `evictIdx` returns `-1` and **every new HTTP call is silently dropped**, contradicting Tab 2's [buffer-truth caveat](../ui/screens/diagnostics/diagnostics.md#buffer-truth-indication-on-cross-cut-sections-per-turn-inspector).
3. **Unwired non-`per-turn` capture anchors and missing run summaries.** `orchestrator.ts:183` passes no `anchorEntryId` to `turnCaptureSink.beginTurn(...)` for any non-`per-turn` run (`chapter-close`, `periodic-classifier`, `suggestion-refresh`, etc.), even though [`observability.md → Anchor attribution`](../observability.md#anchor-attribution) specifies a uniform head-entry anchor. `TurnCapture` (`lib/diagnostics/types.ts:40-54`) also has no field for the `ch. 3` / `#44–47` run-summary hints specified in [`diagnostics.md → Turn tree`](../ui/screens/diagnostics/diagnostics.md#turn-tree--list-pane-per-turn-inspector). In addition, `orchestrator.ts` omits `PhaseEvent.durationMs` on `'exit'` (`line 338`) and passes bare `cause.reason` (`'phase-failure'`) rather than actionable failure detail into `endTurn`'s `outcomeReason` (`line 525`).

## Decision Summary

1. **Dual cap with body-only eviction on byte pressure (`httpCallSink`):**
   - Raise `HTTP_CALLS_CAP` from `200` to **`500`** rows.
   - Add a total retained-body byte ceiling: **`50 MiB`** desktop/web default (`HTTP_BODIES_BYTE_CEILING_DESKTOP`) and **`20 MiB`** native (`HTTP_BODIES_BYTE_CEILING_NATIVE`), configured at boot from `app/_layout.tsx` via `setHttpBodyByteCeiling(bytes)` so `lib/diagnostics` and `lib/boot/bootstrap.ts` stay free of `react-native` imports.
   - Replace the hard `residentActions` lock with **three-tier eviction** (Tier 1: oldest non-`in_flight` unattributed or non-turn-resident; Tier 2: oldest non-`in_flight` belonging to a finalized `TurnCapture`; Tier 3: oldest non-`in_flight` period). Whole-row eviction only skips when all 500 slots are literally `state === 'in_flight'`.
   - On byte pressure (after `beginCall` / `completeCall`, always protecting `in_flight` rows and the just-added/just-completed row), strip `requestBody` and `responseBody` to `undefined` and set `bodiesEvicted: true` on oldest candidates (same Tier 1 → Tier 2 → Tier 3 order) while preserving full row metadata (timestamps, method, URL, redacted headers, status, duration, `source`, `actionId`, `error`) up to the 500-row cap.
   - Track `lastEvictedTurnCallAt: number | null` on `diagnosticsStore` (updated only on whole-row eviction of a call with `actionId !== undefined`, wiped on `clearBuffers()`) for exact, zero-false-positive buffer-truth detection in Tab 2 (`lastEvictedTurnCallAt !== null && earliestRunStartedAt <= lastEvictedTurnCallAt`).
2. **Uniform head-entry `beginTurn` anchor (`orchestrator.ts`, `Pipeline.anchorMode`):**
   - Add optional `anchorMode?: 'head-entry' | 'produced-entry'` to `Pipeline` (default `'head-entry'`; `per-turn` declares `'produced-entry'`), keeping `lib/pipeline/runtime/` decoupled from `lib/pipeline/definitions/`.
   - In `beginRun`, when `anchorMode !== 'produced-entry'` and `isDiagnosticsEnabled()`, query the branch's head narrative entry (`story_entries.kind IN ('opening', 'ai_reply')`, ordered `position DESC, created_at DESC`, `LIMIT 1`) inside a fail-open `try/catch` and pass `anchorEntryId: head?.id` to `turnCaptureSink.beginTurn`. Every close (auto, manual, re-run), `chapter-summary-regen`, `periodic-classifier`, `suggestion-refresh`, and `translation-retry` groups cleanly at the top of Tab 2 under the head turn present at run start.
   - Restrict `handleEvent`'s `recordTargetEntry` hook to `pipeline.anchorMode === 'produced-entry'`.
3. **Typed `TurnCaptureSummary` union + orchestrator parity (`turnCaptureSink`, `diagnostics.md`):**
   - Add optional `summary?: TurnCaptureSummary` to `TurnCapture` and `turnCaptureSink.recordSummary(actionId, summary)` (direct sink call per `observability.md`'s no-event-bus contract).
   - Variants: `chapter-close` (`chapterId`, optional `sequenceNumber`, optional `rerun`), `chapter-summary-regen` (`chapterId`, `sequenceNumber`), `periodic-classifier` (`fromPosition`, `toPosition`), `suggestion-refresh` (`targetEntryId`), and `translation-retry` (`targetTable`, `targetId`).
   - Phases populate `summary` as soon as known (in-place updates for fresh closes: Phase 1 records `chapterId`, Phase 2 updates with `sequenceNumber`; re-runs set `sequenceNumber` and `rerun: true` in Phase 1; periodic classifier records the sent window after any prompt-budget trim).
   - Tab 2 formats summaries in the UI layer (keeping `lib/pipeline` i18n-clean), shows `closing…` for an in-flight fresh close before Phase 2 assigns `sequenceNumber`, includes the formatted summary in the run-scope detail context header (even when `outcome` is `failed`/`aborted`), and labels turns whose `anchorEntryId` was later reversed/deleted as `entry (removed)`.
   - Orchestrator populates `PhaseEvent.durationMs` on `'exit'` in `runNode` and passes concise error detail (`failure.reason`, `failure.kind`, `failure.failure`, or `pipelineErrorDetail`) as `outcomeReason` in `abortRun`.

## Approaches Considered

### Approach A (Selected) — Dual-cap body eviction + uniform head-entry anchor + typed `TurnCaptureSummary`

- **Pros:** Keeps all 500 call rows (timestamps, statuses, durations, `actionId`s) inspectable across large or multi-part closes while strictly bounding RAM (`~52 MiB` desktop / `~22 MiB` mobile) and never truncating retained prompts; eliminates the `residentActions` deadlock; keeps `lib/pipeline` free of English UI strings; renders Tab 2 synchronously with zero DB joins and survives aborts, zero-write passes, and chapter deletes.
- **Cons:** Adds `bodiesEvicted?: boolean` to `HttpCall`, `summary?: TurnCaptureSummary` to `TurnCapture`, `lastEvictedTurnCallAt` to `diagnosticsStore`, and four one-line `recordSummary` calls in pipeline phases.

### Approach B (Rejected) — Pre-formatted `summary?: string` on `TurnCapture`

- Same `httpCallSink` and head-entry anchor, but phases write literal display strings (`'ch. 3'`, `'#44–47'`).
- **Rejected because:** leaks English UI formatting into `lib/pipeline` (violating [`code-conventions.md`](../code-conventions.md)'s i18n boundary) and prevents Tab 2 from localizing or styling parts of the summary.

### Approach C (Rejected) — Read-side SQLite derivation of `ch. 3` / `#44–47` in Tab 2

- Leave `TurnCapture` untouched; derive chapter numbers and classifier windows by querying `chapters` and `deltas` by `action_id` at render time.
- **Rejected because:** fails for in-flight runs, aborted/failed runs (deltas reverse-replayed), zero-write passes, and deleted chapters, and adds async multi-branch DB queries to list rendering.

### Rejected `httpCallSink` Alternatives

- **Per-call body truncation (e.g. 128 KB char cap):** cuts off the tail of long-context prompts and structured replies precisely when debugging context-window or parse failures.
- **Whole-row eviction on byte pressure:** simpler UI, but drops entire call records (timestamps, statuses, durations) mid-way through a multi-part close.
- **Splitting `beginTurn` anchor (`end_entry_id` for manual/re-run closes and summary-regen):** buries a summary-regen of Chapter 1 far down the 100-capture buffer or creates orphan memory-only turns when `end_entry_id` predates the triggering head turn; auto-closes do not even know `end_entry_id` at `beginTurn`.

## Detailed Contract

### 1. `httpCallSink` Dual Cap & Body Eviction (`lib/diagnostics/sinks/http-call-sink.ts`)

- **Constants & config:**
  - `HTTP_CALLS_CAP = 500`
  - `HTTP_BODIES_BYTE_CEILING_DESKTOP = 50 * 1024 * 1024` (50 MiB, module default)
  - `HTTP_BODIES_BYTE_CEILING_NATIVE = 20 * 1024 * 1024` (20 MiB)
  - `setHttpBodyByteCeiling(bytes: number): void` (exported from `lib/diagnostics/index.ts`, called at boot from `app/_layout.tsx` on native; if lowered below current retained bytes, immediately runs body eviction) and `__resetHttpBodyByteCeiling(): void` for tests.
- **Type extension (`lib/diagnostics/types.ts`):**
  - `HttpCall` gains optional `bodiesEvicted?: boolean`.
- **Store extension (`lib/diagnostics/core/store.ts`):**
  - `diagnosticsStore` gains `lastEvictedTurnCallAt: number | null` (initial `null`, reset to `null` by `clearBuffers()` and `__reset()`, exposed on `DiagnosticsReadState`).
- **Byte estimation:**
  - `estimateBodyBytes(value)`: `0` when `undefined`; `value.length * 2` when `typeof value === 'string'`; `JSON.stringify(value).length * 2` (fallback `String(value).length * 2`) otherwise.
  - Stored per `HttpCall` object in a module-level `WeakMap<HttpCall, number>` (`requestBytes + responseBytes`). Summing across ≤ 500 rows on each `beginCall` / `completeCall` is O(N) (< 5 µs) and stays exact across `clearBuffers()` / `__reset()`.
- **Three-tier eviction helper (shared by row eviction and body eviction):**
  Given `turnCaptures` (building `residentActions: Set<string>` and `finalizedActions: Set<string>` where `endedAt !== undefined`), pick the oldest eligible index matching the first non-empty tier:
  1. `actionId === undefined || !residentActions.has(actionId)`
  2. `actionId !== undefined && finalizedActions.has(actionId)`
  3. Any remaining eligible row (completed/failed step of an in-flight run).
- **Row eviction (`beginCall` at `httpCalls.length >= 500`):**
  - Eligible predicate: `candidate.state !== 'in_flight'`.
  - If a victim is found and `victim.actionId !== undefined`, update `lastEvictedTurnCallAt = Math.max(state.lastEvictedTurnCallAt ?? 0, victim.startedAt)`.
  - If no victim exists (all 500 rows are `in_flight`), skip append and emit `logger.debug('provider.http_call_buffer_full', { cap: HTTP_CALLS_CAP })`.
- **Body eviction (`beginCall` and `completeCall`):**
  - Eligible predicate: `idx !== currentRowIdx && candidate.state !== 'in_flight' && !candidate.bodiesEvicted && bytesOf(candidate) > 0`.
  - Loop while `totalBytes > bodyByteCeiling`: strip the chosen victim to `{ ...row, requestBody: undefined, responseBody: undefined, bodiesEvicted: true }`, set its WeakMap entry to `0`, subtract its prior bytes from `totalBytes`. Stop when no eligible candidate remains (protecting `in_flight` rows and the single newest row even if it alone exceeds the ceiling).
- **Tab 3 / Tab 2 rendering:**
  - Row summary lines are unchanged.
  - Expanded `JSONBlock` (tablet+) and Raw JSON viewer Sheet (phone) on a `bodiesEvicted: true` row render all request/response headers, status, duration, and error as usual, with a muted inline note `(request and response bodies evicted to stay under the memory ceiling)` in place of body fields.
  - Tab 3's URL/body search matches URL only on `bodiesEvicted: true` rows.
  - Tab 2's Calls section shows `(some may have aged out — predates the call buffer's oldest entry)` iff `lastEvictedTurnCallAt !== null && earliestRunStartedAt <= lastEvictedTurnCallAt` (where `earliestRunStartedAt` is `run.startedAt` at run-scope and `Math.min(...runs.map(r => r.startedAt))` at turn-scope). Logs keeps its FIFO check against `logEntries[0].emittedAt`.

### 2. `turnCaptureSink` Anchor, `TurnCaptureSummary`, and Orchestrator Wiring

- **Pipeline declaration (`lib/pipeline/types.ts`):**
  - `anchorMode?: 'head-entry' | 'produced-entry'` on `Pipeline` (default `'head-entry'`).
  - `per-turn` (`lib/pipeline/definitions/per-turn.ts`) sets `anchorMode: 'produced-entry'`.
- **Orchestrator (`lib/pipeline/runtime/orchestrator.ts`):**
  - `beginRun`: after inserting the `pipeline_runs` marker, if `getPipeline(run.kind).anchorMode !== 'produced-entry' && isDiagnosticsEnabled()`, run a fail-open (`try/catch`) query on `storyEntries` (`branchId = run.branchId`, `kind IN ('opening', 'ai_reply')`, `ORDER BY position DESC, created_at DESC LIMIT 1`) and pass `anchorEntryId: head?.id` to `turnCaptureSink.beginTurn`.
  - `handleEvent`: call `turnCaptureSink.recordTargetEntry(run.actionId, event.entryId)` only when `getPipeline(run.kind).anchorMode === 'produced-entry' && event.action.kind === 'createStoryEntry' && event.entryId`.
  - `runNode`: capture `enteredAt = Date.now()` before `'enter'` and pass `durationMs: exitedAt - enteredAt` on `'exit'`.
  - `abortRun`: pass concise `outcomeReason` to `turnCaptureSink.endTurn`: `'user-cancel'` on user cancel; for failures, `failure.reason` (`provider` / `embedder`), `failure.kind` (`context-window` / `reply-cut-off`), `failure.failure` (`config-resolver`), or `pipelineErrorDetail(failure) ?? failure.kind` (`phase-logic` / `action-layer` / `orchestrator`).
- **`TurnCapture` & sink (`lib/diagnostics/types.ts`, `lib/diagnostics/sinks/turn-capture-sink.ts`):**
  - Add `summary?: TurnCaptureSummary` to `TurnCapture` and `turnCaptureSink.recordSummary(actionId: string, summary: TurnCaptureSummary): void` (no-op when `!isDiagnosticsEnabled()` or `actionId` not resident).
  - Phase write sites:
    - `chapter-close` fresh: `closeBoundaryPhase` (`parkRange`) records `{ kind: 'chapter-close', chapterId }`; `closeMetadataPhase` updates `{ kind: 'chapter-close', chapterId, sequenceNumber }` right after `nextSequenceNumber` (before emitting `createChapter`).
    - `chapter-close` re-run: `closeBoundaryPhase` (`parkRerunRange`) records `{ kind: 'chapter-close', chapterId, sequenceNumber: chapter.sequenceNumber, rerun: true }`.
    - `chapter-summary-regen`: Phase 1 (`chapter-metadata`) records `{ kind: 'chapter-summary-regen', chapterId, sequenceNumber }`.
    - `periodic-classifier`: `periodicClassifierPhase` records `{ kind: 'periodic-classifier', fromPosition, toPosition }` after window assembly/budget trim (skipped when `window.isEmpty`).
    - `suggestion-refresh`: `suggestionEmissionPhase` records `{ kind: 'suggestion-refresh', targetEntryId: target.id }`.
- **Tab 2 formatting (`docs/ui/screens/diagnostics/diagnostics.md`):**
  - Run-child Summary column: `failed`/`aborted` → truncated `outcomeReason` (muted italic); `completed`/in-flight → `per-turn`: `→ entry #<pos>` (or `—` before reply lands); `chapter-close`: `ch. <seq>` / `ch. <seq> · re-run` (or `closing…` before Phase 2 assigns `sequenceNumber`); `chapter-summary-regen`: `ch. <seq>`; `periodic-classifier`: `#<from>–<to>` (or `#<from>` when equal); `suggestion-refresh`: `→ entry #<pos>`.
  - Run-scope detail context header includes the formatted summary alongside kind, `actionId`, outcome badge, and duration (`chapter close · tr_92mp · failed · ch. 3 · 14:01:34 · 2.1s`).
  - Missing/reversed `anchorEntryId`: turn parent keeps grouping on `(branchId, anchorEntryId)` and falls back to `entry (removed)`.
- **Related M7.3 wiring note (`actionId` on provider embeddings):** `embedViaProvider` (`lib/ai/embedding.ts:60-65`) already accepts `actionId`, while `per-turn-retrieval.ts` and `close-agent/close-happenings.ts` currently omit it when calling `composeRetrievalEmbedDeps`. Thread `ctx.actionId` there alongside M7.3 so provider embedding calls during retrieval and close 3e attribute cleanly to their run.

## Adversarial Findings Checked

1. **Stale protection prose in `diagnostics.md:226` & `observability.md:52,840`:** Updated both docs so neither claims a hard `residentActions` eviction lock (which caused the deadlock) or a `200`-call cap.
2. **Import layering (`runtime/` vs `definitions/`, `lib/diagnostics` vs `react-native`):** `anchorMode` on `Pipeline` + inline `storyEntries` query keeps `orchestrator.ts` independent of `definitions/`; `setHttpBodyByteCeiling` called from `app/_layout.tsx` keeps `lib/diagnostics` and `lib/boot/bootstrap.ts` free of `react-native`.
3. **Unit-test safety & zero-overhead when off:** `beginRun`'s head-entry query runs only when `isDiagnosticsEnabled()` and is wrapped in fail-open `try/catch`, so tests with minimal DB mocks or empty `story_entries` never fail and production runs with diagnostics OFF pay zero DB queries.
4. **Zero-byte and single-oversized-call edge cases:** `bytesOf(candidate) > 0` prevents zero-body `GET` calls from being marked `bodiesEvicted: true`; excluding `currentRowIdx` ensures a single call larger than the byte ceiling stays inspectable until a subsequent call arrives.
5. **Zero-call run buffer-truth false positive:** Replacing `run.startedAt < buffer[0].at` with `lastEvictedTurnCallAt !== null && earliestRunStartedAt <= lastEvictedTurnCallAt` avoids false aged-out warnings on zero-call runs and stays accurate under tiered eviction.
