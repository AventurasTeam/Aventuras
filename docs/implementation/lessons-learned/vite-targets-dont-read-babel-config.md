# Vite-built targets never read `babel.config.js` — wire worklets yourself

`useAnimatedStyle` without an explicit dependency array works under Metro
only because `babel.config.js` enables `react-native-worklets/plugin`, which
injects the `updater.__closure` the hook reads. A Vite-built target sees none
of that: `@storybook/react-native-web-vite`'s preset hardcodes
`babel: { babelrc: false, configFile: false }`, so the repo's Babel config is
unreachable no matter what it contains.

Storybook — the repo's one Vite target — now passes the plugin explicitly via
`framework.options.pluginReactOptions.babel.plugins` in `.storybook/main.ts`.
The preset spreads that object _after_ its own two flags, so it merges without
ever re-opening `babel.config.js`. **A new Vite-built target starts from zero
again and must do the same.** React Compiler runs ahead of worklets, as its
own Vite plugin rather than in that list
([compiled tests](./compiler-hoists-capture-free-handlers.md); the next
section says why).

## The compiler can't share plugin-react's Babel pass

`vite-plugin-rnw` runs a nested `@vitejs/plugin-react` 5 whose dev transform
sets Babel's `retainLines` unless it spots the compiler by the bare name
`babel-plugin-react-compiler`. The repo passes the compiler resolved through
`babel-preset-expo`, to test the version the build ships, so it isn't spotted.
The compiler rewrites multi-line JSX text to its trimmed value but keeps the
original locations; `retainLines` then puts the line break back before the
next `{expression}`, and the JSX transform after it trims that line's trailing
space. `⚠ {value}` on its own line rendered as `⚠value` in every story, while
Metro, which turns JSX into calls in the same Babel pass, kept the space.
`reactCompilerVitePlugin` (`scripts/react-compiler.ts`) gives the compiler a
pass of its own with `retainLines` off, first among the `pre` plugins so
worklets still sees compiled code; `components/dev/compiled-jsx-text.stories.tsx`
pins both the compiled output and the space.

## Libraries in `node_modules` are prebundled without the plugin

The `pluginReactOptions.babel.plugins` wiring above reaches app source only. A dependency that relies on worklet
autoworkletization (a prebuilt lib with no `__closure`) never meets that plugin: the dev server
and the vitest lane serve it from Vite's dependency prebundle, and in a build the React plugin's
Babel pass skips `node_modules`. On web its `useAnimatedReaction` then subscribes only to its
deps array and never re-fires. `@gorhom/bottom-sheet`'s backdrop froze at `pointer-events: none`.
Storybook now runs one explicit transform over `@gorhom/bottom-sheet` (`.storybook/main.ts`),
registered twice: as a `rolldownOptions` plugin in `optimizeDeps` for the dev server and the
vitest lane, and as a build-only Vite plugin, because `storybook build` does no dependency
prebundling and gorhom reaches the regular plugin pipeline there. Vite 8 prebundles with
rolldown, and `esbuildOptions` plugins are deprecated and didn't take effect here. A new
dependency with this shape needs both entries. Vite hashes optimizer plugins by name only, so the optimizer plugin's
name carries a version token to bump on any change to the transform, and a stale prebundle
clears with `node_modules/.cache/storybook`. Metro compiles `node_modules` through
`babel-preset-expo`, so the app is unaffected.

## Why it stayed hidden

One defect, two failure modes, and the quiet one passes CI. The hook throws
under `__DEV__` — Storybook's dev server, where `vite-plugin-rnw` defines
`__DEV__` as `mode === 'development'` — and silently builds
`dependencies = [undefined]` under `mode: test`, where the animation renders
but never runs. CI runs only the vitest projects of `pnpm test:run`, so it
only ever saw the quiet half.

**Symptom of the loud half.** A story renders blank with `ReanimatedError:
useAnimatedStyle was used without a dependency array or Babel plugin` in the
dev-server console while the vitest lane stays green. The throw escapes to
Storybook's ErrorBoundary and takes the whole component with it, not just the
animated subtree, so the visible symptom is far larger than the cause.

## The traps that survive the fix

**`[]` is worse than omitting the argument.** An empty array is truthy, so
`!dependencies` is false and the `__DEV__` throw never fires, while
`dependencies?.length` is 0 so `inputs` stays empty and the reactive mapper
never re-fires. It silences the only guard while supplying no dependency.

**Only `useAnimatedStyle` has a guard at all.** The dev-throw string appears
solely in `useAnimatedStyle.js` — grepping the Reanimated module tree confirms
it. `useDerivedValue` and `useAnimatedProps` have no `__DEV__` check
whatsoever, so if a target ever loses the plugin again, those fail silently in
_both_ modes with no loud half to catch it.

## How to apply

- Any new Vite-built target that compiles this repo's components declares
  `react-native-worklets/plugin` in its own Babel plugin list. Assume
  `babel.config.js` is invisible to it.
- Give it the compiler through `reactCompilerVitePlugin`, never in a Babel pass
  that may set `retainLines`.
- Never pass `[]` as a placeholder dependency array. List the real values, or
  omit the argument.
- Explicit dependency arrays remain the house style at web-reachable call
  sites — they are correct independent of which bundler ran, and they keep the
  hook honest if the plugin wiring regresses.

Related: [Reanimated 4 async SV write](./reanimated4-async-sv-write.md) and
[Vite eagerly bundles a runtime-guarded `require()`, Metro doesn't](./storybook-vite-eager-guarded-require.md)
— both are Vite-versus-Metro divergences in how this repo's Reanimated
surface gets built.
