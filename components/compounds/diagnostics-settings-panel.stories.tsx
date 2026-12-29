import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { t } from '@/lib/i18n'

import { DiagnosticsSettingsPanel } from './diagnostics-settings-panel'

const meta: Meta<typeof DiagnosticsSettingsPanel> = {
  title: 'Compounds/DiagnosticsSettingsPanel',
  component: DiagnosticsSettingsPanel,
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
type Story = StoryObj<typeof DiagnosticsSettingsPanel>

const masterSwitch = () =>
  screen.getByRole('switch', { name: t('settings:diagnostics.enableLabel') })
const debugSwitch = () => screen.getByRole('switch', { name: t('settings:diagnostics.debugLabel') })

// With no story to name, the copy stands alone.
async function expectProbeCopyWithoutLink(canvasElement: HTMLElement) {
  const canvas = within(canvasElement)
  await expect(
    canvas.getByRole('heading', { name: t('settings:diagnostics.probeTitle') }),
  ).toBeVisible()
  await expect(canvas.getByText(t('settings:diagnostics.probeBody'))).toBeVisible()
  expect(canvas.queryByRole('link')).toBeNull()
}

// Master off → debug row disabled; toggling master fires the handler with `true`.
export const MasterOff: Story = {
  args: { enabled: false, debugEnabled: false, onToggleEnabled: fn(), onToggleDebug: fn() },
  play: async ({ args, canvasElement }) => {
    const master = masterSwitch()
    await expect(master).toHaveAttribute('aria-checked', 'false')
    await expect(master).not.toHaveAttribute('aria-disabled', 'true')
    await expect(screen.getByText(t('settings:diagnostics.enableHint'))).toBeVisible()
    await expect(debugSwitch()).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(master)
    await waitFor(() => expect(args.onToggleEnabled).toHaveBeenCalledWith(true))
    await expectProbeCopyWithoutLink(canvasElement)
  },
}

// Master on → debug row enabled; toggling it fires the handler with `true`.
export const MasterOn: Story = {
  args: { enabled: true, debugEnabled: false, onToggleEnabled: fn(), onToggleDebug: fn() },
  play: async ({ args, canvasElement }) => {
    const debug = debugSwitch()
    await expect(debug).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(debug)
    await waitFor(() => expect(args.onToggleDebug).toHaveBeenCalledWith(true))
    await expectProbeCopyWithoutLink(canvasElement)
  },
}

// A dev build with the stored flag off: master checked and locked, debug unlocked.
export const DevForced: Story = {
  args: {
    enabled: false,
    debugEnabled: false,
    forcedOn: true,
    onToggleEnabled: fn(),
    onToggleDebug: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const forcedHint = t('settings:diagnostics.forcedHint')
    const master = masterSwitch()
    await expect(master).toHaveAttribute('aria-checked', 'true')
    await expect(master).toHaveAttribute('aria-disabled', 'true')
    await expect(screen.getByText(forcedHint)).toBeVisible()
    expect(screen.queryByText(t('settings:diagnostics.enableHint'))).toBeNull()
    await expect(screen.getByTitle(forcedHint)).toContainElement(master)

    const debug = debugSwitch()
    await expect(debug).not.toHaveAttribute('aria-disabled', 'true')
    // Past user-event's pointer-events check, so only the disabled wiring stops the press.
    await userEvent.click(master, { pointerEventsCheck: 0 })
    await userEvent.click(debug)
    await waitFor(() => expect(args.onToggleDebug).toHaveBeenCalledWith(true))
    expect(args.onToggleEnabled).not.toHaveBeenCalled()

    await expectProbeCopyWithoutLink(canvasElement)
  },
}

const STORY_TITLE = 'The Veilstone Courier'
const TOUCH_FLOOR = '44px'
const probeLink = () =>
  screen.getByRole('link', { name: t('settings:diagnostics.probeLink', { title: STORY_TITLE }) })

// The master is off here on purpose: the link shows all the same.
export const LinksToItsStory: Story = {
  args: {
    enabled: false,
    debugEnabled: false,
    onToggleEnabled: fn(),
    onToggleDebug: fn(),
    probeStory: { title: STORY_TITLE, onOpen: fn() },
  },
  play: async ({ args, canvasElement }) => {
    await expect(within(canvasElement).getByText(t('settings:diagnostics.probeBody'))).toBeVisible()
    const label = getComputedStyle(within(probeLink()).getByText(/Veilstone|Story Settings/))
    // default-light's --fg-primary.
    await expect(label.color).toBe('rgb(10, 10, 10)')
    await expect(label.textDecorationLine).toBe('underline')
    await userEvent.click(probeLink())
    await waitFor(() => expect(args.probeStory?.onOpen).toHaveBeenCalledTimes(1))
    probeLink().focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.probeStory?.onOpen).toHaveBeenCalledTimes(2))
  },
}

export const LinksToItsStoryPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  args: LinksToItsStory.args,
  play: async () => {
    await waitFor(() => expect(getComputedStyle(probeLink()).minHeight).toBe(TOUCH_FLOOR))
  },
}

/** A title with no break wraps inside the pane. */
export const UnbrokenTitleStaysInThePane: Story = {
  globals: { viewport: { value: 'phone390' } },
  args: {
    ...LinksToItsStory.args,
    probeStory: { title: `${'Unbroken'.repeat(10)}y`, onOpen: fn() },
  },
  play: async () => {
    const link = screen.getByRole('link')
    const pane = link.parentElement!
    await expect(link.getBoundingClientRect().right).toBeLessThanOrEqual(
      pane.getBoundingClientRect().right,
    )
    await expect(link.scrollWidth).toBeLessThanOrEqual(link.clientWidth)
  },
}

// Live state — both toggles drive local state (visual + manual reference).
export const Interactive: Story = {
  render: () => {
    const [enabled, setEnabled] = useState(false)
    const [debug, setDebug] = useState(false)
    return (
      <DiagnosticsSettingsPanel
        enabled={enabled}
        debugEnabled={debug}
        onToggleEnabled={setEnabled}
        onToggleDebug={setDebug}
      />
    )
  },
}
