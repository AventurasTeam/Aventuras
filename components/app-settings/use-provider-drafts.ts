import { useEffect, useState } from 'react'

import type { ProviderInstance } from '@/lib/db'

import {
  draftFromProvider,
  providerDraftDirtyFields,
  type ProviderCardDraft,
} from './provider-card-draft'

export type HeldProviderDraft = { draft: ProviderCardDraft; lastSeen: ProviderInstance }

export type ProviderDrafts = {
  /** Edited drafts by provider id; a provider with no entry shows its stored values. */
  held: ReadonlyMap<string, HeldProviderDraft>
  draftFor: (provider: ProviderInstance) => ProviderCardDraft
  setDraft: (provider: ProviderInstance, next: ProviderCardDraft) => void
  resetDraft: (providerId: string) => void
}

/**
 * The cards' drafts, held above the cards so a draft outlives its card: a provider that leaves
 * the store while edited keeps its draft, and its save section, until Save or Discard.
 */
export function useProviderDrafts(stored: readonly ProviderInstance[]): ProviderDrafts {
  const [held, setHeld] = useState<ReadonlyMap<string, HeldProviderDraft>>(() => new Map())

  useEffect(() => {
    setHeld((current) => followStore(current, stored))
  }, [stored])

  return {
    held,
    draftFor: (provider) => held.get(provider.id)?.draft ?? draftFromProvider(provider),
    setDraft: (provider, next) =>
      setHeld((current) => new Map(current).set(provider.id, { draft: next, lastSeen: provider })),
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
 * Keeps each held draft's `lastSeen` on its stored provider while it is stored, and drops a clean
 * draft whose provider is gone; a dirty one stays, for its section to refuse the save. Returns
 * `held` itself when nothing changed.
 */
function followStore(
  held: ReadonlyMap<string, HeldProviderDraft>,
  stored: readonly ProviderInstance[],
): ReadonlyMap<string, HeldProviderDraft> {
  let next: Map<string, HeldProviderDraft> | null = null
  for (const [id, entry] of held) {
    const live = stored.find((provider) => provider.id === id)
    if (live === entry.lastSeen) continue
    if (live === undefined && providerDraftDirtyFields(entry.lastSeen, entry.draft).length > 0) {
      continue
    }
    if (next === null) next = new Map(held)
    if (live === undefined) next.delete(id)
    else next.set(id, { draft: entry.draft, lastSeen: live })
  }
  return next ?? held
}
