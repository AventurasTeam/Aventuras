# Release, CI and Updates

How a build reaches a user. Publishing the draft release is the step that ships it.

The measurements, upstream source readings and alternatives behind these rules are in
[release-evidence.md](release-evidence.md), the CI caches' in [ci-caching.md](ci-caching.md), and
the iOS target's in [ios-build-target.md](ios-build-target.md).

## Git Hooks

Managed by [lefthook](https://github.com/evilmartians/lefthook) (`lefthook.yml`):

- **pre-commit**: runs `scripts/check-migrations.ts` against staged `src-tauri/migrations/*.sql`
  files to reject CRLF line endings.
- **pre-push**: runs only quick checks, side by side. Prettier checks the pushed files that `format`
  covers, and `cargo fmt --check` runs when a Rust file is. `docs:check` and the migration guard
  (`check-migrations.ts --guard`) run on every push. Lint, type-checking, tests and Clippy run in
  CI, or locally with `npm run preflight`.

`lint` runs `lint:ts` and `lint:rust`; `lint:fix` runs their `:fix` counterparts. `test` does the
same with `test:ts` and `test:rust`. CI calls the per-language scripts, so a JS-only path never
needs the Rust toolchain. `format:check` covers only what Prettier formats: rustfmt is quick enough
to stay part of `lint:rust`.

`scripts/pm.js` picks the package manager at run time (`detectPackageManager` in
`scripts/package-manager.js`): `aube` when it did the install (`node_modules/.aube-state` exists)
and is still on `PATH`, `npm` otherwise. `pm.js` drives Tauri's
`beforeDevCommand`/`beforeBuildCommand` and the `lint`/`lint:fix`/`test` aggregates, so those work
unchanged for npm users and route through aube wherever aube did the install.

## Continuous Integration

GitHub Actions workflows in `.github/workflows/`:

- **`checks.yml`** - the checks every pull request into `master` has to pass, in three jobs that
  start together: "Docs and migrations", "TypeScript" and "Rust". A failed check doesn't stop the
  others, and `npm run preflight` runs the same checks locally, read from this file. The Rust job
  checks formatting, Clippy and the tests, and passes without running them when nothing they read
  has changed. It also runs on `master`, to save its cache.
  ([pr-checks-are-independent](../decisions/2026-12-30-pr-checks-are-independent.md))
- **`build-desktop.yml`**, **`build-android.yml`** and **`build-apple.yml`** - reusable workflows
  that hold the build jobs for the release workflows and `ci.yml`, switched by a single `prerelease`
  input. Desktop builds signed binaries for Linux and Windows via `tauri-apps/tauri-action`; Android
  builds, lints and signs the APK; Apple builds macOS (Intel + Apple Silicon) the same way as
  desktop, plus an unsigned iOS `.ipa`, in one job so a run waits for a single Mac runner. All take
  a `publish` input (default `true`); `false` skips the GitHub Release upload, which is what
  `ci.yml` uses. Every workflow uploads its build output as a workflow-run Artifact regardless of
  `publish` — desktop and macOS via `tauri-action`'s `uploadWorkflowArtifacts`, Android and iOS via
  their own `actions/upload-artifact` steps — so even a non-publishing run leaves every platform's
  build downloadable from the run summary.
- **`bootstrap-ios.yml`** - one-shot manual-dispatch workflow that regenerates the tracked
  `src-tauri/gen/apple` Xcode scaffold (see [Building iOS](#building-ios)).
- **`ci.yml`** - builds `master` with `publish: false` so the Rust and npm caches a release restores
  from are warm, and so every push/schedule leaves downloadable per-platform builds. See
  [Build caching and speed](#build-caching-and-speed) and [Build version](#build-version).

The workflows that create a release are under [Creating a New Release](#creating-a-new-release).

Every workflow uses the Rust version in `rust-toolchain.toml`
([one-rust-version](../decisions/2026-12-30-one-rust-version.md)).

### Runner pinning

Release binaries must not silently start depending on a newer host than the one they were tested
against, so `build-desktop.yml` and `build-apple.yml` pin their runners rather than tracking
`-latest`:

- **Linux** builds on the `ubuntu-latest` host inside an `ubuntu:22.04` container, so the glibc
  baseline (2.35) stays fixed even after GitHub retires the `ubuntu-22.04` runner image (deprecation
  begins 2026-09-17, removal 2027-04-17). The container supplies everything but the kernel and
  Docker itself, both provided by the host.
- **macOS** builds pin `macos-15` and use its Xcode 16.4. Tauri sets
  `MACOSX_DEPLOYMENT_TARGET=10.13` by default, and Xcode 26 (the default on `macos-latest`) only
  supports macOS 11+ deployment targets — building there would silently raise the minimum supported
  macOS version.
- **Windows** builds pin `windows-2025`, the same image `windows-latest` currently resolves to, so a
  future move to a newer image is a deliberate version bump rather than a silent one.

Android and the PR checks stay on `ubuntu-latest`: their output doesn't depend on the host OS. iOS
builds in the same job as macOS but with Xcode 26.3: the background-generation plugin uses
`BGContinuedProcessingTask`, which the Xcode 16.4 SDK lacks. Xcode 26.3 is selected for the whole
machine, because Tauri doesn't pass `DEVELOPER_DIR` on to the plugin's Swift build, and the macOS
steps set `DEVELOPER_DIR` to go back to 16.4.

Dependabot (`.github/dependabot.yml`) opens one grouped PR a month for `github-actions` updates, so
action versions don't drift the way the runner pins are meant to prevent. Each action runs at the
commit `.github/workflows/actions.lock` records, which Dependabot updates in the same PR. After
changing a `uses:` by hand, run `gh actions-lock` (`gh extension install github/gh-actions-lock`).
It also looks for a new stable Rust every Monday.

### Build caching and speed

GitHub Actions caches can only be restored from the current branch, the base branch of a PR, or the
**default branch** (`master`) — never across different tag names. Since nothing builds on `master`
by itself, every tag-triggered release would start every cache cold. `ci.yml` exists to prevent
that: it runs `build-desktop.yml`, `build-android.yml` and `build-apple.yml` with `publish: false`
on a weekly schedule (Fridays), on pushes to `master` that touch dependency files, workflow files or
the Rust version, and on manual dispatch, so the caches those jobs leave behind on `master` are the
ones a release restores. It skips the push `scripts/release.js` makes when it pushes a version bump
to `master`: every cache key below already ignores the app's own version, so that push can only
rebuild for nothing.

- **Rust** (`swatinem/rust-cache`) goes through the `.github/actions/rust-cache` composite action in
  all three build workflows and `checks.yml`'s Rust job, the one place that sets
  `save-if: ${{ github.ref == 'refs/heads/master' }}`. Only `ci.yml` (or a run of
  `release.yml`/`pre-release.yml` if one is ever dispatched from `master` directly) writes the build
  caches, and the Rust job's `master` runs save its own while PRs only restore, so a PR's `target/`
  never lands in a scope no other run can read. The action also ends every `key` in a hash of the
  Rust dependency set (`scripts/ci/cargo-deps-hash.js`), so a dependency, feature or profile change
  starts each Rust cache cold instead of saving the new artifacts beside the old ones. See
  [ci-caching.md](ci-caching.md#rust-cache-growth).
- **Gradle** is cached by `setup-gradle`'s basic provider, which saves only from `master`. See
  [ci-caching.md](ci-caching.md#gradle).
- **npm**, in every workflow that installs dependencies, uses the `.github/actions/npm-install`
  composite action instead of `actions/setup-node`'s built-in cache. The action keys on
  `scripts/ci/lockfile-hash.js`, which hashes the lockfile with the version fields removed, so a
  release's version bump keeps the cache ([why](release-evidence.md#npm-cache)). A changed lockfile
  starts from an empty cache, and only `master` saves. On Linux it caches `.npm-cache` inside the
  checkout, so the containerized desktop job and the Android job share one entry. See
  [ci-caching.md](ci-caching.md#npm).
- **Android's Rust cache also persists the `tauri`/`wry`-generated Kotlin** (`cache-directories`),
  without which `tauri`, `wry` and every plugin recompile in each of the four cargo builds. The
  option is not part of the key: change what is persisted by bumping the `android-v2` suffix. See
  [ci-caching.md](ci-caching.md#android-generated-kotlin).

The **Windows** desktop leg builds on a ReFS
[Dev Drive](https://learn.microsoft.com/en-us/windows/dev-drive/) created by
`samypr100/setup-dev-drive` (a dynamic VHDX, recreated every run — the drive itself is not cached).
The action copies the checkout onto it and exports `DEV_DRIVE_WORKSPACE`; the npm install,
`build-version`, `rust-cache` and `tauri-action` steps all take that directory (falling back to `.`
on the other legs, where it is unset), so `node_modules`, `build/` and `target/` live on the Dev
Drive. `CARGO_HOME` and `npm_config_cache` are pointed there too, so the cache restores land on it.
The rustup toolchain stays on `C:`. `release-guard` still reads the original checkout, which has the
same contents. The Dev Drive is not marked trusted or added to Defender's exclusions, because
real-time monitoring is already off on the runner image
([evidence](release-evidence.md#windows-dev-drive-and-defender)).

`build-android.yml` builds `--apk` only and targets `aarch64`, `armv7` and `x86_64`
([why](release-evidence.md#android-builds)). All three build workflows pass
`--config src-tauri/tauri.release.conf.json`, which changes three things. CI builds of any branch
but `master` pass `tauri.ci.conf.json` instead:

- **The app's name and identifier**, because `tauri.conf.json` has the dev ones
  ([separate-official-builds](../decisions/2027-01-01-separate-official-builds.md)). Android gets
  the real identifier from `tauri.android.conf.json` instead, and Gradle adds `.dev` to it. For
  debug builds that's `debugApplicationIdSuffix`, which the CLI writes into `build.gradle.kts` on
  every run, so change it in the config file and commit both. For release builds `build.gradle.kts`
  has it directly, and `build-android.yml` replaces it, along with the dev name in `strings.xml`.
- **`build.features`**, which it sets to `[]`. `tauri.conf.json`'s own `features: ["devtools"]` is
  only meant for `tauri dev` (the plugin is registered under `debug_assertions` in
  `src-tauri/src/lib.rs`).
- **The updater's endpoint**, which only the release config has ([The Updater](#the-updater)).

The `.rpm` payload is compressed with `xz` level 6 (`bundle.linux.rpm.compression` in
`tauri.conf.json`) instead of Tauri's default `gzip` level 6: it is smaller and, on this runner,
faster to bundle ([timings](release-evidence.md#rpm-compression)). The other formats have no
compression setting in Tauri's config except NSIS, whose default is already `lzma`.

### Build version

A non-publishing run (`ci.yml`) versions its build `<base>-sha<short-sha>`, so each commit's bundle
filenames and in-app "About" text are distinct. All three build workflows call
`.github/actions/build-version`, which on a non-publishing run writes `ci-version.conf.json` (a
`{"version": "<base>-sha<short-sha>"}` override, gitignored, never committed) and emits the
`--config` list that carries it to `tauri build`/`tauri android build`, merged on top of
`tauri.release.conf.json`. Each workflow takes that list from the action's `config-args` output, so
the rule lives in one place. `tauri-action` re-resolves the same `--config` list itself to name
workflow artifacts and set its `appVersion` output, so the desktop and Android legs, the bundle
filenames, and `getVersion()` inside the running app all agree on one string.

The action also picks the config: `tauri.ci.conf.json` for a CI build of any branch but `master`,
and `tauri.release.conf.json` for everything else
([separate-official-builds](../decisions/2027-01-01-separate-official-builds.md)).
`build-android.yml` passes `tauri.android.conf.json` after it, because Android's identifier can't
change, and sets the application ID itself.

Keep both prefixes: the `X.Y.Z` base and the `sha` before the commit hash. Tauri and
`isNewerVersion` both need valid semver ([why](release-evidence.md#build-version)). A CI build's
version is then a semver pre-release of the last release, so the update check in `updater.ts`
ignores the `-sha<short-sha>` suffix. A `master` build is only offered a release that came after it,
and builds of other branches don't check.

A real release (`release.yml`/`pre-release.yml`, `publish: true`) never takes this path — its
version is the one `scripts/release.js` bumped, and it must stay exactly what the pushed tag names.

## The Updater

`src/lib/services/updater.ts` answers one question on two platforms that share no machinery for it.
`UpdateInfo.canInstallInApp` is the flag that tells them apart, and the dialog
(`src/lib/components/updater/UpdateDialog.svelte`) branches on it rather than on the platform.

**Desktop** uses `@tauri-apps/plugin-updater`: it fetches the `latest.json` named by the
`updater.endpoints` entry in `tauri.release.conf.json`, verifies its signature against the `pubkey`
in `tauri.conf.json`, and installs the new build itself.

Which builds look for updates:
[separate-official-builds](../decisions/2027-01-01-separate-official-builds.md).

**Mobile has no in-app updater**: the plugin supports neither Android nor iOS, and the system, not
the app, installs an APK or IPA ([evidence](release-evidence.md#no-updater-on-mobile)). The mobile
path calls the GitHub Releases API directly, compares the tag against `getVersion()` using
`src/lib/utils/version.ts`, and opens the platform's own package asset (`.apk` on Android, `.ipa` on
iOS) in the browser. The comparison is semver, not string order (`'0.10.0' > '0.9.0'` is false
lexically), which is why it is a tested module of its own. The check is unauthenticated, so it
shares GitHub's per-IP rate limit; a 403 is reported as a network-kind error.

Keep the `RELEASE_REPO` constant in `updater.ts` and the `updater.endpoints` URL in
`tauri.release.conf.json` in step, or the platforms will offer different versions to their users.

**A draft release is invisible to the updater.** Both paths resolve `/releases/latest`, which GitHub
defines as the latest **published, non-pre-release** release. Until the draft is published by hand,
the desktop endpoint 404s and the API returns the previous release, so the last step of every
release is publishing the draft on GitHub. The desktop check reports that 404 as the `no-release`
kind ("it may still be a draft"), distinct from `network` and `unsupported`.

**The release notes users read are the GitHub release body, on both platforms.** `latest.json`'s
`notes` field is a placeholder ([why](release-evidence.md#release-notes-in-latestjson)), so
`releaseNotesFor` fetches the release from the API and uses its body, falling back to `latest.json`
if the call fails; the update installs either way. So:

- Write the notes **before** publishing the draft. Publishing is what makes the release visible to
  the check, and a release published with the placeholder still in it shows that placeholder.
- Editing a published release's text on GitHub changes what every client shows, with no rebuild and
  no new version.
- The fetched notes are used only when the release tag matches the version being offered — notes
  belonging to a different release are worse than none.

**Some installs are never updated in place.** The check reports `canInstallInApp: false` and the
dialog opens the releases page instead for:

- **a `.deb` install** (`manualInstallReason: 'deb-package'`): the plugin's privileged install chain
  can end half-finished, and the package manager owns that install anyway;
- **an unpackaged build** (`getBundleType()` returns `null`, `manualInstallReason: 'unpackaged'`):
  on Linux the plugin would replace the dev binary with the release AppImage. On macOS
  `bundle_type()` never returns `None`, so this guard does not fire there.

`.rpm` still installs in place, through the same privileged-helper chain. The plugin internals
behind all three are in [release-evidence.md](release-evidence.md#installs-not-updated-in-place).

## Building Release Binaries

### Creating a New Release

Run the **Create Release** workflow from `master`, on the repository's Actions tab or with
`gh workflow run create-release.yml -f bump=<patch|minor|major|prerelease>`. For an exact version
instead of a bump, pass `-f version=<x.y.z>`. Anyone with write access can run it, but not an
installed app. Nothing else can push to `master` or create a release tag
([releases-run-in-actions](../decisions/2026-12-22-releases-run-in-actions.md)).

The workflow runs `scripts/release.js`, which:

1. Bumps the version in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`,
   `Cargo.toml`, and `Cargo.lock`.
2. Commits the bump on `master` and tags it `vX.Y.Z`. It refuses to run from any other branch.
3. Pushes the branch and the tag in one atomic push, so the version on `master` is the version
   released and the tag can never point at a commit `master` lacks.

To run the checks and stop, check `dry-run` when starting the workflow, or run
`node scripts/release.js <patch|minor|major|prerelease|x.y.z> --dry-run` locally.

Every precondition — a clean tree, a version that moves forward, a tag that does not already exist
locally **or on the remote**, and a remote branch that is an ancestor of the local one — is checked
before anything is written. A failure after that point resets the branch to where it started and
deletes the tag.

The tag starts one of two workflows:

- **`release.yml`** - triggered by pushing a stable version tag (`vX.Y.Z`). Leaves a draft GitHub
  release with auto-updater metadata.
- **`pre-release.yml`** ("Pre-release") - triggered by pushing a pre-release tag (`vX.Y.Z-pre.N`).
  Builds as a draft, without updater metadata, and its own `publish` job turns it into a
  **pre-release** once every build has succeeded.

Only `X.Y.Z` and `X.Y.Z-pre.N` are accepted. Other pre-release spellings are valid semver but match
neither workflow trigger, so they would tag and build nothing.

**A stable release is not finished until you publish it.** `release.yml` leaves a **draft**, and a
draft is invisible to `/releases/latest` — which is where the desktop updater and the mobile check
look. Publishing the draft on GitHub is the step that actually ships it; until then no existing
install will see the new version. See [The Updater](#the-updater).

Both release workflows expect `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)` and the `ANDROID_KEYSTORE_*` /
`ANDROID_KEY_*` secrets to be configured on the repository. The iOS build needs none — it is
unsigned by design.

**One release per tag.** Both `release.yml` and `pre-release.yml` run a `create-release` job before
the build matrix. It creates or reuses the GitHub release for the tag and passes its numeric ID to
`build-desktop.yml` and `build-apple.yml` as `releaseId`, so the desktop and macOS builds never look
the release up themselves. `build-android.yml` depends on `create-release` and looks the release up
by tag ([why](release-evidence.md#one-release-per-tag)).

**Nothing ever uploads to an already-published release.** `create-release` starts with
`.github/actions/release-guard`, which refuses the run when the tag's release is already published,
or when a pushed tag doesn't match the version in `tauri.conf.json`. `build-desktop.yml`,
`build-android.yml` and `build-apple.yml` each run the same guard again before their own upload
step, because "Re-run failed jobs" skips `create-release`. The guard needs a current `gh`; the Linux
desktop leg installs one from GitHub's own apt repository.

**Only a publish step or a human makes a release public.** Both workflows create their release as a
**draft**, and every upload step (`releaseDraft` for desktop and macOS, `draft` for Android and iOS)
sets `draft: true`, regardless of `prerelease`. In `pre-release.yml`, a `publish` job gated on the
desktop, Android and macOS builds turns the draft into a pre-release with
`gh release edit --draft=false`; iOS is best-effort, so its failure leaves the `.ipa` missing
without blocking the other platforms.

The release body is set once, in `create-release`, only when the draft is first created — softprops
keeps the existing body on an empty `body` input, so a re-run never overwrites notes already typed
into the draft.

The repository has
[immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)
turned on. They don't lock the `prerelease` flag, so the guard above is still what stops a stable
release from being flipped to a pre-release. Until a release is published, the tag ruleset keeps
anyone but the release app from moving or deleting its tag.

### Building Desktop

```bash
# Uses the same data folder as `npx tauri dev`
npx tauri build

# Uses the release's data folder, as the published builds do
npx tauri build --config src-tauri/tauri.release.conf.json
```

On Windows, Defender's real-time scanning can grab a freshly written archive in `src-tauri\target`
and fail the build with "failed to remove temporary directory … (os error 32)".
`scripts\defender-build-exclusion.ps1 -Action Add` (or `-Action Remove`), run from an administrator
PowerShell, excludes that checkout's build output only; sources, `node_modules` and the cargo
registry stay scanned. Each worktree has its own `target`, so run the copy in each. `-Action Scan`
lists every exclusion that is a `src-tauri\target` or has "Aventuras" in its path, and the state of
its checkout: a live worktree of this repository, another checkout, gone with the rule left behind,
or not a checkout at all.

### Building iOS

The iOS build produces an **unsigned** ARM64 device `.ipa`: no Apple certificates, provisioning
profiles or signing secrets are involved at any step, and none are configured in CI. An unsigned
`.ipa` cannot be installed with Xcode or Finder — it targets sideloading tools (AltStore,
Sideloadly, TrollStore) or a future signing step.

**The Xcode scaffold (`src-tauri/gen/apple/`) is meant to be tracked in git, like `gen/android/`,
but is not committed yet**, so CI generates it on every build (see below). Once it is committed, do
NOT run `npx tauri ios init` on a working tree that has it. To (re)generate it — first setup, or
after a major Tauri CLI upgrade — run the **"Bootstrap iOS scaffold"** workflow
(`.github/workflows/bootstrap-ios.yml`, manual dispatch): it runs `tauri ios init` on `macos-15`,
smoke-tests a full unsigned build, and uploads the scaffold plus the test `.ipa` as workflow
artifacts for a maintainer to commit.

The iOS-specific `Info.plist` keys (camera permission for QR pairing, local-network permission and
the `NSAllowsLocalNetworking` ATS exception for LAN sync and local LLM servers, export-compliance)
live in **`src-tauri/Info.ios.plist`**, which the Tauri CLI merges into every iOS build's
`Info.plist` — `tauri ios dev`, Xcode builds and the CI script alike — so the keys are not tied to
any one build path.

```bash
# macOS only, from the repo root
npx tauri ios init --skip-targets-install        # first time only (or bootstrap workflow)

# Unsigned release .ipa (any --config args are forwarded, e.g. the CI version rule)
scripts/build-ios-unsigned.sh --config src-tauri/tauri.release.conf.json
```

The `.ipa` is written to the repo root as `Aventuras_v<version>_ios-arm64-unsigned.ipa` and verified
(arm64 binary, unsigned, `Payload/` layout) before the script exits 0.

Mechanics worth knowing:

- The script temporarily patches `project.yml` with the four signing-disabled settings and runs
  `tauri ios build --target aarch64 --archive-only`, which stops after `xcodebuild archive` and
  skips the CLI's IPA-export phase (the part that requires signing). Do not rely on the CLI's own
  `CODE_SIGNING_*` defaults or xcodebuild runner args for this: neither reaches the signing
  validation inside `xcodebuild archive` — the patch is what disables signing, and it is restored on
  exit.
- The archive lands at `src-tauri/gen/apple/build/<target>_iOS.xcarchive` or, sometimes, in Xcode's
  DerivedData; the script takes the newest one written during the run, and the `.app` under its
  `Products/Applications/`.
- The app icon comes from **`src-tauri/icons/ios/`**. `tauri ios init` fills
  `gen/apple/Assets.xcassets/AppIcon.appiconset` with Tauri's placeholder logo, so
  `scripts/sync-ios-icons.sh` copies the Aventuras set over it; the build script and the bootstrap
  workflow both run it. Run it yourself before a local `tauri ios dev` or Xcode build on a freshly
  initialised scaffold.
- `tauri ios dev` drops the desktop-only `devtools` feature automatically through
  `src-tauri/tauri.ios.conf.json`, which Tauri merges into every `tauri ios` command.

CI builds iOS in `.github/workflows/build-apple.yml` (reusable, on `macos-15`), beside the two macOS
builds. Every iOS step is best effort: a failure leaves a warning on the run and no `.ipa`, and the
job carries on. If `gen/apple` is not committed, that workflow runs `tauri ios init` on the runner
itself — builds work from a bare checkout — but a committed scaffold (via the bootstrap workflow) is
the preferred, reviewed state. Both workflows install XcodeGen (`brew install xcodegen`) when
missing: the Tauri CLI only auto-installs it interactively, which a runner cannot do.

### Building Android

**IMPORTANT**: The Android project scaffold (`src-tauri/gen/android/`) is tracked in git. **Do NOT
run `npx tauri android init`** as it will overwrite customizations.

```bash
# One-time: detect/export ANDROID_HOME and NDK_HOME
source scripts/android-setup.sh

# Dev build + deploy to device/emulator
npx tauri android dev

# Release build (unsigned APK)
npx tauri android build

# Or: quick local debug APK build (auto-detects SDK/NDK/JDK)
./compileApk.sh
```

The unsigned release APK will be at:

```text
src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk
```

With `--release`, `tauri android dev` and `tauri android run` install Aventuras Dev but can't open
it, so open it from its icon. The CLI only knows about the `.dev` suffix on debug builds, so it
tries to launch the real app instead.

**Injecting Kotlin into the generated WebView.** wry generates
`src-tauri/gen/android/app/src/main/java/com/karelian/aventura/generated/RustWebView.kt` fresh on
every build — it's gitignored and must never be hand-edited. The repo-root `.cargo/config.toml` sets
`WRY_RUSTWEBVIEW_CLASS_EXTENSION`, which wry's `build.rs` substitutes into a `{{class-extension}}`
placeholder in that file, to inject a one-line `onCreateInputConnection` override (used for the
incognito-keyboard setting) that delegates to a normal, git-tracked Kotlin class. Run Android builds
from the repo root, as `npx tauri android ...` and `./compileApk.sh` do: cargo finds
`.cargo/config.toml` by walking up from the build's working directory.

The substitution is undocumented wry internals, not a public API. `scripts/check_wry_injection.js`
runs after `tauri android build` in `build-android.yml` and fails the build if the lines
`.cargo/config.toml` injects are absent from the generated `RustWebView.kt`, so a wry bump that
breaks the substitution stops the release instead of shipping a dead setting. When it fires, wry's
`build.rs` is where the renamed placeholder or env var will be found
([how it was verified](release-evidence.md#the-wry-class-extension-hook)).

### Signing APK

```bash
# Create keystore (first time only)
keytool -genkey -v -keystore release.keystore -alias myalias -keyalg RSA -keysize 2048 -validity 10000

# Align APK
zipalign -v 4 app-universal-release-unsigned.apk app-aligned.apk

# Sign APK
apksigner sign --ks release.keystore --ks-key-alias myalias --out app-release.apk app-aligned.apk
```
