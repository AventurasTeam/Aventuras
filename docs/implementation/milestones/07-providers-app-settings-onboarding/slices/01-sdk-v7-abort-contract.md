# Slice 7.1 — AI SDK v7 and the call's abort contract

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** none.
- **Blocks:** [Slice 7.6](./06-provider-adapters.md) (its adapters are
  built on v7) and
  [Slice 7.12](./12-provider-embedding-embedder-block.md) (it rebuilds
  the embed call this slice moves to v7).
- **Contracts:** lays the base
  [C5](../milestone.md#c5--model-settings-on-the-wire) builds on. Three
  of C5's bullets are this slice's own: a profile's `timeout` bounds one
  attempt; the sent body is kept on structured calls and tool steps; one
  abort signal reaches the SDK, and a native shim covers what v7 merges
  or calls on its own. Migrates `lib/ai/providers.ts`,
  `lib/ai/generate.ts` and `lib/ai/embedding.ts` before 7.6 and 7.12
  rewrite them ([C11](../milestone.md#c11--shared-files)). Removes the
  parked v7 entry ([C12](../milestone.md#c12--canon-and-flips)).
- **Gated by C12:** no. The whole slice starts at once.
- **Shares files (C11).** Different lines in each; the second to land
  rebases:
  - with [Slice 7.15](./15-run-settings-leave-rule.md), unordered:
    `lib/pipeline/definitions/per-turn.ts` (this slice its stream
    aliases, 7.15 its settings read), `periodic-classifier.ts` (this
    slice its `lastError` writers), and `lib/ai/generate.ts`, where 7.15
    changes `prepareGeneration`. C11 and 7.15's doc also pair
    `lib/pipeline/runtime/orchestrator.ts` and `lib/pipeline/types.ts`
    with this slice; its bare-error change sits in
    `periodic-classifier.ts` alone, so it edits neither;
  - with [Slice 7.3](./03-settings-write-layer.md), unordered:
    `per-turn.ts`, where 7.3 removes the capability read (R19);
  - with [Slice 7.6](./06-provider-adapters.md) and
    [Slice 7.12](./12-provider-embedding-embedder-block.md), in order:
    `providers.ts` and `generate.ts` (7.6 rewrites the adapter switch),
    `embedding.ts` (7.12 rebuilds the embed path), and
    `lib/db/app-settings/model-settings-schema.ts`, whose shape is
    7.6's and whose stale `timeout` comment is this slice's.
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md):
  `lib/ai/tool-step.test.ts`, where 7c.5 adds a carried-history case
  and edits no line of `tool-step.ts`. With
  [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md):
  `periodic-classifier.ts` (this slice its `lastError` writers, its
  imports and the structured call in the pass body, 7c.6 the pass
  body, the import block and `readKnownHappenings`),
  `lib/ai/context-window.ts` (this slice one literal and two `case`
  labels, 7c.6 `countStructuredPrompt`), `lib/ai/window-check.test.ts`
  (this slice a test fake and a call's `instructions`, 7c.6 its parity
  cases) and `lib/ai/index.ts`.
  With
  [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md):
  `chapter-close-metadata-call.test.ts`, where this slice pins its bound
  cases and 7c.7 parameterises the call they drive, and the `blockedBy`
  literals 7c.7 widens in `per-turn.ts` and `periodic-classifier.ts`.
  With
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md):
  `lib/ai/window-check.test.ts`, where it adds a parity case, and
  `lib/ai/index.ts`. This slice runs `window-check.test.ts` as its SDK
  regression net, so a red parity case there after the bump is this
  slice's to fix. The second to land keeps the other's lines (the last
  Acceptance criteria bullet).
- **Size:** about 18 tasks: 16 at the milestone's planning (migration
  11, timeouts 4, `lastError` 1), and the native abort shim this doc
  adds, with its emulation test.

## Goal

The app runs on AI SDK v7 on Android, in the web export, in the Electron
renderer and in the Node-side scripts and specs, and every structured
call and tool step is bounded per attempt, so an attempt that times out
retries instead of ending the call. This slice delivers the package
move and its migration, a native shim for the two abort APIs v7 calls
that React Native's `AbortSignal` lacks, the per-attempt timeout rule,
and bare causes in `classifier_status.lastError`. The SDK move and the
timeouts ride together because v7 changes how the SDK takes an abort
signal, and the timeout work changes how the app composes one.

## Background

The app is on `ai` 6.0.193, `@ai-sdk/anthropic` 3.0.81 and
`@ai-sdk/openai-compatible` 2.0.49 (`package.json:64-65,91`). v7's
packages are ESM-only, rename options and result fields behind
deprecated aliases, leave the request body out of a result unless asked,
and merge abort signals with `AbortSignal.any`. React Native installs
`abort-controller` 3.0.0 as the global `AbortController` and
`AbortSignal` (`node_modules/react-native/Libraries/Core/setUpXHR.js:38-43`),
which has neither `AbortSignal.any` nor `throwIfAborted`, and v7 calls
both on Android on paths the app runs: every narrative stream, and every
tool call that fails to parse. Canon already states the per-attempt rule
and the bare `lastError`; the code still bounds a whole structured call
or tool-step run at ten minutes
(`lib/ai/call-timeout.ts:6`, `lib/pipeline/bounded-structured-call.ts:41-42`,
`lib/ai/tool-step.ts:228-243`), so a first attempt that times out never
gets its retry, and two of the three `lastError` writers add a
`classifier: ` prefix (`lib/pipeline/definitions/periodic-classifier.ts:393-411`).

## Required reading

- [milestone.md → C5 — Model settings on the wire](../milestone.md#c5--model-settings-on-the-wire)
  (its timeouts and one-signal bullets)
- [milestone.md → C11 — Shared files](../milestone.md#c11--shared-files)
  and [C12 — Canon and flips](../milestone.md#c12--canon-and-flips)
- [milestone.md → Definition of done](../milestone.md#definition-of-done)
  (its "v7 everywhere" bullet) and
  [Open questions](../milestone.md#open-questions) (the facts 7.1's
  first task settles)
- [generation-pipeline.md → Two retry tiers, both at phase level](../../../../generation-pipeline.md#two-retry-tiers-both-at-phase-level)
  (the per-attempt rule, `ATTEMPT_TIMEOUT_DEFAULT_MS`, the timeout's
  detail, and the stream that expires)
- [generation-pipeline.md → Cut-off replies](../../../../generation-pipeline.md#cut-off-replies)
  (the figure `sentMaxOutput` must keep reading)
- [generation-pipeline.md → User cancel = abort (no error path)](../../../../generation-pipeline.md#user-cancel--abort-no-error-path)
- [classifier.md → Status block](../../../../memory/classifier.md#status-block)
  and [Failure policy](../../../../memory/classifier.md#failure-policy)
  (bare `lastError`; the pass's per-attempt bound)
- [chapter-close.md → When a task stops](../../../../memory/chapter-close.md#when-a-task-stops)
  (the boundary, metadata and tool-step calls, and the cut-off retry's
  fresh attempts)
- [data-model.md → App settings storage](../../../../data-model.md#app-settings-storage)
  (`ModelSettings.timeout`) and
  [Entry metadata shape](../../../../data-model.md#entry-metadata-shape)
  (token figures read from raw usage, never a fabricated 0)
- [architecture.md → Truncation cross-check](../../../../architecture.md#truncation-cross-check)
  (`includeUsage` on the openai-compatible adapter)
- [tech-stack.md → 5. Vercel AI SDK](../../../../tech-stack.md#5-vercel-ai-sdk)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure)
  (`@ai-sdk/*` stays inside `lib/ai`)
- [testing.md → Mock LLM](../../../../testing.md#mock-llm),
  [Real-provider checks](../../../../testing.md#real-provider-checks) and
  [Launch modes](../../../../testing.md#launch-modes) (E2E runs the
  `build:web` output)
- [dev-environment.md → Slot-aware commands](../../../../dev-environment.md#slot-aware-commands)
  (`pnpm dev:android` and the slot's mock, for the Android turn)
- [Hermes lacks some recent builtins](../../../lessons-learned/hermes-missing-builtins.md#hermes-lacks-some-recent-builtins)

## Scope: in

### First task: the packages, and what each target needs from them

- **Install** `ai@^7`, `@ai-sdk/anthropic@^4`,
  `@ai-sdk/openai-compatible@^3` (its v7 line is 3.x; there is no 4.x),
  and the three 7.6 wires later: `@ai-sdk/openai@^4`, `@ai-sdk/google@^4`
  and `@openrouter/ai-sdk-provider@^3.1`. Edit the ranges and run a plain
  `pnpm install`, then diff the lockfile's resolved versions against
  `HEAD`, so only the SDK's graph moves. None of the six carries a native
  module, so the Android dev client needs no rebuild.
- **Prove each package loads** where it will run, and record the result
  in Implementation notes:
  - Metro on an Android dev client;
  - the Expo web export (`pnpm build:web`);
  - the Electron renderer (`pnpm desktop`, and the E2E suite in both
    modes, which loads the web export);
  - `tsx` (`pnpm mock`, `pnpm probe:classifier`, `pnpm probe:close`) and
    Playwright (`pnpm test:e2e`), which reach the ESM-only packages from
    this CommonJS package through Node 24's `require(esm)`.

  The three packages nothing imports yet need a temporary module that
  imports each and builds a provider, removed before the PR.

- **The facts the milestone leaves to this task**
  ([Open questions](../milestone.md#open-questions)): every package
  loads as above; the sent request body is still readable (see The
  migration); a stream still ends cleanly on abort, with an `abort` part
  and no throw, which `per-turn.ts:263-266` relies on (read in `ai`
  7.0.187's `dist/index.js:6000-6016`, not run).
- **A fourth, found while writing this doc: the runtime APIs v7 calls
  that React Native's globals lack.** Scan the shipped dists of all six
  packages for more. Two are known, read in the package source and not
  run on a device:
  - `AbortSignal.any`. v7's `mergeAbortSignals` calls it whenever it
    holds two signals (`dist/default-stop-condition-*.js:1995-1997`), and
    `streamText` always merges the call's signal with a stream-retry
    controller of its own (`dist/index.js:6486-6487`). The narrative
    always passes the run's signal, so every narrative stream on Android
    would throw.
  - `AbortSignal.prototype.throwIfAborted`. `parseToolCall` calls it on
    the call's signal whenever a tool call fails to parse, and on the
    repair path (`dist/default-stop-condition-*.js:2715,2750`), so a
    close's tool step holding an invalid call would reject with a
    `TypeError` on Android instead of returning the call as invalid.
    `@ai-sdk/google` and `@openrouter/ai-sdk-provider` call it too, but
    only on paths the app never builds (C5).

### The native abort shim

- **`lib/polyfills` installs `AbortSignal.any` and
  `AbortSignal.prototype.throwIfAborted` when they are absent**, so the
  web, Electron and Node keep their own. It is built from a controller,
  since abort-controller 3 can't construct a signal directly and drops an
  abort's reason (`lib/abort.ts:1-2`). `any` aborts on the first source
  that aborts, and at once on one already aborted. `throwIfAborted`
  throws the signal's reason, or an error named `AbortError` when it has
  none, which on abort-controller 3 is always. App code doesn't call
  either; `boundedSignal` stays the app's own tool.
- **The one-signal rule stays (C5).** Every `generateText`, `streamText`
  and `embedMany` call gets at most one `abortSignal` and never the SDK's
  `timeout` option, whose milliseconds v7 turns into
  `AbortSignal.timeout`, which the shim doesn't add. A call with two
  reasons to stop composes them with `boundedSignal` first. The rule keeps
  `generateText` and `embedMany` off `AbortSignal.any` altogether; the
  shim covers what `streamText` merges on its own.
- **One retry authority.** `maxRetries: 0` stays in
  `lib/ai/transport/provider-call.ts:6-12`, and `streamRetries`, new in
  v7 and off by default, stays unset, so `callWithRetry` remains the only
  thing that retries a call.

### The migration

- **Middleware `specificationVersion`.** Five `'v3'` literals
  (`lib/ai/generate.ts:192`, `prompt-schema.ts:169,183`,
  `cache-marker.ts:9`, `context-window.ts:294`) move to v7's version or
  drop the field, which v7's middleware type makes optional. The test
  fakes at `model.test.ts:85`, `generate.test.ts:1045` and
  `window-check.test.ts:433` follow.
- **Deprecated aliases**, each moved to its v7 name or kept with a reason
  in Implementation notes:
  - `system` to `instructions`: `promptParams` (`generate.ts:217-220`),
    which the narrative facade and `generateStructured` spread, and
    `tool-step.ts:189`;
  - `onFinish` to `onEnd`: `generate.ts:300`;
  - `fullStream` to `stream`: `per-turn.ts:246`;
  - the top-level `reasoningText`, `request` and `response` to
    `finalStep`: `per-turn.ts:322`, `tool-step.ts:129,139`;
  - `textEmbeddingModel` to `embeddingModel`: `embedding.ts:48`.
- **The sent body, on structured calls and tool steps (C5).**
  `runProviderCall` (`lib/ai/transport/provider-call.ts:6-8`), the one
  `generateText` wrapper both go through, passes
  `include: { requestBody: true }`. v7 defaults the option to false
  (`dist/index.js:1634`) and strips the body (`:2271`), and nothing
  errors when it is gone:
  - on a tool step, `sentMaxOutput` (`tool-step.ts:136-146`) falls back
    to the step's own figure, and a cut under a thinking budget names
    the wrong limit;
  - on a structured call, Slice 7.6's check for an Anthropic JSON-tool
    reply cut at the limit reads the sent body to tell that path, and
    without it such a cut reply would parse and commit as complete.

  `streamText` keeps v7's default: the narrative reads no request body.

- **Token figures.** `tokenFiguresOf` (`lib/ai/usage-figures.ts:28-54`)
  re-checked against v7's `usage.raw` for the three types it reads today:
  openai-compatible's chat usage, and Anthropic 4.x's raw usage on a reply
  and on a stream, whose `cache_read_input_tokens` and
  `cache_creation_input_tokens` must still arrive. v7's `usage` now
  totals a call's steps; the app's calls take one step, so it is that
  step's figure, pinned rather than assumed.
- **Anthropic 4.x behaviour**, pinned by tests through the captured
  fetch for three ids: the stub's `claude-3-haiku-20240307`, a listed
  current model, and a `claude-` id 4.x doesn't recognise. Each pins the
  sent temperature, `max_tokens` with and without a set max output and
  with a thinking budget, `thinking`, force-on's structured path and the
  browser-access header. Read while writing this doc, not run: 4.x drops
  the temperature for an id it doesn't recognise, with only a warning, and
  sends such an id `max_tokens` 128,000 when none is set, where 3.x sent
  4,096 (`@ai-sdk/anthropic` 4.0.113 `dist/index.js:890-935,1062,4977-4999,5181`).
  See [Open questions](#open-questions).
- **System messages.** v7 rejects a `system` message inside `prompt` or
  `messages` by default. None reaches either today: the contract's
  system message is added in middleware, after that check
  (`prompt-schema.ts:135`). Keep it so, and don't set
  `allowSystemInMessages`.
- **The embed call.** `lib/ai/embedding.ts` builds its adapter and calls
  `embedMany` on v7, with `maxParallelCalls` and the
  `openaiCompatible.dimensions` provider option unchanged. Slice 7.12
  rebuilds the path.
- **Test mocks.** `MockLanguageModelV3` (19 uses in 5 test files) stays,
  since `ai/test` still exports it, or moves to `MockLanguageModelV4`;
  Implementation notes say which.

### Per-attempt timeouts

- **`ATTEMPT_TIMEOUT_DEFAULT_MS = 300_000`** in `lib/ai/call-timeout.ts`,
  exported from the `lib/ai` barrel. `CALL_TIMEOUT_DEFAULT_MS`,
  `callTimeoutMs` and `PASS_TIMEOUT_DEFAULT_MS`
  (`periodic-classifier.ts:90`) go. `providerTimeoutDetail` stays the one
  formatter.
- **`generateStructured`** arms `boundedSignal(sig, ms)` inside its call
  function on every attempt, `ms` being the settings' timeout or the
  default; today it arms one only when the settings set a timeout
  (`generate.ts:598-626`). An expiry throws `ProviderTimeoutError`
  carrying `providerTimeoutDetail(target, ms)`.
- **`generateToolStep`** does the same inside its call function. The
  bound `run()` puts over its whole `callWithRetry` (`tool-step.ts:228-243`)
  goes, and with it the `expired` arm of `outcome` (`:275-288`), so an
  aborted run is a cancel. A step cut off or stopped by a filter still
  runs once more as a second `callWithRetry`, whose attempts each get the
  full bound.
- **`classifyProviderError`** returns the timeout's detail; today it
  returns none (`lib/ai/transport/classify-provider-error.ts:277-278`). The
  attempt-1 `recoverable_error` and the terminal failure then both name
  `<target>: timeout after <ms>ms`.
- **`boundedStructuredCall`** (`lib/pipeline/bounded-structured-call.ts:41-62`)
  hands the caller's signal through with no bound of its own, so its
  `aborted` result is a cancel. `structuredCallFailure`
  (`lib/pipeline/call-error.ts:48-79`) loses its `aborted` arm and its
  `timeoutMs` parameter.
- **`streamText` is unchanged:** a set `timeout` bounds the whole
  stream, and unset means no limit.
- **The direct `generateStructured` callers** get the default with no
  work of their own: the piggyback fallback (`per-turn-piggyback.ts:334`),
  suggestion refresh (`suggestion-refresh.ts:129`) and wizard assist
  (`components/wizard/wizard-assist.ts:156`).
- **Node-side users of the removed constants** derive their waits from
  `ATTEMPT_TIMEOUT_DEFAULT_MS` and the attempt budgets (with a provider
  budget of two and a parse budget of two, a structured call makes at
  most three attempts): `e2e/tests/classifier-real-provider.smoke.spec.ts:5,21`,
  `e2e/tests/dataset-chapter.build.spec.ts:7,56` and
  `scripts/classifier-parse-probe.ts:42,341`.
- **The `timeout` doc comment** at
  `lib/db/app-settings/model-settings-schema.ts:11` ("ten minutes")
  states the per-attempt rule. The comment is this slice's: C11 gives
  the file's shape to 7.6, and this slice lands first, by the graph.
  This slice fixes the comments its changes leave stale too, among them
  `call-timeout.ts:5` and `periodic-classifier.ts:89`.

### Bare `lastError`

- `classifier_status.lastError` stores the bare cause at all three
  writers. `onPreflightFailure` (`periodic-classifier.ts:393-396`) and
  `onPhaseException` (`:399-411`) stop adding `classifier: `.
  `structuredCallFailure` turns a provider timeout's
  `classifier: timeout after <ms>ms` into `timeout after <ms>ms` for
  `lastError`; a timeout is the only cause that carries the prefix.
- `PipelineError.detail`, which the reader's system entry shows, keeps
  the prefix. The hooks' types and their callers
  (`lib/pipeline/types.ts:230-231`,
  `lib/pipeline/runtime/orchestrator.ts:441-446,631-637`) don't change.

### Docs this PR edits

- `docs/parked.md`: remove `AI SDK v7 migration` from
  [Code structure (parked)](../../../../parked.md#code-structure-parked)
  (C12). No doc links to it.
- `docs/followups.md`: in
  [Tuning and play testing](../../../../followups.md#tuning-and-play-testing),
  the item "The close's invalid tool calls", its list-repair part. The
  part already names v7's `repairToolCall` and
  `LanguageModelV4ToolCall`; what goes is its v6 framing: the pointer
  to `ai` 6.0.193's `parseToolCall` (`node_modules/ai/dist/index.mjs`)
  becomes one to v7's, and the sentences that the option is
  experimental in v6 and that a v6 to v7 upgrade is wanted go. The hook
  itself is not built here.
- `docs/tech-stack.md`: the `## Decided` lead's list of what is
  installed ("`ai` + `@ai-sdk/anthropic` so far") names what this slice
  installs. R1's prose on provider types and structured output is the
  canon batch's (C12).
- `docs/implementation/lessons-learned/hermes-missing-builtins.md`:
  React Native's `AbortSignal` lacks `any`, `timeout`, `throwIfAborted`
  and an abort's reason; v7 calls the first and third; where the shim
  lives; and how to check a new SDK version, by searching its dist.

## Scope: out

- New provider types, `BUILT_PROVIDER_TYPES`, v7's top-level `reasoning`
  option and the `thinking` field's replacement, the capability hint's
  reasoning read, the chat, Responses and Google raw-usage shapes,
  force-on and `customJson` on the wire, and the system-prefix marker on
  OpenRouter: [Slice 7.6](./06-provider-adapters.md) (C5).
  `buildCallSettings` keeps its Anthropic budget mapping until then;
  nothing writes `thinking` today.
- `fetchModelCatalog`'s signal and its 30 s bound:
  [Slice 7.2](./02-provider-catalogs-cors.md) (C1).
- `getModel` reading the run's snapshot:
  [Slice 7.15](./15-run-settings-leave-rule.md) (C4).
- The provider embed path: token-budget packing, the action id, custom
  headers, the dimension probe:
  [Slice 7.12](./12-provider-embedding-embedder-block.md).
- The redaction set: [Slice 7.3](./03-settings-write-layer.md) (C2).
- The timeout control in the model settings form:
  [Slice 7.11](./11-profiles-model-settings-form.md).
- Reconcile's description-embed timeout, and the rest of the roadmap
  item the bare `lastError` comes from (the classifier status block and
  the reader's failure-toast copy): Milestone 7c. Retrieval's and the
  close's `EMBED_TIMEOUT_MS` stay as they are.
- The close's list-repair hook: its followups item. This slice settles
  only the naming in it.

## Acceptance criteria

- **Packages.** `package.json` holds the six packages at the majors
  above, and the PR body lists the lockfile's version changes against
  `HEAD`, all of them in the SDK's dependency graph.
- **Load proofs.** Implementation notes record, per package and target,
  that it loaded: Metro on Android, `pnpm build:web`, `pnpm desktop`,
  `pnpm mock`, `pnpm probe:classifier`, `pnpm probe:close` and
  `pnpm test:e2e`, plus anything else the scan found and how it was
  handled.
- **Android.** On an Android dev client (a worker slot's AVD serves), a
  turn streams to completion against the mock, and Stop during a second
  turn's stream ends that run as a cancel, as it does on desktop, with
  the streamed text not committed. Recorded in Implementation notes.
- **The emulation test.** A new `lib/ai/hermes-abort.test.ts` (the name
  is the plan's) installs abort-controller 3's classes as the global
  `AbortController` and `AbortSignal`, as React Native does:
  - without the shim, `generateStructured` and a `generateToolStep`
    whose calls are valid complete, through the real SDK over a mock
    model;
  - with the shim, the narrative facade's stream completes, a cancel
    ends it with an `abort` part, and `generateToolStep` returns a
    malformed call in `invalidCalls`;
  - removing the shim turns the stream and the invalid-call cases red.
- **The shim's own test.** `lib/polyfills/abort-signal.test.ts`: on
  abort-controller 3's classes the shim installs both; on Node's own it
  replaces neither; `any` aborts on the first source and at once on one
  already aborted; `throwIfAborted` throws only once aborted.
- **No `'v3'` middleware.** This prints nothing:

  ```sh
  grep -rn "specificationVersion: 'v3'" lib --include=*.ts | grep -v '\.test\.'
  ```

- **Aliases.** Implementation notes list each deprecated alias under The
  migration as moved or kept, with the reason.
- **The sent body.** `lib/ai/transport/provider-call.test.ts` pins that
  `runProviderCall` passes `include: { requestBody: true }`, and, through
  the real openai-compatible adapter over a captured fetch, that its
  result's `request.body` is the body the fetch captured, which a
  structured call's reply then carries. `lib/ai/tool-step.test.ts`'s
  "reads a cut against the max output the request sent, thinking budget
  included" passes on v7. Removing the option turns both files red.
- **Token figures.** `lib/ai/usage-figures.test.ts` pins, through the
  real adapters, Anthropic 4.x's cache figures on a reply and on a
  stream, and openai-compatible's reasoning and cache figures.
- **Anthropic 4.x.** `lib/ai/request-shape.test.ts` (or
  `lib/ai/providers.test.ts`) pins the request for the three ids under
  The migration, and `lib/ai/stub/stub-provider.test.ts` stays green.
- **The stream on v7.** `lib/pipeline/__tests__/narrative-timeout-sdk.test.ts`
  passes: a stalled stream fails as a provider timeout committing
  nothing, and names the error part that came before the stall. In
  `lib/ai/generate.test.ts`, the narrative facade with no `timeout` set
  arms no bound: a stream that outlasts 300,000 ms on fake timers is not
  ended by the app.
- **A timed-out attempt retries** (the milestone's delayed-mock check).
  In `lib/ai/generate.test.ts`, with no timeout set: the first attempt
  stalls, the 300,000 ms bound fires, a second attempt runs, and its
  reply is the result, with one provider timeout in `recoverable` whose
  detail is `classifier: timeout after 300000ms`. Two stalls fail the
  call with that detail. A `timeout` of 30 bounds each attempt at
  30,000 ms. A cancel during an attempt returns `aborted`, never a
  timeout.
- **Tool steps.** In `lib/ai/tool-step.test.ts`: each attempt gets the
  bound; a provider retry gets a whole bound of its own, where "shares
  the bound between a provider retry and the attempt before it" pins the
  opposite today; the cut-off retry's attempts each get a whole bound; a
  story override with no timeout gets 300,000 ms.
- **A pass.** In `lib/pipeline/definitions/periodic-classifier.test.ts`:
  a pass whose first attempt times out and whose second returns lands
  its writes; a pass that times out twice records `lastError`
  `timeout after 300000ms` and fails with `PipelineError.detail`
  `classifier: timeout after 300000ms`.
  `chapter-close-boundary-call.test.ts` and
  `chapter-close-metadata-call.test.ts` pin the per-attempt bound the
  same way.
- **No outer bound.** In `lib/pipeline/call-error.test.ts` and
  `lib/pipeline/bounded-structured-call.test.ts`, `structuredCallFailure`
  has no `aborted` arm, and an aborted call returns `aborted`.
- **Bare `lastError`.** `lib/pipeline/__tests__/preflight-orchestration.test.ts:249,280`,
  `periodic-classifier.test.ts:2863,2904,2947` and
  `e2e/tests/periodic-classifier.spec.ts:621,651` expect the cause with
  no `classifier: ` prefix, and the suites that pin `PipelineError.detail`
  with the prefix still pass.
- **The old constants are gone.** This prints nothing:

  ```sh
  grep -rnE 'CALL_TIMEOUT_DEFAULT_MS|callTimeoutMs|PASS_TIMEOUT_DEFAULT_MS' lib components scripts e2e
  ```

- **Docs.** `docs/parked.md` has no `AI SDK v7 migration` heading;
  `docs/tech-stack.md`'s lead names the installed v7 packages; the
  lessons-learned entry covers the abort APIs. The followups item's v6
  pointer and its upgrade sentence are gone, so this prints nothing:

  ```sh
  grep -nE '6\.0\.193|v6 to v7 upgrade' docs/followups.md
  ```

- **The CI gate passes:** `pnpm lint`, `pnpm format:check`,
  `pnpm typecheck`, `tsc -p electron/tsconfig.json`,
  `pnpm compiler:check`, `pnpm test:run`, `pnpm lint:docs`,
  `pnpm test:e2e` and `pnpm test:e2e:packaged`.

- **With Milestone 7b** ([Milestone 7b →
  C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).
  If [Slice
  7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md) has
  landed: `per-turn.ts` still declares its anchor mode and
  `periodic-classifier.ts` still records its run summary after this
  slice's edits, and that slice's capture tests pass.

- **With Milestone 7c** ([Milestone 7c →
  C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
  - If [Slice
    7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
    has landed: its carried-history case in `lib/ai/tool-step.test.ts`
    passes on v7, with the system half sent through the renamed
    parameter, `allowSystemInMessages` unset and no system message
    inside the request's `messages`; and `failedOutcome` still returns
    the `window` stop a non-first call reads (`tool-step.ts:240-247`
    today), which 7c.5's resets hang on.
  - If [Slice
    7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
    or [Slice
    7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
    has landed: its parity cases in `lib/ai/window-check.test.ts` pass
    on v7 beside this slice's `:433` edit, and its count helper
    (`countStructuredPrompt` in `lib/ai/context-window.ts`, beside this
    slice's `:296` edit; `promptEstimateOf` in
    `lib/ai/prompt-sections.ts`) follows any change this
    slice makes to how the system half reaches the request: `system`
    becoming `instructions` in `promptParams`, or the contract's system
    message moving out of the middleware (`prompt-schema.ts:133-141`).
    `lib/ai/index.ts` keeps `countPromptText`, `countStructuredPrompt`
    and `promptEstimateOf` beside `ATTEMPT_TIMEOUT_DEFAULT_MS`.
  - If 7c.6 has landed: `periodic-classifier.ts` keeps its resolve, its
    fit and its run summary, in that order before the `running` write
    (the pass body, `:196-334` today), and its `readKnownHappenings`
    (`:92-109`); 7c.6's resolve-failure case passes with the bare
    cause, as this slice's cases at
    `periodic-classifier.test.ts:2863,2904,2947` do.
  - If [Slice
    7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
    has landed: the per-attempt bound cases in
    `chapter-close-metadata-call.test.ts` pass with the close's site
    argument, `CLOSE_METADATA_SITE`; and `per-turn.ts` (`:612` today)
    and `periodic-classifier.ts` (`:431`) keep `chapter-summary-regen`
    in their `blockedBy`, with the arrays their tests pin
    (`per-turn.test.ts:202`, `periodic-classifier.test.ts:2289`).

## Tests

- **Unit, `--project unit`.** The timeout suites named above
  (`generate.test.ts`, `tool-step.test.ts`, `call-timeout.test.ts`,
  `classify-provider-error.test.ts`, `call-error.test.ts`,
  `bounded-structured-call.test.ts`, `periodic-classifier.test.ts`,
  `chapter-close-boundary-call.test.ts`,
  `chapter-close-metadata-call.test.ts`, `chapter-close.test.ts`,
  `preflight-orchestration.test.ts`), with fake timers for the 300 s
  bound; the shim's test; the emulation test.
- **The SDK regression net.** The suites that run the real adapters over
  a captured fetch: `request-shape.test.ts`, `tool-step.test.ts`,
  `window-check.test.ts`, `providers.test.ts`,
  `transport/native-stream-body.test.ts`, `stub/stub-provider.test.ts`
  and `usage-figures.test.ts`, all under `lib/ai/`. Run them on v6 before
  the bump, so a red on v7 reads as the SDK's change, not a stale test.
- **Mutation checks.** Green proves little here. Remove each alone and
  see a named test go red: the `include` option; the shim (the emulation
  test); the default in `?? ATTEMPT_TIMEOUT_DEFAULT_MS` (the stall
  test); the prefix strip (the twice-timed-out pass). Copy the file
  aside and restore it with `cp`; never `git stash`.
- **E2E.** Both modes, and the flip in `periodic-classifier.spec.ts`.
  No new spec: the timeouts are unit-level, and E2E can't reach Android,
  where the shim matters.
- **Manual.** The Android turn and Stop; a turn in `pnpm desktop`.

## Open questions

None open. Each was answered at slice planning or in the work; the
answers are in [Implementation notes](#implementation-notes).

## Implementation notes

**Load proofs.** On `ai` 7.0.188, `@ai-sdk/anthropic`
4.0.113, `@ai-sdk/openai-compatible` 3.0.98, `@ai-sdk/openai` 4.0.128,
`@ai-sdk/google` 4.0.130 and `@openrouter/ai-sdk-provider` 3.1.0. A
temporary module in `lib/ai`, imported by the barrel on every target,
built a provider and a language model from `@ai-sdk/openai`,
`@ai-sdk/google` and `@openrouter/ai-sdk-provider` at module load and
logged a `[v7-load-proof]` line; it was removed before the PR. `ai`,
`@ai-sdk/anthropic` and `@ai-sdk/openai-compatible` load through the
app's own imports of `lib/ai`.

- **Metro on Android** (`pnpm dev:android`, slot 1, Metro on
  `localhost:8082`): the dev client booted to the story list and
  `ReactNativeJS` logged the proof line. No native module, so no
  rebuild.
- **`pnpm build:web`:** the export finished, and the web bundle holds
  `openrouter` and the proof module.
- **`pnpm desktop`:** the app booted to the story list, with the proof
  line in the renderer's console.
- **`pnpm mock`, `pnpm probe:classifier` and `pnpm probe:close`**
  (`tsx`, Node 24's `require(esm)`): each printed the proof line, then
  its banner or its own skip line.
- **Playwright:** `pnpm test:e2e -- classifier-real-provider.smoke`,
  after `pnpm build:web` and `pnpm electron:compile`, loaded `@/lib/ai`
  and skipped for want of `SMOKE_LLM_URL`.
- **The sent body** reads back on v7 once a call asks for it:
  `provider-call.test.ts` compares the result's request body with the
  body the adapter sent.
- **A stream ends on abort** with an `abort` part and no throw, read in
  `ai` 7.0.188 `dist/index.js:5988-6032`: the read loop checks the
  call's own signal, enqueues the `abort` part and closes.
  `lib/ai/hermes-abort.test.ts` pins it under React Native's abort
  classes. `narrative-timeout-sdk.test.ts` passes on v7 and shows only
  that a stalled stream ended by the bound's abort reads as a timeout,
  committing nothing: it can't tell an `abort` part from a throw.

**The dist scan.** The six packages' dists and their v7
dependencies (`@ai-sdk/provider-utils`, `@ai-sdk/provider`,
`@ai-sdk/gateway`, `@workflow/serde`) were searched for the runtime
APIs React Native's globals may lack. The hits match the planning read,
and the app reaches no site beyond the two known ones:

- `AbortSignal.any` and `AbortSignal.timeout`: only `mergeAbortSignals`
  in `ai`. The shim covers `any`; no call passes the SDK's `timeout`.
- `throwIfAborted`: 13 sites in `ai` (8 more hits are
  `WebSocketChatTransport`'s own method of that name), of which
  `parseToolCall`'s, on an invalid tool call, is the one the app
  reaches; also `@ai-sdk/google`,
  `@openrouter/ai-sdk-provider` and provider-utils' experimental entries.
  The shim covers them all.
- `structuredClone`: UI-message and tool-approval paths in `ai` only.
- `TextDecoderStream`, and a `TextDecoder` built at module load in
  provider-utils and in OpenRouter: Expo's native runtime installs both.
  On Android the load ran the module-load `TextDecoder` builds, and
  the completed turn's stream parsing built a `TextDecoderStream`.
- `Intl.Segmenter`: `smoothStream` only, which the app doesn't use.
  `groupBy` in the gateway is a request parameter. No `withResolvers`,
  `fromAsync` or `toSorted`.

**Feature detection elsewhere.** Of the app's other
dependencies, only `react-native-quick-crypto` ships one: its nested
`readable-stream` 4.7.0 takes `AbortSignal.any`, else its own fallback,
when it loads. Quick-crypto loads lazily for the embedder download's
hashing, after `lib/polyfills` runs, so on Android it takes the shim's
`any`, which keeps the same contract. The other hits are build, dev and
test tools, and `expo-server`'s Vercel adapter, none in the app bundle.

**What the slice settled and shipped.**

- **Developer decisions.**
  - An Anthropic `claude-` id the 4.x adapter doesn't recognise: the
    app sends no max output of its own. With none set in the profile,
    4.x sends such an id `max_tokens` 128,000 and drops its temperature;
    a model whose cap is lower refuses the call with a 400 that names
    the cap, and the profile's max output is the fix. Settled for Slice
    7.6 too. The adapter recognises an id it lists; one that holds a
    listed family's hyphenated name anywhere, so a provider prefix or a
    date still matches (`anthropic/claude-sonnet-4-5`); and a Claude 3
    or older id, dotted or hyphenated, which takes a legacy row of 4,096
    (`dist/index.js:827-829,950-1035`). Two kinds of id miss it: a
    family newer than the installed adapter, and a current model that a
    proxy spells its own way, with a dotted version
    (`claude-sonnet-4.5`, `anthropic/claude-sonnet-4.5`,
    `claude-haiku-4.5`) or as an alias with no version
    (`claude-sonnet-latest`). The second kind costs what it didn't on
    3.x, which sent these ids 4,096 and the temperature: a 400 naming
    a lower cap until a max output is set (Haiku 4.5's is 64,000), and
    a temperature dropped with only a warning the app doesn't show,
    though the model takes one. The premise the decision was taken on,
    that every current family is listed in 4.0.113 so the case is a
    newer family, missed that kind (found in 7.1's closing review); the
    decision stands (developer R1: A, 2026-12-03). How the app learns
    that an id has no row is Slice 7.6's
    ([Open questions](./06-provider-adapters.md#open-questions)).
  - The two abort APIs React Native lacks are shimmed in
    `lib/polyfills/abort-signal.ts`, not patched into `ai`:
    `throwIfAborted` sits at 13 sites in `ai` 7.0.188 alone, plus the
    Google and OpenRouter adapters, and a patch would be redone on
    every bump.
  - Anthropic's thinking tokens (found while planning): 4.x reports
    `usage.output_tokens_details.thinking_tokens`, and
    `tokenFiguresOf` now reads it as `reasoning` for `anthropic` and
    `stub`, as canon records a reasoning figure whenever the provider
    sends one. Beyond the slice doc's scope.
  - A stream that closes with no finish signal (found while planning):
    on v7, openai-compatible 3.x fails it with an error part and an
    `error` finish, and Anthropic 4.x reports `interrupted`. The app
    reads both as `interrupted`, as canon requires: `replyStopOf` reads
    `interrupted`, and `noFinishSignalMiddleware`
    (`lib/ai/reply-cut-off.ts`) wraps the openai-compatible model in
    `providers.ts`, matching that one error by class and message.
    Slice 7.6 keeps the wrap when it rewrites `providers.ts`.
    Cut-off replies' description of the SDK's report now names v7's.
- **Packages.** Caret ranges, resolved to `ai` 7.0.188,
  `@ai-sdk/anthropic` 4.0.113, `@ai-sdk/openai-compatible` 3.0.98,
  `@ai-sdk/openai` 4.0.128, `@ai-sdk/google` 4.0.130 and
  `@openrouter/ai-sdk-provider` 3.1.0. The lockfile moved only the
  SDK's graph: those six, `@ai-sdk/provider` 4.0.40,
  `@ai-sdk/provider-utils` 5.0.87 (its two 4.0.x copies collapse into
  it), `@ai-sdk/gateway` 4.0.161 and `eventsource-parser` 3.1.1, plus
  new `@workflow/serde` 4.1.0. `@opentelemetry/api` 1.9.1 was already
  resolved; it is now an optional snapshot, since `ai` no longer
  depends on it.
- **Aliases.** Every deprecated alias moved, none kept: `system` to
  `instructions` (`promptParams`, the tool step's call), `onFinish` to
  `onEnd` (the narrative facade), `fullStream` to `stream` and the
  top-level `reasoningText` to `finalStep` (`per-turn.ts`), the
  top-level `request` and `response` to `finalStep` (`tool-step.ts`),
  and `textEmbeddingModel` to `embeddingModel` (`embedding.ts`). The
  six middleware objects declare `specificationVersion: 'v4'`
  explicitly, so the next major shows. The unit mocks moved from
  `MockLanguageModelV3` to `MockLanguageModelV4`: a V3 mock reaches v7
  through a compatibility wrapper no production adapter takes.
- **The sent body.** `runProviderCall` forces
  `include: { requestBody: true }`, as it forces `maxRetries: 0`, so a
  tool step's `sentMaxOutput` reads the figure the request sent.
  `StructuredReply` gains a body field in Slice 7.6, beside the reader
  that uses it. `streamText` keeps v7's default and reads no body.
- **Anthropic 4.x, pinned in `request-shape.test.ts`** for
  `claude-3-haiku-20240307`, `claude-sonnet-5-5` and the unlisted
  `claude-nova-1`. A set temperature is sent only on the haiku id.
  With no max output, `max_tokens` is 4,096, 128,000 and 128,000; a
  set max output is sent as set, clamped to 4,096 on the haiku id. A
  thinking budget of 2,048 is sent as an enabled thinking block with
  that budget on the haiku and nova ids, and `max_tokens` is the budget
  plus the max output, clamped to the model's cap where the adapter
  lists one (3,048 under a max output of 1,000; with none, 4,096 on
  the haiku id, clamped, and 130,048 on the nova id, unclamped); the
  sonnet id gets an adaptive block and `max_tokens` as the max output.
  A disabled setting now sends a disabled block on the haiku and nova
  ids and a `between_tools` one on the sonnet id, where 3.x sent
  nothing.
  Force-on sends `output_config.format` on the two 128,000 rows and the
  JSON tool on the haiku id. The browser-access header is sent on the
  default host and not on a proxy endpoint.
- **Per-attempt bound.** One helper, `runBoundedAttempt` in
  `lib/ai/call-timeout.ts`, bounds each attempt of `generateStructured`
  and `generateToolStep` and maps an expiry to `ProviderTimeoutError`
  carrying `<target>: timeout after <ms>ms`. `boundedStructuredCall`
  bounds nothing now and is `phaseStructuredCall`
  (`lib/pipeline/phase-structured-call.ts`, outcome
  `PhaseStructuredOutcome`): Slices 7.15, 7c.6 and 7c.7 rebase its
  import line and its call line in each of `periodic-classifier.ts`
  (`:247`), `chapter-close-boundary-call.ts` (`:134`) and
  `chapter-close-metadata-call.ts` (`:140`). The Node-side waits (the
  real-provider smoke, the dataset build, the classifier probe) are
  `3 * ATTEMPT_TIMEOUT_DEFAULT_MS + 60_000`: a provider budget of two
  and a parse budget of two make three attempts at most. The mock's
  panel and README now count a `hang` on a structured or tool lane as
  retried once.
- **Bare `lastError`.** `structuredCallFailure` drops exactly the
  leading `<target>: ` from a provider timeout's detail, keyed on the
  timeout reason. The pre-flight hook records the error's kind when a
  `PipelineError` carries no detail, which no pre-flight raises; the
  old template literal stored `classifier: undefined` there.
- **Android** (slot 1, AVD `Aventuras_Slot_1`, debug dev client over
  Metro, against the slot's mock): a turn streamed to completion and
  committed its reply. Stop (the composer's Cancel) during a second
  turn's stream, with text already streamed, ended that run as
  `aborted`, committed nothing of it and handed the draft back, as on
  desktop. Logcat held no `AbortSignal` or `throwIfAborted` error. The
  dev client's LogBox showed the logger's `pipeline.run_aborted` line
  as an error toast after the cancel: the orchestrator logs it at error
  level on every platform whatever the cause, LogBox being only what
  displays it, and the slice changed nothing there.
- **Desktop** (`pnpm desktop`, slot 1, against the slot's mock): a
  turn completed and committed its reply.
- **Assertions beyond the acceptance criteria.**
  `lib/ai/hermes-abort.test.ts` also pins the signal the request
  carries: under a set timeout it is one other than the run's, which
  the run's stop still reaches, and with none set it is the run's own.
  `lib/polyfills/abort-signal.test.ts` pins that `any` removes its
  listener from every source once it aborts.
