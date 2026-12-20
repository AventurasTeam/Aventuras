import { describe, expect, it } from 'vitest'

import { DEFAULT_SUGGESTION_CATEGORIES } from './default-suggestion-categories'
import { storySettingsSchema, type SuggestionCategory } from './story-config-schema'
import {
  STORY_SETTINGS_DEFAULTS,
  buildStorySettings,
  defaultComposerWrapPov,
} from './story-settings-defaults'

type BuildStorySettingsApp = Parameters<typeof buildStorySettings>[1]

function app(over: Partial<BuildStorySettingsApp> = {}): BuildStorySettingsApp {
  return {
    defaultStorySettings: {},
    embeddingModelId: null,
    embeddingProviderId: null,
    defaultSuggestionCategories: {
      adventure: [...DEFAULT_SUGGESTION_CATEGORIES.adventure],
      creative: [...DEFAULT_SUGGESTION_CATEGORIES.creative],
    },
    ...over,
  }
}

const providerApp = (over: Partial<BuildStorySettingsApp> = {}): BuildStorySettingsApp =>
  app({
    embeddingModelId: 'text-embedding-3-small',
    embeddingProviderId: 'prov-1',
    ...over,
    defaultStorySettings: { embeddingBackend: 'provider', ...over.defaultStorySettings },
  })

describe('STORY_SETTINGS_DEFAULTS', () => {
  it('is a complete, parseable StorySettings', () => {
    expect(() => storySettingsSchema.parse(STORY_SETTINGS_DEFAULTS)).not.toThrow()
  })
  // 'boost' is the shipped behaviour, so a migrating story is unchanged; the rest are inert.
  it('starts the keyword pathway on boost with a one-entry scan', () => {
    expect(STORY_SETTINGS_DEFAULTS.keywordRetrieval).toEqual({
      mode: 'boost',
      budgetShare: 0.5,
      scanEntries: 1,
      cascade: false,
      cascadeMaxDepth: 2,
    })
  })
  it('has all M2-inert features off', () => {
    expect(STORY_SETTINGS_DEFAULTS.translation.enabled).toBe(false)
    expect(STORY_SETTINGS_DEFAULTS.models).toEqual({})
  })
})

describe('defaultComposerWrapPov', () => {
  it('is first person for adventure and third for creative', () => {
    expect(defaultComposerWrapPov('adventure')).toBe('first')
    expect(defaultComposerWrapPov('creative')).toBe('third')
  })
})

describe('buildStorySettings', () => {
  it('produces a complete settings from an empty app default', () => {
    const s = buildStorySettings('adventure', app())
    expect(s.embedding_model_id).toBe('Xenova/all-MiniLM-L6-v2')
    expect(s.retrievalBudgets.entities).toBe(1200)
  })
  // `undefined` has no bindable SQL form: a present-but-undefined key throws on write.
  it('emits no key that is present but undefined', () => {
    const undefinedKeys = (s: object) =>
      Object.entries(s)
        .filter(([, value]) => value === undefined)
        .map(([key]) => key)
    expect(undefinedKeys(buildStorySettings('adventure', app()))).toEqual([])
    expect(
      undefinedKeys(buildStorySettings('creative', app({ embeddingProviderId: 'p1' }))),
    ).toEqual([])
  })
  it('lets the app embedding model id win', () => {
    expect(
      buildStorySettings('adventure', app({ embeddingModelId: 'text-embedding-3-small' }))
        .embedding_model_id,
    ).toBe('text-embedding-3-small')
  })
  it('lets the app default partial override base fields', () => {
    expect(
      buildStorySettings(
        'adventure',
        app({ defaultStorySettings: { chapterTokenThreshold: 9999 } }),
      ).chapterTokenThreshold,
    ).toBe(9999)
  })

  it('captures the app provider id so a provider-backend story stays resolvable', () => {
    const s = buildStorySettings(
      'adventure',
      app({
        defaultStorySettings: { embeddingBackend: 'provider' },
        embeddingModelId: 'text-embedding-3-small',
        embeddingProviderId: 'prov-1',
      }),
    )
    expect(s.embedding_provider_id).toBe('prov-1')
  })

  it('omits the provider id when the app has none', () => {
    expect(buildStorySettings('adventure', app()).embedding_provider_id).toBeUndefined()
  })

  it('does not let a stale app-default model id outrank the app selection', () => {
    const s = buildStorySettings(
      'adventure',
      app({
        defaultStorySettings: { embedding_model_id: 'stale/model' },
        embeddingModelId: 'fresh/model',
      }),
    )
    expect(s.embedding_model_id).toBe('fresh/model')
  })

  it('does not let a stale app-default provider id survive an empty app selection', () => {
    const s = buildStorySettings(
      'adventure',
      app({
        defaultStorySettings: { embedding_provider_id: 'stale-prov' },
        embeddingModelId: 'fresh/model',
      }),
    )
    expect(s.embedding_provider_id).toBeUndefined()
  })

  it('does not let a stale app-default provider id outrank the app selection', () => {
    const s = buildStorySettings(
      'adventure',
      providerApp({ defaultStorySettings: { embedding_provider_id: 'stale-prov' } }),
    )
    expect(s.embedding_provider_id).toBe('prov-1')
  })

  // data-model.md → stories.settings: both keys are provider-only.
  it('omits the provider id and effectiveDim on a local backend', () => {
    const s = buildStorySettings(
      'adventure',
      app({
        defaultStorySettings: { embeddingBackend: 'local', effectiveDim: 512 },
        embeddingModelId: 'fresh/model',
        embeddingProviderId: 'prov-1',
      }),
      1024,
    )
    expect(s.embeddingBackend).toBe('local')
    expect(Object.hasOwn(s, 'embedding_provider_id')).toBe(false)
    expect(Object.hasOwn(s, 'effectiveDim')).toBe(false)
  })

  it('stores a positive effectiveDim from the 3rd param', () => {
    expect(buildStorySettings('adventure', providerApp(), 1024).effectiveDim).toBe(1024)
  })

  it('omits effectiveDim when absent (native dim) so the field stays absent', () => {
    expect(Object.hasOwn(buildStorySettings('adventure', providerApp()), 'effectiveDim')).toBe(
      false,
    )
  })

  // The template is App Settings' default dim; a story resolving to native must not inherit it.
  it('drops a stored default effectiveDim when the story resolves to native', () => {
    const template = providerApp({ defaultStorySettings: { effectiveDim: 512 } })
    expect(Object.hasOwn(buildStorySettings('adventure', template), 'effectiveDim')).toBe(false)
  })

  it("stores the story's own effectiveDim over a stored default", () => {
    const template = providerApp({ defaultStorySettings: { effectiveDim: 512 } })
    expect(buildStorySettings('adventure', template, 1024).effectiveDim).toBe(1024)
  })
})

describe('buildStorySettings — suggestion palette', () => {
  it('seeds from the app-level per-mode palette', () => {
    const custom: SuggestionCategory[] = [
      { id: 'x', label: 'Custom', promptHint: 'h', color: 'blue', enabled: true, order: 0 },
    ]
    const settings = buildStorySettings(
      'adventure',
      app({ defaultSuggestionCategories: { adventure: custom, creative: [] } }),
    )
    expect(settings.suggestionCategories).toEqual(custom)
  })

  it('falls back to the constant when the app palette for that mode is empty', () => {
    const settings = buildStorySettings(
      'adventure',
      app({ defaultSuggestionCategories: { adventure: [], creative: [] } }),
    )
    expect(settings.suggestionCategories.map((c) => c.label)).toEqual([
      'Action',
      'Dialogue',
      'Examine',
      'Move',
    ])
  })

  it('picks the palette matching the story mode', () => {
    expect(buildStorySettings('creative', app()).suggestionCategories.map((c) => c.label)).toEqual([
      'Action',
      'Dialogue',
      'Revelation',
      'Twist',
    ])
  })

  it('enables suggestions by default', () => {
    expect(buildStorySettings('adventure', app()).suggestionsEnabled).toBe(true)
  })
})

describe('buildStorySettings — composer', () => {
  it('turns composer modes on for every new story', () => {
    expect(buildStorySettings('adventure', app()).composerModesEnabled).toBe(true)
    expect(buildStorySettings('creative', app()).composerModesEnabled).toBe(true)
  })
  it('lets the app template turn composer modes off in either mode', () => {
    const modesOff = app({ defaultStorySettings: { composerModesEnabled: false } })
    expect(buildStorySettings('adventure', modesOff).composerModesEnabled).toBe(false)
    expect(buildStorySettings('creative', modesOff).composerModesEnabled).toBe(false)
  })
  it('wraps adventure in first person and creative in third', () => {
    expect(buildStorySettings('adventure', app()).composerWrapPov).toBe('first')
    expect(buildStorySettings('creative', app()).composerWrapPov).toBe('third')
  })
  it('seeds an adventure story from the app wrap POV default', () => {
    expect(
      buildStorySettings('adventure', app({ defaultStorySettings: { composerWrapPov: 'third' } }))
        .composerWrapPov,
    ).toBe('third')
  })
  it('keeps a creative story on third person whatever the app default says', () => {
    expect(
      buildStorySettings('creative', app({ defaultStorySettings: { composerWrapPov: 'first' } }))
        .composerWrapPov,
    ).toBe('third')
  })
})
