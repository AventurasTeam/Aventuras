import type { ReactElement } from 'react'
import { ScrollView } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { PER_TURN_KIND } from '@/lib/pipeline'
import {
  diagnosticsHubStore,
  generationStore,
  withAllCapturesShown,
  type ProbeOpenMissing,
} from '@/lib/stores'
import { cn } from '@/lib/utils'

/** Whether a turn's run is live on the branch; passes and closes don't count. */
export function useTurnRunLive(branchId: string): boolean {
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
  const phone = useTier() === 'phone'
  const running = useTurnRunLive(missing.branchId)
  // A run writes one capture, for the branch's last entry: an answered turn has none coming (R18).
  const why =
    missing.unanswered && running
      ? t('diagnostics:probe.noCapture.notYet')
      : t('diagnostics:probe.noCapture.reasons')
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="min-h-0 flex-1"
      contentContainerClassName="items-center gap-4 py-6"
    >
      <EmptyState
        title={`${t('diagnostics:probe.noCapture.title')}${LABEL_SLACK}`}
        subtext={`${why}${LABEL_SLACK}`}
        className="py-0"
      />
      <Button
        variant="secondary"
        size="sm"
        onPress={showAllCaptures}
        // touch.md → Touch-target floor.
        className={cn(phone && 'min-h-touch')}
      >
        <Text>{`${t('diagnostics:probe.noCapture.showAll')}${LABEL_SLACK}`}</Text>
      </Button>
    </ScrollView>
  )
}
