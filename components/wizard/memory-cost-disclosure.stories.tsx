import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import type { ProviderCapabilities } from '@/lib/db'
import { wizardStore } from '@/lib/stores'

import { MemoryCostDisclosure, type MemoryCostDisclosureProps } from './memory-cost-disclosure'

// Native 1536 with two rungs below it. `embeddingDim` lands only once a probe has
// run; without it the disclosure stays hidden.
const CAPS = { matryoshkaSupported: true, matryoshkaDims: [512, 1024], embeddingDim: 1536 }

const PHONE = { viewport: { value: 'phone390' } }
const DESKTOP = { viewport: { value: 'desktop' } }

const header = (selection: string) => `Memory cost (advanced) — ${selection}`

// The header is the disclosure's only button, expanded or collapsed.
async function toggle() {
  await userEvent.click(screen.getByRole('button'))
}

const meta: Meta<typeof MemoryCostDisclosure> = {
  title: 'Compounds/Wizard/MemoryCostDisclosure',
  component: MemoryCostDisclosure,
  parameters: { layout: 'centered' },
  args: {
    embeddingBackend: 'provider',
    capabilities: CAPS,
    modelKey: '["prov","nomic-embed"]',
    defaultEffectiveDim: undefined,
  },
  decorators: [
    (Story) => (
      <View className="w-[560px] rounded-md bg-bg-base p-6">
        <Story />
      </View>
    ),
  ],
  beforeEach: () => {
    wizardStore.reset()
  },
}

export default meta
type Story = StoryObj<typeof MemoryCostDisclosure>

export const HiddenForLocalBackend: Story = {
  args: { embeddingBackend: 'local' },
  play: async () => {
    expect(screen.queryByTestId('memory-cost-disclosure')).not.toBeInTheDocument()
  },
}

export const HiddenWithoutMatryoshka: Story = {
  args: { capabilities: undefined },
  play: async () => {
    expect(screen.queryByTestId('memory-cost-disclosure')).not.toBeInTheDocument()
  },
}

export const HiddenWithoutEmbeddingDim: Story = {
  args: { capabilities: { matryoshkaSupported: true, matryoshkaDims: [512, 1024] } },
  play: async () => {
    expect(screen.queryByTestId('memory-cost-disclosure')).not.toBeInTheDocument()
  },
}

export const HiddenWithNoRungBelowNative: Story = {
  args: {
    capabilities: { matryoshkaSupported: true, matryoshkaDims: [1536, 2048], embeddingDim: 1536 },
  },
  play: async () => {
    expect(screen.queryByTestId('memory-cost-disclosure')).not.toBeInTheDocument()
  },
}

export const CollapsedByDefault: Story = {
  play: async () => {
    expect(await screen.findByTestId('memory-cost-disclosure')).toBeInTheDocument()
    expect(screen.getByText(/Provider model supports Matryoshka/)).not.toBeVisible()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  },
}

/** Web reads the header's state from aria-expanded, which RN Web doesn't derive from accessibilityState. */
export const HeaderCarriesAriaExpanded: Story = {
  play: async () => {
    const headerButton = await screen.findByRole('button')
    expect(headerButton).toHaveAttribute('aria-expanded', 'false')
    await toggle()
    await waitFor(() => expect(headerButton).toHaveAttribute('aria-expanded', 'true'))
    await toggle()
    await waitFor(() => expect(headerButton).toHaveAttribute('aria-expanded', 'false'))
  },
}

export const ExpandedWithLadder: Story = {
  globals: DESKTOP,
  play: async () => {
    await toggle()
    expect(await screen.findByText(/Provider model supports Matryoshka/)).toBeVisible()
    expect(screen.getByText('512 dim')).toBeInTheDocument()
    expect(screen.getByText('1024 dim')).toBeInTheDocument()
    // A rung at native never gets its own row beside the native one.
    expect(screen.queryByText('1536 dim')).not.toBeInTheDocument()
    // Desktop suggests native: one marker, on the native row, which reads the probed dim.
    const native = screen.getByRole('radio', { name: /^1536 dim \(native\)/ })
    expect(within(native).getByText('1536 dim (native)')).toBeInTheDocument()
    expect(within(native).getByText('← suggested')).toBeInTheDocument()
    expect(screen.getAllByText('← suggested')).toHaveLength(1)
    // dim × 4 bytes × 2250 rows: 512 → ~4.6 MB, 1024 → ~9.2 MB, 1536 → ~14 MB.
    expect(screen.getByText('~4.6 MB over 30 chapters')).toBeInTheDocument()
    expect(screen.getByText('~9.2 MB over 30 chapters')).toBeInTheDocument()
    expect(within(native).getByText('~14 MB over 30 chapters')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Storage estimate assumes a 30-chapter story at 24k tokens per chapter; scales linearly with story length.',
      ),
    ).toBeVisible()
  },
}

// 256 sits below the phone floor, so no suggestion picks it; the marker shows which tier ran.
export const AppDefaultPreselectedOnPhone: Story = {
  globals: PHONE,
  args: {
    capabilities: {
      matryoshkaSupported: true,
      matryoshkaDims: [256, 512, 1024],
      embeddingDim: 1536,
    },
    defaultEffectiveDim: 256,
  },
  play: async () => {
    await waitFor(() => expect(wizardStore.getWizard().state.effectiveDim).toBe(256))
    expect(await screen.findByText(header('256 dim'))).toBeInTheDocument()
    await toggle()
    const suggested = screen.getByRole('radio', { name: /^512 dim/ })
    expect(within(suggested).getByText('← suggested')).toBeInTheDocument()
  },
}

export const AppDefaultPreselectedOnDesktop: Story = {
  globals: DESKTOP,
  args: { defaultEffectiveDim: 512 },
  play: async () => {
    await waitFor(() => expect(wizardStore.getWizard().state.effectiveDim).toBe(512))
    expect(await screen.findByText(header('512 dim'))).toBeInTheDocument()
    await toggle()
    const native = screen.getByRole('radio', { name: /^1536 dim \(native\)/ })
    expect(within(native).getByText('← suggested')).toBeInTheDocument()
  },
}

export const AppDefaultOutranksThePhoneSuggestion: Story = {
  globals: PHONE,
  args: { defaultEffectiveDim: 1024 },
  play: async () => {
    await waitFor(() => expect(wizardStore.getWizard().state.effectiveDim).toBe(1024))
    expect(await screen.findByText(header('1024 dim'))).toBeInTheDocument()
  },
}

export const AppDefaultAtNativeFallsBackOnPhone: Story = {
  globals: PHONE,
  args: { defaultEffectiveDim: 1536 },
  play: async () => {
    await waitFor(() => expect(wizardStore.getWizard().state.effectiveDim).toBe(512))
    expect(await screen.findByText(header('512 dim'))).toBeInTheDocument()
  },
}

export const AppDefaultAtNativeFallsBackOnDesktop: Story = {
  globals: DESKTOP,
  args: { defaultEffectiveDim: 1536 },
  play: async () => {
    await waitFor(() => expect(wizardStore.getWizard().state.effectiveDimTouched).toBe(true))
    expect(wizardStore.getWizard().state.effectiveDim).toBeNull()
    expect(await screen.findByText(header('using model native dim'))).toBeInTheDocument()
  },
}

// The pre-selection lands after the picker mounted, so the draft resyncs to it.
export const AppDefaultOffLadderShowsAsCustom: Story = {
  globals: DESKTOP,
  args: { defaultEffectiveDim: 768 },
  play: async () => {
    await waitFor(() => expect(wizardStore.getWizard().state.effectiveDim).toBe(768))
    await toggle()
    expect(await screen.findByTestId('memory-cost-custom')).toHaveValue('768')
    expect(screen.queryByText('Enter a positive whole number.')).not.toBeInTheDocument()
    expect(wizardStore.getWizard().customDimInvalid).toBe(false)
  },
}

// A dim already chosen this session (touched) outranks both the app default and the
// platform suggestion when the disclosure (re)mounts on step nav.
export const RespectsTouchedSelection: Story = {
  beforeEach: () => {
    wizardStore.reset()
    wizardStore.setEffectiveDim(1024)
  },
  args: { defaultEffectiveDim: 512 },
  play: async () => {
    // The click flushes the mount's effects before it renders.
    await toggle()
    expect(wizardStore.getWizard().state.effectiveDim).toBe(1024)
    expect(screen.getByText(header('1024 dim'))).toBeInTheDocument()
  },
}

// A flag left set by an earlier mount must not block Finish once its field is gone.
export const InvalidDraftClearedOnRemount: Story = {
  beforeEach: () => {
    wizardStore.reset()
    wizardStore.setEffectiveDim(512)
    wizardStore.setCustomDimInvalid(true)
  },
  play: async () => {
    await screen.findByTestId('memory-cost-disclosure')
    await waitFor(() => expect(wizardStore.getWizard().customDimInvalid).toBe(false))
    expect(wizardStore.getWizard().state.effectiveDim).toBe(512)
    expect(screen.queryByTestId('memory-cost-custom')).not.toBeInTheDocument()
  },
}

export const CustomInputError: Story = {
  play: async () => {
    await toggle()
    await userEvent.click(await screen.findByText('Custom…'))
    expect(
      await screen.findByText(/Custom dims not on the model's supported ladder/),
    ).toBeInTheDocument()
    const input = await screen.findByTestId('memory-cost-custom')
    await userEvent.type(input, '12.5')
    expect(await screen.findByText('Enter a positive whole number.')).toBeInTheDocument()
    // The store keeps the last valid dim (never a fractional one).
    expect(wizardStore.getWizard().state.effectiveDim).not.toBe(12.5)
  },
}

export const CustomAtNativeIsRejected: Story = {
  play: async () => {
    await toggle()
    await userEvent.click(await screen.findByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), '1536')

    expect(
      await screen.findByText(
        "Enter a whole number below 1536, the model's native dim; for 1536 itself, pick native.",
      ),
    ).toBeInTheDocument()
    await waitFor(() => expect(wizardStore.getWizard().customDimInvalid).toBe(true))
    expect(wizardStore.getWizard().state.effectiveDim).not.toBe(1536)
  },
}

export const BlankCustomSelectionIsInvalid: Story = {
  play: async () => {
    await toggle()
    await userEvent.click(await screen.findByText('Custom…'))

    await waitFor(() => expect(wizardStore.getWizard().customDimInvalid).toBe(true))
    expect(await screen.findByText('Enter a positive whole number.')).toBeInTheDocument()
  },
}

export const ReselectingCustomRestoresItsValidDraft: Story = {
  play: async () => {
    await toggle()
    await userEvent.click(await screen.findByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), '768')
    expect(wizardStore.getWizard().state.effectiveDim).toBe(768)

    await userEvent.click(screen.getByText('512 dim'))
    expect(wizardStore.getWizard().state.effectiveDim).toBe(512)

    await userEvent.click(screen.getByText('Custom…'))
    expect(wizardStore.getWizard().state.effectiveDim).toBe(768)
    await waitFor(() => expect(wizardStore.getWizard().customDimInvalid).toBe(false))
  },
}

// wizard.md → Validation gate on Finish: the draft keeps blocking Finish while the
// section is collapsed, and is still there when it reopens.
export const CollapsingKeepsAnInvalidDraftBlocking: Story = {
  globals: DESKTOP,
  play: async () => {
    await toggle()
    await userEvent.click(await screen.findByText('Custom…'))
    await userEvent.type(await screen.findByTestId('memory-cost-custom'), 'abc')
    await waitFor(() => expect(wizardStore.getWizard().customDimInvalid).toBe(true))

    await toggle()
    expect(screen.getByText(/Provider model supports Matryoshka/)).not.toBeVisible()
    expect(wizardStore.getWizard().customDimInvalid).toBe(true)

    await toggle()
    expect(screen.getByTestId('memory-cost-custom')).toHaveValue('abc')
    expect(screen.getByText('Enter a positive whole number.')).toBeVisible()
  },
}

function CapabilitiesSwap({
  capabilitiesAfter,
  ...props
}: MemoryCostDisclosureProps & { capabilitiesAfter: ProviderCapabilities }) {
  const [capabilities, setCapabilities] = useState(props.capabilities)
  return (
    <View className="gap-4">
      <MemoryCostDisclosure {...props} capabilities={capabilities} />
      <Button testID="change-capabilities" onPress={() => setCapabilities(capabilitiesAfter)}>
        <Text>Change capabilities</Text>
      </Button>
    </View>
  )
}

// Native falls to or below the pick: Finish stores native, so the section shows it.
export const NativeBelowThePickReadsNativeAndLeavesFinishOpen: Story = {
  globals: DESKTOP,
  beforeEach: () => {
    wizardStore.reset()
    wizardStore.setEffectiveDim(512)
  },
  render: (args) => (
    <CapabilitiesSwap
      {...args}
      capabilitiesAfter={{
        matryoshkaSupported: true,
        matryoshkaDims: [128, 256],
        embeddingDim: 384,
      }}
    />
  ),
  play: async () => {
    await userEvent.click(await screen.findByRole('button', { name: /^Memory cost/ }))
    expect(await screen.findByRole('radio', { name: /^512 dim/ })).toBeChecked()

    await userEvent.click(screen.getByTestId('change-capabilities'))
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: /^384 dim \(native\)/ })).toBeChecked(),
    )
    expect(screen.getByText(header('using model native dim'))).toBeInTheDocument()
    expect(screen.queryByTestId('memory-cost-custom')).not.toBeInTheDocument()
    expect(wizardStore.getWizard().customDimInvalid).toBe(false)
  },
}
