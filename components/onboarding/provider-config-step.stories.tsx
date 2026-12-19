import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { Linking } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor } from 'storybook/test'

import type { OnboardingProviderType } from '@/lib/actions'
import type { TestProviderResult } from '@/lib/ai'
import { t } from '@/lib/i18n'

import { ONBOARDING_KEY_URLS } from './key-urls'
import type { ProviderFields } from './onboarding-machine'
import { OnboardingShell } from './onboarding-shell'
import { ProviderConfigStep, type ProviderConfigStepProps } from './provider-config-step'
import { providerFieldFaults } from './provider-step'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const NO_FIELDS: ProviderFields = { apiKey: '', endpoint: '' }
const A_KEY: ProviderFields = { apiKey: 'sk-or-v1-0000000000000001', endpoint: '' }

const typeName = (type: OnboardingProviderType) => t(`settings:providers.types.${type}`)
const keyLinkName = (type: OnboardingProviderType) =>
  t('onboarding:providerConfig.keyLink', { provider: typeName(type) })
const button = (name: string) => screen.getByRole('button', { name })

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
  const faults = providerFieldFaults(type, fields)
  const faulted = faults.apiKey !== undefined || faults.endpoint !== undefined
  return (
    <OnboardingShell
      step={3}
      primary="next"
      onPrimary={onNext}
      primaryDisabled={faulted}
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
        check={check}
        onRetry={onRetry}
      />
    </OnboardingShell>
  )
}

const meta: Meta<typeof Step3> = {
  title: 'Compounds/Onboarding/ProviderConfigStep',
  component: Step3,
  parameters: { layout: 'fullscreen' },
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

/** onboarding.md → Step 3: the helper link opens the type's key page in the default browser. */
export const OpenRouterKeyLink: Story = {
  args: { type: 'openrouter' },
  play: async () => {
    const open = spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    try {
      await userEvent.click(
        await screen.findByRole('link', { name: keyLinkName('openrouter') }, WAIT),
      )
      await expect(open).toHaveBeenCalledTimes(1)
      await expect(open).toHaveBeenCalledWith(ONBOARDING_KEY_URLS.openrouter)
    } finally {
      open.mockRestore()
    }
  },
}

export const NanoGptKeyLink: Story = {
  args: { type: 'nanogpt' },
  play: async () => {
    await expect(
      await screen.findByRole('link', { name: keyLinkName('nanogpt') }, WAIT),
    ).toBeVisible()
  },
}

export const NvidiaNimKeyLink: Story = {
  args: { type: 'nvidia-nim' },
  play: async () => {
    await expect(
      await screen.findByRole('link', { name: keyLinkName('nvidia-nim') }, WAIT),
    ).toBeVisible()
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

/** `Test` shows its outcome inline and never blocks `Next`. */
export const TestFailureLeavesNextEnabled: Story = {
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
    const next = button(t('onboarding:shell.next'))
    await expect(next).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(next)
    await expect(args.onNext).toHaveBeenCalledTimes(1)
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

/** A rejected key has its own copy; `Retry` checks again and `Skip for now` stays live. */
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
    await userEvent.click(button(t('onboarding:providerConfig.retry')))
    await expect(args.onRetry).toHaveBeenCalledTimes(1)
    const skip = button(t('onboarding:shell.skip'))
    await expect(skip).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(skip)
    await expect(args.onSkip).toHaveBeenCalledTimes(1)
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
