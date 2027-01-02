import {
  APICallError,
  InvalidArgumentError,
  InvalidMessageRoleError,
  InvalidPromptError,
  JSONParseError,
  MessageConversionError,
  RetryError,
  TypeValidationError,
  UnsupportedFunctionalityError,
} from 'ai'
import { FetchError } from 'expo/src/winter/fetch/FetchErrors'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { __resetHttpCallKnownSecrets, registerProviderSecrets } from '@/lib/diagnostics'

import {
  capabilitiesNamedIn,
  capabilityHintOf,
  classifyProviderError,
  describeProviderError,
  streamErrorReason,
  ProviderTimeoutError,
  recognizeOverflow,
  type CarriedCapabilities,
} from './classify-provider-error'

/** A 200 whose body isn't JSON, as the SDK throws it. */
function unreadable(text: string): APICallError {
  return new APICallError({
    message: 'Invalid JSON response',
    url: 'https://api.test/v1',
    requestBodyValues: {},
    statusCode: 200,
    responseBody: text,
    cause: new JSONParseError({ text, cause: syntaxErrorOf(text) }),
  })
}

function syntaxErrorOf(text: string): unknown {
  try {
    JSON.parse(text)
  } catch (error) {
    return error
  }
  throw new Error('the text is JSON')
}

function apiError(statusCode: number | undefined): APICallError {
  return new APICallError({
    message: `status ${statusCode}`,
    url: 'https://api.test/v1',
    requestBodyValues: {},
    statusCode,
  })
}

const LLAMACPP_BODY = JSON.stringify({
  error: {
    code: 400,
    message:
      'request (71834 tokens) exceeds the available context size (65536 tokens), try increasing it',
    type: 'exceed_context_size_error',
    n_prompt_tokens: 71834,
    n_ctx: 65536,
  },
})
const OPENAI_BODY = JSON.stringify({
  error: {
    message:
      "This model's maximum context length is 128000 tokens. However, your messages resulted in 130000 tokens.",
    type: 'invalid_request_error',
    param: 'messages',
    code: 'context_length_exceeded',
  },
})
const ANTHROPIC_BODY = JSON.stringify({
  type: 'error',
  error: {
    type: 'invalid_request_error',
    message: 'prompt is too long: 210000 tokens > 200000 maximum',
  },
})

// An APICallError as the SDK builds one from a rejected request: the body verbatim, and for an
// unparsed body the status text as its message.
function rejection(
  statusCode: number | undefined,
  responseBody?: string,
  message = 'Bad Request',
): APICallError {
  return new APICallError({
    message,
    url: 'https://api.test/v1/chat/completions',
    requestBodyValues: {},
    statusCode,
    ...(responseBody !== undefined ? { responseBody } : {}),
  })
}

const errorBody = (message: string): string =>
  JSON.stringify({ error: { message, type: 'invalid_request_error' } })

// OpenRouter's own message for an upstream rejection is generic; the provider's is metadata.raw.
function openRouterBody(raw: unknown, message = 'Provider returned error'): string {
  return JSON.stringify({
    error: { code: 400, message, metadata: { raw, provider_name: 'OpenAI' } },
  })
}

const CARRIED_ALL = { reasoning: true, structuredOutput: true, toolCalling: true } as const
// A request that carried every capability, on a model id no body here names.
const SENT_ALL = { carried: CARRIED_ALL, modelId: 'model-1', fromOverride: false } as const
const CARRIED_NONE = { reasoning: false, structuredOutput: false, toolCalling: false } as const

// vLLM's 400 for a step's `tool_choice: 'auto'` on a server started without a tool parser.
const VLLM_TOOL_CHOICE_BODY = JSON.stringify({
  object: 'error',
  message: '"auto" tool choice requires --enable-auto-tool-choice and --tool-call-parser to be set',
  type: 'BadRequestError',
  param: null,
  code: 400,
})

// OpenRouter's 404 when no provider serving the model takes a tool list.
const OPENROUTER_NO_TOOLS_BODY = JSON.stringify({
  error: {
    message:
      'No endpoints found that support tool use. To learn more about provider routing, visit: https://openrouter.ai/docs/provider-routing',
    code: 404,
  },
})

describe('classifyProviderError', () => {
  it('maps a ProviderTimeoutError to a retryable timeout carrying its detail', () => {
    expect(classifyProviderError(new ProviderTimeoutError('classifier', 300_000))).toEqual({
      error: { tier: 'provider', reason: 'timeout', detail: 'classifier: timeout after 300000ms' },
      retryable: true,
    })
  })

  it('maps 401/403 to a non-retryable auth error', () => {
    expect(classifyProviderError(apiError(401))).toMatchObject({
      error: { tier: 'provider', reason: 'auth' },
      retryable: false,
    })
    expect(classifyProviderError(apiError(403)).retryable).toBe(false)
  })

  it('maps other 4xx to a non-retryable unknown error', () => {
    expect(classifyProviderError(apiError(422))).toMatchObject({
      error: { tier: 'provider', reason: 'unknown' },
      retryable: false,
    })
  })

  it('maps 5xx and undefined status to a retryable network error', () => {
    expect(classifyProviderError(apiError(503)).retryable).toBe(true)
    expect(classifyProviderError(apiError(undefined)).retryable).toBe(true)
  })

  it('treats an unknown thrown value as a retryable unknown error', () => {
    expect(classifyProviderError(new Error('boom'))).toMatchObject({
      error: { tier: 'provider', reason: 'unknown', detail: 'boom' },
      retryable: true,
    })
  })

  // Chromium's fetch failure carries no cause, so the SDK hands it on unwrapped.
  it.each([['Failed to fetch'], ['fetch failed']])(
    'reads a raw "%s" as a retryable network failure',
    (message) => {
      expect(classifyProviderError(new TypeError(message))).toMatchObject({
        error: { tier: 'provider', reason: 'network' },
        retryable: true,
      })
    },
  )

  // expo/fetch, the native transport, rejects with its own Error subclass, never a TypeError.
  it('reads a failure expo/fetch raised as a retryable network failure', () => {
    const error = FetchError.createFromError(new Error('Unable to resolve host "10.0.2.2"'))
    expect(classifyProviderError(error)).toMatchObject({
      error: {
        tier: 'provider',
        reason: 'network',
        detail: 'the provider couldn\'t be reached: Unable to resolve host "10.0.2.2"',
      },
      retryable: true,
    })
  })

  it('keeps a TypeError that is no fetch failure an unknown one, still retried', () => {
    expect(classifyProviderError(new TypeError('x is not a function'))).toMatchObject({
      error: { tier: 'provider', reason: 'unknown' },
      retryable: true,
    })
  })

  it.each([
    ['InvalidPromptError', new InvalidPromptError({ prompt: {}, message: 'no messages' })],
    [
      'InvalidArgumentError',
      new InvalidArgumentError({ parameter: 'temperature', value: -1, message: 'below 0' }),
    ],
    ['InvalidMessageRoleError', new InvalidMessageRoleError({ role: 'robot' })],
    [
      'MessageConversionError',
      new MessageConversionError({ originalMessage: {} as never, message: 'cannot convert' }),
    ],
    ['UnsupportedFunctionalityError', new UnsupportedFunctionalityError({ functionality: 'x' })],
  ])('fails a request the SDK refused to build (%s) without a retry', (_name, error) => {
    expect(classifyProviderError(error)).toMatchObject({
      error: { tier: 'provider', reason: 'unknown' },
      retryable: false,
    })
  })

  it('extracts Retry-After seconds into retryAfterMs', () => {
    const err = new APICallError({
      message: 'rate limited',
      url: 'https://api.test/v1',
      requestBodyValues: {},
      statusCode: 429,
      responseHeaders: { 'retry-after': '2' },
    })
    const out = classifyProviderError(err)
    expect(out.retryable).toBe(true)
    expect(out.retryAfterMs).toBe(2000)
  })

  it('returns undefined retryAfterMs when the header is absent', () => {
    expect(classifyProviderError(apiError(503)).retryAfterMs).toBeUndefined()
  })

  // architecture.md → Recognizing an overflow rejection: the same prompt overflows again.
  it('never retries a recognized overflow, on a 429 or a 5xx too', () => {
    for (const status of [400, 429, 500, 503]) {
      expect(classifyProviderError(rejection(status, LLAMACPP_BODY)).retryable).toBe(false)
    }
    expect(classifyProviderError(rejection(503, errorBody('upstream busy'))).retryable).toBe(true)
  })

  it.each([
    [400, 'unknown'],
    [403, 'auth'],
  ] as const)('attaches a capability hint to a %i whose body names one', (status, reason) => {
    expect(
      classifyProviderError(rejection(status, errorBody('thinking is not supported')), SENT_ALL)
        .error,
    ).toEqual({
      tier: 'provider',
      reason,
      detail: expect.any(String),
      possibleCapabilityMismatch: { capability: 'reasoning', matched: 'thinking' },
      fromOverride: false,
    })
  })

  // generation-pipeline.md → Fatal error categories: fromOverride is set with the hint, not alone.
  it("sets fromOverride beside a hint, and on nothing that isn't one", () => {
    const hinted = rejection(400, errorBody('thinking is not supported'))
    expect(classifyProviderError(hinted, { ...SENT_ALL, fromOverride: true }).error).toMatchObject({
      possibleCapabilityMismatch: { capability: 'reasoning' },
      fromOverride: true,
    })
    expect(classifyProviderError(hinted, SENT_ALL).error).toMatchObject({
      fromOverride: false,
    })
    const unhinted = rejection(400, errorBody('the prompt was malformed'))
    expect(
      classifyProviderError(unhinted, { ...SENT_ALL, fromOverride: true }).error,
    ).not.toHaveProperty('fromOverride')
    expect(classifyProviderError(hinted).error).not.toHaveProperty('fromOverride')
  })

  it('attaches no hint to a 5xx or to a body recognized as an overflow', () => {
    const server = classifyProviderError(
      rejection(500, errorBody('thinking failed upstream')),
      SENT_ALL,
    )
    const overflow = classifyProviderError(
      rejection(400, errorBody('prompt is too long once thinking is included')),
      SENT_ALL,
    )
    expect('possibleCapabilityMismatch' in server.error).toBe(false)
    expect('possibleCapabilityMismatch' in overflow.error).toBe(false)
  })

  // A caller that doesn't say what its request carried, such as the embedder, gets no hint.
  it('attaches no hint for a capability the request did not carry', () => {
    const error = rejection(400, errorBody('thinking is not supported'))
    const uncarried = classifyProviderError(error, {
      ...SENT_ALL,
      carried: { ...CARRIED_ALL, reasoning: false },
    })
    expect('possibleCapabilityMismatch' in uncarried.error).toBe(false)
    expect('possibleCapabilityMismatch' in classifyProviderError(error).error).toBe(false)
    for (const message of ['tools are not supported', 'response_format is not supported']) {
      const named = classifyProviderError(rejection(400, errorBody(message))).error
      expect('possibleCapabilityMismatch' in named).toBe(false)
    }
  })
})

// A status that names its own cause isn't a capability rejection (generation-pipeline.md → Fatal
// error categories); a 403 stays, being what a capability gate sends.
describe('capabilityHintOf, a status with its own cause', () => {
  it.each([401, 429])('gives a %i no hint, whatever its body says', (status) => {
    const error = rejection(status, errorBody('thinking is not supported'))
    expect(capabilityHintOf(error, CARRIED_ALL, undefined)).toBeUndefined()
    expect(classifyProviderError(error, SENT_ALL).error).not.toHaveProperty(
      'possibleCapabilityMismatch',
    )
  })

  it('leaves the reason a 401 and a 429 report', () => {
    const body = errorBody('thinking is not supported')
    expect(classifyProviderError(rejection(401, body), SENT_ALL).error).toMatchObject({
      reason: 'auth',
    })
    expect(classifyProviderError(rejection(429, body), SENT_ALL).error).toMatchObject({
      reason: 'network',
    })
  })
})

describe('streamErrorReason', () => {
  it.each([
    [401, 'auth'],
    [403, 'auth'],
    [429, 'network'],
    [400, 'unknown'],
    [404, 'unknown'],
    [500, 'network'],
  ] as const)('reads a %i as %s, as a structured call does', (status, reason) => {
    expect(streamErrorReason(rejection(status, errorBody('nope')))).toBe(reason)
  })

  it.each([
    ['a dropped connection', new TypeError('terminated')],
    ['an in-stream error string', 'upstream hung up'],
    ['a provider error object', { type: 'overloaded_error', message: 'Overloaded' }],
  ])('reads %s as network: no HTTP status names another cause', (_label, error) => {
    expect(streamErrorReason(error)).toBe('network')
  })
})

describe('describeProviderError', () => {
  // The shape the AI SDK produces when a response handler throws: the envelope
  // names itself, the root cause is one link down (post-to-api.ts).
  function wrapped(cause: Error): APICallError {
    return new APICallError({
      message: 'Failed to process successful response',
      cause,
      statusCode: 200,
      url: 'https://api.test/v1/chat/completions',
      requestBodyValues: {},
    })
  }

  it('names the root cause, not just the envelope', () => {
    const inner = new Error('Empty response body')
    inner.name = 'EmptyResponseBodyError'
    expect(describeProviderError(wrapped(inner))).toBe(
      'Failed to process successful response ← Empty response body',
    )
  })

  it('walks a multi-link chain', () => {
    const root = new Error('invalid json')
    const mid = new Error('type validation failed', { cause: root })
    expect(describeProviderError(wrapped(mid))).toBe(
      'Failed to process successful response ← type validation failed ← invalid json',
    )
  })

  it('names an error by its class only when it has no message', () => {
    expect(describeProviderError(new TypeError('x is undefined'))).toBe('x is undefined')
    const nameless = new Error(' ')
    nameless.name = 'AI_EmptyResponseBodyError'
    expect(describeProviderError(nameless)).toBe('EmptyResponseBodyError')
  })

  it('leaves out a link that an earlier one already says', () => {
    const refused = new Error('connect ECONNREFUSED 127.0.0.1:8080')
    const fetchFailed = new Error('fetch failed', { cause: refused })
    expect(
      describeProviderError(
        new Error('Cannot connect to API: connect ECONNREFUSED 127.0.0.1:8080', {
          cause: fetchFailed,
        }),
      ),
    ).toBe('Cannot connect to API: connect ECONNREFUSED 127.0.0.1:8080 ← fetch failed')
  })

  it('terminates on a cyclic cause chain', () => {
    const a = new Error('a')
    const b = new Error('b')
    ;(a as { cause?: unknown }).cause = b
    ;(b as { cause?: unknown }).cause = a
    expect(describeProviderError(a)).toBe('a ← b')
  })

  it('handles non-Error throwables', () => {
    expect(describeProviderError('boom')).toBe('boom')
    expect(describeProviderError(undefined)).toBe('')
  })

  it('labels a throwable that cannot be coerced to a string', () => {
    expect(describeProviderError(Object.create(null))).toBe('[uncoercible value]')
  })

  it("gives a plain object's message, or its JSON when it has none", () => {
    expect(describeProviderError({ type: 'overloaded_error', message: 'Overloaded' })).toBe(
      'Overloaded',
    )
    expect(describeProviderError({ type: 'overloaded_error' })).toBe('{"type":"overloaded_error"}')
  })

  it('keeps a circular object coercion-safe', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(describeProviderError(circular)).toBe('[uncoercible value]')
  })

  // What the SDK throws for a reply in a shape its schema doesn't know.
  function unknownShape(value: unknown): TypeValidationError {
    const { error } = z.object({ choices: z.array(z.string()) }).safeParse(value)
    return new TypeValidationError({ value, cause: error })
  }

  it("gives a provider's own message from a reply in a shape the SDK doesn't know", () => {
    expect(describeProviderError(unknownShape({ error: 'slot unavailable' }))).toBe(
      'slot unavailable',
    )
    expect(
      describeProviderError(wrapped(unknownShape({ error: { message: 'model not loaded' } }))),
    ).toBe('Failed to process successful response ← model not loaded')
  })

  // A router reached through an OpenAI-compatible provider: its message alone is generic.
  it("gives the upstream provider's words from a router's error inside a 200", () => {
    const error = { message: 'Provider returned error', code: 429 }
    const raw = 'rate-limited upstream'
    expect(describeProviderError(unknownShape({ error: { ...error, metadata: { raw } } }))).toBe(
      raw,
    )
    expect(
      describeProviderError(
        unknownShape({ error: { ...error, metadata: { raw: `{"error":{"message":"${raw}"}}` } } }),
      ),
    ).toBe(raw)
  })

  it('quotes such a reply that holds no message, with the fields it missed', () => {
    const missed = 'choices: expected array, received undefined'
    expect(describeProviderError(unknownShape({ hello: 'world' }))).toBe(
      `{"hello":"world"} ← ${missed}`,
    )
    expect(describeProviderError(unknownShape({}))).toBe(`Type validation failed ← ${missed}`)
  })

  // provider-utils' handleFetchError, for a fetch that failed with a cause.
  function notConnected(transport: string): APICallError {
    return new APICallError({
      message: `Cannot connect to API: ${transport}`,
      cause: new Error(transport),
      url: 'https://api.test/v1',
      requestBodyValues: {},
      isRetryable: true,
    })
  }

  it.each<[name: string, error: unknown, transport: string]>([
    ["Chromium's", new TypeError('Failed to fetch'), 'Failed to fetch'],
    [
      "expo/fetch's",
      FetchError.createFromError(new Error('Failed to connect to /10.0.2.2:4321')),
      'Failed to connect to /10.0.2.2:4321',
    ],
    [
      "the SDK's",
      notConnected('connect ECONNREFUSED 10.0.0.9:80'),
      'connect ECONNREFUSED 10.0.0.9:80',
    ],
    [
      'a connect timeout',
      notConnected('connect ETIMEDOUT 10.0.0.9:80'),
      'connect ETIMEDOUT 10.0.0.9:80',
    ],
    [
      "an embed call's, retried",
      new RetryError({
        message: 'Failed after 2 attempts. Last error: AI_APICallError: Cannot connect to API',
        reason: 'maxRetriesExceeded',
        errors: [notConnected('read ECONNRESET'), notConnected('connect ECONNREFUSED 10.0.0.9:80')],
      }),
      'connect ECONNREFUSED 10.0.0.9:80',
    ],
  ])('says that no answer came, the same for each transport: %s', (_name, error, transport) => {
    expect(describeProviderError(error)).toBe(`the provider couldn't be reached: ${transport}`)
  })

  it('says so alone when the transport gave no text', () => {
    expect(describeProviderError(new FetchError(''))).toBe("the provider couldn't be reached")
  })

  it.each<[name: string, error: unknown, detail: string]>([
    [
      'an abort before the request',
      new FetchError('The operation was aborted.'),
      'fetch failed: The operation was aborted.',
    ],
    // As Android and OkHttp are known to word them; not seen on a device.
    ...[
      'java.io.IOException: Canceled',
      'java.net.SocketException: Software caused connection abort',
      'java.net.SocketException: Socket closed',
      'java.net.SocketException: Broken pipe',
      'okhttp3.internal.http2.StreamResetException: stream was reset: INTERNAL_ERROR',
      'okhttp3.internal.http2.ConnectionShutdownException',
    ].map((text): [string, unknown, string] => [
      text,
      FetchError.createFromError(new Error(text)),
      `fetch failed: ${text}`,
    ]),
    [
      "Node's closed socket",
      notConnected('other side closed'),
      'Cannot connect to API: other side closed',
    ],
    [
      'an abort under way',
      FetchError.createFromError(new Error('Fetch request has been canceled')),
      'fetch failed: Fetch request has been canceled',
    ],
    [
      'a wait for the answer that ran out',
      notConnected('Headers Timeout Error'),
      'Cannot connect to API: Headers Timeout Error',
    ],
    [
      'a connection that broke off, in Node',
      notConnected('read ECONNRESET'),
      'Cannot connect to API: read ECONNRESET',
    ],
    [
      'a connection that broke off, on Android',
      FetchError.createFromError(new Error('java.net.SocketException: Connection reset')),
      'fetch failed: java.net.SocketException: Connection reset',
    ],
    [
      'an answer that broke off, on Android',
      FetchError.createFromError(new Error('java.io.IOException: unexpected end of stream')),
      'fetch failed: java.io.IOException: unexpected end of stream',
    ],
    [
      "the call's own timeout",
      new ProviderTimeoutError('narrative', 50),
      'narrative: timeout after 50ms',
    ],
    [
      'a 503 in the same words',
      rejection(503, errorBody('Failed to fetch'), ''),
      'Failed to fetch',
    ],
    [
      'a 503 from a proxy that lost its server',
      rejection(
        503,
        errorBody('Cannot connect to API: upstream is down'),
        'Cannot connect to API: upstream is down',
      ),
      'Cannot connect to API: upstream is down',
    ],
    [
      'a 503 whose body broke off',
      new APICallError({
        message: 'Failed to process error response',
        cause: new TypeError('Failed to fetch'),
        url: 'https://api.test/v1',
        requestBodyValues: {},
        statusCode: 503,
      }),
      'Failed to process error response ← Failed to fetch',
    ],
  ])('never says so of %s', (_name, error, detail) => {
    expect(describeProviderError(error)).toBe(detail)
  })

  it("gives the last attempt's words for an embed call the SDK retried", () => {
    const busy = rejection(503, 'overloaded, retry in 20 s', '')
    expect(
      describeProviderError(
        new RetryError({
          message: 'Failed after 3 attempts. Last error: AI_APICallError',
          reason: 'maxRetriesExceeded',
          errors: [busy, busy],
        }),
      ),
    ).toBe('overloaded, retry in 20 s')
  })

  const PAGE = '<html>\n<head><title>502 Bad Gateway</title></head></html>'

  it.each<[name: string, text: string, quoted: string]>([
    ['a login page', PAGE, 'JSON parsing failed'],
    ['a long text', 'busy '.repeat(200), `JSON parsing failed: ${'busy '.repeat(100)}…`],
    ['a short one', 'model loading', 'JSON parsing failed: model loading'],
    ['none at all', '', 'the reply was empty'],
  ])('quotes an unreadable 200 as it quotes a refusal: %s', (_name, text, quoted) => {
    expect(describeProviderError(unreadable(text))).toBe(`Invalid JSON response ← ${quoted}`)
  })

  it("classifies an embed call's retries by their last failure", () => {
    const retried = (last: unknown) =>
      classifyProviderError(
        new RetryError({
          message: 'Failed after 2 attempts.',
          reason: 'errorNotRetryable',
          errors: [rejection(503, 'busy', ''), last],
        }),
      ).error.reason
    expect(retried(rejection(401, errorBody('bad key'), ''))).toBe('auth')
    expect(retried(rejection(503, 'busy', ''))).toBe('network')
  })

  // Over HTTP/2 a response has no status text, so the SDK's message for a body it can't read is ''.
  it.each<[name: string, status: number, body: string, statusText: string, detail: string]>([
    ["OpenAI's shape", 400, errorBody('bad temperature'), 'Bad Request', 'bad temperature'],
    ["TGI's error string", 422, '{"error":"top_p must be < 1.0"}', '', 'top_p must be < 1.0'],
    ['plain text', 503, 'overloaded, retry in 20 s\n', 'Busy', 'overloaded, retry in 20 s'],
    ['a JSON string', 500, '"overloaded"', '', 'overloaded'],
    [
      'a status name beside the message',
      400,
      '{"error":"Bad Request","message":"the model is not loaded"}',
      '',
      'the model is not loaded',
    ],
    ['JSON with no message', 404, '{\n  "detail": "Not Found"\n}', '', '{"detail":"Not Found"}'],
    ['JSON that says nothing', 500, '{}', 'Internal Server Error', 'Internal Server Error'],
    ['a null', 500, 'null', '', 'HTTP 500'],
    ['a page', 502, PAGE, 'Bad Gateway', 'Bad Gateway'],
    ['a page over HTTP/2', 502, PAGE, '', 'HTTP 502'],
    ['no body over HTTP/2', 401, '', '', 'HTTP 401'],
  ])("gives a rejection its provider's own words: %s", (_name, status, body, text, detail) => {
    expect(describeProviderError(rejection(status, body, text))).toBe(detail)
  })

  it.each<[name: string, raw: unknown, detail: string]>([
    ['its message', errorBody('no such lora'), '[OpenAI] no such lora'],
    ['its text', 'no such lora', '[OpenAI] no such lora'],
    ['an object with no message', { detail: 'no such lora' }, '[OpenAI] {"detail":"no such lora"}'],
    ['a page', PAGE, '[OpenAI] Provider returned error'],
  ])("names the provider behind a router's rejection, with %s", (_name, raw, detail) => {
    expect(describeProviderError(rejection(400, openRouterBody(raw)))).toBe(detail)
  })

  it('cuts a long body by code point', () => {
    expect(describeProviderError(rejection(500, '𠮷'.repeat(501)))).toBe(`${'𠮷'.repeat(500)}…`)
    expect(describeProviderError(rejection(500, '𠮷'.repeat(500)))).toBe('𠮷'.repeat(500))
  })

  // A 2xx body is the model's own reply, not an error's text.
  it('quotes no body of a reply the SDK could not read', () => {
    expect(describeProviderError(rejection(200, 'The gate swings open.', 'Invalid JSON'))).toBe(
      'Invalid JSON',
    )
  })
})

// observability.md → Privacy.
describe('a provider error that quotes a registered key', () => {
  const KEY = 'sk-made-up-4f9a2c7e1b'

  beforeEach(() => {
    __resetHttpCallKnownSecrets()
    registerProviderSecrets({ apiKey: KEY })
  })
  afterEach(() => __resetHttpCallKnownSecrets())

  it('hides the key in every link of the cause chain', () => {
    const root = new Error(`gateway refused token ${KEY}`)
    const mid = new Error('upstream failed', { cause: root })
    expect(describeProviderError(new Error(`Bad key ${KEY}`, { cause: mid }))).toBe(
      'Bad key *** ← upstream failed ← gateway refused token ***',
    )
  })

  it("hides the key in a plain object's text and in a URL's query", () => {
    expect(describeProviderError({ type: 'auth_error', message: `no such key: ${KEY}` })).toBe(
      'no such key: ***',
    )
    expect(describeProviderError({ type: 'auth_error', key: KEY })).toBe(
      '{"type":"auth_error","key":"***"}',
    )
    expect(describeProviderError(new Error(`GET https://api.test/v1?key=${KEY} failed`))).toBe(
      'GET https://api.test/v1?key=*** failed',
    )
  })

  it.each([
    'The model `llama-3` was not found.\n  See https://api.test/v1/models?after=%7Bx%7D&n=2#top, then retry. ',
    'Clé refusée “sk-made-up-…” 🔑\t(HTTP 401)',
  ])('leaves a message without the key as it came: %j', (message) => {
    expect(describeProviderError(new Error(message))).toBe(message)
    expect(
      recognizeOverflow(rejection(400, errorBody(`prompt is too long: ${message}`))),
    ).toStrictEqual({ detail: `prompt is too long: ${message}` })
  })

  // Cut first, the head of the key would stay: no secret matches half of itself.
  it('hides a key that the cut of a long body would halve', () => {
    const body = `${'x'.repeat(490)} ${KEY} ${'y'.repeat(100)}`
    expect(describeProviderError(rejection(401, body))).toBe(`${'x'.repeat(490)} *** yyyyy…`)
    expect(describeProviderError(rejection(401, openRouterBody(body)))).toBe(
      `[OpenAI] ${'x'.repeat(490)} *** yyyyy…`,
    )
    const value = { note: `${'x'.repeat(481)} ${KEY} ${'y'.repeat(100)}` }
    expect(
      describeProviderError(new TypeValidationError({ value, cause: new Error('no choices') })),
    ).toBe(`{"note":"${'x'.repeat(481)} *** yyyyy… ← no choices`)
  })

  it('hides a key whose slashes the body escapes', () => {
    registerProviderSecrets({ apiKey: 'sk-made/up/4f9a2c7e1b' })
    const body = String.raw`{"detail":"bad key sk-made\/up\/4f9a2c7e1b"}`
    expect(describeProviderError(rejection(401, body))).toBe('{"detail":"bad key ***"}')
    expect(describeProviderError(rejection(401, openRouterBody(body)))).toBe(
      '[OpenAI] {"detail":"bad key ***"}',
    )
  })

  it.each<[name: string, secret: string, body: string, detail: string]>([
    [
      'quotes in a header value',
      'Digest username="bob", secret="hunter2hunter2"',
      JSON.stringify({ detail: 'bad header Digest username="bob", secret="hunter2hunter2"' }),
      '{"detail":"bad header ***"}',
    ],
    [
      'a backslash in one',
      'DOMAIN\\nick:longpassword12345',
      JSON.stringify({ detail: 'no such user DOMAIN\\nick:longpassword12345' }),
      '{"detail":"no such user ***"}',
    ],
    [
      'JSON quoted inside JSON',
      'sk-made/up/4f9a2c7e1b',
      JSON.stringify({ detail: String.raw`{"error":"bad key sk-made\/up\/4f9a2c7e1b"}` }),
      String.raw`{"detail":"{\"error\":\"bad key ***\"}"}`,
    ],
    [
      'an event-stream frame',
      'sk-made/up/4f9a2c7e1b',
      String.raw`data: {"error":"bad key sk-made\/up\/4f9a2c7e1b"}`,
      'data: {"error":"bad key ***"}',
    ],
  ])('hides a secret behind the escapes of %s', (_name, secret, body, detail) => {
    registerProviderSecrets({ apiKey: secret })
    expect(describeProviderError(rejection(401, body))).toBe(detail)
  })

  it('hides the whole of a key that begins with another, escaped', () => {
    registerProviderSecrets({ apiKey: 'sk-made-up' })
    registerProviderSecrets({ apiKey: 'sk-made-up/4f9a2c7e1b' })
    const body = String.raw`data: {"error":"bad key sk-made-up\/4f9a2c7e1b"}`
    expect(describeProviderError(rejection(401, body))).toBe('data: {"error":"bad key ***"}')
  })

  // V8 quotes the head of the text in its own message: ten characters of the key.
  it('shows no head of a key that opens an unreadable 200', () => {
    expect(describeProviderError(unreadable(`${KEY} is no key`))).toBe(
      'Invalid JSON response ← JSON parsing failed: *** is no key',
    )
  })

  it('leaves the escapes of a text with no secret in it', () => {
    const body = String.raw`{"detail":"no file C:\\models\\new.gguf, \"new\" is none"}`
    expect(describeProviderError(rejection(404, body))).toBe(body)
  })

  it("hides the key in an overflow's quoted message", () => {
    const message = `Key ${KEY}: maximum context length is 8192 tokens`
    expect(recognizeOverflow(rejection(400, errorBody(message)))).toEqual({
      detail: 'Key ***: maximum context length is 8192 tokens',
    })
  })

  it('reads the raw error for what kind of failure it is', () => {
    // A key that spells a keyword: read after redaction, neither would be recognized.
    registerProviderSecrets({ apiKey: 'context window' })
    registerProviderSecrets({ apiKey: 'response_format' })
    expect(recognizeOverflow(rejection(400, errorBody('over the context window')))).toEqual({
      detail: 'over the ***',
    })
    expect(
      classifyProviderError(rejection(400, errorBody('response_format is not supported')), SENT_ALL)
        .error.possibleCapabilityMismatch,
    ).toEqual({ matched: 'response_format', capability: 'structuredOutput' })
  })
})

// architecture.md → Recognizing an overflow rejection.
describe('recognizeOverflow', () => {
  it.each([
    [
      "llama.cpp's",
      LLAMACPP_BODY,
      'request (71834 tokens) exceeds the available context size (65536 tokens), try increasing it',
    ],
    [
      "OpenAI's",
      OPENAI_BODY,
      "This model's maximum context length is 128000 tokens. However, your messages resulted in 130000 tokens.",
    ],
    ["Anthropic's", ANTHROPIC_BODY, 'prompt is too long: 210000 tokens > 200000 maximum'],
  ])('recognizes %s overflow body and quotes its message', (_label, body, detail) => {
    expect(recognizeOverflow(rejection(400, body))).toEqual({ detail })
  })

  // Each message holds no keyword, so only the code lookup can recognize it.
  it.each([
    ['error.type', { error: { message: 'request rejected', type: 'exceed_context_size_error' } }],
    [
      'error.code',
      {
        error: {
          message: 'request rejected',
          type: 'invalid_request_error',
          code: 'context_length_exceeded',
        },
      },
    ],
    [
      'a top-level code',
      { object: 'error', message: 'request rejected', code: 'context_length_exceeded' },
    ],
  ])('recognizes an overflow code in %s', (_label, body) => {
    expect(recognizeOverflow(rejection(400, JSON.stringify(body)))).toEqual({
      detail: 'request rejected',
    })
  })

  it.each([
    ['maximum context length', 'This model has a Maximum Context Length of 4096 tokens'],
    ['context size', 'the request exceeds the available Context Size'],
    ['context window', "Input exceeds the model's Context Window"],
    ['prompt is too long', 'Prompt is too long: 9000 tokens'],
    [
      'input token count',
      'The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).',
    ],
    [
      'max_new_tokens must be',
      'Input validation error: `inputs` tokens + `max_new_tokens` must be <= 4096. Given: 4000 `inputs` tokens and 500 `max_new_tokens`',
    ],
  ])('recognizes the keyword %s, in any case', (_keyword, message) => {
    expect(recognizeOverflow(rejection(400, errorBody(message)))).toEqual({ detail: message })
  })

  it('recognizes an overflow on a 5xx', () => {
    expect(recognizeOverflow(rejection(500, LLAMACPP_BODY))).not.toBeNull()
  })

  it("quotes TGI's error string", () => {
    const message =
      'Input validation error: `inputs` tokens + `max_new_tokens` must be <= 4096. Given: 4000 `inputs` tokens and 500 `max_new_tokens`'
    const body = JSON.stringify({ error: message, error_type: 'validation' })
    expect(recognizeOverflow(rejection(422, body))).toEqual({ detail: message })
  })

  it("quotes vLLM's top-level message", () => {
    const message =
      "This model's maximum context length is 4096 tokens. However, you requested 5000 tokens."
    const body = JSON.stringify({ object: 'error', message, type: 'BadRequestError', code: 400 })
    expect(recognizeOverflow(rejection(400, body))).toEqual({ detail: message })
  })

  // A recognized code with a blank message must quote the raw body, never nothing.
  it.each(['', '   '])('quotes the raw body when the provider message is %j', (message) => {
    const body = JSON.stringify({ error: { message, code: 'context_length_exceeded' } })
    expect(recognizeOverflow(rejection(400, body))).toEqual({ detail: body })
  })

  it.each(['', '   '])(
    'falls through a blank error string to the top-level message (%j)',
    (error) => {
      const body = JSON.stringify({ error, message: 'prompt is too long' })
      expect(recognizeOverflow(rejection(400, body))).toEqual({ detail: 'prompt is too long' })
    },
  )

  // The SDK's message for a body it couldn't parse is the status text, which says nothing.
  it('quotes a body that is not JSON, not the status text', () => {
    expect(recognizeOverflow(rejection(400, 'Prompt is too long for this model.\n'))).toEqual({
      detail: 'Prompt is too long for this model.',
    })
  })

  it('reads the parsed data when the error carries no body', () => {
    const error = new APICallError({
      message: 'request rejected',
      url: 'https://api.test/v1/chat/completions',
      requestBodyValues: {},
      statusCode: 400,
      data: { error: { message: 'request rejected', code: 'context_length_exceeded' } },
    })
    expect(recognizeOverflow(error)).toEqual({ detail: 'request rejected' })
  })

  it("searches and quotes the error's own message when there is no body", () => {
    const error = rejection(400, undefined, 'prompt is too long: 9000 tokens')
    expect(recognizeOverflow(error)).toEqual({ detail: 'prompt is too long: 9000 tokens' })
  })

  // The search reads the whole body; the quoted detail is still the message first.
  it('finds a keyword outside the message and quotes the message', () => {
    const body = JSON.stringify({
      error: {
        message: 'Invalid request',
        details: "This model's maximum context length is 8192 tokens. However, you requested 9000.",
      },
    })
    expect(recognizeOverflow(rejection(400, body))).toEqual({ detail: 'Invalid request' })
  })

  it("quotes OpenRouter's upstream text, not its envelope message", () => {
    const raw = "This model's maximum context length is 8192 tokens. However, you requested 9000."
    expect(recognizeOverflow(rejection(400, openRouterBody(raw)))).toEqual({ detail: raw })
  })

  it("trims OpenRouter's upstream text", () => {
    expect(
      recognizeOverflow(rejection(400, openRouterBody('  Prompt is too long: 9000 tokens\n'))),
    ).toEqual({ detail: 'Prompt is too long: 9000 tokens' })
  })

  it.each([
    [
      "OpenAI's error.message",
      OPENAI_BODY,
      "This model's maximum context length is 128000 tokens. However, your messages resulted in 130000 tokens.",
    ],
    [
      "TGI's error string",
      JSON.stringify({ error: 'Input validation error: max_new_tokens must be <= 4096' }),
      'Input validation error: max_new_tokens must be <= 4096',
    ],
    [
      "vLLM's top-level message",
      JSON.stringify({ object: 'error', message: 'maximum context length is 4096 tokens' }),
      'maximum context length is 4096 tokens',
    ],
  ])('quotes %s from an upstream body OpenRouter passes as JSON text', (_label, raw, detail) => {
    expect(recognizeOverflow(rejection(400, openRouterBody(raw)))).toEqual({ detail })
  })

  it('quotes the message of an upstream body OpenRouter passes as an object', () => {
    const raw = { error: { message: 'prompt is too long: 210000 tokens > 200000 maximum' } }
    expect(recognizeOverflow(rejection(400, openRouterBody(raw)))).toEqual({
      detail: 'prompt is too long: 210000 tokens > 200000 maximum',
    })
  })

  it('quotes upstream JSON text that holds no message as it stands', () => {
    const raw = ' {"detail":"Input exceeds the context window"} '
    expect(recognizeOverflow(rejection(400, openRouterBody(raw)))).toEqual({
      detail: '{"detail":"Input exceeds the context window"}',
    })
  })

  it('quotes the JSON of an upstream object that holds no message', () => {
    const raw = { detail: 'Input exceeds the context window' }
    expect(recognizeOverflow(rejection(400, openRouterBody(raw)))).toEqual({
      detail: '{"detail":"Input exceeds the context window"}',
    })
  })

  it.each(['', '   '])("falls back to the envelope's message for upstream text %j", (raw) => {
    const message = "This endpoint's maximum context length is 8192 tokens."
    expect(recognizeOverflow(rejection(400, openRouterBody(raw, message)))).toEqual({
      detail: message,
    })
  })

  it('does not recognize a 400 that names no overflow', () => {
    expect(recognizeOverflow(rejection(400, errorBody('temperature must be at most 2')))).toBeNull()
  })

  it('does not recognize anything but an APICallError', () => {
    expect(recognizeOverflow(new Error('maximum context length exceeded'))).toBeNull()
  })

  it('does not recognize an APICallError without a status', () => {
    expect(recognizeOverflow(rejection(undefined, undefined, 'maximum context length'))).toBeNull()
  })

  // A 2xx APICallError is a reply the SDK couldn't read; its body is the model's own text.
  it('does not recognize a successful response the SDK failed to read', () => {
    const body = '{"choices":[{"message":{"content":"The ship\'s context window flickered"'
    expect(recognizeOverflow(rejection(200, body, 'Invalid JSON response'))).toBeNull()
  })
})

// generation-pipeline.md → Fatal error categories: provider.possibleCapabilityMismatch.
describe('capabilityHintOf', () => {
  it.each([
    ['response_format is not supported by this model', 'structuredOutput', 'response_format'],
    ['json_schema is not supported by this model', 'structuredOutput', 'json_schema'],
    ['budget_tokens must be at least 1024', 'reasoning', 'budget_tokens'],
    ['thinking is not enabled for this model', 'reasoning', 'thinking'],
    ['reasoning_effort is not supported', 'reasoning', 'reasoning'],
    ['output_config.effort: Input should be one of low, medium, high', 'reasoning', 'effort'],
    ['tool_choice is not supported by this model', 'toolCalling', 'tool_choice'],
    ['auto tool choice is not enabled', 'toolCalling', 'tool choice'],
    ['tools are not supported by this model', 'toolCalling', 'tools'],
    ['no endpoints support tool use', 'toolCalling', 'tool use'],
  ] as const)('reads %j as a %s hint', (message, capability, matched) => {
    expect(capabilityHintOf(rejection(400, errorBody(message)), CARRIED_ALL, undefined)).toEqual({
      capability,
      matched,
    })
  })

  it('takes the first keyword in its order: a parameter name before a generic word', () => {
    expect(
      capabilityHintOf(
        rejection(400, errorBody('json_schema not supported for reasoning models')),
        CARRIED_ALL,
        undefined,
      ),
    ).toEqual({ capability: 'structuredOutput', matched: 'json_schema' })
    expect(
      capabilityHintOf(
        rejection(
          400,
          errorBody('thinking.budget_tokens: Input should be greater than or equal to 1024'),
        ),
        CARRIED_ALL,
        undefined,
      ),
    ).toEqual({ capability: 'reasoning', matched: 'budget_tokens' })
  })

  // budget_tokens is a parameter name, so it goes first; then the tool words, then the generic ones.
  it('reads the tool-calling words after budget_tokens and before thinking and reasoning', () => {
    const hintOf = (message: string, carried: CarriedCapabilities = CARRIED_ALL) =>
      capabilityHintOf(rejection(400, errorBody(message)), carried, undefined)

    expect(hintOf('tools are not supported for reasoning models')).toEqual({
      capability: 'toolCalling',
      matched: 'tools',
    })
    expect(
      hintOf('tools are not supported for reasoning models', { ...CARRIED_NONE, reasoning: true }),
    ).toEqual({
      capability: 'reasoning',
      matched: 'reasoning',
    })
    expect(hintOf('tools cannot be used with thinking')).toEqual({
      capability: 'toolCalling',
      matched: 'tools',
    })
    expect(hintOf('budget_tokens is not supported with tools')).toEqual({
      capability: 'reasoning',
      matched: 'budget_tokens',
    })
    expect(hintOf('tool_choice requires tools')).toEqual({
      capability: 'toolCalling',
      matched: 'tool_choice',
    })
    expect(hintOf('auto tool choice requires tools')).toEqual({
      capability: 'toolCalling',
      matched: 'tool choice',
    })
    expect(hintOf('tools are not supported for tool use')).toEqual({
      capability: 'toolCalling',
      matched: 'tools',
    })
  })

  // effort comes last: reasoning_effort names the generic word first, and a tool word still wins.
  it('reads effort after every other word', () => {
    const hintOf = (message: string) =>
      capabilityHintOf(rejection(400, errorBody(message)), CARRIED_ALL, undefined)

    expect(hintOf('reasoning_effort is not supported')).toEqual({
      capability: 'reasoning',
      matched: 'reasoning',
    })
    expect(hintOf('effort is not supported with tools')).toEqual({
      capability: 'toolCalling',
      matched: 'tools',
    })
    expect(hintOf('effort: expected one of low, medium, high')).toEqual({
      capability: 'reasoning',
      matched: 'effort',
    })
  })

  it.each([
    ['vLLM', 400, VLLM_TOOL_CHOICE_BODY, 'tool choice'],
    ['OpenRouter', 404, OPENROUTER_NO_TOOLS_BODY, 'tool use'],
  ] as const)(
    "reads %s's refusal of a tool list only when the request carried one",
    (_server, status, body, matched) => {
      const error = rejection(status, body)
      expect(capabilityHintOf(error, { ...CARRIED_NONE, toolCalling: true }, undefined)).toEqual({
        capability: 'toolCalling',
        matched,
      })
      expect(
        capabilityHintOf(error, { ...CARRIED_ALL, toolCalling: false }, undefined),
      ).toBeUndefined()
    },
  )

  it("keeps the hint on OpenRouter's 404, an unknown failure it doesn't retry", () => {
    const result = classifyProviderError(rejection(404, OPENROUTER_NO_TOOLS_BODY), {
      ...SENT_ALL,
      carried: { ...CARRIED_NONE, toolCalling: true },
    })
    expect(result.retryable).toBe(false)
    expect(result.error).toMatchObject({
      tier: 'provider',
      reason: 'unknown',
      possibleCapabilityMismatch: { capability: 'toolCalling', matched: 'tool use' },
    })
  })

  it('matches in any case', () => {
    expect(
      capabilityHintOf(
        rejection(400, errorBody('THINKING is not supported')),
        CARRIED_ALL,
        undefined,
      ),
    ).toEqual({
      capability: 'reasoning',
      matched: 'thinking',
    })
  })

  it('reads every 4xx and nothing outside it', () => {
    const body = errorBody('thinking is not supported')
    expect(capabilityHintOf(rejection(499, body), CARRIED_ALL, undefined)).toEqual({
      capability: 'reasoning',
      matched: 'thinking',
    })
    expect(capabilityHintOf(rejection(500, body), CARRIED_ALL, undefined)).toBeUndefined()
    expect(capabilityHintOf(rejection(399, body), CARRIED_ALL, undefined)).toBeUndefined()
  })

  it('finds a keyword outside the message, such as the offending param', () => {
    const body = JSON.stringify({
      error: {
        message: 'Invalid parameter.',
        type: 'invalid_request_error',
        param: 'response_format',
      },
    })
    expect(capabilityHintOf(rejection(400, body), CARRIED_ALL, undefined)).toEqual({
      capability: 'structuredOutput',
      matched: 'response_format',
    })
  })

  it('gives no hint for a body recognized as an overflow', () => {
    const body = errorBody('prompt is too long once thinking is included')
    expect(capabilityHintOf(rejection(400, body), CARRIED_ALL, undefined)).toBeUndefined()
  })

  it('gives no hint for anything but an APICallError', () => {
    expect(
      capabilityHintOf(new Error('thinking is not supported'), CARRIED_ALL, undefined),
    ).toBeUndefined()
  })

  it('hands out a fresh hint each time, never the keyword table row', () => {
    const error = rejection(400, errorBody('thinking is not supported'))
    expect(capabilityHintOf(error, CARRIED_ALL, undefined)).not.toBe(
      capabilityHintOf(error, CARRIED_ALL, undefined),
    )
  })

  it.each([
    ['thinking is not supported', { capability: 'reasoning', matched: 'thinking' }],
    [
      'response_format is not supported',
      { capability: 'structuredOutput', matched: 'response_format' },
    ],
    ['tools are not supported', { capability: 'toolCalling', matched: 'tools' }],
  ] as const)('names %j only when the request carried its capability', (message, hint) => {
    const error = rejection(400, errorBody(message))
    const carried = { ...CARRIED_NONE, [hint.capability]: true }
    const others = { ...CARRIED_ALL, [hint.capability]: false }
    expect(capabilityHintOf(error, carried, undefined)).toEqual(hint)
    expect(capabilityHintOf(error, others, undefined)).toBeUndefined()
  })

  describe('with the call own model id', () => {
    const MODEL = 'Qwen3-30B-A3B-Thinking-2507'
    const notFound = rejection(400, errorBody(`model '${MODEL}' not found`))

    it('gives no hint for a keyword found only inside the model id', () => {
      expect(capabilityHintOf(notFound, CARRIED_ALL, MODEL)).toBeUndefined()
      expect(capabilityHintOf(notFound, CARRIED_ALL, MODEL.toUpperCase())).toBeUndefined()
      expect(
        classifyProviderError(notFound, { ...SENT_ALL, modelId: MODEL }).error,
      ).not.toHaveProperty('possibleCapabilityMismatch')
    })

    it('still hints at a keyword the error names beside the model id', () => {
      const error = rejection(400, errorBody(`model '${MODEL}' does not support reasoning_effort`))
      expect(capabilityHintOf(error, CARRIED_ALL, MODEL)).toEqual({
        capability: 'reasoning',
        matched: 'reasoning',
      })
    })

    it.each([
      ['bare in a sentence', `The model ${MODEL} was not found`],
      ['at the start', `${MODEL} not found`],
      ['at the end', `not found: ${MODEL}`],
      ['between commas', `unknown models a,${MODEL},b`],
      ['in double quotes', `model "${MODEL}" not found`],
      ['before a sentence period', `no such model ${MODEL}.`],
      ['before a colon', `${MODEL}: model not found`],
      ['after a namespace', `model org/${MODEL} not found`],
    ])('cuts the model id %s', (_where, message) => {
      expect(
        capabilityHintOf(rejection(400, errorBody(message)), CARRIED_ALL, MODEL),
      ).toBeUndefined()
    })

    // The catalog strips Google's `models/` prefix, so the call's id is the bare one.
    it("cuts the id from Google's models/ resource name", () => {
      const id = 'gemini-2.0-flash-thinking-exp-01-21'
      const body = JSON.stringify({
        error: {
          code: 404,
          message: `models/${id} is not found for API version v1beta, or is not supported for generateContent.`,
          status: 'NOT_FOUND',
        },
      })
      const carried = { ...CARRIED_NONE, reasoning: true }
      expect(capabilityHintOf(rejection(404, body), carried, id)).toBeUndefined()
    })

    it.each([
      [
        'a .NET \\u0027 quote',
        'qwen-thinking',
        String.raw`{"error":"model \u0027qwen-thinking\u0027 not found"}`,
      ],
      [
        'a PHP \\/ slash',
        'org/qwen-thinking',
        String.raw`{"error":{"message":"model org\/qwen-thinking not found"}}`,
      ],
      [
        'an escaped line break',
        'qwen-thinking',
        String.raw`{"error":"no such model:\nqwen-thinking"}`,
      ],
    ])('cuts an id the body writes beside %s', (_escape, id, body) => {
      expect(capabilityHintOf(rejection(400, body), CARRIED_ALL, id)).toBeUndefined()
    })

    it('cuts an id with a namespace and a tag', () => {
      const id = 'qwen/qwen3.6-35b-a3b:thinking'
      const error = rejection(400, errorBody(`model '${id}' not found`))
      expect(capabilityHintOf(error, CARRIED_ALL, id)).toBeUndefined()
    })

    it('keeps a short id from cutting the keyword that contains it', () => {
      const error = rejection(400, errorBody('thinking is not supported'))
      expect(capabilityHintOf(error, CARRIED_ALL, 'think')).toEqual({
        capability: 'reasoning',
        matched: 'thinking',
      })
    })

    it.each([
      ['a hyphenated suffix', `${MODEL}-v2`],
      ['a dotted suffix', `${MODEL}.1`],
      ['a tag', `${MODEL}:free`],
    ])('does not cut an id that is only the start of a longer one, with %s', (_how, longer) => {
      const error = rejection(400, errorBody(`model ${longer} not found`))
      expect(capabilityHintOf(error, CARRIED_ALL, MODEL)).toEqual({
        capability: 'reasoning',
        matched: 'thinking',
      })
    })

    it.each([
      ['a hyphenated prefix', `big-${MODEL}`],
      ['a dotted prefix', `v1.${MODEL}`],
    ])('does not cut an id that is only the end of a longer one, with %s', (_how, longer) => {
      const error = rejection(400, errorBody(`model ${longer} not found`))
      expect(capabilityHintOf(error, CARRIED_ALL, MODEL)).toEqual({
        capability: 'reasoning',
        matched: 'thinking',
      })
    })

    // LiteLLM's not-found names the id twice.
    it('cuts the id each time the error names it', () => {
      const message = `Invalid model name passed in model=${MODEL}. Received Model Group=${MODEL}`
      expect(
        capabilityHintOf(rejection(400, errorBody(message)), CARRIED_ALL, MODEL),
      ).toBeUndefined()
    })

    it('hints on the keyword of a model id the error does not name', () => {
      expect(capabilityHintOf(notFound, CARRIED_ALL, 'other-model')).toEqual({
        capability: 'reasoning',
        matched: 'thinking',
      })
    })

    it('searches the whole text when the model id is undefined', () => {
      expect(capabilityHintOf(notFound, CARRIED_ALL, undefined)).toEqual({
        capability: 'reasoning',
        matched: 'thinking',
      })
    })
  })

  it('skips the keywords of a capability the request did not carry', () => {
    const error = rejection(400, errorBody('json_schema not supported for reasoning models'))
    expect(capabilityHintOf(error, { ...CARRIED_NONE, reasoning: true }, undefined)).toEqual({
      capability: 'reasoning',
      matched: 'reasoning',
    })
  })
})

// generation-pipeline.md → Fatal error categories: a customJson key names a capability as a hint
// word does, with case, underscores, hyphens and spaces ignored.
describe('capabilitiesNamedIn', () => {
  it.each([
    ['reasoning_effort', { reasoning_effort: 'high' }, 'reasoning'],
    [
      'chat_template_kwargs.enable_thinking',
      { chat_template_kwargs: { enable_thinking: false } },
      'reasoning',
    ],
    [
      'generationConfig.thinkingConfig',
      { generationConfig: { thinkingConfig: { thinkingBudget: 0 } } },
      'reasoning',
    ],
    ['output_config.effort', { output_config: { effort: 'low' } }, 'reasoning'],
    ['Budget-Tokens', { 'Budget-Tokens': 1024 }, 'reasoning'],
    ['response_format', { response_format: { type: 'json_object' } }, 'structuredOutput'],
    [
      'generationConfig.responseJsonSchema',
      { generationConfig: { responseJsonSchema: {} } },
      'structuredOutput',
    ],
    ['Response Format', { 'Response Format': 'json' }, 'structuredOutput'],
    ['Tool-Choice', { 'Tool-Choice': 'auto' }, 'toolCalling'],
  ] as const)('reads %s as %s', (_label, json, capability) => {
    expect(capabilitiesNamedIn(json)).toEqual({ ...CARRIED_NONE, [capability]: true })
  })

  it('reads keys, never values', () => {
    expect(
      capabilitiesNamedIn({ top_k: 7, seed: 1, stop: ['thinking'], note: 'reasoning' }),
    ).toEqual(CARRIED_NONE)
  })

  it('reads the keys of objects inside an array', () => {
    expect(capabilitiesNamedIn({ extra: [{ enable_thinking: true }] })).toEqual({
      ...CARRIED_NONE,
      reasoning: true,
    })
  })

  it('names every capability it finds', () => {
    expect(
      capabilitiesNamedIn({ reasoning_effort: 'low', response_format: { type: 'json_object' } }),
    ).toEqual({ reasoning: true, structuredOutput: true, toolCalling: false })
  })
})
