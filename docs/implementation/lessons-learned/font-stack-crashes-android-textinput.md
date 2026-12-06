# A font-family stack class crashes an Android `TextInput`

`font-mono` on an `Input` or `Textarea` renders fine on web and
crashes the screen on Android the moment the field mounts:

```text
Error while updating property 'fontFamily' of a view managed by: AndroidTextInput
com.facebook.react.bridge.ReadableNativeArray cannot be cast to java.lang.String
```

Every web suite stays green, because only the native view manager
reads the value. Slice 7.4's provider card hit it on its endpoint,
key and custom-headers fields: expanding a card on an Android AVD
crashed until the class went web-only.

## Why

`font-mono` resolves to the comma-separated `--font-mono` stack
(`global.css`, `ui-monospace, 'SF Mono', Menlo, …`), and NativeWind
hands a stack to native as an array. `ReactTextInputManager`'s
`fontFamily` prop setter expects a single string, so the cast throws
in the mount. A `<Text>` with the same class doesn't crash: Fabric
parses a Text's `fontFamily` in C++ (`convertRawProp`), which catches
the bad value, logs it and falls back to the system font.

## How to apply

- Put a font-stack class on a native text field only behind the web
  variant: `className="web:font-mono"`. NativeWind's native preset
  defines no `web:` variant, so the class emits nothing there and the
  field keeps the system font.
- Watch for it on any `TextInput`, not only `Input` and `Textarea`:
  any family class whose value is a stack does the same.
- `font-mono` on `Text` is safe but shows the system font on Android,
  not a monospace one.
- A device check is the only test that sees it. When a slice adds or
  restyles a native text field, expand it on the AVD and watch
  logcat for `fontFamily`.

A primitive-level guard (`Input`/`Textarea` refusing a stack on
native, or a single native mono family) is open in
[`triage.md`](../triage.md).
