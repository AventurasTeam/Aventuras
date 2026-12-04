# Hermes lacks some recent builtins

**Symptom.** Code that runs on web and in the unit tests throws
`TypeError: undefined is not a function` on Android. 5.9 shipped
`Array.prototype.toSorted` into close code; only review caught it.

**Why.** The Android app runs on Hermes 0.14.1 (RN 0.83's bundled
engine; Hermes V1 is opt-in). Node 24 and Chromium carry builtins it
lacks. Read from the release runtime's `libhermesvm.so` (the
`hermes-android-0.14.1-release.aar` Gradle caches), not run on a device:
the names `toSorted`, `isWellFormed`, `toWellFormed`, `groupBy`,
`withResolvers`, `fromAsync`, `structuredClone` and Set's `union`,
`intersection`, `difference`, `symmetricDifference`, `isSubsetOf`,
`isSupersetOf` and `isDisjointFrom` are absent, while `toReversed`,
`toSpliced`, `findLast`, `flatMap`, `replaceAll` and `hasOwn` are
present. `hermesc` (the `hermes-compiler` package) holds no builtin
names at all, so it can't answer the question.

**How to apply.**

- `eslint.config.js`'s `HERMES_BUILTIN_BANS` rejects the absent names
  it can match safely in code that ships to the app; tests, scripts,
  Electron main, E2E and stories are exempt, since they run on Node or
  in the browser.
- The lint can't see Set's methods: `union` is also zod's `z.union`, and
  ESLint has no types here. Don't call them on a `Set`.
- `structuredClone` is absent too; `lib/diagnostics`'s HTTP sink keeps a
  fallback for it.
- Before reaching for a builtin newer than ES2022, check the runtime
  the same way (unzip the aar, `grep -ao <name> jni/*/libhermesvm.so`,
  and compare against a builtin known to exist).

Found 2026-11-14 in a triage pass, from 5.9's clustering review.

## React Native's `AbortSignal` lacks `any` and `throwIfAborted`

**Symptom.** Run under React Native's abort classes with no shim,
`streamText` ends every narrative stream with a `TypeError` error part,
and a close's tool step whose model sent a call that doesn't parse
rejects with a `TypeError` instead of returning the call as invalid.
Node words them `AbortSignal.any is not a function` and
`abortSignal?.throwIfAborted is not a function`; Hermes prints
`undefined is not a function`, as above. The web export, Electron and
Node run both paths clean.

**Why.** The gap is React Native's, not Hermes': `setUpXHR.js`
(`react-native/Libraries/Core`) installs `abort-controller` 3.0.0 as
the global `AbortController` and `AbortSignal`. Its signal has no
`any`, `timeout` or `throwIfAborted`, can't be constructed directly,
and its `abort()` drops the reason, so `signal.reason` is always
`undefined`. AI SDK v7 merges abort signals with `AbortSignal.any`,
and `streamText` always merges the call's signal with a stream-retry
controller of its own. `parseToolCall` calls `throwIfAborted` on every
tool call that fails to parse, and on its repair path.
`AbortSignal.timeout` is reached only through the SDK's `timeout` call
option. Read in the installed `ai` 7 and run under abort-controller's
classes in Node (`lib/ai/hermes-abort.test.ts`).

**How to apply.**

- `lib/polyfills/abort-signal.ts` installs `AbortSignal.any` and
  `AbortSignal.prototype.throwIfAborted` on the global class, each only
  where it is absent, so the web, Electron and Node keep their own. App
  code calls neither: `boundedSignal` (`lib/abort.ts`) composes a
  cancel with a deadline.
- `AbortSignal.timeout` stays unshimmed, so no call passes the SDK's
  `timeout` option. A `generateText`, `streamText` or `embedMany` call
  takes one `abortSignal`, composed with `boundedSignal` first when two
  things can stop it.
- Never rely on an abort's reason on native; it is `undefined`.
  `abortCauseOf` (`lib/abort.ts`) tells a timeout from a stop.
- The SDK calls `throwIfAborted` at more sites, including paths the app
  doesn't take today: a `generateText` step after the first,
  `streamText`'s stream retry (`streamRetries` stays unset), the
  Google and OpenRouter adapters, and provider-utils' experimental
  decision, evaluation and extraction entries. The shim covers them too.
- The emulation test reaches only the paths it drives. To check a new
  SDK version, grep every package the move brought in and read each
  hit's caller; `--include='*.js'` skips the maps and typings:

  ```sh
  grep -rnoE --include='*.js' 'AbortSignal\.(any|timeout)|throwIfAborted' node_modules/ai/dist node_modules/@ai-sdk/*/dist node_modules/@openrouter/ai-sdk-provider/dist node_modules/@workflow/serde/dist node_modules/eventsource-parser/dist
  ```

Found 2026-12-03, planning Slice 7.1's move to AI SDK v7.
