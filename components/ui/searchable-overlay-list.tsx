import {
  BottomSheetSectionList,
  SCROLLABLE_STATUS,
  useBottomSheetInternal,
} from '@gorhom/bottom-sheet'
import * as PopoverPrimitive from '@rn-primitives/popover'
import { Portal } from '@rn-primitives/portal'
import {
  defaultRangeExtractor,
  useVirtualizer,
  type Range,
  type VirtualItem,
} from '@tanstack/react-virtual'
import { Check, Search, X } from 'lucide-react-native'
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ComponentProps,
  type ComponentRef,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type CellRendererProps,
  type LayoutChangeEvent,
  type SectionList,
  type TextInputKeyPressEvent,
  type ViewStyle,
} from 'react-native'
import { ScrollView as GHScrollView } from 'react-native-gesture-handler'
import { useAnimatedReaction } from 'react-native-reanimated'
import { FullWindowOverlay as RNFullWindowOverlay } from 'react-native-screens'
import { scheduleOnRN } from 'react-native-worklets'

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useDialogMaxHeight } from '@/components/ui/dialog-max-height'
import { FocusOrigin } from '@/components/ui/focus-return'
import { Icon } from '@/components/ui/icon'
import { isComposing } from '@/components/ui/ime'
import { Input } from '@/components/ui/input'
import {
  POPOVER_EDGE_GAP_PX,
  POPOVER_WEB_ROOM,
  PopoverEdgeContent,
  TRIGGER_GAP_PX,
} from '@/components/ui/popover-edge-content'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { swallowKeyRepeats } from '@/components/ui/swallow-key-repeats'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useHeldUntilDismissed } from '@/hooks/use-held-until-dismissed'
import { useInertMouseBack } from '@/hooks/use-inert-mouse-back'
import { useTier } from '@/hooks/use-tier'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { useRegisteredOverlay } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { useSearchableList } from './use-searchable-list'

type Row<T> = {
  id: string
  disabled?: boolean
  /** Phone: activation waits for the Sheet's exit, so the Sheet it opens never presents mid-exit. */
  opensSheet?: boolean
  data: T
}

// A text header names its section's group itself; any other header names it through `headerLabel`.
type SectionHeader =
  | { header?: undefined; headerLabel?: never }
  | { header: string; headerLabel?: never }
  | { header: ReactElement; headerLabel: string }

type Section<T> = SectionHeader & {
  id: string
  sticky?: boolean
  rows: Row<T>[]
}

type ScrollRequest = { sectionId: string; key: number }

type TriggerProps = {
  ref: Ref<unknown>
  onPress: () => void
  open: boolean
  'aria-haspopup': 'dialog'
  'aria-expanded': boolean
  'aria-controls'?: string
}

type ListProps<T> = {
  searchPlacement: 'as-trigger' | 'in-overlay'

  open?: boolean
  onOpenChange?: (open: boolean) => void

  searchPlaceholder?: string
  onQueryChange: (query: string) => void
  sections: Section<T>[]
  renderRow: (row: Row<T>, state: { highlighted: boolean; selected: boolean }) => ReactNode
  renderEmpty?: (query: string) => ReactNode
  /**
   * Receives the substrate's dismiss so a footer action can follow the same
   * close-before-act order `activate` uses. A footer that navigates away must
   * call it — the substrate cannot know which actions leave the overlay.
   */
  renderFooter?: (close: () => void) => ReactNode

  // Marks rows that represent the consumer's committed value. The substrate
  // marks each with a trailing check and leaves the row's surface alone —
  // matching `Select`, whose default item carries an ItemIndicator rather than
  // a fill. Filling instead was the earlier approach and read wrong on dark:
  // any surface token below `bg-bg-overlay` cuts the row out as a dark band,
  // and a tint above it reads as a stuck press state.
  // Distinct from `highlighted` (transient keyboard cursor). When set,
  // `bg-tint-hover` is suppressed on selected rows so the selection signal
  // isn't muddled by hover. Array semantics let a single logical selection
  // surface in multiple sections — e.g. the picker marks the same model in
  // both the Favorites strip and its provider section.
  selectedRowIds?: readonly string[]
  /**
   * Scrolls to mid-viewport once per open, after rows lay out — not re-applied on query
   * changes, no-op if the row is absent from `sections`. Independent of `selectedRowIds`
   * and of the keyboard highlight, which still opens empty.
   */
  initialScrollRowId?: string
  /**
   * While open, each new `key` scrolls the section's header to the top once; ignored while closed,
   * for a key already applied, or when the section has no rows to land on.
   */
  scrollRequest?: ScrollRequest

  // Web-only opt-in: the Shape 2 popover is at least as wide as its trigger
  // (with a floor so a narrow trigger doesn't crush content). Use for
  // select-shaped consumers where the open surface should read as the trigger
  // expanding. Leave off for command-menu consumers whose surface is dialog-
  // scaled regardless of trigger. No-op on phone (Sheet covers width on its own).
  matchTriggerWidth?: boolean
  // Raises the matchTriggerWidth floor (default 240) for consumers whose row
  // content is known to be wider than a typical trigger. The virtualizer
  // absolutely positions rows, so they contribute no intrinsic width — the
  // popover cannot size itself to content; the consumer declares the width
  // its rows need instead. Rows past the floor still ellipsize.
  overlayMinWidth?: number

  onActivate: (row: Row<T>) => void
  // Optional consumer signal for the X clear button. In as-trigger mode this is the
  // "unset the committed value" gesture — wire to setPicked(null) or equivalent so
  // X clears both the input text and the consumer's selection.
  onClear?: () => void

  autofocusSearch?: 'always' | 'web-only'
  escClearsQueryFirst?: boolean
  sheetSize?: 'short' | 'medium' | 'tall'
  /** Keeps the phone sheet and the web popover out of the blocking-overlay store. */
  suppressOverlayRegistration?: boolean

  renderTrigger?: (p: TriggerProps) => ReactNode

  valueLabel?: string
  disabled?: boolean
  disabledReason?: string
  'aria-invalid'?: boolean | 'true' | 'false'

  ariaLabel?: string
  ariaLabelledBy?: string
  className?: string
}

// A centered list has no trigger: its host opens and closes it, and its name is the Dialog's title.
type CenteredProps =
  | { centered?: false }
  | {
      /** Off phone, opens as a Dialog titled `ariaLabel` rather than a popover on a trigger. */
      centered: true
      searchPlacement: 'in-overlay'
      open: boolean
      onOpenChange: (open: boolean) => void
      ariaLabel: string
      renderTrigger?: never
      matchTriggerWidth?: never
      overlayMinWidth?: never
      valueLabel?: never
      disabled?: never
      disabledReason?: never
      ariaLabelledBy?: never
      suppressOverlayRegistration?: never
    }

type SearchableOverlayListProps<T> = ListProps<T> & CenteredProps

// w-full so the row Pressable spans its parent container — without it
// RN-Web's View defaults make the Pressable size to its content, leaving
// a flex-1 + trailing-aligned cell layout floating short of the right edge.
const ROW_BASE = 'w-full flex-row items-center active:bg-tint-press'
const ROW_DESKTOP = 'min-h-control-md px-row-x-md py-row-y-md'
const ROW_PHONE = 'min-h-control-lg px-row-x-md py-row-y-md'

const OVERLAY_MAX_HEIGHT_PX = 480
const OVERLAY_MAX_HEIGHT =
  Platform.OS === 'web'
    ? (`min(${OVERLAY_MAX_HEIGHT_PX}px, ${POPOVER_WEB_ROOM})` as unknown as number)
    : OVERLAY_MAX_HEIGHT_PX

const INLINE_LIST_MAX_PX = 320
// With less than this under its field, the inline list goes over it if there is more.
const INLINE_LIST_FLIP_PX = 160

type WindowRect = { x: number; y: number; width: number; height: number }

// Web. By the room alone, never by the rows: typing cuts the list, and it would jump sides.
function inlinePopoverStyle({ x, y, width, height }: WindowRect): ViewStyle {
  const taken = TRIGGER_GAP_PX + POPOVER_EDGE_GAP_PX
  const below = window.innerHeight - (y + height) - taken
  const above = y - taken
  const upwards = below < INLINE_LIST_FLIP_PX && above > below
  return {
    // The rect is the window's. RN's types don't know `fixed`.
    position: 'fixed' as 'absolute',
    ...(upwards
      ? { bottom: window.innerHeight - y + TRIGGER_GAP_PX }
      : { top: y + height + TRIGGER_GAP_PX }),
    left: x,
    width,
    zIndex: 50,
    maxHeight: Math.min(INLINE_LIST_MAX_PX, Math.max(upwards ? above : below, 0)),
  }
}

const STATIC_STYLES = {
  flex1: { flex: 1 } as ViewStyle,
  // The Dialog panel has a cap and no height, where Yoga gives a zero basis no height at all.
  sizedByRows: { flexGrow: 1, flexShrink: 1 } as ViewStyle,
  overlayChrome: {
    maxHeight: OVERLAY_MAX_HEIGHT,
    overflow: 'hidden' as const,
  } satisfies ViewStyle,
  // Native inline popover for Shape1Inline: absolute positioning relative to
  // the wrapper (which contains the input) places the popover just below the
  // input regardless of where the wrapper sits in the window. `elevation` lifts
  // it above subsequent siblings on Android; iOS respects zIndex directly.
  nativeInlinePopover: {
    position: 'absolute' as const,
    top: '100%' as const,
    left: 0,
    right: 0,
    marginTop: 4,
    maxHeight: INLINE_LIST_MAX_PX,
    zIndex: 50,
    elevation: 8,
  } satisfies ViewStyle,
}

// Lower-bound the surface at its trigger's width or the consumer floor
// (overlayMinWidth), whichever is wider. Web reads the trigger width from
// Radix's CSS var; native has no CSS vars — Yoga drops the string — so
// tablet-tier native (phones route through Sheet) passes the trigger width
// measured at open time.
function matchTriggerWidthStyle(floorPx: number, measuredTriggerPx: number): ViewStyle {
  return {
    maxHeight: OVERLAY_MAX_HEIGHT,
    overflow: 'hidden',
    minWidth:
      Platform.OS === 'web'
        ? (`max(var(--radix-popover-trigger-width), ${floorPx}px)` as unknown as number)
        : Math.max(measuredTriggerPx, floorPx),
  }
}

// Trails the consumer's row content, whose root is `flex-1` and gives up the room.
// `shrink-0` stops it collapsing when the content beside it is long.
function SelectedMark() {
  return <Icon as={Check} size="md" aria-hidden className="ml-2 shrink-0 text-fg-muted" />
}

// A header-only section still draws its header, so only a list with neither rows nor headers is empty.
function rendersNothing<T>(sections: Section<T>[]): boolean {
  return sections.every((section) => section.rows.length === 0 && section.header == null)
}

// Memoize the array→Set conversion so the substrate's selected-row lookups stay O(1)
// per row without re-allocating each render. Consumers pass arrays (natural shape);
// the substrate works in Set space.
function useSelectedSet(ids: readonly string[] | undefined): ReadonlySet<string> | undefined {
  return useMemo(() => (ids ? new Set(ids) : undefined), [ids])
}

function findRowSection<T>(
  sections: Section<T>[],
  rowId: string,
): { row: Row<T>; sectionIdx: number; rowIdx: number } | null {
  for (let si = 0; si < sections.length; si++) {
    const rows = sections[si]!.rows
    for (let ri = 0; ri < rows.length; ri++) {
      if (rows[ri]!.id === rowId) return { row: rows[ri]!, sectionIdx: si, rowIdx: ri }
    }
  }
  return null
}

// Latches on each closed → open transition (only if the row is listed then) — a query
// that re-shapes `sections` while open never re-fires it; `vetoOpening` blocks an open landing.
function useInitialScrollTarget<T>(
  open: boolean,
  rowId: string | undefined,
  sections: Section<T>[],
): { target: string | null; clear: () => void; vetoOpening: () => void } {
  const [latchedOpen, setLatchedOpen] = useState(false)
  const [target, setTarget] = useState<string | null>(null)
  const [vetoed, setVetoed] = useState(false)
  if (open !== latchedOpen) {
    setLatchedOpen(open)
    setVetoed(false)
    const listed = rowId != null && findRowSection(sections, rowId) != null
    setTarget(open && !vetoed && listed ? rowId : null)
  }
  const clear = useCallback(() => setTarget(null), [])
  const vetoOpening = useCallback(() => setVetoed(true), [])
  return { target, clear, vetoOpening }
}

// A header-only section has no row to land on, so naming it scrolls nothing.
function hasRenderedSection<T>(sections: Section<T>[], sectionId: string): boolean {
  return sections.some((section) => section.id === sectionId && section.rows.length > 0)
}

// Takes each new `key` that arrives while open and names a section with rows in this render's
// sections; a key seen while closed, or repeated, never fires, so a later open doesn't replay it.
function useScrollRequestTarget<T>(
  open: boolean,
  request: ScrollRequest | undefined,
  sections: Section<T>[],
): { sectionId: string | null; clear: () => void } {
  const [seenKey, setSeenKey] = useState(request?.key)
  const [latchedOpen, setLatchedOpen] = useState(open)
  const [sectionId, setSectionId] = useState<string | null>(null)
  if (open !== latchedOpen) {
    setLatchedOpen(open)
    if (!open) setSectionId(null)
  }
  if (request?.key !== seenKey) {
    setSeenKey(request?.key)
    setSectionId(
      open && request != null && hasRenderedSection(sections, request.sectionId)
        ? request.sectionId
        : null,
    )
  }
  const clear = useCallback(() => setSectionId(null), [])
  return { sectionId, clear }
}

// Controlled-open bridge for the rn-primitives Popover Root (which only emits onOpenChange).
function PopoverControlledBridge({ open: controlled }: { open?: boolean }) {
  const { open, onOpenChange } = PopoverPrimitive.useRootContext()
  useEffect(() => {
    if (controlled != null && controlled !== open) onOpenChange(controlled)
  }, [controlled, open, onOpenChange])
  return null
}

type RowListProps<T> = {
  sections: Section<T>[]
  highlightedId: string | null
  /** A new value scrolls the highlighted row into view (web). */
  highlightScrollKey: number
  selectedRowIds?: ReadonlySet<string>
  onActivate: (row: Row<T>) => void
  renderRow: (row: Row<T>, state: { highlighted: boolean; selected: boolean }) => ReactNode
  renderEmpty?: (query: string) => ReactNode
  query: string
  variant: 'inline' | 'sheet'
  listboxId: string
  rowIdPrefix: string
  pendingScrollRowId: string | null
  onInitialScrollDone: () => void
  pendingScrollSectionId: string | null
  onScrollRequestDone: () => void
  /** Web: called when focus has fallen to <body> as the list re-rendered. */
  onFocusLost?: () => void
  className?: string
  style?: ViewStyle
}

const ROW_DIVIDER = <View className="mx-3 h-px bg-border" />

type NativeListProps<T> = {
  sections: Section<T>[]
  renderItem: (item: Row<T>, onLayout?: (e: LayoutChangeEvent) => void) => ReactElement
  renderHeader: (section: Section<T>, onLayout?: (e: LayoutChangeEvent) => void) => ReactElement
  query: string
  pendingScrollRowId: string | null
  onInitialScrollDone: () => void
  pendingScrollSectionId: string | null
  onScrollRequestDone: () => void
  listboxId: string
  className?: string
  style?: ViewStyle
}

// Plain ScrollView, not SectionList: inside Shape1Inline it sits in the consumer's
// same-direction ScrollView, which breaks VirtualizedList windowing. The native tablet
// dialog lands here too — unvirtualized, no sticky headers — though it is portaled and could window.
function InlineNativeList<T>({
  sections,
  renderItem,
  renderHeader,
  query,
  pendingScrollRowId,
  onInitialScrollDone,
  pendingScrollSectionId,
  onScrollRequestDone,
  listboxId,
  className,
  style,
}: NativeListProps<T>) {
  const scrollRef = useRef<ComponentRef<typeof GHScrollView>>(null)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [contentHeight, setContentHeight] = useState(0)
  const [targetFrame, setTargetFrame] = useState<{ id: string; y: number; height: number } | null>(
    null,
  )
  // Anchor state sits in refs (no render); re-applied as layout lands until a drag or type.
  const sectionTopsRef = useRef(new Map<string, number>())
  const extentRef = useRef({ viewport: 0, content: 0 })
  const sectionAnchorRef = useRef<string | null>(null)

  useEffect(() => {
    const live = new Set(sections.map((section) => section.id))
    for (const id of sectionTopsRef.current.keys()) {
      if (!live.has(id)) sectionTopsRef.current.delete(id)
    }
  }, [sections])

  useEffect(() => {
    if (pendingScrollRowId == null) return
    if (findRowSection(sections, pendingScrollRowId) == null) {
      onInitialScrollDone()
      return
    }
    if (!viewportHeight || !contentHeight || targetFrame?.id !== pendingScrollRowId) return
    const centered = targetFrame.y + targetFrame.height / 2 - viewportHeight / 2
    // iOS doesn't clamp a programmatic offset to the content bounds.
    const y = Math.min(Math.max(centered, 0), Math.max(contentHeight - viewportHeight, 0))
    scrollRef.current?.scrollTo({ y, animated: false })
    setTargetFrame(null)
    onInitialScrollDone()
  }, [
    pendingScrollRowId,
    sections,
    viewportHeight,
    contentHeight,
    targetFrame,
    onInitialScrollDone,
  ])

  const applySectionAnchor = useCallback(() => {
    const sectionId = sectionAnchorRef.current
    if (sectionId == null) return
    const top = sectionTopsRef.current.get(sectionId)
    const { viewport, content } = extentRef.current
    if (top == null || !viewport) return
    // iOS doesn't clamp a programmatic offset to the content bounds.
    const y = Math.min(Math.max(top, 0), Math.max(content - viewport, 0))
    scrollRef.current?.scrollTo({ y, animated: false })
  }, [])

  const releaseSectionAnchor = useCallback(() => {
    sectionAnchorRef.current = null
  }, [])

  useEffect(() => {
    releaseSectionAnchor()
  }, [query, releaseSectionAnchor])

  useEffect(() => {
    if (pendingScrollSectionId == null) return
    if (hasRenderedSection(sections, pendingScrollSectionId)) {
      sectionAnchorRef.current = pendingScrollSectionId
      applySectionAnchor()
    }
    onScrollRequestDone()
  }, [pendingScrollSectionId, sections, onScrollRequestDone, applySectionAnchor])

  const recordSectionTop = (sectionId: string, e: LayoutChangeEvent) => {
    sectionTopsRef.current.set(sectionId, e.nativeEvent.layout.y)
    if (sectionAnchorRef.current === sectionId) applySectionAnchor()
  }

  // Measured into state only while the initial scroll is pending, so other lists never re-render
  // on layout. Fragments keep a header's or row's y relative to the content.
  const measuring = pendingScrollRowId != null
  return (
    <GHScrollView
      ref={scrollRef}
      nativeID={listboxId}
      accessibilityRole="list"
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
      onLayout={(e) => {
        const { height } = e.nativeEvent.layout
        extentRef.current.viewport = height
        if (measuring) setViewportHeight(height)
        applySectionAnchor()
      }}
      onContentSizeChange={(_w, h) => {
        extentRef.current.content = h
        if (measuring) setContentHeight(h)
        applySectionAnchor()
      }}
      onScrollBeginDrag={releaseSectionAnchor}
      className={className}
      style={style}
    >
      {sections.map((section) => (
        <Fragment key={section.id}>
          {section.header != null
            ? renderHeader(section, (e) => recordSectionTop(section.id, e))
            : null}
          {section.rows.map((row, rowIdx) => {
            const isSectionTop = section.header == null && rowIdx === 0
            const isScrollTarget = row.id === pendingScrollRowId
            return renderItem(
              row,
              isSectionTop || isScrollTarget
                ? (e) => {
                    if (isSectionTop) recordSectionTop(section.id, e)
                    if (isScrollTarget) {
                      const { y, height } = e.nativeEvent.layout
                      setTargetFrame({ id: row.id, y, height })
                    }
                  }
                : undefined,
            )
          })}
        </Fragment>
      ))}
    </GHScrollView>
  )
}

const SCROLL_TO_ROW_RETRIES = 10
const SCROLL_TO_ROW_RETRY_MS = 50

type ListAnchor = { kind: 'row' | 'section'; id: string }

// VirtualizedSectionList flattens each section to header, rows, footer, and keys a cell
// `<section key>:<row key>` (`<section key>:header` for the header).
function sectionAnchorTarget<T>(sections: Section<T>[], sectionId: string) {
  // A sticky header's cell measures y 0 inside its sticky wrapper, so aim at the first row, less
  // the header's height.
  const sticky = sections.some((section) => section.sticky)
  let flatIndex = 0
  for (let sectionIndex = 0; sectionIndex < sections.length; sectionIndex++) {
    const section = sections[sectionIndex]!
    if (section.id === sectionId) {
      if (section.rows.length === 0) return null
      const itemIndex = sticky ? 1 : 0
      return {
        sectionIndex,
        itemIndex,
        flatIndex: flatIndex + itemIndex,
        cellKey: `${section.id}:${sticky ? section.rows[0]!.id : 'header'}`,
        headerKey: sticky ? `${section.id}:header` : undefined,
      }
    }
    flatIndex += section.rows.length + 2
  }
  return null
}

type SectionAnchorTarget = NonNullable<ReturnType<typeof sectionAnchorTarget>>
type AnchorMiss = { expectedKey: string; expectedIndex: number }
type AnchorFallback = AnchorMiss & { sectionId: string } & (
    | { reason: 'retries' }
    | { reason: 'layout'; seenKey: string; seenIndex: number }
  )

// A cell that has just laid out carries the list's own key and index for it: the mirror above
// has missed when exactly one of the two matches a cell it computed.
function sectionAnchorMiss(
  target: SectionAnchorTarget,
  cellKey: string,
  index: number,
): AnchorMiss | null {
  const expected: AnchorMiss[] = [{ expectedKey: target.cellKey, expectedIndex: target.flatIndex }]
  if (target.headerKey != null) {
    expected.push({ expectedKey: target.headerKey, expectedIndex: target.flatIndex - 1 })
  }
  return (
    expected.find((cell) => (cell.expectedKey === cellKey) !== (cell.expectedIndex === index)) ??
    null
  )
}

type CellFrame = { index: number; y: number; height: number }
type CellLayoutListener = {
  onCellLayout: (cellKey: string, frame: CellFrame) => void
  onCellUnmount: (cellKey: string) => void
}
const CellLayoutContext = createContext<CellLayoutListener | null>(null)

// A cell's own layout fires when it mounts or moves, which a row's layout inside it doesn't.
function LayoutReportingCell({
  cellKey,
  index,
  item: _item,
  onLayout,
  children,
  ...rest
}: CellRendererProps<unknown>) {
  const listener = useContext(CellLayoutContext)
  useEffect(() => () => listener?.onCellUnmount(cellKey), [listener, cellKey])
  return (
    <View
      {...rest}
      onLayout={(e) => {
        onLayout?.(e)
        const { y, height } = e.nativeEvent.layout
        listener?.onCellLayout(cellKey, { index, y, height })
      }}
    >
      {children}
    </View>
  )
}

// Sheet variant: gorhom's BottomSheetSectionList registers with the sheet's gesture/keyboard
// system — a plain SectionList's touches conflict with the drag and won't shrink for the keyboard.
function SheetNativeList<T>({
  sections,
  renderItem,
  renderHeader,
  query,
  pendingScrollRowId,
  onInitialScrollDone,
  pendingScrollSectionId,
  onScrollRequestDone,
  listboxId,
  className,
  style,
}: NativeListProps<T>) {
  const listRef = useRef<SectionList<Row<T>>>(null)
  const { animatedScrollableStatus } = useBottomSheetInternal()

  // Anchors live in refs (no render); re-applied on each resize until the user drags or types.
  const sectionsRef = useRef(sections)
  const anchorRef = useRef<ListAnchor | null>(null)
  // A section anchor can apply before its target cell has laid out at its current index; until an
  // apply reads that layout, each layout of the target re-applies it.
  const landingRef = useRef(false)
  const cellFramesRef = useRef(new Map<string, CellFrame>())
  const viewportHeightRef = useRef(0)
  const unlockedRef = useRef(false)
  const retryRef = useRef<{ anchor: ListAnchor; attempts: number } | null>(null)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const warnedRef = useRef(false)

  useLayoutEffect(() => {
    sectionsRef.current = sections
  }, [sections])

  useEffect(
    () => () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    },
    [],
  )

  const scrollToAnchor = useCallback((anchor: ListAnchor) => {
    const current = sectionsRef.current
    if (anchor.kind === 'row') {
      const found = findRowSection(current, anchor.id)
      if (found == null) return
      // SectionList's itemIndex counts the section header as item 0.
      listRef.current?.scrollToLocation({
        sectionIndex: found.sectionIdx,
        itemIndex: found.rowIdx + 1,
        viewPosition: 0.5,
        animated: false,
      })
      return
    }
    const target = sectionAnchorTarget(current, anchor.id)
    if (target == null) return
    // The list ignores a cell's metrics once its index shifts until it lays out again, which a
    // sticky header in its wrapper never does, so a measured target scrolls by these frames.
    const frames = cellFramesRef.current
    const cell = frames.get(target.cellKey)
    const header = target.headerKey == null ? undefined : frames.get(target.headerKey)
    if (cell?.index === target.flatIndex && (target.headerKey == null || header != null)) {
      landingRef.current = false
      listRef.current
        ?.getScrollResponder()
        ?.scrollTo({ y: cell.y - (header?.height ?? 0), animated: false })
      return
    }
    listRef.current?.scrollToLocation({
      sectionIndex: target.sectionIndex,
      itemIndex: target.itemIndex,
      viewPosition: 0,
      animated: false,
    })
  }, [])

  // gorhom snaps the scrollable back to top on any scroll while short of its detent (LOCKED,
  // e.g. mid open-animation) — nothing scrolls until UNLOCKED.
  const applyAnchor = useCallback(() => {
    const anchor = anchorRef.current
    if (anchor == null || !unlockedRef.current || !viewportHeightRef.current) return
    retryRef.current = { anchor, attempts: 0 }
    scrollToAnchor(anchor)
  }, [scrollToAnchor])

  // After an RN bump the mirror can miss and every landing falls back to `scrollToLocation`;
  // warned once a landing, and only on evidence, never on an attempt made before cells lay out.
  const warnAnchorFallback = useCallback((fields: AnchorFallback) => {
    if (warnedRef.current) return
    warnedRef.current = true
    logger.warn('app.sheet_section_anchor_fallback', fields)
  }, [])

  const handleUnlockedChange = useCallback(
    (unlocked: boolean) => {
      unlockedRef.current = unlocked
      if (unlocked) applyAnchor()
    },
    [applyAnchor],
  )
  useAnimatedReaction(
    () => animatedScrollableStatus.get() === SCROLLABLE_STATUS.UNLOCKED,
    (unlocked, previous) => {
      if (unlocked !== previous) scheduleOnRN(handleUnlockedChange, unlocked)
    },
  )

  const cellLayoutListener = useMemo<CellLayoutListener>(
    () => ({
      onCellLayout: (cellKey, frame) => {
        cellFramesRef.current.set(cellKey, frame)
        const anchor = anchorRef.current
        if (!landingRef.current || anchor?.kind !== 'section') return
        const target = sectionAnchorTarget(sectionsRef.current, anchor.id)
        if (target == null) return
        if (cellKey === target.cellKey || cellKey === target.headerKey) applyAnchor()
        const miss = sectionAnchorMiss(target, cellKey, frame.index)
        if (miss != null) {
          warnAnchorFallback({
            reason: 'layout',
            sectionId: anchor.id,
            ...miss,
            seenKey: cellKey,
            seenIndex: frame.index,
          })
        }
      },
      onCellUnmount: (cellKey) => {
        cellFramesRef.current.delete(cellKey)
      },
    }),
    [applyAnchor, warnAnchorFallback],
  )

  const releaseAnchor = useCallback(() => {
    anchorRef.current = null
    landingRef.current = false
    retryRef.current = null
  }, [])

  useEffect(() => {
    releaseAnchor()
  }, [query, releaseAnchor])

  useEffect(() => {
    if (pendingScrollRowId == null) return
    anchorRef.current = { kind: 'row', id: pendingScrollRowId }
    landingRef.current = false
    onInitialScrollDone()
    applyAnchor()
  }, [pendingScrollRowId, onInitialScrollDone, applyAnchor])

  useEffect(() => {
    if (pendingScrollSectionId == null) return
    if (hasRenderedSection(sectionsRef.current, pendingScrollSectionId)) {
      anchorRef.current = { kind: 'section', id: pendingScrollSectionId }
      landingRef.current = true
      warnedRef.current = false
      applyAnchor()
    }
    onScrollRequestDone()
  }, [pendingScrollSectionId, onScrollRequestDone, applyAnchor])

  // Without getItemLayout a target past the measured cells fails: jump to its estimated
  // offset so the list renders it, then retry once those cells have measured.
  const handleScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      const pending = retryRef.current
      if (pending == null) return
      if (pending.attempts >= SCROLL_TO_ROW_RETRIES) {
        const target =
          pending.anchor.kind === 'section' && landingRef.current
            ? sectionAnchorTarget(sectionsRef.current, pending.anchor.id)
            : null
        if (target != null) {
          warnAnchorFallback({
            reason: 'retries',
            sectionId: pending.anchor.id,
            expectedKey: target.cellKey,
            expectedIndex: target.flatIndex,
          })
        }
        return
      }
      pending.attempts += 1
      listRef.current
        ?.getScrollResponder()
        ?.scrollTo({ y: info.averageItemLength * info.index, animated: false })
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null
        if (retryRef.current === pending && unlockedRef.current) scrollToAnchor(pending.anchor)
      }, SCROLL_TO_ROW_RETRY_MS)
    },
    [scrollToAnchor, warnAnchorFallback],
  )

  const anySticky = sections.some((s) => s.sticky)
  return (
    <CellLayoutContext.Provider value={cellLayoutListener}>
      <BottomSheetSectionList
        ref={listRef}
        sections={sections.map((s) => ({ key: s.id, source: s, data: s.rows }))}
        keyExtractor={(row) => row.id}
        stickySectionHeadersEnabled={anySticky}
        keyboardShouldPersistTaps="handled"
        className={className}
        style={style}
        ItemSeparatorComponent={() => ROW_DIVIDER}
        nativeID={listboxId}
        accessibilityRole="list"
        onLayout={(e) => {
          const { height } = e.nativeEvent.layout
          if (height === viewportHeightRef.current) return
          viewportHeightRef.current = height
          applyAnchor()
        }}
        onScrollBeginDrag={releaseAnchor}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        renderSectionHeader={({ section }) =>
          section.source.header != null ? renderHeader(section.source) : null
        }
        renderItem={({ item }) => renderItem(item)}
        CellRendererComponent={LayoutReportingCell}
      />
    </CellLayoutContext.Provider>
  )
}

// The Sheet's side border is drawn beneath its content, where a heading's fill would cover it.
const SHEET_HEADING_INSET: ViewStyle = { marginHorizontal: StyleSheet.hairlineWidth }

// Native side uses SectionList for free sticky headers when any section requests them.
function RowListNative<T>({
  sections,
  highlightedId,
  selectedRowIds,
  onActivate,
  renderRow,
  renderEmpty,
  query,
  variant,
  listboxId,
  rowIdPrefix,
  pendingScrollRowId,
  onInitialScrollDone,
  pendingScrollSectionId,
  onScrollRequestDone,
  className,
  style,
}: RowListProps<T>) {
  const isEmpty = rendersNothing(sections)
  if (isEmpty) {
    return (
      <View className={className} style={style}>
        {renderEmpty?.(query) ?? <DefaultEmpty query={query} />}
      </View>
    )
  }
  const rowClass = variant === 'sheet' ? ROW_PHONE : ROW_DESKTOP
  const renderItem = (item: Row<T>, onLayout?: (e: LayoutChangeEvent) => void) => {
    const highlighted = item.id === highlightedId
    const selected = selectedRowIds?.has(item.id) ?? false
    return (
      <Pressable
        key={item.id}
        onLayout={onLayout}
        nativeID={`${rowIdPrefix}-${item.id}`}
        role="button"
        // aria-selected on web reflects committed selection; on native the
        // primitive maps to accessibilityState.selected. Highlight is the
        // keyboard cursor and is conveyed via aria-activedescendant from
        // the search input — keeping it off this attribute avoids
        // duplicating the cue.
        aria-selected={selected || (selectedRowIds == null && highlighted)}
        disabled={item.disabled}
        onPress={() => onActivate(item)}
        className={cn(
          ROW_BASE,
          rowClass,
          highlighted && !selected && 'bg-tint-hover',
          // Pointer twin of the keyboard-cursor tint; same suppress-on-selected
          // rule so the selection signal isn't muddled.
          !selected && !item.disabled && 'hover:bg-tint-hover',
          item.disabled && 'opacity-50',
        )}
      >
        {renderRow(item, { highlighted, selected })}
        {selected ? <SelectedMark /> : null}
      </Pressable>
    )
  }
  const renderHeader = (section: Section<T>, onLayout?: (e: LayoutChangeEvent) => void) => (
    <View
      onLayout={onLayout}
      // Native has no group role: `headerLabel` names a node header's View itself.
      accessibilityLabel={typeof section.header === 'string' ? undefined : section.headerLabel}
      className="bg-bg-overlay px-row-x-md py-1"
      style={variant === 'sheet' ? SHEET_HEADING_INSET : undefined}
    >
      {typeof section.header === 'string' ? (
        <Text variant="muted" size="xs" className="uppercase tracking-wide">
          {section.header}
        </Text>
      ) : (
        section.header
      )}
    </View>
  )

  const listProps: NativeListProps<T> = {
    sections,
    renderItem,
    renderHeader,
    query,
    pendingScrollRowId,
    onInitialScrollDone,
    pendingScrollSectionId,
    onScrollRequestDone,
    listboxId,
    className,
    style,
  }
  return variant === 'inline' ? (
    <InlineNativeList {...listProps} />
  ) : (
    <SheetNativeList {...listProps} />
  )
}

// Web side renders a plain scroll container; sticky headers via CSS position: sticky.
function RowListWeb<T>({
  sections,
  highlightedId,
  highlightScrollKey,
  selectedRowIds,
  onActivate,
  renderRow,
  renderEmpty,
  query,
  variant,
  listboxId,
  rowIdPrefix,
  pendingScrollRowId,
  onInitialScrollDone,
  pendingScrollSectionId,
  onScrollRequestDone,
  onFocusLost,
  className,
  style,
}: RowListProps<T>) {
  // A focused header button can unmount with its section, dropping focus to <body>, outside the
  // overlay. Checked here, not in the shape: the phone Sheet's portal commits the list later.
  useLayoutEffect(() => {
    const active = document.activeElement
    if (active === null || active === document.body) onFocusLost?.()
  }, [sections, pendingScrollSectionId, onFocusLost])
  const isEmpty = rendersNothing(sections)
  if (isEmpty) {
    return (
      <div className={className} style={style as CSSProperties}>
        {renderEmpty?.(query) ?? <DefaultEmpty query={query} />}
      </div>
    )
  }
  return (
    <VirtualizedRowList<T>
      sections={sections}
      highlightedId={highlightedId}
      highlightScrollKey={highlightScrollKey}
      selectedRowIds={selectedRowIds}
      onActivate={onActivate}
      renderRow={renderRow}
      variant={variant}
      listboxId={listboxId}
      rowIdPrefix={rowIdPrefix}
      pendingScrollRowId={pendingScrollRowId}
      onInitialScrollDone={onInitialScrollDone}
      pendingScrollSectionId={pendingScrollSectionId}
      onScrollRequestDone={onScrollRequestDone}
      className={className}
      style={style}
    />
  )
}

// Flat-index virtualization model: sections + rows expand into one array of
// `{kind: 'header' | 'row', ...}` items, each occupying one virtual slot. Sticky-marked
// section headers stay in the virtual range via `rangeExtractor` (per @tanstack/react-virtual's
// sticky pattern) and render with `position: sticky` instead of the usual absolute
// + transform. This is the web equivalent of native SectionList's stickySectionHeadersEnabled.
type FlatItem<T> =
  | {
      kind: 'header'
      sectionId: string
      header: ReactNode
      label: string | undefined
      sticky: boolean
    }
  | { kind: 'row'; sectionId: string; row: Row<T>; isLastInSection: boolean }

function groupLabelOf<T>(section: Section<T>): string | undefined {
  return typeof section.header === 'string' ? section.header : section.headerLabel
}

function flattenForVirtualizer<T>(sections: Section<T>[]): FlatItem<T>[] {
  const items: FlatItem<T>[] = []
  for (const section of sections) {
    if (section.header != null) {
      items.push({
        kind: 'header',
        sectionId: section.id,
        header: section.header,
        label: groupLabelOf(section),
        sticky: !!section.sticky,
      })
    }
    section.rows.forEach((row, idx) => {
      items.push({
        kind: 'row',
        sectionId: section.id,
        row,
        isLastInSection: idx === section.rows.length - 1,
      })
    })
  }
  return items
}

const STICKY_HEADER_STYLE: CSSProperties = {
  position: 'sticky',
  top: 0,
  left: 0,
  zIndex: 1,
  width: '100%',
}

function translateRowStyle(y: number): CSSProperties {
  return {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    transform: `translateY(${y}px)`,
  }
}

function virtualTrackStyle(totalSize: number): CSSProperties {
  return { position: 'relative', width: '100%', height: totalSize }
}

const GROUP_STYLE: CSSProperties = { display: 'contents' }

// By section and row, not slot index, so a slot keeps its element (and the focus inside it) when a
// section above gains or loses a row. A repeated id takes a suffix: keys stay unique.
function slotKeys<T>(items: FlatItem<T>[]): string[] {
  const seen = new Set<string>()
  return items.map((item) => {
    const base =
      item.kind === 'header'
        ? JSON.stringify(['header', item.sectionId])
        : JSON.stringify(['row', item.sectionId, item.row.id])
    let key = base
    for (let n = 1; seen.has(key); n++) key = `${base}#${n}`
    seen.add(key)
    return key
  })
}

type SectionRun = { sectionId: string; label: string | undefined; slots: VirtualItem[] }

/** The rendered slots, cut into one run per section; a section's slots are always consecutive. */
function sectionRuns<T>(virtualItems: VirtualItem[], items: FlatItem<T>[]): SectionRun[] {
  const runs: SectionRun[] = []
  const labels = new Map<string, string | undefined>()
  for (const item of items) if (item.kind === 'header') labels.set(item.sectionId, item.label)
  for (const slot of virtualItems) {
    const sectionId = items[slot.index]!.sectionId
    const last = runs.at(-1)
    if (last?.sectionId === sectionId) last.slots.push(slot)
    else runs.push({ sectionId, label: labels.get(sectionId), slots: [slot] })
  }
  return runs
}

type VirtualizedRowListProps<T> = {
  sections: Section<T>[]
  highlightedId: string | null
  highlightScrollKey: number
  selectedRowIds?: ReadonlySet<string>
  onActivate: (row: Row<T>) => void
  renderRow: (row: Row<T>, state: { highlighted: boolean; selected: boolean }) => ReactNode
  variant: 'inline' | 'sheet'
  listboxId: string
  rowIdPrefix: string
  pendingScrollRowId: string | null
  onInitialScrollDone: () => void
  pendingScrollSectionId: string | null
  onScrollRequestDone: () => void
  className?: string
  style?: ViewStyle
}

function VirtualizedRowList<T>({
  sections,
  highlightedId,
  highlightScrollKey,
  selectedRowIds,
  onActivate,
  renderRow,
  variant,
  listboxId,
  rowIdPrefix,
  pendingScrollRowId,
  onInitialScrollDone,
  pendingScrollSectionId,
  onScrollRequestDone,
  className,
  style,
}: VirtualizedRowListProps<T>) {
  const items = useMemo(() => flattenForVirtualizer(sections), [sections])
  const keys = useMemo(() => slotKeys(items), [items])
  const getItemKey = useCallback((index: number) => keys[index] ?? index, [keys])
  const parentRef = useRef<HTMLDivElement>(null)

  const stickyIndexes = useMemo(
    () => items.flatMap((it, i) => (it.kind === 'header' && it.sticky ? [i] : [])),
    [items],
  )
  const activeStickyIndexRef = useRef(-1)

  const rangeExtractor = useCallback(
    (range: Range) => {
      activeStickyIndexRef.current =
        [...stickyIndexes].reverse().find((i) => range.startIndex >= i) ?? -1
      const indexes = new Set(defaultRangeExtractor(range))
      if (activeStickyIndexRef.current >= 0) indexes.add(activeStickyIndexRef.current)
      return [...indexes].sort((a, b) => a - b)
    },
    [stickyIndexes],
  )

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 40,
    overscan: 8,
    rangeExtractor,
    getItemKey,
  })

  // Declared before the highlight effect so a same-commit highlight scroll wins.
  // scrollToIndex keeps re-targeting while rows measure, so one call lands centered.
  useEffect(() => {
    if (pendingScrollRowId == null) return
    const idx = items.findIndex((it) => it.kind === 'row' && it.row.id === pendingScrollRowId)
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: 'center' })
    onInitialScrollDone()
  }, [pendingScrollRowId, items, virtualizer, onInitialScrollDone])

  // Keep the keyboard-highlighted row inside the viewport while the user arrows
  // through long lists. `align: 'auto'` only scrolls when out of view. Null at mount: an arrow
  // key can open the list and move the highlight in one commit, so a mount follows it.
  const followedKeyRef = useRef<number | null>(null)
  useEffect(() => {
    if (followedKeyRef.current === highlightScrollKey) return
    followedKeyRef.current = highlightScrollKey
    if (highlightedId == null) return
    const idx = items.findIndex((it) => it.kind === 'row' && it.row.id === highlightedId)
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: 'auto' })
  }, [highlightScrollKey, highlightedId, items, virtualizer])

  // After the highlight effect, so a request (the user's own press) is the scroll that lands. The
  // section's first slot goes to the top: a sticky header pins there with its first row below it.
  useEffect(() => {
    if (pendingScrollSectionId == null) return
    const idx = items.findIndex((it) => it.sectionId === pendingScrollSectionId)
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: 'start' })
    onScrollRequestDone()
  }, [pendingScrollSectionId, items, virtualizer, onScrollRequestDone])

  const rowClass = variant === 'sheet' ? ROW_PHONE : ROW_DESKTOP
  const webProps = { role: 'listbox' } as object
  const virtualItems = virtualizer.getVirtualItems()

  const renderSlot = (virtualRow: VirtualItem) => {
    const item = items[virtualRow.index]!
    const isSticky = item.kind === 'header' && item.sticky
    const isActiveSticky = isSticky && activeStickyIndexRef.current === virtualRow.index
    const wrapperStyle = isActiveSticky ? STICKY_HEADER_STYLE : translateRowStyle(virtualRow.start)

    if (item.kind === 'header') {
      return (
        <div
          key={virtualRow.key}
          ref={virtualizer.measureElement}
          data-index={virtualRow.index}
          style={wrapperStyle}
          // Its group carries the header as its name; read once.
          aria-hidden={typeof item.header === 'string' ? true : undefined}
        >
          <View className="bg-bg-overlay px-row-x-md py-1">
            {typeof item.header === 'string' ? (
              <Text variant="muted" size="xs" className="uppercase tracking-wide">
                {item.header}
              </Text>
            ) : (
              item.header
            )}
          </View>
        </div>
      )
    }

    const row = item.row
    const highlighted = row.id === highlightedId
    const selected = selectedRowIds?.has(row.id) ?? false
    return (
      <div
        key={virtualRow.key}
        ref={virtualizer.measureElement}
        data-index={virtualRow.index}
        style={wrapperStyle}
      >
        <Pressable
          nativeID={`${rowIdPrefix}-${row.id}`}
          role="option"
          // The search input keeps focus and points at rows by aria-activedescendant.
          tabIndex={-1}
          aria-selected={selected || (selectedRowIds == null && highlighted)}
          disabled={row.disabled}
          onPress={() => onActivate(row)}
          className={cn(
            ROW_BASE,
            rowClass,
            !item.isLastInSection && 'border-b border-border',
            highlighted && !selected && 'bg-tint-hover',
            !selected && !row.disabled && 'hover:bg-tint-hover',
            row.disabled && 'opacity-50',
          )}
        >
          {renderRow(row, { highlighted, selected })}
          {selected ? <SelectedMark /> : null}
        </Pressable>
      </div>
    )
  }

  return (
    <div
      ref={parentRef}
      id={listboxId}
      // overflow-x-hidden: `overflow-y: auto` alone computes overflow-x to
      // auto, so any row content a px too wide spawns a horizontal scrollbar
      // instead of ellipsizing.
      className={cn('overflow-y-auto overflow-x-hidden', className)}
      style={style as CSSProperties}
      {...webProps}
    >
      <div style={virtualTrackStyle(virtualizer.getTotalSize())}>
        {sectionRuns(virtualItems, items).map(({ sectionId, label, slots }) =>
          label != null ? (
            // actions-menu.md → Keyboard & ARIA: each section is a named group. `contents` leaves
            // the slots positioned on the track; Chromium still exposes the group.
            <div key={sectionId} role="group" aria-label={label} style={GROUP_STYLE}>
              {slots.map(renderSlot)}
            </div>
          ) : (
            <Fragment key={sectionId}>{slots.map(renderSlot)}</Fragment>
          ),
        )}
      </div>
    </div>
  )
}

function RowList<T>(props: RowListProps<T>) {
  return Platform.OS === 'web' ? <RowListWeb {...props} /> : <RowListNative {...props} />
}

function DefaultEmpty({ query }: { query: string }) {
  return (
    <View className="items-center px-row-x-md py-6">
      <Text variant="muted" size="sm">
        {query ? t('searchableList.noMatches', { query }) : t('searchableList.noItems')}
      </Text>
    </View>
  )
}

type SearchInputProps = {
  query: string
  onQueryChange: (q: string) => void
  placeholder?: string
  showLeadingGlyph: boolean
  onKeyPress?: ComponentProps<typeof Input>['onKeyPress']
  onSubmitEditing?: ComponentProps<typeof Input>['onSubmitEditing']
  onFocus?: ComponentProps<typeof Input>['onFocus']
  onBlur?: ComponentProps<typeof Input>['onBlur']
  // Override for the X clear button. When provided, X press calls this instead of
  // clearing the query directly — lets Shape 1 bundle close-popover + onClear-signal.
  onClear?: () => void
  disabled?: boolean
  autoFocus?: boolean
  // Only set when the listbox is actually mounted in the DOM — aria-controls
  // referencing a missing id is an a11y violation.
  listboxId?: string
  // Defaults true (Shape 2: input only renders while dialog is open). Shape 1
  // (always-rendered combobox input) passes the live open state.
  expanded?: boolean
  highlightedRowId?: string
  rowIdPrefix: string
  ariaInvalid?: boolean | 'true' | 'false'
  ariaLabel?: string
  ariaLabelledBy?: string
  nativeID?: string
  className?: string
}

// Always-rendered clear button with visibility-only toggle. The Input primitive
// switches its internal DOM shape (bare TextInput vs wrapped) based on whether
// trailing is present — conditionally rendering this would re-key the TextInput on
// first keystroke and silently lose focus mid-type. Mirrors shipped Autocomplete.
function ClearButton({ visible, onPress }: { visible: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!visible}
      hitSlop={8}
      accessibilityRole="button"
      aria-label={t('searchableList.clearSearch')}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      className={cn('p-1 active:opacity-70', !visible && 'opacity-0')}
    >
      <Icon as={X} size="sm" className="text-fg-muted" />
    </Pressable>
  )
}

function SearchInput({
  query,
  onQueryChange,
  placeholder,
  showLeadingGlyph,
  onKeyPress,
  onSubmitEditing,
  onFocus,
  onBlur,
  onClear,
  disabled,
  autoFocus,
  listboxId,
  expanded = true,
  highlightedRowId,
  rowIdPrefix,
  ariaInvalid,
  ariaLabel,
  ariaLabelledBy,
  nativeID,
  className,
}: SearchInputProps) {
  // aria-activedescendant must reference a DOM-mounted element — the listbox only
  // exists while open, so gate on listboxId presence (the parent passes it only when open).
  const activeDescendant =
    listboxId != null && highlightedRowId ? `${rowIdPrefix}-${highlightedRowId}` : undefined
  return (
    <Input
      value={query}
      onChangeText={onQueryChange}
      placeholder={placeholder}
      editable={!disabled}
      autoFocus={autoFocus}
      autoCorrect={false}
      autoCapitalize="none"
      onKeyPress={onKeyPress}
      onSubmitEditing={onSubmitEditing}
      onFocus={onFocus}
      onBlur={onBlur}
      aria-invalid={ariaInvalid}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      role="combobox"
      aria-expanded={expanded}
      aria-autocomplete="list"
      aria-controls={listboxId}
      aria-activedescendant={activeDescendant}
      nativeID={nativeID}
      leading={
        showLeadingGlyph ? <Icon as={Search} size="sm" className="text-fg-muted" /> : undefined
      }
      // Always-rendered ClearButton, visibility-toggled. The Input primitive switches
      // its underlying DOM shape (bare TextInput vs wrapped) based on whether trailing
      // is present — conditionally rendering it would re-key the TextInput on first
      // keystroke and silently lose focus mid-type. Same pattern shipped Autocomplete uses.
      trailing={
        <ClearButton visible={query.length > 0} onPress={onClear ?? (() => onQueryChange(''))} />
      }
      className={className}
    />
  )
}

// Keeps the tallest height its content has had while mounted, so a centered panel never re-centres
// as a list narrows. A strut, not a min-height: under the panel's cap the row shrinks past it.
function HeldHeight({ children }: { children: ReactNode }) {
  const [tallest, setTallest] = useState(0)
  return (
    <View
      className="shrink flex-row"
      onLayout={(e) => {
        const { height } = e.nativeEvent.layout
        setTallest((held) => Math.max(held, height))
      }}
    >
      <View className="flex-1">{children}</View>
      <View style={{ height: tallest }} />
    </View>
  )
}

type CenteredDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Names the dialog: `DialogContent` takes its name from a title, never from `aria-label`. */
  title: string
  onEscapeKeyDown: (event: Event) => void
  children: ReactNode
}

function CenteredDialog({
  open,
  onOpenChange,
  title,
  onEscapeKeyDown,
  children,
}: CenteredDialogProps) {
  const cap = useDialogMaxHeight()
  // Native's cap is a share of the frame the soft keyboard leaves, which no fixed height may pass.
  const maxHeight = typeof cap === 'number' ? Math.min(cap, OVERLAY_MAX_HEIGHT_PX) : cap
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        scrollable={false}
        onEscapeKeyDown={onEscapeKeyDown}
        className="gap-0"
        style={{ maxHeight }}
      >
        <HeldHeight>
          <DialogTitle className="mb-4 pr-8">{title}</DialogTitle>
          {children}
        </HeldHeight>
      </DialogContent>
    </Dialog>
  )
}

// Shape 2 — role="dialog" around a combobox + listbox: a Sheet on phone, else an rn-primitives
// Popover with a portaled dialog, or a Dialog when centered.
function Shape2Dialog<T>(props: SearchableOverlayListProps<T>) {
  const tier = useTier()
  const isPhone = tier === 'phone'
  const {
    open: controlledOpen,
    onOpenChange,
    sections,
    renderTrigger,
    renderRow,
    renderEmpty,
    renderFooter,
    onActivate,
    searchPlaceholder,
    autofocusSearch = 'always',
    escClearsQueryFirst = false,
    sheetSize = 'tall',
    suppressOverlayRegistration = false,
    ariaLabel,
    ariaLabelledBy,
    'aria-invalid': ariaInvalid,
    searchPlacement,
    centered = false,
  } = props

  const [internalOpen, setInternalOpen] = useState(false)
  const isControlled = controlledOpen != null
  const open = isControlled ? controlledOpen : internalOpen

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setInternalOpen(next)
      onOpenChange?.(next)
    },
    [isControlled, onOpenChange],
  )

  const afterDismiss = useHeldUntilDismissed(isPhone)
  // Any open drops a held row, however it opened (the trigger, or a controlled `open`): the dismiss
  // that would release it can still fire afterwards.
  useLayoutEffect(() => {
    if (open) afterDismiss.clear()
  }, [open, afterDismiss])

  // Tier flips while open are asymmetric. Entering desktop hands the overlay
  // off — the popover mounts open and the unmounting sheet vanishes instantly
  // (gorhom's portal-unmount dismissal is patched to zero duration). Entering
  // phone closes instead: auto-presenting a sheet mid-resize is intrusive.
  // Closing on the desktop-entering flip isn't reachable anyway —
  // PopoverControlledBridge's mount effect re-asserts the pre-flip open state
  // over a same-commit close.
  const prevIsPhoneRef = useRef(isPhone)
  useLayoutEffect(() => {
    if (prevIsPhoneRef.current === isPhone) return
    prevIsPhoneRef.current = isPhone
    if (isPhone && open) setOpen(false)
  }, [isPhone, open, setOpen])

  // The phone Sheet and the centered Dialog register themselves. The web popover isn't modal, but
  // it holds a choice its surface hasn't taken yet, so the surface's hotkeys wait it out.
  useRegisteredOverlay(
    Platform.OS === 'web' && !isPhone && !centered && open && !suppressOverlayRegistration,
  )
  // Registered or not, an open list holds the mouse's Back.
  useInertMouseBack(Platform.OS === 'web' && open)

  const list = useSearchableList(props)
  const selectedRowIdsSet = useSelectedSet(props.selectedRowIds)
  const { target: pendingScrollRowId, clear: clearInitialScroll } = useInitialScrollTarget(
    open,
    props.initialScrollRowId,
    sections,
  )
  const { sectionId: pendingScrollSectionId, clear: clearScrollRequest } = useScrollRequestTarget(
    open,
    props.scrollRequest,
    sections,
  )

  // Reset query state on each open / close transition.
  const wasOpenRef = useRef(open)
  useEffect(() => {
    if (open && !wasOpenRef.current) list.resetOnOpen()
    if (!open && wasOpenRef.current) list.resetOnClose()
    wasOpenRef.current = open
  }, [open, list])

  const listboxId = useId()
  const rowIdPrefix = useId()
  const searchId = useId()
  const triggerRef = useRef<unknown>(null)
  const focusSearch = useCallback(() => {
    if (open) document.getElementById(searchId)?.focus()
  }, [open, searchId])

  // Native popovers can't read the Radix trigger-width CSS var; measure the
  // trigger at open so matchTriggerWidth holds on tablet tiers too.
  const [measuredTriggerWidth, setMeasuredTriggerWidth] = useState(0)
  useEffect(() => {
    if (Platform.OS === 'web' || isPhone || !open || !props.matchTriggerWidth) return
    const node = triggerRef.current as View | null
    node?.measureInWindow((_x, _y, width) => setMeasuredTriggerWidth(width))
  }, [open, isPhone, props.matchTriggerWidth])

  const shouldAutofocus =
    autofocusSearch === 'always' || (autofocusSearch === 'web-only' && Platform.OS === 'web')

  const activate = useCallback(
    (row: Row<T>) => {
      if (row.disabled) return
      // Close-before-act: substrate dismisses, then the consumer commits.
      setOpen(false)
      if (isPhone && row.opensSheet === true) afterDismiss.hold(() => onActivate(row))
      else onActivate(row)
    },
    [setOpen, onActivate, isPhone, afterDismiss],
  )

  const onSubmit = useCallback(() => {
    if (list.highlightedId == null) return
    const found = findRowSection(sections, list.highlightedId)
    if (found == null || found.row.disabled) return
    // Focus returns to the trigger, which a held Enter's repeats would press, reopening the list.
    swallowKeyRepeats('Enter')
    activate(found.row)
  }, [list.highlightedId, sections, activate])

  const onKeyPress = useCallback(
    (e: TextInputKeyPressEvent) => {
      if (Platform.OS !== 'web' || isComposing(e)) return
      const key = e.nativeEvent.key
      if (key === 'ArrowDown') {
        e.preventDefault?.()
        list.moveHighlight(1)
      } else if (key === 'ArrowUp') {
        e.preventDefault?.()
        list.moveHighlight(-1)
      } else if (key === 'Escape') {
        e.preventDefault?.()
        if (escClearsQueryFirst && list.query.length > 0) list.setQuery('')
        else setOpen(false)
      }
    },
    [list, escClearsQueryFirst, setOpen],
  )

  const triggerProps: TriggerProps = useMemo(
    () => ({
      ref: triggerRef,
      onPress: () => setOpen(!open),
      open,
      'aria-haspopup': 'dialog',
      'aria-expanded': open,
      'aria-controls': open ? listboxId : undefined,
    }),
    [open, setOpen, listboxId],
  )

  const trigger = useMemo(() => {
    if (searchPlacement === 'in-overlay') {
      return renderTrigger?.(triggerProps) ?? null
    }
    // as-trigger on phone: substrate-rendered field-shaped tap-proxy.
    return (
      <Pressable
        ref={triggerRef as Ref<View>}
        onPress={triggerProps.onPress}
        disabled={props.disabled}
        accessibilityRole="button"
        aria-label={ariaLabel ?? t('searchableList.openPicker')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={triggerProps['aria-controls']}
        className={cn(
          // min-w-32 keeps the tap-proxy visible at sensible width even when valueLabel
          // is empty — consumers can override via the wrapping FormRow / flex parent.
          'h-control-md min-w-32 flex-row items-center justify-start rounded-md border border-border bg-bg-base px-3',
          props.disabled && 'opacity-50',
          ariaInvalid && 'border-danger',
        )}
      >
        <Text
          className={cn('text-sm', props.valueLabel ? 'text-fg-primary' : 'text-fg-muted')}
          numberOfLines={1}
        >
          {props.valueLabel || props.searchPlaceholder || ''}
        </Text>
      </Pressable>
    )
  }, [
    searchPlacement,
    renderTrigger,
    triggerProps,
    ariaLabel,
    ariaInvalid,
    props.disabled,
    props.valueLabel,
    props.searchPlaceholder,
    open,
  ])

  // Radix hears Escape ahead of the search field, whose own Escape clears its query first.
  const onEscapeKeyDown = (event: Event) => {
    const clearsFirst =
      escClearsQueryFirst && list.query.length > 0 && (event.target as Element).id === searchId
    if (clearsFirst) event.preventDefault()
  }

  const centeredOffPhone = centered && !isPhone
  const body = (
    <>
      <SearchInput
        query={list.query}
        onQueryChange={(q) => {
          // Typing before a deferred initial scroll lands (native waits out the sheet's
          // open animation) supersedes it.
          clearInitialScroll()
          list.setQuery(q)
        }}
        placeholder={searchPlaceholder}
        showLeadingGlyph
        onKeyPress={onKeyPress}
        onSubmitEditing={onSubmit}
        autoFocus={shouldAutofocus}
        listboxId={listboxId}
        highlightedRowId={list.highlightedId ?? undefined}
        rowIdPrefix={rowIdPrefix}
        ariaInvalid={ariaInvalid}
        ariaLabel={ariaLabel}
        ariaLabelledBy={ariaLabelledBy}
        nativeID={searchId}
        className="mb-3"
      />
      <RowList
        sections={sections}
        highlightedId={list.highlightedId}
        highlightScrollKey={list.highlightScrollKey}
        selectedRowIds={selectedRowIdsSet}
        onActivate={activate}
        renderRow={renderRow}
        renderEmpty={renderEmpty}
        query={list.query}
        variant={isPhone ? 'sheet' : 'inline'}
        listboxId={listboxId}
        rowIdPrefix={rowIdPrefix}
        pendingScrollRowId={pendingScrollRowId}
        onInitialScrollDone={clearInitialScroll}
        pendingScrollSectionId={pendingScrollSectionId}
        onScrollRequestDone={clearScrollRequest}
        onFocusLost={focusSearch}
        // Sheet has p-6 outer padding — bleed rows full-width via -mx-6 so dividers /
        // tint hover reach the sheet edge. Popover has p-4 + lighter row chrome, so no
        // bleed (rows respect the container padding; text aligns with the search field).
        className={cn(isPhone ? '-mx-6' : '', !centeredOffPhone && 'flex-1')}
        style={centeredOffPhone ? STATIC_STYLES.sizedByRows : STATIC_STYLES.flex1}
      />
      {renderFooter ? (
        <View className="mt-3 border-t border-border pt-3">
          {renderFooter(() => setOpen(false))}
        </View>
      ) : null}
    </>
  )

  if (isPhone) {
    // Wrap in a single content-sized View so the substrate emits ONE flex
    // child to its consumer. `@rn-primitives/dialog` Root renders a default
    // View on native, so without the wrap a Fragment return leaks two layout
    // siblings (trigger + invisible Sheet Root) — a `justify-between` parent
    // would pin the invisible View at the trailing edge and float the trigger
    // mid-row. The wrap sizes to the trigger (Sheet child is 0×0 / portaled).
    return (
      <View className={props.className}>
        {trigger}
        <Sheet
          open={open}
          onOpenChange={setOpen}
          ariaLabel={ariaLabel}
          ariaLabelledBy={ariaLabelledBy}
        >
          <SheetContent
            anchor="bottom"
            size={sheetSize}
            suppressOverlayRegistration={suppressOverlayRegistration}
            onDismissed={afterDismiss.runHeld}
          >
            {body}
          </SheetContent>
        </Sheet>
      </View>
    )
  }

  if (props.centered) {
    return (
      <CenteredDialog
        open={open}
        onOpenChange={setOpen}
        title={props.ariaLabel}
        onEscapeKeyDown={onEscapeKeyDown}
      >
        {body}
      </CenteredDialog>
    )
  }

  // Desktop / tablet — rn-primitives Popover with the controlled-open bridge.
  // Width: `matchTriggerWidth` swaps `w-80` for a trigger-width lower bound
  // (floor raisable via `overlayMinWidth`); otherwise the popover is a fixed
  // 320px (command-menu-shaped surfaces).
  const popoverStyle = props.matchTriggerWidth
    ? matchTriggerWidthStyle(props.overlayMinWidth ?? 240, measuredTriggerWidth)
    : STATIC_STYLES.overlayChrome
  const content = (
    <PopoverEdgeContent
      align="start"
      sideOffset={TRIGGER_GAP_PX}
      role="dialog"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      onEscapeKeyDown={onEscapeKeyDown}
      onCloseAutoFocus={(e) => {
        // Don't reclaim focus another surface already took.
        const active = document.activeElement
        if (active && active !== document.body) e.preventDefault()
      }}
      className={cn(
        'z-50 rounded-md border border-border bg-bg-overlay p-4',
        !props.matchTriggerWidth && 'w-80',
      )}
      style={popoverStyle}
    >
      <FocusOrigin />
      {body}
    </PopoverEdgeContent>
  )
  return (
    <PopoverPrimitive.Root onOpenChange={setOpen}>
      <PopoverControlledBridge open={open} />
      <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        {Platform.OS === 'web' ? (
          // Web: Radix popover handles outside-click dismiss natively; no Overlay needed.
          content
        ) : (
          // Native: wrap in Overlay (a Pressable that closes on press) so tap-outside
          // dismisses the popover. FullWindowOverlay is iOS-only modal stacking.
          <FullWindowOverlay>
            <PopoverPrimitive.Overlay style={StyleSheet.absoluteFill}>
              {/* Full-size layer between the pressable overlay and the positioned content,
                  or Android leaves the content out of the accessibility tree. */}
              <View style={StyleSheet.absoluteFill}>{content}</View>
            </PopoverPrimitive.Overlay>
          </FullWindowOverlay>
        )}
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}

const FullWindowOverlay = Platform.OS === 'ios' ? RNFullWindowOverlay : Fragment

// Shape 1 — inline combobox with a portaled listbox popup. as-trigger on non-phone.
function Shape1Inline<T>(props: SearchableOverlayListProps<T>) {
  const {
    sections,
    onActivate,
    onClear,
    valueLabel,
    searchPlaceholder,
    renderRow,
    renderEmpty,
    renderFooter,
    disabled,
    disabledReason,
    'aria-invalid': ariaInvalid,
    ariaLabel,
    ariaLabelledBy,
    escClearsQueryFirst = false,
    className,
  } = props

  // Seeded: a native field takes the text it mounts with, and drops one written right after.
  const list = useSearchableList(props, valueLabel)
  const selectedRowIdsSet = useSelectedSet(props.selectedRowIds)
  // Pull stable function refs out of `list` so downstream useCallbacks don't depend on the
  // whole-object reference (which is new every render) — preserves Input focus across renders.
  const { setQuery, moveHighlight, setHighlightedId, query: currentQuery, highlightedId } = list
  const [open, setOpen] = useState(false)
  // The field keeps focus once the list closes, and Enter picks the highlight: a closed list holds
  // none, so the next opening starts fresh too.
  const wasOpenRef = useRef(open)
  useEffect(() => {
    if (!open && wasOpenRef.current) setHighlightedId(null)
    wasOpenRef.current = open
  }, [open, setHighlightedId])
  const {
    target: pendingScrollRowId,
    clear: clearInitialScroll,
    vetoOpening: vetoInitialScroll,
  } = useInitialScrollTarget(open, props.initialScrollRowId, sections)
  const { sectionId: pendingScrollSectionId, clear: clearScrollRequest } = useScrollRequestTarget(
    open,
    props.scrollRequest,
    sections,
  )
  const wrapperRef = useRef<View>(null)
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const portalName = useId()
  const listboxId = useId()
  const rowIdPrefix = useId()
  const [anchorRect, setAnchorRect] = useState<WindowRect | null>(null)

  useEffect(
    () => () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current)
    },
    [],
  )

  // A run disabling the field mid-pick closes the list: on web it is portaled past the
  // wrapper's pointer-events gate, so its rows would otherwise stay pickable.
  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  const updateAnchor = useCallback(() => {
    const node = wrapperRef.current
    if (!node) return
    node.measureInWindow((x, y, width, height) => setAnchorRect({ x, y, width, height }))
  }, [])

  useEffect(() => {
    if (!open || Platform.OS !== 'web') return undefined
    updateAnchor()
    const handler = () => updateAnchor()
    window.addEventListener('scroll', handler, true)
    window.addEventListener('resize', handler)
    return () => {
      window.removeEventListener('scroll', handler, true)
      window.removeEventListener('resize', handler)
    }
  }, [open, updateAnchor])

  // Native dismiss bridge: tap-outside an Android TextInput while the keyboard
  // is up auto-blurs the input (triggers handleBlur → close popover). But when
  // the keyboard is already down (e.g. user pressed back once), the input
  // keeps focus and tap-outside no-ops, leaving the popover stuck open.
  // Closing on keyboardDidHide makes back-press a single-step close — matches
  // Material 3 (menu dismisses first, keyboard second; same end state here).
  useEffect(() => {
    if (!open || Platform.OS === 'web') return undefined
    const sub = Keyboard.addListener('keyboardDidHide', () => setOpen(false))
    return () => sub.remove()
  }, [open])

  // Combobox sync model: the input value tracks query (substrate state); query is
  // updated by (a) user typing / clearing — preserved across focus cycles — and (b) an
  // EXTERNAL commit, when the consumer's valueLabel changes from a pick. The earlier
  // "reset to valueLabel on blur" actively undid the user's edits when they backspaced
  // and clicked away; preserving typed text is the standard combobox UX.
  // A layout effect: a key that landed before a passive one would be written away by the text
  // from before it, since a consumer that takes each key as its value changes valueLabel too.
  useLayoutEffect(() => {
    // Intentionally only watching valueLabel: typing / clearing updates query directly
    // via setQuery and must not re-trigger this sync. setQuery itself is stable (useCallback
    // with [onQueryChange] which is the consumer's stable setter).
    setQuery(valueLabel ?? '')
  }, [valueLabel, setQuery])

  const handleFocus = useCallback(() => {
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current)
      blurTimerRef.current = null
    }
    if (disabled) return
    setOpen(true)
  }, [disabled])
  const handleBlur = useCallback(() => {
    // Deferred close so a Pressable row press can register before the dropdown unmounts.
    blurTimerRef.current = setTimeout(() => setOpen(false), 200)
  }, [])

  // X (the input's clear button) — combobox-clear gesture. Sets query to empty AND closes
  // the popover AND signals the consumer to unset the committed value. The setTimeout(0)
  // is defensive: RN-Web clicks inside the input wrapper can re-focus the input which
  // triggers handleFocus → setOpen(true); deferring an extra setOpen(false) to the next
  // microtask reliably overrides any focus-induced re-open.
  const handleClearText = useCallback(() => {
    setQuery('')
    setOpen(false)
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current)
      blurTimerRef.current = null
    }
    setTimeout(() => setOpen(false), 0)
    onClear?.()
  }, [setQuery, onClear])

  const activate = useCallback(
    (row: Row<T>) => {
      if (row.disabled) return
      setOpen(false)
      onActivate(row)
      // Input sync happens via the valueLabel effect once the consumer's state propagates —
      // works for both click-pick (after the blur timer's setOpen no-op) and Enter-pick.
    },
    [onActivate],
  )

  // Ref-stable highlight + sections snapshot so the keyboard handlers always see the
  // latest values even when RN-Web caches the handler reference. Assignment happens
  // during render (not in a useEffect) so the refs are synchronously current the moment
  // the next event fires — the useEffect-update lag was failing the empty-Enter test
  // because userEvent.keyboard dispatches Enter before the post-ArrowDown effect commits.
  const highlightedIdRef = useRef(highlightedId)
  const sectionsRef = useRef(sections)
  highlightedIdRef.current = highlightedId
  sectionsRef.current = sections

  // A run disabling the field leaves it focused, and a readOnly input still takes keys: the
  // highlight left from before the run must not be picked, nor the list reopened.
  const onSubmit = useCallback(() => {
    if (disabled) return
    const id = highlightedIdRef.current
    if (id == null) return
    const found = findRowSection(sectionsRef.current, id)
    if (found == null || found.row.disabled) return
    // Focus stays in the field, where a held Enter's repeats would pick again.
    swallowKeyRepeats('Enter')
    activate(found.row)
  }, [activate, disabled])

  const onKeyPress = useCallback(
    (e: TextInputKeyPressEvent) => {
      if (Platform.OS !== 'web' || disabled || isComposing(e)) return
      const key = e.nativeEvent.key
      if (key === 'ArrowDown') {
        e.preventDefault?.()
        setOpen(true)
        moveHighlight(1)
      } else if (key === 'ArrowUp') {
        e.preventDefault?.()
        setOpen(true)
        moveHighlight(-1)
      } else if (key === 'Enter') {
        // Enter handled here too — onSubmitEditing isn't always reliable on web
        // (caches handler refs; some envs don't fire it for empty inputs).
        e.preventDefault?.()
        onSubmit()
      } else if (key === 'Escape') {
        e.preventDefault?.()
        if (escClearsQueryFirst && currentQuery.length > 0) setQuery('')
        else setOpen(false)
      }
    },
    [disabled, moveHighlight, currentQuery, setQuery, escClearsQueryFirst, onSubmit],
  )

  // Null off the web, where nothing here is a window's.
  const webPopoverStyle =
    Platform.OS === 'web' && anchorRect != null ? inlinePopoverStyle(anchorRect) : undefined

  const popoverBody = (
    <>
      <RowList
        sections={sections}
        highlightedId={list.highlightedId}
        highlightScrollKey={list.highlightScrollKey}
        selectedRowIds={selectedRowIdsSet}
        onActivate={activate}
        renderRow={renderRow}
        renderEmpty={renderEmpty}
        query={list.query}
        variant="inline"
        listboxId={listboxId}
        rowIdPrefix={rowIdPrefix}
        pendingScrollRowId={pendingScrollRowId}
        onInitialScrollDone={clearInitialScroll}
        pendingScrollSectionId={pendingScrollSectionId}
        onScrollRequestDone={clearScrollRequest}
        style={STATIC_STYLES.flex1}
      />
      {renderFooter ? (
        <View className="border-t border-border px-3 py-2">
          {renderFooter(() => setOpen(false))}
        </View>
      ) : null}
    </>
  )

  const wrapper = (
    <View
      ref={wrapperRef}
      className={cn('relative', className)}
      onLayout={updateAnchor}
      style={disabled ? POINTER_EVENTS_NONE : undefined}
    >
      <SearchInput
        query={list.query}
        onQueryChange={(v) => {
          list.setQuery(v)
          if (disabled) return
          // Typing supersedes the initial scroll, including the keystroke that opens.
          if (open) clearInitialScroll()
          else vetoInitialScroll()
          setOpen(true)
        }}
        onClear={handleClearText}
        placeholder={searchPlaceholder ?? valueLabel}
        showLeadingGlyph={false}
        onKeyPress={onKeyPress}
        onSubmitEditing={onSubmit}
        onFocus={handleFocus}
        onBlur={handleBlur}
        disabled={disabled}
        // Listbox only exists in DOM while open; pass id (and expanded=true) only then.
        listboxId={open ? listboxId : undefined}
        expanded={open}
        highlightedRowId={list.highlightedId ?? undefined}
        rowIdPrefix={rowIdPrefix}
        ariaInvalid={ariaInvalid}
        ariaLabel={ariaLabel}
        ariaLabelledBy={ariaLabelledBy}
      />
      {open ? (
        Platform.OS === 'web' ? (
          webPopoverStyle ? (
            <Portal name={portalName}>
              <View
                style={webPopoverStyle}
                className="overflow-hidden rounded-md border border-border bg-bg-overlay py-1"
              >
                {popoverBody}
              </View>
            </Portal>
          ) : null
        ) : (
          // Native: render inline inside the wrapper, absolute-positioned just
          // below the input. Avoids the hand-rolled Portal + measureInWindow path
          // (coord-space mismatch between rn-primitives/portal mounting and
          // window measurements, made worse by keyboard-driven layout shifts).
          <View
            style={STATIC_STYLES.nativeInlinePopover}
            className="overflow-hidden rounded-md border border-border bg-bg-overlay py-1"
          >
            {popoverBody}
          </View>
        )
      ) : null}
    </View>
  )

  // RN-Web's TextInput allowlist drops `title`, so the reason's tooltip wraps it.
  return <ReasonTooltip reason={disabled ? disabledReason : undefined}>{wrapper}</ReasonTooltip>
}

function SearchableOverlayList<T>(props: SearchableOverlayListProps<T>) {
  const tier = useTier()
  const isPhone = tier === 'phone'
  const useInline = props.searchPlacement === 'as-trigger' && (Platform.OS === 'web' || !isPhone)

  if (useInline) return <Shape1Inline {...props} />
  return <Shape2Dialog {...props} />
}

export { SearchableOverlayList }
export type { Row, ScrollRequest, Section, SearchableOverlayListProps, TriggerProps }
