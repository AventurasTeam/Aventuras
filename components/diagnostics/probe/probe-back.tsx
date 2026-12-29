import type { ReactElement } from 'react'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { formatEntryRef } from '@/lib/entry-refs'
import {
  diagnosticsHubStore,
  withListShown,
  withSimulateLeft,
  type HubState,
  type ProbeSlot,
} from '@/lib/stores'

import type { HubTabEntry } from '../tabs'

function isPushed({ selection, slots }: HubState): boolean {
  const { open } = slots.probe
  return open !== null && selection.status === 'ready' && selection.branchId === open.branchId
}

// From the slot alone: an evicted, damaged or still-opening capture keeps its number.
function ProbeSubtitle(): ReactElement | null {
  const entryNumber = diagnosticsHubStore.useHub(
    (state) => state.slots.probe.open?.entryNumber ?? null,
  )
  if (entryNumber === null) return null
  return (
    // The shell's `leading-none` is shorter than the font, and one line clips what hangs out of it.
    <Text numberOfLines={1} className="shrink !leading-[20px]">
      {`${formatEntryRef(entryNumber)}${LABEL_SLACK}`}
    </Text>
  )
}

function withStepBack(slot: ProbeSlot): ProbeSlot {
  const inspected = withSimulateLeft(slot)
  // The same slot: no simulate step stood.
  return inspected === slot ? withListShown(slot) : inspected
}

/** What stands open, a capture or a turn with none, pushed at every tier. */
export const probeBack: NonNullable<HubTabEntry['back']> = {
  isPushed,
  stepBack: () => diagnosticsHubStore.setSlot('probe', withStepBack),
  Subtitle: ProbeSubtitle,
}
