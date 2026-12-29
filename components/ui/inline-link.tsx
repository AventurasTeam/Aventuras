import type { ReactElement } from 'react'

import { LINK_FOCUS_CLASS, LINK_TEXT_CLASS } from '@/components/ui/link-classes'
import { Text, type TextProps } from '@/components/ui/text'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

export type InlineLinkProps = {
  children: string
  onPress: () => void
  /** The sentence's size: a nested `Text` would otherwise take the default. */
  size: NonNullable<TextProps['size']>
  className?: string
}

/**
 * A link inside a sentence, a span of its paragraph, with no touch floor of its own (touch.md →
 * Touch-target floor). A link that stands alone is `TextLink`.
 */
export function InlineLink({ children, onPress, size, className }: InlineLinkProps): ReactElement {
  return (
    <Text
      size={size}
      accessibilityRole="link"
      onPress={onPress}
      {...webEnterProps(onPress)}
      className={cn(LINK_TEXT_CLASS, LINK_FOCUS_CLASS, className)}
    >
      {children}
    </Text>
  )
}
