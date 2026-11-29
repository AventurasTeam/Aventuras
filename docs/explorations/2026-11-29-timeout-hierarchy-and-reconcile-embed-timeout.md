# Timeout Hierarchy and Reconcile Description-Embed Timeout

**Date:** 2026-11-29
**Status:** Integrated (2026-11-29)
**Scope:** Resolves the timeout half of the M7.1 followup in [`docs/followups.md`](../followups.md#data-model) — per-attempt vs whole-pass LLM timeouts (`periodic-classifier`, `chapter-close`, and all `generateStructured` / `generateToolStep` callers) and the missing timeout on reconcile's description embeds ([`classifier.md → Failure policy`](../memory/classifier.md#failure-policy)). The per-provider embed token budget half of that entry is split into its own design pass.

## Problem

Two timeout bugs and one missing bound coexist in the current pipeline:

1. **Timeout retries never run on bounded calls.** `boundedStructuredCall` (`lib/pipeline/bounded-structured-call.ts`, used by `periodic-classifier`, `chapter-close` boundary, and `chapter-close` metadata) wraps the entire `generateStructured` invocation in `boundedSignal(call.signal, callTimeoutMs(target, config))` — defaulting to `CALL_TIMEOUT_DEFAULT_MS = 600_000` (10 min) when `timeout` is unset. Inside `generateStructured` (`lib/ai/generate.ts`), each attempt of `callWithRetry` arms its own `boundedSignal(sig, timeoutMs)` using the **same** profile/override `timeout` (and none when unset):
   - When `timeout = T` is set, both timers expire simultaneously on attempt 1. `callWithRetry` observes `opts.signal.aborted === true` before classifying `ProviderTimeoutError`, returning `aborted` without retrying; `boundedStructuredCall` converts that expiry into a terminal timeout failure.
   - When `timeout` is unset, `generateStructured` arms no per-attempt timer, so a hung attempt 1 consumes the entire 600 s outer timer and still never retries.
   - `generateToolStep` (`lib/ai/tool-step.ts`) arms only an outer `callTimeoutMs` timer around `callWithRetry` with no inner per-attempt timer at all, so provider retry #2 never runs after a timeout there either.
   - Direct `generateStructured` callers (`piggybackFallbackClassifierPhase`, `suggestionEmissionPhase`, `wizard-assist`) inherit no default timeout when `timeout` is unset — leaving a hung provider able to hold `per-turn`'s `hard-gate` indefinitely — and `classifyProviderError` strips `detail` from `ProviderTimeoutError`.
2. **Reconcile's description embeds have no timeout.** `scoreDescriptions` (`lib/classifier/reconcile.ts`, shared by `periodic-classifier` for characters/factions and `per-turn-creates` for items via `embedClassifierDescriptions`) passes only `ctx.abortSignal`. Unlike blocking `retrievalPhase` and chapter-close 3e `embedRange` (both bounded by `EMBED_TIMEOUT_MS = 300_000`), a hung remote embedder stalls reconcile — and the branch gate — until the user cancels.

## Decision

Adopt **Approach A — single-tier per-attempt LLM timeouts everywhere + code-owned reconcile description-embed timeout with graceful degradation and a per-pass circuit breaker**.

### 1. Per-attempt LLM timeout hierarchy

A profile or story override's `timeout` (seconds) is strictly a **per-attempt** bound on every LLM call. No caller wraps `callWithRetry` in a second outer call-level timer; the finite attempt budgets (`maxProviderAttempts = 2`, `maxParseAttempts = 2` on structured calls; `maxProviderAttempts = 2` per `run()` on close tool steps) bound total call duration by construction.

**Default when `timeout` is unset:** `ATTEMPT_TIMEOUT_DEFAULT_MS = 300_000` (5 minutes) per attempt on all non-streaming agent calls (`generateStructured` and `generateToolStep`), replacing `CALL_TIMEOUT_DEFAULT_MS = 600_000` in `lib/ai/call-timeout.ts` (and removing `PASS_TIMEOUT_DEFAULT_MS` in `periodic-classifier.ts`). Two consecutive provider timeouts total ~10 minutes plus the 500 ms retry backoff — preserving today's default patience ceiling while actually allowing attempt 2 to run.

| Call path            | Callers                                                                                                                                                                               | `timeout` set (`T`)                  | `timeout` unset                  | Max LLM attempts                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `streamText`         | `narrativePhase`                                                                                                                                                                      | `T` over the whole stream (no retry) | No limit (live stream with Stop) | 1                                                                                                     |
| `generateStructured` | `periodic-classifier`, `chapter-close` (boundary, metadata), `chapter-summary-regen`, `piggybackFallbackClassifierPhase`, `suggestion-refresh`, `wizard-assist`, future `translation` | `T` per attempt                      | `300_000` ms (5 min) per attempt | Up to 3 (`2` provider, `2` parse)                                                                     |
| `generateToolStep`   | `chapter-close` agent tasks (up to 64 steps/part)                                                                                                                                     | `T` per attempt                      | `300_000` ms (5 min) per attempt | Up to 2 per `run()`; a `length` or `content-filter` cut-off runs a second `run()` with fresh attempts |

**Implementation invariants:**

1. **Single timer inside `callFn`.** Both `generateStructured` and `generateToolStep` resolve `attemptTimeoutMs = resolved.timeoutMs ?? ATTEMPT_TIMEOUT_DEFAULT_MS` (with an explicit user `timeout` overriding the default either shorter or longer via `[✎ custom]`) and arm `boundedSignal(sig, attemptTimeoutMs)` inside `callFn(sig)`, disposing it in `finally`.
2. **Outer timers removed.** `boundedStructuredCall` (`lib/pipeline/bounded-structured-call.ts`) and `generateToolStep`'s `run()` pass the caller's `signal` directly into `callWithRetry` with no outer `boundedSignal`. User cancel or head-reversal interrupt aborts `signal`, which `callWithRetry` checks (`if (opts.signal.aborted) return { status: 'aborted', recoverable }`) before classifying errors, so cancellation is never misclassified as a timeout.
3. **Uniform `ProviderTimeoutError` detail.** When `bounded.expired()` triggers while `sig` is un-aborted, `callFn` throws `new ProviderTimeoutError(providerTimeoutDetail(target, attemptTimeoutMs))` (`<target>: timeout after <ms>ms`). `classifyProviderError` propagates `detail: error.message` on `ProviderTimeoutError`, so:
   - Attempt 1 timeout enters `recoverable` and yields a `recoverable_error` pipeline event with `{ kind: 'provider', reason: 'timeout', detail }`.
   - Attempt 2 timeout returns `{ status: 'failed', error: { tier: 'provider', reason: 'timeout', detail }, recoverable }`, handled uniformly on the `failed` arm of `structuredCallFailure` and `generateToolStep`'s `outcome`.
   - The `aborted`-means-timeout special case in `boundedStructuredCall`, `structuredCallFailure`, and `generateToolStep` is deleted (`structuredCallFailure` no longer takes `timeoutMs` or accepts `{ status: 'aborted' }`).
   - All direct `generateStructured` callers (`piggybackFallbackClassifierPhase`, `suggestion-refresh`, `wizard-assist`) gain the same 300 s default and populated timeout `detail`.

### 2. Reconcile description-embed timeout & per-pass circuit breaker

Embed timeouts remain **code-owned** (no new `app_settings` column or App Settings UI control).

- **Per-call bound (`RECONCILE_EMBED_TIMEOUT_MS = 30_000`):** Defined in `lib/classifier/reconcile.ts` (preserving module boundaries — `lib/classifier` stays independent of `lib/pipeline`). `scoreDescriptions` — the shared chokepoint for both `periodic-classifier` (characters and factions) and `per-turn-creates` (items) — wraps `embed([candidate, ...sent], bounded.signal)` in `boundedSignal(signal, timeoutMs)` (defaulting to `RECONCILE_EMBED_TIMEOUT_MS`, injectable for tests) and disposes it in `finally`.
- **Why 30 s:** Each reconcile call embeds only `[candidate, ...namesakes]` (typically 2–5 short sentences), not a full story sync. 30 s leaves ample headroom for a slow remote endpoint or a cold local ONNX load on `[Run classifier now]` without stalling the branch gate for 5 minutes.
- **Cancel vs timeout and degradation:**
  - If outer `signal.aborted` is `true`, `scoreDescriptions` returns `unscored` (`null[]`) silently and the caller aborts cleanly.
  - If `!signal.aborted && bounded.expired()`, `scoreDescriptions` logs the existing `classifier.description_embed_failed` warning with `{ error: 'description embed timed out after 30000ms' }`, invokes an optional `onTimeout` callback, and degrades to `unscored` (`null[]`). Neither the classifier pass nor the turn fails or discards its LLM reply; Layer B falls back to its existing unscored rules (no absorption, `no-signal` collision flag for World review), and item matching omits the similarity flag.
  - Other non-abort embed errors keep their existing `classifier.description_embed_failed` warning and `unscored` fallback.
- **Per-pass circuit breaker (no `30s × N` pile-up):**
  - `per-turn-creates.ts` (`planItems`) runs `scoreDescriptions` concurrently via `Promise.all`, so multiple new items already share one 30 s ceiling.
  - `periodic-classifier.ts` reconciles `newCharacters` then `newFactions` sequentially. A pass-local `embedTimedOut` flag is set via `onTimeout` on the first description-embed timeout in that pass; remaining candidates in the same pass skip calling `embed` and degrade straight to `unscored`. A hung remote embedder stalls a pass once (30 s), while a slow-but-succeeding cold local load on candidate 1 never starves candidate 2.
- **Unchanged embed bounds:** Blocking `retrievalPhase` and chapter-close 3e `embedRange` keep `EMBED_TIMEOUT_MS = 300_000` (fatal `kind: 'embedder'` on expiry). Background `drain` and `swap` are untouched.

## Alternatives Considered

- **Two-tier timers (`timeout` per attempt + derived outer cap `2 × T + backoff`):** Rejected. On `generateToolStep` (`maxParseAttempts = 1`), `2 × T + backoff` can never fire before attempt 2's own timer, leaving dead code and two timeout mapping paths. On `generateStructured` (`maxProviderAttempts = 2`, `maxParseAttempts = 2`), capping at `2 × T` starves attempt 3 whenever attempt 1 times out and attempt 2 fails to parse.
- **Outer wall-clock deadline with `min(T, remainingMs)` per attempt:** Rejected. Violates per-attempt semantics whenever attempt 1 fails slowly, adds remaining-time bookkeeping to `callWithRetry`, and diverges from `streamText` and direct `generateStructured` callers.
- **User-configurable embedder timeout setting:** Rejected (YAGNI). Reconcile embeds are tiny transient calls that degrade gracefully, while blocking retrieval/3e embeds already have a 300 s ceiling. Adding a settings knob adds UI/schema surface without user demand.
- **Extending the classifier pass deadline over reconcile:** Rejected. Reconcile's existing contract degrades embed failures to unscored rather than discarding a completed LLM reply; failing the whole pass on an embed hang would throw away paid/slow LLM output and violate `scoreDescriptions`'s fault-isolation boundary.

## Adversarial Check

- **Load-bearing assumption:** `boundedSignal` (`lib/abort.ts`) must never report `expired() === true` when the outer signal cancels first, and both local and provider embed drivers must honor `AbortSignal`. **Verified in code:** `lib/abort.ts:29-35` clears the timer synchronously in `relay()` on pre-aborted or later-aborted outer signals; `callWithRetry` (`lib/ai/transport/call-with-retry.ts:69`) checks `opts.signal.aborted` before `classifyProviderError`; `scoreDescriptions` checks `!signal.aborted` before logging; `lib/embedder/local/runtime.ts`, `runtime.native.ts`, and `lib/ai/embedding.ts` (`embedMany`) all wire `abortSignal` and classify `abortCauseOf(signal) === 'timeout'`.
- **Direct `generateStructured` callers:** Verified all three (`per-turn-piggyback.ts`, `suggestion-refresh.ts`, `wizard-assist.ts`) pass an `AbortSignal` and read `result.error` via `toPipelineError` / `describeCallRetryError`; propagating `detail` on `ProviderTimeoutError` fixes their previously empty timeout details too.
- **`lastError` interaction:** `structuredCallFailure`'s `aborted` arm previously emitted bare `timeout after 600000ms` into `classifier_status.lastError`, while `failed` uses `describeCallRetryError` (`classifier: timeout after 300000ms`). Timeout errors now align with prefixed errors; unifying remaining bare `lastError` causes (`network`, `parse`) remains tracked under the M7.2 small settings/UX rulings followup.
- **Module boundaries:** Keeping `RECONCILE_EMBED_TIMEOUT_MS` in `lib/classifier/reconcile.ts` avoids any `lib/classifier` → `lib/pipeline` dependency.
- **Anchor stability & wireframes:** No canonical headings are renamed. The narrative profile editor wireframe (`docs/ui/screens/app-settings/app-settings.html:965`) currently hints `5–300s · first-token + total` and will be updated to `5–300s · per attempt` to match `model-settings.md`.

## Integration Plan

### Canonical files to update

1. [`docs/generation-pipeline.md`](../generation-pipeline.md#two-retry-tiers-both-at-phase-level) — Update `#two-retry-tiers-both-at-phase-level` to state that `timeout` is per-attempt on `generateStructured` and `generateToolStep` (defaulting to `300_000` ms / 5 min when unset, overriding longer or shorter when set), that no outer call timer wraps `callWithRetry` (so timeout retries run with a fresh attempt window), that `ProviderTimeoutError` carries `<target>: timeout after <ms>ms` on both recoverable and terminal timeout errors, and that `streamText` keeps unset = no limit.
2. [`docs/memory/classifier.md`](../memory/classifier.md#failure-policy) —
   - `#disambiguation-on-new-character-mentions`: document the 30 s per-call description-embed timeout (`RECONCILE_EMBED_TIMEOUT_MS`), graceful degradation to `no-signal` / unscored (`classifier.description_embed_failed`), and the per-pass circuit breaker preventing `30 s × N` stalls.
   - `#pipeline-framing`: update the pill note (line 1108) from "bounds the whole structured call, retries included" to per-attempt timeout (300 s default, retries bounded by attempt count).
   - `#failure-policy`: replace the 10-minute / same-ms no-retry paragraph (lines 1249–1255) with the per-attempt 300 s default, working timeout retry, and 30 s reconcile description-embed bound (degrading to unscored with per-pass short-circuit).
3. [`docs/memory/chapter-close.md`](../memory/chapter-close.md#when-a-task-stops) — Update `#when-a-task-stops` (lines 340–346) so tool-step, boundary, and metadata calls follow the per-attempt timeout rule (300 s default per attempt, provider retries get a fresh attempt window, and a cut-off/filter retry runs a fresh `run()` whose attempts each get the full per-attempt bound).
4. [`docs/data-model.md`](../data-model.md#app-settings-storage) — Update `ModelSettings.timeout` comment and unset-fallback prose (lines 2032, 2053–2056): per attempt; unset = no limit on streamed narrative replies, 300 s per attempt on agent calls (`generateStructured` and `generateToolStep`).
5. [`docs/ui/patterns/model-settings.md`](../ui/patterns/model-settings.md) — Update the `timeout` bullet (lines 54–57) to describe per-attempt semantics and the 300 s per-attempt default on agent calls vs no limit on streamed narrative replies.
6. [`docs/ui/screens/app-settings/app-settings.html`](../ui/screens/app-settings/app-settings.html) — Update the timeout hint on line 965 from `5–300s · first-token + total` to `5–300s · per attempt`.
7. [`docs/implementation/roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding) — Mark the two M7.1 deferrals (`Reconcile's embeds have no timeout of their own` and `The pass's retry after a timeout can never run`) settled with pointers to this exploration and the updated canonical sections.
8. [`docs/followups.md`](../followups.md#data-model) — Narrow the first Data-model entry to the remaining unaddressed half (**Per-provider embed token budget (M7.1)**) so Part B closes and removes it cleanly.

### Drift-check declarations

- **Renames:** None (no canonical headings or schema fields renamed). Code-level constant rename `CALL_TIMEOUT_DEFAULT_MS` → `ATTEMPT_TIMEOUT_DEFAULT_MS` is tracked in prose/roadmap only.
- **Patterns adopted on a new surface:** None.
- **Followups resolved:** Partial resolution of `Pass vs attempt timeouts, reconcile embed timeout, and per-provider embed token budget (M7.1)` (timeout and reconcile-embed halves resolved; entry narrowed to per-provider embed token budget for Part B).
- **Followups introduced:** None.
- **Wireframes updated:** `docs/ui/screens/app-settings/app-settings.html` (timeout hint copy only).
- **Intentional repeated prose:** `data-model.md` (`ModelSettings.timeout`), `model-settings.md`, and `generation-pipeline.md` each summarize the per-attempt default rule briefly for their respective reader roles (schema, form pattern, pipeline runtime).
