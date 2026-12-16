import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, mocked, screen, userEvent, waitFor, within } from 'storybook/test'

import { AppSettingsStaleStoreError, type ProviderEmbeddingDimResult } from '@/lib/actions'
import {
  CORE_LOCAL_FILES,
  EMBEDDER_CATALOG,
  sanitizeModelDirName,
  type EmbedderTestResult,
  type InstalledModelInfo,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings, installedModelsStore } from '@/lib/stores'

import { EmbedderDefaultCard } from './embedder-default-card'
import type { ProviderModelPick } from './embedder-default-options'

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

const COMPAT_A = {
  id: 'prov-compat-a',
  type: 'openai-compatible',
  displayName: 'Home llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'text-embedding-3-small', capabilities: { embedding: true } },
    { id: 'text-embedding-3-large', capabilities: { embedding: true } },
    { id: 'retired-embedder', capabilities: { embedding: true } },
    { id: 'gpt-4o-mini', capabilities: { reasoning: true } },
  ],
  customModelIds: ['acme/custom-embed'],
  capabilityOverrides: {
    'retired-embedder': { embedding: false },
    'acme/custom-embed': { embedding: true },
  },
}

const COMPAT_B = {
  id: 'prov-compat-b',
  type: 'openai-compatible',
  displayName: 'Office vLLM',
  apiKey: '',
  endpoint: 'http://10.0.0.5:8000/v1',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'text-embedding-3-small', capabilities: { embedding: true } },
    { id: 'llama3:8b', capabilities: { embedding: true } },
  ],
}

const ANTHROPIC = {
  id: 'prov-anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-test',
  favoriteModelIds: [],
  cachedModels: [{ id: 'claude-embed-preview', capabilities: { embedding: true } }],
}

const OK_PROBE: ProviderEmbeddingDimResult = { ok: true, dim: 1536, ms: 0 }

/** What a landed provider commit leaves in the store, for an injected commit to apply. */
async function storeProviderDefault(pick: ProviderModelPick): Promise<void> {
  const current = appSettingsStore.getAppSettings()
  await hydrateAppSettings(async () => ({
    ...current,
    embeddingProviderId: pick.providerId,
    embeddingModelId: pick.modelId,
    defaultStorySettings: { ...current.defaultStorySettings, embeddingBackend: 'provider' },
  }))
}

function providerPicker(): HTMLElement {
  return screen.getByRole('button', { name: t('settings:embedderDefault.modelSelectLabel') })
}

// Radix's SelectGroup is role="group", named by its SelectLabel: the provider's display name.
async function pickProviderModel(group: string, modelId: string): Promise<void> {
  await userEvent.click(
    await screen.findByRole('button', { name: t('settings:embedderDefault.modelSelectLabel') }),
  )
  const options = await screen.findByRole('group', { name: group })
  await userEvent.click(within(options).getByRole('option', { name: modelId }))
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

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

let localTestPending = deferred<EmbedderTestResult>()

export const LocalTestRecordsThroughTheInstall: Story = {
  args: {
    listInstalled: fn(localInstalled),
    onManage: fn(),
    testLocal: fn(() => localTestPending.promise),
  },
  beforeEach: () => {
    localTestPending = deferred<EmbedderTestResult>()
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

export const OnePickerGroupedByProvider: Story = {
  args: { listInstalled: noneInstalled, commitProvider: fn(async () => OK_PROBE) },
  beforeEach: seed({
    providers: [COMPAT_A, COMPAT_B, ANTHROPIC],
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async ({ args }) => {
    expect(
      await screen.findByRole('heading', { level: 2, name: t('settings:embedderDefault.heading') }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('radiogroup', { name: t('settings:embedderDefault.providerLabel') }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: t('settings:embedderDefault.providerLabel') }),
    ).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

    await userEvent.click(providerPicker())
    const home = await screen.findByRole('group', { name: 'Home llama.cpp' })
    const office = screen.getByRole('group', { name: 'Office vLLM' })
    expect(screen.queryByRole('group', { name: 'Anthropic' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'claude-embed-preview' })).not.toBeInTheDocument()
    for (const id of ['text-embedding-3-small', 'text-embedding-3-large', 'acme/custom-embed']) {
      expect(within(home).getByRole('option', { name: id })).toBeInTheDocument()
    }
    expect(within(home).queryByRole('option', { name: 'retired-embedder' })).not.toBeInTheDocument()
    expect(within(home).queryByRole('option', { name: 'gpt-4o-mini' })).not.toBeInTheDocument()

    await userEvent.click(within(office).getByRole('option', { name: 'text-embedding-3-small' }))
    await waitFor(() => expect(args.commitProvider).toHaveBeenCalledTimes(1))
    expect(args.commitProvider).toHaveBeenCalledWith({
      providerId: 'prov-compat-b',
      modelId: 'text-embedding-3-small',
    })
  },
}

export const ColonModelIdCommitsUnderItsProvider: Story = {
  args: { listInstalled: noneInstalled, commitProvider: fn(async () => OK_PROBE) },
  beforeEach: seed({
    providers: [COMPAT_A, COMPAT_B],
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async ({ args }) => {
    await pickProviderModel('Office vLLM', 'llama3:8b')
    await waitFor(() =>
      expect(args.commitProvider).toHaveBeenCalledWith({
        providerId: 'prov-compat-b',
        modelId: 'llama3:8b',
      }),
    )
  },
}

export const BackendToggleWritesNothing: Story = {
  args: {
    listInstalled: localInstalled,
    commitLocal: fn(async () => {}),
    commitProvider: fn(async () => OK_PROBE),
  },
  beforeEach: seed({
    providers: [COMPAT_A],
    embeddingModelId: LOCAL_ENTRY.id,
    defaultStorySettings: { embeddingBackend: 'local' },
  }),
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole('radio', { name: t('settings:embedderDefault.backendProvider') }),
    )
    expect(
      screen.getByRole('radio', { name: t('settings:embedderDefault.backendProvider') }),
    ).toBeChecked()
    expect(providerPicker()).toHaveTextContent(t('settings:embedderDefault.modelSelectPlaceholder'))
    const stored = appSettingsStore.getAppSettings()
    expect(stored.defaultStorySettings.embeddingBackend).toBe('local')
    expect(stored.embeddingModelId).toBe(LOCAL_ENTRY.id)
    expect(stored.embeddingProviderId).toBeNull()
    expect(args.commitLocal).not.toHaveBeenCalled()
    expect(args.commitProvider).not.toHaveBeenCalled()
  },
}

let commitPending = deferred<ProviderEmbeddingDimResult>()

export const HeldProbeDisablesTheCard: Story = {
  args: { listInstalled: noneInstalled, commitProvider: fn(() => commitPending.promise) },
  beforeEach: () => {
    commitPending = deferred<ProviderEmbeddingDimResult>()
    return seed({
      providers: [COMPAT_A],
      embeddingProviderId: 'prov-compat-a',
      embeddingModelId: 'text-embedding-3-small',
      defaultStorySettings: { embeddingBackend: 'provider' },
    })()
  },
  play: async ({ args }) => {
    // A stored pair enables Test, so only the held probe can disable it below.
    expect(
      await screen.findByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).not.toBeDisabled()
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-large')

    expect(await screen.findByText(t('settings:embedderDefault.probing'))).toBeInTheDocument()
    expect(args.commitProvider).toHaveBeenCalledWith({
      providerId: 'prov-compat-a',
      modelId: 'text-embedding-3-large',
    })
    expect(providerPicker()).toHaveTextContent('text-embedding-3-large')
    expect(providerPicker()).toHaveAttribute('aria-disabled', 'true')
    for (const name of [
      t('settings:embedderDefault.backendLocal'),
      t('settings:embedderDefault.backendProvider'),
    ]) {
      expect(screen.getByRole('radio', { name })).toHaveAttribute('aria-disabled', 'true')
    }
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).toBeDisabled()

    await storeProviderDefault({ providerId: 'prov-compat-a', modelId: 'text-embedding-3-large' })
    commitPending.resolve({ ok: true, dim: 1536, ms: 4 })

    await waitFor(() =>
      expect(screen.queryByText(t('settings:embedderDefault.probing'))).not.toBeInTheDocument(),
    )
    expect(providerPicker()).not.toHaveAttribute('aria-disabled', 'true')
    expect(providerPicker()).toHaveTextContent('text-embedding-3-large')
  },
}

export const FailedProbeKeepsTheDefault: Story = {
  args: {
    listInstalled: noneInstalled,
    commitLocal: fn(async () => {}),
    commitProvider: fn(
      async (): Promise<ProviderEmbeddingDimResult> => ({
        ok: false,
        kind: 'call',
        message: 'HTTP 500 from /embeddings',
      }),
    ),
  },
  beforeEach: seed({
    providers: [COMPAT_A],
    embeddingModelId: LOCAL_ENTRY.id,
    defaultStorySettings: { embeddingBackend: 'local' },
  }),
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole('radio', { name: t('settings:embedderDefault.backendProvider') }),
    )
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-large')

    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.call')),
    ).toBeInTheDocument()
    expect(screen.getByText('HTTP 500 from /embeddings')).toBeInTheDocument()
    expect(providerPicker()).toHaveTextContent('text-embedding-3-large')
    const stored = appSettingsStore.getAppSettings()
    expect(stored.defaultStorySettings.embeddingBackend).toBe('local')
    expect(stored.embeddingModelId).toBe(LOCAL_ENTRY.id)
    expect(stored.embeddingProviderId).toBeNull()
    expect(args.commitLocal).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: t('settings:embedderDefault.retry') }))
    await waitFor(() => expect(args.commitProvider).toHaveBeenCalledTimes(2))
    expect(args.commitProvider).toHaveBeenLastCalledWith({
      providerId: 'prov-compat-a',
      modelId: 'text-embedding-3-large',
    })
  },
}

export const StaleCommitReadsAsSaved: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new AppSettingsStaleStoreError()
    }),
  },
  beforeEach: seed({
    providers: [COMPAT_A],
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-small')
    expect(await screen.findByText(t('settings:save.stale'))).toBeInTheDocument()
    expect(
      screen.queryByText(t('settings:embedderDefault.testFailed.init')),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: t('settings:embedderDefault.retry') }),
    ).not.toBeInTheDocument()
  },
}

export const LocalPickerEmptyOnStoredProvider: Story = {
  args: { listInstalled: localInstalled, commitLocal: fn(async () => {}) },
  beforeEach: seed({
    providers: [COMPAT_A],
    embeddingProviderId: 'prov-compat-a',
    embeddingModelId: 'text-embedding-3-small',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole('radio', { name: t('settings:embedderDefault.backendLocal') }),
    )
    // The install's radio only renders once the listing has landed, which is what could flag it.
    const install = await screen.findByRole('radio', { name: LOCAL_ENTRY.displayName })
    expect(install).not.toBeChecked()
    expect(
      screen.queryByText(
        t('settings:embedderDefault.notInstalled', { id: 'text-embedding-3-small' }),
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).toBeDisabled()
    expect(args.commitLocal).not.toHaveBeenCalled()

    await userEvent.click(install)
    await waitFor(() => expect(args.commitLocal).toHaveBeenCalledWith(LOCAL_ENTRY.id))
  },
}

export const ToggleFollowsAStoredBackendChange: Story = {
  args: { listInstalled: noneInstalled },
  beforeEach: seed({
    providers: [COMPAT_A],
    embeddingModelId: LOCAL_ENTRY.id,
    defaultStorySettings: { embeddingBackend: 'local' },
  }),
  play: async () => {
    expect(
      await screen.findByRole('radio', { name: t('settings:embedderDefault.backendLocal') }),
    ).toBeChecked()

    await storeProviderDefault({ providerId: 'prov-compat-a', modelId: 'text-embedding-3-small' })

    await waitFor(() =>
      expect(
        screen.getByRole('radio', { name: t('settings:embedderDefault.backendProvider') }),
      ).toBeChecked(),
    )
    expect(providerPicker()).toHaveTextContent('text-embedding-3-small')
  },
}

export const ThrownCommitReadsAsInit: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new Error('socket hang up')
    }),
  },
  beforeEach: seed({
    providers: [COMPAT_A],
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-small')
    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.init')),
    ).toBeInTheDocument()
    expect(screen.getByText('socket hang up')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.retry') }),
    ).toBeInTheDocument()
  },
}

export const StaleLocalCommitReadsAsSaved: Story = {
  args: {
    listInstalled: localInstalled,
    commitLocal: fn(async () => {
      throw new AppSettingsStaleStoreError()
    }),
  },
  beforeEach: seed({ defaultStorySettings: { embeddingBackend: 'local' } }),
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole('radio', { name: LOCAL_ENTRY.displayName }))
    await waitFor(() => expect(args.commitLocal).toHaveBeenCalledWith(LOCAL_ENTRY.id))
    expect(await screen.findByText(t('settings:save.stale'))).toBeInTheDocument()
    expect(screen.queryByText(t('settings:save.failed'))).not.toBeInTheDocument()
  },
}

export const FailedLocalCommitReadsAsFailed: Story = {
  args: {
    listInstalled: localInstalled,
    commitLocal: fn(async () => {
      throw new Error('disk I/O error')
    }),
  },
  beforeEach: seed({ defaultStorySettings: { embeddingBackend: 'local' } }),
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole('radio', { name: LOCAL_ENTRY.displayName }))
    await waitFor(() => expect(args.commitLocal).toHaveBeenCalledWith(LOCAL_ENTRY.id))
    expect(await screen.findByText(t('settings:save.failed'))).toBeInTheDocument()
    expect(screen.queryByText(t('settings:save.stale'))).not.toBeInTheDocument()
  },
}

export const LocalTestResultClearsOnToggle: Story = {
  args: {
    listInstalled: localInstalled,
    testLocal: fn(async (): Promise<EmbedderTestResult> => ({ ok: true, dim: 384, ms: 7 })),
  },
  beforeEach: seed({
    embeddingModelId: LOCAL_ENTRY.id,
    defaultStorySettings: { embeddingBackend: 'local' },
  }),
  play: async () => {
    const testButton = await screen.findByRole('button', {
      name: t('settings:embedderDefault.testButton'),
    })
    await waitFor(() => expect(testButton).not.toHaveAttribute('aria-disabled', 'true'))
    await userEvent.click(testButton)
    const ok = t('settings:embedderDefault.testOk', { dim: 384, ms: 7 })
    expect(await screen.findByText(ok)).toBeInTheDocument()

    await userEvent.click(
      screen.getByRole('radio', { name: t('settings:embedderDefault.backendProvider') }),
    )
    expect(screen.queryByText(ok)).not.toBeInTheDocument()
  },
}

// A failed probe records nothing, so its result shows without a database write.
export const ProviderTestResultClearsOnToggle: Story = {
  args: {
    listInstalled: localInstalled,
    runTest: fn(
      async (): Promise<EmbedderTestResult> => ({
        ok: false,
        kind: 'call',
        message: 'HTTP 500 from /embeddings',
      }),
    ),
  },
  beforeEach: seed({
    providers: [COMPAT_A],
    embeddingProviderId: 'prov-compat-a',
    embeddingModelId: 'text-embedding-3-small',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    expect(await screen.findByText('HTTP 500 from /embeddings')).toBeInTheDocument()

    await userEvent.click(
      screen.getByRole('radio', { name: t('settings:embedderDefault.backendLocal') }),
    )
    expect(screen.queryByText('HTTP 500 from /embeddings')).not.toBeInTheDocument()
  },
}
