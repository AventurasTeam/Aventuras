import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View, type ViewStyle } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { OnboardingProviderType } from '@/lib/actions'
import { resolveStoredUiLanguage, t } from '@/lib/i18n'

import { initialOnboardingState, type OnboardingState } from './onboarding-machine'
import { OnboardingShell } from './onboarding-shell'
import { ProviderTypeStep } from './provider-type-step'
import { wizardChrome, type InstalledListing } from './wizard-chrome'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const FRAME: ViewStyle = { height: 720 }
const NOOP = () => {}
// Written out rather than read from ONBOARDING_PROVIDER_TYPES: that constant's order is under test.
const CANON_ORDER = ['openrouter', 'nanogpt', 'nvidia-nim', 'openai-compatible'] as const
const OPENING: OnboardingState = initialOnboardingState(
  { themeId: 'system', density: 'default', uiLanguage: resolveStoredUiLanguage('en') },
  null,
)
const LISTED: InstalledListing = { installed: [], listingFailed: false }

const TITLE = t('onboarding:providerType.title')
const EXTRA_SETUP = t('onboarding:providerType.extraSetup')
const typeName = (type: OnboardingProviderType) => t(`settings:providers.types.${type}`)
const group = () => screen.getByRole('radiogroup', { name: TITLE })
const cards = () => within(group()).getAllByRole('radio')
const next = () => screen.getByRole('button', { name: t('onboarding:shell.next') })
const otherProviders = () =>
  screen.getByRole('link', { name: t('onboarding:providerType.otherProviders') })
const isDisabled = (element: HTMLElement) =>
  element.hasAttribute('disabled') ||
  element.getAttribute('aria-disabled') === 'true' ||
  element.hasAttribute('data-disabled')

type HarnessProps = {
  onNext: (type: OnboardingProviderType) => void
  onOtherProviders: () => void
  disabled?: boolean
}

/** The container's side: the pick held in memory, `Next` held until there is one. */
function Step2Harness({ onNext, onOtherProviders, disabled }: HarnessProps) {
  const [type, setType] = useState<OnboardingProviderType | null>(null)
  const { primaryDisabled } = wizardChrome(
    { ...OPENING, step: 2, provider: type === null ? null : { type, id: 'prov_story' } },
    LISTED,
  )
  return (
    <OnboardingShell
      step={2}
      primaryDisabled={primaryDisabled}
      onPrimary={() => {
        if (type !== null) onNext(type)
      }}
      onSkip={NOOP}
      onBack={NOOP}
    >
      <ProviderTypeStep
        value={type}
        onChange={setType}
        onOtherProviders={onOtherProviders}
        disabled={disabled}
      />
    </OnboardingShell>
  )
}

const meta: Meta<typeof Step2Harness> = {
  title: 'Compounds/Onboarding/ProviderTypeStep',
  component: Step2Harness,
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
  args: { onNext: fn(), onOtherProviders: fn() },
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
type Story = StoryObj<typeof Step2Harness>

/** The four types in canon's order, each with its line; only OpenAI-compatible warns. */
export const FourTypesInOrder: Story = {
  play: async () => {
    const shown = cards()
    expect(shown).toHaveLength(CANON_ORDER.length)
    CANON_ORDER.forEach((type, index) => {
      const card = shown[index]!
      expect(card.textContent?.startsWith(typeName(type))).toBe(true)
      expect(card).toHaveTextContent(t(`onboarding:providerType.descriptions.${type}`))
      expect(card).toHaveAttribute('aria-checked', 'false')
    })
    expect(shown[3]).toHaveTextContent(EXTRA_SETUP)
    for (const card of shown.slice(0, 3)) expect(card).not.toHaveTextContent(EXTRA_SETUP)
  },
}

/** `Next` waits for a pick, then hands on the type picked. */
export const NextNeedsAPick: Story = {
  play: async ({ args }) => {
    expect(isDisabled(next())).toBe(true)

    await userEvent.click(cards()[1]!)
    await waitFor(() => expect(isDisabled(next())).toBe(false), WAIT)
    await userEvent.click(next())

    expect(args.onNext).toHaveBeenCalledTimes(1)
    expect(args.onNext).toHaveBeenCalledWith('nanogpt')
  },
}

/** The footer link is an exit: it reaches `onOtherProviders` and hands no type on. */
export const OtherProvidersExits: Story = {
  play: async ({ args }) => {
    const label = within(otherProviders()).getByText(t('onboarding:providerType.otherProviders'))
    // default-light's --fg-primary.
    await expect(getComputedStyle(label).color).toBe('rgb(10, 10, 10)')
    // A real pointer: synthetic events don't set :hover. Outside Vitest there is none.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser != null) {
      await browser.userEvent.hover(otherProviders())
      await waitFor(() =>
        expect(getComputedStyle(otherProviders()).backgroundColor).toMatch(/ \/ 0\.12\)$/),
      )
      await expect(getComputedStyle(otherProviders()).opacity).toBe('1')
      await browser.userEvent.unhover(otherProviders())
    }
    await userEvent.click(otherProviders())

    expect(args.onOtherProviders).toHaveBeenCalledTimes(1)
    expect(args.onNext).not.toHaveBeenCalled()
  },
}

/** `disabled` holds the cards and the link. */
export const Disabled: Story = {
  args: { disabled: true },
  play: async () => {
    for (const card of cards()) expect(isDisabled(card)).toBe(true)
    expect(isDisabled(otherProviders())).toBe(true)
  },
}

/** Phone at 360 px: the cards stack at the body's width. */
export const Phone: Story = {
  globals: { viewport: { value: 'phone360' } },
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => {
      const width = Math.round(group().getBoundingClientRect().width)
      const boxes = cards().map((card) => card.getBoundingClientRect())
      for (const box of boxes) expect(Math.round(box.width)).toBe(width)
      boxes.slice(1).forEach((box, index) => {
        expect(box.top).toBeGreaterThanOrEqual(boxes[index]!.bottom)
      })
    }, WAIT)
  },
}
