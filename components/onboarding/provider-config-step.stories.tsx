import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { Linking } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { OnboardingProviderType } from '@/lib/actions'
import type { TestProviderResult } from '@/lib/ai'
import { resolveStoredUiLanguage, t } from '@/lib/i18n'

import {
  initialOnboardingState,
  type OnboardingState,
  type ProviderFields,
} from './onboarding-machine'
import { OnboardingShell } from './onboarding-shell'
import { ProviderConfigStep, type ProviderConfigStepProps } from './provider-config-step'
import { providerFieldFaults } from './provider-step'
import { wizardChrome, type InstalledListing } from './wizard-chrome'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE_360 = { viewport: { value: 'phone360' } }
const TOUCH_FLOOR = '44px'
const NO_FIELDS: ProviderFields = { apiKey: '', endpoint: '' }
const A_KEY: ProviderFields = { apiKey: 'sk-or-v1-0000000000000001', endpoint: '' }
const OPENING: OnboardingState = initialOnboardingState(
  { themeId: 'system', density: 'default', uiLanguage: resolveStoredUiLanguage('en') },
  null,
)
const LISTED: InstalledListing = { installed: [], listingFailed: false }

const typeName = (type: OnboardingProviderType) => t(`settings:providers.types.${type}`)
const keyLinkName = (type: OnboardingProviderType) =>
  t('onboarding:providerConfig.keyLink', { provider: typeName(type) })
const button = (name: string) => screen.getByRole('button', { name })
// The shell's own error region follows the step's in the document.
const stepErrorRegion = async () => (await screen.findAllByRole('alert', {}, WAIT))[0]

type Step3Props = {
  type: OnboardingProviderType
  initialFields?: ProviderFields
  check?: ProviderConfigStepProps['check']
  /** What `Test` lands on; without one it stays running. */
  testResult?: TestProviderResult
  onTest: () => void
  onRetry: () => void
  onNext: () => void
  onSkip: () => void
  onBack: () => void
}

function Step3({
  type,
  initialFields = NO_FIELDS,
  check = { status: 'idle' },
  testResult,
  onTest,
  onRetry,
  onNext,
  onSkip,
  onBack,
}: Step3Props) {
  const [fields, setFields] = useState(initialFields)
  const [test, setTest] = useState<ProviderConfigStepProps['test']>({ status: 'idle' })
  const [checkState, setCheckState] = useState(check)
  const faults = providerFieldFaults(type, fields)
  const { primaryDisabled } = wizardChrome(
    { ...OPENING, step: 3, provider: { type, id: 'prov_story' }, fields },
    LISTED,
  )
  return (
    <OnboardingShell
      step={3}
      onPrimary={onNext}
      primaryDisabled={primaryDisabled}
      onSkip={onSkip}
      onBack={onBack}
    >
      <ProviderConfigStep
        type={type}
        fields={fields}
        faults={faults}
        onFieldsChange={(patch) => {
          setFields((current) => ({ ...current, ...patch }))
          setTest({ status: 'idle' })
        }}
        test={test}
        onTest={() => {
          onTest()
          setTest(
            testResult === undefined
              ? { status: 'running' }
              : { status: 'done', result: testResult },
          )
        }}
        check={checkState}
        onRetry={() => {
          onRetry()
          setCheckState({ status: 'running' })
        }}
      />
    </OnboardingShell>
  )
}

const meta: Meta<typeof Step3> = {
  title: 'Compounds/Onboarding/ProviderConfigStep',
  component: Step3,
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
  decorators: [
    (Story) => (
      <>
        <Story />
        <TierMark />
      </>
    ),
  ],
  args: {
    type: 'openrouter',
    onTest: fn(),
    onRetry: fn(),
    onNext: fn(),
    onSkip: fn(),
    onBack: fn(),
  },
}

export default meta
type Story = StoryObj<typeof Step3>

/** Opens the link and returns the one URL it handed the OS. */
async function pressKeyLink(type: OnboardingProviderType): Promise<unknown> {
  const open = spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  try {
    await userEvent.click(await screen.findByRole('link', { name: keyLinkName(type) }, WAIT))
    await expect(open).toHaveBeenCalledTimes(1)
    return open.mock.calls[0]?.[0]
  } finally {
    open.mockRestore()
  }
}

/** onboarding.md → Step 3: the helper link opens the type's key page in the default browser. */
export const OpenRouterKeyLink: Story = {
  args: { type: 'openrouter' },
  play: async () => {
    await expect(await pressKeyLink('openrouter')).toBe('https://openrouter.ai/keys')

    const link = screen.getByRole('link', { name: keyLinkName('openrouter') })
    const label = within(link).getByText(keyLinkName('openrouter'))
    // default-light's --fg-primary.
    await expect(getComputedStyle(label).color).toBe('rgb(10, 10, 10)')
    // A real pointer: synthetic events don't set :hover. Outside Vitest there is none.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser == null) return
    await browser.userEvent.hover(link)
    await waitFor(() => expect(getComputedStyle(link).backgroundColor).toMatch(/ \/ 0\.12\)$/))
    await expect(getComputedStyle(link).opacity).toBe('1')
    await browser.userEvent.unhover(link)
  },
}

export const NanoGptKeyLink: Story = {
  args: { type: 'nanogpt' },
  play: async () => {
    await expect(await pressKeyLink('nanogpt')).toBe('https://nano-gpt.com/api')
  },
}

export const NvidiaNimKeyLink: Story = {
  args: { type: 'nvidia-nim' },
  play: async () => {
    await expect(await pressKeyLink('nvidia-nim')).toBe(
      'https://build.nvidia.com/settings/api-keys',
    )
  },
}

/** The custom endpoint: the required endpoint, the warning, and no key link at all. */
export const OpenAICompatible: Story = {
  args: { type: 'openai-compatible' },
  play: async () => {
    await expect(
      await screen.findByRole('textbox', { name: t('onboarding:providerConfig.endpoint') }, WAIT),
    ).toBeVisible()
    await expect(screen.getByText(t('onboarding:providerConfig.compatibleWarning'))).toBeVisible()
    await expect(screen.queryAllByRole('link')).toHaveLength(0)
  },
}

/** `Test` shows its failure inline. */
export const TestFailureShowsInline: Story = {
  args: {
    type: 'openrouter',
    initialFields: A_KEY,
    testResult: { ok: false, kind: 'auth', status: 401 },
  },
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('onboarding:providerConfig.test') }, WAIT),
    )
    await expect(args.onTest).toHaveBeenCalledTimes(1)
    await expect(
      await screen.findByText(
        t('onboarding:providerConfig.testFailed', { provider: typeName('openrouter') }),
        {},
        WAIT,
      ),
    ).toBeVisible()
  },
}

export const TestPasses: Story = {
  args: { type: 'openrouter', initialFields: A_KEY, testResult: { ok: true } },
  play: async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('onboarding:providerConfig.test') }, WAIT),
    )
    await expect(
      await screen.findByText(t('onboarding:providerConfig.testOk'), {}, WAIT),
    ).toBeVisible()
  },
}

/** A rejected key has its own copy, and `Retry` checks again. */
export const NativeRejectedKey: Story = {
  args: {
    type: 'nanogpt',
    initialFields: A_KEY,
    check: { status: 'failed', failure: { kind: 'auth' } },
  },
  play: async ({ args }) => {
    const provider = typeName('nanogpt')
    await expect(
      await screen.findByText(t('onboarding:providerConfig.rejected', { provider }), {}, WAIT),
    ).toBeVisible()
    await expect(
      screen.queryByText(t('onboarding:providerConfig.unreachable', { provider })),
    ).toBeNull()
    // Outside the live region the failure is never announced.
    const region = await stepErrorRegion()
    await expect(
      within(region).getByText(t('onboarding:providerConfig.rejected', { provider })),
    ).toBeVisible()
    await expect(
      within(region).getByRole('button', { name: t('onboarding:providerConfig.retry') }),
    ).toBeVisible()
    await userEvent.click(button(t('onboarding:providerConfig.retry')))
    await expect(args.onRetry).toHaveBeenCalledTimes(1)
  },
}

/** Every other native failure takes canon's "Couldn't reach" copy. */
export const NativeUnreachable: Story = {
  args: {
    type: 'nvidia-nim',
    initialFields: A_KEY,
    check: { status: 'failed', failure: { kind: 'unreachable' } },
  },
  play: async () => {
    const provider = typeName('nvidia-nim')
    await expect(
      await screen.findByText(t('onboarding:providerConfig.unreachable', { provider }), {}, WAIT),
    ).toBeVisible()
    await expect(
      screen.queryByText(t('onboarding:providerConfig.rejected', { provider })),
    ).toBeNull()
    await expect(button(t('onboarding:providerConfig.retry'))).toBeVisible()
  },
}

/** An untouched empty endpoint shows no error, though `Test` and `Next` wait for one. */
export const EndpointFaults: Story = {
  args: { type: 'openai-compatible' },
  play: async () => {
    const endpoint = await screen.findByRole(
      'textbox',
      { name: t('onboarding:providerConfig.endpoint') },
      WAIT,
    )
    const required = t('settings:providers.draft.faults.endpointRequired')
    await expect(screen.queryByText(required)).toBeNull()
    await expect(button(t('onboarding:providerConfig.test'))).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await expect(button(t('onboarding:shell.next'))).toHaveAttribute('aria-disabled', 'true')
    await userEvent.type(endpoint, 'localhost')
    await expect(
      await screen.findByText(t('settings:providers.draft.faults.endpointNotUrl'), {}, WAIT),
    ).toBeVisible()
    await userEvent.clear(endpoint)
    await expect(await screen.findByText(required, {}, WAIT)).toBeVisible()
    await userEvent.type(endpoint, 'http://localhost:11434/v1')
    await waitFor(() => expect(screen.queryByText(required)).toBeNull(), WAIT)
    await expect(button(t('onboarding:providerConfig.test'))).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
  },
}

/** A key a request can't carry (a pasted trailing newline) is refused with App Settings' copy. */
export const UnsendableKey: Story = {
  args: { type: 'openrouter', initialFields: { apiKey: 'sk-or-v1-0000\n', endpoint: '' } },
  play: async () => {
    await expect(
      await screen.findByText(t('settings:providers.draft.faults.unsendableKey'), {}, WAIT),
    ).toBeVisible()
    await expect(button(t('onboarding:providerConfig.test'))).toHaveAttribute(
      'aria-disabled',
      'true',
    )
  },
}

/** A running `Test` keeps focus and stays pressable; the view shows it busy instead. */
export const TestKeepsFocusWhileRunning: Story = {
  args: { type: 'openrouter', initialFields: A_KEY },
  play: async ({ args }) => {
    const test = await screen.findByRole(
      'button',
      { name: t('onboarding:providerConfig.test') },
      WAIT,
    )
    test.focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onTest).toHaveBeenCalledTimes(1)
    await expect(
      await screen.findByText(t('onboarding:providerConfig.testRunning'), {}, WAIT),
    ).toBeVisible()
    await expect(test).toHaveAttribute('aria-busy', 'true')
    await expect(test).not.toHaveAttribute('aria-disabled', 'true')
    await expect(test).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onTest).toHaveBeenCalledTimes(2)
    await expect(test).toHaveFocus()
  },
}

/** `Retry` unmounts when the check goes running; focus moves to the region, not <body>. */
export const RetryKeepsFocusInTheErrorRegion: Story = {
  args: {
    type: 'nanogpt',
    initialFields: A_KEY,
    check: { status: 'failed', failure: { kind: 'auth' } },
  },
  play: async ({ args }) => {
    const retry = await screen.findByRole(
      'button',
      { name: t('onboarding:providerConfig.retry') },
      WAIT,
    )
    retry.focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    await waitFor(
      () =>
        expect(
          screen.queryByRole('button', { name: t('onboarding:providerConfig.retry') }),
        ).toBeNull(),
      WAIT,
    )
    await expect(await stepErrorRegion()).toHaveFocus()
  },
}

/** The error region is mounted, empty, before any failure, so a failure is announced. */
export const ErrorRegionMountedBeforeFailure: Story = {
  args: { type: 'openrouter', initialFields: A_KEY },
  play: async () => {
    await expect(await screen.findAllByRole('alert', {}, WAIT)).toHaveLength(2)
    const region = await stepErrorRegion()
    await expect(region).toHaveAttribute('aria-live', 'assertive')
    await expect(region).toBeEmptyDOMElement()
  },
}

/** onboarding.md → Step 3: the step title has the 1 px rule under it. */
export const TitleHasARule: Story = {
  args: { type: 'openrouter' },
  play: async () => {
    const title = await screen.findByRole(
      'heading',
      {
        level: 2,
        name: t('onboarding:providerConfig.titleNative', { provider: typeName('openrouter') }),
      },
      WAIT,
    )
    await expect(title.nextElementSibling?.getBoundingClientRect().height).toBe(1)
  },
}

/** Phone: the key link keeps the 44 px tap floor. */
export const PhoneKeyLinkReachesTouchFloor: Story = {
  args: { type: 'openrouter' },
  globals: PHONE_360,
  play: async () => {
    await waitForTier('phone', WAIT)
    const link = await screen.findByRole('link', { name: keyLinkName('openrouter') }, WAIT)
    await waitFor(() => expect(getComputedStyle(link).minHeight).toBe(TOUCH_FLOOR), WAIT)
  },
}
