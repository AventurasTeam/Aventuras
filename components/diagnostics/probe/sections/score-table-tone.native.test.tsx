// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useImperativeHandle, type ReactElement, type ReactNode, type Ref } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
  TONE_LAYER_CLASS,
  type RowTone,
  type ScoreColumn,
  type ScoreTableProps,
} from './score-table-shared'
import { ScoreTable } from './score-table.native'

type DemoRow = { id: string; name: string; tone: RowTone | null }
type LayoutEvent = { nativeEvent: { layout: { width: number; height: number } } }

const native = vi.hoisted(() => ({
  fontScale: 1,
  onLayout: undefined as ((event: LayoutEvent) => void) | undefined,
}))

vi.mock('react-native', async (importOriginal) => {
  type BoxProps = {
    testID?: string
    className?: string
    style?: unknown
    onLayout?: (event: LayoutEvent) => void
    children?: ReactNode
  }
  const Box = ({ testID, className, style, onLayout, children }: BoxProps) => {
    if (testID !== undefined) native.onLayout = onLayout
    return (
      <div className={className} data-height={(style as { height?: number } | undefined)?.height}>
        {children}
      </div>
    )
  }
  type ListProps = {
    ref?: Ref<unknown>
    data: readonly DemoRow[]
    renderItem: (info: { item: DemoRow }) => ReactElement
  }
  return {
    ...(await importOriginal<object>()),
    PixelRatio: { getFontScale: () => native.fontScale },
    View: Box,
    Pressable: Box,
    ScrollView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    FlatList: ({ ref, data, renderItem }: ListProps) => {
      useImperativeHandle(ref, () => ({ scrollToOffset: () => {} }))
      return data.map((item) => <div key={item.id}>{renderItem({ item })}</div>)
    },
    Animated: {
      Value: class {
        interpolate() {
          return this
        }
      },
      attachNativeEvent: () => ({ detach: () => {} }),
      View: ({ children }: { children?: ReactNode }) => <div data-moved>{children}</div>,
    },
  }
})
// Its Slot ships JSX the unit bundler can't load.
vi.mock('@/components/ui/text', async () => {
  const { createContext, useContext } = await import('react')
  const TextClassContext = createContext<string | undefined>(undefined)
  return {
    TextClassContext,
    Text: ({ children }: { children?: ReactNode }) => (
      <span data-class={useContext(TextClassContext)}>{children}</span>
    ),
  }
})

const ROWS: readonly DemoRow[] = [
  { id: 'gone', name: 'Maelis', tone: 'danger' },
  { id: 'same', name: 'Vael', tone: null },
]
const COLUMNS: readonly ScoreColumn<DemoRow>[] = [
  { id: 'result', header: 'Result', width: 152, align: 'start', cell: () => 'over budget' },
]

function mount(props: Partial<ScoreTableProps<DemoRow>> = {}, width = 360): void {
  render(
    <ScoreTable
      label="Scores"
      testID="table"
      rows={ROWS}
      rowKey={(row) => row.id}
      name={{ header: 'Name', cell: (row) => row.name }}
      columns={COLUMNS}
      rowLabel={(row) => row.name}
      onRowPress={() => {}}
      tone={(row) => row.tone}
      {...props}
    />,
  )
  act(() => native.onLayout?.({ nativeEvent: { layout: { width, height: 640 } } }))
}

/** The nearest box with a height of its own: a row, or the header row. */
const rowOver = (text: string) => screen.getByText(text).closest<HTMLElement>('[data-height]')!
const heightOf = (text: string) => Number(rowOver(text).dataset.height)
const isPressTint = (element: Element) =>
  element.classList.contains('group-active/row:bg-tint-press')

beforeEach(() => {
  native.fontScale = 1
})
afterEach(cleanup)

it("lays the tone first in the row, and first on the name cell's own surface", () => {
  mount()
  const [tone, press, nameCell] = Array.from(rowOver('Maelis').children)
  expect(tone.className).toBe(TONE_LAYER_CLASS.danger)
  expect(isPressTint(press)).toBe(true)

  // The animated view drops a class, so the surface and its tint are inside it.
  expect(nameCell.hasAttribute('data-moved')).toBe(true)
  const surface = nameCell.firstElementChild!
  expect(surface.classList.contains('bg-bg-base')).toBe(true)
  const [nameTone, namePress, content] = Array.from(surface.children)
  expect(nameTone.className).toBe(TONE_LAYER_CLASS.danger)
  expect(isPressTint(namePress)).toBe(true)
  expect(content.textContent).toBe('Maelis')
})

it('leaves a row without a tone, and the header, as they were', () => {
  mount()
  for (const text of ['Vael', 'Name']) {
    expect(rowOver(text).querySelector('[class*="opacity-"]')).toBeNull()
  }
})

it('never dims a toned row', () => {
  mount({ muted: () => true })
  expect(screen.getByText('Maelis').dataset.class).toBe('text-xs text-fg-primary')
  expect(screen.getByText('Vael').dataset.class).toBe('text-xs text-fg-muted')
})

it('makes the rows tall in a wide container, by the font scale, and not the header', () => {
  mount({}, 800)
  expect(heightOf('Vael')).toBe(28)
  cleanup()

  mount({ tallRows: true }, 800)
  expect([heightOf('Name'), heightOf('Maelis'), heightOf('Vael')]).toEqual([28, 44, 44])
  cleanup()

  native.fontScale = 1.3
  mount({ tallRows: true }, 800)
  expect(heightOf('Vael')).toBeCloseTo(57.2, 5)
})
