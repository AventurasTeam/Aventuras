import type { ProviderPatch } from '@/lib/actions'
import type { ProviderInstance } from '@/lib/db'

export type BatchLimitFault = 'not-integer' | 'not-positive'

const DIGITS = /^\d+$/

export function batchLimitDraftOf(provider: ProviderInstance): string {
  return provider.embedBatchTokenLimit === undefined ? '' : String(provider.embedBatchTokenLimit)
}

/** An empty draft clears the limit back to the default, so it is no fault. */
export function batchLimitFault(raw: string): BatchLimitFault | null {
  const text = raw.trim()
  if (text === '') return null
  if (!DIGITS.test(text) || !Number.isSafeInteger(Number(text))) return 'not-integer'
  return Number(text) === 0 ? 'not-positive' : null
}

/**
 * Whether the draft is an edit: a faulty one always is, so validation still blocks Save; a valid
 * one only when its figure differs from the stored one (`08192` over a stored `8192` is no edit).
 */
export function batchLimitDirty(provider: ProviderInstance, raw: string): boolean {
  const text = raw.trim()
  if (batchLimitFault(text) !== null) return true
  const stored = provider.embedBatchTokenLimit
  return text === '' ? stored !== undefined : Number(text) !== stored
}

/**
 * Save's provider patch, or null when nothing changed or the draft is faulty. An unchanged limit
 * is left out, never set to `undefined`: the session's collision check counts every `set` key.
 */
export function batchLimitPatch(provider: ProviderInstance, raw: string): ProviderPatch | null {
  const text = raw.trim()
  if (batchLimitFault(text) !== null) return null
  if (text === '') {
    return provider.embedBatchTokenLimit === undefined ? null : { remove: ['embedBatchTokenLimit'] }
  }
  const limit = Number(text)
  return limit === provider.embedBatchTokenLimit ? null : { set: { embedBatchTokenLimit: limit } }
}
