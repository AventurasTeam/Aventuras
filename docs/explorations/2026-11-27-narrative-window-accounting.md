# Per-turn narrative window-level accounting

**Date:** 2026-11-27
**Status:** Integrated into canonical docs
**Scope:** Subsystem A of the M7.2 window-level token accounting & classifier prompt budget followup. Covers per-turn narrative prompt headroom accounting in Story Settings and App Settings, plus runtime/canon alignment. Subsystem B (periodic classifier prompt budget) is designed separately.

## Problem

[`retrieval.md → Structural floor takes budget first`](../memory/retrieval.md#structural-floor-takes-budget-first) describes structural floor and prompt-overhead reservations consuming the model's context window ahead of per-type retrieval budgets, with the UI showing allocations `"of remaining ~X tokens after structural inject"`. [`architecture.md → The window figure`](../architecture.md#the-window-figure) likewise notes that turns stop when a prompt outgrows a known window because window-relative accounting is not yet implemented.

Meanwhile, Slice 4.4 shipped `stories.settings.retrievalBudgets` as five literal token `NumberInput`s (`1200 / 1800 / 1500 / 400 / 600 = 5,500` by default) with no link to the narrative model's context window, and the per-turn token breakdown (`c16e95889`) landed `countWithStoredProse` and the `promptCounts` LRU cache, making exact prompt-size estimation sub-millisecond in steady state.

Two tensions needed resolving before M7 planning:

1. Whether retrieval should silently scale/clamp user-configured budgets at runtime to fit the window, or keep budgets literal and let Story Settings guide the user.
2. How Story Settings computes the non-retrieval baseline (structural floor + prompt buffer + template overhead) without drifting from the pre-send check or re-encoding long chapter histories on the JS thread.

## Decisions

### 1. Literal runtime budgets; UI-guided headroom

- **`stories.settings.retrievalBudgets` stay literal at runtime.** `runRetrieval` never reads `generationWindow()` and never silently scales or clamps per-type budgets at turn time. Hard partitions and no cross-type spillover remain unchanged.
- **Pre-send check remains the sole enforcement gate.** [`architecture.md → The pre-send check`](../architecture.md#the-pre-send-check) continues comparing the rendered prompt as sent (no reply reserve, no margin) against `generationWindow()` and refusing prompts over a known window as `context-window` failures.
- **Probe & replay untouched.** `probe_captures` keep recording literal `params.retrievalBudgets`, `structural_floor`, and `prompt_buffer_tokens`. Simulator replay and parity tests require no changes, and no schema or `CAPTURE_VERSION` changes are needed.
- **Controls stay five `NumberInput`s.** Keep the shipped five additive `NumberInput`s instead of dynamic-ceiling sliders (which break when the window is `unknown` or spans 8k–1M tokens).

### 2. Dry-run empty-retrieval baseline estimator

A read-only async helper in `lib/` estimates the active branch's non-retrieval narrative prompt against the Story Settings form's **current draft**:

- **Data sources (SQLite-backed, read-only).** Reads the prompt buffer via `readPromptBuffer` straight from SQLite (never `entriesStore`, which is window-capped) and builds the real structural floor from SQLite via the same read-only floor-selection path retrieval uses (in-scene active entities + factions + held items + current location + loose items + active threads + `injection_mode='always'` rows + location map). Reading from SQLite keeps the estimator independent of working-set store hydration.
- **Draft inputs.** Incorporates unsaved Story Settings draft fields that affect the narrative prompt:
  - Memory draft: `fullChapterInBuffer`, `partialChapterBuffer`, `protectedBuffer`, `piggybackMode`
  - Generation draft: `definition`, `suggestionsEnabled` and enabled categories
  - Pack and Calendar drafts: active pack, `calendarId`, `worldTimeOrigin`
- **Dry-run render and count.** Assembles the `per-turn` narrative context with the real structural floor, draft buffer, `piggybackFires = (draft.piggybackMode === 'on')`, `suggestionsFire = (draft.suggestionsEnabled && enabledSlots.length > 0)`, and **empty retrieved buckets** (`entities`, `lore`, `happenings`, `threads`, `chapters` all empty). Renders system + user halves through the Liquid engine and counts them via `countWithStoredProse` + the `promptCounts` LRU cache, reusing each buffered entry's stored `content_tokens` (and falling back to `countTokens` on null rows, with the exact length guard for custom prose transforms).
- **Returned shape:**
  - `baselineTokens`: `o200k` estimate of the rendered non-retrieval prompt right now (excludes the next untyped user action; displayed with `~`).
  - `bufferTokens`: stored prose token sum of the buffered entries (`historyProseOf(buffer).tokens`), computed directly from the buffer rather than from `counted.named.history` so custom packs that omit `{% section 'history' %}` still project accurately.
- **Synchronous UI derivations.** Editing any of the five `retrievalBudgets` inputs, `chapterTokenThreshold`, or the draft narrative model on the Models tab does **not** re-run the Liquid render:
  - `window = generationWindow(providers, draftProviderId, draftModelId)` (resolved from the draft narrative override if set, else the app's default narrative profile).
  - `budgetTotal = sum(entities, lore, happenings, threads, chapters)` (when all five pass numeric validation).
  - `remainingNow = window.tokens - baselineTokens` (when `window.tokens !== null`).
  - **Full-chapter peak projection:** when `fullChapterInBuffer === true`, `chapterTokenThreshold` is valid, and `chapterTokenThreshold > bufferTokens`, compute `projectedBaseline = Math.max(0, baselineTokens - bufferTokens) + chapterTokenThreshold` and `remainingAtThreshold = window.tokens - projectedBaseline`. At the threshold, the open chapter exceeds `protectedBuffer`, so any prior-chapter spillover has dropped out and `chapterTokenThreshold` replaces `bufferTokens`.
- **Execution and freshness.** Runs on Memory tab mount, `branchId` change, or branch head-entry change, and debounced (~200 ms) when prompt-affecting draft fields change. Guarded by a request sequence counter so stale async responses are discarded. Skips recomputation (holding the last valid estimate) while draft `partialChapterBuffer` or `protectedBuffer` is temporarily invalid mid-edit.

### 3. UX surface

#### Story Settings · Memory · Retrieval budgets

Rendered beneath the five `NumberInput`s whenever all five pass numeric validation. All warnings are **non-blocking** (never disable Save) and reuse the `Tag tone="warning"` + muted explanation pattern from `ClassifierCadenceSection`.

| Condition                                                                                | Display                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Known window, fits (`budgetTotal <= remainingNow`, no peak warning)                      | `Total: <T> tokens · ~<R> remaining after scene, history & prompt overhead (of <W> window)`                                                                                                                                                                                                                                   |
| Known window, fits now, full-chapter peak exceeds (`budgetTotal > remainingAtThreshold`) | Same Line 1 + `Tag tone="warning"` (`May exceed before chapter close`): fits now, but at the `<threshold>`-token chapter threshold only `~<Rp>` remain (`~<O>` over). Copy names the threshold without promising auto-close (accurate when `chapterAutoClose` is off).                                                        |
| Known window, over budget (`remainingNow > 0`, `budgetTotal > remainingNow`)             | Same Line 1 + `Tag tone="warning"` (`Over model window`): budgets exceed remaining `~<R>` by `~<O>`; turns that fill them will be refused until budgets, history buffer, or model window change.                                                                                                                              |
| Known window, baseline alone over (`remainingNow <= 0`)                                  | `Total: <T> tokens · ~0 remaining (scene, history & prompt overhead already ~<B> of <W> window)` + `Tag tone="warning"` (`Over model window`).                                                                                                                                                                                |
| Unknown window (`window.source === 'unknown'`)                                           | `Total: <T> tokens · ~<B> tokens used by scene, history & prompt overhead` + muted line with inline `Set window` link to App Settings → Providers for that provider/model (routed through Story Settings' unsaved-changes guard when dirty). Returning from App Settings updates `window` reactively from `appSettingsStore`. |
| Unconfigured / missing narrative target                                                  | `Total: <T> tokens · ~<B> tokens used by scene, history & prompt overhead · narrative model not configured` (no broken `Set window` link).                                                                                                                                                                                    |
| Initial load / recomputing / template error                                              | First load: muted `Estimating prompt headroom…`. Recomputing: holds previous estimate (no layout jump). Liquid render throw: caught as `{ status: 'error' }`, showing a muted fallback note (`Couldn't estimate prompt overhead`), still warning if `budgetTotal > window.tokens` alone.                                      |

#### App Settings · Story Defaults · Memory

Because App Settings has no story, branch, scene, or history buffer, the dry-run estimator does **not** run. `RetrievalBudgetsSection` accepts an optional pure `headroom` prop (keeping the compound store-free) and renders:

- `Total: <T> tokens`
- If the default narrative profile's model has a known window `W`: `of <W> default narrative window (before scene, history & prompt overhead)`, with a non-blocking warning only if `budgetTotal > W` on its own.

## Adversarial check summary

Verified against `lib/pipeline/definitions/generation-context.ts`, `lib/ai/prompt-sections.ts`, `lib/ai/context-window.ts`, `lib/retrieval/buffer.ts`, `docs/ui/screens/story-settings/story-settings.html`, and inbound anchor refs across `docs/`:

- **Load-bearing assumption caught:** `buildGenerationContext` currently pulls `structuralLocation`, `structuralActiveThreads`, `structuralPinnedEntities`, `structuralSceneFactions`, `structuralPinnedLore`, and `structuralPinnedThreads` from `retrieval?.floor`. Passing `retrieval = undefined` would silently drop the structural floor to zero. The estimator must therefore run the read-only SQLite floor selection alongside `readPromptBuffer` and supply that `floor` with empty `bundles`.
- **Custom-pack `bufferTokens` edge caught:** Reading `bufferTokens` from `counted.named.history` fails if a custom pack omits `{% section 'history' %}` (double-counting the current buffer in the full-chapter peak projection). Sourcing `bufferTokens` directly from `historyProseOf(buffer).tokens` and flooring `baselineTokens - bufferTokens` at zero eliminates the hazard.
- **`chapterAutoClose = false` phrasing caught:** When auto-close is off, `chapterTokenThreshold` is guidance only, so peak-warning copy names `"at the <threshold>-token chapter threshold"` rather than asserting auto-close.
- **Doc cascade caught:** [`docs/followups.md → Tuning and play testing → Retrieval tuning`](../followups.md#tuning-and-play-testing) still contained a clause assuming window-relative accounting would fit prompts to the window; updated in the same commit.
- **Anchor stability verified:** No headings are renamed; all inbound references to `#structural-floor-takes-budget-first`, `#additive-ui`, `#the-window-figure`, and `#retrieval-budgets` remain valid.
- **Translation verified:** Display translation never alters prompt tokens, and `user-action-translation` replaces user input before prompt assembly, so baseline estimation needs no translation coupling.
