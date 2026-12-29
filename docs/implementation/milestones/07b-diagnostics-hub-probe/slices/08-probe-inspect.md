# Slice 7b.8 — Inspect: the score table and the seven sections

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** [Slice 7b.2](./02-probe-capture-simulator.md) (the
  capture format, `StoredCapture`, `classifyQueryRedundancy`, the
  simulator's row shape), and [Slice 7b.4](./04-hub-shell-calls-logs.md)
  and [Slice 7b.5](./05-delta-log.md) for the hub's conventions. All
  three have merged.
- **Blocks:** [Slice 7b.10](./10-probe-simulate.md), which draws in this
  slice's table, strip and `Selected`.
- **Contracts:** consumes
  [C5](../milestone.md#c5--the-probe-capture-and-the-simulator) and
  [C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount),
  whose mount, shared parts and row shape it builds its side of. Follows
  [C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon).
- **Rulings it builds:** R9, R10, R11, R12, R15 and R17
  ([Open questions](../milestone.md#open-questions), "Rulings made at
  the second planning pass"). Each changes canon, and this slice's PR
  makes the edits
  ([Canon, wireframe and docs](#canon-wireframe-and-docs-this-pr-edits)).
- **Carries two bullets the roadmap held until the second planning
  pass,** both canon in full now: the Queries tab's redundancy lines
  (7b.2 shipped the classifier) and `Selected`'s floor groups by
  `source`.
- **Unordered with [Slice 7b.7](./07-probe-tab-captures.md) (C9).** The
  two start together and meet at one mount, which the second to land
  writes. They also share the parts C9 lists, `lib/probe`'s barrel,
  `lib/probe/summary.ts`, the `probe` locale group, `memory-probe.md`
  with its wireframe, `lib/probe/read.test.ts`,
  `lib/pipeline/definitions/per-turn-retrieval.test.ts` and the component
  inventory (criterion 29).
- **Unordered with [Slice 7b.9](./09-probe-ways-in.md) (C7),** in more
  files than either slice's subject suggests (criterion 30):
  - `probe.md`, the deep-cost paragraph of Capture cost and Deep mode;
  - `memory-probe.md`, the deep-capture figure (`:635`) in a passage 7b.9
    rewrites, and `memory-probe.html`;
  - `observability.md` (`:1742` here, `:1720` there);
  - `lib/probe`'s barrel and `read.test.ts`;
  - `diagnostics.json`: 7b.9's `noCapture` group, and its export keys in
    7b.7's `probe.capture`;
  - `component-inventory.md`;
  - 7b.7's opened capture and `opened-capture.stories.tsx`: this slice
    writes the mount there and moves the stories onto its fixtures, and
    7b.9 adds `Export` and the `missing` state.
- **Shares `docs/ui/component-inventory.md` with Milestone 7c's slices,
  unordered (C7)** (criterion 31).
- **Size:** about 24 tasks, 25 with the mount. The decoder and the bench
  1; the Hermes check 1; the encoding and its bump 1; the shape guard 1;
  the payload fixtures 1; the parts shared with 7b.7 1; the table's
  Android check 1, its web half 1 and its native half 1; the row model
  (order, results, filters, revived) 1; the columns 1; the funnel with
  its export 1; the type sections 1; the score steps 1 and the row Sheet
  1; `Selected`'s model and view 2; `Queries`' model and view 2; the
  strip and its Select 1; `CaptureSections` and the failed notice 1; the
  tints and the stories at every tier 1; canon, wireframe and inventory
  1; the device check and the mutation checks 1. The milestone's entry
  estimated 21 and its audit counted 23.
  It isn't split, though it passes twenty: no other slice waits on a
  part of it, since 7b.10 needs the table, the strip and `Selected`
  alike, and no part can be shed. If its plan lands well past that, the
  split is the table, the type sections and the row Sheet apart from
  `Queries`, `Selected` and the notice. It ships in two PRs either way:
  the format, the guard, the fixtures and the table's web half first
  (#942, merged), then the native half and the sections.

## Goal

Given a decoded capture, show what was sent, what was asked, and why
each row ranked where it did, on desktop and on Android. This slice
delivers the capture format's last change (an unpack that no longer goes
through a polyfilled decoder, and vectors stored as base64 if a check on
Hermes says it pays), a shape guard that proves what the sections read,
the repo's first wide table with a fixed name column, and
`CaptureSections`: `Selected`, `Queries` and five score tables, with the
funnel line, the row Sheet and the failed capture's notice.

## Background

Everything the sections show is in a `StoredCapture`
(`lib/probe/read.ts:11-20`), a plain object `decodeCapture` returns, so
nothing here reads a database or a store. No view model exists: the
funnel's derived counts, best match, revived rows, floor groups and
score steps are all to be derived from the payload. No component in the
repo has columns, a fixed first column, sideways scroll and virtualized
rows together, on web or native, and React Native has no sticky column;
the nearest list, `HubRowList`, hides sideways overflow
(`components/diagnostics/row-list.tsx:332`). The simulator returns the
capture's own row objects beside its simulated values
(`lib/probe/simulate.ts:49-59`), so one row shape can serve this slice
and 7b.10, and a view that writes to a row corrupts the next simulation.
Where this summary and canon differ, canon wins.

## Required reading

- [milestone.md → C5](../milestone.md#c5--the-probe-capture-and-the-simulator),
  its bullets on the last bump (R11) and on the unpack;
  [C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount),
  whole
- [milestone.md → C7](../milestone.md#c7--shared-files) ("The probe's
  four, among themselves") and [C8](../milestone.md#c8--canon)
- [milestone.md → The probe's screen slices](../milestone.md#the-probes-screen-slices),
  what 7b.8 must not miss
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "A card opens to its sections", "The score table holds at scale" and
  "A capture's format is final after 7b.8"
- [milestone.md → Open questions](../milestone.md#open-questions): R9 to
  R12, R15, R17, "Facts a slice's first task settles", and the end of
  "Unaudited", which lists what this pass changed last
- [memory-probe.md → Tabs](../../../../ui/screens/memory-probe/memory-probe.md#tabs),
  [Queries tab](../../../../ui/screens/memory-probe/memory-probe.md#queries-tab),
  [Per-type tabs](../../../../ui/screens/memory-probe/memory-probe.md#per-type-tabs-entities--lore--happenings--threads--chapter-summaries)
  and
  [Selected tab](../../../../ui/screens/memory-probe/memory-probe.md#selected-tab),
  whole
- [memory-probe.md → Mobile expression](../../../../ui/screens/memory-probe/memory-probe.md#mobile-expression)
  and
  [Failed retrieval capture](../../../../ui/screens/memory-probe/memory-probe.md#failed-retrieval-capture);
  [Capture cards](../../../../ui/screens/memory-probe/memory-probe.md#capture-cards)
  for the ten stage labels;
  [When a result isn't exact](../../../../ui/screens/memory-probe/memory-probe.md#when-a-result-isnt-exact)
  for the two marks the strip must be able to carry
- [probe.md → What gets captured](../../../../memory/probe.md#what-gets-captured--light-mode-default),
  whole; [Deep mode](../../../../memory/probe.md#deep-mode-per-capture-opt-in),
  [Capture format](../../../../memory/probe.md#capture-format),
  [Eviction](../../../../memory/probe.md#eviction--fifo-at-100-captures-per-story)
  and [Capture cost](../../../../memory/probe.md#capture-cost)
- [probe.md → Two traps in re-walking the threshold](../../../../memory/probe.md#two-traps-in-re-walking-the-threshold),
  with its "one capture format" passage;
  [Stale rows](../../../../memory/probe.md#stale-rows),
  [Common-knowledge happenings](../../../../memory/probe.md#common-knowledge-happenings)
  and [Failed captures](../../../../memory/probe.md#failed-captures)
- [retrieval.md → Scoring function](../../../../memory/retrieval.md#scoring-function),
  [High-similarity bypass](../../../../memory/retrieval.md#high-similarity-bypass--revival-of-decayed-memories),
  [Diversity](../../../../memory/retrieval.md#diversity--mmr),
  [Budget-fill termination](../../../../memory/retrieval.md#budget-fill-termination)
  and
  [Query construction](../../../../memory/retrieval.md#query-construction--the-query-stack)
- [retrieval.md → Keyword injection](../../../../memory/retrieval.md#keyword-injection)
  and [Keyword scan surface](../../../../memory/retrieval.md#keyword-scan-surface)
- [Slice 7b.2 → For the probe's screens](./02-probe-capture-simulator.md#for-the-probes-screens);
  [Slice 7b.4 → The row list](./04-hub-shell-calls-logs.md#the-row-list),
  [Primitives this slice extends](./04-hub-shell-calls-logs.md#primitives-this-slice-extends)
  (`JSONViewer`'s title and body slots) and
  [For later slices](./04-hub-shell-calls-logs.md#for-later-slices);
  [Slice 7b.6 → For later slices](./06-per-turn-inspector.md#for-later-slices)
- The two docs this slice meets:
  [Slice 7b.7 → The parts shared with 7b.8](./07-probe-tab-captures.md#the-parts-shared-with-7b8-c9)
  and [An opened capture](./07-probe-tab-captures.md#an-opened-capture-c9);
  [Slice 7b.10 → Results in 7b.8's table](./10-probe-simulate.md#results-in-7b8s-table)
  and
  [The rest of the capture under a result](./10-probe-simulate.md#the-rest-of-the-capture-under-a-result)
- [tabs.md → Tab-strip overflow rule](../../../../ui/patterns/tabs.md#tab-strip-overflow-rule)
  and [Counts](../../../../ui/patterns/tabs.md#counts) (a trigger with a
  toned badge)
- [lists.md → Threshold](../../../../ui/patterns/lists.md#threshold),
  [Library choice](../../../../ui/patterns/lists.md#library-choice),
  [Empty list / table state](../../../../ui/patterns/lists.md#empty-list--table-state)
  and
  [No-results state](../../../../ui/patterns/lists.md#no-results-state-search--filter-narrowed-to-zero)
- [overlays.md → Sheet — API surface](../../../../ui/patterns/overlays.md#sheet--api-surface)
  and [Sheet — ARIA contract](../../../../ui/patterns/overlays.md#sheet--aria-contract);
  [color.md → Text-on-background](../../../../ui/foundations/color.md#text-on-background)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure),
  [Read-view immutability](../../../../code-conventions.md#read-view-immutability),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline);
  [dev-environment.md → Slot-aware commands](../../../../dev-environment.md#slot-aware-commands)
  and
  [Measuring on a release build](../../../../dev-environment.md#measuring-on-a-release-build)
  (a build that isn't a dev one ignores links, which the Hermes check
  meets)
- Lessons, the format:
  [Hermes lacks some recent builtins](../../../lessons-learned/hermes-missing-builtins.md)
  (what the base64 pair and the decoder may call),
  [Known-answer vectors can share a blind spot](../../../lessons-learned/known-answer-vectors-share-blind-spots.md#how-to-apply)
  (a sweep over the encoder and the decoder, not a few samples) and
  [`.toThrow(ErrorClass)` needs a typecheck beside it](../../../lessons-learned/tothrow-errorclass-needs-typecheck.md#how-to-apply)
  (criteria 1 and 5)
- Lessons, the table:
  [Wide-table scroll containment](../../../lessons-learned/table-scroll-containment.md#how-to-apply)
  (its example is these score tables),
  [Every RN-Web View is a stacking context](../../../lessons-learned/rnweb-view-stacking-context.md)
  (the name cell over the scrolled ones),
  [`className` on a Reanimated view is dropped](../../../lessons-learned/nativewind-classname-on-animated-view.md#how-to-apply)
  (a native half that moves cells by the scroll offset),
  [a `group` on a native `View` makes it a `Pressable`](../../../lessons-learned/nativewind-group-view-becomes-pressable.md#fix)
  (it would eat the row's press),
  [recording an animation frame by frame](../../../lessons-learned/layoutanimationconfig-skipexiting-gap.md#how-to-apply)
  (the Android check's films),
  [an assumed row height drifts from the drawn one](../../../lessons-learned/drag-height-constant-drift.md#always-measure-or-enforce)
  (one number for a row's style and the list's maths),
  [a layout corrected after its first frame](../../../lessons-learned/formrow-narrow-story-remount.md#how-to-apply)
  (no row is drawn before the width is known) and
  [`eslint --fix` merges a module and its `.native` sibling](../../../lessons-learned/eslint-fix-merges-native-sibling-import.md#how-to-apply)
  (the table's two halves and their tests)
- Lessons, Android's text and speech:
  [content-sized text wraps and clips](../../../lessons-learned/android-text-subpixel-wrap.md#how-to-apply)
  (cells, tags and marks),
  [a `View` with only a role and a label is flattened](../../../lessons-learned/android-flattens-labelled-views.md#how-to-apply)
  (the revived mark inside a row's button) and
  [a view keeps a label it no longer has](../../../lessons-learned/android-keeps-a-dropped-label.md#how-to-apply)
  (a row that keeps one element across two states)
- Lessons, the Sheet:
  [a plain `ScrollView` in a Sheet doesn't scroll by touch](../../../lessons-learned/plain-scrollview-in-sheet.md)
  (a long priced text) and
  [a portaled overlay outlives screen focus](../../../lessons-learned/portaled-overlay-outlives-screen-focus.md#how-to-apply)
  (the row Sheet, if a screen is pushed over the hub)
- Lessons, the compiler and the tests:
  [one `exhaustive-deps` suppression opts a component out of the compiler](../../../lessons-learned/exhaustive-deps-suppression-disables-the-compiler.md#how-to-apply)
  (the virtualized rows),
  [the unit project can't render RN-Web chrome](../../../lessons-learned/unit-project-no-rn-web-chrome.md#how-to-apply)
  (why the views are stories'),
  [a story's viewport reaches `useTier` late](../../../lessons-learned/storybook-viewport-usetier-async.md#how-to-apply)
  (every play waits for its tier) and
  [failed Storybook files with zero failed tests](../../../lessons-learned/storybook-load-flake-zero-failed-tests.md#how-to-apply)
  (criterion 28)

## Scope: in

New files sit in `components/diagnostics/probe/sections/` unless named
otherwise. File names here are the plan's to change, except the export
C9 pins. Views take their data as props; the view models are pure
functions of the payload in files of their own.

### First tasks: the format (C5)

**The unpack's decoder, whatever the check below finds.**
`decompressPayload` (`lib/probe/compress.ts:49-66`) stops calling
`TextDecoder`. On native that is Expo's JavaScript polyfill
(`expo/src/winter/runtime.native.ts:8`), which pops the bytes one at a
time through two arrays: about 1.2 s for a deep capture on a desktop,
against 0.06 s for a plain decoder.

- The slice writes a UTF-8 decoder of its own in `lib/probe`, one for
  every platform, so the tests on Node cover what Android runs.
- It isn't fflate's `strFromU8`, which calls the same polyfilled global
  whenever one exists.
- `TextDecoder` is its oracle in tests, on multi-byte text. Bytes that
  aren't UTF-8 throw a `CaptureDecodeError`; they never come back as
  another string. The checksum test before it stays.
- The write side keeps `TextEncoder`, which Hermes has of its own.

**Opening joins the bench.** `bench/probe-capture-cost.test.ts` prices
writing alone. It gains the opening of the same captures, light and deep
at both dimensions, in its parts (gunzip, checksum, text, `JSON.parse`,
the two guards) and as one `decodeCapture` call. The numbers go into
`probe.md` → Capture cost.

**The Hermes check.** It decides the vectors' encoding (R11), and
nothing in the format moves before it has run.

- A deep capture stores each row's vector as a JSON array of numbers
  (`lib/probe/payload.ts:153`). The candidate is base64 of its `Float32`
  bytes. On a desktop, for 1,070 rows at 768 dimensions, that took
  stringify and gzip from about 750 ms to 105 ms, and the stored size
  from 7.7 MB to 3.4 MB.
- It runs on the slot's emulator, in the app, on Hermes, from a non-dev
  bundle. A dev bundle's timings don't count and never decide this.
- A throwaway route on the pattern of `app/dev/hash-cost.tsx` runs it, and
  a non-dev bundle closes every way to one: `app/dev/_layout.tsx:5`
  redirects each route unless `__DEV__`, links are dropped by the same
  flag (`app/+native-intent.ts:10`, `lib/external-link.ts:10-11`), and so
  is the button to `/dev`
  (`components/app-settings/panels/diagnostics-tab-panel.tsx:57`). So for
  the run the redirect is lifted locally, with one of the two ways in.
  None of that is merged, the route included: `e2e/tests/dev-gate.spec.ts`
  pins the redirect, and stays unedited.
- It measures a synthetic capture from
  [the payload builder](#payload-fixtures-that-load-in-a-browser), which
  is built first: 1,070 rows at 768 dimensions, the five types keeping
  200, 200, 200, 120 and 60.
- It times, with each encoding and the new decoder: the write (vectors
  encoded, stringify, UTF-8 encode, gzip), the opening (gunzip,
  checksum, text, parse), the rebuild of every row's `Float32Array`, and
  one deep replay of the five types, whose share the rebuild is. It
  records the stored size too. The bench prints the last two on the
  desktop, over the same capture.
- Hermes has no `Buffer`. The app's 0.14.1 library carries the names
  `btoa` and `atob` and neither `toBase64` nor `TextDecoder` (read from
  the release `libhermesvm.so` at this doc's writing, not run). So the
  check compares at least those two against a table-driven encoder and
  decoder, and keeps the faster pair that gives the same bytes.
- **The gain holds** if writing a deep capture takes at most half as long
  as with number arrays, and opening one with its vectors rebuilt takes
  no longer (C5), both on the emulator. Otherwise it doesn't. The ratios
  decide: an emulator's absolute times don't count.

**If the gain holds,** one commit moves the format and raises
`CAPTURE_VERSION` once, to 9:

- `vector` on `CaptureCandidate` (`lib/db/probe-capture-types.ts:84`)
  becomes a string, and the version's comment (`:172-178`) names 9.
- `candidateOf` (`payload.ts:153`) encodes the bytes the candidate's
  `Float32Array` covers and no others: it can be a view into a larger
  buffer, though no production path makes one today, so the test builds
  the view by hand.
- `replayType` (`replay.ts:117-129`) decodes them
  ([where, and how often](#where-the-vectors-are-decoded)). An absent,
  empty or unreadable vector throws and names its row, as an absent one
  does today.
- The shape guard requires a non-empty string `vector` on every pool row
  of a deep capture, by type alone. It decodes none.
- The four places that pin the number move together:
  `lib/probe/payload.test.ts:407`, `summary.test.ts:154`,
  `read.test.ts:376` (with the refusal's text at `:380`) and
  `e2e/tests/retrieval-q4.spec.ts:143`. The last is a tripwire and stays
  a literal; the three unit tests read `CAPTURE_VERSION` from then on.
- Tests that build a row's vector by hand follow: `payload.test.ts`
  (`:581`, `:608`), `compress.test.ts` (`:182-200`, whose ratio comment
  also moves) and `parity.test.ts` (`:724-745`). One is outside
  `lib/probe`: `lib/pipeline/definitions/per-turn-retrieval.test.ts:2909`
  gives a deep row's vector a length of 2, and base64 of two `Float32`
  values is 12 characters.
- No column changes and there is no migration. A stored version 8 row
  lists as written by an older version, the state canon already draws.

**If it doesn't hold,** the encoding stays, `CAPTURE_VERSION` stays 8,
and nothing in that list is done. `probe.md` → Capture cost records the
measured numbers beside the lever they rule out.

No slice after this one changes a captured field.

#### Where the vectors are decoded

Recommended: in the replay, each time it runs, and nowhere else.

- **The payload keeps the stored string.** Opening a capture decodes no
  vector, since inspect reads none, and 7b.9's
  [`Export`](./09-probe-ways-in.md#export) writes the payload as it is.
  Typed arrays in the payload would reach its file as objects with one key
  per number.
- **Every edit in 7b.10 then decodes again, and it is a small part of what
  an edit costs.** A stand-alone copy of the two loops, timed on desktop
  Node 24 at this doc's writing over 1,070 rows, 200, 200, 200, 120 and 60
  of them kept, took:

  | Dimensions | Rebuild from numbers | Rebuild from base64 | Pairwise cosines |
  | ---------- | -------------------- | ------------------- | ---------------- |
  | 384        | 1 ms                 | 2 to 3 ms           | 47 ms            |
  | 768        | 1 ms                 | 4.5 to 5.5 ms       | 93 ms            |

  The cosines are MMR's, and every deep edit takes them again wherever the
  vectors were decoded. So keeping decoded vectors saves about a twentieth
  of an edit. Over this mix it doesn't move
  [7b.10's choice](./10-probe-simulate.md#first-task-what-one-edit-costs)
  between answering as the user types and after a pause.

- **The first task checks it with the real functions,** over that mix and
  with no edit, so that all five types are replayed: the bench's own
  fixture keeps about half as many pairs, and an edit that lifted a cut
  row, before 7b.10, got its type refused and skipped most of the work.
  7b.10's first task times its edit over the same mix.
- **If the rebuild is more than a tenth of a deep replay,** on the desktop
  or on Hermes, the decoded vectors are kept for as long as the capture is
  open instead: in `replay.ts`, by row, in a `WeakMap`, so neither the
  payload nor `simulateCapture`'s callers see it. The simulator's edited
  copy of a payload shares its rows (`simulate.ts:544-547`), so the key
  holds across edits. The numbers and the outcome go into Implementation
  notes, where 7b.10's first task reads them.
- **With number arrays kept,** `replay.ts` stays as it is.

### The shape guard proves what the sections read

The damaged state is 7b.7's, shown when `decodeCapture` throws, and a
section has no way to report a bad capture. So `assertCaptureShape`
(`lib/probe/validate.ts:123-220`) grows by the fields a section reads,
under its own rule (`:117-122`): a field earns a check where a consumer
would crash on it or take the capture for a sound one.

- **Queries:** `text` a string, `token_count` a finite non-negative
  number, `source` one of the four in `QUERY_SLOT_OF_SOURCE`.
- **Every pool row:** `drop_reason` one of the five; `sim_blend`,
  `recency_factor`, `pin_signal`, `chapters_old`, `kw_boost_value` and
  `final_score` finite; `mmr_score` and `mmr_rank` finite or null;
  `selected`, `bypass_triggered` and `chapter_boost_applied` booleans;
  `display_text` a string or null; `tokens_estimated` a finite
  non-negative number or null.
- **What a row was:** an entity's `entity_kind` and `status`, a thread's
  `status`, a chapter's `chapter_number`, a happening's
  `common_knowledge`, each against its enum or type.
- **Keyword matches:** `terms` an array of strings.
- **The rest:** `scan_text` a string; `prompt_buffer_tokens` and the
  five `stale_counts` finite and non-negative; the five numbers of every
  funnel finite and non-negative, except that under a bad budget that
  type's `tokens_used` and `type_budget` need only be a number or null.
- **The five keys of `params.retrievalBudgets` must be there, their
  values unproven as today.** An edit can repair a bad budget and can't
  supply a missing one: the simulator's merge walks the captured keys
  (`lib/probe/simulate.ts:213-221`). So a capture missing one opens as
  damaged.
- **`redundancy` and `redundancy_k` stay finite-or-null and no more.**
  Canon wants a capture with a bad pair to open and say so.

A pool row's fields are each proven alone: whether they agree with each
other stays the simulator's to test (`rankOrder`,
`simulate.ts:304-367`). The accepting cases of `validate.test.ts` put a
lore row's fields under every kind (`poolRow`), so that builder gains
each kind's own.

This settles most of a bullet in [triage](../../../triage.md), "The
simulator still trusts some of what a pool row holds". This PR cuts the
bullet to what is left, one row's nulled `sims` value.

### First task of the table: a fixed column on Android

The repo has never drawn a fixed column beside a virtualized list on
native, so this runs before any section is built. A throwaway route
draws 1,250 rows by 16 columns on the slot's emulator, and the result
goes into Implementation notes. It runs in a non-dev bundle, reached as
the Hermes check's route is: a dev bundle's slower JavaScript would put
names out of step on a shape that is sound.

- What React Native allows and doesn't: `stickyHeaderIndices` pins rows
  to the top, never a column, and not with `horizontal`. A vertical
  `FlatList` inside a horizontal `ScrollView` is allowed, but its first
  column scrolls away. So the name column sits outside the sideways
  scroller, or each row moves its cells, or its name back, by the scroll
  offset. The task picks the shape.
- **It has to prove, on the emulator:**
  1. **In step.** The name cell doesn't move sideways while the cells
     do, by drag and by fling, and in a screen recording of a vertical
     fling and of a sideways one no frame shows a name beside another
     row's cells. The header row's columns stay over theirs.
  2. **Virtualized.** The mounted rows stay a small window over the
     1,250 at the top, in the middle and at the end.
  3. **Opaque.** No scrolled cell shows through the name cell.
  4. **The gestures part.** A sideways drag moves the cells alone, a
     vertical one the rows alone, and a press at the end of a drag opens
     nothing.
- **If it holds,** the native half is built on that shape.
- **If no shape keeps the column in step,** the table's native half and
  the five type sections stop, and the developer gets it as a canon
  question: `memory-probe.md` asks that the name column stay put. This
  slice designs no fallback. The format, the guard, the web half,
  `Selected`, `Queries`, the strip and the notice go on meanwhile.

How smooth it feels is a physical device's to say
([Pending checks](#pending-for-the-manual-pass)).

### The table

- **One component, two halves** (`score-table.tsx`,
  `score-table.native.tsx`), with what they share in a third file: a
  header row, a name column that stays put, sideways scroll inside the
  table's own wrapper, and virtualized rows, through
  `@tanstack/react-virtual` on web and `FlatList` on native.
- **It knows nothing of probes.** It takes columns as data and rows of
  one shape (C9). A column has an id, a header, a width, an alignment
  and a function from a row to what its cell shows. 7b.10 adds content
  through the columns, and one optional tone per row to the table.
- **A row is the capture's own row, or one the simulator returned:**
  `{ captured }` alone, or a `SimulatedRow` as `simulateCapture` gives
  it. A test feeds the table's rows and columns those of an empty edit.
- **One accessor says which values a row shows:** the simulated ones when
  it has them, else the captured. Result, score, rank, blend, decay,
  keyword, the order, the filters and the revived rule all read a row
  through it; the similarities, age, pin and what the row was are always
  the captured. So 7b.10 hands over rows and changes none of these.
- **On web one element scrolls both ways.** A fixed column and a header
  row hold together only then, and only on real `div`s: React Native's
  types reject `position: 'sticky'`. The name cell needs a place above
  the scrolled cells, since every RN-Web `View` is a stacking context.
- **On native a plain horizontal `ScrollView` holds the header row and a
  vertical `FlatList`,** and each name cell is moved back by the scroll
  offset. The scroll event is attached natively
  (`Animated.attachNativeEvent`), not through `Animated.event`, so no
  scroll renders a name again at an offset heard late. What JavaScript
  knows of a cell's shift is fixed at its mount: the last offset heard.
- **Its rows and header sit on `--bg-base`, the hub's own surface.** R12
  allows a tinted row the base or the raised one: over the sunken one
  primary text on the danger tint falls to 4.32:1 in Catppuccin Latte.
  Nothing between the hub and a row paints `--bg-sunken`.
- **The name cell paints that surface, opaque, under everything it
  holds,** the hover, press and focus tints included, which are
  translucent. It draws in layers, surface then content, so
  [7b.10's row tint](./10-probe-simulate.md#results-in-7b8s-table) has a
  place between the two, and the row the same.
- **It reads its container's width, never the window's tier.** On a tablet
  7b.10 puts a column beside it, and a table laid out for the tier could
  no longer show name, result and score without scrolling.
- **It fills a parent of bounded height** and scrolls inside it, as
  `HubRowList` does. Rows are one line high and all alike in height. The
  capture is frozen while it is open, so nothing here anchors against
  inserts.
- **Only the table moves sideways.** The notices, funnel line, filters
  and strip stay where they are, at the narrowest width too.
- **Roles.** On web a `table` with its row count, `row`s with their
  index, `columnheader`s and `cell`s, the name cell its row's header.
  A press anywhere on a row opens its Sheet, and a button in the name
  cell, named for the row, takes the keyboard. The row that holds focus
  stays mounted. On Android a row is one element: a button whose label
  says the name, result, score and rank.

### Payload fixtures that load in a browser

The simulator's fixtures (`lib/probe/__tests__/sim-fixtures.ts`) need a
database. This slice builds payloads of its own, which 7b.10 reuses and
one of which 7b.7's stories open (C9).

- They come from the real ranker over candidates made in memory, through
  `buildCapturePayload`, so scores, ranks, drop reasons and funnels
  agree. None is written by hand.
- The set: light; deep, at a small dimension; with keyword matches,
  seated and cut, one of the cut in no pool; with revived rows, and a
  fresh top row above the bypass similarity that isn't one; one failed
  at each of the ten stages; the first turn of a story, its pools empty;
  a deep one with a pool past the pre-filter's cut; and full scale, 1,250
  happenings with six live queries.
- The builder is exported with them, so 7b.10 makes the captures its
  notices need the same way. It takes the pool's size per type, explicit
  rows, the vectors' dimension and options (the rows each type keeps
  follow from the ranker's cut of 200), and loads under Node too: the
  bench and the format's first task build their 1,070 rows with it, and
  so does 7b.10's.
- They read `CAPTURE_VERSION` and are deep-frozen, so a view that writes
  to one throws.
- They sit in `components/diagnostics/probe/`, where C9 puts the light one
  that 7b.7's stories share.
- A unit test holds each to production: it survives `compressPayload`
  and `decodeCapture` unchanged, and an empty edit of every one that
  didn't fail comes back faithful with no row changed.

### The type sections

Five sections, one per `RetrievalType`, of one shape: the funnel line,
the filters, the table.

- **Columns** are canon's per type, outcome first: name, result, score
  (`final_score`, before diversity), rank (`mmr_rank` plus one), then the
  inputs, with one similarity column per live query. A live query has
  text; an absent slot has no column. Blend, age, decay, pin, keyword
  and chapter boost come from the row; lore's priority is its captured
  pin times 100, rounded. Happenings with six live queries reach 16
  columns.
- **Every pool row is listed (R9),** with cut and below-threshold rows
  last, and nothing is summed into a line. At scale that is about 1,250
  rows.
- **Results,** one label per `drop_reason`, in canon's words:
  `✓ seated`, `below threshold`, `over budget`,
  `too large for the budget`, `cut before ranking`.
- **Filters,** `All`, `Seated`, `Dropped` and `Revived`. `view.rowFilter`
  is one value for all five tables (C9): `Seated` picked on Lore still
  stands on Happenings. The options are data: 7b.10 adds `Changes only`.
- **`Revived`, and the mark on a revived row's name, follow one rule,**
  over a row's shown rank, `mmr_score` and `bypass_triggered` and a
  minimum score handed to it, so that 7b.10 can apply it to simulated
  rows under an edited minimum. `bypass_triggered` alone isn't the rule:
  it is true for a fresh top row as well (`lib/retrieval/ranker.ts:113`).
  The rule: a ranked row that was bypassed, at or behind the first ranked
  row of any kind whose `mmr_score` is under the minimum, whatever the
  budget then made of it. A row cut before ranking is never revived,
  whatever its flag. The latch it needs
  is the ranker's own `walkBudget` (`ranker.ts:231-264`), run a second
  time with no row bypassed, never a copy of the loop.
- **The funnel line:** `pool → kept → above threshold → seated`, and the
  tokens used of the type's budget.
  - Pool, kept, seated, tokens and budget are the captured funnel's.
    Above threshold counts the ranked rows whose result isn't
    `below threshold`.
  - `seated n (m by keyword)` when the type has seated keyword matches.
  - Rows skipped for budget, when not zero, under the summary's rule:
    pool rows dropped `over_budget` or `candidate_too_large`, plus each
    cut keyword match no pool holds. `skippedForBudget`
    (`lib/probe/summary.ts:45-55`) becomes one export that answers for a
    type from its rows' results and its keyword matches, and the
    summary's total is its sum over the five, so a card and the funnel
    can't disagree. It takes rows, not a payload, since 7b.10 asks it of
    simulated ones.
  - Rows left out for having no fresh embedding, from `stale_counts`,
    when not zero.
  - It draws the figures it is handed and never clamps them: a simulated
    type can read `17 of 1 tokens`. One that wasn't recorded draws as
    `–` and is spoken "not recorded", here and in `Selected`.
- **The keyword matches,** on Entities and Lore: a collapsed block under
  the funnel line when the type has any, with each match in its stored
  order, seated or cut, its tokens, its priority and its terms. It
  explains `seated 5 (1 by keyword)` over four seated rows and shows a
  cut match no pool holds. Its open state is a key in `view.expanded`.
- **States.** An empty pool says there was nothing to rank, in the rows'
  place: its funnel line, its filters and the table's header row stay
  ([`lists.md`](../../../../ui/patterns/lists.md#empty-list--table-state)).
  A filter with no match shows the no-results state there. A type the
  pass never ranked, in a failed capture, says that nothing was ranked,
  in place of the funnel line, the filters and the table. Its keyword
  matches, if the pass had made any, stand above that line.

### The row Sheet

A row press opens the row's detail in a Sheet: the 440 px drawer on
tablet and desktop, the 95% Sheet on phone. `JSONViewer` already has
that frame with a free title and body (7b.4).

- **The score, worked step by step,** from the row and
  `params.ranker` in the order `score` computes it
  (`ranker.ts:82-135`): blend, decay with its age, pin, keyword,
  revival, chapter boost, then the score, the score after diversity with
  the minimum beside it, and the result. Blend always shows, and any
  other step only when it changed the running score, so the revival floor
  is often absent. The pin of a happening acts through its decay. A
  revived row's result line says it was exempted from the threshold,
  since its similarity is at least the bypass value. A row that reads
  `below threshold` over a score that isn't says it ranked behind one that
  is. The
  worked score equals the captured `final_score` on every row, which a
  test holds. The capture doesn't say which row caused the diversity
  penalty, and the Sheet claims nothing about it. The steps are a function
  of a row's shown values and a set of ranker parameters, since 7b.10
  works them with the ones an edit ran under.
- **The text the ranker priced,** `display_text`, whole, with its token
  cost, which includes the type's overhead.
- **A row cut before ranking** has no rank, no diversity step, no text
  and no cost, and the Sheet says so: only the rows the pre-filter keeps
  are priced.
- **The section hosts the Sheet, not the row,** which unmounts as it
  scrolls out of the window. The open row is the section's own state,
  never `view`'s, so a Sheet doesn't reopen with the hub.

### `Selected`

The default section: what went into the prompt, in injection order.

- **The total line:** tokens of memory, then the always-sent part
  (`prompt_buffer_tokens` plus every floor row) and the retrieved part
  (the five funnels' `tokens_used`).
- **Always sent,** canon's seven groups in canon's order, from
  `structural_floor[].source`; a floor group with no row is left out:
  the recent buffer, one figure that doesn't open; active and in-scene
  entities; their factions; the current location, a single row that
  doesn't open; held and loose items, one group with both counts
  collapsed and a `held` or `loose` tag per item; active threads; always
  injected, with a kind tag per row. An open group's key is in
  `view.expanded`. Names are the captured ones, never joined live.
- **Keyword matches,** the seated `keyword_injections` with the terms
  that matched, left out when there are none. Their tokens are in their
  type's figure, whose header names the share.
- **Retrieved, in prompt order:** entities, lore, happenings, threads,
  chapter summaries, each header its tokens of its budget, its ranked
  rows in rank order (`pools[type]` isn't sorted) with their kind,
  status, priority or number and their tokens. The view takes each type's
  seats and figures from the model beside it, so 7b.10 can hand it a
  result's.

### `Queries`

- **A block per slot,** Q1 to Q3 in place whether live or not, each with
  its text, token count, best match and a copy button (`copyText`,
  `lib/clipboard/copy-text.ts:27`). The emitted ones share one Q4 block:
  its head counts them out of `MAX_EMITTED_QUERIES` and totals their
  tokens, and each has its text, best match and copy button. An absent
  slot is a muted `not present this turn` row. On a capture that failed
  at `resolve`, `pre_read`, `sync`, `source_load` or `floor_queries` it
  reads `not built: retrieval failed first`, and so does the Q4 block.
- **Best match** is the highest similarity the query reached in any pool
  row, with that row's name. Both modes have it. On a failed capture it
  says its matches weren't captured whenever any of the five types was
  never ranked, so also when the chapters alone were ranked.
- **Q2 has no "built from" line (R10):** no field records which parts
  fed the digest, and the digest's own text names them. Q3 keeps
  `from the previous reply`, which its slot alone says.
- **The redundancy line** renders `classifyQueryRedundancy`'s answer
  (`lib/probe/redundancy.ts:34`) in canon's words, one form per class:
  none for a fixed slot; the two `not measured` texts, chosen by the
  failure stage; `ok`; `small_corpus`, which never warns; `warn`; and
  `invalid`, with the raw values printed by `String`, no `n of k`, and
  its reason. It reads the captured `redundancy_k`, never a literal 10.
  The `⚠` is `warn`'s alone; `invalid` has a danger mark of its own
  ([Tints](#tints-r12)).
- **The keyword scan text (R15),** at the end: a collapsed block, marked
  as never embedded, with the copy button. It is what a keyword boost was
  matched against. Its open state is a key in `view.expanded`. An empty
  one is drawn as an absent slot is. Only `resolve` and `pre_read`, which
  can fail before it is read, make it read
  `not built: retrieval failed first`.

### The failed capture's notice

Above every section's content for a capture with a `failure_reason`, in
the shared notice's danger tone: the headline, the reason's label with
the stage's label and `failure_detail` whole, wrapping, and what was
captured before it failed. It is the first thing inside the scroll of
`Selected` and `Queries`, and of a type that was never ranked, whole in
all three. Over a table it takes at most a third of the box and scrolls
inside itself, so a long detail leaves the table its rows. When a short
phone has no room for all of it, the opened keyword matches give way
first, then the notice, then the table.

- **The sections show what the payload holds,** as
  [`probe.md → Failed captures`](../../../../memory/probe.md#failed-captures)
  says, and switch on the stage for three things alone: how far the
  queries had got, whether the always-sent part was built, and whether the
  chapters were ranked. What each stage leaves, read off
  `buildCapturePayload` (`lib/probe/payload.ts`) and the pass
  (`lib/retrieval/run.ts:328-522`):

  | Stage                         | In the capture                                                                                                                 |
  | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
  | `resolve`                     | Nothing: three absent slots, and every count zero                                                                              |
  | `pre_read`                    | The recent buffer's tokens and the scan text, each if its read had finished                                                    |
  | `sync`, `source_load`         | The recent buffer's tokens and the scan text                                                                                   |
  | `floor_queries`               | Those, and what is always sent if it was built                                                                                 |
  | `query_embed`, `knn`          | Those, and the queries' texts                                                                                                  |
  | `rank_chapters`               | Those, the Q4s' redundancy, and keyword matches if the matching had finished                                                   |
  | `happenings_pool`, `rank_all` | Those, keyword matches and the ranked chapters. The other four types only when the fault came after `rank_all` had ranked them |

- **Which types were ranked** (`ranked.ts`): the chapters by the stage,
  from `happenings_pool` on, since an empty pool on a budget of 0 leaves
  no figure to tell by. The other four by what the capture holds:
  `rank_all` can fail before or after they are stored, and they are stored
  together, so one with a `pool_size` or `type_budget` other than 0 proves
  all four. When none has one, the capture can't tell whether they were
  ranked, and they count as never ranked.
- **The "captured before it failed" sentence names a part only when a
  section shows it.** A ranked type counts only when its pool holds a
  row, so the sentence can't promise a section that is empty.
- **The total line counts the always-sent part alone** and says that
  nothing was retrieved, unless a type was ranked. When the pass failed
  before that part was built, as at `sync`, the total is left out: the
  recent buffer alone isn't it. A seated keyword match
  whose own type was never ranked is listed, and no funnel holds its
  tokens, also when the chapters alone were ranked.
- **It offers no embedder fix (R17),** for any reason.

### The strip, and `CaptureSections`

- **The strip on desktop, a Select on tablet and phone,** by
  `tabs.md`'s rule for seven tabs, `Selected` first. Both take an
  optional mark per section, `approximate` or `refused`, with its words:
  the strip draws the glyph and speaks the words, the Select's option
  label says them (`Lore · approximate`). 7b.10 supplies the marks, and
  this slice's stories draw both.
- **`CaptureSections`** is exported from
  `components/diagnostics/probe/sections/` with C9's props,
  `{ capture, view, onViewChange }`. It is controlled: the section, the
  row filter and the open groups come from `view`, and every change is a
  whole new `ProbeView` through `onViewChange`. `view.expanded` isn't the
  sections' alone: 7b.10 keeps
  [the settings line's](./10-probe-simulate.md#the-settings-line) open
  state there under a key of its own (C9). So a change adds or removes one
  key and hands back every other, those the sections don't know included.
- **It fills the box of bounded height its host gives it (C9),** the strip
  at the top, the section under it. The box doesn't scroll itself: a
  table scrolls its own rows, and `Selected` and `Queries` scroll as a
  whole. Nothing above the sections scrolls with them.
- **It reads the payload alone,** never the row's summary. So a capture
  whose summary is damaged draws whole: its card doesn't open, and only
  [7b.9's arrival](./09-probe-ways-in.md#the-fourth-arrival-c2-c9) can
  open one.
- **It never writes to the capture.**
- **7b.10 adds one optional prop (C9),** for the simulation's outcome, the
  values it ran under, the marks, and the values panel as a node, and
  edits this component's layout to give that node its column on desktop
  and tablet. It also gives the table an optional tone on each row, for
  its tints. Without it every section draws as
  this slice ships it. This slice doesn't declare it; what it owes 7b.10
  is that the pieces can take a result, by the accessor, the rule's
  minimum score, the skipped count over rows, the steps' parameters, the
  strip's marks and the unclamped figures above. The strip stands over
  the section's own area, not inside it, because canon draws the tabs
  above both the table and the values panel.
- **The view types are the store's:** the sections import
  `ProbeSectionId`, `ProbeRowFilter` and `ProbeView` from `@/lib/stores`,
  as C9 writes them, and keep no copy.

### The parts shared with 7b.7 (C9)

If [7b.7](./07-probe-tab-captures.md#the-parts-shared-with-7b8-c9) has
landed they exist, and this slice uses them under its names. If not, this
slice builds them in `components/diagnostics/probe/`, as 7b.7's doc
describes them, and its names stand (C9):

- **`stageLabel`,** an exhaustive map from `CaptureFailureStage` to the
  ten labels under
  [Capture cards](../../../../ui/screens/memory-probe/memory-probe.md#capture-cards),
  with its strings in `probe.stages`;
- **the five type names** in `probe.types`;
- **one notice** with a `warning` and a `danger` tone over the repo's 12%
  tint of the fill, its text primary, on the base or the raised surface
  and never the sunken one (R12). Its content is children, not a string,
  since
  [7b.7's failed-write line](./07-probe-tab-captures.md#the-capture-list)
  has a `Logs` link inside its sentence. It has no button of its own,
  which `Banner` (`components/ui/banner.tsx`) requires;
- **one light payload fixture** that loads in a browser and reads
  `CAPTURE_VERSION`: the light one of
  [this slice's set](#payload-fixtures-that-load-in-a-browser).

**The `probe` locale group** goes directly after `placeholder` in
`locales/en/diagnostics.json` if this slice lands first, and `placeholder`
stays, since the placeholder tab reads it
(`components/diagnostics/placeholder-tab.tsx:9-27`). 7b.7 then replaces
`placeholder`. If 7b.7 has landed, this slice's `sections` joins its
group.

### The mount (C9)

Whichever of 7b.7 and 7b.8 lands second writes it. For this slice:

- **If 7b.7 has merged before this slice's PR,** or merges while it is
  open, the mount is in this PR: 7b.7's opened capture renders
  `CaptureSections` under its header for a capture that decoded, fed from
  the slot's `view`, in a box of bounded height that doesn't scroll itself
  and is keyed on the capture's branch and id, since a later arrival can
  put another capture under a mounted body. It deletes the copy of the
  view types, moves `opened-capture.stories.tsx` onto this slice's payload
  fixtures, and adds the E2E step to `diagnostics-probe.spec.ts`: from a
  card to a seated row in `Selected`.
- **If it hasn't,** 7b.7 writes all of that, and the sections show in
  stories alone. This slice leaves the `probe` placeholder tab and its
  copy as they are.

### Tints (R12)

The fills are the themes' own at the repo's 12% tint, as
`components/ui/banner.tsx:29` lays one; no theme slot is added.

- **The redundancy warning** sits on the warning fill's tint, its text
  primary and its `⚠` in warning text.
- **The invalid line** is primary text on the danger fill's tint, with a
  mark in the danger colour (`--danger-text`). The mark isn't the `⚠`,
  which stays the redundancy warning's. Danger text on that tint reads
  4.10:1 in the default light theme, under `color.md`'s 4.5, so R12 was
  amended.
- **No muted text on either:** over `--bg-base` it falls under 4:1 on
  the danger tint in seven of the ten themes.
- **Both lines sit on `--bg-base` or `--bg-raised`,** as the table's rows
  do on the first.
- A unit test computes each pair the slice draws in every theme from
  `themes` and `contrastRatio` (`lib/themes`). No pair is judged by eye
  alone.

### Canon, wireframe and docs this PR edits

Each wireframe change is in the commit of its doc edit. The passages:

- **`memory-probe.md`:**
  - Per-type tabs: the drawing lists rows where it summed them into two
    lines (R9), and its `↓` before `below thr.` goes, since Results has
    none; `Revived` says which rows it means, by the rule above.
  - Queries tab: the "built from" line and the sentence about which
    structural fields fed Q2 go (R10); the keyword scan block joins
    (R15). R12's two passages, in "Classification and rendering": the
    `warn` bullet's `--diff-mod` becomes the warning fill at 12%, and the
    `invalid` bullet's "danger tone (`--danger` on `--danger-bg`)"
    becomes primary text on the danger fill at 12% with a mark in the
    danger colour.
  - Selected tab: the drawing's current location is a row that doesn't
    open, as its text says.
  - Failed retrieval capture: the partial data per stage follows
    `probe.md`: the recent buffer from `sync` on, keyword matches from
    `happenings_pool` on. The sentence about remediation says there is
    none in v1, for any reason (R17).
  - From reader-composer: the 0.3 to 0.7 s figure, if the encoding
    changed. The passage around it is 7b.9's.
- **`memory-probe.html`:** the same: the two summed lines, `built from`,
  the scan block, a failed capture's sections, which it empties today,
  the current location, the count left out for no fresh embedding, and
  the two redundancy lines (`.amber`, `.invalid`). The rows' tints, the
  diff line and the values panel are 7b.10's; the header is 7b.7's.
- **`probe.md`:**
  - What gets captured: a query's "source pointer (which entry or
    structural fields produced it)" is its slot (R10). Under Keyword
    injections, "these rows never reach the ranker" is true of a seated
    match alone: one the budget cap cut stays in its type's pool and is
    ranked when a query found it (`rankPerType`,
    `lib/retrieval/ranker.ts:270-276`), so it can hold a candidate record
    as well as its injection entry. The developer approved this edit on
    2026-12-27; it is the same error as the code comment below.
  - Capture cost: opening, measured, beside writing; and the check's
    result, whichever it was.
  - Two traps, "one capture format": the guard proves what a screen
    reads as well as what the simulator would misread, and requires the
    five budget keys.
  - Failed captures: no embedder remediation in v1, for any reason
    (R17).
  - If the encoding changed: Capture format (the "about 18 MB of JSON per
    deep capture" a list would read, `:377-378`), Deep mode (what is
    stored, and its 40 to 80 times), Eviction (the 400 MB and 780 MB), and
    Capture cost's table, its account of JSON number arrays and its list
    of levers.
- **`observability.md` → Performance budget:** the 0.3 to 0.7 s figure,
  if the encoding changed.
- **`lists.md` → Virtual list:** the score tables, among the places it
  applies.
- **`color.md` → Text-on-background:** primary text on the 12% warning
  and danger tints, over `--bg-base` and `--bg-raised`.
- **`component-inventory.md`:** a row each for `CaptureSections`, the
  score table, the section strip, the row Sheet and the notice.
- **`lib/db/probe-capture-types.ts`, two comments.** The one that says no
  screen shows `keywordRetrieval` yet (`:161`) keeps its other half, why
  it is captured whole. `CaptureKeywordInjection`'s (`:88-91`) says these
  rows "never reached the ranker": that is true of a seated match, while a
  cut one stays in its type's pool and is ranked when a query found it
  (`rankPerType`, `lib/retrieval/ranker.ts:272-276`).
- **`triage.md`,** in "Small gaps beside the probe and the retrieval pass":
  the shape guard's bullet, cut to what is left; and "Two comments are
  wrong", which holds the second comment above and one 7b.7 fixes
  (`lib/probe/writer.test.ts`). If 7b.7 has landed this PR closes the
  bullet; if it hasn't, this PR cuts it to the other comment.

### Pending for the manual pass

Not blocking, and listed for the pass after Milestone 7c closes:

- on a physical phone, the table by drag and fling at full scale: its
  smoothness, its names after a filter tapped in mid-swipe, whether a
  press at the end of a drag opens a row, and whether a swipe right after
  a filter tap ever does;
- there too, the scan text of a long entry: opened, scrolled and copied;
- opening a deep capture on a physical device, and writing one, as part of
  the one `Deep` procedure (C5, R13);
- TalkBack over the table, the section Select, a row's Sheet and the
  failed notice, and in `Queries` and `Selected` over the redundancy lines
  and a figure that wasn't recorded;
- the sections on a release build, and in the packaged desktop app.

## Scope: out

- Listing, reading, opening and deleting captures, the two unreadable
  states, the header strip, the slot and its view types in the store,
  and Back: [Slice 7b.7](./07-probe-tab-captures.md). So is the line
  each decode logs for a capture another tokenizer priced, which it
  [lowered to `debug`](./07-probe-tab-captures.md#the-briefs-open-questions).
- `Export`, the reader's probe action, `Deep` with its constant, and the
  removal of `app/dev/probe-captures.tsx`, which this slice neither
  edits nor breaks: [Slice 7b.9](./09-probe-ways-in.md).
- Every simulated value, mark and row tint, `Changes only`, the diff
  line, the values panel, the settings line, `Simulate` with its reason
  on a failed capture, the notices for an inexact result, which marks
  the strip shows, and `CaptureSections`' fourth prop:
  [Slice 7b.10](./10-probe-simulate.md).
- The simulator, the redundancy classifier with its thresholds, and what
  a pass captures: shipped in 7b.2. No captured field is added.
- Links from a row into World or Plot: canon has none.
- Theme slots for tints: R12 adds none.
- Which row caused a diversity penalty, and which term gave a keyword
  boost: the capture stores neither.

## Acceptance criteria

Unit tests run with `pnpm vitest run --project unit <file>`, stories with
`pnpm vitest run --project storybook <file>`. Files with no folder are
under `components/diagnostics/probe/sections/`.

**The format.**

1. `lib/probe/compress.test.ts`: the decoder gives `TextDecoder`'s text
   for two-, three- and four-byte characters, for one straddling each
   offset of the decoder's own chunk edge, and for every payload fixture;
   the unpack works with `globalThis.TextDecoder` replaced by one that
   throws; a truncated sequence throws `CaptureDecodeError`. No file in
   `lib/probe` calls `TextDecoder` or `strFromU8` outside tests (review
   check).
2. `pnpm bench:probe` prints the opening's parts and total beside the
   writing's, light and deep at 384 and 768 dimensions, with the vectors'
   rebuild and a deep replay over the mix above, and `probe.md` → Capture
   cost holds the opening's.
3. In Implementation notes: the Hermes check's numbers, both encodings'
   write, opening, rebuild, deep replay and stored size, taken from a
   non-dev bundle, with the row mix; its outcome by C5's rule; and where
   the vectors are decoded, with the rebuild's share of a replay on the
   desktop and on Hermes. The replay came back with all five types. The
   diff holds neither the route nor a change to `app/dev/_layout.tsx`,
   `app/+native-intent.ts` or `lib/external-link.ts`, and
   `e2e/tests/dev-gate.spec.ts` passes unedited.
4. **If the gain held:** `CAPTURE_VERSION` is 9 and was raised once in
   the slice; `payload.test.ts` finds each deep row's vector to be the
   base64 of its own bytes, for a candidate whose vector is a view into
   a larger buffer too; `parity.test.ts` rebuilds it bit for bit,
   negative zero and a subnormal included, and refuses an absent, an
   empty and a malformed vector by the row's id; `simulate.test.ts`
   passes with its assertions unedited, so an empty edit still
   reproduces every captured trace, and a deep payload still holds its
   strings after one; `per-turn-retrieval.test.ts` still finds a vector
   on the deep row and none on the failed one; `read.test.ts` refuses a
   version 8 payload as an older format; `retrieval-q4.spec.ts` pins the
   literal 9 and passes on a fresh web build. **If it didn't:**
   `CAPTURE_VERSION` is 8, and `payload.ts`, `replay.ts` and the four
   pins are unchanged in the diff.
5. `lib/probe/validate.test.ts`: every field listed under
   [the shape guard](#the-shape-guard-proves-what-the-sections-read),
   absent and mistyped, is refused as a `CaptureShapeError` that names
   it; a capture missing one of the five budget keys is refused, and one
   whose budget is `null` opens; a capture with a `redundancy` of 1.2
   opens; what `buildCapturePayload` writes for a good pass and for a
   failure at each stage passes.

**The table.**

6. The Android check's result, each of its four proofs with its
   evidence, is in Implementation notes, with the shape chosen or the
   developer's answer.
7. `score-table.stories.tsx`, 1,250 rows by 16 columns at the phone,
   tablet and desktop viewports: scrolled sideways to the end, the name
   cell's left edge hasn't moved, the element at its centre is the name
   cell, each header is over its column, and the funnel line and filters
   beside the table haven't moved; fewer than 100 rows are in the
   document at the top, the middle and the end. In a container 345 px wide
   at the tablet viewport, name, result and score are in view.
8. The same story: a `table` whose row count is the filtered list's
   length plus one, `columnheader`s by name, and `row`s whose index is
   their place in the list plus one, the header being row 1, and not
   their place in the document; Tab reaches a row's button and Enter opens
   its Sheet; a row that holds focus is still in the document after it
   scrolls out. **Its surface,** on a light and a dark theme: the first
   painted background at or above a body row, the header row and a name
   cell is the theme's `--bg-base`, and the name cell paints it itself. `grep -n "bg-sunken" components/diagnostics/probe/sections/score-table*`
   prints nothing. 7b.10's tinted rows rest on this.
9. `score-table.native.test.tsx`: the native half renders the same
   columns from the same data, and gives a row one button whose label
   holds its name, result, score and rank.
   `score-table.native.window.test.tsx`: it mounts a window of the 1,250
   rows, fewer than 100, at the top, the middle and the end.

**The rows.**

10. `score-rows.test.ts`: all rows of a pool are listed once, with every
    cut and below-threshold row after the rest; each filter's rows;
    `Dropped` holds every row that isn't seated. The revived set is every
    bypassed row at or behind the first ranked row of any kind whose
    `mmr_score` is under the minimum: it holds one that seated and one that
    then went over budget, and not a fresh top row above the bypass
    similarity, nor any bypassed row ahead of that first one, nor a cut
    row whatever its flag. It follows the minimum
    score it is handed; the rows of an empty `simulateCapture` edit give
    the same order, filters, revived set and cells as the captured rows
    alone, and those of a lowered budget give the simulated result, not
    the captured one.
11. `score-columns.test.ts`: each type's columns, in canon's order, with
    one, three and six live queries; an absent slot leaves no column and
    doesn't shift the next one's value; happenings with six give 16; the
    rank shown is the captured one plus one; lore's priority is its pin
    times 100, rounded.
12. `lib/probe/summary.test.ts` and `funnel.test.ts`: over every
    fixture, the per-type skipped counts add up to
    `skipped_for_budget`; a cut keyword match no pool holds counts once,
    in its own type, and one a pool holds counts by its pool result
    alone; above threshold counts a revived row; the line shows skipped,
    stale and by-keyword counts only when they aren't zero, and draws 17
    tokens of a budget of 1 as they are.
13. `type-section.stories.tsx` (plays, by role and name): each of the
    five types; `seated 5 (1 by keyword)`; each of the five results; the
    revived mark on exactly the rows `Revived` keeps; an empty pool, a
    filter with no match, and a type a failed pass never ranked, each
    with its own words; at phone width name, result and score in view
    before any sideways scroll.

**The row Sheet.**

14. `score-steps.test.ts`: for every row of the simulator's fixtures and
    of this slice's, the worked steps end on the captured `final_score`
    exactly, under the capture's parameters; a chapter-boosted row, a
    revived one, a pinned lore row, a pinned happening and a
    common-knowledge one each show the steps that changed the running
    score and no other, so of two revived rows only the one the revival
    floor raised shows it, and both say on the result line that they were
    exempted from the threshold; a cut row has neither a diversity step
    nor a rank.
15. `row-sheet.stories.tsx`: a seated row shows its steps, its whole
    text and its cost; a cut row says it was never priced; on phone the
    Sheet is the bottom one; with a Sheet open, scrolling its row out of
    the window doesn't close it; closed, focus returns to its row.

**`Selected` and `Queries`.**

16. `selected-model.test.ts`: the seven groups in order, an empty floor
    group left out, held items before loose ones with both counts; the
    three totals, keyword matches counted once; retrieved rows in rank
    order from an unsorted pool; per ranked type, keyword matches and
    ranked rows add up to `tokens_used`.
17. `selected-section.stories.tsx`: a group opens and closes through
    `onViewChange`, and one named in `view.expanded` starts open; the
    buffer and the location don't open; a keyword match shows its terms,
    and its type's header the share.
18. `queries-model.test.ts`: live and absent slots, `Q4·1` onward
    numbered by the emitted queries, `2 of 3`; the best match over all
    five pools and none for an absent slot; the redundancy text for each
    class, both `not measured` texts by stage, and each of the six
    invalid reasons with its raw values.
19. `queries-section.stories.tsx`: an absent slot is drawn; copying a
    query and the scan text hands over their whole text; no block says
    "built from"; the scan block starts closed, opens through
    `onViewChange` and says it was never embedded; the warning has its
    `⚠` and `small_corpus` has none; `invalid` has a mark that isn't the
    `⚠`, and its text is in the primary colour.

**The sections as a whole.**

20. `section-strip.stories.tsx`: seven tabs on desktop, a Select on
    tablet and phone; an `approximate` and a `refused` mark show their
    glyph on the strip with the words in its accessible name, and the
    words in the Select's option.
21. `failed-notice.stories.tsx`: a capture failed at each of the ten
    stages shows the reason, that stage's label, the detail whole at its
    1,000 characters, by scrolling over a table, and a sentence that names
    what its sections hold;
    no button and no link is in it. If this slice builds the shared
    notice, a story of its own draws both tones with a link among the
    children, found by role and pressed. At `sync` `Selected` shows the
    recent buffer; at `happenings_pool` Chapter summaries shows its table,
    Entities says nothing was ranked, and `Selected` lists the keyword
    matches.
22. `capture-sections.stories.tsx`: opens on `Selected`; every change of
    section, filter or group goes out as a whole new `ProbeView` and
    nothing shows until the host passes it back; another section and
    back finds the filter and the open groups as they were; `Seated`
    picked on Lore stands on Happenings; with a key in `view.expanded`
    that no section knows, every `onViewChange` still carries it, after
    a group is opened, after one is closed, and after a change of
    section and of filter; each section runs over the deep-frozen
    fixtures, light, deep and failed, without throwing; in a box 400 px
    high the box itself never scrolls, on any section.
23. A unit test over the payload fixtures: each survives
    `compressPayload` and `decodeCapture` unchanged and is frozen, and
    an empty edit of each that didn't fail is faithful with no row
    changed.
24. A unit test over every theme: primary text on the warning and the
    danger fill at 12%, over `--bg-base` and over `--bg-raised`, reaches
    4.5:1, and each line's mark reaches 3:1 on its tint.

**Device, docs and gates.**

25. On the slot's Android emulator, recorded in Implementation notes: a
    synthetic deep capture at 768 dimensions, packed by
    `compressPayload`, decodes and opens in `CaptureSections`; the seven
    sections, the Select, a type table at full scale with its fixed name
    column, the row Sheet with hardware Back closing it, a copy and a
    failed capture work; no label loses a character at font scales 1.0
    and 1.3. With 7b.7 not landed, a throwaway dev route hosts it, in a dev
    bundle, since nothing here is timed.
26. Mutation checks, each recorded in the PR, turn their named test red:
    the revived rule replaced by `bypass_triggered` (10); a cut keyword
    match no pool holds left out of the funnel's count (12); a
    similarity column taken by its place among live queries instead of
    the slot's (11); the accessor answering with the captured values of a
    simulated row (10); `expanded` built from the sections' own keys alone
    (22); the name cell without its surface (7, 8); the
    table's wrapper on `--bg-sunken` (8); the pin or
    the revival step dropped (14); a pool's own order used for
    `Retrieved` (16); a widened guard check removed (5); a chunk edge
    that splits a character (1).
27. The canon, wireframe, inventory and triage edits under
    [Canon, wireframe and docs](#canon-wireframe-and-docs-this-pr-edits)
    are in the PR, each wireframe change in its doc edit's commit.
    `memory-probe.md`'s Queries tab names no `--diff-mod` or
    `--danger-bg`, words the `invalid` line as R12 does now, and has no
    "built from" line; the three `diff-*` names under Simulate mode are
    7b.10's to remove (review check).
28. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs`, `pnpm test:run` and `pnpm test:e2e` pass. On a
    many-core machine, where the whole Storybook project aborts
    ([parked](../../../../parked.md#the-storybook-project-aborts-on-many-core-machines)),
    the unit project runs whole and the stories in chunks.

**Second to land.**

29. **With 7b.7.** If [Slice 7b.7](./07-probe-tab-captures.md) has
    landed, or lands while this slice's PR is open: its opened capture
    renders `CaptureSections` from the slot's `view`, under the header,
    in a box of bounded height that doesn't scroll itself and is keyed
    on the capture's branch and id: a story at desktop and phone width
    scrolls a type table while the header and the strip stay, and a
    second capture opened under the mounted body shows none of the
    first's rows; `diagnostics-probe.spec.ts` goes from a card to a
    seated row in `Selected` and passes; the sections' copy of
    `ProbeSectionId`, `ProbeRowFilter` and `ProbeView` is gone and the
    store's are imported; its `stageLabel`, `probe.stages`,
    `probe.types`, notice and light fixture are used under its names and
    none exists twice; `opened-capture.stories.tsx` runs on this slice's
    payload fixtures; `locales/en/diagnostics.json` has one `probe`
    group with both slices' keys and no `placeholder`; and its exports
    in `lib/probe/index.ts`, its comment in `lib/probe/summary.ts`, its
    cases in `lib/probe/read.test.ts` and
    `lib/pipeline/definitions/per-turn-retrieval.test.ts`, and its edits
    to `memory-probe.md`, the wireframe, the inventory and `triage.md`
    are kept. If it hasn't: this slice builds the four shared parts
    under `components/diagnostics/probe/`, puts the `probe` group
    directly after `placeholder`, leaves
    `components/diagnostics/tabs.ts` and the `placeholder` group
    untouched, and its PR's description names the four parts and hands
    the mount and its E2E step to 7b.7.
30. **With 7b.9.** If [Slice 7b.9](./09-probe-ways-in.md) has landed, all
    of this is still there after the rebase, checked by name, since a
    story or a case a rebase drops turns nothing red:
    - in 7b.7's opened capture and tab body, its `Export` button with its
      confirm, the `missing` state and the arrival's empty pane, beside
      this slice's mount;
    - in `opened-capture.stories.tsx`, moved onto this slice's fixtures,
      its `Export` stories (its criterion 20), and
      `no-capture.stories.tsx` as it left it;
    - its cases in `lib/probe/read.test.ts`, and its exports in
      `lib/probe/index.ts`;
    - in `diagnostics.json`, its `noCapture` group and its export keys in
      `probe.capture`;
    - in `probe.md`, its sentence about the checkbox in Capture cost
      (`:457-466`) and its sentences in Deep mode on when `Deep` can be
      asked for and where it isn't offered;
    - in `memory-probe.md`, its wording of the `Deep` passage (`:635`) with
      only the figure changed, and its edits to `memory-probe.html`;
    - its edit to `observability.md` (`:1720`) beside this slice's
      (`:1742`), and its rows in `component-inventory.md`.

    If it hasn't: Capture cost keeps "reachable only from a developer
    affordance today" and Deep mode its sentence on when it is asked for,
    both 7b.9's to change, whichever way the encoding went.

31. **With Milestone 7c.** If
    [Slice 7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md),
    [7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md),
    [7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
    or [7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md)
    has landed, `component-inventory.md` keeps the rows it added or
    changed; if none has, this slice's rows go in alone.

## Tests

- **Unit (vitest, `--project unit`).** Everything derived from a payload
  is a pure function with a test: rows, columns, funnel, revived, steps,
  groups, queries, the captured-before sentence. The decoder, the guard
  and the encoding are `lib/probe`'s own tests. The unit project can't
  render RN-Web chrome, so views are stories'; the native table has two
  jsdom test files, as `row-list.native.test.tsx` is one. Every new
  assertion is mutation-checked.
- **Stories (`storybook` project, plays).** Every state named above at
  phone, tablet and desktop, over the frozen payload fixtures, and the
  table at full scale.
- **E2E (desktop).** One step, with the mount. `retrieval-q4.spec.ts`
  moves its literal if the format was bumped.
- **Bench.** Writing, opening, the vectors' rebuild and a deep replay, on
  a desktop; it asserts nothing. The cost of one edit is 7b.10's own.
- **Device.** Two first-task checks and one closing one on the slot's
  emulator. None needs a physical device, and none blocks on the manual
  pass.

## Open questions

None open. Planning settled each question this doc carried; the answers
are in [Implementation notes](#implementation-notes).

## Implementation notes

### Developer decisions

- **Keyword matches have a block of their own (D1).** Entities and Lore
  list each match under the funnel line, seated or cut, in stored order.
  The brief left a cut match that no pool holds shown nowhere. Stored
  order is the order they were offered the budget in. It isn't priority
  order: a cascade starts that over at each depth, and the depth isn't
  captured.
- **`Revived` is the rows the bypass exempted from the threshold (D2):**
  the bypassed ones at or behind the first ranked row of any kind under
  the minimum, not every bypassed row. The Sheet keeps two effects apart.
  The score floor is a step only when it raised the score, which is rare,
  and the exemption has a line of its own under the result.
- **The fixed column ships in its repaired shape (D3).** The plan was to
  try one native shape and go to the developer if it failed. It failed,
  the developer allowed one repair, and that missed the mark too. The
  developer then took the repaired shape and accepted what is left, two
  faults and no other. When a filter is tapped in mid-swipe, the names of
  the rows on their way out can slide for a moment. And, rarely, while the
  app is busy, new rows can be drawn with their names out of place until
  the next swipe. [The record](#two-checks-on-the-emulator) is below, and
  [the closing check](#the-closing-device-check) looked for other kinds.
- **A failed capture says what wasn't captured (D4).** Best match over the
  chapters alone would name the wrong row, and "not present this turn"
  would blame the slot for a stack that was never built. Over a table the
  notice takes a third of the box at most.
- **The guard proves what other slices read too (D5):** the header's
  entry, chapter and excerpt, the settings line's fields, the tokenizer.
  So no later slice has to edit it.
- **An empty pool keeps its filters and header row (D6),** as every empty
  table does. The brief had dropped them.
- **A capture written under a bad budget opens,** since an edit in 7b.10
  can repair one. Where a type's own budget isn't a finite number of 0 or
  more, the guard lets that type's `tokens_used` and `type_budget` be null
  or negative; a missing budget key is still damage. A missing figure
  draws as `–`, spoken "not recorded", and so does every total in
  `Selected` that would include it. A negative one is drawn as it is. The
  card's stored totals add up the finite figures alone, since the
  summary's schema takes numbers only, so a card can show a sum where
  `Selected` shows `–`.
- **A deep capture is stored without compression,** decided on
  [what it costs](#what-it-costs). The price is disk, about 570 MB in
  place of 390 for a hundred of 1,190 rows at 768 dimensions
  ([more with either](../../../../memory/probe.md#eviction--fifo-at-100-captures-per-story)),
  and story text that can be
  read in the file as it stands. The unpack in steps was left for the day
  `Deep` comes to Android. Both are measured
  [below](#two-checks-on-the-emulator).

### The brief's open questions

Three of them are D1, D2 and D4 above. The rest:

- **Order.** Three bands: ranked rows by rank, those below the threshold
  by rank, then the cut ones by score. By rank alone a dropped row could
  stand between two seated ones, since a revived row can rank behind it.
  Columns don't sort.
- **While the rows scroll down,** the header row, the funnel line and the
  filters stay.
- **Room at the tablet's 640 px,** which 7b.7 left to the mount: in a
  browser window 800 px high the table shows at least three rows, with a
  failed notice and opened keyword matches above it.
- **Widths.** Each column has a fixed one, sized for its longest text. The
  name takes what result and score leave of the container, between 96 and
  280 px.
- **Entities' kind and status** are one column.
- **Numbers** read `0.93`, with a dot in every language. In the Sheet the
  score after diversity and the minimum have three digits, and a score
  just under the minimum is cut, not rounded, so that it can't read as
  equal to it.
- **Best match.** A tie goes to the earlier type, then the earlier row.
  Five empty pools read "No match: there was nothing to rank". A row
  seated by keyword is in no pool, so it is never named.
- **Missing Q4s** are one row for all three.
- **A common-knowledge happening** shows `–` for age, decay and pin.

### What differs from the brief

- **The mount came with this slice,** since 7b.7 landed first, and so did
  the E2E step from a card to a row the turn seated.
- **A change of the view is refused once the slot names another capture**
  (`withViewOf`, `opened-capture.tsx`). A press can land late, and would
  give the next capture the last one's section and filter.
- **The table's least height is worked out** from the heights above it
  (`table-minimum.ts`), not left to flex. Flex alone was right in a
  browser, but in Yoga, run by itself, it left the table ending 55 to
  197 px below the section. Short of room, the opened keyword matches give
  way first, then the failed notice, then the table.
- **The result colours are the wireframe's:** `✓ seated` green,
  `over budget` amber, `too large for the budget` red, the other two in
  the row's own colour. The brief named none.
- **The Sheet says what a row is under its name,** not beside it:
  `JSONViewer`'s title is a plain string that names the dialog.
- **When the always-sent part wasn't built, `Selected` has no total
  line.** "0 tokens always sent" would have been a claim, and so would the
  recent buffer's tokens alone.
- **The failed notice names a part only when a section shows it.** A
  ranked type counts once its pool holds a row: a story with no closed
  chapter has its chapters ranked over nothing. A keyword match always
  counts, since a type that was never ranked lists its own.
- **Canon drew a revived row where none can be,** at rank 3 with a seated
  row behind it. `memory-probe.md` and the wireframe have it sixth now.
- **Two shared components changed.** `JSONViewer` takes
  `onCloseAutoFocus`, so that focus returns to the row, and names its ×
  "Close" over a body its host gives it, so in the call log's and the
  logs' Sheets too. `JSONBlock`'s
  `Copy` is 44 px high on phone, and a block there at least 56 px, for
  every screen that shows one.

### Provisional decisions

The developer hasn't ruled on these, and may overrule each.

- **Nothing guards against a swipe that opens a row** (the coordinator).
  The trials counted 1 in 186 swipes, 3 in 84 and 11 in 160, all sent with
  `adb shell input swipe`, which over a frozen app can
  [land as a tap](../../../lessons-learned/adb-input-swipe-becomes-a-tap.md).
  The same swipes through the emulator's touch screen opened none in 168,
  of which 103 reached a row (185 of 192 with `input swipe`).
  The alternative is a few lines: a press that ends more than 10 dp from
  where it went down opens nothing. With `input swipe` it let 0 of 192
  through, against 16 of 192 without it, and lost none of 80 taps. It has
  to refuse a long distance, not ask for a short one: TalkBack's press has
  no position.
- **On a small phone the failed notice over a table can shrink to
  nothing.** It stays whole in `Selected`, where a capture opens, and in
  `Queries`. The alternative is a floor of about two lines, which costs
  the table its last visible row. With keyword matches above the table it
  takes a fault after all five types were ranked, where next to nothing
  runs (`lib/retrieval/run.ts`). Without them, over the chapters, the
  notice has 95 px in a section 331 px high (a screen of 360 × 640), 23 in
  one of 259 and 4 in one of 240 (in Chromium).

### Two checks on the emulator

- **The vectors' encoding (C5, R11).** Measured on `Aventuras_Slot_2`
  (Android 16), in the app, from a non-dev bundle, over 1,070 rows at 768
  dimensions: pools of 297, 297, 296, 120 and 60, keeping 200, 200, 200,
  120 and 60. The five types all came back from the replay.

  | Medians of two processes | Number arrays   | Base64        |
  | ------------------------ | --------------- | ------------- |
  | Write                    | 13941, 13800 ms | 2215, 2220 ms |
  | Open, vectors rebuilt    | 3663, 3655 ms   | 1388, 1398 ms |
  | Rebuild alone            | 12, 10 ms       | 229, 227 ms   |
  | Deep replay              | 3788, 3740 ms   | 4005, 3957 ms |
  | Stored                   | 7.82 MB         | 3.52 MB       |

  The base64 replay is derived: the number replay, less the number
  rebuild, plus the base64 one. By C5's rule the gain held, so
  `CAPTURE_VERSION` is 9. Base64 here is the `btoa` and `atob` pair,
  which was faster than a table-driven one that gave the same text.

- **Where the vectors are decoded.** In the replay, each time it runs: at
  768 dimensions the rebuild is 0.063 of a deep replay on the desktop and
  0.057 on Hermes (0.070 and 0.057 at 384), against a limit of a tenth.
  7b.10's first task starts from this.

- **A deep capture is stored uncompressed** (the developer, after the cost
  pass). Opening one was the only figure over its mark: base64 hardly
  packs, so the gzip cost most of the time and saved 30 %. It is still a
  gzip, at level 0, so `CAPTURE_VERSION` stays 9 and one stored compressed
  still opens. A light one is compressed as before. The encoding's figures
  above are from before this, both encodings compressed. A JSON whose
  length is a multiple of 65,535 bytes gets one space more: fflate 0.8.3
  packs that length at level 0 with a second last block, which other
  unpackers refuse, its own streaming one included.

  | 1,190 rows, 768 dimensions    | Compressed   | Uncompressed |
  | ----------------------------- | ------------ | ------------ |
  | Stored                        | 3.96 MB      | 5.69 MB      |
  | Emulator, longest block       | 1,425 ms     | 619 ms       |
  | Emulator, sections shown      | 1,819 ms     | 1,023 ms     |
  | Emulator, packing, three runs | 2.5 to 2.9 s | about 0.5 s  |
  | Desktop app, longest block    | 130 ms       | 55 ms        |
  | Desktop app, sections shown   | 174 ms       | 88 ms        |

  Medians of five openings at `d1800cdfc`, the emulator on a non-dev
  bundle. Packing is the stringify, encode and gzip alone, never a whole
  turn's write.

- **The unpack in steps waits for the day `Deep` is offered on Android.**
  619 ms is still over the emulator's mark of 500, and a phone may be
  slower. Tried and left out: fflate's streaming `Gunzip`, handing the
  thread back after each 200 ms or so, about 60 lines.
  - On the emulator its longest block was 296 ms with the sections shown
    at 2,023 ms, and 311 and 1,079 over an uncompressed capture.
  - It makes `decodeCapture` asynchronous, and C5, C9 and the opened
    capture's read all rest on its being one call.

- **The fixed name column on Android.** One shape was tried and it
  failed: a vertical `FlatList` inside a horizontal
  `Animated.ScrollView`, the header row in the same scroller, each name
  cell moved back by React Native's own native-driven `Animated`. A
  script scored every recorded frame, after it had failed a shape known
  to be broken.
  - The plan's eight films: 0 of 1,348 frames off; 34, 67 and 50 of 1,250
    rows mounted at the top, the middle and the end; no cell seen through
    a name, and no name beside another row's cells.
  - What failed it, rows being replaced or mounted while JavaScript was
    busy: a name off after the table had stopped, in 1 of 139 rests at
    normal emulator speed and 6 of 55 slowed, and in 11 of 2,848 frames
    while it moved. The cause, shown for the header and for rows at rest:
    React Native renders the animated views again after a scroll, with
    the offset JavaScript last heard.
  - One repair, which the developer allowed: the scroll event attached
    with `Animated.attachNativeEvent`, so that no view is rendered again
    with a late offset. The header's name was never off again, and
    slowed, on the same two gestures, 0 of 31 rests were off against the
    first shape's 14 of 35 filmed the same hour. It still missed the mark
    of none: 1 of 61 rests on a loaded host, and one row change that drew
    new rows 22 px off.
  - While it moved, the repair had 16 of 5,051 frames off. It was no
    better after a filter change, and worse by time on screen: 1.51 s
    against the first shape's 1.09 s per 60 swipes.
  - The developer's answer is to ship the repaired shape and accept what
    is left. `score-table.native.tsx` is that shape: a plain horizontal
    `ScrollView`, the scroll position attached natively, and what
    JavaScript knows of a cell's shift fixed at its mount.

### The closing device check

In the hub on the slot's Android emulator (API 36), a debug client on a
dev bundle (seven of the films on a non-dev one), at font scales 1.0 and
1.3, on screens of 411 × 914 and 360 × 640 dp. The captures were opened
from the list. The payload builder made them and the writer's own
functions packed them; no turn on the device wrote one. The walk ran at
`ee5dce8d3`, before the last small fixes, which were not walked again: one
gap of 12 dp in every section, no total line when nothing was read, and
deep captures uncompressed.

- **Every section, the Select, a row's Sheet with hardware Back, `Copy`
  and a switch of the hub's tab** work as canon says, over a deep capture,
  light ones, two failed ones, one with 1,250 happenings and one written
  under a bad budget.
- **The name column showed the first accepted fault and no other.** In 26 films
  of drags, flings and filter taps, 7 of 26,717 frames had names off, by 2
  to 34 px for about a tenth of a second, each time in rows on their way
  out after a filter tap. At none of 193 rests was a name off, and no name
  stood beside another row's figures. New rows drawn out of place, which
  the trial had once in 539 row changes, didn't show in about 150.
- **Rows that grow from 28 to 44 dp,** as when a fold closes, keep the same
  row at the top.
- **The phone has more room than expected.** In all 20 cases the table
  ended where its section does. In a section 283 dp high, under a failed
  notice and closed keyword matches, it got 110 dp where a browser had
  given 89. At 360 × 640 dp the last row can be reached in every case.
  Over a type with keyword matches the table is 140 dp high there, or 116
  with them open. On a failed capture the notice is 12 dp or nothing, and
  the tightest case, with the matches open at 1.3, leaves the table 68 dp,
  which shows half a row at a time.
- **No label lost a character.** At 1.3 `Copy` covers about half a letter
  of the text beside it, an older fault of the shared block
  ([triage](../../../triage.md)).
- **A long table fills a dev bundle's memory.** One pass through the 1,250
  rows took the app from 1.2 to 2.1 GB, 2.4 after two size changes, and it
  stayed there. Android killed it once, after a long session. A non-dev
  bundle went from 1.0 to 1.2 GB and back to 1.1.

Not covered: a physical phone, TalkBack, a release build and the packaged
desktop app.

### What it costs

The longest block of the JS thread in ms, the median and the maximum of
five runs, over captures at the pool caps. The marks were 500 on the
emulator and 100 on desktop. Measured at `d1800cdfc` with 7b.7's method:
React Native's long tasks on a non-dev bundle, and the gaps of a message
loop in the production desktop bundle, where under about 30 means nothing
to see. The second row is the change as tried on that commit.

| Action                                      | Emulator      | Desktop   |
| ------------------------------------------- | ------------- | --------- |
| Opening a deep capture, compressed          | 1,425 / 1,509 | 130 / 145 |
| The same, uncompressed, as it ships         | 619 / 672     | 55 / 67   |
| Opening a light capture                     | 238 / 267     | 25 / 49   |
| One with 1,250 happenings, in a new process | 435 / 448     | 29 / 34   |
| To `Happenings`, 1,250 rows                 | 126 / 129     | 24 / 74   |
| Back to `Selected`, about 175 rows          | 283 / 284     | 27 / 45   |
| `Dropped` to `Seated`, the slowest filter   | 227 / 232     | 24 / 28   |
| A row's Sheet, opened on a long text        | 101 / 102     | 33 / 44   |

`Selected` draws all its rows at once, about 1.5 ms each on the emulator
and up to 2.5 in a new process. The score tables draw about twenty,
whatever their pool holds.

### For later slices

- **7b.10, the table:** it draws what it is given. A column's `cell`
  returns a node and its `width` comes with it, so a wider cell is the
  column's to ask for. `rowLabel` is all a row says on Android and its
  button's name on web, so a mark's meaning goes there too. A row tone
  goes between the name cell's surface and its content.
- **7b.10, a result:** `TypeSection` takes `data` (rows, funnel, ranker
  values) and `filterOptions`, each option with its own empty wording, and
  `SelectedSection` takes `seats`. `shown(row)` is the one way to a row's
  result, score and rank. `revivedSet` takes the minimum, and
  `explainScore` and the column builders the ranker values: pass the ones
  the edit ran under. `data.rows`, like the `rows` of `funnelOf`, is a
  type's whole pool, never a filtered list. A type left out of `seats`
  shows its captured rows.
- **7b.10, what redraws the table:** its rows are memoized on `columns`,
  `name` and `rowLabel`, which `TypeSection` builds once for a type, its
  queries, ranker values and revived rows. Hand it a new `data` or ranker
  object only when the result changed, or each edit redraws every row on
  screen.
- **7b.10, the payload's identity** holds over two hubs too: the second
  to open a capture shares the first one's read (`use-opened-capture.ts`).
- **7b.10, a bad budget's figures:** `tokens_used` and `type_budget` are
  typed `number` and can be null. Read them through `storedFigure`
  (`figure.ts`).
- **7b.10, a notice over a table** goes in as `TypeSection`'s `notice`, a
  direct child of its root, and has to be able to shrink and scroll, as
  `FailedNotice` is with `capped`. A plain `ProbeNotice` can't. In a
  stand-alone run of React Native's Yoga over stand-in boxes, a notice
  92 px high that doesn't shrink, over a closed keyword block, put the
  table's end 71 px below a section 331 px high (a screen of 360 × 640).
- **7b.10, the strip:** `SectionStrip` takes `marks`, each with its own
  words, and this slice added no key for them. On web the shared Select
  shows four of the seven options, so a mark's words can be out of sight
  ([triage](../../../triage.md)).
- **7b.10, `view.expanded`:** the sections' keys are `scan`,
  `floor:<source>` (`floor:items` for held and loose items) and
  `keyword:<type>`. Any other key survives every change they make.
- **7b.10, `focusRow`** does nothing while the table is covered, and
  nothing at all on Android.
- **7b.10, a `TypeSection` whose `type` changes in place** keeps the last
  type's scroll offsets. `CaptureSections` keys it by section.
- **7b.10, its numbers:** its doc draws `▲.93 was .93`; the app writes
  `0.93` (`formatScore`).
- **7b.10, its captures:** `buildFixtureCapture` makes them, with `patch`
  for what no writer produces. `TIMING_MIX` is the mix the encoding check
  timed (1,070 rows), and not the cost table's. A deep replay over it takes
  about 4 s on the emulator.
- **7b.9 and 7b.10, the header:** an opened capture's takes 193 to 213 px
  of the height at 360 px wide. Every line added there comes off the
  table.
- **7b.9, the `Deep` procedure:** its doc speaks of compressing a deep
  capture, which is stored uncompressed now. If a phone freezes for over
  about half a second on opening one, the unpack in steps is the likely
  fix.
