import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useRef } from 'react'
// @ts-expect-error react-dom ships no types here and @types/react-dom is not installed
import { createPortal } from 'react-dom'
import { Pressable, View } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'

import { providerWithModels } from './model-fixtures'
import { MODEL_LIST_HEIGHT, MODEL_ROW_ESTIMATE, ModelVirtualList } from './model-virtual-list'
import type { ModelVirtualListHandle } from './model-virtual-list-types'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const MODELS = providerWithModels(340).cachedModels ?? []
const TARGET = 300
const TARGET_ID = MODELS[TARGET]!.id
const LIST_ID = 'model-virtual-list'
const SCROLL_TO_TARGET = `Scroll to row ${TARGET}`
const SCROLL_TO_UNKNOWN = 'Scroll to a model the list lacks'
const MOUNTED_CEILING = 60

const PORTALED_ID = 'portaled-from-row'
const FOCUSED_ROW = 3

const rowId = (index: number) => `virtual-row-${index}`
const starId = (index: number) => `virtual-star-${index}`

type HarnessProps = {
  onUserScroll: () => void
  /** A row that renders a control into `document.body`, as a row's popover does. */
  portalFromRow?: number
}

function Harness({ onUserScroll, portalFromRow }: HarnessProps) {
  const list = useRef<ModelVirtualListHandle>(null)
  return (
    <View className="gap-3 p-4">
      <Button variant="secondary" size="sm" onPress={() => list.current?.scrollToKey(TARGET_ID)}>
        <Text>{SCROLL_TO_TARGET}</Text>
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onPress={() => list.current?.scrollToKey('no-such-model')}
      >
        <Text>{SCROLL_TO_UNKNOWN}</Text>
      </Button>
      <ModelVirtualList
        ref={list}
        testID={LIST_ID}
        items={MODELS}
        keyOf={(model) => model.id}
        maxHeight={MODEL_LIST_HEIGHT}
        estimatedRowHeight={MODEL_ROW_ESTIMATE}
        onUserScroll={onUserScroll}
        renderItem={(model, index) => (
          <View
            testID={rowId(index)}
            className="h-11 flex-row items-center gap-2 border-b border-border px-3"
          >
            <Pressable testID={starId(index)} role="button" aria-label={`Star ${model.id}`}>
              <Text size="sm">☆</Text>
            </Pressable>
            <Text size="sm" numberOfLines={1}>
              {model.id}
            </Text>
            {index === portalFromRow
              ? createPortal(<button type="button" data-testid={PORTALED_ID} />, document.body)
              : null}
          </View>
        )}
      />
    </View>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/AppSettings/ModelVirtualList',
  component: Harness,
  parameters: { layout: 'fullscreen' },
}

export default meta
type Story = StoryObj<typeof Harness>

function mountedRows(): HTMLElement[] {
  return screen.queryAllByTestId(/^virtual-row-/)
}

// Retried: react-virtual re-targets over several frames while rows measure.
async function expectRowCentered(index: number) {
  await waitFor(async () => {
    const box = screen.getByTestId(LIST_ID).getBoundingClientRect()
    const rect = screen.getByTestId(rowId(index)).getBoundingClientRect()
    const center = (rect.top + rect.bottom) / 2
    await expect(center).toBeGreaterThan(box.top + box.height / 3)
    await expect(center).toBeLessThan(box.top + (2 * box.height) / 3)
  }, WAIT)
}

/** 340 rows mount only the window around the view. */
export const MountsOnlyTheWindow: Story = {
  args: { onUserScroll: fn() },
  play: async () => {
    await screen.findByTestId(rowId(0), {}, WAIT)
    const mounted = mountedRows().length
    await expect(mounted).toBeGreaterThan(0)
    await expect(mounted).toBeLessThan(MOUNTED_CEILING)
    await expect(screen.queryByTestId(rowId(MODELS.length - 1))).toBeNull()
  },
}

/** The handle centers row 300 by its key, still windowed, and reports no user scroll. */
export const ScrollToKeyShowsTheRow: Story = {
  args: { onUserScroll: fn() },
  play: async ({ args }) => {
    await screen.findByTestId(rowId(0), {}, WAIT)

    await userEvent.click(screen.getByRole('button', { name: SCROLL_TO_TARGET }))

    await expectRowCentered(TARGET)
    await expect(mountedRows().length).toBeLessThan(MOUNTED_CEILING)
    // react-virtual keeps scrolling for frames after the call: a negative check needs a settle window.
    await new Promise((resolve) => setTimeout(resolve, 300))
    await expect(args.onUserScroll).not.toHaveBeenCalled()
  },
}

/** A key the list doesn't hold scrolls nothing. */
export const ScrollToAnUnknownKeyMovesNothing: Story = {
  args: { onUserScroll: fn() },
  play: async () => {
    await screen.findByTestId(rowId(0), {}, WAIT)

    await userEvent.click(screen.getByRole('button', { name: SCROLL_TO_UNKNOWN }))

    await new Promise((resolve) => setTimeout(resolve, 300))
    await expect(screen.getByTestId(LIST_ID).scrollTop).toBe(0)
    await expect(screen.getByTestId(rowId(0))).toBeInTheDocument()
  },
}

/** The user's wheel, touch, scroll keys and scrollbar press count; a press on a row doesn't. */
export const UserInputReportsAScroll: Story = {
  args: { onUserScroll: fn() },
  play: async ({ args }) => {
    const row = await screen.findByTestId(rowId(0), {}, WAIT)
    const list = screen.getByTestId(LIST_ID)

    fireEvent.pointerDown(row)
    fireEvent.keyDown(row, { key: ' ' })
    await expect(args.onUserScroll).not.toHaveBeenCalled()

    fireEvent.wheel(list, { deltaY: 120 })
    await expect(args.onUserScroll).toHaveBeenCalledTimes(1)
    // RN Web's responder reads the first changed touch, so the event must carry one.
    const touch = new Touch({ identifier: 0, target: list, clientX: 10, clientY: 10 })
    fireEvent.touchMove(list, { touches: [touch], changedTouches: [touch] })
    await expect(args.onUserScroll).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(row, { key: 'ArrowDown' })
    await expect(args.onUserScroll).toHaveBeenCalledTimes(3)
    fireEvent.pointerDown(list)
    await expect(args.onUserScroll).toHaveBeenCalledTimes(4)
  },
}

/** React bubbles a portal's events to the list, but input outside the scroller isn't its scroll. */
export const InputOutsideTheScrollerReportsNoScroll: Story = {
  args: { onUserScroll: fn(), portalFromRow: 0 },
  play: async ({ args }) => {
    const row = await screen.findByTestId(rowId(0), {}, WAIT)
    const portaled = screen.getByTestId(PORTALED_ID)
    const list = screen.getByTestId(LIST_ID)
    await expect(list.contains(portaled)).toBe(false)

    fireEvent.wheel(portaled, { deltaY: 120 })
    fireEvent.keyDown(portaled, { key: 'ArrowDown' })
    const touch = new Touch({ identifier: 0, target: portaled, clientX: 10, clientY: 10 })
    fireEvent.touchMove(portaled, { touches: [touch], changedTouches: [touch] })
    await expect(args.onUserScroll).not.toHaveBeenCalled()

    fireEvent.wheel(list, { deltaY: 120 })
    fireEvent.keyDown(row, { key: 'ArrowDown' })
    await expect(args.onUserScroll).toHaveBeenCalledTimes(2)
  },
}

/** A row that holds focus stays mounted, in index order, while the list scrolls it far away. */
export const FocusedRowStaysMounted: Story = {
  args: { onUserScroll: fn() },
  play: async () => {
    const star = await screen.findByTestId(starId(FOCUSED_ROW), {}, WAIT)
    const list = screen.getByTestId(LIST_ID)
    star.focus()

    list.scrollTop = 1500
    await waitFor(() => expect(screen.queryByTestId(rowId(FOCUSED_ROW + 1))).toBeNull(), WAIT)
    await expect(star).toBeInTheDocument()
    await expect(star).toHaveFocus()

    await userEvent.tab()
    const next = document.activeElement
    await expect(next?.getAttribute('data-testid')).toMatch(/^virtual-star-/)
    await expect(next).not.toBe(star)
    await waitFor(() => expect(star).not.toBeInTheDocument(), WAIT)

    screen.getByRole('button', { name: SCROLL_TO_TARGET }).focus()
    list.scrollTop = 6000
    await waitFor(() => expect(next).not.toBeInTheDocument(), WAIT)
  },
}
