# Tokens

The visual identity contract. Tokens are the named values
components consume; themes provide the values; the structural
skeleton stays constant.

## Three classes

Tokens fall into three classes by who/what varies them:

- **Themeable.** Vary per active theme. Two sub-categories: color
  tokens (every theme overrides) and font-family tokens (most
  themes inherit defaults; opinionated themes override).
- **User-orthogonal.** Vary per user setting, independent of
  theme. Today: reader font-size scale (`--reader-font-scale`,
  per [`typography.md → Reader font-size setting`](./typography.md#reader-font-size-setting)).
- **Structurally locked.** Constant across themes and user
  settings. Type scale (sizes / weights / line-heights),
  component-internal padding, radii, motion durations + easing,
  iconography sizing, z-index strata.

The classification governs which authoring surface owns the value
and what migrates when when a theme or user setting changes.

## Naming convention

Semantic, not literal. `--bg-base`, not `--slate-50`. CSS-var
idiom (kebab-case, `--` prefix). The same name applies in:

- The runtime CSS-var application at the document root (web /
  Electron via RN Web).
- NativeWind 4's runtime theming (Expo native).
- The Tailwind config that exposes utility classes backed by
  these vars.

Each theme defines its own color literals and binds them to the
same semantic slots — a component reads `var(--bg-base)`; what
color shows up depends on the active theme. This is the standard
shadcn-style pattern; the project's stack note in
[`../../tech-stack.md`](../../tech-stack.md) commits to
"shadcn-style theme CSS vars."

## Color slots

V1 contract — **31 slots total.** Per-slot purpose, contrast
targets, state treatments, and
the accent-derivation algorithm live in [`color.md`](./color.md);
the inventory below is the slot list at a glance.

- **Backgrounds (5).** `--bg-base` (canvas), `--bg-raised`
  (cards / inputs / dialogs above canvas), `--bg-sunken` (input
  wells, code blocks, system-entry chrome), `--bg-overlay`
  (modal / popover surfaces), `--bg-disabled` (disabled-control
  surface).
- **Foregrounds (4).** `--fg-primary` (default text),
  `--fg-secondary` (less-emphasized text), `--fg-muted`
  (placeholders, low-emphasis labels), `--fg-disabled`
  (disabled-control text).
- **Accent group (3).** `--accent` (primary action / brand),
  `--accent-hover` (hover state on accent surfaces), `--accent-fg`
  (text rendered on accent backgrounds). When the active theme
  has `accentOverridable: true` and the user has customized
  accent, the entire accent group plus `--focus-ring` and
  `--selection-bg` (and `--landed-tint-share` on dark themes) is
  **derived from one input** — see
  [`theming.md → Accent override (opt-in)`](./theming.md#accent-override-opt-in)
  and
  [`color.md → Accent-derivation algorithm`](./color.md#accent-derivation-algorithm).
- **Semantic states (12).** `--success`, `--warning`, `--danger`,
  `--info`, each with its own `-fg` pair for text-on-state and a
  `-text` slot for the state's colour as text or an icon on a surface.
- **Borders (2).** `--border` (default), `--border-strong`
  (emphasis; hover, focus surrounds, table heads).
- **Focus (1).** `--focus-ring` — keyboard-focus indicator. Own
  slot; not aliased to `--accent` (themes get tone control).
- **Selection (1).** `--selection-bg` — text-selection background, and
  the landed entry card's tint after a jump
  ([`reader-composer.md → Loaded-set model`](../screens/reader-composer/reader-composer.md#loaded-set-model)).
  Dark themes also set `--landed-tint-share`, the share of
  `--selection-bg` the landed card's tint lays over the card. Each theme
  picks it so the peak stands out from its fainter card kind
  (`--bg-raised` or `--bg-sunken`) at least as far as default-light's
  tint from its `--bg-sunken` (OKLab ΔE); under an accent override on an
  accent-overridable dark theme,
  [`deriveAccent`](./color.md#accent-derivation-algorithm) derives it
  beside `--selection-bg` to hold the same floor (clamping to `100%` on
  near-canvas custom hexes). It is not a colour slot.
  Light themes paint the tint at full strength, so their
  `--selection-bg` is held to the same floor on both card kinds.
- **Pattern-driven (1).** `--recently-classified-bg` — row tint
  for the recently-classified pattern (per
  [`../patterns/entity.md`](../patterns/entity.md)). Two visual
  states (fresh + fading) render from this single slot — fading
  is the same color at 0.5 alpha. Spec in
  [`color.md → Recently-classified slot`](./color.md#recently-classified-slot).
- **State-layer tints (2).** `--tint-hover`, `--tint-press` —
  translucent layers of `--fg-primary` a neutral surface takes under
  hover and press.

The inventory is **extensible.** Future patterns may add their
own slots under the same convention (`--<pattern>-<role>`);
foundations records each addition's existence and the per-pattern
semantics.

## Font-family slots

Three slots — concrete default stacks locked at session 3 in
[`typography.md → Default font stacks`](./typography.md#default-font-stacks).

- `--font-reading` — body prose. **Load-bearing for the primary
  reading activity.** Default: serif system-stack (Charter / Iowan /
  Source Serif / Georgia / Cambria / Liberation / Noto / serif).
- `--font-ui` — chrome, labels, buttons, list rows. Default:
  `system-ui` chain.
- `--font-mono` — code, system-entry chrome, technical readouts
  (raw JSON viewer, delta log). Default: `ui-monospace` chain.

**A font token's value is a CSS stack.** A theme introducing a
custom font for `--font-reading` declares the bundled or preferred
face first and an RN-honored generic keyword (`serif` /
`sans-serif` / `monospace`) last — never a single name alone. On
web the browser walks the stack directly; on native a resolver
derives the single family name React Native requires from it (see
[`typography.md → Cross-platform font resolution`](./typography.md#cross-platform-font-resolution)).
The trailing generic keyword is not optional — it is the resolver's
fallback when no earlier entry resolves.

`--font-display` was evaluated and **skipped** at session 3 — v1
surfaces are covered by `--text-2xl` / `-3xl` against `--font-ui`;
no hero-scale typography demand emerged. Revisitable if a future
surface materializes.

## Structural slot families

Slot families exist in the contract; values are deferred to the
relevant session:

- **Type scale** (`--text-xs` / `-sm` / `-base` / `-lg` /
  `-xl` / `-2xl` / `-3xl`, paired `--leading-*` tokens, four
  `--font-weight-*` tokens at 400 / 500 / 600 / 700). Final scale
  locked at session 3 — see
  [`typography.md → Type scale + weights`](./typography.md#type-scale--weights).
- **Component-internal sizing — density-aware** (height-driven
  `--control-h-xs` / `-sm` / `-md` / `-lg` plus padding-driven
  `--row-py-xs` / `-sm` / `-md` / `-lg` and matching `--row-px-*`).
  Each token carries three variants keyed off active density
  (`compact` / `regular` / `comfortable`); cut at session 4,
  then reinstated — see
  [`spacing.md → Component-internal sizing tokens — density-aware`](./spacing.md#component-internal-sizing-tokens--density-aware).
- **Radii** (`--radius-sm`, `--radius-md`, `--radius-lg`,
  `--radius-full`). Locked at session 4 — see
  [`spacing.md → Radii vocabulary`](./spacing.md#radii-vocabulary).
- **Motion** (`--duration-fast`, `--duration-base`,
  `--duration-slow`, `--easing-standard`, `--easing-emphasis`).
  Locked at session 5 — see
  [`motion.md → Motion budget tokens`](./motion.md#motion-budget-tokens).
- **Iconography sizing** (`--icon-sm`, `--icon-md`, `--icon-lg`).
  Locked at session 5 — see
  [`iconography.md → Stroke weight + sizing scale`](./iconography.md#stroke-weight--sizing-scale).
- **Z-index strata.** Fixed scale (banner, sticky-header,
  popover, modal, toast). Session 1 reserves the names; values
  refine as components are built.

The general spacing scale uses Tailwind's utility-first model
(`gap-N` / `p-N` / etc.) rather than minted semantic tokens — see
[`spacing.md → Spacing usage — utilities first`](./spacing.md#spacing-usage--utilities-first)
for the rationale. The depth metaphor is **pure flat** — zero
shadow tokens; surfaces communicate elevation via color delta +
borders + a fixed backdrop scrim. See
[`spacing.md → Depth metaphor`](./spacing.md#depth-metaphor).
