# Mock LLM

A local OpenAI-compatible provider with a browser control panel, so a
pipeline turn — or a walk through the story-creation wizard — costs
milliseconds instead of minutes while you drive the app by hand.

```sh
pnpm db:seed   # seeds prov_local at http://localhost:4319/v1
pnpm mock      # endpoint + control UI on :4319
pnpm desktop
```

Then open <http://127.0.0.1:4319/>.

`--port` (or `MOCK_LLM_PORT`) moves it; the app's endpoint is editable
under Settings → Providers if you do.

## What it is

The same idea as [`e2e/harness/mock-llm.ts`](../../e2e/harness/mock-llm.ts)
— a real HTTP endpoint the app reaches through its real transport — but
external, stateful and driven from a UI instead of from a spec.

It is coupled to the repo on purpose: it renders response shapes with the
app's own [`schemaToTypeScriptBlock`](../../lib/ai/prompt-schema.ts),
validates authored replies against the app's own zod schemas, and builds
trailing blocks from the app's own tag constants in
[`lib/piggyback/tags.ts`](../../lib/piggyback/tags.ts). Its tests round-trip
everything it emits through the app's real parsers, so it cannot serve
markup the app rejects.

## Lanes

The app talks to one URL, and a turn fans out into several calls. The mock
separates them by inspecting the request:

- `stream: true` → the **narrative** lane.
- not streamed, with a non-empty `tools` list → a **tool** lane, before
  any block match (below).
- anything else → a **structured** lane, identified by the TypeScript block
  the app writes at the end of the system message (or, on the `force-on`
  path, by the JSON Schema in `response_format`).

Entries in [`shapes.ts`](./shapes.ts) get a named lane with live schema
validation; the panel files them under **Story** or **Wizard**. A shape that
is _not_ listed still gets a lane, keyed by a hash of its block and flagged
`unregistered` in the UI — a new agent is addressable straight away, and
adding it to `shapes.ts` only upgrades it to a friendly name and validation.

A **tool** lane carries a close's tool steps. Its key is `tools:` and the
request's tool names, sorted and joined by `+`, so tasks sent one list
share a lane, as a part's prose tasks do under `closeTools: 'shared'`;
the log shows each call's task beside its lane. The panel files a lane
under **Tools** once the app has sent one. The lane is saved on first
sight, so the panel still lists it after the mock restarts. A response
there is a step: `text`,
`reasoning` (sent as `reasoning_content`), `toolCalls` as a list of
`{ "name", "args" }`, and
`finishReason`, which defaults to `tool_calls` with calls and `stop`
without. A string `args` goes out verbatim, so a malformed call can be
scripted; anything else goes out as JSON. Sequence cycling scripts a lane,
one step a call, across the tasks that share it. An unconfigured tool lane
answers the empty step, `{}`: no calls, empty text and `stop`, which ends a
task with no writes and, under `closeConversation: 'single'`, drops the
conversation, so the next task starts its own.

Per lane you get: a library of named responses, sequence cycling, a
mock/passthrough switch, response delay and jitter, failure injection, and
(narrative only) streaming speed.

### One entry per call site

A block identifies a _schema_, and several call sites can answer with the
same one — the wizard's thirteen assist calls share seven schemas, so genre,
tone and both their refines are indistinguishable on the wire. Where that
happens, the entry also carries a `marker`: the literal text its template's
user half opens with, before the first Liquid tag, sliced out of the pack
the app itself renders. Editing a template therefore moves its marker in the
same edit, and `routing.test.ts` renders every wizard template through the
real engine to prove the marker still survives. The contract sits in the
system message, ahead of the user half, so a separate test in the same
file checks that no contract carries a marker. The chapter close's single
metadata call and its merge share one schema block too, told apart only by
their user-half openers. The earliest marker wins, which holds only while no
sibling's marker sits in a template's system half, and story templates have
system halves, so `shapes.test.ts` checks that for the metadata templates.

The marker only breaks ties. Where a block already names one call site it is
never consulted, so a user-authored pack that rewrites wizard templates
costs only the calls that genuinely cannot be told apart without it — those
fall through to an `unregistered` lane rather than being served a sibling's
reply.

## Wizard assist

`pnpm db:seed` assigns the `wizard-assist` agent, so **Suggest** and
**Refine** on every wizard step reach the mock. Without that assignment
`resolveModel` returns `no-profile-assigned` and the call never leaves the
app, which looks identical to a mock that isn't running.

Each wizard button gets its own lane and its own shipped default, so a walk
through all five steps produces a coherent (if fictional) story rather than
the same paragraph thirteen times. Refine lanes ship a visibly different
reply from their generate counterpart, so a refine that did nothing is
obvious.

## Failure injection

| Kind                | What the app sees                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `http`              | The chosen status. 401/403 is non-retryable, 429 and 5xx are retryable — see [`classify-provider-error.ts`](../../lib/ai/transport/classify-provider-error.ts).                                                                                                                                                                                                                                                                                                                    |
| `malformed`         | A reply that cannot be repaired into a valid object, exercising the parse-retry path. On narrative it swaps the reply's `<state>` block for a truncated one instead, exercising piggyback parse recovery.                                                                                                                                                                                                                                                                          |
| `stream-cut`        | The SSE stream opens, emits, then closes with no stop frame and no `[DONE]`.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `hang`              | The socket opens and never finishes, until the client times out or cancels.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `length`            | The first half of the reply, by characters, then a normal ending with `finish_reason: 'length'`, where `stream-cut` sends none (a stream gets the terminal frame and `[DONE]`, a structured reply is one completion): a reply the server stopped at its length limit. A structured one is refused, not repaired; a narrative one cut in its prose commits with a cut-off notice ([`generation-pipeline.md → Cut-off replies`](../../docs/generation-pipeline.md#cut-off-replies)). |
| `overflow-llamacpp` | A 400 in llama.cpp's overflow shape (`exceed_context_size_error`, with `n_prompt_tokens` and `n_ctx`), at the counted prompt over a window half its size; the lane's HTTP status doesn't apply. The app recognizes it as a prompt over the model's window ([`architecture.md → Recognizing an overflow rejection`](../../docs/architecture.md#recognizing-an-overflow-rejection)) and never retries it.                                                                            |
| `overflow-openai`   | The same in OpenAI's shape (`context_length_exceeded`).                                                                                                                                                                                                                                                                                                                                                                                                                            |

**Structured calls retry once.** `generateStructured` wraps the call in
`callWithRetry` with `maxProviderAttempts: 2`, so a failure budget of 1 on a
structured lane is swallowed before the app ever sees it. Use 2 or more. A
`hang` counts too: each attempt has a bound of its own (the profile's `timeout`,
or 300 s), so the retry runs once the first attempt's bound expires. `http`
with a status the app doesn't retry (401, 403), `length` and the two overflow
kinds are the exceptions: a cut reply and an overflow rejection are never
retried, so a budget of 1 reaches the app.

`malformed`, `stream-cut` and `length` alter a canned reply, so on a passthrough
lane they do nothing and stay armed; `http`, `hang` and the overflow kinds still
fire there.

**A tool lane reads them differently.** `malformed` and `stream-cut` cut
the first call's `arguments` in half, by characters (`{` when the half
would be blank, which the SDK reads as `{}`), so the app reads an invalid
call and hands it back to the task, retrying nothing; a step with no
calls goes out as it is, the failure is spent, and the log reads `ok`
with a note that there was no call to cut. `length` keeps the
calls whole and ends with `finish_reason: 'length'`: the app drops the
reply and sends the step once more, so a budget of 1 there is swallowed
too, and 2 stops the task as cut off. A `length` reply doesn't move a
sequence on, so the retry gets the same step. `http` and `hang` act as
on a structured lane. An overflow kind stops the task, or fails the
close on a task's first call; on a conversation carrying earlier tasks
(`closeConversation: 'single'`) it starts the task afresh instead, once.
The panel's retry warning follows these rules on a tool lane.

Narrative has no such wrapper, so one `http` failure fails the run, as does a
`hang` once the client times out, and an overflow kind fails it with the
**Prompt too large for the model's window** entry quoting the body's message.
The other kinds commit: `malformed` through
piggyback parse recovery, `stream-cut` as a reply holding what arrived, with
an `interrupted` notice when the cut fell in the prose (the SDK reports the
missing stop frame as an error and an `error` finish; the app drops the error
and reads the finish as `interrupted`), and `length` as below.

Where a narrative `length` cut lands depends on the active response: the mock
halves the rendered reply, prose plus its trailing blocks. On "Long scene" the
half falls in the prose, so the turn commits with a cut-off notice. On a
response whose blocks are longer than its prose, such as "With suggestions",
it falls inside the trailing blocks: the prose is whole and the turn commits
with no notice. The default "Short beat" stops just after its prose, before
any block opens, which still reads as a cut in the prose, so the notice shows
though no text is missing.

## Usage and the model window

Every reply reports token usage, counted with o200k (the tokenizer behind
the app's own estimate) over the request's message text and the reply, so
the app's truncation cross-check reads a ratio near 1
([`architecture.md → Truncation cross-check`](../../docs/architecture.md#truncation-cross-check)).
A structured reply always carries it. A stream carries it as OpenAI's do:
only when the request asks with `stream_options.include_usage`, in a last
chunk with no choices before `[DONE]`. The app's provider always asks.

A tool lane counts more on both sides, as the app's estimate does on a
tool step: the prompt count takes in the tool definitions, each earlier
call's name and arguments, and the reasoning sent back, and the reply's
count the step's reasoning and calls. Counting the message text alone, a
short prompt carrying several tools would read under half the estimate
and raise the truncation toast.

`/v1/models` publishes `meta.n_ctx: 131072` on every model, the field the
catalog fetch reads as the model's window
([`architecture.md → Detection`](../../docs/architecture.md#detection)), so
**Refresh models** on a provider's card in App Settings stores a window no
dev turn comes near.

## Passthrough and recording

Set a lane to **passthrough** and pick an upstream to send just that agent
to a real provider while everything else stays instant. Upstreams are
configured with the _name_ of an environment variable, never a key:

```jsonc
// state.json → upstreams
{
  "id": "lmstudio",
  "label": "LM Studio",
  "baseURL": "http://localhost:1234/v1",
  "apiKeyEnv": "",
  "model": "qwen3-30b",
}
```

The key is read from `process.env` at call time. It is never written to
`state.json` and never crosses the control API.

Every passthrough reply lands in the request log with **Save reply as a
response** — the raw text is split back into prose, `<state>` and
`<suggestions>` using the app's own parsers and stored as a canned response.
Record once against a real model, replay forever.

A reply on a tool lane is saved as a step instead: its text, reasoning
(`reasoning_content`, else `reasoning`, kept only when non-empty, as the
app's provider reads it), calls and finish reason. Each call's `arguments` is parsed as JSON, or
kept as sent when it doesn't parse or parses to a string. A recorded call
replays with the same meaning, not byte for byte, since parsed arguments
go back out through `JSON.stringify`; a malformed one replays as sent. A
call whose `name` or `arguments` isn't a string is dropped from the step.
A finish reason a step has no name for, such as `eos`, is left out, and
the step's default stands. As with any saved reply, the lane stays in
passthrough: switch it to **mock** to replay.

## Entity placeholders

`IdBiMap` allocates `c1`, `c2`, `l1`… per run in prompt-encounter order, so
the same placeholder means a different entity every turn. Shipped defaults
therefore name none of them.

To write a reply that moves a specific entity: run the turn, open the
request in the log, and use **Open this lane with its placeholders** — the
roster the prompt actually sent is pinned above the editor. The wizard's
opening lanes are read the same way, though their prompt spells a roster row
`- Kael (character, cast id: c1)` rather than `[c1] Kael`.

## Piggyback

Piggyback fires on the story's `piggybackMode` alone
([`piggyback.md → When piggyback fires`](../../docs/memory/piggyback.md#when-piggyback-fires)).
The dev seed's stories have it on, so their turns fold the narrative's tagged
blocks in-band; turn it off in Story Settings to run the _fallback_ classifier
on every turn. The log flags a per-turn classifier call that followed a
narrative carrying `<state>`: the block failed to parse, or the story's mode is
off. `/v1/models` advertises `seed/narrative`, the id the dev seed's profiles
name, so a catalog refresh keeps it.

## State

`state.json` (gitignored) holds lanes, responses and upstreams, and is
written back as you edit. Delete it to restore shipped defaults, or use
**Reset to defaults** in the header.
