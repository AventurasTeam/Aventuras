# Rollback confirmation

**Wireframe:** [`rollback-confirm.html`](./rollback-confirm.html) — interactive

The consent surface for entry deletion in the reader. Clicking the
per-entry `×` action triggers a rollback — the story hard-deletes
the target entry plus everything after it, per
[data-model → Entry mutability & rollback](../../../../data-model.md#entry-mutability--rollback).
Rollback can cascade across chapters; this surface is the gate
between a click and a non-trivial cascade.

Sub-screen of [reader-composer](../reader-composer.md). The trigger
is the per-entry `×` documented under
[per-entry actions](../reader-composer.md#per-entry-actions).
Rollback isn't a feature unto itself — it's the consent layer the
delete affordance routes through.

Cross-cutting principles:

- [Icon-actions pattern](../../../patterns/icon-actions.md) — `×` is
  a row-action icon; danger styling on hover.
- [Edit restrictions during in-flight generation](../../../principles.md#edit-restrictions-during-in-flight-generation) —
  rollback initiation (the per-entry `×`) disables while a
  generation pipeline is in flight; user cancels the pipeline first
  via the status pill or composer cancel. A memory pass or a chapter
  close is the exception: rollback stays enabled, and confirming
  interrupts it. A pass or a close a failure entry's `Retry` started is
  not, nor is a Send's owed work: they hold rollback until they end. A
  close's
  [re-run](../../chapter-timeline/chapter-timeline.md#re-run-a-close)
  is interrupted the same way by a rollback that spares its chapter, and
  moves nothing to the next turn, since the close it replaces stands. A
  rollback into its chapter is held until it ends: the `×` disables
  with the re-run's tooltip
  ([`principles.md → Edit restrictions during in-flight generation`](../../../principles.md#edit-restrictions-during-in-flight-generation)).

## Two visible states

### Hover-preview — pre-click

Hovering the per-entry `×` icon (before click) accentuates every
affected entry with a warn left-border + warn-tinted entry number.
The visual count of accented rows is the in-context cascade
indicator: the user sees "this isn't one entry, it's a range" before
committing.

The accent uses the `--warn` token. No inline marker, no animation —
the multiplicity of bordered rows IS the communication. Entries
below the visible viewport are not specially indicated; the modal
carries the absolute count.

### Confirmation modal — post-click

Clicking the `×` opens an
[AlertDialog](../../../patterns/alert-dialog.md) centered over the
reader. The hover-preview accent disappears once the modal opens —
the modal carries the consequence in numeric form, not visual:

```
┌──── Delete from entry 47? ──────────── × ─┐
│                                              │
│  This rolls the story back to before         │
│  entry 47. The following are removed:        │
│                                              │
│  • 12 entries (47–58)                        │
│  • 1 chapter re-opened — chapter 4 will…     │  (when the target is inside one)
│  • 1 chapter removed — chapter 5 goes…       │  (when one starts in range)
│  • 23 world-state changes                    │
│                                              │
│  **This cannot be undone.**                  │
│                                              │
│              [ Cancel ]  [ Delete entries ]  │
└──────────────────────────────────────────────┘
```

- **Width** ~440px. Centered. Backdrop dim.
- **Title** — `Delete from entry <N>?` — names the trigger entry; the
  question mark signals consent gate.
- **Body** — one-sentence framing + bulleted impact list, closed by a
  bold `This cannot be undone.` line: deletion prunes the delta log
  (it is itself the undo primitive), so no CTRL-Z or redo can restore
  what the modal commits.
- **Foot** — `Cancel` (secondary) + `Delete entries` (the
  `destructive` action per
  [`alert-dialog.md → Copy contract`](../../../patterns/alert-dialog.md#copy-contract)).
  Esc (web) and hardware back (native) behave as Cancel; an outside
  click does nothing, per
  [`alert-dialog.md → Copy contract`](../../../patterns/alert-dialog.md#copy-contract).

## Counts

Three buckets, in commit order:

| Count                              | Source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **N entries**                      | `op=create` deltas on `story_entries` in range                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Chapters re-opened and removed** | `op=create` deltas on `chapters` in range, one line per fate ([Cross-chapter case](#cross-chapter-case)); each line omitted when no chapter takes it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **K world-state changes**          | All other deltas in range: entities, lore, threads, happenings, entry_assets, `character_relationships`, `translations` and `branch_era_flips`. Every `story_entries` delta is excluded, not just the creates: a non-create one either amends an entry the sweep is deleting, which the entries line already reports, or is a chapter close's stamp, reversed with its chapter, which a chapter line stands for. A non-create `chapters` delta counts here only when its chapter's create isn't in range: a close's `close_report` update goes with the create a chapter line counts, while a user's own edit of a chapter the rollback spares, a Timeline save or a review edit, is reverted and counts. The discriminator is the target table, not `entry_id` — a delta on another table stays counted whether or not it carries an anchor. The range is the closed set the sweep reverses, so it also counts a fact anchored to a surviving turn that names a row the sweep removes, or that added again a pair whose delete the sweep undoes ([`generation-pipeline.md → Reverse-replay`](../../../../generation-pipeline.md#reverse-replay)). A place whose parent the sweep removes counts once too: it stays, and the reversal leaves it unplaced without a delta. So does a character whose faction the sweep removes, left with none. |

Two kinds of delta count in no bucket. A `retrieval_count`-only
update, a close's reset or a turn's bump, changes nothing a user sees,
and History and row signals hide it too. And the rows of a pass or a
close running as the counts are read count nowhere: confirming
interrupts that run, and its abort reverses them before the sweep does.
The set the commit resolves still holds them, so a run that commits as
the interrupt lands changes the counts, and the commit refuses
`counts-changed` (below). A ref clear carries no action id, so one
caused only by the running run's rows still counts, and can refuse once
with `counts-changed`; that is accepted.

A regenerate reads one more number, a close's own writes: the
`chapter_close` deltas the sweep starts from, less those two kinds. It
reads them before the closure, which also pulls in a close's write on a
row a later turn created, for a chapter that stands. It picks the
regenerate confirm's copy
([`reader-composer.md → Regenerate confirmation`](../reader-composer.md#regenerate-confirmation)),
and the modal shows no line for it.

Buckets are coarse-grained on purpose. Per-table breakdown reads as
pedantic in a consent modal; "world-state changes" is the
load-bearing summary. The
[delta log](../../../../data-model.md#entry-mutability--rollback)
holds the full per-table record for anyone digging deeper; the
[Diagnostics Hub · Delta log tab](../../diagnostics/diagnostics.md#tab-5--delta-log)
exposes the global view (gated by the diagnostics master toggle).

**The counts stay true while the modal is open.** A memory pass or a
chapter close can run under the open modal (see
[Edge cases](#edge-cases)), so the set can move after the counts were
read: a pass commits facts, or the modal opened partway through a
pass's writes. Whenever a run settles while the modal is open, it
recounts and shows the fresh counts; a recount that fails or is
refused keeps the counts on screen. The commit checks again:
`rollbackToEntry` resolves the set it is about to reverse, after any
interrupt, and refuses with `counts-changed`, carrying the fresh
counts, when they differ from the counts the user saw. The reader then
shows an error [toast](../../../patterns/toast.md),
`The counts changed while this was open. Check them before confirming.`,
and re-opens the modal on the fresh counts, so a second confirm
consents to exactly what goes
([`generation-pipeline.md → Branch write lock`](../../../../generation-pipeline.md#branch-write-lock)).
A regenerate confirm does the same through `regenerateTurn`
([`reader-composer.md → Regenerate confirmation`](../reader-composer.md#regenerate-confirmation)).

## Cross-chapter case

When the rollback range reaches into a closed chapter, the chapters
bucket shows as up to two lines, each bold, each omitted when no
chapter takes it:

> **1 chapter re-opened** — chapter 4 will return to in-progress
>
> **1 chapter removed** — chapter 5 goes with its entries

- **Re-opened** is the chapter the target falls inside. Its first entry
  sits before the target, so its earlier entries stay and return to the
  open region. At most one chapter re-opens, bar the overlap of the accepted
  residue in
  [`chapter-close.md → Failure modes`](../../../../memory/chapter-close.md#failure-modes-and-atomic-rollback):
  there the line names the lowest-numbered such chapter, and the removed
  line lists the other, though its earlier entries stay.
- **Removed** is every chapter whose first entry is the target or
  later: every entry it holds goes, and the chapter with them. Two read
  `2 chapters removed — chapters 5 and 6 go with their entries`, and
  three or more a span, `chapters 5–7`. The numbers are consecutive,
  since only the latest chapter can be deleted, bar that residue's
  numbering gap
  ([`chapter-timeline.md → Delete a chapter`](../../chapter-timeline/chapter-timeline.md#delete-a-chapter)).

Why bold: chapter close fires lore-mgmt writes (its six sub-jobs);
those reverse along with the chapter row itself. Which chapter returns
and which goes is the load-bearing consequence the user needs to see,
not just the count.

A rollback inside the open region, the common case, shows neither line.

## What the modal deliberately does NOT surface

- **Per-table breakdown.** The world-state-changes bucket is one
  number on purpose. Splitting into entities / lore / threads /
  happenings columns turns a consent modal into a debug surface.
- **Entry text snippets.** No previews of what's being deleted in
  the modal. The hover-preview state IS the visual; the modal is
  consent. Adding text snippets would inflate the modal and risk
  drifting from what's actually rolled back.

## Mobile expression

Renders per the
[mobile foundations contracts](../../../foundations/mobile/README.md).
**Modal stays Modal on every tier** per
[layout.md → Modal](../../../foundations/mobile/layout.md#modal)
— same expression on phone, tablet, and desktop. The cross-reference
framing (modals are tier-stable in this app) holds the
same way the
[branch creation modal](../branch-navigator/branch-navigator.md#mobile-expression)
does. Tablet inherits desktop verbatim per
[navigation.md → Tablet](../../../foundations/mobile/navigation.md#tablet-6401023-px).

**Hover-preview is desktop-only** — touch has no hover state per
[touch.md → Hover translation](../../../foundations/mobile/touch.md#hover-translation),
and rollback-row hover-preview is explicitly listed as
"desktop-only; no touch fallback (taps trigger)" in the touch
contract's translation table. Tap-and-hold as a fallback isn't
adopted: it would conflict with OS-reserved long-press for
selection / accessibility per
[touch.md → Gesture vocabulary](../../../foundations/mobile/touch.md#gesture-vocabulary)
("No long-press for actions"). Touch users tap a row directly to
trigger rollback; the modal's confirm step is the consent
mechanism rather than the hover-preview.

## Edge cases

- **Most-recent entry only** — single entry, usually no chapter line
  (a manual close ending on it re-opens its chapter), a handful of
  world-state changes. Modal still opens; counts read
  `1 entry, 3 world-state changes`. Skipping the modal for the
  smallest case isn't worth the inconsistency.
- **Entire-branch rollback** — deleting the first entry on a
  branch. Modal copy is identical; counts cover the entire branch.
- **Refused reversal** — the preview selects the closed set the commit
  reverses, so a set the log cannot close
  ([`generation-pipeline.md → Reverse-replay`](../../../../generation-pipeline.md#reverse-replay))
  opens no modal and shows the rollback-failed toast instead. A refusal
  only the commit raises shows the same toast, and the modal, closed by
  the press, re-opens at once on the same target, except
  `counts-changed`, which has its own toast ([Counts](#counts)).
- **A run starting under an open modal** — the modal's confirm disables
  when the target row's ↻ or × would: a closed gate, a re-run on a
  stamped entry, or, for a regenerate, a branch that needs a lead and
  has none
  ([`principles.md → Composer mode`](../../../principles.md#composer-mode--send-time-transform-narration-aware)).
  If a run starts between its last enabled
  render and the press, the commit refuses as in flight: a toast says
  `Unavailable while generating.` and the modal, closed by the press,
  re-opens at once, its confirm disabled with the blocking run's tooltip
  ([`principles.md → Affordance loci`](../../../principles.md#affordance-loci)).
  It closes in both modes: a regenerate must, since its action resolves
  only once the whole turn has run. The Timeline's
  [delete](../../chapter-timeline/chapter-timeline.md#delete-a-chapter)
  and [re-run](../../chapter-timeline/chapter-timeline.md#re-run-a-close)
  confirms stay open instead: they confirm through plain buttons.
- **During generation** — per
  [branch-navigator → during generation](../branch-navigator/branch-navigator.md#during-generation--switch--delete--create-blocked),
  the per-entry `×` is disabled while any pipeline phase is active, so
  no modal opens. A memory pass or a chapter close is the exception:
  the `×` stays enabled and the modal opens as usual. While it is open
  it recounts each time a run settles under it, per [Counts](#counts).
  Its counts leave out the running pass's or close's own rows, which
  the interrupt reverses first.
  Confirming interrupts the pass or close and moves it to the next
  turn, with its deferral toast; a close's re-run moves nothing and
  shows its cancelled toast. A rollback into a re-run's chapter is held
  until the re-run ends.
  If the set the commit then resolves
  differs from the counts on screen, the commit refuses
  `counts-changed`: the counts-changed toast shows and the modal
  re-opens on the fresh counts.

## Screen-specific open questions

- **Animation on modal open.** The hover-preview accent disappears
  as the backdrop dims. A short fade (~150ms) on accent removal
  would read smoother than an abrupt swap. Visual-identity pass.
- **Count performance for deep rollbacks.** Hundreds of entries
  spanning thousands of deltas means a wide log scan. Likely
  non-issue at v1 scale; revisit if a real story hits the wall.
