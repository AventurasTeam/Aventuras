import { editsToSave } from '@/components/settings/use-held-edits'
import type { AppSettingsOp } from '@/lib/actions'
import type { ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import {
  providerDraftDirtyFields,
  providerDraftFault,
  providerDraftOver,
  providerDraftToPatch,
} from './provider-card-draft'
import { providerFaultReason, providerFieldLabel } from './provider-card-reasons'
import { useAppSettingsSection } from './save-session'
import type { HeldProviderDraft } from './use-provider-drafts'

/** A stored provider, edited or not, or a held draft whose provider left the store. */
type ProviderDraftSectionProps = (
  | { stored: ProviderInstance; held?: HeldProviderDraft }
  | { stored?: undefined; held: HeldProviderDraft }
) & {
  /** The card's position in the panel, so the save bar lists cards in the order they show. */
  rank: number
  onReset: (providerId: string) => void
}

/** One provider card's save section, kept while its provider is stored or its draft is held. */
export function ProviderDraftSection({
  stored,
  held,
  rank,
  onReset,
}: ProviderDraftSectionProps): null {
  const base = stored ?? held.lastSeen
  const providerId = base.id
  const fields =
    held === undefined ? [] : providerDraftDirtyFields(base, providerDraftOver(base, held.edits))
  useAppSettingsSection({
    id: `provider:${providerId}:card`,
    tab: 'providers',
    rank,
    providerId,
    dirtyFields: fields.map((field) => providerFieldLabel(field, base.displayName)),
    // Read when the session asks, from the store: the props can lag a reload behind.
    getOps: () =>
      held === undefined
        ? []
        : opsFor(providerId, liveProvider(providerId) ?? held.lastSeen, held.edits),
    // The commit's reload empties a diff against the store, so the after-commit check reads the edits.
    getDraftSnapshot: () => (held === undefined ? undefined : editsToSave(held)),
    invalidReason:
      held !== undefined && fields.length > 0 ? invalidReasonOf(stored, held) : undefined,
    reset: () => onReset(providerId),
  })
  return null
}

function liveProvider(providerId: string): ProviderInstance | undefined {
  return appSettingsStore.getAppSettings().providers.find((provider) => provider.id === providerId)
}

function opsFor(
  providerId: string,
  base: ProviderInstance,
  edits: HeldProviderDraft['edits'],
): readonly AppSettingsOp[] {
  const patch = providerDraftToPatch(base, providerDraftOver(base, edits))
  return patch === null ? [] : [{ kind: 'patch-provider', providerId, patch }]
}

function invalidReasonOf(
  stored: ProviderInstance | undefined,
  held: HeldProviderDraft,
): string | undefined {
  if (stored === undefined) {
    return t('settings:providers.panel.gone', { name: held.lastSeen.displayName })
  }
  const fault = providerDraftFault(stored, providerDraftOver(stored, held.edits))
  if (fault === null) return undefined
  // Prefixed: with two cards dirty, the bar's one reason must say which card it means.
  return t('settings:providers.panel.fault', {
    name: stored.displayName,
    reason: providerFaultReason(fault),
  })
}
