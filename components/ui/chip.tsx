import { type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { useChipHitSlop } from '@/components/ui/hit-slop'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text, TextClassContext } from '@/components/ui/text'
import { cn } from '@/lib/utils'

/** A reader state chip (branch, chapter, browse): it opens its own overlay rather than toggling. */
export const STATE_CHIP_CLASS = cn(
  'h-control-xs flex-row items-center gap-1.5 rounded-sm border border-border-strong bg-bg-base px-row-x-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-focus-ring',
  }),
)

type ChipTone = 'neutral' | 'success' | 'info' | 'warning' | 'danger'

type ChipColors = { container: string; label: string }

const OUTLINE: ChipColors = { container: 'border-border-strong bg-bg-base', label: 'text-fg-muted' }

// Each colour tone is its token with its `-fg` pair, as Tag's filled tones; neutral inverts.
const FILLED: Readonly<Record<ChipTone, ChipColors>> = {
  neutral: { container: 'border-fg-primary bg-fg-primary', label: 'text-bg-base' },
  success: { container: 'border-success bg-success', label: 'text-success-fg' },
  info: { container: 'border-info bg-info', label: 'text-info-fg' },
  warning: { container: 'border-warning bg-warning', label: 'text-warning-fg' },
  danger: { container: 'border-danger bg-danger', label: 'text-danger-fg' },
}

type ChipProps = {
  selected?: boolean
  onPress?: () => void
  disabled?: boolean
  /** Why it's disabled: a web tooltip over the chip and its accessibility hint. */
  disabledReason?: string
  className?: string
  children?: ReactNode
  /**
   * Default `neutral`. A colour tone fills with its token and `-fg` pair when selected or static;
   * unselected and pressable, every tone keeps the neutral outline.
   */
  tone?: ChipTone
}

export function Chip({
  selected = false,
  onPress,
  disabled,
  disabledReason,
  className,
  children,
  tone = 'neutral',
}: ChipProps) {
  const hitSlop = useChipHitSlop()
  const interactive = onPress != null
  // A static colour chip is a status, so it shows its colour; a static neutral one stays outlined.
  const filled = selected || (tone !== 'neutral' && !interactive)
  const colors = filled ? FILLED[tone] : OUTLINE
  const baseClass = cn(
    // `group` on a static View makes NativeWind upgrade it to a Pressable that eats the parent's tap.
    interactive && 'group',
    'h-control-xs flex-row items-center justify-center rounded-sm border px-row-x-sm',
    colors.container,
    interactive && (filled ? 'active:opacity-90' : 'active:bg-tint-press'),
    Platform.select({
      web: cn(
        interactive && 'cursor-pointer outline-none transition-colors',
        interactive && (filled ? 'hover:opacity-90' : 'hover:bg-tint-hover'),
        interactive && 'focus-visible:ring-2 focus-visible:ring-focus-ring',
        disabled && 'cursor-not-allowed pointer-events-none',
      ),
    }),
    disabled && 'opacity-50',
    className,
  )

  const textClass = cn(
    'text-xs font-medium',
    colors.label,
    !filled &&
      interactive &&
      Platform.select({ web: 'transition-colors group-hover:text-fg-primary' }),
  )

  const content =
    typeof children === 'string' ? (
      <Text size="xs" className={textClass}>
        {children}
      </Text>
    ) : (
      <TextClassContext.Provider value={textClass}>{children}</TextClassContext.Provider>
    )

  if (!interactive) {
    return <View className={baseClass}>{content}</View>
  }

  return (
    <ReasonTooltip reason={disabled ? disabledReason : undefined}>
      <Pressable
        role="button"
        accessibilityRole="button"
        aria-pressed={selected}
        accessibilityState={{ selected, disabled: !!disabled }}
        accessibilityHint={disabled ? disabledReason : undefined}
        disabled={disabled}
        onPress={onPress}
        hitSlop={hitSlop}
        className={baseClass}
      >
        {content}
      </Pressable>
    </ReasonTooltip>
  )
}

export type { ChipProps, ChipTone }
