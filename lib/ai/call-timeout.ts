import { boundedSignal } from '@/lib/abort'

import type { ResolveTarget } from './agents'
import { ProviderTimeoutError } from './transport/classify-provider-error'

/** generation-pipeline.md → Two retry tiers: each agent attempt's bound when no timeout is set. */
export const ATTEMPT_TIMEOUT_DEFAULT_MS = 300_000

/**
 * Runs `attempt` under its own bound, `timeoutMs` or the default, disarmed once it settles.
 * A rejection after expiry becomes a ProviderTimeoutError, even if `signal` was cancelled too;
 * callWithRetry reads that as a cancel. Nothing races the attempt: one ignoring its signal hangs.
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
    if (bounded.expired()) throw new ProviderTimeoutError(target, boundMs)
    throw error
  } finally {
    bounded.dispose()
  }
}
