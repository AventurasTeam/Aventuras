import { useMemo, type ReactElement } from 'react'
import { View } from 'react-native'

import { Toolbar } from '@/components/compounds/toolbar'
import { Chip } from '@/components/ui/chip'
import { MultiSelect } from '@/components/ui/multi-select'
import { Text } from '@/components/ui/text'
import { useDiagnosticsStore, type LogEntry } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import {
  appSettingsStore,
  diagnosticsHubStore,
  LOG_LEVELS,
  withEntryShown,
  withoutPendingFocus,
  type LogsSlot,
} from '@/lib/stores'

import { FilterEmptyState } from '../filter-empty-state'
import { shortActionId } from '../format'
import { HubRowList } from '../row-list'
import { toggled } from '../toggled'
import { TurnTag } from '../turn-tag'
import { useListExpansion } from '../use-list-expansion'
import { LogRow } from './log-row'
import {
  clearLogFilters,
  debugChipListed,
  focusHiddenByKind,
  logLevelTone,
  logMatches,
  logsEmptyState,
  sortLogs,
  subsystemOptions,
  type LogsEmptyState,
} from './logs-model'

const NO_EXPANSION_CHANGE = (): void => {}
const entryIdOf = (entry: LogEntry): string => entry.id

function setLogs(update: (slot: LogsSlot) => LogsSlot): void {
  diagnosticsHubStore.setSlot('logs', update)
}

function LogsToolbar({ slot, debugListed }: { slot: LogsSlot; debugListed: boolean }) {
  const levels = LOG_LEVELS.filter((level) => level !== 'debug' || debugListed)
  const subsystems = subsystemOptions()
  return (
    <Toolbar className="px-3">
      <Toolbar.Search
        value={slot.kind}
        onChange={(kind) => setLogs((current) => ({ ...withoutPendingFocus(current), kind }))}
        placeholder={t('diagnostics:logs.search.placeholder')}
        scope={[t('diagnostics:logs.search.scopeKind')]}
      />
      <Toolbar.FilterChips>
        <View
          role="group"
          aria-label={t('diagnostics:logs.filter.level')}
          className="shrink flex-row flex-wrap items-center gap-2"
        >
          <Text size="xs" variant="muted">
            {t('diagnostics:logs.filter.level')}
          </Text>
          {levels.map((level) => (
            <Chip
              key={level}
              tone={logLevelTone(level)}
              selected={slot.levels.includes(level)}
              onPress={() =>
                setLogs((current) => ({ ...current, levels: toggled(current.levels, level) }))
              }
            >
              {t(`diagnostics:logs.filter.levels.${level}`)}
            </Chip>
          ))}
        </View>
        <MultiSelect
          prefix={t('diagnostics:logs.filter.subsystem')}
          options={subsystems.map((value) => ({ value }))}
          selected={slot.subsystems}
          onChange={(next) =>
            setLogs((current) => ({
              ...current,
              subsystems: subsystems.filter((value) => next.includes(value)),
            }))
          }
        />
        {slot.actionId !== null ? (
          <TurnTag
            actionId={slot.actionId}
            onClear={() => setLogs((current) => ({ ...current, actionId: null }))}
          />
        ) : null}
      </Toolbar.FilterChips>
    </Toolbar>
  )
}

function LogsEmpty({ state }: { state: LogsEmptyState }): ReactElement {
  switch (state.kind) {
    case 'buffer-empty':
      return <FilterEmptyState title={t('diagnostics:logs.empty.buffer')} />
    case 'focus-hidden':
      return (
        <FilterEmptyState
          title={t('diagnostics:logs.empty.focusHidden', { kind: state.search })}
          actions={[
            {
              label: t('diagnostics:logs.empty.clearKind'),
              onPress: () =>
                setLogs((current) => ({ ...withEntryShown(current, state.focus), kind: '' })),
            },
          ]}
        />
      )
    case 'filters':
      return (
        <FilterEmptyState
          title={t('diagnostics:logs.empty.filters')}
          actions={[
            {
              label: t('diagnostics:logs.empty.clearFilters'),
              onPress: () => setLogs((current) => clearLogFilters(current, false)),
            },
          ]}
        />
      )
    case 'filters-with-tag':
      return (
        <FilterEmptyState
          title={t('diagnostics:logs.empty.filtersWithTag', {
            id: shortActionId(state.actionId),
          })}
          actions={[
            ...(state.othersAtDefault
              ? []
              : [
                  {
                    label: t('diagnostics:logs.empty.clearOtherFilters'),
                    onPress: () => setLogs((current) => clearLogFilters(current, true)),
                  },
                ]),
            {
              label: t('diagnostics:logs.empty.clearActionId'),
              onPress: () => setLogs((current) => ({ ...current, actionId: null })),
            },
          ]}
        />
      )
  }
}

export function LogsTab(): ReactElement {
  const entries = useDiagnosticsStore((state) => state.logEntries)
  const slot = diagnosticsHubStore.useHub((state) => state.slots.logs)
  const debugCapture = appSettingsStore.useAppSettings(
    (settings) => settings.diagnostics.debug_level_enabled,
  )

  const visible = useMemo(
    () => sortLogs(entries.filter((entry) => logMatches(entry, slot))),
    [entries, slot],
  )
  const expansion = useListExpansion({
    items: visible,
    keyOf: entryIdOf,
    slot,
    setSlot: setLogs,
  })
  const emptyState = logsEmptyState({
    total: entries.length,
    visible: visible.length,
    slot,
    hiddenFocus: focusHiddenByKind(entries, slot),
  })

  return (
    <View className="flex-1 gap-3 pt-3">
      <LogsToolbar slot={slot} debugListed={debugChipListed(debugCapture, entries)} />
      {emptyState !== null ? (
        <LogsEmpty state={emptyState} />
      ) : (
        <View className="min-h-0 flex-1">
          <HubRowList
            items={visible}
            keyOf={entryIdOf}
            renderRow={(entry, row) => (
              <LogRow
                entry={entry}
                expanded={row?.expanded ?? false}
                onExpandedChange={row?.onExpandedChange ?? NO_EXPANSION_CHANGE}
                showActionChip
              />
            )}
            {...expansion}
          />
        </View>
      )}
    </View>
  )
}
