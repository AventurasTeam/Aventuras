import type { ReactElement } from 'react'
import { View } from 'react-native'

import { Toolbar } from '@/components/compounds/toolbar'
import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { PROBE_FILTERS, PROBE_SORTS, type ProbeFilter, type ProbeSort } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { HubBranchPicker } from '../branch-picker'

const LINE_CLASS = 'flex-row flex-wrap items-center gap-2'

function sortOptions() {
  return PROBE_SORTS.map((sort) => ({
    value: sort,
    label: t(`diagnostics:probe.list.sort.${sort}`),
  }))
}

/** The capture list's filters, sort and `Clear all captures`; on phone, the branch picker too. */
export function CaptureFilterRow({
  filter,
  sort,
  onFilter,
  onSort,
  onClear,
  clearDisabled,
}: {
  filter: ProbeFilter
  sort: ProbeSort
  onFilter: (filter: ProbeFilter) => void
  onSort: (sort: ProbeSort) => void
  onClear: () => void
  clearDisabled: boolean
}): ReactElement {
  const phone = useTier() === 'phone'
  const chips = (
    <View
      role="group"
      aria-label={t('diagnostics:probe.list.filter.label')}
      className={cn(LINE_CLASS, 'shrink')}
    >
      {PROBE_FILTERS.map((id) => (
        <Chip key={id} selected={filter === id} onPress={() => onFilter(id)}>
          {`${t(`diagnostics:probe.list.filter.${id}`)}${LABEL_SLACK}`}
        </Chip>
      ))}
    </View>
  )
  const sortSelect = (
    <Toolbar.Sort
      label={t('diagnostics:probe.list.sort.label')}
      options={sortOptions()}
      value={sort}
      onChange={(next) => onSort(next as ProbeSort)}
    />
  )
  const clear = (
    <Button
      variant="secondary"
      size="sm"
      disabled={clearDisabled}
      onPress={onClear}
      // touch.md → Touch-target floor.
      className={cn('ml-auto', phone && 'min-h-touch')}
    >
      <Text className="text-danger">{`${t('diagnostics:probe.list.clearAll')}${LABEL_SLACK}`}</Text>
    </Button>
  )
  if (!phone) {
    return (
      <View className={cn(LINE_CLASS, 'px-3')}>
        {chips}
        {sortSelect}
        {clear}
      </View>
    )
  }
  return (
    <View className="gap-2 px-3">
      <View className="flex-row items-center gap-2">
        {/* Unbounded, the trigger is as wide as its branch name. */}
        <View className="w-36">
          <HubBranchPicker size="xs" />
        </View>
        <View className="min-w-0 shrink">{sortSelect}</View>
      </View>
      <View className={LINE_CLASS}>
        {chips}
        {clear}
      </View>
    </View>
  )
}
