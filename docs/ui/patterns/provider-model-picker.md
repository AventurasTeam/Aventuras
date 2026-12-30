# ProviderModelPicker

Searchable, grouped, rich-row picker for setting a
`modelRef: {providerId, modelId}` composite. Composes
[`SearchableOverlayList`](./searchable-overlay-list.md) in
`searchPlacement: 'in-overlay'` mode — the substrate provides
per-tier popover/Sheet dispatch, type-to-filter, virtualization, and
keyboard nav. This pattern owns its grouped source, rich row layout
(capability icons, favorite toggle), composite commit shape, and
sticky-footer custom-add composer.

Sister patterns:
[`forms.md → Input primitive`](./forms.md#input-primitive) (search
bar), [`overlays.md`](./overlays.md) (Popover/Sheet substrate),
[`toolbar.md`](./toolbar.md) (search-bar adornment convention),
[`chips.md`](./chips.md) (warning-tone Tag for broken states), and
[`icon-actions.md`](./icon-actions.md) (favorite-toggle visibility
shaped like inline row actions).

Used by:

- [App Settings · Profiles → Narrative profile](../screens/app-settings/app-settings.md#narrative-profile-always-present)
- [App Settings · Profiles → Agent profiles](../screens/app-settings/app-settings.md#agent-profiles)
- [Story Settings · Models tab](../screens/story-settings/story-settings.md#models-tab--overrides-only),
  through the [model settings form](./model-settings.md)

## API

```ts
type ModelRef = { providerId: string; modelId: string }

type Capabilities = {
  reasoning?: boolean
  structured?: boolean
  // additional v1 capability flags as defined
}

type ModelEntry = {
  id: string // modelId
  capabilities?: Capabilities // merged: detected flags under the provider's overrides; absent = no data
  offered?: false // false = kept for the trigger, listed nowhere; absent = offered
}

type ProviderSource = {
  id: string // providerId
  name: string // user-facing label (e.g. 'Anthropic (work)')
  models: ModelEntry[] // ordered as the provider returned them
  hasFetchedList: boolean // false = no catalog fetch stored a list: nothing reads as missing
  notOfferedIds?: string[] // favorite ids the catalog dropped whose override says embedding: skipped; never in models
}

type ProviderModelPickerProps = {
  value: ModelRef | null // controlled; null shows placeholder
  onChange: (next: ModelRef) => void // fires on commit + close
  placeholder?: string // trigger copy when value is null; default 'Pick a model'

  providers: ProviderSource[] // grouped source data, in display order
  favorites: ModelRef[] // cross-provider favorites
  onFavoriteToggle: (ref: ModelRef) => void

  onAddCustom: (ref: ModelRef) => void
  onRefreshProvider?: (providerId: string) => Promise<void> // section ↻; omitted = hidden; re-anchors once it settles; a rejection is logged

  capabilityKeywords: Record<string, keyof Capabilities>
  // i18n-sourced map: localized keyword → capability flag.
  // Picker matches typed search against keys exactly (whole-token).

  disabled?: boolean
  disabledReason?: string // web title-tooltip, parity with Input / Autocomplete
  'aria-invalid'?: boolean | 'true' | 'false'

  className?: string
}
```

Fully controlled — no internal selection state. Same convention as
Select and Autocomplete.

## Anatomy

Three surfaces: a **Trigger** button at the consumer site, an
**Open surface** (anchored popover on desktop/tablet, bottom Sheet
on phone) carrying search + Favorites + grouped provider sections,
and a **Footer composer** for custom-add.

### Trigger

```
┌─ model ───────── claude-sonnet-4-7 🧠⚙  ▾ ┐
└───────────────────────────────────────────┘
```

Single form-control row inside the consumer's field list.

- **`modelId`** — left-aligned. Truncated mid-string with ellipsis
  if it exceeds available width.
- **Capability icons** — right-aligned in a fixed column. Glyph
  vocabulary: `🧠` reasoning, `⚙` structured output. Only icons for
  capabilities the selected model actually carries; unavailable
  capability data → blank column.
- **Chevron** — `▾` at the rightmost edge.

Provider context is **not** in the trigger — the open picker's
section headers carry it. Keeps the trigger compact; provider
visible the moment the picker opens. When multiple instances of the
same provider type both serve the same `modelId` (e.g. Anthropic
(work) + Anthropic (personal)), the trigger shows the same `modelId`
either way; the open section context disambiguates which instance
was picked.

**Broken-config variants.** Mirror the per-profile error vocabulary
at
[`app-settings.md → Per-profile error states`](../screens/app-settings/app-settings.md#per-profile-error-states):

- **Provider missing** (`modelRef.providerId` references a deleted
  provider). Trigger renders as a warning-tone Tag: `⚠ Provider
missing`. Click still opens the picker at the top of the list (no
  broken row to anchor; `initialScrollRowId` omitted, showing
  Favorites if any, then the first existing provider).
- **Model not in catalog** (provider exists, model id not in its
  fetched list). Only a provider with a fetched list can mark it;
  without one its models show as plain values
  ([`data-model.md → App settings storage`](../../data-model.md#app-settings-storage)).
  Trigger renders `⚠ <modelId>` with warning Tag
  wrapping the id. Click opens the picker scrolled to that
  provider's section by anchoring `initialScrollRowId` on its first
  offered model row (opening at the top if that provider currently
  offers none). All other providers remain visible — never filtered,
  preserving
  [`searchable-overlay-list.md`](./searchable-overlay-list.md#filter-keyboard-focus--lifecycle)'s
  empty-query-on-open rule so the user can pick a replacement from
  any provider without clearing a filter.

The trigger doesn't carry its own retry / refresh affordance —
those live in App Settings · Providers. The trigger's job: show
the broken state and route to fix.

**Disabled state.** Uniform per
[`principles.md → Edit restrictions during in-flight generation`](../principles.md#edit-restrictions-during-in-flight-generation).
Trigger shows current value (no chevron animation, no hover state),
can't open. Matches Input's edit-restriction treatment. If `disabled`
turns true while the picker is open (a pipeline begins), the picker
closes itself through the substrate's normal dismiss, so focus and the
phone Sheet settle as on any close, and the value stays. On web focus
goes to the picker's own wrapper, since the trigger it would return to
is disabled. Hosts pass `disabled` as for the closed state; set false
again, the trigger opens as before.

### Open surface — desktop / tablet (anchored popover, ~320–360 px)

```
┌────────────────────────────────────────────┐
│ 🔍  Search models…                       × │ ← sticky search bar
├────────────────────────────────────────────┤
│ ⭐ Favorites                               │
│ ⭐ claude-sonnet-4-7   [Anthropic] 🧠⚙ ✓   │
│ ⭐ gpt-5               [OpenAI]    🧠⚙     │
├────────────────────────────────────────────┤
│ Anthropic                       (4)    ↻  │ ← sticky section header
│ ☆  claude-opus-4-7                 🧠⚙     │
│ ⭐ claude-sonnet-4-7               🧠⚙ ✓   │ ← the chosen model
│ ☆  claude-sonnet-4-6               🧠⚙     │
│ ☆  claude-haiku-4-5                🧠      │
├────────────────────────────────────────────┤
│ OpenAI                          (3)    ↻  │
│ ⭐ gpt-5                           🧠⚙     │
│ ☆  gpt-5-mini                        ⚙     │
│ ☆  gpt-4o-mini                       ⚙     │
├────────────────────────────────────────────┤
│ + Add custom model…                        │ ← sticky footer
└────────────────────────────────────────────┘
```

### Open surface — phone (bottom Sheet, ~95vh)

```
┌────────────────────────────────────────────┐
│ ━━━                                        │ ← drag handle
│ Pick a model                            ×  │ ← Sheet header
├────────────────────────────────────────────┤
│ 🔍  Search models…                       × │ ← sticky search bar
├────────────────────────────────────────────┤
│ (same content, full-width)                 │
├────────────────────────────────────────────┤
│ + Add custom model…                        │ ← sticky footer
└────────────────────────────────────────────┘
```

### Search bar

The search input is provided by
[`SearchableOverlayList`](./searchable-overlay-list.md) — sticky at
the top of the scroll region, `🔍` and `×`-clear adornments,
placeholder `Search models…`, autofocused on open. Not pre-filled
from the current selection: opening shows the full list with the
current selection scroll-anchored mid-viewport via the substrate's
`initialScrollRowId`. The anchor is the selection's provider-section
row, not its Favorites-strip twin — the strip already sits at the
top, so only the provider row moves anything. A selection with no row
of its own there (a model the list doesn't offer, or one its
provider's list doesn't hold) anchors on that provider's first offered
row instead; with none, the list opens at the top.

### Sections + rows

Provider sections are grouped in the order
`app_settings.providers[]` declares (the same order App Settings ·
Providers renders). Each section header carries `(N)` for
visible-row count (= total when unfiltered, matching count when
filtered) and, when the host passes `onRefreshProvider`, a `↻` button
named `Refresh <provider>`. The Favorites header has neither.

**Section refresh `↻`.** Re-runs the provider's `/models` fetch
through its catalog writer, which stores the list in App Settings at
once, as the provider card's refresh does
([`app-settings.md → Model fetching strategy`](../screens/app-settings/app-settings.md#model-fetching-strategy)).
While that provider's refresh runs the button stays focusable but busy
(`aria-busy`, dimmed) and a second press does nothing; disabling it
would drop web focus. Once the refresh settles, the list scrolls that
section's header to the top (explicit user action; mild context loss
acceptable); a section with no visible row by then, filtered out or
emptied by the refresh, leaves the list where it is. A direct button,
not a menu: the header holds one action, and a menu would open a
Popover inside the picker's own Popover or phone Sheet. Each `↻` is a
focus stop inside the overlay's trap. A pressed `↻` keeps focus
through its refresh while its section stays; a refresh or filter that
takes the section away returns focus to the search input, as the
substrate's
[`scrollRequest`](./searchable-overlay-list.md#filter-keyboard-focus--lifecycle)
rule says.

Custom-add lives in the sticky footer (below), not the header.

**Each model row** left-to-right:

1. **Favorite toggle** — `☆` (empty) / `⭐` (filled) leading the row.
   Its own click target; leading position gives the row a consistent
   action zone independent of selection state.
2. **`modelId`** — primary identifier, monospace-affordable, flexes
   to fill and truncates on overflow.
3. **Capability icons** — `🧠⚙` trailing-aligned in a reserved-width
   column so rows align even when a model has no capability data.
   The flags are the merged ones: what the catalog detected, with the
   user's overrides from App Settings · Providers over them, so an
   override of `false` hides a detected icon and a custom id the user
   flagged shows its icons.

The currently-selected row ends in a check via the substrate's
`selectedRowIds` prop (see
[`searchable-overlay-list.md → Filter, keyboard, focus & lifecycle`](./searchable-overlay-list.md#filter-keyboard-focus--lifecycle)).
It stands trailing, after the capability icons, so the leading position
stays the favorite toggle's. When the same model surfaces in both the
Favorites strip and its provider section, both mirrors carry it.

**Embedding models aren't offered.** Every host of the picker fills a
generation slot, so a model whose resolved `embedding` capability is
`true` — read through the provider's capability overrides, the same
rule that files it under Embedding models in
[`app-settings.md → Models — split by capability`](../screens/app-settings/app-settings.md#models--split-by-capability)
— comes in marked `offered: false`. The provider sections, the
Favorites section and search list no such row, and a favorite naming
one is skipped rather than drawn as broken. The trigger still reads
every entry, so a profile or override already stored on one shows it
as its value, not as broken. An id typed in the custom-add composer is
the user's explicit pick and goes through. An `embedding: false`
override brings a misfiled model back, as it moves the row to Text models in
App Settings.

**Row click semantics.**

- Click on the row body → commit and close. Idempotent: clicking
  the currently-selected row fires `onChange` with the same value
  and closes the surface. Standard Select idiom; avoids the "click
  current to dismiss" trap.
- Click on the favorite toggle → toggle favorite state; picker
  stays open. Propagates to the Favorites pinned section without
  delay.

### Favorites pinned section

Cross-provider strip at the top, rendered only when at least one
favorite exists. Each row carries a `[Provider]` Tag on the right,
between the `modelId` and the capability column, so the user can tell
which provider the favorite lives on (two providers can share the same
`modelId`).

**Broken favorite — model removed from provider catalog.** Only on a
provider with a fetched list, as for the trigger. Row
renders with warning-tone `⚠` indicator at the left and the same
warning Tag treatment the trigger uses. Click still commits
(consumer's profile-level error state then surfaces the broken
reference). User favorited intentionally; hiding loses information.

Surfacing is **deliberately picker-open-only**, both v1 and post-v1.
If the broken favorite is also the active assignment (per
[`app-settings.md → Per-profile error states`](../screens/app-settings/app-settings.md#per-profile-error-states)),
its profile's card shows the error, and the story list's
profile-errors banner counts it
([`banners.md`](./banners.md#variants)). A standalone broken favorite — favorited but not assigned
anywhere — is informational only; the user notices when they
reach for it. No push-surface needed.

**Toggle propagation.** Toggling favorite in either the Favorites
pinned section OR its source-section mirror flips the same data
point. Both rows reflect instantly.

### Sticky footer — custom-add composer

```
Rest state:
┌────────────────────────────────────────────┐
│ + Add custom model…                        │
└────────────────────────────────────────────┘

Clicked:
┌────────────────────────────────────────────┐
│ Add custom model                           │
│ [ gpt-4o-experimental                    ] │
│ Under: [ Anthropic                     ▾ ] │
│            Cancel  [ Add ]                 │
└────────────────────────────────────────────┘
```

Pinned at the bottom of the open surface; always one click away
regardless of scroll position.

- **`modelId` input** — text field. Pre-fills from the search bar's
  typed value on first open in a session (so a user who typed a
  miss can fall through to footer-click with the id already
  populated). Subsequent composer opens in the same session don't
  re-prefill — avoids state leakage.
- **`Under:` selector** — provider picker rendered as an inline
  expandable dropdown: a trigger button (`Under: <Provider> ▾`) that
  expands a panel directly below within the composer when tapped, no
  Portal and no overlay. The panel caps at ~5 rows with internal
  scroll so a long provider list can't push the Cancel / Add row
  off-screen. On native the list and the keyboard never stand
  together, which would cover the models and that row: opening the
  list sends the keyboard away, and a keyboard coming back closes the
  list. The standard project `Select` is **not** used here —
  on phone its Sheet would nest inside the picker's own Sheet (banned
  by [`overlays.md`](./overlays.md)) and would land behind the
  Input's keyboard regardless. Default: current selection's provider
  if any, otherwise the provider pointed to by
  `app_settings.default_provider_id`. No auto-detection from
  modelId pattern — explicit pick only.
- **`Cancel`** — return to rest state; discard typed input.
- **`Add`** — fires `onAddCustom(newRef)`; host stores the new
  entry (extending `providers[].customModelIds` — see
  [data-model edit](../../data-model.md#app-settings-storage));
  picker re-renders with updated `providers` and the host's
  `onChange` selects the new row.

**Cross-tier behavior.** Identical on every tier: the inline
expandable `Under:` (above) means the composer never opens a nested
overlay. The desktop and phone surfaces differ only in the host
overlay (Popover vs Sheet) the composer rides inside of.

## Search behavior

**Filter scope.** Case-insensitive substring match against:

- `modelId` (typing `sonnet` matches `claude-sonnet-4-7`,
  `anthropic/claude-sonnet-4-7`).
- `providerName` (typing `anth` collapses to Anthropic-namespaced
  rows; also catches OpenRouter rows via `modelId` substring on
  `anthropic/...`).
- **Capability keywords** as discrete whole-token matches — only
  when the typed value equals a known keyword (`reasoning`,
  `structured`, etc., sourced from `capabilityKeywords` prop). Not
  substring; typing `r` doesn't match every reasoning model.

**Capability keywords are i18n-sourced** via the
`capabilityKeywords` prop. Consumer threads localized strings in;
the picker doesn't ship English-string defaults at the primitive
level. Storybook fixtures show English defaults for demonstration.

**Section collapse.**

- Under a filter, sections with zero matching rows hide entirely.
- With no filter, a provider with no models (nothing fetched, no
  custom ids) still draws its header, `(0)` and `↻`, over a muted
  `No models fetched` line: a refresh is what it needs. A provider
  whose models are all unoffered stays hidden.
- Section header `(count)` rerenders to matching-row count.
- Favorites pinned section hides when no favourite matches.

**No-results state.** Filter matches nothing:

- Scroll region shows a single muted-tone empty row:
  `No models match "<typed>"`.
- Sticky footer stays — `+ Add custom model…` is the obvious next
  step, composer's `modelId` field pre-populates from the typed
  value.

**Out of scope.**

- Fuzzy / typo-tolerant matching (substring suffices for v1).
- Capability-filter chips at the top of the open surface.
- Recently-picked elevation (different signal from favorites).

## Edge states

**No providers configured.** Empty-state nudge in the body:

```
┌────────────────────────────────────────────┐
│ 🔍  Search models…                         │
├────────────────────────────────────────────┤
│   No providers configured.                 │
│   Add one in App Settings → Providers      │
│   [+ Add provider]                         │
├────────────────────────────────────────────┤
│ + Add custom model…                        │
└────────────────────────────────────────────┘
```

- Deep-link route to App Settings · Providers, same handling the
  story list's `AI not configured` banner uses.
- Sticky footer stays. Clicking surfaces a single composer error
  (`No providers configured — add one first`) with the same
  deep-link. No commit possible.
- Mostly theoretical;
  [`onboarding.md`](../screens/onboarding/onboarding.md) seeds at
  least one provider on first launch. Specified for edge flows that
  delete to zero.

**Single provider configured.** Picker still renders the grouped
layout — one section header, one provider. No special collapsed-flat
mode. Composer's `Under:` auto-selects the single provider; chooser
becomes a static label.

**Capability data unavailable.** Mirrors the
[`model-settings.md → Fields`](./model-settings.md#fields) reasoning
control's conditional rule: capability column stays blank (no `?`, no grey
placeholder). No `unavailable` glyph in rows — too noisy at scale.

**Custom-added models.** Render as ordinary rows inside the
assigned provider's section. No "custom" badge — the user typed it;
flagging adds noise without resolving real ambiguity. The capability
column shows what the user set on the id in App Settings · Providers,
blank otherwise.

## Per-tier dispatch

Per-tier overlay dispatch — an anchored popover on desktop/tablet
(~320–360 px wide), a bottom Sheet on phone (`sheetSize: 'tall'`,
drag-to-dismiss) — is provided by
[`SearchableOverlayList`](./searchable-overlay-list.md). Sheet
keyboard handling, focus management, and the Sheet/Popover ARIA
contract follow the substrate and [`overlays.md`](./overlays.md).

## Keyboard

Trigger, search-input filtering, `↓`/`↑` highlight navigation,
`Enter` to commit the highlighted row, and `Esc` (clear-then-close,
via `escClearsQueryFirst: true`) follow
[`SearchableOverlayList`](./searchable-overlay-list.md).
Picker-specific: the footer composer, when open, Tabs through the
`modelId` input → `Under:` dropdown → Cancel → Add; Enter inside
`modelId` is Add (when both fields are valid); Esc is Cancel, which
leaves the picker open and focuses the button that opened the form.

## Storybook

Stories cover:

- **default** — fully populated, multiple providers, mixed
  capability data, some favorites.
- **single-provider** — only one provider configured.
- **no-providers** — empty-state nudge.
- **broken-trigger — provider-missing** — trigger renders warning
  Tag, click opens at the top of the list.
- **broken-trigger — model-not-in-catalog** — trigger renders model
  warning, click opens scrolled to that provider's first offered row
  (unfiltered; use a non-first provider in the play test so the
  scroll anchor is exercised).
- **broken-favorite** — favorite row's model id no longer in the
  provider's catalog; row renders with warning indicator.
- **filter — substring** — typed `sonnet` filters and recounts
  sections.
- **filter — capability-keyword** — typed `reasoning` (or localized
  equivalent via `capabilityKeywords` prop) filters to reasoning
  models.
- **filter — no-results** — typed value matches nothing; footer
  pre-fills composer.
- **footer composer** — open / typing / provider-selection /
  cancel / add lifecycle.
- **virtualization** — provider with 200+ models (router-type
  scenario); scroll smooth, sticky headers behave.
- **disabled** — uniform disabled treatment with `disabledReason`
  surfacing as web title-tooltip; `disabled` turning true while open
  closes the list with the value unchanged and focus on the picker,
  and the trigger can't reopen it until set false.
- **section refresh** — `(N)` follows a filter; `↻` calls
  `onRefreshProvider` with its provider and the list re-anchors to
  that section's top once it settles; no `↻` without the prop; a
  section filtered away by then leaves the list where it is, with
  focus back on the search; a pressed `↻` keeps focus as the rows
  above its section shift; a refresh that rejects is logged and
  releases the `↻`.
- **embedding models not offered** — a model whose merged
  capabilities say embedding has no row in its section, in Favorites
  or under a search; a value naming it shows plain; a typed custom add
  of its id commits.

Belongs in the same `Patterns/Form controls/` Storybook tree as
Select and Autocomplete.
