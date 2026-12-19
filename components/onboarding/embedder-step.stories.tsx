import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { CatalogEntry } from '@/lib/ai'
import { EMBEDDER_CATALOG, getDefaultCatalogEntry, type CatalogModelEntry } from '@/lib/embedder'
import { t } from '@/lib/i18n'

import { EmbedderStep, type EmbedderStepProps } from './embedder-step'
import { curatedDefaultChoice, type EmbedderChoice } from './onboarding-machine'
import { OnboardingShell } from './onboarding-shell'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE_360 = { viewport: { value: 'phone360' } }
const TOUCH_FLOOR = '44px'
const DEFAULT_ENTRY = getDefaultCatalogEntry()
const OTHER_ENTRY = EMBEDDER_CATALOG.models.find((entry) => entry.id !== DEFAULT_ENTRY.id)!
const EMBED_MODEL: CatalogEntry = { id: 'nomic-embed-text:latest', embedding: true }

const curatedLabel = (entry: CatalogModelEntry) =>
  t('onboarding:embedder.curatedOption', {
    name: entry.displayName,
    size: Math.round(entry.size_bytes / 1_000_000),
  })
const providerLabel = (modelId: string) =>
  t('onboarding:embedder.providerOption', {
    provider: t('settings:providers.types.openai-compatible'),
    model: modelId,
  })
const finishButton = () => screen.getByRole('button', { name: t('onboarding:shell.finish') })
const retryButton = () => screen.queryByRole('button', { name: t('onboarding:embedder.retry') })
// The shell's own error region follows the step's in the document.
const stepRefusalRegion = async () => (await screen.findAllByRole('alert', {}, WAIT))[0]

async function openPicker(): Promise<void> {
  await userEvent.click(
    await screen.findByRole('button', { name: t('onboarding:embedder.selectLabel') }, WAIT),
  )
}

type Step4Props = Pick<
  EmbedderStepProps,
  | 'providerModels'
  | 'probe'
  | 'refusal'
  | 'onChange'
  | 'onRetryListing'
  | 'onAdvancedSetup'
  | 'disabled'
> & { onFinish: () => void; onSkip: () => void; onBack: () => void }

function Step4({ onChange, onRetryListing, onFinish, onSkip, onBack, ...step }: Step4Props) {
  const [value, setValue] = useState<EmbedderChoice>(curatedDefaultChoice)
  const [refusal, setRefusal] = useState(step.refusal)
  return (
    <OnboardingShell step={4} primary="finish" onPrimary={onFinish} onSkip={onSkip} onBack={onBack}>
      <EmbedderStep
        {...step}
        refusal={refusal}
        value={value}
        onChange={(choice) => {
          onChange(choice)
          setValue(choice)
        }}
        onRetryListing={() => {
          onRetryListing()
          setRefusal(null)
        }}
      />
    </OnboardingShell>
  )
}

const meta: Meta<typeof Step4> = {
  title: 'Compounds/Onboarding/EmbedderStep',
  component: Step4,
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
    providerModels: [],
    probe: { status: 'idle' },
    refusal: null,
    onChange: fn(),
    onRetryListing: fn(),
    onAdvancedSetup: fn(),
    onFinish: fn(),
    onSkip: fn(),
    onBack: fn(),
  },
}

export default meta
type Story = StoryObj<typeof Step4>

/** onboarding.md → Path B: an embedding model on the OpenAI-compatible list adds its group. */
export const BothGroups: Story = {
  args: { providerModels: [EMBED_MODEL] },
  play: async ({ args }) => {
    await openPicker()
    const curated = await screen.findByRole(
      'group',
      { name: t('onboarding:embedder.curatedGroup') },
      WAIT,
    )
    for (const entry of EMBEDDER_CATALOG.models) {
      await expect(
        within(curated).getByRole('option', { name: curatedLabel(entry) }),
      ).toBeInTheDocument()
    }
    const provider = screen.getByRole('group', { name: t('onboarding:embedder.providerGroup') })
    await userEvent.click(
      within(provider).getByRole('option', { name: providerLabel(EMBED_MODEL.id) }),
    )
    await expect(args.onChange).toHaveBeenCalledWith({
      group: 'provider',
      modelId: EMBED_MODEL.id,
    })
  },
}

/** No provider embedding model: the group is omitted, not shown disabled. */
export const CuratedOnly: Story = {
  play: async ({ args }) => {
    await expect(await screen.findByText(DEFAULT_ENTRY.shortDescription, {}, WAIT)).toBeVisible()
    await openPicker()
    await expect(
      await screen.findByRole('group', { name: t('onboarding:embedder.curatedGroup') }, WAIT),
    ).toBeInTheDocument()
    await expect(
      screen.queryByRole('group', { name: t('onboarding:embedder.providerGroup') }),
    ).toBeNull()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull(), WAIT)
    await userEvent.click(
      screen.getByRole('link', { name: t('onboarding:embedder.advancedSetup') }),
    )
    await expect(args.onAdvancedSetup).toHaveBeenCalledTimes(1)
  },
}

/** The description sits under the picker for the picked entry, so the closed trigger keeps its text. */
export const PickingACuratedModelShowsItsDescription: Story = {
  play: async ({ args }) => {
    await expect(await screen.findByText(DEFAULT_ENTRY.shortDescription, {}, WAIT)).toBeVisible()
    await openPicker()
    await userEvent.click(await screen.findByRole('option', { name: curatedLabel(OTHER_ENTRY) }))
    await expect(args.onChange).toHaveBeenCalledWith({ group: 'curated', modelId: OTHER_ENTRY.id })
    await expect(await screen.findByText(OTHER_ENTRY.shortDescription, {}, WAIT)).toBeVisible()
    await expect(screen.queryByText(DEFAULT_ENTRY.shortDescription)).toBeNull()
    await expect(
      screen.getByRole('button', { name: t('onboarding:embedder.selectLabel') }),
    ).toHaveTextContent(curatedLabel(OTHER_ENTRY))
  },
}

export const Probing: Story = {
  args: { providerModels: [EMBED_MODEL], probe: { status: 'running' } },
  play: async () => {
    const line = await screen.findByText(t('onboarding:embedder.probing'), {}, WAIT)
    await expect(line).toBeVisible()
    await expect(line.closest('[aria-live]')).toHaveAttribute('aria-live', 'polite')
  },
}

/** A failed probe shows inline and leaves `Finish` live for another try. */
export const ProbeFailed: Story = {
  args: {
    providerModels: [EMBED_MODEL],
    probe: {
      status: 'failed',
      failure: { ok: false, kind: 'call', message: 'HTTP 404 from /embeddings' },
    },
  },
  play: async ({ args }) => {
    const line = await screen.findByText(t('settings:embedderDefault.testFailed.call'), {}, WAIT)
    await expect(line).toBeVisible()
    const region = line.closest('[aria-live]')
    await expect(region).toHaveAttribute('aria-live', 'assertive')
    await expect(region).toBe(await stepRefusalRegion())
    await expect(within(region as HTMLElement).getByText('HTTP 404 from /embeddings')).toBeVisible()
    await expect(finishButton()).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(finishButton())
    await expect(args.onFinish).toHaveBeenCalledTimes(1)
  },
}

export const ProbeTimedOut: Story = {
  args: {
    providerModels: [EMBED_MODEL],
    probe: { status: 'failed', failure: { kind: 'timeout' } },
  },
  play: async () => {
    await expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.call'), {}, WAIT),
    ).toBeVisible()
    const timeout = screen.getByText(t('onboarding:embedder.probeTimeout'))
    await expect(timeout).toBeVisible()
    await expect(timeout.closest('[aria-live]')).toHaveAttribute('aria-live', 'assertive')
    await expect(finishButton()).not.toHaveAttribute('aria-disabled', 'true')
  },
}

/** The status region is mounted, empty, before any probe, so a probe's state is announced. */
export const ProbeRegionMountedBeforeProbe: Story = {
  play: async () => {
    // The shell's progress line is a status region too.
    const regions = await screen.findAllByRole('status', {}, WAIT)
    const region = regions.find((node) => node.textContent === '')
    if (region === undefined) throw new Error('no empty status region')
    await expect(region).toHaveAttribute('aria-live', 'polite')
    await expect(region).toBeEmptyDOMElement()
  },
}

/** A damaged curated install is refused inline, pointing at the advanced link. */
export const DamagedInstall: Story = {
  args: {
    refusal: {
      kind: 'damaged',
      modelId: DEFAULT_ENTRY.id,
      files: { reason: 'model-files-missing', corruptMeta: false, missingFiles: ['model.onnx'] },
    },
  },
  play: async () => {
    const body = await screen.findByText(
      t('wizard:embedGate.body.model-files-missing', {
        model: DEFAULT_ENTRY.displayName,
        files: 'model.onnx',
      }),
      {},
      WAIT,
    )
    await expect(body).toBeVisible()
    await expect(body.closest('[aria-live]')).toHaveAttribute('aria-live', 'assertive')
    await expect(screen.getByText(t('onboarding:embedder.damagedHint'))).toBeVisible()
    await expect(retryButton()).toBeNull()
  },
}

export const CorruptInstall: Story = {
  args: {
    refusal: {
      kind: 'damaged',
      modelId: DEFAULT_ENTRY.id,
      files: { reason: 'model-files-missing', corruptMeta: true, missingFiles: [] },
    },
  },
  play: async () => {
    await expect(
      await screen.findByText(
        t('wizard:embedGate.body.model-damaged', { model: DEFAULT_ENTRY.displayName }),
        {},
        WAIT,
      ),
    ).toBeVisible()
  },
}

/** A failed listing is not "nothing installed": it offers `Retry`, never the download. */
export const ListingFailed: Story = {
  args: { refusal: { kind: 'listing-failed' } },
  play: async ({ args }) => {
    await expect(
      await screen.findByText(t('onboarding:embedder.listingFailed'), {}, WAIT),
    ).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: t('onboarding:embedder.retry') }))
    await expect(args.onRetryListing).toHaveBeenCalledTimes(1)
  },
}

/** `Retry` unmounts when the listing is re-read; focus moves to the region, not <body>. */
export const RetryKeepsFocusInTheRefusalRegion: Story = {
  args: { refusal: { kind: 'listing-failed' } },
  play: async ({ args }) => {
    const retry = await screen.findByRole('button', { name: t('onboarding:embedder.retry') }, WAIT)
    retry.focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onRetryListing).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(retryButton()).toBeNull(), WAIT)
    await expect(await stepRefusalRegion()).toHaveFocus()
  },
}

/** The refusal region is mounted, empty, before any refusal, so a refusal is announced. */
export const RefusalRegionMountedBeforeRefusal: Story = {
  play: async () => {
    await expect(await screen.findAllByRole('alert', {}, WAIT)).toHaveLength(2)
    const region = await stepRefusalRegion()
    await expect(region).toHaveAttribute('aria-live', 'assertive')
    await expect(region).toBeEmptyDOMElement()
  },
}

/** `disabled` holds the picker, `Retry` and the advanced link while an exit is pending. */
export const DisabledWhileAnExitIsPending: Story = {
  args: { disabled: true, refusal: { kind: 'listing-failed' } },
  play: async ({ args }) => {
    const picker = await screen.findByRole(
      'button',
      { name: t('onboarding:embedder.selectLabel') },
      WAIT,
    )
    await expect(picker).toHaveAttribute('aria-disabled', 'true')
    const retry = screen.getByRole('button', { name: t('onboarding:embedder.retry') })
    await expect(retry).toHaveAttribute('aria-disabled', 'true')
    retry.click()
    await expect(args.onRetryListing).not.toHaveBeenCalled()
    const link = screen.getByRole('link', { name: t('onboarding:embedder.advancedSetup') })
    await expect(link).toHaveAttribute('aria-disabled', 'true')
    link.click()
    await expect(args.onAdvancedSetup).not.toHaveBeenCalled()
  },
}

/** onboarding.md → Step 4: the title is the 15 px step title, with the rule under it. */
export const TitleHasARule: Story = {
  play: async () => {
    const title = await screen.findByRole(
      'heading',
      { level: 2, name: t('onboarding:embedder.title') },
      WAIT,
    )
    await expect(title.nextElementSibling?.getBoundingClientRect().height).toBe(1)
  },
}

/** Phone: the advanced-setup link keeps the 44 px tap floor. */
export const PhoneAdvancedLinkReachesTouchFloor: Story = {
  globals: PHONE_360,
  play: async () => {
    await waitForTier('phone', WAIT)
    const link = await screen.findByRole(
      'link',
      { name: t('onboarding:embedder.advancedSetup') },
      WAIT,
    )
    await waitFor(() => expect(getComputedStyle(link).minHeight).toBe(TOUCH_FLOOR), WAIT)
  },
}
