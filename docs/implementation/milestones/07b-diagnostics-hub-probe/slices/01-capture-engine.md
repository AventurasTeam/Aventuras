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
- **Works in files Milestone 7 left changed
  ([C7](../milestone.md#c7--shared-files)).** That milestone has shipped.
  Criteria 32 to 36 list what this slice keeps of its code, in the
  orchestrator and `lib/pipeline/types.ts`, `per-turn.ts`, the capture
  fetch, `lib/diagnostics`, `electron/main.ts`, the native bridge and
  `app/_layout.tsx`.
- **Shares `eslint.config.js` with
  [Slice 7b.2](./02-probe-capture-simulator.md), unordered
  ([C7](../milestone.md#c7--shared-files)).** 7b.2 drops
  `per-turn-retrieval.ts` from the `appSettingsStore` fence's `ignores`
  (`:371`) and rewords its message; this slice narrows the
  `no-console` override at `:411-427`. The second to land rebases and keeps the other's edit
  (criterion 38).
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
    from after the empty-window return (`:204-212`), where this slice
    records it, to after its prompt fit, with the fitted window's
    positions.
  - With 7c.7: the `per-turn.ts` pipeline literal (`:599-608`), where it
    adds `chapter-summary-regen` to the `blockedBy` beside this slice's
    `anchorMode`; `lib/pipeline/types.ts` (the kind in `BlockingKind`,
    its input in `PipelineInputMap`, a `metadata_progress` event); the
    orchestrator's `handleEvent`, which gains a `metadata_progress`
    branch; `chapter-close-metadata.ts`, where it lifts the part cut
    into `cutChapterRangeParts` and this slice records after
    `nextSequenceNumber`; and `eslint.config.js`, where it adds one name
    to a list and this slice narrows the `no-console` override.
  - `per-turn.ts` with
    [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md),
    which passes `blockCutOff` into the narrative report's build
    (`:459-468`).
  - `app/_layout.tsx` with
    [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md),
    which mounts `<LeadPickerHost />` after `<ChapterOverlaysHost />`.
- **Size:** about 22 tasks. The call buffer 4 (the store's mark,
  `errorName` and the barrel; the tiers; the byte ceiling;
  `bodyCaptured`); the captures 5
  (anchors, the summary type, the close's sites, the pass's and the
  refresh's sites, durations and reasons with the grouping test); main's
  log 7 (`LOG_SUBSYSTEMS` with `ingestMainLog`, main's emitter, main's
  five warnings, the rejection handler with its switch, the bridge copies
  and preload, the renderer bridge and its mount, the E2E spec with the
  packaged check); the mapper 4 (the failure text, the typed error, the
  parser on the port, the orchestrator's fields); R5's helper 1; canon
  and comments 1. If planning lands past 24, the split is main's log: its
  seven tasks become a slice of their own (or the upper of two stacked
  PRs), since they share only `lib/diagnostics/kinds.ts`, the barrel and
  `app/_layout.tsx` with the rest.

## Goal

The sinks hold what the hub will show. This slice delivers a call buffer
that never locks (500 rows, canon's three eviction tiers, a byte ceiling
that strips bodies and keeps rows, and a mark for the newest whole-row
eviction of a run's call); a native streamed call marked as never having
had its body captured (R4); an anchor and a typed summary on every run, a
duration on every phase exit and a concise reason on every abort;
Electron main's log emitter, main's five warnings on it, and its
unhandled-rejection handler, all drained into the renderer's log over a
new bridge channel; a failed database write that names its table, row and
constraint on the log entries that report it (R3); and a log line for a
failed Hugging Face request (R5). Nothing here renders: the hub's tabs
are 7b.4's and 7b.6's.

## Background

Canon's sinks are ahead of the code. The call buffer caps at 200 and
never evicts a call whose run still has a capture
(`lib/diagnostics/sinks/http-call-sink.ts:15,48-74`), so once resident
runs fill it every new call is dropped. Every capture starts with no
anchor (`lib/pipeline/runtime/orchestrator.ts:179`), so a chapter close
or a classifier pass is a turn of its own, and no phase writes a summary.
Electron main has no structured log: nothing in `electron/main.ts`
handles a rejection, and nothing carries a record to the renderer. Five
faults main recovers from go to `console.warn` and reach no log. A
failed write reaches the log as SQLite's message alone, wrapped one
frame after the throw (`orchestrator.ts:199-201,222-226`), because
nothing there holds the write it failed on.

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
  (the kinds this slice adds)
- [observability.md → Store ownership and gate wiring](../../../../observability.md#store-ownership-and-gate-wiring)
  (its last paragraph too: what boot holds until the settings load),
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

- `HTTP_CALLS_CAP` goes from 200 to 500 (`http-call-sink.ts:15`).
- `appendHttpCall` (`:48-74`) drops the lock on resident actions. At the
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
  `finalizeCall` replaces the row (`:76-92`) for `completeCall` and for
  `failCall` (`:131-141`) alike, so it carries the old row's estimate to
  the replacement, and `completeCall` adds the response's. A failed row
  keeps its request body, and without the carried estimate it would
  hold bytes the total never counts and never be stripped. One row can
  be finalized twice: a refused event stream whose capture read fails is
  completed, then failed (`lib/ai/transport/fetch.ts:152-159`). After each
  `beginCall` and `completeCall`, and at once when
  `setHttpBodyByteCeiling` lowers the ceiling, while the total exceeds
  the ceiling the oldest eligible row, in the same tier order, is
  replaced with its two bodies removed and `bodiesEvicted: true`.
  Eligible means not in flight, not already stripped, holding bytes, and
  not the row just added or just completed. Every other field stays.
- A running total must not outlive `clearBuffers()`, which lives in the
  store module, not the sink. Summing the current rows' estimates at each
  check (at most 500) avoids keeping one.
- **The ceilings.** `HTTP_BODIES_BYTE_CEILING_DESKTOP` (50 MiB, the
  default), `HTTP_BODIES_BYTE_CEILING_NATIVE` (20 MiB) and
  `setHttpBodyByteCeiling(bytes)`. `app/_layout.tsx` sets the native one
  when `Platform.OS` isn't `web`, before any call can be captured: at
  module scope, or in an effect that runs on mount. Boot itself makes
  captured calls, since `runBootstrap` starts the launch catalog refresh
  (`lib/boot/bootstrap.ts:280`) before the phase leaves `loading`, so the
  main-log bridge's effect runs too late to set it.
  `lib/diagnostics` and `lib/boot/bootstrap.ts` import nothing from
  `react-native` (canon), so this slice doesn't edit `bootstrap.ts`.
- The cap test at `http-call-sink.test.ts:238` is rewritten for 500 and
  the tiers.

### A body native never captured (R4)

- `HttpCall` (`lib/diagnostics/types.ts:14-31`) gains
  `bodiesEvicted?: true` and `bodyCaptured?: false`. `completeCall`
  takes `bodyCaptured?: false` and writes it only when given.
- The native streaming branch (`lib/ai/transport/fetch.ts:125-137`)
  completes at the headers with `bodyCaptured: false`, a refused event
  stream (a non-2xx status) included. Its `durationMs` is then time to
  headers, which `completeCall` already computes there.
- No other branch passes the field: every other path completes with the
  body or fails the call. A refusal whose capture read fails does both
  (`:152-159`): it is completed with its status and no body, then failed,
  and its bodyless `completeCall` sets no `bodyCaptured`.
- Such a row still holds its request body, so byte pressure can strip it
  and leave both marks. Which notes show is the hub's (C1: each body
  slot its own).

### A failed call's error name (C1)

- `HttpCall` gains `errorName?: string`: the thrown error's `name` when
  it has one. `failCall` (`http-call-sink.ts:131-141`) sets it from an
  `Error`'s `name` and leaves it out for a thrown non-`Error`. 7b.4 shows
  it as the failed row's error kind.
- `failCall` goes on storing the message as
  `redactSecretsInText(messageOf(error))` (`:138`), so a transport
  rejection that quotes the request URL can't put a `?key=` into the row.
  A response body stays as it comes, as
  [Header redaction](../../../../observability.md#header-redaction)
  decides.
- The capture fetch hands `failCall` only `String(err)` today, at three
  sites (`lib/ai/transport/fetch.ts:158,173,203`), which loses the name
  before the sink sees it. All three pass the thrown value itself, or a
  `TimeoutError` with its message when the call's bound expired
  ([Developer decisions](#developer-decisions)). The row's `error` then holds the message alone (`network down`, not
  `Error: network down`), with the name in `errorName`;
  `fetch.test.ts:108,173,230` flip with it.

### Run anchors (C1)

- `Pipeline` (`lib/pipeline/types.ts:226-244`) gains
  `anchorMode?: 'head-entry' | 'produced-entry'`, read as `head-entry`
  when absent. `per-turn.ts` declares `produced-entry` in its
  `definePipeline` (`:599-608`); no other definition declares one.
- **The head read.** For a `head-entry` run, and only while
  `isDiagnosticsEnabled()` is true, `beginRun` (`orchestrator.ts:165-186`)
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
  `recordTargetEntry` (`:241-243`) only for such a run. Only `per-turn`
  emits `createStoryEntry` from a phase (`per-turn.ts:536-555`), so no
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
    (`periodic-classifier.ts:204-212`),
    `{ kind: 'periodic-classifier', fromPosition, toPosition }` from the
    first and last turn of the window the prompt carries; nothing for an
    empty window. Canon records it after any prompt-budget trim; there is
    none today, and Milestone 7c's prompt-budget work moves the call.
  - **Suggestion refresh.** `{ kind: 'suggestion-refresh', targetEntryId }`
    once `findSuggestionAnchor` returns the anchor
    (`suggestion-refresh.ts:118`).

### Phase durations and outcome reasons (C1)

- `runNode` (`orchestrator.ts:323-344`) sets the exit event's
  `durationMs` to its exit time minus its own enter time. A parallel
  group is one node: one enter, one exit.
- `abortRun` passes canon's concise reason to `endTurn` where it passes
  `cause.reason` today (`:527`). It reads the failure the run ends with,
  after a throwing reversal has replaced it (`:494-502`):
  - a cancel with no failure: `'user-cancel'`;
  - `provider` and `embedder`: the failure's `reason`;
  - `context-window` and `reply-cut-off`: its `kind`;
  - `config-resolver`: its `failure`;
  - `phase-logic`, `action-layer` and `orchestrator`:
    `pipelineErrorDetail(failure)`, else `failure.kind` when that is
    empty.

  One pure function maps it, so its cases test alone.

- `pipeline.run_aborted` keeps `reason: cause.reason`
  (`lib/pipeline/__tests__/fault-scenarios.test.ts:191` pins it) and its
  level, debug for a run with no failure to report and error otherwise
  (`:529`): the dev client toasts every warn and error line, and a cancel
  is no failure.
- `unwindRun` keeps `'unwound'` (`:154`), which two tests pin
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
    which imports nothing from `electron`. If planning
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
  - Subscribers in a `Map<MainLogSender, () => void>`, torn down on
    unsubscribe, `destroyed`, `render-process-gone` and `did-navigate`,
    as the window guards are (`electron/main.ts:236,264`); an in-page
    navigation keeps the subscription. The listeners are the module's
    own, not a line in `createWindow`'s `releaseSender()` (`:204-207`),
    so its test drives each teardown with fakes.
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
  can't import `lib/`. Main's own `contentOf`
  (`electron/boot-failure.ts`) isn't that ladder: it writes a plain
  object as `[object Object]`, not as JSON. The handler emits
  `app.unhandled_rejection` with `error` and `id`, and
  `app.rejection_handled_late` with `id`. No `uncaughtException` hook.
- **Registration.** In `electron/main.ts`, right after
  `requestSingleInstanceLock()` confirms the primary instance (`:59-60`)
  and before `app.whenReady().then(boot)` (`:465-476`); a second
  instance registers nothing. The subscribe and unsubscribe handlers are
  `ipcMain.on` listeners beside the other `native:` handlers in `boot()`
  (from `:322`).
- **What keeps `console`.** Two calls, beside the emitter's own mirror.
  The boot chain's `.catch` keeps its `console.error` and
  `reportBootFailure`, as canon says: it exits before any window exists.
  The bundle protocol's `console.error` (`:100`) stays too: the asset
  that failed may be the page itself. A later asset's failure reaches
  Node's console only. Every `console.warn` moves to the emitter
  (below).
- **A way to raise one.** A command-line switch,
  `--aventuras-raise-main-rejection`, read right after the handler
  registers, raises one unhandled rejection in main before `whenReady`,
  so before any window exists. It works in every build, packaged
  included, since the Definition of done's check runs in the packaged
  app; nothing in the UI reaches it. `aventuras-no-devtools-window`
  (`electron/main.ts:290`) is the precedent.

### Main's warnings on its log (C1)

Every `console.warn` in `electron/` becomes a `mainLog.warn` (settled
2026-12-22):

| Call site                                              | Kind                                | Fields          |
| ------------------------------------------------------ | ----------------------------------- | --------------- |
| `electron/db/service.ts:141`, `readStoredUiLanguageOn` | `bootstrap.ui_language_read_failed` | `error`         |
| `electron/embedder/service.ts:119`, `settleDisposal`   | `embedder.session_release_failed`   | `dir`, `error`  |
| `electron/embedder/service.ts:547`, `listInstalled`    | `embedder.installed_entry_skipped`  | `dir`, `error`  |
| `electron/embedder/downloads.ts:95`, `lateRefusal`     | `embedder.file_cleanup_failed`      | `file`, `error` |
| `electron/embedder/imports.ts:220`, `copyInto`         | `embedder.import_cleanup_failed`    | `dir`, `error`  |

- **Kinds.** The four `embedder.*` kinds are ones Android already logs, so
  a kind names one fault on either platform: a session release
  (`lib/embedder/local/runtime.native.ts:110`, which has the model id
  where main has only its folder), a folder the scan skips (`:494`), a
  leftover file's delete (`lib/embedder/local/replace-file.native.ts:10`)
  and a failed import's cleanup
  (`lib/embedder/download/driver.native.ts:174`). `error` is the message,
  as theirs is (`messageOf`, `electron/embedder/thrown.ts`).
- **Importing it is safe at all five.** The emitter imports nothing from
  `electron` at runtime and nothing from these modules, so no import
  cycle forms. `scripts/close-probe-embedder.ts` loads
  `electron/embedder/service.ts` outside Electron, which works
  because the emitter imports nothing from `electron`. Nothing subscribes there, so
  a warning in that script prints nothing.
- **Before the window.** Only the stored-language read runs then:
  `boot()` makes it (`electron/main.ts:305`) before `createWindow()`
  (`:458`), and the pre-attach buffer carries its record to the renderer.
  If boot fails between the two, the record goes with the process.
- **With a window but no subscriber.** The other four follow an IPC call,
  so a window exists, but the renderer subscribes only once boot has left
  `loading`, and a reload drops the subscription. A reload or a crash is
  also what aborts a running import (`releaseSender()`, `:204-207`), so
  that cleanup's record is usually a buffered one.
- **Gated like any kind.** None joins `ALWAYS_RECORDED`: with diagnostics
  off the renderer drops the record, and main prints nothing.
- **Tests.** Nine spies on `console.warn` move to `mainLog.warn`:
  `electron/db/service.test.ts:127,138,165`,
  `electron/embedder/service.test.ts:540,555,566,978`,
  `electron/embedder/downloads.test.ts:586` and
  `electron/embedder/imports.test.ts:508`. Three of them assert silence
  (`db/service.test.ts:138,165`, `embedder/service.test.ts:555`) and
  would pass on `console` whatever the code did.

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
- **`ingestMainLog(record)`** in
  `lib/diagnostics/core/ingest-main-log.ts`,
  writing through `emit` (`:49-88`), which already takes an `emittedAt`.
  In canon's order: validate `level` (else `error`) and the kind's
  subsystem prefix (else `app.main_log_invalid_kind` with `rawKind`, and
  a warning in dev); apply the renderer's gate before reading `fields`,
  which `emit`'s own check is too late for; scrub every string leaf
  through `redactSecretsInText`, each guarded; stamp `process: 'main'`
  last, keep a finite `emittedAt`, mint the id, push, mirror. No
  `actionId`. It reuses `ALWAYS_RECORDED` (`:20-30`) and adds no kind to
  it. `holdGatedLogs` (`:32-47`) stays as it is: boot releases its hold
  before the phase leaves `loading`, so no main record arrives in one.
- **`lib/boot/main-log-bridge.ts`**: `subscribeMainProcessLogs()`, a
  no-op returning a no-op where `window.native?.onMainLog` is absent
  (Android, iOS, plain web), else subscribing `ingestMainLog` and
  returning the unsubscribe. Exported from `lib/boot`.
- **The mount.** An effect of `RootLayout` itself
  (`app/_layout.tsx:93-121`, above its early returns), keyed on one
  boolean, boot having left `loading`, so a later phase change (a reset
  from `config-corrupt` to `ready`) doesn't resubscribe. Not a component
  in the returned tree: a language pick remounts everything under
  `UiLanguageRebuildRoot` (`:153`), and a bridge there would subscribe
  twice (C1). By the time the effect runs, `runBootstrap` has hydrated
  the gate and the secrets, so drained records meet both.

### The write-error mapper (C6, R3)

- **The typed error.** Both `runInTransaction` calls in
  `lib/actions/delta/apply-delta-action.ts` (`:209` for one delta,
  `:389` for a group) gain a catch that rethrows a typed error (for
  example `DeltaWriteError`). It holds the cause, the cause's message as
  its own `message`, and the prepared targets: each prepared outcome's
  `targetTable` and `targetId`, and each row its delete cascades
  (`cascadedRows`, `:134-137`).
- **Only the transaction.** A handler's throw (`:189`, `:339`) and a
  throw after the commit (the readback at `:220-223`, the store patches)
  pass through as they are.
- **What counts as a prepared write** is C6's: each action's target row
  and the rows its delete cascades to, not the `deltas` log row, which
  logs the action rather than being one of its targets. A failure parsed to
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

- **The row.** `targetId` is set only when exactly one prepared row
  is on the parsed table, for one delta and a group alike. A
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
- **The orchestrator.** `ActionLayerError` (`orchestrator.ts:38-45`)
  carries the fields; the two catches (`:199-201`, `:222-226`) fill them
  from `describeWriteError(e)`; `runPhases`' catch (`:592-603`) spreads
  them into the `action-layer` error and onto
  `pipeline.phase_exception`'s fields. `ActionRejectedError` (`:47-52`),
  a refusal, carries none.
- **Which errors put them on a log entry.** Only an `action-layer` error
  whose `constraintViolated` is set. Every failure the parser maps sets
  it, and no refusal does, though two refusals name a table of their own
  (`tableName` at `close-agent/close-stackables.ts:117` and
  `close-agent/close-awareness.ts:348`).
- `pipeline.run_aborted` (`:529-538`) carries them when the failure it
  reports passes that test. When the reversal threw, that failure is the
  reversal's (`:494-502`) and the entry carries none.
- The refusals stay unmapped and unedited:
  `chapter-close-metadata.ts:184`, `close-agent/close-stackables.ts:115`,
  `close-agent/close-awareness.ts:346`.
- The fields also ride the run's `TxResult.error` and the bus's
  `run_complete` error. No screen reads them.

### Hugging Face request failures (R5)

- Four requests go to Hugging Face: the model card's metadata, license
  text and README (`model-card.ts:59,111-113,132`) and the listing an id
  resolves through (`hf-model.ts:145`). Each file has a
  `fetchWithTimeout` of its own: `model-card.ts:26-30` clears its timer
  once the headers arrive, so a body that stalls hangs the card until the
  user cancels, while `hf-model.ts:110-122` keeps it through the body.
- One helper in `lib/embedder/download/` replaces both, on the second's
  signature: the caller's `fetch`, the URL and a `read` that runs inside
  the timer. So a stalled card body fails as an unreachable source does.
- It logs a failure at warn, `embedder.hf_request_failed`, with the URL
  and the status or the error's message, then returns or rethrows as
  today. It takes the statuses its caller treats as an answer, which log
  nothing: the license dataset's 404 (no standard text,
  `model-card.ts:117`), the README's 404 (an empty card, `:136`) and the
  listing's 401 and 404 (no such model, `hf-model.ts:156`).
- Any other status throws an `HfStatusError`, from the helper and in the
  caller's words: the dialog reads it to tell a rate limit
  or a refusal from an unreachable source
  (`components/compounds/embedder-download-dialog.tsx:1421`).
- File downloads already log their failures
  (`lib/embedder/download/driver.ts:62,71`, `driver.native.ts:249`).
- Neither goes through `createFetchWithCapture`: the call log holds the
  provider transport's requests only (R5).

### The barrel (C1)

`lib/diagnostics/index.ts` gains `TurnCaptureSummary`, `LOG_SUBSYSTEMS`,
`LOG_ENTRIES_CAP` (`store.ts:6`, private today),
`setHttpBodyByteCeiling`, the two ceiling constants and `ingestMainLog`.
`HttpCall`, exported already, carries `bodiesEvicted`, `bodyCaptured`
and `errorName`. `lastEvictedTurnCallAt` reaches readers through
`useDiagnosticsStore` and `getDiagnosticsSnapshot`. `MainLogRecord` comes
from `types/native.d.ts`, as `lib/embedder` takes its bridge types from
`types/embedder-bridge.d.ts` (`lib/embedder/installed.ts:3-7`). A deep
import fails lint
(`lib/diagnostics/__tests__/eslint-rules.test.ts:24-31`).

### Canon, docs and comments this PR edits

R3's, R4's and R5's own text is the canon pass's (C8). This PR makes the
rest:

- `observability.md`:
  - Ring buffer behavior: the `lastEvictedTurnCallAt` caveat is
    conservative, not exact; a whole-row eviction of a later run's call
    can raise the mark past an older run that lost nothing (C1).
  - Performance budget (`:1511-1514`): both sinks replace a bounded
    array on each write; there is no head-pointer rotation.
  - The `HttpCall` block gains `errorName`, and Header redaction's
    sentence on what `failCall` stores names it (C1).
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
    `pipeline.run_aborted`; `embedder.hf_request_failed`; and main's five
    warnings, `bootstrap.ui_language_read_failed` on the `bootstrap.*`
    line and `session_release_failed`, `installed_entry_skipped`,
    `file_cleanup_failed` and `import_cleanup_failed` on the `embedder.*`
    line, which main and the native runtime both log. The `retrieval.*`
    line is 7b.2's.
- `generation-pipeline.md` → Fatal error categories, "Where they show":
  the two log entries take the fields only from an error whose
  `constraintViolated` is set. The sentence that a refusal carries none
  becomes true of the entries, not of the error, since two refusals name
  a table.
- `diagnostics.md` → Buffer-truth indication: "stays exact under tiered
  eviction" (`:380`) becomes conservative, with the same reason.
- `docs/implementation/milestones/01-spine/slices/05b-stub-and-recovery.md`:
  the recovery modal that "lands with the Diagnostics Hub later"
  (`:67-68`) ships as `CrashRecoveryModalHost` (`app/_layout.tsx:158`);
  the carried follow-up (`:289-294`) that sends the `action-layer`
  fields and a `CallRetryError` mapper to M7.3 now points at this slice
  for the fields and at `toPipelineError` (`lib/pipeline/call-error.ts:15`),
  which ships.
- `eslint.config.js:411-427`: the comment says Electron main has "no
  other diagnostic surface". It has `mainLog` now, so `no-console` is
  off in `electron/` only for `main.ts` (the boot failure and the bundle
  protocol), the emitter's mirror and tests.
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
- The action id on the classifier's description embeds (7b.6). The
  retrieval and close embeds carry theirs.
- `captureProbe`'s gate and every retrieval failure capture
  ([Slice 7b.2](./02-probe-capture-simulator.md)). This slice doesn't
  edit `lib/pipeline/definitions/per-turn-retrieval.ts`.
- The set of known secrets and how it grows: `ingestMainLog` calls
  `redactSecretsInText` on it as it stands.
- Embedder downloads and Hugging Face requests in the call log (ruled
  out, R5); capturing streamed bodies on native, which
  [`parked.md`](../../../../parked.md#observability--streamed-response-bodies-on-native)
  already holds.
- Main-process emissions beyond the rejection handler and main's five
  warnings.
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
5. `app/_layout.tsx` sets the native ceiling off web only, at module
   scope or on mount, so before boot's first captured call. It mounts the
   main-log bridge in `RootLayout`'s own effect, keyed on boot having
   left `loading`, not in a component of the tree it returns (review
   check).
6. `lib/diagnostics/__tests__/public-api-surface.test.ts`: the barrel
   exports `LOG_SUBSYSTEMS`, `LOG_ENTRIES_CAP`, `setHttpBodyByteCeiling`,
   both ceiling constants and `ingestMainLog`, and
   `getDiagnosticsSnapshot()` returns `lastEvictedTurnCallAt`.

**A body never captured, and a failed call's name.**

7. `lib/ai/transport/fetch.test.ts`: the two uncloneable event streams,
   the reply (`:250`) and the refusal (`:278`), record
   `bodyCaptured: false` with `streamed: true` and no response body. The
   cloneable stream, the cloneable refusal (`:176`), the non-streaming
   and the rebuilt non-streaming cases record no `bodyCaptured` key, and
   neither does a failed call, the refusal whose capture read fails
   (`:204`) included.
8. `lib/diagnostics/sinks/http-call-sink.test.ts`: a call failed with a
   named `Error` (a `TypeError`, an `Error` whose `name` is
   `TimeoutError`) carries that name in `errorName` and its message in
   `error`; a call failed with a thrown non-`Error` has no `errorName`
   key; a rejection that quotes a URL with its key (`:90`) is still
   stored redacted. `fetch.test.ts`: a rejected fetch, a failed stream
   read and a failed refusal read pass the thrown error itself to
   `failCall` (`:108`, `:173`, `:230`).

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
18. `lib/diagnostics/core/ingest-main-log.test.ts`: `ingestMainLog` stamps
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

23. Main's five warnings reach `mainLog.warn` with the kinds and fields
    Scope: in lists, asserted in `electron/db/service.test.ts` and, under
    `electron/embedder/`, in `service.test.ts`, `downloads.test.ts` and
    `imports.test.ts`. The three cases that assert silence watch
    `mainLog.warn`. Tests aside, the only `console` calls left in
    `electron/` are `electron/main.ts`'s two and the emitter's mirror (a
    grep, recorded in the PR).

**The mapper.**

24. The parser's test (beside it in `lib/actions/delta/`): every string
    the first task captured, from both platforms, parses as Scope: in
    lists; an unknown message gives no fields.
25. `lib/actions/delta/apply-delta-action.test.ts`, with a context
    whose `runInTransaction` rejects with a captured message: one delta
    and a group each throw the typed error with the cause's message and
    their prepared targets; a handler's throw and a readback's throw
    pass through untyped; `describeWriteError` answers for the typed
    error and returns `undefined` for a plain `Error` with the same
    message.
26. Same file, the row: one delta's UNIQUE on its target's table names
    its row; a group with two targets on the parsed table names none; a
    relationship create names the id its handler minted; a failure
    parsed to `deltas` names none.
27. The orchestrator (in `lib/pipeline/__tests__/fault-scenarios.test.ts`
    or a file beside it): a phase's delta whose write fails with a
    captured UNIQUE message logs `pipeline.phase_exception` with
    `tableName`, `constraintViolated` and `targetId`, and
    `pipeline.run_aborted` with the same; with the reversal made to
    throw, `run_aborted` carries none; a refused action carries none, and
    neither does a phase that returns an `action-layer` failure with a
    `tableName` and no `constraintViolated`.
28. `lib/actions/row-save/commit-row-save.test.ts`: a write that fails
    in the transaction logs `action_layer.*_save_failed` with the
    cause's message unchanged.

**Hugging Face requests.**

29. `lib/embedder/download/model-card.test.ts` and `hf-model.test.ts`: a
    network failure and a 500 on each of the four requests log
    `embedder.hf_request_failed` with the URL. `fetchModelCard` still
    rejects with an `HfStatusError` for the 500, and `resolveHfModel`
    still answers `unreachable` for both. The license text's 404, the
    README's 404 and the listing's 401 and 404 log nothing. A card body
    that never ends rejects once the timer fires, and logs.
30. In `lib/embedder/download/`, tests aside, `fetch` and `fetchImpl` are
    called in the helper only (a grep for both names, recorded in the
    PR).

**Mutation checks**, each recorded in the PR (copy the file aside,
mutate, run, restore with `cp`; never `git stash`):

31. Each turns its named test red: tiers 1 and 2 swapped (1); the
    newest-row exemption removed (4); the head read's gate removed (10);
    the `produced-entry` check on `recordTargetEntry` removed (9);
    `describeWriteError` answering for any `Error` (25); the one-target
    rule loosened to "first target on the table" (26); `run_aborted`
    taking the fields off any `action-layer` error (27); `ingestMainLog`
    reading `fields` before its gate (18); the drain sent before the
    splice (14); a once-only flag on the drain (14); no estimate carried
    to a failed row (4); `failCall` setting no `errorName` (8); the
    refusal branch handing the sink a string (8); the Hugging Face timer
    cleared at the headers (29); a `NativeApi` member in one copy alone
    (16); a `MAIN_LOG_SUBSYSTEMS` member missing from `LOG_SUBSYSTEMS`
    (20).

**Kept from Milestone 7** ([C7](../milestone.md#c7--shared-files)):

32. The pipeline. `runPhases`, `runNode`, `runParallelGroup` and
    `phaseContextOf` go on threading the run's `runSettings`, with this
    slice's `durationMs` and catch fields beside it; `phase_failed` still
    logs a failure's `subsystem`; `PhaseContext.runSettings`
    (`lib/pipeline/types.ts:147`) stays beside `anchorMode`. Phases read
    app settings from `ctx.runSettings`, never `appSettingsStore`, which
    lint bans there. `per-turn.ts` keeps its `cutOffMark` (`:520`).
33. Electron main and the bridge. The rejection handlers register before
    `boot()` runs; the boot chain's `.catch` keeps its dialog in the
    stored language's strings; the menu is still built after `initDb()`;
    `applyResponseHeaders()` still registers the one `onHeadersReceived`
    listener; and the embedder IPC handlers stay. Both `NativeApi` copies
    and the preload keep `osVersion`, which the whole-file check covers.
34. `lib/diagnostics`. The barrel keeps `registerProviderSecrets`,
    `__resetHttpCallKnownSecrets`, `holdGatedLogs` and
    `isDevDiagnosticsForced`; `ALWAYS_RECORDED` keeps its seven kinds;
    `http-call-sink.test.ts` keeps its two custom-header cases (`:200`,
    `:219`), and this slice's tests reset the secrets with
    `__resetHttpCallKnownSecrets`.
35. The capture fetch. `rewriteBody` still runs before the `Request` is
    built (`lib/ai/transport/fetch.ts:98`), so the captured body is the
    body sent, and a cloneable event-stream refusal is still read before
    it is handed on (`:141-161`).
36. `app/_layout.tsx` keeps its other hooks and the tree under
    `UiLanguageRebuildRoot`; the main-log bridge sits above that tree.

**Shared files.** Each holds if the other slice has landed first:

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
    empty-window return (`periodic-classifier.ts:204-212`): the pass's
    one call is 7c.6's, after its prompt fit, this slice writes three of
    its four sites, and criterion 12's periodic case reads the fitted
    window's first and last turn positions. If 7c.7 has landed,
    `per-turn.ts`'s `definePipeline` literal (`:599-608`) keeps
    `chapter-summary-regen` in its `blockedBy` beside `anchorMode`;
    `BlockingKind` and `PipelineInputMap` in `lib/pipeline/types.ts`
    keep the new kind and its input, and `PhaseEmittedEvent` its
    `metadata_progress` event; `handleEvent` keeps 7c.7's
    `metadata_progress` branch beside the `produced-entry` check; in
    `chapter-close-metadata.ts` the close's record after
    `nextSequenceNumber` stays in the metadata phase, with the part cut
    in 7c.7's `cutChapterRangeParts` and the re-run path still returning
    before it; and `eslint.config.js` keeps 7c.7's added name beside
    this slice's narrowed `no-console` override. If
    [Slice 7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
    has landed, `per-turn.ts` keeps the `blockCutOff` it passes into the
    narrative report's build (`:459-468`). If
    [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
    has landed, `app/_layout.tsx` keeps `<LeadPickerHost />` after
    `<ChapterOverlaysHost />`, inside the tree the language rebuild
    remounts, and the main-log bridge stays in `RootLayout`'s own
    effect, above that tree.
38. [Slice 7b.2](./02-probe-capture-simulator.md): `eslint.config.js`
    keeps its edit to the `appSettingsStore` fence, with
    `per-turn-retrieval.ts` out of the `ignores` (`:371`) and the message
    reworded, beside this slice's narrowed `no-console` override
    (`:411-427`).

**Docs and gates.**

39. The canon, doc and comment edits under Scope: in are in the PR
    (review check).
40. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm exec tsc -p electron/tsconfig.json --noEmit` (which compiles
    every file under `electron/`, its tests included, so none of them
    imports `lib/`), `pnpm lint:docs`, `pnpm test:run`, `pnpm test:e2e`
    and `pnpm test:e2e:packaged` pass. On a many-core
    machine the whole Storybook project aborts
    ([parked](../../../../parked.md#the-storybook-project-aborts-on-many-core-machines)):
    there, run `--project unit` whole and the stories in about six
    chunks, with CI as the whole-project run.

## Tests

- **Unit (vitest, `--project unit`).** The slice's weight: the tiers and
  the byte ceiling, the anchors and reasons through the orchestrator,
  the summaries in each definition's tests, main's emitter, handler and
  counter with fakes and its five warnings where they are raised (the
  unit project includes `electron/**`), the ingest and the bridge, the
  parser and the typed error, the Hugging Face helper. Stub phases run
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

None open. Each question this doc carried was decided at planning or
settled during the run; the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

### Developer decisions

- **A call that fails on its expired bound is named `TimeoutError`.**
  The capture reads the cause recorded on the caller's own signal
  (`abortCauseOf`), never the thrown value: desktop throws the bare
  abort string before the headers and `AbortError` in the body, and
  Android an `Error`. `linkedAbort` copies its outer signal's cause. On
  Android a bound that expires while a body is read leaves the row
  completed, so no name applies. `timeout-name.test.ts` pins that every
  wire type hands the capture the caller's signal object: an SDK path
  that merged signals would lose the name.
- **A call whose `Request` can't be built is a failed row**, with its
  method and redacted URL and no headers or body. On an AI SDK call a
  refused header value throws inside the SDK first and leaves no row, so
  only the catalog fetch and `Test` record that case.
- **`ingestMainLog` lives in its own module**,
  `lib/diagnostics/core/ingest-main-log.ts`: its scrub imports
  `sinks/http-redaction.ts`, which imports the logger, so inside
  `logger.ts` it would close a require cycle.
- **`embedder.hf_request_failed` covers every "unreachable" the dialog
  shows**: a failed fetch or read, a status the caller doesn't treat as
  an answer, and a response that can't be read. That includes a model
  card whose metadata isn't an object, which now reads as unreachable; an
  array or a string used to give a card with no license.
- **One PR.** The review cap decides a stack, not the task count.

### SQLite's failure text (first task)

- **Desktop** (Electron 41.2.2, SQLite 3.51.2):

  ```text
  Error invoking remote method 'db:transaction': Error: <SQLite's text>
  ```

- **Android** (expo-sqlite 55.0.16, SQLite 3.50.3, the slot AVD's debug
  dev client), with one control character after `Error code`:

  ```text
  Call to function 'NativeStatement.finalizeSync' has been rejected.
  → Caused by: Error code <U+0013>: <SQLite's text>
  ```

  It names `finalizeSync` because `runSync` finalizes in a `finally`,
  and that second throw replaces the first.

- All six kinds were captured on both, the expression index on a scratch
  table, so no fixture is synthetic. The parser keys on SQLite's text and
  on nothing in the wrapper, which a dependency upgrade can change. The
  strings are in
  `lib/actions/delta/__tests__/sqlite-failure-messages.ts`.

### What differs from the brief

- **The row rule counts rows, not writes.** A group that writes one row
  twice, on different columns, still names it.
- **Main's emitter also counts a crashed page as undelivered**
  (`isCrashed()`): Electron's `send` to one returns normally.
- **Two gaps lose main's records** in a shipped build, both before main
  can know (a third is dev-only, and quitting drops the buffer: canon's
  [Main-process emitter](../../../../observability.md#main-process-emitter-and-pre-attach-buffer)
  has both). Between a
  reload being asked for and its committed `did-navigate`, a record goes
  to the old page. Between a renderer crash and `render-process-gone`, it
  is lost: 84 ms with core dumps off, 33 s while the system wrote
  one. Records raised after either event arrive exactly once.
  Closing the gaps needs an acknowledgement channel.
- **`boundedSignal` keeps its first abort's cause too.** A stop landing
  just after an expiry no longer renames the timeout, so a local embed in
  that state logs an error, not a cancel.
- **A re-run whose chapter row is gone records no summary**: canon records
  from the row.
- **The shapes carry their contracts.** `HttpCall`, a capture's end, a
  phase event and the close's summary are unions, so a row can't hold a
  field its state doesn't have, and a write error's constraint decides
  whether it has a table and a row. `completeCall` does nothing on a call
  that already ended.
- **The Hugging Face helper maps each answer to its value**, so its
  `read` sees OK responses only, and a timeout logs as one
  (`timed out after 15000 ms`); the dialog's own detail line still shows
  what `fetch` threw.

### The packaged check (criterion 22)

2026-12-23, `release/linux-unpacked/aventuras` with
`--aventuras-raise-main-rejection`, `--remote-debugging-port` and a
temporary `--user-data-dir`, on its own Xvfb. Stderr printed
`app.unhandled_rejection` with `Raised by
--aventuras-raise-main-rejection` and `id: 'main:0'`. Over CDP the
renderer's console replayed one record of that kind, with the same id and
`process: 'main'`. `pnpm build:desktop:linux`'s deb target failed there
on a missing `libcrypt.so.1`; the unpacked build doesn't need it.

### For later slices

- **7b.6:** a detail-backed `outcomeReason` can span several lines, and
  `'user-cancel'` also names preemption, a head-reversal interrupt and a
  cancel at a chain's swap. The head read runs before the run settles
  user writes, so an anchor can name an entry a user write just removed.
  Two caveat questions are answered in
  [its notes](./06-per-turn-inspector.md#questions-other-slices-asked).
- **7c.6** moves the pass's `recordSummary` after its prompt fit;
  `periodic-classifier.test.ts` pins that a failed pass keeps its summary.
