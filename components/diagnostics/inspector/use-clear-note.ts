import { useEffect, useRef } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { diagnosticsHubStore } from '@/lib/stores'

import { clearNote } from './turns-slot'
import { pickedBranchId } from './use-branch-turns'

/**
 * Takes the aged-out note down once `branchId` is no longer the picked branch, or the tab is left.
 * Does nothing in a covered hub, whose note is the hub on top's to show.
 */
export function useClearNote(branchId: string | null): void {
  const focused = useIsRouteFocused()
  const onTop = useRef(focused)
  // Both on the way out, never in: a mount may raise a note itself.
  useEffect(() => {
    onTop.current = focused
    if (!focused) return undefined
    return () => {
      if (pickedBranchId(diagnosticsHubStore.getHub()) === branchId) return
      diagnosticsHubStore.setSlot('turns', clearNote)
    }
  }, [branchId, focused])
  useEffect(
    () => () => {
      if (onTop.current) diagnosticsHubStore.setSlot('turns', clearNote)
    },
    [],
  )
}
