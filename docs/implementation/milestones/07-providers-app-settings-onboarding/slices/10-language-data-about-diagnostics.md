# Slice 7.10 — Language, Data, About and the Diagnostics tab

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** [Slice 7.4](./04-app-settings-shell-session.md), to
  land: the tab registry this slice's four tabs mount in
  ([C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session)).
  The panels, the language wiring, the rebuild and the gate hook are
  built before it lands.
- **Shares files with Milestone 7b, unordered ([Milestone 7b → C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)).** With
  [Slice 7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md): `electron/main.ts`, where 7b.1 registers main's rejection handlers
  before `boot()` and leaves the boot chain's `.catch` to this slice; the `NativeApi` copies, the preload and
  `bridge-sync.test.ts`, where 7b.1 adds `onMainLog` and widens the test
  to the whole file; `lib/diagnostics/index.ts`; `lib/boot/bootstrap.ts`;
  and `app/_layout.tsx`, where 7b.1 mounts its main-log bridge above the
  tree this slice's language rebuild remounts. If 7b.1 has landed, the
  rebuild leaves that bridge mounted. The second to land rebases and
  keeps the other's lines. Milestone 7b's Slice 7b.4 edits
  `components/compounds/app-actions-menu.tsx` and `lib/i18n/i18n.ts`
  after this slice lands.
- **Blocks:** [Slice 7.13](./13-onboarding-banners.md), whose Step 1
  mounts the language picker, opens on the seeded language, and calls
  this slice's rebuild to apply a pick at once (R22).
- **Contracts:** provides
  [C8](../milestone.md#c8--app-level-controls-and-the-diagnostics-gate)'s
  language picker, the rebuild that applies a language at once in
  onboarding, the reader document's language prop and
  `useDiagnosticsGate()`; consumes C3 (four instant tabs); follows
  [C11](../milestone.md#c11--shared-files) (`electron/main.ts`'s menu
  and boot dialog, no edit to `app/settings/index.tsx`, locale files,
  and the shared files below) and
  [C12](../milestone.md#c12--canon-and-flips).
- **Shared files, no edge (C11).** [Slice 7.9](./09-appearance.md) owns
  the reader document's props; whichever of 7.9 and 7.10 lands second
  rebases onto the other's prop (C8). The second to land also rebases
  in `lib/boot/bootstrap.ts` and `lib/boot/use-bootstrap.ts` (with
  7.2, [Slice 7.3](./03-settings-write-layer.md), 7.4, 7.7 and 7.12),
  `app/_layout.tsx` (with 7.7, 7.9 and 7.13),
  `app/reader-composer/[branchId].tsx` and the reader document's prop
  types (with 7.7, 7.8, 7.9, 7.14 and
  [Slice 7.15](./15-run-settings-leave-rule.md)) and
  `components/compounds/app-actions-menu.tsx` (with 7.15).
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md):
  `components/compounds/app-actions-menu.tsx`, where this slice reads
  the diagnostics gate (`:63`) and 7c.2 rebuilds the story tools group
  (`:74-80`), and `app-actions-menu.test.tsx`; `app/_layout.tsx`, where 7c.2
  mounts its lead picker's host inside the tree this slice's language
  rebuild remounts; and the reader route, where 7c.2 changes only the
  `AppActionsMenu` props. With
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md):
  `lib/actions/settings/reset.ts`, which restores 7c.5's lore cap with
  no code of its own, since it writes the defaults whole. With
  [Slice 7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md):
  the reset, which restores Story Defaults the same way; 7.4's tab
  registry and its test; 7.3's rehydrate test table; and the
  `lib/actions/settings` barrel. The second to land keeps the other's
  lines (the last paragraph of Acceptance criteria).
- **Estimate:** about 17 plan tasks, at planning time.

## Goal

The app runs in the language stored in `ui_language`, seeded once from
the OS locale: the renderer, the reader's own JS context on Android, the
packaged desktop menu and the failed-boot dialog. A change made in App
Settings applies at the next start; onboarding applies one at once,
through a rebuild of the app's tree that this slice builds (R22). A
temporary second locale proves it on desktop and Android and leaves
before merge. App Settings gains the Language picker, the Data tab's
disabled actions with their copy, the About tab, and a Diagnostics tab
whose master switch locks on in dev builds, read through one gate hook
that the Actions menu and Milestone 7b share.

## Background

i18n is a module singleton initialised at English
(`lib/i18n/i18n.ts:35-38`); `uiLanguage` is stored and hydrated but
nothing reads it, and the singleton insert always writes `'en'`
(`lib/db/app-settings/app-settings-defaults.ts:33,39-52`). Components
call the imported `t()` directly (about 250 production files, 340
with tests and stories; none uses `useTranslation`), so changing
i18next's language re-renders nothing:
a new language shows only once the tree is rebuilt. R22 has App
Settings wait for the next start and onboarding rebuild at once, while
nothing is open. On Android the reader runs in an expo-dom document
with its own copy of that singleton, so it learns the language only as
a prop, the way it learns the theme id today. Electron
main has no strings of its own (`electron/boot-failure.ts:6`) and builds
the packaged menu before the database opens (`electron/main.ts:279-280`).
The diagnostics gate inside `lib/diagnostics` already folds in
`__DEV__` (`lib/boot/bootstrap.ts:38-45`), but App Settings and the
Actions menu read the stored flag (`components/app-settings/panels/diagnostics-tab-panel.tsx:16-17`,
`components/compounds/app-actions-menu.tsx:63`), so a dev build shows
capture off while the sinks run.

## Required reading

- The milestone's
  [C8](../milestone.md#c8--app-level-controls-and-the-diagnostics-gate),
  [C3](../milestone.md#c3--the-app-settings-shell-and-its-save-session)
  (instant tabs), [C11](../milestone.md#c11--shared-files),
  [C12](../milestone.md#c12--canon-and-flips), and the rulings R4, R6,
  R11, R15 and R22 under [Open questions](../milestone.md#open-questions)
- [`app-settings.md → APP · Language`](../../../../ui/screens/app-settings/app-settings.md#app--language),
  [`APP · Data`](../../../../ui/screens/app-settings/app-settings.md#app--data),
  [`APP · About`](../../../../ui/screens/app-settings/app-settings.md#app--about),
  [`APP · Diagnostics`](../../../../ui/screens/app-settings/app-settings.md#app--diagnostics)
  with its subsections, from
  [`Enable diagnostics capture (master gate)`](../../../../ui/screens/app-settings/app-settings.md#enable-diagnostics-capture-master-gate)
  to
  [`Memory probe — per-story activation`](../../../../ui/screens/app-settings/app-settings.md#memory-probe--per-story-activation),
  as the canon batch leaves them (R11, R15, R22; the performance-stats
  and raw-settings-export subsection is gone), and
  [`Mobile expression`](../../../../ui/screens/app-settings/app-settings.md#mobile-expression)
- [`onboarding.md → Cross-cutting decisions`](../../../../ui/screens/onboarding/onboarding.md#cross-cutting-decisions)
  and
  [`Step 1 — App basics`](../../../../ui/screens/onboarding/onboarding.md#step-1--app-basics),
  for the picker's other host and the rebuild's one caller
- [`observability.md → Gating model`](../../../../observability.md#gating-model),
  [`Store ownership and gate wiring`](../../../../observability.md#store-ownership-and-gate-wiring),
  [`Wipe semantics`](../../../../observability.md#wipe-semantics) and
  [`UI placement`](../../../../observability.md#ui-placement)
- [`actions-menu.md → Curated core`](../../../../ui/patterns/actions-menu.md#curated-core)
  and [`Gating`](../../../../ui/patterns/actions-menu.md#gating)
- [`reader-document.md → Native hosting`](../../../../ui/patterns/reader-document.md#native-hosting)
  and
  [`Bridge contract`](../../../../ui/patterns/reader-document.md#bridge-contract)
- [`tech-stack.md → 11. i18n`](../../../../tech-stack.md#11-i18n-i18next--react-i18next)
  and
  [`code-conventions.md → i18n discipline`](../../../../code-conventions.md#i18n-discipline)
- [`data-model.md → App settings storage`](../../../../data-model.md#app-settings-storage)
  and the `ui_language` column in its
  [diagram](../../../../data-model.md#diagram)
- [`forms.md → Select primitive`](../../../../ui/patterns/forms.md#select-primitive),
  [`Auto-derivation cascade`](../../../../ui/patterns/forms.md#auto-derivation-cascade)
  and [`SwitchRow pattern`](../../../../ui/patterns/forms.md#switchrow-pattern)
- [`testing.md → E2E target: desktop only`](../../../../testing.md#e2e-target-desktop-only),
  [`Launch modes`](../../../../testing.md#launch-modes) and
  [`Selector strategy`](../../../../testing.md#selector-strategy)
- Lessons:
  [native-module dependencies need a dev-client rebuild](../../../lessons-learned/native-dep-expo-link.md#the-hard-requirement-is-the-dev-client-rebuild),
  [the compiler hoists capture-free handlers](../../../lessons-learned/compiler-hoists-capture-free-handlers.md#how-to-apply)
  and
  [the expo-dom bridge keeps neither identity nor rejections](../../../lessons-learned/expo-dom-bridge-identity-and-rejections.md#how-to-apply)

## Scope: in

**Order (C12).** Data, About, the gate hook and the Diagnostics tab's
locked switch start at once, as C12 lists them, and so does the
Actions menu's read of the hook, which no ruling governs. The language
wiring and the rebuild rest on R11 and R22, and the Diagnostics tab's
probe copy on R15: those start after the canon batch lands. Every panel
is built and storied on its own; registering the four tabs waits for
7.4's registry.

**The language track's first task.** Install `expo-localization` at
the SDK 55 version and read the OS's preferred language tags on the
three targets: the Android dev client, rebuilt before the import (the
lesson above), the Electron renderer, and the web export in a browser.
Diff the lockfile's version set against `HEAD` afterwards, so the
install moves nothing else. Then move the singleton insert ahead of
boot's first read of the row (below), since the seed is unobservable
until it is.

### Language (R11, R22)

**Supported languages and their resolution** in `lib/i18n`:

- The bundled languages are the resource keys `lib/i18n/i18n.ts` already
  registers, exported as one list. Each locale's `common` namespace
  gains the language's own name ("English" in `en`), which is what the
  picker shows.
- Resolving the OS's tags: the first tag whose primary subtag, compared
  without case and with `-` or `_` as the separator, is a bundled
  language; none matches, English.
- Resolving a stored code: a bundled language stays itself; any other
  value (a removed locale, a hand-edited row) resolves to English. The
  stored value is never rewritten on read, so `ui_language` stays a
  plain string in the schema (`app-settings-schema.ts:117`), and a
  database holding a code no bundle has still boots.
- Applying a language sets i18next's language to the stored code's
  resolution.

**Boot.**

- The OS read happens at the composition root and is passed in. No
  module the unit project imports may load `expo-localization`, whose
  native-module lookup is not expected to survive the node environment
  (inferred, not tried).
- Before the routed app renders, i18n runs in the OS-resolved language,
  so the settings recovery screen, which renders when the stored row
  can't be read, is in it. This mirrors the failed-boot dialog's
  fallback below.
- The singleton insert (`ensureAppSettingsSingleton`) writes the
  OS-resolved language and lands before boot first reads the row: ahead
  of the normalize, whose parse gate 7.3 moves ahead of the first load
  with the narrative-profile insert inside it (C2), and of the hydrate.
  Today the insert and the bootstrap fire from two effects on the same
  `success` (`app/_layout.tsx:59,68-70`), and a hydrate that finds no
  row applies the defaults (`lib/stores/app-settings/app-settings.ts:96`):
  a first launch would run in English while the row held the seed. The
  insert stays a no-op on an existing row, which makes the seed
  one-time.
- After the boot hydrate, and after the recovery screen's reset, the
  stored code is applied before the routed app first renders. A later
  rehydrate (every settings write runs one) does not re-apply it: a
  change made in App Settings applies at the next start (R22).
- `resetAppSettings` (`lib/actions/settings/reset.ts:8-14`) writes the
  OS-resolved language with the other defaults, so a reset re-seeds it
  as a fresh install would.
- Shared with siblings (C11 lists the files):
  [Slice 7.3](./03-settings-write-layer.md) moves the normalize's parse
  gate, with the narrative-profile insert inside it, ahead of the first
  load, and may pin that order in `lib/boot/bootstrap-order.test.ts`;
  the singleton insert goes ahead of both.
  [Slice 7.4](./04-app-settings-shell-session.md) gives
  `useBootstrap`'s `resetSettings` its pending and error states; this
  slice passes it the OS-resolved language. 7.2, 7.7 and 7.12 edit the
  two boot files too, and `app/_layout.tsx` also takes 7.7's edit, 7.9's
  appearance props and 7.13's onboarding gate (C11). The second to land
  rebases.

**The setter.** `setUiLanguage(code, ctx)` in
`lib/actions/settings/language.ts`, exported through the barrel: it
refuses a code that isn't bundled, writing nothing, else writes the
singleton's `ui_language` column and rehydrates. It does not apply the
language.

**The picker (C8).** `LanguagePicker` in `components/compounds/`, taking
`value` and `onChange` and writing nothing. One option per bundled
language, labelled by the language's own name and its code ("English
(en)"), so a user who can't read the current language still finds
theirs. The Select's `mode` is `dropdown` explicitly: canon calls it a
dropdown, and the cascade would pick a segment while one to three
languages ship. The Language tab passes it the stored code's
resolution; Step 1 passes it the applied language (below).

**The Language tab.** An instant tab (C3, R4) with the picker over
`setUiLanguage`, canon's note that this is the app's own language and
not a story's translation, and, while the stored code's resolution
differs from the applied language, a line saying the app switches
language at its next start (R22). It never calls the rebuild below.
Its registry entry carries the phone row's secondary line canon lists
as a candidate, `Language → <code>`, the way 7.9 fills Appearance's
(C3): the stored code's resolution, subscribed, so a pick shows in it
at once while the UI waits for the restart. 7.4's registry test pins
"Appearance's entry alone carries a secondary line"
(`components/app-settings/tabs.test.ts`, whatever 7.4 names it); this
slice changes it to Appearance's and Language's.

**The rebuild (R22).** Onboarding applies a language at once, and
nothing on screen follows a language change by itself, so this slice
builds the way to rebuild the app's tree in a new language. The
mechanism is the plan's. What it must do, and what it must not disturb,
is pinned here, because 7.13 writes against it.

- **What Step 1 calls (C8).** `rebuildInUiLanguage(code)`, from the
  `@/lib/i18n` barrel, from the language picker's `onChange` with the
  picked code, when a language is picked and not at `Next`. It needs
  nothing back. `appliedUiLanguage()`, from the same barrel, returns
  the language the app runs in, which Step 1's picker opens on: it
  equals the stored code's resolution until a rebuild changes it. The
  reader host and the Language tab's restart line read it too. C8 pins
  both names.
- **What it does.** It applies the code's resolution, as boot applies
  the stored code, then remounts every component under the root
  layout: the routed screens and the chrome mounted beside the navigator
  (the toaster, the overlay hosts, the portal hosts). The remounted
  tree's first render already reads the new language, since a string
  rendered first in the old one would stay. A code whose resolution is
  the applied language rebuilds nothing.
- **What it writes: nothing.** It takes no database context. Step 1
  stores the language through `setUiLanguage` on `Next` (C8), and a
  close before `Next` reopens in the stored language.
- **What it must not disturb.** The boot doesn't run again: not the
  migrations, not `runBootstrap` (crash recovery, the pipeline
  registrations, the hydrate), not the singleton insert, and not the
  root layout's own registrations (the rejection handler, the
  key-repeat guard, the mouse history buttons). The JS context isn't
  reloaded. Module state stays as it was: the stores, the query cache,
  the database handle, the diagnostics gate. A crash-recovery modal
  open over the wizard shows again, which the report store already
  allows: a second claim returns the active report
  (`lib/stores/ui/recovery-report.ts:25-34`). The theme and density on
  screen don't change, since Step 1 applies neither before `Next`.
- **What it may drop.** Component state under the remount, and the
  navigation state if the navigator is remounted with it. A caller
  keeps outside the tree whatever must survive. For Step 1, 7.13 keeps
  its picks outside the remounted tree and comes back to Step 1 with
  them (C8), and its language opens on `appliedUiLanguage()`, not the
  stored code. Navigation needs nothing there: the root gate sends
  every route to the wizard while the stamp is null (7.13).
- **One caller.** Step 1 is the only one. App Settings never rebuilds:
  over a story, it would reset navigation under the reader (R22).
- **Electron main doesn't follow at once.** Its menu changes at the
  next start, from onboarding as from App Settings (C8).

**The reader document (C8).** `ReaderDocument` gains a `uiLanguage`
prop. The native host (`app/reader-composer/[branchId].tsx:2156-2160`)
passes the applied language, `appliedUiLanguage()`. Inside the
document:

- The surface's first render already uses the prop's language. Strings
  rendered first in English would stay English, since nothing re-renders
  on a language change.
- The first-paint signal still means the surface painted: it counts rows
  from props (`components/reader/reader-document.tsx:114-125`), so a
  surface held back for the language would otherwise report a paint
  that hasn't happened.
- A document reload re-initialises the module at English and takes the
  prop again, as it takes the theme id.

The web and desktop reader renders inline and shares the app's
instance, so it needs nothing.

**Electron main.** Its `tsconfig` roots at `electron/`
(`electron/tsconfig.json`), so main can't import `locales/`. Main gets
its own strings under `electron/`, one table per bundled language with
English the fallback, holding the packaged menu's labels, the text
right-click menu's (added at planning,
[Implementation notes](#decisions-and-deviations)) and the boot
dialog's title.

- After `initDb()`, main reads `app_settings.ui_language` for the
  singleton. A stored value resolves as the renderer resolves it (a code
  with no table is English, not the OS language); no row, or a read that
  fails, takes the OS's tags (`app.getPreferredSystemLanguages()`, to
  confirm in the plan) under the renderer's tag rule.
- The packaged menu is built after that read, in that language. Today
  it is set before `initDb()` (`electron/main.ts:279-280`); dev keeps
  Electron's default menu, as now.
- `appMenuTemplate` takes the strings and labels every item it builds,
  on all three platforms. On macOS the menus Electron fills from a role
  (`appMenu`, `fileMenu`, `editMenu`, `windowMenu`) become explicit
  submenus of labelled items that keep their roles, so the accelerators
  and macOS's window list stay. The app menu's own title stays the app
  name.
- The boot dialog's title (`electron/boot-failure.ts:7`) comes from the
  stored language once it has been read, from the OS's tags before
  then. Its body stays the error text. The file's "Main has no i18n"
  comment goes.
- The menu follows a change at the next start, as the renderer does
  for a change made in App Settings.

**The proof.** A temporary second locale under a real ISO 639-1 code
(`nl` as run, not the default `de`:
[The language proof](#the-language-proof)), so the OS seed can be
exercised by setting the OS or emulator language. Its values are a pseudo-localised copy of
`locales/en`, each string visibly marked with its placeholders and
plural keys intact, so an untranslated string stands out. It is
registered in `lib/i18n` and in main's strings, and checked by hand
on:

- desktop dev, launched with the OS language set to it, on a fresh
  database: the seed, and every top-level screen;
- desktop dev: the picker set to it in the Language tab, which shows
  the restart line and leaves the UI in English, then a restart;
- desktop dev: the settings recovery screen, with the OS language set
  to it and the row corrupted;
- the packaged desktop app: the menu, and the boot dialog of a database
  that can't open;
- the Android dev client, fresh install with the emulator's language
  set to it: the seed, and the reader's chrome in a story;
- desktop dev and the Android dev client: the rebuild, through a
  temporary `__DEV__` page under `app/dev/` that hosts the picker over
  `rebuildInUiLanguage`, as Step 1 will. Picking the locale switches
  every visible string at once; the theme stays; the picker's own
  dropdown closes cleanly; and a sheet opened afterwards still opens
  and closes.

Onboarding's own check, Step 1 switching at once, needs 7.13's Step 1
and is 7.13's, with a temporary locale of its own (C8). Each string the
proof leaves in English is routed
through `t()` in this slice when it is chrome missing a key. One it
can't take (a string another milestone's unfinished surface owns) goes
to [`triage.md`](../../../triage.md) with its `file:line`. The locale,
its registration, main's table and the dev page are removed before
merge. A generator for the locale, if the plan writes one, stays in
`scripts/`, so 7.13 can make its own from it. The results go in
[Implementation notes](#implementation-notes).

### Data

An instant tab with three rows, each a disabled button with a muted
line saying what it does and that it isn't available yet:
`Create backup…`, `Restore from backup…` and `Export all…`. No backup
timestamp and no confirm dialog. The export row's line says a single story is
imported from the story list. Copy only: no IPC, driver or file seam
ahead of M9.3.

### About

An instant tab, read-only:

- **Version**: the app config's `version` through `expo-constants`. The
  task confirms the same value reads on Android, the web export and the
  packaged desktop app.
- **OS**: its name, with its version where the platform gives one. On
  desktop the name comes from `window.native.platform`
  (`electron/preload.ts:9`); a version needs a new member on the native
  bridge, in both `NativeApi` declarations, which
  `electron/native/bridge-sync.test.ts` keeps in step.
- **Licence**: the AGPL-3.0's name (`LICENSE.md`), linking to its text
  in the repository.
- **Repository**: `https://github.com/AventurasTeam/Aventuras`. Links
  open through `Linking.openURL`, which desktop hands to the OS browser
  (`electron/main.ts:211-214`).

About carries no open-source credits in this milestone: they ship with
the third-party licence notices in M9.6 (ruled at slice planning,
2026-12-13; see [Open questions](#open-questions)).

### Diagnostics (R15)

**The gate.**

- `isDevDiagnosticsForced()` in `lib/diagnostics/core/gate.ts`, exported
  from the barrel, holds the one guarded `__DEV__` read that
  `lib/boot/bootstrap.ts:41` makes inline today.
  `ensureDiagnosticsGate`'s `isEnabled` thunk calls it, so the hook and
  the sinks can't disagree.
- `useDiagnosticsGate()` in `hooks/use-diagnostics-gate.ts` returns
  `{ effectiveEnabled, storedEnabled, forcedOn }`. `storedEnabled` comes
  through `appSettingsStore.useAppSettings`, so it is live (C4 keeps the
  gate live); `effectiveEnabled` is `forcedOn || storedEnabled`. It
  lives outside `lib/diagnostics`, which must not import `lib/stores`.

**The panel.** `DiagnosticsSettingsPanel` gains `forcedOn?: boolean`,
staying pure.

- Forced: the master switch reads checked and disabled, its hint says
  capture is always on in development builds, and that line is its
  `disabledReason` too.
- The debug switch is disabled only while the effective gate is off,
  so it unlocks in a dev build with the stored flag off.
- A memory-probe section of copy only: the probe records for a story
  when this switch is on and that story's own Probe switch, in its Story
  Settings · Memory, is on too. No link and no story picker until
  Milestone 7b builds the toggle the link points at.
- No performance stats and no settings export (R15). `setDiagnosticsEnabled`
  stays pure (`lib/actions/settings/diagnostics.ts:21-24`).

**The tab.** An instant tab mounting the panel with the hook's values
and the existing setters, and the `__DEV__` `Dev routes` button it
carries today (`components/app-settings/panels/diagnostics-tab-panel.tsx:26-30`).

**The Actions menu.** `AppActionsMenu` passes `effectiveEnabled`, not
the stored flag, as `diagnosticsEnabled`
(`components/compounds/app-actions-menu.tsx:63`), so the hub entry
shows in a dev build with the stored flag off.
[Slice 7.15](./15-run-settings-leave-rule.md) edits the same file,
taking the hub push off `leaveStory` (`app-actions-menu.tsx:84`), and
adds `Open App Settings` to the pure menu (C4). Both start on day one
and touch different lines; the second to land rebases (C11).

### Registration

Once 7.4 lands, the `language`, `data`, `about` and `diagnostics`
entries in its registry become instant tabs mounting this slice's
panels, replacing the placeholders 7.4 leaves for the first three and
the Diagnostics panel module it moves out of the route. No edit to
`app/settings/index.tsx` (C11). The panels may sit beside 7.4's panel
modules instead of in `components/compounds/`; their story files move
with them.

### Canon and stale notes this PR edits

R11, R15 and R22 reach canon through the canon batch (C12). This PR
makes:

- [`tech-stack.md → 11. i18n`](../../../../tech-stack.md#11-i18n-i18next--react-i18next):
  detection through `expo-localization` on every target, the
  per-namespace layout that shipped in place of "decide at install
  time", the override in App Settings · Language and not "story-level
  settings eventually", and when a change takes effect: at the next
  start from App Settings, at once in onboarding through a rebuild of
  the tree (R22).
- [`app-settings.md → APP · Language`](../../../../ui/screens/app-settings/app-settings.md#app--language):
  options by their own name and code, a stored code with no bundle
  running in English, and R22's restart line, wherever the batch left
  them out.
- [`APP · Data`](../../../../ui/screens/app-settings/app-settings.md#app--data):
  "M7.1 ships" names this milestone; the wireframe's
  (`app-settings.html`) "M7.1 phasing" note the same.
- [`APP · About`](../../../../ui/screens/app-settings/app-settings.md#app--about):
  the phasing note "**Milestone phasing:** M7 ships the version, OS,
  licence and repository link; the open-source credits ship with
  M9.6's distribution packaging, beside the third-party licence
  notices." The wireframe's About pane (`app-settings.html`, which
  shows an `Open-source credits` link) gets the matching note, styled
  like the Data pane's phasing note.
- [`reader-document.md → Bridge contract`](../../../../ui/patterns/reader-document.md#bridge-contract):
  the UI language prop.
- The wireframe's Diagnostics pane, if R15's pass left it: the
  performance row, `export raw settings`, the app-level probe switch and
  the in-tab Hub link go (canon keeps Hub navigation in the Actions
  menu). Its Language pane shows the option shape that ships and the
  restart line.

## Scope: out

- The theme, density, font-size and accent pickers, the reader
  document's other props, theme names through `nameKey`, and
  `SwitchRow`'s 44 px phone floor: [Slice 7.9](./09-appearance.md).
- The shell, the rail, the registry and its secondary-line slot, deep
  links and phone rail rows:
  [Slice 7.4](./04-app-settings-shell-session.md).
- The Actions menu's `Open App Settings` entry, the hub push off the
  leave guard, and the leave rule itself:
  [Slice 7.15](./15-run-settings-leave-rule.md).
- Onboarding's Step 1 hosting the picker and calling the rebuild,
  keeping its held theme and density across it, storing the language
  on `Next`, and onboarding's own check that a pick shows at once; the
  root gate, and a reset reopening the wizard (R6):
  [Slice 7.13](./13-onboarding-banners.md).
- `captureProbe`'s gate read
  (`lib/pipeline/definitions/per-turn-retrieval.ts:162`), Story
  Settings' Probe section, the per-story activation link, and the
  Diagnostics Hub's own gate check and master-off state: Milestone 7b.
- Performance stats and the raw-settings export: dropped (R15).
- Backup and restore (with the key-leak dialog): M9.3. Export all
  stories: M9.4. Per-story import stays on the story list.
- Open-source credits and the third-party licence notices the packaged
  app owes: M9.6.
- A second shipped UI locale: nothing schedules one. A date format
  independent of the UI language:
  [`parked.md`](../../../../parked.md).
- Content translation and the Translation tab: M8.
- Electron's dev-mode default menu stays as it is; canon covers the
  packaged one.

## Acceptance criteria

Unit tests run with `pnpm vitest run --project unit <file>`, stories
with `pnpm vitest run --project storybook <file>`.

**Language resolution.**

- `lib/i18n/ui-language.test.ts`, against an injected bundled list of
  `en` and `de`: the tags `de-AT, en-US` resolve to `de`; `fr-FR, en-GB`
  to `en`; `pt-BR` alone, and no tags, to `en`; `de_AT` and `DE-at`
  match `de`. A stored `de` stays `de`, a stored `zz` and an empty
  string resolve to `en`. Applying a stored `zz` leaves `i18n.language`
  at `en`.
- The same file, against the real bundle: every bundled language's
  `common` namespace has its own name, and the bundled list equals the
  directories under `locales/`, so a locale added without registration,
  or registered and deleted, fails.

**Boot and seed.**

- `lib/boot/bootstrap.test.ts`, on a test database with no settings
  row, booting with an OS-resolved seed of `xx`: the row's
  `ui_language` and the store's `uiLanguage` both read `xx`, which
  holds only if the insert landed before the hydrate. On a database
  whose row holds `en`, the same boot leaves `en`.
- The same file: after boot, `i18n.language` is the stored code's
  resolution, and a `setUiLanguage` write afterwards leaves
  `i18n.language` unchanged (R22).
- `lib/db/__tests__/app-settings.test.ts`: the insert writes the
  language it is given.
- `lib/actions/settings/reset.test.ts`: on a row holding `de` and other
  non-default values, a reset with an OS-resolved `en` writes `en` and
  the defaults, and rehydrates.

**Setter and picker.**

- `lib/actions/settings/language.test.ts`: `setUiLanguage('en')` writes
  the column and the store reads it after; `setUiLanguage('zz')` throws
  and leaves the row and the store as they were.
- `components/compounds/language-picker.stories.tsx`, play: the option
  reads `English (en)` resolved through the `languageName` key; picking
  it calls `onChange` with `en`; the story wires no setter.
- `components/compounds/language-settings-panel.stories.tsx`, play:
  with the stored code equal to the applied one, no restart line; with
  them different, the line shows.
- A play in App Settings' phone shell story (7.4's, rendering the
  registry): the Language row's secondary line reads `en` for a stored
  `en` and for a stored `zz`.
- 7.4's registry test (`components/app-settings/tabs.test.ts`, or
  wherever 7.4 put it) asserts that Appearance's and Language's entries
  carry a secondary line and no other entry does.

**The rebuild.**

- `lib/i18n/rebuild.test.tsx` (jsdom; beside the module whatever the
  plan names it), against an injected bundle of `en` and `de`, with a
  child that reads its string once at mount, standing in for a compiled
  component's cache:
  - before, the child shows the `en` string. After
    `rebuildInUiLanguage('de')` it shows the `de` one, its first render
    after the rebuild already saw `de`, and `appliedUiLanguage()` reads
    `de`;
  - a component above the rebuilt tree mounts once and its mount effect
    runs once, standing in for the boot; a store value set before the
    rebuild reads the same after it;
  - `rebuildInUiLanguage('zz')` applies `en`, and
    `rebuildInUiLanguage('en')` while `en` is applied remounts nothing.
- The proof's rebuild check, on desktop dev and the Android dev client.

**Reader document.**

- `components/reader/reader-language-gate.test.tsx` (jsdom), on the
  document's language gate, whatever the plan names it: given `de`
  while the instance is at `en`, the children's first render sees `de`,
  and the first-paint callback hasn't fired before they render.
- The Android proof run below shows the reader's chrome in the
  temporary locale.
- If [Slice 7.9](./09-appearance.md) has landed: the reader document
  carries `uiLanguage` beside 7.9's `accentOverride`, `density` and
  `readerFontScale`, and both slices' tests pass after the rebase.

**Electron main.**

- `electron/main-strings.test.ts`: main's language set equals the
  directories under `locales/`, and every table holds every key
  English's does. Resolution: stored `de` gives `de`; stored `zz` gives
  `en` whatever the OS tags; no stored value with tags `['de-DE']`
  gives `de`, with `['fr-FR']` `en`.
- `electron/app-menu.test.ts`: on `linux`, `win32` and `darwin`, every
  non-separator item at every level carries a label that comes from the
  passed table (a stub table whose values all differ from Electron's
  defaults), the app menu's title aside. The existing role assertions
  still pass.
- `electron/boot-failure.test.ts`: the dialog's title is the passed
  table's; the body still carries the error.
- `pnpm exec tsc -p electron/tsconfig.json --noEmit` passes, beside the
  root typecheck.

**Data and About.**

- `components/compounds/data-settings-panel.stories.tsx`, play: three
  buttons by their i18n names, each `aria-disabled`, with no timestamp
  text.
- `components/compounds/about-settings-panel.stories.tsx`, play, with
  fixed inputs: the version, the OS line, the licence name and the
  repository link render, and pressing the repository link calls the
  open handler with the repository URL.

**Diagnostics.**

- `lib/diagnostics/core/gate.test.ts`: `isDevDiagnosticsForced()` is
  false with `__DEV__` undefined and true with it stubbed true.
  `lib/boot/bootstrap.test.ts`: with `__DEV__` stubbed true and the
  stored flag off, `isDiagnosticsEnabled()` is true.
- `hooks/use-diagnostics-gate.test.tsx`: stored off and unforced gives
  all three false; stored on gives `effectiveEnabled` true; stored off
  with `__DEV__` stubbed true gives `effectiveEnabled` and `forcedOn`
  true and `storedEnabled` false. After `setDiagnosticsEnabled` on a
  test database the hook re-renders with the new stored value. In each
  state `effectiveEnabled` equals `isDiagnosticsEnabled()`.
- `components/compounds/app-actions-menu.test.tsx`: with the stored flag
  off, `diagnosticsEnabled` reaches the pure menu false, and true with
  `__DEV__` stubbed true.
- `components/compounds/diagnostics-settings-panel.stories.tsx`, play: a
  `DevForced` story renders the master switch checked and
  `aria-disabled` with the dev hint, and the debug switch enabled;
  `MasterOff` and `MasterOn` still pass; the probe copy renders in each
  and no link sits in the panel.
- In `pnpm desktop` (a dev build), with the stored flag off: the
  Diagnostics tab shows the master switch checked and locked, and the
  Actions menu lists `Open Diagnostics Hub`. E2E can't see this state,
  since `__DEV__` is false in both launch modes.

**End to end.**

- `e2e/tests/ui-language.spec.ts`, with a new `e2e/harness/seed.ts`
  helper that sets `ui_language` before launch to `zz`: the story list
  renders (locators resolved through the English keys), `queryApp`
  still reads `zz`, and in the packaged project the application menu
  holds no `reload` role and labels its `close` and `quit` roles with
  English's table. English's labels equal Electron's defaults, so the
  missing `reload`, which Electron's default menu binds, is what tells
  main's template from it. Run after
  `pnpm build:web && pnpm electron:compile` as
  `pnpm test:e2e -- ui-language` and
  `pnpm test:e2e:packaged -- ui-language`.

**The proof and the removal.**

- Each check in [the proof](#language-r11-r22) passes, recorded in
  Implementation notes with the platform and date; any string left in
  English is fixed or filed with its `file:line`.
- At merge, `git grep` finds no registration of the temporary code, its
  locale directory and the dev page are gone, and the locale-set tests
  above pass on English alone.

**Canon.**

- The edits listed in
  [Canon and stale notes this PR edits](#canon-and-stale-notes-this-pr-edits)
  are in the PR, and `pnpm lint:docs` passes.

**Gates.**

- `pnpm lint`, `pnpm typecheck`, `pnpm format:check`,
  `pnpm compiler:check`, `pnpm lint:docs` and `pnpm test:run` pass,
  beside the Electron typecheck above.

**With Milestone 7b** ([Milestone 7b →
C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)). If
[Slice
7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md) has
landed: main's rejection handlers still register before `boot()` runs
and this slice changes only the boot chain's `.catch`; both `NativeApi`
copies and the preload keep `onMainLog` beside this slice's member, and
the whole-file bridge test passes; `lib/diagnostics/index.ts` keeps that
slice's exports; and a language pick's rebuild leaves the main-log
bridge mounted, with no second subscription (a test or a recorded check
counts the subscriptions across one rebuild).

**With Milestone 7c** ([Milestone 7c →
C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).
If [Slice
7c.2](../../07c-story-settings-memory-engine/slices/02-generation-tab-lead.md)
has landed: `app-actions-menu.tsx` keeps 7c.2's story tools group,
built for any story in scope, its `gateReason` prop, the `closeChapter`
shape `{ branchId, canClose }` and has-a-character read from
`useBranchLead`, beside this slice's `useDiagnosticsGate()` read;
`app-actions-menu.test.tsx` keeps 7c.2's cases; `app/_layout.tsx` keeps
`<LeadPickerHost />` right after `<ChapterOverlaysHost />`, inside the
tree the language rebuild remounts; and the reader route's
`AppActionsMenu` keeps 7c.2's props (`:2121` today), which this slice's
diff doesn't touch. If [Slice
7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
has landed: `resetAppSettings` still writes the defaults whole beside
the OS-resolved language, so 7c.5's reset test (the cap set to 0 by SQL
reads 3 after a reset) passes, its call following this slice's
signature. If [Slice
7c.9](../../07c-story-settings-memory-engine/slices/09-story-defaults.md)
has landed: after a commit of its three operation kinds, the reset
leaves `default_story_settings` equal to the defaults, the cap at 3 and
both palettes at `DEFAULT_SUGGESTION_CATEGORIES`, 7c.9's reset test
calling `resetAppSettings` with this slice's signature; the registry
keeps Memory and Composer as form tabs, with `composer` in the rail
after `memory`, and its test keeps 7c.9's assertions beside this
slice's four entries; `rehydrate-invariant.test.ts` keeps one row per
7c.9 operation kind; and `lib/actions/settings/index.ts` keeps 7c.9's
exports beside `setUiLanguage`.

## Tests

- **Unit, `--project unit`.** `lib/i18n`'s resolution, bundle and
  rebuild tests, `bootstrap`, the singleton insert, `reset`,
  `language`, the gate and its hook, the connected Actions menu, 7.4's
  registry test, and main's strings, menu and boot dialog. Tests that need
  `__DEV__` stub it with `vi.stubGlobal` and restore it; vitest runs
  with it undefined.
- **Storybook, browser project.** `LanguagePicker`, the Language, Data
  and About panels, `DiagnosticsSettingsPanel`'s new state, and the
  Language row's secondary line in 7.4's phone shell story.
- **E2E, desktop.** One spec: a stored code no bundle has still boots
  both the renderer and main. The seed itself can't be told from the
  fallback on an English runner, so it is the unit test's and the
  proof's; so is the rebuild, which needs a second locale.
- **Manual.** The proof's checks on desktop dev, the packaged app and
  the Android dev client, the rebuild's among them; the dev build's
  locked switch. No macOS machine is assumed: the darwin menu is the
  unit test's.
- **Mutation check.** Break each once and see its test fail:
  - the insert-before-hydrate order (the `xx` seed test);
  - the stored-code fallback to English, in the renderer and in main;
  - main's preference of the stored code over the OS tags;
  - `forcedOn` in the hook, and the thunk's use of
    `isDevDiagnosticsForced()`;
  - the Actions menu passing the stored flag;
  - the setter's refusal;
  - the reader gate (the children's first render);
  - the rebuild's remount (the child keeps the `en` string), its order
    (the remounted child's first render sees `en`), and its no-op on
    the applied language.

## Open questions

Each has a default this doc builds on. Slice planning confirms it, and a
change amends the scope above.

- **Credits (developer).** Nothing generates them today. Run with
  `--prod --json`, `pnpm licenses list` (pnpm 10.33, verified) reports
  873 production packages under 23 licences; `package.json` lists 91
  direct ones.
  **Default:** a `scripts/` generator writes the direct dependencies
  with their licences to a committed file, About renders it as a
  collapsible list, and a unit test catches a dependency added without
  regeneration. The full transitive list is the alternative, which wants
  a virtualised list. Whether shipping third-party licence notices is
  owed at all (the bundle carries code from all 873) is a packaging
  question, M9.6's distribution packaging rather than M9.3's backup
  packaging or a settings tab's.
  **Resolved (developer, 2026-12-13, at slice planning):** no credits
  in this milestone. About shows the version, OS, licence and
  repository; the credits move to M9.6 with the third-party licence
  notices. A direct-dependency list meets no notice obligation either
  way, and the packaging work would likely replace a generator and
  test written now, so neither is built.
- **The OS read.** Default: `expo-localization`, as
  [`tech-stack.md`](../../../../tech-stack.md#11-i18n-i18next--react-i18next)
  names, at the cost of a dev-client rebuild. `Intl`'s resolved locale
  needs no native module but isn't verified to follow the device
  language on Hermes.
  **Resolved:** `expo-localization`, read in `app/_layout.tsx` alone
  ([Implementation notes](#decisions-and-deviations)).
- **The version's source.** Default: `app.json`'s `version` through
  `expo-constants`. `package.json` carries its own, which
  electron-builder labels the packaged app with; the two read `1.0.0`
  today and nothing ties them.
  **Resolved:** `app.json` through `expo-constants`, and a test ties
  the two `version`s
  ([Implementation notes](#decisions-and-deviations)).
- **The OS version on desktop.** Default: a new read-only member on
  the native bridge. If the plan finds the sandboxed preload can't
  read it, About shows the OS name alone on desktop.
  **Resolved:** `osVersion` on the bridge, from
  `process.getSystemVersion()` in the preload.
- **The rebuild on Android.** No code remounts the root's providers
  today, and on Android they include gorhom's sheet provider, the
  keyboard controller's provider and the portal hosts. The proof's
  rebuild check is where a provider that doesn't survive a remount
  shows; the plan then keeps that provider above the rebuilt tree, as
  long as what it hosts still remounts. Inferred from the layout
  (`app/_layout.tsx:93-134`), not tried.
  **Resolved:** no provider had to move; the rebuild checks passed on
  Android and desktop dev ([The language proof](#the-language-proof)).
- **The rebuild and the root's appearance.** Since Slice 7.9,
  `AppearanceProviders` in `app/_layout.tsx` holds the root
  `ThemeProvider`, which re-reads the OS scheme for a stored `'system'`
  at mount and when the stored id changes, never on a re-render
  ([`theming.md → Persistence`](../../../../ui/foundations/theming.md#persistence)).
  A rebuild that remounts it is a third read, which theming.md doesn't
  list, so the theme can flip on a language pick if the OS scheme
  changed since boot. Default: the rebuild remounts below
  `AppearanceProviders`, so nothing re-reads; if it must sit above,
  theming.md names the rebuild as a read point. Raised by Slice 7.9's
  review (2026-12-13).
  **Resolved:** the rebuild remounts below `AppearanceProviders`, so
  theming.md gains no read point
  ([Implementation notes](#decisions-and-deviations)).
- **Size.** Planned at 17, the rebuild and the Language row's
  secondary line added. If the plan passes 20, Language (wiring, the
  rebuild, main, reader, the proof) splits from the three tabs and the
  gate.
  **Resolved (developer, Q49):** two stacked PRs on that line
  ([Implementation notes](#decisions-and-deviations)).
- **Unaudited.** The milestone's
  [list](../milestone.md#open-questions) names what no audit rechecked.

## Implementation notes

### Decisions and deviations

- **Credits (D1, developer).** None in this milestone; they move to
  M9.6 with the third-party licence notices
  ([Open questions](#open-questions)).
- **The right-click menu is translated (D2, developer),** beyond the
  brief's menu bar: main's tables carry nine `contextMenu` labels,
  passed as `electron-context-menu`'s `labels`. One item stays
  English: "No Guesses Found", the spelling menu's empty state, shares
  the `dictionarySuggestions` id with the real suggestions, so
  relabelling it would rename them too.
- **English right-click labels keep their access keys.** `en`'s values
  are the library's runtime defaults (`Cu&t`, `&Copy`), whose `&`
  marks an access key on Windows and Linux, so an English build reads
  as before. A translated table keeps one `&` per label and writes a
  literal one as `&&`.
- **Platform menu labels.** One `quit` and one `close` key would have
  turned Windows' `Exit` and macOS's `Quit Aventuras` into Linux's
  labels, so main's menu strings carry Electron's per-platform role
  labels, with `{app}` filled from `app.name`. The macOS Edit menu
  keeps Electron's Substitutions and Speech submenus, labelled, which
  the plan had dropped for want of strings.
- **What later slices build on.**
  - The OS read happens in `app/_layout.tsx` alone: nothing under
    `lib/` imports `expo-localization`, and boot takes the
    OS-resolved language as an argument.
  - `scripts/app-version.test.ts` fails when `app.json`'s and
    `package.json`'s `version` differ: About reads the first,
    electron-builder labels the packaged app from the second.
  - `NativeApi` carries `osVersion`, from `process.getSystemVersion()`
    in the preload; both copies stay in step.
  - `UiLanguageRebuildRoot` sits directly inside
    `AppearanceProviders`. A rebuild remounts the `I18nextProvider`
    subtree (the sheet provider, both portal hosts, the `Stack` and
    every host) and keeps the query client, the gesture root, safe
    area, the keyboard provider, theme, density and the root layout's
    registrations. What must survive a rebuild mounts above it.
  - A failed singleton insert doesn't stop boot. It is logged after
    the hydrate, as the normalize's failure is, and its kind is always
    recorded (the slice review's decision), since with no row no
    settings write sticks and capture can't be switched on to catch
    it; a fresh install then runs in English.
  - The licence links to `blob/main/LICENSE.md`. The repository link
    is the bare URL, which shows v1 while GitHub's default branch is
    `master`.
- **Module-scope `t()`.** The proof found five option lists resolved
  at module load and moved them to render
  ([The language proof](#the-language-proof)); a guard against new
  ones is in [`triage.md`](../../../triage.md).
- **The memory-probe copy ships without its link (R15).** Milestone 7b's
  Slice 7b.9 adds it, after Slice 7b.7 builds the Probe switch it points
  at; the copy's literal labels are on 7b.9's planning list
  ([Milestone 7b → The probe's screen slices](../../07b-diagnostics-hub-probe/milestone.md#the-probes-screen-slices)).
- **What two tests prove.** `lib/i18n/rebuild.test.tsx`'s check that
  a component above the rebuilt tree mounts once can't fail, since the
  root can't remount its parent. It stays because the acceptance
  criteria ask for it; the placement it stands for is proven by the
  proof's rebuild checks (boot not re-run, theme kept, nothing
  written). The E2E menu case asserts main's template by the
  missing `reload` role (Acceptance criteria): non-empty labels alone
  couldn't tell it from Electron's default menu.
- **Two stacked PRs (developer, Q49).** Data, About, the gate and the
  Diagnostics tab first; the language track and its canon second. The
  proof's string fixes took one PR past CodeRabbit's 100-file cap.
- **Step 1's focus after a rebuild** is 7.13's question
  ([Slice 7.13 → Open questions](./13-onboarding-banners.md#open-questions)).

### The language proof

The proof ran on worker slot 1, with a temporary pseudo-locale under
`nl`, not the slice's default `de`. The unit and story tests register
a `de` fixture through `__addTestUiLanguage` and drop it with
`__resetUiLanguages`, which a bundled `de` would have collided with.
Desktop dev's first two checks ran before the string fixes, each
fix's recheck after its own fix; the other desktop checks, Android and
the packaged app ran after the last fix. `scripts/pseudo-locale.ts` generated the
locale and stays, so 7.13 can make its own:
`pnpm exec tsx scripts/pseudo-locale.ts <code> <languageName>`.

| Check                                                                                                            | Platform                                                   | Date                             | Result                                    |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------- | ----------------------------------------- |
| Fresh database, OS `nl`: row seeded `nl`, first screen marked                                                    | desktop dev                                                | 2026-12-13                       | pass                                      |
| Every top-level screen in `nl`                                                                                   | desktop dev                                                | 2026-12-13                       | pass after five fixes (Strings, below)    |
| Language tab: pick `nl`, restart line, UI stays English; restart applies                                         | desktop dev                                                | 2026-12-13                       | pass                                      |
| Recovery screen in `nl` (OS `nl`, corrupt row); Reset writes `nl`                                                | desktop dev                                                | 2026-12-13                       | pass                                      |
| Rebuild from the dev page: strings at once, theme kept, no overlay left, sheet opens and closes, nothing written | desktop dev                                                | 2026-12-13                       | pass                                      |
| Right-click menu in `nl`                                                                                         | desktop dev                                                | 2026-12-13                       | pass, captured                            |
| Packaged, fresh `userData`, OS `nl`: menu marked, row seeded `nl`                                                | packaged (`linux-unpacked`)                                | 2026-12-14                       | pass                                      |
| Packaged, stored `nl`, OS English: menu marked                                                                   | packaged                                                   | 2026-12-14                       | pass                                      |
| Packaged boot dialog, unopenable database, OS `nl`                                                               | packaged                                                   | 2026-12-14                       | pass                                      |
| Fresh install, emulator `nl-NL`: row seeded `nl`, story list marked                                              | Android dev client, slot AVD                               | 2026-12-14                       | pass (OS language set in Settings, below) |
| Rebuild from the dev page                                                                                        | Android dev client                                         | 2026-12-14                       | pass                                      |
| Reseeded `en` row stays `en` under `nl-NL` (the seed is one-time)                                                | Android dev client                                         | 2026-12-14                       | pass                                      |
| Language tab: pick `nl`, `Language → nl` line, restart applies                                                   | Android dev client                                         | 2026-12-14                       | pass                                      |
| Reader chrome in a story                                                                                         | Android dev client                                         | 2026-12-14                       | pass                                      |
| About shows `1.0.0`                                                                                              | desktop dev, Android dev client, packaged (the web export) | 2026-12-13 (desktop), 2026-12-14 | pass                                      |

**OS language tags.** Task 6's lists (2026-12-13): the Android slot
AVD (Android 16, API 36) gave `en-US`. The Electron renderer's
`getLocales()` and `navigator.languages` gave `en-US, en, en`; the
duplicate is harmless, since resolution takes the first match. The
web export in Chromium launched with `locale: 'de-DE'` gave
`["de-DE"]`, reached the recovery screen and raised no
`ExpoLocalization` error. This run: the desktop dev renderer under
`LANGUAGE=nl` gave `["nl"]`, and Android `nl-NL, en-US`. The packaged
app under `nl` gave main's `app.getPreferredSystemLanguages()`
`["nl"]` and the renderer's `navigator.languages` `["nl"]`; under
`en`, main `["en"]` and the renderer `["en-US", "en"]`. Each pair
resolves to the same language, so main's and the renderer's sources
agree and nothing was filed.

**The rebuild.** The `Stack` didn't restart at its first route on
either target: on desktop dev and Android the rebuild left it on the
dev page with its back stack. No provider broke, so none moved above
`UiLanguageRebuildRoot`. The theme held through the rebuild on both:
`Tokyo Night`, set beforehand so a reset would show.

**The web export in a browser.** It stops at the settings recovery
screen because it has no preload and so no DB bridge
([`testing.md → E2E target: desktop only`](../../../../testing.md#e2e-target-desktop-only)).
Served by `expo serve` and loaded in headless Chromium, the screen
was pseudo-marked under `locale: 'nl-NL'` and English under
`'en-US'`, with no page error. The version check reads the export
inside the packaged app instead.

**Strings.** Keys added for chrome left in English:

- `common:searchableList.clearSearch`, `common:tag.remove` and
  `common:toast.dismiss`, the three primitives' `aria-label`s;
- `common:searchableList.openPicker`, the picker trigger's fallback
  label (`'Open picker'`) when a caller passes none;
- `common:calendarPicker.typeBuiltIn` and `typeCustom`, the calendar
  picker's type chip, which printed the stored enum;
- `plot:fields.icons.<key>` for the sixteen plot icons, whose
  dropdown named each option by its catalog key.

Five option lists called `t()` once at module load, so they resolved
in the language the bundle loaded under: they stayed English under a
stored `nl` and across a rebuild. Their keys existed; they now
resolve at render. They are the story list's sort, the wizard's frame
mode and narration, the lore injection modes, and the cast status.
Nothing yet stops a new module-scope `t()`; a guard is filed below.

`components/shells/screen-shell.tsx`'s logo label stays `Aventuras`,
the product name. The Android and packaged runs found nothing more.
The shortcut hints' key names (`Ctrl+K`, `Ctrl+S`) stay as they are,
filed below. Not chrome, though a reader could take them for it:
calendar-authored names and dates, the theme registry's own names,
the `Ok` button GTK draws in the boot dialog, and Android's
`Omhoog navigeren` on the dev routes' native header.

**Running it again:** see
[the UI-language proof lesson](../../../lessons-learned/ui-language-proof-run.md).

**Filed.** To [`triage.md`](../../../triage.md): the
Diagnostics tab's uncaught writes; the unlocalized shortcut key
names; the macOS `Edit` menu under a localized title, unchecked;
compounds missing from the component inventory; and a guard against
module-scope `t()`.
