# Aventuras — architecture

How the pieces fit together. `docs/data-model.md` tells you what's stored;
`docs/tech-stack.md` tells you what it's built with; this doc tells you
how code is organized and how cross-cutting concerns thread through it.

Living doc. Add sections as decisions solidify, update as implementations
settle.

The generation-pipeline framework — phases, orchestrator, action layer,
event bus, transactions, concurrency model — lives in its own doc at
[`docs/generation-pipeline.md`](./generation-pipeline.md). This doc
covers the surrounding pieces: prompt-authoring (templates, packs,
macros, filters), the settings shape templates consume, translation
as a pipeline concern, the retrieval-phase contract the rest of the
pipeline depends on, agent-orchestration overview (with detail
pointing into [`memory/`](./memory/README.md)), and the model context
window every generation call is checked against.

---

## Prompt templates and authoring

The pipeline revolves around **one unified `generationContext` object**
that every prompt template within a context group receives (see
[`generation-pipeline.md → Run-scoped state`](./generation-pipeline.md#run-scoped-state--intermediates-and-per-kind-contexts)
for the shape). Templates don't take bespoke inputs — they pull what
they need from that single context, and pipeline phases write
intermediate results back to the same context so later templates can
read them.

### The single-context principle

- **One shape per group, rendered to every template in that group.** No
  per-template input wiring; if a template needs the narrative result,
  it references `intermediates.narrativeResult` from the same context
  that the narrative template used to receive `entries`.
- **Pipeline intermediates flow through the context.** `retrievalResult`,
  `narrativeResult`, `classificationResult` and `translationResult` are
  written by phases into the run's `intermediates` and become available
  to later templates in the same run.
- **Pack variables (user-defined custom fields) sit alongside built-ins.**
  A pack author sees the same API surface a built-in template sees.
- **No prop-drilling between phases or templates.** A phase calls the
  group's context builder (`buildGenerationContext`) with run identity
  and run-scoped flags, and nothing else; the builder reads the domain
  data itself — the prompt buffer and last turns from SQLite,
  definition and settings from the open story, entities from the
  entities store — so no phase can hand the group a slice of its own
  and quietly stop the context being unified. Run-scoped values flow
  through the pipeline's `intermediates` bag. Templates render against
  the builder's output.
- **The prompt buffer is read, not filtered from a working set.** The
  entries store holds the reader's window, which grows with scroll-up
  paging and shrinks on reload; composing the buffer from it would cap
  it below what
  [`cadence.md → Composition rule`](./memory/cadence.md#composition-rule)
  asks for and make prompt content a function of scroll position. The
  builder and the retrieval phase both go through `readPromptBuffer`,
  so the pools are priced against the same window the prompt carries —
  two reads at two moments, not one shared result.
- **`entries` is the only budget-governed collection.** A second,
  wider entries variable would let a template render past the window
  retrieval measured, leaving rows seated against a budget for a
  prompt that was never sent. `lastTurns` is the deliberate exception
  and is bounded at two rows by its own query, so the buffer knobs
  cannot cut it: per-turn classification needs the action that caused
  a state change alongside the prose around it. Which kinds those two
  rows are depends on when in the run the phase asks — the narrative
  fold reads them before its own reply is committed — so a template
  must not assume an action/reply pair. The piggyback fallback
  classifier takes its write target from that same read, so the row
  the extracted state lands on is a row the prompt rendered.

- **The classifier fold sees the run's retrieval bundle.** It reads
  `intermediates` like every other caller, so the piggyback fallback
  classifier now renders against populated buckets where it once
  rendered empty ones. Nothing in the bundled classifier template
  reaches for them; a pack may.
- **Scene state comes from one entry, not from every entry.** Rows
  reach a template as prose and position only. Their metadata carries
  entity ids, and substitution allocates a placeholder for every id it
  walks, so a window's worth of historical rosters would put
  long-departed entities back in the map — where the classifier's
  reference check reads presence as "the model was shown this".
  `sceneMetadata` carries the current scene, sourced from the most
  recent AI-authored entry: classification writes scene state, so it
  lives on AI-authored rows and a `user_action` only inherits it
  forward. The retrieval phase scopes its pools through that same
  read, so the ranker and the prompt describe one scene rather than
  two derivations that agree only while inheritance is perfect.
  `previousMetadata` is the deliberate exception — it feeds
  `lastSeenAt`, which needs the immediately-previous entry's id,
  location and world time as one coherent triple, so it stays on the
  branch tail.
- **An unread variable costs no query.** The group offers the same
  variables to every story template — a pack decides what it needs,
  not the builder. But the builder asks the engine which variables the
  template actually references (following `{% include %}`), and skips
  the read behind one it never mentions; the variable is still there,
  just empty. The fallback classifier template reads `lastTurns` and
  never names `entries`, so its build skips the prompt-buffer read.
- **`entity.id` exposed to templates is the placeholder, not the
  UUID.** Per
  [`data-model.md → ID shape`](./data-model.md#id-shape--kind-prefixed-uuids-throughout)
  and
  [`generation-pipeline.md → ID placeholder substitution`](./generation-pipeline.md#id-placeholder-substitution),
  the substitution layer swaps prefix-tagged UUIDs for short
  placeholders (`c1`, `l1`, `lo1`, …) at context-construction time
  — before Liquid renders. Pack authors writing
  `{{ entity.id }}` always get the placeholder; the UUID is never
  exposed to template-rendering code.

### Formatting lives in Liquid, not in the context builder

A direct consequence of the single-context policy: **the unified
context carries relatively raw data, and prompt-specific formatting
happens inside the Liquid template.** The alternative — pre-formatted
variants for each consuming template — would bloat the context and
force every prompt to share identical text shape. Neither is
acceptable. And more importantly, this community tinkers — pack
authors and power users want real control over the prompts they're
shipping to the LLM. Liquid is the lever they pull.

In practice:

- The context carries structured data (entity arrays, happening sets,
  chapter lists, etc.) in close-to-native form
- Templates iterate, filter, conditionally render, and format using
  Liquid's built-in tags + filters
- **Custom Liquid filters** are the escape hatch for transforms that
  would be ugly in raw Liquid or get reused across templates; they're
  implemented in code once and exposed to every template

### Custom filters: the author's toolbox

Built-in filters are for **data shaping and utility**, not text
formatting. Text formatting happens in the template directly (via
variable rendering) or inside a macro (see below). A code-side
formatter would lock the text shape in code where authors can't
override it — that violates the north star. Two categories:

**Selectors** (filter or reshape arrays; return arrays):

- `by_kind: 'character'` — filter entity array by kind discriminator
- `active` / `staged` / `retired` — filter entities by status
- `known_to: pov_character` — filter happenings by the POV character's
  awareness links, so only facts the character knows appear
- `involving: entity_id` — filter happenings by involvement
- `recent: n` — last N entries
- `sorted_by: 'field'` — sort with a named key

**Utilities** (stateless transforms; return primitives):

- `tokens` — count tokens of a string or array (backed by
  `js-tiktoken`)
- `truncate_tokens: n` — truncate to N tokens, smart at sentence
  boundaries
- `prose_join` — `["A","B","C"]` → `"A, B, and C"`
- `one_line` — a string with every whitespace run, line breaks
  included, as one space, for a value that must keep to its line: a
  labelled state line or a one-line list item
- `json` — stringify for cases where the prompt embeds JSON literally
- `has_keyword: source_text` — truthy when any of the filter's
  keywords appear in source_text

Real list grows as templates demand. Implementation: each filter
registers with LiquidJS at app init via `engine.registerFilter(name,
fn)`. Filter function is TypeScript, typed end-to-end.

### Macros — reusable Liquid snippets, not code-side formatters

Text formatting — an entity's state lines, a happening rendered for memory
recall, an output-format directive — belongs in **macros**, not
filters. A macro is a `.liquid` snippet included from other templates
via `{% include 'macro-id' %}`. The old app had a `staticContent`
group for this but never really used it; v2 names the concept `macros`
and leans on it heavily.

Every macro is created with a **context group tag**. The group drives:

1. **Editor awareness** — the Liquid editor's autocomplete shows the
   group's variables when editing the macro (same registry that powers
   template autocomplete)
2. **Include compatibility** — a template or macro in group G (`G !== 'staticContent'`)
   can only include macros tagged with G or `staticContent` (the fallback for
   group-free macros that read no context variable, only what an
   include passes them, like output-format directives); a `staticContent`
   macro can only include other `staticContent` macros. Local edge validity
   guarantees transitive group safety across macro→macro chains, and
   `validatePackIncludes` also rejects include cycles (`include-cycle`). The
   editor, once it ships, flags mismatches at author time; `loadPack`
   rejects them at load time. Full post-v1 linter and editor UX lands with pack-design — see
   [`parked.md → Pack validation contract`](./parked.md#pack-validation-contract)

Example built-in macros:

- `macro_entity_state` (`generationContext`) — an entity's state
  lines, shared by every block that shows an entity
  ([Entity state on the template surface](#entity-state-on-the-template-surface))
- `macro_item_line` (`generationContext`) — one held or loose item's
  line, shared by `Holds:` and `Here:`
- `macro_memory_blocks` (`generationContext`) — the pinned and
  retrieved memory sections of a turn's prompt, read straight from the
  group's retrieval variables
- `macro_state_emission` (`generationContext`) — the piggyback state
  block's output contract, which reads whether places are listed and
  the world-time basis
- `macro_suggestion_emission` and `macro_suggestion_emission_json`
  (`generationContext`) — the tagged and JSON suggestion instructions,
  which read the suggestion count and slots and include
  `macro_suggestion_voice`
- `macro_narrator_instructions` (`staticContent`) — the narrator's
  standing instructions: its role and the mode, lead and narration
  rules, given as parameters, shared by the per-turn narrative and the
  wizard's opening
  ([System and user halves](#system-and-user-halves))
- `macro_output_format_narrative` (`staticContent`) — the output
  instruction block for narrative generation
- `macro_wizard_genre_context` (`wizard`) — the genre output contract
  plus the state that grounds it, shared by the genre generate and
  refine templates

**Generate / refine pairs share one macro.** A field the user can
iterate on has two templates — `tmpl_wizard_genre` and
`tmpl_wizard_genre_refine` — differing only in the leading directive
and the revise block. Everything else (the output contract and the
grounding state) lives in one macro both include. Splitting them the
other way duplicates the quality bar, which is the part most likely
to be tuned and so the part most likely to drift. A refine template
reads `current` and `instruction`; it carries no `guidance`, which
steers a generate.

### System and user halves

Every template has two Liquid sources, a **system half** and a **user
half**, and a call sends them as a system message followed by one user
message. The narrative call is exactly that pair; an agent that loops
over tool calls sends the pair first and appends its steps after it.

- **Both halves render against the same context.** Either may include
  any macro its group allows, the include validator checks both, and
  a template reads the union of what its halves read, so an unread
  variable still costs no query. Each half renders on its own, though:
  a variable one half assigns or captures is unset in the other.
- **A blank system half is legal.** The call then sends no system
  message, since providers reject an empty one, unless the
  [structured-output contract](#structured-output--the-json-contract-is-not-pack-content)
  supplies one.
- **A blank user half is a template error,** raised the way a render
  failure is: there would be nothing for the model to answer.

**The system half is stable.** It holds what stays the same across a
story's calls of that template, its standing instructions and the
story definition, and must render byte-identically from one call to the
next unless the user changes what it reads: the story, or a setting it
resolves through. Turning the story's piggyback on or off, for one,
changes `piggybackFires`. The one other change is the lead's name, which
a pass's reveal can rename, rarely enough that the miss costs little. A
system half names the lead and never brackets an id: placeholders are
allocated per call, in the order the context is walked, so an id there
would move it every call. Everything that changes per call
goes in the user half: the scene, retrieval, the history, and a format
directive that depends on a per-call flag. Providers send the system
message first and cache from the start of the request, so one per-call
byte there moves the prefix every one of them reuses. Like the
[empty-bucket rule](#empty-retrieval-buckets--author-contract), this is
an author contract; the deferred
[pack validator](./parked.md#pack-validation-contract) warns on a
system half that reads a per-call variable. A block that points at
user-half content by position ("the LAST entry above") stays in the
user half beside it.

A close's prose tasks' templates are the one exception. They hold the
chapter or part in the system half, so it stays cached across tasks
whose tool lists differ
([`memory/chapter-close.md → Conversations`](./memory/chapter-close.md#conversations)),
and that half is stable across a part's tasks, not across the story. A
close's boundary and metadata calls follow the rule, and so do the
Happenings and Awareness tasks, which don't read the prose.

**The cache marker.** OpenAI-compatible servers generally reuse a
request's longest matching token prefix on their own, so for them the
order of the blocks is what counts. Anthropic
caches only at an explicit breakpoint, so on an `anthropic` provider,
and on an `openrouter` provider for a model id starting `anthropic/`,
whose adapter sends the marker on as `cache_control`, the call layer
marks the last system block of the request as sent, the
structured-output contract included. Anthropic ignores a marker whose
prefix is too short, at no cost, and charges extra to write the cache,
so the marker goes only on calls that follow each other closely: the
narrative call, and the piggyback fallback classifier when it is the
turn's regular classifier because piggyback isn't firing, at a turn's
pace, and every tool step of a close's task, at an agent's, where the
marker pays from the task's second step. The periodic classifier,
suggestion refresh, a close's boundary and metadata calls and the
wizard carry none.
Wider caching is
[parked](./parked.md#prompt-cache-optimization).

The bundled pack splits its templates this way:

| Template                                                 | System half                                                                       | User half                                                                                                                                                                                                    |
| -------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Per-turn narrative                                       | The standing instructions, Setting, Genre, Tone, Calendar, the output-format line | In scene, Current location, Current time, the location map and held items, the memory blocks, the ID instructions, Story so far, the state and suggestion emission                                           |
| Piggyback fallback classifier                            | Calendar, the mode rule                                                           | Everything else in its order: the ID roster and the lead, the scene, the location map and held items, the memory blocks, the characters the turn names, the turns and the report directives that follow them |
| Periodic classifier                                      | The role line and the rules, the mode rule among them                             | The Known lists, the lead and the turns                                                                                                                                                                      |
| Suggestion refresh                                       | Setting, Genre, Tone                                                              | In scene, Story so far, the next-turn options and the reader's draft                                                                                                                                         |
| Chapter boundary                                         | The instructions                                                                  | The length range every candidate keeps the chapter within (half to one and a half thresholds), the active threads, the candidate turns                                                                       |
| Chapter metadata (whole chapter)                         | The instructions, the mode rule                                                   | The previous chapter's summary, the open threads, the lead and the narration, the chapter's entries                                                                                                          |
| Chapter metadata (a part)                                | The instructions, the mode rule                                                   | The previous chapter's summary, the open threads, the lead and the narration, the part's entries                                                                                                             |
| Chapter metadata (merge)                                 | The instructions                                                                  | The previous chapter's summary, the open threads, the part summaries in order                                                                                                                                |
| Close tasks (Lore, Identity, Threads, Upkeep, Lifecycle) | The close instructions, the mode rule among them, then the part's turns           | The task's instructions, the lead, its starting rows and the writes so far                                                                                                                                   |
| Close tasks (Happenings, Awareness)                      | The close instructions, the mode rule among them                                  | The task's instructions, the lead, its starting rows (Happenings' clusters; Awareness's rows and the chapter's summary) and the writes so far                                                                |
| Wizard templates                                         | Empty; on the prompt-injection path the structured-output contract supplies one   | Everything                                                                                                                                                                                                   |

**The standing instructions are shared macros.** One holds the
narrator's, given the mode, the narration person and the lead's name,
and the per-turn narrative and the wizard's opening both include it;
its rules are
[`principles.md → Mode, lead, and narration`](./ui/principles.md#mode-lead-and-narration--three-orthogonal-concepts).
Another holds the voice of next-turn suggestions, given the mode, the
wrap person and the lead's name. The tagged and the JSON suggestion
emissions include it, so every path that writes chips carries it: the
narrator's reply, the fallback classifier's fold and the refresh call
([`reader-composer.md → Next-turn suggestions`](./ui/screens/reader-composer/reader-composer.md#next-turn-suggestions)).
Each reads no context variable, only its parameters, so each is
`staticContent`; the two suggestion emissions that include the voice
read the group's variables and are `generationContext`. A
template passes the lead its context resolves: `lead`, the branch's
lead through `resolveLeadLogged`, absent when the branch has none
([`data-model.md → The lead`](./data-model.md#the-lead)), or the
wizard draft's. Without a lead the instructions name none, and
narration in first or second person still holds.

**Every history marks the user's turns.** Story so far (the suggestion
refresh's among them), the fallback's turns, the periodic classifier's
turns, the entries the chapter metadata call reads, whole or by part,
and the turns a chapter close task's prompt shows
([`chapter-close.md → Conversations`](./memory/chapter-close.md#conversations))
mark a `user_action` entry as the user's, so a model can tell the lead's
attempt or a direction from the narration; the opening and the replies
render unmarked, though the close's turns also label the opening and each
reply. The mark costs a few tokens per user turn.

**Every history marks where the lead changes.** Each entry records the
lead it was written under
([`data-model.md → The lead`](./data-model.md#the-lead)), and the
same histories name the branch's lead today, so a turn written under
another would read as today's. One helper walks the turns a prompt
renders, starting from the lead the prompt names, and gives a turn
`leadMark` when its lead differs from the previous turn's (the first
turn's from the named lead's): `{ id, name }`, the id in the prompt's
own scheme; `{ gone: true }` for a character no longer in the story; or
`{ none: true }` for a run written with no lead. The chapter metadata
call, whole or by part, renders with no id map, so a mark naming a
character there is `{ name }` with no id, and the lead its context
names is a name alone: an id there would be a raw entity id reaching
the pack. A namesake switch reads ambiguously there, which a summary
that names its characters anyway can bear. `macro_story_entry`
prints a marked turn's mark on a line before it, saying who "I" and
"you" are from there; its `ids` argument, which every include passes,
sets the id's form: bracketed (`[c1] Name`) in the fallback
classifier, after the name (`Name (c1)`) in a close's turns, as the
close's own lists write it, and none in the narrator's history,
the suggestion refresh and the chapter metadata calls. A `{ gone }`
run's "I" names no row, so a model writes no fact about it rather than
crediting the lead of today. The periodic classifier prints the
mark in its turn header, and its turn intro explains marks only when a
turn is marked. A line naming the lead ("'I' and 'you' in the
turns are the lead") sits in a user half, and adds "except where a turn
names another" only when a turn in the prompt is marked. A story whose lead never changed
gets no marks and renders as before; one that changed gets a mark per
run, not per turn.

**The narrator's and the refresh's histories explain their marks.**
Neither holds a lead line. The narrator names the lead in its standing
instructions, a system half that can't take a per-call clause, and
both name it in the suggestion voice, for the next turn's voice, which
is always today's lead's and so takes no clause. When a turn in Story
so far is marked, one line opens it instead: a note before a turn says
who "I" and "you" are from that turn to the next note, over the
instructions, and the turns before the first note were written under
the lead the prompt names, or with none when it names none. The line
never says the last run is today's lead's: after a switch with no turn
since, the latest run isn't today's lead's. Unmarked, it
doesn't render, and neither system half changes.

### Prompt sections

A template marks its parts with a block tag,
`{% section 'id' %}…{% endsection %}`, and the engine records each
section's rendered text. A turn's two calls, the narrative and the
fallback classifier, count those texts into the entry's token
breakdown
([`data-model.md → Entry metadata shape`](./data-model.md#entry-metadata-shape)),
which the reader shows by section
([`entry-card.md → Token panel`](./ui/patterns/entry-card.md#token-panel)).
The tag writes its body through unchanged: it adds no bytes, so the
system half and the cached prefix stay as they were, and it opens no
scope, so an `assign` inside a section holds after it. It hides nothing
from the variables a template reads either. The context builder skips
the history and the scene when the template doesn't read them
(`templateReads`), so a variable read only inside a section must count
as read, or the prompt goes out without it.

- **Ids** come from a closed vocabulary the reader can name:
  `instructions`, `setup`, `roster`, `scene`, `places`, `entities`,
  `lore`, `happenings`, `threads`, `chapters`, `history` and `output`.
  An unknown id counts as Other and logs a warning once per id per
  session; the deferred
  [pack validator](./parked.md#pack-validation-contract) flags it.
- **An id may repeat**, and its counts add up: the narrator's
  instructions in the system half and the ID instructions in the user
  half are both `instructions`. Of nested sections, the innermost
  counts the text.
- **Other** is what no section holds: the call's estimate less every
  named section, floored at zero. A pack that marks nothing shows one
  Other line equal to the whole prompt.
- **The memory blocks macro carries its own tags**, so every template
  that includes it gets them.

The bundled pack tags its two turn templates this way; the others carry
no tags, and one that comes to record its sections adds them:

| Section        | Per-turn narrative                                                              | Piggyback fallback classifier                                                   |
| -------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `instructions` | The standing instructions and the note on the user's turns; the ID instructions | The mode rule; the report directives                                            |
| `setup`        | Setting, Genre, Tone, Calendar                                                  | Calendar                                                                        |
| `roster`       | —                                                                               | The ID roster and the lead                                                      |
| `scene`        | In scene, Current location, Current time                                        | In scene, Current location                                                      |
| `places`       | The location map                                                                | The location map                                                                |
| `entities`     | The wider world                                                                 | The wider world; the characters the turn names                                  |
| `lore`         | Relevant lore                                                                   | Relevant lore                                                                   |
| `happenings`   | What has happened                                                               | What has happened                                                               |
| `threads`      | Active and background threads                                                   | Active and background threads                                                   |
| `chapters`     | Earlier chapters                                                                | Earlier chapters                                                                |
| `history`      | Story so far                                                                    | The earlier turns and this turn                                                 |
| `output`       | The output-format line, the state and suggestion emission                       | The suggestion emission, and the structured-output contract the call layer adds |

### Structured output — the JSON contract is not pack content

Agent calls that parse a typed reply (wizard assist, classifiers)
declare a Zod schema in code; `lib/ai` renders it into the call at
request time, so templates carry creative content only and a pack
edit can never break reply parsing. Field descriptions authored with
`.describe()` on the schema reach the model as comments on the
rendered interface. The `structuredOutput` param of the call's
settings, the profile's or a story override's, picks the mechanism.
`auto` (the form's `In the prompt`) renders it into the prompt as a
TypeScript `interface Response` block via AI SDK middleware
(`lib/ai/prompt-schema.ts`), on every provider type; a stored
`force-off` does the same. `force-on` (`Native`) sends the schema as
the provider-native response format, whatever the model's detected
`structuredOutput` capability says: detection informs the model's
badge, never the path a call takes.

Under `force-on` each provider type sends its own form: a `json_schema`
response format on the Chat Completions types, `text.format` on
OpenAI's Responses API, `generationConfig.responseJsonSchema` on
Google, and on Anthropic `output_config.format` where the adapter's
table marks the model native and its `json` tool elsewhere, whose cut
reply is refused outright
([`generation-pipeline.md → Cut-off replies`](./generation-pipeline.md#cut-off-replies)).
On the Chat Completions types and OpenAI, which ask for OpenAI's strict
structured output (`strict: true`), the schema sent is a converted copy,
since strict mode refuses a schema with an optional property: every
property is listed as required, a property the schema leaves optional
becomes nullable, at every depth (nested objects, array items, union
members), an object that sets no `additionalProperties` closes with
`false` while a record's value schema stays, a `oneOf` becomes an
`anyOf`, and `default` keywords are dropped. Anthropic and Google get
the schema as Zod writes it: Anthropic's adapter picks its native format
or its `json` tool by the schema's optional properties, and a converted
schema, holding none, would always go native, past the union-typed
parameters Anthropic's native format allows. Before the Zod parse, a
`null` the model sent for a property the schema leaves optional is
removed on every type, so the parsed value is what the prompt path would
produce, while a property the schema itself makes nullable keeps its
`null` (`lib/ai/native-schema.ts`). The prompt path renders and parses
the schema as it is.

The injected contract is split across the
[two halves](#system-and-user-halves). Its lead-in and the interface
block go at the end of the system message, which the middleware
creates when the template's system half is blank: the contract is
fixed by the call site and the story's settings, so it belongs to the
stable prefix. Its closing
"Output ONLY the JSON object" line goes at the end of the user message,
where the models that need the prompt-injection path follow a format
instruction best.

A close's tools follow the same rule. Each tool's description and Zod
schema are code, beside the tool in `lib/pipeline/definitions/close-agent/`,
and the provider's native tool calling sends them, so a pack edit can't
misstate a schema the runner parses with.

### Template and macro id space

Template ids are a **closed static union**: the render entry
(`renderTemplate`) accepts only a known `TemplateId`, so authors edit
content within a fixed template set rather than defining arbitrary
template pipelines. Macro ids carry a `macro_` prefix
(e.g. `macro_output_format_narrative`); the engine merges each
template's two halves (keyed `<id>#system` and `<id>#user`) and every
macro into one flat lookup for include resolution, and the prefix keeps
that merged namespace collision-free.

### Empty retrieval buckets — author contract

A type's bucket can be empty — cold stories (no entries yet for
the classifier to extract from), narrow scenes (no candidate
scored above
[`min_score_threshold`](./memory/retrieval.md#per-type-retrieval-budgets)),
or post-rollback states. Templates iterating over a retrieval
bundle MUST conditionally render their section header and
surrounding prose:

```liquid
{% if retrievedLore.size > 0 %}
  ## Relevant lore
  {% for lore in retrievedLore %}...{% endfor %}
{% endif %}
```

A template that emits the section header unconditionally produces
a dangling label with nothing under it, which the LLM may
interpret as a meaningful absence ("the world has no lore"). This
is a pack-author bug, not a runtime concern. The deferred
[pack validator](./parked.md#pack-validation-contract) warns when
any `{% for x in retrieved* %}` lacks a sibling or wrapping
`{% if size > 0 %}` guard.

### The pack model: full replacement, not override

A **pack is a complete, self-contained bundle** of prompts + macros.
It contains the full required surface — every template the app
invokes, every macro the app's templates include — not a patch layer
on top of a default. A template is its
[two halves](#system-and-user-halves); a macro is one source.

**Creation flow:** a user creating a custom pack starts with a **full
copy of the default pack**. Every prompt and macro is already there;
they edit whichever ones they want within their pack. Unchanged
prompts stay identical to default by virtue of being copied, not by
inheriting anything at runtime.

**Runtime model:** the active pack's version of any prompt/macro IS
what runs. There's no fallback chain, no "if missing, look in default"
cascade. This keeps the runtime simple and gives pack authors
unambiguous ownership of their pack's shape.

**Consequence to flag:** when an app update introduces a new required
prompt or macro, existing custom packs won't have it and will fail
that template's render. Pack migration tooling ("import new prompts
from default into your pack") becomes necessary once packs are a
real feature. Deferred with the pack system generally.

### Author extensibility — v1 and beyond

**Editor scope** (parked with the
[prompt-pack editor](./parked.md#prompt-pack-editor-desktop-spec--mobile-retrofit);
v1 ships the one bundled pack):

- Users edit `.liquid` prompt files via the CodeMirror editor (desktop/web)
- Editor autocompletes variable names, filter names, and includable
  macro IDs (filtered by the current template's context group)
- Filters are code-defined and shipped with the app
- Pack authors work inside a full copy of the default pack, editing
  any prompt or macro within their pack. New macros are group-tagged
  on creation.

**Future directions** (not v1, but the architecture shouldn't foreclose
them):

- **Pack-defined custom filters** — sandboxed JS expressions or a
  safe DSL, registered per-pack. Lets pack authors add transforms
  without recompiling the app. Real risk is sandboxing; deferred.
- **Additional context variables exposed per pack** — pack-scoped
  variables (runtime variables mentioned in tech stack). Deferred
  with the pack system generally.
- **Filter composition** — allowing users to chain filters into named
  aliases for convenience.

The north star: **a pack author should be able to rebuild the entire
prompt shape if they want.** Nothing about "how prompts look" is
buried in code that isn't reachable from a template.

### Context groups

Different surfaces need different variable sets. The template registry
maps every `templateId` to exactly one group:

| Group               | Consumers                                                                                                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generationContext` | Pipeline + post-pipeline generation templates: fallback classifier, narrative, suggestions, action-choices, translate-\*, style-reviewer, agentic-retrieval, image-prompt-analysis, ...                           |
| `classifierContext` | The periodic classifier: the unclassified turn window with each turn's saved scene, relevance-tiered and budgeted entity, place-tree, relationship, thread, and happening lists (`classifier.md → Prompt budget`) |
| `wizard`            | Story-creation flow: setting expansion, character elaboration, opening generation, supporting characters                                                                                                          |
| `vault`             | Vault (reusable library) AI interactions                                                                                                                                                                          |
| `chapter`           | Chapter-close templates: boundary selection, metadata and the lore-management agent's tasks, over a whole chapter or part                                                                                         |
| `import`            | Character-card imports, vault imports, lorebook classifiers                                                                                                                                                       |
| `portrait`          | Character portrait generation                                                                                                                                                                                     |
| `translateWizard`   | Translation-wizard flow                                                                                                                                                                                           |
| `staticContent`     | Variable-free macros (output-format directives, boilerplate blocks) — includable from any group                                                                                                                   |

V1 ships `generationContext`, `classifierContext`, `wizard` and `chapter`. The
others land with their corresponding features. The group system itself is day-one
infrastructure; without it the prompt editor can't provide autocomplete
or validate references.

### Variable registry (for the prompt editor)

A registry file (`lib/prompts/templateContextMap.ts`) exists
**specifically to give the prompt editor and pack validator shape
awareness** — autocomplete, inline variable docs, display-group
organization in the sidebar, and per-template variable validation. It is
**not** the runtime source of truth for what gets injected into a
template; that's the actual context object computed by code.

What the registry contains:

- **Variable definitions per group (`VARIABLES`):** `name`, `type`,
  `category` (typed as `DisplayGroupName`), `description`, and optional
  `infoFields` documenting nested structure — consumed by CodeMirror's
  Liquid mode for autocomplete and hover docs, and by macro authoring
  when editing a macro tagged with that group. There is no `required`
  flag on `VariableDef`: exact per-template presence lives in
  `TEMPLATE_VARIABLES`, and nullability or emptiness lives in `type`
  (`string | null`, `Entity[]`, etc.).
- **Template → group map (`TEMPLATE_GROUPS`):** every `TemplateId`
  mapped to exactly one coarse `ContextGroup` (compile-time exhaustive),
  driving macro include compatibility.
- **Template → exact variable map (`TEMPLATE_VARIABLES`):** every
  `TemplateId` mapped to the exact variable names its runtime caller
  supplies (compile-time exhaustive), with `variablesForTemplate(id)`
  and `variableNamesForTemplate(id)` resolving them against
  `VARIABLES[TEMPLATE_GROUPS[id]]`. Uniform groups (`generationContext`,
  `classifierContext`) expose their full group list; heterogeneous
  groups (`wizard` base/list/refine and `chapter`
  boundary/metadata/merge/close tasks) declare each template's exact
  keys without hand-maintained exclusion lists. Refine wizard templates
  omit `guidance` both here and in `wizardTemplateContext`.
- **Display groups (`DISPLAY_GROUPS`):** UI-level semantic grouping
  (`Story`, `Entities`, `Plot`, `Retrieval`, `Story Config`,
  `Generation Results`), derived directly from `VariableDef.category` so
  sidebar grouping and variable categories cannot drift.
- **Three-layer validation:**
  1. `validateRegistry` (`lib/prompts/templateContextMap.ts`) — pure
     registry self-consistency check covering unmapped templates in
     `TEMPLATE_GROUPS` or `TEMPLATE_VARIABLES`, unknown or duplicate
     template/group variables, orphaned group variables unused by any
     template in their group, and bidirectional `DISPLAY_GROUPS` ↔
     `VARIABLES` parity.
  2. `validatePackIncludes` (`lib/prompts/validate-includes.ts`) —
     structural include validation across template→macro and
     macro→macro edges (`missing-macro`, `group-mismatch`,
     `include-cycle`); `loadPack` fails fast with `PackLoadError` on
     violations.
  3. `validatePackVariables` (`lib/prompts/validate-pack.ts`) — pure,
     non-throwing Liquid static analysis built on LiquidJS's
     `templateGlobals` (`engine.globalVariablesSync`, which tracks
     `for`/`assign`/`capture`/`section` scopes, follows `{% include %}`
     chains, and binds include hash parameters) and AST filter walking
     (`Template.arguments()` + `Template.children(true, true)` against
     `engine.filters`). Checks every template's `system` and `user`
     halves against `variableNamesForTemplate(id)`, flagging `parse-error`,
     `undeclared-variable`, `unknown-filter`, `unmapped-template`,
     `template-group-mismatch`, `include-violation`, and `id-collision`.
     CI holds the bundled pack to zero issues across all 28 templates,
     and nothing else calls it in v1: with one bundled pack there is no
     user pack to warn about. Its option for a pack's own declared
     variables, and any screen that shows its warnings, wait with
     [Story Settings' Pack tab](./parked.md#story-settings-pack-tab).

The runtime shape of each context is whatever its builder emits;
bidirectional parity tests pin every template's runtime keys to
`TEMPLATE_VARIABLES[templateId]` (across `generationContext`,
`classifierContext`, `wizard` generate/list/refine, and all `chapter`
boundary, metadata, merge, and close-task renders), and TypeScript types
on the runtime side are the safety net for the values. The registry
mirrors that surface for authoring ergonomics and pack validation.

**Every context is a projection, never a spread.** Both
`buildGenerationContext` and the wizard's `wizardTemplateContext` list
their keys explicitly and project the rows they carry — runtime entity
rows down to `PROMPT_ENTITY_FIELDS`, whose `state` is a view built per
kind rather than the stored column
([Entity state on the template surface](#entity-state-on-the-template-surface)),
wizard cast and lore rows minus `tags`. Handing a template a whole DB
row or a whole working state makes every present and future field part
of the authoring surface, and a field a user's pack can reach is a
field that can't be withdrawn. Parity tests run in both directions: the
registry's variables for a template must all be emitted, and nothing
outside `TEMPLATE_VARIABLES[templateId]` may be.

### Entity state on the template surface

Every entity a `generationContext` template sees carries `state`: a
view of its stored state built per kind, never the column itself. It's
on `entities`, `structuralLocation`, `structuralPinnedEntities`,
`structuralSceneFactions`, `retrievedEntities`, `looseItems` and
`namedCharacters`, and a
ranked row also carries `kind`, `name`, `description` and `status`, so
a template renders it from data rather than from its measured string.
`structuralSceneFactions` is the factions the floor seats for the
in-scene characters
([`memory/retrieval.md → Structural floor`](./memory/retrieval.md#structural-floor--always-inject)).
The column isn't a surface: it holds `lastSeenAt.entryId`, a raw entry
id ID substitution doesn't cover, bare id arrays and caches.

| Kind      | `state`                                                                                                                                                                                                                                                                                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| character | `visual` (`physique`, `face`, `hair`, `eyes`, `attire`, `distinguishing`), `traits`, `drives`, `voice`, `faction`, `location` (the current place for an active character in the scene, else the last-seen one), `holdings` (`{ id, name, status, description, condition, equipped }` per item, inventory then equipped), `stackables` (`{ key, amount }` per key) |
| location  | `condition`, `parent`, `unplaced` (true for a place known to exist but not where; its `parent` is null)                                                                                                                                                                                                                                                           |
| item      | `condition`, `location`, `holder` (a reference with `equipped`)                                                                                                                                                                                                                                                                                                   |
| faction   | `standing`, `agenda`, `members` (a list of references)                                                                                                                                                                                                                                                                                                            |

A reference is `{ id, name, status }`, one shape everywhere. A template
wanting the whole referenced entity finds it in `entities`
(`entities | find: 'id', ref.id`) rather than through a deeper
reference. Its id is an entity id, so ID substitution turns it into a
placeholder like any other.

**Who a reference names.** A reference is left out — nil, or absent
from its list — when its target is disabled and the active+in-scene
invariant doesn't seat it
([Structural floor](#structural-floor--always-inject)): a disabled
entity doesn't exist narratively, so a member of a disabled faction has
no faction and a disabled item is held by no one. For a place, disabled
means effectively disabled
([`data-model.md → LocationState shape`](./data-model.md#locationstate-shape)).
Holdings and members leave out retired items, as held items always
have; members keep retired characters, marked by `status`. The rule is
applied when the view is built, so every template inherits it; a
custom template can still reach a disabled entity through `entities`.

**One builder, one view.** One module, beside the location map in
`lib/world`, builds the views from the branch's entities and the scene.
The ranker builds a candidate's view to measure it, and the seated row
carries that view to the template, so what's measured and what's
rendered come from one object
([`memory/retrieval.md → Token estimation`](./memory/retrieval.md#token-estimation)).

**The bundled rendering.** `macro_entity_state` renders an entity's
state lines from its view, and each caller keeps its own head line:
`## name` and the description in scene, the chain for the current
location, `name (framing): description` in the memory blocks. The
narrator's in-scene and current-location blocks, the memory blocks, the
fallback classifier's scene sections and the characters it shows as
named this turn, and suggestion refresh's in-scene block all include
it. A field with nothing in it prints nothing, label included, and a
value with line breaks in it keeps to its one line (`one_line`).

- **Character.** `Location:`, out of scene only; one line per visual
  category, labelled with its emission name (`Physique:` through
  `Distinguishing:`), so the writer maps a line to the `type` a change
  restates; `Voice:`; `Traits:` and `Drives:`, joined with `; ` since an
  entry can hold a comma; `Faction:`; `Holds:`, one item per line with
  its id, name, `(equipped)`, description and condition, folded onto the
  line (`macro_item_line`, as `Here:` prints a loose item); `Stackables:`
  as `gold 30, arrows 12`, largest first.
- **Location.** `Condition:`, and `Part of:` with the parent's name,
  except the current location, which keeps its chain. An unplaced
  place prints no `Part of:`.
- **Item.** `Condition:`, and out of scene `Location:` and `Held by:`.
- **Faction.** `Standing:`, `Agenda:` joined with `; `, and `Members:`,
  the names of the members not retired.

Ids are bracketed only where a write uses them, on held and loose
items, which a transfer moves, under the same condition as the rest of
the block's ids. A faction, a location, a holder and members print a
name, and a retired faction, place or holder is marked `(retired)`: the
reference is still true, a disbanded faction or the place last seen,
but mustn't read as current. A ranked character, with piggyback firing:

```
[c3] Kael (not in the scene): A scarred ex-soldier turned smuggler.
Location: The Docks
Physique: tall, broad-shouldered, a soldier's posture gone slack
Hair: close-cropped, grey at the temples
Attire: a salt-stained greatcoat over a leather jerkin; knee boots
Voice: clipped, never wastes a word; calls everyone "friend"
Traits: wary; loyal to a fault
Drives: clear his brother's name
Faction: The Silver Hand
Holds:
- [i2] Sword of Vael (equipped): a blade that glows near the dead. Condition: cracked near the hilt
Stackables: gold 30
```

The periodic classifier's context and the wizard's `cast` are
separate surfaces and carry no view: the classifier writes only a
character's faction, which its own entity lines show, and `cast`
exposes the wizard's state fields directly.

### v2 shape of `generationContext` — what's carried over, what changes

| Old variable                                   | V2 replacement                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `characters` / `locations` / `items`           | Unified under `entities` discriminated by `kind`                                                                                                                                                                                                                                                   |
| `storyBeats`                                   | Renamed `threads`                                                                                                                                                                                                                                                                                  |
| `lorebookEntries`                              | Split: `lore` (timeless reference) + entities with `status='staged'` (pre-introduced actors)                                                                                                                                                                                                       |
| `relevantWorldState`                           | Same concept; filtered slice of entities/happenings/lore driven by the in-scene characters' `happening_awareness`, the lead always among them where the story is told from their side                                                                                                              |
| `timeTracker`                                  | `currentTime`: the latest entry's `metadata.worldTime` from `definition.worldTimeOrigin`, in the calendar's display format; the narrator's Current time, absent when no calendar resolves or the render fails ([`data-model.md → In-world time tracking`](./data-model.md#in-world-time-tracking)) |
| `genre` / `tone` (single-string fields)        | `definition.genre.{label,promptBody}` and `definition.tone.{label,promptBody}` — substantial preset+prose blocks (label + body)                                                                                                                                                                    |
| `setting` (no v1 equivalent in old context)    | New: `definition.setting` — freeform prose injected into generation context                                                                                                                                                                                                                        |
| `translated_*` columns via `translationResult` | Reads through the `translations` table (polymorphic target) instead of per-column fields                                                                                                                                                                                                           |
| Pipeline intermediates (narrativeResult, etc.) | Same — written to the run's intermediates, available to later templates within the run                                                                                                                                                                                                             |
| `packVariables.runtimeVariables`               | Same pattern; deferred until pack system lands (see [`parked.md → Pack runtimeVariables surface`](./parked.md#pack-runtimevariables-surface))                                                                                                                                                      |

Definitional fields (mode, narration, genre, tone, setting, calendar)
are sourced from `story.definition`, the lead from the branch's
entities ([`data-model.md → The lead`](./data-model.md#the-lead));
operational fields
(memory knobs, translation, models, pack) from `story.settings`. The
two zod-parsed shapes feed `generationContext` through different
sub-getters but compose into one rendered context object per the
single-context principle.

---

## Settings: strict types, defaults at load

The `userSettings` slice on the generation context exposes the
LLM-relevant subset of settings that prompt templates consume.
Several shapes feed into it:

1. **App-level settings** (`useAppSettingsStore`) — global, persist
   across stories. Holds two distinct roles:
   - **"Default story settings"** — values that act as defaults for
     new stories (memory knobs, translation config, composer UX
     prefs, suggestions toggle, etc.). On story creation, these are
     copied into the new `stories.settings`; the story owns them
     thereafter. Changing the global does NOT propagate to existing
     stories. This is the **copy-at-creation scope pattern**.
   - **Agent assignments** (`assignments[agentId]` → profile id) —
     each agent (`classifier`, `translation`, `suggestion`,
     `lore-mgmt`, `retrieval`, `wizard-assist`) points at a
     provider-profile. Resolved live at render time via the models
     resolver (see below). This is the **override-at-render scope
     pattern**. No "global default model" constant exists — the
     resolver walks story-override → app-assignment → profile, full
     stop. Narrative is not an agent — it's always wired to the
     `kind: 'narrative'` profile. Embedders are not agents either
     and never route through `assignments` (no LLM-profile shape).
   - **App-only settings** — global concerns that never appear
     per-story (API keys, classifier window entry cap,
     `close_lore_create_cap` chapter-close lore create cap, diagnostics
     toggles). The diagnostics toggles are special: they persist in
     `app_settings` and their in-memory home is the
     `useAppSettingsStore` mirror alongside the rest of the row, but
     their runtime gate lives in `lib/diagnostics` as injected thunks
     that read the mirror live. `lib/diagnostics` owns only the
     ephemeral buffers and never imports `lib/stores`, so the layering
     stays acyclic
     ([`observability.md → Store ownership and gate wiring`](./observability.md#store-ownership-and-gate-wiring)).
2. **Story-level definition** (`stories.definition` JSON on the
   loaded story) — definitional content (`mode`, `narration`,
   `genre`, `tone`, `setting`, calendar fields). Zod-parsed
   strictly at story open via the `StoryDefinition` schema.
   Definition is wizard-authored and has no defaults. See
   [Story settings shape](./data-model.md#story-settings-shape).
3. **Story-level settings** (`stories.settings` JSON on the loaded
   story) — operational config (memory knobs, translation, models,
   pack). Zod-parsed at story open via the `StorySettings` schema,
   with defaults applied.
4. **Story identity fields** (`stories` columns — title, tags,
   cover, accent, etc.) — not LLM-consumed directly; these are
   library-shaped metadata.

**Scope policy — two patterns:** See data-model.md → "Story settings
shape" for the authoritative version. Summary: copy-at-creation for
operational + UX defaults (`stories.settings`); override-at-render
for models only; wizard-authored with no global default for
everything in `stories.definition`; columns-on-stories for identity.

**Pattern to avoid (the old app's):** inline `??` fallbacks and hardcoded
defaults at every read site, scattered across the context getter
— `settings.foo ?? 100`, `story.settings.bar ?? 'baz'`, etc. No single
place held "the real shape of user settings." Result: silent drift,
duplicated defaults, weakly-typed access at the consumer.

**V2 pattern:** settings are **zod-parsed on load** — app settings when
the settings store hydrates, story settings when the story opens — with
defaults applied at parse time. By the time any code reads them, every
field is guaranteed to be its declared type, every optional field has
its default filled in, and no `??` fallback should appear in the
context getter or anywhere else. If a value is missing from the
persisted JSON, that's the parse's job to fix, not the reader's.

**Zod-parse failure at load.** Three load-time JSON-parse sites can
fail: `app_settings` (master config), `stories.definition`,
`stories.settings` (per-story). A per-story blob that isn't JSON at
all takes the same path as one that fails its schema (Story Settings
shows its settings as unreadable, not as a draft's missing ones), and
the story list still shows every story. Recovery contract:

- **`app_settings` parse failure.** App blocks at a recovery screen —
  _"Couldn't load settings. Open the corrupted file?"_ with two
  desktop actions: `Open file` (deep-links the SQLite file in the OS
  file manager) and `Reset settings` (writes a fresh default
  `app_settings` row, preserving everything else, with the UI language
  seeded from the OS as on a fresh install; the fresh row has no
  onboarding stamp, so the onboarding wizard opens next). The screen
  renders in the OS language, since the stored one can't be read.
  Android omits `Open file` and offers reset only; the mobile
  database-repair path is not designed. No silent crash; no automatic
  reset because losing user-configured providers + keys is
  destructive.
- **`stories.definition` parse failure.** The affected story fails to
  open; the story-list badge reads _"Couldn't open — story definition
  corrupted"_. Other stories are unaffected. Desktop provides the
  open-file action for manual repair; Android has no repair action in
  v1. No reset action is offered on either platform: definition is
  wizard-authored content with no default, so replacing it
  automatically would destroy the story's defining intent.
- **`stories.settings` parse failure.** The affected story fails to
  open; the story-list badge reads _"Couldn't open — settings
  corrupted"_. Other stories are unaffected. Desktop actions are
  `Open file` and `Reset settings for this story`; Android offers reset
  only. Reset rebuilds `StorySettings` from the current app-level
  defaults through the same copy-on-create path used for a new story.
  It replaces per-story operational knobs but preserves definition and
  all delta-replayable narrative content, and keeps the story's own
  embedder where it can: a readable blob keeps its engine-owned
  embedding keys, and a corrupt one carries its embedder backend, model,
  provider and effective dimension when its backend and model id still
  read. Otherwise it takes the app's embedder and flags the story's
  embeddings stale; like creation, that copy writes nothing when the
  app's embedder names a provider no longer stored. The mobile
  database-repair path is not designed.

Zod is a v1 dependency. `app_settings` config is zod-parsed at
hydrate via `appSettingsConfigSchema`. An absent row hydrates
defaults and boot continues; a read throw (an unparseable JSON
column) or a config parse failure maps to `config-corrupt` and
halts at the blocking recovery screen above rather than silently
defaulting — losing user-configured providers and keys is
destructive. The bootstrap order that owns this branch landed in
[slice 1.7a (app root / boot)](./implementation/milestones/01-spine/slices/07a-app-root-boot.md).
Per-story parsing (`stories.definition`,
`stories.settings`) arrives with the story-open path. The
enum-union dedup that drizzle `$inferSelect` will own is tracked in
[`parked.md → Drizzle schemas as source of truth`](./parked.md#drizzle-schemas-as-source-of-truth-for-typed-enum-unions).

**The models resolver is the one deliberate exception** to "no `??` at
read sites" — because models use override-at-render, the context
getter calls a named `resolveModel(agentId)` function that walks
`stories.settings.models[agentId]` (per-story override, a
`{ providerId, modelId }` ref with its own call settings, run on its own
provider) →
`app_settings.assignments[agentId]` (the assigned profile) →
`profile.modelRef` (the profile's `(providerId, modelId)`). The call
settings come from where the walk stopped: an override's own, which
the story owns, or the profile's. The result says which
(`fromOverride`), so a failure that names a setting can say whose it
was ([`generation-pipeline.md → Cut-off replies`](./generation-pipeline.md#cut-off-replies)). No
fallback constant: the absence of a valid model at any step is an
error state, not a recoverable case. Pre-flight halt — the
orchestrator validates resolver inputs before phase 0 fires, so no
tokens are spent and there's nothing to roll back — surfaces it as a
system entry. Single, typed, named —
not ambient `??` scattered everywhere. Every other
setting read is a direct property access off the parsed story
settings.

The context builder doesn't own settings storage — the phase reads
its run's app settings from the snapshot on its context
([`generation-pipeline.md → A run's settings`](./generation-pipeline.md#a-runs-settings))
and the loaded story's settings slice, and the builder surfaces them
through `userSettings` as a clean, flat, typed shape for templates to
consume.

---

## Agent orchestration

Memory-state writes split across three time scales per the cadence
stratification in [`memory/cadence.md`](./memory/cadence.md):

| Layer                      | Trigger                                                                                   | Scope                                                                                                                                                                                                                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Piggyback**              | Every AI reply, inline on the narrative call, when the story turns it on                  | Physical state a turn changes — `sceneEntities`, `currentLocationId`, `worldTime`, visual mutations, conditions, item transfers and drops, and the new locations and items they name                                                                                                                 |
| **Periodic classifier**    | Chained after a turn every `stories.settings.classifierCadence` entries; blocks the story | Facts evidenced across turns — happenings, involvements, awareness, threads, new characters and factions with their first profiles and (by story setting) mentioned places, names, where places sit, faction standing and memberships, entity status flips, keyword appends, character relationships |
| **Chapter-close pipeline** | Token threshold crossed OR user-triggered                                                 | 5-phase pipeline: catch-up passes, boundary, metadata, lore-mgmt (six sub-jobs, run as ordered tool-calling tasks), lifecycle review                                                                                                                                                                 |

The periodic classifier is itself a Pipeline (per
[`generation-pipeline.md`](./generation-pipeline.md)) — same
declaration shape as per-turn and chapter-close, gated like them and
chained after the turn that brings it due; the writers run one after
another, never at once
([`memory/cadence.md → Concurrency`](./memory/cadence.md#concurrency)).
Who writes which field is the
[authorship contract](./data-model.md#authorship-contract). Detailed
contracts for each layer in
[`memory/piggyback.md`](./memory/piggyback.md),
[`memory/classifier.md`](./memory/classifier.md), and
[`memory/chapter-close.md`](./memory/chapter-close.md).

Two agents from the prior design were collapsed:

- **Memory-compaction agent** subsumed by chapter-close lore-mgmt
  (phase 3d awareness pin tuning + phase 3e happenings consolidation).
  Eager "summarize low-salience rows into summaries" was replaced by
  upsert-at-write (UNIQUE constraint on awareness rows) plus
  semantic-cluster consolidation at chapter close. See
  [`memory/chapter-close.md → Phase 3`](./memory/chapter-close.md#phase-3--lore-management).
- **Per-reply classifier** split into piggyback (when the story's
  `piggybackMode` is `'on'`, the user's switch for any model), its
  per-turn fallback classifier, and the
  periodic classifier (chained every few turns; handles the larger
  multi-turn batch). Parity holds between **piggyback and its per-turn
  fallback**, which cover the same write set — the periodic classifier
  covers none of their per-turn fields and could never recover them,
  which is why a failed parse falls back to a per-turn pass rather than
  waiting for the next periodic one (see
  [`memory/piggyback.md → Parse strategy and failure recovery`](./memory/piggyback.md#parse-strategy-and-failure-recovery)).
  Mode toggle is at `stories.settings.piggybackMode`.

### Classifier contract — metadata fields

Alongside entity / happening / awareness deltas, the classifier
populates the new entry's metadata:

- `sceneEntities: string[]` — entity IDs (characters + items) present
  in the scene this entry depicts.
- `currentLocationId: string | null` — the singleton location entity
  that IS the current scene.
- `summary: string` — one sentence, optional. Written by the per-turn
  paths only (piggyback or its fallback), never by the periodic
  classifier. Feeds the next turn's
  [Q3 retrieval query](./memory/retrieval.md#q3-piggyback-summary).
- `retrievalQueries: string[]` — up to three strings naming context the
  model wants retrieved next turn; optional, per-turn paths only, never
  inherited. Feeds the
  [Q4 slot](./memory/retrieval.md#q4-classifier-emitted-queries).
- `worldTime: number` — seconds delta (universal across calendars)
  added to the previous entry's `worldTime`. The delta is
  **non-negative — `delta ≥ 0` is a hard pipeline-layer invariant**.
  Validation rejects a negative delta and clamps it to `0`, emitting
  `logger.warn('classifier.delta_clamped', { originalDelta, finalDelta: 0, entryId })`
  (see
  [`observability.md → Logger contract`](./observability.md#logger-contract)).
  The **periodic and per-turn-fallback classifiers re-roll the whole
  classification call once** before clamping — cheap, since it's an
  isolated structured-output call — see
  [`memory/piggyback.md → When piggyback fires`](./memory/piggyback.md#when-piggyback-fires).
  **Piggyback's direct (tagged-block) path clamps immediately, no
  re-roll**: the delta rides the same call as the narrative prose, so
  re-rolling it would mean regenerating the entire reply just to get a
  new number — not worth the cost or the narrative-text churn. **For
  detected flashback / memory framing
  ("she remembered...", "25 years earlier..."), the classifier emits
  a delta of 0** — main-timeline clock doesn't advance during recalled
  scenes.
  Cumulative monotonicity holds when written by the classifier
  alone; user manual `worldTime` edits (see
  [`data-model.md → In-world time tracking`](./data-model.md#in-world-time-tracking))
  may produce non-monotonic sequences, which the UI flags and
  downstream consumers tolerate. v1 doesn't model structural
  non-linear narrative — see
  [`data-model.md → In-world time tracking`](./data-model.md#in-world-time-tracking)
  for the limitation.

**User-action entries inherit at the action layer.** The classifier
doesn't run on `user_action` entries; the action layer initializes
each new user_action's `metadata.worldTime` from the immediately
preceding entry's value at write time (see
[`data-model.md → In-world time tracking`](./data-model.md#in-world-time-tracking)).
The classifier's "delta added to prev `worldTime`" rule on the
following AI reply picks up the inherited — or user-edited — base
naturally; no walk-back logic in the delta-base lookup.

### Opening-entry classifier exception

The classifier does NOT run on the opening entry (`kind='opening'`).
Two paths populate opening metadata, both at wizard-commit time
rather than via a classifier pass:

- **AI-generated openings** emit minimal scene metadata inline as
  part of the wizard's structured-output generation call (prose +
  `sceneEntities` + `currentLocationId` + `worldTime: 0` in one
  call). The model is constrained to reference only wizard-curated
  cast entity ids in the metadata refs.
- **User-written openings** start with empty metadata
  (`worldTime: 0`, `sceneEntities: []`,
  `currentLocationId: null`). The first AI reply's prompt context
  includes the opening prose verbatim (protected buffer covers it
  — chapter 1 has only the opening entry, so the protected floor
  pulls the opening into context), so turn-2 classifier picks up
  scene presence going forward.

A separate tagging pass for user-written openings is parked in
[`parked.md → Classifier-on-opening retrofit`](./parked.md#classifier-on-opening-retrofit)
— retrofit if entry-1 metadata becomes load-bearing for any
downstream feature. See
[`data-model.md → Opening entry`](./data-model.md#opening-entry) for
the full opening contract.

### Chapter-close pipeline

Chapter-close is its own pipeline kind: catch-up passes chained ahead
of it, then boundary selection, metadata, lore-mgmt and lifecycle review
(ordered tasks, each a native tool-calling conversation) under one
`actionId`. A single
CTRL-Z from the user reverses the entire chapter-close. Full design in
[`memory/chapter-close.md`](./memory/chapter-close.md). Chapter-close
holds the user-edit gate via `gateBehavior: 'hard-gate'`, and a head
reversal or Cancel interrupts it and defers it to the next turn, as
for a pass. A close's re-run defers nothing, since the close it
replaces stands. The framework-level transaction +
gate mechanism lives in
[`generation-pipeline.md → Transaction lifecycle`](./generation-pipeline.md#transaction-lifecycle).

---

## Model context window

Every generation call is held against its model's context window
before it is sent. The window is a figure per model that the user
declares and detection pre-fills where a server publishes it without
ambiguity. OpenAI-compatible endpoints, the common case, have no
standard field for it, so a model's window is often unknown, and an
unknown window is never guessed. The user sets it on the model's row
in App Settings
([`app-settings.md → Context window`](./ui/screens/app-settings/app-settings.md#context-window)).
Embedding calls are outside this section: the embedder holds its input
against its own `maxInputTokens`
([`memory/retrieval.md → Capability flags — provider-side`](./memory/retrieval.md#capability-flags--provider-side)).

### The window figure

The figure is the most tokens the server holds for one call, prompt
and reply together, kept per model on a provider instance in two
places
([`data-model.md → App settings storage`](./data-model.md#app-settings-storage)):

- **Detected**: `cachedModels[].capabilities.contextWindow`, written
  only by the catalog fetch. On the **same** normalized endpoint
  (`(endpoint ?? '').trim().replace(/\/+$/, '')`), a fresh value
  replaces the stored one, as it does for `toolCalling`
  ([Detection](#detection)); a fetch that reports none keeps the last
  seen, since a llama.cpp router model unloaded at refresh publishes
  nothing and its window hasn't changed. Editing or clearing a
  provider's normalized `endpoint` wipes `cachedModels` and `cachedAt`
  atomically in the same write (dropping stale detected `contextWindow`,
  `toolCalling`, and probed `embeddingDim` while preserving user
  overrides, `customModelIds`, and `favoriteModelIds`); an unsaved
  endpoint edit in a form never merges fresh catalog entries against
  the old endpoint's `cachedModels`. On the same endpoint, a stale
  detected value can also be cleared via `Clear detected` in the
  model's window popover or `Clear model cache` in the provider `⋯`
  menu ([`app-settings.md → Context window`](./ui/screens/app-settings/app-settings.md#context-window)).
- **Configured**: `contextWindowOverrides[modelId]` on the provider,
  for any model id on it, listed by the catalog or added by hand. A
  refresh, endpoint edit, or cache clear never touches it; removing the
  key falls back to the detected value.

`generationWindow` resolves the figure as `{ tokens, source }`: the
configured value, else the detected one, else `tokens: null` with
source `unknown`. There is no assumed fallback, unlike the embedder's:
the check refuses calls, so a guessed window would refuse calls the
server accepts.

The figure belongs to the model, not to a profile, because a story
override swaps a profile's model. A user who lowers it, as a cost
ceiling say, caps every role on that model: narrative turns stop once
the story's prompt outgrows it (runtime never silently shrinks retrieval
budgets to fit the figure; window-relative accounting lives in Story
Settings as live headroom guidance —
[`memory/retrieval.md → Structural floor takes budget first`](./memory/retrieval.md#structural-floor-takes-budget-first),
[`story-settings.md → Retrieval budgets`](./ui/screens/story-settings/story-settings.md#retrieval-budgets)
— while the pre-send check enforces the limit), while a small window
splits chapter closes into parts
([`memory/chapter-close.md → Parts`](./memory/chapter-close.md#parts))
and shrinks or trims periodic classifier passes
([`memory/classifier.md → Prompt budget`](./memory/classifier.md#prompt-budget)).

### Detection

The catalog fetch reads a window and capability flags per `/models`
entry, and the fields it reads depend on the provider's type, not on
the server answering: each type's fetcher knows which fields its
catalog publishes and what they mean there.

| Type                           | Window                                  | Capability flags                                                                                                             | List filter                                             |
| ------------------------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| OpenAI, OpenAI-compatible, NIM | `max_model_len`, then `meta.n_ctx`      | `toolCalling` from `supported_parameters` holding `tools`, then Mistral's `capabilities.function_calling`                    | NIM: exclude patterns, by whole name part               |
| Anthropic                      | `max_input_tokens`                      | `reasoning` from `capabilities.thinking.supported`, `structuredOutput` from `capabilities.structured_outputs.supported`      | none                                                    |
| Google                         | `inputTokenLimit`                       | `reasoning` from `thinking`                                                                                                  | models that generate content, less image and TTS models |
| OpenRouter                     | `context_length`                        | `supported_parameters`: `tools`, `reasoning` and `structured_outputs` give `toolCalling`, `reasoning` and `structuredOutput` | none                                                    |
| NanoGPT                        | `context_length`, from `?detailed=true` | `capabilities.tool_calling`, `capabilities.reasoning` and `capabilities.structured_output`                                   | none                                                    |

A window value that isn't a positive integer is ignored. The
OpenAI-compatible read takes `max_model_len` (vLLM, SGLang, TabbyAPI),
then `meta.n_ctx` (llama.cpp's per-slot size, present on a loaded
model, and TabbyAPI), whose names mean the enforced window on every
server known to use them. It does not read `context_length`: local
servers use that field for the model's trained maximum, where
llama.cpp's router reports 262,144 for a model it runs at 65,536. Only
the OpenRouter and NanoGPT fetchers read it, from hosted catalogs where
it is the served limit. Nothing fingerprints a server.

Ollama, LM Studio, KoboldCpp and text-generation-webui publish no
usable figure on `/v1/models`, and by default cut an overlong prompt
silently instead of rejecting it. On them the user's figure is the only
check, and the [truncation cross-check](#truncation-cross-check) the
only sign that one is missing.

Tool support is the `toolCalling` flag a chapter close needs
([`memory/chapter-close.md → Tool calling`](./memory/chapter-close.md#tool-calling)).
OpenAI, Anthropic (whose every model takes tools), Google, llama.cpp,
Ollama, vLLM, LM Studio and NVIDIA NIM publish nothing about tools on
`/models`, so their models stay unknown, which a close runs on. No
catalog publishes an embedding flag: `embedding` comes from the id
pattern alone. NIM's list drops ids whose name parts — the lowercased
pieces between separators, each less a trailing run of digits — equal
an exclude pattern, so `med` doesn't drop an id holding `medium`.

`cachedModels` holds detected values only. On the same endpoint a
fetch's published value replaces the stored one, `false` included, and
a fetch that publishes none keeps the last seen `contextWindow`,
`toolCalling`, `embedding` and probed `embeddingDim`, for custom ids as
for listed ones. After a refresh the list holds the fetched ids, plus
the stored entries whose id is among the provider's `customModelIds`.
Editing the provider's normalized `endpoint` or running
`Clear model cache` wipes `cachedModels` and `cachedAt` together, and a
fetch or a dimension probe still running against the old endpoint
writes nothing. Removing a custom id drops that id's entry alone, and
only when the last fetch didn't list it.

User-set capability flags — `toolCalling`, `reasoning`,
`structuredOutput`, `embedding`, `matryoshkaSupported`,
`matryoshkaDims`, and `maxInputTokens` — live in the provider's sibling
`capabilityOverrides[modelId]` map beside `contextWindowOverrides`,
never in `cachedModels`
([`data-model.md → App settings storage`](./data-model.md#app-settings-storage)).
`resolveModelCapabilities` merges `{ ...detected, ...override }`
(guarded with `Object.hasOwn`), so user overrides survive refreshes and
endpoint edits and apply equally to `customModelIds`, which have no
cached entry. Disabling a detected-on capability writes an explicit
`false` in `capabilityOverrides[modelId]`; deleting the key inherits
detection again.

### The pre-send check

`lib/ai` checks every call made through `streamText`,
`generateStructured` and a close's tool steps, so every caller is
covered without opting in. It counts the request as sent, after
middleware, the JSON contract injected for structured output included,
and on a tool step the tool definitions, calls, results and reasoning,
with `countTokens`: o200k, an
estimate for every provider. When the window is known and the estimate
exceeds it, the call is not sent and not retried.

A close task's system half holds every turn of its part of the chapter,
so the check doesn't encode that prose on the JS thread. Before a
part's first step the close records the half's count. It encodes the
half rendered with every turn's content blank, and adds each entry's
stored `content_tokens`
([`data-model.md → Chapters / memory system`](./data-model.md#chapters--memory-system)),
counting a null one from its prose. The rest of each step's request is
encoded as above. Stored content can hold what the prompt leaves out,
such as a trailing block an older reply still carries, so the count
can lean slightly high. Current writers store stripped prose, except a
reply that strips to nothing, which is
[stored raw](./memory/piggyback.md#persistence-and-stripping), so that
lean is small. It can also lean a few tokens low: the tokenizer can
merge text across a turn's edges, so the half counted whole differs a
little from its parts counted apart, and a synthetic 133-turn Japanese
chapter primed 0.4% low where English was exact. The lean goes either way by a little,
and is accepted as small, not as safe: the estimate is compared with no
margin, as below, where a low lean is the cheaper miss.

A turn's two calls count their prompt by
[section](#prompt-sections), each section through the cache below, so
one unchanged since the last turn costs nothing. Story so far is
priced the way a close prices its turns, from the section rendered
with every entry blank plus each entry's stored `content_tokens`. The
user half's count, the sum of its sections, is recorded for the exact
text sent, so the check doesn't encode it again, and its estimate stays
the call's total, with the same lean.

Both primed counts, the close's and the turn's, hold only while the
template renders each entry's prose once and whole: the primed text's
length less the blank render's must equal the entries' summed prose,
or the text is encoded instead. An edited pack that truncates, moves or
doubles `{{ entry.content }}` would otherwise prime a wrong count the
check trusts with no margin.

Counts are cached by text, up to 4,096 texts and 2,000,000 characters,
the least recently used out, and a counting pass keeps its system half.
A text over the character budget isn't kept
(`provider.prompt_count_uncached`), so a part that large is encoded at
each step.

The prompt alone is compared, with no reserve for the reply. A
profile's `maxOutput` is a ceiling, not the reply's size, and many
servers check only the prompt and stop the reply at the window; a
server that checks prompt plus `max_tokens` rejects the call itself,
and the rejection is [recognized](#recognizing-an-overflow-rejection).
A reply that then fills the window stops at `length` and is a cut-off
reply
([`generation-pipeline.md → Cut-off replies`](./generation-pipeline.md#cut-off-replies)).
The estimate is compared as it is, with no margin. Its error has no
known direction per model (Gemma 4 counts English 6 to 7% higher than
o200k and Japanese 25% lower), and a false refusal stops the call
outright, where a false pass ends in a recognized rejection or a small
truncation.

The failure is the `context-window` arm of `CallRetryError` and
[`PipelineError`](./generation-pipeline.md#fatal-error-categories),
carrying `detectedBy: 'check'`, the estimate, the window and its
source, and the target, provider and model ids. Each caller surfaces it
on its existing failure path:

- a turn's failure entry, which keeps the held input
  ([`reader-composer.md → Transient pipeline failures`](./ui/screens/reader-composer/reader-composer.md#transient-pipeline-failures--system-entries-in-chat));
- a pass's failure, which stops the branch's turns until the figure or
  the model changes
  ([`memory/classifier.md → Failure policy`](./memory/classifier.md#failure-policy));
- a close's failure when a task's first call on a fresh conversation
  doesn't fit, which stops the turns the same way; a fresh conversation
  that outgrows the window later only stops its task (under `single`
  with carried history, the conversation resets once before either
  outcome; see
  [`memory/chapter-close.md → Conversations`](./memory/chapter-close.md#conversations)
  and [`When a task stops`](./memory/chapter-close.md#when-a-task-stops));
- suggestion refresh and wizard-assist on their own, each naming the
  remedy that fits what its prompt holds: the suggestion prompt has no
  memory pools, so its copy names the history buffer, and the wizard
  has no story yet, so its copy names what's been entered. The strip
  keeps `Retry`, which is how the user gets unstuck once they've acted
  on the remedy; wizard-assist's overlay can't change the prompt, so
  it offers none;
- the fallback classifier on its own.

### Recognizing an overflow rejection

`recognizeOverflow` (`lib/ai/transport/classify-provider-error.ts`)
recognizes an overflow on any `APICallError` with an error status, 400
and up; a 2xx one is a reply the SDK couldn't read, whose body carries
the model's own reply. By code first: `context_length_exceeded` or
`exceed_context_size_error` in the body's `error.code`, `error.type`
or a top-level `code`. Then by a short keyword list on the body:
maximum context length, context size, context window, prompt is too
long, input token count, and `max_new_tokens` must be. The pre-send
check, which wraps every call made through `streamText`,
`generateStructured` and a close's tool steps, turns a match into the
`context-window` failure with `detectedBy: 'provider'`, the provider's
message as it wrote it, known secrets redacted
([observability.md → Privacy](./observability.md#privacy)), the estimate
it counted for that request, and the window when known.
Behind a router that wraps the upstream error, as OpenRouter does in
`error.metadata.raw`, the upstream provider's message is quoted rather
than the router's own. `classifyProviderError` reads the same match to
mark the failure not retryable, on a 5xx too.

Nothing is parsed out of the message or stored. Servers phrase the
limit differently per server and per version, and a figure learned
wrong would refuse calls that work; the message names the limit on most
servers for the user to read. A match is a hint, so the copy says the
provider's message suggests an overflow rather than asserting one, as
for
[`possibleCapabilityMismatch`](./generation-pipeline.md#fatal-error-categories).

### Truncation cross-check

After a call whose provider reported input tokens, the reported count
(`usage.inputTokens`, cached tokens included) is divided by the
pre-send estimate. Below `0.5`, the server likely dropped part of the
prompt, or a configured figure is above the real window. `lib/ai`
signals it; the app shows a warning toast once per provider and model
per app session, naming the model, the provider's display name (falling
back to model-only if the provider is missing or blank rather than
printing a raw id), and both counts, with a `Set window` action opening
that model's row in App Settings
([`app-settings.md → Context window`](./ui/screens/app-settings/app-settings.md#context-window)),
and logs a warning. Tapping `Set window` from a story-scoped screen
routes through the focused screen's unsaved-edit guard only: App
Settings opens above the story, so a run in flight keeps running
([`principles.md → Affordance loci`](./ui/principles.md#affordance-loci)); editing a
provider's endpoint or running `Clear model cache` clears that
provider's entries from the session dedupe set so a new server on the
same model id warns once. The committed result is untouched and nothing
is stored. The
threshold sits well clear of tokenizer differences and is a starting
value for tuning. The ratio itself is logged at debug level on every
call, the evidence a calibration of the estimate would start from
([`parked.md → Calibrating the token estimate per model`](./parked.md#calibrating-the-token-estimate-per-model)).
The same line carries the provider's cache reads and writes when it
reported them, the measure of whether a
[cache marker](#system-and-user-halves) pays. A close's tool steps,
where the marker pays most, have no entry to keep them, so the log is
where they're read.

Every Chat Completions type asks for usage on a streamed call through
`stream_options`: OpenAI-compatible, NanoGPT and NVIDIA NIM are built
with `includeUsage`, and OpenRouter with `compatibility: 'strict'`.
Without it most servers report none on a stream. A server that rejected
`stream_options` would fail every streamed call to it; none known does
([`parked.md → A per-provider switch for stream usage`](./parked.md#a-per-provider-switch-for-stream-usage)).

---

## Translation as a pipeline concern

Translation of LLM-generated user-facing content runs as **two
declared phases** in the per-turn pipeline, sharing the same call
code and the same `translations` table (see
[`data-model.md → Translation`](./data-model.md#translation)) but
differing in position and failure semantics. Both write translation
rows keyed by `(branch_id, target_kind, target_id, field, language)`.
Translation calls arrive with translation's milestone (M8); until then
nothing translates. The per-turn run's `user-action-translation` phase
exists and takes only its same-language short-circuit. Every run whose
phase list names `display-translation`, the per-turn run, the close and
a chapter summary regeneration among them, ships without that phase
and runs the rest in order. `translation-retry` arrives with M8.

### `user-action-translation` (pre-narrative)

Runs as the first phase of the per-turn pipeline, before retrieval.
Direction is `target → source` — the user's submitted action arrives
in the story's target language, the phase calls the translation
provider to produce the source-language version, and that source-language
text becomes the `story_entries.content` value the LLM
sees. The user's original target-language text lands in `translations`
as a row for display fallback. Both writes share the originating
user-submit `action_id` — CTRL-Z reverses both atomically.

**Same-language short-circuit.** English is the fixed source
language — every AI-facing surface (prompt presets, the LLM-facing
log, generated narrative) is English, and it is a constant, not a
stored setting. If `settings.translation.targetLanguage` is `en`
the phase skips the LLM call: no translation row is needed, the
typed text goes directly to `content`, and render falls back to
source.

**Failure is fatal.** `callWithRetry` exhaustion returns
`{ status: 'failed' }`; the existing transaction-abort path
reverses partial writes; the run emits `outcome: 'failed'`. User
sees the standard pipeline-failed error UI and can retry the
submission. The monolingual-log invariant (below) requires this
critical-path treatment — degrading it would let target-language
text leak into the LLM-facing log.

### `display-translation` (post-narrative)

Runs after the narrative phase, in the existing translation slot
relative to classifier-piggyback work. Direction is
`source → target`. Translates:

- Narrative content (the AI reply itself).
- Entity `name`, `description`, and state-specific fields as they're
  created or modified.
- Lore `title` and `body` when created or edited.
- Thread `title` and `description`.
- Happening `title` and `description`.
- Chapter `title` and `summary` on chapter close or summary
  regeneration.
- Next-turn suggestion chip text — rides the `narrative` granular
  toggle; cached by content-hash of chip text so re-rolls and CTRL-Z
  reuse existing rows naturally.

**Failure is per-call.** Each `(target_kind, target_id, field, language)`
tuple succeeds or fails on its own; the phase always returns
`{ status: 'completed' }`. See
[Graceful degradation contract](#graceful-degradation-contract) below.

The phase is reused by `chapter-close` (translates the chapter title
and summary, and the translatable fields the close wrote), by
`chapter-summary-regen` (translates the updated chapter title and
summary), and by `translation-retry` (translates the outstanding-miss
set on explicit user retry). Each context populates
`intermediates.intendedTranslations` differently at phase entry; the
phase iterates that single shape.

### Why centralize translations in one table

- Old-app pattern of `translated_name` / `translated_description`
  columns per table led to column proliferation and hard-coded "one
  target language" — lost prior translations on reconfig.
- Single table scales to multiple target languages without schema
  changes.
- Participates in the delta log uniformly
  (`deltas.target_table = 'translations'`) — rollback reverses
  translations alongside their source writes, subject to the
  atomicity contract in
  [`data-model.md → Translation`](./data-model.md#translation).

### Runtime

Zustand loads translations into a flat index for O(1) render-time
lookup. Components that render user-facing text call a helper like
`t(source, field)` that looks up the current language's translation
and falls back to source. Missing rows (failed translations, rows
not yet attempted) render as source automatically — no rendering
branch for the failure case.

### Display-only invariant — translations never feed back into prompts

Translations are strictly one-way: `source → translated_text` for
UI rendering. The pipeline, classifier, retrieval, and narrative
layers always operate on source-language content; the LLM-facing
log is monolingual regardless of UI language. Narrative is
generated in the source language; the classifier reads source-language
entities; retrieval filters source-language text.

The `user-action-translation` phase exists to preserve this
invariant under target-language input — its `target → source`
translation normalizes the user's typed action into source-language
before the LLM ever sees it. The two phases share the table and
the call code; they differ in position (pre- vs post-narrative)
and direction (target → source vs source → target).

Consequences:

- Switching `settings.translation.targetLanguage` does not invalidate
  narrative coherence — nothing the LLM ever saw changes. The new
  language exposes a set of source rows lacking translations for
  that language; the outstanding-miss machinery surfaces and fills
  them on user retry.
- Re-translating an already-translated field looks up the existing
  row before calling the translation model, so translation memory
  is per-field-per-language and naturally consistent across a story.

### Graceful degradation contract

`display-translation` declares its failures **per-call**: each
translation tuple succeeds or fails independently. The phase
enumerates the tuples needing translation, iterates through them,
and for each:

1. Looks up the existing row; skips if present.
2. Calls the provider via `callWithRetry` (the
   [existing provider/parse retry tier](./generation-pipeline.md#two-retry-tiers-both-at-phase-level)).
3. **On success:** dispatches the action-layer write under the
   originator's `action_id`.
4. **On `callWithRetry` exhaustion:** appends to
   `translationResult.failures`, continues the loop. No throw, no
   abort.

Phase return is always `{ status: 'completed' }`. The phase emits a
single rollup `display_translation_partial_completion` event at
completion when any failures occurred — per-call detail stays in
`translationResult.failures` for inspection.

**Atomicity weakens to "atomic when present"** — translation rows
that land carry the originator's `action_id` and CTRL-Z reverses
them atomically with their source. Rows that fail never landed; the
source write stands without a translation; render falls back to
source. Full contract in
[`data-model.md → Translation`](./data-model.md#translation).

**User-driven retry.** Missing rows surface through a toast at run
completion plus a sticky pill state in
[`patterns/generation-status-pill.md`](./ui/patterns/generation-status-pill.md);
both invoke a new `translation-retry` pipeline kind declared in
[`generation-pipeline.md → V1 declarations`](./generation-pipeline.md#v1-declarations)
that re-runs `display-translation` against the outstanding-miss set.

**Wizard policy.** The wizard isn't a pipeline run
([`generation-pipeline.md`](./generation-pipeline.md)); its
opening-generation LLM call and its translation call are atomically
required — if either fails, the entire wizard transaction rolls
back and no story is created. No graceful degradation at wizard
time; same atomicity discipline as `user-action-translation`,
applied across the wizard's single SQLite transaction.

### What translation CANNOT do

Change the language the AI writes in. The source language is fixed
at English; there is no setting that re-points generation at
another language. If a user wants the narrative generated in
Spanish, that's a distinct concept — a user-controllable
narrative-language setting — not translation, and not currently
modeled — [parked until demand emerges](./parked.md#user-controllable-narrative-language).
Translation is strictly a display-time surface.

---

## Retrieval / injection phase

Fills the prompt's entity / lore / happening / thread / chapter-summary
slices given token budget, injection modes, scene presence,
and POV-awareness. The full design — embedding infrastructure, query
construction, candidate pools, hybrid retrieval per type, the ranker
(scoring + MMR + budget-fill + bypass + chapter-match boost), and
pinning (`decay_resistance`) — lives in
[`memory/retrieval.md`](./memory/retrieval.md). This section
captures the architecture-level invariants the rest of the pipeline
depends on.

### Structural floor — always inject

These structural injects bypass the ranker; they consume context
unconditionally alongside prompt scaffolding, and literal per-type
retrieval budgets fill on top of that baseline (Story Settings surfaces
the remaining window headroom):

- **Prompt buffer.** Mode-dependent injection:
  - **Partial mode** (`fullChapterInBuffer = false`): last
    `stories.settings.partialChapterBuffer` entries from the
    current chapter verbatim, with previous-chapter spillover
    to satisfy the `protectedBuffer` floor when the current
    chapter is shorter than that floor.
  - **Full mode** (`fullChapterInBuffer = true`): entire current
    chapter verbatim, with previous-chapter spillover to satisfy
    the `protectedBuffer` floor.

  Full composition rule + examples in
  [`memory/cadence.md → User-tunable knobs`](./memory/cadence.md#user-tunable-knobs).

- **Active + in-scene entities.** `entities.status='active' AND id ∈
metadata.sceneEntities` are ALWAYS injected, regardless of
  `injection_mode`. `currentLocationId` gets the same treatment.
- **What the scene implies.** The factions of active in-scene
  characters, the items they hold and the items lying at the current
  location, unless retired or disabled
  ([`memory/retrieval.md → Structural floor`](./memory/retrieval.md#structural-floor--always-inject)).
- **Active threads.** `threads.status='active'` must-inject as
  structural framing.
- **`injection_mode='always'` rows** across entities / lore /
  threads — user-intent override, except a location disabled through
  an ancestor
  ([`data-model.md → LocationState shape`](./data-model.md#locationstate-shape)).

Rationale for the active+in-scene invariant: the entity IS what the
current narrative revolves around. Excluding one on a user-set
`disabled` flag would produce broken prompts ("who is this person
the narrator keeps addressing?"). The mode setting is respected
everywhere the entity isn't structurally necessary.

**Bundled-pack test scope.** The bundled pack's entity-injection
template is held to this invariant via a dedicated test scenario
(flagged for whichever slice ships the bundled pack): construct a
context fixture with an entity carrying `injection_mode: 'disabled'`
AND present in `sceneEntities`; render the bundled template;
assert the entity appears in the rendered output. Catches a refactor
of the bundled pack that accidentally makes the active+in-scene
iteration conditional on `injection_mode`. User-authored packs are
not held to this floor — the deferred
[pack validator](./parked.md#pack-validation-contract) emits a
best-effort warning instead of a blocking error (user freedom
takes precedence).

### Injection mode — non-structural cases

After the structural floor seats, remaining candidate rows (lore,
non-scene entities, threads, chapter summaries, happenings via
awareness) are filtered by `injection_mode`:

- `always` — unconditional include in candidate pool.
- `auto` — let the retrieval pipeline decide via keyword + embedding
  - LLM-fallback. Default for new rows. Renamed from `keyword_llm`;
    see [`data-model.md → Injection modes`](./data-model.md#injection-modes--unified-enum--structural-invariant).
- `disabled` — skip entirely unless structurally required (which
  `disabled` cannot suppress).

Happenings don't carry `injection_mode` at all — the awareness graph
(`happening_awareness`) IS the injection rule. Common-knowledge
happenings (`happenings.common_knowledge=1`) bypass awareness
entirely and rank in their own pool by `sim_blend + kw_boost` only;
see
[`memory/retrieval.md → Common-knowledge happenings`](./memory/retrieval.md#common-knowledge-happenings--special-case).

### POV-awareness — union, both modes

Retrieval queries the awareness graph as the **union of all in-scene
characters' awareness rows** in both adventure and creative modes,
not lead-only, and the lead always counts in adventure and in first-
or second-person narration. Detached-POV moments (a non-lead character
acquiring knowledge in a side scene) need the wider scope. Each
happening row names which in-scene characters know it, and the
narrator's standing instructions keep each character to what they know
([`ui/principles.md → Narration`](./ui/principles.md#3-narration--the-prose-person-the-ai-writes-in)).
See
[`memory/retrieval.md → POV-awareness scope`](./memory/retrieval.md#pov-awareness-scope).

---

## Delta history diff resolution

History surfaces (entity and lore History tabs in
[`world.md`](./ui/screens/world/world.md#history-tab), thread and
happening History tabs in [`plot.md`](./ui/screens/plot/plot.md),
and the
[Diagnostics Hub Delta log tab](./ui/screens/diagnostics/diagnostics.md#tab-5--delta-log))
render rows via the
[`DeltaLogRow`](./ui/patterns/delta-log-row.md) pattern, whose
`summary: string` slot takes pre-formatted diff prose
(`Traits: added "former soldier"`, worded per
[`world.md → Change prose`](./ui/screens/world/world.md#change-prose)).
Forming that
prose for `op=update` deltas requires both the OLD value and the
NEW value: OLD lives in
[`deltas.undo_payload`](./data-model.md#diagram) directly, but
NEW is not stored anywhere — the live target row holds "state
right now," which equals "state right after this delta" only for
the most recent delta on that target.

The diff cache is the read-side substrate that resolves NEW
on demand. It is **in-memory only, lazy, per-delta-keyed, and
display-only.** No schema change, no persistence, no involvement
with search. Search continues to use raw SQL over `deltas` per
the scopes declared in each per-screen doc.

### Walk algorithm

A walk serves the requested deltas, the `op=update` deltas asked for on
one target across all twelve registered delta-logged tables (World and
Plot History's seven tables plus the five Diagnostics-only tables:
`story_entries`, `chapters`, `translations`, `branch_era_flips`, and
`entry_assets`). It reads the chain of deltas on the same
`(branch_id, target_id)` from the oldest requested delta's `log_position`
on, every op, ordered by `log_position`, and the target row by branch and
id, **with no write committing between the two reads**, so a fresh delta
can't make an off-by-one between them. Neither platform has a read
transaction to give that, so the read is one call that runs both,
`readChainSnapshot` in `lib/db`, a function beside `DbCtx`:

- **Desktop:** one `db:batch` IPC message. Electron main runs every query
  of the batch in one synchronous call on its one connection, so no
  other handler, and so no write, runs between them.
- **Native:** two synchronous drizzle reads on the expo-sqlite driver,
  with no `await` between them. Every write the app makes on native runs
  synchronously on the JS thread (`withTransactionSync`), so none lands
  between the two. That holds only while nothing calls expo-sqlite's
  async API on the app's connection, which `eslint.config.js` enforces:
  it bans any `*Async` member of `expoDb`, and any value import of
  `expo-sqlite` outside `lib/db/runtime/client.native.ts`. Two dev-only
  paths are the exceptions. The Drizzle Studio dev plugin calls the async
  API on the connection, and is a no-op when `NODE_ENV` is `production`,
  so only a dev build can see a Studio query interleave with a walk. The
  on-device reseed (`lib/db/devtools/reseed.native.ts`), which throws
  outside `__DEV__`, holds a `BEGIN` open across `await`s between its
  synchronous inserts, so a walk run in one of those gaps reads rows the
  reseed hasn't committed. A third ban keeps other code off the batch
  the desktop read runs on: in code bound for native, `db.batch` and
  `ctx.db.batch` are errors outside `lib/db/runtime/**`, since drizzle's
  expo-sqlite driver has no batch while the app db's sqlite-proxy type
  declares one.
- **The test database:** its batch callback runs every query in one
  synchronous call, so the walk's tests run the desktop path.

The chain's `target_table` filter is the SQL name of the table the row
read takes (`getTableName(row.table)`), so the two reads can't name
different tables.

A requested delta absent from its chain is **gone**: a reversal pruned it
after its History row loaded. It resolves without an entry; when every
requested delta is gone, the walk looks for no seed. Otherwise the walk
seeds its state from the first of these that exists:

1. the live row;
2. the `undo_payload` of an `op=delete` at the head of the chain, the
   full pre-delete row (per the
   [delta storage economy decision](./data-model.md#entry-mutability--rollback));
3. for a row removed by a parent delete cascade, which logs no delete of
   its own, the copy that parent's delete holds: the latest `op=delete`
   on the branch whose payload holds the row under its cascade key —
   `entities` under `relationships` for relationships, `entities` or
   `happenings` under `involvements` for involvements and under
   `awareness` for awareness, and `entities`, `lore`, `threads`,
   `happenings`, or `character_relationships` under `translations` for
   `translations` (`HELD_BY`, the per-table holder map in
   `lib/history/link-ends.ts`). It is a
   second read, made only when the first two are absent: no forward
   write can re-create a deleted row, and only a reversal or a redo can
   restore one, either of which evicts the branch
   ([Concurrency, rollback, error path](#concurrency-rollback-error-path)).

With none of the three the target is corrupt, and the walk rejects.
Then, for each `op=update` delta on the path, newest first:

1. `keys = keys(delta.undo_payload)`, skipping `$`-prefixed meta keys.
2. `old_partial = pick(delta.undo_payload, keys)`.
3. `new_partial = pick(state, keys)`, with the collision group filled in:
   when an `entities` payload holds any of `nameCollisionFlag`,
   `nameCollisionPartnerId` or `nameCollisionReason`
   (`COLLISION_COLUMNS` in `lib/db/entities/entities.table.ts`), `new` holds
   all three, picked from the state after the delta (`pickedKeys` in
   `lib/history/diff-walk.ts`). The group is worded as one field, and a
   merge's re-point of the partner writes it without the flag.
4. Record `{ new: new_partial, old: old_partial }` for
   `(branch_id, delta.id)`, unless the delta is an unrequested retrieval
   bump (below).
5. Step `state` back one delta, key by key, through `undoneColumnOf`
   (below).

`pick` is column-key-only at the top level: `keys` are column names
(`['state', 'description']`), not nested paths, so `new.<column>` ends
up being the whole live column value while `old.<column>` is the partial
pre-change column. The asymmetry is load-bearing for the renderer (see
below). `undoneColumnOf`, on the `lib/actions` barrel, is the
column-by-column apply a reversal restores a field with, so a place's
parent and its `unplaced` mark step back as one field, as they do in a
reversal. The encoding contract is pinned in
[`data-model.md → Entry mutability & rollback`](./data-model.md#entry-mutability--rollback).

An awareness update whose payload holds only `retrievalCount` (a
retrieval's bump, or a close's reset) is always stepped back through
and never recorded opportunistically as a bystander entry, because a
retrieval can bump each aware in-scene row once a turn and one long
awareness chain would otherwise fill the cache. It is recorded **only
when its `delta.id` is explicitly in `requested`**: World and Plot
History leave that shape out
([`world.md → History tab`](./ui/screens/world/world.md#history-tab))
and therefore never request one (zero cache cost), while Diagnostics
Delta log can inspect visible retrieval bumps (`Retrieval count: 3 → 4`).
Every reader of the shape (the walk, History's query, row signals, the
rollback and chapter-delete counts) takes it from one predicate and its
two constants, `isRetrievalBump`, `RETRIEVAL_COUNT` and
`RETRIEVAL_BUMP_TABLE` (`lib/db/happenings/retrieval-bump.ts`), and a
test in `lib/history/diff-walk.test.ts` pins that the walk and the query
classify the same deltas.

Last, the walk reads the names of the rows its entries reference (entity
and happening refs across `entities` and `story_entries.metadata` —
including when `old.metadata === null` and `new.metadata` is an object,
expanding `new.metadata`'s keys so refs in `currentLocationId`,
`sceneEntities`, `leadId`, and `injectedHappenings` are collected — plus
a place's parent, the collision partner, `lastSeenAt`'s place, and for
`character_relationships` the pair's `aId` and `bId` from the walk's seed
row), each the stored row's name, else the one in its latest delete
payload, on the walk's branch, and records them on every entry. For
`character_relationships` walks, each entry also records
`pairIds: [aId, bId]` so sideless renderers (Diagnostics) can name both
character views without an extra query. With no ref there is no read,
and a failed one fails the walk. The renderer names a ref from its
host's live names first (World's and Plot's working set; for the
Diagnostics Hub, a read of the row's own branch in the database, since
its rows span branches), marks one those names lack `(deleted)` when
the row renders, and tells refs that read alike within a clause apart by
the short ID of the ids already on `old`/`new` (which adds no
`DiffCacheEntry` fields or DB queries; see
[`world.md → Look-alikes`](./ui/screens/world/world.md#look-alikes--change-prose)).
On the write side, term-list producers (`dedupeTerms`; `newTerms`, which
keyword appends go through; World UI drafts; merge term unions; the
classifier; chapter close; the wizard's finish; and the `.avts` import,
through World's create path) normalize stored spellings with
`cleanTerm(s) = oneLine(s).normalize('NFC')`. Entity and lore `tags` and
`keywords` go through `dedupeTerms`, which drops blanks and keeps one
spelling, the first, per normalized term, as a reversal matches them;
`newTerms` does the same for the terms a list lacks. Traits, drives and
agenda go through `cleanList`, which drops blanks and repeats of one
cleaned string, keeping the first, so two that differ in case stay two.
A row stored with two terms its list reads as one (two tags or keywords
that differ in case, or a spacing twin or an exact repeat in any of these
lists) keeps both until a save edits that list or a merge changes it.
World's save compares a list with the stored one term by term, each
through `cleanTerm` and unfolded, so dropping one of the two is an edit,
and writes only what the user edited, so saving another field leaves
them. A chapter's Save treats its keywords the same way
([chapter timeline](./ui/screens/chapter-timeline/chapter-timeline.md)).
An undo doesn't bring the dropped one back where a reversal sees
one term: any such pair in tags or keywords, and an exact repeat in the
other lists. `entities/register.ts`
keeps `termLists` `match: 'exact'` for `traits`, `drives`, and `agenda`
so historical reverse-replay semantics stay unchanged. A write that
cleans a term stored in an older spelling counts as that write's change
to the term, as any respelling does
([Reverse-replay](./generation-pipeline.md#reverse-replay)).

Some writes change a row and log no delta: a reversal's ref clear (a
place's parent, a character's faction), the views a reversal nulls on a
relationship it keeps, and a redo's ref restore. A walk seeded from such
a row shows the newest delta on that path as having written the cleared
or restored value. Each rides a reversal or a redo, so no cached entry
outlives one.

**Renderer iteration rule.** Consumers rendering rich diff prose
from a cache entry must iterate `keys(old.<column>)` and look up
corresponding paths in `new.<column>` — not the reverse. Walking
`keys(new.<column>)` would emit spurious "changed" markers for
every sub-field present in current state but absent in the partial
pre-state. For a delta whose `undo_payload` is
`{state: {traits: ["brave"]}}` against a current row where
`state = {traits: ["brave", "former soldier"], drives: [...], voice: "low"}`,
the renderer reads `keys(old.state)` → `["traits"]` and emits
`Traits: added "former soldier"` without touching `drives` or `voice`.
The keys are the paths the field-name summary reads, so `$`-prefixed
meta keys make no clause. A record whose old partial is `null`, the
column absent before the delta, has no keys to iterate: every key of
its new value is an addition. A key whose old and new values match
renders nothing: a reversal can rewrite a surviving delta into
restating a field, and the delta keeps the key so it still says who
wrote the field
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).
What counts as matching, and what a row shows when nothing renders,
is in [`world.md → Change prose`](./ui/screens/world/world.md#change-prose).

`op=create` and `op=delete` never go through the cache —
[`DeltaLogRow`](./ui/patterns/delta-log-row.md#summary) renders
them as one-liners directly.

### Cache shape and lifecycle

A process-wide singleton. `createDiffCache` in
`lib/history/diff-cache.ts` builds it, and the app's instance,
`diffCache` in `lib/history/app-diff-cache.ts`, registers its eviction
with the action layer's post-commit hook as the module loads, so no entry
can exist before its listener does. Both come from the `lib/history`
barrel.

```ts
type UpdateDelta = Delta & { op: 'update' }
type DiffCacheEntry = {
  old: Record<string, unknown>
  new: Record<string, unknown>
  /** Walk-time names of the rows the entry references, by id. */
  names: Record<string, string>
  /** Canonical [aId, bId] pair for character_relationships walks (sideless renderers). */
  pairIds?: readonly [string, string]
}
type DiffOutcome = { kind: 'entry'; entry: DiffCacheEntry } | { kind: 'gone' }

peek(branchId: string, deltaId: string): DiffCacheEntry | undefined  // sync, render-safe
populate(delta: UpdateDelta): Promise<DiffOutcome>            // async; runs the walk; keys on delta.branchId
populateBatch(deltas: readonly UpdateDelta[]): Promise<void>  // groups by branch and target
evictBranch(branchId: string): void              // the post-commit hook's listener
onEvict(listener: (branchId: string) => void): () => void  // a host hears each evicted branch
isCurrent(branchId: string, entry: DiffCacheEntry): boolean  // no eviction since entry's walk, LRU drop or not
```

`populate` resolves `gone` for any requested delta its walk gave no
entry (one pruned from its chain — [Walk algorithm](#walk-algorithm)).
Nothing is cached, remembered or logged for it. Because the walk never
records unrequested retrieval bumps, one long awareness chain can't fill
the cap below.

LRU eviction, hard cap **2000 entries**; a `peek` hit and a `populate`
both refresh recency. Measured on a real 66-turn story, an entry
averages 409 to 424 bytes as JSON, so a full cache is about 0.85 MB. An
entry-metadata update weighs more, since its new side is the whole live
column: about 2 KB on average there, with no reasoning stored, and one
chapter's close report reached 17.5 KB. Process lifetime; no
persistence. Cold every launch by design, and cleared otherwise only
by a reversal, a redo or a journal write-back, each evicting every
entry of its branch
([Concurrency, rollback, error path](#concurrency-rollback-error-path)):
an update's old and new hold until one of them rewrites a surviving
delta's prior value
([`generation-pipeline.md → Reverse-replay`](./generation-pipeline.md#reverse-replay)).

**Entries key on `(branch_id, delta.id)`.** A delta's id repeats
across branches: a fork or a story duplicate copies deltas with their
ids
([`data-model.md → Branch model`](./data-model.md#branch-model)), and a
fork's rewind can rewrite a surviving copy's prior value, so one id can
hold a different old and new on each branch. Keyed on the id alone, a
fork's History could show the parent's values. A fork or a duplicate
evicts nothing, since the copies' branch ids are new, and a deleted
branch's entries age out of the LRU unread. A list that mixes branches
identifies a delta row by its branch and id too.

The walk's chain query relies on the
[`deltas_chain_idx` composite index](./data-model.md#diagram)
`(branch_id, target_id, log_position)` for acceptable performance
on active stories. Without it, every populate degrades to a
`deltas`-wide scan. `target_table` stays in the query as a
defensive post-filter, not as an index column — the kind-prefixed
UUID invariant ([`data-model.md → ID shape`](./data-model.md#id-shape--kind-prefixed-uuids-throughout))
makes `target_id` unique across tables within a branch, so the
three-column form is strictly sufficient.

### Consumer flow

Each row's host (per-screen page) renders via:

1. `delta.op !== 'update'` → format one-liner directly. Cache
   not involved.
2. `delta.op === 'update'`:
   - `peek(delta.branchId, delta.id)` first.
   - **Hit:** format rich `(old, new)` prose, pass as `summary`.
     An entry whose every clause renders nothing keeps the
     keys-only summary below.
   - **Miss:** kick off `populate(delta)`, fall back to a
     summary derived from `undo_payload` keys alone (e.g.,
     `Modified Traits, Drives`). On populate resolution, the
     host's normal re-render path picks up the new entry and
     the row upgrades to the rich form. A `gone` outcome or a
     rejection leaves the keys-only summary.

The fallback keeps `DeltaLogRow`'s `summary: string` contract
unchanged. Pre-walk and post-walk are both real strings; the
post-walk version is richer.

A host re-renders through TanStack Query, and the cache leaves it
duties that History's host (`useDiffOutcomes(deltas)`,
`components/history/use-diff-outcomes.ts`) meets and a second host,
such as the Diagnostics Hub's Delta log, owes too:

- One query per update row, keyed `['diff', branchId, delta.id]` on the
  delta's own branch, its initial data seeded from `peek`. The resolved
  outcome map returned to a host keys by composite `(branchId, delta.id)`
  (via a shared composite-key helper such as `${branchId}:${delta.id}`),
  never `delta.id` alone, so a multi-branch list (`All branches` in
  Diagnostics Delta log) keeps diverged copies of a shared pre-fork
  `delta.id` distinct.
- `staleTime: Infinity` and `gcTime: 0`. Only an invalidation makes a
  diff stale, and the cache alone retains entries, so a host remounted
  after an eviction it didn't hear reads again instead of showing what
  TanStack kept.
- On `onEvict(b)`, invalidate the `['diff', b]` queries, never remove
  them: a removal notifies no mounted row. An invalidated outcome shows
  the field-name summary until its re-read lands.
- A query function that meets `DiffEvictedError` populates again:
  TanStack joins an invalidation's refetch onto a first fetch that has
  no data yet instead of starting a new one, so the rejected fetch is
  the read the row waits on.
- The queries hold the cache's own entry objects, with structural
  sharing off: `isCurrent` knows an entry by identity, and sharing
  rebuilds a re-read from the data it replaces.
- An entry the cache says isn't current shows the field-name summary,
  and its branch re-reads. The host checks each read that lands, and
  every held entry once subscribed to `onEvict`. That covers a seed
  taken before the subscription, and a first read an eviction overtook
  after the cache resolved it, which lands unstale since TanStack
  joined the invalidation's refetch onto it.

`populate` coalesces concurrent calls for the same branch and
`delta.id` via an internal in-flight promise map; `populateBatch`
groups by branch and target so a visible window of N deltas across M
targets runs M walks, not N, and `populate` calls made in one tick are
batched the same way, so a host that calls it once per row runs M too.
A walk already in flight for a target serves no later call for another
delta on it, deliberately: its worst case is one redundant SQL query.

### Concurrency, rollback, error path

A walk's read is one snapshot of the chain and the row
([Walk algorithm](#walk-algorithm)); that and the eviction below are
the whole concurrency contract. New deltas committing after the read
don't affect its entries: a forward write never changes an earlier
delta's `(old, new)`.

Three writes invalidate, each on one branch: a reversal, which
deletes the deltas it replays and rewrites the prior values of
surviving later deltas on the rows it touches
([`data-model.md → Entry mutability & rollback`](./data-model.md#entry-mutability--rollback));
a redo, which puts both back; and a re-run's journal write-back,
which restores the close's rows and deltas the re-run's reversal
took. Each evicts every cached entry of its branch, not only those
on the rows it touched, so the cache needs no list of what a write
reached. The eviction is a post-commit hook the action layer owns
and the cache registers with, so the delta layer never imports the
cache. It fires after the transaction commits and before the store
sync, which can throw; a transaction that rolls back evicts nothing,
and a listener that throws is logged
(`action_layer.log_rewritten_listener_failed`) without stopping the
others, the store sync or the caller's result. It fires only on a commit
that rewrites the log: a reversal fires when its set holds rows or its
commit writes a journal back (the caller passes the write-back's patches
as `patchesAfter`), a redo when its commit is non-empty, on the redo
group's branch. A forward write routed through the reversal
path with nothing reversed (a head-turn content edit, a regenerate's
clamp ops, a re-run start that reversed nothing) evicts nothing.
A fork, a story duplicate and a branch delete evict nothing
([Cache shape and lifecycle](#cache-shape-and-lifecycle)). An entry
for a deleted delta needs nothing more: nothing reads it, since the
delta renders on no surface anymore.

An eviction detaches its branch's walks in flight without cancelling
them. A walk that started before it runs on and writes nothing when it
settles, since its read can see a half-reversed row: no entry, no
remembered failure, no `warn`. Its waiting `populate` calls reject with
`DiffEvictedError`, and a `populate` after the eviction starts a new
walk rather than joining it. The cache tells them apart by a generation
per branch, which an eviction bumps and a settling walk checks.

Single renderer process at v1; cross-window coordination would
require IPC and is out of scope until multi-window support
ships.

On walk failure (a DB error, or a target with no row, no head delete and
no held copy), `populate` rejects, the cache remembers the failure by
branch and delta id, and it logs one `warn`, `history.diff_walk_failed`,
with the delta id and the reason, per
[`observability.md → Logger contract`](./observability.md#logger-contract).
A later `populate` of that delta rejects at once, with no walk and no
second `warn`. The memory goes with its branch's next eviction: under a
snapshot read, only a rewrite of the log can change a chain the walk
found corrupt. A plain DB error is remembered as long, so a one-off
failure keeps its rows on the summary until that eviction. The host
keeps the `undo_payload`-keys summary for that row. The row stays
usable. The warn level keeps the entry visible in
Diagnostics Hub Logs without requiring the debug-level master
toggle, so users investigating "why is this delta log row less
detailed than the others" can find the cause. No UI signal on the
fallback row itself in v1 — adding a small `⚠` marker is
overdesign until the failure mode proves common. A gone delta is no
failure.

### Search is orthogonal

Search uses SQL over persistent deltas; the cache is not
queryable from search. Per-surface scope is preserved as
written: the World History tab matches `op` labels and link-row
target names, and on update deltas also `LIKE` plus `json_type` field
paths over `undo_payload`
([`world.md → History tab`](./ui/screens/world/world.md#history-tab));
Diagnostics Hub Delta log narrows further to target names and
field paths only
([`diagnostics.md → Tab 5 — Delta log`](./ui/screens/diagnostics/diagnostics.md#tab-5--delta-log)).
Neither scope reaches NEW-side-only value strings (a value just
added and not yet replaced lives only on the current row, not
in any `undo_payload`); accepted as a v1 limitation.

---

## What this doc does not yet cover

Flag for future sessions:

- **Concrete data flow trace** — the exact end-to-end path of one user
  turn through `Pre → Retrieval → Narrative → Piggyback-parse → Translation → Post`,
  including Zustand dispatch points and SQLite writes. Next up.
- **Module / folder layout** — concrete repo organization (`src/db/`,
  `src/store/`, `src/ai/pipeline/`, etc.)
- **Platform boundaries** — Electron main vs renderer, filesystem access
  patterns, IPC, what's RN-native-only, asset directory resolution per
  platform
- **Retrieval — empirical tuning** — substantially designed in
  [`memory/retrieval.md`](./memory/retrieval.md). What remains is
  decay rates, similarity thresholds, MMR diversity, budget defaults
  (calibrated against the
  [scale-assumed pool sizes](./memory/retrieval.md#scale-assumptions)
  once test stories exist), tracked in
  [`followups.md → Tuning and play testing`](./followups.md#tuning-and-play-testing).
- **Boot-time orchestration** — the interaction between Drizzle's
  `migrate()` (per
  [Slice 1.2](./implementation/milestones/01-spine/slices/02-drizzle-schema.md)),
  store hydration, and
  [crash recovery](./generation-pipeline.md#crash-recovery-via-pipeline_runs-marker-table).
  The canonical ordering is owned by
  [Slice 1.7a](./implementation/milestones/01-spine/slices/07a-app-root-boot.md)
  and [`generation-pipeline.md → Startup recovery pass`](./generation-pipeline.md#startup-recovery-pass):
  migrations → stores constructed empty → recovery → settings
  hydration → first render. Recovery runs **before** settings
  hydration so an orphan's reverse-replay applies against
  freshly-migrated tables before the UI reads them
  (`recoverInFlightRuns()` in `lib/pipeline/`).
- **Secrets storage** — API keys in SQLite (per data strategy), whether
  encrypted at rest, how they flow from settings UI into AI SDK calls
- **Observability + debugging** — substrate designed in
  [`observability.md`](./observability.md); hub UI in
  [`ui/screens/diagnostics/diagnostics.md`](./ui/screens/diagnostics/diagnostics.md).
  Logger contract, structural sinks, gating, and the per-turn
  inspector / call log / logs / delta-log tab inventory all live
  there. This doc cross-refs the logger via the classifier
  contract above; deeper subsystem-side emission inventories
  follow as each subsystem ships.
