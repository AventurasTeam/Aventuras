import { boundedSignal } from '@/lib/abort'

import type { ResolveTarget } from './agents'
import { ProviderTimeoutError } from './transport/classify-provider-error'

/** generation-pipeline.md → Two retry tiers: each agent attempt's bound when no timeout is set. */
export const ATTEMPT_TIMEOUT_DEFAULT_MS = 300_000

/** An expired call's error detail, one shape for every agent and the narrative. */
export function providerTimeoutDetail(target: string, timeoutMs: number | undefined): string {
  return `${target}: timeout after ${timeoutMs}ms`
}

/**
 * One attempt under a bound of its own on `signal`. Its expiry rejects with a ProviderTimeoutError
 * naming `target`; a cancel of `signal` keeps the attempt's own rejection. Disarmed once it settles.
 */
export async function runBoundedAttempt<R>(
  signal: AbortSignal,
  timeoutMs: number | undefined,
  target: ResolveTarget,
  attempt: (bounded: AbortSignal) => Promise<R>,
): Promise<R> {
  const boundMs = timeoutMs ?? ATTEMPT_TIMEOUT_DEFAULT_MS
  const bounded = boundedSignal(signal, boundMs)
  try {
    return await attempt(bounded.signal)
  } catch (error) {
    if (bounded.expired()) throw new ProviderTimeoutError(providerTimeoutDetail(target, boundMs))
    throw error
  } finally {
    bounded.dispose()
  }
}
