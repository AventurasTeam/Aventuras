# Onboarding (first launch)

**Wireframe:** [`onboarding.html`](./onboarding.html) — interactive

The first thing a user sees on a fresh install. A four-step linear
wizard that gets them from zero to a working AI configuration with
the minimum possible friction. Skippable at any step — anyone who
bypasses it lands on the [Story list](../story-list/story-list.md)
with a persistent warning bar nudging them to finish setup later in
[App Settings](../app-settings/app-settings.md).

Cross-cutting principles that govern this surface are in
[principles.md](../../principles.md). Relevant sections:

- [Settings architecture — split by location](../../principles.md#settings-architecture--split-by-location)
  (onboarding seeds App Settings; never touches Story Settings)
- [Form controls — Select primitive](../../patterns/forms.md#select-primitive)
  (theme picker is dropdown render mode)

## Layout

```
┌─────────────────────────────────────────────────────────────┐
│                       Welcome to Aventuras                  │
│                          • • • •  step 1 of 4               │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│   App basics                                                 │
│   ─────────────                                              │
│   A few preferences before we get started. All of these      │
│   are editable later in App Settings.                        │
│                                                              │
│   Language    [English ▾]                                    │
│   Theme       [System ▾]                                     │
│   Density     (•) Default — Compact on desktop,              │
│                   Regular on phone and tablet                │
│               ( ) Compact                                    │
│               ( ) Regular                                    │
│               ( ) Comfortable                                │
│                                                              │
│                                                              │
│                                                              │
├─────────────────────────────────────────────────────────────┤
│   [ Skip for now ]                          [ Next → ]       │
└─────────────────────────────────────────────────────────────┘
```

Centered card on a dim backdrop. No top bar, no Actions, no Settings
gear, no Return — the wizard IS the chrome at first launch. The
four-dot progress indicator under the title is the only navigation
context. `← Back` and `Next →` (or `Finish` on Step 4) live in the
footer along with the persistent `Skip for now` link.

## Cross-cutting decisions

These shape every step:

- **Four steps on every path, no welcome screen.** The wizard opens
  directly on Step 1, and every provider pick, native or
  OpenAI-compatible, runs all four steps: Step 3's button is `Next`,
  and `Finish` lives on Step 4. Marketing/pitch copy belongs to the
  website, not the installed app's first interaction.
- **Nothing past Step 1 is written until the exit.** Step 1's values
  commit on its `Next` (valid `app_settings.appearance` and
  `app_settings.ui_language` values either way). Steps 2-4 stay in
  memory: partial provider or embedder config is invalid by zod/TS
  contract and never touches the DB. **The exit** is one action that
  stamps `app_settings.onboarding_completed_at` and writes:
  - `Finish` on Step 4 — the provider, the
    [seeded profiles](#what-gets-seeded-silently) and the embedder;
  - a skip from Step 4, or its advanced-setup link — the provider and
    the seeded profiles;
  - a skip from Steps 1-3, or Step 2's footer link — Step 1's current
    values, nothing else.
- **A skip or a `Finish` ends onboarding for good**, with one way back:
  a [full settings reset](../../../architecture.md#settings-strict-types-defaults-at-load)
  clears the stamp and reopens the wizard. Users who skip rely on the
  [Story list banner](#story-list-integration--banner) to discover
  the missing setup.
- **Closing the app mid-wizard is not a skip.** Nothing past Step 1
  was written and no stamp was set, so the wizard opens again on the
  next launch, on Step 1 with Step 1's stored values.
- **Defaults are sensible.** Every Step 1 field has a default that
  works without thinking. The user can `Next` through Step 1
  without touching anything; nothing here is load-bearing for the
  app to function.

## Step 1 — App basics

Three fields, all with defaults:

- **Language** — i18next-backed dropdown, opening on the language
  showing: the one seeded from the OS locale on first launch, English
  when the OS language isn't one the app ships. Picking a language
  applies it at once — Step 1 comes back in it, the theme and density
  picks kept — and writes nothing until `Next`; nothing is open yet,
  so nothing is lost to the rebuild. Same control surfaces in
  [App Settings · Language](../app-settings/app-settings.md#app--language),
  where a change shows from the next start.
- **Theme** — picker. Defaults to `System`, below. **Render mode
  is dropdown, not segment**, because Aventuras supports a curated
  gallery of palettes — each mode-locked (`light` | `dark`) — that
  grows past the segment threshold and will eventually be joined by
  user-installable themes. Its entries are the themes the registry
  holds (`lib/themes/core/registry.ts`). Same control as
  [App Settings · Appearance](../app-settings/app-settings.md#app--appearance).
  The list opens with a `System` entry, the default, which picks a
  theme from the OS's light or dark scheme at launch, and again when
  the pick is written
  ([`theming.md → Persistence`](../../foundations/theming.md#persistence));
  following the OS live, mid-session, is parked
  ([`parked.md`](../../../parked.md#os-darklight-follow)).
- **Density** — picker. Defaults to `'default'` (sentinel
  resolving to `regular` on phone+tablet, `compact` on desktop
  per [`spacing.md → Density toggle`](../../foundations/spacing.md#density-toggle)).
  Four options: `Default` (recommended, with subtitle "Compact on
  desktop, Regular on phone and tablet"), `Compact`, `Regular`,
  `Comfortable`. A radio group on every tier: the description on
  `Default` makes the
  [forms.md cascade](../../patterns/forms.md#auto-derivation-cascade)
  pick radio. Same control surfaces in
  [App Settings · Appearance](../app-settings/app-settings.md#app--appearance).

`Next →` advances to Step 2 and writes the three values:
`app_settings.appearance` and `app_settings.ui_language`.

## Step 2 — Pick your provider

The user picks one provider type from a vertical list of four cards.
Single-select radio.

```
┌──────────────────────────────────────────────────┐
│  ◯  OpenRouter                                   │
│     Pay-as-you-go gateway across 300+ models     │
└──────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────┐
│  ◯  NanoGPT                                      │
│     Subscription-based access                    │
└──────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────┐
│  ◯  NVIDIA NIM                                   │
│     Free tier, hosted by NVIDIA                  │
└──────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────┐
│  ◯  OpenAI-compatible                            │
│     Ollama, LM Studio, custom endpoints          │
│     ⚠ Requires extra setup                       │
└──────────────────────────────────────────────────┘

Other providers (Anthropic, OpenAI, Google) available in Settings →
```

The three native picks cater to **distinct billing models** — PAYG,
subscription, free — so first-time users with very different cost
tolerances can each pick something that fits. The 4th option
(OpenAI-compatible) catches everyone running local models or
self-hosted endpoints.

Anthropic, OpenAI, and Google are intentionally **not** in the
wizard. They're available in
[App Settings · Providers](../app-settings/app-settings.md#generation--providers)
along with the other types.

**The footer link is a real wizard exit, not a passive hint.**
Clicking it has the same effect as `Skip for now` from this step
(writes nothing past Step 1, drops the Step 2 pick, marks
`onboarding_completed_at`) — but routes to **App Settings ·
Providers** with the `+ Add provider ▾` type picker open instead
of dropping the user on Story list. Same end state as Skip, just
landing the user where they're trying to go. Exits: `Skip for now`
(→ Story list, banner fires), this footer link (→ App Settings ·
Providers, banner fires when they later visit Story list), Step 4's
advanced-setup link, and `Finish` on Step 4 (landing per
[Where Finish lands](#where-finish-lands)).

`Next →` requires a selection.

## Step 3 — Configure provider

Step 3 morphs based on the Step 2 selection. Its button is `Next` on
every path: it fetches the provider's model list with the typed
values, under a brief loading state (30 s bound), and writes nothing.
`Next` runs the fetch on every press, so a key edited after a
successful fetch is fetched again.

### Native (OpenRouter / NanoGPT / NVIDIA NIM)

```
┌────────────────────────────────────────────────────────┐
│   Connect to <Provider>                                │
│   ─────────────                                        │
│                                                         │
│   API key                                               │
│   [ ••••••••••••••••••••••••• ]               [ Test ] │
│                                                         │
│   Don't have one? Get an API key from <Provider> →     │
│                                                         │
└────────────────────────────────────────────────────────┘
   [ Skip for now ]              [ ← Back ]   [ Next → ]
```

- **`Test`** is optional. Checks the typed key against the provider.
  Success → green check. Failure → inline warning:
  `Couldn't reach <Provider>. Check the key and try again, or skip
for now and fix it later in Settings.` `Next` runs the same check
  and stays on Step 3 while it fails, so `Skip for now` is the way
  out.
- **Helper link** opens the provider's API-key acquisition page in
  the user's default browser.

`Next →` fetches the model list and, beside it, checks the typed key
by the provider's key-check request, as `Test` does: a native
provider's catalog answers a bad key, or none, with a list, so the
list alone proves nothing about the key. Both run under the one
loading state. Outcomes:

- **Success** — a non-empty list and an accepted key. Advances to
  Step 4, holding the list.
- **Rejected key.** Inline error on Step 3: _"<Provider> rejected this
  key. Check it and try again."_
- **Fetch error / timeout**, or a key check that fails any other way.
  Inline error on Step 3: _"Couldn't reach <provider>. Check your
  connection and try again."_
- **Empty model list.** Should not occur for native providers in
  practice, but if it does, it is treated as a fetch error so the user
  gets a recovery affordance rather than an empty downstream picker.

On an error `Retry` runs the fetch and the check again, and
`Skip for now` follows the [skip path](#skip-behavior). Step 3 stays
in the error state; the flow doesn't advance until success or skip.

### OpenAI-compatible

```
┌────────────────────────────────────────────────────────┐
│   Connect to a custom endpoint                         │
│   ─────────────                                        │
│                                                         │
│   Endpoint URL  *required                              │
│   [ http://localhost:11434/v1                       ]   │
│                                                         │
│   API key  (optional — many local servers don't        │
│             require one)                               │
│   [                                            ] [Test]│
│                                                         │
│   ⚠ If your server lists more than one model, you'll   │
│      pick the narrative model in Settings after Finish. │
│                                                         │
└────────────────────────────────────────────────────────┘
   [ Skip for now ]              [ ← Back ]   [ Next → ]
```

- **Endpoint URL** — required. Surfaced inline (not collapsed)
  because there's no canonical default for "any compatible
  endpoint". Same field as
  [App Settings · Providers (OpenAI-compatible variations)](../app-settings/app-settings.md#openai-compatible--variations).
- **API key** — optional. Local servers (Ollama, LM Studio) typically
  don't authenticate. Empty allowed. `Test` is the one way to learn
  the endpoint answers before moving on. Failure → inline warning:
  `Couldn't reach this endpoint. Check the endpoint and key, or finish
setup and fix later in Settings.` `Test` never blocks `Next`.
- **Warning copy** sets expectation: the wizard picks the narrative
  model only when the server lists exactly one.

`Next →` fetches the model list and **advances whatever the outcome**:
some OpenAI-compatible servers expose no `/models` at all, so a
failure or an empty list isn't an error here. Step 4 follows, and the
fetch's outcome decides where `Finish` lands
([Where Finish lands](#where-finish-lands)).

## Step 4 — Pick an embedder

Story creation requires an embedder for retrieval-driven memory.
Step 4 is a single grouped picker covering both the curated catalog
(the common path) and, on an OpenAI-compatible pick, that provider's
embedding models.
Custom-file import is power-user-only and lives in
[App Settings · Embedding models](../app-settings/app-settings.md#generation--embedding-models),
not the wizard.

```
┌────────────────────────────────────────────────────────┐
│  Pick an embedder                                       │
│  ─────────────                                          │
│  An embedding model lets Aventuras find relevant        │
│  memory rows when generating responses.                 │
│                                                          │
│  Embedder model                                         │
│  [ MiniLM-L6 (lightweight) — 25 MB              ▾ ]    │
│                                                          │
│   (dropdown options, grouped:)                          │
│   ── Curated local models ──                            │
│   • MiniLM-L6 (lightweight)              25 MB          │
│       Small, fast, English-focused.                     │
│   • BGE-base-en (mid)                   120 MB          │
│       Higher quality, English-focused.                  │
│   ── Provider models ── (OpenAI-compatible pick only,   │
│                          when it lists any)             │
│   • OpenAI-compatible / nomic-embed-text                │
│                                                          │
│  Advanced setup → install from a Hugging Face id, or    │
│  import custom files — Settings · Embedding models      │
│                                                          │
│  [ Skip for now ]                          [ Finish ]   │
└────────────────────────────────────────────────────────┘
```

The picker is a single Select with grouped options rather than
two radio cards — pickers scale better than radio lists when the
catalog grows, and one field reads more cleanly than two parallel
groups. Selecting an entry implicitly determines the backend
(curated entries set `backend=local`; provider entries set
`backend=provider`).

### Path A — Curated local model

Selecting a curated entry and clicking `Finish`:

1. **A curated model already installed and ready skips the download**
   (a settings reset keeps the embedders folder) and goes straight to
   the exit in step 3. A damaged install, or a pick whose
   installed-models listing failed, is refused (below). Any other
   **triggers the curated download flow** — the
   [embedder download dialog](../../patterns/embedder-download.md)
   (live model-card fetch at the catalog's pinned
   `huggingfaceRevision`, license dialog with source URL +
   revision hash). Single canonical pattern shared with
   [App Settings · Embedding models · Add model](../app-settings/app-settings.md#installed-local-models)
   and Story Settings · Switch embedder.
2. On accept, downloads the required manifest files (`model.onnx`,
   `config.json`, `tokenizer.json`, `tokenizer_config.json`, plus any
   `*.onnx_data` sidecars) into `<embedders-root>/<sanitized-id>/`,
   SHA256-verifies, runs the smoke-test embed, and writes `LICENSE.txt`,
   `.attestation`, and `meta.json` per
   [`memory/model-management.md → Download flow`](../../../memory/model-management.md#download-flow).
3. Runs [the exit](#cross-cutting-decisions), whose embedder default
   is:
   - `app_settings.embedding_model_id = '<picked-id>'`
   - `app_settings.embedding_provider_id = null`
   - `app_settings.default_story_settings.embeddingBackend = 'local'`
4. Lands per [Where Finish lands](#where-finish-lands).

If the user **declines the license** or **cancels mid-download**,
the download dialog dismisses back to Step 4 with the picker
unchanged — nothing is written, the wizard remains on Step 4 so the
user can pick a different entry, retry, or skip. License-acceptance
is contingent on completion (see
[`memory/model-management.md → License attestation`](../../../memory/model-management.md#license-attestation)).

A curated model whose install is **damaged** (a file missing, or its
manifest unreadable) can't take the download, which never writes into
a folder that already holds the model. `Finish` on it opens no dialog
and writes nothing: Step 4 names the damage inline and points at the
advanced-setup link, whose Embedding models tab has `⋯ → Remove…`: it
clears the damaged install so the model can be downloaded again. The user can also pick another entry or
[skip](#skip-on-step-4).

A curated pick whose **installed-models listing failed** can't tell
installed from absent. `Finish` on it opens no dialog and writes
nothing: Step 4 shows "Couldn't read the installed models." inline
with `Retry`, which lists again.

### Path B — Provider embedder

The "Provider models" group appears only for an OpenAI-compatible
pick, the one type that embeds in v1, and only when its fetched list
holds models classified as embedding (per
[App Settings · Providers' Embedding models section](../app-settings/app-settings.md#models--split-by-capability)).
Otherwise the group is omitted entirely rather than shown disabled.

Selecting a provider entry and clicking `Finish`:

1. No download — the model lives on the provider, nothing to fetch
   locally. Its native dimension is probed first, with the typed
   provider and writing nothing; a failure shows inline and writes
   nothing, and the user can retry, pick another entry or skip. No
   default lands without a known dimension.
2. Runs [the exit](#cross-cutting-decisions), whose embedder default
   is:
   - `app_settings.embedding_model_id = '<picked-id>'`
   - `app_settings.embedding_provider_id = '<picked-provider-id>'`
     (the top-level pointers mirror `default_provider_id`, and a new
     story copies them at creation — see
     [`data-model.md → app_settings storage`](../../../data-model.md#app-settings-storage))
   - `app_settings.default_story_settings.embeddingBackend = 'provider'`
3. Lands per [Where Finish lands](#where-finish-lands).

### Skip on Step 4

Runs [the exit](#cross-cutting-decisions) without the embedder and
lands on Story list, where the banner notes the embedder needs
configuration.

The **advanced-setup link** is a skip from Step 4 that lands
elsewhere, on
[App Settings · Embedding models](../app-settings/app-settings.md#generation--embedding-models),
where both power-user paths live. It does not return to the wizard.

### Where Finish lands

`Finish` lands where the next step of setup is:

- **Providers**, with the `+ Add custom model id` field highlighted,
  for an OpenAI-compatible pick whose server listed no usable model
  (none, only embedding models, or the fetch failed): the user adds a
  model id by hand.
- **Profiles**, when `Finish` leaves the narrative profile without a
  model: an OpenAI-compatible pick whose server listed several
  models, a native type with no `PROVIDER_DEFAULTS` entry, or one whose
  default model is absent from the fetched list.
- **Story list** otherwise, with the toast
  `<Provider> connected. Default model: <model>. Change anytime in Settings.`
  With an embedder configured and the seed complete, no banner fires.

### Why no power-user paths here

Onboarding stays minimal: curated catalog only. Both **HF id
input** (typing a `<namespace>/<model>` for live fetch) and
**custom file import** (filesystem-supplied 4-file bundle plus optional
`*.onnx_data` sidecars) are
power-user paths that belong in App Settings · Embedding models,
not in a first-launch wizard. They share enough ceremony (EP
picker, validation, smoke-test) that the wizard would balloon.
The wizard's advanced-setup link routes to Settings for either
path, as a [skip from Step 4](#skip-on-step-4).

## Skip behavior

`Skip for now` is present on every step. Clicking it:

1. Runs [the exit](#cross-cutting-decisions) for the step it is
   pressed on: Step 1's current values alone on Steps 1-3, the
   provider and the seed on Step 4.
2. Drops the rest of the in-memory selections.
3. Routes to **Story list**, whatever it leaves unset; the
   [banner](#story-list-integration--banner) names what is missing
   (provider, embedder, or a profile without a model).

Users who skipped configure providers the same way as users whose
initial provider stopped working: from
[App Settings · Providers](../app-settings/app-settings.md#generation--providers).

**No "Continue setup" or "Resume wizard" UX exists.** The only way
back into the wizard is a full settings reset
([Cross-cutting decisions](#cross-cutting-decisions)). This is
intentional — a one-shot wizard whose
state can resurface unexpectedly is a worse experience than a clear
banner the user can dismiss when they're ready to act on it.

## What gets seeded silently

On `Finish`, or a skip from Step 4, the exit writes the same set of
`app_settings` records without any user-facing UI, in the one action
that writes the provider. The narrative profile, agent
profile set, and assignment matrix all source from the
[`PROVIDER_DEFAULTS` code constant](../../../data-model.md#app-settings-storage)
keyed on the just-configured provider's type — the same source the
App Settings · Profiles
[`Reset to defaults`](../app-settings/app-settings.md#reset-profiles-to-defaults)
action consults.

- **Default provider** — the just-configured provider becomes
  `default_provider_id`.
- **Narrative profile** — created with `kind: 'narrative'`, name
  `Narrative`, fields sourced from `PROVIDER_DEFAULTS[type].narrative`.
  It is left without a model when the type has no entry (OAI-compat
  never does, the right model varying per deployment, nor does NVIDIA
  NIM) or when the
  entry's model is absent from the fetched list, and the user picks
  one in Settings after onboarding
  ([Where Finish lands](#where-finish-lands)). One exception: an
  OAI-compat server that lists exactly one model not detected as an
  embedding model gives the narrative profile that model, and seeds
  the agents too (below), so setup needs nothing more.
- **Agent profiles** — created from `PROVIDER_DEFAULTS[type].agentProfiles`.
  For a type with an entry: `Fast tasks` (routine agents, reasoning
  `low`) and `Heavy reasoning` (chapter-close work, reasoning `high`).
  Of the wizard's picks OpenRouter and NanoGPT have an entry; NVIDIA
  NIM has none, so it seeds no agent profiles. OAI-compat: no agent
  profiles seeded; user creates them after onboarding — except on the
  one-model path, which seeds a single agent profile, `Default`, on
  that same model.
- **Assignments** — every agent in the
  [agent registry](../../../data-model.md#app-settings-storage)
  gets wired per `PROVIDER_DEFAULTS[type].defaultAssignments`
  (resolves profile names to the just-generated profile UUIDs). On a
  type with an entry every agent goes to `Fast tasks` but `lore-mgmt`,
  which goes to `Heavy reasoning`; that includes `wizard-assist` (backs
  all AI calls fired from the
  [Story creation wizard](../wizard/wizard.md)). NVIDIA NIM and
  OAI-compat: empty assignment matrix; agents surface broken-state
  until the user configures profiles and assigns them — except on
  OAI-compat's one-model path, which assigns every agent in the
  registry to `Default`.
- **Embedder default** (Step 4) — when the user finishes Step 4
  with a curated pick or provider pick:
  - `app_settings.embedding_model_id` set to the chosen model id,
    `app_settings.embedding_provider_id` set to the provider id
    (provider pick) or `null` (local pick), and the backend stored
    beside them as `default_story_settings.embeddingBackend`
    (`provider` or `local`), never derived from the provider id.
  - For curated picks, the model file lands in
    `<embedders-root>/<sanitized-id>/` per
    [`memory/model-management.md → Storage layout`](../../../memory/model-management.md#storage-layout).
  - When Step 4 is skipped, no embedder defaults seed; the Story
    list banner notes embedder needs setup.

`PROVIDER_DEFAULTS` has entries for Anthropic, OpenAI, Google,
OpenRouter and NanoGPT, each with the set and matrix above and every
other setting unset; NVIDIA NIM and OAI-compat have none. The model
ids live in the constant (`lib/ai/provider-defaults.ts`), not in these
docs: provider catalogs change faster than they do.

The user discovers any of this only by visiting
[App Settings · Profiles](../app-settings/app-settings.md#generation--profiles)
deliberately. Onboarding never mentions the words "profile",
"agent", or "assignment".

## Story list integration — banner

When the user skips this wizard (per [Skip behavior](#skip-behavior)),
the story list shows a persistent warn bar naming what is still
missing and linking to where it is set in App Settings. Banner copy, mutual exclusion with
the profile-error banner, and the no-Resume-Setup-CTA rationale all
live in
[principles → Persistent app-level banners](../../principles.md#persistent-app-level-banners).
Onboarding is the trigger driver; the story list is the host
surface.

## Mobile expression

Renders per the
[mobile foundations contracts](../../foundations/mobile/README.md).
Full-screen route on every tier per
[layout.md → Surface bindings](../../foundations/mobile/layout.md#surface-bindings--existing-app-surfaces);
the wizard IS the chrome at first launch, so no universal top-bar
applies. Tablet inherits desktop verbatim per
[navigation.md → Tablet](../../foundations/mobile/navigation.md#tablet-6401023-px);
phone-tier specifics below.

- **Centered card → full-bleed on phone.** Desktop and tablet
  frame a 560-px-wide centered card on a dim backdrop. On phone
  the card fills the viewport — no max-width, no margin, no
  shadow, no border-radius. The dim backdrop is invisible because
  the card covers the screen.
- **Header padding.** `28px 36px` → `16px 20px` on phone.
- **Body padding.** `28px 36px` → `16px 20px`.
- **Footer padding.** `14px 24px` → `12px 16px`.
- **Form rows** (Step 1: `[110px label] [control]` grid). Stays —
  labels are short (`Language`, `Theme`); 110 px label alongside
  ~218 px control fits at 360 px width without reflow.
- **Provider cards** (Step 2). Already vertical
  (`flex-direction: column`); naturally phone-friendly. No reflow.
- **Step 3 native variant.** `[API key input][Test]` row — input
  flexes, test button shrinks padding. Helper link wraps below.
- **Step 3 OAI-compat variant.** Endpoint URL input on its own
  row, `[API key][Test]` on the next, warning callout below. All
  fit under normal flex behavior.
- **Footer.** `[Skip for now] [foot-spacer] [Back] [Next/Finish]`
  stays horizontal on phone; "Skip for now" is short, padding
  compresses.
- **Provider exit-link** (Step 2's footer link, "Other providers
  (Anthropic, OpenAI, Google) available in Settings →") wraps onto
  two lines on phone. Acceptable.
- **Status bar style** binds to the active theme's `mode` per
  [platform.md → Status bar style](../../foundations/mobile/platform.md#status-bar-style);
  Step 1's theme pick takes effect for the rest of onboarding once
  committed.
- **Safe areas.** Card edges honor `insets.top` and
  `insets.bottom` per
  [platform.md → Safe areas](../../foundations/mobile/platform.md#safe-areas)
  — content doesn't slide under the notch / home indicator.

## Data-model touchpoints

Schema-side changes settled in this pass:

- **`app_settings.onboarding_completed_at`** — singleton timestamp
  set by the wizard's exit (`Finish`, `Skip for now`, the Step 2
  footer link or Step 4's advanced-setup link), never by closing the
  app mid-wizard; a full settings reset clears it. Driving condition
  for whether the wizard renders as root on app boot. Schema authority in
  [`data-model.md → App settings storage`](../../../data-model.md#app-settings-storage).
- **Provider type enum** — `app_settings.providers[].type` now
  includes `'nvidia-nim'` alongside the existing six. Schema
  authority in
  [`data-model.md → App settings storage`](../../../data-model.md#app-settings-storage);
  UI surface in
  [App Settings · Providers](../app-settings/app-settings.md#generation--providers).

## Screen-specific open questions

- **OAI-compat with a garbage entry on auto-fetch** — the count
  decides the landing ([Where Finish lands](#where-finish-lands)), so
  a 200 OK holding a single garbage entry seeds that entry as the
  narrative model and lands on the story list. Lean: trust the count;
  the first failed turn names the model. Revisit if real endpoints
  surface bad data.
- **Banner dismissal** — should the no-providers banner be
  dismissible (e.g. "Don't show again" → silent until app
  restart)? Lean: no. The banner is the only standing reminder
  for users who skipped; making it dismissible recreates the
  problem skip already solved.
- **Auto-pick model migration** — if our hardcoded auto-pick model
  for, say, OpenRouter gets retired by the provider, the user's
  Narrative profile breaks the next time they generate. This is the
  same failure mode the existing
  [`N problems in Profiles need attention`](../app-settings/app-settings.md#per-profile-error-states)
  banner already covers — no new design needed, but worth flagging
  as a foreseeable flow.
