import { useMemo, type ReactElement } from 'react'
import { View } from 'react-native'

import { Toolbar } from '@/components/compounds/toolbar'
import { Chip, type ChipTone } from '@/components/ui/chip'
import { MultiSelect } from '@/components/ui/multi-select'
import { Text } from '@/components/ui/text'
import type { HttpCall } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import {
  appSettingsStore,
  CALL_STATES,
  diagnosticsHubStore,
  STATUS_BUCKETS,
  withCallShown,
  withoutPendingFocus,
  type CallLogSlot,
  type CallState,
  type StatusBucket,
} from '@/lib/stores'
import { cn } from '@/lib/utils'

import { FilterEmptyState } from '../filter-empty-state'
import { shortActionId } from '../format'
import { HubRowList } from '../row-list'
import { emptyStateOf, toggled, type TabEmptyState } from '../tab-model'
import { TurnTag } from '../turn-tag'
import { useHubDiagnostics } from '../use-hub-diagnostics'
import { useListExpansion } from '../use-list-expansion'
import {
  callFiltersAtDefault,
  callMatches,
  clearCallFilters,
  focusHiddenBySearch,
  sortCalls,
  sourceOptions,
  statusBucketTone,
  type SourceOption,
} from './call-log-model'
import { CallLogRow } from './call-log-row'

const STATE_TONE: Record<CallState, ChipTone> = {
  in_flight: 'neutral',
  completed: 'success',
  failed: 'danger',
}

const TONE_DOT_CLASS: Record<ChipTone, string> = {
  neutral: 'bg-fg-muted',
  success: 'bg-success-mark',
  info: 'bg-info-mark',
  warning: 'bg-warning-mark',
  danger: 'bg-danger-mark',
}

const NO_EXPANSION_CHANGE = (): void => {}
const callIdOf = (call: HttpCall): string => call.id

function setCalls(update: (slot: CallLogSlot) => CallLogSlot): void {
  diagnosticsHubStore.setSlot('calls', update)
}

/** The slot stores what is hidden, so a source first seen later shows; one since gone stays hidden. */
function withShownSources(
  slot: CallLogSlot,
  present: readonly SourceOption[],
  shown: readonly string[],
): CallLogSlot {
  const presentValues = present.map((option) => option.value)
  return {
    ...slot,
    hiddenSources: [
      ...slot.hiddenSources.filter((source) => !presentValues.includes(source)),
      ...presentValues.filter((source) => !shown.includes(source)),
    ],
  }
}

function StatusDot({ bucket }: { bucket: StatusBucket }) {
  return <View className={cn('size-2 rounded-full', TONE_DOT_CLASS[statusBucketTone(bucket)])} />
}

function CallLogToolbar({
  slot,
  sources,
}: {
  slot: CallLogSlot
  sources: readonly SourceOption[]
}) {
  const shownSources = sources
    .filter((option) => !slot.hiddenSources.includes(option.value))
    .map((option) => option.value)
  return (
    <Toolbar className="px-3">
      <Toolbar.Search
        value={slot.search}
        onChange={(search) => setCalls((current) => ({ ...withoutPendingFocus(current), search }))}
        placeholder={t('diagnostics:calls.search.placeholder')}
        scope={[t('diagnostics:calls.search.scopeUrl'), t('diagnostics:calls.search.scopeBody')]}
      />
      <Toolbar.FilterChips>
        <View
          role="group"
          aria-label={t('diagnostics:calls.filter.state')}
          className="shrink flex-row flex-wrap items-center gap-2"
        >
          <Text size="xs" variant="muted">
            {t('diagnostics:calls.filter.state')}
          </Text>
          {CALL_STATES.map((state) => (
            <Chip
              key={state}
              tone={STATE_TONE[state]}
              selected={slot.states.includes(state)}
              onPress={() =>
                setCalls((current) => ({ ...current, states: toggled(current.states, state) }))
              }
            >
              {t(`diagnostics:calls.filter.states.${state}`)}
            </Chip>
          ))}
        </View>
        <MultiSelect
          prefix={t('diagnostics:calls.filter.source')}
          options={sources}
          selected={shownSources}
          onChange={(next) => setCalls((current) => withShownSources(current, sources, next))}
        />
        <MultiSelect
          prefix={t('diagnostics:calls.filter.status')}
          options={STATUS_BUCKETS.map((bucket) => ({
            value: bucket,
            label: bucket,
            leading: <StatusDot bucket={bucket} />,
          }))}
          selected={slot.buckets}
          onChange={(next) =>
            setCalls((current) => ({
              ...current,
              buckets: STATUS_BUCKETS.filter((bucket) => next.includes(bucket)),
            }))
          }
        />
        {slot.actionId !== null ? (
          <TurnTag
            actionId={slot.actionId}
            onClear={() => setCalls((current) => ({ ...current, actionId: null }))}
          />
        ) : null}
      </Toolbar.FilterChips>
    </Toolbar>
  )
}

function CallLogEmpty({ state }: { state: TabEmptyState<HttpCall> }): ReactElement {
  switch (state.kind) {
    case 'buffer-empty':
      return <FilterEmptyState title={t('diagnostics:calls.empty.buffer')} />
    case 'focus-hidden':
      return (
        <FilterEmptyState
          title={t('diagnostics:calls.empty.focusHidden', { search: state.search })}
          actions={[
            {
              label: t('diagnostics:calls.empty.clearUrl'),
              onPress: () =>
                setCalls((current) => ({ ...withCallShown(current, state.focus), search: '' })),
            },
          ]}
        />
      )
    case 'filters':
      return (
        <FilterEmptyState
          title={t('diagnostics:calls.empty.filters')}
          actions={[
            {
              label: t('diagnostics:calls.empty.clearFilters'),
              onPress: () => setCalls((current) => clearCallFilters(current, false)),
            },
          ]}
        />
      )
    case 'filters-with-tag':
      return (
        <FilterEmptyState
          title={t('diagnostics:calls.empty.filtersWithTag', {
            id: shortActionId(state.actionId),
          })}
          actions={[
            ...(state.othersAtDefault
              ? []
              : [
                  {
                    label: t('diagnostics:calls.empty.clearOtherFilters'),
                    onPress: () => setCalls((current) => clearCallFilters(current, true)),
                  },
                ]),
            {
              label: t('diagnostics:calls.empty.clearActionId'),
              onPress: () => setCalls((current) => ({ ...current, actionId: null })),
            },
          ]}
        />
      )
  }
}

export function CallLogTab(): ReactElement {
  const calls = useHubDiagnostics((state) => state.httpCalls)
  const slot = diagnosticsHubStore.useHub((state) => state.slots.calls)
  const providers = appSettingsStore.useAppSettings((settings) => settings.providers)

  const sources = useMemo(
    () =>
      sourceOptions(
        calls,
        (providerId) => providers.find((provider) => provider.id === providerId)?.displayName,
      ),
    [calls, providers],
  )
  const visible = useMemo(
    () => sortCalls(calls.filter((call) => callMatches(call, slot))),
    [calls, slot],
  )
  const expansion = useListExpansion({
    items: visible,
    keyOf: callIdOf,
    slot,
    setSlot: setCalls,
  })
  const emptyState = emptyStateOf({
    total: calls.length,
    visible: visible.length,
    hiddenFocus: focusHiddenBySearch(calls, slot),
    search: slot.search,
    actionId: slot.actionId,
    othersAtDefault: callFiltersAtDefault(slot),
  })

  return (
    <View className="flex-1 gap-3 pt-3">
      <CallLogToolbar slot={slot} sources={sources} />
      {emptyState !== null ? (
        <CallLogEmpty state={emptyState} />
      ) : (
        <View className="min-h-0 flex-1">
          <HubRowList
            items={visible}
            keyOf={callIdOf}
            renderRow={(call, row) => (
              <CallLogRow
                call={call}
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
