import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import type { SettingsResetOutcome } from '@/lib/boot'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'

import { SettingsRecoveryScreen } from './settings-recovery-screen'

const meta = {
  title: 'Shells/SettingsRecoveryScreen',
  component: SettingsRecoveryScreen,
  parameters: { layout: 'fullscreen' },
  args: { onReset: fn(async (): Promise<SettingsResetOutcome> => 'ready') },
} satisfies Meta<typeof SettingsRecoveryScreen>

export default meta
type Story = StoryObj<typeof meta>

const TABLET = { viewport: { value: 'tablet' } }
const PHONE = { viewport: { value: 'phone390' } }

// One fresh mock per story: a story spread into a tier variant must not share its call count.
const pendingReset = () => fn(() => new Promise<SettingsResetOutcome>(() => {}))
const rejectedReset = () =>
  fn((): Promise<SettingsResetOutcome> => Promise.reject(new Error('disk I/O error')))
const unreadableReset = () => fn(async (): Promise<SettingsResetOutcome> => 'still-unreadable')

const silenceErrorLog = () => {
  const log = spyOn(logger, 'error').mockImplementation(() => {})
  return () => log.mockRestore()
}

// A pending button also holds the spinner, so its accessible name isn't the label alone.
function buttonHolding(label: string): HTMLElement {
  const button = screen.getByText(label).closest('button')
  if (button == null) throw new Error(`No button holds "${label}"`)
  return button
}

async function pressReset(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: t('recovery.resetSettings') }))
}

// The error line shows, and Reset is back, enabled, and runs the reset again.
async function expectFailedAndRetryable(onReset: unknown): Promise<void> {
  await expect(await screen.findByText(t('recovery.resetFailed'))).toBeInTheDocument()
  const reset = screen.getByRole('button', { name: t('recovery.resetSettings') })
  await expect(reset).toBeEnabled()
  await userEvent.click(reset)
  await waitFor(() => expect(onReset).toHaveBeenCalledTimes(2))
}

export const Default: Story = {}

export const ResetPending: Story = {
  args: { onReset: pendingReset() },
  play: async ({ args }) => {
    await pressReset()
    const button = await waitFor(() => buttonHolding(t('recovery.resetting')))
    await expect(button).toBeDisabled()
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(within(button).getByRole('progressbar')).toBeInTheDocument()
    await expect(screen.queryByText(t('recovery.resetFailed'))).toBeNull()
    await expect(args.onReset).toHaveBeenCalledTimes(1)
  },
}

export const ResetPendingPhone: Story = {
  ...ResetPending,
  args: { onReset: pendingReset() },
  globals: PHONE,
}

export const ResetFailsByRejection: Story = {
  args: { onReset: rejectedReset() },
  beforeEach: silenceErrorLog,
  play: async ({ args }) => {
    await pressReset()
    await expectFailedAndRetryable(args.onReset)
    await expect(logger.error).toHaveBeenCalledWith('bootstrap.settings_reset_failed', {
      error: 'disk I/O error',
    })
  },
}

export const ResetFailsByRejectionTablet: Story = {
  ...ResetFailsByRejection,
  args: { onReset: rejectedReset() },
  globals: TABLET,
}

export const ResetFailsByRejectionPhone: Story = {
  ...ResetFailsByRejection,
  args: { onReset: rejectedReset() },
  globals: PHONE,
}

// Nothing threw, so the screen logs nothing: the store's re-read already logged the parse failure.
export const ResetLeavesSettingsUnreadable: Story = {
  args: { onReset: unreadableReset() },
  beforeEach: silenceErrorLog,
  play: async ({ args }) => {
    await pressReset()
    await expectFailedAndRetryable(args.onReset)
    await expect(logger.error).not.toHaveBeenCalled()
  },
}
