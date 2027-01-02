# Navigation paradigm

How mobile users move around the app. Pins top-bar shape across
tiers, the reader-only chip strip on phone, the cross-surface
navigation model (which inherits from desktop), and how the
existing stack-aware Return + Settings-icon scope rules carry over
to mobile.

This file is session 2 of the mobile-foundations multi-session pass
(per [`./sessions.md → Session list`](./sessions.md#session-list)). Sister to
the [responsive contract](./responsive.md) — that file owns tier
boundaries and artifact strategy; this file owns chrome shape and
nav model.

## What this contract pins

- **Phone gets a slim single-row top bar plus a reader-only chip
  strip.** No bottom tabs, no left-side drawer. The eight-element
  desktop chrome is split vertically — icons + truncated title in
  the top bar, chapter/time/branch chips on a slim strip below.
- **Tablet inherits desktop chrome verbatim.** At 640–1023 px the
  full single-row top bar fits.
- **Cross-surface nav uses the desktop model on every tier.**
  Actions menu for direct surface jumps; right-rail Browse →
  peek → "Open in panel" for entity-level cross-surface. No
  phone-only nav mechanism added.
- **Stack-aware Return inherits unchanged** — the existing rule
  in [`../../principles.md → Stack-aware Return`](../../principles.md#stack-aware-return)
  already covers empty-stack-confirm before exit, which is the
  case mobile most needs (system back from a perceived-home
  surface).
- **Settings-icon scope inherits unchanged** — `⚙` for App
  Settings on app-level surfaces, `⛭` for Story Settings on
  in-story surfaces, App Settings reachable from in-story via
  Actions menu.

## Top-bar shape across tiers

### Phone (`< 640 px`)

Single-row top bar with icons + truncated title. Reader-only chip
strip below. Sub-screens get just the top bar (no chip strip; their
master-detail sub-header or breadcrumb does the location job).

```
Reader (phone) — non-root, back on the left:
  ┌─────────────────────────────────────────────────────┐
  │ [←] [Aria's Descent…]         [pill] [⛭] [⚲]        │  ← top bar (48–64 px by density)
  ├─────────────────────────────────────────────────────┤
  │ ▰▰▰▰▱▱▱▱▱▱▱                                          │  ← progress strip (~3 px)
  ├─────────────────────────────────────────────────────┤
  │ [Chap 3 ▾]  [Day 3 dusk]  [⎇3]        [☰ Browse]    │  ← chip strip (~53 px)
  ├─────────────────────────────────────────────────────┤
  │                                                       │
  │  reader narrative + composer                          │
  │                                                       │
  └─────────────────────────────────────────────────────┘

Sub-screen (World, Plot, Timeline, Story Settings, phone) — non-root:
  ┌─────────────────────────────────────────────────────┐
  │ [←] [Aria's Descent / World]   [pill] [⛭] [⚲]       │
  ├─────────────────────────────────────────────────────┤
  │ ▰▰▰▰▱▱▱▱▱▱▱                                          │
  ├─────────────────────────────────────────────────────┤
  │ Characters / Kael                                     │  ← master-detail sub-header (World, Plot only)
  ├─────────────────────────────────────────────────────┤
  │ surface content                                       │
  └─────────────────────────────────────────────────────┘

App-level non-root (Vault, App Settings, phone):
  ┌─────────────────────────────────────────────────────┐
  │ [←] [<screen breadcrumb>]                 [⚙] [⚲]   │
  ├─────────────────────────────────────────────────────┤
  │ surface content                                       │
  └─────────────────────────────────────────────────────┘

Root (story-list, phone) — logo on left, no back:
  ┌─────────────────────────────────────────────────────┐
  │ [A] [Stories]                             [⚙] [⚲]   │
  ├─────────────────────────────────────────────────────┤
  │ surface content                                       │
  └─────────────────────────────────────────────────────┘
```

Left-slot rule per
[`../../principles.md → Universal essentials`](../../principles.md#universal-essentials):
the root surface (story-list) carries `[A]` (logo) in the leftmost
slot; every non-root surface carries `[←]` (back, stack-aware) in
that slot. Logo and back never coexist. Same rule across desktop,
tablet, phone — the left-slot contract isn't a mobile-specific
adaptation.

### Tablet (`640–1023 px`)

Identical to desktop. Single-row top bar with chips inline (no
chip strip — chapter / time / branch chips render alongside the
title, same as desktop).

### Desktop (`≥ 1024 px`)

Unchanged. Existing chrome per
[`../../principles.md → Top-bar design rule`](../../principles.md#top-bar-design-rule).

## Reader chip strip (phone-only)

The reader's three reader-only chips migrate from inline-in-top-bar
(desktop) to a slim strip below the top bar (phone), and the
strip carries one extra right-anchored action chip for opening
the Browse rail (which has no in-place affordance on phone — see
[`./collapse.md → Reader / composer`](./collapse.md#reader--composer-narrative--rail--narrative--rail-strip)).

Layout: `[Chapter ▾] [<time chip>] [⎇N] ··· [☰ Browse]`.

- **Always shown** when on the reader. No toggle, no persistency.
  Cost is ~53 px vertical (~57 px at comfortable density): the
  scroller, 44 px at least, which holds its chips 4 px clear above
  and below, plus the row's own 4 px of padding above and below the
  scroller and its border; the chips carry context users actively
  reference while reading (chapter for jumps, time for in-world
  date awareness, branch for branch awareness).
- **State chips on the left, action chip on the right.** Chapter,
  time, and branch are state-at-a-glance reflectors of the live
  edge: the open chapter, the tail's in-world time, the current
  branch. None tracks the entry in view. Browse is an action
  affordance — opens the rail content as a bottom Sheet. The
  visual separation
  (Browse pinned right, outside the scroller) telegraphs the difference;
  state chips group together, action chip stands apart.
- **Absent on sub-screens.** Sub-screens have either the
  master-detail sub-header (World, Plot) or the breadcrumb
  inline in the top bar (Story Settings, Chapter Timeline) —
  neither needs the chip strip.
- **Horizontally scrollable when overflowing.** All four chips
  expanded with full labels may overflow at 360-wide screens.
  The state chips sit in a horizontal scroller with Browse pinned
  outside it, so the strip scrolls as the fallback. Per existing
  branch-chip rule, single-branch stories omit `[⎇]` from the
  strip — usually leaves enough room.
- **Strip starts about 16 px in from the screen edge.** Avoids
  conflict with iOS's swipe-from-left-edge back gesture; visual
  padding doubles as gesture safe-zone. The scroller itself starts
  there, so a swipe from the edge never lands on it.
- **Empty state.** The chapter chip always shows, as `Chapter 1 ▾`
  until the first close, so the popover and its token count stay
  reachable through a whole first chapter. A time chip that would
  render empty is hidden. The Browse chip always renders on the
  reader. A story with nothing to browse opens the Sheet onto the
  per-category empty state per
  [`lists.md → Empty list / table state`](../../patterns/lists.md#empty-list--table-state).

The desktop equivalent — chips inline in the top bar plus the
right-edge rail strip — is unchanged. Tablet inherits the desktop
expression. **Phone is the only tier with the strip and the only
tier where Browse is reached via a chip rather than the right-edge
strip.**

## Title truncation on phone

The story title in the logo+title slot is the most likely overflow
at narrow widths (`Aria's Descent of the Crown's Bargain` doesn't
fit at 390 px alongside the icon group).

- **Single-line ellipsis truncation** when the title overflows.
  Standard text-overflow behavior; the title slot shrinks to the
  room the rest of the row leaves it.
- **Tap on the truncated title reveals the full title in a small
  popover** anchored to the title element. Popover dismisses on
  tap-outside or after a brief idle.
- **No persistency.** Popover is transient. No `app_settings`
  field, no localStorage, no expand/collapse state.
- **Sub-screen breadcrumbs** truncate head-first (the story title
  gives way first, then the segments between, and the current segment
  never for them); a truncated current segment
  gets the same tap-to-reveal, per the general rule in
  [`touch.md → Tap-to-tooltip on inert chrome text`](./touch.md#tap-to-tooltip-on-inert-chrome-text).

Every tap-to-reveal on inert chrome text follows that rule, which
distinguishes it from larger reveals (action menus, drawers, sheets)
that all open through different affordances and live in session 3's
vocabulary.

## Cross-surface navigation model

Same model on every tier. Mobile inherits desktop without
modification.

- **Actions menu (`⚲`)** — direct surface jumps. Carries entries
  `Open World`, `Open Plot`, `Open Chapter Timeline`, `Open Story
Settings`, `Open App Settings`. Two taps total (open menu, pick
  destination).
- **Right-rail Browse → peek → "Open in panel"** — entity-level
  cross-surface for "I want to look up a specific character /
  thread / lore entry, maybe stay in reader, maybe jump to that
  panel." The rail's phone-tier collapsed form is **session 4**
  (collapse rule); session 2 commits the _model_ exists, not the
  rail's phone rendering.
- **Per-row "Open in panel →"** — peek drawers and entity rows
  carry the same Open-in-panel link they do on desktop. Routes
  to the appropriate surface with the row pre-selected.

No phone-only nav mechanism (no bottom tabs, no left drawer).
Cross-tier consistency: same nav vocabulary on every tier.

If post-v1 evidence shows phone users genuinely struggle with the
inherited model, a phone-only nav layer can be added without
foundations rewrite — chrome layers are additive.

## Stack-aware Return on mobile

Inherits from
[`../../principles.md → Stack-aware Return`](../../principles.md#stack-aware-return)
unchanged. The existing rule already covers:

- In-session-only stack, reset on app restart.
- Pop semantics: Return = pop one level (whichever sibling /
  parent the user came from).
- One-shot return targets (a provision; no entry path registers one).
- **Empty stack: confirm dialog before terminating** — directly
  resolves the old-app pain of "system back from library exited
  the app silently."

On mobile, both the chrome `←` button and OS-level back actions
(Android hardware/gesture back, iOS swipe-back from left edge)
bind to the same stack-aware Return logic. Empty-stack confirm
fires regardless of which trigger fired the Return.

The implementation detail of binding OS back actions (`BackHandler`
on Android, swipe-back interception on iOS) is **session 6**
(platform) territory. Session 2 commits _that they're bound_; the
_how_ lands in session 6.

## Settings routing on mobile

Inherits from
[`../../principles.md → Settings icon scope`](../../principles.md#settings-icon-scope)
unchanged.

- **App-level surfaces** (story-list, Vault, App Settings,
  Onboarding) — `⚙` in top bar opens App Settings.
- **In-story surfaces** (Reader, World, Plot, Story Settings,
  Chapter Timeline) — `⛭` in top bar opens Story Settings.
  Absent on Story Settings itself (self-reference).
- **App Settings from in-story** — Actions menu entry.
- **Story Settings from story-list** — `⋯ → Edit info` boots
  the story and pushes Story Settings over the list, so the first
  Return is an ordinary stack pop back to the library.

Glyphs (`⚙` / `⛭`) need to be glance-distinguishable per the
existing visual-identity constraint. At phone-tier 24 px icon size
both remain readable.

## Status pill on phone

The status pill (gen-state indicator, per the universal-in-story-chrome
rule) renders in the top-bar's right-aligned icon group
on phone. Auto-hides when idle, shows during pipeline phases.

The pill's desktop expression carries a text label
(`reasoning…`, `generating narrative…`). Phone's narrower top bar
doesn't accommodate the label — an active pill renders icon-only on
phone, with **tap revealing the current phase + cancel popover**
(same flow as desktop, narrower expression). A sticky error shows a
short text instead
([`generation-status-pill.md → Tier-aware render`](../../patterns/generation-status-pill.md#tier-aware-render)).

The exact tap behavior + cancel-popover layout is **session 5**
(touch grammar) territory. Session 2 affirms the pill is
icon-only on phone; session 5 specs the tap interaction.

## Onboarding + wizard chrome on phone

Onboarding and the Story-creation wizard are full-screen takeovers
with minimal chrome (per their per-screen docs). They inherit the
phone-tier expression naturally — their existing chrome (typically
`←` + screen title + advance button) is already phone-friendly.
No mobile-specific treatment needed; their per-screen retrofits at
session 7 mostly do the responsive-toggle wiring rather than
chrome changes.
