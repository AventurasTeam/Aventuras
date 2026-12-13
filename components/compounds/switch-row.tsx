import { type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { SwitchVisual } from '@/components/ui/switch-visual'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { cn } from '@/lib/utils'

type SwitchRowProps = {
  /** Setting label. Doubles as the accessible name for the row's switch role. */
  label: string
  /** Optional secondary line below the label — explanatory hint, not interactive. */
  hint?: string
  /**
   * Optional content placed before the label/hint stack (e.g. a status icon).
   * Sits inside the row's tap surface, so taps on it still toggle. When
   * present the row aligns top so the leading element sits on the label's
   * line; the switch stays centred, as it is in every row without one.
   */
  leading?: ReactNode
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  disabledReason?: string
  className?: string
}

export function SwitchRow({
  label,
  hint,
  leading,
  checked,
  onCheckedChange,
  disabled,
  disabledReason,
  className,
}: SwitchRowProps) {
  const hasLeading = leading != null
  const isPhone = useTier() === 'phone'
  return (
    <ReasonTooltip reason={disabled ? disabledReason : undefined}>
      <Pressable
        role="switch"
        aria-checked={checked}
        aria-label={label}
        accessibilityState={{ checked, disabled: !!disabled }}
        accessibilityHint={disabled ? disabledReason : undefined}
        disabled={disabled}
        onPress={() => onCheckedChange(!checked)}
        className={cn(
          'flex-row gap-3 rounded-md px-row-x-md py-row-y-md',
          hasLeading ? 'items-start' : 'items-center',
          isPhone && 'min-h-touch',
          'active:bg-tint-press',
          Platform.select({ web: 'cursor-pointer hover:bg-tint-hover' }),
          disabled && 'opacity-50',
          Platform.select({ web: disabled && 'cursor-not-allowed' }),
          className,
        )}
      >
        {hasLeading ? <View className="mt-0.5">{leading}</View> : null}
        <View className="flex-1 gap-0.5">
          <Text className="font-medium">{label}</Text>
          {hint != null ? (
            <Text variant="muted" size="sm">
              {hint}
            </Text>
          ) : null}
        </View>
        <SwitchVisual
          checked={checked}
          disabled={disabled}
          className={hasLeading ? 'self-center' : ''}
        />
      </Pressable>
    </ReasonTooltip>
  )
}

export type { SwitchRowProps }
