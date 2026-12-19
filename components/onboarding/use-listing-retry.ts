import { useCallback, useEffect, useState } from 'react'

import { installedModelsStore } from '@/lib/stores'

/** Whether a failed listing has a refusal to restore: Step 4, on a curated pick. */
export function listingRetryActive(step: number, group: 'curated' | 'provider'): boolean {
  return step === 4 && group === 'curated'
}

type ListingRetry = {
  active: boolean
  /** `useInstalledModels`' reading: the newest scan failed and none is in flight. */
  listingFailed: boolean
  refresh: () => void
  /** The scan the user's retry began ended in a failed listing. */
  onFailed: () => void
}

/**
 * Wraps `refresh` so the user's own retry reports a failed scan. Only that scan counts: a failure
 * from any other scan, before or after, leaves the step's refusal to Finish.
 */
export function useListingRetry({
  active,
  listingFailed,
  refresh,
  onFailed,
}: ListingRetry): () => void {
  const { landed } = installedModelsStore.useRefreshes()
  // The retry's scan token, until a scan at or after it has landed.
  const [pending, setPending] = useState<number | null>(null)

  const retry = useCallback(() => {
    refresh()
    setPending(installedModelsStore.getRefreshes().newest)
  }, [refresh])

  const settled = pending !== null && (!active || landed >= pending)
  useEffect(() => {
    if (!settled) return
    setPending(null)
    if (active && listingFailed) onFailed()
  }, [settled, active, listingFailed, onFailed])

  return retry
}
