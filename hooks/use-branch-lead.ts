import { skipToken, useQuery, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { createContext, useContext, useMemo } from 'react'

import { countLeadlessBranches, db, readBranchCharacters, type Entity } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { entitiesStore, generationStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { useInvalidateOnFocus } from './use-invalidate-on-focus'

export type BranchLeadRead = {
  status: 'pending' | 'ready' | 'failed'
  /** The one flagged character, whatever its status; null with none or two. */
  lead: Entity | null
  /** Every character of the branch, whatever its status. */
  characters: readonly Entity[]
  retry: () => void
}

export type BranchLeadReads = {
  characters: (branchId: string) => Promise<readonly Entity[]>
  leadlessBranches: (storyId: string, exceptBranchId: string) => Promise<number>
}

const readsFromDb: BranchLeadReads = {
  characters: (branchId) => readBranchCharacters(branchId, db),
  leadlessBranches: (storyId, exceptBranchId) => countLeadlessBranches(storyId, exceptBranchId, db),
}

export const BranchLeadReadContext = createContext<BranchLeadReads>(readsFromDb)

/**
 * Swaps the two reads for stories, which have no app database. They aren't in a query key, so keep
 * one value per QueryClient; a gorhom Sheet's content doesn't see a provider outside it.
 */
export const BranchLeadReadProvider = BranchLeadReadContext.Provider

const LEAD_KEY = 'branch-lead'
const NO_CHARACTERS: readonly Entity[] = []

/** Every read of the branch's lead, or of every branch's with none named. */
export function branchLeadQueryKey(branchId?: string): QueryKey {
  return branchId === undefined ? [LEAD_KEY] : [LEAD_KEY, branchId]
}

/** For every writer of a lead, whichever way its write ended. Resolves once the re-read has too. */
export function refreshBranchLead(client: QueryClient, branchId?: string): Promise<void> {
  return client.invalidateQueries({ queryKey: branchLeadQueryKey(branchId) })
}

// A lead set, or a character added or deleted, in World or the peek settles nothing: the loaded
// rows it patches, after its commit, are the only signal.
function charactersSignature(rows: ReadonlyMap<string, Entity>): string {
  const characters = [...rows.values()].filter((row) => row.kind === 'character')
  return JSON.stringify(
    characters.map(({ id, name, status, isLead }) => [id, name, status, isLead]),
  )
}

// Logs from the shared fetch, since every mounted observer receives the same error.
async function readLogged(
  read: BranchLeadReads['characters'],
  branchId: string,
): Promise<readonly Entity[]> {
  try {
    return await read(branchId)
  } catch (error) {
    logger.warn('app.branch_lead_read_failed', { branchId, error: messageOf(error) })
    throw error
  }
}

/** The branch's lead and characters, from the database, so its story needn't be open. */
export function useBranchLead(branchId: string | null): BranchLeadRead {
  const reads = useContext(BranchLeadReadContext)
  const settleCount = generationStore.useGeneration((s) => s.settleCount)
  const signature = entitiesStore.useEntities(branchId, charactersSignature)
  const { data, status, refetch } = useQuery({
    queryKey: [LEAD_KEY, branchId, settleCount, signature],
    queryFn: branchId === null ? skipToken : () => readLogged(reads.characters, branchId),
    // The signature can repeat, and what is cached under it can be older or newer than the database.
    staleTime: 0,
    // A settle or a write moves the key: the last read stands meanwhile, but only this branch's.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === branchId ? previous : undefined,
  })
  return useMemo(() => {
    const retry = () => {
      // `refetch` runs a disabled query too, and would leave it reading `failed`.
      if (branchId !== null) void refetch()
    }
    // Before `data`: a refetch that fails over cached rows leaves them there.
    if (status === 'error')
      return { status: 'failed', lead: null, characters: NO_CHARACTERS, retry }
    if (data === undefined)
      return { status: 'pending', lead: null, characters: NO_CHARACTERS, retry }
    const flagged = data.filter((row) => row.isLead === 1)
    return {
      status: 'ready',
      lead: flagged.length === 1 ? flagged[0] : null,
      characters: data,
      retry,
    }
  }, [branchId, data, status, refetch])
}

/** Reads the branch's lead again each time the calling screen comes back into focus. */
export function useRefetchBranchLeadOnFocus(branchId: string | null): void {
  useInvalidateOnFocus(branchId === null ? null : branchLeadQueryKey(branchId))
}
