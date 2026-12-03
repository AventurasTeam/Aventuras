import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { abortCauseOf } from '@/lib/abort'

import { ATTEMPT_TIMEOUT_DEFAULT_MS, runBoundedAttempt } from './call-timeout'
import { ProviderTimeoutError } from './transport/classify-provider-error'

describe('ATTEMPT_TIMEOUT_DEFAULT_MS', () => {
  it('is five minutes', () => {
    expect(ATTEMPT_TIMEOUT_DEFAULT_MS).toBe(300_000)
  })
})

// generation-pipeline.md → Two retry tiers: an expired attempt throws ProviderTimeoutError.
describe('runBoundedAttempt', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  // Rejects as an aborted fetch does once its signal aborts; a stalled server never answers.
  const stall = (signal: AbortSignal): Promise<never> =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), {
        once: true,
      })
    })

  it('returns what the attempt resolves to, its bound disarmed', async () => {
    const outer = new AbortController()
    let attemptSignal: AbortSignal | undefined

    const value = await runBoundedAttempt(outer.signal, 30_000, 'classifier', async (bounded) => {
      attemptSignal = bounded
      return 'reply'
    })

    expect(value).toBe('reply')
    expect(vi.getTimerCount()).toBe(0)
    outer.abort()
    expect(attemptSignal?.aborted).toBe(false)
  })

  it('rejects an attempt that outlasts its bound with a ProviderTimeoutError naming target and bound, and releases the bound', async () => {
    const outer = new AbortController()
    let attemptSignal: AbortSignal | undefined
    const settled = runBoundedAttempt(outer.signal, 30_000, 'classifier', (bounded) => {
      attemptSignal = bounded
      return stall(bounded)
    }).catch((error: unknown) => error)

    await vi.advanceTimersByTimeAsync(29_999)
    expect(attemptSignal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    const error = await settled
    expect(error).toBeInstanceOf(ProviderTimeoutError)
    expect(error).toMatchObject({
      name: 'ProviderTimeoutError',
      message: 'classifier: timeout after 30000ms',
      detail: 'classifier: timeout after 30000ms',
    })
    expect(vi.getTimerCount()).toBe(0)

    // A bound left undisposed keeps its relay on `outer`, rewriting the cause to 'stop'.
    outer.abort()
    expect(abortCauseOf(attemptSignal!)).toBe('timeout')
  })

  it('bounds an attempt at 300000 ms when no timeout is set, naming that bound', async () => {
    let attemptSignal: AbortSignal | undefined
    const settled = runBoundedAttempt(
      new AbortController().signal,
      undefined,
      'classifier',
      (bounded) => {
        attemptSignal = bounded
        return stall(bounded)
      },
    ).catch((error: unknown) => error)

    await vi.advanceTimersByTimeAsync(299_999)
    expect(attemptSignal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    expect(await settled).toMatchObject({
      name: 'ProviderTimeoutError',
      detail: 'classifier: timeout after 300000ms',
    })
  })

  it("rejects with the attempt's own error on an outer cancel, never a timeout", async () => {
    const outer = new AbortController()
    const settled = runBoundedAttempt(outer.signal, 30_000, 'classifier', stall).catch(
      (error: unknown) => error,
    )

    await vi.advanceTimersByTimeAsync(10_000)
    outer.abort()

    const error = await settled
    expect(error).toBeInstanceOf(DOMException)
    expect((error as DOMException).name).toBe('AbortError')
    expect(vi.getTimerCount()).toBe(0)
  })

  it("passes an attempt's own failure before its bound through unchanged", async () => {
    const failure = new Error('upstream exploded')

    await expect(
      runBoundedAttempt(new AbortController().signal, 30_000, 'classifier', () =>
        Promise.reject(failure),
      ),
    ).rejects.toBe(failure)
    expect(vi.getTimerCount()).toBe(0)
  })
})
