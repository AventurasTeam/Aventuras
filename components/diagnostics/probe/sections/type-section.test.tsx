// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import type { CSSProperties, ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { PROBE_VIEW_DEFAULTS, type ProbeView } from '@/lib/stores'

import { TypeSection } from './type-section'
import { storedCaptureOf } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

type LayoutEvent = { nativeEvent: { layout: { height: number } } }
type BoxProps = {
  style?: CSSProperties
  onLayout?: (event: LayoutEvent) => void
  children?: ReactNode
}

const drawn = vi.hoisted(() => ({
  /** Every render of the score table. */
  table: vi.fn(),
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
vi.mock('@/components/ui/empty-state', () => ({ EmptyState: () => null }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
vi.mock('../../row-disclosure', () => ({ useRowSheet: (open: boolean) => ({ open }) }))
vi.mock('./funnel-line', () => ({ FunnelLine: () => <p>funnel</p> }))
vi.mock('./keyword-matches-block', () => ({ KeywordMatchesBlock: () => <p>matches</p> }))
vi.mock('./row-sheet', () => ({ RowSheet: () => null }))
vi.mock('./score-cells', () => ({ nameColumn: () => ({}), scoreColumns: () => [] }))
vi.mock('./score-table', () => ({
  ScoreTable: () => {
    drawn.table()
    return <p>table</p>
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
