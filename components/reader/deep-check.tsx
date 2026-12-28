import type { ReactElement } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { Checkbox } from '@/components/ui/checkbox'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type DeepCheckProps = {
  requested: boolean
  onChange: (next: boolean) => void
  disabled: boolean
  /** Send's reason, shown while disabled. */
  disabledReason?: string
}

const noPress = () => undefined

/** The deep request's control. The row is the checkbox; the box inside it is drawn only. */
export function DeepCheck({
  requested,
  onChange,
  disabled,
  disabledReason,
}: DeepCheckProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const label = t('reader:deep.label')
  const reason = disabled ? disabledReason : t('reader:deep.hint')
  const toggle = () => onChange(!requested)
  // RN-Web presses a checkbox-role element on Enter only, so Space is the row's own. Cast: RN's
  // Pressable types omit onKeyDown.
  const spaceToggles: object | undefined =
    Platform.OS === 'web'
      ? {
          onKeyDown: (event: { key: string; repeat: boolean; preventDefault(): void }) => {
            if (event.key !== ' ' || disabled) return
            // Cancelled before the repeat test, or a held Space scrolls.
            event.preventDefault()
            if (!event.repeat) toggle()
          },
        }
      : undefined
  return (
    <ReasonTooltip reason={reason}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked: requested, disabled }}
        accessibilityHint={reason}
        aria-checked={requested}
        {...spaceToggles}
        onPress={toggle}
        disabled={disabled}
        className={cn(
          'flex-row items-center gap-1.5 rounded-sm',
          isPhone ? 'min-h-touch' : 'min-h-control-md',
          Platform.select({
            web: 'select-none outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
          }),
          disabled && 'opacity-50',
        )}
      >
        {/* A live box would toggle twice on web, where its press bubbles to the row. Its own
            `disabled` stays unset, or it would dim twice. */}
        <View
          style={POINTER_EVENTS_NONE}
          aria-hidden={Platform.OS === 'web' ? true : undefined}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Checkbox checked={requested} onCheckedChange={noPress} tabIndex={-1} />
        </View>
        <Text size="sm" variant="muted">
          {label}
        </Text>
      </Pressable>
    </ReasonTooltip>
  )
}
