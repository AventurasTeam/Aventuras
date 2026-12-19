import { useCallback, useEffect, useState } from 'react'

import { installedModelsStore } from '@/lib/stores'

import type { OnboardingStep } from './onboarding-machine'

/** Whether a failed listing has a refusal to restore: Step 4, on a curated pick. */
export function listingRetryActive(step: OnboardingStep, group: 'curated' | 'provider'): boolean {
  return step === 4 && group === 'curated'
}

type ListingRetry = {
  active: boolean
  /** `useInstalledModels`' reading: the newest scan failed and none is in flight. */
  listingFailed: boolean
  refresh: () => void
  /** A scan landing at or after the user's retry left the listing failed. */
  onFailed: () => void
}

/**
 * Wraps `refresh` so a scan failing at or after the user's retry, a superseding one included,
 * reports it; a failure before the retry, or once `active` ends, does not.
 */
export function useListingRetry({
  active,
  listingFailed,
  refresh,
  onFailed,
}: ListingRetry): () => void {
  const { landed } = installedModelsStore.useRefreshes()
  // The retry's scan token, until a scan at or after it has landed or `active` ends.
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
