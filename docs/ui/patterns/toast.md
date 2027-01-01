# Toast pattern

Ephemeral, top-anchored, auto-dismissing notification surface for
fire-and-forget signalling. Sister patterns:
[`overlays.md`](./overlays.md) (persistent overlay primitives —
Sheet / Popover; toast is the ephemeral counterpart),
[`save-sessions.md`](./save-sessions.md) (save success fires a
toast).

Toast covers things that don't fit a banner. Banners stay anchored
to a surface and persist until the underlying state changes (the
story list's configuration banners, reader gen-banner,
branch-navigator gen-banner). Toasts appear on action, auto-dismiss,
and live above all surfaces.

Used by:

- [Save sessions](./save-sessions.md) — save success.
- Granular errors across surfaces (anywhere a transient failure
  doesn't warrant a banner).
- [Onboarding](../screens/onboarding/onboarding.md) — completion
  confirmation.
- [Wizard](../screens/wizard/wizard.md) — lead-unset cascade.
- [Reader](../screens/reader-composer/reader-composer.md#during-a-memory-update)
  — a pass or a chapter close interrupted and moved to the next turn,
  info severity, no action; a pass or a close that failed, warning
  severity, no action; a system entry's text or detail copied, info severity (none
  on Android 13 and later, which confirm a copy themselves), or error
  when the clipboard write fails
  ([`entry-card.md → System entry`](./entry-card.md#system-entry)).
  A chapter close's re-run cancelled, info severity, or failed, warning
  severity, with no action, both saying the close is as it was; either
  whose own undo failed, error severity, saying the re-run couldn't be
  undone and a restart restores the close; and a
  re-run undone with no journal to write back, warning severity, saying
  the earlier close couldn't be restored. An undo that landed, info
  severity, `Undid <target>` with a Redo action when the undo left
  something to redo, replaced by a newer undo's notice; a redo, info severity, no action; and an undo refused
  because a newer change landed while its confirm was up, info severity
  ([`reader-composer.md → Undo and redo`](../screens/reader-composer/reader-composer.md#undo-and-redo)).
- Any surface whose generation call came back with far fewer input
  tokens than were sent
  ([`architecture.md → Truncation cross-check`](../../architecture.md#truncation-cross-check))
  — warning severity, once per provider and model per app session,
  naming the model, the provider's display name (falling back to
  model-only if missing), and both counts, with a `Set window` action
  opening the model's row in App Settings (routed through the focused
  screen's unsaved-edit guard; App Settings opens above a story, so it
  never raises the story-leave prompt).
- [Story list](../screens/story-list/story-list.md#duplicate-a-story)
  — a story duplicated, info severity, `Duplicated as "<name>"` with
  an `Open` action opening the copy.
- [Chapter Timeline](../screens/chapter-timeline/chapter-timeline.md#regenerate-summary)
  — a summary regeneration's end, on whatever screen the user is on by
  then: updated, success severity; unchanged or cancelled, info severity;
  failed, warning severity, with the first line of its reason when it has
  words; a failed pre-flight, a refused start or one that threw, error
  severity. No action.

Toasts deliberately do **not** cover:

- **Reader peek lead change** — re-anchored narration is the
  feedback ([reader-composer.md](../screens/reader-composer/reader-composer.md)).
- **Persistent errors** — banners.
- **A chapter close's commit, or a re-run's** — the memory banner holds
  it with `Review`
  ([`principles.md → Affordance loci`](../principles.md#affordance-loci)),
  since an action on a toast races its auto-dismiss.
- **Undo affordance** — not a v1 UI pattern; rollback happens in
  the reader. History is read-only. The one action over a reversal is
  the reader's undo notice's Redo, a shortcut to the menu's own.

## Placement

Top-center on every tier. Avoids the save-bar at the bottom and the
on-screen keyboard region on mobile; trades the desktop-corner
convention for cross-tier consistency.

- **Phone** — full container width minus 16px gutters.
- **Tablet / desktop** — `max-width: 400px`, horizontally centered.

## Severity

Four v1 severities mapped to existing color slots, each a solid fill
with no border:

| Severity | Fill        | Foreground     | Leading glyph          |
| -------- | ----------- | -------------- | ---------------------- |
| success  | `--success` | `--success-fg` | lucide `CheckCircle`   |
| error    | `--danger`  | `--danger-fg`  | lucide `AlertCircle`   |
| info     | `--info`    | `--info-fg`    | lucide `Info`          |
| warning  | `--warning` | `--warning-fg` | lucide `AlertTriangle` |

The foreground colours the message, the glyph and both buttons, their
[focus ring](../foundations/color.md#focus) included.

## Auto-dismiss + manual close

Per-severity duration:

- **success** — 3000ms.
- **info** — 5000ms.
- **warning** — 5000ms (most action-bearing toasts use warning; ample
  time to click the action without holding attention as long as
  errors do).
- **error** — 7000ms (long enough to act on, still bounded — avoids
  the stuck-toast graveyard a manual-only sticky-error policy
  produces on flaky-network conditions).

Toasts with an [action button](#action-button) keep their severity's
default duration — the action doesn't extend dismissal.

Always-visible × close button on every toast regardless of severity.
Universal escape hatch; touch target ≥ 44px floor per
[`touch.md`](../foundations/mobile/touch.md). Hover-pause /
touch-pause on the auto-timer is deferred — see
[`parked.md → Toast — auto-timer pause`](../../parked.md#toast--auto-timer-pause-on-hover--touch).

## Mobile dismiss gesture

**Swipe up + ×, both available** on phone / tablet. Native-feeling
primary gesture (semantically "push it back where it came from"
since the entry slides in from the top); × as fallback.

- **Threshold** — 50% of toast height OR 50px translation,
  whichever fires first.
- **Below threshold** — spring back to rest position.
- **Above threshold** — continue translation off-screen, then
  unmount.
- **Stack interaction** — swipe affects only the swiped toast; the
  stack reflows.
- **Implementation** — reuses the pan-gesture + spring-back pattern
  from [Sheet's drag-to-dismiss](./overlays.md#sheet--api-surface).
  Same `withSpring` damping, same dismiss-threshold shape.

Desktop has no swipe; × is the only manual dismiss.

Race rule: gesture wins. Swipe-dismiss commit cancels the
auto-timer.

## Queue

- **Max simultaneous: 3.** New arrival on a full queue accelerates
  the oldest toast's auto-dismiss to ~200ms remaining, then slots
  in.
- **Stack direction: newest at top.** Toasts enter from the top
  edge; new arrivals push existing ones down. Bottom-most toast was
  first to land and dismisses soonest.
- **Spacing: 8px** between stacked toasts.
- **No primitive-level dedupe.** Call sites are responsible for not
  double-firing (e.g. save shouldn't fire if no diff).

## Content

- **Single message string by default**, multi-line wrap when copy
  demands.
- **No title / body split** for v1 — every documented call-site is
  single-message.
- **Optional [action button](#action-button)** on the right of the
  message, before the × close. Used when the toast is announcing a
  state the user can immediately do something about (e.g., an undo's
  notice → Redo).
- **No height cap.** Long copy wraps freely. Combined with the
  3-toast queue cap, worst-case stack height is bounded by viewport
  and by user dismissal.

## Action button

Optional single-action slot on a toast. Renders inline at the right
of the message, before the × close. The action's label is the
button's visible text and its `aria-label`.

Shape:

```ts
type ToastAction = {
  label: string
  onPress: () => void
}
```

Behavior:

- Tap fires `onPress()` and dismisses the toast immediately —
  acting on the toast is the natural end-of-life signal.
- Auto-dismiss continues to run while the action is visible; the
  action doesn't pause the timer. Users who don't act lose the
  affordance when the toast dismisses, so an action that must stay
  reachable needs a persistent surface too.
- Only one action per toast. Stacked queues don't multi-action.
- Stylistic: the action is a tertiary-tone button at the message's
  trailing edge; mobile preserves the same layout with a tighter
  gap to fit narrower widths.

Storybook: a `with-action` story per severity covers desktop,
tablet, and phone layouts.

## API

Imperative module-level singleton:

```ts
import { toast } from '@/lib/toast'

toast.success('Saved.')
toast.error('Connection failed. Retry?')
toast.info('Provider connected. Default model: <auto-pick>.')
toast.info('Undid the last turn.', {
  action: { label: 'Redo', onPress: () => redo() },
})
```

The first argument is the message; the second optional argument is
`{ action?: ToastAction }`. Severity methods are `.success`,
`.info`, `.warning`, `.error`. Reachable from anywhere without
context plumbing; matches sonner / react-hot-toast / sonner-native
conventions.

Each severity method returns the toast's id, and `toast.dismiss(id)`
removes that toast early. A surface whose newer toast replaces an older
one keeps the id and dismisses it first, as the reader's undo notice
does.

Backed by:

- A singleton emitter / store (Zustand or a tiny custom emitter —
  decide at scaffold).
- A `<Toaster />` component mounted once at the app root that
  subscribes to the store and renders the visible queue.

No `useToast` hook in v1. Add later if a consumer needs
context-bound dispatching (e.g. a theme-scoped toast for a sandboxed
preview).

## Accessibility

- **`role="status"`** on each toast container.
- **`aria-live="polite"`** for success / info — announced when the
  AT is idle, doesn't interrupt the user's reading position.
- **`aria-live="assertive"`** for error — announced immediately.
- **Dismiss × button** — `aria-label="Dismiss"`, focusable, 44px
  touch floor.
- **Action button** (when present) — focusable, 44px touch floor,
  `aria-label` matches its visible label. Tab order: action then ×.
- **Focus management** — toasts are not keyboard-focused on mount
  (would steal focus from the user's current task). The action / ×
  are focusable via Tab once the user reaches the toast region.

## Cross-platform animation

Same web/native split as Sheet / Popover / Skeleton:

- **Native** — reanimated layout-animations: `SlideInUp.duration(250)`
  / `SlideOutUp.duration(200)` for entry / exit. Stack-reflow on
  neighbor mutation uses `Layout.duration(200)` (reanimated's
  automatic-layout transition).
- **Web** — CSS keyframes equivalent to the reanimated values.
  Adds a `slide-in-from-top` keyframe to
  [`tailwind.config.js`](../../../tailwind.config.js) alongside the
  existing `slide-in-from-bottom` / `slide-in-from-right` /
  `fade-in` entries.
- Platform dispatch via the `NativeOnlyAnimatedView` wrapper, same
  shape as Sheet uses today.

## Z-index

Toaster portal renders at **z-100**, above Sheet (z-50) and
AlertDialog. A Popover's overlay stands at 100 too on web, and at 0
on native. The z-index strata are reserved as
structural slots in
[`tokens.md → Structural slot families`](../foundations/tokens.md#structural-slot-families)
and refine concrete values per primitive as they ship.

## Storybook

`Primitives/Toast` with stories: severity matrix (success / error /
info), single-line / multi-line, queue 3-stack, swipe-dismiss
(native-only verification), ThemeMatrix per-theme severity
contrast.
