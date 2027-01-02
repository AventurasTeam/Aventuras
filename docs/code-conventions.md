# Code conventions

How the source tree stays consistent — module boundaries, state
placement, the action layer, type design, component taxonomy, and the
smaller disciplines (i18n, testing, forms, package manager). Some rules are
mechanically enforced today; others are convention-only. Each section
says which.

The operational reminder layer lives in
[`.claude/rules/code.md`](../.claude/rules/code.md) — it cites back
to the anchors here. This doc is the source of truth for the
**what** and **why**; that file adds AI-edit reminders.

## Module structure

Each subdirectory of `lib/` is a **module** — `lib/density/`,
`lib/themes/`, `lib/toast/`, and so on. A module exposes a public
API through its root `index.ts`, and that root barrel is the only
public entry. Everything else in the module is internal.

- **Inside a module, imports are free.** Files import each other by
  relative path in any direction, including across nested
  subdirectories. All of it counts as internal.
- **From outside the module, import only the root `index.ts`.** This
  applies to every importer outside the module — `app/`,
  `components/`, `hooks/`, and other `lib/` modules alike. Deep
  imports into a module's internal files are errors.
- **A nested `index.ts` is still internal.** `lib/foo/sub/index.ts`
  does not become a second public entry; outside code cannot import
  `@/lib/foo/sub`. Only the module-root barrel is public.
- **Types are part of the public API.** A deep `import type` from a
  module's internals is banned the same as a value import. Re-export
  public types from the root `index.ts`.
- **`lib/pipeline` and `lib/actions` have two exceptions.** The actions
  barrel re-exports code that imports the `lib/pipeline` barrel, so a
  value import of the actions barrel from `lib/pipeline` closes a
  require cycle, and a test's mocked `@/lib/pipeline` then resolves to
  the real one. `lib/pipeline` takes no value import of `@/lib/actions`;
  it may deep-import `@/lib/actions/types` instead, the one internal
  file it may name, and reaches the action layer's functions through
  the delta action port boot wires.
- **`lib/actions` imports nothing from `lib/history`.** `lib/history`
  imports the actions barrel, so the reverse import would make a cycle;
  the diff cache registers with the action layer's `onLogRewritten` hook
  instead.
- **Tests and their fixtures are exempt.** A test file, or a fixture
  under a `__tests__/` folder, may import any module's internals: a
  test stages state the public API has no reason to expose. A helper
  the tests of several modules share lives in the `__tests__/` folder
  of the module whose thing it fakes, as `lib/db/__tests__/test-db.ts`
  and `lib/diagnostics/__tests__/spy-logger.ts` do.
- **Build scripts are exempt.** Files under `scripts/**` run through
  `tsx` (Node) and legitimately read module internals for data and
  logic; they cannot import the React-Native-coupled public barrels.
  The rule is turned off for that path.

Top-level bare files such as `lib/utils.ts` are shared helper files,
not modules. They have no barrel and no public-API boundary — import
the named helpers directly.

Mechanically enforced by `eslint-plugin-boundaries` (v6) via the
`boundaries/dependencies` rule at `error`. Each `lib/*` folder is a
folder-mode boundaries element; the rule disallows any cross-module
import whose target is not the module's `index.ts`.

## State placement

Three tiers, narrowest first:

- **Component-local** — `useState` for state that no other component
  reads.
- **Cross-component ephemeral** — transient UI state shared across
  components (open panels, selection, hover intent) lives in
  `lib/stores/ui/`. These stores are unrestricted: read and write
  freely.
- **Domain-class Zustand stores** — the active working dataset.
  These stores expose **mutators only**. Nothing outside the store
  or the [action layer](#action-layer) calls `setState`; the store's
  namespace shape mechanically prevents it. Callers invoke named
  mutators, never poke the state directly. A store that **mirrors a
  persisted SQLite table** is the special case: it exposes read
  selectors plus hydrate and **no value-setter** — writes go through
  the action layer, which re-hydrates it (see
  [Syncing a store after a write](#syncing-a-store-after-a-write)).
  A working-set store holds one branch, and a read of it names that
  branch: the stores expose no row read, `getById` or derived getter
  without one, and a branch the store doesn't hold reads as empty.
  `getLoadedBranch()` tells a branch that isn't loaded from one that is
  loaded and empty.

SQLite remains canonical for persistent data; the Zustand tier is
the in-memory working copy.

The app-settings snapshot (`getAppSettings()`, `useAppSettings()`)
hands out the store's live objects, and a run's snapshot holds them by
reference for the whole run. Its type is readonly one level deep only:
a `push` or an index assignment on its collections fails to compile,
but a nested write (`providers[0].apiKey = …`) does not. Writers stay
**copy, persist, rehydrate** by convention: they never mutate what the
snapshot returns, and the store changes only through a rehydrate's
Zod parse. A deep-readonly type was measured at about 108 type errors
across 40 files (2026-12-20), too wide a ripple for what it guards.

Infrastructure `lib/*` modules that own runtime state internally —
the `lib/diagnostics` gate, the `lib/toast` queue — keep that store
**in-module**, not in `lib/stores`. The three tiers above govern the
app's domain and ephemeral-UI working set; a module's own machinery
is not a fourth tier and does not relocate to `lib/stores`.

## Action layer

A single layer spans pipeline writes and UI writes — there is no
separate "UI actions" versus "pipeline actions" split. Actions are
organized by domain under `lib/actions/<domain>/`.

The action layer mediates between Zustand and SQLite. SQLite is
canonical: the write runs in one SQLite transaction
(`runInTransaction`), and the store reflects it afterward (see
[Syncing a store after a write](#syncing-a-store-after-a-write)) —
the store update is not part of the SQLite transaction. Single-store,
memory-only mutations that touch nothing else stay inside the store
file as mutators; the action layer exists for writes that persist to
SQLite or cross stores.

Within a domain, files split by whether the write is delta-logged:
`register.ts` (or `register-<target>.ts` where a domain registers
several) holds the handlers registered through the delta registry;
`operational.ts` holds the non-delta write seam — compute-lifecycle
columns and other state the delta log does not carry. A domain that
writes only one of the two carries only that file.

### Syncing a store after a write

A store that mirrors a SQLite table stays in sync by **re-hydrating
from the DB**, not by being set directly. The action runs the write
in one SQLite transaction, then `await`s the store's hydrate
(re-read plus apply) as its last step — so by the time the action
resolves the store already reflects the write, with no stale window.
The store's content stays a pure function of the DB.

This is why a persisted-mirror store exposes **read selectors plus
hydrate, never a value-setter**. With no arbitrary-write surface the
only way the mirror changes is "reload from canonical SQLite," so no
caller can desync it from the database — the footgun of a setter that
mutates memory without persisting (silently lost on the next hydrate)
never exists to be called.

Two hydrate shapes, split by who touches the DB:

- **Row-fed `hydrate(...)` is a method on the store object**
  (`entriesStore.hydrate(branchId, rows)`,
  `wizardStore.hydrate(state)`) — the caller (an action) already
  holds the rows; the store just applies them.
- **DB-reading refresh is a free `rehydrateX(db)` export colocated
  with its store** (`rehydrateStories`, `rehydrateAppSettings`) —
  it reads SQLite itself, so it sits beside the store rather than
  on it, keeping the store object free of query code. Don't fold
  these into the store namespace.

### Read-view immutability

Wherever a store hands out a reference that aliases live state — a
getter return, a `useX` selector input, an exported snapshot type —
array, `Record`, and `Map` fields are typed `readonly` /
`ReadonlyMap`, so in-place mutation (`push`, index-assign, `set`)
is a compile error at the call site instead of a silent store write
that fires no subscriber notification. Array/record level is
enough; deep per-field `readonly` is overkill. Derived helpers that
return freshly-built arrays (`getByKind` and friends) carry the
same `readonly` annotation for consistency, and downstream
signatures accept `readonly T[]` rather than forcing copies.

Re-hydrate is the default and, for a singleton or small row, is
effectively instant: one indexed read, a few milliseconds across the
desktop IPC bridge. A store hot enough that re-reading it per edit
shows up in a profile may apply the change optimistically instead —
but that mutator stays **package-private to the action layer**
(boundaries-lint, like a raw store handle), never reachable from a
component. A mutator that lives on an exported store object is
invisible to the boundaries rule, which sees imports, not property
access, so it is restricted with `no-restricted-properties` in
`eslint.config.js` instead: `generationStore`'s run mutators belong to
the orchestrator and the prose-reversal bracket, since a stray caller
can leave the hard gate or the reversal barrier stuck. The close's
record mutators (`setPendingClose`, `clearPendingClose`,
`clearDeferredClose`) belong to the files that write those records
(`lib/actions/chapters/**`, `chapter-close-boundary.ts` and
`memory-chain.ts`), and `clearPendingClose` also to the prose-reversal
bracket, since a stray write makes the next Send start a close nobody
owes or skip one that is owed. `dropBranchRecords`, which drops every
record a deleted branch holds (its deferral, close pick, re-run and
hold), belongs to the two deletes alone (`delete-story.ts` and
`delete-branch.ts`), since a stray drop forgets a close or a hold that
nothing restores. The re-run's record mutators (`setPendingRerun`,
`clearPendingRerun`) belong to the re-run's start (`close-rerun.ts`)
alone; the store clears the record as the chain ends, and a delete
drops it. `setCloseProgress` and `setMetadataProgress` are the
orchestrator's. The lint holds each owner to its own mutators: the
record writers call neither the run mutators, `dropBranchRecords` nor
either progress setter, and outside
`close-rerun.ts` no re-run record mutator; the two deletes call
`dropBranchRecords` and none of the others; the orchestrator calls no
record mutator, and the bracket calls only the run mutators and
`clearPendingClose`.

Failure handling is **not** part of this mechanism — it is a
per-store, per-context policy, and the mechanism itself carries no
default-fallback. A post-write re-hydrate **keeps the current store**
on a transient read failure (the write already committed; SQLite is
canonical, and the next hydrate reconciles). A value that something
goes on acting on doesn't wait for that hydrate: the Story Settings save
hands the settings and the definition it wrote to the open story, where
runs read them, and both, with the columns it wrote, to the story's row,
which its tabs read, through `storiesStore.applySaved` (saves of one
story take turns, and each publishes in the tick it reads the row, so
none puts an older copy over a newer; a load or a branch switch the save
lands in keeps the open story's settings and definition over the ones it
read), and turning
diagnostics off closes the gate through
`appSettingsStore.applyDiagnostics`. The two mutators are the mirrors'
exceptions to the no-value-setter rule: they take only what a commit put
on disk, and the lint holds them to `update-story-settings.ts` and
`lib/actions/settings/diagnostics.ts`. Fallback belongs only to
**boot hydration**, for the handful of stores loaded at app start,
and even there it splits by criticality: state whose loss is harmless
(a toggle whose safe default is off) may default-and-continue, while
destructive-to-lose state (app settings — providers, API keys)
**blocks at a recovery screen** rather than silently resetting.
Defaulting app settings on a failed read is an M1 stopgap until that
screen lands — don't read it as the pattern's norm.

## Type design

Tighten a type when the design already knows more than the type says.
Tightening is a type or API change: a closed union instead of
`string`, `readonly`, a required parameter instead of an optional one,
one argument where two could disagree. It is not a new runtime check.
Convention-only; the slice review
([`aventuras-slice-review`](../.agents/skills/aventuras-slice-review/SKILL.md))
applies it to every type-design finding.

Tighten when any of these holds:

- **Boundary.** Other modules or later slices build on the type:
  action-layer results, store APIs, substrate helpers.
- **Known shape.** The design already fixes the values (a known set of
  result codes, a table-to-kind mapping, a Zod schema) and the type is
  looser. Encode the designed shape, not a loose placeholder.
- **Invariant kept by convention.** Correctness depends on every caller
  remembering something: passing a guard, emitting a create before its
  links, taking locks in sorted order. The type or the API carries it
  instead.

It holds even when every caller is correct today, and that isn't a
reason to skip it. It is defence for its own sake, and skipped, when it
adds runtime checks for states the types already exclude, re-validates
data a Zod boundary already checked, guards against a caller that
doesn't exist and isn't planned, or makes an API harder to use without
removing a real invalid state. A type-only change (`readonly`, a
narrower type) is never that. A change that makes an invariant
unnecessary, such as a runner that accepts either order, counts as an
API change, not a runtime check.

The scope is code the slice adds or changes. Looseness in older code
is filed as a deferral, not fixed in passing, and a slice that adds one
more caller of an older loose API doesn't bring that API into scope.

## Component folder taxonomy

Four homes, by scope:

- **Primitives** → `components/ui/` — single semantic role.
- **Domain-agnostic compounds** → `components/compounds/` — peer
  compositions of primitives with no domain knowledge.
- **Single-domain compounds** → `components/<domain>/` — compounds
  tied to one domain (entity, story, reader, and so on).
- **Shells** → `components/shells/` — layout shells for top-level
  screen routes.

The canonical decision rule and folder anatomy live in
[Directory layout](./ui/components.md#directory-layout).

## i18n discipline

No raw user-facing strings in components. All chrome (labels,
buttons, menu items, toasts) routes through `t()`. Author copy as
translation keys, not inline literals.

Convention-only: `eslint.config.js` has no literal-string rule, so a
raw string lints clean and review is what upholds this.

**No `t()` at module scope.** A `t()` evaluated at module load (an
option list, a label table) resolves once, in the language the bundle
loaded under, so it stays English under a stored language and across a
rebuild. Build such lists at render or inside a function.
`lib/i18n/module-scope-t.test.ts` enforces it: it fails on a `t()` or
`i18n.t()` call outside any function body in `app/`, `components/`,
`hooks/` and `lib/`, stories and tests aside.

## Testing discipline

Unit-test the **logic**: `lib/*` modules, pure functions, reducers,
state machines, classifier output parsers. These are the surfaces
where a regression is silent and a test pays for itself.

Component behavior is verified by **UI smoke test, Storybook, or
manual** check — not by exhaustive render assertions. There are **no
coverage thresholds**; coverage is a diagnostic, not a gate.

`pnpm coverage:lib` prints the per-module `lib/*` coverage table
(unit project only; every `lib/**` module is enumerated, so an
untested module shows as a `0%` row rather than dropping out, and
`skipFull` is disabled so fully-covered modules stay visible — the
text reporter otherwise hides exactly the rows that prove a 100%
bar). Coverage settings live exclusively in `vitest.config.ts` —
CLI `--coverage.*` dot-overrides crash the storybook project's
preset loader, so never pass them; change the config instead.

**Tests run compiled.** The unit and Storybook projects run the build's
React Compiler over app sources (`scripts/react-compiler.ts`), so a hook
whose correctness rests on what the compiler memoizes or hoists is tested
as it ships. A test that calls a component as a plain function fails once
the component is compiled; call it inside `renderHook`
([compiler-hoisted handlers](./implementation/lessons-learned/compiler-hoists-capture-free-handlers.md)).

**A guarded store's subscriber fault fails its test.** The guard
([Ingress](./observability.md#ingress)) hides a throwing or looping
component from the code that writes, so the unit and Storybook setups
fail a test in which it caught a fault, and let the fault through after
ten, so an endless update loop ends. A test that throws on purpose calls
`allowSubscriberFaults()`.

**Wait on a state or on timer order, never on a time.** A test that
expects a change waits for it with `waitFor`. One that checks that a
read changed nothing calls `flushReads()`
([`lib/cache/__tests__/flush-reads.ts`](../lib/cache/__tests__/flush-reads.ts))
first, which runs past every read whose stand-in answers at once,
whatever the machine's load. Without React, a zero timer does the same
for code that runs in microtasks. A slower read is held by a promise the
test resolves itself. A pause of some milliseconds can end before the read
does, and the check then passes without having looked.

**Give `beforeEach` a block body.** Vitest treats a **callable**
return value from `beforeEach` as a teardown callback and invokes it
after each test. A concise arrow hides one: `mockReset` / `mockClear`
return the mock for chaining, and a mock is callable — so
`beforeEach(() => someMock.mockReset())` runs the mock's own
implementation after every test. When that implementation throws, the
throw is reported as a test failure whose stack points at the `throw`
statement, reading exactly like "the code under test mishandles
errors" while the code is fine. Returning a non-callable is harmless
(`vi.useFakeTimers()` and `vi.clearAllMocks()` both return `vi`),
which is why the trap is rare enough to be surprising. Write
`beforeEach(() => { someMock.mockReset() })`.

**A story with no viewport global runs at desktop tier.** Storybook's
vitest addon applies `setViewport(parameters, globals)` before each
story, and its default is 1200x900 — not a neutral width — so a story
meant to exercise phone or tablet behaviour and omitting the global
tests desktop and passes for the wrong reason. Select a tier with
`globals: { viewport: { value: 'mobile1' } }`; no `vi`, no
`Dimensions.set()`, no `@vitest/browser-playwright` import. **Only
named keys work.** `setViewport` honours a key present in
`{...MINIMAL_VIEWPORTS, ...options}`, so the `'{width}-{height}'` form
that appears in Storybook's own type declarations silently falls back
to the default rather than failing — measured: `'320-480'` yields
1200x900, `'mobile1'` yields 320x568. Beside the built-ins,
`.storybook/preview.tsx` adds `phone360` (360x800), `phone390`
(390x844), `tablet640` (640x900) and `keyboardUp320` (320x284) for
every story; a width one file needs alone stays in that file's meta, as
the close modal's do. Preview spreads `MINIMAL_VIEWPORTS` back into its
options, since options set there replace the toolbar's built-ins.

An inline-width wrapper is **not** a substitute for a component that
reads `useTier()`, which measures the window rather than the
container. Several narrow-named stories
(`master-detail-layout.stories.tsx`, `wizard-shell.stories.tsx`) wrap
in a 360/375 px frame and carry a visible caveat saying so; the
viewport global is what would let them actually assert the tier.

**A play story that wraps `FormRow` below 640 px must pin `stacked`.**
`FormRow` guesses its layout from `useTier()` on the first frame and
corrects from `onLayout` afterwards; the two branches are different
element trees, so the correction **remounts `children`**. A play
function that captures a node before that async correction lands
asserts against the branch that is about to disappear and goes
vacuously green — or types into an input that is remounted
mid-keystroke. Pass `stacked` (or `stacked={false}`) explicitly in
any story whose wrapper width disagrees with the viewport tier, or
select the tier with the viewport global so guess and measurement
agree. Details:
[lessons-learned → FormRow narrow-story remount](./implementation/lessons-learned/formrow-narrow-story-remount.md).

End-to-end (Playwright + Electron) coverage of the cross-subsystem
seams is a separate layer with its own spec:
[`testing.md`](./testing.md).

## Forms

Input clusters with a submit button use `react-hook-form` — multi
field forms with validation and a commit step. Inline single inputs
(a rename field, a search box, a toggle row) stay component-local
with plain `useState`; pulling them into a form library buys nothing.

A host sets an `Input`'s or a `Textarea`'s `value` in the change handler
itself. One that waits, for a timer, a promise or a transition, reads as
refusing the key, and the field takes it back. One that writes it again
from a passive effect undoes a key that landed in between
([why](./implementation/lessons-learned/portal-controlled-textinput-caret.md#contract-and-known-limits)).

Both are convention-only: no lint rule tells a form cluster from an
inline input, or a late `value` from a prompt one, so review is what
upholds them.

## pnpm and patches

pnpm is the only supported package manager. Three guards enforce it:

- `engines.pnpm` in `package.json` pins the required range.
- `engine-strict=true` in `.npmrc` turns an engine mismatch into a
  hard failure rather than a warning.
- The `only-allow` preinstall guard rejects `npm` and `yarn`
  outright.

Dependency patches live under [`patches/`](../patches/) and are
referenced from `pnpm-lock.yaml` via `patchedDependencies`. Add or
edit a patch through pnpm's patch workflow so the lockfile entry and
the patch file stay in sync; never hand-edit installed package files.

A pull that changes a patch or the lockfile installs nothing by
itself, and Metro then bundles the unpatched package silently. Two
guards cover it:

- `verifyDepsBeforeRun: error` in `pnpm-workspace.yaml` stops any
  `pnpm run` or `pnpm exec` after a patch is added or removed or a
  `package.json` changes, with a hint to run `pnpm install`. pnpm
  rechecks patch contents and the lockfile only after a `package.json`
  change, so it misses an edited patch or a lockfile-only change.
- lefthook warns after a checkout, merge or rebase that moves `HEAD`
  across a change to `pnpm-lock.yaml` or `patches/`
  ([`check-deps-changed.sh`](../scripts/check-deps-changed.sh)). It
  only warns: an install from a git hook would go through a scratch
  worktree's symlinked `node_modules`.

A scratch worktree whose `node_modules` is
a symlink to another checkout's always reads as out of sync, even at
the same commit, because pnpm records each patch by its absolute
path. Run pnpm there with `pnpm_config_verify_deps_before_run=false`,
or call `node_modules/.bin` directly.

## Commenting and imports

Canonical home for both stays in
[`.claude/rules/code.md`](../.claude/rules/code.md) — not duplicated
here. See
[Commenting discipline](../.claude/rules/code.md#commenting-discipline)
and [Import wildcards](../.claude/rules/code.md#import-wildcards).

## Lessons learned

Indexed implementation pitfalls and runtime gotchas live in
[lessons-learned](./implementation/lessons-learned/README.md). Check
the index before touching the substrate an entry references — the
entries record the non-obvious failure modes that cost time the
first time around.
