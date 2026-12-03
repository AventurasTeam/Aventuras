import { boundedSignal } from '@/lib/abort'

import type { ResolveTarget } from './agents'
import { profileTimeoutMs } from './generate'
import { resolveModel, type ResolveModelConfig } from './resolve-model'
import { ProviderTimeoutError } from './transport/classify-provider-error'

/** classifier.md → Failure policy, M5 milestone → C2: the bound when the settings set no timeout. */
export const CALL_TIMEOUT_DEFAULT_MS = 600_000

/** generation-pipeline.md → Two retry tiers: each agent attempt's bound when no timeout is set. */
export const ATTEMPT_TIMEOUT_DEFAULT_MS = 300_000

/** An expired call's error detail, one shape for every agent and the narrative. */
export function providerTimeoutDetail(target: string, timeoutMs: number | undefined): string {
  return `${target}: timeout after ${timeoutMs}ms`
}

/** The agent's `timeout`, its override's or profile's, over a whole structured call with retries. */
export function callTimeoutMs(target: ResolveTarget, config: ResolveModelConfig): number {
  const resolved = resolveModel(target, config)
  return (
    profileTimeoutMs(resolved.ok ? resolved.params.timeout : undefined) ?? CALL_TIMEOUT_DEFAULT_MS
  )
}

/**
 * One attempt under a bound of its own on `signal`. Its expiry rejects with a ProviderTimeoutError
 * naming `target`; a cancel of `signal` keeps the attempt's own rejection. Disarmed once it settles.
 */
export async function runBoundedAttempt<R>(
  signal: AbortSignal,
  timeoutMs: number,
  target: string,
  attempt: (bounded: AbortSignal) => Promise<R>,
): Promise<R> {
  const bounded = boundedSignal(signal, timeoutMs)
  try {
    return await attempt(bounded.signal)
  } catch (error) {
    if (bounded.expired()) throw new ProviderTimeoutError(providerTimeoutDetail(target, timeoutMs))
    throw error
  } finally {
    bounded.dispose()
  }
}
