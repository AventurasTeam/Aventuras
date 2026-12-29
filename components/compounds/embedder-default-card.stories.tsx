import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, mocked, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import {
  AppSettingsStaleStoreError,
  AppSettingsStaleViewError,
  type ProviderEmbedderCommitResult,
  type ProviderEmbeddingDimResult,
} from '@/lib/actions'
import { __resetHttpCallKnownSecrets, logger, registerProviderSecrets } from '@/lib/diagnostics'
import {
  CORE_LOCAL_FILES,
  EMBEDDER_CATALOG,
  sanitizeModelDirName,
  type EmbedderTestResult,
  type InstalledModelInfo,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings, installedModelsStore } from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import { EmbedderDefaultCard, type EmbedderDefaultCardProps } from './embedder-default-card'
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

/** Moves the pair and backend as a landed commit does; records no dim, keeps `effectiveDim`. */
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
    toastStore.__reset()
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

export const ProviderTestProbesTheStoredPair: Story = {
  args: {
    listInstalled: noneInstalled,
    onManage: fn(),
    probeProvider: fn(
      async (): Promise<ProviderEmbeddingDimResult> => ({ ok: true, dim: 1024, ms: 1 }),
    ),
  },
  beforeEach: seed({
    providers: [PROVIDER_WITH_EMBEDDING_MODELS],
    embeddingProviderId: PROVIDER_WITH_EMBEDDING_MODELS.id,
    embeddingModelId: 'text-embedding-3-small',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    expect(
      await screen.findByText(t('settings:embedderDefault.testOk', { dim: 1024, ms: 1 })),
    ).toBeInTheDocument()
    expect(args.probeProvider).toHaveBeenCalledTimes(1)
    expect(args.probeProvider).toHaveBeenCalledWith({
      providerId: 'prov-openai-compat',
      modelId: 'text-embedding-3-small',
    })
  },
}

export const ProviderTestReadsStaleStoreAsSaved: Story = {
  args: {
    listInstalled: noneInstalled,
    probeProvider: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new AppSettingsStaleStoreError()
    }),
  },
  beforeEach: seed({
    providers: [PROVIDER_WITH_EMBEDDING_MODELS],
    embeddingProviderId: PROVIDER_WITH_EMBEDDING_MODELS.id,
    embeddingModelId: 'text-embedding-3-small',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    expect(await screen.findByText(t('settings:save.stale'))).toBeInTheDocument()
    expect(
      screen.queryByText(t('settings:embedderDefault.testFailed.init')),
    ).not.toBeInTheDocument()
  },
}

/** The provider Test throws only when its dimension record's save fails. */
export const ProviderTestThrowingReadsAsASaveFailure: Story = {
  args: {
    listInstalled: noneInstalled,
    probeProvider: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new Error('database is locked')
    }),
  },
  beforeEach: seed({
    providers: [PROVIDER_WITH_EMBEDDING_MODELS],
    embeddingProviderId: PROVIDER_WITH_EMBEDDING_MODELS.id,
    embeddingModelId: 'text-embedding-3-small',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.save')),
    ).toBeInTheDocument()
    expect(screen.getByText('database is locked')).toBeInTheDocument()
    expect(
      screen.queryByText(t('settings:embedderDefault.testFailed.init')),
    ).not.toBeInTheDocument()
  },
}

let probePending = deferred<ProviderEmbeddingDimResult>()

export const TestResultForAnOldDefaultIsDropped: Story = {
  args: {
    listInstalled: noneInstalled,
    probeProvider: fn(() => probePending.promise),
    commitProvider: fn(async (pick: ProviderModelPick): Promise<ProviderEmbeddingDimResult> => {
      await storeProviderDefault(pick)
      return { ok: true, dim: 3072, ms: 0 }
    }),
  },
  beforeEach: () => {
    probePending = deferred<ProviderEmbeddingDimResult>()
    return seed({
      providers: [COMPAT_A],
      embeddingProviderId: 'prov-compat-a',
      embeddingModelId: 'text-embedding-3-small',
      defaultStorySettings: { embeddingBackend: 'provider' },
    })()
  },
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    await screen.findByRole('button', { name: t('settings:embedderDefault.testing') })
    expect(args.probeProvider).toHaveBeenCalledWith({
      providerId: 'prov-compat-a',
      modelId: 'text-embedding-3-small',
    })

    await pickProviderModel('Home llama.cpp', 'text-embedding-3-large')
    await waitFor(() =>
      expect(appSettingsStore.getAppSettings().embeddingModelId).toBe('text-embedding-3-large'),
    )

    probePending.resolve({ ok: true, dim: 1536, ms: 3 })
    // A result landing now would render within a few ticks.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(
      screen.queryByText(t('settings:embedderDefault.testOk', { dim: 1536, ms: 3 })),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).toBeInTheDocument()
  },
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: Error) => void
} {
  let resolve: (value: T) => void = () => {}
  let reject: (reason: Error) => void = () => {}
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle
    reject = fail
  })
  return { promise, resolve, reject }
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
    // One grouped picker: no provider control of its own.
    expect(screen.queryByRole('radiogroup', { name: 'Provider' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Provider' })).not.toBeInTheDocument()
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
    // Shown inline, so not toasted as well.
    expect(currentToasts()).toHaveLength(0)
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

// subscribe hands the listener the current queue synchronously.
function currentToasts(): readonly ToastItem[] {
  let items: readonly ToastItem[] = []
  toastStore.subscribe((next) => {
    items = next
  })()
  return items
}

function ClosableCard(props: EmbedderDefaultCardProps) {
  const [open, setOpen] = useState(true)
  return (
    <View className="gap-4">
      {open ? <EmbedderDefaultCard {...props} /> : null}
      <Button testID="close-card" onPress={() => setOpen(false)}>
        <Text>Close</Text>
      </Button>
    </View>
  )
}

let closedCommit = deferred<ProviderEmbeddingDimResult>()

export const APickFailingAfterTheCardClosedIsToasted: Story = {
  args: { listInstalled: noneInstalled, commitProvider: fn(() => closedCommit.promise) },
  beforeEach: () => {
    closedCommit = deferred<ProviderEmbeddingDimResult>()
    return seed({ providers: [COMPAT_A], defaultStorySettings: { embeddingBackend: 'provider' } })()
  },
  render: (args) => <ClosableCard {...args} />,
  play: async () => {
    // A spy from an earlier story may still be in place: count from here.
    const warn = spyOn(logger, 'warn')
    warn.mockClear()
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-large')
    expect(await screen.findByText(t('settings:embedderDefault.probing'))).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('close-card'))
    expect(screen.queryByText(t('settings:embedderDefault.probing'))).not.toBeInTheDocument()

    closedCommit.resolve({ ok: false, kind: 'call', message: 'HTTP 500 from /embeddings' })
    await waitFor(() => expect(currentToasts()).toHaveLength(1))
    expect(currentToasts()[0]).toMatchObject({
      severity: 'error',
      message: t('settings:embedderDefault.testFailed.call'),
    })
    expect(warn).toHaveBeenCalledWith('embedder.default_pick_failed_unseen', {
      providerId: 'prov-compat-a',
      modelId: 'text-embedding-3-large',
      kind: 'call',
      error: 'HTTP 500 from /embeddings',
    })
  },
}

// A provider's error, or a thrown write, can carry the key: every failure log redacts it.
const KEY = 'sk-card-failure-key'
const KEYED_MESSAGE = `Incorrect API key ${KEY}`
const REDACTED_MESSAGE = 'Incorrect API key ***'
const registerTheKey = () => {
  registerProviderSecrets({ apiKey: KEY })
  return () => __resetHttpCallKnownSecrets()
}

let keyedClosedCommit = deferred<ProviderEmbeddingDimResult>()

export const AnUnseenPickFailureLogsItsErrorRedacted: Story = {
  args: { listInstalled: noneInstalled, commitProvider: fn(() => keyedClosedCommit.promise) },
  beforeEach: async () => {
    keyedClosedCommit = deferred<ProviderEmbeddingDimResult>()
    await seed({ providers: [COMPAT_A], defaultStorySettings: { embeddingBackend: 'provider' } })()
    return registerTheKey()
  },
  render: (args) => <ClosableCard {...args} />,
  play: async () => {
    const warn = spyOn(logger, 'warn')
    warn.mockClear()
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-large')
    expect(await screen.findByText(t('settings:embedderDefault.probing'))).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('close-card'))

    keyedClosedCommit.resolve({ ok: false, kind: 'init', message: KEYED_MESSAGE })
    await waitFor(() => expect(currentToasts()).toHaveLength(1))
    expect(warn).toHaveBeenCalledWith('embedder.default_pick_failed_unseen', {
      providerId: 'prov-compat-a',
      modelId: 'text-embedding-3-large',
      kind: 'init',
      error: REDACTED_MESSAGE,
    })
  },
}

export const AThrownCommitLogsItsErrorRedacted: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new Error(KEYED_MESSAGE)
    }),
  },
  beforeEach: async () => {
    await seed({ providers: [COMPAT_A], defaultStorySettings: { embeddingBackend: 'provider' } })()
    return registerTheKey()
  },
  play: async () => {
    const error = spyOn(logger, 'error')
    error.mockClear()
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-small')
    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.save')),
    ).toBeInTheDocument()
    expect(error).toHaveBeenCalledWith('embedder.default_commit_failed', {
      providerId: 'prov-compat-a',
      modelId: 'text-embedding-3-small',
      error: REDACTED_MESSAGE,
    })
  },
}

export const AThrownProviderTestLogsItsErrorRedacted: Story = {
  args: {
    listInstalled: noneInstalled,
    probeProvider: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new Error(KEYED_MESSAGE)
    }),
  },
  beforeEach: async () => {
    await seed({
      providers: [PROVIDER_WITH_EMBEDDING_MODELS],
      embeddingProviderId: PROVIDER_WITH_EMBEDDING_MODELS.id,
      embeddingModelId: 'text-embedding-3-small',
      defaultStorySettings: { embeddingBackend: 'provider' },
    })()
    return registerTheKey()
  },
  play: async () => {
    const error = spyOn(logger, 'error')
    error.mockClear()
    await userEvent.click(
      await screen.findByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.save')),
    ).toBeInTheDocument()
    expect(error).toHaveBeenCalledWith(
      'embedder.default_test_failed',
      expect.objectContaining({ error: REDACTED_MESSAGE }),
    )
  },
}

const SUPERSEDED: ProviderEmbedderCommitResult = { ok: false, kind: 'superseded' }

export const ASupersededPickReadsAsNoFailure: Story = {
  args: {
    listInstalled: noneInstalled,
    // The newer default write lands while this pick probes, as a pick from a reopened card would.
    commitProvider: fn(async (): Promise<ProviderEmbedderCommitResult> => {
      await storeProviderDefault({ providerId: 'prov-compat-b', modelId: 'llama3:8b' })
      return SUPERSEDED
    }),
  },
  beforeEach: seed({
    providers: [COMPAT_A, COMPAT_B],
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-large')

    await waitFor(() => expect(providerPicker()).toHaveTextContent('llama3:8b'))
    expect(screen.queryByText(t('settings:embedderDefault.probing'))).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: t('settings:embedderDefault.retry') }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(t('settings:save.stale'))).not.toBeInTheDocument()
    expect(currentToasts()).toHaveLength(0)
  },
}

let supersededClosedCommit = deferred<ProviderEmbedderCommitResult>()

export const APickSupersededAfterTheCardClosedIsNotToasted: Story = {
  args: { listInstalled: noneInstalled, commitProvider: fn(() => supersededClosedCommit.promise) },
  beforeEach: () => {
    supersededClosedCommit = deferred<ProviderEmbedderCommitResult>()
    return seed({ providers: [COMPAT_A], defaultStorySettings: { embeddingBackend: 'provider' } })()
  },
  render: (args) => <ClosableCard {...args} />,
  play: async () => {
    const warn = spyOn(logger, 'warn')
    warn.mockClear()
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-large')
    expect(await screen.findByText(t('settings:embedderDefault.probing'))).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('close-card'))

    supersededClosedCommit.resolve(SUPERSEDED)
    await supersededClosedCommit.promise
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(currentToasts()).toHaveLength(0)
    expect(warn).not.toHaveBeenCalledWith('embedder.default_pick_failed_unseen', expect.anything())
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

export const ThrownCommitReadsAsASaveFailure: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new Error('database is locked')
    }),
  },
  beforeEach: seed({
    providers: [COMPAT_A],
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-small')
    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.save')),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(t('settings:embedderDefault.testFailed.init')),
    ).not.toBeInTheDocument()
    expect(screen.getByText('database is locked')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.retry') }),
    ).toBeInTheDocument()
  },
}

export const ARemovedProviderPickOffersNoRetry: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(
      async (): Promise<ProviderEmbeddingDimResult> => ({
        ok: false,
        kind: 'provider-removed',
        message: 'The provider was removed while probing',
      }),
    ),
  },
  beforeEach: seed({
    providers: [COMPAT_A],
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    await pickProviderModel('Home llama.cpp', 'text-embedding-3-small')
    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.provider-removed')),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(t('settings:embedderDefault.testFailed.init')),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: t('settings:embedderDefault.retry') }),
    ).not.toBeInTheDocument()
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

let heldLocalCommit = deferred<void>()

/** A failure of an earlier pick that lands after a later pick succeeded is not the card's state. */
export const ALateLocalFailureDoesNotReplaceALaterPicksOutcome: Story = {
  args: {
    listInstalled: mixedInstalled,
    commitLocal: fn((modelId: string) =>
      modelId === CUSTOM ? heldLocalCommit.promise : Promise.resolve(),
    ),
  },
  beforeEach: () => {
    heldLocalCommit = deferred()
    return seed({ defaultStorySettings: { embeddingBackend: 'local' } })()
  },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole('radio', { name: CUSTOM }))
    await waitFor(() => expect(args.commitLocal).toHaveBeenCalledWith(CUSTOM))
    await userEvent.click(screen.getByRole('radio', { name: LOCAL_ENTRY.displayName }))
    await waitFor(() => expect(args.commitLocal).toHaveBeenCalledWith(LOCAL_ENTRY.id))

    heldLocalCommit.reject(new Error('disk I/O error'))
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(screen.queryByText(t('settings:save.failed'))).not.toBeInTheDocument()
    expect(screen.queryByText(t('settings:save.stale'))).not.toBeInTheDocument()
  },
}

/** A local pick's failure landing after a backend toggle is not the new list's notice. */
export const ALateLocalFailureAfterABackendToggleShowsNothing: Story = {
  args: {
    listInstalled: mixedInstalled,
    commitLocal: fn(() => heldLocalCommit.promise),
  },
  beforeEach: () => {
    heldLocalCommit = deferred()
    return seed({
      providers: [COMPAT_A],
      defaultStorySettings: { embeddingBackend: 'local' },
    })()
  },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole('radio', { name: CUSTOM }))
    await waitFor(() => expect(args.commitLocal).toHaveBeenCalledWith(CUSTOM))
    await userEvent.click(
      screen.getByRole('radio', { name: t('settings:embedderDefault.backendProvider') }),
    )
    await userEvent.click(
      screen.getByRole('radio', { name: t('settings:embedderDefault.backendLocal') }),
    )
    await screen.findByRole('radio', { name: CUSTOM })

    heldLocalCommit.reject(new Error('disk I/O error'))
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(screen.queryByText(t('settings:save.failed'))).not.toBeInTheDocument()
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

export const ProviderTestResultClearsOnToggle: Story = {
  args: {
    listInstalled: localInstalled,
    probeProvider: fn(
      async (): Promise<ProviderEmbeddingDimResult> => ({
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

const MATRYOSHKA_PROVIDER = {
  id: 'prov-matryoshka',
  type: 'openai-compatible',
  displayName: 'Matryoshka server',
  apiKey: '',
  endpoint: 'http://localhost:8080/v1',
  favoriteModelIds: [],
  cachedModels: [
    {
      id: 'nomic-embed-v2',
      capabilities: {
        embedding: true,
        matryoshkaSupported: true,
        embeddingDim: 1536,
        matryoshkaDims: [512, 1024],
      },
    },
    {
      id: 'nomic-embed-v3',
      capabilities: {
        embedding: true,
        matryoshkaSupported: true,
        embeddingDim: 1536,
        matryoshkaDims: [512, 1024],
      },
    },
    {
      id: 'unprobed-embed',
      capabilities: { embedding: true, matryoshkaSupported: true, matryoshkaDims: [512, 1024] },
    },
  ],
}

const DIM_ROW = 'embedder-default-effective-dim'
/** The pair a row seeded with nomic-embed-v2 shows, as every dim write names it. */
const NOMIC_V2: ProviderModelPick = {
  providerId: MATRYOSHKA_PROVIDER.id,
  modelId: 'nomic-embed-v2',
}

function seedMatryoshka(modelId: string, storyDefaults: Record<string, unknown>) {
  return seed({
    providers: [MATRYOSHKA_PROVIDER],
    embeddingProviderId: MATRYOSHKA_PROVIDER.id,
    embeddingModelId: modelId,
    defaultStorySettings: { embeddingBackend: 'provider', ...storyDefaults },
  })
}

/** What setDefaultEffectiveDim leaves in the store: null removes the key. */
async function storeEffectiveDim(dim: number | null): Promise<void> {
  const current = appSettingsStore.getAppSettings()
  const { effectiveDim: _replaced, ...rest } = current.defaultStorySettings
  await hydrateAppSettings(async () => ({
    ...current,
    defaultStorySettings: dim === null ? rest : { ...rest, effectiveDim: dim },
  }))
}

// A row's name also holds its storage preview and suggested marker, so match its leading label.
function dimOption(label: string): HTMLElement {
  const option = within(screen.getByTestId(DIM_ROW))
    .getAllByRole('radio')
    .find((radio) => radio.textContent?.startsWith(label) === true)
  if (option === undefined) throw new Error(`No effective-dim option starts with "${label}"`)
  return option
}

const DIM_512 = () => t('wizard:memoryCost.dimOption', { dim: 512 })
const DIM_1024 = () => t('wizard:memoryCost.dimOption', { dim: 1024 })
const NATIVE_1536 = () => t('wizard:memoryCost.nativeOption', { dim: 1536 })

export const EffectiveDimRowShowsForMatryoshkaModel: Story = {
  args: { listInstalled: noneInstalled, setEffectiveDim: fn(async () => {}) },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    expect(screen.getByText(t('settings:embedderDefault.effectiveDimLabel'))).toBeInTheDocument()
    expect(dimOption(DIM_512())).not.toBeChecked()
    expect(dimOption(DIM_1024())).not.toBeChecked()
    expect(dimOption(NATIVE_1536())).toBeChecked()
    expect(dimOption(t('wizard:memoryCost.customOption'))).not.toBeChecked()

    await userEvent.click(dimOption(DIM_1024()))
    await waitFor(() => expect(args.setEffectiveDim).toHaveBeenCalledTimes(1))
    expect(args.setEffectiveDim).toHaveBeenCalledWith(1024, NOMIC_V2)
  },
}

export const EffectiveDimRowHiddenWithoutEmbeddingDim: Story = {
  args: { listInstalled: noneInstalled },
  beforeEach: seedMatryoshka('unprobed-embed', {}),
  play: async () => {
    expect(
      await screen.findByRole('button', { name: t('settings:embedderDefault.modelSelectLabel') }),
    ).toHaveTextContent('unprobed-embed')
    expect(screen.queryByTestId(DIM_ROW)).not.toBeInTheDocument()
  },
}

export const EffectiveDimRowHidesOffTheProviderToggle: Story = {
  args: { listInstalled: noneInstalled },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async () => {
    await screen.findByTestId(DIM_ROW)
    await userEvent.click(
      screen.getByRole('radio', { name: t('settings:embedderDefault.backendLocal') }),
    )
    await waitFor(() => expect(screen.queryByTestId(DIM_ROW)).not.toBeInTheDocument())
    await userEvent.click(
      screen.getByRole('radio', { name: t('settings:embedderDefault.backendProvider') }),
    )
    expect(await screen.findByTestId(DIM_ROW)).toBeInTheDocument()
  },
}

export const FailedPickHidesTheStoredModelsRow: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(
      async (): Promise<ProviderEmbeddingDimResult> => ({
        ok: false,
        kind: 'call',
        message: 'HTTP 404 from /embeddings',
      }),
    ),
  },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async () => {
    await screen.findByTestId(DIM_ROW)
    await pickProviderModel('Matryoshka server', 'unprobed-embed')
    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.call')),
    ).toBeInTheDocument()
    expect(screen.queryByTestId(DIM_ROW)).not.toBeInTheDocument()
  },
}

// The row shows what the wizard pre-selects, so an out-of-range stored dim reads as the suggestion.
export const StoredDimAboveNativeReadsTheSuggestion: Story = {
  globals: { viewport: { value: 'mobile1' } },
  args: { listInstalled: noneInstalled, setEffectiveDim: fn(storeEffectiveDim) },
  beforeEach: seedMatryoshka('nomic-embed-v2', { effectiveDim: 2048 }),
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    await waitFor(() => expect(dimOption(DIM_512())).toBeChecked())
    expect(dimOption(DIM_512())).toHaveTextContent(t('wizard:memoryCost.suggested'))
    const suggested = within(dimOption(DIM_512())).getByText(t('wizard:memoryCost.suggested'))
    // default-light's --fg-secondary.
    expect(getComputedStyle(suggested).color).toBe('rgb(82, 82, 82)')
    expect(dimOption(NATIVE_1536())).not.toBeChecked()
    expect(dimOption(DIM_1024())).not.toBeChecked()
    // The card only shows it: the stored value is left as it was.
    expect(args.setEffectiveDim).not.toHaveBeenCalled()
    expect(appSettingsStore.getAppSettings().defaultStorySettings.effectiveDim).toBe(2048)
  },
}

/** On desktop the suggestion is native, so the same out-of-range value reads as Native. */
export const StoredDimAboveNativeReadsNativeOnDesktop: Story = {
  args: { listInstalled: noneInstalled, setEffectiveDim: fn(storeEffectiveDim) },
  beforeEach: seedMatryoshka('nomic-embed-v2', { effectiveDim: 2048 }),
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    await waitFor(() => expect(dimOption(NATIVE_1536())).toBeChecked())
    expect(dimOption(DIM_512())).not.toBeChecked()
    expect(dimOption(DIM_1024())).not.toBeChecked()
    expect(args.setEffectiveDim).not.toHaveBeenCalled()
    expect(appSettingsStore.getAppSettings().defaultStorySettings.effectiveDim).toBe(2048)
  },
}

export const NothingStoredShowsTheSuggestion: Story = {
  globals: { viewport: { value: 'mobile1' } },
  args: { listInstalled: noneInstalled },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async () => {
    await screen.findByTestId(DIM_ROW)
    await waitFor(() => expect(dimOption(DIM_512())).toBeChecked())
    expect(dimOption(NATIVE_1536())).not.toBeChecked()
  },
}

// An absent key means the platform suggestion, so a phone `Native` pick reads back as it.
export const PhoneNativePickShowsTheSuggestion: Story = {
  globals: { viewport: { value: 'mobile1' } },
  args: { listInstalled: noneInstalled, setEffectiveDim: fn(storeEffectiveDim) },
  beforeEach: seedMatryoshka('nomic-embed-v2', { effectiveDim: 1024 }),
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    await waitFor(() => expect(dimOption(DIM_1024())).toBeChecked())

    await userEvent.click(dimOption(NATIVE_1536()))
    await waitFor(() => expect(args.setEffectiveDim).toHaveBeenCalledWith(null, NOMIC_V2))
    await waitFor(() => expect(dimOption(DIM_512())).toBeChecked())
    expect(dimOption(NATIVE_1536())).not.toBeChecked()
    expect(appSettingsStore.getAppSettings().defaultStorySettings).not.toHaveProperty(
      'effectiveDim',
    )
  },
}

export const InvalidCustomDraftWritesNothing: Story = {
  args: { listInstalled: noneInstalled, setEffectiveDim: fn(storeEffectiveDim) },
  beforeEach: seedMatryoshka('nomic-embed-v2', { effectiveDim: 512 }),
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    expect(dimOption(DIM_512())).toBeChecked()

    await userEvent.click(dimOption(t('wizard:memoryCost.customOption')))
    const draft = await within(screen.getByTestId(DIM_ROW)).findByRole('textbox')
    // 1, 15 and 153 are valid dims on the way to the native-sized 1536.
    await userEvent.type(draft, '1536')
    await userEvent.tab()

    expect(draft).toHaveValue('1536')
    expect(
      screen.getByText(t('wizard:memoryCost.customErrorTooLarge', { native: 1536 })),
    ).toBeInTheDocument()
    expect(args.setEffectiveDim).not.toHaveBeenCalled()
    expect(appSettingsStore.getAppSettings().defaultStorySettings.effectiveDim).toBe(512)

    await userEvent.clear(draft)
    await userEvent.type(draft, '300')
    expect(args.setEffectiveDim).not.toHaveBeenCalled()
    await userEvent.tab()
    await waitFor(() =>
      expect(appSettingsStore.getAppSettings().defaultStorySettings.effectiveDim).toBe(300),
    )
    // Focus and blur again with nothing changed: the committed draft isn't written twice.
    await userEvent.click(draft)
    await userEvent.tab()
    expect(args.setEffectiveDim).toHaveBeenCalledTimes(1)
    expect(args.setEffectiveDim).toHaveBeenCalledWith(300, NOMIC_V2)
  },
}

let rolledBackWrite = deferred<void>()

export const AFailedCustomWriteKeepsADraftTypedSince: Story = {
  args: {
    listInstalled: noneInstalled,
    setEffectiveDim: fn((dim: number | null) =>
      dim === 300 ? rolledBackWrite.promise : storeEffectiveDim(dim),
    ),
  },
  beforeEach: () => {
    rolledBackWrite = deferred<void>()
    return seedMatryoshka('nomic-embed-v2', { effectiveDim: 512 })()
  },
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    await userEvent.click(dimOption(t('wizard:memoryCost.customOption')))
    const draft = await within(screen.getByTestId(DIM_ROW)).findByRole('textbox')
    await userEvent.type(draft, '300')
    await userEvent.tab()
    expect(args.setEffectiveDim).toHaveBeenCalledWith(300, NOMIC_V2)

    // A newer draft typed while the 300 write is pending, then that write fails.
    await userEvent.click(draft)
    await userEvent.clear(draft)
    await userEvent.type(draft, '400')
    rolledBackWrite.reject(new Error('database is locked'))
    expect(await screen.findByText(t('settings:save.failed'))).toBeInTheDocument()
    expect(within(screen.getByTestId(DIM_ROW)).getByRole('textbox')).toHaveValue('400')

    await userEvent.tab()
    await waitFor(() =>
      expect(appSettingsStore.getAppSettings().defaultStorySettings.effectiveDim).toBe(400),
    )
    expect(args.setEffectiveDim).toHaveBeenLastCalledWith(400, NOMIC_V2)
  },
}

export const AFailedCustomWriteWithNothingTypedSinceResets: Story = {
  args: {
    listInstalled: noneInstalled,
    setEffectiveDim: fn((dim: number | null) =>
      dim === 300 ? rolledBackWrite.promise : storeEffectiveDim(dim),
    ),
  },
  beforeEach: () => {
    rolledBackWrite = deferred<void>()
    return seedMatryoshka('nomic-embed-v2', { effectiveDim: 512 })()
  },
  play: async () => {
    await screen.findByTestId(DIM_ROW)
    await userEvent.click(dimOption(t('wizard:memoryCost.customOption')))
    const draft = await within(screen.getByTestId(DIM_ROW)).findByRole('textbox')
    await userEvent.type(draft, '300')
    await userEvent.tab()

    rolledBackWrite.reject(new Error('database is locked'))
    expect(await screen.findByText(t('settings:save.failed'))).toBeInTheDocument()
    await waitFor(() => expect(dimOption(DIM_512())).toBeChecked())
    expect(within(screen.getByTestId(DIM_ROW)).queryByRole('textbox')).not.toBeInTheDocument()
  },
}

let dimWriteHeld = deferred<void>()

export const EffectiveDimWriteFailureShowsInline: Story = {
  args: {
    listInstalled: noneInstalled,
    setEffectiveDim: fn(() => dimWriteHeld.promise),
  },
  beforeEach: () => {
    dimWriteHeld = deferred<void>()
    return seedMatryoshka('nomic-embed-v2', {})()
  },
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    await userEvent.click(dimOption(DIM_1024()))
    // The pick shows while its write is in flight; nothing has landed in the store.
    await waitFor(() => expect(dimOption(DIM_1024())).toBeChecked())
    expect(dimOption(NATIVE_1536())).not.toBeChecked()
    expect(args.setEffectiveDim).toHaveBeenCalledTimes(1)
    expect(args.setEffectiveDim).toHaveBeenCalledWith(1024, NOMIC_V2)

    dimWriteHeld.reject(new Error('database is locked'))
    expect(await screen.findByText(t('settings:save.failed'))).toBeInTheDocument()
    await waitFor(() => expect(dimOption(NATIVE_1536())).toBeChecked())
    expect(dimOption(DIM_1024())).not.toBeChecked()

    // The failed pick reverted, so choosing it again is a new pick.
    dimWriteHeld = deferred<void>()
    await userEvent.click(dimOption(DIM_1024()))
    await waitFor(() => expect(args.setEffectiveDim).toHaveBeenCalledTimes(2))
    expect(args.setEffectiveDim).toHaveBeenLastCalledWith(1024, NOMIC_V2)
  },
}

export const EffectiveDimStaleWriteReadsAsSaved: Story = {
  args: {
    listInstalled: noneInstalled,
    setEffectiveDim: fn(async (): Promise<void> => {
      throw new AppSettingsStaleStoreError()
    }),
  },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async () => {
    await screen.findByTestId(DIM_ROW)
    await userEvent.click(dimOption(DIM_1024()))
    expect(await screen.findByText(t('settings:save.stale'))).toBeInTheDocument()
    expect(screen.queryByText(t('settings:save.failed'))).not.toBeInTheDocument()
  },
}

// The row named nomic-embed-v2 after the row's default moved on and the store's re-read failed.
export const AnEffectiveDimRefusalReadsAsTheStaleCopy: Story = {
  args: {
    listInstalled: noneInstalled,
    setEffectiveDim: fn(async (): Promise<void> => {
      throw new AppSettingsStaleViewError('the default embedder', { storeReloaded: false })
    }),
  },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    await userEvent.click(dimOption(DIM_1024()))

    const notice = await screen.findByText(t('settings:embedderDefault.effectiveDimStale'))
    expect(notice).toHaveClass('text-warning')
    expect(args.setEffectiveDim).toHaveBeenCalledWith(1024, NOMIC_V2)
    expect(screen.queryByText(t('settings:save.failed'))).not.toBeInTheDocument()
    expect(screen.queryByText(t('settings:save.stale'))).not.toBeInTheDocument()
    await waitFor(() => expect(dimOption(NATIVE_1536())).toBeChecked())
    expect(appSettingsStore.getAppSettings().defaultStorySettings).not.toHaveProperty(
      'effectiveDim',
    )
  },
}

// A refusal whose re-read landed: the row shows the default the store now holds, with no notice.
export const AnEffectiveDimRefusalWithTheStoreReloadedShowsTheStoredDefault: Story = {
  args: {
    listInstalled: noneInstalled,
    setEffectiveDim: fn(async (): Promise<void> => {
      await storeProviderDefault({ providerId: MATRYOSHKA_PROVIDER.id, modelId: 'nomic-embed-v3' })
      throw new AppSettingsStaleViewError('the default embedder')
    }),
  },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async () => {
    await screen.findByTestId(DIM_ROW)
    await userEvent.click(dimOption(DIM_1024()))

    await waitFor(() => expect(providerPicker()).toHaveTextContent('nomic-embed-v3'))
    await waitFor(() => expect(dimOption(NATIVE_1536())).toBeChecked())
    expect(
      screen.queryByText(t('settings:embedderDefault.effectiveDimStale')),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(t('settings:save.failed'))).not.toBeInTheDocument()
  },
}

const MATRYOSHKA_NOT_EMBEDDING = {
  ...MATRYOSHKA_PROVIDER,
  capabilityOverrides: { 'nomic-embed-v2': { embedding: false } },
}

const NOT_AVAILABLE = () =>
  t('settings:embedderDefault.providerNotAvailable', {
    model: 'nomic-embed-v2',
    provider: 'Matryoshka server',
  })

export const UnlistedStoredDefaultReadsNotAvailable: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(async (pick: ProviderModelPick): Promise<ProviderEmbeddingDimResult> => {
      await storeProviderDefault(pick)
      return OK_PROBE
    }),
  },
  beforeEach: seed({
    providers: [MATRYOSHKA_NOT_EMBEDDING],
    embeddingProviderId: MATRYOSHKA_PROVIDER.id,
    embeddingModelId: 'nomic-embed-v2',
    defaultStorySettings: { embeddingBackend: 'provider' },
  }),
  play: async () => {
    expect(await screen.findByText(NOT_AVAILABLE())).toBeInTheDocument()
    expect(providerPicker()).toHaveTextContent(t('settings:embedderDefault.modelSelectPlaceholder'))
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).toBeDisabled()
    // The model would serve a dimension row if it were listed.
    expect(screen.queryByTestId(DIM_ROW)).not.toBeInTheDocument()
    const stored = appSettingsStore.getAppSettings()
    expect(stored.embeddingProviderId).toBe('prov-matryoshka')
    expect(stored.embeddingModelId).toBe('nomic-embed-v2')

    await pickProviderModel('Matryoshka server', 'unprobed-embed')
    await waitFor(() => expect(screen.queryByText(NOT_AVAILABLE())).not.toBeInTheDocument())
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).not.toBeDisabled()
  },
}

export const ListedStoredDefaultHasNoNotice: Story = {
  args: { listInstalled: noneInstalled },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async () => {
    await screen.findByTestId(DIM_ROW)
    expect(providerPicker()).toHaveTextContent('nomic-embed-v2')
    expect(screen.queryByText(NOT_AVAILABLE())).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: t('settings:embedderDefault.testButton') }),
    ).not.toBeDisabled()
  },
}

export const StoredDimOffTheLadderOpensCustom: Story = {
  args: { listInstalled: noneInstalled, setEffectiveDim: fn(async () => {}) },
  beforeEach: seedMatryoshka('nomic-embed-v2', { effectiveDim: 768 }),
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    expect(dimOption(t('wizard:memoryCost.customOption'))).toBeChecked()
    expect(dimOption(DIM_512())).not.toBeChecked()
    expect(dimOption(DIM_1024())).not.toBeChecked()
    expect(dimOption(NATIVE_1536())).not.toBeChecked()
    expect(await within(screen.getByTestId(DIM_ROW)).findByRole('textbox')).toHaveValue('768')
    expect(screen.queryByText(t('wizard:memoryCost.customError'))).not.toBeInTheDocument()
    expect(args.setEffectiveDim).not.toHaveBeenCalled()
  },
}

let localTestHeld = deferred<EmbedderTestResult>()

export const InFlightTestDoesNotFollowTheToggle: Story = {
  args: {
    listInstalled: localInstalled,
    testLocal: fn(() => localTestHeld.promise),
  },
  beforeEach: () => {
    localTestHeld = deferred<EmbedderTestResult>()
    return seed({
      providers: [COMPAT_A],
      embeddingModelId: LOCAL_ENTRY.id,
      defaultStorySettings: { embeddingBackend: 'local' },
    })()
  },
  play: async ({ args }) => {
    const testButton = await screen.findByRole('button', {
      name: t('settings:embedderDefault.testButton'),
    })
    await waitFor(() => expect(testButton).not.toHaveAttribute('aria-disabled', 'true'))
    await userEvent.click(testButton)
    await waitFor(() => expect(args.testLocal).toHaveBeenCalledTimes(1))

    await userEvent.click(
      screen.getByRole('radio', { name: t('settings:embedderDefault.backendProvider') }),
    )
    localTestHeld.resolve({ ok: true, dim: 384, ms: 9 })
    // A result landing now would render within a few ticks.
    await new Promise((resolve) => setTimeout(resolve, 50))
    const ok = t('settings:embedderDefault.testOk', { dim: 384, ms: 9 })
    expect(screen.queryByText(ok)).not.toBeInTheDocument()

    await userEvent.click(
      screen.getByRole('radio', { name: t('settings:embedderDefault.backendLocal') }),
    )
    expect(screen.queryByText(ok)).not.toBeInTheDocument()
  },
}

let heldDimWrite = deferred<void>()

export const ModelChangeDropsAHeldDimWrite: Story = {
  args: { listInstalled: noneInstalled, setEffectiveDim: fn(() => heldDimWrite.promise) },
  beforeEach: () => {
    heldDimWrite = deferred<void>()
    return seedMatryoshka('nomic-embed-v2', {})()
  },
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    await userEvent.click(dimOption(DIM_1024()))
    await waitFor(() => expect(dimOption(DIM_1024())).toBeChecked())

    await storeProviderDefault({ providerId: 'prov-matryoshka', modelId: 'nomic-embed-v3' })
    // The held 1024 was picked for the old model, so the new one reads its own default.
    await waitFor(() => expect(dimOption(NATIVE_1536())).toBeChecked())
    expect(dimOption(DIM_1024())).not.toBeChecked()

    heldDimWrite.reject(new Error('database is locked'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(args.setEffectiveDim).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(t('settings:save.failed'))).not.toBeInTheDocument()
    expect(dimOption(NATIVE_1536())).toBeChecked()
  },
}

export const ModelChangeClearsADimWriteNotice: Story = {
  args: {
    listInstalled: noneInstalled,
    setEffectiveDim: fn(async (): Promise<void> => {
      throw new Error('database is locked')
    }),
  },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async () => {
    await screen.findByTestId(DIM_ROW)
    await userEvent.click(dimOption(DIM_1024()))
    expect(await screen.findByText(t('settings:save.failed'))).toBeInTheDocument()

    await storeProviderDefault({ providerId: 'prov-matryoshka', modelId: 'nomic-embed-v3' })
    await waitFor(() =>
      expect(screen.queryByText(t('settings:save.failed'))).not.toBeInTheDocument(),
    )
    expect(screen.getByTestId(DIM_ROW)).toBeInTheDocument()
  },
}

const testButton = () =>
  screen.getByRole('button', { name: t('settings:embedderDefault.testButton') })

let commitsSeen = 0

export const FailedPickDisablesTestUntilItSettles: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(async (pick: ProviderModelPick): Promise<ProviderEmbeddingDimResult> => {
      commitsSeen += 1
      if (commitsSeen === 1)
        return { ok: false, kind: 'call', message: 'HTTP 404 from /embeddings' }
      await storeProviderDefault(pick)
      return OK_PROBE
    }),
  },
  beforeEach: () => {
    commitsSeen = 0
    return seedMatryoshka('nomic-embed-v2', {})()
  },
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    expect(testButton()).not.toBeDisabled()

    await pickProviderModel('Matryoshka server', 'nomic-embed-v3')
    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.call')),
    ).toBeInTheDocument()
    // The picker shows the failed pick, so a Test of the stored model would read as its result.
    expect(testButton()).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: t('settings:embedderDefault.retry') }))
    await waitFor(() => expect(args.commitProvider).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(testButton()).not.toBeDisabled())
    expect(providerPicker()).toHaveTextContent('nomic-embed-v3')
  },
}

export const StalePickDisablesTestUntilTheStoredModelIsPickedAgain: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      commitsSeen += 1
      if (commitsSeen === 1) throw new AppSettingsStaleStoreError()
      return OK_PROBE
    }),
  },
  beforeEach: () => {
    commitsSeen = 0
    return seedMatryoshka('nomic-embed-v2', {})()
  },
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    await pickProviderModel('Matryoshka server', 'nomic-embed-v3')
    expect(await screen.findByText(t('settings:save.stale'))).toBeInTheDocument()
    expect(testButton()).toBeDisabled()

    await pickProviderModel('Matryoshka server', 'nomic-embed-v2')
    await waitFor(() => expect(args.commitProvider).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(testButton()).not.toBeDisabled())
    expect(screen.getByTestId(DIM_ROW)).toBeInTheDocument()
  },
}

/** The store catching up with the stale pick (a later write refreshed it) lifts the stale state. */
export const AStaleStoreCatchingUpWithThePickClearsTheNotice: Story = {
  args: {
    listInstalled: noneInstalled,
    commitProvider: fn(async (): Promise<ProviderEmbeddingDimResult> => {
      throw new AppSettingsStaleStoreError()
    }),
  },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async () => {
    await screen.findByTestId(DIM_ROW)
    await pickProviderModel('Matryoshka server', 'nomic-embed-v3')
    expect(await screen.findByText(t('settings:save.stale'))).toBeInTheDocument()
    expect(testButton()).toBeDisabled()
    expect(screen.queryByTestId(DIM_ROW)).not.toBeInTheDocument()

    await storeProviderDefault({ providerId: 'prov-matryoshka', modelId: 'nomic-embed-v3' })

    await waitFor(() =>
      expect(screen.queryByText(t('settings:save.stale'))).not.toBeInTheDocument(),
    )
    await waitFor(() => expect(testButton()).not.toBeDisabled())
    expect(screen.getByTestId(DIM_ROW)).toBeInTheDocument()
  },
}

/** A refresh that held the pick before the commit settled stale leaves no stale state behind. */
export const AStoreRefreshedBeforeTheStaleResultLeavesNoStaleNotice: Story = {
  args: { listInstalled: noneInstalled, commitProvider: fn(() => commitPending.promise) },
  beforeEach: () => {
    commitPending = deferred<ProviderEmbeddingDimResult>()
    return seedMatryoshka('nomic-embed-v2', {})()
  },
  play: async ({ args }) => {
    await screen.findByTestId(DIM_ROW)
    await pickProviderModel('Matryoshka server', 'nomic-embed-v3')
    expect(await screen.findByText(t('settings:embedderDefault.probing'))).toBeInTheDocument()
    await waitFor(() => expect(args.commitProvider).toHaveBeenCalledTimes(1))

    await storeProviderDefault({ providerId: 'prov-matryoshka', modelId: 'nomic-embed-v3' })
    commitPending.reject(new AppSettingsStaleStoreError())

    await waitFor(() =>
      expect(screen.queryByText(t('settings:embedderDefault.probing'))).not.toBeInTheDocument(),
    )
    expect(screen.queryByText(t('settings:save.stale'))).not.toBeInTheDocument()
    await waitFor(() => expect(testButton()).not.toBeDisabled())
    expect(await screen.findByTestId(DIM_ROW)).toBeInTheDocument()
  },
}

export const FailedPickDropsTheStoredModelsTestResult: Story = {
  args: {
    listInstalled: noneInstalled,
    probeProvider: fn(
      async (): Promise<ProviderEmbeddingDimResult> => ({ ok: true, dim: 768, ms: 4 }),
    ),
    commitProvider: fn(
      async (): Promise<ProviderEmbeddingDimResult> => ({
        ok: false,
        kind: 'call',
        message: 'HTTP 404 from /embeddings',
      }),
    ),
  },
  beforeEach: seedMatryoshka('nomic-embed-v2', {}),
  play: async () => {
    const testOk = t('settings:embedderDefault.testOk', { dim: 768, ms: 4 })
    await userEvent.click(
      await screen.findByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    expect(await screen.findByText(testOk)).toBeInTheDocument()

    await pickProviderModel('Matryoshka server', 'nomic-embed-v3')

    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.call')),
    ).toBeInTheDocument()
    expect(screen.queryByText(testOk)).not.toBeInTheDocument()
  },
}

let providerTestHeld = deferred<ProviderEmbeddingDimResult>()

export const InFlightTestDoesNotLandAfterAPick: Story = {
  args: {
    listInstalled: noneInstalled,
    probeProvider: fn(() => providerTestHeld.promise),
    commitProvider: fn(
      async (): Promise<ProviderEmbeddingDimResult> => ({
        ok: false,
        kind: 'call',
        message: 'HTTP 404 from /embeddings',
      }),
    ),
  },
  beforeEach: () => {
    providerTestHeld = deferred<ProviderEmbeddingDimResult>()
    return seedMatryoshka('nomic-embed-v2', {})()
  },
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('settings:embedderDefault.testButton') }),
    )
    await waitFor(() => expect(args.probeProvider).toHaveBeenCalledTimes(1))

    await pickProviderModel('Matryoshka server', 'nomic-embed-v3')
    expect(
      await screen.findByText(t('settings:embedderDefault.testFailed.call')),
    ).toBeInTheDocument()
    providerTestHeld.resolve({ ok: true, dim: 768, ms: 4 })
    // A result landing now would render within a few ticks.
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(
      screen.queryByText(t('settings:embedderDefault.testOk', { dim: 768, ms: 4 })),
    ).not.toBeInTheDocument()
  },
}
