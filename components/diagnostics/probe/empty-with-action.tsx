import type { ReactElement } from 'react'
import { ScrollView } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { cn } from '@/lib/utils'

/** What stands in the probe's pane with nothing to list or open, and the one press out of it. */
export function EmptyWithAction({
  title,
  subtext,
  label,
  onPress,
}: {
  title: string
  subtext?: string
  /** The button's. */
  label: string
  onPress: () => void
}): ReactElement {
  const phone = useTier() === 'phone'
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="min-h-0 flex-1"
      contentContainerClassName="items-center gap-4 py-6"
    >
      <EmptyState
        title={`${title}${LABEL_SLACK}`}
        subtext={subtext === undefined ? undefined : `${subtext}${LABEL_SLACK}`}
        className="py-0"
      />
      <Button
        variant="secondary"
        size="sm"
        onPress={onPress}
        // touch.md → Touch-target floor.
        className={cn(phone && 'min-h-touch')}
      >
        <Text>{`${label}${LABEL_SLACK}`}</Text>
      </Button>
    </ScrollView>
  )
}
