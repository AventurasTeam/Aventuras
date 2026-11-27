# Classifier Prompt Budget — Exploration & Design

**Date:** 2026-11-27
**Status:** Design complete — ready for canonical integration
**Scope:** Automatic token-budgeted prompt assembly, relevance-tiered lean baseline, and progressive trim ladder for the periodic classifier (`periodic-classifier` pipeline). Complements the per-turn narrative headroom design ([`2026-11-27-narrative-window-accounting.md`](./2026-11-27-narrative-window-accounting.md)).

## Problem

[`classifierWindowMaxEntries`](../architecture.md#settings-strict-types-defaults-at-load) (app setting, default `20`) bounds only the `Turns to classify` block by entry count. In `buildClassifierContext` (`lib/pipeline/definitions/classifier-context.ts`), every other prompt list except `Known happenings` ships unbounded:

- **Known entities** — every character, item, and faction on the branch of any status (`active`, `staged`, `retired`), with its full description, keywords, faction, and standing.
- **Places** — every location on the branch of any status and mode, nested with full descriptions and keywords.
- **Known relationships** — every stored perspective line on the branch.
- **Threads** — every thread on the branch, including `resolved` and `failed`.

Even moderate worlds accumulate tens of thousands of tokens of dead weight on every pass, and when the rendered prompt exceeds a known classifier model window, the [pre-send check](../architecture.md#the-pre-send-check) refuses the pass unsent. Because an owed periodic pass must succeed before the branch's next turn ([`classifier.md → Failure policy`](../memory/classifier.md#failure-policy)), a prompt overflow deadlocks every Send on the branch until the user swaps models or deletes world data.

## Settled decisions

1. **Both lean baseline and window-aware progressive trim.** Always prune obvious dead weight deterministically on every pass, and run a progressive token-budgeted trim ladder whenever the lean prompt exceeds the target budget.
2. **Automatic from the classifier model's window — no new settings knobs.** Keep `classifierWindowMaxEntries` as the upper turn cap in `appSettings`. Derive the token budget automatically from `generationWindow()` (configured provider window chip, else detected `/models` figure) with a fixed safety ceiling when unknown.
3. **Periodic classifier only.** The per-turn piggyback fallback classifier (`piggyback-fallback-classifier`) is out of scope: it already uses the narrative turn's budgeted memory blocks, emits an ID-only active/staged roster without descriptions, and covers only `fallbackContextTurns`.
4. **Pre-send check unchanged.** `windowCheckMiddleware` remains the sole enforcement gate (`prompt <= W`, no reply reserve, no margin). Prompt fitting is an upstream pass-preparation step before `boundedStructuredCall`.

## Budget target & counting

Resolve the `classifier` model (respecting story overrides) before building the prompt:

- **Known window (`W = generationWindow().tokens`):**
  ```text
  replyHeadroom = max(resolved.params.maxOutput ?? 0, min(4_096, floor(W * 0.25)))
  targetBudget  = max(0, W - replyHeadroom)
  ```
  Reserving `maxOutput` when configured avoids rejections on strict servers (vLLM, Anthropic, OpenAI) that check `prompt + max_tokens <= W`. When `maxOutput` is unset, reserving `min(4_096, 25% of W)` leaves room for the structured JSON reply so it does not fail as a cut-off reply ([`classifier.md → Failure policy`](../memory/classifier.md#failure-policy)).
- **Unknown window (`generationWindow().tokens === null`):**
  `targetBudget = 32_000` tokens — mirroring [`chapter-close.md → Parts`](../memory/chapter-close.md#parts)'s 32k unknown-window part ceiling. Caps runaway prompt growth on silent-truncation servers (Ollama, LM Studio) and bounds API spend.
- **Exact parity counting:** Count `system` half + `user` half + injected JSON schema contract (`contract.system` and `contract.closing` from `promptContract(jsonSchema)` whenever `resolved.params.structuredOutput !== 'force-on'`) through the shared `countPromptText` cache (`lib/ai/context-window.ts`). Because `system` and the schema contract are invariant across shrink steps and cached, only the `user` half re-counts during trimming.

## Always-on lean baseline

Computed deterministically for the candidate `window` with **no embedder calls** (preserving [`classifier.md → Embedding compute boundary`](../memory/classifier.md#embedding-compute-boundary)) and **no extra LLM calls**.

### Window-relevant set (`relevantIds`)

1. **Direct turn anchors:** every entity ID in any window turn's `sceneEntities` or `currentLocationId`, plus the branch's `leadId` and every character named in a turn's `leadMark`.
2. **Prose lexical matches:** every entity on the branch (character, item, faction, or location — **any status, including `retired` and `staged`**) whose `[name, ...keywords]` (normalized with `normalizeTerm`) matches the concatenated window prose via `matchTerms` (`lib/retrieval/name-index.ts`, Unicode/NFC/CJK-safe).
3. **1-hop structural closure:** the `faction_id` of every relevant character.

### Per-list baseline rules

| List                                     | Window-relevant rows                                                                                                                                                                                                 | Non-relevant `active` / `staged` rows                                                           | Non-relevant `retired` rows                                                                                                                      |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Known entities**                       | Full line (ID, name, kind, status, `description`, `keywords`, `faction`, `standing`)                                                                                                                                 | Compact line (ID, name, kind, status, `keywords`, `faction`, `standing` — **no `description`**) | **Omitted** from prompt                                                                                                                          |
| **Places** (`places` + `placesUnplaced`) | Full line (ID, name, status + `retiredReason`, `description`, `keywords`)                                                                                                                                            | Compact line (ID, name, status, `keywords` — **no `description`**)                              | **Omitted**, except retired ancestors of any listed place stay as **compact lines** (with `retiredReason`) so tree nesting never orphans a child |
| **Known relationships**                  | Included whenever **both** characters are listed in `Known entities` **and at least one** is in `relevantIds`                                                                                                        | —                                                                                               | Omitted                                                                                                                                          |
| **Known happenings**                     | **Unchanged** (`injectedHappenings` + recent open-region/`protectedBuffer` + created-from-recent, title-only)                                                                                                        | —                                                                                               | —                                                                                                                                                |
| **Threads**                              | All `pending` and `active` threads; `resolved` / `failed` threads included only when `resolvedAtEntryId` or `triggeredAtEntryId` is in `recentEntryIds`, or when `matchTerms` hits their `title` in the window prose | —                                                                                               | Older unmentioned `resolved` / `failed` threads **omitted**                                                                                      |

## Progressive trim ladder

If the lean baseline renders at `totalTokens <= targetBudget`, send immediately (fast path: one render, one count). Otherwise apply up to four deterministic stages in order, stopping as soon as `totalTokens <= targetBudget`:

### Stage 1 — Shrink `Turns to classify` (zero roster loss)

Test whether `k = 1` turn + full lean roster fits `<= targetBudget`:

- **If yes:** the roster fits and the turns window is what overflowed. Binary-search the largest `k ∈ [1, N − 1]` that fits `targetBudget`, building each candidate window via `buildClassifierWindow` (slicing `entries` through `initialTurns[k − 1].position`, so `truncated = true`, `coversThrough = turns[k − 1].position`, and `injectedHappenings` scope cleanly) and recomputing `recentEntryIds`, `knownHappenings`, and `relevantIds`.
  - **Pair preservation:** if a candidate cut `k >= 2` lands on a `user_action` whose immediately following backlog entry is `ai_reply`, step back to `k − 1` so the user's attempt and its deciding narration stay together in the next pass. Break a pair only if `k = 2` does not fit.
  - **Stop and send.** Leftover turns roll into subsequent passes via `processedThrough` (chained immediately by `passChainsTo` during chapter-close Phase 0 / re-run, or drained on subsequent Sends / `[Run classifier now]` in normal play).
- **If no:** the world roster itself overflows alongside even one turn. Do not shatter the turns window down to 1 just to retain unmentioned entities; proceed to Stage 2.

### Stage 2 — Prune non-relevant compact roster rows

- First, if the `N` turns alone exceed `floor(targetBudget * 0.5)`, shrink `k` down (at pair boundaries, floor `1`) until turns fit within half the budget so turns do not starve the roster.
- Drop **non-relevant** compact rows in strict priority order until `totalTokens <= targetBudget` (never dropping any row in `relevantIds` or any ancestor of a kept place, and removing any relationship whose second character was just dropped):
  1. Non-relevant `item` entities.
  2. Non-relevant `staged` entities and non-relevant `staged` leaf places.
  3. Non-relevant `active` entities (characters, then factions) and non-relevant `active` leaf places, oldest `updatedAt` ascending (tie-broken by `id`). Leaf places in both `places` and `placesUnplaced` are pruned bottom-up against `parentOfLocations` so no kept child loses its parent; once all descendants of a retired non-relevant ancestor drop, that ancestor becomes a leaf and drops too.

### Stage 3 — Strip detail on relevant rows & trim auxiliary lists

Only reached if still over `targetBudget` after every non-relevant compact row has been dropped:

1. Strip `description` from relevant entities and places (preserving ID, name, kind, status, keywords, faction, standing).
2. Cap `keywords` to the first 5 per remaining row and drop `standing` / `retiredReason` text if still over.
3. Trim auxiliary lists in order:
   - `Known relationships`: keep only pairs where **both** characters are in `relevantIds`, then oldest `updatedAt` first.
   - `Threads`: drop `resolved` / `failed`, then `pending`, keeping `active` last (oldest `updatedAt` first within each tier).
   - `Known happenings`: keep `injectedHappenings`, dropping oldest non-injected recent happenings first.

### Stage 4 — Hard floor (`k = 1`) → pre-send check

- If `k > 1` and Stage 3 still exceeds `targetBudget`, shrink `k` to `1` (breaking a `user_action` / `ai_reply` pair if `k = 2` still exceeds `targetBudget`) and rebuild the Stage 3 prompt for that single turn.
- **Never drop** the last remaining turn, `system` half, JSON schema contract, `lead`, or the scene/location IDs referenced by that turn.
- Hand to `boundedStructuredCall`. If `totalTokens > W` on a known window, `windowCheckMiddleware` refuses with `ContextWindowError` and surfaces the existing **Memory update failed** system entry (`Set window` + `Retry`).

## Code-grounded adversarial findings

Verified against `lib/pipeline/definitions/periodic-classifier.ts`, `lib/pipeline/definitions/classifier-context.ts`, `lib/classifier/plan-context.ts`, `lib/classifier/plan-places.ts`, `lib/classifier/plan-plot.ts`, `lib/classifier/window.ts`, `lib/world/location-map.ts`, `lib/prompts/bundled/periodic-classifier.ts`, and `docs/`:

1. **Zero Liquid template or `templateContextMap` changes required.** `PERIODIC_CLASSIFIER.user` already renders `description`, `keywords`, `standing`, and `retiredReason` conditionally (`{% if ... %}`), and `PERIODIC_CLASSIFIER.system` never claims every retired row or every description is listed. Setting stripped fields to `null` / sliced arrays preserves prompt-cache stability on the system half and works automatically with customized `periodic-classifier` templates.
2. **Branch-wide vs prompt-listed inputs to `buildClassifierActions`.** `reconcileNewEntity` and `buildClassifierActions`'s `entities` parameter MUST continue receiving the **full branch** `entities` snapshot (required for exact/partial namesake reconciliation, `name-taken` checks, `realPlacementOf`, and place sibling matching). Meanwhile `idMap`, `deps.happenings`, and `deps.threads` receive the **prompt-listed** sets so `unseenRefs` guards match what the prompt actually showed and zero dangling placeholders leak.
3. **`buildClassifierWindow` reuse on Stage 1 / Stage 4 shrink.** Passing the original fetched `entries` with `maxEntries` set to the `candidates`-index of `initialTurns[k − 1]` plus 1 automatically yields `truncated = true`, `coversThrough = turns[k − 1].position` (never landing on a trailing `system` row), and `injectedHappenings` scoped to the kept turns.
4. **Fit before marking `running`.** Model resolution (`resolveModel` / `generationWindow`) and prompt fitting run before `writeStatus(ctx, nextStatusOnStart(status))`, so an error or abort during fitting never leaves the branch held `running`.
5. **Existing parked item & wireframe alignment.**
   - [`parked.md`](../parked.md) currently holds a combined entry (`The pass lists the whole roster`) covering both the periodic pass's unbounded roster (now resolved by this design) and chapter close's Threads task (still parked). Narrow that entry to chapter close's Threads task alone (no inbound links target the old heading).
   - [`app-settings.html`](../ui/screens/app-settings/app-settings.html) line 583 repeats the window-chip note ("calls past it are refused, not shortened. A small window also splits a chapter close into parts") and needs the same small copy update as [`app-settings.md → Context window`](../ui/screens/app-settings/app-settings.md#context-window).

## Observability

- **Baseline passes (no progressive trim):** no extra log; `provider.prompt_estimate` already logs every attempt's token count at `debug`.
- **Trimmed passes (Stage 1–4):** emit `classifier.prompt_trimmed` via `ctx.log`:
  - `info` when only Stage 1 ran (turns shrunk; zero world-state fidelity lost).
  - `warn` when Stage 2, 3, or 4 ran (non-relevant rows, relevant descriptions, or auxiliary lists dropped).
  - Payload: `{ stage, targetBudget, window, windowSource, initialTokens, finalTokens, initialTurns, finalTurns, droppedEntities, droppedPlaces, strippedDescriptions, droppedRelationships, droppedThreads, droppedHappenings }`.
- **No toast or banner on successful trim.**

## Trade-offs & accepted gaps

- **Retired entity mentioned only by an unseen epithet:** any mention by name or stored keyword pulls a retired row into `relevantIds` (with description). A mention exclusively by a brand-new alias falls back to code-side reconciliation / World collision review — accepted over carrying every retired row forever.
- **Stage 2 pruning of distant active entities on huge worlds with tiny windows:** an oblique mention of a pruned distant active entity falls back to reconciliation / World collision review, trading a rare duplicate-review flag for preventing permanent branch deadlock.
