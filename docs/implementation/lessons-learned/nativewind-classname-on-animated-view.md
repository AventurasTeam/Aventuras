# `className` on an `Animated.*` is dropped on web, drawn on native

A class on `Animated.View` / `Animated.Text` / any other
`createAnimatedComponent` output does nothing on web and in Electron, and
applies on Android and iOS. Nothing warns. In a file that both platforms run,
put the `className` on a plain RN `View` nested inside the animated element.

```tsx
// On web pb-row-y-lg and gap-4 never apply.
<Animated.View exiting={FadeOutUp} className="gap-4 pb-row-y-lg">
  {children}
</Animated.View>

// Works — animation on the outer element, styling on an interop'd one.
<Animated.View exiting={FadeOutUp}>
  <View className="gap-4 pb-row-y-lg">{children}</View>
</Animated.View>
```

## Why

NativeWind never styles the `Animated.View` element itself. What differs is who
compiles the `<ChildComponent {...props}>` that Reanimated renders inside it.

1. **NativeWind's JSX wrapper only swaps registered types.**
   `react-native-css-interop`'s `wrapJSX` does
   `type = interopComponents.get(type) ?? type`. The map is populated by
   `runtime/components.js`, which calls `cssInterop` on RN core components
   (`View`, `Text`, `Pressable`, `ScrollView`, `TextInput`, …) plus
   `SafeAreaView` — and nothing else. `Animated.View` is a distinct component
   object produced by `createAnimatedComponent(View)`, so the lookup misses
   and `className` stays a raw prop, handed on to the inner component.
2. **On native that inner component is wrapped after all.** Metro takes a
   package's `react-native` field first, and Reanimated's points at its
   TypeScript source, so this project's Babel preset compiles it with
   NativeWind's JSX runtime. The inner component is RN's `View`, which is
   registered, so the class resolves there and merges with the animated style.
3. **On web it isn't.** There Metro takes Reanimated's compiled build, and
   react-native-web drops unknown props: RNW's `View` runs
   `pick(props, forwardPropsList)`, whose style slot is exactly
   `{ style: true }`. `className` is not in any of the forwarded groups, so
   it never reaches the DOM.

React Native's own `Animated` splits the same way, and so does gorhom's
`BottomSheetScrollView`, whose package ships its source too.

The native half rests on Reanimated shipping its source under `react-native`. An
upgrade that drops the field gives native web's behaviour, and blanks what relies
on it: `Skeleton`, and the category list's box on a phone.

## How to apply

- In a file web runs, never put a `className` on `Animated.*`. Wrap the
  content in a `View`. A native-only file or branch may use either.
- **This applies to a `className` prop a component forwards, too.** A
  component that accepts `className` and spreads it onto an `Animated.View`
  publishes a prop that does nothing on web — the failure surfaces one layer
  away, in a caller that passes `gap-4` and sees no gap.
- Don't put the same classes on both: native draws them twice. It reaches
  through `asChild` too, whose `Slot` merges the primitive's `className` onto
  the child it wraps. `components/ui/accordion.tsx`'s `AccordionItem` has this
  shape, so its classes sit on an inner `View` alone.
- Registering `cssInterop(Animated.View, { className: 'style' })` is the
  library-sanctioned alternative, per
  [library-first defaults](./library-first-defaults.md). It was not taken
  here: it is global surface that changes how Reanimated receives `style` on
  both platforms, and would resolve the class twice on native, for a case a
  nested `View` solves locally.

## Verifying

`wrapJSX` skips `require('./components')` when `NODE_ENV === 'test'`, but
`.storybook/vitest.setup.ts` imports that registration module directly, so
class names do reach the DOM in a Storybook play and a computed-style
assertion reads real values for working markup. Reading `getComputedStyle`
on a plain `View` and on an `Animated.View` side by side is what
established web's half:

```
plainRowGap=16px  | plainClass=css-view-g5y9jx gap-4
animatedRowGap=normal | animatedClass=css-view-g5y9jx
```

A browser can't show native's half: the slot's emulator drew the category list's
border and corners from an `Animated.View`'s class, and lost them without it.

Related: [the `unit` project cannot render RN-Web chrome](./unit-project-no-rn-web-chrome.md)
— a NativeWind layout assertion belongs in a Storybook play.
