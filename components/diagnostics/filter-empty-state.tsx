import type { ReactElement } from 'react'
import { View } from 'react-native'

import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'

export type FilterEmptyAction = { label: string; onPress: () => void }

/** A hub list's empty state below its filter row, with the buttons that clear what hides its rows. */
export function FilterEmptyState({
  title,
  actions = [],
}: {
  title: string
  actions?: readonly FilterEmptyAction[]
}): ReactElement {
  return (
    <View className="items-center gap-4 py-6">
      <EmptyState title={title} className="py-0" />
      {actions.length > 0 ? (
        <View className="flex-row flex-wrap justify-center gap-2">
          {actions.map((action) => (
            <Button key={action.label} variant="secondary" size="sm" onPress={action.onPress}>
              <Text>{action.label}</Text>
            </Button>
          ))}
        </View>
      ) : null}
    </View>
  )
}
