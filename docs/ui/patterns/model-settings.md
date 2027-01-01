# Model settings form

The fields that set how a model is called: the model itself, its
sampling and limits, and the advanced payload. Two owners hold them, an
App Settings profile and a story's model override, with one shape
(`ModelSettings` in
[`data-model.md → App settings storage`](../../data-model.md#app-settings-storage)),
so one form edits both. The host wraps it: a profile card adds the
profile's name and description, an override row its `×` and its
collapsed summary.

Sister patterns:
[`provider-model-picker.md`](./provider-model-picker.md) (the model
field) and [`forms.md`](./forms.md) (the slider row, the segment
selector row, Select and the stacked-label rule at narrow widths).

Used by:

- [App Settings · Profiles → Narrative profile](../screens/app-settings/app-settings.md#narrative-profile-always-present)
- [App Settings · Profiles → Agent profiles](../screens/app-settings/app-settings.md#agent-profiles)
- [Story Settings · Models tab](../screens/story-settings/story-settings.md#models-tab--overrides-only)

## Fields

- **provider/model** —
  [ProviderModelPicker primitive](./provider-model-picker.md).
  Sets the provider and model. Trigger shows the modelId
  and capability icons; the open picker carries type-to-search,
  cross-provider Favorites, grouped provider sections, and a
  sticky-footer custom-add composer.
- **temperature** — slider, step 0.05, from 0 to 1 on an Anthropic
  model and from 0 to 2 on any other, or with no model picked: the
  Anthropic adapter clamps anything above 1. A stored value above the
  maximum shows as stored, the thumb at the end, and while the call
  sends temperature a hint says the provider caps it at 1 (a disabled
  control shows its note instead); the form never rewrites it. A value
  typed above the maximum clamps on blur. Whether a call sends it at
  all depends on the provider type, the model and the reasoning level
  the call sends (no level at all on a model whose reasoning flag reads
  off), since the Anthropic and OpenAI adapters drop it on some models
  without an error:
  - The model takes no temperature → control disabled, with a note
    that it isn't sent to this model. On Anthropic that is every Claude
    5.x model, Opus 4.7 and 4.8, and a `claude-` id the adapter doesn't
    recognise; on OpenAI a reasoning model that refuses sampling.
  - The model takes it only while it doesn't reason → control disabled
    while the call reasons, with a note that it isn't sent while
    reasoning is on and that reasoning `none` sends it. On Anthropic
    that is every other Claude model, and an id without `claude-` in it,
    which the adapter treats as a legacy model, at any level but `none`,
    since the app never asks the adapter to keep temperature with
    thinking; on OpenAI a reasoning model that takes temperature at
    `none`, at any level but `none`, unset included. When the model's reasoning flag
    reads off, no level is sent and none can be chosen, so the note is
    the plain one that no temperature is sent to this model.
  - Otherwise, and on every other provider type → control enabled.

  The stored value stays while the control is disabled. The rule is
  `temperatureSendOf` in `lib/ai`, a table a test keeps in step with
  the adapters' own.

- **max output** — slider from 256 to 32,768, step 256, with
  `[✎ custom]`: a whole number typed beyond the range is kept, the
  thumb pinned at the nearer end. A muted line beneath, while the form
  holds a model whose provider is stored, gives the model's
  [context window](../screens/app-settings/app-settings.md#context-window)
  and its source (`Context window 65,536 · detected`, `· set by you`),
  or `Context window unknown · set it in Providers`. Every state of the
  line carries a `Set window` link to that model's window editor on
  Providers, where the host offers it (a profile card does). Max output is not
  checked against the window: it is a ceiling, and calls are checked
  on the prompt alone. A server that reserves max output within the
  window (vLLM) refuses a call whose prompt plus it overflows, and a
  model whose output cap sits below what is sent refuses it too, so
  where a call falls back to a default (a close step and the boundary
  call send 16,384) the user sets max output to fit
  ([`chapter-close.md → When a task stops`](../../memory/chapter-close.md#when-a-task-stops)).
- **reasoning** — a dropdown `Select` of effort levels: `Provider default` (unset; no
  reasoning field is sent), then `none`, `minimal`, `low`, `medium`,
  `high`, `xhigh`, `max`. A stored `none` is sent, asking the model not
  to reason; it is not the same as unset. Each provider type maps the
  level onto its own wire. The Chat Completions types (OpenAI-compatible,
  NanoGPT, NVIDIA NIM, OpenRouter) send it as stored, and a server may
  refuse a level it doesn't take. The OpenAI, Anthropic and Google
  adapters map it per model: a level the model doesn't take goes out as
  the nearest one it does, a model that can't turn reasoning off gets
  its lowest setting for `none`, and an OpenAI id the adapter doesn't
  take as a reasoning model gets no reasoning field at all.
  **Conditional** rendering rules, on the model's resolved `reasoning`
  flag, detected or set by its
  [`🧠` badge](../screens/app-settings/app-settings.md#models--split-by-capability):
  - `true` → control visible.
  - `false` → control hidden, info text
    `Reasoning: not supported` with a line that no level is sent to
    this model: a model flagged off gets no reasoning field whatever
    level is stored, so a level the user can't see never goes out.
  - Absent (unknown: detection reported nothing and no badge set it,
    or there is no model or provider) → control visible, info text
    `Reasoning: capability data unavailable — the level applies if the model supports it`.
  - Model the app treats as always reasoning (its id's reasoning
    capability is `enforced`; today NanoGPT ids ending `:thinking` or
    `-thinking`, a trailing `:<suffix>` after it included) → control
    visible as usual; under a stored `none`, a hedged note that some
    always-reasoning models refuse `none` and the
    call fails (the app can't tell which). It is a note only: the stored value stays, and nothing is
    blocked or rewritten.

  The rules follow the model the form holds, so picking another model
  re-evaluates them; the stored value stays.

- **timeout** — 5–300 s per-attempt slider, step 5, `[✎ custom]` for
  outliers, a positive whole number of seconds. Unset by default: no
  limit on streamed narrative replies; 300 s per attempt on agent calls
  (`generateStructured` and `generateToolStep`, so two provider
  attempts stay within ~10 minutes; see
  [`generation-pipeline.md → Two retry tiers`](../../generation-pipeline.md#two-retry-tiers-both-at-phase-level)).
  The unset input's placeholder says which: `no limit` on a narrative
  owner, `300 s` on an agent owner.
- **structured output** — agents only; not on narrative. Two options:
  `In the prompt` (stores `auto`; a stored `force-off` shows as it) and
  `Native` (stores `force-on`), which applies even on a model whose
  `structuredOutput` capability reads `false`, where a hint under the
  control says it is sent anyway
  ([`app-settings.md → Override semantic`](../screens/app-settings/app-settings.md#override-semantic--trust-the-user)).
  How each reaches the wire:
  [`architecture.md → Structured output`](../../architecture.md#structured-output--the-json-contract-is-not-pack-content).
- **Chapter close** — two segment selectors, the close's two switches
  ([`data-model.md`](../../data-model.md#app-settings-storage)
  `closeConversation` and `closeTools`), setting how a close uses the model,
  since the right shape depends on it
  ([`chapter-close.md → Conversations`](../../memory/chapter-close.md#conversations)):
  - **Conversation** (`split` / `single`): one conversation per task,
    or one shared conversation per chapter part across its prose tasks
    (`Happenings` and `Awareness` stay separate). The hint says what
    `single` costs: more tokens sent, and a large window.
  - **Tools** (`separate` / `shared`): each task's own tools, or the
    shared per-part prose tool list (14 tools) on every prose task
    (`Happenings` and `Awareness` keep their own tools). `shared` keeps
    the chapter cached on more models, at some cost to a weak one.
    Under `single` it is disabled and shows `shared`, with a line that
    one conversation always shares its tools. Picking `single` leaves
    the stored Tools value as it is, and that value shows again under
    `split`.
- **Advanced — custom JSON payload** — collapsed by default. Merged on
  top of the constructed request body, in the wire's own names (`top_k`
  on a Chat Completions server, `generationConfig.topK` on Google):
  parameters we don't surface in UI (`top_k`, `seed`,
  `repetition_penalty`, etc.), and an escape hatch for those we do (a
  raw thinking budget, `chat_template_kwargs`). The merge is deep: a
  JSON object merges into the body's object key by key, at any depth,
  so `generationConfig.topK` keeps the rest of the adapter's
  `generationConfig`; anything else, an array or `null` included,
  replaces the value, and `null` goes out as `null`. Keys the app's own
  bookkeeping reads are dropped: the prompt, the model, the stream, the
  tools and the output limit, and on OpenAI's Responses API the `store`
  and `include` its unstored tool replay relies on. A value that would
  replace an object holding a reserved key is dropped with it, and each
  drop logs at debug with its path. The list, each path dotted from the
  body's root, is `RESERVED_CUSTOM_JSON_PATHS` in `lib/ai`:

  | Wire             | Provider types                                     | Reserved paths                                                                                                                                                                             |
  | ---------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | Chat Completions | OpenAI-compatible, NanoGPT, NVIDIA NIM, OpenRouter | `model`, `messages`, `tools`, `tool_choice`, `stream`, `stream_options`, `max_tokens`, `max_completion_tokens`                                                                             |
  | Messages         | Anthropic                                          | `model`, `messages`, `system`, `tools`, `tool_choice`, `stream`, `max_tokens`                                                                                                              |
  | Responses        | OpenAI                                             | `model`, `input`, `instructions`, `tools`, `tool_choice`, `stream`, `max_output_tokens`, `store`, `include`                                                                                |
  | Gemini           | Google                                             | `contents`, `systemInstruction`, `system_instruction`, `tools`, `toolConfig`, `tool_config`, `generationConfig.maxOutputTokens`, `generationConfig.max_output_tokens`, `generation_config` |

  A wire's reserved paths cover each spelling the wire accepts: Gemini
  reads `system_instruction` as it reads `systemInstruction`, so both
  are reserved, and `generation_config` is reserved whole (no second
  config object is ever sent; write the wire's camelCase
  `generationConfig`). The merge runs before the call is captured, so a
  captured body is the body sent.

  The help text under the field lists the reserved paths for the
  drafted model's provider type, or says they depend on the provider
  while no model is picked or its provider is gone. An inline warning
  names each path of the typed object the merge would drop, read from
  the merge's own
  `droppedCustomJsonPaths`; the value still saves as typed. Text that
  isn't a JSON object (an array, a scalar, unparseable) shows a warning
  and refuses the save; an emptied field unsets the payload.

**Unset.** A slider left unset shows an empty input with its
placeholder, its track muted and the thumb at the start; clearing the
input unsets the field, as `Provider default` does for reasoning and
an emptied payload for custom JSON. Structured output and the two
Chapter close segments have no unset. Each shows what unset behaves
as: `In the prompt`, `split` and `separate`.

**Typed commas.** Max output and timeout read a comma as a thousands
separator (`128,000` is 128000), and text with a comma out of that
grouping doesn't parse, so blur puts back the value from before typing;
temperature reads it as a decimal point (`0,7`).

## Which fields an owner shows

| Owner                | Structured output | Chapter close | Everything else |
| -------------------- | ----------------- | ------------- | --------------- |
| Narrative profile    | —                 | —             | ✓               |
| Agent profile        | ✓                 | ✓             | ✓               |
| Narrative override   | —                 | —             | ✓               |
| Agent override       | ✓                 | —             | ✓               |
| `lore-mgmt` override | ✓                 | ✓             | ✓               |

An agent profile can serve any agent, so it shows the Chapter close
segments under a note that only a chapter close reads them, on the
profile assigned to `Lore management`, a name that doesn't say it closes
chapters.
An override serves one slot, so only the `lore-mgmt` row shows them,
with no such note. An unset field means the call's own fallback on
either owner.
