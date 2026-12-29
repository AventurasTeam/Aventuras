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
// Edge to edge, as the score table's rows are.
const RULE_CLASS = 'border-b border-border'
const INSET_CLASS = 'flex-row gap-2 px-3'
const LINE_CLASS = cn(INSET_CLASS, 'items-center py-row-y-sm')
const NESTED_CLASS = 'pl-7'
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
  /** A line of its own under the label. */
  detail?: string
  /** One of the rows an open group holds: set in under it. */
  nested?: boolean
  /** Read only with `onToggle`. */
  open?: boolean
  /** Absent: a plain row that doesn't open. */
  onToggle?: () => void
  /** Shown while open. */
  children?: ReactNode
}

/** The chevron's px width, so what has none keeps the label column. */
function NoChevron(): ReactElement {
  return <View className="w-[16px] shrink-0" />
}

function spokenName({ label, tokens, tag }: Pick<GroupRowProps, 'label' | 'tokens' | 'tag'>) {
  return tag === undefined
    ? t('diagnostics:probe.sections.selected.spoken', { label, count: tokens })
    : t('diagnostics:probe.sections.selected.spokenWithTag', { label, tag, count: tokens })
}

/** A label and its token figure on one line; with `onToggle`, a button over the rows it holds. */
export function GroupRow({
  label,
  tokens,
  tag,
  detail,
  nested = false,
  open = false,
  onToggle,
  children,
}: GroupRowProps): ReactElement {
  const phone = useTier() === 'phone'
  const lineClass = cn(LINE_CLASS, nested && NESTED_CLASS)
  const line = (
    <>
      {onToggle === undefined ? (
        <NoChevron />
      ) : (
        <Icon as={open ? ChevronDown : ChevronRight} size="sm" className="shrink-0 text-fg-muted" />
      )}
      <Text size="sm" className="min-w-0 shrink">
        {`${label}${LABEL_SLACK}`}
      </Text>
      {tag === undefined ? null : <Tag className="shrink-0">{tag}</Tag>}
      <Text
        testID={FIGURE_TEST_ID}
        size="xs"
        variant="secondary"
        className="ml-auto shrink-0 font-mono"
      >
        {`${t('diagnostics:probe.sections.selected.tokens', { tokens })}${LABEL_SLACK}`}
      </Text>
    </>
  )
  return (
    <View>
      <View className={RULE_CLASS}>
        {onToggle === undefined ? (
          <View testID={LINE_TEST_ID} className={lineClass}>
            {line}
          </View>
        ) : (
          <Pressable
            testID={LINE_TEST_ID}
            accessibilityRole="button"
            accessibilityLabel={spokenName({ label, tokens, tag })}
            aria-expanded={open}
            onPress={onToggle}
            className={cn(lineClass, PRESS_CLASS, phone && 'min-h-touch')}
          >
            {line}
          </Pressable>
        )}
        {detail === undefined ? null : (
          <View className={cn(INSET_CLASS, 'pb-row-y-sm', nested && NESTED_CLASS)}>
            <NoChevron />
            <Text size="xs" variant="muted" className="min-w-0 flex-1">
              {detail}
            </Text>
          </View>
        )}
      </View>
      {onToggle !== undefined && open ? children : null}
    </View>
  )
}

/** Words that stand where a list's rows would, in their label column. */
export function RowStandIn({ children }: { children: string }): ReactElement {
  return (
    <View className={cn(LINE_CLASS, RULE_CLASS)}>
      <NoChevron />
      <Text size="sm" variant="muted" className="min-w-0 flex-1 italic">
        {children}
      </Text>
    </View>
  )
}
