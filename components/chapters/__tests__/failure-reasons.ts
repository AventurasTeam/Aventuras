import type { ContextWindowFailure, ReplyCutOffFailure } from '@/lib/ai'
import type { PipelineError } from '@/lib/pipeline'

const MODEL = {
  providerId: 'prov_d46a54f0-5b0e-4c39-9a53-0f2f6f6c1d11',
  modelId: 'google/gemma-4-26b',
}

export const FAILED_PROVIDER_ID = MODEL.providerId

function cut(failure: Partial<ReplyCutOffFailure>): PipelineError {
  return {
    kind: 'reply-cut-off',
    target: 'lore-mgmt',
    cause: 'max-output',
    outputTokens: 4096,
    reasoningTokens: 3900,
    maxOutput: 4096,
    window: null,
    fromOverride: false,
    ...MODEL,
    ...failure,
  }
}

const AT_WINDOW = {
  cause: 'window',
  outputTokens: 900,
  maxOutput: null,
  window: 32_768,
} as const satisfies Partial<ReplyCutOffFailure>

const AT_SERVER_LIMIT = {
  cause: 'unknown',
  outputTokens: 2048,
  maxOutput: null,
} as const satisfies Partial<ReplyCutOffFailure>

const SHORT_OF_MAX_OUTPUT = { ...AT_SERVER_LIMIT, maxOutput: 8192 } as const

function overWindow(
  failure: Pick<ContextWindowFailure, 'detectedBy' | 'detail'>,
  window: number | null,
): PipelineError {
  return {
    kind: 'context-window',
    target: 'lore-mgmt',
    estimate: 41_234,
    ...(window === null
      ? { window, windowSource: 'unknown' }
      : { window, windowSource: 'detected' }),
    ...MODEL,
    ...failure,
  }
}

const provider = (detail: string): PipelineError => ({
  kind: 'provider',
  reason: 'unknown',
  detail,
})

const LONG_LINE = `JSON parsing failed: Text: ${'the gateway is busy, '.repeat(150)}`
// As a message in Chinese or a URL: no space to cut at.
const NO_SPACES = '网关繁忙'.repeat(200)

const SERVER_LIMIT = 'the server stopped the reply at its own limit'
const PROVIDER_OVERFLOW =
  "the provider rejected the prompt, and its message suggests it exceeded the model's context window"

/** Each failure of a lore-management run, and the reason its toast gives; null for none. */
export const FAILURE_REASONS: [name: string, error: PipelineError, reason: string | null][] = [
  [
    "a cut at the profile's max output",
    cut({}),
    "the reply was cut off at the lore management profile's 4,096-token max output",
  ],
  [
    "a cut at the override's max output",
    cut({ fromOverride: true }),
    "the reply was cut off at the 4,096-token max output of this story's lore management override",
  ],
  [
    'a cut at the window',
    cut(AT_WINDOW),
    "the reply was cut off where the prompt and reply filled the model's 32,768-token window",
  ],
  ["the server's stop, no max output on the profile", cut(AT_SERVER_LIMIT), SERVER_LIMIT],
  [
    "the server's stop, no max output on the override",
    cut({ ...AT_SERVER_LIMIT, fromOverride: true }),
    SERVER_LIMIT,
  ],
  [
    "the server's stop short of the profile's max output",
    cut(SHORT_OF_MAX_OUTPUT),
    "the server stopped the reply at its own limit, short of the lore management profile's 8,192-token max output",
  ],
  [
    "the server's stop short of the override's max output",
    cut({ ...SHORT_OF_MAX_OUTPUT, fromOverride: true }),
    "the server stopped the reply at its own limit, short of the 8,192-token max output of this story's lore management override",
  ],
  ['a stop by a filter, which is no limit', cut({ cause: 'content-filter' }), null],
  ['a stream that closed early, which is no limit', cut({ cause: 'interrupted' }), null],
  [
    'a prompt the check refused',
    overWindow({ detectedBy: 'check' }, 32_768),
    "the prompt is about 41,300 tokens and google/gemma-4-26b's context window is 32,768",
  ],
  ['a prompt the check refused with no window', overWindow({ detectedBy: 'check' }, null), null],
  [
    'a prompt the provider rejected',
    overWindow({ detectedBy: 'provider', detail: `prompt is too long. ${LONG_LINE}` }, null),
    PROVIDER_OVERFLOW,
  ],
  [
    'a prompt the provider rejected with no message',
    overWindow({ detectedBy: 'provider' }, 32_768),
    PROVIDER_OVERFLOW,
  ],
  [
    'a line of 3,000 characters',
    provider(LONG_LINE),
    `JSON parsing failed: Text: ${'the gateway is busy, '.repeat(10)}the…`,
  ],
  ['a long line with no space to cut at', provider(NO_SPACES), `${'网关繁忙'.repeat(60)}…`],
  [
    'a call that timed out',
    { kind: 'provider', reason: 'timeout', detail: 'lore-mgmt: timeout after 300000ms' },
    "the provider didn't answer in time",
  ],
  ['a line whose words start past the cut', provider(`${'-'.repeat(300)} overloaded`), null],
]
