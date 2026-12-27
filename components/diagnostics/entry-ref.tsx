import type { ReactElement } from 'react'
import { Platform, Pressable } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

/** An entry's label: a link back to it in the reader, or plain text where `open` is null. */
export function EntryRef({
  label,
  open,
  plainTone = 'muted',
}: {
  label: string
  open: (() => void) | null
  /** The plain text's; a link keeps its own. */
  plainTone?: 'muted' | 'secondary'
}): ReactElement {
  const phone = useTier() === 'phone'
  if (open === null) {
    return (
      <Text size="sm" variant={plainTone}>
        {`${label}${LABEL_SLACK}`}
      </Text>
    )
  }
  return (
    <Pressable
      accessibilityRole="link"
      onPress={open}
      {...webEnterProps(open)}
      className={cn(
        'rounded-sm',
        // touch.md → Touch-target floor.
        phone && 'min-h-touch justify-center',
        Platform.select({
          web: 'cursor-pointer outline-none hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-focus-ring',
        }),
      )}
    >
      <Text size="sm" className="underline">
        {`${t('diagnostics:deltas.entryLink', { entry: label })}${LABEL_SLACK}`}
      </Text>
    </Pressable>
  )
}
