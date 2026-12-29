import type { ReactElement } from 'react'

import { t } from '@/lib/i18n'
import { PER_TURN_KIND } from '@/lib/pipeline'
import {
  diagnosticsHubStore,
  generationStore,
  withAllCapturesShown,
  type ProbeOpenMissing,
} from '@/lib/stores'

import { EmptyWithAction } from './empty-with-action'

/** Whether a turn's run is live on the branch; passes and closes don't count. */
function useTurnRunLive(branchId: string): boolean {
  return generationStore.useGeneration(({ txState }) =>
    [...txState.runs.values()].some(
      (run) => run.branchId === branchId && run.kind === PER_TURN_KIND,
    ),
  )
}

function showAllCaptures(): void {
  diagnosticsHubStore.setSlot('probe', withAllCapturesShown)
}

/** Stands in the list's place for a turn the reader asked about that has no capture. */
export function NoCapture({ missing }: { missing: ProbeOpenMissing }): ReactElement {
  const running = useTurnRunLive(missing.branchId)
  // A run writes one capture, for the branch's last entry: an answered turn has none coming (R18).
  const why =
    missing.unanswered && running
      ? t('diagnostics:probe.noCapture.notYet')
      : t('diagnostics:probe.noCapture.reasons')
  return (
    <EmptyWithAction
      title={t('diagnostics:probe.noCapture.title')}
      subtext={why}
      label={t('diagnostics:probe.noCapture.showAll')}
      onPress={showAllCaptures}
    />
  )
}
