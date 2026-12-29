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
  - 2026-12-25, CI on Slice 7b.5's second pull request (#925, run
    51813085628, `2b3522ede`): the job went red with no failed test.
    `Browser connection was closed while running tests` ended the run at
    `entry-jump-veil.stories.tsx`, after 195 of 210 files and 3,336
    passing tests. The run before it was green, and the same commit
    passed all 210 files in six chunks on a 24-core machine.
  - 2026-12-28 and 2026-12-29, CI again (runs 52399080749 and
    52479970813): the same, after 218 of 237 and 189 of 245 files.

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

- **Three `electron/` test files leave their temp folders behind.**
  `electron/embedder/downloads.test.ts` (`freshDir`, `embedder-dl-*`),
  `electron/embedder/paths.test.ts` (`freshRoot`, `embedders-root-*`)
  and `electron/bundle-path.test.ts` (its `beforeAll`,
  `aventuras-bundle-path-*`) make folders under the system temp
  directory, and none removes them afterwards: `downloads.test.ts`'s
  `afterEach` releases held writes and closes its server, and its
  `rmSync` calls are steps inside cases. On one machine on 2026-12-27,
  after ten days: 84,738, 16,794 and 814 folders in that order, about
  1.1 GB, in a `/tmp` that lives in RAM. Found at Slice 7b.1's review
  (2026-12-23) for `bundle-path.test.ts`, the other two during Slice
  7b.9 (2026-12-27). **Settled by** recording each folder and removing
  it in an `afterEach`, as `electron/embedder/last-test.test.ts:27-37`
  does; `bundle-path.test.ts`, whose one folder comes from its
  `beforeAll`, needs an `afterAll`.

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
  endpoint fields accept. `docs/observability.md`'s "Net effect" states
  the limit. Older than Slice 7b.1, whose review found it (2026-12-23).
  **Settled by** running the substring pass on every stored URL, which
  also blanks a host that equals a short conventional key
  (`http://ollama:11434` with the key `ollama`), or by ruling the stated
  limit enough.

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

- **Five older lines in `observability.md` don't match the code.** Found
  at Slice 7b.1's review (2026-12-23). **Settled by** correcting each:
  - Substrate says captures cross-reference call and log ids and evict
    FIFO; "No explicit cross-slice linking" and Eviction say otherwise.
  - "Why not event-bus-driven" names `httpCallSink.record(...)`, which
    doesn't exist.
  - Ingress says `turnCaptureSink` holds classifier output.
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
  7b.2's reviews (2026-12-23), the last three at Slice 7b.8's
  (2026-12-28); none is a defect a user meets today.
  **Settled by** folding each in when its file is next edited, or dropping
  it:
  - `classifyEmbedderFailure` (`lib/retrieval/sync.ts`) reads a thrown
    value with `String(error)`, so a thrown plain object is captured and
    logged as `[object Object]`. `messageOf` (`lib/thrown.ts`) spells it
    out.
  - `docs/observability.md`'s emission inventory leaves out seven
    `retrieval.*` kinds: `capture_skipped`, `status_refresh_failed`,
    `status_sink_failed`, `type_seated_nothing`, `candidate_too_large`,
    `bump_dispatch` and `duplicate_entry_positions`. Its Settings fields bullet for `enabled` says
    every sink is a no-op when it is off, which a development build
    contradicts; a later paragraph has it right.
  - The simulator still trusts one row's nulled `sims` value. A null is
    also what a query with no vector leaves, on every row of the pool, so
    a deep replay blends that row over its other queries, selects
    differently and says so nowhere. Only a writer bug can store such a
    row, since a read checks the blob's checksum. Closing it takes
    comparing a row's nulls with its pool's.
  - The type of a pool row lets its outcome fields disagree: `selected`,
    `drop_reason`, `mmr_rank`, `mmr_score`, `tokens_estimated` and
    `display_text` move together in the ranker and not in
    `CaptureCandidate` (`lib/db/probe-capture-types.ts`), and
    `pools[type]` isn't tied to its row kind.
  - `runRetrieval`'s `onRowsSynced` catch (`lib/retrieval/run.ts`) reads
    a thrown value with `String(error)`, which can itself throw and then
    replaces the embed failure it guards. The app's own sink catches
    first. In the same file, `RetrievalFailure.staleCount`'s comment
    names a dirty-set read that fails as a null case; that read throws
    instead.
  - `docs/memory/retrieval.md`, under the chapter-match boost's "What it
    costs", prices admission against "a ~108ms pass". It says that figure
    is from the pre-fix bench fixture and to read the share, but the share
    was never taken again: the budget table's total is ~136ms since.
  - The unpacker believes the length a gzip states of itself
    (`decompressPayload`, `lib/probe/compress.ts`): fflate allocates that
    much. A blob cut to an empty 18-byte gzip that names 1 to 2 GB freezes
    the app for 2 to 4 s before it reads as damaged. Only a damaged file
    holds one. Refusing a length over 1,032 times the blob's, which is
    deflate's ceiling, closes it (tried).
  - Two comments are out of date: `vitest.config.ts` says the benches
    assert nothing, which `bench/probe-capture-cost.test.ts` does, and
    `useRowSheet` (`components/diagnostics/row-disclosure.tsx`) lists its
    users without the score table's Sheet.

- **A turn-tree story failed once in CI and is unexplained.**
  `Another Branchs Tree Opens At Its Newest Turn`
  (`components/diagnostics/inspector/turn-tree.stories.tsx`) sets the
  list's `scrollTop` to 900 and read 845 a moment later (run 52479971812,
  2026-12-29, a job of 14 minutes where about 10 is usual). 55 px is five
  rows measured 11 px under the list's estimate of 44, which would be its
  own correction (`components/diagnostics/row-list-anchor.ts`) landing
  after the scroll: a guess. 180 repeats, each on one core, passed at
  `0e074b484`, and so did the story with the page blocked 60 to 400 ms
  round the scroll event. None of the 20 other failed CI runs since 2026-09-27 whose
  logs could be read holds it. The fragile part is the play's middle
  step, which expects 900 right after the scroll, and not what the story
  is about, the change of branch. **Settled by** reading the offset once
  the list has rested, and asserting the change of branch against that.

- **Escape doesn't close a bottom Sheet while one of its text fields has
  the focus, on web.** `components/ui/sheet.tsx` listens for it on
  `document` in the bubble phase, and an RN-Web `TextInput` stops the
  keydown
  ([lesson](lessons-learned/rnweb-textinput-stops-keydown.md)). It holds
  for a bottom Sheet's field that doesn't handle Escape itself, in a narrow
  desktop window: the color picker, the reader's Browse search, the
  wizard's AI assist and the probe's values panel, among others (read in
  the code, not all run). Tapping outside still closes them. Raised by
  CodeRabbit on Slice 7b.10 (2026-12-29). **Settled by** hearing Escape
  from inside a field while a Select or Popover open in the Sheet still
  closes alone: a capture-phase listener runs before that layer can mark
  the press as handled.

- **Typing on a slow Android device silently damages what a person writes**
  in a field of a Sheet, Dialog or Popover, and the damaged text is what is
  saved. **What happens:** letters or spaces go missing ("A dak tale", "the
  oldport town"), now and then words change places, a word typed into the
  middle of a text ends up at its end, and a number can lose or gain
  digits. A model's context window, six deletes and `131072`, once ended as
  `12`; `Save` stored 12 tokens, past which that model's narrative calls
  are refused, and nothing warned.

  **How often** (emulator, taps on Gboard's own keys, 2026-12-29). It hangs
  on the device's speed: at full speed nothing was lost, and on slow cores
  (about half the speed) or a crowded machine much was. No phone was
  measured, so how often a person meets it isn't known. No field of a
  Dialog or a Popover was run.

  | Field, in a bottom Sheet                                    | Gap between keys | Damaged           |
  | ----------------------------------------------------------- | ---------------- | ----------------- |
  | The wizard's AI assist guidance, 32 keys, full speed        | 40, 70 ms        | 0 of 60           |
  | The same, a crowded machine                                 | 40 to 100 ms     | 26 of 80          |
  | The same, four slow cores                                   | 40, 70, 100 ms   | 2, 13 and 7 of 25 |
  | The same, two slow cores                                    | 130, 160 ms      | 6 and 11 of 20    |
  | A model's context window, full speed; four slow cores       | 90 ms            | 0 of 12; 12 of 25 |
  | Control: the wizard's `Genre`, in no layer, four slow cores | 40, 70, 100 ms   | 0 of 65           |

  **Where, by what a person is doing** (the first and the last run, the
  others read in the code, and not all of them):
  - setting a model's context window, an embedding model's input window or
    its sizes (`window-editor.tsx`, `input-window-editor.tsx` and
    `matryoshka-editor.tsx` in `components/app-settings/`, whose draft
    `useRowEditorWrite` holds outside the Sheet or Popover);
  - naming a new branch (`components/reader/branch-create-modal.tsx`, a
    Dialog);
  - typing the address of an OpenAI-compatible provider
    (`components/app-settings/add-provider.tsx`, a Dialog);
  - entering a Hugging Face model id to download an embedder
    (`components/compounds/embedder-download-dialog.tsx`, a Dialog);
  - searching a list, on a phone (a Sheet) or an Android tablet (a
    Popover): the model, entity, placement, entry and calendar pickers,
    the preset browser and the Actions menu
    (`components/ui/searchable-overlay-list.tsx`, whose query
    `useSearchableList` holds outside). The model picker's own custom-id
    field keeps its text inside, so it isn't one;
  - searching the reader's Browse Sheet on a phone (a bottom Sheet; its
    search text lives in `readerRailStore`, which
    `components/reader/rail/reader-browse-chip.tsx` reads outside it);
  - typing a new category for lore, a thread or a happening, on a phone
    (`components/ui/autocomplete.tsx`, a Sheet there; on a tablet its list
    draws inline);
  - writing the guidance or the refinement of the wizard's AI assist
    (`components/wizard/ai-assist.tsx`, a Sheet on a phone, a Dialog on a
    tablet).

  **The cause** (traced): a key that lands before the last one's `value`
  has come through the portal is followed by that older `value`, and
  `useControlledTextSync` (`components/ui/controlled-text-sync.native.ts`)
  pushes it over the newer text, with the caret at its end. The newer one
  follows 15 to 76 ms later at the median, and a key that lands between is
  added to the older text. It needs a field whose state is held outside
  the portal, and each hands its children on a commit late:
  `@gorhom/portal` (a bottom Sheet) and `@rn-primitives/portal` (a Dialog,
  a Popover) each update their host in an effect. A `NumberInput` in such a place has a fault of its own; the
  probe's values panel was the only one and is fixed. The comment over
  `useControlledTextSync` still says that native text is authoritative
  while the field is typed in, which this contradicts, and names
  `@rn-primitives/dialog`'s portal for every Sheet, where a bottom Sheet's
  is gorhom's. Found at Slice 7b.10 (2026-12-29), older than it. **Settled
  by** a sync that doesn't push a `value` the field itself reported
  earlier, or by holding the state of every such field inside its portal;
  either way that comment is corrected.

- **The probe's open settings table leaves a phone little room for a
  type's rows.** It opens in a header that doesn't scroll, up to 192 dp
  (`CAPPED` in
  `components/diagnostics/probe/simulate/settings-line.tsx`). With seven
  or more changes on a 360 dp wide emulator, a type's section keeps 58 dp
  at 640 dp tall, its funnel line and no row; at 720 its filters and the
  table's header, at 800 two rows. With one change it keeps 206 dp at 640.
  Closing the line gives the room back. Measured at Slice 7b.10
  (2026-12-29); the coordinator had ruled the cap. **Settled by** ruling
  it fine, or by a lower cap on phone. A cap of 130 dp was tried: seven
  changes then leave 62 dp more, which at 360 × 640 is the filters and a
  cut header, still no row, and at 720 one row; three of the seven changes
  are in sight in place of five, and one to three changes gain nothing.

- **With the keyboard up, the values Sheet hides why its last input is
  bad.** On a phone, type 2 into `Diversity`, or -0.5 into a light
  capture's `Lowest score`: the border turns red, and the range line under
  it is cut off over some 48 dp of empty Sheet. The diff line that says a
  value can't be used is under the Sheet too, and the Sheet's heading keeps
  the earlier counts, so nothing in sight says why. One swipe brings the
  line up. Seen on the emulator at 411 × 914 and 360 × 640 at Slice
  7b.10's review (2026-12-29). **Settled by** scrolling a bad row's range
  line into view, or by ruling it fine.

- **A very small value reopens marked bad in the probe's values panel.**
  `0.0000001` typed as a decay is in range and is applied. Once the field
  is mounted again, by the phone's Sheet reopening or a switch of the
  hub's tab, it shows `1e-7`, which `NumberInput` can't read back
  (`formatNumber` in `components/compounds/number-input.tsx` writes
  `String(value)`), so the field is marked though the result stands. Found
  in Slice 7b.10. **Settled by** writing such a value without an exponent
  in `formatNumber`.

- **Undo in a number field can bring back text nobody typed, on web and
  desktop.** After the app itself rewrites a field, the browser's own undo
  replays its old steps over the new text. In Story Settings, clear Lore
  budget with Backspace, type `700`, press Discard, click the field and
  press Ctrl+Z three times: it holds `18001800`, as an unsaved change. In
  the probe's values panel `↶` puts the focus back in its field, so Ctrl+Z
  is a natural next key: 1200, Backspaces, `90`, `↶` and Ctrl+Z three times
  end as a budget of `12001200`, tinted and simulated. Typing over a
  selection doesn't do it, and nothing is saved without a Save. The field is
  `components/compounds/number-input.tsx`, and perhaps every controlled one.
  Run with real keys in Chromium at Slice 7b.10's review (2026-12-29);
  Story Settings did the same with `main`'s file. **Settled by** putting
  the app's own text in through `document.execCommand('insertText')`, which
  worked on the one case tried (Ctrl+Z then gave `700`, and the next one
  `1200`), or by ruling it fine.

- **Enter in a `NumberInput` drops the focus to the page, on web.** RN-Web
  blurs a one-line field on Enter unless the press is prevented
  (`handleKeyDown` in its `TextInput`), so a person who confirms a value
  with Enter has the focus on nothing. Tab still goes on to the next field.
  Every `NumberInput` does it, and every other one-line field that doesn't
  prevent it. Run by real keys in the probe's values panel at Slice 7b.10's
  review (2026-12-29), older than it. **Settled by** preventing the default
  in `NumberInput`'s `onKeyPress`, as
  `components/reader/branch-rename-input.tsx` does, or by ruling it fine.

- **A deep edit in the probe blocks the desktop app for about an eighth of
  a second.** Every edit of a deep capture, and `Simulate` on one, took
  124 to 143 ms at the median in Electron and 148 at most, on a capture of
  1,200 rows at 768 dimensions; the bench reads about 87 in Node. 85 % of
  it is the ranker's `cosine` (`lib/retrieval/vector.ts`), which `mmrRank`
  calls for about 69,000 pairs. The 250 ms pause was taken for this cost,
  and typing loses nothing: a key pressed meanwhile waits for that one
  result. Measured at Slice 7b.10 (2026-12-29) and left there by the
  coordinator. **Settled by** ruling it fine, or by one or both of two
  changes, each tried:
  - An edit that needs no vectors, such as a budget, takes the light path
    in `simulateCapture`: 9 to 21 ms. A capture with a damaged vector is
    then called damaged only at the first edit of a weight, a decay or a
    boost, and not at `Simulate`. As tried it fails 56 unit tests, most
    over the mode's label and over captures altered by hand.
  - `mmr.ts` and `vector.ts` prove each vector's length once, not once per
    pair: a diversity edit went from 129 to 91 ms with both changes in.
    It is the ranker every turn runs.

- **A deep edit in the probe still refuses a type whose result needs the
  cost of a cut row.** A deep capture stores a row cut before ranking
  without its text or token cost, so `simulateCapture` refuses a type when
  an edit lifts such a row and it doesn't end `below threshold`. Measured
  at Slice 7b.10 (2026-12-29) over a hand-written story of 41 chapters,
  embedded with the app's MiniLM and brought to the similarity and pins of
  a chapter the app's classifier wrote (every pin at 1): of 672 single
  edits that could move Happenings, 35 refuse it, and 448 did before the
  slice narrowed the rule.
  With a model that finds all texts alike nothing is gained, since nearly
  every kept row then clears the minimum. EmbeddingGemma wasn't measured:
  count the kept rows at or above the minimum in one deep capture of a long
  story on it. Two cases are refused though they need no new field: a row
  whose keyword match the keyword budget cut has its cost in
  `keyword_injections`, and under a budget below the type's own overhead
  any row is too large, whatever it costs. **Settled by** storing the
  cost of cut rows in a deep capture, a change of its format, at about
  15 to 20 ms a capture for 300 rows (worked out from the ranker's cost
  per row, not timed), or by ruling what is left fine.

- **`Simulate` announces nothing when it has no result to show.** On a
  damaged capture, or over a captured budget the ranker can't use, the
  focus moves to `Done` and no live region changes: the damaged words
  (`components/diagnostics/probe/unreadable-capture.tsx`) and the notice
  (`probe-notice.tsx` beside it) are in none. So a screen reader says
  "Done", and the person has to read on to learn that there is no result.
  Once the budget is mended, the first result's line comes with its text
  already in it, which
  [stays silent](lessons-learned/android-flattens-live-regions.md) too.
  Both cases run on web with an observer on every live region, at Slice
  7b.10's review (2026-12-29); no screen reader was tried. **Settled by**
  keeping the diff line's region mounted while a step stands, and giving it
  the notice's or the damage's words.

- **Simulate's types let a few untrue states compile.** None is reachable
  today; each tightening compiled when tried. Found at Slice 7b.10's review
  (2026-12-29). Paths are under `components/diagnostics/probe/` unless they
  start with `lib/`. The three that matter most:
  - `SectionsSimulation` (`sections/capture-sections.tsx:29-33`) takes
    `outcome` and `exactness`, and the second follows from the first. A
    result that refused a type beside `ALL_EXACT` compiles, and its section
    then shows no `✕` and no notice.
  - `ProbeSimulation.draft` (`lib/stores/ui/diagnostics-hub-slots.ts:156`)
    takes all 24 leaves an edit has, while the panel's check covers its 18.
    A bad value in one of the other six is applied, and a sound capture
    reads as damaged. `applied` (`:161`) can be written to as well.
  - `CaptureHeaderView`'s props (`capture-header.tsx:159-172`) let
    `simulating` stand beside `settings`, which draws the settings line in
    simulate. `CaptureHeader`'s `onOpenValues` is optional, so a host that
    forgets it leaves the phone without the panel.

  The rest: `DiffLineProps` wants counts where nothing was compared;
  `DriftRow.key` is any string; `SimulatedCapture` takes `open` and its own
  `simulate`; `ValuesPanel` takes `currentBudgets` and
  `onUseCurrentBudgets`; `LeafSpec.deepOnly` repeats the engine's
  `needsVectors`; `withSimulateLeft` names no capture. **Settled by**
  folding each in when its file is next edited, or dropping it.

- **A group row's chevron shrinks beside a label that wraps.** The `Icon`
  in `components/diagnostics/probe/sections/group-row.tsx` has no
  `shrink-0`. At 320 px, `Held and loose items (2 held · 1 loose)` takes
  two lines and its chevron draws 15.3 px wide instead of 16; a longer
  label took it to 12. Measured in Storybook in Slice 7b.10
  (2026-12-29). **Settled by** `shrink-0` on that icon.

- **The score table cuts one result label in DejaVu Sans,** the default
  sans on some Linux systems. `too large for the budget` measures 143.8 px
  there, and the `result` column (152 px, `WIDTHS` in
  `components/diagnostics/probe/sections/score-columns.ts`) leaves it 136.
  Liberation Sans and Noto Sans fit. Found in Slice 7b.8 (2026-12-27).
  **Settled by** a `result` of 160, which takes 8 px from the name on a
  phone.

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

- **A refusal's header that quotes the key stays readable in the call
  log.** `redactHeaderValue` (`lib/diagnostics/sinks/http-redaction.ts`)
  matches a header's whole value, so a `www-authenticate` whose
  `error_description` names the refused key is stored as it came, while
  the same row's body shows `***`. In memory only, while diagnostics are
  on. Run against the sink at Slice 7b.2's follow-up (2026-12-23); older
  than the slice. `docs/observability.md`'s "Net effect" states the limit.
  **Settled by** running `redactSecretsInText` on a refused response's
  header values, whose six-character floor keeps out the short-key false
  positives exact matching was chosen for, or by ruling the stated limit
  enough.

- **A failed database read is reported as its SQL, without the reason.**
  Drizzle's desktop driver wraps a failed query in `DrizzleQueryError`,
  whose message is the statement and its parameters; "database is
  locked" is only in its `cause`. `messageOf` (`lib/thrown.ts`) reads the
  message alone, so the run's error, `pipeline.phase_exception` and every
  other log field built with it never say why; neither does
  `retrieval.status_refresh_failed`, which copies the idiom. The probe's
  capture unwraps it for itself. The parameters can be large: a page of
  the delta log under a free text that matches 5,000 names logs 244 KB
  per failed read, against 0.3 KB without one. Found at Slice 7b.2's
  review (2026-12-23); older than the slice. **Settled by** unwrapping it in `messageOf`, which
  changes the text the crash-recovery screen shows (its story expects
  "Failed query"), or at the database boundary.

- **Line references that Slice 7b.2 moved, in slices not built yet.** Its
  code shifted lines that these docs cite: 7c.1
  (`lib/db/index.ts:180`), 7c.4 and 7c.8
  (`generation-context.test.ts:239`), and 7c.8 and Milestone 7c
  (`lib/retrieval/run.ts`, `source-rows.ts` and
  `per-turn-retrieval.ts`, about 30 lines on in the first, one in the
  second and about 120 in the third). Found at Slice 7b.2's review
  (2026-12-23).
  **Settled by** each slice's planning, which reads the cited code anyway:
  replace the number with the symbol's name.

- **Change prose: two unresolved refs read alike.** Two different chapter
  ids the host can't resolve read
  `Chapter: Unknown chapter → Unknown chapter`, and two entry ids the
  index doesn't hold read `Unknown entry → Unknown entry`, on World's and
  Plot's History too. The first screen that can show the chapter form is
  the delta log of
  [Slice 7b.5](./milestones/07b-diagnostics-hub-probe/slices/05-delta-log.md).
  The namesake short id covers row refs only
  ([Change prose](../ui/screens/world/world.md#change-prose)). Found
  planning Slice 7b.3 (2026-12-23). **Settled by** ruling whether chapter
  and entry refs take the short id.

- **Change prose: a sideless relationship between namesakes repeats its
  clause.** When both ends share a name, `diffProse` with `side: null`
  reads `Kael's view: …; Kael's view: …` for an update of both views, and
  one `Kael's view: …` for an update of either, with no sign of whose it
  is. The short id works within one clause. No host passes `side: null`
  before
  [Slice 7b.5](./milestones/07b-diagnostics-hub-probe/slices/05-delta-log.md).
  Found planning Slice 7b.3 (2026-12-23). **Settled by** ruling whether
  the viewer labels take the short id.

- **`TagInput` can give two chips one React key.** It keys each chip by
  its text (`key={tag}` in `components/compounds/tag-input.tsx`), so a
  list stored before Slice 7b.3 that holds one term twice renders two
  chips under one key until a save changes the list: with no other change
  the save compares two cleaned lists and writes nothing. New input and
  saves can't store a repeat. Found planning Slice 7b.3 (2026-12-23).
  **Settled by** a key that adds the chip's position.

- **Change prose: names that only look alike take no short id.** The
  namesake rule matches the base label exactly, and names are stored
  trimmed, not cleaned. So a row named "Iron Pact" and one with two spaces
  between the same words, or one name in NFC and one in NFD form, look the
  same with no `(#…)`. A stackable's name has the same gap, and is older:
  a row that held "gold coin" in two spellings reads one as gone and the
  other as added, once a chapter close folds them. Found in Slice 7b.3 and
  its review (2026-12-23). **Settled by** grouping on the cleaned
  label, or storing names clean.

- **Change prose: a row named like a placeholder word reads alike on
  both sides.** A place named "Unknown" gives
  `Parent location: Unknown → Unknown` when it becomes, or stops being,
  the parent of an unplaced place; "Top level" and a faction named "none"
  do the same. So does a name that ends in another row's short id: an item
  named "Silver coin (#a1b2)" added while `item_a1b2`, one of two items
  named "Silver coin", is removed. Found at Slice 7b.3's review and by
  CodeRabbit on it (2026-12-23). **Settled by** a canon ruling on how a
  placeholder or a short id is told from a name.

- **Change prose: a respaced field is dropped beside another clause.** Free
  text compares with its whitespace collapsed, and the field-name summary
  stands in only when no clause renders
  ([Change prose](../ui/screens/world/world.md#change-prose)). Splitting an
  entry's prose into paragraphs also changes its token count, so the row
  reads `Tokens: 11 → 12` and never names Content; in World, respacing a
  description and setting the priority reads `Priority: 0 → 5`. The target
  line still lists the raw path. The first screen to show the entry case is
  the delta log of
  [Slice 7b.5](./milestones/07b-diagnostics-hub-probe/slices/05-delta-log.md).
  Found at Slice 7b.3's review (2026-12-23); the World case is older.
  **Settled by** ruling whether a respaced field gets words of its own, or
  sends the row back to the field-name summary.

- **A tag that differs from another only in case can't be undone.** A save
  and a merge compare tags exactly, so `Brave` beside `brave` is two tags,
  while a reversal matches tags by normalized term (`termLists` in
  `lib/actions/entities/register.ts` and `lib/actions/lore/register.ts`)
  and sees one. Merge a row tagged `brave` into one tagged `Brave` and undo
  it, and the surviving row keeps both; delete one of the two in World and
  undo, and it stays gone. `TagInput` refuses a case twin, so a merge or an
  import is the way in. Found at Slice 7b.3's review (2026-12-23), and
  older. **Settled by** giving tags one rule: the merge and the saves
  de-duplicate them by normalized term, or a reversal matches them exactly.

- **"Combining marks never split" is too strong.**
  [Long text](../ui/screens/world/world.md#long-text--change-prose) says
  the window cut never splits a combining mark, because both sides are
  NFC. NFC composes only marks that have a precomposed form, so a base
  letter with any other mark is still two code points and a cut can fall
  between them. Found in Slice 7b.3 (2026-12-23). **Settled by** wording
  the claim to what NFC gives, or cutting by grapheme.

- **`TagInput`'s `maxTagLength` cuts on raw text and in UTF-16 units.**
  The typed draft is cut before it is cleaned, so doubled spaces use up
  the cap, and a cut can split a surrogate pair. Only the dev route sets
  the prop (`app/dev/tag-input.tsx`), and both are older than Slice 7b.3,
  which found them (2026-12-23). **Settled by** cutting the cleaned text
  by code point when a screen first needs the prop, or dropping the prop.

- **The diff walk's order of held copies is untested.** `heldCopy`
  (`lib/history/diff-walk.ts`) takes the latest delete that holds a
  cascade-removed row; reversing that order fails no test. No way is
  known for two surviving deletes to hold one row. Found at Slice 7b.3's
  review (2026-12-23), and older. **Settled by** a test over two
  hand-written deletes, or dropping the sort.

- **Repeats around change prose and term lists are left in place.** Found
  by the simplify pass at Slice 7b.3's review (2026-12-23); none is a
  defect. **Settled by** folding each in when its file is next edited, or
  dropping it:
  - Five files check for an array of strings by hand:
    `lib/history/diff-prose.ts`, `lib/ai/catalog-rows.ts`,
    `lib/actions/delta/own-write.ts`,
    `lib/row-signals/recently-classified.ts` and the close agent's
    `fields.ts`. One helper needs a home.
  - `commitTyped` in `components/compounds/tag-input.tsx` trims and tests
    for a blank, which `commitOne` already does.
  - Test helpers: `lookup` is in both `diff-prose.test.ts` and
    `diff-prose-walk.test.ts`, `reporting` twice in `diff-prose.test.ts`,
    and an awareness write is built in both `diff-cache.test.ts` and
    `diff-walk.test.ts` (`lib/history/`).

- **The mouse's Back gets past an open popover, and past a dialog its
  press closes.** `useMouseHistoryButtons` asks whether an overlay is
  up at the button's release (`mouseup`).
  `components/ui/popover.tsx` never calls `useRegisteredOverlay`, as the
  dialogs, the sheet, the dropdown `Select` and the searchable list do,
  so Back runs on the screen behind an open popover: the reader's
  chapter popover, the branch navigator, App Settings' row editors. And
  Radix closes a popover, or a dismissable `Dialog`
  (`components/ui/dialog.tsx`), on the `pointerdown` of a press outside
  it, this button's included, so by the release nothing is registered:
  the one press closes the surface and goes back.
  [principles.md → Stack-aware Return](../ui/principles.md#stack-aware-return)
  has Back do nothing while a dialog, sheet or popover is up. An
  `AlertDialog` stays open on an outside press, and
  `e2e/tests/mouse-back.spec.ts` covers only that kind. Found planning
  Slice 7b.9 and widened at its review (2026-12-27), which ran the real
  hook with Radix in jsdom: Back ran for a press outside a popover,
  registered or not, and on a registered dialog's overlay, and did not
  for a press inside a registered popover. Run in the app at that slice's
  closing review (2026-12-28), the same on `main`: one press closes the
  overlay and goes back over the Actions menu, World's category `Select` and
  Plot's `+` menu, pressed inside or outside, and over Plot's import dialog
  pressed outside. Unsaved work still asks. **Settled by**
  registering the popover, which covers a press inside it and keeps the Actions
  menu shut while one is open, and, for a press outside, reading whether an
  overlay was up at the button's press (`pointerdown`, before Radix closes it)
  and applying that at its release. Or by changing the sentence.

- **Two Back presses very close together pop two screens.** On World,
  Plot and Story Settings with an unsaved change, one dialog opens, and
  Discard or Save then lands two screens back: on the library, not the
  reader. Cancel is safe. With real mouse events on Linux it happened
  in 18 of 18 tries at 0 ms apart, 2 of 18 at 15 ms and 0 of 72 at 20 to
  80 ms, so a worn switch may reach it where a hand doesn't. Text typed
  in the reader's composer goes with the reader (read, not run). Each
  press queues a leave and the answer runs them all
  (`components/settings/save-session-core.tsx:321`,
  `hooks/use-row-save-session.ts:299`). Those three routes call
  `router.back()` and ask as the pop is held, so the dialog comes late;
  App Settings and Chapter Timeline ask first, and there only two
  presses in one script task do it. Found walking the five routes in
  Slice 7b.9 (2026-12-27), and present before it. **Settled by** a session
  that answers a repeated leave once, while a window close and a Back
  can still both wait, or by the three routes asking before they pop.
  Slice 7c.1, which reworks Story Settings' save session, is the natural
  place.

- **The `Accordion` root animates layout on web too.**
  `components/ui/accordion.tsx:30` runs its `LinearTransition` on every
  platform, while `:49` limits the item's to native and
  [accordion.md:74](../ui/patterns/accordion.md#web-animation) describes
  the transition for native alone. In a virtual list it squashes the
  drawn row over its neighbours for about 200 ms on a collapse; outside
  one nobody has looked. `accordion.md:81` ("applied on web only") also
  contradicts `:37`. Found in Slice 7b.4 (2026-12-23). **Settled by**
  limiting the root's transition to native, after a look at the web
  accordions that have it, and correcting line 81.

- **The latte `Tag` pairs pass contrast, though canon says not.**
  `docs/ui/patterns/chips.md:189` says catppuccin-latte's `success` and
  `warning` pairs don't clear 4.5:1. Computed from the theme registry
  (`lib/themes/core/registry.ts`) they are 4.91:1 and 6.27:1. Found in
  Slice 7b.4 (2026-12-23). **Settled by** dropping the sentence.

- **The E2E harness keeps its own namespace list.** `NAMESPACES`
  (`e2e/harness/i18n.ts:18`) is a hand-kept copy of the app's `ns` list
  (`lib/i18n/i18n.ts`), and nothing checks that they match:
  `i18n.test.ts` asks for `diagnostics` alone. A locator on a missing
  namespace looks for the key itself, unless it goes through
  `knownCopy`, which throws for one. Found in Slice 7b.4 (2026-12-23).
  **Settled by** a test comparing the two lists, or one shared list.

- **Some labels are never spoken on Android.** React Native flattens a
  `View` that has only a role and a label (`ViewShadowNode.cpp`), so the
  label is lost: `components/reader/branch-navigator.tsx:443` (the
  current-branch check) and `components/compounds/entry-card.tsx:490`
  (the break warning). Read from source, not checked on a device.
  `provider-model-picker.tsx`'s wrappers have a `testID`, which keeps
  them. Found in Slice 7b.4 (2026-12-23). **Settled by** `accessible` or
  `collapsable={false}` on each, as the hub's chip and badge do.

- **Two docs lines disagree with canon or the code.** Found in Slice
  7b.4 (2026-12-23). **Settled by** correcting each:
  - `docs/ui/patterns/README.md:65` cites "the Group C rule", which no
    canon doc defines; the rule is
    [Tab-strip overflow rule](../ui/patterns/tabs.md#tab-strip-overflow-rule).
  - `docs/observability.md` →
    [UI placement](../observability.md#ui-placement) says
    `Open Diagnostics Hub` is reachable from every screen's top bar,
    though the hub's own menu omits it
    (`components/compounds/app-actions-menu.tsx`, `onHub`).

- **An unbadged tab label sits 1 px lower than a badged one.** On
  desktop a badge makes its tab 2 px taller, and `TabsList` aligns tabs
  at the bottom (`items-end`, `components/ui/tabs.tsx:18`), so the label
  centred in the taller tab sits higher: 47 px against 48 px from the
  top, measured in the hub strip's story. Found in Slice 7b.4
  (2026-12-23). **Settled by** a common tab height, or leaving it.

- **A toast's buttons show no keyboard focus.** Its action and its
  dismiss × (`components/ui/toast.tsx:157`, `:174`) sit inside a filled
  tone and draw their ring in `--focus-ring`: in default-light that is
  1.03:1 to 1.15:1 against the four fills.
  [`color.md → Focus`](../ui/foundations/color.md#focus) has such a
  control take the ring in the tone's label colour, as a filled `Tag`'s ×
  does. Older than Slice 7b.4, which found it (2026-12-23). **Settled by**
  the same ring per severity.

- **A stale off-write leaves capture and the hub running.** When turning
  diagnostics off commits but the settings re-read fails
  (`AppSettingsStaleStoreError`), `setDiagnosticsEnabled`
  (`lib/actions/settings/diagnostics.ts`) clears the buffers and resets
  the hub while the store, and so the live gate, still reads on. Capture
  goes on and a hub link can pick a story again. A later settings write
  whose re-read succeeds turns the gate off with no second wipe, so
  turning diagnostics back on shows what was captured and picked in
  between. The toast asks for a restart, which clears both. Found at
  Slice 7b.4's review (2026-12-24). **Settled by** wiping both whenever
  the live gate goes from on to off, which replaces the rule that the
  off-write wipes
  ([Wipe semantics](../observability.md#wipe-semantics)), or by ruling
  the restart enough.

- **A web popover can end flush against the window's edge.**
  `PopoverContent` (`components/ui/popover.tsx`) has no collision
  padding, Radix's default is 0, and the web `Content` of
  `@rn-primitives/popover` passes no `collisionPadding` on, so a caller
  can't add one. Found in Slice 7b.4 (2026-12-24). **Settled by** getting
  a padding through to Radix, or a margin of our own.

- **`JSONBlock` keeps a column clear for Copy at every width.** `pr-16`
  on its text (64 px on web) stops every line short of the button, which
  covers only the first ones; in a phone Sheet that is a sizeable share
  of the width. Inside the JSON viewer on web the button also sits flush
  with the scroller's edge, which clips the right 2 px of its focus
  ring. On Android at font scale 1.3 the column is too narrow: it stays
  56 dp while the button grows to 59.4, so `Copy` covers up to 3.8 dp of
  the text beside it (seen on the probe's scan text, measured in Slice
  7b.8, 2026-12-28). Found in Slice 7b.4 and its review (2026-12-24).
  **Settled by** giving the button a line of its own, off the edge, or
  leaving it.

- **A `MultiSelect` with no options still opens.** Its trigger reads
  `all`, and a press opens a small popover (a Sheet on phone) holding
  `Select all` and `Clear all`, both disabled, and no rows. The Call
  log's Source filter does this until a call with a source is in the
  buffer. The hub's Story picker, a `Select`, opens an empty list the
  same way while no story has a current branch. Found in Slice 7b.4
  (2026-12-24). **Settled by** not opening either, or a line saying
  there is nothing to pick.

- **`color.md`'s list-row hover doesn't show in `default-light`.** Its
  [Hover](../ui/foundations/color.md#hover) recipe takes a list row from
  transparent to `--bg-raised`, `#ffffff` there on a `#fdfdfd` canvas.
  The `MultiSelect` option rows (`components/ui/multi-select.tsx`)
  follow it on `--bg-overlay`, also `#ffffff`, so their hover changes
  nothing, while `ListRow` and the hub rows hover with `--tint-hover`.
  Found in Slice 7b.4 (2026-12-24). **Settled by** a recipe that names
  `--tint-hover`, and the option rows moving to it.

- **Muted text on a pressed row falls below its floor.** Under
  `--tint-press` over the canvas, `--fg-muted` is under `color.md`'s 3:1
  floor in default-dark, parchment, tokyo-night, cyberpunk and aventuras
  (2.60 at the lowest), and `--fg-secondary` under 4.5:1 in
  catppuccin-latte (4.08), on every canvas row that presses with that
  tint. An open hub row's header, its text primary, reads 4.19 there
  while pressed. `color.md`
  [defers the pressed state](../ui/foundations/color.md#active--pressed-state).
  Found in Slice 7b.4 (2026-12-24). **Settled by** a lighter press tint,
  primary text while pressed, or ruling a press too brief for the floors.

- **The diagnostics wireframe and drawings differ from the app in small
  ways.** Found at Slice 7b.4's review (2026-12-24). **Settled by**
  correcting each:
  - [Row state-aware visual](../ui/screens/diagnostics/diagnostics.md#row-state-aware-visual-tab-3)
    says the in-flight dot fades out as the chip fades in; only the new
    mark fades in (`StatusSlot`,
    `components/diagnostics/call-log/call-log-row.tsx`).
  - The wireframe's tablet tier draws the search beside the filters in
    the Call log, Logs and Delta log toolbars at 768 px, where canon puts
    the search on its own row below 1024 px
    ([Cross-tier overflow rule](../ui/patterns/toolbar.md#cross-tier-overflow-rule)).
  - The
    [Two-pane shape](../ui/screens/diagnostics/diagnostics.md#two-pane-shape-per-turn-inspector)
    drawing has a lowercase `warn`; a log row shows `WARN`.
  - Canon and the wireframe draw run ids as `tr_a3kf`; the app shows the
    six characters after `act_` (`shortActionId`,
    `components/diagnostics/format.ts`). So does
    [`chips.md`](../ui/patterns/chips.md)'s Used by.
  - The wireframe's master-off and no-story panes word their text
    differently from the app's strings (`diagnostics:hub` in
    `locales/en/diagnostics.json`).

- **The tab Select's phone Sheet is too short for five options.**
  `autoSheetSize` (`components/ui/select.tsx`) picks `short`, 33% of the
  screen, for up to six options with no groups. On the Diagnostics Hub
  "Delta log" is below the fold at the default density, and at
  comfortable density "Logs" and its badge are too, even as the active
  tab. Nothing hints at more rows, though the list scrolls to them. Found
  at Slice 7b.4's Android check (2026-12-24). The probe tab's sort has four
  options and hides the last, `Size`, the same way (Slice 7b.7's emulator
  pass at 360 dp, 2026-12-27). **Settled by** sizing the Sheet by its rows'
  height, or each host passing `sheetSize`.

- **A top bar title's "g" is cut off on Android.** "Diagnostics" and
  "App Settings" lose the bottom of the descender. The shared bar sets
  `!leading-none` on its title (`components/shells/screen-shell.tsx`),
  the likely cause, not tested. Found at Slice 7b.4's Android check
  (2026-12-24). Slice 7b.6 met the same cut in the pushed subtitle on web
  and gave that a line height of its own; the prefix before it and the
  plain titles still have it. **Settled by** a line height with room for
  the descender.

- **The model picker's provider list may not scroll by touch on phone.**
  `ProviderInlinePicker`
  (`components/compounds/provider-model-picker.tsx:385`) scrolls its
  180 px panel with React Native's plain `ScrollView`, inside the
  picker's phone Sheet, where such a view may never get the drag
  ([the lesson](lessons-learned/plain-scrollview-in-sheet.md)). Read from
  source, not tried. Found in Slice 7b.4 (2026-12-24). **Settled by** a
  try with a list taller than the panel, and `ContextScrollView` if it
  sticks.

- **`Toolbar` has four small faults.** All in
  `components/compounds/toolbar.tsx`, so on the screens that use it. The
  first three found at Slice 7b.4's Android and desktop checks
  (2026-12-24), the last in Slice 7b.7 (2026-12-27). **Settled by** each
  one's own fix:
  - `Toolbar.Search` names its input by the placeholder alone. On web
    that is its accessible name, kept once text is typed; on Android the
    placeholder is only a hint, with no `content-desc`. TalkBack wasn't
    tried. The fix: an accessibility label on the input, after a TalkBack
    listen.
  - The search's ⓘ button shows no keyboard focus on web: it has
    `outline-none` and no ring (`ScopeHelpTrigger`). The fix: the shared
    focus ring.
  - Coming back to a covered screen on desktop, a wide toolbar paints its
    two-line layout for a frame or more, then jumps to one line. The
    covered screen is `display: none`, so the likely cause, read from the
    code, is `onLayout` reporting width 0, which reads as narrow. An
    entity list pane pins `narrow` and is spared, and the delta log's
    toolbar, which measures itself, already ignores a width of 0. The
    fix: ignore a width of 0.
  - `Toolbar.Sort` reserves 5.5rem for its value, which its comment calls
    the widest label's width. The probe tab's `Skipped for budget` is
    wider, so its trigger resizes with the choice, and on phone that can
    drop the sort under the branch picker, onto a third line of the filter
    row: on web at 360 and 375 px, and on the emulator at 360 dp at font
    scale 1.3, not at 1.0. The fix: a width from the options' own labels.

- **The native `HubRowList` has scroll faults.** All in
  `components/diagnostics/row-list.native.tsx`. Found at Slice 7b.4's
  Android check and review (2026-12-24). **Settled by** each one's own
  fix:
  - An arrival still looking for its row pulls the list back from a mouse
    wheel or a TalkBack scroll until it lands. A drag ends the search
    (`onScrollBeginDrag`), and neither of those scrolls sends a
    begin-drag. Read from source, not tried on a device. The fix: end the
    search on any scroll the list didn't make.
  - On a tablet, pressing a row below an open one whose header is off
    screen closes that row and throws the pressed header up by the
    closing body's height: 4,729 px on the emulator before an open row
    held the list, and with that hold still from 460 to −1000 dp in a
    model. The fix: one scroll owner, as web's `row-list-anchor.ts` is.
  - At the very top the list stops following when rows land faster than
    its glide back: on the emulator 20 log lines 50 ms apart left the
    view 19 rows down, where it then stays. Each landing moves the view
    down by its height and Android glides it back, so a few in a row pass
    the 96 dp the follow reaches (`FOLLOW_TOP_DP`). Lines in one update
    keep the top. Found at Slice 7b.6's review (2026-12-26). The fix:
    follow for as long as the reader hasn't scrolled, not by distance.
  - At a list's very end a landing can leave the row in view about one
    row lower, 82 and 92 dp on the emulator, in 2 of 17 landings of ten
    or fewer in the inspector's pane; the next scroll mends it. Likely
    Android's: as measured rows shrink the content, its scroll view
    clamps the offset and the anchoring then moves it again. Not traced.
    Found at Slice 7b.6's review (2026-12-26). The fix: trace it first,
    or rule it fine.
  - Rows that land while another screen covers the hub cost a scrolled
    list its place by as many once it shows: on the emulator, 40 log
    lines landed under App Settings, and the view came back on lines 40
    newer. So it was before that review too. Android anchors no list it
    has detached, and React Native's window would freeze over one it
    shifted. Seen at Slice 7b.6's review (2026-12-26). The fix: hold the
    missed rows for a few frames after the hub shows, until Android
    anchors again, or scroll to the row that was at the top.
  - On iOS, the step that keeps a held list off its top
    (`useStandOffTop`) would cut a bounce short, since an overscroll's
    offsets are negative. Read from source; iOS is deferred. The fix:
    step on Android alone, whose rounding it works around.
  - A long arrival visibly steps down to its row: to a row 250 deep, with
    300 rows loaded, it took about 6 s, with blank frames in between (the
    emulator, 2026-12-25, in Slice 7b.5). The per-turn inspector's `↗` on
    a Deltas row sends such arrivals, and Slice 7b.6 shipped it as it is
    (ruled 2026-12-25): only a long run's writes, mainly a chapter
    close's, reach that depth. The fix: not chosen.
  - With a hardware keyboard, a row focused far above the view could keep
    the list from coming to rest: FlatList keeps the rows around it
    mounted, as it kept its first rows before Slice 7b.5's review, and
    sizes the gap below them from an average height. Read from source,
    not tried. The fix: start that gap at the end of the row above it, in
    `VirtualizedList`, which is a patch.

- **On desktop a long Delta log arrival shows before it has settled.**
  For about 250 ms it shows its first rows, some unnamed. The rows are
  drawn before their branch's names are read (`useDeltaRowViews`), which
  would account for the unnamed ones; the rest of the settle wasn't
  traced. The per-turn inspector's `↗` sends such arrivals (Slice 7b.6).
  Found in Slice 7b.5 (2026-12-25). **Settled by** holding the list back
  until the arrival lands, or ruling it too brief to matter.

- **The web `HubRowList` can lose its place in two rare ways.** Both in
  `components/diagnostics/row-list-anchor.ts`, within one scroll with no
  150 ms pause. Found at Slice 7b.4's review (2026-12-24), in Chromium.
  **Settled by** each one's own fix, or leaving it:
  - Rows arrive above, a row in view closes, and the reader scrolls down
    past it and slightly up: the list ended about five rows short, once
    in two runs. The close, which isn't owed, is still counted against
    what is.
  - A row is opened and closed and the reader scrolls up: the list lands
    26 px off.

- **A phone call row's duration slides under its run chip at very large
  text.** With Android's font size at 1.8 on a 360 px phone, or 1.5 at
  320 px, the first line's cells (`PhoneCallRow`,
  `components/diagnostics/call-log/call-log-row.tsx`) grow under the chip
  that lies over the line's end. Simulated in Chromium; at 1.3 on the
  emulator nothing comes near it. The Sheet still shows the duration.
  Found at Slice 7b.4's review (2026-12-24). **Settled by** a second line
  for the chip, or a cap on how far these cells grow.

- **A call's response headers include ones the app set.** On desktop
  Electron main puts the app's own `content-security-policy` and four
  `access-control-*` headers on every response
  (`appResponseHeaders`, `electron/response-headers.ts`), dropping the
  provider's own `access-control-*`, before the renderer reads them. An
  open row in the Call log lists them as the provider's, which can
  mislead someone debugging one. Found at Slice 7b.4's desktop check
  (2026-12-24). **Settled by** leaving them out of the capture on
  desktop, or a note beside the headers.

- **A long log kind breaks inside a word.** In the Logs row's fixed kind
  column (`KIND_COLUMN_CLASS`, `components/diagnostics/logs/log-row.tsx`)
  the second line starts wherever the width ends:
  `classifier.suggestions_parse_fa` / `iled`. Canon asks for the wrap and
  doesn't say where it falls. Found at Slice 7b.4's desktop check
  (2026-12-24). **Settled by** a break opportunity after each `.` and
  `_`.

- **A delta-patched store's subscriber may be able to throw.**
  [A store sync that fails after a committed reversal](../parked.md#a-store-sync-that-fails-after-a-committed-reversal-leaves-stores-stale)
  is parked as unreachable because no patched store has such a
  subscriber. Those stores have React subscribers through `useStore`
  (`lib/stores/factory/working-set-store.ts:76`), and React's
  "Maximum update depth exceeded" can come out of the `setState` that
  notifies one, as it did from the diagnostics store, so what the entry
  waits for looks met. Inferred from the shared mechanism, not
  reproduced. Found in Slice 7b.4 (2026-12-24). **Settled by** taking the
  parked entry up: its resync, or `guardSubscribers`
  (`lib/diagnostics/core/guard-subscribers.ts`) on those stores.

- **An emptied list isn't announced.** When a search or a filter hides
  every row, the line that says so has no live region, so a screen
  reader hears nothing unless it reads on. Every list screen shares it:
  `ModuleList`, the story list, the History tabs, the Providers model
  list, `EmptyState` and the hub's `FilterEmptyState`. Found at Slice
  7b.4's review (2026-12-24), by reading. **Settled by** one
  always-mounted status region per list whose text changes
  ([the lesson](lessons-learned/android-flattens-live-regions.md)).

- **A filled chip's label dips under 4.5:1 while hovered or pressed.** A
  pressable `Chip` that is filled dims whole to 90%
  (`components/ui/chip.tsx`), as
  [chips.md](../ui/patterns/chips.md#chip--square-toggleable) asks. Over
  the canvas that takes the label below `color.md`'s floor: `success` in
  default-light (4.19), parchment (4.08) and catppuccin-latte (4.15),
  `warning` in default-light and parchment (4.22), and `danger` in
  default-light (4.32), fallen-down (4.35) and aventuras (4.21). Computed
  from the theme registry at Slice 7b.4's review (2026-12-24). **Settled
  by** a hover and press that leave the label alone, or ruling both too
  brief for the floor.

- **A provider embedder's reply opens as one very tall text.** The AI SDK
  asks for `encoding_format: float`, and `JSONBlock` prints each number
  on a line of its own, so a reply for up to 96 texts
  (`MAX_EMBED_BATCH_ROWS`, `lib/ai/embedding.ts`) is one text node of 0.4
  to 2.4 million px. Opening one of 3.1 MB in the Call log took 785 ms in
  desktop Chromium; Android wasn't tried. Found at Slice 7b.4's review
  (2026-12-24). **Settled by** printing an array of numbers on one line,
  or capping what a block draws while Copy keeps the whole.

- **Call log and Logs show no date.** Rows from different days, or from
  the hour a clock change repeats, read the same `HH:MM:SS`, which canon
  asks for, and neither the expansion nor the Sheet says the day. It
  takes an app left open past midnight. Found at Slice 7b.4's review
  (2026-12-24). **Settled by** the full date in the expansion and the
  Sheet, or in a tooltip on the time.

- **The hub's selection has two rare gaps.** Both in
  `lib/stores/ui/diagnostics-hub-selection.ts` and
  `components/diagnostics/use-hub-params.ts`. Found at Slice 7b.4's
  review (2026-12-24), by reading. **Settled by** each one's own fix, or
  leaving it:
  - A `branch` or `story` param that finds nothing restores the held pick
    without re-reading it, so a branch forked since doesn't show until the
    hub next regains focus. Only a deep link can name a missing one.
  - A param's in-place read still running when the hub is left and
    reopened is replaced by the refresh, which no longer knows the
    earlier pick: if the param's branch is gone, the selection falls to
    the story's current branch.

- **Two small helpers are copied around.** Found at Slice 7b.4's review
  (2026-12-24). **Settled by** one shared copy of each:
  - `stubNavigation`, which drives a route's focus in a test, is in
    `components/diagnostics/stories/stub-navigation.ts` and again in
    `hooks/use-is-route-focused.test.tsx`,
    `components/compounds/row-detail-frame.stories.tsx` and
    `components/diagnostics/row-list.native.test.tsx`.
  - `sameMembers`, which compares two selections in any order, is in
    `components/diagnostics/tab-model.ts` and again in
    `lib/actions/story-entries/scene-fields.ts` and
    `components/compounds/scene-edit-form.tsx`.

- **Two private `readableJson` variants stand beside the shared one.**
  `lib/db/readable-json.ts` holds the `json_valid` guard, and
  `lib/actions/stories/reset-settings.ts` and
  `lib/stores/stories/stories.ts` each keep one of their own, the second
  taking a `malformed` fallback the shared one lacks. Found in Slice 7b.5
  (2026-12-25). **Settled by** pointing both at the shared one, which
  grows that fallback, or saying why they stay.

- **Every lint run prints two `import/no-duplicates` warnings.**
  `lib/stores/__tests__/public-api.typecheck.ts` imports `@/lib/stores`
  twice, as a type-only namespace and by name. Found in Slice 7b.5
  (2026-12-25). **Settled by** one import, or a disable that says why
  there are two.

- **World's and Plot's History can page from rows a refresh has already
  replaced.** Two races in `components/history/use-history-chunks.ts`,
  both proved in a unit test at Slice 7b.5's review (2026-12-25). The
  delta log's copy had both and holds them in tests
  (`components/diagnostics/delta-log/use-delta-log-pages.ts`: the applied
  rows go into a ref as they are set, and `loadMore` reads that ref).
  **Settled by** the same there, or by one paging core under both hooks,
  which are the same design written twice:
  - `loadMore` reads the rendered cursor. With 50 of 200 rows loaded, a
    refresh lands with one new row and `Load older` is pressed before the
    render's effects have run: a row is skipped, or with one undone row a
    row shows twice and stays. The window was 17 to 70 ms by the rows
    loaded, on a dev build. A mouse press or Enter on desktop never fell
    in it, since pressing flushes the effects first; a click with no
    press did, and by reading so does a touch on Android, not tried.
  - `appliedRef` is written from an effect, so a first page that lands
    between a refresh's commit and its effects isn't seen as loaded. A
    `Load older` then skips a row, and a refresh that fails clears the
    list. The window is about 0.5 ms, after a change of sort, filter or
    search as a run settles.

- **A bare dropdown `Select` shows no value on native.** Its default
  value text is `flex-1` (`Value`, `components/ui/select.tsx`), which by
  Yoga's rules gets no width in a trigger sized by its content, so one
  with neither a set width nor a `renderTrigger` reads empty. Computed,
  not seen on a device. Found in Slice 7b.5 (2026-12-25), where the
  delta log's phone branch picker takes a set width. **Settled by** a
  look on a device, then a value that keeps its own width.

- **An `xs` `Select` stands under the phone's touch floor.** Neither its
  dropdown trigger nor its segment (`components/ui/select.tsx`) has a
  `hitSlop`, so at `xs` they are `control-xs` high, under the 44 px floor
  that the chips and `MultiSelect` triggers beside them reach through
  theirs. The delta log's filter row holds three: `Toolbar.Sort`
  (`components/compounds/toolbar.tsx`), which renders `Select`'s own
  trigger; the scope segment; and on phone the branch picker
  (`HubBranchPicker size="xs"` in `delta-log-toolbar.tsx`). The probe
  tab's holds two, the branch picker and the sort
  (`components/diagnostics/probe/capture-filter-row.tsx`), 35 to 36 dp high
  on the emulator at 360 dp (Slice 7b.7, 2026-12-27). Found in Slice 7b.5
  (2026-12-25), by reading. **Settled by** a hit slop in
  `select.tsx`, on the dropdown trigger and the segment. It would settle
  "The hub's own pickers are under the touch floor on phone", below, too.

- **On web a `MultiSelect` at phone width opens a popover.**
  [multi-select.md → Opening surface](../ui/patterns/multi-select.md#opening-surface)
  says a Sheet on phone, and `components/ui/multi-select.tsx` draws one
  on native alone (`usesSheet`). Found in Slice 7b.5 (2026-12-25).
  **Settled by** the Sheet on web too, or canon saying web keeps the
  popover.

- **`Tag`'s Android slack has no test.** `components/ui/tag.tsx` appends
  `ANDROID_LABEL_SLACK` to a string label on Android, and the whole unit
  project stays green without it, so it could be lost unseen. What is
  pinned is `DeltaLogRow`'s use of the constant
  (`delta-log-row.native.test.tsx`) and the per-turn inspector's of its
  sibling `LABEL_SLACK`. Found in Slice 7b.5 (2026-12-25), still so in
  Slice 7b.6 (2026-12-26). **Settled by** a native case for `Tag`.

- **World's and Plot's History drop their oldest loaded row on a new
  delta.** Under `Newest first` a refresh reads as many rows as are
  loaded (`components/history/use-history-chunks.ts`), so each new delta
  pushes the oldest one out. It happens every time, proved through the
  real tab at Slice 7b.5's review (2026-12-25): load all 100 rows, scroll
  to the end, let a run or a save write to that row. After one delta the
  last row goes and the rest move down by a row; after five, all five in
  view are gone; and `Load older` appears where nothing older was hidden.
  `use-history-chunks.test.tsx` ("refreshes in place when the version
  changes") pins the fault, so a fix changes it. The delta log reads down
  to its last loaded row (`readDownTo` in `use-delta-log-pages.ts`).
  **Settled by** the same rule there: this cursor is a log position
  alone, so a lower bound on the query is enough.

- **A failed refresh leaves old rows with no mark, in the Delta log, both
  History tabs and the per-turn inspector.** The rows stay up as if they
  were current
  (`components/diagnostics/delta-log/use-delta-log-pages.ts`,
  `components/history/use-history-chunks.ts`, and in the inspector's
  Deltas section `components/diagnostics/inspector/use-turn-deltas.ts`).
  After an undo or a rollback whose re-read fails, a removed delta stays
  listed and can be opened until the next read. The entries' read behind
  the inspector's tree labels
  (`components/diagnostics/inspector/use-turn-boundaries.ts`) keeps its
  last one too, so a removed entry keeps its label. Its Deltas section
  takes a turn's span from that same read, so while it is stale a new
  turn's list leaves out the user's edits, with a count and no word, and
  after an undo, a rollback or a regenerate an edit can show under the
  turn that is gone. For the last two, reading the entries again with the
  deltas covers every case; ending an open span at the next entry's
  create covers a regenerate alone. It takes a failed
  read of the local database; the failure is logged, and the next write
  reads again, in the Delta log and the inspector a focus too. The Delta
  log's Retry, after a first read that failed, brings back the rows but
  not the tab's badge, which waits for the same.
  Found in Slice 7b.5 (2026-12-25); the inspector's by CodeRabbit on #932
  (2026-12-26). **Settled by** keeping the rows under a muted line that
  says they may be out of date, with Retry, in all five at once, so that
  they stay alike.

- **A Delta log or inspector read slower than the gap between two bursts
  of writes never lands.** A refresh replaces the one in flight
  (`components/diagnostics/delta-log/use-delta-log-pages.ts`, and the
  names and the count beside it; the inspector's `use-turn-deltas.ts` and
  `use-turn-boundaries.ts`, whose section then says `Loading…` for the
  whole run, and whose failures aren't logged until the writes pause), so while bursts come 150 ms or more
  apart and each read takes longer than their gap, the rows stay as they
  were until the writes pause, and each replaced refresh still runs its
  reads to the end (`readDownTo` never asks if it is wanted). Shown with stand-in reads of 300 ms;
  desktop reads take a few. A typed text on a phone comes nearest, since
  it reads a name map per branch, and that wasn't timed under a live run.
  Found at Slice 7b.5's review (2026-12-25). **Settled by** letting the
  read in flight land and then reading once more, or a phone measurement
  that shows it doesn't happen.

- **Five types in the Delta log are looser than its design.** By
  [Type design](../code-conventions.md#type-design), and no caller is
  wrong today. Found at Slice 7b.5's review (2026-12-25). **Settled by**
  tightening each when its file is next open:
  - `nudgeDeltaLog` (`delta-log-slot.ts`) takes a focus with no selected
    branch and stores it without its nudges: one argument for the pair.
  - Both callers of `withDeltaShown` there add `WINDOW_SLACK_MS` to a
    parameter named `nowMs`: add it inside.
  - `useDeltaLogPages` takes `version` beside `mapsFor`, which already
    changes with it.
  - `NAMING_COLUMNS` (`lib/history/delta-target-names.ts`) lists plain
    strings, not each table's columns.
  - `loadDeltaLogPage` and `readTurnDeltas` (`delta-log-query.ts`) return
    arrays a caller could sort in place.

- **A search misses a name by a part that ends in a capital sigma.**
  `searchText` (`lib/history/field-labels.ts`) lower-cases with
  `toLocaleLowerCase`, which turns a word's last `Σ` into `ς` and any
  other into `σ`: typing `ΟΔΥΣ` doesn't find `ΟΔΥΣΣΕΥΣ`, though the whole
  name does. No other character of the basic plane does this. World's and
  Plot's History and the Delta log share it. Found at Slice 7b.5's review
  (2026-12-25); older than the slice. **Settled by** folding `ς` to `σ`
  in `searchText`.

- **Two reversals can leave duplicates without an error.** Both shown
  through the delta actions in a test database, neither tried in the
  app. A rollback past the user's delete of an involvement restores it
  beside one a close added again since, from an entry reworded after the
  delete, so an entity is involved twice: `happening_involvements` has
  no unique key, so no `naturalKey` covers it
  ([`generation-pipeline.md → Reverse-replay`](../generation-pipeline.md#reverse-replay)).
  And `writeSystemEntry` (`lib/actions/story-entries/system-entry.ts`)
  leaves the redo stack standing, so undoing a turn, a failure card
  landing, then Redo puts the card and the restored action at one
  position. Found while fixing the undo of a pair added again
  (2026-12-25); older than the fix. **Settled by** showing whether a
  flow reaches either.

- **A restored link can name a row that is gone.** Undoing a link row's
  delete doesn't check its far end: `undoDelete`
  (`lib/actions/delta/reverse-replay.ts`) runs the live-link filter on
  captured children only. Shown through the delta actions, not in the
  app: the user deletes an awareness row, a close deletes its happening,
  and a rollback that spares the close puts the row back naming nothing.
  A close skips merging a happening whose link the user deleted after
  the prose it cites (`userDeletedHappeningLink`), so a flow also needs
  that entry reworded since. Found by the review of the undo fix for a
  pair added again (2026-12-25); older than the fix. **Settled by**
  running the filter on the delete's own row, or showing no flow reaches
  it.

- **Relative times don't tick.** "2m ago" is worked out when the rows are
  built (`components/diagnostics/delta-log/use-delta-row-views.ts`,
  `components/history/history-tab.tsx`), so on a screen left open it
  stays as it was until a write or a filter change rebuilds them, or, in
  the Delta log, the hub regaining focus. Found in Slice 7b.5
  (2026-12-25), by reading. The per-turn inspector's Deltas rows are
  worded by the same hook. **Settled by** a shared minute tick, or
  ruling it fine.

- **A failed anchor read's log line can be older than its run.**
  `readHeadAnchor` (`lib/pipeline/runtime/orchestrator.ts`) logs
  `pipeline.anchor_read_failed` under the run's `actionId` before
  `beginRun` reaches `turnCaptureSink.beginTurn`, which sets the
  capture's `startedAt`. If that line is the only one of the run the log
  buffer has dropped, `lastEvictedTurnLogAt` can sit just before the
  run's start, and the per-turn inspector's Logs caveat over that run
  stays off though a line is gone. It takes a failed anchor read, with
  debug logging on. Found in Slice 7b.6 (2026-12-26), by reading.
  **Settled by** logging the line after `beginTurn`, or ruling it fine.

- **The per-turn inspector's aged-out state can be untrue for a run that
  is still resident.** When a run's chip names a branch of another story
  than the one picked, and that branch's story can't be read or the story
  or the branch has been deleted since, the store marks the arrival
  `aged-out`
  (`lib/stores/ui/diagnostics-hub-arrival.ts`;
  [Milestone 7b → C2](./milestones/07b-diagnostics-hub-probe/milestone.md#c2--the-hubs-shell)
  has it so on purpose), and the pane says the capture "is no longer in
  the buffer". A failed read is logged
  (`app.hub_selection_read_failed`), and pressing the chip again
  retries. A deletion, which leaves the captures in the buffers, logs
  `app.hub_selection_not_found`, and there it happens every time. Found
  by CodeRabbit on #930, the deletions at Slice 7b.6's review
  (2026-12-26). By reading (Slice 7b.9's review, 2026-12-28), the state also
  outlives a hub popped from under another screen, since
  `use-turns-arrival.ts` lets go of nothing once blurred: a hub opened next
  with no story or branch in its link shows it. **Settled by** one
  of two ways out: the pane sees that the run is still in `turnCaptures`
  and says another sentence, which needs a string and a line of canon
  and no store change; or the store ends the arrival a third way, with a
  `resolution` of its own beside `ready` and `aged-out`, which changes
  C2 and `PendingArrival`.

- **A two-line call row's duration can slip under its run chip in the
  narrowest tablet window.** At 640 px the per-turn inspector's pane is
  300 px, 20 px under the 320 px phone the row was sized for
  (`PhoneCallRow`, `components/diagnostics/call-log/call-log-row.tsx`). By
  adding up its cells the overlap is about 5 px at regular density, up to
  a window of about 645 px, and 13 px at comfortable, up to about 653 px.
  Found planning Slice 7b.6 (2026-12-25). **Settled by** the same fix as
  the row's overlap at very large text, above.

- **A story deleted under the inspector's pushed detail hides the phone's
  pickers.** The hub's refresh drops the selection, so the shell shows
  "Pick a story" and unmounts the tab, whose pushed detail stays in its
  slot: the tab picker and the story row stay hidden until Back
  (`HubView`, `components/diagnostics/hub-view.tsx`). Found planning Slice
  7b.6 (2026-12-25), by reading. **Settled by** the shell showing its rows
  whenever no story is picked, or a tab's `isPushed` reading the selection
  too. Only the second also covers a window widened to two panes
  meanwhile, whose title reads `Diagnostics · nothing selected` and whose
  first Back only steps the push back (played in a harness at the slice's
  review).

- **A description the local embedding model cuts short is reported
  nowhere.** `embedTexts` returns `truncated` and
  `embedClassifierDescriptions` (`lib/embedder-swap/app-deps.ts`) passes
  it through, but `scoreDescriptions` (`lib/classifier/reconcile.ts`)
  reads only `vectors`. Only a row embed logs `embedder.input_truncated`
  (`embedRowsToVecOps`, `lib/embedder/service.ts`), so a namesake can be
  scored on the start of its description and nothing says so. Found in
  Slice 7b.6 (2026-12-26), by reading. **Settled by** logging the cut
  where the description embed returns, or ruling it fine.

- **A jump between hub tabs drops the keyboard focus.** The pressed chip,
  `↗` or button unmounts with its tab, and the arrival opens or selects
  its row without focusing it, so on desktop the focus is on the page,
  though the next Tab goes on from there. Noted in Slice 7b.4, still so
  in Slice 7b.6 (2026-12-26). In Slice 7b.7 (2026-12-27) the probe tab
  gained the case: opening a capture hides the card that was pressed, and
  Back takes the capture's own controls away. A `Delete` on an unreadable
  card takes its own button away with the card. Story Settings has one with no
  jump: `Clear all captures` disables as the count reaches 0, and the focus
  falls to the page
  ([lesson](lessons-learned/rnweb-disabled-under-focus-blurs.md)), seen in a
  story (2026-12-27). In Slice 7b.9 (2026-12-28, stories): `Show all captures`
  goes with the state it leaves, and the next Tab starts at the top bar; and
  "This turn's capture isn't written yet." turns into the capture with no press,
  which drops a focus on that button and tells a screen reader nothing.
  **Settled by** focusing the arrived row, and a stable
  container for the button, or ruling them fine.

- **Catppuccin-latte's state fills are faint as marks.** The outcome dots
  and the gantt's bars in the per-turn inspector take the fills, as
  `color.md` has `bg-` do, and in this theme an aborted run's dot stands
  at 2.31:1 on the canvas and 1.70:1 on the selected row, a completed
  one's at 2.96 and 2.17, and a finished bar at 1.81 on its track. Every
  other theme clears 3:1. Computed at Slice 7b.6's review (2026-12-26).
  The Call log's status marks use the same map. **Settled by** the
  `-text` colours for marks this small, a line in
  [`color.md`](../ui/foundations/color.md) with it, or stronger fills in
  that theme.

- **An entity chip in the reader can keep announcing a raw id on
  Android.** `EntityChip` (`components/compounds/entry-card.tsx`) takes
  the id as its `accessibilityLabel` while the entity doesn't resolve, and
  none once it does. The chip is keyed by that id, so its view stays, and
  Android never clears a label that is dropped
  ([lesson](lessons-learned/android-keeps-a-dropped-label.md)). Found in
  Slice 7b.6 (2026-12-26), by reading, not reproduced. **Settled by**
  keying the chip's view by whether the entity resolves, or showing no
  flow brings an id back to a name.

- **A post-commit listener that throws an unprintable value stops the
  rest.** `logRewritten` (`lib/actions/delta/post-commit-hook.ts`) logs a
  listener's throw with `String(e)`, which itself throws on a
  null-prototype value, so the throw escapes `logRewritten` and the
  remaining listeners never run, where
  [the emission inventory](../observability.md#subsystem-emission-inventory)
  has them go on. It escapes into a reversal that has already committed,
  too (`lib/actions/delta/reverse-replay.ts`): that is then reported as
  failed and the stores never hear of it. The pipeline bus has the same
  line for its subscribers (`lib/pipeline/runtime/event-bus.ts`). Found in
  Slice 7b.7 (2026-12-27), by reading; the hook's half reproduced in a
  test. No shipped listener is known to throw one. **Settled by** `messageOf`
  from `@/lib/thrown` in both, as `lib/probe/changes.ts` has.

- **A link to a story's Story Settings can pop another story's running
  reader without asking.** `useSurfaceNavigate`
  (`hooks/use-surface-navigate.ts`) returns to a Story Settings already on
  the stack by popping every screen above it, and never asks whose they
  are. The story-leave guard holds a pop only while its own screen is
  focused (`hooks/use-story-leave-guard.ts`), and the focused screen is
  then the one with the link. A screen with unsaved work still asks: that
  guard isn't tied to the focus (`hooks/use-unsaved-changes-guard.ts`). So
  with story S's Story Settings on the stack, story T's reader running
  above it and the link to S pressed above both, T's reader goes with no
  `Cancel & leave`. Once T's last screen is off the stack the open story
  is cleared (`hooks/use-open-story-lifetime.ts`) while its run is still
  live. Two places have it: the probe tab's links to Story Settings ·
  Memory (`components/diagnostics/probe/use-story-settings-link.ts`) and
  Embedding models' rows in App Settings
  (`components/compounds/embedding-models-panel.tsx`). It is rare: opening
  T drops S's screens unless one holds unsaved work
  (`hooks/use-replace-story-stack.ts`), and leaving such a screen asks
  first, so it takes a save that landed over a store that couldn't be
  re-read (`components/settings/save-session-core.tsx`). Slice 7b.9's fix
  to the leave guard (R7) doesn't change it. Found planning Slice 7b.7
  (2026-12-27), by reading, not reproduced. **Settled by** a fix in
  `useSurfaceNavigate`: push where another story's screen stands between,
  as `useAboveStoryNavigate` does off the open story's stack.

- **A link inside a sentence has no touch-target rule.**
  [Touch-target floor on phone](../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)
  names rows, form inputs, `Chip` and `IconAction`. A link drawn as a
  nested `Text` can reach the 44 px floor by neither `hitSlop` nor a
  minimum height: it is a span of its paragraph, and its target is the
  line it sits on. The app has five. Slice 7b.7 added four and shipped
  them so: `Story Settings · Memory` in the probe tab's status line
  (`components/diagnostics/probe/status-line.tsx`) and in its probe-off
  empty state (`capture-empty.tsx`), `Logs` in its failed-write line
  (`failed-writes-line.tsx`), and `App Settings · Diagnostics` in Story
  Settings' gate-off hint (`components/story-settings/probe-section.tsx`).
  On the emulator at 360 dp their lines are 14, 21, 18 and 18 dp high in
  that order, and each took its first tap. The last wraps there: a screen
  reader gets the whole link, but its rectangle covers the first line
  alone, `App`, though a tap on the second lands too. With the keyboard the
  four show the browser's own focus outline, 1 px, where
  [`color.md`](../ui/foundations/color.md) gives every focus the 2 px ring
  (measured on three of them in stories). The fifth is older:
  `View license terms` in the embedder download dialog
  (`components/compounds/embedder-download-dialog.tsx`). Found planning
  Slice 7b.7 (2026-12-27). **Settled by** a rule in `touch.md` for a link
  inside a sentence, and one shared part that draws it by that rule.

- **Two readers of one count read it twice.** A refresh cancels the read in
  flight and then invalidates its key, once for each reader, and a plain
  `invalidateQueries` restarts the read the reader before it has just sent.
  The Delta log's count has two readers while its tab shows, the badge and
  the tab (`components/diagnostics/delta-log/use-delta-log-count.ts`), so
  each refresh sends that read twice. The per-turn inspector's two reads
  are written the same way
  (`components/diagnostics/inspector/use-turn-boundaries.ts`,
  `use-turn-deltas.ts`), and so is the probe tab's refresh of the
  inspector's boundaries
  (`components/diagnostics/probe/use-standing-replies.ts`); each has one
  refreshing reader at a time today, but for two hubs in the stack: the
  covered one answers the focus of the one on top too, so an opening there
  sends the probe's branch reads three times over, not twice (counted in a
  test, 2026-12-27). Measured on the probe tab's other
  reads in Slice 7b.7 (2026-12-27), before they took the fix.
  **Settled by** `{ cancelRefetch: false }` on the invalidate, as
  `components/diagnostics/probe/use-capture-totals.ts` has.

- **Every date shown keeps its own date formatters.** i18next caches a
  formatter under its options, and the options hold the date itself, so
  each distinct date adds one for each date part of its string, and none is
  ever released. It affects `relativeTimeLabel`
  (`lib/i18n/relative-time.ts`) and the capture dates
  (`components/diagnostics/format.ts`). One costs about 31 µs and 30 KB on
  desktop Node, and 100 capture dates 15 to 22 ms on the emulator. Found in
  Slice 7b.7 (2026-12-27). **Settled by** formatters of our own, kept by
  locale and options, or `cacheInBuiltFormats: false` if building one each
  time is cheap enough.

- **The run chip has two small faults on Android.** Found in Slice 7b.7
  (2026-12-27), by reading. **Settled by** each one's own fix:
  - In a phone's Delta log row the 44 px floor is the footer line's, not
    the chip's (`components/diagnostics/delta-log/delta-log-hub-row.tsx`).
    The chip is the footer's first child. Once the footer wraps with
    nothing 44 px high beside the chip, it stands at the footer's top edge,
    where Android clips its top `hitSlop`. The fix: a box of its own with
    `min-h-touch`, as the probe's header has
    (`components/diagnostics/probe/capture-header.tsx`).
  - Its short id ends without `LABEL_SLACK`
    (`components/diagnostics/action-id-chip.tsx`), so Android can clip the
    last character
    ([lesson](lessons-learned/android-text-subpixel-wrap.md)).

- **The rule that a list follows its top is written twice.** Within 96 dp
  of the top a native list shows a new row at once, and the threshold is
  points on iOS and physical pixels on Android: `FOLLOW_TOP_DP` and its
  conversion stand in `components/diagnostics/row-list.native.tsx` and in
  `components/diagnostics/probe/probe-list-pane.tsx`. Left by Slice 7b.7
  (2026-12-27), whose plan kept the shared list's files closed.
  **Settled by** one helper for both when either is next edited.

- **Back to a long form screen moves its scroll up.** On desktop, Story
  Settings · Memory left at its bottom through `Open probe →` came back
  176 px higher (`scrollTop` 1278, then 1102), so the Probe section the
  user left is mostly out of view. For one frame as the screen shows again
  its form rows are laid out taller, and the browser moves the scroll as
  they settle. The Actions menu's hub row does the same. The likely cause,
  read and not traced: `FormRow` (`components/compounds/form-row.tsx`)
  measures a width of 0 while the screen is `display: none`, reads it as
  narrow and stacks its label over its control until it measures again.
  Found in Slice 7b.7 (2026-12-27).
  **Settled by** ignoring a width of 0 there.

- **A capture written into a full story shows the scrolled list a card
  lower for one frame, on Android.** The probe tab's list holds the cards in
  view as a capture lands on top (`useScrollAnchor`,
  `components/diagnostics/probe/probe-list-pane.tsx`), and they end where
  they were. On the way the whole list can drop by a card, 107 dp, for one
  frame of 15 to 35 ms: on the emulator in 7 of 12 writes to a story at its
  cap, those that left the content's height as it was, one plain card coming
  and one going. React Native corrects the scroll in the frame that moves the
  cards, but Android's `View.scrollTo` asks for a redraw only in the next. A
  change of the content's height hides it, by redrawing the scroller at once
  (inferred). Found at Slice 7b.7's load test (2026-12-27); a real phone
  wasn't tried. **Settled by** making the height change with the rows: a
  trial that switched the content's bottom padding between 12 and 13 dp
  showed no such frame in 10 writes, but wrote a ref in render, so it needs
  another form. Or by ruling it too brief to matter.

- **The reader's embedder-failure card overflows a narrow phone.** On the
  emulator at 360 dp its action row, `Switch embedder`, `Retry` and
  `Dismiss`, is wider than the card (`components/compounds/entry-card.tsx`):
  `Dismiss` runs past the card's edge and is cut at the screen's, and a
  horizontal scrollbar shows over the suggestions. Seen at Slice 7b.7's
  emulator pass (2026-12-27), not that slice's. **Settled by** letting the
  action row wrap.

- **The `Memory incomplete` pill crowds the title out of a narrow phone's
  top bar.** On the emulator at 360 dp,
  `Memory incomplete — 27 rows pending` leaves the reader's story title no
  more than `…`, and cuts Story Settings' breadcrumb to `/ Story ..`, which
  is gone at font scale 1.3. The pill
  (`components/compounds/generation-status-pill.tsx`) keeps an error's text
  on phone on purpose
  ([generation-status-pill.md](../ui/patterns/generation-status-pill.md)),
  taking it for a short sentence. Seen at Slice 7b.7's emulator pass
  (2026-12-27), not that slice's. At 320 dp the reader's Actions button goes
  too, pushed off the screen's right edge by `29 rows pending`, so its menu
  can't be opened while the pill shows; at 360 dp it is there. By reading,
  the same cause: the bar's right cluster
  (`components/shells/screen-shell.tsx:133-167`) doesn't shrink, so once the
  title has given all its width the cluster runs past the edge, Actions
  last. Seen at Slice 7b.9's emulator check (2026-12-28), not compared with
  `main`; that slice changes neither the bar nor the pill. **Settled by** a
  shorter text on phone. Ruling the title's loss fine would still leave the
  button lost at 320 dp.

- **The probe tab doesn't fit a very short window.** Neither its empty
  states nor its loading line scrolls, and at desktop width a hub 250 px high
  cuts the loading line off, one 200 px high the empty state too. At phone
  width the list has no height at all in a hub 300 to 380 px high, under the
  status line and the filter row. The app is locked to portrait on phone, so
  this mainly means very short desktop windows: Electron sets a minimum width
  and no height (`electron/main.ts`). Found in Slice 7b.7 (2026-12-27), in
  stories. An opened capture runs out sooner, since its header stands above
  the sections: a type's table then shrinks away, and nothing scrolls to it.
  With the window's content at 960 × 516, a quarter of a 1080p screen, the
  table has 74 px, its header and a row and a half; at 1280 × 772 zoomed to
  173 % it has 5 (Slice 7b.8's review, 2026-12-28, in Chromium, the zoom
  emulated). Simulating takes more: on a phone's 360 × 592, which is
  360 × 640 less the system bars, a type approximate for its keyword seats
  has 0 px of table, against 49 in inspect (Slice 7b.10's review,
  2026-12-29, in Chromium). On the emulator at 360 × 640 and font scale
  1.3, one with its keyword matches open shows none of its table either,
  not even the header. **Settled by** one scroller around the whole
  pane at that height, a minimum window height, or ruling it fine.

- **A Story Settings save whose re-read fails leaves the open story on its
  old settings.** `saveStorySettingsSession`
  (`lib/actions/stories/update-story-settings.ts`) commits, then throws the
  stale-store error when `rehydrateStories` fails, before it hands the
  saved settings to the open story. The user reads "Saved, but this screen
  is out of date. Reload to see the current values.", and until that reload
  the open story runs on the old value of every setting. For the probe that
  means a switch turned off goes on capturing: the retrieval phase reads it
  from the open story. A switch flipped back while such a save is out is lost
  too: the screen shows it off and clean, and on again once the store has
  caught up. Raised by CodeRabbit on Slice 7b.7 (2026-12-27),
  checked by reading. **Settled by** handing `settings`, parsed from the
  committed row, to the open story before the throw. That leaves a second
  fault in the same case, older than the slice and read, not reproduced
  (Slice 7b.7, #941): the `stale-store` branch of `commit`
  (`components/settings/save-session-core.tsx`) releases a waiting leave
  without looking for an edit made while the write was out, so that edit
  is lost. **Settled by** comparing the drafts with what was committed
  before it releases one, as the clean path below it does.

- **Opening the hub again reads the probe tab's data twice.** The route bumps
  the focus tick in an effect of its own (`app/diagnostics/index.tsx`), which
  runs after its tab's hooks have mounted and sent their reads. They take the
  tick for a return to the hub, cancel and read again
  (`components/diagnostics/probe/use-capture-changes.ts`,
  `components/diagnostics/delta-log/use-delta-log-refresh.ts`). It takes a hub
  that opens on a story it still holds, so every opening after the first. On a
  story of six branches that is 2 list reads, 2 totals reads and 12 branch
  reads in place of 1, 1 and 6, and the loading line stays a little longer.
  The six branch reads block the emulator's JS thread for 138 ms, so there is
  presumably a second such block, not measured. The Delta log and the per-turn
  inspector share the second hook, so they should do the same. Counted in a
  test at Slice 7b.7's review (2026-12-27). **Settled by** hooks that ignore
  the tick of the opening they mounted in, or by the route: Slice 7b.4's doc
  has the first focus bump the tick, so that contract would change with it.

- **The probe tab does a little work a turn doesn't need.** Counted in a test
  over a real turn, 100 captures and six branches, at Slice 7b.7's review
  (2026-12-27); nothing shows on screen. **Settled by** each one's own fix,
  or ruling them fine:
  - The tag's six branch reads run after every settled burst of writes: three
    times in a plain turn, eight in one that closes a chapter. Only entries
    and their creates can change the answer, so 12 of 18 reads, and 42 of 48,
    find nothing new
    (`components/diagnostics/probe/use-standing-replies.ts`). The fix: refresh
    on writes to entries alone, which the delta events would have to say.
  - A hub covered by the reader still renders its list pane three or four
    times a turn, reading nothing: the live runs are read from the generation
    store whether the hub shows or not (the same file).
  - The story's whole settings are parsed at every render of the list pane,
    21 times in a plain turn
    (`components/diagnostics/probe/use-story-probe-switch.ts`).

- **`Not in the story now` can be wrong for a moment after a fork.** The tag
  asks every branch the hub knows of, and the hub reads the list of branches
  again only as it shows. Open the probe tab, leave the hub, fork at a turn in
  the reader, undo that turn on the branch it came from and return: until the
  list lands, the turn's capture reads as gone although the fork holds its
  reply. That was 5 to 30 ms in a test, and it lasts until the next refresh if
  reading the branches fails (`app.hub_selection_read_failed`). The rule is
  `components/diagnostics/probe/standing.ts`, its branches
  `use-standing-replies.ts`. The same rule takes a reply for gone when its
  create delta is missing: nothing shipped removes one, but a compaction of
  the delta log, or an import without it, would. Found at Slice 7b.7's review
  (2026-12-27). **Settled by** holding the tag back while the branches are
  being read again or couldn't be.

- **A capture whose summary is damaged leaves nothing in Logs.**
  `readCaptureSummary` (`lib/probe/read.ts`) turns bad JSON, a missing version
  and a refused shape into one value and drops the reason. The card says
  "Unreadable: this capture is damaged" and doesn't open, so
  `app.probe_capture_damaged` never fires for it. The writer doesn't check
  what it stores against that shape either: if a later change to the summary
  and its schema disagreed, every new card would read as damaged with no line
  saying why. Found at Slice 7b.7's review (2026-12-27), reproduced in a test;
  no writer produces one today. **Settled by** one line per capture with a
  fixed reason or the refused fields' paths, never the parse error's text,
  which quotes the summary and so the user's words.

- **The probe's list says little to a screen reader.** Found at Slice 7b.7's
  review (2026-12-27), in stories; TalkBack wasn't tried. **Settled by** each
  one's own fix:
  - The hub's other lists have a list role, items and "n of m" on web
    (`components/diagnostics/row-list.tsx`), and the Logs' and Call log's
    chips stand in a named group. The probe's cards are loose buttons, and its
    three filter chips have no group
    (`components/diagnostics/probe/probe-list-pane.tsx`,
    `capture-filter-row.tsx`). On native the scroller holds its place by its
    direct children, so a wrapper around the cards is for web alone.
  - A card's name is its entry, time and mode, and its tag or failure. It
    leaves out the action's first words, which
    [the card](../ui/screens/memory-probe/memory-probe.md#capture-cards) shows
    because an entry's number alone can't say which turn it was
    (`capture-card.tsx`). Tests and the E2E spec look a card up by that name.

- **On iOS a new sort or filter could move the probe's list.** The list lets
  go of React Native's `maintainVisibleContentPosition` in the commit of
  another sort or filter (`useScrollAnchor`,
  `components/diagnostics/probe/probe-list-pane.tsx`). Android forgets the
  card it was holding; iOS keeps it, and moves the list by what that card
  moved when the prop comes back (`RCTScrollViewComponentView.mm`). Read, and
  run as a model, at Slice 7b.7's review (2026-12-27); iOS isn't built yet.
  **Settled by** a look on the first iOS build.

- **A second Story Settings screen can undo what the first one saved.** The
  Memory tab's knobs seed their draft once and compare it with the stored
  value (`components/story-settings/memory-knobs-panel.tsx`), so when another
  screen saves one, this one counts as edited, with the old value, and its
  `Save` writes that back, with every other knob beside it. The Generation
  tab's authoring aids are written the same way (`authoring-aids-panel.tsx`).
  Reached by `Edit info` in the story list, then the
  breadcrumb's story title to the reader, then its `Memory incomplete` pill,
  which pushes a second Story Settings on top
  (`app/reader-composer/[branchId].tsx`) where the other links return to the
  one on the stack (`hooks/use-surface-navigate.ts`). The Probe switch beside
  the knobs had the same fault and follows the stored value now. While it
  counts as edited, the screen underneath also holds the leave guards. Found
  at Slice 7b.7's review (2026-12-27): the switch reproduced in a test, the
  knobs and the route by reading. **Settled by** drafts that exist only while
  they differ from what is stored, which Slice 7c.1's one save session per tab
  expects of a clean tab, and by the pill's link through `useSurfaceNavigate`.

- **A `Disclosure`'s summary isn't spoken.** Its toggle row
  (`components/compounds/disclosure.tsx`) is named by `label` alone, so
  a screen reader doesn't hear `summary`: the endpoint and the batch
  limit in `provider-card.tsx`, the summary in `model-settings-form.tsx`,
  and the probe's `never embedded` and `1 seated · 1 cut`. Found in Slice
  7b.8 (2026-12-27), by reading. **Settled by** putting the summary in
  the row's accessible name.

- **The hub's own pickers are under the touch floor on phone.** The tab
  picker (`components/diagnostics/hub-tab-strip.tsx`) and the story
  picker (`selector-strip.tsx`) are a `size="sm"` Select, 40 px high at
  the phone's default density, with no
  [44 px floor](../ui/foundations/mobile/touch.md#touch-target-floor-on-phone).
  Found in Slice 7b.8 (2026-12-27), by reading, not measured. **Settled
  by** the hit slop that "An `xs` `Select` stands under the phone's touch
  floor", above, asks of `select.tsx`, or by `min-h-touch` on both, as the
  probe's section Select has.

- **A one-line `JSONBlock`'s `Copy` hangs under what follows it on tablet
  and desktop.** `components/ui/json-block.tsx` makes room for the button
  on phone alone. Elsewhere the button starts 12 px down a 40 px block,
  so what follows paints over its lower part: in the call log and the
  logs 31 of its 40 px take a tap (31 of 36 on desktop). Measured in
  Chromium in Slice 7b.8 (2026-12-27). **Settled by** a block at every
  tier that holds the button.

- **The JSON viewer's phone stories never paint its body.** The harness
  roots in `components/compounds/json-viewer.stories.tsx` have no full
  height, which the phone Sheet sizes against, so it draws about 139 px
  tall. The stories check the header alone, and a check of the body there
  would prove nothing. Measured in Slice 7b.8 (2026-12-27). **Settled
  by** `min-h-screen` on the roots, as `row-sheet.stories.tsx` has.

- **On web an open `Select` shows four options and a bit, whatever room
  there is.** `components/ui/select.tsx` caps the web list at `max-h-52`.
  The probe's section Select has seven options: at tablet and phone width
  it shows four, with hundreds of px free under it, and the scroll arrow
  cuts the lower part of the fourth's text. Since Slice 7b.10 marks a
  section, the mark's words can be on an option out of sight. Native works
  its height out from the window. Seen in Slice 7b.8's pictures
  (2026-12-27). **Settled by** a cap from the room there is, as Radix's
  `--radix-select-content-available-height` gives it, and an arrow that
  covers no text.

- **The shared `Disclosure` has no focus ring of its own.**
  `components/compounds/disclosure.tsx` leaves keyboard focus to the
  browser's outline, where [`color.md`](../ui/foundations/color.md#focus)
  gives every focus a 2 px ring in `--focus-ring`. Seen on the probe's
  `Keyword matches` in Slice 7b.8's pictures (2026-12-27): in Default Light
  a black outline, in Default Dark none that can be seen. Chromium draws it
  `rgb(16, 16, 16)` on a surface of `rgb(14, 15, 16)`, over the block's
  border, so the border goes as the focus comes. The rest is by reading:
  the probe's `Keyword scan text`, a provider card's three blocks and the
  model settings form's custom JSON are the same component, and nothing in
  the app sets a `color-scheme`, which would give the outline a light
  colour. **Settled by** the ring's classes on the toggle row, inset, since
  the probe's block sits in a scroller that would clip an outer one.

- **Opening a capture draws it in a covered hub too.** Two hubs can stand
  on the stack over the one probe slot, and the lower one follows what the
  upper one opens, `Selected` included, in the same commit: 7,747
  component mounts against 3,869, and for a deep capture on a desktop a
  longest block of 100 ms against 79 (`ReadyCapture`,
  `components/diagnostics/probe/opened-capture.tsx`). It takes a hub, a
  reader pushed over it and the hub again. By reckoning, a first opening
  on the Android emulator would pass 500 ms. Measured in Slice 7b.8's
  review (2026-12-28). **Settled by** drawing no sections in a hub that
  hasn't had the focus with that capture, or leaving it.

- **The probe's drawn total is smaller than one of its cards.** `4.6 MB`
  for 47 captures stands over a deep card of 5.7 MB, and `9.6 MB` for 100
  is too small as well. It was off before deep captures were stored
  uncompressed. The places: `memory-probe.md` (the list's drawing and its
  `On` line), `memory-probe.html` (the status lines and the clear
  confirm), `story-settings.html`, and the stories and tests that draw the
  same line (`status-line.stories.tsx`, `probe-tab.stories.tsx`,
  `capture-confirms.test.tsx`, `probe-section.stories.tsx`). Found in
  Slice 7b.8 (2026-12-28). **Settled by** one total that holds the cards
  drawn, in all of them.

- **A held Space flips a `MultiSelect` row on every repeat.** `OptionRow`'s Space
  handler (`components/ui/multi-select.tsx:395`) has no `event.repeat` guard, so
  each auto-repeat toggles the option again and where it ends depends on how
  long the key was held. The app-wide guard
  (`components/ui/key-repeat-guard.ts`) lets these through, since they land on
  the row the press began on. The reader's `Deep` box had the same handler until
  its review. Read, not run. Found at Slice 7b.9 (2026-12-28). **Settled by**
  the guard `components/reader/deep-check.tsx` has: `preventDefault` on every
  Space keydown, the repeats included, and a toggle only when `!event.repeat`.

- **Accent links don't follow `color.md`'s hover rule.**
  [Hover](../ui/foundations/color.md#hover) says an inline link's underline
  appears on hover and its colour stays. About's links, App Settings' probe
  link, the model settings' `Set window`, the embedder dialog's license link and
  a model card's links are underlined at rest and draw no hover change.
  Onboarding's `StepLink` is underlined at rest and dims to 70 % on hover, and
  the calendar picker's `Edit in Vault` is never underlined and dims the same
  way. Read, not run. Found at Slice 7b.9 (2026-12-28). Their colour has no row
  of its own there either: as text on `--bg-base`, accent stands at 3.71:1 in
  default-dark and 4.34:1 in latte, computed at that slice's review.
  **Settled by** changing the sentence or the links, and a floor for accent as
  text.

- **A file shared from a phone stays in the app's cache.** `saveJsonFile`'s
  native side (`lib/avts/save-file.native.ts`) writes the file to `Paths.cache`,
  opens the share sheet and never removes it, and nothing else in the app clears
  that directory. So a probe capture's export leaves the story text it holds
  there after the sheet closes, shared or not, until the system or the user
  clears the cache; deleting the capture or the story doesn't touch the copy.
  Every `.avts` export has done the same since before the probe's.
  [Privacy](../observability.md#privacy) says so. Read, not run. Found at
  Slice 7b.9 (2026-12-28). **Settled by** removing the file once the share sheet
  closes, after checking on a device that the receiving app has read it by then,
  and taking the sentence out of Privacy.

- **The reader's wireframe leaves the composer live in a paused embedder
  swap.** `reader-composer.html`'s `error-swap-paused` state keeps Send live,
  and `Deep` with it, while the app disables the whole composer for as long as a
  swap is pending (`app/reader-composer/[branchId].tsx:2260`, `swapPending`).
  Seen by running the wireframe at Slice 7b.9 (2026-12-28). **Settled by** the
  state holding the composer as the app does.

- **The two decoders of a capture's row pass for each other.**
  `decodeCaptureListRow` and `decodeCaptureColumns` (`lib/probe/read.ts`)
  both take `readonly unknown[]` and return `CaptureColumns`, over queries
  whose columns come in different orders. Fed each other's rows they
  compile, throw nothing and give a sound capture as damaged. Both callers
  are right today, and Slice 7b.9's own reads take a labelled row
  (`CaptureRefRow`). Found at Slice 7b.7's review (2026-12-27).
  **Settled by** a labelled tuple per query as its decoder's parameter,
  tried at that review: three files, and eight type errors to settle, six
  of them in tests.

- **`iconography.md` names two glyphs the entry card doesn't draw.** Its
  [Per-entry actions](../ui/foundations/iconography.md#per-entry-actions)
  table, and the row composition under it, give `RotateCw` for regenerate
  and `CalendarClock` for flip era. `EntryCard`
  (`components/compounds/entry-card.tsx`) draws `RefreshCw` and
  `ArrowLeftRight`. Found planning Slice 7b.9 (2026-12-27). The row
  composition's
  [width budget](../ui/foundations/iconography.md#flat-5-icon-row) is off too:
  it counts 20 px icons with 8 px gaps, and the card draws 16 px icons in boxes
  of 22, 24 or 28 px, 2 px apart (`components/compounds/entry-card.tsx:1420`,
  `global.css`'s `--icon-action-h-sm`), so six actions take 178 px at
  comfortable density, not 160. **Settled by** one of the two following the
  other, the budget with the glyphs.

- **The branch navigator wireframe's delete confirm gives a reason of its
  own.** Its blocked line reads "Unavailable while generating."
  (`docs/ui/screens/reader-composer/branch-navigator/branch-navigator.html:527`),
  where the app gives the generation gate's reason
  (`components/reader/use-branch-delete-confirm.ts:41-45`), such as
  "Generation is in flight. Cancel to edit." Found at Slice 7b.9
  (2026-12-28). **Settled by** the state giving the gate's reason, as the
  app does.

- **An Android activity recreation drops `No capture for this turn`.** With the
  state standing, a change of font scale leaves the hub on the branch's list.
  `useMissingCapture`'s `useReleaseOnLeave(missing, clear)`
  (`components/diagnostics/probe/use-missing-capture.ts:69`) runs `clear` as the
  old React root unmounts, before the new one runs. The JS runtime survives, so
  the store would otherwise still hold the state. An opened capture survives the
  same change, since nothing releases it on unmount. The hub's route clears the
  state too (`useProbeEndsWithHub`, `use-probe-arrival.ts`), and a held arrival
  goes the same way: read, not run.
  The activity is recreated by font scale (seen), and by the same list by display
  density and language (read, not run). The manifest's `configChanges` is
  `keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode|smallestScreenSize`,
  so a change of keyboard, orientation, screen size or layout, UI mode or
  smallest screen size doesn't recreate it. Whether folding a Galaxy Fold changes
  its density is unknown. Found at Slice 7b.9's emulator pass (2026-12-28).
  **Settled by** telling a root teardown from a leave: an app-wide signal raised
  in `app/_layout.tsx` as the root goes, which `useReleaseOnLeave` and the
  route's hook read before they release. Not tried, and whether it can be raised before the screens' own
  cleanups run is the first thing to check.

- **The entry card's head clearance stops at six actions.** `headClearance`
  (`components/compounds/entry-card.tsx:1026-1030`) gives `pr-44` to six and to
  anything above, where
  [entry-card.md](../ui/patterns/entry-card.md#action-cluster) has the padding
  grow with the number of actions shown, to keep the cluster's room clear. Seven
  need more, `pr-52` by the function's own sums. Unreachable while the reader
  passes no `onFlipEra`. Found at Slice 7b.9 (2026-12-28). **Settled by**
  whoever wires flip era widening it.

- **A reply without reasoning grows as it commits.** The streaming card's head
  has no globe, so its line is the glyph and the count, shorter than the
  committed card's icon action wherever nothing sets the line's height. Measured
  above phone width in stories at Slice 7b.9 (2026-12-28): at comfortable density
  the head goes from 41 to 53 px, against the head's own comment that a commit
  never changes the layout (`components/compounds/entry-card.tsx:1224`). Older
  than that slice. **Settled by** a floor of one icon action on the head line at
  every width that lacks one.

- **On Android a card's action keeps its grey pressed square after a touch.**
  Seen on the reader's cards at Slice 7b.9's emulator pass (2026-12-28): the
  globe stays tinted with its panel closed again. By reading, not checked: the
  cards are a web document in a WebView, where `components/ui/icon-action.tsx:33`
  adds `hover:bg-tint-hover`, and a touch can leave `:hover` on what it hit, so
  this is likely the hover tint. **Settled by** the tint applying only to a
  pointer that can hover, checked on a device.

- **At font scale 1.3 the reader's branch button leaves the chip row.** On the
  emulator the branch chip is in the phone's chip row at 1.0 and not at 1.3. By
  reading, not checked by a swipe: the row is a horizontal scroller with no
  indicator (`components/shells/screen-shell.tsx:275-285`) and the chip is last
  in it, so it is likely scrolled out past `Browse`, not gone. Seen at Slice
  7b.9's emulator pass (2026-12-28), not that slice's. **Settled by** a swipe
  that finds it, then a sign that the row goes on, or ruling it fine.

- **An opened capture's header wraps to two tall lines with a trailing `·`.** On
  a phone, when the entry is a link and the branch name is long, the pointer line
  wraps. A field and the dot after it wrap as one
  (`components/diagnostics/probe/capture-header.tsx:68-80`), so the first line
  ends on the dot, and both lines stand a touch target tall, the second for the
  run chip (`:172`). Seen at Slice 7b.9's emulator pass (2026-12-28); the header
  is Slice 7b.7's. **Settled by** separators that a wrap drops, or ruling it
  fine.

- **A press on the reader's probe action reads every entry of its branch
  twice on Android.** The press's lookup needs two or three rows and reads
  the whole branch (`components/diagnostics/probe/entry-capture.ts`, through
  `readTurnBoundaries`), about 27 ms per 1,000 entries on the emulator. In
  the same press the probe's list, hidden behind the arrival, reads every
  branch of the story (`useStandingFacts`,
  `components/diagnostics/probe/probe-list-pane.tsx`, Slice 7b.7's). Reads
  are synchronous there, so nothing is drawn while they run. Found at Slice
  7b.9's load test (2026-12-28). The lookup now waits until the hub is
  drawn, but the list's reads still run with the hub's first render: by
  estimate that block passes 500 ms again near 10,000 entries in a story.
  **Settled by** a read of the pressed entry's neighbours, and the list
  reading only once it is shown. The first was tried beside the yield: on a
  branch of 7,935 entries the answer came at 444 ms in that trial, where the
  shipped yield alone takes 702 (first press, median). The trial read the
  positions within 4 of the entry, which a run of `system` entries can
  defeat; a real one asks for the next entry.

- **The reader's text stands about 136 px too high for some frames after
  `Updating memory…` goes, on Android.** The strip takes 52 dp from the
  reader's native view. When it leaves, the view grows at once, but the page
  still lays itself out for the smaller height, with a gap under the text.
  Filmed on the emulator at Slice 7b.9's load test (2026-12-28), on `main`
  too. **Settled by** the page following the view's height in the same
  frame, or a strip that overlays the reader.

- **Every row wrapper of the reader renders on each streamed chunk on
  desktop.** One prop is new each time, `onRetrySystemEntry`
  (`app/reader-composer/[branchId].tsx:1927`): its `useCallback` depends on
  the `onRetry` of `useSystemEntryActions`, which changes with every chunk.
  All 50 wrappers render, none of the cards inside. Android renders the
  cards too, for
  [another reason](lessons-learned/expo-dom-bridge-identity-and-rejections.md).
  Counted at Slice 7b.9's load test (2026-12-28), on `main` too. **Settled
  by** a stable callback.

- **An opened capture's header grows about 0.1 s after it lands, on
  Android.** At first it holds the entry's number, the branch and `Delete`,
  then the full header once the capture is read
  (`components/diagnostics/probe/capture-header.tsx`), which moves `Delete`
  lower and further right. Seen on the emulator after a press in the reader,
  at Slice 7b.9's load test (2026-12-28); whether opening from the list does
  the same wasn't checked. **Settled by** the first header holding its final
  height.

- **`lib/stores/__tests__/public-api.typecheck.ts` lints with two
  `import/no-duplicates` warnings,** at lines 9 and 29: it imports
  `@/lib/stores` once as a type namespace and once by name. On `main` too.
  Found at Slice 7b.9's final review (2026-12-28). **Settled by** an
  exemption for that file, since it needs both imports.

- **On a 320 dp phone the reader has no height while the keyboard is up.**
  On the emulator (320 by 711 dp, comfortable density) the top bar, the chip
  row, the open suggestions strip, the composer and the keyboard fill the
  screen, so an entry's editor just opened from its pencil is out of sight
  until the keyboard is hidden. By reading, `KeyboardInsetColumn`
  (`app/reader-composer/[branchId].tsx`) pads for the keyboard, and only the
  reader in it gives way: the strip and the composer keep their height. Not
  tried with the strip collapsed. Seen at Slice 7b.9's emulator check
  (2026-12-28), not compared with `main`; that slice doesn't change the
  composer's height on Android. **Settled by** the strip, the composer or
  both giving way while an entry is edited.

- **A phone reply's token count takes taps over the first line of its text.**
  The count has a line of its own on a phone, and its toggle reaches the 44 px
  tap floor by lying over the top 12 px of the reply's first line, as wide as
  the count is (`COUNT_LINE_CLASS`, `components/compounds/entry-card.tsx`). On
  the emulator, with real touches: a tap there opens the token panel, a swipe
  begun there scrolls as anywhere, and a long press there selects nothing,
  while one lower on the same line selects its word. Chromium also hands the
  toggle taps on the prose just below, down to about 20 px (2 to 8 on `main`,
  whose toggle has no floor), and a rich reply that begins with a `<summary>`
  loses the top of it. Found at Slice 7b.9, measured at its review
  (2026-12-28). **Settled by** ruling it fine, a 32 px toggle that stops at the
  text (under [the floor](../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)),
  or a taller count line, at 12 px more on every reply's head.

- **A reader beside an expanded Browse rail is as narrow as a phone's, and its
  token count still sits beside the icons.** The count takes its own line by the
  window's tier (`countOwnLine`, `components/compounds/entry-card.tsx`), and in a
  desktop window of about 640 to 767 px the rail, expanded by hand, leaves the
  reader some 340 to 470 px. In a story of the real surface at 700 px, on a reply
  with reasoning: 3 lines with five actions, as on `main`, and 7 with the probe's
  sixth. Not on Android, whose document reads its own width (by reading). Found
  at Slice 7b.9's review (2026-12-28). **Settled by** deciding the count's line
  from the reader's own width.

- **`No capture for this turn` can give three reasons that aren't so.** In a
  duplicated story: a copy keeps the Probe switch and its replies' action ids
  and starts with no captures, so a turn from before the copy says that the
  probe was off, or that the capture was replaced, deleted or never saved, while
  it stands in the original. And on a fork, for a user action with no reply
  there (forked at that action, or its reply deleted on the fork): the parent
  can hold a capture taken for it, and the lookup asks the action's own branch
  alone. The three reasons are
  [canon's](../ui/screens/memory-probe/memory-probe.md#from-reader-composer),
  older than Slice 7b.9, whose review found this (2026-12-28; both lookups run,
  the screen read). **Settled by** a fourth sentence in canon, the wireframe and
  the copy, for instance "A copy or a fork starts with none.", or ruling it
  fine.

- **"The newest capture" is the newest by the device's clock.** With the clock
  set back between two takes, a press on a user action whose new reply still
  streams opens the discarded take, and at the cap a capture can be evicted by
  its own write (`latestCaptureForEntryQuery`, `lib/probe/read.ts`; the
  eviction's order in `lib/probe/writer.ts` is older). An answered turn goes by
  its action id and is never affected. Forced in a test at Slice 7b.9's review
  (2026-12-28), never seen. **Settled by** ruling it fine, or an order that
  doesn't rest on the clock.

- **A trap for whoever lets one entry be deleted alone.** The probe's lookup
  takes the row after a user action for its reply (`captureQuestFor`,
  `components/diagnostics/probe/entry-capture.ts`), which holds while the
  card's × rolls back everything below. `deleteStoryEntry` is registered and
  nothing dispatches it: with it, a user action whose reply and next user action
  are both gone opens the later turn's capture. Run at Slice 7b.9's review
  (2026-12-28), over 15,000 random stories with no other wrong answer.
  **Settled by** checking whose reply the row is, in the slice that offers such
  a delete.

- **The App Settings link to a story's Probe switch lets an unbroken title
  run off the pane.** A story title of 81 characters with no break passes the
  right edge on tablet and phone; one with spaces wraps. Seen in a story at
  Slice 7b.9 (2026-12-27, `ProbeStoryLink`,
  `components/compounds/diagnostics-settings-panel.tsx`). **Settled by** letting
  the link's text break anywhere.

- **Two small shapes of the probe are written twice.** `NoCapture`
  (`components/diagnostics/probe/no-capture.tsx`) repeats the layout of
  `read-failed.tsx`: `EmptyState`, a button with the phone's floor, a scroller.
  And `lib/probe/mode.ts` keeps the same registry of listeners as `changes.ts`,
  each logging a throw under a kind of its own. No fault in either. Found at
  Slice 7b.9's review (2026-12-28). **Settled by** one component, and one
  registry that takes the log kind.

- **The App Settings link to a story's Probe switch copies two links, and
  its blank-title fallback a third time.** `ProbeStoryLink`
  (`components/compounds/diagnostics-settings-panel.tsx`) repeats
  `ExternalLink` (`about-settings-panel.tsx`) and
  `components/onboarding/step-link.tsx`'s `StepLink`, which differ in
  padding, hover and a disabled state. The fallback to `Untitled story` in
  `diagnostics-tab-panel.tsx` is also in `embedding-status-list.tsx` and
  `remove-local-model-copy.ts`. Found at Slice 7b.9's final review
  (2026-12-28). **Settled by** one text-link compound, and one helper that
  names a story.

- **On a 320 px phone five entry actions cover the edge of the globe.** On a
  reply with reasoning, at comfortable density, in the reader with its
  10 px scrollbar gutter, the pencil lies over the right 8 of the globe's
  28 px: a press on the globe's centre lands, one on that edge doesn't.
  Clear from 328 px. Two cards have five: a reply in the open region with
  the probe off, by reading the same on `main`, and a closed chapter's
  reply with the probe on, new with Slice 7b.9 (by reading, four actions on
  `main`). Measured in stories at that slice's final review (2026-12-28).
  The rule that closes the head up below 360 px
  ([entry-card.md](../ui/patterns/entry-card.md#per-kind-structure)) is for
  six actions alone. **Settled by** that rule for five actions too, at the
  price of the book on a closed chapter's card.
