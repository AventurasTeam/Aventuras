import { skipToken, useQuery } from '@tanstack/react-query'
import { useContext } from 'react'

import { BranchLeadReadContext, type BranchLeadReads } from '@/hooks/use-branch-lead'
import { useInvalidateOnFocus } from '@/hooks/use-invalidate-on-focus'
import { logger } from '@/lib/diagnostics'
import { generationStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

const LEADLESS_KEY = 'leadless-branches'

async function readLogged(
  read: BranchLeadReads['leadlessBranches'],
  storyId: string,
  branchId: string,
): Promise<number> {
  try {
    return await read(storyId, branchId)
  } catch (error) {
    logger.warn('app.leadless_branches_read_failed', { storyId, error: messageOf(error) })
    throw error
  }
}

/**
 * How many of the story's other branches have no lead, read only while `enabled`. Null until the
 * read lands, and when it failed.
 */
export function useLeadlessBranchCount({
  storyId,
  branchId,
  enabled,
}: {
  storyId: string
  branchId: string | null
  enabled: boolean
}): number | null {
  const reads = useContext(BranchLeadReadContext)
  const settleCount = generationStore.useGeneration((s) => s.settleCount)
  useInvalidateOnFocus([LEADLESS_KEY, storyId])
  const { data, status } = useQuery({
    queryKey: [LEADLESS_KEY, storyId, branchId, settleCount],
    queryFn:
      branchId === null ? skipToken : () => readLogged(reads.leadlessBranches, storyId, branchId),
    enabled,
    // The focus event misses a fresh mount, whose panel comes after it, and a branch deleted or
    // given a lead elsewhere moves no key.
    staleTime: 0,
  })
  // By the status: a re-read that fails leaves the old count in `data`.
  return enabled && status === 'success' ? data : null
}
