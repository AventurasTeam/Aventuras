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

/** Copy shares the text's top inset, so it never sits flush on a divider above the block. */
export const Basic: Story = {
  render: () => (
    <View className="w-96 p-4">
      <JSONBlock data={SAMPLE_OBJECT} />
    </View>
  ),
  play: async () => {
    const copy = await screen.findByRole('button', { name: 'Copy' })
    const text = screen.getByText(/"attempt": 2/)
    const inset = parseFloat(getComputedStyle(text).paddingTop)
    expect(inset).toBeGreaterThan(0)
    expect(copy.getBoundingClientRect().top - text.getBoundingClientRect().top).toBe(inset)
  },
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

/** A one-line block with a press right under it, no gap between. */
function OneLineOverARow() {
  return (
    <View className="w-full p-4">
      <JSONBlock data={{}} />
      <Pressable accessibilityRole="button" onPress={nextPress}>
        <Text>Next row</Text>
      </Pressable>
      <TierMark />
    </View>
  )
}

/** The Copy button, and the box of the one-line block it sits on. */
function oneLineBoxes() {
  const copy = screen.getByRole('button', { name: 'Copy' }).getBoundingClientRect()
  const block = screen.getByText('{}').parentElement!.getBoundingClientRect()
  return { copy, block }
}

/** Presses whatever is on top at a point, as a finger would. */
async function pressAt(x: number, y: number): Promise<void> {
  await userEvent.click(document.elementFromPoint(x, y)!)
}

const PHONE_ONE_LINE = {
  parameters: { layout: 'fullscreen' },
  render: () => <OneLineOverARow />,
  beforeEach: () => {
    nextPress.mockClear()
    const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    return () => write.mockRestore()
  },
  play: async () => {
    await waitForTier('phone', { timeout: 5000 })
    const { copy, block } = oneLineBoxes()
    // Past the block, the button would be under whatever follows.
    await expect(copy.bottom).toBeLessThanOrEqual(block.bottom)
    await expect(copy.height).toBeGreaterThanOrEqual(44)

    const next = screen.getByRole('button', { name: 'Next row' }).getBoundingClientRect()
    await pressAt(copy.left + copy.width / 2, next.top + 1)
    await expect(nextPress).toHaveBeenCalledTimes(1)
    await expect(navigator.clipboard.writeText).not.toHaveBeenCalled()

    await pressAt(copy.left + copy.width / 2, copy.bottom - 1)
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('{}'))
    await expect(nextPress).toHaveBeenCalledTimes(1)
  },
} satisfies Story

export const PhoneOneLineBlock: Story = {
  ...PHONE_ONE_LINE,
  globals: { viewport: { value: 'mobile1' } },
}

export const PhoneOneLineBlockCompact: Story = {
  ...PHONE_ONE_LINE,
  globals: { viewport: { value: 'mobile1' }, density: 'compact' },
}

/** The floor is the phone's alone: the button and a one-line block keep their size elsewhere. */
function keepsItsSize(tier: 'tablet' | 'desktop', button: number): Story {
  return {
    globals: { viewport: { value: tier } },
    render: () => <OneLineOverARow />,
    play: async () => {
      await waitForTier(tier, { timeout: 5000 })
      const { copy, block } = oneLineBoxes()
      await expect([Math.round(copy.height), Math.round(block.height)]).toEqual([button, 40])
    },
  }
}

export const TabletOneLineBlock: Story = keepsItsSize('tablet', 40)

export const DesktopOneLineBlock: Story = keepsItsSize('desktop', 36)
