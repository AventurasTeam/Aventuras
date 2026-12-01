# Chapter-close `single` conversation and `shared` tools drivers

Settles the runtime contract for the two chapter-close profile switches
(`closeConversation` and `closeTools`) before M7.1 exposes them on
agent profiles and `lore-mgmt` story overrides. Designed 2026-11-28;
resolves the data-model followup "Chapter-close `single` conversation
and `shared` tools drivers (M7.1)" and replaces the M7.1 roadmap note's
open questions with a concrete implementation spec.

Builds on
[Chapter close's agent](./2026-10-31-chapter-close-agent.md) and the
M5 `close-agent` implementation.

## Why

[`chapter-close.md → Conversations`](../memory/chapter-close.md#conversations)
and [`data-model.md → App settings storage`](../data-model.md#app-settings-storage)
already define `closeConversation: 'split' | 'single'` and
`closeTools: 'separate' | 'shared'`, and
[`model-settings.md`](../ui/patterns/model-settings.md) already specs
their UI controls. M5 intentionally shipped only the defaults (`split`
and `separate`), leaving four concrete questions unsettled:

1. **Scope across non-prose tasks:** `Happenings` (before) and
   `Awareness` (after) carry no chapter prose in their system half,
   while the five per-part prose tasks (`lore`, `identity`, `threads`,
   `upkeep`, `lifecycle`) share one prose-bearing system half.
2. **Window overflow in `single`:** What happens when a carried
   conversation hits `context-window` at task start (`step === 1`) vs
   mid-task (`step > 1`), and what happens after any other early task
   stop (`budget`, `cut-off`, or a fresh-conversation `window`).
3. **Read check (`readSet`) semantics:** Whether reads carry across
   tasks in `single`, and what `readSet` holds after a conversation
   reset.
4. **Shared tool list & outside-task calls:** Which tools are offered,
   how outside-task calls are refused and logged, and how the two
   switches scope across `ModelSettings` owners.

## Ground truth from the M5 codebase

- **Disjoint per-task `readFields`:** `IDENTITY_READ_FIELDS`,
  `UPKEEP_READ_FIELDS`, and `LIFECYCLE_READ_FIELDS` expose disjoint
  columns on the same `entities` row (`Identity` sees
  traits/drives/voice; `Upkeep` sees keywords; `Lifecycle` sees
  status/retiredReason/collision). Carrying a row's read state from one
  task into another would let a later task overwrite fields the model
  never saw, breaking the
  [authorship contract](../data-model.md#authorship-contract).
  `CLOSE_INSTRUCTIONS` already instructs: _"Write only to a row you
  have read in this task."_
- **Zero-cost local overflow detection:** `generateToolStep` runs
  `windowCheckMiddleware` (`lib/ai/context-window.ts`) over the full
  `prompt` (system, user, assistant text/reasoning/tool-calls, tool
  results) and every tool schema before HTTP dispatch whenever the
  window is known, and normalizes provider 4xx overflows (including
  vLLM's `max_tokens` reservation and unknown-window servers) into the
  same `context-window` tier.
- **Final assistant turn dropped in `split`:** `runCloseTask`
  (`lib/pipeline/definitions/close-agent/run-task.ts`) currently
  returns `{ status: 'finished' }` immediately when
  `calls.length === 0 && invalidCalls.length === 0` without appending
  `result.step.responseMessages`. In `single`, omitting that assistant
  message would leave two consecutive `user` turns (or `tool` → `user`)
  when the next task appends its user message, which Anthropic and
  strict chat templates reject.
- **Idempotent handles & dynamic start reads:** `CloseIds.show`
  (`lib/pipeline/definitions/close-agent/ids.ts`) is idempotent and
  preserves every allocated handle across re-runs of `def.start`;
  `startLore` computes remaining lore creates live from `ledger`, and
  `renderClosePrompt` hits the system-half token-count cache on
  repeated renders.
- **`outsideTask` stub already exists:** `run-task.ts` already defines
  `outsideTask` when `byName.get(call.toolName)` is `undefined`,
  returning a `rejected` tool result without writing to `ledger.calls`.
- **`FIELD_SLOTS` in `lib/ai/model-settings.ts`:** Currently partitions
  `ModelSettings` into `'all' | 'agents'` only; adding `'lore-mgmt'`
  keeps story overrides for other agents free of close-only keys while
  letting agent profiles hold both switches.

## Decisions

### 1. Unified task loop with per-part conversation carrier

Keep `runCloseTask` as the single step/dispatch loop for both `split`
and `single`, rather than writing a duplicate `runSinglePart` driver
(which would risk drift on `stepMessages`, `repeatedId`, `invalidCalls`,
and abort handling) or using proactive token-threshold pre-resets (which
fail on unknown-window servers and prematurely bust the KV cache).

`closeAgentPhase` resolves `closeConversation` (default `'split'`) and
`closeTools` (default `'separate'`, ignored under `'single'`, where
effective tool mode is `'shared'`) once from
`resolveModel('lore-mgmt', config).params`.

### 2. Conversation and shared-tool boundaries align on `perPart`

- **Conversations:** `Happenings` (`before`, part 0) and `Awareness`
  (`after`, part 0) have no prose in their system half and always run
  in their own conversations. Under `single`, each part (`1..P`) creates
  one `PartConversation` (`{ system, openingUser, tail }`) shared across
  its five `perPart` prose tasks (`lore`, `identity`, `threads`,
  `upkeep`, `lifecycle`). Passing `{ prompt: { system, user: openingUser }, messages: tail }`
  into `generateToolStep` requires no change to `ToolStepRequest`,
  `windowCheck`, or `anthropicCacheMarkerMiddleware`.
- **Shared tool list (14 prose tools):** Built deterministically once
  from `slots.perPart` in canonical task order with first-seen
  deduplication (`read_row`, `create_lore`, `update_lore`,
  `search_world`, `update_character`, `update_faction`,
  `update_thread`, `merge_threads`, `update_place`, `update_item`,
  `set_keywords`, `mark_common_knowledge`, `retire_entity`,
  `flag_duplicate`). Sent on `perPart` tasks under `split + shared` and
  under `single`. `Happenings` (3 tools) and `Awareness` (2 tools)
  always keep their own tool lists so non-prose tools (`read_turns`,
  `merge_happenings`, `set_pin`) are never exposed to prose tasks.
- **Outside-task refusal:** `byName` dispatch always uses `def.tools`
  only. Calling a tool present in `offeredTools` but outside `def.tools`
  returns `{ result: 'rejected', reason: "<tool> is not one of this task's tools; this task's tools are <names>" }`,
  counts toward `ledger.noteToolCall()`, consumes the step, logs
  `memory.close_tool_outside_task` (`debug`), and stays out of
  `close_report.calls` (tool-scope slip, not a user-applicable write).
- **Skipped tasks & custom-pack divergence:** A task whose `start`
  returns `null` appends nothing to the `single` conversation. Before
  appending a non-empty task `T_k`, if `rendered.system !== conv.system`
  (possible only when a custom prompt pack overrides one prose task's
  system half), reset the conversation (`trigger: 'system-diverged'`)
  so `T_k`'s custom system half takes effect.

### 3. `single` overflow recovery and early-stop resets

Let `historyCarried` be `true` when `T_k` opens on a non-empty
`PartConversation` from an earlier task of the same part. Pass
`firstCall: step === 1 && !historyCarried` to `generateToolStep` so a
`context-window` error fails the close **only** when a task cannot fit
on step 1 of a fresh conversation (exact parity with `split`).

- **Task-start overflow (`step === 1`, `historyCarried === true`):**
  Reset `conv` to `{ system: rendered.system, openingUser: rendered.user, tail: [] }`,
  set `historyCarried = false`, log `memory.close_conversation_reset`
  (`trigger: 'task-start'`), and retry step 1 immediately with
  `firstCall: true` (does not consume a step). If the fresh step 1
  still overflows, fail the close.
- **Mid-task overflow (`step > 1`, `historyCarried === true`):**
  Log `memory.close_conversation_reset` (`trigger: 'mid-task'`,
  `step`), re-run `def.start(promptCtx)` against current SQLite state
  (reflecting writes landed in steps `1..s-1`). If `start === null`,
  clear `conv` and return `finished`. Otherwise re-render with updated
  `writesSoFar`, reset `readSet` to the fresh `start.seeds`, reset
  `conv` to the fresh prompt with `historyCarried = false`, and
  continue at the same step `s` within the remaining 64-step budget
  (`firstCall: false`, so a second overflow while already fresh stops
  `T_k` as `window` and preserves what landed rather than discarding the
  whole close).
- **Fresh-conversation overflow (`historyCarried === false`, `step > 1`)
  or other early stop (`budget`, `cut-off`):** Stop `T_k` early, record
  in `close_report.stopped`, and clear `conv` so the next task opens
  fresh rather than appending onto an unbalanced `tool` or `user` tail.
  Emit `memory.close_conversation_reset` (`trigger: 'prior-stop'`,
  `stopReason`) only if a subsequent prose task actually starts in that
  part.
- **Normal finish:** Append `result.step.responseMessages` to
  `conv.tail` when it contains an `assistant` message with non-empty
  content (non-empty string or non-empty content parts); otherwise
  clear `conv` (`stopReason: 'empty-finish'`) so Anthropic and strict
  templates never see an empty or missing assistant turn between user
  messages.

Transparent resets do not write to `close_report.stopped` or surface in
the Review window. At most one reset can occur per task, and step
budget remains 64 executed steps per task per part.

### 4. `readSet` invariant

A row is in `readSet` **if and only if** all of the active task's
writable fields for that row are present in the active conversation:

- **Per-task boundary:** Every task initializes `readSet` solely from
  its own `start.seeds`; reads and creates never carry across tasks
  even inside one `single` conversation.
- **Mid-task reset:** Discards `readSet` and re-seeds solely from the
  re-run `def.start(promptCtx).seeds`. Rows previously read via
  `read_row` or created in steps `1..s-1` whose tool outputs were
  dropped on reset must be read via `read_row` again unless the fresh
  start shows all of the task's writable fields for them.
- **Handles:** `CloseIds` stays chapter-wide and never resets.

### 5. Observability and `ModelSettings` scoping

- Add `memory.close_conversation_reset` (`info`: `{ task, part, trigger, step?, stopReason? }`)
  and `memory.close_tool_outside_task` (`debug`: `{ task, part, tool }`)
  to [`observability.md`](../observability.md#subsystem-emission-inventory).
  (Note: `provider.context_window` at `warn` still logs from
  `tool-step.ts` on the overflow that triggers a reset, giving Tab 4
  the estimate/window alongside the reset.)
- Add optional `closeConversation` and `closeTools` to
  `modelSettingsSchema` (`lib/db/app-settings/model-settings-schema.ts`,
  no `.default()`) and tag them `'lore-mgmt'` in `FIELD_SLOTS`
  (`lib/ai/model-settings.ts`) so agent profiles and `lore-mgmt` story
  overrides hold them while narrative and other agent overrides do not.

## Adversarial check

- **Empty assistant turn on Anthropic / strict templates:** Checked
  `run-task.ts:231` — normal finish currently returns without pushing
  `responseMessages`. Added explicit non-empty assistant check on
  append, falling back to a clean conversation clear (`empty-finish`)
  if a provider ever emits an empty assistant turn.
- **Re-running `def.start` on mid-task reset:** Checked `ids.ts`
  (`show` is idempotent and refreshes retitled names), `lore.ts`
  (`limits.left` reads `landedCalls` live), `turns.ts`
  (`renderClosePrompt` hits the system-half count cache), and
  `chapter-close-agent.ts` (`close_task_start` yields before
  `runCloseTask`, so resets never duplicate progress events).
- **Review "corrected by same task" dedup:** Checked
  `chapter-close.md → Review` — calls before and after a mid-task reset
  share `{ task, part }` in `ledger.calls`, so a refusal before reset
  that lands after reset still drops out of Not applied.
- **Inbound doc consistency:** Checked all mentions of
  `closeConversation`, `closeTools`, `17 tools`, and `single
conversation` across `docs/`. `followups.md`'s tuning entry
  ("17 tools") updates to 14 tools to match the per-part shared scope;
  `chapter-close.md` and `model-settings.md` clarify prose-task scope.

## Integration plan

- [`docs/memory/chapter-close.md`](../memory/chapter-close.md):
  update `Conversations` and `Parts` with the exact `single`
  conversation scope (per-part prose tasks; Happenings/Awareness
  separate), the 14-tool per-part `shared` union and outside-task
  refusal behavior, `single` overflow recovery (`task-start` vs
  `mid-task`), early-stop / empty-finish / system-divergence resets,
  and the `readSet` invariant across tasks and resets.
- [`docs/observability.md`](../observability.md): add
  `close_conversation_reset` and `close_tool_outside_task` to the
  `memory.*` subsystem emission inventory.
- [`docs/ui/patterns/model-settings.md`](../ui/patterns/model-settings.md):
  tighten the `Chapter close` field prose so `single` and `shared`
  reflect per-part prose-task scope.
- [`docs/followups.md`](../followups.md): remove the resolved
  "Chapter-close `single` conversation and `shared` tools drivers
  (M7.1)" entry from `Data-model`; update "17 tools" → "14 tools" in
  `Tune the close's agent`.
- [`docs/implementation/roadmap.md`](../implementation/roadmap.md):
  update the M7.1 "A close's two profile switches" deferral note to
  point at the settled contract and exploration record (noting
  `modelSettingsSchema`, `FIELD_SLOTS` `'lore-mgmt'` scoping,
  `PartConversation` + `offeredTools` in `run-task.ts` /
  `chapter-close-agent.ts`, and the two log events).
