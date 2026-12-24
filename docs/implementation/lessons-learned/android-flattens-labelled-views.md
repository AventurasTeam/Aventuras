# Android flattens a `View` that has only a role and a label

A dot, a badge or a chip drawn as a `View` with a `role` and an
`accessibilityLabel` is named on web, and on Android its label is
never spoken, with nothing in the logs. Fabric flattens the `View`
into its parent, so the native node that would carry the label never
exists. It is the same flattening that
[silences a live region](./android-flattens-live-regions.md).

Read in React Native 0.83's source at Slice 7b.4. On an Android 16
emulator, `uiautomator` then showed the fixed marks in their rows' names
(`…, POST, Failed, …`; `…, POST, In flight, …`). TalkBack itself wasn't
tried.

## Why

`ViewShadowNode.cpp`
(`node_modules/react-native/ReactCommon/react/renderer/components/view/`)
keeps a native view for the props in its `formsStackingContext` and
`formsView` lists. A role and a label are in neither. `accessible`,
`collapsable={false}`, a `testID`, a background colour or a border is,
so a mark can also be kept by accident and lose its label when a style
moves.

Whether to add `accessible` or `collapsable={false}` depends on where
the mark sits. A pressable with a role and no label of its own gets its
name from its children
(`ReactAccessibilityDelegate.kt:177-187`), and
`getTalkbackDescription` (`:944-1005`) takes only the children that
speak and can't take accessibility focus. `accessible` makes the mark
focusable, so inside a pressable it drops the mark out of the name.

## How to apply

- A labelled mark inside a pressable takes `collapsable={false}`: it
  stays in the tree, adds no stop of its own, and the pressable's name
  reads it.
- A labelled mark that stands alone takes `accessible`: it becomes the
  stop that speaks the label.
- A pressable with its own `accessibilityLabel` is named by that alone,
  so put the mark's meaning in it.
- `components/diagnostics/tab-badge.tsx` and `pulse-dot.native.tsx` do
  the first, and `action-id-chip.tsx`'s static forms the second.
