# Slice 7.6 — Seven provider adapters on the wire

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.1](./01-sdk-v7-abort-contract.md) (AI SDK v7;
  the sent request body, which C5 has it keep on tool steps, where
  `sentMaxOutput` reads it, and on structured calls, where this slice's
  Anthropic cut check reads it; the one-signal rule and the native abort
  shim) and
  [Slice 7.2](./02-provider-catalogs-cors.md) (the wire table in
  `lib/ai/provider-wire.ts` with its browser-access header,
  `BUILT_PROVIDER_TYPES`, desktop CORS, and `registerProviderSecrets`,
  which whichever of 7.2 and 7.3 lands first adds) to start.
  [Slice 7.4](./04-app-settings-shell-session.md) to land: the manual
  turns go through its add step and its interim model picker. Through
  7.4, [Slice 7.3](./03-settings-write-layer.md): `customHeaders`, the
  grow-only redaction set behind `registerProviderSecrets`, and the
  capability merge. No edge with
  [Slice 7.15](./15-run-settings-leave-rule.md): its change to `getModel`
  and `prepareGeneration` and this slice's adapter switch meet in
  `lib/ai/model.ts` and `lib/ai/generate.ts`, and the second of the two
  to land rebases ([C11](../milestone.md#c11--shared-files)).
- **Blocks:** [Slice 7.11](./11-profiles-model-settings-form.md) (its
  reasoning, structured-output and custom JSON controls are a trap
  before the wiring) and [Slice 7.13](./13-onboarding-banners.md)
  (every native type generating).
- **Contracts:** provides
  [C5](../milestone.md#c5--model-settings-on-the-wire); consumes
  [C1](../milestone.md#c1--the-wire-table-model-lists-and-test) (the
  wire table, its browser-access header, `BUILT_PROVIDER_TYPES`) and
  [C2](../milestone.md#c2--settings-writes) (`customHeaders`,
  `registerProviderSecrets`, `resolveModelCapabilities`' merge);
  follows C11, which pairs this slice with 7.15's
  [C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  change to `getModel` and `prepareGeneration`, and
  [C12](../milestone.md#c12--canon-and-flips).
- **Gated by C12:** every task. R1, R2, R3 and R16 govern all of it and
  none of it is in C12's ungated list, so the slice starts once the
  canon batch has landed.
- **Shares a file with Milestone 7b, unordered ([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).**
  `lib/ai/transport/fetch.ts` with
  [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md), which marks a native
  streamed call as not captured in the function this slice's custom-JSON
  merge goes into. The second to land rebases and keeps the other's
  lines.
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md):
  `lib/ai/model-settings.ts`, where this slice renames `thinking` to
  `reasoning` in `FIELD_SLOTS` and 7c.5 adds the two close keys with a
  `'lore-mgmt'` slot value and a third `overrideFieldsOf` branch; the
  model settings schema and its tests, and `model-settings.test.ts`;
  `lib/ai/tool-step.test.ts`, where each adds cases; and
  `scripts/mock-llm/routing.ts` with `routing.test.ts`, where this slice
  changes force-on routing and 7c.5 adds `toolTaskOf`. With
  [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
  and
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md):
  `lib/ai/index.ts`, append-only. The second to land keeps the other's
  lines (the last paragraph of Acceptance criteria).
- **Size:** about 19 tasks.

## Goal

Every provider type the schema names generates through its own adapter,
and a request carries exactly what its resolved settings say about
reasoning, structured output and custom JSON. This slice delivers the
seven-type adapter registry on AI SDK v7, the `reasoning` effort field
that replaces `thinking`, each type's native structured output under
`force-on`, the `customJson` merge with its reserved keys, and R16's
per-provider behaviours, each pinned by captured-request tests over the
real adapters. It is what 7.11's form controls write to and what 7.13's
onboarding generates through.

## Background

`createProviderModel` builds `anthropic`, `openai-compatible` and the dev
stub, and throws for the other five types the schema names
(`lib/ai/providers.ts:25-82`, at `ec158395e`). `buildCallSettings` sends
a profile's `thinking` budget to Anthropic alone; a `force-on` call on
OpenAI-compatible sends a schema-less `json_object`, because the adapter
is built without `supportsStructuredOutputs`; and a profile's
`customJson` is resolved into `params` and never read
(`lib/ai/generate.ts:61-100`). R1 ports the v1 app's seven-type provider
code onto the v7 packages 7.1 installs, less two behaviours that
contradict canon; R3 replaces the budget with v7's effort vocabulary; R2
keeps `auto` in the prompt on every type and makes `Native`
(`force-on`) send each provider's own form; R16 names the per-provider
behaviours that come along. The E2E mock speaks only OpenAI's chat
shape, so the six new types are pinned by unit tests over a captured
fetch and by one manual turn each.

## Required reading

- [`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage):
  `ModelSettings` and the provider shape, as the canon batch leaves them
  (R3's `reasoning`, R16's `customHeaders`)
- [`patterns/model-settings.md → Fields`](../../../../ui/patterns/model-settings.md#fields):
  reasoning, structured output and the custom JSON payload, as the batch
  leaves them
- [`architecture.md → Structured output`](../../../../architecture.md#structured-output--the-json-contract-is-not-pack-content)
  and [`Settings: strict types, defaults at load`](../../../../architecture.md#settings-strict-types-defaults-at-load)
  (the resolution chain, and whose settings a call runs on)
- [`architecture.md → Truncation cross-check`](../../../../architecture.md#truncation-cross-check),
  its last paragraph on `includeUsage`
- [`generation-pipeline.md → Cut-off replies`](../../../../generation-pipeline.md#cut-off-replies)
  (the strict parse on a cut structured reply, and "The cause" on the
  `max_tokens` Anthropic's adapter sends)
- [`generation-pipeline.md → Fatal error categories`](../../../../generation-pipeline.md#fatal-error-categories)
  (`possibleCapabilityMismatch`, and what counts as carried)
- [`app-settings.md → GENERATION · Providers`](../../../../ui/screens/app-settings/app-settings.md#generation--providers)
  and [`Override semantic — trust-the-user`](../../../../ui/screens/app-settings/app-settings.md#override-semantic--trust-the-user)
- [`observability.md → Header redaction`](../../../../observability.md#header-redaction)
- [`testing.md → Mock LLM`](../../../../testing.md#mock-llm), whose
  force-on paragraph this slice makes stale
- [`parked.md → Prompt-cache optimization`](../../../../parked.md#prompt-cache-optimization),
  the OpenRouter bullet
- [Hermes lacks some recent builtins](../../../lessons-learned/hermes-missing-builtins.md#hermes-lacks-some-recent-builtins)
  (why one abort signal) and
  [`rn-fetch-cannot-stream.md → How to apply`](../../../lessons-learned/rn-fetch-cannot-stream.md#how-to-apply)
  (why a rewritten body must travel as `init.body`)
- [`milestone.md → C5`](../milestone.md#c5--model-settings-on-the-wire),
  which this slice provides; [C1](../milestone.md#c1--the-wire-table-model-lists-and-test),
  [C2](../milestone.md#c2--settings-writes),
  [C4](../milestone.md#c4--a-runs-settings-and-what-counts-as-leaving-a-story)
  (the run's snapshot, whose provider value the adapters are handed once
  7.15 lands), [C11](../milestone.md#c11--shared-files) and
  [C12](../milestone.md#c12--canon-and-flips); and
  [Open questions](../milestone.md#open-questions) for R1, R2, R3, R16,
  the fact 7.6's first task settles, OpenRouter's cache marker and the
  keys for the manual turns

## Scope: in

### First task: the registry, then the budgets

- **The registry.** `createProviderModel` becomes one registry keyed by
  provider type, `stub` beside the seven. Each entry builds its adapter
  over `createFetchWithCapture` (`lib/ai/transport/fetch.ts`), with its
  base URL from C1's wire table (`lib/ai/provider-wire.ts`), or the
  adapter's own default where the table holds none; an `endpoint` the
  provider sets wins, and `openai-compatible` still requires one. The
  function takes the call's resolved settings and an optional fetch,
  which every type hands to the capture wrapper the way the stub's
  scenario fetch is handed today (`providers.ts:48-55`), so a test can
  drive any type's real adapter. Its one caller outside `lib/ai`,
  `scripts/mock-llm/harness-calls.ts`, moves with the signature. Inside
  `lib/ai` its caller is `getModel` (`lib/ai/model.ts:13-23`), called
  from `prepareGeneration` (`generate.ts:128`), which 7.15 changes to
  take the provider from the resolved config (C4); the second of the two
  slices to land rebases onto the other's call (C11).
- **Port sources**, read with
  `git show origin/master:src/lib/services/ai/<path>`:
  `sdk/providers/registry.ts` (the seven-type subset),
  `sdk/providers/config.ts` (base URLs, `GOOGLE_SAFETY_SETTINGS`,
  `usesThinkTag`), `sdk/presetResolution.ts` (its `buildProviderOptions`
  only; `resolveStructuredOutputs` is not ported, R2),
  `core/reasoning.ts` and its test, and `sdk/reasoningWire.test.ts`.
- **Package versions read.** Every claim this doc makes about a v7
  package was read in that package's source at planning, and none was
  run: `ai` 7.0.187, `@ai-sdk/provider-utils` 5.0.87,
  `@ai-sdk/anthropic` 4.0.113, `@ai-sdk/openai` 4.0.127,
  `@ai-sdk/openai-compatible` 3.0.98, `@ai-sdk/google` 4.0.130 and
  `@openrouter/ai-sdk-provider` 3.1.0. If 7.1 installs other versions,
  the first task re-reads the claims this slice builds on against them
  and records any that moved in Implementation notes.
- **The budgets (the fact the milestone's Open questions give this
  slice's first task).** For each reasoning level, what the Anthropic
  and Google adapters send on a model that takes a budget and on one
  that takes an effort or a level, and what that does to the sent
  `max_tokens` (`maxOutputTokens` on Google). The Anthropic cases
  include a `claude-` id the adapter doesn't recognise, with and
  without a max output set, for the open question 7.1 hands this slice.
  Pinned by cases in `lib/ai/reasoning-wire.test.ts` and recorded in
  Implementation notes for 7.11. A source reading at planning, unrun, is
  under [Open questions](#open-questions).

### Seven adapters

| Type                | Adapter                                                                          | Fixed per type                                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anthropic`         | `createAnthropic`                                                                | the browser-access header on `api.anthropic.com`, as today, taken from C1's table                                                                                                             |
| `openai`            | `createOpenAI`, its default route, the Responses API                             | `store: false` on every call (R16); on a reasoning model the adapter then asks for `reasoning.encrypted_content` itself                                                                       |
| `google`            | `createGoogle` (`createGoogleGenerativeAI` is its v7 alias)                      | master's `GOOGLE_SAFETY_SETTINGS`, each category at `BLOCK_NONE` (R16); `thinkingConfig.includeThoughts` when a level other than `none` goes out                                              |
| `openrouter`        | `createOpenRouter` with `compatibility: 'strict'`, which asks for streamed usage | attribution through the adapter's `appName` (`Aventuras`) and `appUrl` (`package.json`'s `homepage`), sent as `X-OpenRouter-Title` and `HTTP-Referer` (R16); master's v1 domain is not ported |
| `nanogpt`           | `createOpenAICompatible`, named `nanogpt`                                        | `includeUsage`                                                                                                                                                                                |
| `nvidia-nim`        | `createOpenAICompatible`, named `nvidiaNim`                                      | `includeUsage`; `<think>` extraction                                                                                                                                                          |
| `openai-compatible` | `createOpenAICompatible`, named `openaiCompatible`                               | `includeUsage`; `<think>` extraction                                                                                                                                                          |

- **The browser-access header and its stale comment.** C1's table
  carries the header on the `anthropic` row for the catalog and `Test`,
  so the adapter reads it there and `providers.ts`'s own copy
  (`:11-23`) goes. Its comment goes with it: "A custom endpoint answers
  its own CORS" (`:13`) stopped being true when C1 had Electron main
  replace the CORS headers on every response the app window receives,
  whatever server sent them. Whatever comment stays beside the header
  says only why Anthropic's own host gets it, and no comment left in
  `lib/ai` says a server answers its own CORS.
- **Fixed names.** The OpenAI-compatible family takes a fixed `name` per
  type instead of the user's display name (`providers.ts:65`). In v3 that
  name keys the adapter's provider options, so it can't be something the
  user typed; camelCase keeps every key off v3's deprecated hyphenated
  path.
- **`<think>` extraction (R16).** v7's
  `extractReasoningMiddleware({ tagName: 'think' })` on the two types
  master's `usesThinkTag` names, on every chain: the narrative stream,
  a structured call and a close's tool step. It acts on the reply only,
  so it leaves the request-shaping order alone (`generate.ts:536-547`:
  contract, cache marker, `carriedCapabilities`, window check last).
- **Custom headers.** The provider's `customHeaders` (C2) go in each
  adapter's `headers` option on every generation call. Every v7 adapter
  applies that option after its own auth header, and the app's fixed
  headers (the browser-access header, OpenRouter's attribution) merge
  under them, so a header the user names wins, whatever its case. On
  desktop the browser's preflight lets it through because C1's listener
  answers every preflight with allow-headers `*, Authorization`.
- **`BUILT_PROVIDER_TYPES`** widens to all seven (C1).
- **Not ported (R1).** Master's `patchResponseJson`, which writes zero
  usage into a reply that has none, and its always-on
  `createJsonExtractMiddleware`, whose jsonrepair inside the model chain
  would close a cut reply before `parseReply` sees it. A server whose
  replies lack the usage an adapter requires (Anthropic's schema
  requires it) fails the call rather than recording zeros.

### Reasoning (R3)

- **The field.** `thinking` (`lib/db/app-settings/model-settings-schema.ts:10`)
  is replaced by `reasoning`, an optional enum of `none`, `minimal`,
  `low`, `medium`, `high`, `xhigh` and `max`; unset means the provider's
  default and sends no field. The levels tuple lives in that schema
  module, a leaf under `lib/db`, and `lib/ai` imports it. A type-level
  check fails `pnpm typecheck` when v7's call option
  (`LanguageModelV4CallOptions['reasoning']`, less `provider-default`)
  holds a level the tuple lacks, as master's `_everyLevelPlaced` does.
  `FIELD_SLOTS` lists `reasoning: 'all'` (`lib/ai/model-settings.ts:6-13`).
- **The rename reaches every reader.** Nothing stores `thinking` today,
  so no data moves. The tests that set the field move to a level: the
  schema tests (`lib/db/app-settings/app-settings-schema.test.ts:162-171`,
  `lib/db/stories/story-config-schema.test.ts:436-451`),
  `buildCallSettings`' cases (`lib/ai/generate.test.ts:80-110,168`),
  `lib/ai/model-settings.test.ts:9,45`, the hint's cases in
  `lib/ai/request-shape.test.ts:218-242,276-293`, and the budget case in
  `lib/ai/tool-step.test.ts:826-844`. 7.3's `PROVIDER_DEFAULTS` type
  needs no edit, since C10 derives it from `ModelSettings`; a fixture
  entry in 7.3's tests that names `thinking` moves with the rest.
- **The vocabulary module.** Master's `core/reasoning.ts` ported as
  `lib/ai/reasoning.ts` and exported through the barrel for 7.11: the
  levels in order, `isReasoningOn` (`none` is a value sent, not
  omitted), `reasoningIsEnforced` (NanoGPT's `:thinking` ids), the
  capability (`enforced`, `supported`, `unsupported`) derived from the
  model's resolved `reasoning` flag through C2's merge in place of
  master's provider-level flags. Master's labels are not ported: 7.11
  adds them as locale keys. Its test is ported beside it. (Amended at
  planning, 2026-12-09: the clamp and its `ENFORCED_REASONING_FLOOR`
  are not ported. The stored level goes out as it is, the only wire
  rules being canon's, so a clamp would only hide a level the
  capability already hides, and a floor nothing sends would be dead
  API; 7.11 reads `reasoningCapabilityOf` directly.)
- **On the wire.** `buildCallSettings` (`generate.ts:78-100`) sets v7's
  top-level `reasoning` option, which the Anthropic, OpenAI, Google and
  OpenAI-compatible adapters each map themselves, and adds the provider
  options that option doesn't reach: OpenRouter's `reasoning: { effort }`
  (its 3.1 adapter ignores the top-level option; its `getArgs` doesn't
  read it) and Google's `includeThoughts`. `CallSettings`' Anthropic-only
  `providerOptions` (`generate.ts:61-67`) goes.
- **A model flagged off sends nothing.** When the model's `reasoning`
  capability resolves `false` through C2's merge, the call leaves the
  option off whatever is stored. Canon hides the control for such a
  model and keeps its value
  ([`model-settings.md → Fields`](../../../../ui/patterns/model-settings.md#fields)),
  so a level the user can't see never goes out. An unknown capability
  sends the stored level, which canon's copy says applies if the model
  supports it. `prepareGeneration` reads the capability from the config
  the call resolved against.
- **The wire test.** Master's `reasoningWire.test.ts` ported as
  `lib/ai/reasoning-wire.test.ts`, through `createProviderModel` and
  `buildCallSettings` over the real adapters, keeping master's tiers:
  the carriers (OpenRouter, NanoGPT, NVIDIA NIM, OpenAI-compatible) state
  `none` and every other level as distinct bodies; the natives (OpenAI,
  Anthropic, Google) let the level change the body.

### Native structured output (R2)

- **The call's own settings decide.** `generateStructured` keeps choosing
  the path from `resolved.params.structuredOutput` (`generate.ts:516`),
  which is the override's when the story overrides the slot. A stored
  `force-off` stays on the prompt path, as `auto` does.
- **Every type sends its own form under `force-on`.**
  `createProviderModel` builds the OpenAI-compatible family with
  `supportsStructuredOutputs` when the resolved mode is `force-on`; today
  it never does, so the adapter falls back to `json_object`
  (`providers.ts:64-75`). The others already send their native form for
  the JSON response format they receive: OpenRouter's and the
  OpenAI-compatible family's `response_format` of type `json_schema`,
  OpenAI's `text.format`, Google's `generationConfig.responseJsonSchema`,
  and Anthropic's `output_config.format` on a model its table marks
  native, its JSON tool on the rest. The model's `structuredOutput`
  capability is not consulted: `Native` sends when it reads `false`
  (R2), and the roadmap item's capability gate is dropped.
- **The nullable conversion, on the sent schema only.** Under `force-on`
  on the strict wires (`openai`, `openrouter`, `nanogpt`, `nvidia-nim`,
  `openai-compatible`; `anthropic`, `google` and the stub get the
  original schema, see [Implementation notes](#implementation-notes)), the JSON Schema
  `jsonResponseFormatMiddleware` puts on the call
  (`generate.ts:540`) lists every property as required, and a property
  the Zod schema leaves optional becomes nullable (`anyOf` with `null`),
  at every depth the schema describes: nested objects, array items,
  union members. OpenAI's strict structured output, which the OpenAI,
  OpenRouter and OpenAI-compatible adapters ask for by default, refuses
  a schema with an optional property. Before the Zod parse, a `null` the model sent for such a
  property is removed, so the parsed value and every stored report are
  what the prompt path would produce, and data-model's
  `stateReport.currentLocation` stays not nullable (a `null` sent for it
  is read as omitted). The prompt path is
  untouched: its contract, the contract's count and its parse are what
  they are today, which is why the Zod schemas aren't converted (that
  would change what `auto` renders and accepts). The conversion and the
  null removal live in a new `lib/ai/native-schema.ts`; the conversion
  is exported from the `lib/ai` barrel for the mock.
- **The Anthropic JSON tool refuses a cut.** Where Anthropic answers
  through its JSON tool, the adapter returns the tool's input
  re-serialised as the reply text, which always parses
  (`JSON.stringify(part.input)`, with `max_tokens` still mapped to
  `length`). On that path a `length` stop fails `reply-cut-off` without
  the strict parse other cut replies get (`generate.ts:557-589`). The
  call tells the path from the body it sent (a `json` tool, no
  `output_config.format`). It reads that body from the structured call's
  result, where C5 has 7.1 keep it: v7 drops the body unless asked, and
  `StructuredReply` (`generate.ts:443-447`) gains it beside the text.
  The adapter picks the path per call, which is why the check reads the
  body rather than predicting it: a model its table marks non-native, an
  id that isn't a Claude id at all, and a schema the native format won't
  take (an open object, a circular reference, more than ten optional
  properties) go to the tool, while a `claude-` id it doesn't recognise
  takes `output_config.format` (`@ai-sdk/anthropic` 4.0.113,
  `dist/index.js:893-944,4642,4672-4676,5004-5008`). If the body
  is missing anyway, an Anthropic `force-on` reply stopped at `length`
  is refused as the tool's would be, and the refusal logs the missing
  body: a wrong refusal costs one call, while a missed one commits a cut
  document as complete.
- **The mock follows the conversion.** `scripts/mock-llm/routing.ts`
  routes a force-on request by rendering its schema
  (`blockFromResponseFormat`, `:113-127`); it routes the converted form
  to the same shape, and `routing.test.ts`'s force-on cases send the
  converted schema.
- **The probe measures the app's path.** `scripts/classifier-parse-probe.ts`'s
  `PROBE_STRUCTURED=native` stops replacing the app's response format
  (`:450-469`), so it sends what the app sends; `both` and `json` keep
  their override, and the comments at `:58-62` and `:450-451` that say
  the app sends no schema go.
- **The E2E flip** (C12). `e2e/tests/structured-force-on.spec.ts`
  asserts a `response_format` of type `json_schema` carrying the
  converted classifier schema, `strict` as planning settles it, and no
  prompt-injected block; its header comment goes. 7.3 edits the same
  spec, turning piggyback off through the story's mode where it clears
  the capability flag today (C2), and the second to land rebases (C11).

### Custom JSON (C5)

C5 leaves the reserved keys and the merge's place to this slice, for
7.11's help text. This is the answer.

- **Where.** Inside the capturing fetch, before the capture: the
  adapter's JSON body is parsed, merged with the call's resolved
  `customJson` (the override's when the story overrides the slot), and
  the merged text replaces `init.body` before the `Request` is built. So
  the captured request is the one sent, and native sends it. A GET, a
  HEAD, or a body that isn't a JSON object passes untouched.
  `lib/ai/transport/fetch.ts` is shared with 7.2 and 7.3, and the last of
  the three to land rebases (C11).
- **How.** Per field: a plain object merges into a plain object key by
  key, at any depth; anything else, an array or `null` included,
  replaces the value, and `null` goes out as `null`. So
  `generationConfig.topK` on Google adds a key and keeps the adapter's
  `generationConfig`.
- **Reserved.** Keys the app's own bookkeeping reads are dropped from the
  merge: the prompt (the window check counted it, and the contract and
  the cache marker sit in it), the model (failures, windows and
  capabilities name it), the stream (the reply's parse and its usage),
  the tools (a close's tools are code its runner parses against) and the
  output limit (a cut-off's cause names the settings' figure, and a tool
  step reads back the `max_tokens` the SDK built, `tool-step.ts:138-146`).
  On the Responses wire `store` and `include` are reserved too: a custom
  `store: true` would override R16's `store: false`, and a custom
  `include` would replace the adapter's list, dropping the
  `reasoning.encrypted_content` a close's tool step replays (amended at
  planning, 2026-12-09). A value that would replace an object holding a
  reserved path is dropped too. Per wire:

  | Wire             | Types                                                      | Reserved paths                                                                                                 |
  | ---------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
  | Chat Completions | `openai-compatible`, `nanogpt`, `nvidia-nim`, `openrouter` | `model`, `messages`, `tools`, `tool_choice`, `stream`, `stream_options`, `max_tokens`, `max_completion_tokens` |
  | Messages         | `anthropic`, and the `stub` on its adapter                 | `model`, `messages`, `system`, `tools`, `tool_choice`, `stream`, `max_tokens`                                  |
  | Responses        | `openai`                                                   | `model`, `input`, `instructions`, `tools`, `tool_choice`, `stream`, `max_output_tokens`, `store`, `include`    |
  | Gemini           | `google`                                                   | `contents`, `systemInstruction`, `tools`, `toolConfig`, `generationConfig.maxOutputTokens`                     |

  Everything else merges, the reasoning and structured-output fields
  included: they are the escape hatch for what the controls don't offer,
  such as a raw thinking budget, `chat_template_kwargs`, or a
  `json_object` response format beside the prompt's contract. A dropped
  key logs at debug with its path.

- **The export (C5).** Two names, both from the `lib/ai` barrel and both
  in a new `lib/ai/custom-json.ts`, beside the merge function the
  capturing fetch calls:
  - `RESERVED_CUSTOM_JSON_PATHS`, typed
    `Readonly<Record<ProviderInstanceWithStub['type'], readonly string[]>>`:
    the table above per type, each path dotted from the body's root
    (`generationConfig.maxOutputTokens`). No reserved key contains a
    dot, so the notation is unambiguous for the list. 7.11's help text
    reads it.
  - `droppedCustomJsonPaths(type, customJson): string[]`: the dotted
    paths of the entries in `customJson` the merge leaves out, in the
    object's key order. An entry is dropped when its path is reserved,
    or when it sits at a strict prefix of a reserved path with a value
    that isn't a plain object (`generationConfig: 4` or `null` on
    Google), since that value would replace the object holding the
    reserved key. A plain object at such a prefix merges key by key and
    its own keys are checked the same way. The walk goes key by key, so
    one key spelled with a dot (`"generationConfig.maxOutputTokens"` at
    the root) is a literal key, not a reserved path, and merges as one.
    The answer depends on the type and the `customJson` alone, never on
    the adapter's body, so 7.11's inline warning calls this same
    function on a draft and says exactly what the sender drops.
  - The merge in the capturing fetch calls `droppedCustomJsonPaths` to
    decide what to leave out; no second copy of the rule exists.

- **Carried.** `carriedCapabilities` (`generate.ts:184-208`) takes the
  call's `customJson`, less what `droppedCustomJsonPaths` returns: a key at any depth whose
  name contains one of a capability's hint words, compared with case and
  underscores ignored, marks that capability carried. So
  `reasoning_effort`, `enable_thinking`, `thinkingConfig`,
  `response_format` and `responseJsonSchema` each count, as
  [Fatal error categories](../../../../generation-pipeline.md#fatal-error-categories)
  asks ("a profile's `customJson` keys included").

### The capability hint (C5)

- **Reasoning reads the new option.** `carriedCapabilities` learns that
  reasoning went out from v7's `reasoning` call option, where it read
  Anthropic's thinking setting (`generate.ts:194-200`), and from the
  `customJson` rule above. A set level counts, `none` included, since
  each type then puts a field on the wire. One known overstatement:
  OpenAI's adapter drops the option for a model it doesn't take as a
  reasoning model, so a rejection there that names reasoning gets a hint
  for a field that didn't go out.
- **The words gain `effort`** (C5). Anthropic's adaptive models carry the
  level as `output_config.effort`, which none of today's reasoning words
  (`thinking`, `reasoning`, `budget_tokens`,
  `lib/ai/transport/classify-provider-error.ts:128-138`) matches. The
  canon that quotes the words (`generation-pipeline.md`'s type and list,
  `app-settings.md`'s Override semantic) moves with it, where R3's batch
  hasn't moved it already.
- A test per type, or the hint goes silent where the option moved.

### Keys, headers and the abort signal

- **Registration (C2).** Before it returns a model, `createProviderModel`
  calls `registerProviderSecrets(provider)` (`lib/diagnostics`) with the
  provider value it was handed, which registers the key and the custom
  headers, names and values. So a provider value that was never stored,
  or a run's snapshot (C4) whose key the user has since replaced, is
  redacted from its first captured call: the key by value, a header's
  value by its header's name, whatever the name's case.
- **One signal, and the shim (C5).** No per-type option adds an abort
  signal, and no SDK `timeout` is set: 7.1's rule. The native shim 7.1
  installs (`AbortSignal.any`, `AbortSignal.prototype.throwIfAborted`)
  covers the new adapters too, and 7.1's emulation test, which runs the
  SDK against React Native's abort classes, gains a case per type
  through that type's real adapter. Read at planning, unrun: in
  `@ai-sdk/google` 4.0.130 and `@openrouter/ai-sdk-provider` 3.1.0,
  `throwIfAborted` sits only in Google's decision model (`doDecide`) and
  OpenRouter's video-job polling (`pollUntilComplete`), and the app
  builds neither. What every type's stream does reach is the
  `AbortSignal.any` merge inside `streamText`, so that is what the
  per-type cases catch, and they guard a later version that moves
  `throwIfAborted` onto a path the app takes.

### Usage figures

- **Raw shapes.** `tokenFiguresOf` (`lib/ai/usage-figures.ts:28-54`)
  gains the new types' raw usage, each figure read only when sent: the
  Chat Completions shape for OpenRouter, NanoGPT and NVIDIA NIM
  (`completion_tokens_details.reasoning_tokens`,
  `prompt_tokens_details.cached_tokens`, and OpenRouter's
  `prompt_tokens_details.cache_write_tokens`), OpenAI Responses'
  `output_tokens_details.reasoning_tokens` and
  `input_tokens_details.cached_tokens`, and Google's
  `thoughtsTokenCount` and `cachedContentTokenCount`. These adapters
  still read a missing count as 0 in their normalized fields, so raw
  stays the source.
- **Streamed usage.** NanoGPT and NIM are built with `includeUsage`, and
  OpenRouter with `compatibility: 'strict'`, so a streamed call asks for
  usage as OpenAI-compatible does today.

### Flips and stale notes

- `lib/ai/providers.test.ts:38-41` ("still throws for an unsupported
  provider type"), `lib/ai/model.test.ts:134-150` (`openai`, "not
  supported in Slice 1.4") and `lib/ai/provider-wire.test.ts:174-190`
  (`BUILT_PROVIDER_TYPES` equal to the two built types, and the refusal
  cases for the rest, which go) flip: every type builds. The default
  branch's message goes with them. (Amended at planning, 2026-12-09:
  the third file was unlisted.)
- Stale comments: `providers.ts:11-13` (a custom endpoint answering its
  own CORS, above), `generate.ts:78-79` (thinking is Anthropic-only),
  `:139-140` (`stub` "gets no thinking"), `:184-185`, `:536` ("no
  capability signal yet"); `tool-step.ts:136-137` (the budget, which an
  adaptive model doesn't add); `e2e/harness/seed.ts:139-141`.

### Canon edits this PR makes

Beyond the canon batch, as C12 asks. Each is read against the batch
first and dropped where the batch already says it.

- [`patterns/model-settings.md → Fields`](../../../../ui/patterns/model-settings.md#fields),
  the custom JSON payload: the merge rule, `null`, and the reserved keys
  per wire.
- [`architecture.md → Structured output`](../../../../architecture.md#structured-output--the-json-contract-is-not-pack-content):
  the sent schema's conversion and the null removal under `force-on`.
- [`generation-pipeline.md → Cut-off replies`](../../../../generation-pipeline.md#cut-off-replies):
  "Both providers report…" names two types. Each type's adapter maps its
  own stop to `'length'` (Anthropic's `max_tokens` and
  `model_context_window_exceeded`, OpenAI-compatible's `length`, the
  Responses API's `max_output_tokens`, Google's `MAX_TOKENS`), and the
  JSON tool's cut is refused outright.
- [`generation-pipeline.md → Fatal error categories`](../../../../generation-pipeline.md#fatal-error-categories)
  and [`app-settings.md → Override semantic`](../../../../ui/screens/app-settings/app-settings.md#override-semantic--trust-the-user):
  which `customJson` keys mark a capability. R3's batch carries `effort`
  among the words and a stored `none` counting as sent into Fatal error
  categories; this PR adds them wherever the batch left them out.
- [`architecture.md → Truncation cross-check`](../../../../architecture.md#truncation-cross-check):
  NanoGPT, NIM and OpenRouter ask for streamed usage too.
- [`app-settings.md → GENERATION · Providers`](../../../../ui/screens/app-settings/app-settings.md#generation--providers):
  OpenAI's line, "chat + new `/responses`", reads the Responses API.
- [`parked.md → Prompt-cache optimization`](../../../../parked.md#prompt-cache-optimization):
  the OpenRouter bullet, which names the wrong adapter and the wrong
  reason, rewritten to the answer under [Open questions](#open-questions).
- [`testing.md → Mock LLM`](../../../../testing.md#mock-llm) and
  [`Known limitations and open questions`](../../../../testing.md#known-limitations-and-open-questions):
  the force-on paragraphs describe the schema-less `json_object` this
  slice removes.

## Scope: out

- **The wire table, catalogs, detection, `Test` and desktop CORS:**
  [Slice 7.2](./02-provider-catalogs-cors.md). This slice reads the
  table's base URLs and its browser-access header; key placement there
  is the catalog's, while each adapter places its own key.
- **The v7 install and migration, per-attempt timeouts, the request
  body kept on tool steps and structured calls (C5), the one-signal
  rule, and the native abort shim
  with its emulation test:** [Slice 7.1](./01-sdk-v7-abort-contract.md).
  A profile's `timeout` stays 7.1's (C5); this slice adds only the
  emulation test's per-type cases.
- **`customHeaders` storage, the redaction set's growth and hiding a
  header value by its name, and `resolveModelCapabilities`' merge:**
  [Slice 7.3](./03-settings-write-layer.md).
- **The provider taken from a run's snapshot** (C4), the change to
  `getModel` and `prepareGeneration` that does it:
  [Slice 7.15](./15-run-settings-leave-rule.md).
- **The add step and the custom-headers field on a card:**
  [Slice 7.4](./04-app-settings-shell-session.md).
- **The form:** the reasoning picker and its labels, structured
  output's two options, the custom JSON editor with its help text and
  reserved-key warning, and the `PROVIDER_DEFAULTS` entries:
  [Slice 7.11](./11-profiles-model-settings-form.md).
- **Embedding on any type**, and the embed path in `lib/ai/embedding.ts`:
  [Slice 7.12](./12-provider-embedding-embedder-block.md); native-type
  embeddings are parked (R9).
- **OpenAI's Chat Completions route:** the `openai` type runs on the
  Responses API (R16).
- **Master's `modelPing`, hidden models, fabricated usage and always-on
  JSON repair** (R1, R16), and its "thinking nudge", which no ruling
  brings.
- **The close switches:** Milestone 7c.
- **Overflow wording per type.** `recognizeOverflow` matches codes and
  words, not types
  ([`architecture.md → Recognizing an overflow rejection`](../../../../architecture.md#recognizing-an-overflow-rejection));
  a new type's wording it misses is a followup.
- **A per-provider switch for stream usage:** parked.

## Acceptance criteria

**First task.**

- `lib/ai/providers.test.ts`: each of the seven types, built through the
  registry with an injected fetch, sends one request to the URL C1's
  table gives it, and to the provider's `endpoint` when one is set; the
  stub keeps its scenario fetch.
- Implementation notes record, per level, the Anthropic budget and sent
  `max_tokens` on a budget model, on an adaptive one and on a `claude-`
  id the adapter doesn't recognise (with and without a max output set),
  and Google's `thinkingBudget` or `thinkingLevel` with its
  `maxOutputTokens`; `lib/ai/reasoning-wire.test.ts` pins each recorded
  figure. The unrecognised id's cases follow the developer's answer to
  the open question on it.
- If 7.1 installed versions other than those this doc read (Package
  versions read), Implementation notes list the claims re-read against
  them and any that moved.

**Seven types on the wire** (the Definition of done's "Seven types").

- `lib/ai/request-shape.test.ts`, per type over the real adapter: the
  URL, the auth placement (Anthropic `x-api-key`, Google
  `x-goog-api-key`, the rest `Authorization: Bearer`), and the body for a
  reasoning level, for forced native structured output and for a custom
  JSON key.
- `lib/ai/providers.test.ts`, per type: a custom header goes out on a
  generation call and wins over a fixed header of the same name in
  another case; Anthropic's browser-access header only on
  `api.anthropic.com`; OpenRouter's two attribution headers; OpenAI's
  `store: false`, with `include` holding `reasoning.encrypted_content`
  on a reasoning model id; Google's safety settings at `BLOCK_NONE`.
- `BUILT_PROVIDER_TYPES` holds the seven types, and the flipped cases in
  `providers.test.ts`, `model.test.ts` and `provider-wire.test.ts` pass.
- A turn has run against each hosted type (Anthropic, OpenAI, Google,
  OpenRouter, NanoGPT, NVIDIA NIM) in the desktop dev app, the provider
  added through 7.4's add step and wired through its interim picker,
  one of them with a custom header set, and NIM's again in the packaged
  app. Implementation notes record each: model id, date, what the
  captured call showed, and whether the API refused `none` or `max`. A
  type the developer names as going unproven
  (the milestone's Open questions, keys for the manual turns) is
  recorded as not run, and this item stays open for it.
- `lib/ai/providers.ts` holds no copy of the browser-access header and
  no comment saying a server answers its own CORS
  (`grep -rn "own CORS" lib/ai` prints nothing); Anthropic's header
  comes from C1's table, and `providers.test.ts`' header case above
  passes on it.
- If 7.15 has landed: `prepareGeneration` still builds the model from
  the provider value in the config it resolved against (C4), through
  the registry's new signature, and the tests 7.15 added for that read
  pass unedited.

**Reasoning.**

- `lib/db/app-settings/app-settings-schema.test.ts`: `reasoning` takes
  each of the seven levels and refuses any other value, and `thinking`
  is no longer in the shape. `pnpm typecheck` passes, and fails with a
  level removed from the tuple (shown once, restored by copy).
- `lib/ai/model-settings.test.ts`: `reasoning` is kept by
  `modelSettingsOf` and by `overrideSettingsOf` for every override
  target, narrative included (`FIELD_SLOTS` lists it as `'all'`).
- `lib/ai/reasoning.test.ts`, the ported test, passes.
- `lib/ai/reasoning-wire.test.ts`: each carrier states `none` and every
  other level as distinct bodies; each native lets the level change the
  body.
- `lib/ai/request-shape.test.ts`: an unset level sends no reasoning
  field on any type; a stored level on a model whose `reasoning`
  resolves `false` (an override of `false` over a detected `true`) sends
  none; with the capability unknown it sends the level.

**Structured output.**

- `lib/ai/request-shape.test.ts`, per type: `auto` and `force-off` send
  no native format and carry the prompt's contract; `force-on` sends the
  type's native form, with the model's `structuredOutput` resolving
  `false`. A story override's `force-on` over a profile's `auto` sends
  the native form, and an override's `auto` over a profile's `force-on`
  the prompt's.
- `lib/ai/native-schema.test.ts`: the sent schema for each production
  reply schema (the fallback classifier, the periodic pass, piggyback,
  wizard assist, suggestion refresh, the close's boundary and metadata
  calls) has every property required and each optional one nullable; a
  reply holding `null` for those parses to the value a reply omitting
  them gives. The prompt path's existing tests in
  `request-shape.test.ts` and `prompt-schema.test.ts` pass unedited.
- `lib/ai/generate.test.ts`, through `generateStructured` and the real
  Anthropic adapter over a captured fetch: a `force-on` call answered
  through the JSON tool with a `length` stop fails `reply-cut-off` while
  its tool input is a complete document, and its log names the tool
  path, not a missing body; a cut reply on a model answering through
  `output_config.format` still gets the strict parse. The first case
  goes red with the sent body dropped from the structured reply
  `generate.ts` returns (`StructuredReply`, copied aside, restored by
  `cp`), which shows the check reads the body C5 keeps; 7.1 asks for the
  body on every call (`provider-call.ts:11`), so its option can't come
  off the structured call alone (amended at planning, 2026-12-09). A
  case with the result's body absent refuses a `length` stop and logs
  the missing body.
- `pnpm vitest run --project unit scripts/mock-llm`: `routing.test.ts`
  routes a converted force-on schema to its shape.
- `pnpm test:e2e -- structured-force-on`, after `pnpm build:web`, passes
  on the flipped spec.

**Custom JSON.**

- `lib/ai/custom-json.test.ts`: the merge rule's cases, nested merge,
  an array replaced, `null` sent, each wire's reserved paths dropped,
  and an ancestor of a reserved path dropped. `droppedCustomJsonPaths`
  returns the dotted path of each of those drops, an ancestor's
  included (`generationConfig` for `generationConfig: 4` on Google), and
  nothing for a root key spelled `"generationConfig.maxOutputTokens"`.
  `RESERVED_CUSTOM_JSON_PATHS` has a row for every type
  `ProviderInstanceWithStub` names, `stub` included, and both names
  import from `@/lib/ai`.
- One rule, not two: the merge leaves out exactly what
  `droppedCustomJsonPaths` returns, shown by a `custom-json.test.ts`
  case that runs the merge and the function over the same input per
  wire, and by a mutation check (the function made to return nothing,
  the merge's reserved-path cases seen red, restored by `cp`).
- `lib/ai/transport/fetch.test.ts`: with a `customJson`, the captured
  request body equals the body sent, and a GET passes untouched;
  `fetch.native.test.ts`: the merged text is the body native sends.
- `lib/ai/tool-step.test.ts`: a `customJson` `max_tokens` changes
  neither the sent `max_tokens` nor a cut's reported figure.
- `lib/ai/request-shape.test.ts`: a rejection naming reasoning gets the
  hint when `customJson` holds `chat_template_kwargs.enable_thinking`
  and no level is set; one naming `response_format` gets it when
  `customJson` holds `response_format` on the prompt path.

**The capability hint.**

- `lib/ai/request-shape.test.ts`, per type: a 400 naming the type's
  reasoning field gets the reasoning hint when a level was set, `none`
  included, and none when the level is unset; on Anthropic's adaptive
  path, a body naming `effort` gets it.

**Keys, signal, usage, extraction.**

- `lib/ai/providers.test.ts`, per type: a provider value never stored
  has its key and a custom header's value redacted in its first
  captured call, the header's value found by its name in a different
  case from the one registered (the Definition of done's "No key in the
  call log", this slice's path).
- 7.1's emulation test (`lib/ai/hermes-abort.test.ts`, or the name 7.1's
  plan gave it) has a case per type: under React Native's abort classes
  with the shim, a streamed call through the type's real adapter over a
  captured fetch completes, and a cancel on the caller's signal ends it
  with an `abort` part; with the test's `installAbortSignalShims` call
  removed (the file copied aside, restored by `cp`), each type's case
  goes red, failing on `AbortSignal.any` (amended at planning,
  2026-12-09: the shim is installed by that call, not by a file).
- `lib/ai/usage-figures.test.ts`: each new raw shape's figures, a figure
  the shape lacks left out; a Chat Completions reply with no usage block
  gives no token figures rather than zeros. The existing cut-off tests
  in `generate.test.ts` pass unedited, so no repair runs inside the
  model chain (R1).
- `lib/ai/providers.test.ts`: a streamed call on NanoGPT, NIM and
  OpenRouter sends `stream_options.include_usage`.
- On NIM and OpenAI-compatible, a structured reply of
  `<think>…</think>` and a JSON document parses, and a streamed reply's
  tag content arrives as reasoning, not text; the other five types keep
  the text as sent (`lib/ai/think-extraction.test.ts`).
- On OpenAI and Google, a close's tool step sends its tools in the
  type's form, and a second step replaying the first's
  `responseMessages` goes out, on OpenAI as inline items under
  `store: false` (`lib/ai/tool-step.test.ts`).

**Gates and canon.**

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and
  `pnpm vitest run --project unit` pass; each canon edit listed above is
  in the PR, and `pnpm lint:docs` passes.

**With Milestone 7b** ([Milestone 7b →
C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)). If
[Slice
7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md) has
landed: after the custom-JSON merge goes into the capture fetch, a
native streamed call is still marked as not captured, and a failed call
still hands the thrown error to the sink so its name is kept. That
slice's `fetch.test.ts` cases pass.

**With Milestone 7c** ([Milestone 7c →
C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
If [Slice
7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
has landed: `FIELD_SLOTS` keeps `closeConversation` and `closeTools` at
`'lore-mgmt'` beside `reasoning: 'all'`, `overrideFieldsOf` keeps its
third branch, and `modelSettingsSchema` keeps the two keys;
`lib/ai/model-settings.test.ts` and the schema tests keep 7c.5's cases,
their literal field lists naming `reasoning` where they named
`thinking`; 7c.5's carried-history case in `lib/ai/tool-step.test.ts`
passes beside this slice's cases; and `scripts/mock-llm/routing.ts`
keeps `toolTaskOf` beside this slice's force-on routing, with
`routing.test.ts` keeping its cases. If [Slice
7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
or [Slice
7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
has landed, `lib/ai/index.ts` keeps their exports (`countPromptText`,
`countStructuredPrompt`, `promptEstimateOf`) beside this slice's. The
other slice's tests pass after the rebase.

## Tests

- **Unit (vitest, `--project unit`).** The regression net is the real
  adapters over a captured fetch: `lib/ai/providers.test.ts` for
  construction, headers, registration and streamed usage per type;
  `lib/ai/request-shape.test.ts` for URL, auth and body per type
  (reasoning, structured output, custom JSON) and the hint per type;
  `lib/ai/reasoning-wire.test.ts` and `lib/ai/reasoning.test.ts`, ported
  from master; the merge and the reserved-path export in
  `lib/ai/custom-json.test.ts`, the conversion and the null removal in
  `lib/ai/native-schema.test.ts`, as pure functions;
  `lib/ai/think-extraction.test.ts` for the `<think>` middleware's
  types; `generate.test.ts` for the JSON tool's cut;
  `tool-step.test.ts` for the reported `max_tokens` and the replay on
  OpenAI and Google; `usage-figures.test.ts`; `transport/fetch.test.ts`
  and `fetch.native.test.ts` for the merge before capture; a case per
  type in 7.1's emulation test, under React Native's abort classes. New
  assertions are mutation-checked once (the guard removed, the test seen
  red, restored by copy), since a green captured-request test can pass on
  a body the adapter never sent.
- **Mock LLM unit.** `scripts/mock-llm/routing.test.ts` for the
  converted schema.
- **E2E (desktop).** The flipped `structured-force-on.spec.ts`; no new
  spec, since the mock answers only the chat shape and the six new
  types have no wire mock (7.2 adds one native catalog shape, for
  7.13).
- **Manual.** One turn per hosted type, on desktop, recorded in
  Implementation notes, and NIM's in the packaged app (the Definition of
  done's "Desktop CORS"). Each checks the captured call in the
  Diagnostics capture: key redacted, reasoning and custom JSON as set,
  and on the turn that sets one, the custom header sent and its value
  hidden. Each type also tries `none` and `max` once and records
  whether its API refused either.

## Open questions

- **`strict`, true or false.** The adapters default to `true` on
  OpenAI, OpenRouter and the OpenAI-compatible family; the conversion
  makes the app's schemas valid under it. Proposed: keep the default,
  and turn it off per type only if a manual turn shows that type
  refusing a converted schema. The roadmap's 2026-10-29 measurement sent
  `strict: false` and saw values slide a slot under constrained
  decoding; whether every property required, absence an explicit `null`,
  stops that is unmeasured. `PROBE_STRUCTURED=native` sends the
  converted form once the probe follows the app, and can measure it;
  nothing here waits on that.
- **Does the system-prefix cache marker admit OpenRouter?** Its 3.1
  adapter reads `providerOptions.anthropic.cacheControl` on a message
  and sends `cache_control` (`getCacheControl`), so
  `marksSystemPrefix` (`generate.ts:141-146`) would carry through if it
  admitted the type. Proposed: admit OpenRouter for model ids under
  `anthropic/`, and keep it if the manual turn's cache figures show a
  read on the second call; otherwise leave it out. `parked.md`'s bullet
  is rewritten either way.
- **Keys for the manual turns** are the milestone's open question
  ([Open questions](../milestone.md#open-questions)): six hosted
  accounts, which the developer supplies or names as going unproven.
  Ask at planning, so the manual-turn tasks are planned against the
  keys that exist.
- **Google's safety categories.** Master's list includes
  `HARM_CATEGORY_CIVIC_INTEGRITY`, which the v4 adapter's own
  configurable set leaves out, though its `safetySettings` schema
  accepts the value, so it goes out. If the API refuses it in the manual
  turn, it goes.
- **NanoGPT's host.** The wire table's base is
  `https://nano-gpt.com/api/v1`
  ([Slice 7.2 → The wire table](./02-provider-catalogs-cors.md#the-wire-table-and-built_provider_types-c1-r1)).
  NanoGPT's docs use `https://api.nano-gpt.com` throughout and
  recommend it for the API (read through Context7 at Slice 7.2's
  review, 2026-12-04, not re-checked against the live hosts). This
  slice's adapter reads its base from the table, so the generation host
  and the catalog host are settled together, here.
- **An Anthropic id the adapter doesn't recognise (7.1's hand-off).**
  Whether the app sends a max output of its own for such an id is the
  developer's call at this slice's planning. Read in `@ai-sdk/anthropic`
  4.0.113, unrun: an id containing `claude-` that the adapter doesn't
  list, and that names neither a listed family nor a Claude 3 or older
  model, takes a generic row (`dist/index.js:894-921,950-1035`). With
  no max output set it sends `max_tokens` 128,000 and only warns
  (`:4972-4976,5181`), so a model whose output cap is lower refuses
  every such call, where 3.x's 4,096 went through. It also drops the
  temperature, since the row's sampling
  support is unknown (`:860,1062`), takes adaptive thinking (a level goes out as
  `output_config.effort`, with no budget) and `output_config.format`
  under `force-on`. An id with no `claude-` in it, such as an
  Anthropic-compatible server's own model name, takes the legacy row
  instead: 4,096, budget thinking, the JSON tool (`:923-944`). The
  options: leave it to the profile's max output, which 7.11's form
  offers; or send a figure of the app's own for an unrecognised
  `claude-` id, which cuts long replies on a model that allows more and
  leaves the dropped temperature as it is. **Settled at Slice 7.1's
  planning (developer, 2026-12-03): the first.** The app sends no figure
  of its own; 7.1 pins 4.x's behaviour for the unrecognised id, and this
  slice's reasoning-wire cases pin the same. The family rules match a
  listed family's hyphenated name anywhere in the id, so a prefixed or
  dated id keeps its family's row (`anthropic/claude-sonnet-4-5`). The
  case is a family newer than the installed SDK, and also a current
  model a proxy spells its own way: a dotted version
  (`claude-sonnet-4.5`, `anthropic/claude-sonnet-4.5`,
  `claude-haiku-4.5`) or an alias with no version
  (`claude-sonnet-latest`). On a current model that costs a 400 naming
  a lower cap until a max output is set, and a temperature dropped with
  only a warning, though the model takes one; 7.1's
  [Implementation notes](./01-sdk-v7-abort-contract.md#implementation-notes)
  have the figures. Corrected in 7.1's closing review, where planning
  had taken the case for a newer family only; the decision stands
  (developer R1: A, 2026-12-03). **Handed to this slice:** it owns the
  adapter table, so it decides how the app learns that an id has no
  row, which 7.11's form reads for an unrecognised id's temperature
  ([A model that takes no temperature](./11-profiles-model-settings-form.md#open-questions)).
  One route to weigh: look the row up under a normalised id while
  sending the user's id, which needs a wrapper, since the adapter keys
  the lookup and the sent `model` on one `modelId`
  (`dist/index.js:4971,5183`). Whatever the route, an id with no row
  still gets no max output from the app.
- **Which models take no temperature** (for
  [Slice 7.11](./11-profiles-model-settings-form.md)'s open question on
  it). 4.0.113 marks every Claude 5.x model and Opus 4.7 and 4.8
  `sampling: false` and drops a set temperature with only a warning;
  the developer wants the form to show it. The signal is the adapter's
  table, which this slice owns: whether it goes out as a capability, a
  `lib/ai` helper, or not at all is settled with 7.11.
- **Claude 5.x can't turn thinking off** (found at Slice 7.1's
  planning, 2026-12-03). 4.0.113 marks these models as refusing a
  disabled thinking setting and sends `thinking: { type: 'between_tools' }`,
  its lowest setting, with only a warning (`dist/index.js:5133-5141`);
  a budget becomes `adaptive` (`:5151-5157`). So a stored `none` can't
  go out as no reasoning on them. How the level clamp and the form
  present that, and whether the capability hint counts it as reasoning
  sent (C5), is this slice's. 7.1 pins the current mapping in
  `request-shape.test.ts`. Two canon sentences assume a budget model
  and are false on these ids, where a budget sends the max output alone
  as `max_tokens` (`request-shape.test.ts:519`):
  [Cut-off replies](../../../../generation-pipeline.md#cut-off-replies)'
  "(Anthropic's adds the thinking budget)" and parked's
  [A window cut with thinking on can read as max output](../../../../parked.md#a-window-cut-with-thinking-on-can-read-as-max-output)
  ("max output plus the budget"). Dormant until this slice's levels
  write `thinking` (found in 7.1's closing review). **Corrected and
  settled at planning (2026-12-09).** The lines above serve the
  `providerOptions.anthropic.thinking` route this slice removes. Through
  v7's top-level `reasoning` option, `none` sends
  `thinking: { type: 'between_tools' }` on `claude-sonnet-5-5` alone,
  `output_config.effort: 'low'` with no thinking field on
  `claude-opus-5-5` and the `claude-fable-5`, `-5-1` and `-5-2` rows,
  and `thinking: { type: 'disabled' }` on every other row, the generic
  and legacy rows included (`dist/index.js:6803-6822`). Settled
  (developer, 2026-12-09): no clamp, so the level goes out as stored
  and the adapter maps it; the hint counts any level set, `none`
  included; and the two canon sentences now name a model that takes a
  thinking budget.
- **Keep the no-finish wrap** (from Slice 7.1's planning, 2026-12-03).
  On v7, `@ai-sdk/openai-compatible` fails a stream that closes with no
  `finish_reason` (an error part and an `error` finish), so 7.1 wraps
  the openai-compatible model in `providers.ts` with
  `noFinishSignalMiddleware` (`lib/ai/reply-cut-off.ts`), which reads it
  as `interrupted`, as canon's Cut-off replies requires. When this slice
  rewrites the adapter switch, the wrap stays on that wire. Of the new
  wires, `@ai-sdk/openai` and `@ai-sdk/google` report `interrupted`
  themselves. Settled at planning (2026-12-09): OpenRouter's no-finish
  stream ends with an `other` finish and no error part, which
  `replyStopOf` already reads as `interrupted`
  (`lib/ai/reply-cut-off.ts`), so OpenRouter takes no wrap; the wrap
  stays on the three types built on `@ai-sdk/openai-compatible`.
- **Which levels each API accepts.** The adapters pass `none`, `xhigh`
  and `max` through, and only a call shows whether a service takes
  them. The manual turns record it (Tests); a per-type ceiling, if one
  is needed, belongs in the clamp `lib/ai/reasoning.ts` ports.
  **Corrected and settled at planning (2026-12-09).** Only the Chat
  Completions types pass every level: the OpenAI-compatible family
  sends `reasoning_effort` as stored, and OpenRouter `reasoning.effort`.
  The OpenAI, Anthropic and Google adapters map a level the model
  doesn't take to the nearest one it does, with a warning (OpenAI per
  its model catalog, sending nothing for an id it doesn't take as a
  reasoning model; Google per model), so a manual turn can show a
  refusal only on the types that pass the level. No clamp is ported
  (the vocabulary module above), so a per-type ceiling, if one is
  needed, changes what goes out.
- **The budgets, as read in the package sources at planning (unrun).**
  `@ai-sdk/provider-utils` 5.0.87 `mapReasoningToProviderBudget` sets a
  budget of the model's max output times 2, 10, 30, 60, 90 or 95 % for
  `minimal` through `max`, at least 1,024 tokens. `@ai-sdk/anthropic`
  4.0.113 sends `max_tokens` as max output plus the budget, cut to a
  known model's ceiling, so at `max` the visible reply keeps about 5 %
  of a known model's ceiling; an adaptive model takes
  `output_config.effort` and no budget, and `none` on a model that can't
  turn thinking off becomes the lowest setting. `@ai-sdk/google`
  4.0.130 sets `thinkingBudget` or `thinkingLevel` and leaves
  `maxOutputTokens` as the call set it. The first task replaces this
  reading with what the tests show. **Corrected at planning
  (2026-12-09), measured by the first task.** Anthropic's budget is a
  share of the adapter table's max output for the row, not the
  profile's, and `max_tokens` is the profile's max output (else the
  row's) plus that budget, cut only on a known row. Google's budget is a
  share of a fixed 65,536, capped at 24,576 (32,768 on
  `gemini-2.5-pro`), so `high`, `xhigh` and `max` send one budget and a
  budget ignores `maxOutputTokens`; a Gemini 3 model takes a level,
  `none` mapping to its lowest and `xhigh` and `max` to `high`. The
  figures are in [Implementation notes](#implementation-notes).

## Implementation notes

**Reasoning levels on the wire.** The first task's fact, read off the
real adapters by `lib/ai/reasoning-wire.test.ts`, which pins every
figure below: each model built through `createProviderModel`, the level
set through `buildCallSettings` with the model's capability unknown. It
replaces the planning reading of the budgets under
[Open questions](#open-questions).

Anthropic (`@ai-sdk/anthropic` 4.0.113). On a budget row,
`budget_tokens` is a share of the row's own max output, never the
profile's (2, 10, 30, 60, 90 and 95 % from `minimal` to `max`, at least
1,024), and `max_tokens` is the max output (the row's when the profile
sets none) plus the budget, cut to the row's ceiling only on a model
the adapter knows (listed, or matching a listed family, as
`anthropic/claude-sonnet-4-5` does). An adaptive row sends the level as
`output_config.effort` beside
`thinking: { type: 'adaptive', display: 'summarized' }` and no budget,
so `max_tokens` is the max output alone; `minimal` goes out as `low`,
and `xhigh` as `high` on a row that lacks it. `none` sends
`thinking: { type: 'disabled' }` and leaves `max_tokens` alone on the
four rows in the tables.

`claude-sonnet-4-5`, a listed budget row (64,000):

| Level     | `thinking`             | `max_tokens`, no max output | `max_tokens`, max output 1,000 |
| --------- | ---------------------- | --------------------------- | ------------------------------ |
| `none`    | disabled               | 64,000                      | 1,000                          |
| `minimal` | enabled, budget 1,280  | 64,000                      | 2,280                          |
| `low`     | enabled, budget 6,400  | 64,000                      | 7,400                          |
| `medium`  | enabled, budget 19,200 | 64,000                      | 20,200                         |
| `high`    | enabled, budget 38,400 | 64,000                      | 39,400                         |
| `xhigh`   | enabled, budget 57,600 | 64,000                      | 58,600                         |
| `max`     | enabled, budget 60,800 | 64,000                      | 61,800                         |

`claude-sonnet-4-6`, a listed adaptive row (128,000, no `xhigh`), and
`claude-sonnet-9-9`, a `claude-` id the adapter doesn't list, which
takes the generic row (adaptive, `xhigh` kept, 128,000 with no
ceiling). Both send `max_tokens` 128,000 with no max output and 1,000
at a max output of 1,000, on every level:

| Level     | `claude-sonnet-4-6` | `claude-sonnet-9-9` |
| --------- | ------------------- | ------------------- |
| `none`    | disabled            | disabled            |
| `minimal` | effort `low`        | effort `low`        |
| `low`     | effort `low`        | effort `low`        |
| `medium`  | effort `medium`     | effort `medium`     |
| `high`    | effort `high`       | effort `high`       |
| `xhigh`   | effort `high`       | effort `xhigh`      |
| `max`     | effort `max`        | effort `max`        |

So the unlisted `claude-` id gets no figure of the app's own (7.1's
ruling): 128,000 goes out unless the profile sets a max output.

`my-anthropic-proxy-model`, an id with no `claude-` in it, which takes
the legacy row (budget thinking over 4,096, no ceiling):

| Level     | `thinking`            | `max_tokens`, no max output | `max_tokens`, max output 1,000 |
| --------- | --------------------- | --------------------------- | ------------------------------ |
| `none`    | disabled              | 4,096                       | 1,000                          |
| `minimal` | enabled, budget 1,024 | 5,120                       | 2,024                          |
| `low`     | enabled, budget 1,024 | 5,120                       | 2,024                          |
| `medium`  | enabled, budget 1,229 | 5,325                       | 2,229                          |
| `high`    | enabled, budget 2,458 | 6,554                       | 3,458                          |
| `xhigh`   | enabled, budget 3,686 | 7,782                       | 4,686                          |
| `max`     | enabled, budget 3,891 | 7,987                       | 4,891                          |

A row that can't turn thinking off sends `none` as its lowest setting:
`claude-sonnet-5-5` as `thinking: { type: 'between_tools' }`, and
`claude-opus-5-5` as `output_config.effort: 'low'` with no thinking
field (the `claude-fable-5` rows share Opus 5.5's thinking settings in
the adapter's table). The test pins the Sonnet 5.5 and Opus 5.5 rows.

Google (`@ai-sdk/google` 4.0.130), at a max output of 1,000. A budget
model's `thinkingBudget` is a share of a fixed 65,536, capped per model
(24,576 on `gemini-2.5-flash`), so it ignores the max output, and
`high`, `xhigh` and `max` send one body. A level model takes
`thinkingLevel`, the nearest level it lists. `maxOutputTokens` goes out
as set, 1,000 on every row, and `includeThoughts: true` goes beside
every level but `none`.

| Level     | `gemini-2.5-flash` `thinkingBudget` | `gemini-3-flash-preview` `thinkingLevel` |
| --------- | ----------------------------------- | ---------------------------------------- |
| `none`    | 0                                   | `minimal`                                |
| `minimal` | 1,311                               | `minimal`                                |
| `low`     | 6,554                               | `low`                                    |
| `medium`  | 19,661                              | `medium`                                 |
| `high`    | 24,576                              | `high`                                   |
| `xhigh`   | 24,576                              | `high`                                   |
| `max`     | 24,576                              | `high`                                   |

OpenAI (`@ai-sdk/openai` 4.0.128, the Responses API). The adapter maps
the level onto the efforts the model's catalog row lists, with a
warning, and sends `reasoning.summary: 'detailed'` beside it. A model
it doesn't take as a reasoning model (`gpt-4o`) gets no `reasoning`
field at all.

| Level     | `o3` `reasoning.effort` | `gpt-5` `reasoning.effort` |
| --------- | ----------------------- | -------------------------- |
| `none`    | `low`                   | `minimal`                  |
| `minimal` | `low`                   | `minimal`                  |
| `low`     | `low`                   | `low`                      |
| `medium`  | `medium`                | `medium`                   |
| `high`    | `high`                  | `high`                     |
| `xhigh`   | `high`                  | `high`                     |
| `max`     | `high`                  | `high`                     |

The carriers send every level as stored: the Chat Completions family
(NanoGPT, NVIDIA NIM, OpenAI-compatible) as `reasoning_effort`, and
OpenRouter as `reasoning.effort` through its own provider option, since
its adapter reads no top-level `reasoning`. Only a call shows whether a
service takes `none`, `xhigh` or `max` there.

**Package versions.** 7.1 installed `ai` 7.0.188 and `@ai-sdk/openai`
4.0.128, where this doc read 7.0.187 and 4.0.127; the other five
packages match. The claims this doc makes about those two packages
(v7's top-level `reasoning` option reaching each adapter,
`extractReasoningMiddleware`, `include.requestBody`, the Responses API
as `createOpenAI`'s default route, and `reasoning.encrypted_content`
asked for under `store: false` on a reasoning model) were re-read
against the installed sources at planning (2026-12-09), and none moved.
The readings the tables above correct were wrong for the versions this
doc read as well; no upgrade moved them.

**Planning decisions (2026-12-09).**

- **The reasoning level goes out as stored.** The only wire rules are
  canon's: unset sends no field, and neither does any level on a model
  whose `reasoning` capability resolves `false`. Master's clamp is not
  ported, nor its `ENFORCED_REASONING_FLOOR`: on the wire it would have
  sent `none` for an unsupported model and lifted a NanoGPT `:thinking`
  id's `none` to `medium`, against canon. `lib/ai/reasoning.ts` exports
  the capability (`enforced`, `supported`, `unsupported`) for 7.11's
  form instead (developer, 2026-12-09).
- **An id with no Anthropic row is looked up as sent.** No normalising
  wrapper and no helper: `getModelCapabilities(id)` in
  `@ai-sdk/anthropic/internal` (not stable API) gives `isKnownModel` and
  `rejectsSamplingParameters` (true where the row's `sampling` is
  `false` or `"unknown"`), and the raw value (`true`, `false`,
  `"unknown"`, or a `{ condition: … }` object on the rows that take
  sampling only without thinking) is
  `getAnthropicLanguageModelEntry(id).capabilities.language.sampling.temperature`
  from the same entry point; any thinking type drops temperature and
  topP, and those rows keep them only with reasoning off;
  OpenAI drops both on its reasoning models. 7.11's open question on a
  model that takes no temperature carries the three (developer,
  2026-12-09).
- **OpenRouter goes through `createOpenRouter(...).chat(modelId)`**:
  calling the provider as a function routes
  `openai/gpt-3.5-turbo-instruct` to `/completions`.
- **The sent schema rewrites `oneOf` as `anyOf`.** Zod writes a
  discriminated union as `oneOf` (the wizard's cast), OpenAI's strict
  mode takes `anyOf` only, and a discriminator keeps the members
  disjoint, so both accept the same values.
- **Responses reserves `store` and `include` too**, so a custom JSON
  value can't undo R16's `store: false` or drop the
  `reasoning.encrypted_content` a tool step's replay needs.
- **OpenAI is unproven on the wire**: no key for the manual turn
  (developer, 2026-12-09); the unit tests over its real adapter stand.

**Decisions during the run.**

- **Only the strict wires get the converted schema.** `strict` stays
  `true` on OpenAI, OpenRouter and the OpenAI-compatible family, and
  the conversion runs on those types alone; Anthropic and Google (and
  the stub) get the schema as Zod writes it, where planning had
  [the nullable conversion](#native-structured-output-r2) on every
  type.
  Converted, a schema holds no optional property, so Anthropic's
  adapter, which sends a schema with more than ten optional properties
  through its JSON tool, would send every one through
  `output_config.format`, and the converted fallback classifier and
  periodic-pass schemas carry 18 to 39 union-typed properties, past the
  16 Anthropic's structured outputs document for a request (read from
  the docs, no call made). That Gemini takes the unconverted schema is
  unverified: no Google `force-on` call has run, and the schemas it gets
  carry `oneOf`, `default` and `pattern`; the settling calls are
  [7.11's](./11-profiles-model-settings-form.md#open-questions). The
  null removal stays on every type, harmless on the
  unconverted path (developer, 2026-12-13). Left open: an OpenRouter
  `anthropic/` id under `force-on` still gets the converted schema, and
  may meet Anthropic's union limit after OpenRouter's translation;
  unverified, filed to
  [triage](../../../triage.md).
- **Two shapes pass the conversion without its strict form.** A
  `z.looseObject` keeps its `additionalProperties: {}`, and a root union
  stays a root `anyOf` (its members converted); OpenAI's strict mode
  refuses both. No production reply schema has either, so
  `nativeJsonSchema` doesn't handle them.
- **An empty model id isn't `unsupported`.** Master's reasoning
  capability read an empty id as `unsupported`; `reasoningCapabilityOf`
  reads only the flag and NanoGPT's thinking suffix, so an empty id is
  `supported` unless its flag reads `false`, as the planning rule above
  implies.
- **OpenRouter's stream cancel is patched locally.**
  `@openrouter/ai-sdk-provider` 3.1.0's `withStreamErrorHandling` calls
  `reader.cancel(reason)` in its `cancel` and drops the promise, which
  rejects when a stream is cancelled after the fetch body errored on
  abort, so every mid-stream OpenRouter cancel logged
  `app.unhandled_rejection`. `patches/@openrouter__ai-sdk-provider.patch`
  adds `.catch(() => {})` there, in `dist/index.js` and
  `dist/internal/index.js`. An in-app guard on the OpenRouter branch and
  a test asserting the one leaked `AbortError` were the other two
  options, not taken. Drop the patch once upstream handles that promise;
  until then a bump of the package fails at patch-apply (developer).
- **An event-stream refusal keeps its status in the call log.**
  `createFetchWithCapture` reads a non-2xx `text/event-stream` reply
  before handing it on and records it `streamed: false`
  ([observability.md → Streaming](../../../../observability.md#streaming)):
  read in the background, the refused phase's abort cut the read and
  the call log lost the status. The bug predates this slice; it is on
  main (developer).
- **Google's reserved custom JSON paths stay camelCase.** As
  [Custom JSON](#custom-json-c5) writes them, since custom JSON keys use
  each wire's own names
  ([`patterns/model-settings.md` → Fields](../../../../ui/patterns/model-settings.md#fields)).
  A snake_case Gemini key (`system_instruction`,
  `generation_config.max_output_tokens`) passes the reserved paths and
  goes out beside the adapter's camelCase field; how Gemini treats the
  duplicate is unverified. Filed to [triage](../../../triage.md) for
  7.11's warning (developer, 2026-12-13).

### Manual turns per hosted type

Run on 2026-12-13 in the desktop dev app on dev slot 1 (Electron on
`electron/dist/main.js` over `pnpm web`, with the arguments
`pnpm desktop` gives a worker slot), on the seeded
`The Veilstone Courier`. Each provider was added through the add step
and wired through the interim picker. Its key, the custom header, the
reasoning level and the custom JSON were set in the slot's database
with the app closed, since the form is 7.11's; each key was read from
its file and never recorded. Captured calls were read from the
renderer's diagnostics store, since the Diagnostics Hub has no call log
yet; every auth header in them read `***`. OpenRouter's and NanoGPT's
calls ran with a max output of 2,048, set in the database, except
OpenRouter's first `none` turn without the `provider` pin and both
force-on structured calls, which went out with no `max_tokens`.

The plan's Google model, `gemini-2.5-flash`, is closed to new users: its
call answered "This model models/gemini-2.5-flash is no longer available
to new users", and so did `gemini-2.5-flash-lite`, the developer's first
replacement (404 `NOT_FOUND`), though the catalog lists both. The Google
row therefore ran on `gemini-3.5-flash-lite`, the developer's second
choice (developer, 2026-12-13). The Anthropic key first read 401
(`invalid x-api-key`); the developer replaced it and the row ran on the
new one.

| Type       | Model id                                             | What the captured call showed                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `none`                                                                                                                                  | `max`                                                                                                                                                                                   |
| ---------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anthropic  | `claude-haiku-4-5-20251001`                          | `api.anthropic.com/v1/messages`, `x-api-key: ***`, `x-aventuras-probe: ***`, `anthropic-version` and `anthropic-dangerous-direct-browser-access: true`; `thinking: {type: 'disabled'}` for `none`, `thinking: {type: 'enabled', budget_tokens: 60800}` for `max` (the 95 % share of the 64,000 row), `max_tokens` 64,000 on both; `metadata.user_id` `aventuras-manual-7-6`.                                                                                                         | accepted (200)                                                                                                                          | accepted (200), 16,890 thinking tokens                                                                                                                                                  |
| Google     | `gemini-3.5-flash-lite`                              | `generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse`, `x-goog-api-key: ***`; `generationConfig.thinkingConfig.thinkingLevel` `minimal` for `none` and `high` with `includeThoughts: true` for `max`, as the Google table above has for a level model; `topK: 40` beside them; `safetySettings` five entries at `BLOCK_NONE`, `HARM_CATEGORY_CIVIC_INTEGRITY` among them.                                                            | accepted (200)                                                                                                                          | accepted (200), 1,634 thought tokens on the narrative call                                                                                                                              |
| OpenRouter | `anthropic/claude-sonnet-4.5`                        | `openrouter.ai/api/v1/chat/completions`, `authorization: ***`, `http-referer: https://github.com/AventurasTeam`, `x-openrouter-title: Aventuras`; `reasoning.effort` `none`, then `max`; `stream_options.include_usage: true`; `user: aventuras-manual-7-6` sent. The `provider` pin `order: ["Anthropic"]` with `allow_fallbacks: false` (and again as `"anthropic"`) answered 404 on this account, so the turns below ran without it; the pin itself reached the wire in the body. | accepted (200), no reasoning tokens                                                                                                     | accepted (200), 454 reasoning tokens on the narrative call                                                                                                                              |
| NanoGPT    | `tencent/hy4-flash`, `inception/mercury-2.5-preview` | `nano-gpt.com/api/v1/chat/completions`, `authorization: ***`; `reasoning_effort` `none`, then `max`; `seed: 7`; `stream_options.include_usage: true`; `max_tokens` the profile's 2,048 and never the custom JSON's 5.                                                                                                                                                                                                                                                                | accepted (200) on both                                                                                                                  | refused (400: "Tencent Hy4 Flash does not support reasoning_effort."; and on Mercury, "Invalid value for reasoning_effort ... \"max\". Supported values are: none, low, medium, high.") |
| NVIDIA NIM | `nvidia/nemotron-3.5-lightning-30b-a3b`              | `integrate.api.nvidia.com/v1/chat/completions`, `authorization: ***`; `reasoning_effort` `none`, then `max`; `seed: 7`; `stream_options.include_usage: true`.                                                                                                                                                                                                                                                                                                                        | accepted (200), no reasoning tokens; the committed `ai_reply` opened with a raw `<state>` block, nemotron breaking the piggyback format | accepted (200), 532 reasoning tokens on the narrative call and 26,643 on the next classifier call                                                                                       |
| OpenAI     | —                                                    | Not run: no key (developer, 2026-12-09), so this criterion stays open for it                                                                                                                                                                                                                                                                                                                                                                                                         | —                                                                                                                                       | —                                                                                                                                                                                       |

- **The custom header** (Anthropic): `x-aventuras-probe` captured as
  `***` on both turns, each answered 200.
- **OpenRouter's cache read**, the check that keeps the cache marker on
  OpenRouter's `anthropic/` ids: `anthropic/claude-sonnet-4.5`,
  system prefix 9,283 characters, the same on both calls and marked
  with `cache_control`; the first call wrote 2,134 tokens, the second
  read 2,134. Kept. The calls ran without the `provider` pin (it
  answered 404, its routing listing only `amazon-bedrock` endpoints), so
  Amazon Bedrock served the cache read, not Anthropic's own API, and the
  seeded system prefix (1,530 characters, under Anthropic's
  1,024-token minimum) was lengthened for this check by a 7,786
  character setting in the story's definition, restored afterwards.
- **Force-on through OpenRouter on `openai/gpt-5-mini`:**
  `response_format` `json_schema` with `strict: true`, answered 200 on
  both structured calls; the turn committed with no refusal of a schema
  keyword.
- **Google:** `HARM_CATEGORY_CIVIC_INTEGRITY` accepted (the `none` turn
  answered 200 with it in the body), so the five categories stay. With
  `maxOutput` 256 and `low`: `maxOutputTokens: 256` and
  `thinkingLevel: 'low'` with `includeThoughts: true` sent, finish
  `MAX_TOKENS`, 252 output tokens, and the prose committed whole, the
  cut falling inside its trailing state block (a
  `provider.reply_cut_off` log, outcome `in-block`, no `cutOff` mark),
  not as a failure. No thoughts were spent on either `low`/256 call
  (narrative and classifier; `totalTokenCount` equals prompt plus
  output), so whether Gemini counts thoughts against `maxOutputTokens`
  went unexercised on this level model as on budget ones. One
  `streamGenerateContent` call per narrative reply on every Google
  turn: no `CONTINUATION` follow-up seen.
- **NanoGPT:** chat on `nano-gpt.com/api/v1` answered 200; the
  reserved `max_tokens` dropped, logged at debug.
  `qwen/qwen3.6-35b-a3b:thinking` with `none`: 200 with 0 reasoning
  tokens reported (whether NanoGPT reports them for this id is
  unchecked), so the level going out as stored, never lifted to
  `medium`, stands.
- **NVIDIA NIM in the packaged app** (`pnpm build:desktop:linux`,
  `app://bundle`): `nvidia/nemotron-3.5-lightning-30b-a3b`, 2026-12-13,
  the turn committed with a new `ai_reply` and no `systemFailure`. No
  prefilled think tag seen on either dev turn.
