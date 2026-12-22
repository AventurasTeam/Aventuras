# Slice 7b.1 — The capture engine

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** none. Startable on day one.
- **Blocks:** [Slice 7b.4](./04-hub-shell-calls-logs.md), whose Call log
  and Logs rows show this slice's fields, and
  [Slice 7b.6](./06-per-turn-inspector.md), whose turn tree reads its
  anchors and summaries.
- **Contracts:** provides
  [C1](../milestone.md#c1--what-the-sinks-hold) and
  [C6](../milestone.md#c6--a-failed-writes-table-row-and-constraint)
  whole. Follows [C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon).
- **Gated by C8:** no longer. The `bodyCaptured` field (R4) and the
  mapper's code (R3) waited on those rulings' canon text, which landed
  2026-12-04.
- **Shares files with Milestone 7, and one doc line with Slice 7b.2,
  unordered ([C7](../milestone.md#c7--shared-files)).** Different lines in each;
  the second to land rebases and keeps the other's (Acceptance criteria,
  "Shared files").
  - `lib/pipeline/runtime/orchestrator.ts` and `lib/pipeline/types.ts`
    with
    [Slice 7.15](../../07-providers-app-settings-onboarding/slices/15-run-settings-leave-rule.md):
    both edit `runNode` and `runPhases`, and 7.15 adds a required
    `PhaseContext` field beside this slice's `Pipeline.anchorMode`.
  - `periodic-classifier.ts`, `suggestion-refresh.ts` and `per-turn.ts`
    under `lib/pipeline/definitions/`, with 7.15, 7.1
    (`periodic-classifier.ts`, `per-turn.ts`), 7.3 (`per-turn.ts`) and
    [Slice 7.7](../../07-providers-app-settings-onboarding/slices/07-model-lists-capability-editors.md)
    (`cutOffMark` in `per-turn.ts`).
  - `lib/ai/transport/fetch.ts` with
    [Slice 7.6](../../07-providers-app-settings-onboarding/slices/06-provider-adapters.md),
    whose custom-JSON merge goes in the same function, and 7.3.
  - `lib/diagnostics/index.ts` and
    `lib/diagnostics/sinks/http-call-sink.test.ts` with 7.2 and
    [Slice 7.3](../../07-providers-app-settings-onboarding/slices/03-settings-write-layer.md)
    (the secret-registration exports, a custom-header case) and
    [Slice 7.10](../../07-providers-app-settings-onboarding/slices/10-language-data-about-diagnostics.md)
    (`isDevDiagnosticsForced`).
  - `electron/main.ts` with 7.10, 7.2, 7.5 and 7.8. This slice
    registers the rejection handlers before `boot()` runs and leaves the
    boot chain's `.catch` as canon has it; 7.10 rebuilds that `.catch`'s
    dialog from the stored language and builds the menu after
    `initDb()`.
  - `observability.md`'s `retrieval.*` inventory line with
    [Slice 7b.2](./02-probe-capture-simulator.md), which adds
    `retrieval.unexpected_failed` to it.
  - The two `NativeApi` copies, `electron/preload.ts` and
    `electron/native/bridge-sync.test.ts` with 7.10 (the OS version
    member).
  - `app/_layout.tsx` with 7.7, 7.9, 7.10 and 7.13.
  - `lib/embedder/download/model-card.ts` with
    [Slice 7.8](../../07-providers-app-settings-onboarding/slices/08-local-embedder-install.md).
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  Different lines in each; the second to land keeps the other's
  (criterion 37).
  - The run summary type: `lib/diagnostics/types.ts`, the turn-capture
    sink and the diagnostics barrel, with
    [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
    and
    [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md).
    Whichever of the three lands first builds `TurnCaptureSummary` and
    `recordSummary` whole, to C1, and the others keep them
    ([Open questions](../milestone.md#open-questions), "What Milestone 7c
    takes from this one").
  - `periodic-classifier.ts` with 7c.6, which moves the pass's summary
    from after the empty-window return (`:201-214`), where this slice
    records it, to after its prompt fit, with the fitted window's
    positions.
  - With 7c.7: the `per-turn.ts` pipeline literal (`:606-615`), where it
    adds `chapter-summary-regen` to the `blockedBy` beside this slice's
    `anchorMode`; `lib/pipeline/types.ts` (the kind in `BlockingKind`,
    its input in `PipelineInputMap`, a `metadata_progress` event); the
    orchestrator's `handleEvent`, which gains a `metadata_progress`
    branch; `chapter-close-metadata.ts`, where it lifts the part cut
    into `cutChapterRangeParts` and this slice records after
    `nextSequenceNumber`; and `eslint.config.js`, where it adds one name
    to a list and this slice edits a comment.
  - `chapter-close-boundary.ts` with
    [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md),
    which reads the lore cap at the top of `closeBoundaryPhase`
    (`:82-87`) while this slice records summaries in the two park
    functions (`:30-76`).
  - `per-turn.ts` with
    [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md),
    which passes `blockCutOff` into the narrative report's build
    (`:466-475`).
  - `app/_layout.tsx` with
    [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md),
    which mounts `<LeadPickerHost />` after `<ChapterOverlaysHost />`.
- **Size:** about 21 tasks. The call buffer 4 (the store's mark,
  `errorName` and the barrel; the tiers; the byte ceiling;
  `bodyCaptured`); the captures 5
  (anchors, the summary type, the close's sites, the pass's and the
  refresh's sites, durations and reasons with the grouping test); main's
  log 6 (`LOG_SUBSYSTEMS` with `ingestMainLog`, main's emitter, the
  rejection handler with its switch, the bridge copies and preload, the
  renderer bridge and its mount, the E2E spec with the packaged check);
  the mapper 4 (the failure text, the typed error, the parser on the
  port, the orchestrator's fields); R5's helper 1; canon and comments 1.
  The layout's 17 counted the mapper as 2 and main's log as 5. If
  planning lands past 24, the split is main's log: its six tasks become a
  slice of their own (or the upper of two stacked PRs), since they share
  only `lib/diagnostics/kinds.ts`, the barrel and `app/_layout.tsx` with
  the rest.

## Goal

The sinks hold what the hub will show. This slice delivers a call buffer
that never locks (500 rows, canon's three eviction tiers, a byte ceiling
that strips bodies and keeps rows, and a mark for the newest whole-row
eviction of a run's call); a native streamed call marked as never having
had its body captured (R4); an anchor and a typed summary on every run, a
duration on every phase exit and a concise reason on every abort;
Electron main's log emitter and unhandled-rejection handler, drained into
the renderer's log over a new bridge channel; a failed database write
that names its table, row and constraint on the log entries that report
it (R3); and a log line for a failed Hugging Face request (R5). Nothing
here renders: the hub's tabs are 7b.4's and 7b.6's.

## Background

Canon's sinks are ahead of the code. The call buffer caps at 200 and
never evicts a call whose run still has a capture
(`lib/diagnostics/sinks/http-call-sink.ts:9,42-68`), so once resident
runs fill it every new call is dropped. Every capture starts with no
anchor (`lib/pipeline/runtime/orchestrator.ts:183`), so a chapter close
or a classifier pass is a turn of its own, and no phase writes a summary.
Electron main has no structured log: nothing in `electron/main.ts`
handles a rejection, and nothing carries a record to the renderer. A
failed write reaches the log as SQLite's message alone, wrapped one frame
after the throw (`orchestrator.ts:203-205,226-230`), because nothing
there holds the write it failed on.

## Required reading

- [milestone.md → C1](../milestone.md#c1--what-the-sinks-hold) and
  [C6](../milestone.md#c6--a-failed-writes-table-row-and-constraint),
  whole
- [milestone.md → C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon)
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "The call buffer never locks", "Every run groups under a turn",
  "Main-process errors reach the log" and "A failed write names what
  failed"
- [milestone.md → Open questions](../milestone.md#open-questions): R3,
  R4, R5, "Facts a slice's first task settles" and "What Milestone 7c
  takes from this one"
- [observability.md → `httpCallSink`](../../../../observability.md#httpcallsink),
  its [Streaming](../../../../observability.md#streaming) and
  [Ring buffer behavior](../../../../observability.md#ring-buffer-behavior)
- [observability.md → `turnCaptureSink`](../../../../observability.md#turncapturesink),
  its [Anchor attribution](../../../../observability.md#anchor-attribution),
  [Run summary and outcome reporting](../../../../observability.md#run-summary-and-outcome-reporting)
  and [Eviction](../../../../observability.md#eviction)
- [observability.md → Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory)
  (the kinds this slice adds and the lines it corrects)
- [observability.md → Store ownership and gate wiring](../../../../observability.md#store-ownership-and-gate-wiring),
  [Wipe semantics](../../../../observability.md#wipe-semantics) (what
  `clearBuffers()` resets, the new mark included) and
  [Performance budget](../../../../observability.md#performance-budget)
  (the ring-buffer line this slice corrects)
- [observability.md → Console mirroring](../../../../observability.md#console-mirroring)
- [observability.md → Main-process emit (Electron)](../../../../observability.md#main-process-emit-electron)
  and its four subsections:
  [Wire shape](../../../../observability.md#wire-shape-and-windownative-bridge),
  [Main-process emitter](../../../../observability.md#main-process-emitter-and-pre-attach-buffer),
  [Unhandled-rejection handler](../../../../observability.md#main-process-unhandled-rejection-handler)
  and [Renderer ingestion](../../../../observability.md#renderer-ingestion-and-boot-subscription)
- [observability.md → Privacy](../../../../observability.md#privacy):
  its paragraph on main-process records and `knownSecrets`
- [generation-pipeline.md → Fatal error categories](../../../../generation-pipeline.md#fatal-error-categories)
  (the `action-layer` fields)
- [diagnostics.md → Buffer-truth indication](../../../../ui/screens/diagnostics/diagnostics.md#buffer-truth-indication-on-cross-cut-sections-per-turn-inspector)
  and [Row expansion (Call log)](../../../../ui/screens/diagnostics/diagnostics.md#row-expansion--tablet-call-log):
  what the mark and the two body flags drive, built later
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure)
  (the barrel, and the one deep import `lib/pipeline` may make) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Launch modes](../../../../testing.md#launch-modes): an
  `electron/` edit needs `pnpm electron:compile` before an E2E run means
  anything
- [A JSON value that crosses a scalar subquery needs `json()` → How to apply](../../../lessons-learned/sqlite-json-subtype-lost-across-subquery.md#how-to-apply):
  unit tests run Node's SQLite, not the one Electron or expo-sqlite
  ships, which is why the mapper's strings are captured on both
- [`.toThrow(ErrorClass)` needs a typecheck → How to apply](../../../lessons-learned/tothrow-errorclass-needs-typecheck.md#how-to-apply)
  (the typed write error's assertions)

## Scope: in

### First task: SQLite's failure text (C6)

- A throwaway probe, never committed, runs writes that fail through
  `runInTransaction` on the desktop dev app and on the Android dev
  client, one of each kind: a UNIQUE (a duplicate primary key), a UNIQUE
  over two columns (`deltas`' `(branch_id, id)`, whose message names
  both: `lib/db/__tests__/deltas.test.ts:88`), a NOT NULL, a CHECK (the
  schema's `entities_lead_character`), and a foreign key (both platforms
  turn them on: `electron/db/service.ts:121`,
  `lib/db/runtime/client.native.ts:7`). It records each rejection's
  `message` verbatim, as the action layer's catch receives it.
- The two bindings wrap SQLite's text differently. On desktop the error
  crosses `ipcRenderer.invoke` (`electron/db/service.ts:77-92` rethrows
  it; `lib/db/runtime/transaction.ts:9`); on Android `expo-sqlite`'s
  `runSync` throws it (`lib/db/runtime/transaction.native.ts:11-15`).
  Expect text around SQLite's on both, so the parser looks for the
  constraint text inside the message, not at its start.
- The strings become the parser's fixtures, in its test file; the
  platform and runtime of each go in Implementation notes. Node's
  messages in unit tests don't stand in for them (Required reading).

### The call buffer (C1)

- `HTTP_CALLS_CAP` goes from 200 to 500 (`http-call-sink.ts:9`).
- `appendHttpCall` (`:42-68`) drops the lock on resident actions. At the
  cap it evicts the oldest call that isn't in flight from the first
  tier that has one:
  - Tier 1: no `actionId`, or an `actionId` no capture in
    `turnCaptures` holds.
  - Tier 2: an `actionId` whose capture has ended (`endedAt` set).
  - Tier 3: any other call.

  Only with every row in flight does the new call go unrecorded, with
  the existing `provider.http_call_buffer_full` debug line.

- **The mark.** A whole-row victim that carries an `actionId` raises
  `lastEvictedTurnCallAt` to `Math.max(prev ?? 0, victim.startedAt)`.
  It joins `DiagnosticsState`, `DiagnosticsReadState` and
  `getDiagnosticsSnapshot()` (`lib/diagnostics/core/store.ts:8-47`),
  starts `null`, and `clearBuffers()` and `__reset` set it back to
  `null`. A stripped body is no whole-row eviction and moves nothing.
- **The byte ceiling**, as canon's Ring buffer behavior draws it. Each
  row's retained body bytes are estimated on `beginCall` and on
  `completeCall` (`string.length * 2`; a non-string is measured as its
  JSON), in a module-level `WeakMap` keyed by the row object.
  `finalizeCall` replaces the row (`:70-86`) for `completeCall` and for
  `failCall` (`:125-135`) alike, so it carries the old row's estimate to
  the replacement, and `completeCall` adds the response's. A failed row
  keeps its request body, and without the carried estimate it would
  hold bytes the total never counts and never be stripped. After each
  `beginCall` and `completeCall`, and at
  once when `setHttpBodyByteCeiling` lowers the ceiling, while the total
  exceeds the ceiling the oldest eligible row, in the same tier order, is
  replaced with its two bodies removed and `bodiesEvicted: true`.
  Eligible means not in flight, not already stripped, holding bytes, and
  not the row just added or just completed. Every other field stays.
- A running total must not outlive `clearBuffers()`, which lives in the
  store module, not the sink. Summing the current rows' estimates at each
  check (at most 500) avoids keeping one.
- **The ceilings.** `HTTP_BODIES_BYTE_CEILING_DESKTOP` (50 MiB, the
  default), `HTTP_BODIES_BYTE_CEILING_NATIVE` (20 MiB) and
  `setHttpBodyByteCeiling(bytes)`. `app/_layout.tsx` sets the native one
  when `Platform.OS` isn't `web`, before any call can be captured.
  `lib/diagnostics` and `lib/boot/bootstrap.ts` import nothing from
  `react-native` (canon), so this slice doesn't edit `bootstrap.ts`.
- The cap test at `http-call-sink.test.ts:164` is rewritten for 500 and
  the tiers.

### A body native never captured (R4)

- `HttpCall` (`lib/diagnostics/types.ts:14-31`) gains
  `bodiesEvicted?: boolean` and `bodyCaptured?: false`. `completeCall`
  takes `bodyCaptured?: false` and writes it only when given.
- The native streaming branch (`lib/ai/transport/fetch.ts:79-91`)
  completes at the headers with `bodyCaptured: false`. Its `durationMs`
  is then time to headers, which `completeCall` already computes there.
  No other branch passes the field: every other path completes with the
  body or fails the call.
- Such a row still holds its request body, so byte pressure can strip it
  and leave both marks. Which notes show is the hub's (C1: each body
  slot its own).

### A failed call's error name (C1)

- `HttpCall` gains `errorName?: string`: the thrown error's `name` when
  it has one. `failCall` (`http-call-sink.ts:125`) sets it from an
  `Error`'s `name` and leaves it out for a thrown non-`Error`. 7b.4 shows
  it as the failed row's error kind.
- The capture fetch reaches `failCall` only with `String(err)` today
  (`lib/ai/transport/fetch.ts:103,134`), which loses the name before the
  sink sees it. Both sites pass the thrown value itself. The row's
  `error` then holds the message alone (`network down`, not
  `Error: network down`), with the name in `errorName`;
  `fetch.test.ts:107,172` flip with it.

### Run anchors (C1)

- `Pipeline` (`lib/pipeline/types.ts:215-233`) gains
  `anchorMode?: 'head-entry' | 'produced-entry'`, read as `head-entry`
  when absent. `per-turn.ts` declares `produced-entry` in its
  `definePipeline` (`:606-615`); no other definition declares one.
- **The head read.** For a `head-entry` run, and only while
  `isDiagnosticsEnabled()` is true, `beginRun` (`orchestrator.ts:169-190`)
  reads the branch's head narrative entry after the marker insert and
  before `beginTurn`: `kind` `opening` or `ai_reply`, ordered by
  `position` then `created_at`, both descending, one row. It passes that
  row's id as `anchorEntryId`. The read lives in the runtime, so the
  orchestrator stays free of the definitions, as Anchor attribution asks;
  `readSceneSource` (`lib/pipeline/definitions/entry-reads.ts:28-55`)
  runs the same query.
- **Fail open.** No row leaves the anchor unset. A throw does too, and
  logs `pipeline.anchor_read_failed` at debug under the run's
  `actionId`. Neither fails the run.
- A `produced-entry` run reads nothing, and `handleEvent` calls
  `recordTargetEntry` (`:245-247`) only for such a run. Only `per-turn`
  emits `createStoryEntry` from a phase (`per-turn.ts:542-560`), so no
  run loses an anchor.
- Pipeline tests run with the gate on
  (`lib/pipeline/__tests__/harness.ts:60`), so the read runs in every
  pipeline test, against the migrated test database. A test whose `db`
  can't serve it takes the fail-open path.

### Run summaries (C1)

- `TurnCaptureSummary` in `lib/diagnostics/types.ts`, with canon's five
  variants; `TurnCapture` gains `summary?`. The `kind` comment (`:42`)
  names `chapter-summary-regen`.
- `turnCaptureSink.recordSummary(actionId, summary)` replaces the
  capture's summary. Like the sink's other updates it does nothing for a
  capture that isn't resident, the gate being off included.
- **The four sites**, each calling
  `turnCaptureSink.recordSummary(ctx.actionId, …)`:
  - **Fresh close.** `parkRange` (`chapter-close-boundary.ts:30-33`)
    records `{ kind: 'chapter-close', chapterId }` with the id it mints.
    The metadata phase records it again with `sequenceNumber` right after
    `nextSequenceNumber` (`chapter-close-metadata.ts:145`), before the
    `createChapter` group, so `ch. N` outlives a later failure.
  - **Re-run close.** `parkRerunRange` (`:36-76`) records
    `{ kind: 'chapter-close', chapterId, sequenceNumber, rerun: true }`
    as soon as it has read the chapter row (`:37-44`), before its
    refusals, so a refused re-run still names its chapter. The re-run
    takes `cutRerunParts` in the metadata phase
    (`chapter-close-metadata.ts:120-121`) and never reaches `:145`, so
    its summary stays as Phase 1 wrote it.
  - **Periodic classifier.** After the empty-window return
    (`periodic-classifier.ts:201-214`),
    `{ kind: 'periodic-classifier', fromPosition, toPosition }` from the
    first and last turn of the window the prompt carries; nothing for an
    empty window. Canon records it after any prompt-budget trim; there is
    none today, and Milestone 7c's prompt-budget work moves the call.
  - **Suggestion refresh.** `{ kind: 'suggestion-refresh', targetEntryId }`
    once `findSuggestionAnchor` returns the anchor
    (`suggestion-refresh.ts:112`).

### Phase durations and outcome reasons (C1)

- `runNode` (`orchestrator.ts:326-342`) sets the exit event's
  `durationMs` to its exit time minus its own enter time. A parallel
  group is one node: one enter, one exit.
- `abortRun` passes canon's concise reason to `endTurn` where it passes
  `cause.reason` today (`:525`). It reads the failure the run ends with,
  after a throwing reversal has replaced it (`:492-500`):
  - a cancel with no failure: `'user-cancel'`;
  - `provider` and `embedder`: the failure's `reason`;
  - `context-window` and `reply-cut-off`: its `kind`;
  - `config-resolver`: its `failure`;
  - `phase-logic`, `action-layer` and `orchestrator`:
    `pipelineErrorDetail(failure) ?? failure.kind`.

  One pure function maps it, so its cases test alone.

- `pipeline.run_aborted` keeps `reason: cause.reason`
  (`lib/pipeline/__tests__/fault-scenarios.test.ts:191` pins it).
- `unwindRun` keeps `'unwound'` (`:158`), which two tests pin
  (`chained-and-parallel.test.ts:752,783`) and canon's list gains.

### Electron main's emitter (C1)

As canon's Main-process emit draws it:

- **`electron/observability/logger.ts`**: `mainLog.error`, `.warn` and
  `.debug`, each taking a kind and fields; `subscribeMainLogs(sender)`
  and `unsubscribeMainLogs(sender)`.
  - Main's subsystems are a runtime tuple, `MAIN_LOG_SUBSYSTEMS`
    (`app`, `bootstrap`, `embedder`), exported, and `MainLogSubsystem`
    derives from it. `lib/diagnostics/kinds.test.ts` checks each member
    against `LOG_SUBSYSTEMS`, since a type alone can't be iterated in a
    test. The check can't sit in `electron/`: `electron/tsconfig.json`
    roots at `electron/` (`rootDir: "."`) with no path aliases, so an
    import of `lib/` from there fails Electron's typecheck and
    `pnpm electron:compile`. The test imports the tuple from this file,
    whose only `electron` import is a type (`WebContents`). If planning
    finds the file needs a runtime `electron` import, the tuple moves to
    a file under `electron/observability/` that imports nothing.
    `scripts/close-probe-embedder.test.ts:15` is the precedent for a
    root test importing `electron/` code.
  - The sanitizer: fields become structured-clone-safe values (depth 6,
    `'[Circular]'` on a cycle, an `Error` as its name, message and stack,
    functions, symbols and bigints as strings). The sanitize and each
    send sit in `try`/`catch`: `mainLog` never throws.
  - The pre-attach FIFO, `MAIN_LOG_BUFFER_CAP = 100`, oldest dropped.
    Main drains whatever the buffer holds to whichever window subscribes:
    spliced and sent on the `mainLog` channel before returning, so
    drained and live records stay in order. A window that subscribes
    while the buffer is empty gets live records only. When every
    subscriber is gone (a reload, a crash, a closed window), records
    buffer again and the next subscriber gets them first. A live pass
    that reaches no one puts the record back in the buffer. No once-only
    flag: a drain that ran once and never again would strand every
    record buffered after a reload.
  - Subscribers in a `Map<WebContents, () => void>`, torn down on
    unsubscribe, `destroyed`, `render-process-gone` and `did-navigate`,
    as the window guards are (`electron/main.ts:219,246`); an in-page
    navigation keeps the subscription.
  - Main mirrors to Node's console only the `ALWAYS_RECORDED` kinds it
    emits (`app.unhandled_rejection`, `app.rejection_handled_late`); a
    gated record prints nothing in main.
  - The module takes its senders as parameters and imports nothing from
    `electron` at runtime, so the unit project tests it with fakes.
- **`electron/observability/rejection-handler.ts`**: registers
  `process.on('unhandledRejection')` and `process.on('rejectionHandled')`;
  mints `'main:<n>'` ids in a `WeakMap<Promise<unknown>, string>`; uses
  the extraction ladder and the `'<unreportable rejection reason>'`
  fallback of `lib/boot/rejection-handler.ts:21-49`, copied, since main
  can't import `lib/`. It emits `app.unhandled_rejection` with `error`
  and `id`, and `app.rejection_handled_late` with `id`. No
  `uncaughtException` hook.
- **Registration.** In `electron/main.ts`, right after
  `requestSingleInstanceLock()` confirms the primary instance (`:47-48`)
  and before `app.whenReady().then(boot)` (`:413-422`); a second
  instance registers nothing. The subscribe and unsubscribe handlers are
  `ipcMain.on` listeners beside the other `native:` handlers in `boot()`
  (from `:292`).
- **What keeps `console`.** The boot chain's `.catch` keeps its
  `console.error` and `reportBootFailure`, as canon says: it exits before
  any window exists. The bundle protocol's `console.error` (`:88`) stays
  too: it fires when the window can't load, so no renderer would receive
  a record.
- **A way to raise one.** A command-line switch,
  `--aventuras-raise-main-rejection`, read right after the handler
  registers, raises one unhandled rejection in main before `whenReady`,
  so before any window exists. It works in every build, packaged
  included, since the Definition of done's check runs in the packaged
  app; nothing in the UI reaches it. `aventuras-no-devtools-window`
  (`electron/main.ts:269`) is the precedent.

### The bridge and renderer ingestion (C1)

- **Channels.** `subscribeMainLogs` (`'native:subscribe-main-logs'`),
  `unsubscribeMainLogs` (`'native:unsubscribe-main-logs'`) and
  `mainLog` (`'native:main-log'`) join `NATIVE_CHANNELS`
  (`electron/native/channels.ts:6-13`).
- **Types.** `MainLogLevel`, `MainLogRecord` and
  `onMainLog(cb): () => void` join `electron/native/types.ts`, and
  verbatim `types/native.d.ts`.
- **Preload.** `onMainLog` registers its listener synchronously,
  ref-counts listeners, sends the subscribe on the first and the
  unsubscribe on the last; each returned closure is idempotent. The
  counting lives in a small function in its own file under
  `electron/native/`, taking an `ipcRenderer`-shaped object, and
  `electron/preload.ts` only binds it: `preload.ts` calls
  `contextBridge.exposeInMainWorld` at import, so no unit test can load
  it.
- **The sync test.** `bridge-sync.test.ts` compares only the `NativeApi`
  block (`:11-29`). It becomes whole-file containment of
  `electron/native/types.ts` inside `types/native.d.ts`, as
  `lib/embedder/bridge-contract.test.ts` does, with a guard that the
  main copy holds `MainLogRecord` and `onMainLog`. It imports nothing
  from `lib/` (the subsystems check is `kinds.test.ts`'s, above).
- **`LOG_SUBSYSTEMS`.** A runtime `const` tuple in
  `lib/diagnostics/kinds.ts`, from which `LogSubsystem` (`:1-14`)
  derives.
- **`ingestMainLog(record)`** in `lib/diagnostics/core/logger.ts`,
  sharing `emit` (`:29-62`) through an optional `emittedAt`. In canon's
  order: validate `level` (else `error`) and the kind's subsystem prefix
  (else `app.main_log_invalid_kind` with `rawKind`, and a warning in
  dev); apply the renderer's gate before reading `fields`; scrub every
  string leaf through `redactSecretsInText`, each guarded; stamp
  `process: 'main'` last, keep a finite `emittedAt`, mint the id, push,
  mirror. No `actionId`. It reuses `ALWAYS_RECORDED` (`:20-27`) and adds
  no kind to it.
- **`lib/boot/main-log-bridge.ts`**: `subscribeMainProcessLogs()`, a
  no-op returning a no-op where `window.native?.onMainLog` is absent
  (Android, iOS, plain web), else subscribing `ingestMainLog` and
  returning the unsubscribe. Exported from `lib/boot`.
- **The mount.** An effect of `RootLayout` itself
  (`app/_layout.tsx:57-73`), keyed on one boolean, boot having left
  `loading`, so a later phase change (a reset from `config-corrupt` to
  `ready`) doesn't resubscribe. Not a component in the returned tree:
  7.10's rebuild remounts that tree, and a bridge inside it would
  subscribe twice (C1). By the time the effect runs, `runBootstrap` has
  hydrated the gate and the secrets, so drained records meet both.

### The write-error mapper (C6, R3)

- **The typed error.** Both `runInTransaction` calls in
  `lib/actions/delta/apply-delta-action.ts` (`:208` for one delta,
  `:388` for a group) gain a catch that rethrows a typed error (for
  example `DeltaWriteError`). It holds the cause, the cause's message as
  its own `message`, and the prepared targets: each prepared outcome's
  `targetTable` and `targetId`, and each row its delete cascades
  (`cascadedRows`, `:134-137`).
- **Only the transaction.** A handler's throw (`:188`, `:338`) and a
  throw after the commit (the readback at `:219-222`, the store patches)
  pass through as they are.
- **What counts as a prepared write** is C6's: each action's target row
  and the rows its delete cascades to, not the `deltas` log row, whose id
  never exists once the transaction rolls back. A failure parsed to
  `deltas` carries its table and constraint and no row.
- **Callers that log the message** stay as they are:
  `lib/actions/row-save/commit-row-save.ts:143-148` and
  `lib/actions/row-delete/delete-row.ts:59-65`.
- **The parser**, in `lib/actions/delta/` beside the typed error, reads
  SQLite's text wherever the binding put it:
  - `UNIQUE constraint failed: t.a, t.b`: table `t`, constraint
    `UNIQUE t.a, t.b`;
  - `NOT NULL constraint failed: t.a`: table `t`, constraint
    `NOT NULL t.a`;
  - `CHECK constraint failed: name`: no table, constraint `CHECK name`;
  - `UNIQUE constraint failed: index 'name'`, an expression index: no
    table, constraint `UNIQUE index 'name'`;
  - `FOREIGN KEY constraint failed`: no table, constraint
    `FOREIGN KEY`;
  - anything else: no fields, and the message stays.

  C6 pins the `constraintViolated` shape: the kind, then what SQLite
  names, as canon's R3 text has it, the expression-index case included
  ([Fatal error categories](../../../../generation-pipeline.md#fatal-error-categories)).

- **The row.** `targetId` is set only when exactly one prepared target
  names the parsed table, for one delta and a group alike. A
  relationship create's id is the one its handler minted, read from the
  prepared outcome.
- **The port.** `describeWriteError(e)` joins `DeltaActionPort`
  (`lib/pipeline/runtime/action-port.ts:12-60`) beside
  `describeReplayError` (`:44-45`), with the forwarding function the
  file's other members have (`:121-125`), and is bound in
  `lib/actions/delta/action-port.ts:18-32`. It returns the three fields,
  each optional, for the typed error and `undefined` for anything else.
  Its result type is exported from `lib/actions/types.ts`, the one
  module `lib/pipeline` may deep-import. No state at module level.
- **The orchestrator.** `ActionLayerError` (`orchestrator.ts:42-49`)
  carries the fields; the two catches (`:203-205`, `:226-230`) fill them
  from `describeWriteError(e)`; `runPhases`' catch (`:582-591`) spreads
  them into the `action-layer` error and onto
  `pipeline.phase_exception`'s fields. `ActionRejectedError` (`:51-56`),
  a refusal, carries none.
- `pipeline.run_aborted` (`:526-535`) carries them when the failure it
  reports is an `action-layer` error holding them. When the reversal
  threw, that failure is the reversal's (`:492-500`) and the entry
  carries none.
- The refusals stay unmapped: `chapter-close-metadata.ts:184`,
  `close-agent/close-stackables.ts:115`,
  `close-agent/close-awareness.ts:346`.
- The fields also ride the run's `TxResult.error` and the bus's
  `run_complete` error. No screen reads them.

### Hugging Face request failures (R5)

- One helper in `lib/embedder/download/` performs a Hugging Face request
  with the module's timeout (today `fetchWithTimeout`,
  `model-card.ts:24-28`). It logs a failure at warn,
  `embedder.hf_request_failed`, with the URL and the status or the
  error's message, then returns the response or rethrows as today. It
  takes the statuses its caller treats as an answer: the license
  dataset's 404 means no standard text (`:88`) and logs nothing.
- The three requests in `model-card.ts` (`:35`, `:82-84`, `:99`) call
  it, and so does every request 7.8 adds.
- File downloads already log their failures
  (`lib/embedder/download/driver.ts:84`, `driver.native.ts:152`).
- Neither goes through `createFetchWithCapture`: the call log holds the
  provider transport's requests only (R5).

### The barrel (C1)

`lib/diagnostics/index.ts` gains `TurnCaptureSummary`, `LOG_SUBSYSTEMS`,
`LOG_ENTRIES_CAP` (`store.ts:6`, private today),
`setHttpBodyByteCeiling`, the two ceiling constants and `ingestMainLog`.
`HttpCall`, exported already, carries `bodiesEvicted`, `bodyCaptured`
and `errorName`. `lastEvictedTurnCallAt` reaches readers through
`useDiagnosticsStore` and `getDiagnosticsSnapshot`. `MainLogRecord` comes from `types/native.d.ts`,
as `lib/embedder` takes its bridge types
(`lib/embedder/download/driver.ts:6`). A deep import fails lint
(`lib/diagnostics/__tests__/eslint-rules.test.ts:24-31`).

### Canon, docs and comments this PR edits

R3's, R4's and R5's own text is the canon pass's (C8). This PR makes the
rest:

- `observability.md`:
  - Ring buffer behavior: the `lastEvictedTurnCallAt` caveat is
    conservative, not exact; a whole-row eviction of a later run's call
    can raise the mark past an older run that lost nothing (C1).
  - Performance budget (`:1378-1381`): both sinks replace a bounded
    array on each write; there is no head-pointer rotation.
  - The `failCall` signature takes `error: unknown` and stores an
    `Error`'s message, else `String(error)` (`http-call-sink.ts:125`);
    the `HttpCall` block gains `errorName` (C1).
  - `turnCaptureSink` → Eviction: a buffer full of in-flight captures
    drops the new one with a warn, `pipeline.turn_capture_buffer_full`
    (`turn-capture-sink.ts:39-43`).
  - Run summary and outcome reporting: `'unwound'`, for a run
    `unwindRun` ends.
  - Main-process emit → Wire shape: the cross-tsconfig guard is
    whole-file containment alone, and the subsystems check moves to
    `lib/diagnostics/kinds.test.ts`, against the exported
    `MAIN_LOG_SUBSYSTEMS` tuple the type derives from; `electron/` can't
    import `lib/`.
  - Main-process emit → Main-process emitter: main drains whatever its
    buffer holds to whichever window subscribes, a window subscribing to
    an empty buffer gets live records only, and once every subscriber is
    gone records buffer again for the next one. This replaces "drains
    once to the first window that subscribes".
  - Subsystem emission inventory: `pipeline.anchor_read_failed`; the
    write fields on `pipeline.phase_exception` and
    `pipeline.run_aborted`; `embedder.hf_request_failed`; and the
    `retrieval.*` line (`:284`), which names kinds the code no longer
    emits, rewritten from the code's kinds. 7b.2 adds
    `retrieval.unexpected_failed` to the same line.
- `diagnostics.md` → Buffer-truth indication: "stays exact under tiered
  eviction" (`:359`) becomes conservative, with the same reason.
- `docs/implementation/milestones/01-spine/slices/05b-stub-and-recovery.md`:
  the recovery modal that "lands with the Diagnostics Hub later"
  (`:67-68`) ships as `CrashRecoveryModalHost` (`app/_layout.tsx:116`);
  the carried follow-up (`:289-294`) that sends the `action-layer`
  fields and a `CallRetryError` mapper to M7.3 now points at this slice
  for the fields and at `toPipelineError` (`lib/pipeline/call-error.ts:15`),
  which ships.
- `eslint.config.js:360-362`: the comment says Electron main has "no
  other diagnostic surface". It has `mainLog` now, and keeps `console`
  for the boot failure and the bundle protocol.
- `types/native.d.ts`' header names `native-bridge-sync.test.ts`; the
  test is `electron/native/bridge-sync.test.ts`, and it now checks the
  whole file.

## Scope: out

- Every hub screen. The Call log and Logs rows, the evicted and
  not-captured notes, the Subsystem filter and main-process rows:
  [Slice 7b.4](./04-hub-shell-calls-logs.md). The turn tree, summary
  formatting, the gantt and the Calls caveat:
  [Slice 7b.6](./06-per-turn-inspector.md).
- The Logs-tab half of "Main-process errors reach the log". This slice
  proves the record reaches the renderer's log; the tab that shows it is
  7b.4's.
- Which notes a row with both body marks shows (C1), and the Android
  device check of a streamed call: 7b.4.
- The `chapter-summary-regen` site (Milestone 7c, with its pipeline),
  `translation-retry`'s (Milestone 8), and moving the classifier's
  summary after a prompt-budget trim (Milestone 7c).
- The action id on the retrieval and close embeds
  ([Slice 7.12](../../07-providers-app-settings-onboarding/slices/12-provider-embedding-embedder-block.md))
  and on the classifier's description embeds (7b.6).
- `captureProbe`'s gate and every retrieval failure capture
  ([Slice 7b.2](./02-probe-capture-simulator.md)). This slice doesn't
  edit `lib/pipeline/definitions/per-turn-retrieval.ts`.
- `useDiagnosticsGate()`, `isDevDiagnosticsForced()` and the
  Diagnostics tab's locked switch (Slice 7.10).
- The redaction set that only grows and `registerProviderSecrets` (7.2,
  7.3). `ingestMainLog` calls `redactSecretsInText`, whichever set it
  reads.
- Embedder downloads and Hugging Face requests in the call log (ruled
  out, R5); capturing streamed bodies on native, which
  [`parked.md`](../../../../parked.md#observability--streamed-response-bodies-on-native)
  already holds (this milestone's commit adds the entry).
- Main-process emissions beyond the rejection handler: `bootstrap` and
  `embedder` wait for a caller in main.
- R3's, R4's and R5's canon text, and the hub's wireframe (the canon
  pass, C8).

## Acceptance criteria

**The call buffer.**

1. `lib/diagnostics/sinks/http-call-sink.test.ts`: at 500 rows a new
   call evicts the oldest tier-1 row before any tier-2 row, and the
   oldest tier-2 row before any tier-3 row; an in-flight row is never
   evicted; with every row in flight the new call is dropped and
   `provider.http_call_buffer_full` logs. No case pins 200.
2. Same file, the Definition of done's cases: with 100 ended captures
   whose calls fill the buffer, a new call records; with the buffer full
   of ended captures' calls, an in-flight capture's calls, made one at a
   time as a one-part close makes them, all stay in the buffer.
3. Same file: `lastEvictedTurnCallAt` starts `null`, rises to a
   whole-row victim's `startedAt` when the victim carries an `actionId`,
   never falls, doesn't move for an unattributed victim or a stripped
   body, and `clearBuffers()` resets it.
4. Same file, with a low ceiling set through `setHttpBodyByteCeiling`:
   the oldest eligible bodies go first; a stripped row keeps its method,
   URL, headers, status, duration, source, action id and error, with
   `bodiesEvicted: true`; in-flight rows and the row just added or just
   completed keep their bodies; lowering the ceiling strips at once;
   after `clearBuffers()` a new call isn't stripped against bytes from
   before. A failed call's request body counts: past the ceiling, an
   older failed row is stripped like a completed one.
5. `app/_layout.tsx` sets the native ceiling off web only, and mounts
   the main-log bridge in `RootLayout`'s own effect, keyed on boot
   having left `loading`, not in a component of the tree it returns
   (review check).
6. `lib/diagnostics/__tests__/public-api-surface.test.ts`: the barrel
   exports `LOG_SUBSYSTEMS`, `LOG_ENTRIES_CAP`, `setHttpBodyByteCeiling`,
   both ceiling constants and `ingestMainLog`, and
   `getDiagnosticsSnapshot()` returns `lastEvictedTurnCallAt`.

**A body never captured, and a failed call's name.**

7. `lib/ai/transport/fetch.test.ts`: the uncloneable event-stream case
   (`:188`) records `bodyCaptured: false` with `streamed: true` and no
   response body; the cloneable stream, the non-streaming and the
   rebuilt non-streaming cases record no `bodyCaptured` key, and neither
   does a failed call.
8. `lib/diagnostics/sinks/http-call-sink.test.ts`: a call failed with a
   named `Error` (a `TypeError`, an `Error` whose `name` is
   `TimeoutError`) carries that name in `errorName` and its message in
   `error`; a call failed with a thrown non-`Error` has no `errorName`
   key. `fetch.test.ts`: a rejected fetch and a failed stream read pass
   the thrown error itself to `failCall` (`:107`, `:172`).

**The captures.**

9. New `lib/pipeline/__tests__/run-capture.test.ts`: a stand-in
   pipeline declaring `produced-entry` that emits `createStoryEntry` and
   chains to two stand-in `head-entry` runs. All three captures carry
   the reply entry's id as `anchorEntryId`: the first through
   `recordTargetEntry`, the other two from `beginRun`'s read. A
   `head-entry` run that emits `createStoryEntry` keeps the anchor it
   read.
10. Same file, stub phases that read nothing and a count of `db.select`
    calls on the run's context: one for a `head-entry` run with the gate
    on, none with it off, none for a `produced-entry` run. A read that
    throws leaves the anchor unset, the run completes, and
    `pipeline.anchor_read_failed` logs at debug. A branch with no
    narrative entry leaves it unset.
11. Same file: every exit event's `durationMs` equals its `at` minus its
    enter's. The capture's `outcomeReason`: `user-cancel` for a cancel; a
    provider timeout's `timeout`; a pre-flight resolver failure's
    `failure`; `context-window`; a `phase-logic` failure's detail; a
    throwing reversal's detail; `unwound` for an unwound run.
12. Each definition's tests: a fresh close's capture holds its
    `chapterId` after the boundary phase and its `sequenceNumber` after
    the metadata phase, and keeps both when a later phase fails; a
    re-run's holds `rerun: true` and the chapter's number, also when it
    is refused as not the latest; a pass's holds its window's first and
    last turn positions, and an empty window's holds none; a refresh's
    holds its anchor entry (in `lib/pipeline/definitions/`:
    `chapter-close-boundary.test.ts`, `chapter-close-metadata.test.ts`,
    `periodic-classifier.test.ts`, `suggestion-refresh.test.ts`).
13. `lib/diagnostics/sinks/turn-capture-sink.test.ts`: `recordSummary`
    replaces a resident capture's summary and does nothing for an
    unknown action id or with the gate off.

**Main's log.**

14. `electron/observability/logger.test.ts`, with fake senders: records
    buffer while no one subscribes and the 101st drops the oldest; a
    subscriber receives the buffer in order, then live records, and a
    second subscriber, joining an empty buffer, only live ones; after
    every subscriber has gone (torn down as a reload does), records
    buffer again and the next subscriber gets them first, then live
    ones; a send to no live subscriber returns the record to the
    buffer; each teardown event ends a
    subscription and `did-navigate-in-page` doesn't; a cyclic, deep or
    `Error`-holding field reaches the sender clone-safe; a sender that
    throws doesn't make `mainLog` throw; only the two `ALWAYS_RECORDED`
    kinds reach `console`.
15. `electron/observability/rejection-handler.test.ts`: an unhandled
    rejection emits `app.unhandled_rejection` with a `'main:<n>'` id and
    the stack; its late handling emits `app.rejection_handled_late` with
    the same id; an unreportable reason falls back to the placeholder;
    registering twice adds no second listener.
16. `electron/native/bridge-sync.test.ts`: whole-file containment
    passes, and a member added to one copy alone fails it (a mutation
    check, below). The file imports nothing from `lib/`.
17. The preload's counter, extracted to its own file under
    `electron/native/` (for example `main-log-listener.ts`), tested in
    `electron/native/main-log-listener.test.ts` (or the name as built)
    with a fake `ipcRenderer`: the first listener sends the subscribe,
    the last removal the unsubscribe, and a closure called twice removes
    once. `electron/preload.ts` holds no counting of its own (review
    check).
18. `lib/diagnostics/core/logger.test.ts`: `ingestMainLog` stamps
    `process: 'main'`, keeps a finite `emittedAt`, sets no `actionId`,
    and redacts a known secret in a nested string; an unknown subsystem
    becomes `app.main_log_invalid_kind` with `rawKind`; with the gate off
    a gated record is dropped without reading `fields` (a counting
    getter reads zero) and `app.unhandled_rejection` still lands; a
    debug record needs the debug gate.
19. `lib/boot/main-log-bridge.test.ts`: with no `window.native` the
    subscribe returns a no-op; with a fake `onMainLog` a record reaches
    `logEntries` through `ingestMainLog`, and the returned function
    unsubscribes.
20. `lib/diagnostics/kinds.test.ts`: `LOG_SUBSYSTEMS` holds the thirteen
    subsystems and `LogSubsystem` is its member type; every member of
    `MAIN_LOG_SUBSYSTEMS`, imported from
    `electron/observability/logger.ts`, is in `LOG_SUBSYSTEMS`, and a
    member added to the main tuple alone fails it (a mutation check,
    below).
21. New `e2e/tests/main-process-log.spec.ts`: on a seeded launch, once
    the library shows, a rejection raised in main through `app.evaluate`
    reaches the renderer, where its mirror (`console.error` with the
    kind and fields) carries `app.unhandled_rejection`,
    `process: 'main'`, a `'main:'` id and the rejection's message, with
    diagnostics off (the kind bypasses the gate). It passes in both
    launch modes: `pnpm test:e2e -- main-process-log` after
    `pnpm build:web` and `pnpm electron:compile`, and
    `pnpm test:e2e:packaged -- main-process-log` after those and
    `pnpm exec electron-builder --linux --dir` (CI's packaged steps).
22. The packaged check, recorded in Implementation notes: after
    `pnpm build:desktop:linux`, the binary in `release/linux-unpacked/`,
    launched from a terminal with `--aventuras-raise-main-rejection` and
    `--remote-debugging-port=<port>`, prints the rejection on Node's
    stderr; attached through that port over CDP, its renderer's console
    holds the drained `app.unhandled_rejection` with `process: 'main'`.

**The mapper.**

23. The parser's test (beside it in `lib/actions/delta/`): every string
    the first task captured, from both platforms, parses as Scope: in
    lists; an unknown message gives no fields.
24. `lib/actions/delta/apply-delta-action.test.ts`, with a context
    whose `runInTransaction` rejects with a captured message: one delta
    and a group each throw the typed error with the cause's message and
    their prepared targets; a handler's throw and a readback's throw
    pass through untyped; `describeWriteError` answers for the typed
    error and returns `undefined` for a plain `Error` with the same
    message.
25. Same file, the row: one delta's UNIQUE on its target's table names
    its row; a group with two targets on the parsed table names none; a
    relationship create names the id its handler minted; a failure
    parsed to `deltas` names none.
26. The orchestrator (in `lib/pipeline/__tests__/fault-scenarios.test.ts`
    or a file beside it): a phase's delta whose write fails with a
    captured UNIQUE message logs `pipeline.phase_exception` with
    `tableName`, `constraintViolated` and `targetId`, and
    `pipeline.run_aborted` with the same; with the reversal made to
    throw, `run_aborted` carries none; a refused action carries none.
27. `lib/actions/row-save/commit-row-save.test.ts`: a write that fails
    in the transaction logs `action_layer.*_save_failed` with the
    cause's message unchanged.

**Hugging Face requests.**

28. `lib/embedder/download/model-card.test.ts`: a network failure and a
    500 on each of the three requests log `embedder.hf_request_failed`
    with the URL, and `fetchModelCard` rejects with today's message; the
    license text's 404 logs nothing.
29. `grep -n "fetch(" lib/embedder/download/*.ts | grep -v test` prints
    the helper's request only.

**Mutation checks**, each recorded in the PR (copy the file aside,
mutate, run, restore with `cp`; never `git stash`):

30. Each turns its named test red: tiers 1 and 2 swapped (1); the
    newest-row exemption removed (4); the head read's gate removed (10);
    the `produced-entry` check on `recordTargetEntry` removed (9);
    `describeWriteError` answering for any `Error` (24); the one-target
    rule loosened to "first target on the table" (25); `ingestMainLog`
    reading `fields` before its gate (18); the drain sent before the
    splice (14); a once-only flag on the drain (14); no estimate carried
    to a failed row (4); `failCall` setting no `errorName` (8); a
    `NativeApi` member in one copy alone (16); a `MAIN_LOG_SUBSYSTEMS`
    member missing from `LOG_SUBSYSTEMS` (20).

**Shared files.** Each holds if the other slice has landed first:

31. 7.15: `runNode` and `runPhases` keep its snapshot threading, with
    this slice's `durationMs` and catch fields beside it;
    `lib/pipeline/types.ts` keeps its `PhaseContext` field beside
    `anchorMode`; `periodic-classifier.ts`, `suggestion-refresh.ts` and
    `per-turn.ts` keep its snapshot reads beside this slice's summaries
    and `anchorMode`. 7.1's and 7.3's lines in `periodic-classifier.ts`
    and `per-turn.ts` stay, and so does 7.7's `cutOffMark` in
    `per-turn.ts`.
32. 7.10: in `electron/main.ts` the rejection handlers register before
    `boot()` runs, and the boot chain's `.catch` is as canon has it with
    7.10's dialog built from the stored language; its menu stays built
    after `initDb()`. Both `NativeApi` copies and the preload keep its
    OS version member, which the
    whole-file check covers; the barrel keeps `isDevDiagnosticsForced`;
    `app/_layout.tsx` keeps its rebuild, and the main-log bridge stays
    in `RootLayout`'s own effect, outside the tree
    `rebuildInUiLanguage` remounts.
33. 7.2 and 7.3: the barrel keeps `registerProviderSecrets` and
    `__resetHttpCallKnownSecrets` and doesn't bring back
    `setHttpCallKnownSecretValues`; `http-call-sink.test.ts` keeps 7.3's
    custom-header case beside the rewritten cap test, and this slice's
    tests reset the secrets with 7.3's reset. `electron/main.ts` keeps
    7.2's `onHeadersReceived` listener.
34. 7.6 and 7.3: `createFetchWithCapture` keeps 7.6's custom-JSON merge
    and 7.3's edits, and the native streaming branch still sets
    `bodyCaptured: false`.
35. 7.5 and 7.8: `electron/main.ts` keeps their embedder IPC. If 7.8 has
    landed, its Hugging Face requests move onto the helper and
    criterion 29 covers its files.
36. 7.7, 7.9 and 7.13: `app/_layout.tsx` keeps their lines.
37. Milestone 7c
    ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
    Whichever of this slice,
    [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
    and
    [Slice 7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
    lands first builds `TurnCaptureSummary` (all five variants) and
    `recordSummary` whole, to C1, in `lib/diagnostics/types.ts`, the
    turn-capture sink and the diagnostics barrel. If 7c.6 or 7c.7 landed
    first, they stay as it built them, this slice's diff leaves them
    unchanged, and criterion 13's case is the one that slice added. If
    7c.6 has landed, this slice adds no `recordSummary` call at the
    empty-window return (`periodic-classifier.ts:201-214`): the pass's
    one call is 7c.6's, after its prompt fit, this slice writes three of
    its four sites, and criterion 12's periodic case reads the fitted
    window's first and last turn positions. If 7c.7 has landed,
    `per-turn.ts`'s `definePipeline` literal (`:606-615`) keeps
    `chapter-summary-regen` in its `blockedBy` beside `anchorMode`;
    `BlockingKind` and `PipelineInputMap` in `lib/pipeline/types.ts`
    keep the new kind and its input, and `PhaseEmittedEvent` its
    `metadata_progress` event; `handleEvent` keeps 7c.7's
    `metadata_progress` branch beside the `produced-entry` check; in
    `chapter-close-metadata.ts` the close's record after
    `nextSequenceNumber` stays in the metadata phase, with the part cut
    in 7c.7's `cutChapterRangeParts` and the re-run path still returning
    before it; and `eslint.config.js` keeps 7c.7's added name beside
    this slice's comment edit. If
    [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
    has landed, `chapter-close-boundary.ts` keeps its lore cap read at
    the top of `closeBoundaryPhase` (`:82-87`), above the re-run branch,
    with this slice's calls in `parkRange` and `parkRerunRange`, and
    `chapter-close-boundary.test.ts` keeps 7c.5's cases beside this
    slice's. If
    [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
    has landed, `per-turn.ts` keeps the `blockCutOff` it passes into the
    narrative report's build (`:466-475`). If
    [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
    has landed, `app/_layout.tsx` keeps `<LeadPickerHost />` after
    `<ChapterOverlaysHost />`, inside the tree the language rebuild
    remounts, and the main-log bridge stays in `RootLayout`'s own
    effect, above that tree.
38. Slice 7b.2: `observability.md`'s `retrieval.*` inventory line,
    rewritten from the code's kinds, keeps 7b.2's
    `retrieval.unexpected_failed`; if this slice lands first, 7b.2 adds
    it to the rewritten line.

**Docs and gates.**

39. The canon, doc and comment edits under Scope: in are in the PR
    (review check).
40. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm exec tsc -p electron/tsconfig.json --noEmit` (which compiles
    every file under `electron/`, its tests included, so none of them
    imports `lib/`), `pnpm lint:docs`, `pnpm test:run`, `pnpm test:e2e`
    and `pnpm test:e2e:packaged` pass.

## Tests

- **Unit (vitest, `--project unit`).** The slice's weight: the tiers and
  the byte ceiling, the anchors and reasons through the orchestrator,
  the summaries in each definition's tests, main's emitter, handler and
  counter with fakes (the unit project includes `electron/**`), the
  ingest and the bridge, the parser and the typed error. Stub phases run
  on `lib/pipeline/__tests__/harness.ts`; the real definitions on their
  existing fixtures. Every new assertion is mutation-checked: a green
  run alone doesn't show a test can fail.
- **The mapper's fixtures** are the strings the first task captured on
  the shipped runtimes, never messages Node's SQLite produces. A
  `.toThrow` assertion on the typed error's class holds only with
  `pnpm typecheck` beside it (the lesson in Required reading).
- **E2E (desktop).** `e2e/tests/main-process-log.spec.ts`: the IPC seam
  from main's handler through the preload to the renderer's ingest, run
  in both launch modes (`pnpm test:e2e` and `pnpm test:e2e:packaged`,
  criterion 21). It asserts the renderer's console mirror, since no
  screen shows the log until 7b.4.
- **Manual.** The packaged check (criterion 22). The mapper's first task
  runs on the Android dev client; nothing else here is native-specific
  beyond the ceiling, which criterion 5 reviews.
- **No stories.** Nothing here renders.

## Open questions

- **What the bindings wrap around SQLite's text.** The first task
  settles it. If a binding drops the column names (a code alone, say),
  that platform's fields are what its message carries, and the
  Definition of done's "on desktop and on Android" is reported against
  the captured strings rather than met by a guess.
- **`app.evaluate` and main's handler.** The E2E spec assumes a
  rejection raised through Playwright's `app.evaluate` reaches the
  app's `unhandledRejection` handler. If Playwright's own main-process
  loader handles it first, the spec raises it through the switch
  instead, which needs `launchApp` (`e2e/harness/launch.ts:145-149`) to
  take extra arguments, and a way to see the drained record before the
  console listener attaches.
- **The review cap.** About 55 non-doc files at this scope, under
  CodeRabbit's 100. If the plan's diff nears it, main's log is the upper
  stacked PR.
- **A call whose `Request` can't be built leaves no row.**
  `createFetchWithCapture` builds its `Request`
  (`lib/ai/transport/fetch.ts:53`) before `beginCall` (`:56`), so an
  unparseable URL (a bad port, a space in the host) or a header value
  the `Request` refuses (a key holding a zero-width space or a newline)
  throws with no call-log row; Slice 7.2's catalog fetch reports it as
  `network`. On Android whatwg-fetch builds the `Request` without
  validating, so the call is logged there. Whether the capture logs such
  a call as failed is this slice's, beside `failCall`'s error name.
  Found at Slice 7.2's review (2026-12-04).
- **Main's stored-language read keeps a `console.warn`.**
  `readStoredUiLanguageOn` (`electron/db/service.ts:130-143`, Slice
  7.10) warns through `console` when the read throws and boot falls
  back to the OS languages. A packaged build shows no stdout, and the
  renderer never hears of it. Scope: in → What keeps `console` predates
  it: does main's log take it (its pre-attach buffer would carry it to
  the renderer), or does it stay on `console`? Found at Slice 7.10's
  review (2026-12-14).

- **The model card's fetch timeout stops at the headers.**
  `lib/embedder/download/model-card.ts`'s fetch helper clears its timer
  once the response headers arrive, so a body that stalls leaves the
  card fetch waiting until the user cancels. Older than Slice 7.8,
  whose HF listing fetch now keeps its timer through the body read.
  Found at Slice 7.8's review (2026-12-07). **Settled by** one fetch
  helper whose timer covers the body. Routed here from the triage inbox (2026-12-20): this slice's R5 builds that one helper for the model card's requests and the Hugging Face ones, so the settle is its timer also covering the body read.

- **`failCall`'s rewrite keeps the message redaction.** Since the
  2026-12-20 triage pass, `failCall`
  (`lib/diagnostics/sinks/http-call-sink.ts`) stores a failed call's
  message through `redactSecretsInText`, so a transport rejection that
  quotes the request URL can't put a `?key=` into the row; a response
  body stays as it comes, as
  [observability.md](../../../../observability.md) decides. Default:
  this slice's `errorName` rewrite keeps both.

## Implementation notes

_Populated at finish: notable deviations from the plan and resolved developer decisions._
