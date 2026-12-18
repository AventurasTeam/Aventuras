import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { t } from '@/lib/i18n'

import { ProviderModelPicker, type ModelRef, type ProviderSource } from './provider-model-picker'
import { Text } from '../ui/text'

const ANTHROPIC: ProviderSource = {
  id: 'anthropic',
  name: 'Anthropic',
  models: [
    { id: 'claude-opus-4-7', capabilities: { reasoning: true, structured: true } },
    { id: 'claude-sonnet-4-7', capabilities: { reasoning: true, structured: true } },
    { id: 'claude-sonnet-4-6', capabilities: { reasoning: true, structured: true } },
    { id: 'claude-haiku-4-5', capabilities: { reasoning: true } },
  ],
  hasFetchedList: true,
}

const OPENAI: ProviderSource = {
  id: 'openai',
  name: 'OpenAI',
  models: [
    { id: 'gpt-5', capabilities: { reasoning: true, structured: true } },
    { id: 'gpt-5-mini', capabilities: { structured: true } },
    { id: 'gpt-4o-mini', capabilities: { structured: true } },
  ],
  hasFetchedList: true,
}

const OPENROUTER: ProviderSource = {
  id: 'openrouter',
  name: 'OpenRouter',
  models: [
    { id: 'anthropic/claude-sonnet-4-7' },
    { id: 'openai/gpt-5' },
    { id: 'meta/llama-3.1-70b' },
  ],
  hasFetchedList: true,
}

// Stress-tests trigger + popover row truncation behavior. The long namespaced
// ids match real OpenRouter / Vertex catalog entries; the substrate must keep
// them on one line and never spawn horizontal scroll inside the popover.
const LONG_NAMES_PROVIDER: ProviderSource = {
  id: 'longnames',
  name: 'Long-Name Provider',
  models: [
    {
      id: 'anthropic/claude-3-5-sonnet-20241022-with-very-long-name',
      capabilities: { reasoning: true, structured: true },
    },
    {
      id: 'meta-llama/llama-3.1-405b-instruct-turbo',
      capabilities: { structured: true },
    },
    { id: 'gpt-4-turbo-2024-04-09-preview-extended-context' },
  ],
  hasFetchedList: true,
}

// Zero-padded so the ids sort and match unambiguously.
const BULK_PROVIDER: ProviderSource = {
  id: 'bulk',
  name: 'Bulk Provider',
  models: Array.from({ length: 60 }, (_, i) => ({ id: `model-${String(i).padStart(2, '0')}` })),
  hasFetchedList: true,
}
const BULK_SELECTED: ModelRef = { providerId: 'bulk', modelId: 'model-50' }

// R26: the source marks an embedding model not offered; it sits between two text models.
const EMBEDDING_PROVIDER: ProviderSource = {
  id: 'openai-embed',
  name: 'OpenAI',
  models: [
    { id: 'gpt-5', capabilities: { reasoning: true, structured: true } },
    { id: 'text-embedding-3-small', offered: false },
    { id: 'gpt-5-mini', capabilities: { structured: true } },
  ],
  hasFetchedList: true,
}
const EMBEDDING_REF: ModelRef = { providerId: 'openai-embed', modelId: 'text-embedding-3-small' }

const ALL_PROVIDERS = [ANTHROPIC, OPENAI, OPENROUTER]

const meta: Meta<typeof ProviderModelPicker> = {
  title: 'Compounds/ProviderModelPicker',
  component: ProviderModelPicker,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <View className="w-80" style={{ minHeight: 480 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof ProviderModelPicker>

type DemoProps = {
  providers?: ProviderSource[]
  initialValue?: ModelRef | null
  initialFavorites?: ModelRef[]
}

function DemoPicker({
  providers = ALL_PROVIDERS,
  initialValue = { providerId: 'anthropic', modelId: 'claude-sonnet-4-7' },
  initialFavorites = [
    { providerId: 'anthropic', modelId: 'claude-sonnet-4-7' },
    { providerId: 'openai', modelId: 'gpt-5' },
  ],
}: DemoProps) {
  const [value, setValue] = useState<ModelRef | null>(initialValue)
  const [favorites, setFavorites] = useState<ModelRef[]>(initialFavorites)
  const [extraModels, setExtraModels] = useState<Record<string, string[]>>({})

  const effectiveProviders: ProviderSource[] = providers.map((p) => {
    const extras = extraModels[p.id] ?? []
    if (extras.length === 0) return p
    return {
      ...p,
      models: [...p.models, ...extras.map((id) => ({ id }))],
    }
  })

  const toggleFavorite = (ref: ModelRef) => {
    setFavorites((prev) => {
      const has = prev.some((f) => f.providerId === ref.providerId && f.modelId === ref.modelId)
      return has
        ? prev.filter((f) => !(f.providerId === ref.providerId && f.modelId === ref.modelId))
        : [...prev, ref]
    })
  }

  const addCustom = (ref: ModelRef) => {
    setExtraModels((prev) => ({
      ...prev,
      [ref.providerId]: [...(prev[ref.providerId] ?? []), ref.modelId],
    }))
    setValue(ref)
  }

  return (
    <View className="flex-col gap-3">
      <ProviderModelPicker
        value={value}
        onChange={setValue}
        providers={effectiveProviders}
        favorites={favorites}
        onFavoriteToggle={toggleFavorite}
        onAddCustom={addCustom}
      />
      <Text size="xs" variant="muted">
        value: {value ? `${value.providerId} / ${value.modelId}` : 'null'}
      </Text>
      <Text size="xs" variant="muted">
        favorites: {favorites.length}
      </Text>
    </View>
  )
}

const selectedModel = (modelId: string) => t('modelPicker.selectedModel', { modelId })

// Rows carry `<list id>-<rowId>` ids; the provider-section one is the `provider-` twin.
function providerRowNow(ref: ModelRef): HTMLElement {
  const suffix = `-provider-${ref.providerId}-${ref.modelId}`
  const row = screen.queryAllByRole('option').find((el) => el.id.endsWith(suffix))
  if (row === undefined) throw new Error(`No provider row for ${ref.providerId}/${ref.modelId}`)
  return row
}

async function providerRow(ref: ModelRef): Promise<HTMLElement> {
  let row: HTMLElement | undefined
  await waitFor(() => {
    row = providerRowNow(ref)
  })
  return row!
}

/** provider-model-picker.md → Trigger: `🧠` reasoning, `⚙` structured output, each labelled. */
export const Default: Story = {
  render: () => <DemoPicker />,
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: selectedModel('claude-sonnet-4-7') }))
    const structuredOnly = await providerRow({ providerId: 'openai', modelId: 'gpt-5-mini' })
    const gear = within(structuredOnly).getByLabelText(t('modelPicker.capability.structuredOutput'))
    await expect(gear).toHaveAttribute('data-testid', 'model-picker-capability-structured')
    await expect(
      within(structuredOnly).queryByLabelText(t('modelPicker.capability.reasoning')),
    ).toBeNull()
    const both = await providerRow({ providerId: 'openai', modelId: 'gpt-5' })
    await expect(within(both).getByTestId('model-picker-capability-reasoning')).toHaveAttribute(
      'aria-label',
      t('modelPicker.capability.reasoning'),
    )
  },
}

export const SingleProvider: Story = {
  render: () => <DemoPicker providers={[ANTHROPIC]} initialFavorites={[]} />,
}

export const NoProviders: Story = {
  render: () => <DemoPicker providers={[]} initialValue={null} initialFavorites={[]} />,
}

export const NoFavorites: Story = {
  render: () => <DemoPicker initialFavorites={[]} />,
}

/** No broken row to anchor on: the list opens at the top, even where it could scroll. */
export const BrokenTriggerProviderMissing: Story = {
  render: () => (
    <DemoPicker
      providers={[ANTHROPIC, BULK_PROVIDER]}
      initialValue={{ providerId: 'deleted-provider', modelId: 'gpt-4' }}
      initialFavorites={[]}
    />
  ),
  play: async () => {
    const trigger = screen.getByRole('button', { name: selectedModel('gpt-4') })
    await expect(
      within(trigger).getByText(`⚠ ${t('modelPicker.providerMissing')}`),
    ).toBeInTheDocument()
    await userEvent.click(trigger)
    await waitFor(() =>
      expect(providerRowNow({ providerId: 'anthropic', modelId: 'claude-opus-4-7' })).toBeVisible(),
    )
    // A negative check needs a settle window: an anchor would land after the rows lay out.
    await new Promise((resolve) => setTimeout(resolve, 300))
    await expect(screen.getByRole('listbox').scrollTop).toBe(0)
  },
}

/** A non-first provider, so the anchor has to move the list (provider-model-picker.md → Storybook). */
export const BrokenTriggerModelNotInCatalog: Story = {
  render: () => (
    <DemoPicker
      providers={[BULK_PROVIDER, OPENAI]}
      initialValue={{ providerId: 'openai', modelId: 'gpt-removed-model' }}
      initialFavorites={[]}
    />
  ),
  play: async () => {
    const trigger = screen.getByRole('button', { name: selectedModel('gpt-removed-model') })
    await expect(within(trigger).getByText('⚠ gpt-removed-model')).toBeInTheDocument()
    await userEvent.click(trigger)
    // Retried: the virtualizer settles over several frames, and CI runs plays several times slower.
    await waitFor(
      async () => {
        const box = screen.getByRole('listbox').getBoundingClientRect()
        const rect = providerRowNow({
          providerId: 'openai',
          modelId: 'gpt-5',
        }).getBoundingClientRect()
        await expect(rect.top).toBeGreaterThanOrEqual(box.top)
        await expect(rect.bottom).toBeLessThanOrEqual(box.bottom)
      },
      { timeout: 5000 },
    )
  },
}

export const BrokenFavorite: Story = {
  render: () => (
    <DemoPicker
      initialFavorites={[
        { providerId: 'anthropic', modelId: 'claude-sonnet-4-7' },
        { providerId: 'anthropic', modelId: 'claude-deprecated-model' },
      ]}
    />
  ),
}

const MISSING_ID = 'claude-removed-model'
const MISSING_FAVORITE: ModelRef = { providerId: 'anthropic', modelId: 'claude-deprecated-model' }

function missingValueTrigger(): HTMLElement {
  return screen.getByRole('button', {
    name: t('modelPicker.selectedModel', { modelId: MISSING_ID }),
  })
}

// Rows carry `<list id>-<rowId>` ids; the favourite twin is the `favorite-` one.
async function favoriteRow(ref: ModelRef): Promise<HTMLElement> {
  const suffix = `-favorite-${ref.providerId}-${ref.modelId}`
  let row: HTMLElement | undefined
  await waitFor(async () => {
    row = screen
      .getAllByRole('option', { name: new RegExp(ref.modelId) })
      .find((el) => el.id.endsWith(suffix))
    await expect(row).toBeDefined()
  })
  return row!
}

/** No catalog fetch stored a list: the value and the favourite read as plain values (R25). */
export const NoFetchedListMarksNothing: Story = {
  render: () => (
    <DemoPicker
      providers={[{ ...ANTHROPIC, hasFetchedList: false }]}
      initialValue={{ providerId: 'anthropic', modelId: MISSING_ID }}
      initialFavorites={[MISSING_FAVORITE]}
    />
  ),
  play: async () => {
    const trigger = missingValueTrigger()
    await expect(within(trigger).queryByText(`⚠ ${MISSING_ID}`)).toBeNull()
    await expect(within(trigger).getByText(MISSING_ID)).toBeInTheDocument()
    await userEvent.click(trigger)
    const row = await favoriteRow(MISSING_FAVORITE)
    await expect(within(row).queryByTestId('model-picker-broken-favorite')).toBeNull()
  },
}

/** With a fetched list, the same value and favourite read as missing from it. */
export const FetchedListMarksMissingModel: Story = {
  render: () => (
    <DemoPicker
      providers={[{ ...ANTHROPIC, hasFetchedList: true }]}
      initialValue={{ providerId: 'anthropic', modelId: MISSING_ID }}
      initialFavorites={[MISSING_FAVORITE]}
    />
  ),
  play: async () => {
    const trigger = missingValueTrigger()
    await expect(within(trigger).getByText(`⚠ ${MISSING_ID}`)).toBeInTheDocument()
    await userEvent.click(trigger)
    const row = await favoriteRow(MISSING_FAVORITE)
    await expect(within(row).getByTestId('model-picker-broken-favorite')).toBeInTheDocument()
  },
}

/**
 * R26: an embedding model is listed nowhere (its section, Favorites, search), a value stored on it
 * reads plain, and an id typed in the composer still commits.
 */
export const EmbeddingModelsNotOffered: Story = {
  render: () => (
    <DemoPicker
      providers={[ANTHROPIC, EMBEDDING_PROVIDER]}
      initialValue={EMBEDDING_REF}
      initialFavorites={[EMBEDDING_REF, { providerId: 'anthropic', modelId: 'claude-opus-4-7' }]}
    />
  ),
  play: async () => {
    const trigger = screen.getByRole('button', { name: selectedModel(EMBEDDING_REF.modelId) })
    await expect(within(trigger).queryByText(`⚠ ${EMBEDDING_REF.modelId}`)).toBeNull()
    await expect(within(trigger).getByText(EMBEDDING_REF.modelId)).toBeInTheDocument()

    await userEvent.click(trigger)
    await providerRow({ providerId: 'openai-embed', modelId: 'gpt-5' })
    await favoriteRow({ providerId: 'anthropic', modelId: 'claude-opus-4-7' })
    await expect(screen.queryAllByRole('option', { name: /text-embedding-3-small/ })).toHaveLength(
      0,
    )

    const search = screen.getByRole('combobox')
    await userEvent.type(search, 'text-embedding')
    await screen.findByText(t('modelPicker.noMatch', { query: 'text-embedding' }))
    await expect(screen.queryAllByRole('option', { name: /text-embedding-3-small/ })).toHaveLength(
      0,
    )
    await userEvent.clear(search)

    // Move off the embedding model first, so the custom add has something to change.
    await userEvent.click(await providerRow({ providerId: 'openai-embed', modelId: 'gpt-5' }))
    await waitFor(() => expect(screen.getByText('value: openai-embed / gpt-5')).toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: selectedModel('gpt-5') }))
    await userEvent.click(
      await screen.findByRole('button', { name: t('modelPicker.addCustomExpand') }),
    )
    const modelId = screen.getByPlaceholderText(t('modelPicker.modelIdPlaceholder'))
    await userEvent.clear(modelId)
    await userEvent.type(modelId, EMBEDDING_REF.modelId)
    await userEvent.click(screen.getByRole('button', { name: t('modelPicker.add') }))
    await waitFor(() =>
      expect(
        screen.getByText(`value: openai-embed / ${EMBEDDING_REF.modelId}`),
      ).toBeInTheDocument(),
    )
  },
}

// Stresses the inline composer's `Under:` panel scroll cap. With 10+
// providers the panel hits its 180px max-height and the inner ScrollView
// becomes the scroll surface — verify by opening the picker, tapping
// `+ Add custom model…`, then tapping `Under:` and confirming the panel
// doesn't push Cancel/Add off-screen.
const MANY_PROVIDERS: ProviderSource[] = Array.from({ length: 12 }, (_, i) => ({
  id: `provider-${i + 1}`,
  name: `Provider ${i + 1} ${['Anthropic', 'OpenAI', 'OpenRouter', 'Mistral', 'Cohere', 'Google'][i % 6]}`,
  models: [{ id: `model-${i + 1}-default` }, { id: `model-${i + 1}-mini` }],
  hasFetchedList: true,
}))

export const ManyProvidersComposer: Story = {
  render: () => (
    <DemoPicker
      providers={MANY_PROVIDERS}
      initialValue={{ providerId: 'provider-1', modelId: 'model-1-default' }}
      initialFavorites={[]}
    />
  ),
  // The `Under:` options sit in a listbox the trigger names, not loose in the page.
  play: async () => {
    await userEvent.click(
      screen.getByRole('button', {
        name: t('modelPicker.selectedModel', { modelId: 'model-1-default' }),
      }),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: t('modelPicker.addCustomExpand') }),
    )
    const under = await screen.findByRole('button', { name: MANY_PROVIDERS[0]!.name })
    await userEvent.click(under)
    const option = await screen.findByRole('option', { name: MANY_PROVIDERS[11]!.name })
    const owner = option.closest('[role="listbox"]')
    await expect(owner).not.toBeNull()
    await expect(screen.getByRole('listbox', { name: t('modelPicker.providerListLabel') })).toBe(
      owner,
    )
    await expect(under).toHaveAttribute('aria-controls', owner!.id)
    // Twelve providers overflow the panel's cap, so the options scroll inside it.
    await expect(owner!.getBoundingClientRect().height).toBeLessThanOrEqual(181)
  },
}

export const LongModelNames: Story = {
  render: () => (
    <DemoPicker
      providers={[LONG_NAMES_PROVIDER, ANTHROPIC]}
      initialValue={{
        providerId: 'longnames',
        modelId: 'anthropic/claude-3-5-sonnet-20241022-with-very-long-name',
      }}
      initialFavorites={[
        {
          providerId: 'longnames',
          modelId: 'anthropic/claude-3-5-sonnet-20241022-with-very-long-name',
        },
      ]}
    />
  ),
}

// The selection is also a favorite, so it has a twin in the strip at the top; the
// picker must anchor the provider-section row, the one far down the list.
export const OpensScrolledToSelection: Story = {
  render: () => (
    <DemoPicker
      providers={[ANTHROPIC, BULK_PROVIDER]}
      initialValue={BULK_SELECTED}
      initialFavorites={[BULK_SELECTED]}
    />
  ),
  play: async () => {
    await userEvent.click(
      screen.getByRole('button', {
        name: t('modelPicker.selectedModel', { modelId: BULK_SELECTED.modelId }),
      }),
    )
    await waitFor(
      async () => {
        const listbox = screen.getByRole('listbox')
        const row = screen
          .getAllByRole('option', { name: /model-50/ })
          .find((el) => el.id.endsWith('-provider-bulk-model-50'))
        await expect(row).toBeDefined()
        const box = listbox.getBoundingClientRect()
        const rect = row!.getBoundingClientRect()
        const center = (rect.top + rect.bottom) / 2
        await expect(center).toBeGreaterThan(box.top + box.height / 3)
        await expect(center).toBeLessThan(box.top + (2 * box.height) / 3)
      },
      { timeout: 5000 },
    )
  },
}

export const Disabled: Story = {
  render: () => (
    <View className="flex-col gap-3">
      <ProviderModelPicker
        value={{ providerId: 'anthropic', modelId: 'claude-sonnet-4-7' }}
        onChange={() => undefined}
        providers={ALL_PROVIDERS}
        favorites={[]}
        onFavoriteToggle={() => undefined}
        onAddCustom={() => undefined}
        disabled
        disabledReason="Generation in progress — fields lock until complete"
      />
    </View>
  ),
}

// No ThemeMatrix — picker portals through Popover / Sheet, escaping per-row theme scope.
