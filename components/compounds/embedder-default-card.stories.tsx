import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, mocked, screen, userEvent, waitFor } from 'storybook/test'

import {
  CORE_LOCAL_FILES,
  EMBEDDER_CATALOG,
  sanitizeModelDirName,
  type EmbedderTestResult,
  type InstalledModelInfo,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { hydrateAppSettings, installedModelsStore } from '@/lib/stores'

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
const localInstalled = (): Promise<InstalledModelInfo[]> =>
  Promise.resolve([
    {
      id: LOCAL_ENTRY.id,
      dirName: sanitizeModelDirName(LOCAL_ENTRY.id),
      sizeBytes: LOCAL_ENTRY.size_bytes,
      corruptMeta: false,
      source: 'catalog',
      installedAt: 0,
      dim: LOCAL_ENTRY.dim,
      files: Object.keys(LOCAL_ENTRY.files),
      missingFiles: [],
    },
  ])

const CUSTOM = 'acme/custom-embedder'
const BROKEN = 'acme/broken-embedder'

const READY_CUSTOM: InstalledModelInfo = {
  id: CUSTOM,
  dirName: 'acme--custom-embedder',
  sizeBytes: 40_000_000,
  corruptMeta: false,
  source: 'custom-import',
  installedAt: 1_700_000_000_000,
  dim: 512,
  files: [...CORE_LOCAL_FILES],
  missingFiles: [],
}

const MISSING_FILES_INSTALL: InstalledModelInfo = {
  id: BROKEN,
  dirName: 'acme--broken-embedder',
  sizeBytes: 20_000_000,
  corruptMeta: false,
  source: 'custom-import',
  installedAt: 1_700_000_000_000,
  dim: 512,
  files: [...CORE_LOCAL_FILES],
  missingFiles: ['tokenizer.json'],
}

const mixedInstalled = async (): Promise<InstalledModelInfo[]> => [
  ...(await localInstalled()),
  READY_CUSTOM,
  MISSING_FILES_INSTALL,
]

const meta: Meta<typeof EmbedderDefaultCard> = {
  title: 'Compounds/EmbedderDefaultCard',
  component: EmbedderDefaultCard,
  parameters: { layout: 'padded' },
  // The installed-models store is shared; a prior story's listing would show until this one lands.
  beforeEach: () => {
    installedModelsStore.__reset()
  },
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
      expect.anything(),
      undefined,
    )
  },
}

function deferredTest(): {
  promise: Promise<EmbedderTestResult>
  resolve: (result: EmbedderTestResult) => void
} {
  let resolve: (result: EmbedderTestResult) => void = () => {}
  const promise = new Promise<EmbedderTestResult>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

let localTestPending = deferredTest()

export const LocalTestRecordsThroughTheInstall: Story = {
  args: {
    listInstalled: fn(localInstalled),
    onManage: fn(),
    testLocal: fn(() => localTestPending.promise),
  },
  beforeEach: () => {
    localTestPending = deferredTest()
    return seed({
      embeddingModelId: LOCAL_ENTRY.id,
      defaultStorySettings: { embeddingBackend: 'local' },
    })()
  },
  play: async ({ args }) => {
    const { listInstalled, testLocal } = args
    if (listInstalled == null || testLocal == null) throw new Error('The story injects both seams')
    const testButton = await screen.findByRole('button', {
      name: t('settings:embedderDefault.testButton'),
    })
    await mocked(listInstalled).mock.results[0]?.value
    await waitFor(() => expect(testButton).not.toHaveAttribute('aria-disabled', 'true'))
    const listed = mocked(listInstalled).mock.calls.length

    await userEvent.click(testButton)

    await waitFor(() => expect(testLocal).toHaveBeenCalledTimes(1))
    expect(testLocal).toHaveBeenCalledWith(
      expect.objectContaining({ id: LOCAL_ENTRY.id, corruptMeta: false }),
    )
    // A scan before the test settles would read the old outcome.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(mocked(listInstalled).mock.calls.length).toBe(listed)

    localTestPending.resolve({ ok: true, dim: LOCAL_ENTRY.dim, ms: 7 })

    expect(
      await screen.findByText(
        t('settings:embedderDefault.testOk', { dim: LOCAL_ENTRY.dim, ms: 7 }),
      ),
    ).toBeInTheDocument()
    await waitFor(() => expect(mocked(listInstalled).mock.calls.length).toBe(listed + 1))
  },
}

export const LocalListsReadyInstallsById: Story = {
  args: { listInstalled: mixedInstalled, onManage: fn() },
  beforeEach: seed({
    embeddingModelId: LOCAL_ENTRY.id,
    defaultStorySettings: { embeddingBackend: 'local' },
  }),
  play: async () => {
    expect(await screen.findByRole('radio', { name: CUSTOM })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: LOCAL_ENTRY.displayName })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.queryByRole('radio', { name: BROKEN })).not.toBeInTheDocument()
    expect(
      screen.queryByText(t('settings:embedderDefault.notInstalled', { id: LOCAL_ENTRY.id })),
    ).not.toBeInTheDocument()
  },
}

export const LocalDefaultNotInstalled: Story = {
  args: { listInstalled: localInstalled, onManage: fn() },
  beforeEach: seed({
    embeddingModelId: 'acme/removed-embedder',
    defaultStorySettings: { embeddingBackend: 'local' },
  }),
  play: async () => {
    expect(
      await screen.findByText(
        t('settings:embedderDefault.notInstalled', { id: 'acme/removed-embedder' }),
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).toBeDisabled()
  },
}

export const LocalDefaultDamaged: Story = {
  args: { listInstalled: mixedInstalled, onManage: fn() },
  beforeEach: seed({
    embeddingModelId: BROKEN,
    defaultStorySettings: { embeddingBackend: 'local' },
  }),
  play: async () => {
    expect(
      await screen.findByText(t('settings:embedderDefault.notInstalled', { id: BROKEN })),
    ).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: BROKEN })).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).toBeDisabled()
  },
}

export const LocalDefaultNotFlaggedWhileListing: Story = {
  // A listing that hasn't landed can't say the stored default is gone.
  args: { listInstalled: () => new Promise<InstalledModelInfo[]>(() => {}), onManage: fn() },
  beforeEach: seed({
    embeddingModelId: 'acme/removed-embedder',
    defaultStorySettings: { embeddingBackend: 'local' },
  }),
  play: async () => {
    expect(await screen.findByText(t('settings:embedderDefault.localLoading'))).toBeInTheDocument()
    expect(
      screen.queryByText(
        t('settings:embedderDefault.notInstalled', { id: 'acme/removed-embedder' }),
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).toBeDisabled()
  },
}
