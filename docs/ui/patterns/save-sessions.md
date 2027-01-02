# Save-session pattern

Cross-cutting interaction pattern for "edit a row, commit a batch."
Used wherever the user enters an editable surface, mutates fields,
and explicitly commits — World panel, Plot panel, Story Settings,
App Settings, and any future detail-pane surface that gates writes
behind explicit save.

Sister patterns: [`entity.md`](./entity.md) (entity forms that ride
this), [`forms.md`](./forms.md), [`lists.md`](./lists.md),
[`data.md`](./data.md).

Used by: every detail-pane editing surface — World panel detail
panes (entities, lore), Plot panel detail panes (threads,
happenings), Story Settings, App Settings, Vault calendar editor,
chapter-timeline expanded card edit, and any future detail-pane
surface that gates writes behind explicit save. One inline variant
rides it too: the reader's entry editor.

---

## Why explicit save (not autosave-on-blur)

Autosave-on-blur was rejected because it would (a) let a single
careless keystroke write a destructive change without friction, and
(b) produce delta noise (one `action_id` per field) that makes
CTRL-Z too granular. Explicit save bundles a coherent edit into one
reversible action.

---

## Session semantics

- **Session starts** on the first field edit (form becomes dirty).
- **Form-local state** is held by react-hook-form (already in
  stack); nothing writes to the Zustand store or SQLite until Save.
- **Tabs in a detail pane are within the session** — editing across
  an entity's Overview and Identity tabs on World is one session for
  the row.
- **A settings surface saves per tab.** On a surface with a tab rail
  (Story Settings, App Settings) one tab can be dirty at a time, and
  Save commits the shown tab's fields only, so a save never writes a
  field the user can't see. Every tab change while dirty raises the
  [navigate-away guard](#navigate-away-guard--global-intercept): a rail
  press, back to the tab list on phone, a breadcrumb segment, and a link
  that arrives while the surface is open. The change runs once the
  session is clean. A section reads stored values for whatever another
  tab owns.
  - **Form tabs and instant tabs.** A form tab rides the session. An
    instant tab's controls write at once, and it never shows a bar.
    Each surface's doc lists which is which.
  - **A form tab may hold write-at-once controls** — adding or deleting
    a row behind a confirm, `Test`, refresh, a self-contained block
    like Story Settings' Embedder, or a field whose write is its own
    logged change, like Story Settings' lead. They write at once and never count
    toward the bar.
- **Save commits** all session changes in one write. On surfaces
  whose rows are delta-logged — the World / Plot detail panes this
  pattern was written from — that is a set of deltas under a single
  shared `action_id`, and CTRL-Z reverses the entire session as one
  step. **Neither settings surface works that way:** `stories` and
  `app_settings` are both absent from the twelve tables
  [`deltas.target_table`](../../data-model.md#diagram) enumerates, so
  Story Settings and App Settings saves are direct writes with no
  delta and no CTRL-Z.
- **Discard** throws the session away without any writes.

---

## Save bar — the visible UI

A dirty session surfaces a **save bar** as a footer on the editable
pane. Shown ONLY when the session is dirty — clean state has no bar
(no chrome when reading).

Contents:

- Unsaved-change count + summary of which fields are dirty.
- **Discard** action (throws away the session).
- **Save** action (`Cmd/Ctrl-S` keyboard shortcut).

The bar is uniform across surfaces — same shape, same affordances,
same shortcuts. One component reused everywhere; no per-surface
variants.

**The shortcut stands down under a blocking overlay.** While a
Sheet, a modal dialog, a Select dropdown or a searchable picker is
open over the surface, `Cmd/Ctrl-S` writes nothing behind it, so a
draft can't commit without the choice still open in the overlay. The
key stays claimed rather than reaching the browser's own save dialog.
An informational popover, such as the save bar's own note, holds no
choice and leaves the shortcut live. The one overlay that answers
the key is the
[navigate-away guard](#navigate-away-guard--global-intercept), where
it is Save.

### Visual

Established across World, Story Settings, App Settings, and any
future surface using the pattern. The visual is part of the
contract — not a per-surface choice:

```
┌────────────────────────────────────────────────────────────────┐
│ ●  3 unsaved changes — description, visual.hair, traits  [Discard][Save⌘S] │
└────────────────────────────────────────────────────────────────┘
   warm-yellow background tint (#fff7dc); top border line
```

- **Background** — warm yellow tint (`#fff7dc`), reads as a sticky
  note over the surface chrome. Border-top (1px line) separates
  it from the panel content.
- **Layout** — single row, `justify-content: space-between` —
  dirty-note left, actions right.
- **Dirty-note (left zone):**
  - Small amber dot (`#c94`, 8px circle) as a state indicator —
    one constant primitive across surfaces.
  - Text in muted warm tone (`#765`, 12px): bolded
    `N unsaved change[s]` followed by an em-dash and the comma-separated
    list of dirty field names. Field names are
    user-recognizable labels (`description`, `accent color`,
    `Fast tasks profile temperature`), not internal identifiers.
- **Actions (right zone):**
  - **Discard** — bordered button, neutral background.
  - **Save** — solid dark button with the keyboard hint inline
    (`⌘S` on macOS, `Ctrl+S` on other platforms, its `Ctrl` named in
    the UI's language), bold weight.

**Surface-specific informational notes** (e.g., calendar editor's
"saving propagates labels to N stories using this calendar") layer
in as a small `⚠` icon after the field list — a hover tooltip on
desktop, and a tap or click opens the same text in a popover, which is
how it reaches phone users (see
[`touch.md → Tap-to-tooltip on inert chrome text`](../foundations/mobile/touch.md#tap-to-tooltip-on-inert-chrome-text)).
A single primitive, never a second row. The visual contract stays
single-row across surfaces.

**Positioning** — the save bar is a flex item at the bottom of the
editable pane, a **sibling of the pane's scroller rather than a
child of it**. It stays anchored to the pane's bottom edge no
matter how long the form is. On tablet and desktop it spans the
editable pane only — never the rail or the surrounding chrome. On
phone, where a two-pane surface collapses to one pane at a time, the
bar sits on the detail pane it belongs to, and the collapse back to the
list is guarded, so the list state never holds a dirty session; see
[`touch.md → Save bar on phone`](../foundations/mobile/touch.md#save-bar-on-phone).
Pinned by layout — the scroller is the flex sibling that shrinks —
not by `position: sticky`.

**Save success → toast.** On a successful save the bar disappears
and a `toast.success` fires (`Saved.` or surface-specific copy).
The bar disappearing is feedback, but a top-anchored success toast
reinforces the signal — useful on long-form surfaces where the
save bar is far from the user's gaze. See
[`toast.md`](./toast.md) for the primitive contract.

### Invalid draft

A section can report that its draft cannot be written — Story
Settings' suggestion-categories editor does this for a label
collision (see
[`story-settings.md → Suggestion categories`](../screens/story-settings/story-settings.md#suggestion-categories)).
When it does, the surface refuses the save: **Save and the
`Cmd/Ctrl-S` shortcut both disable**, and the reason renders in the
same `⚠` slot the informational notes above use — a second kind of
content for the one slot, not a second state. In a detail pane with
tabs, an issue whose field lives on a tab is prefixed with that
tab's name (`Settings: …`, `Body: …`) so the user can find the
invalid field without hunting every tab.

**The slot carries session state, not field consequences.** Both kinds
of content it takes describe the session as a whole — this draft can't
be written, this surface is gated. A consequence that belongs to a
particular field ("this replaces the current text", "this rewrites the
prompt on the next turn") does NOT go here: it belongs to the
tab-level warn-box before the edit, or a save-time confirmation at the
commit, where there is room for a readable sentence and where it
reaches phone users, who get no tooltip. The slot is also ranked —
invalid draft outranks hard gate — so a note can never displace the
one explaining why Save is dead.

**Discard and Cancel always stay live.** An invalid draft must never
trap the user — they can always throw the session away or leave it
alone. The [navigate-away guard](#navigate-away-guard--global-intercept)
follows the same rule: its Save button disables and carries the same
reason, so Discard and Cancel remain the two exits.

---

## Navigate-away guard — global intercept

A dirty session is protected against **any user action that would
silently discard it**, not just navigation events. Whenever the
user does something whose completion would lose the unsaved
changes, a confirmation modal intercepts:

> **Unsaved changes**
>
> Save / Discard / Cancel

Three actions, no implicit default:

- **Save** (`Cmd/Ctrl-S`) — commit the session, then proceed with
  the action.
- **Discard** — throw the session away, then proceed with the
  action.
- **Cancel** — keep the session and stay on the current surface.

**Intercept categories** (the "intent to leave" can be any of):

- **Selection change within the surface** — picking another row in
  a master-detail list (World, Plot), switching tabs on a settings
  surface, opening a different entity via the Browse rail or peek
  drawer, switching the active branch in the reader. Not a navigation event; just a state change that
  would replace the dirty surface's content.
- **In-app navigation** — clicking a navigation link, ← Return,
  Actions-menu route jumps, anything that fires a router event
  leaving the surface.
- **Window-close intent** — electron window-close or the web
  `beforeunload` event on page close / refresh.
- **Starting a chapter close** — `Close chapter…` from the Actions
  menu or the Timeline's in-progress card, the reader popover's
  `Close chapter manually` and an entry's `Close chapter here`. The
  close writes the rows a dirty pane edits, so a Save after it would
  write the draft over the close's writes; the guard runs before the
  [close modal](../screens/chapter-timeline/chapter-timeline.md#chapter-close-modal)
  opens.
- **Running the classifier by hand** — `Run classifier now` in Story
  Settings · Memory. The pass reads the stored settings, and no later
  pass reads its turns again, so an unsaved `Create mentioned places`
  would miss their places for good
  ([`classifier.md → Manual override`](../../memory/classifier.md#manual-override)).
- **Any other state transition that implicitly drops the dirty
  state** — closing a containing drawer/modal, sign-out actions,
  etc.

The guard is **global**: same modal, same copy, same actions
across every surface that uses the save-session pattern. The
intercept hooks are per-surface (a master-detail list wires the
row-click intent; a settings surface wires route changes; both
wire the window-close intent), but the user-visible UX is
identical. No surface gets to skip the guard while dirty.

**A leave asked for while a settings or a row Save is out waits for its
end.** The write can land under a field changed again meanwhile, one put
back on its stored value included: that reads clean until the store shows
the written one, and is an edit again after it. With such an edit the leave
stays behind the guard's modal; without one it goes, whether the write
landed or failed with nothing left to save. A create's Save is no
exception: its row opens with what was typed since the Save still in the
form, as edits over it. On a settings surface, a
change that saves the same, a space typed after a name, is no edit.
Neither is a field the Save doesn't write, put back on its stored value:
it follows the store. When a settings write lands but its store can't be
re-read, a field the Save writes, changed meanwhile, keeps the leave, and
so does any other left changed. App Settings can't show then whether one
put back on its old value is an edit; Story Settings, whose save hands
the story's row what it wrote, shows it as one. Over one that reads clean the modal's
Save would write nothing: it disables and says the screen is out of date,
as for an [invalid draft](#invalid-draft), and Discard and Cancel remain.
Another leave asked for while the modal is up waits with the first.

**A Save may ask one question before it writes.** A row session whose
Save has a consequence the user must agree to (a place's retire or
disable cascade,
[`world.md → Settings`](../screens/world/world.md#settings--entity-management-chrome))
parks the Save behind one dialog, however many lines it carries. While
the question is up the guard's modal stays shut. Cancel keeps the
draft and drops the leave intents that were waiting on that Save; one
raised while the question was up gets the guard's modal afterwards.
Confirming writes the draft as it stands, and the question stays up,
both buttons disabled and Escape or back ignored, until the write
settles: a write that lands clean releases the waiting intents, and a
failed one hands them back to the guard's modal with its reason.

**Window-close is the one intent that cannot always show this
modal.** On desktop it can: Electron's main process holds the
close, the renderer raises the normal Save / Discard / Cancel
dialog, and confirming releases the close — `useUnsavedChangesGuard`
wires both halves. In a browser it cannot: `beforeunload` cannot be
resumed once the handler returns, so the only available affordance
is the browser's own generic prompt. Surfaces get the modal
everywhere else; this one degrades by platform, deliberately.

---

## Quick-edit exception — peek drawer

The reader's peek drawer is the deliberate exception to the
session pattern: pencil edits on single text fields commit
immediately as one-field sessions (create the delta, write the
row, no save bar, no guard). Deep edits route to the World panel
where the explicit-save pattern applies.

---

## Where applied

- [World panel](../screens/world/world.md) — entity detail pane
  (one session per detail row).
- [Plot panel](../screens/plot/plot.md) — thread / happening detail
  pane.
- [Story Settings](../screens/story-settings/story-settings.md#save-session)
  — per-tab variant: one session per tab, the shown one's.
- [App Settings](../screens/app-settings/app-settings.md#save-session)
  — per-tab variant, with instant tabs that hold no session.
- [Chapter Timeline](../screens/chapter-timeline/chapter-timeline.md#save-session--per-card)
  — per-card variant: one session per chapter card, the expanded
  one's. Expanding another card, collapsing the open one,
  `Regenerate summary`, `Re-run close…` / Review's `Re-run…`, or
  `Delete…`, while the open one is dirty, fires the
  [navigate-away guard](#navigate-away-guard--global-intercept)
  (Save / Discard / Cancel). The bar sits in the card on tablet and
  desktop, and at the surface's bottom edge on phone.
- [Reader / composer](../screens/reader-composer/reader-composer.md#inline-edit-session)
  — inline-editor variant: one session per open entry editor, its own
  Save and Cancel in place of the bar. Every leave fires the
  [navigate-away guard](#navigate-away-guard--global-intercept) while
  the draft is dirty. Inside the reader, the other entries' actions and
  story undo and redo wait while an editor is open, rather than
  intercepting, since an undo can't take Save-then-proceed. A draft
  whose row leaves by a path no user action takes, such as a run's
  settle or an Android document crash, is dropped unprompted.
- [Vault calendars editor](../screens/vault/calendars/calendars.md)
  — editor surface uses the standard one-session-per-detail shape.
- Future master-detail surfaces inherit the pattern by default
  unless they declare a quick-edit exception like the peek drawer.
