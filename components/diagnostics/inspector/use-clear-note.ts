import { useEffect } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { diagnosticsHubStore } from '@/lib/stores'

import { clearNote } from './turns-slot'
import { pickedBranchId } from './use-branch-turns'

/**
 * Takes the aged-out note down once `branchId` is no longer the picked branch: the note is about a
 * selection of that branch's. Does nothing in a covered hub.
 */
export function useClearNote(branchId: string | null): void {
  const focused = useIsRouteFocused()
  useEffect(() => {
    if (!focused) return undefined
    // On the way out, not in: a story pick unmounts the tab, and a mount may raise a note itself.
    return () => {
      if (pickedBranchId(diagnosticsHubStore.getHub()) === branchId) return
      diagnosticsHubStore.setSlot('turns', clearNote)
    }
  }, [branchId, focused])
}
