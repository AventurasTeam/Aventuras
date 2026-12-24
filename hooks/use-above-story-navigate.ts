import { NavigationContext } from '@react-navigation/native'
import { useRouter, type Href } from 'expo-router'
import { useContext } from 'react'

import { branchesStore, currentStoryStore } from '@/lib/stores'

import { surfaceOnStoryStack } from './story-stack'
import { useSurfaceNavigate } from './use-surface-navigate'

/**
 * Opens App Settings or the hub: pops back if on `story`'s stack (default: the open one) or with no
 * story, else pushes: popping off-stack skips leave guards (principles.md → Stack-aware Return).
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
