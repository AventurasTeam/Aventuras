import type { ReactElement } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Chip } from '@/components/ui/chip'
import { useChipHitSlop } from '@/components/ui/hit-slop'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { EMPTY_MARK, shortActionId } from './format'
import { RowText } from './row-text'

type ActionIdChipProps =
  | {
      actionId: string
      onPress?: () => void
      /** What a press does when that isn't to open the run; RN Web drops it. */
      hint?: string
    }
  | { actionId?: undefined; onPress?: never; hint?: never }

const PRESS_CLASS = cn(
  'shrink-0 rounded-sm active:opacity-90',
  Platform.select({
    web: 'cursor-pointer outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-focus-ring',
  }),
)

const EMPTY_CLASS =
  'h-control-xs shrink-0 flex-row items-center justify-center rounded-sm border border-dashed border-border-strong px-row-x-sm'

function EmptyMark(): ReactElement {
  return <RowText variant="muted">{EMPTY_MARK}</RowText>
}

function RunChip({ actionId }: { actionId: string }): ReactElement {
  return (
    <Chip tone="info">
      <Text size="xs" className="font-mono">
        {`${shortActionId(actionId)}${LABEL_SLACK}`}
      </Text>
    </Chip>
  )
}

/** The chip's own size at any density and font size, for a line it lies over: not seen or read. */
export function ActionIdChipRoom({ actionId }: { actionId?: string }): ReactElement {
  return (
    <View aria-hidden className="shrink-0 opacity-0">
      {actionId === undefined ? (
        <View className={EMPTY_CLASS}>
          <EmptyMark />
        </View>
      ) : (
        <RunChip actionId={actionId} />
      )}
    </View>
  )
}

/**
 * A row's run id: an info chip (short id, named by the full one), or a dashed, never-pressable
 * placeholder. `onPress` makes a plain button: a pressable Chip announces itself as a toggle.
 */
export function ActionIdChip({ actionId, onPress, hint }: ActionIdChipProps): ReactElement {
  const hitSlop = useChipHitSlop()
  // `accessible` on the static forms: Fabric flattens a View with only a role and a label.
  if (actionId === undefined) {
    return (
      <View
        accessible
        role="img"
        accessibilityLabel={t('diagnostics:parts.actionId.none')}
        className={EMPTY_CLASS}
      >
        <EmptyMark />
      </View>
    )
  }
  const label = t('diagnostics:parts.actionId.label', { id: actionId })
  const chip = <RunChip actionId={actionId} />
  if (onPress === undefined) {
    return (
      <View accessible role="img" accessibilityLabel={label} className="shrink-0">
        {chip}
      </View>
    )
  }
  return (
    <Pressable
      role="button"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      hitSlop={hitSlop}
      className={PRESS_CLASS}
    >
      {chip}
    </Pressable>
  )
}
