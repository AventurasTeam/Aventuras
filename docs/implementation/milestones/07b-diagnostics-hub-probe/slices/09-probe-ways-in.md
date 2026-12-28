# Slice 7b.9 — The ways in: the reader's action, `Deep`, the activation link, Back

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** [Slice 7b.7](./07-probe-tab-captures.md): the hub's
  `probe` slot and the one function that opens a capture, the opened
  capture with its header's action row, the registry entry's `back`, the
  tab's read port, `readTurnBoundaries` with each create's action id, and
  Story Settings' Probe section. Everything else it stands on has merged
  (7b.2, 7b.4, 7b.5, 7b.6).
- **Blocks:** none.
- **Contracts:** builds the fourth arrival of
  [C2](../milestone.md#c2--the-hubs-shell) and the `Deep` bullet of
  [C5](../milestone.md#c5--the-probe-capture-and-the-simulator); consumes
  [C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount).
  Follows [C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon), whose dev-route removal is this
  slice's.
- **Rulings,** decided 2026-12-27 and not reopened here
  ([Open questions](../milestone.md#open-questions)): R6 (the mouse's
  Back), R7 (the leave guard), R13 (`Deep`), R14 (the activation link),
  R18 (a capture not written yet), and that a capture's `Export` is built
  here.
- **Unordered with two slices of this milestone (C7).** The second to
  land rebases and keeps both.
  - [Slice 7b.10](./10-probe-simulate.md) (criterion 33): 7b.7's tab body,
    `capture-header.tsx` with `opened-capture.stories.tsx`, and its `back`
    module with `probe-back.test.tsx`; the hub store's files, where each
    adds to the slot's `open`; `DEEP_CAPTURE_OFFERED`;
    `e2e/locators/diagnostics.ts`; the `probe` group of
    `diagnostics.json`; and `memory-probe.md`, `memory-probe.html`,
    `probe.md` and the inventory.
  - [Slice 7b.8](./08-probe-inspect.md) (criterion 34): 7b.7's opened
    capture and `opened-capture.stories.tsx`, where it writes the mount;
    `probe.md` → Deep mode and its deep-cost paragraph; the figure in
    `memory-probe.md`'s `Deep` passage, and `memory-probe.html`;
    `observability.md`; `lib/probe`'s barrel and `read.test.ts`; the
    `probe` group of `diagnostics.json`; and the inventory.
- **After 7b.7, so no pair:** `lib/probe/read.ts`, `delete-branch.ts`,
  `delete-story.ts` and `per-turn-retrieval.ts`, which it edits first;
  and `probe-section.test.tsx`, which takes one case and whose component
  this slice doesn't edit.
- **Unordered with Milestone 7c,** none of whose slices had merged on
  2026-12-27 (criterion 35):
  [7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
  on the reader route;
  [7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
  on `locales/en/reader.json`;
  [7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
  on `locales/en/settings.json` and `app-settings.html`;
  [7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md)
  on `app-settings.md`;
  [7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)
  on `per-turn-retrieval.ts`;
  [7c.3](../../07c-story-settings-memory-engine/slices/03-classifier-panel-piggyback.md)
  and 7c.5 on `e2e/harness/seed.ts`, and both with
  [7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
  on `observability.md`'s emission inventory; and
  [7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md),
  7c.2, 7c.7 and 7c.9 on `component-inventory.md`.
- **Size:** about 23 tasks. The deep request and its call sites 2; the
  offered constant and the checkbox 2; the arrival in the store, with its
  race tests 2; the entry rule, two reads and the port 1; the tab's half,
  with what leaving the tab and the hub consumes 1; the missing state,
  its second look, Back and subtitle 2; the card's action 1; the
  reader's bridge and press 1; the export file and the shared save 1; the
  confirm and the button 1; the activation link 1; the mouse's Back 1;
  the leave guard 1; the dev route 1; E2E 2; the emulator pass and the
  pending procedure 1; canon, wireframes and inventory 1; mutation checks
  and gates 1. It stays one slice: every part is a way into or out of the
  same tab, and none frees an edge another slice waits on. If the plan
  lands well past that, the split is two stacked PRs: the reader's side
  (the arrival, the action, `Deep`) below; the two navigation fixes, the
  activation link, export and the dev route above. 7b.7's own overrun
  split would hand this slice Story Settings' stats, buttons and
  failed-write line; its Implementation notes say whether it did.

## Goal

From a turn in the reader, one press opens the capture behind it, on
whichever branch it was taken. A tick beside Send makes the next capture
a deep one. App Settings leads to the story's Probe switch, a capture
saves as a file, and Back does what it says on every way in: the mouse's
steps an open detail back as ← does, and a story's screen stops asking
to cancel a turn that nobody is leaving. The development route that stood
in for all this goes.

## Background

The probe's tab is reached so far from the hub's strip and from Story
Settings. The reader knows an entry and its branch; a capture holds its
run's action id and names no reply. The two meet on the action id in the
reply's create delta. Finding it takes a database read, so the press
can't name its target up front, as the shipped arrivals do.
The deep request is one flag for the whole app with no way to withdraw
it (`lib/probe/mode.ts`), and only the development route sets it. Two
navigation faults that were rare became ordinary once the probe's tab
linked to Story Settings and pushed a detail at every width; both sit in
[triage](../../../triage.md). Where this summary and canon differ, canon
wins.

## Required reading

- [milestone.md → C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount),
  whole; [C2](../milestone.md#c2--the-hubs-shell) (Back, the selector,
  the cross-tab arrival);
  [C5](../milestone.md#c5--the-probe-capture-and-the-simulator) (its
  `Deep` bullet); [C7](../milestone.md#c7--shared-files) ("The probe's
  four, among themselves" and "With Milestone 7c");
  [C8](../milestone.md#c8--canon) (Removals)
- [milestone.md → The probe's screen slices](../milestone.md#the-probes-screen-slices),
  what 7b.9 must not miss;
  [Definition of done](../milestone.md#definition-of-done), from "The
  reader reaches a turn's capture"; and
  [Open questions](../milestone.md#open-questions), R6, R7, R8, R13, R14,
  R16 and R18, and what "Unaudited" says of C9
- [7b.7 → Exports for 7b.9 and 7b.10](./07-probe-tab-captures.md#exports-for-7b9-and-7b10)
  (the names, pinned by C9),
  [The slot, opening, and R8's close](./07-probe-tab-captures.md#the-slot-opening-and-r8s-close-c9),
  [The registry entry, the badge and Back](./07-probe-tab-captures.md#the-registry-entry-the-badge-and-back-c2-c9),
  [Reads that leave a payload alone](./07-probe-tab-captures.md#reads-that-leave-a-payload-alone-c9),
  [An opened capture](./07-probe-tab-captures.md#an-opened-capture-c9),
  and its Implementation notes
- [7b.10 → The simulate step in the slot](./10-probe-simulate.md#the-simulate-step-in-the-slot-c9)
  and [The header](./10-probe-simulate.md#the-header), if it has landed
- [7b.4 → The cross-tab arrival](./04-hub-shell-calls-logs.md#the-cross-tab-arrival-c2),
  [The selection](./04-hub-shell-calls-logs.md#the-selection-c2) and
  [For later slices](./04-hub-shell-calls-logs.md#for-later-slices);
  [7b.6 → Cross-tab arrivals](./06-per-turn-inspector.md#cross-tab-arrivals)
  and [For later slices](./06-per-turn-inspector.md#for-later-slices),
  whose two notes for this slice give the inspector's form of the rules
  below; [7b.2 → The dev route](./02-probe-capture-simulator.md#the-dev-route)
- [memory-probe.md → Entry points](../../../../ui/screens/memory-probe/memory-probe.md#entry-points),
  [Surfaces](../../../../ui/screens/memory-probe/memory-probe.md#surfaces),
  [Header strip](../../../../ui/screens/memory-probe/memory-probe.md#header-strip)
  and [Export format](../../../../ui/screens/memory-probe/memory-probe.md#export-format)
- [probe.md → When a capture is written](../../../../memory/probe.md#when-a-capture-is-written),
  [Deep mode](../../../../memory/probe.md#deep-mode-per-capture-opt-in),
  [Capture cost](../../../../memory/probe.md#capture-cost) and
  [Branch fork and capture portability](../../../../memory/probe.md#branch-fork-and-capture-portability)
- [reader-composer.md → Per-entry actions](../../../../ui/screens/reader-composer/reader-composer.md#per-entry-actions)
  and [Inline edit session](../../../../ui/screens/reader-composer/reader-composer.md#inline-edit-session)
  (the links it guards, and edit-mode focus);
  [entry-card.md → Action cluster](../../../../ui/patterns/entry-card.md#action-cluster);
  [reader-document.md → Bridge contract](../../../../ui/patterns/reader-document.md#bridge-contract)
- [icon-actions.md → Glyph vocabulary](../../../../ui/patterns/icon-actions.md#glyph-vocabulary)
  and [iconography.md → Per-entry actions](../../../../ui/foundations/iconography.md#per-entry-actions),
  with its [Per-entry icon row composition](../../../../ui/foundations/iconography.md#per-entry-icon-row-composition)
- [app-settings.md → Memory probe — per-story activation](../../../../ui/screens/app-settings/app-settings.md#memory-probe--per-story-activation)
  and [story-settings.md → Probe](../../../../ui/screens/story-settings/story-settings.md#probe),
  where the link lands
- [principles.md → Stack-aware Return](../../../../ui/principles.md#stack-aware-return)
  and [Affordance loci](../../../../ui/principles.md#affordance-loci) (the
  story-leave dialog)
- [diagnostics.md → Cross-tab nav substrate](../../../../ui/screens/diagnostics/diagnostics.md#cross-tab-nav-substrate)
  and [Story selector](../../../../ui/screens/diagnostics/diagnostics.md#story-selector);
  [observability.md → Privacy](../../../../observability.md#privacy)
- [alert-dialog.md → Copy contract](../../../../ui/patterns/alert-dialog.md#copy-contract)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure),
  [State placement](../../../../code-conventions.md#state-placement),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Clipboard, file chooser and downloads](../../../../testing.md#clipboard-file-chooser-and-downloads),
  [Fixture + seed contract](../../../../testing.md#fixture--seed-contract),
  [Embedder in E2E](../../../../testing.md#embedder-in-e2e) (a real
  capture needs an installed model),
  [Mock LLM](../../../../testing.md#mock-llm) and
  [Selector strategy](../../../../testing.md#selector-strategy)
- [data-model.md → Branch model](../../../../data-model.md#branch-model)
  (a fork copies the creates of the entries it keeps, with their action
  ids) and [Story duplicate](../../../../data-model.md#story-duplicate) (a
  duplicate repeats them)
- [dev-environment.md → Measuring on a release build](../../../../dev-environment.md#measuring-on-a-release-build),
  for the pending procedure
- Lessons, each at How to apply:
  - [the expo-dom bridge keeps neither identity nor rejections](../../../lessons-learned/expo-dom-bridge-identity-and-rejections.md#how-to-apply):
    the action's callback must settle and never reject, and its stable
    identity helps on web alone;
  - [a disabled `IconAction` renames itself](../../../lessons-learned/disabled-iconaction-renames-itself.md#how-to-apply):
    the cards whose other actions a run holds, in stories and E2E;
  - [`eslint --fix` merges a module and its `.native` sibling](../../../lessons-learned/eslint-fix-merges-native-sibling-import.md#how-to-apply):
    a test that imports both files of `DEEP_CAPTURE_OFFERED`, or of the
    shared save, can end up with one of them twice;
  - [`BackHandler` is not inert on web](../../../lessons-learned/backhandler-web-console-error.md#how-to-apply):
    `useMasterDetailBack` now does work on web, and must not subscribe it
    there;
  - [React Compiler shares a capture-free handler](../../../lessons-learned/compiler-hoists-capture-free-handlers.md#how-to-apply):
    the back steps and the deep request's listeners are keyed by an object
    each owner holds, never by the function;
  - [no "harmless" id leaks](../../../lessons-learned/no-harmless-id-leaks.md#how-to-apply):
    a deep request outliving its branch;
  - [the unit project can't render RN-Web chrome](../../../lessons-learned/unit-project-no-rn-web-chrome.md#how-to-apply):
    which of the criteria below are stories;
  - [the seeded branch tip moves at the first Send](../../../lessons-learned/seed-tip-position-shifts-at-first-send.md#how-to-apply):
    the E2E seeds its capture by a settled reply, never by the last
    position;
  - [a stale typed-routes file fails a local typecheck](../../../lessons-learned/stale-typed-routes-local-typecheck.md#how-to-apply):
    this slice removes a route.

## Scope: in

Files under `components/diagnostics/probe/` belong to 7b.7 unless marked
new. The names C9 pins are used as they stand. Two parts open with a
failing test: the arrival with its three race tests (criteria 1 to 3), and
the leave guard with the false prompt (criterion 26).

### The fourth arrival (C2, C9)

- **The form.** `HubArrival` gains
  `{ tab: 'probe'; branchId: string; entryId: string; entryNumber: number }`,
  and `PendingArrival` the same with `resolution: 'resolving' | 'ready'`
  (`lib/stores/ui/diagnostics-hub.ts:39-54`). C2 names a branch and an
  entry; the number, the pressed entry's position, rides along for
  [`No capture for this turn`](#no-capture-for-this-turn) alone, since an
  entry rolled back meanwhile has no row to read it from. Not
  `focusEntryId`: on the Call log's and Logs' arrivals that names a call
  or a log line (`:40`). `useHeldArrival('probe')` then types itself, and
  its comment that `probe` "has none yet" goes
  (`components/diagnostics/use-held-arrival.ts:5-7`).
  `lib/stores/__tests__/public-api.typecheck.ts:214-226` pins the form.
- **Two moves, since the branch is learned in two steps.** The entry's
  branch is known at the press, the capture's only after a read.
  1. **`arrive` moves to the entry's branch** by the path an inspector
     arrival takes once it knows its branch
     (`lib/stores/ui/diagnostics-hub-arrival.ts:43-65`): in place when the
     ready selection's story holds it, else through `resolving`. The two
     arrivals share that half. So a turn with no capture already has its
     own story and branch selected, and the shell draws its loading line
     meanwhile.
  2. **The tab's body looks the capture up,** once the arrival is
     `ready`, and hands the store what it found. The lookup can't sit in
     the store: `lib/history` imports the actions barrel, and
     `lib/stores` takes only a type from it
     (`diagnostics-hub-slots.ts:11`).
- **The landing is one store write.** It moves the selection to the
  capture's branch, opens the capture through `withCaptureOpen` with
  [the capture's own number](#from-an-entry-to-its-capture), and clears
  the arrival. With nothing found it sets the `missing` variant on the
  entry's branch in the same way. Four rules hold it:
  - **It lands only for the arrival it was made for.** The held object is
    the lookup's own token: the write does nothing unless the store still
    holds that very object. A second press, `openTab` to another tab, a
    pick, a route param and `reset()` each replace or clear it, so a slow
    first lookup never lands over a second. Logging checks the same.
  - **It advances the selection's sequence in the same step**
    (`nextSelectionSeq`). A hub that opens on a ready selection starts a
    refresh (`components/diagnostics/use-hub-params.ts:46-50`) that keeps
    the branch it found and writes it back when its read lands
    (`rereadInPlace`, `lib/stores/ui/diagnostics-hub-selection.ts:167-185`).
    Left alone it would move the pick off the capture just opened, and R8
    would close it.
  - **Then it re-reads the story's branches in place,** under a number of
    its own. The refresh it superseded would have brought them, and
    without one a fork made since the hub was last open is missing from
    the Branch picker for the whole visit.
  - **It needs no slot from `EndWrite`**
    (`diagnostics-hub-selection.ts:23`), which can return an arrival
    alone: the landing runs over a selection that is already ready.
- **While the arrival is held the tab draws an empty pane,** not the
  entry's branch's list, which would flash up for the length of two
  indexed reads. It draws no loading line of its own (C2).
- **One hub applies it.** The body reads the arrival through
  `useHeldArrival`, null under a covering screen, so with a second hub
  lower in the stack only the one on top looks up and lands.
- **Leaving consumes the arrival that is held** (C9). Otherwise a Back
  pressed before the lookup lands leaves the arrival, or `missing`, with
  no tab to clear it, and the next hub opens on a turn asked about
  earlier. Two places do it:
  - _the tab's body,_ as it unmounts;
  - _the hub's route_ (`app/diagnostics/index.tsx`), as it unmounts, for
    an arrival no body has seen yet. While the selection is `resolving`
    the shell shows its loading line and mounts no body
    (`components/diagnostics/hub-view.tsx:73-81`), and an arrival goes
    through `resolving` whenever the selection isn't ready on a story that
    holds the branch, `none` included: the first press of a session
    (`lib/stores/ui/diagnostics-hub-arrival.ts:44-65`). Consuming the
    `resolving` object is safe, as the end write adds an arrival only
    while the store still holds the one it began with (`:61-64`).

  Both consume the object `useHeldArrival('probe')` last gave them and
  forget it on the route's blur, one hook for the two. So under a covering
  screen, and in a hub lower in the stack, they consume nothing, and the
  lookup runs again when the cover goes.

- **A lookup that fails** consumes the arrival and clears `open` in one
  write, through `withListShown` (C9). Otherwise an older capture, or an
  older `missing`, left open on that branch reads as the answer.
- **A story that can't be read** ends as a param's does: the store
  restores the earlier pick and logs it
  (`diagnostics-hub-selection.ts:77-102`), and the arrival goes with that
  write. That pick can have a capture still open on it, since `resolving`
  closes nothing (R8), and `EndWrite` can't reach the slot. So `arrive`
  itself clears `open` in the write that starts `resolving`. There is no
  `aged-out` here, so nothing needs the `resolution` value a triage item
  would add ([Open questions](#open-questions)).

### From an entry to its capture

- **One pure rule over the entry's branch's rows,** read through
  `deltaLogReads.turnBoundaries`. They leave `system` entries out and,
  since 7b.7, carry each create's `createActionId`:

  | Pressed                              | The capture                                                   |
  | ------------------------------------ | ------------------------------------------------------------- |
  | an `ai_reply`                        | the one with that reply's create's action id                  |
  | a `user_action` the next row answers | the one with that next `ai_reply`'s action id                 |
  | a `user_action` with no reply yet    | the newest taken for that entry, on its branch                |
  | a `user_action` gone since the press | the newest taken for it, on its branch                        |
  | anything else, no such capture       | none: [`No capture for this turn`](#no-capture-for-this-turn) |

- **Never the user action's own create.** A first Send writes it under
  the first take's action id
  (`lib/actions/turns/submit-turn.ts:146`, `:194`), and a regenerate
  keeps the row and mints a new one (`regenerate-turn.ts:232`), so that
  id leads to a discarded take.
- **One branch's rows answer it.** A fork copies the creates of the
  entries it keeps with their action ids and copies no capture
  (`lib/db/branch-copy/manifest.ts:88-91`), so the reader's branch holds
  the reply's create whichever branch ran it. The tag asks every branch;
  this doesn't.
- **Two reads join 7b.7's** in `lib/probe/read.ts` and in `probeReads`:
  a capture by action id over the story's branches, and the newest by
  `target_entry_id` on one branch. Each returns the capture's branch, its
  id and its `target_entry_id`, and never its payload or summary. The
  first is scoped by story because a duplicated story repeats its
  source's action ids and holds none of its captures. At most 100 rows a
  story, read through the primary key, need no index.
- **The number passed to the opener is the capture's own, never the
  pressed entry's.** A capture is numbered by the user action it answers
  (`per-turn-retrieval.ts:115-117`): a press on reply #47 that passed 47
  would title it `entry #47` over a header reading `entry #46`. It is the
  position of the row its `target_entry_id` names, which the lookup's own
  rows hold, so no summary is read for it.
- **An unreadable capture opens too.** The lookup reads neither version
  nor summary, so it lands on a capture written by an older version, or
  one whose payload is damaged, as on any other, and
  [7b.7's opened capture](./07-probe-tab-captures.md#an-opened-capture-c9)
  shows the unreadable state under a header drawn from the row. A
  capture whose summary alone is damaged, whose card doesn't open, is
  reached only this way: its payload decides, so it opens whole, with
  the header's fields read from the payload (C9).

### `No capture for this turn`

- **A `missing` variant of the slot's `open`** (C9):
  `{ kind: 'missing'; branchId; entryId; entryNumber; unanswered }`. The
  number is the pressed entry's own: the subtitle draws outside the body
  with no props, so it needs one here as an open capture does.
  `unanswered` (C9) says that the pressed entry is a user action no reply
  answers yet, for the two rules below.
- **A pushed state at every tier, like an open capture** (C9). The top
  bar reads `Diagnostics · entry #47`; one Back shows the list of the
  entry's branch and the next leaves the hub; on phone the hub's tab
  picker and story row hide while it stands, so it needs no branch picker
  of its own. 7b.7's `isPushed` and the store's clear both compare
  `open.branchId`, which the variant has, so a pick of another branch
  clears it with no new code. R16's check that the row still exists is
  the capture variant's alone.
- **What it says.** Canon's title, its three reasons, and
  `Show all captures`, which shows the list in the same tab: 7b.7's
  `withListShown`, which clears `open` whatever its kind, with the filter
  back at `All`, as the button's label says. The entry's `stepBack` and
  `Open probe →` go through the same updater, so Story Settings leads to
  the list over a standing `missing` with no edit to
  `components/story-settings/probe-section.tsx`.
- **A capture not written yet (R18).** For a user action that no reply
  answers yet, while a run is live on its branch, the state reads "This
  turn's capture isn't written yet" in place of the three reasons, which
  are untrue then: the capture lands when retrieval ends. The button is
  the same. `generationStore`'s runs say whether a run is live, so the
  sentence goes with the run. A run writes one capture, for the branch's
  tail, so an older turn with none keeps canon's reasons whatever runs.
- **That state opens the capture once it is written** (R18, C9). While an
  `unanswered` variant stands, the tab makes the whole lookup again as the
  state comes up and each time captures change (`onCapturesChanged`,
  through `useCaptureChanges` at rest under a cover). Finding the capture,
  it opens it through `withCaptureOpen`, in an update that leaves the slot
  alone unless `open` is still that very variant. This is the one case
  where a lookup writes with no arrival held. The look as it comes up is
  for a capture that committed between the first lookup's read and its
  landing: its signal has already gone by. A look that finds nothing
  changes nothing; one that fails is logged and changes nothing either.
- **Leaving the tab clears it,** and leaving the hub does, but not when a
  covering screen took the tab away. The inspector's dead end hears the
  route's blur for this
  (`components/diagnostics/inspector/use-turns-arrival.ts:114-134`). A
  hub lower in the stack is blurred, so its body unmounting clears
  nothing the hub on top shows.

### The reader's probe action

- **The card.** `EntryCard` takes `onOpenProbe`, and its cluster gains
  `probe` between flip era and `Close chapter here`, in canon's order
  (`components/compounds/entry-card.tsx:1141-1149`, `:1388-1452`). It
  shows on `user_action` and `ai_reply` alone: the opening answers no
  turn, and `system` and streaming cards have no cluster.
- **Its own hold.** The rest of the cluster disables during a run
  (`clusterHold`, `:1092`); this one answers, since a user action's card
  is the only place to press while its reply streams. It still waits
  while another entry's editor is open, as canon already lists it:
  `heldControl(undefined, held, …)`.
- **Clearance.** `headClearance` (`:1013-1018`) fits six actions, which a
  reply in the open region now reaches. The host passes no `onFlipEra`
  today; the slice that does adds a seventh, and widens it.
- **Hidden, not greyed.** The reader route shows it while
  `useDiagnosticsGate().effectiveEnabled` holds and the open story's
  `probe_mode_active` is on (the settings it reads at
  `app/reader-composer/[branchId].tsx:427-435`). The reader's document is
  a WebView on native and can't read either, so `ReaderSurfaceProps`
  gains one boolean and one async callback
  (`components/reader/reader-document-types.ts:49-53`), and `ReaderRow` a
  per-row boolean with the shared callback, as `closeHere` does
  (`components/reader/reader-surface.tsx:199-201`, `:312`, `:1390`), so
  its memo holds.
- **The press,** inside the reader's `guardEdit`, which drops it while a
  branch switch holds the reader (`:945-950`): `arrive` first, with the
  row's position from the window the route holds (`:372`), then
  `useAboveStoryNavigate()('/diagnostics')`, in one step. By the code:
  - with a hub on the open story's stack it pops back to that one, and it
    pushes a hub over the reader otherwise
    (`hooks/use-above-story-navigate.ts:30-48`,
    `hooks/story-stack.ts:77-86`);
  - neither prompts: a push takes no screen off, and that pop lands above
    one of the story's screens, so the run goes on;
  - the link carries **no `branch` or `story`**. A hub applies a param as
    soon as it arrives, and drops the held arrival with it
    (`use-hub-params.ts:52-57`,
    `lib/stores/ui/diagnostics-hub-selection.ts:201-233`). With no query
    the link leaves a reused hub's params alone
    (`hooks/use-surface-navigate.ts:27-29`, `:64-67`).

  `useAboveStoryNavigate` returns a new function on every render, so the
  route reads it through a ref, or every row re-renders with the route.

### The deep request, per branch (C5, R13)

- **`lib/probe/mode.ts` is rewritten,** in the module and with no store:
  a request per branch id, set and withdrawn, read by branch, and a
  subscription. `armDeepCapture` and `peekCaptureMode` go (C8). The test
  reset stays. The comment on why a request is spent once (`:25-31`)
  gives a deep capture's cost as "~30x a light one to write and 40-80x to
  store", which 7b.8's encoding would change. The rewrite keeps the reason
  and points at `probe.md` → Capture cost for the figures, restating none.
- **The capture closure reserves and commits by `ctx.branchId`**
  (`per-turn-retrieval.ts:108`, `:141`). It is still read when the
  capture is written, and still spent only by a good pass whose write
  landed: a failed pass, a failed write, a gated turn and a turn on
  another branch leave it standing, as canon says. A commit clears the
  request its reservation read and no later one.
- **A listener that throws can't fail a turn.** The commit runs after the
  writer's `try`, in a closure that must never throw (`:91-92`), so each
  listener is called in a catch of its own, as `logRewritten` does
  (`lib/actions/delta/post-commit-hook.ts:21-31`).
- **It goes with its branch:** `deleteBranch` and `deleteStory` drop it
  beside the branch's other in-memory records
  (`lib/actions/stories/delete-branch.ts:106-107`,
  `delete-story.ts:115-119`). 7b.7 has edited both by then, for
  `capturesChanged` and the failed-write count, and its lines stay.
- **Regenerate, `Retry` and `Save & regenerate` need no edit:** each runs
  the same phase on the same branch, so each counts as the next turn.
- The eight arming cases in `per-turn-retrieval.test.ts` and
  `mode.test.ts` name a branch.

### The `Deep` checkbox (R13)

- **`DEEP_CAPTURE_OFFERED`,** exported from `lib/probe`: two sibling
  files, true in `.ts` and false in `.native.ts`, typed `boolean`, and
  never a read of `Platform` (C5; `lib/embedder/runtime-os.ts:1-3` gives
  the rule).
- **`Composer` takes an optional `deep`** (its state and its change
  handler) and draws a labelled checkbox before Send in the right-hand
  group (`components/reader/composer.tsx:224-239`). The label toggles it
  too: `components/ui/checkbox.tsx` is a bare box. Absent, nothing is
  drawn. The route passes it under the action's two gates and the
  constant, from a hook over the module's subscription.
- **Disabled whenever Send is held:** by `sendBlocked`, which the route
  feeds `actionsBlocked` (`[branchId].tsx:865`, `:2251`), with Send's
  reason, and by the composer's own `disabled`. That holds it through
  every gap after Send in which no run is registered. An empty draft or a
  missing lead doesn't disable it: the request outlives both. While
  `Cancel` stands in Send's place it stays drawn.
- **It clears by itself** when a turn spends the request, which happens
  mid-turn, and follows the branch the reader shows.

### `Export`

- **The button** joins the action row of 7b.7's `capture-header.tsx`,
  before `Delete`, once the capture has decoded. The header stands before
  that, and in both unreadable states, where `Delete` stays the only
  action. Its confirm is an `AlertDialog` with a default button and
  canon's warning, not `DeleteConfirmDialog`, whose button is
  destructive.
- **The file** is canon's
  `{ version: 1, id, branch_id, captured_at, payload }`, built from the
  open `StoredCapture` by one pure function in `lib/probe`, so a capture
  evicted while it is open still exports. The payload goes out as it is
  stored, a deep one's vectors as
  [7b.8's base64](./08-probe-inspect.md#first-tasks-the-format-c5),
  never as the typed arrays a replay builds from them: `JSON.stringify`
  writes one of those as an object with a key per number.
- **The save** can't be `saveAvtsFile` as it stands, whose name is typed
  `${string}.avts` (`lib/avts/file-name.ts:22`). Its platform pair
  (`lib/avts/save-file.ts`, `save-file.native.ts`) becomes one shared
  save that takes any JSON file name, and `saveAvtsFile` calls it. Shared
  and not copied, because native holds one share app-wide in a module
  variable (`save-file.native.ts:7-19`): a second copy would let two
  shares open at once, and Android refuses the second. A failure is
  logged and toasts, through `runAction`.

### The activation link (R14)

- **Under the Probe copy** in `DiagnosticsSettingsPanel`
  (`components/compounds/diagnostics-settings-panel.tsx:44-51`), a link
  that names its story and where it leads. The panel stays pure: it takes
  the story's title and a press, or neither.
- **The story** is the open one, else the one with the latest
  `lastOpenedAt`; a story never opened isn't offered. With neither, the
  copy stands alone. No picker. One pure function makes the choice.
- **The list is loaded for the tab.** App Settings never loads the
  stories store. `DiagnosticsTabPanel` calls `rehydrateStories` when its
  tab is shown, which it knows from the `activeTab` every panel is
  already handed (`components/app-settings/tab-panels.tsx:17-24`,
  `:49-55`), as `ProfilesTabPanel` does. **So gating the read needs no
  edit to `tab-panels.tsx`,** and there is no pair with 7c.9 on it: only
  the panel's own signature changes. Until the read lands there is no
  link.
- **The press** lands on
  [7b.7's Probe section](./07-probe-tab-captures.md#story-settings--memory--probe):
  `useSurfaceNavigate()(storySettingsTabHref(storyId, 'memory'))`, as the
  Embedding models rows do
  (`components/compounds/embedding-models-panel.tsx:297-300`): it returns
  to that story's Story Settings when one is in the stack and pushes it
  otherwise (`hooks/use-surface-navigate.ts:51-78`). Diagnostics has
  nothing to save, so nothing asks first. Back from a pushed one returns
  to App Settings with no prompt: the open story's reader is still
  beneath.
- The three stories that assert no link
  (`diagnostics-settings-panel.stories.tsx:30-38`) change.

### The mouse's Back (R6)

- **The mouse's Back runs the focused screen's step** where the screen
  registers one, and `router.back()` where none does.
  `useMasterDetailBack` (`hooks/use-master-detail-back.ts:21-42`)
  registers its handler with Android's `BackHandler` alone; on web it
  registers with a module the mouse hook reads, as
  `hooks/use-inert-mouse-back.ts` does for a held Back. A module and not
  a context, since `useMouseHistoryButtons` mounts in the root layout
  (`app/_layout.tsx:134`), outside every screen. A blurred screen
  releases its step, and an open overlay or an inert hold still stops the
  press first (`hooks/use-mouse-history-buttons.ts:26`).
- **The seven that register one,** and what the mouse's Back now does.
  Each hands the hook what its header arrow runs.

  | Screen                                                           | A detail open                                     | Otherwise         |
  | ---------------------------------------------------------------- | ------------------------------------------------- | ----------------- |
  | Hub (`app/diagnostics/index.tsx:47-49`)                          | the active tab's step (the probe's at every tier) | leaves, as now    |
  | App Settings (`app/settings/index.tsx:88-95`)                    | phone: back to the tab list, guarded              | asks, then leaves |
  | Story Settings (`app/story-settings/[storyId].tsx:229-236`)      | phone: back to the tab list                       | leaves, guarded   |
  | World (`app/world/[branchId].tsx:422-430`)                       | phone: back to the list, guarded                  | leaves, guarded   |
  | Plot (`app/plot/[branchId].tsx:230-241`)                         | phone: back to the list, guarded                  | leaves, guarded   |
  | Chapter Timeline (`app/chapter-timeline/[branchId].tsx:121-123`) | none                                              | asks, then leaves |
  | Onboarding (`components/onboarding/onboarding-wizard.tsx:137`)   | past step 1: the step before                      | nothing, as now   |

  At desktop width World, Plot and Story Settings end in the
  `router.back()` they end in today (`detailOpen` and `selectTab` need the
  phone tier), so what changes there is the hub and Onboarding. Leaving
  from the bottom of the stack does what ← does: nothing.

- **The step runs with nothing beneath it too.** Today's `canGoBack` test
  would skip Onboarding, which opens at the root. It guards the fallback
  alone.

### The leave guard (R7)

- **A pop leaves a story only when none of its screens stays among the
  routes beneath the one being popped.** `useStoryLeaveGuard` looks at
  the one route below, past App Settings and the hub
  (`hooks/use-story-leave-guard.ts:46-54`). The new test is a function in
  `hooks/story-stack.ts`: any route before the popped one that
  `isStoryRoute` (`:51-61`) finds is the story's.
- **What it isn't.** `storyOnStack` (`:64-71`) over the whole stack would
  find the popped route itself and never ask, and it takes a branch the
  guard doesn't always have. A route the state doesn't hold has index -1:
  it counts as leaving, and `slice(0, -1)` would call it staying.
- **The false prompt it ends:** story T running, the stack library, T's
  reader, App Settings, story S's Story Settings, the hub, T's Story
  Settings. Back from the last asks `Cancel & leave` today, over T's
  reader. The Actions menu alone doesn't build that stack; the probe
  tab's link to Story Settings does, with ordinary taps.
- **What still asks:** the last screen of a running story popped to the
  library, or onto another story's screens with none of its own beneath;
  `guardLeave`'s pushes; and the dialog that comes up when another story
  is opened (`hooks/use-open-route-story.ts:50-56`), so S's screens in
  the middle of the stack are no way out. The guard's present cases stay
  as they are.
- **Pops of several screens** gain no hole. An in-story link returns to a
  screen of its own story (`hooks/use-surface-navigate.ts:69-73`), and a
  link to App Settings or the hub pushes when the one in the stack is off
  the story's.

### The dev route goes (C8)

- `app/dev/probe-captures.tsx` is deleted, with its row in
  `app/dev/index.tsx:12`, its line in
  `scripts/compiler-bailouts.baseline.json:2`, which fails
  `pnpm compiler:check` once the file is gone, and the sample path in
  `electron/bundle-path.test.ts:47`, which takes a route that exists.
- `capturesForStoryQuery`, `decodeCaptures` and `CorruptCapture` leave
  `lib/probe`'s barrel and stay in `read.ts`, which its own tests and
  fixtures use.

### Locale keys

- `diagnostics`: `probe.noCapture` for the missing state and R18's
  sentence, and the export button, its confirm and its failure under
  7b.7's `probe.capture`.
- `reader`: `entryCard.openProbe` and the checkbox's label.
- `settings`: the link's text, and `diagnostics.probeBody` if the switch
  shipped under another name ([Open questions](#open-questions)).

### The deep capture's cost on Android, pending

`Deep` stays hidden on native until a physical phone has measured both
halves of a deep capture: building and packing it, which the turn
waits on, and opening it. Neither blocks this slice. This slice writes
the procedure, once, for the manual pass after Milestone 7c closes. It
is recorded in `.impl-plans/M7-manual-checks.md` in the main checkout,
which is git-ignored, so a worker in another worktree puts the text in
the PR body and the coordinator copies it when it validates the slice.
The entry says:

1. Build a release APK
   ([Measuring on a release build](../../../../dev-environment.md#measuring-on-a-release-build))
   from `main` with 7b.8 merged, `DEEP_CAPTURE_OFFERED` flipped to true
   in its `.native.ts` file, and two temporary timing marks: round the
   payload build and packing in `writeProbeCapture`, and round
   `decodeCapture` where the tab opens a capture.
2. On the long seeded story, turn on diagnostics in App Settings and the
   Probe switch in Story Settings by hand: a release build has no forced
   gate. Send one turn, which embeds every chapter. Then tick `Deep` and
   time the next, three times over.
3. Open each of the three captures, and read the marks and the size its
   card shows. With 7b.10 merged, time one diversity edit in simulate on
   one of them too: it leaves its deep edit on a phone to this procedure.
   Diversity, as in
   [7b.10's first task](./10-probe-simulate.md#first-task-what-one-edit-costs):
   it changes no score before the pre-filter's cut
   (`lib/retrieval/mmr.ts:29`), so it refuses nothing. A weight edit moves
   every row's blend and almost surely lifts one over the cut, and that
   type comes back refused (`lib/probe/simulate.ts:408-419`) without
   reaching the pairwise cosines, which are the cost. The timing counts
   only if all five types came back `simulated`.
4. Report the medians. The developer decides, and offering `Deep` on
   Android is then that one constant.

### Canon, wireframes and docs this PR edits

- **R6:** `principles.md` → Stack-aware Return, the mouse's bullet
  (`:291-296`): Back steps an open detail back first, as ← does, and at
  the root it does nothing unless the screen has a step of its own, as
  Onboarding's second step has. `memory-probe.md` →
  Surfaces and `diagnostics.md` already say so and become true. The
  triage entry "The mouse's Back leaves a pushed detail" goes.
- **R7:** no canon passage changes: Affordance loci already asks only
  when a navigation leaves the story's stack. The comments at
  `use-story-leave-guard.ts:53` and the triage entry "`Cancel & leave`
  can come up when nothing is left" go.
- **R13:** `memory-probe.md` → From reader-composer: disabled whenever
  Send is held, and "phones" becomes Android. The rewritten sentence
  drops its link to this milestone, since canon doesn't cite
  implementation docs. `reader-composer.md` → Per-entry actions, its
  `Deep` sentence. `probe.md` → Deep mode (when it can be asked for, and
  where it isn't offered) and Capture cost, "reachable only from a
  developer affordance today" (`:461-466`).
- **R14:** `app-settings.md` → Memory probe — per-story activation: the
  named story, its order, no picker, and the phasing note out.
  `app-settings.html`: the same note and the link.
- **The probe action:** `entry-card.md` → Action cluster (a `probe`
  column, and that a run doesn't hold it); `icon-actions.md` → Glyph
  vocabulary; `iconography.md` → Per-entry actions and the row
  composition's counts; `reader-composer.md` → Inline edit session, the
  probe action among the links out.
- **R18:** `memory-probe.md` → From reader-composer, its paragraph on a
  turn with no capture: the sentence for a user action no reply answers
  yet while a run is live, and that the state opens the capture once it is
  written.
- **The arrival:** `diagnostics.md` → Cross-tab nav substrate gains the
  probe's: a branch and an entry, held, moving the selection twice, and
  what leaving does. `memory-probe.md` → Surfaces and From
  reader-composer, with its wireframe: `No capture for this turn` is a
  pushed state, and what Back does from it.
- **Export:** [`observability.md` → Privacy](../../../../observability.md#privacy),
  whose "Outstanding concern" has every JSON export as a parked future: a
  probe capture's ships, behind a confirm that says what it holds; the ring
  buffers' stays parked. Its Subsystem emission inventory gains this slice's
  log kinds: the failed lookup, the failed export and a throwing request
  listener.
- **`docs/ui/component-inventory.md`:** `DiagnosticsSettingsPanel` ("no
  link yet", `:190`), `EntryCard`, and rows for the new components.
- **`docs/implementation/triage.md`:** the two entries above, and in "The
  per-turn inspector's aged-out state can be untrue", the clause that
  this slice builds on a new `resolution`.

## Scope: out

- The tab, its slot, list, badge and opened capture, the capture reads
  and change signal, `Delete`, the entry link, and Story Settings' Probe
  section with `Open probe`: [Slice 7b.7](./07-probe-tab-captures.md).
- The seven sections, the table, the failed capture's notice, the unpack
  and the vectors' encoding: [Slice 7b.8](./08-probe-inspect.md).
- `Simulate`, the settings line and the light capture's line that points
  at `Deep`: [Slice 7b.10](./10-probe-simulate.md).
- `Not in the story now`: 7b.7's. A capture opened from a standing reply
  never carries it; one opened from a user action during a regenerate can
  (C9).
- The probe tab's own links to Story Settings, which can pop a running
  story's unfocused reader: they ship as 7b.7 builds them, and its PR
  files one triage entry for them and the Embedding models rows. The
  activation link can't do it, by reading: with a story open it leads to
  that story, whose Story Settings is still on the stack afterwards.
- Offering `Deep` on Android, and the measurement: the manual pass after
  Milestone 7c.
- A story picker for the activation link: dropped by R14.
- The inspector's untrue aged-out sentence: stays in triage.
- `Flip era` on the card and the seventh action's clearance: whichever
  milestone builds era flips.
- An exit confirm at the bottom of the stack, and a desktop save that
  reports a cancel: `parked.md` and the roadmap's M9.4 hold them.
- Importing a capture: canon has none in v1.

## Acceptance criteria

Unit tests run with `pnpm vitest run --project unit <file>`, stories with
`pnpm vitest run --project storybook <file>`. Where a file is 7b.7's, its
merged name stands in for the one given.

**The arrival.** Criteria 1 to 3 are written first.

1. `lib/stores/ui/diagnostics-hub.test.ts`, the mount race: with a ready
   selection, an arrival for a pre-fork entry of its story, a
   `refreshSelection` whose read is held open, and a landing on the
   parent's capture, releasing that read leaves the selection on the
   parent and the capture open. With the read released before the
   landing, the end state is the same. After the landing the story's
   branches are read again, and a fork made since is among them.
2. Same file, two presses: a landing for the first arrival, after the
   second replaced it, changes nothing; the second's lands. A pick, a
   param, `openTab('calls')` and `reset()` between the press and the
   landing each leave the landing with no effect.
3. `components/diagnostics/probe/use-probe-arrival.test.tsx` (new,
   jsdom), two hubs: over the stack library, hub, reader, hub, with
   another story's capture left open from the lower hub, only the hub on
   top looks up and lands, once. The lower body's unmount clears nothing.
4. `diagnostics-hub.test.ts`: an arrival whose branch the ready story
   holds moves in place in one update; one for another story goes through
   `resolving` to `ready`; one whose story can't be read, over a capture
   left open on the earlier pick, restores the pick on its list, holds no
   arrival and logs it. A landing moves the selection, sets `open`
   through `withCaptureOpen` with the view back at `selected`, and clears
   the arrival, in one `setState`.
   `public-api.typecheck.ts` pins the form.
5. `components/diagnostics/probe/entry-capture.test.ts` (new), over rows
   built by hand: each line of the
   [table](#from-an-entry-to-its-capture); a user action whose own create
   carries a discarded take's id resolves to the standing reply's; a
   `system` row between the two changes nothing. A press on reply #47
   gives the capture number 46, the position of its `target_entry_id`,
   and a press on #46 the same; with no capture, `missing` gets 47 and 46.
6. `lib/probe/read.test.ts`, on the migrated database: the read by action
   id finds the parent's capture from a fork, and nothing for a
   duplicated story with the same action ids; the read by entry gives the
   newest of two takes, on its own branch alone. Each finds a row whose
   `summary` isn't JSON and one of another `capture_version`, with its
   `target_entry_id`. Neither selects `payload` or `summary`.
7. `use-probe-arrival.test.tsx`, over the tab's body:
   - while an arrival is held the list isn't drawn;
   - a body that unmounts with its lookup out consumes the arrival, and
     the answer that comes after writes nothing, so a hub opened next shows
     the list; a covered body consumes nothing, and the lookup lands on
     return;
   - a lookup that rejects, over a capture left open on the entry's branch
     and over an older `missing`, clears `open` and the arrival in one
     write and logs once;
   - an arrival at a capture of an older version, and at one whose summary
     and payload are both damaged, opens it, titled by its number, over
     7b.7's state for each.

   `components/diagnostics/hub-route.test.tsx`, with the hub store's reads
   held open: from a selection of `none`, an unmount while it is
   `resolving` leaves no arrival once the read lands, and the selection
   still ends ready; an unmount after a blur keeps the arrival.

**`No capture for this turn`.**

8. `diagnostics-hub.test.ts` and `probe-back.test.tsx`: landing with
   nothing found sets the `missing` variant on the entry's branch, with
   the pressed entry's number, and consumes the arrival; `isPushed` holds
   for it while the selection is ready on its branch, and is false on
   another; the subtitle reads `entry #47`; one step back clears it; a
   pick of another branch does too.
9. `components/diagnostics/probe/no-capture.stories.tsx` (new), at desktop
   and phone width: canon's title and three reasons,
   `Diagnostics · entry #47` in the bar, the hub's tab picker and story
   row hidden on phone, and `Show all captures`, which shows the list in
   the same tab with `All` selected though `Failed` was. In
   `use-probe-arrival.test.tsx`, leaving the tab clears the variant and an
   unmount after a blur doesn't. In
   `components/story-settings/probe-section.test.tsx`, beside 7b.7's
   criterion 25: with `missing` standing on this story's branch under the
   covering Story Settings, `Open probe →` leaves the hub on the list.
10. R18. In the same stories: an `unanswered` entry with a run live on its
    branch reads "This turn's capture isn't written yet" with the same
    button and none of the three reasons; with the run on another branch,
    or ended, and for an answered entry with a run live, canon's reasons.
    In `use-probe-arrival.test.tsx`, over an `unanswered` variant: a
    capture written after it lands opens with no press, titled by the
    capture's number; one written between the lookup's read and its
    landing opens too, with no further signal; a signal for another
    entry's capture changes nothing; an answer that comes after Back, or
    after another press, writes nothing; a covered hub looks on its return
    alone; an answered entry's variant never looks again.

**The reader's action.**

11. `entry-card.stories.tsx`: the action between branch and
    `Close chapter here` on a reply, and before delete on a user action;
    absent on the opening, a `system` and a streaming card, whatever the
    host passes; enabled while `disabled` holds the rest; disabled with
    the edit-focus reason while `held`; six actions clear the head's text
    at phone width.
12. `reader-surface.stories.tsx`: rows show it only with the host's flag,
    a press calls back with the row's id, and a stream chunk re-renders no
    committed row.
13. `components/reader/use-open-probe.test.tsx` (new), the press as a hook
    the route calls: `arrive` runs before the navigate; the href is
    exactly `/diagnostics`; a guard that drops the press does neither; the
    callback keeps its identity across renders.
    `use-above-story-navigate.test.tsx` already pins where it goes.

**Deep.**

14. `lib/probe/mode.test.ts`: a request on one branch leaves another
    light; withdrawing it does; a commit spends the request it reserved
    and keeps one made since; subscribers hear a request, a withdrawal, a
    commit and a drop; a listener that throws stops neither the others
    nor the commit.
15. `per-turn-retrieval.test.ts`: a request on the run's branch captures
    deep and is spent; on another branch it captures light and stands; a
    failed pass, a failed write and a gated turn leave it.
    `delete-branch.test.ts` and `delete-story.test.ts`: the request goes.
16. `composer.stories.tsx`: no `deep`, no box; the box or its label
    toggles it; `sendBlocked` disables it with the gate's reason; an empty
    draft and a missing lead don't; it stands beside `Cancel` while
    generating; at 360 px with the mode picker nothing is cut.
17. `components/reader/probe-affordances.test.ts` (new), on the pure
    function the route asks: the action needs both gates; `deep` needs
    both and `DEEP_CAPTURE_OFFERED`. A test in `lib/probe` imports the
    constant's two files by path: true and false.
    `rg -n "from 'react-native'" lib/probe` prints nothing.

**Export.**

18. `lib/probe/export.test.ts` (new): canon's five keys and no other; the
    payload deep-equals the decoded one after `JSON.parse`, for a light
    and a deep capture.
19. `lib/avts/save-file.test.ts` and `save-file.native.test.ts` pass on
    the shared save. A native case: a capture's save during a pending
    `.avts` share joins it.
20. `opened-capture.stories.tsx` (7b.7's): `Export` beside `Delete`,
    absent until the capture decodes and on both unreadable states; the
    confirm carries canon's sentence; Cancel saves nothing; a save that
    rejects toasts.

**The activation link.**

21. `components/app-settings/activation-story.test.ts` (new): the open
    story wins over a later `lastOpenedAt`; with none open the latest
    wins; stories never opened are skipped; none gives none; an open
    story not yet in the list gives none.
22. `diagnostics-settings-panel.stories.tsx`: a link naming the open
    story, one naming the last opened, and none.
    `diagnostics-tab-panel.test.tsx`: the stories are read when the tab
    is shown and not before; a press goes to that story's
    `/story-settings/<id>?tab=memory`. This PR's diff leaves
    `components/app-settings/tab-panels.tsx` alone.

**Back.**

23. `use-mouse-history-buttons.test.ts` and
    `use-master-detail-back.test.tsx`: a registered step runs in place of
    `router.back()`; released on blur, on unmount and when its condition
    drops; of two screens the focused one's runs; an overlay or an inert
    hold stops both; a step runs with `canGoBack` false; `BackHandler` is
    never subscribed on web; on Android the present cases pass unchanged.
24. `e2e/tests/mouse-back.spec.ts`, with CDP's button as it has it: at
    phone width an open detail in App Settings, Story Settings, World and
    Plot steps back to its list, and a second press leaves; a dirty
    Chapter Timeline card asks once, not twice. The present cases pass.
    `onboarding.spec.ts` gains one step: from step 2 the mouse's Back
    shows step 1.
25. `components/diagnostics/hub-route.test.tsx`: the hub hands over its
    step only while the active tab holds a detail and the gate is on, and
    the step runs the tab's `stepBack` once. The probe's own case is
    criterion 29's.
26. `hooks/use-story-leave-guard.test.tsx`, first red: on the
    [stack above](#the-leave-guard-r7) with T running, T's Story Settings
    isn't held. Then: held with T's reader taken out; held with only the
    library beneath; held for a route key the state lacks; not held with
    a fork's reader beneath, by `storyBranches`. The file's present cases
    pass unedited, and `hooks/story-stack.test.ts` covers the function.

**The dev route.**

27. `rg -n "probe-captures|armDeepCapture|peekCaptureMode" app lib scripts electron`
    prints nothing, and
    `rg -n "capturesForStoryQuery|decodeCaptures|CorruptCapture" lib/probe/index.ts`
    prints nothing. `pnpm compiler:check` passes.

**End to end** (`e2e/tests/probe-ways-in.spec.ts`, new; `pnpm build:web`,
then `pnpm test:e2e -- probe-ways-in`). Set up as
`e2e/tests/retrieval-q4.spec.ts:66-80` is: an embedder model installed in
`userData`, the mock and the provider's endpoint, diagnostics on and the
hero story's probe on. Without the model a turn fails at the resolve, and
a failed pass is captured light.

28. With a capture seeded on `br_hero_main` under a pre-fork reply's
    action id, the reader on `br_hero_fork` opens it from that reply and
    from its user action: the hub's Branch reads main's name, and the bar
    and the header the user action's number both times. A seeded turn
    without one shows `No capture for this turn` on the fork's branch.
29. With the capture open, the mouse's Back shows the list, still in the
    hub, and a second returns to the reader.
30. `Deep` ticked and a turn sent with the narrative held: the box is
    disabled at once, the user action's probe opens that turn's capture
    mid-run with no dialog, and the run goes on. After it, the card reads
    `deep`, `probe_captures.capture_mode` is `deep`, and the box is clear
    and live.
31. `Export` on that capture, through a `will-download` handler: one
    completed file, whose `id` and `branch_id` are the row's and whose
    `payload.capture_mode` is `deep`.

**Android,** on the slot's emulator, recorded in Implementation notes.

32. The action on both halves and mid-run, through the WebView; hardware
    Back from the capture to the list to the reader; Back pressed as the
    hub opens, on the session's first press too, and a hub opened next
    showing the list; a turn with no capture; the action pressed right
    after the first Send on the long seeded story, whose retrieval embeds
    every chapter, and the capture opening by itself; `Export` opening the
    share sheet; the activation link; no `Deep` in the composer. Not on a
    physical phone, and never a blocker. The PR body carries the pending
    procedure.

**Shared files.**

33. **[Slice 7b.10](./10-probe-simulate.md).** If it has landed:
    - the slot's `open` keeps `simulate` on its `capture` variant, beside
      `missing`. `withCaptureOpen` writes `simulate: null`, so an arrival
      always lands on inspect with no edits, at a capture left in simulate
      too, and this slice's tests that compare an opened capture exactly
      (4) hold that field;
    - `back` steps simulate → inspect → list as
      [its step](./10-probe-simulate.md#the-simulate-step-in-the-slot-c9)
      has it, and `missing` → list, and the mouse's Back takes all three:
      `isPushed` is true for each. `probe-back.test.tsx` holds its cases
      beside this slice's;
    - `capture-header.tsx`'s action row reads `Simulate`, `Export`,
      `Delete` in inspect, under its settings line, and in simulate holds
      [its own three](./10-probe-simulate.md#the-header) and no `Export`.
      `opened-capture.stories.tsx` keeps every story it added;
    - its locators, its `simulate` keys and its passages of
      `memory-probe.md`, `memory-probe.html` and `probe.md` stay. It adds
      no read to `probeReads`;
    - [`DEEP_CAPTURE_OFFERED`](./10-probe-simulate.md#the-offered-constant-r13)
      exists, false in both files: the `.ts` one turns true, and the light
      capture's line names `Deep` again, with the story or test that
      pinned it without.

    If it hasn't: this slice creates both files, true and false, `open` is
    a union its step can join, and the row reads `Export`, `Delete`.

34. **[Slice 7b.8](./08-probe-inspect.md).** If it has landed:
    - the mount stays: `CaptureSections` still renders under the header for
      a capture that decoded, keyed on the capture's branch and id, and not
      under a held arrival or `missing`.
      `opened-capture.stories.tsx` keeps its stories and its payload
      fixtures, with this slice's `Export` ones on them;
    - `probe.md` → Deep mode and its deep-cost paragraph, and
      `memory-probe.md`'s `Deep` passage, keep its figures and its account
      of the encoding, and only where and when `Deep` is asked for is this
      slice's; `memory-probe.html` keeps its drawings;
    - `lib/probe/mode.ts` states no cost figure, only the pointer to
      `probe.md` → Capture cost. That holds whichever lands second, so
      `rg -n "[0-9]x" lib/probe/mode.ts` prints nothing;
    - `observability.md` keeps its figure under Performance budget beside
      this slice's edits; and its exports in `lib/probe`'s barrel, its
      cases in `read.test.ts`, its `sections` keys and its inventory rows
      stay.

    If it hasn't, it keeps this slice's in each: a story or a case that a
    rebase drops turns nothing red.

35. With Milestone 7c
    ([its C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
    7c.2's doc carries the other half for the reader route, and 7c.8's for
    the capture closure: the two files where a rebase could lose
    something. The rest are different sections or append-only, and carry
    none: their rule is this one on both sides.
    For each, if it has landed its lines stay, and if it hasn't it keeps
    this slice's:
    - **7c.2,** the reader route's `AppActionsMenu`: if it has landed,
      `gateReason` and `closeChapter` stay as it left them (`:2159-2167`
      today) beside this slice's surface and composer props;
    - **7c.7,** `reader.json`: if it has landed, its five
      `undo.*.summaryRegen` keys stay;
    - **7c.5,** `settings.json` and `app-settings.html`: if it has
      landed, its cap's and Conversation's keys and drawing stay;
    - **7c.9,** `app-settings.md`: if it has landed, its Story Defaults
      sections stay, and `tab-panels.tsx` is as it left it;
    - **7c.8,** `per-turn-retrieval.ts`: if it has landed, the comment it
      removed (`:390-392` today) stays removed and both `retrieval.*`
      warnings stay;
    - **7c.3 and 7c.5,** `e2e/harness/seed.ts`: if either has landed, its
      helpers stay beside this slice's;
    - **7c.3, 7c.5 and 7c.6,** `observability.md`'s emission inventory: if
      any has landed, its kinds and 7c.6's levels stay;
    - **7c.1, 7c.2, 7c.7 and 7c.9,** `component-inventory.md`: if any has
      landed, its rows stay.

**Mutation checks,** each recorded in the PR (copy the file aside,
mutate, run, restore with `cp`; never `git stash`):

36. Each turns its named test red: the landing without
    `nextSelectionSeq` (1); without its identity check (2); without the
    re-read (1); the body reading the store and not `useHeldArrival` (3);
    the user action's own create used (5); the pressed entry's number
    passed to the opener (5); the action-id read not scoped to the story
    (6); the body's unmount consuming nothing, or the route's (7); a
    failed lookup leaving `open` (7); the missing state cleared on a cover
    (9); R18's sentence shown for an answered entry (10); the second look
    left to the signal alone, or writing over another `open` (10);
    `clusterHold` on the new action (11); the navigate before `arrive`
    (13); the commit ignoring its reservation (14); the listener's catch
    removed (14); the mouse's `canGoBack` test ahead of the step (23);
    `storyOnStack` over the whole stack (26); `slice(0, -1)` for an
    absent route (26).

**Docs and gates.**

37. The canon, wireframe, inventory and triage edits under Scope: in are
    in the PR, each wireframe in the same commit as its prose (review
    check).
38. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs`, `pnpm test:run` and `pnpm test:e2e` pass. On a
    many-core machine, where a whole-project Storybook run aborts, the
    unit project whole and the story files in chunks stand in locally,
    and CI runs it whole.

## Tests

- **Unit (vitest, `--project unit`).** Most of the risk is order: which
  write lands last. The store's cases hold the port's reads open and
  release them in each order. The entry rule, the story's choice, the
  export's builder and the stack test are pure, over rows and routes
  written out by hand. The unit project can't draw RN-Web chrome, so what
  a component shows is a story.
- **Database.** The two capture reads, against the migrated test
  database with a fork and a duplicated story.
- **Stories (`storybook` project, play functions).** The card's cluster,
  the composer's box, the missing state, the export confirm and the
  panel's three link cases, at desktop and phone width. The probe's
  fixtures are 7b.7's, and reads go through its port's stand-in.
- **E2E (desktop).** Criteria 24 and 28 to 31. Nothing else reaches a
  real fork, the turn that spends the request, a download, or the mouse
  button, whose path only CDP takes. Asserted in the database where a row
  answers. The spec isn't named `story-settings-*`, a prefix 7c.1 counts.
- **Seed.** A helper writes one light capture row for a named reply
  before launch, taking the action id from that reply's create. If 7b.7
  shipped one, it is reused.
- **Device.** Criterion 32 on the emulator. The physical phone is the
  pending procedure's.

## Open questions

None open. Planning settled each question this doc carried
(2026-12-27); the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

Three stacked pull requests: the mouse's Back, the leave guard and the
activation link; `Deep`, `Export` and the dev route's removal; the
reader's action and the fourth arrival, with the E2E spec.

### Developer decisions

- **Three pull requests, cut by what depends on what (D1).** The fallback
  under Size doesn't build. The dev route is the only caller of the
  functions the `mode.ts` rewrite removes, so its removal rides with the
  rewrite; the reader's press prompts on one stack until the leave guard
  is fixed, so the guard is beneath it; and the E2E spec needs all three
  parts. The second waited for 7b.8's format change, to base64 vectors: an
  export is indented by two spaces, which gave number arrays a line per
  number.
- **The export's confirm also names the latest entries' text (D2).** The
  brief took canon's sentence, which listed the queries and the ranked
  rows. A payload holds `scan_text` too, the latest entries' prose word
  for word, and a privacy warning that lists contents should list all of
  them. Canon, the wireframe and the copy changed together. Decided
  2026-12-28, after the slice review: it also names a failed retrieval's
  error, since `failure_detail` can hold the user's home path or a
  provider's address. The text is the same for every capture, failed or
  not.
- **The pending measure on a phone runs on a fixture at scale (D3),** not
  on the long seeded story, which holds 60 chapters and no entity, lore,
  happening or thread: 60 vectors, against about 1,100 in a real capture.
  It times 7b.8's fixture, 1,070 rows at 768 dimensions: the real writer
  with its insert, the read of the row, `decodeCapture`, and one diversity
  edit. So steps 1 to 3 of
  [The deep capture's cost on Android, pending](#the-deep-captures-cost-on-android-pending)
  don't hold as written: no long story, no tick, no timing marks. Step 4
  does. The text is in the third pull request's body and on the manual
  list.
- **With no story open the activation link skips archived stories (D4).**
  Archiving keeps `lastOpenedAt`, so the most recently opened story could
  be one put away. An archived story that is open still gets the link.

### The brief's open questions

- **A press during a regenerate,** before the new capture is written, opens
  the discarded take's, as canon's rule reads, and that one stays open once
  the new one is in.
- **A failed lookup** logs `app.probe_arrival_failed` and shows the list
  of the entry's branch, with no toast: a lookup fails when the database
  can't be read, and the list's own failed state then says so. A later
  look for a capture not written yet logs the same kind and changes
  nothing.
- **The glyph is `ScanSearch`,** and its label `Open this turn's capture`.
- **The activation link** reads "Open Story Settings · Memory for" and the
  story's title, on a line of its own under the copy, which didn't
  change. It shows with the master gate off too, and a blank title reads
  `Untitled story`.
- **A standing deep request survives a gate going off.** It lives in
  memory, so a restart clears it.
- **No new `resolution` value** for the inspector's aged-out state: this
  arrival is `resolving`, then `ready`, or gone.
- **The export** is `probe-capture-<entry>-<short id>.json`, the short id
  being the first 8 characters after `pc_`, indented by two spaces, a deep
  one's vectors as stored. Its confirm names no size, against the brief's
  recommendation: a deep capture's JSON, before the indent, is now about
  5.7 MB for 1,190 rows at 768 dimensions, not 18, and grows with the rows
  and the dimension (about 20 MB at 3,072 dimensions, 10 MB for 2,190 rows
  at 768). The header above it shows the stored size. The save shows no
  success toast, since the desktop one resolves at the hand-off.
- **The two new reads' decoder takes a labelled row, and the shipped pair
  stays as it was,** where the brief recommended all three. The new reads
  return another type, so they can't be mixed with those on the way out
  ([triage](../../../triage.md)). `decodeCaptureRef` also refuses a row
  that isn't exactly three long.

### What differs from the brief

- **7b.8 landed first, so criterion 34 was this slice's to meet.** `main`
  was merged up the three branches, not rebased onto. An arrival opens the
  header with 7b.8's sections under it, and an arrival still held or
  `No capture for this turn` draws none.
- **`arrive` closes an open capture on both of its paths,** as
  [C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount)
  has it, not only when it starts `resolving`. In place, an older capture
  on the same branch would have stayed pushed, with its number in the bar,
  while the lookup ran.
- **The landing's write and its re-read of the branches share one sequence
  number.** With a number of its own for the re-read, deleting the
  landing's `nextSelectionSeq` left every test green on the planning
  prototype.
- **A landing can meet a selection that isn't ready:** a story deleted
  while the arrival is held leaves `none` with the arrival kept. It then
  consumes the arrival and opens nothing.
- **A user action gone since the press leads to the newest capture taken for
  it,** where the brief had none. A turn that fails is reversed with its
  user action, and its capture stays. Since the lookup lets a task pass
  first, on Android a press during such a turn looked only once the entry
  was gone, and gave three reasons that weren't so.
- **`unanswered` means the branch's last row,** not a user action the next
  row doesn't answer. A deleted reply and a new Send leave two user
  actions in a row, and only the last has a capture coming. The first
  opens the newest capture taken for it.
- **Only a turn's run counts as live** for the sentence on a capture not
  written yet. Classifier passes and chapter closes sit in the same map
  and write none.
- **What leaving consumes is one hook, `useReleaseOnLeave`,** which reads
  the route's focus itself and holds its value only while focused, so no
  caller gates it. The inspector's dead end keeps its own code. The hub's
  route drops both as it goes, covered or not (`useProbeEndsWithHub`), where
  the brief had it consume nothing under a cover: a hub popped from under
  another screen had left `No capture for this turn`, or an arrival still
  held, for the next hub to act on. The second look
  tests the focus too: `useCaptureChanges` calls back on every focus
  tick, a lower hub's included.
- **`Show all captures` needed an updater C9 doesn't name,**
  `withAllCapturesShown`, which also puts the filter back at `All`.
- **A capture's number falls back to the pressed entry's** when no row
  holds its `target_entry_id`, which a `system` target leaves out. While no
  reply stands, a capture keyed that way isn't found from the user action;
  it takes a `system` row landing between the action's write and its run.
- **`Deep` explains itself:** its hint, or Send's reason while it is
  disabled, is its tooltip and its accessibility hint. RN-Web drops the
  hint, so on desktop the tooltip alone carries it. The control is the
  row, and the box is drawn only, since a live box inside a pressable
  label toggles twice.
- **The mouse's Back runs a registered step with no `canGoBack` test,** as
  ← does, and five routes' comments that said only Android's Back ran it
  were reworded.
- **Back from a Story Settings the activation link pushed** is two presses
  on a phone, Story Settings' own tab list first, and one on desktop.
  Neither prompts.
- **Criteria read otherwise than written:** 7's last case goes the other
  way, since the hub's route drops an arrival after a blur too; 13 mocks the
  navigate hook,
  since React Compiler makes the real one's function stable; 17 tests the
  constant's two files from two test files; 25 already passed; 27's first
  search is `dev/probe-captures|armDeepCapture|peekCaptureMode`, since
  `probe-captures` also names an actions file; and the E2E command is
  `pnpm build:web && pnpm electron:compile && pnpm test:e2e -- probe-ways-in.spec`,
  the filter being a pattern over absolute paths and the worktree named
  after the slice.
- **Two stories for the activation link, not three** (criterion 22, and
  the milestone's Definition of done, which says "stories for the three
  cases"). The panel draws the open story and the last opened alike; which
  one is chosen is `activation-story.test.ts`'s and the tab panel's test's.

### Accepted on purpose

- The sentence that a capture isn't written yet can be untrue until its
  run ends: when that capture's write failed, or the probe was switched on
  after the pass began.
- On phone the hub's tab picker and story row show over the empty pane
  while an arrival is held, and go as it lands.
- A press dropped while a branch switch holds the reader says nothing.
- At the bottom of the stack a registered Back step that would leave leads
  nowhere, as ← does.
- A web popover doesn't hold the mouse's Back, though canon's bullet names
  it, and a press outside one, or outside a dismissable dialog, closes it
  and goes back ([triage](../../../triage.md)).

### Provisional, pending the developer

- **On a phone a reply's token count has a line of its own under the
  icons,** in a commit of its own. Kept by the developer, 2026-12-28
  (R27). The probe action is the sixth on a reply that can still end a
  chapter, and with reasoning on it too it left the count 6 px at 360 px
  wide. The alternative: leave the head as it is and file it (`main` has
  the milder form already: with five actions the count is 38 px wide on a
  360 px phone, 5 to 6 lines).
- **Below 360 px a card with six actions closes its head up,** also in a
  commit of its own, which reverts alone. Kept by the developer,
  2026-12-28 (R27). The actions stand edge to edge, so do the brain and
  the globe, and the book is left out, by a CSS width rule. On a 320 px
  phone, at comfortable density and with reasoning, the probe action, the
  sixth, had put the pencil over the whole globe; now 4 px lie between
  them. From 360 px nothing changes. The cost: the brain moves 24 px left
  as such a reply commits, and as its chapter closes it moves back and the
  globe goes 32 px right (24 without reasoning). The alternative: leave it
  and file it. Five actions still cover the globe's edge at 320 px
  ([triage](../../../triage.md)).
- **An Android activity recreation drops `No capture for this turn`.** A
  change of font scale is one. Left, and filed in
  [triage](../../../triage.md). Kept by the developer, 2026-12-28 (R27). A
  recreation is neither a leave nor a cover, so canon stays as it is. The
  alternative: an app-wide signal for a root teardown.

### Decided by the coordinator during the run

- Two quick Back presses can pop two screens: filed in
  [triage](../../../triage.md), with Slice 7c.1 as its place.
- The activation link may pop a reader that holds unsent text: kept, and
  [parked.md](../../../../parked.md) names it where it takes up drafts.
- A file shared from a phone leaves a copy in the app's cache:
  [Privacy](../../../../observability.md#privacy) says so, and removing it
  is in [triage](../../../triage.md).

### The device check

The slot's emulator, API 36, a debug client, 2026-12-28; no time here says
anything about a phone. The walk ran on a dev bundle, before 7b.8's sections
were on this branch, when an opened capture was its header alone. The 30
Back presses and the press's figures come from minified bundles of the code
as shipped.

- **The action** on a reply and on its user action from before the fork,
  pressed by touch through the WebView, opened the user action's capture,
  on `main`. During a run it stayed live on the new user action, opened
  that turn's capture with no dialog, and the run went on.
- **Hardware Back** stepped capture, list, reader.
- **Back pressed as the hub opens,** by real touches 0.2 to 0.8 s after the
  press, 30 times: the reader or, once the answer had landed, the list, and
  the hub opened next showed the list of the reader's branch. Runs with the
  lookup held had shown the arrival still held as the popped hub unmounted.
- **A turn with no capture** showed `No capture for this turn`, with no
  tab picker or story row above it, its body whole at font scale 1.0 and
  1.3; the top bar's `g` is cut, which is already in
  [triage](../../../triage.md).
- **A capture not written yet** showed its sentence, then the capture by
  itself about 2.4 s later, with no press.
- **`Export`** opened the share sheet, and Back closed it with no toast.
  The file's contents weren't read.
- **The activation link** opened the story's Memory tab.
- **No `Deep`** showed in the composer, before, during or after a turn.
- **A reply with six actions** kept the count on its own line, and its
  first line of text stayed at the same place in the card from streaming to
  committed.
- **A load test** ran with minified bundles. In the reader the action adds
  nothing over the limits to landing, streaming or scrolling. The press ran
  as one block of up to 665 ms, with nothing drawn before its end, against
  a limit of about 500, so the lookup now lets one task pass first. Its
  longest block since, as medians of a first and a later press: 392 and
  451 ms during a turn, and 396 and 340 ms on a branch of 7,935 entries,
  where the answer comes about 70 ms later. 3 of 15 presses during a turn
  still pass 500 ms, up to 596. That block is the hub's own render and its
  list's reads, which opening it as its menu item does costs too (median
  479, longest 528, in the same state). The list's jump of about 135 px
  after a reply commits is on `main` too: it comes with `Updating memory…`
  going ([triage](../../../triage.md)).
- **The empty pane** shows now. By film: none on a light capture, 0.11 s
  during a turn, 0.26 s on the long branch, and 0.58 s at most (there, a
  turn just sent), under its limit of a second. The hub's first frame came
  0.4 to 0.9 s after the press, the reader standing until then.

Not covered: a physical phone, TalkBack, a release build, and the packaged
desktop app beyond the E2E suite.

### For later slices

- **7b.10:** `open` is `ProbeOpenCapture | ProbeOpenMissing`, so `simulate`
  goes on the first alone. `ProbeLanding` is a type of its own and carries
  none, and every opener goes through `withCaptureOpen`, so an arrival at
  a capture left in simulate lands on inspect. `DEEP_CAPTURE_OFFERED` is
  true in `.ts` and false in `.native.ts`, so a line that points at `Deep`
  can ask it. `Export` sits before `Delete` in `CaptureActionRow`.
- **A hub tab that reads as it mounts should yield a task first**
  (`nextTask`, `components/diagnostics/probe/next-task.ts`), then checks
  that it is still wanted. Native reads are synchronous, so one begun in
  the mount holds the hub's first frame until it ends.
- **A value to drop as a tab goes away,** and not under a cover:
  `useReleaseOnLeave(held, release)`
  (`components/diagnostics/use-release-on-leave.ts`). It keeps the value of
  a hub popped from under another screen, so what the next hub must not
  find also goes with the hub's route, in `useProbeEndsWithHub`
  (`components/diagnostics/probe/use-probe-arrival.ts`).
- **Showing the probe's list with every capture:** `withAllCapturesShown`.
- **A screen with a Back step of its own** hands it to
  `useMasterDetailBack`, which now serves the mouse as well as Android.
- **Saving any JSON file:** `saveJsonFile` from `@/lib/avts`. One share is
  open at a time app-wide on native, so a second save joins the first, and
  its own file isn't shared.
- **Tests of the deep request** reset with `__resetCaptureMode()`, which
  `resetAllStores` can't reach.
- **E2E:** `seedLightCapture(dbPath, branchId, replyId)` writes a capture
  before launch in the current format; `e2e/harness/mouse.ts` presses the
  mouse's Back and Forward; `e2e/harness/downloads.ts` catches a download.
