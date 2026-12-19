import type { ReactElement } from 'react'
import { Platform, Pressable } from 'react-native'

import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useTier } from '@/hooks/use-tier'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

export type StepLinkProps = {
  label: string
  onPress: () => void
  disabled?: boolean
}

/** A link in a step's body: a hit area as wide as its text, with the phone tap floor. */
export function StepLink({ label, onPress, disabled = false }: StepLinkProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const press = disabled ? undefined : onPress
  return (
    <Pressable
      accessibilityRole="link"
      onPress={press}
      {...webEnterProps(press)}
      disabled={disabled}
      // A className-only disabled style still takes a web click; the style gates it.
      style={disabled ? POINTER_EVENTS_NONE : undefined}
      className={cn(
        'self-start rounded-sm',
        isPhone && 'min-h-touch justify-center',
        disabled
          ? 'opacity-50'
          : cn(
              'active:opacity-70',
              Platform.select({
                web: 'cursor-pointer outline-none hover:opacity-70 focus-visible:ring-2 focus-visible:ring-focus-ring',
              }),
            ),
      )}
    >
      <Text size="sm" className="text-accent underline">
        {label}
      </Text>
    </Pressable>
  )
}
