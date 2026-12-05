import type { LanguageModelUsage } from 'ai'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
  type MockInstance,
} from 'vitest'

import { logger, type Logger } from '@/lib/diagnostics'

import {
  __resetTruncationCheck,
  checkInputTokens,
  clearTruncationNotices,
  configureTruncationNotice,
  type TruncationNotice,
} from './truncation-check'

function usage(inputTokens: number | undefined): LanguageModelUsage {
  return {
    inputTokens,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokens: 10,
    outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
    totalTokens: undefined,
  }
}

const CALL = { providerId: 'prov-1', modelId: 'model-1' }

// The provider's type selects how its raw usage is read; the ratio's own fields don't carry it.
function checkCall(
  input: Omit<Parameters<typeof checkInputTokens>[0], 'providerType'> & {
    providerType?: Parameters<typeof checkInputTokens>[0]['providerType']
  },
): void {
  checkInputTokens({ providerType: 'openai-compatible', ...input })
}

let debug: MockInstance<Logger['debug']>
let warn: MockInstance<Logger['warn']>
let sink: Mock<(notice: TruncationNotice) => void>

beforeEach(() => {
  debug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
  warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  sink = vi.fn<(notice: TruncationNotice) => void>()
})

afterEach(() => {
  __resetTruncationCheck()
  vi.restoreAllMocks()
})

// architecture.md → Truncation cross-check.
describe('checkInputTokens', () => {
  it.each([
    ['no usage', undefined, 100],
    ['no input count', usage(undefined), 100],
    ['an input count of 0, as OpenAI-compatible reports a missing one', usage(0), 100],
    ['no estimate', usage(10), null],
    ['an estimate of 0', usage(10), 0],
    ['a NaN estimate', usage(10), NaN],
    ['an infinite estimate', usage(10), Infinity],
    ['a NaN input count', usage(NaN), 100],
    ['an infinite input count', usage(Infinity), 100],
  ])('skips a call with %s', (_label, callUsage, estimate) => {
    configureTruncationNotice(sink)
    checkCall({ ...CALL, usage: callUsage, estimate })
    expect(debug).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    expect(sink).not.toHaveBeenCalled()
  })

  it('logs the ratio at debug on every call it reads', () => {
    checkCall({ ...CALL, usage: usage(120), estimate: 100 })
    checkCall({ ...CALL, usage: usage(95), estimate: 100 })
    expect(debug.mock.calls).toEqual([
      ['provider.input_ratio', { ...CALL, estimate: 100, reported: 120, ratio: 1.2 }, undefined],
      ['provider.input_ratio', { ...CALL, estimate: 100, reported: 95, ratio: 0.95 }, undefined],
    ])
  })

  it('warns and notifies below the threshold', () => {
    configureTruncationNotice(sink)
    checkCall({ ...CALL, usage: usage(49), estimate: 100 })
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'provider.prompt_truncation_suspected',
      { ...CALL, estimate: 100, reported: 49, ratio: 0.49 },
      undefined,
    )
    expect(sink).toHaveBeenCalledExactlyOnceWith({ ...CALL, reported: 49, estimate: 100 })
  })

  it.each([
    ['exactly at the threshold', 50],
    ['above it', 120],
  ])('neither warns nor notifies %s', (_label, reported) => {
    configureTruncationNotice(sink)
    checkCall({ ...CALL, usage: usage(reported), estimate: 100 })
    expect(warn).not.toHaveBeenCalled()
    expect(sink).not.toHaveBeenCalled()
  })

  it('warns on every detection but notifies once per model', () => {
    configureTruncationNotice(sink)
    checkCall({ ...CALL, usage: usage(10), estimate: 100 })
    checkCall({ ...CALL, usage: usage(20), estimate: 100 })
    expect(warn).toHaveBeenCalledTimes(2)
    expect(sink).toHaveBeenCalledOnce()
  })

  it('notifies again for another model, on the same provider or another', () => {
    configureTruncationNotice(sink)
    checkCall({ ...CALL, usage: usage(10), estimate: 100 })
    checkCall({ ...CALL, modelId: 'model-2', usage: usage(10), estimate: 100 })
    checkCall({ ...CALL, providerId: 'prov-2', usage: usage(10), estimate: 100 })
    expect(sink.mock.calls.map(([notice]) => [notice.providerId, notice.modelId])).toEqual([
      ['prov-1', 'model-1'],
      ['prov-1', 'model-2'],
      ['prov-2', 'model-1'],
    ])
  })

  it('spends the once on a detection with no notice configured', () => {
    checkCall({ ...CALL, usage: usage(10), estimate: 100 })
    configureTruncationNotice(sink)
    checkCall({ ...CALL, usage: usage(10), estimate: 100 })
    expect(warn).toHaveBeenCalledTimes(2)
    expect(sink).not.toHaveBeenCalled()
  })

  it('stops notifying once the notice is cleared', () => {
    configureTruncationNotice(sink)
    configureTruncationNotice(null)
    checkCall({ ...CALL, usage: usage(10), estimate: 100 })
    expect(sink).not.toHaveBeenCalled()
  })

  it('catches a throwing notice and logs it, so the call that reported is unaffected', () => {
    configureTruncationNotice(() => {
      throw new Error('toast host gone')
    })
    expect(() => checkCall({ ...CALL, usage: usage(10), estimate: 100 })).not.toThrow()
    expect(warn).toHaveBeenCalledWith(
      'provider.truncation_notice_failed',
      { ...CALL, error: 'toast host gone' },
      undefined,
    )
  })

  it('spends the once on a notice that threw', () => {
    const throwing = vi.fn<(notice: TruncationNotice) => void>(() => {
      throw new Error('toast host gone')
    })
    configureTruncationNotice(throwing)
    checkCall({ ...CALL, usage: usage(10), estimate: 100 })
    checkCall({ ...CALL, usage: usage(10), estimate: 100 })
    expect(throwing).toHaveBeenCalledOnce()
    expect(
      warn.mock.calls.filter(([kind]) => kind === 'provider.truncation_notice_failed'),
    ).toHaveLength(1)
  })

  it("attributes both logs to the call's action", () => {
    checkCall({ ...CALL, usage: usage(10), estimate: 100, actionId: 'act_1' })
    expect(debug).toHaveBeenCalledWith('provider.input_ratio', expect.anything(), {
      actionId: 'act_1',
    })
    expect(warn).toHaveBeenCalledWith('provider.prompt_truncation_suspected', expect.anything(), {
      actionId: 'act_1',
    })
  })
})

// architecture.md → Truncation cross-check: the ratio line carries the cache figures the provider sent.
describe('checkInputTokens → cache figures', () => {
  const withRaw = (raw: NonNullable<LanguageModelUsage['raw']>): LanguageModelUsage => ({
    ...usage(120),
    raw,
  })
  const ratioFields = () =>
    debug.mock.calls
      .filter(([event]) => event === 'provider.input_ratio')
      .map(([, fields]) => fields)

  it("adds an OpenAI-compatible server's cache read, 0 included", () => {
    checkCall({
      ...CALL,
      usage: withRaw({ prompt_tokens_details: { cached_tokens: 80 } }),
      estimate: 100,
    })
    checkCall({
      ...CALL,
      usage: withRaw({ prompt_tokens_details: { cached_tokens: 0 } }),
      estimate: 100,
    })
    expect(ratioFields()).toEqual([
      { ...CALL, estimate: 100, reported: 120, ratio: 1.2, cacheRead: 80 },
      { ...CALL, estimate: 100, reported: 120, ratio: 1.2, cacheRead: 0 },
    ])
  })

  it('adds none when the server sent no cache figure, though the SDK reads one as 0', () => {
    const sdkZero: LanguageModelUsage = {
      ...withRaw({ prompt_tokens: 120 }),
      inputTokenDetails: { noCacheTokens: 120, cacheReadTokens: 0, cacheWriteTokens: undefined },
    }
    checkCall({ ...CALL, usage: sdkZero, estimate: 100 })
    expect(ratioFields()).toEqual([{ ...CALL, estimate: 100, reported: 120, ratio: 1.2 }])
  })

  it("adds Anthropic's cache read and write", () => {
    checkCall({
      ...CALL,
      providerType: 'anthropic',
      usage: withRaw({ cache_read_input_tokens: 70, cache_creation_input_tokens: 30 }),
      estimate: 100,
    })
    expect(ratioFields()).toEqual([
      { ...CALL, estimate: 100, reported: 120, ratio: 1.2, cacheRead: 70, cacheWrite: 30 },
    ])
  })
})

// architecture.md → Truncation cross-check: an endpoint change or Clear model cache re-arms a provider.
describe('clearTruncationNotices', () => {
  it('re-arms every model of one provider and no other provider', () => {
    configureTruncationNotice(sink)
    const suspectAll = () => {
      checkCall({ providerId: 'p1', modelId: 'model-1', usage: usage(10), estimate: 100 })
      checkCall({ providerId: 'p1', modelId: 'model-2', usage: usage(10), estimate: 100 })
      checkCall({ providerId: 'p2', modelId: 'model-1', usage: usage(10), estimate: 100 })
      checkCall({ providerId: 'p10', modelId: 'model-1', usage: usage(10), estimate: 100 })
    }
    suspectAll()
    clearTruncationNotices('p1')
    suspectAll()
    expect(sink.mock.calls.map(([notice]) => [notice.providerId, notice.modelId])).toEqual([
      ['p1', 'model-1'],
      ['p1', 'model-2'],
      ['p2', 'model-1'],
      ['p10', 'model-1'],
      ['p1', 'model-1'],
      ['p1', 'model-2'],
    ])
  })
})
