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

- **`redactUrl` can encode a key past the text scrub.** When a query
  value matches a registered secret, `redactUrl`
  (`lib/diagnostics/sinks/http-redaction.ts`) rebuilds the whole query,
  which percent-encodes the other values too. A second value that holds
  the key among other text then no longer matches the raw substring
  pass: `?key=private/token&note=prefix-private/token` comes out as
  `key=***&note=prefix-private%2Ftoken`. It needs a key with characters
  a query encodes, and that key twice in one URL; nothing in the app
  builds one. Found at Slice 7b.1's review (2026-12-23). **Settled by**
  using `redactRawQuery` there, which the unparseable path has.
