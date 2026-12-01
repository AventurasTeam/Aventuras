# Memory Probe Queries-Tab Redundancy Threshold and Out-of-Range Rendering

**Date:** 2026-12-01
**Status:** Integrated (2026-12-01)
**Followup:** [`docs/followups.md → UX`](../followups.md#ux) ("Memory Probe Queries-tab redundancy threshold and out-of-range rendering (M7.5)"), lifted from [`docs/implementation/roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding) (query-stack Q4 review, 2026-09-08).

## Problem

[`docs/ui/screens/memory-probe/memory-probe.md → Queries tab`](../ui/screens/memory-probe/memory-probe.md#queries-tab) and [`docs/memory/retrieval.md → Redundancy`](../memory/retrieval.md#redundancy--reporting-a-degenerate-query) left two parts of Q4 redundancy display unsettled ahead of M7.5:

1. **Unset warn threshold (and small-corpus handling).** `REDUNDANCY_K` is pinned at `10` (`lib/retrieval/constants.ts:43`), making the `[0, 1]` ratio meaningful, and the wireframe already shows an amber `⚠` on a high ratio (`0.80`) beside a clean low ratio (`0.10`). No threshold or small-`k` gate exists in canon or code, even though both `probe.md` and `retrieval.md` note that on a tiny corpus (`redundancy_k < 10`) the ratio reflects corpus size as much as query quality.
2. **No rendering rule for out-of-range or inconsistent values.** `assertCaptureShape` (`lib/probe/validate.ts:108-114`) intentionally validates `queries[i].redundancy` and `queries[i].redundancy_k` only as finite-or-null — keeping decode structural so a malformed capture stays listable, inspectable across its other tabs, and deletable. Left unguarded, a producer bug carrying a ratio outside `[0, 1]`, a zero/negative/fractional/`> REDUNDANCY_K` denominator, a half-null pair, an impossible numerator (`0.5` over `k = 3`), or non-null values on fixed slots (`Q1`–`Q3`) would render nonsense copy (`12 of 0 top-K already seated`) or light the amber high-redundancy `⚠` for the wrong reason.

## Options Considered

1. **Pure `classifyQueryRedundancy` view-model with full domain validation and distinct `danger` anomaly line (Chosen).** Keep `assertCaptureShape` strictly structural. Classify every `CaptureQuery` into a discriminated union (`absent | ok | small_corpus | warn | invalid`) using `REDUNDANCY_WARN_THRESHOLD = 0.6`, `REDUNDANCY_WARN_MIN_K = 5`, and `REDUNDANCY_K = 10` (re-exported from `lib/retrieval`). Separate valid high-redundancy warnings (amber `⚠`) from out-of-range / unexpected producer bugs (red danger row printing raw values verbatim, never fabricating `"n of k"`).
2. **Mathematical-domain-only validation (Rejected).** Accept any integer `k ≥ 1`, always round `redundancy * k`, and ignore non-null fields on `Q1`–`Q3`. Decouples from `REDUNDANCY_K`, but silently hides three real producer regressions: an unpinned `KNN_K = 400` pass, an impossible ratio/denominator pair (`0.5` over `3`), and redundancy leaking onto fixed slots.
3. **Tighten `assertCaptureShape` to route out-of-range captures into `corrupt` (Rejected).** Eliminates invalid-state UI in the Queries tab, but violates the diagnostic purpose of the screen: a single buggy redundancy field would lock the user out of inspecting pools, scores, and the structural floor on an otherwise intact capture.

## Decision

### 1. Constants & ownership

- **`REDUNDANCY_K = 10`** remains in `lib/retrieval/constants.ts` and is re-exported from `lib/retrieval/index.ts` so `lib/probe` consumes the canonical cut size directly.
- **`REDUNDANCY_WARN_THRESHOLD = 0.6`** (inclusive: `ratio >= 0.60`, i.e., 6+ of 10, 5+ of 8, 4+ of 6, 3+ of 5) lives in `lib/probe/redundancy.ts` and is re-exported from `lib/probe/index.ts`. This is a **probe UI diagnostic threshold only**; runtime retrieval stays observability-only and automatic query dropping stays parked in [`docs/parked.md`](../parked.md#nothing-decides-when-a-degenerate-retrieval-query-should-be-dropped).
- **`REDUNDANCY_WARN_MIN_K = 5`** (half of `REDUNDANCY_K`) lives alongside it in `lib/probe/redundancy.ts` and suppresses `⚠` on tiny corpora (`k ∈ 1..4`) where even a reasonable query saturates the few entities in the branch.
- **No schema or validator change:** `assertCaptureShape` (`lib/probe/validate.ts`) stays finite-or-null, and `CAPTURE_VERSION` does **not** bump.
- **`keywordRetrieval.mode === 'inject'` caveat:** `redundancy` continues to intersect only `floor.seatedIds`, so under `inject` it under-counts rather than over-counts; `0.60` remains a conservative warn floor in both modes.

### 2. Pure classification contract (`classifyQueryRedundancy`)

`classifyQueryRedundancy(query, options?)` in `lib/probe/redundancy.ts` accepts `Pick<CaptureQuery, 'source' | 'redundancy' | 'redundancy_k'>` and optional `{ maxK = REDUNDANCY_K, warnThreshold = REDUNDANCY_WARN_THRESHOLD, minWarnK = REDUNDANCY_WARN_MIN_K }` and returns a discriminated union:

```ts
type RedundancyInvalidReason =
  | 'unexpected_slot'
  | 'incomplete_pair'
  | 'ratio_out_of_range'
  | 'k_out_of_range'
  | 'inconsistent_count'

type QueryRedundancyView =
  | { kind: 'absent'; reason: 'fixed_slot' | 'unmeasured' }
  | { kind: 'ok'; ratio: number; matched: number; k: number }
  | { kind: 'small_corpus'; ratio: number; matched: number; k: number; wouldWarn: boolean }
  | { kind: 'warn'; ratio: number; matched: number; k: number }
  | {
      kind: 'invalid'
      reasons: readonly RedundancyInvalidReason[]
      redundancy: number | null
      redundancyK: number | null
    }
```

Predicates are written positively so `NaN` / `±Infinity` can never slip past if a caller bypasses `assertCaptureShape`:

1. **Fixed slots (`source !== 'classifier_emitted'`):**
   - Both `null` → `{ kind: 'absent', reason: 'fixed_slot' }`.
   - Either non-null → `{ kind: 'invalid', reasons: ['unexpected_slot'], redundancy, redundancyK }`.
2. **Q4 (`source === 'classifier_emitted'`):**
   - Both `null` → `{ kind: 'absent', reason: 'unmeasured' }`.
   - Exactly one `null` → `{ kind: 'invalid', reasons: ['incomplete_pair'], redundancy, redundancyK }`.
   - Both non-null:
     - Push `'ratio_out_of_range'` if `!(redundancy >= 0 && redundancy <= 1)`.
     - Push `'k_out_of_range'` if `!(Number.isInteger(redundancy_k) && redundancy_k >= 1 && redundancy_k <= maxK)`.
     - If either fired → `{ kind: 'invalid', reasons, redundancy, redundancyK }`.
     - Compute `matched = Math.round(redundancy * redundancy_k) || 0` and normalize `ratio = redundancy === 0 ? 0 : redundancy`.
     - If `!(Math.abs(redundancy * redundancy_k - matched) <= 1e-6)` → `{ kind: 'invalid', reasons: ['inconsistent_count'], redundancy, redundancyK }`. (Every genuine `m / k` for `k ≤ 10` round-trips through JSON with error `< 1e-15`.)
     - If `redundancy_k < minWarnK` → `{ kind: 'small_corpus', ratio, matched, k: redundancy_k, wouldWarn: ratio >= warnThreshold }`.
     - If `ratio >= warnThreshold` → `{ kind: 'warn', ratio, matched, k: redundancy_k }`.
     - Otherwise → `{ kind: 'ok', ratio, matched, k: redundancy_k }`.

### 3. Queries tab rendering contract

| State (`kind`)          | Tone                                       | Rendered line                                                                                                                                                                                                                                                           |
| ----------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `absent` (`fixed_slot`) | —                                          | _(not rendered)_                                                                                                                                                                                                                                                        |
| `absent` (`unmeasured`) | Muted (`--ink-muted`)                      | `redundancy not measured · capture failed before KNN completed` when `failure_reason !== null` and `failure_stage` is `resolve \| pre_read \| sync \| source_load \| floor_queries \| query_embed \| knn`; otherwise `redundancy not measured · no floor-seatable hits` |
| `ok`                    | Muted (`--ink-muted`)                      | `redundancy 0.10 · 1 of 10 top-K already seated`                                                                                                                                                                                                                        |
| `small_corpus`          | Muted (`--ink-muted`)                      | `redundancy 1.00 · 3 of 3 top-K already seated · small corpus (k < 5)` — suppresses amber `⚠` even when `wouldWarn` is true                                                                                                                                             |
| `warn`                  | Warning / amber (`--diff-mod`)             | `⚠ redundancy 0.80 · 8 of 10 top-K already seated — spent weight on rows the turn already had` (leading `⚠` unified across doc and wireframe)                                                                                                                           |
| `invalid`               | Danger / red (`--danger` on `--danger-bg`) | **Q4:** `Out of range · redundancy <raw> · k <raw> (<reason>)`<br>**Q1–Q3:** `Unexpected metric on <slot> · redundancy <raw> · k <raw>`                                                                                                                                 |

Invalid rendering guarantees:

- Never computes `"n of k"`, never clamps or rounds raw numbers (uses `String(value)` with literal `null`), and never lights the amber `⚠` high-redundancy warning.
- Reason tails for Q4 `invalid`: `incomplete pair`; `expected 0–1 over integer k in 1–10` (both out of range); `expected ratio in 0–1`; `expected integer k in 1–10`; `ratio does not match integer count for k`.

## Adversarial Checks

- **NaN-safety on direct calls:** Positive range checks (`!(x >= 0 && x <= 1)`, `!(Math.abs(...) <= 1e-6)`) prevent `NaN` from slipping past relational `<` / `>` checks if `classifyQueryRedundancy` is called outside `decodeCapture`.
- **Post-KNN failure distinction:** A capture failing at `rank_chapters`, `happenings_pool`, or `rank_all` already ran `knn` and populated `partial.queryRedundancy` (`lib/retrieval/run.ts:426`), so an `unmeasured` Q4 there genuinely means `no floor-seatable hits` rather than "failed before KNN". Checking `failure_stage` keeps the two accurate.
- **Zero disruption to existing tests:** `lib/probe/payload.test.ts:526` tests `buildCapturePayload` passthrough with mock `k: 400`; leaving `payload.ts` and `assertCaptureShape` untouched keeps all existing tests green while ensuring the UI flags `k = 400` as out of range.
- **No conflict with `parked.md`:** Auto-dropping degenerate queries remains parked (`docs/parked.md#nothing-decides-when-a-degenerate-retrieval-query-should-be-dropped`); `0.60` is strictly a diagnostic UI threshold.
- **Inbound anchor stability:** All existing headings (`#queries-tab`, `#redundancy--reporting-a-degenerate-query`, `#what-gets-captured--light-mode-default`) stay unchanged.
