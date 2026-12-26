import type { ReactElement } from 'react'
import { Platform, View } from 'react-native'

import { ANDROID_LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import type { HubArrival } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { shortActionId } from '../format'
import { leaveDeadEnd } from './press-turns'

// The copy and the buttons' labels are as wide as their text, which Android can wrap out of view.
const LABEL_SLACK = Platform.OS === 'android' ? ANDROID_LABEL_SLACK : ''

export function NoSelection({ agedOut }: { agedOut: boolean }): ReactElement {
  return (
    <View className="flex-1 items-center justify-center py-6">
      {agedOut ? (
        <Text size="sm" variant="secondary" className="px-6 text-center">
          {`${t('diagnostics:turns.detail.agedOutNote')}${LABEL_SLACK}`}
        </Text>
      ) : null}
      <EmptyState
        title={`${t('diagnostics:turns.detail.noSelection')}${LABEL_SLACK}`}
        className="py-2"
      />
    </View>
  )
}

/** An arrival whose run was evicted: only the other tabs can still hold what it did. */
export function RunAgedOut({ actionId }: { actionId: string }): ReactElement {
  const phone = useTier() === 'phone'
  const sources: readonly { label: string; arrival: HubArrival }[] = [
    { label: t('diagnostics:turns.agedOut.openCalls'), arrival: { tab: 'calls', actionId } },
    { label: t('diagnostics:turns.agedOut.openLogs'), arrival: { tab: 'logs', actionId } },
    { label: t('diagnostics:turns.agedOut.openDeltas'), arrival: { tab: 'deltas', actionId } },
  ]
  return (
    <View className="flex-1 items-center justify-center gap-4 py-6">
      <EmptyState
        title={`${t('diagnostics:turns.agedOut.title', { id: shortActionId(actionId) })}${LABEL_SLACK}`}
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
