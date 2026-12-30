# Aventuras — tech stack

Living inventory of what's installed, what's decided, and what's parked.
Update entries as choices change; move items between sections as state shifts.

---

## Currently installed

Foundation layer:

- **Mobile:** Expo SDK 55 + Expo Router 55.x (SDK-aligned versioning; TypeScript)
- **Desktop:** Electron 41 wrapping the Expo Web export
  - Custom `app://` protocol for asset loading in packaged builds
  - `ready-to-show` pattern to avoid first-paint layout glitches
  - Dev-mode CDP on `:9222` (a worker dev slot's own port) so the Playwright MCP server can attach
- **Styling:** NativeWind v4 + Tailwind v3 + shadcn-style theme CSS variables (light + dark)
- **Components:** react-native-reusables in `components/ui/` — button, card, input, alert, dialog, text, icon
- **Storybook:** `@storybook/react-native-web-vite` framework + Vitest + Playwright story tests (20/20 passing)
- **Tooling:** ESLint 9 (flat) + Prettier + EditorConfig + lefthook pre-commit + `.nvmrc`
- **Docs lint:** remark + `remark-validate-links` + `remark-preset-lint-recommended` + `remark-lint-no-duplicate-headings` (run by lefthook on `docs/**`; manual via `pnpm lint:docs`)
- **CI:** GitHub Actions workflow (lint, format:check, typecheck, electron:compile, story tests)
- **MCP:** Playwright MCP (`electron-app`, attached to the dev app over CDP) + storybook-mcp wired in `.mcp.json`

---

## Decided

Items numbered in install order — each layer composes with the previous. State is mixed: items 1 (SQLite + Drizzle), 2 (Zustand), 4 (Zod), 5 (Vercel AI SDK — `ai` 7 with `@ai-sdk/anthropic`, `@ai-sdk/openai-compatible`, `@ai-sdk/openai`, `@ai-sdk/google` and `@openrouter/ai-sdk-provider`), and 11 (i18n) are installed in `package.json`; the rest are pending their first consumer.

### 1. SQLite + Drizzle ORM

Local data. All user config and data lives in SQLite. No env vars, no BaaS.

- `expo-sqlite` (+ `drizzle-orm/expo-sqlite`) on iOS / Android, with sqlite-vec via the bundled extension.
- Under Electron the database runs in the **main process** (Node's built-in `node:sqlite` + the sqlite-vec loadable extension), reached from the renderer through Drizzle's `sqlite-proxy` over IPC — expo-sqlite's web/WASM backend can't host sqlite-vec. One process per data directory: main takes Electron's single-instance lock, so a second launch focuses the running window instead of opening the same database beside it.
- `drizzle-orm` for TypeScript-first queries — schema as source of truth; types flow from schema definitions
- `drizzle-kit` for migrations generated from schema diffs

**Schema designed in full at [`docs/data-model.md`](./data-model.md).** Thirteen tables covering the narrative spine (stories, branches, story_entries, chapters), world-state (entities, lore, threads), the happenings fact-graph (happenings + involvements + awareness links), media (assets + entry_assets), and the append-only deltas log that powers rollback, branching, and CTRL-Z.

### 2. Zustand

In-memory domain + UI state. The loaded-story bundle (story + branches + current branch's entries / entities / lore / threads / happenings + links / chapters / entry_assets) lives here, mirrored from SQLite on load. SQLite remains the source of truth; Zustand is the in-memory view components read from.

**Loading:** `loadStory(storyId, branchId)` pulls everything in one drizzle query (a single SQLite transaction), hydrates the store. Fast on local disk.

**Mutations flow uniformly through store actions.** Each narrative-state change is a Zustand action that (a) writes the row to SQLite + appends its delta, (b) updates the in-memory tree. Both channels stay in sync because there's one path. The delta log is the reconciliation primitive — if drift ever happens, deltas are how we detect and repair.

**Store layout:**

- `useStoryStore` — the loaded story bundle + mutation actions
- Small per-feature stores for UI-only state (`useEditor`, `useNavigation`, `useToasts`, ...) — dirty flags, selection, drag gestures, toast queue
- No monolithic global store

**Middleware:** `persist` for UI preferences (last-open-tab, theme), `immer` for nested updates, `devtools` for time-travel debugging, `useShallow` selector to avoid re-render cascades when components pick multiple fields.

**Non-React access:** `useStoryStore.getState()` makes loaded data available to utility functions and delta handlers outside the React tree — no `queryClient.getQueryData()` dance.

### 3. react-hook-form

Standard form library:

- Uncontrolled inputs → minimal re-renders
- Paired with Zod (item 4) via `@hookform/resolvers/zod` for validation

Defer until the first real form exists; no reason to install speculatively.

### 4. Zod

Schema library; single source of truth for every data shape that crosses a boundary:

- **Form validation** — paired with react-hook-form (item 3); Zod schemas double as runtime validation AND TypeScript types (one definition, both uses)
- **LLM structured outputs** — same schemas render into the call's JSON contract, or go out as the provider-native response format when a profile asks for it (item 5), then validate the parsed result on the way back
- **Runtime validation at system boundaries** — SQLite row parsing, user-imported JSON (story export/import), external API responses
- Types flow automatically to TypeScript via `z.infer<typeof schema>` — one schema, every use

The virtue is that the classifier's output shape lives in exactly one file and drives prompting, parsing, validation, and typing.

### 5. Vercel AI SDK

Provider-agnostic LLM layer on the SDK's v7 line. Same shape as the v1 app — proven choice.

- **Seven provider types**, ported from the v1 app's provider code: `@ai-sdk/anthropic`, `@ai-sdk/openai` (the Responses API), `@ai-sdk/google`, `@openrouter/ai-sdk-provider`, and `@ai-sdk/openai-compatible` for NanoGPT, NVIDIA NIM and any OpenAI-compatible server. Each type's base URL, key placement and catalog path sit in one wire table in `lib/ai` that the catalog fetch, `Test` and the adapters all read
- **Per-type behaviour.** Ported from the v1 app: `<think>` tags extracted as reasoning on NIM and OpenAI-compatible, OpenRouter's attribution headers naming this app, and Google's safety settings at `BLOCK_NONE`. New here: OpenAI's Responses API called with `store: false`. A provider's `customHeaders` go out on every call it makes, over the app's fixed headers, so a header the user names wins ([`data-model.md → App settings storage`](./data-model.md#app-settings-storage))
- **Not ported:** the v1 app's response patch that writes zero usage into a reply that has none — a reply missing the usage an adapter requires fails the call instead of recording zeros — and its always-on JSON repair inside the model chain, which would close a cut reply before the cut check sees it. Repair runs once, after that check (item 7)
- **Structured output** renders the schema into the prompt by default on every type; a profile's `structuredOutput` can ask for the provider-native format instead ([`architecture.md → Structured output`](./architecture.md#structured-output--the-json-contract-is-not-pack-content))
- `streamText` for the narrative; native tool calling for a chapter close's agent steps
- **Desktop transport.** Provider calls run in the renderer, so Electron main answers CORS for them: its one `onHeadersReceived` listener, the one that sets the content security policy, deletes every CORS header a response carries, in any casing, and sets one set — allow-origin `*`, allow-headers `*, Authorization`, every response header exposed (a rate limit's `retry-after` stays readable), and a max-age. Replacing rather than filling in matters twice: a server that already sends allow-origin would otherwise send it doubled, which fails the browser's check, and a preflight that lists its allowed headers by name would refuse a user's custom header. Nothing the app sends carries credentials, so the wildcards hold. An `OPTIONS` response whose status is outside 2xx gets the status line `204 No Content`: a server or proxy that refuses preflights would otherwise fail every call that needs one, every chat `POST` among them, as a network error, where the real request now goes out and reports its own status. The app sends no `OPTIONS` itself, so only preflights change; a server that refuses the app's origin on every request reads as that request's `403` rather than a network error
- Providers, profiles and keys are app-level settings (`app_settings` in the data model); a story's override picks a provider's model for one slot. Keys persist in SQLite per the local data strategy

### 6. js-tiktoken

Token counting for the chapter-close threshold (default 24k per-story, configurable) and general context-budget accounting.

- Pure-JS, works on both RN-native (Expo) and RN-Web (Electron)
- Encoding `o200k_base` (`lib/tokens`) — tracks the modern vocabulary scale, and approximates all modern LLMs well enough for threshold detection
- The 2.2 MB rank table is a static import, so `countTokens` stays synchronous for the pure ranker; the encoder builds once, on first count
- Accepted drift: the 24k threshold is a heuristic, so a few percent variance between OpenAI and Claude/Gemini tokenizers is irrelevant

### 7. jsonrepair

Fallback JSON parsing for LLM outputs that don't quite validate.

- Pattern: `JSON.parse()` first; on fail, run through `jsonrepair` and re-parse; then zod-validate. A reply the server stopped at its length limit is never repaired: `jsonrepair` would close the cut into a valid shorter document ([`generation-pipeline.md → Cut-off replies`](./generation-pipeline.md#cut-off-replies))
- Handles common LLM mistakes — trailing commas, missing/extra quotes, unclosed strings, Python-style `True`/`None`
- One it can't place: a key that lost its closing quote. A model drops it about once per hundred keys on the dev model, as `"ref: "c2",`, `"severity: 1,` or `"placements: []",`, and jsonrepair either runs the key on to the next quote or fails the reply. Before jsonrepair, `parseStructured` gives the quote back on a line that opens on a key the schema declares, since models pretty-print a key per line; after it, and on strict JSON, it drops a colon left inside a key's quotes (`"role:"`) when the bare name is a schema key the object doesn't hold
- Tiny, ISC, actively maintained

### 8. Prompt templates + editor (LiquidJS + CodeMirror 6)

**Templating engine:** LiquidJS. Safe-by-default (no eval), readable syntax, familiar to anyone who's touched Shopify/Jekyll. Same reasoning as many AI platform template systems.

**Editor UI — per-platform by design, not parity:**

- **RN Web / Electron:** CodeMirror 6 with a Liquid language mode and autocomplete sourced from the variable set each prompt's context exposes
- **Expo native:** plain monospace `TextInput` — no syntax highlighting, no autocomplete

Mobile/touch UX doesn't serve prompt authoring well; tablets would benefit but don't earn the build complexity for v1. If demand arises later, a toggleable "advanced editor" mode backed by `react-native-webview` + CM6 can be added as an opt-in setting without disturbing the default.

**Packs** themselves (the set of templates + metadata + runtime variable definitions bundled into a campaign/system kit) are a separate concern — deferred until the first classifier/agent actually needs templates. The editor above is the UI layer; packs are the data layer it edits.

### 9. Markdown rendering + HTML sanitization

LLM replies arrive as markdown with inline HTML. Unified pipeline, one render tail everywhere.

```
markdown + inline HTML string
  → marked / markdown-it       (md → HTML)
  → juice                      (inline <style> blocks into element style attrs)
  → DOMPurify                  (tight allowlist sanitization; navigation
                                attributes — href, target, action — stripped)
  → sanitized HTML string
```

Every platform renders the sanitized HTML in a real DOM
(`dangerouslySetInnerHTML` on a themed container): directly in the
page on web/desktop, inside the
[reader document](./ui/patterns/reader-document.md) on native.
Entry links are policy-stripped — anchors render as plain text on
every path. Entries exceeding the plainly-translatable subset render
through the isolated rich path instead — see
[`ui/patterns/rich-entry-rendering.md`](./ui/patterns/rich-entry-rendering.md).

**Streaming rendering:** port the `htmlStreaming` pattern from the old app (`src/lib/utils/htmlStreaming.ts` / `htmlSanitize.ts`). Buffer mid-stream chunks until tag boundaries, sanitize the completed fragment, then append — prevents half-tags reaching either renderer.

### 10. Spellcheck + grammar (Harper, tiered)

Tiered assistance: heavy where authoring happens, free native elsewhere.

- **harper.js** (Rust/WASM, offline) on the **narrative response composer** only — the surface where the user is actively composing prose that goes to the AI. Full lint + suggestions UI. User-toggleable in settings for those who find it too opinionated on creative writing
- **Platform-native spellcheck** (`spellCheck={true}`) on all other multiline prose surfaces — entity descriptions, lore bodies, chapter title/summary overrides, etc. Free dotted-underline + system suggestions via iOS / Android / Electron-browser native behavior; no runtime cost
- **Spellcheck explicitly OFF** (`spellCheck={false}`) on code-like surfaces — Liquid prompt editor, template fields, slug/ID inputs — to avoid false positives on template syntax

Same surface scope as the old app (narrative composer was the only place it showed) — we explored expanding it but Harper's UI weight doesn't justify painting every multiline input with underlines and suggestion popovers. Native spellcheck is the right dose outside the composer.

**Install:** when the narrative composer is built. No speculative dependencies.

### 11. i18n (i18next + react-i18next)

UI-string translation: menus, buttons, labels, settings, error messages — everything in the app chrome. Distinct from LLM-generated-content translation (that's handled by the `translations` table, documented in `docs/data-model.md` and `docs/architecture.md`).

- `i18next` + `react-i18next` — industry standard, works uniformly across Expo, RN Web, Electron
- One JSON file per language and namespace under `locales/<lang>/`, named in kebab case (`story-settings.json` is the `storySettings` namespace; `common` for shared chrome, a namespace per feature area beside it), listed in `lib/ui-namespaces.ts`, which the E2E harness reads too, and registered in `lib/i18n/i18n.ts`, whose resource keys are the bundled languages. English is the only one shipped.
- The OS language is read through `expo-localization`'s `getLocales()` at the composition root, on Android and in the Electron renderer, and seeded once into App Settings · Language on first launch, English when the app doesn't bundle it; the user changes it there ([`app-settings.md → APP · Language`](./ui/screens/app-settings/app-settings.md#app--language)). Electron main keeps its own string tables under `electron/` for the packaged menu, the text right-click menu and the failed-boot dialog, since its compile unit can't reach `locales/`, and reads the stored code once the database opens, or `app.getPreferredSystemLanguages()` while no row exists.
- Applying a language sets i18next's and, on web and desktop, the page's `lang`. Components call the imported `t()`, so nothing re-renders on a language change: a change made in App Settings shows at the next start, and onboarding shows a pick at once through `rebuildInUiLanguage` (`@/lib/i18n`), which applies the language and remounts the tree inside the root layout's appearance providers, so theme and density stay mounted ([`onboarding.md → Step 1 — App basics`](./ui/screens/onboarding/onboarding.md#step-1--app-basics)).
- **Install day-one** — every UI component uses translated strings from the start; retrofitting hardcoded strings later is the kind of tax we want to avoid

### 12. TanStack Query (React Query)

Adopted off-label, as a cache for values computed from SQLite that no Zustand store holds: the per-branch token series, the entry index, row signals, chapter time ranges and numbers, and History's reads of the diff cache. Zustand stays the loaded-data store (item 2).

- `createQueryClient` (`lib/cache/query-client.ts`) sets the defaults for local reads: never stale, no automatic refetch, no retry, network mode `always` so a read doesn't pause on the window's `offline` event, and a 30 s gc
- History's diff queries (`['diff', branchId, deltaId]`, `components/history/use-diff-outcomes.ts`) set `gcTime: 0`: the diff cache retains their entries, and a query that outlived its tab would miss the eviction that invalidates it
- Not a network cache: external calls (LLM, image generation, TTS) are one-shot operations that persist artifacts, and the Vercel AI SDK's own hooks handle streaming state

---

## Deferred

Items considered and parked. Revisit when a specific need arises.

### Cross-device sync via Google Drive

Optional feature: sync a user's stories + assets to their own Google Drive via the Drive REST API (BYO-OAuth, no server we operate). Matches the local ethos — user owns their data on their own cloud storage.

**Architectural fit is good:** the delta log is inherently sync-friendly. Deltas are UUID-identified, append-only, and already represent any narrative state change. Assets are content-addressed by sha256, so binary sync can dedupe naturally.

**Conflict handling hook:** if two devices both write after the last sync, the divergence maps cleanly to our branching mechanic — treat each device's post-sync work as a branch from the last common point, let the user merge or keep both.

Status: unexplored. Revisit post-MVP once the core writing loop is solid.

### Pre-launch polish

- App icon + splash screen (replace Expo placeholders)
- Custom fonts via `expo-font`
- Error tracking (Sentry or similar)
- Chromatic tokens for visual regression (addon is already installed)
- Dependabot / Renovate for auto-dep-updates
- `SECURITY.md` and PR templates for when the repo goes public

---

## Known issues and pins

- **`lucide-react-native` pinned to `^0.577.0`** because v1.x shipped a broken `./context.js` export. Revisit when v1 lands a fix — we only use named icon imports, so a re-bump should be safe.
- **ESLint pinned to `^9.x`** because `eslint-plugin-react` (transitive via `eslint-config-expo`) doesn't yet support ESLint 10's new rule-context API. Revisit after eslint-plugin-react publishes compat.
- **Vite deprecation warning** on `esbuild` / `esbuildOptions` fields in `.storybook/main.ts` — Vite 8 renamed these. Cosmetic; will update when the Storybook preset catches up.
- **`vite-tsconfig-paths` deprecation notice** from Vitest — Vite 8 now resolves tsconfig paths natively. Something in Storybook's chain still pulls the old plugin; harmless until it goes away upstream.
- **README** is still the Expo default template copy. Low priority until there's actually a product to describe.
