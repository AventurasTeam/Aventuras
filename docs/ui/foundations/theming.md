# Theming

How themes are shaped, applied, and persisted. Companion to
[`tokens.md`](./tokens.md) (the slot contract); this file covers
the runtime — what a theme is as a data shape, how the active
theme reaches a rendered surface, where the user's selection
lives.

**Wireframe:** [`theming.html`](./theming.html) — interactive
demo cycling the curated gallery's 10 themes (per
[`themes.md`](./themes.md)).

## Theme data shape

A theme is a TS module exporting a `Theme` (`lib/themes/types.ts`):

```ts
type ThemeBase = {
  id: string // stable identifier, persisted in app_settings
  name: string // canonical display name (verbatim default)
  nameKey?: ThemeNameKey // optional i18n key, one of the four `settings:themes.*` keys; when set, picker resolves via i18next
  colors: ThemeColorSlots // every color slot, keyed by its CSS var (`'--bg-base'`, …)
  fonts?: ThemeFontOverrides // omit to inherit defaults
  accentOverridable: boolean // when true, the user's accent override applies
}

export type LightTheme = ThemeBase & { mode: 'light' }
export type DarkTheme = ThemeBase & {
  mode: 'dark'
  landedTintShare: number // share of --selection-bg the landed entry card's tint lays over the card — see tokens.md
}

export type Theme = LightTheme | DarkTheme
```

`mode` sets `data-theme`'s companion `class="dark"`; a
`data-theme-mode` attribute isn't emitted (see the web notes below).
Three fields are planned and not built: `description` (a one-liner in
the picker), `family` (a picker grouping such as "Default" or "Slate",
which [`themes.md`](./themes.md) uses) and `leadingMultiplier` (a
scale on reading-text line-heights — see
[`typography.md`](./typography.md)).

`ThemeColorSlots` and `ThemeFontOverrides` are keyed by the CSS vars of
the slot inventory in [`tokens.md`](./tokens.md). Type-level
guarantee: themes provide every required color slot or they fail
to compile.

`accentOverridable: boolean` controls whether the user's accent
override applies. Every theme declares it; a locked theme says `false`. Themes whose identity
is "neutrals plus a color" (likely Default Light / Default Dark)
opt in by declaring `accentOverridable: true`. Opinionated themes
(Parchment, Catppuccin Mocha, Tokyo Night, etc.) leave the flag
off — their accent is part of the personality and free
customization would damage identity. See
[Accent override (opt-in)](#accent-override-opt-in) below for
runtime behavior.

## Theme registry

Curated themes ship as TS modules under `lib/themes/<id>/<id>.ts`
(exact path is implementation detail). A registry file (e.g.
`lib/themes/index.ts`) imports all curated themes and exports
them as an array. Theme picker UI reads from the registry.

Future user-authored themes (parked-until-signal per
[`../../parked.md`](../../parked.md#user-authored-themes)): same
shape, loaded from a known location at runtime — most likely a
directory under the OS app-data path, format raw CSS declaring
var values. The registry parses + validates against the same
`ColorToken` / `FontToken` shape; malformed themes are skipped,
not crashed on.

## Translation of theme names

`name` is the canonical display string, rendered verbatim by
default. `nameKey` is optional; when set, it is treated as an
i18next key and resolves to the localized override per the user's
UI language.

The two surfaces map intuitively:

- **Established-system themes** — Catppuccin Latte, Catppuccin
  Mocha, Tokyo Night, plus opinionated originals with proper-noun
  identity (Royal, Cyberpunk, Fallen Down) — omit `nameKey`.
  Their identity is the name; localization would damage
  recognition.
- **Descriptive themes** — Default Light, Default Dark, Parchment,
  Aventuras — declare `nameKey` (e.g.
  `'settings:themes.defaultLight'`) so i18next can localize.

The full `nameKey` policy across the curated gallery is canonical
in [`themes.md → Gallery roster`](./themes.md#gallery-roster).

## Switching mechanism

Active theme's `colors` and `fonts` populate CSS
vars at the document root on web/Electron (RN Web). On native
(Expo), NativeWind 4's runtime theming applies the same values
via its context provider. Theme swap is reactive — token-set
mutation, no page reload. The `mode` field toggles `class="dark"`
on the root; a `data-theme-mode` attribute for platform-native CSS
(an embedded WebView styling its own scrollbars, say) is deferred,
as the web notes below say.

The contract describes the **mechanism**; implementation picks
the platform glue.

**Implementation-validation findings (2026-05-03).** NativeWind 4's
runtime theme-swap was characterized empirically during the
foundations bring-up. Findings:

- **Web (Storybook + Electron).** `data-theme="<id>"` attribute on
  `<html>` swaps the matching `[data-theme="<id>"]` CSS-var block
  immediately; descendants re-render with the new values. No
  remount, no flicker. The `class="dark"` toggle drives any
  `dark:`-prefixed Tailwind utilities. **First theme also gets a
  `[data-theme="<id>"]` block** in addition to `:root` so per-element
  scoping (e.g. demo galleries that nest themed regions) works for
  every theme uniformly.
- **Android (Expo).** Theme swap is immediate. NativeWind 4's
  runtime context provider (a wrapper `<View style={vars(...)}>` at
  the root) propagates new values to descendants without remount.
  No flicker, no scroll-position loss, no perf cliff observed across
  the 10-theme gallery.
- **iOS.** Not yet validated separately; expected to behave like
  Android given they share NativeWind's runtime path. Tracked as
  followup work if iOS-specific quirks surface.
- **`transition-*` utilities on native.** Limited support during
  bring-up; the foundations explorer's MotionSamples gates
  animations to web only and renders static labeled bars on native.
  Tracked as a separate followup.
- **Font tokens on native.** The `--font-reading` slot swaps
  correctly, but React Native cannot consume a multi-family CSS
  stack — handed the stack string, Android matches nothing and
  falls back to the system default. Resolved by the native font
  resolver in
  [`typography.md → Cross-platform font resolution`](./typography.md#cross-platform-font-resolution).
- **`data-theme-mode` attribute.** Not currently emitted; the
  app sets `data-theme="<id>"` and toggles `class="dark"` based on
  the theme's `mode`. The `data-theme-mode` design (intended for
  embedded WebViews to react to mode independently of theme id)
  is deferred until a consumer needs it.

## Persistence

The `app_settings.appearance` JSON column (per
[`../../data-model.md → App settings storage`](../../data-model.md#app-settings-storage))
carries:

```ts
app_settings.appearance: {
  themeId: string                                 // registry id, or 'system' = the OS scheme's theme, read at boot and when picked
  readerFontScale: 'sm' | 'md' | 'lg' | 'xl'      // user-orthogonal reader prose scale — see typography.md
  density: 'default' | 'compact' | 'regular' | 'comfortable' // 'default' selects per-tier defaults — see spacing.md
  accentOverride?: string                         // hex; honored only when active theme has accentOverridable: true
  showJumpToBottom: boolean                       // the reader's jump-to-bottom button; default true
  readerRailCollapsed: boolean                    // the Browse rail's manual collapse preference; default false
}
```

The root `ThemeProvider` follows the stored `appearance.themeId`:
`app/_layout.tsx` passes it as the `themeId` prop, subscribed to
`appSettingsStore`, and the provider resolves it at mount and again
whenever it changes, with no remount. `'system'` — the first-launch
default — and any unknown id take the theme matching the OS scheme,
read when the id is resolved: at boot, and when the stored id changes
to it. A re-render or a store rehydrate that leaves the id unchanged
doesn't read the scheme again (no live OS following; that's parked,
see
[`parked.md → OS dark/light follow`](../../parked.md#os-darklight-follow)).
A concrete registry id is a user pick and always wins over the OS.

The provider is the **single writer** of the theme cascade onto the
root element (`data-theme` and `class="dark"`), applied in a layout
effect before first paint — application never waits on a `useTheme`
consumer mounting, so every screen renders the active theme from first
paint. A pick writes through `setAppearanceThemeId`
(`lib/actions/settings/appearance.ts`), which writes the column and
rehydrates the settings store; the root follows the stored id from
there, so a write applies at once whoever makes it:
[`App Settings · Appearance`](../screens/app-settings/app-settings.md#app--appearance),
which writes each change immediately, or
[onboarding's Step 1](../screens/onboarding/onboarding.md#step-1--app-basics)
on `Next`. The theme `'system'` resolves to is never written back, so
a persisted `'system'` keeps tracking the OS across launches.
Providers with no store — the `'use dom'` documents, the dev
entry-card document and Storybook's — take a mount-only
`initialThemeId` and follow later changes through `setTheme`, which
accepts registry ids only. A provider nested in another (a Storybook
decorator's, a story's own) hands the root element back, when it
unmounts, to the current theme of the nearest provider above it still
mounted, not the one that provider had when the nested one mounted;
with none left, as when the whole tree unmounts, it clears the theme.

### First-launch defaults

Default `themeId` is `'system'` (per
[`themes.md → First-launch default`](./themes.md#first-launch-default)):
boot resolves it against the OS scheme until the user picks a concrete
theme, and a later pick of `System` resolves it again then. Default
`readerFontScale` is `'md'`
(multiplier `1.0`). The implementation seeds `appearance` to these
defaults on first boot or after a wipe.

### Backup / restore + invalid `themeId`

`app_settings.appearance` is part of the SQLite full-DB backup. A
restore on a different device, on a different release, or from a
corrupted backup can yield an `appearance.themeId` that doesn't
resolve in the local registry, or a malformed `appearance` blob
overall.

**Behavior:** silently fall back to first-launch defaults for
the entire `appearance` object whenever it is malformed or
contains a `themeId` that the registry cannot resolve. No toast,
no banner. The user is treated as if the appearance setting
hadn't been chosen yet.

## Accent override (opt-in)

When the active theme has `accentOverridable: true` AND the user
has set `accentOverride`, the user-supplied color drives the
accent token group. Five color tokens — plus `--landed-tint-share`
on dark themes — cascade from one input:

- `--accent` — direct from user input (normalized to lowercase
  6-digit `#rrggbb`).
- `--accent-hover` — derived: HSL lightness delta whose direction
  follows `--accent-fg` (darken when the text is white, lighten
  when near-black), so the hover never reduces button-text
  contrast.
- `--accent-fg` — derived: WCAG contrast auto-flip. White if
  accent is dark enough, near-black otherwise. Preserves
  readability if the user picks a low-contrast accent.
- `--focus-ring` — derived: direct passthrough from `accent`.
- `--selection-bg` — derived: gamma-encoded sRGB channel mix of
  accent toward `--bg-base` (mode-aware ratio: `0.20` light,
  `0.30` dark, matching CSS `color-mix(in srgb, ...)`).
- `--landed-tint-share` (dark themes only) — derived: smallest
  whole percentage (`1%`–`100%`) at which the fainter card kind
  (`--bg-raised` or `--bg-sunken`) reaches `default-light`'s
  OKLab ΔE floor (`LANDED_TINT_FLOOR`), clamping to `100%` if
  unreachable.

**Derivation runs in JS at theme-application time**, not via CSS
`color-mix()`. The reason is cross-platform parity — NativeWind's
runtime CSS-var support on native is better-tested for static
hex values than for `color-mix()` expressions, and computing
derived values once at apply-time produces identical output on
web and native.

Concrete constants (hover delta magnitude, contrast threshold,
mix ratios, OKLab floor) and the per-output algorithm live in
[`color.md → Accent-derivation algorithm`](./color.md#accent-derivation-algorithm).
The contract here: **one user input cascades to five
accent-family color tokens plus dark `--landed-tint-share` — one
direct passthrough plus deterministic JS derivation via
`resolveThemeWithAccent(theme, accentOverride)`.**

**Runtime application.** `ThemeProvider` accepts a reactive
`accentOverride?: string | null` prop (driven from
`appSettingsStore` in `app/_layout.tsx`). `resolveThemeWithAccent`
short-circuits reference-equally when `!theme.accentOverridable`
or when `accentOverride` is absent/malformed (`#RGB` expands to
lowercase `#rrggbb`, matching the silent-fallback posture above).

- **Web / Electron (`lib/themes/react/theme-provider.tsx`).**
  Writes inline custom properties on
  `document.documentElement.style` for the five derived color
  tokens plus (when `theme.mode === 'dark'`)
  `--landed-tint-share: ${Math.round(share * 100)}%`. Inline
  properties on `<html>` override `[data-theme="<id>"]` while
  leaving nested scoped `[data-theme="<other>"]` subtrees
  isolated. Clearing the override, switching to a non-overridable
  theme, switching dark → light (for `--landed-tint-share`), or
  unmounting calls `removeProperty(...)` so `global.css` regains
  control cleanly. A nested provider takes back only what it wrote:
  where the override of the nearest provider above it still mounted
  took, it restores that provider's values rather than removing them.
- **Native (`lib/themes/react/theme-provider.native.tsx`).**
  Passes `vars({ ...resolvedTheme.colors, ...nativeFontVars(resolvedTheme) })`
  to the root `<View>` (the five derived color tokens flow
  automatically; `--landed-tint-share` is CSS-only inside
  WebViews). `nativeFontVars` gives all three font slots one family
  each, per
  [`typography.md → Native resolver`](./typography.md#native-resolver).
- **Context (`useTheme()`).** `theme` exposes the **effective**
  resolved theme (overridden `colors` and dark
  `landedTintShare`); `themes` remains the unmodified registry
  array. Consumers that need the theme's authored default accent
  (notably App Settings's `ColorPicker` `fallbackColor` for the
  `Use theme accent` swatch) read from the unmodified registry
  entry, not `theme.colors['--accent']`.
- **`'use dom'` WebViews (`ReaderDocument`, `ModelCardDocument`).**
  Native hosts forward `accentOverride` alongside `themeId` into
  each WebView's inner `<ThemeProvider>` so mobile jump-landing
  tints (`--selection-bg` + `--landed-tint-share`) and the focus
  ring on a model card's links (`--focus-ring`) honor the user's
  override.

**When the active theme is not accent-overridable**,
`accentOverride` is ignored — the theme's hand-authored accent
group applies as-is. The override stays persisted across theme
switches; switching from an accent-overridable theme to a locked
one silently dormant-states the override; switching back re-applies
it. No prompt, no migration.

**Default accent on accent-overridable themes.** Each accent-overridable
theme declares its own default accent in
`colors` just like any other theme. Users who never
customize see the default. The picker UI shows `Use theme accent` as a
special selection alongside any custom hue.

### UI surface

[`App Settings · Appearance`](../screens/app-settings/app-settings.md#app--appearance)
shows the accent picker **conditionally** — only when the active
theme has `accentOverridable: true`. When the user switches to an
opinionated theme (Parchment, etc.), the picker disappears;
switching back to Default Light / Dark restores it. The override
remains in `app_settings.appearance` regardless of whether it's
currently being honored.

## Demo

[`theming.html`](./theming.html) renders the contract end-to-end:

- Review-controls bar with theme dropdown listing all 10
  curated themes per [`themes.md`](./themes.md).
- Sample surfaces consuming token slots: body prose paragraph,
  button row (primary / secondary / disabled + focus ring), input
  field, list rows with accent indicator, system-entry chrome
  strip, semantic-state pills.
- Visible token snapshot grid — swatches re-render on theme swap,
  proving the runtime cascade is live across all curated palettes.

The demo proves both the **architecture** (runtime swap, slot
cascade, derivation) and the **concrete gallery** (the 10
palettes themes.md commits). Vanilla JS, no framework, no build —
same conventions as the rest of the project's wireframes (with
the [foundations wireframe-exemption](./sessions.md#wireframe-convention-exemption)
on monochrome).
