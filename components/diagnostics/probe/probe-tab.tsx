import { useState, type ReactElement } from 'react'
import { Platform, View, type LayoutChangeEvent } from 'react-native'

import { diagnosticsHubStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { NoCapture } from './no-capture'
import { OpenedCapture } from './opened-capture'
import { ProbeListPane } from './probe-list-pane'
import { useMissingCapture } from './use-missing-capture'
import { useProbeArrival } from './use-probe-arrival'
import { useStandingRefresh } from './use-standing-replies'

export function ProbeTab(): ReactElement | null {
  // Once for the tab: every reader of the standing facts under it shares this one.
  useStandingRefresh()
  // Above the return: with no story selected, an arrival still held has to be consumed.
  const arriving = useProbeArrival()
  const selection = diagnosticsHubStore.useHub((state) => state.selection)
  const open = diagnosticsHubStore.useHub((state) => state.slots.probe.open)
  const ready = selection.status === 'ready' ? selection : null
  const standing = ready !== null && open?.branchId === ready.branchId ? open : null
  useMissingCapture(standing?.kind === 'missing' ? standing : null, ready?.storyId ?? null)
  // Kept while covered: phone gives an opened capture the hub's rows too, and a list that grew by
  // them would lose its place at the end.
  const [listHeight, setListHeight] = useState<number>()
  if (ready === null) return null
  const { storyId, branchId } = ready
  const here = arriving ? null : standing
  // Hidden for an arrival too: the list would flash up for the length of two short reads.
  const covered = arriving || here !== null
  // A browser holds the cards in view as rows change above them only in a list with a layout.
  const web = Platform.OS === 'web'
  const measure = ({ nativeEvent }: LayoutChangeEvent) => {
    const { height } = nativeEvent.layout
    // 0 is a hub under another screen, taken out of the layout with its list.
    if (!covered && height > 0) setListHeight(height)
  }
  return (
    <View className="flex-1">
      {/* Hidden, not unmounted: Back returns to the same place in the list. */}
      <View
        className={cn('min-h-0 flex-1', covered && (web ? 'invisible absolute inset-0' : 'hidden'))}
        style={web && covered ? { height: listHeight } : undefined}
        onLayout={web ? measure : undefined}
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
      >
        <ProbeListPane storyId={storyId} branchId={branchId} />
      </View>
      {here?.kind === 'capture' ? <OpenedCapture open={here} /> : null}
      {here?.kind === 'missing' ? <NoCapture missing={here} /> : null}
    </View>
  )
}
