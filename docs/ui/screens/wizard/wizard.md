# Story creation wizard

**Wireframe:** [`wizard.html`](./wizard.html) — interactive

The canonical creation path from `+ New story` to first reader
entry. Five-step linear-with-back-jump flow that authors a
complete story (definition + initial cast + initial lore +
opening) in one atomic commit.

Cross-cutting principles that govern this surface live in
[principles.md](../../principles.md). Relevant sections:

- [Mode, lead, and narration](../../principles.md#mode-lead-and-narration--three-orthogonal-concepts)
  (cross-field constraint enforced at step 4 / step 5)
- [Settings architecture — split by location](../../principles.md#settings-architecture--split-by-location)
  (definitional fields wizard-authored, operational copies from
  app defaults)
- [Icon-actions pattern](../../patterns/icon-actions.md) (governs
  ✕ / ⭐-set-as-lead row affordances on the cast and lore lists)

## Layout

```
┌──────────────────────────────────────────────────────────────┐
│ [← Cancel]               New story · step N of 5             │  ← wizard chrome
├──────────────────────────────────────────────────────────────┤
│ [Frame ●] [Calendar ○] [World ○] [Cast ○] [Opening ○]        │  ← step indicator
├──────────────────────────────────────────────────────────────┤
│                                                                │
│   {step heading: "How is this story told?" / etc.}             │
│   {step body — composition varies per step}                    │
│                                                                │
│                                                                │
│                                                                │
├──────────────────────────────────────────────────────────────┤
│ [Save as draft]                          [← Back]  [Next →]   │  ← footer
└──────────────────────────────────────────────────────────────┘
```

Full-page replacement. App's normal top-bar (Actions / Settings
gear / story breadcrumb) is hidden — wizard chrome IS the action
vocabulary.

## Top-bar shell

Wizard-specific:

- **`← Cancel`** (top-left) — returns to story-list, **preserves
  the auto-saved session** (per
  [story-list.md → Concurrent-state prompts](../story-list/story-list.md#unfinished-wizard-session-automatic-safety-net)).
  Window/tab close has identical semantics.
- **`New story · step N of 5`** centered — title with step counter.
  Replaces the usual story-title breadcrumb (no story exists yet).
- **No `Actions ⚲` menu, no `⚙` Settings gear.** Wizard isn't a
  story context, the chrome IS the action surface, and a
  near-empty Actions menu would be worse than no menu.

## Step indicator

Horizontal pill row below the top-bar:

- **Filled dot (●)** = completed step.
- **Hollow dot (○)** = pending.
- **Active step** gets accent treatment.
- **Backward-jump clickable** on completed pills.
- **Forward-jump** re-enters an already-visited step only. A pill
  past the furthest step reached stays inert, and a visited pill
  goes inert again if a gating step before it has since been
  invalidated. `Next →` (which validates the current step) is the
  only way to reach a step for the first time.
- **Auto-save** fires on any nav (Next / Back / pill click).

Named-not-numbered: 5 steps fit comfortably; names give spatial
sense ("ah, almost done, on Opening").

## Footer

```
[Save as draft]                                [← Back]  [Next →]
```

- **`Save as draft`** — anywhere in flow. Creates `stories` row
  with `status='draft'`, clears auto-save session, returns to
  story-list. Validation does NOT gate save-as-draft.
- **`← Back`** — previous step. Hidden on step 1.
- **`Next →`** — advances on validation pass. On step 5, becomes
  **`Finish`** — fires the atomic commit.

## Save / cancel / draft semantics

| Action                | Auto-save session | `stories` row created   | Where user lands                |
| --------------------- | ----------------- | ----------------------- | ------------------------------- |
| `Next`                | updated           | no                      | next step                       |
| `← Back` / pill click | updated           | no                      | target step                     |
| `Save as draft`       | cleared           | yes (`status='draft'`)  | story-list (draft card visible) |
| `← Cancel`            | preserved         | no                      | story-list                      |
| Window/tab close      | preserved         | no                      | (n/a)                           |
| `Finish`              | cleared           | yes (`status='active'`) | reader-composer with story open |

**Auto-save session** persists only after the first meaningful
state change. Opening the wizard, glancing, and cancelling does
NOT create a session.

**Concurrent-state prompts** (session vs draft mutual exclusion)
live in [story-list.md → Unfinished wizard session](../story-list/story-list.md#unfinished-wizard-session-automatic-safety-net).
Both `+ New story` and click-a-draft trigger the same prompt
shape when a session exists.

## Step 1 — Frame

Step heading: **How is this story told?**

Two segment pickers ([Select primitive](../../patterns/forms.md#select-primitive)
in `segment` render mode), then the story language:

- **Mode** — `Adventure` / `Creative`. Two-line cells: label +
  pithy explanation. A line by the picker says the choice lasts: `You
can change the mode until the story has its first turn.`
  ([Story Settings · mode](../story-settings/story-settings.md#orthogonal-axes)).
  - Adventure: "You play a character. AI runs the world."
  - Creative: "You direct or write. AI continues the story."
- **Narration** — `First` / `Second` / `Third`. Two-line cells.
  - First: `"I drew…"`
  - Second: `"You drew…"`
  - Third: `"Aria drew…"`
- **Language** — the language the model writes the story in, the same
  field as
  [Story Settings · Story language](../story-settings/story-settings.md#story-language),
  its embedder warning included. It sits on the first step because every
  AI-assist after it, the cast and the opening among them, already
  writes in it.

**Cross-field forward-pointer.** When `mode='adventure'` OR
`narration ∈ {first, second}`, an inline informational chip
appears beneath the pickers:

> ⓘ This combination will require a lead character in Cast.

Surfacing the consequence at the choice site lets users
self-correct early. Forward-pointer phrasing avoids alarmism for
what's a normal flow.

**Defaults.** `mode='creative'`, `narration='third'` — the most
permissive combination, no lead required. The language starts from the
app's default
([App Settings · Composer prefs](../app-settings/app-settings.md#composer-prefs)),
English when none is set.

**`← Back` hidden** on step 1.

**No AI-assist** — every field here is one short pick.

**Future growth slot.** Image modes / HTML formatting / other
output-shape decisions land in this step when shipped, without
restructuring the wizard.

## Step 2 — Calendar

Step heading: **When does this story take place?**

The calendar picker primitive is canonical in
[`patterns/calendar-picker.md`](../../patterns/calendar-picker.md).
The wizard hosts it with:

- **Picker dropdown** + **always-visible adjacent summary panel**.
- **No `Manage calendars in Vault →` tail** (mid-wizard nav to
  Vault is out of scope).

```
Calendar system
<copy>
[picker dropdown — Earth (Gregorian) ▾]   [summary panel adjacent]

Story start moment
<copy>
{tier-derived inputs}
```

### `worldTimeOrigin` input — tier-derived

The input form is **derived from the picked calendar's `tiers[]`**.
One control per tier, top-down, in a horizontal row (wraps on
narrow viewports):

- **Tier without `labels`** → numeric input. Validates per the
  tier's `rollover` (range computed cascading from coarser tiers).
  Whole numbers from 0 up: anything typed or pasted that isn't a digit
  is dropped, as in the lore row's priority.
- **Tier with `labels`** → dropdown rendering the labeled values.
  Selection writes the underlying integer value into the tuple.

Examples:

| Calendar               | Inputs (top-down)                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| Earth (Gregorian)      | `Year` numeric · `Month` dropdown · `Day` numeric · `Hour` numeric · `Minute` numeric · `Second` numeric |
| Shire Reckoning        | `Year` numeric · `Month` dropdown · `Day` numeric                                                        |
| Stardate               | `count` numeric                                                                                          |
| Warhammer 40K Imperial | `Millennium` numeric · `Fractional year` numeric                                                         |

Runtime reads `Tier.labels`, `Tier.startValue`, `Tier.rollover`
and renders accordingly. Wizard never hard-codes per-calendar
shapes.

**Defaults.** Initial `calendarSystemId` =
`app_settings.default_calendar_id ?? DEFAULT_CALENDAR_ID` (copy-at-creation
pattern; `null` follows the built-in `'earth-gregorian'` default, with
the same fallback if a pointed custom calendar was deleted). Initial
`worldTimeOrigin` = the picked calendar's mandatory
[`exampleStartValue`](../../../calendar-systems/spec.md#calendar-definition)
`TierTuple`.

### Calendar swap inside wizard

If user changes the calendar pick after editing the origin:

- **Disjoint tier sets** (Earth → Stardate): origin tuple resets
  to new calendar's `exampleStartValue`. Inline notice:
  `Origin reset for the new calendar.`
- **Subset match** (Earth → Shire): preserve overlapping tier
  values, drop tiers not in the new shape. No notice.
- **Superset** (Shire → Earth): preserve overlapping, fill
  missing tiers from new calendar's `exampleStartValue`.

No swap warning modal here (unlike Story Settings) — wizard's
swap is always re-pick during construction; no in-flight story
state to protect.

**Era picker.** When the picked calendar has `eras !== null`, the
wizard surfaces the same inline era selector the canonical
[calendar picker](../../patterns/calendar-picker.md) uses — the
chosen era flips at `at_worldtime = 0` (the story's origin
boundary) per
[`data-model.md → Era flips`](../../../data-model.md#era-flips).
Display reformat follows the swapped calendar's tier shape. No
warning modal for the swap itself (covered above); the era step
is purely additive on calendars that need it.

### Validation gate on `Next`

All required tiers must have valid values per their `rollover`
rules (e.g., day ≤ month-length for Earth Gregorian). Inline
error per-input on blur; `Next →` blocks until clean.

### No AI-assist

Origin is a specific date — AI suggestions would be guessing.

## Step 3 — World

Step heading: **What's the world like?**

Four sections, vertical scroll:

### Genre / Tone — preset + prose hybrid

```
Genre
[label input]                       [📚 Browse presets]  [✨]
[promptBody textarea — multi-paragraph]

Tone
[label input]                       [📚 Browse presets]  [✨]
[promptBody textarea]
```

Three input paths per field, all writing into `{ label, promptBody }`:

1. **Manual** — user types both directly.
2. **Browse presets** (`📚`) — opens the picker (popover on desktop,
   Sheet on phone) with bundled presets. Each row stacks three
   lines: the preset's display name, its one-line tagline, then the
   prompt body on a single clamped line — the whole body is in the
   row and CSS ellipsises everything past one line's width, so only
   its opening words show. Clamping rather than slicing keeps every
   platform previewing the same thing; a hover preview cannot exist
   on touch. The clamped line is `aria-hidden`, because the clip is
   visual and the row is named by its contents. Picking copies the display name into the label
   and the preset's prose into the prompt body; the replace-confirm
   below guards an existing value.
3. **AI-suggest** (`✨`) — see [AI-assist pattern](#ai-assist-pattern).
   Result is **prose** (label preview + body preview together).

**Dismiss-on-dirty.** Closing the AI-assist surface without committing —
Escape, tap-outside, or a swipe-down on the phone Sheet — confirms first
whenever it holds an uncommitted candidate: a generated result the user
has not accepted, or a non-empty suggestion list. Keep editing reopens the
panel with nothing cleared; Discard is the only thing that resets it. A
preview seeded from the field's own committed prose is not a candidate and
closes without asking, and neither is a first generate still in flight.
The explicit Discard and Use-this buttons stay unconfirmed, and so does
Cancel everywhere but the failure card. A failed generate never clears the
list — only a successful one writes it — so cancelling there destroys a
candidate the user already has, and it takes the same confirm as an
implicit dismiss.

**Replace-on-existing.** If the user picks a preset OR accepts an
AI-suggest while `label` or `promptBody` is non-empty, a confirm
modal fires:

```
Replace genre with "Hard sci-fi"?
Your current label and body will be lost.
                           [Cancel]  [Replace]
```

v1 safeguard against accidental loss.

### Setting — freeform

```
Setting                                              [✨]
[setting textarea — multi-paragraph freeform prose]
```

Single textarea, AI-suggest only (no preset). Same prose-result UX.

### Initial lore — list with inline editor

```
─── Initial lore ─────────  [✨ Suggest lore]  [+ Add lore]

┌─ Magic systems ─────────────────────────────────┐  ✕
│ Magic flows from sealed wells across the realm…│
│ category: cosmology · auto                     │
└─────────────────────────────────────────────────┘

┌─ The Old Empire ────────────────────────────────┐  ✕
│ A thousand years ago, the Empire ruled most of…│
└─────────────────────────────────────────────────┘
```

Per-row compact view: title + truncated body + non-default chips.
Click expands to inline editor:

```
Title           [_____________________________]
Body            [textarea, multi-paragraph]
Category        [_____________________________]

▼ More options
  Tags           [chip input]
  Injection mode [auto ▾]
  Priority       [0]
```

Defaults sensible (`auto`, priority `0`, no tags / category).
80%+ skip the disclosure.

`Category` and `Tags` carry example placeholders on the same rule the
cast editors follow ([Editor placeholders](#editor-placeholders));
`Title` and `Body` go bare for the same reason `Name` and
`Description` do.

**Long scroll** — no pagination chrome on the lore list, per the
[lists pattern](../../patterns/lists.md). Virtualization library
is settled (`@tanstack/react-virtual` on web, FlatList on native);
if the lore list is long enough that render cost bites, drop in
the same engine Autocomplete uses.

### Validation gates on `Next`

- `genre.label`, `setting`: encouraged, **not** gated.
- Lore rows present must have `title` + `body` non-empty — a
  non-empty body is the creation/edit-save invariant for any lore
  row. Empty rows surface inline errors.

## Step 4 — Cast

Step heading: **Who's in this story?**

Mixed list of entities (characters / locations / items / factions),
insertion-ordered, kind-iconed per
[`patterns/entity.md`](../../patterns/entity.md). Long scroll.

```
[lead-required notice if applicable]

                          [✨ Suggest cast]   [+ Add ▾]

[entity rows…]
```

### Add affordances

- **`✨ Suggest cast`** — AI-assist → list result (paginated,
  default 5 mixed across kinds). Guidance steers ("more
  characters", "fantasy nobility roles"). Cross-batch references
  (location's `parent_location_name`, character's faction)
  resolve at import time by name.
- **`+ Add ▾`** — dropdown of `Character / Location / Item /
Faction`. Click → blank row appended in expanded edit state.

### Compact row presentation

```
[👤] Aria Stoneheart  ⭐ lead                          ✕
A young blacksmith from a fallen kingdom…

[👤] Old Jorin                                          ✕
The grizzled barkeeper of the Iron Tankard…
                                       [⭐ Set as lead]

[📍] Mornstone Keep                                     ✕
The fortified seat of House Aerwyn…

[👤] Gandalf  STAGED                                    ✕
A wandering wizard, gray of cloak and white of beard…
```

- Kind icon + name + chips (`⭐ lead` / `STAGED` non-default).
- Truncated description.
- `⭐ Set as lead` button on every character row that is
  `active` and isn't already the lead — clicking it reassigns
  the lead, demoting the incumbent.
- `STAGED` chip + muted row content for staged entities.
- `✕` deletes (no confirm — wizard-time, no entries depend yet).

Click row → expand to inline editor.

### Character editor

```
Name        [_________________________________]  [Active ▾]
Description [textarea — user-authoritative who]

Speech      [optional, e.g. "clipped, formal"]
Traits      [chip input — soft cap 8]
Drives      [chip input — soft cap 6]

▼ Visual
  Physique       [_____________________________]
  Face           [_____________________________]
  Hair           [_____________________________]
  Eyes           [_____________________________]
  Attire         [_____________________________]
  Distinguishing [_____________________________]

▼ More options
  Tags          [chip input]
  Faction       [pick from cast ▾]

⭐ Set as lead   (button outside disclosure, character-only,
                 visible on any active character that isn't
                 already the lead — click reassigns)
```

Maps to [`CharacterState`](../../../data-model.md#characterstate-shape).

**Tier rationale:**

- **Always-visible identity** (`Speech` / `Traits` / `Drives`) —
  personality essentials, compact. `Speech` is the user-facing name
  for `CharacterState.voice`: how the character talks, not how they
  sound. The state key keeps its original name, and so does the
  World panel, which labels state fields by their raw key.
  Wizard-authored values seed `CharacterState` at first-write per
  the [authorship contract](../../../data-model.md#authorship-contract);
  classifier extracts incrementally at runtime.
- **`▼ Visual` disclosure** — six sub-fields would dwarf the editor
  expanded. Defaulted closed.
- **`▼ More options`** — tags + faction. Faction picker reads
  currently-authored factions in the wizard's cast list;
  `(no factions yet — add one with + Add)` empty state when none
  exist. `null` = unaffiliated. A faction removed from the cast,
  including one a resumed draft couldn't load, leaves the character
  unaffiliated. While an AI-proposed faction the wizard couldn't
  resolve is still asked for, the picker offers and selects
  `<name> (unresolved)`, even with no faction to pick, as the
  [location picker](#location-editor) offers `Unknown`; any pick,
  `Unaffiliated` included, settles the ask.

**Not in wizard editor** (per the authorship contract,
classifier-managed per-turn): `current_location_id`,
`equipped_items`, `inventory`, `stackables`, `lastSeenAt`. All
dynamic, populated by classifier once narrative starts.

### Location editor

```
Name        [_________________________________]  [Active ▾]
Description [textarea]

▼ More options
  Tags             [chip input]
  Parent location  [pick from cast ▾]
  Condition        [_____________________________]
```

Maps to [`LocationState`](../../../data-model.md#locationstate-shape).
`parent_location_id` enables containment hierarchy at creation;
picker reads currently-authored locations only, leaving out the
location itself and any location whose chain of parents already
leads back to it, so the cast can't loop. Finish still refuses a
loop as a backstop. The picker offers `Top level` and the cast's
places; with no place to offer and the parent not unknown, it shows
its empty-state text instead: `(no locations yet — add one with + Add)`
when the cast holds no other place, and
`(every other location sits inside this one)` when every other place
would close a loop. While the parent is unknown
(an AI-proposed name the wizard couldn't resolve, an imported parent
dropped for a loop, or a parent removed from the cast, including one a
resumed draft couldn't load) it also offers `Unknown`, until a parent
or `Top level` is picked. Finish lands an unknown parent unplaced
([LocationState shape](../../../data-model.md#locationstate-shape)).

### Item editor

```
Name        [_________________________________]  [Active ▾]
Description [textarea]

▼ More options
  Tags         [chip input]
  Condition    [_____________________________]
```

Maps to [`ItemState`](../../../data-model.md#itemstate-shape).
`at_location_id` excluded — per-turn classifier-managed.

### Faction editor

```
Name        [_________________________________]  [Active ▾]
Description [textarea]
Agenda      [chip input — soft cap 4]

▼ More options
  Tags        [chip input]
  Standing    [_____________________________]
```

Maps to [`FactionState`](../../../data-model.md#factionstate-shape).
`agenda` is identity-shaped (always visible); `standing` is
dynamic-state (under More options).

### Editor placeholders

Every state field across the four editors carries an **example**
placeholder in `e.g. "…"` form — `Speech`, `Traits`, `Drives`, each
`Visual` sub-field, `Tags`, `Condition` (worded per kind), `Agenda`,
`Standing`. A placeholder's job here is to show what belongs in a
field the user has never filled before, so it names a plausible value
rather than restating the label; on the chip inputs the two-item
example also demonstrates that a comma commits a chip.

`Name` and `Description` are the exceptions — their labels already
say everything a placeholder could, and `Name` carries the step's
only validation error, which a placeholder would compete with.

### Tags are not prompt-facing

`tags`, on cast rows and lore rows alike, is a user-only search and
filter axis
([Story identity fields](../../../data-model.md#story-identity-fields)).
It reaches no prompt, is absent from the embedded text (entities embed
`name` + `description`, lore embeds `title` + `body`), and the
classifier never reads or writes it. The wizard's template context
projects it out for the same reason the runtime `PROMPT_ENTITY_FIELDS`
does: prompt packs are user-authored, and a field reachable from one
cannot be withdrawn later without breaking it.

Both Tags fields carry that as an inline hint — `Not sent to the AI —
for your own search and filtering.` A field that looks like free-text
steering and silently isn't is otherwise discovered only by not getting
what you expected.

### Status field — `active` / `staged`

Default `active`. User can flip to `staged` for entities-not-yet-introduced
— particularly useful for IP-based stories where the
cast roster is known but only some enter the opening scene.
`retired` not reachable at wizard time.

**Cascading behaviors:**

- **Lead requires `status='active'`.** A staged character can't
  be the protagonist. `⭐ Set as lead` button hidden on
  staged-character rows. Marking the current lead as staged
  auto-unmarks lead with a [toast](../../patterns/toast.md):
  `Lead unset — staged characters can't be lead.`
- **Lead-required gate tightens** — "at least one **active**
  character marked as lead." Staged characters don't satisfy.
- **Opening generation filters to active, kind-aware.** The
  structured-output schema for opening generation is unconstrained
  (a bare string array for `sceneEntities`, a nullable string for
  `currentLocationId`) — the prompt lists only active cast,
  kind-qualified (`sceneEntities` draws character/item ids,
  `currentLocationId` draws location ids), and Finish re-filters the
  model's refs against that same active + kind rule at commit.
  Staged characters can't appear in opening scene metadata.
- **Stage promotion is classifier-per-turn.** When prose introduces
  a staged entity (it appears in `metadata.sceneEntities` of a
  new entry), the classifier promotes status `staged` → `active`
  on the spot. Lore-mgmt at chapter close handles compaction
  (traits / drives consolidation), not lifecycle.

### AI-suggest — structured identity

`✨ Suggest cast` returns structured output per kind:

```ts
{
  entities: Array<
    | {
        kind: 'character'
        name
        description
        status?: 'active' | 'staged'
        speech?
        traits?
        drives?
        faction_name?
        visual?: { physique?; face?; hair?; eyes?; attire?; distinguishing? }
      }
    | {
        kind: 'location'
        name
        description
        status?: 'active' | 'staged'
        parent_location_name?
        condition?
      }
    | { kind: 'item'; name; description; status?: 'active' | 'staged'; condition? }
    | { kind: 'faction'; name; description; status?: 'active' | 'staged'; agenda?; standing? }
  >
}
```

`status` defaults to `'active'` when omitted. Guidance can drive
staged outputs (`"6 characters; 2 introduced later"` → 4 active +
2 staged).

Cross-batch reference resolution: location's
`parent_location_name` and character's `faction_name` resolve at
import time to entity ids — matching case-insensitively by name
against same-kind rows in the imported selection + the existing
cast. Unresolved names (including a suggested parent or faction
left unchecked at import) fall back to `null`; a blank name never
resolves. When an imported row and an existing cast row share a
kind and a name, the imported row wins for references inside that
batch.

A non-blank reference that resolves to nothing is counted and
reported on import via [toast](../../patterns/toast.md)
(`N references couldn't be matched and were left blank.`). Without
it the discard is invisible: the row imports unaffiliated and the
editor's picker reads `No factions yet`, which the user takes to
mean they have none rather than that the AI's answer was dropped.
A reference the model simply omitted is not counted — only one it
supplied and the wizard could not honour. A parent that matched but
would close a loop is left blank too and counted apart
(`N location parents would have made a loop and were left blank.`),
since the name did match. A location parent left blank either way,
unmatched or dropped for a loop, lands unplaced at Finish, not
top-level. A parent the model didn't name at all stays top-level.

The toast is transient, so the **row keeps the ask** and warns
inline in the compact list until the field is decided. The name is
re-checked against the live cast on every render rather than frozen
at import, which separates two states the user acts on differently:
_not in your cast_ (import the named row, or pick another) and _in
your cast, not attached_ (assign it in the editor). Importing the
named row afterwards therefore downgrades the warning with no
re-import. Re-checking applies the same name-and-kind rule as
resolution itself, status included: a staged row is in the cast, the
editor's picker offers it, and Finish commits the pointer, so
reporting it as missing would be false. Whether an active character
belongs to a faction the story has yet to introduce is an authoring
question left to the user. Assigning the field — including back to
`null` — clears the remembered ask, so a decision the user has
already made cannot resurrect the warning. The ask is wizard-draft
state only; Finish projects named columns and never carries it to an
entity.

### Lead-required gating

- **Trigger** (set in step 1): `mode='adventure'` OR
  `narration ∈ {first, second}`.
- **Inline notice** at top of step when triggered AND no active
  character marked lead. Copy varies by reason.
- **`Next →` validation** blocks until satisfied when required.
- **Cascading from back-jump.** If user revisits step 1 and
  changes mode/narration, the new rule re-gates step 4's `Next →`
  and forward-jump eligibility. Pills track position, not
  validity, so the pill itself does not change state.

### Validation gates on `Next` (Cast)

- Each row: `name` non-empty.
- Lead requirement satisfied iff applicable.
- Otherwise no blocks; cast can be empty for creative + third.

## Step 5 — Opening & finish

Step heading: **How does this story begin?**

Two halves on one scrolling step: opening prose authoring, then
identity inputs, then `Finish`.

### Opening surface — three states

#### Empty (initial)

```
Generate with ✨, or start typing below.
[textarea — empty]
```

#### AI-generated preview (after `✨` → guidance → Generate)

```
Suggested opening
[scrollable prose preview]

Scene metadata:
  Cast in scene: Aria Stoneheart
  Location: Mornstone Keep

[Discard] [Refine…] [Regenerate] [Use this]
```

The metadata block surfaces structured-output refs
(`sceneEntities`, `currentLocationId`) emitted by wizard-assist,
resolved to entity names. Read-only **in the preview** — the refs
are generation's proposal until the prose is accepted; they become
editable in the committed state below. Constrained to **active**
wizard-curated cast; prose can mention unbacked or staged names
freely.

#### Committed prose (after `Use this` OR after manual typing)

```
Opening                                            [✨]

[textarea, editable, contains the prose]

Cast in scene   [Aria Stoneheart] [Bran] [Old Jorin]
Location        ( Not set | Mornstone Keep )
```

**Scene tagging is authored, on both paths.** A generated opening
seeds the two controls through structured output; a user-written
one starts empty and can be tagged by hand. Toggle chips carry the
active characters and items — names stay legible at a glance, which
is what the older read-only line was for — and the location is a
single-select whose control shape follows the usual option-count
rule. Both slots degrade to guidance text when the Cast step has no
candidate of that kind.

Candidates are **active** and kind-filtered to match the filter
Finish commits through, so nothing offered here is dropped on the
way to `story_entries.metadata`, and a ref that fails that filter (a
since-staged row, or a character id in the location slot) reads as
unset rather than rendering a name in the wrong slot.

Tagging writes metadata only. It never sets `metadata.model`, which
stays the authorship discriminator per
[`data-model.md → Opening entry`](../../../data-model.md#opening-entry).

User edits prose freely after committing. Editing AI-generated
prose does **not** clear metadata refs — refs stay intact (user
might tweak prose without invalidating cast/location grounding).
For fresh metadata, the user regenerates via `✨` or corrects the
refs in place, which is the remedy that keeps prose edits.

The same rule covers a back-jump to Cast that reassigns the lead
after generation: `sceneEntities` isn't re-derived, so the controls
keep resolving whoever they already reference (the prior lead
included) rather than going blank or auto-clearing. A ref that no
longer resolves is simply not offered, and drops on the next
explicit edit — the user authoring, not an auto-clear.

`✨` stays available in the committed state as the regenerate /
refine entry point, per
[Committed prose as the base](#committed-prose-as-the-base).

### AI-assist for opening — structured output

Wizard-assist emits:

```ts
{
  prose: string,
  sceneEntities: string[],          // subset of active character/item cast entity ids
  currentLocationId: string | null, // one of the active location ids
  worldTime: 0                      // story start; always 0
}
```

Standard `Discard / Refine / Regenerate / Use this` actions.
Failure path: inline error in the overlay. On malformed structured
output, the implementation falls back to treating the prose as
user-written (empty `sceneEntities` / `currentLocationId`); turn-2
classifier picks up scene metadata from there. The data shape
(per [`data-model.md → Opening entry`](../../../data-model.md#opening-entry))
already accommodates both populated and empty metadata without
ceremony.

### Title + description — inlined below opening

```
─── Story name ───                                     [✨]
Title       [_________________________________]
Description [_________________________________]
```

Both have AI-suggest:

- **Title** — chips result. Wizard-assist generates 5–10 candidate
  titles. Click chip to fill. `Regenerate` for fresh batch.
- **Description** — prose result (short). 1–3 sentences synthesizing
  the story's premise: who, where and what's at stake, not narrative
  prose.

Both calls fire from this step, so they see the whole story: the mode
and the lead, the genre and tone by label, the setting, the active
cast by name and description, the lore by title, and the opening. A
genre or tone body is instructions to a model, not a fact about the
story, and the calendar says nothing a title needs. Resolves the
"title generation with no prior data" concern that drove placing
identity at the end.

### Memory cost — Matryoshka effective dim

Conditional disclosure section, collapsed by default. Visible only
when all four hold:

- `app_settings.default_story_settings.embeddingBackend === 'provider'`
  (story will use provider embeddings, not local).
- The default-provider's selected embedding model has
  `capabilities.matryoshkaSupported === true` (via
  `resolveModelCapabilities`; see
  [data-model · App settings storage](../../../data-model.md#app-settings-storage)).
- The model's native dimension (`capabilities.embeddingDim`) has been
  probed.
- `dimLadder(capabilities)` has at least one valid rung strictly
  `< embeddingDim`.

Hidden otherwise — local-mode stories use the bundled small model
where truncation isn't worth the quality tail; non-Matryoshka,
unprobed, or empty-ladder provider models don't expose the lever.

Disclosure header (collapsed by default):

```
▸ Memory cost (advanced) — using model native dim
```

Expanded body:

```
Memory cost
<copy: Provider model supports Matryoshka representation. Smaller dim
       uses less storage; slight quality cost. Locked at story creation.>

Effective dim
○ 512 dim           📦 ~5 MB / 30 ch
○ 1024 dim          📦 ~10 MB / 30 ch    ← suggested for mobile
○ 2048 dim          📦 ~20 MB / 30 ch
● 3072 dim (native) 📦 ~30 MB / 30 ch    ← suggested for desktop
○ Custom…

[footer]: Storage estimate assumes a 30-chapter story at 24k tokens per
         chapter; scales linearly with story length.
```

**Pre-selection hierarchy.** At wizard load (while the user has not
touched the picker in this session):

1. If `app_settings.default_story_settings.effectiveDim` is set and
   valid (`1 ≤ d < nativeDim`), pre-select that app default.
2. Otherwise fall back to the platform-aware suggestion:
   - Mobile → smallest ladder rung `≥ 512` (else `Math.max(...ladder)`).
   - Desktop → model native dim (`null`, no truncation suggested).

Aventuras is local; a story stays on the device where it was
created. The suggestion reflects that reality. The platform-suggested
row carries a `← suggested` annotation; the user can override either
way.

**Declared / user-asserted ladder.** The radios listed mirror
`dimLadder(capabilities)` — sorted, deduplicated positive integers
from `capabilities.matryoshkaDims` filtered strictly `< nativeDim`
(so `<nativeDim> dim (native)` is never duplicated by a ladder row).
There is **no hardcoded `[512, 1024, 2048]` fallback**: users assert
the model's supported rungs explicitly in App Settings → Providers
([`app-settings.md → Models — split by capability`](../app-settings/app-settings.md#models--split-by-capability)).

**Custom dim.** The `Custom…` option opens a number input
constrained strictly to `1 ≤ N < native_dim` (entering `≥ native_dim`
rejects with inline copy pointing to `Native` for `native_dim`
itself). Footer caveat: "Custom dims not on the model's supported
ladder may exhibit quality cliffs."

**Cost preview math — storage only.** Storage is the only cost
axis the preview claims. Math is precise: `dim × 4 bytes` per row
× projected row count for a 30-chapter story, derived from
[scale assumptions](../../../memory/retrieval.md#scale-assumptions).

Retrieval latency is **deliberately not shown.** Per-query KNN
scales linearly in dim (per
[Performance — PoC findings](../../../memory/retrieval.md#performance-characteristics--poc-findings)),
so a smaller dim is mathematically faster, but the absolute ms vary
with the user's device and we have PoC data for one device only.
At realistic story scales the latency difference between dims is
sub-second across all reasonable choices — storage is the
load-bearing axis for the user's decision.

**Lock semantics.** The chosen dim writes to
`stories.settings.effectiveDim` at Finish (clamped via
`clampEffectiveDim` to `null` whenever `!disclosureVisible`,
`nativeDim == null`, or `effectiveDim ≥ nativeDim`), locked
thereafter along with `embedding_model_id`. The section shows what
Finish will store: a pick at or above the native dimension of a
default model that changed under it reads `Native`, and only a
`Custom…` draft the user types can block Finish. See
[`retrieval.md → Matryoshka effective dim`](../../../memory/retrieval.md#matryoshka-effective-dim).

### Validation gate on `Finish`

- Opening prose non-empty.
- `title` non-empty.
- Lead-character constraint satisfied (re-checked from step 4).
- `description` optional (library card has muted "(no description
  yet)" fallback).
- If the Memory-cost section is shown and the user picked
  `Custom…`, the custom-dim input must be a positive integer strictly
  `< model native dim`. Empty / out-of-range blocks Finish with an
  inline error on that input.

### What `Finish` does — atomic commit

One SQLite transaction, all or none:

1. Insert `stories` row with `status='active'`, `definition` JSON,
   `settings` JSON copied from
   `app_settings.default_story_settings` with Step 1's language as its
   `storyLanguage`, identity columns.
2. Insert initial `branches` row, and, when the picked calendar has
   eras, its `branch_era_flips` row for the chosen era at
   `at_worldtime = 0` ([Calendar swap inside wizard](#calendar-swap-inside-wizard)).
3. Insert wizard-authored `entities` rows (initial cast). Per-row:
   `kind`, `name`, `description`, `status`, `state` JSON, `is_lead`
   (1 on the lead's row only), and embed
   the `name + description` composite into `entities_vec` **in the
   same transaction**. This is a deliberate exception to the
   [sync-before-read default](../../../memory/retrieval.md#compute-lifecycle):
   creation has no later retrieval to defer the embed to, and a story
   whose cast isn't embedded can't retrieve at all, so the embed is
   part of the atomic commit — committed rows are never
   `embedding_stale`, and an embed failure rolls the whole
   transaction back (see
   [Embedder-unavailable on Finish](#embedder-unavailable-on-finish)).
4. Insert wizard-authored `lore` rows (initial world); each embeds
   `title + body` into `lore_vec` in the same transaction, same path
   as entities.
5. Insert `story_entries[1]` with `kind='opening'`, prose,
   metadata. `metadata.model = <wizard-assist profile model>` if
   AI-generated; else `null`. `metadata.leadId` names the lead's cast
   row when there is one
   ([`data-model.md → The lead`](../../../data-model.md#the-lead)).
   Story entries themselves aren't
   embedded; the opening is exempt from the classifier pass per
   [`architecture.md → Agent orchestration`](../../../architecture.md#agent-orchestration)
   ("Classifier does NOT run on the opening entry").
6. **No deltas written.** Wizard creation is delta-log-exempt — the
   wizard outputs are the story's initial state, not a mutation of
   existing state.
7. Clear the auto-saved session.
8. Route to reader-composer with the story open.

If any step fails, transaction rolls back; user remains on step 5
with an inline error. The most likely failure mode is the embed
step (steps 3-4) when the embedder isn't available; that gets its
own surfacing below.

### Embedder-unavailable on Finish

When the user's selected embedder isn't ready at commit time
(local model not yet initialized, provider mode network down), the
embed steps fail and the whole transaction rolls back. Surfaces as an
inline error at step 5:

```
┌─────────────────────────────────────────────────────────┐
│ ⚠ Couldn't initialize the embedder                       │
│   Provider request timed out after 3 retries.            │
│                                                           │
│   [ Retry ] [ Open Memory settings ] [ Cancel ]          │
└─────────────────────────────────────────────────────────┘
```

Action choices:

- **Retry** — re-attempts the atomic commit.
- **Open Memory settings** — navigates to
  [App Settings · Memory](../app-settings/app-settings.md#memory),
  landing on its default-embedder card.
  Wizard state stays auto-saved (per
  [Save / cancel / draft semantics](#save--cancel--draft-semantics));
  user returns to step 5 unchanged after fixing the embedder.
- **Cancel** — abandons the wizard entirely. Drafts cleared. Same
  shape as the existing Cancel affordance.

An embedder removed since the wizard opened isn't this card: Finish
re-checks the embedder gate at commit time and opens the "Set up an
embedder to create stories" dialog instead
([Embedder gate dialogs](#embedder-gate-dialogs)). A provider-backed story's creation batch also
refuses a provider deleted after that re-check passed: it rolls back
whole, leaving the draft and its session intact, and Finish opens the
same dialog with the provider-not-configured body. The next Finish
reads the app's embedder default again.

If the embedder failure is recoverable (network blip, mid-init),
the user just retries. If it's structural (embedder broken on this
device, no provider configured for embedding), the Settings route
is the resolution path. The wizard does not silently downgrade to
a non-embedding mode — story creation requires retrieval to be
configured, consistent with the
[Onboarding · Skip-from-Step-4 hard gate](../onboarding/onboarding.md#step-4--pick-an-embedder).

### Embedder gate dialogs

The wizard checks the embedder gate when it opens and again at
Finish's commit (`components/wizard/finish.ts`); a refusal opens a
modal AlertDialog over the wizard shell. Every way out of one (Back,
Escape, a system back) leaves the wizard rather than returning to its
steps: story creation is hard-gated until an embedder is usable.

- **Set up an embedder to create stories.** The gate refused, at the
  wizard's open or at Finish. The body names the reason, one line
  each: no default model (on a provider default, no model name
  entered); the default model not downloaded; its install missing
  files, or damaged (remove it in Embedding models and install
  again); a model this build can't run; and a provider that isn't
  configured, can't embed, or has no endpoint URL. The footer is
  `← Back` and one CTA routed by the reason, as the story list's
  banner routes ([banners.md → Variants](../../patterns/banners.md#variants)):
  `Open Embedding models` for a model not installed or missing files,
  `Open Providers` for a provider with no endpoint, and
  `Open Memory settings` otherwise.
- **Couldn't check your embedder.** Entry only: reading the installed
  models failed when the wizard opened, so the gate couldn't answer.
  The body carries the read's error, and the footer is `← Back` and
  `Try again`, which runs the check again; a settings route wouldn't
  fix a failed read.

## AI-assist pattern

The unifying primitive across every wizard AI call site. Backed
by the [`wizard-assist` agent](../../../data-model.md#app-settings-storage).

### Trigger

Inline `✨` icon-button at the field's label/control area. Always
visible; opt-in. Coexists with manual entry.

### Surface

**Modal** on desktop and tablet, **Sheet (bottom, medium ~50–60 %)**
on phone. The flow is multi-step (guidance → loading → preview →
refine) and ends in a commit-or-discard decision, which is the
Modal branch of
[layout.md → Decision tree](../../foundations/mobile/layout.md#decision-tree)
rather than its menu / picker Popover branch. Guidance input,
result preview, and action row all render inside the one surface;
refine replaces the body in place rather than stacking a second
surface.

### Guidance

```
✨ Suggest setting

Optional guidance
[_______________________]
e.g. "Norse-flavored, post-apocalypse"

   [Cancel]  [Generate]
```

Empty guidance allowed. Soft cap ~200 chars on the input.

### Loading

The guidance form stays in place and a spinner joins it, showing
the wizard-assist profile's active model name. Cancellable.

### Result presentation — three shapes

| Shape     | Where                                                | Preview UI                                                                                                                                | Actions                                                  |
| --------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **Prose** | genre body, tone body, setting, description, opening | Read-only preview pane                                                                                                                    | `Discard / Refine… / Regenerate / Use this`              |
| **List**  | cast suggestions, lore suggestions                   | Per-row checkboxes on condensed cards — the whole card toggles; `Select all` / `Clear all` above the list; pagination via `Generate more` | `Discard / Regenerate / Generate more / Import selected` |
| **Chips** | title suggestions                                    | 5–10 clickable label chips                                                                                                                | Click to pick; `Regenerate`; `Discard`                   |

### Refine — prose-result only

Fourth action button on prose preview opens an iteration form:

```
✨ Refine setting

How should this change?
[_______________________]
e.g. "make it darker"

   [Cancel]  [Refine]
```

Cumulative — user can refine multiple times. Each refine is its
own wizard-assist call with current preview + refinement
instructions. Refine doesn't apply to list or chips
(`Regenerate` suffices).

### Committed prose as the base

Every prose field keeps its `✨` live after the field has content,
and pressing it opens on that content as a **seeded preview**
rather than on the guidance form. A seeded preview's action row is
`Cancel / Refine… / Regenerate` — the prose on screen is already
the field's value, so there is nothing to discard and nothing to
accept yet.

- `Refine…` iterates on the committed prose, exactly as it does on
  a generated preview.
- `Regenerate` collects fresh guidance first: a seeded preview
  never gathered any, so re-rolling silently would run on guidance
  the user cannot see.

Either action produces a candidate, which restores the full
`Discard / Refine… / Regenerate / Use this` row. Accepting a
candidate over a non-empty field confirms-on-replace, consistent
with the genre / tone replace pattern. An empty field (whitespace
included) has nothing to refine and opens the guidance form as
usual.

### Failure

Inline error in the overlay: `Couldn't generate. <reason>.
[Try again] [Cancel]`. No silent failure. The reason is a plain
sentence for the kind of failure: a timeout, a refused key, an
unreachable or busy provider, a rejected request, an unusable reply,
or a failure before the request went out. The provider's own line
isn't the reason, but stays under a collapsed `Details` with a copy
button, the same disclosure a reader system entry has
([`entry-card.md → System entry`](../../patterns/entry-card.md#system-entry)):
Diagnostics may not hold it for the user, and on a wrong model id it's
the line that explains the failure. A failure with a blank line, from a
transport that rejected with no message, shows no `Details`. A reply cut off at its limit
gives the limit as the reason, as the reader's cut-off copy does: the
wizard-assist profile's max output ("…cut off at the wizard-assist
profile's 1,024-token max output. Raise it, then try again."), the
model's window, or the server's own limit, with the max output it
stopped short of when the call sent one
([`generation-pipeline.md → Cut-off replies`](../../../generation-pipeline.md#cut-off-replies)).

A prompt over the model's window names the remedy, to shorten what's
entered or the guidance or to use a model with a larger window, and
offers only `[Cancel]`: `Try again` repeats the same request, and
nothing in the overlay can change it.

### No provider configured

Click-time check; the overlay shows `AI is not configured.
[Set up in Settings] [Cancel]`. Doesn't block manual wizard
completion.

`Set up in Settings` opens App Settings · Profiles at the
`wizard-assist` agent
([`app-settings.md → Assignments`](../app-settings/app-settings.md#assignments))
when a provider is stored, and Providers with its add step open
([`app-settings.md → Provider list`](../app-settings/app-settings.md#provider-list))
when none is, since Assignments has nothing to offer without one. The
choice is made at the press, so a provider added since the overlay
opened counts.

### Cost

Each generation, regenerate, and refine call costs tokens.
**No metering, no caps** — cost is on the user. UI doesn't
surface per-call cost.

### Pagination on list results

`Generate more` after import preserves already-imported rows;
case-insensitive dedupe applies, scoped by kind — a name collision
across different kinds is not a match (collisions show
`(already exists)` muted; checkbox auto-disabled).

### Context-shaping

Each call's prompt context is built from **current wizard state at
call time**, and each reads the part of it that bears on its field.
Quality compounds as the wizard progresses. Every call also carries the
[language rule](../../../architecture.md#the-language-rule):

| Call               | Reads                                                                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Genre              | setting, tone                                                                                                                                                                                                                   |
| Tone               | setting, genre                                                                                                                                                                                                                  |
| Setting            | genre, tone                                                                                                                                                                                                                     |
| Lore               | setting, genre, the lore already written                                                                                                                                                                                        |
| Cast               | setting, genre, tone, lore, the cast already there                                                                                                                                                                              |
| Opening            | the narrator's standing instructions for the mode, the narration and the lead ([`architecture.md → System and user halves`](../../../architecture.md#system-and-user-halves)), the start time, setting, genre, tone, lore, cast |
| Title, description | the whole story, as [Title + description](#title--description--inlined-below-opening) lists                                                                                                                                     |

## Trigger inventory

| Step     | Field                         | Trigger | Result shape               |
| -------- | ----------------------------- | ------- | -------------------------- |
| Frame    | `mode`, `narration`, language | —       | —                          |
| Calendar | picker, origin                | —       | —                          |
| World    | `genre` (label + body)        | yes     | prose                      |
| World    | `tone` (label + body)         | yes     | prose                      |
| World    | `setting`                     | yes     | prose                      |
| World    | lore rows                     | yes     | list                       |
| Cast     | entity rows                   | yes     | list                       |
| Cast     | `leadEntityId`                | —       | —                          |
| Opening  | opening prose                 | yes     | prose (with metadata refs) |
| Opening  | `title`                       | yes     | chips                      |
| Opening  | `description`                 | yes     | prose (short)              |

## Edge cases

- **Empty session.** Wizard opens, user touches nothing,
  cancels — no session persists, no resume prompt fires next time.
- **Concurrent draft + session.** Mutually exclusive; user
  resolves via the [concurrent-state prompts](../story-list/story-list.md#unfinished-wizard-session-automatic-safety-net).
- **Mode/narration change via back-jump that adds the lead
  requirement.** Forward-jump past step 4 goes inert; user walks
  forward to satisfy.
- **AI-assist call mid-flight on Cancel.** Call cancels; session
  preserves at last committed state.
- **Save-as-draft with no title.** Draft card renders
  `Untitled story` placeholder; rename when resumed.
- **Replace-on-existing on genre/tone.** Confirm modal fires when
  preset OR AI-suggest accept would overwrite non-empty content.
- **Lead unset cascade.** Two paths unmark the lead, each with its
  own [toast](../../patterns/toast.md): status flip to staged →
  `Lead unset — staged characters can't be lead.`; row deletion →
  `Lead unset — the lead was removed from the cast.`

## Mobile expression

Renders per the
[mobile foundations contracts](../../foundations/mobile/README.md).
Full-screen route on every tier per
[layout.md → Surface bindings](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces);
wizard chrome IS the action vocabulary, so the universal top-bar
(`Actions`, Settings gear, story breadcrumb) doesn't apply at any
tier. Tablet inherits desktop verbatim per
[navigation.md → Tablet](../../foundations/mobile/navigation.md#tablet-6401023-px);
phone-tier specifics below.

- **Top-bar grid.** `[← Cancel]` left, `New story · step N of 5`
  centered, empty right slot. Three-column grid stays at every
  width; padding and font compress on phone. The button text
  "← Cancel" stays explicit (vs icon-only `[←]`) so the user
  distinguishes "cancel wizard" from "go back one step."
- **Step indicator pills.** Five named pills (~510 px total)
  overflow at 390 px width. On phone the labels hide and the row
  **collapses to dots-only**, ~160 px total. The top-bar already
  carries textual step context (`step N of 5`), so the named
  labels are redundant on narrow viewports — the active dot among
  five gives "where am I" sense without taking horizontal space.
  Backward-jump still works via tap on a `done` dot.
- **Step body padding.** `32px 48px` desktop → `16px 16px` phone.
- **Calendar pickrow** (the `1fr 1fr` picker alongside always-visible
  summary panel) **stacks vertically** on phone — picker
  on top, summary panel below, both full-width.
- **Calendar origin-row** already `flex-wrap`; tier-derived inputs
  wrap to multiple rows on phone naturally.
- **Cast / lore inline editor.** `100px 1fr auto` grid keeps three
  columns — labels are short and the input column flexes. Disclosure
  (`▼ Visual`, `▼ More options`) keeps content compact by default.
- **Footer.** `[Save as draft] [← Back] [Next →]` stays horizontal
  on phone with reduced padding.
- **Footer hides while keyboard is open.** Unlike the save bar, which
  stays above the keyboard
  ([touch.md → Save bar on phone](../../foundations/mobile/touch.md#save-bar-on-phone)),
  the wizard's bottom-edge button row competes with the step's fields
  for room, so on phone it hides while the soft keyboard is up and
  comes back when it goes down. The auto-save session (per
  [Save / cancel / draft semantics](#save--cancel--draft-semantics))
  preserves state independently; navigate-away protection survives
  the hidden footer.
- **Keyboard avoidance.** The step body and the footer stand in
  `KeyboardInsetColumn`, which ends them above the keyboard: a focused
  field scrolls into view and the whole step stays within reach
  ([platform.md → Keyboard avoidance](../../foundations/mobile/platform.md#keyboard-avoidance)).
- **AI-assist surface** (the `✨` guidance and result surfaces per
  [AI-assist pattern](#ai-assist-pattern)) is a desktop / tablet
  Modal that becomes **Sheet (bottom, medium ~50–60 %)** on phone per
  [layout.md → Mapping](../../foundations/mobile/layout.md#mapping--desktop-to-mobile).
  Guidance input, prose / list / chips result, action row all
  inside the sheet. Refine replaces the sheet's body in place —
  never a second sheet, per
  [layout.md → Stacking](../../foundations/mobile/layout.md#stacking).
- **Replace-confirm modal** stays Modal all tiers per the layout
  binding table.
- **Calendar swap warnings** stay Modal all tiers per
  [`patterns/calendar-picker.md`](../../patterns/calendar-picker.md)
  and the layout binding table.
- **Safe areas.** Top-bar honors `insets.top`; footer honors
  `insets.bottom` per
  [platform.md → Safe areas](../../foundations/mobile/platform.md#safe-areas).
- **OS back as Cancel.** Android `BackHandler` and iOS swipe-back
  both fire the wizard's `← Cancel` semantics (preserve session,
  return to story-list) per
  [platform.md → OS back integration](../../foundations/mobile/platform.md#os-back-integration).

## Data-model touchpoints

- Wizard's atomic transaction populates `stories`, `branches`,
  `entities`, `lore`, `story_entries[1]` per
  [data-model.md → World-state storage](../../../data-model.md#world-state-storage)
  - [Story settings shape](../../../data-model.md#story-settings-shape).
- `wizard-assist` agent in the
  [agent registry](../../../data-model.md#app-settings-storage),
  seeded by [onboarding](../onboarding/onboarding.md#what-gets-seeded-silently).
- `CalendarSystem.exampleStartValue` (mandatory; per
  [calendar-systems/spec.md](../../../calendar-systems/spec.md#calendar-definition))
  seeds the step-2 origin tuple.

## Screen-specific open questions

Tracked centrally:

- **Wizard-assist agent profile splitting** — see
  [parked.md](../../../parked.md#wizard-assist-agent-profile-splitting).
- **Concurrent-state prompt third button** — see
  [parked.md](../../../parked.md#wizard-concurrent-state-prompt-third-button).
- **Step 3-4 long-list ergonomics** (reorder / section-collapse /
  per-kind grouping) — see
  [parked.md](../../../parked.md#wizard-step-3-4-long-list-ergonomics).
- **Wizard session storage cleanup** — see
  [parked.md](../../../parked.md#wizard-session-storage-cleanup).
- **Wizard-time pack selection** — see
  [parked.md](../../../parked.md#wizard-time-pack-selection).
- **Chip input vs comma-separated string** — see
  [parked.md](../../../parked.md#chip-input-vs-comma-separated-string).
- **Regenerate-opening from reader chrome** (post-commit) — see
  [parked.md](../../../parked.md#regenerate-opening-affordance--post-commit-from-reader-chrome).
- **Classifier-on-opening retrofit** — see
  [parked.md](../../../parked.md#classifier-on-opening-retrofit).
