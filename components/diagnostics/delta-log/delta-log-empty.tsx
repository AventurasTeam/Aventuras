import type { ReactElement } from 'react'

import type { Delta } from '@/lib/db'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, type DeltaLogSlot } from '@/lib/stores'

import { clearDeltaLogFilters, WINDOW_SLACK_MS, withDeltaShown } from './delta-log-slot'
import { FilterEmptyState } from '../filter-empty-state'
import { shortActionId } from '../format'
import type { TabEmptyState } from '../tab-model'

function setDeltas(update: (slot: DeltaLogSlot) => DeltaLogSlot): void {
  diagnosticsHubStore.setSlot('deltas', update)
}

/** Filters changed since the arrival may hide its row too, so its own values go back in. */
function showFocusRow(row: Delta): void {
  const { selection } = diagnosticsHubStore.getHub()
  const branchId = selection.status === 'ready' ? selection.branchId : row.branchId
  const readBy = Date.now() + WINDOW_SLACK_MS
  setDeltas((current) => ({
    ...withDeltaShown(current, row, branchId, readBy),
    search: '',
    focus: { row, hiddenBy: null },
  }))
}

export function DeltaLogEmpty({ state }: { state: TabEmptyState<Delta> }): ReactElement {
  switch (state.kind) {
    case 'buffer-empty':
      return <FilterEmptyState title={t('diagnostics:deltas.empty.scope')} />
    case 'focus-hidden':
      return (
        <FilterEmptyState
          title={t('diagnostics:deltas.empty.focusHidden', { search: state.search })}
          actions={[
            {
              label: t('diagnostics:deltas.empty.clearFilter'),
              onPress: () => showFocusRow(state.focus),
            },
          ]}
        />
      )
    case 'filters':
      return (
        <FilterEmptyState
          title={t('diagnostics:deltas.empty.filters')}
          actions={[
            {
              label: t('diagnostics:deltas.empty.clearFilters'),
              onPress: () => setDeltas(clearDeltaLogFilters),
            },
          ]}
        />
      )
    case 'filters-with-tag':
      return (
        <FilterEmptyState
          title={t('diagnostics:deltas.empty.filtersWithTag', {
            id: shortActionId(state.actionId),
          })}
          actions={[
            ...(state.othersAtDefault
              ? []
              : [
                  {
                    label: t('diagnostics:deltas.empty.clearOtherFilters'),
                    onPress: () => setDeltas(clearDeltaLogFilters),
                  },
                ]),
            {
              label: t('diagnostics:deltas.empty.clearActionId'),
              onPress: () => setDeltas((current) => ({ ...current, actionId: null })),
            },
          ]}
        />
      )
  }
}
