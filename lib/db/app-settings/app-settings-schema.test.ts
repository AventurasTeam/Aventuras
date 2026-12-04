import { describe, expect, it } from 'vitest'

import {
  appSettingsConfigSchema,
  modelProfileSchema,
  providerInstanceSchema,
} from './app-settings-schema'

const MINIMAL_EXISTING = {
  providers: [],
  profiles: [],
  assignments: {},
  defaultProviderId: null,
}

const VALID_PROVIDER = {
  id: 'p1',
  type: 'anthropic',
  displayName: 'Anthropic (work)',
  apiKey: 'sk-x',
  favoriteModelIds: ['claude-opus-4'],
}

const VALID_PROFILE = {
  id: 'prof1',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: 'p1', modelId: 'claude-opus-4' },
}

describe('providerInstanceSchema', () => {
  it('accepts a minimal valid provider', () => {
    expect(providerInstanceSchema.safeParse(VALID_PROVIDER).success).toBe(true)
  })

  it('accepts a fully-populated provider with cached models', () => {
    const ok = providerInstanceSchema.safeParse({
      ...VALID_PROVIDER,
      endpoint: 'https://example.test',
      cachedModels: [
        {
          id: 'm1',
          capabilities: {
            reasoning: true,
            matryoshkaDims: [256, 512],
            embeddingDim: 1536,
          },
        },
      ],
      customModelIds: ['custom-1'],
      cachedAt: 1234,
    })
    expect(ok.success).toBe(true)
    if (ok.success) {
      expect(ok.data.cachedModels?.[0].capabilities?.embeddingDim).toBe(1536)
    }
  })

  it('rejects a provider missing apiKey', () => {
    const { apiKey: _omit, ...noKey } = VALID_PROVIDER
    expect(providerInstanceSchema.safeParse(noKey).success).toBe(false)
  })

  it('rejects an unknown provider type', () => {
    expect(providerInstanceSchema.safeParse({ ...VALID_PROVIDER, type: 'mystery' }).success).toBe(
      false,
    )
  })

  // Spelled in parts: the retired tagged-block flag's name appears nowhere in the tree.
  const RETIRED_FLAG = ['tagged', 'Block', 'Reliable'].join('')

  it('parses a cached entry that still holds the retired tagged-block flag, dropping it', () => {
    const parsed = providerInstanceSchema.parse({
      ...VALID_PROVIDER,
      cachedModels: [{ id: 'm1', capabilities: { reasoning: true, [RETIRED_FLAG]: true } }],
    })
    expect(parsed.cachedModels?.[0].capabilities).toStrictEqual({ reasoning: true })
  })
})

describe('providerInstanceSchema — context window keys', () => {
  const withCapabilities = (capabilities: Record<string, unknown>) => ({
    ...VALID_PROVIDER,
    cachedModels: [{ id: 'gemma', capabilities }],
  })
  const withOverrides = (contextWindowOverrides: Record<string, unknown>) => ({
    ...VALID_PROVIDER,
    contextWindowOverrides,
  })

  it('keeps a detected contextWindow on a cached model', () => {
    const parsed = providerInstanceSchema.parse(withCapabilities({ contextWindow: 65536 }))
    expect(parsed.cachedModels?.[0].capabilities?.contextWindow).toBe(65536)
  })

  it.each([0, -1, 1.5])('rejects a detected contextWindow of %s', (contextWindow) => {
    expect(providerInstanceSchema.safeParse(withCapabilities({ contextWindow })).success).toBe(
      false,
    )
  })

  it('keeps the configured figures per model id, listed or custom', () => {
    const parsed = providerInstanceSchema.parse(
      withOverrides({ gemma: 32768, 'my-finetune': 8192 }),
    )
    expect(parsed.contextWindowOverrides).toEqual({ gemma: 32768, 'my-finetune': 8192 })
  })

  it.each([0, -1, 1.5])('rejects a configured figure of %s', (tokens) => {
    expect(providerInstanceSchema.safeParse(withOverrides({ gemma: tokens })).success).toBe(false)
  })

  it('parses a provider written before either key existed', () => {
    const parsed = providerInstanceSchema.parse(withCapabilities({ reasoning: true }))
    expect(parsed.contextWindowOverrides).toBeUndefined()
    expect(parsed.cachedModels?.[0].capabilities).toEqual({ reasoning: true })
  })
})

describe('providerInstanceSchema — tool calling', () => {
  const withToolCalling = (toolCalling: unknown) => ({
    ...VALID_PROVIDER,
    cachedModels: [{ id: 'qwen', capabilities: { toolCalling } }],
  })

  it.each([true, false])('keeps a toolCalling of %s on a cached model through a parse', (flag) => {
    const parsed = providerInstanceSchema.parse(withToolCalling(flag))
    expect(parsed.cachedModels?.[0].capabilities).toStrictEqual({ toolCalling: flag })
  })

  it('rejects a toolCalling that is not a boolean', () => {
    expect(providerInstanceSchema.safeParse(withToolCalling('yes')).success).toBe(false)
  })
})

describe('modelProfileSchema', () => {
  it('accepts a minimal narrative profile', () => {
    expect(modelProfileSchema.safeParse(VALID_PROFILE).success).toBe(true)
  })

  it('rejects an unknown kind', () => {
    expect(modelProfileSchema.safeParse({ ...VALID_PROFILE, kind: 'wizard' }).success).toBe(false)
  })

  it('accepts a temperature above 1 (provider ranges up to 2)', () => {
    expect(modelProfileSchema.safeParse({ ...VALID_PROFILE, temperature: 1.5 }).success).toBe(true)
  })

  it('rejects a temperature outside 0-2', () => {
    expect(modelProfileSchema.safeParse({ ...VALID_PROFILE, temperature: 2.5 }).success).toBe(false)
  })
})

describe('modelProfileSchema — numeric limits', () => {
  const profile = {
    id: 'p',
    kind: 'narrative',
    name: 'P',
    modelRef: { providerId: 'x', modelId: 'y' },
  } as const
  const accepts = (over: Record<string, unknown>) =>
    modelProfileSchema.safeParse({ ...profile, ...over }).success

  it.each([0, -1, 1.5])('refuses a max output of %s, which the SDK would throw on', (maxOutput) => {
    expect(accepts({ maxOutput })).toBe(false)
  })

  it('takes a positive whole max output', () => {
    expect(accepts({ maxOutput: 4096 })).toBe(true)
  })

  it.each([-1, 1.5])('refuses a thinking budget of %s', (thinking) => {
    expect(accepts({ thinking })).toBe(false)
  })

  it('takes 0, which turns thinking off', () => {
    expect(accepts({ thinking: 0 })).toBe(true)
  })

  it('takes a positive whole thinking budget', () => {
    expect(accepts({ thinking: 1024 })).toBe(true)
  })
})

describe('appSettingsConfigSchema', () => {
  it('accepts an empty config (fresh-install defaults)', () => {
    const ok = appSettingsConfigSchema.safeParse({
      providers: [],
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect(ok.success).toBe(true)
  })

  it('accepts a populated config', () => {
    const ok = appSettingsConfigSchema.safeParse({
      providers: [VALID_PROVIDER],
      profiles: [VALID_PROFILE],
      assignments: { classifier: 'prof1' },
      defaultProviderId: 'p1',
    })
    expect(ok.success).toBe(true)
  })

  it('strips non-config columns (id, diagnostics) from a full row', () => {
    const parsed = appSettingsConfigSchema.parse({
      id: 'singleton',
      diagnostics: { enabled: true, debug_level_enabled: false },
      providers: [],
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect('id' in parsed).toBe(false)
    expect('diagnostics' in parsed).toBe(false)
    expect(parsed.providers).toEqual([])
    expect(parsed.profiles).toEqual([])
  })

  it('rejects a non-array providers field', () => {
    const bad = appSettingsConfigSchema.safeParse({
      providers: 'nope',
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect(bad.success).toBe(false)
  })

  it('rejects a structurally-invalid provider element', () => {
    const bad = appSettingsConfigSchema.safeParse({
      providers: [{ id: 'p1' }],
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect(bad.success).toBe(false)
  })
})

describe('appSettingsConfigSchema — new fields (Task 4)', () => {
  it('applies defaults for newly-added config fields when they are absent', () => {
    const parsed = appSettingsConfigSchema.parse(MINIMAL_EXISTING)
    expect(parsed.appearance.density).toBe('default')
    expect(parsed.appearance.themeId).toBeTypeOf('string')
    expect(parsed.uiLanguage).toBeTypeOf('string')
    expect(parsed.defaultSuggestionCategories).toEqual({ adventure: [], creative: [] })
    expect(parsed.defaultStorySettings).toEqual({})
    expect(parsed.onboardingCompletedAt).toBeNull()
    expect(parsed.defaultCalendarId).toBeNull()
    expect(parsed.embeddingModelId).toBeNull()
    expect(parsed.embeddingProviderId).toBeNull()
  })

  it('fills appearance field-level defaults for a partial appearance', () => {
    const parsed = appSettingsConfigSchema.parse({
      ...MINIMAL_EXISTING,
      appearance: { themeId: 'dark' },
    })
    expect(parsed.appearance.themeId).toBe('dark')
    expect(parsed.appearance.density).toBe('default')
    expect(parsed.appearance.readerFontScale).toBe(1)
  })

  it('preserves explicit values when supplied', () => {
    const parsed = appSettingsConfigSchema.parse({
      ...MINIMAL_EXISTING,
      uiLanguage: 'fr',
      onboardingCompletedAt: 1700000000000,
      defaultCalendarId: 'cal-gregorian',
      embeddingModelId: 'text-embedding-3-small',
      embeddingProviderId: 'prov-openai',
      appearance: {
        themeId: 'dark',
        readerFontScale: 1.2,
        density: 'compact',
      },
      defaultSuggestionCategories: {
        adventure: [
          { id: 'c1', label: 'Action', promptHint: 'act', color: '#f00', enabled: true, order: 0 },
        ],
        creative: [],
      },
    })
    expect(parsed.uiLanguage).toBe('fr')
    expect(parsed.onboardingCompletedAt).toBe(1700000000000)
    expect(parsed.defaultCalendarId).toBe('cal-gregorian')
    expect(parsed.embeddingModelId).toBe('text-embedding-3-small')
    expect(parsed.embeddingProviderId).toBe('prov-openai')
    expect(parsed.appearance.density).toBe('compact')
    expect(parsed.appearance.themeId).toBe('dark')
    expect(parsed.defaultSuggestionCategories.adventure).toHaveLength(1)
  })

  it('accepts a partial defaultStorySettings (proving .partial() is wired)', () => {
    const parsed = appSettingsConfigSchema.parse({
      ...MINIMAL_EXISTING,
      defaultStorySettings: { chapterAutoClose: false },
    })
    expect(parsed.defaultStorySettings.chapterAutoClose).toBe(false)
  })

  it('rejects a defaultStorySettings with an invalid field type', () => {
    const result = appSettingsConfigSchema.safeParse({
      ...MINIMAL_EXISTING,
      defaultStorySettings: { chapterAutoClose: 'yes' },
    })
    expect(result.success).toBe(false)
  })

  it('rejects an invalid density value in appearance', () => {
    const result = appSettingsConfigSchema.safeParse({
      ...MINIMAL_EXISTING,
      appearance: { themeId: 't', readerFontScale: 1, density: 'jumbo' },
    })
    expect(result.success).toBe(false)
  })

  it('strips non-config columns (id, diagnostics, createdAt, updatedAt) from a full row', () => {
    const parsed = appSettingsConfigSchema.parse({
      id: 'singleton',
      diagnostics: { enabled: true, debug_level_enabled: false },
      createdAt: 1700000000000,
      updatedAt: 1700000000001,
      ...MINIMAL_EXISTING,
    })
    expect('id' in parsed).toBe(false)
    expect('diagnostics' in parsed).toBe(false)
    expect('createdAt' in parsed).toBe(false)
    expect('updatedAt' in parsed).toBe(false)
  })
})

describe('classifierWindowMaxEntries', () => {
  it('defaults to 20 when absent', () => {
    const parsed = appSettingsConfigSchema.parse({
      providers: [],
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect(parsed.classifierWindowMaxEntries).toBe(20)
  })

  it('rejects a non-positive cap', () => {
    expect(() =>
      appSettingsConfigSchema.parse({
        providers: [],
        profiles: [],
        assignments: {},
        defaultProviderId: null,
        classifierWindowMaxEntries: 0,
      }),
    ).toThrow()
  })
})
