import { useEffect, useState } from 'react'

import type { ProviderInstance } from '@/lib/db'

import { batchLimitDraftOf } from './batch-limit-draft'

export type HeldBatchLimitDraft = { draft: string; lastSeen: ProviderInstance }

export type BatchLimitDrafts = {
  /** Edited drafts by provider id; a provider with no entry shows its stored limit. */
  held: ReadonlyMap<string, HeldBatchLimitDraft>
  draftFor: (provider: ProviderInstance) => string
  setDraft: (provider: ProviderInstance, raw: string) => void
  resetDraft: (providerId: string) => void
}

/**
 * The cards' batch-limit drafts, held above the cards as useProviderDrafts holds theirs: a dirty
 * draft whose provider leaves the store stays, and its section refuses the save until Discard.
 */
export function useBatchLimitDrafts(stored: readonly ProviderInstance[]): BatchLimitDrafts {
  const [held, setHeld] = useState<ReadonlyMap<string, HeldBatchLimitDraft>>(() => new Map())

  useEffect(() => {
    setHeld((current) => followStore(current, stored))
  }, [stored])

  return {
    held,
    draftFor: (provider) => held.get(provider.id)?.draft ?? batchLimitDraftOf(provider),
    setDraft: (provider, raw) =>
      setHeld((current) => new Map(current).set(provider.id, { draft: raw, lastSeen: provider })),
    resetDraft: (providerId) =>
      setHeld((current) => {
        if (!current.has(providerId)) return current
        const next = new Map(current)
        next.delete(providerId)
        return next
      }),
  }
}

/**
 * Syncs each held draft's `lastSeen` to its stored provider; drops a clean draft whose provider is
 * gone (a dirty one stays). Returns `held` when unchanged.
 */
function followStore(
  held: ReadonlyMap<string, HeldBatchLimitDraft>,
  stored: readonly ProviderInstance[],
): ReadonlyMap<string, HeldBatchLimitDraft> {
  let next: Map<string, HeldBatchLimitDraft> | null = null
  for (const [id, entry] of held) {
    const live = stored.find((provider) => provider.id === id)
    if (live === entry.lastSeen) continue
    if (live === undefined && entry.draft.trim() !== batchLimitDraftOf(entry.lastSeen)) continue
    if (next === null) next = new Map(held)
    if (live === undefined) next.delete(id)
    else next.set(id, { draft: entry.draft, lastSeen: live })
  }
  return next ?? held
}
