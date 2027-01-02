import type { ModelProfile } from '@/lib/db'

import {
  profileCardDraftOf,
  profileDraftDirtyFields,
  profileDraftFromFields,
  profileDraftOver,
  profileFieldsOf,
  type ProfileCardDraft,
  type ProfileDraftFields,
} from './profiles-panel-state'
import { useCardEdits, type CardEdits, type CardRules, type HeldCard } from './use-card-edits'

export type HeldProfileDraft = HeldCard<ModelProfile, ProfileDraftFields>

export type ProfileDrafts = Pick<
  CardEdits<ModelProfile, ProfileDraftFields>,
  'held' | 'resetDraft'
> & {
  draftFor: (profile: ModelProfile) => ProfileCardDraft
  setDraft: (profile: ModelProfile, next: ProfileCardDraft) => void
  /** After a delete made on this tab: the draft goes, dirty or not. */
  dropDraft: (profileId: string) => void
  isDirty: (profileId: string) => boolean
}

const RULES: CardRules<ModelProfile, ProfileDraftFields> = {
  draftOf: (profile) => profileFieldsOf(profileCardDraftOf(profile)),
  savesSame: (field, edits, profile) =>
    !profileDraftDirtyFields(profile, profileDraftOver(profile, edits)).includes(field),
}

/** The Profiles cards' drafts. */
export function useProfileDrafts(stored: readonly ModelProfile[]): ProfileDrafts {
  const { held, draftFor, setDraft, resetDraft } = useCardEdits(stored, RULES)
  return {
    held,
    draftFor: (profile) => profileDraftFromFields(draftFor(profile)),
    setDraft: (profile, next) => setDraft(profile, profileFieldsOf(next)),
    resetDraft,
    dropDraft: resetDraft,
    isDirty: (profileId) => (held.get(profileId)?.unsaved.length ?? 0) > 0,
  }
}

/** The stored profiles under the names their cards would save, which must stay unique. */
export function profilesAsDrafted(
  stored: readonly ModelProfile[],
  held: ReadonlyMap<string, HeldProfileDraft>,
): ModelProfile[] {
  return stored.map((profile) => {
    const name = held.get(profile.id)?.edits.name
    return name === undefined ? profile : { ...profile, name }
  })
}
