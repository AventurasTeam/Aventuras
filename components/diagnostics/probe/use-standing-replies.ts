import { useQueries, useQueryClient, type UseQueryOptions } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'

import { diagnosticsHubStore, generationStore } from '@/lib/stores'

import type { StandingFacts } from './standing'
import { useDeltaLogRefresh } from '../delta-log/use-delta-log-refresh'
import { boundariesKey, boundariesQuery, type BoundariesRead } from '../turn-boundaries-query'
import { useHubDiagnostics } from '../use-hub-diagnostics'

type Reads = StandingFacts['reads']
type BoundariesOptions = UseQueryOptions<
  BoundariesRead,
  Error,
  BoundariesRead,
  readonly (string | null)[]
>

// Ids go through a selector as one string: the stores' own maps and lists change on every phase
// and every refresh of the selection, and no id holds a space.
const idsIn = (joined: string): readonly string[] => (joined === '' ? [] : joined.split(' '))

/**
 * A `combine` that returns its last map while no branch's read has changed. A list of the reads
 * would keep its identity too, but by TanStack walking every entry of every branch.
 */
function combineReads(branchIds: readonly string[]) {
  let last: Reads | null = null
  return (results: readonly { data: BoundariesRead | undefined }[]): Reads => {
    const reads: Reads = new Map(branchIds.map((id, index) => [id, results[index]?.data ?? null]))
    const held = last
    if (held !== null && branchIds.every((id) => held.get(id) === reads.get(id))) return held
    last = reads
    return reads
  }
}

/** The selected story's branches; none until one is ready. */
function useBranchIds(): readonly string[] {
  const branchKey = diagnosticsHubStore.useHub(({ selection }) =>
    selection.status === 'ready' ? selection.branches.map((branch) => branch.id).join(' ') : '',
  )
  return useMemo(() => idsIn(branchKey), [branchKey])
}

/**
 * What decides `Not in the story now`, over every branch of the selected story. A caller gets no
 * refresh of its own: the tab mounts `useStandingRefresh` once.
 */
export function useStandingFacts(): StandingFacts {
  const branchIds = useBranchIds()
  const combine = useMemo(() => combineReads(branchIds), [branchIds])
  const reads = useQueries({
    queries: branchIds.map((branchId): BoundariesOptions => boundariesQuery(branchId)),
    combine,
  })

  const liveKey = generationStore.useGeneration((state) =>
    [...state.txState.runs.values()].map((run) => run.actionId).join(' '),
  )
  const liveActionIds = useMemo(() => new Set(idsIn(liveKey)), [liveKey])

  const captures = useHubDiagnostics((state) => state.turnCaptures)
  const endedAt = useMemo(
    () =>
      new Map(
        captures.flatMap((run) =>
          run.endedAt === undefined ? [] : [[run.actionId, run.endedAt] as const],
        ),
      ),
    [captures],
  )

  return useMemo(() => ({ reads, liveActionIds, endedAt }), [reads, liveActionIds, endedAt])
}

/** Keeps the reads behind `useStandingFacts` current; for the tab body alone, as each mount reads. */
export function useStandingRefresh(): void {
  const client = useQueryClient()
  const branchIds = useBranchIds()
  const refresh = useCallback(() => {
    for (const branchId of branchIds) {
      const own = { queryKey: boundariesKey(branchId), exact: true }
      // Cancel first: with no data yet, a refetch alone joins a read that may predate the write.
      void client.cancelQueries(own).then(() => client.invalidateQueries(own))
    }
  }, [client, branchIds])
  useDeltaLogRefresh(refresh, { onRunEnd: true })
}
