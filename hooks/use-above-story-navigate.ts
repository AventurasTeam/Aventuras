import { NavigationContext } from '@react-navigation/native'
import { useRouter, type Href } from 'expo-router'
import { useContext } from 'react'

import { APP_SETTINGS_ROUTE_NAMES } from '@/components/app-settings/settings-links'
import { branchesStore, currentStoryStore } from '@/lib/stores'

import { DIAGNOSTICS_HUB_ROUTE_NAMES, surfaceOnStoryStack } from './story-stack'
import { useSurfaceNavigate } from './use-surface-navigate'

const ROUTE_NAMES = {
  '/settings': APP_SETTINGS_ROUTE_NAMES,
  '/diagnostics': DIAGNOSTICS_HUB_ROUTE_NAMES,
} as const

type AboveStoryPath = keyof typeof ROUTE_NAMES

/** A link to App Settings or the hub, or to `P` alone. */
export type AboveStoryHref<P extends AboveStoryPath = AboveStoryPath> = P | `${P}?${string}`

/**
 * Opens App Settings or the hub: pops back to one on the open story's stack, or to any with no story
 * open, else pushes: popping off-stack skips leave guards (principles.md → Stack-aware Return).
 */
export function useAboveStoryNavigate(): (href: AboveStoryHref) => void {
  // useContext, not useNavigation: the latter throws outside a navigator (e.g. Storybook).
  const navigation = useContext(NavigationContext)
  const router = useRouter()
  const surfaceNavigate = useSurfaceNavigate()
  return (href) => {
    const [path] = href.split('?') as [AboveStoryPath]
    const open = currentStoryStore.getCurrentStory()
    const routes = navigation?.getState()?.routes ?? []
    if (
      open == null ||
      surfaceOnStoryStack(
        routes,
        ROUTE_NAMES[path],
        open.storyId,
        open.branchId,
        branchesStore.getBranches(open.storyId),
      )
    ) {
      surfaceNavigate(href)
      return
    }
    router.push(href as Href)
  }
}
