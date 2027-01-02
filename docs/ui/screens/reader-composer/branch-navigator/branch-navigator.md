# Branch navigator

**Wireframe:** [`branch-navigator.html`](./branch-navigator.html) — interactive

Two related surfaces for the [branch model](../../../../data-model.md#branch-model):

- The **navigator** itself — an anchored Popover (desktop /
  tablet) or bottom Sheet (phone) for switching between existing
  branches and lightweight management (rename, delete).
- The **creation modal** — triggered from the reader's per-entry
  `⎇ Branch from this entry` action; required name input.

Both live in this directory because they share one domain (branch
lifecycle UI). The reader is where both are triggered; this doc is
where the surfaces are specified.

Cross-cutting principles that govern these surfaces are in
[principles.md](../../../principles.md). Relevant sections:

- [Top-bar design rule](../../../principles.md#top-bar-design-rule)
  (the reader's branch chip is the desktop entry point — branch
  chip is reader-only chrome)
- [Edit restrictions during in-flight generation](../../../principles.md#edit-restrictions-during-in-flight-generation)
  (branch switch / create / delete disable while a generation
  pipeline is in flight; navigation that crosses the story boundary
  routes through the principle's abort-confirm modal)

## Layout

```
─── Reader top bar ──────────────────────────────────────────
 ← │ <story> · Ch 5 · 🕒 ... · ⎇ 3 │ [status] [⚲] [⛭] │
                              ↓
                 (click chip — desktop popover)
                              ↓
       ┌── Branches · 3 ──────────────── × ─┐
       │                                     │
       │  ✓  main                            │  ← current
       │                                     │
       │     alt-ending-2          [✎] [×]   │  ← inline icons on hover
       │                                     │
       │     the-trap             [✎] [×]    │
       │                                     │
       └─────────────────────────────────────┘
```

Anchored to the top-bar branch chip. Click outside or `Esc` to
dismiss. Closing returns focus to the chip when the chip opened it; opened
from the Actions menu's `Browse branches…`, whose row is gone by then,
it returns focus to the Actions trigger, as
[a dialog's close focus](../../../patterns/overlays.md#close-focus)
does for an overlay closed to open it.

## Navigator — popover (desktop)

Width ~360px; vertical list of one row per branch. Header carries
the title + total count + close affordance. Body is rows. No
footer (no `+ New branch` here — see
[Why no creation entry point in the navigator](#why-no-creation-entry-point-in-the-navigator)
below).

### Per-row anatomy

Two zones per row:

- **Left**: marker (`✓` filled when current, `○` muted otherwise),
  followed by the branch name.
- **Right**: two inline action icons — `✎` (rename) and `×`
  (delete) — per the
  [icon-actions pattern](../../../patterns/icon-actions.md).

That's it. **No** lineage hint, **no** fork-point reference, **no**
created-at timestamp, **no** divergence count. Branch names carry
the full identity load — see
[Branch creation — modal](#branch-creation--modal) for why naming
is required at creation time.

Click anywhere on the row body (anywhere except the action icons)
→ switch to that branch and close the navigator; the current
branch's row only closes it. A switch writes
`stories.current_branch_id`, loads the branch, and replaces the
story's whole screen stack with a fresh reader on it, so Back lands on
the Story List, and the composer's unsent draft doesn't carry, with no
prompt. The chip's count badge reflects the new current. From the
press to that navigation the reader holds its gated controls and its
ways out (Actions, the settings entry), so nothing starts on the old
branch while the new one loads. A load that fails puts the pointer
back and leaves the reader where it was, and so does a switch whose
reader loses focus or unmounts before the new branch shows. A switch
isn't a story open: the
[story-open upgrade prompt](../../../../memory/retrieval.md#the-story-open-upgrade-prompt)
doesn't fire again.

A switch shows nothing pending beyond the held reader and, should the
navigator open again meanwhile, its paused rows. A press that races
past the paused rows into a closed gate, or a switch a run blocks just
before its navigation, leaves the reader where it was and toasts the
gate's reason, the copy its disabled controls show. A
switch that fails, because the branch is gone, its load or the story
list's re-read fails, the screens it would replace refuse to close, or
the branch pointer's write or the check that the branch exists throws,
toasts `Couldn't switch branches.` and leaves the reader where it was.
An abandoned switch shows nothing, whatever ended it: the user left.
A press while a switch runs does nothing.

### Row actions — inline icons

Two icons on the right side of each row, both reachable in a
single click:

- **`✎` Rename** — opens [inline rename](#inline-rename) on this row.
- **`×` Delete** — opens the [delete confirm](#delete-confirm).
  **Hidden** on the **current** branch (you can't delete out from
  under your own active session). Per the
  [hidden-vs-disabled rule](../../../patterns/icon-actions.md#disabled-vs-hidden):
  that's a structural unavailability (not temporary), so it hides
  rather than greys out. The story's first branch deletes like any
  other: under the hard fork no branch depends on another, so being
  first is a label
  ([`data-model.md → Branch model`](../../../../data-model.md#branch-model)).

No `Set as default`, no `Pin`, no `Duplicate`, no overflow menu.
Branches don't have a default-vs-non-default concept
(`stories.current_branch_id` IS the user's current focus); pinning
would compete with the implicit "current is always at top by
sort"; duplication is what forking already does and lives at the
per-entry level. With only two row actions and direct icons, an
overflow menu (`⋯`) would add a click for no gain — and the
nested-popover pattern (popover → menu) is awkward visually.

### Sort order

Branches sort by `created_at` ascending — the story's first branch
first, then the rest in fork order. Stable, intuitive ("main, then the
order I forked them in"), no extra state to remember. The
**current** branch always renders first regardless of position
(matches the [pinned-to-top sort layer](../../../patterns/entity.md#entity-list-sort-order--static-four-layer))
— because "where am I?" is the navigator's most-asked question
and putting the answer first costs nothing.

### During generation — switch / delete / create blocked

While the generation gate is closed — a run going, any phase the
[generation-status pill](../../../principles.md#top-bar-design-rule)
shows and a suggestion refresh included, a turn pending in its queue,
or a reversal — branch lifecycle operations are **paused**:

- **Switch** — row body click is non-interactive. Rows render at
  reduced opacity. A small banner at the top of the navigator
  reads `Generation in progress — switching paused.` with no
  action — the user dismisses it by waiting or by cancelling: a turn
  from the composer's `Send → Cancel` transform, a memory update or a
  chapter close from the pill's Cancel, which moves it to the next
  turn, or a summary regeneration from the same Cancel, which drops it.
  Switching isn't a head reversal, so it doesn't interrupt one
  ([`principles.md → Edit restrictions during in-flight generation`](../../../principles.md#edit-restrictions-during-in-flight-generation)).
  A branch held until a restart, by a re-run whose abort couldn't take
  itself back, pauses nothing: switching away from it and back stays
  live.
- **Delete** — `×` icon hidden across all rows during generation
  (same hide rule used for the current branch). It also hides while
  an embedder swap is pending on the story, which embeds across the
  story's branches; switching stays live then.
- **Create** — the per-entry
  [`⎇ Branch from this entry` action](../reader-composer.md#per-entry-actions)
  is disabled in the reader, so the
  [creation modal](#branch-creation--modal) can't open. Per-entry
  icons follow the same muted-then-brighten pattern; disabled
  state is the third tier (greyed, no hover brighten, tooltip
  explains).

**Rename remains allowed** — it's a metadata-only write to
`branches.name` and doesn't touch branch state or interfere with
the in-flight pipeline.

Runs don't read `stories.current_branch_id`: each keeps the branch
it started on. Switching pauses because a switch replaces the reader
that a run streams into and is cancelled from, and because a turn
could otherwise start on the old branch while the new one loads; the
switch action refuses under the gate too, as the backstop to the
paused rows. The other restrictions are conservative consistency: if you can't
switch, allowing delete/create produces a UI where some lifecycle
ops work mid-generation and others don't, which is more confusing
than blocking them as a set.

### Inline rename

Triggered from the `✎` icon — **not** from clicking the name
directly (a bare name-click switches the branch; we don't want a
single click to be ambiguous between "go there" and "edit this").

The row's name swaps for an editable input pre-filled with the
current name, focused, text selected. The `✓` marker stays
visible. The action icons collapse. Confirm controls aren't a
separate button row — they're keyboard-only:

- **Enter** → save (writes the new name to `branches.name`,
  collapses back to the read-only row).
- **Esc** → cancel (discards the in-flight name, collapses back).
- **Click outside the input** → save (treat as Enter — the user is
  visibly committing by moving focus elsewhere).

Validation: empty / whitespace-only names are rejected at save
time (the input shows its
[invalid state](../../../patterns/forms.md#error-state-via-aria-invalid),
the danger border every input uses; save is a no-op until the user
fixes or cancels). Same uniqueness behavior as creation
— the data model doesn't enforce it; the navigator doesn't either.

The saved name is trimmed at both ends; spacing inside it stays. While
the write runs the input holds: no further typing and no second save.
A failed write toasts `Couldn't rename the branch.` and the row shows
the stored name. Closing the navigator while a rename is open saves a
valid changed name. An empty one is dropped with the rename rather
than held as a click outside holds it, since the input closes with the
navigator.

Rename is an unlogged write. `branches` sits above the
[delta log](../../../../data-model.md#entry-mutability--rollback), so a
rename writes no delta, can't be undone, and leaves no History row.

### Delete confirm

Triggered from the `×` icon. An
[AlertDialog](../../../patterns/alert-dialog.md) opens over the
navigator — over the Popover on desktop and tablet, over the Sheet
on phone, which the
[stacking rules](../../../foundations/mobile/layout.md#stacking) allow:

```
┌──── Delete alt-ending-2? ──────────────────┐
│                                              │
│   38 entries exist only on this branch.      │
│   Its world, plot and chapter changes go     │
│   with it. This can't be undone.             │
│                                              │
│               [ Cancel ]  [ Delete branch ]  │
└──────────────────────────────────────────────┘
```

A branch delete can't be undone and takes the branch's whole line
with it, so it gets the consent gate rather than the
[inline strip](../../../patterns/inline-delete-confirm.md) a
row-local delete uses.

- **Title** — `Delete <name>?`.
- **Count** — `<N> entries exist only on this branch.`: the branch's
  non-system entries whose id no other branch of the story holds. A
  fork copies its entries with their ids, so shared history shares
  ids and the count is what was written after the branches parted.
  It misses edits this branch made to entries the branches still
  share, so it indicates the loss rather than inventories it. At zero
  the line reads `No entries exist only on this branch.`
- **Last line** — the branch's world, plot and chapter changes go
  with it, and the delete can't be undone, as the sketch above
  words it.
- `Cancel` (or `Esc`, or hardware back) closes the dialog and leaves
  the navigator as it was, focus back on the row's `×`. `Delete branch`
  (destructive) deletes. The dialog closes, the row leaves the list,
  the navigator's count in the header decrements, and the navigator
  stays open with focus on the current branch's row, since the pressed
  `×` left with its row. The chip's count badge in the reader top bar
  updates when the navigator closes.
- **Pending** — while the delete runs, both buttons disable and the
  dialog holds focus ([Busy](../../../patterns/alert-dialog.md#busy));
  `Esc` and hardware back do nothing, since the transaction can't stop
  partway.
- **Blocked** — when the generation gate closes or an embedder swap
  becomes pending after the dialog opened, `Delete branch` disables
  and the reason shows as a line above the buttons; it re-enables when
  that lifts. A refusal the delete returns at the press shows the same
  line.
- **Failed** — `Couldn't delete the branch.` shows above the buttons,
  and the dialog stays open for a retry or `Cancel`.

The delete is one transaction of per-table deletes scoped by the
branch, re-parenting its children to its own parent, per
[`data-model.md → Branch model`](../../../../data-model.md#branch-model).
Its `entry_assets` rows go and trash no asset: the refcount trash that
reclaims an asset no story references isn't built yet (M9.3), per
[`data-model.md → Branch model`](../../../../data-model.md#branch-model).

## Why no creation entry point in the navigator

The navigator is for **selecting from existing branches** plus
light management. **Creating** a branch requires a fork point —
which is necessarily a specific entry — and the canonical way to
specify "this entry" is the per-entry
[`⎇ Branch from this entry` action](../reader-composer.md#per-entry-actions)
in the reader.

A footer button like `+ New branch from current entry` would
introduce ambiguity (which entry counts as "current" — the latest,
the one in view, the user's last interaction?) and would
duplicate an affordance that already exists in the natural place.
We deliberately omit it.

## Branch creation — modal

The per-entry `⎇ Branch from this entry` action opens a small
modal centered over the reader:

```
┌──── New branch ──────────────────── × ─┐
│                                          │
│   Branching from entry 47.               │
│                                          │
│   Name *                                 │
│   [                                  ]   │
│                                          │
│                  [ Cancel ]  [ Create ]  │
└──────────────────────────────────────────┘
```

- **Width** ~360px. Centered. Backdrop dim.
- **Context line** — `Branching from entry <N>.` Reminds the user
  of the fork point. Read-only — the entry is fixed by the
  trigger.
- **Name** — single text input, **required**. Focused on open.
- **Confirm button** (`Create`) — **disabled** until the name is
  non-empty (whitespace doesn't count). Enter in the input field
  also confirms.
- **Cancel** — closes the modal, no branch created. Esc and
  click-outside both behave as Cancel.

**Pending.** From `Create` to the new branch's reader, `Create` shows
a spinner; the name, `Cancel` and `×` disable, and Esc, a click
outside and hardware back don't close the modal, nor does a desktop
Back (the mouse's Back button) leave the reader: the fork is one
transaction and can't stop partway. The modal is
[busy](../../../patterns/overlays.md#dialog--busy), and a second press
does nothing.

**Refused.** The fork checks before it writes anything. A refusal
keeps the modal open with the name as typed and shows why as one line
above the buttons. `Create` stays enabled, and the next press checks
again; its line replaces the last.

| The fork refuses                                     | The line                                                                            |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| a run, a pending turn or a reversal holds the gate   | the gate's reason, as the reader's disabled controls name it                        |
| an embedder swap is pending                          | `Unavailable while the embedder switch finishes.`                                   |
| the copy would carry memory work that never finished | `The memory work after this entry never finished, so branch from an earlier entry.` |
| the entry is gone, or is a system entry              | `This entry is no longer on the branch.`                                            |
| anything else                                        | `Couldn't create the branch.`, with the reason logged                               |

A pending embedder swap is known before any press, so the modal opens
with its line and `Create` disabled, as
[Duplicate's](../../story-list/story-list.md#duplicate-a-story)
refusals on open do. Unlike those, which are checked once, the swap's
line and the disabled `Create` follow the swap: `Create` comes back
when it ends. `⎇` itself stays live under a swap.

**Failed.** If the fork throws, nothing was written: the modal stays
open with `Couldn't create the branch.` above the buttons, and the
error is logged.

### After confirm

1. One transaction writes the new `branches` row
   (`parent_branch_id = <current>`,
   `fork_entry_id = <triggering entry id>`, `name = <input>` trimmed),
   materializes the branch-scoped rows per the
   [hard-fork copy procedure](../../../../data-model.md#branch-model),
   and points `stories.current_branch_id` at the new branch.
2. A fresh reader on the new branch replaces the story's screen
   stack, as a [switch](#per-row-anatomy) does (content is
   byte-identical up to the fork point), and opens at its bottom, on
   entry N, the new branch's last entry. From the confirm to that
   navigation the reader holds its gated controls and its ways out.
   The chip's count badge increments and now shows; `Esc → Esc`
   cycle of "open navigator → see new branch highlighted" is the
   user's mental confirmation.

No toast — the chip update + reader being on the new branch is
self-evidence.

**The reader can't be replaced.** If the fork has committed but the
story's screens can't be replaced — an inline editor on a screen the
replace would remove that must be asked before it leaves, one with
unsaved changes or on native any open one — `stories.current_branch_id`
goes back to the branch the reader shows, so the pointer and the
screen still agree. The new branch stays and the chip counts it; the
modal closes, and a warning toast reads
`Created "<name>" but couldn't open it. Switch to it from the branch chip.`

### Name uniqueness

The data model doesn't enforce uniqueness (`branches.name` is
plain text). The creation modal doesn't either, and neither does
inline rename — two branches can share a name within a story.
This is a deliberate non-feature: name collisions are the user's
responsibility. Branches are identified by `id` everywhere data
flows; names are purely display labels.

## Single-branch state

When `stories.current_branch_id` is the only branch in the story:

- The reader's branch chip (in the top bar, or the phone chip strip) is
  **hidden** (per the
  [reader-only chrome rule](../../../principles.md#reader-only-chrome)
  — chip shown only when >1 branch).
- The navigator is therefore **not reachable from the chip**.
- It IS reachable from the
  [Actions](../../../principles.md#actions--platform-agnostic-action-directory)
  menu (`Browse branches…`). Opening it on a single-branch story
  shows one row with `Rename` available and no `×`: the only branch
  is the current one. The header reads `Branches · 1`.
- On desktop and tablet, the navigator opened that way anchors where
  the chip would sit, after the time chip, so it opens where it will
  once a second branch exists. On phone it is the Sheet, which needs
  no anchor.
- The **creation modal** is reachable as always — from the
  per-entry `⎇` action. Creating a second branch causes the chip
  to appear on next render.

## Mobile expression

Renders per the
[mobile foundations contracts](../../../foundations/mobile/README.md).
Tablet inherits desktop verbatim per
[navigation.md → Tablet](../../../foundations/mobile/navigation.md#tablet-6401023-px)
— anchored Popover, no change. Phone-tier specifics below.

- **Popover → Sheet (short, bottom-anchored)** on phone per
  [layout.md → Surface bindings](../../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces).
  Slides up from the bottom edge; full-width edge-to-edge (no
  width cap — bottom Sheets on phone are full-width per the
  layout contract).
- **Drag handle** at the top edge as the dismissal cue per
  [layout.md → Sheet behavior](../../../foundations/mobile/layout.md#sheet-behavior--additional-rules).
  Drag-down past ~40 % of sheet height dismisses; tap-on-backdrop
  also dismisses. No separate close button — the handle is the
  primitive's standard affordance.
- **Same content, same per-row layout** as the desktop popover.
  Row action icons follow
  [`patterns/icon-actions.md`](../../../patterns/icon-actions.md);
  the touch hover-replacement (always-visible-muted, no
  brighten-on-touch) lives in the pattern doc, not duplicated
  here.
- **Inline rename** works identically across tiers, and so does
  the [delete confirm](#delete-confirm), an AlertDialog modal on
  every tier.
- **Stack-aware Return.** Android `BackHandler` and iOS
  swipe-back dismiss the sheet (not the parent reader) per
  [navigation.md → Stack-aware Return on mobile](../../../foundations/mobile/navigation.md#stack-aware-return-on-mobile).

The **creation modal** is unchanged on mobile — Modal stays Modal
on every tier per
[layout.md → Modal](../../../foundations/mobile/layout.md#modal).

## Empty state

Not applicable. A story always has at least one branch: the first
is created with the story, and the current branch can't be deleted.
The navigator can't render with zero rows.

## Data-model touchpoints

No new schema. This pass uses:

- [`branches`](../../../../data-model.md#branch-model) — `id`,
  `story_id`, `parent_branch_id`, `fork_entry_id`, `name`,
  `created_at`. Composite PKs on branch-scoped tables let a fork
  copy and a delete scope every table by the branch. A delete
  re-parents the branch's children; nothing else reads
  `parent_branch_id` or `fork_entry_id`.
- `stories.current_branch_id` — the single field that "switch
  branch" mutates.

## Screen-specific open questions

- **Tree visualization** — explicitly out of scope this pass. If
  users build deeply-nested branch trees and the flat list loses
  structure, revisit with a tree view (probably as an opt-in
  toggle, not a default — most users will have shallow shapes).
- **Branch detail / metadata view** — currently no surface for
  "when was this branched, from where, how many entries diverged."
  If demand emerges, lands as either a Story Settings · Branches
  tab or a `View details →` row action. Premature now.
- **"Where did the delete icon go?" discoverability** — the
  delete icon is hidden on the current branch rather than greyed.
  Trade-off favors visual cleanliness; revisit if real users
  hit the question.
