# Slice 7c.5 — A close's conversations, shared tools and the lore cap

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** none. Day-one startable
  ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** [Slice 7c.9](./09-story-defaults.md), through the lore
  cap alone: the column, the config key and its bounds. 7c.9 waits for
  the lore cap's PR (the first of the two stacked PRs below, or the one
  PR if the slice isn't split), never for the switches.
- **Contracts:** provides
  [C5](../milestone.md#c5--a-closes-switches-and-the-lore-cap) whole.
  Follows [C7](../milestone.md#c7--prompts-after-the-guard-lands) (the
  lore template's edit), [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon).
- **Gated by C9:** no. None of R1 to R6 touches this slice. The canon
  its own open questions settle is edited in its own PR (below).
- **Builds on Milestone 7, all landed:**
  - `lib/ai/tool-step.ts` as
    [Slice 7.1](../../07-providers-app-settings-onboarding/slices/01-sdk-v7-abort-contract.md)
    and
    [Slice 7.6](../../07-providers-app-settings-onboarding/slices/06-provider-adapters.md)
    left it. This slice edits three comments there and no code: a part's
    conversation rides in the request's `messages` (`:184`), and a reset
    hangs on the window stop `failedOutcome` returns (`:244-251`).
  - The run's settings snapshot, the lint fence around it and
    `phaseContextFor`, from
    [Slice 7.15](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md),
    for the lore cap's read.
  - `ModelSettingsForm`, its draft helpers, `ownerFieldsOf` and the
    profile card's dirty fields, from
    [Slice 7.11](../../07-providers-app-settings-onboarding/slices/11-profiles-model-settings-form.md),
    and the override rows
    [Slice 7.14](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md)
    put on that form.
- **Shares files (C8).** Each is an unordered pair with a "second to
  land" criterion under
  [Acceptance criteria](#acceptance-criteria):
  - [Slice 7c.7](./07-regenerate-summary.md):
    `lib/pipeline/definitions/chapter-close-metadata.ts`, read here and
    never edited. 7c.7 lifts the part cut into `cutChapterRangeParts`;
    the close's two parking writes stay in `cutRerunParts`.
  - [Slice 7c.4](./04-bundled-pack-guard.md): the lore template (C7),
    7c.4's `close-agent/render-parity.test.ts`, and
    `lib/prompts/bundled/system-half-stability.test.ts`, which 7c.4
    rewrites and this slice adds one case to.
  - Slices [7c.1](./01-story-settings-per-tab-saves.md) and
    [7c.2](./02-generation-tab-lead.md), on the `lib/db/index.ts`
    barrel.
  - The migration, with
    [Slice 7b.2](../../07b-diagnostics-hub-probe/slices/02-probe-capture-simulator.md)'s:
    no edge. Whichever merges later is regenerated on top of the other
    (C8's migration rule), so this slice doesn't wait for it.
- **Size:** about 22 tasks.
  - The lore cap, 6: the migration with its test 1; the schema key,
    defaults, store and the reset's test 1; the cap from the run's
    snapshot through the tool context and the hand-built test contexts,
    with the mid-close change test 1;
    `startLore`, the cap-0 filter on a task's own tools where its tool
    list is sent (`close-agent/run-task.ts:191-192`), `planCreateLore`,
    the note and the description 1; the template's wording at 0 and its
    variable's description 1; the E2E close at 0 and its seed helper 1.
  - The switches, 16: the carried tail on the four wires 1; the two
    keys, the slot value and the profile card's field list 1; the
    close's shape and the part union 1; what a step offers and the
    outside-task refusal 1; the part conversation (open, join, append
    the final message) 1; the empty finish and a diverged system half 1;
    the task-start reset 1; the mid-task reset 2; the prior-stop clear
    and the log timing 1; the form's two segments 1; their stories and
    draft tests 1; the mock's task queues 1; the dev mock and testing.md
    1; the E2E close under `single` 1; canon, mutation checks and gates
    1.
  - **Why one slice past twenty.** The two halves meet where a task's
    tool list is sent (`close-agent/run-task.ts:191-192`, C8): the cap
    filters a task's own tools, and the switches decide whether a step
    sends those or the part union built from them. Split into two
    slices, each would rebuild that one seam against the other's
    contract; as one slice, the seam is written once. 7c.9 still needs
    only the lore cap, which the fallback below lands first.
  - **Fallback split**, if planning lands past 24 or review wants it
    smaller: two stacked PRs.
    1. **The lore cap** (the 6 tasks above), on `main`. It holds the
       only migration, the cap-0 filter on a task's own tools, and the
       3a canon line on the cap's refusal; 7c.9 waits for this PR alone.
    2. **The switches** (the 16), on the first. The part union is built
       from the tools the first PR's filter leaves, where a task's tool
       list is sent, and the 3a canon line on the `shared` union lands
       here. The form's segments stay with the keys: once the schema and
       the owner table hold them, a form without the segments leaves a
       profile two fields nobody can see or set.

## Goal

A close shapes its conversations and its tools by the profile it runs
on, and creates no more lore than the app allows. This slice delivers
the two model settings keys and their `'lore-mgmt'` slot value; the
driver's per-part tool union, its outside-task refusal, a part's
conversation and its four resets with their logs; the
`close_lore_create_cap` column with its config key, defaults and store
fields; the cap's read from the run's snapshot and what the Lore task,
its tools and its template do with it; per-task queues on a shared tool
list in the mock; and the two switches' segments in the model settings
form. It builds no writer and no control for the cap, which are 7c.9's
(C4).

## Background

Each close task runs in its own conversation with its own tools today
(`lib/pipeline/definitions/close-agent/run-task.ts:171-262`): M5 shipped
the defaults of two profile switches canon had already specified. Under
`single`, a part's five prose tasks share one conversation, which keeps
the chapter cached and needs a window that holds it, so an overflow
resets the carried history instead of failing the close; under `shared`,
every prose task is offered the union of their tools and the driver
refuses a call outside the active task. The lore cap is a constant of
3 (`close-agent/lore-tools.ts:27`); canon makes it an app-wide setting
from 0 to 20, read once at the close's start, where 0 keeps
`update_lore` and drops `create_lore`. Canon wins wherever this summary
differs.

## Required reading

- [milestone.md → C5](../milestone.md#c5--a-closes-switches-and-the-lore-cap),
  whole;
  [C7](../milestone.md#c7--prompts-after-the-guard-lands) (who edits
  prompts, and the parity tests);
  [C8](../milestone.md#c8--shared-files) (the chapter-close files, the
  close task files, the parity test files and the E2E harness, and the
  migration rule)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "A close honours its profile" and "The lore cap is a setting"; and
  [Open questions](../milestone.md#open-questions): the canon that
  disagrees with itself
- [chapter-close.md → Conversations](../../../../memory/chapter-close.md#conversations),
  whole: the switches, the outside-task refusal, the `single` lifecycle,
  the resets and the read check
- [chapter-close.md → Parts](../../../../memory/chapter-close.md#parts),
  [Run order](../../../../memory/chapter-close.md#run-order),
  [Tools and writes](../../../../memory/chapter-close.md#tools-and-writes)
  and [When a task stops](../../../../memory/chapter-close.md#when-a-task-stops)
- [chapter-close.md → 3a — lore creation](../../../../memory/chapter-close.md#3a--lore-creation),
  the cap's bullet;
  [Phase 0](../../../../memory/chapter-close.md#phase-0--catch-up-passes)
  and [Re-running a close](../../../../memory/chapter-close.md#re-running-a-close)
  for where a close starts
- [model-settings.md → Fields](../../../../ui/patterns/model-settings.md#fields)
  (Chapter close) and
  [Which fields an owner shows](../../../../ui/patterns/model-settings.md#which-fields-an-owner-shows)
- [data-model.md → App settings storage](../../../../data-model.md#app-settings-storage):
  `ModelSettings` and the chapter-close lore create cap
- [generation-pipeline.md → A run's settings](../../../../generation-pipeline.md#a-runs-settings):
  the snapshot the cap is read from
- [observability.md → Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory):
  `memory.close_tool_outside_task` and
  `memory.close_conversation_reset`
- [story-settings.md → An override row](../../../../ui/screens/story-settings/story-settings.md#an-override-row)
  (which override carries the switches)
- [architecture.md → System and user halves](../../../../architecture.md#system-and-user-halves)
  and [The pre-send check](../../../../architecture.md#the-pre-send-check)
- [testing.md → Mock LLM](../../../../testing.md#mock-llm) (Tool
  lanes), [Fixture and seed contract](../../../../testing.md#fixture--seed-contract)
  and [Tier 1 — assert in the database](../../../../testing.md#tier-1--assert-in-the-database)
- [code-conventions.md → Testing discipline](../../../../code-conventions.md#testing-discipline)
- [Drizzle drops keys the table has no column for → How to apply](../../../lessons-learned/drizzle-drops-unknown-keys.md#how-to-apply):
  the reset writes the defaults through `.set()`, so a test reads the
  column
- [Keep the test setup's import graph thin → How to apply](../../../lessons-learned/test-setup-import-graph-breaks-mocks.md#how-to-apply):
  the runner's tests mock `@/lib/ai`'s `generateToolStep`, as
  `close-agent/driver.test.ts` does
- Sibling slices:
  [7c.7 → The part cut, shared](./07-regenerate-summary.md#the-part-cut-shared-c8)
  (`cutChapterRangeParts`, which criterion 33 holds) and
  [7c.4 → Run-time key parity](./04-bundled-pack-guard.md#run-time-key-parity)
  (`close-agent/render-parity.test.ts`, which criterion 34 holds)
- Milestone 7's Implementation notes, where a slice's own contract and
  what shipped differ:
  [7.1](../../07-providers-app-settings-onboarding/slices/01-sdk-v7-abort-contract.md#implementation-notes)
  (the SDK's aliases and the sent body),
  [7.11](../../07-providers-app-settings-onboarding/slices/11-profiles-model-settings-form.md#implementation-notes)
  (the form and the Profiles tab's dirty labels),
  [7.14 → What a later slice must remember](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md#what-a-later-slice-must-remember)
  and
  [7.15 → Implementer choices](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md#implementer-choices)
  (the lint fence, `phaseContextFor` and the snapshot's type)
- Rationale only, never authority:
  [the close conversation exploration → Decisions](../../../../explorations/2026-11-28-close-conversation-tools.md#decisions)
  and
  [the small settings rulings → 4](../../../../explorations/2026-12-01-m7-small-settings-and-ux-rulings.md#4-chapter-close-lore-cap-of-3-key-persistence-and-placement)

## Scope: in

### The carrier under the AI SDK (C5)

The switches' first task. A carried conversation reaches the provider
as `user`, `assistant` and `tool` messages after the pair, the system
half only in the call's system parameter.

- `generateToolStep` puts the user half first in `messages` and the
  system half in `instructions` (`lib/ai/tool-step.ts:182-197`), and
  `ToolStepRequest.messages` is "What follows the pair" (`:48-49`). A
  part's conversation therefore goes as
  `{ prompt: { system, user: openingUser }, messages: tail }`, with no
  change to the request type, the window check or the cache marker.
- The SDK rejects a system message inside `messages` unless a call sets
  `allowSystemInMessages`, and none does
  (`lib/ai/transport/provider-call.ts:7-13`). The tail never holds one:
  a later task's instructions arrive as its user half, a user message,
  and its system half must equal the conversation's or the conversation
  resets (below).
- The seven provider types speak four wires: Chat Completions,
  Anthropic's Messages, OpenAI's Responses and Google's.
  `lib/ai/tool-step.test.ts` captures all four and sends a call with its
  answer on each (`:310-348`, `:369-398`, `:665-690`, `:721-749`), but
  no case sends an assistant's closing text with another user message
  after it, which is what joins two tasks. The task adds that case per
  wire and pins the order sent, and the runner's tests assert that no
  carried message has role `system`.

### The lore cap: the column and the setting (C5)

- **The column.** `closeLoreCreateCap: integer('close_lore_create_cap').notNull().default(3)`
  in `lib/db/app-settings/app-settings.table.ts` (`:12-54`), a constant
  default as the table's other columns have (`:48-53`). One migration,
  generated with `pnpm db:generate` on current `main`, so after
  `0026_m7_reader_font_scale` and after Slice 7b.2's if that has merged
  (C8). A migration test in
  `lib/db/__tests__/`, on `migration-runners.ts`, as
  `migrate-m7-reader-font-scale.test.ts` builds one: it finds its step
  by name, so another slice's migration can renumber it.
- **What a check would cost.** drizzle-kit (0.31.10), run on `main`'s
  schema, generates a plain `ALTER TABLE ... ADD` for the column. A 0 to
  20 check added after it rebuilds the table: a `__new_app_settings`
  with every column, a copy, a drop and a rename, as
  `0025_m6_entities_lead_check.sql` does for `entities`. The column and
  the check in one step generate a copy that selects the new column from
  the old table, which SQLite refuses. So a check is a second migration
  that rebuilds `app_settings`. The recommended answer is no check
  ([Implementation notes](#implementation-notes)): the range is held by
  the config schema and 7c.9's writer.
- **The config key.** `closeLoreCreateCap` in `appSettingsConfigSchema`
  (`app-settings-schema.ts:213-234`):
  `z.number().int().min(0).max(20).default(3)`. Hydration parses every
  row through it (`lib/stores/app-settings/app-settings.ts:114`), and
  so does 7c.9's operation before it writes (C4). The bounds are
  exported from `lib/db` as `CLOSE_LORE_CREATE_CAP_MIN` (0) and
  `CLOSE_LORE_CREATE_CAP_MAX` (20), the names 7c.9's operation and
  control read.
- **The default and the store.** `closeLoreCreateCap: 3` in
  `APP_SETTINGS_DEFAULTS` (`app-settings-defaults.ts:44-59`), and the
  field in the store's `DEFAULT_SNAPSHOT` and `getAppSettings`
  (`app-settings.ts:39-54,67-85`). A top-level key.
- **The constant goes.** `LORE_CREATE_CAP` and its "no setting for it
  yet" comment (`close-agent/lore-tools.ts:26-27`).
- **No writer and no control** (C4). Until 7c.9 lands nothing in the
  app writes the column. The reset restores it with no code of its own,
  since it writes `APP_SETTINGS_DEFAULTS` whole, the language aside
  (`lib/actions/settings/reset.ts:9-17`); drizzle drops a key with no
  column silently, so the reset's test reads the column, not the store.

### The lore cap: the run's snapshot (C5)

- **The read.** `closeAgentPhase` reads
  `ctx.runSettings.appSettings.closeLoreCreateCap` after its no-task
  return (`chapter-close-agent.ts:119-122`) and puts it in the context
  every entry shares (`:142-152`). That is the cap as the close started:
  `driveRun` takes the snapshot at each run's pre-flight, before any
  phase (`lib/pipeline/runtime/orchestrator.ts:621-626`), and every
  phase of the run gets the same one (`lib/pipeline/types.ts:147,160`),
  so a change made during a close reaches the next close. Nothing is
  parked, and no earlier phase reads the cap. The live store is out of
  reach: a lint fence bans `appSettingsStore` under
  `lib/pipeline/definitions/` (`eslint.config.js:386-416`).
- **Carried to every part.** `ToolContext` gains `loreCreateCap: number`
  (`close-agent/tool.ts:35-51`), which `toolContextOf` copies
  (`close-agent/dispatch.ts:52-66`), so a task's start (through
  `TaskPromptContext`) and every write tool (through `WriteContext`)
  read it.
- **Test contexts.** `phaseContextFor` takes the snapshot from the
  stores when a test builds its context, so a test stores its cap first
  or passes `runSettings`. Every `ToolContext` a test builds by hand
  names the field (17 files under `lib/pipeline/definitions/`, which
  `pnpm typecheck` lists).
- **Not elsewhere.** Phase 0's catch-up passes are runs of their own and
  read nothing here. `chapter-close-metadata.ts` gains no line, so the
  metadata phase 7c.7 reuses stays as it is (C8).

### The lore cap: the Lore task (C5, C7)

- **The start** (`close-agent/lore.ts:39-71`). At cap 0 with no lore row
  on the branch, `startLore` returns `null` and the task makes no call.
  Otherwise its limits read the cap: `creates` is the cap and `left` is
  the cap less the landed creates, never below 0 (`:60-64`). The
  comment that the task "starts whenever the part has turns" (`:37-38`)
  follows.
- **The tools at cap 0.** The task's own tools omit `create_lore`, both
  those a step offers and those `byName` dispatches; `read_row` and
  `update_lore` stay. A call to `create_lore` then is the SDK's
  unknown-tool invalid call, as any call outside the offered list is.
- **The check.** `planCreateLore` compares the landed creates with the
  context's cap (`lore-tools.ts:126`), so a close past its creates is
  refused `lore-cap` as today. At cap 0 it stays as a backstop the
  omitted tool doesn't reach.
- **The note** names the context's cap (`NOTE.cap`, `:43`), formatted at
  the refusal.
- **The description** of `create_lore` (`:190`) states the cap without
  a number, deferring to the prompt's `closeLoreLimits.creates` line, so
  the tool stays a module constant: a tool is part of every step's
  cached prefix, and its text then never depends on the setting.
- **The template** (`lib/prompts/bundled/close-lore.ts`). When
  `closeLoreLimits.creates` is 0, its opening line names `update_lore`
  alone (`:9`), and its Creates line (`:19`) says the close creates no
  lore row and to extend or correct one with `update_lore`, where it
  would otherwise read "At most 0 new lore rows". It reads no new
  variable. A cap above 0 renders byte-identical to today, which the
  `never-switched` snapshot pins, and the wording sits in the user half,
  so the system half a part's tasks share doesn't change: a case in
  `lib/prompts/bundled/system-half-stability.test.ts` ("a close's task
  templates share one system half") pins it at `creates: 0`.
- **The variable's description.** `closeLoreLimits` in
  `lib/prompts/templateContextMap.ts:729-735` says `creates` is the
  app's cap and that 0 offers no create. Under C7: if 7c.4 has landed,
  the edit goes in its restructured entry; before, in today's
  `VARIABLES`, and 7c.4 picks it up.

### The two keys and the slot value (C5)

- **The schema.** `modelSettingsSchema`
  (`lib/db/app-settings/model-settings-schema.ts:20-29`) gains
  `closeConversation: z.enum(['split', 'single']).optional()` and
  `closeTools: z.enum(['separate', 'shared']).optional()`, with no
  default. The profile and override schemas spread it
  (`app-settings-schema.ts:198`, `lib/db/stories/story-config-schema.ts:98`),
  so both parse the keys, and the profile patch writer, which reads its
  keys from the schema, takes them with no edit
  (`lib/actions/settings/element-patch.ts:48-52`). The test that pins a
  stored `closeConversation` as stripped
  (`lib/db/stories/story-config-schema.test.ts:460-470`) goes.
- **The slot value.** `FIELD_SLOTS` (`lib/ai/model-settings.ts:6-13`)
  types a field as `'all'` or `'agents'`; both keys take a third value,
  `'lore-mgmt'`. They sit between `structuredOutput` and `customJson`,
  the form's order, which `ownerFieldsOf` returns. The `satisfies` at
  `:13` keeps the table and the schema from drifting.
- **Who holds them.** `slotHolds` (`:26-36`), whose switch is
  exhaustive, gains the third arm: an agent profile and the `lore-mgmt`
  override hold a `'lore-mgmt'` field, and no other owner does.
  `overrideFieldsOf` (`:46-48`) and `ownerFieldsOf` (`:51-54`) both read
  it. `overrideSettingsOf` then copies the keys onto a `lore-mgmt`
  override made from a profile and drops them for any other target, as
  [An override row](../../../../ui/screens/story-settings/story-settings.md#an-override-row)
  has it; Story Settings' copy goes through it already
  (`components/story-settings/models-panel-state.ts:99`).
- **The profile card's dirty fields.** `SETTINGS_FIELD_ORDER`
  (`components/app-settings/profiles-panel-state.ts:38-45`) is keyed by
  every field of `ModelSettings`, so the two keys are a type error until
  it lists them, in the same order. The save bar names a changed field
  through `settings:profiles.dirty.fields`
  (`components/app-settings/profile-draft-section.tsx:31-36`), which
  gains a label for each. A story's override rows carry one label per
  slot and need none.
- **Resolution.** `modelSettingsOf` (`model-settings.ts:39-43`) keeps
  both keys, as it keeps every listed field, so `resolveModel('lore-mgmt', …).params`
  carries them from the profile or the story's override
  (`lib/ai/resolve-model.ts:71,91`). `buildCallSettings` picks fields by
  name (`lib/ai/generate.ts:89-102`), so neither key reaches a provider.

### The close's shape and the tools each task is offered

- **The shape**, resolved once per close in `closeAgentPhase` from the
  parked config (`chapter-close-agent.ts:133`), through a pure
  `closeShapeOf(params)` in a new `close-agent/conversation.ts`.
  `closeConversation` unset reads `split`, `closeTools` unset reads
  `separate`, and `single` makes the tool mode `shared` whatever is
  stored. A config that doesn't resolve reads the defaults, and its
  first step fails as today.
- **A task's own tools** are its `def.tools`, less `create_lore` when the
  cap is 0. They are what `byName` dispatches (`run-task.ts:192`).
- **The part union**, under `shared`: the own tools of every task entry
  in the active slots' `perPart`, in slot order, the first of each name
  kept.
  - Derived from `closeAgentSlots()`, so a test's
    `__setCloseAgentSlots` (`close-agent/slots.ts:79-81`) changes it.
  - Two different tools under one name throw, as `toolStepTools` throws
    on a repeat (`close-agent/tool.ts:192-199`). The production tasks
    share `readRowTool` and `searchWorldTool` as single objects.
  - With the production slots it is canon's 14 in canon's order:
    `read_row`, `create_lore`, `update_lore`, `search_world`,
    `update_character`, `update_faction`, `update_thread`,
    `merge_threads`, `update_place`, `update_item`, `set_keywords`,
    `mark_common_knowledge`, `retire_entity`, `flag_duplicate`.
  - Built once per close. Neither the cap nor the slots change inside a
    run, so the list a step sends never changes inside a close, which a
    carried conversation needs.
- **What a step offers** (`run-task.ts:191`). Under `shared`, a prose
  task (`perPart`) sends the union; Happenings and Awareness (`before`
  and `after`) always send their own tools, so `read_turns`,
  `merge_happenings` and `set_pin` never reach a prose task. Under
  `separate`, every task sends its own tools.
- **Unset**, every request carries exactly the tools it carries today.

### Outside-task calls

- A valid call to a tool the step offered and the task doesn't own
  (`run-task.ts:244-246`) is refused with the active task's own tool
  names, in the task's order (`outsideTask`, `:152-154`): the call's
  tool "is not one of this task's tools; this task's tools are", then
  the names.
- It consumes the step and counts as a tool call: the step's
  `ledger.noteToolCall()` (`:239`) already clears `noToolCalls`. It
  records nothing in the ledger, so it stays out of `close_report.calls`
  and the Review.
- It logs `memory.close_tool_outside_task` at `debug` with `task`, `part`
  and `tool`, attributed to the run's action id as
  `memory.close_tool_call_invalid` is (`:233-238`).
- Under `separate`, a call outside the offered list stays the SDK's
  unknown-tool invalid call and logs `close_tool_call_invalid`, as
  today.

### A part's conversation under `single` (C5)

- **The carrier.** `PartConversation` (`{ system, openingUser, tail }`)
  in `close-agent/conversation.ts`. `closeAgentPhase` holds one per part
  across that part's prose tasks (its loop, `:154-157`) and drops it
  when the part ends. Happenings and Awareness never join one.
  `runCloseTask` takes it as an optional argument; with none, a task
  runs exactly as today.
- **Opening.** The part's first prose task whose start isn't `null`
  opens it with its rendered halves and an empty tail. A task whose
  start is `null` appends nothing.
- **Joining.** A later task appends its user half to the tail as a
  `user` message, then sends
  `{ prompt: { system, user: openingUser }, messages: tail }`. Each
  step's messages go to the tail as they go to `messages` today
  (`:257`).
- **A diverged system half.** A task whose rendered system half differs
  from the conversation's resets it before its first step
  (`system-diverged`), so its own takes effect. The bundled pack renders
  one system half across a part's prose tasks (pinned by
  `close-agent/driver.test.ts`, "renders one system half for Identity
  and Threads in a part"), and `renderTemplate` renders the bundled pack
  alone (`lib/prompts/index.ts:42-50`), so only a stand-in task reaches
  this in a test.
- **A normal finish.** The final step's model message is appended as the
  SDK returned it, through `stepMessages` (`:99-140`), so the next task's
  user message follows an assistant turn. Today it is dropped (`:231`).
  A finish with no text that isn't blank clears the conversation instead
  (`empty-finish`; see [Implementation notes](#implementation-notes) for
  what counts). The SDK returns no model message at all for a reply that
  holds nothing, so there may be none to append.
- **`firstCall`** is `step === 1` on a fresh conversation and false on a
  carried one (`:213`), so a carried overflow comes back as a `window`
  stop (`tool-step.ts:244-251`), the hook the resets below hang on.
- **The read set** starts fresh for every task, seeded from that task's
  own start (`:186-188`), whether or not its conversation carries
  earlier tasks'. `CloseIds` is chapter-wide and never resets.
- **One `close_task_start`** per task: the phase yields it before
  `runCloseTask` (`chapter-close-agent.ts:102-104`), so a reset emits no
  second one.

### Resets under `single`

Canon's [Conversations](../../../../memory/chapter-close.md#conversations)
paragraph on overflow, whole. "Carried" means the conversation holds an
earlier task's turns. An overflow is a prompt that doesn't fit (the
`window` stop) or a reply cut off at the window (a `cut-off` stop whose
`failure.cause` is `window`). A cut of any other cause stops the task,
carried or not.

- **At task start** (step 1, carried). The conversation resets to the
  task's own prompt with an empty tail, `firstCall` turns true, and step
  1 runs again without spending a step. A second overflow of the prompt
  fails the close, as under `split`; a second cut stops the task as
  `cut-off`.
- **Mid-task** (step `s` above 1, carried). The task's `start` runs
  again on current SQLite state.
  - `null`: the task finishes and the conversation clears.
  - Otherwise: the task re-renders with the ledger's `writesSoFar`, its
    read set is discarded and seeded from the fresh start alone, the
    conversation resets to the fresh prompt, and step `s` runs again
    within the task's budget of 64. The overflowed attempt spends no
    step.
  - A later overflow on that fresh conversation stops the task as
    `window`, or as `cut-off` for a cut reply, keeping what landed.
- **After an early stop** (`budget`, a `cut-off` that doesn't reset, or
  `window` on a fresh conversation): the stop is recorded in
  `close_report.stopped` as under `split` (`run-task.ts:195-198`), and
  the conversation clears.
- **At most one reset a task** follows: after either reset the
  conversation is fresh, and a fresh overflow fails or stops.
- **Nothing in the report.** A reset writes nothing to
  `close_report.stopped` and nothing the Review shows.

### The logs

- **`memory.close_conversation_reset`**, `debug`, attributed to the
  run's action id: `{ task, part, trigger }`, with `step` on `mid-task`
  and `stopReason` on `prior-stop`. `task` is the task that starts
  fresh. Canon marks it `info`, a level the logger doesn't have
  (`lib/diagnostics/types.ts:3`;
  [Logger contract](../../../../observability.md#logger-contract): "No
  `info`"). The milestone rules that such an event logs at `debug`
  ([Open questions](../milestone.md#open-questions)), and this PR fixes
  the canon lines.
- `task-start` and `mid-task` log at the reset, `system-diverged`
  before the task's first step.
- `prior-stop` and `empty-finish` log when the part's next prose task
  starts on the cleared conversation, its start not `null`, and name
  that task. Nothing logs when no later prose task starts in the part.
  The clear after a mid-task reset whose start is `null` logs nothing
  more: the `mid-task` line names it.
- **`empty-finish` is a new trigger value**: canon's list has none for
  this clear ([Implementation notes](#implementation-notes)), and this PR
  adds it.
- The overflow behind a reset still logs `provider.context_window` at
  `warn` from the step (`tool-step.ts:246`), and a cut behind one
  `provider.reply_cut_off` with `outcome: 'stopped'`, though the task
  goes on.

### The mock's tool lanes (C8)

Under `shared` the five prose tasks send one tool list, so they share
one lane keyed by its names (`scripts/mock-llm/routing.ts:76-91`), and
a spec can't script one task apart from another.

- **The task.** `scripts/mock-llm/routing.ts` gains `toolTaskOf(body)`:
  the task the request's latest `user` message names in its
  `# Your task: <task>` heading, which all seven close templates open
  with, else `null`. Under `single` that is the active task's user half.
- **The harness** (`e2e/harness/mock-llm.ts`). `setToolSteps` takes an
  optional `task`, and a call takes the queue set for its list and its
  task before the list's own. `MockRequest` gains `task`; `agent` stays
  the lane key. `close()`'s unspent report names a task's queue by list
  and task. The comment at `:42-43` says so. A spec that sets no task,
  and every existing spec, runs unchanged.
- **The dev mock** (`scripts/mock-llm/completions.ts`). Its lanes
  stay keyed by tool list, and the log entry it builds (`:168-183`) and
  pushes (`:188`) records the request's task, a new field of `LogEntry`
  (`scripts/mock-llm/log.ts:35-54`), so a shared lane's log reads per
  task. The lane comment at
  `completions.ts:140` ("each task's tool list opens its
  own") is false under `shared` and says so.

### Seed helpers and E2E

- `e2e/harness/seed.ts` gains `setProfileCloseShape`, which sets a
  profile's two keys through `updateProfile` (`:292-316`), as
  `setProfileReasoning` does (`:329-337`), and
  `setCloseLoreCreateCap(dbPath, cap)`, which throws when it changed no
  row, as `setStoredUiLanguage` does (`:232-245`). The fixture assigns
  `lore-mgmt` to `prof_classifier` (`lib/db/devtools/seed-dataset.ts`),
  which the spec sets.
- `e2e/tests/chapter-close-shape.spec.ts`, two cases on the seeded hero
  story, built on the auto-close spec's setup
  (`e2e/tests/chapter-close-auto.spec.ts`, `seedCloseTaskStarts`):
  a one-part close under `single`, and a close at cap 0. What each
  asserts is under [Acceptance criteria](#acceptance-criteria).
- **Under `single`, each task's queue ends with a step of text.** The
  auto-close spec lets an empty queue end a task, and the harness
  answers that with an empty step (`e2e/harness/mock-llm.ts:440-441`):
  an empty finish, which would clear the conversation at every task.

### Canon and comments this PR edits

- `docs/observability.md` →
  [Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory):
  `close_conversation_reset`'s trigger list gains `'empty-finish'`, and
  its level goes from `info` to `debug` (`:363-367`).
- `docs/memory/chapter-close.md` →
  [Conversations](../../../../memory/chapter-close.md#conversations):
  the empty-finish clear logs `empty-finish`, what counts as an empty
  finish, and the reset log's level, `debug` for `info` (`:183-184`).
  → [3a](../../../../memory/chapter-close.md#3a--lore-creation), which
  has a cap of 0 omit `create_lore` from the Lore task's list, two lines
  more: `planCreateLore`'s refusal is then a backstop a cap-0 close
  never reaches (with the lore cap's half), and under `shared` the union
  omits the tool too (with the switches' half, under the fallback
  split).
- `docs/memory/chapter-close.md` →
  [Conversations](../../../../memory/chapter-close.md#conversations) and
  [When a task stops](../../../../memory/chapter-close.md#when-a-task-stops),
  and `docs/generation-pipeline.md` →
  [Cut-off replies](../../../../generation-pipeline.md#cut-off-replies): a
  reply cut off at the window on a carried conversation resets it, as an
  overflow does.
- `docs/ui/patterns/model-settings.md` →
  [Fields](../../../../ui/patterns/model-settings.md#fields), Chapter
  close: what the Tools segment shows under `single` and that picking
  `single` leaves the stored Tools value
  ([Implementation notes](#implementation-notes)). This settles the
  disagreement with `chapter-close.md`, which needs no edit for it. Its
  Unset paragraph, which gives structured output alone no unset, gains the
  two segments. `docs/ui/screens/app-settings/app-settings.html` follows it:
  the segment shows `shared` while Conversation is `single` and its
  stored value again under `split`, where the wireframe disables it and
  leaves the stored value lit.
- `docs/data-model.md` →
  [App settings storage](../../../../data-model.md#app-settings-storage):
  the cap's range is held by the config schema and its writer, since the
  column has no check ([Implementation notes](#implementation-notes)).
- `docs/testing.md` → [Mock LLM](../../../../testing.md#mock-llm), Tool
  lanes: a task's queue on a shared list, and `MockRequest.task`.
- Code comments: `lore-tools.ts:26` goes with the constant;
  `lore.ts:37-38` follows the cap-0 skip; `run-task.ts:152` and the
  docblock at `:167-170` say a task may share its part's conversation;
  `scripts/mock-llm/completions.ts:140` and `e2e/harness/mock-llm.ts:42-43`
  say a shared list serves several tasks; `lib/ai/tool-step.ts:48`, `:51`
  and `:247` say that a carried task's first call isn't its
  conversation's first.

### The form's two segments

In `ModelSettingsForm` (`components/compounds/model-settings-form.tsx:343-532`),
which a profile card and an override row both render.

- **Where it shows.** For an owner whose `ownerFieldsOf` holds the two
  keys (`:357`), between structured output and custom JSON, a
  `Chapter close` label over two segment selectors: Conversation
  (`split` / `single`) and Tools (`separate` / `shared`). That is an
  agent profile and a `lore-mgmt` override
  ([Which fields an owner shows](../../../../ui/patterns/model-settings.md#which-fields-an-owner-shows)).
  Each is a `Select` in segment mode in a `FormRow`, as structured
  output's control is (`:230-268`).
- **The agent profile's note.** On an agent profile, a line under the
  label says the segments do nothing for any other agent. The
  `lore-mgmt` override shows no such line.
- **Values.** Unset shows `split` and `separate`. Picking a segment
  writes its value; there is no unset, as structured output's control
  has none. `single` carries canon's hint that it needs a large window.
- **Tools under `single`.** Disabled, showing `shared`, with a line that
  one conversation always shares its tools. Picking `single` writes
  `closeConversation` alone; the stored `closeTools` stays and shows
  again when Conversation goes back to `split` (the recommended answer
  in [Implementation notes](#implementation-notes)).
- **Disabled** with the form and its reason, as every field is.
- **The draft.** The two keys ride in the draft's `settings` through
  `setSetting` (`:366-367`), as any field does. `draftOf`, `parseDraft`
  and `settingsPatch` (`components/compounds/model-settings-draft.ts`)
  carry every field `FIELD_SLOTS` lists, so they need no edit, and a
  close key stored on an owner that doesn't show it passes through
  untouched.
- **Locale keys** in the form's block, `modelSettings` in
  `locales/en/common.json`.
- **The override rows** (`components/story-settings/models-panel.tsx`)
  show the segments on the `lore-mgmt` override with no edit of their
  own, through the owner table.

## Scope: out

- The cap's write operation, the `App-wide limits` row and the Memory
  tab's mirror: [Slice 7c.9](./09-story-defaults.md)
  ([C4](../milestone.md#c4--what-story-defaults-writes)).
- `Regenerate summary`, the metadata call's parameterisation and the
  part cut's reuse: [Slice 7c.7](./07-regenerate-summary.md).
- The variable registry's restructure, the pack validators and the close
  task render parity test: [Slice 7c.4](./04-bundled-pack-guard.md).
- A cap per story: canon makes it app-only
  ([App settings storage](../../../../data-model.md#app-settings-storage)).
- Resets before an overflow, on a token threshold: canon resets only on
  one.
- Cache breakpoints past the system half on Anthropic under `single`:
  the cache marker stays on the system prefix
  (`lib/ai/tool-step.ts:175-178`).
- Measuring the switches and the prompts on real models:
  [followups → Tuning and play testing](../../../../followups.md#tuning-and-play-testing)
  ("Tune the close's agent"). `pnpm probe:close` numbers a step by the
  replies its request sends back (`scripts/close-probe.ts:301-314`),
  which counts earlier tasks' replies under `single`; its profiles set
  neither switch, so it reads right until that measuring sets one.

## Acceptance criteria

**The migration and the setting.**

1. `lib/db/migrations` gains one migration, a plain `ALTER TABLE`
   adding `close_lore_create_cap` to `app_settings` as an integer,
   `DEFAULT 3 NOT NULL`, journaled in `migrations.js`; `pnpm db:check`
   and `pnpm db:check:format` pass. It was generated on current `main`:
   its journal entry follows `0026_m7_reader_font_scale`, and Slice
   7b.2's if that merged first. (The column has no check, so no second
   migration rebuilds the table.)
2. `lib/db/__tests__/migrate-m7c-lore-cap.test.ts`, under both runners
   of `migration-runners.ts`: a singleton inserted at the previous tag
   reads `close_lore_create_cap` 3 after the migration, a row inserted
   after it with no value for the column reads 3, and an insert writing
   `NULL` to it fails.
3. `lib/db/app-settings/app-settings-schema.test.ts`: the config key
   parses 0 and 20, refuses -1, 21 and 2.5, and reads an absent key as
   the default, 3. In `lib/db/app-settings/app-settings-defaults.test.ts`
   the defaults hold 3, written as a literal.
4. `lib/stores/app-settings/app-settings.test.ts`: a row with the cap at
   7 hydrates to `getAppSettings().closeLoreCreateCap` 7; an absent row
   gives 3; a row holding 25 is `config-corrupt`.
5. `lib/actions/settings/reset.test.ts`: with the column set to 0 by
   SQL, `resetAppSettings` leaves it 3, read back by SQL, and the store
   at 3. A defaults object without the key turns it red (mutation
   check), since the reset writes through `.set()`.
6. `grep -rn "LORE_CREATE_CAP\b" lib scripts e2e` prints nothing.

**The read.**

7. `close-agent/driver.test.ts`: every entry's context holds the cap of
   the phase context's snapshot, 3 by default and 7 when the store held
   7 as the context was built.
8. `lib/pipeline/definitions/chapter-close.test.ts`, a manual close
   (`runClose`) over the Lore task alone, cut into two parts: with the
   cap at 2, the mocked metadata reply sets the store to 9. The Lore
   task reads `creates` 2 in both parts and two creates land. The agent
   phase reading the live store turns it red (mutation check: it sees
   9), and the lint fence refuses that import.
9. This slice's diff has no line of
   `lib/pipeline/definitions/chapter-close-boundary.ts` or
   `close-intermediates.ts` (review check).
10. `git diff main -- lib/pipeline/definitions/chapter-close-metadata.ts`
    prints nothing.

**The Lore task at its cap.**

11. `close-agent/lore.test.ts`, through the agent loop:
    - cap 0 and no lore row: no step is sent for Lore;
    - cap 0 and one row: the task runs, each of its requests offers
      exactly `read_row` and `update_lore`, and an `update_lore` after
      a `read_row` lands;
    - cap 5 over two parts: `creates` reads 5 in both, `left` counts the
      creates part 1 landed, five creates land and a sixth is refused
      `lore-cap` with a note naming 5.
12. `close-agent/lore-tools.test.ts`: `planCreateLore` at cap 0 refuses
    `lore-cap`; the note names the context's cap; the only number in
    `createLoreTool`'s description is the body limit, 1200 (asserted
    over every run of digits in it).
13. The template: rendered with `creates: 0`, the Lore task's user half
    names `update_lore` and not `create_lore`, holds no `At most 0`, and
    says the close creates no lore row (`close-agent/lore.test.ts`).
    `git diff --exit-code lib/prompts/bundled/__snapshots__/never-switched.test.ts.snap`
    passes after `pnpm vitest run --project unit lib/prompts`. In
    `lib/prompts/bundled/system-half-stability.test.ts`, the Lore task
    rendered at `creates: 0` and at `creates: 3` gives one system half,
    Identity's for the same turns.

**The keys and the slot value.**

14. `lib/ai/model-settings.test.ts`, with literal lists:
    `overrideFieldsOf('lore-mgmt')`, and `ownerFieldsOf` for that
    override and for an agent profile, hold both keys between
    `structuredOutput` and `customJson`; the `classifier`,
    `translation`, `suggestion` and `retrieval` overrides hold every
    field but them; the narrative profile and override hold neither them
    nor `structuredOutput`. `overrideSettingsOf('lore-mgmt', s)` keeps
    both keys and `overrideSettingsOf('classifier', s)` drops them;
    `modelSettingsOf` keeps both from a profile. Giving the keys to
    every agent override turns it red (mutation check).
15. `lib/db/app-settings/app-settings-schema.test.ts` and
    `lib/db/stories/story-config-schema.test.ts`: a profile and a
    `lore-mgmt` override parse and keep `closeConversation: 'single'`
    and `closeTools: 'shared'`, and refuse `closeConversation: 'both'`.
    `components/app-settings/profiles-panel-state.test.ts`: an agent
    card's changed close keys are listed between `structuredOutput` and
    `customJson`, and `profileDraftToPatch` sets both.

**The shape, the union and outside-task calls.**

16. `close-agent/conversation.test.ts`: `closeShapeOf({})` reads `split`
    and `separate`; `single` with `closeTools: 'separate'` stored reads
    `single` and `shared`; `closeTools: 'shared'` alone reads `split`
    and `shared`. The production union is the 14 names in
    canon's order, written as a literal; at cap 0 it is the 13 without
    `create_lore`; two different tools under one name throw; a stand-in
    slot set changes it.
17. `close-agent/conversation.test.ts`, under `split` and `shared`: each
    prose task's first request holds no message of another task and
    offers the union; Happenings offers its 3 tools and Awareness its 2.
    Unset, every request offers the task's own tools, and the existing
    `driver.test.ts` cases pass with only the context field added.
18. Same file, under `shared`: Identity's call to `update_thread` is
    answered `rejected` with a reason naming
    `search_world, read_row, update_character, update_faction`; the
    ledger records no such call; `noToolCalls` is false; the step counts
    against the budget; `memory.close_tool_outside_task` is logged once
    at `debug` with `{ task: 'identity', part: 1, tool: 'update_thread' }`.
    The call is scripted as a valid one, since a call to a tool the step
    didn't offer comes back in `invalidCalls` and never reaches this
    path (`run-task.ts:232-246`): such an invalid call logs only
    `close_tool_call_invalid`. A refusal naming every offered tool
    instead of the task's own turns it red (mutation check).

**One conversation per part.**

19. `close-agent/conversation.test.ts`, under `single` over two parts:
    - every prose request after a part's first sends that part's opening
      user half as the prompt's user half and its conversation as
      `messages`, with the 14 tools;
    - Identity's first request's `messages` end with Lore's final model
      message, then Identity's user half;
    - no request's `messages` holds a message of role `system`;
    - part 2 opens a new conversation; Happenings and Awareness each
      send a fresh one;
    - dropping the final model message turns this red (mutation check).
20. Same file: a task whose start is `null` appends nothing, and the next
    task's user half follows the last finished task's model message; a
    write in Upkeep to a row only Identity read is refused unread.
21. Same file, task start: the carried step 1 is sent with
    `firstCall: false`; when it overflows, one `task-start` reset logs,
    step 1 is sent again with the task's own prompt, an empty tail and
    `firstCall: true`, and the task keeps 64 steps; a second overflow
    fails the close. A reply cut off at the window resets the same way,
    and a second cut stops the task as `cut-off`. The test asserts each
    request's `firstCall`, so passing `step === 1` whatever the history
    turns it red even on a mock that answers in a fixed order (mutation
    check).
22. Same file, mid-task: an overflow at step 3 logs `mid-task` with
    `step: 3`, re-runs the start, and sends a request whose Writes so far
    lists steps 1 and 2's landed writes; a row read with `read_row`
    before the reset is unread after it unless the fresh start seeds it
    (keeping the read set turns this red, mutation check); the task
    stops at its budget after 64 executed steps, the overflowed attempt
    not counted. A fresh start of `null` finishes the task with no
    further log. A second overflow stops the task as `window`, recorded
    in the report's `stopped`. A reply cut off at the window at step 3
    resets as the overflow does.
23. Same file, early stops: after a `budget`, `cut-off` or fresh `window`
    stop, the part's next prose task starts on a fresh conversation and
    logs `prior-stop` with that `stopReason`, naming itself; a stop in
    the part's last prose task logs nothing. A carried reply cut by its
    max output, and a fresh one cut by the window, are such `cut-off`
    stops (mutation checks: every cut resets; a fresh cut resets).
    Logging at the stop instead of at the next task's start turns it red
    (mutation check).
24. Same file: a finish whose model message holds only blank text, or
    reasoning alone, or that has no model message, clears the
    conversation, and the next task logs `empty-finish`. A stand-in task
    with another system half logs `system-diverged` before its first
    step, which sends its own system half and no earlier message.
25. Same file: after a close with one reset of each kind, the report's
    `stopped` holds only the stops, and each task yielded one
    `close_task_start`.
26. `lib/ai/tool-step.test.ts`: a request whose `messages` carry an
    assistant tool call, its tool result, an assistant text and a user
    message goes out in that order after the pair on each of the four
    wires (openai-compatible, Anthropic, OpenAI, Google), the system
    half only where today's cases put it. The file's other cases pass
    unedited, and `lib/ai/tool-step.ts` changes in comments alone.

**The mock.**

27. `scripts/mock-llm/routing.test.ts`: `toolTaskOf` reads the latest
    user message's heading for a one-task request and for a carried
    conversation, and returns `null` with no heading.
    `scripts/mock-llm/harness-tool-steps.test.ts`: a queue set for a list
    and a task answers only that task's calls; the list's own queue
    answers the rest; `close()` names an unspent task queue; the existing
    cases pass unedited. `scripts/mock-llm/server.test.ts`: a dev mock
    log entry for a close request holds its task.

**E2E.**

28. `e2e/tests/chapter-close-shape.spec.ts`, `single`: with
    `prof_classifier` set to `single` and `closeTools` unset, and each
    task scripted on its own queue, a step of text last, one auto close
    lands every task's scripted write (Tier 1: the rows in the
    database).
    - On the mock's requests, every Lore, Identity, Threads, Upkeep and
      Lifecycle request offers the 14 tools; Happenings offers its 3 and
      Awareness its 2.
    - Identity's first request carries Lore's final message, then a
      user message opening `# Your task: identity`.
    - Identity's scripted call to `flag_duplicate` writes nothing:
      `close_report` holds no Identity call to it, and the next
      Identity request's tool result names Identity's four tools.
29. Same file, cap 0: with the cap set to 0 and a lore row on the
    branch, the Lore task's requests offer only `read_row` and
    `update_lore`, the scripted `update_lore` lands, the branch's lore
    row count is unchanged, and `close_report` holds no `create_lore`
    call.
30. `pnpm test:e2e -- chapter-close` passes after `pnpm build:web`, with
    `chapter-close-auto.spec.ts` unedited.

**The form.**

31. `components/compounds/model-settings-form.stories.tsx`, plays at
    desktop width and `phone390`:
    - an agent profile shows the `Chapter close` label, both segments
      and the note; the `lore-mgmt` override shows them without the
      note; a narrative profile, a narrative override and a
      `classifier` override show neither;
    - unset shows `split` and `separate`, and picking `shared` writes
      `closeTools: 'shared'`;
    - with `closeTools: 'separate'` stored, picking `single` disables
      Tools showing `shared` and hands `onChange` a draft with
      `closeConversation: 'single'` and `closeTools` still `separate`;
      picking `split` again shows `separate`;
    - in `components/story-settings/models-panel.stories.tsx`, the
      `lore-mgmt` row shows the segments and the `classifier` row none.
32. `components/compounds/model-settings-draft.test.ts`: a `classifier`
    override's stored `closeConversation`, and an agent profile's, each
    with another field edited, survive `parseDraft` and are absent from
    both of `settingsPatch`'s lists; a picked `single` is in its set
    list.

**Second to land.** Each holds on the slice that lands second.

33. **Slice 7c.7** (`chapter-close-metadata.ts`). This slice's diff holds
    no line of it (criterion 10). If 7c.7 has landed, `cutRerunParts`
    still calls `setCloseModelConfig` and `setCloseParts` after 7c.7's
    `cutChapterRangeParts(ctx, range, config, site)`, and
    `closeMetadataPhase` keeps its own `setCloseModelConfig` (`:138`
    today). The agent phase then runs on the config the close parks
    (`requireCloseModelConfig`) and the switches resolve from it: a
    re-run close under `single` in `chapter-close.test.ts` sends its
    prose tasks one conversation. The regen run reads no lore cap and
    parks no close intermediate.
34. **Slice 7c.4** (C7). If 7c.4 has landed, the lore template's cap-0
    branch reads only `closeLoreLimits`, which `TEMPLATE_VARIABLES`
    declares; `close-agent/render-parity.test.ts` passes on the keys
    `startLore` supplies, at `creates: 0` too; `bundled-pack.test.ts`
    stays at zero issues; and `system-half-stability.test.ts` keeps
    7c.4's re-sourced probe beside this slice's case (criterion 13). A
    variable or include a close template gains here goes in
    `TEMPLATE_VARIABLES` in this PR; before 7c.4 lands, a new close-only
    variable joins `CLOSE_ONLY_CHAPTER_VARIABLES`. This slice adds none.

    **Slices 7c.1 and 7c.2** (`lib/db/index.ts`). If either has landed,
    the barrel keeps its exports beside the cap's two bounds.

    **Slice 7c.7.** If it has landed, `chapter-close.test.ts` keeps its
    pinned array beside this slice's cases.

**Mutation checks**, each recorded in the PR (copy aside, mutate, run,
restore with `cp`; never `git stash`):

35. Besides those named above: the union keeping `create_lore` at cap 0
    (16); `startLore` skipping at cap 0 with a lore row on the branch
    (11); the harness serving a task's queue to another task (27); the
    outside-task refusal naming every offered tool (18).

**Docs and gates.**

36. The canon and comment edits under Scope: in are in the PR (review
    check).
37. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs`, `pnpm test:run` and `pnpm test:e2e` pass.

## Tests

- **Unit (vitest, `--project unit`).** The schema, defaults, store and
  migration on the migrated test database; the slot table and override
  fields; the shape, the union and the runner's paths in a new
  `close-agent/conversation.test.ts`, driven as
  `driver.test.ts` drives `runCloseTask` (a mocked `generateToolStep`,
  `stepWith` from `close-agent/__tests__/agent-loop.ts`); the Lore task
  and tools at their cap; the mid-close change in
  `chapter-close.test.ts`, which mocks `@/lib/ai`'s calls and runs the
  real pipeline; the carried tail through the captured fetch in
  `tool-step.test.ts`; the profile card's dirty fields and the form's
  draft. Each expectation is a literal, never read from the constant
  under test, and each new assertion is mutation-checked: green alone
  doesn't show a test can fail.
- **Mock (vitest).** `routing.test.ts`, `harness-tool-steps.test.ts` and
  `server.test.ts` under `scripts/mock-llm/`.
- **E2E (Playwright, desktop).** `e2e/tests/chapter-close-shape.spec.ts`,
  two cases, asserting in the database and on the mock's received
  requests.
- **Stories (`storybook` project).** The form's plays at desktop and
  phone width, and the override rows'.
- **Manual.** None for the engine. For the form, a desktop smoke of an
  agent profile's segments through the `electron-app` MCP: pick, save,
  reopen.

## Open questions

None open. Planning settled each question this doc carried
(2026-12-31), every one as recommended; the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

Two stacked pull requests, cut where the fallback split cuts: the lore
cap, then the switches.

### Developer decisions

- **A reply cut off at the window resets a carried conversation (D1).**
  The brief and canon reset on a prompt that doesn't fit and stopped the
  task on any cut reply. On a server that takes the prompt and then runs
  into the window, as llama.cpp does, a task would then stop early only
  because it carried earlier tasks. In the close captures read at
  planning a step added about 1,176 tokens of reply and 330 of the rest
  on average, so the window's edge mostly falls inside a reply. A cut of
  any other cause still stops the task, and with no known window the
  cause reads `unknown`, so it stops there too.
- **The questions this doc left open** went as recommended: no check on
  the column; at a cap of 0 the shared list drops `create_lore`; Tools is
  disabled and shows `shared` under `single`, its stored value kept; the
  clear after an empty finish logs `empty-finish`, and reasoning alone is
  an empty finish; a close key stored on another agent's override stays;
  the heading over the writes so far doesn't change.

### Where a later slice extends this

- **A task's own tools** come from `ownToolsOf`
  (`close-agent/lore-tools.ts`), and what a step offers beside them from
  `partToolUnion` (`close-agent/conversation.ts`). A tool a setting takes
  away goes in the first, and the second follows.
- **What a part's tasks share** is a `PartCarrier`: a task joins it, then
  finishes or clears it, and nothing else reads its state. A new way for
  a conversation to end is a new `ClearCause` or `ConversationReset`,
  which the log takes as it is.
- **The cap's control (7c.9)** reads `CLOSE_LORE_CREATE_CAP_MIN` and
  `CLOSE_LORE_CREATE_CAP_MAX` from `lib/db`. The column has no check, so
  its writer parses before it writes.
- **A task's own queue in the E2E mock** is set with
  `setToolSteps(tools, steps, { task })`. End a prose task's queue with a
  step of text under `single`: a spent queue answers with an empty reply,
  which clears the conversation.

### Not covered

- **No real model ran a close under `single` here.** The tests script the
  model; measuring the switches is
  [Tune the close's agent](../../../../followups.md#tuning-and-play-testing).
- **The Review still blames the model when no task of a close sent a
  step.** At a cap of 0 with no lore row and nothing else to start from,
  it says the model may not support tool calling. Left as it is,
  provisionally (coordinator, 2027-01-01), since nothing can set 0 before
  [Slice 7c.9](./09-story-defaults.md#open-questions), which settles it
  before its control ships.
