# A focused `TextInput` that unmounts hands its focus to another field on Android

**Symptom.** A field holds focus with the soft keyboard up, and the
surface around it unmounts: a bottom Sheet closed by its Save, the
keyboard's Done, a secondary action, a scrim tap or Back, or an inline
field cancelled. Focus lands on another text field in view, with the
keyboard (when it was up) now typing into it. In App Settings that was
the provider card's Display name, or its Endpoint when Display name
had scrolled away. A Sheet dragged down doesn't do it: gorhom's pan
handler calls `Keyboard.dismiss()` before the close. Web never does it.

**Why.** In React Native 0.83 the cleanup of `TextInput`'s registering
layout effect calls `TextInputState.unregisterInput` first and blurs
second. `ReactNativeElement.blur()` sends the native blur only for a
registered input (anything else needs the `enableImperativeFocus`
flag, which is off), so the blur does nothing. The native `EditText`
leaves the view tree still focused, Android moves focus to the first
`EditText` in sight, and an open soft keyboard rebinds to it. Upstream
reordered the cleanup in
[facebook/react-native#57584](https://github.com/facebook/react-native/pull/57584),
which ships in React Native 0.88.

**How to apply.**

- `patches/react-native.patch` backports #57584: the cleanup blurs a
  still-focused input, then unregisters it. A surface needs no blur or
  `Keyboard.dismiss()` of its own before it closes.
- React Native 0.88 makes the patch obsolete. Its hunk stops applying
  there, and `ignorePatchFailures: false` fails the install, so the
  upgrade deletes the patch and its `patchedDependencies` entry
  ([followups.md → A general dependency upgrade](../../followups.md#ux)).
  `components/ui/react-native-text-input-patch.test.ts` reads the
  installed `TextInput.js` and stays either way.
- After an overlay closes on native, nothing holds focus: React Native
  can't focus a Pressable without that same flag
  ([overlays.md → Sheet — ARIA contract](../../ui/patterns/overlays.md#sheet--aria-contract)).

**Testing.** Only a device shows it: the unit and Storybook projects
render RN-Web, and E2E is desktop-only. On the AVD, type with the soft
keyboard's own keys (the repro ran with `dumpsys window` reporting
`mInTouchMode=true`), close the surface, then read
`adb shell dumpsys input_method` (`mServedView`, `mInputShown`) and the
`focused="true"` node of a uiautomator dump.

Found 2026-12-16 after Slice 7.7's phone window editor.
