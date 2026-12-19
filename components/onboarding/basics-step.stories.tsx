import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View, type ViewStyle } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { OnboardingBasics } from '@/lib/actions'
import { __addTestUiLanguage, __resetUiLanguages, appliedUiLanguage, t } from '@/lib/i18n'
import { themeDisplayName, themes } from '@/lib/themes'

import { BasicsStep } from './basics-step'
import { OnboardingShell } from './onboarding-shell'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const FRAME: ViewStyle = { height: 720 }
const PICKED_THEME = themes[0]!
const NOOP = () => {}

const LABEL = {
  language: t('common:languagePicker.label'),
  theme: t('settings:appearance.theme.label'),
  density: t('settings:appearance.density.label'),
}

const languageTrigger = () => screen.getByRole('button', { name: LABEL.language })
const themeTrigger = () => screen.getByRole('button', { name: LABEL.theme })
const densityGroup = () => screen.getByRole('radiogroup', { name: LABEL.density })
const next = () => screen.getByRole('button', { name: t('onboarding:shell.next') })
const isDisabled = (element: HTMLElement) =>
  element.hasAttribute('disabled') ||
  element.getAttribute('aria-disabled') === 'true' ||
  element.hasAttribute('data-disabled')

async function dropdownClosed() {
  await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument(), WAIT)
  await waitFor(() => expect(document.body.style.pointerEvents).toBe(''), WAIT)
}

type HarnessProps = {
  onCommit: (basics: OnboardingBasics) => void
  onLanguageChange: (code: string) => void
  focusLanguage?: boolean
  disabled?: boolean
}

/** The container's side: Step 1's picks held in memory, handed on at the shell's Next alone. */
function Step1Harness({ onCommit, onLanguageChange, focusLanguage, disabled }: HarnessProps) {
  const [basics, setBasics] = useState<OnboardingBasics>(() => ({
    themeId: 'system',
    density: 'default',
    uiLanguage: appliedUiLanguage(),
  }))
  return (
    <OnboardingShell step={1} primary="next" onPrimary={() => onCommit(basics)} onSkip={NOOP}>
      <BasicsStep
        basics={basics}
        onLanguageChange={onLanguageChange}
        onThemeChange={(themeId) => setBasics((current) => ({ ...current, themeId }))}
        onDensityChange={(density) => setBasics((current) => ({ ...current, density }))}
        focusLanguage={focusLanguage}
        disabled={disabled}
      />
    </OnboardingShell>
  )
}

const meta: Meta<typeof Step1Harness> = {
  title: 'Compounds/Onboarding/BasicsStep',
  component: Step1Harness,
  parameters: {
    layout: 'fullscreen',
    // No built-in key is 360 px wide, and an unknown key silently falls back to desktop.
    viewport: {
      options: {
        phone360: {
          name: 'Phone 360',
          styles: { width: '360px', height: '800px' },
          type: 'mobile',
        },
      },
    },
  },
  args: { onCommit: fn(), onLanguageChange: fn() },
  // A second language through the test seam: only `en` ships.
  beforeEach: () => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
    return () => {
      __resetUiLanguages()
    }
  },
  decorators: [
    (Story) => (
      <>
        <View style={FRAME}>
          <Story />
        </View>
        <TierMark />
      </>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof Step1Harness>

/** Canon's heading, intro and three rows, opening on the applied language and the defaults. */
export const ThreeRows: Story = {
  play: async () => {
    expect(screen.getByRole('heading', { name: t('onboarding:basics.title') })).toBeInTheDocument()
    expect(screen.getByText(t('onboarding:basics.intro'))).toBeInTheDocument()
    expect(languageTrigger()).toHaveTextContent(/English \(en\)/)
    expect(themeTrigger()).toHaveTextContent(/System/)
    expect(within(densityGroup()).getByRole('radio', { name: /^Default/ })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  },
}

/** Picks stay in memory: nothing is handed on until Next, which hands on all three. */
export const NextHandsOnTheThreePicks: Story = {
  play: async ({ args }) => {
    await userEvent.click(themeTrigger())
    await userEvent.click(
      await screen.findByRole('option', { name: themeDisplayName(PICKED_THEME.id) }),
    )
    await dropdownClosed()
    await userEvent.click(
      within(densityGroup()).getByRole('radio', {
        name: t('settings:appearance.density.compact'),
      }),
    )
    await waitFor(
      () => expect(themeTrigger()).toHaveTextContent(themeDisplayName(PICKED_THEME.id)),
      WAIT,
    )
    expect(args.onCommit).not.toHaveBeenCalled()
    expect(args.onLanguageChange).not.toHaveBeenCalled()

    await userEvent.click(next())

    expect(args.onCommit).toHaveBeenCalledTimes(1)
    expect(args.onCommit).toHaveBeenCalledWith({
      themeId: PICKED_THEME.id,
      density: 'compact',
      uiLanguage: 'en',
    })
  },
}

/** A language pick reaches `onLanguageChange` with its code; nothing is handed on. */
export const PickingALanguage: Story = {
  play: async ({ args }) => {
    await userEvent.click(languageTrigger())
    await userEvent.click(await screen.findByRole('option', { name: 'Deutsch (de)' }))

    await waitFor(() => expect(args.onLanguageChange).toHaveBeenCalledWith('de'), WAIT)
    expect(args.onLanguageChange).toHaveBeenCalledTimes(1)
    expect(args.onCommit).not.toHaveBeenCalled()
    await dropdownClosed()
  },
}

/** A mount that took a language hand-off focuses the language trigger (I14). */
export const FocusesTheLanguageTrigger: Story = {
  args: { focusLanguage: true },
  play: async () => {
    await waitFor(() => expect(languageTrigger()).toHaveFocus(), WAIT)
  },
}

/** Without a hand-off nothing takes focus. */
export const NoFocusWithoutAHandOff: Story = {
  play: async () => {
    // Past the zero timeout the focus waits on.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(languageTrigger()).not.toHaveFocus()
  },
}

/** `disabled` holds all three controls. */
export const Disabled: Story = {
  args: { disabled: true },
  play: async () => {
    expect(isDisabled(languageTrigger())).toBe(true)
    expect(isDisabled(themeTrigger())).toBe(true)
    const radios = within(densityGroup()).getAllByRole('radio')
    expect(radios).toHaveLength(4)
    for (const radio of radios) expect(isDisabled(radio)).toBe(true)
  },
}

/** Phone at 360 px: each label still sits beside its control (Mobile expression). */
export const Phone: Story = {
  globals: { viewport: { value: 'phone360' } },
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => {
      const label = screen.getByText(LABEL.language).getBoundingClientRect()
      const control = languageTrigger().getBoundingClientRect()
      expect(label.right).toBeLessThanOrEqual(control.left)
      expect(
        Math.abs(label.top + label.height / 2 - (control.top + control.height / 2)),
      ).toBeLessThanOrEqual(2)
    }, WAIT)
  },
}
