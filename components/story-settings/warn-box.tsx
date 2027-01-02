import { TriangleAlert } from 'lucide-react-native'
import type { ReactElement } from 'react'
import { View } from 'react-native'

import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'

/** A standing notice over the fields it is about: it states a fact and offers no action. */
export function WarnBox({ message, testID }: { message: string; testID?: string }): ReactElement {
  return (
    <View
      testID={testID}
      role="note"
      className="flex-row items-start gap-2 rounded-md border border-warning p-3"
    >
      <Icon as={TriangleAlert} size="sm" aria-hidden className="mt-0.5 text-warning" />
      <Text size="sm" className="min-w-0 flex-1">
        {message}
      </Text>
    </View>
  )
}
