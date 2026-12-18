import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import type { DisclosureCaps } from '@/lib/embedder'

import { EffectiveDimPicker, type EffectiveDimPickerProps } from './effective-dim-picker'

const CAPS: DisclosureCaps = {
  matryoshkaSupported: true,
  matryoshkaDims: [512, 1024],
  embeddingDim: 1536,
}

type HarnessProps = {
  initial: number | null
  commitCustomOn: EffectiveDimPickerProps['commitCustomOn']
  /** What `Set from outside` writes. */
  outside: number | null
  /** Hold each write until `Land next write`, oldest first. */
  queued?: boolean
  /** What `Change capabilities` swaps in, `value` left alone. */
  capabilitiesAfter?: DisclosureCaps
  /** What `Change model` sets the value to, as a host's reset to the new model's default. */
  valueForNextModel?: number | null
  /** The capabilities `Change model` brings, if they differ. */
  capabilitiesForNextModel?: DisclosureCaps
  onChange: (dim: number | null) => void
  onCustomInvalidChange: (invalid: boolean) => void
}

function Harness({
  initial,
  commitCustomOn,
  outside,
  queued = false,
  capabilitiesAfter,
  valueForNextModel = null,
  capabilitiesForNextModel,
  onChange,
  onCustomInvalidChange,
}: HarnessProps) {
  const [value, setValue] = useState(initial)
  const [modelKey, setModelKey] = useState('model-a')
  const [queue, setQueue] = useState<(number | null)[]>([])
  const [capabilities, setCapabilities] = useState<DisclosureCaps>(CAPS)
  return (
    <View className="w-[480px] gap-4 rounded-md bg-bg-base p-6">
      <EffectiveDimPicker
        capabilities={capabilities}
        modelKey={modelKey}
        value={value}
        suggestion={null}
        commitCustomOn={commitCustomOn}
        onChange={(dim) => {
          onChange(dim)
          if (queued) setQueue((prev) => [...prev, dim])
          else setValue(dim)
        }}
        onCustomInvalidChange={onCustomInvalidChange}
      />
      <Button testID="set-from-outside" onPress={() => setValue(outside)}>
        <Text>Set from outside</Text>
      </Button>
      <Button
        testID="change-capabilities"
        onPress={() => capabilitiesAfter && setCapabilities(capabilitiesAfter)}
      >
        <Text>Change capabilities</Text>
      </Button>
      <Button
        testID="change-model"
        onPress={() => {
          setModelKey('model-b')
          setValue(valueForNextModel)
          if (capabilitiesForNextModel) setCapabilities(capabilitiesForNextModel)
        }}
      >
        <Text>Change model</Text>
      </Button>
      <Button
        testID="land-next-write"
        onPress={() => {
          if (queue.length === 0) return
          setValue(queue[0])
          setQueue(queue.slice(1))
        }}
      >
        <Text>Land next write</Text>
      </Button>
    </View>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Embedder/EffectiveDimPicker',
  component: Harness,
  parameters: { layout: 'centered' },
  args: {
    initial: null,
    commitCustomOn: 'change',
    outside: null,
    onChange: fn(),
    onCustomInvalidChange: fn(),
  },
}

export default meta
type Story = StoryObj<typeof Harness>

export const OutsideOffLadderValueFillsTheDraft: Story = {
  args: { initial: null, outside: 768 },
  play: async ({ args }) => {
    expect(screen.queryByTestId('memory-cost-custom')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('set-from-outside'))
    expect(await screen.findByTestId('memory-cost-custom')).toHaveValue('768')
    expect(screen.queryByText('Enter a positive whole number.')).not.toBeInTheDocument()
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

export const OutsideChangeClearsAStaleDraft: Story = {
  args: { initial: 512, outside: 1024 },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), 'abc')
    expect(await screen.findByText('Enter a positive whole number.')).toBeInTheDocument()
    await waitFor(() => expect(args.onCustomInvalidChange).toHaveBeenLastCalledWith(true))

    await userEvent.click(screen.getByTestId('set-from-outside'))
    await waitFor(() => expect(screen.queryByTestId('memory-cost-custom')).not.toBeInTheDocument())
    expect(screen.queryByText('Enter a positive whole number.')).not.toBeInTheDocument()
    await waitFor(() => expect(args.onCustomInvalidChange).toHaveBeenLastCalledWith(false))

    await userEvent.click(screen.getByText('Custom…'))
    expect(await screen.findByTestId('memory-cost-custom')).toHaveValue('')
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

export const RepickingTheCurrentValueCallsNothing: Story = {
  args: { initial: 512 },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('512 dim'))
    await userEvent.click(screen.getByText('1024 dim'))
    expect(args.onChange).toHaveBeenCalledTimes(1)
    expect(args.onChange).toHaveBeenCalledWith(1024)
  },
}

export const QueuedWritesKeepTheTypedDraft: Story = {
  args: { initial: 512, queued: true },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), '768')
    expect(args.onChange).toHaveBeenNthCalledWith(1, 7)
    expect(args.onChange).toHaveBeenNthCalledWith(2, 76)
    expect(args.onChange).toHaveBeenNthCalledWith(3, 768)

    for (let landed = 1; landed <= 3; landed++) {
      await userEvent.click(screen.getByTestId('land-next-write'))
      expect(screen.getByTestId('memory-cost-custom')).toHaveValue('768')
    }
    expect(screen.queryByText('Enter a positive whole number.')).not.toBeInTheDocument()
  },
}

export const CapabilitiesMakingTheValueOffLadderSeedTheDraft: Story = {
  args: {
    initial: 512,
    capabilitiesAfter: {
      matryoshkaSupported: true,
      matryoshkaDims: [256, 1024],
      embeddingDim: 3072,
    },
  },
  play: async ({ args }) => {
    expect(screen.queryByTestId('memory-cost-custom')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('change-capabilities'))
    expect(await screen.findByTestId('memory-cost-custom')).toHaveValue('512')
    expect(screen.queryByText('Enter a positive whole number.')).not.toBeInTheDocument()
    await waitFor(() => expect(args.onCustomInvalidChange).toHaveBeenLastCalledWith(false))
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

export const CapabilitiesChangeSeedsABlankOpenDraft: Story = {
  args: {
    initial: 512,
    capabilitiesAfter: {
      matryoshkaSupported: true,
      matryoshkaDims: [256, 1024],
      embeddingDim: 3072,
    },
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    await waitFor(() => expect(args.onCustomInvalidChange).toHaveBeenLastCalledWith(true))

    await userEvent.click(screen.getByTestId('change-capabilities'))
    expect(screen.getByTestId('memory-cost-custom')).toHaveValue('512')
    await waitFor(() => expect(args.onCustomInvalidChange).toHaveBeenLastCalledWith(false))
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

export const CapabilitiesChangeKeepsATypedDraft: Story = {
  args: {
    initial: 512,
    capabilitiesAfter: {
      matryoshkaSupported: true,
      matryoshkaDims: [256, 1024],
      embeddingDim: 3072,
    },
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), 'abc')
    await waitFor(() => expect(args.onCustomInvalidChange).toHaveBeenLastCalledWith(true))

    await userEvent.click(screen.getByTestId('change-capabilities'))
    expect(screen.getByTestId('memory-cost-custom')).toHaveValue('abc')
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

export const BlurCommitWritesTheDraftOnBlurOnly: Story = {
  args: { initial: 512, commitCustomOn: 'blur' },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    const draft = await screen.findByTestId('memory-cost-custom')
    await userEvent.type(draft, '768')
    expect(args.onChange).not.toHaveBeenCalled()

    await userEvent.tab()
    expect(args.onChange).toHaveBeenCalledTimes(1)
    expect(args.onChange).toHaveBeenCalledWith(768)
  },
}

export const BlurCommitWritesTheDraftOnEnter: Story = {
  args: { initial: 512, commitCustomOn: 'blur' },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), '768{Enter}')
    await waitFor(() => expect(args.onChange).toHaveBeenCalledTimes(1))
    expect(args.onChange).toHaveBeenCalledWith(768)
  },
}

export const BlurCommitInvalidDraftWritesNothing: Story = {
  args: { initial: 512, commitCustomOn: 'blur' },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), '1536')
    await userEvent.tab()
    expect(
      screen.getByText(
        "Enter a whole number below 1536, the model's native dim; for 1536 itself, pick native.",
      ),
    ).toBeInTheDocument()
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

// Picking Custom… is a choice, like a rung: a valid draft it brings back is written at once.
export const BlurCommitReselectingCustomWritesItsValidDraft: Story = {
  args: { initial: 512, commitCustomOn: 'blur' },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), '768')
    await userEvent.tab()
    await userEvent.click(screen.getByText('512 dim'))
    await userEvent.click(screen.getByText('Custom…'))

    expect(args.onChange).toHaveBeenCalledTimes(3)
    expect(args.onChange).toHaveBeenNthCalledWith(1, 768)
    expect(args.onChange).toHaveBeenNthCalledWith(2, 512)
    expect(args.onChange).toHaveBeenNthCalledWith(3, 768)
    expect(screen.getByTestId('memory-cost-custom')).toHaveValue('768')
  },
}

// Finish and the card store a dim at or above native as native; a host value never raises the flag.
export const HostValueAtOrAboveNativeReadsAsNative: Story = {
  args: {
    initial: 512,
    capabilitiesAfter: { matryoshkaSupported: true, matryoshkaDims: [128, 256], embeddingDim: 384 },
  },
  play: async ({ args }) => {
    expect(screen.getByRole('radio', { name: /^512 dim/ })).toBeChecked()
    await userEvent.click(screen.getByTestId('change-capabilities'))

    await waitFor(() =>
      expect(screen.getByRole('radio', { name: /^384 dim \(native\)/ })).toBeChecked(),
    )
    expect(screen.queryByTestId('memory-cost-custom')).not.toBeInTheDocument()
    expect(args.onCustomInvalidChange).not.toHaveBeenCalledWith(true)
    expect(args.onChange).not.toHaveBeenCalled()
  },
}

// A draft lives only while Custom… is the open choice; a ladder change shows the retained dim.
export const LadderChangeShowsTheRetainedDimOverAnAbandonedDraft: Story = {
  args: {
    initial: 512,
    commitCustomOn: 'blur',
    capabilitiesAfter: { matryoshkaSupported: true, matryoshkaDims: [1024], embeddingDim: 1536 },
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), '300')
    await userEvent.tab()
    await userEvent.click(screen.getByText('512 dim'))
    expect(args.onChange).toHaveBeenCalledTimes(2)
    expect(args.onChange).toHaveBeenLastCalledWith(512)

    await userEvent.click(screen.getByTestId('change-capabilities'))
    const draft = await screen.findByTestId('memory-cost-custom')
    expect(draft).toHaveValue('512')
    await userEvent.click(draft)
    await userEvent.tab()
    expect(args.onChange).toHaveBeenCalledTimes(2)
  },
}

// A native change that clamps the value to what the last pick replaced isn't a failed write
// falling back: the draft typed since goes, as on any host reset.
export const NativeChangeClearsADraftTypedSinceThePick: Story = {
  args: {
    initial: null,
    capabilitiesAfter: { matryoshkaSupported: true, matryoshkaDims: [256, 512], embeddingDim: 768 },
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    const draft = await screen.findByTestId('memory-cost-custom')
    await userEvent.click(draft)
    await userEvent.paste('900')
    expect(args.onChange).toHaveBeenLastCalledWith(900)
    await userEvent.type(draft, 'x')
    await waitFor(() => expect(args.onCustomInvalidChange).toHaveBeenLastCalledWith(true))

    await userEvent.click(screen.getByTestId('change-capabilities'))
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: /^768 dim \(native\)/ })).toBeChecked(),
    )
    expect(screen.queryByTestId('memory-cost-custom')).not.toBeInTheDocument()
    await waitFor(() => expect(args.onCustomInvalidChange).toHaveBeenLastCalledWith(false))
  },
}

// Another model with the same capabilities whose default equals what the last pick replaced isn't
// a failed write falling back: a draft typed for the old model goes.
export const ModelChangeClearsADraftTypedForTheOldModel: Story = {
  args: { initial: 512, commitCustomOn: 'blur', valueForNextModel: 512 },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('Custom…'))
    const draft = await screen.findByTestId('memory-cost-custom')
    await userEvent.type(draft, '300')
    await userEvent.tab()
    expect(args.onChange).toHaveBeenLastCalledWith(300)
    await userEvent.click(draft)
    await userEvent.clear(draft)
    await userEvent.type(draft, '400')

    // fireEvent keeps focus in the field, as a model change from outside the card would.
    fireEvent.click(screen.getByTestId('change-model'))
    await waitFor(() => expect(screen.getByRole('radio', { name: /^512 dim/ })).toBeChecked())
    expect(screen.queryByTestId('memory-cost-custom')).not.toBeInTheDocument()
    expect(args.onChange).toHaveBeenCalledTimes(1)
  },
}

// Picks still queued for the old model never come back as pending once the model changes.
export const ModelChangeDropsPicksQueuedForTheOldModel: Story = {
  args: { initial: 512, commitCustomOn: 'blur', queued: true, valueForNextModel: 1024 },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('1024 dim'))
    await userEvent.click(screen.getByText('Custom…'))
    const draft = await screen.findByTestId('memory-cost-custom')
    await userEvent.type(draft, '768')
    await userEvent.tab()
    expect(args.onChange).toHaveBeenCalledTimes(2)

    await userEvent.click(screen.getByTestId('change-model'))
    await waitFor(() => expect(screen.getByRole('radio', { name: /^1024 dim/ })).toBeChecked())
    await userEvent.click(screen.getByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), '768')
    await userEvent.tab()
    expect(args.onChange).toHaveBeenCalledTimes(3)
    expect(args.onChange).toHaveBeenLastCalledWith(768)
  },
}

// A queued pick off the new model's ladder isn't seeded as a draft that opening Custom… would write.
export const ModelChangeSeedsNoDraftFromAQueuedPick: Story = {
  args: {
    initial: 512,
    commitCustomOn: 'blur',
    queued: true,
    valueForNextModel: 512,
    capabilitiesForNextModel: {
      matryoshkaSupported: true,
      matryoshkaDims: [256, 512],
      embeddingDim: 2048,
    },
  },
  play: async ({ args }) => {
    await userEvent.click(screen.getByText('1024 dim'))
    expect(args.onChange).toHaveBeenCalledTimes(1)

    await userEvent.click(screen.getByTestId('change-model'))
    await waitFor(() => expect(screen.getByRole('radio', { name: /^512 dim/ })).toBeChecked())
    await userEvent.click(screen.getByText('Custom…'))
    expect(await screen.findByTestId('memory-cost-custom')).toHaveValue('')
    expect(args.onChange).toHaveBeenCalledTimes(1)
  },
}
