# An Android view keeps an `accessibilityLabel` it no longer has

A text that has an `accessibilityLabel` in one state and none in the
next keeps announcing the first. In the per-turn inspector a run in
flight read `→ entry #71`, labelled `entry #71`. When it failed on
screen, the row showed the reason and its spoken name still ended in
`entry #71`. The new text is drawn, the props are right, and nothing is
logged; on web the label goes as it should.

Found in Slice 7b.6 on an Android 16 emulator (React Native 0.83.6), in
the accessibility tree `uiautomator` dumps. TalkBack itself wasn't run.

## Why

`BaseViewManager.updateViewContentDescription`
(`node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/uimanager/BaseViewManager.java`)
collects the label, the mixed and busy states and the value's text, and
calls `setContentDescription` only when that list isn't empty.
Removing the label does reach `setAccessibilityLabel`, with `null`: the
list is then empty and the old description stays. A description also
wins over the view's own text, so the new text is never spoken.

`setViewState`, in the same file, has the same gap for `expanded`: it
writes the state only when the key is there, so a press that drops
`aria-expanded` stays announced as expanded or collapsed.

It takes React keeping the native view, which it does whenever the two
states render the same element type in the same place: two branches of a
`switch` that both return a `Text`, or one element whose label is
`undefined` in some cases.

## How to apply

- Where an element has a label in some states only, give each kind of
  state its own `key`. A new key is a new native view: view recycling
  (`enableViewRecycling`) is off by default in 0.83. `RunRow` and
  `TurnRow` in `components/diagnostics/inspector/turn-rows.tsx` and
  `RunFields` in `context-header.tsx` do this.
- Or never drop it: pass a label, or an `expanded`, in every state.
  `components/ui/button.tsx` always sets its label and its `busy`.
- A new `key` remounts the element and drops its focus, so key the text
  or the mark, and a press only where what it does changes too.
- A play can't see this. In a native unit test, render one state, keep
  the node, rerender the other and expect a different node.
