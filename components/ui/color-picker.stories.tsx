import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { t } from '@/lib/i18n'
import { curatedAccentSwatches } from '@/lib/themes'

import { ColorPicker, type ColorValue } from './color-picker'
import { Text } from './text'

// CI runs plays several times slower than local, and a Sheet stays up through its exit.
const WAIT = { timeout: 5000 }

const SAMPLE_PALETTE = curatedAccentSwatches()

const FALLBACK = '#64748b'

const meta: Meta<typeof ColorPicker> = {
  title: 'Primitives/ColorPicker',
  component: ColorPicker,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof ColorPicker>

export const Default: Story = {
  render: () => {
    const [value, setValue] = useState<ColorValue | null>(null)
    return (
      <View className="flex-col items-start gap-3 p-8">
        <ColorPicker
          swatches={SAMPLE_PALETTE}
          value={value}
          onChange={setValue}
          fallbackColor={FALLBACK}
          fallbackLabel="Use theme accent"
        />
        <Text size="xs" variant="muted">
          value: {value ?? 'null (fallback)'}
        </Text>
      </View>
    )
  },
  // color-picker.md → Swatch tooltips: a swatch is named and tooltipped by its label, never its hex.
  play: async () => {
    const red = screen.getByRole('button', { name: t('colorPicker.slot.red') })
    await expect(red.closest('[title]')).toHaveAttribute('title', t('colorPicker.slot.red'))
    await expect(screen.queryByRole('button', { name: '#dc2626' })).toBeNull()
    const none = screen.getByRole('button', { name: 'Use theme accent' })
    await expect(none.closest('[title]')).toHaveAttribute('title', 'Use theme accent')
  },
}

export const WithCustom: Story = {
  render: () => {
    const [value, setValue] = useState<ColorValue | null>(null)
    return (
      <View className="flex-col items-start gap-3 p-8">
        <ColorPicker
          swatches={SAMPLE_PALETTE}
          value={value}
          onChange={setValue}
          fallbackColor={FALLBACK}
          fallbackLabel="Use theme accent"
          allowCustom
        />
        <Text size="xs" variant="muted">
          value: {value ?? 'null (fallback)'}
        </Text>
      </View>
    )
  },
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: t('colorPicker.pickCustomColor') }))

    expect(
      await screen.findByRole('heading', { name: t('colorPicker.customColor') }),
    ).toBeInTheDocument()
    const input = screen.getByLabelText(t('colorPicker.hexColor'))
    await userEvent.clear(input)
    await userEvent.type(input, '#12')

    expect(
      screen.getByText(t('colorPicker.invalidHex', { example: '#3b82f6' })),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('cancel') })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: t('colorPicker.apply') })).toBeDisabled()
  },
}

function CustomPicker() {
  const [value, setValue] = useState<ColorValue | null>(null)
  return (
    <View className="flex-col items-start gap-3 p-8">
      <TierMark />
      <ColorPicker
        swatches={SAMPLE_PALETTE}
        value={value}
        onChange={setValue}
        fallbackColor={FALLBACK}
        fallbackLabel="Use theme accent"
        allowCustom
      />
      <Text testID="picked" size="xs">
        {value ?? 'none'}
      </Text>
    </View>
  )
}

const customChip = () => screen.getByRole('button', { name: t('colorPicker.pickCustomColor') })
const editorTitle = () => screen.queryByRole('heading', { name: t('colorPicker.customColor') })

async function openEditor(): Promise<HTMLElement> {
  await userEvent.click(customChip())
  return screen.findByLabelText(t('colorPicker.hexColor'), {}, WAIT)
}

/** Long enough for an editor that wrongly opened to show. */
const rest = () => new Promise((resolve) => setTimeout(resolve, 300))

/** A Sheet unmounted before its slide in starts stays on screen, so a play waits for the slide's end. */
async function sheetAtRest() {
  let top = Number.NaN
  for (let still = 0; still < 10; ) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const next = editorTitle()!.getBoundingClientRect().top
    still = next === top && next < window.innerHeight ? still + 1 : 0
    top = next
  }
}

/** A phone unfolded and folded, or a window narrowed: the editor comes up when asked, and only then. */
export const WidthChangeOpensNoEditor: Story = {
  render: () => <CustomPicker />,
  play: async () => {
    // Storybook's own page can't resize the window.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser === null) return
    const { innerWidth, innerHeight } = window
    const resizeTo = async (width: number, tier: 'phone' | 'desktop') => {
      await browser.page.viewport(width, innerHeight)
      await waitForTier(tier, WAIT)
    }
    try {
      await resizeTo(1200, 'desktop')
      await openEditor()
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(editorTitle()).toBeNull(), WAIT)

      await resizeTo(390, 'phone')
      await rest()
      expect(editorTitle()).toBeNull()

      await openEditor()
      await sheetAtRest()
      await resizeTo(1200, 'desktop')
      await waitFor(() => expect(editorTitle()).toBeNull(), WAIT)
      await resizeTo(390, 'phone')
      await rest()
      expect(editorTitle()).toBeNull()
    } finally {
      await browser.page.viewport(innerWidth, innerHeight)
    }
  },
}

// color-picker.md → Custom-input overlay: Enter in the field is Apply. The key is held, as focus
// goes back to the chip that opens the editor.
async function enterApplies() {
  const field = await openEditor()
  await userEvent.clear(field)
  await userEvent.type(field, '#12{Enter}')
  expect(field).toHaveFocus()
  expect(screen.getByTestId('picked')).toHaveTextContent('none')

  await userEvent.type(field, '3ab4{Enter>4/}')

  await waitFor(() => expect(screen.getByTestId('picked')).toHaveTextContent('#123ab4'), WAIT)
  await waitFor(() => expect(editorTitle()).toBeNull(), WAIT)
  await rest()
  expect(editorTitle()).toBeNull()
}

export const EnterAppliesTheHex: Story = {
  render: () => <CustomPicker />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterApplies()
  },
}

export const EnterAppliesTheHexPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <CustomPicker />,
  play: async () => {
    await waitForTier('phone', WAIT)
    await enterApplies()
  },
}

export const Disabled: Story = {
  render: () => (
    <View className="flex-col items-start gap-3 p-8">
      <ColorPicker
        swatches={SAMPLE_PALETTE}
        value={SAMPLE_PALETTE[3]?.color ?? null}
        onChange={() => undefined}
        fallbackColor={FALLBACK}
        fallbackLabel="Use theme accent"
        allowCustom
        disabled
      />
      <Text size="xs" variant="muted">
        Disabled: pointer-events suppressed, opacity-50.
      </Text>
    </View>
  ),
}

export const WithWarning: Story = {
  render: () => {
    const [value, setValue] = useState<ColorValue | null>(null)
    const contrastWarning = (hex: string) => {
      const isVeryDark = hex.toLowerCase() <= '#222222'
      const isVeryLight = hex.toLowerCase() >= '#eeeeee'
      if (!isVeryDark && !isVeryLight) return null
      return (
        <Text size="xs" className="text-danger">
          Low contrast on the current theme — pick something with more contrast.
        </Text>
      )
    }
    return (
      <View className="flex-col items-start gap-3 p-8">
        <ColorPicker
          swatches={SAMPLE_PALETTE}
          value={value}
          onChange={setValue}
          fallbackColor={FALLBACK}
          fallbackLabel="Use theme accent"
          allowCustom
          customWarning={contrastWarning}
        />
        <Text size="xs" variant="muted">
          Open the + custom chip and pick a very dark / very light color to see the warning.
        </Text>
      </View>
    )
  },
}

// No ThemeMatrix story for ColorPicker: the custom-color overlay portals to
// document body, escaping per-row `dataSet={{theme}}` scope. Use the
// Storybook toolbar's global theme switcher, or visit the native dev page at
// /dev/color-picker where the ThemePicker drives data-theme globally.
