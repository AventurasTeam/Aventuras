import type { ReactElement } from 'react'
import { View } from 'react-native'

import { diagnosticsHubStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { OpenedCapture } from './opened-capture'
import { ProbeListPane } from './probe-list-pane'
import { useStandingRefresh } from './use-standing-replies'

export function ProbeTab(): ReactElement | null {
  // Once for the tab: every reader of the standing facts under it shares this one.
  useStandingRefresh()
  const selection = diagnosticsHubStore.useHub((state) => state.selection)
  const open = diagnosticsHubStore.useHub((state) => state.slots.probe.open)
  if (selection.status !== 'ready') return null
  const { storyId, branchId } = selection
  const opened = open?.kind === 'capture' && open.branchId === branchId ? open : null
  const covered = opened !== null
  return (
    <View className="flex-1">
      {/* Hidden, not unmounted: Back returns to the same place in the list. */}
      <View
        className={cn('min-h-0 flex-1', covered && 'hidden')}
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
      >
        <ProbeListPane storyId={storyId} branchId={branchId} />
      </View>
      {opened !== null ? <OpenedCapture open={opened} /> : null}
    </View>
  )
}
