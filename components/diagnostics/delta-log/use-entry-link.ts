import { CommonActions, NavigationContext, NavigationRouteContext } from '@react-navigation/native'
import { useRouter } from 'expo-router'
import { useCallback, useContext, useMemo, type ContextType } from 'react'

import { readerHref } from '@/components/reader/reader-href'
import { linkParams } from '@/hooks/use-surface-navigate'
import { currentStoryStore, diagnosticsHubStore } from '@/lib/stores'

import { readerBeneath, type HubStackRoute } from './readers-beneath'

/** The press that returns to an entry in the reader beneath this hub; null where there is none. */
export type EntryLink = (branchId: string, entryId: string) => (() => void) | null

type Navigation = NonNullable<ContextType<typeof NavigationContext>>

type HubStack = {
  readonly navigation: Navigation
  readonly routes: readonly HubStackRoute[]
  readonly index: number
  readonly hubKey: string
  readonly openBranchId: string | null
}

// `_focusTick` keys a memo of the answer: the stack moves under a covered hub and tells it nothing.
function hubStackNow(
  navigation: Navigation | undefined,
  hubKey: string | undefined,
  _focusTick: number,
): HubStack | null {
  if (navigation === undefined || hubKey === undefined) return null
  const { routes, index } = navigation.getState()
  const openBranchId = currentStoryStore.getCurrentStory()?.branchId ?? null
  return { navigation, routes, index, hubKey, openBranchId }
}

function readerIn(stack: HubStack | null, branchId: string): number | null {
  // A reader opens its story on mount alone: one whose story isn't open would show without it.
  if (stack === null || stack.openBranchId !== branchId) return null
  return readerBeneath(stack.routes, stack.hubKey, branchId)
}

export function useEntryLink(): EntryLink {
  // useContext, not useNavigation or useRoute: those throw outside a navigator (a story, a portal).
  const navigation = useContext(NavigationContext)
  const hubKey = useContext(NavigationRouteContext)?.key
  const router = useRouter()
  const focusTick = diagnosticsHubStore.useHub((state) => state.focusTick)
  const shown = useMemo(
    () => hubStackNow(navigation, hubKey, focusTick),
    [navigation, hubKey, focusTick],
  )
  return useCallback<EntryLink>(
    (branchId, entryId) => {
      if (readerIn(shown, branchId) === null) return null
      return () => {
        const stack = hubStackNow(navigation, hubKey, focusTick)
        const reader = readerIn(stack, branchId)
        if (stack === null || reader === null) return
        // A dismiss counts from the top screen, so it is only this hub's to send from there.
        if (stack.routes[stack.index]?.key !== stack.hubKey) return
        const route = stack.routes[reader]
        const params = linkParams(route, readerHref(branchId, entryId))
        if (route.key === undefined || params === null) return
        stack.navigation.dispatch({ ...CommonActions.setParams(params), source: route.key })
        router.dismiss(stack.index - reader)
      }
    },
    [shown, navigation, hubKey, focusTick, router],
  )
}
