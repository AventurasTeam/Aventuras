import type { ProviderInstance } from '@/lib/db'

import { batchLimitDirty, batchLimitDraftOf } from './batch-limit-draft'
import { useCardEdits, type CardEdits, type CardRules, type HeldCard } from './use-card-edits'

type BatchLimitFields = { limit: string }

export type HeldBatchLimitDraft = HeldCard<ProviderInstance, BatchLimitFields>

export type BatchLimitDrafts = Pick<
  CardEdits<ProviderInstance, BatchLimitFields>,
  'held' | 'resetDraft'
> & {
  draftFor: (provider: ProviderInstance) => string
  setDraft: (provider: ProviderInstance, raw: string) => void
}

export function batchLimitOver(provider: ProviderInstance, held: HeldBatchLimitDraft): string {
  return held.edits.limit ?? batchLimitDraftOf(provider)
}

const RULES: CardRules<ProviderInstance, BatchLimitFields> = {
  draftOf: (provider) => ({ limit: batchLimitDraftOf(provider) }),
  savesSame: (_key, { limit }, provider) =>
    limit !== undefined && !batchLimitDirty(provider, limit),
}

/** The Providers cards' batch-limit drafts, held apart from the cards' own: each is a save section. */
export function useBatchLimitDrafts(stored: readonly ProviderInstance[]): BatchLimitDrafts {
  const { held, draftFor, setDraft, resetDraft } = useCardEdits(stored, RULES)
  return {
    held,
    draftFor: (provider) => draftFor(provider).limit,
    setDraft: (provider, limit) => setDraft(provider, { limit }),
    resetDraft,
  }
}
