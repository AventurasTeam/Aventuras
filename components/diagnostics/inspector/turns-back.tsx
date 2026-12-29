import type { ReactElement } from 'react'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, RUN_OUTCOMES } from '@/lib/stores'

import { planArrival } from './arrival'
import { scopeOf, type TurnsScope } from './group-turns'
import { pressTurns } from './press-turns'
import { runKindLabel, turnLabel } from './run-labels'
import { stepBack } from './turns-slot'
import { useBranchTurns, useRunHeld } from './use-branch-turns'
import { useTurnBoundaries, type BoundariesRead } from './use-turn-boundaries'
import { shortActionId } from '../format'
import type { HubTabEntry } from '../tabs'
import { useHeldArrival } from '../use-held-arrival'

function scopeName(scope: TurnsScope, read: BoundariesRead | null): string {
  if (scope.kind === 'turn') return turnLabel(scope.turn, read).text
  const { kind, actionId } = scope.run
  return t('diagnostics:turns.subtitle.run', {
    kind: runKindLabel(kind),
    id: shortActionId(actionId),
  })
}

function useSubtitle(): string {
  const { branchId, turns } = useBranchTurns()
  const selection = diagnosticsHubStore.useHub((state) => state.slots.turns.selection)
  const held = useHeldArrival('turns')
  const read = useTurnBoundaries(branchId)
  const runHeld = useRunHeld(held?.actionId ?? null)
  // It names no run, and the top bar can't tell when the body's reads end.
  if (held !== null && held.actionId === undefined) return t('diagnostics:turns.unplaced.subtitle')
  // Only a user edit's plan reads the last two.
  const plan =
    held === null
      ? null
      : planArrival({
          arrival: held,
          branchId,
          turns,
          outcomes: RUN_OUTCOMES,
          edit: { status: 'loading' },
        })
  if (plan?.kind === 'run-aged-out') {
    const id = { id: shortActionId(plan.actionId) }
    return runHeld
      ? t('diagnostics:turns.subtitle.unopenedRun', id)
      : t('diagnostics:turns.subtitle.agedOutRun', id)
  }
  const scope = scopeOf(turns, selection)
  return scope === null ? t('diagnostics:turns.subtitle.none') : scopeName(scope, read)
}

function TurnsSubtitle(): ReactElement {
  const subtitle = useSubtitle()
  return (
    <Text numberOfLines={1} className="shrink">
      {`${subtitle}${LABEL_SLACK}`}
    </Text>
  )
}

/**
 * The phone's pushed detail; the two-pane forms never push. With no story picked the shell draws over
 * the tab, so only an arrival's state, which keeps the tab drawn, counts as pushed.
 */
export const turnsBack: NonNullable<HubTabEntry['back']> = {
  isPushed: (state) =>
    state.slots.turns.detailPushed &&
    (state.selection.status === 'ready' || state.arrival?.tab === 'turns'),
  stepBack: () => pressTurns(stepBack),
  Subtitle: TurnsSubtitle,
}
