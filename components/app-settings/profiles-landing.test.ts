import { describe, expect, it } from 'vitest'

import type { ModelProfile } from '@/lib/db'

import { profilesLandingOf } from './profiles-landing'

const NARRATIVE: ModelProfile = { id: 'prof_narrative', kind: 'narrative', name: 'Narrative' }
const FAST: ModelProfile = { id: 'prof_fast', kind: 'agent', name: 'Fast tasks' }
const HEAVY: ModelProfile = { id: 'prof_heavy', kind: 'agent', name: 'Heavy reasoning' }

const CONFIG = {
  profiles: [NARRATIVE, FAST, HEAVY],
  assignments: {
    classifier: 'prof_fast',
    'lore-mgmt': 'prof_heavy',
    suggestion: 'prof_deleted',
    translation: 'prof_fast',
    narrative: 'prof_fast',
  },
}

describe('profilesLandingOf', () => {
  it('lands a profile id on that profile’s card, the narrative profile’s included', () => {
    expect(profilesLandingOf({ kind: 'profile', profileId: 'prof_heavy' }, CONFIG)).toStrictEqual({
      kind: 'card',
      profileId: 'prof_heavy',
    })
    expect(
      profilesLandingOf({ kind: 'profile', profileId: 'prof_narrative' }, CONFIG),
    ).toStrictEqual({ kind: 'card', profileId: 'prof_narrative' })
  })

  it('ignores a profile id no profile has', () => {
    expect(profilesLandingOf({ kind: 'profile', profileId: 'prof_missing' }, CONFIG)).toBeNull()
  })

  it('lands an assigned agent’s slot on its profile’s card', () => {
    expect(profilesLandingOf({ kind: 'slot', slot: 'classifier' }, CONFIG)).toStrictEqual({
      kind: 'card',
      profileId: 'prof_fast',
    })
    expect(profilesLandingOf({ kind: 'slot', slot: 'lore-mgmt' }, CONFIG)).toStrictEqual({
      kind: 'card',
      profileId: 'prof_heavy',
    })
  })

  it('lands an unassigned agent’s slot on its Assignments row', () => {
    expect(profilesLandingOf({ kind: 'slot', slot: 'wizard-assist' }, CONFIG)).toStrictEqual({
      kind: 'assignment-row',
      agent: 'wizard-assist',
    })
  })

  it('lands a slot whose assignment names a deleted profile on its row', () => {
    expect(profilesLandingOf({ kind: 'slot', slot: 'suggestion' }, CONFIG)).toStrictEqual({
      kind: 'assignment-row',
      agent: 'suggestion',
    })
  })

  it('lands slot=narrative on the narrative profile by kind, not by assignments.narrative', () => {
    expect(profilesLandingOf({ kind: 'slot', slot: 'narrative' }, CONFIG)).toStrictEqual({
      kind: 'card',
      profileId: 'prof_narrative',
    })
  })

  it('ignores slot=narrative with no narrative profile stored', () => {
    expect(
      profilesLandingOf({ kind: 'slot', slot: 'narrative' }, { ...CONFIG, profiles: [FAST] }),
    ).toBeNull()
  })

  it('ignores a slot with no row, assigned or not, and an unknown slot', () => {
    expect(profilesLandingOf({ kind: 'slot', slot: 'translation' }, CONFIG)).toBeNull()
    expect(profilesLandingOf({ kind: 'slot', slot: 'retrieval' }, CONFIG)).toBeNull()
    expect(profilesLandingOf({ kind: 'slot', slot: 'imageGen' }, CONFIG)).toBeNull()
    expect(profilesLandingOf({ kind: 'slot', slot: 'constructor' }, CONFIG)).toBeNull()
  })
})
