import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { i18n, t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import type { DbBridge, DbProxyQuery } from '@/types/db-bridge'

import { ThemePicker } from './theme-picker'

const trigger = () => screen.getByRole('button', { name: t('settings:appearance.theme.label') })

const meta: Meta<typeof ThemePicker> = {
  title: 'Compounds/ThemePicker',
  component: ThemePicker,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: { value: 'system', onChange: fn() },
  decorators: [
    (Story) => (
      <View style={{ width: 320 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof ThemePicker>

/** `System` first, then the registry in its order, each named through the display-name helper. */
export const ListsSystemThenTheRegistry: Story = {
  play: async () => {
    await userEvent.click(trigger())
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      'System',
      'Default Light',
      'Default Dark',
      'Parchment',
      'Catppuccin Latte',
      'Catppuccin Mocha',
      'Tokyo Night',
      'Royal',
      'Cyberpunk',
      'Fallen Down',
      'Aventuras',
    ])
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument())
  },
}

/** A stored `'system'` shows `System`. */
export const ShowsSystemForSystem: Story = {
  args: { value: 'system' },
  play: async () => {
    expect(trigger()).toHaveTextContent(/^\s*System\s*$/)
  },
}

/** An id the registry doesn't hold shows `System`, which is how boot treats it. */
export const ShowsSystemForAnUnknownId: Story = {
  args: { value: 'no-such-theme' },
  play: async () => {
    expect(trigger()).toHaveTextContent(/^\s*System\s*$/)
  },
}

/** A `nameKey` theme's name comes through `t()`: a replaced string shows, which `theme.name` can't. */
export const NameKeyThroughT: Story = {
  args: { value: 'parchment' },
  // Before the first render, since t() reads the singleton at render; written back, never deleted,
  // so later stories in the same browser worker still read Parchment.
  beforeEach: () => {
    i18n.addResource('en', 'settings', 'themes.parchment', 'Pergamino')
    return () => {
      i18n.addResource('en', 'settings', 'themes.parchment', 'Parchment')
    }
  },
  play: async () => {
    expect(trigger()).toHaveTextContent(/^\s*Pergamino\s*$/)
  },
}

// Storybook has no bridge, so a write whose rejection is caught would pass unseen; this one
// records each call and resolves as the real one would.
function recordingBridge() {
  return {
    query: fn(async () => ({ rows: [] })),
    exec: fn(async () => {}),
    transaction: fn(async () => ({ ok: true as const })),
    batch: fn(async (queries: DbProxyQuery[]) => queries.map(() => ({ rows: [] }))),
  } satisfies DbBridge
}

let bridge: ReturnType<typeof recordingBridge>

/** A pick reaches `onChange` and nothing else: no database call, no store change. */
export const PickReachesOnChangeOnly: Story = {
  beforeEach: () => {
    const previous = window.aventurasDb
    bridge = recordingBridge()
    window.aventurasDb = bridge
    return () => {
      if (previous) window.aventurasDb = previous
      else delete window.aventurasDb
    }
  },
  play: async ({ args }) => {
    const before = appSettingsStore.getAppSettings().appearance
    await userEvent.click(trigger())
    await userEvent.click(await screen.findByRole('option', { name: 'Parchment' }))
    await waitFor(() => expect(args.onChange).toHaveBeenCalledWith('parchment'))
    expect(args.onChange).toHaveBeenCalledTimes(1)
    expect(appSettingsStore.getAppSettings().appearance).toBe(before)
    expect(bridge.transaction).not.toHaveBeenCalled()
    expect(bridge.batch).not.toHaveBeenCalled()
    expect(bridge.query).not.toHaveBeenCalled()
    expect(bridge.exec).not.toHaveBeenCalled()
  },
}
