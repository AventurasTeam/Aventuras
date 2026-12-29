import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { Delta } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { HubArrival } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { shortActionId } from '../format'
import { leaveDeadEnd } from './press-turns'
import { useRunHeld } from './use-branch-turns'

export function NoSelection({ agedOut }: { agedOut: boolean }): ReactElement {
  return (
    <View className="flex-1 items-center justify-center py-6">
      <EmptyState
        title={`${t('diagnostics:turns.detail.noSelection')}${LABEL_SLACK}`}
        subtext={agedOut ? `${t('diagnostics:turns.detail.agedOutNote')}${LABEL_SLACK}` : undefined}
        className="py-2"
      />
    </View>
  )
}

/**
 * An arrival whose run can't be shown: evicted, so only the other tabs can still hold what it did, or
 * still held though its branch couldn't be opened.
 */
export function RunAgedOut({ actionId }: { actionId: string }): ReactElement {
  const phone = useTier() === 'phone'
  const held = useRunHeld(actionId)
  const id = { id: shortActionId(actionId) }
  const title = held
    ? t('diagnostics:turns.agedOut.unopenedTitle', id)
    : t('diagnostics:turns.agedOut.title', id)
  const sources: readonly { label: string; arrival: HubArrival }[] = [
    { label: t('diagnostics:turns.agedOut.openCalls'), arrival: { tab: 'calls', actionId } },
    { label: t('diagnostics:turns.agedOut.openLogs'), arrival: { tab: 'logs', actionId } },
    { label: t('diagnostics:turns.agedOut.openDeltas'), arrival: { tab: 'deltas', actionId } },
  ]
  return (
    <View className="flex-1 items-center justify-center gap-4 py-6">
      <EmptyState
        title={`${title}${LABEL_SLACK}`}
        subtext={`${t('diagnostics:turns.agedOut.body')}${LABEL_SLACK}`}
        className="py-0"
      />
      <View className="flex-row flex-wrap justify-center gap-2 px-6">
        {sources.map(({ label, arrival }) => (
          <Button
            key={arrival.tab}
            variant="secondary"
            size="sm"
            onPress={() => leaveDeadEnd(arrival)}
            // touch.md → Touch-target floor.
            className={cn(phone && 'min-h-touch')}
          >
            <Text>{`${label}${LABEL_SLACK}`}</Text>
          </Button>
        ))}
      </View>
    </View>
  )
}

/** A user edit no resident turn holds; its delta is offered when it could be read. */
export function EditUnplaced({ delta }: { delta: Delta | null }): ReactElement {
  const phone = useTier() === 'phone'
  return (
    <View className="flex-1 items-center justify-center gap-4 py-6">
      <EmptyState
        title={`${t('diagnostics:turns.unplaced.title')}${LABEL_SLACK}`}
        className="py-0"
      />
      {delta !== null ? (
        <Button
          variant="secondary"
          size="sm"
          onPress={() =>
            leaveDeadEnd({
              tab: 'deltas',
              actionId: delta.actionId,
              focusBranchId: delta.branchId,
              focusDeltaId: delta.id,
            })
          }
          // touch.md → Touch-target floor.
          className={cn(phone && 'min-h-touch')}
        >
          <Text>{`${t('diagnostics:turns.unplaced.openDeltas')}${LABEL_SLACK}`}</Text>
        </Button>
      ) : null}
    </View>
  )
}
