import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { cn } from '@/lib/utils'

/** Stands for a read that failed with nothing on screen to keep. */
export function ReadFailed({
  title,
  retryLabel,
  onRetry,
}: {
  title: string
  retryLabel: string
  onRetry: () => void
}): ReactElement {
  const phone = useTier() === 'phone'
  return (
    <View className="items-center gap-4 py-6">
      <EmptyState title={`${title}${LABEL_SLACK}`} className="py-0" />
      <Button
        variant="secondary"
        size="sm"
        onPress={onRetry}
        // touch.md → Touch-target floor.
        className={cn(phone && 'min-h-touch')}
      >
        <Text>{`${retryLabel}${LABEL_SLACK}`}</Text>
      </Button>
    </View>
  )
}
