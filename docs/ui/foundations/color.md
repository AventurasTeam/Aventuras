# Color

The color contract for v1. Sister to [`tokens.md`](./tokens.md) (the
slot inventory across all classes) and [`theming.md`](./theming.md)
(the theme runtime); this file commits the **values** the color
slots take — final inventory, per-pair contrast targets, state
treatments, accent-derivation algorithm, pattern-driven slots, and
the dev-only audit utility.

The interactive demo at [`theming.html`](./theming.html) cycles
the curated gallery's 10 palettes (per
[`themes.md`](./themes.md)); each palette honors the slot
inventory and contrast targets this file commits.

## Final slot inventory

V1 contract — **31 slots total.** Every theme module provides every
slot or fails to compile (per the `Record<ColorToken, string>` type
guarantee in [`theming.md → Theme data shape`](./theming.md#theme-data-shape)).

**Backgrounds (5).**

- `--bg-base` — canvas.
- `--bg-raised` — cards, inputs, dialogs above canvas.
- `--bg-sunken` — input wells, code blocks, system-entry chrome.
- `--bg-overlay` — modal / popover surfaces.
- `--bg-disabled` — disabled-control surface.

**Foregrounds (4).**

- `--fg-primary` — default text.
- `--fg-secondary` — less-emphasized text.
- `--fg-muted` — placeholders, low-emphasis labels.
- `--fg-disabled` — disabled-control text.

**Accent group (3).**

- `--accent` — primary action, brand, selection-source.
- `--accent-hover` — hover state on accent surfaces.
- `--accent-fg` — text rendered on accent backgrounds.

The accent group is the **derivation set** when accent-override
fires — five color outputs cascade from one user-supplied accent (the
three above plus `--focus-ring` and `--selection-bg`), along with
`--landed-tint-share` on dark themes. Algorithm
in [Accent-derivation algorithm](#accent-derivation-algorithm)
below.

**Semantic states (12).** Each carries a background slot, an `-fg`
text-on-state slot and a `-text` slot for the state's own colour used as
text or an icon on a surface:

- `--success` / `--success-fg` / `--success-text`
- `--warning` / `--warning-fg` / `--warning-text`
- `--danger` / `--danger-fg` / `--danger-text`
- `--info` / `--info-fg` / `--info-text`

A fill has one job the `-text` slot doesn't: it has to read as the
state across pills and tints, while text has to read on a surface. So
`-text` equals its fill unless the fill fails AA as text, and then it
moves only as far as it takes. `text-warning` and its siblings resolve
to the `-text` slot, and `bg-`, `border-` and `fill-` to the fill.
`bg-warning-mark` and its siblings paint a mark with no label on it in
the `-text` slot too ([Non-text contrast](#non-text-contrast-wcag-1411)).

**Borders (2).**

- `--border` — default boundaries (form fields, separators).
- `--border-strong` — emphasized boundaries (hover, table heads,
  focus surrounds).

**Focus (1).**

- `--focus-ring` — keyboard-focus indicator color. Own slot, not
  aliased to `--accent` — themes get tone control. When
  accent-override fires on accent-overridable themes, the
  derivation algorithm sets `--focus-ring` from the user's accent;
  hand-authored themes set their own value.

**Selection (1).**

- `--selection-bg` — text-selection background, and the landed entry
  card's tint after a jump
  ([`reader-composer.md → Loaded-set model`](../screens/reader-composer/reader-composer.md#loaded-set-model)).
  Load-bearing for a reading-heavy app; users will spend long sessions
  selecting prose. Dark themes also set `--landed-tint-share`, the share
  of `--selection-bg` the landed card's tint lays over the card. Each
  theme picks it so the peak stands out from its fainter card kind
  (`--bg-raised` or `--bg-sunken`) at least as far as default-light's
  tint from its `--bg-sunken` (OKLab ΔE); under an accent override on
  an accent-overridable dark theme,
  [`deriveAccent`](#accent-derivation-algorithm) derives it beside
  `--selection-bg` to hold the same floor (clamping to `100%` on
  near-canvas custom hexes). It is not a colour slot. Light
  themes paint the tint at full strength, so their `--selection-bg` is
  held to the same floor on both card kinds.

**Pattern-driven (1).**

- `--recently-classified-bg` — full-color tint for the **fresh**
  state of the recently-classified row pattern (per
  [`../patterns/entity.md → Recently-classified row accent`](../patterns/entity.md#recently-classified-row-accent)).
  The fading-tier renders the same value at reduced alpha; spec in
  [Recently-classified slot](#recently-classified-slot) below.

**State-layer tints (2).**

- `--tint-hover` / `--tint-press` — translucent layers a neutral
  surface takes under hover and press: the theme's `--fg-primary` at
  12% and 20% in light themes, 8% and 14% in dark ones, so they darken
  a light surface and lighten a dark one.

The contract is **extensible.** Future patterns may add their own
slots under the same convention (`--<pattern>-<role>`); foundations
records each addition's existence and the per-pattern semantics.

## Contrast targets

WCAG-derived. Three tiers: gated text-on-background pairs, gated
non-text contrast (WCAG 1.4.11 for UI components), and
author-judged signals — intentionally low-contrast elements the
audit reports but never fails. The
[theme audit utility](#theme-audit-utility) checks every pair below.

### Text-on-background

| Pair                                                                                          | Target      | Floor    | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------- | ----------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--fg-primary` × `--bg-base`                                                                  | **AAA 7:1** | AA 4.5:1 | body prose — the load-bearing pair                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `--fg-primary` × `--bg-raised` / `--bg-sunken` / `--bg-overlay`                               | AA 4.5:1    | AA 4.5:1 | text on cards / system-entry / popovers. It also clears 4.5:1 on the 12% warning and danger tints over `--bg-base` and `--bg-raised` in every theme, held by `components/diagnostics/probe/probe-notice.test.ts`; on the 12% success tint over `--bg-base`, the score table's surface (`components/diagnostics/probe/sections/row-tone.test.ts`); and on the warning tint over `--bg-overlay`, the values Sheet's (`components/diagnostics/probe/simulate/value-tint.test.ts`). A tinted block isn't laid over `--bg-sunken`, where Latte's danger tint reads 4.32 |
| `--fg-secondary` × `--bg-base` / `--bg-raised` / `--bg-overlay`                               | AA 4.5:1    | AA 4.5:1 | captions, sub-labels. Not a `--bg-sunken` token: Latte's Subtext 1 reads 4.05 there, so text on sunken uses `--fg-primary` or `--fg-muted`                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `--fg-muted` × each `--bg-*` surface                                                          | AA 4.5:1    | 3:1      | placeholders may relax to 3:1; other muted use aims higher                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `--accent-fg` × `--accent`                                                                    | AA 4.5:1    | AA 4.5:1 | button text — load-bearing for accent-override auto-flip                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `--accent-fg` × `--accent-hover`                                                              | AA 4.5:1    | AA 4.5:1 | button text in the hover state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `--success-fg` / `--warning-fg` / `--danger-fg` / `--info-fg` × their state bg                | AA 4.5:1    | AA 4.5:1 | semantic pills / banners                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `--success-text` / `--warning-text` / `--danger-text` / `--info-text` × each `--bg-*` surface | AA 4.5:1    | AA 4.5:1 | state text and icons on cards, sunken boxes and overlays. A theme's `--warning-text` also clears it on the 12% warning tint over `--bg-overlay`, the import dialog's banners                                                                                                                                                                                                                                                                                                                                                                                       |
| `--fg-primary` × `--selection-bg`                                                             | AA 4.5:1    | AA 4.5:1 | text under text-selection                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `--fg-primary` × `--recently-classified-bg`                                                   | AA 4.5:1    | AA 4.5:1 | row content with the classifier tint applied                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `--fg-secondary` × `--recently-classified-bg`                                                 | AA 4.5:1    | 3:1      | a tinted row's second line, in place of muted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

The body-prose **AAA 7:1** target is reach-where-feasible.
Opinionated palettes that fall short of it remain valid —
AA 4.5:1 is the firm floor; AAA is documented as "aim for it on
body prose" so theme authors prioritize the right pair when
tuning. The audit utility reports both rungs separately.

### Non-text contrast (WCAG 1.4.11)

| Pair                                                                                                  | Target | Notes                                                                                                                               |
| ----------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `--focus-ring` × `--bg-base` / `--bg-raised` / `--bg-overlay`                                         | 3:1    | keyboard focus across every surface a control can land on                                                                           |
| `--accent` × `--bg-base`                                                                              | 3:1    | accent as button bg, perceivable as a control against canvas                                                                        |
| a state's mark with no label on it (a dot, a bar, a stripe, a progress fill) × the surface it sits on | 3:1    | marks take the `-text` slot through `bg-<state>-mark`, which the text pairs above hold to 4.5:1; the fills are for labels and tints |

The focus-ring × accent pair is **not** in the audit set — the
locked focus recipe (below) renders rings with positive
`outline-offset`, so the ring sits on the surrounding canvas, not
on the button's accent fill.

### Author-judged signals

Several elements are **intentionally low-contrast** — gating them
by a ratio fights the design intent. The audit reports their
contrast but never fails on them; perceivability is reviewed by
eyeball at theme-author time. WCAG 1.4.11 component
identification is carried by `--focus-ring` (gated above), not by
these.

- `--border` / `--border-strong` × `--bg-*` — resting hairline
  separators; the flat-depth aesthetic wants them subtle. No theme
  clears 3:1 against the canvas, and bumping them would read as
  heavy rules.
- `--selection-bg` × `--bg-base` — a text-selection tint (canvas
  mixed with ~20–30% accent). The gated `--fg-primary` ×
  `--selection-bg` pair keeps selected text readable; the tint's
  own visibility against canvas is author-judged.
- `--fg-disabled` × `--bg-disabled` — a disabled control. WCAG
  explicitly exempts inactive components; disabled is low-contrast
  by intent.
- `--recently-classified-bg` × `--bg-base` — intentionally subtle;
  the tint must whisper, not shout.

### Text under hover and press

The floors above hold at rest and in every state that stays: a selected
row, an open row's header. A state that stays and paints a state-layer
tint sets its text in `--fg-primary`, which clears 4.5:1 under either tint over
`--bg-base`, `--bg-raised` and `--bg-overlay`, and not over
`--bg-sunken`, where Latte's reads 3.94 under press.

Hover and press pass, as does a list's keyboard cursor, which wears the
hover tint. Text may dip there, never below a floor for its role:

| Role             | Under hover | Under press | Lowest today, hover and press                                |
| ---------------- | ----------- | ----------- | ------------------------------------------------------------ |
| `--fg-primary`   | 4.4         | 3.9         | 4.43 and 3.94: Latte on `--bg-sunken`                        |
| `--fg-secondary` | 3.45        | 3.05        | 3.47 and 3.09: Latte on `--bg-sunken`, not a pairing at rest |
| `--fg-muted`     | 2.35        | 1.95        | 2.40 and 1.98: Cyberpunk on `--bg-overlay`                   |
| `--<state>-text` | 3.5         | 2.9         | 3.52 and 2.91: Default Light's success text on `--bg-sunken` |

A filled control dims to 90% in both states, and keeps 4:1 for its label,
or for the primary text of a filled row (lowest today 4.03, Parchment's
success label). A breadcrumb segment dims to 70% under a press and stays
over muted's 1.95.

Each floor sits a hair under the lowest reading of any theme on the four
surfaces, so a higher one would fail what ships. Raising one takes a
change of theme colour, tint or recipe; text that must hold more in these
states goes to `--fg-primary`. `lib/themes/core/state-contrast.test.ts`
holds these over the ten themes.

## State treatments

Per-state recipes, locked at the contract level. Per-platform
glue (web `outline` vs native `box-shadow`) is implementation
detail; the **visual contract** is the same across surfaces.
Hover transition timing references the
[motion budget](./motion.md#motion-budget-tokens); this section
commits which tokens swap, not the duration.

### Focus

- **Trigger.** `:focus-visible` semantics — keyboard focus only.
  Mouse-click activations skip the ring.
- **Ring.** 2px solid `--focus-ring`. A control drawn inside a filled
  tone, such as a filled [Tag](../patterns/chips.md#tag--pill-labeled-content)'s
  ×, takes the ring in that tone's label colour instead: `--focus-ring`
  is often the accent itself and vanishes into the fill.
- **Offset.** None: the ring sits flush against the element's edge.
  A list row, which fills its scroller edge to edge, draws it inset,
  since a scroller clips anything drawn outside it; so does a banner's
  link, whose box can meet the window's top edge.
- **Applies to.** Any focusable interactive element — buttons,
  inputs, list rows, links, settings rows.

Implementation footnote: web (RN Web) renders
`focus-visible:ring-2 focus-visible:ring-focus-ring`, a box-shadow,
with `outline-none` to drop the browser's own outline; a row adds
`focus-visible:ring-inset`. Native (Expo) renders the same visual
contract by RN's equivalent — the implementation pass picks the glue.

### Disabled

- **Surface.** `--bg-disabled`.
- **Foreground.** `--fg-disabled`.
- **Border.** Reuses `--border` (no separate disabled-border slot —
  the bg/fg shift carries the signal).
- **No hover.** Disabled controls don't fire hover transitions.
- **No focus ring.** Disabled controls aren't focusable; `tabindex`
  suppression is component-level.
- **Web-only nicety.** `cursor: not-allowed`. RN native ignores;
  the bg/fg signal is sufficient.

### Hover

Per-surface recipe — each rule names exactly which token swaps:

- **Primary buttons.** `bg: --accent → --accent-hover`. Foreground
  unchanged.
- **Secondary buttons.** `border: --border → --border-strong`.
  Background and foreground unchanged. (Stays subtle to keep
  secondary visually below primary on hover.)
- **List rows.** `bg: transparent → --tint-hover`. Text unchanged. A
  dropdown `Select`'s rows take `--bg-sunken`, their checked surface too.
- **Ghost buttons, unselected chips and unfilled tags.**
  `bg → --tint-hover`.
- **Filled controls** (a toned or selected `Chip`, a filled `Tag`, the
  destructive button, a selected or freshly classified `ListRow`). The
  whole control dims to 90%.
- **Inputs (not focused).** `border: --border → --border-strong`.
  Background unchanged.
- **Links.** Underlined at rest, in `--fg-primary`: touch has no
  hover, and colour alone doesn't mark a link. A link that is a
  control of its own hovers with `--tint-hover` behind it; one inside a
  sentence changes nothing but the pointer. Neither changes colour, so
  there is no `--link-hover` slot. A link role alone doesn't make a link
  in this sense: a row of its list (`Manage calendars in Vault`) and a
  breadcrumb trail's segments keep their own recipes, a segment's
  underline appearing on hover.
  `--accent` isn't a text colour, so it has no text floor.
- **Disabled controls.** No hover effect.

### Active / pressed state

Neutral surfaces take `--tint-press` on every tier, filled controls dim
to 90%, and the primary button takes `--accent-hover`. There is no
`--accent-active` slot. The exceptions: a `Select`'s or `MultiSelect`'s
trigger takes `--tint-hover`, a `Select`'s rows take `--bg-sunken`, and a
breadcrumb segment, a rail strip cell, a picker row's icon toggle and a
search field's clear × dim whole.

A link inside a sentence draws no press of its own. The floors text holds
here are under [Text under hover and press](#text-under-hover-and-press).

## Accent-derivation algorithm

Concrete constants for the JS function declared in
[`theming.md → Accent override (opt-in)`](./theming.md#accent-override-opt-in).
Runs at theme-application time when (a) the active theme has
`accentOverridable: true` AND (b) `app_settings.appearance.accentOverride`
is set.

### Function signature

```ts
type ThemeMode = 'light' | 'dark'

type DeriveAccentSurface<M extends ThemeMode = ThemeMode> = {
  mode: M // from active theme's mode
  bgBase: string // active theme's --bg-base
  bgRaised: string // active theme's --bg-raised (dark landedTintShare)
  bgSunken: string // active theme's --bg-sunken (dark landedTintShare)
}

// The one builder of a theme's surface, for the provider and App Settings' contrast warning alike.
function accentSurfaceOf<T extends Theme>(theme: T): DeriveAccentSurface<T['mode']>

// Lowercase #rrggbb; normalizeHexColor (lib/hex-color.ts) is its only source.
type HexColor = string & { readonly __hexColor: unique symbol }

type AccentColors = {
  accentHover: string // → --accent-hover
  accentFg: string // → --accent-fg
  focusRing: string // → --focus-ring
  selectionBg: string // → --selection-bg
}

// The surface's mode keys the result: a dark surface always carries the share, a light one never.
type DerivedAccent<M extends ThemeMode = ThemeMode> = M extends 'dark'
  ? AccentColors & { landedTintShare: number } // → --landed-tint-share (fraction in (0, 1])
  : AccentColors

function deriveAccent(
  accent: HexColor,
  surface: DeriveAccentSurface<'light'>,
): DerivedAccent<'light'>
function deriveAccent(accent: HexColor, surface: DeriveAccentSurface<'dark'>): DerivedAccent<'dark'>
// A surface whose mode is the 'light' | 'dark' union gets the union of both shapes.
function deriveAccent(accent: HexColor, surface: DeriveAccentSurface): DerivedAccent
```

Pure function; identical on web and native; runs once at
theme-application (not per render).

### Color space choice

- **Hover delta** computed in HSL. Adjusting L is well-behaved and
  doesn't interpolate hue.
- **Selection-bg mix** computed by linear channel interpolation in
  **gamma-encoded sRGB** (0–255 channels, rounded to nearest integer —
  equivalent to CSS `color-mix(in srgb, <accent> <ratio>, <bgBase>)`).
  Mixing in HSL interpolates hue; linear-light RGB mixing fails
  `default-light`'s OKLab ΔE landed-tint floor on every curated swatch
  and drops dark-mode pastel/bright overrides below AA 4.5:1 against
  `--fg-primary`. Gamma-encoded sRGB preserves AA text contrast across
  the full hex gamut on both modes and matches the browser compositor
  used by `--landed-tint-share`.
- **Auto-flip threshold** uses WCAG relative luminance (the
  0.0–1.0 perceptual lightness measure, not HSL `L`).
- **Landed-tint share** uses Björn Ottosson's OKLab distance (via
  shared `lib/themes/core/oklab.ts`, keeping the IEC 61966-2-1
  `0.04045` sRGB linearization threshold) over gamma-encoded sRGB
  source-over compositing (`srgbComposite`), matching CSS
  `color-mix(in srgb, var(--selection-bg) var(--landed-tint-share), transparent)`
  over a card background.

OKLCH / OKLab mixing for `selectionBg` was evaluated and skipped:
against neutral achromatic canvases (`default-light` / `default-dark`)
it adds inverse-transform + gamut-clamping complexity, produces dimmer
dark selection tints, and diverges from CSS `color-mix(in srgb, ...)`.

### Per-output algorithm

**1. `accentFg` — better-contrasting foreground.**

```
cWhite = contrastRatio('#ffffff', accent)
cBlack = contrastRatio('#0a0a0a', accent)
return cWhite >= cBlack ? '#ffffff' : '#0a0a0a'
```

Returns whichever of white or near-black contrasts better with
the accent — the optimal choice for any input, with no threshold
heuristic. `#0a0a0a` (not pure `#000000`) avoids harsh contrast;
symmetric with shadcn's pattern. Hand-authored themes wanting a
different fg shade keep `accentOverridable: false`.

**2. `accentHover` — HSL lightness delta, away from the text.**

```
hsl = toHSL(accent)
delta = accentFg === '#ffffff' ? -10 : +10   // move away from the button text
hsl.L = clamp(hsl.L + delta, 0, 100)
return toHex(hsl)
```

The delta direction follows `accentFg`: white text darkens the
hover, near-black text lightens it. Because HSL lightness is
monotonic with relative luminance at fixed hue and saturation,
this guarantees `accentFg × accentHover ≥ accentFg × accent` — a
hover can only improve button-text contrast, never break it.

Magnitude `±10` (HSL L percentage points) is the locked constant.
5% is too subtle on muted hues; 15% jumps; 10% is consistently
perceivable across saturated and pastel inputs.

**3. `focusRing` — direct passthrough.**

```
return accent
```

No opacity reduction. Opacity dilutes the ring against canvas and
risks failing the 3:1 non-text contrast target; the 2px solid +
2px offset recipe carries the focus signal at full strength.

**4. `selectionBg` — gamma-encoded sRGB channel mix toward bgBase, mode-aware ratio.**

```
ratio = surface.mode === 'light' ? 0.20 : 0.30  // accent share in the mix
rgb = lerpSrgbChannels(toRGB(surface.bgBase), toRGB(accent), ratio) // Math.round per 0–255 channel
return toHex(rgb)
```

Light themes: 80% canvas + 20% accent → pale accent tint. Dark
themes: 70% canvas + 30% accent → dimmed accent against dark
canvas. The asymmetry compensates for dark canvases needing more
accent saturation to perceive selection at all. Both ratios
preserve `--fg-primary` × `--selection-bg` ≥ 4.5:1 across the
full hex gamut (worst case `#ffffff` on `default-dark` ≈ 6.64:1).

**5. `landedTintShare` — dark themes only, smallest whole percent clearing the OKLab ΔE floor.**

```
if (surface.mode !== 'dark') return undefined
// Runs on the quantized #RRGGBB selectionBg from step 4 so runtime matches painted CSS.
return deriveLandedTintShare(selectionBg, surface.bgRaised, surface.bgSunken)
```

`deriveLandedTintShare` (exported from shared
`lib/themes/core/oklab.ts` alongside `srgbComposite`, `oklab`,
`oklabDistance`, and `LANDED_TINT_FLOOR`) scans whole percentages
`pct` from `1` to `100` and returns `pct / 100` for the smallest
`pct` where:

```
min(
  oklabDistance(oklab(srgbComposite(selectionBg, bgRaised, pct / 100)), oklab(bgRaised)),
  oklabDistance(oklab(srgbComposite(selectionBg, bgSunken, pct / 100)), oklab(bgSunken)),
) >= LANDED_TINT_FLOOR
```

`LANDED_TINT_FLOOR` is computed directly from `default-light`'s
authored `--selection-bg` (`#dbeafe`) against its `--bg-sunken`
(`#f4f4f5`) (≈ 4.68, never a rounded literal), shared by runtime
and `lib/themes/core/registry.test.ts`. If even `100%` falls
short (near-canvas dark custom hexes), `deriveLandedTintShare`
clamps to `1` (`100%`). On web, `ThemeProvider` formats the
fraction as `${Math.round(share * 100)}%` onto
`--landed-tint-share`.

### Constants summary

| Output            | Color space           | Constant                                                                      |
| ----------------- | --------------------- | ----------------------------------------------------------------------------- |
| `accentFg`        | WCAG contrast         | better-contrasting of `#ffffff` / `#0a0a0a`                                   |
| `accentHover`     | HSL                   | `±10` L delta, sign follows `accentFg`                                        |
| `focusRing`       | —                     | direct passthrough                                                            |
| `selectionBg`     | gamma-encoded sRGB    | accent share `0.20` (light) / `0.30` (dark)                                   |
| `landedTintShare` | OKLab ΔE (sRGB comp.) | dark only; smallest whole % `1..100` clearing `LANDED_TINT_FLOOR` (`1` clamp) |

### Known limitations

- **Mid-luminance bgBase + accent-override.** A theme with
  `--bg-base` near mid-gray (HSL L around 50) produces a
  derived `--selection-bg` very close to canvas — potentially
  falling short of the OKLab ΔE landed-tint floor. The audit utility
  surfaces this in its derivation sweep; theme authors of
  mid-luminance bgBase should not enable `accentOverridable: true`,
  OR accept a faint landed tint as a documented
  limitation. The contract doesn't try to "fix" this — the input
  combination is genuinely difficult.
- **Near-canvas custom accent.** A user picking a custom hex
  close to `--bg-base` (e.g. near-white or very light pastel on a
  light theme, or near-black `#000000` / `#0f172a` on a dark
  theme) yields a derived `--selection-bg` too close to
  `--bg-raised` / `--bg-sunken` to clear `LANDED_TINT_FLOOR` even
  at full strength. On dark themes `landedTintShare` clamps to
  `100%` (light themes already paint at `100%`). Documented and
  accepted without extra `ColorPicker` warnings beyond the
  `--accent-fg × --accent < 4.5:1` check.
- **Pure black / pure white as accent.** A user picking
  `#000000` or `#ffffff` produces `accentHover` clamped to the
  same value (no perceived hover state). Documented; not blocked.
  UX degrades gracefully.
- **Mid-luminance accent.** For an accent of mid relative
  luminance (gray-ish, around `#777`) no foreground reaches
  AA 4.5; `accentFg` picks the better option but it bottoms at
  ≈ 4.48 — 0.02 under the floor, within rounding. The band is
  narrow; accepted, not gated. Same family as a mid-luminance
  filled pill, which no text can host at AA.

## Curated accent palette

The shared swatch source consumed by the
[ColorPicker primitive](../patterns/color-picker.md). Two surfaces
pick from it — App Settings · Appearance · Accent override and
Story Settings · About · Accent color — and both reach for the
same constant. Theme-independent and mode-agnostic.

### Why fixed (not theme-derived)

Theme-derived palettes would mean Story Settings's picker varies
by the app's active theme, which is semantically wrong (story
accent is per-story personalization, not theme-coupled). A fixed
palette also avoids per-theme curation work the gallery doesn't
need yet.

### Why mode-agnostic

The derivation absorbs what varies — `selectionBg` mixes toward
the canvas at a mode-aware ratio, and `accentFg` / `accentHover`
adapt to the accent's own luminance. The base accent value is
mode-agnostic by design, so a single set of hex values works for
both light and dark theme rendering.

### Selection criteria

Every value in the palette must:

1. Produce `accentFg × accent ≥ 4.5:1` after the auto-flip in
   [`deriveAccent`](#accent-derivation-algorithm) — every swatch
   yields a button that reads.
2. Produce `--accent × --bg-base ≥ 3:1` against every theme's
   canvas (light + dark) — swatch perceivable as a control surface
   on every theme.
3. Produce `--fg-primary × selectionBg ≥ 4.5:1` AND a landed-tint
   peak clearing `default-light`'s OKLab ΔE floor (`LANDED_TINT_FLOOR`)
   on both card kinds (`--bg-raised` and `--bg-sunken`) across every
   accent-overridable theme (at full strength on light; at derived
   `landedTintShare ≤ 1.0` on dark) — verified by unit tests in
   `lib/themes/core/derive-accent.test.ts`.
4. Together, distribute across the color wheel.

### Recommended starting palette

Seven swatches, Tailwind 600-level baseline. Orange, green and
indigo leave it at their own hue, by the least change that clears
criterion 2 on every canvas. Two values align with the
[audit utility](#theme-audit-utility) sample set so derivation
coverage naturally extends.

| Slot     | Hex       | Notes                                                   |
| -------- | --------- | ------------------------------------------------------- |
| `red`    | `#dc2626` | matches audit sample set                                |
| `orange` | `#e55300` | darker than 600 (`#ea580c`): Parchment's canvas         |
| `green`  | `#169745` | darker than 600 (`#16a34a`): Parchment's, Latte's       |
| `teal`   | `#0d9488` |                                                         |
| `blue`   | `#2563eb` | matches audit sample set                                |
| `indigo` | `#5957ef` | between 500 and 600: the dark canvases, white text kept |
| `pink`   | `#db2777` |                                                         |

Slot names, translated, double as `aria-label` and hover tooltips on
the picker UI (`curatedAccentSwatches()` in `lib/themes` pairs each
hex with its name); the picker has no separate visible labels per
swatch.

### Yellow / amber omission

Pure yellows fail criterion 1 — `accentFg × accent` lands sub-4.5:1
under auto-flip with either output. Amber-600 would pass but sits
visually adjacent to orange-600; dropping it keeps the row
visually distinct.

### Why no per-theme override hook

Out of scope at v1. The constant is exported as
`CURATED_ACCENT_PALETTE` from a single location; if a future theme
authoring need surfaces a real case for overriding it per-theme,
the export shape can grow a theme-aware variant without changing
the picker primitive's contract.

## Recently-classified slot

One slot, two visual states via opacity. Ties to
[`../patterns/entity.md → Recently-classified row accent`](../patterns/entity.md#recently-classified-row-accent).

### Slot

`--recently-classified-bg` — full-color value, theme-authored.
Used as the row background tint for the **fresh** state.

### Two-tier rendering

- **Fresh.** `bg: var(--recently-classified-bg)` — 100% color,
  the just-classified turn.
- **Fading.** `bg: color-mix(in srgb, var(--recently-classified-bg) 50%, transparent)`
  on web; equivalent runtime alpha at 50% on native — half-strength
  on the same color, the 1-2-turns-ago decay tier. After 2 turns,
  the class is removed; no tint.

Locked alpha for the fading tier: **0.5.** Empirically, 0.3 reads
invisible on most palettes; 0.7 doesn't read as decay; 0.5 is the
perceptual midpoint that works across light + dark + opinionated
themes without per-theme tuning.

### Secondary lines on a tinted row

Muted text on the tint falls under 3:1 in Cyberpunk (1.98) and Aventuras
(2.64), and the tint is a state that stays. So while a row is tinted,
fresh or fading, what it would draw muted takes `--fg-secondary`: a
`ListRow` description, and a zero count on the rail strip. That holds 3:1
over every surface in the ten themes (lowest 3.68, Cyberpunk's fresh
tint), and 2.9:1 under hover or press (lowest 2.97, Cyberpunk's strip
cell). A mouse button held on a strip cell adds the press's dim to the
hover's tint: 2.5:1 is the floor there (2.52 in Cyberpunk, over 2.9 in
the other nine). `lib/themes/core/state-contrast.test.ts` holds all three.

### Detail-pane "Recently classified" badge

The row tint is mirrored in the entity detail pane as a "Recently
classified" badge in the same color (per `entity.md`). The badge
uses the **fresh** color directly at full strength regardless of
which tier the row is in — the badge presence is the signal; the
row tint carries the decay timing. Same slot, no second token.

### Theme-authoring guidance

The slot value should:

- Be perceivably distinct from `--bg-base` (the row sits on canvas
  and the tint must read).
- Stay subtle enough that long lists with multiple recently-classified
  rows don't visually shout.
- Support `--fg-primary` × `--recently-classified-bg` ≥ 4.5:1 and
  `--fg-secondary` ≥ 3:1 — text on the row must remain readable.

The audit utility surfaces the bg × bg-base value but doesn't
gate; "subtle but visible" is judgment.

### Why one slot, not two

Two literal slots (`-fresh-bg` + `-fading-bg`) was rejected: every
theme would carry both, and there's no real palette case where the
fading state wants a hue _different_ from the fresh state. Reduced
opacity is the correct mental model. A generalized
`--decay-fade-alpha` user-orthogonal token was rejected as
premature — one consumer today, no second pattern queued. If a
future pattern's decay needs a different alpha, that pattern
introduces its own constant.

## Theme audit utility

Dev-only command that loads every registered theme, computes
contrast on every documented pair, runs `deriveAccent` over a
sample input set for accent-overridable themes, and prints a
pass/fail/warn table. **No CI gate** — the audit is dev-only and
advisory by design; it never blocks a commit or build.

### Invocation

```
pnpm themes:audit
```

Lives at `scripts/themes-audit.ts`. Reads from the theme registry
(`lib/themes/core/registry.ts`), runs the checks, prints to stdout.

### What it checks per theme

For each theme in the registry:

1. **Text-on-bg pairs.** Every pair in
   [Contrast targets → Text-on-background](#text-on-background) —
   computes WCAG contrast ratio. Reports against the **floor**
   column (failure = below floor) and against the **target**
   column (warning = below target but above floor).
2. **Non-text pairs.** Every pair in
   [Contrast targets → Non-text contrast](#non-text-contrast-wcag-1411) —
   computes contrast, fails below 3:1.
3. **Author-judged signals.** Every pair in
   [Author-judged signals](#author-judged-signals) — reports each
   contrast value for review; **never fails**.
4. **Accent-overridable themes only — derivation sweep.** Runs
   `deriveAccent` against every value in the
   [Curated accent palette](#curated-accent-palette) plus a
   pastel-variant set (pastels cover the custom-hex range), and
   checks each derived `--accent-fg` × `--accent` (and
   `--accent-fg` × `--accent-hover`) clears 4.5:1,
   `--fg-primary` × `--selection-bg` clears 4.5:1, and the
   landed-tint peak against `--bg-raised` and `--bg-sunken`
   (at derived `landedTintShare` on dark themes) against
   `LANDED_TINT_FLOOR`. Surfaces inputs where the derivation
   produces a sub-floor pair. (CI regression enforcement for
   the curated palette and `NEUTRAL_ACCENT` lives in
   `lib/themes/core/derive-accent.test.ts` alongside
   `lib/themes/core/registry.test.ts`.)

### Output shape

Plaintext table per theme. Columns: **pair**, **ratio**,
**status** (`pass` / `warn` / `fail`). Footer summary: total fails
per theme; **exit code 0 even on fails** (no CI gate).

### Out of scope

- **CI integration.** The audit is dev-only and advisory by
  design; it is not wired as a commit-time or CI gate.
- **Multi-theme cross-check.** No "are these two themes
  consistent" check — themes are independent palettes.
- **Visual regression.** Not the audit utility's job.
- **Auto-fix.** Audit reports; theme authors fix. No
  proposed-color suggestions in v1.
