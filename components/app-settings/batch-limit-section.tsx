import { editsToSave } from '@/components/settings/use-held-edits'
import type { AppSettingsOp } from '@/lib/actions'
import type { ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { batchLimitDirty, batchLimitFault, batchLimitPatch } from './batch-limit-draft'
import { useAppSettingsSection } from './save-session'
import { batchLimitOver, type HeldBatchLimitDraft } from './use-batch-limit-drafts'

/** A stored provider, edited or not, or a held draft whose provider left the store. */
type BatchLimitSectionProps = (
  | { stored: ProviderInstance; held?: HeldBatchLimitDraft }
  | { stored?: undefined; held: HeldBatchLimitDraft }
) & {
  /** Its place in the save bar: right after its card's own section. */
  rank: number
  onReset: (providerId: string) => void
}

/**
 * A card's `Embedding batch limit` as its own save section, keyed to its provider (C3), so the
 * session's discard by provider id takes it with the card's fields.
 */
export function BatchLimitSection({ stored, held, rank, onReset }: BatchLimitSectionProps): null {
  const base = stored ?? held.lastSeen
  const providerId = base.id
  const dirty = held !== undefined && batchLimitDirty(base, batchLimitOver(base, held))
  useAppSettingsSection({
    id: `provider:${providerId}:batch`,
    tab: 'providers',
    rank,
    providerId,
    dirtyFields: dirty ? [fieldLabel(base.displayName)] : [],
    // The props and `lastSeen` can lag the store: diffed against the live row, the patch is what
    // the draft needs now, not a set or removal judged against a stale copy.
    getOps: () =>
      held === undefined ? [] : opsFor(providerId, liveProvider(providerId) ?? held.lastSeen, held),
    // The commit's reload empties a diff against the store, so the after-commit check reads the edits.
    getDraftSnapshot: () => (held === undefined ? undefined : editsToSave(held)),
    invalidReason: dirty ? invalidReasonOf(stored, held) : undefined,
    reset: () => onReset(providerId),
  })
  return null
}

function fieldLabel(providerName: string): string {
  return t('settings:providers.draft.dirtyField', {
    provider: providerName,
    field: t('settings:providers.batchLimit.heading'),
  })
}

function liveProvider(providerId: string): ProviderInstance | undefined {
  return appSettingsStore.getAppSettings().providers.find((provider) => provider.id === providerId)
}

function opsFor(
  providerId: string,
  base: ProviderInstance,
  held: HeldBatchLimitDraft,
): readonly AppSettingsOp[] {
  const patch = batchLimitPatch(base, batchLimitOver(base, held))
  return patch === null ? [] : [{ kind: 'patch-provider', providerId, patch }]
}

function invalidReasonOf(
  stored: ProviderInstance | undefined,
  held: HeldBatchLimitDraft,
): string | undefined {
  if (stored === undefined) {
    return t('settings:providers.panel.gone', { name: held.lastSeen.displayName })
  }
  const fault = batchLimitFault(batchLimitOver(stored, held))
  if (fault === null) return undefined
  // Prefixed: with two cards dirty, the bar's one reason must say which card it means.
  return t('settings:providers.panel.fault', {
    name: stored.displayName,
    reason: t(`settings:providers.batchLimit.faults.${fault}`),
  })
}
