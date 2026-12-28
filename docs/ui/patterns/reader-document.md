# Reader document pattern

The reader's narrative surface — entry list, entry-card chrome, and
everything that scrolls — is **one web document on every platform**.
Web and desktop render it directly in the page; native hosts the
same surface in a single `'use dom'` WebView. There are no per-entry
isolated renderers: rich entries render inside the document through
the shadow-root path exactly as they do on desktop
([`rich-entry-rendering.md`](./rich-entry-rendering.md) — detection,
rich sanitize, isolation — is consumed unchanged).

Used by:

- [`reader-composer.md`](../screens/reader-composer/reader-composer.md)
  — the only consumer. Screen chrome around the surface stays
  native; this doc owns the boundary.

Decision rationale and the retirement of the per-entry WebView
architecture: exploration record `2026-07-19-single-document-reader`
(explorations are disposable; this doc is canonical).

## Surface boundary

**Inside the document** — everything within the scrolling viewport:

- The entry list and every entry card in full: header, action
  cluster, reasoning region, content slot (plain and rich paths),
  world-time footer, inline edit mode, the streaming card.
- Scroll policy: the autoscroll state machine, near-bottom
  tracking, and the floating jump-to-bottom button. Scroll state
  never crosses the bridge at scroll frequency.
- Next-turn suggestion chips if they overlay the scroll viewport
  per the screen doc; the suggestion panel itself is composer
  chrome (native).

**Native chrome** — everything outside the scroll viewport:

- Screen shell: top bar (chapter navigation, time chip, status
  pill, actions menu), browse rail, composer + suggestion panel.
- All modals and sheets (rollback confirm, flip-era, regenerate
  confirmation, alert dialogs) and toasts. Entry actions inside the
  document **request**; native chrome **confirms and executes**.

## Entry list: fully rendered flow layout

The list is plain document flow — no JS virtualizer, and no engine
culling: every row in the slice is fully laid out. Real
heights are what keep open-at-bottom, prepend compensation, and
scrolling exact — validation retired `content-visibility` culling
because its placeholder estimates settle to real sizes as rows
first render, shifting content under the user's finger
(device-observed, worst on rich rows). One implementation serves
all platforms; the reader's `@tanstack/react-virtual` usage and
both `EntryWindow` branches are retired (the tanstack dependency
remains for non-reader surfaces; [`lists.md`](./lists.md) still
governs those).

Why not a JS virtualizer: its estimate corrections write scroll
position mid-gesture — imperceptible on wheel input, visible
stutter on touch flings (device-verified). The same rule governs
the whole surface: **no programmatic scroll write may land
mid-gesture.** Gesture state separates into two levels under one
shared scroll arbiter (`lib/reader-scroll/`):

- **Active contact** — touch contact (tracked by active touch count
  `touches.length > 0`, never a boolean cleared on the first lifted
  finger) or an active primary-button, non-touch scrollbar drag
  (ended by `scrollend`, `window` `pointerup`/`pointercancel`/
  `mouseup`, `window` `pointermove`/`mousemove` with `buttons === 0`,
  or `window` `blur`). Active contact beats **every** write, explicit
  jumps included.
- **Mid-gesture** — active contact _or_ non-programmatic scroll
  momentum (within `REST_MS` of the last non-programmatic `scroll`
  event). Every write the user didn't ask for waits for scroll rest
  (`!mid-gesture`): autoscroll chunk writes, stream-end settle,
  viewport-shrink and chapter-break re-pins, held above-viewport
  changes, and boundary extensions or trims.

Every reader-owned `scrollTop` write routes through one helper that
records its read-back `scrollTop` when the write moved the scroller;
a matching `scroll` echo (`< 1 px`) never counts as user movement
and never trips scroll momentum. One precedence order governs all
writers: **active contact > explicit jump > unsolicited
bottom-following (tail only, at rest) > anchor preservation >
background slice maintenance (at rest)**. The one exception to
waiting for scroll rest is an explicit jump (a chapter press or an
`entry` link), which halts the momentum of a touch fling or a
trackpad and lands at once while still waiting out active contact.

DOM residency is bounded by the
[loaded-set window's slice](../screens/reader-composer/reader-composer.md#loaded-set-model),
not the viewport: at most 50 entries, extended 25 at a time by
boundary auto-load in either direction — fired **only at scroll
rest** — and trimmed back at the far end, or replaced by a jump
([`reader-composer.md → Loaded-set model`](../screens/reader-composer/reader-composer.md#loaded-set-model)).
Windowing happens at the data layer, never in the scroll layer: the
host hands the document only the slice.
The boundary signal latches during the gesture and fires once scroll
events quiesce with no finger down, so the prepend and its
compensating scroll write never fight compositor-owned scrolling.
While older entries may exist above the slice (`hasOlder`), a
**boundary skeleton** permanently occupies the slot above its topmost
row — an indicator that mounted mid-scroll would itself shift
content — and unmounts, compensated, whenever nothing is left above the
slice, or in the jump's own write when its target is the branch's first
row. While the slice stops short of the tail (`hasNewer`), a
second permanently occupies the slot below its bottommost row.

**Anchor preservation is deterministic, not engine-delegated.**
Chrome's scroll anchoring does not fire for this tree (measured;
synthetic DOM anchors fine), so the scroller opts out via
`overflow-anchor: none` and one rule is the sole authority: each
commit, and again at scroll rest, the surface memoizes the content
offset of the topmost row in the viewport, and the next commit applies
that same row's offset delta to the scroll position — covering a
prepended block, a trimmed one, the boundary skeleton mounting or
unmounting, and a height change above the viewport (reasoning
expansion, footer re-wrap above the fold), alone or in one commit. The
rest record is for trims: the reader can scroll past many rows with no
commit, and a row memoized at the last commit may be one a trim
removes. A short frame-loop
hold absorbs late layout; split per-cause compensations are
forbidden (they fought each other — a hold target captured before
a sibling compensation re-asserted the stale position). A commit that
adds or removes rows above the viewport waits for scroll rest, and the
document keeps rendering the slice it has until then: on native its
rows arrive a bridge round trip after the request, by when a new fling
may have started. A jump's slice doesn't wait, since a jump halts
momentum. A width reflow takes the same anchor
([`reader-composer.md → Anchor preservation under shifts`](../screens/reader-composer/reader-composer.md#anchor-preservation-under-shifts)).
While a jump's landing runs it wins over the anchor rule
([`reader-composer.md → Loaded-set model`](../screens/reader-composer/reader-composer.md#loaded-set-model)),
and so does a bottom pin (open-at-bottom, the stream-end settle), which
places the reader by the bottom rather than by a row; the chapter-break
pin only re-pins a reader already at the bottom
([`reader-composer.md → Autoscroll`](../screens/reader-composer/reader-composer.md#autoscroll)).

Open-at-bottom is a document concern: land on the last entry
before first paint and re-assert per frame until layout settles —
late layout lands a one-shot write short of the true bottom. The
user's first gesture breaks the pin: a wheel, a touch drag, a
scrollbar press or an upward scroll key
([`reader-composer.md → Autoscroll`](../screens/reader-composer/reader-composer.md#autoscroll)).

**Live bottom geometry uses dual observers.** The scroller's flow
children sit inside a single static-positioned `flow-root` content
wrapper (not an `offsetParent`, so `offsetTop` math stays unchanged,
and no margin collapse across its boundary). `ResizeObserver` watches
both the scroller viewport and that content wrapper so
jump-to-bottom visibility and the pre-break content height stay live
across commit swaps, late layout (fonts, shadow-root images, metadata
wraps, disclosures), and viewport resizes — rather than reading
geometry only at scroll or React commit boundaries. Button-visibility
sync pauses while a running landing or bottom pin owns scroll and
flushes once it ends, preventing single-frame flicker.

## Native hosting

- One `'use dom'` component instance per reader screen,
  **long-lived within a branch**: entry updates and streaming
  arrive as prop updates into the mounted instance. Opening a
  different branch is a screen navigation — a fresh instance and
  boot, which is the correct treatment (the new branch lands at its
  own bottom). Within a branch the component is never remounted to
  force state — expo-dom reuses the WebView per source file and
  boot-racing prop emissions are silently lost (device-verified);
  the host bumps `syncNonce` instead.
- The document claims its viewport explicitly (`position: fixed;
inset: 0` root) — expo-dom's mount root is a flex container in
  which plain block elements collapse to zero width.
- The WebView's own scrolling is disabled; the document's scroller
  owns all scrolling.
- **Boot treatment:** first paint for a 50-entry window is
  ~500–700ms (dev). The host shows an explicit loading state
  (skeleton or spinner in the card region) until the readiness
  handshake completes and first rows have painted; the document
  stays hidden until then. A blank or top-anchored flash never
  shows.
- **Boot globals.** expo-dom hands the document its host OS and
  first props through a script that react-native-webview runs from
  `onPageStarted` on Android, which can land after the bundle has run.
  [`patches/expo.patch`](../../../patches/expo.patch) makes the
  document wait for that script; unpatched, the document never mounts
  and the veil never lifts
  ([lesson](../../implementation/lessons-learned/expo-dom-boot-script-races-the-bundle.md)).
- **Fonts:** the document loads the app's reading/UI/mono fonts
  from bundled assets so `--font-*` tokens resolve identically to
  desktop. Font delivery must satisfy the document CSP (below) —
  validation item.

## Bridge contract

Serializable props in (native → document):

- `rows` — the loaded window's slice (entries with metadata,
  unchanged): at most 50 rows, more only while a trim waits for scroll
  rest
  ([`reader-composer.md → Loaded-set model`](../screens/reader-composer/reader-composer.md#loaded-set-model)).
  Alongside it, `worldTimeDecorations` carries the
  host-formatted world-time labels, raw seconds, and the
  monotonicity-break marker (the preceding entry's label), keyed by
  entry id, for the slice's rows (calendar rendering and the
  monotonicity walk stay native). It is a side table rather than
  fields merged into `rows` so that re-walking the window doesn't
  hand the document fresh row objects and defeat per-row
  memoization, on web. On native every prop crosses as a fresh JSON
  copy, and callbacks get new proxies, so nothing here keeps its
  identity across the bridge
  ([lesson](../../implementation/lessons-learned/expo-dom-bridge-identity-and-rejections.md)).
  `worldTimeFrame` — the active calendar definition
  paired with the story's `worldTimeOrigin` — crosses as data too,
  seeding the in-document edit Dialog. The two travel as one
  memoized object so the seam sees a single stable identity rather
  than two nullables checked apart.
- `chapterBreaks` — the inline chapter breaks, keyed by end entry id:
  the number of the chapter that follows and the host-formatted time
  at close. A host-computed side table, for the same reason as
  `worldTimeDecorations`, holding only closed chapters whose end row
  is in the slice.
- `streaming` — the live stream row (`content`, `reasoning`,
  `phase`, and `tokens`, the reply and reasoning counted so far) or null, and null while the slice stops short of the tail.
  The stream buffer withholds partial tags but sets no time throttle,
  so on native each chunk is one prop emission, carrying the slice
  with it: what an open costs, where the whole window carried 14.2 MB
  at 60 chapters
  ([Slice 5.3's measure](../../implementation/milestones/05-chapters-chapter-close/slices/03-reader-chapters.md#android-measure)).
- `hasOlder` — rows may exist above the slice: in the window, or above
  it by window-size math (a full first window means maybe-more; any
  short load proves the branch top is in the window). Drives the top
  boundary skeleton and gates `onNearTop`.
- `hasNewer` — the slice stops short of the branch tail. Drives the
  bottom boundary skeleton, gates `onNearBottom`, keeps the
  jump-to-bottom button up, and turns off the bottom-anchored behaviors
  ([`reader-composer.md → Autoscroll`](../screens/reader-composer/reader-composer.md#autoscroll)).
- `sliceKey` — a counter that rises whenever the slice's bounds
  change. The imperative jumps name the one they expect (below).
- `editingRow` — the open editor's row (id and stored text) while it is
  in the window but not the slice, else absent, so the editor's dirty
  check and Save survive its row leaving the slice
  ([Edit mode](#edit-mode)).
- `branchKey` — branch identity. A change resets in-document edit
  state and re-lands the scroll at the bottom.
- `editGate`, `jumpButtonEnabled`,
  `probeActions` (whether a turn's rows show the probe action: the
  document can read neither of the two switches behind it),
  `systemFixLabel` (present only when the system entry has a
  kind-specific fix route), `cutOffFixLabel` (the `max-output` /
  `unknown` cut-off notice's fix label, `Fix profile` or `Fix story
override` by whether the story overrides narrative now, which the
  reader host always supplies; a `window` cut-off renders `Set window`
  instead), theme id, and the appearance the document can't read for
  itself, which the host reads subscribed, from `appSettingsStore` and
  `useDensity`, so a change re-emits without the document reopening:
  - `accentOverride`, a hex or `null` (`null`, not an absent key, says
    cleared in every emission), so the inner `ThemeProvider` applies
    derived `--selection-bg` and dark `--landed-tint-share`;
  - `density`, the host's resolved density (`compact`, `regular` or
    `comfortable`), never the stored setting: `'default'` would
    resolve against the WebView's own width and could disagree with
    the host;
  - `readerFontScale`, the stored step, which the document's
    `useReaderFontScaleRoot` writes as `--reader-font-scale`
    ([`typography.md → Scale cascade`](../foundations/typography.md#scale-cascade));
  - and other settings-derived values and flags.
- `uiLanguage` — the host's applied UI language (`appliedUiLanguage()`
  from `@/lib/i18n`), not the stored code, which shows only from the
  next start
  ([`app-settings.md → APP · Language`](../screens/app-settings/app-settings.md#app--language)).
  The document's own i18n instance starts at English on every boot, the
  first and each reload, and applies the prop before the surface's first
  render, since a string rendered first in English would stay English;
  the first-paint signal still fires only after the surface commits. The
  web and desktop reader renders inline on the app's instance, where the
  language is already applied.
- `syncNonce` — bumped by the host whenever it must force a full
  prop re-emission (see handshake).

Async function props out (document → native):

- Entry actions: edit commit, regenerate, branch, delete, flip era, the
  probe's (`onOpenProbe`),
  system-entry retry/dismiss/fix, a system entry's copy
  (`onCopySystemText`, which native writes to the clipboard and
  confirms, per
  [`entry-card.md → System entry`](./entry-card.md#system-entry)),
  the cut-off notice's profile fix (`onFixCutOff`), a `window` cut-off
  notice's window action (`onSetWindow`, passing the entry's
  `cutOff.modelRef` or `undefined` on pre-M7.1 entries), and world-time
  edits —
  `onEditWorldTime` carries the desktop/tablet Dialog's Save, and
  `onRequestEditWorldTime` asks native to present the phone Sheet.
  The document requests; native confirms (modals) and executes
  (action layer); results flow back as `rows` updates, with the
  decorations recomputed from them.
- `onNearTop({ sliceKey, keepId })` — extend the slice upward. The
  host takes the rows from the window, reading a page into it first
  above its oldest row, and in the same write trims the bottom back to 50. Fired only at scroll rest and only while `hasOlder` holds.
- `onNearBottom({ sliceKey, keepId })` — extend the slice downward,
  from the window, trimming the top back to 50. Fired only at scroll
  rest and only while `hasNewer` holds.
- `onTrim({ end, sliceKey, keepId })` — the slice holds more than 50
  rows: trim the named end, the one farther from the viewport. Fired at
  scroll rest once no landing, bottom pin or stream-end settle runs, so
  the trim's compensating write never runs beside theirs.
- Each request names the `sliceKey` the document measured on, and the
  host ignores one whose key isn't its current one: a jump or a trim
  moved the slice since, or the request crossed the bridge twice.
  `keepId` is the farthest row on the trimmed side within a
  viewport-height of the viewport, measured in the document since the
  host can't measure heights; a trim never removes it or the rows
  between it and the viewport, and trims nothing if it has left the
  window.
- `onJumpToBottom` — the document's Jump to bottom pressed while
  `hasNewer` holds: the host swaps the slice to the tail and calls
  `jumpToBottom` with the swap's key, as for the End key. At the tail
  the button scrolls in the document, with no round trip.
- `onReady` — the readiness handshake (below).
- `onFirstPaint` — once per boot, after the first non-empty rows
  paint (double-rAF); the host drops the loading veil on it.
- `onEntryLanded` — a jump's first landing frame has painted
  (double-rAF), or its target dropped; the host lifts its jump veil
  on it, or cancels one still waiting out its short delay.

Imperative native → document: `jumpToBottom` (End key, actions-menu
entry) and `jumpToEntry` (an `entry` link, a chapter popover row).
Carried via the DOM imperative handle, not a prop. Each names the
`sliceKey` it expects. `rows` and a jump cross apart, so the document
holds a jump until it has committed a slice at that key or past it
that holds the target
([`reader-composer.md → Where a jump lands`](../screens/reader-composer/reader-composer.md#loaded-set-model)).
At or past rather than equal, because a new turn or a trim can move
the slice again before the document commits the jump's. A wheel, touch drag,
scrollbar press or scroll key
drops it, and so does a `branchKey` change. A wheel that continues a
chain already running at the jump (a trackpad's momentum) doesn't:
the landing halts the chain, for up to about 3 s, past which the
chain is the user's own scrolling and the landing lets go. Wheel-chain
liveness is held by an event-loop quiescence timer (`100 ms`), not
wall-clock subtraction across a blocking commit, and re-armed for one
grace window when the landing starts — so a slice commit outlasting
`100 ms` still holds overflow hidden from frame 1 before queued
momentum wheels arrive. A wheel after a pause or in the other
direction is a new gesture and drops it. On its first landed write,
the landing locks the target's clamped viewport gap and settles once
the target's own content offset holds steady — never waiting on
total `scrollHeight`, so growth below the target (such as a streaming
reply) neither keeps the landing alive nor drags a clamped target
upward.

**Readiness handshake.** Prop emissions into a document that isn't
listening yet are lost. The document calls `onReady` once its
listener is live (first boot _and_ every reload); the host responds
by bumping `syncNonce`, forcing a fresh emission of current state.
Native never assumes delivery before the first `onReady`. A jump's
landing call waits in the host until the document has painted since
it last booted, and a reload loses a call already made, so the host
ends the jump's wait and lifts its veil if it shows. A waiting landing
moves the slice and names its key only when it's sent: the handshake's
reset to the tail would leave an earlier key naming a slice already
gone.

## Streaming

Stream chunks update the `streaming` prop through the existing
native buffer cadence. Inside the document, the streaming card and
commit swap follow
[`entry-card.md`](./entry-card.md#per-kind-structure) unchanged —
the committed entry replaces the streaming row in the same render,
and since plain and rich entries share the document pipeline, the
promote is structurally a no-op (no underlay state, no reframe).
Bottom-pinned autoscroll runs in-document and absorbs tail growth
synchronously.

## Edit mode

Inline, inside the document — exact web parity, one code path. The
draft lives in document state; commit/cancel cross the bridge with
the final text only. It lives at the surface's level, not in its row,
so it survives the row leaving the slice: `editingRow` carries the
row's stored text meanwhile, and the row shows its editor again when it
returns, without taking focus: only opening an editor focuses it, so
scrolling past an open one raises no keyboard
([`reader-composer.md → Inline edit session`](../screens/reader-composer/reader-composer.md#inline-edit-session)).

**Android IME inside a WebView is this pattern's top validation
item.** The designed fallback, if focus/keyboard handling fails on
device: entry editing hoists to a **native edit sheet** (native
Textarea over the reader, prefilled, commit routes through the same
action). The fallback changes edit-surface UX only — card chrome
and every other behavior stay in-document.

## Isolation and security

- The sanitize story is unchanged:
  [`rich-entry-rendering.md`](./rich-entry-rendering.md) — plain
  path (juice-inlined, DOMPurify allowlist) and rich path
  (stylesheet-preserving scrub) both run inside the document, with
  rich entries isolated in shadow roots.
- **Document CSP** (native, defense in depth behind the scrub):
  `default-src 'none'` shape — inline styles, `data:` images, and
  bundled fonts only. Dev builds exempt (Metro/HMR).
- **Navigation lock.** The document's own URL is always allowed —
  Android WebViews reload their document after surface loss, and
  blocking the recovery load freezes the surface (learned on the
  per-entry path). The own-URL latch only ever accepts a
  document-shaped URL (Metro in dev, bundled `file:`/`about:`
  otherwise): Android fires no request callback for the initial
  `loadUrl`, so an unguarded latch records the first foreign
  navigation as "own URL" and allows it (device-caught: a
  shadow-root PROBE anchor navigated the WebView). All foreign
  navigation is dropped.
- **Anchor policy: stripped at sanitize.** Entry HTML never
  carries a navigation vector — `href`, `target`,
  `action`/`formaction`, and `ping` are forbidden on both sanitize
  paths, so links render as plain text on every platform. The
  document's `composedPath` click interceptor and the navigation
  locks (this WebView lock on native; `will-navigate` +
  `setWindowOpenHandler: deny` in the Electron main process on
  desktop) stay as regression backstops behind the strip, not as
  the policy.

## Failure and recovery

A renderer kill now blanks the whole surface, not one card — the
recovery path is singular and must be boring:

1. expo-dom auto-reloads the WebView on render-process termination
   (upstream behavior).
2. The reloaded document re-runs and calls `onReady`.
3. The host resets the slice to the tail and bumps `syncNonce`; the
   document re-renders from current props and lands at the branch's
   bottom, not a slice's that stops short of it.

Cost: scroll position within the window is lost on recovery
(reload-to-bottom). Accepted for v1; revisit only if renderer kills
are observed outside memory-pressure extremes. Each recovery after a
paint logs `reader.document_reloaded`
([`observability.md → Subsystem emission inventory`](../../observability.md#subsystem-emission-inventory)).

## What this retired

Deleted with the validated host integration (2026-07-19):
`rich-entry-content.native.tsx`, `rich-entry-dom.tsx`,
`rich-entry-visibility.ts`, the boot-slot scheduler,
`entry-window.tsx` (both platform branches, replaced by the shared
flow list), the `/dev/reader-webview` spike, and all reader RNRH
usage with the `react-native-render-html` dependency. The audit
confirmed no Hermes code renders entry HTML, so the juice/cheerio
native sanitize path and its Metro cheerio pin went too —
`sanitize.native.ts` is now a passthrough resolution stub that
exists only so the `lib/markdown` root resolves on native (the
host route imports the stream buffer from it). The
[detection oracle](./rich-entry-rendering.md#detection-the-engine-is-the-oracle)'s
`@native-html/*` packages stay — they are the translatability
boundary, independent of the retired renderer.

## Validation record

Empirical pass completed 2026-07-19 on real Android hardware
(SM-F966B), seeded rich-heavy story (`/dev/reseed`), dev build plus
a release (`--variant release`) install:

1. **Inline edit + IME** — verified: focus, keyboard, cursor,
   selection, commit/cancel through the bridge to SQLite.
   **Go: no native-edit-sheet fallback.**
2. **Streaming** — verified on a live provider turn: in-document
   cadence, commit swap without reframe, autoscroll pin.
3. **Boot + loading treatment** — verified: veil-covered cold open
   lands at bottom; ~4s end-to-end warm dev boot; release boot
   from the embedded bundle.
4. **Anchor preservation** — the deterministic anchor rule holds
   for boundary loads (prepend + skeleton swap, leading row
   pixel-stable at the hard stop). The uncompensated
   [shift scenarios](../screens/reader-composer/reader-composer.md#anchor-preservation-under-shifts)
   (reasoning expansion, footer re-wrap above the fold) were
   observed acceptable without compensation; the topmost-in-viewport
   anchor extension stays parked unless they start to measure.
5. **Renderer-kill recovery** — verified: forced renderer crash
   auto-reloads through the handshake back to bottom.
6. **Security probes** — verified: seeded PROBE entries inert (no
   fetches, no navigation, no script execution); the anchor-tap
   escape found mid-validation drove the `composedPath()` +
   nav-lock-latch fixes now in the contract.
7. **Fonts** — verified in release with the CSP meta active: the
   reading serif and rich styling render in-document. Structural
   note: every font stack is system fonts — no `@font-face` ships,
   so `font-src` is never consulted.
8. **Memory (release build)** — app process 253–268 MB PSS plus
   WebView renderer 114–142 MB PSS (plain story at open → rich
   story with a boundary-load-grown window); ~370–410 MB combined
   vs ~610 MB in the dev build. Window growth cost ~9 MB per six
   boundary loads in the renderer.
9. **Accessibility** — with TalkBack bound, the full web document
   materializes in the accessibility tree (~600 nodes): narrative
   text in reading order, labeled entry controls, table content
   cell-by-cell. Gesture traversal walks chrome into the surface;
   explore-by-touch and double-tap activation work. Spoken output
   itself was not audited (needs ears on device).
10. **`expo export --platform android`** — verified: the DOM
    bundle ships in `www.bundle/` and the release build boots the
    reader from the exported bundle with no Metro.
