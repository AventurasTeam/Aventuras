import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { Pressable, View } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor } from 'storybook/test'

import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { t } from '@/lib/i18n'
import { toastStore, type ToastItem } from '@/lib/toast'

import { JSONBlock, type JSONBlockProps } from './json-block'

const meta: Meta<typeof JSONBlock> = {
  title: 'Primitives/JSONBlock',
  component: JSONBlock,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof JSONBlock>

const SAMPLE_OBJECT = {
  attempt: 2,
  latencyMs: 1840,
  status: 200,
  source: 'provider:anthropic-main',
}

export const Basic: Story = {
  render: () => (
    <View className="w-96 p-4">
      <JSONBlock data={SAMPLE_OBJECT} />
    </View>
  ),
}

export const CopiesFormattedJson: Story = {
  render: () => (
    <View className="w-96 p-4">
      <JSONBlock data={{ attempt: 2 }} />
    </View>
  ),
  beforeEach: () => {
    // A toast left by another story would satisfy the assertion below.
    toastStore.__reset()
    const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    return () => write.mockRestore()
  },
  play: async () => {
    let toasts: ToastItem[] = []
    const stop = toastStore.subscribe((next) => {
      toasts = next
    })
    try {
      await userEvent.click(await screen.findByRole('button', { name: 'Copy' }))
      await waitFor(() =>
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith('{\n  "attempt": 2\n}'),
      )
      await waitFor(() =>
        expect(toasts.map((item) => [item.severity, item.message])).toEqual([
          ['info', t('common:clipboard.copied')],
        ]),
      )
    } finally {
      stop()
    }
  },
}

export const NestedObject: Story = {
  render: () => (
    <View className="w-96 p-4">
      <JSONBlock
        data={{
          request: { method: 'POST', url: 'https://api.example.com/v1/messages' },
          response: { status: 200, body: { id: 'abc', tokens: 142 } },
        }}
      />
    </View>
  ),
}

/** An embedder's reply: its vector wraps as one line, not a number to a line. */
export const NumberArray: Story = {
  render: () => (
    <View className="w-96 p-4">
      <JSONBlock
        data={{ index: 0, embedding: Array.from({ length: 48 }, (_, i) => (i - 24) / 128) }}
      />
    </View>
  ),
  play: async () => {
    const shown = screen.getByText(/"embedding"/)
    await expect(shown.textContent!.split('\n')).toHaveLength(4)
    await expect(shown.scrollWidth).toBeLessThanOrEqual(shown.clientWidth)
  },
}

export const CircularReference: Story = {
  render: () => {
    const circular: { self?: unknown; name: string } = { name: 'circular' }
    circular.self = circular
    return (
      <View className="w-96 p-4">
        <JSONBlock data={circular} />
      </View>
    )
  },
}

export const EmptyObject: Story = {
  render: () => (
    <View className="w-96 p-4">
      <JSONBlock data={{}} />
    </View>
  ),
}

// An event-stream body: not JSON, and its newlines matter.
const EVENT_STREAM =
  'event: message_start\ndata: {"type":"message_start"}\n\nevent: ping\ndata: {}\n'

/** The text form shows its string as it is and copies it as it is: no quotes, newlines kept. */
export const TextFormShowsAndCopiesVerbatim: Story = {
  render: () => (
    <View className="w-96 p-4">
      <JSONBlock text={EVENT_STREAM} />
      <JSONBlock data={{ attempt: 2 }} />
    </View>
  ),
  beforeEach: () => {
    toastStore.__reset()
    const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    return () => write.mockRestore()
  },
  play: async () => {
    const shown = screen.getByText('event: message_start', { exact: false })
    expect(shown.textContent).toBe(EVENT_STREAM)
    const style = getComputedStyle(shown)
    expect(style.whiteSpace).toMatch(/^pre/)
    expect(style.fontFamily).toBe(getComputedStyle(screen.getByText(/"attempt": 2/)).fontFamily)
    await userEvent.click(screen.getAllByRole('button', { name: 'Copy' })[0])
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(EVENT_STREAM))

    // Held by `pnpm typecheck`: a block takes exactly one of the two forms.
    // @ts-expect-error `data` and `text` are exclusive.
    const both: JSONBlockProps = { data: 1, text: 'a' }
    // @ts-expect-error one of the two is required.
    const neither: JSONBlockProps = {}
    expect([both, neither]).toHaveLength(2)
  },
}

/** A string given as `data` is still JSON: quoted, its newline escaped. */
export const StringDataStaysJson: Story = {
  render: () => (
    <View className="w-96 p-4">
      <JSONBlock data={'line one\nline two'} />
    </View>
  ),
  play: async () => {
    expect(screen.getByText('line one', { exact: false }).textContent).toBe('"line one\\nline two"')
  },
}

/** Several blocks together: a label names a block's button, which still reads Copy. */
export const CopyLabelNamesItsBlock: Story = {
  render: () => (
    <View className="w-96 p-4">
      <JSONBlock data={{ attempt: 1 }} copyLabel="Copy request" />
      <JSONBlock data={{ attempt: 2 }} />
    </View>
  ),
  play: async () => {
    const named = screen.getByRole('button', { name: 'Copy request' })
    expect(named.textContent).toBe('Copy')
    expect(screen.getAllByRole('button')).toEqual([
      named,
      screen.getByRole('button', { name: 'Copy' }),
    ])
  },
}

const nextPress = fn()
// One word, broken wherever a line ends, so its lines show how wide the text may run.
const LONG_WORD = 'x'.repeat(400)

/** A one-line block with a press right under it, no gap between, and a block of full lines. */
function BlocksOverARow() {
  return (
    <View className="w-full p-4">
      <JSONBlock data={{}} />
      <Pressable accessibilityRole="button" onPress={nextPress}>
        <Text>Next row</Text>
      </Pressable>
      <JSONBlock text={LONG_WORD} copyLabel="Copy long word" />
      <TierMark />
    </View>
  )
}

const boxOf = (element: Element) => element.getBoundingClientRect()

/** A block found by its text: its own box, its button's, and its text's lines. */
function partsOf(text: string, copyName: string) {
  const shown = screen.getByText(text)
  const lines = document.createRange()
  lines.selectNodeContents(shown)
  return {
    copy: boxOf(screen.getByRole('button', { name: copyName })),
    block: boxOf(shown.parentElement!),
    lines: Array.from(lines.getClientRects()),
  }
}

/** Presses whatever is on top at a point, as a finger would. */
async function pressAt(x: number, y: number): Promise<void> {
  await userEvent.click(document.elementFromPoint(x, y)!)
}

/** Copy's own line: over the text, which runs the block's width, and all of it a press. */
function holdsItsButton(
  tier: 'phone' | 'tablet' | 'desktop',
  buttonHeight: number,
  density?: 'compact',
): Story {
  return {
    parameters: { layout: 'fullscreen' },
    globals: {
      viewport: { value: tier === 'phone' ? 'mobile1' : tier },
      ...(density && { density }),
    },
    render: () => <BlocksOverARow />,
    beforeEach: () => {
      nextPress.mockClear()
      const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
      return () => write.mockRestore()
    },
    play: async () => {
      await waitForTier(tier, { timeout: 5000 })
      if (density) {
        await waitFor(() => expect(document.body).toHaveAttribute('data-density', density), {
          timeout: 5000,
        })
      }
      const short = partsOf('{}', 'Copy')
      const long = partsOf(LONG_WORD, 'Copy long word')
      for (const { copy, block, lines } of [short, long]) {
        await expect(Math.round(copy.height)).toBe(buttonHeight)
        // Room for the 2 px focus ring, which a scroller at the block's edges would clip.
        await expect(block.right - copy.right).toBeGreaterThanOrEqual(2)
        await expect(copy.top - block.top).toBeGreaterThanOrEqual(2)
        await expect(copy.bottom).toBeLessThanOrEqual(lines[0]!.top)
        await expect(lines[0]!.left).toBe(block.left)
      }
      await expect(long.lines.length).toBeGreaterThan(1)
      // Within a character of the block's edge, from the first line on.
      const character = 8
      await expect(long.block.right - long.lines[0]!.right).toBeLessThan(character)

      const { copy } = short
      const x = copy.left + copy.width / 2
      await pressAt(x, boxOf(screen.getByRole('button', { name: 'Next row' })).top + 1)
      await expect(nextPress).toHaveBeenCalledTimes(1)
      await expect(navigator.clipboard.writeText).not.toHaveBeenCalled()

      for (const [times, y] of [copy.top + 1, copy.bottom - 1].entries()) {
        await pressAt(x, y)
        await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(times + 1))
      }
      await expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('{}')
      await expect(nextPress).toHaveBeenCalledTimes(1)
    },
  }
}

export const PhoneHoldsItsButton: Story = holdsItsButton('phone', 44)

export const PhoneHoldsItsButtonCompact: Story = holdsItsButton('phone', 44, 'compact')

export const TabletHoldsItsButton: Story = holdsItsButton('tablet', 40)

export const DesktopHoldsItsButton: Story = holdsItsButton('desktop', 36)
