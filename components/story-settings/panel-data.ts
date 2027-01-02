import {
  isStoryMode,
  storyDefinitionSchema,
  storySettingsSchema,
  type Story,
  type StoryDefinition,
  type StoryInfo,
  type StoryMode,
  type StorySettings,
} from '@/lib/db'

/**
 * The stored definition, parsed. It is a nullable column of its own behind a `$type` cast, so
 * settings that parse say nothing about it.
 */
export type StoryDefinitionState =
  | { status: 'ok'; definition: StoryDefinition }
  | { status: 'missing' }
  /** `mode` is the stored one when that much is readable. */
  | { status: 'corrupt'; mode: StoryMode | null }

/**
 * What a tab panel is given to render. `stories.settings` is nullable and the
 * wizard inserts a draft row before settings exist, so "the story is there but
 * has no settings" is a real persisted state — distinct from a cold read that
 * hasn't landed yet and from a story that isn't there at all.
 */
export type StorySettingsPanelData =
  | { status: 'loading' }
  /** The story rows could not be read. Not the same as a story that is gone. */
  | { status: 'unavailable' }
  | { status: 'missing' }
  | { status: 'uninitialized' }
  /**
   * Settings are stored, but fail the schema. `stories.settings` is a `$type`
   * cast over a JSON column, so this arrives typed as valid: panels that derived
   * a draft from it would build patches the save can only refuse.
   */
  | { status: 'corrupt' }
  | {
      status: 'ready'
      settings: StorySettings
      definition: StoryDefinitionState
      /** The library-shaped columns the About tab edits. */
      story: StoryInfo
    }

/** Whether the story-rows read has landed; a failed read is not an absent story. */
export type StoryRowsHydration = 'pending' | 'ok' | 'failed'

function definitionStateOf(stored: Story['definition']): StoryDefinitionState {
  if (stored == null) return { status: 'missing' }
  const parsed = storyDefinitionSchema.safeParse(stored)
  if (parsed.success) return { status: 'ok', definition: parsed.data }
  const mode: unknown = stored.mode
  return { status: 'corrupt', mode: isStoryMode(mode) ? mode : null }
}

/**
 * Resolves the row into what a panel may render. The settings parse lives here
 * rather than at the panels: `stories.settings` is a `$type` cast, so only a
 * successful parse earns the `ready` arm.
 */
export function storySettingsPanelData(
  storyId: string | undefined,
  hydration: StoryRowsHydration,
  row: Story | undefined,
): StorySettingsPanelData {
  if (storyId == null) return { status: 'missing' }
  if (hydration === 'pending') return { status: 'loading' }
  if (hydration === 'failed') return { status: 'unavailable' }
  if (row == null) return { status: 'missing' }
  if (row.settings == null) return { status: 'uninitialized' }

  const stored = storySettingsSchema.safeParse(row.settings)
  if (!stored.success) return { status: 'corrupt' }

  return {
    status: 'ready',
    settings: stored.data,
    definition: definitionStateOf(row.definition),
    story: {
      title: row.title,
      description: row.description,
      tags: row.tags,
      accentColor: row.accentColor,
      status: row.status,
      favorite: row.favorite,
    },
  }
}
