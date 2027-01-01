import { describe, expect, it } from 'vitest'

import { ownerFieldsOf as ownerFieldsFromBarrel } from '@/lib/ai'

import type { ModelOverride, ModelProfile } from '../db'
import { STORY_OVERRIDE_TARGETS } from './agents'
import {
  modelSettingsOf,
  overrideFieldsOf,
  overrideSettingsOf,
  ownerFieldsOf,
} from './model-settings'

const EVERY_SETTING = {
  temperature: 0.7,
  maxOutput: 4096,
  reasoning: 'high',
  timeout: 60,
  structuredOutput: 'force-on',
  closeConversation: 'single',
  closeTools: 'shared',
  customJson: { top_k: 40 },
} as const

describe('modelSettingsOf', () => {
  it("keeps a profile's settings and drops what names the profile", () => {
    const profile: ModelProfile = {
      id: 'prof-1',
      kind: 'agent',
      name: 'Fast tasks',
      description: 'Cheap and quick.',
      modelRef: { providerId: 'prov-1', modelId: 'm' },
      ...EVERY_SETTING,
    }
    expect(modelSettingsOf(profile)).toStrictEqual(EVERY_SETTING)
  })

  it("drops an override's model and leaves an unset setting out", () => {
    const override: ModelOverride = {
      providerId: 'prov-1',
      modelId: 'm',
      maxOutput: 2048,
      temperature: undefined,
    }
    expect(modelSettingsOf(override)).toStrictEqual({ maxOutput: 2048 })
  })
})

// patterns/model-settings.md → Which fields an owner shows.
describe('overrideFieldsOf', () => {
  it('leaves structured output and the close switches off the narrative override', () => {
    expect(overrideFieldsOf('narrative')).toStrictEqual([
      'temperature',
      'maxOutput',
      'reasoning',
      'timeout',
      'customJson',
    ])
  })

  it.each(['classifier', 'translation', 'suggestion', 'retrieval'] as const)(
    'gives the %s override every field but the close switches',
    (target) => {
      expect(overrideFieldsOf(target)).toStrictEqual([
        'temperature',
        'maxOutput',
        'reasoning',
        'timeout',
        'structuredOutput',
        'customJson',
      ])
    },
  )

  it('gives the lore-mgmt override every field, the close switches before custom JSON', () => {
    expect(overrideFieldsOf('lore-mgmt')).toStrictEqual([
      'temperature',
      'maxOutput',
      'reasoning',
      'timeout',
      'structuredOutput',
      'closeConversation',
      'closeTools',
      'customJson',
    ])
  })
})

describe('overrideSettingsOf', () => {
  it("copies a profile's settings onto a narrative override, without the agents' fields", () => {
    expect(overrideSettingsOf('narrative', EVERY_SETTING)).toStrictEqual({
      temperature: 0.7,
      maxOutput: 4096,
      reasoning: 'high',
      timeout: 60,
      customJson: { top_k: 40 },
    })
  })

  it('drops the close switches from any agent override but lore-mgmt', () => {
    expect(overrideSettingsOf('classifier', EVERY_SETTING)).toStrictEqual({
      temperature: 0.7,
      maxOutput: 4096,
      reasoning: 'high',
      timeout: 60,
      structuredOutput: 'force-on',
      customJson: { top_k: 40 },
    })
  })

  it('copies every setting onto a lore-mgmt override, the close switches too', () => {
    expect(overrideSettingsOf('lore-mgmt', EVERY_SETTING)).toStrictEqual({
      temperature: 0.7,
      maxOutput: 4096,
      reasoning: 'high',
      timeout: 60,
      structuredOutput: 'force-on',
      closeConversation: 'single',
      closeTools: 'shared',
      customJson: { top_k: 40 },
    })
  })

  it('copies nothing it was not given', () => {
    expect(overrideSettingsOf('lore-mgmt', { timeout: 30 })).toStrictEqual({ timeout: 30 })
    expect(overrideSettingsOf('narrative', {})).toStrictEqual({})
  })

  it.each(STORY_OVERRIDE_TARGETS)('copies a reasoning level onto the %s override', (target) => {
    expect(overrideSettingsOf(target, { reasoning: 'none' })).toStrictEqual({ reasoning: 'none' })
  })
})

// patterns/model-settings.md → Which fields an owner shows.
describe('ownerFieldsOf', () => {
  it('leaves structured output and the close switches off the narrative profile', () => {
    expect(ownerFieldsOf({ kind: 'narrative-profile' })).toStrictEqual([
      'temperature',
      'maxOutput',
      'reasoning',
      'timeout',
      'customJson',
    ])
  })

  it('gives an agent profile structured output and the close switches', () => {
    expect(ownerFieldsOf({ kind: 'agent-profile' })).toStrictEqual([
      'temperature',
      'maxOutput',
      'reasoning',
      'timeout',
      'structuredOutput',
      'closeConversation',
      'closeTools',
      'customJson',
    ])
  })

  it('leaves structured output and the close switches off the narrative override', () => {
    expect(ownerFieldsOf({ kind: 'override', target: 'narrative' })).toStrictEqual([
      'temperature',
      'maxOutput',
      'reasoning',
      'timeout',
      'customJson',
    ])
  })

  it.each(['classifier', 'translation', 'suggestion', 'retrieval'] as const)(
    'gives the %s override structured output and no close switch',
    (target) => {
      expect(ownerFieldsOf({ kind: 'override', target })).toStrictEqual([
        'temperature',
        'maxOutput',
        'reasoning',
        'timeout',
        'structuredOutput',
        'customJson',
      ])
    },
  )

  it('gives the lore-mgmt override structured output and the close switches', () => {
    expect(ownerFieldsOf({ kind: 'override', target: 'lore-mgmt' })).toStrictEqual([
      'temperature',
      'maxOutput',
      'reasoning',
      'timeout',
      'structuredOutput',
      'closeConversation',
      'closeTools',
      'customJson',
    ])
  })

  it('is exported from the lib/ai barrel', () => {
    expect(ownerFieldsFromBarrel).toBe(ownerFieldsOf)
  })
})
