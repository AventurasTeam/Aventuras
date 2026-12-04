---
summary: 'Clean structured replies once, in the JSON extract middleware, to the root type their schema declares.'
tags: [ai-providers]
scope: [src/lib/services/ai/sdk/middleware]
---

# Structured replies are cleaned once, to the schema's root type

## Context and Problem Statement

Providers that claim native structured output often wrap the JSON anyway: prose before or after it,
a Markdown fence, or a `<think>` block that the think-tag middleware only strips for providers
flagged as using it. `jsonrepair` alone does not undo this: given prose around an object it returns
an array of both, which parses and then fails the schema, and it throws on a `<think>` block. Two
services ask for a top-level array rather than an object. Where should a reply be cleaned, and to
what?

## Considered Options

- One middleware that cleans every structured reply to the root type the request's schema declares
- Each service cleaning its own reply before validating
- One middleware that always cuts to the outermost `{…}`

## Decision Outcome

Chosen option: "One middleware that cleans every structured reply to the root type the request's
schema declares", because the request already carries the schema, so one place can serve every
structured service, arrays included.

- `jsonExtractMiddleware` sits outside `promptSchemaMiddleware`, so the request it wraps still has
  `responseFormat.schema`. It reads the root type there and hands the SDK's `extractJsonMiddleware`
  a transform that:
  1. removes every complete `<think>…</think>` block;
  2. takes the first span of the root type that already parses as JSON, skipping brackets in the
     surrounding prose;
  3. failing that, cuts to the outermost span of that type and repairs it, then tries the uncut
     text;
  4. failing that, returns the reply unchanged, so the schema error shows the model's own text.
- A service that salvages a rejected reply parses `NoObjectGeneratedError.text` as it is: that text
  has already been through the middleware, and cleaning it again repeats the same steps.
- Values are not coerced. An enum in another case (`"Medium"`) or a number written as a string
  still fails the schema; a service that salvages element by element drops that element.

### Consequences

- Good, because every structured service, present and future, gets the same cleaning without
  writing any.
- Good, because a reply with nothing usable reaches the schema check unchanged.
- Bad, because a reply that opens with a different valid JSON value of the same type, such as a
  quoted example, is taken in place of the real one.
- Bad, because spelling mismatches still cost an element or a reply until shared coercion exists.

## More Information

Cutting to `{…}` alone would have broken `lorebookClassificationResultSchema` and
`generatedCharactersSchema`, both arrays. The salvage step that follows a rejection is still written
per service (Classifier, Image Analysis, Style Reviewer); only the cleaning is shared.
