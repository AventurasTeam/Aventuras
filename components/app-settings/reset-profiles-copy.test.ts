import { describe, expect, it } from 'vitest'

import type { ProviderDefaultsTable, ProviderTypeDefaults } from '@/lib/ai'
import type { ModelProfile, ProviderInstance } from '@/lib/db'

import { resetDialogCopyOf } from './reset-profiles-copy'

// A fixture table: the shipped entries' ids are decided elsewhere and change apart from this rule.
const ANTHROPIC_ENTRY: ProviderTypeDefaults = {
  narrative: { modelId: 'model-story' },
  agentProfiles: [
    {
      name: 'Fast tasks',
      description: 'Routine calls',
      defaults: { modelId: 'model-fast', reasoning: 'low' },
    },
    {
      name: 'Heavy reasoning',
      description: 'Chapter close',
      defaults: { modelId: 'model-story', reasoning: 'high' },
    },
  ],
  defaultAssignments: { classifier: 'Fast tasks', 'lore-mgmt': 'Heavy reasoning' },
}
const TABLE: ProviderDefaultsTable = { anthropic: ANTHROPIC_ENTRY }

const PROFILES: ModelProfile[] = [
  { id: 'prof_n', kind: 'narrative', name: 'Narrative' },
  { id: 'prof_scout', kind: 'agent', name: 'Scout' },
  { id: 'prof_scribe', kind: 'agent', name: 'Scribe' },
]

function claude(fields: Partial<ProviderInstance> = {}): ProviderInstance {
  return {
    id: 'prov_claude',
    type: 'anthropic',
    displayName: 'Claude',
    apiKey: '',
    favoriteModelIds: [],
    ...fields,
  }
}

function copyFor(
  providers: readonly ProviderInstance[],
  defaultProviderId: string | null,
  profiles: readonly ModelProfile[] = PROFILES,
) {
  return resetDialogCopyOf({ providers, profiles, defaultProviderId }, TABLE)
}

describe('resetDialogCopyOf', () => {
  it('gives the no-default-provider copy when no default is set', () => {
    expect(copyFor([claude()], null)).toEqual({ kind: 'no-default-provider', profileCount: 3 })
  })

  it('reads a default the providers no longer hold as no default provider', () => {
    expect(copyFor([claude()], 'prov_gone')).toEqual({
      kind: 'no-default-provider',
      profileCount: 3,
    })
  })

  it('counts every stored profile, the narrative one included', () => {
    expect(copyFor([], null, PROFILES.slice(0, 1))).toEqual({
      kind: 'no-default-provider',
      profileCount: 1,
    })
  })

  it('gives the no-defaults copy for a type with no entry', () => {
    const local = claude({
      id: 'prov_local',
      type: 'openai-compatible',
      endpoint: 'http://localhost:1234/v1',
    })
    expect(copyFor([local], 'prov_local')).toEqual({
      kind: 'no-defaults',
      providerType: 'openai-compatible',
      profileCount: 3,
    })
  })

  it('reads the table it is given, not the shipped one', () => {
    expect(copyFor([claude({ type: 'google' })], 'prov_claude')).toEqual({
      kind: 'no-defaults',
      providerType: 'google',
      profileCount: 3,
    })
  })

  it('seeds as written with an empty cache: no seed-without-a-model line', () => {
    expect(copyFor([claude()], 'prov_claude')).toEqual({
      kind: 'with-defaults',
      providerType: 'anthropic',
      profileCount: 3,
      seedsWithoutModel: false,
    })
  })

  it('adds no line when the fetched list holds every entry model', () => {
    const listed = claude({
      cachedAt: 1,
      cachedModels: [
        { id: 'model-story', listed: true },
        { id: 'model-fast', listed: true },
      ],
    })
    expect(copyFor([listed], 'prov_claude')).toMatchObject({ seedsWithoutModel: false })
  })

  it('adds the line when the fetched list lacks an entry model', () => {
    const partial = claude({ cachedAt: 1, cachedModels: [{ id: 'model-story', listed: true }] })
    expect(copyFor([partial], 'prov_claude')).toEqual({
      kind: 'with-defaults',
      providerType: 'anthropic',
      profileCount: 3,
      seedsWithoutModel: true,
    })
  })

  it('adds the line when an entry model is cached only unflagged beside a fetched list', () => {
    const unflagged = claude({
      cachedAt: 1,
      cachedModels: [{ id: 'model-story', listed: true }, { id: 'model-fast' }],
    })
    expect(copyFor([unflagged], 'prov_claude')).toEqual({
      kind: 'with-defaults',
      providerType: 'anthropic',
      profileCount: 3,
      seedsWithoutModel: true,
    })
  })

  it('adds the line when only the narrative model is missing', () => {
    const ownNarrative: ProviderDefaultsTable = {
      anthropic: { ...ANTHROPIC_ENTRY, narrative: { modelId: 'model-narrative' } },
    }
    const listed = claude({
      cachedAt: 1,
      cachedModels: [
        { id: 'model-story', listed: true },
        { id: 'model-fast', listed: true },
      ],
    })
    expect(
      resetDialogCopyOf(
        { providers: [listed], profiles: PROFILES, defaultProviderId: 'prov_claude' },
        ownNarrative,
      ),
    ).toEqual({
      kind: 'with-defaults',
      providerType: 'anthropic',
      profileCount: 3,
      seedsWithoutModel: true,
    })
  })

  it('counts a custom id as listed beside a fetched list', () => {
    const partial = claude({
      cachedAt: 1,
      cachedModels: [{ id: 'model-story', listed: true }],
      customModelIds: ['model-fast'],
    })
    expect(copyFor([partial], 'prov_claude')).toMatchObject({ seedsWithoutModel: false })
  })

  it('adds no line without a fetched list, whatever the custom ids are', () => {
    expect(
      copyFor([claude({ customModelIds: ['model-story', 'model-fast'] })], 'prov_claude'),
    ).toMatchObject({ seedsWithoutModel: false })
    expect(copyFor([claude({ customModelIds: ['model-other'] })], 'prov_claude')).toMatchObject({
      seedsWithoutModel: false,
    })
  })

  it('reads a cache of unflagged entries as no fetched list', () => {
    const probed = claude({ cachedAt: 1, cachedModels: [{ id: 'model-other' }] })
    expect(copyFor([probed], 'prov_claude')).toMatchObject({ seedsWithoutModel: false })
  })

  it('reads a flagged cache with no cachedAt as no fetched list', () => {
    const undated = claude({ cachedModels: [{ id: 'model-other', listed: true }] })
    expect(copyFor([undated], 'prov_claude')).toMatchObject({ seedsWithoutModel: false })
  })
})
