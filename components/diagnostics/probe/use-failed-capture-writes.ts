import { useSyncExternalStore } from 'react'

import { failedCaptureWrites, onCapturesChanged } from '@/lib/probe'

/** The story's capture writes that failed in a row, each one's change heard as it happens. */
export function useFailedCaptureWrites(storyId: string | null): number {
  const read = () => (storyId === null ? 0 : failedCaptureWrites(storyId))
  return useSyncExternalStore(onCapturesChanged, read, read)
}
