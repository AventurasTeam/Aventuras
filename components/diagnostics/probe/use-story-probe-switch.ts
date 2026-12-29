import { useStorySettings } from './use-story-settings'

export type ProbeSwitch = 'on' | 'off'

/** Null until the story's row is in the stories store. */
export function useStoryProbeSwitch(storyId: string): ProbeSwitch | null {
  const read = useStorySettings(storyId)
  if (read.status === 'pending') return null
  return read.status === 'ready' && read.settings.probe_mode_active ? 'on' : 'off'
}
