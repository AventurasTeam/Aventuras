import { View } from 'react-native'

import { TextLink } from '@/components/ui/text-link'
import { t } from '@/lib/i18n'
import { railGroupOf, type RailCategory } from '@/lib/reader-rail'

/** patterns/entity.md → Entity surfacing: the peek's escalation to the row's panel. */
export function PeekFoot({
  category,
  onOpenInPanel,
}: {
  category: RailCategory
  onOpenInPanel: () => void
}) {
  return (
    <View className="flex-row items-center justify-end border-t border-border px-4 py-1.5">
      <TextLink
        label={
          railGroupOf(category) === 'plot'
            ? t('reader:peek.openInPlot')
            : t('reader:peek.openInWorld')
        }
        onPress={onOpenInPanel}
        className="px-2 py-1"
        textClassName="font-medium"
      />
    </View>
  )
}
