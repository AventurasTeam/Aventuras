# AlertDialog pattern

Blocking, modal-shaped consent gate. Used for rollback confirms,
delete confirms, calendar swap-warnings, and any "are you sure?"
gate that must interrupt the user's flow.

Distinct from Sheet ([`overlays.md → Sheet`](./overlays.md#sheet--api-surface)):
Sheet is a navigation surface (dismissible, slidable); AlertDialog
is a consent gate (centered, ceremonial; Esc or hardware back
cancels, an outside click does not). Use AlertDialog when the user
must explicitly choose to proceed, not when they're just opening a
side surface.

Used by:

- [Rollback confirm](../screens/reader-composer/rollback-confirm/rollback-confirm.md) — `Delete from entry <N>?` with bulleted impact list. Destructive CTA.
- [Calendar swap-warning](./calendar-picker.md#combined-modal-shape) — `Switch calendar to <name>?` with three optional structured sub-warning blocks (W1 / W2 / W3). Default CTA.
- [Crash recovery modal](../../generation-pipeline.md#recovery-modal) — `Last action reverted after interrupted shutdown` with kind-aware story-named copy. Single OK action; fires on the first user-facing surface after boot when startup recovery undid at least one orphan.
- [App Settings · Composer](../screens/app-settings/app-settings.md#suggestion-categories) and [Story Settings · Generation](../screens/story-settings/story-settings.md#suggestion-categories) — a suggestion category's delete (Destructive CTA) and the reset of a category list (Default CTA). Both fill the tab's draft; nothing is written before its Save.
- [Provider / profile deletion](../screens/app-settings/app-settings.md#provider-menu-) — confirm-with-impact dialog enumerating broken-reference impact (affected model profiles and affected stories with model overrides, naming up to 3 titles + `+<K> more`, or affected agents on profile delete), destructive CTA. Blocker-dialog variant (single OK action) fires when an active default or active per-story embedder anchors the deletion. Rules in [data-model.md → App settings storage](../../data-model.md#app-settings-storage); UX surface in app-settings.md.
- [Story Settings · Memory](../screens/story-settings/story-settings.md#embedder) (`ReindexConfirmDialog`, `SwapDialog`, `SwapResumeDialog`) — re-index confirmation naming the active model and stale count (`Re-index`), full model-swap confirmation, and interrupted-swap resume prompt. Default CTA.
- [Story Settings · Generation](../screens/story-settings/story-settings.md#story-content) — `Replace genre with "<preset>"?`, or tone, before a preset pick replaces typed, unsaved text. Default CTA (`Replace`).
- [Memory probe](../screens/memory-probe/memory-probe.md) — `Delete all captures for this story?`, also opened from [Story Settings · Memory](../screens/story-settings/story-settings.md#probe), and one capture's delete. Destructive CTA. Its export confirm warns that the file holds prose. Default CTA.
- [World / Plot delete confirm](../screens/world/world.md#delete) (`DeleteConfirmDialog`) — entity, lore, thread and happening row deletes; entity and happening confirms list what goes, lore and thread confirms list nothing. Destructive CTA.
- [World place cascade confirm](../screens/world/world.md#settings--entity-management-chrome) — a Save that retires or disables a place with places inside it, or moves a place into a disabled one; the retire confirm lists the places it takes, the disable one counts them. One confirm per Save. Default CTA.
- [Chapter delete](../screens/chapter-timeline/chapter-timeline.md#delete-a-chapter) — `Delete chapter <N>?` with an impact list. It departs from the [copy contract](#copy-contract) on purpose with two actions beside Cancel: `Remove divider only` (`secondary`) and `Delete chapter`. Destructive CTA.
- [Chapter re-run](../screens/chapter-timeline/chapter-timeline.md#re-run-a-close) — `Re-run chapter <N>'s close?` with an impact list and a cost line, from a Timeline card or from the review window, which closes first. With zero turns after the close, Default CTA (`Re-run close`), since CTRL-Z reverses the re-run. When turns followed, it departs from the [copy contract](#copy-contract) on purpose with two actions beside Cancel: `Roll back & re-run` (destructive) and `Re-run on new branch` (primary).
- [Chapter summary regeneration](../screens/chapter-timeline/chapter-timeline.md#regenerate-summary) — `Regenerate chapter <N>'s summary?` naming the resolved `lore-mgmt` model and chapter token count and saying that the new title, summary, theme and keywords replace the current ones, the user's edits included. Default CTA (`Regenerate`), since CTRL-Z in the reader reverses it.
- [Reader undo confirm](../screens/reader-composer/reader-composer.md#undo-and-redo) — `Undo <target>?` for an undo whose target the reader can't show, such as a chapter close or a World save, with what it reverses. Default CTA.
- [Branch delete](../screens/reader-composer/branch-navigator/branch-navigator.md#delete-confirm) — `Delete <name>?` with a count of the entries only that branch holds, over the navigator's Popover or Sheet. Destructive CTA (`Delete branch`).
- [Story-leave abort-confirm](../principles.md#affordance-loci) (`StoryLeaveDialog`) — `Generation in flight` with `Stay` / `Cancel & leave`, raised by an exit from the story while it is busy (a run on it, a pending turn on its branch, or a reversal). Its copy is principle-owned and departs from the [copy contract](#copy-contract) on purpose: no `?`, and `Stay` takes Cancel's place. `Cancel & leave` is a plain destructive Button, so the dialog stays up with its spinner until the story is idle. Destructive CTA.

Per-row destructive actions inside overlays / panels whose
consequence stays with the row use the lighter
[`inline-delete-confirm.md`](./inline-delete-confirm.md) pattern
instead of AlertDialog — local-scope deletions don't earn the
ceremonial weight. A branch delete, which cascades and can't be
undone, isn't one of them.

## Modal-on-every-tier

AlertDialog renders as a centered modal at every tier — phone gets the modal with margin gutters (`max-w-[calc(100%-2rem)]`), desktop gets the 512px-capped centered shape (`sm:max-w-lg`). No Sheet swap on phone.

Reasoning: AlertDialog's semantics (blocking, ceremonial, Esc cancels, bounded content) read as modal at every tier. Sheet would communicate the wrong affordance — "dismissible action surface" instead of "make a choice to proceed." The layout.md surface-binding rule that routes popover-style menus to Sheet on phone doesn't apply; AlertDialog isn't a menu.

## Rich content via composition

`AlertDialogContent` is a flex column (`gap-4`) accepting arbitrary children between `<AlertDialogHeader>` and `<AlertDialogFooter>`. Rich content drops in directly:

```tsx
<AlertDialog>
  <AlertDialogTrigger asChild>...</AlertDialogTrigger>
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>Delete from entry 47?</AlertDialogTitle>
      <AlertDialogDescription>
        Permanent — rolls back to entry 46.
        {/* Rollback's bulleted impact list, inside the description */}
        <Text size="sm">{'\n\n• 12 entries'}</Text>
        <Text size="sm">{'\n• 4 classifications'}</Text>
        <Text size="sm">{'\n• 23 world-state changes'}</Text>
      </AlertDialogDescription>
    </AlertDialogHeader>

    <AlertDialogFooter>
      <AlertDialogCancel asChild>
        <Button variant="secondary">Cancel</Button>
      </AlertDialogCancel>
      <AlertDialogAction asChild>
        <Button variant="destructive">Delete entries</Button>
      </AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
```

Calendar swap-warning's W1 / W2 / W3 sub-warning blocks compose between header and footer instead — three child blocks, each rendered with surface-specific layout. The primitive imposes no shape on content beyond the gap.

## Body text

Everything the user must read before choosing goes inside `AlertDialogDescription`, as nested `Text` with `\n` breaks: impact lists, consequence lines ("This can't be undone."), a second step's warning. The description is the only body content wired into the dialog's `aria-describedby` on web, so anything outside it is browsed to rather than announced with the dialog. Nested `Text` keeps per-line styling (a bold chapters line), but a description is announced as flat text, so a bulleted list inside it reads as text with bullet characters, not as a list — being announced wins over list semantics.

Content that needs block layout, like the swap-warning's sub-warning blocks, can't live inside a `Text`. It stays a sibling, and the description carries a one-line summary of it, so the announcement still names the consequence.

**Width.** `max-w-lg` (512px) accommodates both v1 consumers (rollback ~440px, calendar ~480px). Single max-width.

**Scroll on overflow.** `AlertDialogContent` caps itself at 90% of the available height and scrolls its body. On web that is the window height, measured from `useWindowDimensions()` rather than a `vh` unit. On native the panel sits in the same keyboard frame as Dialog's ([overlays.md → Dialog — height and scroll](./overlays.md#dialog--height-and-scroll)) and caps at 90% of it, so with a soft keyboard up the panel and its actions stay above it. Without the cap a panel taller than the viewport grows past both edges of an overlay that never scrolls, and neither the title above nor the actions below are reachable.

**A keyboard already up.** On native, opened over a keyboard a field beneath it holds, `AlertDialogContent` closes that keyboard as it opens, without waiting for it to go down, as Dialog does ([overlays.md → Dialog — height and scroll](./overlays.md#dialog--height-and-scroll)), unless an `Input` or `Textarea` of its own focuses itself on open. The field claims the keyboard only if it mounts with the dialog; one that arrives later finds the keyboard already closed.

**The actions row never scrolls.** `AlertDialogFooter` is partitioned out of the scroll region and pinned under it, so a consent gate can be answered however long its body runs. This is where AlertDialog diverges from [Dialog](./overlays.md#dialog--height-and-scroll), which scrolls everything it is handed: the partition is possible only because every consumer renders the footer as a **direct child** of `AlertDialogContent`. A footer returned from inside a body component is invisible to the primitive and scrolls with the body. The embedder swap dialog was the one consumer in that shape and no longer is: its stage panes render body only, and the single footer is the content's own child, switching its buttons per stage. `alert-dialog-footer-placement.test.ts` holds the contract mechanically, since nothing types or throws when a footer drifts back inside a pane.

The consumer that forced the cap is the [crash recovery modal](../../generation-pipeline.md#recovery-modal): one sentence per orphaned pipeline run across every story, uncapped, in a gate whose only exit is its own OK button.

**Verified on native.** Measured on an Android emulator at 1080x2400 (`app/dev/alert-dialog.tsx`, 2026-09-03): the panel settled at exactly 2160px, the body scroller clamped at the panel edge, the last row was reachable, and both action buttons held identical bounds across a full scroll.

## Destructive CTA via Button composition

The destructive variant lives on Button, not AlertDialog. Use the radix `asChild` pattern to swap a Button into the action slot:

```tsx
<AlertDialogAction asChild>
  <Button variant="destructive">Delete entries</Button>
</AlertDialogAction>
```

Default (non-destructive) actions use the same pattern with `variant="primary"` (Button's default). `AlertDialogCancel` defaults to `secondary` (the project's bordered/neutral variant — equivalent to the baseline's `outline`); consumers override via the same asChild pattern when needed.

No `tone` / `severity` prop on AlertDialog itself — the variant axis would duplicate Button's, and the asChild composition is idiomatic across rn-primitives.

## Busy

A dialog whose actions disable while it works (a save in flight, a removal, a gate) passes `busy` to `AlertDialogContent`. On web the focused action blurs the moment it disables, and with every action off there is nothing to hand focus to, so the dialog takes it and Tab stays inside ([a control that disables under focus drops focus on web](../../implementation/lessons-learned/rnweb-disabled-under-focus-blurs.md)).

## Over an open Popover

A confirm opened over a Popover that stays open under it passes
`aboveOpenPopover` to `AlertDialogContent`; the
[branch delete confirm](../screens/reader-composer/branch-navigator/branch-navigator.md#delete-confirm)
is the one today. On web a Popover's overlay sits at `zIndex` 100, so a
Popover opened inside a Dialog paints above it
([RN-Web Views are stacking contexts](../../implementation/lessons-learned/rnweb-view-stacking-context.md)),
which would leave a held Popover painting over the confirm. The flag
lifts the dialog's overlay to 110. Native is unaffected, and every other
AlertDialog keeps its order, so a Popover opened over one still paints
above it.

## Copy contract

- **Title ends with `?`** — consent-gate signal. `Delete from entry <N>?`, `Switch calendar to <name>?`.
- **Body** — one-sentence framing + optional impact list (bulleted) or structured sub-warning blocks.
- **Buttons** — `Cancel` (left, `secondary` Button variant) + verb-shaped action (right, `destructive` or `primary`). Verbs: `Delete entries`, `Switch calendar`, `Delete branch`. Avoid generic `OK` / `Confirm`.
- **Esc (web) or hardware back (native) = Cancel; an outside click does nothing** (Radix AlertDialog blocks it). Don't override.

## Animation

- **Native** — reanimated `FadeIn.duration(200).delay(50)` / `FadeOut.duration(150)` on the overlay. Already wired in the baseline.
- **Web** — fade-in via the existing `animate-fade-in` keyframe ([`tailwind.config.js`](../../../tailwind.config.js); shared with Sheet / Popover / Select dropdown). No zoom — fade-only.

## Storybook

`Primitives/AlertDialog` — basic two-button, destructive (rollback shape with impact list), structured sub-warnings (calendar swap-warning shape), long-content informational, ThemeMatrix, and `TallContent`, which asserts the cap and that the actions row sits outside the scroll region and does not move when the body is scrolled to its end.
