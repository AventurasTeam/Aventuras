import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core'

import type { UiLanguage } from '@/lib/i18n'
import { BUNDLED_PACK_ID } from '@/lib/prompts'

import type { Appearance, ModelProfile, ProviderInstance } from './app-settings-schema'
import { appSettings } from '../schema'
import { DEFAULT_SUGGESTION_CATEGORIES } from '../stories/default-suggestion-categories'
import type { StorySettings, SuggestionCategory } from '../stories/story-config-schema'

export const APP_SETTINGS_SINGLETON_ID = 'singleton'

// Fixed so the defaults stay a constant; uuid-shaped, so it can't meet the dev seed's readable ids.
export const DEFAULT_NARRATIVE_PROFILE_ID = 'prof_05dc61e7-ae21-48d4-8032-35738267e8e7'

/** The narrative profile's name, in the defaults and in every provider-defaults seed. */
export const DEFAULT_NARRATIVE_PROFILE_NAME = 'Narrative'

// The narrative profile always exists: unset until a model is picked.
const DEFAULT_NARRATIVE_PROFILE: ModelProfile = {
  id: DEFAULT_NARRATIVE_PROFILE_ID,
  kind: 'narrative',
  name: DEFAULT_NARRATIVE_PROFILE_NAME,
}

// Annotated rather than `satisfies`, which would narrow each value to its literal and refuse any
// other in a `Partial<typeof APP_SETTINGS_DEFAULTS>`.
const DEFAULT_APPEARANCE: Appearance = {
  themeId: 'system',
  readerFontScale: 'md',
  showJumpToBottom: true,
  readerRailCollapsed: false,
  density: 'default',
}

const DEFAULT_CATEGORIES_BY_MODE: {
  adventure: SuggestionCategory[]
  creative: SuggestionCategory[]
} = {
  adventure: [...DEFAULT_SUGGESTION_CATEGORIES.adventure],
  creative: [...DEFAULT_SUGGESTION_CATEGORIES.creative],
}

export const APP_SETTINGS_DEFAULTS = {
  providers: [] as ProviderInstance[],
  profiles: [DEFAULT_NARRATIVE_PROFILE],
  assignments: {} as Record<string, string>,
  defaultProviderId: null as string | null,
  embeddingModelId: null as string | null,
  embeddingProviderId: null as string | null,
  classifierWindowMaxEntries: 20,
  defaultStorySettings: { activePackId: BUNDLED_PACK_ID } as Partial<StorySettings>,
  defaultCalendarId: null as string | null,
  defaultSuggestionCategories: DEFAULT_CATEGORIES_BY_MODE,
  closeLoreCreateCap: 3,
  appearance: DEFAULT_APPEARANCE,
  uiLanguage: 'en',
  onboardingCompletedAt: null as number | null,
  diagnostics: { enabled: false, debug_level_enabled: false },
}

// onConflictDoNothing() on the id PK makes this safe to call repeatedly, and the seed one-time.
export async function ensureAppSettingsSingleton<
  T extends BaseSQLiteDatabase<'sync' | 'async', unknown, Record<string, unknown>>,
>(db: T, uiLanguage: UiLanguage): Promise<void> {
  const now = Date.now()
  await db
    .insert(appSettings)
    .values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      uiLanguage,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing()
}
