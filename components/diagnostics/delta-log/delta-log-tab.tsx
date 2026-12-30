import { useEffect, useMemo, useReducer, useState, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { cursorOf, deltaRowKey, type DeltaLogScope } from '@/lib/history'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, type DeltaLogFocus } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { DeltaLogEmpty } from './delta-log-empty'
import { DeltaLogHubRow } from './delta-log-hub-row'
import { deltaLogEmptyState, focusInScope } from './delta-log-model'
import { deltaLogScopeOf } from './delta-log-scope'
import { DeltaLogToolbar } from './delta-log-toolbar'
import { FOCUS_TINT_MS, FocusTint } from './focus-tint'
import { useDeltaLogArrival } from './use-delta-log-arrival'
import { useDeltaLogCount } from './use-delta-log-count'
import { useDeltaLogPages, type DeltaLogPages, type DeltaLogRequest } from './use-delta-log-pages'
import { useDeltaLogRefresh } from './use-delta-log-refresh'
import { useDeltaNameMaps } from './use-delta-name-maps'
import { useDeltaRowViews, type DeltaRowView } from './use-delta-row-views'
import { FilterEmptyState } from '../filter-empty-state'
import { HubRowList } from '../row-list'

const SEARCH_SETTLE_MS = 250

const NO_EXPANSION_CHANGE = (): void => {}
const viewKeyOf = (view: DeltaRowView): string => view.key

// As text: the hub re-reads its selection on each focus, and a fresh scope would reset the rows.
function useDeltaLogScope(): DeltaLogScope | null {
  const text = diagnosticsHubStore.useHub((state) =>
    JSON.stringify(deltaLogScopeOf(state.slots.deltas.scope, state.selection)),
  )
  return useMemo(() => JSON.parse(text) as DeltaLogScope | null, [text])
}

/** Debounced; at once when cleared, or under a focus, whose row the old text could leave out. */
function useSettledSearch(search: string, underFocus: boolean): string {
  const typed = search.trim()
  const [settled, setSettled] = useState(typed)
  if ((typed === '' || underFocus) && settled !== typed) setSettled(typed)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), SEARCH_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [typed])
  return settled
}

/** By identity: a newer arrival may have replaced it, at the same row too. */
function dropFocus(focus: DeltaLogFocus): void {
  diagnosticsHubStore.setSlot('deltas', (slot) =>
    slot.focus === focus ? { ...slot, focus: null } : slot,
  )
}

// Kept once `over`, the focus would scroll and tint when a later refresh or switch brought its row
// back. A covered hub leaves it to the one on top, which shares the slot.
function useFocusEnd(focus: DeltaLogFocus | null, over: boolean): void {
  const routeFocused = useIsRouteFocused()
  useEffect(() => {
    if (focus !== null && over && routeFocused) dropFocus(focus)
  }, [focus, over, routeFocused])
}

function LoadingLine(): ReactElement {
  return (
    <View className="items-center px-6 py-12">
      <Text size="sm" variant="muted">
        {t('diagnostics:deltas.loading')}
      </Text>
    </View>
  )
}

function LoadOlder({ pages }: { pages: DeltaLogPages }): ReactElement {
  return (
    <View className="items-center py-3">
      <Button
        variant="secondary"
        onPress={pages.loadMore}
        loading={pages.status === 'loading-more'}
      >
        <Text>{t('diagnostics:deltas.loadOlder')}</Text>
      </Button>
    </View>
  )
}

// `inert` keeps Tab out on web; RN's own types don't know it.
const UNREACHABLE: object = { style: POINTER_EVENTS_NONE, inert: true }

function DeltaLogList({
  views,
  focus,
  footer,
}: {
  views: readonly DeltaRowView[]
  focus: DeltaLogFocus | null
  footer: ReactNode
}): ReactElement {
  const [openKey, setOpenKey] = useState<string | null>(null)
  // Ends with its row: a reversal's row that a redo brings back would otherwise open its viewer.
  if (openKey !== null && !views.some((view) => view.key === openKey)) setOpenKey(null)
  const [tintKey, setTintKey] = useState<string | null>(null)
  useEffect(() => {
    if (tintKey === null) return
    const timer = setTimeout(() => setTintKey(null), FOCUS_TINT_MS)
    return () => clearTimeout(timer)
  }, [tintKey])
  const focusKey = focus === null ? null : deltaRowKey(focus.row)
  // On its way to the row the list shows others that it passes, some with no name read yet. Out of
  // sight, not unmounted: it has to lay out to land.
  const underWay = focus !== null
  // On what the list holds, not on the list: a drag on it still ends its search.
  const unreachable = underWay ? UNREACHABLE : undefined
  return (
    <View className="min-h-0 flex-1">
      <View
        className={cn('min-h-0 flex-1', underWay && 'opacity-0')}
        aria-hidden={underWay || undefined}
      >
        <HubRowList
          items={views}
          keyOf={viewKeyOf}
          renderRow={(view, row) => (
            <FocusTint active={view.key === tintKey}>
              <View {...unreachable}>
                <DeltaLogHubRow
                  view={view}
                  expanded={row?.expanded ?? false}
                  onExpandedChange={row?.onExpandedChange ?? NO_EXPANSION_CHANGE}
                  showActionChip
                />
              </View>
            </FocusTint>
          )}
          expandedId={openKey}
          onExpandedChange={setOpenKey}
          focusId={focusKey}
          onFocusDone={() => {
            if (focus === null) return
            // Also reported for a row that has left the list.
            if (views.some((view) => view.key === focusKey)) setTintKey(focusKey)
            dropFocus(focus)
          }}
          footer={footer === undefined ? undefined : <View {...unreachable}>{footer}</View>}
        />
      </View>
      {underWay ? (
        <View className="absolute inset-x-0 top-0" style={POINTER_EVENTS_NONE}>
          <LoadingLine />
        </View>
      ) : null}
    </View>
  )
}

/** The rows, or what stands in their place. */
function DeltaLogBody({
  applying,
  empty,
  pages,
  onRetry,
  children,
}: {
  applying: boolean
  empty: ReturnType<typeof deltaLogEmptyState>
  pages: DeltaLogPages
  onRetry: () => void
  children: ReactNode
}): ReactNode {
  if (applying) return <LoadingLine />
  // Ahead of the pages, which read `loading` while a hidden focus stops them.
  if (empty?.kind === 'focus-hidden') return <DeltaLogEmpty state={empty} />
  if (pages.status === 'loading') return <LoadingLine />
  if (pages.status === 'failed') {
    return (
      <FilterEmptyState
        title={t('diagnostics:deltas.failed')}
        actions={[{ label: t('diagnostics:deltas.retry'), onPress: onRetry }]}
      />
    )
  }
  return empty === null ? children : <DeltaLogEmpty state={empty} />
}

export function DeltaLogTab(): ReactElement | null {
  const slot = diagnosticsHubStore.useHub((state) => state.slots.deltas)
  const { sources, tables, timeRange, actionId } = slot
  const [version, refresh] = useReducer((n: number) => n + 1, 0)
  useDeltaLogRefresh(refresh)
  const mapsFor = useDeltaNameMaps(version)
  const applying = useDeltaLogArrival(mapsFor)
  const scope = useDeltaLogScope()
  const focus = focusInScope(slot.focus, scope)
  const search = useSettledSearch(slot.search, focus !== null)

  const stopped = applying || (focus !== null && focus.hiddenBy !== null)
  const request = useMemo<DeltaLogRequest | null>(
    () =>
      stopped || scope === null ? null : { scope, sources, tables, timeRange, actionId, search },
    [stopped, scope, sources, tables, timeRange, actionId, search],
  )
  const pages = useDeltaLogPages({
    request,
    mapsFor,
    through: focus === null ? null : cursorOf(focus.row),
  })
  const focusRowMissing =
    focus !== null &&
    pages.status === 'ready' &&
    !pages.rows.some((row) => deltaRowKey(row) === deltaRowKey(focus.row))
  useFocusEnd(slot.focus, scope !== null && (focus === null || focusRowMissing))
  // Here, not in the list: the names it has read outlive a change of filter.
  const views = useDeltaRowViews(pages.rows, { branchLabels: slot.scope === 'all' })
  const { count, retry: retryCount } = useDeltaLogCount(scope)
  const empty = deltaLogEmptyState({ slot, focus, rows: pages.rows.length, count })

  // The badge's count can have failed with the page, and nothing else would read it for a while.
  const retry = () => {
    pages.retry()
    retryCount()
  }

  if (scope === null) return null
  return (
    <View className="flex-1 gap-3 pt-3">
      <DeltaLogToolbar />
      <DeltaLogBody applying={applying} empty={empty} pages={pages} onRetry={retry}>
        <DeltaLogList
          views={views}
          focus={focus}
          footer={pages.hasMore ? <LoadOlder pages={pages} /> : undefined}
        />
      </DeltaLogBody>
    </View>
  )
}
