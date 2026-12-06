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

const gapBetween = (above: Element, below: Element) =>
  below.getBoundingClientRect().top - above.getBoundingClientRect().bottom

/**
 * Android announces a live region whose content changes, not a node that appears, so the region
 * stands before the failure; empty, it leaves the stack's spacing as it is.
 */
export const ResetFailureLandsInStandingRegion: Story = {
  args: { onReset: unreadableReset() },
  play: async () => {
    const region = screen.getByRole('alert')
    await expect(region).toHaveAttribute('aria-live', 'assertive')
    await expect(region).toHaveTextContent('')
    const reset = screen.getByRole('button', { name: t('recovery.resetSettings') })
    const warning = screen.getByText(t('recovery.resetWarning'))
    const idleGap = gapBetween(reset, warning)

    await pressReset()
    await waitFor(() => expect(region).toHaveTextContent(t('recovery.resetFailed')))
    await expect(screen.getByRole('alert')).toBe(region)
    await expect(gapBetween(screen.getByText(t('recovery.resetFailed')), warning)).toBeCloseTo(
      idleGap,
      0,
    )
  },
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
