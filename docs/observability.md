# Observability

Diagnostics layer for inspecting what the AI pipeline did. Defines
the capture-and-storage substrate, the structured logger contract,
the two structural sinks (`httpCallSink`, `turnCaptureSink`), the
gating model, and the privacy / performance / cross-platform stance.

Companion surface doc is
[`ui/screens/diagnostics/diagnostics.md`](./ui/screens/diagnostics/diagnostics.md)
— the Diagnostics Hub that consumes these contracts. The memory
probe ([`memory/probe.md`](./memory/probe.md)) is the one
persistent surface in this family and pre-dates this doc; its
contract is referenced rather than restated here.

## Scope

**In:** observability contracts for inspecting AI-pipeline behavior
(prompts, retrieval state, classifier outputs, mutations, errors,
anomalies, performance), plus the structural surfaces that consume
those contracts.

**Out:** end-user analytics, external crash
reporting (none, by data strategy — see
[`tech-stack.md`](./tech-stack.md)), business-state surfaces (Plot,
World — domain surfaces that incidentally show classifier output),
parameter tuning beyond the memory probe (its capture+simulator
pattern doesn't generalize), production-support export bundles
(parked-until-signal), file-based persistent logging
(parked-until-signal).

## Audience

Dev / power-user, gated by an explicit toggle. Capture content is
technical (raw prompts, raw classifier JSON, raw event traces) —
no UX softening for non-developers. Off by default in production
builds.

## Substrate

Three storage modes coexist:

- **Persisted, story-anchored** — `probe_captures` table.
  Unchanged from the existing
  [memory probe design](./memory/probe.md). Genuine persistence is
  justified by the simulator workflow (capture today, return
  tomorrow with edited params).
- **In-memory, story-anchored** — per-run diagnostic data keyed
  by `actionId`, grouped into turns by `anchorEntryId` (see
  [`turnCaptureSink`](#turncapturesink)). Phase-event trace and run
  summary; calls and log entries join on the same `actionId`. Cap 100,
  the oldest finalized capture evicted first.
- **In-memory, app-anchored** — HTTP call log (500-row cap, with
  oldest request/response bodies evicted past the retained-body byte
  ceiling — 50 MiB desktop/web, 20 MiB native) and structured log
  entries (~500 cap). No story dimension; ring buffers ordered by
  arrival, so the `emittedAt` of a main-process entry, or of one
  `holdGatedLogs()` releases, can be older than the one before it.

All three in-memory slices live in **one renderer-side Zustand
`diagnosticsStore`** with three slices: `turnCaptures`,
`httpCalls`, `logEntries`. Renderer-side because all provider HTTP
and classifier work happens renderer-side in both Electron and React
Native; Electron main's own requests, the embedder's file downloads,
aren't call-log traffic ([`httpCallSink`](#httpcallsink)).
Cross-platform with no IPC dance.

**Persistence is the exception, not the default.** The heuristic:
persistence is justified when the use case is "return to it
later" (across sessions, across days). It's not justified for
"see it now or recently" which an in-memory ring buffer covers.
Memory probe is the only case where return-to-it-later semantics
are load-bearing.

### Why not event-bus-driven

The existing event bus (per
[`generation-pipeline.md → Routing model`](./generation-pipeline.md#routing-model))
emits production events for state-flow consumers. This design
deliberately does NOT route diagnostics through it. Subsystems
already know they're doing something diagnostic-worthy; a direct
`httpCallSink.beginCall(...)` or `logger.warn(...)` call is no
heavier than emitting a bus event and clearer about intent. The
event bus stays focused on production state-flow; diagnostics is
a parallel concern with no coupling.

### Ingress

Subsystems emit directly into sinks. The sinks are small
singletons living in the renderer's `diagnosticsStore` module:

- `logger` — for free-form structured emissions.
- `httpCallSink` — for HTTP request/response capture.
- `turnCaptureSink` — for a run's phase events, summary and outcome.

Each sink no-ops at function entry when the master gate is off.
No middleware. No bus subscription.

A subscriber's fault never reaches the code that writes. Zustand runs
a store's subscribers inside the write, React's included, so
`guardSubscribers` (`lib/diagnostics/core/guard-subscribers.ts`)
catches what each one throws, for `diagnosticsStore`, the hub's
view-state store, the undo/redo store and every branch working-set store
(`createWorkingSetStore`) alike: the write stands, the subscribers
after it still hear of it, and the one that threw misses that update.
The fault goes to `console.error`, not `logger`, which writes to a
guarded store. It's reported once a burst, per store: a fault within a
second of that store's last one isn't reported. The guard also swallows
React's "Maximum update depth exceeded", its stop for a loop, so a layout
effect that writes a guarded store it reads never ends. Nothing shipped
does: every write to a branch store follows an await.

### Lifecycle

- **Master toggle on** — sinks active. Ring buffers fill as
  subsystems emit. UI subscribes and renders live.
- **Master toggle off** — in a production build, all sinks no-op but
  for the `ALWAYS_RECORDED` kinds
  ([Console mirroring](#console-mirroring)); a dev build captures
  whatever the stored toggle says
  ([Store ownership and gate wiring](#store-ownership-and-gate-wiring)).
  The three in-memory ring buffers **clear immediately**. "Off means
  off." Persisted `probe_captures` are NOT wiped (memory probe's
  existing rule — explicit "Clear all captures" is the only path).
- **App quit** — in-memory buffers vaporize. Probe_captures
  persist (existing behavior).

## Logger contract

Three levels — `error | warn | debug`. No `info`. Structural
events (phase boundaries, action commits) flow through the
turn-capture sink, not the logger. The logger is reserved for
**semantic** emissions where a subsystem deliberately reached for
"this is noteworthy."

- **`error`** — failure that did not recover (pipeline aborted by a
  failure, provider error after retries exhausted). A user cancel's
  `pipeline.run_aborted` logs at `debug`: a cancel is no failure.
- **`warn`** — degraded path taken or anomaly handled (classifier
  clamped, retry succeeded, soft-fail, schema repair).
- **`debug`** — verbose detail, off by default even when master is
  on. Gated by a secondary `debug_level_enabled` toggle.

### Record shape

```ts
type LogEntry = {
  id: string // uuid
  emittedAt: number // ms epoch
  level: 'debug' | 'warn' | 'error'
  kind: LogKind // template-literal-typed
  fields: Record<string, unknown>
  actionId?: string // present when the emission is run-scoped (the run's actionId)
}
```

### Kind namespace

`<subsystem>.<event_name>`, snake_case. The subsystem half is a
**closed union** derived from one tuple in one source-of-truth file,
`lib/diagnostics/kinds.ts`:

```ts
export const LOG_SUBSYSTEMS = [
  'pipeline',
  'action_layer',
  'classifier',
  'retrieval',
  'provider',
  'embedder',
  'memory',
  'bootstrap',
  'calendar',
  'app',
  'reader',
  'history',
] as const

export type LogSubsystem = (typeof LOG_SUBSYSTEMS)[number]

export type LogKind = `${LogSubsystem}.${string}`
```

The template-literal type rejects any `kind` whose prefix isn't a
known subsystem at compile time. A runtime regex check
(`/^[a-z][a-z0-9_]*$/` against the event-name half) catches
snake_case drift in dev builds with a `console.warn`. Adding a
new subsystem extends the tuple. The Logs tab's Subsystem filter
iterates `LOG_SUBSYSTEMS` itself, in its order, so additions
propagate to the UI without manual wiring.

Typed `fields` per kind (full per-kind schema enforcement) is
heavier than v1 needs. Fields stays `Record<string, unknown>`.

### Subsystem emission inventory

Illustrative, not exhaustive. The contract is the **shape**
(level, kind, fields, optional actionId), the namespacing
convention, and the expectation that subsystems route through
`logger` from their first commit:

- `pipeline.*` — `phase_failed`, `run_aborted` (error, or debug for a
  cancel; when the failure it reports is a write the database refused,
  it carries that failure's write fields: `constraintViolated`,
  `tableName` when SQLite names one, and `targetId` when one row is
  named), `phase_exception` (error, the orchestrator: a phase threw, or
  a delta it emitted was refused or failed, with `runId`, `errorKind`
  and `errorDetail`, plus the same write fields for a refused write,
  per [Fatal error categories](./generation-pipeline.md#fatal-error-categories)),
  `anchor_read_failed` (debug, the orchestrator: a `head-entry` run's
  head read threw, with `runId`, `kind` and `error`, under the run's
  `actionId`; the capture keeps no anchor and the run goes on),
  `recovered`,
  `phase_exception_hook_failed` (error: a pipeline's failure hook threw
  after its rollback committed; for the periodic classifier both record
  attempts failed, and the branch stays `running` until boot recovery),
  `submit_failed` (error, `components/reader/send-run.ts`: a Send
  threw rather than returning an outcome; its failure entry follows),
  `submit_failure_entry_failed` (error: that entry's write threw
  too, and the Send's text went back to the composer),
  `submit_lead_refused` (warn, `app/reader-composer/[branchId].tsx`: the
  turn refused a Send as `lead-missing` after the reader's own gate
  passed, so the reader's store and the database disagree on the
  branch's lead; with `branchId`) and `lead_double`
  (error, `lib/world/lead.ts`: a store read for the lead found two
  flagged characters on the branch, with `site`, `branchId` and the
  `ids`; the caller reads the branch as having no lead. Only the
  pipelines' reads log it; a render path's and the headroom estimate's
  read the same silently)
- `action_layer.*` — `reversal_refused` (error: an undo, redo, rollback, prose edit or
  regenerate refused as an integrity error, logged with its refusal
  kind), `row_held_twice` (error: two deletes in the log hold one row,
  which a sound log never produces),
  `app_settings_reread_failed` (error,
  `lib/stores/app-settings/app-settings.ts`: a settings write's store
  re-read failed, with `error`; the store keeps what it showed, but for
  [an off-write's flag](#wipe-semantics). With no
  row the write matched nothing, so it throws as not saved; otherwise
  the write landed and the store is stale. Boot's load logs
  `bootstrap.app_settings_hydrate_failed` instead, and reads a missing
  row as the defaults),
  `story_settings_reread_failed` (error,
  `lib/actions/stories/update-story-settings.ts`: a Story Settings save
  landed, the stories' re-read failed (`bootstrap.stories_hydrate_failed`)
  and so did the read of its own row, with `storyId` and `error`; the
  save reads as a stale store, not as failed),
  `story_settings_branch_line_failed` (error,
  `components/story-settings/use-branch-line.ts`: the read behind the
  branch rows of Story Settings' Advanced tab failed, with `storyId`,
  `branchId` and `error`; both rows say so, and the tab reads again the
  next time it shows, or a run settles while it does. A read that a
  settle, a change of branch or the screen's closing left behind logs
  nothing),
  `pending_close_check_failed` (warn: a prose reversal could not read
  whether a manual close pick's end entry survived, so the pick is kept
  for the boundary to refuse),
  `close_rerun_on_started_threw` (warn: a re-run start's host callback
  threw as the chain reserved; the re-run runs on),
  `summary_regen_check_failed` (warn,
  `lib/actions/chapters/regenerate-summary.ts`: a chapter summary's
  regeneration committed and the read of whether it wrote anything threw,
  under the run's `actionId`, with `branchId` and `error`; the user is
  told the summary was regenerated),
  `close_rerun_fork_point_missing` (error: a re-run preview with turns
  since found no entry before the first of them, which a closed chapter
  always has, with `branchId` and `targetEntryId`; the preview refuses
  `integrity`),
  `rerun_journal_written` (debug,
  `lib/actions/delta/rerun-journal.ts`: a close's re-run's `reversal`
  phase committed its journal, with `branchId`, `chapterId`, the `floor`
  and the counts of journaled `rows`, `deltas` and `journals`, under the
  run's `actionId`), `rerun_journal_dropped` (debug,
  `lib/actions/delta/reverse-replay.ts`: a reversal committed with the
  planner dropping re-run journals it would leave inexact
  ([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)),
  with `branchId` and `journals`, the dropped journals' action ids, under
  the reversal's `actionId`; logged only after the commit, so a later
  `rerun_close_undone` with `journal: 'missing'` that names a logged
  re-run reads as a designed drop, not a lost journal) and
  `rerun_close_undone` (warn, the same file: a
  re-run's reversal committed with its chapter's close undone, since the
  journal couldn't be written back, with `chapterId`, `chapterNumber`
  and `journal`, `not-whole` or `missing`, under the re-run's
  `actionId`; the user sees the toast, or after a crash the recovery
  modal's re-run line. With `chapterNumber` null and `journal`
  `missing`, no journal and no chapter row were left, so the group
  reversed alone, no close was undone, and the user sees no close-undone
  line),
  `log_rewritten_listener_failed` (error,
  `lib/actions/delta/post-commit-hook.ts`: a listener of the post-commit
  hook threw after a reversal, a redo or a journal write-back committed,
  with `branchId` and `error`; the other listeners, the store sync and
  the caller's result go on),
  `story_settings_repaired` (the corrupt-blob repair, logged once its
  overwrite commits: carries the failing key paths, since the blob it
  describes is gone by then; a refused or failed repair logs none),
  `thread_save_rejected` / `happening_save_rejected` / `entity_save_rejected` /
  `lore_save_rejected` / `chapter_save_rejected`
  (warn: the in-flight refusal, which the disabled UI should make
  unreachable, a location Save whose tail moved while it waited, or a
  rejected write, such as a Timeline Save on a chapter since removed),
  `thread_save_failed` / `happening_save_failed` / `entity_save_failed` /
  `lore_save_failed` / `chapter_save_failed` (error: a Save whose
  actions threw while building or writing, logged with its action kinds
  once built, then rethrown; a location Save's story read and place
  rules log the same way, without action kinds), `parent_chain_cap_hit`
  (error: a `parent_location_id` walk hit the depth cap, meaning a loop
  already exists in the stored chain), `lead_rejected` (warn,
  `lib/actions/stories/set-lead.ts`: a set or an unset of a branch's
  lead refused, with `branchId`, `entityId` (null for an unset) and
  its `code`, plus the delta group's `reason` when the group itself
  refused), `branch_lead_double` (error, `lib/db/entities/branch-lead.ts`:
  the table read a turn or a regenerate takes its lead from found two
  flagged characters, with `branchId` and the `ids`; the turn reads
  the branch as having no lead. A set or an unset logs it too when the
  flagged rows it reads to turn off number more than one, and a
  chapter close's reads do at each task's start and each `read_turns`
  call, which then read the branch as having no lead: the task names
  none, and its marks count from none. A Story Settings save that makes
  the story need a lead logs it too, and is then refused),
  `entity_delete_rejected` /
  `lore_delete_rejected` / `thread_delete_rejected` /
  `happening_delete_rejected` (warn: a confirmed delete refused —
  in-flight, not-found, or (entity only) a tail race; the
  tail race (`tail moved`) is logged from
  `lib/actions/row-delete/delete-entity.ts`, every other refusal from
  `delete-row.ts`, an entity's store-miss not-found (`delete-entity.ts`,
  `target == null`) included) /
  `entity_delete_failed` / `lore_delete_failed` / `thread_delete_failed` /
  `happening_delete_failed` (error: the delete's delta group threw) —
  `lib/actions/row-delete/delete-row.ts`; `collision_resolve_rejected`
  (warn: a collision resolution refused, logged with its `code` and
  reason, and a `rawCode` when the runner's code was mapped to one of
  the action's) / `collision_resolve_failed` (error: the resolve
  threw, whether in its tail read, its locks, its build or its delta
  group, then rethrown) — `lib/actions/world/resolve-collision.ts`
- `classifier.*` — `delta_clamped`, `piggyback_parse_failed`,
  `unresolved_refs`,
  `failure_record_retried` (warn: the first attempt to record a failed
  pass threw, and the hook tried once more), `description_embed_failed`
  (warn: the description embed call threw or hit its 30 s
  `RECONCILE_EMBED_TIMEOUT_MS` bound, so every namesake went unscored)
- `retrieval.*` — `embed_failed`, `stale_after_sync`, `timing`, `scores`,
  `capture_skipped` (debug, with its `reason`: the branch has no entry a
  probe capture could name), `status_refresh_failed` (warn: the
  pass's re-read of the stale-row count that the status pill shows
  failed, with its `detail`; the turn goes on),
  `status_sink_failed` (warn, `lib/retrieval/run.ts`: the same report,
  where what the pass hands its cleaned rows to threw past its own catch),
  `type_seated_nothing` (warn: a type ranked candidates and its budget
  seated none, with `type`, `poolSize` and `typeBudget`),
  `candidate_too_large` (warn, once a row: it is larger than its type's
  whole budget, with `type`, `id`, `name`, `tokens` and `typeBudget`),
  `bump_dispatch` (debug: the `count` of awareness counters a turn
  raised and the `ms` that took, outside `timing`),
  `duplicate_entry_positions` (warn, `lib/retrieval/buffer.ts`: entries of
  one branch share a position, with `branchId` and the `positions`),
  `unexpected_failed` (warn: a fault outside the embedder family in the
  retrieval phase, from the resolve, a pre-read or the pass, with its
  `stage` and the redacted `detail` the probe capture stores; logged
  whatever the story's probe switch says, and never once the phase has
  read a cancel)
- `provider.*` — `url_redaction_failed`
  (the URL pass failed to parse a span and split its userinfo and
  query off by hand — a short key that split misses reaches the log, so
  it must not fail silently),
  `narrative_stream_failed` (error: a stream error that fails the turn,
  with its detail and, for a rejection, the status and redacted URL),
  `http_call_buffer_full`, `wizard_assist_failed` and
  `wizard_assist_threw` (a wizard call that failed, or threw before it
  went out), `wizard_opening_unresolved_refs`,
  `catalog_refresh_failed` (warn,
  `lib/actions/settings/catalog-refresh.ts`: a model-list refresh's
  fetch failed, with `providerId`, `type`, the failure's `kind` and its
  `status`, never a URL; the launch refresh also logs it when a refresh
  threw, a failed write among them, with `providerId`, `type` and the
  error's message, secrets redacted, as `error`), `catalog_refreshed`
  (debug, the same file: a refresh stored its list, with `providerId`,
  `type` and the `count`), `reply_cut_off` (warn:
  a reply stopped short, at a length limit, by a filter or with no
  finish signal; logged with the
  cause, the numbers and an `outcome`, `refused` or `accepted` for a
  structured call, `retried` or `stopped` for a close's tool step (a
  `stopped` cut by the window on a carried conversation is followed by
  `close_conversation_reset`, and the task goes on),
  and `failed`, `marked` or `in-block` for the narrative; a refused
  structured call also carries `parseError`,
  the strict parse's error message, which tells a truncated reply
  from a complete one of the wrong shape, except an Anthropic
  `force-on` reply refused without the strict parse, which carries
  `refusal` (`json-tool` for a cut reply through the JSON tool,
  `request-body-missing` for one whose sent body can't be read) in
  its place), `context_window` (warn: a
  call refused by the pre-send check or rejected by the provider as
  over its model's window, logged once per call with `detectedBy`,
  `estimate`, `window`, `windowSource`, `providerId`, `modelId`,
  `target` and, for a provider rejection, its `detail`),
  `prompt_estimate` (debug: every attempt's token estimate, so a
  retried call logs it again, with `providerId`, `modelId`, `estimate`,
  `window`, `windowSource`
  and `ms`, the count's cost), `prompt_count_uncached` (debug: a text
  over the pre-send count cache's character budget, so its count isn't
  kept, with `chars` and `budget`), `prompt_sections` (debug: a turn's
  call counting its prompt by section before the request, with
  `providerId`, `modelId` and `ms`, the count's cost, plus `renderMs`,
  the blank render Story so far is priced against, on the narrative
  call), `prompt_section_unknown` (warn: a template's section tag names
  an id outside the vocabulary, counted as Other; logged once per id per
  session with `id`), `input_ratio` (debug: the provider's
  reported input tokens over the estimate, on every attempt that reported
  a positive count, with `providerId`, `modelId`, `estimate`,
  `reported` and `ratio`, plus `cacheRead` and `cacheWrite` when the
  provider reported them), `prompt_truncation_suspected` (warn: that
  ratio under `0.5`, logged every time with the same fields; the toast
  it raises shows once per provider and model per app session),
  `truncation_notice_failed` (warn: the truncation toast's sink threw;
  logged with `providerId`, `modelId` and `error`, and the call that
  reported is unaffected)
- `embedder.*` — `drain_failed`, `download_failed`,
  `local_runtime_failed`, `input_truncated` (warn,
  `lib/embedder/service.ts`: the model cut rows longer than its input,
  with `modelId`, `count` and `rows`; a row embed a run makes puts the
  run's `actionId` on the entry, so it shows among that run's Logs, and
  a drain's or a swap's carries none. `lib/embedder-swap/app-deps.ts`
  logs it too for texts with no row, a retrieval pass's queries and the
  descriptions a new entity is matched on, with `intent`, `query` or
  `document`, and `texts`, the cut ones' places in the call, instead of
  `rows`), `swap_start_failed`,
  `hf_request_failed` (warn, `lib/embedder/download/hf-request.ts`,
  and `hf-model.ts` for a listing it can't read: a Hugging Face
  metadata request failed, which is the fetch or the read failing or
  timing out, a status its caller doesn't treat as an answer, or a
  response that arrived but can't be read — a model card's metadata that
  isn't an object included; with `url` and `status`, or `url` and
  `error`, the message, a timeout's reading `timed out after 15000 ms`),
  and four warns the native runtime and Electron main both log (main
  through `mainLog`, per
  [Main-process emit](#main-process-emit-electron), with `dir`, or
  `file` for a leftover download file, and `error`):
  `session_release_failed` (a loaded model's release threw),
  `installed_entry_skipped` (the installed-models scan couldn't read a
  folder), `file_cleanup_failed` (a leftover download file couldn't be
  deleted) and `import_cleanup_failed` (a failed import's folder
  couldn't be)
- `memory.*` — periodic-classifier and chapter-close phase
  emissions, among them the close's kinds
  `close_tool_group_rejected` (a tool's whole group refused, with the
  tool, its action kinds, the reason and the code),
  `close_tool_action_noop` (one action's noop, with its reason and
  mark), `close_tool_call_invalid` (a malformed call or an unknown
  tool, which the SDK answered itself, with the task, part, tool and
  what was wrong, a missed schema by field path),
  `close_tool_outside_task` (debug: under `shared`
  tools or `single` conversation, a call to a tool offered in the
  per-part list that is outside the active task's tools, with `task`,
  `part` and `tool`), `close_conversation_reset` (debug: under `single`
  conversation, a carried part conversation dropped so a task starts
  fresh, with `task`, `part`, `trigger` — `'task-start'`, `'mid-task'`,
  `'prior-stop'`, `'empty-finish'` or `'system-diverged'` — plus `step`
  on `'mid-task'` and `stopReason` on `'prior-stop'`),
  `close_task_failed` (a task whose step failed
  the close, with the task, part and error kind),
  `close_report_value` (every value a close's report records, a refused
  or skipped call's included, with the tool, the delta path and its
  `length` in characters before `CLOSE_REPORT_VALUE_BOUND` cuts it),
  `close_stackables` (stackable normalization's run, when any record
  would fold: the `rows` its group carried, the records it left as
  written after the end entry and as unsafe to write (a key past the
  bound, or a `__proto__` key), and the group's status, `none` when no
  group went out), `close_range_embed`
  (the happenings embed over the range: the happenings in it, those
  sent to the embedder and those revalidated, those left without a
  vector, and the clusters found), `close_retrieval_reset` (the `retrieval_count`
  reset's group: its rows, its status and the round trip in `ms`),
  `close_boundary_picked` (debug: Phase 1's model pick, with the
  `endEntryId`, its `turn` handle, the model's one-sentence `rationale`,
  which nothing stores, and the count of `candidates` it was offered),
  `close_boundary_fallback` (warn: a boundary reply that was unusable, a
  parse failure after the retry or a cut-off, with its `tier`, the
  `endEntryId` of the latest candidate the chapter ends on instead, and
  the failure's `detail`, which tells a content-filter stop or a reply
  naming no candidate from a malformed one),
  `close_reason_unkeyed` (warn: a ledger reason that isn't a
  `CLOSE_REASON_KEYS` member, recorded as `other`, with the raw
  `reason`, its call's `task` and `tool`, under the close's `actionId`),
  `close_report_unknown_reason` (warn, once per parsed report: its
  stored reasons that aren't keys, read as `other`, with the distinct
  raw `reasons`, `null` for a refused call stored without one, under the
  report's `actionId`) and `close_review_unknown_table` (warn, once per
  review build: landed writes on a table no review area holds, which
  Changes leaves out, with the distinct `tables`, under the close's
  `actionId`), and the probe's `probe_capture_write_failed` (warn,
  `lib/probe/writer.ts`: a capture couldn't be built, encoded or stored,
  and its turn went on; with `branchId`, the capture's `id`, `error`
  and, when the thrown error has one, its `cause`'s message, under the
  run's `actionId`), `probe_capture_listener_failed` (error,
  `lib/probe/changes.ts`: a listener of the capture signal threw, with
  `error`; the other listeners still run),
  `probe_deep_listener_failed` (error, `lib/probe/mode.ts`: a listener of
  the deep request threw, with `error`; the other listeners still run,
  and so does the turn that spent the request) and
  `probe_capture_tokenizer_drift` (debug, `lib/probe/read.ts`: a capture
  being unpacked was priced by another tokenizer, so its token counts
  aren't this app's, with `id`, `captured` and `current`)
- `bootstrap.*` — boot-time hydration failures (e.g.
  `app_settings_hydrate_failed`), and `story_tags_unreadable` (warn: a
  story's tags blob isn't JSON and reads as none, with `storyId`), and
  `ui_language_read_failed` (warn, Electron main,
  `electron/db/service.ts`: the stored UI language couldn't be read
  before the window opened, with `error`; main's own menus and boot
  dialog take the OS languages, and the renderer reads the setting for
  itself).
  `app_settings_insert_failed` (the settings row couldn't be created),
  `app_settings_hydrate_failed` and `settings_reset_failed` (the
  recovery screen's reset threw) are always recorded regardless of the
  master gate — see [Console mirroring](#console-mirroring)
- `calendar.*` — `format_miss` (a `displayFormat` that fails or
  renders empty, which silently drops every world-time footer in the
  window), `pad_width_invalid`
- `history.*` — the diff cache (`lib/history/diff-cache.ts`) and the
  mistyped-value warning its two hosts share
  (`components/history/use-mistyped-warnings.ts`, for World's and Plot's
  History tabs and the Diagnostics Hub's delta log):
  `diff_walk_failed` (warn: a walk rejected, on a DB error or a target
  with no row, no head delete and no held copy, logged once for each
  delta it was asked for, with `branchId`, `deltaId` and `reason`; the
  row keeps its field-name summary, and the failure is remembered until
  its branch's next eviction), `diff_prose_mistyped` (warn, from that
  file: a walked entry holds a value that isn't its field's type,
  so the row keeps its field-name summary; logged once for each walk
  result, in the delta log only once its row is drawn, with `branchId`,
  `deltaId` and the first such `path`, so users
  investigating why a row is less detailed than the others can find the
  cause; a path with no wording logs nothing) and
  `evict_listener_failed` (error: an eviction listener threw, with
  `branchId` and `error`; the other listeners still run)
- `app.*` — cross-cutting runtime events not owned by a single
  subsystem. The global rejection handler's backstop
  (`lib/boot/rejection-handler.ts`, plus Electron main's
  `electron/observability/rejection-handler.ts` per
  [Main-process emit (Electron)](#main-process-emit-electron)) emits
  four kinds, all always recorded regardless of the master gate — see
  [Console mirroring](#console-mirroring): `unhandled_rejection`,
  `rejection_handled_late`, `rejection_tracker_unavailable`,
  `uncaught_error`. Main-process rejections reuse `unhandled_rejection`
  and `rejection_handled_late` with `'main:<n>'` ids and
  `fields.process = 'main'`. `main_log_invalid_kind` (gated: defensive
  IPC ingest fallback when a main-process record carries a missing dot
  or unknown subsystem prefix, carrying `rawKind` and `process: 'main'`).
  `clipboard_copy_failed` (a copy whose write threw) and
  `clipboard_unavailable` (warn, a copy on web with no Clipboard API),
  both from `lib/clipboard`; the user sees the copy-failed toast after
  either. `shared_files_clear_failed` (warn,
  `lib/avts/save-file.native.ts`: the last file shared from a phone
  couldn't be removed from the app's cache, with `error`).
  `providers_landing_dropped` (warn,
  `components/app-settings/providers-panel.tsx`: a Providers landing
  stopped short, its section, row or `+ Add custom model id` not
  mounted in time or its row gone after a refresh, with `cause`
  (`section`, `row` or `anchor`), `providerId` and, for `edit=window`,
  `modelId`; a landing a newer one replaced, or one the tab's hiding
  ended, logs nothing). Story Settings' headroom line
  (`lib/pipeline/definitions/narrative-baseline.ts`) logs
  `prompt_baseline_failed` (warn: a read, the render or the count of its
  dry-run prompt threw, with `branchId` and `detail`; the line shows its
  error note, as it does with no record for a story with no current
  branch or no readable definition), `row_costs_read_failed` (warn: the read of what each type's rows
  cost threw, or counting one did, from
  `components/story-settings/use-memory-headroom.ts`, with `branchId` and
  `detail`; no row warning shows) and
  `prompt_baseline_estimated` (debug: an estimate finished, one the line
  then drops as stale included, with `branchId`, `baselineTokens` and
  `ms`, its reads, render and count).
  `hub_selection_read_failed` (warn,
  `lib/stores/ui/diagnostics-hub-selection.ts`: a read of the hub's
  selection threw, with `step` (`param`, `pick`, `refresh` or
  `arrival`), the `storyId` or `branchId` asked for, both on a re-read
  in place, and `error`) and `hub_selection_not_found` (warn, the same
  file: a param, pick or arrival named a story or branch that isn't
  there, with `step` and the id; the earlier selection stays. One naming
  what is already selected only refreshes it, and logs nothing). `row_signals_read_failed`
  (`hooks/use-row-signals.ts`, a bounded-read failure),
  `entry_index_read_failed` (`hooks/use-entry-index.ts`, same shape),
  `chapter_progress_read_failed` (`hooks/use-chapter-progress.ts`, same
  shape; the strip keeps its last number),
  `chapter_time_ranges_read_failed` (`hooks/use-chapter-time-ranges.ts`,
  same shape; after a settle the chapter rows show no time line, and a
  failed refetch on reopening, on the Timeline's focus, or on a branch or
  tail move onto a key already read while the Timeline is focused keeps
  the lines from before),
  `story_chapter_numbers_read_failed`
  (`hooks/use-story-chapter-numbers.ts`, a failed read; the cards keep
  their last label, or none before the first read),
  `classifier_panel_read_failed` (warn,
  `components/story-settings/use-branch-read.ts`: the read behind Story
  Settings · Memory's classifier status failed, with `branchId` and
  `error`; the status block says the status couldn't be read until a
  settle, a return to the tab, or a saved change to a setting the read
  turns on (the cadence, auto-close, the chapter threshold) reads it
  again),
  `piggyback_record_read_failed` (warn, the same file: the read of the
  branch's newest replies behind the tab's piggyback record failed, with
  the same two fields; the record says so, as the status does),
  `branch_lead_read_failed` (warn, `hooks/use-branch-lead.ts`: the read
  of a branch's characters, its lead among them, failed, with `branchId`
  and `error`; the lead reads as unknown until a read lands, except that
  a retry can show the last one read while it is out),
  `leadless_branches_read_failed` (warn,
  `components/story-settings/use-leadless-branch-count.ts`: the count of
  a story's other branches without a lead failed, with `storyId` and
  `error`; the save's confirm then says nothing of them),
  `lead_write_failed` (error, `components/entity/use-lead-write.ts`:
  setting or clearing a branch's lead threw rather than returning a
  refusal, or was pressed with no branch to write, with `branchId`,
  `entityId` (null when clearing) and `error`; the user sees the failed
  toast),
  `run_classifier_now_refused` (warn,
  `components/story-settings/use-run-classifier-now.ts`: a pass started
  by hand from Story Settings was refused at its start, with `branchId`
  and the `blockedBy` code the toast turns into a remedy) and
  `run_classifier_now_threw` (error, the same file: that start threw
  rather than returning an outcome, with `branchId` and `error`; the
  user sees the start-failed toast),
  `close_review_read_failed` (error,
  `components/chapters/chapter-overlays-host.tsx`: the review window's
  read failed, with `branchId`, `chapterId` and `error`; the window
  shows `failed`), `close_modal_read_failed` (error for `series`, warn
  for `times`, `components/chapters/close-chapter-modal.tsx`: the close
  modal's read of the open region's rows or world times failed, with
  `branchId`, `read` (`series` or `times`) and `error`; with no rows the
  modal offers no reply to end on until it reopens, and with no times
  its rows show none),
  `manual_close_failed` (error,
  `components/chapters/run-manual-close.ts`: starting a close the
  modal confirmed threw rather than returning a result, with
  `branchId`, `endEntryId` and `error`, plus `preflight` (its `kind`,
  `failure`, `target` and `phaseName`) when the throw was the write of
  a failed pre-flight's entry; the user sees a generic warning
  toast, unless a run had reserved before the throw, whose own failure
  toast speaks while its close stays owed), `manual_close_refused` (warn, the same file: the confirmed
  start was refused, with `branchId`, `endEntryId` and the `blockedBy`
  code the toast turns into a remedy), `manual_close_preflight_failed`
  (warn, the same file: the close's pre-flight refused the pick before
  anything started, with `branchId`, `endEntryId` and the error's
  `failure`, `target` and `phaseName`; the user sees the close-failure
  entry and a toast pointing at it), `close_result_read_failed` (warn,
  `hooks/use-memory-run-outcomes.ts`: the commit banner's report read
  failed, with `branchId`, `actionId` and `error`; the banner holds the
  latest chapter with no count),
  `close_rerun_start_refused` (warn,
  `components/chapters/run-close-rerun.ts`: a confirmed re-run, or the
  fork's check on the parent before `Re-run on new branch` forks, was
  refused for a reason other than the counts changing, the chapter no
  longer being the latest, a close owed, or a run in flight, with
  `branchId`, `chapterId` and the refusal `code` (`preflight-failed` for
  a failed pre-flight); the confirm closes with the start-failed copy,
  with the manual close's copy for an embedder swap or a held branch,
  or with the close's own pre-flight copy),
  `close_rerun_start_threw` (error, the same file: `startCloseRerun`
  threw rather than resolving and wrote nothing, with `branchId`,
  `chapterId` and `error`, a replay failure's cause rather than its
  wrapper's message; the confirm closes with the start-failed copy),
  `close_rerun_sync_failed` (warn, the same file: the rollback shortcut
  committed but its store sync failed, with `branchId`, `chapterId` and
  `error`, the replay failure's cause; the open branch re-hydrates next,
  only while it is still the open one, and the confirm closes with the
  start-failed copy), `close_rerun_resync_failed` (error, the same file:
  that re-hydration threw, or read no story or a corrupt one, with
  `branchId`, `chapterId` and `error`; the confirm closes with the
  `resyncFailed` copy, which asks to reopen the story),
  and for `Re-run on new branch` (the same file,
  `runCloseRerunOnBranch`) `close_rerun_fork_threw` (error: a step
  threw, with `branchId`, `chapterId`, the `step` and `error`; for
  `check` or `fork`, on the parent, no branch exists and the confirm
  closes with the start-failed copy; for `show` or `start`, past the
  commit, it also carries `newBranchId` and the warning toast says to
  retry from the Timeline),
  `close_rerun_fork_refused` (warn: the fork refused as an unfinished
  run or for a reason the confirm has no copy of its own for, with
  `branchId`, `chapterId` and the refusal `code`; the confirm closes
  with the unfinished-run or the start-failed copy),
  `close_rerun_fork_not_opened` (warn: the fork committed but the new
  branch was never shown, either because the story's screens couldn't
  be replaced, so the pointer went back to the parent, or because the
  story had been left first, with `branchId`, `newBranchId`,
  `chapterId` and, for a story left, `cause` `story-left`; nothing
  started, and a warning toast says to switch to the new branch and
  retry from the Timeline), `close_rerun_fork_start_failed` (warn: the
  fork committed, but the start on the new branch refused, or the new
  reader opened with nothing loaded, with `branchId`, `newBranchId`,
  `chapterId` and the `cause`, the refusal's code or `shown-unloaded`;
  the warning toast says to retry from the Timeline),
  `close_rerun_threw` (error, the same file: the in-place re-run's press
  rejected on a throw `runCloseRerun` doesn't catch, with `branchId`,
  `chapterId` and `error`; the confirm stops pending so it can be
  closed) and `close_rerun_on_branch_threw` (error,
  `components/chapters/chapter-overlays-host.tsx`: the sequence
  rejected on a throw its steps don't catch, with `branchId`,
  `chapterId` and `error`; the reader hold has ended, and the confirm
  stops pending so it can be closed),
  `summary_regen_start_refused` (warn,
  `components/chapters/run-summary-regen.ts`: a confirmed summary
  regeneration was refused, or its pre-flight failed, before any run
  reserved, with `branchId`, `chapterId` and the `code`, the refusal's
  `blockedBy` or the resolver's `failure`; the user sees an error toast)
  and `summary_regen_start_threw` (error, the same file: the start threw
  rather than resolving, with `branchId`, `chapterId` and `error`; the
  user sees `Couldn't start the summary regeneration.`),
  `history_load_failed` / `history_load_more_failed`
  (`components/history/use-history-chunks.ts` — a chunk load or a
  load-more rejected; a failed load-more keeps the rows already
  shown and toasts), `delta_log_load_failed` /
  `delta_log_load_more_failed` (error,
  `components/diagnostics/delta-log/use-delta-log-pages.ts`: a first
  read of the delta log or a refresh, or a `Load older`, rejected, or
  the read of the names its free text is matched against, with `scope` (`branch` or `story`), `branchIds` and `error`; a failed first
  read shows the failed state with Retry, a failed refresh keeps the
  rows, and a failed `Load older` keeps them and toasts),
  `delta_log_count_failed` (error, `use-delta-log-count.ts` beside it:
  the count behind the tab's badge and empty states rejected, with
  `branchIds` and `error`; the badge keeps its last number, or shows
  none before a first count), `delta_lookups_failed` (error, `use-delta-lookups.ts`:
  one branch's names and labels couldn't be read, with `branchId` and
  `error`; its rows keep what they showed, at first the table's word
  alone and no entry, and the branch isn't read again until the next
  refresh), `delta_log_arrival_failed` (error,
  `use-delta-log-arrival.ts`: the read of an arrival's focus row, or of
  the names its free text is tested against, rejected, with `actionId`,
  `branchId`, `deltaId` and `error`; the arrival keeps its Turn tag
  alone, with no nudge, scroll or tint), `turn_boundaries_failed`
  (error, `components/diagnostics/turn-boundaries-query.ts`: the read of a
  branch's entries and their places in the log, which names the per-turn
  inspector's turns and tells the probe which captures' replies still
  stand, rejected, with `branchId` and `error`; the last good read stays.
  Before a first one every entry label is its placeholder, and no capture
  of the story is tagged `Not in the story now`. The next refresh reads
  again),
  `turn_deltas_failed` (error,
  `components/diagnostics/inspector/use-turn-deltas.ts`: the read behind
  the inspector's Deltas section rejected, with
  `branchId` and `error`; the section says so, or keeps the rows it had,
  and the next refresh reads again), `turn_edit_arrival_failed` (error,
  `use-turns-arrival.ts` there: the read of a user edit's row, or of its
  branch's entries, rejected as the edit arrived in the inspector, with
  `branchId`, `deltaId` and `error`; the arrival shows that the edit has
  no turn to show, with `Open Delta log` only when the row was read), the
  probe tab's (`components/diagnostics/probe/`):
  `probe_list_failed` (error, `use-capture-list.ts`: the read of a
  branch's captures rejected, with `branchId` and `error`; the cards on
  screen stay, or the list shows its failed state with Retry),
  `probe_summary_damaged` (error, the same file: a listed capture's
  stored summary can't be read, with `branchId`, `captureId` and
  `reason`: `not-text`, `bad-json`, `not-an-object`, `no-version` or the
  names of the refused fields, never what they held; once per capture a
  session. Its card says the capture is damaged, with its `Delete`),
  `probe_totals_failed` (error, `use-capture-totals.ts`: the read of a
  story's capture counts and size rejected, with `storyId` and `error`;
  the badge, the status line and Story Settings · Memory keep the last
  counts; before a first one the badge and the status line show none and
  Story Settings says they couldn't be counted; a branch with no cards
  shows the list's failed state; a read of either that the next refresh
  superseded logs nothing), `probe_arrival_failed` (error,
  `use-probe-arrival.ts`: the lookup behind the reader's probe action
  rejected, with `branchId`, `entryId` and `error`; the list of the
  entry's branch shows. `use-missing-capture.ts` logs the same kind when a
  later look for a capture not written yet rejects, which changes nothing
  on screen), `probe_capture_damaged` (error, `use-opened-capture.ts`:
  an opened capture's payload couldn't be unpacked, or is refused by the
  shape guard, or holds ranker values out of range, or is of another format
  version under a damaged summary, or is missing from its row, with
  `branchId`, `captureId`, `error` and, when the thrown error has one, its
  `cause`'s message, once each time it is opened; the capture shows as
  damaged, with its `Delete`),
  `probe_capture_read_failed` (error, the same file: the read of the
  opened capture itself rejected, with `branchId`, `captureId` and
  `error`; a line with Retry shows, and nothing closes),
  `probe_capture_check_failed` (error, the same file: whether the opened
  capture's row still exists couldn't be read, with the same three fields;
  it stays open),
  `probe_simulate_failed` (error, `opened-capture.tsx`: re-ranking an
  opened capture threw, on a row the shape guard doesn't prove or in the
  ranker itself, with the same three fields, once per failed result; the
  capture shows as damaged under Simulate, and `Done` leads back to it as
  it read),
  `probe_capture_delete_failed` (error, `capture-confirms.tsx`: a
  confirmed delete of one capture rejected, with `branchId`, `captureId`
  and `error`), `probe_captures_clear_failed` (error, the same file: a
  confirmed `Clear all captures` rejected, with `storyId` and `error`)
  and `probe_capture_export_failed` (error,
  `export-capture-confirm.tsx`: a confirmed export couldn't be built, or
  its save or share rejected, with `branchId`, `captureId` and `error`; a
  desktop download that fails after the hand-off never rejects, as with
  `row_export_failed`); the user sees a toast after each of the three,
  `world_story_load_failed` /
  `plot_story_load_failed` /
  `chapter_timeline_story_load_failed` (a cold mount's story open
  rejecting, `hooks/use-cold-open-story.ts`), `world_story_not_found` /
  `plot_story_not_found` / `chapter_timeline_story_not_found` (warn: the
  same cold mount on a branch with no story, which leaves for the story
  list), `row_save_failed` (`hooks/use-row-save-session.ts` — a Save
  whose validation or commit threw; the user sees only the generic
  failure), `row_save_validate_failed` (the same hook's whole-draft
  validation threw: the resolver it runs on every draft change, which
  keeps Save disabled for an untouched invalid field, or its `trigger()`
  re-validation after a store refresh of an invalid draft),
  `row_save_rejected_handler_failed` (an `onRejected` that threw),
  `row_save_leave_failed` (a queued leave that threw once released),
  `plot_saved_handler_failed` (`components/plot/use-plot-row-session.ts`
  — a `PlotRowSessionOptions.onSaved` that throws after the write
  already landed), `entity_saved_handler_failed`
  (`components/world/use-entity-row-session.ts` — its World twin,
  an `EntityRowSessionOptions.onSaved` that throws after the write
  already landed), `lore_saved_handler_failed`
  (`components/world/use-lore-row-session.ts` — the lore pane's
  twin), `chapter_saved_handler_failed`
  (`components/chapters/use-chapter-row-session.ts` — the Timeline
  card's twin), the Timeline's delete confirm
  (`components/chapters/use-chapter-delete-confirm.ts`):
  `chapter_delete_preview_threw` (the read behind `Delete…` threw; the
  confirm stays shut and the user sees `Couldn't delete the chapter.`),
  `chapter_delete_preview_refused` (warn: that read, or a re-read, was
  refused `no-close` or `not-found`, a broken log or a stale card; the
  confirm closes with the failure toast. `not-latest`, the documented
  race, toasts its own copy unlogged, and `integrity` logs as
  `action_layer.reversal_refused`),
  `chapter_delete_recount_failed` (a re-read after a run settled threw;
  the confirm keeps the preview it shows), `chapter_delete_threw`
  (`removeChapter` threw rather than refused; the confirm closes with
  the failure toast), `chapter_delete_sync_failed` (warn: the delete
  committed but the store sync after it failed; the branch re-hydrates
  next, with no failure toast) and `chapter_delete_resync_failed` (that
  re-hydration failed too; the user sees
  `The chapter was deleted, but the Timeline couldn't refresh. Reopen the story.`).
  `chapter_delete_threw` and `chapter_delete_sync_failed` log a replay
  failure's cause, not its wrapper's message. The re-run confirm
  (`components/chapters/use-close-rerun-confirm.ts`) logs:
  `close_rerun_preview_threw` (error: the read behind `Re-run close…`
  threw, with `branchId`, `chapterId` and `error`; the confirm stays shut
  and the user sees `Couldn't read what a re-run would change.`),
  `close_rerun_preview_refused` (warn: that read, or a re-read, was
  refused `no-close` or `not-found`, with `branchId`, `chapterId` and
  the `code`; the confirm closes with that toast. `not-latest` and
  `close-owed`, the documented races, toast their own copy unlogged, and
  `integrity` logs as `action_layer.reversal_refused`) and
  `close_rerun_recount_failed` (error: a re-read after a run settled
  threw; the confirm keeps the preview it shows).
  `world_set_lead_failed` (`app/world/[branchId].tsx`
  — a `⋯ → Set as lead` whose `setBranchLead` threw rather than
  refused), `world_collision_resolve_failed`
  (`components/world/use-collision-resolve.ts` — a resolve dialog's
  `resolveCollision` that threw rather than refused; the dialog shows
  the generic failure inline, or as a toast when it already closed),
  `world_collision_held_read_failed` (the same file: the read of which
  of the pair's rows the branch's entries stamp as lead threw, with
  `branchId`, the pair's `ids` and `error`; the dialog never opens
  without its held rows, so the user sees a toast instead),
  `world_delete_failed`
  (`components/world/use-world-delete.ts`
  — a confirmed `⋯ → Delete entity` / `Delete` whose `deleteEntityRow` /
  `deleteRow` threw rather than refused), `plot_delete_failed`
  (`components/plot/use-plot-delete.ts` — its Plot twin, a confirmed
  `⋯ → Delete thread` / `Delete happening` whose `deleteRow` threw
  rather than refused), `world_import_failed` (`app/world/[branchId].tsx`
  — a `From JSON file…` import whose `importEntity` / `importLore`
  threw rather than refused; the dialog has already closed, so the
  user sees a toast) and its Plot twin `plot_import_failed`
  (`app/plot/[branchId].tsx`, `importThread` / `importHappening`),
  `row_export_failed` (`components/compounds/row-detail-frame.tsx` —
  a `⋯ → Export … as JSON` whose file build (the row's serializer)
  threw or whose `saveAvtsFile` rejected; the user sees
  `Couldn’t export the file.` A desktop download that fails after the
  hand-off never rejects, so it isn't logged until
  [M9.4](./implementation/roadmap.md#m9--storybook--per-surface-visual-polish--ship-gate)),
  `import_read_failed` (warn,
  `components/compounds/import-dialog-pipeline.ts` — an `ImportDialog`
  file or clipboard read that threw, other than a cancelled picker or
  an empty clipboard; the user sees the read-error banner),
  `plot_link_revalidate_failed`
  (`components/plot/link-card.tsx` — the revalidation after a link row's
  removal rejected, leaving a stale duplicate error blocking Save) and
  its World twins `world_relationships_revalidate_failed`
  (`components/world/detail/relationships-editor.tsx` — after a
  relationship card's Delete) and `world_stackables_revalidate_failed`
  (`components/world/detail/stackables-editor.tsx` — after a quantity
  row's removal) are gated by the master gate like any other kind
- `reader.*` — reader-composer dispatches routed through `runAction`
  (`lib/utils.ts`) instead of a bare `void`: `rollback_failed`,
  `regenerate_failed`
  (the rollback-confirm modal's regenerate variant, distinct from the
  `pipeline.regenerate_*` kinds `runRegenerate` logs internally),
  `pass_retry_failed`
  (a pass-failure entry's Retry, which runs the pass alone),
  `close_retry_failed` (a close-failure entry's Retry, which runs
  the close's catch-up passes and the close), and their refusals
  `pass_retry_rejected` / `close_retry_rejected` at debug, logged with
  their `blockedBy` because the toast names only the remedy
  — plus `rollback_counts_rejected` at debug for a refused read behind
  a delete (a stale card, the rollback floor),
  `rollback_recount_rejected` (warn,
  `components/reader/use-live-rollback-counts.ts`: the rollback confirm's
  re-read after a run settled was refused, with `branchId`, `entryId`,
  `code` and `reason`; the confirm keeps the counts it shows) and
  `rollback_recount_failed` (error, the same file: that re-read threw,
  with `error`). The undo hook
  (`components/reader/use-reader-undo.tsx`) logs and toasts its own
  outside `runAction`, so a reader that has gone posts no failure toast:
  `undo_failed` / `redo_failed` for a reversal that threw or a refusal
  that means the delta log cannot produce the reversal it should, and
  `undo_rejected` / `redo_rejected` at debug for the refusals that are
  routine (gated, nothing to apply, branch mid-switch). The `⎇` host
  (`components/reader/use-branch-create.ts`) logs its own too:
  `branch_create_open_failed` (error: opening the creation modal threw,
  with `branchId`, `entryId` and `error`; the user sees
  `Couldn't create the branch.`), `branch_create_entry_missing` (warn:
  the pressed entry is no longer in the reader's store, so nothing
  opens, with `branchId` and `entryId`), `branch_create_failed` (error:
  the fork threw and wrote nothing, with `branchId`, `entryId` and
  `error`; the modal shows the failed line), `branch_create_refused`
  (warn: the fork refused for a reason the modal has no line of its own
  for, with `branchId`, `entryId`, the `code` and the refusal's
  `reason`),
  `branch_create_not_opened` (warn: the fork committed but the new
  branch was never shown, with `branchId` and `newBranchId`: either the
  story's screens couldn't be replaced, so the pointer went back to the
  parent and a warning toast says so, or the story had been left first,
  with `cause` `story-left` and no toast),
  `branch_create_show_threw` (error: showing the new branch threw after
  its navigation, with `branchId`, `newBranchId` and `error`; the new
  reader's own load reports the failure) and `branch_create_threw`
  (error: a step threw that the others don't catch, with `branchId`,
  `entryId` and `error`; the hold ends, and the modal shows the failed
  line, or closes once the fork has committed). The probe action's host
  (`components/reader/use-open-probe.ts`) logs two: `open_probe_failed`
  (error: opening the hub on the entry's turn threw, with `branchId`,
  `entryId` and `error`; the user sees
  `Couldn't open this turn's capture.`) and `open_probe_entry_missing`
  (warn: the pressed entry is no longer in the reader's store, so nothing
  opens, with `branchId` and `entryId`). The
  rail and the peek add three outside `runAction`:
  `rail_pref_write_failed` (`components/reader/rail/use-rail-collapse.ts`
  — a rail collapse-preference write that rejected),
  `rail_pref_write_stale` (warn, the same hook: the write landed but the
  settings store couldn't be read back; the toggle stays shown) and
  `peek_set_lead_failed` (`components/reader/peek/use-set-lead.ts` — a
  peek `Set as lead` whose `setBranchLead` threw rather than refused,
  or that was handed no branch id to write with; the user sees the
  generic lead-failure toast either way). `Dismiss` adds one, with
  its own toast (`components/reader/system-entry-actions.tsx`):
  `system_entry_dismiss_failed` (the delete failed, the entry stands).
  A fix press adds two, each with its own toast: `fix_failed`
  (`components/reader/system-entry-actions.tsx` — a system entry's or
  cut-off notice's fix threw, before or after the edit guard let it
  through) and `set_window_failed` (`components/reader/set-window.ts`
  — the same for `Set window`).
  A jump adds two (`components/reader/use-entry-jump.ts`):
  `entry_jump_failed` (a read or the landing behind a chapter or History
  jump threw, and the reader didn't move; it toasts unless a newer jump
  or a branch change replaced this one) and `entry_jump_dropped` (warn,
  with `cause`: the jump's veil came down with no landing, because the
  fixed bound ran out (`bound`), its row left the window, as a run
  failure's reload trims it (`left_window`), or a document reload lost
  the landing already sent (`document_reload`); no toast, and nothing is
  logged for a jump a newer one or a branch change replaced). The route
  adds `document_reloaded` (warn, `app/reader-composer/[branchId].tsx`:
  a reader document that had painted booted again, a reload or a
  renderer kill), and loading older entries adds `load_older_failed`
  (warn, `components/reader/use-load-older-entries.ts`: the read above
  the window threw, and the boundary shimmer stays for the next scroll).
  A reversal's cost adds two at debug, timed only while diagnostics and
  their debug level are on (`components/reader/use-reader-undo.tsx`):
  `undo_measured` and `redo_measured`, each with `wallMs`, the undo's or
  redo's own wait and never the confirm before it, `longestGapMs`, the
  longest JS-thread stall `startStallMeter` saw in it, `tailGapMs`, the
  same meter's longest gap over the 250 ms after the reversal resolves
  (the default-lane React work it schedules, logged then), and the
  reversed group's `actionId`. The meter (`lib/diagnostics/stall-meter.ts`)
  ticks every 16 ms and counts its start and stop as ticks, so a stall no
  tick interrupts still measures. A gap is late timer delivery: on Android
  timers fire from a UI-thread Choreographer callback, so a UI-thread
  frame stall shows too, and a gap over the bar is not automatically a
  JS-thread stall. A refused or failed reversal logs neither.

Kinds grow organically as subsystems land.

### Console mirroring

When the master gate is ON, `logger.<level>` writes the store
entry AND mirrors to `console.<level>`. When OFF, both no-op — with
one exception below, which lifts both together. The store entry and
the console line always travel as a pair; no gate splits them.

Build-time launch config may override the stored default to ON in
`pnpm dev` so engineers don't need to flip the toggle every
session; this is launch-config-detail, not contract. Production
builds always default OFF at the stored level.

**Seven kinds bypass the master gate**, all in `ALWAYS_RECORDED`
(`lib/diagnostics/core/logger.ts`) for the same reason: each is
either a signal a user cannot be asked to reproduce, or a signal
that corrects or explains one that already bypassed. Four come from
`lib/boot/rejection-handler.ts`'s backstop, and three from boot.

- `app.unhandled_rejection` — the backstop itself. Carries `error`
  (the rejection's stack or message; for a failed query its cause's
  message, then the frames of Drizzle's wrapper, which say which read
  it was, without the SQL and parameters the wrapper leads with) and
  `id` — supplied by the
  tracker on native, minted per-event as a number in the web/Electron
  renderer since the DOM's `unhandledrejection` carries a `Promise`,
  and minted as `'main:<n>'` in Electron main (which also stamps
  `process: 'main'` on ingest; see
  [Main-process emit (Electron)](#main-process-emit-electron)). Lands
  regardless of `diagnostics.enabled` so the Logs tab has something
  to show the moment a problem is reported, not only after the user
  re-enables diagnostics and hits it again.
- `app.rejection_handled_late` — a retraction: the rejection was in
  fact caught, just after the tracker's window closed (a deferred-await
  pattern routinely triggers this). Logged at **warn**,
  carrying the same `id` as the entry it corrects (numeric in the
  renderer/native, `'main:<n>'` from Electron main). It has to bypass
  for the same reason its accusation does — a retraction gated out
  of every configuration that recorded the accusation would read as
  a permanent false positive instead of a correction.
- `app.rejection_tracker_unavailable` — no tracker could be
  installed at all; the signal that the backstop itself isn't
  running, which matters most in exactly the configuration
  (production, diagnostics off) where it would otherwise be silent.
- `app.uncaught_error` — a synchronous throw nothing caught, from the
  window's `error` event on web and Electron renderer: a timer, an idle
  callback, or a render React couldn't recover from. Carries `error`,
  the stack (a failed query's as above), or the event's message when it
  carries no error. Neither
  native nor Electron main has a route here: a fatal synchronous error
  ends the process (or raises Electron's default fatal error dialog
  before exiting), and main owns SQLite so continuing in an undefined
  state risks database corruption.
- `bootstrap.app_settings_insert_failed` — boot couldn't create the
  settings row (`lib/boot/bootstrap.ts`). Carries `error`, logged after
  the hydrate; boot goes on. A user can't reproduce it or switch
  capture on to catch it: on a fresh install there is then no row, so
  every settings write afterwards updates nothing, the diagnostics
  toggle included.
- `bootstrap.app_settings_hydrate_failed` — boot's load of the
  settings row failed: the read threw or the row failed its parse,
  which sends the app to the settings recovery screen, or only its
  diagnostics column failed, which loads the toggles off. Carries
  `error`. Its cause can't be reproduced: the recovery screen's reset
  overwrites the row it describes, and with the row unreadable the
  stored toggle can't be read or switched on. A settings write's own
  re-read logs `action_layer.app_settings_reread_failed` instead, so
  ordinary write failures stay gated.
- `bootstrap.settings_reset_failed` — the recovery screen's reset
  threw (`components/shells/settings-recovery-screen.tsx`). Carries
  `error`. Diagnostics are effectively off on that pre-Router screen,
  and a retry that succeeds overwrites the row the failure involved.

The bypass covers **both surfaces**: a bypassing kind writes its
store entry and mirrors to `console.<level>`, exactly as it would
with the master gate on. The two are the same record in two places,
so gating them apart would leave the Logs tab holding a rejection
the devtools console never saw, and two engineers reading the two
surfaces would be reasoning from different histories. On Electron
main, `ALWAYS_RECORDED` kinds also mirror directly to Node's
`console.<level>` in addition to crossing IPC (so terminal, headless,
and windowless crashes still surface), while gated main-process logs
do not print to Node's `console` directly — they mirror to renderer
DevTools via `logger` when the master gate is on.
`ALWAYS_RECORDED` stays narrow on purpose: a kind belongs there
only when a user cannot reasonably be asked to reproduce it, or when
it corrects/explains a kind that already qualifies — not because
always-on capture would be convenient. The secondary
`debug_level_enabled` gate is not bypassed, so a debug-level kind
added here would still need that toggle on to actually land — in
practice this keeps membership to error/warn.

### Direct-console drift

A `console.<level>` call outside the logger module bypasses the
master gate (always fires, regardless of
`app_settings.diagnostics.enabled`) and never lands in the
in-memory `logEntries` slice. An ESLint rule banning direct
`console.*` calls outside the logger module — with a narrow
allowance for on-purpose dev-only paths — keeps the discipline
enforced: `no-console` in `eslint.config.js`. In `electron/` it is off
only for `electron/main.ts`, for the main emitter
(`electron/observability/logger.ts`), which mirrors its two
always-recorded kinds, and for tests. `main.ts` keeps `console` in two
places. The boot failure happens before any window exists. The
bundle-protocol error stays on Node's console because the failed asset
may be the page itself; a later asset's failure therefore reaches
Node's console only. Every other main-process diagnostic goes through
`mainLog` ([Main-process emit](#main-process-emit-electron)).

## Structural sinks

### `httpCallSink`

Every request through the provider transport, app-global:
`createFetchWithCapture` (`lib/ai/transport/fetch.ts`), which wraps
each provider's fetch. That covers generation and agent calls, provider
embeddings, catalog fetches and `Test`. Embedder downloads and the
Hugging Face metadata requests don't go through it and aren't recorded
here; their failures reach the Logs tab as `embedder.*` entries.
Browser-dev-tools-Network mental model.

```ts
type HttpCall = {
  id: string                       // uuid, assigned at beginCall
  startedAt: number
  method: string
  url: string
  requestHeaders: Record<string, string>   // redacted at sink boundary
  requestBody?: unknown
  source?: string                  // 'provider:<id>', the transport's one source
  actionId?: string                // present when call was made inside a turn
} & (
  | { state: 'in_flight' }
  | ({ state: 'completed' } & HttpCallEnd & HttpCallResponse)
  | ({ state: 'failed' } & HttpCallEnd & {
      error: string
      errorName?: string           // the thrown Error's name ('TypeError', ...); 'TimeoutError' when the call failed on its expired bound, whatever was thrown
    } & (HttpCallResponse | {}))   // a call that completed and then failed keeps its response
)                                  // a field a state never has still reads as undefined on an un-narrowed call

type HttpCallEnd = {
  endedAt: number
  durationMs: number
} & (
  | {}
  | {
      bodiesEvicted: true          // requestBody/responseBody were stripped to stay under the byte ceiling
      evictedBodies: EvictedBodies // the bodies the row held until then
    }
)

// At least one: only a row holding bytes is stripped. An empty or absent body wasn't held.
type EvictedBodies = { request: true; response?: true } | { request?: true; response: true }

type HttpCallResponse = {
  status: number
  responseHeaders: Record<string, string>  // redacted at sink boundary
} & HttpCallBody

type HttpCallBody =
  | { streamed?: boolean; responseBody?: unknown }
  | { streamed: true; bodyCaptured: false }  // a streamed response on native, completed at its headers: no responseBody ever, and durationMs is time to headers

httpCallSink.beginCall(args: {
  method: string
  url: string
  requestHeaders: Record<string, string>
  requestBody?: unknown
  source?: string
  actionId?: string
}): string                         // returns the assigned id

httpCallSink.completeCall(id: string, args: {
  status: number
  responseHeaders: Record<string, string>
  source?: string
} & HttpCallBody): void            // does nothing on a call that already ended

httpCallSink.failCall(id: string, error: unknown): void

// Boot-configured retained-body byte ceiling (defaults to 50 MiB; native sets 20 MiB from app/_layout.tsx)
setHttpBodyByteCeiling(bytes: number): void
```

**A call that fails because its bound expired is named
`TimeoutError`.** No platform throws an error of that name: desktop
rejects with the bare abort reason before the headers and with an
`AbortError` during the body, and Android's fetch throws an `Error`.
So the capture reads the signal it was handed instead. When that signal
was aborted because its bound expired (`abortCauseOf(signal) ===
'timeout'`, `lib/abort.ts`), `failCall` gets an `Error` named
`TimeoutError` carrying the thrown value's message. The capture still
rethrows what `fetch` threw, so callers classify the failure as before.
`linkedAbort` copies its outer signal's cause, so a provider embedding
call that timed out is named too. On Android a bound that expires while
a body is being read leaves the row completed, not failed: a streamed
call's row was completed at its headers, and a non-streamed read
resolves truncated instead of rejecting. Neither row carries an
`errorName`.

**A call whose request can't be built is recorded failed.** An
unparseable URL, a header value the `Request` refuses or a custom-JSON
rewrite that throws fails before the call goes out. The capture still
begins a row, with the call's method and redacted URL and no headers or
body, fails it with the thrown error and rethrows that error. A header
the request refuses is usually the pasted key with a stray character,
so no header is stored. `beginCall` never throws on a URL it can't
parse: it redacts its userinfo and query by hand, then the text. On a
call through the AI SDK, the SDK builds its own `Headers` first, so a
header value the platform refuses throws there and leaves no row; only
the catalog fetch and `Test` record that case. Android's whatwg-fetch
`Request` refuses neither a URL nor a header value, so there neither
fails at the build.

**A row's response headers are the provider's alone.** On desktop,
Electron main replaces every `access-control-*` header of a response
and sets the app's content security policy before the renderer reads
it ([Desktop transport](./tech-stack.md#5-vercel-ai-sdk)), so the
capture leaves those names out; the caller's response keeps them.
Android rewrites nothing, so there a provider's own are captured.

#### Pairing

The `id` returned by `beginCall` is the handle. The HTTP wrapper
holds it locally between begin and complete/fail. No correlation
logic; the wrapper threads its own id through:

```ts
const fetchWithCapture = (source: string, actionId?: string) => async (url, opts) => {
  const id = httpCallSink.beginCall({
    method: opts.method ?? 'GET',
    url,
    requestHeaders: opts.headers,
    requestBody: opts.body,
    source,
    actionId, // threaded from the run, not read from a global
  })
  try {
    const res = await fetch(url, opts)
    const body = await res.text()
    httpCallSink.completeCall(id, { status: res.status /* ... */ })
    return res
  } catch (err) {
    httpCallSink.failCall(id, err)
    throw err
  }
}
```

#### Streaming

Body accumulation during streaming happens **inside the wrapper**
— no incremental sink updates during the stream. At stream end,
`completeCall` fires once with the final concatenated body and
`streamed: true`. UI shows the in-flight indicator throughout the
stream, then resolves to completed in one transition. An event stream
answering a non-2xx status is a refusal, not a stream: the wrapper reads
its body before handing the response on and completes the call with
`streamed: false`, since a refused phase aborts the run's signal once
the SDK has read the error, which would cut a read still running.

**On native, a streamed body isn't captured.** The native fetch's
response can't be cloned, and reading the stream itself would put a
tee in every provider call. So the wrapper completes a streamed call, a
refused one too, at its headers, with `streamed: true`,
`bodyCaptured: false` and no response body; its `durationMs` is then
time to headers, not the stream's length. The request body is captured
as everywhere else. No
other path sets `bodyCaptured`: every other branch completes with the
body or fails the call. The narrative call is the one that streams, so
on a phone its reply, piggyback block included, can't be inspected in
the [Call log](./ui/screens/diagnostics/diagnostics.md#row-expansion--tablet-call-log).
Capturing it is
[parked](./parked.md#observability--streamed-response-bodies-on-native).

#### Ring buffer behavior

- **Row cap (`HTTP_CALLS_CAP = 500`) and three-tier eviction:**
  `beginCall` allocates a slot. If the buffer is at 500 rows, pick the
  oldest `state !== 'in_flight'` victim from the first non-empty tier:
  1. **Tier 1:** unattributed (`actionId === undefined`) or whose
     `actionId` is no longer in `turnCaptures` (preserves active-inspector
     turns ahead of background catalog/embed traffic).
  2. **Tier 2:** `actionId` belongs to a **finalized** `TurnCapture`
     (`endedAt !== undefined`).
  3. **Tier 3:** any remaining completed/failed call (covers an extreme
     multi-part close exceeding 500 calls so live steps still record).

  Preferring non-resident calls first without hard-locking turn-resident
  calls avoids deadlocking the buffer once the last ≤ 100 runs exceed
  the row cap. Whenever a whole-row victim carries an `actionId`,
  `diagnosticsStore` records
  `lastEvictedTurnCallAt = Math.max(prev ?? 0, victim.startedAt)`
  (reset to `null` by `clearBuffers()`), driving Tab 2's buffer-truth
  caveat. The caveat is conservative, not exact: a run that lost a
  recorded call always shows it, but a whole-row eviction of a later
  run's call raises the mark past an older run that lost nothing, which
  then shows it too. A call that was never recorded, because every row
  was in flight (below), raises nothing. A body stripped on byte
  pressure (below) is no whole-row eviction and moves nothing.

- **The log buffer keeps the same kind of mark.** `logEntries` is a FIFO
  of 500 entries. When it drops one that carries an `actionId`,
  `diagnosticsStore` records
  `lastEvictedTurnLogAt = Math.max(prev ?? 0, dropped.emittedAt)`, reset
  with the calls' mark and read for the same caveat over the inspector's
  Logs. An entry with no `actionId` never shows there, so its loss moves
  nothing. The buffer is in arrival order, not in `emittedAt` order (a
  main-process entry can arrive late), so its first entry can't stand in
  for the mark.

- **Body-only eviction on byte pressure:** `httpCallSink` estimates each
  row's retained body footprint once on `beginCall` and `completeCall`
  (`string.length * 2` UTF-16 bytes; JSON-stringified fallback for
  non-string payloads), tracked in a module-level
  `WeakMap<HttpCall, number>`. After `beginCall` and `completeCall`
  (and immediately if `setHttpBodyByteCeiling` lowers the ceiling), if
  total retained body bytes exceed the configured ceiling
  (`HTTP_BODIES_BYTE_CEILING_DESKTOP = 50 MiB` default;
  `HTTP_BODIES_BYTE_CEILING_NATIVE = 20 MiB` injected at boot from
  `app/_layout.tsx` so `lib/diagnostics` and `lib/boot/bootstrap.ts`
  stay free of `react-native` imports), walk oldest eligible rows
  (`state !== 'in_flight'`, `!bodiesEvicted`, retained bytes `> 0`,
  never stripping the newly-added or just-completed row itself) in the
  same Tier 1 → Tier 2 → Tier 3 order and replace each with
  `{ ...row, requestBody: undefined, responseBody: undefined, bodiesEvicted: true, evictedBodies }`
  until total retained bytes fit under the ceiling (or no evictable
  candidate remains). `evictedBodies` is read off the row before the
  strip and names each body that had bytes to give back, as the
  estimate counts them: an empty string or an absent body isn't named,
  whatever the method or status. Row metadata (timestamps, method, URL,
  redacted headers, status, duration, `source`, `actionId`, `error`) stays
  intact up to the 500-row cap, and retained prompts are never truncated.
- `completeCall` / `failCall` replace the row at its index with a new
  object, which carries the old one's byte estimate; state flips to
  `'completed'` or `'failed'`. Row identity (uuid) stable across the
  transition, so React keys don't churn.
- Pathological "all 500 concurrent in-flight" → silent skip + a
  `provider.http_call_buffer_full` debug log entry. Essentially
  impossible in practice.

#### Header redaction

API keys are redacted at the **sink boundary** by value-matching
header values against the known secret set: the stored providers'
keys and custom-header values, plus each provider value a call
registers before it is stored. Header names are not gated for keys — the
comparator catches the key regardless of which header it's been
placed in.

```ts
// knownSecrets (lib/diagnostics/sinks/http-redaction.ts): keys and long
// custom-header values, stored or registered by a call; only grows (below)

function redactHeaderValue(value: string): string {
  if (knownSecrets.has(value)) return '***'
  // Strip common auth-scheme prefixes ('Bearer ', 'Basic ', 'Token ')
  const stripped = stripAuthPrefix(value)
  if (stripped !== value && knownSecrets.has(stripped)) return '***'
  // A key of 6+ characters among other text (Privacy)
  return redactSecretsInText(value)
}
```

`beginCall` stores request headers through `redactHeaders` and
`completeCall` response headers through `redactResponseHeaders`: a
header whose name is a registered custom header's is stored as
`'***'`, and any other value goes through `redactHeaderValue`, a
response's `set-cookie` aside. The same approach extends to the stored
URL (`redactStoredUrl`): exact-match each query parameter value and
userinfo part, and search for a key of 6+ characters anywhere, which
leaves a match alone only when it lies wholly inside the host. Both look
at the URL as written and redact at once, here and in a text: one
redacted first could hide half of what the other looks for. The
host is spared because `ollama` is a usual local key and a usual host
name, and a key is never a host; a key with a slash in it can start
where the parser sees one, and is hidden. A URL the parser refuses has
no host to trust, so there the pass takes the whole text. `failCall` stores the error's message through
`redactSecretsInText`, so a transport rejection that quotes the request
URL keeps Google's `?key=` out of the row. It stores the error's `name`
as `errorName` only when the thrown value is an `Error` whose `name` is
a string; a thrown string or plain object leaves `errorName` out.

**Bodies.** A refusal can quote the key it was sent, so `completeCall`
stores the text body of a response with status 400 and up through
`redactSecretsInText` too. Only the stored copy changes: the SDK reads
the response as sent. Body redaction stops there. Provider SDKs don't
place keys in request bodies. A reply under 400 is the model's text, in
which a key that is also a word (`ollama`) would blank that word; an
error event inside a 200 stream is part of such a reply and stays as it
came. The captured request body is the body sent, the call's custom JSON
merged in
([`patterns/model-settings.md → Fields`](./ui/patterns/model-settings.md#fields)),
so a value the user puts there shows in the capture as typed.

**Exact at any length, then by substring from six characters.** Local
servers (llama.cpp, Ollama, LM Studio) often use throwaway short
keys like `123` to satisfy the API contract. Substring matching those
would false-positive on any `content-length: 12345`, request ID,
or timestamp containing those characters and turn the diagnostics
view into a wall of `'***'`. So a key of any length is matched against
a whole value (after prefix stripping), which has no false positives,
and only one of six characters or more is also hidden among other text,
as a refusal's `www-authenticate` can quote it
([Privacy](#privacy) has the reason for six).

**No denylist needed.** Earlier approaches maintained a static
list of header names to redact (`authorization`, `x-api-key`,
per-provider auth header extensions) plus a build-time test
asserting per-provider auth headers were covered. Value-matching
catches the key in any header — known, future, or misconfigured —
without that maintenance burden. **Response cookies (`set-cookie`)
from provider endpoints are not OUR secrets** and pass through
unredacted; they belong to the provider's session management and
are useful for debugging.

**The secret set only grows during an app session.** Every rehydrate
adds the stored keys and custom-header values; none removes one. A run
works on the settings it snapshotted when it started, so it keeps
sending a key the user has since replaced, and that key must stay
hidden until the app quits. Every call that is handed a provider value
— the catalog fetch, `Test`, the generation adapters, the embed call
and the dimension probe — registers that value's key and header
values through `registerProviderSecrets(provider)` in `lib/diagnostics`
before its first request, since the value may never have been stored
(onboarding and the add step fetch before anything is written). Tests
get a reset the app never calls.

**Custom headers are hidden by name.** A provider's `customHeaders`
([`data-model.md → App settings storage`](./data-model.md#app-settings-storage))
carry values the user chose, which may be secrets or may be `true`.
A captured request or response shows any header whose name is
registered as one of them as `'***'`, names compared without regard to
case; a response's `set-cookie` still passes through. A value also
joins the value-matching set only at 20 characters or more, long
enough to be distinctive: a short one there would blank that word
everywhere it appears. A value behind a `Bearer `, `Basic ` or
`Token ` prefix, in any casing, also registers the part after the
prefix when that part, trimmed, clears the same floor, since a server
may echo the token alone in an error, a URL or another header.

**Net effect.** A registered key shows as `'***'` in a call row's
headers, URL and error, in a refused response's body, and in a failure's
text wherever that goes: log lines, the reader, and what a story saves
([Privacy](#privacy)). It stays readable in:

- a request body, or a reply under 400, that holds it: custom JSON the
  user typed it into, or an error event inside a 200 stream;
- a response's `set-cookie`;
- a URL's host, were a key ever typed there;
- any of these places but the header itself, for a custom header's value
  under 20 characters: a refused response's body or a failure's text that
  quotes one shows it;
- the short and JSON-escaped forms [Privacy](#privacy) lists.

Any of these can put a key on the hub's screen, and so in a screenshot.

### `turnCaptureSink`

One `TurnCapture` per **run** (one `actionId`), accumulated across
the run's lifecycle. A user turn spans several runs (per-turn, a
chained chapter-close, periodic-classifier passes); captures group
into turns by `anchorEntryId`. The run is the irreducible unit of
detail; the turn is a grouping over captures, consumed by the
per-turn inspector at
[`diagnostics.md`](./ui/screens/diagnostics/diagnostics.md#tab-2--per-turn-inspector).

```ts
type TurnCaptureSummary =
  | {
      kind: 'chapter-close' // a fresh close
      chapterId: string
      sequenceNumber?: number // set in Phase 2
    }
  | {
      kind: 'chapter-close' // a re-run: Phase 1 reads the number with the chapter
      chapterId: string
      sequenceNumber: number
      rerun: true
    }
  | {
      kind: 'chapter-summary-regen'
      chapterId: string
      sequenceNumber: number
    }
  | {
      kind: 'periodic-classifier'
      fromPosition: number
      toPosition: number
    }
  | {
      kind: 'suggestion-refresh'
      targetEntryId: string
    }

type TurnCapture = {
  actionId: string
  kind: string                     // pipeline kind: 'per-turn' | 'chapter-close' | 'chapter-summary-regen' | 'periodic-classifier' | 'suggestion-refresh'
  branchId: string
  anchorEntryId?: string           // the turn this run is attributed to; undefined for an aborted per-turn run that never produced an entry (singleton turn keyed on actionId)
  targetEntryId?: string           // the entry THIS run produced (per-turn: its reply entry; background runs: undefined). For a per-turn run, === anchorEntryId
  summary?: TurnCaptureSummary     // structured run-summary metadata for Tab 2 ('ch. 3', '#44–47', etc.); UI formats for i18n
  startedAt: number
  phaseEvents: readonly PhaseEvent[]
} & (
  | {}                             // in flight: none of the fields below
  | { endedAt: number; outcome: 'completed' }
  | {
      endedAt: number
      outcome: 'aborted' | 'failed'
      outcomeReason: string        // concise failure/cancel reason (e.g. 'timeout', 'context-window', 'user-cancel')
    }
)

type PhaseEvent =                  // phase: 'pre' | 'retrieval' | 'narrative' | ...
  | { phase: string; kind: 'enter'; at: number }
  | { phase: string; kind: 'exit'; at: number; durationMs: number }  // exitedAt - enteredAt

turnCaptureSink.beginTurn(args: { actionId; kind; branchId; anchorEntryId? }): void
turnCaptureSink.appendPhaseEvent(actionId: string, event: PhaseEvent): void
turnCaptureSink.recordTargetEntry(actionId: string, entryId: string): void  // per-turn run: sets targetEntryId AND anchorEntryId when the AI entry lands
turnCaptureSink.recordSummary(actionId: string, summary: TurnCaptureSummary): void
turnCaptureSink.endTurn(actionId: string, outcome: 'completed'): void
turnCaptureSink.endTurn(actionId: string, outcome: 'aborted' | 'failed', reason: string): void
```

#### Anchor attribution

`anchorEntryId` is the grouping key. Pipelines declare an optional
`anchorMode?: 'head-entry' | 'produced-entry'` (default `'head-entry'`),
keeping `lib/pipeline/runtime/orchestrator.ts` decoupled from specific
pipeline definitions so every pipeline kind groups generically:

- **`anchorMode: 'produced-entry'` (`per-turn`)** → `beginRun` passes
  `anchorEntryId: undefined`, and `handleEvent` calls
  `recordTargetEntry(actionId, entryId)` when its `createStoryEntry`
  delta lands (setting both `targetEntryId` and `anchorEntryId`).
- **`anchorMode: 'head-entry'` (default — every other run:**
  `periodic-classifier`, `chapter-close` whether auto, manual, or
  re-run, `chapter-summary-regen`, `suggestion-refresh`) → in
  `beginRun`, when `isDiagnosticsEnabled()`
  is true, the orchestrator runs a fail-open (`try/catch`) query for the
  branch's **head narrative entry at run start**
  (`story_entries.kind IN ('opening', 'ai_reply')`, ordered
  `position DESC, created_at DESC LIMIT 1`) and passes
  `anchorEntryId: head?.id` to `beginTurn`. Skipped when diagnostics is
  off (zero DB overhead); if the branch has no narrative entry or the
  lookup throws, `anchorEntryId` stays `undefined` (singleton turn).

A chained pass or chapter close starts after the turn's commit, so at
its run start the head _is_ that turn's reply entry — it inherits the
right turn with no chain-threading. **The head is read once at run
start and frozen** on the capture, never recomputed. A pass holds the
gate, so no turn lands while it runs; one deferred to the next Send
runs before that turn and anchors to the head it finds then, which its
`(processedThrough, head]` window covers. Timeline-triggered runs
(manual close, close re-run, `chapter-summary-regen`) also anchor to
the head entry present at run start so recent activity lands at the top
of Tab 2, while `summary` identifies the chapter they operated on. The
wizard is exempt — it is not a pipeline, so it produces no captures (see
[`generation-pipeline.md → Wizard exemption`](./generation-pipeline.md#wizard-exemption)).

#### Run summary and outcome reporting

Phases emit `turnCaptureSink.recordSummary(ctx.actionId, summary)`
directly as soon as their target is known (no-ops when diagnostics is
off or the capture is not resident):

- **`chapter-close` (fresh):** Phase 1 (`boundary`, `parkRange`) records
  `{ kind: 'chapter-close', chapterId }`; Phase 2 (`metadata`) updates
  it with `sequenceNumber` immediately after computing
  `nextSequenceNumber` (before emitting `createChapter`, so `ch. N`
  renders throughout Phases 3–4 and survives later aborts/failures).
- **`chapter-close` (re-run):** Phase 1 (`boundary`, `parkRerunRange`)
  records `{ kind: 'chapter-close', chapterId, sequenceNumber, rerun: true }`
  immediately from the chapter row it reads.
- **`chapter-summary-regen`:** Phase 1 (`chapter-metadata`) records
  `{ kind: 'chapter-summary-regen', chapterId, sequenceNumber }` upon
  reading the target chapter.
- **`periodic-classifier`:** records
  `{ kind: 'periodic-classifier', fromPosition, toPosition }` from the
  first and last turn of its window (omitted on an empty window).
- **`suggestion-refresh`:** records
  `{ kind: 'suggestion-refresh', targetEntryId }` once the anchor entry
  resolves.

The orchestrator populates `PhaseEvent.durationMs` (`exitedAt - enteredAt`)
on `'exit'` in `runNode`, and passes a concise `outcomeReason` to
`endTurn` in `abortRun`: `'user-cancel'` on cancel; for failures,
`failure.reason` (`provider` / `embedder`), `failure.kind`
(`context-window` / `reply-cut-off`), `failure.failure`
(`config-resolver`), or `pipelineErrorDetail(failure)`, else its
`kind` when that detail is empty (`phase-logic` / `action-layer` /
`orchestrator`). The failure read is the one the run ends with: when
the reversal throws, that is the reversal's own error. A run that threw
past the orchestrator's own ending is ended by `unwindRun`, with
outcome `'failed'` and the reason `'unwound'`.

#### No explicit cross-slice linking

`TurnCapture` does NOT store `httpCallIds[]` or `logEntryIds[]`.
The `actionId` on each `HttpCall` and `LogEntry` is the join key;
the per-turn inspector filters those slices by actionId at render
time. Single source of truth, zero linking drift, zero
append-coordination across sinks.

#### Eviction

Cap ~100 captures. When `beginTurn` pushes over cap, the oldest
**finalized** capture evicts. In-flight captures (`endedAt`
undefined) are protected. Pathological "100 concurrent in-flight" →
the new capture is dropped with a warn,
`pipeline.turn_capture_buffer_full` (with the `cap`), the only signal
that a run went uncaptured (essentially impossible given pipeline
single-writer-per-branch).

Eviction is **per capture**, not per turn group. A turn (grouped on
`(branchId, anchorEntryId)`) reflects only its buffer-resident
captures; as captures evict the group shrinks, and when its last
capture evicts the turn leaves the inspector.

### `actionId` threading

The cross-tab nav model depends on every HTTP call and log entry made
during a **run** carrying that run's `actionId` — the correlation key the
diagnostics UI groups by. This is **contract-critical**. A "run" is one
pipeline run = one `actionId`; a user turn can span several runs
(per-turn, a chained chapter-close, periodic-classifier passes), each with
its own `actionId`, so attribution is **run-scoped, not user-turn-scoped**.
Folding the run-captures back into a user turn is the per-turn inspector's
job, via the capture's `anchorEntryId` grouping key (see
[Anchor attribution](#anchor-attribution)).

`actionId` is **threaded explicitly**, never read from a process-global.
The orchestrator builds a run-bound logger from the run's `actionId`
(`makeLogger(actionId)`) and hands it to each phase as `PhaseContext.log`,
so phase logs are attributed with no ceremony. For HTTP it threads
`actionId` into the provider (`getModel(providerId, modelId, { actionId, … }, providers)`)
and provider embedding calls (`embedViaProvider(provider, modelId, texts, { actionId, … })`),
which the captured fetch stamps onto each `httpCallSink` call. The default
module-level `logger` attributes **nothing** — attribution is opt-in, via
a run-bound logger or an explicit `opts.actionId`. Code outside a run
(boot, hydration, background infra) therefore logs unattributed by
construction.

**Why not a global ambient.** An earlier design set a module-level
"current `actionId`" at `beginRun` and cleared it at `commitRun` /
`abortRun`, with sinks reading from it. A single global slot breaks under
**any two concurrent runs** — not just cross-branch ones. The concurrency
model invites exactly that on a single branch (a pass or a close ∥
suggestion refresh): the later run
overwrites the slot, the other run's calls mis-attribute, then orphan when
it clears to null. `AsyncLocalStorage` — the standard request-context fix
— isn't available on Hermes or the Node-less Electron renderer, so
explicit threading is the portable, concurrency-correct choice. It also
removes the silent-correlation-loss failure mode: a subsystem that doesn't
thread is simply unattributed, never _wrongly_ attributed.

**Module discipline.** `lib/diagnostics/index.ts` exposes the run-bound
logger factory (`makeLogger`), the default unattributed `logger`, and the
sinks (`httpCallSink`, `turnCaptureSink`); raw store primitives stay
internal, enforced by the `eslint-plugin-boundaries` rule per
[Slice 1.1](./implementation/milestones/01-spine/slices/01-code-conventions.md).
There is no global "current `actionId`" reader to bypass — code either
holds a run-bound logger (a phase via `PhaseContext.log`, or its own
`makeLogger(actionId)`) or it logs unattributed. The former
`loggerWithoutTurn` bypass variant is gone: with no ambient default, plain
`logger` already attributes nothing.

## Gating model

### Settings fields

Under `app_settings.diagnostics.*` (inside the existing JSON, not
promoted to columns — matches placement pattern for every other
debug toggle):

- **`enabled: boolean`** — master toggle. Default `false`. When off,
  in a production build: every sink and memory probe captures no-op,
  and console mirroring is off, with one exception, the
  `ALWAYS_RECORDED` kinds, which write their store entry and their
  console line ([Console mirroring](#console-mirroring)). A dev build
  captures whatever it says
  ([Store ownership and gate wiring](#store-ownership-and-gate-wiring)).
- **`debug_level_enabled: boolean`** — secondary. Default
  `false`. Only meaningful when master is on. When off,
  `logger.debug(...)` no-ops; warn and error still flow.

Per-story on `stories.settings.probe_mode_active: boolean`
(existing, unchanged) — gates memory probe persistent captures
for that story.

### Store ownership and gate wiring

The two toggles are **app config**, so their in-memory home is the
appSettings store (`lib/stores/app-settings`), which mirrors
`app_settings.diagnostics` alongside the rest of the row.
`lib/diagnostics` does **not** own them — it owns only the ephemeral
ring buffers. This is deliberate: `lib/diagnostics` is
zero-dependency infrastructure that everything (the stores included)
calls for logging, so reading the toggle _from_ `lib/stores` would
invert the layering and close an import cycle.

The gate is **injected, not imported**. At boot `runBootstrap`
(reached from `app/_layout.tsx` through `useBootstrap`) calls
`ensureDiagnosticsGate`, which calls
`configureDiagnosticsGate({ isEnabled, isDebugEnabled })`, passing
thunks that read `appSettingsStore.getAppSettings().diagnostics.*` live;
`lib/diagnostics` holds the thunks (default `() => false` until
configured) and checks them at each sink / `logger.*` entry, never
importing `lib/stores`. The guarded `__DEV__` force-on is
`isDevDiagnosticsForced()` (`lib/diagnostics/core/gate.ts`, exported
from the barrel), which the `isEnabled` thunk calls. Every UI/runtime
consumer of the master gate
(App Settings · Diagnostics, the global Actions menu's `Open Diagnostics Hub`
entry, the hub itself, Story Settings · Memory → Probe, the reader's probe
action and `Deep` box, and `captureProbe()`) reads the
same **effective gate** (`__DEV__ || app_settings.diagnostics.enabled`)
rather than the raw stored column, so dev builds never show capture off
or hide the hub while sinks are running. React UI reads it through
`useDiagnosticsGate()` (`hooks/use-diagnostics-gate.ts`), which returns
`{ effectiveEnabled, storedEnabled, forcedOn }`; it lives in `hooks/`
because `lib/diagnostics` must not import `lib/stores`. `isDebugEnabled` is never
`__DEV__`-forced: it stays bound to `debug_level_enabled` and unlocks
whenever the effective master gate is on.

**Live getter — never capture the snapshot.** The thunk must call
`getAppSettings()` on every invocation. `getAppSettings()` returns a
fresh object per call, so capturing its result once
(`const s = getAppSettings(); () => s.diagnostics.enabled`) freezes
the gate at the boot value and goes deaf to every later toggle.

Because the gate reads live, **boot and runtime toggles are one
mechanism**: each just makes the appSettings store reflect the DB,
and the next gate check sees it. A toggle persists through an
**action** (write the `app_settings.diagnostics` row, then
re-hydrate the appSettings store) — the same re-hydrate-after-write
rule as every persisted-mirror store — so one boot hydration carries
diagnostics and there is no separate diagnostics hydration path.

**Boot holds what the gate drops before its first load.** Crash
recovery runs before boot loads the settings, while the thunks read the
store's defaults (off), so boot calls `holdGatedLogs()`
(`lib/diagnostics/core/logger.ts`) before recovery and releases it once
the row has loaded: each entry the gate drops in between, whichever
module logs it, is queued and then re-emitted through the gate as it
reads at release, keeping its own `emittedAt`. An always-recorded kind
is written at once, never held.

### Memory probe gate consolidation

The previously-defined `app_settings.diagnostics.probe_mode_enabled`
field is **renamed** to `app_settings.diagnostics.enabled` and
gains broader scope — now the master gate for the entire
diagnostics layer. Memory probe writes happen when the effective master
gate (`isDiagnosticsEnabled()`) is ON AND per-story `probe_mode_active`
is ON (in `__DEV__`, the app-level half is satisfied automatically while
per-story `probe_mode_active` still defaults `false`, so stories remain
opt-in). Net effect for memory probe: same two-level gate, app-level
field renamed and scope widened. See
[`memory/probe.md → Schema delta`](./memory/probe.md#schema-delta).

### Wipe semantics

Master flips OFF → the three in-memory ring buffers
(`turnCaptures`, `httpCalls`, `logEntries`) clear immediately.
Persisted `probe_captures` are NOT wiped (memory probe's existing
rule). The asymmetry tracks the persistence asymmetry: ephemeral
data vaporizes on explicit off; persisted data only clears via
explicit "Clear all captures" action.

Because the gate is a pull-getter (above), nothing in
`lib/diagnostics` observes the flip — the **toggle action** clears
the buffers as the off-write's side effect (`clearBuffers()`, which
also resets `lastEvictedTurnCallAt` and `lastEvictedTurnLogAt` to
`null`), idempotent so writing an already-off value is harmless. The
same write resets the
Diagnostics Hub's view state (`diagnosticsHubStore.reset()`, in
`lib/stores`, which `lib/diagnostics` can't import), so the hub's
tab, filters, expansion, story pick and any held arrival go with the
buffers; a write that didn't land touches neither. An off-write that
landed but whose re-read failed turns the store's flag off itself
(`appSettingsStore.applyDiagnostics`) before it wipes, so the gate
closes with it: capture and probe captures would otherwise go on until a
later settings write's re-read. Keep the action
pure (no `__DEV__` guard inside `setDiagnosticsEnabled` so unit tests
can exercise buffer clearing directly); in `__DEV__` builds the master
switch in App Settings · Diagnostics renders checked and locked,
preventing a user-initiated off-write while dev capture keeps running.

**Is anything retained while master is off?** Yes — the
`ALWAYS_RECORDED` kinds (Console mirroring, above) still write. They
don't escape this wipe, though: once written they're ordinary
`logEntries` rows, so an explicit master-OFF **action** clears them
with everything else. What they escape is the gate that decides
whether they're written in the first place, not the wipe that clears
what's already there. A toggle that has simply stayed off since boot
never fires that action, so anything the bypass recorded persists in
memory until app quit, same as any other entry.

### UI placement

All toggles live under **App Settings · Diagnostics**. The
previously-placeholdered "view-logs button" is **subsumed** by
the Diagnostics Hub's Logs tab.

**Actions (⚲) menu gains: `Open Diagnostics Hub`.** It is in the
menu of every screen that has one
([top-bar rule](./ui/principles.md#top-bar-design-rule)) except the
hub itself, where the entry self-omits
([Curated core](./ui/patterns/actions-menu.md#curated-core)).
**Hidden when the effective master gate is OFF** — visible when
`app_settings.diagnostics.enabled` is ON or in `__DEV__` builds.

Hub design lives at
[`ui/screens/diagnostics/diagnostics.md`](./ui/screens/diagnostics/diagnostics.md).

## Privacy

The in-memory-only stance changes the privacy profile materially.

- HTTP request headers (including provider API keys in
  `Authorization: Bearer ...`) are **redacted at the sink
  boundary** before any store-write. Auth-style headers replaced
  with `'***'`. Unredacted secrets never reach the Zustand store
  through this path; they exist only inside the HTTP wrapper's
  local scope during a single request lifecycle.
- **One exception**: `app.unhandled_rejection` and its paired
  `app.rejection_handled_late` / `app.rejection_tracker_unavailable`,
  and `app.uncaught_error` (Console mirroring, above), write even
  while the master toggle is off. `report()` and `reportUncaught()`
  pass the error's `.stack` / `.message` through `redactSecretsInText`
  (`lib/diagnostics/sinks/http-redaction.ts`). State the true claim
  plainly, because it reframes the section: **the substring pass
  redacts any configured key of 6+ characters found anywhere in the
  text, raw or percent-encoded, which covers every hosted-provider key shape (OpenAI,
  Anthropic, Google, ... all run 30-130+ chars); a shorter key — the
  throwaway a local `openai-compatible` server is often given (`123`,
  `none`, `local`) — is redacted only when it
  sits in a URL query-param value or userinfo the parser can cleanly
  isolate, and otherwise passes through unredacted.** This is not two
  co-equal layers. One provider path puts a key in a URL: Google's
  catalog fetch and `Test` send it as the `key` query parameter, which
  the URL-aware pass isolates. Every other path, Google's generation
  calls included, sends it in a header (`Authorization`, `x-api-key`,
  `x-goog-api-key`), so the substring pass is the protection that
  matters most; the URL-aware pass also covers a user-configured
  endpoint that carries a key.

  The 6-character floor is a specific choice, not a round number:
  `ollama` (6 chars) is the shortest documented local-server key
  shape, so the floor can't sit above it without leaking that exact
  convention; `providerInstanceSchema.apiKey` is a bare `z.string()`
  with no minimum, so nothing else stops a user from configuring it.
  The 3-character key in this file's `does not substring-match`
  header-redaction test stays excluded either way. **A key shorter
  than 6 characters is protected only where the URL-aware pass isolates
  it.**

  The URL-aware pass isolates a secret only when it sits in a query
  param or userinfo **and** the parser can cleanly isolate it — both
  conditions matter (in a span `new URL` refuses, userinfo and query
  are split off by hand). It never touches a URL's **path segment**
  (`/keys/lm-studio/models` passes through untouched regardless of key
  length; in a call row's own URL the substring pass covers the path as
  well, everything but the host, as
  [Header redaction](#header-redaction) has it), and it recognizes only a specific, enumerated set of
  trailing terminators — `.` `,` `;` `:` `]` `}` and a V8 `:line:col`
  stack-frame suffix — stripped so the query value isn't corrupted by
  what follows it. Any other trailing character (`!` `?` `*` `~` `^`
  `|` `(` `[` `{` `%` `=` `+` `@` `<`, a zero-width or RTL mark, a `;`
  or `.` followed by more text rather than ending there, more than one
  stacked frame suffix) leaves that occurrence unredacted by this
  pass; a 6+ character key still falls through to the substring pass
  in that case, but a shorter one reaches the store as-is. Also
  unprotected either way: a secret present only JSON-escaped, since
  nothing is unescaped before matching — `JSON.parse` recovers the raw
  value from what's stored; a provider's error text alone is searched
  under those escapes as well (below). The substring pass matches a key with any of
  its characters percent-encoded, in either letter case, so an encoded
  key is missed only under 6 characters, and only outside an
  `http(s)://` URL's query and userinfo. A
  URL **fragment** (`#access_token=…`, the OAuth
  implicit-grant shape) isn't structurally parsed at all, though a 6+
  character fragment secret still falls to the substring pass.

  `knownSecrets` also isn't populated until app-settings first
  hydrates, so a renderer rejection during early boot
  has nothing to redact against regardless. Electron main-process
  records drain only after `rehydrateAppSettings` settles
  ([Main-process emit (Electron)](#main-process-emit-electron)), so
  renderer ingestion scrubs every ingested string field through
  `redactSecretsInText` against the populated secret set before writing
  to `diagnosticsStore` or renderer DevTools. In `config-corrupt` the
  settings never loaded and no key was registered, so an always-recorded
  main record drained there is stored as it came. However, Electron main
  mirrors `ALWAYS_RECORDED` rejections directly to Node
  `console.<level>` before crossing IPC, where `knownSecrets` does not
  exist; in practice provider API keys travel only in renderer HTTP
  calls (`lib/ai/*`), never in main's SQLite or local-embedder
  requests, so the only theoretical exposure on Node stderr is a raw
  SQLite error echoing an `app_settings` column value. Same containment
  as everywhere else in this section: in-memory, capped at 500 entries,
  and only visible via the Diagnostics Hub.

- **A provider's error text can quote the key it refused**, and it
  outlives the call: it is logged, shown, and saved in the story, as a
  failure entry's `systemFailure.detail`, the classifier's last error, or
  the state report of a reply whose fallback classifier failed.
  `describeProviderError` and `recognizeOverflow`
  (`lib/ai/transport/classify-provider-error.ts`) build that text for
  every generation and embed call, and pass it through
  `redactEscapedSecretsInText`, which finds a secret under JSON's escapes
  too, with the other limits above and the one on a custom header's short
  value ([Header redaction](#header-redaction)). A refusal's body, or a reply in a shape the SDK doesn't
  know, is quoted when it holds no message of its own, up to 500
  characters: redacted before the cut, which could leave half a key.
  What kind of failure it was is read from the raw error. A catalog
  fetch and `Test` keep a failure's kind and status, and none of its
  text.
- Prompt bodies (assembled story context, entity descriptions,
  retrieval results) live in RAM only. Vaporize on app quit.
- `probe_captures` remains the only diagnostic data that touches
  disk. A payload is retrieval-state JSON in a gzip, which holds story
  text (the pools' rendered rows, the queries, the scan text with the
  latest entries' prose) but never an assembled prompt. That text is
  readable in the file as it stands in a deep capture, whose gzip is
  uncompressed, as are the action's first words in every capture's
  `summary` column. A failed capture's `failure_detail`, in both, is
  error text, a provider's included, redacted as
  [`probe.md → Failed captures`](./memory/probe.md#failed-captures)
  says: a key under six characters survives in it outside a URL.
- **A file shared from a phone** (a capture's export, or any `.avts`
  file) also leaves a copy in the app's own cache, which stays after
  the share, whatever becomes of the capture or the story, until the
  next share or the next start of the app. It isn't removed as the share
  sheet closes, since the receiving app may not have read it by then.
  Other apps can't read it there.

**A probe capture's export** saves its payload whole, story text
included, to a file of the user's
([`memory-probe.md → Export format`](./ui/screens/memory-probe/memory-probe.md#export-format)).
A confirm says first what the file holds. Nothing more is redacted on the
way out: a payload holds no request header, and a failed capture's
`failure_detail` was redacted as it was captured, with the limit above.

**Outstanding concern** — the ring buffers' export to a JSON file, still
[parked](./parked.md#observability--manual-export-to-json-file), WILL
persist whatever the user chooses to export, with the sensitivity that
implies. That feature's own design pass owns the redaction policy (API
keys auto-stripped from headers; prompt bodies opt-in or
auto-truncated).

## Telemetry boundary

**No external reporting.** Purely local. The diagnostics layer
does not phone home, does not submit crash reports to third
parties, does not ship telemetry. The user's diagnostic data
stays on their device. This matches the local data strategy
(see [`tech-stack.md`](./tech-stack.md)).

## Performance budget

"Should be undetectable" rather than "fastest possible."

- `logger.<level>(...)` — ~10–50 µs per call.
- `httpCallSink.beginCall` / `completeCall` — ~50–200 µs each,
  dominated by structured clone of request/response bodies.
- `turnCaptureSink.appendPhaseEvent` — ~10–50 µs.
- Memory probe — ~14 ms for a light capture and ~67 ms for a deep
  one, which is asked for turn by turn
  ([`probe.md → Capture cost`](./memory/probe.md#capture-cost)).

The ring buffers are bounded arrays (500 log entries, 500 calls and
100 captures), and every write replaces its buffer with a new array:
a copy bounded by the cap, with no head-pointer rotation. A call's
begin and completion also sum the rows' byte estimates, and a full
buffer or an exceeded ceiling adds one pass over the rows to order them
by tier. Zustand selector-based subscribers re-render only when their
slice changes. A write to the slice an open hub tab lists renders the
list and the rows that changed, since rows are memoized. A search typed
in the Call log also scans the held calls' URLs and request bodies
again on each write, so that cost grows with the buffer.

**Master gate OFF → all sinks no-op at function entry**, except the
`ALWAYS_RECORDED` kinds, which write their store entry and their
console line ([Console mirroring](#console-mirroring)). A rejection
loop (e.g. inside a poll) could in principle push a steady stream
through this path — each push the same copy, bounded by the same
500-entry cap as everything else, just not gate-suppressed.

## Memory ceiling

Worst-case estimates at default caps (500 HTTP rows + explicit
retained-body byte ceiling):

| Slice          | Cap                                       | Per-entry typical               | Worst-case total                         |
| -------------- | ----------------------------------------- | ------------------------------- | ---------------------------------------- |
| `httpCalls`    | 500 rows + 50 MiB desktop / 20 MiB native | ~0.5 KB metadata + ~50–150 KB   | **~50.5 MiB** desktop / **~20.5 MiB** RN |
| `turnCaptures` | 100                                       | ~10 KB (phase events + summary) | **~1 MiB**                               |
| `logEntries`   | 500                                       | ~1 KB (level + kind + fields)   | **~0.5 MiB**                             |
| **Total**      |                                           |                                 | **~52 MiB** desktop / **~22 MiB** mobile |

The total leaves out what the Call log derives from resident bodies
and keeps per row: a lowercased copy of the URL and request body of
each row a search has read, and the parsed JSON bodies of each row
that has been opened. Neither counts toward the byte ceiling, and
each is released with its row object. Each hub under another screen
keeps the rows it last drew until it shows again or closes, evicted ones
and their bodies included, so `httpCalls` can stand at twice its ceiling
meanwhile, or more with two such hubs.

Under long-context workloads (e.g. 200K context windows or multi-part
chapter closes at `CLOSE_TASK_STEP_BUDGET = 64`), individual request
bodies can reach 200+ KB; body-only eviction strips oldest bodies past
the byte ceiling while keeping all 500 call rows' metadata inspectable.
The single newest/just-completed call is never stripped, so a single
oversized request stays inspectable until a subsequent call arrives.

## Cross-platform

- **Electron renderer:** Zustand store lives in the renderer.
  All v1 outbound LLM HTTP and pipelines originate renderer-side (AI
  SDK, pipeline orchestrator), so `httpCallSink` and `turnCaptureSink`
  stay renderer-only with no IPC. Structured `logger` emissions from
  Electron main cross IPC via the contract below.
- **React Native:** the app's own JS context is single, and the
  Zustand store works identically there — but the reader document
  renders inside a second, isolated JS realm on native only (a
  WebView; see
  [`ui/patterns/reader-document.md`](./ui/patterns/reader-document.md)),
  and `lib/boot/rejection-handler.ts` forks by platform (DOM
  `unhandledrejection` / `rejectionhandled` vs Hermes's
  `enablePromiseRejectionTracker`) to reach the realm this store
  lives in — the WebView's own rejections aren't covered.
- **Multi-window on Electron:** each window is its own renderer
  with its own diagnostics store. State is window-local; window
  A doesn't see window B's renderer calls. Live main-process log
  emissions broadcast to all currently subscribed windows (main owns
  the shared SQLite + embedder process); a cross-window renderer
  aggregator remains parked in
  [`parked.md`](./parked.md#observability--cross-window-aggregator-on-electron).

### Main-process emit (Electron)

Electron main owns SQLite (`node:sqlite` + `sqlite-vec`), the local
ONNX embedder (`transformers.js`), embedder file downloads, and the
`app://bundle` protocol handler. It cannot write to the renderer's
Zustand store directly and holds neither the hydrated settings nor
`knownSecrets`; of `app_settings` it reads the UI language alone, once
at launch. Main-process structured logs cross into the renderer's
`diagnosticsStore.logEntries` over `window.native`, keeping gating and
secret redaction single-sourced in `lib/diagnostics`.

#### Wire shape and `window.native` bridge

Extends `NATIVE_CHANNELS` (`electron/native/channels.ts`) and
`NativeApi` (`electron/native/types.ts` + `types/native.d.ts`):

```ts
export type MainLogLevel = 'debug' | 'warn' | 'error'

export type MainLogRecord = {
  level: MainLogLevel
  kind: string // '<subsystem>.<event_name>'; validated on renderer ingest
  fields: Record<string, unknown> // clone-safe plain values
  emittedAt: number // ms epoch stamped in main at emission time
}
```

- **Channels:** `subscribeMainLogs` (`'native:subscribe-main-logs'`),
  `unsubscribeMainLogs` (`'native:unsubscribe-main-logs'`), and
  `mainLog` (`'native:main-log'`).
- **Preload method:** `onMainLog(cb: (record: MainLogRecord) => void): () => void`
  (matching `onCloseRequested` / `onReloadRequested`). Preload registers
  `ipcRenderer.on(NATIVE_CHANNELS.mainLog, listener)` synchronously,
  ref-counts active listeners in the preload, and sends
  `subscribeMainLogs` on `0 → 1` and `unsubscribeMainLogs` on `1 → 0`.
  Each returned unsubscribe closure carries an idempotent `active` guard
  so double-unsubscribing cannot double-decrement the counter.
- **Single-channel FIFO drain handshake:** On `subscribeMainLogs`, main
  registers `event.sender`, atomically splices its pre-attach buffer,
  and sends every drained record immediately over the same `mainLog`
  channel before returning to the event loop. Live records use the same
  channel, so drained and live emissions stay strictly FIFO, with no
  `invoke`-Promise race and no duplicates. A record can still be lost
  while a page is going away
  ([Main-process emitter](#main-process-emitter-and-pre-attach-buffer)).
- **Cross-tsconfig sync guard:** Because `electron/tsconfig.json`
  compiles separately (`rootDir: "."`, no path aliases),
  `electron/native/bridge-sync.test.ts` asserts full-file containment
  of `electron/native/types.ts` inside `types/native.d.ts` (matching
  `lib/embedder/bridge-contract.test.ts`), and nothing else: a file
  under `electron/` can't import `lib/`. The subsystems check is
  `lib/diagnostics/kinds.test.ts`'s, which imports the emitter: every
  member of `MAIN_LOG_SUBSYSTEMS`, the exported tuple
  `MainLogSubsystem` derives from, is in `LOG_SUBSYSTEMS`, and every
  kind main mirrors to its console (`MAIN_MIRRORED_KINDS`) is in
  `ALWAYS_RECORDED`.

#### Main-process emitter and pre-attach buffer

`electron/observability/logger.ts` exposes `mainLog.{error,warn,debug}`
(typed against `MainLogSubsystem`, derived from the exported tuple
`MAIN_LOG_SUBSYSTEMS = ['app', 'bootstrap', 'embedder']`) plus
`subscribeMainLogs` / `unsubscribeMainLogs`. It imports nothing from
`electron` at runtime and takes its senders as parameters, so the unit
project tests it with fakes:

- **Clone-safe & never-throwing:** Before buffering or sending, `fields`
  is recursively normalized into HTML Structured Clone-safe plain values
  (depth cap 6, cycle guard `'[Circular]'`, `Error` → `{ name, message,
stack }`, functions/symbols/bigints stringified). Sanitization and
  each per-window `sender.send(...)` are wrapped in `try/catch` so
  `mainLog` never throws (preventing recursive rejection loops).
- **Pre-attach buffer (`MAIN_LOG_BUFFER_CAP = 100`, FIFO):** While no
  renderer is subscribed (boot before mount, full reload, crash, or
  macOS windowless state), records append to a bounded FIFO buffer
  (oldest drops at cap). Main drains whatever the buffer holds to
  whichever window subscribes, spliced and sent before the subscribe
  returns, so drained and live records stay in order; a window that
  subscribes while the buffer is empty gets live records only. Once
  every subscriber is gone, records buffer again and the next
  subscriber gets them first. There is no once-only flag: a drain that
  ran once would strand every record buffered after a reload. A record
  is undelivered to a sender that is destroyed or crashed
  (`isCrashed()`: a `send` to a crashed page returns normally, so only
  the check sees it), or whose send throws. A drain stops at the first
  undelivered record, and the unsent records go back to the front of
  the buffer in order. If no subscriber in a live send pass takes a
  record (`delivered === 0`), it falls back to the pre-attach buffer,
  still within the cap.
- **Subscriber lifecycle:** Stored in `Map<MainLogSender, () => void>`
  with teardown callbacks detaching on explicit unsubscribe,
  `destroyed`, `render-process-gone`, and committed main-frame
  `did-navigate` (matching `windowGuards` in `electron/main.ts` — Expo
  Router transitions raise `did-navigate-in-page` and keep the
  subscription, while full reloads re-arm the buffer until the new
  renderer re-subscribes). A repeat subscribe from the same window
  replaces its subscription. Two gaps lose records in a shipped build,
  both before main can know. Between a reload being asked for and its
  committed `did-navigate`, a record goes to the old page, and goes with
  that page's in-memory log. Between a renderer crash and
  `render-process-gone`, a record raised is lost. In dev there is a
  third: a reload while Metro is down raises `did-fail-load` and no
  `did-navigate`, so records go to the error page until a reload
  succeeds. With no other window subscribed, a record raised after the
  teardown event reaches the next subscriber exactly once, within the
  cap. The buffer goes with the process, so a record raised after the
  last window closes is lost when the app quits. Each time the two
  mirrored kinds still reach Node's console, and a gated record is
  gone.
- **Console mirroring in main:** Only `ALWAYS_RECORDED` kinds
  (`app.unhandled_rejection`, `app.rejection_handled_late`) mirror
  unconditionally to Node `console.<level>`. Gated main logs do not
  print to Node's console directly; they mirror in renderer DevTools
  when the master gate is on. Boot-fatal `app.whenReady().then(boot).catch`
  exits via `reportBootFailure` before any window exists and keeps its
  direct `console.error`; the exit runs even when the dialog throws, so
  the windowless process never keeps the single-instance lock.

#### Main-process unhandled-rejection handler

`electron/observability/rejection-handler.ts` registers
`process.on('unhandledRejection')` and `process.on('rejectionHandled')`
once at startup in `electron/main.ts`, immediately after
`requestSingleInstanceLock()` confirms the primary instance and before
`app.whenReady().then(boot)` runs `initDb()` or `createWindow()`:

- **Ids and formatting:** Mints `'main:<n>'` ids stored in
  `WeakMap<Promise<unknown>, string>` so `app.rejection_handled_late`
  unambiguously retracts its `app.unhandled_rejection` without colliding
  with renderer numeric ids. Uses the same defensive extraction ladder
  and `'<unreportable rejection reason>'` fallback as
  `lib/boot/rejection-handler.ts`.
- **What it replaces:** With no handler, Electron's main doesn't throw
  or exit on an unhandled rejection: it prints an
  `UnhandledPromiseRejectionWarning` and sets `process.exitCode` to 1.
  Registering one ends both, so the mirrored record is what Node's
  console gets. A second instance quits without registering and keeps
  the default.
- **Raising one by hand:** `--aventuras-raise-main-rejection` on the
  command line, in any build, raises one rejection right after the
  handler registers, before any window exists. Nothing in the UI
  reaches it.
- **No `uncaughtException` hook:** Synchronous uncaught throws stay on
  Electron's default fatal error dialog / exit.
- **IPC boundary:** Catches detached/unawaited promises inside main
  (e.g., `void shell.openExternal`, `ipcMain.on` async callbacks,
  background runtime/stream callbacks, boot promises). Rejections
  returned directly from `ipcMain.handle` (`db:transaction`,
  `embedder:embed`, etc.) are caught by Electron's IPC layer and rejected
  on the renderer's `ipcRenderer.invoke` Promise, where the renderer
  caller or renderer rejection handler owns them.

#### Renderer ingestion and boot subscription

- **`LOG_SUBSYSTEMS` and `ingestMainLog`:** `lib/diagnostics/kinds.ts`
  materializes `LOG_SUBSYSTEMS` as a runtime `const` tuple deriving
  `LogSubsystem`. `lib/diagnostics/core/ingest-main-log.ts` exports
  `ingestMainLog(record: MainLogRecord)` (re-exported from
  `lib/diagnostics/index.ts`), writing through `core/logger.ts`'s
  internal `emit`, which takes an optional `emittedAt?: number`, and
  sharing its gate predicate and `ALWAYS_RECORDED`. It sits beside the
  logger, not in it: its scrub imports `redactSecretsInText` from
  `sinks/http-redaction.ts`, which imports the logger, so inside
  `logger.ts` it would close an import cycle:
  1. Validates `level` (fallback `'error'`) and checks `record.kind`'s
     subsystem prefix against `LOG_SUBSYSTEMS`; an invalid kind warns in
     dev and coerces to `'app.main_log_invalid_kind'` with `rawKind` in
     `fields`.
  2. Evaluates the renderer gate (`isDiagnosticsEnabled() ||
ALWAYS_RECORDED.has(kind)`, plus `isDiagnosticsDebugEnabled()` for
     `debug`) **before** walking `fields`.
  3. Recursively scrubs string leaves in `fields` via
     `redactSecretsInText` (guarded per leaf with
     `'<unreportable rejection reason>'` fallback, tolerating non-record
     `fields` defensively).
  4. Stamps `process: 'main'` last, preserves `record.emittedAt` when
     finite (falling back to `Date.now()`), mints `generateId('log')`,
     pushes to `diagnosticsStore.logEntries`, and mirrors to renderer
     DevTools `console.<level>`.
- **Hydrated boot subscription (`lib/boot/main-log-bridge.ts`):**
  `subscribeMainProcessLogs()` probes `window.native?.onMainLog` (no-op
  on Android/iOS/plain web) and is mounted in `app/_layout.tsx` once
  `phase !== 'loading'`, in `RootLayout`'s own effect keyed on that
  boolean, above the tree a language pick remounts — after
  `runBootstrap()` has run both `ensureDiagnosticsGate()` and
  `rehydrateAppSettings()` (which adds the stored keys to
  `knownSecrets`). In `ready`, drained boot records thus evaluate
  against the hydrated gate and populated secret list. In
  `config-corrupt` the settings never loaded and the gate reads its
  defaults: in a release build a gated main record drained then is
  dropped, and an always-recorded one lands. In dev,
  `isDevDiagnosticsForced()` keeps the master gate on, so only a `debug`
  record drops.
- **Diagnostics Hub (Tab 4 — Logs):** No new columns, filter chips, or
  subsystem entries. Main-process records order reverse-chronologically by
  `emittedAt`, show `—` in the `actionId` column, and identify their
  origin via `process: "main"` (plus `id: "main:<n>"` on rejections) in
  the desktop/tablet fields preview and the expanded `JSONBlock` / phone
  Sheet. Master toggle OFF clears them alongside renderer logs via
  `clearBuffers()`.

## Test harness

Sinks are pure singletons in the renderer's diagnostics store
module. Unit-testable in isolation by importing the module,
calling sink methods, asserting on store state. No mocking
infrastructure required. Integration tests of "subsystem X emits
the right log kinds" sit naturally alongside that subsystem's
tests, not in a centralized observability test suite.

## What this doc does not cover

- The Diagnostics Hub UI itself —
  [`ui/screens/diagnostics/diagnostics.md`](./ui/screens/diagnostics/diagnostics.md).
- Memory probe's persistent capture model + simulator —
  [`memory/probe.md`](./memory/probe.md).
- Per-tab body specs — in
  [`diagnostics.md`](./ui/screens/diagnostics/diagnostics.md), per tab.
