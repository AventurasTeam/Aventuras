# Lessons learned

Implementation pitfalls, runtime gotchas, and library workarounds
collected while building Aventuras. Each entry captures a trap
that bit someone — usually with a "Why" (the root cause) and a
"How to apply" (the rule for next time). Read before touching the
substrate the entry references; cite from convention docs and
slice plans when relevant.

## What belongs here

- Runtime behaviour that resists static reasoning (RN / RN-Web
  divergence, native-vs-JS thread races, library bugs with
  documented workarounds, platform-specific rendering quirks).
- Substrate gotchas discovered during compound construction
  (slot props, portal context, layout-leaking Fragments).
- Subtle pattern violations whose fix isn't obvious from the code
  alone.

## What doesn't

- Conventions (state placement, action layer, folder taxonomy,
  commenting discipline) — those live in `docs/code-conventions.md`
  (lands in Milestone 1, slice 1.1).
- One-off bug fixes whose context lives in the commit message.
- Spec decisions — those land in canonical docs
  ([data-model.md](../../data-model.md),
  [architecture.md](../../architecture.md), etc.) and are tracked
  via [`followups.md`](../../followups.md) / [`parked.md`](../../parked.md).

## Index

### RN / RN-Web patterns

- [TextClassContext + bare strings](./textclasscontext-bare-strings.md)
  — wrap labels in `<Text>`; bare strings don't inherit text-color
  context.
- [State-layer vs filled-surface hover](./state-layer-vs-filled.md)
  — `bg-tint-hover` works on neutral surfaces only; filled
  surfaces use `hover:opacity-90` / `active:opacity-90`.
- [Icon `fill="currentColor"`](./icon-fill-currentcolor.md) —
  broken on Android; drive fill via Tailwind `fill-*` className.
- [Android wraps content-sized text into a clipped second line](./android-text-subpixel-wrap.md)
  — a chip's frame can land a pixel short of its text and drop the
  last word, depending on position; `Tag` pads string labels with a
  trailing hair space, and `onTextLayout` doesn't show what was drawn.
- [Raw HTML islands need an explicit theme baseline](./raw-html-island-theme-baseline.md)
  — web inherits `body { color: var(--fg-primary) }`, native
  RenderHTML always gets a `baseStyle` color; never patch color
  per-island.
- [Hermes lacks some recent builtins](./hermes-missing-builtins.md)
  — Android's Hermes 0.14.1 has no `toSorted`, `Object.groupBy`,
  `Promise.withResolvers` or Set algebra; a lint rejects the names it
  can match in shipped code; check the runtime library for anything
  newer than ES2022. React Native's `AbortSignal` lacks `any` and
  `throwIfAborted`, which AI SDK v7 calls; `lib/polyfills` installs
  both.
- [RN's global `fetch` cannot stream](./rn-fetch-cannot-stream.md)
  — whatwg-fetch is XHR-backed and exposes no `body`, so SSE calls
  fail as an AI SDK `Failed to process successful response` at
  status 200; route native through `expo/fetch`, and give a rebuilt
  `Response` a body stream, or non-streamed calls fail as
  `Invalid JSON response`.
- [Wide-table scroll containment](./table-scroll-containment.md)
  — wide tables wrap in their own `overflow-x: auto`; horizontal
  scroll must not bubble.
- [Chrome scroll anchoring can't be assumed for RN-Web trees](./scroll-anchoring-rnweb-tree.md)
  — engine anchoring can silently skip an RN-Web tree: rely on it
  only with a play on the real one, else opt out with
  `overflow-anchor: none` and compensate, never mid-gesture.
- [`BackHandler` is not inert on web](./backhandler-web-console-error.md)
  — RN-Web's shim `console.error`s on every subscribe; gate the
  subscribe on `Platform.OS === 'android'`, not the handler.
- [Every RN-Web View is a stacking context](./rnweb-view-stacking-context.md)
  — RN-Web emits `z-index: 0` on the base View style, so a portal
  wrapper caps its own content below a Dialog; lift the ancestor, and
  assert occlusion rather than z-index values.
- [`className` on an `Animated.*` is dropped on web, drawn on native](./nativewind-classname-on-animated-view.md)
  — only on native does NativeWind reach the component Reanimated
  renders inside, and RNW drops unknown props; where both platforms run
  the file, nest a plain `View` and style that alone.
- [A `group` or pseudo-class on a native `View` turns it into a `Pressable`](./nativewind-group-view-becomes-pressable.md)
  — css-interop upgrades the host silently and its no-op `onPress`
  eats the parent row's tap; gate the class on the interactive branch.
- [A font-family stack class crashes an Android `TextInput`](./font-stack-crashes-android-textinput.md)
  — `font-mono`'s stack reaches the native text field as an array and
  fails its `fontFamily` cast on mount; web suites can't see it, so the
  native `ThemeProvider` resolves every font slot to one family.
- [Android flattens a live region off a layout-only `View`](./android-flattens-live-regions.md)
  — Fabric merges the region into its parent and TalkBack stays silent;
  give it `collapsable={false}`, keep it mounted before the change, and
  check `nodeLiveRegion` in TalkBack's logcat.
- [Android flattens a `View` that has only a role and a label](./android-flattens-labelled-views.md)
  — the label is never spoken; a mark inside a pressable takes
  `collapsable={false}`, since `accessible` drops it from the
  pressable's name, and a mark on its own takes `accessible`.
- [An Android view keeps an `accessibilityLabel` it no longer has](./android-keeps-a-dropped-label.md)
  — React Native writes a content description only from a non-empty
  list, so a view React reuses speaks its last label over its new text,
  and a dropped `aria-expanded` stays too; key the element by its state,
  or always pass one.
- [A focused `TextInput` that unmounts hands its focus to another field on Android](./rn-textinput-unmount-keeps-focus.md)
  — RN 0.83 unregisters it before its blur, which then does nothing;
  `patches/react-native.patch` backports the upstream reorder until
  RN 0.88.
- [A bubble-phase global hotkey never sees a key pressed inside a field](./rnweb-textinput-stops-keydown.md)
  — RN-Web's `TextInput` stops keydown propagation, so a shortcut that
  must fire from a field passes `capture: true` to `useGlobalHotkey`.
- [A control that disables under focus drops focus on web](./rnweb-disabled-under-focus-blurs.md)
  — RN-Web sets the native `disabled` attribute and Chromium blurs the
  element; hand focus to a stable container in the same commit.
- [A keydown that moves focus hands the key's auto-repeat to the new target](./keydown-focus-move-hands-off-key-repeat.md)
  — Chromium clicks a `<button>` on a held Enter's repeats and a held
  Space's release; act on keyup, or call `swallowKeyRepeats` as the
  keydown acts.
- [Inline `pointerEvents: 'box-none'` does nothing on web](./rnweb-inline-box-none-dropped.md)
  — RN-Web polyfills `box-none` only in compiled styles, so an inline
  object leaves the view catching clicks; use the compiled
  `POINTER_EVENTS_BOX_NONE` and hit-test with `elementFromPoint`.
- [The expo-dom bridge keeps neither identity nor rejections](./expo-dom-bridge-identity-and-rejections.md)
  — props are fresh JSON per emission and callbacks new proxies, so a memo
  misses on native; a host rejection dies silently in the WebView; an
  `undefined` argument arrives as `null`; the document bundles as web, so
  a `.native.ts` file is never the one it reads.
- [Time a WebView from inside it](./webview-timing-needs-the-document.md)
  — the host's `injectJavaScript` returns at once, so a host-side timing
  passes on a frozen screen; the two `performance.now()` clocks don't
  compare, and a release build drops the WebView's console. Stamp in the
  document after the paint, buffer, and flush in one call per run
  through a callback.
- [`expo-clipboard`'s web write reports success it never checked](./expo-clipboard-web-reports-false-success.md)
  — its `execCommand` fallback resolves `true` on a refused copy; write
  `navigator.clipboard` directly on web and catch the throw everywhere.
- [On Android, `requestIdleCallback` is not an idle callback](./rn-requestidlecallback-has-no-idle-signal.md)
  — the `timeout` option is ignored and there are no idle periods, so the
  task runs when the JS queue first drains, ahead of a WebView's first
  paint; hook the paint signal instead.
- [On Android, `setTimeout(0)` waits for the next frame](./rn-settimeout-zero-waits-for-a-frame.md)
  — bridgeless timers fire from a Choreographer frame callback, so each
  yield costs up to a frame (8.3 ms at 120 Hz); yield a long loop by
  elapsed time, not per item.
- [A native parent doesn't count a `min-height` over a shorter `height`](./yoga-min-height-over-a-shorter-height.md)
  — Yoga sizes the parent by the child's `height`, so what follows
  overlaps it; the tap floor on a control with a set height is
  `h-touch`, not `min-h-touch`.
- [Yoga drops the `flex-basis` of a row's only flexible child](./yoga-drops-a-lone-flexible-childs-basis.md)
  — one child that grows and shrinks beside rigid ones gets a basis of
  0, so a row meant to wrap by it wraps on web alone; let a second child
  shrink, or use `shrink-0` with a maximum width.
- [expo-dom's boot script can run after the document's bundle on Android](./expo-dom-boot-script-races-the-bundle.md)
  — react-native-webview injects the host OS and first props from
  `onPageStarted`, so a fast bundle finds them missing and the document
  never mounts; `patches/expo.patch` makes the entry wait for the script.
- [A react-hook-form field mounted with a `form.reset` misses it on native](./rhf-native-passive-subscription.md)
  — react-hook-form subscribes in a passive effect off the web, so a field
  mounting with a row switch shows the row before it; mount fields once the
  form holds the row, and test with the native path forced under jsdom.
- [`instanceof HTMLElement` passes on native](./instanceof-htmlelement-passes-on-native.md)
  — React Native polyfills the global with its own element class, so a
  "web DOM node" check holds on Android; gate DOM-only paths on
  `Platform.OS === 'web'`.

### rn-primitives substrate

- [`disabled` doesn't fully gate clicks on web](./rn-primitives-disabled.md)
  — use inline `pointerEvents: 'none'` style.
- [Portal drops custom contexts on native](./rn-primitives-portal-context.md)
  — resolve above the Portal and thread as props, or re-provide
  inside.
- [`asChild` slot props need rest-spreading](./aschild-slot-props.md)
  — Slot-injected ref + handlers get silently dropped without it.
- [Substrate fragment layout leak](./substrate-fragment-layout-leak.md)
  — substrate must emit exactly one React element per tier;
  Fragments leak siblings into consumer layout.
- [Input adornment DOM identity](./input-adornment-dom-identity.md)
  — always render adornments and wrappers, toggle what they do; a
  conditional one remounts what it wraps (a TextInput's focus, every
  row's buttons per turn).
- [Controlled TextInput in a portal loses the caret and keys](./portal-controlled-textinput-caret.md)
  — the portal delivers `value` one or more commits late, on Android and
  in a bottom Sheet on web, so writing it rewrites newer keys; route
  fields through `Input` / `Textarea`, never raw controlled TextInput in
  overlays, and set `value` in the change handler itself.
- [The browser's undo replays old steps over a text the app wrote](./web-undo-replays-over-app-text.md)
  — after a Discard, Ctrl+Z put deleted text back into the new one, on web
  and desktop; `Input` and `Textarea` drop the steps with each write of
  the app's, and only real keys show the fault.
- [A Radix Slottable layer spreads a style array](./radix-slottable-style-array.md)
  — `AlertDialogContent` merges through an extra slot, so a style
  array becomes indexed keys the DOM rejects; pass
  `StyleSheet.flatten`, and never assume the sibling primitive's
  shape carries over.
- [Dialog claims the touch responder](./dialog-content-responder-claim.md)
  — native `Content` blocks ScrollView scroll interception on
  Android; scrolling is flaky to start, fine once moving.
- [Layout props on a compound trigger](./compound-trigger-flex-reach.md)
  — `flex-1` lands on the inner element, not the Header that sits in
  your row; the web tree survives only because the wrapper adds its
  own web-only `flex-1`, and Yoga collapses the native one.
- [A Content that renders the Portal is always mounted](./portal-owner-mount-is-not-open.md)
  — the Portal unmounts its children, not its renderer; effects that
  should last the open interval must read `open` from the root context.
- [Portaled overlays outlive screen focus](./portaled-overlay-outlives-screen-focus.md)
  — a Stack keeps pushed-under screens mounted, so their portaled
  modals float over the new screen; gate on `useIsFocused()`.
- [Native overlay content drops out of Android's a11y tree](./native-overlay-content-a11y-tree.md)
  — without a full-size layer between the pressable overlay and the
  positioned content, TalkBack can't reach it; wrap it in
  `StyleSheet.absoluteFill`.

### Animation / gesture

- [Reanimated 4 async SV write](./reanimated4-async-sv-write.md)
  — JS-side `sv.value = X` is async on native; use `runOnUISync`
  when children mounting in the same render must read fresh.
- [`reanimated-dnd` unstable extractor](./reanimated-dnd-unstable-extractor.md)
  — leave `itemKeyExtractor` inline; lifting it breaks
  fresh-mount layouts.
- [Drag-height constant drift](./drag-height-constant-drift.md)
  — measure or enforce row height; assumed-vs-actual mismatch
  produces release-time pixel snaps.
- [`KeyboardProvider` is inert until a hook claims resize mode](./keyboard-resize-mode-must-be-claimed.md)
  — the provider alone avoids nothing; `useResizeMode` must be claimed once at
  the root, or every keyboard-avoiding surface measures a window that under
  edge-to-edge never shrinks. A Sheet whose size crosses `tall` while open
  pins `keyboardBehavior`: a flip while open kills its content scroll. A
  Sheet opened over an open keyboard closes it before presenting; a phone
  Select closes it as it opens, from an effect with its index unchanged,
  without waiting.
- [KAV `automaticOffset` × layout-entering animation race](./kav-automatic-offset-animation-race.md)
  — `react-native-keyboard-controller` KAV measures once;
  Reanimated-entry containers drive `paddingBottom` off the
  provider's `useKeyboardContext().reanimated`, not a hook that
  claims resize mode.
- [gorhom drops a present sent while its modal dismisses](./gorhom-present-during-dismiss.md)
  — a reopen during the slide-out leaves the Sheet open in React over
  nothing, and gorhom's `onDismiss` is the closing render's; the
  primitive holds the reopen, and gorhom callbacks read state by ref.
- [A plain `ScrollView` in a fixed-detent Sheet doesn't scroll by touch on Android](./plain-scrollview-in-sheet.md)
  — the Sheet's own pan takes every drag, while a wheel and web scroll
  fine; use `ContextScrollView`, sized with `style`.
- [`LayoutAnimationConfig skipExiting` doesn't reach the Accordion](./layoutanimationconfig-skipexiting-gap.md)
  — it does not suppress `AccordionContent`'s `FadeOutUp` when the
  whole list swaps. The collapse fade never showed on native, so the
  prop is gone; pin a culprit animation by deleting its prop.

### State / data discipline

- [No "harmless" id leaks](./no-harmless-id-leaks.md) — prune
  ids from Sets / Maps on disappearance; reset / undo / reload
  can resurrect them and inherit leaked state.

- [Drizzle drops keys the table has no column for, silently](./drizzle-drops-unknown-keys.md)
  — `.set()` / `.values()` build their column list from the schema, so
  a "the SQL would fail" gate test proves nothing; assert store/DB
  equality instead.

- [A JSON value that crosses a scalar subquery needs `json()`](./sqlite-json-subtype-lost-across-subquery.md)
  — SQLite 3.54 drops the JSON subtype there, so `json_set` stores the
  array as a string; unit tests run the developer Node's SQLite, not
  the one Electron or expo-sqlite ships, so compare versions on a bump.

### Desktop / Electron

- [Running ONNX inside Electron main](./onnx-in-electron-main.md)
  — the CPU memory arena SIGTRAPs the process with no JS error,
  and config-driven external-data fetch hangs forever; neither
  reproduces under `ELECTRON_RUN_AS_NODE`.
- [electron-builder packs every production dependency](./electron-builder-packs-every-dependency.md)
  — local Android build output ships in the Linux packages; exclusions
  must be `files` negations in a complete per-platform list, the
  `package.json` key shadows the config file, and typing the config
  breaks the app's typecheck.
- [Playwright's `route.fulfill` answers status 0 once main sets `onHeadersReceived`](./playwright-fulfill-status-zero-electron.md)
  — the AI SDK reads status 0 as a failure though the body is intact;
  redirect from main's `onBeforeRequest` instead, which keeps one
  listener per session and strips a cross-origin Bearer header.

### Testing / module graph

- [Keep `vitest.setup.ts`'s import graph thin](./test-setup-import-graph-breaks-mocks.md)
  — an eager setup import (e.g. an action pulling a heavy barrel) loads
  modules before test files register their `vi.mock`, silently breaking
  the mocks; relocate the offending symbol to a light module.
- [Known-answer vectors can share a blind spot](./known-answer-vectors-share-blind-spots.md)
  — the published xxh32 vectors all hash below `0x80000000`, so a
  signed-int32 leak survived a green suite; assert format
  invariants over a sweep, not just point values.
- [Staleness flags are cleared by the drain](./staleness-flags-are-cleared-by-the-drain.md)
  — `embedding_stale` is a handoff signal, not a durable property, so a
  post-hoc E2E assertion on it tests drain scheduling; assert the initial
  write or the settled end state, never the handoff.
- [The seeded branch tip moves at the first Send](./seed-tip-position-shifts-at-first-send.md)
  — the fixture's hero branch ends on a system row the first Send deletes, so a
  pre-launch `MAX(position)` names the position the spec's first user_action
  reuses, one above the real tip, and shifts every classifier window handle;
  anchor on the last `ai_reply`.
- [A literal NUL in a plan file silently rewrites the code it specifies](./plan-file-nul-corruption.md)
  — `file .impl-plans/*.md` should never say `data`; reading tools disagree
  about a raw NUL and each renders a different separator.
- [Xvfb does not hide Electron on a Wayland session](./xvfb-does-not-hide-electron-on-wayland.md)
  — `xvfb-run` sets only `DISPLAY`, which Electron ignores in favour of
  the compositor; pin `--ozone-platform=x11` at launch, and verify by
  where the window rendered, not that Xvfb is running.
- [A worktree with symlinked `node_modules` needs its own Metro cache](./metro-cache-shared-across-worktrees.md)
  — suspected, not reproduced: every checkout shares Metro's transform
  cache, whose key holds no project root while expo-router's transform
  bakes in the app's path, so a bundle can find no routes; give the
  worktree its own `cacheStores` before `build:web`.
- [Vite eagerly bundles a runtime-guarded `require()`, Metro doesn't](./storybook-vite-eager-guarded-require.md)
  — a `typeof window` guard around a Node-only `require()` is safe under
  Metro but can crash every Storybook story importing that module; alias
  the specifier to a stub in `viteFinal`, don't touch the guard.
- [Token-counting fixtures must be prose, not a repeated character](./token-fixtures-need-real-prose.md)
  — a raw `encode` of `'x'.repeat(4000)` reaches tiktoken's byte-pair loop
  as one word and costs ~620 ms against ~0 ms for prose of the same length.
  `countTokens` now cuts runs at 512 characters, at about 20 ms per 1,000
  ASCII characters of a run, so such a fixture is slow, not catastrophic; the
  tell is a timeout that only ever fires on CI.
- [`adb shell input swipe` over a frozen app can land as a tap](./adb-input-swipe-becomes-a-tap.md)
  — it waits for the app after each event, so a short swipe's time runs
  out before a move is sent and the row under it gets a press; the
  emulator's own touch screen, through its console, sends the moves.
- [`eslint --fix` merges a module and its `.native` sibling into one import](./eslint-fix-merges-native-sibling-import.md)
  — the resolver maps both specifiers to one module, so `import/no-duplicates`
  aliases the native symbol onto the web implementation inside the pre-commit
  hook; shared-contract assertions then pass vacuously. Split native tests
  into their own file, and re-run the suite after committing.
- [`.toThrow(ErrorClass)` only verifies the class if a typecheck runs beside it](./tothrow-errorclass-needs-typecheck.md)
  — a deleted error class resolves to `undefined` under Vitest's ESM
  interop and the assertion silently degrades to "did it throw
  anything"; only `pnpm typecheck` catches it.
- [The `unit` Vitest project cannot render RN-Web component chrome](./unit-project-no-rn-web-chrome.md)
  — `@rn-primitives/*`'s un-transpiled `.mjs` JSX and `react-native-svg` /
  `lucide-react-native` / `nativewind`'s externalized `require('react-native')`
  both fail outside Storybook's full `vite-plugin-rnw` combination; component
  behavior belongs in Storybook, not `unit`.
- [A narrow-wrapped `FormRow` story remounts its control after the first frame](./formrow-narrow-story-remount.md)
  — the onLayout correction swaps element trees; pin `stacked` or select
  the viewport tier in any play story below 640 px.
- [Vite-built targets never read `babel.config.js` — wire worklets yourself](./vite-targets-dont-read-babel-config.md)
  — the rnw preset hardcodes `babelrc: false`; Storybook now declares the
  plugin itself, and any new Vite target must too. Prebundled
  `node_modules` libs (gorhom) need an explicit transform as well, and the
  compiler needs its own pass: plugin-react's `retainLines` eats JSX spaces.
- [One `exhaustive-deps` suppression opts the whole component out of React Compiler](./exhaustive-deps-suppression-disables-the-compiler.md)
  — the compiler skips the entire component, silently, and lint has no
  rule for it; `pnpm compiler:check` ratchets every bail-out in CI.
- [React Compiler drops a memo dependency the body doesn't read](./react-compiler-prunes-unread-memo-deps.md)
  — a version or a clock tick listed only to recompute is pruned, and
  `void version` isn't a read; hand the value to what the body calls.
- [React Compiler shares a capture-free handler across every instance](./compiler-hoists-capture-free-handlers.md)
  — hoisted to module scope, per-instance listeners collapse into one that
  the first cleanup removes; tests now run the build's compiler, and
  `react/compiler-runtime` stays prebundled in the browser project. The
  same hoist reorders a read-then-clear of a module-level `let` inside a
  `useState` initializer.
- [Failed Storybook files with zero failed tests](./storybook-load-flake-zero-failed-tests.md)
  — a file-load flake, not a test failure; contention is ruled out
  empirically and serializing the project breaks isolation, so check
  `server.fs.allow` first.
- [Storybook viewport → `useTier` is asynchronous](./storybook-viewport-usetier-async.md)
  — RN-Web's `Dimensions` lags a viewport change, so a story's first
  commit took the previous viewport's tier; the preview now syncs it
  before each story, and a play that resizes the window still waits.
- [A save-session story harness must refresh its data synchronously](./save-session-harness-sync-refresh.md)
  — the provider re-reads each section's patch after `onCommit`, so a
  `useState` harness updates too late and correct code reads as
  "edited mid-save"; model the store with `useSyncExternalStore`.
- [A disabled `IconAction` renames itself](./disabled-iconaction-renames-itself.md)
  — while gated, its accessible name is the disabled reason, so a
  role-and-name query for the enabled label finds nothing; wait for the
  global `isUserEditBlocked` gate to clear before driving it.
- [A UI-language proof sets the OS language by hand and restarts the dev server after a locale edit](./ui-language-proof-run.md)
  — `emulator -change-locale` needs `su`, which Play images lack; a
  packaged boot dialog ignores SIGTERM; a locale edit under
  `pnpm desktop` drops the UI to English, and Metro serves a
  regenerated locale's old files until restarted.

### Native deps / install ritual

- [`beforeunload` cancellation is ignored without sticky user activation](./beforeunload-needs-sticky-activation.md)
  — no gesture means no `will-prevent-unload` at all, which looks exactly like
  a missing guard; tests must click before they type.
- [Native-module RN libs need a dev-client rebuild](./native-dep-expo-link.md)
  — `pnpm add` alone crashes Android for libs with native
  modules; config-plugin step is per-library, not universal.
- [A stale typed-routes file fails a local typecheck CI passes](./stale-typed-routes-local-typecheck.md)
  — `.expo/types/router.d.ts` is written only by the dev server; a checkout
  that predates a route fails `pnpm typecheck` on links to it. Regenerate or
  move it aside, never edit the route code. Its sibling `expo-env.d.ts` does
  the reverse, typing web-only style props (`visibility`) CI rejects.
- [`pnpm patch-commit` drops files you added](./pnpm-patch-drops-added-files.md)
  — only edits to existing files land in the `.patch`; verify the
  file list and hand-append new-file hunks.
- [Metro's native resolution ignores browser-targeted builds](./metro-native-ignores-browser-builds.md)
  — the `browser` main field and `browser` exports condition are
  web-only, and a map that keys on `node` drops native onto its web
  `default`; a dep can work on web and break every Android bundle.
  Deep-import the client build or pin it via `resolveRequest`; if the
  web dist then trips Hermes on `import.meta`, reach for the
  babel-preset-expo polyfill, not a redirect. Verify with a real
  `expo export --platform android`.

### Doc authoring

- [Prettier wrap-mangling traps](./prettier-prose-wrap-traps.md)
  — avoid `+` as a word separator in list items and long
  inline-backtick prose at end of paragraphs; this repo's
  prettier reflows them in distinctive bad ways.

### Meta-rules

- [Library-first defaults](./library-first-defaults.md) —
  exhaust documented library workarounds before rewriting from
  scratch. "Do it correctly" usually means "use the library
  correctly."

## Adding a new entry

1. New file at
   `docs/implementation/lessons-learned/<kebab-slug>.md`. Title is
   the lesson stated as a rule. Body covers Why and How to apply;
   include code where it tightens the point.
2. Cross-reference related lessons with relative-path markdown
   links (`[label](./other-slug.md)`).
3. Add a one-line entry under the relevant section in this
   README's Index.

Prefer lifting a recurring shim into the substrate over
documenting it here — the [substrate fragment leak](./substrate-fragment-layout-leak.md)
lesson IS the meta-lesson that this directory shouldn't grow
forever.
