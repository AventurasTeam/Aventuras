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

async function findRow(table: HTMLElement, place: number): Promise<HTMLElement> {
  await waitFor(() => expect(rowAt(table, place)).not.toBeNull(), WAIT)
  return rowAt(table, place)!
}

async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

/** The topmost element at a point that paints an opaque background: what hides all under it. */
function coverAt(x: number, y: number): Element | undefined {
  return document
    .elementsFromPoint(x, y)
    .find((element) => getComputedStyle(element).backgroundColor.startsWith('rgb('))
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
  await expect(drawnRows()).toBeLessThan(100)

  table.scrollTop = table.scrollHeight
  await expect(nameCellOf(await findRow(table, 1249))).toHaveTextContent('Row 1249')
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
    table.scrollTop = table.scrollHeight
    await findRow(table, 1249)
    await expect(document.activeElement).toBe(button)
    await expect(rowAt(table, 0)).not.toBeNull()
    await expect(rowAt(table, 60)).toBeNull()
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

    // As a covered screen lays it out.
    await resize(0)
    await frames(5)
    await expect(rowAt(table, 50)).not.toBeNull()
    await resize(360)
    await waitFor(() => expect(box(rowAt(table, 50)!).height).toBe(44), WAIT)
    await expect([table.scrollTop, table.scrollLeft]).toEqual([2200, 120])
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
