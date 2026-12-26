import { useState, type ReactElement } from 'react'
import { Platform, View } from 'react-native'

import { diagnosticsHubStore, type TurnsSelection } from '@/lib/stores'

import { useDeltaRowViews } from '../delta-log/use-delta-row-views'
import { HubRowList } from '../row-list'
import { useHubDiagnostics } from '../use-hub-diagnostics'
import { deltasMayBeMissing, mayHaveLostRows } from './buffer-truth'
import { ContextHeader } from './context-header'
import { runsOf, type TurnsScope } from './group-turns'
import { createPaneItems, type PaneItem } from './pane-items'
import { PaneRow } from './pane-sections'
import { pressTurns } from './press-turns'
import { openRow } from './turns-slot'
import { useHeldItems } from './use-held-items'
import { useScopeRows } from './use-scope-rows'
import { useStackedRows } from './use-stacked-rows'
import type { BoundariesRead } from './use-turn-boundaries'
import { useTurnDeltas } from './use-turn-deltas'

const paneKeyOf = (item: PaneItem): string => item.key

function selectionKeyOf(selection: TurnsSelection | null): string {
  if (selection === null) return 'none'
  return selection.kind === 'turn' ? `turn:${selection.key}` : `run:${selection.actionId}`
}

function PaneList({
  scope,
  read,
}: {
  scope: TurnsScope
  read: BoundariesRead | null
}): ReactElement {
  const stacked = useStackedRows()
  const openCallId = diagnosticsHubStore.useHub((state) => state.slots.turns.openCallId)
  const openLogId = diagnosticsHubStore.useHub((state) => state.slots.turns.openLogId)
  const startedAt = runsOf(scope)[0].startedAt
  const callsMayBeMissing = useHubDiagnostics((state) =>
    mayHaveLostRows(startedAt, state.lastEvictedTurnCallAt),
  )
  const logsMayBeMissing = useHubDiagnostics((state) =>
    mayHaveLostRows(startedAt, state.lastEvictedTurnLogAt),
  )
  const { calls, logs } = useScopeRows(scope)
  const deltas = useTurnDeltas(scope, read)
  const deltaViews = useDeltaRowViews(deltas.rows)
  const [paneItems] = useState(createPaneItems)
  // The row whose Sheet is open. Kept here, not in the slot: a Sheet never reopens with the hub.
  const [sheetKey, setSheetKey] = useState<string | null>(null)

  const items = paneItems({
    scope,
    calls: { rows: calls, mayBeMissing: callsMayBeMissing },
    logs: { rows: logs, mayBeMissing: logsMayBeMissing },
    deltas: {
      status: deltas.status,
      views: deltaViews,
      mayBeMissing: scope.kind === 'turn' && deltasMayBeMissing(scope.turn, read),
    },
  })
  // A call or a log line opens in a Sheet in the stacked form alone; a delta's viewer always is one.
  const opensSheet = (item: PaneItem): boolean => stacked || item.kind === 'delta'
  const sheetItem = items.find((item) => item.key === sheetKey)
  const sheetOpen = sheetItem !== undefined && opensSheet(sheetItem)
  // FlatList unmounts a row that newer ones push out of its window, and its open Sheet with it.
  const held = Platform.OS !== 'web' && sheetOpen
  const shown = useHeldItems(items, paneKeyOf, held)
  // Ends with its row, or with the form that had it: either one's return would otherwise reopen it.
  // The live items say so, since held ones never lose a row.
  if (sheetKey !== null && !sheetOpen) setSheetKey(null)

  const isOpen = (item: PaneItem): boolean => {
    if (opensSheet(item)) return item.key === sheetKey
    if (item.kind === 'call') return item.call.id === openCallId
    return item.kind === 'log' && item.entry.id === openLogId
  }
  const setOpen = (item: PaneItem, open: boolean): void => {
    if (opensSheet(item)) {
      // A Sheet closing late clears its own key alone, never the one opened since.
      setSheetKey((current) => (open ? item.key : current === item.key ? null : current))
      // A press like any other: an arrival landing later would take the Sheet away.
      if (open) pressTurns((slot) => slot)
    } else if (item.kind === 'call') {
      pressTurns((slot) => openRow(slot, 'calls', open ? item.call.id : null))
    } else if (item.kind === 'log') {
      pressTurns((slot) => openRow(slot, 'logs', open ? item.entry.id : null))
    }
  }
  const showActionChip = scope.kind === 'turn'

  return (
    <View className="min-h-0 flex-1">
      <HubRowList
        items={shown}
        keyOf={paneKeyOf}
        openKeys={shown.filter(isOpen).map(paneKeyOf)}
        renderRow={(item) => (
          <PaneRow
            item={item}
            stacked={stacked}
            showActionChip={showActionChip}
            expanded={isOpen(item)}
            onExpandedChange={(expanded) => setOpen(item, expanded)}
          />
        )}
      />
    </View>
  )
}

/** One turn's or run's timeline, calls, log lines and deltas under its identity, live while it runs. */
export function DetailPane({
  scope,
  read,
}: {
  scope: TurnsScope
  read: BoundariesRead | null
}): ReactElement {
  // As stored, not as resolved: a run that joins its turn keeps the list, and its place in it.
  const selectionKey = diagnosticsHubStore.useHub((state) =>
    selectionKeyOf(state.slots.turns.selection),
  )
  return (
    <View className="min-h-0 flex-1">
      <ContextHeader scope={scope} read={read} />
      <PaneList key={selectionKey} scope={scope} read={read} />
    </View>
  )
}
