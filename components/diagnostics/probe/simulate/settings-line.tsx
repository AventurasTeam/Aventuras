import { ChevronDown, ChevronRight } from 'lucide-react-native'
import type { ReactElement } from 'react'
import { Platform, Pressable, ScrollView, View, type ViewStyle } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import type { SettingsDrift } from './settings-drift'

/** The line's key in the slot's `view.expanded`. */
export const SETTINGS_KEY = 'settings'

const TEST_ID = 'probe-settings-line'

// The header doesn't scroll and one app update can move many values: past about seven rows the
// rows scroll, or they would take the sections' room and hide their own end.
const CAPPED: ViewStyle = { maxHeight: 192 }
const ROWS_STYLE: ViewStyle = { flexGrow: 0 }
// The headings stand outside the scroller, so a scrollbar that takes room has to take it from both.
const GUTTER_CLASS = Platform.select({ web: '[scrollbar-gutter:stable]' })

const TOGGLE_CLASS = cn(
  'max-w-full flex-row items-center gap-1 self-start rounded-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-focus-ring',
  }),
)
type Columns = { name: string; value: string }
// A phone's width is shared out; from tablet up the three fit at a width of their own.
const PHONE_COLUMNS: Columns = { name: 'w-[40%]', value: 'w-[30%]' }
const WIDE_COLUMNS: Columns = { name: 'w-[240px]', value: 'w-[160px]' }
const CELL_CLASS = 'min-w-0 px-2 py-1'
const LINE_CLASS = 'flex-row border-b border-border'

type TableLineProps = {
  columns: Columns
  name: string
  captured: string
  current: string
  /** The header row. */
  heads?: boolean
}

/** A value wraps in its cell and is never cut: a model's id can be long. */
function TableLine({
  columns,
  name,
  captured,
  current,
  heads = false,
}: TableLineProps): ReactElement {
  const web = Platform.OS === 'web'
  const variant = heads ? 'secondary' : 'default'
  const valueRole = heads ? 'columnheader' : 'cell'
  // Native has no table roles: a row is one spoken element, which says which value is which.
  const spoken = !web && !heads
  return (
    <View
      role={web ? 'row' : undefined}
      accessible={spoken || undefined}
      accessibilityLabel={
        spoken
          ? t('diagnostics:probe.simulate.settings.rowLabel', { name, captured, current })
          : undefined
      }
      // Three bare words to TalkBack, which each row's label says already.
      importantForAccessibility={!web && heads ? 'no-hide-descendants' : undefined}
      accessibilityElementsHidden={(!web && heads) || undefined}
      className={LINE_CLASS}
    >
      <View
        role={web ? (heads ? 'columnheader' : 'rowheader') : undefined}
        className={cn(CELL_CLASS, columns.name)}
      >
        <Text size="xs" variant={variant}>
          {name}
        </Text>
      </View>
      <View role={web ? valueRole : undefined} className={cn(CELL_CLASS, columns.value)}>
        <Text size="xs" variant={variant}>
          {captured}
        </Text>
      </View>
      <View role={web ? valueRole : undefined} className={cn(CELL_CLASS, columns.value)}>
        <Text size="xs" variant={variant}>
          {current}
        </Text>
      </View>
    </View>
  )
}

function DriftTable({
  label,
  rows,
  columns,
}: {
  label: string
  rows: SettingsDrift['rows']
  columns: Columns
}): ReactElement {
  const web = Platform.OS === 'web'
  return (
    <View
      role={web ? 'table' : undefined}
      aria-label={web ? label : undefined}
      style={CAPPED}
      // As wide as its columns, so a scrollbar stands beside them; a phone's shares need a width.
      className={columns === WIDE_COLUMNS ? 'self-start' : undefined}
    >
      {/* The gutter on a box of its own: on the row, its rule would run under the scrollbar. */}
      <View className={cn('overflow-hidden', GUTTER_CLASS)}>
        <TableLine
          heads
          columns={columns}
          name={t('diagnostics:probe.simulate.settings.columns.name')}
          captured={t('diagnostics:probe.simulate.settings.columns.captured')}
          current={t('diagnostics:probe.simulate.settings.columns.current')}
        />
      </View>
      <ScrollView style={ROWS_STYLE} className={GUTTER_CLASS} keyboardShouldPersistTaps="handled">
        {rows.map(({ key, name, captured, current }) => (
          <TableLine
            key={key}
            columns={columns}
            name={name}
            captured={captured}
            current={current}
          />
        ))}
      </ScrollView>
    </View>
  )
}

export type SettingsLineProps = {
  drift: SettingsDrift
  open: boolean
  onToggle: () => void
}

/** Draws nothing when no row differs and the story's settings could be read. */
export function SettingsLine({
  drift: { rows, storyUnreadable },
  open,
  onToggle,
}: SettingsLineProps): ReactElement | null {
  const phone = useTier() === 'phone'
  const count = rows.length
  if (count === 0) {
    if (!storyUnreadable) return null
    return (
      <View testID={TEST_ID}>
        <Text size="sm" variant="secondary">
          {t('diagnostics:probe.simulate.settings.unreadable')}
        </Text>
      </View>
    )
  }
  const label = storyUnreadable
    ? t('diagnostics:probe.simulate.settings.changedAndUnreadable', { count })
    : t('diagnostics:probe.simulate.settings.changed', { count })
  return (
    <View testID={TEST_ID} className="gap-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={open}
        onPress={onToggle}
        className={cn(TOGGLE_CLASS, phone && 'min-h-touch')}
      >
        <Icon as={open ? ChevronDown : ChevronRight} size="sm" className="shrink-0 text-fg-muted" />
        <Text size="sm" variant="secondary" className="min-w-0 shrink">
          {`${label}${LABEL_SLACK}`}
        </Text>
      </Pressable>
      {open ? (
        <DriftTable label={label} rows={rows} columns={phone ? PHONE_COLUMNS : WIDE_COLUMNS} />
      ) : null}
    </View>
  )
}
