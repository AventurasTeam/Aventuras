import {
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  Animated,
  FlatList,
  PixelRatio,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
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

// One viewport either side: at up to sixteen texts a row, FlatList's default of 21 viewports is
// thousands of them.
const WINDOW_SIZE = 3
// Past any table's width, and a power of two, so the slope of 1 loses nothing.
const FAR = 65536
// The name cell repeats it over its own opaque surface, or a row would lose its tint there.
const TINT_CLASS = 'absolute inset-0 group-active/row:bg-tint-press'

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // A horizontal scroller grows to fill its parent; over an empty table it is the header alone.
  headerOnly: { flexGrow: 0, flexShrink: 0 },
  name: { zIndex: 1 },
})

type Size = { width: number; height: number }

type SidewaysOffset = {
  /** Never listened to, so JS keeps it at -1 while the native side follows the scroll. */
  x: Animated.Value
  /** The last offset JS heard. */
  heard: RefObject<number>
}

// React Native exports and documents this, but its default TypeScript types leave it out.
type WithAttachNativeEvent = {
  attachNativeEvent: (
    view: ScrollView | null,
    eventName: string,
    mapping: { nativeEvent: { contentOffset: { x: Animated.Value } } }[],
  ) => { detach: () => void }
}

function attachScroll(view: ScrollView | null, x: Animated.Value) {
  const { attachNativeEvent } = Animated as typeof Animated & WithAttachNativeEvent
  return attachNativeEvent(view, 'onScroll', [{ nativeEvent: { contentOffset: { x } } }])
}

function cellClass(align: ScoreColumn<never>['align']): string {
  return cn('flex-row items-center overflow-hidden px-2', align === 'end' && 'justify-end')
}

function cellContent(node: ReactNode): ReactNode {
  if (typeof node !== 'string' && typeof node !== 'number') return node
  return (
    <Text numberOfLines={1} className="shrink">
      {`${node}${LABEL_SLACK}`}
    </Text>
  )
}

function HeaderText({ children }: { children: string }): ReactElement {
  return (
    <Text size="xs" variant="secondary" numberOfLines={1} className="shrink">
      {`${children}${LABEL_SLACK}`}
    </Text>
  )
}

/** First in its box, so all that comes after paints over it. */
function ToneLayer({ tone }: { tone: RowTone | null }): ReactElement | null {
  return tone === null ? null : <View className={TONE_LAYER_CLASS[tone]} />
}

function NameCell({
  offset,
  width,
  children,
}: {
  offset: SidewaysOffset
  width: number
  children: ReactNode
}): ReactElement {
  // Natively the offset itself. At JS's own -1, where the table stood as the cell mounted: a
  // constant, since a later one rendered here would overwrite the place the UI thread gave it.
  const [translateX] = useState(() =>
    offset.x.interpolate({ inputRange: [-1, 0, FAR], outputRange: [offset.heard.current, 0, FAR] }),
  )
  return (
    <Animated.View style={[styles.name, { width, transform: [{ translateX }] }]}>
      {/* A class on the animated view itself would be dropped. */}
      <View className="flex-1 border-r border-border bg-bg-base">{children}</View>
    </Animated.View>
  )
}

type TableRowProps<R> = {
  row: R
  offset: SidewaysOffset
  scale: number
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

/** One element to TalkBack: its label is all that is spoken, so nothing inside has one. */
const TableRow = memo(function TableRow<R>({
  row,
  offset,
  scale,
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => onRowPress(row)}
        className="group/row flex-row border-b border-border bg-bg-base"
        style={{ height, width }}
      >
        <ToneLayer tone={tone} />
        <View className={TINT_CLASS} />
        <NameCell offset={offset} width={nameCellWidth}>
          <ToneLayer tone={tone} />
          <View className={TINT_CLASS} />
          <View className="flex-1 flex-row items-center overflow-hidden px-2">
            {cellContent(nameCell(row))}
          </View>
        </NameCell>
        {columns.map((column) => (
          <View
            key={column.id}
            className={cellClass(column.align)}
            style={{ width: column.width * scale }}
          >
            {cellContent(column.cell(row))}
          </View>
        ))}
      </Pressable>
    </TextClassContext.Provider>
  )
}) as <R>(props: TableRowProps<R>) => ReactNode

/** The header keeps one name cell mounted: React Native drops `x`'s native node with the last. */
function SizedTable<R>({
  size,
  rows,
  rowKey,
  name,
  columns,
  leadColumns = 2,
  rowLabel,
  onRowPress,
  muted,
  tone,
  tallRows = false,
  resetKey,
  empty,
}: Omit<ScoreTableProps<R>, 'ref' | 'testID'> & { size: Size }): ReactElement {
  const sideways = useRef<ScrollView>(null)
  const [x] = useState(() => new Animated.Value(-1))
  const heard = useRef(0)
  const [offset] = useState<SidewaysOffset>(() => ({ x, heard }))
  // Attached natively: `Animated.event` renders every name again after a scroll, at an offset JS
  // can have heard late. A filter change during a swipe can still slide the outgoing rows' names.
  useLayoutEffect(() => {
    const event = attachScroll(sideways.current, x)
    return () => event.detach()
  }, [x])

  const scale = PixelRatio.getFontScale()
  const rowHeight = rowHeightOf(tallRows || size.width < NARROW_TABLE_BELOW, scale)
  const nameCellWidth = nameWidth(size.width, columns, leadColumns, scale)
  // At least the container's, so a table of few columns takes a press up to its edge.
  const tableWidth = Math.max(
    size.width,
    columns.reduce((sum, { width }) => sum + width * scale, nameCellWidth),
  )

  const isEmpty = rows.length === 0
  const list = useRef<FlatList<R>>(null)
  const top = useRef(0)
  const settling = useRef(false)
  const drawn = useRef({ resetKey, rowHeight })
  useEffect(() => {
    const before = drawn.current
    drawn.current = { resetKey, rowHeight }
    // The next list to mount starts at its top.
    const restarts = isEmpty || before.resetKey !== resetKey
    if (!restarts && before.rowHeight === rowHeight) return
    const place = restarts ? 0 : (top.current / before.rowHeight) * rowHeight
    top.current = place
    const scroll = () => list.current?.scrollToOffset({ offset: place, animated: false })
    scroll()
    if (restarts || rowHeight < before.rowHeight) return
    // Android runs a frame's view commands before its mount, so a scroll for rows that just grew
    // clamps to their old height; the next frame's repeat lands after the mount.
    settling.current = true
    let frame = requestAnimationFrame(() => {
      scroll()
      // The clamped place is usually heard after this callback, in the same frame.
      frame = requestAnimationFrame(() => {
        settling.current = false
      })
    })
    return () => {
      cancelAnimationFrame(frame)
      settling.current = false
    }
  }, [isEmpty, resetKey, rowHeight])

  return (
    <>
      <ScrollView
        ref={sideways}
        horizontal
        // Android's stretch past the end would stretch the names with the cells.
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={1}
        onScroll={({ nativeEvent }) => {
          heard.current = nativeEvent.contentOffset.x
        }}
        style={isEmpty ? styles.headerOnly : undefined}
      >
        <View style={{ width: tableWidth }}>
          <View
            // Sixteen stops before the first row otherwise; each row's label says what matters.
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            className="flex-row border-b border-border bg-bg-base"
            style={{ height: rowHeightOf(false, scale), width: tableWidth }}
          >
            <NameCell offset={offset} width={nameCellWidth}>
              <View className="flex-1 flex-row items-center overflow-hidden px-2">
                <HeaderText>{name.header}</HeaderText>
              </View>
            </NameCell>
            {columns.map((column) => (
              <View
                key={column.id}
                className={cellClass(column.align)}
                style={{ width: column.width * scale }}
              >
                <HeaderText>{column.header}</HeaderText>
              </View>
            ))}
          </View>
          {isEmpty ? null : (
            <FlatList
              ref={list}
              style={styles.fill}
              data={rows}
              keyExtractor={rowKey}
              renderItem={({ item }) => {
                const rowTone = tone?.(item) ?? null
                return (
                  <TableRow
                    row={item}
                    offset={offset}
                    scale={scale}
                    height={rowHeight}
                    width={tableWidth}
                    nameCellWidth={nameCellWidth}
                    nameCell={name.cell}
                    columns={columns}
                    label={rowLabel(item)}
                    dimmed={rowTone === null && (muted?.(item) ?? false)}
                    tone={rowTone}
                    onRowPress={onRowPress}
                  />
                )
              }}
              getItemLayout={(_rows, index) => ({
                length: rowHeight,
                offset: rowHeight * index,
                index,
              })}
              initialNumToRender={Math.ceil(size.height / rowHeight)}
              windowSize={WINDOW_SIZE}
              keyboardShouldPersistTaps="handled"
              onScroll={({ nativeEvent }) => {
                // The clamped scroll reports its place too, and that isn't the one to keep.
                if (!settling.current) top.current = nativeEvent.contentOffset.y
              }}
            />
          )}
        </View>
      </ScrollView>
      {isEmpty ? <View style={styles.fill}>{empty}</View> : null}
    </>
  )
}

/**
 * Fills a parent of bounded height. `label`, `openRowKey` and `focusRow` are for web: here a row
 * names itself, and a Sheet belongs to no row and gives focus back to none.
 */
export function ScoreTable<R>({ ref, testID, ...table }: ScoreTableProps<R>): ReactElement {
  const [size, setSize] = useState<Size | null>(null)
  useImperativeHandle(ref, () => ({ focusRow: () => {} }), [])
  const onLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    const { width, height } = nativeEvent.layout
    // A hidden parent lays it out 0 dp wide: the last size stands.
    if (width > 0) setSize({ width, height })
  }
  return (
    <View testID={testID} onLayout={onLayout} style={styles.fill}>
      {size === null ? null : <SizedTable size={size} {...table} />}
    </View>
  )
}
