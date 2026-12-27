import { storySettingsSchema } from '@/lib/db'
import { storiesStore } from '@/lib/stores'

export type ProbeSwitch = 'on' | 'off'

/** Null until the story's row is in the stories store. */
export function useStoryProbeSwitch(storyId: string): ProbeSwitch | null {
  const settings = storiesStore.useStories(
    (s) => s.rows.find((row) => row.id === storyId)?.settings,
  )
  if (settings === undefined) return null
  // The column's type is a cast, so only a parse vouches for the value.
  const parsed = storySettingsSchema.safeParse(settings)
  return parsed.success && parsed.data.probe_mode_active ? 'on' : 'off'
}
