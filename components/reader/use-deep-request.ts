import { useCallback, useSyncExternalStore } from 'react'

import { isDeepRequested, onDeepRequestsChanged, setDeepRequested } from '@/lib/probe'

export type DeepRequestControl = { requested: boolean; onChange: (next: boolean) => void }

/** The branch's deep request, heard as a turn spends it. `onChange` is stable for a branch. */
export function useDeepRequest(branchId: string): DeepRequestControl {
  const read = () => isDeepRequested(branchId)
  const requested = useSyncExternalStore(onDeepRequestsChanged, read, read)
  const onChange = useCallback((next: boolean) => setDeepRequested(branchId, next), [branchId])
  return { requested, onChange }
}
