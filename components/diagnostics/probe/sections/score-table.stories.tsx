import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'

import { ScoreTable } from './score-table'
import type { ScoreColumn, ScoreTableHandle, ScoreTableProps } from './score-table-shared'
import { box } from '../../stories/row-frame'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const TABLE = 'Stand-in scores'
const FRAME = 'table-frame'
const FUNNEL = 'stand-in-funnel'
const CHIPS = 'stand-in-chips'
const EMPTY_LINE = 'There was nothing to rank.'
const HALVE = 'Halve the rows'
const RETURN = 'Return to row 600'
const HEADER = 28

type DemoRow = { id: string; name: string; place: number }

const ROWS: readonly DemoRow[] = Array.from({ length: 1250 }, (_, place) => ({
  id: `row-${place}`,
  name: `Row ${place}`,
  place,
}))
const EVEN_ROWS = ROWS.filter(({ place }) => place % 2 === 0)
const LONG_NAME = 'Vael '.repeat(240)

// Fifteen beside the name, wide enough to run off the desktop's table too.
const COLUMNS: readonly ScoreColumn<DemoRow>[] = [
  {
    id: 'result',
    header: 'Result',
    width: 152,
    align: 'start',
    cell: ({ place }) => (place % 3 === 0 ? '✓ seated' : 'over budget'),
  },
  {
    id: 'score',
    header: 'Score',
    width: 46,
    align: 'end',
    cell: ({ place }) => (place / ROWS.length).toFixed(2),
  },
  ...Array.from(
    { length: 13 },
    (_, index): ScoreColumn<DemoRow> => ({
      id: `c${index + 1}`,
      header: `C${index + 1}`,
      width: 90,
      align: 'end',
      cell: ({ place }) => `${place}.${index + 1}`,
    }),
  ),
]
const NAME = { header: 'Name', cell: (row: DemoRow) => row.name }
const keyOf = (row: DemoRow) => row.id
const labelOf = (row: DemoRow) => `${row.name}, place ${row.place + 1}`

function DemoTable(props: Partial<ScoreTableProps<DemoRow>>) {
  return (
    <ScoreTable
      label={TABLE}
      rows={ROWS}
      rowKey={keyOf}
      name={NAME}
      columns={COLUMNS}
      rowLabel={labelOf}
      onRowPress={() => {}}
      {...props}
    />
  )
}

function Frame({ width, children }: { width?: number; children: ReactNode }) {
  return (
    <View testID={FRAME} className="bg-bg-base" style={{ height: 480, width }}>
      <TierMark />
      <Text testID={FUNNEL} size="sm">
        pool 1,250 → kept 200
      </Text>
      <View testID={CHIPS} className="flex-row gap-2">
        <Text size="sm">All</Text>
        <Text size="sm">Seated</Text>
      </View>
      {children}
    </View>
  )
}

const meta: Meta<typeof DemoTable> = {
  title: 'Compounds/Diagnostics/Probe/ScoreTable',
  component: DemoTable,
  parameters: { layout: 'fullscreen' },
  args: { onRowPress: fn() },
  render: (args) => (
    <Frame>
      <DemoTable {...args} />
    </Frame>
  ),
}

export default meta
type Story = StoryObj<typeof DemoTable>

const PHONE = { viewport: { value: 'mobile1' } }
const TABLET = { viewport: { value: 'tablet' } }
const DESKTOP = { viewport: { value: 'desktop' } }

const findTable = () => screen.findByRole('table', { name: TABLE }, WAIT)
const drawnRows = () => document.querySelectorAll('[role="row"]').length
const rowAt = (table: HTMLElement, place: number) =>
  table.querySelector<HTMLElement>(`[role="row"][aria-rowindex="${place + 2}"]`)
const nameCellOf = (row: HTMLElement) => within(row).getByRole('rowheader')
const drawnPlaces = (table: HTMLElement) =>
  Array.from(table.querySelectorAll('[data-index]'), (row) =>
    Number(row.getAttribute('data-index')),
  )

async function findRow(table: HTMLElement, place: number): Promise<HTMLElement> {
  await waitFor(() => expect(rowAt(table, place)).not.toBeNull(), WAIT)
  return rowAt(table, place)!
}

async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

/** One element a row, in the list's order, which is the order Tab takes. */
async function expectEachRowOnceInOrder(table: HTMLElement): Promise<void> {
  const places = drawnPlaces(table)
  await expect(places).toEqual([...new Set(places)].sort((a, b) => a - b))
}

/** The topmost element at a point that paints an opaque background: what hides all under it. */
function coverAt(x: number, y: number): Element | undefined {
  return document
    .elementsFromPoint(x, y)
    .find((element) => getComputedStyle(element).backgroundColor.startsWith('rgb('))
}

/** The header over the rows, its name cell over them and over the scrolled headers. */
async function expectHeaderStays(table: HTMLElement): Promise<void> {
  const corner = within(table).getAllByRole('columnheader')[0]!
  const { left, top } = box(table)
  await expect([box(corner).left, box(corner).top]).toEqual([left, top])
  await expect(coverAt(left + 2, top + 2)).toBe(corner)
}

/** Resolves in the next frame before its paint, after the table's observers: they are older. */
function beforePaint(): Promise<void> {
  return new Promise((resolve) => {
    const observer = new ResizeObserver(() => {
      observer.disconnect()
      resolve()
    })
    observer.observe(document.body)
  })
}

/** Every row the offset calls for is drawn, at its place under the header. */
function expectViewFilled(table: HTMLElement, rowHeight: number): void {
  const { scrollTop } = table
  const first = Math.floor(scrollTop / rowHeight)
  const count = Math.floor((table.clientHeight - HEADER) / rowHeight)
  expect(count).toBeGreaterThan(5)
  const misplaced = Array.from({ length: count }, (_, index) => first + index).flatMap((place) => {
    const row = rowAt(table, place)
    if (row === null) return [`row ${place} isn't drawn`]
    const off = box(row).top - box(table).top - (HEADER + place * rowHeight - scrollTop)
    return Math.abs(off) > 1 ? [`row ${place} is ${off} px off`] : []
  })
  expect(misplaced).toEqual([])
}

/** Hides the table as the web stack hides a covered screen; returns the undo. */
function cover(table: HTMLElement): () => void {
  const wrapper = table.parentElement!
  wrapper.style.display = 'none'
  return () => {
    wrapper.style.display = ''
  }
}

/** The first frame back shows the rows of the table's offset, and so does the table at rest. */
async function expectWholeOnReturn(table: HTMLElement, rowHeight: number): Promise<void> {
  await beforePaint()
  expectViewFilled(table, rowHeight)
  // Longer than the virtualizer waits to call a scroll ended.
  await frames(15)
  expectViewFilled(table, rowHeight)
}

/** Every background painted from an element up to the story's frame, nearest first. */
function surfacesFrom(element: Element): string[] {
  const frame = screen.getByTestId(FRAME)
  const painted: string[] = []
  for (let at: Element | null = element; at !== null && frame.contains(at); at = at.parentElement) {
    const { backgroundColor } = getComputedStyle(at)
    if (backgroundColor !== 'rgba(0, 0, 0, 0)') painted.push(backgroundColor)
  }
  return painted
}

async function expectNameStaysSideways(): Promise<void> {
  const table = await findTable()
  const row = await findRow(table, 0)
  const name = nameCellOf(row)
  const aside = [FUNNEL, CHIPS].map((id) => screen.getByTestId(id))
  const before = { name: box(name).left, aside: aside.map((element) => box(element).left) }

  table.scrollLeft = table.scrollWidth
  await frames(2)
  await expect(table.scrollLeft).toBeGreaterThan(300)
  await expect(table.scrollLeft + table.clientWidth).toBeCloseTo(table.scrollWidth, 0)

  await expect(box(name).left).toBe(before.name)
  await expect(aside.map((element) => box(element).left)).toEqual(before.aside)
  const [x, y] = [box(name).left + box(name).width / 2, box(name).top + box(name).height / 2]
  await expect(name.contains(document.elementFromPoint(x, y))).toBe(true)
  await expect(coverAt(x, y)).toBe(name)

  const headers = within(table).getAllByRole('columnheader')
  const cells = [name, ...within(row).getAllByRole('cell')]
  await expect(headers).toHaveLength(16)
  await expect(cells).toHaveLength(16)
  for (const [index, header] of headers.entries()) {
    await expect(box(header).left).toBeCloseTo(box(cells[index]!).left, 0)
    await expect(box(header).width).toBeCloseTo(box(cells[index]!).width, 0)
  }
}

/** A small window at the top, the middle and the end, each row numbered by its place in the list. */
async function expectWindowOfRows(): Promise<void> {
  const table = await findTable()
  const rowHeight = box(await findRow(table, 0)).height
  await expect(drawnRows()).toBeLessThan(100)

  table.scrollTop = 625 * rowHeight
  await expect(nameCellOf(await findRow(table, 625))).toHaveTextContent('Row 625')
  await expectHeaderStays(table)
  await expect(drawnRows()).toBeLessThan(100)

  table.scrollTop = table.scrollHeight
  await expect(nameCellOf(await findRow(table, 1249))).toHaveTextContent('Row 1249')
  await expectHeaderStays(table)
  await expect(drawnRows()).toBeLessThan(100)
  await expect(rowAt(table, 625)).toBeNull()
}

export const Phone: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const row = await findRow(await findTable(), 0)
    // touch.md: the phone's tap floor.
    await expect(box(row).height).toBe(44)
    await expectNameStaysSideways()
    await expectWindowOfRows()
  },
}

export const Tablet: Story = {
  globals: TABLET,
  play: async () => {
    await waitForTier('tablet', WAIT)
    await expectNameStaysSideways()
    await expectWindowOfRows()
  },
}

export const Desktop: Story = {
  globals: DESKTOP,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectNameStaysSideways()
    await expectWindowOfRows()
  },
}

/** By its container, not the tier: name, result and score fit before any scroll. */
export const NarrowContainerOnATablet: Story = {
  globals: TABLET,
  render: (args) => (
    <Frame width={345}>
      <DemoTable {...args} />
    </Frame>
  ),
  play: async () => {
    await waitForTier('tablet', WAIT)
    const table = await findTable()
    const row = await findRow(table, 0)
    const [result, score, third] = within(row).getAllByRole('cell')
    await expect(box(nameCellOf(row)).width).toBe(147)
    await expect(box(result!).left).toBeCloseTo(box(nameCellOf(row)).right, 0)
    await expect(box(score!).right).toBeLessThanOrEqual(box(table).left + table.clientWidth + 0.5)
    await expect(box(third!).left).toBeGreaterThanOrEqual(box(table).left + table.clientWidth - 0.5)
    await expect(box(row).height).toBe(44)
  },
}

export const RolesAndKeyboard: Story = {
  globals: DESKTOP,
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const table = await findTable()
    const row = await findRow(table, 0)
    await expect(table).toHaveAttribute('aria-rowcount', '1251')
    const headers = within(table).getAllByRole('columnheader')
    await expect(headers.map((header) => header.textContent)).toEqual([
      'Name',
      'Result',
      'Score',
      ...Array.from({ length: 13 }, (_, index) => `C${index + 1}`),
    ])
    await expect(headers[0]!.closest('[role="row"]')).toHaveAttribute('aria-rowindex', '1')
    await expect(row.closest('[role="rowgroup"]')).not.toBeNull()
    await expect(getComputedStyle(table).scrollPaddingTop).toBe('28px')

    const button = within(row).getByRole('button', { name: 'Row 0, place 1' })
    await userEvent.tab()
    await expect(document.activeElement).toBe(button)
    await userEvent.keyboard('{Enter}')
    await expect(args.onRowPress).toHaveBeenCalledTimes(1)
    await expect(args.onRowPress).toHaveBeenLastCalledWith(ROWS[0])

    const third = await findRow(table, 3)
    await userEvent.click(within(third).getAllByRole('cell')[4]!)
    await expect(args.onRowPress).toHaveBeenCalledTimes(2)
    await expect(args.onRowPress).toHaveBeenLastCalledWith(ROWS[3])
  },
}

export const FocusedRowStaysMounted: Story = {
  globals: DESKTOP,
  play: async () => {
    const table = await findTable()
    const button = within(await findRow(table, 0)).getByRole('button')
    button.focus()
    // Scrolled a little: rows drawn anew, the focused one still among them.
    const further = drawnPlaces(table).at(-1)! + 5
    await expect(rowAt(table, further)).toBeNull()
    table.scrollTop = 5 * 28
    await findRow(table, further)
    await expectEachRowOnceInOrder(table)

    table.scrollTop = table.scrollHeight
    await findRow(table, 1249)
    await expect(document.activeElement).toBe(button)
    await expect(rowAt(table, 0)).not.toBeNull()
    await expect(rowAt(table, 60)).toBeNull()
    await expectEachRowOnceInOrder(table)
  },
}

export const OpenRowStaysMounted: Story = {
  globals: DESKTOP,
  args: { openRowKey: 'row-3' },
  play: async () => {
    const table = await findTable()
    await findRow(table, 3)
    table.scrollTop = table.scrollHeight
    await findRow(table, 1249)
    await expect(rowAt(table, 3)).not.toBeNull()
    await expect(rowAt(table, 4)).toBeNull()
  },
}

function ControlledTable() {
  const handle = useRef<ScoreTableHandle>(null)
  const [halved, setHalved] = useState(false)
  return (
    <Frame>
      <View className="flex-row gap-2">
        <Button size="sm" onPress={() => setHalved(!halved)}>
          <Text>{HALVE}</Text>
        </Button>
        <Button size="sm" onPress={() => handle.current?.focusRow('row-600')}>
          <Text>{RETURN}</Text>
        </Button>
      </View>
      <DemoTable ref={handle} rows={halved ? EVEN_ROWS : ROWS} resetKey={halved ? 'even' : 'all'} />
    </Frame>
  )
}

/** The handle brings a row back into view, under the header, with the focus on its button. */
export const FocusesARowByKey: Story = {
  globals: DESKTOP,
  render: () => <ControlledTable />,
  play: async () => {
    const table = await findTable()
    await findRow(table, 0)
    await expect(rowAt(table, 600)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: RETURN }))
    const row = await findRow(table, 600)
    await waitFor(() => expect(document.activeElement).toBe(within(row).getByRole('button')), WAIT)
    const header = within(table).getAllByRole('columnheader')[0]!
    await expectHeaderStays(table)
    await expect(box(row).top).toBeGreaterThanOrEqual(box(header).bottom - 1)
    await expect(box(row).bottom).toBeLessThanOrEqual(box(table).bottom + 1)

    // Scrolled past, it comes back from under the header.
    table.scrollTop += 5 * box(row).height + table.clientHeight
    await findRow(table, 610)
    await userEvent.click(screen.getByRole('button', { name: RETURN }))
    await waitFor(
      () => expect(box(rowAt(table, 600)!).top).toBeGreaterThanOrEqual(box(header).bottom - 1),
      WAIT,
    )
  },
}

export const ResetReturnsToTheTop: Story = {
  globals: DESKTOP,
  render: () => <ControlledTable />,
  play: async () => {
    const table = await findTable()
    await findRow(table, 0)
    table.scrollTop = 14000
    table.scrollLeft = 200
    await findRow(table, 500)
    await userEvent.click(screen.getByRole('button', { name: HALVE }))
    await expect(nameCellOf(await findRow(table, 1))).toHaveTextContent('Row 2')
    await expect(table.scrollTop).toBe(0)
    await expect(table.scrollLeft).toBe(200)
    await expect(table).toHaveAttribute('aria-rowcount', '626')
  },
}

/** Covered during a smooth scroll, which moves once more: its event reads 0 from a hidden table. */
export const CoveredMidScrollComesBackWhole: Story = {
  globals: DESKTOP,
  play: async () => {
    const table = await findTable()
    await findRow(table, 0)
    for (let round = 0; round < 2; round += 1) {
      const from = table.scrollTop
      table.scrollTo({ top: from + 10000, behavior: 'smooth' })
      await waitFor(() => expect(table.scrollTop).toBeGreaterThan(from + 1000), WAIT)
      const uncover = cover(table)
      await frames(15)
      uncover()
      await expect(table.scrollTop).toBeGreaterThan(from)
      await expectWholeOnReturn(table, 28)
    }
  },
}

/** A jump further than the table mounts ahead, back before the scroll counts as ended and after. */
export const JumpCoveredBeforeItsEventComesBackWhole: Story = {
  globals: DESKTOP,
  play: async () => {
    const table = await findTable()
    await findRow(table, 0)
    for (const [offset, covered] of [
      [5000, 3],
      [14000, 30],
    ] as const) {
      const mounted = Array.from(table.querySelectorAll('[data-index]'))
      table.scrollTop = offset
      const uncover = cover(table)
      await frames(covered)
      // A hidden table keeps the rows it had.
      await expect(mounted.filter((row) => !row.isConnected)).toHaveLength(0)
      uncover()
      await expectWholeOnReturn(table, 28)
      await expect(table.scrollTop).toBe(offset)
    }
  },
}

/** A hidden scroller takes no offset, and gets its old one back: the reset waits for the return. */
export const ResetWhileCoveredReturnsToTheTop: Story = {
  globals: DESKTOP,
  render: () => <ControlledTable />,
  play: async () => {
    const table = await findTable()
    await findRow(table, 0)
    table.scrollTop = 14000
    table.scrollLeft = 200
    await findRow(table, 500)
    const uncover = cover(table)
    await frames(3)
    await userEvent.click(screen.getByRole('button', { name: HALVE }))
    await waitFor(() => expect(table).toHaveAttribute('aria-rowcount', '626'), WAIT)
    uncover()
    await expectWholeOnReturn(table, 28)
    await expect([table.scrollTop, table.scrollLeft]).toEqual([0, 200])
    await expect(nameCellOf(rowAt(table, 1)!)).toHaveTextContent('Row 2')

    // Paid once: a later cover leaves the place alone.
    table.scrollTop = 2800
    await findRow(table, 110)
    const uncoverAgain = cover(table)
    await frames(3)
    uncoverAgain()
    await expectWholeOnReturn(table, 28)
    await expect(table.scrollTop).toBe(2800)
  },
}

/** Rows, header and name cell on the hub's own surface, with no other one between. */
async function expectSurface(base: string): Promise<void> {
  const table = await findTable()
  const row = await findRow(table, 1)
  const name = nameCellOf(row)
  await waitFor(() => expect(getComputedStyle(name).backgroundColor).toBe(base), WAIT)
  const headerRow = within(table).getAllByRole('columnheader')[0]!.closest('[role="row"]')!
  for (const element of [row, headerRow, name, within(row).getAllByRole('cell')[0]!]) {
    await expect([...new Set(surfacesFrom(element))]).toEqual([base])
  }
  await expect(getComputedStyle(row).backgroundColor).toBe(base)
  await expect(getComputedStyle(headerRow).backgroundColor).toBe(base)
}

export const SurfaceLight: Story = {
  globals: { ...DESKTOP, theme: 'default-light' },
  play: () => expectSurface('rgb(253, 253, 253)'),
}

export const SurfaceDark: Story = {
  globals: { ...DESKTOP, theme: 'default-dark' },
  play: () => expectSurface('rgb(14, 15, 16)'),
}

/** A name of 1,200 characters and an empty one: each on one line, no row taller than another. */
export const LongAndEmptyNames: Story = {
  globals: PHONE,
  args: {
    rows: [
      { id: 'long', name: LONG_NAME, place: 0 },
      { id: 'empty', name: '', place: 1 },
      { id: 'plain', name: 'Vael', place: 2 },
    ],
  },
  play: async () => {
    await expect(LONG_NAME).toHaveLength(1200)
    const table = await findTable()
    const rows = [await findRow(table, 0), await findRow(table, 1), await findRow(table, 2)]
    await expect(rows.map((row) => box(row).height)).toEqual([44, 44, 44])
    const [long, , plain] = rows.map((row) => within(row).getByRole('button').firstElementChild!)
    await expect(box(long!).height).toBe(box(plain!).height)
    await expect(long!.scrollWidth).toBeGreaterThan(long!.clientWidth)
    await expect(getComputedStyle(long!).textOverflow).toBe('ellipsis')
    const cells = within(rows[0]!).getAllByRole('cell')
    await expect(box(cells[0]!).left).toBeCloseTo(box(nameCellOf(rows[0]!)).right, 0)
  },
}

export const MutedRows: Story = {
  globals: { ...DESKTOP, theme: 'default-light' },
  args: { muted: ({ place }) => place === 1 },
  play: async () => {
    const table = await findTable()
    const ink = async (place: number) => {
      const row = await findRow(table, place)
      const texts = [
        within(row).getByRole('button').firstElementChild!,
        within(row).getAllByRole('cell')[1]!.firstElementChild!,
      ]
      return texts.map((text) => getComputedStyle(text).color)
    }
    await expect(await ink(0)).toEqual(['rgb(10, 10, 10)', 'rgb(10, 10, 10)'])
    await expect(await ink(1)).toEqual(['rgb(113, 113, 122)', 'rgb(113, 113, 122)'])
  },
}

function ResizedTable() {
  const [width, setWidth] = useState(0)
  return (
    <View testID={FRAME} className="items-start bg-bg-base">
      <View className="flex-row gap-2">
        {[0, 360, 600, 700].map((next) => (
          <Button key={next} size="sm" onPress={() => setWidth(next)}>
            <Text>{`Width ${next}`}</Text>
          </Button>
        ))}
      </View>
      <View style={{ height: 400, width }}>
        <DemoTable />
      </View>
    </View>
  )
}

/** Drawn once it has a width; laid out anew for another one, with its place kept. */
export const WidthArrivesLate: Story = {
  globals: DESKTOP,
  render: () => <ResizedTable />,
  play: async () => {
    const resize = (width: number) =>
      userEvent.click(screen.getByRole('button', { name: `Width ${width}` }))
    const table = await findTable()
    await frames(5)
    await expect(drawnRows()).toBe(0)

    await resize(360)
    await expect(box(nameCellOf(await findRow(table, 0))).width).toBe(162)
    table.scrollTop = 50 * 44
    table.scrollLeft = 120
    await findRow(table, 60)

    await resize(600)
    await waitFor(() => expect(box(nameCellOf(rowAt(table, 50)!)).width).toBe(280), WAIT)
    await expect([table.scrollTop, table.scrollLeft]).toEqual([2200, 120])

    // From 640 on the rows are lower: the one at the top stays there.
    await resize(700)
    await waitFor(() => expect(box(rowAt(table, 50)!).height).toBe(28), WAIT)
    await expect([table.scrollTop, table.scrollLeft]).toEqual([1400, 120])

    // Squeezed to no width, its height kept.
    await resize(0)
    await frames(5)
    await expect(rowAt(table, 50)).not.toBeNull()
    await resize(360)
    await waitFor(() => expect(box(rowAt(table, 50)!).height).toBe(44), WAIT)
    await expect([table.scrollTop, table.scrollLeft]).toEqual([2200, 120])
  },
}

/** A rotation under another screen: the row heights change with the first width heard on return. */
export const ResizedWhileCoveredKeepsThePlace: Story = {
  globals: DESKTOP,
  render: () => <ResizedTable />,
  play: async () => {
    const resize = (width: number) =>
      userEvent.click(screen.getByRole('button', { name: `Width ${width}` }))
    const table = await findTable()
    await resize(360)
    await findRow(table, 0)
    table.scrollLeft = 120
    // So far down that the lower rows end above it. Its event still due when the cover comes.
    table.scrollTop = 1100 * 44
    const uncover = cover(table)
    await frames(3)
    await resize(700)
    uncover()
    await expectWholeOnReturn(table, 28)
    await expect([table.scrollTop, table.scrollLeft]).toEqual([30800, 120])

    const uncoverAgain = cover(table)
    await resize(360)
    await frames(3)
    // Drawn all the while, where they were.
    await expect(rowAt(table, 1100)).not.toBeNull()
    uncoverAgain()
    await expectWholeOnReturn(table, 44)
    await expect([table.scrollTop, table.scrollLeft]).toEqual([48400, 120])
  },
}

export const Empty: Story = {
  globals: DESKTOP,
  args: { rows: [], empty: <Text>{EMPTY_LINE}</Text> },
  play: async () => {
    const table = await findTable()
    await waitFor(() => expect(within(table).getAllByRole('columnheader')).toHaveLength(16), WAIT)
    await expect(drawnRows()).toBe(1)
    await expect(table).toHaveAttribute('aria-rowcount', '1')
    const line = screen.getByText(EMPTY_LINE)
    await expect(table.contains(line)).toBe(false)
    await expect(box(line).top).toBeGreaterThanOrEqual(box(table).bottom - 1)
  },
}
