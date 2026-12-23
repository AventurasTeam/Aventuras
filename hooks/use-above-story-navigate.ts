import { NavigationContext } from '@react-navigation/native'
import { useRouter, type Href } from 'expo-router'
import { useContext } from 'react'

import { branchesStore, currentStoryStore } from '@/lib/stores'

import { surfaceOnStoryStack } from './story-stack'
import { useSurfaceNavigate } from './use-surface-navigate'

/**
 * Opens App Settings or the hub: pops back to one on the story's stack (`story`, else the open one),
 * else pushes, since popping to one off that stack would leave the story past both leave guards
 * (principles.md → Stack-aware Return). With no story it pops back.
 */
export function useAboveStoryNavigate(
  story: { storyId: string; branchId: string } | undefined,
): (path: string, routeNames: ReadonlySet<string>) => void {
  // useContext, not useNavigation: the latter throws outside a navigator (e.g. Storybook).
  const navigation = useContext(NavigationContext)
  const router = useRouter()
  const surfaceNavigate = useSurfaceNavigate()
  return (path, routeNames) => {
    const scope = story ?? currentStoryStore.getCurrentStory()
    const routes = navigation?.getState()?.routes ?? []
    if (
      scope == null ||
      surfaceOnStoryStack(
        routes,
        routeNames,
        scope.storyId,
        scope.branchId,
        branchesStore.getBranches(scope.storyId),
      )
    ) {
      surfaceNavigate(path)
      return
    }
    router.push(path as Href)
  }
}
