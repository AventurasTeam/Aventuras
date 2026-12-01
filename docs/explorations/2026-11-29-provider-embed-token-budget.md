# Per-Provider Embedding Request Token Budget

**Date:** 2026-11-29
**Status:** Integrated (2026-11-29)
**Scope:** Resolves the remaining half of the M7.1 followup in [`docs/followups.md`](../followups.md#data-model) (**Per-provider embed token budget (M7.1)**; the timeout-hierarchy and reconcile-embed halves were settled in [`2026-11-29-timeout-hierarchy-and-reconcile-embed-timeout.md`](./2026-11-29-timeout-hierarchy-and-reconcile-embed-timeout.md)). Covers provider-side embedding batch packing in `lib/ai/embedding.ts`, the optional `providers[].embedBatchTokenLimit` field, and its App Settings · Providers control.

## Problem

`embedViaProvider` (`lib/ai/embedding.ts`) currently hands the entire `texts: string[]` batch to AI SDK's `embedMany({ maxParallelCalls: 2 })`, relying solely on `@ai-sdk/openai-compatible`'s implicit 2,048-row `maxEmbeddingsPerCall` split with no total-token bound:

1. **Token-ceiling failures on blocking sync stages.** After a chapter close, branch fork, or import, `retrievalPhase` (`embedRowsToVecOps`) or chapter-close 3e (`embedRange`) can embed dozens or hundreds of long rows in one call. Sending them in a single HTTP request can exceed hosted per-request token limits (OpenAI 300k tokens/req, Voyage 120k tokens/req) or self-hosted server batch limits (`llama.cpp -b 8192`, vLLM), returning 400 / 413 (`EmbedderCallError`) and failing the user's turn outright.
2. **Row-ceiling failures on non-OpenAI compatible hosts.** Several OpenAI-compatible embedding APIs enforce much lower per-request item counts than 2,048 (Cohere 96, Gemini OpenAI-compat 100, Voyage 128), so even a batch of short rows fails when packed up to 2,048 items.

(Note: the earlier roadmap deferral noted a module-boundary obstacle between `lib/embedder` and `countTokens`. `lib/tokens` has since been extracted as an ESLint leaf module already imported by `lib/ai`, and `lib/embedder/service.ts` lazily imports `@/lib/ai` at call time, so `lib/ai/embedding.ts` can count tokens directly with zero module-boundary refactor.)

## Decision

Adopt **Approach A — deterministic greedy token + row chunking in `lib/ai/embedding.ts` with a conservative code default and an optional per-provider override (`providers[].embedBatchTokenLimit`)**.

### 1. Schema & provider configuration

Add an optional field to `app_settings.providers[]` (`providerInstanceSchema` in `lib/db/app-settings/app-settings-schema.ts`):

```ts
app_settings.providers[]: {
  // ...existing provider fields
  embedBatchTokenLimit?: number  // positive integer; max estimated tokens per embedding HTTP request (unset = 64,000)
}
```

- **Validation & storage:** `z.number().int().positive().optional()`. Zero SQLite migration needed (`providers` is a JSON column in `app_settings`). `ProviderInstanceWithStub` inherits `ProviderInstance`, so `provider.embedBatchTokenLimit` flows directly into `embedViaProvider` without changing call signatures.
- **Lifecycle:**
  - Unset by default (`undefined` → `DEFAULT_EMBED_BATCH_TOKEN_LIMIT = 64_000` estimated tokens).
  - Clearing the input deletes the key from the provider JSON object (using an explicit `null` tombstone for SQLite `json_patch` or writing the cleaned provider object, never storing `0` or `null`).
  - Survives catalog refreshes, `Clear model cache`, and endpoint edits (user-authored provider setting alongside `displayName` and `customHeaders`).
- **Orthogonal to `maxInputTokens`:** `capabilityOverrides[modelId].maxInputTokens` is the **per-model, per-input** truncation window read by `embedderInputWindow` for composer/entity length pressure warnings. `providers[].embedBatchTokenLimit` is the **per-provider, per-request** total token budget across all items in one HTTP embedding request. Neither derives from or clamps the other.

### 2. Chunking, concurrency & edge cases (`lib/ai/embedding.ts`)

**Exported constants:**

- `DEFAULT_EMBED_BATCH_TOKEN_LIMIT = 64_000` — conservative default estimated via `countTokens` (`o200k_base` from `@/lib/tokens`). Leaves >1.5× safety headroom under OpenAI (300k) and Voyage (120k) for non-OpenAI / SentencePiece / CJK tokenizer underestimates.
- `MAX_EMBED_BATCH_ROWS = 96` — code-owned max items per HTTP request, clearing Cohere (96), Gemini OpenAI-compat (100), Voyage (128), and OpenAI (2,048) without exposing a second low-level UI knob.
- `MAX_PARALLEL_EMBED_BATCHES = 2` — max concurrent chunk requests in flight (preserving today's 2-request ceiling).

**Pure chunker (`chunkEmbeddingTexts`):**

1. **Zero- or single-item fast path:** `texts.length === 0` returns `[]` (`embedViaProvider` returns `{ vectors: [], dim: 0 }` with no HTTP calls). `texts.length === 1` returns `[texts]` **without calling `countTokens`**, so `testEmbedder` health checks, single-query embeds, and single-row edits never pay the `o200k_base` BPE build cost.
2. **Effective limit:** Uses `provider.embedBatchTokenLimit` when finite and positive, else `DEFAULT_EMBED_BATCH_TOKEN_LIMIT`.
3. **Greedy order-preserving packing:** For `texts.length > 1`, walks `texts` in input order, computing `tokens = Math.max(1, countTokens(text))` per item (ensuring empty strings still count as 1 unit). Flushes the current chunk before appending whenever `current.length > 0 && (current.length >= MAX_EMBED_BATCH_ROWS || currentTokens + tokens > tokenLimit)`.
4. **Single oversized item (`tokens > tokenLimit`):** Flushes any prior partial chunk and emits `[text]` as a solo 1-item chunk, then starts fresh on the next item. Oversized rows are never dropped, silently truncated, or looped; the server either handles them or returns an explicit `EmbedderCallError`.

**Execution, cancellation & failure semantics:**

- **One HTTP request per chunk:** Every chunk satisfies `chunk.length <= 96` (strictly below `@ai-sdk/openai-compatible`'s 2,048 split), so each worker invokes `embedMany({ model, values: chunk, maxParallelCalls: 1, abortSignal: poolSignal, providerOptions? })` — preventing nested `2 × 2 = 4` concurrency.
- **Bounded pool & sibling cancellation:** Up to `Math.min(MAX_PARALLEL_EMBED_BATCHES, chunks.length)` async workers pull chunk indices in order, check `poolSignal.aborted` before launching each chunk, and store embeddings at `results[chunkIndex]`. A pool-local `AbortController` mirrors the caller's `abortSignal` (cleaned up in `finally`). On the **first** chunk rejection, the worker captures that error before calling `poolController.abort()` so the in-flight sibling request is cancelled immediately without overwriting the root failure (`auth` → `EmbedderInitError`, all other failures → `EmbedderCallError`).
- **Reassembly & all-or-nothing commit:** Flattens chunk embeddings in index order into `Float32Array[]`, verifies `vectors.length === texts.length` and uniform `dim` across all chunks, and returns `{ vectors, dim }`. Blocking sync stages (`embedRowsToVecOps`, `retrievalPhase`, close 3e `embedRange`) keep their all-or-nothing transaction contract: if any chunk fails, zero vec0 ops are written and the turn/close rolls back.
- **Local backend unchanged:** Desktop (`EMBED_CHUNK = 16` in `electron/embedder/service.ts`) and mobile (`batch = 1` in `lib/embedder/local/runtime.native.ts`) do not use `embedViaProvider`.

### 3. App Settings · Providers UI

- **Gating:** Rendered only on provider cards whose type supports embeddings (`providerTypeSupportsEmbedding(provider.type)` — `openai-compatible` today, plus future embedding-capable providers; omitted on non-embedding types such as Anthropic).
- **Placement:** Collapsed disclosure `▸ Embedding batch limit` directly below `▸ Custom headers` inside the provider card (same disclosure pattern as `▸ Endpoint override` and `▸ Custom headers`). When set, the summary displays the active value (e.g. `▸ Embedding batch limit · 8,192 tokens`).
- **Controls:** One positive-integer `NumberInput` labeled **Max tokens per request** with placeholder `64,000 (default)` and helper text explaining that counts are estimated via `o200k_base` (also capped at 96 items/request), that lowering it accommodates tight self-hosted servers (e.g. `llama.cpp -b 8192`), and that single items over the limit are still sent alone. Clearing the field resets to default. Participates in the provider card's standard Save / Discard session.

## Alternatives Considered

- **Approach B (Approach A + reactive halving on multi-item 413/overflow when unset):** Rejected for v1. Self-healing on tight unconfigured local servers comes at the cost of fragile server-specific 400/413 vs single-row-overflow error classification, interaction with `embedMany`'s retries, and extra failed round-trips on every cold session. Users running small-batch self-hosted servers already configure their endpoint on the same card and can set `embedBatchTokenLimit` once.
- **Approach C (Expose both `embedBatchTokenLimit` and `embedBatchMaxRows` on `providers[]`):** Rejected (YAGNI). Fixing `MAX_EMBED_BATCH_ROWS = 96` in code clears Cohere, Gemini, Voyage, and OpenAI while costing only ~3 parallel waves on a 500-row sync, avoiding a second obscure transport knob.

## Adversarial Check

- **Load-bearing assumption:** `lib/ai/embedding.ts` can import `countTokens` from `@/lib/tokens` without violating ESLint module boundaries or forcing heavy module-eval work on `lib/embedder`. **Verified in code:** `lib/tokens` is an ESLint leaf (`eslint.config.js:233-240`), `lib/ai` already imports `lib/tokens`, and `lib/embedder/service.ts:54` lazily imports `@/lib/ai` only on provider embeds.
- **Single-item BPE warmup cost:** Checking `texts.length <= 1` before calling `countTokens` ensures `testEmbedder` health checks, single-query embeds, and single-row edits never trigger the 200k-entry `o200k_base` BPE map build on mobile cold start.
- **Sibling-abort error masking:** Recording `firstError` before calling `poolController.abort()` guarantees an auth failure (`EmbedderInitError`) on chunk 0 is never masked by chunk 1's synthetic `AbortError`.
- **SQLite `json_patch` clear semantics:** Same pitfall as Design #6 (`lib/actions/settings/json-write.ts`): clearing `embedBatchTokenLimit` requires emitting an explicit `null` tombstone in `json_patch` (or writing the cleaned provider object) so the key is actually deleted rather than silently retained.
- **Anchor stability & stale refs:** Grep across `docs/` confirmed no headings are renamed and `model-management.md:436` is the only active canonical reference to `maxEmbeddingsPerCall`.

## Integration Plan

### Canonical files to update

1. [`docs/data-model.md`](../data-model.md#app-settings-storage) — Add `embedBatchTokenLimit?: number` to `app_settings.providers[]` with comment documenting the 64,000 estimated-token default, 96-row cap, survival across refreshes/endpoint edits, and separation from per-model `maxInputTokens`.
2. [`docs/memory/model-management.md`](../memory/model-management.md#embed-failure-is-blocking) — Update lines 435–437 to describe token + row batching (`embedBatchTokenLimit` defaulting to 64,000 estimated `o200k_base` tokens, 96-row cap, 2 concurrent requests, single oversized items sent alone) instead of SDK `maxEmbeddingsPerCall`, preserving the all-or-nothing commit invariant.
3. [`docs/memory/retrieval.md`](../memory/retrieval.md#capability-flags--provider-side) — Add a cross-reference sentence under `maxInputTokens` contrasting per-model single-input window (`maxInputTokens`) with per-provider multi-row request budget (`embedBatchTokenLimit`).
4. [`docs/ui/screens/app-settings/app-settings.md`](../ui/screens/app-settings/app-settings.md#provider-list) — Document the collapsed `Embedding batch limit` disclosure right after `Custom headers` (gated by `providerTypeSupportsEmbedding`, default `64,000`, clearing removes key, helper note on `o200k_base` estimation and 96-row cap).
5. [`docs/ui/screens/app-settings/app-settings.html`](../ui/screens/app-settings/app-settings.html) — Add the collapsed `<details class="advanced">` disclosure for `Embedding batch limit` to the expanded `Ollama (local)` (`OpenAI-compatible`) provider card (omitted on Anthropic).
6. [`docs/implementation/roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding) — Mark `M7.1 — The blocking embed path has no per-request token budget` settled with pointers to this exploration and the updated canonical sections.
7. [`docs/followups.md`](../followups.md#data-model) — Remove the narrowed `Per-provider embed token budget (M7.1)` entry completely.

### Drift-check declarations

- **Renames:** None (no canonical headings or schema fields renamed).
- **Patterns adopted on a new surface:** None.
- **Followups resolved:** `Per-provider embed token budget (M7.1)` in [`docs/followups.md#data-model`](../followups.md#data-model) — removed completely.
- **Followups introduced:** None.
- **Wireframes updated:** `docs/ui/screens/app-settings/app-settings.html` (collapsed `Embedding batch limit` disclosure added on the OpenAI-compatible provider card).
- **Intentional repeated prose:** `data-model.md`, `model-management.md`, and `app-settings.md` each state the `64,000` default and `96`-row cap concisely for their respective audiences (schema, blocking-embed lifecycle, provider form).
