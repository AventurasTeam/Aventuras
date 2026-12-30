import {
  memo,
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from 'react'
import { Platform, ScrollView, View, type ScrollViewProps } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { useReclaimLostFocus } from '@/components/ui/focus-hand-off'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import type { CaptureColumns } from '@/lib/probe'
import { diagnosticsHubStore, withCaptureOpen, type ProbeSlot } from '@/lib/stores'

import { CaptureCard } from './capture-card'
import { ClearCapturesConfirm, DeleteCaptureConfirm } from './capture-confirms'
import { CaptureEmpty, captureEmptyKind, capturesElsewhere, showsFilterRow } from './capture-empty'
import { CaptureFilterRow } from './capture-filter-row'
import { visibleCaptures } from './capture-list-model'
import { EmptyWithAction } from './empty-with-action'
import { FailedWritesLine } from './failed-writes-line'
import { notInStoryNow, type StandingFacts } from './standing'
import { StatusLine } from './status-line'
import { useCaptureList, type CaptureListRead } from './use-capture-list'
import { useCaptureTotals, type CaptureTotalsRead } from './use-capture-totals'
import { useFailedCaptureWrites } from './use-failed-capture-writes'
import { useStandingFacts } from './use-standing-replies'
import { useStoryProbeSwitch, type ProbeSwitch } from './use-story-probe-switch'
import { useStorySettingsLink } from './use-story-settings-link'
import { followTopThreshold } from '../follow-top'
import { formatCaptureTime } from '../format'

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
  if (failed) return 'failed'
  if (rows === null) return 'loading'
  if (rows.length > 0) return 'landed'
  // Totals held from an earlier read too: they can miscount what has changed since.
  if (totalsFailed) return 'failed'
  if (totals === null) return 'loading'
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

/** A card that renders again only for its own row, its tag or another day. */
const ListedCard = memo(function ListedCard({
  row,
  tagged,
  dayMs,
  onDelete,
}: {
  row: CaptureColumns
  tagged: boolean
  dayMs: number
  onDelete: (captureId: string) => void
}): ReactElement {
  return (
    <CaptureCard
      row={row}
      tagged={tagged}
      nowMs={dayMs}
      onOpen={() => openCapture(row)}
      onDelete={() => onDelete(row.id)}
    />
  )
})

// About a phone's first screen: mounting all 100 at the cap blocks a phone for a second.
const FIRST_CARDS = 10
// An update starts an unfinished render over, so in one go the rest would wait for a run to end.
const STEP_CARDS = 20

/** The first rows, those a step has reached, and `room` more. */
function rowsWithin(
  rows: readonly CaptureColumns[],
  reached: ReadonlySet<string>,
  room = 0,
): readonly CaptureColumns[] {
  let left = room
  return rows.filter((row, index) => index < FIRST_CARDS || reached.has(row.id) || left-- > 0)
}

/**
 * The rows to draw now: the first ones, then a step more in each of the renders after, which React
 * can interrupt. No change takes away a card of the first draw or of a step while the list keeps it.
 */
function useDrawnRows(rows: readonly CaptureColumns[]): readonly CaptureColumns[] {
  const [reached, setReached] = useState<ReadonlySet<string>>(
    () => new Set(rows.slice(0, FIRST_CARDS).map((row) => row.id)),
  )
  useEffect(() => {
    const next = rowsWithin(rows, reached, STEP_CARDS)
    const same = next.length === reached.size && next.every((row) => reached.has(row.id))
    // The whole set, not what to add: the steps that updates cut short don't pile up into one.
    // Even when it is the same: it overtakes a step still waiting, asked for by other rows.
    startTransition(() => setReached(same ? reached : new Set(next.map((row) => row.id))))
  }, [rows, reached])
  return rowsWithin(rows, reached)
}

/** Native keeps the cards in view in place as rows change above them; a browser does by itself. */
function useScrollAnchor(
  arrangement: string,
): Pick<ScrollViewProps, 'maintainVisibleContentPosition' | 'onContentSizeChange'> {
  // Behind a capture opened first every card sits at 0: anchored to one, Back would jump to it.
  const [laidOut, setLaidOut] = useState(false)
  // Not in the commit of another filter or sort: the list would follow a card to its new place.
  const [anchoredIn, setAnchoredIn] = useState(arrangement)
  useEffect(() => setAnchoredIn(arrangement), [arrangement])
  return {
    maintainVisibleContentPosition:
      laidOut && anchoredIn === arrangement
        ? { minIndexForVisible: 0, autoscrollToTopThreshold: followTopThreshold() }
        : undefined,
    onContentSizeChange: (_, height) => {
      if (height > 0) setLaidOut(true)
    },
  }
}

/** Another filter or sort starts the list at its top; rows that change leave it where it is. */
function useTopOfArrangement(arrangement: string): RefObject<ScrollView | null> {
  const list = useRef<ScrollView>(null)
  const shownIn = useRef(arrangement)
  // In the commit that lets the scroll anchor go, so no card holds the list down.
  useLayoutEffect(() => {
    if (shownIn.current === arrangement) return
    shownIn.current = arrangement
    list.current?.scrollTo({ y: 0, animated: false })
  }, [arrangement])
  return list
}

function CaptureCards({
  rows,
  arrangement,
  facts,
  landedAt,
  onDelete,
}: {
  rows: readonly CaptureColumns[]
  /** The filter and the sort the rows stand in. */
  arrangement: string
  facts: StandingFacts
  landedAt: number
  onDelete: (captureId: string) => void
}): ReactElement {
  const drawn = useDrawnRows(rows)
  const anchor = useScrollAnchor(arrangement)
  const list = useTopOfArrangement(arrangement)
  // A card's time asks only which day and year it is.
  const dayMs = new Date(landedAt).setHours(0, 0, 0, 0)
  // Native has no such roles, and its scroll anchor holds on to a direct child of the scroller.
  const web = Platform.OS === 'web'
  const cards = drawn.map((row) => {
    const card = (
      <ListedCard
        key={row.id}
        row={row}
        tagged={notInStoryNow(row, facts)}
        dayMs={dayMs}
        onDelete={onDelete}
      />
    )
    if (!web) return card
    // By place among the rows: one not drawn yet can stand before a card that is.
    const place = rows.indexOf(row) + 1
    return (
      <div key={row.id} role="listitem" aria-setsize={rows.length} aria-posinset={place}>
        {card}
      </div>
    )
  })
  return (
    <ScrollView
      ref={list}
      testID="diagnostics-capture-list"
      keyboardShouldPersistTaps="handled"
      className="min-h-0 flex-1"
      contentContainerClassName="gap-2 px-3 pb-3"
      {...anchor}
    >
      {web ? (
        <div role="list" className="flex flex-col gap-2">
          {cards}
        </div>
      ) : (
        cards
      )}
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
  // Here, not in the cards: a tag that lands long after its card pushes the list down on phone.
  const facts = useStandingFacts()
  const probe = useStoryProbeSwitch(storyId)
  const failedWrites = useFailedCaptureWrites(storyId)
  const openStorySettings = useStorySettingsLink(storyId)
  const filter = diagnosticsHubStore.useHub((state) => state.slots.probe.filter)
  const sort = diagnosticsHubStore.useHub((state) => state.slots.probe.sort)
  const { rows, landedAt } = list
  const { totals } = totalsRead

  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deletedId, setDeletedId] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const [askedOn, setAskedOn] = useState(branchId)
  // Each question ends with what it asks about, or a later list would open it again.
  if (askedOn !== branchId) {
    setAskedOn(branchId)
    setDeletingId(null)
    setClearing(false)
  }
  const deleting = rows?.find((row) => row.id === deletingId)
  if (deletingId !== null && rows !== null && deleting === undefined) setDeletingId(null)
  const nothingToClear = totals === null || totals.count === 0
  if (clearing && nothingToClear) setClearing(false)

  const shown = rows === null ? [] : visibleCaptures(rows, filter, sort)
  const state = readStateOf(list, totalsRead, branchId, probe)
  const empty =
    rows === null || state === 'failed'
      ? null
      : captureEmptyKind({
          totals,
          branchId,
          // Either way the filter row goes; `readStateOf` holds the words back until it is known.
          probe: probe ?? 'off',
          branchRows: rows.length,
          shown: shown.length,
        })
  const controls = showsFilterRow(empty)
  // `Delete` goes with its card, `Clear all captures` with its row, `Retry` as it reads. Not keyed by the rows: a
  // capture that is written or evicted moves no focus.
  const gone = rows?.some((row) => row.id === deletedId) === false ? deletedId : null
  const column = useRef<View>(null)
  useReclaimLostFocus(column, `${controls} ${state === 'failed'} ${gone}`)

  return (
    <>
      <View ref={column} className="min-h-0 flex-1 gap-3 pt-3 web:outline-none">
        <View className="px-3">
          <StatusLine
            probe={probe}
            totals={totals}
            branchId={branchId}
            onOpenStorySettings={openStorySettings}
          />
        </View>
        {controls ? (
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
          <EmptyWithAction
            title={t('diagnostics:probe.list.failed')}
            label={t('diagnostics:probe.list.retry')}
            onPress={() => {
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
          <CaptureCards
            key={branchId}
            rows={shown}
            arrangement={`${filter} ${sort}`}
            facts={facts}
            landedAt={landedAt}
            onDelete={setDeletingId}
          />
        ) : null}
      </View>
      {/* Outside the column: its gap falls round a closed confirm too, and cuts the list short. */}
      <DeleteCaptureConfirm
        target={
          deleting === undefined || landedAt === null
            ? null
            : {
                branchId,
                captureId: deleting.id,
                time: formatCaptureTime(deleting.capturedAt, landedAt),
              }
        }
        onClose={() => setDeletingId(null)}
        onDeleted={setDeletedId}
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
    </>
  )
}
