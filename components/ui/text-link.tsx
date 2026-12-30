import type { ReactElement } from 'react'
import { Platform, Pressable, type Insets } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { LINK_WEB_CLASS, LINK_TEXT_CLASS } from '@/components/ui/link-classes'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

export type TextLinkProps = {
  label: string
  onPress?: () => void
  disabled?: boolean
  size?: 'xs' | 'sm'
  /** The link's box: where it sits in its host, and any padding. */
  className?: string
  textClassName?: string
  hitSlop?: number | Insets
}

/**
 * A link that is a control of its own, with the phone tap floor; the host places it (`self-start`
 * in a column). A link inside a sentence is `InlineLink`.
 */
export function TextLink({
  label,
  onPress,
  disabled = false,
  size = 'sm',
  className,
  textClassName,
  hitSlop,
}: TextLinkProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const press = disabled ? undefined : onPress
  return (
    <Pressable
      accessibilityRole="link"
      onPress={press}
      {...webEnterProps(press)}
      disabled={disabled}
      hitSlop={hitSlop}
      className={cn(
        // Capped: a label with no break would otherwise size the box past its host.
        'max-w-full rounded-sm',
        LINK_WEB_CLASS,
        // touch.md → Touch-target floor.
        isPhone && 'min-h-touch justify-center',
        disabled
          ? 'opacity-50'
          : cn('active:bg-tint-press', Platform.select({ web: 'hover:bg-tint-hover' })),
        disabled && Platform.select({ web: 'cursor-default' }),
        className,
      )}
    >
      <Text size={size} className={cn(LINK_TEXT_CLASS, textClassName)}>
        {`${label}${LABEL_SLACK}`}
      </Text>
    </Pressable>
  )
}
