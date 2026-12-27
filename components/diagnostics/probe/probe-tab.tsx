import type { ReactElement } from 'react'
import { View } from 'react-native'

import { diagnosticsHubStore } from '@/lib/stores'

import { ProbeListPane } from './probe-list-pane'
import { useStandingRefresh } from './use-standing-replies'

export function ProbeTab(): ReactElement | null {
  // Once for the tab: every reader of the standing facts under it shares this one.
  useStandingRefresh()
  const selection = diagnosticsHubStore.useHub((state) => state.selection)
  if (selection.status !== 'ready') return null
  return (
    <View className="flex-1">
      <ProbeListPane storyId={selection.storyId} branchId={selection.branchId} />
    </View>
  )
}
