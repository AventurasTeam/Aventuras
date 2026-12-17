import { useEffect, useState } from 'react'

import type { ModelProfile } from '@/lib/db'

import {
  profileCardDraftOf,
  profileDraftDirtyFields,
  type ProfileCardDraft,
} from './profiles-panel-state'

export type HeldProfileDraft = { draft: ProfileCardDraft; lastSeen: ModelProfile }

export type ProfileDrafts = {
  /** Edited drafts by profile id; a profile with no entry shows its stored values. */
  held: ReadonlyMap<string, HeldProfileDraft>
  draftFor: (profile: ModelProfile) => ProfileCardDraft
  setDraft: (profile: ModelProfile, next: ProfileCardDraft) => void
  resetDraft: (profileId: string) => void
  /** After a delete made on this tab: the draft goes, dirty or not. */
  dropDraft: (profileId: string) => void
  isDirty: (profileId: string) => boolean
}

function withoutDraft(
  held: ReadonlyMap<string, HeldProfileDraft>,
  profileId: string,
): ReadonlyMap<string, HeldProfileDraft> {
  if (!held.has(profileId)) return held
  const next = new Map(held)
  next.delete(profileId)
  return next
}

/**
 * The cards' drafts, held above the Accordion, whose collapsed bodies unmount. A profile gone
 * while edited keeps its dirty draft, and its save section, until Discard; a delete made on the
 * tab drops it through `dropDraft`.
 */
export function useProfileDrafts(stored: readonly ModelProfile[]): ProfileDrafts {
  const [held, setHeld] = useState<ReadonlyMap<string, HeldProfileDraft>>(() => new Map())

  useEffect(() => {
    setHeld((current) => followStore(current, stored))
  }, [stored])

  return {
    held,
    draftFor: (profile) => held.get(profile.id)?.draft ?? profileCardDraftOf(profile),
    setDraft: (profile, next) =>
      setHeld((current) => new Map(current).set(profile.id, { draft: next, lastSeen: profile })),
    resetDraft: (profileId) => setHeld((current) => withoutDraft(current, profileId)),
    dropDraft: (profileId) => setHeld((current) => withoutDraft(current, profileId)),
    isDirty: (profileId) => {
      const entry = held.get(profileId)
      if (entry === undefined) return false
      const base = stored.find((profile) => profile.id === profileId) ?? entry.lastSeen
      return profileDraftDirtyFields(base, entry.draft).length > 0
    },
  }
}

/**
 * Syncs each held draft's `lastSeen` to its stored profile; drops a clean draft whose profile is
 * gone (a dirty one stays, so its section refuses the save). Returns `held` when unchanged.
 */
function followStore(
  held: ReadonlyMap<string, HeldProfileDraft>,
  stored: readonly ModelProfile[],
): ReadonlyMap<string, HeldProfileDraft> {
  let next: Map<string, HeldProfileDraft> | null = null
  for (const [id, entry] of held) {
    const live = stored.find((profile) => profile.id === id)
    if (live === entry.lastSeen) continue
    if (live === undefined && profileDraftDirtyFields(entry.lastSeen, entry.draft).length > 0) {
      continue
    }
    if (next === null) next = new Map(held)
    if (live === undefined) next.delete(id)
    else next.set(id, { draft: entry.draft, lastSeen: live })
  }
  return next ?? held
}

/** The stored profiles under the names their cards would save, which must stay unique. */
export function profilesAsDrafted(
  stored: readonly ModelProfile[],
  held: ReadonlyMap<string, HeldProfileDraft>,
): ModelProfile[] {
  return stored.map((profile) => {
    const entry = held.get(profile.id)
    return entry === undefined ? profile : { ...profile, name: entry.draft.name }
  })
}
