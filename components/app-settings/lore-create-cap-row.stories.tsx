import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { t } from '@/lib/i18n'

import { LoreCreateCapRow } from './lore-create-cap-row'

/** Holds the value between steps, as the panel's draft does. */
function Harness({ value: initial, onChange }: ComponentProps<typeof LoreCreateCapRow>) {
  const [value, setValue] = useState(initial)
  return (
    <View className="rounded-md bg-bg-base p-4" style={{ width: 720 }}>
      <LoreCreateCapRow
        value={value}
        onChange={(next) => {
          onChange(next)
          setValue(next)
        }}
      />
    </View>
  )
}

const COPY = {
  heading: t('settings:storyDefaults.limits.heading'),
  hint: t('settings:storyDefaults.limits.hint'),
  label: t('settings:storyDefaults.limits.loreCreates'),
  caption: t('settings:storyDefaults.limits.loreCreatesCaption'),
  decrement: t('settings:storyDefaults.limits.decrement'),
  increment: t('settings:storyDefaults.limits.increment'),
}

const cap = () => within(screen.getByTestId('lore-create-cap'))
const capValue = () => cap().getByText(/^\d+$/).textContent
const decrement = () => cap().getByRole('button', { name: COPY.decrement })
const increment = () => cap().getByRole('button', { name: COPY.increment })

const meta: Meta<typeof Harness> = {
  title: 'Compounds/AppSettings/LoreCreateCapRow',
  component: Harness,
  parameters: { layout: 'padded' },
  args: { value: 3, onChange: fn() },
}

export default meta
type Story = StoryObj<typeof Harness>

export const Default: Story = {
  play: async () => {
    const limits = within(screen.getByTestId('app-wide-limits'))
    expect(limits.getByText(COPY.heading)).toBeInTheDocument()
    expect(limits.getByText(COPY.hint)).toBeInTheDocument()
    expect(limits.getByText(COPY.label)).toBeInTheDocument()
    expect(limits.getByText(COPY.caption)).toBeInTheDocument()
    expect(screen.getByTestId('lore-create-cap')).toHaveAccessibleName(COPY.label)
    expect(capValue()).toBe('3')
    expect(decrement()).toBeEnabled()
    expect(increment()).toBeEnabled()
  },
}

export const StopsAtZero: Story = {
  args: { value: 1, onChange: fn() },
  play: async ({ args }) => {
    await userEvent.click(decrement())
    await waitFor(() => expect(capValue()).toBe('0'))
    expect(args.onChange).toHaveBeenLastCalledWith(0)
    expect(decrement()).toBeDisabled()
    expect(increment()).toBeEnabled()
  },
}

export const StopsAtTwenty: Story = {
  args: { value: 19, onChange: fn() },
  play: async ({ args }) => {
    await userEvent.click(increment())
    await waitFor(() => expect(capValue()).toBe('20'))
    expect(args.onChange).toHaveBeenLastCalledWith(20)
    expect(increment()).toBeDisabled()
    expect(decrement()).toBeEnabled()
  },
}
