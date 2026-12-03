# Slice 7c.5 — A close's conversations, shared tools and the lore cap

## Metadata

- **Milestone:** [Milestone 7c: Story Settings, Story Defaults and the memory engine](../milestone.md)
- **Depends on:** none to start. The engine starts on day one
  ([Dependency graph](../milestone.md#dependency-graph)). One task, the
  two switches in the model settings form
  ([below](#the-form-task-after-slice-711)), waits for Milestone 7's
  [Slice 7.11](../../07-providers-app-settings-onboarding/slices/11-profiles-model-settings-form.md)
  and may land as a PR of its own after the engine.
- **Blocks:** [Slice 7c.9](./09-story-defaults.md), through the lore
  cap alone: the column, the config key and its bounds. 7c.9 waits for
  the lore cap's PR (the first of the stacked PRs below, or the one
  engine PR if the slice isn't split), never for the switches or the
  form task.
- **Contracts:** provides
  [C5](../milestone.md#c5--a-closes-switches-and-the-lore-cap) whole.
  Follows [C7](../milestone.md#c7--prompts-after-the-guard-lands) (the
  lore template's edit), [C8](../milestone.md#c8--shared-files) and
  [C9](../milestone.md#c9--canon). The form task consumes 7.11's
  `ModelSettingsForm`, its draft helpers and `ownerFieldsOf`.
- **Gated by C9:** no. None of R1 to R6 touches this slice, and C9 lists
  its engine as startable. The canon its own open questions settle is
  edited in its own PR (below).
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
  - Milestone 7's 7.1, 7.6 and 7.15: `lib/ai/tool-step.test.ts`. This
    slice expects no edit to `lib/ai/tool-step.ts` itself: a part's
    conversation rides in the request's `messages` (`:181`) and a reset
    hangs on the window stop `failedOutcome` already returns
    (`:243-246`).
  - 7.6 and 7.11: `lib/ai/model-settings.ts`, the model settings schema
    and `lib/ai/model-settings.test.ts`. 7.6 also: the schema tests
    `lib/db/app-settings/app-settings-schema.test.ts` and
    `lib/db/stories/story-config-schema.test.ts`, where both add cases;
    and `scripts/mock-llm/routing.ts` and `routing.test.ts`, where it
    changes force-on routing and this slice adds `toolTaskOf`.
  - 7.14, for the form task: `components/compounds/model-settings-form.tsx`
    and its stories.
  - 7.15: the cap's read (the run's settings snapshot), and the test
    helpers `closePhaseContext`
    (`lib/pipeline/definitions/close-agent/__tests__/agent-loop.ts`) and
    the close awareness fixture, which 7.15 moves onto
    `phaseContextFor` and this slice makes park the cap.
  - Milestone 7b's 7b.1: `lib/pipeline/definitions/chapter-close-boundary.ts`,
    where 7b.1 records summaries in `parkRange` and `parkRerunRange` and
    this slice reads the cap at the top of `closeBoundaryPhase`.
  - 7.3, 7.9 and 7.10: the app settings schema, defaults and store, and
    the reset.
  - The migration, with 7.9's, any 7.5 adds and any 7b.5 adds: no edge.
    Whichever of them merges second is regenerated on top of the first
    (C8's migration rule), so this slice waits for none of them.
  - 7.2 and 7.3: `e2e/harness/mock-llm.ts`,
    `scripts/mock-llm/completions.ts` and `e2e/harness/seed.ts`.
- **Size:** about 23 tasks.
  - The lore cap, 7: the migration fact and the migration with its
    test 1; the schema key, defaults, store and the reset's test 1; the
    read at the boundary phase and its parking, with the mid-close
    change test 1; the cap through the tool context and the hand-built
    test contexts 1; `startLore`, the cap-0 filter on a task's own tools
    where its tool list is sent (`close-agent/run-task.ts:191-192`),
    `planCreateLore`, the note and the description 1; the template's
    wording at 0 and its variable's description 1; the E2E close at 0
    and its seed helper 1.
  - The switches, 14: the carrier fact on the AI SDK 1; the two keys
    and the slot value 1; the close's shape and the part union 1; what
    a step offers and the outside-task refusal 1; the part conversation
    (open, join, append the final message) 1; the empty finish and a
    diverged system half 1; the task-start reset 1; the mid-task reset
    2; the prior-stop clear and the log timing 1; the mock's task
    queues 1; the dev mock and testing.md 1; the E2E close under
    `single` 1; canon, mutation checks and gates 1.
  - The form task, 2: the controls 1; their stories and draft tests 1.
  - **Why one slice past twenty.** The two halves meet where a task's
    tool list is sent (`close-agent/run-task.ts:191-192`, C8): the cap
    filters a task's own tools, and the switches decide whether a step
    sends those or the part union built from them. Split into two
    slices, each would rebuild that one seam against the other's
    contract; as one slice, the seam is written once. 7c.9 still needs
    only the lore cap, which the fallback below lands first.
  - **Fallback split**, if planning lands past 24 or review wants it
    smaller: three stacked PRs.
    1. **The lore cap** (the 7 tasks above), on `main`. It holds the
       only migration, the cap-0 filter on a task's own tools, and the
       3a canon line on the Lore task's own list; 7c.9 waits for this PR
       alone.
    2. **The switches** (the 14), on the first. The part union is built
       from the tools the first PR's filter leaves, where a task's tool
       list is sent, and the 3a canon line on the `shared` union lands
       here.
    3. **The form task**, after Slice 7.11, on whichever is merged, with
       its own review ([below](#the-form-task-after-slice-711)).

## Goal

A close shapes its conversations and its tools by the profile it runs
on, and creates no more lore than the app allows. This slice delivers
the two model settings keys and their `'lore-mgmt'` slot value; the
driver's per-part tool union, its outside-task refusal, a part's
conversation and its four resets with their logs; the
`close_lore_create_cap` column with its config key, defaults and store
fields; the cap's one read at a close's start and what the Lore task,
its tools and its template do with it; per-task queues on a shared tool
list in the mock; and, after Slice 7.11, the two switches in the model
settings form. It builds no writer and no control for the cap, which
are 7c.9's (C4).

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
  [C8](../milestone.md#c8--shared-files) (the `tool-step.ts`, model
  settings, app settings, run-time reads, chapter-close metadata, close
  task files and E2E harness bullets, and the migration rule)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "A close honours its profile" and "The lore cap is a setting"; and
  [Open questions](../milestone.md#open-questions): the 7c.5 fact, and
  the canon that disagrees with itself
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
- Milestone 7, on paper:
  [7.1 → The migration](../../07-providers-app-settings-onboarding/slices/01-sdk-v7-abort-contract.md#the-migration)
  (the SDK's system-message rule and the `instructions` rename);
  [7.11 → Scope: in](../../07-providers-app-settings-onboarding/slices/11-profiles-model-settings-form.md#scope-in)
  (the owner table, the form and its draft);
  [7.14 → What this slice adds to 7.11's form](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md#what-this-slice-adds-to-711s-form);
  [7.15 → The phases read the snapshot](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md#the-phases-read-the-snapshot-c4)
  and its
  [C4](../../07-providers-app-settings-onboarding/milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
- Milestone 7b, on paper:
  [7b.1 → Run summaries](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md#run-summaries-c1)
  (its edits in `chapter-close-boundary.ts`)
- Rationale only, never authority:
  [the close conversation exploration → Decisions](../../../../explorations/2026-11-28-close-conversation-tools.md#decisions)
  and
  [the small settings rulings → 4](../../../../explorations/2026-12-01-m7-small-settings-and-ux-rulings.md#4-chapter-close-lore-cap-of-3-key-persistence-and-placement)

## Scope: in

### First tasks: two facts (C5)

**The migration.** The milestone's open fact: does a 0 to 20 check on
the new column force a table rebuild under drizzle-kit here, and if so,
is the range held by the schema and the writer alone.

- What the repository shows: drizzle-kit (`^0.31.10`) rebuilds a table
  for a new CHECK. `lib/db/migrations/0016_entity_collision_pair_check.sql`
  and `0025_m6_entities_lead_check.sql` each create `__new_entities`,
  copy every row, drop the old table and rename. M6.8 generated a
  column and the check naming it as two migrations (`0023`, a plain
  `ALTER TABLE ... ADD`, then `0025`).
- The task generates the check on a scratch branch, reads the SQL, and
  records the answer in Implementation notes. The recommended answer is
  in [Open questions](#open-questions): no check, the range held by the
  config schema and 7c.9's writer.

**The carrier under the AI SDK.** A carried conversation reaches the
provider as `user`, `assistant` and `tool` messages after the pair, the
system half only in the call's system parameter.

- `generateToolStep` puts the user half first in `messages` and the
  system half in `instructions` (`lib/ai/tool-step.ts:179-190`), and
  `ToolStepRequest.messages` is "what follows the pair" (`:48-49`). A
  part's conversation therefore goes as
  `{ prompt: { system, user: openingUser }, messages: tail }`, with no
  change to the request type, the window check or the cache marker.
- Slice 7.1 moves to an SDK that rejects a system message inside
  `messages`, renames `system` (`:188`), and keeps
  `allowSystemInMessages` off. The tail never holds one: a later task's
  instructions arrive as its user half, a user message, and its system
  half must equal the conversation's or the conversation resets
  (below).
- The task adds a case to `lib/ai/tool-step.test.ts` that sends a
  carried tail on both captured-fetch providers and pins the wire order,
  and the runner's tests assert that no carried message has role
  `system`. Both pass on today's SDK and must pass on 7.1's.

### The lore cap: the column and the setting (C5)

- **The column.** `closeLoreCreateCap: integer('close_lore_create_cap').notNull().default(3)`
  in `lib/db/app-settings/app-settings.table.ts` (`:12-54`), a constant
  default as the table's other columns have (`:48-53`). One migration,
  generated with `pnpm db:generate` on current `main`. Of this one,
  Slice 7.9's, and any 7.5 or 7b.5 adds, whichever merges second is
  regenerated on top of the first (C8), so none waits for another. A
  migration test in `lib/db/__tests__/`, as
  `migrate-m4-model-overrides.test.ts` builds one.
- **The config key.** `closeLoreCreateCap` in `appSettingsConfigSchema`
  (`app-settings-schema.ts:98-119`):
  `z.number().int().min(0).max(20).default(3)`. Hydration parses every
  row through it (`lib/stores/app-settings/app-settings.ts:105`), and
  so does 7c.9's operation before it writes (C4). The bounds are
  exported from `lib/db` as `CLOSE_LORE_CREATE_CAP_MIN` (0) and
  `CLOSE_LORE_CREATE_CAP_MAX` (20), the names 7c.9's operation and
  control read.
- **The default and the store.** `closeLoreCreateCap: 3` in
  `APP_SETTINGS_DEFAULTS` (`app-settings-defaults.ts:12-36`), and the
  field in the store's `DEFAULT_SNAPSHOT` and `getAppSettings`
  (`app-settings.ts:37-52,64-82`). A top-level key, in no block another
  slice owns (C8).
- **The constant goes.** `LORE_CREATE_CAP` and its "no setting for it
  yet" comment (`close-agent/lore-tools.ts:26-27`).
- **No writer and no control** (C4). Until 7c.9 lands nothing in the
  app writes the column. The reset restores it with no code of its own,
  since it writes `APP_SETTINGS_DEFAULTS` whole
  (`lib/actions/settings/reset.ts:8-14`); drizzle drops a key with no
  column silently, so the reset's test reads the column, not the store.

### The lore cap: one read per close (C5)

- **Where.** At the top of `closeBoundaryPhase`
  (`lib/pipeline/definitions/chapter-close-boundary.ts:82-87`), before
  the early return a re-run takes (`:86-87`) and before the boundary
  call (`:117`). The boundary is the close's first phase
  (`chapter-close.ts:33`). The read is synchronous, beside the phase's
  other store read at `:86`.
- **Parked.** A new accessor pair in `close-intermediates.ts`, beside
  `setCloseModelConfig` (`:123-141`): `setCloseLoreCap` and
  `requireCloseLoreCap`, which returns the orchestrator failure
  `requireCloseModelConfig` returns when nothing was parked.
- **The snapshot.** If Slice 7.15 has landed, the read is the run's
  settings snapshot (`ctx.runSettings.appSettings`, under the field name
  7.15 ships); if not, it reads `appSettingsStore.getAppSettings()` and
  7.15's doc gains the site as a seventh read.
- **Carried to every part.** The agent phase takes the parked value
  after its no-task return (`chapter-close-agent.ts:119-122`) and its
  config read (`:133`), and puts it in the context every entry shares
  (`:142-152`). `ToolContext` gains `loreCreateCap: number`
  (`close-agent/tool.ts:35-51`), which `toolContextOf` copies
  (`close-agent/dispatch.ts:52-66`), so a task's start (through
  `TaskPromptContext`) and every write tool (through `WriteContext`)
  read it.
- **Test contexts.** `closePhaseContext` and the close awareness
  fixture park 3 unless a test gives another, and `closePhaseContext`
  takes `null` to park none, as its `modelConfig` option does
  (`close-agent/__tests__/agent-loop.ts:56-79`). Every `ToolContext` a
  test builds by hand names the field (about 20 files under
  `lib/pipeline/definitions/`, which `pnpm typecheck` lists).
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
  (`lib/db/app-settings/model-settings-schema.ts:7-15`) gains
  `closeConversation: z.enum(['split', 'single']).optional()` and
  `closeTools: z.enum(['separate', 'shared']).optional()`, with no
  default. The profile and override schemas spread it
  (`app-settings-schema.ts:83`, `lib/db/stories/story-config-schema.ts:98`),
  so both parse the keys.
- **The slot value.** `FIELD_SLOTS` (`lib/ai/model-settings.ts:6-13`)
  types a field as `'all'`, `'agents'` or `'lore-mgmt'`, and both keys
  take `'lore-mgmt'`. The `satisfies` at `:13` keeps the table and the
  schema from drifting.
- **The override's fields.** `overrideFieldsOf` (`:25-27`) gains its
  third branch: a `'lore-mgmt'` field belongs to the `lore-mgmt`
  override alone. `overrideSettingsOf` then copies the keys onto a
  `lore-mgmt` override made from a profile and drops them for any other
  target, as
  [An override row](../../../../ui/screens/story-settings/story-settings.md#an-override-row)
  has it; Story Settings' copy goes through it already
  (`components/story-settings/models-panel-state.ts:136`).
- **Resolution.** `modelSettingsOf` (`:17-22`) keeps both keys, as it
  keeps every listed field, so `resolveModel('lore-mgmt', …).params`
  carries them from the profile or the story's override
  (`lib/ai/resolve-model.ts:65,85`). `buildCallSettings` picks fields by
  name (`lib/ai/generate.ts:80-100`), so neither key reaches a provider.
- **If Slice 7.11 has landed,** `ownerFieldsOf` reads the new value: an
  agent profile and a `lore-mgmt` override hold both keys, a narrative
  profile and every other override neither.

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
  - Built once per close. The cap is parked and the slots don't change
    inside a run, so the list a step sends never changes inside a close,
    which a carried conversation needs.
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
  A finish whose model message holds no text that isn't blank clears
  the conversation instead (`empty-finish`; see
  [Open questions](#open-questions) for what counts).
- **`firstCall`** is `step === 1` on a fresh conversation and false on a
  carried one (`:213`), so a carried overflow comes back as a `window`
  stop (`tool-step.ts:243-246`), the hook the resets below hang on.
- **The read set** starts fresh for every task, seeded from that task's
  own start (`:186-188`), whether or not its conversation carries
  earlier tasks'. `CloseIds` is chapter-wide and never resets.
- **One `close_task_start`** per task: the phase yields it before
  `runCloseTask` (`chapter-close-agent.ts:102-104`), so a reset emits no
  second one.

### Resets under `single`

Canon's [Conversations](../../../../memory/chapter-close.md#conversations)
paragraph on overflow, whole. "Carried" means the conversation holds an
earlier task's turns.

- **At task start** (step 1, carried). The conversation resets to the
  task's own prompt with an empty tail, `firstCall` turns true, and step
  1 runs again without spending a step. A second overflow fails the
  close, as under `split`.
- **Mid-task** (step `s` above 1, carried). The task's `start` runs
  again on current SQLite state.
  - `null`: the task finishes and the conversation clears.
  - Otherwise: the task re-renders with the ledger's `writesSoFar`, its
    read set is discarded and seeded from the fresh start alone, the
    conversation resets to the fresh prompt, and step `s` runs again
    within the task's budget of 64. The overflowed attempt spends no
    step.
  - A later overflow on that fresh conversation stops the task as
    `window`, keeping what landed.
- **After an early stop** (`budget`, `cut-off`, or `window` on a fresh
  conversation): the stop is recorded in `close_report.stopped` as under
  `split` (`run-task.ts:195-198`), and the conversation clears.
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
  this clear ([Open questions](#open-questions)), and this PR adds it.
- The overflow behind a reset still logs `provider.context_window` at
  `warn` from the step (`tool-step.ts:240-242`).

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
  and task. The comment at `:41-42` says so. A spec that sets no task,
  and every existing spec, runs unchanged.
- **The dev mock** (`scripts/mock-llm/completions.ts`). Its lanes
  stay keyed by tool list, and the log entry it builds (`:169-182`) and
  pushes (`:189`) records the request's task, so a shared lane's log
  reads per task. The lane comment at `:141` ("each task's tool list
  opens its own") is false under `shared` and says so.

### Seed helpers and E2E

- `e2e/harness/seed.ts` gains `setProfileCloseShape`, which sets a
  profile's two keys, beside `setProfileStructuredOutput`
  (`:143-167`), and `setCloseLoreCreateCap(dbPath, cap)`. The fixture
  assigns `lore-mgmt` to `prof_classifier`
  (`lib/db/devtools/seed-dataset.ts`), which the spec sets.
- `e2e/tests/chapter-close-shape.spec.ts`, two cases on the seeded hero
  story, built on the auto-close spec's setup
  (`e2e/tests/chapter-close-auto.spec.ts`, `seedCloseTaskStarts`):
  a one-part close under `single`, and a close at cap 0. What each
  asserts is under [Acceptance criteria](#acceptance-criteria).

### Canon and comments this PR edits

- `docs/observability.md` →
  [Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory):
  `close_conversation_reset`'s trigger list gains `'empty-finish'`, and
  its level goes from `info` to `debug` (`:340`).
- `docs/memory/chapter-close.md` →
  [Conversations](../../../../memory/chapter-close.md#conversations):
  the empty-finish clear logs `empty-finish`, what counts as an empty
  finish, and the reset log's level, `debug` for `info` (`:183-184`).
  → [3a](../../../../memory/chapter-close.md#3a--lore-creation), two
  lines: at cap 0 the Lore task's own list omits `create_lore` and
  `planCreateLore`'s cap refusal is a backstop a cap-0 close never
  reaches (with the lore cap's half); and under `shared` the union
  omits it too (with the switches' half, under the fallback split).
- `docs/ui/patterns/model-settings.md` →
  [Fields](../../../../ui/patterns/model-settings.md#fields), Chapter
  close: what the Tools segment shows under `single` and that picking
  `single` leaves the stored Tools value
  ([Open questions](#open-questions)). This settles the disagreement
  with `chapter-close.md`, which needs no edit for it.
- `docs/data-model.md` →
  [App settings storage](../../../../data-model.md#app-settings-storage):
  the cap's range is held by the config schema and its writer, if Task
  1 so settles.
- `docs/testing.md` → [Mock LLM](../../../../testing.md#mock-llm), Tool
  lanes: a task's queue on a shared list, and `MockRequest.task`.
- Code comments: `lore-tools.ts:26` goes with the constant;
  `lore.ts:37-38` follows the cap-0 skip; `run-task.ts:152` and the
  docblock at `:167-170` say a task may share its part's conversation;
  `scripts/mock-llm/completions.ts:141` and `e2e/harness/mock-llm.ts:41-42`
  say a shared list serves several tasks.

### The form task, after Slice 7.11

One task, in Slice 7.11's `ModelSettingsForm`
(`components/compounds/model-settings-form.tsx`). It needs from 7.11:
the form and its owner prop, `ownerFieldsOf`, the draft helpers
(`model-settings-draft.ts`), the `Select` in segment mode its structured
output control uses, and the form's locale namespace. If 7.11 hasn't
landed when the engine is ready, this task ships as a PR of its own
later, and Slice 7c.9 doesn't wait for it.

**Its review.** The task stays in this slice. If it lands with the
engine, the slice's closing review covers it. If it lands later, that
PR gets a review of its own, which holds criteria 31, 32 and 38 and
the gates criterion's story and lint parts (45), and the engine's
review holds the rest. Implementation notes record which way it went
and the later review's outcome.

- **Where it shows.** For an owner whose `ownerFieldsOf` holds the two
  keys, a `Chapter close` label over two segment selectors:
  Conversation (`split` / `single`) and Tools (`separate` / `shared`).
  That is an agent profile and a `lore-mgmt` override
  ([Which fields an owner shows](../../../../ui/patterns/model-settings.md#which-fields-an-owner-shows)).
- **The agent profile's note.** On an agent profile, a line under the
  label says the segments do nothing for any other agent. The
  `lore-mgmt` override shows no such line.
- **Values.** Unset shows `split` and `separate`. Picking a segment
  writes its value; there is no unset, as structured output's control
  has none (7.11). `single` carries canon's hint that it needs a large
  window.
- **Tools under `single`.** Disabled, showing `shared`, with a line that
  one conversation always shares its tools. Picking `single` writes
  `closeConversation` alone; the stored `closeTools` stays and shows
  again when Conversation goes back to `split` (the recommended answer
  in [Open questions](#open-questions)).
- **Disabled** with the form, as every field is.
- **The draft.** The two keys ride in the draft's `settings` as any
  field does; `settingsPatch` sets a picked value, and `parseDraft`
  passes a close key through untouched for an owner that doesn't show
  it (7.11's rule).
- **Locale keys** beside the form's own, in its namespace.
- **7.14's rows** show the segments on the `lore-mgmt` override with no
  edit of their own, through the owner table.

## Scope: out

- The cap's write operation, the `App-wide limits` row and the Memory
  tab's mirror: [Slice 7c.9](./09-story-defaults.md)
  ([C4](../milestone.md#c4--what-story-defaults-writes)).
- `ModelSettingsForm` itself, its draft helpers, `ownerFieldsOf` and the
  Profiles tab: Milestone 7's
  [Slice 7.11](../../07-providers-app-settings-onboarding/slices/11-profiles-model-settings-form.md).
  The override rows on Story Settings · Models, their collapsible block
  and their landing:
  [Slice 7.14](../../07-providers-app-settings-onboarding/slices/14-story-overrides-fix-actions.md).
  `reasoning` in place of `thinking`:
  [Slice 7.6](../../07-providers-app-settings-onboarding/slices/06-provider-adapters.md).
- The SDK move, `instructions`, and the per-attempt bound inside
  `generateToolStep`:
  [Slice 7.1](../../07-providers-app-settings-onboarding/slices/01-sdk-v7-abort-contract.md).
  The run's settings snapshot and `phaseContextFor`:
  [Slice 7.15](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md).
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
  (`lib/ai/tool-step.ts:173-175`).
- Measuring the switches and the prompts on real models:
  [followups → Tuning and play testing](../../../../followups.md#tuning-and-play-testing)
  ("Tune the close's agent").

## Acceptance criteria

**The migration and the setting.**

1. Task 1's finding is in Implementation notes: the SQL drizzle-kit
   generates for a check on the column, and the decision (review
   check). Without a check, `lib/db/migrations` gains one migration, a
   plain `ALTER TABLE` adding `close_lore_create_cap` to `app_settings`
   as an integer, `DEFAULT 3 NOT NULL`, journaled in `migrations.js`;
   `pnpm db:check` and `pnpm db:check:format` pass; it was generated on
   current `main`. Of this migration, Slice 7.9's, and any 7.5 or 7b.5
   adds, whichever merged second was regenerated on top of the first:
   when this PR merges second, its journal entry follows theirs.
2. `lib/db/__tests__/migrate-m7c-lore-cap.test.ts`: a singleton inserted
   at the previous tag reads `close_lore_create_cap` 3 after the
   migration, and an insert writing `NULL` to the column fails.
3. `lib/db/app-settings/app-settings-schema.test.ts`: the config key
   parses 0 and 20, refuses -1, 21 and 2.5, and reads an absent key as
   the default, 3. In `lib/db/app-settings/app-settings-defaults.test.ts`
   the defaults hold 3, written as a literal.
4. `lib/stores/app-settings/app-settings.test.ts`: a row with the cap at
   7 hydrates to `getAppSettings().closeLoreCreateCap` 7; an absent row
   gives 3; a row holding 25 is `config-corrupt`.
5. A reset test in `lib/actions/settings/` (beside 7.10's reset tests
   if they exist): with the column set to 0 by SQL, `resetAppSettings`
   leaves it 3, read back by SQL, and the store at 3. A defaults object
   without the key turns it red (mutation check), since the reset
   writes through `.set()`. `lib/db/__tests__/app-settings.test.ts`
   pins the column's own default: `ensureAppSettingsSingleton` leaves 3.
6. `grep -rn "LORE_CREATE_CAP\b" lib scripts e2e` prints nothing.

**The read.**

7. `lib/pipeline/definitions/close-intermediates.test.ts`:
   `requireCloseLoreCap` returns what `setCloseLoreCap` parked, and the
   orchestrator failure when nothing was.
8. The read sits above every await of the boundary phase:
   - `lib/pipeline/definitions/chapter-close-boundary.test.ts`, "over
     candidates": with the cap at 2 and a scripted boundary reply whose
     call sets the store to 0, the phase parks 2; with a pick, and with a
     `pendingRerun` (which returns at `:86-87`), it parks the cap too.
   - `lib/pipeline/definitions/chapter-close.test.ts`, a manual close
     (`runClose`) over the Lore task alone, cut into two parts: with the
     cap at 2, a database proxy sets the store to 0 at the boundary
     phase's first `select` (the `openRegionSeries` read, as
     `chapter-close-boundary.test.ts`'s pick test does at `:303-319`),
     and the mocked metadata reply sets it to 9. The Lore task reads
     `creates` 2 in both parts and two creates land.
   - Each turns that test red (mutation checks): the read moved to the
     top of the metadata phase (it sees 0), and the agent phase reading
     the store (it sees 9). Once Slice 7.15 has landed the read is the
     run's snapshot, neither store change reaches it, and the mutation
     to check is a read of the live store instead.
9. `close-agent/driver.test.ts`: with a task in the slots and
   `closePhaseContext` parking no cap (`null`), the agent phase fails as
   it does with no model config, before any entry; with no task in any
   slot it completes without the cap.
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
    `overrideFieldsOf('lore-mgmt')` holds both keys; `classifier`,
    `translation`, `suggestion` and `retrieval` hold every field but
    them; `narrative` holds neither them nor `structuredOutput`.
    `overrideSettingsOf('lore-mgmt', s)` keeps both keys and
    `overrideSettingsOf('classifier', s)` drops them; `modelSettingsOf`
    keeps both from a profile. Giving the keys to every agent override
    turns it red (mutation check).
15. `lib/db/app-settings/app-settings-schema.test.ts` and
    `lib/db/stories/story-config-schema.test.ts`: a profile and a
    `lore-mgmt` override parse `closeConversation: 'single'` and
    `closeTools: 'shared'`, and refuse `closeConversation: 'both'`.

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
    fails the close. The test asserts each request's `firstCall`, so
    passing `step === 1` whatever the history turns it red even on a
    mock that answers in a fixed order (mutation check).
22. Same file, mid-task: an overflow at step 3 logs `mid-task` with
    `step: 3`, re-runs the start, and sends a request whose Writes so far
    lists steps 1 and 2's landed writes; a row read with `read_row`
    before the reset is unread after it unless the fresh start seeds it
    (keeping the read set turns this red, mutation check); the task
    stops at its budget after 64 executed steps, the overflowed attempt
    not counted. A fresh start of `null` finishes the task with no
    further log. A second overflow stops the task as `window`, recorded
    in the report's `stopped`.
23. Same file, early stops: after a `budget`, `cut-off` or fresh `window`
    stop, the part's next prose task starts on a fresh conversation and
    logs `prior-stop` with that `stopReason`, naming itself; a stop in
    the part's last prose task logs nothing. Logging at the stop instead
    of at the next task's start turns it red (mutation check).
24. Same file: a finish whose model message holds only blank text, or
    reasoning alone, clears the conversation, and the next task logs
    `empty-finish`. A stand-in task with another system half logs
    `system-diverged` before its first step, which sends its own system
    half and no earlier message.
25. Same file: after a close with one reset of each kind, the report's
    `stopped` holds only the stops, and each task yielded one
    `close_task_start`.
26. `lib/ai/tool-step.test.ts`: a request whose `messages` carry an
    assistant tool call, its tool result, an assistant text and a user
    message goes out on openai-compatible and on Anthropic in that order
    after the pair, the system half only where today's cases put it.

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
    task scripted on its own queue, one auto close lands every task's
    scripted write (Tier 1: the rows in the database).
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

**The form task** (after Slice 7.11).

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
      picking `split` again shows `separate`.
32. `components/compounds/model-settings-draft.test.ts`: a `classifier`
    override's stored `closeConversation` survives `parseDraft` and is
    absent from both of `settingsPatch`'s lists; a picked `single` is in
    its set list.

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
35. **Slice 7.1** (`lib/ai/tool-step.ts` and its test). If 7.1 has
    landed, criterion 26 passes on its SDK with the system half sent
    through 7.1's renamed parameter and `allowSystemInMessages` unset,
    7.1's per-attempt bound cases pass unedited, and the runner's reset
    still reads the `window` stop a non-first call returns.
36. **Slice 7.6** (`FIELD_SLOTS`, the schema, `tool-step.test.ts`, the
    dev mock's routing). If 7.6 has landed, `reasoning: 'all'` stays
    beside the two keys, `thinking` doesn't come back, 7.6's assertion
    that every override target keeps `reasoning` passes, and its cases
    in `tool-step.test.ts` pass beside criterion 26's.
    `scripts/mock-llm/routing.ts` keeps 7.6's force-on routing (the
    converted schema `blockFromResponseFormat` renders) beside
    `toolTaskOf`, and `scripts/mock-llm/routing.test.ts` keeps 7.6's
    force-on cases beside criterion 27's.
    `lib/db/app-settings/app-settings-schema.test.ts` and
    `lib/db/stories/story-config-schema.test.ts` keep 7.6's `reasoning`
    cases beside criterion 15's, each slice's kept by the other.
37. **Slice 7.11** (`lib/ai/model-settings.ts` and its test, the form's
    draft). If 7.11 has landed, `ownerFieldsOf` returns both keys for an
    agent profile and a `lore-mgmt` override and neither for the
    narrative profile or any other override, and its literal lists in
    `model-settings.test.ts` say so. Until this slice's form task lands,
    the owner table gives an agent profile and a `lore-mgmt` override
    two fields the form has no control for: saving either through the
    form keeps its stored `closeConversation` and `closeTools` (a case
    in `components/compounds/model-settings-draft.test.ts`: a draft of
    such an owner, edited in another field, leaves both keys out of
    `settingsPatch`'s remove list), as a field an owner doesn't show is
    kept.
38. **Slice 7.14** (the form task). If 7.14 has landed, the form keeps
    `onRefreshProvider` and 7.14's play in the form's stories, and a
    play on its override rows shows the segments on the `lore-mgmt` row
    and none on the `classifier` row.
39. **Slice 7.15.** If 7.15 has landed, the cap's read is
    `ctx.runSettings.appSettings` (its shipped name), the boundary phase
    reads no store for it, `closePhaseContext` and the close awareness
    fixture park the cap beside `phaseContextFor`, and
    `tool-step.test.ts:774` keeps 7.15's argument.
40. **Slice 7b.1** (`chapter-close-boundary.ts`). If 7b.1 has landed,
    `parkRange` and `parkRerunRange` keep their `recordSummary` calls,
    and the cap's read stays above the re-run branch.
41. **Slices 7.3, 7.9 and 7.10.** If they have landed, the cap is a
    top-level key beside 7.3's provider and profile shapes, 7.9's
    appearance block and 7.10's language seed; `DEFAULT_SNAPSHOT` and
    `getAppSettings` keep their fields; criterion 5's reset test passes
    against 7.10's reset unedited.
42. **Slices 7.2 and 7.3** (the mock). If they have landed,
    `e2e/harness/mock-llm.ts` keeps 7.2's `serveOpenRouterCatalog`,
    `completions.ts:110-114` keeps 7.3's text, and `e2e/harness/seed.ts`
    keeps both slices' helpers.

**Mutation checks**, each recorded in the PR (copy aside, mutate, run,
restore with `cp`; never `git stash`):

43. Besides those named above: the union keeping `create_lore` at cap 0
    (16); `startLore` skipping at cap 0 with a lore row on the branch
    (11); the harness serving a task's queue to another task (27); the
    outside-task refusal naming every offered tool (18).

**Docs and gates.**

44. The canon and comment edits under Scope: in are in the PR (review
    check).
45. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs`, `pnpm test:run` and `pnpm test:e2e` pass.

## Tests

- **Unit (vitest, `--project unit`).** The schema, defaults, store and
  migration on the migrated test database; the intermediates accessors;
  the slot table and override fields; the shape, the union and the
  runner's paths in a new `close-agent/conversation.test.ts`, driven as
  `driver.test.ts` drives `runCloseTask` (a mocked `generateToolStep`,
  `stepWith` from `close-agent/__tests__/agent-loop.ts`); the Lore task
  and tools at their cap; the mid-close change in
  `chapter-close-boundary.test.ts` and `chapter-close.test.ts`, which
  mock `@/lib/ai` and run the real pipeline; the carried tail through
  the captured fetch in `tool-step.test.ts`. Each expectation is a
  literal, never read from the constant under test, and each new
  assertion is mutation-checked: green alone doesn't show a test can
  fail.
- **Mock (vitest).** `routing.test.ts`, `harness-tool-steps.test.ts` and
  `server.test.ts` under `scripts/mock-llm/`.
- **E2E (Playwright, desktop).** `e2e/tests/chapter-close-shape.spec.ts`,
  two cases, asserting in the database and on the mock's received
  requests.
- **Stories (`storybook` project), form task.** The form's plays at
  desktop and phone width; the draft's tests in the unit project.
- **Manual.** None for the engine. For the form task, a desktop smoke of
  an agent profile's segments through the `electron-app` MCP.

## Open questions

- **The column's check** (Task 1). Recommended: no check. The config
  schema holds 0 to 20, hydration parses every row through it, and
  7c.9's operation parses before it writes (C4). A check costs a rebuild
  of `app_settings` and a second migration, which every later migration
  in three milestones orders against. If planning wants the check, the
  two migrations follow C8's rule together.
- **Cap 0 under `shared`.** Recommended: the union drops `create_lore`
  (13 tools), as the Lore task's own list does. The cap is parked at the
  close's start, so the list stays fixed for the whole close and a
  carried conversation never sees it change; the prefix differs only
  from a close under another cap. Keeping the tool and refusing it would
  offer the model a write it can never make, and spend its steps.
  Canon's 3a gets the line.
- **The Tools segment under `single`.** `model-settings.md` has it
  disabled with no effect; `chapter-close.md` has the effective mode
  always `shared`. Recommended: disabled, showing `shared`, what runs;
  picking `single` writes `closeConversation` alone, and the stored
  `closeTools` returns to view under `split`. Writing `shared` would lose
  a `separate` the user chose when they switch back. `model-settings.md`
  takes the edit.
- **The empty-finish trigger.** Canon's list is `task-start`,
  `mid-task`, `prior-stop` and `system-diverged`. Recommended: a fifth
  value, `empty-finish`, with no `stopReason`. The task finished; it
  didn't stop, and `prior-stop` reads as a row in `close_report.stopped`.
  `observability.md` and `chapter-close.md` take the edit.
- **What counts as an empty finish.** Canon says "no non-empty assistant
  message". Recommended: a final model message with no text part that
  isn't blank, reasoning alone included, since a template that strips
  earlier turns' reasoning would leave an empty assistant turn.
- **A close key on another override.** `overrideSettingsOf` keeps the
  keys off any override but `lore-mgmt`'s, so only a hand-edited or
  imported row can hold one, and 7.11's `parseDraft` passes it through.
  Recommended: accepted. It is inert: the close resolves `lore-mgmt`
  alone, and `buildCallSettings` never sends it. No strip.
- **"Writes so far" after a mid-task reset.** The templates head the
  list "What this close has written, in earlier tasks:"
  (`close-lore.ts:34`); after a mid-task reset it holds the task's own
  writes too. Recommended: leave it. The model reads the rows again
  either way, and an edit would touch all seven close templates for a
  path that fires rarely.

## Implementation notes

_Populated at finish: notable deviations from the plan and resolved developer decisions._
