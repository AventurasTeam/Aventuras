# Implementation triage

Inbox for cross-cutting deferrals surfaced during implementation that
have **no single downstream slice to own them** — the items that would
otherwise be dropped straight into [`followups.md`](../followups.md) or
[`parked.md`](../parked.md) and lost.

Drop them here first. This file is a **queue, not a ledger**: an item
living here means "not yet triaged," not "deferred forever." Triage
happens as a separate pass — each item is read, then routed to its real
home (a specific slice's Open questions, the active
[`followups.md`](../followups.md) ledger, [`parked.md`](../parked.md), a
canonical spec change) or deleted if it dissolves on inspection. Keep
the queue short; a growing inbox is the signal to triage.

A deferral that a **specific downstream slice** will own does not belong
here — it goes straight into that slice's Open questions, where the
slice-planning gate forces its resolution before that slice is planned.

## Inbox

- **Story isolation leaks across files under
  `--fileParallelism=false`.** Serializing puts every story file in one
  page, and some app-level DOM state survives the file that set it.
  Latent rather than active — nothing runs the suite serially — but it
  means "run the browser project sequentially" is not available as a
  debugging move, which is exactly the move a browser-project
  regression calls for. See
  [failed Storybook files with zero failed tests](lessons-learned/storybook-load-flake-zero-failed-tests.md)
  for the parallel-run flake this sits next to; the two may share a
  cause. **Anchor item — accumulating evidence, not yet actionable.**
  Append observations rather than rewriting.

  Evidence so far:
  - 2026-08-24, raised at `384823d6`: the `Diagnostics On` story in
    `app-actions-menu-pure.stories.tsx` failed 2/2, body carrying a
    `data-density` attribute. Attributed to that story; both the
    attribution and the mechanism are unconfirmed.
  - 2026-08-25 at `edce17b8`, three full serial runs (96 files, 803
    tests): green, then a failure in `Trigger Opens Overlay`
    (`preset-browser.stories.tsx`), then green. `Diagnostics On` passed
    all three; `components/compounds` alone is green 26/26. So it is
    intermittent (~1 in 3), the failing story varies across
    directories, and it is not one story's dependency. Root cause
    unidentified — an overlay that fails to open suggests residual
    pointer-events or portal state rather than `data-density`, which
    every file sets for itself through the global decorator in
    `.storybook/preview.tsx`.
  - 2026-10-07, 4.5a: `Trigger Opens Overlay`
    (`preset-browser.stories.tsx:49`) failed once in a 27-file parallel
    run, on `findByText`'s 1 s default, and passed 3 of 3 alone.
  - 2026-10-25, the 2026-10-24 triage pass: `Trigger Opens Overlay`
    failed once in a full parallel Storybook run (145 files) at a
    commit whose `components/wizard/` matched main's, and passed 3 of
    3 alone. The other two full runs that day were green.

  **Revisit trigger.** A browser-project regression that a parallel run
  cannot localise. That is the moment the missing debugging move costs
  something, and the moment a fourth serial run is worth what it takes
  to get. Held rather than routed in the 2026-09-09 triage pass, which
  did not re-run the suite serially — the evidence above is still as of
  `edce17b8`.

- **The polyfills' crypto comment says its shim "only ever runs there",
  and "there" reads as web, Electron and Node.** `lib/polyfills/index.ts:3-6`
  says Hermes exposes no global `crypto`, that web, Electron and Node
  already provide it, and that "this shim only ever runs there". It
  means native, where Hermes lacks `crypto`; read as written, it says
  the shim runs where `crypto` exists. Pre-existing, found in Slice
  7.1's final review. **Settled by** a reword to "so this shim only ever
  runs on native".

- **Whether `docs/followups.md`'s "Bound the answer" sub-bullet needs
  v7's wording.** `docs/followups.md:556-571` calls the SDK's answer to
  an invalid tool call "the whole value and one schema issue per bad
  entry", and names no SDK version. On v7 the answer opens with
  `Invalid input for tool <name>:` and then the cause's own name, such
  as `AI_TypeValidationError`; `lib/ai/tool-step.test.ts:483` and `:519`
  pin the `AI_JSONParseError` and `AI_TypeValidationError` openings.
  The final reviewer's framing: a judgment call, since the sentence
  names no version and the prefix is a few characters on a
  238,990-character answer. What the answer holds past the prefix is
  unchecked on v7. **Settled by** the developer's call: leave the text,
  or have the item's pickup measure a v7 answer when it sets the size
  past which the answer is bounded.

- **A user cancel logs `pipeline.run_aborted` at error level.**
  `lib/pipeline/runtime/orchestrator.ts:526` calls `logger.error` for
  every abort, a Stop included, so the dev client's LogBox raises a red
  toast on each cancel (seen on Android in Slice 7.1). Pre-existing; the
  slice changed nothing there. Canon says a cancel has no error path
  ([User cancel = abort](../generation-pipeline.md#user-cancel--abort-no-error-path)),
  yet every Stop raises the toast an error does.
  **Settled by** deciding the level per `cause.reason` (a user cancel
  at `debug` or `warn`, a phase failure at `error`) and checking
  [observability.md](../observability.md#logger-contract) for what the
  event's level is meant to signal.

- **`.remarkignore`'s `.worktrees/` entry makes `pnpm lint:docs` exit 1
  in every checkout under `.worktrees/`.** `.remarkignore:14` ignores
  the prefix, and a worktree's own path carries it, so `remark .` stops
  with "Cannot process specified file: it's ignored" and checks
  nothing. Workers substitute remark with a scratch ignore file, so the
  gate never runs as written there. **Settled by** an ignore rule that
  skips the main checkout's `.worktrees/` without matching a
  checkout's own path, or by documenting the scratch-file substitute
  next to the script.

- **An Anthropic stream's null cache counters can wipe the cache
  figures an entry records.** `@ai-sdk/anthropic` builds the raw usage
  `tokenFiguresOf` reads (`lib/ai/usage-figures.ts:49-50`) by spreading
  each event's `usage` over the last, so a `message_delta` whose
  `cache_read_input_tokens` or `cache_creation_input_tokens` is `null`
  replaces `message_start`'s number (4.0.113 `dist/index.js:6641-6644`;
  3.0.81 did the same), while the adapter's own `usage` skips nulls.
  Anthropic's TypeScript SDK types those counters as `number | null` on
  the delta; whether the live API sends `null` after a number is
  unchecked. Pre-existing, found in Slice 7.1's closing review.
  **Settled by** checking a live stream's events, then either reading
  the cache figures null-tolerantly or recording that the API never
  sends `null` there.

- **A Stop that lands after the narrative's bound fired is a cancel, but
  no test says so.** `lib/pipeline/definitions/per-turn.ts:264-266`
  checks the run's signal before the bound's `timedOut()`, which is
  right ([User cancel = abort](../generation-pipeline.md#user-cancel--abort-no-error-path)),
  yet only a Stop before the bound fires is pinned
  (`lib/ai/hermes-abort.test.ts`): swapping the two checks leaves the
  narrative suites green. Pre-existing order; found in Slice 7.1's
  closing review. **Settled by** a `per-turn.test.ts` case where the
  bound has fired and the run is cancelled before the phase reads the
  stream's end, expecting `aborted` and nothing committed.

- **`PreflightFailureHook`'s error is looser than what raises it.**
  `lib/pipeline/types.ts:188-191` types it `PipelineError`, but the
  pre-flight raises only a `config-resolver` error
  (`runtime/preflight.ts`) or, from its catch, an `orchestrator` one,
  so the classifier's hook covers a state that can't occur with
  `detail ?? error.kind`
  (`lib/pipeline/definitions/periodic-classifier.ts:392-394`). Older
  code; found in Slice 7.1's closing review. **Settled by** narrowing
  the hook's error to those two kinds
  ([code-conventions.md → Type design](../code-conventions.md#type-design))
  and dropping the fallback.

- **A provider timeout's `detail` is optional though every timeout
  carries one.** Since Slice 7.1, `classifyProviderError` gives each
  timeout its `<target>: timeout after <ms>ms` detail
  (`lib/ai/transport/classify-provider-error.ts`), but `CallRetryError`'s
  provider failure keeps `detail` optional for every reason, and test
  fixtures still build detail-less timeouts that production can't
  produce (`lib/pipeline/definitions/periodic-classifier.test.ts:2831,2848,4585,4610`,
  `chapter-close-metadata-call.test.ts:551,559`). Older type; found in
  Slice 7.1's closing review. **Settled by** making the timeout
  variant's `detail` required
  ([code-conventions.md → Type design](../code-conventions.md#type-design))
  and updating those fixtures.

- **`lib/ai`'s suites repeat their test scaffolding, with no shared
  home for it.** Slice 7.1's closing review lifted the phase suites'
  stalled provider into
  `lib/pipeline/definitions/__tests__/stalled-provider.ts`, but left
  three groups that would need a `lib/ai/__tests__/` (or
  `lib/polyfills/__tests__/`) module: the stall and hang helpers in
  `generate.test.ts`, `tool-step.test.ts` and `call-timeout.test.ts`
  (each takes a different argument shape); the swap to React Native's
  abort classes and its cleanup in `hermes-abort.test.ts` and
  `lib/polyfills/abort-signal.test.ts`; and the provider fixtures and
  event-stream builders across `providers.test.ts`,
  `usage-figures.test.ts` and `request-shape.test.ts`. Slice 7.2 adds
  two more groups, already drifting apart: the catalog suites'
  `serve`, `hang`, `expoCancelledRead`, `valueOf` and JSON responders
  across `catalog.test.ts`, `test-provider.test.ts` and
  `catalog-redaction.test.ts`; and `json`, `stubFetch` and `deferFetch`
  in both `lib/boot/bootstrap.test.ts` and
  `lib/actions/settings/catalog-refresh.test.ts`, which cross two
  modules (found by its closing review's simplifier, 2026-12-04).
  Slice 7.6 adds `lib/ai/__tests__/wire-fixtures.ts` (a provider,
  capture and reply per type), but two groups stay out of it because
  they would make the fixture import `providers` and `generate`, which
  `fetch.test.ts`'s diagnostics mock can't load: the sent-body readers
  `sentBody` (`providers.test.ts`) and `bodyAt`
  (`reasoning-wire.test.ts`), and the `getModel` mock over
  `createProviderModel` repeated in about six suites (found by its
  slice review's simplifier, 2026-12-13).
  **Settled by** a shared module where the shapes converge, or by
  deciding the copies read better local.

- **`phase-logic`'s structured fields reach no log entry, and canon's
  type doesn't match the code's.** `subsystem` is set at two sites
  (`lib/pipeline/definitions/per-turn.ts`, `EMPTY_REPLY`;
  `suggestion-refresh.ts`, `SUGGESTIONS_UNUSABLE`) and read by the
  reader (`components/reader/system-entry-actions.tsx`,
  `components/reader/suggestion-failure.ts`), but
  `pipeline.phase_failed` logs only the phase, `errorKind` and
  `errorDetail` (`lib/pipeline/runtime/orchestrator.ts`,
  `pipelineErrorDetail` in `lib/pipeline/call-error.ts`). Canon's type
  ([generation-pipeline.md → Fatal error categories](../generation-pipeline.md#fatal-error-categories))
  also carries `targetRef` and `retryAttempt`, which the code's
  (`lib/pipeline/types.ts:42`) lacks and canon's own prose says stays in
  `lib/ai`, and its example `subsystem` values aren't the code's. Found
  at Milestone 7b's canon batch (2026-12-04), which dropped canon's claim
  that the Diagnostics UI renders them. **Settled by** logging
  `subsystem` on `phase_failed`, and aligning canon's `phase-logic` type
  with the code's.

- **`failCall` stores a transport error's message unredacted, though
  `beginCall` redacts the URL.** `lib/diagnostics/sinks/http-call-sink.ts`
  `failCall` (~:125-135) stores `error.message`, or `String(error)`,
  as it comes, while `beginCall` stores the URL through `redactUrl`
  (~:97). A transport rejection whose text quoted the request URL
  would put Google's `?key=` into the captured row. The code is
  verified; whether any real transport (Chromium, OkHttp, URLSession)
  puts the URL in its rejection text is not. Slice 7b.1 rewrites
  `failCall` (`errorName`) and is the likely owner, though its doc
  doesn't mention redacting the message. Found at Slice 7.2's review
  (2026-12-04). **Settled by** passing the stored message through
  `redactSecretsInText`. The response-body half (Slice 7.3's review,
  2026-12-05): `completeCall` stores a response body through
  `snapshotBody` as it comes, so a provider that echoes a key or a
  custom header value in a body keeps it in the row; and a custom
  header value under 20 characters never joins the value set, so even
  the substring pass leaves it in body or error text. Settling it
  decides the body pass and how a short value is matched there without
  blanking common words.

- **Two catalog filters let non-chat models through.** NIM's
  whole-part filter (`lib/ai/catalog-rows.ts:51-95`) keeps
  `nvidia/nv-embedcode-7b-v1`, `nvidia/nv-rerankqa-mistral-4b-v3` and
  `nvidia/llama-3.2-nv-rerankqa-1b-v2`: no part is `rerank`, and
  `embedcode` fuses `embed` into one part. Master dropped them through
  its 24B floor, which C1 removed. None is in NIM's list today (31 ids,
  2026-12-04). Google's filter (`googleKeepsRow`, `:185-193`) keeps a
  `-tts` id that lists `generateContent`, such as
  `gemini-2.5-flash-preview-tts`; whether
  Google's live list gives a TTS model `generateContent` is unchecked.
  Found at Slice 7.2's review (2026-12-04). **Settled by** adding the
  reranker and fused-embedding parts to `NIM_EXCLUDED_PARTS` and `-tts`
  to Google's id filter, with Slice 7.2's filter text and
  [architecture.md → Detection](../architecture.md#detection) amended.

- **Native `modelDir` has no counterpart to desktop's case-collision
  refusal, and a damaged folder whose derived id doesn't name it can't
  be removed.** Desktop refuses a folder whose derived id names another
  folder (`electron/embedder/paths.ts:35-40`); native `modelDir`
  (`lib/embedder/local/paths.native.ts:12-14`) does not. A hand-made
  folder whose name isn't lowercase gives a derived id that names a
  different folder. On Android, `Remove…` on that damaged row deletes
  the lowercased folder, another model's install if one exists, and
  otherwise reports success while the row stays; on desktop the same
  row fails with the collision error, so it can never be removed. A
  folder name with an empty segment (`foo--`, `a----b`) derives an id
  both platforms refuse as a path, so that row can't be removed either.
  Reachable only by tampering with app storage. Found at Slice 7.5's
  review (2026-12-05). **Settled by** a native refusal of the same
  shape plus a way to remove a damaged folder whose id doesn't round
  trip (by its listed folder, which every bridge method keying on the
  model id rules out today), or a decision that app storage is trusted.

- **The parked "Cross-model swap re-index E2E coverage" entry rests on
  a premise that no longer holds.** [`parked.md`](../parked.md)
  says "a synthetic id fails catalog dim resolution"; the E2E harness's
  `idOverride` copy is now a ready non-catalog install whose dim comes
  from its manifest, so a same-dim cross-model re-index is reachable in
  E2E. Found at Slice 7.5's review (2026-12-05). **Settled by**
  re-triaging that entry: a same-dim cross-model E2E, or a reworded
  reason it stays parked.

- **A rescan that fails after a ready listing unmounts the installed
  Embedding models rows.** `lib/stores/ui/installed-models.ts` replaces
  a ready listing with `error` when a later refresh fails, so a rescan
  failing after `Test embedder` unmounts the installed rows and drops
  that test's result line. The download dialog is exempt: it mounts
  once at panel level, not per row, and `+ Add model` stays disabled
  until a fresh listing lands. By design
  today: a failed listing never reads as empty. Found at Slice 7.5's
  review (2026-12-05). Since Slice 7.8's review a row's Test result and
  a kept EP refusal live in an app-wide store
  (`lib/stores/ui/installed-model-runs.ts`) and come back with the rows,
  but the panel prunes its expanded rows against each listing and a
  failed one prunes them all (`installed === null` in `keepListed`,
  `components/compounds/embedding-models-panel.tsx:135-138`), so they
  come back inside collapsed rows. Older than Slice 7.8. Added at Slice
  7.8's review (2026-12-07). **Settled by** a decision whether an error
  after a ready listing keeps the installed rows and shows an error
  line; if it doesn't, pruning the expanded rows only on a landed
  listing.

- **A rejected installed-models listing on the live resolve reaches the
  reader as an `orchestrator` error, so no embedder fix action is
  offered.** A desktop IPC failure reading the installed models rejects
  `resolveStoryEmbedder`; the phase rethrows and the orchestrator maps
  it to `orchestrator` (once 7b.2 lands it is also captured at stage
  `resolve` with reason `unexpected`, which is the slice doc's contract
  with 7b.2), so the reader shows a generic error rather than an
  `embedder` failure with its fix action. Found at Slice 7.5's PR
  review (2026-12-05). **Settled by** a fix action for that case, or a
  decision that a failed read keeps the generic error.

- **A story can be deleted while its embedding swap stages.**
  `deleteStory` (`lib/actions/stories/delete-story.ts`) refuses only
  while one of the story's branches is generating; unlike branch delete
  (`lib/actions/stories/delete-branch.ts:83-92`) it checks neither a
  pending swap nor the story's embedder admission. A re-index or swap
  started in Story Settings · Memory keeps running after the user goes
  to the library and deletes the story; by a reading of
  `lib/embedder-swap/engine.ts:212-218` its staging loop keeps writing
  vector rows for the deleted branches until `assertStoryLive` stops it.
  Older than Slice 7.5, whose review stopped the failed run from
  recording a last swap error for the deleted story. Found at Slice
  7.5's review (2026-12-05). **Settled by** refusing the delete as busy
  while a swap is pending, as branch delete does, or cancelling the
  swap first.

- **A Cancel pressed while resume or relabel reads the installed models
  is lost.** `resumeStorySwap` and `relabelStory`
  (`lib/embedder-swap/app-deps.ts`) open their progress entry only after
  the awaited target resolve; a Cancel in that window finds no entry, so
  the cancel waits on the run, which then opens a fresh,
  uncancelled entry and completes, and the user gets the "too late"
  toast. The window is older than Slice 7.5 (the awaited swap context
  load); the slice's live resolve widens it by one installed-models
  listing. Found at Slice 7.5's review (2026-12-05). **Settled by** a
  cancel request the run picks up when it opens its progress entry, or
  opening the entry before the first await.

- **The creation gate's blocked arm pairs any backend with any reason.**
  The blocked arm of `resolveEmbedderGate`'s result
  (`lib/embedder/gate.ts`) types `backend` and `reason` apart, so
  `{ backend: 'provider', reason: 'missing-local-integration' }`
  type-checks. Consumers read `backend` only for `no-model`, so nothing
  misroutes today. Older than Slice 7.5, which added two local reasons
  to the arm. Tightening it needs the resolver's failures to carry their
  backend, which meets the `{ reason: 'no-model' }` sentinels in
  `lib/embedder-swap/app-deps.ts`. Found at Slice 7.5's review
  (2026-12-05). **Settled by** a blocked arm discriminated by backend.

- **The abort-aware embedder resolve is written twice.** Per-turn
  retrieval (`lib/pipeline/definitions/per-turn-retrieval.ts`) and the
  close's happenings (`lib/pipeline/definitions/close-agent/close-happenings.ts`)
  each wrap the awaited resolve in the same catch: a cancel ends the
  phase aborted whatever the listing raised, anything else is rethrown,
  and a cancel after the resolve outranks its failure. Slice 7.5's
  review left them apart because Slice 7b.2 adds its probe capture
  inside the retrieval copy's catch. Found at Slice 7.5's review
  (2026-12-05). **Settled by** one helper taking the signal and the
  resolve, once 7b.2's capture has landed, or a decision that the two
  stay apart.

- **A `__proto__` key vanishes from the provider's record fields.**
  zod 4's record parse drops an own `__proto__` key without an error
  (verified), so `contextWindowOverrides` (pre-existing),
  `capabilityOverrides` and `customHeaders`, whose name rule accepts it
  as an HTTP token, lose it
  (`lib/db/app-settings/app-settings-schema.ts:50-53,122,127`). A
  writer stores the parsed value, so such a key saves as nothing, with
  no message. Found at Slice 7.3's review (2026-12-05). **Settled by**
  refusing the key in each record's key schema, with a test per field.

- **The re-read after a settings write shares the boot hydrate's
  paths.** `rehydrateAppSettings` runs `hydrateAppSettings`
  (`lib/stores/app-settings/app-settings.ts:86-122`), so a failed
  re-read after a write logs as `bootstrap.app_settings_hydrate_failed`
  (`:92,106`), and a missing singleton row applies the defaults
  (`:96-99`), so an `UPDATE` that matched no row resolves as success
  with nothing written. The second is reachable when boot's singleton
  insert fails: boot carries on past it by design
  (`lib/boot/bootstrap.ts:182-196`), and Slice 7.10's review probed a
  fresh install whose insert was refused: `setDiagnosticsEnabled(true)`
  and `setUiLanguage` both resolved and changed nothing (2026-12-14).
  Both are pre-existing. Found at Slice 7.3's review (2026-12-05).
  **Settled by** a re-read that throws on a missing row and logs under
  its own key.

- **No settings write touches `app_settings.updated_at`.** The column
  (`lib/db/app-settings/app-settings.table.ts:53`) keeps the value the
  singleton insert or the seed gave it through every write: no writer
  under `lib/actions/settings/` sets it, on any platform (seen on the
  slot AVD, where it stayed at the seed's value across a refresh, a
  fetch and two saves). Nothing reads it today. Pre-existing. Found at
  Slice 7.3's Android check (2026-12-05). **Settled by** setting it in
  `appSettingsUpdateOp`, or dropping the column if nothing will read it.

- **The settings action tests each build their own fixtures.**
  `catalog-refresh`, `catalog-store`, `commit-ops`, `model-lists`,
  `model-overrides` and `providers` tests under `lib/actions/settings/`
  each define their own seed, row-read and broken-re-read helpers
  (`seed`, `rowProvider`, `breakTheReRead`, `storeProviders`), close
  copies of one another. Slices 7.4, 7.7 and 7.11 add more tests on the
  same writers. Found by Slice 7.3's review simplifier (2026-12-05),
  which left them for want of a shared home. **Settled by** one test
  helper module under `lib/actions/settings/__tests__/` the files
  import.

- **App Settings shows no tab context on phone.** With a tab open on
  phone, App Settings' top bar reads only `App Settings`, while
  [`collapse.md → Two-pane navigation surfaces`](../ui/foundations/mobile/collapse.md#two-pane-navigation-surfaces-world-plot-settings)
  has the content route's sub-header or breadcrumb show the selected
  row (`Story Settings / Generation`), and
  [`app-settings.md → Mobile expression`](../ui/screens/app-settings/app-settings.md#mobile-expression)
  draws the phone top bar as `[←] [App Settings] [⚲]`. Story Settings
  has the breadcrumb. A matching App Settings segment would need the
  tab-switch guard, since
  [`save-sessions.md → Session semantics`](../ui/patterns/save-sessions.md#session-semantics)
  counts a breadcrumb segment among the guarded tab changes. Older than
  Slice 7.4, which left it. Found at Slice 7.4's planning (2026-12-06).
  **Settled by** a canon call between the two docs, then either an App
  Settings breadcrumb segment behind the tab-switch guard or a Mobile
  expression line saying App Settings shows none.

- **Boot-recovery failures leave no record.** `logger` drops every kind
  outside its always-recorded set (four `app.*` kinds and the failed
  settings insert) while diagnostics are off
  (`lib/diagnostics/core/logger.ts`), and they are effectively off
  on the pre-Router recovery screen, so its
  `bootstrap.settings_reset_failed` and the other `bootstrap.*` logs on
  that path are never kept. Making them reliable adds the kinds to the
  always-recorded set, a policy change under
  [`observability.md → Console mirroring`](../observability.md#console-mirroring).
  Found at Slice 7.4's planning (2026-12-06). **Settled by** that policy
  call.

- **`messageOf` can throw on a null-prototype value.** `lib/thrown.ts:3`
  falls back to `String(error)`, which throws "Cannot convert object to
  primitive value" for `Object.create(null)`, so a helper that promises
  never to reject and calls `messageOf` in its catch can reject. Theoretical
  for today's writers, which throw `Error`s. Found during Slice 7.4's
  execution (2026-12-06). **Settled by** a guarded stringify in
  `messageOf` (a `try` around `String`, or `Object.prototype.toString`).

- **`MultiSelect` announces no expanded state on desktop.**
  `components/ui/multi-select.tsx:135,158` sets
  `accessibilityState={{ expanded: open }}`, which RN Web drops (it maps
  `aria-expanded`, not `accessibilityState`), so the trigger carries no
  `aria-expanded` on web; `components/reader/chapter-chip.tsx:30` shows
  the `aria-expanded` form. Found during Slice 7.4's execution
  (2026-12-06). **Settled by** adding `aria-expanded={open}` to both
  triggers, with a test on web.

- **The shared `Popover` can lose a Dialog's focus to its trigger.**
  `components/ui/popover.tsx:126-130` passes `onCloseAutoFocus` through
  with no guard for focus another surface already took, where
  `components/ui/searchable-overlay-list.tsx:1382-1386` has one, so a
  Popover entry that opens a Dialog in the same pass probably loses the
  dialog's focus to the trigger. Slice 7.4's add picker guards it locally
  (`components/app-settings/add-provider.tsx`); other consumers are
  unverified. Found during Slice 7.4's execution (2026-12-06).
  **Settled by** moving the guard into `PopoverContent`'s default, then
  dropping the local one.

- **`font-mono` on an `Input` or `Textarea` crashes Android.** The
  primitives (`components/ui/input.tsx:123-135`,
  `components/ui/textarea.tsx:86-109`) hand a consumer's font-family
  class straight to the native `TextInput`; `font-mono` resolves to the
  comma-separated `--font-mono` stack (`global.css:48`), which reaches
  Android as an array and fails with "Error while updating property
  'fontFamily' … ReadableNativeArray cannot be cast to java.lang.String".
  Slice 7.4's provider card works around it with `web:font-mono`
  (`components/app-settings/provider-card.tsx`). Found during Slice 7.4's
  execution (2026-12-06); confirmed on an Android AVD at its review for
  the `Textarea` too, and recorded in
  [a font-family stack crashes an Android `TextInput`](lessons-learned/font-stack-crashes-android-textinput.md).
  **Settled by** a primitive guard (or a single native mono family).

- **An auto-focused field in a dialog strands its close focus.**
  `components/ui/focus-return.ts:73-77`: a field with `autoFocus` takes
  focus before the dialog's `onOpenAutoFocus` reads its openers, so
  `focusOpeners` keeps the dialog's own opener (a menu row about to
  unmount) instead of the overlay's origin, and close focus lands on
  `<body>`. Any dialog with an auto-focused field opened from a menu row
  is exposed; Slice 7.4's endpoint dialog focuses its field from
  `onOpenAutoFocus` instead (`components/app-settings/add-provider.tsx`).
  Candidates, unverified: `components/reader/branch-create-modal.tsx:94`
  and `components/story/duplicate-story-dialog.tsx:137`. Found during
  Slice 7.4's execution (2026-12-06). **Settled by** a substrate fix in
  `focusOpeners` (or a dialog `initialFocus` prop), then dropping the
  local one.

- **A ref passed to `Input` or `Textarea` replaces the native text
  sync's.** `components/ui/input.tsx:124,137` and
  `components/ui/textarea.tsx:88,111` set `ref={hostRef}` and then
  spread the rest props, so on native a consumer's `ref` wins and
  `useControlledTextSync` never gets its host, and a programmatic
  `value` change stops reaching the field. No consumer passes one today;
  Slice 7.4's endpoint dialog passes its ref on web only. Found during
  Slice 7.4's execution (2026-12-06). **Settled by** merging the two
  refs in the primitives.

- **Phone settings section headers: uppercase or sentence case.**
  [`collapse.md → Two-pane navigation surfaces`](../ui/foundations/mobile/collapse.md#two-pane-navigation-surfaces-world-plot-settings)
  asks for uppercase section headers on the phone settings list, while
  [`story-settings.md → Mobile expression`](../ui/screens/story-settings/story-settings.md#mobile-expression)
  and Slice 7.4 ask for sentence-case captions, which the shared
  `SettingsShell` renders (`components/shells/settings-shell.tsx:75-78`).
  Found during Slice 7.4's execution (2026-12-06). **Settled by** a canon
  call between the two docs.

- **A skipped guarded catalog write can be toasted as saved.**
  `storeModelCatalog` checks the endpoint against the store
  (`lib/actions/settings/catalog-store.ts:147-151`), then writes through
  a SQL `CASE` that skips when the row's endpoint differs (`:98`). A
  session commit landing between the two skips the write. If the row's
  read-back then fails and so does the store's re-read,
  `readRowProvider` throws `AppSettingsStaleStoreError` (`:54`) without
  knowing whether the write landed, as `lib/actions/settings/errors.ts:1-5`
  documents, and App Settings' immediate-write helper
  (`components/app-settings/immediate-write.ts:42-45`) shows
  [C2](milestones/07-providers-app-settings-onboarding/milestone.md#c2--settings-writes)'s
  "saved, but the app's copy is stale" for a write that never landed. The window is a few milliseconds and
  needs two failed reads. Found during Slice 7.4's CodeRabbit review
  (2026-12-06). **Settled by** a C2 carve-out for guarded writers, or a
  split of 7.3's error (`landed: 'yes' | 'unknown'`).

- **A leave taken during a save can skip the guard after a revert.**
  `requestLeave`'s clean fast path
  (`components/settings/save-session-core.tsx:502-511`, Story Settings'
  code moved verbatim from `components/story-settings/save-session.tsx:410-419`)
  proceeds while a commit is in flight if the draft was reverted to the
  stored value during the write. On a route leave the reverted value is
  lost and the written one lands; on an App Settings tab switch nothing
  is lost, but the old tab republishes dirty. The window is a revert
  within the write (tens of milliseconds). Found during Slice 7.4's
  CodeRabbit review (2026-12-06). Owner: Milestone 7c's Slice 7c.1, which
  reworks Story Settings' session for per-tab saves. **Settled by**
  queueing a leave while `committing`, and counting a committed but not
  persisted section as still dirty in the post-write release, with tests
  on both surfaces.

- **Two polite live regions are flattened away on Android.**
  `components/compounds/memory-run-banner.tsx:51` and
  `components/compounds/save-bar.tsx:114-118` put `role="status"` and
  `aria-live` on a layout-only `View` with no `collapsable={false}`. RN
  0.83's view flattening keeps a native view for neither the role nor a
  live region (`ViewShadowNode.cpp`'s `formsStackingContext` and
  `formsView`, and Android's `HostPlatformViewTraitsInitializer.h`), so
  on Android the region leaves the native tree and never announces.
  Confirmed at Slice 7.4's review on an Android AVD with TalkBack: the
  save bar's line changed from 1 to 2 unsaved changes with nothing
  spoken (`nodeLiveRegion=0`), and the card's Test region went silent
  with only its `collapsable={false}` removed
  ([Android flattens a live region off a layout-only `View`](lessons-learned/android-flattens-live-regions.md));
  the banner wasn't run. The banner's comment says `aria-live` is what maps to
  Android's live region, which holds only while the view survives.
  Slice 7.4's provider card keeps its Test region with
  `collapsable={false}`, as `components/reader/branch-chip.tsx:65-66`
  keeps its anchor. The bare `role="alert"` regions
  (`components/reader/branch-create-modal.tsx:98`,
  `components/compounds/scene-edit-form.tsx:219` and others) look
  exposed too; unverified. Found during Slice 7.4's CodeRabbit review
  (2026-12-06). **Settled by** `collapsable={false}` on each region, and
  a TalkBack check.

- **Every dev launch on Android raises a LogBox warnings toast.**
  `components/ui/controlled-text-sync.native.ts:3-5` deep-imports three
  `react-native/Libraries/Components/TextInput/*NativeComponent`
  modules for their `Commands`, and React Native warns "Deep imports
  from the 'react-native' package are deprecated" for each as the
  bundle loads, so the dev client shows "Open debugger to view
  warnings" on the home screen at every launch (a boot catalog refresh
  against an unreachable endpoint adds its `provider.catalog_refresh_failed`
  warning when diagnostics are on). The toast hides real warnings and
  swallows taps at the bottom of the screen; a React Native release
  that drops deep imports breaks the module outright. Found on an
  Android AVD at Slice 7.4's review (2026-12-06), where it had been
  taken for an App Settings warning. **Settled by** reaching the
  commands through a public API, or a patch that exports them.

- **Any throw from boot sends the app to the settings-reset screen.**
  `lib/boot/use-bootstrap.ts:25-27` maps every `runBootstrap` rejection
  to `config-corrupt`, so a bug in boot code outside settings
  (`registerAllDomains`, the pipeline registrations, `wireDrainWorker`
  in `lib/boot/bootstrap.ts`) shows the recovery screen, whose Reset
  erases providers and keys and then reports `ready` for a boot that
  never finished. The settings hydrate and crash recovery catch their
  own errors, so no user action is known to trigger it. Older than
  Slice 7.4, which only made Reset report its outcome. Found at Slice
  7.4's review (2026-12-06). **Settled by** a separate boot-failure
  phase (a retry, not a reset) for throws that aren't the settings
  read.

- **A closing Sheet's rows still take presses.** gorhom keeps a Sheet's
  content mounted and touchable through its exit animation (about a
  second), so a second tap, or a double-tap, on a row whose handler
  closes the Sheet runs the handler twice. Slice 7.4's add-provider
  picker added two providers from one double-tap on phone and now
  accepts one pick per opening (`components/app-settings/add-provider.tsx`);
  `components/compounds/overflow-menu.tsx:107-116` has the same shape
  (every phone Actions-style menu), unverified. Found at Slice 7.4's
  review (2026-12-06). **Settled by** rows going inert while the Sheet
  closes, in `components/ui/sheet.tsx`, then dropping the local guard.

- **`Popover` has no controlled `open`, so its controlled consumers each
  sync it by hand.** `@rn-primitives/popover`'s Root takes only
  `onOpenChange`, so `ImporterMenu`
  (`components/compounds/importer-menu.tsx:78-83`) and Slice 7.4's add
  picker (`components/app-settings/add-provider.tsx`) each drive the
  popover from their `open` prop through the trigger ref's `open()` and
  `close()`, with their own echo handling. A third controlled menu
  would copy it again. Found by Slice 7.4's review simplifier
  (2026-12-06). **Settled by** a controlled `open` on
  `components/ui/popover.tsx`'s `Popover`, then dropping both copies.

- **The catalog's `default_ep` accepts any string.**
  `lib/embedder/catalog.ts:5` parses each platform's EP as
  `z.string()`, though Slice 7.8 names the set
  (`ExecutionProviderName` in `lib/embedder/execution-providers.ts`). A
  typo in `catalog-data.json` loads, and `effectiveExecutionProvider`
  quietly runs CPU in its place. Found at Slice 7.8's task review
  (2026-12-07). **Settled by** parsing `default_ep` against the EP
  names, so a bad entry fails the catalog parse.

- **The native `meta.json` write can leave no manifest.**
  `lib/embedder/download/driver.native.ts`'s `writeManifest` deletes
  the current file before renaming the temp file into place, and writes
  the temp file outside its `try`: a rename that throws leaves no
  `meta.json`, and a failed write leaves a stray temp file. Slice 7.8
  gave `runtime.json` a swap that puts the old file back
  (`lib/embedder/local/replace-file.native.ts`); the manifest keeps the
  old shape, since a restored `meta.json` changes what `deletePartial`
  keeps. Found at Slice 7.8's review (2026-12-07). **Settled by**
  deciding whether a failed manifest swap should restore the old file,
  then sharing the helper.

- **The native runtime's catalog lookup is case-sensitive.**
  `lib/embedder/local/runtime.native.ts`'s session build reads a curated
  model's `default_ep` through `getCatalogEntry(modelId)`, which matches
  ids exactly, so a story config naming a catalog model in other casing
  loses the catalog default and runs CPU. Harmless while every shipped
  default is CPU. Found at Slice 7.8's review (2026-12-07). **Settled
  by** looking the entry up by the sanitized folder name.

- **Main downloads any safe file name, its reserved ones included.**
  The `embedder:download-file` handler checks the name against
  `electron/embedder/paths.ts`'s safe file-name rule only, which
  accepts `meta.json`, `runtime.json`, `LICENSE.txt` and
  `last-test.json`. A renderer can have main write an install's commit
  marker from a Hugging Face URL, bypassing `persistInstall`'s
  validation and the license flow. Older than Slice 7.8, which adds the
  Hugging Face id path as a caller. Found at Slice 7.8's task review
  (2026-12-07). An exact-name denylist would not hold: the safe-name
  rule accepts `META.JSON`, which a case-insensitive volume writes as
  `meta.json`, and `meta.json.`, which Win32's trailing-dot trimming
  writes as `meta.json`. Added at Slice 7.8's review (2026-12-07).
  **Settled by** refusing the reserved names in the download request
  check, compared case-folded, and refusing a trailing dot.

- **Main's manifest check is looser than canon.** `validatedManifest`
  in `electron/embedder/downloads.ts` accepts `documentPrefix` and
  `queryPrefix` on a `catalog` manifest (canon: non-catalog only; the
  resolver ignores them there), and duplicate names in `files`, which
  reach `meta.files`. Older than Slice 7.8. Found at Slice 7.8's task
  review (2026-12-07). The install commit also stores the attestation's
  `sourceUrl` and `revision` as any string, and takes the renderer's
  `timestamp`, checked only as finite, as `meta.json`'s `installedAt`
  (`electron/embedder/downloads.ts:506`), so a renderer can store
  `installedAt: -5`. Added at Slice 7.8's review (2026-12-07).
  **Settled by** refusing both in the manifest check, checking the
  source URL and revision, and main stamping `installedAt` itself.

- **Main's remove checks for running calls once, then awaits.**
  `removeInstalledModel` in `electron/embedder/service.ts` refuses when
  the folder's call count is above zero, then awaits the eviction and
  the delete; a call that starts during those awaits races the delete.
  Its refusal copy also differs from canon's Removal copy (main says
  the model "is running an embedder call", canon "is in use by a
  test"). Older than Slice 7.8. Found at Slice 7.8's review
  (2026-12-07). **Settled by** a main-side mark the call count refuses
  while a remove runs, as the renderer's removal mark does, and one
  refusal copy.

- **The desktop stage's cancel reads as a cancelled download.**
  `lib/embedder/download/driver.ts` rejects a cancelled `stageImport`
  with `DownloadCancelledError` ("Download cancelled"), where main and
  the native driver say "Import cancelled". Found at Slice 7.8's task
  review (2026-12-07). **Settled by** one cancelled-import error both
  drivers throw.

- **The native file hash blocks the JS thread.**
  `lib/embedder/download/driver.native.ts`'s `hashFile` reads and
  hashes in a loop that never yields, so hashing a 300 MB graph freezes
  the UI (Cancel included) for its whole duration, after a download and
  after an import's copy alike. Older than Slice 7.8. Found at Slice
  7.8's task review (2026-12-07). **Settled by** yielding between
  chunks, or hashing off the JS thread.

- **The import dialog shows small files as 0.0 MB.** Each picked file's
  row in `components/compounds/embedder-download-dialog.tsx` formats
  its size in megabytes with one decimal, so the three JSON files read
  `0.0 MB` where the pattern's wireframe shows `(1 KB)`. Found at Slice
  7.8's task review (2026-12-07). **Settled by** one size formatter
  that picks the unit, shared with the dialog's other size lines.

- **The download dialog's failure copy blurs three cases.** In
  `components/compounds/embedder-download-dialog.tsx`, a download
  path's failed smoke test carries no error detail (the import path
  shows one); a catalog dimension mismatch lands in the same state and
  reads as the device being unable to run the model; and the persist
  failure's hint ("check available disk space and try again") covers a
  failure that isn't retryable and, since Slice 7.8, a `runtime.json`
  permission error. The shapes are older than Slice 7.8. Found at Slice
  7.8's review (2026-12-07). Hugging Face id runs also reuse curated
  copy that blames "the bundled catalog"
  (`failure.downloadHint.invalid-request` and `failure.hashMismatchHint`
  in `locales/en/embedder.json`), and a Hugging Face API status other
  than 401 and 404 (403, 429, 451), or a listing the app can't read,
  reads as unreachable, "Check your connection"
  (`lib/embedder/download/hf-model.ts:148`, `:152`), where canon's
  [Unreachable](../ui/patterns/embedder-download.md#validation-rules)
  covers network failures, timeouts and 5xx. Added at Slice 7.8's
  review (2026-12-07). **Settled by** a failure reason per case, each
  with its own copy and the error's detail.

- **The model card's fetch timeout stops at the headers.**
  `lib/embedder/download/model-card.ts`'s fetch helper clears its timer
  once the response headers arrive, so a body that stalls leaves the
  card fetch waiting until the user cancels. Older than Slice 7.8,
  whose HF listing fetch now keeps its timer through the body read.
  Found at Slice 7.8's review (2026-12-07). **Settled by** one fetch
  helper whose timer covers the body.

- **The download writer ignores short writes.**
  `electron/embedder/downloads.ts` writes each received chunk with one
  `handle.write` and never checks `bytesWritten`, so a short write
  would drop bytes while the running hash covers them all. Older than
  Slice 7.8, whose import copy now writes each chunk whole. Found at
  Slice 7.8's review (2026-12-07). **Settled by** the same write-all
  loop the import copy uses.

- **The app spells Hugging Face two ways.** `locales/en/embedder.json`
  writes "HuggingFace" in the install source label and the id hint, and
  "Hugging Face" in the gated-model copy; canon writes "Hugging Face".
  Found at Slice 7.8's review (2026-12-07). **Settled by** one spelling
  across the locales and canon.

- **Several dialogs have no description.** The Duplicate story dialog,
  the chapter review window, the import dialog and the embedder download
  dialog render no `DialogDescription`, so web logs the missing
  `aria-describedby` warning and a screen reader gets the title alone.
  Found at Slice 7.8's review (2026-12-07). **Settled by** a description
  per dialog, or an explicit opt-out where the title says it all.

- **The swap's settings read may throw on a malformed blob.**
  `lib/embedder-swap/app-deps.ts`'s `readStorySettings` selects
  `stories.settings` through its JSON-mode column, so a malformed blob
  probably throws in drizzle's mapper before the `safeParse` that is
  meant to log it and read null. Inferred from the code, not run. Found
  at Slice 7.8's review (2026-12-07). **Settled by** a test with a
  malformed blob, then a raw-text read if it throws.

- **A native `Popover` would open behind a Dialog.**
  `components/ui/popover.tsx` raises its overlay to 100 on web only; on
  native it stays at 0, under a Dialog's 50, as the native `Select` did
  before Slice 7.8 gave its layer 60. No Popover opens inside a Dialog
  today. Found at Slice 7.8's review (2026-12-07). **Settled by** the
  same native layer as `Select`'s.

- **A phone `Select` ignores `portalHost`.** `components/ui/select.tsx`'s
  `Content` never passes `portalHost` to `PhoneSheetContent`, so a phone
  Select always portals into the default host while the tablet and web
  paths honour it. Found at Slice 7.8's review (2026-12-07). **Settled
  by** passing it through.

- **The embedding upgrade prompt showed for a story on a custom
  model.** On the slot AVD, 7.5's "Newer embedding model available"
  prompt appeared on reopening a story just switched to an imported
  model, naming the app default as the newer one. Seen once, not
  traced. Found at Slice 7.8's device run (2026-12-07). **Settled by**
  checking canon's upgrade-prompt rule for a non-catalog model, then a
  test either way.

- **Slot detection by component identity breaks after a Fast Refresh.**
  `components/ui/alert-dialog.tsx`'s `partitionActions` finds the footer
  with `child.type === AlertDialogFooter`, and
  `components/compounds/toolbar.tsx` finds its slots the same way. A hot
  reload gives the module new functions while consumers keep the old
  ones, so an overflowing AlertDialog then opens with its actions inside
  the scrolling body. Dev builds only; a device check after editing
  either file needs a full reload. Found at Slice 7.8's review
  (2026-12-07). **Settled by** marking the slot components with a static
  property and matching on it.

- **Main checks most model ids only through `resolveModelDir`.** Every
  embedder handler in main but the import stage (the id rule,
  `electron/embedder/imports.ts:240`) validates its id through
  `resolveModelDir` alone (`electron/embedder/paths.ts:19-44`), which
  refuses traversal and an escape from the root but accepts `x`, `...`,
  `a/b.`, ` /x`, `a b/c` and, off Windows, `a\b`. Win32 trims a name's
  trailing dots and spaces, so on Windows `a/b.` and `a/b` would share
  one folder under different claim and call-count keys; unverified on
  Windows. Older than Slice 7.8. Found at Slice 7.8's review
  (2026-12-07). **Settled by** checking every handler's id with the
  import id rule in main.

- **An install commit into an absent folder succeeds.**
  `persistInstall`'s `prepareInstallFolder`
  (`electron/embedder/downloads.ts:453`) makes a missing folder and
  commits into it, and nothing checks that the folder holds the model's
  files, so a commit with no download or stage before it leaves only
  `.attestation` and `meta.json` (and `LICENSE.txt` on a licensed
  path), which lists as a damaged install with `Remove…` offered.
  `electron/embedder/imports.test.ts:798` pins such a commit's success,
  into an empty folder. Older than Slice 7.8. Found at Slice 7.8's
  review (2026-12-07). **Settled by** refusing a commit into an absent
  folder.

- **Embedder helpers that need one home.** Slice 7.8's closing
  simplifier pass left these, each needing a shared module rather than
  a pick among its copies: the model-size formatter
  (`components/compounds/curated-model-picker.tsx:10` copies
  `embedding-models-panel.tsx:102`, and
  `components/embedder/effective-dim-picker.tsx`'s `formatStorage` is a
  third; the panel imports the picker, so neither can host it; Slice
  7.13's Step 4, `components/onboarding/embedder-step.tsx`, adds a
  fourth, MB-only, with "MB" inside its copy key);
  `resolveBridge` (`lib/embedder/download/import-pick.ts:6` copies
  `lib/embedder/download/driver.ts:22`, and `lib/embedder/local/runtime.ts:21`
  has a throwing variant); the model card's result shape
  (`{ meta, licenseText, licenseName, licenseKind, licenseLink? }`,
  written out three times in `embedder-download-dialog-machine.ts` and
  again as `model-card.ts`'s return type, field-copied on dispatch);
  and the native dialog height cap (`NATIVE_MAX_HEIGHT` in both
  `components/ui/dialog.tsx` and `alert-dialog.tsx`, beside the
  duplicated `MAX_HEIGHT_RATIO`). Older inline copies of `messageOf`
  (`@/lib/thrown`) remain in `embedder-download-dialog.tsx:85`,
  `embedding-models-panel.tsx:230`, `driver.native.ts:105,261`,
  `lib/embedder/local/runtime.ts:84` and five sites in
  `runtime.native.ts`, and the panel's `TestState` adapter only exists
  to feed the older `TestResultLine`'s props. Found at Slice 7.8's
  review (2026-12-08). **Settled by** one sweep that gives each a home
  in `lib/embedder` (or `lib/utils`) and points the copies at it.

- **Two valid model ids share one folder.** `a--b/c` and `a/b--c` both
  pass the id rule, and `sanitizeModelDirName` (`/` → `--`) maps both
  to `a--b--c`, so the collision check refuses the second as installed,
  and a corrupt-meta folder's fallback name (`--` back to `/`,
  `lib/embedder/installed.ts:142`) reads `a/b/c`. Canon's id rule
  ([`model-management.md → Custom file import`](../memory/model-management.md#custom-file-import))
  allows `--`; Hugging Face's own client refuses it in repo ids
  (`huggingface_hub`'s `validate_repo_id`). Found at Slice 7.8's
  review (2026-12-07). **Settled by** refusing `--` in the id rule:
  canon and both copies (`electron/embedder/import-rules.ts`,
  `lib/embedder/download/hf-model.ts`).

- **A desktop hash mismatch doesn't stop the download.**
  `lib/embedder/download/driver.ts:69-79` resolves a mismatched file
  rather than throwing, so the dialog downloads every remaining file
  before its verify step reports the mismatch, where canon's
  [Download flow](../memory/model-management.md#download-flow) has a
  mismatch on any file abort the download. Older than Slice 7.8; a
  Hugging Face id's sidecars make the wasted transfer larger. Found at
  Slice 7.8's review (2026-12-07). **Settled by** failing the step at
  the first mismatch, as `hash-mismatch` rather than a retryable
  download failure.

- **The native driver swallows a failed pause.**
  `lib/embedder/download/driver.native.ts:299` runs
  `inFlight?.pauseAsync().catch(() => {})`: if the pause fails, the
  transfer keeps running, and the model's next attempt waits on the
  abandoned step with no progress and nothing logged. Not reproduced.
  The swallow is older; the wait came with Slice 7.8's per-model
  cleanups. Found at Slice 7.8's review (2026-12-07). **Settled by**
  logging the failure and cancelling the transfer outright.

- **Closing App Settings during an install's commit skips its
  adoption.** Unmounting the download dialog mid-commit abandons the run
  (`components/compounds/embedder-download-dialog.tsx:1790-1796`) while
  the commit still lands, so no resolution fires and the panel's
  `onInstalled` (`components/compounds/embedding-models-panel.tsx:325`)
  never runs: a first local model isn't adopted as the default for new
  stories, and the open story's drain isn't kicked. The window is the
  commit's few milliseconds. Older for curated installs; Slice 7.8
  extends it to Hugging Face ids and imports. Found at Slice 7.8's
  review (2026-12-07). **Settled by** moving the adoption and the kick
  onto the commit's own path.

- **A failed default adoption is only logged.** When `onInstalled`'s
  adoption of a first local model fails, the panel's `setDefault` logs
  `embedder.default_save_failed`
  (`components/compounds/embedding-models-panel.tsx:252-261`) and shows
  nothing, after the dialog has already said the model is installed.
  Slice 7.12 rebuilds the default embedder card and is the likely
  owner. Found at Slice 7.8's review (2026-12-07). **Settled by** a
  visible failure for the adoption, wherever 7.12 puts the default's
  writes.

- **The download dialog hangs under StrictMode or a Fast Refresh.** Its
  unmount effect
  (`components/compounds/embedder-download-dialog.tsx:1790-1796`)
  abandons the run, and the remount's `ensureSession` (`:1150`) hands
  back the same, abandoned session, so every step reads as cancelled
  and the dialog stays where it was. Dev builds only; no host enables
  StrictMode. Inferred from the code, not run. Found at Slice 7.8's
  review (2026-12-07). **Settled by** a session per mount.

- **Nothing pins a hash mismatch's missing Retry.** Adding
  `hash-mismatch` to the dialog's `isRetryable`
  (`components/compounds/embedder-download-dialog.tsx:960-967`) leaves
  every dialog test green, and the `Failed_HashMismatch` story
  (`embedder-download-dialog.stories.tsx:428`) has no play, though
  canon's
  [Verification failed](../ui/patterns/embedder-download.md#verification-failed)
  offers no Retry. Older than Slice 7.8. Found at Slice 7.8's review
  (2026-12-07). **Settled by** a play on that story asserting Close is
  its only action.

- **The 416 finalize test passes without the finalize.**
  `electron/embedder/downloads.test.ts:610` ("finalizes a complete
  .part when the resume request returns 416") stays green with the
  finalize disabled: the fallback downloads the same payload afresh and
  meets every assertion. Older than Slice 7.8. Found at Slice 7.8's
  review (2026-12-07). **Settled by** asserting the run made a single
  request.

- **A file main finishes on its 416 path counts no bytes.** Main's 416
  finalize (`electron/embedder/downloads.ts:156-170`) renames a complete
  `.part` without reporting progress, so the dialog machine's
  `download-complete`
  (`components/compounds/embedder-download-dialog-machine.ts:420-431`)
  finds no earlier progress and stores no `bytesTotal`, and the
  `Total: X / Y MB` line undercounts. Cosmetic. Older than Slice 7.8.
  Found at Slice 7.8's review (2026-12-07). **Settled by** reporting the
  file's size on that path.

- **A tablet Select's popover ignores the keyboard.**
  `components/ui/select.tsx:250-262` sizes and places the native
  popover against the window and safe-area insets, and rn-primitives
  positions it against the screen, so in a dialog whose field holds the
  keyboard (Duplicate story's Name, the tablet Edit-time dialog's Year)
  its options can land under the keyboard. Not reproduced on the slot
  AVD at tablet density with a three-option list. Older than Slice 7.8,
  whose `zIndex` 60 is what makes these popovers visible inside
  dialogs. Found at Slice 7.8's review (2026-12-07). **Settled by**
  sizing against the keyboard, or closing it as the phone sheet does.

- **`KeyboardInsetColumn` claims the keyboard's resize mode per
  screen.** `components/ui/keyboard-inset-column.native.tsx:24` reads
  the keyboard through `useReanimatedKeyboardAnimation`, which claims
  the mode, against the lesson's "claim once at the root"
  ([`KeyboardProvider` is inert until a hook claims resize mode](lessons-learned/keyboard-resize-mode-must-be-claimed.md)).
  On the slot AVD the un-claim when such a screen unmounts is a no-op:
  the library's default mode is the manifest's `adjustResize`, and the
  window stays `adjust=resize`. The
  [KAV lesson](lessons-learned/kav-automatic-offset-animation-race.md)'s
  How to apply also recommends that hook per container and says the
  keyboard context must be re-provided inside rn-primitives portals,
  though both portal hosts sit inside `KeyboardProvider`
  (`app/_layout.tsx:98-130`); the lessons README's KAV line repeats the
  hook advice. Older than Slice 7.8. Found at Slice 7.8's review
  (2026-12-07). **Settled by** reading `useKeyboardContext().reanimated`
  there too, as the dialog keyboard frame now does, and correcting the
  KAV lesson and its index line.

- **Two EP changes on one model can still run at once in main.**
  `setRuntimeEp` (`electron/embedder/runtime-ep.ts:57-90`) counts a
  change on its folder but doesn't refuse a second, so two documents
  (on macOS: close the window during a slow test, reopen, pick again)
  can change one model's EP together, and the change whose test
  finishes last writes `runtime.json`. Within one document the app-wide
  runs store keeps the picker disabled across an App Settings reopen.
  Found at Slice 7.8's review (2026-12-07). **Settled by** main refusing
  a second change on a folder while one runs.

- **Desktop embeds and smoke tests pass a non-finite vector through.**
  `embed` and `smokeTest` in `electron/embedder/service.ts` (`:278`,
  `:344`) return whatever the pipeline produced, where native's pooling
  throws on a non-finite value (`lib/embedder/local/pooling.ts:51-52`)
  and desktop's EP-change test now refuses one (`testPipelineUnder`,
  `:354`). Older than Slice 7.8. Found at Slice 7.8's review
  (2026-12-07). **Settled by** the same check in `embed` and
  `smokeTest`.

- **Curated accent swatches are announced by hex, not slot name.**
  [`color.md → Recommended starting palette`](../ui/foundations/color.md#recommended-starting-palette)
  says slot names double as each swatch's `aria-label` and tooltip,
  but `ColorPicker` labels a curated swatch with its hex
  (`components/ui/color-picker.tsx:429`, `ariaLabel={swatch}`), so a
  screen reader reads "#2563eb". Its `swatches` prop takes bare hexes,
  so no slot name reaches it. Older than Slice 7.9, whose E2E locator
  (`appSettings.accentSwatch` in `e2e/locators/settings.ts`) matches
  the hex for that reason. Found while planning Slice 7.9
  (2026-12-13). **Settled by** `ColorPicker` taking labelled swatches,
  or color.md dropping the claim, and the locator following.

- **The reader's edit textarea shows fewer lines once scaled.** Slice
  7.9 scales the edit-mode textarea with the reader font size
  (`text-reader-lg`), but `Textarea` caps its height from a fixed
  20 px line (`components/ui/textarea-envelope.ts`,
  `TEXTAREA_LINE_HEIGHT_PX`, `maxRows` 10). So about 7 lines show
  before it scrolls at `M`, and about 5 at `XL`, down from 10. The
  3-row minimum height comes from the same 20 px line, so an empty or
  short entry opens about 2 lines tall at `M` and 1.5 at `XL`. On web
  the textarea stays `resize-y`. Found while planning Slice 7.9
  (2026-12-13); the minimum height by its review. **Settled by** the
  envelope taking the rendered line height, or the entry card passing
  scale-aware `rows` and `maxRows`.

- **Accent selection criterion 2 fails for seven swatch and theme
  pairs.** [`color.md`](../ui/foundations/color.md#selection-criteria)
  requires `--accent × --bg-base ≥ 3:1` on every theme's canvas; these
  fall short: parchment orange 2.88, parchment green 2.67,
  catppuccin-latte green 2.91, catppuccin-mocha indigo 2.61,
  tokyo-night indigo 2.72, cyberpunk indigo 2.93, aventuras indigo
  2.53. No test guards it (Slice 7.9's sweep covers criteria 1 and 3 on
  accent-overridable themes); it matters for a per-story accent on any
  theme. Found while implementing Slice 7.9 (2026-12-13). **Settled
  by** a test over every theme and swatch, then a palette change or a
  criterion that names the exceptions.

- **A nested storeless `ThemeProvider` leaves its `data-theme`
  behind.** The `data-theme` and `.dark` layout effect in
  `lib/themes/react/theme-provider.tsx` has no cleanup, so a nested
  provider seeded with another theme (Storybook nesting, the dev
  entry-card document on web) leaves its `data-theme` on `<html>`
  after it unmounts; with a root accent override its colors then show
  under the root's inline accent. Found while implementing Slice 7.9
  (2026-12-13). **Settled by** the effect restoring the previous
  values on cleanup.

- **spacing.md puts the web `data-density` on the root element; the
  provider writes it on `<body>`.**
  [`spacing.md → Density toggle`](../ui/foundations/spacing.md#density-toggle)
  says "root element gets `data-density`", but
  `lib/density/react/density-provider.tsx` sets it on
  `document.body` (as `global.css` documents), and Slice 7.9's
  acceptance criteria and E2E read `<body>`. Found while implementing
  Slice 7.9 (2026-12-13). **Settled by** spacing.md naming the body.

- **`global.css` names the regular weight `--font-weight-regular`;
  typography.md names it `--font-weight-normal`.** `global.css:20`
  against the table in
  [`typography.md → Weights`](../ui/foundations/typography.md#weights).
  Found while implementing Slice 7.9 (2026-12-13). **Settled by**
  renaming one to match the other, after a grep for consumers.

- **The dev entry-card document ignores the stored appearance and can
  mask it on web.** `components/dev/entry-card-dev-document.tsx:174-175`:
  on web it renders inline under the root and its storeless
  `DensityProvider` writes the `'default'`-resolved `data-density` on
  `<body>`, masking a stored density until it next changes; it also
  gets none of the three settings props the reader document now takes.
  Dev tooling only. Found while implementing Slice 7.9 (2026-12-13).
  **Settled by** the dev document taking the stored density, accent
  and font scale as props, or no density provider on web.

- **`min-h-touch` isn't in tailwind-merge's `min-h` group.** The
  `min-h` entry of `extendTailwindMerge` in `lib/utils.ts` (`:47`)
  lists only the control-height values, so merging `min-h-touch` with
  `min-h-0` keeps both and a caller can't override the phone floor, at
  every `min-h-touch` site. Found while implementing Slice
  7.9 (2026-12-13). **Settled by** adding `touch` to that group, with
  a test.

- **forms.md's SwitchRow pattern drifted from the component.**
  [`forms.md → SwitchRow`](../ui/patterns/forms.md#switchrow-pattern)
  (`:577`, `:584`, `:591`, `:598`) documents press feedback as
  `bg-bg-raised` (code: `bg-tint-press` and `bg-tint-hover`), an inner
  Switch with `pointerEvents="none"` (code: `SwitchVisual`), an API
  without `leading` or `disabledReason`, and a layout bullet without
  `items-start` for a leading element or the phone floor that
  [`touch.md`](../ui/foundations/mobile/touch.md) requires
  (`components/compounds/switch-row.tsx`). Found while implementing
  Slice 7.9 (2026-12-13). **Settled by** rewriting those bullets from
  the component.

- **`Select`'s radio rows, segment and `md` trigger have no phone-tier
  touch floor.** `components/ui/select.tsx` (the `RadioBranch` items,
  around `:654-675`) carry no `min-h-touch`; at compact a single-line
  row computes to about 34 px, under
  [`touch.md`](../ui/foundations/mobile/touch.md)'s floor for a
  tappable list row (computed from the classes, not measured). The
  segment's `min-h-control-md` (`:599`) and the `md` trigger's
  `h-control-md` (`:64`, `:70`) are 40 px at compact, where touch.md
  floors phone controls at 44 at every density: measured at about
  39 dp on the slot emulator, on Appearance's Reader font size segment
  and Theme trigger (onboarding's Step 1 reuses the Theme one). Found
  while implementing Slice 7.9 (2026-12-13); the segment and trigger
  by its review. **Settled by** the row, segment and trigger taking
  the floor on phone, as `SwitchRow` does; the M9.5 phone-floor entry
  in the roadmap covers the `sm` and `xs` triggers.

- **Picking System over an unregistered stored theme id writes
  nothing.** `ThemePicker` shows System for a `themeId` the registry
  lacks (`components/compounds/theme-picker.tsx`), and `Select` drops a
  pick equal to the displayed value (`changesOnly`,
  `components/ui/select-pick.ts`), so the unknown id stays stored.
  Nothing visible changes today: the root provider resolves an unknown
  id to the OS scheme's theme, as it does `'system'`
  ([`theming.md → Persistence`](../ui/foundations/theming.md#persistence)).
  The stored id matters only if a later build registers it, reachable
  by a restore from a newer build or a theme removed from the registry.
  Raised by review on Slice 7.9's PR (2026-12-13). **Settled by**
  `Select` taking a separate repeat-detection value, which
  `ThemePicker` sets to the stored id, or the picker writing `'system'`
  when the stored id is unregistered (never a silent write on mount).

- **`APP_SETTINGS_DEFAULTS.appearance` is cast, not checked.**
  `lib/db/app-settings/app-settings-defaults.ts:42` ends the appearance
  defaults with `as Appearance`, so a required key left out still
  compiles; `satisfies Appearance` rejects the omission (TS1360,
  probed) and accepts today's literal. The schema's `.default` covers
  the read, so nothing breaks today. Older than Slice 7.9, which only
  changed a value there. Found at Slice 7.9's review (2026-12-13).
  **Settled by** `satisfies Appearance`, after checking the other
  casts in that object.

- **theming.md names the fallback accent swatch "Default".**
  [`theming.md → Accent override (opt-in)`](../ui/foundations/theming.md#accent-override-opt-in)
  says the picker shows "Default" beside the custom hues, where
  [`app-settings.md → APP · Appearance`](../ui/screens/app-settings/app-settings.md#app--appearance),
  [`color-picker.md`](../ui/patterns/color-picker.md) and the shipped
  copy (`settings:appearance.accent.useThemeAccent`) say
  `Use theme accent`. Older than Slice 7.9. Found at Slice 7.9's review
  (2026-12-13). **Settled by** theming.md naming the swatch
  `Use theme accent`.

- **theming.md's `Theme` interface isn't the shipped type.**
  [`theming.md → Theme data shape`](../ui/foundations/theming.md#theme-data-shape)
  shows `tokens.colors` and `tokens.fonts`, optional `description`,
  `family` and `leadingMultiplier`, an optional `accentOverridable` and
  one `mode` union, where `lib/themes/types.ts` has flat `colors` and
  `fonts`, none of the three optional fields, a required
  `accentOverridable` and a light/dark discriminated union carrying
  `landedTintShare` on dark. Older than Slice 7.9, which edited only
  the `nameKey` line. Found at Slice 7.9's review (2026-12-13).
  **Settled by** the block quoting the shipped type, with the unbuilt
  fields named as planned.

- **`lib/themes`' accent helpers parse hex three ways and build the
  surface twice.** `lib/themes/core/derive-accent.ts` (`hexToBytes`),
  `oklab.ts` (`srgbChannels`) and `contrast.ts` (`hexToRgb`) each parse
  `#rrggbb` privately, beside `ColorPicker`'s own copy; and the
  `DeriveAccentSurface` a theme yields is built both in
  `resolveThemeWithAccent` and in the Appearance panel's low-contrast
  warning (`components/compounds/appearance-settings-panel.tsx`). The
  two theme helpers came with Slice 7.9; `contrast.ts` and
  `ColorPicker` are older. Found by Slice 7.9's simplifier pass
  (2026-12-13), which left them: one parser and an exported
  surface-of-theme helper need a home in `lib/themes`' API. **Settled
  by** one hex-bytes helper the four share, and the surface builder
  exported beside `deriveAccent`.

- **`escapeRegExp` is copied into seven files.** `lib/history/field-labels.ts`,
  `lib/pipeline/definitions/close-agent/ids.ts`,
  `components/reader/peek/peek-content.stories.tsx`,
  `components/compounds/appearance-settings-panel.stories.tsx` (Slice
  7.9's), `e2e/locators/rail.ts`, `e2e/harness/i18n.ts` and
  `e2e/tests/turn-creates.spec.ts` each define their own. Found by
  Slice 7.9's simplifier pass (2026-12-13). **Settled by** one helper
  in a lib module the app, the stories and `e2e/` can all import
  (e2e can't load app barrels at runtime, so check where it may
  import from first).

- **OpenRouter's `anthropic/` ids get the converted schema under
  `force-on`.** `generateStructured` converts the sent schema on every
  strict wire, OpenRouter included (`sendsStrictSchema`,
  `lib/ai/generate.ts`), so a `force-on` call on an `anthropic/` model
  sends every property required and each optional one as an `anyOf`
  with `null`. The converted fallback classifier and periodic-pass
  schemas carry 18 to 39 union-typed properties, past the 16 Anthropic's
  structured outputs document for a request; whether OpenRouter's
  translation to Anthropic meets that limit is unverified. Found at Slice 7.6's final review (2026-12-13).
  **Settled by** a `force-on` classifier call on an OpenRouter
  `anthropic/` model, then sending that id the unconverted schema if it
  is refused.

- **`customJson`'s data-model comment is vaguer than its rule.**
  [`data-model.md`](../data-model.md)'s profile shape calls it a
  "per-field merge over constructed payload", where
  [`patterns/model-settings.md` → Fields](../ui/patterns/model-settings.md#fields)
  defines a deep merge with reserved paths. Found at Slice 7.6's final
  review (2026-12-13). **Settled by** pointing the comment there.

- **One abort-shim stream case never checks that the stream didn't
  throw.** `lib/ai/hermes-abort.test.ts`'s "streams the narrative to its
  finish" checks that `readParts`' `thrown` is undefined, which a
  stream rejecting with `undefined` after its finish also gives; the
  per-type cases beside it assert `threw` is `false`. Found at Slice 7.6's slice review
  (2026-12-13). **Settled by** the same assertion there.

- **`fromOverride` rides beside a hint by convention.**
  `CallWithRetryOpts` (`lib/ai/transport/call-with-retry.ts`) ties the
  call's model id to `carried`, but `fromOverride`, which names whose
  setting a hint's copy points at, stays an independent optional: a
  caller passing `carried` on an override call without it gets copy
  pointing at the global setting (`components/reader/cut-off-copy.ts`
  reads undefined as global). Both callers pass it today. Found at Slice
  7.6's slice review (2026-12-13); older than the slice, so filed rather
  than fixed. **Settled by** carrying it in the same `carried` branch of
  the options type.

- **The Diagnostics tab's writes have no catch.**
  `components/app-settings/panels/diagnostics-tab-panel.tsx:25-26`
  call `void setDiagnosticsEnabled(next, ctx)` and
  `void setDebugLevelEnabled(next, ctx)`, so a failed write is an
  unhandled rejection with no toast and no log. The Appearance and
  Language tabs catch theirs: a stale store warns, anything else
  toasts an error, and both log. From M7.4; filed from Slice 7.10
  (2026-12-14). **Settled by** the Appearance tab's `persist` shape
  on both switches, with a write-failed key of the tab's own.

- **Shortcut hints render unlocalized key names.**
  `components/compounds/actions-menu.tsx:95` builds `Ctrl+K` into the
  Actions trigger's label, and `components/compounds/save-bar.tsx:94`
  shows `Ctrl+S`; keyboards in other languages name the key
  differently (German ones say `Strg`). Found by Slice 7.10's
  language proof (2026-12-13), whose scan passed them because the
  rest of the label was marked. Whether key names are chrome is open.
  **Settled by** routing the modifier name through `t()`, or recording
  that key names stay as they are.

- **A localized macOS `Edit` menu may lose AppKit's own items.**
  `electron/app-menu.ts:52-53` gives the `editMenu` role a label from
  main's string table. AppKit adds Start Dictation and Emoji & Symbols
  to the menu it finds by title, and under a non-English title it may
  not find it. Unchecked: there is no macOS machine here, and only
  English ships. Filed from Slice 7.10 (2026-12-14). **Settled by** a
  macOS check once a second UI language ships.

- **The component inventory lacks rows for four shipped compounds.**
  [`component-inventory.md`](../ui/component-inventory.md) has no row
  for `EmbeddingModelsPanel`, `EmbedderDefaultCard`,
  `RemoveLocalModelDialog` or `ExpandableRow`, all in
  `components/compounds/` and all shipped before Slice 7.10.
  Filed from Slice 7.10 (2026-12-14). **Settled by** a row for each
  under Compounds — shipped.

- **Nothing stops a new module-scope `t()`.** A `t()` call evaluated
  at module load (an option list, a label table) resolves once, in the
  language the bundle loaded under, so it stays English under a stored
  language and across a rebuild. Slice 7.10's proof found five such
  lists and moved them to render; nothing catches the next one, since
  i18n discipline is convention-only
  ([code-conventions.md → i18n discipline](../code-conventions.md#i18n-discipline)).
  Slice 7.10's final review found every case on its base with a
  ~20-line AST check. Filed from Slice 7.10 (2026-12-14). **Settled
  by** a lint rule or a unit test that fails on a `t()` call outside any
  function body in `app/`, `components/`, `hooks/` and `lib/`, and the
  convention doc naming it.

- **Observability canon says the composition root configures the
  gate.** `docs/observability.md:1252-1254` says `app/_layout.tsx`
  calls `configureDiagnosticsGate`. The call is in
  `ensureDiagnosticsGate` (`lib/boot/bootstrap.ts:40-46`), which
  `runBootstrap` calls, reached from `app/_layout.tsx` through
  `useBootstrap`. Pre-existing; found by Slice 7.10's final review
  (2026-12-14). **Settled by** the sentence naming `runBootstrap`
  (through `useBootstrap`) as the caller.

- **Remark doesn't parse tables, so a broken one passes both
  pre-commit hooks.** `package.json`'s `remarkConfig` loads no GFM
  plugin, so remark reads a table as a paragraph, and prettier pads
  mismatched rows without complaint. A table whose cell holds a `|`
  (which splits the cell even inside a code span) reached a commit in
  Slice 7.10. Found by that slice's review (2026-12-14). **Settled
  by** adding `remark-gfm` to `remarkConfig` and fixing whatever it
  then reports, or recording why tables stay unchecked.

- **`types/native.d.ts` names a test file that doesn't exist.** Its
  comment (`types/native.d.ts:4`) says the `NativeApi` copy is kept in
  step by `native-bridge-sync.test.ts`; the file is
  `electron/native/bridge-sync.test.ts`. Pre-existing; found by Slice
  7.10's review (2026-12-14). **Settled by** naming the file.

- **CodeRabbit counts the lockfile.** `.coderabbit.yaml:36` filters
  `!**pnpm-lock.json`, which doesn't match `pnpm-lock.yaml`, so a PR
  that changes dependencies spends one of CodeRabbit's 100 files on the
  lockfile, and CodeRabbit reviews it. Pre-existing; found by Slice
  7.10's review (2026-12-14). **Settled by** filtering `pnpm-lock.yaml`,
  or recording that the lockfile stays reviewed.

- **The boot dialog's exit can still be skipped.**
  `reportBootFailure` (`electron/boot-failure.ts`) calls
  `sinks.exit(1)` after `showErrorBox`, so a throw from the dialog, or
  from `String(error)` on a rejection value with no prototype, leaves
  the windowless process holding the single-instance lock, the failure
  the function exists to prevent. Older than Slice 7.10, whose review
  guarded the title lookup alone (2026-12-14). **Settled by** exiting
  in a `finally`.

- **The language stories and specs repeat their fixtures.** Nine story
  files repeat the injected-language setup (register a test language,
  apply it, reset on cleanup), among them
  `components/compounds/calendar-picker.stories.tsx`,
  `components/ui/tag.stories.tsx` and `components/wizard/step-frame.stories.tsx`;
  `language-picker.stories.tsx` and `theme-picker.stories.tsx` share a
  recording-bridge `beforeEach` and its four assertions verbatim;
  `language-tab-panel.test.tsx` and `use-tab-secondary-lines.test.tsx`
  each define the same `storeUiLanguage()`; and
  `e2e/tests/ui-language.spec.ts` and `app-menu.spec.ts` each declare
  the same `MenuLike` type. Each wants a new shared home (a story
  fixture beside `__addTestUiLanguage`, an E2E harness type), which
  Slice 7.10's review left out of its range (2026-12-14). A shared E2E
  walk must own the whole `app.evaluate` call, since Playwright
  serialises the function into main. **Settled by** the shared helpers,
  or recording that the copies stay.

- **`Return to Library` has no milestone.** Canon lists it first in the
  Actions menu's `APP` group
  ([actions-menu.md → Curated core](../ui/patterns/actions-menu.md#curated-core)),
  and the story-leave modal names it as the exit from App Settings or
  the hub that guards itself
  ([principles.md → Affordance loci](../ui/principles.md#affordance-loci)).
  No milestone or slice builds it: Milestone 7b's Slice 7b.4 lists it as
  out of scope. Since Slice 7.15 the menu's `beforeLeaveStory` prop and
  each in-story route's `guardLeave` stay wired for it, and no entry
  calls them (2026-12-14). App Settings, canon's named case, passes
  `beforeLeaveStory={null}` (`app/settings/index.tsx:113`), so the kept
  wiring doesn't reach that case at all. Until it's built, App Settings
  with diagnostics off opens an empty Actions menu: `Open App Settings`
  is absent on its own surface and the hub entry with the gate off,
  where
  [actions-menu.md → Surface coverage](../ui/patterns/actions-menu.md#surface-coverage)
  has `Return to Library` as that menu's one entry. **Settled by**
  routing it to a milestone, or removing the prop until the entry is
  built.

- **An open story outlives the trip back to the Library.**
  `currentStoryStore.clear()` (`lib/stores/current-story/current-story.ts:29`)
  has no production caller, so a story stays open after the user leaves
  it. Hosts mounted at the root and keyed on the open story, such as
  `SwapResumeHost`'s `Resume`, can then push its routes over off-story
  screens like App Settings opened from the Library. Slice 7.15 covers
  the leaves this opens: the pop check steps past App Settings and the
  hub onto a route of the same story only, `Open App Settings` pushes
  rather than pop back to an App Settings off the story's stack, and a
  screen that opens another story asks first while the open one is
  busy, then drops every other story's screens from the stack (one
  story at a time).
  Slice 7.8's drain kick also targets the story left open
  ([its notes](./milestones/07-providers-app-settings-onboarding/slices/08-local-embedder-install.md#deviations-from-the-brief)).
  The open story's lifetime itself is undecided (2026-12-14). **Settled by**
  clearing it where the story is left, or recording that it stays open
  by design and what keys root hosts on instead.

- **A failed dev-mode E2E's `error-context.md` snapshots DevTools.** The
  "Page snapshot" Playwright writes on failure captures the DevTools
  window ("Select an element in the page to inspect it"), not the app
  window; seen in `test-results/app-settings-over-story-…-dev/error-context.md`.
  It makes a failure's triage harder (2026-12-14). **Settled by** pointing
  the failure snapshot at the app page, or recording that dev-mode
  failures are read from the trace.

- **A Story Settings save can publish after a run's pre-flight.**
  `saveStorySettingsSession` (`lib/actions/stories/update-story-settings.ts`,
  Story Settings' save, which `updateStorySettings` wraps) checks `generationStore.isUserEditBlocked()`, then awaits its
  transaction, a re-read and `rehydrateStories` before
  `currentStoryStore.set`. A run can register in that window, and the
  orchestrator's `settleUserWrites()` before pre-flight waits only for
  delta writes `trackUserWrite` tracks
  (`lib/actions/delta/apply-delta-action.ts`), not settings saves. So a
  save that overlaps a run's start can publish overrides after pre-flight
  read them, and a phase, which reads story settings from the open story,
  resolves ones pre-flight never validated: it fails after pre-flight
  passed, or runs on the just-saved model; no data is damaged. It breaks
  the premise of
  [generation-pipeline.md → A run's settings](../generation-pipeline.md#a-runs-settings),
  "nothing changes them while the run is in flight", and of
  [Action rejection — defense in depth](../generation-pipeline.md#action-rejection--defense-in-depth),
  where a run settles "every dispatched user write". Pre-existing, raised
  in review of Slice 7.15 (2026-12-14). **Settled by** settling in-flight
  Story Settings saves at the gate before pre-flight, or having the phases
  read `ctx.runSettings.storySettings`.

- **The app-settings snapshot is readonly only at its top level.**
  `getAppSettings()` hands out the store's live collections, and
  `ReadonlyConfig` (`lib/stores/app-settings/app-settings.ts`) makes a
  `push` or an index assignment on them a type error, but a nested
  write such as `providers[0].apiKey = …`, `diagnostics.enabled = …` or
  `defaultStorySettings.chapterTokenThreshold = …` compiles. Since
  Slice 7.15 a run's snapshot holds those objects by reference for the
  whole run, so such a write would reach a running run's later phases.
  No writer does it today: each persists, then rehydrates through a Zod
  parse. Slice 7.15's "No copy" bullet calls an in-place mutation a type
  error. Pre-existing type, raised in review of Slice 7.15 (2026-12-14).
  **Settled by** a deep-readonly snapshot type, or recording that
  writers stay copy-and-rehydrate by convention.

- **A failed `Cancel & leave` leaves the dialog open with no message.**
  When `cancelStoryRuns` rejects, `useStoryLeaveGuard`'s `confirmLeave`
  (`hooks/use-story-leave-guard.ts`) logs
  `app.story_leave_cancel_failed` and clears `leaving`, so the dialog
  stays up with nothing said and a second press retries. Pre-existing,
  raised in review of Slice 7.15 (2026-12-14). Slice 7.15's
  `useOpenRouteStory` (`hooks/use-open-route-story.ts`), which asks
  before another story opens over a busy one, copies the same cancel and
  its silence (2026-12-15). **Settled by** an error line in the dialog,
  in both, or recording that a silent retry is enough.

- **Milestone 7b's hub entry plans a pop-back that can leave a busy
  story.** Slice 7b.4 has the hub entry go through `useSurfaceNavigate`,
  popping back to a hub already in the stack
  ([its slice](./milestones/07b-diagnostics-hub-probe/slices/04-hub-shell-calls-logs.md)).
  Since Slice 7.15, App Settings and the hub open over a busy story, and
  a hub in the stack can sit on the Library or on another story's
  screen; popping back to it removes the story's screens past both leave
  guards, the hole Slice 7.15 closed for `Open App Settings` by pushing
  when the App Settings below isn't on the story's stack
  ([its notes](./milestones/07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md#developer-decisions)).
  Raised in review of Slice 7.15's follow-up (2026-12-15). **Settled
  by** Slice 7b.4 taking the same rule, or recording why the hub
  differs.

- **Two older comments misdescribe their code.**
  `lib/pipeline/types.ts`' `storyId` / `branchId` comment on
  `PhaseContext` compares to a prior approach ("the generationStore
  self-lookup the interim narrative phase used"), which
  [`.claude/rules/code.md`](../../.claude/rules/code.md) bans, and
  `lib/ai/request-shape.test.ts`' `useRealResolve` says `getModel`
  "builds the named provider via the registry", while its mock builds
  it from the config the test holds. Both predate Slice 7.15, raised in
  its review (2026-12-14). **Settled by** rewording both.

- **The Memory panel says nothing when the engine refuses an action.**
  `reindexStoryNow`, `startStorySwap`, `resumeStorySwap` and
  `relabelStory` resolve
  `{ status: 'rejected', reason: 'generation in flight' }` when a turn
  starts between the click and the call
  (`lib/embedder-swap/app-deps.test.ts`'s user-origin hard gate pins
  all four), and their callers ignore the result: no toast, no log.
  Those are `handleReindexNow`, `handleReindexTarget` and
  `handleRelabel` in `components/story-settings/memory-panel.tsx`, and
  `resume` in `hooks/use-swap-resume-actions.ts`, which the story-open
  resume prompt shares. Older than Slice 7.16; found by its review
  (2026-12-15). **Settled by** toasting the refusal (`memory.busy`'s
  kind of line), or recording that the generation gate's disabled state
  makes it rare enough.

- **A failed listing opens an empty Switch embedder picker.**
  `MemoryPanel` builds its local candidates from `installed ?? []`
  (`components/story-settings/memory-panel.tsx`), and
  `Switch embedder` stays enabled while the listing has failed, so a
  local story's picker lists no local model, not even the current one
  (only a usable app-default provider embedder, if any), and the
  upgrade prompt's preselect of a local default waits for a row that
  never lands. Older than Slice 7.16; found by its review (2026-12-15).
  **Settled by** an empty or failed state in the pick list, or
  recording that the re-index reason's retry covers it.

- **`StoryEmbedderHealth`'s files-missing variant drops
  `ModelFilesMissing`'s link.** `lib/embedder/story-embedder-health.ts`
  types `model-files-missing` with independent
  `missingFiles: readonly string[]` and `corruptMeta: boolean` fields,
  where `ModelFilesMissing` (`lib/embedder/resolve-config.ts`) pairs
  `corruptMeta: true` with no files and `false` with at least one, so
  `{ corruptMeta: false, missingFiles: [] }` is representable and would
  read as files missing with none named. Older than Slice 7.16
  (Slice 7.8's type); found by its review (2026-12-15). **Settled by**
  `{ kind: 'broken' } & ModelFilesMissing`, whose one production
  constructor is now `brokenHealthOf`, through which every resolver
  failure maps.

- **An external `aventuras://` deep link decodes its query values a
  third time.** `extractExactPathFromURL` in expo-router's
  `build/fork/extractPathFromURL.js:99` decodes each `searchParams`
  value (already decoded once by `URLSearchParams`) and re-joins the
  pairs unencoded, so a value holding `&`, `=`, `#` or `%XX` splits the
  query or lands as a different value. In-app `router.push` links don't
  take that path; the App Settings route reads its link keys from the
  route's own params to avoid the hook's second decode, but an external
  link to a model id with those characters still arrives mangled. Found
  at Slice 7.7's Task 3 review (2026-12-15). Dev builds only:
  `lib/external-link.ts:6-12` drops external links in release, and for
  the initial URL that redirect runs before path extraction
  (`getLinkingConfig.js:68-72`). The decode has no try/catch, so a value
  whose once-decoded form holds a lone `%` throws `URIError` instead of
  arriving mangled. **Settled by** a deep-link entry that re-encodes
  values before the path is extracted, a patch, or recording that no
  external link carries such an id.

- **`P1`'s cached entry misleads in `model-lists.test.ts`.**
  `lib/actions/settings/model-lists.test.ts:37` gives the fixture's
  cached entry the id `'listed'` but no `listed: true`, which misleads
  now that the flag decides what the remove writer drops. Older than
  Slice 7.7 (M7.3's fixture); found by its review (2026-12-16). **Settled by**
  renaming the id or setting the flag, whichever the tests that read it
  mean.

- **`useReportedOpen` loses a second change in the same task.**
  `hooks/use-reported-open.ts:12` compares the next value against the
  last render's `open`, so a second change before a render is dropped:
  a `RowEditor` handle's `open()` then `close()` in one task on phone
  loses the close. Found at Slice 7.7's review (2026-12-16). **Settled
  by** comparing against a ref that the call updates, or recording that
  no caller changes twice in a task.

- **A short story's phone Sheet exits less than its height.**
  `.storybook/preview.tsx:67`'s `GestureHandlerRootView { flex: 1 }`
  sizes gorhom's container to the story's own height, so the Sheet in a
  short story slides out over less than its full height. Found at Slice
  7.7's review (2026-12-16). **Settled by** a root that fills the
  viewport, or recording that no story asserts the exit's distance.

- **The "RN-Web blurs after Enter" submit shim is copied five times.**
  `components/reader/branch-create-modal.tsx:59`,
  `components/app-settings/add-provider.tsx:278`,
  `components/reader/branch-rename-input.tsx:108`, and from Slice 7.7
  `components/app-settings/window-editor.tsx` and
  `components/app-settings/model-section.tsx`'s custom-id input each
  guard Enter on web, skip IME composition and `preventDefault` by
  hand. Found at Slice 7.7's review (2026-12-16). **Settled by** a
  shared helper (a hook or an `Input` prop), or recording that five
  copies are the right cost.

- **`touch.md` says horizontal hit slop never overlaps in `gap-2`
  rows; `IconAction` can.** `docs/ui/foundations/mobile/touch.md:199-201`
  says horizontal slop stays bounded so adjacent controls in `gap-2`
  rows never overlap, but `components/ui/hit-slop.ts:17-35` gives
  `IconAction` sm and md 10 and 8 px of horizontal slop, more than half
  of `gap-2` (8 px). On native the gap is narrower still: NativeWind's
  rem is 14 px there, so `gap-2` is 7 dp and two neighbouring 4 dp chip
  slops overlap by 1 dp; the arithmetic in `hit-slop.ts:9-10` assumes a
  16 px rem. Slice 7.7 widened its own model row's `×` gap after an
  Android tap on a chip's edge removed the row. Found at Slice 7.7's
  review (2026-12-16). **Settled by** shrinking the slop, widening the
  gaps, or rewording the doc to what the code does.

- **A reader-surface story comment misstates `useSystemEntryActions`.**
  `components/reader/reader-surface.stories.tsx:1675-1676` says the hook
  yields a fix "only for config-resolver and embedder failures", which
  was false before Slice 7.7 and is more so with `Set window`. Found at
  its review (2026-12-16). **Settled by** rewording or deleting the
  comment.

- **Five E2E specs read the stored providers each their own way.**
  `e2e/tests/provider-models.spec.ts:24` (Slice 7.7),
  `app-settings-providers.spec.ts:44-56`, `catalog-cors.spec.ts:87`,
  `settings-corrupt.spec.ts:43` and, from Slice 7.12,
  `provider-embedder.spec.ts:57-72` (its `cachedEmbeddingDim`) each
  query `app_settings.providers` and parse it by hand. Found at Slice
  7.7's review (2026-12-16). **Settled by** one reader in
  `e2e/harness/db.ts` that the five specs share.

- **The Providers landing's card settle is a copied timing.**
  `components/app-settings/providers-panel.tsx:64` waits a local 250 ms
  for `AccordionItem`'s native 200 ms transition, and its web wait
  matches the `accordion-` keyframe names that `tailwind.config.js`
  defines, so a change to either moves the landing's scroll without a
  failing test. Found at Slice 7.7's review (2026-12-16). **Settled
  by** a timing and name the accordion exports and the landing reads,
  or a settle signal from the accordion itself.

- **A reader entry's fix can reject across the document's bridge.**
  `handleFixSystemEntry` and `handleFixCutOff`
  (`app/reader-composer/[branchId].tsx:1911-1923`) run the fix inside
  `guardEdit` with no catch, so a throw from a `Fix profile`, config or
  embedder fix's `router.push` rejects into the reader document,
  unlogged and untoasted, against
  [`reader-document.md → Bridge contract`](../ui/patterns/reader-document.md#bridge-contract).
  `Set window` settles on its own since Slice 7.7's review; the other
  fixes push fixed routes, so a throw is unlikely. Pre-existing. Found
  at Slice 7.7's review (2026-12-16). **Settled by** a catch in both
  handlers that logs and toasts, as `dismissSystemEntry` does.

- **Android keeps announcing a `Button` as busy after it loads.** Two
  causes stack. A dropped `busy` key keeps its last native value, so
  `accessibilityState.busy` stays true; and React Native's
  `BaseViewManager.updateViewContentDescription` writes a content
  description only when its list is non-empty, so a `Button` with no
  `accessibilityLabel` can't clear "busy" even once `busy` is false.
  Seen on Slice 7.7's `+ Add custom model id` submit (2026-12-16), on
  Slice 7.14's picker `↻`, which has a label, so the boolean alone
  cleared it (2026-12-18), and on Slice 7.13's wizard, where Step 2's
  `Next` and Step 4's `Finish` read "busy" after the step before
  (2026-12-19). Since Slice 7.13's review `components/ui/button.tsx`
  always passes the boolean, and the wizard's primary and Step 3's
  `Test` carry explicit labels, which cleared it on the device. About
  30 other loading `Button`s have no label (for example
  `components/app-settings/model-section.tsx:431`, `app/wizard.tsx:421`,
  `components/history/history-tab-view.tsx:79`);
  `components/compounds/import-dialog.tsx:420-421` passes its own
  `accessibilityState`, which replaces `Button`'s;
  `components/reader/suggestion-strip.tsx:315` and
  `components/reader/peek/peek-head.tsx`
  (`aria-busy={lead.pending || undefined}`) set busy themselves.
  **Settled by** an explicit label on each loading `Button`, or
  `Button` deriving one from its text, and the boolean in the three
  that set busy themselves, each device-checked.

- **Google custom JSON aliases beyond Slice 7.11's reserved spellings
  stay unreserved.** `GEMINI` in `lib/ai/custom-json.ts:43-53` reserves
  `system_instruction`, `tool_config`,
  `generationConfig.max_output_tokens` and `generation_config` whole,
  but not `safety_settings`, while the app sends `safetySettings` on
  every Google call (`lib/ai/provider-options.ts:36-41`; the adapter
  places it at `node_modules/@ai-sdk/google/dist/index.js:3715`). The
  snake_case twins nested inside `generationConfig` (`top_p`,
  `thinking_config`, `response_json_schema`) go out beside the
  adapter's `topP`, `thinkingConfig` and `responseJsonSchema`
  (`index.js:3696-3711`). How Gemini treats the duplicate field is
  unverified. Found at Slice 7.11's implementation (2026-12-16).
  **Settled by** a probe of a duplicate field against Gemini, then
  reserving the aliases or leaving them to the user.

- **`reasoningIsEnforced` flags a NanoGPT `:thinking` id whose reasoning
  `none` turns off.** `lib/ai/reasoning.ts:28-33` treats any NanoGPT id
  ending in `-thinking` or `:thinking` as always reasoning. Slice 7.11's
  probe (2026-12-16, NanoGPT, the app's `streamText`):
  `qwen/qwen3.6-35b-a3b:thinking` at `none` reported 0 reasoning chars
  and 0 reasoning tokens against 2619 chars and 706 tokens at `high`,
  while `z-ai/glm-5.3:thinking` refused `none` outright ("GLM 5.3 always
  thinks and does not support disabling reasoning."). The form's hedged
  note (`modelSettings.reasoning.noneMayFail`, `locales/en/common.json:412`)
  shows on both. Found at Slice 7.11's implementation (2026-12-16).
  **Settled by** a per-id signal that separates the two, or keeping the
  hedge.

- **The whole Storybook vitest project aborts on many-core machines.**
  On a 24-core box (Slice 7.11's Task 6 debugging, 2026-12-16), with
  `VITEST_PW_DEBUG=1` and `DEBUG=vitest:browser:pool`, Chromium refuses
  a burst of requests with `net::ERR_INSUFFICIENT_RESOURCES`: module
  scripts and the tester iframes' own navigations, across several
  sessions within about 300 ms. A failed iframe navigation lands on a
  cross-origin error page, so the orchestrator throws `Cannot connect to
the iframe … Received URL: unknown due to CORS`
  (`node_modules/@vitest/browser/dist/client/__vitest_browser__/orchestrator-DM4mHHP0.js:170`),
  which ends the run, and queued files never run. Reproduced on main
  `d9486b402` (3 of 4 full runs failed, with 35, 95 and 121 refused
  requests) and on the branch without its new stories (1 of 4). Failures
  track fast runs (died 70-127 s in; passing runs took 144-217 s).
  vitest opens `min(12, cpus - 1)` tester sessions
  (`node_modules/vitest/dist/chunks/cli-api.Cjt90eJu.js:2392`): 12 here,
  3 on CI's 4-vCPU runner, which is green. `maxWorkers: 6`, Chromium's
  `--disable-features=MojoIpcz` and `taskset -c 0-5` did not fix it (two
  full runs still aborted). Unknown: which Chromium limit is hit, the
  per-process 2700 outstanding-requests cap or a failed response-buffer
  allocation. [The lesson on zero-failed-test files](lessons-learned/storybook-load-flake-zero-failed-tests.md)
  names a different cause, and this evidence does not settle the
  mechanism. Pre-existing. Found at Slice 7.11's implementation
  (2026-12-16). **Settled by** a fix to the session count or a retry for
  the refused burst, and the lesson revisited against it.

- **The provider model picker's broken favourite has no accessible name
  and no warning Tag.** A broken favourite row
  (`components/compounds/provider-model-picker.tsx:161-164`) shows only
  a warning icon, where
  [`provider-model-picker.md`](../ui/patterns/provider-model-picker.md)
  (line 264) asks for the trigger's warning Tag. Slice 7.14 owns the
  picker's other two departures but not this row. Pre-existing. Found at
  Slice 7.11's implementation (2026-12-16). **Settled by** the row
  gaining the Tag, or canon reworded to what the row shows.

- **Capability badges read an absent `reasoning` or `structuredOutput`
  as off; the model settings form reads it as unknown.** A Text row's
  `🧠` and `⚙` draw an undetected flag with no override as off
  (`components/app-settings/capability-badge.ts:45-53`), and a press
  flips it against `detected ?? false` (`:40-41`), so it cycles absent
  → `true` → absent and never stores `false`, per the two-state rule in
  [`app-settings.md → Models — split by capability`](../ui/screens/app-settings/app-settings.md#models--split-by-capability).
  The form and the wire read the same absent flag as unknown: reasoning
  shows with the capability-unavailable note, and `Native` takes no
  sent-anyway hint. OpenAI, NVIDIA NIM, OpenAI-compatible and custom ids
  never detect either flag, so the form's `Reasoning: not supported`
  state and the `Native` hint can't be reached there through the
  badges. Found at Slice 7.11's planning (2026-12-16). **Settled by** a
  three-state badge for both flags, as `toolCalling` has, or one
  reading of an absent flag across the badges, the form and canon.

- **The `'Narrative'` profile name is spelled out in more than one
  place.** `DEFAULT_NARRATIVE_PROFILE` sets `name: 'Narrative'`
  (`lib/db/app-settings/app-settings-defaults.ts:20`), and the defaults
  seed declares its own `NARRATIVE_NAME = 'Narrative'`
  (`lib/actions/settings/provider-defaults.ts:40`); the turn fixtures
  repeat it too (`lib/actions/turns/__tests__/fixtures.ts:68`). The
  interim `quickWireModel`'s copy went with it in Slice 7.11. The two
  production copies must agree, since the seed's duplicate-name check
  treats the narrative profile's name as taken. Found at Slice 7.11's
  implementation (2026-12-17). **Settled by** one exported constant in
  `lib/db` that both read.

- **`data-model.md`'s no-defaults reset still describes a global
  banner.** The `Undefined`, or no default provider, case ends "global
  banner aggregates" (`docs/data-model.md:2175-2176`), while
  [`app-settings.md`](../ui/screens/app-settings/app-settings.md#per-profile-error-states)
  says App Settings hosts no banner and the aggregate lives on the story
  list. Found at Slice 7.11's implementation (2026-12-17). **Settled by**
  that sentence naming the story list's banner, or dropping the clause.

- **A profile name differing only by non-ASCII case can land from a
  stale view.** The write-time guard compares `lower(trim(name))` in
  SQLite (`lib/actions/settings/profile-name-guard.ts`), and SQLite's
  `lower()` folds ASCII case only, while the panel's check,
  `sameProfileName` (`lib/ai/profile-names.ts:2`), folds with
  JavaScript's Unicode `toLowerCase`. So `Éclair` beside `éclair` lands
  only when the create or rename comes from a stale view of the
  profiles: the current panel refuses it, and the guard refuses every
  ASCII-case race. Kept as is by the developer (Q81: B). Found at Slice
  7.11's PR review (2026-12-17). **Settled by** ICU in SQLite, or a
  stored normalised name the guard compares, a profile schema change.

- **`BranchDeleteConfirm`'s accessible description may run its lines
  together.** `components/reader/branch-delete-confirm.tsx:71-72` builds
  the AlertDialog's description from separate `Text` children, the
  second prefixed with `\n\n`, and Testing Library's accessible
  description joins such children with no space: seen on Slice 7.11's
  profile delete confirm, built from this template ("…profile.This
  can't be undone."). The branch confirm's plays match each line with
  `stringContaining` (`components/reader/branch-delete-confirm.stories.tsx:50-51`),
  so they pass either way. What a real screen reader says is
  unverified. Slice 7.11's two dialogs that copied the template now pass
  one joined string. Pre-existing. Found at Slice 7.11's review
  (2026-12-17). **Settled by** a screen-reader check on web and
  Android, then one joined string here too, or the template kept if
  readers pause between the lines.

- **A custom-header change keeps a provider's cached embedding
  dimensions.** The endpoint wipe clears `cachedModels` only when the
  normalized endpoint changes
  ([milestone 7 → C2](milestones/07-providers-app-settings-onboarding/milestone.md#c2--settings-writes)),
  and `recordProviderEmbeddingDim` compares endpoints, not headers. A
  gateway that picks its upstream by a custom header keeps the old
  upstream's dimension after a header save, so every embed fails the
  size check loudly until `Clear model cache`. When the new upstream
  serves a model of the same dimension, the size check passes and
  vectors from an incompatible space are stored silently. That silent
  case belongs to a broader gap: the app can't tell that a different
  model now sits behind an unchanged model id and endpoint, header or
  not. An endpoint saved while a run embeds is the same gap: the run
  keeps the dimension it resolved (or probed) and each embed reads the
  provider live (milestone 7's C4), so a successor of another size
  fails the embed while one of the same size stores its vectors
  silently. Found at Slice 7.12's review (2026-12-16). **Settled by** a
  ruling on whether a header change joins the endpoint wipe and the
  probe record's guard, and on detecting a swapped upstream model at
  all.

- **A resumed swap counts staged rows whatever their dimension.** The
  swap engine treats a row staged for the target model as done by
  branch, row and target model alone. If the target's resolved
  dimension family changes between staging and resume (a capability
  change, a re-probe, a build whose swap rule differs), resume deletes
  the old vectors and publishes the new family with those rows invisible
  to retrieval until a full re-index
  ([`retrieval.md → Model swap UX`](../memory/retrieval.md#model-swap-ux)).
  Pre-existing; only a pending swap carried across such a change can hit
  it. Found at Slice 7.12's review (2026-12-16). **Settled by** resume
  validating or rebuilding staged rows for the family it will publish.

- **A stop on the provider embed path surfaces as a call failure.**
  `embedViaProvider` (`lib/ai/embedding.ts`) rejects a caller abort as
  `EmbedderCallError`, never `EmbedderCancelledError`, so
  `runSyncStage` (`lib/retrieval/sync.ts:93`) reports a stopped provider
  embed as an embedder failure. Per-turn retrieval's check of its own
  signal hides it there; a caller without that check would show the
  `Switch embedder` failure for a plain stop. Pre-existing. Found at
  Slice 7.12's review (2026-12-16). **Settled by** classifying a
  caller abort on the provider path as cancelled.

- **The dev seed stores a local embedder default with a provider id.**
  `lib/db/devtools/seed-dataset.ts:2173-2175` seeds
  `embeddingProviderId: 'prov_local'` beside a local default, a pair
  `setEmbedderDefaults` never writes (it stores `null` for local). On
  the seeded database, re-picking the same local model counts as a
  change and would drop a stored default `effectiveDim`; the seed stores
  none, so nothing shows today. Found at Slice 7.12's review
  (2026-12-16). **Settled by** seeding `embeddingProviderId: null`.

- **The `embedder.*` event list is stale.**
  [`observability.md → Subsystem emission inventory`](../observability.md#subsystem-emission-inventory)
  names three `embedder.*` kinds; the code emits fifty-seven.
  Pre-existing drift. Found at Slice 7.12's review (2026-12-16).
  **Settled by** regenerating the list from the code or pointing at a
  source of truth.

- **The `Custom…` caveat says "curated ladder".**
  `locales/en/wizard.json` → `memoryCost.customCaveat` reads "the
  model's curated ladder", while
  [`wizard.md → Memory cost`](../ui/screens/wizard/wizard.md#memory-cost--matryoshka-effective-dim)
  says "supported ladder", and the ladder is now the user-declared
  rungs. The shared effective-dim picker carries the copy into App
  Settings · Memory. Found at Slice 7.12's review (2026-12-16).
  **Settled by** rewording the value (C11 allows rewording).

- **App Settings · Memory can't store a native effective-dim default
  on phone.** An absent `default_story_settings.effectiveDim` means the
  platform suggestion
  ([`app-settings.md → Memory`](../ui/screens/app-settings/app-settings.md#memory),
  [`wizard.md → Memory cost — Matryoshka effective dim`](../ui/screens/wizard/wizard.md#memory-cost--matryoshka-effective-dim)),
  and on phone the suggestion is a rung. So a `Native` pick on the
  Memory card's effective-dim row removes the key, the phone wizard
  pre-selects the rung anyway, and the row then shows the suggestion.
  Desktop is unaffected, and each story can still pick native in the
  wizard. Accepted at Slice 7.12's planning (2026-12-16, its D3).
  **Settled by** an explicit stored value for native in
  `default_story_settings`, a data-model change for a design session.

- **Story Settings shows a stale save as an error.**
  `components/story-settings/memory-panel.tsx:376` and
  `components/embedder/embedding-upgrade-host.tsx:157` show
  `storySettings:save.stale` with `toast.error`, while every App
  Settings surface shows its stale copy as `toast.warning` and
  [C2](./milestones/07-providers-app-settings-onboarding/milestone.md#c2--settings-writes)
  says a stale store is never a failure. Pre-existing. Found at Slice
  7.12's implementation (2026-12-17). **Settled by** a ruling on the level of
  Story Settings' stale write.

- **`Clear model cache` did not take on Android.** In Slice 7.12's
  Android check (2026-12-17, the slot's AVD, debug APK) a
  `Clear model cache` tap left the pulled device database with the
  provider's `cachedModels` still holding `embeddingDim 768`, so the
  implementer emptied them by editing the database. Unexplained: a
  missed tap, a failed write, or a rewrite after the clear. Not
  reproduced. **Settled by** repeating the tap on a device and reading
  the row after it.

- **Two hyphenated words in App Settings' canon render with a space.**
  `docs/ui/screens/app-settings/app-settings.md:906` ("warn-and-" /
  "confirm") and `:1495` ("random-" / "access") break a hyphenated
  word across lines, so each renders as "warn-and- confirm" and
  "random- access". Pre-existing. Found at Slice 7.12's review
  (2026-12-17). **Settled by** rejoining each word on one line.

- **A wizard assist error's `Details` crashes on Android.** Tapping
  `Details` under a failed assist call (seen on Suggest tone)
  on the slot AVD's debug build raised a render error,
  `_domNode.scrollIntoView is not a function`, from `useRevealOnOpen`
  in `components/compounds/entry-card-system.tsx:53`: `domNode`'s
  `instanceof HTMLElement` check passes on native, where the node has
  no `scrollIntoView`. The file's comment says it renders only inside a
  web document, but `components/wizard/ai-assist.tsx` imports its
  `DetailsDisclosure` for every platform. Pre-existing. Found at Slice
  7.12's review (2026-12-17). **Settled by** a native-safe reveal, or
  a disclosure the wizard can use on native.

- **Three loose types the embedder code builds on.**
  `EmbeddingTarget.providerId?: string | null`
  (`lib/db/stories/settings-ops.ts`) lets `null` and `undefined` both
  mean absent, and the swap gate silently skips a provider target with
  either; `buildStorySettings`' `effectiveDim?: number | null`
  (`lib/db/stories/story-settings-defaults.ts`) does the same; the E2E
  mock's `requests: MockRequest[]` (`e2e/harness/mock-llm.ts`) is
  mutable where every spec only reads it. Pre-existing, per
  [`code-conventions.md → Type design`](../code-conventions.md#type-design).
  Found at Slice 7.12's review (2026-12-17). **Settled by** one
  absent value for each, and a `readonly` request log.

- **Small duplications in the embedder UI.** Slice 7.12's review left
  six for a later pass, each a shared form in another file:
  `clampEffectiveDim(stored, native) ?? suggestion` in both
  `components/compounds/embedder-default-card.tsx` and
  `components/wizard/memory-cost-disclosure.tsx`; a probe result's
  `{ kind, message }` built in the card, `matryoshka-editor.tsx` and
  `components/story-settings/use-swap-target-probes.ts`; `rungsOf`
  (`components/app-settings/matryoshka-badge.ts`) repeating
  `dimLadder`'s filter, dedupe and sort; `PROBING` defined in both
  `components/embedder/swap-dialog.tsx` and
  `use-swap-target-probes.ts`; the `^\d+$` check twice in
  `lib/embedder/matryoshka.ts` and once in
  `components/app-settings/batch-limit-draft.ts`; and
  `runTimeEmbeddingProbeConfigured`, exported from `lib/pipeline` for
  tests only, without the `__` its sibling reset has. Found at Slice
  7.12's review (2026-12-17). **Settled by** one helper or constant for
  each.

- **A disabled button's reason reaches no web assistive tech.**
  `components/ui/button.tsx` passes `disabledReason` as a `title` on
  its `ReasonTooltip` wrapper and as the Pressable's
  `accessibilityHint`, which react-native-web drops (its
  `createDOMProps` maps no hint), so on web the reason is a hover
  tooltip only: no accessible description, and a disabled button takes
  no focus to show it. App-wide and pre-existing; a play can assert
  only the tooltip. Found while giving the swap dialog's failed probe
  its reason (PR #888, 2026-12-18). **Settled by** an `aria-description`
  (or a described-by line) on web in `Button` and the other primitives
  that take `disabledReason`, as its own change.

- **The mock's `/models` route answers NanoGPT's key check.**
  `catalogBody` in `e2e/harness/mock-llm.ts` serves any `GET` ending
  `/models`, NanoGPT's key-check route `/personalized/v1/models`
  included, so a NanoGPT `Test` at the mock always passes its key
  check. No spec hits it today. Found at Slice 7.13's harness work
  (2026-12-18). **Settled by** the first spec that drives NanoGPT
  through the mock, answering that route as the provider does.

- **A lib module carries a UI routing note.** `lib/embedder/gate.ts`
  (`:10`) says "'provider-missing-endpoint' is fixed on the providers
  tab, not the memory tab", a screen's routing in a module that knows
  no screens; `embedderGateSettingsHref` in
  `components/app-settings/settings-links.ts` now owns it. Found at
  Slice 7.13's review (2026-12-18). **Settled by** dropping the note
  from the lib comment.

- **The milestone's C6 undercounts the gate's links.**
  [`milestone.md`](./milestones/07-providers-app-settings-onboarding/milestone.md)
  C6, "Links that exist today keep working", says the gate pushes only
  `tab=memory` and `tab=embedding-models`; it also pushes
  `tab=providers` for `provider-missing-endpoint`. Found at Slice
  7.13's review (2026-12-18). **Settled by** the sentence naming the
  third tab.

- **React Compiler 1.0.0 miscompiles a read-then-clear of a
  module-level `let` in a hook closure.**
  `useState(() => { const b = x; x = null; return b })` compiles to a
  hoisted `_temp` that clears first and returns `null`. Shipped code
  doesn't do this (`takePendingLanding` isn't a hook). Found at Slice
  7.13 (2026-12-18). **Settled by** a lessons-learned entry if it
  recurs.

- **`platform.md` still sets `KeyboardAvoidingView` as the screen
  baseline.** [`platform.md`](../ui/foundations/mobile/platform.md)
  (Keyboard avoidance, around `:27` and `:146-180`) gives Android
  `behavior="height"`; the code and
  [`keyboard-resize-mode-must-be-claimed.md`](./lessons-learned/keyboard-resize-mode-must-be-claimed.md)
  say KAV `height` double-corrects under the claimed resize mode, and
  screens use `KeyboardInsetColumn`. Found at Slice 7.13's review
  (2026-12-18). **Settled by** the section describing
  `KeyboardInsetColumn`.

- **`scripts/e2e.ts` reads Playwright's flags as spec-path filters.**
  Everything after pnpm's `--` is a filter, so
  `pnpm test:e2e -- e2e/tests/x.spec.ts --grep foo` silently widens the
  run, and [`testing.md`](../testing.md) doesn't say so. Found when a
  mis-scoped run sent two keyless `GET https://openrouter.ai/api/v1/models`
  from an unrouted native-route case (Slice 7.13, 2026-12-18).
  pnpm passes the literal `--` on and the script forwards argv as is,
  so Playwright reads everything after it as filters. **Settled by**
  the script dropping a leading `--` before it forwards, or
  `testing.md` naming the trap.

- **A locator comment names a test id the narrative card lacks.**
  `e2e/locators/settings.ts` (around `:359`): the `profileCard`
  comment says the narrative card is reachable through
  `profile-card-<id>`; only agent cards carry that id
  (`components/app-settings/agent-profile-card.tsx:140`), and the
  narrative card uses `narrative-profile-card`. Found at Slice 7.13's
  review (2026-12-18). **Settled by** the comment naming agent cards
  only.

- **Onboarding pieces that need one home.** Slice 7.13's closing
  simplifier pass left these, each needing a shared module or
  component rather than a pick among its copies: the step heading
  (title, rule, optional intro), repeated in the four step components
  under `components/onboarding/`; the web focus hand-off to an error
  region on `Retry`, in `provider-config-step.tsx` and
  `embedder-step.tsx`, close to the shell's `reclaimLostFocus`; the
  story helpers (`WAIT`, `isDisabled`) repeated across the five
  onboarding stories files; the reducer-state fixtures shared by
  `onboarding-machine.test.ts` and `wizard-chrome.test.ts`; and
  `e2e/tests/app-settings-profiles.spec.ts`'s own `StoredSettings` and
  `readSettings`, which `e2e/harness/stored-settings.ts` now covers.
  Found at Slice 7.13's review (2026-12-19). **Settled by** one sweep
  that gives each a home.

- **The overlay list re-scrolls a hand-scrolled list when its sections
  change while a row is highlighted.** In `SearchableOverlayList`, the
  highlight effect (`components/ui/searchable-overlay-list.tsx`, the
  `align: 'auto'` scroll that keeps the keyboard-highlighted row in
  view) runs again whenever `items` changes while any row is
  highlighted (a typed query highlights its first match; an arrow key
  highlights with no query), so a list the user scrolled by hand jumps
  back to the highlighted row whenever a consumer's `sections` change
  identity, a provider refresh landing among them. The same effect
  follows the highlight's reset to the first row when a refresh drops
  the highlighted row, and with a host that keeps its sections in React
  state that reset commits after a section `scrollRequest` and undoes
  it (probed at Slice 7.14's review; the zustand-backed form landed
  correctly). Pre-existing. Found at Slice 7.14's planning
  (2026-12-18). **Settled by** the effect following the highlight's own
  user-driven changes only, not a new `sections` identity or a reset.

- **Writers that can still point at a provider a delete just
  removed.** The delete's in-batch guard covers only its own order.
  Slice 7.14 guarded the default embedder's commit
  (`commitProviderEmbedderDefault`), a swap's final write, Wizard
  Finish's creation batch, a relabel (`relabelModel`) and a settings
  repair that copies the app's embedder (`resetStorySettings`); two
  writers of a deletion blocker still write it with no check that the
  provider is stored: `setDefaultProvider`
  (`lib/actions/settings/providers.ts`), a live race (a Set as default
  landing after `deleteProvider` leaves `default_provider_id` naming a
  gone provider), kept here at the slice's review; and
  `setEmbedderDefaults` (`lib/actions/settings/embedder.ts`), latent,
  since both live callers write the local backend with no provider.
  Unguarded on purpose, since none writes a blocker the delete could
  outrun: `startSwap`'s marker and phase 1 (a marker never blocks, and
  phase 2 refuses); `saveStorySettingsSession`'s Models save (an
  override naming a removed provider is the state a delete leaves by
  design); a repair carrying the story's own embedder (that reference
  blocks the delete itself); `duplicateStory` (copies a non-draft
  source's reference inside its own batch); and `addProviderOps` (its
  `COALESCE(default_provider_id, …)` names the provider the same
  statement inserts). Also latent: `saveStorySettingsSession` and
  `updateStorySettings` (`lib/actions/stories/update-story-settings.ts`)
  accept `embeddingBackend` and `embedding_provider_id`, since both are
  in `storySettingsSchema`, so a future section that contributes them
  writes a story blocker unguarded; no section does today. Two routes
  make the `setDefaultProvider` race reachable or worse: a card the
  store still shows after a delete whose re-read failed still offers
  `Set as default`, and a default left naming a gone provider no longer
  blocks deleting the last provider, so canon's `providers[].length ≥ 1`
  invariant (which falls out of the default blocker) breaks too. Found at
  Slice 7.14's planning (2026-12-18), narrowed at its review. **Settled
  by** a reference guard on `setDefaultProvider`, and on
  `setEmbedderDefaults` or the story settings save once a caller writes
  a provider, in `persist.ts`'s guarded shape or through
  `runProviderGuardedBatch` (`lib/db/app-settings/provider-stored-ops.ts`).

- **Story Settings links are still written by hand outside C6's
  builders.** `components/app-settings/settings-links.ts` builds the
  Models row's link (`storySettingsSlotHref`, which encodes the story
  id), but 14 other `/story-settings/<id>` links are template strings
  at their call sites, none encoding the id: the bare screen from
  `app/chapter-timeline/[branchId].tsx`, `app/world/[branchId].tsx`,
  `app/plot/[branchId].tsx`, `app/reader-composer/[branchId].tsx` and
  `components/compounds/go-to-group.ts` (the Actions menu's Go to); the
  `?tab=memory` link from those four routes, from
  `components/reader/system-entry-actions.tsx` (the embed-failure fix),
  `components/compounds/embedding-models-panel.tsx`,
  `components/embedder/embedding-upgrade-host.tsx` and
  `components/embedder/swap-resume-host.tsx`; and `?tab=about` from
  `app/index.tsx`. Found at Slice 7.14's planning (2026-12-18).
  **Settled by** a `storySettingsTabHref(storyId, tab)` builder beside
  the slot one, and those call sites moved onto it.

- **Two picker rows can share an id.** `pickerRowId`
  (`components/compounds/provider-model-picker-scroll.ts`) joins the
  source, provider id and model id with `-`, so model `c` under
  provider `a-b` and model `b-c` under provider `a` both read
  `provider-a-b-c`, as the `rowId` it was copied from did. A collision
  gives the substrate two rows sharing one highlight and selection key.
  Latent: it needs one provider id to be another's followed by `-`
  and more, which generated ids (`prov_<uuid>`, `lib/ids/generate.ts`)
  never are. Pre-existing. Found at Slice 7.14's review (2026-12-18).
  **Settled by** an id that can't collide, such as a JSON tuple.

- **A narrative row with no override shows the run gate's reason
  nowhere.** `SearchableOverlayList` adds the disabled-reason tooltip
  only on Shape 1's trigger; the Shape 2 dialog ignores
  `disabledReason`, and `ProviderModelPicker` renders its own trigger,
  which shows none. During a run a Story Settings row with no override
  has its picker disabled with no stated reason, where an override
  row's fields carry the form's tooltips. Found at Slice 7.14's review
  (2026-12-18). **Settled by** the picker's trigger wrapping itself in
  the reason tooltip, as Shape 1's does.

- **`CTX` in the Providers panel test can't tell the injected context
  from the default.** `components/app-settings/providers-panel.test.tsx`
  defines `CTX` as its own object with the same members as the panel's
  `DEFAULT_CTX`, and `toHaveBeenCalledWith(..., CTX)` compares deeply,
  so no such assertion in the file would fail if the panel used its
  default instead of the `ctx` prop. Pre-existing pattern. Found at
  Slice 7.14's review (2026-12-18). **Settled by** `toBe` on the call's
  argument, or a `CTX` whose members differ from the default's.

- **A phone Sheet row anchor can land off by a stale header metric.**
  `initialScrollRowId` on the phone Sheet
  (`SheetNativeList` in `components/ui/searchable-overlay-list.tsx`)
  still goes through `scrollToLocation`, whose sticky-header offset
  reads a header metric that can go stale after an index shift; the
  section anchor now lands from the cells' own layouts instead. Low
  impact on a fresh open. Found at Slice 7.14's device check
  (2026-12-18). **Settled by** the row anchor landing from the cells'
  layouts as the section anchor does.

- **A local-backend story can carry an `embedding_provider_id`.**
  `buildStorySettings` (`lib/db/stories/story-settings-defaults.ts`)
  copies `app.embeddingProviderId` whatever the backend, while
  `docs/data-model.md` (`stories.settings`) says the key is null or
  undefined when `embeddingBackend` is `local`. The dev seed's app
  settings hold a local backend with `embeddingProviderId:
'prov_local'` (the seed entry above), so a story created in the app
  on a seeded database carries it; the seed's own stories don't.
  `resetStorySettings` already drops the key on local. Harmless to the
  embedder today (a local story's resolver ignores it) but it reads as a
  provider reference to a scan. Found at Slice 7.14's review
  (2026-12-19). **Settled by** `buildStorySettings` omitting the key on
  a local backend, as the reset's repair path does, beside the seed
  fix above.

- **The wizard's embedder gate dialog has no canon section.** Finish's
  commit-time gate re-check (`components/wizard/finish.ts`, handled in
  `app/wizard.tsx`) and the wizard's entry both drop an unusable
  embedder to the "Set up an embedder to create stories" dialog
  (`EmbedderGateBlocked`). `wizard.md → Embedder-unavailable on Finish`
  names it and its exits in one paragraph, but no section gives its
  bodies per reason or its layout. Found at Slice 7.14's review
  (2026-12-19). **Settled by** a wizard section for the gate dialog.

- **A refused or failed settings repair still logs as repaired.**
  `resetStorySettings` (`lib/actions/stories/reset-settings.ts`) logs
  `action_layer.story_settings_repaired` before its repair batch runs,
  so a batch that fails, a provider-stored refusal among them, leaves a
  "repaired" record for a blob that was never overwritten. Pre-existing.
  Found at Slice 7.14's review (2026-12-19). **Settled by** logging
  after the batch commits, keeping the issue paths read before it.

- **A provider with no rows has no `↻` in the model picker.**
  `ProviderModelPicker` (`components/compounds/provider-model-picker.tsx`)
  skips a provider section with no visible row, unfiltered too, so a
  provider with nothing fetched (or a cleared cache and no custom ids)
  draws no header and so no section `↻`, the case where a refresh helps
  most; the provider card's `⟳` in App Settings still refreshes it.
  Canon is silent on empty provider sections. Pre-existing section
  policy. Found at Slice 7.14's review (2026-12-19). **Settled by** a
  canon call on whether an empty provider section renders its header
  with `↻` (and an empty-state line), then the picker following it.

- **A provider embedding target may carry no provider id.**
  `EmbeddingTarget.providerId` (`lib/db/stories/settings-ops.ts`) is
  `string | null | undefined` whatever the backend, as is the flat
  `embedding_provider_id` in `StorySettings`, so the provider-stored
  guards Slice 7.14 added (swap phase 2, relabel, Finish, the settings
  repair) skip a provider-backed target whose id is missing rather than
  refuse it. No writer is known to produce one. Pre-existing type. Found
  at Slice 7.14's review (2026-12-19). **Settled by** a target type that
  requires the id when the backend is `provider`.

- **`fromOverride` on a provider error is tied to its hint by a
  comment only.** `PipelineError`'s provider variant
  (`lib/pipeline/types.ts`) carries `fromOverride?` documented as set
  with the capability hint, but the type allows it alone; Slice 7.14's
  review made `target` a union with the hint and left this older field.
  Pre-existing. Found at Slice 7.14's review (2026-12-19). **Settled
  by** `fromOverride` joining the hint's arm of that union.

- **A provider gone before an embedding probe starts reads as an
  embedder that couldn't start.** `probeEmbeddingDimForProvider`'s
  pre-check (`lib/actions/settings/embedder.ts`, "Provider … is not
  configured") returns kind `init`, so the surfaces show
  `The embedder couldn't start…`, while a provider removed during the
  probe now reads as `provider-removed`. Reachable after a provider
  delete, e.g. Story Settings · Memory re-checking a switch target.
  Pre-existing. Found at Slice 7.14's review (2026-12-19). **Settled
  by** the pre-check returning `provider-removed`, with copy that fits
  both moments (`The provider was removed.`).

- **Shape 2's web popover doesn't trap focus as canon says.**
  `searchable-overlay-list.md → Shape 2` says the substrate opts its
  Popover into the focus trap, so Tab cycles the search field, any
  section-header control and the footer; the desktop and tablet web
  popover (`components/ui/searchable-overlay-list.tsx`) is the
  non-modal rn-primitives Popover, as its own comment says, and nothing
  cycles Tab inside it, so Tab past the footer leaves the overlay.
  Read from the code, not probed. Pre-existing. Found at Slice 7.14's
  review (2026-12-19). **Settled by** the popover trapping focus as
  canon says, or canon describing a non-modal popover.

- **Small duplications Slice 7.14 left for want of a shared home.**
  The slice review's simplifier skipped each because it needs a new
  module or a file main owns:
  - the `slot` parsers: `LANDING_SLOTS` / `parseLandingSlot`
    (`components/story-settings/tabs.ts`) and `STORY_SLOTS` /
    `isStorySlot` (`components/reader/system-entry-actions.tsx`) both
    check a string against the story slots, while `lib/ai`'s
    `isStoryOverrideTarget` only takes a typed target;
  - the guarded-provider expression in `createStoryWithBranch` and
    `resetStorySettings` (`lib/actions/stories/`), about three lines;
  - the four `*ProviderRemovedError` classes, which a shared base would
    let `components/embedder/engine-failure-copy.ts` test once.
    Found at Slice 7.14's review (2026-12-19). **Settled by** a string
    guard for story slots in `lib/ai` and the other two folded where a
    third caller appears.

- **`SheetNativeList` carries the phone Sheet's whole scroll-anchor
  machinery inline.** `components/ui/searchable-overlay-list.tsx`
  passed 2,100 lines, about 250 of them Slice 7.14's section landing
  (`LayoutReportingCell`, the measured landing, the fallback warning),
  reworked across several device rounds. Splitting it isn't a safe
  behaviour-preserving change while no automated test runs the native
  Sheet's list. Found at Slice 7.14's review (2026-12-19). **Settled
  by** extracting the anchor logic into its own module once the native
  path has a test harness or a device check to hold it.

- **A cross-provider swap onto the same model id and dimension
  overwrites the source vectors in place.** The swap engine
  (`lib/embedder-swap/engine.ts`, `runPhases` and `cancelSwap`) treats
  matching model ids as one vector space (`sameModel` compares model
  ids only), so a switch to another provider serving the same model id
  at the same dimension stages as an in-place re-index
  ([`retrieval.md → Model swap UX`](../memory/retrieval.md#model-swap-ux)).
  If the two providers' vectors differ, a `Cancel switch` can't restore
  the source index, and a delete of the target mid-swap (Slice 7.14's
  provider deletion; the final write then refuses it) forces that
  cancel. Pre-existing. Found at Slice 7.14's review, from CodeRabbit
  (2026-12-19). **Settled by** comparing embedder identity (backend,
  provider and model) rather than the model id for the in-place path,
  or canon stating that one model id is one vector space.

- **The embedder commit's stale-record fallback doesn't hold the
  probed dimension.** When the dimension record lands but its store
  re-read fails, `commitProviderEmbedderDefault` commits through
  `commitAfterStaleRecord` (`lib/actions/settings/embedder.ts`), whose
  guard checks only that some dimension is held at the probed endpoint;
  the stale error carries no dimension to hold. So if a second probe
  replaced the dimension in that window, the default commits with the
  newer one and returns it read from the store, so the result and the
  store agree, where the normal path refuses a replaced dimension as
  `endpoint-changed` (`app-settings.md → Memory` says the commit
  refuses when that dimension moved). The stale path is Slice 7.12's;
  Slice 7.14's Q89 guard covered the normal path. Found at Slice 7.14's
  review, from CodeRabbit (2026-12-19). **Settled by** the stale error
  carrying the recorded dimension and the fallback's guard holding it,
  or canon naming the stale path's newest-dimension commit.
