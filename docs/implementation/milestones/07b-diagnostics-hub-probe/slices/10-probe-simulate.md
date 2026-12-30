# Slice 7b.10 — Simulate

## Metadata

- **Milestone:** [Milestone 7b: Diagnostics Hub and memory probe](../milestone.md)
- **Depends on:** [Slice 7b.7](./07-probe-tab-captures.md) (the `probe`
  slot with `withCaptureOpen`, `withCaptureClosed` and `withListShown`,
  the opened capture with its header and `back`, the tab's stand-in
  reads) and
  [Slice 7b.8](./08-probe-inspect.md) (`CaptureSections`, the score table
  and its row shape, the section strip's marks, the notice component,
  `Selected`, the row Sheet, the funnel line, the payload fixtures, the
  final capture format). Through them it rests on
  [Slice 7b.2](./02-probe-capture-simulator.md), whose `simulateCapture`
  it renders ([Dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** none.
- **Contracts:** consumes
  [C5](../milestone.md#c5--the-probe-capture-and-the-simulator) and
  [C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount).
  Follows [C2](../milestone.md#c2--the-hubs-shell),
  [C7](../milestone.md#c7--shared-files) and
  [C8](../milestone.md#c8--canon).
- **Rulings it builds** ([Open questions](../milestone.md#open-questions)):
  R12 (the tints are the existing semantic fills) and R8's half that is
  this slice's (the edits go with the capture when it closes). It reads
  R13's constant and doesn't build the checkbox. The settings line and
  the header's link to Story Settings are this slice's, not 7b.7's.
- **Shares files with [Slice 7b.9](./09-probe-ways-in.md), unordered
  (C7).** The second to land rebases and keeps both (criterion 31):
  - 7b.7's tab body; its `back` module with `probe-back.test.tsx`; and the
    header's action row in
    `components/diagnostics/probe/capture-header.tsx`, where 7b.9 adds
    `Export`, this slice `Simulate` and the settings line above the row;
  - `opened-capture.stories.tsx`, where each adds stories of its own;
  - the slot's `open` union in
    `lib/stores/ui/diagnostics-hub-slots.ts`, with
    `diagnostics-hub.test.ts`: 7b.9 adds the `missing` variant, this
    slice the simulate step on the `capture` one;
  - `e2e/locators/diagnostics.ts`, and `locales/en/diagnostics.json`,
    where each adds its own group under `probe`;
  - `DEEP_CAPTURE_OFFERED`, two sibling files in `lib/probe`;
  - `memory-probe.md`, `memory-probe.html`, `probe.md` and
    `component-inventory.md`, in different passages, states and rows.

  Not the read port: this slice adds no read (C9).

- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)),**
  criterion 32. C7 asks no half of 7c's docs for these:
  - `docs/followups.md` → Tuning and play testing, where
    [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
    adds an entry;
  - `docs/ui/component-inventory.md`, with 7c.1, 7c.2, 7c.7 and 7c.9;
  - `lib/stores/index.ts`, where
    [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
    exports its lead picker store and this slice the simulate step's type.
- **Ordered, so no pair:** `probe.md` → Param drift and
  `memory-probe.md` with its wireframe, after 7b.7's and 7b.8's edits.
- **Size:** about 23 tasks. The cost of one edit 1; the fixtures 1; the
  edit model and its bounds 1; the slot, the opener, the filter and Back
  1; the outcome and its hook 1; what counts as a change, with the diff
  line 1; the score and result cells 1; the tints over the fixed name
  cell 1; the filters and the three empty wordings 1; the funnel line and
  `Selected` 1; the row Sheet 1; the marks and notices 2; the values
  panel 2; the phone Sheet 1; the current settings and the comparison 1;
  the settings line 1; the header with its link and `Use current budgets`
  1; the refused empty edit and the damaged state 1; stories 1; E2E 1;
  canon, the wireframe, the inventory, mutation checks and gates 1. It
  passes twenty because every piece but the settings line draws the one
  result. If the plan lands well past 24, the settings line leaves as a
  PR of its own above the rest.

## Goal

An open capture can be re-ranked under edited values, and the screen
shows what changes and says plainly when the answer isn't exact. This
slice adds the simulate step to the opened capture: the values panel, the
marks, tints and filters in 7b.8's table, the diff line, the notices for
an approximate or refused type, and the header's `Simulate`, `Done` and
link to Story Settings. It also adds the settings line, which names what
differs between the capture's settings and now. Nothing is written to the
story.

## Background

7b.2 shipped the simulator: `simulateCapture(payload, edit)` is pure,
returns five per-type results and says which it can't answer exactly
([probe.md → Simulator contract](../../../../memory/probe.md#simulator-contract)).
No screen calls it. 7b.7 opens a capture and 7b.8 draws its sections
read-only, over a table whose rows already have room for a simulated
half. A light capture can answer the five budgets and the minimum score;
a deep one, which also stores vectors, answers every value. Only the five
budgets are story settings, so there is no "apply": the header links to
Story Settings · Memory instead.

## Required reading

- [milestone.md → C9](../milestone.md#c9--the-probe-tab-its-slot-an-opened-capture-and-the-mount)
  and [C5](../milestone.md#c5--the-probe-capture-and-the-simulator),
  whole; [C7](../milestone.md#c7--shared-files), its "The probe's four"
  and "With Milestone 7c" bullets; [C8](../milestone.md#c8--canon)
- [milestone.md → The probe's screen slices](../milestone.md#the-probes-screen-slices):
  7b.10's "must not miss" list, all of it
- [milestone.md → Definition of done](../milestone.md#definition-of-done):
  "Simulate compares and writes nothing" and "The settings line names
  what changed"; [Open questions](../milestone.md#open-questions): R8,
  R12, R13 and R16
- [Slice 7b.7 → The slot, opening, and R8's close](./07-probe-tab-captures.md#the-slot-opening-and-r8s-close-c9),
  [The registry entry, the badge and Back](./07-probe-tab-captures.md#the-registry-entry-the-badge-and-back-c2-c9),
  [An opened capture](./07-probe-tab-captures.md#an-opened-capture-c9)
  and
  [Exports for 7b.9 and 7b.10](./07-probe-tab-captures.md#exports-for-7b9-and-7b10),
  whose names this doc uses
- [Slice 7b.8 → The table](./08-probe-inspect.md#the-table),
  [The type sections](./08-probe-inspect.md#the-type-sections),
  [The row Sheet](./08-probe-inspect.md#the-row-sheet),
  [`Selected`](./08-probe-inspect.md#selected),
  [The strip, and `CaptureSections`](./08-probe-inspect.md#the-strip-and-capturesections),
  [Tints](./08-probe-inspect.md#tints-r12) and
  [Payload fixtures](./08-probe-inspect.md#payload-fixtures-that-load-in-a-browser)
- [Slice 7b.9 → `No capture for this turn`](./09-probe-ways-in.md#no-capture-for-this-turn),
  the pushed state beside this slice's step
- Both dependencies' Implementation notes, for what their PRs changed
- [Slice 7b.2 → The simulator](./02-probe-capture-simulator.md#the-simulator),
  [Which results are faithful](./02-probe-capture-simulator.md#which-results-are-faithful-c5)
  and [For the probe's screens](./02-probe-capture-simulator.md#for-the-probes-screens),
  then `lib/probe/simulate.ts` itself
- [Slice 7b.4 → For later slices](./04-hub-shell-calls-logs.md#for-later-slices)
  and [Slice 7b.6 → For later slices](./06-per-turn-inspector.md#for-later-slices):
  slot updaters, effects over the hub store, a pushed subtitle
- [memory-probe.md → Simulate mode](../../../../ui/screens/memory-probe/memory-probe.md#simulate-mode),
  whole; [Surfaces](../../../../ui/screens/memory-probe/memory-probe.md#surfaces),
  [Header strip](../../../../ui/screens/memory-probe/memory-probe.md#header-strip),
  [Per-type tabs](../../../../ui/screens/memory-probe/memory-probe.md#per-type-tabs-entities--lore--happenings--threads--chapter-summaries),
  [Selected tab](../../../../ui/screens/memory-probe/memory-probe.md#selected-tab),
  [Mobile expression](../../../../ui/screens/memory-probe/memory-probe.md#mobile-expression)
  and [Embedding model swap mid-tuning](../../../../ui/screens/memory-probe/memory-probe.md#embedding-model-swap-mid-tuning)
- [memory-probe.md → Failed retrieval capture](../../../../ui/screens/memory-probe/memory-probe.md#failed-retrieval-capture)
  (`Simulate` disabled with its reason, no settings line) and
  [Capture cards](../../../../ui/screens/memory-probe/memory-probe.md#capture-cards),
  its Unreadable state (damage that shows only at Simulate);
  [probe.md → Failed captures](../../../../memory/probe.md#failed-captures)
  (why a failed pass can't be re-ranked)
- [probe.md → Simulatable parameters](../../../../memory/probe.md#simulatable-parameters),
  [Edits a capture can't answer exactly](../../../../memory/probe.md#edits-a-capture-cant-answer-exactly),
  [Non-simulatable parameters](../../../../memory/probe.md#non-simulatable-parameters)
  and [Param drift](../../../../memory/probe.md#param-drift)
- [retrieval.md → Scoring function](../../../../memory/retrieval.md#scoring-function),
  [Diversity (MMR)](../../../../memory/retrieval.md#diversity--mmr),
  [Budget-fill termination](../../../../memory/retrieval.md#budget-fill-termination)
  and [Keyword injection budget](../../../../memory/retrieval.md#keyword-injection-budget)
- [story-settings.md → Retrieval budgets](../../../../ui/screens/story-settings/story-settings.md#retrieval-budgets),
  [Prompt context](../../../../ui/screens/story-settings/story-settings.md#prompt-context)
  and [Keyword retrieval](../../../../ui/screens/story-settings/story-settings.md#keyword-retrieval):
  the settings the line compares, by the names the user knows
- [overlays.md → Sheet, API surface](../../../../ui/patterns/overlays.md#sheet--api-surface)
  and [Sheet, Keyboard handling](../../../../ui/patterns/overlays.md#sheet--keyboard-handling);
  [tabs.md → Counts](../../../../ui/patterns/tabs.md#counts) (mark parity
  in the Select);
  [lists.md → No-results state](../../../../ui/patterns/lists.md#no-results-state-search--filter-narrowed-to-zero)
- [color.md → Contrast targets](../../../../ui/foundations/color.md#contrast-targets)
- [principles.md → Stack-aware Return](../../../../ui/principles.md#stack-aware-return)
- [code-conventions.md → State placement](../../../../code-conventions.md#state-placement),
  [Type design](../../../../code-conventions.md#type-design),
  [i18n discipline](../../../../code-conventions.md#i18n-discipline) and
  [Testing discipline](../../../../code-conventions.md#testing-discipline)
- [testing.md → Tier 1](../../../../testing.md#tier-1--assert-in-the-database)
  and [Embedder in E2E](../../../../testing.md#embedder-in-e2e)
- [dev-environment.md → Comparing on a slot's emulator](../../../../dev-environment.md#comparing-on-a-slots-emulator),
  for why the first task times nothing there
- Lessons, the table and its tints:
  [Wide-table scroll containment](../../../lessons-learned/table-scroll-containment.md#how-to-apply)
  (the values column narrows the table, never the reverse),
  [Every RN-Web View is a stacking context](../../../lessons-learned/rnweb-view-stacking-context.md)
  (the row tint between the name cell's surface and its content) and
  [Android wraps content-sized text](../../../lessons-learned/android-text-subpixel-wrap.md#how-to-apply)
  (`NEW`, `DROPPED` and `was` are as wide as their text)
- Lessons, the values Sheet and its inputs:
  [A plain `ScrollView` in a fixed-detent Sheet](../../../lessons-learned/plain-scrollview-in-sheet.md)
  (eighteen inputs have to scroll by touch),
  [gorhom drops a present sent while its modal dismisses](../../../lessons-learned/gorhom-present-during-dismiss.md)
  (`Values ↑` pressed as the Sheet closes),
  [rn-primitives' native Portal drops custom contexts](../../../lessons-learned/rn-primitives-portal-context.md#how-to-apply)
  (the panel takes its values as props),
  [A portaled overlay keeps rendering over the screen you pushed](../../../lessons-learned/portaled-overlay-outlives-screen-focus.md#how-to-apply)
  (the Sheet open as another screen covers the hub),
  [`KeyboardProvider` is inert until a hook claims resize mode](../../../lessons-learned/keyboard-resize-mode-must-be-claimed.md#how-to-apply)
  (an input under the keyboard in a 60 % Sheet),
  [Controlled TextInput inside a portal loses the caret](../../../lessons-learned/portal-controlled-textinput-caret.md#how-to-apply)
  (every input goes through `NumberInput`) and
  [A focused `TextInput` that unmounts hands its focus on](../../../lessons-learned/rn-textinput-unmount-keeps-focus.md)
  (closing the Sheet mid-edit)
- Lessons, what is read aloud and what takes focus:
  [Android flattens a labelled `View`](../../../lessons-learned/android-flattens-labelled-views.md#how-to-apply)
  (the marks), [An Android view keeps a label it no longer has](../../../lessons-learned/android-keeps-a-dropped-label.md#how-to-apply)
  (a row that stops being `DROPPED`),
  [rn-primitives `disabled` doesn't fully gate clicks](../../../lessons-learned/rn-primitives-disabled.md#how-to-apply)
  (`Simulate` on a failed capture) and
  [A control that disables under focus drops focus](../../../lessons-learned/rnweb-disabled-under-focus-blurs.md)
  (`↶` and `Use current budgets` go as they are pressed)
- Lessons, React Compiler:
  [One `exhaustive-deps` suppression opts the component out](../../../lessons-learned/exhaustive-deps-suppression-disables-the-compiler.md#how-to-apply)
  (the delay and the rest while covered)
- Lessons, tests:
  [The `unit` project can't render RN-Web chrome](../../../lessons-learned/unit-project-no-rn-web-chrome.md#how-to-apply)
  (panel, line and notices are stories),
  [Failed Storybook files with zero failed tests](../../../lessons-learned/storybook-load-flake-zero-failed-tests.md#how-to-apply)
  (criterion 33's chunks) and
  [`.toThrow(ErrorClass)` needs a typecheck](../../../lessons-learned/tothrow-errorclass-needs-typecheck.md#how-to-apply)
  (refusal told from damage by class)

## Scope: in

New files go in `components/diagnostics/probe/simulate/` unless named
otherwise (C7). Views take their data as props with thin store-connected
wrappers, so a story renders every state from a fixture. Names below that
C9 doesn't pin are the plan's to change.

### First task: what one edit costs

- **Measure `simulateCapture` before the panel is built.** A deep edit
  re-ranks all five types on the JS thread, whatever leaf it touched
  (`lib/probe/simulate.ts:551`): it rebuilds a `Float32Array` for
  every pool row (`lib/probe/replay.ts:60-69`, `:129-135`), then takes
  the cosine of every pair of kept rows.
- **The edit timed is a diversity edit.** It changes no score before the
  pre-filter's cut (`lib/retrieval/mmr.ts:29`), so it lifts no row over
  it and refuses nothing, and it pays every cosine. A weight edit moves
  every blend: over a pool past the cut it almost surely lifts a cut row,
  and up to the third pull request that type came back refused before it
  reached the cosines (`lib/retrieval/ranker.ts:283-284`), so its median
  would leave out most of the work. The fourth ranks to the end first and
  refuses only for a cost it needs. A timing counts only once the bench
  has asserted that all five types came back `simulated`.
- **Over the mix 7b.8 timed:** 1,070 rows, of which the cut keeps 200,
  200, 200, 120 and 60. The capture is synthetic, from
  [7b.8's builder](./08-probe-inspect.md#payload-fixtures-that-load-in-a-browser),
  with three types past the cut. The database fixture the other benches
  share (`bench/fixture.ts:24`, `:30-32`) isn't it: only its happenings
  pass 200, so it holds about half the pairs and would put the rule on
  the wrong side.
- **Where it runs.** New `bench/probe-simulate-cost.test.ts`, by a new
  `pnpm bench:simulate`: the median of the diversity edit at dimensions
  384 and 768, and of a budget edit on the light capture of the same
  pools. It fails unless all five types came back `simulated` and the
  funnels keep the counts above.
- **Not on Hermes** (amended at planning, the developer, 2026-12-28). An
  emulator's absolute time says nothing about a phone
  ([dev-environment.md → Comparing on a slot's emulator](../../../../dev-environment.md#comparing-on-a-slots-emulator)),
  `Deep` is hidden on Android, and nothing here hangs on the figure.
  Implementation notes cite 7b.8's runs of a deep replay there instead.
  This ruling is about the replay's time, and the screens around it are
  timed there once, on a light capture (the developer, 2026-12-28). A
  physical phone's timing belongs to the manual pass, by 7b.9's
  procedure.
- **What it decided** (the same ruling). 7b.8's bench has a deep replay
  at 768, the same work as a diversity edit, at about 87 ms on the
  desktop. That is past the 50 ms that would have let the tables answer
  as the user types. So they answer 250 ms after the last edit, and for
  every capture: a half-typed budget is in range, and on a light capture
  it would flash every seated row `DROPPED`. `↶` and `Use current budgets`
  wait the same pause; entering simulate doesn't. The pause is a timer of
  `use-simulation.ts`'s own, not `hooks/use-debounced-value.ts`: the shared
  hook can't answer a step at once, nor drop a waiting edit with its step
  or its capture. The re-rank holds the JS thread once the pause ends, so
  typing waits for one edit at most.
- **The vectors are base64** since 7b.8, and the replay decodes them each
  time it runs. This slice moves no decode: the bench times one whole
  edit on the real function.

### The simulate step in the slot (C9)

- **The step.** The `capture` variant of the slot's `open` gains it, in
  `lib/stores/ui/diagnostics-hub-slots.ts`, with its type exported
  through `lib/stores`:

  ```ts
  type ProbeSimulation = {
    /** What the inputs hold; a leaf absent here shows its captured value. */
    draft: Readonly<Partial<Record<EditedLeaf, number | null>>>
    /**
     * The last edit whose every value was in range. While one is bad, the
     * tables may show an older result.
     */
    applied: SimulationEdit
  }
  // on open's capture variant
  simulate: ProbeSimulation | null
  ```

  `EditedLeaf` and `SimulationEdit` are `lib/probe`'s, imported as types.
  `ProbeRowFilter` gains `'changes'`.

- **Why the edits are in the slot.** Back and R8's close step only the
  store, so what they discard has to be reachable from it. `applied` is
  beside `draft` because a bad value leaves the last result standing, and
  the draft alone can't say what that result was. The result itself is
  derived, never stored: its rows hold the capture's own objects
  (`simulate.ts:50`).
- **Entering** sets the step with an empty draft and an empty edit, and
  the row filter to `changes`. The section stays where it was.
- **Leaving.** `Done` and Back both clear the step, with no confirm:
  nothing was saved. `back.stepBack` clears the step first, and on the
  next press shows the list, through 7b.7's `withListShown`; `isPushed`
  doesn't change.
- **The filter when simulate ends.** `view.rowFilter` is one value for
  all five tables
  ([7b.8](./08-probe-inspect.md#the-type-sections)), and inspect has no
  `Changes only`. Leaving turns `changes` into `all` and keeps any other
  pick. A capture closed from simulate can leave `changes` behind in
  `view`, and no inspect ever shows it: the only way to a capture is
  `withCaptureOpen`, which puts `view` back to its default.
- **What clears the step without knowing of it.** It is part of `open`,
  so whatever replaces or clears `open` takes the edits along (R8):
  - `withCaptureOpen`, from the list or from 7b.9's arrival. It writes a
    new `capture` with `simulate: null`, the one line this slice adds to
    it, so opening a capture means inspect with no edits, also one left
    in simulate;
  - `withCaptureClosed`, which `Delete` and R16's close go through, on a
    capture whose row is gone;
  - `withListShown`, which clears `open` whatever its kind: `Open probe`
    in Story Settings, reachable from this slice's own link, comes back
    to the list and not to the edits;
  - the store's own clear when the selection moves (R8), and `reset()`.

  None of them needs to know about simulate beyond the slot's shape, and
  this slice adds no second way to close a capture.

- **Only a `capture` that decoded has a step.** Entering does nothing
  while `open` is null or 7b.9's `missing`. A hub opened again on a
  standing step reads its capture again. Until that read lands, or if it
  fails, the body is 7b.7's and the action row holds `Done` alone. A
  capture it finds unreadable drops the step, and the header is 7b.7's
  again (amended at planning, 2026-12-28).
- **Updaters are pure functions of the slot** and return the slot they
  were given when nothing changes: enter, leave, set a leaf, restore a
  leaf, fill the five budgets. A leaf set back to its captured value
  leaves the draft.

### The edit and its bounds

- **One record of leaves,** keyed by `EditedLeaf` so a leaf the panel
  offers and the simulator doesn't know fails to compile, gives each
  input its captured value, its bounds and the modes that offer it.
- **Bounds are the panel's to set.** The engine bounds diversity, revival
  and the minimum score above and nothing else
  (`lib/probe/validate.ts:423-442`). A finite weight, boost or decay
  large enough to overflow scores a row `NaN` or 0, the row drops as
  below the threshold, and the result reads as a faithful empty selection
  with no error. The ceilings are an
  [open question](#open-questions).
- **The minimum side follows the engine** (`validate.ts:423-442`):
  diversity above 0 and at most 1; revival and the minimum score 0 to 1;
  weights, decay, and the keyword and lore-priority boosts at least 0;
  the matched-chapter boost at least 1. A budget follows Story Settings'
  own rule, a whole number of at least 0
  (`components/story-settings/memory-knobs.ts:116`), though the simulator
  would take a fraction.
- **A captured value is never marked for the panel's own bounds,** only
  when the engine would refuse it. Story Settings puts no ceiling on a
  budget, so a panel ceiling would mark a value the story really uses,
  and one `Use current budgets` fills in.
- **Every bad input is marked at once.** The engine's refusal names the
  first bad field alone (`simulate.ts:171-201`), so the panel checks each
  value itself. An empty field and unreadable text are bad values:
  `NumberInput` reports them as `null` and `NaN`
  (`components/compounds/number-input.tsx:7-9`), and the simulator would
  read a `null` as "not edited".
- **`applied` moves only when every value is in range.** Until then the
  tables, the diff line and the marks keep the last result shown: an edit
  still waiting out its pause is dropped. A body mounted with a value
  already bad, as after a hub tab switch, has no result to keep and opens
  on `applied`, which may be a half-typed value that never showed.

### The outcome

- **One pure function wraps `simulateCapture`** and returns one of three:
  the result; a refusal that names an input; or damaged. Anything thrown
  that isn't a `SimulationRefusedError` is damaged: a plain `Error`, a
  `RangeError` or a `TypeError`
  ([The probe's screen slices](../milestone.md#the-probes-screen-slices)).
  So is a refusal the screen can't act on, `failed-capture` or
  `light-capture-edit`: `Simulate` is disabled for the first and the
  panel offers no such input for the second, so either means a bug, and
  neither may leave a blank tab.
- **The hook** memoizes the outcome on the payload, whose identity 7b.7
  keeps while the capture is on screen, and on `applied`, delayed as the
  first task decided. It listens to no capture change: a write or an
  eviction doesn't touch the capture being read. It never logs from
  render; its host logs a failed simulation once, from an effect that
  doesn't read the diagnostics store.
  [7b.4's rule](./04-hub-shell-calls-logs.md#for-later-slices) bans only
  one that depends on it.
- **A covered hub computes nothing.** Two hubs can be mounted over the
  one slot, and both would re-rank on every edit. The hook reads
  `useIsRouteFocused` (`hooks/use-is-route-focused.ts`) and keeps its
  last outcome while covered.
- **No view changes the result.** A `SimulatedRow` holds the capture's
  own candidate, so a sort or a tweak in place corrupts the next
  simulation.

### The values panel

- **A column on desktop and tablet, a Sheet on phone.** The column stands
  beside the open section, on its right, under the strip and the diff
  line, as canon draws it. That is inside `CaptureSections`' box, so the
  panel reaches it as a node in this slice's one prop (C9), and this
  slice edits that component's layout to give the node its column
  ([below](#results-in-7b8s-table)). The column scrolls on its own. It
  stays through a change of section, `Selected` and `Queries` included.
- **What it holds.** In order: "Try an edit on several captures. One turn
  isn't enough to judge it."; `Use current budgets`; then the inputs.
  Eighteen on a deep capture, the first six on a light one:

  | Group                 | Inputs                                                     | Leaf                                                            |
  | --------------------- | ---------------------------------------------------------- | --------------------------------------------------------------- |
  | Budgets (tokens)      | the five types                                             | `retrievalBudgets.<type>`                                       |
  | Threshold             | Lowest score                                               | `ranker.minScoreThreshold`                                      |
  | Query weights         | User action, Scene digest, Last summary, Asked-for queries | `ranker.weights.action`, `.digest`, `.summary`, `.direct`       |
  | Decay per chapter     | Entities, Happenings, Threads                              | `ranker.lambda.<type>`                                          |
  | Boosts                | Keyword match, Matched chapter, Lore priority              | `ranker.kwBoost`, `ranker.chapterBoost`, `ranker.pinBoost.lore` |
  | Revival and diversity | Revive from, Diversity (1 = none)                          | `ranker.tauRevive`, `ranker.lambdaDiv`                          |

  Type names come from `probe.types` (C9). The leaves the simulator takes
  and canon's list leaves out (decay for lore and chapters, a pin boost
  for the other four types) get no input: they are 0 because those types
  don't use them (`lib/retrieval/constants.ts:14-18`).

- **On a light capture** one line stands in for the deep-only groups, and
  no disabled input is drawn: "Weights, decay, boosts, revival and
  diversity need a deep capture." It adds "Tick Deep beside Send before
  the next turn." only where `DEEP_CAPTURE_OFFERED` is true
  ([below](#the-offered-constant-r13)).
- **Each input** is a `NumberInput` with its label on the same row. An
  edited one is tinted with the warning fill (R12) and shows `↶`, a
  button whose accessible name says which value it restores. A bad one
  takes the error border and one line naming its range.
- **`Use current budgets`** fills in the story's five. It shows only when
  they differ from the captured ones, and reads them from the settings
  line's own source ([below](#the-settings-line)).
- **On phone** the panel is a bottom Sheet at `medium`, 60 %, that this
  slice opens from `Values ↑` in the header. The Sheet's scrim dims the
  diff line, and with the keyboard up the Sheet rises over it, so its
  heading repeats the three counts. The node isn't passed to
  `CaptureSections` then. Whether it is open is component state, never
  the slot's.

### Results in 7b.8's table

- **`CaptureSections` gains one optional prop (C9):** the simulation's
  outcome, the values it ran under, the marks, and the values panel as a
  node, absent on phone. Without the prop every section draws as 7b.8
  shipped it, and the three pinned props stay as they are.
- **What this slice edits in 7b.8's `probe/sections/`:**
  - `CaptureSections`' layout. The area under the strip becomes the
    section with the node's column beside it, on desktop and tablet;
    [the strip](./08-probe-inspect.md#the-strip-and-capturesections)
    already stands over that area and not in it. The table measures its
    own container, so it narrows with no edit;
  - the table's two halves, for the tone per row below;
  - what the sections pass down: the marks to the strip, the notice and
    the empty wordings, `Changes only` among the filters' options,
    and a result's rows, figures and values to the funnel line,
    `Selected` and the row Sheet.
- **The rows are the simulator's own.** A `SimulatedRow` goes in where a
  captured row did
  ([7b.8's table](./08-probe-inspect.md#the-table)), so its order,
  columns, filters and revived rule read the simulated values without a
  second table.
- **The table gains a tone per row,** optional: 7b.8's takes content
  through its columns alone, and a tint covers the whole row, the fixed
  name cell included, between its surface and its content. Without one it
  draws as 7b.8 shipped it.
- **The score cell** shows the simulated score, with `▲` or `▼` and
  `was X.XX` when the two scores differ **as shown**. A change too small
  to show gets neither, or the cell would read `▲.93 was .93`.
- **The result cell** shows the simulated result, plus `NEW` or
  `DROPPED` when the row's seat flipped and `CHANGED` on any other
  changed row. Rank, blend, decay, keyword and the revived mark show
  their simulated values; the similarities, age, pin and identity
  columns never move. On Android a row is one spoken element
  ([7b.8](./08-probe-inspect.md#the-table)), so its label says the mark
  and the earlier score too.
- **What counts as a change** is one exported predicate over a row, read
  by the filter, the tint and the diff line, so the three can't disagree:
  newly seated; newly dropped; or changed, when its result changed or its
  shown score did. `scoreMoved` can't serve: it compares five score parts
  exactly (`simulate.ts:204-210`, `:253`), so one diversity edit would
  list every ranked row, each showing the score it had. What a diversity
  edit marks is an [open question](#open-questions).
- **Tints (R12):** the success fill at the repo's 12 % for newly seated,
  the danger fill for newly dropped, the warning fill for changed. The
  words `NEW`, `DROPPED`, `CHANGED` and `was` carry the meaning without
  the colour.
  - They rest on 7b.8's choice of surface. R12 allows a tinted row the
    base or the raised one, and
    [7b.8 puts the table on `--bg-base`](./08-probe-inspect.md#the-table)
    and pins it with a criterion. Over the ten themes primary text clears
    4.5:1 on all three tints on both, and falls to 4.32:1 on the danger
    tint over the sunken one.
  - The fixed name cell paints that surface under its tint, on web and on
    native, or scrolled cells show through.
  - A tinted row uses primary text throughout, a row cut before ranking
    and the `was` included: `was` is primary text at the table's size,
    not muted. Muted text fails on these tints in most themes.
- **Filters.** `Changes only` joins the row, first, while simulating.
  `Seated`, `Dropped` and `Revived` read the simulated result, `Revived`
  by 7b.8's own rule over the simulated rows and the edited threshold.
  Row order follows the simulated rank. With no result to compare
  ([below](#an-empty-edit-that-refuses-and-a-damaged-capture)) the
  `changes` filter lists every row, or the table would open empty.
- **`Changes only` with nothing to show has four wordings,** and none of
  them is the filter's no-results state:
  - no edit yet: say that nothing has been edited, and to change a value;
  - a bad value as the first edit: say there is no result to show;
  - an edit that changes nothing in this type;
  - an approximate type where no ranked row changed. The sentence names
    its reason: the captured chapters on Happenings, the keyword seats on
    Entities and Lore.

### The diff line

- **Above the tabs, at every tier, whenever simulating:** newly seated,
  newly dropped and changed rows across the whole capture, by the
  predicate above, then each type that isn't exact, in words.
- **"No differences. These are the captured values."** shows only with no
  edit applied. An edit that moves nothing shows its three zeros, and a
  refused type never sits beside "No differences".
- **A refused type counts nothing:** it has no rows to compare. An
  approximate type's rows count.

### When a result isn't exact

- **Each affected type says so in three places:** its mark on the strip
  (`≈` or `✕`) and in the Select's words, the diff line, and a notice
  above its table. The strip and its Select are
  [7b.8's](./08-probe-inspect.md#the-strip-and-capturesections) and take
  a mark per section; the notice is the shared one; this slice supplies
  the marks and the sentences.
- **Approximate** takes the warning notice over the shown result. **Can't
  simulate** takes the danger notice in place of the funnel line, the
  filters and the table: there is no result.
- **Sentences are built from the whole result,** never from one type's
  reason alone, since one edit can mark several types and refuse several:
  - keyword seats, on the edited type and on the other one when the
    cascade reaches it: canon's sentence;
  - Happenings with Chapters simulated: canon's sentence;
  - Happenings with Chapters refused: the engine marks it because no
    simulated chapter set exists (`simulate.ts:476-481`), so the sentence
    can't claim the selection changed. It says which chapters would be
    selected isn't known, and that this result uses the captured ones;
  - a refused type alone: canon's reason, reworded below, and on Chapters
    its ending about Happenings;
  - a refused type with others refused: it names them. Chapters with
    Happenings refused too drops "Happenings still uses the captured
    chapters": there is no Happenings result. Entities, Lore and
    Happenings can meet the same way when one deep edit could lift a cut
    row in two pools.
- **What a refused type's notice claims** (provisional, the coordinator,
  2026-12-28):
  - its reason says the edit _could_ bring in a row that was cut before
    ranking, not that it does: the engine refuses when it can't rule that
    out;
  - it closes with "The other types' results are exact.", in place of
    canon's "The other types are unaffected.": the same edit can change a
    type whose result is still exact;
  - that sentence covers only the rest, the types neither refused nor
    named by the Happenings line. It is left out when there is no rest, or
    when any of them is approximate.

### An empty edit that refuses, and a damaged capture

- **A captured budget with a bad value** refuses the very first
  simulation, on a field nobody edited (`simulate.ts:184-192`). There is
  no earlier result to leave standing, so the tables list every captured
  row with no marks, the input is marked, and a warning notice in the
  diff line's place says which value and why. On phone that notice is the
  only sign, since the input is behind `Values ↑`. An edit to that value
  repairs it, and the first result appears.
- **A capture missing a budget's key** never gets here: the merge walks
  the captured keys (`simulate.ts:213-221`), so no edit could repair it,
  and
  [7b.8's shape guard](./08-probe-inspect.md#the-shape-guard-proves-what-the-sections-read)
  opens it as damaged. It lets a budget whose value is `null` open, which
  is the case above.
- **Damaged:** the words of
  [7b.7's damaged state](./07-probe-tab-captures.md#an-opened-capture-c9),
  in place of every table, with no partial result. `Done` still returns
  to inspect, which read well enough to open. Where the words sit is an
  [open question](#open-questions).

### The rest of the capture under a result

- **The funnel line** reads the simulated funnel: seated, tokens used and
  the edited budget. The pool and what the pre-filter kept don't move.
  Above threshold counts the simulated rows. The rows with no fresh
  embedding stay the capture's.
- **A type can use more than its budget.** Keyword seats keep their place
  when the budget falls below them (`simulate.ts:380-385`, `:404`), so
  the line can read "17 of 1 tokens". It is shown as it is, never
  clamped.
- **`Selected`** lists what the simulated prompt would hold: the
  always-sent groups and the buffer unchanged, and each type's seats from
  the result's `selection`, which is already in prompt order. A
  `SimulatedSeat` has an id and a name (`simulate.ts:61-64`); its tokens,
  terms and kind are joined from the capture.
- **`Queries`** doesn't change: no simulatable value moves a similarity.
- **The row Sheet** works the score with the values the row was
  simulated under, never the captured ones beside a simulated result.

### The header

- **`Simulate`** joins the action row in 7b.7's `capture-header.tsx`,
  first, for a capture that decoded: `Delete` stays an unreadable one's
  only action, as canon has it. On a failed capture it is a disabled
  `Button` with the reason as its tooltip on web and on a line under the
  row on native: there is no complete ranking to re-run.
- **While simulating** the row holds `Done`, a link reading
  `Story Settings · Memory`, and on phone `Values ↑`. `Delete`, and
  7b.9's `Export`, belong to inspect.
- **The link** is canon's stand-in for "apply". It goes through
  `useSurfaceNavigate` (`hooks/use-surface-navigate.ts:51-78`) with
  `storySettingsTabHref(storyId, 'memory')`, as 7b.7's links do, so it
  returns to that story's Story Settings when it is beneath and pushes it
  otherwise.

### The settings line

- **One quiet line in inspect's header,** above the action row, for a
  capture that decoded, shown only when something differs: "3 settings
  have changed since this capture". It opens to a table of name, captured
  value and current value. A failed capture shows none.
- **The comparison is one pure function** over the payload's `params`,
  model and tokenizer, 40 values:
  - the five budgets;
  - the buffer's three: full chapter, partial chapter buffer, protected
    buffer;
  - the keyword settings' five;
  - the embedding model, by id, the one thing the capture holds about it;
  - the tokenizer, encoding and version as one value, against
    `TOKENIZER_IDENTITY`. A drift changes no result: a simulation spends
    the captured token costs and counts nothing. 7b.7 lowered
    [the line](./07-probe-tab-captures.md#the-briefs-open-questions) each
    decode of such a capture logs to `debug`; this line is where the
    reader is told;
  - the ranker's 25, against `RANKER_DEFAULTS`
    (`lib/retrieval/constants.ts:11-26`): only an app update moves them.
    Twelve have no input in the panel to take a name from: decay for lore
    and chapters, the pin boost for the four types but lore, the
    pre-filter's cut and the five row overheads
    ([Open questions](#open-questions)).

  It is a record over every leaf of the snapshot's type, so a tunable
  added later fails to compile instead of never being compared.

- **The current settings come from `storiesStore`,** not from the open
  story, since the hub picks any story. The hub loads the rows as it
  mounts (`app/diagnostics/index.tsx:37-39`) and a save refreshes them
  (`lib/actions/stories/update-story-settings.ts:134`). The row is raw
  JSON behind a cast, so it is parsed by `storySettingsSchema`, in
  `useStorySettings` (`probe/use-story-settings.ts`): an older row that
  lacks a buffer key then reads its default, not as a change.
- **One hook makes that read** and serves the line and
  `Use current budgets`, so the two can't disagree. It takes the story
  from the hub's selection, which is ready on the capture's branch for as
  long as the capture is open (C9).
- **The story's settings missing or unparseable:** the line says they
  can't be read, and compares the tokenizer and the ranker's values
  alone. It never counts the story's thirteen settings and its model as
  changed. With no row in the store yet, it draws nothing.
- **Whether the line is open** is a key of its own in the slot's
  `view.expanded` (C9), as canon keeps expand state in the hub store. The
  sections send a whole new `ProbeView` on every change, so this rests on
  7b.8 handing back unchanged a key it doesn't know, which its criterion
  22 holds: otherwise opening a group in `Selected` would close the
  line.

### The offered constant (R13)

- **`DEEP_CAPTURE_OFFERED`** is read by the light capture's line alone,
  through `lib/probe`'s barrel. It belongs to
  [7b.9's checkbox](./09-probe-ways-in.md#the-deep-checkbox-r13).
- **If 7b.9 hasn't landed, this slice creates it:** two sibling files in
  `lib/probe`, `.ts` and `.native.ts`, both false and typed `boolean`,
  never a read of React Native's `Platform`
  (`lib/embedder/runtime-os.ts:1-3` gives the rule). The line then never
  names a checkbox that doesn't exist. 7b.9 turns the `.ts` one on.

### Fixtures

- **7b.8's payloads serve** the light, the deep and the failed states, and
  [its builder](./08-probe-inspect.md#payload-fixtures-that-load-in-a-browser)
  makes the ones this slice's notices need, frozen and loadable in a
  browser as those are:
  - deep, at a small dimension, with a pool past the pre-filter's cut of
    200 in Entities and Happenings at once, and in Chapters, and in each
    a tail row an edit can lift: a type is refused only then;
  - keyword matches with the cascade at depth 2;
  - a chapter selection one budget edit changes, with happenings boosted
    by it;
  - a stored lore budget of `null`, and a ranked row with no cost, which
    the shape guard lets through and the simulator refuses.

### Locale strings

- A `simulate` group under `probe` in `locales/en/diagnostics.json` (C7):
  the header's controls, the panel, the marks, the notices, the empty
  wordings, the diff line with plurals, the settings line. The panel's
  budget names come from `probe.types`. The settings line takes the
  budgets', the buffer's and the keywords' names from Story Settings' own
  strings (`locales/en/story-settings.json:306-357`), read and not
  edited, with their section's name in front where the string alone says
  too little (`Mode`, `Cascade`).

### Canon, wireframe and docs this PR edits

- `memory-probe.md`:
  - [Simulate mode](../../../../ui/screens/memory-probe/memory-probe.md#simulate-mode):
    the edits are the hub's view state, what discards them, and where the
    filter goes then; a type can use more than its budget here, though a
    capture never does;
  - [Why single-table-with-diffs](../../../../ui/screens/memory-probe/memory-probe.md#why-single-table-with-diffs-and-not-side-by-side)
    (R12): `diff-add`, `diff-rem` and `diff-mod` leave for the success,
    danger and warning fills at 12 % under primary text; `was` is primary
    text at the table's size, not faint; what counts as a change;
  - [Diff line](../../../../ui/screens/memory-probe/memory-probe.md#diff-line):
    when the no-edit sentence shows, that a refused type counts nothing,
    and the empty wordings of `Changes only`;
  - [Values panel](../../../../ui/screens/memory-probe/memory-probe.md#values-panel):
    the bounds, every bad input marked, a bad captured budget, and the
    `Deep` sentence shown only where `Deep` is offered (R13);
  - [When a result isn't exact](../../../../ui/screens/memory-probe/memory-probe.md#when-a-result-isnt-exact):
    the sentences for several refused types and for Happenings under a
    refused Chapters, a refused type's reason reworded to what the edit
    could do, "The other types' results are exact." and when it is left
    out, the notice's opening word, and the damaged state;
  - [Header strip](../../../../ui/screens/memory-probe/memory-probe.md#header-strip):
    the settings line over a story whose settings can't be read;
  - [Mobile expression](../../../../ui/screens/memory-probe/memory-probe.md#mobile-expression):
    the values Sheet is 60 %, not 65 %.
- `memory-probe.html`, in the same commit as the prose: the Sheet's
  height, the `--diff-*` variables, the wrong empty sentence, a diff line
  that ignores a changed result and prints "No differences" beside a
  refused type, and the settings line while simulating.
- [probe.md → Param drift](../../../../memory/probe.md#param-drift): what
  shows when the story's settings can't be read. It follows 7b.8's edits
  to that doc.
- `docs/followups.md` →
  [Tuning and play testing](../../../../followups.md#tuning-and-play-testing)
  (`:229-230`): the memory probe has landed, as the token breakdown
  beside it says of itself. The retrieval tuning entry stays: this slice
  is its instrument, not its work.
- `docs/ui/component-inventory.md`: rows for the values panel, the diff
  line and the settings line, and `NumberInput`'s new use.
- `docs/implementation/triage.md`, "Small gaps beside the probe and the
  retrieval pass": the bullet that no test holds a budget its keyword
  seats overspend closes with criterion 13.

## Scope: out

- **Anything that writes to the story:** apply, snapshots, a re-capture.
  Dropped by design
  ([Nothing here changes the story](../../../../ui/screens/memory-probe/memory-probe.md#nothing-here-changes-the-story),
  [No re-capture](../../../../memory/probe.md#no-re-capture)).
- **Per-row pin overrides:**
  [parked](../../../../parked.md#per-row-pin-overrides-in-the-probe-simulator).
  An override of the pre-filter's cut or of `typeOverhead` is out too: no
  capture can answer the first, and nobody tunes the second
  ([Non-simulatable parameters](../../../../memory/probe.md#non-simulatable-parameters)).
- **The simulator:** which edits refuse and which are marked are 7b.2's,
  shipped, and where a stored vector is decoded is 7b.8's. This slice
  changes no behaviour of `simulate.ts` or `replay.ts`, and exports the
  simulator's merge (amended at planning, 2026-12-28), but for one rule:
  a type is refused only when its result needs the missing token cost
  (Q171, 2026-12-29).
- **Building the table, its surface, columns, widths and virtualization,
  the seven sections, the strip, the row Sheet's body, the `Revived`
  rule, the redundancy lines and their tints (R12's invalid line among
  them), the capture's format and the shape guard:**
  [Slice 7b.8](./08-probe-inspect.md).
- **The capture list, opening a capture, its unreadable states, the
  pointer line, the tag, the entry link, `Delete`, closing on a selection
  change (R8) or a missing row (R16), and the tokenizer warning's
  level:** [Slice 7b.7](./07-probe-tab-captures.md).
- **The `Deep` checkbox and its request, `Export`, the reader's action
  and `No capture for this turn`, and the mouse's Back (R6):**
  [Slice 7b.9](./09-probe-ways-in.md).
- **Changing a budget:** Story Settings · Memory's. The room a budget has
  left there is
  [Slice 7c.8](../../07c-story-settings-memory-engine/slices/08-memory-headroom.md)'s.
- **The wrong replay of a capture taken with a keyword boost of 0:** in
  [triage](../../../triage.md), unreachable while the ranker's constants
  are fixed.
- **Settling the ranker's values:** the retrieval tuning pass
  ([followups](../../../../followups.md#tuning-and-play-testing)).
- **A comparison across captures:** out of v1
  ([probe.md](../../../../memory/probe.md#cross-capture-aggregation--out-of-scope-for-v1)).

## Acceptance criteria

Unit tests run with `pnpm vitest run --project unit <file>`, stories with
`pnpm vitest run --project storybook <file>`. Files are under
`components/diagnostics/probe/simulate/` unless named otherwise.

**The step, the edit and the outcome.**

1. The first task's numbers are in the PR and in Implementation notes,
   beside 7b.8's Hermes figures. `pnpm bench:simulate` prints the median
   of a diversity edit at 384 and 768 and of a light budget edit, and
   fails unless all five types came back `simulated` and the funnels keep
   200, 200, 200, 120 and 60. No development route is left behind:
   `git status --porcelain` is empty, and
   `git diff --stat origin/main...HEAD -- app/dev` prints nothing. The
   tables answer 250 ms after the last edit, and `use-simulation.test.tsx`
   pins it with fake timers on a light and on a deep capture. (Amended at
   planning, 2026-12-28.)
2. `lib/stores/ui/diagnostics-hub.test.ts`: entering sets an empty
   draft, an empty edit and the `changes` filter, and does nothing with
   `open` null; leaving clears the step, turns `changes` into `all` and
   keeps `seated`. From simulate with an edit, each of these leaves no
   step and no edit behind: `withCaptureOpen` on the same capture, which
   lands on inspect with the default view; `withCaptureClosed`;
   `withListShown`; a pick of another branch; `reset()`. A capture opened
   after any of them has `rowFilter` at `all`.
3. `components/diagnostics/probe/probe-back.test.tsx`: from simulate, one
   `stepBack` gives inspect with no edits, the next gives the list, and
   `isPushed` is true for both. The route's hardware Back calls the same
   `stepBack`, shown on the emulator (28).
4. `simulate-edit.test.ts`: every leaf below, at and above its bounds; an
   empty field, unreadable text and a fractional budget are bad; two bad
   values mark two inputs; `applied` keeps the last good edit while any
   value is bad, other edits included; a leaf set back to its captured
   value leaves the draft; a captured value past the panel's own bounds
   isn't marked; an updater that changes nothing returns the same slot.
5. `simulate-edit.test.ts`: with every weight, decay and boost at its
   ceiling, `simulateCapture` over a deep fixture returns finite scores,
   and each row's blend lies between its lowest and highest similarity,
   which catches the overflow to 0 as well as the one to `NaN`. It fails
   with the weights' ceiling removed and all four at `1e308`.
6. `outcome.test.ts`: a result; an `out-of-range` refusal naming its
   input; and damaged for a plain `Error`, a `RangeError`, a `TypeError`,
   and the `failed-capture` and `light-capture-edit` refusals. The
   payload, deep-frozen, is unchanged after every section has rendered a
   result (`simulate-tab.stories.tsx` renders from a frozen fixture).
7. `use-simulation.test.tsx`: with the route unfocused, an edit runs no
   simulation, and the return of focus runs one.

**The table and the diff line.**

8. `row-change.test.ts`, over `simulateCapture`'s own rows: newly seated,
   newly dropped, a result that changed with no flip, a shown score that
   changed; a `scoreMoved` row whose two scores show alike is no change.
9. `simulate-tab.stories.tsx` on an entities budget lowered to drop two
   rows: both read `DROPPED` on the danger tint, the diff line reads two
   dropped, and `Changes only` lists exactly those rows the line counts.
   Raising it shows `NEW` on the success tint. A weight edit on a deep
   fixture shows `▲` or `▼` with `was`, and no cell shows two equal
   scores.
10. `simulate-tab.stories.tsx`, `Changes only` with nothing to show:
    four different sentences, for no edit, for a bad value as the first
    edit (this one in `../sections/capture-sections-simulate.stories.tsx`),
    for an edit that moves nothing in this type, and for an approximate
    type with no change, the last on Happenings and on Lore.
11. `simulate-tab.stories.tsx`: `Seated`, `Dropped` and `Revived` list
    rows by the simulated result after an edit that changes each; after
    `Done` the inspect filters are back, on `All` in every one of the
    five tables, `Changes only` isn't among them, and the table shows the
    captured values with no mark or tint. With `Seated` picked before
    `Done`, inspect stays on it.
12. The tinted name cell is opaque: scrolled sideways on a tinted row,
    the cell's background under its tint is the table's surface, on web
    (a play) and on the slot emulator (a screenshot in the PR). 7b.8's
    criterion 8 keeps that surface `--bg-base`; this slice's unit test
    takes `--fg-primary` over each of the three fills at 12 % on it, in
    every registered theme (`themes`, `lib/themes`), at 4.5:1 or better.
    A table with no row tone draws as before: 7b.8's
    `score-table.stories.tsx` and `score-table.native.test.tsx` pass
    unedited, and the native one gains a case whose row label says
    `DROPPED` and the earlier score.
13. `lib/probe/simulate.test.ts`: on light and deep `inject` fixtures, a
    budget below the seated keyword rows' tokens returns `tokens_used`
    over `type_budget`. `simulate-tab.stories.tsx` shows the line as
    "17 of 1 tokens", or its fixture's own numbers, unclamped.
14. `diff-line.stories.tsx`: the no-edit sentence only with no edit; three
    zeros for an edit that moves nothing; an approximate and a refused
    type named in words, never beside "No differences".

**Exactness and damage.**

15. `exactness.test.ts`, the marks and sentences built from results:
    keyword seats on one type and on both; Happenings with Chapters
    simulated and with Chapters refused, two different sentences; one
    refused type; Chapters refused alone; Chapters and Happenings
    refused, with no claim about Happenings' result; Entities and
    Happenings refused, each naming the other; a refused type beside an
    approximate one, with no claim that the other results are exact
    (provisional, the coordinator, 2026-12-28). Every sentence resolves to
    a key in `locales/en/diagnostics.json`.
16. `simulate-notices.stories.tsx`, a story per notice, light and deep: at
    desktop width the strip shows `≈` or `✕`; at tablet and phone width
    the Select's options say `approximate` or `can't simulate`; the
    notice sits above the table, and a refused type shows no funnel line,
    filter or table. One story marks Entities, Lore and Happenings at
    once.
17. `simulate-notices.stories.tsx`: a capture whose stored lore budget
    isn't a number opens on its captured rows, the input marked and the
    notice naming it, at phone width too, where the panel is closed;
    typing a budget shows the first result and removes the notice.
18. `simulate-notices.stories.tsx`: a fixture with a ranked row that lost
    its cost shows the damaged words and no table, and `Done` returns to
    inspect.

**The panel, the header and the settings line.**

19. `values-panel.stories.tsx`: a deep capture shows eighteen inputs and
    a light one six with the one line; that line names `Deep` only with
    the constant true; a bad value takes the error border and names its
    range; an edited value is tinted with a `↶` that restores it and
    clears the tint.
20. `values-panel.stories.tsx`: `Use current budgets` shows only when a
    budget differs from the captured ones, fills all five and then marks
    only those that differ.
21. `simulate-tab.stories.tsx` at the three widths: the panel is a column
    beside the section and under the strip on desktop and tablet, the
    strip and the diff line as wide as the two together, where a
    type table still shows name, result and score without scrolling
    sideways, and it stays on `Selected` and `Queries`; on phone
    `Values ↑` opens it in a Sheet, an edit there moves the diff line
    above it, and closing the Sheet keeps the edit. With the prop
    absent, 7b.8's `capture-sections.stories.tsx` passes unedited.
22. 7b.7's `opened-capture.stories.tsx`: `Simulate` sits first in
    inspect's action row, is disabled with its reason on a failed
    capture, and is absent in both unreadable states; in simulate the row
    holds `Done` and the link and no `Delete`; the link navigates to the
    story's Story Settings on Memory. With a step standing in the slot
    and the capture's read held open, the row is `Done` alone, with no
    diff line and no panel; answered with a damaged payload, the step is
    gone and the header and the state are 7b.7's, `Delete` included.
    (Amended at planning, 2026-12-28.)
23. `settings-drift.test.ts`: no row for a capture under current
    settings; one row per value that differs, one of each of the six
    groups; a stored row without the three buffer keys reads as the
    schema's defaults; settings missing and settings that don't parse
    give no story row and say so. `pnpm typecheck` fails with a leaf
    removed from the comparison's record (checked by hand, recorded in
    the PR).
24. `settings-line.stories.tsx`: closed with its count, open with both
    values, over a story whose settings are missing and one whose
    settings are corrupt, absent on a failed capture and with nothing
    changed.
25. `selected-simulated.test.ts`: the seats, their order and their tokens
    from a result, keyword seats included; the total equals the
    always-sent tokens plus the simulated tokens used.

**It writes nothing.**

26. `grep -rnE "@/lib/actions|runInTransaction" components/diagnostics/probe/simulate`
    prints nothing, and every import from `@/lib/db` in that folder is a
    type import (review check). The E2E below compares the database
    before and after.

**End to end and device.**

27. New `e2e/tests/diagnostics-probe-simulate.spec.ts`, both gates on and
    the local embedder installed, `pnpm test:e2e -- diagnostics-probe-simulate`
    passing after `pnpm build:web`: play a turn whose action seats a
    happening, as `e2e/tests/retrieval.spec.ts`'s does. Once no run is
    live, open its capture and press `Simulate`. On a type the stored
    capture seated a row in, lower the budget to 1: as many rows read
    `DROPPED` as the diff line counts and as the capture had seated.
    `Done` shows the captured results again. `Simulate`, an edit and the
    top bar's back arrow twice end on the list. The story's `stories` row,
    the branch's `deltas` count and highest `log_position`, and every
    `probe_captures` row (id, `summary`, `length(payload)`) read the same
    before the first press on `Simulate` and after the last.
28. On the slot emulator at phone width, recorded in Implementation
    notes: a budget typed in the Sheet with the keyboard up; hardware
    Back closes the Sheet, then returns to inspect, then to the list; the
    name cell stays opaque and in step on a tinted row; the light line
    doesn't name `Deep`.

**Mutation checks**, recorded in the PR (copy aside, mutate, run, restore
with `cp`; never `git stash`):

29. Each turns its named test red: the opener leaving the step in place
    (2); leaving with `changes` kept (2); `stepBack` closing the capture
    from simulate (3); `applied` taking a bad value (4); a non-refusal
    rethrown (6); the covered hub computing (7); the predicate reading
    `scoreMoved` (8); the diff line counting by another rule than the
    filter (9); the tokens used clamped to the budget (13); one refused
    type's sentence built from its reason alone (15); the raw row compared
    unparsed (23).

**Canon and shared files.**

30. The canon, wireframe, inventory, followups and triage edits under
    Scope: in are in the PR.
    `grep -rnE "diff-(add|rem|mod)" docs/ui docs/memory` prints nothing,
    and `memory-probe.md` holds no `65 %` (review check).
31. **[Slice 7b.9](./09-probe-ways-in.md).** The mirror is its own
    second-to-land criterion for this slice.
    - **If it has landed,** `e2e/tests/probe-ways-in.spec.ts` passes
      unedited, its unit tests do but for `simulate: null` on an opened
      capture, and:
      - the slot: `open` keeps `missing` beside `capture`, the step is on
        `capture` alone, and entering simulate does nothing on `missing`;
      - Back: `missing` → list in one step, simulate → inspect → list in
        two, `isPushed` true for all three, and `missing`'s subtitle its
        own (`probe-back.test.tsx`);
      - the header: the settings line, then `Simulate`, `Export`,
        `Delete` in inspect; `Done` and the link alone while simulating,
        and `Values ↑` on phone;
      - the tab body: the empty pane under a held arrival and
        [`No capture for this turn`](./09-probe-ways-in.md#no-capture-for-this-turn)
        still draw, and leaving the tab still clears `missing`;
      - the arrival: one at a capture left in simulate lands on inspect
        with no edits, by `withCaptureOpen`;
      - `opened-capture.stories.tsx` holds its stories of `Export` and
        `probe-back.test.tsx` its cases of `missing`, each beside this
        slice's. The PR names both counts, before and after: a story or a
        case a rebase drops turns nothing red;
      - its locators, its `probe.noCapture` and export keys, its two
        reads in `probeReads`, its passages of `memory-probe.md` and
        `probe.md`, and its states of `memory-probe.html` are there;
      - `DEEP_CAPTURE_OFFERED` is true in `.ts` and false in
        `.native.ts`, neither file is in this slice's diff, and the light
        capture's line names `Deep` on the desktop.
    - **If it hasn't,** this slice creates both files, both false, and
      exports the constant from `lib/probe`; `open` stays a union on
      `kind` with one variant, and `back` and the tab body switch on that
      `kind`, so `missing` joins without a rewrite; the action row reads
      `Simulate`, `Delete`; and the light capture's line doesn't name
      `Deep` on any platform.
32. **Milestone 7c.** If
    [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
    has landed, its entry under Tuning and play testing is unchanged; if
    [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
    has landed, `lib/stores/index.ts` keeps its lead picker exports; if
    any of
    [7c.1](../../07c-story-settings-memory-engine/slices/01-story-settings-per-tab-saves.md),
    7c.2,
    [7c.7](../../07c-story-settings-memory-engine/slices/07-regenerate-summary.md)
    and
    [7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md)
    has landed, `component-inventory.md` keeps its rows. If one hasn't,
    it lands second and adds its lines beside this slice's.
33. `pnpm lint`, `pnpm format:check`, `pnpm compiler:check`,
    `pnpm typecheck` (with the git-ignored `expo-env.d.ts` moved aside),
    `pnpm lint:docs`, `pnpm test:run` and `pnpm test:e2e` pass. On a
    many-core machine, where a whole-project Storybook run aborts, the
    unit project and the Storybook project in chunks stand in for
    `pnpm test:run` locally, and CI runs it whole.

## Tests

- **Unit (vitest, `--project unit`).** The pure parts carry the logic:
  the edit and its bounds, the outcome, the row's change, the marks and
  sentences, the settings comparison, the simulated `Selected`, the slot
  updaters and the two-step Back. The hook's delay and its rest while
  covered run in jsdom. Results come from `simulateCapture` over the
  simulator's own fixtures (`lib/probe/__tests__/sim-fixtures.ts`), never
  from results written by hand.
- **Stories (storybook project, play functions).** Every notice, light
  and deep, the panel, the diff line, the settings line and the marks, at
  the three widths, over 7b.8's payload fixtures and
  [the ones added here](#fixtures). A story of the whole tab reads
  through 7b.7's stand-in. A deep capture here is always a fixture:
  before 7b.9 only a development route can ask for one.
- **E2E (desktop).** Criterion 27, on a light capture from a real turn.
  Its name is outside `story-settings-*`, a prefix Slice 7c.1 counts.
- **Emulator.** Criteria 12 and 28, on the slot's.
- **Bench.** The first task's file, kept so a later change to the replay
  can be priced again. It asserts that no type was refused, and no time.
- **Pending, in the manual pass after Milestone 7c closes,** and blocking
  nothing here: the panel and the tinted table on a physical Android
  phone, with TalkBack once, and one pass over a real story's captures on
  the desktop. `Deep` stays hidden on Android until R13's measurement has
  run, so a deep edit there belongs to that procedure, 7b.9's.

## Open questions

None open. Planning settled each question this doc carried
(2026-12-28); the answers are in
[Implementation notes](#implementation-notes).

## Implementation notes

Four stacked pull requests: the groundwork, with nothing on screen; the
result on screen; the settings line with the E2E spec; and a small one
that narrows what the simulator refuses (Q171 below). The work waited
for 7b.9 (D1), since landing first would have put the rebase on pull
requests already in review; so criterion 31 took its "has landed" arm.

### Developer decisions

- **No emulator run for the cost of one edit (D2).** The desktop answer
  was in 7b.8's bench, about 87 ms at 768 dimensions against the rule's
  50, so a pause. An emulator's absolute time doesn't count, `Deep` is
  hidden on Android, and nothing here hangs on the figure.
- **One timing of the screens on the emulator, beside D2 (Q166: "A").**
  D2 covers the replay's time, which this slice didn't time there. The
  figures are under [What one edit costs](#what-one-edit-costs).
- **Every capture waits 250 ms after the last edit (D3),** light ones
  too, and so do `↶` and `Use current budgets`, where the brief had a
  light capture answer as the user types. A half-typed budget (7,
  70, 700) is in range and would flash every seated row `DROPPED`.
  Entering simulate isn't delayed.
- **A moved rank is shown and not counted (D4),** against the brief's
  recommendation. The rank cell shows `was 5`. A row counts as changed
  when its seat, its result, its shown score or its revival mark changed.
  One row that falls far shifts the rank of every row it passes, so
  counting ranks would fill `Changes only`; no mark at all would hide a
  diversity edit. The diff line's third count reads "changed": canon's
  "score changes" was untrue of a changed result.
- **A row's Sheet works the simulated steps alone (D5),** with no `was`
  per step. That would be a second explanation, over the captured ranker,
  with a rule for a step on one side only, and the row it opens from
  already carries the comparison.
- **A refused type in `Selected` is one line, and `–` for its figure and
  both totals (D6),** spoken "not simulated". The brief's partial total
  would read as the prompt's size, and `Selected` never leaves a figure
  out of a sum. Nothing there marks what joined or left.
- **The settings line is hidden while simulating (D7).** A phone's header
  takes about 200 px before the diff line, and drift changes nothing a
  simulation computes. The brief's reason, that `Use current budgets`
  says it already, covers five of the 40 values.
- **On a deep capture, an edit under which every query weighs 0 is a bad
  edit (D8).** The weights of the queries the capture holds are marked
  and the last result stands. The reason recorded with the decision was
  that the ties over a pool past the cut lift cut rows, so the type would
  be refused with a sentence about something else. That mostly ended with
  the fourth pull request: with every other value as the app has it, such
  rows fall under the minimum. What is left is that every blend is 0 and
  only a keyword match still scores, so there is nothing to rank by. A
  light capture re-weighs no query, so it isn't held to this.
- **The simulator's merge is exported (D9),** as `mergeRankerParams`: the
  table, the revival rule and the Sheet need the values an edit ran
  under, and a copy in the screen could drift from the engine's. No
  behaviour of `simulate.ts` or `replay.ts` changed, but for the refusal
  rule of the fourth pull request (Q171 below).
- **The edits outlive a hub tab switch and leaving the hub (D10),** as
  the hub's other view state does. A switch reads the capture again, and
  until it has decoded the header holds `Done` alone. 7b.7's header there
  would have put `Delete` where `Done` is about to be, and made Back a
  press that changes nothing. A read that turns out unreadable drops the
  step.
- **Rows are 44 px while simulating, at every width, and a mark takes a
  second line of its cell (D11).** On one line result, mark and earlier
  score would need about 405 px (arithmetic, not measured), and a cell
  can't know its table's width. The price: a wide table shows about a
  third fewer rows. `was` is primary text at the table's size, since no
  smaller one exists.
- **On phone the values Sheet's heading repeats the three counts (D12).**
  The keyboard lifts the Sheet over the diff line, and the scrim dims
  what is left of it.
- **A fourth pull request (Q171: "A"):** `Simulate` refuses a type only
  when it needs the missing token cost. The pre-filter and the diversity
  step read no cost, and the budget walk tests the minimum and the bypass
  before it reads one. So each type is ranked to the end, and one is
  refused only if a row lifted over the cut ends anything but
  `below threshold`. Such a row is a result like any other, with no text
  and no cost. A rank can now appear or go under an edit: a row the edit
  cuts keeps `was 5` under an empty rank, and its spoken name says "was
  rank 5" (provisional), since "was 5" would read as the earlier score.
  Over a hand-written story of 41 chapters, embedded with the app's MiniLM
  and brought to the similarity and pins of a chapter the app's classifier
  wrote (every pin at 1), 672 single edits that could move Happenings
  refused it 448 times before and 35 after. The gain falls with a model
  that finds all texts more alike, down to none; EmbeddingGemma wasn't
  measured. What still refuses is in [triage](../../../triage.md).

### Decided during the run

The coordinator's. The developer may overrule those marked provisional.

- **While any value is bad the pause takes no new edit:** the result
  standing is the one shown, and a pending in-range value is dropped. An
  accepted edge, not an intended one: after a hub tab switch with a value
  still bad, the tables open on the last good edit applied, not on an
  older result that was on screen. CodeRabbit raised it on #1068.
- **A changed row that kept its seat says `CHANGED`** on the result's
  second line, and "changed" when spoken (provisional).
- **Sentences were reworded where a check found a case they weren't true
  in** (provisional). The old and new ones are side by side under
  Decisions pending in #1068 and #1071.
- **A bad value is said on screen** after the same pause, and the phone
  Sheet's heading has no counts before an edit (provisional).
- **`Selected` follows a new result a moment later,** between two results
  of one step, through `useDeferredValue` on its seats (provisional). The
  price, on the emulator: with 481 more rows at once it is right about
  0.1 s later (931 against 828 ms), and while typing goes on after that
  result it keeps showing the old one, under counts that are already new,
  until about 0.9 s after the last key. With no edit left, as after `↶`
  on the last one, the captured rows show at once, in one blocking
  render: about 1.5 to 1.7 ms a row on the emulator, by this slice's
  timings, not retimed since. After more than 5 s of typing without a
  250 ms gap React draws `Selected` in one block, 863 ms (977 at worst)
  on the emulator.
- **A deep edit's cost on desktop is left,** with a
  [triage](../../../triage.md) entry.
- **A typed `-0` is taken as 0.**
- **The settings table fits its width and never scrolls sideways**
  (provisional). First built at 560 px and scrolling both ways, it hid
  `Now` on a phone with no hint of it, so a row read as a whole one. The
  columns now share a phone's width, the heading row stands still over
  the rows, and on native a row is one spoken element.

### The brief's open questions

D4, D5, D6, D7, D8 and D10 above answer six. The rest:

- **The bounds.** A budget is any safe integer of 0 or more, as Story
  Settings has it. Weights go to 100; decay and the keyword and
  lore-priority boosts to 10; matched chapter from 1 to 10; revival and
  the lowest score from 0 to 1; diversity from the engine's own floor,
  above 0, to 1. A captured value past a panel bound is never marked.
- **`Skipped for budget`** counts the simulated rows and the captured
  matches that no pool holds, by 7b.8's rule.
- **The settings line's number** is the rows it opens to. A ranker value
  goes by the panel's own name after "App's ranker", a weight's and a
  boost's with its group's name between. Twelve have no input there: decay for lore and chapters takes the panel's group name with
  the type's, and the other ten got strings of their own.
- **`Use current budgets`** isn't shown when the story's settings can't
  be read.
- **The damaged words** stand under the header, in place of the diff
  line, the strip, the sections and the panel. `Done` leads back.
- **"The room it has left"** in canon stays, though Slice 7c.8 builds it.

### What differs from the brief

- **`↶` goes as it is pressed; `Use current budgets` stays:** it shows
  while the story's budgets differ from the captured ones, which a press
  doesn't change.
- **Focus follows the button.** `Simulate` and `Done` each unmount as
  they are pressed and hand focus to the one that takes their place, and
  `↶` hands it to its input, on web. `NumberInput` takes a `ref` for
  that.
- **The panel's column is 288 px, in a row that is there in inspect too:**
  a wrapper added only while simulating would remount the open section and
  lose its scroll. The capped scroller around a notice left
  `FailedNotice` for a component of its own, since a plain notice can't
  shrink over a table.
- **The diff line is one plain line,** with no band of coloured counts.
- **The panel reads its step from the store itself,** not from a prop: a
  prop crosses the Sheet's portal a commit late, and digits typed fast
  turned into another number, which was applied (`1500` as `11500`).
  Through the emulator's soft keyboard, by scripted taps about 36 ms
  apart, 23 of 60 tries went wrong before, and none of 60 after.
- **`useLaidOut`, 7b.8's, keeps the lower of two heights a rounding
  apart.** A part's height differs by a pixel with where it stands, the
  heights set the table's minimum, and the minimum moved the parts, so
  the screen never stopped laying out. `main` had it too, for a failed
  capture with its keyword matches closed, 360 dp wide and 560 to 624 dp
  high. On this branch it reached 688 dp, and an approximate type with
  its matches open showed it too.
- **A failed capture's `Simulate` is a plain `Button`, not a
  `ReasonButton`,** which put the reason in a column with it and pushed
  `Export` and `Delete` off their line. The reason is the tooltip on web
  and a line under the row on native.
- **The gap round each `·` in the diff line is left** 1.5 dp wider on its
  right on Android.
- **A capture found damaged at `Simulate` keeps the settings link** beside
  `Done`.
- **The light capture's line names `Deep` only where the box can be
  ticked:** `DEEP_CAPTURE_OFFERED`, and the story's own probe switch on.
- **The current settings come from a hook over the stories store,**
  `useStorySettings`, not from `storySettingsPanelData`: that wants a
  hydration value the hub doesn't keep, and its "missing" is a story with
  no row, where this slice's is a null column.
- **The embedding model is compared by id alone.** A capture records
  nothing else about it, and its format is closed. What that misses and
  overstates is in
  [Param drift](../../../../memory/probe.md#param-drift).
- **The settings line shows over unreadable settings with nothing else
  changed,** a state criterion 24 didn't name, and its table is capped in
  height: up to 40 rows, in a header that doesn't scroll.
- **Up to the third pull request, an edit to a weight, a decay or a boost
  over a pool past the cut refused that type almost every time,** so on a
  long story the deep inputs mostly answered `✕` for Happenings. That was
  7b.2's contract as shipped; the fourth narrows it (Q171 above).
- **Criteria read otherwise than written** (1, 10 and 22 were amended
  in place): 5 allows 1e-9 and drops absent queries, and its red run sets
  `1e308` in the test. 12's label case is in `score-columns.test.ts`; the
  native table's test is unedited. 21 tests the tablet in a 640 px frame,
  the tier's floor. 23 adds a leaf to the snapshot's type, since removing
  an entry proves nothing, and its unparsed row is caught where the parse
  is, in `use-story-settings.test.tsx`, and by `settings-drift.test.ts`'s
  older row. 25's file holds the refused types beside the seats, which
  `selected-model.test.ts` already held. 27 edits Happenings, which has no
  keyword seats, so a budget of 1 empties it. 29's clamp is at
  `ranker.ts` for the deep fixture and `simulate.ts` for the light one. 31
  also took a mock for the link's hook in `capture-header.test.tsx`.

### What one edit costs

`pnpm bench:simulate`, medians over 1,070 rows, of which the cut keeps
200, 200, 200, 120 and 60, all five types simulated:

| Edit                        | Desktop  |
| --------------------------- | -------- |
| Diversity, 384 dimensions   | 45.33 ms |
| Diversity, 768 dimensions   | 87.24 ms |
| One budget, a light capture | 0.41 ms  |

On the emulator's Hermes 7b.8 measured a deep replay at about 3.8 s with
number arrays and derived about 4.0 s for base64
([its record](./08-probe-inspect.md#two-checks-on-the-emulator)). A deep
edit does the same work.

In the app a deep edit takes longer than in Node. On desktop, over 1,200
rows at 768 dimensions, it blocks 124 to 143 ms at the median, 148 at
worst. The same `simulateCapture` call takes 115 to 123 ms in Electron
against 88 in Node, and 85 % of it is the ranker's `cosine`.

Since the fourth pull request an edit that lifts a row costs what any
deep edit does: it used to stop at the first lifted row of a type. Over
the same 1,200 rows in Node, a weight edit that refused one type went
from 69 to 93 ms, one that refused three from 20 to 94.

The screens, the longest block: a keystroke 24 ms at worst on desktop and
56 on the emulator; an edit of a light capture with 1,250 happenings,
36 ms at worst on desktop and 50 to 260 (medians) on the emulator.
`Selected` with 481 more rows at once went from 828 to 168 ms (medians)
on the emulator with the deferral, and is right about 0.1 s later for it.
The emulator ran a non-dev bundle on a desktop processor, so none of its
figures says how fast a phone is. The screens were timed before the typing
fix under [What differs from the brief](#what-differs-from-the-brief).

### The device check

On `Aventuras_Slot_1`, an emulator at API 36, with a dev bundle and
software rendering, on 2026-12-29. Captures were built from the fixtures
and stored by the writer's own functions; no turn on the device wrote one.
The pass ran before the three fixes it led to
([above](#what-differs-from-the-brief)); the settings line had a later
one, on a build with those fixes in. The first typed with `adb` key
events; the typing fault was then driven through the soft keyboard too.

- **Held:** a tinted row's name cell stays opaque and level with its row
  in a sideways scroll; a budget typed with the keyboard up shows its
  counts in the Sheet's heading; hardware Back closes the keyboard, then
  the Sheet, then returns to inspect, then to the list; the light
  capture's line doesn't name `Deep`. Nothing is cut in the two-line
  cells at font scale 1.0 or 1.3, nor at 1.3 on 360 dp in the diff line, a
  refused type's notice or the Sheet's counts.
- **The values Sheet (M5):** the last of six and of eighteen inputs is
  reached by touch. On 360 × 640 with the keyboard up it shows one input
  row at a time.
- **A large font (M4):** at 1.3 on 360 dp the name (96 dp) and the result
  are whole, and the score needs a sideways scroll, as D11 accepted.
- **`Selected` on an applied edit (M6),** timed on the same emulator with
  a non-dev bundle: 481 more rows at once blocked 168 ms (207 at worst),
  an ordinary budget edit 60 ms (63 at worst).
- **A short phone (M7):** on 360 × 640 under an approximate notice, the
  header and the diff line take 204 dp and 1.7 table rows show; the last
  row can be scrolled to whole. The notice itself has no height there, so
  its sentence can't be read on that screen, though the section's name and
  the diff line still say `approximate`.
- **The settings line, open:** at 411, 360 and 320 dp and font scale 1.0
  and 1.3, with 7 changes and with 40, its three columns fit, no word is
  cut and a long model id wraps in its column. Each row is one element
  whose label names the setting and both values. Nothing lays out again
  at rest on 360 × 640 with it open.
- **The settings line's price on a short phone:** open at its cap, it
  leaves a type's section 58 dp on 360 × 640 (206 with one change), which
  shows the funnel line and no row. At 720 dp tall the filters and the
  table's header show too, at 800 two rows. Closing it gives the room
  back. Left so: the header doesn't scroll, and the reader opened it. A
  later slice could lower the cap on phone.
- **Not run:** TalkBack and a physical phone, which are on the manual
  list; a release build, since the pass ran on the slot's installed debug
  client; dark themes, whose contrast unit tests compute for every theme.

### Pending for the manual pass

Not blocking, and listed for the pass after Milestone 7c closes: the
values Sheet with the keyboard up, fast typing in it, and the tinted
table on a physical phone, with TalkBack once; a desktop screen reader as
the diff line changes; and one pass over a real story's captures on the
desktop. A deep edit on a phone belongs to the `Deep` procedure, 7b.9's.

### For later slices

- **A capture's simulate step** is changed through three updaters of
  `lib/stores`: `withSimulateEntered`, `withSimulateLeft` and
  `withSimulation`, which applies a step-to-step function to the standing
  step of a named capture. The functions that set, restore and fill
  leaves are in `probe/simulate/simulate-edit.ts`, beside the bounds.
  `simulate` is required on `ProbeOpenCapture`, so a new opener that
  forgets it doesn't compile.
- **Marks key off `ColumnContext.compare`,** never off a row having a
  simulated half: a refused first edit then keeps the columns' widths.
- **`rowChanges` is the one rule for a change.** The filter, the tint and
  the diff line all read it.
- **`SIM_CASES`** (`probe/fixtures/simulate-cases.ts`) names pairs of a
  capture and an edit whose result a test holds: each kind of mark, each
  set of refused types, a bad stored budget, a row with no cost.
- **`mergeRankerParams`,** from `lib/probe`, gives the ranker values an
  edit runs under. Call it once a result: the table memoizes its columns
  on the object.
- **`useStorySettings(storyId)`** reads any story's settings as pending,
  unreadable or parsed, and `useStoryProbeSwitch` rests on it. It returns
  a new object after each rehydrate, so it is read in render and never
  compared or put in an effect's dependencies.
- **`view.expanded`** holds the key `settings` for the settings line.
  `isExpanded` and `toggleExpanded` come from `probe/sections`, and a
  view outside the sections writes through `withViewOf`
  (`probe/capture-view.ts`), which `slotStillNames` beside it guards: a
  write for a capture the slot no longer names does nothing. It takes the
  capture's two ids, and a caller keys its setter on those, never on the
  whole `open`, which holds the draft: a new setter at each key redraws
  all of `Selected`.
- **A control in a Sheet, Dialog or Popover whose value lives in a
  store** reads it from the store there, not through a prop. A bottom
  Sheet's portal on every platform, and a Dialog's or Popover's on native,
  hands a prop on a commit late, and a field that rewrites its text from
  its `value`, as `NumberInput` does, can then respell what was typed,
  `1,25` as `1.25`
  ([lesson](../../../lessons-learned/portal-controlled-textinput-caret.md)).
- **A new ranker constant or a new captured setting** fails to compile in
  `settings-drift.ts` until it has a name and a current value.
