# `instanceof HTMLElement` passes on native

React Native polyfills a global `HTMLElement` on native: its DOM-like
element class (`ReactNativeElement`), installed by `setUpDOM`
(`react-native/src/private/setup/setUpDOM.js`), alongside `Element`,
`Node` and `Text`. A host ref on native is an instance of it. So a
check meant to say "this is a web DOM node" holds on Android too, and
the code behind it calls a browser API the native element doesn't
have.

Seen on the slot AVD at Slice 7.12's review: tapping `Details` under a
failed wizard assist threw `_domNode.scrollIntoView is not a
function`, from the disclosure's reveal in
`components/compounds/entry-card-system.tsx`, whose `domNode` relied on
`node instanceof HTMLElement` alone.

## Why

`ReactNativeElement` models a read-only slice of the DOM
(`getBoundingClientRect`, `isConnected`, `parentNode`, `contains` and
the like) plus React Native's own `focus`, `measure` and
`setNativeProps`: `scrollIntoView`, `matches` and `closest` aren't
there, and `getComputedStyle` isn't a global. The polyfill only reaches
`HTMLElement`, `Element`, `Node`, `Text` and a few collections, so
`instanceof HTMLInputElement` on native isn't a false positive: the
global is missing and the expression throws.

## How to apply

- Gate a DOM-only path on `Platform.OS === 'web'` before the
  `instanceof`, or keep it in a web-only module (`*.web.tsx`, a
  component with a `.native.tsx` sibling, code that never runs on
  Hermes).
- A web check inside a web-only callback (Radix's `onCloseAutoFocus`,
  `onEscapeKeyDown`) is safe: rn-primitives' native builds never call
  them.
- The unit project can reach it: pin `Platform.OS` to `android` under
  jsdom, whose elements are `HTMLElement`s without `scrollIntoView`, as
  `entry-card-system.native.test.tsx` does.
