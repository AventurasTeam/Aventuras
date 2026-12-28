import {
  useNavigation,
  useRoute,
  type NavigationProp,
  type ParamListBase,
  type RouteProp,
} from '@react-navigation/native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useEffect, type ReactElement } from 'react'

import { AppActionsMenu } from '@/components/compounds/app-actions-menu'
import { HubView } from '@/components/diagnostics/hub-view'
import { useMissingCaptureEndsWithHub } from '@/components/diagnostics/probe/use-missing-capture'
import { useProbeArrivalRelease } from '@/components/diagnostics/probe/use-probe-arrival'
import { HUB_TABS, pushedBackOf } from '@/components/diagnostics/tabs'
import { useHubParams, type HubRouteParams } from '@/components/diagnostics/use-hub-params'
import { useAboveStoryNavigate } from '@/hooks/use-above-story-navigate'
import { useDiagnosticsGate } from '@/hooks/use-diagnostics-gate'
import { useMasterDetailBack } from '@/hooks/use-master-detail-back'
import { useOverlaySurface } from '@/hooks/use-overlay-surface'
import { db } from '@/lib/db'
import { diagnosticsHubStore, rehydrateStories } from '@/lib/stores'

export default function DiagnosticsHubRoute(): ReactElement {
  const router = useRouter()
  const navigation = useNavigation<NavigationProp<ParamListBase>>()
  // The route's own params, decoded once by the path parser, as App Settings reads its link's.
  const params = useRoute<RouteProp<Record<string, HubRouteParams | undefined>>>().params ?? {}
  // `navigation.setParams`, not `router.setParams`: this handle is bound to this route, where the
  // global router targets whichever one is focused.
  const clearParams = useCallback(() => {
    navigation.setParams({ branch: undefined, story: undefined })
  }, [navigation])
  const enabled = useDiagnosticsGate().effectiveEnabled
  useHubParams(params, clearParams, db, enabled)
  // Here too: the shell mounts no tab to hold one while its branch is being read.
  useProbeArrivalRelease()
  useMissingCaptureEndsWithHub()

  useOverlaySurface()
  // The story picker lists every story with a current branch, on a deep link too.
  useEffect(() => {
    void rehydrateStories(db)
  }, [])
  useFocusEffect(
    useCallback(() => {
      diagnosticsHubStore.bumpFocusTick()
    }, []),
  )

  const pushed = diagnosticsHubStore.useHub((state) => pushedBackOf(state, HUB_TABS) != null)
  useMasterDetailBack(enabled && pushed, () =>
    pushedBackOf(diagnosticsHubStore.getHub(), HUB_TABS)?.stepBack(),
  )

  const openAboveStory = useAboveStoryNavigate()

  return (
    <HubView
      entries={HUB_TABS}
      enabled={enabled}
      onLeave={() => router.back()}
      onOpenSettings={openAboveStory}
      actions={<AppActionsMenu beforeLeaveStory={null} />}
    />
  )
}
