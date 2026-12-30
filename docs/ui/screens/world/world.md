# World panel

**Wireframe:** [`world.html`](./world.html) — interactive

Dedicated full-screen surface for entities + lore management.
Master-detail pattern: filterable list on the left, single-row detail
on the right with tabs. The deep-edit workshop level of the
three-level entity surfacing (rail → peek → panel).

Cross-cutting principles that govern this panel are in
[principles.md](../../principles.md). Relevant sections:

- [World / Plot split](../../principles.md#world--plot-split--unified-panels-by-purpose)
- [Entity row indicators — four channels](../../patterns/entity.md#entity-row-indicators--four-orthogonal-channels)
- [Entity kind indicators — icons](../../patterns/entity.md#entity-kind-indicators--icons-not-text)
- [Entity list sort order — four-layer, lead pinned](../../patterns/entity.md#entity-list-sort-order--static-four-layer)
- [Browse filter chips + accordion grouping](../../patterns/entity.md#browse-filter-chips)
- [Entity surfacing — three levels](../../patterns/entity.md#entity-surfacing--three-levels-same-data)
- [Entity detail-pane composition](../../patterns/entity.md#entity-detail-pane-composition)
- [Save-session pattern](../../patterns/save-sessions.md)
- [Edit restrictions during in-flight generation](../../principles.md#edit-restrictions-during-in-flight-generation)
  (entity / lore detail-pane edits and save bars disable while a
  generation pipeline is in flight)
- [Bulk operations — deferred](../../principles.md#bulk-operations--deferred)
- [Injection / retrieval rules](../../principles.md#injection--retrieval-rules-for-prompt-context)
  (`injection_mode` field surfacing)
- [Scene presence is runtime-derived, not status](../../principles.md#scene-presence-is-runtime-derived-not-status)
- [Recently-classified row accent](../../patterns/entity.md#recently-classified-row-accent)
  (entities and lore on this panel; classifier writes both)
- [Empty list / table state](../../patterns/lists.md#empty-list--table-state)
- [Actions menu (contextual zone)](../../patterns/actions-menu.md#contextual-zone)
  (World contributes per-entity / per-lore commands to the universal
  `⚲` directory)
  (centered placeholder when the active scope has zero rows;
  applies to the list pane AND the detail-pane Involvements +
  History tabs)
- [`memory/edge-cases.md → Name collision`](../../../memory/edge-cases.md#name-collision-and-disambiguation)
  (classifier flag origin — resolved here via
  [Collision review and entity merge](#collision-review-and-entity-merge))

## Layout

```
┌─────────────────────────────────────────────────────────────┐
│ [logo] <title> / World          [status]   [actions][⛭][←]  │ ← top bar (app chrome)
│ ▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │ ← chapter token-progress strip
├─────────────────────────────────────────────────────────────┤
│ Characters / Kael                                            │ ← sub-header (in-pane selection)
├─────────────────────┬───────────────────────────────────────┤
│ LIST PANE (~340px)  │ DETAIL PANE                           │
│                     │                                       │
│ [Characters ▾]  [+] │ Name: Kael ✎                    [⋯]  │ ← [+] tooltip tracks active kind
│ search              │ ─────                                 │
│ filter chips        │ tabs: Overview | Identity | Carrying  │
│                     │       | Connections | Settings |      │
│ list (accordion     │       Assets | Involvements | History │
│ on All filter)      │                                       │
│                     │ (selected tab content, scrolls)       │
│                     │                                       │
│                     │ ───                                   │
│                     │ save bar (when dirty)                 │
│                     │   N unsaved · [discard] [save ⌘S]     │
└─────────────────────┴───────────────────────────────────────┘
```

## Top-bar

Standard in-story chrome per
[principles → Top-bar design rule](../../principles.md#top-bar-design-rule).
Breadcrumb: `<story-title> / World`. The
[master-detail sub-header](../../principles.md#master-detail-sub-header)
below the top bar carries the in-pane selection
`[Characters|Locations|Items|Factions|Lore] / <selected name>`,
updating as the user clicks list rows.

## Detail head structure

Status is NOT chrome on the detail head: it is edited on the
[Settings](#settings--entity-management-chrome) tab and mirrored as
a pill on the Overview. The detail head carries only:

- The entity name (inline-editable with pencil)
- A `Recently classified` badge — per
  [patterns → Recently-classified row accent](../../patterns/entity.md#recently-classified-row-accent).
- An overflow menu (⋯) anchored to the name row

The overflow menu holds rare-but-important actions:

- **Set as lead** (makes this character the branch's lead, a logged
  change CTRL-Z undoes, per
  [`data-model.md → The lead`](../../../data-model.md#the-lead);
  characters only, and enabled only for an active character that is
  not already the lead — a staged or retired character can't be made
  the lead,
  per
  [wizard.md → Status field](../wizard/wizard.md#status-field--active--staged))
- **Export entity as JSON** (the row as an `aventuras-entity` `.avts`
  file: a download on desktop and web, the OS share sheet on native;
  the file carries no branch-local ids; a read of the committed row,
  like `View raw JSON`, so it stays live during generation, per
  [`principles.md → What's not gated`](../../principles.md#whats-not-gated);
  with unsaved edits in the pane, the file holds the saved row and a
  toast says so)
- **View raw JSON** (debug/dev affordance)
- **Delete entity** (destructive; confirms — see [Delete](#delete))

Raw JSON lives here (not as a prominent link) because it's
power-user/debug territory. One consistent pattern: ⋯ menus are where
"extra / rare" item-scoped actions live on any per-item surface.

## Tabs — per-kind composition

All four entity kinds share the same tab skeleton, rendered via the
[Tabs primitive](../../patterns/tabs.md) on tiers where the strip
fits and substituted to the Select primitive on narrower tiers.
Tabs distribute fields by **semantic purpose**, not by JS shape —
implemented as
[hand-written per-kind detail-pane components](../../patterns/entity.md#entity-detail-pane-composition):
`CharacterDetailPane`, `LocationDetailPane`, `ItemDetailPane`,
`FactionDetailPane`. Schema is the validation contract; UI owns
layout.

```
Overview | Identity | Carrying | Connections | Settings | Assets | Involvements | History
```

`Carrying` is **character-only** — hidden on location, item,
faction (no carry semantics). `Settings` applies to every kind
(every entity has status / injection_mode / retired_reason / keywords /
priority / tags).
Other tabs render for every kind with kind-specific content.

### Overview — glance summary, read-mostly

The Overview tab is a glance summary card, not the full form.
Click any region to route to the relevant edit tab. Entity names
inside a region are text, not links: each region is one target,
and moving to a related entity happens in
[Connections](#connections--positional--compositional--affiliation--relationships).
Doubles as
the [peek-drawer body](../reader-composer/reader-composer.md#peek-drawer--lead-affordance-for-characters)
at narrower (440px) width — same content, no duplicated design.

**Non-default injection-mode chip — applies to every kind.** A small
uppercase chip (`ALWAYS INJECTED` / `DISABLED`) sits inline next to
the status pill when `injection_mode` is non-default. Hidden for
the `auto` default to avoid noise on the common case;
surfaced for `always` and `disabled` because both diverge from
default in opposite directions and are operationally consequential.
Hover tooltip pulls from the same explanation as the Settings tab
select; click routes to Settings. Mirrors the conditional-surface
treatment used by `retired_reason` (visible only when
`status === 'retired'`).

**Character Overview** (top-down):

- Status pill (`active` / `staged` / `retired` + `retired_reason`
  inline when retired).
- Description prose — full text (typically 1-3 sentences). Click →
  Identity tab.
- Visual line — first 1-2 populated `visual.*` fields joined with
  `·`. Click → Identity / Visual.
- `TRAITS` and `DRIVES` chip rows — first ~3 of each with `+ N` overflow
  indicator. Click → Identity / Personality.
- `IN <location>` (current_location_id) `· last seen N days ago`
  (from `lastSeenAt`). Click → Connections. The span is in-world
  time since `lastSeenAt.worldTime`, counted in the largest
  fixed-length unit of the calendar that the span fills at least once
  (at most days on Gregorian, never months, so a same-day span reads in
  hours, minutes or seconds); a span running backwards is omitted.
- `WITH <faction>` (faction_id). Click → Connections.
- Carrying summary — top stackables by quantity + equipped/carried
  counts in one line. Click → Carrying tab.
- Tags chip row — read-only on Overview; edits live on the
  Settings tab.
- Portrait — floats upper-right when populated; placeholder
  otherwise.

**Location Overview**:

- Status pill + location icon
- Description prose
- Parent chain — breadcrumb (`Shop in Town Square in City`) per
  [`LocationState.parent_location_id`](../../../data-model.md#locationstate-shape);
  none for a top-level place, and `Location unknown` for an unplaced
  one, known to exist but not where. Its parent picker shows
  `Unknown` until the user picks a parent or `Top level`, either of
  which places it. A place created in World starts `Unknown`, not
  `Top level`, until the user places it, and an imported one lands
  unplaced too
  ([`data-model.md → Aventuras file format`](../../../data-model.md#aventuras-file-format-avts)).
- `condition` — single line if populated
- "Characters here" count + first 3 names (portraits once the
  asset gallery lands)
- "Items here" count + first few names
- Portrait slot
- Tags

**Item Overview**:

- Status pill + item icon
- Description prose
- `condition` — single line if populated
- Position — `at_location_id` OR "Held by `<character>`"
  inverse-derived from any character's `equipped_items` /
  `inventory`
- Portrait slot
- Tags

**Faction Overview**:

- Status pill + faction icon
- Description prose
- `standing` — single line if populated
- Top agenda chips — top ~3 with overflow indicator
- Member count + first few member names (portraits once the asset
  gallery lands) from inverse-derived `character.faction_id`
- Portrait slot
- Tags

Empty regions show `— not yet described —` style placeholders with
`add →` links into Identity. The Overview stays read-mostly even
when sparse.

### Identity — editable body of "who this is"

Identity is pure identity content — no operational chrome. Composed
top-down:

**Character Identity**:

- Description (textarea)
- `Visual` sub-section: `visual.physique`, `visual.face`,
  `visual.hair`, `visual.eyes`, `visual.attire` (live current —
  classifier-updated), `visual.distinguishing` (single string)
- `Personality` sub-section: `traits[]`, `drives[]`, `voice`

**Location Identity**:

- Description
- `condition` (single-string, optional — dynamic state delta
  from description baseline)

**Item Identity**:

- Description
- `condition` (single-string, optional)

**Faction Identity**:

- Description
- `standing` (single-string, optional — dynamic power / situation)
- `agenda[]` (chip list, soft cap 4)

Faction's Identity is the closest in shape to character's, since
`standing` + `agenda` parallel `voice` + `drives`. Location and
Item are sparser (one dynamic field).

`status`, `injection_mode`, `retired_reason`, `keywords`, `priority`,
`tags`, and
`portrait` deliberately do not live here — see
[Settings](#settings--entity-management-chrome) and the Overview
portrait slot.

### Carrying — character-only

Composition (in order):

- `stackables` (`Record<string, number>`): editable rows of quantity
  name and count, with `Add quantity`. Keys are stored trimmed and
  lowercased, a duplicate key is a draft issue that disables Save,
  and a count of 0 removes the quantity; a Save moves none of the rows
  left. The Overview keeps the one-line glance. Footnote retained
  ("Carried quantities — tracked on the character, not on container
  items").
- `equipped_items[]`: entity-ref list (picker-backed), labeled
  `Equipped`.
- `inventory[]`: entity-ref list, labeled `Carried`.

Tab is hidden entirely for non-character kinds.

### Connections — positional / compositional / affiliation / relationships

Per-kind sub-labels:

| Kind          | Sub-labels                                                                                                              |
| ------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Character** | `Positional` (current_location_id) · `Affiliation` (faction_id) · `Relationships` (char→char) · `Last seen` (read-only) |
| **Location**  | `Compositional` (parent_location_id) · `Characters here` · `Items here` (inverse)                                       |
| **Item**      | `Positional` (at_location_id) · `Held by` (inverse from `character.equipped_items` / `inventory`)                       |
| **Faction**   | `Members` (inverse from `character.faction_id`) · inter-faction (deferred)                                              |

Connections is where entity navigation lives. A picker holding an
entity (current location, faction, parent location, an item's
location) carries an open action — an external-link icon before
its clear `×` where it has one, spaced so their phone touch zones
don't overlap — that opens that entity's detail pane; it stays live
while edits are blocked, since navigating isn't editing. The
parent-location picker has no `×`: `Top level`, and `Unknown` while
the place is unplaced, are options in its list. The inverse lists
link each name.

The location pickers (a character's current location, an item's
location, and the parent location of a place that isn't retired) don't
offer retired places, since a retired place can't be entered and
nothing active sits inside one
([`data-model.md → LocationState shape`](../../../data-model.md#locationstate-shape));
a stored value naming one keeps showing until it is changed. Moving a
place into a disabled region asks first, as disabling does (see
[Settings](#settings--entity-management-chrome)).

The tab name **Connections** is the umbrella for both structural
links (positional, affiliation) and social bonds. It was originally
slimmed from an older "Relationships" tab to be forward-compatible
when the char→char schema landed — see
[`patterns/entity.md`](../../patterns/entity.md#entity-detail-pane-composition).
The Relationships sub-section (below) is that landing.

`lastSeenAt` is the per-turn writer's, re-derived by a scene edit, per
the [authorship contract](../../../data-model.md#authorship-contract);
read-only on the UI.

#### Relationships — character-to-character

Backed by the
[`character_relationships`](../../../data-model.md#character-to-character-relationships)
table. One row per other character the current character has a
recorded relationship with. Asymmetric perspectives render together
so the divergence — when present — is legible at a glance.

**Row composition** — uses the
[`ListRow`](../../patterns/lists.md) primitive:

- `leading` — [`EntityKindIcon`](../../patterns/entity.md#entity-kind-indicators--icons-not-text)
  for character.
- `label` — the other character's name.
- `description` — both perspectives, joined by `·`. The current
  character's view comes first; the other character's view second,
  prefixed for disambiguation. Null perspectives render as "not
  recorded" rather than blank — the gap is information.
- `trailing` — chevron (whole-row tap expands the inline edit card).

**Three perspective states** (mirrors the schema's `kind` /
`inverse_kind` nullability):

| State                 | `description` shape                             |
| --------------------- | ----------------------------------------------- |
| Both perspectives     | `sister · he sees you: brother`                 |
| Only self→other known | `mentor · their view: not recorded`             |
| Only other→self known | `your view: not recorded · they see you: rival` |

**Order.** Opening a character lists the relationships by the other
character's name. While it stays open, a Save or a memory update
moves no card, and a new link joins at the end: a re-sort under the
hand would take the field being typed in.

Pronouns default to "they / their" when the other character's
gender is unknown — the schema doesn't model gender, and pronoun
authoring is a downstream concern shared with any other place names
are referenced.

**Affordances:**

- **Add** — `+ Add relationship` row pinned at the bottom of the
  Relationships sub-section. Appends an inline edit card: the entity
  picker over branch-scoped characters (excluding the current one and
  those already related), plus two text fields for `kind` (your view)
  and `inverse_kind` (their view). At least one of the two must be
  non-empty per the DB `CHECK` constraint; an empty pair is a draft
  issue that disables Save. The card is inline rather than a sheet: the
  picker is itself a Sheet on phone, and
  [a Sheet may not open over a Sheet](../../foundations/mobile/layout.md#stacking).
- **Edit** — whole-row tap expands the same card, pre-filled.
- **Delete** — destructive action inside the card. Consistent with
  edit affordances elsewhere on World — destructive actions live in
  the editor, not on the row.
- **Save** — relationship edits join the pane's save session: one Save
  commits them with the rest of the pane under one `action_id`, each
  pair as a single write carrying both perspectives. The draft is
  diffed against the links stored at Save: an edited view is written,
  an untouched one keeps its stored text, and a pair the user deleted
  is removed.

**Edits and memory updates.** A memory update never overwrites a field
the user saved after the prose it processes (a status, a removed
alias, a character's faction, a relationship view, a description), and
it does not re-create a pair the user deleted after that prose
([`cadence.md → User edits and classifier writes`](../../../memory/cadence.md#user-edits-and-classifier-writes)).
Prose written after the user's edit can still revise it, per the
authoring contract below. A pass holds the gate, so World's Saves wait
while it runs, and the generation status pill and banner read
`updating memory…`
([`generation-status-pill.md → Memory phases`](../../patterns/generation-status-pill.md#memory-phases)).
A pane is never dirty across a pass: none starts from World, and
leaving a dirty pane asks first, so a Save writes the draft as the user
left it.

**Empty state.** When the character has no recorded relationships,
render the Relationships sub-section heading + an empty-state hint
("No relationships recorded yet") + the `+ Add relationship` row.
Sub-section is never hidden — discoverability of the affordance
matters even with empty data.

**Authoring contract reminder.** Classifier writes follow the same
v1 lean as the rest of CharacterState: the classifier UPSERTs based
on prose evidence, user edits stick only until contradicting prose.
The asymmetric two-field shape means each perspective is independent
— the classifier may update `kind` without touching `inverse_kind`
if the new prose only surfaces one side. See
[`data-model.md → Character-to-character relationships`](../../../data-model.md#character-to-character-relationships)
for the full authoring + UPSERT contract.

### Settings — entity-management chrome

Same fields for every kind:

- `status` (enum select): `active` / `staged` / `retired`. Edits
  here propagate to the Overview status pill. For a place, retiring
  retires every place inside it
  ([`data-model.md → LocationState shape`](../../../data-model.md#locationstate-shape)):
  a Save that retires a place with places inside asks first ("Retire
  Port Vellis and the 3 places inside it?", listing them), and each
  takes the `retired_reason` entered here. A place inside that is
  already retired keeps its own reason, and the confirm neither lists
  nor counts it. The Save refuses, with the
  reason on this field, while the story is in the place or inside it
  ("The story is in The Rusty Anchor, inside Port Vellis.",
  `story-inside`), and when it would bring back a place whose parent
  is retired ("Port Vellis is retired. Bring it back first.",
  `retired-parent`).
- `injection_mode` (enum select with explanation): `always` /
  `auto` (default) / `disabled`. Includes the standard
  in-line explanation about scene-presence override. For a place it
  adds that `always` and `auto` keep its name on the location map and
  govern only its description, while `disabled` takes it off the map
  with every place inside it, unless it is the current location
  ([`piggyback.md → What the writer sees`](../../../memory/piggyback.md#what-the-writer-sees)).
  A Save that disables a place with places inside asks first
  ("Disabling Port Vellis also keeps the 3 places inside it out of the
  story.", counting only places not already disabled), and so does
  moving a place into a disabled one ("Port Vellis is disabled, so The
  Rusty Anchor and the 2 places inside it will stay out of the
  story."); both refuse while the story is in the place or inside it
  (`story-inside`). While the story is somewhere in the disabled
  region, the move still asks, saying what holds then ("Port Vellis is
  disabled. The Rusty Anchor and the 2 places inside it stay in the
  story only while the story is somewhere in Port Vellis."). A Save
  that would ask twice asks once, with both
  lines. A place disabled through an ancestor adds a line under the
  explanation ("Disabled through Port Vellis: stays out of the story
  whatever its own mode, unless it's the current location."); its own
  dropdown stays editable. List rows show no injection mode, so they
  gain no indicator.
- `retired_reason` (text, conditional): only enabled when
  `status === 'retired'`.
- `keywords` (chip row with `+ add`): aliases, titles and relational
  references the entity is called by in prose beyond its canonical
  name — "the Grey Wolf", "your brother", "the innkeeper". Matched
  alongside `name` by the keyword retrieval pathway. Same TagInput
  shape as `tags`, but distinct in purpose: tags are user-meaningful
  labels, keywords are retrieval-targeted strings. The periodic
  classifier also appends here when it observes a new reference, and
  chapter close adds and may remove keywords an AI added, never one
  the user wrote, so user-authored entries survive.
- `priority` (integer input, narrow; range `0..100`). Default `0`.
  Orders which keyword-matched rows seat first when more match than
  the keyword budget admits. **Unlike lore's `priority`, it does not
  affect ranking** — entities carry no pin signal, so at any value
  this is inert until keyword injection is on and overfull. See
  [`memory/retrieval.md → Keyword injection budget`](../../../memory/retrieval.md#keyword-injection-budget).
- `tags` (chip row with `+ add`): edit destination for the tags
  surfaced read-only on Overview. One tag per term whatever its case, as
  `keywords`; a pair stored before that rule stays until this row's tags
  are next edited.

Rationale for separating these fields from Identity lives in
[`patterns/entity.md → Why Settings is a separate tab`](../../patterns/entity.md#why-settings-is-a-separate-tab).

### Assets, Involvements, History

Unchanged from prior design.

- **Assets** — attached images / audio / files via `entry_assets`.
  Drop upload, pick from gallery, remove.
- **Involvements** — `happening_involvements` table for this
  entity. Rows are read-only here and open the happening in Plot, on
  its Involvements tab.
- **History** — delta log filtered to this entity, and the deltas of
  the link rows naming it. See [History tab](#history-tab) section
  below.

## List pane — search scope

Search is **category-aware** — scope changes with the active
category dropdown:

- **Characters / locations / items / factions** (entity rows) —
  per [`patterns/entity.md → Search scope`](../../patterns/entity.md#search-scope).
- **Lore**: `title`, `body`, `category`, `tags`

Affordances (placeholder + tooltip + ⓘ help icon) follow the
[search-bar-scope pattern](../../patterns/lists.md#search-bar-scope).

## Detail pane — raw JSON viewer

The `⋯ → View raw JSON` action opens the shared
[Raw JSON viewer](../../patterns/data.md#raw-json-viewer--shared-modal-pattern)
drawer. No World-specific deviation.

## Delete

Shared spec for World (entity, lore) and Plot (thread, happening —
[`plot.md → Detail-head overflow menu`](../plot/plot.md#detail-head-overflow-menu)).
`⋯ → Delete entity` (or `Delete` on lore, `Delete thread` /
`Delete happening` on Plot) routes through the pane's Save / Discard /
Cancel guard first when the row is dirty, on both screens, then raises
a confirm built from the row re-read by id. A resolved Save can rename
or remove it. Its impact counts are a snapshot at that moment, not a
live read — the arm re-reads the cascade at apply time regardless. A
pending confirm is cancelled when the screen loses focus, on both
screens.

The confirm's description reads "You can undo this from the reader's
menu, or with Cmd/Ctrl-Z." It quotes no menu label, since the reader's
Undo names its target
([`reader-composer.md → Undo and redo`](../reader-composer/reader-composer.md#undo-and-redo))
and a quoted label would drift from it in other languages — one shared
string (`common:deleteUndoHint`) across every kind. What else it lists
is per kind: an entity's awareness, involvement and relationship
counts, other entities losing their link to it, items and places left unplaced,
and "Removed from the current scene" when the tail scene names it; a
happening's involvement and awareness counts; nothing beyond the title
for lore or a thread. The CTA is per kind too — `Delete character`,
`Delete location`, `Delete item`, `Delete faction`, `Delete lore`,
`Delete thread`, `Delete happening`.

Confirming writes one delta group under one `action_id`, so CTRL-Z in
the reader restores the row (marked `embedding_stale`, so it
re-embeds at the next sync — vectors aren't delta-logged; see
[Reversibility](#reversibility)), its link rows whose other end still
exists (a separate reversal can have removed the far end first), and,
for an entity, the refs it cleared and the tail scene. What each kind's
cascade covers:

- **An entity.**
  - The row, its `happening_involvements`, `happening_awareness` and
    `character_relationships` rows, its translations and those of the
    relationships, and its vectors in every dim family.
  - Every other entity's reference to it — `current_location_id`,
    `parent_location_id`, `at_location_id`, `faction_id`,
    `equipped_items[]`, `inventory[]` — cleared in one `state` patch
    per entity. Items at a deleted location, or held by a deleted
    character, are left unplaced (no position is invented), and so are
    the places inside a deleted location: the same patch marks each
    `unplaced`, since a cleared parent alone means top-level. A
    character's `lastSeenAt` is a snapshot, not a ref, and keeps a
    deleted location's id; the Last-seen line drops a location it
    can't resolve.
  - **The tail entry's scene.** The id leaves the tail's
    `sceneEntities`, and a deleted location stops being its
    `currentLocationId`, so the next turn doesn't inherit it. Earlier
    entries keep the id and render it as an Unknown-entity chip
    ([`entry-card.md → World-state panel`](../../patterns/entry-card.md#world-state-panel)).
  - **Collision flags naming it.** A flagged row whose partner is
    the deleted row has its flag cleared in the same action
    ([Surfacing](#surfacing)).
- **Lore.** The row, its translations and its vectors in every dim
  family.
- **A thread.** The row, its translations and its vectors in every
  dim family.
- **A happening.** The row, its `happening_involvements` and
  `happening_awareness` rows, its translations, and its vectors in
  every dim family.

**Deleting the lead leaves the branch without one.** The flag goes
with the row, and CTRL-Z of the delete brings both back
([`data-model.md → The lead`](../../../data-model.md#the-lead)). The
confirm adds a line naming it: "Aria is this branch's lead. The story
can't continue here until you set another." when the story needs a
lead, "This branch will have no lead." when it doesn't.

A regenerate or rollback that reaches a turn before the delete brings
the row back, like any World edit.

## Per-row import

The list-pane carries the EntityListPane affordance — minimalist
`[+]` icon-action right-anchored on the kind-selector row. Per-kind
tooltip resolves to `New character`, `New location`, `New item`,
`New faction`, or `New lore` per the active category; lore is not
an entity, so the generic "New entity" copy would mis-label the
lore creation path.

The button opens an `ImporterMenu` with the standard
[import-counterparts options](../../patterns/data.md#import-counterparts--file-based--vault)
(Blank / From JSON file…). `From JSON file…` opens
the shared [`ImportDialog`](../../patterns/import-dialog.md)
configured for the active kind:

- For entity kinds (character / location / item / faction):
  `format='aventuras-entity'`, `payloadKey='entity'`, and a
  **kind-narrowed** zod schema
  (e.g. `EntityImportSchema.refine(e => e.kind === activeKind, …)`)
  so a wrong-kind JSON imported via the wrong slot surfaces as a
  payload-error rather than emitting a wrong-kind payload. See
  [ImportDialog → World per-row entity import](../../patterns/import-dialog.md#world-per-row-entity-import).
- For lore: `format='aventuras-lore'`, `payloadKey='lore'`,
  `schema=LoreImportSchema`.

## History tab

History is the delta log filtered to this row: every delta keyed
to this row (`op=create / update / delete`), and the deltas of the
link rows that name it (see **Link rows** below). Never editable —
rollback happens in the reader. Row rendering follows the
[DeltaLogRow pattern](../../patterns/delta-log-row.md); host
resolves target display names and renders the
[change prose](#change-prose), then hands pre-formatted strings to
the compound.

- **Search** — structured: `field-path strings`, `op`, and the
  field-name summary text. `op` matches its rendered label
  (word-start) or the raw enum; the field-path and free-text arms
  apply to `update` deltas only, since a delete's undo payload is the
  full row and would match every path. The free-text arm is a `LIKE`
  over each `undo_payload` member's JSON text, skipping `$`-prefixed
  meta members, with the term JSON-escaped the same way, so it
  matches the value from before the change, not the new one. The
  change prose itself isn't searched: a value typed in the quotes the
  prose shows it in misses, since the quotes are escaped with the
  term. A whole field-name summary typed (`Modified Traits, Drives`),
  the summary an update row shows until its change prose resolves,
  matches an update when every field it names resolves, through the label
  vocabulary or as a literal path, to a path in its undo payload —
  field values never match a summary. A field path is tested via
  `json_type(undo_payload, '$.<path>') IS NOT NULL`, not
  `json_extract` (which misses a `null` pre-change value); a search
  term also resolves against the field-path label vocabulary, so
  typing a rendered label (not just its raw path) matches the paths
  it names. A term resolves against the labels of the table each
  delta belongs to, so a link row's paths match its own labels, a
  relationship's by the tab's side of the pair: "Modified Your view"
  lists each side's edits against that side's labels, never across
  sides. A link row's target line is searchable too: a term starting
  a word of its link label (`Relationship`, `Involvement`,
  `Awareness`) or of its other end's name lists that link row's
  deltas and the other-end deletes that removed it. A removal also
  matches a term starting a word of its target label (`Links` when it
  held several kinds, else that kind's label) or of the label of any
  kind it held. Its summary is searchable too: a term that starts a
  word run of the named wording, typed whole or partway, matches
  every removal, and the wording plus a partial name matches the
  removals whose other end has a name word starting with it. The
  unknown-end wording, typed whole, matches only the removals that
  read it, those whose other end has no name. The row's own
  target line is constant within the tab, so it is never matched.
  SQLite filters server-side; lazy-loaded delta log doesn't need to
  be fully in memory.
- **Op filter** — all / create / update / delete. Link deltas count
  too: `Created` also lists the link rows made, and `Deleted` a
  link row removed on its own and an other end's delete.
- **Sort** — newest-first (default) or oldest-first
- **Load-older chunking** — log-shaped data, 50-row chunks; uses the
  [load-older pattern](../../patterns/lists.md#load-older--log-shaped-unbounded-lists)
  (`Load older` under newest-first sort, `Load newer` under
  oldest-first), not virtualization.
- **Failed load** — a failed first-chunk load shows a failed
  state with Retry; a failed load-more keeps the rows already
  shown, toasts, and leaves `Load older` to try again.
- **Before the first save** — an unsaved row's tab reads "History
  starts at the first save" instead of an empty log.
- **Resets on row change** — search, op filter and sort return to
  their defaults when the tab is keyed to a new row.
- **Link rows** — the tab also lists the edits of the link rows that
  name its row, in log order among its own deltas: a character's
  relationships and awareness rows, any entity's involvements, and a
  happening's involvements and awareness rows. A relationship edit
  lists on both characters' tabs, whichever view it changed. Three
  sources feed it: live link rows; link rows deleted on their own,
  whose delete delta's payload names both ends; and link rows removed
  with the other end's delete, which log no delta of their own and
  ride in that delete's payload under `relationships`, `involvements`
  or `awareness`
  ([Reverse-replay](../../../generation-pipeline.md#reverse-replay)).
  That delete lists once on the surviving tab, under `Deleted`; a
  reversal that takes a link row strips it out of a later delete's
  payload, so no removal lists for a row the reversal took.
  Retrieval-count bumps, awareness updates whose undo payload holds
  only `retrievalCount`, are left out; an update that also changed
  another column is listed. A merge re-creates the loser's link rows
  on the canonical under new ids, so their earlier edits stay with
  the originals and list on the other end's tab, not the canonical's
  ([Reversibility](#reversibility)).
- **Link-row wording** — a link delta's target line names the link and
  its other end, `Relationship · Kael` (or `Involvement`,
  `Awareness`). The other end's name is read live, the working set
  first, then its stored row, else from the other end's own latest
  delete payload, always within the tab's branch, else "Unknown row";
  a rename shows without a reload. Summaries read `Created` and
  `Deleted`, and an update reads its [change prose](#change-prose).
  An other end's delete reads
  "Removed when Kael was deleted" under the link label alone, `Links`
  when it removed more than one kind; with no name to read, "Removed
  when its other end was deleted". A relationship's `kind` and
  `inverseKind` read "Your view" and "Their view" by the tab's side:
  `kind` is `a`'s view of `b`, with `a_id < b_id`, so the tab's
  character holds `kind` when it is `a`. An involvement's `role` reads
  "Role"; awareness columns read "Source", "Decay resistance",
  "Learned at" and "Retrieval count". The muted path stays the payload's raw key
  (`inverseKind`, not the column's snake case).
- **Refresh** — the tab refetches when its row changes in the working
  set, when a link row naming it is added, removed, or changes in a
  column whose edit it lists (a retrieval bump doesn't), when an other
  end it shows leaves the working set, so its name reads from its
  delete payload, when any other end is renamed while a search is set,
  shown or not, since the name match runs in SQLite, and when a run or
  reversal settles, which covers a reversal that only edits a delete's
  payload. Triggers that land close together, like the separate
  commits of one classifier pass, refetch once, shortly after the last.
  Between triggers, a search, filter or next chunk reuses the link rows
  found at the last one, since finding them reads every delete on the
  branch; other ends' names are read on every load.
  A refetch reads down to the last loaded row, so that row stays and the
  loaded rows grow with the new ones. The rows stay up until it lands,
  and a trigger that comes meanwhile refetches once more after it. A
  `Load older` pressed while a refetch runs loads after it lands.
- **A row with a live entry opens it.** `entry #n` is the label of the
  anchor, and pressing the row opens that entry in the reader, through
  the pane's unsaved-changes guard. A row whose anchor is deleted or off
  the branch has no press; see
  [DeltaLogRow → Click behavior](../../patterns/delta-log-row.md#click-behavior).

Involvements table gets the same load-older pattern eventually; list
pane is fine unpaginated for normal stories (filter chips + search
handle it).

### Change prose

An update row's summary says what its delta changed, before and
after, from the
[diff cache's](../../../architecture.md#delta-history-diff-resolution)
`{ old, new }` entry. Until the entry resolves, and when the walk
fails or finds its delta gone, the row shows the field-name summary
(`Modified Traits, Drives`). Create, delete and removal rows read as
**Link-row wording** above says. Plot's History reads the same way.

**Shape.** One clause per changed field, `<Label>: <change>`, under
the label the field-name summary uses — a relationship's by the tab's
side on World/Plot (`Your view` / `Their view`), or sideless on
Diagnostics (naming each viewer). The fields are the payload's paths as
the field-name summary reads them (`state`, `state.visual`, and
`story_entries.metadata` descended, `$`-prefixed meta keys skipped), in
the payload's order, which is the order the target line lists the raw
paths in. When `story_entries.metadata` was `null` pre-change
(`old.metadata === null` and `new.metadata` is an object), the renderer
expands `Object.keys(new.metadata)` as `metadata.<key>` paths (falling
back to `Metadata: none → recorded` if every key is empty); when
`new.metadata === null`, `metadata` renders as a `structured` field
(`Metadata: recorded → none`). Two column groups render as one clause,
at their first path: a place's parent with its `unplaced` mark, and
the collision flag's three columns. A status and its reason or entry,
and a happening's `occurredAtEntryId` and `temporal`, are separate
clauses. Clauses join with `; `, and a clause's parts and a list's
items with `, `. The summary keeps the row's two-line clamp; a clause
the clamp cuts still shows on the target line.

```
(update)  Kael · description, state.traits, state.voice
          Description: "A wary ranger." → "A wary ranger. He once served the
          crown…"; Traits: added "former soldier"; Voice: "low" → "gravelly"
          user · entry #47 · 2h ago
```

**Equality.** A clause whose old and new values are equal renders
nothing. Values compare, not their rendered text: null, absent and
`''` are one empty value, an absent list is `[]`, free text compares
with its whitespace collapsed and NFC-normalized
(`oneLine(s).normalize('NFC')`), a list compares as a set (with
display-equivalent whitespace/NFC-only pairs suppressed below),
`worldTime` compares raw numeric seconds, and `structured` JSON blobs
compare by canonical deep JSON equality. Free text, a term list or
quantities stored apart that still read the same, in spacing or Unicode
form alone, and a term list that dropped or gained a twin of a term it
holds, read `<Label>: updated` beside another clause, so a changed
field never goes unsaid; with no other clause the row shows the
field-name summary, which names them. A reversal can leave a
surviving delta restating its field
([Reverse-replay](../../../generation-pipeline.md#reverse-replay)).
When no clause renders, or a path has no wording, the whole row shows
the field-name summary.

**Values.** A changed value reads `old → new`; an empty side reads
`none`, unquoted, so free text reading "none" stays distinct.

| Kind               | Fields                                                                                                                                                                                                                                                                                                                | Reads                                                                                                                                                                                               |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Free text          | `name`, `title`, `description`, `body`, `voice`, `condition`, `standing`, `category`, `icon`, `temporal`, `retiredReason`, the six visual sub-fields, `kind`, `inverseKind`, `role`, `source`, `content`, `summary`, `theme`, `translatedText`, `eraName`, `metadata.summary`, `metadata.model`, `metadata.reasoning` | quoted, cut when long: `Voice: "low" → "gravelly"`, `Content: "…iron gate…" → "…wooden gate…"`, `Category: "omen" → none`                                                                           |
| Enum               | entity `status`, thread `status`, `injectionMode`                                                                                                                                                                                                                                                                     | the form's word: `Status: Active → Retired`, `Injection: Auto → Always`                                                                                                                             |
| Number             | `priority`, `decayResistance`, `retrievalCount`, `contentTokens`, `position`, `metadata.generationTimingMs`, `metadata.reasoningEstimate`                                                                                                                                                                             | as stored: `Priority: 0 → 5`, `Tokens: 142 → 148`, `Position: 0 → 1`                                                                                                                                |
| Flag               | `commonKnowledge`, any 0/1 flag                                                                                                                                                                                                                                                                                       | `Common knowledge: no → yes`                                                                                                                                                                        |
| Row ref            | `current_location_id`, `faction_id`, `at_location_id`, `metadata.currentLocationId`, `metadata.leadId`                                                                                                                                                                                                                | the row's name: `Faction: none → Iron Pact`, `Faction: Iron Pact (deleted) → Iron Pact`                                                                                                             |
| Entry ref          | `triggeredAtEntryId`, `resolvedAtEntryId`, `occurredAtEntryId`, `learnedAtEntryId`                                                                                                                                                                                                                                    | `Resolved at: none → entry #31`, `Occurred at: Unknown entry → entry #12`                                                                                                                           |
| Chapter ref        | `story_entries.chapterId`                                                                                                                                                                                                                                                                                             | `Chapter: none → Chapter 3`, `Chapter: Chapter 3 → Chapter 4` (`Unknown chapter` when missing)                                                                                                      |
| World time         | `metadata.worldTime`, `branch_era_flips.atWorldtime`                                                                                                                                                                                                                                                                  | formatted via story calendar + branch era flips, else raw seconds: `World time: Day 1, 08:00 → Day 1, 09:30`, `World time: 3600s → 7200s`                                                           |
| Term list          | `tags`, `keywords` (`entities`, `lore`, `chapters`), `traits`, `drives`, `agenda`, `metadata.retrievalQueries`                                                                                                                                                                                                        | `Traits: added "former soldier", "scarred", removed "loyal"`, `Tags: respelled "iron pact" as "Iron Pact", "eldra" as "Eldra"`                                                                      |
| Ref list           | `inventory` (Carried), `equipped_items` (Equipped), `metadata.sceneEntities` (Scene entities), `metadata.injectedHappenings` (Injected happenings)                                                                                                                                                                    | `Carried: added Silver coin, removed Rope (deleted)`, `Scene entities: added Kael`                                                                                                                  |
| Record             | `stackables` (Quantities)                                                                                                                                                                                                                                                                                             | `Quantities: gold 250 → 200, arrows none → 12`                                                                                                                                                      |
| Compound           | `lastSeenAt`                                                                                                                                                                                                                                                                                                          | `Last seen: entry #40 at The Tavern → entry #47 at Market Square`, `Last seen: none → entry #3`                                                                                                     |
| Placement group    | a place's `parent_location_id` and `unplaced`                                                                                                                                                                                                                                                                         | `Parent location: Unknown → The Old Quarter`, `Parent location: The Old Quarter → Top level`                                                                                                        |
| Collision group    | `nameCollisionFlag`, `nameCollisionPartnerId`, `nameCollisionReason`                                                                                                                                                                                                                                                  | `Collision flag: none → Kael` (raised), `Collision flag: Kael (deleted) → none` (cleared by a merge), `Collision flag: Kael (deleted) → Kael` (re-pointed by a merge)                               |
| Structured blob    | `metadata.stateReport`, `metadata.nextTurnSuggestions`, `metadata.classifierCall`, `metadata.tokens`, `metadata.promptSections`, `metadata.cutOff`, `metadata.systemFailure`, `chapters.closeReport`, whole `metadata` (when `new === null`)                                                                          | compact presence/summary: `State report: none → recorded`, `Close report: updated`, `Suggestions: none → 3 items`, `Cut off: none → max-output`, `Failure: none → provider`                         |
| Relationship views | `kind`, `inverseKind`                                                                                                                                                                                                                                                                                                 | Sided (`a`/`b`): `Your view: "rival" → "ally"` / `Their view: …`. Sideless (Diagnostics): `Aria's view: "rival" → "ally"` / `Kael's view: …` (fallback `Character A's view` / `Character B's view`) |

- **Free text** is quoted, with its whitespace collapsed; long text is
  cut as [Long text](#long-text--change-prose) below says (`story_entries.content`
  whole-prose edits, `chapters.summary`, `translations.translatedText`,
  `metadata.summary`, and `metadata.reasoning` reuse the same
  40-character diff-centered window). `icon` is free text, the icon's
  stored name.
- **Enum words** are the ones the forms' selects show, casing
  included: `world:tiers.*` and `plot:tiers.*` for a status, and
  `world:fields.injection.*` or `plot:fields.injection.*`.
- **A term list** compares as reverse-replay compares it: `tags` and
  `keywords` (`entities`, `lore`, `chapters`) by normalized term, and
  every other list (`traits`, `drives`, `agenda`, and unregistered
  string lists such as `story_entries.metadata.retrievalQueries`, where
  `termMatchOf` returns `undefined` so `registerStoryEntries()` stays
  untouched and `checkFieldKinds` is never tripped) exactly. Its parts
  read added, removed, then respelled, each named once; added and
  respelled terms follow the new list's order, removed ones the old
  list's. A reorder alone renders nothing. Before rendering, display
  keys normalize with `oneLine(t).normalize('NFC')`: any respelled pair
  whose old and new display keys match is dropped, an added item whose
  display key the old list shows, or a removed item whose display key
  the new list shows, is dropped, and duplicate display keys within one
  side collapse (if nothing survives, the list counts as one that still
  reads the same, under **Equality** above).
  Non-colliding terms over 40 code points are
  cut at a word end with `…`, and one whose marks carry the cut to its
  end shows whole, with none; whenever a respelled pair's head-cut
  strings match, both sides upgrade to
  [Long text](#long-text--change-prose)'s diff-centered window, and
  whenever two or more items across `added ∪ removed` share the same
  head-cut string, each item in that colliding bucket renders via
  [Long text](#long-text--change-prose) paired against the other item in
  the bucket with the longest common code-point prefix (earliest list
  position breaks ties). Items of one clause (added, removed, or either
  side of a respelled pair) whose finished text still matches another's
  show whole, until no two match; the rest keep their cut.
- **A ref list** reads as a term list, matched exactly, with names in
  place of quoted terms.
- **`stackables`** takes its keys from the old partial, except when
  the whole column was absent before, its old `null`: then every key
  of the new record is an addition. A key reads `none` on a side that
  doesn't hold it; one whose two counts match renders nothing. Keys that
  read the same (`cleanTerm`) are one name with its counts summed on each
  side, a key the partial leaves out counting on both, as a chapter close
  folds them: `gold coin 7 → 9`. The quantity's name isn't quoted.
- **`lastSeenAt`** reads `none` on a null side. Its entry and its place
  compare and show, `entry #40` alone when the place is null; its world
  time does neither, so a change to world time alone renders nothing.
  A partial old value takes its missing keys from the new one.
- **A column group** takes the members its payload lacks from the new
  value. A place's parent reads its name, `Top level` when null and not
  unplaced, `Unknown` when unplaced, the parent picker's words. The
  collision flag reads its partner's name when set, else `none`; its
  reason doesn't show, so a change to the reason alone renders nothing.
- **A ref** names its row as a link row's other end is named, else
  "Unknown row". A ref the branch doesn't hold reads `(deleted)` after
  its name. World and Plot ask their working set, which holds every
  entity and happening of the branch, whatever its status, so such a
  row is gone; the Diagnostics Hub, whose rows span branches, asks a
  read of the row's branch in the database instead
  ([Row identity and branch attribution](../diagnostics/diagnostics.md#row-identity-and-branch-attribution-all-branches-scope)).
  A merge re-points every ref to its deleted loser onto a namesake
  ([Merge](#merge)).
  The mark is read when the row renders, not when its name was found.
  Names that read alike take a short id
  ([Look-alikes](#look-alikes--change-prose)).
  A character's or item's null location reads
  `none`: an item's null means held or unplaced
  ([ItemState shape](../../../data-model.md#itemstate-shape)).
- **An entry ref** reads `entry #n`, as the meta line does, and
  "Unknown entry" when the branch's entry index doesn't hold it. Until
  the index has read, while it re-reads and after a failed read, it can
  lack the newest entries, so a row whose prose names an entry it
  doesn't hold shows the field-name summary instead; a row whose
  entries it holds keeps its prose. Two unknown entries in one clause
  are [told apart](#look-alikes--change-prose).
- **A chapter ref** reads `Chapter <seq>` (via `chapters:label`, or
  `Chapter <seq> · <title>` when titled) from the row's branch, else
  `Unknown chapter` (`history:unknownChapter`), two of them
  [told apart](#look-alikes--change-prose). While the branch's
  chapters are loading, a row naming an unloaded chapter keeps the
  field-name summary until loaded.
- **World time** compares raw numeric seconds (`>= 0`) and formats via
  the host's calendar formatter for the story and the row's branch era
  flips, falling back to `{{n}}s` (`history:prose.seconds`) when no
  calendar is resolved. When two unequal second values format to the
  same string on a coarse calendar, both sides fall back to `{{n}}s` so
  a real change never renders as `X → X`.
- **A structured blob** compares by canonical deep JSON equality and
  renders `none → recorded`, `recorded → none`, or `updated` when both
  sides are unequal non-null objects, keeping sibling readable clauses
  in multi-field `story_entries.metadata` updates intact rather than
  falling back to keys-only. A partial old side takes its missing keys
  from the new value before it compares, as `lastSeenAt` and the column
  groups do: the partial is laid over the new value key by key and
  through nested objects, its `null`s read as a reversal reads them
  ([Entry mutability & rollback](../../../data-model.md#entry-mutability--rollback)).
  `metadata.cutOff` and `chapters.closeReport` undo whole, so they
  compare as stored. Three blobs surface a concise summary
  instead of `recorded`: `metadata.nextTurnSuggestions` shows its item
  count (`none → 3 items`, `3 items → 4 items`, or `updated` when
  counts match and contents changed); `metadata.cutOff` shows `cause`
  (`none → max-output`, `max-output → window`, or `updated`); and
  `metadata.systemFailure` shows `kind` (`none → provider`,
  `provider → window`, or `updated`).
- **Sideless relationship views** (Diagnostics surfaces with `side: null`)
  resolve `a`'s and `b`'s names from live entities on the row's branch,
  then `entry.names` via `entry.pairIds`, reading `{{name}}'s view`
  (`history:field.namedView`) for `kind` (`a`) and `inverseKind` (`b`),
  falling back to `Character A's view` (`history:field.viewA`) and
  `Character B's view` (`history:field.viewB`) when unnamed. Two names
  that read alike are [told apart](#look-alikes--change-prose). World and
  Plot History tabs keep passing `side: 'a' | 'b'` (`Your view` /
  `Their view`), enforced by function overloads.

#### Look-alikes — change prose

No two things a clause names read the same, judged as a reader sees
them: whitespace collapsed and NFC (`cleanTerm`). Case is a difference a
reader sees.

- **A thing with an id**, a row, an entry or a chapter, takes a short id
  after its name when its label reads like another's in the clause: two
  live namesakes, two deleted ones, names that differ only in spacing,
  two `Unknown row`, `Unknown entry` or `Unknown chapter`. A name
  someone gave that reads like a word standing where a name would
  (`none`, `Unknown row`, `Top level`, `Unknown`) takes it even alone.
  The check repeats until no two labels match, since a name can end in
  another row's short id. A live and a `(deleted)` label already differ.
- **The short id** is the substring after the first `_` in `id` if
  present (else the full `id`), hyphens stripped, cut to the shortest
  length from `4, 6, 8, …` that makes every id in the group unique (the
  full `id`s if tails collide across prefixes).
- **A sideless relationship's two ends** compare with each other
  whichever views changed, and with the fallbacks `Character A's view`
  and `Character B's view`, in the prose and in the field-name summary.
  The target line keeps the bare names, which the hub's filter matches.
- **A thing without an id** can't be told apart, so quantities that read
  the same are summed under one name, and a world time falls back to
  seconds.

```
Faction: Iron Pact (#a1b2) → Iron Pact (#c3d4)
Faction: Iron Pact (deleted, #a1b2) → Iron Pact (deleted, #c3d4)
Chapter: Unknown chapter (#a1b2) → Unknown chapter (#c3d4)
Parent location: Unknown → Unknown (#a1b2)
Kael (#a1b2)'s view: "rival" → "ally"; Kael (#c3d4)'s view: "wary" → "fond"
```

#### Long text — change prose

In code points, both sides with whitespace collapsed and NFC-normalized
(`oneLine(s).normalize('NFC')`; also reused by colliding term-list items
above). NFC leaves a combining mark with no composed form as a code
point of its own, so a cut that would part one from its letter, a term's
head cut included, moves: a start back to the letter, an end past the
marks, over 40 characters if need be.

1. When both sides are 40 characters or fewer, both show whole.
2. Otherwise both start at one index: the earliest word start from 16
   characters before the first difference to the difference itself,
   or 16 before it when that range holds no word start, and never
   before the text's start. A word start is the text's start or an
   index after a space. The first difference is the first index where
   the sides differ, or the shorter side's length when one begins the
   other.
3. A side whose rest is 40 characters or fewer shows to its end.
   Otherwise it ends at the last space after the difference and no
   later than 40 characters from the start, a space exactly there
   included, or at the 40th character with none. A side never ends at
   or before the difference.
4. `…` marks a cut at either end.

```
old: A wary ranger from the northern marches who served the crown for a decade before the war.
new: A wary ranger from the northern marches who deserted the crown after a decade before the war.
Description: "…marches who served the crown for a…" → "…marches who deserted the crown after a…"

old: A wary ranger.
new: A wary ranger. He once served the crown before the war.
Description: "A wary ranger." → "A wary ranger. He once served the crown…"
```

#### Keys — change prose

In the `history` namespace, beside the `field.*` labels and
`unknownTarget` it reuses:

| Key                                       | en                                         |
| ----------------------------------------- | ------------------------------------------ |
| `prose.clause`                            | `{{field}}: {{change}}`                    |
| `prose.separator`                         | `; `                                       |
| `prose.listSeparator`                     | `, `                                       |
| `prose.changed`                           | `{{old}} → {{new}}`                        |
| `prose.quoted`                            | `"{{text}}"`                               |
| `prose.ellipsis`                          | `…`                                        |
| `prose.none`                              | `none`                                     |
| `prose.yes`, `prose.no`                   | `yes`, `no`                                |
| `prose.added`, `prose.removed`            | `added {{terms}}`, `removed {{terms}}`     |
| `prose.respelled`                         | `respelled {{pairs}}`                      |
| `prose.respelledPair`                     | `{{old}} as {{new}}`                       |
| `prose.quantity`                          | `{{name}} {{change}}`                      |
| `prose.lastSeen`, `prose.lastSeenNoPlace` | `{{entry}} at {{place}}`, `{{entry}}`      |
| `prose.deletedName`                       | `{{name}} (deleted)`                       |
| `prose.disambiguatedName`                 | `{{name}} (#{{id}})`                       |
| `prose.deletedDisambiguatedName`          | `{{name}} (deleted, #{{id}})`              |
| `prose.recorded`, `prose.updated`         | `recorded`, `updated`                      |
| `prose.items`                             | `{{count}} item` / `{{count}} items`       |
| `prose.seconds`                           | `{{count}}s`                               |
| `unknownEntry`                            | `Unknown entry`                            |
| `unknownChapter`                          | `Unknown chapter`                          |
| `field.namedView`                         | `{{name}}'s view`                          |
| `field.viewA`, `field.viewB`              | `Character A's view`, `Character B's view` |

Additional `history:field.*` labels cover the five Diagnostics-only
tables (`content`, `contentTokens`, `chapter`, `metadata`, `worldTime`,
`sceneEntities`, `summary`, `retrievalQueries`, `injectedHappenings`,
`model`, `reasoning`, `generationTimingMs`, `reasoningEstimate`,
`stateReport`, `nextTurnSuggestions`, `classifierCall`, `tokens`,
`promptSections`, `cutOff`, `systemFailure`, `theme`, `closeReport`,
`translatedText`, `eraName`, `position`).

`prose.added`, `prose.removed`, `prose.respelled`, and `prose.items`
take `count`, the terms, pairs, or items they name, for a locale whose
verb or noun agrees with it. A locale reorders inside a key, or flips
the arrow; code only joins finished fragments with the separator keys.
The parts of a list keep the order added, removed, respelled.

## Lore — separate kind

Lore lives in the `lore` table, not `entities`. Different schema,
different table, simpler than entities (more text-heavy, no
lifecycle, no scene presence, no actor semantics). The
detail-pane composition reflects the difference — fewer tabs,
simpler body shape, no Connections / Carrying / Assets /
Involvements analogs.

### Tab skeleton

```
Body | Settings | History
```

Three tabs. Settings + History parity with entity tabs preserves
the "this is a record-management surface, not just a content
editor" signal across kinds. Each absent tab is structurally
justified:

- No **Overview** — lore body is small enough to glance directly;
  no separate summary card needed.
- No **Carrying** — no holder semantics.
- No **Connections** — lore doesn't reference other entities;
  cross-lore via body text + tags + search.
- No **Assets** — parked until demand surfaces (per
  [`parked.md → Lore Assets`](../../../parked.md#lore-assets)).
- No **Involvements** — lore isn't an actor; doesn't participate in
  `happening_involvements`.

`Body` not `Identity`. `Identity` carries "who this is" framing
loaded for entities (description + visual + personality); lore has
subject matter, not identity. `Body` matches the schema field name
(`lore.body`) and reads as "the actual content of the lore entry."

### Detail head — lore

Mirrors the [entity detail head pattern](#detail-head-structure):

- **Title** (inline-editable with pencil) — equivalent of the entity
  name slot. Edits dirty the save session.
- **Recently-classified badge** — per
  [`patterns/entity.md → Recently-classified row accent`](../../patterns/entity.md#recently-classified-row-accent).
  Lore is classifier-touched at chapter close via the
  lore-management agent (per
  [`data-model.md → Chapters / memory system`](../../../data-model.md#chapters--memory-system));
  the same accent rule applies.
- **Overflow menu (⋯)**: `Export lore as JSON` (the row as an
  `aventuras-lore` `.avts` file: a download on desktop and web, the OS
  share sheet on native; no branch-local ids; like the entity export,
  live during generation, and with unsaved edits the file holds the
  saved row and a toast says so), `View raw JSON`,
  [`Delete`](#delete). **No `Set as lead`** — lead is a character-only concept
  per [`principles → Mode, lead, and narration`](../../principles.md#mode-lead-and-narration--three-orthogonal-concepts).

### Body tab — lore

Two fields, no sub-sections.

- **Category** — single-row input at the top of the pane. Free-form
  text per the schema (`magic-system`, `religion`, `cosmology` are
  illustrative, not enumerated). On focus, a popover surfaces
  existing categories from this branch's lore as autocomplete
  suggestions, keeping casual taxonomy consistent without forcing
  an enum. A category saves as typed or picked, casing included,
  its spacing and split accents cleaned as a keyword's are. Empty = `— uncategorized —` placeholder.
- **Body textarea** — grows with its content from 12 rows and
  scrolls internally past 40, per the
  [Textarea primitive](../../patterns/forms.md#textarea-primitive)'s
  content-driven height. Plain text per the schema; no markdown
  rendering or rich-text in v1. **Body is required**
  (see [Required body](#required-body--creation--edit-invariant) below).

Category lives on Body, not Settings, because category is
content-classification (answers "what kind of lore is this") and
pairs with the body it labels. Tags live on Settings — they
compose with the cross-cutting search and filter scaffolding
(per [`patterns/lists.md → search-bar-scope`](../../patterns/lists.md#search-bar-scope))
and pair with entity tags for cross-kind parity.

### Settings tab — lore

Four fields, top-down:

- **`injection_mode`** (enum select with explanation): `always` /
  `auto` (default) / `disabled`. Same select primitive entities
  use, with the same in-line explanation about how each mode
  interacts with retrieval.
  - `always` — force-injected into every prompt. Use sparingly
    (token cost).
  - `auto` — surfaced when retrieval (keyword + embedding +
    LLM-fallback) finds relevance with the current scene. Default.
  - `disabled` — never injected; lore is read-only reference
    material for the user.
- **`priority`** (integer input, narrow; range `0..100`). Default `0`.
  Inline `FormRow` hint text: "Higher priority makes this lore more
  likely to be picked when it's relevant. It won't surface lore the
  scene isn't about — use Always for that."
  That is the shipped semantic: priority feeds `pin_signal` as
  `priority/100`, which scales the row's score by
  `1 + k_pin × pin_signal` (`k_pin = 0.25` for lore). A no-op at the
  default `0`, and multiplicative, so it re-orders relevant lore rather
  than injecting irrelevant lore. See
  [`docs/memory/retrieval.md → Scoring function`](../../../memory/retrieval.md#scoring-function).
- **`keywords`** (chip row with `+ add`): the proper nouns and
  in-world terminology this lore should be retrieved by — "Vael",
  "the Aetherium", "blood-bound". This is the field the
  [load-bearing keyword pathway](../../../memory/retrieval.md#hybrid-retrieval-per-type)
  matches on: embedding models have no semantic prior for invented
  terms, so lore that is never keyworded is reachable only by
  thematic similarity. User-authored here; the lore-mgmt agent also
  emits keywords at chapter close. Distinct from `tags` — tags label,
  keywords retrieve.
- **`tags`** (chip row with `+ add`): edit destination for tags
  surfaced read-only on glance / search. Same shape and rule as entity
  tags.

What's not on lore Settings:

- No `status` / `retired_reason` — lore has no lifecycle.
- No `category` — content classification, not operational chrome
  (lives on Body).

### List sort — lore (static, two-layer)

No user sort controls — rule-driven and stable, mirroring the
entity sort philosophy at
[`patterns/entity.md → Entity list sort order`](../../patterns/entity.md#entity-list-sort-order--static-four-layer).

1. **Layer 1:** `priority` descending. Higher priority first.
2. **Layer 2 (tiebreaker):** `title` alphabetical.

Applies to both Browse rail and World list pane.

Priority-as-sort-key needs no caveat now that retrieval semantics are
settled: the sort and the ranker say the same thing — higher priority
is more important to the user — so the list order previews the ranking
preference rather than competing with it.

### List filter — lore

**No filter chips.** Lore has no orthogonal categorical axes that
warrant chip-shaped filtering — no `status` lifecycle, no in-scene
concept, free-form `category` doesn't enumerate predictably. The
list-pane filter chip row is hidden when `Lore` is the active
list-pane category. Same applies to the Browse rail when its scope
filter targets lore.

A future "categories as dynamic chips" surface — distinct
`lore.category` values rendered as filter chips — is plausible at
high lore volume but premature now. No standalone followup unless
real volume signals demand.

### Required body — creation + edit invariant

A lore entry cannot exist with an empty `body` — whitespace-only
counts as empty. Validation lives at two places:

- **Body tab save** — Save and `Cmd/Ctrl-S` disable while the
  body is empty; Discard stays live, per
  [`save-sessions.md → Invalid draft`](../../patterns/save-sessions.md#invalid-draft).
  The reason shows in the save bar prefixed with its tab
  (`Body: Lore needs a body.`).
- **Creation paths** (per [Per-row import](#per-row-import) /
  [`patterns/data.md → import-counterparts`](../../patterns/data.md#import-counterparts--file-based--vault)):
  - **Blank** — the same Body-tab rule applies: Save stays
    disabled until the draft's body is non-empty.
  - **From JSON file** — Zod schema marks `body` required;
    mismatch fails the existing friendly-error path.

### History tab — lore

Same shape as the entity [History tab](#history-tab) — delta log
filtered to `target_table = lore` and this `lore_id`. Search +
op-filter + sort + load-older chunking all carry over. Lore
writes (user edits + lore-management agent at chapter close) all
flow through the delta log per the standard authorship contract,
so the History tab surface is uniform across the kinds with no
lore-specific deviation.

## Collision review and entity merge

The classifier, or the per-turn writer creating a place or an
item, writes `name_collision_flag = true` on a freshly-created
entity when it may duplicate an existing namesake: a row of the
same name it didn't match strongly enough to absorb into, or a
partial namesake that a similar description, a shared scene or,
for a place, a shared parent makes likely. It stores that namesake as the
row's partner, and why it flagged. The flag means "this could be
a duplicate; the user should decide." Schema and classifier rules
live in
[`memory/edge-cases.md → Name collision`](../../../memory/edge-cases.md#name-collision-and-disambiguation),
[`memory/classifier.md → Disambiguation`](../../../memory/classifier.md#disambiguation-on-new-character-mentions)
and
[`memory/piggyback.md → Matching before creating`](../../../memory/piggyback.md#matching-before-creating).

The World panel is the only surface where the flag is resolved.
Three resolution paths are offered: **merge** the two rows into
one canonical entity, **rename** one to make them genuinely
distinct, or **keep as distinct** and accept both rows.
Lore has no collision flag — only the four entity kinds
(character / location / item / faction) carry it.

### Surfacing

A collision flag is a "do something" signal, not a "narrow your
view" signal. Chrome appears wherever the flag exists; no extra
discovery step.

1. **Top-bar review pill** — when one or more entities on the
   current branch carry a flag that pairs (below), a
   `⚠ N need review` pill renders inline in the World top-bar,
   alongside the
   [generation status pill](../../principles.md#universal-in-story-chrome).
   Warn-tinted to distinguish. Hidden when N=0. Click → scrolls
   the list-pane to the first flagged row (and expands its
   accordion group if collapsed). On phone the label collapses
   to glyph + count (`⚠ N`) parallel to the gen pill.
2. **Per-row collision strip — always visible on flagged rows.**
   Each flagged row carries an inline strip below the standard
   row composition: `⚠ Collides with <partner-name>` link plus a
   `Resolve →` button. Renders unconditionally — no filter
   activation, no extra tap to expose. Flagged rows show signal
   in-place wherever they live in the list (Active, Staged, or
   Retired group), warn-tinted so they read distinct from the
   surrounding rows. The strip is row-conditional (renders only
   on flagged rows), so unflagged rows stay decoration-clean and
   the
   [four-channel rule](../../patterns/entity.md#entity-row-indicators--four-orthogonal-channels)
   isn't violated for the common case.
3. **Collapsed-accordion badge** — when an accordion group
   (Active / Staged / Retired) is collapsed AND contains one or
   more flagged rows, the group header carries a small
   `⚠ N` count badge right of its chevron, outside the accordion
   trigger so pressing it never toggles the group. Keeps
   the signal visible without overriding the user's manual
   collapse intent. Click the badge → expands the group,
   scrolls to its first flagged row and moves focus to it.
   Hidden when the group is expanded (the strips themselves
   are visible) or when the group has no flagged rows.

The pill is the at-a-glance count and jump target. The strip is
the action surface. The badge is the bridge — keeps signal
visible when accordions hide rows. Every jump — pill, badge, or
the strip's `Collides with` link — moves focus to the row it
lands on: keyboard focus on web, the screen reader's on native.
On web, a surface that takes focus before the jump lands (a menu
opened in the meantime) keeps it.

A flagged row pairs with its stored partner, the namesake its
writer compared it against, so the strip names exactly that row
and nothing is guessed from names. Two rows are namesakes under the
classifier's rule
([`classifier.md → Disambiguation`](../../../memory/classifier.md#disambiguation-on-new-character-mentions)):
same kind, and the same name trimmed and lowercased, one name's
words inside the other's, or one name among the other's keywords;
staged and retired rows included. A flag is live while its partner is
on the branch, the two are still namesakes, and, for a `same-parent`
flag, the two still share a parent. A `duplicate` flag, which a chapter
close raises on a pair it judges one row, needs only its partner on the
branch: the pair is usually no namesake pair
([`chapter-close.md → 3f`](../../../memory/chapter-close.md#3f--world-upkeep))
([`piggyback.md → Matching before creating`](../../../memory/piggyback.md#matching-before-creating)).
Any other flag is dormant: it gets no strip and counts toward no pill
or badge, and every reader of a flag counts it as none, the
classifier's partner order and its rename's raise included
([`classifier.md → What the classifier writes`](../../../memory/classifier.md#what-the-classifier-writes)).
World's writes keep dormant flags from forming, each in the same
action and delta-logged, so CTRL-Z re-flags the row:

- a [delete](#delete) clears the flag of every row whose partner it
  removes;
- a rename (a detail-pane Save, or the dialog's [Rename](#rename))
  after which a flagged row and its partner stop being namesakes
  clears that row's flag;
- a re-parent (a detail-pane Save) that separates a `same-parent`
  pair clears the flag, as a rename does;
- a [merge](#merge) re-points a flag whose partner it deletes at the
  surviving row, and then clears any flag pairing the surviving row
  that isn't a namesake pair any more, since the merge can change
  its name, or a place's parent. A surviving row whose own flag named
  the deleted row takes the deleted row's live partner and reason
  instead ([Reversibility](#reversibility)).

A `duplicate` flag holds while its partner stands, whether or not the
pair is still a namesake pair (a close re-marks a namesake flag
`duplicate`), so no rename, re-parent or merge clears it.

A reversal can still leave one, such as undoing the partner's
create, and so can a pass's rename that renames the row, which writes
no flag columns. It
stays hidden until its pair holds again (the partner returns, and ids
are never reused, so only the same row can, or a later rename or move
makes the two a pair again), until a pass re-points it at a new
holder, or until resolving a pair that includes its row clears it
([Authorship and 3+ collisions](#authorship-and-3-collisions)).

A "Needs review" filter chip was considered and rejected:
filter chips are for browsing modes, and a collision is an
attention signal. Filtering layered an extra tap between the
user and the action with no compensating browsing benefit.

### Resolve dialog

`Resolve →` opens a modal anchored to the World panel. Header
states the collision from the two rows' current names:
`⚠ Two characters named "Kael"` when the names are the same (places,
items or factions by the pair's kind), and
`⚠ "Kael" may be "Kael Stormborn"` otherwise, the row the strip was
opened from first. Under it, a reason line gives why that row was
flagged:

| Stored reason | Line                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------- |
| `alike`       | Their descriptions read alike.                                                                |
| `ambiguous`   | Their descriptions are partly alike.                                                          |
| `distinct`    | Their descriptions differ.                                                                    |
| `duplicate`   | The chapter close judged these the same.                                                      |
| `in-scene`    | Their descriptions differ, but "Kael Stormborn" was in the scene where "Kael" first appeared. |
| `name-taken`  | The turns call "the hooded stranger" by a name "Kael" already holds.                          |
| `no-signal`   | Their descriptions couldn't be compared.                                                      |
| `same-parent` | Both are in "The Rusty Anchor". (At the root: Both are top-level places.)                     |
| `unplaced`    | "Varn" was created with no known location, so it may be "Varn".                               |

When the two are namesakes only through a keyword, a basis line
names it, read from the current keywords:
`"Marta" also goes by "the innkeeper".` The dialog then offers the
three resolution paths as a primary action picker:

```
[ Merge into one ] [ Rename one ] [ Keep as distinct ]
```

Default is `Merge` — the most common intended resolution. Each
path collapses the dialog to a different body shape (below).
All paths are dismissible without writes (`Cancel` in the footer
or Esc). On phone only, the title and the mode picker stay fixed
while the reason, basis and description lines become the first block
of the scrolling body, so the merge choices keep their room; wider
tiers keep the fixed header.

When the open row has unsaved edits, `Resolve →` routes through
the pane's Save / Discard / Cancel guard first, as [Delete](#delete)
does. While open, the dialog reads both rows live: it closes on its
own once either row is gone or the pair stops being flagged (a
rename on another surface that clears the flag or leaves it dormant), and when the screen loses
focus. A refusal shows inline in the dialog, which stays open. A resolution that lands
closes it and toasts the result ("Merged into <name>.", "Names
saved.", "Kept as distinct."); a refusal that arrives after the
dialog has closed shows as an error toast instead, worded without
the dialog's advice (no row to pick any more). After a
resolution the list re-derives — the pill count drops and the strip
goes; with 3+ namesakes, a flag naming a row outside the pair keeps
its strip ([Authorship and 3+ collisions](#authorship-and-3-collisions)).

#### Merge

The body renders the two rows side-by-side with a **canonical
picker** at the top: a segment toggle picking which row's `id`
survives, each option naming its side (`Kael · Older · 3 days ago`)
since namesakes created close together read alike otherwise
(full-width radio rows on phone, where a half-width segment would
clip). The selection alone marks the surviving side, under the label
"Canonical (this row survives)"; an option's text stays the same
whichever side is picked. The non-canonical row is deleted at
end-of-merge.
Default selection is the older row by `created_at` — the older
row tends to have more accumulated state (relations, lore
links, history), so absorbing the newer one into it preserves
more by default.

**A row the branch's entries name survives.** When one row of the
pair is the branch's lead, or an entry on the branch is stamped with
it as its lead
([`data-model.md → The lead`](../../../data-model.md#the-lead)), the
picker is fixed to that row whatever its age, and a line under it
reads `<name> is or was this branch's lead, so this row stays.` When
both rows are, the pair can't merge: `Merge into one` is unavailable,
the dialog opens on `Rename one`, and a line under the paths reads
`Both have been this branch's lead, so they can't merge. Rename one or
keep them distinct.` When the read of which rows are held fails, the
dialog doesn't open, since its picker would be free, and an error toast
reads `Couldn't open this collision: checking whether either row is or
was this branch's lead failed.`

Below the picker, a **per-field resolution table** lists fields
that diverge between the two:

| field        | Older · 3 days ago · Canonical                              | Newer · just now            |
| ------------ | ----------------------------------------------------------- | --------------------------- |
| description  | (•) wandering swordsman…                                    | ( ) guardsman at city gate… |
| status       | (•) active                                                  | ( ) active                  |
| `keywords[]` | union (default) — deselect per conflicting keyword          |                             |
| `tags[]`     | union (default) — deselect per conflicting tag              |                             |
| `state` JSON | follows the canonical row · edit on detail pane after merge |                             |

Field-level rules:

- **Divergent fields only.** Identical values on both sides
  don't render — there's no decision to make. The table lists
  only fields where side A and side B differ.
- **Top-level scalars** (`name`, `description`, `status`,
  `retired_reason`, `injection_mode`, `priority`) — radio per row
  when divergent.
- **`keywords[]`** — union by default with a per-keyword deselect,
  same shape as tags. Both lists compare by the classifier's term
  normalization, so a case variant is the same term, shown in the
  canonical's spelling when both rows hold it. Renders only when the
  two sets differ under that rule; otherwise the merge keeps the
  canonical's own list as it is. Union rather than canonical-side
  because keywords drive retrieval matching, so dropping the losing
  side's aliases would narrow what the merged entity can be found by.
  When the two names differ (a partial pair), the name the merge
  doesn't keep joins the union as one more keyword, on by default
  and deselectable like the rest, so retrieval and later matching
  still find the merged entity by it. It's left out when the merged
  entity already answers to it, and the row renders for it even when
  the two keyword sets match.
- **`tags[]`** — union by default with a per-tag deselect.
  Renders only when the two tag sets differ. The merged list, here
  and for keywords, keeps the canonical's entries in their order,
  with the other row's additions after them, the order the chips
  show. The merge builds it from the rows as they are when it
  writes, less the terms the user dropped.
- **`state` JSON** — taken whole-side from canonical. Per-field
  diff inside `state` is out of scope for v1: schema shape
  varies per kind (character / location / item / faction),
  traversal/diff UI gets complex fast, and the canonical-picker
  default already encodes "older row's state wins." When the
  user wants the newer row's state, picking it as canonical and
  then editing top-level scalars from the loser is a clean
  two-step path. Surfaced as an inline note.
- **Long-text values.** Description and other prose-shaped
  fields wrap freely where the choices sit in columns (modal
  scrolls). On stacked tiers (phone, and every native tier), a
  3-line clamp applies with a "..." trailing truncation; tap
  the prose body to expand the row in place (prose that fits in
  three lines offers no tap). Radios stay tappable
  independently — the tap zone splits between the radio circle
  and the prose body. Keeps comparison glance-able when prose
  diverges in length.
- **Side identification.** On web above phone, a header row above
  the columns names each side (`Older · 3 days ago`,
  `Newer · just now`), the canonical's with a `· Canonical` suffix,
  since nothing else marks the surviving column there.
  Stacked tiers (phone, and every native tier) have no header row,
  so each radio's value carries an inline age caption underneath
  the prose, without the suffix — the wall-clock relative time the canonical picker
  shows, since an entity records when it was created, not the turn.
  Each stacked field is one radio group named by the field. Each
  radio is self-describing without relying on column position: its
  accessible name is the caption and the value
  (`Older · 3 days ago: active`).

A **relations summary** below the field table tells the user
what the merge carries over and what it drops (read-only —
relations always follow the canonical id). It shows the
non-canonical's counts:

- `Awareness rows: <N>` — the non-canonical's; re-created on the
  canonical except those the footnote counts as duplicates.
- `Involvements: <N>` — the non-canonical's; re-created on the
  canonical except those the footnote counts as duplicates.
- `Relationships: <N>` re-created on the canonical, one per other
  character. A relationship between the two rows is dropped; one
  the canonical already has with the same character keeps the
  canonical's views, taking the duplicate's only where its own is
  blank.
- `Inverse refs: <N>` other entities point at non-canonical via
  `inventory[]`, `equipped_items[]`, `current_location_id`,
  `parent_location_id`, `at_location_id`, or `faction_id` —
  rewritten to canonical. A ref between the two rows doesn't
  count: it collapses rather than moves, and when it is the
  canonical's (a location parented under the non-canonical) a
  footnote says the canonical loses it and becomes unplaced.
  A canonical already unplaced before the merge takes the
  non-canonical's placement instead, unless the non-canonical is
  unplaced too, or its parent is retired, would put the canonical
  inside itself or sits on a broken chain, or would put the story
  inside a disabled place; it then stays unplaced. A footnote says
  which of the two happens; the stays-unplaced one lists every cause
  that can keep it there, not the one that did.
  A holder of a non-canonical item drops it instead when the canonical item
  already has a position ([Reversibility](#reversibility)), and
  still counts here.
- `Embeddings: <0|1>` vec0 row from non-canonical dropped (the
  canonical re-embeds if any of its embedded fields changed).
- `Items left unheld: <N>` items the non-canonical carries that
  nothing else holds or places. `state` follows the canonical, so
  they lose their holder.
- `Translation rows dropped: <N>` — the non-canonical's and its
  relationships'. The canonical keeps its own.

Duplicate handling is deterministic and not user-facing: when an
awareness row from non-canonical would collide on
`(branch_id, character_id, happening_id)` with an existing
canonical row, the canonical's row stays and the loser's row is
dropped, except that a pin the user set on the loser's row carries to
the canonical's when the user didn't set that one
([Reversibility](#reversibility)). An involvement in a happening the canonical already takes
part in is dropped the same way: the table has no UNIQUE, but two
involvements of one entity in one happening say nothing one row
doesn't, and the canonical's `role` stays. For the same reason, of
the non-canonical's own involvements in one happening only the first
moves, with its `role`. A relationship the canonical already has
with the same character is the UNIQUE
`(branch_id, a_id, b_id)` case, handled as the list says. A
footnote under the relations summary counts each of these when the
case fires, and says when a holder loses an item because the
canonical item is already held or placed, that the relationship
between the two is dropped, or that the canonical's own ref to the
non-canonical is cleared.

A link row whose other end the branch no longer has (a happening or
character a reversed create removed) isn't counted or moved: a copy
would name a missing row, so the non-canonical's delete removes it
with the rest.

Footer:

```
[ Cancel ]        [ Merge into the <older|newer> <canonical-name> ]
```

The primary button echoes the canonical pick, its side as well as
its name, to keep the destructive direction obvious: the two names
match by construction.

No merge moves the lead flag: a lead kept as the canonical keeps it,
and a canonical that isn't the lead stays unflagged
([`data-model.md → The lead`](../../../data-model.md#the-lead)).

The merge refuses, with the reason inline and nothing written, when
the non-canonical is the branch's lead or an entry on the branch is
stamped with it (`lead-entity`, the backstop to the fixed picker), and
when the canonical location descends from the
non-canonical through another location (`parent-cycle`: rewriting
that location's parent to the canonical would make the canonical its
own ancestor — picking the other row as canonical merges cleanly).
A parent chain the merge touches that already loops or runs past
the depth cap refuses as `parent-chain-broken`; fix that chain
first. A location merge also runs the checks a Save does
([`data-model.md → LocationState shape`](../../../data-model.md#locationstate-shape)),
on the status, mode and parent it would leave: it refuses a retired
result while the story is in either place (`story-inside`) or while
either has a place inside that isn't retired (`places-inside`), a
result that isn't retired under a retired parent (`retired-parent`),
and a result that puts the place the story is in inside a disabled
place it wasn't inside, by that place's own mode or an ancestor's
(`story-inside`): as with a Save, a disabled region the story walked
into stays mergeable. A merge that changes which places are disabled adds
no line to the confirm. A retired row comes back through a merge too:
picking `active` for the status brings it back, and its retired
children may sit inside the active result. The reason clears once the
user changes a merge choice.

**The tail scene.** The tail entry's scene is the next turn's
retrieval floor, and the newer row a default merge deletes is the one
a later turn most likely put there. So when the non-canonical is in
the tail's scene or is its location, the merge points the tail at the
canonical: the id in `sceneEntities` becomes the canonical's (dropped
when the canonical is already there), and a `currentLocationId`
naming the non-canonical becomes the canonical's. The floor seats
only active rows, so the canonical is also promoted when its merged
status is `staged`, whatever its kind, even if the status choice was
left on staged; and a character canonical that takes the
non-canonical's place in the scene takes the tail's location when
that location is known. A canonical the scene already held beside
the non-canonical keeps its own location, which may be a manual
edit; it is still promoted. No other row is written: the scene isn't
re-folded and bystanders aren't re-anchored. A location merge tracks
no characters, since the ref rewrite already moves those at the
loser.

#### Rename

Body is a single inline rename form, two rows stacked:

```
Older · 3 days ago:   [ Kael                       ]
Newer · just now:     [ Kaelan (the guardsman)     ]
```

Editing either field dirties the form. A rename made elsewhere while
the dialog is open (a pass, another surface) replaces a field still
showing that row's old name, so Save can't send the old name back over
it; a field the user edited keeps the edit. Save commits under one
delta `action_id`: an `updateEntity` per row whose name changed,
and the flag cleared on each row of the pair whose partner is the
other row, or whose flag is [dormant](#surfacing) under the new
names (folded into that row's rename when it has one). A flag
naming a third row that is live under the new names stays, as its
own question, even one that was dormant before. A flag on any other
row clears too when the rename leaves that row and its partner no
longer namesakes, a `duplicate` flag excepted ([Surfacing](#surfacing)). No other writes — both
rows continue to exist. Names save trimmed.

Validation: a name must change, both trimmed names must be
non-empty, and they must stop matching by name: neither the same
name trimmed and lowercased, nor one name's words inside the
other's. So a change of letter case alone still collides. Keywords
don't count, since the form edits names only, so a pair that matched
through a keyword passes once a name changes. Save disables until that holds, and the help line says
which rule fails (an untouched form shows the plain prompt to change
a name).

A name another row outside the pair already has, the same name
trimmed and lowercased, shows `Another row already has that name.`
under its field. It's a hint, not a block: the user may keep it, as Keep as
distinct allows, and the save writes no flag for the new pair. The
detail pane's name field shows the same hint for a typed name that
matches any other row of its kind, in create mode too.

#### Keep as distinct

Body is a confirmation panel:

> Both `Kael` entities will continue to exist with the same
> name. Retrieval treats them by id, but storyteller responses
> may conflate them in prose. Polymorphic naming is a
> documented v1 limitation
> ([`edge-cases.md → Polymorphic naming`](../../../memory/edge-cases.md#polymorphic-naming--v1-limitation))
> — the schema doesn't enforce unique names. The flag clears;
> no other writes.

Footer:

```
[ Cancel ]                              [ Keep as distinct ]
```

On a partial pair the panel reads "`Kael` and `Kael Stormborn` will
both continue to exist. The flag clears; no other writes." The
same-name limitation doesn't apply, so it isn't cited.

Confirming clears the flag on each row of the pair whose partner is
the other row, or whose flag is [dormant](#surfacing), one delta per
row, without writing anything else. Clearing only the row the strip
was opened from would leave a flag on the other row that names it, or
a dormant one, with nothing left to resolve it; a live flag naming a
third row stays, as its own question. On a same-name pair the user is opting
into the v1 limitation with eyes open.

### Reversibility

All three paths write deltas under a single `action_id` so
[CTRL-Z rollback](../../../data-model.md#entry-mutability--rollback)
unwinds the resolution as one step.

Merge writes, in order:

- `entities` op=`update` on canonical: the scalars taken from the
  non-canonical, the tag and keyword unions, `state` when it held a
  ref to the non-canonical (the ref collapses — a scalar nulls, an
  array drops it — since a location can't parent itself), the
  non-canonical's `at_location_id` when the canonical item has no
  position of its own (no holder, no placement), so the merged item
  keeps whichever position either side had, and the canonical's flag
  when the merge changes it. The flag stays when it names a live
  namesake of the merged row other than the non-canonical, and for a
  `same-parent` flag one that still shares the merged row's parent.
  Otherwise (its partner is the non-canonical, is gone, or no longer
  pairs with the merged row) the canonical takes over the
  non-canonical's own partner and reason when that row is live, isn't
  the canonical and pairs with the merged row under that reason; else
  the flag clears. Names and parents are read as they stand after the
  merge.
- `entities` op=`update` on every other entity that held a ref to
  the non-canonical: its `state` paths rewritten to the canonical,
  one patch per entity, a character's `lastSeenAt` location among
  them. An item has at most one position
  ([`data-model.md → ItemState shape`](../../../data-model.md#itemstate-shape)),
  so when the canonical item is already held or placed by
  `at_location_id`, a character holding the non-canonical drops it
  instead of pointing at the canonical; otherwise its holders point
  at the canonical. Within one character, `equipped_items` and
  `inventory` count as one list for that de-duplication, equipped
  winning.
- `entities` op=`update` on every other flagged row whose partner is
  the non-canonical or the canonical: a partner naming the
  non-canonical becomes the canonical, and the flag clears (with its
  partner and reason) when the row and the merged canonical aren't
  namesakes, or for a `same-parent` flag no longer share a parent,
  both read as they stand after the merge; no write when neither
  applies. Folded into that row's `state` patch above when it has
  one.
- `happening_awareness` op=`create` per moved row, on the
  canonical, carrying the row's `retrieval_count`, with `$machinePin`
  in its `undo_payload` when the moved row's pin wasn't the user's
  ([`data-model.md → Entry mutability & rollback`](../../../data-model.md#entry-mutability--rollback)).
  A row for a happening the canonical already knows, or one gone from
  the branch, isn't moved.
- `happening_awareness` op=`update` on the canonical's row for a
  happening both know, when the user set the non-canonical's pin and
  not the canonical's: the canonical's row takes that pin and it
  becomes the user's. It is written even when the two values are
  equal, since the write is what makes the pin theirs.
- `happening_involvements` op=`create` per moved row, on the
  canonical. One in a happening the canonical already takes part in
  or one gone from the branch isn't moved, nor one after the
  non-canonical's first in the same happening.
- `character_relationships` op=`create` (op=`update` when the
  canonical already has a row with that character) per character
  the non-canonical relates to, the views merged with the
  canonical's non-null view winning; no write when the canonical's
  row already holds them. The row keeps `a_id < b_id`, so a view
  changes column when the order flips. A relationship between the
  two rows, or with a character gone from the branch, isn't moved.
- `story_entries` metadata update on the tail entry when its scene
  names the non-canonical, or it is the tail's location
  ([Merge](#merge), the tail scene).
- `entities` op=`delete` on non-canonical, through the entity
  [delete](#delete) arm: its `undo_payload` carries the row and
  holds its original link rows and translations (its own and its
  relationships'), which the cascade removes. Translations are
  dropped, not moved: a translation belongs to a value the
  canonical may not take, and the canonical keeps its own.
- When the tail was rewritten, the canonical's scene effects: a
  promotion to `active` when its merged status is `staged` (folded
  into the canonical's update above when that already writes
  `status`, else its own `op=update`), and, for a character the
  merge brings into the scene, the tail's location as its
  `current_location_id` (folded into the
  canonical's `state` patch when it has one, else its own
  `op=update`).

Moved link rows are new rows with new ids, so their edits from
before the merge stay with the originals in the delete's payload.
They are user creates, though: a prose edit's sweep that reverses
the classifier pass which made the originals leaves the copies on
the canonical, unless a copy names a row that pass created
(rollback and regenerate sweep the merge group too and take them).
An awareness copy's pin is the exception: it keeps the owner it had
on the non-canonical, so a pin a pass or a close set stays theirs to
tune, and one the user set stays the user's
([`chapter-close.md → 3d`](../../../memory/chapter-close.md#3d--awareness-pin-tuning)).
CTRL-Z restores the non-canonical as it was, with its original link
rows and translations, the refs and the tail scene; puts the
canonical's earlier columns back (scalars, tags, keywords, the flag
with its partner and reason, and `state`, a tracked location
included), except a field, term or count a pass wrote since, which
stays; re-points the flags it moved back at the non-canonical;
puts back the pin it carried to a canonical awareness row, which
stops being the user's, unless the user set that pin since;
and removes the rows the merge created on the canonical.

Embeddings are not delta-logged
([`data-model.md → embeddings`](../../../data-model.md#diagram)) —
the loser's vec0 row drops when its entity row is deleted; on
rollback the restored entity row flags `embedding_stale` and
re-embeds at the next pre-retrieval sync stage, per the
[sync-before-read contract](../../../memory/retrieval.md#compute-lifecycle).
The user-visible behavior is "merge is reversible" — the
non-trivial wiring lives below the surface.

Rename writes an `entities` op=`update` per renamed row, and one
per flag it clears on a row it doesn't rename. Keep as distinct
writes one `entities` op=`update` per row of the pair whose flag it
clears. Both unwind as one step, like the merge.

### Edit restrictions during in-flight generation

The resolve dialog is a write surface; per
[`principles.md → Edit restrictions during in-flight generation`](../../principles.md#edit-restrictions-during-in-flight-generation),
the `Resolve →` button is disabled while a turn, a memory update or
a chapter close is running, with the same disabled-tooltip
language as the entity save bar. A dialog already open
when generation starts stays open, with every submit disabled and
that reason under its footer; the write refuses while generation
is in flight regardless. The pill and strips stay visible —
discovery isn't gated, only the write.

### Authorship and 3+ collisions

Resolution writes deltas with `source = user_edit`. The classifier
or the per-turn writer sets the flag, with its partner and reason, at
create; a pass also sets it when a rename meets a name another row
holds, and chapter close on a row it judges a duplicate
([authorship contract](../../../data-model.md#authorship-contract));
clearing it is always a user write, delta-logged, so CTRL-Z
re-flags the row. Where
[user precedence](../../../memory/cadence.md#user-edits-and-classifier-writes)
applies (every field a pass or a close updates), what a resolution
writes counts as the user's: a classifier fact from prose older than
the resolution doesn't overwrite it. That includes a relationship
view the merge carries over from the non-canonical, though the
classifier first wrote it. A moved awareness row's pin is the
exception: it keeps its owner ([Reversibility](#reversibility)).
Only what the resolution changes counts — an unchanged column isn't
written, except a pin the merge carries to the canonical's awareness
row, which is written to make it the user's.

The dialog handles two-side merges only. When 3+ entities are
namesakes, the user iterates: each flagged row's strip names its own
stored partner, and resolving a pair clears only the flags of that
pair that name each other or are dormant. A live flag on a row of the
pair that names a third row stays, since it is a separate question, and a merge that deletes a flagged row's partner re-points
the flag at the surviving row. A surviving row whose own partner was
the deleted row takes the deleted row's live partner and reason
instead, when that row pairs with the merged row under that reason (a
namesake, for `same-parent` one sharing its parent, and for `duplicate`
any row).
So a dormant flag clears the next time its row is in a resolved
pair. N-way merge UI is not v1.

## Mobile expression

Phone forces master-detail collapse: list-first by default, detail
opens as a full-screen route within the World surface, back returns
to list. Tablet inherits the desktop 2-pane layout cramped at the
narrow end (~430 px detail pane on iPad portrait); detail-pane tab
nav reroutes to the Select primitive when the desktop tab strip
overflows.

- **Master-detail collapse on phone** per
  [`mobile/collapse.md → Two-pane navigation surfaces (World, Plot, Settings)`](../../foundations/mobile/collapse.md#two-pane-navigation-surfaces-world-plot-settings).
  List visible by default; row tap navigates to detail as a
  full-screen route (back-on-left returns to list state). The
  master-detail sub-header (`Characters / Kael Vex`) sits below
  the slim phone top bar at the route level.
- **Top-bar shape on phone** per
  [`mobile/navigation.md → Phone`](../../foundations/mobile/navigation.md#phone--640-px):
  slim single-row `[←] [<title> / World] [pill] [⛭] [⚲]`. The
  breadcrumb stays `<title> / World` on the detail route too — the
  sub-header already leads with the kind, per
  [`principles.md → Master-detail sub-header`](../../principles.md#master-detail-sub-header)
  (parent segments tappable per the breadcrumb-tappability
  amendment, current segment inert with tap-to-tooltip on truncation
  per
  [`mobile/touch.md`](../../foundations/mobile/touch.md#tap-to-tooltip-on-inert-chrome-text)).
- **Detail-pane tab navigation reroutes on narrow widths.** Tab
  strip is the desktop primitive; on tablet detail panes that
  can't fit the full strip (count > 3 — character at 8, location /
  item / faction at 7), and on phone always, the tab list hands
  off to the Select primitive's render-mode cascade per
  [`patterns/forms.md → Select primitive`](../../patterns/forms.md#select-primitive).
  The cascade picks segment mode for ≤ 2 options on phone, dropdown
  otherwise. Phone-tier dropdown opens via Sheet (short) per
  [`mobile/layout.md → Surface bindings`](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces);
  tablet-tier dropdown opens via anchored Popover. Same data,
  different primitive — analogous to the Reader rail's tier-aware
  swap. Lore (3 tabs): Tab strip on desktop and tablet, Select
  dropdown on phone (3 > 2, the mobile cardinality cutoff).
- **List-pane category dropdown** (`[Characters ▾]`) is already a
  custom Select component (not a native `<select>`); on phone the
  dropdown render mode opens via Sheet (short) per the same binding
  as the tab dropdown, tall enough for its five categories.
- **List-pane chrome** stacks vertically on phone — search input
  one row, filter chips wrapping below via the existing
  `flex-wrap` rule. No layout change.
- **Detail-head overflow menu (`⋯`)** binds to Popover on desktop /
  tablet, Sheet (short) on phone per
  [`mobile/layout.md → Surface bindings`](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces).
  Same content (`Set as lead` / `Export entity as JSON` /
  `View raw JSON` / `Delete entity`). Lore detail-head omits
  `Set as lead` (per the existing per-kind note); rule otherwise
  identical.
- **Per-row import affordance** — the EntityListPane `[+]`
  icon-action reads naturally on phone too (touch-tier hit area
  per the icon-actions touch-tier minimum). The import-counterparts
  dropdown (`Blank` / `From JSON file…`) opens
  as Sheet (short) on phone per the layout binding for
  popover-style menus.
- **Raw JSON viewer** inherits the binding-table mapping: Sheet
  (right ~440 px) on desktop, Sheet (bottom, tall ~95 %) on phone
  per [`mobile/layout.md → Surface bindings`](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces).
- **Overview portrait reflows on phone.** The detail-head portrait
  slot floats at 220 px upper-right on desktop and tablet; on
  phone that eats ~56 % of the 390 px viewport, squeezing
  description prose. Phone tier: portrait stacks below the prose
  at ~100 px, matching the peek body's compact portrait (glance
  content first, visual reference below). Tap the portrait to
  view it full-size per
  [`principles.md → Tap a thumbnail to see it full-size`](../../principles.md#tap-a-thumbnail-to-see-it-full-size).
- **Form-field rows** follow the
  [stacked-on-narrow-container rule](../../patterns/forms.md#form-rows--stacked-on-narrow-container)
  shared with story-settings, app-settings, plot, and vault
  calendars — 2-col grid (180 px label-left / 1fr input-right,
  uppercase monospace label) when the form container is
  `≥ 640 px`, stacked single-column block (sentence-case sans
  label above, full-width input below) when the form container
  is `< 640 px`. Phone and tablet portrait detail panes stack;
  tablet landscape and desktop stay 2-col. Type-hint applies
  `overflow-wrap: anywhere` so long monospace strings break
  cleanly when 2-col is active.
- **History tab controls are container-keyed, not tier-keyed.** The
  History tab's `Toolbar` follows the
  [Toolbar container-keyed overflow rule](../../patterns/toolbar.md#cross-tier-overflow-rule):
  a single horizontal row (search, op-filter chips, sort picker)
  when the tab's own container is `≥ 1024 px`, and stacked below
  that — search on its own full-width row first, filter and sort
  chips wrapping beneath — regardless of device tier. Prevents the
  search field from collapsing to a multi-line vertical block at
  narrow widths.
- **Save bar on phone** stays at the bottom edge of the detail
  route's scroll region per
  [`patterns/save-sessions.md`](../../patterns/save-sessions.md) and
  rides above the soft keyboard per
  [`mobile/touch.md → Save bar on phone`](../../foundations/mobile/touch.md#save-bar-on-phone):
  the route reserves the keyboard's height. Navigate-away guard stays
  active throughout, including while the keyboard is open.
- **Stack-aware Return** binds the chrome `←`, Android
  `BackHandler`, and iOS swipe-back to the existing pop-one-level
  semantics per
  [`mobile/navigation.md → Stack-aware Return`](../../foundations/mobile/navigation.md#stack-aware-return-on-mobile).
  List ↔ detail navigation is a sub-stack within the World
  surface; back from detail routes to list, not to the prior
  top-level surface. Dirty-state save-session guard fires before
  the back action per
  [`patterns/save-sessions.md`](../../patterns/save-sessions.md).
- **Phone landscape** (~700–900 px) lands in tablet tier per the
  [responsive contract](../../foundations/mobile/responsive.md).
  2-pane (list ~340 px, detail ~360–560 px); cramped but usable.
  Tab-strip overflow rule applies per the tablet column.
- **Resolve dialog stays a Modal** on phone, as a short Modal does
  per
  [`mobile/layout.md → Mapping — desktop to mobile`](../../foundations/mobile/layout.md#mapping--desktop-to-mobile);
  it has no Sheet expression. Its body scrolls and its footer stays
  put. Its title and mode picker stay fixed, while the reason, basis
  and description lines open the scrolling body so the merge choices
  keep their room; wider tiers keep the fixed header
  ([Resolve dialog](#resolve-dialog)). The merge body's column grid ([Merge](#merge)) stacks: each
  divergent field is a section (field name as header, then a radio
  row per side), and with no column headers to read, each radio
  carries an inline age caption under its value. The canonical
  picker becomes full-width radio rows, and prose values clamp to 3
  lines with tap-to-expand, the tap zone split from the radio's.
  The relations summary stays single-column.
- **Top-bar review pill** collapses on phone parallel to the
  [generation pill](../../principles.md#universal-in-story-chrome).
  The `need review` label drops; the warn glyph and the count
  number stay (`⚠ N`) so the at-a-glance signal survives without
  competing with the breadcrumb and actions cluster for line
  space. Full label returns at tablet+. The collapsed pill stays
  click-targetable — same affordance as desktop.
- **Per-row collision strip** wraps cleanly on phone — the
  collide-with link and Resolve button drop to a second row
  inside the strip when the row width can't fit them.
- **Collapsed-accordion badge** stays inline with the group
  header on phone. Group headers reflow no differently from
  their unflagged counterparts; the badge sits after the count
  in the same row.
