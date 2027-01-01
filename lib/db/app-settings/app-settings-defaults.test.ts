import { describe, expect, it } from 'vitest'

import { BUNDLED_PACK_ID } from '@/lib/prompts'

import { APP_SETTINGS_DEFAULTS, DEFAULT_NARRATIVE_PROFILE_ID } from './app-settings-defaults'
import { modelProfileSchema } from './app-settings-schema'

describe('app-settings defaults', () => {
  it('seeds default story settings with the bundled pack id', () => {
    expect(APP_SETTINGS_DEFAULTS.defaultStorySettings.activePackId).toBe(BUNDLED_PACK_ID)
  })

  it('holds exactly one profile: a narrative profile with no model', () => {
    expect(APP_SETTINGS_DEFAULTS.profiles).toStrictEqual([
      { id: DEFAULT_NARRATIVE_PROFILE_ID, kind: 'narrative', name: 'Narrative' },
    ])
    expect(modelProfileSchema.parse(APP_SETTINGS_DEFAULTS.profiles[0])).toStrictEqual(
      APP_SETTINGS_DEFAULTS.profiles[0],
    )
  })

  it("gives the narrative profile an id in generateId's prof_<uuid> shape", () => {
    expect(DEFAULT_NARRATIVE_PROFILE_ID).toMatch(
      /^prof_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
  })

  it('lets a close create 3 lore rows', () => {
    expect(APP_SETTINGS_DEFAULTS.closeLoreCreateCap).toBe(3)
  })
})
