import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { t } from '@/lib/i18n'

import { DensityPicker } from './density-picker'

const group = () => screen.getByRole('radiogroup', { name: t('settings:appearance.density.label') })

const meta: Meta<typeof DensityPicker> = {
  title: 'Compounds/DensityPicker',
  component: DensityPicker,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: { value: 'default', onChange: fn() },
  decorators: [
    (Story) => (
      <View style={{ width: 360 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof DensityPicker>

/** `Default` first with its description, which makes the cascade render a radio group. */
export const DefaultWithItsDescription: Story = {
  play: async () => {
    const radios = within(group()).getAllByRole('radio')
    expect(radios).toHaveLength(4)
    expect(radios[0]).toHaveTextContent(/^Default/)
    expect(
      within(radios[0]!).getByText('Compact on desktop, Regular on phone and tablet'),
    ).toBeInTheDocument()
    expect(radios[0]).toHaveAttribute('aria-checked', 'true')
    expect(radios.slice(1).map((radio) => radio.textContent)).toEqual([
      'Compact',
      'Regular',
      'Comfortable',
    ])
  },
}

/** A pick reaches `onChange` as a density setting. */
export const PickReachesOnChange: Story = {
  play: async ({ args }) => {
    await userEvent.click(within(group()).getByRole('radio', { name: 'Comfortable' }))
    await waitFor(() => expect(args.onChange).toHaveBeenCalledWith('comfortable'))
  },
}
