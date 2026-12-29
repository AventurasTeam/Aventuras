import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'

import { ScoreTable } from './score-table'
import type { RowTone, ScoreColumn, ScoreTableProps } from './score-table-shared'
import { box } from '../../stories/row-frame'
import { WAIT } from '../../stories/tab-plays'

const TABLE = 'Compared scores'
// Default Light's.
const SURFACE = 'rgb(253, 253, 253)'
const PRIMARY = 'rgb(10, 10, 10)'
const MUTED = 'rgb(113, 113, 122)'

type DemoRow = { id: string; name: string; tone: RowTone | null }

const TONED: readonly DemoRow[] = [
  { id: 'new', name: 'Maren', tone: 'success' },
  { id: 'moved', name: 'Odo', tone: 'warning' },
  { id: 'gone', name: 'Maelis', tone: 'danger' },
]
const ROWS: readonly DemoRow[] = [...TONED, { id: 'same', name: 'Vael', tone: null }]

const COLUMNS = Array.from(
  { length: 12 },
  (_, index): ScoreColumn<DemoRow> => ({
    id: `c${index}`,
    header: `C${index}`,
    width: 90,
    align: 'end',
    cell: ({ name }) => `${name} ${index}`,
  }),
)

function DemoTable(props: Partial<ScoreTableProps<DemoRow>>) {
  return (
    <ScoreTable
      label={TABLE}
      rows={ROWS}
      rowKey={(row) => row.id}
      name={{ header: 'Name', cell: (row) => row.name }}
      columns={COLUMNS}
      rowLabel={(row) => row.name}
      onRowPress={() => {}}
      tone={(row) => row.tone}
      {...props}
    />
  )
}

function Frame({
  width,
  height = 240,
  children,
}: {
  width: number
  height?: number
  children: ReactNode
}) {
  return (
    <View className="bg-bg-base" style={{ height, width }}>
      {children}
    </View>
  )
}

const meta: Meta<typeof DemoTable> = {
  title: 'Compounds/Diagnostics/Probe/ScoreTableTone',
  component: DemoTable,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' }, theme: 'default-light' },
  // Narrower than its columns, so they scroll under the name.
  render: (args) => (
    <Frame width={480}>
      <DemoTable {...args} />
    </Frame>
  ),
}

export default meta
type Story = StoryObj<typeof DemoTable>

/** The table with every row drawn, in the story's own theme: the theme lands in an effect. */
async function findTable(name = TABLE): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name }, WAIT)
  await waitFor(() => {
    expect(within(table).queryAllByRole('rowheader')).toHaveLength(ROWS.length)
    expect(getComputedStyle(table).backgroundColor).toBe(SURFACE)
  }, WAIT)
  return table
}

const rowNamed = (table: HTMLElement, name: string) =>
  within(table).getByRole('button', { name }).closest<HTMLElement>('[role="row"]')!
const nameCellOf = (row: HTMLElement) => within(row).getByRole('rowheader')

function centreOf(element: Element): [number, number] {
  const { left, top, width, height } = box(element)
  return [left + width / 2, top + height / 2]
}

/** The topmost element at a point that paints an opaque background: what hides all under it. */
const coverAt = (x: number, y: number) =>
  document
    .elementsFromPoint(x, y)
    .find((element) => getComputedStyle(element).backgroundColor.startsWith('rgb('))

const toneLayersIn = (row: HTMLElement) =>
  Array.from(row.querySelectorAll<HTMLElement>('[aria-hidden]')).filter(
    (layer) => getComputedStyle(layer).opacity === '0.12',
  )

/** Scrolled to the end, the name cell still hides the cells under it, on the table's own surface. */
export const ScrolledCellsStayBehindATintedName: Story = {
  play: async () => {
    const table = await findTable()
    table.scrollLeft = table.scrollWidth
    await expect(table.scrollLeft).toBeGreaterThan(300)
    for (const { name } of TONED) {
      const cell = nameCellOf(rowNamed(table, name))
      await waitFor(() => expect(box(cell).left).toBeCloseTo(box(table).left, 0), WAIT)
      await expect(getComputedStyle(cell).backgroundColor).toBe(SURFACE)
      await expect(coverAt(...centreOf(cell))).toBe(cell)
      // The scrolled cells paint no surface, so only the point itself tells their text is under.
      await expect(cell.contains(document.elementFromPoint(...centreOf(cell)))).toBe(true)
    }
  },
}

/** One layer over the row and one over its name cell, both under every text. */
export const TheTintLiesUnderTheText: Story = {
  play: async () => {
    const table = await findTable()
    const fills = new Set<string>()
    for (const { name } of TONED) {
      const row = rowNamed(table, name)
      const nameCell = nameCellOf(row)
      const layers = toneLayersIn(row)
      await expect(layers).toHaveLength(2)
      const [over, onName] = layers as [HTMLElement, HTMLElement]
      await expect(over.parentElement).toBe(row)
      await expect(onName.parentElement).toBe(nameCell)
      await expect(box(over).width).toBeCloseTo(box(row).width, 0)
      // All of the cell but its right border.
      await expect(box(onName).width).toBeCloseTo(box(nameCell).width - 1, 0)
      // Before the press tint in its box, so the tint paints over the tone.
      for (const layer of layers) {
        const tint = layer.parentElement!.querySelector(':scope > [class*="bg-tint-press"]')!
        await expect(layer.compareDocumentPosition(tint)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      }
      const fill = getComputedStyle(over).backgroundColor
      await expect(getComputedStyle(onName).backgroundColor).toBe(fill)
      fills.add(fill)

      // Hit-testing skips a layer that takes no pointer, wherever it paints.
      for (const layer of layers) layer.style.pointerEvents = 'auto'
      const button = within(nameCell).getByRole('button')
      const cell = within(row).getAllByRole('cell')[0]!
      for (const drawn of [button, cell]) {
        await expect(drawn.contains(document.elementFromPoint(...centreOf(drawn)))).toBe(true)
      }
      for (const layer of layers) layer.style.pointerEvents = ''
    }
    await expect(fills.size).toBe(3)
    await expect(toneLayersIn(rowNamed(table, 'Vael'))).toEqual([])
  },
}

/** Muted text falls under 4.5:1 on a tint in most themes, so a tone outranks `muted`. */
export const ATonedRowIsNeverDimmed: Story = {
  args: { muted: () => true },
  play: async () => {
    const table = await findTable()
    const inksOf = (name: string) => {
      const row = rowNamed(table, name)
      const texts = [
        within(row).getByRole('button').firstElementChild!,
        within(row).getAllByRole('cell')[0]!.firstElementChild!,
      ]
      return texts.map((text) => getComputedStyle(text).color)
    }
    for (const { name } of TONED) await expect(inksOf(name)).toEqual([PRIMARY, PRIMARY])
    await expect(inksOf('Vael')).toEqual([MUTED, MUTED])
  },
}

const TALL = 'Tall rows'

/** A container wide enough for the low rows still gives the tall ones; the header row never grows. */
export const TallRowsInAWideTable: Story = {
  render: () => (
    <View>
      <TierMark />
      <Frame width={1000}>
        <DemoTable />
      </Frame>
      <Frame width={1000}>
        <DemoTable label={TALL} tallRows />
      </Frame>
    </View>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const heightsIn = async (name: string) => {
      const [header, ...rows] = within(await findTable(name)).getAllByRole('row')
      return { header: box(header!).height, rows: rows.map((row) => box(row).height) }
    }
    await expect(await heightsIn(TABLE)).toEqual({ header: 28, rows: [28, 28, 28, 28] })
    await expect(await heightsIn(TALL)).toEqual({ header: 28, rows: [44, 44, 44, 44] })
  },
}

const MANY: readonly DemoRow[] = Array.from({ length: 1250 }, (_, place) => ({
  id: `row-${place}`,
  name: `Row ${place}`,
  tone: null,
}))
const keyOf = (row: DemoRow) => row.id
const SWITCH = 'Switch the row height'
const RESTART = 'Switch the row height and restart'

/** The rows and `rowKey` keep their identity, so nothing but the table asks for new row sizes. */
function SwitchedTable() {
  const [tallRows, setTallRows] = useState(true)
  const [restarts, setRestarts] = useState(0)
  const toggle = () => setTallRows((tall) => !tall)
  return (
    <View>
      <Button size="sm" onPress={toggle}>
        <Text>{SWITCH}</Text>
      </Button>
      <Button
        size="sm"
        onPress={() => {
          toggle()
          setRestarts((count) => count + 1)
        }}
      >
        <Text>{RESTART}</Text>
      </Button>
      <Frame width={1000} height={480}>
        <DemoTable rows={MANY} rowKey={keyOf} tallRows={tallRows} resetKey={String(restarts)} />
      </Frame>
    </View>
  )
}

const rowAt = (table: HTMLElement, place: number) =>
  table.querySelector<HTMLElement>(`[role="row"][aria-rowindex="${place + 2}"]`)

async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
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

/** Hides the table as the web stack hides a covered screen; returns the undo. */
function cover(table: HTMLElement): () => void {
  const wrapper = table.parentElement!
  wrapper.style.display = 'none'
  return () => {
    wrapper.style.display = ''
  }
}

/** The places the offset calls for whose row isn't drawn there, under the header. */
function misplaced(table: HTMLElement, rowHeight: number): number[] {
  const { scrollTop } = table
  const first = Math.floor(scrollTop / rowHeight)
  const count = Math.floor((table.clientHeight - 28) / rowHeight)
  expect(count).toBeGreaterThan(5)
  return Array.from({ length: count }, (_, index) => first + index).filter((place) => {
    const row = rowAt(table, place)
    if (row === null) return true
    const top = box(table).top + 28 + place * rowHeight - scrollTop
    return Math.abs(box(row).top - top) > 1
  })
}

/** The offset, and every row of it in place, in the first frame back and at rest. */
async function expectPlace(table: HTMLElement, offset: number, rowHeight: number): Promise<void> {
  await beforePaint()
  await expect([table.scrollTop, misplaced(table, rowHeight)]).toEqual([offset, []])
  // Longer than the virtualizer waits to call a scroll ended.
  await frames(15)
  await expect([table.scrollTop, misplaced(table, rowHeight)]).toEqual([offset, []])
}

/** The tall table with row 100 at its top. */
async function atRow100(): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: TABLE }, WAIT)
  await waitFor(() => expect(rowAt(table, 0)).not.toBeNull(), WAIT)
  table.scrollTop = 100 * 44
  await waitFor(() => expect(rowAt(table, 100)).not.toBeNull(), WAIT)
  return table
}

/** Covers the table, presses the named buttons while it is hidden, and returns the undo. */
async function pressCovered(table: HTMLElement, ...names: string[]): Promise<() => void> {
  const uncover = cover(table)
  await frames(3)
  for (const name of names) {
    await userEvent.click(screen.getByRole('button', { name }))
    await frames(3)
  }
  return uncover
}

export const RowHeightSwitchedWhileCoveredKeepsThePlace: Story = {
  render: () => <SwitchedTable />,
  play: async () => {
    const table = await atRow100()
    ;(await pressCovered(table, SWITCH))()
    await expectPlace(table, 100 * 28, 28)
    ;(await pressCovered(table, SWITCH))()
    await expectPlace(table, 100 * 44, 44)
    // Twice under one cover: the second change starts from the place the first one left owed.
    ;(await pressCovered(table, SWITCH, SWITCH))()
    await expectPlace(table, 100 * 44, 44)
  },
}

export const RestartedWhileCoveredDrawsTheNewHeight: Story = {
  render: () => <SwitchedTable />,
  play: async () => {
    const table = await atRow100()
    ;(await pressCovered(table, RESTART))()
    await expectPlace(table, 0, 28)
    // Far down, where sizes left at 44 would draw none of the rows in view.
    table.scrollTop = 600 * 28
    await frames(15)
    await expectPlace(table, 600 * 28, 28)
  },
}

/** A change in the commit that uncovers the table comes before the observers hear of the return. */
export const SwitchedAsTheTableReturnsKeepsThePlace: Story = {
  render: () => <SwitchedTable />,
  play: async () => {
    const table = await atRow100()
    const uncover = await pressCovered(table, SWITCH)
    const button = screen.getByRole('button', { name: SWITCH })
    uncover()
    button.click()
    await expectPlace(table, 100 * 44, 44)
  },
}
