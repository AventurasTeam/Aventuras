# React Compiler shares a capture-free handler across every instance

React Compiler hoists a function that captures nothing from its component or
hook to module scope. Two instances of the hook then hold the **same**
function, and anything keyed on function identity treats them as one.
`addEventListener` is: it dedupes a listener added twice by reference, and
removes it for everyone on the first `removeEventListener`.

`useUnsavedChangesGuard` hit it. Each dirty surface added its own
`beforeunload` handler, `(event) => event.preventDefault()`, with a comment
saying per-surface was the point. Compiled, every surface added one shared
function, so the first surface to go clean unhooked the prevent for every other
still-dirty one. The shipped bundle showed it directly:
`const t=p;window.addEventListener("beforeunload",t)`, with `p` at module
scope. The fix holds one module-level listener while a set of per-instance
tokens is non-empty, which no hoisting can merge.

## Why it stayed hidden

Neither test project ran the compiler. The unit project used vite's plain
transform, and Storybook's babel pass carried only the worklets plugin (see
[Vite-built targets never read `babel.config.js`](./vite-targets-dont-read-babel-config.md)).
The guard's two-surface test passed against code that never ships.

## How to apply

- Both projects now run the build's own compiler over app sources
  (`reactCompilerVitePlugin` in `scripts/react-compiler.ts`, resolved through
  `babel-preset-expo`). A new Vite-built target must wire it too, as that Vite
  plugin ahead of any other Babel pass
  ([why not in plugin-react's](./vite-targets-dont-read-babel-config.md#the-compiler-cant-share-plugin-reacts-babel-pass)).
- Compiled code imports `react/compiler-runtime`. Keep it in the browser
  project's `optimizeDeps.include`: discovered mid-run, it re-optimizes the
  dependency bundle and fails every story file importing at that moment with
  "Vitest failed to find the current suite", while every test reports green.
- A per-instance listener, timer or subscription keyed on a function must not
  rest on the function being distinct. Key it on an object the instance owns.
- A test that calls a component as a plain function breaks once the component
  is compiled: it reads its memo cache, which needs a render. Call it inside
  `renderHook`.

## The same hoisting can reorder a read and a clear

The hoist also miscompiles a lazy `useState` initializer that reads a
module-level `let` and then clears it. React Compiler 1.0.0 turns

```ts
useState(() => {
  const b = pending
  pending = null
  return b
})
```

into `useState(_temp)` with `function _temp() { pending = null; return pending }`:
the local is folded away, the clear runs first, and the initializer always
returns `null`. Reproduced with the build's own compiler (the version
`babel-preset-expo` resolves) in the 2026-12-20 triage pass; compiling the
shipped files that hold a module-level `let` found no instance.
`takePendingLanding`, where Slice 7.13 met it, is a plain function a
`useCallback` calls. Read and clear such a value in a plain function outside
the hook, as it does, rather than inline in an initializer the compiler can
hoist.
