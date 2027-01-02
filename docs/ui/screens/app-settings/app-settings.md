# App Settings

**Wireframe:** [`app-settings.html`](./app-settings.html) — interactive

Global app configuration. Reached from the ⚙ icon on the story list
(no story context = app-level settings), and from inside a story by the
Actions menu's `Open App Settings`, a failure's fix link or a toast's
`Set window`, where it opens above the story
([During a run](#during-a-run)). Same layout pattern as
[Story Settings](../story-settings/story-settings.md): top bar +
left-rail sections containing tabs + right-pane form. Maximum
component reuse — every form widget that appears here also appears
on Story Settings, just bound to different data.

Cross-cutting principles that govern this surface are in
[principles.md](../../principles.md). Relevant sections:

- [Settings architecture — split by location](../../principles.md#settings-architecture--split-by-location)
- [Models are override-only (per-story)](../../principles.md#models-are-override-only-per-story)
  (this surface is the source side; Story Settings is the override side)
- [Form controls — Select primitive](../../patterns/forms.md#select-primitive)
- [Save-session pattern](../../patterns/save-sessions.md)
- [Edit restrictions during in-flight generation](../../principles.md#edit-restrictions-during-in-flight-generation)
  (settings stay editable; the Data actions wait)
- [Model settings form](../../patterns/model-settings.md)
  (each profile card on Profiles)
- [Icon-actions pattern](../../patterns/icon-actions.md)
  (per-row edit / delete on the Providers, Profiles, Embedding
  models, and Agent-assignments lists)
- [Actions menu (contextual zone)](../../patterns/actions-menu.md#contextual-zone)
  (App Settings contributes nothing to the contextual zone for v1;
  `Open Diagnostics Hub` sits in the menu's
  [`APP` group](../../patterns/actions-menu.md#curated-core), beside
  `Open App Settings`)
- [Persistent app-level banners](../../patterns/banners.md)
  (the story list's unconfigured and profile-error banners route to
  this surface; App Settings hosts none)
- [Sheet and Popover](../../patterns/overlays.md) (the
  [context-window](#context-window) editor on a text model row and the
  [Matryoshka truncation](#models--split-by-capability) editor on an
  embedding model row)

## Layout

```
┌────────────────────────────────────────────────────────────┐
│ [logo] App Settings                       [⚲] [←]          │ ← top bar
├───────────────┬────────────────────────────────────────────┤
│ GENERATION    │ Profiles                                    │ ← pane header
│ · Providers   │ ─────                                       │
│ · Profiles    │ Narrative profile                           │
│ · Embedding   │ [model] [temp] [max] [reasoning] [timeout]  │
│   models      │ ▸ Advanced — custom JSON                    │
│               │                                             │
│ STORY DEFAULTS│ Agent profiles       [+ New profile]        │
│ · Memory      │ ▾ Fast tasks                                │
│ · Calendar    │ ▸ Heavy reasoning                           │
│ · Composer    │                                             │
│               │ Assignments                                 │
│ APP           │ classifier:  [Fast tasks ▾]                 │
│ · Appearance  │ suggestion:  [Fast tasks ▾]                 │
│ · Language    │ …                                           │
│ · Data        │                                             │
│ · About       │                                             │
│ · Diagnostics │                                             │
│               ├────────────────────────────────────────────┤
│               │ save bar (when dirty)                       │
└───────────────┴────────────────────────────────────────────┘
```

11 tabs across 3 sections.

**A tab or row whose pipeline isn't built yet is hidden, not shown
disabled.** The `retrieval` row in [Assignments](#assignments) stays
hidden until a pipeline reads it; the Calendar
tab arrives with eras (M8.3). Story Settings' override picker hides
the same slot
([`story-settings.md → Agent overrides`](../story-settings/story-settings.md#agent-overrides-empty-by-default)).

## Section split

**GENERATION** — LLM generation configuration (provider instances,
profiles for text models, and the installed embedding models). Image generation is **deferred** —
tracked as its own followup. The agent assignment list reflects this
(no `imageGen` entry).
**STORY DEFAULTS** — values copied into new stories at creation time
(per the
[settings scope policy](../../principles.md#settings-architecture--split-by-location)).
**APP** — general app behavior (theme, language, data ops, about,
diagnostics).

## GENERATION · Providers

**Providers are user-managed instances**, not a fixed list of slots.
The user adds providers as they want, can configure multiple
instances of the same type (e.g., separate work + personal Anthropic
keys, or two OpenAI-compatible endpoints pointing at different
local Ollama installs).

Seven provider **types** available in v1:

- **Anthropic** — `/messages`
- **OpenAI** — the Responses API (`/responses`)
- **Google** — Gemini
- **OpenRouter** — has model capability flags (reasoning, structured
  output). Surfaced in [Onboarding](../onboarding/onboarding.md#step-2--pick-your-provider).
- **NanoGPT** — has model capability flags. Surfaced in
  [Onboarding](../onboarding/onboarding.md#step-2--pick-your-provider).
- **NVIDIA NIM** — free-tier hosted inference. Surfaced in
  [Onboarding](../onboarding/onboarding.md#step-2--pick-your-provider).
- **OpenAI-compatible** — catch-all for Ollama / LM Studio / any
  endpoint speaking OpenAI's chat shape (user supplies endpoint URL)

### Provider list

Empty by default after install (until
[Onboarding](../onboarding/onboarding.md#cross-cutting-decisions)'s
exit writes one, or the user skips and adds one here directly). Each
configured provider renders as a collapsible row:

```
[+ Add provider ▾]              ← type picker

▾ Anthropic   [Anthropic]   ⭐ default            [⋯]
  display name:   [Anthropic]
  api key:        [•••••a3f]  [Edit] [Test]
  ▸ Endpoint override
  ▸ Custom headers
  ─────
  Models   12 cached · 2h ago · ⟳
  ▾ Text models · 12
    ★ claude-sonnet-4-7    🧠 ⚙ 🔧   200k
    ★ claude-opus-4-7      🧠 ⚙ 🔧   200k
    View all 12 models →
    + Add custom model id
  ▸ Embedding models · none

▸ Anthropic (personal)   [Anthropic]              [⋯]
▸ OpenRouter (work)      [OpenRouter]             [⋯]
▾ Ollama (local)         [OpenAI-compatible]      [⋯]
  endpoint:       http://localhost:11434/v1   ← required, not collapsed
  api key:        (empty — optional)
  …
```

Each provider carries:

- **Display name** — user-chosen, shown in dropdowns and assignments.
  Defaults to the type name, with a `(N)` suffix when that name is
  already taken (`Anthropic`, `Anthropic (2)`, etc.); a renamed first
  Anthropic leaves the next one plain `Anthropic`.
- **Type badge** — small chip in the card header next to the display
  name. Shows the underlying provider type so the user always knows
  what each instance is regardless of its display name.
- **API key** — masked. Edit / remove actions inline. Optional
  `Test` button hits the provider's `/models` or auth endpoint to
  verify connectivity.
- **Endpoint override** — collapsed by default; users don't need to
  think about endpoints for native types (Anthropic, OpenAI, Google,
  OpenRouter, NanoGPT). Expand only to override (proxy, regional
  endpoint, etc.). **Exception**: OpenAI-compatible type renders the
  endpoint inline (not collapsed) since it's required — there's no
  default URL for "any compatible endpoint." Changing or clearing a
  provider's normalized endpoint (`trim`, trailing slashes stripped)
  atomically clears `cachedModels` and `cachedAt` (dropping stale
  detected windows, `toolCalling`, and probed `embeddingDim`, plus its
  truncation-toast session dedupe entries) while preserving user
  overrides (`contextWindowOverrides`, `capabilityOverrides`),
  `customModelIds`, and `favoriteModelIds`.
- **Custom headers** — optional key/value pairs for proxy auth or
  custom routing. Collapsed by default. A header change doesn't clear
  `cachedModels`, unlike an endpoint change: a gateway that routes by
  header to an upstream of another dimension then fails every embed's
  size check loudly, where a wipe and the
  [run-time probe](../../../memory/retrieval.md#capability-flags--provider-side)
  would store that upstream's vectors silently. `Clear model cache` is
  the deliberate reset.
- **Embedding batch limit** — collapsed disclosure below Custom headers,
  rendered only on embedding-capable provider types
  (`providerTypeSupportsEmbedding`: OpenAI-compatible alone in v1;
  omitted on every native type). Summary shows the configured figure when set
  (`▸ Embedding batch limit · 8,192 tokens`). Expands to one
  positive-integer numeric `Input` (**Max tokens per request**, placeholder
  `64,000 (default)`), writing `providers[].embedBatchTokenLimit`
  (clearing deletes the key back to the 64,000 default; survives catalog
  refreshes and endpoint edits). Helper text notes that counts are
  estimated with `o200k_base`, batches also cap at 96 items per request,
  lowering it accommodates tight self-hosted servers (e.g. `llama.cpp
-b 8192`), and a single item over the limit is still sent alone.
  Participates in the tab's Save / Discard session.
- **Models** — visible list defaults to **favorites only** (a curated
  short-list of the user's working set). Below it: a `View all N
models →` toggle that expands to a search + filter view of the
  full catalog. Necessary for gateway providers like OpenRouter
  where 300+ models would be unusable as a flat list.
  - **Favorites section** — visible while `View all` is closed. Short
    by design; this is the user's quick-access set. Opening `View all`
    puts the full list, favorites first, in its place, so no model
    shows twice.
  - **View all expanded** — search input (filter by name) + filter
    chips (`🧠 reasoning`, `⚙ structured` and `★ favorites only` on
    Text models; `★ favorites only` alone on Embedding models) +
    scrollable list. Virtualized for large catalogs per
    [patterns → Large lists](../../patterns/lists.md#large-lists--virtualization-rule)
    (OpenRouter ships 340+ models). Favorites float to the top of the
    unified list.
  - **Per-row actions** — favorite star (☆ / ★), capability badges
    (🧠 reasoning, ⚙ structured output, 🔧 tool calling; every text row
    carries all three, in the on, off and (on `🔧` only) unknown
    states of [the badge table](#models--split-by-capability)), the
    [context-window chip](#context-window) on text models, and `×` on
    custom ids alone, whether or not the catalog also lists the id. A
    row whose id isn't a custom id has no `×`: the next refresh would
    list it again. Removing a custom id keeps its favorite and
    overrides, which are keyed by model id. It also drops the id's
    cached entry when the last fetch didn't list it (a dimension probe
    appended it, or a refresh kept it only because the id is custom),
    so the row goes at once; an entry the last fetch listed stays, and
    its row with it, now without `×`. For 200 ms after the star, a
    badge or `×` changes which rows the section shows or their order,
    those controls in that section ignore presses, so a double-click's
    second click can't act on the row that moved under it; rows a
    refresh or probe moves on its own start no such pause.
  - **Threshold for showing "View all"** — a section of at most 10
    models (e.g., a local Ollama instance with 3 models) skips the
    favorites/all distinction and shows its full list inline; each
    section counts on its own. The smart pattern only earns its weight
    when the catalog is non-trivial.
- **Add custom model id** — always available below the model list,
  except in a native card's Embedding section, where no type embeds.
  For fine-tunes / local models / anything the provider's `/models`
  endpoint doesn't list. Especially relevant for OpenAI-compatible
  where auto-discovery may be limited or unreliable.

### OpenAI-compatible — variations

The OpenAI-compatible type differs from the others:

- **Endpoint required** — surfaced inline (not collapsed). User must
  fill it (`http://localhost:11434/v1` for Ollama, custom URL for
  any other compatible endpoint).
- **API key optional** — local servers typically don't authenticate.
  Empty key allowed; field shows `(empty — not required)`.
- **Capability data unavailable** — no provider-level capability
  flags. Structured output's `In the prompt` works on any server;
  the reasoning control shows with the `capability data unavailable`
  info text. User can set either per profile if they know the model
  supports it.
- **Context window often unknown** — most compatible servers publish
  no usable figure, and several cut an overlong prompt silently, so
  the [context-window chip](#context-window) reads `ctx ?` until the
  user sets it.
- **Custom model id is more prominent** — auto-discovery may return
  no models or partial lists; manual entry is the primary path.

### Models — split by capability

Each provider's models surface as **two collapsible sections**
within its card:

- **Text models** — chat-completion / instruct models. Consumed
  downstream by Profiles (narrative + agent profiles).
- **Embedding models** — embedding-capable models. Consumed
  downstream by the Embedder default selector in Memory tab.

Both sections **default collapsed** showing only their head row
(name + count). The user expands a section to see the model list,
favorites/full/search affordances, and add-custom-id (not under a
native card's empty Embedding section). One `/models` call returns
both categories, so refresh is one control per provider, not per
section: the card's `Models` row above the two heads carries the
cache age (or that no list is fetched yet) and `Refresh`, which
fetches both categories at once and shows a failure on that row.

Only an OpenAI-compatible provider embeds in v1. On every other type
the Embedding models head shows `Embedding models · none` and the
expanded body has an empty state saying this provider type doesn't
embed in this version
([`parked.md → Embedding through a native provider type`](../../../parked.md#embedding-through-a-native-provider-type)).
A model classified as embedding on such a card shows in neither
section. The section isn't hidden — explicit empty surface is more
discoverable than a missing one.

Both sections are populated from the same `/models` endpoint at
fetch time; detected capability metadata lives in
`app_settings.providers[].cachedModels[].capabilities` (detected and
probed facts only), while all user overrides live in the sibling
`capabilityOverrides[modelId]` map beside `contextWindowOverrides`
([`data-model.md → App settings storage`](../../../data-model.md#app-settings-storage)).
`resolveModelCapabilities` merges `{ ...detected, ...override }`, so
user overrides survive catalog refreshes and endpoint wipes and apply
identically to `customModelIds`. Capabilities are detected from the
provider but always user-overridable (per the global pattern; some
providers report inconsistently, custom endpoints may run models the
provider's metadata doesn't recognize).

**A custom id lands in the section it was added in.** Under
**Embedding models**, `+ Add custom model id` stores the id with
`capabilityOverrides[id].embedding = true` in the same write, whatever
detection says. Under **Text models** the id is stored alone when it
resolves as text. When it resolves as embedding (detected, or through
an override left from an earlier add), the `embedding` override is
first changed so it resolves as text (the key deleted where detection
says text, `false` stored where detection says embedding), and the id
is added after it, so a failed second write leaves no row in the
wrong section. This is also how a listed model that detection files
under Embedding moves into Text.

**Capability badges per category.** Each model row shows the
capability badges relevant to its category as small clickable
chips. User overrides persist in `capabilityOverrides[modelId]`;
disabling a detected-on flag stores an **explicit `false`** so future
refreshes do not re-enable it, while deleting the override key (and
pruning empty per-model override objects) inherits detection again.
All three Text badges (`reasoning`, `structuredOutput`, `toolCalling`)
read a flag detection didn't report as **unknown**, as the
[model settings form](../../patterns/model-settings.md) and the wire
do, so they click the same way. When detected is `undefined`, clicking
cycles `unknown` (no override) → `user-on` (`true`) → `user-off`
(`false`) → `unknown` (delete key), so `false` is storable for a
provider that never detects the flag; that is what reaches the form's
`Reasoning: not supported` and `Native`'s sent-anyway hint there. When
detected is `true`, clicking toggles `detected-on` ↔ `user-off`
(`false`); when detected is `false`, it toggles `detected-off` ↔
`user-on` (`true`). Unknown and `false` differ in what they do:
`toolCalling` unknown lets a close run and `false` blocks it at
pre-flight; `reasoning` `false` sends no reasoning field. Visual state
distinguishes **detected-on** (filled), **user-overridden-on**
(filled, marked), **off** (outline), **user-overridden-off** (outline,
marked — suppressing a detected-on flag or explicitly marking a flag
off), and **unknown** (dashed outline)
([Detection](../../../architecture.md#detection)).

| Category         | Badge | Capability                                                                                                                                                                                      |
| ---------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text models      | 🧠    | `reasoning` — model exposes thinking-tokens API                                                                                                                                                 |
| Text models      | ⚙     | `structuredOutput` — model supports the JSON-schema / structured-output mode                                                                                                                    |
| Text models      | 🔧    | `toolCalling` — model takes native tool calls, which chapter close needs                                                                                                                        |
| Embedding models | 🪆    | `matryoshkaSupported` + `matryoshkaDims` — model trained for representation truncation (per [`retrieval.md → Matryoshka effective dim`](../../../memory/retrieval.md#matryoshka-effective-dim)) |

**Matryoshka editor (Popover / Sheet).** Unlike the 1-click Text
boolean chips, `🪆` on an Embedding model row (listed or custom) opens
a [Popover](../../patterns/overlays.md) on desktop/tablet (a bottom
Sheet on phone) — mirroring the [context-window](#context-window)
editor and committing independently without dirtying the Providers
save bar. Tooltip states match the badge vocabulary:
`Matryoshka · <rungs> (detected)`, `Matryoshka · <rungs> (set by you)`
(or a warning tooltip when a later probe reveals all configured rungs
are `≥ nativeDim`), `Matryoshka — click to configure`, and
`Matryoshka disabled by you — click to configure`.

Inside the Popover/Sheet:

- **Native dim row** — shows `Native dim: <N> (probed)` when
  `embeddingDim` is cached, or `Native dim: not probed` with an inline
  `Probe now` button calling `probeProviderEmbeddingDim` (`dim: null,
truncation: null`). A successful probe persists `embeddingDim`
  immediately and re-validates the draft rungs; a failure surfaces the
  typed error inline without closing or clearing draft input, or as a
  toast when the editor closed before it failed. Disabled
  with `Save provider changes before probing` while the provider card
  has unsaved endpoint, API-key or custom-header edits.
- **Enable switch + assertion disclaimer** — `Supports Matryoshka
truncation` (`SwitchRow`) paired with muted warning copy: _"Only
  enable if this model was trained for Matryoshka representation
  learning. Truncating a non-Matryoshka model silently degrades
  retrieval quality."_
- **Supported dimensions input** (shown when the switch is on) — text
  input (`e.g. 256, 512, 1024`) seeded from effective
  `matryoshkaDims`, parsing comma- and/or whitespace-separated
  positive integers, deduplicated and sorted ascending on save.
  - **At least one valid rung is required** to save with Matryoshka
    enabled (there is no `[512, 1024, 2048]` fallback).
  - When `embeddingDim` is known, every rung must be strictly
    `< embeddingDim` (entering `≥ embeddingDim` blocks `Save` with
    inline copy noting `Native` is included automatically).
  - When `embeddingDim` is not yet probed, positive integers are
    accepted for offline configuration with a muted hint that
    dimensions `≥ native` will be ignored once probed; reopening the
    popover after a probe highlights any now-invalid rungs immediately.
- **Footer actions** — primary `Save` (disabled while invalid or
  unchanged; toggling off + `Save` clears `override.matryoshkaDims`
  and writes explicit `matryoshkaSupported: false` if detected-on, or
  deletes the override if undetected), plus a state-dependent
  secondary action when a user override exists: `Reset to detected`
  (when detected Matryoshka metadata exists) or `Clear` (when none
  exists), deleting both keys and pruning empty override objects.

Actual per-story dim selection happens in
[App Settings · Memory](#memory) (default for new stories) and
[story creation](../wizard/wizard.md#memory-cost--matryoshka-effective-dim);
Providers is the capability-assertion layer.

### Context window

Each text model row carries a **window chip** after its capability
badges: the model's context window, which every generation call is
checked against
([`architecture.md → Model context window`](../../../architecture.md#model-context-window)).
It reads in the badges' visual states:

- **Detected** (filled), e.g. `64k`: the server published it.
- **Set by you** (filled, marked): the user's figure, which wins over
  a detected one.
- **Unknown** (outline), `ctx ?`: no check runs for this model. Kept
  visible on purpose: on a server that cuts an overlong prompt
  silently, the user's figure is the only check, so its absence has
  to show before anything fails.

Clicking the chip opens a [Popover](../../patterns/overlays.md) (a
Sheet at phone width) with a number input, the detected value when
there is one (`Server reports 65,536`), and a secondary action matching
the current state: **`Reset to detected`** when a user override is set
over a detected value, **`Clear`** when a user override is set with no
detected value, or **`Clear detected`** when only a detected value is
present (deleting `cachedModels[i].capabilities.contextWindow` back to
`ctx ?` so a stale router figure can be dropped without hardcoding an
override). Custom model ids carry the chip too: their figure is stored
by model id on the provider, not on the catalog row. A write holds the
editor open while it runs; one that fails shows its error in the
editor, or as a toast when the editor closed before it failed. One that
lands closes the editor unless the figure was edited meanwhile. Until
the user edits, the field shows the stored figure, so a write landing
under a reopened editor shows in it.

Lowering a figure below the model's maximum caps every role using the
model: narrative calls and periodic classifier passes past it are
refused rather than shortened, and a refused pass holds up the story's
turns
([`classifier.md → Failure policy`](../../../memory/classifier.md#failure-policy)).
A small window also splits a chapter close into parts, which can lower
its quality, since no single call then sees the whole chapter
([`chapter-close.md → Parts`](../../../memory/chapter-close.md#parts)).

Embedding model rows carry an **input-window chip** in place of the
context-window chip: the
longest input the endpoint accepts, `maxInputTokens`, which no server
publishes, so it is the user's figure only
([`retrieval.md → Capability flags — provider-side`](../../../memory/retrieval.md#capability-flags--provider-side)).
Set, it reads as set by you; unset, it shows as unknown, never as the
8,192 the embedder assumes meanwhile, which is not the endpoint's
answer. Clicking it opens the same Popover or Sheet with a positive whole-number input and `Clear`, writing
`capabilityOverrides[modelId].maxInputTokens` and committing on its
own.

**Deep-link routing (`Set window`).** Every `Set window` surface
(reader failure entries, `ai_reply` window cut-off notices, suggestion
strip failures, Story Settings · Memory, the window line of a profile
card's [model settings form](../../patterns/model-settings.md#fields),
and the truncation toast)
pushes `/settings?tab=providers&providerId=<id>&modelId=<id>&edit=window`
(or `/settings?tab=providers` when a legacy pre-M7.1 entry has no
`modelRef` and its fallback slot is unconfigured). Providers consumes
the params once on landing: if the provider exists and `modelId` is in
**Text models** (a cached or custom id not classified as
embedding), it expands the provider card and **Text models**
(and `View all` when the row isn't shown inline), scrolls to
`modelId`, and opens its
window Popover/Sheet; if the provider exists but `modelId` is not in
**Text models**, it expands the provider card and shows an
informational toast naming the model and provider; if the provider no
longer exists, it lands on the Providers tab with an informational
toast. A link that also carries `add=1` takes the landing and opens no
type picker. The landing ends where it stands once the user scrolls,
types or presses: it neither scrolls nor opens the editor after that,
and the card it opened stays open. A Profiles landing ends the same way.

### Override semantic — trust-the-user

Capability overrides are trust-the-user. Auto-detection is
advisory; the user may override either direction (mark a
claimed-supported capability as off, or force-on a capability the
provider didn't advertise). The app makes requests as-configured
and surfaces whatever the provider returns. No runtime capability
pre-check, no probe call, no override-time warning dialog — providers
themselves are unreliable about capability reporting, so we don't
pretend we can validate intent. A generation call's
[context window](#context-window) is the one model figure checked
before the call, and it enforces the user's own visible value rather
than second-guessing it.

If a request later fails for what looks like a capability mismatch,
the provider-error mapper does best-effort keyword matching against the
response body for the three capabilities a request carries — `thinking`,
`reasoning`, `effort` or `budget_tokens` for reasoning, `response_format` or
`json_schema` for structured output, `tool_choice`, `tool choice`,
`tools` or `tool use` for tool calling — and, when the request as sent
carried the capability named (the call's `customJson` keys included),
threads the capability and the matched
word through
`PipelineError.provider.possibleCapabilityMismatch` (see
[`generation-pipeline.md → Fatal error categories`](../../../generation-pipeline.md#fatal-error-categories)).
The error surface phrases it as a hint, never an assertion, because
provider error strings aren't standardized. It points at the two places
the capability lives: the profile's per-call setting (the reasoning
level, the structured-output option), which its `Fix profile` opens, and
the model's badge on this tab. Under a story's override both read the
override's instead
([`generation-pipeline.md → Cut-off replies`](../../../generation-pipeline.md#cut-off-replies)).

### Model fetching strategy

- **Refresh on app launch** — automatic on startup, **staggered**
  across configured providers to avoid hammering the network with
  parallel calls: one provider at a time, in stored order, each
  starting once the last has settled. A provider with no key whose
  catalog needs one (Anthropic, OpenAI, Google) is skipped, as is an
  OpenAI-compatible provider with no endpoint.
- **Manual refresh** per provider, via `Refresh` on the card's
  `Models` row: one fetch fills both the Text and the Embedding
  section.
- **Cached results persisted** in SQLite alongside provider config;
  survive restarts even when offline.

### Provider menu (⋯)

- **Rename** — change display name.
- **Set as default** — moves the ⭐ to this provider; replaces the
  current default (one default total). Triggers update of any
  "App default" sentinel resolutions. Refused, writing nothing, once
  the provider is no longer stored (a delete landing first).
- **Clear model cache** — non-destructive (no confirmation dialog).
  Clears `cachedModels` and `cachedAt` on this provider (dropping
  stale detected `contextWindow`, `toolCalling`, and probed
  `embeddingDim` after a same-URL server swap or a custom-header change
  that routes to another upstream, and resetting this
  provider's truncation-toast session dedupe) while preserving
  `contextWindowOverrides`, `capabilityOverrides`, `customModelIds`,
  and `favoriteModelIds`.
- **Remove** — confirmation flow per the
  [deletion-semantics design](../../../data-model.md#app-settings-storage),
  driven at dialog-open time by `inspectProviderDeletion(providerId, db)`
  (one recency-ordered SQLite scan over non-draft `stories`,
  `WHERE status <> 'draft' AND settings IS NOT NULL`, ordered by
  `COALESCE(last_opened_at, updated_at) DESC, updated_at DESC, id ASC`,
  parsing raw `settings` JSON defensively with plain property guards so
  malformed blobs degrade rather than failing deletion) and re-checked
  on write by `deleteProvider(providerId, ctx)`. Both dialog shapes are
  [AlertDialog](../../patterns/alert-dialog.md) consumers:
  - **Blocker dialog** (single `OK` action) when any active default or
    active embedder pointer references this provider (`default_provider_id`,
    app-level `embedding_provider_id` while `embeddingBackend === 'provider'`,
    or any active/archived story with `settings.embeddingBackend === 'provider'`
    and `settings.embedding_provider_id` matching this provider; interrupted
    swap targets in `embedding_swap_provider_id` do not block, since
    [`SwapResumeDialog`](../../../memory/retrieval.md#model-swap-ux)
    pre-flights and cancels them cleanly, and a swap's final write
    refuses a provider no longer stored, leaving the marker for that
    pre-flight to cancel). Per-story embedder blockers
    name up to 3 affected stories in recency order (`+<K> more` for any
    remainder; blank title falls back to `Untitled story`). When multiple
    blockers fire together, they render as a bulleted list inside
    `AlertDialogDescription` so the user sees every anchor up front;
    copy points at the relevant surface (App Settings → Providers →
    Default, App Settings → Memory, or Story Settings → Memory) with no
    inline "fix this for me" shortcut.
  - **Confirm-with-impact dialog** otherwise — title
    `Delete provider "<displayName>"?`, destructive CTA
    `Delete provider`, `Cancel` default focus. Walks
    `app_settings.profiles[]` for profiles whose `modelRef.providerId`
    matches (no `default_models` walk — that constant
    [lives in code](../../../data-model.md#app-settings-storage),
    references provider types not instance ids, and has nothing to
    dangle) and inspects the single `stories` scan for non-draft stories
    (active or archived) where any `STORY_OVERRIDE_TARGETS` slot in
    `stories.settings.models` has `providerId` matching this provider
    (deduplicated per story, preserving recency order). When both counts
    are 0, collapses to a plain confirmation (_"This can't be undone."_).
    Otherwise renders inside `AlertDialogDescription` (nested `Text` with
    `\n` breaks per
    [`alert-dialog.md → Body text`](../../patterns/alert-dialog.md#body-text)),
    omitting whichever bullet is 0:
    - `<N> model profile(s)` — their model selection will fail at next use.
    - `<M> story / stories` with model overrides, naming up to 3 titles
      in recency order with `+<K> more` for any remainder (matching the
      embedder-blocker format; blank title → `Untitled story`) — their
      overridden slots will fail at next use.

    After confirm: `deleteProvider` removes only the provider from
    `app_settings.providers[]` with zero mutations to `profiles[]` or
    `stories.settings.models`. Profile references stay as data and
    surface as warning-Tag indicators on this surface + the story
    list's profile-errors banner + `provider-missing` at pre-flight; story model
    overrides stay intact (preserving their `ModelSettings`), render as
    broken rows on Story Settings → Models (`×` to clear; re-picking
    keeps settings), and fail `override-provider-missing` at pre-flight
    with `Fix story override`. No auto-delete, no fallback re-pointing.

  The removed provider's unsaved edits on its card leave the Providers
  session with it ([Save session](#save-session)): the save bar stops
  counting the card and the tab's next Save writes nothing for that
  id. `Cancel`, the blocker and a failed delete keep them.

### Default provider

One configured provider can be marked default (⭐ badge on the row).
Set during [Onboarding](../onboarding/onboarding.md#what-gets-seeded-silently),
editable here. The first provider added becomes the default when none
is set
([`data-model.md → App settings storage`](../../../data-model.md#app-settings-storage)). The default provider seeds the Narrative profile model and
"Reset to defaults" actions across the rest of the app.

**Cannot be deleted while default.** The Remove action surfaces the
blocker dialog ("It's the default provider. Pick a different default
in App Settings → Providers → Default before deleting it."). User must
move ⭐ to another provider in this same surface, then retry. Mirrors the deletion-semantics design
linked above; the `providers[].length ≥ 1` invariant falls out for
free.

### Storage

API keys live in SQLite per the data strategy. Encryption at rest is
a tracked followup; surfacing it in the wireframe would be premature.

## GENERATION · Profiles

The complex tab. Three vertical zones; narrative dominates the
viewport top, agent profiles are a manageable accordion below,
assignments anchor the bottom.

### Narrative profile (always present)

Always visible at the top, "big" — narrative is the storyteller, the
single most-edited profile. Always present: a fresh install, a skipped
onboarding or a reset with no defaults leaves it with no model, and
its card shows `No model selected` until one is picked
([Per-profile error states](#per-profile-error-states)). It has no
`⋯` menu, so nothing deletes it; it can be reconfigured.

Its fields are the
[model settings form](../../patterns/model-settings.md#fields) for a
narrative profile: model, temperature, max output, reasoning, timeout
and custom JSON. The model picker sets `modelRef: {providerId, modelId}`.

### Agent profiles

User-creatable, named, with description. Listed as a collapsible
[Accordion](../../patterns/accordion.md) (card-style composition —
each profile is its own bordered card), collapsed by default except a
profile just created and the profile a settings link lands on; a card
opens on create as panel state, which lasts while App Settings stays
open (switching tabs keeps it) and resets when App Settings closes.
Each card holds the profile's name and description
fields, then the
[model settings form](../../patterns/model-settings.md#which-fields-an-owner-shows)
for an agent profile.

`+ New profile` opens a dialog with a name and a description. The name
is required and unique among the profiles, compared trimmed and
ignoring case (on a card, against the other profiles' names as they
will be saved, a drafted rename included). `Create` writes the profile
at once, an agent profile with no model and no settings, and opens its
card with the picker showing `No model selected`. The profile `⋯` menu
offers:

- **Rename** — opens the card and focuses its name field; the new name
  is a draft, saved with the tab.
- **Duplicate** — copies the saved profile at once under
  `<name> (copy)`, counted up (`(copy 2)`, …) when that name is taken.
  Disabled, with its reason, while the card has unsaved edits.
- **Delete** — permitted even when agents are assigned to the profile,
  per the
  [deletion-semantics design](../../../data-model.md#app-settings-storage):
  the confirm-with-impact dialog enumerates affected agents by name,
  of the rows [Assignments](#assignments) shows, those whose stored
  assignment is this profile, or, when no row stored or drafted names
  it, says no agent on the tab uses it. On confirm every
  assignment naming the profile is **unset** (not auto-reassigned to
  another profile, not falling back to narrative), so the assignment
  of an agent without a row (`retrieval`) is unset
  silently, unnamed in the dialog. A stored row
  whose unsaved pick names another profile keeps that pick, and the
  dialog says so. A row that names the profile only in the unsaved
  Assignments draft gets its own line: the unsaved pick is dropped, and
  the row goes back to its stored profile, or to No profile assigned
  when nothing is stored. Affected agents surface as "No profile
  assigned" in the Assignments section and as system-entry errors at
  next pipeline use. While the delete runs both buttons disable and
  the dialog stays; a failure shows `Couldn't delete the profile.`
  inline. The delete is bound to the agents the dialog named: when the
  stored assignments of the rows Assignments shows no longer match,
  the delete is refused with nothing written, and the dialog shows the
  impact as it now stands with
  `Its assignments changed since this opened. Check the list above, then delete again.`
  A delete that finds the profile already deleted elsewhere closes as
  done.

**Names are unique when written, too.** `Create`, Duplicate and a Save
carrying a rename each refuse, with nothing written, a name another
stored profile has, compared trimmed and ignoring case, so two writes
made from out-of-date views can't both land one name, short of names
differing only in non-ASCII case
([App settings storage](../../../data-model.md#app-settings-storage));
a swap within one Save still writes. The refusal reads as the name being
taken: New profile's dialog stays open with the fault on its name
field, Duplicate toasts that another profile has the name, and a
refused Save keeps its drafts while the card shows its name-taken fault
([Save session](#save-session)).

**Default agent profile set** seeded by
[Onboarding](../onboarding/onboarding.md#what-gets-seeded-silently)
and by the page-level [`Reset to defaults`](#reset-profiles-to-defaults)
action — both source from the
[`PROVIDER_DEFAULTS` code constant](../../../data-model.md#app-settings-storage).
Anthropic, OpenAI, Google, OpenRouter and NanoGPT have an entry;
NVIDIA NIM and OpenAI-compatible have none and take the no-defaults
path. Each entry seeds the narrative profile (reasoning unset),
`Fast tasks` (routine agents, reasoning `low`) and `Heavy reasoning`
(`lore-mgmt` at chapter close, reasoning `high`), every other setting
unset. The model ids live in the constant: they change faster than
these docs. User can rename / delete / extend after seeding.

### Assignments

Each agent's row is a dropdown over the agent profiles, by name. A row
whose assignment is unset, or names a profile no longer stored, reads
`⚠ No profile assigned`; with no agent profiles at all, it says to
create one. Save writes each changed row on its own. Agents currently
in the system:

- `classifier` — every reply
- `suggestion` — next-turn suggestion pane
- `lore-mgmt` — chapter close, and a chapter's `Regenerate summary`. A
  warning shows here when the model of the profile the row holds, as
  drafted on its card, resolves `toolCalling` off, the user's capability
  override included, since a close can't start on it; an unknown flag
  shows none
  ([`chapter-close.md → Tool calling`](../../../memory/chapter-close.md#tool-calling)).
- `retrieval` — retrieval phase; hidden until a pipeline reads it
  ([Layout](#layout))
- `wizard-assist` — story-creation wizard AI-assist calls

Default assignment seeded by
[Onboarding](../onboarding/onboarding.md#what-gets-seeded-silently)
and by the page-level [`Reset to defaults`](#reset-profiles-to-defaults)
action — both source from
[`PROVIDER_DEFAULTS`](../../../data-model.md#app-settings-storage).
Every entry's matrix: all → `Fast tasks` except `lore-mgmt` →
`Heavy reasoning`, `retrieval` included, inert until
a pipeline reads it.

Image generation is **deferred** as a feature; no `imageGen` agent
entry until the feature lands. Tracked in
[`parked.md → Image generation`](../../../parked.md#image-generation).

### Reset Profiles to defaults

Single page-level action — `Reset to defaults` button at the top
of the Profiles tab, right-aligned next to the tab title. Re-seeds
both `app_settings.profiles[]` AND `app_settings.assignments` from
[`PROVIDER_DEFAULTS`](../../../data-model.md#app-settings-storage)
keyed on the current `default_provider_id`'s provider type. Wipes
any user-added agent profiles plus the entire assignment matrix
in one transaction.

Gated behind an [AlertDialog](../../patterns/alert-dialog.md)
confirm. Dialog body enumerates impact: how many current profiles
will be discarded, that all current assignments will be replaced,
and which provider type the new defaults source from. Destructive
CTA copy: `Reset Profiles`. Cancel is the safe default. While the
reset runs both buttons disable and the dialog stays
([`alert-dialog.md → Busy`](../../patterns/alert-dialog.md#busy)); a
failure shows inline. `Reset to defaults` itself is disabled, with its
reason, while the tab has unsaved edits: a reset replaces every row a
draft names.

The reset is bound to what the dialog showed: the default provider
(its id, its type and the model ids it can check, below) and the
profiles it counted. When the stored settings differ, the reset is
refused with nothing written, and the dialog shows its copy as the
settings now stand with
`Your profiles or default provider changed since this opened. Check the details above, then reset again.`

**When the default provider has no `PROVIDER_DEFAULTS` entry**
(`openai-compatible`, where the right model varies per deployment, and
`nvidia-nim`), the action still runs but the result is a single
narrative profile with no model + empty assignments. The dialog warns
explicitly that the type has no recommended defaults: the reset clears
every agent profile and assignment and starts the narrative profile
over, with no model and no settings, to configure by hand afterwards. Destructive CTA copy
stays the same. **No default provider set** takes the same path, with
its own copy saying no default provider is set.

A role whose recommended model is absent from the provider's fetched
list seeds its profile without a model (`No model selected`); with no
fetched list the defaults seed as written
([`data-model.md → App settings storage`](../../../data-model.md#app-settings-storage)).
So the dialog adds a line saying the profiles whose model the provider
doesn't list will seed without one only when the provider has a
fetched list and an entry's model is in neither its listed models nor
its custom ids; with no fetched list it adds nothing.

The button mirrors the standard
[`Reset to defaults` semantic](../../../data-model.md#app-settings-storage)
that `default_provider_id` documents as seeding "Narrative + 'Reset
to defaults' actions across the rest of the app." This is the
Profiles surface's specific affordance for that semantic.

### Per-profile error states

Profiles render their own error state when broken — red border /
error icon / inline error text, on the card's head and envelope, the
narrative card's included. Read from the saved profile, a card shows
the first of these that applies:

1. "No model selected" — the profile has no `modelRef`.
2. "Provider missing" — the profile's `modelRef.providerId` references
   a deleted provider (per the
   [deletion-semantics design](../../../data-model.md#app-settings-storage)).
3. "Provider key missing — open Providers" — the provider's type needs
   a key (every type but OpenAI-compatible, whose key is optional) and
   its key is empty; `open Providers` switches to the Providers tab.
4. "Model `gpt-4o` no longer in provider's catalog" — only when the
   provider has a fetched list to check against, the same test the
   [model picker's](../../patterns/provider-model-picker.md#trigger)
   broken mark uses, so a card and its picker agree. A provider with
   no fetched list marks nothing, and a model among the provider's
   custom ids counts as listed.

Agent rows in **Assignments** likewise carry a warning indicator when
`assignments[agentId]` is unset or names a profile no longer stored:
"⚠ No profile assigned" in place of the profile name; the row's
dropdown picks a profile.

The [ProviderModelPicker](../../patterns/provider-model-picker.md)
trigger renders its own broken-state Tag inline when the model
reference is the broken element — `⚠ Provider missing` or
`⚠ <modelId>` depending on which side broke — composing within the
profile card's overall red-border envelope. Both render together;
the card's envelope says "this profile is broken," the picker's
trigger Tag says "specifically, the model reference." The card's
state reads the saved profile; the trigger's Tag follows the unsaved
model.

App Settings shows these states on the cards and rows themselves and
hosts no banner. The aggregate `N problems in Profiles need attention`
banner (N is broken profiles plus unset assignments) lives on the
[story list](../story-list/story-list.md#banner--ai-configuration),
per [`banners.md`](../../patterns/banners.md#variants); its action
deep-links here to the first error in the tab's order: a broken
profile's card, scrolled into view, the narrative card first and then
the agent profiles in stored order (a missing key among them: the card
names it and links Providers), else the first unset agent's row in
Assignments.

### Custom model id + favorites + fetch refresh

Power-user features owned by the
[ProviderModelPicker primitive](../../patterns/provider-model-picker.md):

- **Add custom model** — sticky-footer composer at the bottom of
  the open picker. `modelId` input + `Under:` provider dropdown +
  Add. Stored as `app_settings.providers[].customModelIds`. Custom
  entries render as ordinary rows inside the assigned provider's
  section.
- **Favorites** — `⭐` toggle on each row; favorited models surface
  in a cross-provider Favorites section pinned at the top of the
  picker. Stored as `app_settings.providers[].favoriteModelIds`.
- **Refresh fetch** — a `↻` button directly in each provider
  section's header inside the picker
  ([`provider-model-picker.md → Sections + rows`](../../patterns/provider-model-picker.md#sections--rows)).
  The same affordance also lives on the provider's card in App
  Settings · Providers.

## GENERATION · Embedding models

The place where **installed local models** are managed (install,
test, EP override, remove) plus a **cross-story staleness
aggregate**. Sits under Generation alongside Providers and Profiles
— embedders are infrastructure, not a story default.

**Provider embedders aren't installed; they live on the configured
providers' Embedding models lists in
[Providers](#generation--providers).** The default _selection_
(which embedder — local or provider — new stories inherit) lives
under [Memory](#memory)'s Embedder default card. Three surfaces,
three concerns: Providers fetches and lists provider-side models;
this tab manages local models on disk; Memory selects which one is
the default for new stories.

### Installed local models

Accordion list covering **all** installed local models on disk — both
curated catalog entries and non-catalog installs (`hf-id` and
`custom-import`) surfaced from `InstalledModelInfo`
([`model-management.md → On-disk manifest`](../../../memory/model-management.md#on-disk-manifest-metajson-and-inventory-scan)).
Each row collapsed shows: model id (with source tag `Custom` / `HF` for
non-catalog installs) + dim + size + status icon (`✓` tested-ok / `⚠`
error or missing files / `—` never tested) + overflow handle.
Tapping the row expands to:

- Backend (`local`), native dim (`<dim> dim`, read from `meta.json` or
  catalog backfill), and on-disk folder reference.
- Last-tested timestamp + last test outcome, from the model folder's
  `last-test.json`
  ([`model-management.md → Storage layout`](../../../memory/model-management.md#storage-layout)).
  Only `Test embedder` writes it, so a fresh install or a reinstall
  reads `Never tested` until tested.
- `[Test embedder]` button — runs init + smoke-test embed using
  `installed.dim` (disabled when files are missing or `meta.json` is
  corrupt).
- `Execution provider` picker, shown only where the platform's runtime
  offers more than one execution provider
  ([`model-management.md → Execution providers per platform`](../../../memory/model-management.md#execution-providers-per-platform));
  with one there is nothing to pick. It starts from the model's
  `runtime.json` EP when the platform offers it, else the catalog's
  `default_ep[platform]` for curated entries, else `cpu`. Warning copy
  under it: a wrong choice can crash the app on the next embed. A
  change is tested before it persists: the runtime builds a session
  under the new EP and embeds once, and only on success writes
  `runtime.json` and drops the cached session. A failed or refused
  change (a remove of the model under way) shows its error under the
  picker, which returns to the stored value, and is logged once. The
  pending change and a running `Test embedder` live in an app-wide UI
  store by folder, so neither a failed listing that unmounts the rows
  nor closing and reopening App Settings loses them, and a refusal or a
  result that lands while App Settings is closed shows on reopen; the
  two exclude each other on a row, and a saved pick shows until a
  listing begun after the write lands. Disabled on a damaged install.

A failed listing unmounts the rows and collapses none of them: once a
listing lands, they come back as they were. A row that leaves a landed
listing (a removal, say) comes back collapsed.

Rows carry no `Set as default`: [Memory](#memory)'s card picks the
default embedder.

**Damaged / incomplete installs:** When a folder has `missingFiles`
(any of the 4 core files or recorded `*.onnx_data` sidecars absent) or
`corruptMeta`, the row remains visible with a `⚠ Missing files` (naming
the missing filenames) or `⚠ Damaged install` status, `Test embedder`
disabled, and `⋯ → Remove…` enabled so the user can reclaim disk space
or reinstall cleanly.

Overflow menu (`⋯`) on the collapsed row: `Remove…` (warn-and-confirm;
evicts runtime session caches and deletes the folder per
[`memory/model-management.md → Removal`](../../../memory/model-management.md#removal)).
`Remove…` is refused while the model is in use (same link).

`+ Add model` opens an action picker with three paths. It is disabled
while the installed listing loads or a rescan is pending, since every
path checks collisions against that listing:

- **Curated catalog…** — the pre-vetted catalog entries not yet
  installed (see
  [`memory/model-management.md → Curated catalog`](../../../memory/model-management.md#curated-catalog)),
  each with its size, dim, input window from the catalog's
  `maxInputTokens` (`up to 512 tokens`), tags and description and a
  `Get` that opens the [embedder download dialog](../../patterns/embedder-download.md)
  for the license fetch, the download, and the check against
  pre-known SHA256s.
- **From Hugging Face id…** — power-user path. User types a
  `<namespace>/<model>` id or pastes a Hugging Face URL; the dialog
  resolves the repo at its current commit and validates its files (a
  graph at the root or under `onnx/`, with a `Model file` select when
  there are several; `config.json`, `tokenizer.json`,
  `tokenizer_config.json`; the chosen graph's `*.onnx_data`
  sidecars), then runs the license fetch, the EP picker (where the
  platform offers more than one) with the optional collapsed
  `Advanced` prefixes, the download with the listing's LFS hashes
  checked, and the smoke test that records the dim. Uses the
  [embedder download dialog's custom HF id variant](../../patterns/embedder-download.md#custom-hf-id-variant).
- **Import custom files…** — filesystem-supplied: the platform's file
  picker first (the OS dialog through Electron main on desktop, the
  document picker on Android), then the dialog's confirmation with a
  `Model id`, the EP picker where shown and the collapsed `Advanced`
  prefixes, per
  [`memory/model-management.md → Custom file import`](../../../memory/model-management.md#custom-file-import);
  uses the
  [embedder download dialog's custom-import variant](../../patterns/embedder-download.md#custom-import-variant).
  `+ Add model` is disabled while the picker is open. A cancelled pick
  opens nothing; so does a failed or refused one (on desktop, a file
  inside the embedders folder or one that isn't a regular file), which
  leaves a line under `+ Add model` until the next pick:

  > Couldn't use the picked files: `<error>`

When a Hugging Face id names a catalog entry, the dialog's
`Use curated entry` hands off to that entry's curated dialog (the
[`use-curated`](../../patterns/embedder-download.md#naming-collision-with-curated)
resolution). The handoff waits out a pending rescan, and waits while
App Settings is covered (by Story Settings, say) until it's back in
view; it then checks the collision against the landed listing: an
installed entry opens nothing, any other opens its curated dialog.
When the listing fails, nothing installs, and a line under
`+ Add model` reads, until the listing is ready again:

> The curated download didn't start: your installed models couldn't be read. Retry, then pick it from + Add model.

An install that completes on any path refreshes the list, becomes the
default for new stories when the default backend is local and no local
model is set, and warms the open story's pending rows (the drain, a
warm cache per
[`retrieval.md → Compute lifecycle`](../../../memory/retrieval.md#compute-lifecycle));
a passing `Test embedder` warms them too. All three run once the
install's commit lands, even when App Settings closed while it
committed, and the default check reads the settings at that moment. An
adoption that fails toasts the save failure, and one that lands with a
stale store toasts the stale copy as a warning. Over the story list no
story is open
([Stack-aware Return](../../principles.md#stack-aware-return)), so
neither warm-up warms anything.

### Embedding status — across stories

Cross-story aggregate, under the installed models. Lists every
non-draft story, archived ones included, that has stale embedding rows
on any branch, plus every non-draft story whose embedder config is
broken, or whose embedding settings can't be read, at zero stale rows,
ordered by title. Each row carries the
story's reason and an `Open story settings` action that navigates to
that story's Memory tab (reusing a Story Settings already on the
stack). Counterpart to the per-story view (Story Settings · Memory ·
[Embedder](../story-settings/story-settings.md#embedder)), whose
reasons and lines it shares.

Empty state: `No stories have pending re-embeds.` Otherwise, one
row per listed story:

> **Story Title**
> 12 rows pending re-embed under MiniLM-L6 (lightweight).
> The current embedding model isn't installed on this device.
> `[ Open story settings ]`

- **The headline** reads `N rows pending re-embed under <model>.`, the
  model named as Story Settings names it (a local catalog model's
  display name, any other id raw; `N rows pending re-embed.` when the
  story names none), or `Current embedder unavailable.` for a config
  broken or unreadable at zero rows.
- **The reason** is Story Settings' banner line for the story's
  config: each broken reason's own line, or, for a config that
  resolves, `They embed before their branch's next turn.`, which
  becomes `They embed once the switch finishes or is cancelled.`
  while the story's switch is pending. While the installed models
  load, a local story's reason waits rather than read as not
  installed, and a story with no stale rows appears once its config
  can be judged. If the installed listing failed, that story reads
  `Couldn't check whether this embedding model is installed.` instead:
  never `not installed`, since the scan never said so. A story whose
  embedding settings can't be read reads
  `Its embedding settings can't be read.`, at any count.
- **A failed read.** If the read of the stories' status fails, one muted
  line, `Couldn't read stories' embedding status.`, shows under the
  heading in place of the empty state; any rows already shown stay, no
  longer taken as current. The next successful read clears it.
- **Freshness.** The list re-reads when the tab mounts, when the
  installed listing changes (an install, a removal, an EP change), and
  when App Settings regains focus (back from a Story Settings the list
  opened).

Full design context in
[`memory/model-management.md → Staleness UI`](../../../memory/model-management.md#staleness-ui).

## STORY DEFAULTS

Mirrors the corresponding Story Settings tabs, but configures the
**defaults** that get **copied into new stories at creation time**.
Per the
[settings scope policy](../../principles.md#settings-architecture--split-by-location)
(copy-at-creation): editing these does not propagate to existing
stories.

Memory and Composer save through their tab's session, the lore cap
included; Memory's embedder card writes at once
([Save session](#save-session)).

### Memory

Mirrors Story Settings · Memory's
[Chapter close + Prompt context + Classifier (cadence, piggyback and
mentioned places only) + Retrieval budgets + Keyword retrieval +
Embedder default](../story-settings/story-settings.md#memory-tab)
sections, bound to `app_settings.default_story_settings.*` instead
of `stories.settings.*`. Form components literally reused; only
data binding differs.

Three intentional differences from the per-story version:

- **No classifier status block, no piggyback record, no `Run classifier
now` button.** Those are per-story operational state (live progress,
  failures, a branch's turns, manual override), not seedable defaults.
  The piggyback toggle itself is here, off as shipped, never disabled.
- **No live prompt-baseline estimator under Retrieval budgets.** App
  Settings has no story, branch, scene, or history buffer, so the
  dry-run estimator does not run. The section shows `Budgets: <T> tokens`,
  plus `of <W> default narrative window (before scene, history & prompt
overhead)` when the default narrative profile's model has a known
  window, with a non-blocking warning only if `budgetTotal > W` alone.
- **Embedder default is the selection only — backend toggle plus a
  model picker.** Picker source switches with the backend toggle:
  - **`local`** — lists all **ready** installed local models (curated,
    custom HF-id, and custom file import; excludes damaged/incomplete
    folders) from [Embedding models](#generation--embedding-models).
    Inline `manage →` link routes there for installation / EP override
    / removal. `Test embedder` reads `installed.dim` from
    `InstalledModelInfo`. A stored default that isn't a ready install
    (removed, damaged, or never installed on this device) stays stored
    and reads `<id> — not installed` under the picker, with
    `Test embedder` disabled until a ready model is picked or that
    model is installed again.
  - **`provider`** — lists embedding-capable models grouped by
    provider, sourced from each provider's Embedding models list
    in [Providers](#generation--providers). No separate config
    surface; the picker IS the selection. Selecting a provider model
    runs `ensureProviderEmbeddingDim` **before** committing; while
    probing, shows an inline probing state, and if the probe fails,
    blocks committing and surfaces the typed error inline so no active
    default lands without a cached `embeddingDim`; a failure that lands
    after the card has closed is toasted instead. The commit itself
    refuses, writing nothing, when the provider was removed before or
    while the probe ran (`The provider was removed.`) or its
    endpoint or that dimension moved (`The provider changed while this
ran. Try again.`). The latest pick wins:
    a pick whose probe ends after a newer default write began (a pick
    made after closing and reopening App Settings, or a local pick)
    keeps the dimension it measured and leaves that newer default in
    place. Switching backend
    to `local` or picking a different `(providerId, modelId)` clears
    `app_settings.default_story_settings.effectiveDim` so a prior
    model's dim never carries over. A stored default whose
    `(providerId, modelId)` isn't in the list (its embedding override
    turned off, its endpoint cleared, or a refresh dropped its cached
    id) stays stored and reads `<model> (<provider>) — not available`
    under the picker, with `Test embedder` disabled until a listed model
    is picked or that model is listed again.

  `Test embedder` button next to the picker runs init + smoke-test
  embed against whatever's currently selected.

  The links that exist for the embedder (the story list's
  [banner](../../patterns/banners.md#variants), the wizard's
  [embedder gate](../wizard/wizard.md#embedder-gate-dialogs) and its
  [failed Finish](../wizard/wizard.md#embedder-unavailable-on-finish))
  open `/settings?tab=memory&highlight=embedder`; the banner and the
  gate do so only when the reason leads to Memory, and other reasons
  route to Embedding models or Providers. Memory consumes the
  params once on landing: the card's head scrolls into view and focus
  moves to the card, the screen reader's on native. What lays out late
  above the card is followed for a moment, until the user scrolls,
  types or presses. A plain `tab=memory` link only shows the tab.

- **Effective-dim default.** Conditional row, only when the
  selected default backend is `provider`, the picked model has
  `capabilities.matryoshkaSupported === true`, its probed
  `embeddingDim` is known, and `dimLadder(capabilities)` contains at
  least one valid rung strictly `< embeddingDim`. Surfaces the same
  picker shape as the wizard's
  [Memory cost section](../wizard/wizard.md#memory-cost--matryoshka-effective-dim)
  (user-asserted/declared ladder + `<nativeDim> dim (native)` +
  `Custom…` (`1 ≤ N < nativeDim`) + storage preview), bound to
  `app_settings.default_story_settings.effectiveDim`. A typed
  `Custom…` dim is written once the field loses focus (or on Enter),
  so a draft that ends invalid writes nothing; picking `Custom…` with a
  valid draft writes it at once. Hidden for
  non-Matryoshka models, unprobed models, models with no rungs
  `< nativeDim`, and `local` backends. Default pre-selection follows
  the wizard's platform-aware rule (mobile → smallest rung `≥ 512`,
  desktop → native). Editing this default seeds new stories in the
  wizard and does not propagate to existing stories — they're locked
  at their creation-time dim. An edit names the default model the row
  shows; when the stored default is another (the app's copy is stale),
  nothing is written and the row reads
  `Not saved: the app's copy is stale. Restart the app to see the current default.`
  in the stale copy's warning style.

- **App-wide limits (app-only subsection).** Visually separated below
  the Story Defaults subsections with helper copy `"Applies from the next chapter close."` Holds
  `Lore creates per chapter` (`app_settings.close_lore_create_cap` /
  `closeLoreCreateCap`, integer `0–20`, default `3`; caption `"0
disables automatic lore creation; existing lore can still be
updated."` — see
  [`chapter-close.md → 3a`](../../../memory/chapter-close.md#3a--lore-creation)).
  Unlike the Story Defaults rows above, this knob is app-only (never
  copied into `stories.settings`; snapshotted at each close's start).

### Calendar

Default calendar system seeded into new stories at creation
(`app_settings.default_calendar_id`, nullable — `null` resolves to the
built-in `DEFAULT_CALENDAR_ID` = `'earth-gregorian'`, displaying
`Earth (Gregorian)` as selected with no explicit pick required;
choosing a calendar writes its concrete id). Same calendar picker
primitive as Story Settings · Calendar (full spec in
[`patterns/calendar-picker.md`](../../patterns/calendar-picker.md)),
without swap warnings — App Settings changes don't propagate to
existing stories. Field copy: `Default for new stories. Existing
stories keep their current picks.`

### Composer prefs

The default [story language](../story-settings/story-settings.md#story-language)
first, then the same form as Story Settings · Generation · Authoring
aids — composer modes enabled, wrap POV (first / third), suggestions enabled,
`suggestionCount` (1-6, default 3). The wrap POV default applies to
new adventure stories only; a new creative story always starts on
third person, since composer modes never run in creative and the
value only matters if the story switches to adventure before its
[first turn](../story-settings/story-settings.md#orthogonal-axes) (see
[`principles.md → Composer mode`](../../principles.md#composer-mode--send-time-transform-narration-aware)).
With no saved default, the control shows first person, the adventure
default.

### Suggestion categories

Per-mode tabs (Adventure / Creative) using the
[`Tabs`](../../patterns/tabs.md) primitive. Each tab binds to
`app_settings.default_suggestion_categories[mode]` (sibling field on
`app_settings`, not nested inside `default_story_settings` because
the per-mode shape doesn't fit `Partial<StorySettings>` — see
[`data-model.md → App settings storage`](../../../data-model.md#app-settings-storage)).

Editor compound: the same `<SuggestionCategoriesEditor>` used in
Story Settings (canonical anatomy + validation rules documented in
[`story-settings.md → Suggestion categories`](../story-settings/story-settings.md#suggestion-categories)).
Per-category row carries drag handle, enable toggle, label input,
[`ColorPicker`](../../patterns/color-picker.md) swatch, prompt-hint
textarea, delete button. `+ Add category` at the bottom.

Reset action: `Reset to bundled defaults` in the section's overflow.
Confirmation-gated; fills the shown mode's draft with the shipped
curated values bundled in code, in place of any user-added or
user-edited entries. The other mode's draft stays as it is, and nothing
is written until Save commits the tab.

A list may be empty here, where a story's needs at least one row. Empty
reads as not configured: a new story of that mode takes the bundled
set, and the tab says so while the list is empty.

Edits here change defaults for **new stories only** — the
copy-at-creation rule means existing stories own their snapshot and
don't reflect changes here. Stories edit their own palette in
[Story Settings → Suggestion categories](../story-settings/story-settings.md#suggestion-categories).

## APP · Appearance

Five controls, in this order: Theme, Density, Reader font size, the
conditional Accent override, and the jump-to-bottom switch. An
instant tab ([Save session](#save-session)): each control writes
through its setter at once, with no Save bar, and the app applies the
value at once. A write that fails leaves the control on the stored
value and toasts `Couldn't save that setting. Try again.` A write that
lands but can't be read back is saved, not failed: it warns `Saved, but
the app's copy is stale. Restart the app to see it.`, and the control
shows the old value until the app next reads the row. The visual
identity contract that backs this surface lives in
[`foundations/`](../../foundations/README.md) — this section
describes the form-shaped affordance only.

**Theme is a dropdown**, not a segment, listing the curated
gallery from the
[theme registry](../../foundations/theming.md#theme-registry).
Each entry is a palette, mode-declared (`light` / `dark`); pairing
between modes is an authoring convention, not a system feature.
`System` is the first entry and the default (stored `'system'`): it
applies the theme matching the OS scheme as read at boot and when the
pick is made
([`theming.md → Persistence`](../../foundations/theming.md#persistence)).
The registry follows in its order. A stored id the registry doesn't
hold shows `System`, which is how boot treats it. An entry's name
comes through `t()` when its theme declares a `nameKey`
([`theming.md → Translation of theme names`](../../foundations/theming.md#translation-of-theme-names)).
Future user-authored themes (parked-until-signal per
[`parked.md`](../../../parked.md#user-authored-themes)) extend the
same gallery without changing the picker shape.

**Reader font size** is a 4-state `S` / `M` / `L` / `XL` segment,
set explicitly: Select's cascade alone would pick a dropdown at four
options. Persists at
[`app_settings.appearance.readerFontScale`](../../foundations/typography.md#reader-font-size-setting)
and scales reader entry text only, at the sites
[`typography.md → Scope`](../../foundations/typography.md#scope)
lists. Reader-side chrome (top-bar, action buttons, toolbar)
and the rest of the app (lore detail panes, peek drawer, wizard
prose) stay at locked sizes. Live preview is the reader itself —
no embedded sample paragraph here. Default `M` (multiplier `1.0`).

**Accent override is conditional.** Renders only when the active
theme has
[`accentOverridable: true`](../../foundations/theming.md#accent-override-opt-in)
(likely Default Light / Default Dark in v1). Opinionated themes
(Parchment, Catppuccin Mocha, Tokyo Night, etc.) hide the picker
— their accent is part of the personality and isn't user-tweakable.
The override persists across theme switches; switching to an
opinionated theme silently dormants it; switching back re-applies
it. The
[ColorPicker primitive](../../patterns/color-picker.md) renders
the swatch row and the `+ custom` affordance; the wrapper passes
the
[curated palette](../../foundations/color.md#curated-accent-palette),
the active theme's authored `--accent` as `fallbackColor` (label:
`Use theme accent`), and a `customWarning` that runs
[`deriveAccent`](../../foundations/color.md#accent-derivation-algorithm)
and surfaces a warning when the resulting `--accent-fg × --accent`
pair falls below 4.5:1 (warn-but-allow, per the
[Known limitations](../../foundations/color.md#known-limitations)
posture).

**Density picker.** Four options: `Default` (recommended,
sentinel that resolves per tier — compact on desktop, regular on
phone+tablet), `Compact`, `Regular`, `Comfortable`. Persists at
[`app_settings.appearance.density`](../../../data-model.md). The
contract — values, sizing tokens, resolution mechanism — lives
in [`spacing.md → Density toggle`](../../foundations/spacing.md#density-toggle).
The same control surfaces in
[Onboarding Step 1](../onboarding/onboarding.md#step-1--app-basics);
Appearance lets users adjust post-onboarding.

Density isn't an accessibility setting per se — font scaling
(reader font size) and contrast targets handle those concerns
elsewhere. `Comfortable` density helps users with motor
difficulties (larger tap targets) but isn't a substitute for
proper a11y affordances; OS-level accessibility settings (text
size, bold text, reduced motion) still apply on top.

**Jump-to-bottom switch.** A
[SwitchRow](../../patterns/forms.md#switchrow-pattern) labelled
`Jump-to-bottom button`, with the hint "Show a button back to the
newest entry while you're scrolled up", over
`app_settings.appearance.showJumpToBottom` (default on). Off hides
the reader's
[jump-to-bottom button](../reader-composer/reader-composer.md#jump-buttons)
entirely.

## APP · Language

UI language dropdown — i18next-driven. Language tags ISO 639-1. The
stored code picks the language shown. It is seeded on first launch
from the OS locale, English when the OS language isn't one the app
ships, and seeded again by the settings recovery screen's reset, which
writes it with the other defaults; there is no stored `System` value
that follows the OS later. Until the stored code is read, the app runs
in the OS language, so the recovery screen is in it.
A change here is stored at once and shows at the next start, and the
tab says so: rebuilding the app's tree to show it at once would reset
navigation under an open story. Onboarding's Step 1 shows a pick at
once, since nothing is open yet
([`onboarding.md → Step 1`](../onboarding/onboarding.md#step-1--app-basics)).

The dropdown names each bundled language in that language, with its
code (`English (en)`), so someone who can't read the language on
screen still finds theirs. A stored code no bundle ships, a removed
locale or a hand-edited row, runs in English, and the stored value is
left as it is.

Note: this is **the app's own language only**. The language a story is
written in is per story
([Story Settings · Story language](../story-settings/story-settings.md#story-language)),
with its default under [Composer prefs](#composer-prefs). The two are
independent.

The desktop main process owns a few strings of its own — the packaged
app menu, the text right-click menu and the failed-boot dialog — and follows the same setting,
from the next start, since it builds them at launch.
The boot dialog falls back to the OS locale, since it can fire before
settings are readable.

## APP · Data

Operational data actions. Each is destructive or large-impact, so
each has a confirmation step, and each disables while a story under
App Settings is generating ([During a run](#during-a-run)).

**Milestone phasing:** M7 ships the Data tab layout chrome with
these three actions disabled/stubbed (muted availability copy, no
placeholder backup timestamp) rather than freezing an IPC/driver seam
ahead of M9.3's packaging pass
([`parked.md → Backup / export packaging shape`](../../../parked.md#backup--export-packaging-shape)).
M9.3 wires **Full backup** (including the key-leak `AlertDialog`
below) and **Restore**; M9.4 wires **Export all stories**.

- **Full backup** — `VACUUM INTO`-based snapshot, includes the
  assets directory. Per data-model. Triggers an
  [`AlertDialog`](../../patterns/alert-dialog.md) before producing
  the file:

  > **Create full backup?**
  >
  > The backup file contains:
  >
  > - All your stories, settings, and assets.
  > - Your provider API keys, stored as plain text (per the v1
  >   design — see
  >   [`data-model.md → App settings storage`](../../../data-model.md#app-settings-storage)
  >   for the unencrypted-keys decision, and the parked
  >   [encryption-at-rest entry](../../../parked.md#encryption-at-rest-for-provider-keys)
  >   for the post-v1 plan).
  >
  > Keep the backup file on a trusted device or drive. Treat it
  > like the keys themselves — anyone with the file can use your
  > API quota.
  >
  > `Cancel` · `Create backup`
  >
  > Routes to a file-save picker on confirm. Same AlertDialog
  > pattern as the Restore confirmation below; consistent
  > destructive-action framing.

- **Restore** — file picker; confirmation modal warning that the
  current DB will be replaced. Lists what'll be overwritten.
- **Export all stories** — bulk per-story export.

**Per-story import is intentionally NOT here** — it lives on the
story list alongside `+ New story` (see
[story-list](../story-list/story-list.md)). One affordance per
action, no duplication. Legacy `.avt` migration runs through that
same picker.

## APP · About

Version + OS + license + opensource credits + repo link. Lightweight.

**Milestone phasing:** M7 ships the version, OS, licence and
repository link; the open-source credits ship with M9.6's
distribution packaging, beside the third-party licence notices.

## APP · Diagnostics

Configuration surface for the observability layer: its toggles and
the per-story probe's activation note. Navigation into the
hub itself (which subsumes the previously-placeholdered
view-logs button) lives in the global Actions (⚲) menu, not in
this tab body — see
[Diagnostics Hub](../diagnostics/diagnostics.md).

Both switches write at once, as the
[Appearance tab's](#app--appearance) controls do: a write that fails
leaves the switch on the stored value and toasts `Couldn't save that
setting. Try again.`, and one that lands but can't be read back warns
`Saved, but the app's copy is stale. Restart the app to see it.` A
master off-write that lands wipes the in-memory buffers even when it
can't be read back.

### Enable diagnostics capture (master gate)

Toggle bound to
[`app_settings.diagnostics.enabled`](../../../data-model.md#diagram).
Off by default in production builds. Master gate for the entire
diagnostics layer (memory probe captures, the in-memory diagnostics
store, console mirroring) per
[`observability.md → Gating model`](../../../observability.md#gating-model).
In **`__DEV__` builds**, capture is forced on at boot
([`observability.md → Store ownership and gate wiring`](../../../observability.md#store-ownership-and-gate-wiring)):
the switch renders **checked and locked (`disabled`)** with a hint
explaining capture is always on in dev builds (preventing a
user-initiated off-write from wiping ring buffers while sinks keep
capturing). The pure panel component takes an explicit `forcedOn?:
boolean` prop so Storybook stories render standard and dev-forced
states deterministically without reading `__DEV__`.

When the effective master gate is off:

- Every diagnostics sink (`logger`, `httpCallSink`,
  `turnCaptureSink`) no-ops at function entry.
- Memory probe captures stop writing across every story.
- The Diagnostics Hub entry in the Actions menu is hidden.
- The three in-memory ring buffers (`turnCaptures`, `httpCalls`,
  `logEntries`) wipe immediately on explicit toggle-off, and the
  Diagnostics Hub's tab, filters and picked story reset.

When the effective master gate is on (stored flag on, or `__DEV__`):

- Sinks become active. Subsystems' emissions populate the
  buffers; UI subscribes and renders live.
- Memory probe writes occur for stories whose
  [`stories.settings.probe_mode_active`](../../../data-model.md#diagram)
  is also on.
- The Diagnostics Hub entry appears in the Actions menu.

Persisted `probe_captures` are NOT wiped on toggle-off (memory
probe's existing rule); only the in-memory buffers and the hub's view
state go.

### Include debug-level emissions

Secondary toggle bound to
`app_settings.diagnostics.debug_level_enabled`. Default off (never
`__DEV__`-forced). Disabled (grayed) when the **effective** master gate
is off; unlocked whenever the effective master gate is on — including
in `__DEV__` builds without flipping the stored master flag. When off,
`logger.debug(...)` calls no-op; `warn` and `error` still flow.

### Memory probe — per-story activation

Inline reference to the
[memory probe per-story toggle](../../../memory/probe.md#scope)
on each story's Story Settings · Memory tab. App-level here is
the gate above; per-story activation is the second half. Short
explanatory copy, then on a line of its own a link that names one story
and leads to its toggle: `Open Story Settings · Memory for <title>`.

The story is the open one, archived or not, else the most recently
opened that isn't archived. With neither, the copy stands alone: there
is no story picker. The link shows while the master gate is off too.

## Save session

Standard [save-session pattern](../../patterns/save-sessions.md),
[per tab](../../patterns/save-sessions.md#session-semantics). The tab
changes the guard covers here: the rail, back to the tab list on
phone, and a link arriving while the screen is open, such as the
reader's `Fix profile`.

- **Form tabs:** Providers, Profiles, Memory, Composer. On Providers a
  card's display name, key, endpoint, custom headers and embedding
  batch limit ride the session; on Profiles a profile's name,
  description, model and model settings, and the Assignments zone; on
  Memory and Composer the
  Story Defaults fields, and on Memory the lore cap too.
- **Instant tabs:** Embedding models, Appearance, Language, Data,
  About, Diagnostics.
- **Write-at-once controls on form tabs:** adding a provider or
  profile, duplicating a profile, deleting one behind a confirm,
  favorites, capability
  badges, custom model ids, the window and Matryoshka popovers,
  refresh, `Test`, `Set as default`,
  reset, and Memory's embedder card with its effective-dimension row.
- **A card holds only the fields edited on it**, and the Assignments zone
  only the rows picked. The others follow the stored settings, so what
  another write changed shows through, and Save leaves it alone.
- **A draft that names something gone is invalid.** A draft pointing
  at a provider or profile no longer stored refuses the save with its
  reason, so the reference is never written back. Deleting a provider
  discards its card's draft.
- **A refused write writes nothing.** A Save the stored settings
  refuse (a reference they no longer hold, a profile name another
  profile has) keeps its drafts, and the reloaded settings show the
  reason inline. When that reload fails nothing can show the reason,
  so the refusal reports as a failure: a Save toasts
  `Couldn't save. Nothing was changed.`, or for a taken name that
  another profile already has it, and the Profiles tab's delete and
  reset dialogs show their failure line.
- **Refresh waits for a save.** A card's refresh is disabled while its
  key, endpoint or custom headers are dirty: refresh fetches with the
  stored values, `Test` with the typed ones.

## During a run

Settings on App Settings stay editable while a story generates. A run
reads the settings snapshot it took when it began, so an edit here
reaches the next run, never the one in flight
([`generation-pipeline.md → A run's settings`](../../../generation-pipeline.md#a-runs-settings)).
Opened from a story, App Settings sits on the story's stack: reaching
it doesn't raise the story-leave prompt, and Back returns to the story
([`principles.md → Affordance loci`](../../principles.md#affordance-loci)).

The one exception is the [Data](#app--data) tab: `Full backup`,
`Restore` and `Export all stories` read or replace every story's state,
so they disable while the story's edit gate holds — a run in flight, a
Send queued for one, a reversal's sweep
([`principles.md → What's gated`](../../principles.md#whats-gated)).
Their tooltip names what they wait on and says they return when it
ends; it offers no Cancel, since App Settings shows no status pill and
Back to the story reaches it. A run exists only while its story is
open, so this arises only on App Settings opened over a story.

## Top-bar

Standard chrome per
[principles → Top-bar design rule](../../principles.md#top-bar-design-rule),
app-level slice: logo + `App Settings` heading + Actions (⚲) + ←.
Universal in-story chrome (status pill + progress strip) and
reader-only chrome (chapter chip, time chip, branch chip) are both
absent — none of that state exists outside a loaded story. The
gear glyph slot here is empty by self-reference (per
[Settings icon scope](../../principles.md#settings-icon-scope) the
regular gear opens App Settings, which is the surface itself).

## Onboarding adjacency

First-launch UX (no provider keys, no profiles configured) lives in
the dedicated [Onboarding](../onboarding/onboarding.md) wireframe.
App Settings is the edit surface for users who already know what
they want; Onboarding is the hand-hold for first-time setup. They
share form components (Theme / Language widgets in Step 1
are literally the same controls as the App / Appearance + Language
tabs); Onboarding's chrome is different (linear flow vs random-access
tabs).

The provider chosen during Onboarding seeds the initial default
provider, the Narrative profile model, and the agent profiles and
assignments `PROVIDER_DEFAULTS` holds for its type: none for a type
with no entry, and one `Default` profile for an OpenAI-compatible
server that lists one model. See
[Onboarding → What gets seeded silently](../onboarding/onboarding.md#what-gets-seeded-silently).
There's no "resume the wizard" affordance from here; users who
skipped configure the same way as anyone else. Only a full settings
reset reopens the wizard
([Onboarding → Cross-cutting decisions](../onboarding/onboarding.md#cross-cutting-decisions)).

## Mobile expression

App Settings is a two-pane navigation surface (left rail + content
pane on desktop / tablet); on phone it collapses list-first per
[`mobile/collapse.md → Two-pane navigation surfaces`](../../foundations/mobile/collapse.md#two-pane-navigation-surfaces-world-plot-settings).
Same shape as
[Story Settings](../story-settings/story-settings.md#mobile-expression);
differences track this surface's data shape, not the mobile
expression itself.

- **Master-detail collapse on phone.** List state shows the tabs
  across 3 sections (GENERATION: Providers, Profiles, Embedding
  models; STORY DEFAULTS: Memory, Calendar, Composer;
  APP: Appearance, Language, Data, About, Diagnostics, less any tab
  [not built yet](#layout)) as a vertical scroll list.
  Tap → tab content as inner full-screen route; back returns to
  list state.
- **List-state nav rows on phone** follow the same shape as
  [Story Settings's mobile expression](../story-settings/story-settings.md#mobile-expression)
  — 44 px tap-target floor, sentence-case sans 16 px label,
  chevron-right glyph, no left-bar accent on phone, sentence-case
  caption group separators. Surface-specific secondary-line
  candidates: `Appearance → <theme name>`, `Language → <code>`,
  `Calendar → <calendar name>` (App Settings's calendar tab is
  app-default; Story Settings overrides per story). Multi-setting
  tabs (Providers, Profiles, Embedding models, Memory,
  Composer, Data, About, Diagnostics) omit secondary.
- **Top-bar shape on phone** is the app-level non-root variant per
  [`mobile/navigation.md → Phone`](../../foundations/mobile/navigation.md#phone--640-px):
  slim single-row `[←] [App Settings] [⚲]` in list state. With a tab
  open the title is a breadcrumb, `[←] [App Settings / <tab>] [⚲]`,
  as Story Settings' is: `App Settings` is tappable and returns to the
  tab list through the same guard as `←`
  ([`save-sessions.md → Session semantics`](../../patterns/save-sessions.md#session-semantics)),
  and the tab segment is inert. Tablet and desktop, where the rail
  persists, show `App Settings` alone. No `⛭` (this surface
  isn't in-story; nothing for `⛭` to point to). No `⚙`
  (self-reference per
  [`principles.md → Settings icon scope`](../../principles.md#settings-icon-scope)).
- **Provider list accordion** stacks each provider's configuration
  controls vertically inside the expanded row on phone.
- **Form rows** follow the
  [stacked-on-narrow-container rule](../../patterns/forms.md#form-rows--stacked-on-narrow-container)
  shared with
  [Story Settings's mobile expression](../story-settings/story-settings.md#mobile-expression)
  — stacked on narrow containers (phone, tablet portrait detail
  pane), 2-col on wider containers (tablet landscape, desktop).
- **Profile / provider accordion editors use a tighter label
  column on wide containers.** The 90 px override scoped to
  `.profile-body` and `.narrative-card` applies only when the
  form container is `≥ 640 px` — these editors are denser
  (slider + numeric input + capability annotations on every row)
  and need the extra horizontal room. On narrow containers the
  stacked rule subsumes the override (no label column to shrink);
  on wide containers, main settings rows beside the editors stay
  at 120 px.
- **Slider numeric inputs shrink** from 80 → 60 px on tablet and
  phone via the same `< 1024 px` @container. Slider track
  takes the freed space (it has `flex: 1`); 60 px fits five
  digits ("32768", or a custom "65536" past max output's range)
  and the unset placeholders (`default`, `no limit`, `300 s`) at
  the input's text size.
- **API key row wraps on narrow tiers.** The status text plus
  Add/Test (or Edit/Test) action buttons sit inline when room
  allows; below combined width the buttons drop below the status
  text via `flex-wrap`.
- **Chapter token threshold uses a chip-row preset+custom
  hybrid** matching
  [Story Settings's threshold control](../story-settings/story-settings.md#mobile-expression)
  and [`forms.md → What stays separate`](../../patterns/forms.md#what-stays-separate)
  — Short / Balanced / Long / Custom… as `.add-chip` cells with
  natural wrap, plus the numeric input always visible alongside them.
  Same primitive on both surfaces; sits outside Select's
  cardinality cascade because it's a preset+numeric hybrid.
- **Narrative profile head** is a single full-width title (no
  subtitle); the previous "always present · cannot be deleted"
  annotation was chrome noise that didn't earn its space.
- **Model picker dropdown** routes to Sheet (medium) on phone per
  the existing
  [`mobile/layout.md → Surface bindings`](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces)
  binding (rich grouped list, virtualized).
- **Modals stay Modal** at every tier (provider configuration
  edits, profile delete confirmations, etc.).
- **Save bar, navigate-away guard, stack-aware Return** identical
  to
  [Story Settings's mobile expression](../story-settings/story-settings.md#mobile-expression).
- **Phone landscape** (~700–900 px) lands in tablet tier; rail +
  content side-by-side.

## Screen-specific open questions

- **Diagnostics tab depth** — currently lightweight. Likely grows
  over time (cache stats, schema inspector, additional power-user
  config knobs). Observability surfaces themselves live in the
  [Diagnostics Hub](../diagnostics/diagnostics.md) (Actions menu
  entry), not in this tab body; this tab body stays a configuration
  surface.
