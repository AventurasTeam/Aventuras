# Accent override `--landed-tint-share` mix space and derivation

- **Status:** Integrated (2026-11-30)
- **Date:** 2026-11-30
- **Resolves:** `Accent override --landed-tint-share mix space and derivation (M7.1)` in [`followups.md`](../followups.md#ux) (carried in [`roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)).

## Problem

Under an accent override (`app_settings.appearance.accentOverride` on an `accentOverridable: true` theme: `default-light` or `default-dark`), [`color.md → Accent-derivation algorithm`](../ui/foundations/color.md#accent-derivation-algorithm) derives `--selection-bg` from `--bg-base` and the user's accent (`0.20` on light, `0.30` on dark) and describes the mix space ambiguously as `"RGB (linear)"`.

Two problems surfaced when Slice 5.3's jump-landing tint (`--landed-tint-share`, held to `default-light`'s OKLab ΔE floor `≈ 4.68`) was checked against accent overrides:

1. **Frozen dark share breaks the floor under gamma-encoded sRGB mixing.** `default-dark`'s static `--landed-tint-share: 22%` was tuned for its hand-authored `--selection-bg` (`#1e3a8a`). With gamma-encoded sRGB mixing at `30%`, `default-dark`'s own curated blue `#2563eb` derives `#152852`, whose landed peak at `22%` drops to OKLab ΔE `2.34` on `--bg-raised` (`ai_reply`) and `3.9` on `--bg-sunken` (`user_action`), below the `4.68` floor (`1.85–2.79` across the curated swatches and neutral grey).
2. **Linear-light RGB mixing fails both modes.** Mixing in linearized sRGB fails `default-light`'s `4.68` floor on every curated swatch (`2.91–4.06`; even `#000000` reaches only `4.55`) AND fails `--fg-primary × --selection-bg ≥ 4.5:1` AA text readability on `default-dark` for pastels and bright custom hexes (`#fbcfe8` → `3.61:1`, `#bfdbfe` → `3.71:1`, `#ffffff` → `2.71:1`), while still failing `4.68` at `22%` on `indigo` (`4.66`) and `grey` (`3.82`).

`deriveAccent` and `accentOverride` application are not yet implemented in runtime code (`lib/db/app-settings/app-settings-schema.ts` stores `accentOverride`, while `ThemeProvider` and `scripts/themes-audit.ts` do not read it yet).

## Decision

1. **Mix space — gamma-encoded sRGB channel interpolation.** Lock `selectionBg` to linear channel interpolation in **gamma-encoded sRGB** (`Math.round(bg[i] * (1 - ratio) + acc[i] * ratio)` per 0–255 channel, matching CSS `color-mix(in srgb, ...)` and `registry.test.ts`'s `composite()`). Keep mode ratios `0.20` (light) and `0.30` (dark).
   - Light mode (`default-light`): all 7 curated swatches clear `LANDED_TINT_FLOOR` (`6.36–8.50`, `NEUTRAL_ACCENT` `#71717a` `5.71`; `blue` yields `#d2def9`, right beside authored `#dbeafe`), with `--fg-primary × --selection-bg` `≥ 12.08:1` across the entire gamut.
   - Dark mode (`default-dark`): `--fg-primary × --selection-bg` clears AA `4.5:1` across the entire hex gamut (worst case `#ffffff` = `6.64:1`), and all 7 curated swatches + neutral grey reach ΔE `8.16–13.08` at full strength, so deriving `--landed-tint-share` lifts every one cleanly to the `4.68` floor (`37%–45%`, grey `57%`).
2. **Fold `landedTintShare` derivation into `deriveAccent` via shared `lib/themes/core/oklab.ts`.**
   - Extract `srgbComposite`, `oklab`, `oklabDistance`, `LANDED_TINT_FLOOR` (computed from `default-light`'s authored `#dbeafe` vs `#f4f4f5`, `≈ 4.6789`, never a rounded `4.7` literal), and `deriveLandedTintShare(selectionBg, bgRaised, bgSunken)` into a small pure runtime module (`lib/themes/core/oklab.ts`) shared by `deriveAccent`, `registry.test.ts`, and `scripts/themes-audit.ts`.
   - `deriveLandedTintShare` scans whole percentages `1..100` in gamma-encoded sRGB compositing over `--bg-raised` and `--bg-sunken` and returns `pct / 100` for the smallest whole percent whose fainter card clears `LANDED_TINT_FLOOR`, clamping to `1` (`100%`) if unreachable.
   - Verified exact parity across all 7 authored dark themes (`default-dark` `0.22`, `catppuccin-mocha` `0.59`, `tokyo-night` `0.34`, `royal` `0.26`, `cyberpunk` `0.30`, `fallen-down` `0.16`, `aventuras` `0.63`).
   - Bright/pastel custom hexes on dark automatically dial down below `22%` (`#ffffff` → `18%`, `#fbcfe8` → `22%`) instead of shouting.
3. **Updated `deriveAccent` signature:**

   ```ts
   type DeriveAccentSurface = {
     mode: 'light' | 'dark'
     bgBase: string // active theme's --bg-base
     bgRaised: string // active theme's --bg-raised (dark landedTintShare)
     bgSunken: string // active theme's --bg-sunken (dark landedTintShare)
   }

   function deriveAccent(
     accent: string, // normalized 6-digit hex, e.g. "#7c3aed"
     surface: DeriveAccentSurface,
   ): {
     accentHover: string // → --accent-hover
     accentFg: string // → --accent-fg
     focusRing: string // → --focus-ring
     selectionBg: string // → --selection-bg
     landedTintShare?: number // → --landed-tint-share (dark themes only, fraction in (0, 1])
   }
   ```

   `selectionBg` is quantized to `#RRGGBB` first so `landedTintShare` runs on the exact painted color.

4. **Near-canvas custom hex posture (user decision).** Keep fixed `0.20` / `0.30` mix ratios, clamp dark `landedTintShare` to `1.0` (`100%`), add no extra `ColorPicker` warning beyond `--accent-fg × --accent < 4.5:1`, and document near-canvas custom hexes (near-white/pastel on light, near-black on dark) under `Known limitations` in `color.md`.
5. **Runtime theme application & WebView bridge parity:**
   - Pure `resolveThemeWithAccent(theme, accentOverride)` short-circuits (reference-equal) when `!theme.accentOverridable` or when `accentOverride` is absent/malformed (`#RGB` shorthand expanded to lowercase `#rrggbb`).
   - `ThemeProvider` accepts a reactive `accentOverride?: string | null` prop (driven from `appSettingsStore` in `app/_layout.tsx`).
   - **Web (`lib/themes/react/theme-provider.tsx`):** writes inline custom properties on `document.documentElement.style` for the 5 derived color tokens plus (on dark themes) `--landed-tint-share: ${Math.round(share * 100)}%`; calls `removeProperty` on clear, non-overridable theme switch, dark→light switch (`--landed-tint-share`), and unmount so `[data-theme="<id>"]` in `global.css` takes back over cleanly.
   - **Native (`lib/themes/react/theme-provider.native.tsx`):** passes `vars({ ...resolvedTheme.colors, ...(resolvedTheme.fonts ?? {}) })` to the root `<View>`.
   - **`useTheme()`:** `theme` exposes the effective resolved theme; `themes` stays the unmodified registry array so App Settings's `ColorPicker` `fallbackColor` reads the active theme's **authored** `--accent` rather than the active override.
   - **`'use dom'` WebViews (`ReaderDocument` and `ModelCardDocument`):** native hosts forward `accentOverride?: string` alongside `themeId` into each WebView's inner `<ThemeProvider>` so mobile jump-landing tints (`--selection-bg` + `--landed-tint-share`) and model-card links (`--accent`) honor the user's override.
6. **Invariants & `pnpm themes:audit` cleanup:**
   - Move the override landed-tint floor assertion onto `lib/themes/core/derive-accent.test.ts` (sweeping `CURATED_ACCENT_PALETTE` + `NEUTRAL_ACCENT` across all `accentOverridable` themes, plus bright/dark custom hex boundaries and `resolveThemeWithAccent`).
   - Fix the three leftover `3:1 selection-visibility` statements in `color.md` (`:346`, `:397`, `:529`) that contradicted `Author-judged signals` (authored `default-light` is `1.20:1`, `default-dark` is `1.85:1`), aligning Curated palette criterion 3 and `pnpm themes:audit` step 4 to `--fg-primary × --selection-bg ≥ 4.5:1` plus the OKLab ΔE landed-tint floor.

## Alternatives considered

- **Linear-light RGB mixing:** Rejected — fails `default-light`'s `4.68` floor on every curated swatch (`2.91–4.06`) and fails `4.5:1` AA text contrast on `default-dark` for pastels (`3.61–3.71`) and bright custom hexes (`2.71`).
- **OKLab `lerp` for `selectionBg`:** Rejected — requires inverse `oklabToSrgb` + gamut clamping, yields negligible hue benefit against neutral achromatic canvases (`#fdfdfd` / `#0e0f10`), produces dimmer dark selection tints (raising curated `landedTintShare` to `42%–54%`, grey `68%`), and diverges from CSS `color-mix(in srgb, ...)` used across `global.css`.
- **Separate `deriveLandedTintShare` helper outside `deriveAccent`:** Rejected — splits one atomic accent-override cascade across two functions every caller (`ThemeProvider` web/native, WebViews, audit script) would have to keep paired.
- **Adaptive `selectionBg` mix boost or extra `ColorPicker` warning on near-canvas custom hexes:** Rejected by developer — keeping fixed ratios + `100%` clamp + documented `Known limitation` matches the existing pure-black/white `accentHover` posture.

## Adversarial-pass findings

1. **CSS specificity & scoped `[data-theme]` isolation:** Inline custom properties on `document.documentElement.style` (`<html>`) win over `[data-theme="<id>"]` and `:root` on `<html>` (specificity `1,0,0,0` > `0,0,1,0`), while any nested scoped `[data-theme="<other>"]` subtree (e.g., `ThemeMatrix` Storybook cells) re-declares the slots on itself and overrides inheritance cleanly. Verified against `global.css:716-728` (`color-mix(in srgb, var(--selection-bg) var(--landed-tint-share), transparent)`).
2. **`srgbToLinear` threshold divergence (`0.04045` vs `0.03928`):** `lib/themes/core/contrast.ts:10` uses WCAG 2.0's `0.03928`, while `lib/themes/core/registry.test.ts:22` uses IEC 61966-2-1 / Ottosson OKLab's `0.04045`. Fractional composited channels in `srgbComposite` can land between those thresholds; `lib/themes/core/oklab.ts` must keep `0.04045` (not reuse `contrast.ts`'s helper) to preserve exact parity with all 7 authored dark themes.
3. **Second `'use dom'` WebView (`ModelCardDocument`):** `components/compounds/model-card-document.tsx:121` also mounts its own `<ThemeProvider initialThemeId={themeId}>` when `hostIsWebView` is true and styles links with `var(--accent)`. Forwarding `accentOverride?: string` there alongside `ReaderDocument` keeps mobile model-card links synced.
4. **Authored vs effective `--accent` in `ColorPicker`:** `docs/ui/patterns/color-picker.md:149` writes `fallbackColor={activeTheme.accent}`. Because `useTheme().theme` returns the effective overridden theme, `fallbackColor` must read the theme's authored `--accent` from the unmodified registry entry (preventing the dashed `Use theme accent` swatch from painting the active override).
5. **Wireframes & `parked.md`:** `docs/ui/screens/app-settings/app-settings.html` (`:1600-1619`) already matches (`fallback: theme's authored accent`, warning on `--accent-fg × --accent < 4.5:1`), and `docs/ui/foundations/theming.html` carries no accent-override derivation JS or `--landed-tint-share`. Zero HTML wireframe changes and no `parked.md` conflicts. No heading renames (zero inbound anchor impact).

## Integration plan

- **EDIT** [`docs/ui/foundations/color.md`](../ui/foundations/color.md)
  - `Final slot inventory` (Accent group + Selection bullets): note that accent override also derives `--landed-tint-share` on dark themes (`100%` clamp when unreachable).
  - `Accent-derivation algorithm`: update signature to `deriveAccent(accent, surface: DeriveAccentSurface)` returning `landedTintShare?: number`; clarify mix space as gamma-encoded sRGB channel interpolation (matching `color-mix(in srgb, ...)`); add output 5 (`landedTintShare`, shared `lib/themes/core/oklab.ts`, `0.04045` sRGB linearization, `LANDED_TINT_FLOOR`, `1..100` scan + `1.0` clamp); update `Constants summary`; update `Known limitations` (add `Near-canvas custom accent`, fix mid-luminance `bgBase` to reference the OKLab ΔE floor instead of `3:1`).
  - `Curated accent palette → Selection criteria`: replace criterion 3 (`selectionBg × bgBase ≥ 3:1`) with `--fg-primary × selectionBg ≥ 4.5:1` and landed-tint peak clearing `default-light`'s OKLab ΔE floor on both card kinds.
  - `Theme audit utility`: align step 4 derivation sweep to check `--accent-fg × --accent`, `--fg-primary × --selection-bg ≥ 4.5:1` (fixing `3:1` typo), and landed-tint OKLab ΔE floor via derived `landedTintShare`.
- **EDIT** [`docs/ui/foundations/tokens.md`](../ui/foundations/tokens.md#color-slots)
  - `Color slots` (Accent group + Selection bullets): note that dark accent overrides derive `--landed-tint-share` beside `--selection-bg` via `deriveAccent` to hold the same OKLab ΔE floor (`100%` clamp on near-canvas custom hexes).
- **EDIT** [`docs/ui/foundations/theming.md`](../ui/foundations/theming.md#accent-override-opt-in)
  - `Accent override (opt-in)`: add `--landed-tint-share` (dark themes only) to the cascade list, clarify gamma-encoded sRGB mix, document `resolveThemeWithAccent`, reactive `accentOverride` prop on `ThemeProvider` (inline `document.documentElement.style` + clean `removeProperty` on clear/switch/unmount on web; `vars(...)` on native; effective `theme` vs authored registry lookup for `fallbackColor`), and forwarding `accentOverride` to `'use dom'` WebViews (`ReaderDocument`, `ModelCardDocument`).
- **EDIT** [`docs/ui/screens/reader-composer/reader-composer.md`](../ui/screens/reader-composer/reader-composer.md#loaded-set-model)
  - `Where a jump lands`: note that on accent-overridable dark themes with an active override, `--landed-tint-share` is derived at theme-application time beside `--selection-bg`.
- **EDIT** [`docs/ui/patterns/reader-document.md`](../ui/patterns/reader-document.md#bridge-contract)
  - `Bridge contract`: name `accentOverride` alongside `themeId` in the host→document props list so mobile jump-landing tints honor the override.
- **EDIT** [`docs/ui/patterns/color-picker.md`](../ui/patterns/color-picker.md#consumer-wiring-shape)
  - `Consumer wiring shape`: update `fallbackColor` snippet from `activeTheme.accent` to the active theme's authored registry `--accent` so an active override never replaces the dashed `Use theme accent` swatch.
- **EDIT** [`docs/implementation/roadmap.md`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)
  - Mark the M7.1 accent-override `--landed-tint-share` carried deferral settled with pointer to this exploration record and canonical sections.
- **EDIT** [`docs/followups.md`](../followups.md#ux)
  - Remove the resolved `Accent override --landed-tint-share mix space and derivation (M7.1)` entry.

Renames: none. Patterns adopted: none. Wireframes: none.
Followups resolved: `Accent override --landed-tint-share mix space and derivation (M7.1)`.
Followups introduced: none.
Exploration record fate: keep as the historical record (update `Status` to `Integrated (2026-11-30)` on integration).
