# Reader / Composer

**Wireframe:** [`reader-composer.html`](./reader-composer.html) — interactive

The core screen. Entry list + composer + streaming AI reply. Right
rail for world-state Browse. Chapter navigation + in-world time in
the top-bar chrome. Next-turn suggestions between entries and
composer.

Cross-cutting principles that govern this screen are in
[principles.md](../../principles.md). Relevant sections:

- [Top-bar design rule](../../principles.md#top-bar-design-rule)
- [Edit restrictions during in-flight generation](../../principles.md#edit-restrictions-during-in-flight-generation)
  (composer's send/cancel duality, status-pill click-to-cancel,
  disabled controls during a turn)
- [Composer mode — send-time transform](../../principles.md#composer-mode--send-time-transform-narration-aware)
  (no mode picker in creative, with composer modes off, or in a story that
  isn't in English)
- [Entity surfacing — three levels, same data](../../patterns/entity.md#entity-surfacing--three-levels-same-data)
  (Reader provides level 1 — Browse rail — and level 2 — peek drawer)
- [Entity row indicators — four channels](../../patterns/entity.md#entity-row-indicators--four-orthogonal-channels)
- [Browse filter chips + accordion grouping](../../patterns/entity.md#browse-filter-chips)
- [Empty list / table state + no-results state](../../patterns/lists.md#empty-list--table-state)
  (Browse rail inherits both: per-category empty placeholder when
  the active kind has no rows; "No results" line when search /
  filter narrows to zero)
- [Composing virtualization with load-older](../../patterns/lists.md#composing-virtualization-with-load-older)
  (entry list at scale: the reader renders a capped slice of a loaded
  window instead, per [Scroll behavior](#scroll-behavior) below)
- [Actions menu (contextual zone)](../../patterns/actions-menu.md#contextual-zone)
  (Reader contributes `Undo` and `Redo`, each naming its target per
  [Undo and redo](#undo-and-redo), `Jump to bottom` and
  `Browse branches…` to the universal `⚲` directory — the touch-tier
  path to the CTRL-Z pair and, on a single-branch story, the only way
  into the
  [branch navigator](./branch-navigator/branch-navigator.md#single-branch-state))
- [Generation status pill](../../patterns/generation-status-pill.md)
  (top-bar status surface, click-to-cancel popover, sticky memory
  error variant)
- [Navigate-away guard](../../patterns/save-sessions.md#navigate-away-guard--global-intercept)
  (an entry's inline editor is a session of its own, per
  [Inline edit session](#inline-edit-session))

## Layout

```
┌───────────────────────────────────────────────────────────────┐
│ [logo] <title ✎> · Chapter ▾ · 🕒 time · ⎇N   [status][⚲][⛭][←]│ ← top bar (⛭ = Story Settings)
├───────────────────────────────────────────────────────────────┤
│ ▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░  (chapter progress strip)              │
├───────────────────────────────────────┬───────────────────────┤
│                                       │ Browse rail            │
│   entries scroll                      │ (scope chip if active) │
│                                       │ category dropdown      │
│                                       │ search                 │
│                                       │ filter chips           │
│                                       │ list (sorted, grouped) │
│   suggestions panel (after AI reply)  │                        │
│   composer (mode, regen, send/cancel) │                        │
└───────────────────────────────────────┴───────────────────────┘
```

(Clicking a rail row opens the peek drawer. On desktop and tablet it
is a right [Sheet](../../foundations/mobile/layout.md#sheet), ~440px
wide, sliding in over the rail and narrative above a scrim, which
leaves both inert while it is open, the reader's undo / redo and End
keys included; Esc, `×` or a click outside closes it. On phone it is
the rail Sheet's peek level, per
[Mobile expression](#mobile-expression).)

Rail rows carry no collision strip and no collapsed-group `⚠ N`
badge: the World panel is the only surface that resolves a name
collision (per
[`world.md → Collision review and entity merge`](../world/world.md#collision-review-and-entity-merge)),
so a flagged row reads as an ordinary row in the rail.

The Happenings list waits on the branch's entry index, which tells a
happening whose anchor entry still exists from one whose entry was
deleted. Its first read shows `Loading happenings…` in place of the
rows, or the read's error with a Retry. The index is read again after
every turn and whenever the list is shown again. A re-read keeps the
last read's rows visible and usable, with a small muted `Spinner`
(`Updating happenings…` to screen readers) at the end of the list
head, beside the collapse chevron on desktop and tablet, until it
lands. Until then a happening anchored to an entry newer than the
last read can read as dangling. If the re-read of a list just shown
again fails, the list shows the error and Retry, as a first read
does; a list already open keeps its rows until the next turn reads
again.

## Top-bar — chapter navigation

Lean breadcrumb:

`<story-title ✎>  ·  <chapter-chip ▾>  ·  <time chip>  ·  ⎇N`

**Progress strip** — thin 3px full-width bar along the bottom edge of
the top-bar. Fill width = current chapter's tokens / threshold.
Tooltip on hover shows exact numbers. On the reader at tablet and
desktop a click opens the chapter popover. Both go through an
invisible hit area of about 9 px that reaches up into the bar's empty
bottom edge, since 3 px is a poor target. The phone strip is passive:
it has no hit area, and the chapter chip sits right under it.

**Color thresholds** (apply to both the top-strip AND the popover
progress bar):

- **< 80%**: green (safe)
- **80–90%**: yellow (approaching — heads-up for manual-mode users)
- **≥ 90%**: red / warn (at limit — close imminent; with auto-close
  off nothing closes by itself, and from the threshold on the popover
  reads `Ready to close`)

Why coloring matters: auto-chapter-close is a story setting; some
users wrap chapters manually. For them, the color is the primary
signal to close.

**Chapter popover contents:**

- **Chapter list** — closed chapters, then the current one, labeled
  `in progress` in medium weight with no fill, so it doesn't read as a
  selection. Every row clicks to jump to its chapter's first entry,
  the current one included: its first entry sits under its break, or
  at the branch's top for chapter 1. A current chapter with no entry
  yet, right after a close, has nothing to jump to and isn't
  clickable.
- **Progress bar + label** — `chapter progress · 8,420 / 24,000 tok`.
  The progress row adds `Ready to close` after the label, behind a
  `·` in the same line of text (a text-width sibling beside it loses
  its last word on Android, per
  [`android-text-subpixel-wrap.md`](../../../implementation/lessons-learned/android-text-subpixel-wrap.md)),
  while auto-close is off, the count has reached the threshold and the
  region holds a reply to end on
  ([`chapter-close.md → Manual user-triggered close`](../../../memory/chapter-close.md#manual-user-triggered-close)).
- **Close chapter manually** — primary action; opens the
  [chapter-close modal](../chapter-timeline/chapter-timeline.md#chapter-close-modal)
  to confirm the range and trigger the close sub-pipeline, once the
  popover has closed. Disabled with its reason while a run holds the
  gate or the region holds no reply to end on. Same modal is reachable
  from the [Chapter Timeline](../chapter-timeline/chapter-timeline.md)
  screen.
- **Manage chapters →** — link to the
  [Chapter Timeline](../chapter-timeline/chapter-timeline.md) screen
  for deeper chapter management (edit metadata, delete, regenerate
  summary, close with explicit end-entry pick).

Chapter closing is reachable from the popover, the Actions menu's
`Close chapter…` and an AI entry's `Close chapter here`.

## Top-bar — in-world time display

In-world time is rendered by the active calendar's renderer from the
latest entry's `metadata.worldTime` (physical seconds since story
start; calendar-uniform) plus the story's
`definition.worldTimeOrigin` — a `TierTuple` keyed by the active
calendar's tier names that anchors the elapsed seconds to a starting
point on the display tier-stack. See
[`calendar-systems/spec.md`](../../../calendar-systems/spec.md#calendar-definition)
for the primitive.

The renderer walks `worldTime + worldTimeOrigin` through the
calendar's tier stack to a tier-tuple, then renders via the
calendar's `displayFormat` Liquid template. Reader chrome treats
the rendered string as opaque; all calendar-specific shaping is
inside the template.

**Surfaces:**

- **Top-bar time chip** — small clock icon + label, after the chapter
  chip. Hidden only with no active calendar, when the formatter can't
  render the time, or on an empty label. Renders the formatter's output
  as opaque text. `max-width: 260px` with ellipsis on overflow, and in
  the top bar's row it shortens along with the title; a
  truncated label opens in full in the
  [tap-to-tooltip popover](../../foundations/mobile/touch.md#tap-to-tooltip-on-inert-chrome-text),
  on a 44 px touch target. Becomes interactive (click → popover) when
  the active calendar has surfaceable affordances; see
  [Time-chip popover](#time-chip-popover) below.
- **Chapter break (inline)** — each closed chapter's break sits below
  its last entry and heads what follows, so it names the next chapter
  and shows the time at close (formatter applied to the closed
  chapter's `end_entry_id` worldTime).
- **Chapter popover rows** — each row shows a time range. Range
  endpoints are computed as `min(worldTime)` and `max(worldTime)`
  across the chapter's entries that carry one, the opening's `0`
  included, then formatted via the same formatter. The
  min/max computation keeps the range coherent even when manual
  `worldTime` edits put entries out of narrative order.

**The formatter is the only place "calendar" logic lives.** UI doesn't
parse, segment, or interpret the time string — it consumes whatever
the formatter returns. Future calendar systems plug in by replacing
the formatter; UI code is untouched.

Storage / classifier contract: see
[`data-model.md → In-world time tracking`](../../../data-model.md).

### Time-chip popover

The time chip becomes interactive when there are calendar-time
affordances to surface. Today: era flip on calendars where
`eras !== null`. The chip stays passive (no `▾` indicator, no
hover affordance, no popover) when nothing is surfacable — e.g.,
calendars with `eras: null` and no other affordances yet.

When interactive, click → small popover anchored to the chip:

```
┌── Day 12 · Reiwa 6 ──────────┐
│  Current era: Reiwa           │
│  [ Flip era…              ]  │
└───────────────────────────────┘
```

- **Header** — the chip's rendered time, repeated for context.
- **Current era** — read-only `Current era: <name>` label;
  confirms what era is active (the era applied to the latest
  entry's `worldTime` per the calendar formatter). Hidden when
  the calendar has `eras: null`.
- **`Flip era…` action** — opens the
  [Flip era modal](#era-flip) anchored at the latest entry.
  Hidden when `eras: null`.

Symmetric with the chapter chip ▾ pattern: both chips become
interactive surfaces for their respective calendar-domain
concerns. The popover is the anchor point for future calendar-time
affordances (era flips today; other calendar-domain actions as
they land). Manual `worldTime` correction explicitly does NOT live
here — it's per-entry, on the
[world-time footer click](#per-entry-world-time-footer), so the
user is editing the entry whose time is wrong rather than
abstractly correcting "the latest entry" via top-bar chrome.

## Per-entry actions

Actions on an individual entry (edit, regenerate, branch, close the
chapter here, delete)
follow the
[icon-actions pattern](../../patterns/icon-actions.md) — icon
buttons, always-visible-but-muted, brighten on row hover/focus,
same affordance on desktop and mobile. The full per-kind action
matrix and rendering contract live in the
[EntryCard pattern](../../patterns/entry-card.md#action-cluster).

Icon set (placeholder glyphs per the
[shared glyph vocabulary](../../patterns/icon-actions.md#glyph-vocabulary);
finalize with visual identity):

| Action     | Glyph | Meaning                                                                                                                                                                                                         |
| ---------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| edit       | ✎     | Edit entry content                                                                                                                                                                                              |
| regen      | ↻     | Regenerate this AI reply                                                                                                                                                                                        |
| branch     | ⎇     | Branch from this entry — opens the [creation modal](./branch-navigator/branch-navigator.md#branch-creation--modal)                                                                                              |
| flip era   | 📅    | Flip era from this entry — opens the [flip-era modal](#era-flip). Conditional: renders only when active calendar has eras.                                                                                      |
| probe      | 🔍    | Open the [memory probe](../memory-probe/memory-probe.md) on this turn's capture, in the Diagnostics Hub. Conditional: renders only when probe mode is active at app + story level.                              |
| close here | ⁂     | `Close chapter here` — opens the [chapter-close modal](../chapter-timeline/chapter-timeline.md#chapter-close-modal) with this reply picked as the end. Conditional: renders only on a reply in the open region. |
| delete     | ×     | Delete this entry — opens the [rollback confirmation](./rollback-confirm/rollback-confirm.md) (cascade preview + counts modal)                                                                                  |

Per-entry action sets:

- **User entry:** edit, `[flip era]`, `[probe]`, delete
- **AI entry:** edit, regen, branch, `[flip era]`, `[probe]`,
  `[close here]`, delete
- **System entry:** content-level buttons (fix action / Retry /
  Dismiss)
- **Streaming entry:** no per-entry actions; cancel happens via the
  composer's Send→Cancel transform

Bracketed `[flip era]`, `[probe]` and `[close here]` indicate
conditional visibility:

- `[flip era]` renders only when the active calendar has
  `eras !== null`. See [Era flip](#era-flip) below.
- `[probe]` renders only when probe mode is active at both the
  effective app-level diagnostics gate
  (`app_settings.diagnostics.enabled` or `__DEV__`) and
  `stories.settings.probe_mode_active`. Off by default — the
  affordance is hidden, not greyed-out, to keep the daily-use
  reader uncluttered for users who don't tune. On either half of a turn
  it opens the Diagnostics Hub on the capture behind the standing reply.
  Under the same two switches the composer shows a small `Deep` checkbox
  beside Send, which asks for a deep capture of the next turn. It is
  disabled whenever Send is held, and the Android app doesn't offer it
  yet. Both are specified in
  [`memory-probe.md → Entry points → From reader-composer`](../memory-probe/memory-probe.md#from-reader-composer).
- `[close here]` renders only on a reply no chapter has closed, the
  rows a chapter can end on. The host decides, so the rule keeps one
  copy, and it is disabled while a run holds the gate, as branch is.

Branch stays live under a pending embedder swap: the
[creation modal](./branch-navigator/branch-navigator.md#branch-creation--modal)
opens saying why, with `Create` disabled until the swap ends.

### Regenerate confirmation

Regenerating an AI reply rolls its turn back — the same delta
reversal as rollback, per
[Entry mutability & rollback](../../../data-model.md#entry-mutability--rollback)
— then re-runs generation from the same input.

**No confirm in the common case.** When the turn reversed is the
reply alone (no chapter close ends on it), regenerate fires
immediately; discarding that take is the point of the action, and
prompting every time would nag.

**While the chained pass or close still runs**, regenerate
interrupts it instead, with no confirm: nothing of it has committed to
re-run. The pass or close moves to the next turn, and a toast says so
([During a memory update](#during-a-memory-update)). A close's
[re-run](../chapter-timeline/chapter-timeline.md#re-run-a-close) is the
exception: the close it replaces has committed, so a regenerate reaching
that chapter is held until the re-run ends; Cancel stops it first.

A pass or close can still commit as the interrupt lands; the counts
left out its rows, and the set the regenerate resolves now holds them.
The regenerate then refuses `counts-changed` and
the reader opens the regenerate confirm on the fresh counts, with no
toast, since the ↻ tap has no open confirm for the toast to refer to.
When a confirm's counts show nothing after the reply and no close in
range, as they do when a pass commits that way or a recount gets there,
its body drops `and everything after it`; a close committing that way
opens the close copy below instead:
`This discards entry <N>, then generates a new reply from your last action. The following are removed:`.

**Confirm when the turn closed a chapter.** If a committed chapter
close ends on this turn, as a manual close may, the regenerate reverses
it: the chapter returns to in-progress and its lore-management writes
(the chapter-close sub-jobs) go. Nothing runs them again at once, so the
confirm promises no re-run. It names the chapter,
`Chapter <n> will return to in-progress.`, then says
`Its close runs again only when one is next due, or when you start it.`
The gate is cost, not data loss — regenerate owns the loss of the prior
take intrinsically; what warrants consent is throwing away the expensive
sub-jobs' work, a boundary rare enough that the confirm never turns
routine. Its body is
`This discards entry <N> and reverses the chapter close that ends on it, then generates a new reply from your last action. The following are removed:`,
and it shows this named-chapter line in place of the rollback
confirmation's chapter lines. `<n>` is the chapter the reply falls
inside, else the one chapter removed.

The same confirm fires when a close's work is all that's left on this
turn, after its divider was
[removed](../chapter-timeline/chapter-timeline.md#delete-a-chapter): the
regenerate reverses that work, and no close re-runs it, so the copy says
it goes.

**An older reply** reverses every later turn with it, so it always
confirms, on the cascade copy
(`This discards entry <N> and everything after it…`). A close in that
cascade adds no close copy: the confirm shows the
[rollback confirmation's chapter lines](./rollback-confirm/rollback-confirm.md#cross-chapter-case),
the chapter the reply falls inside re-opened and any chapter whose
entries all go removed.

**Its counts stay true while it is open**, as the rollback modal's do
([`rollback-confirm.md → Counts`](./rollback-confirm/rollback-confirm.md#counts)):
it recounts each time a run settles under it, and `regenerateTurn`
refuses `counts-changed`, with the fresh counts, when the set it
resolves at confirm differs from the counts the user saw. The reader
then shows the toast
`The counts changed while this was open. Check them before confirming.`
and re-opens the confirm on the fresh counts.

### During a memory update

Every few turns a pass chains after the turn, and a chapter close
after the turn that crosses the threshold. Both hold the gate while
the user reads the reply, and the head reversals, regenerate among
them, interrupt them
([`principles.md → Edit restrictions during in-flight generation`](../../principles.md#edit-restrictions-during-in-flight-generation)),
except a pass or a close a failure entry's `Retry` started and a Send's owed
work (below), and a close's re-run holds those that would reach its
chapter.
In the reader the banner shows `Updating memory… [Cancel]` or the
close's progress, and the composer stays live while Send waits. An
interrupt, or the pill's or the banner's Cancel, shows an info
[toast](../../patterns/toast.md):

- `Memory update moved to your next turn.`
- `Chapter close moved to your next turn.`

A Cancel that lands after the run's last phase moves nothing, since
the run commits
([`generation-pipeline.md → User cancel = abort`](../../../generation-pipeline.md#user-cancel--abort-no-error-path)),
and shows no toast. A close it leaves owed still runs at the next Send.

A pass that fails outside a Send shows a warning toast,
`Memory update failed.` A close that fails outside a Send shows
`Chapter close failed.` Neither toast promises a retry before the next
turn, since manual runs and post-failure reversals may leave nothing
owed
([`memory/classifier.md → Status block`](../../../memory/classifier.md#status-block)).

A close that commits turns the banner into its done state,
`Chapter closed: <title> [Review] [×]`, or the warning
`Chapter closed, but 2 tasks stopped early [Review] [×]`. `Review`
opens the
[review window](../chapter-timeline/chapter-timeline.md#review-window)
and × dismisses the banner. What ends it, and how a later run takes the
bar, is in
[`principles.md → Affordance loci`](../../principles.md#affordance-loci).
It isn't a toast: a toast's `Review` would race its own dismissal, and
on phone it would open the review over a Sheet.

A close's
[re-run](../chapter-timeline/chapter-timeline.md#re-run-a-close) shows
a close's progress and moves nothing to the next turn, since the close
it replaces stands. An interrupt or Cancel toasts
`Re-run cancelled. Chapter 5's close is as it was.`, and a failure the
warning `Re-run failed. Chapter 5's close is as it was.` with its
[reason](../chapter-timeline/chapter-timeline.md#regenerate-summary)
when it has words. Either one whose undo of the re-run fails without
committing toasts the error
`The re-run couldn't be undone. Restart the app to restore chapter 5's close; until then, this branch can't be changed.`
instead, and the branch is held until then
([`chapter-close.md → Re-running a close`](../../../memory/chapter-close.md#re-running-a-close)). A commit leaves the banner's done state as a close's does,
`Chapter 5's close re-ran [Review] [×]`, a warning when tasks stopped
early. CTRL-Z is refused while it runs, and
Cancel stops it.

At the next Send the deferred or failed work runs first, the banner
reading `Updating memory before your turn…`, or for a close its own
progress led by `Before your turn:` (`Before your turn: 3 of 7 —
Identity…`), and the turn follows;
Cancel then cancels the whole Send, and the text goes back into an empty
composer (else a toast says the draft was kept)
([`memory/classifier.md → Pipeline framing`](../../../memory/classifier.md#pipeline-framing)).
If that work fails there, the Send fails too: the turn doesn't start,
the text goes back to an empty composer (else onto the entry), and the
failure shows as a
[system entry](#transient-pipeline-failures--system-entries-in-chat)
([`memory/classifier.md → Failure policy`](../../../memory/classifier.md#failure-policy)).
Its `Retry` runs that work without the turn, a pass alone and a close
behind any catch-up pass it needs (a close entry the close modal's
confirm wrote restarts its pick instead), and it holds the reader's actions,
head reversals included, until it ends; the pill's Cancel ends it.

### Save and regenerate on a content edit

Editing the head turn's user entry offers a third button in the inline
editor — `Cancel / Save & regenerate / Save` — that commits the edit and
then regenerates the reply it produced, through this same confirmation
path. Offered on that one entry only; the full rule and its rationale live
in
[EntryCard → Save and regenerate](../../patterns/entry-card.md#save-and-regenerate).

### Inline edit session

An entry's inline editor
([EntryCard → Edit mode](../../patterns/entry-card.md#edit-mode)) is a
[save session](../../patterns/save-sessions.md) of its own: one per open
editor, dirty while the draft differs from the entry's stored text. The
editor's own Save and Cancel stand in for a save bar, and Esc cancels. A
clean editor guards nothing.

**Every leave is guarded while the draft is dirty.** The
[navigate-away guard](../../patterns/save-sessions.md#navigate-away-guard--global-intercept)
intercepts:

- Return and Android back;
- every link out of the reader: the Actions menu's Go-to, ⛭ Story
  Settings, the chapter popover's `Manage chapters →`, the peek
  drawer's and Browse chip's links, the status pill's Memory, and a
  system entry's or cut-off notice's fix (an entry's probe action waits
  instead, with the rest of its cluster: Edit-mode focus, below);
- a press on a review-window row, after the window closes;
- `Close chapter…`, from the chapter popover or the Actions menu, since
  the close reads the chapter's stored prose: Save lets it read the new
  text;
- a branch switch;
- the desktop window's close or reload.

A push leaves the reader mounted under the new screen and is guarded
anyway: a draft held under the stack is one the user can no longer see.

The guard's Save is the editor's plain Save, never `Save & regenerate`,
even on the head turn's user entry. It is available exactly when the
editor's own Save is, held by the same edit gate with the same reason.
A head-turn edit stays savable through a pass or a close, and the edit
interrupts it
([principles.md → Pipelines covered](../../principles.md#pipelines-covered)).
A refused Save keeps the draft: the dialog stays up with the reason, and
the leave stays held. When a run is in flight as well, the guard asks
before the story-leave abort-confirm, as on World and Plot.

**Edit-mode focus.** While an editor is open, dirty or not, these
actions wait:

- every other entry's action cluster (✎ ↻ ⎇ 📅 🔍 ×);
- a system entry's `Retry`, which re-runs from the stored text as ↻
  would;
- story undo and redo. The Actions menu's entries disable, and the
  keyboard shortcut is refused silently, as its other refusals are.

Each disabled control's reason reads "Finish or cancel the edit first."
When the
run gate holds the control too, the gate's reason shows instead, since
cancelling the edit wouldn't free it.

Undo waits rather than taking the guard's Save-then-proceed, because the
Save would become the latest action and the undo would reverse it.
Inside the textarea, Ctrl/Cmd-Z is the textarea's own undo.

**What stays live.** None of these drops the draft:

- Send, which moves the head turn on, so the editor's notice changes
  with it
  ([EntryCard → Divergence notices](../../patterns/entry-card.md#divergence-notices));
- the suggestion chips;
- jumps and Jump to bottom, which can move the
  [slice](#loaded-set-model) off the editor's row: the editor stays
  open with its draft, the other rows' actions still wait, and the row
  shows its editor again, unfocused, when it comes back into the slice;
- the peek drawer;
- the world-time and scene editors;
- `Flip era…` and `Set lead character…`;
- a system entry's `Dismiss` and copy.

On a phone Send and the chips are out of sight, not held, while the soft
keyboard is up for the editor: the
[composer gives its room](#mobile-expression) to the text. Closing the
keyboard brings them back with the edit still open.

**A row leaving the loaded set** (the window; leaving only the slice
keeps the draft) by any other path closes its editor and drops the
draft. A redo that restores the row shows the row, not the old
editor. On Android, a crash of the reader's document loses an open
draft.

## Undo and redo

Story undo lives in the reader: CTRL-Z and CTRL-Shift-Z, and the
[Actions menu](../../patterns/actions-menu.md#contextual-zone)'s entries
for touch. It reverses the branch's newest action, wherever that action
was taken, though never a pass
([`data-model.md → Entry mutability & rollback`](../../../data-model.md#entry-mutability--rollback)).
So each press says what it reverses.

**Seen and unseen targets.** A target is _seen_ when the reader shows
its result in place: a turn, or a group tagged with `$undoKind` by one
of four writers. Those writers are the entry text, scene and world-time
edits and a suggestion refresh. Every other target is _unseen_: a
chapter close, its re-run or the work it kept, a chapter summary
regeneration, a World or Plot save or merge, a Timeline chapter edit, an
era flip. An era flip confirms even
when it was made in the reader, since it changes every date on display.
A writer that doesn't tag its group is unseen by default.

**The labels.** The menu's Undo reads `Undo <target>` once its target
resolves as the menu opens, and `Undo last action` until then. An unseen
target's label ends in `…`, since it opens a confirm. Redo reads
`Redo <target>`, described from the snapshot atop the reader branch's
redo stack ([one per branch](../../../data-model.md#entry-mutability--rollback)). With nothing
to undo, activation keeps its "Nothing to undo" toast.

**Activation**, from the keyboard or the menu:

- A seen target undoes at once.
- An unseen target opens a confirm, an
  [AlertDialog](../../patterns/alert-dialog.md) titled
  `Undo <target>?`. Its body says what the undo reverses:
  - for a close, a re-run or a close's kept work, its impact in the
    lines the
    [chapter delete confirm](../chapter-timeline/chapter-timeline.md#delete-a-chapter)
    uses: the lore rows it removes, your edits included, and the other
    changes it reverses. A re-run whose earlier close can't be restored,
    by the check its undo itself runs, adds a line saying the undo takes
    chapter N's close too, since that earlier close can't be restored;
  - otherwise, up to five of the group's rows as History names them
    (the row, then what changed), and "and N more". A pair the group
    deleted may have been added again since, and the undo then takes the
    newer one out
    ([`generation-pipeline.md → Reverse-replay`](../../../generation-pipeline.md#reverse-replay)).
    Only then, one more line under the rows says "This also removes the
    newer version added since.", or "This also removes the N newer
    versions added since." for several. It counts pairs still standing,
    not one a later delete holds. A pass can add a pair while the confirm
    is up; the undo takes that one without having said so.

  The buttons are Cancel and Undo. Undo is the default, and Esc
  cancels. The confirm is a blocking overlay, so the shortcut stands
  down while it is up.

- The undo reverses exactly the action its label or confirm named. If a
  newer action became the latest in between, nothing is undone. A close
  that a pass started in the background can commit while the confirm
  is up. The confirm then closes, an info
  toast says a newer change landed and nothing was undone, and the next
  press names the new target.

**The notice.** Every undo that lands, the keyboard's included, shows
an info toast, `Undid <target>`, with a Redo action when the undo left
something to redo. A re-run's undo can't be redone
([`chapter-close.md → Re-running a close`](../../../memory/chapter-close.md#re-running-a-close)),
so its notice has none. A newer undo's notice replaces the older one,
so the toast's Redo is always the top of the reader branch's redo stack. An undo that
raises its own warning, such as a re-run undone with no journal to
write back, shows that warning instead; it stays for a re-run whose
close turned unrestorable after its confirm read.

The notice goes with the reader that posted it: a
[branch switch](./branch-navigator/branch-navigator.md#per-row-anatomy)
or Back out of the reader dismisses it, so its Redo never acts on a
reader that is gone. An undo or redo that settles after its reader has
gone shows nothing, its refusal logged only, except a re-run's undo
whose earlier close couldn't be restored: that warning still shows,
since it reports a change the user didn't name.

A redo shows `Redid <target>`, with no action. Redo never confirms,
since it restores what the user just undid and the undo's notice named
it. Refusals are otherwise unchanged: the menu toasts them, and the
keyboard stays silent. The refusal after a confirm is the exception: it
toasts on both paths, since the user just answered the confirm.

**Describing a target.** The description comes from the group's
deltas, or from the redo snapshot's, and the first match wins:

| Group                                                                          | Target                                                                                                                                                | Seen   |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| A turn, regenerate included                                                    | the turn at entry #N, its earliest created entry                                                                                                      | seen   |
| Tagged `$undoKind`                                                             | `entryText` your edit to entry #N; `entryScene` entry #N's scene; `entryTime` entry #N's time; `suggestionRefresh` the suggestion refresh at entry #N | seen   |
| `chapter_close` with a `chapters` create                                       | chapter N's close                                                                                                                                     | unseen |
| `chapter_close` with a `chapters` update and no create                         | chapter N's re-run                                                                                                                                    | unseen |
| `chapter_close` with no `chapters` delta, the work a divider-only removal kept | the kept close work at entry #N, the end entry its deltas anchor on                                                                                   | unseen |
| `lore_agent` with a `chapters` update and no create                            | regenerating chapter N's summary                                                                                                                      | unseen |
| A user group writing `is_lead`, besides a delete                               | making `<name>` the lead, the row it sets; removing `<name>` as lead, the row it clears, when it sets none                                            | unseen |
| Any other user group on one row besides entries                                | adding, deleting or your edit to `<name>`, by the delta's op                                                                                          | unseen |
| Any other user group on several rows                                           | your changes to `<name>` and N more, `<name>` being the first row besides entries it wrote                                                            | unseen |
| Anything else                                                                  | the latest change                                                                                                                                     | unseen |

Names and entry numbers are History's, the row's display name and its
`entry #n`
([World → History tab](../world/world.md#history-tab)), so the two can't
disagree. Each kind's string is a whole sentence per place: the menu
label, the confirm title and the notice. It is never a target spliced
into an "Undo …" frame, since languages move the verb.

While an entry's inline editor is open, undo and redo wait
([Inline edit session](#inline-edit-session)).

## Era flip

Era flips are user-triggered narrative events writing one row to
[`branch_era_flips`](../../../data-model.md#era-flips) — see
[`calendar-systems/spec.md → Eras`](../../../calendar-systems/spec.md#eras-hoisted-out-manually-triggered)
for what the underlying system models. This section covers the UI
surfaces that trigger a flip and the modal that captures the era
name.

**Trigger surfaces** (all conditional on `eras !== null`):

- **[Time-chip popover](#time-chip-popover) — `Flip era…` action.**
  Primary in-narrative path. Defaults the modal's anchor to the
  latest entry's `worldTime`.
- **[Actions menu](../../principles.md#actions--platform-agnostic-action-directory) — `Flip era…`.**
  Universal route. Same default anchor (latest entry).
- **Per-entry `📅 flip era` icon.** Defaults the anchor to the
  chosen entry's `worldTime` — covers the retcon case without
  needing the deferred entry-ref picker.

### Flip-era modal

```
┌──── Flip era ─────────────────────────── × ─┐
│                                              │
│   Flipping at entry 47 (Day 12, Reiwa 6).    │
│                                              │
│   Era name *                                 │
│   ┌────────────────────────────────────┐     │
│   │ Hei                                │     │
│   └────────────────────────────────────┘     │
│   ┌────────────────────────────────────┐     │
│   │ Heisei                             │     │
│   │ + Add new era: "Hei"               │     │
│   └────────────────────────────────────┘     │
│                                              │
│                       [ Cancel ]  [ Flip ]   │
└──────────────────────────────────────────────┘
```

- **Width** ~400px. Centered. Backdrop dim.
- **Context line** — formatted via the active calendar's renderer
  on the chosen entry's `worldTime`. Read-only. Says "start of
  story" when `at_worldtime ≈ 0`.
- **Era name input** — uses the
  [Autocomplete-with-create primitive](../../patterns/forms.md#autocomplete-with-create-primitive)
  configured against `EraDeclaration.presetNames`. Casing
  normalization = canonical (commit form snaps to the preset's
  canonical case on case-insensitive match). Required;
  auto-focused on open.
- **`Flip` button** — disabled until input is non-empty
  (whitespace doesn't count). Enter inside the input also confirms,
  per the primitive's default Enter behavior.
- **`Cancel`** — closes; no row written. Esc and click-outside
  also Cancel.

**Collision guard.** `branch_era_flips` enforces unique
`(branch_id, at_worldtime)`. If the chosen anchor's `worldTime`
matches an existing flip's `at_worldtime` on the current branch,
the modal blocks save with an inline error pointing the user to
the existing flip's name and to the flip-list affordance in
[Story Settings · Calendar](../story-settings/story-settings.md#era-flips-on-this-branch)
where they can delete it.

**Confirmation.** No separate "are you sure" step. The modal's
form IS the confirmation. The time chip re-renders immediately
post-flip — that's the feedback. Reversible via CTRL-Z (one
delta).

**Edit-restrictions gating.** Every trigger surface and the modal's
`Flip` button disable when a pipeline transaction is in flight,
per
[`principles.md → Edit restrictions during in-flight generation`](../../principles.md#edit-restrictions-during-in-flight-generation).
Tooltip copy is principle-owned.

**Visibility.** All three trigger surfaces hide entirely when the
active calendar has `eras: null`. Browsing / cleanup of orphan
flips (when the calendar swap leaves a branch carrying flips that
the new calendar doesn't support) lives in
[Story Settings · Calendar → Era flips](../story-settings/story-settings.md#era-flips-on-this-branch)
— the trigger surfaces stay hidden regardless.

## Reasoning expansion + token metadata on AI entries

Reasoning text is persisted in
[`story_entries.metadata.reasoning?: string`](../../../data-model.md#entry-metadata-shape)
alongside the existing token counts; the brain-toggle expansion
re-shows the text post-stream from this field. The render contract
is owned by the
[EntryCard pattern](../../patterns/entry-card.md#reasoning-expansion);
this section covers the surface-specific shape of the meta line
and brain affordance.

Meta line is intentionally minimal. No model name — users don't care
per-entry. Format:

`📚  [🧠]  [🌐]  <prompt-tok> → <reply-tok> (+<reasoning-tok> reasoning)`

That is the parts' order. Where each one sits at a given width is the card's:
[EntryCard → Head layout](../../patterns/entry-card.md#head-layout).

- **Narrative glyph** (📚 placeholder, finalized in visual identity).
  Replaces a text "AI reply" label so the meta row stays compact at
  narrow widths and doesn't compete with the per-entry action cluster
  for horizontal space. Symbolizes the narrative voice / narrator
  rather than the AI provider. Left out in a reader under 360 px on a
  card with six actions or more, which would otherwise cover the globe
  ([EntryCard → Head layout](../../patterns/entry-card.md#head-layout)).
- **Brain icon** (🧠 placeholder). Clickable — toggles an italic,
  muted, left-bordered reasoning body expansion **above** the content
  (chronological order: think, then speak). Absent when the provider
  doesn't expose reasoning tokens.
- **Globe icon** toggles the
  [world-state panel](../../patterns/entry-card.md#world-state-panel).
- **Token display** in muted text: the narrative call's prompt as the
  provider counted it, then its reply, exact numbers with locale
  grouping. The reasoning part shows the provider's reasoning count
  when it reported one; when it streamed reasoning but sent no count,
  the entry's stored estimate, marked: `(+~1,200 reasoning)`. With
  sections but no provider counts it reads
  `~<estimate> → ~<reply>`, the sections' sum and the reply's stored
  `content_tokens`. It's the narrative call alone, never a sum of the
  turn's calls. Tapping it toggles the
  [token panel](../../patterns/entry-card.md#token-panel).
- **Pulses** while the model is streaming reasoning (same animation
  as the gen-status pill dot). Static + clickable when done.
- **Collapsed by default**, including during the reasoning phase —
  click the pulsing brain to expand and watch reasoning stream.

## Per-entry world-time footer

Each `user`, `ai`, and `opening` entry carries a muted bottom-right
footer showing the entry's in-world time as a pre-formatted string
from the active calendar's renderer (same opaque-render contract
the [top-bar time chip](#top-bar--in-world-time-display) uses).
Hidden on `system` and `streaming` entries — system is generation
meta, streaming has no committed `worldTime` yet.

The footer reads `metadata.worldTime` through the active calendar's
formatter on the host side; the
[EntryCard pattern](../../patterns/entry-card.md#world-time-footer)
takes the formatted label opaque. Calendar formatter failure or a
calendar that omits per-entry display drops the footer cleanly via
an undefined label. The drop is silent on screen but not in the
log: a formatter failure takes the label, the monotonicity
indicator, and the edit affordance with it all at once, which is
indistinguishable from a story that tracks no world time, so the
host emits one `calendar.format_miss` warning per walk naming the
reason and how many entries it covered.

**Click-to-edit on AI, opening, and user entries.** The footer is the
manual-correction surface for `metadata.worldTime`. Click opens an
edit overlay carrying a `TierTupleInput` for the active calendar —
a centred Dialog on desktop, a bottom Sheet on phone, neither
anchored to the scrolling footer; Save writes one `op=update` delta
against
`entries.metadata.worldTime`. Host contract (props, render rules,
indicator behavior, cross-tier overlay shape):
[`entry-card.md → World-time footer`](../../patterns/entry-card.md#world-time-footer).
Downstream consumers (classifier, monotonicity check) tolerate
manual edits; no cascade is triggered.

The host (`reader-composer`) is responsible for computing the
monotonicity-break flag per entry (walk-back over the entries
collection, compare against the most recent preceding entry with a
`worldTime`) and passing `worldTimeMonotonicityBreak` to
EntryCard. The walk is O(N) per list render, cached against the
entries collection identity.

## Streaming entry — same structure, live state

The streaming AI entry uses the same structure as a completed AI
entry.

- **Before the first chunk:** the token display reads `—…`, nothing
  counted yet.
- **Reasoning phase:** brain icon pulses, token display
  `— (+N reasoning)…` (dash for reply-not-started, N = reasoning
  tokens so far). Reasoning body stays **collapsed by default**;
  pulsing brain is the signal. Content placeholder "reply hasn't
  started yet".
- **Reply phase:** brain icon static (reasoning complete), token
  display `M (+N reasoning)…` (M = reply streamed, N = final
  reasoning), content streams token-by-token.
- **Complete:** entry commits; the trailing `…` gives way to the
  committed line, the prompt's count first, and the brain turns
  clickable for reasoning expansion.

Non-reasoning providers: no brain, token display collapses to just
reply tokens, `M…`.

The host counts each chunk with o200k as it lands and adds it to its
channel's total, so a live count costs one small encode per chunk,
never a recount of the reply.

## Error surface — system entries vs. persistent state pill

Two distinct surfaces handle two different kinds of failure:

### Transient pipeline failures — system entries in chat

Mid-turn pipeline errors (LLM call, embed call, classifier emit
that failed retries) render as **system-kind entries in the main
chat** — orange/warn-tinted bubbles with the failure description
and action buttons. Rationale: these errors need to be visible,
actionable, and part of the narrative log as context, not a silent
chrome blip.

| Failure                                                                                                                                                                                                                | Action buttons                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| **LLM call failed**                                                                                                                                                                                                    | `Retry` · `Dismiss`                        |
| **Prompt too large for the model's window** ([`architecture.md → Model context window`](../../../architecture.md#model-context-window))                                                                                | `Set window` · `Retry` · `Dismiss`         |
| **Reply cut off before any text** ([`generation-pipeline.md → Cut-off replies`](../../../generation-pipeline.md#cut-off-replies))                                                                                      | `Fix profile` · `Retry` · `Dismiss`        |
| **Memory update failed** before the turn, failing the Send ([`memory/classifier.md → Failure policy`](../../../memory/classifier.md#failure-policy))                                                                   | `Retry` · `Dismiss`                        |
| **Memory update failed**, branch held (an earlier update couldn't be undone, so Send is refused)                                                                                                                       | `Dismiss`                                  |
| **Memory updated** on `Retry`, its text kept on the entry ([Custody of the turn's text](#custody-of-the-turns-text))                                                                                                   | `Dismiss`                                  |
| **Embed call failed** mid-turn (blocking per [`memory/retrieval.md → Compute lifecycle`](../../../memory/retrieval.md#compute-lifecycle); the composer is not gated — a resubmit re-runs the same blocking sync stage) | `Switch embedder` · `Retry` · `Dismiss`    |
| **Narrative profile's provider missing** (pre-flight or resolver-time)                                                                                                                                                 | `Fix profile` · `Retry` · `Dismiss`        |
| **Profile has no model set** (pre-flight or resolver-time; the narrative profile before a model is picked, or an assigned agent profile without one)                                                                   | `Fix profile` · `Retry` · `Dismiss`        |
| **Chapter close failed** before the turn, failing the Send ([`memory/chapter-close.md → Failure modes`](../../../memory/chapter-close.md#failure-modes-and-atomic-rollback))                                           | `Retry` · `Dismiss`                        |
| **Chapter closed** on a `Retry` whose close committed, its text kept on the entry ([Custody of the turn's text](#custody-of-the-turns-text))                                                                           | `Dismiss`                                  |
| **Nothing left to close** on a `Retry` that found none owed, or whose pick can no longer end a chapter, its text kept on the entry ([Custody of the turn's text](#custody-of-the-turns-text))                          | `Dismiss`                                  |
| **Chapter close's model can't call tools** (pre-flight; [`memory/chapter-close.md → Tool calling`](../../../memory/chapter-close.md#tool-calling))                                                                     | `Fix profile` · `Retry` · `Dismiss`        |
| **Assigned agent profile's provider missing** (pre-flight or resolver-time)                                                                                                                                            | `Fix profile` · `Retry` · `Dismiss`        |
| **Agent has no profile assigned** (`assignments[agentId]` unset)                                                                                                                                                       | `Assign profile` · `Retry` · `Dismiss`     |
| **Story override's provider missing** (pre-flight or resolver-time)                                                                                                                                                    | `Fix story override` · `Retry` · `Dismiss` |

An entry keeping the turn's text shows it above its buttons, and an
entry with a failure detail carries a collapsed `Details` disclosure
under them, the embed row's included
([`entry-card.md → System entry`](../../patterns/entry-card.md#system-entry)).
Neither is an action, so the table lists neither.

The window entry's text gives the prompt's estimated size and the
model's window with its source, or, when the provider rejected the
prompt, says the provider's message suggests an overflow and quotes
it. Either way it adds the remedies: shorten the prompt (Story
Settings memory budgets and history buffer), raise the window if the
model allows more, or switch to a model with a larger one. Its
`Details` list the refused prompt by section, so the user can see which
part to shorten
([`entry-card.md → System entry`](../../patterns/entry-card.md#system-entry)). `Retry`
stays, since it resends the held text once something has changed;
`Set window` opens the model's row in
[App Settings](../app-settings/app-settings.md#context-window) via the
persisted `systemFailure.modelRef`
([`data-model.md → Entry metadata shape`](../../../data-model.md#entry-metadata-shape)),
falling back to the failing slot's current model on pre-M7.1 entries. A
**Memory update failed** or **Chapter close failed** entry whose cause
is the window gives the same numbers and gains `Set window` through the
same persisted `modelRef`; its remedies are a larger window or a
classifier / lore-mgmt model with one, since the memory budgets don't
reach a pass's or close's prompt.

The cut-off entry names the limit the reply hit: the narrative
profile's max output, with how much of it reasoning used when the
provider reported it ("cut off at the 4,096-token max output before any
story text; reasoning used 4,096 of them"), the model's window, or the
server's own default. When the server stopped short of a max output
the profile set, the entry names that limit rather than suggesting one
("stopped the reply at its own limit before any story text, short of
the narrative profile's 4,096-token max output"). `Fix profile` opens
the narrative profile, or `Set window` replaces it when the window was
the limit. A reply cut off
after some prose commits instead, with a
[cut-off notice](../../patterns/entry-card.md#cut-off-notice) on its
card. A reply with no text at all, the model stopping normally, is an
**LLM call failed** entry reading "The model returned no text." A
**Memory update failed** entry whose pass reply was cut off gives the
limit it hit, or the classifier profile's max output it fell short of,
and gains `Fix profile`, which opens the profile the
`classifier` agent is assigned, or `Set window` when the window was the
limit. A fix action precedes `Retry` on every row, as on the embed
row.

When a provider's rejection names a capability the request carried
([`generation-pipeline.md → Fatal error categories`](../../../generation-pipeline.md#fatal-error-categories)),
the hedged hint naming the profile's setting and the model's badge
takes the place of **LLM call failed**'s line, or follows **Memory
update failed**'s lead sentence, and the entry gains `Fix profile`.

A call that ran on the story's override names the override's setting
instead ("the 4,096-token max output of this story's narrative
override"), and every `Fix profile` on this surface, in the table or
the prose above, reads `Fix story override` when the story overrides
the slot, per
[`generation-pipeline.md → Cut-off replies`](../../../generation-pipeline.md#cut-off-replies).

The embed-failure system entry follows the same visual shape as the
LLM-failure entry — the contract is "transient pipeline failure
that blocks turn completion until resolved." `Switch embedder`
routes to Story Settings · Memory · Switch and fires the
[Model swap UX](../../../memory/retrieval.md#model-swap-ux) dialog.

This row carried a `Roll back this turn` action through the
[rollback-confirm modal](./rollback-confirm/rollback-confirm.md)
until it was reconciled against
[`memory/model-management.md → Embed failure is blocking`](../../../memory/model-management.md#embed-failure-is-blocking):
there is nothing left to roll back. Any phase failure
[reverse-replays](../../../generation-pipeline.md#reverse-replay) the
whole run, and the turn's `user_action` entry shares the run's
action id, so the rollback has already happened when the bubble is
written. A _failed_ sync stage wrote nothing at all, and vec0 rows a
_succeeded_ sync wrote sit outside the delta log by design — they
repaired rows dirtied by earlier turns, so reversing them would
discard correct work.

The five **broken-reference** variants come from the pipeline's
[config pre-flight validation](../../../generation-pipeline.md#config-pre-flight-validation)
(caught before phase 0 fires — no deltas written at all), or, in the
race case, from a resolver-time failure mid-turn. The user can't
distinguish which layer caught it — same vocabulary either way. The
[deletion-semantics design](../../../data-model.md#app-settings-storage)
is what makes these resolver inputs go missing in the first place.
Action buttons route to the relevant settings surface: the slot's
profile or assignment, and —
for a per-story override — that story's Models tab. An override whose provider is gone fails pre-flight as
`override-provider-missing` rather than the chain's `provider-missing`,
because App Settings has nothing to repair in that state;
[`story-settings.md → Models tab`](../story-settings/story-settings.md#models-tab--overrides-only)
is where the broken row and its `×` live. Broken-model-catalog cases
aren't system entries: a model the provider's fetched list no longer holds is marked on its
own picker, a profile's card or an override's row
([`provider-model-picker.md → Trigger`](../../patterns/provider-model-picker.md#trigger)),
and profiles so marked count toward the story list's profile-errors
banner. Each
broken-reference row keeps `Retry` after its fix, on a turn's, a
pass's or a close's entry alike: pressed after the fix it runs at once,
and pressed before it only fails again. A close's entry written when
the close modal's confirm fails pre-flight keeps the end entry the user
confirmed, so its `Retry` restarts that pick, pre-flighting again: a
second failure rewrites the entry with the same pick, and a close that
runs settles the entry as any close's `Retry` does. A pick whose reply
was closed into a chapter or deleted since can't end one, so that
`Retry` settles the entry as **Nothing left to close**.

#### Custody of the turn's text

A failure entry carries the submission that produced it
(`metadata.systemFailure.submission`), and since the turn's
`user_action` was reverse-replayed with the run, that copy is the only
one left. It is a convenience for `Retry`, not a vault.

**The entry shows the text it keeps**, as a quote above its buttons
with a copy button
([`entry-card.md → System entry`](../../patterns/entry-card.md#system-entry)):
the stored text as the composer would get it back, wrapping included.
Its custody line reads "Dismiss puts it back in the composer if it's
empty. Sending a new turn discards it." That holds on every entry
carrying text: a Send drops the entry before it runs, and one refused
on a held branch writes its own text. A Send cancelled during its owed
pass or close puts the entry back, which only leaves the line
cautious; a Cancel that lands once any owed work has committed leaves
it dropped instead, since the Send's own text supersedes the entry's.
A Send the turn refuses for a missing lead
([`principles.md → Composer mode`](../../principles.md#composer-mode--send-time-transform-narration-aware))
wrote nothing either, so it puts the entry back, and its text into
an empty composer (else a toast says the draft was kept). An error
toast then gives the lead-missing reason, since the composer's reason
line reads the reader's store, which can disagree with the database
the turn read.
The quote shows whether text is kept, so a held entry's copy
no longer mentions it and reads the same either way. The notice a
committed pass `Retry` leaves still says why it stands: "Memory
updated. The composer couldn't take your text back, so it's kept
here." A close's reads "Chapter closed. The composer couldn't take your
text back, so it's kept here." when its own close committed, and "Nothing
left to close. The composer couldn't take your text back, so it's kept
here." when the `Retry` found none owed or its pick could no longer end
a chapter.

**A Send supersedes the entry's text.** The user wrote the Send's
text while the entry and its `Retry` stood, so the entry's text is
stale: the Send's pre-dispatch tail clear drops it with no hand-back
and no toast. **Any other dispatch that destroys the entry without
putting it back hands the submission to the composer draft once its
own text has settled**: `Dismiss`, and every regenerate outcome but
the rejection (a completed take, a failed or blocked one, a cancel, a
throw). A regenerate whose own text is the same, on its new failure
entry or back in the draft, hands nothing back. The delete takes the
card with it, so no card outlives its row: `Dismiss` reads nothing
back, and it and a regenerate hand the text back once the row is
deleted, a regenerate even when the reload after it fails. `Dismiss`
is a dispatch, so no `Retry` or Send runs under the delete. A delete
that fails hands nothing back and toasts that the dismiss failed: the
entry and its `Retry` still stand, and a copy in the draft would run
the turn twice. A draft already holding the text owes nothing back.
The same rule keeps a regenerate's own text off the draft once its new
failure entry is written, even when the reload after it fails. An
empty draft receives the text verbatim under composer mode
`Free`, since the stored content is already wrapped and must not be
wrapped twice; a non-empty draft wins and the user is told the text
was dropped rather than losing it silently. A reader closed under the
dispatch has no composer to take the text, and nothing claims it was
restored. A branch left under `Dismiss` or a regenerate drops the text
too: a switch mounts a fresh reader whose composer starts empty, and
the text belongs to the branch left. No toast tells the user, and a
warning in the log records the drop.

A pass or close entry's `Retry` whose work commits, or a close's that
finds no close owed or whose pick can no longer end a chapter, clears the entry through `Dismiss` only when the composer can take its text back, and asks
again once the clear has landed, since the composer stays editable
through it. Over an occupied draft, under another screen, or once the
user has left the branch, the entry stays as a notice holding the text, with no `Retry`
and copy that says so, and its `Dismiss` hands the text back. A Send
supersedes the notice's text as it does a failure entry's, and the
custody line under its quote says so, since emptying the composer by
sending is the step the notice would otherwise invite. A close entry's
`Retry` whose catch-up pass fails rewrites the entry as **Memory update
failed**, with that pass's cause. It becomes the held entry instead
(**Memory update failed**, branch held), with no cause and no `Retry`,
when the `Retry` is refused because the branch is held or the failed
pass leaves the branch held. A `Retry` refused for any other reason,
a pick entry's stale pick aside, leaves the entry as it is, and an info
toast names the remedy rather than the refusal: wait for the run in
progress, or for the embedder switch to finish.

A **Memory update failed** entry carries the submission only where
the composer can't hold the text. A Send refused on a held branch
always leaves its text on the entry, since the entry advises a restart
and the draft would not survive one. A `Retry` that finds the branch
held keeps whatever text its entry held; an entry without text takes
the composer's draft instead, for the same reason. The entry is
written first, then the composer empties, unless the draft changed
during the write: it stays, since duplicated text beats lost text.
With an empty composer, or once the user has left the branch, the held
entry keeps no text and shows no quote. On a failed pass the entry carries the text
only when the composer couldn't take it back (the draft was occupied,
the user left the branch, or another screen covers the reader);
otherwise the text goes straight back to the composer. A covered reader
counts because it can go without coming back: another story opened from
the screen above it takes the reader away, its composer's text with it.

Restoring the _entry_ is deliberately not the mechanism. A failure
entry re-appends at the branch tail, so on a path where a partial
sweep already moved the tail it would park a stale notice over a
branch it no longer describes — which is why the regenerate rejection
arm may put the entry back and the throw arm may not. A draft has no
position, so it is safe on both. A Send cancelled during its owed
pass or close has written no turn either, so it puts the entry back
too, and hands its own text to the draft. Once any owed work has
committed, the text goes back alone and the entry stays dropped.

A Send refused at admission reverses its own action. When that
reversal fails, the action stays in the story, so its text goes back
to neither an entry nor the draft: a `Retry` or a resend would put the
action in twice. A toast says the turn was blocked and the action
stayed, to be undone before sending again, and the branch reloads.

This leaves a failed turn's text under the same custody as any unsent
draft, including the same limit: composer input is pre-submit state
and does not survive a restart or a branch switch, the wart the
[restore-draft mechanism](../../../parked.md#restore-draft-mechanism-for-tap-after-typing-on-suggestion-chips)
entry tracks. Closing that gap means persisting drafts generally, not
giving failure entries a second storage role.

### Persistent state — top-bar status pill error variant

The top-bar status pill (per
[principles → Top-bar design rule](../../principles.md#top-bar-design-rule))
extends with an **error variant** for sticky state that can't be
dismissed by the next turn:

- **Embedding staleness** in this story (per
  [`memory/model-management.md → Staleness UI`](../../../memory/model-management.md#staleness-ui)).
  Pill copy: `Memory incomplete — N rows pending`, or
  `Memory incomplete` under 800 px of window width
  ([tier-aware render](../../patterns/generation-status-pill.md#tier-aware-render)).
  Tap → routes to Story Settings ·
  Memory's resolution panel. The copy names the state
  rather than a cause: the trigger is a non-zero stale-row count, which
  an available embedder also produces (a cancelled swap re-flags every
  row).

Pill state precedence: blocking phase > error state > background
phase > hidden, per
[`generation-status-pill.md → Priority resolution`](../../patterns/generation-status-pill.md#priority-resolution).
A pass blocks like a turn, so a sticky error hides while it runs and
shows again when it ends.
Sticky errors stay visible between turns; once resolved, the pill
collapses back to hidden until the next event.

The error-pill is **not a new vocabulary** — it reuses the existing
gen-pill chrome in the `warning` tone instead of the active
animation. Single slot, multiple states, priority-ordered.

## Next-turn suggestions

After an AI reply completes, a **suggestions panel** appears between
the entries and the composer, offering tappable chip seeds for the
user's next turn. Schema lives in
[`data-model.md → story_entries.metadata`](../../../data-model.md);
the categories editor lives in
[`story-settings.md → Suggestion categories`](../story-settings/story-settings.md#suggestion-categories);
this section covers the reader surface end-to-end.

**Categories are user-customizable per story.** The palette is
authored in
[Story Settings → Suggestion categories](../story-settings/story-settings.md#suggestion-categories);
defaults seeded at story creation from
`app_settings.default_suggestion_categories[mode]`. Adventure ships
Action / Dialogue / Examine / Move; Creative ships Action / Dialogue
/ Revelation / Twist. Users can add, edit, reorder, recolor, or
disable categories. Every category carries its own
[`ColorPicker`](../../patterns/color-picker.md) selection (curated
palette + custom hex); a chip's color resolves through
`resolveAccentColor` (`lib/themes`), which accepts either a curated
palette slot key or a raw custom hex — the palette itself is fixed
hex per mode, not theme-derived (see
[`color.md → Curated accent palette`](../../foundations/color.md#curated-accent-palette)).

**Chip count is decoupled from category count.**
`stories.settings.suggestionCount` (default 3, range 1-6) drives
literal chip count per emission. The model picks per-slot which
category to use from the enabled palette — strict one-per-category
is not the contract. A prompt-level diversity nudge encourages
variation across slots; manual refresh + composer-guidance is the
user's recovery loop if the model ruts.

**Three emission paths.** Suggestions persist on
`story_entries.metadata.nextTurnSuggestions` on the AI entry that
produced them — reload-safe, branch-safe, rollback-safe via the
existing metadata delta-log:

- **Narrative fold** (`piggybackMode='on'`) — sibling `<suggestions>`
  block in the narrative model's trailing emission, parsed
  independently of `<state>`.
- **Classifier fold** (`piggybackMode='off'`) — the per-turn
  classifier pass is a structured-output call; chips arrive as a
  `suggestions` field on the classifier's Zod schema (`.catch([])`-
  wrapped so a malformed array can't take the scene-state fields down
  with it), not a `<suggestions>` text block. Still one call — a
  different wire shape from the narrative fold's tagged block.
- **Refresh re-roll** — user-triggered `suggestion-refresh` pipeline
  using the dedicated `models.suggestion` agent (single-shot
  emission; see
  [`generation-pipeline.md`](../../../generation-pipeline.md)).

**Chip anatomy.** Per chip: category overline (label text, color-tinted
background), suggestion prose body, left-edge color accent
strip from the stored palette slot. Color is visual identity only;
screen readers get the category label as accessible text.

**Suggestions are finished turns.** Tap → composer text replaces
with the suggestion, composer mode set to **`Free`** (the suggestion
is already a finished turn; no further wrapping needed). User can edit
text and/or override mode before sending.

**A chip is written as the user's next turn**, in the sense of
[`principles.md → Mode`](../../principles.md#1-mode--users-relationship-to-the-story).
All three emission paths are given the mode, the wrap person and the
lead
([`architecture.md → System and user halves`](../../../architecture.md#system-and-user-halves)):

- **Adventure** — each option is the lead's next turn, never how the
  world responds, written in `composerWrapPov`: "I…" in first person,
  the lead's name in third. It draws only on what the lead knows. With
  no lead on the branch it is written in first person, which needs no
  name.
- **Creative** — each option is a short direction for the next beat,
  in third person by name ("Kael confronts Aria about the letter"),
  and may involve any character.

**Known UX wart — tap-after-typing loses typed text.** Composer
input isn't delta-logged (it's pre-submit state), so no Cmd/Ctrl-Z
recovers a draft replaced by a chip tap. Documented as a v1
limitation; the
[Restore-draft mechanism](../../../parked.md#restore-draft-mechanism-for-tap-after-typing-on-suggestion-chips)
parked entry tracks the post-v1 design if real signal surfaces.

**NOT coupled to composer mode categories.** Composer mode =
prefix/suffix wrapping intent. Suggestion category = narrative-beat
type. Different axes.

**Chrome row** above the chip stack: a `Suggestions` label on the
left, controls on the right. It leads rather than trails so the
controls hold one position — the chip stack's height moves with the
count and with the `empty-state` / `error` bodies, which would
otherwise slide ⟳ and ⌄ under the cursor between re-rolls. The label
earns its place in the collapsed state, where the chrome row is all
that remains and two bare icons would float unlabelled above the
composer.

- **⟳ refresh** — primary action. Fires the `suggestion-refresh`
  pipeline with current composer text as `refreshGuidance` (empty
  string if composer is empty). Strip enters `loading`; chips dim
  under a centred spinner; taps no-op.
  **Hidden while `empty-state` is expanded** — the body's ⟳ Generate
  button below is the refresh affordance there, and two ⟳ one above
  the other would read as different actions. Reappears once the strip is
  collapsed, since collapsing hides the body button along with the
  rest of the content and the chrome row becomes the only refresh
  affordance left.
- **✕ cancel** — **replaces** ⟳ in the same slot for as long as the
  strip is `loading`, and aborts the in-flight run. It swaps rather
  than sitting beside ⟳ because a live refresh button next to a
  cancel would offer a re-roll the pipeline self-blocks anyway, and
  it is not animated: a throbbing control reads as busy rather than
  pressable, and the body's spinner already carries the in-flight
  signal. The chrome ✕ is present even in the `empty-state`-fired
  case, since the strip is in `loading` (not `empty-state`) while
  the run is up, so the slot is never empty during a run.
- **⌄ collapse** — existing affordance; flips between `visible` and
  `collapsed`. Chrome row persists when collapsed.

Disabling the feature lives in
[Story Settings → Suggestion categories](../story-settings/story-settings.md#suggestion-categories)
via the `suggestionsEnabled` master toggle, not inline.

**The strip anchors to the last _AI-authored_ entry** (`ai_reply` or
`opening`), not the last row. Both exclusions carry weight:

- A `user_action` becomes the tail the instant a turn is submitted,
  so anchoring to it would blank the strip to the empty-state ⟳
  Generate for the whole turn — offering to generate suggestions
  while the generation that produces them is already running.
  Skipping it is what makes the per-turn lock below behave as
  specified: the previous reply's chips stay on screen, locked.
- A failed turn appends a `system` entry, and every way back out —
  Retry, Dismiss, or a fresh Send — runs `clearSystemEntry`, which
  deletes the row. Chips anchored there could never survive the way
  out, and anchoring past it keeps the prior reply's chips visible
  through the failure, which is exactly when a retry wants them.

Only those two kinds ever carry `nextTurnSuggestions`, so the rule
is "anchor where chips can live." The emission phase resolves the
anchor itself rather than taking one from the caller, so the read
and the write both sit inside the gate the run holds, and the strip
and the pipeline can't disagree about which entry is current.

**Empty-state ⟳ Generate.** An anchor without `nextTurnSuggestions`
(an opening entry, or a legacy entry from before this feature
landed) shows a single ⟳ Generate button on the strip body. Click
fires `suggestion-refresh` to produce chips ex nihilo. Same pipeline
as the refresh button. A `user_action` tail does **not** reach this
state — it is not an anchor, so the previous reply's chips hold.

**States:**

- `visible` — normal
- `loading` — a re-roll is in flight (the chrome ⟳ or the
  empty-state ⟳ Generate button fired `suggestion-refresh`). Chips
  dim under a centred spinner and the chrome ⟳ becomes ✕; the
  outgoing chips stay put rather than clearing, since a re-roll that
  returns nothing usable keeps them
- `error` — generation failed. The notice sits **above the chips it
  failed to replace**, which stay tappable, on the same reasoning
  that keeps them under the `loading` spinner. A deterministic
  config failure (no profile assigned, profile or provider missing, no
  model set)
  shows the route to settings in place of Retry, which could not
  succeed. A reply cut off at its limit names the limit, as the
  reader's cut-off copy does: the suggestion profile's max output
  ("…cut off at the suggestion profile's 1,024-token max output. Raise
  it, then Retry."), or the override's when the call ran on the story's
  suggestion override, the model's window, or the server's own limit,
  with the max output it stopped short of when the call sent one
  ([`generation-pipeline.md → Cut-off replies`](../../../generation-pipeline.md#cut-off-replies)).
  A `max-output` or `unknown` cut-off keeps `Retry` and gains no fix
  action; a `context-window` error or `window` cut-off keeps `Retry`
  and gains `Set window` beside it (routed from the in-memory error's
  `providerId` and `modelId` to
  [App Settings](../app-settings/app-settings.md#context-window))
- `collapsed` — user hid the list via chevron, or it
  [folded for the keyboard](#next-turn-suggestions); chrome remains
- `hidden` — user disabled suggestions in Story Settings
  (`stories.settings.suggestionsEnabled = false`); panel never
  appears
- `empty-state` — terminal entry has no `nextTurnSuggestions`;
  single ⟳ Generate affordance rendered where chips would be

**Bounding model output.** Chip prose is untrusted, and the strip
sits above the composer in a non-scrolling column, so two caps hold
it: a chip longer than `MAX_SUGGESTION_CHARS` (400) is **dropped**
during resolution and counted as a drop, and the chip stack scrolls
once it would exceed 38% of viewport height. Dropped rather than
truncated because a tap inserts the chip's text into the composer
verbatim — a clipped chip would hand the writer mangled input. The
prompt's "one or two sentences" runs 120-200 characters, so a
compliant model never reaches either cap.

**Folding for the soft keyboard.** The cap isn't enough on a short
phone: over the keyboard the open strip and the composer may not both
fit, and the composer, at the bottom, would go under it. There the strip
folds to its heading while the composer has the keyboard, and opens
again once the keyboard is down. The rule is the room and not a size: a
large display size, a large font or a growing draft makes a tall phone
short, and where both fit nothing folds. The lower half of a split
screen is out of the rule's reach: Android lifts the window itself and
the app hears of no keyboard, so nothing folds and `Send` loses its
lowest 8 dp.

- The fold isn't the user's: a strip they folded themselves stays folded
  after the keyboard, and one they open from the heading over the
  keyboard stays open until it goes, at the composer's cost.
- It neither folds nor opens under a finger on the strip, so a tap on a
  chip always inserts its text.
- ⟳ on a strip folded this way closes the keyboard as the refresh
  starts, so the strip opens on the run, and on its chips or its
  failure. The draft stays, and has gone along as the guidance. Over an
  open strip, and over one the user folded, ⟳ leaves the keyboard up.
- Where the heading and the composer still don't fit, the composer's
  text field gives way, down to a line, and scrolls inside. A long draft
  does so on any phone, and `Send` stays in sight.

**Not a `loading` state: the per-turn lock.** While a per-turn
pipeline is in flight, the strip locks chip taps and the refresh
affordance through a separate `disabled` prop rather than switching
to `loading`. (A re-roll holds the same gate, but drives `loading`
on its own — the `disabled` prop is what covers a lock this strip
did not cause.) The route can't know in advance whether this turn's
piggyback or classifier-fold emission will actually produce chips —
zero enabled categories or a block that doesn't parse can silently skip it —
so claiming "Generating suggestions…" could lie. What the strip was
already showing stays put and locks until the turn resolves.

It does, however, carry **the same spinner** a re-roll shows: the
chips on screen are about to be replaced and nothing in the strip is
actionable, so a static stack reads as interactive-but-broken. The
spinner is the whole of it — no "Generating suggestions…" line, and
no ✕, since there is no strip-owned run to cancel and the turn's
cancel lives on the composer. An anchor carrying no chips shows the
spinner **instead of** the ⟳ Generate button for the turn's
duration, rather than offering to generate the very thing the
running turn produces.

**⟳ during a close's re-run.** While a re-run's chain holds the branch,
its catch-up pass included, ⟳ disables with the re-run's tooltip,
`Re-running the chapter's close. Cancel to edit.`, and a refresh
started any other way is refused. The chips stay live: a tap inserts
text and writes nothing, so it can't log above the re-run's floor
([`principles.md → Affordance loci`](../../principles.md#affordance-loci)).
A chapter summary regeneration holds the strip the same way: a refresh
can't start beside it, so ⟳ disables with
`Regenerating chapter summary. Cancel to edit.`, while the chips stay
live with no spinner, since it replaces none of them.

**Orphan categories.** A chip whose stored `categoryId` no longer
resolves (user deleted the category since emission) renders with
category label `(removed)`, neutral fallback color from the palette,
and text intact. Tap still works. No auto-cleanup; lazy at render.

**Disabled-but-defined category.** A chip whose `categoryId` still
resolves but the category is `enabled: false` renders normally —
label, color, prompt hint all resolve. Disable is an emission gate,
not a deletion.

### Edge cases

- **Parse failure on emission.** `<state>` and `<suggestions>`
  parse independently. If both fail, state recovers through the
  classifier fallback (per-turn classifier on narrative-fold, next
  periodic classifier on classifier-fold); the suggestions field
  stays undefined and the strip falls back to empty-state ⟳
  Generate.
- **Branch switch with chips in flight.** A switch waits for every
  run, a `suggestion-refresh` included: the navigator pauses its rows
  while one holds the gate
  ([`branch-navigator.md → During generation`](./branch-navigator/branch-navigator.md#during-generation--switch--delete--create-blocked)).
  The reader still aborts a refresh in flight when it unmounts, as a
  backstop.
- **A reversal fired while a re-roll is in flight.** The refresh
  holds the reader's edit gate (`hard-gate`), so undo, redo, entry
  edit and rollback all reject for its duration, and Send and the
  failure card's Retry are disabled. Chips are generated from a
  context snapshot and persisted as a delta, so a reversal landing
  mid-call would leave them describing a state that no longer holds
  — and re-reading the target after the call can only prove the row
  survived, not that the surrounding context did. A redo is the
  sharpest case: it appends past the target, so the chips land on a
  non-tail entry, stay invisible, and reappear on a later rollback.
  The gate is escapable rather than blocking — the chrome ⟳ is a ✕
  for exactly as long as the gate is held, so the way out is one
  click at the place the re-roll was fired.
- **Rollback semantics.** `story_entries.metadata.nextTurnSuggestions`
  rolls back via the existing metadata delta-log. After rollback,
  the new terminal entry's chips become the active strip. The
  user's rut-escape via rollback sees prior-turn chips again; no
  recency-bias hint computed across rollbacks.
- **`suggestionsEnabled` toggled mid-story.** `false → true` makes
  new turns emit chips; existing empty fields don't backfill.
  `true → false` stops emission and hides the strip; previously
  persisted `nextTurnSuggestions` data stays on entries and
  reappears if the toggle is flipped back.
- **Zero enabled categories.** Emission produces an empty
  `<suggestions>` block (or omits the fragment from the prompt).
  The strip still respects historical `nextTurnSuggestions` data on
  the terminal entry; orphan-label handling covers the now-disabled
  category ids. Equivalent to `suggestionsEnabled: false` only when
  no chips have ever emitted on the terminal entry.

## Scroll behavior

The entry list is log-shaped and unbounded; entries accumulate
within a branch, and the read pattern is recent-most-first. Three
mechanics compose: a single contiguous loaded window, of which the
document renders a capped slice, with auto-load on scroll boundaries,
autoscroll that follows AI streaming, and
jump buttons for terminal-endpoint navigation. The composed
fetching + virtualization pattern is documented at
[`patterns/lists.md → Composing virtualization with load-older`](../../patterns/lists.md#composing-virtualization-with-load-older);
this section covers the reader-specific behaviors layered on top.
The reader's list deviates from that pattern's JS-virtualizer
substrate: it renders in the
[reader document](../../patterns/reader-document.md) as fully
rendered plain flow, and scroll policy lives inside the document.

### Loaded-set model

At any moment the reader holds a **single contiguous window** of
entries in memory — never two disconnected windows — and its document
renders a **slice** of that window.

**Window.** The contiguous range in memory: the entries store's rows
for the branch, from the oldest loaded row down to the branch tail. On
branch open: ~50 most recent entries. It grows by boundary loads and
jumps and isn't trimmed while the user reads, since the turn's working
set and the reader's other readers rely on it reaching the tail; only a
reload or a branch switch replaces it.

**Slice.** The contiguous run of the window that the document renders:
**50 rows**, more only while a trim waits for scroll rest. Every slice row exists in the document **fully
laid out** (see
[`reader-document.md → Entry list`](../../patterns/reader-document.md#entry-list-fully-rendered-flow-layout)
— real heights are what keep landing and prepend compensation
exact). The slice is the far-end trim this model held in reserve, and
[Slice 5.3's Android measure](../../../implementation/milestones/05-chapters-chapter-close/slices/03-reader-chapters.md#android-measure)
called for it: with the whole window in the document, a grown window
stalled a streamed reply and a jump's landing. Bounded, a far jump or
a long read back costs the document what an open does. On open the
slice is the whole window. It either ends at the tail or stops short of
it, which only a trim or a jump does, and whether it reaches the tail
never changes what the user's actions do: Send, a stream and
regenerate behave the same either way, and a reply streaming below a
slice short of the tail is reached by scrolling down or by
[Jump to bottom](#jump-buttons), as one below the fold is.

**Auto-load on scroll boundary.** As the user scrolls within the
slice, it extends by **25 rows** at the edge the user nears, and in the
same write trims back to 50 at the far edge:

- Approaching the top of the slice (within ~one viewport-height of
  its topmost row) → extend upward. The rows come from the window;
  above the window's oldest row, the next older chunk (~50 entries) is
  read into the window first. The extension fires **at scroll
  rest** — the boundary signal latches during the gesture and
  fires once scrolling quiesces, so the prepend never lands
  mid-fling (a mid-gesture insert plus its compensating scroll
  write reads as a jump). Content prepends; the user's apparent
  scroll position must stay anchored (see
  [Anchor preservation under shifts](#anchor-preservation-under-shifts)
  for the cross-platform implementation requirement).
- Approaching the bottom of the slice while it stops short of the tail
  (within ~one viewport-height of its bottommost row) → extend
  downward, at scroll rest, from the window, which always holds the
  rows below. Content appends, and the rows trimmed from the top are
  compensated the same way.

The step is half the cap so that a trim reaches only rows far from the
viewport; a trim never removes a row within a viewport-height of it,
and trims fewer rather than reach one. New turns grow a slice at the
tail past 50, and it trims its far end at the next scroll rest. When
the far end is the bottom, the trim leaves the slice short of the tail,
as scrolling up past it would.

A boundary skeleton occupies the edge above the slice's topmost row
whenever older entries may exist, in the window or not yet read, and a
second occupies the edge below its bottommost row whenever the slice
stops short of the tail — permanent rather than
fetch-scoped, so neither mounts mid-scroll (an appearing
indicator would itself shift content). A fast fling can rest at
the edge for a beat before rows replace the skeleton in place.
The top skeleton unmounts, compensated, whenever nothing is left above
the slice — a short load proves the branch top, or an extension reaches
a top already proven — and a trim at the top brings it back in the same
compensated commit. The bottom one unmounts below the viewport when the
slice reaches the tail. This is the reader's deviation from
[`lists.md → Load-older`](../../patterns/lists.md#load-older--log-shaped-unbounded-lists)'s
explicit-click rule. The existing rule applies to History-tab-shaped
surfaces where auto-loading older content while glancing at recent
state would be a surprise; the reader's auto-load fires only on
**boundary approach** — the user explicitly asking for more in
that direction.

**No window swap; the slice moves.** The reader holds exactly one
window at a time. There's no jump-to-top (see [Jump buttons](#jump-buttons)), and a
jump to an entry above the window or to its oldest row, from the
chapter popover or an `entry` link, doesn't open a second one: it
reads from the row above that entry (for a chapter jump, the row that
carries its break) up to the window's oldest row and prepends them in
one write, so the window grows to reach it. The slice then moves to the
entry. A jump whose entry and the row above it are both in the slice
lands at once; any other replaces the slice with the 50 rows from the
row above the entry down, or with the tail's last 50 when those would
reach the tail. The entry sits near the slice's top because reading
after a jump runs forward, and what's above it is one extension away.
When that entry is the branch's first row, the boundary shimmer drops
in the same commit, so nothing moves above a row landed at the top;
otherwise it stays until a boundary load finds the top.
[Jump to bottom](#jump-buttons) swaps the slice to the tail's last 50
when it stops short of the tail. Every extension and jump reads into
the window already in memory: no second window, no scroll-position
bookkeeping across windows.

**Where a jump lands.** The row's top sits just under the viewport's
top. With a chapter break directly above the row the break lands
there instead, so a chapter jump opens under its heading. A row too
near the tail stops at the bottom, locking that clamped viewport
offset on its first landed frame: the landing settles once the target's
own offset above it holds steady and never chases growth below (so a
reply streaming below a near-tail target leaves the landed row still
instead of dragging it upward). The scroll has no animation; the landed
row's card background tints with `--selection-bg` and fades back to its
own background over about 1.5 s from the first frame it lands on. At
full strength the tint reads as a selected card in dark themes, so there
it lays over the card's own background at a per-theme share of
`--selection-bg`, `--landed-tint-share`: the smallest share at which the
fainter card kind stands out as far as in the default light theme
([`tokens.md → Color slots`](../../foundations/tokens.md#color-slots));
under an accent override on an accent-overridable dark theme,
`ThemeProvider` derives it beside `--selection-bg` via
[`deriveAccent`](../../foundations/color.md#accent-derivation-algorithm).
A jump disengages autoscroll. A jump that moves the slice lands only
once the document has rendered the slice it moved to, or a later one
holding the row, so it never lands on the slice it is leaving, where the
row above could be missing. One that hasn't signalled its landing after
a short delay covers the reader with its
own veil, `Loading entries…`, which lifts when the landed row has
painted or the jump drops; the host also lifts it if the row leaves the
window or no landing comes within a fixed bound. A jump whose landing
signals before the delay never shows it. Until the veil shows, a gesture
during the read isn't seen and the landing still moves the view; while
it shows, it takes the touches. With the veil down and the row in the
slice, a user gesture drops the jump. A jump made while the reader is
still moving from a touch fling or a trackpad's momentum halts it and
lands at once — even if the slice commit bringing the row outlasts the
momentum gap; a wheel after a pause or in the other direction is a
new gesture and drops the jump
([`reader-document.md → Entry list`](../../patterns/reader-document.md#entry-list-fully-rendered-flow-layout),
[`Bridge contract`](../../patterns/reader-document.md#bridge-contract)).

**"Branch top" semantics.** First entry of the **current branch**,
the row with nothing above it. A fork copies entries 1..N
([`data-model.md → Branch model`](../../../data-model.md#branch-model)),
so a non-root branch's top is its copy of entry #1, not its first
post-fork entry. The reader does not walk fork chains across branches.
Cross-branch navigation is the
[Branch navigator](./branch-navigator/branch-navigator.md)'s
domain.

**When the window changes under the slice.** The slice keeps its
bounds by entry position. Rows the window loses (a delete, a rollback,
an undone turn) leave the slice, and a rollback from a row in it leaves
the slice at the new tail. A slice that loses every row, as a rollback
from its first row makes it, falls back to the tail's last
50, and so does the slice when the window reloads (after a failed
turn, for one), which replaces the window with its recent ~50. A
reload of the reader's document resets the slice to the tail too,
leaving the window as it is
([`reader-document.md → Failure and recovery`](../../patterns/reader-document.md#failure-and-recovery)).

**Branch switch.** Mounts a fresh reader on the new branch,
replacing the story's screen stack
([`branch-navigator.md → Per-row anatomy`](./branch-navigator/branch-navigator.md#per-row-anatomy)):
its window is the recent ~50 entries, and the slice with it, scrolled
to bottom. An open inline edit with a dirty draft is guarded first,
per [Inline edit session](#inline-edit-session); the composer's unsent
draft doesn't carry.

### Autoscroll

Per-stream state machine: **engaged** ↔ **disengaged**, with
auto-re-engagement on return to bottom.

**At the tail only.** Autoscroll and the bottom re-pins below mean the
branch's bottom, so they act only while the
[slice](#loaded-set-model) ends at the tail. A stream that begins while
the slice stops short of the tail starts disengaged, and its streaming
card isn't in the document until the slice reaches the tail again, by an
extension or [Jump to bottom](#jump-buttons); it then renders the text
so far and keeps streaming. Short of the tail, the document's bottom is
the boundary skeleton, which nothing pins to.

**Engage condition (per stream).** When an AI reply begins streaming,
autoscroll evaluates whether the viewport is at-bottom (within ~80px
tolerance):

- At bottom → engaged. Viewport pins to streaming entry's bottom
  edge as tokens arrive.
- Not at bottom → disengaged. Streaming entry grows below the fold;
  user keeps their position.

How far off the bottom a reader stands is the smaller of two: how far
they were when they last moved, and how far they are as the reply
begins, the turn's own rows (the user's action, the streaming card) left
out. So what comes below a reader at the bottom through no move of
theirs never leaves them behind: the keyboard, the suggestion strip, the
lines a narrower window or a larger text wraps the rows into. And a
bottom that came near a reader above for a moment, and went away again,
doesn't take them along. A reply that ran on below a reader who had
stopped following it counts. So should what a reader opens below
themselves, as a reply's reasoning, and doesn't yet: the next reply
takes them along.

The ~80px tolerance is generous because the suggestion-panel +
composer chrome sits below the entries.

**Disengage.** Any user-initiated scroll upward during a stream →
disengaged for the rest of the stream. Detection: every reader-owned
write routes through the document's shared programmatic-write helper
([`reader-document.md → Entry list`](../../patterns/reader-document.md#entry-list-fully-rendered-flow-layout)),
so a `scroll` event outside `< 1 px` of its recorded read-back
`scrollTop` is user-initiated. A move inside the ~80px band
would be re-pinned by the next chunk before it could leave it, so an
upward gesture disengages at once: a wheel up, a touch drag, a press
on the reader's scrollbar, or an upward scroll key (Arrow Up, Page
Up, Home, Shift+Space) outside a text field that scrolls the reader:
focus is inside it, or nothing is focused and the last press landed
inside it. With nothing focused the browser scrolls the scroller last
pressed, such as the rail list. A press counts as the
scrollbar's only past the reader's client width, so an overlay
scrollbar (macOS's default), which takes none, isn't one
([parked](../../../parked.md#overlay-scrollbar-presses-breaking-the-autoscroll-pin)).

**Re-engage (auto).** User scrolls back to within ~80px of bottom
while still in the same stream → autoscroll re-engages. Viewport
pins back to streaming entry's bottom once the scroll rests: a
reader still under a finger (even after dragging back into the band
or with a second finger down), a fling, or a scrollbar drag receives
no chunk writes and catches up at scroll rest if still engaged.

**Stream end.** Engaged / disengaged state resets. Next stream
re-evaluates the engage condition fresh. An engaged end holds the
bottom while the reply settles: the committed row replaces the
streaming card and lays out taller (its footer arrives with it), so
the viewport re-asserts the bottom each frame until the content
height holds, and any of those gestures, or a wheel down, hands
control back. If the stream ends mid-gesture, the settle latches as
a deferred re-pin below rather than writing under the gesture. A
disengaged end moves nothing.

**Layout shifts during a stream.**

- **Reasoning body expansion on an earlier entry** — document grows
  above the viewport; the visible content must stay stable. See
  [Anchor preservation under shifts](#anchor-preservation-under-shifts)
  for the mechanism and its current coverage.
- **Suggestion panel appearing at stream end** — adds ~80px between
  last entry and composer. Engaged: viewport stays at the new
  bottom (engagement carries through the layout shift). Disengaged
  - above tolerance: panel doesn't move them.

**Viewport shrink at the bottom.** When the reader's viewport loses
height while the user sits within ~20px of the bottom (the
[jump button's](#jump-buttons) near-bottom tolerance), the viewport
re-pins to the bottom, with or without a stream. Like every write the
user didn't ask for, it
[waits for scroll rest](../../patterns/reader-document.md#entry-list-fully-rendered-flow-layout):
when a shrink qualifies mid-gesture (under a finger, a fling's
momentum, or a scrollbar drag), it latches a deferred re-pin at the
pre-shrink `scrollTop` rather than writing immediately. Any upward
interruption or explicit jump clears the latch; at scroll rest, it
re-pins if the user stayed stationary since the trigger (such as a
thumb resting on screen when the banner mounted) or scrolled into the
~20px near-bottom band, and drops otherwise so a reader carried away
by a fling or drag keeps their place. It skips a reader with a jump
pending or landing. The motivating trigger is the
[memory banner](../../principles.md#affordance-loci) mounting below
the top bar as a pass starts, right after a reply commits. The
stream-end settle above leaves the reader at the bottom, and holds
it there if the banner lands while it still runs; past the settle,
without the re-pin, the reply's last lines would stay hidden for the
whole pass. A draft that grows the composer is another trigger.
Further from the bottom the user keeps their position, and a
viewport that grows needs nothing unless an inline editor has focus.

**Viewport change under an inline editor.** With an entry's inline
editor in focus the reader doesn't re-pin: on Android the keyboard
opening under the editor shrinks the viewport, and pinning the bottom
then would push the editor up under the top bar. The reader brings the
editor into view instead, since the keyboard opening doesn't make
Android's WebView do it. It does so on each shrink, and on each growth,
as the [composer gives its room](#mobile-expression) right after the
keyboard took the reader's. Three things come into view, in this order,
and where they don't all fit the later ones stay out:

1. the caret's line, so that what is typed shows, and a line the user
   has just tapped never moves out of sight. An editor opens with the
   caret at the start of its text;
2. the row's bottom, with Save and Cancel;
3. the row's top.

An editor already in view holds its position. Like the re-pin, the move
waits for scroll rest if a gesture is under way, and skips a reader with
a jump pending or landing. Once the user has scrolled or jumped away
from the editor neither moves the reader, until they press in its text
or open an editor again. Closing the keyboard changes the viewport both
ways, since the composer returns before the keyboard's room does.

**A chapter break mounting at the bottom.** A close's break mounts
below its end row, and when that row is the tail it adds height under
a reader sitting at the bottom, with no scroll event to raise the
[jump button](#jump-buttons) and the reply's last lines hidden. So a
break that mounts while the reader sits within ~20px of the bottom
re-pins it, as the viewport shrink above does; the distance is read
against the
[live observed content height](../../patterns/reader-document.md#entry-list-fully-rendered-flow-layout)
from just before the break commit (absorbing any late layout since
the prior commit), since the new commit already holds the break. It
latches and waits for scroll rest by the same rule as the viewport
shrink above, and skips a reader with a jump pending or landing, and
one that isn't laid out. Further up, the anchor rule compensates the
break's height, as it does any change above the viewport
([`reader-document.md → Entry list`](../../patterns/reader-document.md#entry-list-fully-rendered-flow-layout)).

**A system entry's opened block.** Opening a system entry's
`Details` or `Show all` scrolls just far enough to show the block it
opened, since the entry sits at the tail and the block can open below
the fold
([`entry-card.md → System entry`](../../patterns/entry-card.md#system-entry)).
Collapsing moves nothing.

**Edit-restrictions.** Scroll is a read action. Per
[`principles.md → What's not gated`](../../principles.md#whats-not-gated),
autoscroll, jump buttons, and auto-load fetches are all unaffected
by the in-flight transaction gate.

### Jump buttons

One floating affordance in the scroll viewport, near the right
edge, above the suggestion panel + composer chrome. There's no
jump-to-top — returning to the live edge is the near-universal
chat-app need; jumping to branch start wasn't, so it's cut rather
than shipped as a rarely-used toggle. Reaffirmed post-M2
(2026-07-19): the M5 [chapter popover](#top-bar--chapter-navigation)
ships per-chapter jumps, which subsume branch-top navigation with
finer granularity — a branch-top button would duplicate "jump to
chapter 1".

**Visibility — conditional.** Jump-to-bottom is visible whenever the
[slice](#loaded-set-model) stops short of the tail, and otherwise when
the user is not near its bottom (~20px tolerance — the
button appears as soon as the user leaves the live edge;
deliberately decoupled from the auto-load boundary's
~viewport-height tolerance). Visibility tracks live viewport and
content geometry
([`reader-document.md → Entry list`](../../patterns/reader-document.md#entry-list-fully-rendered-flow-layout))
as well as scroll events, so commit swaps, late layout, metadata or
footer growth, and viewport resizes update it without waiting for a
scroll; updates pause while a landing or bottom pin owns scroll and
flush when it ends. Slides in / out on threshold cross.
Hidden near the bottom of a slice at the tail.
`app_settings.appearance.showJumpToBottom`
(default true) hides the button entirely; the switch on
[App Settings · Appearance](../app-settings/app-settings.md#app--appearance)
sets it.

**Click behavior.** Smooth scroll (~150ms) to bottom while the slice
ends at the tail. Short of the tail, it swaps the slice to the tail's
last 50 and lands at the bottom without animation, since nothing
between is rendered (see [Loaded-set model](#loaded-set-model)); the
window already holds the tail, so nothing is read. Either way it
re-engages autoscroll if a stream is in flight and the user lands
at-bottom (latching rest catch-up across an uninterrupted smooth
scroll so a fast stream cannot outgrow the smooth-scroll target
mid-animation).

**Keyboard shortcut:** `End` — jump-to-bottom.

**Actions menu entry:** `Jump to bottom`.

**Chapter-top is not a separate scroll button.** The chapter chip in
the [top-bar — chapter navigation](#top-bar--chapter-navigation)
already exposes per-chapter jumps via the chapter popover.
Scroll-chrome stays focused on the terminal endpoint (bottom of
branch); chapter-anchored navigation lives with chapter chrome.

### Anchor preservation under shifts

Five content-shift scenarios can push above-the-fold content
without the user asking for it; in all five, the user's apparent
scroll position must stay anchored — content above the fold can
shift, but what's in front of the user must not jump.

- **Prepend on auto-load older.** A 25-entry block prepends
  above the viewport when the user nears the top of the slice.
- **Reasoning body expansion above the fold.** An entry above the
  current scroll has its reasoning region toggled open (whether by
  the user or via remount).
- **World-time footer label re-render.** A manual world-time edit
  on an entry above the fold can change the footer label's pixel
  width, wrapping or de-wrapping the footer row.
- **Width reflow.** Toggling the Browse rail, resizing the window
  or unfolding a Fold changes the narrative's width, so every row
  above the viewport rewraps. Rows cap at 860 px, so on desktop it
  bites between the rail's auto-collapse width and about 1170 px.
- **Trim at the slice's top.** An extension downward, or new turns at
  the tail, trims rows above the viewport (see
  [Loaded-set model](#loaded-set-model)).

The mechanism is the reader document's **deterministic anchor
rule**
([`reader-document.md → Entry list`](../../patterns/reader-document.md#entry-list-fully-rendered-flow-layout)):
browser scroll anchoring measurably does not fire for this tree,
so the scroller opts out (`overflow-anchor: none`) and the surface
itself applies the topmost in-viewport row's content-offset delta to
the scroll position each commit. The anchor is that row rather than
the slice's first, which a trim removes, and it serves every scenario,
since per-cause compensations fight. This replaces the earlier
per-platform machinery (FlatList `maintainVisibleContentPosition`
on native; a measured padding-and-scroll dance under the web
virtualizer). Coverage: scenario 1 is device-verified with the
window's first row as the anchor (prepend + boundary-skeleton swap,
leading row pixel-stable). Scenarios 2 and 3 change heights between
that row and the viewport, so they were left uncompensated, validated
acceptable as felt (see the
[reader-document validation record](../../patterns/reader-document.md#validation-record));
the topmost in-viewport row compensates them too. Scenario 4 runs no
commit, so the same anchor needs holding across a width change from a
resize trigger. It measured:
a rail toggle at a 1050 px window moved the reading line 72 px
(2026-10-07). The trigger isn't built; owned by
[roadmap M9.5](../../../implementation/roadmap.md#m9--storybook--per-surface-visual-polish--ship-gate).
Scenario 5 comes with the slice.

## Browse rail — collapse / expand

The rail is collapsible to give the narrative full prose width and
to reduce chrome during pure reading. It also adapts to small
Electron windows (responsive auto-collapse below a viewport
threshold) without committing to a mobile shape.

### Collapsed state — compact persistent dashboard

Collapsed, the rail squeezes to a vertical strip on the screen's
right edge (~28–32px wide; precise value finalized in the visual
identity pass — the mobile foundation docs already reference 28
px). The strip is **not** a passive silhouette: it carries a
compact information dashboard that doubles as the classifier-awareness
surface, with the expand affordance called out
explicitly so the strip reads as interactive at a glance.

Vertical anatomy, top to bottom:

1. **Affordance chevron.** A small inward-pointing `‹` at
   top-center, full opacity (independent of any muted hover-baseline).
   Geometrically mirrors the `›` collapse trigger in
   the expanded rail's header. Always visible — the strip's
   "expandable" affordance is explicit, not inferred from a
   silhouette.
2. **Group A — counted cells.** Characters and Items. Each cell
   renders the
   [kind glyph](../../patterns/entity.md#entity-kind-indicators--icons-not-text)
   plus a count of that kind's rows in the latest entry's
   `metadata.sceneEntities`. Count `0` renders with muted text,
   secondary while the cell is tinted
   ([`color.md`](../../foundations/color.md#secondary-lines-on-a-tinted-row));
   counts greater than 9 render as `9+` to keep cell width
   stable.
3. **Group separator.** A small vertical gap (~4–6px) telegraphs
   "different unit below" between counted and quick-access cells.
   Visual identity may promote the gap to an explicit hairline if
   real-world rendering reads it as accidental.
4. **Group B — quick-access cells.** Location and Factions. Glyph
   only, no count. `currentLocationId` is a 0-or-1 singleton —
   the count would be the same value for the whole story past the
   initial scene; factions are not scene-tagged per
   [`data-model.md → Entry metadata shape`](../../../data-model.md#entry-metadata-shape),
   so a faction count is undefined.
5. **Empty clickable region** filling the remaining strip height.

**Per-cell classifier-tint composition.** Every cell, both
groups, carries the per-kind tint. Cell tint strength equals the
highest strength of any row of that kind currently in the
recently-classified window — fresh if any contributor is fresh,
fading if all contributors are fading-only, untinted when all
have aged out. Mirrors the
[row-tint decay rule](../../patterns/entity.md#recently-classified-row-accent)
exactly; same `--recently-classified-bg` slot, no new color
tokens. Cell aggregation reads the rail's current row set —
deleted rows contribute nothing, so a cell naturally untints if
all contributors leave (no phantom tint with nothing tinted
underneath when the user expands). Glyph and count keep
full-strength contrast over the tint; legibility is the
constraint.

**Click semantics — three hit zones.**

- **Affordance chevron** — expand rail, preserve current
  category. Tooltip: `Expand rail`.
- **Cell** — expand rail **and** switch its category to that
  kind. Tooltip: `<Kind> in scene: <count>` for Group A;
  `<Kind>` for Group B.
- **Empty region** — the strip's top padding, the gap between the
  two groups and the area below the last cell: expand rail,
  preserve current category.

Hover decoration brightens per zone independently — cells aren't
brightened by hovering empty area, and vice versa. Cell tints
from classifier activity remain stable on hover (tint is
information; hover is interaction feedback — distinct
primitives). The existing `Cmd/Ctrl+\` shortcut continues to
toggle expand / collapse from anywhere, with no need to tab into
the strip. On web the strip itself holds five Tab stops, the
chevron and the four cells, each a named button; the empty
region is pointer-only, since it repeats the chevron's action.

On tablet (inheriting desktop), the same hit zones become tap
targets. A tap on a cell is its action, so
[touch.md → Tap-to-tooltip on inert chrome text](../../foundations/mobile/touch.md#tap-to-tooltip-on-inert-chrome-text)
doesn't apply: a cell's tooltip text opens on a **long press**, in
a transient popover, as does the chevron's. The chevron and the
empty region keep a tap as expand. Cells fall under the 44-px iOS
recommended hit-target. A tap that misses a cell into the top
padding, the gap between the groups or the area below the last cell
lands on the empty region, which also expands. Between adjacent
controls (chevron and character, character and item, location and
faction) a miss lands on the neighbour, so it can switch to the
neighbouring category. Neither case is destructive: worst case is
an expand onto the wrong category.

### Open state — collapse trigger

A small chevron (`›`) in the rail header's top-right corner
collapses the rail. The chevron points toward the right edge to
telegraph the motion. Tooltip: `Collapse rail`.

Keyboard shortcut: `Cmd/Ctrl+\` (toggles regardless of focus
location, mirroring VSCode's sidebar shortcut). It stays live under
an open Sheet or dialog as well, since it changes only chrome, as a
resize does.

No top-bar slot for the toggle. The back button stays in its
existing rightmost position, and the right-edge spatial gravity
belongs to the rail itself, not to the chrome cluster.

### State model — manual + viewport, decoupled

Two inputs combine to determine display:

- **Manual preference** — set by the chevron, the strip, or the
  keyboard shortcut. Persists app-globally across launches (not
  per-story, not per-session).
- **Viewport-forced collapse** — fired by resize events crossing
  a width threshold downward. Overrides display without
  overwriting manual preference.

```
on user toggle (chevron / strip / shortcut):
  manual_preference = (toggle); apply immediately

on resize crossing threshold downward (viewport < ~900px):
  display = collapsed (manual_preference unchanged)

on resize crossing threshold upward (viewport > ~980px,
~80px hysteresis):
  display = manual_preference (restore)
```

Viewport check is **event-driven** (one-shot on threshold cross),
not a continuous constraint. A continuous constraint would
silently re-collapse the rail every time a user clicks the strip
in a small window. Decoupling lets the user explicitly expand the
rail in a cramped window and accept the squeeze.

Threshold pixel values (~900 / ~980 with ~80px hysteresis) are
tunable in the visual identity pass; the **rule shape** —
event-driven, hysteresis-buffered, manual preference preserved
underneath — is what's locked here.

First-launch default: **open**. Storage venue is implementation
detail (an ergonomic UI-state surface, not `stories.settings` —
this is chrome state, not story content).

The rail's **view state** (category, filter, search, peek) is
session-scoped and never persisted. The category is kept app-wide
for the session; filter, search and the peek slot reset when the
reader's branch changes. Within a branch the category, filter and
search survive collapse and expand, a reflow between tiers (per
[`collapse.md → State preservation on reflow`](../../foundations/mobile/collapse.md#state-preservation-on-reflow))
and a reader remount. The peek follows
[peek implies rail open](#peek-drawer--peek-implies-rail-open):
any collapse closes it, as does a reflow to phone, where the desktop
drawer has no host.

### Peek drawer — peek implies rail open

The peek drawer is invoked only by clicking rail rows in the
expanded rail (per
[Peek drawer](#peek-drawer--lead-affordance-for-characters)).
Peek and collapsed-rail are mutually exclusive states:

- Open + click rail row → peek slides in over rail + narrative
  (status quo).
- Collapsed → no path to invoke peek without first expanding.

Collapsing the rail (manually or via viewport-forced collapse)
while peek is open closes the peek simultaneously. They're a
continuum: peek is a deeper state of "rail engaged," collapse is
"rail dismissed." Closing the container closes its contents. The
rail's `Cmd/Ctrl+\` stays live inside the drawer, so it closes both.

**Focus (desktop and tablet).** The drawer overrides Sheet's
first-focusable default (per
[`overlays.md → Sheet — ARIA contract`](../../patterns/overlays.md#sheet--aria-contract)):
focus lands on the dialog itself, since for a non-lead character the
first button is `Set as lead`, which one stray key would fire,
switching the branch's lead unnoticed. It stays on the dialog when `Set as lead` is
swapped for the badge or disabled, and on close it returns to the
rail row that opened it, unless the close was a route out to a panel
or the row has moved, as it does after `Set as lead`.

**A peeked row that disappears.** If the row is deleted (or a
reversal removes it) while the peek is open, the peek closes: the
desktop drawer closes and the store drops the peek, and on phone the
Sheet returns to the list. No toast. The store drops the id rather
than keeping it, or an undo that restores the row would reopen the
peek.

### Animation

~150ms symmetric horizontal slide (ease-out collapse, ease-in
expand). The rail and the strip are visually a continuum — no
fade, no separate elements appearing. The narrative column's
right edge slides left/right in lockstep.

## Browse rail — search scope

Search is **category-aware** — scope changes with the active
category in the dropdown:

- **Characters / locations / items / factions** (entity rows) —
  per [`patterns/entity.md → Search scope`](../../patterns/entity.md#search-scope).
- **Lore**: `title`, `body`, `category`, `tags`
- **Threads**: `title`, `description`, `category`, `tags`
- **Happenings**: `title`, `description`, `category`, `tags`

Placeholder text rotates with the active category
(`Search characters…` / `Search lore…` / etc.) — reader-specific
deviation; standard tooltip + ⓘ affordances per the
[search-bar-scope pattern](../../patterns/lists.md#search-bar-scope).

## Peek drawer — lead affordance for characters

The peek-head exposes the lead-character mutation inline (no overflow
menu — peek is intentionally lightweight; deep work routes to the
row's panel, World or Plot, via the foot link).

For a character peek:

- **Currently lead** — small badge after the name reading `You`
  (adventure mode) / `Protagonist` (creative). Same `lead-badge`
  styling used in the Browse rail row, so the indicator is uniform
  wherever a character is surfaced.
- **Not lead** — small inline `Set as lead` text-action after the
  name. Click makes this character the branch's lead
  ([`data-model.md → The lead`](../../../data-model.md#the-lead));
  the peek transitions to the badge state in place.

For non-character kinds (location / item / faction / lore / threads /
happenings) the peek-head is unchanged — the affordance does not
apply.

**Thumbnail tap.** The portrait sits in the peek body, not the head:
an entity's is the Overview's own portrait, projected with it (per
[`entity.md → Why portrait lives only on Overview`](../../patterns/entity.md#why-portrait-lives-only-on-overview)).
A click / tap on it opens the
[full-size image preview](../../patterns/image-preview.md) — same
universal pattern World uses. Until the asset gallery lands the
portrait is a placeholder and the tap is inert, as on World.

No confirmation modal. Lead-switching is a first-class action per
[principles → Mode, lead, and narration](../../principles.md#mode-lead-and-narration--three-orthogonal-concepts);
the reader's narration and `You` anchor immediately re-anchor to the
new lead, which IS the feedback (consistent with the no-toast
precedent in the
[branch creation flow](./branch-navigator/branch-navigator.md#after-confirm)).

### State-field composition — same as World panel Overview

The peek body's content is a 440px-width projection of the
[Overview tab](../world/world.md#overview--glance-summary-read-mostly)
from the World panel. Per-kind glance composition lives there;
peek doesn't restate it. Single design, two surfaces.

This includes the [non-default `injection_mode` chip](../world/world.md#overview--glance-summary-read-mostly)
that lives on Overview — it propagates to peek for free via the
projection rule. No separate spec for the peek surface.

### State-field composition — lore peek

Lore has no Overview tab (per
[`world.md → Lore — separate kind`](../world/world.md#lore--separate-kind)),
so the entity-side projection rule doesn't apply. The lore peek
body is a read-only projection of the **Body tab + non-default
operational signals from Settings**, top-down at 440px width:

- **Operational chip row** — renders only when there are
  non-default signals to surface:
  - **Injection-mode chip** when `always` or `disabled` (hidden
    for `auto` default). Same chip shape used on entity
    Overview.
  - **Category chip** when set. Distinct visual treatment from
    the injection chip — content tag, not operational signal.
- **Body prose** — read-only render of `lore.body`. **Truncates
  at ~10 visible lines** with `…` ellipsis; the foot link is the
  escalation path for full read. Empty body cannot occur (per
  [`world.md → Required body`](../world/world.md#required-body--creation--edit-invariant)).
- **Tags chip row** — read-only mirror of the Settings `tags`
  field.

What's not on lore peek:

- No `priority` — peek surfaces user-actionable signals, not
  internal retrieval scaffolding.
- No inline editing — peek-head's lead-character mutation is
  character-only and doesn't apply.
- No History — log access stays on the World panel.

Peek is read-mostly. The lead-character mutation above is the only
inline mutation surface (character-only; doesn't apply to lore or
other non-character kinds). Deep edits route to the row's panel,
World or Plot, via the foot link (`Open in World panel →` here).

### State-field composition — thread and happening peek

Threads and happenings have no World Overview to project; their
detail lives in the Plot panel. The peek body is a read-only
summary, top-down at 440px width:

- **Thread** — a chip row: the status chip, the
  [non-default `injection_mode` chip](../world/world.md#overview--glance-summary-read-mostly)
  (as on the entity and lore peeks) and the category chip when
  set; then the full description.
- **Happening** — a chip row: the when-marker (`entry #N`, the
  dangling state, or the free-text `temporal`, per
  [`plot.md → Happenings side`](../plot/plot.md#happenings-side)),
  `⊙` when common knowledge, and the category chip when set; then
  the full description; then a muted `N involved · N aware` line.
  A common-knowledge happening reads `Common knowledge` in place of
  the aware count: such a happening skips awareness rows, and any
  that survived a toggle don't apply, so a count would mislead.

Until the peek has read the branch's entries, an anchored
when-marker shows nothing, since it can't yet be told from a dangling
one (a `temporal` still shows). If that read fails, an anchored
happening without a `temporal` shows a warning chip,
`Couldn't read this branch's entries.`, in the marker's place; the
entries are read again when the next turn settles.

Nothing in either body is pressable. The foot link
`Open in Plot panel →` is the escalation, and the peek-head carries
no lead affordance.

## Mobile expression

Renders per the
[mobile foundations contracts](../../foundations/mobile/README.md).
Reader is a 2-pane surface that collapses to 1-pane on phone per
[`collapse.md → Reader / composer`](../../foundations/mobile/collapse.md#reader--composer-narrative--rail--narrative--rail-strip).
Tablet inherits desktop verbatim per
[navigation.md → Tablet](../../foundations/mobile/navigation.md#tablet-6401023-px);
the existing rail viewport-forced-collapse threshold (~900 px per
[State model](#state-model--manual--viewport-decoupled)) covers
phone-landscape and iPad-portrait, so iPad-portrait already gets
the strip-collapsed rail without a phone-specific rule. Phone-tier
specifics below.

- **Top-bar shape.** Slim single-row plus reader-only chip strip
  per
  [navigation.md → Phone top-bar](../../foundations/mobile/navigation.md#phone--640-px).
  Layout: `[←] [story-title…] [status-pill] [⛭] [⚲]`. Story title
  truncates with ellipsis; tap reveals the full title in a transient
  popover per
  [touch.md → Tap-to-tooltip on inert chrome text](../../foundations/mobile/touch.md#tap-to-tooltip-on-inert-chrome-text).
- **Reader chip strip (phone-only).** Below the top-bar:
  `[Chapter ▾] [<time chip>] [⎇N] ········· [☰ Browse]`.
  Horizontally scrollable when overflowing; ~16 px left padding
  doubles as iOS swipe-back safe zone per
  [touch.md → Chip-strip safe zone](../../foundations/mobile/touch.md#chip-strip-safe-zone).
  The Browse chip is **right-anchored** within the strip — it's
  an action affordance (opens the rail content as a Sheet), not a
  state chip; the visual separation telegraphs the difference.
- **Chapter chip popover** binds to **Sheet (medium, bottom)** on
  phone per
  [layout.md → Surface bindings](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces)
  — multi-row content (chapter list, progress bar, manage-chapters
  link) exceeds the tiny-popover threshold. `Close chapter manually`
  runs from the Sheet's dismiss, so the close modal never opens over
  the Sheet
  ([layout.md → Stacking](../../foundations/mobile/layout.md#stacking)).
- **Time chip popover** stays Popover all tiers — tiny content
  (era label and `Flip era…` action).
- **Branch chip popover** binds to **Sheet (short, bottom)** on
  phone; primitive specced in
  [branch-navigator → Mobile expression](./branch-navigator/branch-navigator.md#mobile-expression).
- **Status pill on phone** is icon-only while a run is active (the
  desktop label `reasoning…` doesn't fit narrow chrome), and a sticky
  error's text is short. Tap reveals current
  phase plus cancel in a Popover anchored to the pill per
  [touch.md → Status pill on phone](../../foundations/mobile/touch.md#status-pill-on-phone).
  Same cancel-pipeline flow as desktop.
- **Browse rail not visible in-place on phone.** Phone width is a
  strict subset of the existing viewport-forced-collapse threshold
  (~900 px), and the right-edge strip — a desktop-shaped folded-rail
  affordance — translates poorly to phone (right-edge trigger
  → bottom-anchored sheet creates a directional mismatch). On
  phone the rail column is hidden; **the `[☰ Browse]` chip in
  the chip strip is the trigger** — bottom-anchored chip opens
  the rail's content as a bottom Sheet. Tier-aware per
  [collapse.md → Reader / composer](../../foundations/mobile/collapse.md#reader--composer-narrative--rail--narrative--rail-strip):
  desktop / tablet keep the right-edge strip and expand the rail
  in place; **phone uses the chip and a Sheet (bottom, medium
  initial)**.
- **Browse chip classifier-awareness tint.** The chip background
  tints with `--recently-classified-bg` whenever any row across
  any rail-surfaceable category (characters, locations, items,
  factions, lore, threads, happenings) has classifier activity
  in the current fresh-or-fading window. Two-state decay mirrors
  the
  [row-tint rule](../../patterns/entity.md#recently-classified-row-accent):
  full strength on the turn of write, 50% strength on the
  following turn, gone after. Single aggregate signal — no
  per-kind disambiguation on phone (the chip is too small;
  per-kind discovery surfaces inside the rail-as-Sheet once the
  user taps in: each categories-level row carries its kind's
  aggregate tint, and list rows their own row tint). The chip's tap
  behavior, label, and the rail-as-Sheet flow are unchanged;
  tint is purely informational, no tooltip or long-press
  disclosure added.
- **Rail-as-sheet contents — three levels, one Sheet.** The
  sheet opens on the **list** level of the last category
  browsed (Characters the first time): a flex-start head of an
  icon-only `←` and the category name, then the rail's search,
  filter chips, row list and Import affordance. The `←` goes up
  to the **categories** level — the seven categories grouped
  World / Plot, one text row each, tinted by its kind's
  aggregate classifier signal (tint only, no counts), the
  current category marked; picking one returns to its list. The
  categories level stands in for the desktop category dropdown,
  which on phone presents as a bottom Sheet of its own. List and
  categories sit at the medium detent. Tap a row inside the
  sheet → sheet swaps to the **peek** level (height grows to
  tall ~85–95 % per the
  [Peek drawer mapping](../../foundations/mobile/layout.md#mapping--desktop-to-mobile)).
  Single sheet, content state-swap; not Sheet over Sheet (which
  is disallowed per
  [layout.md → Stacking](../../foundations/mobile/layout.md#stacking)).
  In peek state, the sheet head shows an **icon-only `←`** back
  affordance at the top-left — replaces the desktop `×` (which
  is desktop chrome; sheets dismiss via handle / backdrop, not
  an X). The arrow is the universal back affordance, no text
  label needed; the head uses flex-start so entity meta sits
  close after the arrow. Tap returns to the list level, where it
  was left: the list stays in place under the peek, so its scroll
  position holds. Peek's `Open in panel →` link dismisses the sheet and routes to
  World / Plot per the cross-surface nav model. Drag-down on the
  handle, or backdrop tap, dismisses the whole sheet from any
  level.
- **Peek-rail mutual exclusion** (per
  [Peek drawer — peek implies rail open](#peek-drawer--peek-implies-rail-open))
  holds on phone — peek is reachable only via row-tap inside the
  rail-as-sheet, never independently. The desktop "collapse
  closes peek" rule maps to "drag-down dismisses sheet
  regardless of state."
- **Composer keyboard handling.** `KeyboardInsetColumn` per
  [platform.md → Keyboard avoidance](../../foundations/mobile/platform.md#keyboard-avoidance)
  reserves the soft keyboard's height below narrative and composer. The
  narrative scroll view shrinks; latest entry stays at the top of
  the visible scroll region per the existing scroll-behavior
  rule. Composer textarea sits directly above the keyboard; send
  button and mode picker remain visible. Suggestion panel moves
  up with the composer (it's content, not chrome), and folds to its
  heading where the two
  [don't both fit](#next-turn-suggestions).
- **An entry's editor takes the composer's room.** The top bar, the
  suggestion panel, the composer and the keyboard leave a small phone's
  reader no height at all. So from the moment an
  [inline editor](#inline-edit-session) has focus under the soft
  keyboard, the suggestion panel and the composer take no room, on every
  phone. They return as that keyboard goes, by Back, Save, Cancel or
  otherwise, and not before: Save and Cancel close the editor first, and
  the two would flash above a keyboard on its way down. They stay
  mounted, so the draft, the mode and a ticked `Deep` are as they were.
  The composer's own focus never hides it, nor does a dialog's or a
  Sheet's field.
- **Per-entry action icons** stay always-visible-muted per the
  [icon-actions visibility rule](../../patterns/icon-actions.md#visibility--always-rendered-color-tiered-brighten-on-hover);
  no tier-specific change. Touch users see the icons at the muted
  default; taps trigger normally.
- **Modals stay Modal all tiers** — branch creation, rollback
  confirm, era flip, chapter close. Per the layout binding table.
- **Stack-aware Return.** The chrome `←`, Android `BackHandler`,
  and iOS swipe-back all bind to stack-aware Return per
  [navigation.md → Stack-aware Return on mobile](../../foundations/mobile/navigation.md#stack-aware-return-on-mobile).
  Empty-stack-confirm is Android-relevant primarily per
  [platform.md → OS back integration](../../foundations/mobile/platform.md#os-back-integration).
- **Safe areas.** Top-bar honors `insets.top`; composer and send
  button area honor `insets.bottom`; narrative scroll extends
  edge-to-edge but its visible end-of-scroll respects the bottom
  inset per
  [platform.md → Safe areas](../../foundations/mobile/platform.md#safe-areas).

## Screen-specific notes

- Title max-width capped at 320px with ellipsis + tooltip; keeps long
  titles from blowing out the header.
- Progress strip is **always visible**, color-graded by threshold.
- Suggestions panel appears between entries and composer (below the
  last entry, above the composer).
- Clicking a suggestion fills composer text + sets mode=`Free`.
- Entry hover reveals per-entry action icons at full opacity (they
  exist at 55% by default).
- Chapter break inline separators are minimalist: a thin rule, the
  next chapter's label, the time at close.
- Per-chapter in-world time shows as a range in the popover (closed
  chapters) or "since <time>" (current chapter).
