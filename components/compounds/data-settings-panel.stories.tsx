import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, within } from 'storybook/test'

import { t } from '@/lib/i18n'

import { DataSettingsPanel } from './data-settings-panel'

const meta: Meta<typeof DataSettingsPanel> = {
  title: 'Compounds/DataSettingsPanel',
  component: DataSettingsPanel,
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <View style={{ width: 420 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof DataSettingsPanel>

const ACTIONS = ['backup', 'restore', 'exportAll'] as const

// Three disabled actions with their copy; no backup timestamp until M9.3 has one to show.
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    for (const action of ACTIONS) {
      const button = canvas.getByRole('button', { name: t(`settings:data.${action}.label`) })
      await expect(button).toHaveAttribute('aria-disabled', 'true')
      await expect(canvas.getByText(t(`settings:data.${action}.description`))).toBeVisible()
    }
    expect(canvas.getAllByRole('button')).toHaveLength(ACTIONS.length)
    expect(canvas.queryByText(/Latest/)).toBeNull()
  },
}
