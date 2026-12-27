// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import {
  useImperativeHandle,
  useLayoutEffect,
  type ComponentType,
  type ReactNode,
  type Ref,
} from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { ScoreColumn } from './score-table-shared'
import { ScoreTable } from './score-table.native'

// ScoreTable over the installed VirtualizedList: a stub that draws every row can't show a window.

const VIEW = { width: 360, height: 640 }
const ROW_HEIGHT = 44
const LIST_HEIGHT = VIEW.height - 28
const ROW_COUNT = 1250
const CONTENT_HEIGHT = ROW_COUNT * ROW_HEIGHT

type LayoutEvent = { nativeEvent: { layout: Record<'x' | 'y' | 'width' | 'height', number> } }
type ScrollViewProps = {
  onLayout: (event: LayoutEvent) => void
  onContentSizeChange: (width: number, height: number) => void
  onScroll: (event: object) => void
}

const native = vi.hoisted(() => ({
  onLayout: undefined as ((event: LayoutEvent) => void) | undefined,
  list: undefined as ScrollViewProps | undefined,
}))

const layoutEvent = (height: number): LayoutEvent => ({
  nativeEvent: { layout: { x: 0, y: 0, width: VIEW.width, height } },
})

function NativeView({
  testID,
  onLayout,
  children,
}: {
  testID?: string
  onLayout?: (event: LayoutEvent) => void
  children?: ReactNode
}) {
  if (testID !== undefined) native.onLayout = onLayout
  return <div>{children}</div>
}

function NativeScrollView({
  ref,
  children,
  ...props
}: ScrollViewProps & { ref?: Ref<unknown>; children?: ReactNode }) {
  useImperativeHandle(ref, () => ({ scrollTo: () => {} }))
  useLayoutEffect(() => {
    native.list = props
  })
  return <div>{children}</div>
}

function NativePressable({
  accessibilityLabel,
  children,
}: {
  accessibilityLabel?: string
  children?: ReactNode
}) {
  return (
    <div role="button" aria-label={accessibilityLabel}>
      {children}
    </div>
  )
}

function Passthrough({ children }: { children?: ReactNode }) {
  return children
}

type ListComponent = ComponentType<Record<string, unknown>>
type ModuleExports = Record<string, unknown>

/** Compiled by the preset Metro uses: the unit bundler can't parse React Native's Flow source. */
async function loadListModule(file: string, reactNative: ModuleExports): Promise<ModuleExports> {
  const { transformSync } = await import('@babel/core')
  const { readFileSync } = await import('node:fs')
  const { createRequire } = await import('node:module')
  const path = await import('node:path')
  const requireHere = createRequire(import.meta.url)
  const preset = createRequire(requireHere.resolve('babel-preset-expo')).resolve(
    '@react-native/babel-preset',
  )
  const loaded = new Map<string, { exports: ModuleExports }>()
  const load = (filename: string): ModuleExports => {
    const known = loaded.get(filename)
    if (known !== undefined) return known.exports
    const module = { exports: {} }
    loaded.set(filename, module)
    const compiled = transformSync(readFileSync(filename, 'utf8'), {
      filename,
      babelrc: false,
      configFile: false,
      presets: [preset],
    })
    const requireFrom = (id: string): unknown => {
      if (id === 'react-native') return reactNative
      if (id.endsWith('/ReactNativeFeatureFlags')) return new Proxy({}, { get: () => () => false })
      if (!id.startsWith('.')) return requireHere(id)
      return load(path.resolve(path.dirname(filename), id.endsWith('.js') ? id : `${id}.js`))
    }
    new Function('require', 'module', 'exports', '__DEV__', compiled!.code!)(
      requireFrom,
      module,
      module.exports,
      false,
    )
    return module.exports
  }
  const root = path.dirname(requireHere.resolve('@react-native/virtualized-lists/package.json'))
  return load(path.join(root, 'Lists', file))
}

vi.mock('react-native', async () => {
  const Platform = { OS: 'android' }
  const StyleSheet = {
    create: (styles: object) => styles,
    flatten: (style: unknown) => style,
    compose: (first: unknown, second: unknown) => second ?? first,
  }
  const listModule = await loadListModule('VirtualizedList.js', {
    I18nManager: { isRTL: false },
    Platform,
    ScrollView: NativeScrollView,
    StyleSheet,
    View: NativeView,
  })
  const VirtualizedList = listModule.default as ListComponent
  return {
    Platform,
    PixelRatio: { getFontScale: () => 1 },
    StyleSheet,
    View: NativeView,
    Pressable: NativePressable,
    ScrollView: Passthrough,
    Animated: {
      Value: class {
        interpolate() {}
      },
      attachNativeEvent: () => ({ detach: () => {} }),
      View: Passthrough,
    },
    FlatList: (props: object) => (
      <VirtualizedList
        {...props}
        getItem={(data: readonly unknown[], index: number) => data[index]}
        getItemCount={(data: readonly unknown[]) => data.length}
      />
    ),
  }
})
vi.mock('@/lib/utils', () => ({ cn: (...classes: unknown[]) => classes.filter(Boolean).join(' ') }))
// Its Slot ships JSX the unit bundler can't load.
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    TextClassContext: createContext<string | undefined>(undefined),
    Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  }
})

type DemoRow = { id: string; place: number }

const ROWS: readonly DemoRow[] = Array.from({ length: ROW_COUNT }, (_, place) => ({
  id: `row-${place}`,
  place,
}))
const COLUMNS: readonly ScoreColumn<DemoRow>[] = [152, 46, ...Array<number>(13).fill(90)].map(
  (width, index) => ({
    id: `c${index}`,
    header: `C${index}`,
    width,
    align: 'end',
    cell: ({ place }) => `${place}.${index}`,
  }),
)

/** Each batch of ten rows waits 50 ms: enough of them for any window to fill. */
function settle() {
  for (let batch = 0; batch < 60; batch += 1) act(() => vi.advanceTimersByTime(60))
}

function scrollTo(y: number) {
  act(() =>
    native.list!.onScroll({
      timeStamp: Date.now(),
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: VIEW.width, height: CONTENT_HEIGHT },
        layoutMeasurement: { width: VIEW.width, height: LIST_HEIGHT },
        zoomScale: 1,
      },
    }),
  )
  settle()
}

const isMounted = (place: number) =>
  document.querySelector(`[role="button"][aria-label="Row ${place}"]`) !== null

beforeEach(() => {
  vi.useFakeTimers()
  render(
    <ScoreTable
      label="Scores"
      testID="table"
      rows={ROWS}
      rowKey={(row) => row.id}
      name={{ header: 'Name', cell: (row) => `Row ${row.place}` }}
      columns={COLUMNS}
      rowLabel={(row) => `Row ${row.place}`}
      onRowPress={() => {}}
    />,
  )
  act(() => native.onLayout!(layoutEvent(VIEW.height)))
  act(() => {
    native.list!.onLayout(layoutEvent(LIST_HEIGHT))
    native.list!.onContentSizeChange(VIEW.width, CONTENT_HEIGHT)
  })
  settle()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it.each([
  ['at the top', 0, 0],
  ['in the middle', 625 * ROW_HEIGHT, 625],
  ['at the end', CONTENT_HEIGHT - LIST_HEIGHT, 1236],
])('mounts a small window of the 1,250 rows %s', (_, y, first) => {
  // Twice: the first event of a jump reads as a very fast scroll, which leans the window ahead.
  scrollTo(y)
  scrollTo(y)

  const inView = Array.from({ length: 13 }, (_unused, index) => first + index + 1)
  expect(inView.filter((place) => !isMounted(place))).toEqual([])
  const mounted = screen.getAllByRole('button').length
  expect(mounted).toBeGreaterThanOrEqual(14)
  expect(mounted).toBeLessThan(100)
})
