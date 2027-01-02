import type { DraftInvalidReason } from '@/components/compounds/model-settings-draft'
import { editsToSave } from '@/components/settings/use-held-edits'
import type { AppSettingsOp } from '@/lib/actions'
import type { ModelProfile, ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import {
  profileDraftDirtyFields,
  profileDraftFault,
  profileDraftOver,
  profileDraftToPatch,
  type ProfileDraftFault,
  type ProfileDraftField,
} from './profiles-panel-state'
import { useAppSettingsSection } from './save-session'
import type { HeldProfileDraft } from './use-profile-drafts'

/** A stored profile, edited or not, or a held draft whose profile left the store. */
type ProfileDraftSectionProps = (
  | { stored: ModelProfile; held?: HeldProfileDraft }
  | { stored?: undefined; held: HeldProfileDraft }
) & {
  /** `profilesAsDrafted`: the names the draft's name must not clash with. */
  draftedProfiles: readonly ModelProfile[]
  /** The card's position on the tab, so the save bar lists cards in the order they show. */
  rank: number
  onReset: (profileId: string) => void
}

/** A dirty field as the save bar lists it: `Fast tasks profile temperature`. */
export function profileFieldLabel(field: ProfileDraftField, profileName: string): string {
  return t('settings:profiles.dirty.field', {
    name: profileName,
    field: t(`settings:profiles.dirty.fields.${field}`),
  })
}

function formFaultReason(reason: DraftInvalidReason): string {
  if (reason.kind === 'custom-json') {
    return reason.detail === 'unparseable'
      ? t('settings:profiles.card.faults.customJsonUnparseable')
      : t('settings:profiles.card.faults.customJsonNotObject')
  }
  return t(`settings:profiles.card.faults.outOfBounds.${reason.field}`)
}

export function profileFaultReason(fault: ProfileDraftFault): string {
  switch (fault.kind) {
    case 'name-empty':
      return t('settings:profiles.card.faults.nameEmpty')
    case 'name-taken':
      return t('settings:profiles.card.faults.nameTaken')
    case 'form':
      return formFaultReason(fault.reason)
    case 'provider-gone':
      return t('settings:profiles.card.faults.providerGone')
  }
}

/** One profile card's save section, kept while its profile is stored or its draft is held. */
export function ProfileDraftSection({
  stored,
  held,
  draftedProfiles,
  rank,
  onReset,
}: ProfileDraftSectionProps): null {
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const base = stored ?? held.lastSeen
  const profileId = base.id
  const fields =
    held === undefined ? [] : profileDraftDirtyFields(base, profileDraftOver(base, held.edits))
  useAppSettingsSection({
    id: `profile:${profileId}:card`,
    tab: 'profiles',
    rank,
    dirtyFields: fields.map((field) => profileFieldLabel(field, base.name)),
    // Read when the session asks, from the store: the props can lag a reload behind.
    getOps: () =>
      held === undefined
        ? []
        : opsFor(profileId, liveProfile(profileId) ?? held.lastSeen, held.edits),
    // The commit's reload empties a store diff, so the after-commit check reads the edits.
    getDraftSnapshot: () => (held === undefined ? undefined : editsToSave(held)),
    invalidReason:
      held !== undefined && fields.length > 0
        ? invalidReasonOf(stored, held, { profiles: draftedProfiles, providers })
        : undefined,
    reset: () => onReset(profileId),
  })
  return null
}

function liveProfile(profileId: string): ModelProfile | undefined {
  return appSettingsStore.getAppSettings().profiles.find((profile) => profile.id === profileId)
}

function opsFor(
  profileId: string,
  base: ModelProfile,
  edits: HeldProfileDraft['edits'],
): readonly AppSettingsOp[] {
  const patch = profileDraftToPatch(base, profileDraftOver(base, edits))
  return patch === null ? [] : [{ kind: 'patch-profile', profileId, patch }]
}

function invalidReasonOf(
  stored: ModelProfile | undefined,
  held: HeldProfileDraft,
  ctx: { profiles: readonly ModelProfile[]; providers: readonly ProviderInstance[] },
): string | undefined {
  if (stored === undefined) return t('settings:profiles.dirty.gone', { name: held.lastSeen.name })
  const fault = profileDraftFault(stored, profileDraftOver(stored, held.edits), ctx)
  if (fault === null) return undefined
  // Prefixed: with two cards dirty, the bar's one reason must say which card it means.
  return t('settings:profiles.card.fault', { name: stored.name, reason: profileFaultReason(fault) })
}
