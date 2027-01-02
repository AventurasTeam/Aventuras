# Chapter Timeline

**Wireframe:** [`chapter-timeline.html`](./chapter-timeline.html) — interactive

The dedicated chapter management surface. Reached from the reader's
top-bar chapter popover via the `Manage chapters →` link, and from
the Actions menu's `Open Chapter Timeline` (`GO TO`) anywhere in the
story.

The reader's chapter popover handles **glance + jump + simple
close**. This screen handles everything richer: viewing the
LLM-generated metadata (summary, theme, keywords), editing it,
closing the current chapter with explicit end-entry picking, and
re-running or deleting the latest chapter's close.

Cross-cutting principles that govern this screen are in
[principles.md](../../principles.md). Relevant sections:

- [Save-session pattern](../../patterns/save-sessions.md) — per-card
  edit session, navigate-away guard fires when expanding another
  card with unsaved changes.
- [Icon-actions pattern](../../patterns/icon-actions.md) — for
  per-row edit affordances.
- [Edit restrictions during in-flight generation](../../principles.md#edit-restrictions-during-in-flight-generation) —
  while a generation pipeline is in flight, an expanded card's fields
  and Save, `Regenerate summary`, `Re-run close…`, `Delete…`,
  `Close chapter…` and the review window's `Re-run…` disable with the
  principle's tooltip. `Discard`, `Jump to chapter →`, `Review changes`
  and expanding or collapsing a card stay live: a draft can always be
  thrown away, and navigation and reads aren't gated. The chapter-close
  and chapter-summary-regeneration pipelines surface the banner
  affordance specified in the principle.
- [Actions menu (contextual zone)](../../patterns/actions-menu.md#contextual-zone) —
  the zone is empty here. `Close chapter…` is a `STORY TOOLS` entry
  on every in-story surface of the open story, and a card's
  `Jump to chapter →` is the chapter jump.

## Layout

```
┌────────────────────────────────────────────────────────────┐
│ [←] Aria's Descent / Chapters             [status]  [⛭][⚲] │ ← top bar
│ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░░░░░ │ ← chapter token-progress strip
├────────────────────────────────────────────────────────────┤
│ Chapters · 4 closed + 1 in progress                        │
│                                                            │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Chapter 1 — The Tavern Encounter                   ▸ │  │ ← collapsed card
│  │ Day 1 · 8.4k tok · arrival, mystery                  │  │
│  └──────────────────────────────────────────────────────┘  │
│                                                            │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Chapter 2 — The Trail North                        ▾ │  │ ← expanded card
│  │ Day 2 → Day 3 · 12.1k tok · travel, conflict         │  │
│  │ ────                                                 │  │
│  │ Title:    [The Trail North           ]               │  │
│  │ Theme:    [travel, conflict          ]               │  │
│  │ Summary:  [textarea, 4–6 rows        ]               │  │
│  │ Keywords: [chip] [chip] [chip] +                     │  │
│  │                                                      │  │
│  │ [Jump to chapter →]  [Regenerate summary]            │  │
│  │ ┌─ save bar (when dirty; tablet and desktop) ──────┐ │  │
│  │ │ 2 unsaved changes      [Discard]  [Save ⌘S]      │ │  │
│  │ └──────────────────────────────────────────────────┘ │  │
│  └──────────────────────────────────────────────────────┘  │
│                                                            │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Chapter 3 — The Warden's Bargain                   ▸ │  │
│  │ Day 4 → Day 6 · 16k tok · betrayal, oath             │  │
│  └──────────────────────────────────────────────────────┘  │
│                                                            │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Chapter 4 — Across the Pass                        ▸ │  │
│  │ Day 7 → Day 8 · 11.2k tok · escape, refuge           │  │
│  └──────────────────────────────────────────────────────┘  │
│                                                            │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ In progress · since Day 9                            │  │ ← specialized card
│  │ 14,200 / 24,000 tok  ▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░        │  │
│  │ Summary, theme, and keywords generate on close.      │  │
│  │                                                      │  │
│  │ [Close chapter…]                                     │  │
│  └──────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────┘
```

Vertical timeline of cards stacked top-to-bottom, ordered by
`sequence_number` ascending. The in-progress chapter renders as a
specialized last card (no DB row exists for it yet — see
[data-model → Chapters / memory system](../../../data-model.md#chapters--memory-system)).

## Per-chapter card

### Collapsed state

Default state for non-active cards. Single row showing:

- **Number + title** — `Chapter <N> — <title>` with a `▸`
  expand-disclosure on the right.
- **Compact metadata line** — `<time range> · <token count> · <theme>`,
  with the token count compact (`12.4k tok`). Theme renders as plain
  text, comma-separated; not chips. A part with nothing to show drops
  with its separator: no time range, or a blank theme.

Click anywhere on the card body → expand. Same row click on an
already-expanded card → collapse.

### Expanded state

The full editor. **One card expanded at a time** — expanding
another card with the current one dirty fires the
[navigate-away guard](../../patterns/save-sessions.md#navigate-away-guard--global-intercept)
(Save / Discard / Cancel), and so do collapsing the dirty card,
`Regenerate summary`, `Re-run close…` / Review's `Re-run…`, and
`Delete…`, since unsaved edits must settle before a delete removes the
chapter, a re-run forks off it, or a summary regeneration overwrites
those fields.

Editable fields (zod-validated; types per
[data-model → chapters](../../../data-model.md)):

- **Title** (`title`) — single-line text input. Can't be blank.
- **Theme** (`theme`) — single-line text input. Free-form short
  thematic tag. May be blank, which drops it from the collapsed line.
- **Summary** (`summary`) — multi-line textarea, 4–6 visible rows.
  This is the load-bearing field; gets the most space. Can't be
  blank.
- **Keywords** (`keywords`) — chip editor. Add new chip via inline
  input; remove via per-chip `×`. Keywords drive retrieval / LLM
  injection per the data-model. Each saves cleaned (whitespace
  runs collapsed to one space, trimmed, NFC), a blank one drops, and one
  that differs from another only in case, spacing or Unicode form saves
  once, its first spelling kept. A stored pair like that stays until
  the keywords themselves are edited, and dropping one of the two is an
  edit.

Read-only context shown alongside (not part of the form):

- **Time range** — `<first> → <last>`, each formatted via the active
  calendar formatter. One label when the two read the same; none when
  the chapter has no world time or the format misses.
- **Token count** — `token_count` in full (`12,140 tok`), the
  chapter's size when it closed. A later edit in the chapter leaves
  it.
- **Closed at** — wall-clock `closed_at` with its date and year
  (`closed 22 Apr 2026, 14:18`), muted small.
- **Entry range** — `start_entry_id` → `end_entry_id`, displayed as
  entry numbers (e.g. `entries 12–34`; a single-entry chapter reads
  `entry 12`). Absent while entry positions can't be read; nothing
  else waits on them.

### Per-card actions

Buttons in a row beneath the form, before the card's save bar on
tablet and desktop, five on the latest chapter's card and three on
the others:

- **Jump to chapter →** — routes back to the reader scrolled to the
  chapter's start entry. No state mutation.
- **Regenerate summary** — re-runs only the LLM metadata-generation
  step (title / summary / theme / keywords) on the chapter's existing
  range via `chapter-summary-regen`. Available on every closed chapter
  card, disabled while a generation pipeline is in flight or the branch
  is held until restart; lore work stays
  [`Re-run close…`](#re-run-a-close)'s. Opens the
  [regenerate summary confirm](#regenerate-summary).
- **Review changes** — opens the [review window](#review-window) for
  this chapter's close. Hidden on a chapter no close wrote.
- **Re-run close…** — on the latest chapter's card only, hidden on a
  chapter no close wrote, and disabled while a close is owed, with the
  tooltip `Close the open chapter first.` Opens the
  [re-run confirm](#re-run-a-close).
- **Delete…** — destructive, on the latest chapter's card only. Opens
  the [delete confirm](#delete-a-chapter). It undoes what the close did
  and leaves the chapter's entries in place. Removing entries is
  [rollback](../reader-composer/rollback-confirm/rollback-confirm.md)'s
  job, from the reader.

Only one of these confirms, the review window and the
[chapter-close modal](#chapter-close-modal) is up at a time. Pressing
another closes the one before it, and a delete whose preview is still
being read then opens nothing. While a re-run's request is held, its
confirm still loading or open, the other presses open nothing.

### Save session — per card

Each card is its own
[save session](../../patterns/save-sessions.md). First field edit
opens the session and the save bar appears (`Discard` / `Save` per
the pattern). Save commits all session changes under one
`action_id`; CTRL-Z in the reader reverses the entire edit.

Where the bar sits depends on the tier. On tablet and desktop it's at
the expanded card's bottom edge: each chapter is a self-contained
edit surface, so the bar belongs with the card it applies to. On
phone it sits at the surface's bottom edge, below the card list and
outside its scroller, and rides above the soft keyboard per
[`touch.md → Save bar on phone`](../../foundations/mobile/touch.md#save-bar-on-phone):
a bar inside the scrolling list can't ride the keyboard. On desktop,
at either placement, Cmd/Ctrl-S saves the dirty card while the
Timeline is focused, so a user who scrolls away from it needn't
scroll back to commit.

### Delete a chapter

Deleting a chapter undoes its close, for the latest chapter only
([`chapter-close.md → Deleting a chapter`](../../../memory/chapter-close.md#deleting-a-chapter)).
An [AlertDialog](../../patterns/alert-dialog.md), disabled while a
generation pipeline is in flight:

```
┌──── Delete chapter 5? ───────────────────────────┐
│                                                  │
│  This undoes what the chapter's close did.       │
│  Its entries stay.                               │
│                                                  │
│  • 2 lore rows removed, your edits included      │
│  • 31 other changes reversed                     │
│  • 14 turns since stay as written, and can still │
│    reflect what it added.                        │
│                                                  │
│  A close runs again before your next turn.       │
│  Removing only the divider closes the same       │
│  prose again, on top of the kept work.           │
│                                                  │
│  **This cannot be undone.**                      │
│                                                  │
│  [ Cancel ]  [ Remove divider only ]             │
│                          [ Delete chapter ]      │
└──────────────────────────────────────────────────┘
```

- **Counts.** Rows the close created that still stand, then the other
  changes it made.
  A change a later write replaced in every field, list term and count
  isn't counted, since the delete leaves that later value standing.
  Each count line is omitted at zero, since a close can land with no
  writes. A later turn's own undo then restores what preceded the close,
  not the close's value
  ([`chapter-close.md → Deleting a chapter`](../../../memory/chapter-close.md#deleting-a-chapter)).
- **The line after the list** reads the open region as the delete would
  leave it:
  - with a manual close pending, or auto-close on and the region at the
    threshold, the line above;
  - with auto-close on and the region under the threshold,
    `A close waits until the chapter grows past the threshold.`;
  - with auto-close off, `The chapter stays open until you close it.`
- **`Remove divider only`** keeps everything else the close did and takes
  only the chapter and its review. When a close runs before the next
  turn, one more line follows the line above:
  `Removing only the divider closes the same prose again, on top of the kept work.`
- **If a close landed while the confirm was open,** this is no longer the
  latest chapter, and the delete is refused with a toast.
- **The open confirm re-reads its preview** each time a run settles
  under it. A re-read the delete refuses closes the confirm with that
  refusal's toast; one that fails keeps the preview on screen.
- **Leaving the Timeline closes the confirm,** and a preview still being
  read when it goes opens nothing.
- **A delete that lands but leaves the screen stale** re-reads the
  branch. If that fails too, a toast says so:
  `The chapter was deleted, but the Timeline couldn't refresh. Reopen the story.`

The reader beneath stays where it is, and the chapter's inline break
goes.

### Re-run a close

Runs the latest chapter's lore work again, and CTRL-Z after it brings
the close back, until a turn, an edit or a rollback comes between
([`chapter-close.md → Re-running a close`](../../../memory/chapter-close.md#re-running-a-close)).
Opened from the card's `Re-run close…` or the review window's
`Re-run…`, both disabled while a close is owed and gated through the
screen's save-session guard (the Timeline's, from the card) before
opening the confirm (matching
`Delete…`, so unsaved card edits settle before preview counts are read
and never stack a dialog on top of the confirm). An
[AlertDialog](../../patterns/alert-dialog.md), disabled while a
generation pipeline is in flight:

```
┌──── Re-run chapter 5's close? ───────────────────┐
│                                                  │
│  This reverses what the close did to the world   │
│  and runs it again on <model>. The chapter, its  │
│  title and summary stay.                         │
│                                                  │
│  • 2 lore rows removed, your edits included      │
│  • 31 other changes reversed                     │
│                                                  │
│  3 turns followed this close:                    │
│  • 6 entries (91–96)                             │
│  • 12 world-state changes                        │
│                                                  │
│  Re-run on new branch keeps them on <branch> and │
│  branches from entry 90 as "Ch. 5 re-run".       │
│  Roll back & re-run removes them for good, even  │
│  if the re-run fails or you cancel it.           │
│                                                  │
│  A close is the costliest call the app makes:    │
│  this one reads 24,310 tokens of story.          │
│                                                  │
│  You can bring this close back from the reader's │
│  menu, or with Cmd/Ctrl-Z, until your next turn, │
│  edit or rollback.                               │
│                                                  │
│  [ Cancel ]  [ Roll back & re-run ]              │
│                       [ Re-run on new branch ]   │
└──────────────────────────────────────────────────┘
```

- **Counts** read as [the delete's](#delete-a-chapter), taken as after
  the rollback shortcut when turns followed. When the close
  changed nothing in the world, the list is one line,
  `The close changed nothing in the world.`
- **Zero turns vs. turns followed.** When no turns followed the close,
  the turns-followed block is omitted and the footer is two buttons:
  `Cancel` and `Re-run close` (primary, not destructive, since CTRL-Z
  reverses the re-run while it is the latest action). When turns
  followed, the block counts them as the
  [rollback confirm](../reader-composer/rollback-confirm/rollback-confirm.md#counts)
  does, names the fork point (`position(N)`, the entry immediately
  before the counted range) and auto-name `"Ch. <seq> re-run"`, and the
  footer expands to three buttons (the same deliberate departure from
  [`alert-dialog.md`](../../patterns/alert-dialog.md) as
  [Delete a chapter](#delete-a-chapter)): `Cancel`, `Roll back & re-run`
  (destructive — those turns go for good even on cancel or failure, and
  CTRL-Z brings the close back, not the turns), and
  `Re-run on new branch` (primary — keeps the turns on the current
  branch and runs the re-run on the new fork). All buttons disable while
  the rollback or fork is committing, and while the fork runs a desktop
  Back (the mouse's Back button) does nothing, as on the
  [branch creation modal](../reader-composer/branch-navigator/branch-navigator.md#branch-creation--modal).
- **After `Re-run on new branch`.** Closes the review window (if opened
  from it) and navigates to `reader-composer/[newBranchId]`, replacing
  the in-story stack so `← Back` returns to the Story List rather than
  the parent branch's reader. On the new branch's reader, the top-bar
  branch chip appears or increments (`⎇ N+1`), the view sits at entry
  `N`, `MemoryRunBanner` shows live re-run progress, and an info toast
  confirms:
  `Branched "Ch. <seq> re-run" from entry <pos> — re-running chapter <seq>'s close.`
  If the fork commits and starting the re-run fails unexpectedly, the
  reader still opens on the new branch with a warning toast:
  `Branched "Ch. <seq> re-run" from entry <pos>, but couldn't start the re-run. Retry from Chapter Timeline.`
  If the fork commits but the story's screens can't be replaced (an
  inline editor on a screen the replace would remove that must be asked
  before it leaves: one with unsaved changes, or on native any open one),
  `stories.current_branch_id` goes back to the parent, so the pointer
  and the screen still agree: the confirm closes, the new
  branch stays, nothing starts, and a warning toast reads
  `Branched "Ch. <seq> re-run" from entry <pos>, but couldn't open it. Switch to it, then retry from Chapter Timeline.`
  The same toast shows, with the confirm closed and nothing started,
  when the story was closed or another branch opened before the new
  branch could be shown.
  If the re-run is cancelled or fails mid-run, the new branch stays at
  entry `N` with its copied prior close restored.
- **Cost.** The framing names the model the re-run uses, and the line
  after the list the chapter's token count. No money estimate: the app
  holds no pricing.
- **Counts stay true while it is open,** as the rollback modal's do
  ([`rollback-confirm.md → Counts`](../reader-composer/rollback-confirm/rollback-confirm.md#counts)):
  they recount as runs settle, and the start refuses `counts-changed`
  with the fresh counts. If a close landed while it was open, the re-run
  is refused with a toast, as the delete is. Every refusal comes before
  the turns go or any branch is created, a catch-up pass's settings
  included: when the chapter's end is still unprocessed, a failing
  memory-pass setting refuses with that pass's settings copy. A branch
  held until a restart, after a re-run's undo failed, refuses with the
  restart line its disabled actions show
  ([`principles.md → Affordance loci`](../../principles.md#affordance-loci)).
  `Re-run on new branch` also refuses when the copy would carry memory
  work that never finished, with
  `Memory work on this branch never finished, so it can't branch here yet. Restart the app, then try again.`
  If the rollback lands but the
  screens can't follow it, the branch reloads and the confirm closes
  with the start-failed toast, or asks to reopen the story if the reload
  fails too.

While it runs, the reader's banner shows a close's progress, and its
commit banner and toasts are
[`reader-composer.md → During a memory update`](../reader-composer/reader-composer.md#during-a-memory-update)'s.

### Regenerate summary

Reads any closed chapter on the branch again and writes it a new
`title`, `summary`, `theme` and `keywords`, without touching lore, world
state, or `close_report`
([`chapter-close.md → Regenerating a chapter summary`](../../../memory/chapter-close.md#regenerating-a-chapter-summary)).
Gated through the Timeline's save-session guard before opening the
confirm: choosing `Save` commits the dirty draft as its own `user_edit`
delta before regeneration overwrites it (so CTRL-Z restores the user's
edited version), `Discard` drops the draft and opens the confirm, and
`Cancel` stays on the card. An
[AlertDialog](../../patterns/alert-dialog.md), disabled while a
generation pipeline is in flight:

```
┌──── Regenerate chapter 2's summary? ─────────────┐
│                                                  │
│  <model> reads chapter 2 again (12,140 tok) and  │
│  writes a new title, summary, theme and          │
│  keywords. They replace the current ones, your   │
│  edits included.                                 │
│                                                  │
│  Lore and world state aren't changed. You can    │
│  undo this from the reader's menu, or with       │
│  Cmd/Ctrl-Z.                                     │
│                                                  │
│                       [ Cancel ]  [ Regenerate ] │
└──────────────────────────────────────────────────┘
```

- **Buttons & model line.** `Cancel` (secondary) and `Regenerate`
  (primary, not destructive — reversible via CTRL-Z in the reader). Esc
  cancels. The framing names the resolved `lore-mgmt` model (`The AI`
  when unresolved, letting confirm surface the pre-flight failure toast)
  and the chapter's token count. The undo sentence is the one
  [World's delete](../world/world.md#delete) shows.
- **Live gating.** `Regenerate` disables with the gate's tooltip if a
  run starts while the confirm is open; leaving the Timeline closes the
  confirm; pressing `Regenerate` closes the confirm immediately and
  starts the `chapter-summary-regen` pipeline.
- **In-flight chrome (`pill-and-banner`).** The top-bar status pill
  shows `regenerating summary…` (`Cancel summary regeneration`), and the
  universal in-story banner shows
  `Regenerating chapter <N> summary… [Cancel]` — or for multi-part
  chapters, `Regenerating chapter <N> summary: part <k> of <M>… [Cancel]`
  and `Regenerating chapter <N> summary: merging parts… [Cancel]`. The
  banner dismisses immediately when the run ends (no `[Review]` done
  state; any prior close's done banner underneath returns).
- **Live card refresh.** Because the card is clean at start and locked
  during the run, committing the new metadata updates the expanded
  card's fields in place without collapsing or marking it dirty. If the
  user navigated to another in-story surface mid-run, the run still
  completes and posts its toast there.
- **Outcomes & toasts.** Each end shows as a
  [toast](../../patterns/toast.md). The run never writes a reader system
  entry and never defers work to the next turn:
  - **Pre-flight failure** — starts nothing, owes nothing; error toast
    naming the `lore-mgmt` config issue.
  - **Refused or failed start** — nothing starts; error toast:
    `Unavailable while generating.` while another run, a pending turn or
    a reversal holds the story, the restart line on a branch held until a
    restart
    ([`principles.md → Affordance loci`](../../principles.md#affordance-loci)),
    else `Couldn't start the summary regeneration.`
  - **Commit (updated)** — success toast:
    `Chapter <N> summary regenerated.`
  - **Commit (unchanged)** — no delta emitted; info toast:
    `Chapter <N> summary unchanged.`
  - **Cancel** — aborts and reverse-replays any uncommitted deltas; info
    toast: `Summary regeneration cancelled. Chapter <N> is as it was.`
    (a Cancel that lands once the write has begun stops nothing, and the
    commit's own toast shows instead).
  - **Mid-run failure** — reverse-replays any partial writes; warning
    toast: `Couldn't regenerate chapter <N>'s summary.` with the failure
    reason when it has words. A cut-off reply names the limit that
    stopped it and, for a max output,
    [whose setting it is](../../../generation-pipeline.md#cut-off-replies),
    the lore management profile's or the story override's. A prompt over
    the window names its estimate and the window, or says that the
    provider rejected it. A timeout reads
    `the provider didn't answer in time`. Any other reason is the error's
    first line, cut at 240 characters. A close re-run's failed toast words
    its reason the same way. A config issue that shows only once the run
    has started warns with the pre-flight's line instead.

## In-progress chapter card

The current open region renders as a specialized last card. No DB
row exists for it (per data-model: chapters are persisted only on
close), so most fields are placeholders.

Rendered:

- **Title row** — `In progress · since <start time>`, the open
  region's first world time, or `In progress` alone when it has none.
  No chapter number (the next number lands at close) and no title
  placeholder.
- **Token progress** — `<current> / <threshold> tok` in full numbers
  (`14,200 / 24,000 tok`, as the popover's label reads) plus a thin
  progress bar. Color-graded per the same thresholds the reader's
  top-strip uses (per
  [reader-composer → Top-bar chapter navigation](../reader-composer/reader-composer.md#top-bar--chapter-navigation)):
  green < 80%, yellow 80–90%, red ≥ 90%.
- **Ready to close** — with auto-close off, once the count reaches the
  threshold and the region holds a reply to end on, the counts line
  adds `Ready to close` after a `·`
  ([`chapter-close.md → Manual user-triggered close`](../../../memory/chapter-close.md#manual-user-triggered-close)).
- **Summary placeholder** — italic muted
  `Summary, theme, and keywords generate on close.`
- **Action: Close chapter…** — primary button. Opens the
  [chapter-close modal](#chapter-close-modal) below. Disabled while a
  generation pipeline is in flight, with the principle's tooltip,
  the same rule as
  [branch-navigator → during generation](../reader-composer/branch-navigator/branch-navigator.md#during-generation--switch--delete--create-blocked),
  and while the region holds no reply to end on, with that reason. On
  native a disabled button's reason shows as a muted line under it.

The card is not expandable / editable — there's nothing to edit
yet. A close that lands while the Timeline is open adds the new
chapter's card above it, and that card expands by itself so the user
can review (and edit, if they want to override) the LLM-generated
metadata. It expands once no run is in flight, so not while the run
that wrote it can still be cancelled, and only while no card is dirty,
so it never raises the navigate-away guard: over a dirty card it stays
collapsed, and doesn't open later when that card is saved. A story's
first chapter, landing under an empty Timeline, expands the same way,
and so does a re-close at an old number. Chapters already there when
the Timeline opens never expand, except the chapter a running close is
writing, which expands when the run ends like any fresh close.

## Chapter-close modal

Triggered from four places: the Actions menu's `Close chapter…`, a
`STORY TOOLS` entry on every in-story surface of the open story; this
screen's in-progress card's `Close chapter…`; the reader's chapter popover
`Close chapter manually`; and an AI entry's `Close chapter here` in the
reader, which opens it with that entry picked as the end. Same modal,
same shape — uniform UX. A trigger on a surface with a dirty draft
raises the
[navigate-away guard](../../patterns/save-sessions.md#navigate-away-guard--global-intercept)
first, since a Save after the close would write the draft over it.

```
┌──── Close current chapter? ──────────────────── × ─┐
│                                                      │
│  Closes the open chapter from entry #89 through      │
│  your chosen end entry. The AI generates title,      │
│  summary, theme, and keywords; lore management       │
│  runs as part of the close.                          │
│                                                      │
│  ── Start of chapter ──                              │
│  ┌────────────────────────────────────────────────┐ │
│  │ entry #89 [Chapter 4 ended here] "Aria sets…"  │ │
│  │                                Day 7 · 06:42   │ │
│  └────────────────────────────────────────────────┘ │
│                                                      │
│  ── End of chapter ── (picker trigger, click to open)│
│  ┌────────────────────────────────────────────────┐ │
│  │ entry #102 [latest] "She stops at the thresho…"│ │
│  │                              Day 9 · 22:18  ▾  │ │
│  └────────────────────────────────────────────────┘ │
│                                                      │
│  14,200 tokens in range                              │
│                                                      │
│                [ Cancel ]  [ Close chapter ]         │
└──────────────────────────────────────────────────────┘
```

- **Width** ~480px. Centered. Backdrop dim.
- **Title** — `Close current chapter?` Entry-agnostic on purpose:
  the user picks the end entry inside the modal, so naming a
  specific entry up front would be presumptuous of the default.
- **Body** — one-sentence framing + start-entry row + end-entry
  picker + live token count.
- **Foot** — `Cancel` (secondary) + `Close chapter` (primary, ink —
  this is constructive, not destructive). Esc and click-outside
  cancel. `Close chapter` is disabled with the gate's reason while a
  run holds it; its press closes the modal at once, since the close
  runs under the memory-run banner, and pre-flights the close per
  [`chapter-close.md → Manual user-triggered close`](../../../memory/chapter-close.md#manual-user-triggered-close).

### Entry-row anatomy (start row + picker trigger)

Both the start-of-chapter row and the **picker trigger** (the
always-visible button representing the current end pick) use the
same shape: one line on tablet and desktop, two lines on phone.

```
[entry-num] [optional tag] [snippet — truncates with …]    [time]  [▾]
```

On phone the same fields stack, so the tag and the snippet each keep
a readable width:

```
[entry-num] [optional tag]                                      [▾]
[snippet — truncates with …]                               [time]
```

Fields, left-to-right:

- **Number** — `entry #<N>` in muted monospace.
- **Optional tag** — small chip-style label when applicable
  (`Chapter <N> ended here` on the start row; `latest` on the
  picker trigger when the latest reply is selected).
- **Snippet** — first ~80 chars of `story_entries.content`,
  italicized. Single line; trailing ellipsis when truncated. On
  phone it takes the second line, beside the time.
- **Time** — right-aligned. Formatted via the active calendar
  formatter (same formatter the reader's time chip uses).
- **Chevron** — picker trigger only. Rotates 180° when the panel
  is open. On phone it sits at the right of the first line.

Both rows render with the same border + padding so the start row
and picker trigger read as visually paired cards (start above,
end below).

### End-entry picker — dropdown panel

Default selection: the latest reply in the open region. A chapter ends
only on an `ai_reply`
([`chapter-close.md → Phase 1`](../../../memory/chapter-close.md#phase-1--boundary-selection)),
so the picker offers only replies.

Clicking the picker trigger opens a dropdown panel **in-flow**
below it (the modal grows vertically; panel is scrollable when
more replies exist than fit in ~320px). Replies are listed
newest-first, back to the start of the open region.

Each dropdown item is a **two-line layout** (richer preview than
the single-line trigger):

```
entry-num [optional tag]                                [time]
"snippet wrapping to two lines via line-clamp; longer than the
trigger's single-line truncation; …"
```

- **Head row** — entry-num, optional tag, time right-aligned.
- **Snippet row** — same first ~80 chars of entry content,
  rendered with `line-clamp: 2` so up to two visual lines show
  before truncation. Gives the user a real read of each option,
  not a single-line tease.

The currently-selected row carries a subtle background tint, where a
dropdown's or a searchable list's carries a check. No `✓` glyph is
needed here because the picker trigger directly
above the panel already shows the current selection in full — the
dropdown is for _changing_ the selection, not re-confirming it.

Picking an entry:

1. Updates the trigger's snippet / number / tag / time.
2. Updates the modal's `tokens in range` line (live count for
   the new range).
3. Collapses the panel.

Why an explicit picker (vs a `close at latest` button): manual
chapter close is exactly the place users want to choose a natural
ending point (per
[data-model → Chapters / memory system](../../../data-model.md#chapters--memory-system):
"User can also manually trigger chapter-create at any time,
picking the ending reply explicitly"). Latest-by-default covers
the common case; the picker covers the rest, and the
snippet + time are what make picking meaningful instead of
guesswork on bare numbers.

### Snippet origin

Snippet is the **first ~80 chars of `story_entries.content`** in
all surfaces (start row, picker trigger, dropdown items). One rule
across the modal — no end-of-entry / mid-entry variants. Same rule
also applies to the
[rollback-confirm modal's affected-entries display](../reader-composer/rollback-confirm/rollback-confirm.md).
The reader has the full text if a user wants more context; the
modals are scanning surfaces, not reading surfaces.

### Why a single shared modal

Every trigger wants the same close flow. A shared modal:

- Keeps the start/end picker UX uniform regardless of trigger.
- Avoids drifting wording between confirmation surfaces.
- Mirrors the
  [save-sessions navigate-away guard](../../patterns/save-sessions.md#navigate-away-guard--global-intercept)
  precedent — same modal, same copy across surfaces.

## Review window

What a chapter close changed, opened from the `Review` on the close's
[commit banner](../../principles.md#affordance-loci) or a card's
`Review changes`. It doesn't open by itself: a close ends while the user
reads, and a window would interrupt that. A
[Modal](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces),
a Sheet at phone width, read-only, and available for as long as the
close stands.

```
┌── Review — Chapter 5: The Tithe of Hours ─────── × ─┐
│                                                     │
│  ⚠ Stopped early                                    │
│    Identity, part 2 — reached its step limit        │
│                                                     │
│  ▸ Not applied (3)                                  │
│                                                     │
│  LORE                                               │
│  create · The Tithe of Hours                        │
│     Every adult owes the temple one hour a year.    │
│     Sael explains the tithe. entry 112 →            │
│                                                     │
│  CHARACTERS AND FACTIONS                            │
│  update · Kael · voice                              │
│     wry, joking → short, flat sentences             │
│     He stops joking after Oss. entry 118 →          │
│                                                     │
│                              [ Re-run… ]  [ Done ]  │
└─────────────────────────────────────────────────────┘
```

- **Stopped early** comes first when a task stopped, naming the task, the
  part and why: its step limit, the window, or a reply cut off or filtered twice. The
  work is partial, so it isn't folded away. The note that no task called
  a tool sits here too.
- **Not applied** is a collapsed
  [Accordion](../../patterns/accordion.md): each write that was refused
  or skipped with its proposed value and reason, such as the lore cap or
  a field the user changed. A write the same task later landed on that
  field, or a duplicate flag or merge it later landed over the same rows,
  is left out, being a slip the model corrected
  ([`chapter-close.md → Review`](../../../memory/chapter-close.md#review)).
  A call that landed in part appears under both.
- **Changes** are grouped by area (Lore, Characters and factions, Places
  and items, Threads, Happenings, Awareness), one
  [DeltaLogRow](../../patterns/delta-log-row.md) per change, with the
  write's `why` and a link to the cited entry under it. The old value
  comes from the delta and the new one from the report, cut to a bound.
  `chapter_id` stamps, `retrieval_count` resets and stackable
  normalization stay out as noise, as does a write that restated a value.
- **Pressing a row** opens it in World or Plot, where any edit is an
  ordinary user edit that user precedence protects from then on. A merged
  happening's row opens the one that survived, and a row since deleted
  doesn't press. A Not applied row presses the same way, to the row it
  names or a refused merge's kept row, so the proposed value can be
  applied by hand; a refused create names no row and doesn't press. The
  window closes first, then the screen's unsaved-changes guard runs
  before the route moves.
- **No per-change revert.** Reverting a merge or a delete isn't simple,
  and the old value is on screen. CTRL-Z undoes the whole close while it
  is the latest action, or after a re-run brings back the close it
  replaced, and [`Delete…`](#delete-a-chapter) after that.
- **`Re-run…`** in the footer, on the latest chapter's window, disabled
  while a run is in flight or a close is owed, with the card's tooltips,
  closes the window first, runs the screen's unsaved-changes guard, then
  opens the [re-run confirm](#re-run-a-close) alone, so no dialog sits
  over the window. The confirm's `Cancel` reopens the review, as does a
  preview read that refuses or fails before the confirm shows; the
  guard's Cancel, confirming, a refused re-read and a dropped request
  leave it closed. A second press during the window's exit does nothing,
  as a row's does. While the re-run's request is held, its confirm still
  loading or open, a `Review` from a card or the commit banner opens
  nothing, and neither do [the other presses](#per-card-actions), so the
  confirm never stacks over the window.
- **After a re-run** the window shows the re-run's report, its changes
  against the chapter before any close, as a close's are.
- **If the close reverses while the window is open,** the window closes,
  since its chapter is gone. The commit banner's done state goes with
  the chapter, so its `Review` never opens one that's gone. A re-run's
  commit, or its undo, closes it too: its report is replaced.

## Empty state

When the story has no closed chapters yet (entries 1..N all in the
open region), only the in-progress card renders. Header reads
`Chapters · 0 closed + 1 in progress`. The card itself works
normally — `Close chapter…` opens the modal with `Start: entry #1`
fixed.

## Top-bar

Standard in-story chrome per
[principles → Top-bar design rule](../../principles.md#top-bar-design-rule).
Breadcrumb: `<story-title> / Chapters`. Reader-only chrome (chapter
chip ▾, time chip, branch chip) is absent — Chapter Timeline is
already the chapter management surface, so the chapter chip in
particular would be redundant.

## Mobile expression

Single-pane card list — no master-detail collapse applies per
[`mobile/collapse.md → Single-pane surfaces`](../../foundations/mobile/collapse.md#single-pane-surfaces--no-collapse).
Phone reflows naturally: card padding compresses, per-card action
row wraps, chapter-close modal stays Modal at every tier with the
end-entry picker in-flow inside it.

- **Top-bar shape on phone** per
  [`mobile/navigation.md → Phone`](../../foundations/mobile/navigation.md#phone--640-px):
  slim single-row `[←] [<title> / Chapters] [pill] [⛭] [⚲]`.
  Reader-only chips (chapter, time, branch) absent — chapter-timeline
  is itself the chapter management surface, so the chapter chip
  would be redundant per the existing top-bar note.
- **Card list** stacks vertically as on desktop. Card padding
  compresses on phone (~12 px side-padding instead of desktop's
  20 px); collapsed-card metadata line
  (`<time range> · <token count> · <theme>`) wraps when content
  exceeds the line.
- **Per-card action row** collapses on phone to one primary button
  plus a `⋯` overflow trigger. `[Jump to chapter →]` keeps its full
  label as the primary affordance (navigation, non-destructive,
  most-used). `Regenerate summary`, `Review changes` and, on the latest
  chapter's card, `Re-run close…` and `Delete…` tuck behind the `⋯` chip, which opens a Sheet (short) on phone per
  [`mobile/layout.md → Surface bindings`](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces).
  Same pattern as the
  [World detail-head's `⋯` overflow menu](../world/world.md#detail-head-structure);
  an action that confirms closes the Sheet and opens its confirm over it
  as it slides out, a centered modal at every tier
  ([`alert-dialog.md → Modal-on-every-tier`](../../patterns/alert-dialog.md#modal-on-every-tier));
  `Review changes`, a Sheet itself, waits until the menu's has gone.
  Desktop and tablet keep every button inline (the row fits naturally).
- **Save bar** leaves the card on phone and sits at the surface's
  bottom edge when a card is dirty, below the card list, per
  [`patterns/save-sessions.md`](../../patterns/save-sessions.md) and
  [`mobile/touch.md → Save bar on phone`](../../foundations/mobile/touch.md#save-bar-on-phone):
  it stays up while the keyboard is open, riding above it, so Save is
  reachable while typing. Navigate-away guard stays active.
- **In-progress chapter card** (specialized last card; no DB row
  yet). `[Close chapter…]` button full-width on phone for
  tap-target clarity. Token-progress bar reflows naturally.
- **Review window** is a Sheet at phone width, its changes scrolling
  under a pinned header, sliding out whenever it closes.
- **Chapter-close modal** stays Modal at every tier per
  [`mobile/layout.md → Surface bindings`](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces).
  Modal width caps at viewport-minus-padding on phone per the modal
  contract. End-entry picker dropdown opens **in-flow** within the
  modal — the modal grows vertically, scrolls if the picker would
  push content past viewport height. No Modal-over-Sheet stacking
  introduced; the surface stack stays flat per
  [`mobile/layout.md → Stacking`](../../foundations/mobile/layout.md#stacking).
  A trigger in a Sheet closes it first. The Actions menu's opens the
  modal at once, which renders above the Sheet layer, so it opens over
  that Sheet while it dismisses and never under it; the chapter
  popover's opens it once its Sheet has dismissed.
- **Re-run confirm** opened from the review window never stacks on its
  Sheet: `Re-run…` starts the Sheet's slide-out first, the guard and the
  confirm may open over it while it exits, as the Actions menu's close
  modal does, and the confirm's `Cancel` brings the Sheet back
  ([`mobile/layout.md → Stacking`](../../foundations/mobile/layout.md#stacking)).
- **Entry-row anatomy**: the start row and picker trigger take two
  lines on phone (entry number and tag, with the chevron at the
  right, then the snippet with its time right-aligned), so the tag
  keeps its whole label and the snippet a readable width. At the
  narrowest widths the tag drops whole below the entry number
  rather than spill past the card; the snippet still truncates with
  `text-overflow: ellipsis`. Dropdown items keep their anatomy, and
  their head wraps whole at the narrowest widths rather than
  splitting a label.
- **Empty state** (`Chapters · 0 closed + 1 in progress`) renders
  identically; only the in-progress card surfaces.
- **Stack-aware Return** binds chrome `←`, Android `BackHandler`,
  iOS swipe-back to existing pop-one-level semantics per
  [`mobile/navigation.md → Stack-aware Return`](../../foundations/mobile/navigation.md#stack-aware-return-on-mobile).
  Dirty card guard fires when navigating away with an expanded
  card unsaved.

## Screen-specific open questions

- **Bulk chapter operations.** Multi-select to regenerate summaries
  across chapters at once. Defer; matches
  the
  [bulk operations on entities](../../../parked.md#bulk-operations-on-entities)
  followup which sets the precedent.
- **Chapter merging / splitting.** "Merge chapter 3 into chapter
  4" or "split chapter 5 at entry N" — both are user-visible
  structural ops the data model could support but the UX hasn't
  been thought through. Defer until a real demand surfaces.
- **Animation when the in-progress card transitions to closed.**
  After successful chapter close, the in-progress card morphs
  into a new closed card at the bottom of the timeline, plus a
  fresh in-progress card appears below it. Smooth transition vs
  hard re-render — chosen at integration time against the shipped
  [`foundations`](../../foundations/README.md).
