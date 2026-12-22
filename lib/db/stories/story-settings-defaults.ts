import { BUNDLED_PACK_ID } from '@/lib/prompts'

import { DEFAULT_SUGGESTION_CATEGORIES } from './default-suggestion-categories'
import {
  storySettingsSchema,
  type StoryMode,
  type StorySettings,
  type SuggestionCategory,
} from './story-config-schema'

// principles.md → Composer mode.
const DEFAULT_COMPOSER_WRAP_POV: Record<StoryMode, StorySettings['composerWrapPov']> = {
  adventure: 'first',
  creative: 'third',
}

export function defaultComposerWrapPov(mode: StoryMode): StorySettings['composerWrapPov'] {
  return DEFAULT_COMPOSER_WRAP_POV[mode]
}

export const STORY_SETTINGS_DEFAULTS: StorySettings = {
  chapterTokenThreshold: 24000,
  chapterAutoClose: true,
  fullChapterInBuffer: false,
  partialChapterBuffer: 10,
  protectedBuffer: 10,
  classifierCadence: 5,
  classifierContextEntries: 4,
  piggybackMode: 'off',
  classifierMentionedPlaces: false,
  embeddingBackend: 'local',
  embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
  // Token budgets, not row counts (data-model.md → stories.settings). An
  // entity block's macro wrapping alone costs 11 tokens before a word of the
  // row itself, so a count-shaped value here seats nothing.
  retrievalBudgets: { entities: 1200, lore: 1800, happenings: 1500, threads: 400, chapters: 600 },
  // budgetShare 0.5 is an uncalibrated starting guess like the blend weights, not derived.
  keywordRetrieval: {
    mode: 'boost',
    budgetShare: 0.5,
    scanEntries: 1,
    cascade: false,
    cascadeMaxDepth: 2,
  },
  probe_mode_active: false,
  composerModesEnabled: true,
  /** Mode-agnostic stand-in; the per-mode default is {@link defaultComposerWrapPov}. */
  composerWrapPov: 'third',
  // The toggle on beside an empty palette is deliberate, and this constant is
  // the ONLY source of suggestionsEnabled for a new story (app-level
  // defaultStorySettings carries just activePackId), so it cannot be flipped
  // off to make the pair coherent — buildStorySettings below supplies the real
  // per-mode palette instead. Spreading this in a fixture is fine and common,
  // but settingsAllowEmission reads BOTH halves: a test that means to exercise
  // emission has to set suggestionCategories, not just the flag, or it silently
  // asserts against a story that emits nothing.
  suggestionsEnabled: true,
  suggestionCount: 3,
  suggestionCategories: [],
  translation: {
    enabled: false,
    targetLanguage: null,
    granularToggles: {
      narrative: false,
      entityNames: false,
      entityDescriptions: false,
      lore: false,
      threads: false,
      happenings: false,
      chapterMeta: false,
    },
  },
  models: {},
  activePackId: BUNDLED_PACK_ID,
  packVariables: {},
}

// A story copies the embedder selection and the per-mode suggestion palette at
// creation and never re-reads the app defaults, so every one of them must be
// captured here or a provider-backend story resolves to 'no-provider' / an
// empty palette for the rest of its life.
export function buildStorySettings(
  mode: 'adventure' | 'creative',
  app: {
    defaultStorySettings: Partial<StorySettings>
    embeddingModelId: string | null
    embeddingProviderId: string | null
    defaultSuggestionCategories: {
      adventure: readonly SuggestionCategory[]
      creative: readonly SuggestionCategory[]
    }
  },
  // Not folded into `app`: the dim is per story (the wizard's Matryoshka pick, or the dim a
  // repaired story carries), not copied off an app-level column like the two above.
  effectiveDim?: number,
): StorySettings {
  const appPalette = app.defaultSuggestionCategories[mode]
  const settings = storySettingsSchema.parse({
    ...STORY_SETTINGS_DEFAULTS,
    ...app.defaultStorySettings,
    // The template's wrap POV is the adventure default; creative keeps its own.
    composerWrapPov:
      (mode === 'adventure' ? app.defaultStorySettings.composerWrapPov : undefined) ??
      defaultComposerWrapPov(mode),
    // An empty app palette means "not configured", not "the user wants none" —
    // the column carries no separate unset marker — so substitute the built-in
    // per-mode set rather than freezing emptiness into the story.
    suggestionCategories: appPalette.length > 0 ? appPalette : DEFAULT_SUGGESTION_CATEGORIES[mode],
    // All three override unconditionally: a stale copy in the defaultStorySettings template
    // must not outrank the app-level embedder columns or the story's own dim.
    embedding_model_id: app.embeddingModelId ?? STORY_SETTINGS_DEFAULTS.embedding_model_id,
    embedding_provider_id: app.embeddingProviderId ?? undefined,
    effectiveDim,
  })
  // Zod keeps an `undefined` override as a present own property with no bindable form
  // in the key-scoped settings write. Pruned here so the overrides stay unconditional.
  for (const [key, value] of Object.entries(settings)) {
    if (value === undefined) delete (settings as Record<string, unknown>)[key]
  }
  // Both are provider-only (data-model.md → stories.settings); on local they would still read
  // as live, as the swap engine drops them on a flip to local.
  if (settings.embeddingBackend === 'local') {
    delete settings.embedding_provider_id
    delete settings.effectiveDim
  }
  return settings
}
