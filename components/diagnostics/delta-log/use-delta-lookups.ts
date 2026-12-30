import { useEffect, useReducer, useRef, useState } from 'react'

import { logger } from '@/lib/diagnostics'
import { mergeLookups, missingRefs, type DeltaLookups, type DeltaRefIds } from '@/lib/history'
import { messageOf } from '@/lib/thrown'

import { deltaLogReads } from './reads'
import { useDeltaLogRefresh } from './use-delta-log-refresh'

/** The reads since one refresh. The next refresh starts another. */
type Round = {
  readonly version: number
  /** What this round's reads have answered, by branch id. */
  readonly answers: Map<string, DeltaLookups>
  /** Branches that start no read: one is in flight, or the last left ids unanswered. */
  readonly waiting: Set<string>
  inFlight: number
}

const startRound = (version: number): Round => ({
  version,
  answers: new Map(),
  waiting: new Set(),
  inFlight: 0,
})

const NONE_HELD: ReadonlyMap<string, DeltaLookups> = new Map()

/**
 * Each branch's answers for the ids `refs` asks for, by branch id: read as they are asked for, and
 * all again on a refresh, the old answer staying up until the new one lands. Memoize `refs`.
 */
export function useDeltaLookups(
  refs: ReadonlyMap<string, DeltaRefIds>,
): ReadonlyMap<string, DeltaLookups> {
  const [held, setHeld] = useState(NONE_HELD)
  const [version, refresh] = useReducer((n: number) => n + 1, 0)
  useDeltaLogRefresh(refresh)
  // A dependency of the reads below: one that settles starts what was asked for meanwhile.
  const [settled, settle] = useReducer((n: number) => n + 1, 0)
  const round = useRef<Round | null>(null)

  useEffect(() => {
    const last = round.current
    // A refresh waits for them: dropped for newer reads, ones slower than the writes never land.
    if (last !== null && last.version !== version && last.inFlight > 0) return
    const mine = last?.version === version ? last : startRound(version)
    round.current = mine
    for (const [branchId, ids] of refs) {
      if (mine.waiting.has(branchId)) continue
      const missing = missingRefs(ids, mine.answers.get(branchId))
      if (missing === null) continue
      mine.waiting.add(branchId)
      mine.inFlight += 1
      deltaLogReads.lookups(branchId, missing).then(
        (loaded) => {
          mine.inFlight -= 1
          const answer = mergeLookups(mine.answers.get(branchId), loaded)
          mine.answers.set(branchId, answer)
          // Short of what it was asked, the branch keeps waiting: asking again would never end.
          if (missingRefs(missing, loaded) === null) mine.waiting.delete(branchId)
          setHeld((current) => new Map(current).set(branchId, answer))
          settle()
        },
        (error: unknown) => {
          mine.inFlight -= 1
          settle()
          logger.error('app.delta_lookups_failed', { branchId, error: messageOf(error) })
        },
      )
    }
  }, [refs, version, settled])

  return held
}
