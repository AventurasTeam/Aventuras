# UI principles

Cross-cutting design decisions — the philosophy and
architecture-shaped rules that apply across multiple surfaces. Each
per-screen doc references these. Adding to this file should happen
when a decision has (or will have) impact on more than one screen
and is conceptual rather than visual-spec.

Component-shaped patterns — entity rows, large-list rendering, the
Select primitive, the raw JSON viewer, import affordances — live in
[`patterns/`](./patterns/README.md). The split keeps this file
focused on the "why" behind the decisions; patterns hold the "how"
of reusable primitives.

---

## Naming convention — World / Plot and their "panel" descriptor

The dedicated screens for world-state management are called **World**
(entities + lore) and **Plot** (threads + happenings). These are
**proper-noun names** — capitalized, standalone in UI chrome (screen
labels, breadcrumbs, inventory).

In **prose and UI action text** where standalone "World" or "Plot"
reads grammatically awkward, add the common-noun descriptor
**"panel"** (lowercase): `Open in World panel →`, "the Plot panel
handles…". The descriptor never gets capitalized; the name always
does.

---

## World / Plot split — unified panels by purpose

World-state data is split across two panels, clustered by interaction
pattern:

- **World** — entities (character / location / item / faction) +
  lore. World-building material — things that _exist_. Master-detail
  workshop pattern: filterable list on the left, single-row detail
  with tabs on the right, explicit save session, peek drawer for
  summary access in the reader. Per-kind tab composition (characters
  get Overview/Identity/Carrying/Connections/Settings/Assets/Involvements/History;
  Carrying is character-only, Settings applies to every kind; lore
  gets a simpler composition keyed on its schema).
- **Plot** — threads + happenings. Narrative progression — things
  that _happen_. Different pattern (dashboard / monitor / audit
  rather than workshop), reflecting that these rows are predominantly
  classifier-written and user-audited, not user-authored.

The reader's right-rail Browse dropdown lists all 7 categories grouped
by panel:

```
── World ──
Characters
Places
Items
Factions
Lore
── Plot ──
Threads
Happenings
```

Clicking any category in Browse lists rows in the rail. Clicking a row
opens a peek drawer. The peek's `Open in [World|Plot] panel →` link
routes to the appropriate surface with the row pre-selected.

---

## Top-bar design rule

Three tiers of chrome, plus a screen-class scope rule for the
Settings icon. The top bar must never grow unbounded; every element
earns its slot via one of the tiers below.

### Universal essentials

Render on every screen with chrome (in-story and app-level alike):

- **Left slot** — Logo on the root surface (story list);
  ← Return ([stack-aware](#stack-aware-return)) on every other
  surface. The two are mutually exclusive: the root has no
  back-target, non-root surfaces don't need the app logo for
  identity (story title / breadcrumb carries it). Both occupy
  the leftmost slot of the top bar; same rule across desktop,
  tablet, phone.
- Breadcrumb (screen-level path; see
  [Master-detail sub-header](#master-detail-sub-header) for the
  in-pane navigation case)
- Actions entry point (icon button, opens the Actions menu — see
  below)
- Settings icon (scope-determined — see
  [Settings icon scope](#settings-icon-scope))

Onboarding (first-launch, transient, empty stack) is a special
case — chromeless per
[`screens/onboarding/onboarding.md`](./screens/onboarding/onboarding.md);
no logo, no Return. The empty-stack-confirm clause of stack-aware
Return still fires if the user attempts back via hardware / gesture.
Wizard carries its own minimal chrome (`[← Cancel]` on left, step
indicator centered, no logo) and already conforms to the left-slot
rule.

### Universal in-story chrome

Render on every in-story screen — reader, World, Plot, Story
Settings, Chapter Timeline:

- Generation status pill (hides when idle, shows during active
  pipeline phases: `reasoning…` / `generating narrative…` /
  `classifying…` / `updating memory…` / `closing chapter…`). Driven by pipeline event
  stream (per [`generation-pipeline.md`](../generation-pipeline.md)).
  Pipeline state is global to the active story; users navigating
  between in-story sub-screens during generation deserve the same
  affordance and click-to-cancel popover the reader has.
- Chapter token-progress strip. Small visual cost; tells users how
  close they are to chapter close regardless of which sub-screen
  they're on. No textual label, doesn't collide with the breadcrumb.
  Useful for awareness; ignorable when irrelevant.

### Reader-only chrome

Render on the reader / composer only:

- Chapter chip ▾ (chapter popover with jump + manage)
- Time chip (in-world date-time display)
- Branch chip (icon + count badge, shown only when > 1 branch
  exists — single-branch stories omit it). Tooltip reveals branch
  name; click opens the
  [Branch navigator](./screens/reader-composer/branch-navigator/branch-navigator.md#navigator--popover-desktop).

These are pulled from sub-screens for two reasons. Chapter and time
are textual indicators that overlap semantically with the breadcrumb
on every sub-screen — the breadcrumb already names where the user
is in the story. Branch navigation is a reader-level concern;
sub-screens don't switch branches as a primary action.

### Settings icon scope

The gear glyph's scope is determined by the screen's class:

- **Regular gear ⚙** opens **App Settings**. Renders only on
  app-level surfaces (story-list, Vault). Absent from in-story
  chrome. Also deliberately absent from **Diagnostics** — the
  Diagnostics top-bar is intentionally lean (`[←] [Diagnostics]
[⚲]`); the App Settings shortcut lives in the Actions menu
  rather than duplicating chrome.
- **A dedicated story-scoped icon** (specific glyph picked at
  visual identity) opens **Story Settings**. Renders only on
  in-story surfaces (reader, World, Plot, Chapter Timeline).
  Absent on Story Settings itself (self-reference).

App Settings remains reachable from in-story screens (and from
Diagnostics) via the Actions menu rather than chrome. Visual
identity must pick glyphs that read clearly different at glance —
both icons being "geary" defeats the rule's purpose.

**Scratch glyph vocabulary** for top-bar / chrome (placeholders
pending visual identity; chosen so wireframe ASCII and HTML mocks
read consistently and don't collide with row-action vocabulary in
[`patterns/icon-actions.md`](./patterns/icon-actions.md#glyph-vocabulary)):

| Concern        | Glyph | Notes                                               |
| -------------- | ----- | --------------------------------------------------- |
| App Settings   | `⚙`   | Regular gear; app-level surfaces only.              |
| Story Settings | `⛭`   | Gear without hub (`&#9965;`); in-story surfaces.    |
| Actions menu   | `⚲`   | Neuter symbol (`&#9906;`); chrome overflow / Cmd-K. |
| Return         | `←`   | Stack-aware back; see "Stack-aware Return" below.   |
| Branch         | `⎇`   | Reserved for branch semantics (chip + per-entry).   |
| Overflow row   | `⋯`   | Per-row / per-card overflow menus.                  |

`⎇` (branch) MUST NOT be reused for Actions or any non-branch
surface. The visual similarity at small sizes is real (`⚲` and `⎇`
both read as "circle with a stroke"); reviewers who confuse them
in mocks should treat the doc text as authoritative.

Visual identity (session 5) picked the canonical Lucide names for
this scratch table — see
[`foundations/iconography.md → Top-bar / chrome`](./foundations/iconography.md#top-bar--chrome).
Wireframes continue to render the scratch glyphs above for
visual placeholder consistency per the
[wireframe-authoring rule](../conventions.md#wireframe-authoring);
the iconography table is the implementation reference.

### Master-detail sub-header

**Master-detail surfaces with a kind selector + list pane** (World,
Plot) render an in-pane breadcrumb sub-header below the top bar
(`Characters / Kael`, `Threads / Crown's bargain`). The top-bar
breadcrumb is screen-level (`<story-title> / World`) and stays
stable as the user navigates list rows; the sub-header is reactive
content that updates with the in-pane selection.

**Single-content surfaces and master-detail surfaces with a
category rail** (Story Settings, Chapter Timeline) put the full
breadcrumb inline in the top bar — no sub-header. Their inner
navigation is captured by the rail or the list itself.

Any action beyond what these tiers and rules permit lives in the
Actions menu or the screen-specific chrome.

### Breadcrumb tappability

Both the top-bar breadcrumb and the master-detail sub-header are
**tappable for navigation**. Each parent segment in the path is a
link to that ancestor; tapping clears any subsequent state and
lands on the parent.

- **Top-bar breadcrumb segments.** `Aria's Descent / World` —
  tapping `Aria's Descent` returns to the reader (story root);
  tapping `World` is a no-op when already on World, otherwise
  navigates to the World list state.
- **Sub-header segments** (master-detail surfaces). `Characters /
Kael Vex` — tapping `Characters` clears the row selection
  (returns to "no character selected"; on phone, equivalent to
  popping the detail full-screen route per
  [the collapse rule](./foundations/mobile/collapse.md#two-pane-navigation-surfaces-world-plot-settings)).
- **Current segment is inert.** No-op on tap. Visual treatment
  emphasizes the segment (bold, full-color) as the "you are here"
  marker. If the current segment's text is truncated, tap reveals
  the full text in a transient popover per the
  [tap-to-tooltip rule on inert chrome text](./foundations/mobile/touch.md#tap-to-tooltip-on-inert-chrome-text).

The rule applies on every tier (desktop, tablet, phone). Same
expectation across platforms; standard UX convention. Tapping a
parent breadcrumb segment is a chrome-resident shortcut to the
back-arrow-plus-filter-selection equivalent path.

Stack-aware Return interaction: tapping a breadcrumb segment is
equivalent to popping the navigation stack repeatedly until that
segment is the current location. The stack updates coherently; no
orphan-state issues.

---

## Stack-aware Return

Header back-button (←) and system-level back actions (mobile
hardware back button, swipe-back gesture, etc.) are **stack-aware**:
they pop the in-session navigation stack rather than always routing
to a fixed parent.

- **Stack scope**: in-session only, reset on app restart. No
  cross-launch persistence.
- **Pop semantics**: Return = pop one level. The previous screen
  is whatever the user came from, even if that's a sibling rather
  than a hierarchical parent.
- **A link to a surface already open**: an in-story link or `GO TO`
  whose target surface is already in the stack pops back to that
  screen instead of pushing a second one, and hands it the link's
  selection (row, tab), which the screen then shows. A surface with a
  dirty save session raises its navigate-away guard first. Another
  story's screen with one of the open story's above it is not popped back
  to, for the reason below: a second one opens over them. App
  Settings and the Diagnostics Hub, which open above the story, are
  reused only when the one in the stack sits on the open story's
  stack (the screen below it, past App Settings and the hub, is one
  of that story's), or, from an Actions menu entry or the hub's
  master-off link, when no story is open. The truncation toast's
  `Set window` also reuses App Settings when it is the current screen,
  and with no story open only then. Otherwise a second one opens over
  the current screen: popping back to the first would take the open
  story's screens off the stack past both leave guards, as in Library →
  hub → App Settings → a story's reader with a turn running.
- **One story at a time**: the stack holds one story's screens. When a
  screen opens another story (the reader, World, Plot or Chapter
  Timeline loading it), every screen of any other story leaves the
  stack, its Story Settings included, and App Settings and the
  Diagnostics Hub stay where they are, in order, so Return from the new
  story walks back through them to the story list. The exception: a
  screen with unsaved edits among those keeps them all in the stack, so
  a way back to a reader checks that its story is the open one. Viewing another
  story's Story Settings without opening it, as App Settings' Embedding
  models rows do, changes nothing. While the active story is busy the
  opening asks first
  ([Affordance loci](#affordance-loci)); another branch of the same
  story is the same story and opens as usual.
- **A story stays open while its screens are on the stack**: the
  reader, World, Plot or Chapter Timeline of any of its branches, or
  its Story Settings, with App Settings or the Diagnostics Hub above
  them or not. Once the last of them leaves, back to the story list or dropped
  for another story, the story is no longer open, so what follows the
  open story from the app root (the embedder switch's resume prompt,
  the embedding upgrade prompt, App Settings' drain warm-up) stops
  acting on it, and returning to the story opens it again.
- **One-shot return targets**: certain entry paths may register an
  override consumed by the next Return. **None is registered today.**
  `Edit info` on a story-list card — the case this provision was
  written for — boots the target story and _pushes_ its Story Settings
  over the list, so the first Return is an ordinary pop and every
  Return after it retraces the stack.
- **The mouse's Back and Forward (desktop)**: the Back button is a
  Return, through the same leave guards as ←, and like ← it steps an
  open detail back first. While a dialog, sheet or popover is up it does
  nothing (Esc or the overlay's own controls close it). At the root it
  does nothing, since desktop exits by its window, unless the screen has
  a step of its own, as Onboarding has past its first step. The Forward
  button does nothing: the stack keeps no forward history.
- **Empty stack (root state)**: a Return action with no previous
  page — fresh session before any navigation, or a deep-link entry
  that bypassed normal flow — is interpreted as "exit the app" and
  surfaces a confirm dialog before terminating. This matters most
  on mobile, where the system back button / swipe-back gesture is
  the primary exit pathway and unconfirmed exits drop user state
  silently. Desktop's window-close affordance is a separate exit
  pathway and follows OS-native patterns; this rule covers in-app
  back actions.

---

## Edit restrictions during in-flight generation

A generation pipeline owns the live store from begin-transaction to
commit (or abort). User-origin writes to story state and story
settings are blocked while a transaction is in flight. App Settings
isn't: a run reads the app settings it snapshotted when it began, so
there is no second writer to race. Cancel reverts the transaction and
is always available.

The constraint isn't UX — it's a coherence requirement between two
writers (user, pipeline) racing on the same Zustand store.
Implementation contract is in
[`generation-pipeline.md → Transaction lifecycle`](../generation-pipeline.md#transaction-lifecycle).

### Pipelines covered

- **Per-turn pipeline** — Pre → Retrieval → Narrative →
  Classification → Post. Triggered by user send / regenerate. User is actively
  waiting; the existing reader-chrome status pill plus the streaming
  narrative are sufficient affordance.
- **Periodic classifier pass** — chained after a turn every N
  entries, so it runs while the user reads the reply. A **blocking
  pipeline** with the banner. Phase detail in
  [`memory/classifier.md → Pipeline framing`](../memory/classifier.md#pipeline-framing).
- **Chapter-close pipeline** — catch-up passes, then boundary →
  chapter metadata → lore-mgmt (sub-jobs 3a–3f, ordered tool-calling
  tasks) → lifecycle review under one `actionId`. Triggered by token-threshold
  cross at turn-commit time, behind that turn's pass, or by explicit
  user close. Decided as a **blocking pipeline**: the user is gated
  for its full duration with a banner affordance (no streaming surface
  to anchor attention). Phase detail in
  [`memory/chapter-close.md`](../memory/chapter-close.md).
- **Chapter summary regeneration** (`chapter-summary-regen`) —
  user-triggered metadata-only refresh on any closed chapter
  (`chapter-metadata`) under one `actionId`.
  A **blocking pipeline** with the banner affordance; not
  interruptible by head reversals, and Cancel aborts cleanly with
  nothing deferred to the next turn. Contract in
  [`memory/chapter-close.md → Regenerating a chapter summary`](../memory/chapter-close.md#regenerating-a-chapter-summary).

**Head reversals pass through a pass or a close.** While either holds
the gate, regenerate, swipe, an edit of the head turn, CTRL-Z of the
turn and rollback stay enabled: each interrupts it, and the pass or
close runs before the next turn instead, with a toast saying so. The
user never waits minutes to redo the reply they just read. Two
exceptions hold the reader's actions, head reversals included, until
the run ends, and a close's re-run holds some (below). One is a pass or a close a system entry's `Retry`
started, which the pill's `Cancel` ends
([`memory/classifier.md → Failure policy`](../memory/classifier.md#failure-policy)).
The other is a Send's owed work, the pass or close it runs before its
turn: it runs under the Send's pending mark, which refuses head
reversals until the turn starts, so a reversal can't interrupt it,
minutes long for a close, and the pill's, the composer's or the banner's
`Cancel` ends the whole Send
([`generation-pipeline.md → Gate derivation as a selector`](../generation-pipeline.md#gate-derivation-as-a-selector)).
A close's re-run moves nothing, since the close it replaces stands. A
head reversal that would remove its chapter's end entry is held until
it ends, one that spares the chapter interrupts it, and CTRL-Z is
refused while it runs
([`memory/chapter-close.md → Re-running a close`](../memory/chapter-close.md#re-running-a-close)).

The turn and the close are atomic per their `action_id` (see
[`data-model.md → Entry mutability & rollback`](../data-model.md#entry-mutability--rollback))
— a single CTRL-Z reverses an entire turn or chapter-close, and
the orchestrator uses the same reverse-replay machinery to abort
mid-flight. A pass is never an undo target; CTRL-Z steps over it.

### What's gated

User-origin mutations to: story entries, entities (fields, status,
state, `injection_mode`), happenings, awareness links, lore,
threads, branch operations (rollback, switch, branch creation and
delete),
chapter metadata edits (title, theme, summary, keywords), chapter
summary regeneration, chapter delete and re-run, story
settings, calendar swap, lead switch, mode switch (possible only
before the story's
[first turn](./screens/story-settings/story-settings.md#orthogonal-axes)),
narration switch, manual `worldTime` correction, story-level
backup / export when reachable from inside the story (the Actions
menu, Story Settings), and App Settings' Data actions — full backup,
restore, export all stories — while App Settings is open over a story
whose edit gate holds (see
[`parked.md → Backup / export consistency`](../parked.md#backup--export-consistency)).

### What's not gated

- **Read-only browsing** — peek drawer, panel navigation, chapter
  timeline reads, branch navigator reads, the streaming narrative
  itself. Reads of the live store during pipeline writes are
  accepted; the user sees state in motion as the pipeline
  progresses.
- **Per-row export** — `⋯ → Export … as JSON` on a World or Plot
  detail head reads one committed row, like `View raw JSON`, so it
  stays live. A file exported mid-turn can hold a state that a
  cancel later reverses; the file carries one row and no links, so
  no cross-row consistency is at stake, and exporting again fixes
  it.
- **Probe captures** — `Delete` and `Clear all captures`, in the hub and
  in Story Settings, whose other controls stay gated, and an opened
  capture's `Export`. A capture is a diagnostic record, not story state,
  and nothing a turn does reads one.
- **Composing the next turn** — the composer's text and its mode
  picker stay live for the whole gate. Neither writes anything: the
  draft is component state and the composer mode is a send-time
  transform, so only **Send** is refused (and regenerate, when it
  lands), and with it the memory probe's
  [`Deep` box](./screens/memory-probe/memory-probe.md#from-reader-composer):
  a turn reads the capture mode when it writes its capture, so a tick
  made mid-turn could change the running turn. Gating the draft would
  mean the user cannot think ahead during the one stretch where they
  have nothing else to do, and it buys no coherence — there is no second
  writer to race. The `mode switch` in the gated list above is the
  story's adventure / creative mode, not this picker.
- **Cancel** — always available, reverts the transaction via
  reverse-replay of the `action_id`'s deltas. Universal escape
  hatch. A cancelled pass or close runs before the next turn instead.
- **Head reversals during a pass or a close** — see above, except
  during a system entry's `Retry` and a Send's owed work.
- **App Settings** — a run reads the settings snapshot it took when
  it began
  ([`generation-pipeline.md → A run's settings`](../generation-pipeline.md#a-runs-settings)),
  so an edit there reaches the next run and never the one in flight.
  No second writer races the run, so App Settings' settings stay
  editable while a story generates; its Data actions are the
  exception, above. Story Settings stays gated: its fields are the
  story's own state.
- **In-story navigation** — moving between reader, World, Plot,
  Story Settings, Chapter Timeline, Branch Navigator inside the
  active story, and to App Settings or the Diagnostics Hub opened
  from it, which sit on the story's stack. The transaction continues;
  affordances follow the user. Opening another story from them, by a
  screen that opens it, is not in-story and asks first
  ([Affordance loci](#affordance-loci)).

### Affordance loci

**Status pill (chrome — universal).** The pill specified in
[Top-bar design rule](#top-bar-design-rule)
gains click-to-cancel: clicking the active pill opens a small
popover with `Cancel generation` (or `Cancel memory update`,
`Cancel chapter close`, `Cancel summary regeneration`,
`Cancel suggestion refresh`) as its single action; one click triggers
abort. Pill dimensions stay
stable (no inline X chevron) so layout doesn't flicker on
transaction start / end.

**Banner (below chrome — memory & chapter-metadata runs).** A sticky
banner appears below the top bar for the duration of any
`pill-and-banner` transaction (a pass, a chapter close, or a chapter
summary regeneration); dismissed on abort, on a pass's commit, and on a
summary regeneration's commit or failure. **Rendered on every
in-story surface** (reader-composer, world, plot, story-settings,
chapter-timeline) — the banner is universal in-story chrome that
the surface itself doesn't have to opt into; whatever screen the
user is on when the run starts shows it.

```
Updating memory… [Cancel]
Closing chapter: 3 of 7 — Identity… [Cancel]
Regenerating chapter 2 summary… [Cancel]
Regenerating chapter 2 summary: part 2 of 3… [Cancel]
Chapter closed: The Tithe of Hours [Review] [×]
⚠ Chapter closed, but 2 tasks stopped early [Review] [×]
```

A close's `N of M` counts the agent's tasks, so a one-part chapter is
`of 7`. Before the first task the banner names the step instead,
boundary selection or the chapter's metadata, with no count, and the last
task's label stands until the close writes its report. Before a turn each
label leads with `Before your turn:` instead
(`Before your turn: 3 of 7 — Identity…`), since on phone, where the pill
shows only a spinner, the banner is the one place that names the wait; a
close that hasn't reached a step yet reads `Closing chapter before your
turn…`. A close's re-run reads `Reversing the chapter's close…` while it
reverses the close it replaces, and plain `Closing chapter…` before
that, since it neither chooses an end nor writes a summary; from its
first task it reads as a close. It never runs before a turn. A chapter
summary regeneration reads `Regenerating chapter <N> summary…` for a
single-part chapter (or before the first part event),
`Regenerating chapter <N> summary: part <k> of <M>…` during multi-part
summary calls, and `Regenerating chapter <N> summary: merging parts…`
from the merge call through commit; its `Cancel` aborts the run without
deferring anything, and its end dismisses the banner (no done state,
returning any close done state that sat beneath it).

A close's commit, or its re-run's, leaves the banner in a done state
instead of dismissing it: `Chapter closed: <title>`, or
`Chapter <N>'s close re-ran` for a re-run, a warning when a task stopped
early, with `Review`, which opens the
[review window](./screens/chapter-timeline/chapter-timeline.md#review-window),
and ×. Pressing either ends it, and so do its chapter stopping being
current (the chapter reversing, or another branch opening), a newer
close committing, and the story closing. A later pass's, close's or summary regeneration's progress takes the
banner while it runs, and the done state comes back after. The banner sits under every Sheet and
scrim, so its `Review` never opens the review over another surface.

Per-turn pipelines do not use the banner — the streaming narrative
is the ambient progress indicator and the composer's send/cancel
button is the eye-line action surface. Adding a banner per turn
would shift layout every reply.

**Disabled controls + tooltips (across all in-story screens).** Every
editable control the gate covers disables when a transaction is in
flight, including form save buttons (so the user doesn't draft an edit
they can't submit). Hover/focus reveals a uniform tooltip:

| Pipeline              | Tooltip copy                                                                   |
| --------------------- | ------------------------------------------------------------------------------ |
| Per-turn              | `Generation is in flight. Cancel to edit.`                                     |
| Periodic classifier   | `Updating memory. Cancel to edit.`                                             |
| Chapter-close         | `Chapter close in progress. Cancel to edit.`                                   |
| Chapter-close re-run  | `Re-running the chapter's close. Cancel to edit.`                              |
| Chapter summary regen | `Regenerating chapter summary. Cancel to edit.`                                |
| Suggestion refresh    | `Refreshing suggestions. Cancel to edit.`                                      |
| Held until restart    | `A re-run couldn't be undone. Restart the app to restore its chapter's close.` |

The last row is no run: a re-run whose own undo failed without
committing holds its branch until the app restarts, with no pill and no
Cancel, and every editable control on that branch, Send included,
disables with it
([`chapter-close.md → Re-running a close`](../memory/chapter-close.md#re-running-a-close)).
Leaving the story stays open, since nothing runs, and so does switching
to another branch
([`branch-navigator.md → During generation`](./screens/reader-composer/branch-navigator/branch-navigator.md#during-generation--switch--delete--create-blocked)).

Suggestion refresh is a hard-gate run too, and may run beside a pass
or a close, but not beside a close's re-run: while a re-run's chain
holds the branch, its catch-up pass included, the suggestion strip's ⟳
disables with the re-run's tooltip, and a refresh started any other way
is refused. Its suggestions would log above the re-run's floor and turn
the re-run's CTRL-Z into undoing the close; a chip tap writes nothing,
so the chips stay live. It doesn't run beside a chapter summary
regeneration either: ⟳ disables with that run's tooltip, and the chips
stay live. A refresh leaves Send in place rather than swapping it for
Cancel, so its cancel is the status pill's when it runs alone. Beside a
pass or a close the pill names and cancels that run, and the refresh's
cancel is the suggestion strip's ✕.

A disabled control's tooltip names the run it waits on, which is not
always the pill's. A head reversal passes through a pass or a close, so
beside one it waits on whatever else holds the gate (a refresh, a
turn) and names that run. With no such run, as during a failure
entry's `Retry`, a Send's owed work, or a close's re-run holding a
reversal that reaches its chapter, it names the pill's.

On App Settings, which shows no status pill, the Data actions that
wait on a story's gate take the run's tooltip without its `Cancel to
edit.`, saying instead that they return when it ends: the Cancel lives
on the story, one Back away.

Tooltip copy is principle-owned. Per-screen docs cite, don't
reinvent.

**Story-leave abort-confirm modal.** Navigation that takes the
user **out of the active story's stack** (story list, vault, another
story) while a transaction is in flight prompts a confirmation:

```
Generation in flight

Leaving will cancel the in-flight generation and revert any
changes.

                              [Stay]    [Cancel & leave]
```

In flight covers more than a registered run: a Send admitted in its
branch queue whose run hasn't registered yet, and a reversal's sweep
(a regenerate's among them), prompt the same way.

`Stay` dismisses the modal; user remains, transaction continues.
`Cancel & leave` triggers abort + revert, waits for a pending Send or
a sweep to end, then proceeds with navigation. A regenerate that
failed or was aborted still has its follow-up sweep to run, so the
wait covers a turn's whole body, not only its run. A pass or a close
cancelled this way runs before the story's next turn instead. Pack
edits (vault is out-of-story) naturally route through this modal — no
per-feature gate needed. App Settings and the Diagnostics Hub open
above the story, so reaching them — the Actions menu, a failure's fix
link, a toast's `Set window` — never prompts, and Back returns to the
story. An exit from them that does leave the stack, such as
`Return to Library`, guards itself.

When the story goes idle under the modal, its run committed, failed or
cancelled, nothing is left to warn about: the modal closes by itself as
`Stay` does, and the next exit goes through without asking, but for the
first half second: in that time an exit does nothing, Android's Back
included, since an Enter or a Back meant for `Stay` lands on the screen
beneath and would drop an unsent draft. A run that
chains another leaves no idle moment, so the modal stays up until the
last one ends. After `Cancel & leave` the leave goes ahead however the
run ends.

Opening another story asks the same, however its screen is reached:
from a story's row on App Settings' Embedding models tab, by a deep
link. The prompt sits where a screen opens its story (the reader,
World, Plot, Chapter Timeline), not on each link, and comes up over
that screen before it shows anything; another story's Story Settings
opens no story and doesn't ask. `Stay` goes back to the screen the
user came from without opening the other story; `Cancel & leave` opens
it once the active story is idle, and the active story's screens leave
the stack
([Stack-aware Return → One story at a time](#stack-aware-return)). If
the active story goes idle under the modal, the other story opens by
itself, since the user already stands on its screen.
Another branch of the active story is the same story and opens without
it.

### Background pipelines

Future background pipelines (style-review and anything that splits
out of chapter-close) declare their gate behavior in their Pipeline
record per the framework's contract; declaration shape and the
gating mechanism live in
[`generation-pipeline.md → Concurrency model`](../generation-pipeline.md#concurrency-model).
This principle defers all per-pipeline choices to those design passes.

---

## Actions — platform-agnostic action directory

What a "command palette" normally does, reframed to work on both
desktop and mobile:

- **Desktop:** `Cmd/Ctrl-K` opens an overlay. Also reachable via the
  Actions icon in the top bar.
- **Mobile:** tap the Actions icon, opens as a bottom sheet.
- UI label: "Actions" (not "command palette").

It is a deliberately curated, two-zone menu — a global core plus a
screen-specific contextual zone — not a literal mirror of every
action the context supports. Content, structure, inventory, and
behavior are specified in
[`patterns/actions-menu.md`](./patterns/actions-menu.md).

---

## Settings architecture — split by location

Two independent settings areas with the same layout pattern (left
rail of categories, right pane for selected category):

- **App Settings** — global, persists across stories. Scope: provider
  keys, default models per feature, **Story Defaults**
  (memory knobs, story language, composer UX prefs, suggestions
  toggle — values copied into new stories on creation; see scope
  policy below), appearance, data (backup / import / export), UI
  language, about / diagnostics.
- **Story Settings** — per-story, owned by the story row. Scope:
  identity (tags, cover, accent, etc.), definitional fields
  (mode, narration, genre, tone, setting, calendar, and the current
  branch's lead),
  operational knobs (memory, story language, composer UX prefs as
  story-owned values), Models overrides.

**Entry points:**

- **App Settings**: reached from the gear icon ⚙ in app-level
  chrome (story list; future Vault parent shell). On in-story
  screens it's reachable via the Actions menu — set-and-forget
  territory, the two-click route is acceptable.
- **Story Settings**: reached from the dedicated story-scoped
  Settings icon in the chrome of every in-story screen except
  Story Settings itself. Alternative entry from outside an active
  story: the `⋯ → Edit info` overflow on a story-list card boots
  the target story and routes directly to Story Settings; the
  first Return is [stack-aware](#stack-aware-return) and goes
  back to story-list.

Per the [Settings icon scope](#settings-icon-scope) rule the two
icons are visually distinguishable — same screen never carries
both gears.

**Storage shape mirrors the UI section split.** `stories.definition`
JSON holds definitional content (`mode`, `narration`, `genre`, `tone`,
`setting`, calendar fields); the lead the Generation tab shows is the
current branch's, a flag on its character row; `stories.settings` JSON
holds operational config (memory, story language, models, pack,
composer prefs). The Story Settings screen's left-rail "Story" /
"Settings" sections map to these two storage blobs, except the
Generation tab's story language and authoring aids, which are in
`stories.settings` so new stories can copy an app default. Full schema
and rationale in
[`data-model.md → Story settings shape`](../data-model.md#story-settings-shape).

**Settings scope policy — two patterns:**

1. **Copy-at-creation** — App Settings · Story Defaults holds
   the defaults for new stories. On creation, those values are
   copied into the new story's `settings`. After creation, the story
   owns its values; changing the App Settings default does NOT
   propagate to existing stories.
2. **Override-at-render** — `settings.models` only. Story values are
   optional; absent fields resolve to the current global pick at
   render time. Changing the global propagates to every un-overridden
   story.

Definitional fields (everything in `stories.definition`) and identity
fields (tags, cover, accent, etc.) follow neither pattern — they're
authored in the wizard or per-story, with no global default.

Per-screen detail in
[`screens/story-settings/`](./screens/story-settings/story-settings.md).

---

## Models are override-only (per-story)

`stories.settings.models` is the override-at-render half of the
[settings scope policy](#settings-architecture--split-by-location).
All fields optional — an absent field resolves to the global App
Settings default at render time; a present field pins this story
against future changes to the global. A present override pins its
model and its call settings, copied from what the slot resolved to
when it was made and owned by the story from then on.

Applies to every agent in the assignments registry. The agent set
is the single source of truth (centralized; per
[`data-model.md → App settings storage`](../data-model.md#app-settings-storage));
the override pattern is identical regardless of which agents exist.
Image generation is deferred past v1; see
[parked.md → Image generation](../parked.md#image-generation).

UI surface lives in
[Story Settings · Models tab](./screens/story-settings/story-settings.md#models-tab--overrides-only)
(per-story pickers + dashed-italic `App default` sentinel + override
dropdown). App Settings · Profiles covers the source side.

---

## Mode, lead, and narration — three orthogonal concepts

Previously "POV" was used as a catch-all. Retired from the vocabulary
because it conflated three distinct concepts.

### 1. Mode — user's relationship to the story

- **Adventure** — the user is a character. A lead entity is required
  (must be `kind=character`).
- **Creative writing** — the user is a director. Lead is optional
  (ensemble stories).

In both modes the narrator sees what the characters in the scene know,
each happening naming who of them knows it
([`retrieval.md → POV-awareness scope`](../memory/retrieval.md#pov-awareness-scope)).
The mode decides what a user's turn is, and the narrator's standing
instructions say so:

- **An adventure turn is the lead's attempt.** It is what the lead
  does, says or attempts. The narrator plays it out and decides how the
  world and the other characters respond, failure included. It may give
  the lead perceptions, sensations and involuntary reactions, but never
  a choice, a line of speech or an action the user didn't write, and it
  stops at the lead's next choice; the opening ends where the lead's
  first choice begins. Text that plainly addresses the narrator rather
  than playing the lead ("skip to the next morning") is followed as a
  direction.
- **A creative turn is a direction or prose.** The narrator writes the
  passage that carries out a turn that reads as a direction and
  continues from one that reads as prose, and writes any character, the
  lead included.

Which of the two a turn is doesn't change afterwards: the mode is set
once the story has its
[first turn](./screens/story-settings/story-settings.md#orthogonal-axes).
The classifiers read a user's turn the same way: an attempt's outcome
and a direction's events come from the narration
([`classifier.md → What the classifier reads`](../memory/classifier.md#what-the-classifier-reads)).

### 2. Lead — which character the story is about

The story's main character, held per branch: each branch has its own.
In adventure mode, the user plays this character; in creative mode,
they write about them. Same underlying field, different UI label:

- **Adventure mode UI label: `You`** (because you _are_ them)
- **Creative mode UI label: `Protagonist`** (because you write about
  them as lead)

### 3. Narration — the prose person the AI writes in

Orthogonal to both mode and lead. Governs the AI's narrative prose
person. Three options:

- **First-person**: `"I reach for the blade. The tavern is warm."`
- **Second-person**: `"You reach for the blade. The tavern is warm."`
  (classic interactive fiction style; also used in literary fiction)
- **Third-person**: `"Aria reaches for the blade. The tavern is
warm."`

Narration governs **AI output only.** It does NOT affect how the
user's own input gets wrapped — see "Composer mode" below. Composer
wrap POV is a separate setting restricted to first/third
(second-person makes no sense for user-composed input).

**The narration is omniscient, the characters aren't.** A character
speaks, acts and remembers only from what they know. In second and
third person the narration may tell what no one in the scene knows; in
first person the narrator is the lead, so the narration keeps to what
the lead knows too. A limited narrator in second and third person is
[parked](../parked.md#a-limited-narrator-in-second-and-third-person).

Field: `stories.definition.narration: 'first' | 'second' | 'third'`.

A first- or second-person story needs a lead (whose "I" / "you" the
narrator inhabits). A third-person story can have a lead too (the
camera's anchor) — or none (creative mode with omniscient narration).

Encoding:

- `stories.definition.mode = 'adventure' | 'creative'`
- `stories.definition.narration = 'first' | 'second' | 'third'`
- The lead is per branch: `entities.is_lead` on one character row of
  the branch. Two branches of a story can have different leads.

A branch **needs a lead** when either holds:

```
mode = 'adventure'
narration ∈ { 'first', 'second' }
```

The two are independent; either alone requires a lead. Optional only
in `mode='creative'` with `narration='third'`, the omniscient-narrator
ensemble case. The rule is checked where a branch acts — the wizard's
Finish, a Story Settings save that makes the story need one, the turn —
per
[`data-model.md → The lead`](../data-model.md#the-lead).

**Lead is a generation-level concept, not a UI gate.** The UI never
restricts what the user can see regardless of mode. The "view through
character's eyes" filter is a separate, opt-in UI concept that can
target any character, not just the lead.

**Lead switching is a first-class feature.** Changing the branch's
lead is allowed at any point in the narrative. Previous leads revert
to plain characters. A change is a World edit: CTRL-Z undoes it, and
rollback and regenerate sweep one made after their target. Where the
story doesn't need a lead, Story Settings can also set none. Entry
points:

- **World Panel · detail-head ⋯ menu** — `Set as lead` listed
  alongside Export / Delete / View raw JSON on any character
  entity's detail head, rendered tab-agnostically. See
  [world.md → Detail head structure](./screens/world/world.md#detail-head-structure).
- **Reader peek drawer** — character peek-head shows a `Set as lead`
  inline text-action when not lead, or a `You` / `Protagonist` badge
  when current. Quick switch without navigating out. See
  [reader-composer → Peek drawer lead affordance](./screens/reader-composer/reader-composer.md#peek-drawer--lead-affordance-for-characters).
- **Actions menu** — "Set lead character → pick" searchable command.
- **Story Settings · Generation** — the `lead character` form field
  on the Generation tab is the form-shaped surface; assigning lead
  via field is shaped differently from the per-character
  `Set as lead` action above but it's the same mutation, and like
  the others it writes when picked, outside the tab's save. See
  [story-settings.md → Generation tab](./screens/story-settings/story-settings.md#generation-tab--definitional-fields--authoring-aids).

All four are redundant entry points for the same mutation. Lead is
important enough that over-reachability beats one-true-place purity.

---

## Story-shaping content — genre, tone, setting

Sibling concept to "Mode, lead, and narration." Where mode/lead/
narration are orthogonal **axes** (each independently chosen), genre /
tone / setting are substantial **prose content** the user authors at
wizard time, injected into prompts to shape what the AI writes.

All three live in
[`stories.definition`](../data-model.md#story-settings-shape) and are
wizard-authored per story (no global default, no copy-at-creation).

### Two shapes

- **`genre` and `tone`** — preset+prose hybrid:
  `{ label: string; promptBody: string }`. Bundled preset catalog in
  code gives the user an on-ramp; the
  user can edit either field freely. Selection copies the preset's
  `displayName` into `label` and the preset's `promptBody` into
  `promptBody` — fire-and-forget, no preset id stored. App updates
  to bundled presets don't propagate to existing stories.
- **`setting`** — freeform prose only (no preset). Settings are
  genuinely unique per story; preset clustering doesn't fit. A
  future Vault content type for reusable setting templates is
  parked in
  [`parked.md → Vault content types for genre / tone / setting templates`](../parked.md#vault-content-types-for-genre--tone--setting-templates).

### No-modal-on-edit rule

Edits to genre / tone / setting prose — including post-wizard
substantial rewrites — do **not** trigger the
[Definitional-change confirmation modal](./screens/story-settings/story-settings.md#definitional-change-confirmations).
Unlike `mode` / `narration` / `storyLanguage` / `composerWrapPov` (which reframe the
user's relationship to the story or invalidate established
patterns), prose content shifts AI output from the next turn forward
without coherence breaks. A soft warn-box above the Generation tab's
Story content ("edits propagate from the next turn") is sufficient
guidance.

### Single canonical edit surface

Both `label` and `promptBody` for genre / tone are edited together
on the
[Story Settings · Generation tab](./screens/story-settings/story-settings.md#generation-tab--definitional-fields--authoring-aids).
The library card's "Genre:" overline reads `definition.genre.label`
directly — there's no echo of the field on the About tab. One
canonical edit surface per field; the library card is its own
surface where the result shows up.

### Definitional content is story-level, not branch-level

`stories.definition` lives at the story row, not per-branch. All
branches of a story share the same genre / tone / setting / mode /
narration. Editing definition propagates to all branches. The lead is
the exception: it is per branch
([`data-model.md → The lead`](../data-model.md#the-lead)). A user
wanting tonal experimentation across narrative paths uses a separate
story, not a branch. Per-branch override is parked in
[`parked.md → Per-branch definition override`](../parked.md#per-branch-definition-override).

---

## Scene presence is runtime-derived, not status

Scene presence ("is this entity in the scene right now?") is
**distinct from lifecycle status** (staged / active / retired). An
entity can be active-not-in-scene, active-in-scene,
retired-in-a-flashback-scene, etc. — these are orthogonal axes the UI
must render independently.

**Kind-dependent:**

- **character** — boolean in-scene flag
- **item** — boolean in-scene flag
- **location** — degenerate: exactly one location is "the current
  scene location" per branch
- **faction** — not applicable

Storage and derivation live in
[`data-model.md → Entry metadata shape`](../data-model.md#entry-metadata-shape).
UI consumes `metadata.sceneEntities` (characters + items) and
`metadata.currentLocationId` (singleton location) from the latest
entry on the current branch.

---

## Composer mode — send-time transform, narration-aware

Composer mode is a **send-time text wrapping** implemented in code
(`lib/composer-wrap`) — prepend and append around the user's typed
text. It is deliberately **not** a pack/Liquid macro: the wrapped string
is the user's own content, stored as sent, not prompt text.

**English stories only.** The wraps are English sentences, and the third
person conjugates English verbs. In a story whose
[language](../architecture.md#story-language) isn't English the composer
has no mode picker, and Story Settings' composer modes toggle is disabled
and says why. Wraps for other languages are
[parked](../parked.md#composer-modes-in-other-languages).

**Wrapping POV is its own setting**, distinct from narration.
Narration governs AI prose; wrap POV governs how the user's lazy-mode
input is rendered. Field:
`stories.settings.composerWrapPov: 'first' | 'third'`. The default
follows the story's mode: `first` for adventure (most natural where
the user types as the character), `third` for creative (the user
writes as a director; the value only takes effect if the story
switches to adventure before its first turn, since modes are
adventure-only).
Second-person isn't offered — "you reach for the blade" makes no
sense as user-composed input (the user isn't the narrator addressing
themselves). Adventure's next-turn suggestions are written in the same
person, so a chip reads as a turn the user could have sent
([`reader-composer.md → Next-turn suggestions`](./screens/reader-composer/reader-composer.md#next-turn-suggestions)).

Examples (adventure mode, lead = Aria):

- `Do` · first-person wrap: user types "reach for the blade" →
  `I reach for the blade.`
- `Do` · third-person wrap: user types "reach for the blade" →
  `Aria reaches for the blade.`
- `Say` · first-person: user types "who's asking?" →
  `"Who's asking?" I said.`
- `Say` · third-person: user types "who's asking?" →
  `"Who's asking?" Aria said.`
- `Think` · first-person: `*this smells like a trap* I thought.`
- `Think` · third-person: `*this smells like a trap* Aria thought.`
- `Free`: verbatim regardless.

**Narration mismatch is fine.** The AI's narration voice and the
user's wrap POV are independent; mixed voices ("You step inside the
tavern… Aria reaches for her blade.") are narratively coherent when
the narrator and the actor have different perspectives. Users who
want voice-matched entries can pick a wrap POV that aligns or use
`Free` mode and write it themselves.

**Modes are on by default, adventure-only.** Three settings gate them:

- `stories.settings.composerModesEnabled: boolean` (default `true`)
  — per-story toggle; the user opts out per story. When off, the
  composer has no mode picker; user text is sent verbatim.
- In creative mode, modes are **always hidden** regardless of the
  toggle. User is a director writing directions or prose directly — no shorthand
  to expand.
- In a story that isn't in English, modes are **always hidden** too,
  whatever the toggle holds.

If any of these hides the picker, the composer reduces to
textarea + regen + send.

**A branch without the lead it needs can't take a turn.** When the
story needs a lead and the branch has none
(per [`data-model.md → The lead`](../data-model.md#the-lead)) — the
lead deleted, or a narration change, or a mode change before the
first turn, that left this branch without one — every action that
starts a turn refuses: Send, regenerate, a failed turn's Retry and Save & regenerate. The draft
stays in the composer. `↻`, a failed turn's Retry and Save &
regenerate are disabled with the lead-missing copy as their reason,
as is the regenerate confirm's button; Save & regenerate saves before
it runs, so a refusal only at dispatch would keep the edit and drop
the run. Rollback (`×`) starts no turn, and a pass's or a close's
Retry runs regardless, so those stay live. A visible reason line
under the composer (not just a web tooltip, since Android has none)
reads the `reader:composerLeadMissing` copy: "This story needs a lead
on this branch before it can continue. Set one in World." In
adventure the mode picker also disables and shows `Free`, since a
third-person wrap names the lead (`Aria reaches for the blade`). When
the whole composer is disabled (the story still loading, or an
embedder swap pending), that reason wins the reason line; while a
turn is generating, the lead-missing line stays. A creative
third-person branch with no lead needs none and runs as usual.

**The mode resets to `Free` while the lead is missing.** The selected
mode isn't kept under the disabled picker: when the lead resolves
again (an undo or redo, or `Set as lead`), the picker
re-enables on `Free`, and the user re-picks. A draft typed while the
picker read `Free` never goes out wrapped.

**Four modes** (adventure only):

| Mode    | Purpose                      |
| ------- | ---------------------------- |
| `Do`    | Action wrapper               |
| `Say`   | Dialogue wrapper             |
| `Think` | Internal monologue wrapper   |
| `Free`  | No wrapping; user text as-is |

The wrapped text IS the saved `story_entries.content`. Mode is **not
stored** on the entry — the final wrapped content is canonical.

- Reader rendering of user entries shows just the final text; no
  mode chip, no meta.
- Editing an entry edits the final wrapped text directly.
- Rewrapping with a different mode post-send is not a v1 feature.

---

## Injection / retrieval rules for prompt context

`lore`, `entities`, and `threads` carry an `injection_mode` field
that the UI exposes as a dropdown:

| Mode       | Meaning                                                      |
| ---------- | ------------------------------------------------------------ |
| `always`   | Unconditional injection (the explicit override)              |
| `auto`     | Keyword + embedding + LLM-fallback retrieval (smart default) |
| `disabled` | Exists in data, never reaches the prompt                     |

For a place, `disabled` covers every place inside it too, with the
places around the story exempt while the story is inside
([`data-model.md → LocationState shape`](../data-model.md#locationstate-shape)).

The mode governs what the narrator sees. The extractors, which read
prose rather than write it, see every row whatever its mode, so they
can attribute a fact to a disabled row rather than create it again as
new: the periodic classifier
([`memory/classifier.md → What the classifier reads`](../memory/classifier.md#what-the-classifier-reads)),
and the per-turn fallback classifier, whose roster lists every active
and staged row
([`memory/piggyback.md → Fallback classifier context`](../memory/piggyback.md#fallback-classifier-context)).
The fallback also moves the scene, so a disabled row it names there
enters the scene, and the structural invariant below then seats it in
front of the narrator; a disabled region the story enters is one the
model walked into through the prose
([`data-model.md → LocationState shape`](../data-model.md#locationstate-shape)).
The turn records each row it seated that way (`stateReport.seatedDisabled`)
and the reader says so on the entry.

**Default: `auto`.** `happenings` deliberately don't expose this —
the `happening_awareness` graph IS their structural injection rule.

**Where the dropdown surfaces:**

- World panel · Settings tab — for entities and lore
- Plot panel · Overview tab — for threads (not happenings)

**Structural invariant** (UI implication): active + in-scene entities
are ALWAYS injected regardless of the mode dropdown. The dropdown
only governs off-scene/inactive rows. Whether (and how) the UI
surfaces this — e.g., a "structurally pinned" indicator on
active+in-scene rows so users know the mode is moot for them — is
parked in
[`parked.md → Structurally-pinned indicator`](../parked.md#structurally-pinned-indicator).

Mechanics (how `auto` retrieval works — keyword + embedding +
LLM-fallback — token budgets, the in-scene-bypass) live in
[`architecture.md → Retrieval / injection phase`](../architecture.md).

---

## Bulk operations — deferred

World panel does NOT include checkboxes or a bulk action bar in v1.
Same applies to other list surfaces (story list cards, plot rows).
Bulk ops (multi-select, batch status change, batch tag, batch
retire, batch export) are deferred pending their own design pass —
see
[`parked.md → Bulk operations on entities`](../parked.md#bulk-operations-on-entities)
for the parked sub-questions.

---

## Persistent app-level banners

Full component spec lives in [`patterns/banners.md`](./patterns/banners.md):
three variants (AI not configured, Embedder not configured, Profile
errors), mutual-exclusion priority resolver
(`no-providers > no-embedder > profile-errors`), and the
provider-only-misconfiguration carve-out that keeps lower-stakes
cases off the banner channel.

---

## Tap a thumbnail to see it full-size

Full component spec lives in
[`patterns/image-preview.md`](./patterns/image-preview.md): trigger
threshold (< ~200 px longest edge), Modal-at-every-tier surface
routing, `zoom-in` cursor, the read-vs-edit gesture split, and the
v1 deferral on zoom-pan inside the preview.
