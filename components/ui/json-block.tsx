import { useMemo } from 'react'
import { View } from 'react-native'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { copyText } from '@/lib/clipboard'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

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
    // Copy is out of flow: a one-line block needs its 12 px inset and the 44 px floor under it,
    // or whatever follows takes the button's lower part.
    <View className={cn('relative', isPhone && 'min-h-[56px]', className)}>
      <View className="absolute right-0 top-3 z-10">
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
      <Text className="py-3 pr-16 font-mono text-xs text-fg-secondary">{formatted}</Text>
    </View>
  )
}

export type { JSONBlockProps }
