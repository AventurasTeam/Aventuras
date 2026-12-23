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
  - 2026-12-20, the 2026-12-20 triage pass: whole-project runs abort
    with the many-core signature
    ([parked](../parked.md#the-storybook-project-aborts-on-many-core-machines)),
    and six-chunk runs localised the two real story regressions that
    pass met, so the trigger did not fire. The same pass made a nested
    `ThemeProvider` and `DensityProvider` hand `data-theme`, `.dark` and
    `data-density` back to their parent on unmount. A leftover
    `data-density` on `<body>` is the residual state the 2026-08-24
    observation named, so a serial run may behave differently now; it
    was not re-run serially.

  **Revisit trigger.** A browser-project regression that a parallel run
  cannot localise. That is the moment the missing debugging move costs
  something, and the moment a fourth serial run is worth what it takes
  to get. Held rather than routed in the 2026-09-09 triage pass, which
  did not re-run the suite serially — the evidence above is still as of
  `edce17b8`.

- **A native `Popover` would open behind a Dialog.**
  `components/ui/popover.tsx` raises its overlay to 100 on web only; on
  native it stays at 0, under a Dialog's 50, as the native `Select` did
  before Slice 7.8 gave its layer 60. No Popover opens inside a Dialog
  today. Found at Slice 7.8's review (2026-12-07). **Settled by** the
  same native layer as `Select`'s. Held by the 2026-12-20 triage pass, because the settle as written regresses: an AlertDialog opened from an open Popover lifts itself above it on web only (`AlertDialogContent`'s `aboveOpenPopover && Platform.OS === 'web'`, used by `BranchDeleteConfirm`), so giving the native Popover the Select's layer would paint the branch navigator's Popover over the delete confirm on a native tablet. **Revisit trigger.** The first Popover opened inside a Dialog: lift the Popover and `SearchableOverlayList`'s native popover together, drop the web gate on the lift, and check it on a device.

- **`Clear model cache` did not take on Android.** In Slice 7.12's
  Android check (2026-12-17, the slot's AVD, debug APK) a
  `Clear model cache` tap left the pulled device database with the
  provider's `cachedModels` still holding `embeddingDim 768`, so the
  implementer emptied them by editing the database. Unexplained: a
  missed tap, a failed write, or a rewrite after the clear. Not
  reproduced. **Settled by** repeating the tap on a device and reading
  the row after it. Held by the 2026-12-20 triage pass: `clearModelCache` reads correctly, expo-sqlite sets no WAL journal (so a pulled file misses nothing), and any probe after the clear re-records the dimension by design, Slice 7.12's run-time probe and a switch target's probe among them. **Revisit trigger.** The next Android check that touches providers: tap the clear with no story or dialog open, then pull the row.

- **The mock's `/models` route answers NanoGPT's key check.**
  `catalogBody` in `e2e/harness/mock-llm.ts` serves any `GET` ending
  `/models`, NanoGPT's key-check route `/personalized/v1/models`
  included, so a NanoGPT `Test` at the mock always passes its key
  check. No spec hits it today. Found at Slice 7.13's harness work
  (2026-12-18). **Settled by** the first spec that drives NanoGPT
  through the mock, answering that route as the provider does. Narrower than stated: until a spec opts into a catalog the route answers 404, as every non-chat path does, so today a NanoGPT `Test` at the mock fails its key check. Held by the 2026-12-20 triage pass, with the settle above as its revisit trigger.

- **`electron/bundle-path.test.ts` leaves a temp folder behind on every
  run.** Its `beforeAll` (`:13`) makes an `aventuras-bundle-path-*`
  folder under the system temp directory, and nothing removes it; 627
  had built up on one machine. Found at Slice 7b.1's review
  (2026-12-23). **Settled by** an `afterAll` that removes the folder.

- **Four model-card test titles read "answered NaN".** The status table
  in `lib/embedder/download/model-card.test.ts` titles its cases with
  `%i` (`:335`), which takes the row's target column, not its status, so
  the four titles show `NaN` and the two metadata cases share one name.
  Found at Slice 7b.1's review (2026-12-23). **Settled by** a title
  that names the status column (`%s` for each column, or `$status`).

- **A raw key in a valid URL's path stays readable in the call log.**
  `beginCall` stores a URL that parses through `redactUrl` alone
  (`safeRedactUrl`, `lib/diagnostics/sinks/http-call-sink.ts`), which
  checks the query, the userinfo and the fragment. So
  `https://gw.example/<key>/v1` keeps its key in the row's `url`, while
  the same row's `error`, and a URL that doesn't parse, also get the
  substring pass and show `***`. `provider.narrative_stream_failed`
  logs a bare `redactUrl` too (`lib/pipeline/definitions/per-turn.ts`).
  It takes a user typing the key into the endpoint's path, which the
  endpoint fields accept. Canon disagrees with itself: Header
  redaction's "Net effect" says keys never reach the store, and Privacy
  says the URL pass never touches a path. Older than Slice 7b.1, whose
  review found it (2026-12-23). **Settled by** running the substring
  pass on every stored URL, which also blanks a host that equals a short
  conventional key (`http://ollama:11434` with the key `ollama`), or by
  stating the limit in "Net effect".

- **A model's license tag can point the attested text at another
  repo.** `fetchStandardLicenseText`
  (`lib/embedder/download/model-card.ts`) puts the card's `license` tag
  into the license dataset's URL unescaped, so
  `license: ../../../../../../acme/repo/raw/main/mit` fetches that repo's
  file and the install dialog shows it as the model's standard license.
  Hugging Face's own card validator refuses such a tag, so no such model
  is known. Older than Slice 7b.1, whose review reproduced it with a
  stubbed fetch (2026-12-23). **Settled by** treating a tag that isn't a
  plain slug as having no standard text.

- **A closed stderr can turn a line main prints into a crash dialog.**
  When desktop main's stderr is a pipe whose reader has gone, a
  `console` call doesn't throw: the `EPIPE` arrives later as an uncaught
  exception, and Electron shows "A JavaScript error occurred in the main
  process". Reproduced on Electron 41.2.2 with a plain `console.warn`,
  so it is older than main's log, which prints only unhandled rejections
  and late handlings. Found at Slice 7b.1's review (2026-12-23).
  **Settled by** an `error` listener on main's `process.stdout` and
  `process.stderr`, after checking that it keeps the dialog away.

- **Six older lines in `observability.md` don't match the code.** Found
  at Slice 7b.1's review (2026-12-23). **Settled by** correcting each:
  - Substrate says captures cross-reference call and log ids and evict
    FIFO; "No explicit cross-slice linking" and Eviction say otherwise.
  - "Why not event-bus-driven" names `httpCallSink.record(...)`, which
    doesn't exist.
  - Ingress says `turnCaptureSink` holds classifier output.
  - Kind namespace puts the union in `types/diagnostics.ts`; it lives in
    `lib/diagnostics/kinds.ts`.
  - Store ownership names `lib/stores/domain/app-settings`; the path is
    `lib/stores/app-settings`.
  - Gating model and Performance budget call the `ALWAYS_RECORDED`
    bypass a store write; Console mirroring says it covers the console
    too.

- **Three repeats around the capture engine are left in place.** Found by
  the simplify pass at Slice 7b.1's review (2026-12-23); none is a
  defect. **Settled by** folding each in when its file is next edited, or
  dropping it:
  - `lib/ai/transport/fetch.ts` builds the `completeCall` payload six
    times. The order of the calls around each matters.
  - `chained-and-parallel`, `orchestrator.happy` and
    `orchestrator-hardening` (`lib/pipeline/__tests__/`) look a capture
    up by hand where `captureOf` in `turn-capture.ts` would do.
  - `fetch.test.ts` and `timeout-name.test.ts` (`lib/ai/transport/`)
    each fake a fetch that never answers.

- **Two turn tests mock a module that doesn't exist.**
  `lib/actions/turns/submit-turn.test.ts` and `regenerate-turn.test.ts`
  mock `'../embedder-swap/engine'`, which from `lib/actions/turns/`
  resolves to `lib/actions/embedder-swap/engine`; there is no such
  file, so the mock (`startSwap` resolving `'completed'`) does
  nothing and both suites pass without it. Found at Slice 7b.2's
  planning (2026-12-23). **Settled by** pointing the mock at the real
  module (`@/lib/embedder-swap`'s engine) or deleting it, whichever
  the suites' swap cases need.

- **A deep probe replay loses keyword hits on a capture taken with
  `kwBoost` 0.** `replayType` rebuilds a row's keyword hits from
  `kw_boost_value > 0` (`lib/probe/replay.ts`), so under a captured
  `kwBoost` of 0 every hit reads as none, and a simulated `kwBoost`
  edit comes back marked faithful but wrong. Unreachable while every
  capture records the frozen `RANKER_DEFAULTS` (`kwBoost` 0.1), and
  `assertRankerParams` accepts 0. Found at Slice 7b.2's planning
  (2026-12-23). **Settled by** storing a hit flag per row, or marking
  a `kwBoost` edit not exact when the captured value is 0, once the
  ranker's constants become tunable
  ([parked → Tier-2](../parked.md#tier-2-retrieval-ranker-knob-tuning-surface)).

- **Small gaps beside the probe and the retrieval pass.** Found at Slice
  7b.2's reviews (2026-12-23); none is a defect a user meets today.
  **Settled by** folding each in when its file is next edited, or dropping
  it:
  - `classifyEmbedderFailure` (`lib/retrieval/sync.ts`) reads a thrown
    value with `String(error)`, so a thrown plain object is captured and
    logged as `[object Object]`. `messageOf` (`lib/thrown.ts`) spells it
    out.
  - `rankPerType` (`lib/retrieval/ranker.ts`) reports `tokensUsed` above
    the budget when keyword seats overspend it, and no test holds that:
    clamping it there passes every suite.
  - `docs/observability.md`'s emission inventory leaves out seven
    `retrieval.*` kinds: `capture_skipped`, `status_refresh_failed`,
    `status_sink_failed`, `type_seated_nothing`, `candidate_too_large`,
    `bump_dispatch` and `duplicate_entry_positions`. Its Settings fields bullet for `enabled` says
    every sink is a no-op when it is off, which a development build
    contradicts; a later paragraph has it right.
  - The simulator still trusts some of what a pool row holds. A deep
    replay without `pin_signal`, `chapters_old`, `chapter_boost_applied`
    or `kw_boost_value`, or with one row's `sims` value nulled, selects
    differently and says so nowhere, and a null `common_knowledge` passes
    where a missing one is refused. A repeated `target_id`, or a keyword
    seat that is also a pool row, comes back as a faithful wrong
    selection. A lost `drop_reason` or score reads as a change. Only a
    writer bug can store such a row, since a read checks the blob's
    checksum. Closing it takes a schema for the pool rows.
  - The type of a pool row lets its outcome fields disagree: `selected`,
    `drop_reason`, `mmr_rank`, `mmr_score`, `tokens_estimated` and
    `display_text` move together in the ranker and not in
    `CaptureCandidate` (`lib/db/probe-capture-types.ts`), and
    `pools[type]` isn't tied to its row kind.
  - `memory.probe_capture_write_failed` (`lib/probe/writer.ts`) logs an
    encode fault as "could not be encoded" without its cause, which
    alone tells an unserializable payload from one too large to
    compress, and carries no `actionId`. The dev route prints a corrupt
    row's message without its cause too.
  - `runRetrieval`'s `onRowsSynced` catch (`lib/retrieval/run.ts`) reads
    a thrown value with `String(error)`, which can itself throw and then
    replaces the embed failure it guards. The app's own sink catches
    first. In the same file, `RetrievalFailure.staleCount`'s comment
    names a dirty-set read that fails as a null case; that read throws
    instead.
  - Two comments are wrong: `CaptureKeywordInjection`'s ("these never
    reached the ranker", which a cut row that also ranked did), and
    `lib/probe/writer.test.ts`'s "the failure banner in Story Settings
    counts", which no code does yet.

- **Repeated helpers in the probe's and the ranker's tests.** Left by the
  simplify pass over Slice 7b.2 (2026-12-23); no test is wrong.
  **Settled by** folding each when its file is next edited:
  - `simulate.test.ts` holds `keywordView` and `boostView`, one function
    twice, and shares `fixtureNamed` with `sim-fixtures.test.ts`.
  - Five test files build an empty `NO_VIEWS`, whose home is `lib/world`.
  - The ranker, parity, payload and sim-fixtures tests each keep their own
    candidate builders.
  - `CaptureRow` (`lib/probe/replay.ts`) and `PoolRow` (`parity.test.ts`)
    are both `CaptureCandidate`, `ALL_TYPES` in `payload.test.ts` is
    `RETRIEVAL_TYPES`, and a ternary in `per-turn-retrieval.ts` spells out
    `TYPE_OF_KIND`.
  - `e2e/harness/db.ts` reads the latest capture with two near-identical
    queries.

- **A provider key echoed in an embed error is stored raw in the story.**
  When a gateway answers an embed call with an error that quotes the key,
  the probe capture redacts it, and the same text goes unredacted into
  the phase's failure: `pipeline.phase_failed` logs it
  (`lib/pipeline/runtime/orchestrator.ts`), and `toSystemFailureMeta`
  (`lib/actions/story-entries/system-entry.ts`) saves it as the failure
  entry's `systemFailure.detail`, on disk. Reproduced with a mocked 401
  through `embedViaProvider` at Slice 7b.2's review (2026-12-23); older
  than the slice. The narrative path reads the same way and wasn't run.
  `docs/observability.md`'s "Net effect" says keys never reach the store.
  **Settled by** redacting in `describeProviderError`
  (`lib/ai/transport/classify-provider-error.ts`), which every provider
  failure's text passes through, or where the pipeline builds its error.

- **A failed database read is reported as its SQL, without the reason.**
  Drizzle's desktop driver wraps a failed query in `DrizzleQueryError`,
  whose message is the statement and its parameters; "database is
  locked" is only in its `cause`. `messageOf` (`lib/thrown.ts`) reads the
  message alone, so the run's error, `pipeline.phase_exception` and every
  other log field built with it never say why; neither does
  `retrieval.status_refresh_failed`, which copies the idiom. The probe's
  capture unwraps it for itself. Found at Slice 7b.2's review (2026-12-23); older
  than the slice. **Settled by** unwrapping it in `messageOf`, which
  changes the text the crash-recovery screen shows (its story expects
  "Failed query"), or at the database boundary.

- **Line references that Slice 7b.2 moved, in slices not built yet.** Its
  code shifted lines that these docs cite: 7b.4, 7b.5, 7b.6 and
  Milestone 7b's C4 (`system.table.ts:90-94` is now 93-97), 7c.1
  (`lib/db/index.ts:180`), 7c.4 and 7c.8
  (`generation-context.test.ts:239`), and 7c.8 and Milestone 7c
  (`lib/retrieval/run.ts`, `source-rows.ts` and
  `per-turn-retrieval.ts`, about 20 lines on in the first two and about
  120 in the third). Found at Slice 7b.2's review (2026-12-23).
  **Settled by** each slice's planning, which reads the cited code anyway:
  replace the number with the symbol's name.
