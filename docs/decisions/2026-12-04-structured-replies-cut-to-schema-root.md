---
summary: 'Cut every structured reply to the JSON object or array its schema asks for, in the JSON extract middleware; repairing the whole reply turns prose around an object into an array.'
tags: [ai-providers]
scope: [src/lib/services/ai/sdk/middleware]
---

# Structured replies are cut to the JSON value their schema asks for

## Context and Problem Statement

Providers that claim native structured output often wrap the JSON anyway: prose before or after it,
a Markdown fence, or a `<think>` block that the think-tag middleware only strips for providers
flagged as using it. The shared middleware ran `jsonrepair` on the whole reply, which does not undo
this: given prose around an object it returns an array of both, which parses and then fails the
schema, and it throws on a `<think>` block. Two services ask for an array rather than an object. How
should a reply be cut down to the JSON its service asked for?

## Considered Options

- Cut every reply, in the shared middleware, to the JSON object or array the request's schema asks
  for
- Keep running `jsonrepair` on the whole reply in the shared middleware
- Have each service clean its own reply before validating
- Always cut to the outermost `{…}`

## Decision Outcome

Chosen option: "Cut every reply, in the shared middleware, to the JSON object or array the
request's schema asks for", because the request already carries the schema, so one place serves
every structured service, the two that ask for an array included.

- The middleware has to sit outside `promptSchemaMiddleware`, which clears `responseFormat` and with
  it the schema the cut reads.
- It takes the first value that parses rather than the outermost bracketed span, because prose
  around the JSON can itself contain brackets.
- It only looks at top-level spans and never takes a value nested inside one: a reply with a defect,
  such as a trailing comma, would otherwise lose everything around the first child that parses. Such
  a reply is repaired whole instead.
- A reply that is valid JSON of the other kind (an array of the objects the schema wraps) is passed
  through whole, so the service's own recovery can still read it.
- `<think>` blocks are removed only outside the JSON, so one quoted inside a string survives.
- When nothing can be made of the reply, it is returned unchanged, so the schema error shows the
  model's own text. A service that salvages a rejected reply therefore parses
  `NoObjectGeneratedError.text` as it is: cleaning it again repeats what already failed.
- A reply the provider reports as cut off at the output token limit is not cut, since its first
  complete child would be taken for it. It is repaired whole, as before this decision, until each
  service is revised. A service that must not act on part of a reply asks `generateStructured` to
  reject it (`rejectCutOff`); the Style Reviewer does, since a partial review would read as complete
  guidance.
- A field the model may leave blank stays required, and its description says an empty value is
  allowed. Strict structured output requires every key, so an optional field would only become
  nullable, which does not help a model that leaves the key out. A service that salvages may still
  fill in a missing key, since that leniency never reaches what the model is asked for.
- Values are not coerced: an enum in another case (`"Medium"`) or a number written as a string
  still fails the schema.

### Consequences

- Good, because every structured service, present and future, gets the same cleaning without
  writing any.
- Bad, because a reply that opens with a different valid JSON value of the requested kind, such as a
  quoted example, is taken in place of the real one.
- Bad, because spelling mismatches still cost an element or a whole reply until shared coercion
  exists.

## More Information

Why the other options lost:

- **`jsonrepair` on the whole reply**: it turns prose around an object into an array and throws on
  `<think>` blocks, which is what the Context describes.
- **Cleaning per service**: every structured service would repeat it, and the copies already
  differed in what they repaired.
- **Always `{…}`**: it breaks `lorebookClassificationResultSchema` and `generatedCharactersSchema`,
  which ask for arrays.

The salvage step after a rejection is still written per service (Classifier, Image Analysis, Style
Reviewer); only the cleaning is shared.
