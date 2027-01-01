import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { logger } from '@/lib/diagnostics'
import { generationStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

export type BranchRead<T> = {
  /** The branch's last good read, null before one lands; never another branch's. */
  data: T | null
  /** The last read to settle failed; `data` stays what the last good one brought. */
  failed: boolean
  /**
   * A read of the key as it stands (branch, deps, settle count) has settled; false while hidden.
   * Perhaps one from before the tab was hidden, outdated by a write that settles nothing.
   */
  current: boolean
}

type HeldRead<T> = Pick<BranchRead<T>, 'data' | 'failed'> & { branchId: string }

/** Each read by its name in the query key, with the kind its failure logs. */
const FAILURE_KIND = {
  'classifier-panel': 'app.classifier_panel_read_failed',
  'piggyback-record': 'app.piggyback_record_read_failed',
} as const

type BranchReadName = keyof typeof FAILURE_KIND

type BranchReadInput<T> = {
  name: BranchReadName
  branchId: string
  /** What the read depends on besides the branch. */
  deps?: readonly (string | number | boolean)[]
  /** The tab holding the reader is shown. */
  active: boolean
  read: () => Promise<T>
}

const NO_DEPS: readonly (string | number | boolean)[] = []

// Logs from the shared fetch, since every mounted observer receives the same error.
async function readLogged<T>(
  read: () => Promise<T>,
  name: BranchReadName,
  branchId: string,
): Promise<T> {
  try {
    return await read()
  } catch (error) {
    logger.warn(FAILURE_KIND[name], { branchId, error: messageOf(error) })
    throw error
  }
}

/**
 * A branch's read for a Story Settings tab: again on each settle, on a changed dep and on each
 * return to the shown, focused tab. Hidden, it neither reads nor rerenders on a settle.
 */
export function useBranchRead<T>({
  name,
  branchId,
  deps = NO_DEPS,
  active,
  read,
}: BranchReadInput<T>): BranchRead<T> {
  const focused = useIsRouteFocused()
  const shown = active && focused
  const settleCount = generationStore.useGeneration((s) => (shown ? s.settleCount : null))
  const { data, status } = useQuery({
    queryKey: [name, branchId, deps, settleCount],
    queryFn: () => readLogged(read, name, branchId),
    enabled: shown,
    // The client never goes stale, and not every write settles (a live turn's entries): a return
    // reads again.
    staleTime: 0,
  })

  // Held by branch, so a pending read blanks nothing and another branch's never shows. The status
  // decides, not `data`: a refetch that fails over cached data leaves both.
  const [held, setHeld] = useState<HeldRead<T> | null>(null)
  let kept = held?.branchId === branchId ? held : null
  const current = status !== 'pending'
  if (current) {
    const failed = status === 'error'
    const landed = data === undefined ? (kept?.data ?? null) : data
    if (kept === null || kept.failed !== failed || kept.data !== landed) {
      kept = { branchId, data: landed, failed }
    }
  }
  if (kept !== held) setHeld(kept)

  return { data: kept?.data ?? null, failed: kept?.failed ?? false, current }
}
