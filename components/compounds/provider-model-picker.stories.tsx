import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { expectCheckInside } from '@/components/ui/selected-check-probe'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'

import {
  ProviderModelPicker,
  type ModelEntry,
  type ModelRef,
  type ProviderSource,
} from './provider-model-picker'
import { pickerRowId } from './provider-model-picker-scroll'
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

// Rows carry `<list id>-<pickerRowId>` ids; the list id is a useId.
function optionRowNow(source: 'favorite' | 'provider', ref: ModelRef): HTMLElement | undefined {
  const suffix = `-${pickerRowId(source, ref)}`
  return screen.queryAllByRole('option').find((el) => el.id.endsWith(suffix))
}

function providerRowNow(ref: ModelRef): HTMLElement {
  const row = optionRowNow('provider', ref)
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

/**
 * provider-model-picker.md → Favorites pinned section: a `[Provider]` Tag on the model id's line,
 * ahead of the capability column; the provider-section twin needs none.
 */
export const FavoriteRowCarriesProviderTag: Story = {
  render: () => <DemoPicker />,
  play: async () => {
    const ref: ModelRef = { providerId: 'openai', modelId: 'gpt-5' }
    await userEvent.click(screen.getByRole('button', { name: selectedModel('claude-sonnet-4-7') }))
    const favorite = await favoriteRow(ref)
    const id = within(favorite).getByText(ref.modelId).getBoundingClientRect()
    const tag = within(favorite).getByText('OpenAI').getBoundingClientRect()
    const caps = within(favorite)
      .getByTestId('model-picker-capability-reasoning')
      .getBoundingClientRect()
    const tagCenter = (tag.top + tag.bottom) / 2
    await expect(tagCenter).toBeGreaterThan(id.top)
    await expect(tagCenter).toBeLessThan(id.bottom)
    await expect(tag.left).toBeGreaterThanOrEqual(id.right)
    await expect(tag.right).toBeLessThanOrEqual(caps.left)
    await expect(within(await providerRow(ref)).queryByText('OpenAI')).toBeNull()
  },
}

/** The selected row keeps its check inside its own padding, in the popover and the phone's Sheet. */
async function expectCheckInsideItsRow(): Promise<void> {
  const ref: ModelRef = { providerId: 'anthropic', modelId: 'claude-sonnet-4-7' }
  await userEvent.click(screen.getByRole('button', { name: selectedModel(ref.modelId) }))
  for (const row of [await favoriteRow(ref), await providerRow(ref)]) await expectCheckInside(row)
}

export const SelectedRowShowsItsCheck: Story = {
  render: () => <DemoPicker />,
  play: expectCheckInsideItsRow,
}

export const SelectedRowShowsItsCheckOnPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <DemoPicker />,
  play: expectCheckInsideItsRow,
}

const MISSING_ID = 'claude-removed-model'
const MISSING_FAVORITE: ModelRef = { providerId: 'anthropic', modelId: 'claude-deprecated-model' }

function missingValueTrigger(): HTMLElement {
  return screen.getByRole('button', {
    name: t('modelPicker.selectedModel', { modelId: MISSING_ID }),
  })
}

async function favoriteRow(ref: ModelRef): Promise<HTMLElement> {
  let row: HTMLElement | undefined
  await waitFor(async () => {
    row = optionRowNow('favorite', ref)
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
    await expect(within(row).queryByText(`⚠ ${MISSING_FAVORITE.modelId}`)).toBeNull()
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
    // provider-model-picker.md → Favorites pinned section: the trigger's warning Tag, named by it.
    await expect(within(row).getByText(`⚠ ${MISSING_FAVORITE.modelId}`)).toBeInTheDocument()
    await expect(row).toHaveAccessibleName(new RegExp(`⚠ ${MISSING_FAVORITE.modelId}`))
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

const REMOVED_EMBEDDING_REF: ModelRef = { providerId: 'refreshed', modelId: 'embed-gone' }
const REFRESHED_PROVIDER: ProviderSource = {
  id: 'refreshed',
  name: 'Refreshed',
  models: [{ id: 'chat-1' }],
  hasFetchedList: true,
  notOfferedIds: [REMOVED_EMBEDDING_REF.modelId],
}

/**
 * A favourite the refreshed catalog dropped, whose retained override says embedding, is skipped
 * like any embedding favourite; a value naming it is still absent from the catalog, so it reads ⚠.
 */
export const RemovedEmbeddingFavoriteIsSkipped: Story = {
  render: () => (
    <DemoPicker
      providers={[REFRESHED_PROVIDER]}
      initialValue={REMOVED_EMBEDDING_REF}
      initialFavorites={[REMOVED_EMBEDDING_REF, { providerId: 'refreshed', modelId: 'chat-1' }]}
    />
  ),
  play: async () => {
    const trigger = screen.getByRole('button', {
      name: selectedModel(REMOVED_EMBEDDING_REF.modelId),
    })
    await expect(
      within(trigger).getByText(`⚠ ${REMOVED_EMBEDDING_REF.modelId}`),
    ).toBeInTheDocument()

    await userEvent.click(trigger)
    await favoriteRow({ providerId: 'refreshed', modelId: 'chat-1' })
    await expect(screen.queryAllByRole('option', { name: /embed-gone/ })).toHaveLength(0)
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

async function openComposer() {
  await userEvent.click(
    await screen.findByRole('button', { name: t('modelPicker.addCustomExpand') }),
  )
  return screen.findByPlaceholderText(t('modelPicker.modelIdPlaceholder'))
}

const composerGone = () =>
  waitFor(() =>
    expect(screen.queryByPlaceholderText(t('modelPicker.modelIdPlaceholder'))).toBeNull(),
  )

async function escapeCancelsTheComposer() {
  const trigger = screen.getByRole('button', { name: selectedModel('claude-sonnet-4-7') })
  const expectStillOpen = async () => {
    // Longer than a Popover takes to go, so a close that was coming has landed.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  }
  await userEvent.click(trigger)

  await userEvent.type(await openComposer(), 'my-model')
  await userEvent.keyboard('{Escape}')
  await composerGone()
  await expectStillOpen()
  expect(screen.getByRole('button', { name: t('modelPicker.addCustomExpand') })).toHaveFocus()

  // Cancel drops the text, and right after the opening press nothing in the form has the focus.
  expect(await openComposer()).toHaveValue('')
  await userEvent.keyboard('{Escape}')
  await composerGone()
  await expectStillOpen()

  await openComposer()
  await userEvent.click(screen.getByRole('button', { name: 'Anthropic' }))
  await userEvent.keyboard('{Escape}')
  await composerGone()
  await expectStillOpen()

  // The search field keeps its own Escape beside an open form.
  await openComposer()
  const search = screen.getByRole('combobox')
  await userEvent.type(search, 'claude')
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(search).toHaveValue(''))
  expect(screen.getByPlaceholderText(t('modelPicker.modelIdPlaceholder'))).toBeInTheDocument()

  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
}

/** provider-model-picker.md → Keyboard: in the open composer Esc is Cancel, not the picker's close. */
export const EscapeCancelsTheComposer: Story = {
  render: () => <DemoPicker />,
  play: escapeCancelsTheComposer,
}

export const EscapeCancelsTheComposerOnPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <DemoPicker />,
  play: async () => {
    await waitFor(() => expect(window.innerWidth).toBeLessThan(640))
    await escapeCancelsTheComposer()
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
        const row = optionRowNow('provider', BULK_SELECTED)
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

const LIST_WAIT = { timeout: 5000 }
const DISABLED_VALUE: ModelRef = { providerId: 'anthropic', modelId: 'claude-sonnet-4-7' }
const pickWhileGated = fn()
const GATE_REASON = 'Generation in progress — fields lock until complete'

const listGone = () => waitFor(() => expect(screen.queryByRole('listbox')).toBeNull(), LIST_WAIT)

// F2 flips `disabled` through a capture-phase listener: a button click would itself dismiss the
// popover or sheet (outside click, backdrop) and pass the force-close vacuously.
function DisableToggleHarness() {
  const [disabled, setDisabled] = useState(true)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') setDisabled((prev) => !prev)
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [])
  // min-h-screen: the phone Sheet sizes against the story root.
  return (
    <View className="min-h-screen flex-col gap-3">
      <ProviderModelPicker
        value={DISABLED_VALUE}
        onChange={pickWhileGated}
        providers={ALL_PROVIDERS}
        favorites={[]}
        onFavoriteToggle={() => undefined}
        onAddCustom={() => undefined}
        disabled={disabled}
        disabledReason={GATE_REASON}
      />
      <TierMark />
    </View>
  )
}

// provider-model-picker.md → Trigger, Disabled state: a run starting while the list is open
// closes it; the disabled trigger can't reopen it; re-enabled, it opens again.
async function playForceClose({ phone }: { phone: boolean }) {
  pickWhileGated.mockClear()
  await waitForTier(phone ? 'phone' : 'desktop')
  const trigger = screen.getByRole('button', { name: selectedModel(DISABLED_VALUE.modelId) })
  await expect(trigger).toHaveAttribute('aria-disabled', 'true')
  // provider-model-picker.md → Props: the run gate's reason as the trigger's web tooltip.
  await expect(trigger.closest('[title]')).toHaveAttribute('title', GATE_REASON)

  await userEvent.keyboard('{F2}')
  await waitFor(() => expect(trigger).not.toHaveAttribute('aria-disabled', 'true'))
  await expect(trigger.closest('[title]')).toBeNull()
  await userEvent.click(trigger)
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'))
  await screen.findByRole('listbox', undefined, LIST_WAIT)

  await userEvent.keyboard('{F2}')
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
  await waitFor(() => expect(trigger).toHaveAttribute('aria-disabled', 'true'))
  await listGone()

  // rnweb-disabled-under-focus-blurs: focus sits on the picker's own wrapper, never <body>. Read
  // before any click, which focuses the wrapper itself; the settle lets a late focus return land.
  await new Promise((resolve) => setTimeout(resolve, 300))
  const holder = document.activeElement as HTMLElement | null
  await expect(holder).not.toBe(document.body)
  await expect(holder).not.toBe(trigger)
  await expect(holder?.getAttribute('tabindex')).toBe('-1')
  await expect(holder?.contains(trigger)).toBe(true)

  // A disabled trigger can't reopen it.
  await userEvent.click(trigger, { pointerEventsCheck: 0 })
  await new Promise((resolve) => setTimeout(resolve, 300))
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(screen.queryByRole('listbox')).toBeNull()
  await expect(pickWhileGated).not.toHaveBeenCalled()
  await expect(trigger).toHaveAccessibleName(selectedModel(DISABLED_VALUE.modelId))
  // The disabled trigger is pointer-events: none, so the browser's hit test must reach the wrapper.
  const rect = trigger.getBoundingClientRect()
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
  await expect(hit?.closest('[title]')).toHaveAttribute('title', GATE_REASON)

  await userEvent.keyboard('{F2}')
  await waitFor(() => expect(trigger).not.toHaveAttribute('aria-disabled', 'true'))
  await userEvent.click(trigger)
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'))
  await screen.findByRole('listbox', undefined, LIST_WAIT)
}

export const Disabled: Story = {
  render: () => <DisableToggleHarness />,
  play: () => playForceClose({ phone: false }),
}

export const DisabledPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => <DisableToggleHarness />,
  play: () => playForceClose({ phone: true }),
}

const sectionHeader = (name: string, count: number) =>
  t('modelPicker.sectionHeader', { name, count })
const refreshLabel = (name: string) => t('modelPicker.refreshProvider', { name })

function CountsDemo() {
  return (
    <View className="min-h-screen">
      <DemoPicker />
      <TierMark />
    </View>
  )
}

// Each provider header counts its visible rows and follows the filter; with no
// `onRefreshProvider` there is no `↻`.
async function playHeaderCounts({ phone }: { phone: boolean }) {
  await waitForTier(phone ? 'phone' : 'desktop')
  await userEvent.click(screen.getByRole('button', { name: selectedModel('claude-sonnet-4-7') }))
  await screen.findByRole('group', { name: sectionHeader('Anthropic', 4) }, LIST_WAIT)
  await expect(screen.getByRole('group', { name: sectionHeader('OpenAI', 3) })).toBeInTheDocument()
  for (const name of ['Anthropic', 'OpenAI', 'OpenRouter']) {
    await expect(screen.queryByRole('button', { name: refreshLabel(name) })).toBeNull()
  }

  await userEvent.type(screen.getByRole('combobox'), 'sonnet')
  await screen.findByRole('group', { name: sectionHeader('Anthropic', 2) })
  await expect(
    screen.getByRole('group', { name: sectionHeader('OpenRouter', 1) }),
  ).toBeInTheDocument()
  await expect(screen.queryByRole('group', { name: /^OpenAI/ })).toBeNull()
}

export const SectionHeaderCountsFollowFilter: Story = {
  render: () => <CountsDemo />,
  play: () => playHeaderCounts({ phone: false }),
}

export const SectionHeaderCountsFollowFilterPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => <CountsDemo />,
  play: () => playHeaderCounts({ phone: true }),
}

const REFRESH_PROVIDERS: ProviderSource[] = [
  {
    id: 'alpha',
    name: 'Alpha',
    models: [{ id: 'alpha-1' }, { id: 'alpha-2' }, { id: 'alpha-shared' }],
    hasFetchedList: true,
  },
  {
    id: 'beta',
    name: 'Beta',
    models: [{ id: 'beta-1' }, { id: 'beta-2' }, { id: 'beta-shared' }],
    hasFetchedList: true,
  },
  {
    id: 'gamma',
    name: 'Gamma',
    models: Array.from({ length: 40 }, (_, i) => ({
      id: `gamma-shared-${String(i).padStart(2, '0')}`,
    })),
    hasFetchedList: true,
  },
]
// What a refresh stores for Beta: one model more, and `beta-shared` gone. Gamma only gains one,
// so its section stays long enough to scroll to the top.
const REFRESHED_MODELS: ModelEntry[] = [
  { id: 'beta-1' },
  { id: 'beta-2' },
  { id: 'beta-3' },
  { id: 'beta-4' },
]

const refreshProviderSpy = fn()
let landRefresh: (() => void) | null = null
let settleRefreshUnchanged: (() => void) | null = null
let failRefresh: ((reason: Error) => void) | null = null

function resetRefreshHarness() {
  refreshProviderSpy.mockClear()
  landRefresh = null
  settleRefreshUnchanged = null
  failRefresh = null
}

function landPendingRefresh() {
  if (landRefresh === null) throw new Error('No refresh is pending')
  landRefresh()
}

// A refresh that stores nothing new: the promise settles and `providers` keeps its identity.
function settlePendingRefreshUnchanged() {
  if (settleRefreshUnchanged === null) throw new Error('No refresh is pending')
  settleRefreshUnchanged()
}

function failPendingRefresh(reason: Error) {
  if (failRefresh === null) throw new Error('No refresh is pending')
  failRefresh(reason)
}

// Lands when the play says so: the source swaps, then the promise settles, as the real writer does.
function RefreshDemo({
  initialProviders = REFRESH_PROVIDERS,
  favorites = [],
  refreshedModels = REFRESHED_MODELS,
}: {
  initialProviders?: ProviderSource[]
  favorites?: ModelRef[]
  refreshedModels?: ModelEntry[]
}) {
  const [providers, setProviders] = useState(initialProviders)
  const [value, setValue] = useState<ModelRef | null>(null)
  const onRefreshProvider = useCallback(
    (providerId: string) => {
      refreshProviderSpy(providerId)
      return new Promise<void>((resolve, reject) => {
        settleRefreshUnchanged = resolve
        failRefresh = reject
        landRefresh = () => {
          setProviders((prev) =>
            prev.map((p) => {
              if (p.id !== providerId) return p
              const models =
                providerId === 'gamma' ? [...p.models, { id: 'gamma-extra' }] : refreshedModels
              return { ...p, models }
            }),
          )
          resolve()
        }
      })
    },
    [refreshedModels],
  )
  return (
    <View className="min-h-screen flex-col gap-3">
      <ProviderModelPicker
        value={value}
        onChange={setValue}
        providers={providers}
        favorites={favorites}
        onFavoriteToggle={() => undefined}
        onAddCustom={() => undefined}
        onRefreshProvider={onRefreshProvider}
      />
      <TierMark />
    </View>
  )
}

function headerSlot(label: string): HTMLElement {
  const slot = screen.getByText(label).closest<HTMLElement>('[data-index]')
  if (slot === null) throw new Error(`No list slot holds the header ${label}`)
  return slot
}

// Retried: the virtualizer re-targets while rows measure, and CI runs plays several times slower.
async function expectSectionAtTop(label: string, firstRow: ModelRef) {
  await waitFor(
    async () => {
      const box = screen.getByRole('listbox').getBoundingClientRect()
      const head = headerSlot(label).getBoundingClientRect()
      const row = providerRowNow(firstRow).getBoundingClientRect()
      await expect(Math.abs(head.top - box.top)).toBeLessThanOrEqual(1)
      await expect(row.top).toBeGreaterThanOrEqual(head.bottom - 1)
      await expect(row.bottom).toBeLessThanOrEqual(box.bottom + 1)
    },
    { timeout: 5000 },
  )
}

async function waitForStableScroll(listbox: HTMLElement) {
  await waitFor(async () => {
    const top = listbox.scrollTop
    await new Promise((resolve) => setTimeout(resolve, 100))
    await expect(listbox.scrollTop).toBe(top)
  }, LIST_WAIT)
}

async function playRefreshReanchors({ phone }: { phone: boolean }) {
  resetRefreshHarness()
  await waitForTier(phone ? 'phone' : 'desktop')
  await userEvent.click(screen.getByRole('button', { name: t('modelPicker.placeholder') }))
  const listbox = await screen.findByRole('listbox', undefined, LIST_WAIT)
  if (!phone) {
    // The `↻` is a Tab stop between the search and the footer; a row never takes focus.
    const search = screen.getByRole('combobox')
    await waitFor(() => expect(search).toHaveFocus())
    await userEvent.tab()
    await expect(document.activeElement).toHaveAccessibleName(refreshLabel('Alpha'))
    await userEvent.tab({ shift: true })
    await expect(search).toHaveFocus()
  }

  const beta = await screen.findByRole('group', { name: sectionHeader('Beta', 3) })
  const refresh = within(beta).getByRole('button', { name: refreshLabel('Beta') })
  await userEvent.click(refresh)
  await waitFor(() => expect(refreshProviderSpy).toHaveBeenCalledWith('beta'))
  await waitFor(() => expect(refresh).toHaveAttribute('aria-busy', 'true'))
  // A second press while it runs starts nothing, and nothing moves before the list lands.
  await userEvent.click(refresh)
  await expect(refreshProviderSpy).toHaveBeenCalledTimes(1)
  await expect(listbox.scrollTop).toBe(0)

  landPendingRefresh()
  await screen.findByRole('group', { name: sectionHeader('Beta', 4) })
  await expectSectionAtTop(sectionHeader('Beta', 4), { providerId: 'beta', modelId: 'beta-1' })
  await waitFor(() =>
    expect(screen.getByRole('button', { name: refreshLabel('Beta') })).toHaveAttribute(
      'aria-busy',
      'false',
    ),
  )

  // A second refresh, on another section, re-anchors too.
  const gamma = screen.getByRole('group', { name: sectionHeader('Gamma', 40) })
  await userEvent.click(within(gamma).getByRole('button', { name: refreshLabel('Gamma') }))
  await waitFor(() => expect(refreshProviderSpy).toHaveBeenCalledWith('gamma'))
  landPendingRefresh()
  await screen.findByRole('group', { name: sectionHeader('Gamma', 41) })
  await expectSectionAtTop(sectionHeader('Gamma', 41), {
    providerId: 'gamma',
    modelId: 'gamma-shared-00',
  })
}

/** A section's `↻` refreshes that provider and re-anchors to its top once the list lands. */
export const SectionRefreshReanchors: Story = {
  render: () => <RefreshDemo />,
  play: () => playRefreshReanchors({ phone: false }),
}

export const SectionRefreshReanchorsPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => <RefreshDemo />,
  play: () => playRefreshReanchors({ phone: true }),
}

// The refreshed section has no visible row under the filter when it settles.
async function playRefreshOfFilteredOutSection({ phone }: { phone: boolean }) {
  resetRefreshHarness()
  await waitForTier(phone ? 'phone' : 'desktop')
  await userEvent.click(screen.getByRole('button', { name: t('modelPicker.placeholder') }))
  const search = await screen.findByRole('combobox', undefined, LIST_WAIT)
  await userEvent.type(search, 'shared')
  const beta = await screen.findByRole('group', { name: sectionHeader('Beta', 1) })
  await userEvent.click(within(beta).getByRole('button', { name: refreshLabel('Beta') }))
  await waitFor(() => expect(refreshProviderSpy).toHaveBeenCalledWith('beta'))
  // The highlight moves down into Gamma, so a fault that scrolls to the top shows; scrolling by
  // hand would be pulled back, since a search keeps its highlighted row in view.
  const listbox = screen.getByRole('listbox')
  await screen.findByRole('group', { name: sectionHeader('Gamma', 40) })
  await userEvent.click(search)
  await userEvent.keyboard('{ArrowDown}'.repeat(15))
  await waitFor(() => expect(listbox.scrollTop).toBeGreaterThan(100))
  await waitForStableScroll(listbox)
  const scrolled = listbox.scrollTop

  // The refreshed catalog drops beta-shared: under the filter Beta has no row left to anchor on.
  landPendingRefresh()
  await waitFor(() =>
    expect(screen.queryByRole('group', { name: sectionHeader('Beta', 1) })).toBeNull(),
  )
  await new Promise((resolve) => setTimeout(resolve, 300))
  // The substrate may nudge the highlighted row back into view as Beta's rows go; it stays far down.
  await expect(Math.abs(listbox.scrollTop - scrolled)).toBeLessThan(40)
  await expect(screen.getByRole('group', { name: sectionHeader('Gamma', 40) })).toBeInTheDocument()
  await expect(refreshProviderSpy).toHaveBeenCalledTimes(1)
}

export const SectionRefreshOfFilteredOutSection: Story = {
  render: () => <RefreshDemo />,
  play: () => playRefreshOfFilteredOutSection({ phone: false }),
}

export const SectionRefreshOfFilteredOutSectionPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => <RefreshDemo />,
  play: () => playRefreshOfFilteredOutSection({ phone: true }),
}

// Nothing else re-renders the header here, so only the picker's own release clears `aria-busy`.
async function playRefreshReleasesWithoutListChange({ phone }: { phone: boolean }) {
  resetRefreshHarness()
  await waitForTier(phone ? 'phone' : 'desktop')
  await userEvent.click(screen.getByRole('button', { name: t('modelPicker.placeholder') }))
  const beta = await screen.findByRole('group', { name: sectionHeader('Beta', 3) }, LIST_WAIT)
  await userEvent.click(within(beta).getByRole('button', { name: refreshLabel('Beta') }))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: refreshLabel('Beta') })).toHaveAttribute(
      'aria-busy',
      'true',
    ),
  )

  settlePendingRefreshUnchanged()
  await waitFor(() =>
    expect(screen.getByRole('button', { name: refreshLabel('Beta') })).toHaveAttribute(
      'aria-busy',
      'false',
    ),
  )
  await expect(screen.getByRole('group', { name: sectionHeader('Beta', 3) })).toBeInTheDocument()
  await expect(refreshProviderSpy).toHaveBeenCalledTimes(1)
}

export const SectionRefreshReleasesWithoutListChange: Story = {
  render: () => <RefreshDemo />,
  play: () => playRefreshReleasesWithoutListChange({ phone: false }),
}

export const SectionRefreshReleasesWithoutListChangePhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => <RefreshDemo />,
  play: () => playRefreshReleasesWithoutListChange({ phone: true }),
}

/** The rejections nothing handled while `run` and a settle pause go by. */
async function rejectionsEscapingDuring(run: () => Promise<void>): Promise<unknown[]> {
  const escaped: unknown[] = []
  const onEscape = (event: PromiseRejectionEvent) => {
    escaped.push(event.reason)
    event.preventDefault()
  }
  window.addEventListener('unhandledrejection', onEscape)
  try {
    await run()
    await new Promise((resolve) => setTimeout(resolve, 150))
  } finally {
    window.removeEventListener('unhandledrejection', onEscape)
  }
  return escaped
}

async function playRefreshRejects() {
  resetRefreshHarness()
  await waitForTier('desktop')
  await userEvent.click(screen.getByRole('button', { name: t('modelPicker.placeholder') }))
  const beta = await screen.findByRole('group', { name: sectionHeader('Beta', 3) }, LIST_WAIT)
  const refresh = within(beta).getByRole('button', { name: refreshLabel('Beta') })
  await userEvent.click(refresh)
  await waitFor(() => expect(refresh).toHaveAttribute('aria-busy', 'true'))

  const escaped = await rejectionsEscapingDuring(async () => {
    failPendingRefresh(new Error('The catalog fetch threw'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: refreshLabel('Beta') })).toHaveAttribute(
        'aria-busy',
        'false',
      ),
    )
  })
  await expect(escaped).toEqual([])
  await expect(logger.warn).toHaveBeenCalledWith(
    'app.model_picker_refresh_rejected',
    expect.objectContaining({ providerId: 'beta', error: 'The catalog fetch threw' }),
  )
}

/** A host whose refresh rejects: the picker logs it, nothing escapes, and the `↻` releases. */
export const SectionRefreshRejectionIsContained: Story = {
  render: () => <RefreshDemo />,
  beforeEach: () => {
    const warn = spyOn(logger, 'warn').mockImplementation(() => {})
    return () => warn.mockRestore()
  },
  play: () => playRefreshRejects(),
}

// A long section ahead of Beta, so a search's first match sits far above Beta's header.
const LONG_AHEAD_PROVIDERS: ProviderSource[] = [
  REFRESH_PROVIDERS[2]!,
  { ...REFRESH_PROVIDERS[1]!, models: [{ id: 'beta-1' }, { id: 'beta-shared' }] },
]

// With a search active its first match is highlighted, far above Beta: a press must neither scroll
// the list back to it nor unmount the pressed header.
async function playRefreshHoldsScrollAndFocus({ phone }: { phone: boolean }) {
  resetRefreshHarness()
  await waitForTier(phone ? 'phone' : 'desktop')
  await userEvent.click(screen.getByRole('button', { name: t('modelPicker.placeholder') }))
  const search = await screen.findByRole('combobox', undefined, LIST_WAIT)
  await userEvent.type(search, 'shared')
  const listbox = screen.getByRole('listbox')
  await screen.findByRole('group', { name: sectionHeader('Gamma', 40) })
  // Rows measure in as they mount and grow the list, so the bottom is re-sought until it holds.
  await waitFor(async () => {
    listbox.scrollTop = listbox.scrollHeight
    const top = listbox.scrollTop
    await new Promise((resolve) => setTimeout(resolve, 100))
    await expect(listbox.scrollTop).toBe(top)
    await expect(top + listbox.clientHeight).toBeGreaterThanOrEqual(listbox.scrollHeight - 1)
  }, LIST_WAIT)
  const scrolled = listbox.scrollTop
  await expect(scrolled).toBeGreaterThan(500)
  const beta = screen.getByRole('group', { name: sectionHeader('Beta', 1) })
  const refresh = within(beta).getByRole('button', { name: refreshLabel('Beta') })

  await userEvent.click(refresh)
  await waitFor(() => expect(refresh).toHaveAttribute('aria-busy', 'true'))
  await expect(refreshProviderSpy).toHaveBeenCalledWith('beta')
  // A negative check needs a settle window: the yank would land a frame or two after the press.
  await new Promise((resolve) => setTimeout(resolve, 300))
  await expect(listbox.scrollTop).toBe(scrolled)
  await expect(document.activeElement).toBe(refresh)

  // The refreshed catalog drops beta-shared, so under the filter Beta's section goes.
  landPendingRefresh()
  await waitFor(() =>
    expect(screen.queryByRole('group', { name: sectionHeader('Beta', 1) })).toBeNull(),
  )
  await expect(refreshProviderSpy).toHaveBeenCalledTimes(1)
  // The pressed `↻` went with its section: focus is back on the search, keys still drive it.
  await waitFor(() => expect(search).toHaveFocus())
  const highlighted = search.getAttribute('aria-activedescendant')
  await expect(highlighted).not.toBeNull()
  await userEvent.keyboard('{ArrowDown}')
  await waitFor(() => expect(search.getAttribute('aria-activedescendant')).not.toBe(highlighted))
}

export const SectionRefreshHoldsScrollAndFocus: Story = {
  render: () => <RefreshDemo initialProviders={LONG_AHEAD_PROVIDERS} />,
  play: () => playRefreshHoldsScrollAndFocus({ phone: false }),
}

export const SectionRefreshHoldsScrollAndFocusPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => <RefreshDemo initialProviders={LONG_AHEAD_PROVIDERS} />,
  play: () => playRefreshHoldsScrollAndFocus({ phone: true }),
}

// Beta's refresh stops offering the starred beta-2, so the Favorites strip above Beta loses a row.
const SHIFT_FAVORITES: ModelRef[] = [
  { providerId: 'alpha', modelId: 'alpha-1' },
  { providerId: 'beta', modelId: 'beta-2' },
]
const UNSTARRING_MODELS: ModelEntry[] = [
  { id: 'beta-1' },
  { id: 'beta-2', offered: false },
  { id: 'beta-3' },
]

// Every slot below the Favorites strip moves up one, Beta's header among them.
async function playRefreshKeepsFocusAsRowsShift({ phone }: { phone: boolean }) {
  resetRefreshHarness()
  await waitForTier(phone ? 'phone' : 'desktop')
  await userEvent.click(screen.getByRole('button', { name: t('modelPicker.placeholder') }))
  const beta = await screen.findByRole('group', { name: sectionHeader('Beta', 3) }, LIST_WAIT)
  const refresh = within(beta).getByRole('button', { name: refreshLabel('Beta') })
  await userEvent.click(refresh)
  await waitFor(() => expect(refresh).toHaveAttribute('aria-busy', 'true'))
  await expect(document.activeElement).toBe(refresh)

  landPendingRefresh()
  await screen.findByRole('group', { name: sectionHeader('Beta', 2) })
  await waitFor(() =>
    expect(optionRowNow('favorite', { providerId: 'beta', modelId: 'beta-2' })).toBeUndefined(),
  )
  await expectSectionAtTop(sectionHeader('Beta', 2), { providerId: 'beta', modelId: 'beta-1' })
  await waitFor(() => expect(refresh).toHaveAttribute('aria-busy', 'false'))
  await expect(document.activeElement).toBe(refresh)
}

/** A refresh that shifts the rows above its section keeps focus on the pressed `↻`. */
export const SectionRefreshKeepsFocusAsRowsShift: Story = {
  render: () => <RefreshDemo favorites={SHIFT_FAVORITES} refreshedModels={UNSTARRING_MODELS} />,
  play: () => playRefreshKeepsFocusAsRowsShift({ phone: false }),
}

export const SectionRefreshKeepsFocusAsRowsShiftPhone: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => <RefreshDemo favorites={SHIFT_FAVORITES} refreshedModels={UNSTARRING_MODELS} />,
  play: () => playRefreshKeepsFocusAsRowsShift({ phone: true }),
}

const UNFETCHED_BETA: ProviderSource = {
  id: 'beta',
  name: 'Beta',
  models: [],
  hasFetchedList: false,
}
const emptyNote = () => t('modelPicker.noModelsFetched')

/**
 * provider-model-picker.md → Section collapse: unfiltered, a provider with no models keeps its
 * header and `↻` over a muted line; a search hides it like any section with no match.
 */
export const EmptyProviderKeepsItsRefresh: Story = {
  render: () => <RefreshDemo initialProviders={[REFRESH_PROVIDERS[0]!, UNFETCHED_BETA]} />,
  play: async () => {
    resetRefreshHarness()
    await waitForTier('desktop')
    await userEvent.click(screen.getByRole('button', { name: t('modelPicker.placeholder') }))
    const beta = await screen.findByRole('group', { name: sectionHeader('Beta', 0) }, LIST_WAIT)
    await expect(within(beta).getByText(emptyNote())).toBeVisible()

    const search = screen.getByRole('combobox')
    await userEvent.type(search, 'alpha')
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: sectionHeader('Beta', 0) })).toBeNull(),
    )
    await expect(screen.queryByText(emptyNote())).toBeNull()
    await userEvent.clear(search)
    const back = await screen.findByRole('group', { name: sectionHeader('Beta', 0) })

    const refresh = within(back).getByRole('button', { name: refreshLabel('Beta') })
    await userEvent.click(refresh)
    await waitFor(() => expect(refreshProviderSpy).toHaveBeenCalledWith('beta'))
    landPendingRefresh()
    const refreshed = await screen.findByRole('group', { name: sectionHeader('Beta', 4) })
    await expect(within(refreshed).queryByText(emptyNote())).toBeNull()
    // One header tree with or without the note: the pressed `↻` stays mounted and focused.
    await expect(refresh.isConnected).toBe(true)
    await expect(document.activeElement).toBe(refresh)
  },
}

/** A provider with no models as the only section still draws its header, not the empty state. */
export const SoleEmptyProviderKeepsItsRefresh: Story = {
  render: () => <RefreshDemo initialProviders={[UNFETCHED_BETA]} />,
  play: async () => {
    await waitForTier('desktop')
    await userEvent.click(screen.getByRole('button', { name: t('modelPicker.placeholder') }))
    const beta = await screen.findByRole('group', { name: sectionHeader('Beta', 0) }, LIST_WAIT)
    await expect(within(beta).getByRole('button', { name: refreshLabel('Beta') })).toBeVisible()
    await expect(within(beta).getByText(emptyNote())).toBeVisible()
    await expect(screen.queryByText(t('modelPicker.noMatch', { query: '' }))).toBeNull()
  },
}

// No ThemeMatrix — picker portals through Popover / Sheet, escaping per-row theme scope.
