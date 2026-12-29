import {
  defaultRangeExtractor,
  observeElementOffset,
  observeElementRect,
  useVirtualizer,
  type Range,
  type Virtualizer,
} from '@tanstack/react-virtual'
import {
  memo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react'

import { Text, TextClassContext } from '@/components/ui/text'
import { cn } from '@/lib/utils'

import {
  NARROW_TABLE_BELOW,
  nameWidth,
  rowHeightOf,
  TONE_LAYER_CLASS,
  type RowTone,
  type ScoreColumn,
  type ScoreTableProps,
} from './score-table-shared'

const OVERSCAN = 8
const HEADER_HEIGHT = rowHeightOf(false)
// The name cell repeats it over its own opaque surface, or a row would lose its tint there.
const TINT_CLASS =
  'pointer-events-none absolute inset-0 group-hover/row:bg-tint-hover group-has-[:focus-visible]/row:bg-tint-hover group-active/row:bg-tint-press'

type RowVirtualizer = Virtualizer<HTMLDivElement, Element>

/** False under a cover: the web stack hides a covered screen with `display: none`. */
function hasBox(element: Element | null): element is Element {
  return element !== null && element.clientHeight > 0
}

/** The scroller's width less any scrollbar. Null until it has had one. */
function useContainerWidth(scrollRef: RefObject<HTMLDivElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = scrollRef.current
    if (element === null) return
    const read = () => {
      // A covered screen is laid out 0 px wide: the last width stands.
      if (element.clientWidth > 0) setWidth(element.clientWidth)
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [scrollRef])
  return width
}

function scrollRowsTo(
  virtualizer: RowVirtualizer,
  scroller: HTMLDivElement | null,
  top: number,
): void {
  if (scroller === null) return
  scroller.scrollTop = top
  // Told now: the `scroll` event comes a frame later, and that frame would draw no rows.
  virtualizer.scrollOffset = scroller.scrollTop
  virtualizer.measure()
}

function rowIndexOf({ target, currentTarget }: FocusEvent<HTMLDivElement>): number | null {
  const row = target instanceof Element ? target.closest('[data-index]') : null
  return row !== null && currentTarget.contains(row) ? Number(row.getAttribute('data-index')) : null
}

function cellClass(align: ScoreColumn<never>['align']): string {
  return cn(
    'relative flex shrink-0 items-center overflow-hidden px-2',
    align === 'end' && 'justify-end',
  )
}

function cellContent(node: ReactNode): ReactNode {
  if (typeof node !== 'string' && typeof node !== 'number') return node
  return (
    <Text numberOfLines={1} className="min-w-0 shrink">
      {node}
    </Text>
  )
}

function HeaderText({ children }: { children: string }): ReactElement {
  return (
    <Text size="xs" variant="secondary" numberOfLines={1} className="min-w-0 shrink">
      {children}
    </Text>
  )
}

/**
 * First in its box, so all that comes after paints over it: a `z-index` would lift it instead. An
 * unpositioned cell would paint under it, so each is `relative`.
 */
function ToneLayer({ tone }: { tone: RowTone | null }): ReactElement | null {
  if (tone === null) return null
  return <div aria-hidden className={cn('pointer-events-none', TONE_LAYER_CLASS[tone])} />
}

type TableRowProps<R> = {
  row: R
  index: number
  height: number
  width: number
  nameCellWidth: number
  nameCell: (row: R) => ReactNode
  columns: readonly ScoreColumn<R>[]
  label: string
  dimmed: boolean
  tone: RowTone | null
  onRowPress: (row: R) => void
}

/** Memoized: a scroll renders the table at each new row, and a row is sixteen texts. */
const TableRow = memo(function TableRow<R>({
  row,
  index,
  height,
  width,
  nameCellWidth,
  nameCell,
  columns,
  label,
  dimmed,
  tone,
  onRowPress,
}: TableRowProps<R>) {
  return (
    <TextClassContext.Provider value={cn('text-xs', dimmed ? 'text-fg-muted' : 'text-fg-primary')}>
      <div
        role="row"
        aria-rowindex={index + 2}
        data-index={index}
        className="group/row absolute left-0 flex cursor-pointer border-b border-border bg-bg-base"
        style={{ top: index * height, height, width }}
        onClick={() => onRowPress(row)}
      >
        <ToneLayer tone={tone} />
        <div aria-hidden className={TINT_CLASS} />
        <div
          role="rowheader"
          className="sticky left-0 z-10 shrink-0 border-r border-border bg-bg-base"
          style={{ width: nameCellWidth }}
        >
          <ToneLayer tone={tone} />
          <div aria-hidden className={TINT_CLASS} />
          {/* No handler: its click, Enter's and Space's too, bubbles to the row. */}
          <button
            type="button"
            aria-label={label}
            className="relative flex h-full w-full min-w-0 items-center overflow-hidden px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring"
          >
            {cellContent(nameCell(row))}
          </button>
        </div>
        {columns.map((column) => (
          <div
            key={column.id}
            role="cell"
            className={cellClass(column.align)}
            style={{ width: column.width }}
          >
            {cellContent(column.cell(row))}
          </div>
        ))}
      </div>
    </TextClassContext.Provider>
  )
}) as <R>(props: TableRowProps<R>) => ReactNode

/** Fills a parent of bounded height and scrolls inside it, both ways. */
export function ScoreTable<R>({
  label,
  rows,
  rowKey,
  name,
  columns,
  leadColumns = 2,
  rowLabel,
  onRowPress,
  openRowKey = null,
  muted,
  tone,
  tallRows = false,
  resetKey,
  empty,
  ref,
  testID,
}: ScoreTableProps<R>): ReactElement {
  // TanStack Virtual's instance mutates in place; compiled memos keyed on it would go stale.
  'use no memo'
  const scrollRef = useRef<HTMLDivElement>(null)
  const measured = useContainerWidth(scrollRef)
  const [focusedKey, setFocusedKey] = useState<string | null>(null)
  const pendingFocus = useRef<string | null>(null)

  const container = measured ?? 0
  const rowHeight = rowHeightOf(tallRows || container < NARROW_TABLE_BELOW)
  const nameCellWidth = nameWidth(container, columns, leadColumns)
  // The rows' whole width: a sticky cell lets go at the end of the row it sits in. At least the
  // container's, so a table of few columns takes the press and the tint to its edge.
  const tableWidth = Math.max(
    container,
    columns.reduce((sum, { width }) => sum + width, nameCellWidth),
  )

  const indexOf = (key: string) => rows.findIndex((row) => rowKey(row) === key)
  // The row holding focus stays mounted when it scrolls away, or focus would drop to `body`.
  const kept = [focusedKey, openRowKey].flatMap((key) => {
    const index = key === null ? -1 : indexOf(key)
    return index < 0 ? [] : [index]
  })
  // Offset owed once uncovered: a hidden scroller takes none, and the browser restores the old one.
  const placeOwed = useRef<number | null>(null)
  const getItemKey = useCallback((index: number) => rowKey(rows[index]!), [rows, rowKey])
  const virtualizer = useVirtualizer<HTMLDivElement, Element>({
    count: measured === null ? 0 : rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    getItemKey,
    overscan: OVERSCAN,
    // The rows start under the header, in the same scroller.
    scrollMargin: HEADER_HEIGHT,
    // A covered table reads 0 for both: it keeps the size and the offset it had, so its rows are
    // there in the first frame it's back.
    observeElementRect: (instance, onRect) => {
      let covered = false
      return observeElementRect(instance, (rect) => {
        const element = instance.scrollElement
        const uncovered = covered
        covered = !hasBox(element)
        if (!hasBox(element)) return
        if (uncovered) {
          if (placeOwed.current !== null) element.scrollTop = placeOwed.current
          placeOwed.current = null
          // No event tells of a scroll the cover hid.
          instance.scrollOffset = element.scrollTop
        }
        onRect(rect)
        // Flushed: a plain render comes after the paint.
        if (uncovered) instance.options.onChange(instance, true)
      })
    },
    observeElementOffset: (instance, onOffset) =>
      observeElementOffset(instance, (_offset, isScrolling) => {
        const element = instance.scrollElement
        // Read now: the scroll's end repeats the offset of its last event, which can be that 0.
        onOffset(hasBox(element) ? element.scrollTop : (instance.scrollOffset ?? 0), isScrolling)
      }),
    rangeExtractor: (range: Range) =>
      [...new Set([...defaultRangeExtractor(range), ...kept])].sort((a, b) => a - b),
  })

  const drawn = useRef({ resetKey, rowHeight })
  useLayoutEffect(() => {
    const before = drawn.current
    drawn.current = { resetKey, rowHeight }
    if (before.resetKey === resetKey && before.rowHeight === rowHeight) return
    // The offset last heard, not the element's: lower rows have already clamped that one. A place
    // still owed is newer than both.
    const from = placeOwed.current ?? virtualizer.scrollOffset ?? 0
    const place = before.resetKey === resetKey ? (from / before.rowHeight) * rowHeight : 0
    const covered = !hasBox(scrollRef.current)
    // Cleared when shown: the observer may not have heard of the return, and would pay an old one.
    placeOwed.current = covered ? place : null
    // Covered, only this drops the old row sizes: `rows` may be the same as before.
    if (covered) virtualizer.measure()
    else scrollRowsTo(virtualizer, scrollRef.current, place)
  }, [resetKey, rowHeight, virtualizer])

  const focusPending = () => {
    const key = pendingFocus.current
    if (key === null) return
    const index = indexOf(key)
    const button = scrollRef.current?.querySelector<HTMLElement>(`[data-index="${index}"] button`)
    // Not mounted yet: the render its key asked for tries again.
    if (index >= 0 && button == null) return
    pendingFocus.current = null
    button?.focus({ preventScroll: true })
  }
  useLayoutEffect(focusPending)

  useImperativeHandle(ref, () => ({
    focusRow: (key) => {
      const scroller = scrollRef.current
      const index = indexOf(key)
      if (scroller === null || index < 0) return
      pendingFocus.current = key
      setFocusedKey(key)
      const top = index * rowHeight
      const overBottom = top + rowHeight - (scroller.clientHeight - HEADER_HEIGHT)
      if (scroller.scrollTop > top) scrollRowsTo(virtualizer, scroller, top)
      else if (scroller.scrollTop < overBottom) scrollRowsTo(virtualizer, scroller, overBottom)
      focusPending()
    },
  }))

  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const index = rowIndexOf(event)
    const row = index === null ? undefined : rows[index]
    if (row !== undefined) setFocusedKey(rowKey(row))
  }
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget
    // No next target when the window loses focus: the element keeps it, so its row stays.
    if (next instanceof Node && !event.currentTarget.contains(next)) setFocusedKey(null)
  }

  const isEmpty = rows.length === 0
  return (
    <div data-testid={testID} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        role="table"
        aria-label={label}
        aria-rowcount={rows.length + 1}
        className={cn('overflow-auto bg-bg-base', isEmpty ? 'shrink-0' : 'min-h-0 flex-1')}
        // A row focused by Tab would otherwise stop under the header.
        style={{ scrollPaddingTop: HEADER_HEIGHT }}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {measured === null ? null : (
          <>
            <div
              role="row"
              aria-rowindex={1}
              className="sticky top-0 z-20 flex border-b border-border bg-bg-base"
              style={{ height: HEADER_HEIGHT, width: tableWidth }}
            >
              <div
                role="columnheader"
                className="sticky left-0 z-10 flex shrink-0 items-center overflow-hidden border-r border-border bg-bg-base px-2"
                style={{ width: nameCellWidth }}
              >
                <HeaderText>{name.header}</HeaderText>
              </div>
              {columns.map((column) => (
                <div
                  key={column.id}
                  role="columnheader"
                  className={cellClass(column.align)}
                  style={{ width: column.width }}
                >
                  <HeaderText>{column.header}</HeaderText>
                </div>
              ))}
            </div>
            {isEmpty ? null : (
              <div
                role="rowgroup"
                className="relative"
                style={{ height: rows.length * rowHeight, width: tableWidth }}
              >
                {virtualizer.getVirtualItems().map(({ index, key }) => {
                  const row = rows[index]!
                  const rowTone = tone?.(row) ?? null
                  return (
                    <TableRow
                      key={key}
                      row={row}
                      index={index}
                      height={rowHeight}
                      width={tableWidth}
                      nameCellWidth={nameCellWidth}
                      nameCell={name.cell}
                      columns={columns}
                      label={rowLabel(row)}
                      dimmed={rowTone === null && (muted?.(row) ?? false)}
                      tone={rowTone}
                      onRowPress={onRowPress}
                    />
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>
      {isEmpty && measured !== null ? (
        <div className="flex min-h-0 flex-1 flex-col">{empty}</div>
      ) : null}
    </div>
  )
}
