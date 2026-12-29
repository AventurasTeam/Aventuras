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
// table scrolls, or it would take the sections' room and hide its own end.
const CAPPED: ViewStyle = { flexGrow: 0, maxHeight: 192 }
const SIDEWAYS: ViewStyle = { flexGrow: 0 }

const TOGGLE_CLASS = cn(
  'max-w-full flex-row items-center gap-1 self-start rounded-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-focus-ring',
  }),
)
const NAME_CLASS = 'w-[240px] shrink-0 px-2 py-1'
const VALUE_CLASS = 'w-[160px] shrink-0 px-2 py-1'

type TableLineProps = {
  name: string
  captured: string
  current: string
  /** The header row. */
  heads?: boolean
}

/** Cells of a fixed width whose text wraps: a model's id or a long name is never cut. */
function TableLine({ name, captured, current, heads = false }: TableLineProps): ReactElement {
  const variant = heads ? 'secondary' : 'default'
  const valueRole = heads ? 'columnheader' : 'cell'
  return (
    <View role="row" className="flex-row border-b border-border">
      <View role={heads ? 'columnheader' : 'rowheader'} className={NAME_CLASS}>
        <Text size="xs" variant={variant}>
          {name}
        </Text>
      </View>
      <View role={valueRole} className={VALUE_CLASS}>
        <Text size="xs" variant={variant}>
          {captured}
        </Text>
      </View>
      <View role={valueRole} className={VALUE_CLASS}>
        <Text size="xs" variant={variant}>
          {current}
        </Text>
      </View>
    </View>
  )
}

function DriftTable({ label, rows }: { label: string; rows: SettingsDrift['rows'] }): ReactElement {
  return (
    <ScrollView style={CAPPED} keyboardShouldPersistTaps="handled">
      <ScrollView horizontal style={SIDEWAYS} keyboardShouldPersistTaps="handled">
        <View role="table" aria-label={label}>
          <TableLine
            heads
            name={t('diagnostics:probe.simulate.settings.columns.name')}
            captured={t('diagnostics:probe.simulate.settings.columns.captured')}
            current={t('diagnostics:probe.simulate.settings.columns.current')}
          />
          {rows.map(({ key, name, captured, current }) => (
            <TableLine key={key} name={name} captured={captured} current={current} />
          ))}
        </View>
      </ScrollView>
    </ScrollView>
  )
}

/** Draws nothing when no row differs and the story's settings could be read. */
export function SettingsLine({
  drift: { rows, storyUnreadable },
  open,
  onToggle,
}: {
  drift: SettingsDrift
  open: boolean
  onToggle: () => void
}): ReactElement | null {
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
        <Icon as={open ? ChevronDown : ChevronRight} size="sm" className="text-fg-muted" />
        <Text size="sm" variant="secondary" className="min-w-0 shrink">
          {`${label}${LABEL_SLACK}`}
        </Text>
      </Pressable>
      {open ? <DriftTable label={label} rows={rows} /> : null}
    </View>
  )
}
