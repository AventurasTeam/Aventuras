import { ChevronDown, ChevronRight } from 'lucide-react-native'
import type { ReactElement, ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Icon } from '@/components/ui/icon'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

const LINE_TEST_ID = 'probe-group-row'
const FIGURE_TEST_ID = 'probe-group-tokens'
const LINE_CLASS = 'flex-row items-center gap-2 px-row-x-sm py-row-y-sm'
// An inset ring: the scroller the row sits in clips an outside one.
const PRESS_CLASS = cn(
  'active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
  }),
)

type GroupRowProps = {
  /** With its count in words, where it has one. */
  label: string
  tokens: number
  tag?: string
  /** Read only with `onToggle`. */
  open?: boolean
  /** Absent: a plain row that doesn't open. */
  onToggle?: () => void
  /** Shown while open. */
  children?: ReactNode
}

function spokenName({ label, tokens, tag }: Pick<GroupRowProps, 'label' | 'tokens' | 'tag'>) {
  return tag === undefined
    ? t('diagnostics:probe.sections.selected.spoken', { label, tokens })
    : t('diagnostics:probe.sections.selected.spokenWithTag', { label, tag, tokens })
}

/** A label and its token figure on one line; with `onToggle`, a button over the rows it holds. */
export function GroupRow({
  label,
  tokens,
  tag,
  open = false,
  onToggle,
  children,
}: GroupRowProps): ReactElement {
  const phone = useTier() === 'phone'
  const line = (
    <>
      {onToggle === undefined ? (
        // The chevron's px width, so a row without one keeps the label column.
        <View className="w-[16px] shrink-0" />
      ) : (
        <Icon as={open ? ChevronDown : ChevronRight} size="sm" className="text-fg-muted" />
      )}
      <Text size="sm" className="min-w-0 flex-1">
        {label}
      </Text>
      {tag === undefined ? null : <Tag>{tag}</Tag>}
      <Text testID={FIGURE_TEST_ID} size="xs" variant="secondary" className="shrink-0 font-mono">
        {`${t('diagnostics:probe.sections.selected.tokens', { tokens })}${LABEL_SLACK}`}
      </Text>
    </>
  )
  if (onToggle === undefined) {
    return (
      <View testID={LINE_TEST_ID} className={LINE_CLASS}>
        {line}
      </View>
    )
  }
  return (
    <View>
      <Pressable
        testID={LINE_TEST_ID}
        accessibilityRole="button"
        accessibilityLabel={spokenName({ label, tokens, tag })}
        aria-expanded={open}
        onPress={onToggle}
        className={cn(LINE_CLASS, PRESS_CLASS, phone && 'min-h-touch')}
      >
        {line}
      </Pressable>
      {open ? <View className="pl-4">{children}</View> : null}
    </View>
  )
}
