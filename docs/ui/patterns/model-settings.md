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
- **temperature** — 0–2 slider.
- **max output** — slider with `[✎ custom]` for direct numeric input
  beyond the slider's range. A muted line beneath gives the model's
  [context window](../screens/app-settings/app-settings.md#context-window)
  and its source (`Context window 65,536 · detected`, `· set by you`),
  or `Context window unknown · set it in Providers`. Max output is not
  checked against the window: it is a ceiling, and calls are checked
  on the prompt alone. A server that reserves max output within the
  window (vLLM) refuses a call whose prompt plus it overflows, and a
  model whose output cap sits below what is sent refuses it too, so
  where a call falls back to a default (a close step and the boundary
  call send 16,384) the user sets max output to fit
  ([`chapter-close.md → When a task stops`](../../memory/chapter-close.md#when-a-task-stops)).
- **reasoning** — an effort level: `Provider default` (unset; no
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
  **Conditional** rendering rules:
  - Provider known + model supports → control visible.
  - Provider known + model doesn't → control hidden, info text
    `Reasoning: not supported`. A model flagged off gets no reasoning
    field whatever level is stored, so a level the user can't see
    never goes out.
  - Capability data unavailable → control visible, info text
    `Reasoning: capability data unavailable — the level applies if the model supports it`.

  The rules follow the model the form holds, so picking another model
  re-evaluates them; the stored value stays.

- **timeout** — 5–300s per-attempt slider, `[✎ custom]` for outliers.
  Unset by default: no limit on streamed narrative replies; 300 s per
  attempt on agent calls (`generateStructured` and `generateToolStep`,
  so two provider attempts stay within ~10 minutes; see
  [`generation-pipeline.md → Two retry tiers`](../../generation-pipeline.md#two-retry-tiers-both-at-phase-level)).
- **structured output** — agents only; not on narrative. Two options:
  `In the prompt` (stores `auto`; a stored `force-off` shows as it) and
  `Native` (stores `force-on`), which applies even on a model whose
  `structuredOutput` capability reads `false`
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
    (`Happenings` and `Awareness` stay separate). `single` needs a large
    window.
  - **Tools** (`separate` / `shared`): each task's own tools, or the
    shared per-part prose tool list (14 tools) on every prose task
    (`Happenings` and `Awareness` keep their own tools). `shared` keeps
    the chapter cached on more models, at some cost to a weak one.
    Disabled under `single`, where it has no effect.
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

  | Wire             | Provider types                                     | Reserved paths                                                                                                 |
  | ---------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
  | Chat Completions | OpenAI-compatible, NanoGPT, NVIDIA NIM, OpenRouter | `model`, `messages`, `tools`, `tool_choice`, `stream`, `stream_options`, `max_tokens`, `max_completion_tokens` |
  | Messages         | Anthropic                                          | `model`, `messages`, `system`, `tools`, `tool_choice`, `stream`, `max_tokens`                                  |
  | Responses        | OpenAI                                             | `model`, `input`, `instructions`, `tools`, `tool_choice`, `stream`, `max_output_tokens`, `store`, `include`    |
  | Gemini           | Google                                             | `contents`, `systemInstruction`, `tools`, `toolConfig`, `generationConfig.maxOutputTokens`                     |

  The merge runs before the call is captured, so a captured body is the
  body sent. JSON-validated; warning if invalid.

## Which fields an owner shows

| Owner                | Structured output | Chapter close | Everything else |
| -------------------- | ----------------- | ------------- | --------------- |
| Narrative profile    | —                 | —             | ✓               |
| Agent profile        | ✓                 | ✓             | ✓               |
| Narrative override   | —                 | —             | ✓               |
| Agent override       | ✓                 | —             | ✓               |
| `lore-mgmt` override | ✓                 | ✓             | ✓               |

An agent profile can serve any agent, so it shows the Chapter close
segments under a label that says they do nothing for any other agent.
An override serves one slot, so only the `lore-mgmt` row shows them,
with no such note. An unset field means the call's own fallback on
either owner.
