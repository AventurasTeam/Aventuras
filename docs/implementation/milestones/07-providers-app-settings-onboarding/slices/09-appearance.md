# Slice 7.9 — Appearance

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.4](./04-app-settings-shell-session.md), for
  landing only: 7.4 registers the Appearance tab with a placeholder
  panel, which this slice's panel replaces
  ([C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session)).
  Everything else starts at once. The theme picker's `System` entry
  waits for the canon batch ([C12](../milestone.md#c12--canon-and-flips),
  R14).
- **Shares a file with Milestone 7b, unordered
  ([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).**
  `components/ui/chip.tsx` with
  [Slice 7b.4](../../07b-diagnostics-hub-probe/slices/04-hub-shell-calls-logs.md), which adds tones
  beside this slice's hit-slop change. The second to land rebases and
  keeps the other's lines. `app/_layout.tsx` is shared with
  that milestone's Slice 7b.1. If its Slice 7b.5 adds a migration, the
  one that merges second is regenerated.
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md):
  `app/_layout.tsx`, where 7c.2 mounts its lead picker's host, and the
  reader route, where it changes only the `AppActionsMenu` props. With
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md):
  `app-settings-schema.ts`, the defaults and the store, where 7c.5 adds
  the lore cap as a top-level key outside this slice's appearance block,
  and the migrations: of this slice's, one Slice 7.5 may add, one
  Milestone 7b's Slice 7b.5 may add, and 7c.5's (the lore cap column),
  whichever merges later is regenerated on top of the one already
  merged. With
  [Slice 7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md):
  7.4's tab registry and its test, 7.3's rehydrate test table and the
  `lib/actions/settings` barrel. The second to land keeps the other's
  lines (the last Acceptance criteria bullet).
- **Blocks:** [Slice 7.13](./13-onboarding-banners.md), whose Step 1
  renders this slice's theme and density pickers and commits through
  its setters.
- **Order-free meets:** with
  [Slice 7.10](./10-language-data-about-diagnostics.md), which adds the
  UI language to the reader document's props this slice owns
  ([C8](../milestone.md#c8--app-level-controls-and-the-diagnostics-gate)).
  The second to land rebases; the criterion is written "if the other
  has landed". The files C11 lists as shared without an order
  (`app/_layout.tsx`, the reader route and the reader document's prop
  types) rebase the same way, as does the embedder download dialog,
  where this slice passes the model card its accent.
- **Contracts:** provides C8's theme and density pickers, the root
  theme provider following the stored `themeId`, and the reader and
  model-card documents' settings props; consumes C3 (the Appearance
  entry 7.4 registers, whose panel and secondary-line reading this
  slice replaces);
  follows [C11](../milestone.md#c11--shared-files) (the appearance
  block of `app-settings-schema.ts`, and the milestone's one migration,
  which lands as this slice's first PR) and C12.

## Goal

Every value stored in `app_settings.appearance` applies, on desktop and
on Android, inside the reader's document too: the theme (with a `System`
entry), the accent override, the density, the reader font size and the
jump-to-bottom button. The slice delivers the App Settings · Appearance
tab, the theme and density pickers onboarding reuses, the setters behind
them, the accent derivation, the reader's reading-size opt-in,
density-aware hit slop with the phone row floor, and the retype of
`readerFontScale` with its data migration.

## Background

Appearance is one JSON column, parsed whole with the rest of the config
at boot; a parse failure stops boot at the recovery screen. Today the
root `ThemeProvider` seeds once from the stored theme id and persists
picks, and the reader reads `showJumpToBottom`. Nothing else applies:
both `DensityProvider`s keep `'default'` in local state, `accentOverride`
has no reader, `readerFontScale` is stored as a number where canon has a
four-step key, and the reader's prose sets no reading size for it to
scale. On Android the reader and the model card render in `'use dom'`
WebViews with their own JS context, so settings reach them only as props,
as the theme id does now. Appearance is an instant tab: each control
writes at once, with no Save bar (R4).

## Required reading

- [`theming.md → Switching mechanism`](../../../../ui/foundations/theming.md#switching-mechanism),
  [`→ Persistence`](../../../../ui/foundations/theming.md#persistence),
  [`→ Accent override (opt-in)`](../../../../ui/foundations/theming.md#accent-override-opt-in)
  and
  [`→ Translation of theme names`](../../../../ui/foundations/theming.md#translation-of-theme-names)
- [`themes.md → First-launch default`](../../../../ui/foundations/themes.md#first-launch-default)
  and
  [`→ Translation policy`](../../../../ui/foundations/themes.md#translation-policy)
- [`color.md → Accent-derivation algorithm`](../../../../ui/foundations/color.md#accent-derivation-algorithm),
  [`→ Curated accent palette`](../../../../ui/foundations/color.md#curated-accent-palette)
  and
  [`→ What it checks per theme`](../../../../ui/foundations/color.md#what-it-checks-per-theme),
  step 4's pairs, which `derive-accent.test.ts` enforces for the
  curated palette
- [`spacing.md → Density toggle`](../../../../ui/foundations/spacing.md#density-toggle),
  and
  [`→ Component-internal sizing tokens`](../../../../ui/foundations/spacing.md#component-internal-sizing-tokens--density-aware)
  for `IconAction`'s slop
- [`typography.md → Reader font-size setting`](../../../../ui/foundations/typography.md#reader-font-size-setting)
  and
  [`→ Sizes and line-heights`](../../../../ui/foundations/typography.md#sizes--line-heights)
- [`touch.md → Touch-target floor on phone`](../../../../ui/foundations/mobile/touch.md#touch-target-floor-on-phone)
- [`chips.md → Chip`](../../../../ui/patterns/chips.md#chip--square-toggleable),
  the tap-floor paragraph
- [`app-settings.md → APP · Appearance`](../../../../ui/screens/app-settings/app-settings.md#app--appearance),
  and
  [`→ Mobile expression`](../../../../ui/screens/app-settings/app-settings.md#mobile-expression)
  for the phone row's secondary line
- [`color-picker.md → Consumer wiring shape`](../../../../ui/patterns/color-picker.md#consumer-wiring-shape)
- [`forms.md → SwitchRow pattern`](../../../../ui/patterns/forms.md#switchrow-pattern)
  and
  [`→ Auto-derivation cascade`](../../../../ui/patterns/forms.md#auto-derivation-cascade)
- [`reader-document.md → Bridge contract`](../../../../ui/patterns/reader-document.md#bridge-contract)
- [`reader-composer.md → Jump buttons`](../../../../ui/screens/reader-composer/reader-composer.md#jump-buttons)
- [`onboarding.md → Step 1`](../../../../ui/screens/onboarding/onboarding.md#step-1--app-basics),
  the consumer of C8's pickers
- [`milestone.md → C3`](../milestone.md#c3--the-app-settings-shell-and-its-save-session),
  [`C8`](../milestone.md#c8--app-level-controls-and-the-diagnostics-gate),
  [`C11`](../milestone.md#c11--shared-files),
  [`C12`](../milestone.md#c12--canon-and-flips), and R4, R14 and the
  Sizes note under [Open questions](../milestone.md#open-questions)
- Lessons:
  [the expo-dom bridge keeps neither identity nor rejections](../../../lessons-learned/expo-dom-bridge-identity-and-rejections.md#how-to-apply),
  [rn-primitives' native Portal drops custom contexts](../../../lessons-learned/rn-primitives-portal-context.md#how-to-apply)
  and
  [Storybook viewport and `useTier`](../../../lessons-learned/storybook-viewport-usetier-async.md#how-to-apply)

## Scope: in

**The font-scale retype (the first PR).**

- `readerFontScale` becomes `'sm' | 'md' | 'lg' | 'xl'`, default `'md'`
  (`lib/db/app-settings/app-settings-schema.ts:13`), in
  `APP_SETTINGS_DEFAULTS` (`app-settings-defaults.ts:28`) and in the
  dataset seed (`lib/db/devtools/seed-dataset.ts:2184`). The schema
  tests that pin `1` and `1.2`
  (`lib/db/app-settings/app-settings-schema.test.ts:253,266`) move to
  keys. The density-rejection test (`:302-307`) passes
  `readerFontScale: 1` at `:305`; that value becomes `'md'`, or after
  the retype the font scale alone fails the parse and the test stays
  green with density validation removed.
- A data migration, generated with `drizzle-kit generate --custom` and
  journaled in `lib/db/migrations/migrations.js`, rewrites a stored
  `readerFontScale` that isn't one of the four keys. A stored number
  maps by its multiplier: `1` to `md`, `0.85` to `sm`, `1.2` to `lg`,
  `1.4` to `xl`. Anything else (another number, a JSON `null`, an
  unknown string) becomes `md`. It changes no other key, skips a row
  whose `appearance` isn't a valid JSON object (`json_valid` and
  `json_type` first, as migrations `0007` and `0024` do), and keeps one
  statement to a breakpoint chunk, which Android prepares as one.
- The two ship in one commit. The hydrate parses the whole config and
  fails to the recovery screen, whose one action resets every setting
  (`lib/stores/app-settings/app-settings.ts:103-110`), and
  `normalizeAppSettingsRow` never rewrites a stored value
  (`lib/actions/settings/normalize.ts:39-55`). A retype alone stops
  every existing database at boot.
- The two land as this slice's first PR, ahead of the rest (C11). The
  retype has no tie to 7.4 or to the canon batch, so a slice that later
  finds it needs a migration generates it after this one without
  waiting on the shell.

**Accent override.**

- `lib/themes/core/oklab.ts`: `srgbComposite`, `oklab`,
  `oklabDistance`, `LANDED_TINT_FLOOR` and `deriveLandedTintShare`,
  lifted from `lib/themes/core/registry.test.ts:9-35`, which then
  imports them. It keeps the `0.04045` linearization and does not reuse
  `contrast.ts`, whose threshold differs. `LANDED_TINT_FLOOR` is
  computed from Default Light's authored `--selection-bg` and
  `--bg-sunken`, never written as a literal.
- `deriveAccent(accent, surface)` and
  `resolveThemeWithAccent(theme, accentOverride)` in
  `lib/themes/core/`, as color.md and theming.md specify them, exported
  from the `lib/themes` barrel.
- Both `ThemeProvider`s take a reactive `accentOverride?: string | null`
  prop, and run the derivation once per theme and override, not per
  render.
  - Web (`lib/themes/react/theme-provider.tsx`): the five derived
    tokens, and `--landed-tint-share` on a dark theme, go inline on
    `document.documentElement.style`. Clearing the override, switching
    to a theme that isn't overridable, switching dark to light (the
    share) and unmounting each remove them. A provider removes only the
    properties it wrote, so a nested provider with no override
    (Storybook's per-story ones,
    `components/dev/entry-card-dev-document.tsx`) never strips the
    root's.
  - Native (`theme-provider.native.tsx`): `vars()` from the resolved
    theme.
  - Both: `useTheme().theme` is the effective theme, and `themes` stays
    the registry.
- `app/_layout.tsx` (`:99-111`) passes the stored override, subscribed
  to the store.

**Theme.**

- The root `ThemeProvider` follows the store's `themeId` (C8). Today
  it reads the id once, in a `useState` initializer
  (`lib/themes/react/theme-provider.tsx:22-24`), and only `setTheme`
  changes the active theme (`:25-32`), so a write through
  `setAppearanceThemeId` shows only after a relaunch. After this slice a
  setter write applies at once with no remount and no `setTheme` call,
  whoever writes it: this tab, or 7.13's Step 1 on `Next`. Both
  platforms' providers change, and `app/_layout.tsx` (`:100-110`)
  passes the stored id, subscribed to the store.
- `'system'` is a value the root follows: it applies the theme matching
  the OS scheme as read when the stored id changes to it, and at boot.
  `setTheme` drops it today with every id outside the registry
  (`theme-provider.tsx:27`, `.native.tsx:28`). A store rehydrate that
  leaves `themeId` unchanged doesn't re-read the OS scheme; live
  following stays [parked](../../../../parked.md#os-darklight-follow).
- `setTheme` stays for the providers with no store, which follow their
  `themeId` prop through it: the reader and model-card documents, the
  dev entry-card document and Storybook's. The root's `onThemeChange`
  write-back loses its last use, since picks write through the setter
  first.
- `Theme` gains `nameKey?: string` (`lib/themes/types.ts:50-66`).
  Default Light, Default Dark, Parchment and Aventuras declare one. One
  display-name helper gives `System` for `'system'` and for an id the
  registry doesn't hold, `t(nameKey)` when a theme declares one, and
  `name` otherwise; the picker and the tab's phone secondary line both
  read through it.

**Density.** Both `DensityProvider`s
(`lib/density/react/density-provider.tsx:12-28`,
`.native.tsx:17-34`) apply the stored `appearance.density` from their
first commit and follow later writes; `app/_layout.tsx` passes it. The
recovery screen's providers, which have no store, keep `'default'`, and
Storybook's `DensityApplier` keeps driving the provider locally.

**Reader font size.**

- `global.css`'s `:root` gains `--reader-font-scale: 1`,
  `--leading-reading-multiplier: 1`, and the `--leading-*` tokens
  typography.md names for the sizes the opt-in uses (`--leading-lg` is
  28 px). None exists today, and canon's calc is invalid without them.
- One owner writes `--reader-font-scale` on the document root from the
  stored key, through one table from key to multiplier (typography.md's
  four steps). It mounts at the app root, which covers the reader on
  web and Electron, and in the reader document, which covers Android.
  Where there is no `document` it does nothing. Suggested home:
  `lib/themes`, through its barrel.
- The reader opts in. Prose computes its size as
  `calc(var(--text-lg) * var(--reader-font-scale))`, with typography.md's
  three-term line height: plain prose (`.narrative-html`,
  `components/compounds/entry-card.tsx:945-953`) and rich entries (the
  shadow host, `rich-entry-content.tsx`), on every entry kind, the
  streaming card included. The entry meta line scales by the same
  factor. Chrome keeps its locked size. The opt-in sits in shared reader
  code, so one change covers both documents. Which sites count as meta
  and chrome is under [Open questions](#open-questions).
- This changes the default look: prose renders at 18 px (`--text-lg`)
  at `md`, canon's figure, where it inherits the browser's default size
  today. The milestone records it under
  [Open questions](../milestone.md#open-questions) (Sizes).

**The documents' props (C8).** Pinned here so 7.10, and a split of this
slice, build against them:

```ts
// components/reader/reader-document.tsx, beside themeId
accentOverride: string | null
density: DensityValue // the host's resolved density
readerFontScale: ReaderFontScale // 'sm' | 'md' | 'lg' | 'xl'

// components/compounds/model-card-document.tsx, beside themeId
accentOverride: string | null
```

- The reader document hands the accent to its inner `ThemeProvider`,
  the host's resolved density to its inner `DensityProvider`, and the
  key to the font-scale owner. Inside the WebView, `'default'` resolves
  against the WebView's own width (`hooks/use-tier.ts:18-21`), so
  forwarding the setting could disagree with the host; the resolved
  value can't.
- The model-card document renders no reader content and mounts no
  `DensityProvider` (`model-card-document.tsx:90-131`), so it takes the
  accent alone, as theming.md names it and C8 pins.
- `null`, not an absent key: the bridge sends each emission as JSON,
  and `null` says "cleared" in every one.
- The hosts (`app/reader-composer/[branchId].tsx:2156-2160`,
  `components/compounds/embedder-download-dialog.tsx:298-301`) read the
  values from the store, subscribed, so a change re-emits without the
  document reopening.

**Hit slop and the phone floor.**

- `CHIP_HIT_SLOP` (`components/ui/chip.tsx:10`) becomes a
  density-aware helper shared by `Chip` (`:88`), `BrowseChip`
  (`components/reader/rail/browse-chip.tsx:32`), `ChapterChip`
  (`components/reader/chapter-chip.tsx:31`) and `BranchChip`
  (`components/reader/branch-chip.tsx:38`):
  `{ top: 6, bottom: 6, left: 4, right: 4 }` at compact, 4 on every
  side at regular and comfortable. The comment above it
  (`chip.tsx:8-9`) explains a fixed 4 from regular's 36 px height; it
  is rewritten for the table, keeping why the side slop stays 4 (it
  stays inside half a `gap-2` row, so neighbours' slop never overlaps).
- `IconAction`'s `HIT_SLOPS` (`components/ui/icon-action.tsx:100-107`)
  takes a compact table: vertical 11, 10 and 8 with horizontal 10, 8
  and 6, for `sm`, `md` and `lg`. Regular and comfortable keep 10, 8
  and 6 on every side. The comment above it, which says compact needs
  no floor, goes.
- `SwitchRow` (`components/compounds/switch-row.tsx:49-57`) holds a
  44 px minimum height on phone at every density (`min-h-touch`), and no
  floor on tablet or desktop. Wiring density is what first lets compact
  reach a phone, and the Appearance and Diagnostics tabs are built from
  this row.

**Setters.** In `lib/actions/settings/appearance.ts`, through
`mergeAppearance` (the write, then the rehydrate), exported from the
`lib/actions` barrel: the density, the reader font scale,
`showJumpToBottom`, and the accent override. Setting the accent stores
lowercase `#rrggbb`, and `#RGB` input expands. Clearing it removes the
key: a `null` in a `json_patch` patch deletes it
(`lib/actions/settings/json-write.ts:13-23`), and the patch type admits
`null` for that optional key alone. `setAppearanceThemeId` stays and
takes `'system'`. 7.13's Step 1 commits through these setters.

**The pickers (C8).** A theme picker and a density picker, each taking a
`value` and an `onChange` and writing nothing. Suggested home:
`components/compounds/`, since onboarding and App Settings both host
them.

- Theme: a dropdown, `System` first (stored `'system'`, the default,
  R14), then the registry in its order. The value is the stored id; an
  id the registry doesn't hold shows `System`, which is how boot treats
  it.
- Density: `Default`, with the description "Compact on desktop, Regular
  on phone and tablet", then `Compact`, `Regular` and `Comfortable`.
  Select's cascade picks the render mode.

**The Appearance tab.** 7.4 registers it under APP as an instant tab
with a placeholder panel (C3); this slice replaces the panel with
`components/compounds/appearance-settings-panel.tsx`, beside the
diagnostics panel, and edits no other registry entry. Each control
writes through its setter at once. Order: Theme, Density, Reader font
size, Accent override, the jump-to-bottom switch.

- The secondary line. 7.4's entry already fills canon's
  `Appearance → <theme name>` with the resolved theme's name, so a
  stored `'system'` reads as the theme it resolved to, never `System`.
  This slice routes that reading through the display-name helper, given
  the resolved theme, so a `nameKey` theme's name comes through `t()`.
- Reader font size: a `Select` with `mode="segment"` over `S`, `M`, `L`
  and `XL`. Canon pins a segment; the cascade alone would pick a
  dropdown at four options.
- Accent override, shown only while the active theme is
  `accentOverridable`; the stored value stays when it hides. A
  `ColorPicker` over the curated palette, whose `fallbackColor` is the
  active theme's authored `--accent` read from the registry, never from
  `useTheme().theme`, labelled `Use theme accent`. Its `customWarning`
  runs `deriveAccent` and warns, without blocking, when `--accent-fg`
  on `--accent` falls below 4.5:1.
- The jump-to-bottom switch: a `SwitchRow` over `showJumpToBottom`,
  which the reader already reads
  (`app/reader-composer/[branchId].tsx:1988`).
- All copy goes through `t()` in `locales/en/settings.json`.

**Canon and stale notes this PR edits (C12).**

- `app-settings.md → APP · Appearance`: the panel order above, `System`
  as the theme picker's first entry, the font size control as a segment,
  and the jump-to-bottom switch with its copy. `app-settings.html`'s
  Appearance pane matches: the `System` entry, the segment, the switch.
- `theming.md → Persistence`: `showJumpToBottom` and
  `readerRailCollapsed` join the shape, "tab lands with M7.1" goes, and
  the write path reads as shipped.
- `typography.md → Reader font-size setting`: the root variable's owner
  and the opted-in sites.
- `reader-document.md → Bridge contract`: `accentOverride`, `density`
  and `readerFontScale` named where it says "token values, and other
  settings-derived flags".
- `reader-composer.md → Jump buttons`: "DB-only until the M7.1
  appearance tab exposes the toggle" points at the tab instead.
- The comment at `app-settings-schema.ts:14`, "DB-only until the
  appearance tab exposes it (M7.1)", goes.

## Scope: out

- Onboarding's Step 1, which renders the pickers and holds their values
  until `Next`, and the root gate:
  [Slice 7.13](./13-onboarding-banners.md).
- The language picker, applying the UI language (R22: stored at once
  and shown at the next start in App Settings, at once in onboarding),
  the rebuild of the app's tree that onboarding applies it with, and
  the `uiLanguage` prop on the reader document:
  [Slice 7.10](./10-language-data-about-diagnostics.md). Step 1's call
  to that rebuild: [Slice 7.13](./13-onboarding-banners.md).
- The shell; the tab registry with all nine entries and their
  placeholder panels; the secondary-line slot and Appearance's line
  showing the resolved theme's name; the rail rows' 44 px phone floor:
  [Slice 7.4](./04-app-settings-shell-session.md). The Language row's
  line: [Slice 7.10](./10-language-data-about-diagnostics.md).
- The phone floors of `ListRow`, `Button` `sm`, `Input` and `Select`,
  and `IconAction` under the floor inside the reader document, where
  RN-Web drops `hitSlop`: the M9.5 entries under
  [roadmap → M9](../../../roadmap.md#m9--storybook--per-surface-visual-polish--ship-gate).
- Followups that no slice owns, each an entry under
  [`followups.md → UX`](../../../../followups.md#ux) (the milestone's
  [Open questions](../milestone.md#open-questions) name the first
  three):
  - the reading face (`--font-reading`) on reader prose, which doesn't
    use it today, so two themes' bundled fonts never show;
  - falling back to default appearance on a malformed blob
    ([`theming.md → Backup / restore`](../../../../ui/foundations/theming.md#backup--restore--invalid-themeid)),
    where code sends the whole config to the recovery screen;
  - binding the status-bar style to the theme's mode
    ([`platform.md → Status bar style`](../../../../ui/foundations/mobile/platform.md#status-bar-style));
  - `pnpm themes:audit`'s derivation sweep (color.md's step 4);
    `scripts/themes-audit.ts` has none today. Its CI half, the curated
    palette and `NEUTRAL_ACCENT` in `derive-accent.test.ts`, stays here;
  - `Theme.leadingMultiplier` and its write at theme application. Every
    v1 theme ships `1.0`
    ([`themes.md`](../../../../ui/foundations/themes.md#leadingmultiplier-per-theme)),
    so the root default of 1 this slice adds renders the same.
- Scaling short-form prose outside the reader:
  [parked](../../../../parked.md#reader-font-size-scaling-generalized-to-all-body-prose).
- Story Settings · About's accent color, which already ships on the
  same `ColorPicker`.

## Acceptance criteria

- `lib/db/__tests__/migrate-m7-reader-font-scale.test.ts`, under both
  `migrateLikeDesktop` and `migrateLikeAndroid`: rows holding
  `readerFontScale` `1`, `0.85`, `1.2`, `1.4`, `3`, `null` and `'lg'`
  come out `md`, `sm`, `lg`, `xl`, `md`, `md` and `lg`; their other
  appearance keys are unchanged; a row whose `appearance` isn't a JSON
  object is untouched and doesn't abort the run; every migrated row
  passes `appSettingsConfigSchema.safeParse`; and the tag is in the
  journal and in `migrations.js`. `pnpm db:check` and
  `pnpm db:check:format` pass.
- `lib/db/app-settings/app-settings-schema.test.ts`: the defaults and
  explicit-values cases pin `'md'` and a key where they pinned `1` and
  `1.2`; the density-rejection case passes `readerFontScale: 'md'` and
  turns red when density validation is removed (mutation check).
- The slice's first PR holds the retype, the migration, its test and
  the schema test's moved cases, and nothing that waits on 7.4 or the
  canon batch (C11). Before it
  merges, a development database created on `main` before it boots
  past migrations to the story list (manual, on desktop, recorded in
  Implementation notes).
- `lib/themes/core/derive-accent.test.ts`: every
  `CURATED_ACCENT_PALETTE` swatch and `NEUTRAL_ACCENT`, on every
  `accentOverridable` theme, gives `--accent-fg` on `--accent`,
  `--accent-fg` on `--accent-hover` and `--fg-primary` on
  `--selection-bg` at 4.5:1 or more, and a landed tint at or over
  `LANDED_TINT_FLOOR` on both card kinds (at full strength on a light
  theme, at the derived share on a dark one). On Default Dark,
  `#000000` clamps the share to 1 and `#ffffff` derives a share under
  `0.22`. `#RGB` input expands; an absent or malformed override, and any
  override on a theme that isn't overridable, return the same theme
  object.
- `lib/themes/core/registry.test.ts` imports its OKLab helpers from
  `oklab.ts`, and `deriveLandedTintShare` over each authored dark
  theme's `--selection-bg`, `--bg-raised` and `--bg-sunken` returns that
  theme's authored `landedTintShare`.
- `lib/themes/react/theme-provider.test.tsx` (jsdom):
  - an override on Default Dark puts the five tokens and
    `--landed-tint-share` inline on `<html>`;
  - clearing it, switching to Parchment and unmounting each remove all
    six; switching to Default Light removes the share and keeps the
    five;
  - a nested provider with no override, mounted and unmounted inside,
    leaves the outer provider's properties in place;
  - `useTheme().theme.colors['--accent']` is the override while the
    `themes` entry keeps the authored accent;
  - with the root provider mounted against the store, a setter-only
    write of `parchment` (no `setTheme` call) sets
    `data-theme="parchment"` on `<html>` without a remount;
  - with the OS dark, a setter write of `'system'` applies Default Dark;
    a rehydrate that leaves `themeId` at `'system'` keeps the active
    theme after the OS scheme flips;
  - a provider with no store still follows its `themeId` through
    `setTheme`, as the documents' providers do.
- `lib/density/react/density-provider.test.tsx` (jsdom): mounted with a
  stored `compact`, `document.body` carries `data-density="compact"` at
  the first commit; a later stored `comfortable` re-applies without a
  remount.
- `lib/actions/settings/appearance.test.ts`: each new setter writes its
  key, leaves the other appearance keys as they were, and rehydrates the
  store. Clearing the accent leaves no `accentOverride` key in the row
  (not a stored `null`). `#ABC` stores `#aabbcc`.
- A hit-slop unit test beside the helpers, for each density: the chip's
  visible height (`--control-h-xs` from `densityTokens`) plus its top and
  bottom slop reaches 44 px, and its left and right slop are 4; each
  `IconAction` size's visible height plus vertical slop reaches 44 px,
  with compact's horizontal slop 10, 8 and 6. A mutation of any one
  value turns it red.
- `components/compounds/switch-row.stories.tsx`: at a phone viewport and
  compact density the row measures at least 44 px tall; at a desktop
  viewport and compact density it carries no minimum height.
- A reader story (in `components/reader/reader-surface.stories.tsx` or
  `components/compounds/entry-card.stories.tsx`): with
  `--reader-font-scale` at 1.4 on the root, a plain entry's prose and a
  rich entry's text compute 25.2 px; at 1 they compute 18 px; the action
  cluster's buttons and the `You` badge keep their size at both.
- A unit test beside the theme display-name helper: `System` for
  `'system'` and for an unknown id, the translated name for a theme with
  a `nameKey`, and `name` for one without.
- Picker stories: the theme picker lists `System` first and then the ten
  themes, shows `System` selected for `'system'` and for an unknown id,
  renders a `nameKey` theme's name through `t()`, and its `onChange`
  writes nothing to the database. The density picker shows `Default`
  with its description.
- A play in App Settings' phone shell story (7.4's, rendering the
  registry): with Parchment's `nameKey` string replaced in the story's
  i18n resources, a stored `parchment` makes the Appearance row's
  secondary line read the replacement, which only a read through the
  helper can produce.
- `components/compounds/appearance-settings-panel.stories.tsx`: the
  accent row is absent on Parchment and present on Default Light; while
  an override is set, the fallback swatch shows Default Light's authored
  accent; a custom hex under 4.5:1 shows the warning and still applies;
  the font size control is a four-option segment.
- `e2e/tests/appearance.spec.ts`, from the story list into App Settings
  · Appearance:
  - picking Parchment, a theme `'system'` never resolves to, sets
    `<html data-theme="parchment">` before any restart;
  - then picking Compact, `XL`, Default Light, a curated swatch,
    `Use theme accent`, the switch off, and `System` leaves the
    `appearance` column holding `compact`, `xl`, `'system'`, `false`
    for `showJumpToBottom`, and no `accentOverride` key;
  - before any restart, `<body>` carries `data-density="compact"`, the
    root's computed `--reader-font-scale` is `1.4`, and while the swatch
    is set the root's inline `--accent` is that swatch;
  - after a relaunch on the same profile, `data-density="compact"` is on
    `<body>` once the story list shows.
- On the slot's Android emulator (manual, recorded in Implementation
  notes): with compact, `XL`, a curated accent on Default Dark and the
  jump button off, the reader document's prose is scaled, a jump
  landing's tint takes the accent, the jump button stays hidden when
  scrolled up, and an embedder model card's links take the accent. A
  change made in App Settings over an open story shows in the reader on
  Back, without reopening the story.
- On desktop (manual smoke through the `electron-app` MCP, recorded in
  Implementation notes): the same four values show in the reader.
- If [Slice 7.10](./10-language-data-about-diagnostics.md) has landed:
  the reader document carries its `uiLanguage` beside this slice's
  three props, and both slices' tests pass after the rebase.
- `pnpm lint`, `pnpm typecheck`, `pnpm format:check`,
  `pnpm compiler:check`, `pnpm lint:docs` and `pnpm test:run` pass.

- **With Milestone 7b** ([Milestone 7b →
  C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).
  If [Slice
  7b.4](../../07b-diagnostics-hub-probe/slices/04-hub-shell-calls-logs.md)
  has landed: `Chip` keeps `tone` and its filled and outlined rule, and
  the tone stories pass beside this slice's hit-slop cases. If [Slice
  7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md) has
  landed: `app/_layout.tsx` still mounts the main-log bridge. If [Slice
  7b.5](../../07b-diagnostics-hub-probe/slices/05-delta-log.md) added a
  migration and merged first, this slice's migration is regenerated on
  top of it.

- **With Milestone 7c** ([Milestone 7c →
  C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
  If [Slice
  7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
  has landed: `app/_layout.tsx` keeps `<LeadPickerHost />` right after
  `<ChapterOverlaysHost />`, beside this slice's appearance props on
  `ThemeProvider`; and the reader route's `AppActionsMenu` keeps 7c.2's
  `gateReason` prop and
  `closeChapter={{ branchId, canClose: chapterProgress.canClose }}`
  (`:2121` today), which this slice's diff doesn't touch. If [Slice
  7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
  has landed: `app-settings-schema.ts`, the defaults and the store keep
  `closeLoreCreateCap` as a top-level key beside the appearance block,
  `DEFAULT_SNAPSHOT` and `getAppSettings` keep its field; and if 7c.5's
  migration, or one Slice 7.5 added, merged first, this slice's
  migration is regenerated on top of it, and `pnpm db:check` passes. If
  [Slice
  7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md)
  has landed: the registry keeps Memory and Composer as form tabs, with
  `composer` in the rail after `memory` and their panels
  `StoryDefaultsMemoryPanel` and `StoryDefaultsComposerPanel`, and its
  test keeps 7c.9's assertions beside this slice's Appearance entry;
  `rehydrate-invariant.test.ts` keeps one row per 7c.9 operation kind;
  and `lib/actions/settings/index.ts` keeps 7c.9's exports.

## Tests

- **Unit, `--project unit`.** The migration test, under both runners;
  the schema test's moved cases; `derive-accent.test.ts` and
  `registry.test.ts`; the two provider tests (jsdom), the theme
  provider's following the store among them; `appearance.test.ts`; the
  hit-slop test; the theme display-name helper; and the key-to-
  multiplier table against typography.md's four literals.
- **Storybook.** The two pickers, the Appearance panel and its phone
  row's secondary line, `SwitchRow`'s phone floor, and the reader's font
  scale. A phone story waits on the tier per the `useTier` lesson when
  its play resizes the window itself.
- **E2E.** `appearance.spec.ts`: one happy path through the tab, the
  database first, and the one seam no cheaper layer reaches, the stored
  values applied at the app root at once and again at boot.
- **Manual.** Android on the slot's emulator, for the reader and model
  card documents and the native providers, which jsdom can't run; the
  desktop smoke.
- **Mutation checks.** The slop values, the provider's
  remove-only-its-own rule, the migration's mapping, the root provider
  following the store (put back the read-once initializer and the
  setter-only test turns red), and the schema's density validation.
  Copy a file
  aside and restore it with `cp`; never `git stash`. Don't derive an
  expected value from the constant under test.

## Open questions

None open. The three planning questions are settled in Implementation
notes: which reader sites scale and `useDensity()` outside a provider
under [Developer decisions](#developer-decisions); the size held at 19
tasks, with no split.

## Implementation notes

Shipped as two stacked PRs: the `readerFontScale` retype with its data
migration `0026_m7_reader_font_scale` alone (C11), then everything else.

### Developer decisions

- **Which reader sites scale (D1, Open question 1).** Prose of
  `user_action`, `ai_reply`, `opening` and the streaming card, plain
  (`.narrative-html`) and rich (the shadow host); the world-time footer
  label; the expanded reasoning block; the edit-mode textarea (a
  className from the entry card, never a `Textarea` change); and system
  entries' text, the body and the held-text quote. Locked: the head row,
  the cut-off and content-edit notices, the world-state, token and
  prompt-section panels, the action cluster, and a system entry's
  held-text label, copy action and fix, retry and dismiss buttons. This
  overrides the recommendation to keep system entries locked: a reader
  who set `XL` must be able to read an error notice in the stream.
- **`useDensity()` outside a provider (I1, Open question 2).** It still
  throws, and every path mounts a provider (the root, the recovery
  screen, both reader documents, Storybook's preview). `Chip`,
  `IconAction` and the three reader state chips now read it for their
  density-aware hit slop, so a component test rendering one needs a
  `DensityProvider` (none did at merge).
- **The rest of the planning choices** (I2–I8) were accepted unchanged.
  The ones a later slice builds on:
  - The root `ThemeProvider` follows a `themeId` prop and re-reads the
    OS scheme only at mount and when the id changes; `onThemeChange` is
    gone. Storeless providers keep `initialThemeId` + `setTheme`. The
    store subscriptions live in `AppearanceProviders` in
    `app/_layout.tsx`; the recovery branch keeps bare providers.
  - `:root` carries px `--leading-xs/sm/lg`, `--reader-font-scale` and
    `--leading-reading-multiplier`; the unused unitless
    `--leading-tight/base/loose` are deleted, so canon's 24 px
    `--leading-base` can land later without a silent collision. Scaled
    sites use the `text-reader-xs/sm/lg` utilities, registered with
    tailwind-merge's `font-size` group (unregistered, `cn` drops the
    color class beside them).
  - Theme `nameKey`s are `settings:themes.<camelId>`, typed as the
    closed `ThemeNameKey` union; themes.md and theming.md now say so.
  - `setAccentOverride` normalizes to lowercase `#rrggbb` and throws on
    anything else; `null` clears the key. The schema stays
    `z.string().optional()` on read, so a malformed stored value falls
    back to the authored accent instead of failing boot.
  - `ThemePicker` and `DensityPicker` are bare and controlled: the host
    wraps each in `FormRow` and writes. Density renders as a radio
    group on every tier (`Default` carries a description), so
    onboarding's Step 1 text and both wireframes draw it that way.
- **A write that lands stale (R7, slice review).** The appearance
  setters follow C2: a write that lands but can't be re-read throws
  `AppSettingsStaleStoreError`, through `rehydrateOrThrowStale`. The
  Appearance tab shows `settings:save.stale` for it, never the failure
  toast. The rail's collapse toggle shares the helper and treats it as
  a landed write: the toggle stays shown and it logs
  `rail_pref_write_stale` at warn, since the rail's canon says nothing
  of a stale copy. 7.13's Step 1 inherits the error (its Open
  questions).
- **The reading leading as a ratio (R8, slice review).** typography.md's
  Scale cascade states the reading line height as its pair's unitless
  ratio (`calc(28 / 18 * var(--leading-reading-multiplier))`), so text
  a reply sizes up inline inherits it as a factor instead of the body's
  28 px. The `text-reader-*` utilities, `.narrative-html` and the
  rich-entry host follow; a unit test ties each restated ratio to its
  px tokens. The rich-entry heading rule (`line-height: 1.25`) is gone,
  its story kept as the pin.

### Provisional choices

The slice coordinator made this call; the developer confirms it at
review.

- **A `System` pick over an unregistered stored theme id.**
  `ThemePicker` shows System for an id the registry lacks, and
  `Select` drops a pick equal to the displayed value, so picking System
  there writes nothing. Left as is: the root resolves an unknown id to
  the OS scheme's theme, as it does `'system'`, so nothing visible
  changes. Filed in triage with the fix shape: a repeat-detection value
  on `Select`, or the picker writing `'system'`.

### Device and desktop checks

At the slice's head, on worker slot 2:

| Check                                 | Result                                                                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full local gates (one pipefail chain) | pass; `pnpm test:run` 1113 files, 22583 tests                                                                                                                             |
| Full E2E                              | 278 passed, 2 skipped (opt-in specs), none flaky                                                                                                                          |
| Desktop: `XL`, `#16a34a`, Compact     | scale `1.4`, prose 25.2 px, inline `--accent` `#16a34a`, share 38%; density is shown by the E2E's Comfortable-first check, since desktop's `'default'` also reads compact |
| Desktop: jump button                  | shown scrolled up with the switch on, absent with it off                                                                                                                  |
| Android: reader document              | scale `1.4`, prose 25.2 px, density `compact` (phone default reads `regular`), `--accent` `#16a34a`, `--selection-bg` `#103b21`, share 38%                                |
| Android: landing tint                 | the landed card is tinted green                                                                                                                                           |
| Android: jump button                  | present with the switch on, absent after turning it off over the open story, with the document's `performance.timeOrigin` unchanged (took the change as props, no reload) |
| Android: model card links             | all 13 `rgb(22, 163, 74)`                                                                                                                                                 |

Two notes for whoever reruns these. The model-card WebView mounts only
for a `model-card` license (EmbeddingGemma); MiniLM's Apache card is a
plain scroll view. The settings deep link onto the Appearance tab takes
two Backs to return to the reader (tab, then the settings list).

### Filed

Findings from the run went to [`triage.md`](../../../triage.md). The
scaled edit textarea's line cap and the `System` pick above follow from
this slice's choices; the rest predate it: curated swatches announced by
hex, accent selection criterion 2 failing seven pairs, a nested
storeless provider's leftover `data-theme`, spacing.md's `data-density`
target, the `--font-weight-*` name drift, the dev entry-card document
ignoring the stored appearance, `min-h-touch` missing from
tailwind-merge, forms.md's SwitchRow drift, and `Select`'s radio rows,
segment and `md` trigger lacking a phone touch floor. A schema-rejected
`readerFontScale` stopping boot joined the existing
[followup](../../../../followups.md#ux) on a malformed appearance value.

### Migration boot check

A development database created on `main` (`6b552bcf9`, seeded on a
worker slot) held `appearance.readerFontScale: 1` with 26 migrations
applied. Desktop at the retype's head booted past migrations to the
story list, not the settings recovery screen; afterwards the database
held `readerFontScale: 'md'` with 27 migrations applied and every other
appearance key unchanged.

The step ships no `meta/0026_snapshot.json`: no hand-written step does
(`0013`, `0014`, `0017`, `0022`, `0024`), and drizzle-kit diffs the next
generation against the latest snapshot on disk. drizzle-kit's `--custom`
run rewrote `migrations.js` without its header comment, which prettier
doesn't restore; it was put back by hand.
