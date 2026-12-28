import { useCallback, useLayoutEffect, useRef } from 'react'

import { useAboveStoryNavigate } from '@/hooks/use-above-story-navigate'
import { db } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, entriesStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { runGuarded } from './set-window'

/**
 * ReaderSurfaceProps['onOpenProbe']: opens the hub on the capture behind the entry's turn. Settles,
 * never rejects, and keeps one identity while `branchId` and `guard` do.
 */
export function useOpenProbe({
  branchId,
  guard,
}: {
  branchId: string
  guard: (proceed: () => void) => void
}): (entryId: string) => Promise<void> {
  const navigate = useAboveStoryNavigate()
  // The hook promises no stable identity, and every row's memo compares this callback.
  const navigateRef = useRef(navigate)
  useLayoutEffect(() => {
    navigateRef.current = navigate
  })
  return useCallback(
    async (entryId: string): Promise<void> => {
      runGuarded(
        guard,
        () => {
          const entry = entriesStore.getById(branchId, entryId)
          if (entry == null) {
            logger.warn('reader.open_probe_entry_missing', { branchId, entryId })
            return
          }
          // First, so the hub opens on the arrival; and no query, which would drop it.
          void diagnosticsHubStore.arrive(
            { tab: 'probe', branchId, entryId, entryNumber: entry.position },
            db,
          )
          navigateRef.current('/diagnostics')
        },
        (error) => {
          // The arrival was made before the navigate: left held, the next hub would land on it.
          const held = diagnosticsHubStore.getHub().arrival
          if (held?.tab === 'probe' && held.branchId === branchId && held.entryId === entryId) {
            diagnosticsHubStore.consumeArrival(held)
          }
          logger.error('reader.open_probe_failed', {
            branchId,
            entryId,
            error: messageOf(error),
          })
          toast.error(t('reader:entryCard.openProbeFailed'))
        },
      )
    },
    [branchId, guard],
  )
}
