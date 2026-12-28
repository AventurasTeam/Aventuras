# The expo-dom bridge keeps neither identity nor rejections

A `'use dom'` component looks like a normal React child, but its props
and callbacks cross a bridge. Four things a caller would assume stop being
true there, and none fails loudly.

**Identity.** Every prop crosses as a fresh JSON copy
(`node_modules/expo/src/dom/injection.ts`), the wrapper emits on every
host render (`webview-wrapper.tsx`), and each emission hands out new
callback proxies (`marshal.tsx`, `dom-entry.tsx`). So `memo` on a row
misses on every emission on native, whatever the host stabilised, and a
`row` object fails shallow compare by itself. Stable callbacks alone fix
nothing. The memo still holds for renders inside the document, which
emit nothing.

**Rejections.** A rejected promise from a host callback re-rejects
inside the WebView, where no handler is registered, so nothing logs:
the web build's unhandled-rejection backstop doesn't exist there. A tap
that fails does nothing at all.

**Arguments.** A call from the document to a host callback is posted
through `JSON.stringify` in `emit`
(`node_modules/expo/src/dom/marshal.tsx:12-17`),
so an `undefined` argument arrives at the host as `null`.

**The platform.** Expo bundles the document with `platform: 'web'`
(`exportDomComponents.js`, `DomComponentsMiddleware.js` in `@expo/cli`), so
inside it Metro picks the `.ts` file over its `.native.ts` sibling, on
Android too. `DEEP_CAPTURE_OFFERED` (`lib/probe`), false in its native
file, would read true there.

## How to apply

- Don't reason about memoization across the bridge from the web build.
  Anything claiming stable identity is claiming it for web.
- A host callback the document fires must settle rather than reject:
  catch it host-side, log and toast there.
  `dismissSystemEntry` in `components/reader/system-entry-actions.tsx`
  is the worked example.
- A host handler taking an optional argument reads `null` as absent:
  `handleSetWindow` in `app/reader-composer/[branchId].tsx` hands the
  bridge's value through `pushSetWindow` to `setWindowHref`
  (`components/reader/set-window.ts`), which tests `modelRef != null`.
- Read a constant or module split into `.ts` and `.native.ts` in the host,
  and hand the document the answer as a prop if it needs one.
  `probeAffordances` is called in `app/reader-composer/[branchId].tsx` for
  this reason, never in the reader's document.
- This was read from the expo source. What the identity loss costs on a
  grown window was then measured on a device
  ([Slice 5.3's measure](../milestones/05-chapters-chapter-close/slices/03-reader-chapters.md#android-measure)),
  and the fix bounds what crosses: the document renders a slice of at
  most 50 rows
  ([`reader-composer.md → Loaded-set model`](../../ui/screens/reader-composer/reader-composer.md#loaded-set-model)).
