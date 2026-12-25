import type { ReactElement } from 'react'
import { View } from 'react-native'

import { Toolbar } from '@/components/compounds/toolbar'
import { MultiSelect } from '@/components/ui/multi-select'
import { Select } from '@/components/ui/select'
import { useTier } from '@/hooks/use-tier'
import { DIFF_TABLES } from '@/lib/history'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, type DeltaLogSlot } from '@/lib/stores'

import {
  DELTA_SOURCES,
  scopeOptions,
  selectedValues,
  selectionOf,
  sourceOptions,
  tableOptions,
  timeOptions,
} from './delta-log-model'
import { HubBranchPicker } from '../branch-picker'
import { TurnTag } from '../turn-tag'

function setDeltas(update: (slot: DeltaLogSlot) => DeltaLogSlot): void {
  diagnosticsHubStore.setSlot('deltas', update)
}

/** Canon's six filters. Outside the toolbar's three slots a control would wrap onto its own line. */
export function DeltaLogToolbar(): ReactElement {
  const slot = diagnosticsHubStore.useHub((state) => state.slots.deltas)
  const phone = useTier() === 'phone'
  return (
    <Toolbar className="px-3">
      <Toolbar.Search
        value={slot.search}
        onChange={(search) => setDeltas((current) => ({ ...current, search, focus: null }))}
        placeholder={t('diagnostics:deltas.search.placeholder')}
        scope={[
          t('diagnostics:deltas.search.scopeNames'),
          t('diagnostics:deltas.search.scopeFieldPaths'),
        ]}
      />
      <Toolbar.FilterChips>
        <MultiSelect
          prefix={t('diagnostics:deltas.filter.source')}
          options={sourceOptions()}
          selected={selectedValues(slot.sources, DELTA_SOURCES)}
          onChange={(next) =>
            setDeltas((current) => ({ ...current, sources: selectionOf(next, DELTA_SOURCES) }))
          }
        />
        <MultiSelect
          prefix={t('diagnostics:deltas.filter.target')}
          options={tableOptions()}
          selected={selectedValues(slot.tables, DIFF_TABLES)}
          onChange={(next) =>
            setDeltas((current) => ({ ...current, tables: selectionOf(next, DIFF_TABLES) }))
          }
        />
        <Select
          mode="segment"
          size="xs"
          label={t('diagnostics:deltas.filter.scope')}
          options={scopeOptions()}
          value={slot.scope}
          onValueChange={(scope) =>
            setDeltas((current) => ({ ...current, scope: scope as DeltaLogSlot['scope'] }))
          }
        />
        {slot.actionId !== null ? (
          <TurnTag
            actionId={slot.actionId}
            onClear={() => setDeltas((current) => ({ ...current, actionId: null }))}
          />
        ) : null}
        {phone ? (
          // Unbounded, the trigger is as wide as its branch name on web and collapses on native.
          <View className="w-36">
            <HubBranchPicker size="xs" />
          </View>
        ) : null}
      </Toolbar.FilterChips>
      <Toolbar.Sort
        label={t('diagnostics:deltas.filter.time')}
        options={timeOptions()}
        value={slot.timeRange}
        onChange={(range) =>
          setDeltas((current) => ({ ...current, timeRange: range as DeltaLogSlot['timeRange'] }))
        }
      />
    </Toolbar>
  )
}
