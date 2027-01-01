# Testing

How Aventuras is tested across layers — what each layer owns, and
the end-to-end (E2E) harness that drives the real desktop app.

The **unit + component** disciplines (what to unit-test, the
Storybook/Playwright story tests, coverage posture) are specified in
[`code-conventions.md → Testing discipline`](./code-conventions.md#testing-discipline).
This doc is the source of truth for the **E2E** layer: its target,
harness structure, fixture contract, and selector strategy.

## Test taxonomy

Three layers, each owning a distinct failure class. A test belongs
to the cheapest layer that can catch its regression.

| Layer         | Runner                        | Owns                                                                          |
| ------------- | ----------------------------- | ----------------------------------------------------------------------------- |
| **Unit**      | Vitest (`unit` project, node) | `lib/*` logic, pure functions, reducers, state machines, parsers              |
| **Component** | Vitest + Playwright (browser) | Story-driven render + interaction of `components/**` in isolation             |
| **E2E**       | Playwright + Electron         | The seams: IPC, migrations, `app://` protocol, native modules, full pipelines |

The E2E layer's unique value is the **seams between subsystems** —
renderer ↔ main IPC, on-disk SQLite with `node:sqlite` + `sqlite-vec`,
the embedder loading a real ONNX model, a pipeline run committing
deltas. It does **not** re-verify rendering (Storybook owns that) or
logic (unit owns that). The rule of thumb: **drive through the UI,
assert against the database.**

## Coverage: thorough, not exhaustive

E2E is **broad across flows, shallow within each** — it proves the
seams hold under realistic use, not that every branch is correct.

**In scope — write these:**

- **Every happy path.** The main success route through each flow —
  create a story, take a turn, install + embed, browse, classify.
- **Common alternative flows.** The routes real users hit often:
  creative-mode story (no lead, no embed), regenerate / undo a turn,
  open an existing story, resume a draft, the composer modes.
- **Common edge cases _that cross a seam_.** The boundary and failure
  states only a running app reaches: a generation failure surfacing
  the retry path, cancel mid-turn, the embedder-unavailable gate
  blocking the wizard, a turn on an opening-only branch.

**Out of scope — leave to the cheaper layers, or skip:**

- **Pure-logic branches and parser edge cases** → unit (malformed
  classifier output, id-substitution failures). Don't re-drive them
  through the packaged app.
- **Rendering variations** → Storybook.
- **Rare / pathological permutations.** Exhaustive enumeration in the
  slowest layer isn't worth the wall-clock.

**The boundary test:** an edge case earns an E2E test when it is a
flow/seam behavior the cheaper layers _can't_ reach. If unit or
Storybook can catch it, it lives there. No coverage threshold —
calibrate to how common the path is and whether a running app is the
only place the behavior is observable.

## E2E target: desktop only

E2E runs against **Electron**, packaged. Two platform decisions are
settled and load-bearing:

- **Android is out of scope.** The single-document reader pivot
  (see [`ui/patterns/reader-document.md`](./ui/patterns/reader-document.md))
  collapsed the reader onto one shared web document across platforms,
  which shrank the Android-only surface to the `expo-sqlite` driver,
  `onnxruntime-react-native`, and gesture/keyboard behavior. Those
  are covered by targeted checks, not a full E2E suite. Revisit only
  if an Android-specific regression class emerges.
- **Web-only E2E is impossible.** The plain web bundle has no
  Electron preload, so `window.aventurasDb` is absent and the very
  first `app_settings` write fails — the app degrades to a
  "settings corrupted" screen. There is no database to test against.
  E2E therefore always launches real Electron main; only _where the
  renderer HTML is served from_ varies between local and CI (below).

### Launch modes

Named for the Playwright projects that select them — `dev` is what
`pnpm test:e2e` runs, `packaged` what `pnpm test:e2e:packaged` runs.
Arguments after pnpm's `--` reach Playwright as on its own command
line: [`scripts/e2e.ts`](../scripts/e2e.ts) drops the `--` pnpm passes
on, so in `pnpm test:e2e -- x.spec.ts --grep foo` the `--grep` is a
flag, not two more file filters.

| Mode         | Renderer source                            | Electron main | Used for                           |
| ------------ | ------------------------------------------ | ------------- | ---------------------------------- |
| **dev**      | static `dist/` export, served on localhost | unpackaged    | Authoring tests; fast              |
| **packaged** | `electron-builder --linux --dir` bundle    | packaged      | The suite of record; real `app://` |

Neither mode runs a Metro dev server, and **neither hot-reloads**: both
load the same pre-built `dist/` produced by `pnpm build:web`
(`expo export --platform web`), `dev` through `serveDist()` and
`packaged` through the `app://bundle` protocol. A renderer change is
invisible to either until `pnpm build:web` runs again — see the first
gotcha below, which this trap has already sprung once for real.

The packaged build is the target of record because it is the only
mode that exercises `app://bundle` protocol handling, asar packing,
the `asarUnpack` native modules (`sqlite-vec`, `onnxruntime-node`),
and the `extraResources` migrations — the code paths that break in
production and nowhere else.

Four launch gotchas — the first and last are yours to handle, the middle
two the harness absorbs:

- **Neither suite builds anything.** The one `globalSetup`
  (`e2e/global-setup.ts`) only provisions the
  [embedder cache](#embedder-in-e2e), and there is no pretest hook, so
  both projects run whatever artifact is already on disk: `pnpm test:e2e:packaged` launches the binary sitting
  in `release/linux-unpacked/`, and `pnpm test:e2e` serves the `dist/`
  export plus the compiled `electron/dist/main.js`. A stale artifact
  fails **silently and selectively** — every spec predating your branch
  passes, only the newest ones fail, and the failure looks like a
  product bug rather than a build one. The tell is a locator that
  matches copy or a testID you just changed: assert against the artifact
  (`grep` the new string in `dist/`) before debugging the code. Run
  `pnpm build:web` (renderer) and `pnpm electron:compile` (main) before
  the `dev` suite, and steps 1-3 of [CI](#ci) before the packaged one.
  CI itself is safe, because its job always builds first.
  **Mutation-testing `electron/` has no tell at all.** A mutation left
  uncompiled simply never runs, so the suite passes and the reading is
  "this branch is uncovered" — the opposite of the truth, and a
  conclusion that then gets written down. Recompile between every
  mutation and its run.
- **Every launch picks its own DevTools port.** Dev-mode
  `electron/main.ts` claims `127.0.0.1:9222`, where the Playwright MCP
  server attaches, only when its command line carries no
  `--remote-debugging-port`.
  `electron.launch` passes `0`, and `spawnAppProcess` passes `0` in dev,
  so the suite runs beside `pnpm desktop` and beside a second suite on
  the same machine. `devtools-port.spec.ts` holds the port itself and
  pins both paths, in the `dev` project only: packaged builds open no
  DevTools port, so CI's packaged job skips it. A new launch path that
  omits the switch brings the collision back: Electron logs
  `bind() failed` and `Cannot start http server for devtools`, and
  every `electron.launch` times out after 60s — a mass failure that
  reads like a product bug rather than a port problem.
- **Harness launches open no DevTools window.** Dev-mode
  `electron/main.ts` opens a detached one unless its command line
  carries `--aventuras-no-devtools-window`, and both harness launch
  paths pass the switch in `dev`. Without it a failure's
  `error-context.md` page snapshot captures DevTools instead of the
  app, and the window races the app's, so `firstWindow()` is unsafe.
  The harness still selects the app window by URL prefix, not by
  first-open order.
- **`__DEV__` is `false` in both modes**, despite one of them being
  named `dev`. `build:web` runs `expo export` with no `--dev` flag, so
  the bundle prelude both modes load hardcodes `__DEV__=false`; the
  unpackaged Electron main is what "dev" names, not the renderer. In
  particular the `stub` provider (`lib/ai/providers.ts`) throws when
  `__DEV__` is false, so it is unavailable to E2E in either mode. Use
  the mock LLM server instead (below).

### Virtual display

Both `pnpm test:e2e` scripts route through
[`scripts/e2e.ts`](../scripts/e2e.ts), which on Linux sets
`E2E_VIRTUAL_DISPLAY=1`. Under it
[`e2e/harness/display.ts`](../e2e/harness/display.ts) starts an `Xvfb`
for every app launch, `launchApp` and `spawnAppProcess` alike, and
stops it after the app. Electron has no working headless mode on Linux
— `--ozone-platform=headless` segfaults in the GLX stack, with or
without `--disable-gpu` — so a virtual X server is the only way to
keep the app off the developer's screen. Without it every run steals
focus for its duration, which makes an agent-initiated suite
unusable alongside other work.

**One display per launch, because windows on one display take the
focus from each other.** There is no window manager under Xvfb, but X
input focus still exists, and each new window takes it: the window that
had it gets a `blur` and `document.hasFocus()` turns false. An open
Select closes on that blur (Radix closes it on `window` blur), so with
parallel [workers](#workers) on one shared display, a launch in one
worker closed a dropdown another worker's spec was about to click.
`display-isolation.spec.ts` pins the separation.

The screen is pinned at `1920x1080x24` rather than Xvfb's default,
which varies by build: a screen smaller than the 1280x800
`BrowserWindow` drops the renderer below the 1024px desktop
breakpoint, and the suite would silently exercise the narrow layout.

**Xvfb alone is not sufficient on a Wayland session.** It only sets
`DISPLAY`, which Electron ignores in favour of the compositor — the
window opens on the developer's real screen while the virtual server
sits empty, and every symptom of the problem remains. The fix is
`--ozone-platform=x11`, applied in
[`e2e/harness/launch.ts`](../e2e/harness/launch.ts) under
`E2E_VIRTUAL_DISPLAY=1`. The two halves are load-bearing together:
neither works alone. Note that `ELECTRON_OZONE_PLATFORM_HINT` does
**not** substitute for the switch, and clearing `WAYLAND_DISPLAY` does
not either — Wayland clients fall back to the default `wayland-0`
socket.

Verifying a change here means checking that the app window actually
landed on a virtual display, not that `Xvfb` is running — those come
apart exactly in the Wayland case above. During a run each launch's
display shows up as a socket in `/tmp/.X11-unix/`, and
`DISPLAY=:<n> xdotool search --name '.*'` on one should list the
1280x800 `Aventuras` window.

Three consequences worth knowing:

- **Install is per-machine.** Arch: `xorg-server-xvfb`;
  Debian/Ubuntu: `xvfb` (also pulled by `playwright install-deps`).
  Missing, the wrapper warns and runs headed rather than failing.
  On macOS/Windows it is a no-op passthrough.
- **No other launch shares a display**, so the app window keeps the
  focus.
  Playwright drives input over CDP, and DOM focus is unaffected — but
  a spec asserting on `win.isFocused()` or a blur from another window
  would pass here while being effectively
  untested. Set `E2E_HEADED=1` to run on the real display when
  watching a run or debugging one of those. `--ui`, `--debug`,
  `--headed` and `PWDEBUG=1` opt out on their own — hiding the
  inspector a developer just asked for would be the wrapper defeating
  its own user.
- **A SIGKILLed worker leaves its displays behind.** A launch stops
  its Xvfb on close, and a worker that throws kills what is left from
  an exit hook, apps first: Electron whose X server is gone spins and
  ignores SIGTERM. A worker killed outright (the OOM killer, a
  `kill -9`) runs no hook, so its Xvfb and apps outlive the run.

### Workers

Spec files run in parallel, one file to a worker
(`fullyParallel: false`): a file's tests share the app its `beforeAll`
launched, and a serial describe builds on the test before. Nothing
one file touches is another's: each seeds its own temp `userData`
([below](#fixture--seed-contract)), each launch takes its own ports
(the mock LLM, `dev`'s static server and the DevTools port all bind
`0`) and its own [display](#virtual-display), and with it its own
clipboard, and Electron keys its single-instance lock on `userData`. A spec must keep it that way — no fixed port, no
path outside its temp dir, nothing written to the home directory but
the embedder cache.

The count, from `playwright.config.ts`:

- **Half the cores, capped at 8**, when the run has virtual displays.
  Past the cap a run waits on its longest file rather than on the
  cores, and the machine is shared: other dev slots, their emulators
  and their own suites. **`E2E_WORKERS`** overrides it, as a number or
  a percentage of the cores.
- **1** without virtual displays (headed, macOS, Windows), whatever
  `E2E_WORKERS` says: real windows on one screen would take the focus
  from each other. Only Playwright's own `--workers` overrides that.

A long file is the run's floor: its describes run one after another in
one worker while the others finish. A file whose describes each launch
their own app splits by describe, as the periodic classifier's did
into `periodic-classifier.spec.ts`, `-gated` and `-failures`, with the
shared probes in `e2e/flows/classifier-pass.ts`.

`retries: 1` absorbs a transient, so a parallel run can pass while
hiding a spec that interferes with another: read a `flaky` line in the
summary as a lead, not noise.

## Harness structure

E2E lives under `e2e/`, structured so tests compose reusable pieces
and never hand-write a selector string or a launch sequence.

```
e2e/
  harness/
    launch.ts     electron.launch, --user-data-dir, window-by-URL, app.evaluate helpers
    display.ts    an Xvfb per launch under E2E_VIRTUAL_DISPLAY
    seed.ts       build a temp userData: seed → temp DB, copy fixture embedder model
    db.ts         typed DB assertions via app.evaluate (entries, deltas, vec rows)
    stored-settings.ts  app_settings read back and parsed: providers, onboarding columns
    i18n.ts       boot i18next once; t(key, vars) → resolved accessible-name strings
    mock-llm.ts   local HTTP server; a seeded openai-compatible provider points at it
    mouse.ts      the mouse's Back and Forward buttons, pressed through CDP
    downloads.ts  the app's downloads, saved into a temp dir with no native dialog
  locators/       role/name + scope-anchor Locator factories, one file per surface
  flows/          reusable multi-step drivers (e.g. create-story-via-wizard)
  tests/          *.spec.ts — compose flows + locators + db assertions
```

`locators/` and `flows/` are the reusable-selector layer: a copy
change or a new locale propagates in one place, and a renamed i18n
key fails loudly rather than silently missing an element. Specs
import from `locators/` and `flows/`; they do not construct raw
selectors inline.

The same rule covers navigation: specs reach a screen by driving the
UI, never by `page.goto`. The standing exceptions are
`e2e/tests/story-open-failure.spec.ts`, which hand-writes reader and
World URLs for a branch that does not exist, because no in-app path
can produce that state — every entry point navigates only after
`loadOpenStory` succeeds — and because the deep-route fallback
(`app://bundle` → `index.html`) is itself the seam under test, and
`e2e/tests/dev-gate.spec.ts`, which hand-writes a `/dev` URL, because
no in-app path reaches `/dev` outside `__DEV__` and because the deep
link is the seam under test. A new spec that wants a URL needs the same
two-part justification in a comment, or it does not get one.

A flow may register describes and tests itself when several spec files
share one per-start body: `e2e/flows/close-start.ts`'s `describeStart`,
which `chapter-close-starts-menus.spec.ts` and
`chapter-close-starts-inline.spec.ts` call once per start.

### Clipboard, file chooser and downloads

Three renderer paths and one main-process path leave the page for the
OS, and each needs a harness-side counterpart.
[`e2e/tests/import-export.spec.ts`](../e2e/tests/import-export.spec.ts)
is the worked example of all three, with the renderer reading the
clipboard;
[`e2e/tests/retrieval-embed-failure.spec.ts`](../e2e/tests/retrieval-embed-failure.spec.ts)
is the one for the renderer writing it.

- **Clipboard.** The renderer reads with `navigator.clipboard.readText()`
  and writes with `navigator.clipboard.writeText()`. Both work only
  because `electron/main.ts` sets no permission request or check
  handler, and Electron approves every permission when a session has
  none. A future handler must grant `clipboard-read` and
  `clipboard-sanitized-write`, or the clipboard paths break. A spec
  reaches the OS clipboard from main (`clipboard` through
  `app.evaluate`). For a read it writes the text the renderer will
  take. For a write it first writes a sentinel, then polls
  `clipboard.readText` until the copied text replaces it, so text
  already on the clipboard can't pass the check. Off the
  [virtual display](#virtual-display) every one of these writes lands
  on the developer's own clipboard, so the spec keeps the text its
  first write replaced and writes it back in `afterAll`, before the
  app closes.
- **Downloads.** A renderer anchor download fires the session's
  `will-download` event. With no handler setting the save path,
  Electron opens its native Save dialog, which the harness can't
  drive. A spec that triggers a download calls `captureDownloads`
  (`e2e/harness/downloads.ts`) after launch: through `app.evaluate` it
  installs a handler that calls `item.setSavePath` into a temp dir and
  records the `done` state, which the spec polls with `downloads`.
- **File chooser.** The hidden `<input type="file">` is driven with
  Playwright's `filechooser` event: arm the `waitForEvent` before the
  click that opens the picker, then call `setFiles` on the chooser.
  Playwright intercepts the picker only while that listener is armed.
- **Main's file dialog.** A pick Electron main opens itself
  (`dialog.showOpenDialog`, the embedder import's) never reaches
  Playwright's `filechooser` event. A spec replaces the method on
  Electron's `dialog` object through `app.evaluate`, returning the
  paths it wants picked, and counts the calls, so a stub main never
  calls fails by name. The replacement reaches main only because main
  looks the method up at call time
  (`showOpenDialog: (opts) => dialog.showOpenDialog(opts)` in
  `electron/main.ts`); a reference bound at import keeps the real
  dialog, which opens on the virtual display and stalls the spec.
  [`e2e/tests/embedder-import.spec.ts`](../e2e/tests/embedder-import.spec.ts)
  is the worked example.

## Fixture + seed contract

Fixtures are **built at test time**, not checked in. For each spec's
setup, usually a describe's `beforeAll`, the harness creates a fresh
temp `userData` dir, runs the
seed dataset into `<userData>/aventuras.db`, and copies a fixture
embedder model into `<userData>/embedders/` (below). `--user-data-dir`
points Electron at it, giving isolation and seeding for free —
`getDbFilePath()` resolves under `userData` (`electron/db/service.ts`),
and Electron honors the Chromium switch. Nothing binary lands in git,
and the fixture always matches the current migrations.

**A fresh database** is the second kind of fixture, for the specs
that need the app's own first launch (the onboarding specs).
`createFreshUserDataDir()` (`e2e/harness/seed.ts`, async) makes a temp
`userData` with no database and the fixture embedder copied in
([Embedder in E2E](#embedder-in-e2e)), so the app runs its migrations
and inserts the `app_settings` singleton itself, with
`onboarding_completed_at` null: it opens on the
[onboarding wizard](./ui/screens/onboarding/onboarding.md#cross-cutting-decisions).
The seed stamps that column, so no seeded launch meets the wizard. A
spec that relaunches on the same `userData`, as the close-mid-wizard
case does, launches with `cleanupUserData: false` and removes the dir
in `afterAll`.

Every seeded branch's classifier watermark
(`branches.classifier_status.processedThrough`) sits at its last
non-system entry, so no branch owes a pass at its first Send
([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy)).
It does not sit at the branch's highest position: a branch can end on
a `system` row, which the first Send deletes before writing its
user_action at that position. A spec that wants a backlog seeds one
(`seedClassifierBacklog` in `e2e/harness/seed.ts`) or parks the
watermark lower.

The seed's second hero branch, `br_hero_fork`, is a real fork: every
`pnpm db:seed` mode and the on-device reseed route run the fork's core
through `seedHeroFork` (`lib/actions/stories/seed-hero-fork.ts`) on
`br_hero_main` after the static rows, with a fixed id and time, then
append five turns of the fork's own and park its watermark. It holds
main's entries through its fork entry and main's other rows as a
rollback to that entry leaves them, all under main's ids, so a spec
reading a seeded id scopes the read to the branch it opened. The hero
seed logs no delta for most world rows, so those stay as main holds
them, including some tied to entries after the fork entry, which the
fork doesn't hold: a thread triggered at `entry_hero_0044` and failed at
`entry_hero_0047`, another resolved at `entry_hero_0050`, and a happening
and its two awareness rows at `entry_hero_0059`. A screen on the fork
shows each such entry ref as one that no longer exists. That is the
seed's contract, not a gap: logging these rows would change main's undo
walk and the rollback counts the specs drive, and app writes are always
logged, so real use doesn't make this shape.

### Substitutable IDs must be real UUIDs

Why the fixture can't use mnemonic IDs. During a turn, `substituteIds`
(`lib/ids/substitute.ts`) walks the generation context and replaces
every entity ID that matches `ID_PATTERN` — `prefix_<uuid-shape>` for
the prefixes in `SUBSTITUTABLE_PREFIXES` (`lib/ids/prefixes.ts`) — with
a compact placeholder, so the model sees `c1` not a UUID. The
classifier / piggyback layer maps the placeholders back to UUIDs on
the return trip.

A mnemonic ID like `char_kael` does **not** match `ID_PATTERN`, so
`substituteIds` passes it through untouched and no placeholder is
allocated. Nothing errors at context-build time — which is why
browsing seeded data looks fine — but the return trip has no
placeholder to resolve and the turn fails with a malformed
placeholder.

**Contract:** every seeded ID under a substitutable prefix is a real
`prefix_<uuid>` value. `buildSeedSteps` (`lib/db/devtools/seed-dataset.ts`)
authors readable mnemonics, then a final pass (`seed-ids.ts`) rewrites
every substitutable ID to `prefix_<uuid>` — the UUID is a deterministic
pure-JS hash of the mnemonic (v4-shaped, engine-agnostic so it matches
under both the Node seed script and the Hermes reseed), so
cross-references stay wired and the fixture is byte-stable across runs
without a checked-in DB. The same pass corrects two authored off-spec
prefixes (`fac_`→`fact_`, `thread_`→`thr_`) and re-canonicalizes
character-relationship pairs whose `a_id < b_id` order the remap
inverts. Non-substitutable IDs keep readable suffixes (`br_hero_main`).
This also repaired `pnpm db:seed` for dev, unlocking
turns-on-seeded-data in the dev app.

A harness helper that adds a row before launch derives its id by
another hash: `seedUnplacedPlace` (`e2e/harness/seed.ts`) builds a
mnemonic from the row's name and mints the id as a UUIDv5 of it, so a
spec's ids stay stable across runs.

### The dataset seed

`pnpm db:seed:dataset [db path]` seeds the default dataset, then one
played story from a checked-in file: Slice 5.2's _Treasure Island_
chapter as `pnpm dataset:chapter` built it
([5.2's Implementation notes](./implementation/milestones/05-chapters-chapter-close/slices/02-first-chapter.md#implementation-notes)),
closed by its latest refresh, below.
It is a shared dev baseline, not an E2E fixture: no spec loads it, and
`pnpm db:seed`, the on-device reseed and every fixture leave it out.
The file, `scripts/dataset-chapter/treasure-island.seed.json`, holds
every row of the story and its branches, the delta log included, so
CTRL-Z and rollback work on the seeded story. It carries no vector:
every embedded row is stale and embeds when the story opens. It leaves
out what isn't the story's: the app settings, calendars and assets the
default seed supplies, the run log, probe captures and wizard drafts.
A table a later migration adds fails the seed's test until it is
carried or left out, and a column one adds until the seed is loaded and
exported again. The story's settings may name only a provider the
default seed defines, and its rows only an asset it defines. The loader checks every row against its table's
Zod schemas, then inserts it as written.

`pnpm dataset:export-seed [db path] [--story <id>]` rewrites the file
from a database, by default the one `pnpm db:seed` writes and the story
the file already holds. It orders the rows so a refresh diffs cleanly,
marks every embedded row stale, and refuses the export on a provider key
from the database's app settings, a field named like a credential or a
value shaped like a key anywhere in the rows, or a file the loader would
refuse. It reads the story in one transaction, and refuses while a run on
the story is unfinished, such as a close still writing. It also refuses a
database whose provider key it can't scan for: one too short, or one
holding a character JSON escaping changes. A slice whose close tasks add to the chapter refreshes it
(developer decision, 2026-11-05): it loads the seed, runs its tasks on
the dev model over the chapter, re-exports and commits the diff, in
which rows the dev model rewrote churn. Slices
[5.5b](./implementation/milestones/05-chapters-chapter-close/slices/05b-identity-threads.md#the-dataset-seed),
[5.8](./implementation/milestones/05-chapters-chapter-close/slices/08-prose-tasks.md#the-dataset-seed)
and
[5.9](./implementation/milestones/05-chapters-chapter-close/slices/09-chapter-wide-tasks.md#scope-in)
carry the step.

`pnpm db:seed:dataset --overlay [db path]` loads the seed, then its test
overlay, `scripts/dataset-chapter/overlay-data.ts`
([Slice 5.5b → The test overlay](./implementation/milestones/05-chapters-chapter-close/slices/05b-identity-threads.md#the-test-overlay)),
since a close on the seed alone never meets a soft cap. Written from the
chapter's own text, it puts main-cast lists at their caps and one over,
synonym pairs, an entry the chapter contradicts, the faction's standing,
agenda and members, and a planted duplicate thread. It writes them
directly, with no delta, so they read as a first profile that nothing
protects and a close's CTRL-Z restores; one user edit goes through the
action layer as `user_edit`, so precedence reads it. It undoes the seed's
close first, since that close's undo would later put the bare values
back, and refuses a closed chapter whose close isn't the branch's last
action. It fails on a seed row whose id or name no longer matches,
before writing any overlay value. Applying it twice changes nothing and
logs the user edit once. The seed file stays the pipeline's output: a
refresh runs without the overlay.

## Embedder in E2E

The embedder is central to the story flow, so E2E exercises the real
embedding and retrieval machinery — with only the LLM mocked.

"Installed" is purely on-disk state: a model is installed when
`<userData>/embedders/<folder>/` holds a `meta.json`, the install's commit
marker, and the scan lists a folder missing a core or recorded file as
a damaged install
([`model-management.md → On-disk manifest`](./memory/model-management.md#on-disk-manifest-metajson-and-inventory-scan)).
`embed()` loads a ready one through transformers.js with
`local_files_only: true`. So the harness seeds
a real ONNX model on disk next to the fixture DB — **no product
change, no network**. The seed dataset marks embeddings stale but
cannot populate vectors (the `vec0` tables are virtual and absent
from `dbSchema`, per `lib/db/embeddings/vec-tables.ts`); a real
embedding pass over the seeded content fills them, which is exactly
the machinery under test.

- **Model:** `Xenova/all-MiniLM-L6-v2` (384-dim), the seed's declared
  model. At ~23 MB it is too large for git, so the harness downloads
  it once into `~/.cache/aventuras-e2e/embedders` and copies it into
  each launch's `userData` (`e2e/harness/embedder.ts`). It never reads
  a dev slot's `userData/embedders`. The download runs in
  `globalSetup`, before any worker starts: workers provisioning a
  cold cache themselves would delete the directory another is copying
  from. So a run on a cold cache needs Hugging Face, even one filtered
  to specs that never embed. CI keeps the directory in its cache,
  keyed on the catalog.
- **Manifests:** the default model's cached copy keeps a legacy
  `{ id, installedAt }` manifest, so every spec that installs it
  exercises the renderer's catalog backfill. `installEmbedderModel`
  with `idOverride` copies it under a synthetic id and writes canon's
  manifest for the copy (`source: 'custom-import'`, its `dim` and
  `files`): a ready non-catalog install and a second swap candidate,
  with no second download.
- **Damaged installs:** `deleteInstalledModelFile` deletes one file
  from an installed copy before launch, so the scan lists the model
  with that file missing; `installedModelDir` names a copy's folder for
  assertions on disk. A missing file fails a turn at the resolve,
  before any embed; a spec that needs the sync stage's embed to fail
  installs the model and breaks a file it loads, as
  `retrieval-embed-failure.spec.ts` does with `config.json`.
- **Install flows.** The downloads are not E2E-tested — manual only.
  `assertAllowedDownloadUrl` (`electron/embedder/paths.ts`) hardcodes
  a single allowed origin, so neither a curated nor a Hugging Face id
  download can target a local mock without a test-only origin seam.
  The setup cost isn't worth the payoff, so both stay a manual check;
  the download itself is verified against a real packaged build. File
  import is E2E-tested: `e2e/tests/embedder-import.spec.ts` copies the
  cached model's files (`cachedEmbedderModelDir`) into its run's temp
  dir, outside `embedders/`, and stubs main's file dialog to pick them
  ([Clipboard, file chooser and downloads](#clipboard-file-chooser-and-downloads)).

## Mock LLM

Provider calls route to a local HTTP server (`e2e/harness/mock-llm.ts`).
The fixture already seeds an `openai-compatible` provider; the harness
starts the mock, then `setProviderEndpoint` repoints that provider's
endpoint at the mock's URL before launch (the port is dynamic, so the
override happens at seed time, not in the dataset). This exercises the
real transport (`lib/ai/transport`) rather than bypassing it, and works
identically in `dev` and `packaged` modes — unlike the `stub` provider,
which is `__DEV__`-gated and so throws in both. It sends
CORS headers (and answers the preflight) because the renderer's fetch
is cross-origin. On desktop, Electron main replaces those headers with
its own set, as it does on every response
([`tech-stack.md → Vercel AI SDK`](./tech-stack.md#5-vercel-ai-sdk)).
`catalog-cors.spec.ts` pins that against servers of its own: one that
sends no CORS headers, one whose headers would refuse the app, and one
that answers its preflight `405`.

**One endpoint, many output shapes.** A single turn fans out into
several calls on the same `…/chat/completions` URL, so the mock routes
on the request:

- **`stream: true`** → an SSE prose stream (the narrative call).
- **not streamed, with a non-empty `tools`** → a close's tool step, on
  a tool lane (below).
- **otherwise (structured)** → a JSON chat completion whose body is
  chosen by matching the exact TypeScript block the app writes at the
  end of the system message — `schemaToTypeScriptBlock` over each
  agent's Zod schema (`lib/ai/prompt-schema.ts`). Each structured **call site** is one
  `STRUCTURED_SHAPES` entry (`scripts/mock-llm/shapes.ts`, shared with
  the dev mock server) with an `EXAMPLES` reply beside it here; the
  match can't drift because it reuses the app's own renderer, and
  tests override a specific reply via `setStructured(name, value)`.
  `chapter-boundary`'s match also rests on the refined schema the app
  sends and the plain one registered here rendering the same JSON
  Schema, which [`shapes.test.ts`](../scripts/mock-llm/shapes.test.ts) pins.

Call sites that answer with the same schema render the same block, so
the block alone cannot separate them — the wizard's thirteen assist
calls share seven schemas. Those entries carry a `marker` as well: the
literal text their template's user half opens with, sliced out of the
prompt pack the app itself renders, so a template edit moves the marker
in the same edit. The marker is consulted only when the block is
ambiguous. The chapter close's single metadata call and its merge share
one block and are told apart only by their user-half openers, and the
earliest marker wins only while no sibling's marker sits in a template's
system half, which story templates have.

Three one-shot narrative controls model the boundary states a running
turn can hit: `failNextNarrative()` makes the next streaming call return
HTTP 500 (the failed-turn → retriable-system-entry path),
`holdNextNarrative()` opens the stream but holds it unfinished until
`releaseNarrative()` or a client abort — the deterministic in-flight
window the cancel spec cancels into, with no sleep-based wait — and
`cutNextNarrative()` makes the next narrative stream to finish, a held
one at its release, end with `finish_reason: 'length'`, a reply the
server stopped at its length limit ([`generation-pipeline.md → Cut-off replies`](./generation-pipeline.md#cut-off-replies)).

`holdNextStructured(name)` does the same for the next structured call
whose prompt matches that shape: the call is recorded in `requests`,
then answered only at `releaseStructured()`, with the reply set by
then — the in-flight window the gated pass's interrupt and Cancel
specs act in.

`cutNextStructured(name, raw)` makes the next call of that shape it
answers, a held one at its release, reply with `raw` verbatim and
`finish_reason: 'length'`, so a spec can hand the app a document cut
partway through that it must refuse rather than repair.

The harness mock and the dev mock server (`scripts/mock-llm`) report
token usage as an OpenAI-compatible server does,
counted with o200k over the request's message text and the reply: on
every structured reply and tool step, and on a stream that asks with
`stream_options.include_usage`, which the app's provider always does
([`architecture.md → Truncation cross-check`](./architecture.md#truncation-cross-check)),
in a last chunk before `[DONE]`. A tool step's prompt count also takes
in the tool definitions, each call's name and arguments, and the
reasoning sent back, as the app's estimate does
([`architecture.md → The pre-send check`](./architecture.md#the-pre-send-check)),
and the reply's count takes in the step's reasoning and calls. The counts
sit near the app's own estimate, so the cross-check stays quiet unless a
spec arms
`underReportNextUsage()`: the next narrative stream then reports a
tenth of its counted prompt tokens, as a server that dropped most of
the prompt would.

`overflowNextNarrative(shape)` and `overflowNextStructured(name, shape)`
reject the next matching call with a 400 in llama.cpp's overflow shape
(`'llamacpp'`, the default) or OpenAI's (`'openai'`)
([`architecture.md → Recognizing an overflow rejection`](./architecture.md#recognizing-an-overflow-rejection)),
recorded in `requests` like any call. The harness serves no `/models`
until a spec opts in to a model list (below), and even then the
fixture's OpenAI-compatible provider reads no window from it (that
type never reads `context_length`), so a spec makes a model's window
known through the user's figure, `setContextWindowOverride` in
`e2e/harness/seed.ts`.

**Model lists, opt-in.** Every launch refreshes the model
list of each stored provider it can fetch
([`app-settings.md → Model fetching strategy`](./ui/screens/app-settings/app-settings.md#model-fetching-strategy)
says which it skips), and the fixture's provider is one, so it sends
one `GET …/models` at boot: to the mock
when a spec has pointed it there, otherwise to the closed loopback port
`createSeededUserDataDir` gives it in place of the dataset's endpoint
(the dev mock's port), so no spec's launch reaches a running
`pnpm mock`.
Until a spec opts in, the harness mock answers `GET …/models` and
`GET …/key` with `404`, so that refresh writes nothing.
`serveOpenRouterCatalog(models)` makes the first answer `200` in
OpenRouter's shape, `data[]` of `MockCatalogModel` (`id`,
`context_length`, `supported_parameters`), and the second `200`, both
with the mock's CORS headers: what an `openrouter` provider pointed at
the mock reads for its catalog, `Test` and the onboarding wizard's key
check. `serveModelCatalog(models)` serves the same list with no key
check, so `GET …/key` stays `404`: the list an OpenAI-compatible
provider reads, since the shape parses as an OpenAI-compatible list
too. Neither is pushed to `requests`, which holds chat calls. NanoGPT's
key check, `GET /personalized/v1/models`, stays `404` after either one,
so a `nanogpt` provider's `Test` fails at the mock until the harness
serves that route. Once a spec has opted in either way, a refresh of the
fixture's provider on the same mock lists the served models and drops
`seed/narrative`, with its flags, unless the served list holds it.

**A native provider's calls.** The onboarding wizard's native types
have no endpoint field, so their calls go to the wire table's base URL
(`PROVIDER_WIRE[type].baseUrl`), never to the mock. A spec redirects
them there: `routeProviderBaseToMock(app, baseUrl, llm.url)`
(`e2e/harness/native-route.ts`) registers a main-process
`webRequest.onBeforeRequest` listener, from the harness through
`app.app.evaluate`, that redirects every renderer request under that
base to the same path under the mock. It works in both launch modes, and
the function it returns removes the listener. Four limits follow:

- **One listener.** Electron keeps one `onBeforeRequest` listener per
  session, and main registers none today, so a spec's redirect replaces
  any other. A product listener added later would be replaced under test.
- **No Bearer.** A cross-origin redirect drops `Authorization: Bearer`
  (Fetch's redirect rule); `x-api-key` and a `?key=` query survive. The
  renderer sees `response.redirected` and a `null` origin, and the mock
  sees no Bearer, so a spec never asserts one there.
- **Not `route.fulfill`.** Playwright's fulfil answers `status 0` under
  any session `onHeadersReceived` listener, which main has for CORS and
  CSP ([the lesson](./implementation/lessons-learned/playwright-fulfill-status-zero-electron.md)).
- **Routed to the end.** The redirect lives until the app closes, so a
  native-route test goes last in its launch or gets a launch of its own:
  unrouting mid-launch lets the turn's background agent calls reach the
  real provider. The guard below is the one exception: it routes only
  the `.invalid` base, which can never reach a real server, and
  unroutes in a `finally`.

`onboarding.spec.ts` guards the redirect itself. In a serial block ahead
of its native case, a test routes `https://native-route.invalid/api/v1`
and shows a renderer request under it reaches the mock's catalog, key
check and both chat shapes; `.invalid` never resolves (RFC 2606), so a
broken redirect fails there, and the native case is skipped before any
request goes to the real base. A filtered run (`--grep`, `test.only`,
`--last-failed`) can drop that test, so the native case runs the same
check first whenever it hasn't passed in its worker. Any later spec that
drives a native type through `routeProviderBaseToMock` needs the same
check in front of it, filtered runs included, and a mutation run on the
helper keeps the `.invalid` base or runs with the network unreachable.

**Embeddings, opt-in.** Until a spec calls `serveEmbeddings({ dim })`,
the harness answers `POST …/embeddings` with `404`. From the call on, it
answers OpenAI's embeddings shape with the mock's CORS headers: one
`dim`-length vector per input, in input order, seeded from a hash of
the text, so one text always gets one vector and no vector is all
zeros. Each request's `model` and `input` go to `embeddingRequests`,
not `requests`. `failNextEmbeddings(status)` answers the next request
with `status` (`500` by default) after recording it. The AI SDK retries
a `5xx` on its own unless the call sets `maxRetries: 0`, so a spec that
must see the app fail arms a status no layer retries:
`provider-embedder.spec.ts` arms `400`. That spec adds an embedding
model to the fixture's provider (`addProviderEmbeddingModel` in
`e2e/harness/seed.ts`) and switches the hero story to it
(`setStoryProviderEmbedder`). A spec that doesn't switch its story so
embeds with the local model
([Embedder in E2E](#embedder-in-e2e)).

**Tool lanes.** A close's tool steps go to lanes of their own: a
non-streamed request carrying a non-empty `tools` list is keyed
`tools:` and its tool names, sorted and joined by `+`, before any
block match (`scripts/mock-llm/routing.ts`, shared with the dev mock
server). `setToolSteps(tools, steps)` scripts one: it replaces the
lane's queue, and each call the lane answers, across conversations,
takes the next step. Tasks sent one list share its lane, as a part's
five prose tasks do under `closeTools: 'shared'`, so
`setToolSteps(tools, steps, { task })` gives one of them a queue of its
own. A call's task is the one its latest `user` message opens by naming
(`# Your task: identity`), which holds in a conversation that carries
earlier tasks. A call whose task has a queue takes from that queue
alone, the empty step once it is spent; every other call takes from the
list's. A step is a `MockToolStep`
(`scripts/mock-llm/respond/wire.ts`): `text`, `reasoning`, `toolCalls`
of `{ name, args }` and `finishReason`, which defaults to `tool_calls`
with calls and `stop` without. A string `args` goes out verbatim, so a
spec can send a malformed call. A step can also be a function of the
call's `MockRequest`, since it can name only the placeholders its
prompt holds. A step that throws, or whose reply can't be serialized,
fails its call with a 400, so the step fails at once with no retry. The
400 carries a fixed text, not the error, since the app reads overflow
and capability keywords anywhere in a body. For a held call the error is
rethrown from the release or `close()`, after every held call is
answered. An unheld call's error is kept and rethrown from `close()`
too; with both pending, the one that came first is rethrown
(`e2e/harness/mock-llm.ts`). A `setStructured` value JSON can't hold
fails its call the same way. An empty queue answers the empty
step, `{}`: no calls, empty text and `stop`, which ends a task with no
writes, so a spec that scripts nothing writes nothing. Under
`closeConversation: 'single'` it also drops the conversation, so a queue
whose task the next one should follow ends on a step of text. The
reverse fails loudly: `close()` rejects, once it has answered every held
call, while a queue still holds steps, naming each by its lane, its task
if it has one, and how many it has left, since a spec scripted under a
stale tool list would otherwise close with no writes and pass. A held
call the app drops (a cancel, an interrupt or teardown) takes no step,
so a spec that
cancels a close, or leaves a scripted call held, sets
`{ mayEndEarly: true }`: the queue is left out of the report, as is any
queue whose task may stop before its last step. A scripted throw is
reported ahead of the unspent queues. A tool call's `MockRequest.agent`
is its lane key, which a spec builds with the harness's `toolLaneKey`,
and its `MockRequest.task` the task it names, `null` when it names none
and on every other call. `holdNextStructured`, `cutNextStructured` and
`overflowNextStructured` take a lane key, and answer whichever task
calls next on it: a held call takes its step at release, and a cut or an
overflow answers without taking one, leaving it for the next call.

Block-matching keys on the **auto** (prompt-injection) path the fixture
uses — the only path E2E relies on. A `force-on` (`Native`) profile
takes the native path instead: on the OpenAI-compatible family it
sends `response_format` of type `json_schema` with the schema on the
wire, whatever the model's `structuredOutput` capability reads. The
`structured-force-on` spec pins it on a model whose capability is
unknown; `lib/ai/request-shape.test.ts` pins it where the capability
reads `false`.

Only the LLM is mocked — the pipeline, transport, entry writes, and
delta log all run for real; the `turn` and `classifier` specs assert
their effects through the DB bridge.

### Real-provider checks

Four opt-in checks talk to a real OpenAI-compatible server instead, and
skip unless `SMOKE_LLM_URL` (its `/v1` URL) and `SMOKE_LLM_MODEL` (a
model it serves) are set. The
`classifier-real-provider.smoke.spec.ts` spec sends turns on the seeded
story, so a pass runs over the owed backlog before the first one and
another chains behind it, and checks the rows the passes write.

`pnpm probe:classifier` (`scripts/classifier-parse-probe.ts`) is no
test: it renders the real pass prompt from a branch of the dev slot's
database, opened read-only (`AVENTURAS_DB_PATH` picks another
database, `PROBE_BRANCH_ID` a branch other than `br_hero_main`), and
sends it `PROBE_RUNS` times, 20 by default, under a profile with no max
output unless `PROBE_MAX_OUTPUT` sets one, so a run can test what a
real profile sends. It prints each run's outcome with its parse and
provider retries, its first parse failure by field path and the
entries a reply that parsed dropped for not fitting, by list, its
happenings as the planner would anchor them (with a `temporal`, at a
source turn that resolves, or unanchored, with the distinct `temporal`
values), the keys whose closing quote the model dropped, whether the
reply needed jsonrepair past its code fence and, from a llama.cpp
server, its draft acceptance, prompt-cache reuse and speed, then the
first-attempt parse rate and the share of keys that slipped. A reply
the server stopped at its length limit that doesn't parse strictly is
refused, not repaired
([`generation-pipeline.md → Cut-off replies`](./generation-pipeline.md#cut-off-replies)):
its run prints the cut-off's cause and numbers, and the summary counts
it as cut off at length rather than as a failed run. `SMOKE_LLM_KEY`
sets the provider's API key, for a hosted server.

`PROBE_EVAL` (`all`, or window names) sends the classifier's
evaluation set instead: hand-written windows in
`scripts/classifier-eval/`, each built in memory and rendered as the
pass renders a branch, `PROBE_RUNS` times each, 5 by default. Each
window carries checks of the facts its prose should and shouldn't
yield, marked by whether a rule in the prompt asks for the fact or
only the window's author judges it, and every window also checks
that each ID a reply names is one the prompt listed or a handle the
reply declares, and that each happening description is told in the
third person, as a rule in the prompt asks: no "I", "me", "we", "you"
or their other forms outside double quotes, straight or curly, which
mark quoted speech, while a single quote reads as an apostrophe; the
probe prints each run's misses, then how often
each check held, and `PROBE_OUT`, a directory of its own for each
run, saves each window's prompt, its system and user halves apart,
and each reply, as the server sent it, with any separate reasoning,
and as the checks read it. A unit test proves
each check can hold and can fail.

A window's entries carry its lead's stamp, or none when it has no
lead, so it renders no lead mark, except the `switch` window's: its
lead changes partway, its first two turns stamped with the character
who was the lead then and its last two with the window's lead, so the
prompt marks both runs. Its checks ask that a fact from the earlier
turns go to the earlier lead and not to the window's, and that a fact
from the later turns go to the window's lead and not to the earlier
one
([`memory/classifier.md → What the classifier reads`](./memory/classifier.md#what-the-classifier-reads)).

The checks look for the facts a reply must hold and can't see one the
prose never had. `pnpm judge:classifier <out-dir> <run-dir>...`
(`scripts/classifier-judge-dump.ts`) turns eval runs saved with
`PROBE_OUT` into a faithfulness judge's input, in a new or empty
directory: each window's Known lists and turns, as the prompt the
runs answered showed them, each run's happenings and new characters
under a label drawn at random, and a key naming each label's run. A judge, a
model other than any it judges, then reads every description against
the turns by `scripts/classifier-eval/judge-brief.md`, which also says
how far its counts can be trusted.

`pnpm dataset:chapter` builds a played story to measure a chapter close
on, and is no test either: it rebuilds `dist`, compiles Electron and runs
`e2e/tests/dataset-chapter.build.spec.ts`, which skips unless
`DATASET_CHAPTER_OUT` (where the database goes), `SMOKE_LLM_URL` and
`SMOKE_LLM_MODEL` are set. It makes an adventure story through the
wizard from `scripts/dataset-chapter/`: _Treasure Island_'s first nine
chapters cut at paragraphs into an opening and replies, each reply
paired with a first-person action a model wrote once
(`pnpm dataset:actions`) and committed beside the text. The harness
mock streams each reply and serves the wizard, while the real server
serves the classifier and `lore-mgmt` profiles, so with piggyback off
every turn runs the per-turn classifier and the periodic pass on it,
with the real embedder. The drive resends a Send its owed pass refused
or a turn that failed, fails on a reply or action that commits
different from the dataset, and lowers the cadence to 1 before the last
turn so the watermark reaches the tail. It then asserts what a close
needs: an open region of 22k to 26k `content_tokens` ending on a reply,
the watermark at its tail, and a create delta behind every entry past
the opening. It copies the database, with no journal or WAL beside it, to
`DATASET_CHAPTER_OUT` and prints the branch, for `AVENTURAS_DB_PATH`,
`pnpm device:push-db` and `PROBE_BRANCH_ID`. The file stays out of git
([Fixture + seed contract](#fixture--seed-contract)), and a rebuild
writes different classifier rows; its story is checked in as text
instead, as [the dataset seed](#the-dataset-seed). The copy has every provider's API key
blanked, `SMOKE_LLM_KEY` included, and is vacuumed beside the target and
renamed into place only once no key's bytes remain, so a failed scrub
publishes nothing.

`pnpm probe:close` (`scripts/close-probe.ts`) is no test either: it runs
a whole chapter close as the app runs one, on a copy of a branch's
database, to tune a close's task prompts on a real model or to drive the
runner from `pnpm mock`. Each of its `PROBE_RUNS` runs, one by default,
copies the database with `VACUUM INTO` and opens the copy, so the source
is never written, and the probe prints the source's hash before and
after; `AVENTURAS_DB_PATH` and `PROBE_BRANCH_ID` pick them as for the
classifier's probe. On the copy it clears the story's `lore-mgmt` model
override, which would outrank the server it was given, and recovers what
the app's boot recovers: an unfinished run, such as a close cut off
midway, is reversed and printed, and one that does not recover is
refused by name. It refuses a branch that owes a classifier pass,
naming how many entries, since the close would run the pass first, then
opens the story and closes the chapter at `PROBE_END_ENTRY`, by default
the open region's latest `ai_reply`. `PROBE_OUT`, a directory that is
empty or new for each invocation (the probe refuses one holding files),
saves each run's tool steps, request and response, in a `run<k>/`
inside it, named by task, part and step (`identity-p1-s2.json`), a
retried attempt beside its step, a failed one with its request and its
error, every cause and code included, the report the close wrote and,
for a run that completed, the chapter's title and summary as
`chapter.json`, which `PROBE_REJUDGE` doesn't read.
The probe prints each task's steps, its calls with their results, and
its stops, each retried attempt with its task and part (its phase
outside a task) and the error's kind, for a failed run the phase it
failed in and the task it came after, and for a run that completed the
chapter's title and summary. After the runs it counts the completed
runs whose summary has a first- or second-person word outside quoted
speech, by the evaluation set's third-person rule above, and names
each one's words, since a summary is told in the third person
([`memory/chapter-close.md → Phase 2`](./memory/chapter-close.md#phase-2--chapter-metadata));
a failed run has no summary and isn't counted. Ctrl-C or SIGTERM removes the
copy and exits non-zero. `PROBE_STAND_IN=1` runs a stand-in task in
place of the close's shipped slots, a write landing a create and an
update in one group, so the mock can drive the whole runner: script its
`tools:read_row+stand_in_write` lane with one step calling
`stand_in_write` on `c1`, then the empty step. `PROBE_WINDOW=<tokens>`
sets the probe model's context window on the probe's own provider, as
App Settings' override does, so a close cuts the chapter into parts at
half of it, and the pre-send check reads the same figure. The probe
prints the part limit, and refuses a value that isn't a positive
integer.
A close's range embed loads the story's local embedder in the probe's
own process, through the main process's embedder service and
onnxruntime-node, from `PROBE_EMBEDDERS_DIR`, by default the
`embedders/` folder beside the database it copies: the dev slot's
`userData/embedders/`, or another slot's where `AVENTURAS_DB_PATH`
names that slot's database. An `AVENTURAS_DB_PATH` database with no
such folder beside it, as `pnpm dataset:chapter` writes one, falls back
to the dev slot's. The probe stands in for the preload's
embedder and raw-database bridges over its copy, and prints, from the embed
step's own log entry, its coverage (how many of the range's happenings
hold a current vector, out of all of them, whether this close embedded
them or an earlier sync did) and the clusters it found. A range of fewer than two
happenings has nothing to cluster: the step completes without embedding
or logging, and the probe prints that the range held fewer than two
happenings. A run that is not a stand-in refuses, naming each
folder it looked in, when none exists, before it opens a database.

`PROBE_OVERLAY=1` runs the probe on [the dataset seed](#the-dataset-seed)
with its overlay, applied to each run's copy after the boot's recovery
and before the classifier check. `PROBE_BRANCH_ID` then defaults to the
dataset branch, and another branch is refused, as is `PROBE_STAND_IN=1`
beside it, since the stand-in has no Threads task. Every run, overlay or
not, turns diagnostics and their debug level on, and unless it is a
stand-in run prints whether each of the close's seven tasks held. A
close that failed misses every task. A task with no start, no model
step, call or stop of its own, holds as `no-start`: Happenings when the
range embed finds no cluster, as on MiniLM. A task that started holds
when it ended on a reply with no tool call and no budget, window or
cut-off stop, and no step's reply reached the step output default
(16,384 tokens); Identity, Threads, Lore and Upkeep must also land at
least one write, while Happenings, Lifecycle and Awareness can be right
writing nothing, so their calls are reported, not required. A step cut
off at that bound, or stopped by a filter, whose one retry succeeds
still holds; a task whose retry is cut off too is stopped, and misses.
The output-bound clause judges each step by its final attempt, so a cut
attempt's output never counts toward it. It also prints each run's
cut-offs (task, step and output tokens; `cutOffs` in each tally of
`bar.json`), each step's `provider.input_ratio`, a cut attempt's output
tokens beside its retry, the run's input and output tokens over its
calls, the largest value the report recorded, measured before its bound,
and the report's size in bytes. The overlay adds the coverage counts:
Identity calls whose list on an overlay row at or over its cap reached
the cap check, landed or refused, and `merge_threads` calls, each with
its hits. After the runs it prints the bar: met when there are 8 runs of
10 in which every task held and each coverage count came up in 3 runs of
10, both scaled to `PROBE_RUNS`; inconclusive when enough runs held but
a count fell short; missed otherwise. It writes the verdict, each run's
tally and the overlay's capped lists that coverage counted by to
`bar.json` in `PROBE_OUT`, and exits non-zero unless the bar is met.
`PROBE_REJUDGE=<probe-out dir>` judges a saved overlay measure by the
bar as it stands, rebuilding each run's tally from its saved steps and
report with no model call. Coverage counts by the capped lists
`bar.json` recorded, or by today's overlay where it records none, and
the probe prints which. It needs the directory's `bar.json`, writes
`bar-rejudged.json` beside the runs, and never overwrites one.

`PROBE_BOUNDARY=1` runs the close's boundary call alone
([`memory/chapter-close.md → Phase 1`](./memory/chapter-close.md#phase-1--boundary-selection)),
`PROBE_RUNS` times, each on a fresh copy of the dataset branch with the
overlay applied, which reopens the seed's chapter: the call over the
open region's candidates at the story's threshold, as the phase makes
it, writing nothing and loading no embedder. `PROBE_OVERLAY=1`,
`PROBE_STAND_IN=1`, `PROBE_END_ENTRY` and `PROBE_REJUDGE` are refused
beside it, as is another branch. `PROBE_OUT` saves each call's request and response, a
same-prompt retry's included, as `boundary-c<n>.json` in the run's
folder. Each run prints its outcome (`picked`; `parse` or
`reply-cut-off`, an unusable reply that fell back to the latest
candidate; `failed`; `aborted`), the entry it ends on beside the latest
candidate, each with its position and the tokens through it, its
retries, its largest reply's output tokens, its wall time and its
tokens. After the runs it prints the verdict: held when 8 runs of 10
picked a candidate and none was cut off, scaled to `PROBE_RUNS`. It
writes the verdict and each attempt to `boundary.json` in `PROBE_OUT`,
and exits non-zero unless held.

## Selector strategy

Three tiers, cheapest and most stable first. Reach for a lower tier
only when the one above genuinely can't express the target.

### Tier 1 — assert in the database

The strongest assertion is not in the DOM. With `queryApp`
(`e2e/harness/db.ts`), which queries the running app's own connection
through the preload bridge, verify outcomes by query: did the turn
write an entry, did the delta log record the reverse, did the
classifier tag the entity, did the embedding pass populate `vec0`.
Far more stable than any selector, and it matches the taxonomy —
the DOM drives, the DB asserts.

### Tier 2 — role + accessible name, resolved through i18n

Drive the UI by ARIA role and accessible name. The app's a11y layer
already produces disambiguated, per-instance names —
`t('storyCard.open', { title })` renders as `aria-label="Open 'My
Story'"`, unique per row. React Native Web maps `accessibilityLabel`
to `aria-label` and `accessibilityRole` to `role`. **Resolve the same
i18n key the app uses** (via `e2e/harness/i18n.ts`), never a hardcoded
English string — copy churn and locale growth then propagate for
free, and a renamed key fails loudly. Note `locales/` uses plurals
(`entries_other`, `unsavedChanges_one`), so the harness boots real
i18next rather than reading JSON naively.

**An absence check under an open modal reads hidden nodes.** A Radix
modal hides everything behind it from the accessibility tree, so
`getByRole(…)` with `toHaveCount(0)` passes there whether the element is
mounted or not. Assert absence under a modal with
`includeHidden: true` (`reviewWindow.mounted`,
`world.collisionModeMounted`).

### Tier 3 — testID, only where roles can't reach

`testID` maps to `data-testid` and `dataSet={{ storyId }}` to
`data-story-id` (React Native Web, hyphenated). All `components/ui`
primitives spread `...props`, so both land without touching a
primitive. Add a `testID` only for these four cases:

| Case                       | Why role + name fails                      | Convention                                      |
| -------------------------- | ------------------------------------------ | ----------------------------------------------- |
| Repeated-row scope anchor  | Need "the control _inside_ row X"          | `testID="story-card"` + `dataSet={{ storyId }}` |
| No-role assertion target   | Display-only delta-log rows, meters        | `testID="delta-log-row"`                        |
| Non-unique icon-only label | e.g. a shared "Collision warning" label    | `testID="collision-warning"`                    |
| Virtualized list item      | Node may be unmounted; text selector fails | `testID` + programmatic scroll                  |

`testID`s are added **per flow, as E2E reaches them** — there is no
repo-wide retrofit. Virtualization is narrow: `@tanstack/react-virtual`
/ `FlatList` appear only in `searchable-overlay-list.tsx`, App
Settings' model list (`model-virtual-list.tsx`, above 100 rows), the
Close chapter modal (`close-chapter-modal-view.tsx`), the Memory
probe's score table
(`components/diagnostics/probe/sections/score-table.tsx`), whose rows
are found by role and `aria-rowindex`, and the Diagnostics Hub's row
list (`components/diagnostics/row-list.tsx`),
whose rows carry `testID="diagnostics-call-row"`,
`"diagnostics-log-row"`, `"diagnostics-delta-row"`,
`"diagnostics-turn-row"` and `"diagnostics-run-row"`.
The story list is fully in the DOM, and the single-document reader
holds its whole slice there
([`reader-composer.md → Loaded-set model`](./ui/screens/reader-composer/reader-composer.md#loaded-set-model)),
so text and role selectors are safe on both; a spec that reaches a row
outside the reader's slice jumps to it first.

## CI

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs four
jobs on every PR: `check` (lint, format, types, docs, migrations),
`unit` and `test` (the vitest `unit` and `storybook` projects, apart so
they don't compete for one runner's cores), and the packaged E2E.

`unit`, `test` and E2E run in shards (`--shard=N/total`), each on its
own runner, and each reports under one check, `Unit tests (vitest)`,
`Storybook tests (vitest + playwright)` and
`E2E (Playwright + Electron, packaged)`, which passes only when every
shard does; the shard count can change without the check's name
changing. Vitest splits `unit` and `test` in two each, evenly by file.
The stories are split because an unsharded run kept losing its browser
connection
([the lesson](./implementation/lessons-learned/storybook-load-flake-zero-failed-tests.md#since-december-2026-the-iframe-error-can-end-the-whole-run)),
and their shard 1 saves the Playwright browser cache on `main`.
Playwright splits its three by file, in name order, balanced on test
count rather than time. Each E2E shard:

1. `pnpm build:web` — export the web bundle.
2. `pnpm electron:compile` — compile the Electron main.
3. `pnpm exec electron-builder --linux --dir` — package unpacked,
   skipping AppImage/deb compression. Produces the asar, unpacked
   native modules, and `extraResources` migrations the tests need.
   The Electron binary and builder downloads are cached, keyed on the
   Electron and electron-builder versions.
4. `pnpm test:e2e:packaged --shard=N/3` (the `packaged` Playwright
   project) — the script asks for
   [virtual displays](#virtual-display) itself, so CI and local runs
   invoke the same command, and the runner's four cores give two
   [workers](#workers).

Each shard builds its own package rather than waiting on a build job:
that job would sit in front of every shard, and handing its package
over costs an upload and a download per shard. The embedder model
cache is restored per shard, keyed on the catalog; shard 1 saves both
caches on `main`.

No job runs `playwright install-deps`. The pinned `ubuntu-24.04` image
already carries every library Chromium and Electron load, and Xvfb, so
the step only added fonts, through an apt mirror that twice stalled for
7 to 9 minutes. The stories that measure whether text fits (the
Slider's and the model settings form's phone-width inputs) pass with
the image's default fonts. On a new image, check both again: a missing
library fails the launch loudly rather than the suite quietly, but a
wider default font fails only those stories.

## Known limitations and open questions

- **Embedder download flows** (curated and Hugging Face id) are
  manual-only — the origin-seam setup isn't worth the payoff (see
  [Embedder in E2E](#embedder-in-e2e)). File import is E2E-tested.
