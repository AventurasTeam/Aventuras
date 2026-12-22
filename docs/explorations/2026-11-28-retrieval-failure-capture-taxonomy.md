# Non-embedder retrieval failure capture taxonomy

**Date:** 2026-11-28
**Status:** Integrated (2026-11-28)
**Addresses:**
[`followups.md → Non-embedder retrieval failure capture taxonomy (M7.3 / M7.5)`](../followups.md#data-model),
[`roadmap.md → M7.3 non-embedder retrieval fault`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)

## Problem

Today, `runRetrieval` (`lib/retrieval/run.ts`) converts only
`VectorInvariantError` into a returned `RetrievalOutcome` failure and
rethrows every other fault. That routing is right for the turn's error
surface: a SQLite lock, vec0 fault, dead IPC bridge, or ranker bug must
escape as `PipelineError { kind: 'orchestrator' }` rather than
`{ kind: 'embedder' }`, which would offer **Switch embedder** as the fix
for a locked database.

The observability consequence is a blind spot on the exact failures the
Memory Probe exists to diagnose:

- `retrievalPhase` (`lib/pipeline/definitions/per-turn-retrieval.ts`)
  has no `catch` around `runRetrieval` or its pre-pass reads
  (`readSceneSource`, `readPromptBuffer`, `readScanEntries`), so every
  non-embedder fault aborts the turn before `writeProbeCapture` runs and
  discards `partial`.
- `resolveStoryEmbedder` failures (`reason: 'init'`) return before the
  capture site as well, leaving no capture when a story's embedder
  config or probed dim is missing.
- `ProbeCapturePayload.failure_reason` is coupled directly to
  `EmbedderErrorKind` (`'init' | 'call'`), which `lib/embedder/types.ts`
  locks bidirectionally to the IPC error envelope
  (`EmbedderErrorEnvelope['kind']`). Non-embedder faults have no legal
  value to write.
- A bounded embed timeout (`bounded.expired()`) synthesizes a `'call'`
  `PipelineError` for the turn, but passes the raw `outcome`
  (`{ ok: false, cancelled: true }`) to `captureProbe`, causing
  `buildCapturePayload` to record `failure_reason: null`.
- Finally, `ProbeCapturePayload` carries only the short `failure_reason`
  tag with no stage or error detail, forcing users to cross-reference
  Diagnostics logs to learn what actually failed.

## Approach chosen

**`RetrievalFaultError` wrapper thrown by `runRetrieval`, captured then
unwrapped & rethrown by `retrievalPhase`.**

- `RetrievalOutcome`'s `failure` arm stays strictly embedder-only
  (`EmbedderErrorKind`), so the compiler prevents any caller from
  misrouting a SQLite, IPC, or ranker fault to **Switch embedder**.
- Non-embedder faults keep throwing semantics across `lib/retrieval`
  rather than returning as a fourth discriminated outcome arm (which
  would let callers accidentally swallow bugs as domain failures) and
  without mutating a caller-supplied out-parameter across the public API.
- `retrievalPhase` unwraps `error.cause` after best-effort capture so
  the orchestrator receives the original error verbatim.

## 1. Capture failure taxonomy & payload contract

### Decoupled types (`lib/db/probe-capture-types.ts`)

`EmbedderErrorKind` (`'init' | 'call'`) stays untouched in
`lib/embedder/types.ts`, locked to the IPC envelope. The probe capture
taxonomy is owned by `lib/db/probe-capture-types.ts` (matching
`DropReason`'s ownership pattern), removing `lib/db`'s import of
`@/lib/embedder`:

```ts
export const CAPTURE_FAILURE_REASONS = ['init', 'call', 'unexpected'] as const
export type CaptureFailureReason = (typeof CAPTURE_FAILURE_REASONS)[number]

export const RETRIEVAL_STAGES = [
  'sync',
  'source_load',
  'floor_queries',
  'query_embed',
  'knn',
  'rank_chapters',
  'happenings_pool',
  'rank_all',
] as const
export type RetrievalStage = (typeof RETRIEVAL_STAGES)[number]

export const CAPTURE_FAILURE_STAGES = ['resolve', 'pre_read', ...RETRIEVAL_STAGES] as const
export type CaptureFailureStage = (typeof CAPTURE_FAILURE_STAGES)[number]
```

- **`'init'`** — embedder config/dim resolution, init failure, or
  `VectorInvariantError` (embedder-family invariant failure).
- **`'call'`** — blocking sync embed call, query embed call, count/dim
  mismatch on query embed, or bounded embed timeout.
- **`'unexpected'`** — any non-embedder fault thrown during retrieval
  (SQLite/vec0 error, dead IPC bridge, ranker/assembly bug). No fragile
  error-string classification is attempted; `failure_stage` and
  `failure_detail` provide the exact cause.
- A compile-time check in `lib/probe` asserts
  `EmbedderErrorKind extends CaptureFailureReason` so a new embedder
  tier cannot drift out of the capture taxonomy silently.

### Stage definitions

| Stage             | Owner            | Covers                                                                                         |
| ----------------- | ---------------- | ---------------------------------------------------------------------------------------------- |
| `resolve`         | `retrievalPhase` | `resolveStoryEmbedder` (config resolution and probed dim check)                                |
| `pre_read`        | `retrievalPhase` | `readSceneSource`, `readPromptBuffer`, `readScanEntries`                                       |
| `sync`            | `runRetrieval`   | `runSyncStage` (stale load, revalidation, blocking embed, vec0/flag commit) and `onRowsSynced` |
| `source_load`     | `runRetrieval`   | Parallel branch reads (source rows, awareness, chapter ranges, vec tables, stale happenings)   |
| `floor_queries`   | `runRetrieval`   | `placeModes`, `buildStructuralFloor`, `buildQueryStack`                                        |
| `query_embed`     | `runRetrieval`   | `embedQueries` (embed call, count check, dim check)                                            |
| `knn`             | `runRetrieval`   | Non-happening `buildPool` (`runKnn` + `assembleCandidates`) and Q4 `queryRedundancy`           |
| `rank_chapters`   | `runRetrieval`   | `buildKeywordInjections` and `rankPerType(chapters)`                                           |
| `happenings_pool` | `runRetrieval`   | `buildHappeningsPool` (`runKnn`, `loadHappeningRows`, `loadAdmittedVectors`, assemble)         |
| `rank_all`        | `runRetrieval`   | `rankAll` over the remaining four types                                                        |

### Storage, payload fields, and `CAPTURE_VERSION`

- **No SQLite DDL migration required.** `probe_captures.failure_reason`
  is already nullable `TEXT` with no `CHECK` constraint and continues to
  mirror `payload.failure_reason`. `probe_captures.embedding_model_id`
  is already nullable `TEXT`.
- Widen `ProbeCapturePayload.embedding_model_id` from `string` to
  `string | null` so `'resolve'` failures on stories with an unset model
  id serialize honestly.
- Add two required-and-nullable fields to `ProbeCapturePayload`
  (payload-only; not promoted to SQL columns):
  - `failure_stage: CaptureFailureStage | null`
  - `failure_detail: string | null` — trimmed message string
    (`error instanceof Error ? error.message : String(error)`),
    defaulting to `'unknown error'` if empty and capped at **1,000
    characters** (truncated with `'…'`) so a pathological SQL/IPC dump
    cannot bloat a light capture.
- **Co-occurrence invariant:** `failure_reason`, `failure_stage`, and
  `failure_detail` are either all `null` (successful capture) or all
  non-null (failed capture).
- **Format version bump (`7 → 8`).** Per
  [`probe.md → There is one capture format`](../memory/probe.md#two-traps-in-re-walking-the-threshold),
  adding required-and-nullable fields bumps `CAPTURE_VERSION` so older
  payloads route cleanly into `decodeCaptures`'s `corrupt` lane and stay
  deletable rather than decoding with `undefined` fields. (If M7.5's
  `structural_floor.source` ships in the same release, both additions
  share one bump.)

### Validation, decode, and replay

- `assertCaptureShape` (`lib/probe/validate.ts`) checks membership of
  non-null `failure_reason` in `CAPTURE_FAILURE_REASONS` and non-null
  `failure_stage` in `CAPTURE_FAILURE_STAGES`, checks `failure_detail`
  is `string | null`, and enforces the all-null / all-non-null
  co-occurrence invariant.
- `StoredCapture.failureReason` (`lib/probe/read.ts`) widens from
  `EmbedderErrorKind | null` to `CaptureFailureReason | null`.
- `replayType` (`lib/probe/replay.ts`) already refuses any payload with
  `failure_reason !== null`, so `'unexpected'` captures are blocked from
  simulation automatically.

## 2. Control flow & capture-then-rethrow

### `runRetrieval` (`lib/retrieval/run.ts`)

- Add `stage: RetrievalStage` directly onto `RetrievalPartial`
  (initialized to `'sync'`) and advance `partial.stage` monotonically at
  each of the 8 stage boundaries in `runRetrievalPass`. Every failure
  arm — sync embedder failure, query embedder failure,
  `VectorInvariantError`, bounded timeout, and non-embedder throw — then
  carries the exact stage reached.
- Export `RetrievalFaultError`:
  ```ts
  export class RetrievalFaultError extends Error {
    readonly cause: unknown
    readonly partial: RetrievalPartial
    readonly stage: RetrievalStage
  }
  ```
- In `runRetrieval`'s `catch (error)`:
  1. `EmbedderCancelledError` (defensive guard) →
     `{ ok: false, cancelled: true, partial }`.
  2. `VectorInvariantError` →
     `{ ok: false, failure: { ...classifyEmbedderFailure(error), staleCount: null }, partial }`
     (embedder family; routes to **Switch embedder**; `partial.stage` is
     `'knn'` or `'happenings_pool'`).
  3. Any other throw → `throw new RetrievalFaultError(error, partial)`.
- `runSyncStage` (`lib/retrieval/sync.ts`) keeps its existing boundary:
  only `embedRows` throws classify into embedder failures; SQL reads and
  transactions escape uncaught and are wrapped by `runRetrieval` as
  `RetrievalFaultError` at stage `'sync'`.

### `retrievalPhase` (`lib/pipeline/definitions/per-turn-retrieval.ts`)

1. **`loadPerTurnWorkingSet` fails:** No open story or probe toggle
   exists; returns `working.result` with no capture.
2. **`resolveStoryEmbedder` fails:** Captures
   `{ reason: 'init', stage: 'resolve', detail: embedder.error.detail }`
   with `partial: null`, `embeddingModelId: open.settings.embedding_model_id || null`,
   `promptBufferTokens: 0`, `scanText: ''`, then returns the existing
   `{ status: 'failed', error: { kind: 'embedder', ... } }`.
3. **Pre-pass reads (`readSceneSource`, `readPromptBuffer`,
   `readScanEntries`) throw:** If `ctx.abortSignal.aborted`, returns
   `{ status: 'aborted' }` with no capture. Otherwise logs
   `retrieval.unexpected_failed` (`warn`, `{ stage: 'pre_read', detail }`),
   writes a best-effort capture with
   `{ reason: 'unexpected', stage: 'pre_read', detail }` and
   `partial: null` (keeping any `promptBufferTokens` / `scanText`
   already computed, else `0` / `''`), and **rethrows `error`**.
4. **`runRetrieval` throws:** `finally` always calls `bounded.dispose()`.
   If `ctx.abortSignal.aborted`, returns `{ status: 'aborted' }` with no
   capture. Otherwise:
   - If `error instanceof RetrievalFaultError`: logs
     `retrieval.unexpected_failed` (`warn`, `{ stage: error.stage, detail }`),
     writes a best-effort capture with
     `{ reason: 'unexpected', stage: error.stage, detail }` and
     `partial: error.partial`, and **rethrows `error.cause`** unwrapped.
   - Defensive fallback for any non-wrapped throw: logs and captures at
     `stage: 'sync'` with `partial: null`, then rethrows `error`.
   - The orchestrator's `runPhases` catch wraps the rethrown error as
     `PipelineError { kind: 'orchestrator', detail }` — generic error
     surface, never **Switch embedder**.
5. **`runRetrieval` returns `!outcome.ok`:**
   - If `outcome.cancelled && !bounded.expired()`, returns
     `{ status: 'aborted' }` with no capture.
   - Computes `failure` (synthesizing `{ reason: 'call', detail: timedOut, staleCount: null }`
     when `outcome.cancelled && bounded.expired()`).
   - Passes `{ reason: failure.reason, stage: outcome.partial.stage, detail: failure.detail }`
     and `partial: outcome.partial` to `captureProbe` — fixing the
     bounded-timeout bug where passing raw `outcome` wrote
     `failure_reason: null`.
   - Returns `{ status: 'failed', error: { kind: 'embedder', ...failure } }`.
6. **Double-fault resilience:** `writeProbeCapture` already catches and
   logs write errors (`memory.probe_capture_write_failed`) without
   throwing and without consuming a deep-capture reservation. When
   SQLite itself is locked or broken, the capture attempt fails silently
   and the original `error.cause` still rethrows immediately.
7. **Empty branch (`tail === undefined`):** Same as today — logs
   `retrieval.capture_skipped` and skips capture because
   `target_entry_id` is `NOT NULL`.

### `lib/probe/payload.ts` seam & M7.5 Re-capture

Replace `outcome: RetrievalOutcome` on `CapturePayloadInput` with a
probe-owned union so cancellation can never reach `buildCapturePayload`:

```ts
export type CaptureFailure = {
  reason: CaptureFailureReason
  stage: CaptureFailureStage
  detail: string
}

export type CaptureOutcome =
  | { ok: true; retrieval: RetrievalSuccess }
  | { ok: false; failure: CaptureFailure; partial: RetrievalPartial | null }
```

When M7.5 implements **Re-capture**
([`memory-probe.md → Header strip`](../ui/screens/memory-probe/memory-probe.md#header-strip)),
it catches `RetrievalFaultError` from `runRetrieval`, writes the same
`'unexpected'` capture via `writeProbeCapture`, and then surfaces the
fault to the user.

## 3. Memory Probe UX

### Capture cards

Failed capture cards replace the budget line with a single-line summary
(truncated via ellipsis):

- `init` → `Failed (embedder init · <stage>): <detail>`
- `call` → `Failed (embedder call · <stage>): <detail>`
- `unexpected` → `Failed (unexpected · <stage>): <detail>`

Stage display labels map 1:1 from `CaptureFailureStage`: `embedder
config` (`resolve`), `pre-pass read` (`pre_read`), `embedding sync`
(`sync`), `source load` (`source_load`), `floor & queries`
(`floor_queries`), `query embed` (`query_embed`), `KNN & pools` (`knn`),
`chapter rank` (`rank_chapters`), `happenings pool` (`happenings_pool`),
`ranking` (`rank_all`).

### Inspect failure banner

```
⚠ Retrieval failed at capture time
Reason: Unexpected fault at KNN & pools — SQLITE_BUSY: database is locked
Captured state: floor & queries assembled · pools incomplete
```

- Reason labels: `Embedder init` (`init`), `Embedder call` (`call`),
  `Unexpected fault` (`unexpected`).
- `failure_detail` renders verbatim (wrapping onto multiple lines if
  needed).
- Captured state summary is derived from populated payload fields
  (`no partial state reached`, `floor & queries assembled · query embed
failed`, `chapters ranked · remaining pools incomplete`, etc.).
- `Simulate` stays disabled on all `failure_reason !== null` captures;
  `Re-capture` stays enabled. No embedder-remediation CTA is shown for
  `'unexpected'` captures. Drift and branch-mismatch banners stay hidden
  on failed captures (also avoiding a `"Captured under model null"`
  drift line on `'resolve'` failures with `embedding_model_id: null`).
- Export format (`version: 1`) widens top-level `failure_reason` to
  `'init' | 'call' | 'unexpected' | null`; `failure_stage` and
  `failure_detail` travel inside `payload`.

## Adversarial pass

- **Load-bearing assumption:** `writeProbeCapture` must never throw on a
  double-fault (e.g., retrieval failed because SQLite is locked or full,
  and the capture writer hits the same lock). Verified in
  `lib/probe/writer.ts:40–71`: the entire build + gzip + transaction is
  wrapped in `try/catch`, logs `memory.probe_capture_write_failed`, and
  returns `'failed'`.
- **Module-boundary check:** Verified `lib/db/probe-capture-types.ts`
  already owns `DropReason` and is imported by `lib/retrieval/types.ts`.
  Placing `CaptureFailureReason`, `CaptureFailureStage`, and
  `RetrievalStage` in `lib/db/probe-capture-types.ts` removes `lib/db`'s
  dependency on `@/lib/embedder` and avoids any circular runtime import.
- **Cancel vs fault race:** If the user cancels mid-KNN and an IPC/SQL
  call rejects concurrently, `retrievalPhase`'s `catch` checks
  `ctx.abortSignal.aborted` before capturing or rethrowing, preventing a
  user cancel from recording a spurious `'unexpected'` failure.
  Meanwhile, `bounded.signal` is only forwarded to `embedRows` and
  `embedTexts` (verified in `lib/retrieval/run.ts` and `sync.ts`), so
  timeouts still route cleanly through the `!outcome.ok` embedder path.
- **Read-site audit:** Verified every non-test consumer of
  `ProbeCapturePayload`, `StoredCapture`, `CapturePayloadInput`,
  `RetrievalPartial`, and `failure_reason`:
  `lib/db/probe-capture-types.ts`, `lib/probe/payload.ts`,
  `lib/probe/validate.ts`, `lib/probe/read.ts`, `lib/probe/replay.ts`,
  `lib/probe/writer.ts`, `lib/pipeline/definitions/per-turn-retrieval.ts`,
  `lib/retrieval/run.ts`, `app/dev/probe-captures.tsx` (already renders
  `c.failureReason` generically). `close-happenings.ts` does not use
  `runRetrieval` or probe captures.
- **Future payload-free list optimization** (parked then, and resolved
  2026-12-22 by the summary column in
  [Capture format](../memory/probe.md#capture-format)).
  Because `failure_reason` remains a top-level SQL column, a future
  payload-free list query can still badge and label failed cards by
  reason (`embedder init` / `embedder call` / `unexpected`) without
  decompressing `payload`, revealing `failure_stage` and
  `failure_detail` on open.
- **Doc cascade catch:**
  [`retrieval.md → Compute lifecycle`](../memory/retrieval.md#compute-lifecycle)
  currently states "a failed capture carries no keyword injections"
  inside the failed-query-embed paragraph. With post-`rank_chapters`
  faults (`happenings_pool`, `rank_all`) now captured, tighten that
  phrase to "a query-embed failure capture carries no keyword
  injections".
