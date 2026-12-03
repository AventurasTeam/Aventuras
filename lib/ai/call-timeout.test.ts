import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { abortCauseOf } from '@/lib/abort'
import type { ModelProfile, ProviderInstance } from '@/lib/db'

import {
  ATTEMPT_TIMEOUT_DEFAULT_MS,
  CALL_TIMEOUT_DEFAULT_MS,
  callTimeoutMs,
  runBoundedAttempt,
} from './call-timeout'
import type { ResolveModelConfig } from './resolve-model'
import { ProviderTimeoutError } from './transport/classify-provider-error'

const provider: ProviderInstance = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'k',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

const agentProfile = (id: string, timeout?: number): ModelProfile => ({
  id,
  kind: 'agent',
  name: id,
  modelRef: { providerId: 'prov-1', modelId: `m-${id}` },
  ...(timeout !== undefined ? { timeout } : {}),
})

// lore-mgmt and the classifier on different profiles, with different timeouts (seconds).
const config = (over: Partial<ResolveModelConfig> = {}): ResolveModelConfig => ({
  providers: [provider],
  profiles: [agentProfile('prof-lore', 45), agentProfile('prof-cls', 30)],
  assignments: { 'lore-mgmt': 'prof-lore', classifier: 'prof-cls' },
  ...over,
})

describe('callTimeoutMs', () => {
  it('defaults to ten minutes', () => {
    expect(CALL_TIMEOUT_DEFAULT_MS).toBe(600_000)
  })

  it("reads the named agent's own profile timeout", () => {
    expect(callTimeoutMs('lore-mgmt', config())).toBe(45_000)
    expect(callTimeoutMs('classifier', config())).toBe(30_000)
  })

  it('is ten minutes when the profile sets none, or the agent has no profile', () => {
    expect(
      callTimeoutMs(
        'lore-mgmt',
        config({ profiles: [agentProfile('prof-lore'), agentProfile('prof-cls', 30)] }),
      ),
    ).toBe(600_000)
    expect(callTimeoutMs('lore-mgmt', config({ assignments: { classifier: 'prof-cls' } }))).toBe(
      600_000,
    )
  })

  it("is ten minutes under a story override, leaving another agent's profile timeout", () => {
    const overridden = config({
      storyModels: { 'lore-mgmt': { providerId: 'prov-1', modelId: 'other' } },
    })
    expect(callTimeoutMs('lore-mgmt', overridden)).toBe(600_000)
    expect(callTimeoutMs('classifier', overridden)).toBe(30_000)
  })

  it.each([0, -30, Number.NaN])('reads an invalid profile timeout (%s) as none', (timeout) => {
    expect(
      callTimeoutMs(
        'lore-mgmt',
        config({ profiles: [agentProfile('prof-lore', timeout), agentProfile('prof-cls', 30)] }),
      ),
    ).toBe(600_000)
  })
})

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

  it('rejects an attempt that outlasts its bound with a ProviderTimeoutError naming target and bound', async () => {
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

    // A bound left armed keeps its relay on `outer`, and that relay rewrites the cause to 'stop'.
    outer.abort()
    expect(abortCauseOf(attemptSignal!)).toBe('timeout')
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
