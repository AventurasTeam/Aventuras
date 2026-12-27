import { useState, type ReactElement } from 'react'
import { ScrollView, View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import type { CaptureColumns } from '@/lib/probe'
import { diagnosticsHubStore, withCaptureOpen, type ProbeSlot } from '@/lib/stores'

import { CaptureCard } from './capture-card'
import { ClearCapturesConfirm, DeleteCaptureConfirm } from './capture-confirms'
import { CaptureEmpty, captureEmptyKind, capturesElsewhere, showsFilterRow } from './capture-empty'
import { CaptureFilterRow } from './capture-filter-row'
import { visibleCaptures } from './capture-list-model'
import { FailedWritesLine } from './failed-writes-line'
import { ReadFailed } from './read-failed'
import { notInStoryNow } from './standing'
import { StatusLine } from './status-line'
import { useCaptureList, type CaptureListRead } from './use-capture-list'
import { useCaptureTotals, type CaptureTotalsRead } from './use-capture-totals'
import { useFailedCaptureWrites } from './use-failed-capture-writes'
import { useStandingFacts } from './use-standing-replies'
import { useStoryProbeSwitch, type ProbeSwitch } from './use-story-probe-switch'
import { useStorySettingsLink } from './use-story-settings-link'

/**
 * The rows; for a branch with none the totals too, which say whether another has any; and
 * for a story with none its switch, which says why.
 */
function readStateOf(
  { rows, failed }: CaptureListRead,
  { totals, failed: totalsFailed }: CaptureTotalsRead,
  branchId: string,
  probe: ProbeSwitch | null,
): 'loading' | 'failed' | 'landed' {
  if (rows === null) return failed ? 'failed' : 'loading'
  if (rows.length > 0) return 'landed'
  if (totals === null) return totalsFailed ? 'failed' : 'loading'
  return probe === null && !capturesElsewhere(totals, branchId) ? 'loading' : 'landed'
}

function setProbe(patch: Partial<Pick<ProbeSlot, 'filter' | 'sort'>>): void {
  diagnosticsHubStore.setSlot('probe', (slot) => {
    const next = { ...slot, ...patch }
    return next.filter === slot.filter && next.sort === slot.sort ? slot : next
  })
}

function openCapture({ id: captureId, branchId, summary }: CaptureColumns): void {
  // An unreadable card doesn't open, and has no number to title the hub with.
  if (summary.state !== 'readable') return
  const { entry_number: entryNumber } = summary.summary
  diagnosticsHubStore.setSlot('probe', (slot) =>
    withCaptureOpen(slot, { branchId, captureId, entryNumber }),
  )
}

function LoadingLine(): ReactElement {
  return (
    <View className="items-center px-6 py-12">
      <Text size="sm" variant="muted">
        {`${t('diagnostics:probe.list.loading')}${LABEL_SLACK}`}
      </Text>
    </View>
  )
}

function CaptureCards({
  rows,
  nowMs,
  onDelete,
}: {
  rows: readonly CaptureColumns[]
  nowMs: number
  onDelete: (captureId: string) => void
}): ReactElement {
  const facts = useStandingFacts()
  return (
    <ScrollView
      testID="diagnostics-capture-list"
      keyboardShouldPersistTaps="handled"
      className="min-h-0 flex-1"
      contentContainerClassName="gap-2 px-3 pb-3"
    >
      {rows.map((row) => (
        <CaptureCard
          key={row.id}
          row={row}
          tagged={notInStoryNow(row, facts)}
          nowMs={nowMs}
          onOpen={() => openCapture(row)}
          onDelete={() => onDelete(row.id)}
        />
      ))}
    </ScrollView>
  )
}

/** The selected branch's captures, with the story's status and what clears them. */
export function ProbeListPane({
  storyId,
  branchId,
}: {
  storyId: string
  branchId: string
}): ReactElement {
  const list = useCaptureList(branchId)
  const totalsRead = useCaptureTotals(storyId, { resting: true })
  const probe = useStoryProbeSwitch(storyId)
  const failedWrites = useFailedCaptureWrites(storyId)
  const openStorySettings = useStorySettingsLink(storyId)
  const filter = diagnosticsHubStore.useHub((state) => state.slots.probe.filter)
  const sort = diagnosticsHubStore.useHub((state) => state.slots.probe.sort)
  const { rows, landedAt } = list
  const { totals } = totalsRead

  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const [askedOn, setAskedOn] = useState(branchId)
  // Each question ends with what it asks about, or a later list would open it again.
  if (askedOn !== branchId) {
    setAskedOn(branchId)
    setDeletingId(null)
    setClearing(false)
  }
  if (deletingId !== null && rows !== null && !rows.some((row) => row.id === deletingId)) {
    setDeletingId(null)
  }
  const nothingToClear = totals === null || totals.count === 0
  if (clearing && nothingToClear) setClearing(false)

  const shown = rows === null ? [] : visibleCaptures(rows, filter, sort)
  const empty =
    rows === null
      ? null
      : captureEmptyKind({
          totals,
          branchId,
          // Either way the filter row goes; `readStateOf` holds the words back until it is known.
          probe: probe ?? 'off',
          branchRows: rows.length,
          shown: shown.length,
        })
  const state = readStateOf(list, totalsRead, branchId, probe)

  return (
    <View className="min-h-0 flex-1 gap-3 pt-3">
      <View className="px-3">
        <StatusLine
          probe={probe}
          totals={totals}
          branchId={branchId}
          onOpenStorySettings={openStorySettings}
        />
      </View>
      {showsFilterRow(empty) ? (
        <CaptureFilterRow
          filter={filter}
          sort={sort}
          onFilter={(next) => setProbe({ filter: next })}
          onSort={(next) => setProbe({ sort: next })}
          onClear={() => setClearing(true)}
          clearDisabled={nothingToClear}
        />
      ) : null}
      {failedWrites > 0 ? (
        <View className="px-3">
          <FailedWritesLine
            count={failedWrites}
            onOpenLogs={() => diagnosticsHubStore.openTab('logs')}
          />
        </View>
      ) : null}
      {state === 'loading' ? <LoadingLine /> : null}
      {state === 'failed' ? (
        <ReadFailed
          title={t('diagnostics:probe.list.failed')}
          retryLabel={t('diagnostics:probe.list.retry')}
          onRetry={() => {
            list.retry()
            totalsRead.retry()
          }}
        />
      ) : null}
      {state === 'landed' && empty !== null ? (
        <CaptureEmpty kind={empty} onOpenStorySettings={openStorySettings} />
      ) : null}
      {state === 'landed' && empty === null && landedAt !== null ? (
        // Keyed: another branch's list starts at its top.
        <CaptureCards key={branchId} rows={shown} nowMs={landedAt} onDelete={setDeletingId} />
      ) : null}
      <DeleteCaptureConfirm
        target={deletingId === null ? null : { branchId, captureId: deletingId, entryNumber: null }}
        onClose={() => setDeletingId(null)}
      />
      {totals !== null ? (
        <ClearCapturesConfirm
          open={clearing}
          onOpenChange={setClearing}
          storyId={storyId}
          totals={totals}
          probeOn={probe === 'on'}
        />
      ) : null}
    </View>
  )
}
