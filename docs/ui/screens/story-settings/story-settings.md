# Story Settings

**Wireframe:** [`story-settings.html`](./story-settings.html) — interactive

Per-story configuration surface. Reached from the ⚙ icon in the
reader's top bar. Two domains under one roof: **Story** (what the
story is — wizard-editable definitional fields) and **Settings** (how
it generates — post-creation tuning knobs).

App Settings reuses the same layout pattern with different
sections/tabs.

Cross-cutting principles that govern this screen are in
[principles.md](../../principles.md). Relevant sections:

- [Settings architecture — split by location](../../principles.md#settings-architecture--split-by-location)
- [Edit restrictions during in-flight generation](../../principles.md#edit-restrictions-during-in-flight-generation)
  (every editable field on this surface disables when a generation
  pipeline is in flight; save buttons too)
- [Mode, lead, and narration](../../principles.md#mode-lead-and-narration--three-orthogonal-concepts)
- [Composer mode — send-time transform](../../principles.md#composer-mode--send-time-transform-narration-aware)
- [Models are override-only (per-story)](../../principles.md#models-are-override-only-per-story)
- [Form controls — Select primitive](../../patterns/forms.md#select-primitive)
  (segment / dropdown / radio render-mode rule applies to every
  picker on this surface)
- [Save-session pattern](../../patterns/save-sessions.md)
  (the same pattern applies here)
- [Model settings form](../../patterns/model-settings.md)
  (each model override row on the Models tab)
- [Naming convention — World / Plot](../../principles.md#naming-convention--world--plot-and-their-panel-descriptor)
- [Actions menu (contextual zone)](../../patterns/actions-menu.md#contextual-zone)
  (Story Settings contributes nothing there: its actions are per-tab
  edits or per-row)

## Layout

```
┌────────────────────────────────────────────────────────────┐
│ [logo] Aria's Descent / Story Settings  [status]   [⚲] [←] │ ← top bar
│ ▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │ ← chapter token-progress strip
├───────────────┬────────────────────────────────────────────┤
│ STORY         │ About                                       │ ← pane header
│ • About       │ What the story is — identity and metadata.  │
│ · Generation  │ ─────                                       │
│               │ title: Aria's Descent                       │
│ SETTINGS      │ description: [textarea]                     │
│ · Models      │ tags: [chips] +                             │
│ · Memory      │ ─ Appearance                                │
│ · Calendar    │ cover, accent color                         │
│ · Advanced    │ ─ Library                                   │
│               │ status: [Active|Archived]                   │
│               │ ★ favorite                                  │
│               │                                             │
│               ├────────────────────────────────────────────┤
│               │ save bar (when dirty)                       │
└───────────────┴────────────────────────────────────────────┘
```

Left rail is the canonical **settings pattern**: sections (uppercase
labels) containing tabs (left-rail items). Active tab highlighted
with a left-edge accent. Reused by App Settings in a later wireframe.

## Two sections under one roof — wizard-editable vs post-creation tuning

The left rail splits into two sections reflecting two conceptually
distinct domains:

- **Story** section — wizard-editable fields. What the story IS.
  Tabs: About (library/identity), Generation (mode / lead / narration,
  story language, story-shaping content and authoring aids).
- **Settings** section — post-creation tuning knobs. How it
  generates. Tabs: Models, Memory, Calendar, Advanced. Calendar
  arrives with eras (M8.3), as on
  [App Settings](../app-settings/app-settings.md#layout); the Pack tab
  is [parked](../../../parked.md#story-settings-pack-tab).

Rationale for the seam: "wizard-editable" is a cleaner line than
"identity vs settings" because mode/lead/narration land
unambiguously on the wizard side — they're definitional, not tuning.
Collapsing both domains into one screen with a visual sectional
split avoids inflating the top-bar with a second entry point while
keeping the cognitive separation clear.

**Storage shape mirrors the section split.** The Story section maps
to `stories.definition` JSON, except two parts of the Generation tab:
the lead, which is the current branch's
([`data-model.md → The lead`](../../../data-model.md#the-lead)), and the
story language and authoring aids, which are in `stories.settings`. The
Settings section maps to `stories.settings` JSON. See
[`data-model.md → Story settings shape`](../../../data-model.md#story-settings-shape)
for the authoritative schemas.

**No standalone "Edit Story" surface.** Editing story identity
happens on the `About` tab. Title is additionally click-to-edit
inline in the reader top bar for the fast case. The story list's
card `⋯ → Edit info` routes to `About` directly.

**Section split — what's in each tab:**

**Story section** (definitional — set during wizard, editable after,
but for the [mode](#orthogonal-axes), which the first turn sets):

- **About** — title, description (freeform user-text — blurb /
  notes / log line, shown on library cards; not injected into any
  LLM prompt),
  [tags](../../patterns/chips.md#tag--pill-labeled-content), cover,
  [accent color](../../patterns/color-picker.md) (fallback: the
  story's mode-derived strip color), library status
  (`active` / `archived` — segment per
  [Select primitive rule](../../patterns/forms.md#select-primitive)),
  favorite (orthogonal SwitchRow with a leading star icon — own row,
  not nested in the status row; matches the inline-favorite pattern on
  story-list cards). Library-shaped metadata only — story-shaping
  content (genre / tone / setting) lives on the Generation tab.
- **Generation** — mode (adventure/creative), lead character,
  narration (first/second/third-person), the
  [story language](#story-language), and the **Story content**
  sub-section (genre / tone / setting — substantial preset+prose
  fields per the
  [Story-shaping content principle](../../principles.md#story-shaping-content--genre-tone-setting)),
  plus **Authoring aids** sub-section: composer modes toggle + wrap
  POV (first/third) + suggestions toggle. Behavior that shapes what
  the AI writes and how the user composes.

**Settings section** (operational — post-creation knobs):

- **Models** — per-feature override picks (see below)
- **Memory** — chapter threshold (with presets), full-chapter
  toggle + partial chapter buffer, protected buffer
- **Calendar** — active calendar system + read-only summary; full
  spec in
  [`patterns/calendar-picker.md`](../../patterns/calendar-picker.md)
- **Advanced** — story ID, when the story was created, when its
  settings last changed, the current branch's name with its entry and
  chapter counts (entries: all but system notices, the opening included;
  chapters: the closed ones), the branch count, and
  `View raw settings JSON`, which shows the story's settings and
  definition with Copy; a hint by the button says to check custom JSON
  and model names before sharing a copy. `Settings changed` is the
  story's `updated_at`: a save on this screen moves it, About included,
  and so do a settings reset from the library and an embedding-model
  change or re-index, a cancelled or declined one too. Playing the story
  doesn't. Per-story export is the story list card's
  [`⋯ → Export`](../story-list/story-list.md#story-card--text-first),
  not this tab's.

## Models tab — overrides only

Story-level overrides pin a provider-qualified model with its own call
settings: a model tuned for this story, not a profile. App-level
profile architecture (App Settings · Profiles) provides the resolution
chain; this tab lets the story bypass the chain for specific features.

### Narrative (always visible)

Top of the tab — narrative is the storyteller, central enough that
its slot is always rendered:

- **App default sentinel** resolves the chain and shows what's
  currently in effect:
  `App default: claude-sonnet-4-7 (Narrative profile)`.
- Picking a model creates the [override](#an-override-row), pinning
  that model and a copy of the narrative profile's settings for this
  story regardless of later changes to App Settings · Profiles ·
  Narrative.
- `×` on the row removes the override; reverts to the App default
  sentinel.

### Agent overrides (empty by default)

`+ Add override` button. Click opens a picker showing all agents with
their currently-resolved chain:

- `classifier` — Fast tasks → gpt-4o-mini
- `suggestion` — Fast tasks → gpt-4o-mini
- `lore-mgmt` — Heavy reasoning → claude-opus-4-7
- `retrieval` — Fast tasks → gpt-4o-mini (when designed)

The picker leaves out `retrieval` until a pipeline reads it
([`app-settings.md → Layout`](../app-settings/app-settings.md#layout)).
A story that already stores an override for it keeps showing the row,
so it can be cleared.

`wizard-assist` is a global agent with no story slot — it powers the
[story-creation wizard](../wizard/wizard.md) outside any story, so it
resolves through App Settings only.

(Image generation is deferred — see
[`parked.md → Image generation`](../../../parked.md#image-generation).)

User picks an agent; the override row materializes with a model
picker, and picking a model creates the
[override](#an-override-row). `×` on the row removes the override;
agent reverts to App default.

Most stories override 0-1 agents — empty default keeps noise
proportional to actual overrides.

Favoriting a model, adding a custom model id or refreshing a
provider's list in the picker writes that provider's list in App
Settings at once: it is app-level data, outside this screen's save
session. Discard rolls back the override being picked, but neither the
favorite, the added model id nor the refreshed list goes with it.

### An override row

An override holds a model and the
[model settings form](../../patterns/model-settings.md)'s fields for
its slot: the narrative profile's on the narrative row, structured
output added on an agent's, the Chapter close switches on `lore-mgmt`'s
alone
([which fields an owner shows](../../patterns/model-settings.md#which-fields-an-owner-shows)).

- **Created as a copy.** Picking a model where the slot has no override
  copies the settings the slot resolves to at that moment, the assigned
  profile's or Narrative's, limited to the slot's fields. A broken
  chain (no profile assigned, the profile gone) copies nothing, so the
  settings start unset. Picking the model the chain already uses is
  allowed: the same model with different settings for this story.
- **The row** shows the slot's label, `×`, and the form: the model
  picker first, always visible, then the settings in a collapsible
  block. Collapsed, a one-line summary names temperature, max output
  and timeout, an unset one as `default`
  (`temp 0.8 · max 4,096 · timeout default`). The block is open when
  the override was created in this session, so the copied values are
  seen before Save, and collapsed otherwise. Custom JSON sits under a
  collapsed Advanced, as on a profile card.
- **Re-picking the model** keeps the settings; the reasoning control's
  visibility follows the new model's capability.
- **The save session** keeps one dirty label per slot: a changed
  setting marks it as a new model does. Discard rolls the row back
  whole.
- **`Fix story override`** from the reader
  ([`generation-pipeline.md → Cut-off replies`](../../../generation-pipeline.md#cut-off-replies))
  opens this tab at the slot's row with its settings open, scrolled
  into view. Its link carries the slot:
  `/story-settings/<storyId>?tab=models&slot=<agent>`. The tab reads
  the slot once, while Models shows, then drops it from the link, so a
  re-render, a return to the tab or Back doesn't open the row again. A
  slot that isn't a story override target, or one with no row, opens
  the tab alone.

### Insulation from profile changes

Story-level overrides own their settings and name no profile —
they bypass the profile chain entirely:

- Profile renamed / model changed / any setting changed → stories
  with override unaffected; the copy made at creation stays.
- Profile deleted → per the
  [deletion-semantics design](../../../data-model.md#app-settings-storage),
  the delete is permitted (not blocked) and assignments using that
  profile are unset; the affected agents surface broken-reference
  errors at next pipeline use. Story-level overrides survive
  unchanged — they don't reference the profile id.
- Provider deleted → App Settings' confirm-with-impact dialog counts
  and names affected stories before removal
  ([`app-settings.md → Provider menu`](../app-settings/app-settings.md#provider-menu-));
  after confirm, overrides naming it stay in place and fail
  `override-provider-missing` at the next pipeline use. The Models tab
  renders the row broken with `×` to clear it, and re-picking a model
  on a live provider repairs it with its settings kept. Its own kind, not the
  chain's `provider-missing`: the App Settings chain is healthy here, so
  the reader's fix action has to point at this tab instead.
- Model removed from provider catalog → the override's picker marks
  the model as no longer in the catalog, once the provider has a
  fetched list to check against
  ([`provider-model-picker.md → Trigger`](../../patterns/provider-model-picker.md#trigger)).
  A profile on that model shows the same error on its App Settings
  card and counts toward the story list's profile-errors banner
  ([`banners.md`](../../patterns/banners.md#variants)). Story override
  stays valid only as long as the model id resolves.

### Data model

```ts
// ModelOverride = { providerId, modelId } & ModelSettings
// (data-model.md → App settings storage)
stories.settings.models: {
  narrative?: ModelOverride;
  classifier?: ModelOverride;
  suggestion?: ModelOverride;
  'lore-mgmt'?: ModelOverride;
  retrieval?: ModelOverride;
}
```

(Image generation deferred — `imageGen` field added when the
feature lands.)

All fields optional; absent = resolve through the App Settings
profile chain at render time. A present override runs on its own
`providerId` with its own settings; an unset setting takes the call's
own fallback, as on a profile
([`data-model.md → App settings storage`](../../../data-model.md#app-settings-storage)). See
[principles.md → Models are override-only](../../principles.md#models-are-override-only-per-story)
for the cross-cutting pattern.

## Generation tab — definitional fields + authoring aids

Houses four groupings, each with its own sub-section:

1. **Orthogonal axes** — mode / lead / narration (per
   [principles → Mode, lead, narration](../../principles.md#mode-lead-and-narration--three-orthogonal-concepts)).
2. **Story language** — the language the model writes the story in.
3. **Story content** — genre, tone, setting (per
   [principles → Story-shaping content](../../principles.md#story-shaping-content--genre-tone-setting)) —
   the substantial preset+prose fields the AI consumes during
   generation.
4. **Authoring aids** — composer modes toggle + wrap POV
   (first/third) + suggestions toggle + `suggestionCount` stepper +
   [Suggestion categories](#suggestion-categories) editor. Wrap POV is
   the person the user's input is written in: what the composer modes
   wrap, and what adventure's suggestions, offered as input, say
   ([`reader-composer.md → Next-turn suggestions`](../reader-composer/reader-composer.md#next-turn-suggestions)).
   It is disabled only where it affects nothing: while composer modes
   and suggestions are both off, and whenever the modes toggle itself
   is unavailable for the mode (creative or unknown), since creative
   chips are directions in third person. In a story that isn't in
   English the modes toggle is disabled too and counts as off, but wrap
   POV stays live while suggestions are on.
   - **Mode switches do not silently re-seed authoring aids.** A story
     without a turn can still switch. The story owns
     `composerWrapPov`, `composerModesEnabled`, `suggestionsEnabled`, `suggestionCount`, and `suggestionCategories`
     after creation — switching `mode` leaves them untouched (avoiding
     clobbered edits on a round-trip toggle). Both the
     composer gates and `Reset to mode defaults` read the **in-session
     draft `mode`**, so switching `creative → adventure` immediately
     unlocks the `Wrap POV` control further down this tab
     (displaying its current value for explicit review) and aims
     `Reset to mode defaults` at the draft mode.

On a draft story a line at the top of the tab reads `Drafts finish in
the wizard; mode, narration, lead and story content can't change here.`
and those fields render disabled. Authoring aids stay editable.

Where the stored definition is missing or can't be read, mode, narration
and Story content aren't drawn. In their place a line says which it is:
`This story has no definition stored, so its mode, narration and content
can't be edited here.` or `This story's definition can't be read, so its
mode, narration and content can't be edited here.` The lead field stays,
without `No lead`, and so do Authoring aids, gated by the stored mode
when that much is readable.

### Orthogonal axes

Mode and narration are segments whose cells have two lines: the option,
and under it the words
[Wizard Step 1](../wizard/wizard.md#step-1--frame) gives the same value.
The two screens share that copy, so a change to it changes both.

- **mode** — `Adventure | Creative` segment. It can change until the
  story has its first turn
  ([When the story is empty](#when-the-story-is-empty)), and a line by
  the segment says so: `The mode can change until the story has its
first turn.` From then on the segment shows the mode, disabled, and the
  line reads `The mode can't change once any branch has a turn.` The
  segment is disabled too while that is being read, and when it can't
  be. A story holds turns of one mode, so the narrator, the classifiers
  and the chapter close read each as it was sent. Narration, genre, tone,
  setting and the lead stay editable.
  - **Taking back every turn frees it.** Undo or a rollback that leaves
    no turn on any branch makes the story empty again. Saving another
    mode then clears Redo on every branch, since it would bring back
    turns sent in the old one.
  - **The save checks again.** A turn can land while the tab is open.
    The save is then refused whole with `Not saved: this story has had
its first turn, so its mode can't change any more.`, the segment goes
    back to the stored mode, and the other edits stay unsaved.
- **lead** — character picker for the lead on this branch. It writes
  when picked, outside the save: setting or unsetting is the same
  logged change as `Set as lead`. The lead is per branch, a change
  applies at once and the reader's undo reverses it; its hint says all
  three, unlike every other field on the screen. Required when
  `mode='adventure'` OR `narration ∈ {first, second}`
  ([`data-model.md → The lead`](../../../data-model.md#the-lead)).
  Where neither holds in the stored definition, the picker also offers
  `No lead`, which unsets it. Under the field, while the draft needs a
  lead and the branch has none, a line says the story needs a lead on
  this branch; when it has no active character to pick, the line says
  that too and points to World.
  - **While it reads and writes.** Until the branch's characters are
    first read, the field is disabled and says
    `Reading this branch's characters…`. When a read fails,
    `Couldn't read this branch's characters.` and `Try again` take the
    field's place. While a pick is being written the field is dimmed and
    shows the lead it had; another pick meanwhile is ignored.
  - **A missing lead refuses a save only when it makes the story need one.**
    When a mode or narration change is what makes the story need one
    and the current branch has none, Save is refused with copy
    explaining why. A story that already needed a lead saves whatever
    the branch holds: a branch without one refuses its next turn
    instead.
- **narration** — `1st | 2nd | 3rd` segment. Picking 1st or 2nd
  while the branch has no lead brings up the lead field's line.

### Story language

One field, `stories.settings.storyLanguage`, for the language the model
writes this story in
([`architecture.md → Story language`](../../../architecture.md#story-language)).
[Wizard Step 1](../wizard/wizard.md#step-1--frame) and
[App Settings · Composer prefs](../app-settings/app-settings.md#composer-prefs)
carry the same field.

- **Input.** The
  [Autocomplete-with-create primitive](../../patterns/forms.md#autocomplete-with-create-primitive)
  over a list of common languages, by name. Any other text is taken as
  typed, so `Brazilian Portuguese` works; one line, at most 60
  characters. Blank or `English` stores `null`, and an empty field reads
  `English`.
- **Hint.** `The AI writes the story in this language. How well depends on
the model.`
- **Embedder warning.** While the language isn't English and the embedder
  is a catalog model tagged `english`, a line under the field reads
  `MiniLM only understands English, so memory search will mostly miss in
Spanish. Use a multilingual model, such as EmbeddingGemma.`, with the
  model's and the language's own names. It warns and blocks nothing. Here
  it links to the Memory tab's embedder block and reads the story's
  embedder; in the wizard and App Settings it reads the app's default. A
  model outside the catalog shows no warning, since nothing records what
  it understands.
- **Changing it.** New text follows the new language from the next run;
  text already written stays as it is. The field is
  [modal-flagged](#modal-flagged-fields).

### Story content

Genre and tone each render the wizard's
[preset browser](../wizard/wizard.md#genre--tone--preset--prose-hybrid)
beside the label input, with the prose-body editor below. Picking a
preset copies its `displayName` into `label` and its `promptBody` into
the editor: fire-and-forget, with no preset id stored on the story, so
the control shows none as picked. Post-selection edits are user-owned.
Skipping the presets is allowed — user can author label + prose from
scratch.

A pick asks before it replaces text the user typed and hasn't saved,
with the wizard's `Replace genre with "…"?` confirm: one comes up when
the field differs from what is stored, isn't blank and isn't a preset's
own text. Discard brings back the stored text, never what was typed
since. Over saved text, or from one preset to the next, a pick applies
at once.

- **genre** — `{ label, promptBody }`. Library-card overline reads
  `definition.genre.label`.
- **tone** — `{ label, promptBody }`. Same shape as genre.
- **setting** — freeform prose only (no preset). The world / time /
  place. Future Vault setting templates are deferred per
  [parked.md → Vault content types for genre / tone / setting templates](../../../parked.md#vault-content-types-for-genre--tone--setting-templates).

**Soft warn-box above Story content**, shown on every story but a
draft, whose fields render disabled; a run in flight doesn't hide it:
"Edits to genre, tone and setting propagate from the next turn
forward. They replace the current text — undo doesn't reach story
settings." It shows before the first turn too, since the wizard has
already written the prose by then. Story content prose changes do
**not** trigger the
[Definitional-change confirmation modal](#definitional-change-confirmations) —
they shift AI output gradually without coherence breaks.

The second sentence is the surface's only no-undo disclosure, and it
is deliberately scoped here rather than to the whole screen. `stories`
is story-scoped and therefore carries no deltas, so nothing it holds
is reachable by CTRL-Z; the lead and the era flips, per branch and
delta-logged, are the screen's exceptions (see
[`data-model.md → Entry mutability & rollback`](../../../data-model.md#entry-mutability--rollback)) —
but that only _costs_ the user where a field holds prose they would
have to retype. The Settings-section tabs are knobs a user can simply
set back, so warning there would spend the signal on a non-event, and
the warn-box fires while the old text is still on screen rather than
after it has been typed over.

### Modal-flagged fields

Narration, story language and wrap POV trigger the
[Definitional-change confirmation modal](#definitional-change-confirmations)
at save when changed mid-story. The tab additionally surfaces a
warn-box at its top once the story has a turn, the confirm's own rule
([When the story is empty](#when-the-story-is-empty)): it says a save
that changes narration, story language or wrap POV asks first. The actual
confirmation lives at the save-session commit step. Mode isn't flagged:
by the time a save would ask, it can't change any more
([Orthogonal axes](#orthogonal-axes)). Lead is **not**
flagged — lead-switching is a first-class action per
[principles → Mode, lead, narration](../../principles.md#mode-lead-and-narration--three-orthogonal-concepts),
and the field writes outside the save.

### Suggestion categories

The user-customizable palette feeding the
[reader chip strip](../reader-composer/reader-composer.md#next-turn-suggestions).
Section is gated by the `suggestionsEnabled` master toggle (above)
and the `suggestionCount` stepper (above, 1-6 range, default 3).
When the master toggle is off, the editor below dims (visible-but-disabled
— user can see what they'd be enabling).

**Bound data.** `stories.settings.suggestionCategories` — flat
ordered array. Seeded from
`app_settings.default_suggestion_categories[story.mode]` at story
creation per the copy-at-creation rule; story owns its values
thereafter.

**Editor row anatomy** (canonical — App Settings → Story Defaults
reuses the same compound):

- **Drag handle** updates `order` on save.
- **Enable toggle** flips `enabled`. Disabled-but-defined entries
  stay editable; they just don't emit.
- **Label input** — short text. Validates non-empty + case-insensitive
  unique within the list. Collision blocks save with
  inline error on the conflicting row.
- **[`ColorPicker`](../../patterns/color-picker.md)** — curated
  swatches + `+ custom`. Stores either a curated palette slot key or
  a raw custom hex; both resolve to a color via `resolveAccentColor`
  (`lib/themes`) — the palette itself is fixed hex, not theme-derived
  (see
  [`color.md → Curated accent palette`](../../foundations/color.md#curated-accent-palette)).
- **Prompt hint** — multi-line textarea. The prose the suggestion
  agent receives for this slot. Empty allowed (falls back to label
  as sole hint, soft warning that emissions may be lower quality).
- **Delete** — confirmation-gated. Orphan chips (entries that
  already emitted with the deleted `categoryId`) render with
  `(removed)` label per the reader-composer surface. Refused on the
  last remaining row: a story palette must keep at least one
  category, since an empty one leaves the agent no slots to fill and
  every turn's emission then fails to parse. The floor is the host's,
  not the compound's — App Settings → Story Defaults allows an empty
  palette, which reads as "not configured".

**Mobile expression.** Row collapses into a vertical stack inside
an [`Accordion`](../../patterns/accordion.md) item; the
[`ColorPicker`](../../patterns/color-picker.md) becomes a
[`Sheet`](../../patterns/overlays.md) per its narrow-tier routing. On
web a list under 640 px, in a narrow window or beside the rail, shows
the same stack open, with no accordion.

**Add affordance.** `+ Add category` at the bottom of the list
spawns a row with empty label, palette default color, empty prompt
hint, `enabled: true`, `order: items.length`.

**Reset affordance.** `Reset to mode defaults` menu action in the
section's overflow. Confirmation-gated; overwrites the current list
with a fresh copy of
`app_settings.default_suggestion_categories[draftMode]` (reading the
in-session draft `mode` so an unsaved mode switch on this tab resets
against the chosen mode). Discards user edits. Three gates apply:

- Unavailable while the `suggestionsEnabled` master toggle is off,
  matching the dimmed editor below it.
- An empty app-level palette falls back to the built-in
  `DEFAULT_SUGGESTION_CATEGORIES[mode]` — the same resolution
  `buildStorySettings` uses at creation, where empty reads as "not
  configured" rather than "the user wants none".
- Unavailable with an inline explanation when `stories.definition`
  is null, since the action keys off the draft/definition `mode`.

**Save semantics.** Lives inside the existing
[`save-sessions`](../../patterns/save-sessions.md) pattern of the
Story Settings screen; no new save infrastructure. The
`suggestionsEnabled` toggle, `suggestionCount` stepper, and category
list share dirty state with the rest of the tab.

Reader-surface emission, refresh pipeline, and edge cases (parse
failure, branch switch, rollback, zero-enabled categories, mid-story toggle) live in
[`reader-composer.md → Next-turn suggestions`](../reader-composer/reader-composer.md#next-turn-suggestions).

## Memory tab

The Memory tab gathers chapter-close knobs, prompt-context buffer,
classifier cadence + status, embedder config + inline health/staleness
status, retrieval budgets, and keyword-retrieval behaviour for this
story. Sub-sections within the tab match the schema groupings in
[`stories.settings`](../../../data-model.md#story-settings-shape).

### Chapter close

**Chapter threshold.** Quick-pick preset buttons alongside the
numeric input: `Short (8k)`, `Balanced (24k)`, `Long (48k)`,
`Custom…`. Gentle guidance on typical choices without hiding the
raw number.

**Auto-close chapters.** Per-story field
`stories.settings.chapterAutoClose: boolean`. Default `true`. When
off, the threshold becomes pure guidance — the user wraps chapters
manually and the reader's chapter progress strip color (yellow at
80%, red at 90%) is the primary signal. The toggle mirrors into
App Settings · Memory as the same control bound to
`app_settings.default_story_settings.chapterAutoClose`, since
Memory is the form component reused across both surfaces.

### Prompt context

Three knobs control how the current and previous chapter feed
into prompt context. Canonical contract in
[`memory/cadence.md → User-tunable knobs`](../../../memory/cadence.md#user-tunable-knobs);
this section captures what the screen renders.

**Chapter buffer mode.** Per-story toggle
`stories.settings.fullChapterInBuffer: boolean`. Default `false`.
The two-mode axis:

- **Off (partial mode)** — the LLM gets the last
  `partialChapterBuffer` entries of the current chapter (see
  below). Token cost bounded by the partial buffer size; cadence
  warnings apply.
- **On (full mode)** — the LLM gets the entire current chapter
  verbatim. UI shows projected token cost at the chapter threshold
  inline with the toggle. Cadence warnings suppressed (chapter-close
  phase 0 catches up unclassified entries).

**Partial chapter buffer.** Per-story setting
`stories.settings.partialChapterBuffer: number` (entries). Default 10, minimum 1: the turn's own action reaches the prompt as the slice's last entry. Size of the current-chapter slice in partial mode. Greyed when
`fullChapterInBuffer = true`; the value is preserved for when the
mode flips back.

**Protected buffer.** Per-story setting
`stories.settings.protectedBuffer: number` (entries). Default 10.
Chapter-boundary spillover floor that applies in **both** modes:
if the current chapter has fewer entries than this floor, fill
from the previous chapter to satisfy it. Prevents a fresh chapter
from starting the LLM with no recent history — without this
spillover, chapter 3 with 2 entries would give the LLM only those
2, risking writing-style and continuity drift.

Concretely: with both buffers at default 10 and the mode irrelevant:

- Chapter 3 has 2 entries → 2 current + 8 previous = 10 total
- Chapter 3 has 10 entries → 10 current (floor satisfied by current)
- Chapter 3 has 50 entries, partial mode → last 10 current (no
  spillover; partial window > floor)
- Chapter 3 has 50 entries, full mode → all 50 current (floor
  trivially exceeded)

**Classifier context.** Per-story setting
`stories.settings.classifierContextEntries: number` (entries).
Default 4, **minimum 2**. How many trailing entries the per-turn
fallback classifier sees. The floor is not cosmetic: the last two
entries are the fixed action-plus-reply pair the classifier extracts
state from, and the user's action can itself carry state changes
("I put the sword away"), so the control cannot go below it. Entries
above the floor are background context only, marked as such in the
prompt. Raising it improves what the classifier can reason over and
raises its per-turn input cost on every turn it fires — which, while
`piggybackMode` is off, is every turn.

The structural floor — active+in-scene entities with their factions
and held items, the current location with the items lying there,
active threads, always-injection rows — is not
governed by these buffer settings. Those reach the prompt
unconditionally when their structural conditions hold. See
[`memory/retrieval.md → Structural floor`](../../../memory/retrieval.md#structural-floor--always-inject)
for the full set.

### Classifier

Surfaces classifier controls and live state for the active branch.
Full design in
[`memory/classifier.md → Settings · Memory · Classifier panel`](../../../memory/classifier.md#settings--memory--classifier-panel);
this section captures what the screen renders.

- **Cadence config** — in-place edit of
  `stories.settings.classifierCadence` (entries, checked at each
  turn's commit) and the `piggybackMode` toggle. Buffer-aware cadence
  indicator from
  [`memory/cadence.md → User-tunable knobs`](../../../memory/cadence.md#user-tunable-knobs)
  renders inline.
- **`piggybackMode` is the user's switch.** The toggle is never
  disabled, whatever the narrative model, and is off by default. Its
  hint gives the trade-off: on, the narrative model writes the turn's
  state and suggestions after its prose and a turn whose state doesn't
  parse falls back; off, the **per-turn fallback classifier** reads
  every turn in a second call, not the periodic classifier, whose write
  set covers none of piggyback's per-turn fields (see
  [`memory/piggyback.md → When piggyback fires`](../../../memory/piggyback.md#when-piggyback-fires)).
  A narrative model change leaves the toggle as it is.
- **Piggyback record** — under the toggle, how the branch's recent turns
  fared with piggyback. What it counts, shows and links to is in
  [`memory/classifier.md → Piggyback record`](../../../memory/classifier.md#piggyback-record).
- **Create mentioned places** — a SwitchRow bound to
  `stories.settings.classifierMentionedPlaces`, off by default. On,
  the periodic classifier also creates the places the story mentions
  without entering
  ([`memory/classifier.md → Mentioned places`](../../../memory/classifier.md#mentioned-places)).
  Its hint says what it costs: the place map grows with every place
  the story mentions, not only the ones it visits. A change applies
  from the next pass; prose already classified isn't revisited.
- **Status block** — under a _Classifier status_ heading, what the
  active branch's stored status holds, one of _idle / running / held /
  failed_. What each shows, and when, is in
  [`memory/classifier.md → Status block`](../../../memory/classifier.md#status-block).
- **`Run classifier now`** button, under the status. It starts a pass by
  hand; when it is enabled or disabled, what a press says and what it
  asks over unsaved changes are in
  [`memory/classifier.md → Manual override`](../../../memory/classifier.md#manual-override).

### Embedder

Embedder selection is locked once the story has any embedded
content (any vec0 row exists for any of its branches). The section
is self-contained and sits **outside** the screen's save session
(`useStorySettingsSection`) — swap, re-index, relabel, and keep
commit immediately through the embedder engine rather than the Save
bar. Full design context in
[`memory/model-management.md → Embedder config — where it lives in Settings`](../../../memory/model-management.md#embedder-config--where-it-lives-in-settings)
and
[`memory/model-management.md → Staleness UI`](../../../memory/model-management.md#staleness-ui).

**Display fields** (computed by a pure view-model helper,
`resolveStoryEmbedderDisplay`):

- **Backend** — monospace `local` or `provider` badge from
  `stories.settings.embeddingBackend`.
- **Model identity:**
  - `local`, curated catalog model: catalog `displayName` (e.g.,
    `MiniLM-L6 (lightweight)`) paired with monospace raw
    `embedding_model_id` (`Xenova/all-MiniLM-L6-v2`) when distinct.
  - `local`, non-catalog (`hf-id` / `custom-import`) or unrecognized
    id: monospace `embedding_model_id` alone.
  - `provider`: provider's `displayName` (or muted `"Removed provider"`
    when absent from `app_settings.providers`, or muted
    `"No provider configured"` when `embedding_provider_id` is blank or
    absent) paired with monospace `embedding_model_id`.
    [`data-model.md → Story settings shape`](../../../data-model.md#story-settings-shape)
    requires the id on a provider story, but the stored settings'
    schema (`lib/db/stories/story-config-schema.ts`) doesn't enforce
    it, so a stored story can lack one. See
    [`data-model.md → app_settings storage`](../../../data-model.md#app-settings-storage)
    for the `embedding_provider_id` schema.
  - Blank / missing model id, on either backend: muted
    `"No model configured"`.
- **Resolved execution provider** (`local` backend only; read-only —
  per-story EP override stays parked, and editing lives in App
  Settings · Embedding models). The line shows the EP a session runs
  under: `InstalledModelInfo.runtimeEp` (read from
  `<model-dir>/runtime.json` during `listInstalled`) when the
  platform's table holds it, else the catalog's `default_ep[platform]`,
  else CPU, the filter
  [`model-management.md → Execution providers per platform`](../../../memory/model-management.md#execution-providers-per-platform)
  sets, so a `runtime.json` copied from another device reads as the
  default it runs. The platform comes from `embedderPlatformKey`
  (`Platform.OS` on mobile, `window.native.platform` on desktop), the
  key App Settings · Embedding models' picker reads too:
  - `runtimeEp` kept, with `source === 'user'`: `<ep> (override)` for
    curated models, `<ep> (set by you)` for any other (a Hugging Face
    or custom import, whose EP the import or the picker set).
  - `runtimeEp` kept, with `source === 'catalog'`, or the catalog
    fallback: `<ep> (catalog default)`.
  - An installed non-catalog model whose `runtime.json` is absent,
    unreadable or names an EP the platform lacks: `cpu (default)`.
  - Omitted while local inventory is still loading or its listing has
    failed, for a blank model id, for an uninstalled non-catalog model
    and when the platform key is unknown; hidden completely for
    `provider` stories.
- **Effective dim** — conditional read-only row, only rendered when
  `stories.settings.embeddingBackend === 'provider'` and
  `stories.settings.effectiveDim` is non-null (local models never
  truncate). Reads `<N> dim (truncated from <native> dim, Matryoshka)`
  when `resolveModelCapabilities` supplies a `nativeDim > effectiveDim`,
  or `<N> dim (Matryoshka)` otherwise. Locked at story creation (not a
  per-swap picker in v1): a same-model re-index keeps the stored
  `effectiveDim`, unless the model's known native dimension is now `≤`
  it, which drops it to native; a cross-model swap via `Switch embedder`
  drops `effectiveDim` to native when targeting a local, non-Matryoshka, or
  smaller-dim (`nativeDim ≤ effectiveDim`) provider model. Full
  contract in
  [`retrieval.md → Matryoshka effective dim`](../../../memory/retrieval.md#matryoshka-effective-dim).

**Conditional status banner** (inline between the display fields and
the action row):

- **Health** comes from `resolveStoryEmbedderHealth`
  (`lib/embedder/story-embedder-health.ts`), which App Settings'
  [cross-story aggregate](../app-settings/app-settings.md#embedding-status--across-stories)
  shares, with its model label (`storyEmbedderModelLabel`) and reason
  text (`storyEmbedderReasonText`), so both surfaces read the same
  words. It is `loading`, `healthy`, or `broken` with one of the
  reasons below; a local story's blank model id is `no-model` at once,
  since no listing changes that (a provider story checks its provider
  id first).
- **Hidden when healthy:** renders nothing when the story has zero
  stale rows (`staleTotal === 0`) and its embedder config resolves
  cleanly (no `"0 rows pending re-embed."` noise). While a local
  story's `useInstalledModels` inventory is still loading
  (`installed === null`), health stays `loading` so tab open never
  flashes a false `"model removed"` warning.
- **Story-wide scope:** stale counts aggregate across **all branches**
  of this story (matching `StoryStatusPill`, `countStoryEmbeddableRows`,
  `startSwap`, and `reindexStory`). The cross-story aggregate lives
  in App Settings · Embedding models.
- **Shown when `staleTotal > 0` OR the current embedder is structurally
  unresolvable** (`resolveEmbedderConfig` failure — `'no-model'`,
  `'no-provider'`, `'model-not-installed'`, `'model-files-missing'`
  with filenames or damaged-install copy, `'missing-local-integration'`
  — plus provider structural checks `'provider-missing'`,
  `'provider-cannot-embed'`, `'provider-missing-endpoint'`):
  - When `staleTotal > 0`: `N row(s) pending re-embed under <modelLabel>.`
    plus the blocking reason, or, when the config is healthy,
    `They embed before their branch's next turn.` (or
    `They embed once the switch finishes or is cancelled.` while the
    story's switch is pending or a re-index runs: a re-index runs as a
    same-model switch); the reason is omitted briefly while
    `loading`. Rows on a healthy config wait for their branch's next
    sync, since the background drain warms only the open branch of
    the open story. `<modelLabel>` is a local catalog model's display
    name and any other id raw (a non-catalog local model, and every
    provider model, even one whose id is in the catalog); a blank id
    has none, so the headline drops `under <modelLabel>`. The re-index
    confirm and the swap candidates name models by the same rule.
  - When `staleTotal === 0` and broken: `Current embedder unavailable.`
    plus the specific reason, surfacing a removed model or deleted
    provider immediately even before new turns create stale rows.
  - Carries no duplicate `Switch embedder` button inside the banner;
    the action row sits directly beneath it.
- **A failed listing:** if the installed-models listing fails, a local
  story's health stays `loading`; a failure never reads as not
  installed. With stale rows the banner's reason line reads
  `Couldn't check whether this embedding model is installed.`, and
  `Re-index this story now` is disabled with the listing-failed reason
  below; at zero stale rows no banner shows, and that reason is the
  only signal. There is no retry button: leaving the Memory tab and
  coming back rescans the installed models (the settings shell keeps
  every tab mounted, so the first scan never reruns on its own; a press
  on the tab already shown rescans nothing), which retries a failed
  listing and picks up a model folder changed outside the app.
  A retry in flight reads as loading, not failed.

**Actions and live swap states:**

- **`Switch embedder`** (primary action): opens the
  [Model swap UX](../../../memory/retrieval.md#model-swap-ux) dialog
  (`SwapDialog`, listing only **ready** installed local models plus
  the usable app-default provider embedder, each labelled by
  `modelLabel`'s rule with where it is served from as its source).
  Disabled during in-flight generation, an active swap/re-index, or
  an interrupted pending swap marker, each with its `disabledReason`
  (the generation gate's,
  `An embedder operation is already running for this story.`, or
  `A switch is already pending for this story.`); stays **enabled**
  when the current embedder is broken, and while the installed models
  load or their listing has failed. The pick list then has no local
  row and says why in its place:
  `Checking the models installed on this device…` while it loads, or
  `Couldn't check the models installed on this device, so none are listed. Leave this tab and come back to retry.`
  once it failed, with no retry button in the dialog.
- **The dialog's probe gate**, per
  [`retrieval.md → Capability flags — provider-side`](../../../memory/retrieval.md#capability-flags--provider-side):
  picking a provider target whose native `embeddingDim` isn't cached
  probes it, and the options pane reads
  `Checking this model's embedding dimension…` while
  `Re-index this story` and `Skip and just relabel` stay disabled with
  that reason; a failed probe shows its typed error inline and keeps
  both disabled, with the reason
  `This model's dimension check failed. Pick it again to retry.`,
  until a re-pick probes again.
  `Keep on the current model` is never gated. A cached dimension reads
  ready at once, and a result that settles while the dialog is closed
  shows when it reopens. Both actions, and `Re-index this story now`,
  check the dimension again before they run, so one wiped after the
  gate passed still blocks them. A check whose dimension landed while
  the app's copy went stale shows the stale warning, never a failure;
  the re-index then runs, and the relabel doesn't, since its dimension
  guard needs the app's copy.
- **`Re-index this story now`** (secondary action, confirm-gated per
  [`retrieval.md → Model swap UX`](../../../memory/retrieval.md#model-swap-ux)):
  opens `ReindexConfirmDialog` (fetching story-wide
  `countStoryEmbeddableRows` on open, showing the same human-friendly
  `modelLabel`, stating nothing is deleted and cancel semantics) and
  runs the stage-then-flip flow with `target = current model`
  (keeping any locked `effectiveDim` unless the model's known native
  dimension is now `≤` it). Disabled during in-flight
  generation, active swap/re-index, pending swap marker, **or when
  the current embedder is broken or still loading**. Its reasons
  apply in the order generation, running re-index, stored marker,
  broken (`Current embedder unavailable — use Switch embedder.`),
  listing failed
  (`Couldn't check the installed models. Leave this tab and come back to retry.`),
  loading (`Checking the current embedder…`). The confirm's
  `Re-index` button takes the same disable, so a confirm left open
  while the embedder turns broken can't start a re-index.
- **Active progress (`progress != null`):** inline
  `Re-indexing <done> / <total>` row with a `Cancel` button below the
  action row; a relabel, which re-embeds nothing and so counts
  nothing, reads `Relabelling…` there instead.
- **Interrupted swap (`embedding_swap_target != null && progress == null`):**
  inline recovery card below the action row carrying the open-time
  target pre-flight, inline `embedderSwapStore.lastErrorByStory`
  failure callout, and `Resume` / `Cancel switch` controls per
  [`retrieval.md → Model swap UX`](../../../memory/retrieval.md#model-swap-ux).
  Pending-swap status is carried by the buttons' `disabledReason` and
  this card rather than a duplicate helper line.
- **A failed action's toast** (`engineFailureNotice`, which the
  story-open resume prompt shares): a busy story reads
  `An embedder operation is already running for this story.` (info);
  a re-index, switch start, relabel or `Resume` the engine refuses
  because a turn started between the click and the call reads the
  generation gate's `Generation is in flight. Cancel to edit.` (info); a
  re-index whose current model no longer resolves reads that reason's
  banner line, and the block rescans the installed models so the
  banner agrees; a switch start or `Resume` whose target doesn't
  resolve, or a relabel whose target's provider is no longer stored,
  reads
  `The model you picked can't be used right now. Check it in App Settings · Embedding models.`,
  since the reason lines describe the story's current embedder, and a
  refused switch start rescans too; an embedder that fails to start
  reads
  `The embedder couldn't start. Check its model in App Settings · Embedding models, or its provider in App Settings · Providers.`;
  anything else reads `That didn't work. Please try again.`

### Retrieval budgets

Per-type token budgets for retrieval
(`stories.settings.retrievalBudgets`). Five additive numeric inputs
(`NumberInput`):

- entities
- lore
- happenings
- threads
- chapter summaries

Defaults seed from `app_settings.default_story_settings` at story
creation. Budgets stay literal at runtime with hard partitions in v1 —
no cross-type spillover and no silent runtime clamping against the
model window. See
[`memory/retrieval.md → Per-type retrieval budgets`](../../../memory/retrieval.md#per-type-retrieval-budgets)
for the design and
[`parked.md → Spillover policy`](../../../parked.md#spillover-policy-on-per-type-budgets)
for the post-v1 spillover question.

**Live window headroom.** Beneath the five inputs (shown whenever all
five pass numeric validation), Story Settings compares the budget sum
against the narrative model's context window after subtracting a live
dry-run estimate of the active branch's non-retrieval prompt. The line
runs only while the Memory tab is shown on a focused screen: every
tab's panel stays mounted, and a hidden one reads nothing but the
branch's lead, which the screen's Actions menu reads too.

- **Dry-run baseline estimator.** A read-only async helper in `lib/`
  reads the prompt buffer via `readPromptBuffer` and selects the real
  structural floor (in-scene active entities + factions + held items +
  current location + loose items + active threads +
  `injection_mode='always'` rows + location map) straight from SQLite,
  assembles the `per-turn` narrative context using the Memory tab's
  unsaved draft of `fullChapterInBuffer`, `partialChapterBuffer`,
  `protectedBuffer` and `piggybackMode`, over the story's stored values
  for the rest (the definition and its calendar, the suggestion
  settings, the bundled pack), with **empty retrieved buckets**, renders
  it through the Liquid engine, and counts it via `countWithStoredProse`
  and the `promptCounts` LRU cache. Returns `baselineTokens` (`o200k`
  estimate right now, excluding the next untyped user action) and
  `bufferTokens` (`historyProseOf(buffer).tokens`, read from the buffer
  directly so custom packs without `{% section 'history' %}` still
  project accurately).
- **Triggering and synchronous math.** The dry-run render fires at once
  when the line turns active (the tab shown, or the screen focused
  again), on a `branchId` change or a branch head-entry change, when a
  run or a reversal settles (a classifier pass or a close changes the
  floor without moving the head), when the branch's lead changes or
  reading it again fails (the prompt names the lead, a happening's
  knowers are counted with it, and a lead set from the Actions menu
  settles no run), and when the stored
  settings or definition change, as a save on any tab does. The first
  estimate waits for the lead to be read, so a first show estimates
  once; a failed read holds nothing back, since the estimate reads the
  lead itself. The render fires debounced
  (~200 ms) when prompt-affecting draft fields change. No estimate
  starts, from any trigger, while `partialChapterBuffer` or
  `protectedBuffer` is temporarily invalid, and the last figure holds;
  one owed starts once both are valid again. A branch change drops the
  held figure, so one branch's estimate never shows on another. Only
  the newest estimate's response counts; an older one is discarded.
  Editing any of the five budget inputs or `chapterTokenThreshold`, or a
  change to the stored window in App Settings, recomputes synchronously
  without re-rendering Liquid:
  - `window`: resolved via `generationWindow()` from the stored
    narrative target (the story's saved override if set, else the
    narrative profile).
  - `remainingNow = window.tokens - baselineTokens`.
  - **Full-chapter peak projection:** when `fullChapterInBuffer` is on,
    `chapterTokenThreshold` is valid, and
    `chapterTokenThreshold > bufferTokens`, compute
    `remainingAtThreshold = window.tokens - (Math.max(0, baselineTokens - bufferTokens) + chapterTokenThreshold)`.
  - **Rounding never overstates headroom.** Figures from 1,000 round to
    the hundred: what remains rounds down, what is used or over rounds
    up. The total, the window and the threshold are shown as they are.
- **Summary and non-blocking warnings.** Warnings reuse the
  `Tag tone="warning"` + muted explanation treatment from the cadence
  indicator and **never block Save**:
  - _Known window, fits:_ `Budgets: <T> tokens · ~<R> free for
them and the reply (<W> window less scene, history & prompt
overhead)`. `<R>` is what is free before the budgets take their share,
    and nothing is set aside for the reply.
  - _Known window, fits now but full-chapter peak exceeds
    (`budgetTotal > remainingAtThreshold`):_ Same total line +
    `May exceed before chapter close` warning noting that at the
    `<threshold>`-token chapter threshold only `~<Rp>` remain and that
    prompt and budgets together are `~<Op>` over the window (phrased
    around the threshold rather than promising auto-close, so it stays
    accurate when `chapterAutoClose` is off).
  - _Known window, over budget (`remainingNow > 0`,
    `budgetTotal > remainingNow`):_ Same total line +
    `Over model window` warning noting budgets exceed remaining `~<R>`
    by `~<O>` and turns that fill them will be refused until the budgets,
    the history buffer or the model window change.
  - _Known window, baseline alone over (`remainingNow <= 0`):_
    `~0 free for them and the reply` with `Over model window` noting
    scene, history & prompt overhead alone (`~<B>`) already exceed `<W>`.
  - _Unknown window (`window.source === 'unknown'`):_
    `Budgets: <T> tokens, on top of ~<B> for scene, history & prompt
overhead` + muted line with an inline `Set window` link to App
    Settings → Providers for that provider/model (routed through Story
    Settings' unsaved-changes guard when dirty; returning updates
    `window` reactively from `appSettingsStore`).
  - _Unconfigured / missing narrative target:_ `Budgets: <T> tokens, on
top of ~<B> for scene, history & prompt overhead · narrative model not
configured` (no `Set window` link).
  - _Loading / recomputing / failed estimate:_ First load shows muted
    `Estimating prompt headroom…`; recomputes hold the previous figure
    without layout jump; a failed read or count, a Liquid render error,
    a stored definition that is missing or unreadable, or a story with no
    current branch degrades to a muted fallback note
    (`Couldn't estimate prompt overhead`), still warning if
    `budgetTotal > window.tokens` alone. Under an unknown window or an
    unconfigured target, the same two notes stand in for the baseline's
    figure until there is one.

**A budget smaller than a row.** Under the headroom line, one warning
per type whose budget can't hold some of its rows: a row that costs more
than its type's whole budget is never retrieved
([`memory/retrieval.md → Budget-fill termination`](../../../memory/retrieval.md#budget-fill-termination)).
It takes the same `Tag tone="warning"` + muted explanation, by example:
"1 of 54 entities is over the 1,200-token budget and can't be retrieved.
Largest: Jim Hawkins, ~1,400."

- **What it counts.** Every row the type's ranker could be asked to
  seat, priced with the ranker's own text and cost: not `disabled`, not
  `injection_mode='always'` (those rows spend no budget), of a status
  its pool takes, and no place disabled through its ancestor. A row the
  current scene seats counts, since it is back in the pool once the
  scene moves. A happening is priced with the knowers a turn at the
  branch's current scene would name. Every happening counts, whoever
  knows it.
- **It names the largest row.** It is usually one row, the one the user
  invested in, and a count alone would leave them to find it.
- **A budget of 0 warns about nothing:** it reads as the type turned
  off. Any budget of 1 or more warns.
- **When it refreshes.** The rows are read again on the same triggers as
  the estimate, an invalid buffer or not, and never on a draft edit. The
  comparison with the draft's budgets waits ~600 ms after the last budget
  edit, longer than a phone keyboard takes between digits, since a budget
  typed digit by digit passes through values every row exceeds; the total
  and the headroom line follow each edit at once.
- **It never blocks Save.**

### Keyword retrieval

How keyword matches behave (`stories.settings.keywordRetrieval`). One
select and a scan-depth input shown in both modes, plus three controls
— budget share, cascade and its max depth — disclosed only while the
mode is `Inject`:

- **Mode** (enum select with explanation): `Boost` (default) /
  `Inject`.
  - `Boost` — a keyword match raises the row's retrieval score, and
    the ranker still decides. Current behaviour.
  - `Inject` — a keyword match seats the lore or entity directly,
    within a budget. The deterministic "I wrote the name, the entry
    appeared" behaviour, and the one users arriving from other tools
    of this kind expect. Applies to lore and entities only.
- **Scan depth** (integer input; default `1`): trailing entries
  scanned for matches in addition to the current user action. Shown in
  both modes: the keyword scan surface is the same under `Boost` and
  `Inject` (see
  [`memory/retrieval.md → Keyword scan surface`](../../../memory/retrieval.md#keyword-scan-surface)).
- **Budget share** (number input, `0..1`; default `0.5`): the largest share
  of each per-type budget keyword-injected rows may fill before ranked
  candidates take the remainder. The control that keeps a scene naming
  many keyworded rows from consuming the whole window.
- **Cascade** (SwitchRow, default off) with a **max depth** integer
  (default `2`) enabled beneath it: whether an injected row's own text
  is rescanned for further matches.

`injection_mode='disabled'` on a row still wins over `Inject` — a
row the user switched off stays off. Per-row keyword authoring lives
on the World panel's entity and lore Settings tabs, not here. See
[`memory/retrieval.md → Keyword injection`](../../../memory/retrieval.md#keyword-injection).

### Probe

Per-story activation of the [memory probe](../memory-probe/memory-probe.md).
Bound to
[`stories.settings.probe_mode_active`](../../../data-model.md#diagram).
No-op while the effective app-level diagnostics gate
(`app_settings.diagnostics.enabled`, or forced on in `__DEV__` builds;
see [`observability.md → Store ownership and gate wiring`](../../../observability.md#store-ownership-and-gate-wiring))
is off — when that effective gate is off, the switch here is disabled
at the story's own value, with a hint linking to App Settings ·
Diagnostics.

**Section content:**

- **`Probe`**, a switch: the only control a user turns this story's probe
  on or off with. A [duplicated story](../../../data-model.md#story-duplicate)
  starts with the original's value, and
  [`Reset settings for this story`](../../../architecture.md#settings-strict-types-defaults-at-load)
  turns it off. It saves with the tab; everything below acts at once.
  Help text under the switch:
  _"Records what memory retrieval did on each turn, for debugging. Uses
  storage for the last 100 turns: about 100 KB each in a long story, or a
  few MB for a deep capture."_
- **Capture stats** — count, size on disk, and the oldest and newest
  capture's pointer (`ch. 4 · entry #46`), each left out when that
  capture can't be read. Updates live as turns capture or evict. With no
  captures it reads `No captures`; one line stands in its place while they
  are being counted, and another when they couldn't be.
- **`Open probe →`** — opens the
  [memory probe](../memory-probe/memory-probe.md), the Diagnostics Hub's
  first tab, on this story and on its
  [capture list](../memory-probe/memory-probe.md#capture-list), whatever
  the tab last had open. Absent while the master gate is off, since the
  hub is closed then.
- **`Clear all captures`** destructive button with confirm dialog, the
  one the probe's
  [capture list](../memory-probe/memory-probe.md#filter-row) opens.
  Disabled with no captures, or until they have been counted; otherwise
  live, with the master gate off and during a run too.
- **Failed writes** — a warning line while the story's latest captures
  couldn't be saved
  ([`memory-probe.md → Capture write failure`](../memory-probe/memory-probe.md#capture-write-failure)).

Disabled-state hint when the effective master gate is off:

> Probe mode is disabled at the app level. Enable in
> `App Settings · Diagnostics → Enable diagnostics capture` to use this
> switch.

`Open probe →` and the hint's link to App Settings · Diagnostics leave
the screen, so on a dirty tab each asks first, as any leave does
([Save session](#save-session)). `Cancel` leaves the hub's tab, and what
it had open, as they were.

## Calendar tab — picker + summary

The active calendar for this story. The tab content is the
calendar picker plus a read-only summary panel; full spec —
option-row content, summary sections, swap warnings, edit-restrictions
interaction — lives in
[`patterns/calendar-picker.md`](../../patterns/calendar-picker.md).

Story Settings is one of three host surfaces for the picker
primitive (App Settings, Story Settings, Wizard); this tab is the
swap-aware host. Swapping the calendar may surface a combined
confirmation modal (origin re-pick, hidden era flips, display
reformatting); details in the pattern doc.

### Era flips on this branch

Below the calendar picker + summary, the tab surfaces the era flip
log for the **current branch** — `branch_era_flips` is branch-scoped,
so switching branches via the reader's branch navigator and
returning here reloads the list against the new branch's flips.
Authoring lives in the reader (see
[`reader-composer.md → Era flip`](../reader-composer/reader-composer.md#era-flip));
this surface is read-only-plus-delete. The semantic seam is
slightly fuzzy — flips aren't strictly "settings" — but the
calendar tab is where everything calendar-related already lives.

**Per-row anatomy:**

- **Era name** — the canonical commit form (normalized to preset
  casing where applicable per the
  [Autocomplete-with-create primitive](../../patterns/forms.md#autocomplete-with-create-primitive)).
- **Anchor display** — `at_worldtime` rendered via the active
  calendar's formatter (e.g., `Reiwa 1 · May 1, 2019`). Shows
  `Start of story` when `at_worldtime = 0`.
- **Inline `×` delete icon** — follows the
  [icon-actions pattern](../../patterns/icon-actions.md), with the
  surface-specific deviation that the icon disables (rather than
  hides) during in-flight pipelines per the
  [hidden-vs-disabled rule](../../patterns/icon-actions.md#disabled-vs-hidden).

No inline rename in v1 — see
[`parked.md → Inline rename for era flips`](../../../parked.md#inline-rename-for-era-flips-in-story-settings--calendar)
for the deferral.

**Sort.** `at_worldtime` ascending — chronological within the
branch's lifetime.

**Empty state.** When the active calendar has `eras !== null` but
the branch has no flips:

> No era flips on this branch yet. Use **Flip era…** in the reader
> to mark a new era.

**Sub-section visibility.** When the active calendar has
`eras: null` AND the branch has no orphan flips (see below),
the entire `Era flips on this branch` sub-section hides — there's
nothing meaningful to surface.

### Orphan flips (after calendar swap)

When the user swaps the active calendar to one whose era set
doesn't contain the flip's `era_name`, the flip becomes an
**orphan** — its name no longer maps to a renderable era in the
current calendar. The flip-list still renders so users have a
cleanup path:

> **Reiwa** · `(orphaned)` · raw worldTime tooltip · `×`

**Per-row rendering for orphans.** Two pieces of information
survive orphaning unconditionally — both are stored on the flip
itself (`era_name`, `at_worldtime`):

- The **`era_name`** prints normally as the row's primary label.
  Identity-preserving even when no calendar can render the
  `at_worldtime` against it.
- The **anchor slot** prints `(orphaned)` instead of a formatted
  date — the active calendar's renderer would produce nonsense if
  forced. The raw `at_worldtime` integer is available in the row's
  tooltip for power users / debugging.

We deliberately do not render the orphan via the previously-active
calendar's formatter, even when that calendar is still in Vault.
A user who just swapped calendars wants the new calendar's
framing; surfacing the old one fights the swap. The schema also
doesn't track which calendar a flip was created under
(`branch_era_flips` has no `calendar_id_at_creation` column), so
"render with previous" would also fail any time the flip's source
calendar has been removed from Vault. Cleaner to walk back the
promise.

**Lifecycle.** Orphan flips become non-orphan automatically on the
next calendar swap if the new calendar's eras include the flip's
`era_name` (matching is exact-string against the calendar's
`presetNames` + any user-added flips). The user can also delete
orphans outright; CTRL-Z restores. No "convert to a different era
name" affordance — if that need surfaces, delete + re-flip in the
reader is the path.

### Inline delete confirm

Click `×` → inline confirm in place (matching the
[inline delete confirm pattern](../../patterns/inline-delete-confirm.md)):

```
   Reiwa · Reiwa 1 · May 1, 2019
   Delete this flip?       [ Cancel ]  [ Delete ]
```

`Cancel` reverts to the read-only row. `Delete` writes the
delete-row delta and removes the row from the list. CTRL-Z
restores.

## Definitional-change confirmations

A small set of fields trigger a confirmation modal at **save** when
the dirty session changes them and the story has a turn
([When the story is empty](#when-the-story-is-empty)).
The modal sits between the user clicking `Save` and the session
committing — `Cancel` returns to the dirty editor, `Save anyway`
commits per the normal
[save-session pattern](../../patterns/save-sessions.md).

Modal pattern follows the
[branch creation modal](../reader-composer/branch-navigator/branch-navigator.md#branch-creation--modal):
modal head + body + foot with `[Cancel]` + `[Save anyway]`. Body
lists each flagged field that's dirty plus a single-sentence
consequence for that field. No "type the story name to confirm"
friction — local-first, single-user, low stakes; the modal exists
to inform, not to gatekeep.

### Flagged fields

| Tab        | Field             | Why flagged                                                                                                                                                    |
| ---------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generation | `narration`       | Changing first/second/third-person mid-story reads as a voice break unless intentional.                                                                        |
| Generation | `storyLanguage`   | New text switches language, and text already written stays in the old one.                                                                                     |
| Generation | `composerWrapPov` | Changes how new user input in `Do` / `Say` / `Think` modes is rendered, and the person adventure's suggestions are written in. Existing entries stay as-saved. |
| Pack       | `activePackId`    | Rewrites the prompt shape on the next turn. Story content unaffected; generation patterns shift.                                                               |

Not flagged, deliberately:

- `mode` — it can change only while the story has no turn, and a save
  asks only once it has one; see [Orthogonal axes](#orthogonal-axes).
- `lead` — first-class action that writes when picked, outside the
  save, so no save carries it; see
  [principles → Mode, lead, narration](../../principles.md#mode-lead-and-narration--three-orthogonal-concepts).
- `genre` / `tone` / `setting` — story-shaping content shifts AI
  output from the next turn forward without coherence breaks per
  [principles → Story-shaping content](../../principles.md#story-shaping-content--genre-tone-setting).
  The Generation tab carries a soft warn-box above Story content instead.
- `worldTimeOrigin` — display-only shift. Stored worldTimes are
  unchanged; only the calendar formatter renders them differently.
- All operational tuning (memory, models, pack
  variables) — the save bar itself is the commit affordance; no
  extra modal needed.

### Confirmation copy

Each flagged field has a single-sentence consequence string used in
the modal body. Wording stays informational (not "are you sure?") —
the user is committing on purpose; the modal exists to surface what
changes downstream:

- **`narration`** — "Changes the AI's prose voice from the next
  turn forward. Existing entries are unchanged."
- **`storyLanguage`** — "The AI writes in `[language]` from the next
  turn forward. Names, summaries and entries already written stay as
  they are."
- **`composerWrapPov`** — "Affects how new user input in `Do` /
  `Say` / `Think` modes is rendered, and the person suggestions are
  written in. Existing entries stay as-saved."
- **`activePackId`** — "Switches the active pack — the prompt shape
  rewrites on the next turn. Story content stays; generation
  patterns change."

When multiple flagged fields are dirty in one session, the modal
stacks one bullet per field.

When a `narration` change makes the story need a lead, and
other branches have none, the modal adds one line after the bullets:
"2 other branches have no lead. Each needs one before its next turn."
It counts the branches besides the current one, whose lead the save
already checks, and is absent when there are none. Those branches
refuse a turn until a lead is set
([`principles.md → Composer mode`](../../principles.md#composer-mode--send-time-transform-narration-aware)).

### Tab-level warn-box vs save-time modal

Two layers, different audiences:

- The **tab-level warn-box** (already in the
  [Generation tab](#generation-tab--definitional-fields--authoring-aids)
  and the Pack tab, now
  [parked](../../../parked.md#story-settings-pack-tab)) catches a
  user about to start editing a flagged field.
- The **save-time modal** catches a user who has edited and is
  about to commit. The warn-box is informational; the modal is
  consent.

### When the story is empty

_Empty_ here means no turn taken on any branch → no modal. A turn is a
user action or an AI reply: every story carries the wizard's opening,
and a system failure notice is transient, so neither counts. The flagged
fields can be freely retuned, and the [mode](#orthogonal-axes) can still
change; the first turn sets it.

## Save session

Standard [save-session pattern](../../patterns/save-sessions.md),
[per tab](../../patterns/save-sessions.md#session-semantics). Every
tab is a form tab but Advanced, which edits nothing. The tab changes the guard covers here: the rail,
back to the tab list on phone, the breadcrumb's `Story Settings`
segment, the status pill's jump to Memory, and a link arriving while
the screen is open. Save commits the tab's dirty fields in one write;
[Definitional-change confirmation](#definitional-change-confirmations)
intercepts the commit when applicable. The [Embedder](#embedder) block
and the Generation tab's [lead](#orthogonal-axes) write at once,
outside the session. A write that lands but can't be read back is
saved, not failed, here as in App Settings: a stale store warns
`Saved, but the app couldn't re-read your stories. Restart it if something looks out of date.`,
while the tab shows what was saved and the open story goes on with the
saved settings and definition; and
settings that no longer parse toast
`Saved, but this story's settings can no longer be read. Reset them from your library to keep editing.`
as an error, since editing can't go on until they're reset. A definition
saved with them still reaches the open story.

## Top-bar

Standard in-story chrome per
[principles → Top-bar design rule](../../principles.md#top-bar-design-rule).
Breadcrumb: `<story-title> / Story Settings`. Self-reference: the
Story Settings icon is absent on this surface (see
[Settings icon scope](../../principles.md#settings-icon-scope));
App Settings is reachable via the Actions menu.

**Contextual Return.** When Story Settings is reached via the
story-list card overflow (`⋯ → Edit info`), it is pushed over the
story list, so the first ← is a plain
[stack-aware Return](../../principles.md#stack-aware-return) back to
the list. Navigating forward — e.g. into the reader through the
breadcrumb's story segment — pushes on top, so each ← retraces the
stack.

## Mobile expression

Story Settings is a two-pane navigation surface (left rail + content
pane on desktop / tablet); on phone it collapses list-first per
[`mobile/collapse.md → Two-pane navigation surfaces`](../../foundations/mobile/collapse.md#two-pane-navigation-surfaces-world-plot-settings).
Tablet keeps the desktop 2-pane layout (~200 px rail fits cleanly
at iPad portrait detail-pane widths).

- **Master-detail collapse on phone.** List state shows the
  section/tab list (STORY: About, Generation; SETTINGS: Models,
  Memory, Calendar, Advanced, less any tab not built
  yet) as a vertical
  scroll list. Tap a tab row → tab content as inner full-screen
  route within the Story Settings surface; back returns to list
  state. Same shape as World/Plot's master-detail collapse, just
  with a left-rail desktop primitive instead of separated panes.
- **List-state nav rows on phone** ride the 44 px tap-target
  floor (per
  [`mobile/touch.md → Touch-target floor on phone`](../../foundations/mobile/touch.md#touch-target-floor-on-phone)).
  Label is sentence-case sans 16 px / `text-base` `font-medium`
  in `--fg-primary` ink (not muted). A chevron-right glyph at
  the row's right edge signals drill-down. Optional secondary
  line surfaces a current-value hint where one obviously exists
  — `Calendar → Earth (Gregorian)`; multi-setting tabs (Models,
  Memory, Advanced, About, Generation) omit.
  No left-bar accent on phone — active state lives only on
  tablet+desktop where the rail persists. Group separators
  (`Story`, `Settings`) render as sentence-case caption text,
  `text-xs` `--fg-secondary`, with ~24 px gap above each header
  and ~8 px below.
- **Top-bar shape on phone** per
  [`mobile/navigation.md → Phone`](../../foundations/mobile/navigation.md#phone--640-px):
  slim single-row `[←] [<title> / Story Settings] [pill] [⚲]`.
  List state breadcrumb is `<title> / Story Settings`; detail-route
  extends to `<title> / Story Settings / <tab>` (parent segments
  tappable per the breadcrumb-tappability amendment, current
  segment inert with tap-to-tooltip on truncation per
  [`mobile/touch.md`](../../foundations/mobile/touch.md#tap-to-tooltip-on-inert-chrome-text)).
  No `⛭` icon — Story Settings IS the in-story chrome target per
  [`principles.md → Settings icon scope`](../../principles.md#settings-icon-scope).
- **Form-field rows** follow the
  [stacked-on-narrow-container rule](../../patterns/forms.md#form-rows--stacked-on-narrow-container)
  — 2-col grid (180 px label-left / 1fr input-right, uppercase
  monospace label) when the form container is `≥ 640 px`,
  stacked single-column block (sentence-case sans label above,
  full-width input below) when the form container is `< 640 px`.
  On phone the form container is full-bleed (~360-430 px) so
  rows stack; tablet portrait detail panes (~544-620 px after
  the rail) also fall below the threshold and stack; tablet
  landscape (~820 px detail pane) and desktop (~920 px form
  max-width) stay 2-col. Type-hint applies `overflow-wrap:
anywhere` to break long monospace strings cleanly when 2-col
  is active. Substrate consumed by all five form-row surfaces
  (story-settings, app-settings, world, plot, vault calendars).
- **Selects on phone** route per the
  [`patterns/forms.md → Select primitive`](../../patterns/forms.md#select-primitive)
  cascade: dropdown render mode opens via Sheet (short) for flat
  options (most enum selects on this surface), Sheet (medium) for
  the model picker dropdown per
  [`mobile/layout.md → Surface bindings`](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces).
  Segment mode unchanged (e.g., `[active|archived]` library status
  segment on the About tab).
- **Definitional-change confirmations** stay Modal at every tier
  per the layout binding table.
- **Genre / tone preset+prose hybrid rows keep one line at every
  width.** The label input takes the input column's width and the preset
  browser's button ends the line, as in the wizard. The prose textarea
  underneath always takes full input-column width.
- **Accent color picker** wraps on narrow tiers as part of the
  [ColorPicker primitive](../../patterns/color-picker.md)'s own
  responsive contract — `(none)` swatch plus seven curated
  swatches plus the `+ custom` chip flow horizontally via
  `flex-wrap`, with the `+ custom` overlay routing to Sheet at
  narrow tiers per the picker's overlay rules.
- **Chapter token threshold uses a chip-row preset+custom
  hybrid** (Short / Balanced / Long / Custom…) — `.chip-row`
  with `.add-chip` cells, wrapping naturally at narrow tiers.
  The numeric input is always visible beside them; a preset chip
  sets it, and `Custom…` reads selected when the value matches no
  preset. Pattern is shared with App Settings's matching threshold
  control. Sits outside Select's three render modes (segment /
  dropdown / radio) because preset-plus-numeric isn't pure
  cardinality — per
  [`forms.md → Select primitive`](../../patterns/forms.md#select-primitive)'s
  preset+custom note.
- **Diagnostics row** in the Advanced tab holds one button,
  `View raw settings JSON`, left-aligned under the stacked-row rule.
- **Save bar on phone** sits at the bottom edge of the dirty tab's
  own route, as the desktop bar sits inside the detail pane per
  [`patterns/save-sessions.md`](../../patterns/save-sessions.md#save-bar--the-visible-ui);
  back to the tab list while dirty raises the navigate-away guard, so
  the list state never shows a bar. The bar stays above the soft
  keyboard per
  [`mobile/touch.md → Save bar on phone`](../../foundations/mobile/touch.md#save-bar-on-phone),
  with the panes compressing to make room, so a field edit is
  committable without dismissing the keyboard first. Navigate-away
  guard stays active throughout including during keyboard-open.
- **Stack-aware Return.** The chrome `←`, Android `BackHandler`,
  and iOS swipe-back all bind to stack-aware Return per
  [`mobile/navigation.md → Stack-aware Return`](../../foundations/mobile/navigation.md#stack-aware-return-on-mobile).
  List ↔ detail navigation is a sub-stack within the Story
  Settings surface; back from detail routes to list, not to the
  prior in-story surface (reader / world / plot). Dirty-state
  navigate-away guard fires before the back action.
- **Phone landscape** (~700–900 px) lands in tablet tier per the
  [responsive contract](../../foundations/mobile/responsive.md);
  rail + content remains side-by-side, cramped vertically. Form
  container width is ~500-700 px after the rail; the
  stacked-on-narrow-container rule keys on that container width
  rather than the tier classification, so most landscape phone
  detail panes still stack form rows naturally.

## Screen-specific open questions

- **Cover upload**: drag-drop + pick-from-assets. Detailed UX (crop,
  aspect enforcement) deferred.
- **Advanced tab depth**: currently shows identifiers, the current
  branch's line and the raw-settings view. Likely grows over time
  (debug flags, retry counts, cache stats).
