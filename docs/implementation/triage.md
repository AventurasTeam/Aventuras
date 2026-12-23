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
  - `HELD_BY` in `lib/history/diff-walk.ts` restates `HELD_KEY` from
    `link-ends.ts` to add translations.
  - Test helpers: `lookup` is in both `diff-prose.test.ts` and
    `diff-prose-walk.test.ts`, `reporting` twice in `diff-prose.test.ts`,
    and an awareness write is built in both `diff-cache.test.ts` and
    `diff-walk.test.ts` (`lib/history/`).
