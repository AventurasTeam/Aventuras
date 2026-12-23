# Collision resolution

Two co-designed compounds that together surface and resolve
`name_collision_flag` on entity rows. The feature spec — what
collisions are, when the flag fires, what each resolution writes —
lives in
[`world.md → Collision review and entity merge`](../screens/world/world.md#collision-review-and-entity-merge).
This doc settles the **compound shapes**: component split, API,
merge-body state machine, diff computation.

Used by:

- [World panel](../screens/world/world.md#collision-review-and-entity-merge)
  — entity rows surface the collision flag; the Resolve action
  routes through `CollisionResolveDialog`.

- **`CollisionListRow`** — wraps the shipped
  [`ListRow`](../component-inventory.md#compounds--shipped) with
  a below-row warn-tinted collision strip carrying a `Resolve →`
  button and a jump-to-other link. ListRow itself stays unchanged.
- **`CollisionResolveDialog`** — three-body-mode modal
  (Merge / Rename / Keep as distinct) built on the `Dialog`
  primitive. Pure View; caller supplies an async `onResolve` driver.

## Why a separate compound, not a ListRow extension

The
[entity row indicators rule](./entity.md#entity-row-indicators--four-orthogonal-channels)
fixes four orthogonal channels on the pan-domain row (lead badge,
status pill, scene-presence, recently-classified). The collision
strip is a different shape: a row-conditional **below-row appendage**
with its own tap targets — not a slot, not a tint, not a stripe.
Adding it as a fifth channel on ListRow would conflate two concerns:
ListRow stays a single Pressable with internal slots, and the strip
is a sibling element outside that Pressable.

Composition wins:

- ListRow's pan-domain shape stays unchanged. Every other consumer
  (Plot, Story Settings, Memory Probe, Story List) imports the same
  primitive untouched.
- The wrapping compound owns the warn-tint contract for the strip
  and the Resolve button — concerns that don't belong on a generic
  list row.
- At v1 the only call site is the World list-renderer's flagged-row
  branch. Consumers without collision flags use plain ListRow.
- Naming stays pan-domain (`CollisionListRow`, not
  `EntityCollisionRow`): the strip's contract isn't entity-specific
  even if v1 only fires for entities. Lore's immunity to the flag is
  enforced at the call site, not in the type system.

## `CollisionResolveDialog`

### Dialog props

```ts
type CollisionResolveDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  entityA: EntitySummary // older by createdAt; default canonical
  entityB: EntitySummary // newer
  /** The row whose flag names the other, preferring the one the strip was opened from: the header names it first, and `reason` is its. */
  flaggedId: string
  /** That row's `name_collision_reason`, for the reason line. */
  reason: CollisionReason // alike | ambiguous | distinct | duplicate | in-scene | name-taken | no-signal | same-parent | unplaced
  /** The shared parent's name, for the `same-parent` reason line; absent at the root. */
  parentName?: string
  /** Rejects with an Error whose message is user-facing text; the dialog shows it inline. */
  onResolve: (resolution: Resolution) => Promise<void>
  /** Set while a write is gated (a turn in flight): every submit disables and shows it. */
  blockedReason?: string
  /** Whether a row outside the pair already has `name`; Rename warns under that field. */
  isNameTaken?: (name: string) => boolean
  /** Rows the branch's entries name, by the lead flag or a lead stamp: one held row is the fixed canonical; with both held, Merge is unavailable and the dialog opens on Rename. */
  heldIds: readonly string[]
}
```

The caller sorts by `createdAt` before passing, matching the spec's
"older = default canonical" rule. The dialog never reorders
internally — caller data is the source of truth. A row the branch's
entries name, by the lead flag or an entry's lead stamp, overrides
that default: the caller marks which rows are held, a held row is the
canonical and the picker can't change it, and with both rows held the
pair can't merge
([`world.md → Merge`](../screens/world/world.md#merge)). `heldIds` is
required. World takes it from `useCollisionResolve`, which hands over a
dialog only once the open's held read has landed and never after a
failed one, so the picker never shows free. Only a character can be
held, so a pair of any other kind opens at once with none and no read.

The header, the reason line and the basis line follow
[`world.md → Resolve dialog`](../screens/world/world.md#resolve-dialog).
The header and the basis line read the pair's match from
`namesakeBasis` (lib/world): the classifier's namesake rule applied to
the two rows' current names and keywords, answering same name, one
name inside the other, or a keyword hit. They are derived, not stored,
so a rename that keeps the pair matching re-derives them.

A refusal shows inline until the user answers it: the next submit,
a mode switch, or any merge choice changed (canonical, field or
chip) clears it.

The dialog is 42rem wide from `sm` and 56rem from `lg`, so the merge
table's columns have room: 672 and 896 px on web, 588 and 784 dp on
native, where NativeWind's rem is 14. Below `sm` (the phone tier) it
keeps the `Dialog` primitive's side margin, and the title and mode
picker stay fixed while the reason, basis and description lines
become the first block of the scrolling body, so the merge choices
keep their room. Wider tiers keep the fixed header. Those lines
together are the dialog's accessible description.

### Entity projection

```ts
type EntitySummary = {
  id: string
  kind: EntityKind // from lib/db, as are Entity and InjectionMode
  createdAt: string // ISO
  name: string
  description?: string
  status: Entity['status']
  retiredReason?: string
  injectionMode: InjectionMode
  priority: number
  tags: string[]
  keywords: string[]
  state: Record<string, unknown> // whole-side; no per-field diff in v1
  relationCounts: {
    awarenessRows: number
    involvements: number
    /** This side's relationship rows except the one joining the pair. */
    relationships: number
    /** A relationship row joins the two sides; the merge drops it. */
    joiningRelationship: boolean
    /** Holders that will drop the item count; the pair partner doesn't. */
    inverseRefs: number
    embeddings: 0 | 1
    /** Dropped with the merge: the entity's translations and its relationships'. */
    translationRows: number
    /** Items this side carries that nothing else holds or places. */
    unheldItems: number
    /** What gives way when this side loses (`MergeOverlap`, lib/world). */
    overlap: {
      awareness: number
      involvements: number
      relationships: number
      holdersLosingItem: number
      /** 1 when the other side sits under this side; the merge leaves it unplaced. */
      canonicalRefs: number
      /** Only when the other side is an unplaced place: whether it takes this side's placement. */
      canonicalPlacement?: 'takes-loser' | 'stays-unplaced'
    }
  }
}
```

Each side carries its own `relationCounts`. The merge body's
relations-summary block shows the **non-canonical**'s counts (what
the merge carries over or drops), so toggling canonical flips the
displayed counts to the other side. The World consumer builds both
sides from the stores: link counts with the entity cascade's own
predicates, less the rows whose other end the branch no longer has
(the merge doesn't move them), inverse refs across the six ref
fields without the pair partner (a ref between the two collapses
rather than moves), `embeddings` as 1 when the row isn't
`embedding_stale`, and `overlap` as what gives way rather than
moves: this side's awareness rows and involvements in a happening
the other side is in, each of its involvements after its first in
one happening, its relationships with a character the other side
relates to, for an item its holders who lose it because the other
item already has a position, and in `canonicalRefs` the other
side's own ref to this side (a location parented under it), which
the merge drops, leaving the merged row unplaced since a place can't
contain itself. `canonicalPlacement` says whether an unplaced other
side takes this side's placement or stays unplaced
([`world.md → Merge`](../screens/world/world.md#merge)).

`state` is opaque (`Record<string, unknown>`). The dialog only
deep-equals it to decide whether to render the inline note
("follows the canonical row · edit on detail pane after merge").
Per-field traversal inside `state` is out of scope per the v1
limitation in
[`world.md → Merge`](../screens/world/world.md#merge).

### Resolution shape

```ts
type Resolution =
  | {
      mode: 'merge'
      canonicalId: string
      fromOther: readonly ScalarField[]
      deselectedTags: readonly string[] // as the chips show them, cleaned
      deselectedKeywords: readonly string[] // normalizeTerm keys
    }
  | {
      mode: 'rename'
      renames: Array<{ id: string; newName: string }> // 1 or 2 entries
    }
  | { mode: 'keep' }

// lib/world's MERGE_SCALARS: name, description, status,
// retiredReason, injectionMode, priority
type ScalarField = MergeScalar
```

`fromOther` names the divergent fields the merged row takes from
the non-canonical row, in the fixed field order; every other field
keeps the canonical's value, so nothing in the resolution depends on
which column a side sat in. A field that stopped diverging while the
dialog was open isn't sent.

The merge sends the terms the user dropped, never the final lists.
The action builds those in the tick of its gate check, from the rows
as they are then (`mergedTerms`, lib/world): the union of both rows' terms
minus the dropped, each term cleaned (whitespace runs collapsed to one
space, trimmed, NFC), keywords de-duplicated under the normalization
`matchTerms` uses so a case variant does not survive as a second
entry (a shared one in the canonical's spelling), tags de-duplicated
exactly. When the two names differ, the name the merge doesn't keep
(the canonical's when `fromOther` holds `name`, else the
non-canonical's) joins the keyword union, unless the merged row already
answers to it through its kept name or a keyword in the union; a drop
of it is sent like any other. Each list keeps the canonical's own entries
in their stored order, then the other row's remaining additions
sorted, and a list that comes out equal to the canonical's, cleaned and
de-duplicated as the union does, isn't written. Dropping every term is
allowed (the entity becomes untagged). Only drops among the chips still
shown are sent: when the two sides come to agree on a list while the
dialog is open, its chips go and so do its drops.

The rename array is sparse: only entities whose name actually
changed are included, trimmed. Validation: a name must change, both
trimmed names must be non-empty, and they must stop matching by name
(neither the same `normalizeTerm` name nor one name's words inside the
other's), so a case-only change still collides. Keywords don't count,
since the form edits names only. The action refuses `invalid-rename`
otherwise.

### Divergence computation

`computeDivergence` is pure:

```ts
type DiffPayload = {
  divergentScalars: ScalarField[]
  tags: { onlyInA: string[]; onlyInB: string[]; both: string[] } | null
  keywords: { onlyInA: string[]; onlyInB: string[]; both: string[] } | null
  stateDivergent: boolean
}
```

- **Scalars** — strict equality (`===`). `description` is not
  whitespace-normalized. The right way to converge cosmetic
  whitespace differences is to edit one side in the detail pane,
  not paper over divergence at the dialog level.
- **Keywords** — partitioned like tags, but by `normalizeTerm`: a
  case variant on the other side is the same keyword, and the
  partition is `null` when both sides hold the same keywords under
  normalization. Blanks drop. A keyword only one side holds shows in
  that side's first spelling, cleaned; a shared one shows, and is
  written, in the canonical's spelling. The deselect follows the
  keyword, not its spelling. Unioned by the same rule. Tags still
  compare exactly.
  They are retrieval-targeted rather than decorative, so
  taking the canonical side's set alone would silently narrow what the
  merged entity can be matched by — the losing side's aliases are
  exactly the references prose already used for this character. See
  [`retrieval.md → Keywords schema`](../../memory/retrieval.md#keywords-schema).
- **Tags** — partitioned into `onlyInA` / `onlyInB` / `both`, after
  the cleaning and blank-drop the merge writes them with. `null` when
  both sides have identical tag sets (order-independent).
- **State** — structural deep-equal: sort keys, compare leaves.

`divergentScalars` preserves a fixed field order
(name, description, status, retiredReason, injectionMode, priority)
for stable rendering — order isn't data-dependent.

### Merge reducer

```ts
type MergeState = {
  canonicalId: string
  /** Fields taken from the non-canonical row. */
  fromOther: ReadonlySet<ScalarField>
  deselectedTags: string[]
  /** `normalizeTerm` keys, so a deselect follows the keyword across spellings. */
  deselectedKeywords: string[]
}

type MergeAction =
  | { type: 'pick-canonical'; id: string }
  | { type: 'pick-field'; field: ScalarField; fromOther: boolean }
  | { type: 'toggle-tag'; tag: string }
  | { type: 'toggle-keyword'; keyword: string }
  | { type: 'reset'; defaultCanonicalId: string }
```

Transition rules:

- **`pick-canonical`** — empties `fromOther`: every divergent
  scalar resets to the new canonical's value. Matches user
  expectation ("this side wins by default; override per field"),
  and keeps the relations-summary's "loser → canonical" framing
  consistent.
- **`pick-field`** — takes a single scalar from the non-canonical
  row, or gives it back to the canonical's value, without touching
  the canonical or other choices. The view says which: a pick of the
  canonical's column is `fromOther: false`.
- **`toggle-keyword`** — same shape as `toggle-tag`, against
  `deselectedKeywords`; the reducer normalizes the keyword to its
  key.
- **`toggle-tag`** — adds or removes a tag from `deselectedTags`.
  The chips are derived in the view, not stored: `mergedTerms` of
  the two rows with nothing dropped, so they show in the order the
  merge writes ([Resolution shape](#resolution-shape)).
- **`reset`** — re-initializes when the pair's ids change, and when
  the held row changes, to the new `defaultCanonicalId`. Each open
  mounts the dialog fresh, since World mounts it only once that
  open's held rows are known, so in practice the reset fires on a held
  change while the dialog stands: a lead set or unset under it.

Initial state: `canonicalId` = `defaultCanonicalId` (the held row
when one row is held, else A), `fromOther` empty, and
`deselectedTags = []` and `deselectedKeywords = []`.

### Submit-enabled rules

- **Merge** — enabled once the canonical is picked, unless both
  rows are held: then Merge is unavailable and the dialog opens on
  Rename. Init defaults the canonical, so otherwise this is true
  from open, and the user cannot get stuck in an un-submittable
  state.
- **Rename** — enabled when a name changed, both trimmed names are
  non-empty, and they no longer match by name
  ([Resolution shape](#resolution-shape)). A case-only change still
  collides, and leaving both names as they are never enables it.
- **Keep** — always enabled.
- **Blocked** — while `blockedReason` is set, every submit
  disables and the reason shows under the footer. The caller's
  action refuses a write in flight regardless.

### Bodies

**Merge** renders in order:

1. **Canonical picker** — segment toggle (Select primitive in
   segment mode) with two options:
   `<A.name> · Older · <relative time>` /
   `<B.name> · Newer · <relative time>`, the wall-clock relative time
   History renders (`relativeTimeLabel`). The side word tells apart
   two rows created within one relative-time bucket. The options carry
   no canonical marker and keep their text on a flip: the selection,
   under the label "Canonical (this row survives)", marks the surviving
   row. On phone the picker renders as full-width radio rows, since a
   half-width segment label clips.
2. **Divergent-field table** — one row per divergent scalar, a
   `radiogroup` named by the field label with a radio for A's value
   and one for B's, each radio named by its side caption and its
   value. Identical fields are omitted entirely. Empty when no
   scalars diverge. Where the choices sit side by side (web above
   phone), each is a bordered card that grows with its value, and a
   header row names the sides `Older · <relative time>` /
   `Newer · <relative time>`, the canonical's with the `· Canonical`
   suffix; on stacked tiers (phone, or any native tier) each choice
   carries its side's caption itself instead, without the suffix. From the keyboard a field is
   one tab stop, on its checked radio: Space checks the focused radio
   and the arrow keys move the check.
3. **Keyword union** (when `diff.keywords != null`, or the merge
   would add the name it doesn't keep) — single row
   labeled "Keywords", identical in shape to the tag row below it and
   rendered directly above it.
4. **Tag union** (when `diff.tags != null`) — single row labeled
   "Tags". Renders all tags from the union as chips, in the order
   the merge writes them (the canonical's in stored order, then the
   other row's additions sorted), so the order follows a canonical
   flip; each chip has an inline `×` to deselect. Deselected chips render in a
   strikethrough / dimmed variant and can be re-selected.
5. **State JSON note** (when `stateDivergent` is true) — inline
   muted text: "`state` will follow the canonical row · edit on
   detail pane after merge."
6. **Relations summary** — read-only block showing non-canonical's
   counts: awareness rows, involvements, relationships, inverse
   refs, embeddings, items left unheld, and translation rows as
   dropped. Footnotes, each shown only when its count is non-zero:
   awareness rows the canonical already has (it keeps its own, the
   duplicates drop), involvements that are duplicates because the
   canonical already takes part in their happening or because they
   repeat one of the non-canonical's own (the first moves),
   relationships with a character the canonical already relates to
   (it keeps its own views, taking the duplicate's only where blank),
   holders who lose an item because the canonical item is already
   held or placed, the relationship between the two being dropped,
   and the canonical sitting under the non-canonical location, which
   loses that parent and becomes unplaced since a place can't contain
   itself. A canonical already unplaced gets one more: that it takes
   the non-canonical's place on the map, or that it stays unplaced.
   Counts re-derive when canonical flips.
7. **Footer** — `[ Cancel ]` ·
   `[ Merge into the <older|newer> <canonical-name> ]`. The primary
   button echoes the canonical pick, side and name, so the
   destructive direction is obvious.

**Rename** — two stacked text inputs, one per entity, labeled
`Older · <relative time>` / `Newer · <relative time>`. Each input
initialized to the entity's current name. Inline help states the
rule: it names the failing rule only once a name was touched and
fails it, and otherwise (untouched, or valid) shows the plain
prompt to change a name.
Footer: `[ Cancel ]` · `[ Save renames ]`.

**Keep as distinct** — single muted paragraph, verbatim from
[`world.md → Keep as distinct`](../screens/world/world.md#keep-as-distinct):
the same-name panel, or the partial-pair one when the names differ;
footer: `[ Cancel ]` · `[ Keep as distinct ]`.

**Phone tier and native tiers** — the dialog stays a Modal on
phone. In the merge table, which stacks on these tiers, prose
values (`description`, `retiredReason`) clamp to 3 lines, and
tapping prose the clamp cuts expands that value in place, apart from
its radio's tap target; prose that fits offers no tap. An invisible
unclamped copy measures the full height, the same way on web and
native. Each radio shows an inline age caption under
its value, and is named by both (`Older · 3 days ago: active`).

## `CollisionListRow`

### Strip compound props

```ts
type CollisionListRowProps = {
  row: ListRowProps // forwarded verbatim
  // otherName: the stored partner's name.
  collision: { otherName: string; onJumpToOther: () => void } & (
    | { onResolve: () => void; resolveDisabledReason?: never }
    // Resolve stays visible but inert; the reason doubles as its tooltip and a11y hint.
    | { onResolve?: never; resolveDisabledReason: string }
  )
}
```

Forwarding `ListRowProps` verbatim keeps the row's contract intact.
The strip is rendered as a sibling `<View>` below the row's
`<Pressable>` — outside its tap surface so the strip's own buttons
own their tap targets cleanly. Resolve either acts or says why it
can't; an inert Resolve with no reason can't be expressed.

### Strip render

The compound stacks two children:

1. `<ListRow {...row} />` — the existing primitive, untouched.
2. `<View>` strip — `Tag tone="warning"` overlay surface, padded,
   with two children:
   - `<Pressable onPress={collision.onJumpToOther}>` rendering
     `⚠ Collides with <otherName>` (link styling, underlined).
   - `<Button>` labeled `Resolve →` (compact / secondary variant),
     wired to `collision.onResolve`, or disabled with
     `collision.resolveDisabledReason` as its tooltip and a11y hint.

The strip's tap surfaces are separate from the row's `Pressable`.
On phone, the strip's two children stack vertically if the layout
overflows; on tablet+ they sit on one row with the link taking
remaining width.

### Accessibility

The strip is a named group: `role="group"`,
`accessibilityLabel="Collision warning"`. Screen readers announce
row + group as siblings. Not `alert`: a collision is a standing state,
not an event, and an assertive live region on every flagged strip
would announce them all whenever the list mounts or a tier expands.
Not `region`: that would make each flagged row its own landmark.

## Out of scope

- **World top-bar `⚠ N need review` pill** — screen chrome; see
  [`world.md → Surfacing`](../screens/world/world.md#surfacing).
- **Collapsed-accordion `⚠ N` badge** — screen chrome on the World
  accordion groups.
- **3+ collision iteration** — multi-way collision orchestration is
  the caller's responsibility. The dialog handles 2-side merges
  only per
  [`world.md → Authorship and 3+ collisions`](../screens/world/world.md#authorship-and-3-collisions).
- **Disabled-while-generating gating** — the caller passes the
  strip `collision.resolveDisabledReason` and the dialog
  `blockedReason`; neither is aware of generation state itself. The
  [edit-restrictions rule](../principles.md#edit-restrictions-during-in-flight-generation)
  is enforced at the World consumer.
