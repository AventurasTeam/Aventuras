import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { t } from '@/lib/i18n'

import { AboutSettingsPanel } from './about-settings-panel'

// Literals, not the module's constants, so a wrong URL in the module fails here.
const REPOSITORY = 'https://github.com/AventurasTeam/Aventuras'
const LICENCE = 'https://github.com/AventurasTeam/Aventuras/blob/main/LICENSE.md'

const meta: Meta<typeof AboutSettingsPanel> = {
  title: 'Compounds/AboutSettingsPanel',
  component: AboutSettingsPanel,
  parameters: { layout: 'centered' },
  // Wider than FormRow's 640 px stacking point, so its first-frame guess and its measure agree.
  decorators: [
    (Story) => (
      <View style={{ width: 720 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof AboutSettingsPanel>

/** Desktop: the bridge gives a version, so the OS line carries it. Each link opens its own URL. */
export const DesktopWithOsVersion: Story = {
  args: { version: '1.0.0', osName: 'Linux', osVersion: '6.8.0-49-generic', onOpenUrl: fn() },
  play: async ({ args }) => {
    expect(await screen.findByText('1.0.0')).toBeInTheDocument()
    for (const label of [
      t('settings:about.version'),
      t('settings:about.os'),
      t('settings:about.licence'),
      t('settings:about.repository'),
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
    expect(
      screen.getByText(
        t('settings:about.osWithVersion', { name: 'Linux', version: '6.8.0-49-generic' }),
      ),
    ).toBeInTheDocument()

    for (const name of [REPOSITORY, t('settings:about.licenceName')]) {
      const label = getComputedStyle(within(screen.getByRole('link', { name })).getByText(name))
      // default-light's --fg-primary.
      await expect(label.color).toBe('rgb(10, 10, 10)')
      await expect(label.textDecorationLine).toBe('underline')
    }
    await userEvent.click(screen.getByRole('link', { name: REPOSITORY }))
    await waitFor(() => expect(args.onOpenUrl).toHaveBeenCalledWith(REPOSITORY))
    await userEvent.click(screen.getByRole('link', { name: t('settings:about.licenceName') }))
    await waitFor(() => expect(args.onOpenUrl).toHaveBeenLastCalledWith(LICENCE))
    expect(args.onOpenUrl).toHaveBeenCalledTimes(2)
  },
}

/** Enter on a focused link opens its URL, as a click does. */
export const EnterOpensALink: Story = {
  args: { version: '1.0.0', osName: 'Linux', osVersion: null, onOpenUrl: fn() },
  play: async ({ args }) => {
    ;(await screen.findByRole('link', { name: REPOSITORY })).focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onOpenUrl).toHaveBeenCalledWith(REPOSITORY))
    screen.getByRole('link', { name: t('settings:about.licenceName') }).focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onOpenUrl).toHaveBeenLastCalledWith(LICENCE))
    expect(args.onOpenUrl).toHaveBeenCalledTimes(2)
  },
}

/** The browser web export has no OS version: the line is the name alone, nothing appended. */
export const BrowserNameOnly: Story = {
  args: {
    version: '1.0.0',
    osName: t('settings:about.osName.web'),
    osVersion: null,
    onOpenUrl: fn(),
  },
  play: async () => {
    const os = await screen.findByText(t('settings:about.osName.web'))
    expect(os.textContent).toBe(t('settings:about.osName.web'))
    expect(screen.queryByText(/null/)).toBeNull()
  },
}
