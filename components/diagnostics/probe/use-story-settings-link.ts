import { storySettingsTabHref } from '@/components/app-settings/settings-links'
import { useSurfaceNavigate } from '@/hooks/use-surface-navigate'

/** Back to the story's Story Settings · Memory when it is beneath the hub, else a push of it. */
export function useStorySettingsLink(storyId: string): () => void {
  const navigate = useSurfaceNavigate()
  return () => navigate(storySettingsTabHref(storyId, 'memory'))
}
