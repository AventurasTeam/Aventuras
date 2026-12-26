import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useCallback, useState } from 'react'
// @ts-expect-error react-dom ships no types here and @types/react-dom is not installed
import { createPortal } from 'react-dom'
import { Pressable, View } from 'react-native'
import { expect, fireEvent, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'

import { HubRowList, type RowExpansion } from './row-list'
import { stubNavigation } from './stories/stub-navigation'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
// Past the list's 150 ms rest window, with room for CI's slower clock.
const REST_MS = 400
const ADD_TOP = 'Add a row at the top'
const ADD_AT_3 = 'Add a row at index 3'
const EXPAND_FIRST = 'Expand row 0'
const REMOVE_FOCUS_ROW = 'Remove the focus row'
const REMOVE_LAST_10 = 'Remove the last 10 rows'
const HIDE_THIRDS = 'Hide every third row'
const SHOW_ALL = 'Show every row'
const GROW_ROWS = 'Make every row taller'
const SEEK_ROW_20 = 'Look for row 20'
const DROP_FOCUS = 'Drop the focus'
const RENAME_ROW_1 = 'Rename row 1'
const COVER = 'Cover or uncover the list'
const NO_EXPANSION = 'No expansion from the list'
const RENDER_AGAIN = 'Render the host again'
const CLOSE_BOTH = 'Close both open rows'
const FOOTER = 'Load older'

const settle = () => new Promise((resolve) => setTimeout(resolve, REST_MS))

async function frames(count: number) {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

type DemoRow = { id: string; label: string }

function makeRows(count: number): DemoRow[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `row-${index}`,
    label: `Row ${index}`,
  }))
}

// Row 0's details are twice as tall, so closing it for another shrinks the list. An added row is
// taller than the list's estimate, the others shorter.
function DemoRowView({
  row,
  expansion,
  rowHeight = 40,
  detailsHeight = row.id === 'row-0' ? 320 : 160,
}: {
  row: DemoRow
  expansion: RowExpansion | undefined
  rowHeight?: number
  detailsHeight?: number
}) {
  return (
    <View testID={`demo-row-${row.id}`} className="border-b border-border px-3">
      <Pressable
        role="button"
        aria-expanded={expansion?.expanded}
        onPress={() => {
          if (expansion !== undefined) expansion.onExpandedChange(!expansion.expanded)
        }}
        className="justify-center"
        style={{ height: row.id.startsWith('new-') ? 60 : rowHeight }}
      >
        <Text size="sm">{row.label}</Text>
      </Pressable>
      {expansion === undefined ? (
        <Text size="xs" variant="muted">
          {NO_EXPANSION}
        </Text>
      ) : null}
      {expansion?.expanded ? (
        <View style={{ height: detailsHeight }}>
          <Text size="xs">{`${row.label} details`}</Text>
        </View>
      ) : null}
    </View>
  )
}

type HarnessProps = {
  count: number
  singleOpen?: boolean
  initialFocusId?: string | null
  onFocusDone?: () => void
  onRowRender?: (id: string) => void
  withFooter?: boolean
  /** The most rows kept: an insert past it drops the last, as the capture buffers do. */
  cap?: number
  /** No height, so no row can ever be in view. */
  collapsed?: boolean
  rowHeight?: number
  detailsHeight?: number
}

function Harness({
  count,
  singleOpen = false,
  initialFocusId = null,
  onFocusDone,
  onRowRender,
  withFooter = false,
  cap = Number.POSITIVE_INFINITY,
  collapsed = false,
  rowHeight = 40,
  detailsHeight,
}: HarnessProps) {
  const [rows, setRows] = useState(() => makeRows(count))
  const [added, setAdded] = useState(0)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(initialFocusId)
  const [covered, setCovered] = useState(false)
  const [height, setHeight] = useState(rowHeight)
  const insertAt = (index: number) => {
    const row = { id: `new-${added}`, label: `New ${added}` }
    setAdded(added + 1)
    setRows((current) => [...current.slice(0, index), row, ...current.slice(index)].slice(0, cap))
  }
  // Kept between renders, as the tabs' are: a press reaches the list as `expandedId` alone.
  const renderRow = useCallback(
    (row: DemoRow, expansion: RowExpansion | undefined) => {
      onRowRender?.(row.id)
      return (
        <DemoRowView
          row={row}
          expansion={expansion}
          rowHeight={height}
          detailsHeight={detailsHeight}
        />
      )
    },
    [height, detailsHeight, onRowRender],
  )
  const expansion = singleOpen ? { expandedId, onExpandedChange: setExpandedId } : {}
  return (
    <View className="gap-2 p-4">
      <View className="flex-row flex-wrap gap-2">
        <Button variant="secondary" size="sm" onPress={() => insertAt(0)}>
          <Text>{ADD_TOP}</Text>
        </Button>
        <Button variant="secondary" size="sm" onPress={() => insertAt(3)}>
          <Text>{ADD_AT_3}</Text>
        </Button>
        <Button variant="secondary" size="sm" onPress={() => setExpandedId('row-0')}>
          <Text>{EXPAND_FIRST}</Text>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onPress={() => setRows((current) => current.filter((row) => row.id !== focusId))}
        >
          <Text>{REMOVE_FOCUS_ROW}</Text>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onPress={() => setRows((current) => current.slice(0, -10))}
        >
          <Text>{REMOVE_LAST_10}</Text>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onPress={() => setRows((current) => current.filter((_, index) => index % 3 !== 0))}
        >
          <Text>{HIDE_THIRDS}</Text>
        </Button>
        <Button variant="secondary" size="sm" onPress={() => setRows(makeRows(count))}>
          <Text>{SHOW_ALL}</Text>
        </Button>
        <Button variant="secondary" size="sm" onPress={() => setHeight(height + 20)}>
          <Text>{GROW_ROWS}</Text>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onPress={() =>
            setRows((current) =>
              current.map((row) => (row.id === 'row-1' ? { ...row, label: 'Renamed' } : row)),
            )
          }
        >
          <Text>{RENAME_ROW_1}</Text>
        </Button>
        <Button variant="secondary" size="sm" onPress={() => setFocusId('row-20')}>
          <Text>{SEEK_ROW_20}</Text>
        </Button>
        <Button variant="secondary" size="sm" onPress={() => setFocusId(null)}>
          <Text>{DROP_FOCUS}</Text>
        </Button>
        <Button variant="secondary" size="sm" onPress={() => setCovered((current) => !current)}>
          <Text>{COVER}</Text>
        </Button>
      </View>
      <Text testID="expanded-id">{expandedId ?? 'none'}</Text>
      <View
        className={collapsed ? 'h-0' : 'h-96 border border-border'}
        // As the web stack hides a covered screen.
        style={covered ? { display: 'none' } : undefined}
      >
        <HubRowList
          items={rows}
          keyOf={(row) => row.id}
          renderRow={renderRow}
          {...expansion}
          focusId={focusId}
          onFocusDone={() => {
            onFocusDone?.()
            setFocusId(null)
          }}
          footer={withFooter ? <Text testID="list-footer">{FOOTER}</Text> : undefined}
        />
      </View>
    </View>
  )
}

type SectionItem =
  | { kind: 'heading'; id: string; title: string }
  | { kind: 'call' | 'log'; id: string; label: string }

const SECTION_ITEMS: readonly SectionItem[] = [
  { kind: 'heading', id: 'calls', title: 'Calls (2)' },
  { kind: 'call', id: 'call-0', label: 'Call 0' },
  { kind: 'call', id: 'call-1', label: 'Call 1' },
  { kind: 'heading', id: 'logs', title: 'Logs (2)' },
  { kind: 'log', id: 'log-0', label: 'Log 0' },
  { kind: 'log', id: 'log-1', label: 'Log 1' },
]

/** One list of headings and two row kinds, each kind with its own open row. */
function SectionsHarness() {
  const [openCall, setOpenCall] = useState<string | null>(null)
  const [openLog, setOpenLog] = useState<string | null>(null)
  return (
    <View className="h-96 p-4">
      <HubRowList
        items={SECTION_ITEMS}
        keyOf={(item) => item.id}
        renderRow={(item) => {
          if (item.kind === 'heading') return <Text size="sm">{item.title}</Text>
          const open = item.kind === 'call' ? openCall : openLog
          const setOpen = item.kind === 'call' ? setOpenCall : setOpenLog
          return (
            <DemoRowView
              row={{ id: item.id, label: item.label }}
              expansion={{
                expanded: open === item.id,
                onExpandedChange: (expanded) => setOpen(expanded ? item.id : null),
              }}
            />
          )
        }}
      />
    </View>
  )
}

const SECTION_ROWS: readonly DemoRow[] = ['Call', 'Log'].flatMap((label) =>
  Array.from({ length: 60 }, (_, index) => ({
    id: `${label.toLowerCase()}-${index}`,
    label: `${label} ${index}`,
  })),
)
// 44 px with a row's border: the estimate, so the list's height is exact.
const SECTION_ROW_PX = 44
const SECTION_DETAILS_PX = 160
const ALL_CLOSED_PX = SECTION_ROWS.length * SECTION_ROW_PX

/** 60 calls over 60 logs, each kind with its own open row, which the host names to the list. */
function OpenKeysHarness({
  onRowRender,
  rowHeight = SECTION_ROW_PX - 1,
}: Pick<HarnessProps, 'onRowRender' | 'rowHeight'>) {
  const [openCall, setOpenCall] = useState<string | null>(null)
  const [openLog, setOpenLog] = useState<string | null>(null)
  const [hideThirds, setHideThirds] = useState(false)
  const [renders, setRenders] = useState(0)
  const renderRow = useCallback(
    (row: DemoRow) => {
      onRowRender?.(row.id)
      const isCall = row.id.startsWith('call-')
      const setOpen = isCall ? setOpenCall : setOpenLog
      return (
        <DemoRowView
          row={row}
          rowHeight={rowHeight}
          detailsHeight={SECTION_DETAILS_PX}
          expansion={{
            expanded: row.id === (isCall ? openCall : openLog),
            onExpandedChange: (expanded) => setOpen(expanded ? row.id : null),
          }}
        />
      )
    },
    [openCall, openLog, onRowRender, rowHeight],
  )
  const openRows = renders % 2 === 0 ? [openCall, openLog] : [openLog, openCall]
  return (
    <View className="gap-2 p-4">
      <View className="flex-row flex-wrap gap-2">
        <Button variant="secondary" size="sm" onPress={() => setHideThirds(true)}>
          <Text>{HIDE_THIRDS}</Text>
        </Button>
        <Button variant="secondary" size="sm" onPress={() => setHideThirds(false)}>
          <Text>{SHOW_ALL}</Text>
        </Button>
        <Button variant="secondary" size="sm" onPress={() => setRenders(renders + 1)}>
          <Text>{RENDER_AGAIN}</Text>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onPress={() => {
            setOpenCall(null)
            setOpenLog(null)
          }}
        >
          <Text>{CLOSE_BOTH}</Text>
        </Button>
      </View>
      <View className="h-96">
        <HubRowList
          items={hideThirds ? SECTION_ROWS.filter((_, index) => index % 3 !== 0) : SECTION_ROWS}
          keyOf={(row) => row.id}
          renderRow={renderRow}
          // A new array with every render, as a host that builds it inline passes.
          openKeys={openRows.filter((key) => key !== null)}
        />
      </View>
    </View>
  )
}

const PORTAL_TARGET = 'portal-target'

/** Each row has a text field, and row 40 content of its own outside the list, as a popover is. */
function FieldsHarness() {
  const [rows, setRows] = useState(() => makeRows(200))
  return (
    <View className="gap-2 p-4">
      <Button
        variant="secondary"
        size="sm"
        onPress={() =>
          setRows((current) => [{ id: `new-${current.length}`, label: '' }, ...current])
        }
      >
        <Text>{ADD_TOP}</Text>
      </Button>
      <View className="h-96">
        <HubRowList
          items={rows}
          keyOf={(row) => row.id}
          renderRow={(row) => (
            <View testID={`demo-row-${row.id}`} style={{ height: 41 }}>
              <Pressable role="button" aria-label={row.id} style={{ height: 20 }} />
              <input aria-label={`Field of ${row.id}`} style={{ height: 20 }} />
              {row.id === 'row-40'
                ? createPortal(<div data-testid={PORTAL_TARGET} tabIndex={-1} />, document.body)
                : null}
            </View>
          )}
        />
      </View>
    </View>
  )
}

const coveredHub = stubNavigation(false)

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/HubRowList',
  component: Harness,
  parameters: { layout: 'fullscreen' },
}

export default meta
type Story = StoryObj<typeof Harness>

function scroller(): HTMLElement {
  const track = screen.getByRole('list')
  if (track.parentElement === null) throw new Error('The list has no scroller')
  return track.parentElement
}

const rowEl = (id: string) => screen.queryByTestId(`demo-row-${id}`)
const listSize = () => screen.getAllByRole('listitem')[0]?.getAttribute('aria-setsize')
// The drawn header, not the virtualizer's slot: a slot can sit right while its content doesn't.
const headerTop = (testId: string) =>
  within(screen.getByTestId(testId)).getByRole('button').getBoundingClientRect().top

/** The row at the top of the view: its test id and its header's top on screen. */
function topRow(): { testId: string; top: number } {
  const box = scroller().getBoundingClientRect()
  const first = screen
    .queryAllByTestId(/^demo-row-/)
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > box.top + 1)
    .sort((a, b) => a.rect.top - b.rect.top)[0]
  if (first === undefined) throw new Error('No row is in view')
  const testId = first.el.getAttribute('data-testid') ?? ''
  return { testId, top: headerTop(testId) }
}

const drift = (row: { testId: string; top: number }) => headerTop(row.testId) - row.top

const expectInPlace = (row: { testId: string; top: number }) =>
  expect(Math.abs(drift(row))).toBeLessThanOrEqual(1)

/** Presses the button and renders before returning, so a check right after sees that commit. */
const pressNow = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

// RN Web's responder reads the first changed touch, so each touch event must carry one.
const touchPoint = (target: Element) =>
  new Touch({ identifier: 0, target, clientX: 10, clientY: 10 })

function touchOn(target: Element) {
  const touch = touchPoint(target)
  fireEvent.touchStart(target, {
    touches: [touch],
    targetTouches: [touch],
    changedTouches: [touch],
  })
  return () => fireEvent.touchEnd(target, { changedTouches: [touch] })
}

const touchMoveOn = (target: Element) =>
  fireEvent.touchMove(target, { changedTouches: [touchPoint(target)] })

/**
 * Resolves in the next frame's last step before its paint: observers run in the order they were
 * made, so the list's have had their turn, and what they left for a later task isn't painted.
 */
function beforePaint(): Promise<void> {
  return new Promise((resolve) => {
    const observer = new ResizeObserver(() => {
      observer.disconnect()
      resolve()
    })
    observer.observe(document.body)
  })
}

/** The rows in view fill it from edge to edge, each starting where the one above it ends. */
function expectViewFilled() {
  const box = scroller().getBoundingClientRect()
  const rects = screen
    .queryAllByTestId(/^demo-row-/)
    .map((el) => ({ id: el.getAttribute('data-testid'), rect: el.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > box.top + 1 && rect.top < box.bottom - 1)
    .sort((a, b) => a.rect.top - b.rect.top)
  expect(rects).not.toHaveLength(0)
  expect(rects[0]!.rect.top).toBeLessThanOrEqual(box.top + 1)
  expect(rects.at(-1)!.rect.bottom).toBeGreaterThanOrEqual(box.bottom - 1)
  const broken = rects.slice(1).flatMap(({ id, rect }, index) => {
    const gap = rect.top - rects[index]!.rect.bottom
    return Math.abs(gap) > 1 ? [`${id}: ${gap} px from the row above`] : []
  })
  expect(broken).toEqual([])
}

async function expectAtTheTop(id: string) {
  await waitFor(() => {
    const offset = headerTop(`demo-row-${id}`) - scroller().getBoundingClientRect().top
    expect(Math.abs(offset)).toBeLessThanOrEqual(1)
  }, WAIT)
}

async function scrollListTo(offset: number) {
  scroller().scrollTop = offset
  await waitFor(() => expect(Math.abs(scroller().scrollTop - offset)).toBeLessThan(2), WAIT)
  await settle()
}

/** No `expandedId` or `onExpandedChange`: every row gets `undefined`. */
export const NoExpansionWithoutTheProps: Story = {
  args: { count: 30 },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    const rows = screen.getAllByTestId(/^demo-row-/)
    await expect(screen.getAllByText(NO_EXPANSION)).toHaveLength(rows.length)
    await expect(screen.getByRole('button', { name: 'Row 0' })).not.toHaveAttribute('aria-expanded')
  },
}

/** With both props the list holds one open row: opening another closes the first. */
export const SingleOpenHandsEachRowItsState: Story = {
  args: { count: 30, singleOpen: true },
  play: async () => {
    const trigger = (label: string) => screen.getByRole('button', { name: label })
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await expect(trigger('Row 1')).toHaveAttribute('aria-expanded', 'false')

    await userEvent.click(trigger('Row 1'))
    await waitFor(() => expect(trigger('Row 1')).toHaveAttribute('aria-expanded', 'true'), WAIT)
    await expect(screen.getByTestId('expanded-id')).toHaveTextContent('row-1')

    await userEvent.click(trigger('Row 2'))
    await waitFor(() => expect(trigger('Row 2')).toHaveAttribute('aria-expanded', 'true'), WAIT)
    await expect(trigger('Row 1')).toHaveAttribute('aria-expanded', 'false')

    await userEvent.click(trigger('Row 2'))
    await waitFor(() => expect(screen.getByTestId('expanded-id')).toHaveTextContent('none'), WAIT)
  },
}

/** A host's per-row expansion keeps a Calls and a Logs row open at once, each pushing rows down. */
export const HostKeepsTwoRowsOpen: Story = {
  args: { count: 0 },
  render: () => <SectionsHarness />,
  play: async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Call 1' }, WAIT))
    await userEvent.click(screen.getByRole('button', { name: 'Log 0' }))
    await waitFor(() => expect(screen.getByText('Call 1 details')).toBeVisible(), WAIT)
    await expect(screen.getByText('Log 0 details')).toBeVisible()
    await waitFor(() => {
      const bottom = (id: string) => rowEl(id)!.getBoundingClientRect().bottom
      expect(headerTop('demo-row-log-0')).toBeGreaterThanOrEqual(bottom('call-1') - 1)
      expect(headerTop('demo-row-log-1')).toBeGreaterThanOrEqual(bottom('log-0') - 1)
    }, WAIT)
    await expect(screen.getByRole('button', { name: 'Call 1' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await expect(screen.getByRole('button', { name: 'Log 0' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  },
}

/** A focus 250 rows down is scrolled to the top of the view, then reported done once. */
export const FarFocusScrolledIntoViewThenDone: Story = {
  args: { count: 300, initialFocusId: 'row-250', onFocusDone: fn() },
  play: async ({ args }) => {
    await waitFor(() => expect(args.onFocusDone).toHaveBeenCalledTimes(1), WAIT)
    await expectAtTheTop('row-250')
    await settle()
    await expect(args.onFocusDone).toHaveBeenCalledTimes(1)
    await expectAtTheTop('row-250')
  },
}

/** A focus no row has (it left the buffer) is done at once, and nothing scrolls. */
export const AbsentFocusDoneAtOnce: Story = {
  args: { count: 300, initialFocusId: 'row-missing', onFocusDone: fn() },
  play: async ({ args }) => {
    await waitFor(() => expect(args.onFocusDone).toHaveBeenCalledTimes(1), WAIT)
    await expect(scroller().scrollTop).toBe(0)
    await expect(rowEl('row-0')).not.toBeNull()
  },
}

/** A covered hub's list neither scrolls to its focus nor reports it, until its route is focused. */
export const UnfocusedRouteNeitherScrollsNorReports: Story = {
  args: { count: 300, initialFocusId: 'row-250', onFocusDone: fn() },
  beforeEach: () => {
    coveredHub.reset(false)
  },
  render: (args) => (
    <NavigationContext.Provider value={coveredHub.value as never}>
      <Harness {...args} />
    </NavigationContext.Provider>
  ),
  play: async ({ args }) => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await settle()
    await expect(args.onFocusDone).not.toHaveBeenCalled()
    await expect(scroller().scrollTop).toBe(0)
    // Mounted far below, ready to scroll to.
    await expect(headerTop('demo-row-row-250')).toBeGreaterThan(
      scroller().getBoundingClientRect().bottom,
    )

    coveredHub.emit('focus')

    await waitFor(() => expect(args.onFocusDone).toHaveBeenCalledTimes(1), WAIT)
    await expectAtTheTop('row-250')
  },
}

/** An absent focus isn't reported either, until the list's route is focused. */
export const UnfocusedRouteHoldsAnAbsentFocus: Story = {
  ...UnfocusedRouteNeitherScrollsNorReports,
  args: { count: 300, initialFocusId: 'row-missing', onFocusDone: fn() },
  play: async ({ args }) => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await settle()
    await expect(args.onFocusDone).not.toHaveBeenCalled()

    coveredHub.emit('focus')

    await waitFor(() => expect(args.onFocusDone).toHaveBeenCalledTimes(1), WAIT)
  },
}

/** A focus that can't be brought into view (the list has no height) gives up and reports done. */
export const UnreachableFocusGivesUp: Story = {
  args: { count: 50, initialFocusId: 'row-20', onFocusDone: fn(), collapsed: true },
  play: async ({ args }) => {
    await frames(30)
    await expect(args.onFocusDone).not.toHaveBeenCalled()
    await frames(120)
    await expect(args.onFocusDone).toHaveBeenCalledTimes(1)
  },
}

/** Scroll input ends the search for the row, reported done; a tap scrolls nothing. */
export const ScrollInputEndsTheSearch: Story = {
  args: { count: 50, onFocusDone: fn(), collapsed: true },
  play: async ({ args }) => {
    await screen.findByRole('button', { name: SEEK_ROW_20 }, WAIT)
    const list = scroller()
    const inputs = [
      () => fireEvent.wheel(list, { deltaY: 1 }),
      () => fireEvent.keyDown(list, { key: 'PageDown' }),
      () => touchMoveOn(list),
      () => {
        fireEvent.pointerDown(list, { button: 0 })
        fireEvent.pointerUp(list)
      },
    ]
    for (const [index, input] of inputs.entries()) {
      pressNow(SEEK_ROW_20)
      touchOn(list)()
      await frames(20)
      await expect(args.onFocusDone).toHaveBeenCalledTimes(index)
      input()
      await frames(2)
      await expect(args.onFocusDone).toHaveBeenCalledTimes(index + 1)
    }
  },
}

/** The arrival's own scroll isn't the user's: what comes right after is corrected at once. */
export const AnInsertRightAfterAnArrivalHoldsItsRow: Story = {
  args: { count: 300, singleOpen: true, initialFocusId: 'row-250', onFocusDone: fn() },
  play: async ({ args }) => {
    const done = args.onFocusDone as ReturnType<typeof fn>
    while (done.mock.calls.length === 0) await frames(1)
    const row = { testId: 'demo-row-row-250', top: headerTop('demo-row-row-250') }
    await expect(Math.abs(row.top - scroller().getBoundingClientRect().top)).toBeLessThanOrEqual(1)
    for (let added = 1; added <= 3; added += 1) {
      pressNow(ADD_TOP)
      await expectInPlace(row)
      await frames(1)
      await expectInPlace(row)
    }

    // Nothing pulls the list back to the row it reached.
    scroller().scrollTop -= 200
    await frames(3)
    const read = topRow()
    pressNow(ADD_TOP)
    await settle()
    await expectInPlace(read)
  },
}

/** A focus dropped before its row is reached leaves the list holding its rows again. */
export const ADroppedFocusLeavesTheListHolding: Story = {
  args: { count: 200, singleOpen: true, onFocusDone: fn(), collapsed: true },
  play: async ({ args }) => {
    await screen.findByRole('button', { name: SEEK_ROW_20 }, WAIT)
    pressNow(SEEK_ROW_20)
    await frames(5)
    pressNow(DROP_FOCUS)
    // Given its height, as by a window made larger.
    scroller().parentElement!.style.height = '384px'
    await waitFor(() => expect(topRow()).toBeDefined(), WAIT)
    await scrollListTo(1700)
    const read = topRow()
    pressNow(ADD_TOP)
    await expectInPlace(read)
    await expect(args.onFocusDone).not.toHaveBeenCalled()
  },
}

/** A focus row that leaves the list before the scroll reaches it is done at once. */
export const FocusRowLeavingTheListIsDone: Story = {
  args: { count: 50, initialFocusId: 'row-20', onFocusDone: fn(), collapsed: true },
  play: async ({ args }) => {
    await frames(10)
    await expect(args.onFocusDone).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: REMOVE_FOCUS_ROW }))
    await frames(5)
    await expect(args.onFocusDone).toHaveBeenCalledTimes(1)
  },
}

/** Inserts and row growth above the view don't move the top row; inserts hold in their commit. */
export const ChangesAboveKeepTheVisibleRowInPlace: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    // The engine's own anchoring would be a second corrector.
    await expect(getComputedStyle(scroller()).overflowAnchor).toBe('none')
    await scrollListTo(1600)
    const before = topRow()
    const scrolled = scroller().scrollTop

    pressNow(ADD_TOP)
    await expect(listSize()).toBe('201')
    await expectInPlace(before)
    await expect(scroller().scrollTop).toBeGreaterThan(scrolled)

    await settle()
    await expectInPlace(before)
    pressNow(ADD_AT_3)
    await expect(listSize()).toBe('202')
    await expectInPlace(before)

    await settle()
    const beforeGrowth = scroller().scrollTop
    await userEvent.click(screen.getByRole('button', { name: EXPAND_FIRST }))
    await waitFor(() => expect(scroller().scrollTop).toBeGreaterThan(beforeGrowth + 300), WAIT)
    await expectInPlace(before)
    await settle()
    await expectInPlace(before)
  },
}

/** At the list's end, correcting waits for the list to grow, or the end refuses the difference. */
export const InsertAboveTheLastRowsKeepsThemInPlace: Story = {
  args: { count: 14, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(scroller().scrollHeight - scroller().clientHeight)
    const before = topRow()
    pressNow(ADD_AT_3)
    await expect(rowEl('new-0')).not.toBeNull()
    await expectInPlace(before)
    await settle()
    await expectInPlace(before)
  },
}

/** A correction isn't a user scroll, so a second insert right after it is corrected at once too. */
export const BurstOfInsertsHoldsEachOne: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    const before = topRow()
    for (let added = 1; added <= 5; added += 1) {
      pressNow(ADD_TOP)
      await expectInPlace(before)
      await frames(2)
    }
    await expect(listSize()).toBe('205')
  },
}

/** While a finger is down nothing is corrected; the owed correction lands once it lifts. */
export const NoCorrectionMidGesture: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    const before = topRow()
    const lift = touchOn(scroller())

    await userEvent.click(screen.getByRole('button', { name: ADD_TOP }))
    await waitFor(() => expect(listSize()).toBe('201'), WAIT)
    await settle()
    await expect(drift(before)).toBeGreaterThan(30)

    lift()
    await waitFor(() => expectInPlace(before), WAIT)
  },
}

/** The wheel, a scroll key, a scroll event and a held scrollbar each hold correction to rest. */
export const ScrollInputHoldsTheCorrection: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    const before = topRow()
    const list = scroller()
    const header = within(screen.getByTestId(before.testId)).getByRole('button')
    const keys = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']
    const inputs = [
      () => fireEvent.wheel(list, { deltaY: 1 }),
      () => fireEvent.scroll(list),
      ...keys.map((key) => () => fireEvent.keyDown(header, { key })),
      () => fireEvent.keyDown(list, { key: ' ' }),
    ]
    for (const input of inputs) {
      input()
      pressNow(ADD_TOP)
      expect(drift(before)).toBeGreaterThan(30)
      await waitFor(() => expectInPlace(before), WAIT)
      await settle()
    }

    for (const release of [fireEvent.pointerUp, fireEvent.pointerCancel]) {
      fireEvent.pointerDown(list, { button: 0 })
      pressNow(ADD_TOP)
      await settle()
      await expect(drift(before)).toBeGreaterThan(30)
      release(document.body)
      await waitFor(() => expectInPlace(before), WAIT)
      await settle()
    }
    // A right-click on the scrollbar holds nothing.
    fireEvent.pointerDown(list, { button: 2 })
    pressNow(ADD_TOP)
    await expectInPlace(before)
    await settle()

    // Row 0 growing mid-scroll is owed as an insert is.
    fireEvent.scroll(list)
    fireEvent.click(screen.getByRole('button', { name: EXPAND_FIRST }))
    await waitFor(() => expect(rowEl('row-0')).not.toBeNull(), WAIT)
    await settle()
    await waitFor(() => expectInPlace(before), WAIT)

    // A press on a row scrolls nothing, so nothing waits for it.
    fireEvent.pointerDown(header)
    // Off the button: it keeps its own Space from the list.
    fireEvent.keyDown(screen.getByTestId(before.testId), { key: ' ' })
    pressNow(ADD_TOP)
    await expectInPlace(before)
  },
}

/** What a row shows outside the list, and what is typed in a row, scroll nothing. */
export const InputElsewhereHoldsNothingBack: Story = {
  args: { count: 0 },
  render: () => <FieldsHarness />,
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    const before = topRow()
    const outside = await screen.findByTestId(PORTAL_TARGET, {}, WAIT)
    const inputs = [
      () => fireEvent.wheel(outside, { deltaY: 1 }),
      () => fireEvent.keyDown(outside, { key: 'ArrowDown' }),
      () => touchMoveOn(outside),
      () => touchOn(outside),
      () => fireEvent.keyDown(screen.getByLabelText('Field of row-41'), { key: 'ArrowDown' }),
    ]
    for (const input of inputs) {
      input()
      pressNow(ADD_TOP)
      await expectInPlace(before)
    }
  },
}

/** Scrolling to the top with a correction owed stays there, shows the new row and owes nothing. */
export const ScrollingToTheTopDropsTheOwedCorrection: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    const lift = touchOn(scroller())
    pressNow(ADD_TOP)
    await scrollListTo(0)
    lift()
    await settle()

    await expect(scroller().scrollTop).toBe(0)
    await expectAtTheTop('new-0')

    await scrollListTo(1600)
    const liftAgain = touchOn(scroller())
    pressNow(ADD_TOP)
    await scrollListTo(0)
    await scrollListTo(800)
    const before = topRow()
    liftAgain()
    await settle()
    await expectInPlace(before)
  },
}

/** A finger whose row unmounts as the list scrolls still ends its gesture when it lifts. */
export const TouchOutlivingItsRowStillEnds: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    const row = await screen.findByTestId('demo-row-row-1', {}, WAIT)
    const lift = touchOn(row)
    await scrollListTo(3000)
    await expect(row.isConnected).toBe(false)
    lift()
    await settle()

    const before = topRow()
    pressNow(ADD_TOP)
    await expectInPlace(before)
  },
}

/** Rows that fill the view while the reader scrolls on down don't keep them there. */
export const ScrollingDownUnderNewRowsKeepsTheRowsRead: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(200)
    const read = topRow()
    const lift = touchOn(scroller())
    for (let added = 0; added < 10; added += 1) {
      pressNow(ADD_TOP)
      await frames(1)
    }
    await expect(topRow().testId).toMatch(/^demo-row-new-/)
    scroller().scrollTop += 10
    await frames(3)
    lift()
    await settle()
    await expectInPlace({ ...read, top: read.top - 10 })
  },
}

/** Scrolled up among rows that just came, the list stays there; the next one is held as usual. */
export const ScrollingUpAmongNewRowsStaysThere: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(200)
    const lift = touchOn(scroller())
    for (let added = 0; added < 10; added += 1) {
      pressNow(ADD_TOP)
      await frames(1)
    }
    scroller().scrollTop -= 10
    await frames(3)
    const read = topRow()
    await expect(read.testId).toMatch(/^demo-row-new-/)
    lift()
    await settle()
    await expectInPlace(read)

    pressNow(ADD_TOP)
    await expectInPlace(read)
  },
}

/** Unmeasured rows take real heights while scrolling up; the difference mustn't jump at rest. */
export const ScrollingUpOverUnmeasuredRowsRestsInPlace: Story = {
  args: { count: 300, singleOpen: true, initialFocusId: 'row-250', onFocusDone: fn() },
  play: async ({ args }) => {
    await waitFor(() => expect(args.onFocusDone).toHaveBeenCalledTimes(1), WAIT)
    await settle()
    for (let step = 0; step < 40; step += 1) {
      scroller().scrollTop -= 60
      await frames(1)
    }
    await frames(3)
    const before = topRow()
    await settle()
    await expectInPlace(before)
  },
}

/** A row measured at exactly the list's estimate mid-scroll still holds the view when it grows. */
export const ARowAtTheEstimateGrowingMidScrollIsCorrected: Story = {
  args: {
    count: 300,
    singleOpen: true,
    initialFocusId: 'row-250',
    onFocusDone: fn(),
    // 44 px with the row's border: the estimate.
    rowHeight: 43,
  },
  play: async ({ args }) => {
    await waitFor(() => expect(args.onFocusDone).toHaveBeenCalledTimes(1), WAIT)
    await settle()
    for (let step = 0; step < 10; step += 1) {
      scroller().scrollTop -= 60
      await frames(1)
    }
    await frames(2)
    const [above] = screen.getAllByTestId(/^demo-row-/)
    const height = above!.getBoundingClientRect().height
    await expect(height).toBe(44)
    const before = topRow()

    fireEvent.scroll(scroller())
    fireEvent.click(within(above!).getByRole('button'))
    await waitFor(() => expect(above!.getBoundingClientRect().height).toBe(204), WAIT)
    await settle()
    await expectInPlace(before)
  },
}

/**
 * An insert during a scroll up over unmeasured rows is corrected by exactly what it pushed, even
 * after scrolling on.
 */
export const InsertDuringALongScrollUpIsCorrectedInFull: Story = {
  args: { count: 300, singleOpen: true, initialFocusId: 'row-250', onFocusDone: fn() },
  play: async ({ args }) => {
    const scrollUp = async () => {
      for (let step = 0; step < 20; step += 1) {
        scroller().scrollTop -= 60
        await frames(1)
      }
      // The rows the last step mounted are measured before anything is read.
      await frames(2)
    }
    await waitFor(() => expect(args.onFocusDone).toHaveBeenCalledTimes(1), WAIT)
    await settle()

    // A finger down throughout, so no correction lands before the reading is taken.
    let lift = touchOn(scroller())
    await scrollUp()
    const read = topRow()
    pressNow(ADD_TOP)
    await frames(3)
    await expect(drift(read)).toBeGreaterThan(30)
    lift()
    await settle()
    await expectInPlace(read)

    lift = touchOn(scroller())
    await scrollUp()
    const readNext = topRow()
    pressNow(ADD_TOP)
    await frames(3)
    const pushed = drift(readNext)
    await expect(pushed).toBeGreaterThan(30)
    await scrollUp()
    await settle()
    const beforeRest = topRow()
    lift()
    await settle()
    await expect(Math.abs(pushed + drift(beforeRest))).toBeLessThanOrEqual(1)
  },
}

/** At a full buffer's bottom nothing can hold the view: the debt is dropped, not paid later. */
export const InsertsAtTheCapLeaveNothingOwed: Story = {
  args: { count: 100, singleOpen: true, cap: 100 },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(scroller().scrollHeight - scroller().clientHeight)
    // Rows measured on arrival shorten the list, so reach its real end.
    scroller().scrollTop = scroller().scrollHeight
    await settle()
    for (let added = 0; added < 4; added += 1) {
      pressNow(ADD_TOP)
      await frames(2)
    }
    await settle()
    scroller().scrollTop -= 300
    await frames(3)
    const before = topRow()
    await settle()
    await expectInPlace(before)
  },
}

/** Rows leaving below a reader at the bottom owe nothing: scrolling up after rests in place. */
export const RowsLeavingBelowOweNothing: Story = {
  args: { count: 100, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(scroller().scrollHeight - scroller().clientHeight)
    scroller().scrollTop = scroller().scrollHeight
    // Wait out the rest, so the row at the top of the view is one that stays.
    await settle()
    scroller().scrollTop -= 300
    await settle()
    const lift = touchOn(scroller())
    fireEvent.click(screen.getByRole('button', { name: REMOVE_LAST_10 }))
    await frames(2)
    scroller().scrollTop -= 200
    await frames(3)
    const before = topRow()
    lift()
    await settle()
    await expectInPlace(before)
  },
}

/** Two presses in one frame unmount the far open row as it closes: it leaves no height behind. */
export const AFarRowClosedInPassingLeavesNoHeight: Story = {
  // 44 px with a row's border: the estimate, so the list's height is exact.
  args: { count: 200, singleOpen: true, rowHeight: 43 },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    pressNow(EXPAND_FIRST)
    await settle()
    await scrollListTo(1200)
    pressNow('Row 25')
    pressNow('Row 26')
    await settle()
    await expect(rowEl('row-0')).toBeNull()
    await expect(scroller().scrollHeight).toBe(200 * 44 + 160)
  },
}

/** Rows resized while unmounted take their new heights on scrolling up: no jump at rest. */
export const RowsResizedWhileUnmountedOweNothingLater: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    // Measured on the way down.
    for (let step = 0; step < 40; step += 1) {
      scroller().scrollTop += 60
      await frames(1)
    }
    await settle()
    pressNow(GROW_ROWS)
    await settle()
    const height = scroller().scrollHeight

    for (let step = 0; step < 30; step += 1) {
      scroller().scrollTop -= 60
      await frames(1)
    }
    await frames(3)
    await expect(scroller().scrollHeight).toBeGreaterThan(height + 300)
    const before = topRow()
    await settle()
    await expectInPlace(before)
  },
}

/** Rows taller than the estimate don't overlap in the frame a jump lands on them. */
export const AJumpPaintsItsRowsInPlace: Story = {
  args: { count: 200, singleOpen: true, rowHeight: 60 },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    for (const offset of [5000, 2000]) {
      scroller().scrollTop = offset
      await beforePaint()
      expectViewFilled()
      await settle()
    }
  },
}

/** A row that closed while a filter hid it comes back closed: its open height must go too. */
export const ARowClosedWhileHiddenComesBackAtItsHeight: Story = {
  args: { count: 200, singleOpen: true, detailsHeight: 2000 },
  play: async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Row 3' }, WAIT))
    pressNow(HIDE_THIRDS)
    // Real presses, which move the focus: the list keeps a focused row mounted, so it would measure.
    await userEvent.click(await screen.findByRole('button', { name: 'Row 4' }, WAIT))
    await userEvent.click(screen.getByRole('button', { name: 'Row 4' }))
    await scrollListTo(3000)
    pressNow(SHOW_ALL)
    await settle()

    const topIndex = () => Number(topRow().testId.replace('demo-row-row-', ''))
    let read = topIndex()
    while (scroller().scrollTop > 60) {
      scroller().scrollTop -= 60
      await frames(1)
      await expect(topIndex()).toBeLessThanOrEqual(read)
      read = topIndex()
    }
  },
}

/** With the row at the top hidden, the next one stays where it was. */
export const HidingTheTopRowHoldsTheNext: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    scroller().scrollTop +=
      headerTop('demo-row-row-42') - scroller().getBoundingClientRect().top + 10
    await settle()
    await expect(topRow().testId).toBe('demo-row-row-42')
    const next = { testId: 'demo-row-row-43', top: headerTop('demo-row-row-43') }
    pressNow(HIDE_THIRDS)
    await beforePaint()
    await expect(rowEl('row-42')).toBeNull()
    await expectInPlace(next)
    await settle()
    await expectInPlace(next)
  },
}

/**
 * Opening the end row closes a tall one far above (160 px net shrink): the browser's own clamp
 * counts toward the correction, so the opened row stays under the pointer.
 */
export const ClosingAFarRowKeepsTheOpenedOneInPlace: Story = {
  args: { count: 60, singleOpen: true },
  play: async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Row 0' }, WAIT))
    await waitFor(() => expect(screen.getByText('Row 0 details')).toBeVisible(), WAIT)
    await scrollListTo(scroller().scrollHeight - scroller().clientHeight)
    scroller().scrollTop = scroller().scrollHeight
    await settle()
    const opened = { testId: 'demo-row-row-59', top: headerTop('demo-row-row-59') }
    const height = scroller().scrollHeight

    await userEvent.click(screen.getByRole('button', { name: 'Row 59' }))
    await waitFor(() => expect(screen.getByText('Row 59 details')).toBeInTheDocument(), WAIT)
    await settle()

    await expect(scroller().scrollHeight).toBe(height - 160)
    await expectInPlace(opened)
  },
}

/** Opens row 30 and scrolls to `past` px beyond its header's top, at rest. */
async function openRow30(past: number) {
  await screen.findByRole('list', {}, WAIT)
  await scrollListTo(1200)
  if (screen.queryByText('Row 30 details') === null) pressNow('Row 30')
  await settle()
  const header = headerTop('demo-row-row-30') - scroller().getBoundingClientRect().top
  scroller().scrollTop += header + past
  await settle()
}

/** Presses the row and returns how far the header of `watched` got from its place in any frame. */
async function furthestWhilePressing(label: string, watched: string, press = userEvent.click) {
  const row = { testId: watched, top: headerTop(watched) }
  let furthest = 0
  let watching = true
  const sample = () => {
    if (!watching) return
    furthest = Math.max(furthest, Math.abs(drift(row)))
    requestAnimationFrame(sample)
  }
  requestAnimationFrame(sample)
  const button = screen.getByRole('button', { name: label })
  const wasOpen = button.getAttribute('aria-expanded')
  await press(button)
  await waitFor(() => expect(button).not.toHaveAttribute('aria-expanded', wasOpen), WAIT)
  await settle()
  watching = false
  return { furthest, drift: drift(row) }
}

/** Pressing the row after an open one whose header is off-screen holds that header every frame. */
export const OpeningTheNextRowKeepsItsHeaderInPlace: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await openRow30(100)
    const { furthest } = await furthestWhilePressing('Row 31', 'demo-row-row-31')
    await expect(screen.getByText('Row 31 details')).toBeVisible()
    await expect(furthest).toBeLessThanOrEqual(1)

    // Closed again without a scroll in between, it still holds.
    const closing = await furthestWhilePressing('Row 31', 'demo-row-row-31')
    await expect(screen.queryByText('Row 31 details')).toBeNull()
    await expect(closing.furthest).toBeLessThanOrEqual(1)
  },
}

/** The same by a finger, whose tap scrolled nothing. */
export const TappingTheNextRowKeepsItsHeaderInPlace: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await openRow30(100)
    const tap = async (button: Element) => {
      touchOn(button)()
      fireEvent.click(button)
    }
    const { furthest } = await furthestWhilePressing('Row 31', 'demo-row-row-31', tap)
    await expect(screen.getByText('Row 31 details')).toBeVisible()
    await expect(furthest).toBeLessThanOrEqual(1)
  },
}

/** Closed by its focused header from inside a body that fills the view, the header comes back. */
export const ClosingFromInsideATallBodyShowsItsHeader: Story = {
  args: { count: 200, singleOpen: true, detailsHeight: 1500 },
  play: async () => {
    for (const past of [100, 1000]) {
      await openRow30(past)
      await expect(topRow().testId).toBe('demo-row-row-30')
      pressNow('Row 30')
      await beforePaint()
      await expect(screen.queryByText('Row 30 details')).toBeNull()
      await expectAtTheTop('row-30')
      await settle()
      expectViewFilled()
      await expectAtTheTop('row-30')
    }
  },
}

/** Closed and opened again before a frame, from inside its body: its details cover no row. */
export const ReopeningInOneFrameCoversNoRow: Story = {
  args: { count: 200, singleOpen: true, detailsHeight: 900 },
  play: async () => {
    await openRow30(650)
    const read = topRow()
    pressNow('Row 30')
    pressNow('Row 30')
    await beforePaint()
    expectViewFilled()
    await settle()
    expectViewFilled()
    await expect(screen.getByText('Row 30 details')).toBeInTheDocument()
    await expectInPlace(read)
  },
}

/** Presses each row in turn and checks the first frame painted after each press. */
async function expectNoBrokenPaint(presses: readonly string[]) {
  for (const label of presses) {
    pressNow(label)
    await beforePaint()
    expectViewFilled()
    await settle()
  }
}

/** Opening, closing and changing the open row each paint whole, at the top and far down. */
export const APressPaintsEveryRowInPlace: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await expectNoBrokenPaint(['Row 2', 'Row 2', 'Row 1', 'Row 4', 'Row 0', 'Row 0'])
    await scrollListTo(1600)
    await expectNoBrokenPaint(['Row 41', 'Row 41', 'Row 40', 'Row 43', 'Row 41', 'Row 41'])
    // The open row's header off-screen, its details in view.
    await openRow30(100)
    await expectNoBrokenPaint(['Row 32'])
  },
}

/** The same where the host holds the open rows, so the list isn't told which changed. */
export const AHostsPressPaintsEveryRowInPlace: Story = {
  args: { count: 0 },
  render: () => <SectionsHarness />,
  play: async () => {
    await screen.findByRole('button', { name: 'Call 0' }, WAIT)
    for (const label of ['Call 0', 'Log 0', 'Call 0']) {
      pressNow(label)
      await beforePaint()
      const rects = ['call-0', 'call-1', 'log-0', 'log-1'].map((id) =>
        rowEl(id)!.getBoundingClientRect(),
      )
      await expect(rects[1]!.top - rects[0]!.bottom).toBeCloseTo(0, 0)
      await expect(rects[3]!.top - rects[2]!.bottom).toBeCloseTo(0, 0)
      await settle()
    }
  },
}

/** After opening the next row, pressing one above it (its header in view) holds that header too. */
export const PressingARowAboveTheOpenedOneHoldsItsHeader: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    for (const above of [30, 29]) {
      await openRow30(100)
      await furthestWhilePressing('Row 31', 'demo-row-row-31')
      const pressed = await furthestWhilePressing(`Row ${above}`, `demo-row-row-${above}`)
      await expect(screen.getByText(`Row ${above} details`)).toBeVisible()
      await expect(pressed.furthest).toBeLessThanOrEqual(1)
    }
  },
}

/** Focuses row 150, opens it past the view's height and scrolls until the next header is at 330. */
async function openTallFarRow(onFocusDone: unknown) {
  await waitFor(() => expect(onFocusDone).toHaveBeenCalledTimes(1), WAIT)
  await settle()
  pressNow('Row 150')
  await settle()
  scroller().scrollTop += 900 + 31 - 330
  await settle()
  const offset = headerTop('demo-row-row-151') - scroller().getBoundingClientRect().top
  await expect(Math.abs(offset - 330)).toBeLessThanOrEqual(1)
}

/** Closing a row taller than the view mounts unmeasured rows; the pressed header still holds. */
export const ClosingAFarTallRowHoldsThePressedHeader: Story = {
  args: {
    count: 300,
    singleOpen: true,
    initialFocusId: 'row-150',
    onFocusDone: fn(),
    rowHeight: 30,
    detailsHeight: 900,
  },
  play: async ({ args }) => {
    await openTallFarRow(args.onFocusDone)
    const { furthest } = await furthestWhilePressing('Row 151', 'demo-row-row-151')
    await expect(furthest).toBeLessThanOrEqual(1)
  },
}

/** A quick reader presses one of the rows just brought into view: its header holds as well. */
export const AQuickSecondPressHoldsItsHeader: Story = {
  ...ClosingAFarTallRowHoldsThePressedHeader,
  args: { ...ClosingAFarTallRowHoldsThePressedHeader.args, onFocusDone: fn() },
  play: async ({ args }) => {
    await openTallFarRow(args.onFocusDone)
    await userEvent.click(screen.getByRole('button', { name: 'Row 151' }))
    await screen.findByRole('button', { name: 'Row 143' }, WAIT)
    await frames(3)
    const { furthest } = await furthestWhilePressing('Row 143', 'demo-row-row-143')
    await expect(furthest).toBeLessThanOrEqual(1)
  },
}

/** A press that brings the list back to its top leaves it there: the next new row shows. */
export const InsertAfterAPressThatLandsAtTheTopShows: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    pressNow('Row 1')
    await settle()
    await scrollListTo(101)
    await userEvent.click(screen.getByRole('button', { name: 'Row 2' }))
    await waitFor(() => expect(scroller().scrollTop).toBe(0), WAIT)
    await settle()

    pressNow(ADD_TOP)
    await settle()
    await expect(scroller().scrollTop).toBe(0)
    await expectAtTheTop('new-0')
  },
}

/** With the open row's header off-screen, opening one further down than the next holds it too. */
export const OpeningARowFurtherDownKeepsItsHeaderInPlace: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await openRow30(100)
    const { furthest } = await furthestWhilePressing('Row 33', 'demo-row-row-33')
    await expect(screen.getByText('Row 33 details')).toBeVisible()
    await expect(furthest).toBeLessThanOrEqual(1)
  },
}

/** With the open row's header in view at the top, that header holds and the rows below move up. */
export const OpeningARowBelowAVisibleHeaderHoldsThatHeader: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await openRow30(0)
    const pressed = { testId: 'demo-row-row-32', top: headerTop('demo-row-row-32') }
    const { furthest } = await furthestWhilePressing('Row 32', 'demo-row-row-30')
    await expect(furthest).toBeLessThanOrEqual(1)
    await expect(Math.abs(drift(pressed) + 160)).toBeLessThanOrEqual(1)
  },
}

/** Closing the open row from its own header moves neither that header nor the rows above it. */
export const ClosingTheOpenRowHoldsItsHeader: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await openRow30(0)
    const atTheTop = await furthestWhilePressing('Row 30', 'demo-row-row-30')
    await expect(atTheTop.furthest).toBeLessThanOrEqual(1)

    // Two rows above it in view.
    await openRow30(-82)
    const above = topRow()
    const belowOthers = await furthestWhilePressing('Row 30', 'demo-row-row-30')
    await expect(belowOthers.furthest).toBeLessThanOrEqual(1)
    await expectReading(above)
  },
}

async function expectReading(row: { testId: string; top: number }) {
  await expect(topRow().testId).toBe(row.testId)
  await expectInPlace(row)
}

/** Uncovers the list and checks every frame drawing rows. */
async function expectReadingFromTheFirstRows(row: { testId: string; top: number }) {
  pressNow(COVER)
  let drawn = 0
  for (let frame = 0; frame < 12; frame += 1) {
    await frames(1)
    if (screen.queryAllByTestId(/^demo-row-/).length === 0) continue
    drawn += 1
    await expectReading(row)
  }
  await expect(drawn).toBeGreaterThan(5)
}

/** Hides the list as the web stack does, around it and without rendering it; returns the undo. */
function coverAround() {
  const screenEl = scroller().parentElement!
  screenEl.style.display = 'none'
  return () => {
    screenEl.style.display = ''
  }
}

/** The first frame painted after the cover lifts already has the rows, at their places. */
export const UncoveredListPaintsItsRowsAtOnce: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    for (const offset of [0, 1600]) {
      await scrollListTo(offset)
      const read = topRow()
      const uncover = coverAround()
      await settle()
      uncover()
      await beforePaint()
      expectViewFilled()
      await expectReading(read)
    }
  },
}

/** Rows added above under the cover are paid for in that frame too. */
export const InsertsWhileCoveredArePaintedInPlaceAtOnce: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    const read = topRow()
    const uncover = coverAround()
    await settle()
    pressNow(ADD_TOP)
    pressNow(ADD_AT_3)
    await settle()
    uncover()
    await beforePaint()
    expectViewFilled()
    await expectReading(read)
    await settle()
    await expectReading(read)
  },
}

/**
 * More than the list mounts ahead; at the top, the route's focus also measures the rows that
 * mounted without a box.
 */
export const ManyInsertsWhileCoveredArePaintedInPlaceAtOnce: Story = {
  ...UnfocusedRouteNeitherScrollsNorReports,
  args: { count: 200, singleOpen: true },
  beforeEach: () => {
    coveredHub.reset(true)
  },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    const read = topRow()
    const uncover = coverAround()
    await settle()
    for (let added = 0; added < 30; added += 1) pressNow(ADD_TOP)
    await settle()
    // With no route event, whose own render would come in time.
    uncover()
    await beforePaint()
    expectViewFilled()
    await expectReading(read)
    await settle()
    await expectReading(read)

    // At the top the new rows show: they mounted without a box, so at the estimated height.
    await scrollListTo(0)
    const uncoverTop = coverAround()
    coveredHub.emit('blur')
    await settle()
    for (let added = 0; added < 3; added += 1) pressNow(ADD_TOP)
    await settle()
    uncoverTop()
    coveredHub.emit('focus')
    await beforePaint()
    expectViewFilled()
    await expect(topRow().testId).toBe('demo-row-new-32')
  },
}

/** Covers the list mid-scroll, from a task as a press does: the scroll's next event is due. */
async function coverMidScroll() {
  scroller().scrollTo({ top: 7000, behavior: 'smooth' })
  await new Promise((resolve) => setTimeout(resolve, 200))
  return coverAround()
}

/** The first frame back shows the rows of the list's offset, and so does the list at rest. */
async function expectWholeOnReturn(uncover: () => void) {
  uncover()
  await beforePaint()
  expectViewFilled()
  const read = topRow()
  await settle()
  expectViewFilled()
  await expectReading(read)
}

/** Covered during a smooth scroll, which moves once more: its event reads 0 from a hidden list. */
export const AListCoveredMidScrollComesBackWhole: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    for (let round = 0; round < 3; round += 1) {
      const uncover = await coverMidScroll()
      await settle()
      await expectWholeOnReturn(uncover)
    }
  },
}

/** The same with a new row under the cover: the rows where the scroll ended hold their place. */
export const AnInsertCoveredMidScrollKeepsThePlace: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    const uncover = await coverMidScroll()
    await frames(2)
    pressNow(ADD_TOP)
    await settle()
    uncover()
    // Where the scroll ended, before the new row counts: 41 px to a row.
    const ended = scroller().scrollTop
    await beforePaint()
    expectViewFilled()
    const index = Math.floor((ended + 1) / 41)
    const read = {
      testId: `demo-row-row-${index}`,
      top: scroller().getBoundingClientRect().top + index * 41 - ended,
    }
    await expectReading(read)
    await settle()
    expectViewFilled()
    await expectReading(read)
  },
}

/** A jump further than the list mounts ahead, back before the scroll counts as ended and after. */
export const AJumpCoveredBeforeItsEventComesBackWhole: Story = {
  // Rows of the estimated height, so that their first measurement moves nothing.
  args: { count: 200, singleOpen: true, rowHeight: 43 },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    for (const [offset, covered] of [
      [5000, 3],
      [2000, 30],
    ] as const) {
      const mounted = screen.getAllByTestId(/^demo-row-/)
      scroller().scrollTop = offset
      const uncover = coverAround()
      await frames(covered)
      // The hidden list doesn't swap them for the rows of offset 0, which would drop their state.
      expect(mounted.filter((row) => !row.isConnected)).toHaveLength(0)
      await expectWholeOnReturn(uncover)
      await expect(scroller().scrollTop).toBe(offset)
    }
  },
}

/** Covered while still scrolling, it isn't left so: the rows it lands on measure as they mount. */
export const AListCoveredWhileScrollingComesToRest: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    scroller().scrollTop = 1000
    await frames(2)
    scroller().scrollTop = 5000
    const uncover = coverAround()
    await settle()
    await expectWholeOnReturn(uncover)
  },
}

/** The scroll's end falls between the return and its frame: the render it asks for is too late. */
export const AScrollEndingOnTheReturnComesBackWhole: Story = {
  args: { count: 200, singleOpen: true, rowHeight: 43 },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    const timers = spyOn(window, 'setTimeout')
    try {
      scroller().scrollTop = 5000
      const uncover = coverAround()
      await frames(3)
      const ends = timers.mock.calls.filter(([, delay]) => delay === 150)
      expect(ends).not.toHaveLength(0)
      await expectWholeOnReturn(() => {
        uncover()
        // In the frame itself, so that no task comes before its paint.
        for (const [end] of ends) (end as () => void)()
      })
    } finally {
      timers.mockRestore()
    }
  },
}

/** A hidden jump up onto unmeasured rows, with an insert paid for on the same return. */
export const AnInsertAndAHiddenJumpUpKeepThePlace: Story = {
  args: {
    count: 300,
    singleOpen: true,
    initialFocusId: 'row-150',
    onFocusDone: fn(),
    // 1 px off the estimate per row: the first frame may show that, but not the sum of it after.
    rowHeight: 42,
  },
  play: async ({ args }) => {
    await waitFor(() => expect(args.onFocusDone).toHaveBeenCalledTimes(1), WAIT)
    await settle()
    scroller().scrollTop -= 2600
    const uncover = coverAround()
    await frames(2)
    pressNow(ADD_TOP)
    await frames(2)
    await expectWholeOnReturn(uncover)
  },
}

/** Rows gone under the cover leave the list shorter than its offset: it comes back at its end. */
export const RowsLeavingUnderTheCoverComeBackAtTheEnd: Story = {
  // Rows of the estimated height, so that their first measurement moves nothing.
  args: { count: 60, singleOpen: true, rowHeight: 43 },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(scroller().scrollHeight - scroller().clientHeight)
    const uncover = coverAround()
    await settle()
    for (let removed = 0; removed < 4; removed += 1) pressNow(REMOVE_LAST_10)
    await settle()
    await expectWholeOnReturn(uncover)
    await expect(rowEl('row-19')).toBeVisible()
  },
}

/** Covered (no size at all), then shown: the reader's place holds, also after scrolling up. */
export const UncoveredListKeepsThePlace: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    const read = topRow()
    const list = scroller()
    pressNow(COVER)
    await settle()
    await expect(list.getClientRects()).toHaveLength(0)
    await expectReadingFromTheFirstRows(read)

    for (let step = 0; step < 15; step += 1) {
      scroller().scrollTop -= 60
      await frames(1)
    }
    await frames(3)
    const before = topRow()
    await settle()
    await expectInPlace(before)
  },
}

/** At the end, a row losing height under cover would let the browser clamp the offset for good. */
export const UncoveredListKeepsItsEnd: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(scroller().scrollHeight - scroller().clientHeight)
    // Rows measured on arrival shorten the list, so reach its real end.
    scroller().scrollTop = scroller().scrollHeight
    await settle()
    const read = topRow()
    pressNow(COVER)
    await settle()
    await expectReadingFromTheFirstRows(read)
  },
}

/** Rows added above while the list is covered are corrected as it is drawn again, not later. */
export const InsertsWhileCoveredKeepThePlace: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    await scrollListTo(1600)
    const read = topRow()
    const list = scroller()
    pressNow(COVER)
    await settle()
    pressNow(ADD_TOP)
    await frames(2)
    pressNow(ADD_AT_3)
    await settle()
    await expect(list.getClientRects()).toHaveLength(0)
    await expectReadingFromTheFirstRows(read)
    await expect(listSize()).toBe('202')
    await settle()
    await expectReading(read)
  },
}

/** At the top, a new row shows at the top and the offset stays 0. */
export const InsertAtTheTopShows: Story = {
  args: { count: 50, singleOpen: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    // Away and back, so a row held in place on the way is let go.
    await scrollListTo(800)
    await scrollListTo(0)
    await userEvent.click(screen.getByRole('button', { name: ADD_TOP }))
    const added = await screen.findByTestId('demo-row-new-0', {}, WAIT)
    await expect(scroller().scrollTop).toBe(0)
    await expect(
      Math.abs(added.getBoundingClientRect().top - scroller().getBoundingClientRect().top),
    ).toBeLessThanOrEqual(1)
  },
}

/** The open row stays mounted when the list scrolls far away from it. */
export const ExpandedRowStaysMounted: Story = {
  args: { count: 200, singleOpen: true },
  play: async () => {
    // Opened from outside: a click on the row would focus it, which keeps it mounted too.
    await userEvent.click(await screen.findByRole('button', { name: EXPAND_FIRST }, WAIT))
    await waitFor(() => expect(screen.getByText('Row 0 details')).toBeVisible(), WAIT)
    await scrollListTo(5000)
    await waitFor(() => expect(rowEl('row-1')).toBeNull(), WAIT)
    await expect(rowEl('row-0')).not.toBeNull()
  },
}

/** A row renders for its own changes alone: not for an insert, nor another row's press or change. */
export const ARowRendersForItsOwnChangesAlone: Story = {
  args: { count: 200, singleOpen: true, onRowRender: fn() },
  play: async ({ args }) => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    pressNow('Row 2')
    await settle()
    const rendered = args.onRowRender as ReturnType<typeof fn>
    const renderedBy = async (press: () => void) => {
      rendered.mockClear()
      press()
      await settle()
      return rendered.mock.calls.map(([id]) => id)
    }

    await expect(await renderedBy(() => pressNow(ADD_TOP))).toEqual(['new-0'])
    await expect(await renderedBy(() => pressNow(RENAME_ROW_1))).toEqual(['row-1'])
    await expect(screen.getByRole('button', { name: 'Renamed' })).toBeVisible()
    await expect(await renderedBy(() => pressNow('Row 3'))).toEqual(['row-2', 'row-3'])
    await expect(screen.queryByText('Row 2 details')).toBeNull()
    expectViewFilled()

    // Every row, the open one's details included, follows what draws them.
    const height = rowEl('row-3')!.getBoundingClientRect().height
    await expect(await renderedBy(() => pressNow(GROW_ROWS))).toContain('row-3')
    await expect(rowEl('row-3')!.getBoundingClientRect().height).toBe(height + 20)
    expectViewFilled()
  },
}

/** The row holding focus stays mounted when the list scrolls away, so focus never drops to body. */
export const FocusedRowStaysMounted: Story = {
  args: { count: 200 },
  play: async () => {
    const button = await screen.findByRole('button', { name: 'Row 3' }, WAIT)
    button.focus()
    scroller().scrollTop = 5000
    await waitFor(() => expect(rowEl('row-4')).toBeNull(), WAIT)
    await expect(rowEl('row-3')).not.toBeNull()
    await expect(document.activeElement).toBe(button)

    // A window losing focus blurs the row for nothing else.
    fireEvent.focusOut(button, { relatedTarget: null })
    await frames(2)
    await expect(rowEl('row-3')).not.toBeNull()
    screen.getByRole('button', { name: ADD_TOP }).focus()
    await waitFor(() => expect(rowEl('row-3')).toBeNull(), WAIT)
  },
}

/** The footer follows the last row. */
export const FooterFollowsTheLastRow: Story = {
  args: { count: 40, withFooter: true },
  play: async () => {
    await screen.findByTestId('demo-row-row-0', {}, WAIT)
    const list = scroller()
    list.scrollTop = list.scrollHeight
    const footer = await screen.findByTestId('list-footer', {}, WAIT)
    await waitFor(() => expect(rowEl('row-39')).not.toBeNull(), WAIT)
    await expect(footer.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      rowEl('row-39')!.getBoundingClientRect().bottom - 1,
    )
  },
}

/** Rows the host names as open stay mounted, both of them, when the list scrolls far from them. */
export const OpenKeysKeepTheirRowsMounted: Story = {
  args: { count: 0 },
  render: () => <OpenKeysHarness />,
  play: async () => {
    await screen.findByTestId('demo-row-call-0', {}, WAIT)
    pressNow('Call 0')
    await scrollListTo(3100)
    pressNow('Log 10')
    await settle()
    await scrollListTo(1400)
    await expect(rowEl('call-1')).toBeNull()
    await expect(rowEl('log-9')).toBeNull()
    await expect(screen.getByText('Call 0 details')).toBeInTheDocument()
    await expect(screen.getByText('Log 10 details')).toBeInTheDocument()
  },
}

/**
 * Opening a third row closes the first of two, out of view: the pressed header holds, and the
 * closed row leaves none of its open height behind.
 */
export const AnOpenKeyClosedOutOfViewLeavesNoHeight: Story = {
  args: { count: 0 },
  render: () => <OpenKeysHarness />,
  play: async () => {
    await screen.findByTestId('demo-row-call-0', {}, WAIT)
    pressNow('Call 0')
    await scrollListTo(3100)
    pressNow('Log 10')
    await settle()
    await scrollListTo(1400)
    const twoOpen = ALL_CLOSED_PX + 2 * SECTION_DETAILS_PX
    await expect(scroller().scrollHeight).toBe(twoOpen)

    const { furthest } = await furthestWhilePressing('Call 30', 'demo-row-call-30')
    await expect(furthest).toBeLessThanOrEqual(1)
    await expect(screen.getByText('Call 30 details')).toBeVisible()
    await expect(screen.getByText('Log 10 details')).toBeInTheDocument()
    await expect(scroller().scrollHeight).toBe(twoOpen)

    // The next change lets go of the first row, which comes back at its closed height.
    pressNow('Call 30')
    await settle()
    await expect(rowEl('call-0')).toBeNull()
    await expect(scroller().scrollHeight).toBe(ALL_CLOSED_PX + SECTION_DETAILS_PX)
    scroller().scrollTop = 200
    await frames(3)
    const read = topRow()
    await settle()
    await expectInPlace(read)
    expectViewFilled()
    await scrollListTo(0)
    await expectAtTheTop('call-0')
    await expect(rowEl('call-0')!.getBoundingClientRect().height).toBe(SECTION_ROW_PX)
    expectViewFilled()
  },
}

/** Rows taller than the list's estimate: two closed out of view give up their details alone. */
export const AnOpenKeyClosedOutOfViewMeasuresAtItsClosedHeight: Story = {
  args: { count: 0 },
  render: () => <OpenKeysHarness rowHeight={60} />,
  play: async () => {
    await screen.findByTestId('demo-row-call-0', {}, WAIT)
    pressNow('Call 0')
    await scrollListTo(3100)
    pressNow('Log 4')
    await settle()
    await scrollListTo(1400)
    await expect(screen.getByText('Log 4 details')).toBeInTheDocument()
    await expect(rowEl('call-1')).toBeNull()
    await expect(rowEl('log-3')).toBeNull()
    const height = scroller().scrollHeight
    pressNow(CLOSE_BOTH)
    await settle()
    await expect(scroller().scrollHeight).toBe(height - 320)
  },
}

/** One that closes while a filter hides it comes back at its closed height too. */
export const AnOpenKeyClosedWhileHiddenComesBackAtItsHeight: Story = {
  args: { count: 0 },
  render: () => <OpenKeysHarness />,
  play: async () => {
    await screen.findByTestId('demo-row-call-0', {}, WAIT)
    pressNow('Call 0')
    await settle()
    pressNow(HIDE_THIRDS)
    // Twice: the last row to close stays mounted, so it would measure.
    pressNow('Call 1')
    pressNow('Call 1')
    await scrollListTo(1500)
    pressNow(SHOW_ALL)
    await settle()
    await expect(rowEl('call-0')).toBeNull()
    await expect(scroller().scrollHeight).toBe(ALL_CLOSED_PX)
  },
}

/** Both closed at once, first out of view and then under a filter, leave no height either. */
export const TwoOpenKeysClosedAtOnceLeaveNoHeight: Story = {
  args: { count: 0 },
  render: () => <OpenKeysHarness />,
  play: async () => {
    await screen.findByTestId('demo-row-call-0', {}, WAIT)
    for (const hidden of [false, true]) {
      await scrollListTo(0)
      pressNow('Call 0')
      await scrollListTo(2700)
      pressNow('Log 0')
      await settle()
      await scrollListTo(1400)
      await expect(scroller().scrollHeight).toBe(5600)
      if (hidden) pressNow(HIDE_THIRDS)
      await settle()
      pressNow(CLOSE_BOTH)
      if (hidden) {
        // Once more: the last rows to close stay mounted, so they would measure.
        pressNow('Call 31')
        pressNow('Call 31')
        pressNow(SHOW_ALL)
      }
      await settle()
      await expect(screen.queryByText(/details$/)).toBeNull()
      await expect(scroller().scrollHeight).toBe(5280)
    }
  },
}

/**
 * The same keys in a new array, in either order, change nothing: no row renders, and none is let
 * go.
 */
export const TheSameOpenKeysInANewArrayChangeNothing: Story = {
  args: { count: 0, onRowRender: fn() },
  render: ({ onRowRender }) => <OpenKeysHarness onRowRender={onRowRender} />,
  play: async ({ args }) => {
    await screen.findByTestId('demo-row-call-0', {}, WAIT)
    pressNow('Call 0')
    await scrollListTo(3100)
    pressNow('Log 10')
    await scrollListTo(1400)
    pressNow('Call 30')
    await settle()
    // Closed out of view, and mounted until the open rows change again.
    await expect(rowEl('call-0')).not.toBeNull()

    const rendered = args.onRowRender as ReturnType<typeof fn>
    rendered.mockClear()
    for (let press = 0; press < 3; press += 1) pressNow(RENDER_AGAIN)
    await settle()
    await expect(rendered).not.toHaveBeenCalled()
    await expect(rowEl('call-0')).not.toBeNull()
    await expect(screen.getByText('Call 30 details')).toBeVisible()
  },
}
