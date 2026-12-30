# Entity row patterns

Row-shaped UI patterns shared across the reader's Browse rail, the
World panel's list pane, and (for the recently-classified accent
specifically) the Plot panel's list panes. Sister patterns to
[`save-sessions.md`](./save-sessions.md) (the edit-commit pattern
entity forms ride), [`forms.md`](./forms.md),
[`lists.md`](./lists.md), and [`data.md`](./data.md).

Anchors here are the canonical URL for these patterns — per-screen
docs link in.

Used by:

- [Reader · Browse rail](../screens/reader-composer/reader-composer.md#browse-rail--collapse--expand)
  (entity surfacing levels, row indicators, kind icons, filter
  chips, accordion grouping)
- [Reader · Peek drawer](../screens/reader-composer/reader-composer.md#peek-drawer--lead-affordance-for-characters)
  (entity surfacing — peek level; State-field composition projects
  from the World panel Overview tab)
- [World panel](../screens/world/world.md#tabs--per-kind-composition)
  (full row pattern, detail-pane composition, recently-classified
  accent — primary consumer)
- [Plot panel](../screens/plot/plot.md)
  (entity / happening row composition, recently-classified accent,
  accordion grouping)
- [Story list cards](../screens/story-list/story-list.md)
  (entity-list sort order rule)
- [Branch navigator](../screens/reader-composer/branch-navigator/branch-navigator.md)
  (pinned-to-top sort layer for current branch)
- [Wizard cast / lore lists](../screens/wizard/wizard.md#step-4--cast)
  (entity row composition + kind icons in step 3-4)

---

## Entity surfacing — three levels, same data

Same entity, three depths of UI:

1. **Browse rail** (reader right rail, ~300px) — list only, filter
   chips, scene indicator. Fast glance + row click.
2. **Peek drawer** (reader overlay, ~440px) — summary + quick edits
   (pencil icons on text fields). Opens on row click; Esc or × closes.
3. **World panel** (dedicated full-screen surface) — master-detail
   workshop. Left pane = filterable list. Right pane = single-entity
   detail with the standard tab skeleton (Overview / Identity /
   Carrying / Connections / Settings / Assets / Involvements /
   History; Carrying is character-only). See
   [Entity detail-pane composition](#entity-detail-pane-composition)
   below for the routing rules.

Peek drawer's footer link "Open in World panel →" routes to the panel.

---

## Entity kind indicators — icons, not text

Entity kind renders as a **square glyph icon** (22×22 box), not text.
Saves horizontal room in narrow rails; still categorical at a glance.

Wireframe placeholder glyphs:

| Kind      | Glyph |
| --------- | ----- |
| character | ☺     |
| location  | ⌂     |
| item      | ◆     |
| faction   | ⚑     |
| lore      | 📜    |

Visual identity (session 5) picked the canonical Lucide names for
this scratch table — see
[`foundations/iconography.md → Entity kind glyphs`](../foundations/iconography.md#entity-kind-glyphs).
Wireframes continue to render the scratch glyphs above per the
[wireframe-authoring rule](../../conventions.md#wireframe-authoring);
the iconography table is the implementation reference.

---

## Entity row indicators — four orthogonal channels

An entity row carries four orthogonal signals that share no visual
primitives — each owns its own channel so any combination renders
correctly, and every row has identical structure (no value-dependent
absence that makes "nothing shown" ambiguous):

- **Lead badge** (accent pill led by the filled `Star` glyph per
  [`iconography.md → Status / state`](../foundations/iconography.md#status--state),
  text mode-dependent): inline immediately after the name. Only present for the branch's lead character. Label
  is `You` in adventure mode, `Protagonist` in creative mode.
- **Status pill** (always shown, muted when active): on the far
  right. Every row carries one of `active` / `staged` / `retired`.
  Active takes the muted `default` tone; staged and retired take the
  filled `success` and `warning` tones per
  [`chips.md → Tag — tone vocabulary`](./chips.md#tag--tone-vocabulary).
- **Scene presence** (left-edge stripe): an in-scene row gets a
  3px green accent stripe along the left edge. Steady-state signal —
  "which rows matter right now."
- **Recently-classified** (background tint): rows the classifier
  (or any pipeline agent) touched in the last 1-2 turns get a
  faint theme-defined background tint that decays. Transient
  signal — the tint color is theme-authored per
  [`foundations/color.md → Recently-classified slot`](../foundations/color.md#recently-classified-slot);
  see [Recently-classified row accent](#recently-classified-row-accent)
  for the full rule, including what counts as "touched."

**Edge vs tint — load-bearing decoupling.** Scene-presence owns the
left-edge stripe; recently-classified owns the background tint. Both
can fire on the same row simultaneously (an in-scene character whose
state was just classifier-written) — `green left edge + info-blue
body tint` reads as both signals together with no contention. Future
row-level signals must claim a different primitive (right-edge,
inline badge, etc.) — these two are spoken for.

Applies to the reader's Browse rail AND the World panel's list pane.
CSS class convention: `.lead-badge`.

---

## Entity list sort order — static, four-layer

No user sort controls — list sort is rule-driven and stable:

1. **Layer 0 (lead pin, chars only):** when the current category is
   `characters`, the lead (if set) is pinned to the very top.
   Absolute override of all subsequent layers. Applies only to
   characters — other kinds have no lead concept.
2. **Layer 1 (status tier):** Active → Staged → Retired
   _(current → future → past, by narrative relevance)_
3. **Layer 2 (within Active only):** in-scene first, then
   not-in-scene
4. **Layer 3 (within each tier):** alphabetical by name

Applies to Browse rail and World panel list pane. Filter chips narrow
the set but sort still applies within the filtered subset. The lead
stays pinned unless the filter excludes them entirely.

---

## Browse filter chips

Mutually exclusive (single-select), rendered with the
[Chip primitive](./chips.md#chip--square-toggleable):
`All` / `In scene` / `Active` / `Staged` / `Retired`.

- `All` is the default and shows the full list with accordion
  grouping (see below).
- `In scene` is orthogonal to status.
- `Active` / `Staged` / `Retired` filter to one status tier.

Combining filters (e.g. "in-scene AND staged") is not supported in
v1; single-select keeps the UI simple.

### Accordion grouping on "All" view

When `All` is active, rows group under [Accordion](./accordion.md)
headers keyed on a **per-surface tier**, with click-to-collapse.
Each header shows name + count + chevron.

**Per-surface keys** (each per-screen doc names its own keys + which
tier defaults expanded):

- **World entities** → status tier (`Active` expanded /
  `Staged` collapsed / `Retired` collapsed). Working set first.
- **Plot threads** → status tier (`Active` / `Pending` /
  `Resolved` / `Failed`).
- **Plot happenings** → chapter bucket (`Current chapter` /
  `Earlier chapters` / `Out of narrative`).
- **Reader Browse rail** → the active category's panel key
  (World's status tier for the four entity kinds, Plot's thread
  tier or happening bucket), sharing that panel's session
  collapse state: a group collapsed in the rail is collapsed in
  the panel too.

The shared shape is "default-expand the working tier, collapse the
rest, session-scoped (not persisted), flatten to a single implicit
group when a non-All filter is active." Pattern lives here because
World entities adopted it first; Plot generalized to the keys above
without changing the rendering primitive.

On World, the lead pin wins over grouping: the lead renders pinned
above the tier groups whatever its tier and is not repeated in it, so
collapsing a tier never hides the lead (the Browse rail follows the
same rule).

---

## Search scope

Entity search is **category-aware** and **per-active-kind** — the
kind selector on the consuming surface ([Reader Browse
rail](../screens/reader-composer/reader-composer.md#browse-rail--search-scope),
[World list pane](../screens/world/world.md#list-pane--search-scope))
is mutually exclusive, so only the active kind's scope contributes
to a query. This is the canonical scope spec; consumers point in.

### Row-level fields — every kind

| Field            | Notes                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------- |
| `name`           |                                                                                          |
| `description`    |                                                                                          |
| `tags`           |                                                                                          |
| `retired_reason` | Populated only when `status=retired`; `NULL` on active / staged rows (no match overhead) |

### State fields — kind-discriminated

Names trace into [`entities.state`](../../data-model.md#world-state-storage)
via `json_extract` / `json_each` (see [SQLite
mechanics](#sqlite-mechanics) below).

| Kind      | State fields in scope                                                                                                                     |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Character | `traits[]`, `drives[]`, `voice`, `visual.physique`, `visual.face`, `visual.hair`, `visual.eyes`, `visual.attire`, `visual.distinguishing` |
| Location  | `condition`                                                                                                                               |
| Item      | `condition`                                                                                                                               |
| Faction   | `standing`, `agenda[]`                                                                                                                    |

### Explicitly out of scope

- **FK references on `state`** — `current_location_id`,
  `equipped_items`, `inventory`, `faction_id` on CharacterState;
  `parent_location_id` on LocationState; `at_location_id` on
  ItemState. Text-matching FK id strings is meaningless; users
  searching `Iron Tavern` find the location directly by name.
  FK-target-name resolution into searched text is
  structured-relation querying — deferred under
  [`parked.md → Structured filters on entity rows`](../../parked.md#structured-filters-on-entity-rows).
- **`stackables`** on CharacterState — both text-key
  ("characters with gold") and numeric ("gold > 0") shapes are
  structured-filter territory, not text scope. Deferred to the
  same parked entry.
- **`lastSeenAt`** on CharacterState — denormalized recency cache,
  not user-authored prose. Surfacing it in search would conflate
  identity with recency.

**`visual.*` flooding** is an accepted trade-off. Broad terms
(`dark`, `red`) match many characters since every character has
~6 visual slots, mostly populated. Mitigation lives at the user
level (narrow the query, use filter chips); no implementation
guardrail in v1. A per-sub-field toggle is the additive next
step if real use surfaces flooding signal — parked under the same
structured-filters entry.

### SQLite mechanics

No schema work — consumption-side decision over an already-settled
shape.

- **Top-level columns** (`name`, `description`, `tags`,
  `retired_reason`) — `LIKE` (existing).
- **Single-string state fields** (`voice`, `condition`,
  `standing`, `visual.physique`, `visual.distinguishing`, etc.) —
  `json_extract(state, '$.<path>') LIKE '%query%'`. NULL-safe
  (`NULL LIKE x` is NULL → falsy).
- **Array state fields** (`traits`, `drives`, `agenda`)
  **must use `json_each`** with `LIKE`
  on the `value` column — same shape `tags` already uses.
  Partial-`LIKE` on raw `json_extract` of an array would match
  against JSON syntax (commas, brackets, quotes) and is brittle.
- **Composition** — `WHERE kind = ? AND (row LIKEs OR state
extracts / each-matches)`. The per-kind clause is composed by
  the active category; Locations never get Character-state
  extracts in their WHERE.

FTS5 upgrade path is unchanged — [`patterns/lists.md → Search bar
scope`](./lists.md#search-bar-scope) names the threshold; [`parked.md
→ FTS5 upgrade for search`](../../parked.md#fts5-upgrade-for-search)
carries the deferred work. v1 stays on LIKE + JSON1.

**Where v1 actually filters.** The World list pane and the Browse
rail filter the hydrated working-set stores in memory with exactly
this field scope (`lib/list-modules`); the branch's entities and lore
are held whole at story open. The SQLite mechanics above are the
contract for the day search moves into SQL or FTS5, not a description
of the v1 read path.

**Translation rows are not searched.** Search runs over
source-language text only; the
[`translations`](../../data-model.md#translation) table is
display-only per locale. A reader on a translated locale searching
a translated term won't match entities whose source state carries
the concept. Future
[translation-aware search](../../parked.md#translation-aware-search)
is parked until translated-locale search friction proves real.

### Tooltip + ⓘ popover copy

The placeholder + tooltip + ⓘ help affordance contract lives in
[`patterns/lists.md → Search bar scope`](./lists.md#search-bar-scope).
This section owns the per-kind copy.

**Tooltip on focus / hover** — single line, every entity kind:

> Searches name, description, tags, retired-reason, and per-kind
> state fields.

**ⓘ popover** — kind-aware two-tier rendering. The popover content
variant is keyed by the active category — the same signal both
surfaces already track for placeholder rotation and filter
behavior. Host-rendered; no primitive contract change.

For Characters:

> **Identity:** name, description, tags, retired-reason
>
> **State:** traits, drives, voice, visual (physique, face, hair,
> eyes, attire, distinguishing)

For Locations / Items:

> **Identity:** name, description, tags, retired-reason
>
> **State:** condition

For Factions:

> **Identity:** name, description, tags, retired-reason
>
> **State:** standing, agenda

Lore / threads / happenings categories keep their pre-existing
single-tier popover content (they have no `state` JSON column).

---

## Entity detail-pane composition

`entities.state` is a typed discriminated union (CharacterState /
LocationState / ItemState / FactionState) — not a dynamic bag. With
the v1 schema locked across four kinds, detail-pane UI is
**hand-written per kind** rather than generated from the schema.
The Zod schema stays the validation contract; UI components own
layout.

### Hand-written per-kind components

- **One component per kind:** `CharacterDetailPane`,
  `LocationDetailPane`, `ItemDetailPane`, `FactionDetailPane`. Each
  knows its tab structure and field layout explicitly.
- **Schema = validation contract.** Zod parses + validates;
  components reference fields by name; TypeScript inference keeps
  field-name renames compile-time-safe.
- **No "+ add field" UI.** Schema is fixed; only per-kind fields
  exist.
- **Common chrome lives as shared sub-components** — status pill,
  description textarea, tags chip row, portrait slot, save bar,
  sub-section header. Reused across the four panes; not auto-generated.
- **Translation routes via JSON paths** per
  [`data-model.md → Translation targets`](../../data-model.md#translation-targets),
  independent of UI composition.
- **Raw JSON view** remains as a small power-user / debug
  affordance (overflow menu next to entity name), for export and
  troubleshooting.

### Tab architecture

All four kinds use the same tab skeleton, rendered via the
[Tabs primitive](./tabs.md) on tiers where the strip fits and
substituted to the Select primitive on narrower tiers per
[tabs.md → Tab-strip overflow rule](./tabs.md#tab-strip-overflow-rule):

```
Overview | Identity | Carrying | Connections | Settings | Assets | Involvements | History
```

| Tab              | Purpose                                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Overview**     | Glance summary card. Read-mostly. Click any region routes to the relevant edit tab. Doubles as the peek body.          |
| **Identity**     | Editable body of "who the entity is": description + kind-specific identity slots. Pure identity content.               |
| **Carrying**     | Holder-shaped contents (stackables + equipped + inventory). **Character-only** — hidden on other kinds.                |
| **Connections**  | Positional + compositional + affiliation links to other entities. Per-kind sub-labels.                                 |
| **Settings**     | Entity-management chrome: status, injection_mode, retired_reason, keywords, priority, tags. Same fields for all kinds. |
| **Assets**       | Attached images / audio / files via `entry_assets`.                                                                    |
| **Involvements** | `happening_involvements` table for this entity.                                                                        |
| **History**      | Delta log filtered to this entity, and its link rows'.                                                                 |

The tab name **Connections** is the umbrella for both structural
links (positional, affiliation) and social bonds (friend / enemy /
romantic). Originally chosen over the older "Relationships" name
to stay forward-compatible while the char→char schema was deferred;
that schema landed as
[`character_relationships`](../../data-model.md#character-to-character-relationships)
and now surfaces as a **Relationships** sub-section under the
Connections tab — see
[`world.md → Relationships`](../screens/world/world.md#relationships--character-to-character).
Inter-faction relationships remain deferred (see
[`data-model.md → FactionState`](../../data-model.md#factionstate-shape)).

#### Why Settings is a separate tab

`status`, `injection_mode`, `retired_reason`, `keywords`, `priority`
and `tags` are entity-management chrome — operational configuration of the entity
record, not "who they are." Earlier drafts placed them as a
Lifecycle sub-section at the bottom of Identity; review found that
mixing them with description / visual / personality diluted the
Identity tab and pulled it back toward "the form" rather than
"who they are."

Settings stands alone. Same four fields for every kind. Sits
between Connections and Assets in the tab strip — close to the
entity-management concerns, before the content-attached tabs.

#### Why portrait lives only on Overview

Portrait is the entity's primary visual asset. Its canonical
display is the Overview glance card's top-right slot, with
drop-to-attach + click-to-pick-from-Assets affordances. Asset
management lives on the Assets tab. The Identity tab no longer
carries a `portrait` field-row — duplication served no one.

#### Routing fields to tabs

Tabs distribute fields by **semantic purpose**, not by JS shape.
The detail-pane component decides which fields render under which
tab; per-kind nuances are explicit.

For the character kind:

- **Overview** displays a glance composition derived from multiple
  fields (description prose, visual line, top traits / drives chips,
  current location, faction, carrying summary, tags, status pill,
  portrait). See per-kind composition in
  [`world.md → Tabs`](../screens/world/world.md#tabs--per-kind-composition).
- **Identity** edits `description` + Visual sub-section (`visual.*`)
  - Personality sub-section (`traits[]`, `drives[]`, `voice`).
    Pure identity content — no operational chrome.
- **Carrying** edits `stackables`, `equipped_items[]`,
  `inventory[]` together — the "what does this character carry"
  question lives in one place rather than splitting holder-side
  quantities (scalar) from item refs (entity-typed).
- **Connections** edits `current_location_id` (Positional),
  `faction_id` (Affiliation); displays `lastSeenAt` read-only
  (classifier-only per the
  [authorship contract](../../data-model.md#authorship-contract)).
- **Settings** edits `status`, `injection_mode`, `retired_reason`
  (conditional on status), `keywords`, `priority`, `tags`. Same shape
  on every kind.

Per-kind Identity / Connections compositions for location, item,
faction live in
[`world.md`](../screens/world/world.md). Carrying is hidden on
those kinds; Settings applies to all.

### Why hand-written (not generated)

Schema-driven generation made sense when the data shape was
uncertain and the kind count might grow. Both no longer hold —
v1 schema is locked across exactly four kinds. The trade-off
flipped:

- **Generated UI is generic UI.** Auto-routing fields by JS shape
  (scalar → here, entity-ref → there, record → there) produces
  uniform `field-row` layouts that don't reflect how a user thinks
  about the content. Hand-written panes can compose the Visual
  sub-section as a rich card, render Personality side-by-side with
  Carrying inline, route operational chrome to its own Settings
  tab — none of which fights a generator.
- **Schema-side layout hints leak concerns.** Decorating the
  schema with UI-routing metadata mixes data definition and
  presentation. Hand-written panes keep the schema clean.
- **Drift risk is low at v1 scale.** Four kinds × locked schema =
  rare schema-vs-UI updates. TypeScript catches field-rename
  drift at compile time.

### `retired_reason` is conditional

Disabled when `status !== 'retired'`; enabled when it is. Lives
in the Settings tab.

---

## Entity editing — uses the save-session pattern

World-panel entity forms commit through the cross-cutting
[save-session pattern](./save-sessions.md). One session per detail
row; tab switching stays within session; Save commits all changes
as deltas under one `action_id`; Discard throws away; the
navigate-away guard intercepts dirty navigation. The peek drawer's
pencil edits are the documented quick-edit exception.

---

## Recently-classified row accent

Cross-cutting visual signal: rows the classifier (or any pipeline
agent) touched in the last 1-2 turns get a faint theme-defined
background tint that decays. The tint color is the
`--recently-classified-bg` slot, theme-authored per
[`foundations/color.md → Recently-classified slot`](../foundations/color.md#recently-classified-slot)
(values vary across the palette set; the slot is the constraint, not
a specific hue). Single signal with two visual states:

- **Fresh** (full-strength tint): touched in the last turn.
- **Fading** (50%-strength tint): touched 1-2 turns ago.
- After that the tint is gone.

The two tiers are conceptual states — wireframe HTML happens to
encode them as `recent-1` / `recent-2` CSS classes, but that's a
rendering detail. Per-screen specs and prose refer to fresh /
fading by name.

**What counts as "touched."** Any classifier-authored change
concerning the row — writes to the entity's stored state JSON,
scene-presence transitions computed per reply over the last two
`ai_reply` entries (latest fresh, previous fading), kind-aware like
in-scene, and any future classifier-authored signal touching the row.
The signal is about classifier-driven world change, not about which storage
location got written: a character whose only change this turn is
"left the kitchen" tints, even though the entity's own state JSON
didn't change. Manual user edits (peek-drawer pencil edits,
World-panel form saves) do **not** fire the tint — the rule is
classifier-output, not write-event.

While a row is tinted its muted second line takes secondary text, per
[`color.md → Secondary lines on a tinted row`](../foundations/color.md#secondary-lines-on-a-tinted-row).

**Where it applies:** any list-pane row the classifier touches —
entities and lore (World panel + Browse rail), threads and
happenings (Plot panel). Same tint, same color, same decay rule
across all panels. The reader's collapsed Browse rail strip
surfaces a per-kind aggregate of this signal on its cells (per
[`reader-composer.md → Collapsed state`](../screens/reader-composer/reader-composer.md#browse-rail--collapse--expand));
that aggregation reads the same window, no separate rule.

**Channel separation.** Recently-classified owns the row background
tint; scene-presence owns the left-edge stripe (per
[Entity row indicators](#entity-row-indicators--four-orthogonal-channels)).
Both fire simultaneously on common cases (in-scene character just
classified) without contention — different primitives, different
signals. Color separation is also load-bearing: the
`--recently-classified-bg` slot is reserved for "recently written,"
other signals get their own treatments.

**Detail-pane mirroring.** The tint is echoed in the detail head as a
"Recently classified" badge in the same color. The badge is shown
while the row is tinted (fresh or fading), at full strength per
[`foundations/color.md → Recently-classified
slot`](../foundations/color.md#recently-classified-slot) — presence
is the signal; the row tint alone carries the decay. Self-documenting
via visual repetition — open a row, see the same signal echoed in
text. No copy needed beyond the badge label.

**Implementation.** Computed at runtime from the delta log; no schema
change. Decay is hardcoded at two turns, measured in delta log
positions of the create deltas of the last two `ai_reply` entries.
Pipeline-source deltas on entities, lore, threads and happenings
count directly; link-table writes (`happening_awareness`,
`happening_involvements`, `character_relationships`) attribute to the
rows they connect, with per-turn retrieval-count bumps excluded. A
reversed run leaves nothing to read, since reversal prunes its deltas
([`data-model.md → Entry mutability & rollback`](../../data-model.md#entry-mutability--rollback)).
A reply's scene is diffed as the classifier left it — each field's
earliest manual edit keeps the prior value in its undo payload — so
the scene editor never tints. Coordinates are write-time, so a
periodic classifier pass tints whenever it lands. Revisit if users
want configurability.
