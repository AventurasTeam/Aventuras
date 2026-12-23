import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, screen, within } from 'storybook/test'

import { themes } from '@/lib/themes'

import { Chip, type ChipTone } from './chip'
import { Text } from './text'

const meta: Meta<typeof Chip> = {
  title: 'Primitives/Chip',
  component: Chip,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof Chip>

export const Static: Story = {
  render: () => (
    <View className="flex-row gap-2">
      <Chip>read-only</Chip>
      <Chip selected>active state</Chip>
    </View>
  ),
  play: async () => {
    // NativeWind upgrades a `group` View to a Pressable, which swallows a parent row's tap.
    await expect(screen.getByText('read-only').parentElement).not.toHaveClass('group')
  },
}

export const FilterRow: Story = {
  render: () => {
    const [active, setActive] = useState('all')
    const filters = ['all', 'in-scene', 'active', 'staged', 'retired']
    return (
      <View className="flex-row gap-2">
        {filters.map((f) => (
          <Chip key={f} selected={active === f} onPress={() => setActive(f)}>
            {f === 'in-scene' ? 'In scene' : f.charAt(0).toUpperCase() + f.slice(1)}
          </Chip>
        ))}
      </View>
    )
  },
  play: async () => {
    await expect(screen.getByText('Staged').parentElement).toHaveClass('group')
  },
}

export const Disabled: Story = {
  render: () => (
    <View className="flex-row gap-2">
      <Chip disabled disabledReason="A run is in progress." onPress={() => {}}>
        Disabled, off
      </Chip>
      <Chip disabled selected onPress={() => {}}>
        Disabled, on
      </Chip>
    </View>
  ),
  play: async () => {
    const chip = screen.getByRole('button', { name: 'Disabled, off' })
    await expect(chip.closest('[title]')).toHaveAttribute('title', 'A run is in progress.')
  },
}

export const ThemeMatrix: Story = {
  render: () => (
    <View className="gap-4">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only.
          dataSet={{ theme: t.id }}
          className="rounded-md bg-bg-base p-3"
          style={{ width: 360 }}
        >
          <Text variant="muted" size="sm" className="mb-2">
            {t.name}
          </Text>
          <View className="flex-row gap-2">
            <Chip selected onPress={() => {}}>
              All
            </Chip>
            <Chip onPress={() => {}}>Active</Chip>
            <Chip onPress={() => {}}>Staged</Chip>
            <Chip onPress={() => {}}>Retired</Chip>
          </View>
        </View>
      ))}
    </View>
  ),
}

const COLOUR_TONES: readonly Exclude<ChipTone, 'neutral'>[] = [
  'success',
  'info',
  'warning',
  'danger',
]

const PRESS_CLASSES = [
  'group',
  'cursor-pointer',
  'active:opacity-90',
  'hover:opacity-90',
  'active:bg-tint-press',
  'hover:bg-tint-hover',
]

function expectStatic(label: HTMLElement) {
  for (const name of PRESS_CLASSES) expect(label.parentElement).not.toHaveClass(name)
  expect(label).not.toHaveClass('group-hover:text-fg-primary')
}

function expectFilledPress(chip: HTMLElement, label: HTMLElement) {
  expect(chip).toHaveAttribute('aria-pressed', 'true')
  expect(chip).toHaveClass('group', 'active:opacity-90', 'hover:opacity-90')
  expect(chip).not.toHaveClass('hover:bg-tint-hover')
  expect(label).not.toHaveClass('group-hover:text-fg-primary')
}

function expectOutlinedPress(chip: HTMLElement, label: HTMLElement) {
  expect(chip).toHaveAttribute('aria-pressed', 'false')
  expect(chip).toHaveClass('bg-bg-base', 'border-border-strong')
  expect(chip).toHaveClass('group', 'active:bg-tint-press', 'hover:bg-tint-hover')
  expect(chip).not.toHaveClass('hover:opacity-90')
  expect(label).toHaveClass('text-fg-muted', 'group-hover:text-fg-primary')
}

/**
 * A colour tone fills with its token and `-fg` pair when selected or static; an unselected
 * pressable chip keeps the neutral outline in every tone. Neutral is the look above, unchanged.
 */
export const Tones: Story = {
  render: () => (
    <View className="gap-2">
      {COLOUR_TONES.map((tone) => (
        <View key={tone} className="flex-row gap-2">
          <Chip tone={tone}>{`${tone} static`}</Chip>
          <Chip tone={tone} selected onPress={() => {}}>
            {`${tone} on`}
          </Chip>
          <Chip tone={tone} onPress={() => {}}>
            {`${tone} off`}
          </Chip>
          <Chip tone={tone}>
            <Text>{`${tone} element`}</Text>
          </Chip>
        </View>
      ))}
      <View className="flex-row gap-2">
        <Chip tone="neutral">neutral static</Chip>
        <Chip tone="neutral" selected onPress={() => {}}>
          neutral on
        </Chip>
        <Chip tone="neutral" onPress={() => {}}>
          neutral off
        </Chip>
      </View>
      <View className="flex-row gap-2">
        <Chip>default static</Chip>
        <Chip selected onPress={() => {}}>
          default on
        </Chip>
        <Chip onPress={() => {}}>default off</Chip>
        <Chip disabled onPress={() => {}}>
          default disabled
        </Chip>
      </View>
    </View>
  ),
  play: async () => {
    for (const tone of COLOUR_TONES) {
      const staticLabel = screen.getByText(`${tone} static`)
      expect(staticLabel.parentElement).toHaveClass(`bg-${tone}`, `border-${tone}`)
      expect(staticLabel).toHaveClass(`text-${tone}-fg`)
      expectStatic(staticLabel)
      expect(screen.getByText(`${tone} element`)).toHaveClass(`text-${tone}-fg`)

      const on = screen.getByRole('button', { name: `${tone} on` })
      const onLabel = within(on).getByText(`${tone} on`)
      expect(on).toHaveClass(`bg-${tone}`, `border-${tone}`)
      expect(onLabel).toHaveClass(`text-${tone}-fg`)
      expectFilledPress(on, onLabel)

      const off = screen.getByRole('button', { name: `${tone} off` })
      expect(off).not.toHaveClass(`bg-${tone}`)
      expect(off).not.toHaveClass(`border-${tone}`)
      expectOutlinedPress(off, within(off).getByText(`${tone} off`))
    }
    // Neutral, named or by default, keeps the look above: static stays outlined, selected inverts.
    for (const name of ['neutral', 'default']) {
      const staticLabel = screen.getByText(`${name} static`)
      expect(staticLabel.parentElement).toHaveClass('bg-bg-base', 'border-border-strong')
      expect(staticLabel).toHaveClass('text-fg-muted')
      expectStatic(staticLabel)

      const on = screen.getByRole('button', { name: `${name} on` })
      const onLabel = within(on).getByText(`${name} on`)
      expect(on).toHaveClass('bg-fg-primary', 'border-fg-primary')
      expect(onLabel).toHaveClass('text-bg-base')
      expectFilledPress(on, onLabel)

      const off = screen.getByRole('button', { name: `${name} off` })
      expectOutlinedPress(off, within(off).getByText(`${name} off`))
    }
    expect(screen.getByRole('button', { name: 'default disabled' })).toHaveClass(
      'opacity-50',
      'cursor-not-allowed',
      'pointer-events-none',
    )
  },
}

export const TonesThemeMatrix: Story = {
  render: () => (
    <View className="gap-4">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only.
          dataSet={{ theme: t.id }}
          className="gap-2 rounded-md bg-bg-base p-3"
          style={{ width: 360 }}
        >
          <Text variant="muted" size="sm">
            {t.name}
          </Text>
          {COLOUR_TONES.map((tone) => (
            <View key={tone} className="flex-row gap-2">
              <Chip tone={tone}>{tone}</Chip>
              <Chip tone={tone} selected onPress={() => {}}>
                On
              </Chip>
              <Chip tone={tone} onPress={() => {}}>
                Off
              </Chip>
            </View>
          ))}
        </View>
      ))}
    </View>
  ),
}
