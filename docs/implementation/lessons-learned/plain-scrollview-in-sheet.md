# A plain `ScrollView` in a fixed-detent Sheet doesn't scroll by touch on Android

**Symptom.** A long body in a phone `Sheet` shows its first screen and
no more. A swipe up changes nothing and a swipe down closes the Sheet.
A mouse wheel does scroll it, and web scrolls normally, so Storybook
and E2E can't show the defect.

**Why.** gorhom's own pan gesture covers a fixed-detent sheet's
content. Only gorhom's scrollables register with it, to hand a drag
over between the content and the sheet; React Native's `ScrollView`
doesn't, so the sheet takes every drag.

**How to apply.**

- Inside a `SheetContent` with a fixed `size`, scroll with
  `ContextScrollView` (`components/ui/scroll-component.tsx`). It
  renders the container the Sheet provides: gorhom's on native, a
  plain `ScrollView` on web and in a right-anchored Sheet.
- Size it with `style`, and put content classes on a `View` inside it.
  A `className` draws on gorhom's scroll view only because its package
  ships source that the app's Babel preset compiles
  ([why](./nativewind-classname-on-animated-view.md#why)): an upgrade
  that changes that drops it without a warning.
- An `auto` Sheet provides no container: its content sizes it.
- Check a new Sheet body by touch on Android, not with a wheel.

**Testing.** `components/compounds/json-viewer.native.test.tsx` provides
a stand-in container and asserts the body renders in it.

See also
[`overlays.md → Sheet — Keyboard handling`](../../ui/patterns/overlays.md#sheet--keyboard-handling)
for the Sheet's scroll and input contexts, and
[Dialog claims the touch responder](./dialog-content-responder-claim.md)
for the same symptom under rn-primitives.

Found 2026-12-24 in Slice 7b.4's device check.
