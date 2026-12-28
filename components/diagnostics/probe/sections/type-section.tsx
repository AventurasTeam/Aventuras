import { useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { PixelRatio, ScrollView, View, type ViewStyle } from 'react-native'

import { Chip } from '@/components/ui/chip'
import { EmptyState } from '@/components/ui/empty-state'
import { useTier } from '@/hooks/use-tier'
import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { StoredCapture } from '@/lib/probe'
import type { RankerParams, RetrievalType } from '@/lib/retrieval'
import type { ProbeView } from '@/lib/stores'

import { isExpanded, keywordKey, toggleExpanded } from './expanded'
import { funnelOf, matchesOfType } from './funnel'
import { FunnelLine } from './funnel-line'
import { keywordMatchLines, type KeywordMatchLine } from './keyword-matches'
import { KeywordMatchesBlock } from './keyword-matches-block'
import { rankedTypes } from './ranked'
import { RowSheet } from './row-sheet'
import { nameColumn, scoreColumns } from './score-cells'
import { mutedRow, rowLabelOf, type ColumnContext } from './score-columns'
import {
  baseRowFilters,
  filterRows,
  orderRows,
  revivedSet,
  rowKeysOf,
  rowsOf,
  type RowFilterOption,
  type ScoreRow,
} from './score-rows'
import { ScoreTable } from './score-table'
import { rowHeightOf, type ScoreTableHandle } from './score-table-shared'
import {
  OPEN_MATCHES_LEAST,
  SECTION_GAP,
  tableMinimum,
  useLaidOut,
  type Above,
} from './table-minimum'
import { typeLabel } from './type-label'
import { useRowSheet } from '../../row-disclosure'

export type TypeSectionData = {
  rows: readonly ScoreRow[]
  funnel: ProbeCapturePayload['funnels'][RetrievalType]
  ranker: RankerParams
}

type TypeSectionProps = {
  capture: StoredCapture
  type: RetrievalType
  view: ProbeView
  onViewChange: (view: ProbeView) => void
  /** Default `baseRowFilters()`. */
  filterOptions?: readonly RowFilterOption[]
  /** Default: the capture's own rows, funnel and ranker values. `rows` is the type's whole pool. */
  data?: TypeSectionData
  /**
   * Drawn above the funnel line, whole where the type was never ranked. Over a table the caller
   * caps it, and it must be able to shrink and scroll: on a short screen it gives way to the rows.
   */
  notice?: ReactNode
}

type RankedProps = Omit<TypeSectionProps, 'capture'> & { payload: ProbeCapturePayload }

// ScrollViews grow by default. Closed, the block is one tap target and keeps its height.
const KEYWORDS_CLOSED: ViewStyle = { flexGrow: 0, flexShrink: 0 }
// Open, it takes its room from the table. Flex shrinks by content, so forty matches would crush a
// short notice: the weight makes it give way first.
const KEYWORDS_OPEN: ViewStyle = {
  flexGrow: 0,
  flexShrink: 100,
  maxHeight: '33%',
  minHeight: OPEN_MATCHES_LEAST,
}
const SECTION: ViewStyle = { gap: SECTION_GAP, paddingTop: SECTION_GAP }

/** The header row and two phone rows: short of room, the open matches and the notice give way. */
function wantedTableHeight(): number {
  const scale = PixelRatio.getFontScale()
  return rowHeightOf(false, scale) + 2 * rowHeightOf(true, scale)
}

type Matches = { lines: readonly KeywordMatchLine[]; key: string; open: boolean }

/** Null for a type with no keyword match, which draws no block. */
function matchesIn(
  payload: ProbeCapturePayload,
  type: RetrievalType,
  view: ProbeView,
): Matches | null {
  if (type !== 'entities' && type !== 'lore') return null
  const lines = keywordMatchLines(payload, type)
  const key = keywordKey(type)
  return lines.length === 0 ? null : { lines, key, open: isExpanded(view, key) }
}

type SectionPartsProps = Record<'funnel' | 'filters' | 'table', ReactElement> & {
  notice: ReactNode
  matches: { block: ReactElement; open: boolean } | null
}

/**
 * The parts from the top down, the table in what they leave it. It holds their heights and takes
 * them as elements, so a height that lands restyles the table's box and draws no row again.
 */
function SectionParts({
  notice,
  funnel,
  matches,
  filters,
  table,
}: SectionPartsProps): ReactElement {
  const { laidOut, measure } = useLaidOut()
  const above: Above = {
    noticed: notice !== undefined,
    matches: matches === null ? 'none' : matches.open ? 'open' : 'closed',
  }
  return (
    <View className="min-h-0 flex-1 px-3" style={SECTION} onLayout={measure('section')}>
      {/* A direct child, as the keyword block is: its cap is a share of this box's height. */}
      {notice}
      <View onLayout={measure('funnel')}>{funnel}</View>
      {matches === null ? null : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={matches.open ? KEYWORDS_OPEN : KEYWORDS_CLOSED}
          onLayout={measure('matches')}
        >
          {matches.block}
        </ScrollView>
      )}
      <View className="flex-row flex-wrap items-center gap-2" onLayout={measure('filters')}>
        {filters}
      </View>
      {/* Edge to edge, past the root's inset: the name column needs the width on a phone. */}
      <View
        className="-mx-3 flex-1"
        style={{ minHeight: tableMinimum(laidOut, above, wantedTableHeight()) }}
      >
        {table}
      </View>
    </View>
  )
}

function RankedType({
  payload,
  type,
  view,
  onViewChange,
  filterOptions,
  data,
  notice,
}: RankedProps): ReactElement {
  const phone = useTier() === 'phone'
  const table = useRef<ScoreTableHandle>(null)
  const returnTo = useRef<string | null>(null)
  // Never the view's: a Sheet doesn't reopen with the hub.
  const [openKey, setOpenKey] = useState<string | null>(null)
  // A covered hub's Sheet closes here, past `closeSheet`: the screen beneath takes no focus.
  const sheet = useRowSheet(openKey !== null, () => setOpenKey(null))

  const captured = useMemo<TypeSectionData>(
    () => ({
      rows: rowsOf(payload.pools[type]),
      funnel: payload.funnels[type],
      ranker: payload.params.ranker,
    }),
    [payload, type],
  )
  const { rows, funnel, ranker } = data ?? captured
  const { minScoreThreshold } = ranker
  const keys = useMemo(() => rowKeysOf(rows), [rows])
  const ordered = useMemo(() => orderRows(rows), [rows])
  const revived = useMemo(() => revivedSet(rows, minScoreThreshold), [rows, minScoreThreshold])

  const matches = matchesIn(payload, type, view)
  const options = filterOptions ?? baseRowFilters()
  const active = options.find((option) => option.id === view.rowFilter) ?? options[0]
  const { queries } = payload
  // By hand: the compiler would rebuild them at each press or new view, and redraw every row.
  const { name, columns, rowLabel } = useMemo(() => {
    const context: ColumnContext = { queries, ranker, revived }
    return {
      name: nameColumn(context),
      columns: scoreColumns(type, context),
      rowLabel: rowLabelOf(type, context),
    }
  }, [type, queries, ranker, revived])
  const keyOf = (row: ScoreRow): string => keys.get(row) ?? row.captured.target_id
  const openRow = sheet.open ? (rows.find((row) => keyOf(row) === openKey) ?? null) : null

  const closeSheet = () => {
    if (openKey === null) return
    // Only the right drawer reads `onCloseAutoFocus`; the phone's Sheet never took the focus.
    if (phone) table.current?.focusRow(openKey)
    else returnTo.current = openKey
    setOpenKey(null)
  }
  const returnFocus = (event: Event) => {
    event.preventDefault()
    const key = returnTo.current
    returnTo.current = null
    if (key !== null) table.current?.focusRow(key)
  }

  return (
    <SectionParts
      notice={notice}
      funnel={
        <FunnelLine
          figures={funnelOf({
            rows,
            funnel,
            matches: matchesOfType(payload, type),
            stale: payload.stale_counts[type],
          })}
        />
      }
      matches={
        matches && {
          open: matches.open,
          block: (
            <KeywordMatchesBlock
              lines={matches.lines}
              open={matches.open}
              onToggle={() => onViewChange(toggleExpanded(view, matches.key))}
            />
          ),
        }
      }
      filters={
        <>
          {options.map((option) => (
            <Chip
              key={option.id}
              selected={option.id === active.id}
              onPress={() => onViewChange({ ...view, rowFilter: option.id })}
            >
              {option.label}
            </Chip>
          ))}
        </>
      }
      table={
        <>
          <ScoreTable
            ref={table}
            label={t('diagnostics:probe.sections.tableLabel', { type: typeLabel(type) })}
            rows={filterRows(ordered, active, revived)}
            rowKey={keyOf}
            name={name}
            columns={columns}
            rowLabel={rowLabel}
            onRowPress={(row) => setOpenKey(keyOf(row))}
            openRowKey={openKey}
            muted={mutedRow}
            resetKey={active.id}
            empty={
              <EmptyState
                title={
                  rows.length === 0
                    ? t('diagnostics:probe.sections.states.emptyPool')
                    : active.emptyText
                }
                className="py-6"
              />
            }
          />
          <RowSheet
            row={openRow}
            type={type}
            ranker={ranker}
            revived={openRow !== null && revived.has(openRow)}
            onClose={closeSheet}
            onCloseAutoFocus={returnFocus}
          />
        </>
      }
    />
  )
}

/** No table to leave room for, so what a long notice holds scrolls with the one line. */
function NeverRanked({ notice }: Pick<TypeSectionProps, 'notice'>): ReactElement {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
      <View className="px-3" style={SECTION}>
        {notice}
        <EmptyState title={t('diagnostics:probe.sections.states.neverRanked')} className="py-6" />
      </View>
    </ScrollView>
  )
}

/** One retrieval type: its funnel line, filters and score table, in a parent of bounded height. */
export function TypeSection({ capture, type, notice, ...ranked }: TypeSectionProps): ReactElement {
  const { payload } = capture
  if (!rankedTypes(payload).has(type)) return <NeverRanked notice={notice} />
  return <RankedType payload={payload} type={type} notice={notice} {...ranked} />
}
