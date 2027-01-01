import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { expect, screen, waitFor } from 'storybook/test'

import { externalCell } from '@/components/story-settings/external-cell'
import type { MemoryKnobsDraft } from '@/components/story-settings/memory-knobs'
import type { ModelProfile, ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings, type AppSettingsSnapshot } from '@/lib/stores'

import { StoryDefaultsBudgetsSummary } from './story-defaults-budgets-summary'

type Budgets = MemoryKnobsDraft['retrievalBudgets']

// Named by their totals.
const B3000: Budgets = { entities: 1000, lore: 1000, happenings: 500, threads: 250, chapters: 250 }
const B5500: Budgets = { entities: 1200, lore: 1800, happenings: 1500, threads: 400, chapters: 600 }
const B9000: Budgets = { entities: 3000, lore: 3000, happenings: 1500, threads: 750, chapters: 750 }

const WINDOW = 8192
const MODEL_REF = { providerId: 'prov-1', modelId: 'seed/narrative' }

const PROVIDER: ProviderInstance = {
  id: MODEL_REF.providerId,
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  favoriteModelIds: [],
}
const NO_MODEL: ModelProfile = { id: 'prof-narr', kind: 'narrative', name: 'Storyteller' }

const KNOWN_WINDOW: Partial<AppSettingsSnapshot> = {
  providers: [{ ...PROVIDER, contextWindowOverrides: { [MODEL_REF.modelId]: WINDOW } }],
  profiles: [{ ...NO_MODEL, modelRef: MODEL_REF }],
}

/** Changes the store as a landed write does. */
async function land(change: Partial<AppSettingsSnapshot>): Promise<void> {
  const result = await hydrateAppSettings(async () => ({
    ...appSettingsStore.getAppSettings(),
    ...change,
  }))
  // A rejected write keeps the store, whose line may be the one the play expects.
  if (result.status !== 'ok') throw new Error(`App settings write rejected: ${result.error}`)
}

const totalLine = (total: number) => t('storySettings:memory.headroom.total', { total })
const ofWindowLine = (total: number, window: number) =>
  t('settings:storyDefaults.budgets.ofWindow', { total, window })

const shown = () => screen.getByTestId('story-defaults-budgets').textContent
const figuresIn = (text: string | null) => text?.match(/\d+(?:,\d{3})*/g) ?? []

const WAIT = { timeout: 5000 }

const meta: Meta<typeof StoryDefaultsBudgetsSummary> = {
  title: 'Compounds/AppSettings/StoryDefaultsBudgetsSummary',
  component: StoryDefaultsBudgetsSummary,
  parameters: { layout: 'padded' },
  args: { draft: { retrievalBudgets: B5500 } },
  decorators: [
    (Story) => (
      <View className="rounded-md bg-bg-base p-4" style={{ width: 720 }}>
        <Story />
      </View>
    ),
  ],
  beforeEach: () => {
    appSettingsStore.__reset()
  },
}

export default meta
type Story = StoryObj<typeof StoryDefaultsBudgetsSummary>

// The store's own defaults: a narrative profile with no model picked.
export const NoNarrativeModel: Story = {
  play: async () => {
    expect(shown()).toBe(totalLine(5500))
    expect(figuresIn(shown())).toEqual(['5,500'])
  },
}

export const UnknownWindow: Story = {
  beforeEach: async () => {
    await land({ ...KNOWN_WINDOW, providers: [PROVIDER] })
  },
  play: async () => {
    expect(shown()).toBe(totalLine(5500))
    expect(figuresIn(shown())).toEqual(['5,500'])
  },
}

export const Fits: Story = {
  args: { draft: { retrievalBudgets: B3000 } },
  beforeEach: async () => {
    await land(KNOWN_WINDOW)
  },
  play: async () => {
    expect(shown()).toBe(ofWindowLine(3000, 8192))
    expect(figuresIn(shown())).toEqual(['3,000', '8,192'])
  },
}

export const OverTheWindow: Story = {
  args: { draft: { retrievalBudgets: B9000 } },
  beforeEach: async () => {
    await land(KNOWN_WINDOW)
  },
  play: async () => {
    const tag = t('storySettings:memory.headroom.overTag')
    const body = t('storySettings:memory.headroom.budgetsOver', { window: 8192 })
    expect(shown()).toBe(`${ofWindowLine(9000, 8192)}${tag}${body}`)
    expect(figuresIn(shown())).toEqual(['9,000', '8,192', '8,192'])
    // App Settings has no story, so nothing here leads to a model's window.
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  },
}

export const BlankBudget: Story = {
  args: { draft: { retrievalBudgets: { ...B5500, lore: null } } },
  beforeEach: async () => {
    await land(KNOWN_WINDOW)
  },
  play: async () => {
    expect(screen.queryByTestId('story-defaults-budgets')).not.toBeInTheDocument()
  },
}

const LOST_MODEL: Partial<AppSettingsSnapshot>[] = [
  { profiles: [NO_MODEL] },
  { profiles: [] },
  { providers: [] },
]

// Another tab, or a removed provider, can take the model away under an open Memory tab.
export const ModelRemovedWhileShown: Story = {
  beforeEach: async () => {
    await land(KNOWN_WINDOW)
  },
  play: async () => {
    expect(shown()).toBe(ofWindowLine(5500, 8192))
    for (const lost of LOST_MODEL) {
      await land(lost)
      await waitFor(() => expect(shown()).toBe(totalLine(5500)), WAIT)
      await land(KNOWN_WINDOW)
      await waitFor(() => expect(shown()).toBe(ofWindowLine(5500, 8192)), WAIT)
    }
  },
}

const budgetsCell = externalCell<Budgets>(B3000)

function LiveDraft() {
  const retrievalBudgets = useSyncExternalStore(budgetsCell.subscribe, budgetsCell.get)
  return <StoryDefaultsBudgetsSummary draft={{ retrievalBudgets }} />
}

export const FollowsTheDraft: Story = {
  render: () => <LiveDraft />,
  beforeEach: async () => {
    budgetsCell.set(B3000)
    await land(KNOWN_WINDOW)
  },
  play: async () => {
    expect(shown()).toBe(ofWindowLine(3000, 8192))

    budgetsCell.set(B9000)
    await waitFor(() => expect(figuresIn(shown())).toEqual(['9,000', '8,192', '8,192']), WAIT)

    budgetsCell.set({ ...B9000, threads: null })
    await waitFor(
      () => expect(screen.queryByTestId('story-defaults-budgets')).not.toBeInTheDocument(),
      WAIT,
    )

    budgetsCell.set(B5500)
    await waitFor(() => expect(shown()).toBe(ofWindowLine(5500, 8192)), WAIT)
  },
}
