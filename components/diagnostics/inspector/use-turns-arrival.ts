import { NavigationContext } from '@react-navigation/native'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'

import { useTier } from '@/hooks/use-tier'
import { logger } from '@/lib/diagnostics'
import { diagnosticsHubStore } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'

import {
  planArrival,
  type ArrivalDeadEnd,
  type ArrivalPlan,
  type EditRead,
  type HeldTurnsArrival,
} from './arrival'
import type { Turn } from './group-turns'
import { landOn, pushDetail } from './turns-slot'
import { deltaLogReads } from '../delta-log/reads'
import { useHeldArrival } from '../use-held-arrival'

type HeldEdit = Extract<HeldTurnsArrival, { focusDeltaId: string }>

const LOADING: EditRead = { status: 'loading' }

/** Each read stands alone: a row that was read can still be opened when its turn can't be found. */
async function readEdit(
  { focusBranchId, focusDeltaId }: HeldEdit,
  isLive: () => boolean,
): Promise<EditRead> {
  const [row, boundaries] = await Promise.all([
    attempt(() => deltaLogReads.row(focusBranchId, focusDeltaId)),
    attempt(() => deltaLogReads.turnBoundaries(focusBranchId)),
  ])
  const checked = row.ok ? boundaries : row
  if (!checked.ok && isLive()) {
    logger.error('app.turn_edit_arrival_failed', {
      branchId: focusBranchId,
      deltaId: focusDeltaId,
      error: messageOf(checked.error),
    })
  }
  return {
    status: 'done',
    row: row.ok ? row.value : null,
    boundaries: boundaries.ok ? boundaries.value : [],
  }
}

/** What a held user edit needs to find its turn, read for that arrival alone. */
function useEditRead(held: HeldTurnsArrival | null): EditRead {
  const [read, setRead] = useState<{ held: HeldTurnsArrival; edit: EditRead } | null>(null)
  // A cover cuts off reads still out, which run again. Finished ones don't, nor log twice.
  const finished = read !== null && read.held === held
  useEffect(() => {
    if (held === null || finished) return
    if (held.actionId !== undefined || held.resolution !== 'ready') return
    let mounted = true
    // A newer arrival is in the store before React cleans this effect up, so both are asked.
    const isLive = () => mounted && diagnosticsHubStore.getHub().arrival === held
    void readEdit(held, isLive).then((edit) => {
      if (isLive()) setRead({ held, edit })
    })
    return () => {
      mounted = false
    }
  }, [held, finished])
  return finished ? read.edit : LOADING
}

function deadEndOf(plan: ArrivalPlan | null): ArrivalDeadEnd | null {
  return plan === null || plan.kind === 'wait' || plan.kind === 'land' ? null : plan
}

/** Applies the arrival held for the tab; returns the state to show while it can't land. */
export function useTurnsArrival({
  branchId,
  turns,
}: {
  branchId: string | null
  turns: readonly Turn[]
}): ArrivalDeadEnd | null {
  const held = useHeldArrival('turns')
  const phone = useTier() === 'phone'
  const outcomes = diagnosticsHubStore.useHub((state) => state.slots.turns.outcomes)
  const edit = useEditRead(held)
  const plan = useMemo(
    () => (held === null ? null : planArrival({ arrival: held, branchId, turns, outcomes, edit })),
    [held, branchId, turns, outcomes, edit],
  )
  // Kept once reached: a run that starts later can give the turn a capture again, and the tab would
  // jump to it under the reader.
  const [reached, setReached] = useState<{
    held: HeldTurnsArrival
    deadEnd: ArrivalDeadEnd
  } | null>(null)
  const standing = reached !== null && reached.held === held ? reached.deadEnd : null
  const deadEnd = standing ?? deadEndOf(plan)
  if (held !== null && deadEnd !== null && standing === null) setReached({ held, deadEnd })

  useEffect(() => {
    if (held === null) return
    // A newer arrival is in the store before React renders it.
    if (diagnosticsHubStore.getHub().arrival !== held) return
    if (deadEnd !== null) {
      if (phone) diagnosticsHubStore.setSlot('turns', (slot) => pushDetail(slot, true))
      return
    }
    if (plan?.kind !== 'land') return
    const { landing } = plan
    diagnosticsHubStore.setSlot('turns', (slot) => landOn(slot, landing, phone))
    diagnosticsHubStore.consumeArrival(held)
  }, [held, plan, deadEnd, phone])

  // Leaving the hub ends a dead end too, or it would be back at the next opening, or land over the
  // selection kept there. A screen over the hub doesn't, though with no story picked it takes this
  // body away: the blur comes first.
  const standsFor = useRef<HeldTurnsArrival | null>(null)
  useEffect(() => {
    standsFor.current = deadEnd === null ? null : held
  }, [held, deadEnd])
  const navigation = useContext(NavigationContext)
  useEffect(
    () =>
      navigation?.addListener('blur', () => {
        standsFor.current = null
      }),
    [navigation],
  )
  useEffect(
    () => () => {
      if (standsFor.current !== null) diagnosticsHubStore.consumeArrival(standsFor.current)
    },
    [],
  )
  return deadEnd
}
