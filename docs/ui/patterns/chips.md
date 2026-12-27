# Chip + Tag patterns

Two sibling primitives split along the visual fundamental of corner
radius:

- **Chip** — square (small radius). Toggleable filters, state
  indicators, multi-toggle selectors.
- **Tag** — pill (full radius). Labeled content (tags, entity
  refs, add-affordance).

Both reshape from the rn-reusables `badge` baseline. The
baseline's `default / secondary / destructive / outline` variant
enum mixed visual fundamentals with purpose; this split drops it
in favor of two purpose-shaped primitives that each carry a tight
prop set.

Sister patterns: [`forms.md → Select primitive`](./forms.md#select-primitive)
(when picking one option from a small set rather than toggling
multiple filters — World panel's kind selector, Plot's mode toggle,
etc.). Chip is for filter toggles (multi-toggle, often with `All`
default); Select is for single-choice selectors.

Used by:

- [Story List](../screens/story-list/story-list.md) — filter chips
  (after wireframe reframe — see Followups below); status badges on
  story cards (`Draft`, `Archived`) via the
  [StoryCard pattern](./story-card.md#status-badges-chip-primitives).
- [World panel](../screens/world/world.md) — state filter (Chip);
  entity tags (Tag); inline entity refs (Tag, soft tone).
- [Plot panel](../screens/plot/plot.md) — threads + happenings
  state filters (Chip); entity tags (Tag).
- [Reader](../screens/reader-composer/reader-composer.md) — Browse
  rail filters (Chip); top-bar strip chips (`BrowseChip`,
  `ChapterChip`, `BranchChip`) share Chip's density-aware hit-slop
  helper.
- [Story Settings](../screens/story-settings/story-settings.md) — story tags (Tag).
- [Vault calendars](../screens/vault/calendars/calendars.md) —
  filter chips (after wireframe reframe).
- [App Settings](../screens/app-settings/app-settings.md) — warning-toned
  Tag as broken-reference indicator on Profiles / Default
  models / Agents (Assignments) rows when the row's provider /
  profile reference is dangling per the
  [deletion-semantics design](../../data-model.md#app-settings-storage).
- [Diagnostics Hub · Logs tab — Level filter chips](../screens/diagnostics/diagnostics.md#filters--toolbar-composition) —
  three severity-coded Chips (`warn` warning, `error` danger, `debug`
  neutral) in the Toolbar.FilterChips slot.
- [Diagnostics Hub · Logs tab — Turn Tag chip](../screens/diagnostics/diagnostics.md#turn-tag-chip) —
  accent-toned removable Tag (`Turn: tr_a3kf ×`) surfacing the
  cross-tab-arrived `actionId` filter. First consumer of the
  Tag's `removable` slot on a filter row (vs the tag-input
  TagInput composition which also uses removable Tags inside the
  input surface).
- [Diagnostics Hub · Call log tab — State filter chips + Turn
  Tag chip](../screens/diagnostics/diagnostics.md#filters-call-log) —
  three severity-coded State Chips (`in-flight` neutral,
  `completed` success, `failed` danger) in Toolbar.FilterChips
  slot; accent-toned removable Turn Tag chip on cross-tab arrival.
- [Diagnostics Hub · Delta log tab — Turn Tag chip](../screens/diagnostics/diagnostics.md#cross-tab-nav-delta-log) —
  accent-toned removable Turn Tag chip on cross-tab arrival.
  Same shape as the Logs/Call log Tag chip; no State chips on
  Delta log (no severity dimension).
- [Diagnostics Hub rows](../screens/diagnostics/diagnostics.md#row-state-aware-visual-tab-3) —
  static toned Chips: a call's status (its code in the bucket's tone,
  or `ERR`), a log's level, and the info-toned run id.
- [Diagnostics Hub · Per-turn inspector — Outcome filter chips](../screens/diagnostics/diagnostics.md#list-pane-filter-per-turn-inspector) —
  three severity-coded Chips (`completed` success, `aborted` warn,
  `failed` danger) in the list pane's filter row. First consumer
  with outcome semantics rather than HTTP / log-level severity.
  Also: the [detail-pane context header](../screens/diagnostics/diagnostics.md#detail-pane-context-header-per-turn-inspector)
  uses an outcome-coded [Tag](#tag--pill-labeled-content) (same
  three tones) as the per-turn outcome badge.
- [Memory probe](../screens/memory-probe/memory-probe.md) — filter
  chips in the capture list's filter row and above each score table, and
  two static [Tags](#tag--pill-labeled-content), an info-toned one for a
  deep capture and `Not in the story now`, each on the card and in the
  opened header.

## Chip — square, toggleable

```tsx
<Chip>label</Chip>                                  // static, read-only
<Chip selected={true} onPress={...}>Active</Chip>   // selected
<Chip selected={false} onPress={...}>Staged</Chip>  // unselected
```

API:

- `selected?: boolean` — when true, a neutral chip inverts to filled (`bg-fg-primary` + `text-bg-base`) and a colour tone fills in its own colour (`tone` below); when false, outline + muted text. Default false.
- `onPress?: () => void` — optional. Without it, the chip renders as a static visual indicator (no `role`, no hover styling).
- When `onPress` is present, sets `role="button"` + `aria-pressed={selected}`.
- `disabled?: boolean` — `opacity-50`, no hover, no press.
- `tone?: 'neutral' | 'success' | 'info' | 'warning' | 'danger'` — default `neutral`, the look described here, in every state. A colour tone fills with its token and its `-fg` pair (`bg-success border-success text-success-fg`, and so on, as [Tag's filled tones](#tag--tone-vocabulary) do) when the chip is `selected` or static (no `onPress`). An unselected interactive chip keeps the default outline in every tone, so a filter row shows on and off before it shows colour. `info` fills here with its `--info` and `--info-fg` pair, authored the same way; Tag's own `info` is an outline. Severity-coded chips use it: the Diagnostics Hub's State and Level filters, the Call log's status codes and the inspector's outcome chips.

Visual contract:

- `border-radius: var(--radius-sm)` (4px).
- `h-control-xs px-row-x-sm`, `text-xs font-medium` (height contract — see [Height](#height) below).
- Default (unselected): `border border-border-strong text-fg-muted bg-bg-base`.
- Neutral, selected: `bg-fg-primary text-bg-base border-fg-primary`.
- Toned, selected or static: `bg-<tone> border-<tone>`, the label `text-<tone>-fg`. Hover (web, when interactive) dims to `opacity-90`, as a selected neutral chip does.
- Hover (web, when interactive): `text-fg-primary` on unselected.
- Focus-visible (web): standard `--focus-ring` slot.

**The tap floor gates on interactivity.** Interactive Chip (with
`onPress`) — and the reader strip chips (`BrowseChip`, `ChapterChip`,
`BranchChip`) that share its hit-slop helper — reach the phone floor
in
[touch.md → Touch-target floor](../foundations/mobile/touch.md#touch-target-floor-on-phone)
through density-aware `hitSlop` (`useDensity()`), not height:
`h-control-xs` is 36 px at `regular` (4 px uniform slop makes 44 px)
and 32 px at `compact` (`{ top: 6, bottom: 6, left: 4, right: 4 }`
makes 44 px vertically) — the same visible-plus-slop rule
`IconAction` follows, which
[`spacing.md → Tap-target on native`](../foundations/spacing.md#tap-target-on-native)
allows for affordances at `--control-h-xs`. Keeping horizontal slop at
4 px across densities stays inside half of a `gap-2` chip row, so
neighbouring chips' targets never overlap. Non-interactive Chip (no
`onPress`) gets no slop — display-only sizing, no touch-floor
inflation. A `Draft` badge on a
[Story Card](./story-card.md#status-badges-chip-primitives) doesn't
need a 44 px tap target.

## Height

Chip is fixed at `h-control-xs`. The "dense chrome control" tier in
[`spacing.md → Component-internal sizing tokens`](../foundations/spacing.md#component-internal-sizing-tokens--density-aware)
was written for this role. No `size` prop; the height is invariant
across consumers.

**Why fixed, not a size variant.** Consumers wanting a larger
interactive pill reach for Button (which carries `sm` / `md` / `lg`
size variants — see the
[primitive height inventory](../foundations/spacing.md#primitive-height-inventory));
consumers wanting a smaller labeled pill reach for
[Tag](#tag--pill-labeled-content) (content-sized, not part of the
control-h system). Chip occupies one slot in the taxonomy and that
slot is dense-chrome at xs.

**Applies to interactive and static Chip alike.** Both
`<Chip>label</Chip>` (static badge — Story Card status badges,
Calendar Picker type labels) and `<Chip selected onPress={…}>`
(interactive filter affordance — Toolbar filter chips,
CollisionResolveDialog selection chips) render at the same fixed
height. The invariant doesn't depend on interactivity.

**Tag is excluded by design.** Tag's height is content-driven (text,
horizontal padding, border); the control-h system doesn't apply.
Chip is a chrome control with fixed height; Tag is a labeled
content shape with emergent height. Picking between them is a
shape decision, not a sizing one.

**Chrome-row composition.** When a Chip cluster sits in a Toolbar
secondary chrome row alongside Sort or other height-uniform
controls, the cluster mutually aligns at xs per the
[Toolbar height contract](./toolbar.md#height-contract--primary-input-vs-secondary-chrome-cluster).

## Tag — pill, labeled content

```tsx
<Tag>tag-name</Tag>                                  // static label
<Tag removable onRemove={...}>removable-tag</Tag>    // with × button
<Tag tone="soft">@kael</Tag>                         // entity-ref soft fill
<Tag dashed onPress={addTag}>+ tag</Tag>             // add affordance
<Tag onPress={...}>clickable</Tag>                   // clickable label
```

API (all orthogonal):

- `removable?: boolean` + `onRemove?: () => void` — renders inline × button after the label. The × is its own touch target (44px floor on phone per [`touch.md`](../foundations/mobile/touch.md)).
- `tone?: 'default' | 'soft' | 'info' | 'success' | 'warning' | 'danger' | 'accent' | 'recently-classified'` — see [tone vocabulary](#tag--tone-vocabulary) below.
- `leading?: React.ReactNode` — optional element rendered before the label, separated by the existing `gap-1`. Stays inside the `TextClassContext` so child text colors continue to cascade. Used by [`GenerationStatusPill`](./generation-status-pill.md) to inject a Spinner during active phases.
- `dashed?: boolean` — solid border → dashed border. Used for **standalone add-affordance** in pre-existing chip rows ("+ relationship" on entity panes, quick-add UI in chip-only contexts). **Not** the right shape for tag-field entry — that pattern lives in [`forms.md → TagInput pattern`](./forms.md#taginput-pattern), which composes Tag + Input into a single tokenized-input surface. Mutually-exclusive with `removable` in practice (add vs. remove are different use cases).
- `onPress?: () => void` — optional. Sets `role="button"` when present, and pads the tap target with `hitSlop` toward the 44px phone floor. That holds on paper only: RN Web ignores `hitSlop`, and Android clips it at the parent's bounds.
- `accessibilityLabel?: string` — the accessible name for a pressable Tag whose visible text doesn't say what it does (a glyph and a count). Ignored without `onPress`.
- `disabled?: boolean` — `opacity-50`.

Visual contract:

- `border-radius: var(--radius-full)` (9999px).
- `px-2.5 py-0.5`, `text-xs` (no `font-medium`; tags are content, not chrome). **Fixed, not density-scaled** — the `--row-px-*` / `--row-py-*` pair converges on a single step at regular and comfortable (8×8, 10×10), and equal padding on a `rounded-full` shape reads as a square with rounded ends rather than a pill. Tag is excluded from density coupling for the same reason it's excluded from the control-h system: it's content, and the × and a pressable body carry their own touch targets.
- All tones use the same geometry — only color tokens differ. No tone changes padding or radius.
- Dashed: `border-dashed`.
- Removable × button: small, a separate Pressable for a dedicated touch target. On `default`, `soft` and `info` it is `text-fg-muted`, hover (web) `text-fg-primary`. On a filled tone (`success`, `warning`, `danger`, `accent`, `recently-classified`) it takes the tone's label colour, and press and hover (web) dim it to `opacity-90` with no colour change: muted on a fill is near invisible. Its focus ring (web) takes the label colour there too, per [`color.md → Focus`](../foundations/color.md#focus).

### Tag — tone vocabulary

| Tone                  | Tokens                                                     | Row + chrome uses                                                                                                                                  |
| --------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default`             | `border-border-strong text-fg-muted bg-bg-base`            | active entity row, Active thread, neutral                                                                                                          |
| `soft`                | `border-border-strong text-fg-muted bg-bg-raised`          | inline entity refs, tag chips                                                                                                                      |
| `info`                | `border-info text-info bg-bg-base`                         | a deep capture's mark in the memory probe                                                                                                          |
| `success`             | `border-success bg-success text-success-fg`                | staged entity, Resolved thread                                                                                                                     |
| `warning`             | `border-warning bg-warning text-warning-fg`                | retired entity, Pending thread, **status-pill error**                                                                                              |
| `danger`              | `border-danger bg-danger text-danger-fg`                   | Failed thread                                                                                                                                      |
| `accent`              | `border-accent bg-accent text-accent-fg`                   | status-pill **active phase** (paired with `leading`), entity lead badge (paired with a `Star` leading)                                             |
| `recently-classified` | `bg-recently-classified-bg` fill + `text-fg-primary` label | recently-classified badge, full strength in both tiers ([`color.md → Recently-classified slot`](../foundations/color.md#recently-classified-slot)) |

The semantic tones (`success` / `warning` / `danger` / `accent`) are filled: the tone token as background and border, its `-fg` pair as the label. A 12% tint carrying tone-colored `text-xs` reads softer but falls below 4.5:1 in the light themes, while each `-fg` pair is authored against its own tone to clear that bar. catppuccin-latte's `success` and `warning` pairs don't yet. `info` is the exception, an outline with no fill: on a card that is itself a button, a filled mark reads as a second one. Its label takes `--info-text`, which clears 4.5:1 on every surface ([`color.md → Text-on-background`](../foundations/color.md#text-on-background)). The active gen pill pairs `tone="accent"` with `leading={<Spinner size="sm" />}`; the error pill uses `tone="warning"` with no leading.

## Implementation

Each primitive lives in its own file (`components/ui/chip.tsx`,
`components/ui/tag.tsx`). The Badge baseline file gets repurposed
into Chip; Tag is a fresh sibling. No shared base component —
duplication of the small visual contract is cheaper than
abstracting the divergent prop shapes.

Both wrap a `Pressable` when interactive (`onPress` or
`onRemove` present), `View` when static. Both honor `disabled`
uniformly.

## Storybook

`Primitives/Chip` — basic / selected toggle / disabled / static
indicator / 5-option filter row / tones (filled when selected or
static, outlined when off) / ThemeMatrix / tones ThemeMatrix.

`Primitives/Tag` — basic / removable / soft tone / dashed (add) /
disabled / clickable / mixed-row (multiple tags wrapping with
flex-wrap).

## Followups

- **Wireframe reframe — pill → square on filter chips.** Two
  surfaces drifted to pill in their wireframes when they should
  match the Chip square shape: story-list and vault calendars.
  Cosmetic consistency pass; not a v1 blocker. Tracked at
  [`parked.md → Filter chip pill→square wireframe consolidation`](../../parked.md#filter-chip-pillsquare-wireframe-consolidation).
