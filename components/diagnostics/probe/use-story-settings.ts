import { useMemo } from 'react'

import { storySettingsSchema, type StorySettings } from '@/lib/db'
import { storiesStore } from '@/lib/stores'

export type StorySettingsRead =
  /** The stories store holds no row for the story. */
  | { status: 'pending' }
  /** Never written, or stored and not parseable. */
  | { status: 'unreadable' }
  | { status: 'ready'; settings: StorySettings }

function readOf(settings: StorySettings | null | undefined): StorySettingsRead {
  if (settings === undefined) return { status: 'pending' }
  // The column's type is a cast, so only a parse vouches for the value.
  const parsed = storySettingsSchema.safeParse(settings)
  return parsed.success ? { status: 'ready', settings: parsed.data } : { status: 'unreadable' }
}

/** Any story's stored settings, parsed: the hub reads stories that aren't open. */
export function useStorySettings(storyId: string): StorySettingsRead {
  const settings = storiesStore.useStories(
    (s) => s.rows.find((row) => row.id === storyId)?.settings,
  )
  return useMemo(() => readOf(settings), [settings])
}
