# Development rules

The rules for changing this codebase, one line each. Each links to the document that states the rule
in full: where it applies, what to do, and the short reason. That document links the measurements
and sources behind it.

[AGENTS.md](../../AGENTS.md) repeats the rules under [Every change](#every-change). The architecture
of each area is in [ARCHITECTURE.md](../ARCHITECTURE.md). The decisions that span areas are indexed
in [docs/README.md](../README.md); local ones are reached from the code they govern.

## Every change

- Run `check`, `test` and `lint` before calling a change done. None of them renders a component, so
  run the app for anything the UI shows. [testing.md](testing.md)
- Comment only what the code cannot say: an invariant, a non-obvious constraint, a reason. No
  history, measurements, self-referential prose or restatements. [comments.md](comments.md)
- Match the surrounding code, unless that means a dated idiom. [code-style.md](code-style.md)
- Write new code, and code you are already changing, in the current idiom of the installed versions,
  keeping the modernizations out of the commit message. [modern-code.md](modern-code.md)
- Use no JS, CSS or Web API newer than Chrome 111 / Safari 16.4 unless MDN says it works there.
  [platform-support.md](platform-support.md)
- Read an area's decisions and architecture doc before changing it. Record a decision as an ADR in
  the PR that makes it, and update an area doc in the same commit when the behaviour it describes
  changes. A new decision adds only a one-line pointer to an area doc, never a description.
  [ARCHITECTURE.md](../ARCHITECTURE.md), [docs/README.md](../README.md)

## TypeScript and Svelte

- Svelte 5 runes only, no legacy store syntax. [code-style.md](code-style.md#svelte)
- Import `src/lib` as `#lib/…` with the file's real extension; there is no `$lib`.
  [code-style.md](code-style.md#imports)
- Import a service through its `index.ts`, not its internals. [code-style.md](code-style.md#imports)
- Never write `?? <default>` for a value that has a default in `ai/core/defaults.ts`.
  [code-style.md](code-style.md#defaults)
- Build a new UI primitive on bits-ui by hand; do not run the shadcn-svelte generator.
  [ui-components.md](ui-components.md#primitives)
- Build a modal, a confirmation or a control in a feature colour from the catalog's components.
  [ui-components.md](ui-components.md)
- Check the Tauri and AI SDK doc indexes before a general web search.
  [external-docs.md](external-docs.md)

## Prompt templates

- A template change that an edited or custom pack will not pick up gets an
  `## Updating your prompt pack` section in its PR.
  [prompt-template-changes.md](prompt-template-changes.md)

## Tests

- Put logic that needs a test in a plain `.ts` module; a `*.svelte.ts` module cannot be imported by
  a test. [testing.md](testing.md)
- Opt a test into the DOM per file with `// @vitest-environment jsdom`; every other file stays on
  `node`. [testing.md](testing.md)
- Keep live provider tests out of required CI. [testing.md](testing.md#discovery-provider-tests)

## Network

- Send remote HTTP through the plugin helpers, never the WebView's `fetch`.
  [network-requests.md](network-requests.md)
- After an abort without a request guard, check `signal.aborted`; the plugin never throws an
  `AbortError`. [network-requests.md](network-requests.md#aborts-and-timeouts)
- Bring in no second TLS provider on the Rust side.
  [network-requests.md](network-requests.md#rust-side)

## Database

- Never edit, rename or delete a migration that's in master; add a new one, with LF line endings.
  [persistence.md](../architecture/persistence.md#database-and-migrations)
- Never `BEGIN` from the frontend; send statements that must land together through
  `database.transaction()`. [persistence.md](../architecture/persistence.md#database-and-migrations)

## Builds and releases

- Read how a generation survives the background on iOS before changing the `generation` plugin; it
  needs iOS 26 and a real device. [ios-background-generation.md](ios-background-generation.md)
- Never run `tauri android init` over the tracked `src-tauri/gen/android/`. Generate
  `src-tauri/gen/apple/` only with the bootstrap workflow.
  [release.md](release.md#building-android), [release.md](release.md#building-ios)
- Never hand-edit the generated `RustWebView.kt`; inject Kotlin through `.cargo/config.toml`.
  [release.md](release.md#building-android)
- Change `master` only through a squash-merged PR, and create releases only with the Create Release
  workflow. [releases-run-in-actions](../decisions/2026-12-22-releases-run-in-actions.md),
  [release.md](release.md#creating-a-new-release)
- Write the release notes before publishing the draft; publishing is what ships the release.
  [release.md](release.md#the-updater)
- Keep `RELEASE_REPO` in `updater.ts` and `updater.endpoints` in `tauri.release.conf.json` in step.
  [release.md](release.md#the-updater)
- Change the Rust version only in `rust-toolchain.toml`.
  [one-rust-version](../decisions/2026-12-30-one-rust-version.md)
- Keep PR checks independent of each other: never skip one because of how another went.
  [pr-checks-are-independent](../decisions/2026-12-30-pr-checks-are-independent.md)
- After adding or changing a `uses:`, run `gh actions-lock`. [release.md](release.md#runner-pinning)
- Move a release runner to a newer image only by a deliberate bump.
  [release.md](release.md#runner-pinning)
- Bump the `android-v2` key suffix to change what Android's Rust cache stores.
  [release.md](release.md#build-caching-and-speed)
- When upgrading Tailwind or Vite, check whether the platform floor moved, and keep the repository
  README's install table in step. [platform-support.md](platform-support.md#what-sets-the-floor)
