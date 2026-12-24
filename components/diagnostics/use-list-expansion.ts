import { useState } from 'react'

import { useTier } from '@/hooks/use-tier'

type ExpansionSlot = { expandedId: string | null; focusId: string | null }

/** The slot without the arrival still to land in it, nor the row that arrival opened. */
export function withoutPendingFocus<S extends ExpansionSlot>(slot: S): S {
  if (slot.focusId === null) return slot
  const expandedId = slot.expandedId === slot.focusId ? null : slot.expandedId
  return { ...slot, focusId: null, expandedId }
}

/**
 * A hub tab's open row and arrival focus, as `HubRowList`'s props. Tablet and desktop keep the open
 * row in the tab's slot; a phone's Sheet is the tab's own, so it never reopens with the hub.
 */
export function useListExpansion<T, S extends ExpansionSlot>({
  items,
  keyOf,
  slot,
  setSlot,
}: {
  /** The rows the list shows: a phone Sheet ends with its row. */
  items: readonly T[]
  keyOf: (item: T) => string
  slot: S
  setSlot: (update: (slot: S) => S) => void
}) {
  const phone = useTier() === 'phone'
  const [phoneExpandedId, setPhoneExpandedId] = useState<string | null>(null)
  // Ends with its row and with the phone tier: either one's return would otherwise reopen the Sheet.
  if (
    phoneExpandedId !== null &&
    (!phone || !items.some((item) => keyOf(item) === phoneExpandedId))
  ) {
    setPhoneExpandedId(null)
  }
  return {
    expandedId: phone ? phoneExpandedId : slot.expandedId,
    onExpandedChange: (id: string | null) => {
      if (phone) setPhoneExpandedId(id)
      else setSlot((current) => ({ ...current, expandedId: id }))
    },
    focusId: slot.focusId,
    onFocusDone: () => {
      if (phone) setPhoneExpandedId(slot.focusId)
      // The arrival also opened its row in the slot, which on phone is the Sheet's to show.
      setSlot((current) => ({
        ...current,
        focusId: null,
        expandedId: phone ? null : current.expandedId,
      }))
    },
  }
}
