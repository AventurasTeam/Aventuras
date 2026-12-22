# Slice 7.2 — Provider catalogs, detection and desktop CORS

## Metadata

- **Milestone:** [Milestone 7 — Providers, App Settings and onboarding](../milestone.md)
- **Depends on:** none. Paired with
  [Slice 7.3](./03-settings-write-layer.md) with no edge: whichever of the
  two lands second makes `normalizeModelCatalog` detected-only, moves the
  launch and manual refresh onto C2's guarded catalog-store writer in the
  same change, and sends custom headers on the catalog and `Test` calls
  ([dependency graph](../milestone.md#dependency-graph)).
- **Blocks:** [Slice 7.4](./04-app-settings-shell-session.md) (the add
  step's type list and `Test`), [Slice 7.6](./06-provider-adapters.md)
  (the wire table's base URLs), [Slice 7.13](./13-onboarding-banners.md)
  (Step 3's fetch and `testProvider`).
- **Contracts:** provides
  [C1](../milestone.md#c1--the-wire-table-model-lists-and-test). Consumes
  [C2](../milestone.md#c2--settings-writes): `registerProviderSecrets`,
  which this slice adds if it lands before 7.3, and, where 7.3 has
  landed, the catalog-store writer and `customHeaders`. Follows
  [C11](../milestone.md#c11--shared-files): this slice owns
  `lib/ai/catalog.ts` (7.3 edits it only if it lands second, for the
  meet) and the `onHeadersReceived` listener in `electron/main.ts`. It
  shares `lib/diagnostics/sinks/http-redaction.ts` with 7.3 and 7.6,
  `components/compounds/provider-setup-form.tsx` with 7.3, 7.4 and 7.11,
  and `lib/boot/bootstrap.ts` with 7.3, 7.4, 7.7, 7.10 and 7.12; the
  second to land rebases. C11 also names this slice on
  `lib/ai/transport/fetch.ts`, which nothing here needs to edit. Follows
  [C12](../milestone.md#c12--canon-and-flips).
- **Gated by C12:** the reads R16 adds wait for the canon batch:
  OpenRouter's `context_length` and flags, Google's `inputTokenLimit` and
  `thinking`, NanoGPT's `?detailed=true` window and flags, Anthropic's
  thinking and structured-output flags, and NIM's exclude patterns by
  whole name part. Startable now, by C12's list: the wire table, the
  fetchers for the sources canon already names (the routes and auth,
  Anthropic's `max_input_tokens`, today's window and tool reads), the
  CORS proof (which builds the listener it proves), the refresh, the
  mock's catalog route, the secret registration and `Test`'s key-check
  routes.
- **Shares files with Milestone 7c, unordered
  ([Milestone 7c → C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)).**
  With
  [Slice 7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md):
  `e2e/harness/mock-llm.ts`, where this slice adds the catalog opt-in
  and 7c.5 queues tool-step replies per task, and `e2e/harness/seed.ts`,
  where each adds its own helpers. With
  [Slice 7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md):
  `lib/ai/index.ts`, append-only. The second to land keeps the other's
  lines (criterion 29).
- **Size:** 14 tasks, 15 if it lands second to 7.3.

## Goal

Every provider type lists its models and passes `Test` on every
platform, NVIDIA NIM on desktop included, and detection fills the
capability flags the badges read. This slice delivers the wire table for
the seven types, a catalog fetch per type with a 30 s bound,
`testProvider`, `BUILT_PROVIDER_TYPES`, the staggered refresh at launch,
the redaction of a key the fetch was handed but never stored, and
Electron main replacing the CORS headers on every response, so a server
that sends none, or allows too few, can be called from the desktop app.

## Background

`fetchModelCatalog` speaks one wire today: `GET {endpoint}/models` with a
Bearer key, parsing `{ data: [{ id }] }` (`lib/ai/catalog.ts:81-117`), so
six of the seven types can't list models, and only the interim form calls
it. The v1 app's `config.ts` and `modelFetcher.ts` hold each type's base
URL, auth and catalog quirks; this slice ports them and adds the window
and flag fields master never read. The cache keeps today's spread of
stored flags until this slice and 7.3 meet, when it becomes detected-only
and a user's choice lives only in C2's overrides. The desktop renderer
calls providers cross-origin from `http://localhost` in dev and
`app://bundle` packaged (`electron/main.ts:266-274`), and Electron main
adds nothing but a content security policy to responses (`:121-127`):
a server that sends no CORS headers, NIM among them, can't be called
from the desktop app, and one that lists the headers it allows by name,
OpenRouter among them, refuses a custom header.

## Required reading

- [milestone.md → Narrative / overview](../milestone.md#narrative--overview)
- [milestone.md → C1 — The wire table, model lists and Test](../milestone.md#c1--the-wire-table-model-lists-and-test),
  whole
- [milestone.md → C2 — Settings writes](../milestone.md#c2--settings-writes):
  "Save outcomes", "Storing a fetched list, or a probed dimension",
  "Redaction" and "`customHeaders`' shape"
- [milestone.md → C10 — Provider defaults](../milestone.md#c10--provider-defaults):
  "An empty model list is unknown, not wrong", for what `cachedAt` marks
- [milestone.md → C11 — Shared files](../milestone.md#c11--shared-files)
  and [C12 — Canon and flips](../milestone.md#c12--canon-and-flips)
- [milestone.md → Open questions](../milestone.md#open-questions): R1,
  R7, R9, R16 and R19, and the facts 7.2's first task settles
- [architecture.md → Detection](../../../../architecture.md#detection)
  and [The window figure](../../../../architecture.md#the-window-figure)
- [data-model.md → App settings storage](../../../../data-model.md#app-settings-storage)
  (`cachedModels`, `cachedAt`, the capability fields)
- [app-settings.md → Provider list](../../../../ui/screens/app-settings/app-settings.md#provider-list)
  (what `Test` hits) and
  [Model fetching strategy](../../../../ui/screens/app-settings/app-settings.md#model-fetching-strategy)
- [onboarding.md → Native (OpenRouter / NanoGPT / NVIDIA NIM)](../../../../ui/screens/onboarding/onboarding.md#native-openrouter--nanogpt--nvidia-nim)
  (`Test` hits `/models` "or equivalent auth endpoint"; the 30 s fetch)
- [observability.md → Privacy](../../../../observability.md#privacy),
  [`httpCallSink`](../../../../observability.md#httpcallsink) and
  [Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory)
- [testing.md → Launch modes](../../../../testing.md#launch-modes) and
  [Mock LLM](../../../../testing.md#mock-llm)
- [Hermes lacks some recent builtins](../../../lessons-learned/hermes-missing-builtins.md#hermes-lacks-some-recent-builtins)
  (no `AbortSignal.timeout` or `.any`: `lib/abort.ts`'s `boundedSignal`
  composes the bound by hand)
- [code-conventions.md → Module structure](../../../../code-conventions.md#module-structure)
  and [Action layer](../../../../code-conventions.md#action-layer)
- The v1 code being ported:
  `git show origin/master:src/lib/services/ai/sdk/providers/config.ts`
  and `…/sdk/providers/modelFetcher.ts` (and
  `src/lib/utils/dedupeTextModels.ts`)

## Scope: in

### First task: the desktop CORS proof (C1, R7)

- **The listener.** The one `onHeadersReceived` listener that sets the
  content security policy (`electron/main.ts:121-127`) also replaces the
  CORS headers, on every response. A second listener would replace the
  first, so there is one. The header logic moves into a pure module
  beside `main.ts` (`electron/response-headers.ts`, unit-tested in the
  `unit` project as `electron/bundle-path.ts` is). On every response it:
  - deletes each header whose name, lowercased, starts with
    `access-control-`, whatever casing the server sent. The listener
    spreads the server's headers in their own casing, Anthropic and both
    mocks (`scripts/mock-llm/respond/wire.ts:26-30`) send an allow-origin,
    and a doubled one fails the browser's check;
  - then sets one set:
    - `Access-Control-Allow-Origin: *`
    - `Access-Control-Allow-Headers: *, Authorization`. The listener sees
      no request headers, so it can't echo them; `*` covers custom header
      names and `Authorization` has to be named beside it.
    - `Access-Control-Expose-Headers: *`, so a rate limit's `retry-after`
      stays readable.
    - `Access-Control-Max-Age: 7200`, so a turn doesn't wait on a
      preflight per call. Anthropic sends the same figure.
  - keeps every other header as the server sent it.

  Why replace rather than fill gaps: OpenRouter's preflight lists the
  headers it allows by name (curl, 2026-12-02: 37 names, no custom one),
  so filling in only where a server sends none would refuse a user's
  custom header (C1). Nothing in the
  app sends credentials, so the wildcards hold, and a server's
  `Access-Control-Allow-Credentials` (Anthropic sends `true`) goes with
  the rest. Every provider call is GET or POST, both CORS-safelisted
  methods, and no app code sends another (grep for a `PUT`, `DELETE`,
  `PATCH` or `HEAD` method, 2026-12-02), so no allow-methods header is
  set and a server's goes. The policy header is set on every response,
  as today.

- **The status line** (amended at planning, 2026-12-04: the preflight
  status line in [Implementation notes](#implementation-notes)). The
  listener rewrites the status line of every `OPTIONS` response whose
  status is outside 2xx to `HTTP/1.1 204 No Content`, in both modes,
  with unit cases. NIM answers its preflight `200` (curl, origin
  `app://bundle`, 2026-12-02), but a server or proxy that rejects
  `OPTIONS` fails every preflighted call without the rewrite, every
  chat `POST` among them: the planning probe's LAN gateway answers any
  `OPTIONS` with `400`. The app sends no `OPTIONS` of its own.

- **The proof.** Before any other task, in the dev app (`pnpm desktop`,
  origin `http://localhost:8081`) and in the packaged one (`app://bundle`,
  `pnpm build:desktop:linux`), with the developer's NIM and Anthropic
  keys, never committed:
  - NIM: `GET /v1/models` with a Bearer key and a streamed
    `POST /v1/chat/completions`, each sent with `Authorization` so a
    preflight runs. The interim form, as an OpenAI-compatible provider
    pointed at `https://integrate.api.nvidia.com/v1`, sends both: its
    model fetch and a turn.
  - Anthropic: `GET /v1/models` and `POST /v1/messages` with `x-api-key`,
    `anthropic-version` and the browser-access header, as renderer fetches
    (DevTools in dev; in the packaged app, a launch driven through the E2E
    harness's launcher with a page evaluate). The check is that the call
    succeeds with the server's own CORS headers replaced, not doubled.
  - OpenRouter: `GET https://openrouter.ai/api/v1/models` as a renderer
    fetch, the same two ways, carrying a custom header
    (`X-Aventuras-Probe`) and an `Authorization` Bearer, so the preflight
    names both. Its catalog answers without a valid key. The check is
    that the preflight passes and the list reads.
  - The mock: `pnpm test:e2e` and `pnpm test:e2e:packaged` pass with the
    listener in place.
  - Exposure: a response header outside the CORS-safelisted set reads
    non-null from JS on a NIM response (NIM sends `x-request-id`).

- **The LAN check.** In the packaged app, `Fetch models` against a plain
  `http://` OpenAI-compatible server on another machine's LAN address
  (not loopback). Header injection may not fix this one: a secure origin
  calling plain HTTP can be refused as mixed content or by Chromium's
  local-network rules. Record whether it works, and if not, how it
  fails, naming any change Electron main could make.

- **Outcomes.** The results go in Implementation notes, which is where
  the milestone's Definition of done looks for them. **If the CORS proof
  or the LAN check fails, 7.2 stops and reports to the developer before
  the listener lands, and the milestone reopens** (C1: provider calls
  would move into Electron main, which changes C5).

### The wire table and `BUILT_PROVIDER_TYPES` (C1, R1)

- **The table.** `lib/ai/provider-wire.ts` (C1) holds one row per schema
  type, typed so a missing row fails typecheck
  (`satisfies Record<ProviderInstance['type'], …>` over
  `app-settings-schema.ts:53-61`). Base URLs from master's `config.ts`,
  and its SDK defaults where master left them empty; auth and routes from
  master's `modelFetcher.ts`:

  | Type                | Base URL                                           | The key                                                                                                                      | Catalog                                                                               | `Test`'s key check                                                                                                |
  | ------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
  | `anthropic`         | `https://api.anthropic.com/v1`                     | header `x-api-key`, with `anthropic-version: 2023-06-01`, and the browser-access header when the host is `api.anthropic.com` | `GET /models?limit=1000`, paged by `after_id` (the page's `last_id`) while `has_more` | the catalog (401 on a bad key)                                                                                    |
  | `openai`            | `https://api.openai.com/v1`                        | Bearer                                                                                                                       | `GET /models`                                                                         | the catalog (401)                                                                                                 |
  | `google`            | `https://generativelanguage.googleapis.com/v1beta` | query parameter `key`                                                                                                        | `GET /models?pageSize=1000`, paged by `pageToken`                                     | the catalog (400 naming `API_KEY_INVALID`; 403 without a key)                                                     |
  | `openrouter`        | `https://openrouter.ai/api/v1`                     | Bearer                                                                                                                       | `GET /models`, sent without the key, as master does                                   | `GET /key` (401)                                                                                                  |
  | `nanogpt`           | `https://nano-gpt.com/api/v1`                      | Bearer                                                                                                                       | `GET /models?detailed=true`                                                           | `GET` the base with its final `/v1`, `/subscription/v1` or `/paid/v1` replaced by `/personalized/v1/models` (401) |
  | `nvidia-nim`        | `https://integrate.api.nvidia.com/v1`              | Bearer                                                                                                                       | `GET /models`                                                                         | `POST /chat/completions` naming a listed model with no messages (403 on a bad key)                                |
  | `openai-compatible` | none: the endpoint is required                     | Bearer, only when a key is set                                                                                               | `GET /models`                                                                         | the catalog                                                                                                       |

  The statuses were checked with curl and a bad key on 2026-12-02. The
  catalogs of OpenRouter, NanoGPT and NIM answer a bad key or none with
  `200` (NanoGPT's docs: "Invalid or missing API keys still return a list
  of models"), so `Test` can't use them to check the key, which is why
  those three rows carry a route of their own (C1). Canon allows it:
  `Test` hits `/models` "or equivalent auth endpoint".

- **The base.** A provider's endpoint, normalized as canon's
  `(endpoint ?? '').trim().replace(/\/+$/, '')`, replaces the row's base
  when non-empty. A native type with no endpoint uses its row.
  OpenAI-compatible with none throws, as today. `stub` has no catalog and
  throws a clear error. Once 7.3 has landed too, the normalizing is 7.3's
  `normalizeEndpoint` (the meet, below).

- **The browser-access header** is the wire table's, for the catalog and
  `Test`. `lib/ai/providers.ts` keeps its own copy (`:12-24`) until 7.6
  rewrites the adapter switch over the table: C11 gives that file to 7.1
  and then 7.6.

- **`BUILT_PROVIDER_TYPES`** in the same module holds `anthropic` and
  `openai-compatible`, the types `createProviderModel` builds today
  (`lib/ai/providers.ts:31-86`). 7.6 widens it to seven.

- The table, the list and a base-URL resolver are exported from the
  `lib/ai` barrel. 7.6's adapters read the base URLs from it (C1).

### The catalog fetch (C1)

- **Shape.** `fetchModelCatalog(provider, opts?: { fetchImpl?, signal? })`
  keeps its return, `Promise<CatalogEntry[]>`. It takes a provider value,
  never an id, and reads nothing from the store, so onboarding and the add
  step fetch before anything is written (R6, R4). Every request goes
  through `createFetchWithCapture` with `source: provider:<id>`, as today.

- **The bound.** One 30 s bound over every request of the fetch, pages
  included, built with `boundedSignal(opts.signal, 30_000)` from
  `lib/abort.ts` and disposed when the fetch settles. No
  `AbortSignal.timeout` or `.any` (Hermes).

- **Failures.** A typed `CatalogFetchError` with a `kind` and, where there
  is one, the `status`:
  - `auth`: 401 or 403, and Google's 400 whose body names `API_KEY_INVALID`;
  - `timeout`: the bound expired;
  - `network`: the fetch rejected, a refused cross-origin check included;
  - `http`: any other non-2xx, or a 2xx whose body isn't the type's
    catalog shape, which includes a page that has rows and reads none
    of them (amended at the slice review, 2026-12-04:
    [Decisions settled at the slice review](#decisions-settled-at-the-slice-review)).

  A caller's abort rejects with the abort, not a `CatalogFetchError`. No
  message or field holds the request URL, since Google's carries the key.

- **Rows.** Ids are trimmed, empty ones dropped, and duplicates folded
  first-wins with a later duplicate's flags filling the gaps, as master's
  `dedupeTextModels` does. A window is kept only as a positive safe
  integer (today's `asWindow`), a flag only as a boolean. An entry whose
  id matches `/embed/i` carries `embedding: true`: no catalog publishes
  the flag, so the id pattern alone fills it (C1). Paging stops on a
  repeated cursor. A row reads when it is an object whose id, trimmed,
  isn't empty. NIM's and Google's filters drop rows that read, so a
  page they empty is an empty page, as is a page with no rows; a page
  with rows and none read is `http`, and on a paged catalog it fails
  the whole fetch.

- **Per type.** Reads marked R16 wait for the canon batch (Metadata):

  | Type                          | Rows                                                                        | Window                  | Flags                                                                                                                                                          | Filter                                                                                                                                                   |
  | ----------------------------- | --------------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `anthropic`                   | `data[]`                                                                    | `max_input_tokens`      | `reasoning` from `capabilities.thinking.supported` and `structuredOutput` from `capabilities.structured_outputs.supported`; `capabilities` may be `null` (R16) | none                                                                                                                                                     |
  | `google`                      | `models[]`, the id being `name` less `models/`                              | `inputTokenLimit` (R16) | `reasoning` from `thinking` (R16)                                                                                                                              | keeps a row whose `supportedGenerationMethods` is absent or holds `generateContent`; drops an id holding `-image` or `nano-banana`, as master, or `-tts` |
  | `openrouter`                  | `data[]`                                                                    | `context_length` (R16)  | from `supported_parameters`: `tools` gives `toolCalling` (today's read), `reasoning` and `structured_outputs` the other two (R16)                              | none                                                                                                                                                     |
  | `nanogpt`                     | `data[]`                                                                    | `context_length` (R16)  | `capabilities.tool_calling`, `capabilities.reasoning` and `capabilities.structured_output` (R16)                                                               | none                                                                                                                                                     |
  | `nvidia-nim`                  | `data[]`                                                                    | today's window read     | today's tool read                                                                                                                                              | the exclude patterns by whole name part, below (R16)                                                                                                     |
  | `openai`, `openai-compatible` | `data[]`; for OpenAI-compatible also a bare array of `{ id }` or `{ name }` | today's window read     | today's tool read                                                                                                                                              | none                                                                                                                                                     |

  Today's window read is `readContextWindow` (`max_model_len`, then
  `meta.n_ctx`) and today's tool read is `readToolCalling`
  (`supported_parameters`, then `capabilities.function_calling`), both at
  `catalog.ts:35-57`, applied per row as now. Only OpenRouter's and
  NanoGPT's fetchers read `context_length`, hosted catalogs where it is
  the served limit: local servers use that field for the trained maximum
  ([Detection](../../../../architecture.md#detection)). Anthropic's flags
  were read off its List Models reference (2026-12-02), where each
  capability is an object holding a `supported` boolean. NanoGPT's come
  from its `?detailed=true` catalog (curl, 2026-12-02: 604 entries,
  `context_length` an integer on 600 and `null` on 4,
  `capabilities.tool_calling` a boolean on all).

- **NIM's exclude patterns (C1, R16).** Master's `NIM_EXCLUDE_PATTERNS`
  match as substrings, so `med` drops any id holding `medium`. Here they
  match whole name parts:
  - An id's parts are its lowercased pieces between characters that are
    neither a letter nor a digit (`/`, `-`, `_`, `.`, `:`), each with a
    trailing run of digits dropped, so `gliner2` reads as `gliner`.
  - A pattern drops an id when it equals one of its parts. Master's
    patterns lose their separators: `bge-` becomes `bge`, `-vl-` `vl`,
    `neva-` `neva` and `-parse` `parse`.
  - Whole parts miss the compound names master's substrings caught. Of
    the thirty ids NIM listed without a key on 2026-12-02, plain whole
    parts would let five through: `bigcode/starcoder2-15b`,
    `fastino/gliner2-pii`, `nvidia/llama-3.1-nemoguard-8b-topic-control`,
    `nvidia/llama-3.2-nv-embedqa-1b-v1` and
    `nvidia/nv-embedqa-mistral-7b-v2`. So the list gains the compound
    names master's own comments give for its families, and the one that
    list showed: `starcoder`, `coder`, `codellama`, `codegemma` and
    `codestral` (for `code`), `nemoretriever` (`retriever`), `nemoguard`
    (`guard`), `shieldgemma` (`shield`) and `embedqa` (`embed`).
  - Master's rule dropping models under 24B is not ported (C1), so the
    rerankers and fused embedders it dropped get parts of their own:
    `rerank`, `rerankqa` and `embedcode`.

- **`CatalogEntry`** (`catalog.ts:18`) grows by `reasoning`,
  `structuredOutput` and `embedding`, each optional (C1).

### Storing a fetched list, until the meet (C1)

- The first of 7.2 and 7.3 to land keeps today's spread (C1): it is the
  only retention there is until C2's writer exists, and without it the
  first refresh would drop a probed dimension. So if this slice lands
  first, `normalizeModelCatalog(entries, existing)` keeps its two
  parameters and its order: the entry's `embedding` (the id pattern),
  then the stored capabilities, then the published window and flags, an
  absent one keeping the stored value. It gains `reasoning` and
  `structuredOutput` beside the window and tool flag. The dev seed's
  `taggedBlockReliable`, a last-seen window and a probed dimension
  survive a refresh until the meet.
- The `TODO: Revisit when adding other providers.` (`catalog.ts:101`)
  goes with the fetch it sits in. The comment above the id-pattern
  helper (`:20-23`), which says providers rarely publish a flag, says
  instead that the id pattern is the embedding detection alone.

### `testProvider` (C1)

- `testProvider(provider, { signal })`, also taking `fetchImpl` for tests,
  returns `{ ok: true }` or `{ ok: false, kind, status? }`, `kind` one of
  `auth`, `network`, `timeout`, `empty`, `http`. It takes a provider value
  and writes nothing. Onboarding's Step 3 calls it beside the catalog
  fetch for OpenRouter, NanoGPT and NIM (C1).
- It runs the type's catalog fetch, then the type's key check where the
  table gives one, under one 30 s bound. A `CatalogFetchError` maps to its
  kind. A key check's 401 or 403 is `auth`. OpenRouter's and NanoGPT's
  checks pass on a 2xx and are `http` on anything else. NIM's (amended at
  planning, 2026-12-04: NIM's key check in
  [Implementation notes](#implementation-notes)) names the filtered
  list's ids in order, each try under its own 5 s bound, and moves to the
  next id when a try gets no answer, all inside the 30 s bound. NIM
  authenticates before it refuses the empty request, but one listed id
  sends nothing on a good key. Any status but 401 and 403 passes; every
  id silent until the bound, or the list run out, is `timeout`. Then an
  empty list is `empty`. NIM with an empty list has no model to name, so
  it skips the check and returns `empty`.
- A caller's abort rejects with the abort.

### Registering what is sent (C1, C2)

- Before its first request, `fetchModelCatalog` and `testProvider` each
  call `registerProviderSecrets(provider)` (C2) with the provider value
  they were handed, since that value may never have been stored.
- **If 7.3 has landed,** that is 7.3's function, which registers the key
  and the custom header values in the set that only grows.
- **If not,** this slice adds `registerProviderSecrets(provider)` to
  `lib/diagnostics/sinks/http-redaction.ts`, exported from
  `lib/diagnostics`, and 7.3 builds the rest behind it (C2). Here it adds
  the value's key to the known-secret set, skipping an empty one as the
  setter does, and nothing else: `customHeaders` doesn't exist before
  7.3. The rehydrate still replaces the set wholesale (`:8-10`), so a
  rehydrate during the call can drop that key until 7.3's grow-only set
  closes the gap.
- Covered per auth placement, through captured calls: a header
  (Anthropic's `x-api-key`), a Bearer token (OpenAI's) and a query
  parameter (Google's `key`), for the catalog fetch and for `Test`'s key
  checks.

### The refresh, manual and at launch

- **The manual refresh.** `refreshProviderCatalog(providerId, ctx)` (C1)
  in a new `lib/actions/settings/catalog-refresh.ts`, exported from the
  actions barrel. 7.4's and 7.7's refresh controls call it, and the
  launch refresh runs it per provider.
  - It fetches with the stored provider, looked up by id, never a value
    the caller passes: refresh waits for a save (C3).
  - It returns `{ ok: true, count }`; `{ ok: false, kind, status? }`
    with the fetch failure's kind; or `{ ok: false, kind: 'superseded' }`
    when the provider is gone, or (once on C2's writer) its endpoint
    changed while the fetch ran. Superseded writes nothing and isn't
    shown as a failure (C1): the card already shows the newer state.
  - A fetch failure writes nothing and logs `provider.catalog_refresh_failed`
    (warn) with the provider's id and type, the kind and the status,
    never a URL. A success logs `provider.catalog_refreshed` (debug) with
    the count.
  - A write failure throws, as the other settings writers do. Once 7.3
    has landed, its "committed, store stale" error passes through
    unwrapped, so a caller shows "saved, but the app's copy is stale"
    and not a failure (C2, Save outcomes).
  - Every stored fetch sets `cachedAt`, empty list included: `cachedAt`
    is what marks a list a catalog fetch stored (C10, R25).
- **Storing, until the meet.** It writes `cachedModels` and `cachedAt`
  through `updateProvider`, `cachedModels` being the two-parameter
  `normalizeModelCatalog(entries, stored.cachedModels)`, as the interim
  form does today (`components/compounds/provider-setup-form.tsx:70-83`).
- **The launch refresh.** `runBootstrap` (`lib/boot/bootstrap.ts:143-174`)
  starts it after a clean hydrate and the row normalize, and doesn't await
  it. 7.3 moves the normalize's parse gate ahead of the first load (C2);
  the start stays after both, whichever order they end in.
  - Once per JS runtime, with a test reset, as the crash recovery guard
    (`:92-97`).
  - It runs `refreshProviderCatalog` over the stored providers one at a
    time in stored order, each starting after the last settles: canon's
    stagger.
  - It skips `stub`, an OpenAI-compatible provider with no endpoint, and
    a provider with an empty key whose type's catalog needs one
    (Anthropic, OpenAI, Google).
  - Nothing it does rejects boot: a thrown write is caught and logged
    `provider.catalog_refresh_failed`.
- **The interim form.** Its `Fetch models` (`components/compounds/provider-setup-form.tsx:66-91`)
  calls the manual refresh with the stored provider's id, so it fetches
  what was saved, not the typed fields. `superseded` returns it to idle,
  and only a fetch failure shows its failed state (C1). A thrown write
  is not a fetch result: C2's "committed, store stale" error returns it
  to idle, since the list is on disk, and any other shows the failed
  state, as today. It drops its own `provider.setup_fetch_models_failed`
  log. 7.3 edits the same file's `updateProvider` calls (C2), 7.4 cuts
  the form down (C3) and 7.11 removes it: the second to land rebases
  (C11).

### The mock's native catalog, for 7.13's E2E

- `e2e/harness/mock-llm.ts` gains an opt-in, for example
  `serveOpenRouterCatalog(models)`. From the call on, the mock answers
  `GET …/models` in OpenRouter's shape (`data[]` with `id`,
  `context_length` and `supported_parameters`) and `GET …/key` with
  `200`, both with its CORS headers. Before it both stay `404`, as `/models`
  is today, so no other spec's launch refresh writes anything. Neither
  request is pushed to `requests`, which holds chat calls.
- OpenRouter's shape: it is an onboarding native type, its chat wire is
  the one the mock speaks, and its catalog carries a window and all three
  flags. 7.13 adds another shape if its E2E needs one.

### Second to land with 7.3 (C1, C2)

If 7.3 has landed when this slice lands, these are this slice's; if 7.3
lands second, they are 7.3's.

- **Detected-only.** `normalizeModelCatalog(entries)` drops its
  `existing` parameter (`catalog.ts:65-79`) and maps a fetch to detected
  entries and nothing more: each entry's `embedding`, window and flags
  as published, `capabilities` omitted when empty. The docblock that
  tells callers to store `false` to turn a flag off
  (`catalog.ts:59-64`) goes with the spread.
- **The refresh moves onto C2's writer in the same change**
  (`storeModelCatalog` in [Slice 7.3](./03-settings-write-layer.md)).
  The launch and manual refresh hand it `normalizeModelCatalog(entries)`
  and the endpoint fetched from, which is the stored provider's
  `endpoint` field as read when the fetch started, empty for a native
  type with none (C2). The writer normalizes both sides and keeps the
  last-seen `contextWindow`, `toolCalling`, `embedding` and
  `embeddingDim`, and the stored entries of custom ids. When it reports
  the endpoint changed, the refresh returns `superseded`. The refresh no
  longer writes the cache through `updateProvider`.
- **One normalizer.** The base resolution normalizes a provider's
  endpoint through 7.3's `normalizeEndpoint` in place of its own
  expression, so the base a fetch uses and the endpoint C2's guard
  compares are read the same way.
- **Custom headers.** The catalog fetch and `Test` send the provider
  value's `customHeaders` on every request, set after the type's own
  headers with `Headers.set`, so a custom header replaces a same-named
  one in any casing. That matches the adapters: `@ai-sdk/openai-compatible`
  and `@ai-sdk/anthropic` spread their `headers` option after their auth
  headers (read in the v6 dist installed today). Their values register
  through `registerProviderSecrets`: hidden by header name in a captured
  request, and joining the value set at 20 characters or more (C2).

### Canon and comment edits this PR makes

Each "if the batch hasn't" item is checked against what the C12 canon
batch already changed.

- [architecture.md → Detection](../../../../architecture.md#detection):
  Anthropic's typed adapter "not built yet (M7.1)", NanoGPT's
  `?detailed=true` "which the fetch doesn't send" and "`context_length`
  is not read" become what ships: the per-type sources the fetchers
  read, `context_length` read from OpenRouter's and NanoGPT's hosted
  catalogs only, if the batch hasn't.
- [data-model.md → App settings storage](../../../../data-model.md#app-settings-storage):
  the `contextWindow` comment's "Anthropic's max_input_tokens once its
  adapter lands, M7.1" names the window fields as shipped, if the batch
  hasn't.
- [observability.md → Privacy](../../../../observability.md#privacy):
  "No provider path in this app puts a key in a URL" is no longer true.
  Google's catalog and `Test` send it as the `key` query parameter, which
  the URL pass redacts.
- [observability.md → Subsystem emission inventory](../../../../observability.md#subsystem-emission-inventory):
  `provider.*` gains `catalog_refresh_failed` and `catalog_refreshed`, and
  loses `setup_fetch_models_failed`.
- [app-settings.md → Model fetching strategy](../../../../ui/screens/app-settings/app-settings.md#model-fetching-strategy):
  staggered means one provider at a time, and a keyless provider whose
  catalog needs a key is skipped.
- [testing.md → Mock LLM](../../../../testing.md#mock-llm): the opt-in
  OpenRouter catalog and `/key`, and that on desktop Electron main
  replaces the mock's CORS headers, as it does on every response.
- R7's text, wherever the batch put it: corrected if the proof found
  anything it doesn't say, such as a status-line rewrite.

## Scope: out

- Generating through `openai`, `google`, `openrouter`, `nanogpt` and
  `nvidia-nim`; the adapters reading the table; widening
  `BUILT_PROVIDER_TYPES`; `providers.ts`'s copy of the browser header and
  its comment "A custom endpoint answers its own CORS", which the listener
  makes stale ([Slice 7.6](./06-provider-adapters.md); C11 gives
  `providers.ts` to 7.1, then 7.6).
- All Providers UI: the add step and its type picker, the cards, the
  `Test` button and its result copy, the refresh control and how it
  shows `superseded` ([Slice 7.4](./04-app-settings-shell-session.md));
  model lists, badges and window chips
  ([Slice 7.7](./07-model-lists-capability-editors.md)).
- C2's catalog-store writer and its keep-the-last-seen merge, the endpoint
  wipe, the grow-only redaction set and its test reset, `customHeaders`
  storage, the header-value derivation and floor, and R19's removal of
  `taggedBlockReliable` ([Slice 7.3](./03-settings-write-layer.md)). This
  slice calls them once they exist.
- Onboarding's Step 3 and its 30 s foreground wait
  ([Slice 7.13](./13-onboarding-banners.md)). The adapters
  registering what they send (7.6), and the embed call and dimension probe
  doing the same ([Slice 7.12](./12-provider-embedding-embedder-block.md)).
- Embedding on native types: parked (R9).
  `providerTypeSupportsEmbedding` is unchanged.
- From master, not ported: `modelPing` and `defaultHiddenModels` (R16);
  the NIM rule dropping models under 24B (C1); `NO_AUTH_PATTERNS` (a
  keyless provider already sends no key).
- Fields catalogs publish that C1 doesn't name: Anthropic's `max_tokens`
  and its other capabilities (`effort` among them), NanoGPT's
  `max_output_tokens` and `reasoning_efforts`, Google's
  `outputTokenLimit`, and the `context_window` and `supports_*` fields
  one entry of NIM's keyless list carried (curl, 2026-12-02), where
  canon's Detection says NIM publishes nothing about tools. Reading them
  is a canon change for the developer.
- Provider calls through Electron main: only if the proof or the LAN
  check fails, when the milestone reopens.
- Android cleartext HTTP to a LAN server: CORS doesn't apply there.

## Acceptance criteria

The CORS proof and the listener:

1. A response with no `access-control-*` header gains exactly
   `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Headers: *, Authorization`,
   `Access-Control-Expose-Headers: *` and `Access-Control-Max-Age: 7200`.
   A response carrying CORS headers of its own (a Title-Case
   `Access-Control-Allow-Origin` naming another origin, a lowercase
   `access-control-allow-headers` list, `Access-Control-Allow-Credentials`
   and `access-control-allow-methods`) comes out with those four and no
   other `access-control-*` header in any casing. Every other header,
   `x-request-id` among them, keeps its name and value. The content
   security policy is set on every response. An `OPTIONS` response with
   status 400, 401 or 405 comes out with the status line
   `HTTP/1.1 204 No Content`, and an `OPTIONS` 200 or 204, a `GET` 404
   and a `POST` 500 keep their own (`electron/response-headers.test.ts`,
   under `pnpm test:run`). The status-line cases were amended at
   planning, 2026-12-04: the preflight status line in
   [Implementation notes](#implementation-notes).
2. `electron/main.ts` registers one `onHeadersReceived` listener
   (`grep -c onHeadersReceived electron/main.ts` prints `1`).
3. `e2e/tests/catalog-cors.spec.ts` starts a server that sends no CORS
   headers and answers the preflight, points the fixture's
   OpenAI-compatible provider at it with a non-empty key (a new
   `e2e/harness/seed.ts` helper), launches, and finds the server's ids in
   that provider's `cachedModels` in the database, with an `OPTIONS`
   recorded by the server. A second case, a server whose own CORS
   headers would refuse the call (a Title-Case
   `Access-Control-Allow-Origin` naming another origin and
   `Access-Control-Allow-Headers: Content-Type`, which leaves out
   `Authorization`), lands too, and so does a third, a server that
   sends no CORS headers and answers its preflight `405` (amended at
   planning, 2026-12-04: the preflight status line in
   [Implementation notes](#implementation-notes)). It passes in both
   projects, `pnpm test:e2e` and `pnpm test:e2e:packaged`, each run with
   the file filter `catalog-cors`. In dev mode, with
   `pnpm electron:compile` rerun after each edit, all three cases fail
   with the listener's CORS headers removed, the second fails with the
   rule cut back to supplying headers only where a response has none,
   and the third fails with the status-line rewrite removed (mutation
   checks, restored by copy).
4. `pnpm test:e2e` and `pnpm test:e2e:packaged` pass whole.
5. Implementation notes record, for NIM (`/models` and a streamed
   `/chat/completions`), Anthropic (`/models` and `/messages`),
   OpenRouter (`/models` with a custom header and `Authorization`) and
   the mock, in the dev app and the packaged app: the preflight answered,
   the call succeeded, and (NIM) a non-safelisted response header read
   non-null from JS. They also record the LAN check's outcome. (Amended
   at planning, 2026-12-04: the status-line rewrite no longer waits on
   NIM's preflight, which answers `200`. Criterion 1 covers it, and the
   preflight status line in [Implementation notes](#implementation-notes)
   says why.)

The wire table and the fetch:

6. `lib/ai/provider-wire.ts` has a row for each of the seven schema
   types; a missing row fails `pnpm typecheck`. The base URLs are the
   table's above. `BUILT_PROVIDER_TYPES` is
   `['anthropic', 'openai-compatible']`; `createProviderModel` builds each
   listed type and throws for each other schema type
   (`lib/ai/provider-wire.test.ts`).
7. For each type, the request URL (`limit=1000`, `pageSize=1000`,
   `detailed=true` where the table says so), the key's placement (the
   Anthropic headers, with the browser-access header only for
   `api.anthropic.com`; Google's `key` query parameter; no key on
   OpenRouter's catalog; Bearer for the rest; nothing on a keyless
   OpenAI-compatible provider), and an endpoint replacing the base
   (`lib/ai/catalog.test.ts`).
8. Parsing per type: each window source, `context_length` read by
   OpenRouter's and NanoGPT's fetchers and ignored by every other;
   OpenRouter's three flags, NanoGPT's three, Google's `thinking`, and
   Anthropic's two from their `supported` booleans, a `null`
   `capabilities` giving none; `embedding` from the id pattern on every
   type; Google's filters and the `models/` strip; the bare-array
   fallback with `name`; trimming and dedupe; a `null` or non-integer
   window ignored (`lib/ai/catalog.test.ts`).
9. NIM's filter: one id from each family in master's list dropped, the
   five ids named under The catalog fetch dropped,
   `mistralai/mistral-medium-3-instruct` and an id holding `infinity`
   kept, and `google/gemma-3-4b-it` kept, with no size floor
   (`lib/ai/catalog.test.ts`).
10. Anthropic follows `after_id` while `has_more`, Google follows
    `nextPageToken`, and a repeated cursor ends the loop
    (`lib/ai/catalog.test.ts`).
11. With fake timers, a fetch that never answers rejects at 30 s with
    `CatalogFetchError` of kind `timeout`, its signal aborted; a caller's
    abort rejects with the abort and not `timeout`; a settled fetch
    leaves no pending timer (`lib/ai/catalog.test.ts`).
12. 401 and 403 are `auth`, Google's 400 naming `API_KEY_INVALID` is
    `auth`, any other 400 and a 500 are `http`, a rejected fetch is
    `network`, a malformed 200 is `http`; no error's message or fields
    hold the request URL (`lib/ai/catalog.test.ts`). A 2xx page with
    rows and none read is `http` for each row shape (a `data` page, the
    bare array, Anthropic's and Google's), on a second page too, while
    a page NIM's or Google's filters empty is an empty page; a refresh
    of such a page leaves the stored list and `cachedAt` as they were
    (`lib/actions/settings/catalog-refresh.test.ts`). Amended at the
    slice review, 2026-12-04.
13. A native provider value with no endpoint fetches from its base, and a
    value no stored provider holds fetches with an empty store
    (`lib/ai/catalog.test.ts`).
14. `grep -n "TODO: Revisit" lib/ai/catalog.ts` finds nothing.

`Test`:

15. Per type: `ok`; `auth` from OpenRouter's `/key` 401 with a listed
    catalog, NanoGPT's personalized route 401, NIM's 403, Anthropic's and
    OpenAI's 401 and Google's 400 `API_KEY_INVALID`; `empty`, NIM's
    included with no key check sent; `network`; `timeout` at 30 s across
    both requests; `http` on a 500. NIM's check falls through a silent
    id: the first id silent and the second answering `422` passes, the
    first silent and the second `403` is `auth`, and every id silent is
    `timeout` at 30 s under fake timers. A caller's abort rejects, and
    the app settings store is unchanged after every case
    (`lib/ai/test-provider.test.ts`). The fall-through cases were
    amended at planning, 2026-12-04: NIM's key check in
    [Implementation notes](#implementation-notes).

Redaction:

16. With capture on and the known-secret set empty, a catalog fetch and a
    `Test` of a provider value whose key no stored provider holds capture
    `***` in place of the key for each placement: Anthropic's `x-api-key`
    header, OpenAI's Bearer token, Google's `key` query parameter. The
    same holds on OpenRouter's `/key` and NIM's key-check `POST`. Each case
    fails with the `registerProviderSecrets` call removed (mutation check,
    restored by copy) (`lib/ai/catalog-redaction.test.ts`). If 7.3 hasn't
    landed, `registerProviderSecrets` is exported from `lib/diagnostics`
    and adds a key without dropping one already in the set
    (`lib/diagnostics/sinks/http-redaction.test.ts`).

The refresh:

17. `refreshProviderCatalog(providerId, ctx)` fetches the stored
    provider's values, not a passed value, stores entries and `cachedAt`
    (an empty list included), and returns the count. A failure writes
    nothing, returns its kind and logs `provider.catalog_refresh_failed`
    with no URL in its fields; a provider removed meanwhile is written
    nothing and returns `superseded`
    (`lib/actions/settings/catalog-refresh.test.ts`).
18. Until the meet (7.3 not landed): `normalizeModelCatalog` keeps two
    parameters; a stored flag beats the id pattern, and a published
    window or flag, the two new flags included, beats the stored one
    (`lib/ai/catalog.test.ts`). A refresh whose server publishes no
    window or tool flag keeps the stored `contextWindow`, `toolCalling`,
    `embeddingDim` and `taggedBlockReliable`
    (`lib/actions/settings/catalog-refresh.test.ts`).
19. `runBootstrap` starts the launch refresh only after a clean hydrate
    and doesn't await it. Providers go one at a time: with deferred
    fetches, the second starts only after the first settles. It skips
    `stub`, an endpoint-less OpenAI-compatible provider and a keyless
    Anthropic, OpenAI or Google provider. A second `runBootstrap` in the
    same runtime fetches nothing, and a throwing fetch or write doesn't
    reject boot (`lib/boot/bootstrap.test.ts` for the start and the
    once-per-runtime guard, `lib/actions/settings/catalog-refresh.test.ts`
    for the order and the skips).
20. The interim form's `Fetch models` calls the manual refresh with the
    stored provider's id. With the refresh mocked, `superseded` leaves
    the form idle, a fetch failure shows its failed state, and a thrown
    write other than C2's "committed, store stale" shows it too
    (`components/compounds/provider-setup-form.test.tsx`, new).
    `grep -rn setup_fetch_models_failed` over `components`, `lib` and
    `docs/observability.md` finds nothing.

The mock:

21. Before the opt-in, `GET …/v1/models` on the harness mock is `404`.
    After it, `fetchModelCatalog` of an `openrouter` value whose endpoint
    is the mock's URL returns the served ids with their windows and flags,
    `testProvider` returns `ok`, and `requests` stays empty
    (`scripts/mock-llm/harness-catalog.test.ts`).

If 7.3 has landed when this slice lands (the meet):

22. `normalizeModelCatalog` takes one parameter and returns detected
    values only (`lib/ai/catalog.test.ts`).
    `grep -nE "storing .false." lib/ai/catalog.ts` finds nothing.
23. The launch and manual refresh write only through C2's writer,
    handing it the stored provider's `endpoint` field; a refresh whose
    server publishes no window or tool flag keeps the stored ones
    through the writer; an endpoint changed while the fetch ran writes
    nothing and returns `superseded`; a writer's "committed, store
    stale" error reaches the caller unwrapped, and the interim form
    shows idle for it; the refresh never calls `updateProvider`
    (`lib/actions/settings/catalog-refresh.test.ts`,
    `components/compounds/provider-setup-form.test.tsx`).
24. The catalog fetch and `Test` send the value's `customHeaders` on every
    request, a custom header replacing a same-named type header in any
    casing, and its value appears hidden in the captured request
    (`lib/ai/catalog.test.ts`, `lib/ai/catalog-redaction.test.ts`).
25. An endpoint with surrounding whitespace and trailing slashes
    fetches from its normalized form (`lib/ai/catalog.test.ts`).
    `grep -n normalizeEndpoint lib/ai/provider-wire.ts` finds the base
    resolution's call, and the file holds no endpoint normalizing of
    its own.

Canon and gates:

26. The canon edits under Scope: in are in the PR, and `pnpm lint:docs`
    passes.
27. `pnpm lint`, `pnpm typecheck`, `pnpm exec tsc -p electron/tsconfig.json`,
    `pnpm format:check`, `pnpm compiler:check` and `pnpm test:run` pass.

28. If [Slice
    7b.1](../../07b-diagnostics-hub-probe/slices/01-capture-engine.md)
    has landed ([Milestone 7b →
    C7](../../07b-diagnostics-hub-probe/milestone.md#c7--shared-files)):
    in `electron/main.ts` main's rejection handlers still register
    before `boot()` runs, and `lib/diagnostics/index.ts` keeps that
    slice's exports beside this slice's. Both slices' tests pass after
    the rebase.
29. If [Slice
    7c.5](../../07c-story-settings-memory-engine/slices/05-close-conversations-lore-cap.md)
    has landed ([Milestone 7c →
    C8](../../07c-story-settings-memory-engine/milestone.md#c8--shared-files)):
    `e2e/harness/mock-llm.ts` keeps `setToolSteps`' optional `task`, the
    per-task queues a call takes before its list's own, and
    `MockRequest.task`, beside this slice's `serveOpenRouterCatalog`; and
    `e2e/harness/seed.ts` keeps `setProfileCloseShape` and
    `setCloseLoreCreateCap` beside this slice's helper. If [Slice
    7c.6](../../07c-story-settings-memory-engine/slices/06-periodic-pass-window.md)
    has landed, `lib/ai/index.ts` keeps `countPromptText` and
    `countStructuredPrompt` beside this slice's wire-table exports. The
    other slice's tests pass after the rebase.

## Tests

- **Unit (vitest, `--project unit`).**
  - `electron/response-headers.test.ts`: the header rule.
  - `lib/ai/provider-wire.test.ts`: the table and the built list.
  - `lib/ai/catalog.test.ts`: extended per type through `fetchImpl` with
    fixture bodies shaped like each provider's documented response, NIM's
    from the ids its keyless list held on 2026-12-02.
    `normalizeModelCatalog`'s precedence cases against stored
    capabilities stay until the meet, then move to 7.3's writer.
  - `lib/ai/test-provider.test.ts`.
  - `lib/ai/catalog-redaction.test.ts`, reading captured calls from
    `httpCallSink` with the diagnostics gate on, and
    `lib/diagnostics/sinks/http-redaction.test.ts` if this slice adds
    `registerProviderSecrets`.
  - `lib/actions/settings/catalog-refresh.test.ts` and
    `lib/boot/bootstrap.test.ts`, with `fetch` stubbed.
  - `components/compounds/provider-setup-form.test.tsx` (new), with the
    manual refresh mocked: the form's state per result.
  - `scripts/mock-llm/harness-catalog.test.ts`, beside the harness's other
    vitests.
  - Each new assertion is mutation-checked: a test that passes with the
    code under it removed covers nothing.
- **E2E (desktop).** `e2e/tests/catalog-cors.spec.ts` in both projects,
  each case on its own launch and its own server on port 0. It asserts in
  the database, through the launch refresh, so 7.4 replacing the interim
  form doesn't touch it. A renderer edit needs `pnpm build:web` and a main
  edit `pnpm electron:compile` before a run means anything; the packaged
  project runs whatever `release/linux-unpacked/` holds.
- **Manual.** The proof and the LAN check, recorded in Implementation
  notes.

## Open questions

None open. Each was answered at slice planning or in the work; the
answers are in [Implementation notes](#implementation-notes).

## Implementation notes

### CORS proof

**Planning probe (2026-12-04, no keys).** Renderer fetches by Playwright `page.evaluate`, in
the packaged app (Electron 41.2.2, Chrome 146) and in a dev launch of `electron/dist/main.js`
loading a page from a loopback `http://127.0.0.1` origin, each under its own Xvfb with a
temporary `userData`: first as shipped, with the content security policy listener alone, then
with the replace rule installed in main by `app.evaluate`. Only bogus keys were sent.

| Call (renderer fetch)                                                | As shipped                               | Under the replace rule                                |
| -------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------- |
| NIM `GET /v1/models`, Bearer                                         | `TypeError: Failed to fetch`, both modes | 200, `x-request-id` read non-null from JS, both modes |
| OpenRouter `GET /api/v1/models`, `X-Aventuras-Probe` and Bearer      | `Failed to fetch`, both modes            | 200, both modes                                       |
| Anthropic `GET /v1/models`, bogus `x-api-key`, browser-access header | 401, readable                            | 401, readable, its own CORS headers not doubled       |
| llama.cpp at the probing machine's own LAN address, Bearer           | 200 (it echoes the origin)               | 200                                                   |
| The LAN gateway, `GET /`, Bearer                                     | `Failed to fetch`                        | `Failed to fetch`: its preflight answered 400         |
| The same, with an erroring `OPTIONS` rewritten to 204                | not run                                  | 200, both modes                                       |

The listener saw every preflight in both modes: `OPTIONS 200` from NIM, `OPTIONS 204` from
OpenRouter, `OPTIONS 200` from llama.cpp and `OPTIONS 400` from the gateway, each followed by
its `GET`. So Electron 41's listener sees preflights, and NIM answers its own with 200. The
gateway answers 400 to any `OPTIONS`, bare or preflight-shaped, and 200 to a `GET` with
`Authorization` (curl). In the app under the header rule alone, a `GET` with no preflight
returned 200 while a Bearer `GET` and a JSON `POST`, both preflighted, failed at the
`OPTIONS 400`; with the status-line rewrite all three reached the server, the `POST` reading the
server's own 404. Every chat call is a JSON `POST`, always preflighted, so on such a server a
model list would work and every generation would fail as `network`: this is why the listener
rewrites an erroring `OPTIONS` on every response.

The LAN check, against llama.cpp on another machine (it echoes the origin and answers a
preflight 200 with `Access-Control-Allow-Headers: *`): a `GET /v1/models` with no auth, a Bearer
`GET` and a Bearer JSON `POST /v1/chat/completions` all succeeded in both modes, as shipped and
under the header rule. The packaged app's `app://bundle` origin (`isSecureContext` true) reached
plain `http://` on the LAN with no mixed-content or local-network block.

**Keyed server facts (2026-12-04, curl, the developer's keys).** These don't depend on the
origin, so curl stood in for the app.

- Anthropic under `anthropic-version: 2023-06-01`: `/v1/models?limit=1000` answered 200 with 14
  models on one page (`has_more: false`). `max_input_tokens` is an integer on all 14, and
  `capabilities` is present on all, with boolean `thinking.supported` and
  `structured_outputs.supported`. The fetch keeps `2023-06-01`.
- NIM's list held 31 ids, the same keyed and keyless. The whole-part filter keeps 15 and drops
  16, the same split as master's substring rule on that list.
- NIM's key check, `POST /chat/completions` naming a listed id with no messages: a bad key gets
  403 and no key 401, in about 0.1 s, so NIM checks the key before the model. A good key gets
  400, 404 or 422 on 14 of the 15 kept ids, never 401 or 403. `z-ai/glm-5.3-flash` sent no
  headers within 90 s, twice. An id NIM doesn't list gets 404 for good and bad keys alike, so the
  check has to name a listed id.
- NanoGPT: `/api/personalized/v1/models` answers 200 to the good key and 401 to a bad one. The
  keyed `/api/v1/models?detailed=true` holds 283 entries, exactly the personalized list, where
  the keyless catalog holds 606: a keyed catalog lists the account's own selection.
  `context_length` is an integer and the three flags booleans on all 283.

**In-app proof (2026-12-04, this PR's listener).** `electron/response-headers.ts` behind main's
one listener, built by `pnpm build:desktop:linux`, in the dev app (`electron/dist/main.js`
loading the `pnpm build:web` export from a loopback `http://127.0.0.1` origin) and the packaged
app (`app://bundle`), Electron 41.2.2. Each mode ran on a fresh launch with a seeded
temporary `userData`; renderer fetches by `page.evaluate` carried the developer's NIM and
Anthropic keys, which nothing recorded. A preflight is "seen" when `webRequest.onCompleted`
reported its `OPTIONS`, and "inferred" otherwise: each call carried a header outside the
CORS-safelisted set, so the call succeeding means its preflight passed. A call that succeeds had
one allow-origin header, since a doubled one fails the browser's check.

| Call (renderer fetch)                                         | Dev                                                                                                                          | Packaged                                                                                                                     |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Anthropic `GET /v1/models?limit=1000`                         | pass: 200, 14 models, allow-origin `*`; preflight seen (200)                                                                 | pass: 200, 14 models, allow-origin `*`; preflight seen (200)                                                                 |
| Anthropic `POST /v1/messages`                                 | pass: 200, model `claude-haiku-4-5-20251001`, allow-origin `*`; preflight seen (200)                                         | pass: 200, model `claude-haiku-4-5-20251001`, allow-origin `*`; preflight seen (200)                                         |
| NIM `GET /v1/models` (Bearer)                                 | pass: 200, 31 models, `x-request-id` read from JS, allow-origin `*`; preflight seen (200)                                    | pass: 200, 31 models, `x-request-id` read from JS, allow-origin `*`; preflight seen (200)                                    |
| NIM streamed `POST /v1/chat/completions` (Bearer)             | pass: 200, model `nvidia/nemotron-3.5-lightning-30b-a3b`, 7 events, read to `[DONE]`, allow-origin `*`; preflight seen (200) | pass: 200, model `nvidia/nemotron-3.5-lightning-30b-a3b`, 7 events, read to `[DONE]`, allow-origin `*`; preflight seen (200) |
| OpenRouter `GET /api/v1/models` (Bearer, `X-Aventuras-Probe`) | pass: 200, 468 models, allow-origin `*`; preflight seen (204)                                                                | pass: 200, 468 models, allow-origin `*`; preflight seen (204)                                                                |
| Interim form `Fetch models` at the LAN server (Bearer)        | pass: 19 models stored with `cachedAt`; preflight seen (200)                                                                 | pass: 19 models stored with `cachedAt`; preflight seen (200)                                                                 |
| LAN llama.cpp `GET /v1/models` (Bearer)                       | pass: 200, 19 models, allow-origin `*`; preflight cached (the form's `OPTIONS`)                                              | pass: 200, 19 models, allow-origin `*`; preflight cached (the form's `OPTIONS`)                                              |

The two LAN rows share one `OPTIONS`: the form's request was preflighted, and the renderer
fetch after it was answered from Chromium's preflight cache, filled under the listener's
`Access-Control-Max-Age: 7200`. No server in these runs refused a preflight, so a keyless
check covered the status-line rewrite: a loopback server answering every `OPTIONS` with 400
and no CORS headers. In both modes `webRequest.onCompleted` reported its preflights as
`OPTIONS 204`, and a Bearer `GET` and a JSON `POST` to it both read 200.

The interim form's `Fetch models` ran against the seeded OpenAI-compatible provider, saved with
the LAN server's plain `http://` endpoint and a Bearer key so its request was preflighted, and
stored the server's list with `cachedAt`. The mock: `pnpm test:e2e` (257 passed, 2 skipped) and
`pnpm test:e2e:packaged` (255 passed, 4 skipped) passed whole with the listener in place. The stop
rule did not trigger.

### Decisions settled at planning

- **The preflight status line** (developer decision, 2026-12-04). The
  listener rewrites every `OPTIONS` response whose status is outside
  2xx to `HTTP/1.1 204 No Content`, on every response and in both
  modes, where the slice first planned a rewrite only if NIM's
  preflight errored. NIM answers its preflight `200`, but the planning
  probe met a LAN gateway that answers any `OPTIONS` with `400`: under
  the header rule alone a keyless `GET` there worked, while a Bearer
  `GET` and a JSON `POST`, the shape of every chat call, failed as
  `network`. With the rewrite the real request goes out and reports
  its own status. The app sends no `OPTIONS` of its own. The accepted
  cost: a server that refuses the app's origin on every request reads
  as its `403`, an `auth` failure, not `network`. Scope's status line
  and criteria 1, 3 and 5 were amended for it, and
  [`tech-stack.md → Vercel AI SDK`](../../../../tech-stack.md#5-vercel-ai-sdk)
  carries the rule.
- **Server facts settled by curl** (developer decision, 2026-12-04).
  The facts that don't depend on the origin were settled at planning
  with the developer's keys, so no task carried a branch on them; they
  are in the CORS proof above. The in-app keyed runs stayed in the
  proof. One binds later slices: NanoGPT's catalog varies on the key,
  and a keyed fetch returns the account's own selection, 283 entries
  against the 606 of its keyless catalog, so a refresh with a key lists
  what the account has chosen to show.
- **NIM's key check** (developer decision, 2026-12-04). It names the
  filtered list's ids in order, each try under its own 5 s bound
  (`NIM_KEY_CHECK_TRY_MS`), and moves on when a try gets no answer, all
  inside `testProvider`'s 30 s bound. NIM checks the key before the
  model: a bad key gets `403` and none `401` in about 0.1 s, the silent
  id included, and a good key gets `400`, `404` or `422`. But one listed
  id, `z-ai/glm-5.3-flash`, sent nothing for 90 s and more on a good
  key, twice, and an id NIM doesn't list gets `404` before auth, so the
  check has to name a listed id and can't wait on one. A `401` or `403`
  is `auth`, any other status passes, and every id silent is `timeout`.
  Scope's `testProvider` sentence and criterion 15 were amended for it.

### Decisions settled at the slice review

- **A page with rows and none read is `http`** (developer decision,
  R2: b, 2026-12-04). Nothing is stored, and rows count before NIM's
  and Google's filters, so a page those filters empty stays an empty
  page. Rows without an id aren't catalog rows, and parsing them as an
  empty list made a refresh replace the stored list, and what was
  learned about each model (a probed dimension, a stored flag), with
  nothing. Scope's `http` and Rows bullets and criterion 12 were
  amended for it.
- **NanoGPT's key route from its variant bases** (developer decision,
  R3: b, 2026-12-04). Before adding `/personalized/v1/models`, the key
  route strips a trailing `/subscription/v1` or `/paid/v1` as well as
  `/v1`, so NanoGPT's documented subscription-only and paid-only bases
  (`/api/subscription/v1` and `/api/paid/v1`, on `nano-gpt.com` and
  `api.nano-gpt.com`) check the key at `/api/personalized/v1/models`,
  the one personalized route NanoGPT documents. Kept to `/v1`, they
  asked for `/api/subscription/personalized/v1/models` and
  `/api/paid/personalized/v1/models`, which NanoGPT answers `404` (curl
  at the review: both to a bogus key, the first to the developer's
  too), so `Test` failed every key. The strip doesn't look at the
  host: a base on any host, a proxy's included, that ends in one of
  those suffixes loses it, and any other base keeps the slice's rule.
  The wire table's NanoGPT row and NanoGPT's key route in
  [Choices that bind later slices](#choices-that-bind-later-slices)
  were amended for it.

### Choices that bind later slices

- **A configuration error throws.** `stub`, and an OpenAI-compatible
  provider with no endpoint, throw a plain `Error`, not a
  `CatalogFetchError`: neither is a fetch result. `fetchModelCatalog`,
  `testProvider` and `refreshProviderCatalog` let it through, so their
  callers, the add step's `Test` and refresh and onboarding's Step 3,
  handle a throw beside the result kinds. The launch refresh skips an
  endpoint-less OpenAI-compatible provider and catches anything thrown.
- **`CatalogFetchError` carries no cause.** Its message is fixed per
  kind, with the status: an underlying network error's text can hold
  the URL, and Google's URL holds the key. The failed call stays in the
  call log with its URL redacted.
- **NanoGPT's key route** is the resolved base with a trailing
  `/subscription/v1`, `/paid/v1` or `/v1` replaced by
  `/personalized/v1/models`, or that path appended when the base ends
  otherwise: the slice's rule for the default base, carried to a
  custom one. The two longer suffixes are NanoGPT's documented
  subscription-only and paid-only bases, which reach the default
  base's route (R3: b, in
  [Decisions settled at the slice review](#decisions-settled-at-the-slice-review)).
- **The launch refresh lives beside the manual one.**
  `refreshCatalogsAtLaunch` sits in
  `lib/actions/settings/catalog-refresh.ts` with
  `refreshProviderCatalog`; `runBootstrap` only starts it, unawaited,
  once per runtime. The meet moves both onto C2's writer there.
- **NIM models listed but not callable** on the developer's account,
  for Slice 7.6's NIM turn: `google/gemma-3-12b-it`,
  `google/gemma-3-4b-it` and `nvidia/cosmos-reason2-8b` answer `404`
  ("Function … Not found for account"), and `z-ai/glm-5.3-flash` sends
  nothing.

### Mutation checks on the CORS spec

`catalog-cors.spec.ts` was mutation-checked in the dev project, with
`pnpm electron:compile` before the runs, against a stand-in for
`electron/response-headers.ts` that drops one part of the rule per run.
With nothing dropped, all three cases passed. With the CORS set
dropped, all three failed. With the set supplied only where a response
carries no CORS header, the second case (the server's own refusing
headers) failed and the other two passed. With the status-line rewrite
dropped, the third (the `405` preflight) failed and the other two
passed. One part the spec doesn't pin: with
`Access-Control-Allow-Headers` cut to `*` alone, all three cases still
passed, since Electron 41's Chromium accepted `*` as covering
`Authorization`, so the explicit `Authorization` is held only by the
unit test's literal.

### Deviations in the work

- **The proof's dev half and its NIM runs.** The dev app ran
  `electron/dist/main.js` loading the `pnpm build:web` export from a
  loopback `http://127.0.0.1` origin, not `pnpm desktop` on
  `http://localhost:8081`; both origins are cross-origin to every
  provider. NIM's `/models` and streamed `/chat/completions` ran as
  renderer fetches through the real listener, and the interim form's
  `Fetch models` ran against the LAN server rather than pointed at NIM.
- **"No endpoint" at launch** also covers an endpoint that is only
  trailing slashes, with or without whitespace around them (`'/'`,
  `' // '`), the same test `resolveProviderBase` applies, so the launch
  refresh skips such a provider instead of logging a configuration
  error on every launch. Slashes split by whitespace (`' / / '`) leave
  a non-empty base, as they do for `resolveProviderBase`.
- **Criterion 19's `stub` skip is structural.** The stored schema's
  type enum has no `stub`, so no stored provider is one and the launch
  refresh has no `stub` branch. `resolveProviderBase` throwing for a
  `stub` value (`lib/ai/provider-wire.test.ts`) pins it, not
  `catalog-refresh.test.ts`.
- **Left to [triage](../../../triage.md):** three pre-existing gaps the
  reviews found, a failed call's error text stored unredacted, a key
  with trailing whitespace escaping redaction, and a scheme-less
  endpoint resolving against the app's own origin.

### The meet, left to Slice 7.3

This slice lands before [Slice 7.3](./03-settings-write-layer.md), so
criteria 22–25 are 7.3's: `normalizeModelCatalog` made detected-only,
both refreshes moved onto C2's catalog-store writer, where an endpoint
changed during a fetch returns `superseded`, `customHeaders` sent on
the catalog and `Test` calls, and the base resolved through
`normalizeEndpoint`. Until then two gaps are accepted: an endpoint
changed while a fetch runs isn't detected, and a rehydrate during a
call can drop a key `registerProviderSecrets` just added.

### Open questions, answered

- **Does the listener see preflights?** Yes, in both modes (the CORS
  proof above).
- **NIM's key check with a good key:** never `401` or `403`, but one
  listed id never answers; see NIM's key check above.
- **NIM's keyed list:** the same 31 ids as the keyless one. The
  whole-part filter keeps 15 and drops 16, master's split, and no
  family slips through.
- **`anthropic-version: 2023-06-01`** carries `max_input_tokens` and
  `capabilities` (14 models, one page), so it stays.
- **The launch refresh in every E2E launch.** Each launch sends one
  `GET …/models`. A spec that points the fixture at the harness mock
  gets `404`: nothing is written and one
  `provider.catalog_refresh_failed` warning is logged. A spec that
  starts no mock sends it to the closed loopback port the seed now
  gives the fixture's provider, never to a running dev mock on the
  dataset's `4319`. No spec counts captured calls.
  `classifier-real-provider.smoke.spec.ts` and
  `dataset-chapter.build.spec.ts` seed a real endpoint, whose list the
  launch now refreshes from the real server.
