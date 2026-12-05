import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { EMBEDDER_CATALOG, type testEmbedder } from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { hydrateAppSettings } from '@/lib/stores'

import { EmbedderDefaultCard } from './embedder-default-card'

const [LOCAL_ENTRY] = EMBEDDER_CATALOG.models

type RawConfig = {
  providers?: unknown[]
  embeddingModelId?: string | null
  embeddingProviderId?: string | null
  defaultStorySettings?: Record<string, unknown>
}

const seed = (config: RawConfig) => async () => {
  await hydrateAppSettings(async () => ({
    providers: [],
    profiles: [],
    assignments: {},
    defaultProviderId: null,
    embeddingModelId: null,
    embeddingProviderId: null,
    defaultStorySettings: {},
    diagnostics: { enabled: false, debug_level_enabled: false },
    ...config,
  }))
}

const PROVIDER_WITH_EMBEDDING_MODELS = {
  id: 'prov-openai-compat',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: 'sk-test',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'text-embedding-3-small', capabilities: { embedding: true } },
    { id: 'text-embedding-3-large', capabilities: { embedding: true } },
    { id: 'gpt-4o-mini', capabilities: { reasoning: true } },
  ],
}

const noneInstalled = () => Promise.resolve([])
const localInstalled = () =>
  Promise.resolve([{ id: LOCAL_ENTRY.id, sizeBytes: LOCAL_ENTRY.size_bytes }])

const meta: Meta<typeof EmbedderDefaultCard> = {
  title: 'Compounds/EmbedderDefaultCard',
  component: EmbedderDefaultCard,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <View style={{ width: 480 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof EmbedderDefaultCard>

export const LocalWithInstalled: Story = {
  args: { listInstalled: localInstalled, onManage: fn() },
  beforeEach: seed({
    embeddingModelId: LOCAL_ENTRY.id,
    defaultStorySettings: { embeddingBackend: 'local' },
  }),
}

export const LocalEmpty: Story = {
  args: { listInstalled: noneInstalled, onManage: fn() },
  beforeEach: seed({ defaultStorySettings: { embeddingBackend: 'local' } }),
}

export const ProviderCapabilityFiltered: Story = {
  args: { listInstalled: noneInstalled, onManage: fn() },
  beforeEach: seed({
    providers: [PROVIDER_WITH_EMBEDDING_MODELS],
    embeddingProviderId: PROVIDER_WITH_EMBEDDING_MODELS.id,
    embeddingModelId: 'text-embedding-3-small',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
}

export const ProviderFreeTextFallback: Story = {
  args: { listInstalled: noneInstalled, onManage: fn() },
  beforeEach: seed({
    providers: [PROVIDER_WITH_EMBEDDING_MODELS],
    embeddingProviderId: PROVIDER_WITH_EMBEDDING_MODELS.id,
    embeddingModelId: 'text-embedding-3-custom-finetune',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
}

export const ProviderEmpty: Story = {
  args: { listInstalled: noneInstalled, onManage: fn() },
  beforeEach: seed({ defaultStorySettings: { embeddingBackend: 'provider' } }),
}

// A provider probe must declare an unknown dim, since the probe is what
// discovers it. Pinned because 0 type-checks in the same slot as a real dim
// and silently makes the service reject every response.
export const ProviderProbeDeclaresUnknownDim: Story = {
  args: {
    listInstalled: noneInstalled,
    onManage: fn(),
    runTest: fn(async () => ({ ok: true as const, dim: 1024, ms: 1 })),
  },
  beforeEach: seed({
    providers: [PROVIDER_WITH_EMBEDDING_MODELS],
    embeddingProviderId: PROVIDER_WITH_EMBEDDING_MODELS.id,
    embeddingModelId: 'text-embedding-3-small',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async ({ args }) => {
    await userEvent.click(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    await waitFor(() => expect(args.runTest).toHaveBeenCalled())
    expect(args.runTest).toHaveBeenCalledWith(
      expect.objectContaining({ backend: 'provider', dim: null }),
      expect.anything(),
    )
  },
}

// The real writer needs the Electron DB bridge, which Storybook lacks. The probe hands a failed
// test back unchanged, so this result stands in for the writer's `not-listed` refusal.
const NOT_LISTED_MESSAGE =
  'A model fetch has landed, and the model is neither cached nor a custom id'
const probeNotListed = async () =>
  ({ ok: false, kind: 'not-listed', message: NOT_LISTED_MESSAGE }) as unknown as Awaited<
    ReturnType<typeof testEmbedder>
  >

export const ProviderTestShowsNotListed: Story = {
  args: { listInstalled: noneInstalled, onManage: fn(), runTest: fn(probeNotListed) },
  beforeEach: seed({
    providers: [PROVIDER_WITH_EMBEDDING_MODELS],
    embeddingProviderId: PROVIDER_WITH_EMBEDDING_MODELS.id,
    embeddingModelId: 'text-embedding-3-small',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    await userEvent.click(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    expect(
      await screen.findByText(
        "This model isn't in the provider's model list. Add it as a custom model id to use it.",
      ),
    ).toBeVisible()
    expect(screen.getByText(NOT_LISTED_MESSAGE)).toBeVisible()
  },
}
