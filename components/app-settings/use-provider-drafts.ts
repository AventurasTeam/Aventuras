import type { ProviderInstance } from '@/lib/db'

import {
  draftFromProvider,
  providerDraftDirtyFields,
  providerDraftOver,
  type ProviderCardDraft,
  type ProviderDraftField,
} from './provider-card-draft'
import { useCardEdits, type CardEdits, type CardRules, type HeldCard } from './use-card-edits'

export type HeldProviderDraft = HeldCard<ProviderInstance, ProviderCardDraft>

export type ProviderDrafts = CardEdits<ProviderInstance, ProviderCardDraft>

const FIELD_OF = {
  displayName: 'displayName',
  key: 'apiKey',
  endpoint: 'endpoint',
  customHeadersText: 'customHeaders',
} as const satisfies Record<keyof ProviderCardDraft, ProviderDraftField>

const RULES: CardRules<ProviderInstance, ProviderCardDraft> = {
  draftOf: draftFromProvider,
  savesSame: (key, edits, provider) =>
    !providerDraftDirtyFields(provider, providerDraftOver(provider, edits)).includes(FIELD_OF[key]),
}

/** The Providers cards' drafts. */
export function useProviderDrafts(stored: readonly ProviderInstance[]): ProviderDrafts {
  return useCardEdits(stored, RULES)
}
