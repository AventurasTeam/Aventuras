import { useMemo } from 'react'
import { View } from 'react-native'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { copyText } from '@/lib/clipboard'
import { t } from '@/lib/i18n'

import { formatJSON } from './json-block-format'

type JSONBlockProps = (
  | {
      /** Pretty-printed as JSON, a string quoted and escaped; its `String` if stringify throws. */
      data: unknown
      text?: never
    }
  | {
      /** Shown and copied verbatim: a body that isn't JSON, such as an event stream. */
      text: string
      data?: never
    }
) & {
  /** The Copy button's accessible name, for a block among others; has to contain its `Copy`. */
  copyLabel?: string
  className?: string
}

export function JSONBlock({ data, text, copyLabel, className }: JSONBlockProps) {
  const formatted = useMemo(() => text ?? formatJSON(data), [data, text])
  const isPhone = useTier() === 'phone'

  return (
    <View className={className}>
      {/* The right inset is the button's focus ring, which a scroller at this edge would clip. */}
      <View className="items-end pb-1 pr-0.5 pt-3">
        <Button
          variant="secondary"
          size="sm"
          accessibilityLabel={copyLabel}
          onPress={() => void copyText(formatted)}
          className={isPhone ? 'min-h-touch' : undefined}
        >
          <Text>{t('common:clipboard.copy')}</Text>
        </Button>
      </View>
      <Text className="pb-3 font-mono text-xs text-fg-secondary">{formatted}</Text>
    </View>
  )
}

export type { JSONBlockProps }
