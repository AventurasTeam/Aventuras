# Data-affordance patterns

Shared modals + import/export plumbing reused across surfaces.
Sister patterns to [`entity.md`](./entity.md),
[`lists.md`](./lists.md), and [`forms.md`](./forms.md).

Used by:

- [World panel · ⋯ → View raw JSON](../screens/world/world.md#detail-pane--raw-json-viewer)
  (raw JSON viewer)
- [World per-row import](../screens/world/world.md#per-row-import)
  (import counterparts: Blank / From JSON)
- [Plot panel · ⋯ → View raw JSON](../screens/plot/plot.md#detail-pane--raw-json-viewer)
  (raw JSON viewer)
- [Plot per-row import](../screens/plot/plot.md#manual-creation--per-row-import)
  (import counterparts for threads / happenings)
- [Vault calendars · ⋯ → View raw JSON](../screens/vault/calendars/calendars.md#detail-head)
  (raw JSON viewer)
- [Vault calendars · + Add calendar ▾](../screens/vault/calendars/calendars.md)
  (import counterparts: Clone built-in / From JSON / From scratch)
- [Story list · Story import](../screens/story-list/story-list.md#story-import)
  (import counterparts for stories)
- [Diagnostics Hub · Logs tab — row expansion](../screens/diagnostics/diagnostics.md#row-expansion--tablet)
  (JSONBlock inline-use on tablet+ for expanded row payloads;
  Raw JSON viewer Sheet on phone tap-to-open)
- [Diagnostics Hub · Call log — row expansion](../screens/diagnostics/diagnostics.md#row-expansion--tablet-call-log)
  (JSONBlock inline-use on tablet+ with Request / Response /
  Error sub-section split; Raw JSON viewer Sheet on phone
  tap-to-open with state-adaptive content)
- [Diagnostics Hub · Delta log — delta record inspection](../screens/diagnostics/diagnostics.md#row-tap-behavior)
  (Raw JSON viewer Sheet on row body tap, both desktop and
  phone, on the whole stored delta; header
  `Delta · <op> · <target> · <time>`)
- [Diagnostics Hub · Per-turn inspector — detail pane](../screens/diagnostics/diagnostics.md#detail-pane-composition-per-turn-inspector)
  (Raw JSON viewer Sheet from a Deltas row at every tier, and from a
  Calls or Logs row in its two-line form, on phone and in a narrow
  pane; `JSONBlock` inline in a wide pane)
- [Memory probe · Queries and the score tables' row detail](../screens/memory-probe/memory-probe.md#queries-tab)
  (`JSONBlock` for the keyword scan text and the text a row was priced on;
  the viewer's Sheet, with a title and a body of its own, for a row's
  detail)
- [Story Settings · Advanced tab](../screens/story-settings/story-settings.md#two-sections-under-one-roof--wizard-editable-vs-post-creation-tuning)
  (Raw JSON viewer on the story's stored settings and definition, from
  `View raw settings JSON`)

---

## Raw JSON viewer — shared modal pattern

Every "View raw JSON" affordance (World ⋯, Plot ⋯, story-list ⋯,
future surfaces) opens **the same right-anchored drawer**. One
component reused everywhere; no per-surface variants.

**Shape:**

- Tablet / desktop: right-anchored drawer, ~440 px wide (matches
  reader peek drawer dimensions for visual consistency).
- Phone: tall bottom sheet — 440 px right-anchored doesn't fit phone
  widths, so the drawer swaps to the bottom-sheet shape used
  elsewhere for phone-tier overlays (Select's phone swap, etc.).
- Header: `Raw JSON · <row name>` + close `×`.
- Body: pretty-printed JSON of the row + nested fields merged
  (e.g. entity row + `state` JSON; happening row + involvements +
  awareness summary). Monospace, indented, low-fi syntax tone in v1
  (real syntax highlighting with visual identity).
- Top-right: **Copy** button. It confirms as every copy in the app
  does: a `Copied.` toast, none on Android 13 and later where the OS
  confirms the copy itself, and an error toast wherever the write
  fails (`lib/clipboard`).
- Footer hint: `Edit raw — coming later` (disabled placeholder).

**Host slots.** The one component takes three optional slots, at
every tier, the right drawer and the phone sheet alike. They are
slots on the shared viewer, not per-surface variants:

- **A title** (`title`) replaces the whole header text: no
  `Raw JSON ·` prefix and no row name. It wraps to two lines at most,
  and may break after a `.`, `_` or `/`.
- **One header action** (`headerAction`): a text button in the
  header, beside the close `×` where there is one. A press closes
  the viewer, then acts.
- **No footer hint** (`editHint={false}`), for a record that will
  never be edited.

A host may also say where focus goes when the viewer closes
(`onCloseAutoFocus`). Only the right drawer reads it, on web.

The viewers of the Diagnostics Hub's Call log, Logs and Delta log
rows are titled `HTTP · <method> · <host> · <time>`,
`Log fields · <kind> · <time>` and `Delta · <op> · <target> · <time>`
and drop the hint, since a call, a log line and a delta are never
edited. They carry a header action only where the row's host gives
one.

**Read-only in v1.** Edit-mode (raw-edit + zod-validate on save) is
deferred to a follow-up.

Esc / × closes the drawer. The viewer belongs to the row it opened
on, so switching to another row closes it.

### JSON content block — inline use

The drawer / Sheet body content (pretty-printed JSON + Copy
button at top-right) is the reusable shape; the drawer chrome
(header, footer hint) wraps it. Copy sits on a line of its own above
the text, which takes the block's full width, at every tier. An array
of numbers, such as an embedding, prints on one line, in Copy too.

The same content block also lands inline as the expanded body of
accordion-style row expansion — notably
[Diagnostics Logs row-expand on tablet+](../screens/diagnostics/diagnostics.md#row-expansion--tablet)
— without the drawer wrapper.

Inline use renders the JSON content directly within the host row's
expanded area: no header (the host row supplies the identifier),
no footer hint, no close affordance (the row's chevron handles
collapse). Copy button stays. Same monospace + indentation + low-fi
syntax styling as the drawer.

A host may also compose a viewer's body from `JSONBlock`s itself
(`children`), as the Call log's sectioned expansion does; each
block keeps its own Copy, named for its block (`copyLabel`). For
content that isn't JSON, such as an event-stream body, the block's
text form (`text`) shows the string verbatim, in the same monospace
with the same Copy, never as a quoted JSON string. A string passed as
`data` is still JSON.

Implementation note: factor the JSON content into a `JSONBlock`
sub-component (its own file under `components/ui/`) that both the
inline use and the drawer / Sheet wrap. Single source of truth for
the formatting + Copy affordance.

---

## Import counterparts — file-based + Vault

Every export affordance has (or will have) a file-based import
counterpart. Two parallel paths into the app: **file imports**
(JSON / `.avts`) and **Vault** (in-app library, deferred). Both
target the same "add to story" actions; they're parallel, not
exclusive.

**Aventuras file format:** `.avts` is the canonical extension across
all import/export content (stories, calendars, entities, lore,
threads, happenings, future packs / scenarios / templates) — same
envelope, kind-tagged via the `format` field. Full convention spec
(envelope shape, version handling, per-UI gated rejection) lives at
[`data-model.md → Aventuras file format`](../../data-model.md#aventuras-file-format-avts).

**Legacy `.avt` import** (from the old app) is supported for
migration. The import flow needs its own design pass — see
[`parked.md → Legacy .avt migration import`](../../parked.md#legacy-avt-migration-import).

**Per-row import (entity / thread / happening / lore).** Each list
pane's `+ New X ▾` affordance is a menu offering:

- `Blank` — opens the form in create mode, empty.
- `From JSON file…` — opens the
  [`ImportDialog`](./import-dialog.md) configured for the row's
  kind. File pick or clipboard read, envelope meta-check, zod
  payload validation. Mismatch fails with a friendly error rather
  than a partial save.

No `From Vault…` option in v1: the vault holds no entity, lore,
thread or happening content, so the menu doesn't advertise a source
nothing can enable. It returns with that content type
([`parked.md → Vault parent shell`](../../parked.md#vault-parent-shell));
the first vault content type, calendars, has its own editor at
[vault/calendars](../screens/vault/calendars/calendars.md).

**Validation contract:** all imports (story-level or row-level) pass
through the same zod schema that protects writes. JSON that doesn't
parse cleanly fails — categorical meta-error for envelope-shape
problems, field-level summary + expandable details for payload-shape
problems. No "merge what works, ignore what doesn't" path. The
canonical pipeline + error UI lives in
[`import-dialog.md`](./import-dialog.md).

**Full backup restore** lives in
[App Settings · Data](../screens/app-settings/app-settings.md#app--data)
(tab chrome ships disabled/stubbed in M7.1; full backup and restore
wire in M9.3).
