// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { CSSProperties, ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import { PROBE_VIEW_DEFAULTS, type ProbeView } from '@/lib/stores'

import { mutedRow } from './score-columns'
import type { ScoreRow } from './score-rows'
import type { ScoreTableProps } from './score-table-shared'
import { TypeSection, type TypeSectionData } from './type-section'
import { storedCaptureOf } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

type LayoutEvent = { nativeEvent: { layout: { height: number } } }
type BoxProps = {
  style?: CSSProperties
  onLayout?: (event: LayoutEvent) => void
  children?: ReactNode
}

const drawn = vi.hoisted(() => ({
  /** Every render of the score table, with its props. */
  table: vi.fn<(props: ScoreTableProps<ScoreRow>) => void>(),
  slack: '',
  layouts: new WeakMap<Element, (event: LayoutEvent) => void>(),
}))

// The chrome ships JSX or Flow the unit bundler can't load, and what is under test is which parts
// draw again.
vi.mock('react-native', async (importOriginal) => {
  const Box = ({ style, onLayout, children }: BoxProps) => (
    <div
      style={{ minHeight: style?.minHeight }}
      ref={(element) => {
        if (element !== null && onLayout !== undefined) drawn.layouts.set(element, onLayout)
      }}
    >
      {children}
    </div>
  )
  return {
    ...(await importOriginal<object>()),
    PixelRatio: { getFontScale: () => 1 },
    View: Box,
    ScrollView: Box,
  }
})
vi.mock('@/components/ui/chip', () => ({
  Chip: ({ children }: { children: string }) => <button>{children}</button>,
}))
vi.mock('@/components/ui/empty-state', () => ({
  EmptyState: ({ title }: { title: string }) => <p>{title}</p>,
}))
vi.mock('@/components/ui/android-label-slack', () => ({
  get LABEL_SLACK() {
    return drawn.slack
  },
}))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
vi.mock('../../row-disclosure', () => ({ useRowSheet: (open: boolean) => ({ open }) }))
vi.mock('./funnel-line', () => ({ FunnelLine: () => <p>funnel</p> }))
vi.mock('./keyword-matches-block', () => ({ KeywordMatchesBlock: () => <p>matches</p> }))
vi.mock('./row-sheet', () => ({
  RowSheet: ({ onClose }: { onClose: () => void }) => (
    <button onClick={onClose}>close the Sheet</button>
  ),
}))
vi.mock('./score-cells', () => ({ nameColumn: () => ({}), scoreColumns: () => [] }))
vi.mock('./score-table', () => ({
  ScoreTable: (props: ScoreTableProps<ScoreRow>) => {
    drawn.table(props)
    return props.rows.length === 0 ? props.empty : <p>table</p>
  },
}))

const capture = storedCaptureOf(CAPTURES.keyword())
const VIEW: ProbeView = { ...PROBE_VIEW_DEFAULTS, section: 'entities' }
const ignore = () => {}
const boxOf = (text: string) => screen.getByText(text).parentElement!

function land(box: Element, height: number): void {
  const onLayout = drawn.layouts.get(box)
  if (onLayout === undefined) throw new Error('Nothing measures it')
  act(() => onLayout({ nativeEvent: { layout: { height } } }))
}

beforeEach(() => {
  drawn.table.mockClear()
  drawn.slack = ''
})
afterEach(cleanup)

// A render of the table draws up to sixteen texts for each of its rows.
it('gives the table its room without drawing it again as each height lands', () => {
  const section = (view: ProbeView) => (
    <TypeSection capture={capture} type="entities" view={view} onViewChange={ignore} />
  )
  const { container, rerender } = render(section(VIEW))
  const table = boxOf('table')
  expect(table.style.minHeight).toBe('116px')
  expect(drawn.table).toHaveBeenCalledTimes(1)

  land(container.firstElementChild!, 283)
  land(boxOf('funnel'), 52)
  land(boxOf('matches'), 46)
  land(boxOf('All'), 36)
  // 283, less the three below it and four gaps of 12.
  expect(table.style.minHeight).toBe('101px')
  land(container.firstElementChild!, 259)
  expect(table.style.minHeight).toBe('77px')
  expect(drawn.table).toHaveBeenCalledTimes(1)

  // Another filter does draw it.
  rerender(section({ ...VIEW, rowFilter: 'seated' }))
  expect(drawn.table).toHaveBeenCalledTimes(2)
})

const lastProps = () => drawn.table.mock.lastCall![0]

// The table's rows are memoized on these: a new one draws every mounted row again.
it('hands the table the same columns until what they are built from changes', () => {
  const section = (view: ProbeView, data?: TypeSectionData) => (
    <TypeSection capture={capture} type="entities" view={view} onViewChange={ignore} data={data} />
  )
  const { payload } = capture
  const handed: TypeSectionData = {
    rows: payload.pools.entities.map((captured) => ({ captured })),
    funnel: payload.funnels.entities,
    ranker: payload.params.ranker,
  }
  const { rerender } = render(section(VIEW, handed))
  const first = lastProps()
  const expectKept = () => {
    const { name, columns, rowLabel, rows, rowKey } = lastProps()
    expect(columns).toBe(first.columns)
    expect(name).toBe(first.name)
    expect(rowLabel).toBe(first.rowLabel)
    expect(rows).toBe(first.rows)
    expect(rowKey).toBe(first.rowKey)
  }

  act(() => first.onRowPress(first.rows[0]!))
  expect(lastProps().openRowKey).toBe(first.rowKey(first.rows[0]!))
  expectKept()
  fireEvent.click(screen.getByText('close the Sheet'))
  expect(lastProps().openRowKey).toBeNull()
  expectKept()
  rerender(section({ ...VIEW, expanded: ['keyword:entities'] }, handed))
  expectKept()

  rerender(section(VIEW, { ...handed, ranker: { ...handed.ranker, chapterBoost: 1.75 } }))
  const edited = lastProps()
  expect(edited.columns).not.toBe(first.columns)
  expect(edited.name).not.toBe(first.name)
  expect(edited.rowLabel).not.toBe(first.rowLabel)

  // A new `resetKey` scrolls the rows back to the top, which a new result must not do.
  const ranker = { ...handed.ranker, minScoreThreshold: 0.9 }
  rerender(section(VIEW, { ...handed, rows: handed.rows.slice(1), ranker }))
  expect(lastProps().resetKey).toBe(first.resetKey)
})

it('hands a compared table its tones, and keeps its columns through a press', () => {
  const { payload } = capture
  const handed: TypeSectionData = {
    rows: payload.pools.entities.map((captured) => ({ captured })),
    funnel: payload.funnels.entities,
    ranker: payload.params.ranker,
  }
  const section = (compare?: { change: (row: ScoreRow) => 'dropped' | null }) => (
    <TypeSection
      capture={capture}
      type="entities"
      view={VIEW}
      onViewChange={ignore}
      data={handed}
      compare={compare}
    />
  )
  // Not seated, so inspect mutes it: the tone has to win.
  const marked = handed.rows.find(mutedRow)!
  const other = handed.rows.find((row) => row !== marked)!
  const compare = { change: (row: ScoreRow) => (row === marked ? ('dropped' as const) : null) }

  const { rerender } = render(section(compare))
  const first = lastProps()
  expect(first.tallRows).toBe(true)
  expect([first.tone?.(marked), first.tone?.(other)]).toEqual(['danger', null])
  expect(mutedRow(marked)).toBe(true)
  expect(first.muted?.(marked)).toBe(false)

  act(() => first.onRowPress(marked))
  expect(lastProps().openRowKey).toBe(first.rowKey(marked))
  expect(lastProps().columns).toBe(first.columns)
  expect(lastProps().rowLabel).toBe(first.rowLabel)

  rerender(section({ change: () => null }))
  expect(lastProps().columns).not.toBe(first.columns)
  expect(lastProps().rowLabel).not.toBe(first.rowLabel)

  rerender(section())
  expect(lastProps().tallRows).toBe(false)
  expect(lastProps().tone?.(marked) ?? null).toBeNull()
  expect(lastProps().muted?.(marked)).toBe(true)
})

it('says of an empty pool that there was nothing to rank, in a comparison too', () => {
  render(
    <TypeSection
      capture={storedCaptureOf(CAPTURES.firstTurn())}
      type="lore"
      view={{ ...VIEW, section: 'lore' }}
      onViewChange={ignore}
      compare={{ change: () => null }}
    />,
  )
  expect(screen.getByText('There was nothing to rank.')).toBeDefined()
})

it('ends each content-sized text in the slack Android needs', () => {
  drawn.slack = '~'
  const show = (payload: ProbeCapturePayload, over?: Partial<ProbeView>) => {
    cleanup()
    const view: ProbeView = { ...VIEW, section: 'lore', ...over }
    const stored = storedCaptureOf(payload)
    render(<TypeSection capture={stored} type="lore" view={view} onViewChange={ignore} />)
  }
  show(CAPTURES.light(), { rowFilter: 'revived' })
  for (const text of ['All~', 'Seated~', 'Dropped~', 'Revived~', 'No rows match this filter.~']) {
    expect(screen.getByText(text)).toBeDefined()
  }
  show(CAPTURES.firstTurn())
  expect(screen.getByText('There was nothing to rank.~')).toBeDefined()
  show(CAPTURES.failedAt('knn'))
  expect(
    screen.getByText('Nothing was ranked for this type: retrieval failed first.~'),
  ).toBeDefined()
})
