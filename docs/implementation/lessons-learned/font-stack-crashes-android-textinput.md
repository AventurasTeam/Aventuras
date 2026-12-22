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

- The native `ThemeProvider` hands NativeWind one family per font slot
  (`nativeFontVars`, per
  [`typography.md → Native resolver`](../../ui/foundations/typography.md#native-resolver)),
  overriding `global.css`'s stacks for everything under it, portals
  and sheets included: `font-mono` on a native `Input` or `Textarea`
  is safe there.
- Keep the resolver the only source of a native font value: a new font
  slot goes into `nativeFontVars` before any class reads it, and no
  component passes a stack through `style.fontFamily`.
- A text field rendered outside every `ThemeProvider` would read the
  `global.css` stack again and crash; the app mounts none there.
- A device check is the only test that sees it. When a slice adds a
  font slot or restyles a native text field, expand it on the AVD and
  watch logcat for `fontFamily`.
